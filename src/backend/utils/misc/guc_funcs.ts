// guc_funcs.c
//
// SQL commands and SQL-accessible functions related to GUC variables.
//
//
// Copyright (c) 2000-2026, PostgreSQL Global Development Group
// Written by Peter Eisentraut <peter_e@gmx.net>.
//
// IDENTIFICATION
//   src/backend/utils/misc/guc_funcs.c
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitBuiltinEntry, TupleDescInitEntry } from '../../access/common/tupdesc.ts';
import { IsInParallelMode, WarnNoTransactionBlock } from '../../access/transam/xact.ts';
import { RunObjectPostAlterHookStr, object_access_hook_str } from '../../catalog/objectaccess.ts';
import { BuildTupleFromCStrings, TTSOpsVirtual, TupleDescGetAttInMetadata, begin_tup_output_tupdesc, do_tup_output, end_tup_output } from '../../executor/execTuples.ts';
import { list_make1_impl } from '../../nodes/list.ts';
import { typenameTypeIdAndMod } from '../../parser/parse_type.ts';
import { has_privs_of_role } from '../adt/acl.ts';
import { construct_array_builtin } from '../adt/arrayfuncs.ts';
import { quote_identifier } from '../adt/ruleutils.ts';
import { interval_in, interval_out } from '../adt/timestamp.ts';
import { cstring_to_text, text_to_cstring } from '../adt/varlena.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall3Coll } from '../fmgr/fmgr.ts';
import { InitMaterializedSRF } from '../fmgr/funcapi.ts';
import { GetUserId } from '../init/miscinit.ts';
import { GetConfigOptionByName, ProcessConfigFileInternal, ResetAllOptions, ShowGUCOption, config_enum_get_options, config_enum_lookup_by_value, find_option, get_config_unit_name, get_guc_variables, guc_name_compare, set_config_option } from './guc.ts';
import { GucContext_Names, GucSource_Names, config_group_names, config_type_names } from './guc_tables.ts';
import { superuser } from './superuser.ts';
import { pstrdup } from '../mmgr/mcxt.ts';
import { tuplestore_puttuple, tuplestore_putvalues } from '../sort/tuplestore.ts';
import { ImportSnapshot } from '../time/snapmgr.ts';
import { appendStringInfo, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { ROLE_PG_READ_ALL_SETTINGS } from '../../../include/catalog/pg_authid_d.ts';
import { TEXTOID } from '../../../include/catalog/pg_type_d.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { T_A_Const, T_Float, T_Integer, T_List, T_String, T_TypeCast } from '../../../include/nodes/nodes.ts';
import { VAR_RESET, VAR_RESET_ALL, VAR_SET_CURRENT, VAR_SET_DEFAULT, VAR_SET_MULTI, VAR_SET_VALUE } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_head, list_length, list_make_ptr_cell, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { DEBUG3, ERROR, WARNING } from '../../../include/utils/elog.ts';
import { GUC_ACTION_LOCAL, GUC_ACTION_SET, GUC_EXPLAIN, GUC_LIST_INPUT, GUC_LIST_QUOTE, GUC_NOT_IN_SAMPLE, GUC_NO_RESET, GUC_NO_RESET_ALL, GUC_NO_SHOW_ALL, GUC_RUNTIME_COMPUTED, GUC_SUPERUSER_ONLY, PGC_SIGHUP, PGC_SUSET, PGC_S_FILE, PGC_S_SESSION, PGC_USERSET } from '../../../include/utils/guc.ts';
import { GUC_PENDING_RESTART, PGC_BOOL, PGC_ENUM, PGC_INT, PGC_REAL, PGC_STRING } from '../../../include/utils/guc_tables.ts';
import { $, Arr, Datum, Ptr, fillAs, newArray, newBytes } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetPointer, Int32GetDatum, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strcmp } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { TupOutputState } from '../../../include/executor/executor.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { AttInMetadata } from '../../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { A_Const, DefElem, TypeCast, TypeName, VariableSetStmt } from '../../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Float, Integer, String } from '../../../include/nodes/value.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { DestReceiver } from '../../../include/tcop/dest.ts';
import type { ArrayType } from '../../../include/utils/array.ts';
import type { ConfigVariable, GucAction } from '../../../include/utils/guc.ts';
import type { config_bool, config_enum, config_handle, config_int, config_real, config_string } from '../../../include/utils/guc_tables.ts';

/** For error reports. */
const $c = 'guc_funcs.c';

/** SET command */
export function ExecSetVariableStmt(stmt: VariableSetStmt, isTopLevel: boolean): void {
  const action: GucAction = (stmt.is_local ? GUC_ACTION_LOCAL : GUC_ACTION_SET) >>> 0;
  // Workers synchronize these parameters at the start of the parallel
  // operation; then, we block SET during the operation.
  if (IsInParallelMode()) {
    throw ereport(21, $c, 54, 'ExecSetVariableStmt')(errcode(322), errmsg("cannot set parameters during a parallel operation"));
  }
  switch (stmt.kind) {
    case VAR_SET_VALUE:
    case VAR_SET_CURRENT:
      if (stmt.is_local) {
        WarnNoTransactionBlock(isTopLevel, $("SET LOCAL"));
      }
      set_config_option(stmt.name, ExtractSetVariableArgs(stmt), (superuser() ? PGC_SUSET : PGC_USERSET) >>> 0, PGC_S_SESSION, action, true, 0, false);
      break;
    case VAR_SET_MULTI:
      // Special-case SQL syntaxes.  The TRANSACTION and SESSION
      // CHARACTERISTICS cases effectively set more than one variable
      // per statement.  TRANSACTION SNAPSHOT only takes one argument,
      // but we put it here anyway since it's a special case and not
      // related to any GUC variable.
      if (strcmp(stmt.name, $("TRANSACTION")) === 0) {
        let head: ListCell = null;
        WarnNoTransactionBlock(isTopLevel, $("SET TRANSACTION"));
        for (let head__state = { l: stmt.args, i: 0 } as ForEachState; head__state.l !== null && head__state.i < head__state.l.length ? (head = ListCell.at(head__state.l.elements, head__state.i), 1) : (head = null, 0); head__state.i++) {
          const item: DefElem = head.ptr_value;
          if (strcmp(item.defname, $("transaction_isolation")) === 0) {
            SetPGVariable($("transaction_isolation"), list_make1_impl(T_List, list_make_ptr_cell(item.arg)), stmt.is_local);
          } else if (strcmp(item.defname, $("transaction_read_only")) === 0) {
            SetPGVariable($("transaction_read_only"), list_make1_impl(T_List, list_make_ptr_cell(item.arg)), stmt.is_local);
          } else if (strcmp(item.defname, $("transaction_deferrable")) === 0) {
            SetPGVariable($("transaction_deferrable"), list_make1_impl(T_List, list_make_ptr_cell(item.arg)), stmt.is_local);
          } else {
            throw elog(21, $c, 99, 'ExecSetVariableStmt')("unexpected SET TRANSACTION element: %s", item.defname);
          }
        }
      } else if (strcmp(stmt.name, $("SESSION CHARACTERISTICS")) === 0) {
        let head: ListCell = null;
        for (let head__state = { l: stmt.args, i: 0 } as ForEachState; head__state.l !== null && head__state.i < head__state.l.length ? (head = ListCell.at(head__state.l.elements, head__state.i), 1) : (head = null, 0); head__state.i++) {
          const item: DefElem = head.ptr_value;
          if (strcmp(item.defname, $("transaction_isolation")) === 0) {
            SetPGVariable($("default_transaction_isolation"), list_make1_impl(T_List, list_make_ptr_cell(item.arg)), stmt.is_local);
          } else if (strcmp(item.defname, $("transaction_read_only")) === 0) {
            SetPGVariable($("default_transaction_read_only"), list_make1_impl(T_List, list_make_ptr_cell(item.arg)), stmt.is_local);
          } else if (strcmp(item.defname, $("transaction_deferrable")) === 0) {
            SetPGVariable($("default_transaction_deferrable"), list_make1_impl(T_List, list_make_ptr_cell(item.arg)), stmt.is_local);
          } else {
            throw elog(21, $c, 121, 'ExecSetVariableStmt')("unexpected SET SESSION element: %s", item.defname);
          }
        }
      } else if (strcmp(stmt.name, $("TRANSACTION SNAPSHOT")) === 0) {
        const con: A_Const = list_nth_cell(stmt.args, 0).ptr_value;
        if (stmt.is_local) {
          throw ereport(21, $c, 130, 'ExecSetVariableStmt')(errcode(1088), errmsg("SET LOCAL TRANSACTION SNAPSHOT is not implemented"));
        }
        WarnNoTransactionBlock(isTopLevel, $("SET TRANSACTION"));
        ImportSnapshot((con.val as any as String).sval);
      } else {
        throw elog(21, $c, 138, 'ExecSetVariableStmt')("unexpected SET MULTI element: %s", stmt.name);
      }
      break;
    case VAR_SET_DEFAULT:
      if (stmt.is_local) {
        WarnNoTransactionBlock(isTopLevel, $("SET LOCAL"));
      }
    case VAR_RESET:
      set_config_option(stmt.name, null, (superuser() ? PGC_SUSET : PGC_USERSET) >>> 0, PGC_S_SESSION, action, true, 0, false);
      break;
    case VAR_RESET_ALL:
      ResetAllOptions();
      break;
  }
  // Invoke the post-alter hook for setting this GUC variable, by name.
  if (object_access_hook_str) {
    RunObjectPostAlterHookStr(6243, stmt.name, 4096, stmt.kind, false);
  }
}

/**
 * Get the value to assign for a VariableSetStmt, or NULL if it's RESET.
 * The result is palloc'd.
 *
 * This is exported for use by actions such as ALTER ROLE SET.
 */
export function ExtractSetVariableArgs(stmt: VariableSetStmt): Ptr {
  switch (stmt.kind) {
    case VAR_SET_VALUE:
      return flatten_set_variable_args(stmt.name, stmt.args);
    case VAR_SET_CURRENT:
      return GetConfigOptionByName(stmt.name, null, false);
    default:
      return null;
  }
}

/**
 * flatten_set_variable_args
 *   Given a parsenode List as emitted by the grammar for SET,
 *   convert to the flat string representation used by GUC.
 *
 * We need to be told the name of the variable the args are for, because
 * the flattening rules vary (ugh).
 *
 * The result is NULL if args is NIL (i.e., SET ... TO DEFAULT), otherwise
 * a palloc'd string.
 */
export function flatten_set_variable_args(name: Ptr, args: List): Ptr {
  let record: config_handle = null;
  let flags: number = 0;
  let l: ListCell = null;
  // Fast path if just DEFAULT
  if (args === null) {
    return null;
  }
  // Get flags for the variable; if it's not known, use default flags.
  // (Caller might throw error later, but not our business to do so here.)
  record = find_option(name, false, true, WARNING);
  if (record) {
    flags = record.flags;
  } else {
    flags = 0;
  }
  // Handle special cases for list input.
  if (flags & GUC_LIST_INPUT) {
    // NULL represents an empty list.
    if (list_length(args) === 1) {
      const arg: Node = list_nth_cell(args, 0).ptr_value;
      if (arg.type === T_A_Const && (arg as any as A_Const).isnull) {
        return pstrdup($(""));
      }
    }
  } else {
    // Complain if list input and non-list variable.
    if (list_length(args) !== 1) {
      throw ereport(21, $c, 234, 'flatten_set_variable_args')(errcode(50856066), errmsg("SET %s takes only one argument", name));
    }
  }
  const buf = new StringInfoData();
  initStringInfo(buf);
  // Each list member may be a plain A_Const node, or an A_Const within a
  // TypeCast; the latter case is supported only for ConstInterval arguments
  // (for SET TIME ZONE).
  for (let l__state = { l: args, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    let arg: Node = l.ptr_value;
    let val: Ptr = null;
    let typeName: TypeName = null;
    let con: A_Const = null;
    if (l !== list_head(args)) {
      appendStringInfoString(buf, $(", "));
    }
    if (arg.type === T_TypeCast) {
      const tc: TypeCast = arg as any as TypeCast;
      arg = tc.arg;
      typeName = tc.typeName;
    }
    if (arg.type !== T_A_Const) {
      throw elog(21, $c, 265, 'flatten_set_variable_args')("unrecognized node type: %d", arg.type | 0);
    }
    con = arg as any as A_Const;
    // Complain if NULL is used with a non-list variable.
    if (con.isnull) {
      throw ereport(21, $c, 270, 'flatten_set_variable_args')(errcode(50856066), errmsg("NULL is an invalid value for %s", name));
    }
    switch ((con.val as any as Node).type) {
      case T_Integer:
        appendStringInfo(buf, "%d", (con.val as any as Integer).ival);
        break;
      case T_Float:
        // represented as a string, so just copy it
        appendStringInfoString(buf, (con.val as any as Float).fval);
        break;
      case T_String:
        val = (con.val as any as String).sval;
        if (typeName !== null) {
          // Must be a ConstInterval argument for TIME ZONE. Coerce
          // to interval and back to normalize the value and account
          // for any typmod.
          const typoid = [0];
          const typmod = [0];
          let interval: Datum = 0;
          let intervalout: Ptr = null;
          // gram.y ensures this is only reachable for TIME ZONE
          typenameTypeIdAndMod(null, typeName, typoid, typmod);
          interval = DirectFunctionCall3Coll(interval_in, 0, CStringGetDatum(val), ObjectIdGetDatum(0), Int32GetDatum(typmod[0]));
          intervalout = DatumGetCString(DirectFunctionCall1Coll(interval_out, 0, interval));
          appendStringInfo(buf, "INTERVAL '%s'", intervalout);
        } else {
          // Plain string literal or identifier.  For quote mode,
          // quote it if it's not a vanilla identifier.
          if (flags & GUC_LIST_QUOTE) {
            appendStringInfoString(buf, quote_identifier(val));
          } else {
            appendStringInfoString(buf, val);
          }
        }
        break;
      default:
        throw elog(21, $c, 327, 'flatten_set_variable_args')("unrecognized node type: %d", (con.val as any as Node).type | 0);
        break;
    }
  }
  return buf.data;
}

/**
 * SetPGVariable - SET command exported as an easily-C-callable function.
 *
 * This provides access to SET TO value, as well as SET TO DEFAULT (expressed
 * by passing args == NIL), but not SET FROM CURRENT functionality.
 */
export function SetPGVariable(name: Ptr, args: List, is_local: boolean): void {
  const argstring: Ptr = flatten_set_variable_args(name, args);
  // Note SET DEFAULT (argstring == NULL) is equivalent to RESET
  set_config_option(name, argstring, (superuser() ? PGC_SUSET : PGC_USERSET) >>> 0, PGC_S_SESSION, (is_local ? GUC_ACTION_LOCAL : GUC_ACTION_SET) >>> 0, true, 0, false);
}

/** SET command wrapped as a SQL callable function. */
export function set_config_by_name(fcinfo: FunctionCallInfoBaseData): Datum {
  let name: Ptr = null;
  let value: Ptr = null;
  let new_value: Ptr = null;
  let is_local: boolean = false;
  if (fcinfo.args[0].isnull) {
    throw ereport(21, $c, 368, 'set_config_by_name')(errcode(67108994), errmsg("SET requires parameter name"));
  }
  // Get the GUC variable name
  name = text_to_cstring(DatumGetPointer(fcinfo.args[0].value));
  // Get the desired value or set to NULL for a reset request
  if (fcinfo.args[1].isnull) {
    value = null;
  } else {
    value = text_to_cstring(DatumGetPointer(fcinfo.args[1].value));
  }
  // Get the desired state of is_local. Default to false if provided value
  // is NULL
  if (fcinfo.args[2].isnull) {
    is_local = false;
  } else {
    is_local = DatumGetBool(fcinfo.args[2].value);
  }
  // Note SET DEFAULT (argstring == NULL) is equivalent to RESET
  set_config_option(name, value, (superuser() ? PGC_SUSET : PGC_USERSET) >>> 0, PGC_S_SESSION, (is_local ? GUC_ACTION_LOCAL : GUC_ACTION_SET) >>> 0, true, 0, false);
  // get the new current value
  new_value = GetConfigOptionByName(name, null, false);
  // Convert return string to text
  return cstring_to_text(new_value) ?? 0;
}

/** SHOW command */
export function GetPGVariable(name: Ptr, dest: DestReceiver): void {
  if (guc_name_compare(name, $("all")) === 0) {
    ShowAllGUCConfig(dest);
  } else {
    ShowGUCConfigOption(name, dest);
  }
}

/** Get a tuple descriptor for SHOW's result */
export function GetPGVariableResultDesc(name: Ptr): TupleDescData {
  let tupdesc: TupleDescData = null;
  if (guc_name_compare(name, $("all")) === 0) {
    // need a tuple descriptor representing three TEXT columns
    tupdesc = CreateTemplateTupleDesc(3);
    TupleDescInitEntry(tupdesc, 1, $("name"), TEXTOID, -1, 0);
    TupleDescInitEntry(tupdesc, 2, $("setting"), TEXTOID, -1, 0);
    TupleDescInitEntry(tupdesc, 3, $("description"), TEXTOID, -1, 0);
  } else {
    const varname = [null] as Arr<Ptr>;
    // Get the canonical spelling of name
    GetConfigOptionByName(name, varname, false);
    // need a tuple descriptor representing a single TEXT column
    tupdesc = CreateTemplateTupleDesc(1);
    TupleDescInitEntry(tupdesc, 1, varname[0], TEXTOID, -1, 0);
  }
  TupleDescFinalize(tupdesc);
  return tupdesc;
}

/** SHOW one variable */
export function ShowGUCConfigOption(name: Ptr, dest: DestReceiver): void {
  let tstate: TupOutputState = null;
  let tupdesc: TupleDescData = null;
  const varname = [null] as Arr<Ptr>;
  let value: Ptr = null;
  // Get the value and canonical spelling of name
  value = GetConfigOptionByName(name, varname, false);
  // need a tuple descriptor representing a single TEXT column
  tupdesc = CreateTemplateTupleDesc(1);
  TupleDescInitBuiltinEntry(tupdesc, 1, varname[0], TEXTOID, -1, 0);
  TupleDescFinalize(tupdesc);
  // prepare for projection of tuples
  tstate = begin_tup_output_tupdesc(dest, tupdesc, TTSOpsVirtual);
  // Send it
  {
    const values_ = newArray<Datum>(1, 0);
    values_[0] = cstring_to_text(value) ?? 0;
    const isnull_ = newArray(1, false);
    isnull_[0] = false;
    do_tup_output(tstate, values_, isnull_);
    pfree(DatumGetPointer(values_[0]));
  }
  end_tup_output(tstate);
}

/** SHOW ALL command */
export function ShowAllGUCConfig(dest: DestReceiver): void {
  let guc_vars: Arr<config_handle> = null;
  const num_vars = [0];
  let tstate: TupOutputState = null;
  let tupdesc: TupleDescData = null;
  // collect the variables, in sorted order
  guc_vars = get_guc_variables(num_vars);
  // need a tuple descriptor representing three TEXT columns
  tupdesc = CreateTemplateTupleDesc(3);
  TupleDescInitBuiltinEntry(tupdesc, 1, $("name"), TEXTOID, -1, 0);
  TupleDescInitBuiltinEntry(tupdesc, 2, $("setting"), TEXTOID, -1, 0);
  TupleDescInitBuiltinEntry(tupdesc, 3, $("description"), TEXTOID, -1, 0);
  TupleDescFinalize(tupdesc);
  // prepare for projection of tuples
  tstate = begin_tup_output_tupdesc(dest, tupdesc, TTSOpsVirtual);
  const isnull = [false, false, false];
  const values = newArray<Datum>(3, 0);
  for (let i: number = 0; i < num_vars[0]; i++) {
    const conf: config_handle = guc_vars[i];
    let setting: Ptr = null;
    // skip if marked NO_SHOW_ALL
    if (conf.flags & GUC_NO_SHOW_ALL) {
      continue;
    }
    // return only options visible to the current user
    if (!ConfigOptionIsVisible(conf)) {
      continue;
    }
    // assign to the values array
    values[0] = cstring_to_text(conf.name) ?? 0;
    setting = ShowGUCOption(conf, true);
    if (setting) {
      values[1] = cstring_to_text(setting) ?? 0;
      isnull[1] = false;
    } else {
      values[1] = 0;
      isnull[1] = true;
    }
    if (conf.short_desc) {
      values[2] = cstring_to_text(conf.short_desc) ?? 0;
      isnull[2] = false;
    } else {
      values[2] = 0;
      isnull[2] = true;
    }
    // send it to dest
    do_tup_output(tstate, values, isnull);
    // clean up
    pfree(DatumGetPointer(values[0]));
    if (setting) {
      pfree(setting);
      pfree(DatumGetPointer(values[1]));
    }
    if (conf.short_desc) {
      pfree(DatumGetPointer(values[2]));
    }
  }
  end_tup_output(tstate);
}

/**
 * Return some of the flags associated to the specified GUC in the shape of
 * a text array, and NULL if it does not exist.  An empty array is returned
 * if the GUC exists without any meaningful flags to show.
 */
export function pg_settings_get_flags(fcinfo: FunctionCallInfoBaseData): Datum {
  const varname: Ptr = text_to_cstring(DatumGetPointer(fcinfo.args[0].value));
  let record: config_handle = null;
  let cnt: number = 0;
  let a: ArrayType = null;
  record = find_option(varname, false, true, ERROR);
  // return NULL if no such variable
  if (record === null) {
    fcinfo.isnull = true;
    return 0;
  }
  const flags = newArray<Datum>(6, 0);
  if (record.flags & GUC_EXPLAIN) {
    flags[cnt++] = cstring_to_text($("EXPLAIN")) ?? 0;
  }
  if (record.flags & GUC_NO_RESET) {
    flags[cnt++] = cstring_to_text($("NO_RESET")) ?? 0;
  }
  if (record.flags & GUC_NO_RESET_ALL) {
    flags[cnt++] = cstring_to_text($("NO_RESET_ALL")) ?? 0;
  }
  if (record.flags & GUC_NO_SHOW_ALL) {
    flags[cnt++] = cstring_to_text($("NO_SHOW_ALL")) ?? 0;
  }
  if (record.flags & GUC_NOT_IN_SAMPLE) {
    flags[cnt++] = cstring_to_text($("NOT_IN_SAMPLE")) ?? 0;
  }
  if (record.flags & GUC_RUNTIME_COMPUTED) {
    flags[cnt++] = cstring_to_text($("RUNTIME_COMPUTED")) ?? 0;
  }
  // Returns the record as Datum
  a = construct_array_builtin(flags, cnt, TEXTOID);
  return a ?? 0;
}

/** Return whether or not the GUC variable is visible to the current user. */
export function ConfigOptionIsVisible(conf: config_handle): boolean {
  if ((conf.flags & GUC_SUPERUSER_ONLY) !== 0 && !has_privs_of_role(GetUserId(), ROLE_PG_READ_ALL_SETTINGS)) {
    return false;
  } else {
    return true;
  }
}

/** Extract fields to show in pg_settings for given variable. */
export function GetConfigOptionValues(conf: config_handle, values: Arr<Ptr>): void {
  // first get the generic attributes
  // name
  values[0] = conf.name;
  // setting: use ShowGUCOption in order to avoid duplicating the logic
  values[1] = ShowGUCOption(conf, false);
  // unit, if any (NULL is fine)
  values[2] = get_config_unit_name(conf.flags);
  // group
  values[3] = config_group_names[conf.group];
  // short_desc
  values[4] = conf.short_desc !== null ? conf.short_desc : null;
  // extra_desc
  values[5] = conf.long_desc !== null ? conf.long_desc : null;
  // context
  values[6] = GucContext_Names[conf.context];
  // vartype
  values[7] = config_type_names[conf.vartype];
  // source
  values[8] = GucSource_Names[conf.source];
  const buffer = newBytes(256);
  // now get the type specific attributes
  switch (conf.vartype) {
    case PGC_BOOL:
      {
        const lconf: config_bool = conf._bool;
        // min_val
        values[9] = null;
        // max_val
        values[10] = null;
        // enumvals
        values[11] = null;
        // boot_val
        values[12] = pstrdup(lconf.boot_val ? $("on") : $("off"));
        // reset_val
        values[13] = pstrdup(lconf.reset_val ? $("on") : $("off"));
      }
      break;
    case PGC_INT:
      {
        const lconf: config_int = conf._int;
        // min_val
        pg_snprintf(buffer, 256, "%d", lconf.min);
        values[9] = pstrdup(buffer);
        // max_val
        pg_snprintf(buffer, 256, "%d", lconf.max);
        values[10] = pstrdup(buffer);
        // enumvals
        values[11] = null;
        // boot_val
        pg_snprintf(buffer, 256, "%d", lconf.boot_val);
        values[12] = pstrdup(buffer);
        // reset_val
        pg_snprintf(buffer, 256, "%d", lconf.reset_val);
        values[13] = pstrdup(buffer);
      }
      break;
    case PGC_REAL:
      {
        const lconf: config_real = conf._real;
        // min_val
        pg_snprintf(buffer, 256, "%g", lconf.min);
        values[9] = pstrdup(buffer);
        // max_val
        pg_snprintf(buffer, 256, "%g", lconf.max);
        values[10] = pstrdup(buffer);
        // enumvals
        values[11] = null;
        // boot_val
        pg_snprintf(buffer, 256, "%g", lconf.boot_val);
        values[12] = pstrdup(buffer);
        // reset_val
        pg_snprintf(buffer, 256, "%g", lconf.reset_val);
        values[13] = pstrdup(buffer);
      }
      break;
    case PGC_STRING:
      {
        const lconf: config_string = conf._string;
        // min_val
        values[9] = null;
        // max_val
        values[10] = null;
        // enumvals
        values[11] = null;
        // boot_val
        if (lconf.boot_val === null) {
          values[12] = null;
        } else {
          values[12] = pstrdup(lconf.boot_val);
        }
        // reset_val
        if (lconf.reset_val === null) {
          values[13] = null;
        } else {
          values[13] = pstrdup(lconf.reset_val);
        }
      }
      break;
    case PGC_ENUM:
      {
        const lconf: config_enum = conf._enum;
        // min_val
        values[9] = null;
        // max_val
        values[10] = null;
        // enumvals
        // NOTE! enumvals with double quotes in them are not
        // supported!
        values[11] = config_enum_get_options(lconf, $("{\""), $("\"}"), $("\",\""));
        // boot_val
        values[12] = pstrdup(config_enum_lookup_by_value(conf, lconf.boot_val));
        // reset_val
        values[13] = pstrdup(config_enum_lookup_by_value(conf, lconf.reset_val));
      }
      break;
    default:
      {
        // should never get here, but in case we do, set 'em to NULL
        // min_val
        values[9] = null;
        // max_val
        values[10] = null;
        // enumvals
        values[11] = null;
        // boot_val
        values[12] = null;
        // reset_val
        values[13] = null;
      }
      break;
  }
  // If the setting came from a config file, set the source location. For
  // security reasons, we don't show source file/line number for
  // insufficiently-privileged users.
  if (conf.source === PGC_S_FILE && has_privs_of_role(GetUserId(), ROLE_PG_READ_ALL_SETTINGS)) {
    values[14] = conf.sourcefile;
    pg_snprintf(buffer, 256, "%d", conf.sourceline);
    values[15] = pstrdup(buffer);
  } else {
    values[14] = null;
    values[15] = null;
  }
  values[16] = conf.status & GUC_PENDING_RESTART ? $("t") : $("f");
}

/**
 * show_config_by_name - equiv to SHOW X command but implemented as
 * a function.
 */
export function show_config_by_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const varname: Ptr = text_to_cstring(DatumGetPointer(fcinfo.args[0].value));
  let varval: Ptr = null;
  // Get the value
  varval = GetConfigOptionByName(varname, null, false);
  // Convert to text
  return cstring_to_text(varval) ?? 0;
}

/**
 * show_config_by_name_missing_ok - equiv to SHOW X command but implemented as
 * a function.  If X does not exist, suppress the error and just return NULL
 * if missing_ok is true.
 */
export function show_config_by_name_missing_ok(fcinfo: FunctionCallInfoBaseData): Datum {
  const varname: Ptr = text_to_cstring(DatumGetPointer(fcinfo.args[0].value));
  const missing_ok: boolean = DatumGetBool(fcinfo.args[1].value);
  let varval: Ptr = null;
  // Get the value
  varval = GetConfigOptionByName(varname, null, missing_ok);
  // return NULL if no such variable
  if (varval === null) {
    fcinfo.isnull = true;
    return 0;
  }
  // Convert to text
  return cstring_to_text(varval) ?? 0;
}

/**
 * show_all_settings - equiv to SHOW ALL command but implemented as
 * a Table Function.
 */
export function show_all_settings(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let guc_vars: Arr<config_handle> = null;
  const num_vars = [0];
  let attinmeta: AttInMetadata = null;
  // get_guc_variables() returns an array of pointers to the live GUC
  // entries, including placeholder entries.  Loading a module while the
  // scan is in progress can replace and free the placeholder entries of
  // that module's prefix, so a value-per-call SRF holding this array across
  // calls would read freed memory. So we use the materialize mode to build
  // the whole result in one call.
  InitMaterializedSRF(fcinfo, 0);
  // metadata needed to produce tuples from raw C strings
  attinmeta = TupleDescGetAttInMetadata(rsinfo.setDesc);
  // collect the variables, in sorted order
  guc_vars = get_guc_variables(num_vars);
  // The memory used to build each row is not freed until this SRF's context
  // is torn down. That is bounded by the number of GUCs, so resetting a
  // context per row is not worth the complication.
  for (let i: number = 0; i < num_vars[0]; i++) {
    const conf: config_handle = guc_vars[i];
    let tuple: HeapTupleData = null;
    // skip if marked NO_SHOW_ALL or if not visible to current user
    if ((conf.flags & GUC_NO_SHOW_ALL) !== 0 || !ConfigOptionIsVisible(conf)) {
      continue;
    }
    const values: Arr<Ptr> = newArray(17, null);
    // extract values for the current variable
    GetConfigOptionValues(conf, values);
    // build a tuple and store it
    tuple = BuildTupleFromCStrings(attinmeta, values);
    tuplestore_puttuple(rsinfo.setResult, tuple);
  }
  return 0;
}

/**
 * show_all_file_settings
 *
 * Returns a table of all parameter settings in all configuration files
 * which includes the config file pathname, the line number, a sequence number
 * indicating the order in which the settings were encountered, the parameter
 * name and value, a bool showing if the value could be applied, and possibly
 * an associated error message.  (For problems such as syntax errors, the
 * parameter name/value might be NULL.)
 *
 * Note: no filtering is done here, instead we depend on the GRANT system
 * to prevent unprivileged users from accessing this function or the view
 * built on top of it.
 */
export function show_all_file_settings(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let conf: ConfigVariable = null;
  // Scan the config files using current context as workspace
  conf = ProcessConfigFileInternal(PGC_SIGHUP, false, DEBUG3);
  // Build a tuplestore to return our results in
  InitMaterializedSRF(fcinfo, 0);
  // Process the results and create a tuplestore
  for (let seqno: number = 1; conf !== null; conf = conf.next, seqno++) {
    const values = newArray<Datum>(7, 0);
    fillAs(values, "datum", 0, 56);
    const nulls = newArray(7, false);
    fillAs(nulls, "bool", 0, 7);
    // sourcefile
    if (conf.filename) {
      values[0] = cstring_to_text(conf.filename) ?? 0;
    } else {
      nulls[0] = true;
    }
    // sourceline (not meaningful if no sourcefile)
    if (conf.filename) {
      values[1] = Int32GetDatum(conf.sourceline);
    } else {
      nulls[1] = true;
    }
    // seqno
    values[2] = Int32GetDatum(seqno);
    // name
    if (conf.name) {
      values[3] = cstring_to_text(conf.name) ?? 0;
    } else {
      nulls[3] = true;
    }
    // setting
    if (conf.value) {
      values[4] = cstring_to_text(conf.value) ?? 0;
    } else {
      nulls[4] = true;
    }
    // applied
    values[5] = BoolGetDatum(conf.applied);
    // error
    if (conf.errmsg) {
      values[6] = cstring_to_text(conf.errmsg) ?? 0;
    } else {
      nulls[6] = true;
    }
    // shove row into tuplestore
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  return 0;
}

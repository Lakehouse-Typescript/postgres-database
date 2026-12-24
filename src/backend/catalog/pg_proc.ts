// pg_proc.c
//   routines to support manipulation of the pg_proc relation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/pg_proc.c
import { heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { equalRowTypes } from '../access/common/tupdesc.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { aclcheck_error, get_user_default_acl, object_ownercheck, recordDependencyOnNewAcl } from './aclchk.ts';
import { GetNewOidWithIndex } from './catalog.ts';
import { CheckUsageOnTypesInExpr, add_exact_object_address, collectDependenciesOfExpr, find_temp_object, free_object_addresses, new_object_addresses, record_object_address_dependencies } from './dependency.ts';
import { CatalogTupleInsert, CatalogTupleUpdate } from './indexing.ts';
import { isTempNamespace } from './namespace.ts';
import { RunObjectPostCreateHook, object_access_hook } from './objectaccess.ts';
import { getObjectDescription } from './objectaddress.ts';
import { deleteDependencyRecordsFor, recordDependencyOnCurrentExtension } from './pg_depend.ts';
import { recordDependencyOnOwner } from './pg_shdepend.ts';
import { check_sql_fn_retval, check_sql_fn_statements, prepare_sql_fn_parse_info, sql_fn_parser_setup } from '../executor/functions.ts';
import { lappend, lappend_oid, list_make1_impl } from '../nodes/list.ts';
import { exprType } from '../nodes/nodeFuncs.ts';
import { nodeToString } from '../nodes/outfuncs.ts';
import { stringToNode } from '../nodes/read.ts';
import { check_valid_internal_signature, check_valid_polymorphic_signature } from '../parser/parse_coerce.ts';
import { AcquireRewriteLocks } from '../rewrite/rewriteHandler.ts';
import { LockDatabaseObject } from '../storage/lmgr/lmgr.ts';
import { pg_analyze_and_rewrite_withcb, pg_parse_query, pg_rewrite_query } from '../tcop/postgres.ts';
import { ActivePortal } from '../tcop/pquery.ts';
import { pgstat_create_function } from '../utils/activity/pgstat_function.ts';
import { deconstruct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { format_procedure } from '../utils/adt/regproc.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { get_element_type, get_typtype } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCache3, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { errcode, errcontext_msg, errdetail, errdetail_internal, errhint, errmsg, errmsg_plural, error_context_stack, errposition, geterrposition, getinternalerrposition, internalerrposition, internalerrquery, set_error_context_stack } from '../utils/error/elog.ts';
import { load_external_function } from '../utils/fmgr/dfmgr.ts';
import { CheckFunctionValidatorAccess, OidFunctionCall1Coll, fetch_finfo_record, fmgr_internal_function, pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { build_function_result_tupdesc_d, build_function_result_tupdesc_t, get_func_arg_info, get_func_input_arg_names, get_func_result_type } from '../utils/fmgr/funcapi.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { pg_mblen_cstr, pg_mbstrlen_with_len } from '../utils/mb/mbutils.ts';
import { AtEOXact_GUC, NewGUCNestLevel, ProcessGUCArray } from '../utils/misc/guc.ts';
import { check_function_bodies } from '../utils/misc/guc_tables.ts';
import { superuser } from '../utils/misc/superuser.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { NameData } from '../../include/c.ts';
import { DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { SQLlanguageId } from '../../include/catalog/pg_language_d.ts';
import { FormData_pg_proc } from '../../include/catalog/pg_proc.ts';
import { Anum_pg_proc_oid, Anum_pg_proc_proacl, Anum_pg_proc_proallargtypes, Anum_pg_proc_proargdefaults, Anum_pg_proc_proargmodes, Anum_pg_proc_proargnames, Anum_pg_proc_proargtypes, Anum_pg_proc_probin, Anum_pg_proc_proconfig, Anum_pg_proc_procost, Anum_pg_proc_proisstrict, Anum_pg_proc_prokind, Anum_pg_proc_prolang, Anum_pg_proc_proleakproof, Anum_pg_proc_proname, Anum_pg_proc_pronamespace, Anum_pg_proc_pronargdefaults, Anum_pg_proc_pronargs, Anum_pg_proc_proowner, Anum_pg_proc_proparallel, Anum_pg_proc_proretset, Anum_pg_proc_prorettype, Anum_pg_proc_prorows, Anum_pg_proc_prosecdef, Anum_pg_proc_prosqlbody, Anum_pg_proc_prosrc, Anum_pg_proc_prosupport, Anum_pg_proc_protrftypes, Anum_pg_proc_provariadic, Anum_pg_proc_provolatile, Natts_pg_proc, PROARGMODE_IN, PROARGMODE_INOUT, PROARGMODE_OUT, PROARGMODE_TABLE, PROARGMODE_VARIADIC, PROKIND_AGGREGATE, PROKIND_PROCEDURE, ProcedureOidIndexId, ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { ANYARRAYOID, ANYCOMPATIBLEARRAYOID, ANYCOMPATIBLEOID, ANYELEMENTOID, ANYOID, CHAROID, OIDOID, RECORDARRAYOID, RECORDOID, TYPTYPE_PSEUDO, VOIDOID } from '../../include/catalog/pg_type_d.ts';
import { PROCNAMEARGSNSP, PROCOID } from '../../include/catalog/syscache_ids.ts';
import { T_List } from '../../include/nodes/nodes.ts';
import { OBJECT_FUNCTION } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell, list_nth_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { FUNC_MAX_ARGS } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessExclusiveLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_NOT_OWNER } from '../../include/utils/acl.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { ErrorContextCallback } from '../../include/utils/elog.ts';
import { GUC_ACTION_SAVE, PGC_SUSET, PGC_S_SESSION, PGC_USERSET } from '../../include/utils/guc.ts';
import { PORTAL_ACTIVE } from '../../include/utils/portal.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, arrAt, elemAt, memOf, newArray, offOf, ptrTo, readI32, toInt8 } from '../../runtime/c.ts';
import { BoolGetDatum, CharGetDatum, DatumGetObjectId, DatumGetPointer, Float4GetDatum, NameGetDatum, ObjectIdGetDatum, UInt16GetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp, strlen, strncmp } from '../../runtime/libc.ts';
import type { ObjectAddresses } from './dependency.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { oidvector } from '../../include/c.ts';
import type { SQLFunctionParseInfo } from '../../include/executor/functions.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { Query, RawStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export class parse_error_callback_arg extends Struct {
  proname: Ptr = null;
  prosrc: Ptr = null;
  $copy(s: any): void { this.proname = s.proname; this.prosrc = s.prosrc; }
  $clear(): void { this.proname = null; this.prosrc = null; }
  static at(p: parse_error_callback_arg, i: number): parse_error_callback_arg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["proname", 0, "ptr", 0], ["prosrc", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'pg_proc.c';

/**
 *   ProcedureCreate
 *
 * procedureName: string name of routine (proname)
 * procNamespace: OID of namespace (pronamespace)
 * replace: true to allow replacement of an existing pg_proc entry
 * returnsSet: returns set? (proretset)
 * returnType: OID of result type (prorettype)
 * proowner: OID of owner role (proowner)
 * languageObjectId: OID of function language (prolang)
 * languageValidator: OID of validator function to apply, if any
 * prosrc: string form of function definition (prosrc)
 * probin: string form of binary reference, or NULL (probin)
 * prosqlbody: Node tree of pre-parsed SQL body, or NULL (prosqlbody)
 * prokind: function/aggregate/procedure/etc code (prokind)
 * security_definer: security definer? (prosecdef)
 * isLeakProof: leak proof? (proleakproof)
 * isStrict: strict? (proisstrict)
 * volatility: volatility code (provolatile)
 * parallel: parallel safety code (proparallel)
 * parameterTypes: input parameter types, as an oidvector (proargtypes)
 * allParameterTypes: all parameter types, as an OID array (proallargtypes)
 * parameterModes: parameter modes, as a "char" array (proargmodes)
 * parameterNames: parameter names, as a text array (proargnames)
 * parameterDefaults: defaults, as a List of Node trees (proargdefaults)
 * trftypes: transformable type OIDs, as an OID array (protrftypes)
 * trfoids: List of transform OIDs that routine should depend on
 * proconfig: GUC set clauses, as a text array (proconfig)
 * prosupport: OID of support function, if any (prosupport)
 * procost: cost factor (procost)
 * prorows: estimated output rows for a SRF (prorows)
 *
 * Note: allParameterTypes, parameterModes, parameterNames, trftypes, and proconfig
 * are either arrays of the proper types or NULL.  We declare them Datum,
 * not "ArrayType *", to avoid importing array.h into pg_proc.h.
 */
export function ProcedureCreate(procedureName: Ptr, procNamespace: Oid, replace: boolean, returnsSet: boolean, returnType: Oid, proowner: Oid, languageObjectId: Oid, languageValidator: Oid, prosrc: Ptr, probin: Ptr, prosqlbody: Node, prokind: number, security_definer: boolean, isLeakProof: boolean, isStrict: boolean, volatility: number, parallel: number, parameterTypes: oidvector, allParameterTypes: Datum, parameterModes: Datum, parameterNames: Datum, parameterDefaults: List, trftypes: Datum, trfoids: List, proconfig: Datum, prosupport: Oid, procost: number, prorows: number): ObjectAddress {
  let retval: Oid = 0;
  let parameterCount: number = 0;
  let allParamCount: number = 0;
  let allParams: Arr<Oid> = null;
  let paramModes: Ptr = null;
  let variadicType: Oid = InvalidOid;
  let proacl: ArrayType = null;
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let oldtup: HeapTupleData = null;
  let tupDesc: TupleDescData = null;
  let is_update: boolean = false;
  let detailmsg: Ptr = null;
  let i: number = 0;
  let addrs: ObjectAddresses = null;
  // sanity checks
  parameterCount = parameterTypes.dim1;
  if (parameterCount < 0 || parameterCount > FUNC_MAX_ARGS) {
    throw ereport(21, $c, 159, 'ProcedureCreate')(errcode(50856197), errmsg_plural($("functions cannot have more than %d argument"), $("functions cannot have more than %d arguments"), 100, 100));
  }
  // note: the above is correct, we do NOT count output arguments
  // Deconstruct array inputs
  if (allParameterTypes !== 0) {
    // We expect the array to be a 1-D OID array; verify that. We don't
    // need to use deconstruct_array() since the array data is just going
    // to look like a C array of OID values.
    const allParamArray: ArrayType = ArrayType.of(DatumGetPointer(allParameterTypes));
    allParamCount = readI32(allParamArray.$add(ArrayType.$size));
    if (allParamArray.ndim !== 1 || allParamCount <= 0 || allParamArray.dataoffset !== 0 || allParamArray.elemtype !== OIDOID) {
      throw elog(21, $c, 182, 'ProcedureCreate')("allParameterTypes is not a 1-D Oid array");
    }
    allParams = arrAt(allParamArray.$add(allParamArray.dataoffset !== 0 ? allParamArray.dataoffset : alignDown(ArrayType.$size + 8 * allParamArray.ndim + 7, 8)), "u32");
    // we assume caller got the contents right
  } else {
    allParamCount = parameterCount;
    allParams = parameterTypes.values;
  }
  if (parameterModes !== 0) {
    // We expect the array to be a 1-D CHAR array; verify that. We don't
    // need to use deconstruct_array() since the array data is just going
    // to look like a C array of char values.
    const modesArray: ArrayType = ArrayType.of(DatumGetPointer(parameterModes));
    if (modesArray.ndim !== 1 || readI32(modesArray.$add(ArrayType.$size)) !== allParamCount || modesArray.dataoffset !== 0 || modesArray.elemtype !== CHAROID) {
      throw elog(21, $c, 206, 'ProcedureCreate')("parameterModes is not a 1-D char array");
    }
    paramModes = modesArray.$add(modesArray.dataoffset !== 0 ? modesArray.dataoffset : alignDown(ArrayType.$size + 8 * modesArray.ndim + 7, 8));
  }
  // Do not allow polymorphic return type unless there is a polymorphic
  // input argument that we can use to deduce the actual return type.
  detailmsg = check_valid_polymorphic_signature(returnType, parameterTypes.values, parameterCount);
  if (detailmsg) {
    throw ereport(21, $c, 218, 'ProcedureCreate')(errcode(50724996), errmsg("cannot determine result data type"), errdetail_internal("%s", detailmsg));
  }
  // Also, do not allow return type INTERNAL unless at least one input
  // argument is INTERNAL.
  detailmsg = check_valid_internal_signature(returnType, parameterTypes.values, parameterCount);
  if (detailmsg) {
    throw ereport(21, $c, 231, 'ProcedureCreate')(errcode(50724996), errmsg("unsafe use of pseudo-type \"internal\""), errdetail_internal("%s", detailmsg));
  }
  // Apply the same tests to any OUT arguments.
  if (allParameterTypes !== 0) {
    for (i = 0; i < allParamCount; i++) {
      if (paramModes === null || paramModes.$m.i8[paramModes.$o + i] === PROARGMODE_IN || paramModes.$m.i8[paramModes.$o + i] === PROARGMODE_VARIADIC) {
        continue;
      }
      // ignore input-only params
      detailmsg = check_valid_polymorphic_signature(allParams[i], parameterTypes.values, parameterCount);
      if (detailmsg) {
        throw ereport(21, $c, 252, 'ProcedureCreate')(errcode(50724996), errmsg("cannot determine result data type"), errdetail_internal("%s", detailmsg));
      }
      detailmsg = check_valid_internal_signature(allParams[i], parameterTypes.values, parameterCount);
      if (detailmsg) {
        throw ereport(21, $c, 260, 'ProcedureCreate')(errcode(50724996), errmsg("unsafe use of pseudo-type \"internal\""), errdetail_internal("%s", detailmsg));
      }
    }
  }
  // Identify variadic argument type, if any
  if (paramModes !== null) {
    // Only the last input parameter can be variadic; if it is, save its
    // element type.  Errors here are just elog since caller should have
    // checked this already.
    for (i = 0; i < allParamCount; i++) {
      switch (paramModes.$m.i8[paramModes.$o + i]) {
        case PROARGMODE_IN:
        case PROARGMODE_INOUT:
          if (variadicType !== 0) {
            throw elog(21, $c, 282, 'ProcedureCreate')("variadic parameter must be last");
          }
          break;
        case PROARGMODE_OUT:
          if (variadicType !== 0 && prokind === PROKIND_PROCEDURE) {
            throw elog(21, $c, 286, 'ProcedureCreate')("variadic parameter must be last");
          }
          break;
        case PROARGMODE_TABLE:
          // okay
          break;
        case PROARGMODE_VARIADIC:
          if (variadicType !== 0) {
            throw elog(21, $c, 293, 'ProcedureCreate')("variadic parameter must be last");
          }
          switch (allParams[i]) {
            case ANYOID:
              variadicType = ANYOID;
              break;
            case ANYARRAYOID:
              variadicType = ANYELEMENTOID;
              break;
            case ANYCOMPATIBLEARRAYOID:
              variadicType = ANYCOMPATIBLEOID;
              break;
            default:
              variadicType = get_element_type(allParams[i]);
              if (variadicType === 0) {
                throw elog(21, $c, 308, 'ProcedureCreate')("variadic parameter is not an array");
              }
              break;
          }
          break;
        default:
          throw elog(21, $c, 313, 'ProcedureCreate')("invalid parameter mode '%c'", paramModes.$m.i8[paramModes.$o + i]);
          break;
      }
    }
  }
  const replaces = newArray(30, false);
  const values = newArray<Datum>(30, 0);
  const nulls = newArray(30, false);
  // All seems OK; prepare the data to be inserted into pg_proc.
  for (i = 0; i < Natts_pg_proc; ++i) {
    nulls[i] = false;
    values[i] = 0;
    replaces[i] = true;
  }
  const procname = NameData.alloc();
  namestrcpy(procname, procedureName);
  values[Anum_pg_proc_proname - 1] = NameGetDatum(procname);
  values[Anum_pg_proc_pronamespace - 1] = ObjectIdGetDatum(procNamespace);
  values[Anum_pg_proc_proowner - 1] = ObjectIdGetDatum(proowner);
  values[Anum_pg_proc_prolang - 1] = ObjectIdGetDatum(languageObjectId);
  values[Anum_pg_proc_procost - 1] = Float4GetDatum(procost);
  values[Anum_pg_proc_prorows - 1] = Float4GetDatum(prorows);
  values[Anum_pg_proc_provariadic - 1] = ObjectIdGetDatum(variadicType);
  values[Anum_pg_proc_prosupport - 1] = ObjectIdGetDatum(prosupport);
  values[Anum_pg_proc_prokind - 1] = CharGetDatum(prokind);
  values[Anum_pg_proc_prosecdef - 1] = BoolGetDatum(security_definer);
  values[Anum_pg_proc_proleakproof - 1] = BoolGetDatum(isLeakProof);
  values[Anum_pg_proc_proisstrict - 1] = BoolGetDatum(isStrict);
  values[Anum_pg_proc_proretset - 1] = BoolGetDatum(returnsSet);
  values[Anum_pg_proc_provolatile - 1] = CharGetDatum(volatility);
  values[Anum_pg_proc_proparallel - 1] = CharGetDatum(parallel);
  values[Anum_pg_proc_pronargs - 1] = UInt16GetDatum(parameterCount & 0xffff);
  values[Anum_pg_proc_pronargdefaults - 1] = UInt16GetDatum(list_length(parameterDefaults) & 0xffff);
  values[Anum_pg_proc_prorettype - 1] = ObjectIdGetDatum(returnType);
  values[Anum_pg_proc_proargtypes - 1] = parameterTypes ?? 0;
  if (allParameterTypes !== 0) {
    values[Anum_pg_proc_proallargtypes - 1] = allParameterTypes;
  } else {
    nulls[Anum_pg_proc_proallargtypes - 1] = true;
  }
  if (parameterModes !== 0) {
    values[Anum_pg_proc_proargmodes - 1] = parameterModes;
  } else {
    nulls[Anum_pg_proc_proargmodes - 1] = true;
  }
  if (parameterNames !== 0) {
    values[Anum_pg_proc_proargnames - 1] = parameterNames;
  } else {
    nulls[Anum_pg_proc_proargnames - 1] = true;
  }
  if (parameterDefaults !== null) {
    values[Anum_pg_proc_proargdefaults - 1] = cstring_to_text(nodeToString(parameterDefaults)) ?? 0;
  } else {
    nulls[Anum_pg_proc_proargdefaults - 1] = true;
  }
  if (trftypes !== 0) {
    values[Anum_pg_proc_protrftypes - 1] = trftypes;
  } else {
    nulls[Anum_pg_proc_protrftypes - 1] = true;
  }
  values[Anum_pg_proc_prosrc - 1] = cstring_to_text(prosrc) ?? 0;
  if (probin) {
    values[Anum_pg_proc_probin - 1] = cstring_to_text(probin) ?? 0;
  } else {
    nulls[Anum_pg_proc_probin - 1] = true;
  }
  if (prosqlbody) {
    values[Anum_pg_proc_prosqlbody - 1] = cstring_to_text(nodeToString(prosqlbody)) ?? 0;
  } else {
    nulls[Anum_pg_proc_prosqlbody - 1] = true;
  }
  if (proconfig !== 0) {
    values[Anum_pg_proc_proconfig - 1] = proconfig;
  } else {
    nulls[Anum_pg_proc_proconfig - 1] = true;
  }
  // proacl will be determined later
  rel = table_open(ProcedureRelationId, RowExclusiveLock);
  tupDesc = rel.rd_att;
  // Check for pre-existing definition
  oldtup = SearchSysCache3(PROCNAMEARGSNSP, procedureName ?? 0, parameterTypes ?? 0, ObjectIdGetDatum(procNamespace));
  if (oldtup !== null) {
    // There is one; okay to replace it?
    const oldproc: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(oldtup));
    let proargnames: Datum = 0;
    const isnull = [false];
    let dropcmd: Ptr = null;
    if (!replace) {
      throw ereport(21, $c, 403, 'ProcedureCreate')(errcode(50884740), errmsg("function \"%s\" already exists with same argument types", procedureName));
    }
    // The row-locking on the pg_proc row is generally enough protection
    // from concurrently DROPping the function, but acquire a heavy-weight
    // lock on the function anyway, so that other DDL commands that depend
    // on the details of the function can prevent the function from being
    // concurrently modified.  And you get nicer error message on
    // conflicting ALTER FUNCTION commands than "row concurrently
    // updated".
    LockDatabaseObject(ProcedureRelationId, oldproc.oid, 0, AccessExclusiveLock);
    if (!object_ownercheck(ProcedureRelationId, oldproc.oid, proowner)) {
      aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_FUNCTION, procedureName);
    }
    // Not okay to change routine kind
    if (oldproc.prokind !== prokind) {
      throw ereport(21, $c, 425, 'ProcedureCreate')(errcode(151027844), errmsg("cannot change routine kind"), oldproc.prokind === 97 /* 'a' */ ? errdetail("\"%s\" is an aggregate function.", procedureName) : oldproc.prokind === 102 /* 'f' */ ? errdetail("\"%s\" is a function.", procedureName) : oldproc.prokind === 112 /* 'p' */ ? errdetail("\"%s\" is a procedure.", procedureName) : oldproc.prokind === 119 /* 'w' */ ? errdetail("\"%s\" is a window function.", procedureName) : 0);
    }
    dropcmd = prokind === PROKIND_PROCEDURE ? $("DROP PROCEDURE") : prokind === PROKIND_AGGREGATE ? $("DROP AGGREGATE") : $("DROP FUNCTION");
    // Not okay to change the return type of the existing proc, since
    // existing rules, views, etc may depend on the return type.
    //
    // In case of a procedure, a changing return type means that whether
    // the procedure has output parameters was changed.  Since there is no
    // user visible return type, we produce a more specific error message.
    if (returnType !== oldproc.prorettype || returnsSet !== oldproc.proretset) {
      throw ereport(21, $c, 452, 'ProcedureCreate')(errcode(50724996), prokind === 112 /* 'p' */ ? errmsg("cannot change whether a procedure has output parameters") : errmsg("cannot change return type of existing function"), errhint("Use %s %s first.", dropcmd, format_procedure(oldproc.oid)));
    }
    // translator: first %s is DROP FUNCTION, DROP PROCEDURE, or DROP
    // AGGREGATE
    // If it returns RECORD, check for possible change of record type
    // implied by OUT parameters
    if (returnType === RECORDOID) {
      let olddesc: TupleDescData = null;
      let newdesc: TupleDescData = null;
      olddesc = build_function_result_tupdesc_t(oldtup);
      newdesc = build_function_result_tupdesc_d(prokind, allParameterTypes, parameterModes, parameterNames);
      if (olddesc === null && newdesc === null) {
      // ok, both are runtime-defined RECORDs
      } else if (olddesc === null || newdesc === null || !equalRowTypes(olddesc, newdesc)) {
        throw ereport(21, $c, 484, 'ProcedureCreate')(errcode(50724996), errmsg("cannot change return type of existing function"), errdetail("Row type defined by OUT parameters is different."), errhint("Use %s %s first.", dropcmd, format_procedure(oldproc.oid)));
      }
      // translator: first %s is DROP FUNCTION or DROP PROCEDURE
    }
    // If there were any named input parameters, check to make sure the
    // names have not been changed, as this could break existing calls. We
    // allow adding names to formerly unnamed parameters, though.
    proargnames = SysCacheGetAttr(PROCNAMEARGSNSP, oldtup, Anum_pg_proc_proargnames, isnull);
    if (!isnull[0]) {
      let proargmodes: Datum = 0;
      const old_arg_names = [null] as Arr<Arr<Ptr>>;
      const new_arg_names = [null] as Arr<Arr<Ptr>>;
      let n_old_arg_names: number = 0;
      let n_new_arg_names: number = 0;
      let j: number = 0;
      proargmodes = SysCacheGetAttr(PROCNAMEARGSNSP, oldtup, Anum_pg_proc_proargmodes, isnull);
      if (isnull[0]) {
        proargmodes = 0; // just to be sure
      }
      n_old_arg_names = get_func_input_arg_names(proargnames, proargmodes, old_arg_names);
      n_new_arg_names = get_func_input_arg_names(parameterNames, parameterModes, new_arg_names);
      for (j = 0; j < n_old_arg_names; j++) {
        if (old_arg_names[0][j] === null) {
          continue;
        }
        if (j >= n_new_arg_names || new_arg_names[0][j] === null || strcmp(old_arg_names[0][j], new_arg_names[0][j]) !== 0) {
          throw ereport(21, $c, 529, 'ProcedureCreate')(errcode(50724996), errmsg("cannot change name of input parameter \"%s\"", old_arg_names[0][j]), errhint("Use %s %s first.", dropcmd, format_procedure(oldproc.oid)));
        }
        // translator: first %s is DROP FUNCTION or DROP PROCEDURE
      }
    }
    // If there are existing defaults, check compatibility: redefinition
    // must not remove any defaults nor change their types.  (Removing a
    // default might cause a function to fail to satisfy an existing call.
    // Changing type would only be possible if the associated parameter is
    // polymorphic, and in such cases a change of default type might alter
    // the resolved output type of existing calls.)
    if (oldproc.pronargdefaults !== 0) {
      let proargdefaults: Datum = 0;
      let oldDefaults: List = null;
      let oldlc: ListCell = null;
      let newlc: ListCell = null;
      if (list_length(parameterDefaults) < oldproc.pronargdefaults) {
        throw ereport(21, $c, 556, 'ProcedureCreate')(errcode(50724996), errmsg("cannot remove parameter defaults from existing function"), errhint("Use %s %s first.", dropcmd, format_procedure(oldproc.oid)));
      }
      // translator: first %s is DROP FUNCTION or DROP PROCEDURE
      proargdefaults = SysCacheGetAttrNotNull(PROCNAMEARGSNSP, oldtup, Anum_pg_proc_proargdefaults);
      oldDefaults = stringToNode(text_to_cstring(DatumGetPointer(proargdefaults)));
      // new list can have more defaults than old, advance over 'em
      newlc = list_nth_cell(parameterDefaults, list_length(parameterDefaults) - oldproc.pronargdefaults);
      for (let oldlc__state = { l: oldDefaults, i: 0 } as ForEachState; oldlc__state.l !== null && oldlc__state.i < oldlc__state.l.length ? (oldlc = ListCell.at(oldlc__state.l.elements, oldlc__state.i), 1) : (oldlc = null, 0); oldlc__state.i++) {
        const oldDef: Node = oldlc.ptr_value;
        const newDef: Node = newlc.ptr_value;
        if (exprType(oldDef) !== exprType(newDef)) {
          throw ereport(21, $c, 580, 'ProcedureCreate')(errcode(50724996), errmsg("cannot change data type of existing parameter default value"), errhint("Use %s %s first.", dropcmd, format_procedure(oldproc.oid)));
        }
        // translator: first %s is DROP FUNCTION or DROP PROCEDURE
        newlc = lnext(parameterDefaults, newlc);
      }
    }
    // Do not change existing oid, ownership or permissions, either.  Note
    // dependency-update code below has to agree with this decision.
    replaces[Anum_pg_proc_oid - 1] = false;
    replaces[Anum_pg_proc_proowner - 1] = false;
    replaces[Anum_pg_proc_proacl - 1] = false;
    // Okay, do it...
    tup = heap_modify_tuple(oldtup, tupDesc, values, nulls, replaces);
    CatalogTupleUpdate(rel, tup.t_self, tup);
    ReleaseSysCache(oldtup);
    is_update = true;
  } else {
    // Creating a new procedure
    let newOid: Oid = 0;
    // First, get default permissions and set up proacl
    proacl = get_user_default_acl(OBJECT_FUNCTION, proowner, procNamespace);
    if (proacl !== null) {
      values[Anum_pg_proc_proacl - 1] = proacl ?? 0;
    } else {
      nulls[Anum_pg_proc_proacl - 1] = true;
    }
    newOid = GetNewOidWithIndex(rel, ProcedureOidIndexId, Anum_pg_proc_oid);
    values[Anum_pg_proc_oid - 1] = ObjectIdGetDatum(newOid);
    tup = heap_form_tuple(tupDesc, values, nulls);
    CatalogTupleInsert(rel, tup);
    is_update = false;
  }
  retval = FormData_pg_proc.of(GETSTRUCT(tup)).oid;
  // Create dependencies for the new function.  If we are updating an
  // existing function, first delete any existing pg_depend entries.
  // (However, since we are not changing ownership or permissions, the
  // shared dependencies do *not* need to change, and we leave them alone.)
  if (is_update) {
    deleteDependencyRecordsFor(ProcedureRelationId, retval, true);
  }
  addrs = new_object_addresses();
  const myself = new ObjectAddress();
  myself.classId = 1255;
  myself.objectId = retval;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  // dependency on namespace
  referenced.classId = 2615;
  referenced.objectId = procNamespace;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  // dependency on implementation language
  referenced.classId = 2612;
  referenced.objectId = languageObjectId;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  // dependency on return type
  referenced.classId = 1247;
  referenced.objectId = returnType;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  // dependency on parameter types
  for (i = 0; i < allParamCount; i++) {
    referenced.classId = 1247;
    referenced.objectId = allParams[i];
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  // dependency on transforms, if any
  {
    let transformid: Oid = 0;
    let transformid__outerloop: Oid = 1;
    for (; transformid__outerloop; transformid__outerloop = 0) {
      for (let transformid__state = { l: trfoids, i: 0 } as ForEachState; transformid__state.l !== null && transformid__state.i < transformid__state.l.length && (transformid = ListCell.at(transformid__state.l.elements, transformid__state.i).oid_value, true); transformid__state.i++) {
        referenced.classId = 3576;
        referenced.objectId = transformid;
        referenced.objectSubId = 0;
        add_exact_object_address(referenced, addrs);
      }
    }
  }
  // dependency on support function, if any
  if (prosupport !== 0) {
    referenced.classId = 1255;
    referenced.objectId = prosupport;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  // dependencies appearing in new-style SQL routine body
  if (languageObjectId === SQLlanguageId && prosqlbody !== null) {
    CheckUsageOnTypesInExpr(prosqlbody, null, GetUserId());
    collectDependenciesOfExpr(addrs, prosqlbody, null);
  }
  // dependency on parameter default expressions
  if (parameterDefaults) {
    CheckUsageOnTypesInExpr(parameterDefaults as any as Node, null, GetUserId());
    collectDependenciesOfExpr(addrs, parameterDefaults as any as Node, null);
  }
  const temp_object = new ObjectAddress();
  // Now that we have all the normal dependencies, thumb through them and
  // warn if any are to temporary objects.  This informs the user if their
  // supposedly non-temp function will silently go away at session exit, due
  // to a dependency on a temp object.  However, do not complain when a
  // function created in our own pg_temp namespace refers to other objects
  // in that namespace, since then they'll have similar lifespans anyway.
  if (find_temp_object(addrs, isTempNamespace(procNamespace), temp_object)) {
    ereport(18, $c, 699, 'ProcedureCreate')?.(errmsg("function \"%s\" will be effectively temporary", procedureName), errdetail("It depends on temporary %s.", getObjectDescription(temp_object, false)));
  }
  // Now record all normal dependencies at once.  This will also remove any
  // duplicates in the list.  (Role and extension dependencies are handled
  // separately below.  Role dependencies would have to be separate anyway
  // since they are shared dependencies.  An extension dependency could be
  // folded into the addrs list, but pg_depend.c doesn't make that easy, and
  // it won't duplicate anything we've collected so far anyway.)
  record_object_address_dependencies(myself, addrs, DEPENDENCY_NORMAL);
  free_object_addresses(addrs);
  // dependency on owner
  if (!is_update) {
    recordDependencyOnOwner(ProcedureRelationId, retval, proowner);
  }
  // dependency on any roles mentioned in ACL
  if (!is_update) {
    recordDependencyOnNewAcl(ProcedureRelationId, retval, 0, proowner, proacl);
  }
  // dependency on extension
  recordDependencyOnCurrentExtension(myself, is_update);
  heap_freetuple(tup);
  // Post creation hook for new function
  if (object_access_hook) {
    RunObjectPostCreateHook(1255, retval, 0, false);
  }
  table_close(rel, RowExclusiveLock);
  // Verify function body
  if (languageValidator !== 0) {
    let set_items: ArrayType = null;
    let save_nestlevel: number = 0;
    // Advance command counter so new tuple can be seen by validator
    CommandCounterIncrement();
    // Set per-function configuration parameters so that the validation is
    // done with the environment the function expects.  However, if
    // check_function_bodies is off, we don't do this, because that would
    // create dump ordering hazards that pg_dump doesn't know how to deal
    // with.  (For example, a SET clause might refer to a not-yet-created
    // text search configuration.)  This means that the validator
    // shouldn't complain about anything that might depend on a GUC
    // parameter when check_function_bodies is off.
    if (check_function_bodies) {
      set_items = ArrayType.of(DatumGetPointer(proconfig));
      if (set_items) { // Need a new GUC nesting level
        save_nestlevel = NewGUCNestLevel();
        ProcessGUCArray(set_items, (superuser() ? PGC_SUSET : PGC_USERSET) >>> 0, PGC_S_SESSION, GUC_ACTION_SAVE);
      }
    }
    OidFunctionCall1Coll(languageValidator, 0, ObjectIdGetDatum(retval));
    if (set_items) {
      AtEOXact_GUC(true, save_nestlevel);
    }
  }
  // ensure that stats are dropped if transaction aborts
  if (!is_update) {
    pgstat_create_function(retval);
  }
  return myself;
}

/**
 * Validator for internal functions
 *
 * Check that the given internal function name (the "prosrc" value) is
 * a known builtin function.
 */
export function fmgr_internal_validator(fcinfo: FunctionCallInfoBaseData): Datum {
  const funcoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let tuple: HeapTupleData = null;
  let tmp: Datum = 0;
  let prosrc: Ptr = null;
  if (!CheckFunctionValidatorAccess(fcinfo.flinfo.fn_oid, funcoid)) {
    return 0;
  }
  // We do not honor check_function_bodies since it's unlikely the function
  // name will be found later if it isn't there now.
  tuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcoid));
  if (tuple === null) {
    throw elog(21, $c, 807, 'fmgr_internal_validator')("cache lookup failed for function %u", funcoid);
  }
  tmp = SysCacheGetAttrNotNull(PROCOID, tuple, Anum_pg_proc_prosrc);
  prosrc = text_to_cstring(DatumGetPointer(tmp));
  if (fmgr_internal_function(prosrc) === InvalidOid) {
    throw ereport(21, $c, 813, 'fmgr_internal_validator')(errcode(52461700), errmsg("there is no built-in function named \"%s\"", prosrc));
  }
  ReleaseSysCache(tuple);
  return 0;
}

/**
 * Validator for C language functions
 *
 * Make sure that the library file exists, is loadable, and contains
 * the specified link symbol. Also check for a valid function
 * information record.
 */
export function fmgr_c_validator(fcinfo: FunctionCallInfoBaseData): Datum {
  const funcoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const libraryhandle = [null] as Arr<any>;
  let tuple: HeapTupleData = null;
  let tmp: Datum = 0;
  let prosrc: Ptr = null;
  let probin: Ptr = null;
  if (!CheckFunctionValidatorAccess(fcinfo.flinfo.fn_oid, funcoid)) {
    return 0;
  }
  // It'd be most consistent to skip the check if !check_function_bodies,
  // but the purpose of that switch is to be helpful for pg_dump loading,
  // and for pg_dump loading it's much better if we *do* check.
  tuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcoid));
  if (tuple === null) {
    throw elog(21, $c, 853, 'fmgr_c_validator')("cache lookup failed for function %u", funcoid);
  }
  tmp = SysCacheGetAttrNotNull(PROCOID, tuple, Anum_pg_proc_prosrc);
  prosrc = text_to_cstring(DatumGetPointer(tmp));
  tmp = SysCacheGetAttrNotNull(PROCOID, tuple, Anum_pg_proc_probin);
  probin = text_to_cstring(DatumGetPointer(tmp));
  load_external_function(probin, prosrc, true, libraryhandle);
  fetch_finfo_record(libraryhandle[0], prosrc);
  ReleaseSysCache(tuple);
  return 0;
}

/**
 * Validator for SQL language functions
 *
 * Parse it here in order to be sure that it contains no syntax errors.
 */
export function fmgr_sql_validator(fcinfo: FunctionCallInfoBaseData): Datum {
  const funcoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let tuple: HeapTupleData = null;
  let proc: FormData_pg_proc = null;
  let raw_parsetree_list: List = null;
  let querytree_list: List = null;
  let lc: ListCell = null;
  const isnull = [false];
  let tmp: Datum = 0;
  let prosrc: Ptr = null;
  let haspolyarg: boolean = false;
  const argtypes = [null] as Arr<Arr<Oid>>;
  const argnames = [null] as Arr<Arr<Ptr>>;
  const argmodes = [null] as Arr<Ptr>;
  let numargs: number = 0;
  let i: number = 0;
  if (!CheckFunctionValidatorAccess(fcinfo.flinfo.fn_oid, funcoid)) {
    return 0;
  }
  tuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcoid));
  if (tuple === null) {
    throw elog(21, $c, 901, 'fmgr_sql_validator')("cache lookup failed for function %u", funcoid);
  }
  proc = FormData_pg_proc.of(GETSTRUCT(tuple));
  // Disallow pseudotype result
  // except for RECORD, VOID, or polymorphic
  if (get_typtype(proc.prorettype) === TYPTYPE_PSEUDO && proc.prorettype !== RECORDOID && proc.prorettype !== VOIDOID && !(proc.prorettype === 2283 || proc.prorettype === 2277 || proc.prorettype === 2776 || proc.prorettype === 3500 || proc.prorettype === 3831 || proc.prorettype === 4537 || (proc.prorettype === 5077 || proc.prorettype === 5078 || proc.prorettype === 5079 || proc.prorettype === 5080 || proc.prorettype === 4538))) {
    throw ereport(21, $c, 910, 'fmgr_sql_validator')(errcode(50724996), errmsg("SQL functions cannot return type %s", format_type_be(proc.prorettype)));
  }
  // Disallow pseudotypes in arguments (either IN or OUT)
  // except for polymorphic, or RECORD/RECORD[] as an output column type
  haspolyarg = false;
  numargs = get_func_arg_info(tuple, argtypes, argnames, argmodes);
  for (i = 0; i < numargs; i++) {
    const argmode: number = toInt8(argmodes[0] ? argmodes[0].$i8(i) : PROARGMODE_IN);
    if (get_typtype(argtypes[0][i]) !== TYPTYPE_PSEUDO) {
      continue;
    }
    if (argtypes[0][i] === 2283 || argtypes[0][i] === 2277 || argtypes[0][i] === 2776 || argtypes[0][i] === 3500 || argtypes[0][i] === 3831 || argtypes[0][i] === 4537 || (argtypes[0][i] === 5077 || argtypes[0][i] === 5078 || argtypes[0][i] === 5079 || argtypes[0][i] === 5080 || argtypes[0][i] === 4538)) {
      haspolyarg = true;
      continue;
    }
    if ((argtypes[0][i] === RECORDOID || argtypes[0][i] === RECORDARRAYOID) && (argmode === PROARGMODE_OUT || argmode === PROARGMODE_TABLE)) {
      continue;
    }
    throw ereport(21, $c, 936, 'fmgr_sql_validator')(errcode(50724996), errmsg("SQL functions cannot have arguments of type %s", format_type_be(argtypes[0][i])));
  }
  // Postpone body checks if !check_function_bodies
  if (check_function_bodies) {
    tmp = SysCacheGetAttrNotNull(PROCOID, tuple, Anum_pg_proc_prosrc);
    prosrc = text_to_cstring(DatumGetPointer(tmp));
    const callback_arg = new parse_error_callback_arg();
    // Setup error traceback support for ereport().
    callback_arg.proname = proc.proname.data;
    callback_arg.prosrc = prosrc;
    const sqlerrcontext = new ErrorContextCallback();
    sqlerrcontext.callback = sql_function_parse_error_callback;
    sqlerrcontext.arg = callback_arg;
    sqlerrcontext.previous = error_context_stack;
    set_error_context_stack(sqlerrcontext);
    // If we have prosqlbody, pay attention to that not prosrc
    tmp = SysCacheGetAttr(PROCOID, tuple, Anum_pg_proc_prosqlbody, isnull);
    if (!isnull[0]) {
      let n: Node = null;
      let stored_query_list: List = null;
      n = stringToNode(text_to_cstring(DatumGetPointer(tmp)));
      if (n.type === T_List) {
        stored_query_list = list_nth_cell(n as any as List, 0).ptr_value;
      } else {
        stored_query_list = list_make1_impl(T_List, list_make_ptr_cell(n));
      }
      querytree_list = null;
      for (let lc__state = { l: stored_query_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const parsetree: Query = lc.ptr_value;
        let querytree_sublist: List = null;
        // Typically, we'd have acquired locks already while parsing
        // the body of the CREATE FUNCTION command.  However, a
        // validator function cannot assume that it's only called in
        // that context.
        AcquireRewriteLocks(parsetree, true, false);
        querytree_sublist = pg_rewrite_query(parsetree);
        querytree_list = lappend(querytree_list, querytree_sublist);
      }
    } else {
      // We can't do full prechecking of the function definition if
      // there are any polymorphic input types, because actual datatypes
      // of expression results will be unresolvable.  The check will be
      // done at runtime instead.
      //
      // We can run the text through the raw parser though; this will at
      // least catch silly syntactic errors.
      raw_parsetree_list = pg_parse_query(prosrc);
      querytree_list = null;
      if (!haspolyarg) {
        // OK to do full precheck: analyze and rewrite the queries,
        // then verify the result type.
        let pinfo: SQLFunctionParseInfo = null;
        // But first, set up parameter information
        pinfo = prepare_sql_fn_parse_info(tuple, null, InvalidOid);
        for (let lc__state = { l: raw_parsetree_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const parsetree: RawStmt = lc.ptr_value;
          let querytree_sublist: List = null;
          querytree_sublist = pg_analyze_and_rewrite_withcb(parsetree, prosrc, sql_fn_parser_setup as any, pinfo, null);
          querytree_list = lappend(querytree_list, querytree_sublist);
        }
      }
    }
    if (!haspolyarg) {
      const rettype = [0];
      const rettupdesc = [null] as Arr<TupleDescData>;
      check_sql_fn_statements(querytree_list);
      get_func_result_type(funcoid, rettype, rettupdesc);
      check_sql_fn_retval(querytree_list, rettype[0], rettupdesc[0], proc.prokind, false);
    }
    set_error_context_stack(sqlerrcontext.previous);
  }
  ReleaseSysCache(tuple);
  return 0;
}

/** Error context callback for handling errors in SQL function definitions */
export function sql_function_parse_error_callback(arg: any): void {
  const callback_arg: parse_error_callback_arg = arg;
  // See if it's a syntax error; if so, transpose to CREATE FUNCTION
  if (!function_parse_error_transpose(callback_arg.prosrc)) {
    // If it's not a syntax error, push info onto context stack
    errcontext_msg("SQL function \"%s\"", callback_arg.proname);
  }
}

/**
 * Adjust a syntax error occurring inside the function body of a CREATE
 * FUNCTION or DO command.  This can be used by any function validator or
 * anonymous-block handler, not only for SQL-language functions.
 * It is assumed that the syntax error position is initially relative to the
 * function body string (as passed in).  If possible, we adjust the position
 * to reference the original command text; if we can't manage that, we set
 * up an "internal query" syntax error instead.
 *
 * Returns true if a syntax error was processed, false if not.
 */
export function function_parse_error_transpose(prosrc: Ptr): boolean {
  let origerrposition: number = 0;
  let newerrposition: number = 0;
  // Nothing to do unless we are dealing with a syntax error that has a
  // cursor position.
  //
  // Some PLs may prefer to report the error position as an internal error
  // to begin with, so check that too.
  origerrposition = geterrposition();
  if (origerrposition <= 0) {
    origerrposition = getinternalerrposition();
    if (origerrposition <= 0) {
      return false;
    }
  }
  // We can get the original query text from the active portal (hack...)
  if (ActivePortal !== null && ActivePortal.status === PORTAL_ACTIVE) {
    const queryText: Ptr = ActivePortal.sourceText;
    // Try to locate the prosrc in the original text
    newerrposition = match_prosrc_to_query(prosrc, queryText, origerrposition);
  } else {
    // Quietly give up if no ActivePortal.  This is an unusual situation
    // but it can happen in, e.g., logical replication workers.
    newerrposition = -1;
  }
  if (newerrposition > 0) {
    // Successful, so fix error position to reference original query
    errposition(newerrposition);
    // Get rid of any report of the error as an "internal query"
    internalerrposition(0);
    internalerrquery(null);
  } else {
    // If unsuccessful, convert the position to an internal position
    // marker and give the function text as the internal query.
    errposition(0);
    internalerrposition(origerrposition);
    internalerrquery(prosrc);
  }
  return true;
}

/**
 * Try to locate the string literal containing the function body in the
 * given text of the CREATE FUNCTION or DO command.  If successful, return
 * the character (not byte) index within the command corresponding to the
 * given character index within the literal.  If not successful, return 0.
 */
export function match_prosrc_to_query(prosrc: Ptr, queryText: Ptr, cursorpos: number): number {
  // Rather than fully parsing the original command, we just scan the
  // command looking for $prosrc$ or 'prosrc'.  This could be fooled (though
  // not in any very probable scenarios), so fail if we find more than one
  // match.
  const prosrclen: number = strlen(prosrc) | 0;
  const querylen: number = strlen(queryText) | 0;
  let matchpos: number = 0;
  let curpos: number = 0;
  const newcursorpos = [0];
  for (curpos = 0; curpos < querylen - prosrclen; curpos++) {
    if (queryText.$m.i8[queryText.$o + curpos] === 36 /* '$' */ && strncmp(prosrc, queryText.$add(curpos + 1), prosrclen) === 0 && queryText.$m.i8[queryText.$o + (curpos + 1 + prosrclen)] === 36 /* '$' */) {
      // Found a $foo$ match.  Since there are no embedded quoting
      // characters in a dollar-quoted literal, we don't have to do any
      // fancy arithmetic; just offset by the starting position.
      if (matchpos) {
        return 0; // multiple matches, fail
      }
      matchpos = pg_mbstrlen_with_len(queryText, curpos + 1) + cursorpos;
    } else if (queryText.$m.i8[queryText.$o + curpos] === 39 /* ''' */ && match_prosrc_to_literal(prosrc, queryText.$add(curpos + 1), cursorpos, newcursorpos)) {
      // Found a 'foo' match.  match_prosrc_to_literal() has adjusted
      // for any quotes or backslashes embedded in the literal.
      if (matchpos) {
        return 0; // multiple matches, fail
      }
      matchpos = pg_mbstrlen_with_len(queryText, curpos + 1) + newcursorpos[0];
    }
  }
  return matchpos;
}

/**
 * Try to match the given source text to a single-quoted literal.
 * If successful, adjust newcursorpos to correspond to the character
 * (not byte) index corresponding to cursorpos in the source text.
 *
 * At entry, literal points just past a ' character.  We must check for the
 * trailing quote.
 */
export function match_prosrc_to_literal(prosrc_in: Ptr, literal_in: Ptr, cursorpos: number, newcursorpos: Arr<number>): boolean {
  let prosrc$ = memOf(prosrc_in), prosrc = offOf(prosrc_in);
  let literal$ = memOf(literal_in), literal = offOf(literal_in);
  let newcp: number = 0;
  let chlen: number = 0;
  fail: {
    newcp = cursorpos;
    // This implementation handles backslashes and doubled quotes in the
    // string literal.  It does not handle the SQL syntax for literals
    // continued across line boundaries.
    //
    // We do the comparison a character at a time, not a byte at a time, so
    // that we can do the correct cursorpos math.
    while (prosrc$.i8[prosrc]) {
      cursorpos--; // characters left before cursor
      // Check for backslashes and doubled quotes in the literal; adjust
      // newcp when one is found before the cursor.
      if (literal$.i8[literal] === 92 /* '\' */) {
        literal++;
        if (cursorpos > 0) {
          newcp++;
        }
      } else if (literal$.i8[literal] === 39 /* ''' */) {
        if (literal$.i8[literal + 1] !== 39 /* ''' */) {
          break fail;
        }
        literal++;
        if (cursorpos > 0) {
          newcp++;
        }
      }
      chlen = pg_mblen_cstr(ptrTo(prosrc$, prosrc));
      if (strncmp(ptrTo(prosrc$, prosrc), ptrTo(literal$, literal), chlen) !== 0) {
        break fail;
      }
      prosrc += chlen;
      literal += chlen;
    }
    if (literal$.i8[literal] === 39 /* ''' */ && literal$.i8[literal + 1] !== 39 /* ''' */) {
      // success
      newcursorpos[0] = newcp;
      return true;
    }
  }
  // Must set *newcursorpos to suppress compiler warning
  newcursorpos[0] = newcp;
  return false;
}

export function oid_array_to_list(datum: Datum): List {
  const array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(datum)));
  const values = [null] as Arr<Arr<Datum>>;
  const nelems = [0];
  let i: number = 0;
  let result: List = null;
  deconstruct_array_builtin(array, OIDOID, values, null, nelems);
  for (i = 0; i < nelems[0]; i++) {
    result = lappend_oid(result, DatumGetObjectId(values[0][i]));
  }
  return result;
}

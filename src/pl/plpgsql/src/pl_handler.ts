// pl_handler.c    - Handler for the PL/pgSQL
//       procedural language
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/pl/plpgsql/src/pl_handler.c
import { GetCurrentSubTransactionId, RegisterSubXactCallback, RegisterXactCallback } from '../../../backend/access/transam/xact.ts';
import { CreateExecutorState, FreeExecutorState } from '../../../backend/executor/execUtils.ts';
import { SPI_connect, SPI_connect_ext, SPI_finish, SPI_result_code_string } from '../../../backend/executor/spi.ts';
import { list_free } from '../../../backend/nodes/list.ts';
import { format_type_be } from '../../../backend/utils/adt/format_type.ts';
import { SplitIdentifierString } from '../../../backend/utils/adt/varlena.ts';
import { get_typtype } from '../../../backend/utils/cache/lsyscache.ts';
import { ReleaseAllPlanCacheRefsInOwner } from '../../../backend/utils/cache/plancache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../../../backend/utils/cache/syscache.ts';
import { errcode, errmsg, format_elog_string, pre_format_elog_string } from '../../../backend/utils/error/elog.ts';
import { find_rendezvous_variable } from '../../../backend/utils/fmgr/dfmgr.ts';
import { CheckFunctionValidatorAccess } from '../../../backend/utils/fmgr/fmgr.ts';
import { get_func_arg_info } from '../../../backend/utils/fmgr/funcapi.ts';
import { pg_bindtextdomain } from '../../../backend/utils/init/miscinit.ts';
import { DefineCustomBoolVariable, DefineCustomEnumVariable, DefineCustomStringVariable, MarkGUCPrefixReserved, set_GUC_check_errdetail_string } from '../../../backend/utils/misc/guc.ts';
import { check_function_bodies } from '../../../backend/utils/misc/guc_tables.ts';
import { CurrentMemoryContext, pstrdup } from '../../../backend/utils/mmgr/mcxt.ts';
import { ResourceOwnerCreate, ResourceOwnerDelete } from '../../../backend/utils/resowner/resowner.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { SUBXACT_EVENT_ABORT_SUB } from '../../../include/access/xact.ts';
import { FormData_pg_proc } from '../../../include/catalog/pg_proc.ts';
import { EVENT_TRIGGEROID, RECORDOID, TRIGGEROID, TYPTYPE_PSEUDO, VOIDOID } from '../../../include/catalog/pg_type_d.ts';
import { PROCOID } from '../../../include/catalog/syscache_ids.ts';
import { EventTriggerData } from '../../../include/commands/event_trigger.ts';
import { TriggerData } from '../../../include/commands/trigger.ts';
import { SPI_OK_FINISH, SPI_OPT_NONATOMIC } from '../../../include/executor/spi.ts';
import { FmgrInfo, FunctionCallInfoBaseData, Pg_finfo_record, Pg_magic_struct } from '../../../include/fmgr.ts';
import { T_CallContext, T_EventTriggerData, T_TriggerData } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { NullableDatum } from '../../../include/postgres.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { GUC_LIST_INPUT, PGC_SUSET, PGC_USERSET, config_enum_entry } from '../../../include/utils/guc.ts';
import { plpgsql_compile, plpgsql_compile_inline } from './pl_comp.ts';
import { plpgsql_exec_event_trigger, plpgsql_exec_function, plpgsql_exec_trigger, plpgsql_subxact_cb, plpgsql_xact_cb } from './pl_exec.ts';
import { plpgsql_free_function_memory } from './pl_funcs.ts';
import { PLPGSQL_RESOLVE_COLUMN, PLPGSQL_RESOLVE_ERROR, PLPGSQL_RESOLVE_VARIABLE, PLPGSQL_XCHECK_ALL, PLPGSQL_XCHECK_NONE, PLPGSQL_XCHECK_SHADOWVAR, PLPGSQL_XCHECK_STRICTMULTIASSIGNMENT, PLPGSQL_XCHECK_TOOMANYROWS } from './plpgsql.ts';
import { pg_strcasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Ptr, asArr, charArray, fillAs, firstOf, globalRef, numbers, struct, structArray, typed } from '../../../runtime/c.ts';
import { DatumGetObjectId, DatumGetPointer, ObjectIdGetDatum, callInfo } from '../../../runtime/datum.ts';
import { catchError, elog, ereport, finallyError, rethrow, tryEnd, tryStart } from '../../../runtime/error.ts';
import { errno } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { EState } from '../../../include/nodes/execnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { CallContext, InlineCodeBlock } from '../../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { GucSource } from '../../../include/utils/guc.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';
import type { PLpgSQL_execstate, PLpgSQL_function, PLpgSQL_plugin } from './plpgsql.ts';

/** For error reports. */
const $c = 'pl_handler.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("plpgsql"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

// Custom GUC variable
export const variable_conflict_options: config_enum_entry[] = structArray(config_enum_entry, 4, [{ name: $("error"), val: PLPGSQL_RESOLVE_ERROR, hidden: false }, { name: $("use_variable"), val: PLPGSQL_RESOLVE_VARIABLE, hidden: false }, { name: $("use_column"), val: PLPGSQL_RESOLVE_COLUMN, hidden: false }, { name: null, val: 0, hidden: false }]);

export let plpgsql_variable_conflict: number = PLPGSQL_RESOLVE_ERROR;
export function set_plpgsql_variable_conflict(v: number): number { return (plpgsql_variable_conflict = v); }

export let plpgsql_print_strict_params: boolean = false;
export function set_plpgsql_print_strict_params(v: boolean): boolean { return (plpgsql_print_strict_params = v); }

export let plpgsql_check_asserts: boolean = true;
export function set_plpgsql_check_asserts(v: boolean): boolean { return (plpgsql_check_asserts = v); }

export let plpgsql_extra_warnings_string: Ptr = null;
export function set_plpgsql_extra_warnings_string(v: Ptr): Ptr { return (plpgsql_extra_warnings_string = v); }

export let plpgsql_extra_errors_string: Ptr = null;
export function set_plpgsql_extra_errors_string(v: Ptr): Ptr { return (plpgsql_extra_errors_string = v); }

export let plpgsql_extra_warnings: number = 0;
export function set_plpgsql_extra_warnings(v: number): number { return (plpgsql_extra_warnings = v); }

export let plpgsql_extra_errors: number = 0;
export function set_plpgsql_extra_errors(v: number): number { return (plpgsql_extra_errors = v); }

// Hook for plugins
export let plpgsql_plugin_ptr: Arr<PLpgSQL_plugin> = null;
export function set_plpgsql_plugin_ptr(v: Arr<PLpgSQL_plugin>): Arr<PLpgSQL_plugin> { return (plpgsql_plugin_ptr = v); }

export function plpgsql_extra_checks_check_hook(newvalue: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let rawstring: Ptr = null;
  const elemlist = [null] as Arr<List>;
  let l: ListCell = null;
  let extrachecks: number = 0;
  let myextra: Arr<number> = null;
  if (pg_strcasecmp(newvalue[0], $("all")) === 0) {
    extrachecks = PLPGSQL_XCHECK_ALL;
  } else if (pg_strcasecmp(newvalue[0], $("none")) === 0) {
    extrachecks = PLPGSQL_XCHECK_NONE;
  } else {
    // Need a modifiable copy of string
    rawstring = pstrdup(newvalue[0]);
    // Parse string into list of identifiers
    if (!SplitIdentifierString(rawstring, 44 /* ',' */, elemlist)) {
      // syntax error in list
      pre_format_elog_string(errno, $("plpgsql-19")), set_GUC_check_errdetail_string(format_elog_string("List syntax is invalid."));
      pfree(rawstring);
      list_free(elemlist[0]);
      return false;
    }
    for (let l__state = { l: elemlist[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const tok: Ptr = l.ptr_value;
      if (pg_strcasecmp(tok, $("shadowed_variables")) === 0) {
        extrachecks |= PLPGSQL_XCHECK_SHADOWVAR;
      } else if (pg_strcasecmp(tok, $("too_many_rows")) === 0) {
        extrachecks |= PLPGSQL_XCHECK_TOOMANYROWS;
      } else if (pg_strcasecmp(tok, $("strict_multi_assignment")) === 0) {
        extrachecks |= PLPGSQL_XCHECK_STRICTMULTIASSIGNMENT;
      } else if (pg_strcasecmp(tok, $("all")) === 0 || pg_strcasecmp(tok, $("none")) === 0) {
        pre_format_elog_string(errno, $("plpgsql-19")), set_GUC_check_errdetail_string(format_elog_string("Key word \"%s\" cannot be combined with other key words.", tok));
        pfree(rawstring);
        list_free(elemlist[0]);
        return false;
      } else {
        pre_format_elog_string(errno, $("plpgsql-19")), set_GUC_check_errdetail_string(format_elog_string("Unrecognized key word: \"%s\".", tok));
        pfree(rawstring);
        list_free(elemlist[0]);
        return false;
      }
    }
    pfree(rawstring);
    list_free(elemlist[0]);
  }
  myextra = numbers(Int32Array, 1);
  if (myextra === null) {
    return false;
  }
  myextra[0] = extrachecks;
  extra[0] = typed(myextra, "i32");
  return true;
}

export function plpgsql_extra_warnings_assign_hook(newvalue: Ptr, extra: any): void {
  plpgsql_extra_warnings = asArr(extra, "i32")[0];
}

export function plpgsql_extra_errors_assign_hook(newvalue: Ptr, extra: any): void {
  plpgsql_extra_errors = asArr(extra, "i32")[0];
}

/**
 * _PG_init()      - library load-time initialization
 *
 * DO NOT make this static nor change its name!
 */
let _PG_init$inited: boolean = false;

export function _PG_init(): void {
  // Be sure we do initialization only once (should be redundant now)
  if (_PG_init$inited) {
    return;
  }
  pg_bindtextdomain($("plpgsql-19"));
  DefineCustomEnumVariable($("plpgsql.variable_conflict"), $("Sets handling of conflicts between PL/pgSQL variable names and table column names."), null, globalRef(() => plpgsql_variable_conflict, (v) => { plpgsql_variable_conflict = v; }, "i32"), PLPGSQL_RESOLVE_ERROR, firstOf(variable_conflict_options), PGC_SUSET, 0, null, null, null);
  DefineCustomBoolVariable($("plpgsql.print_strict_params"), $("Print information about parameters in the DETAIL part of the error messages generated on INTO ... STRICT failures."), null, globalRef(() => plpgsql_print_strict_params, (v) => { plpgsql_print_strict_params = v; }, "bool"), false, PGC_USERSET, 0, null, null, null);
  DefineCustomBoolVariable($("plpgsql.check_asserts"), $("Perform checks given in ASSERT statements."), null, globalRef(() => plpgsql_check_asserts, (v) => { plpgsql_check_asserts = v; }, "bool"), true, PGC_USERSET, 0, null, null, null);
  DefineCustomStringVariable($("plpgsql.extra_warnings"), $("List of programming constructs that should produce a warning."), null, globalRef(() => plpgsql_extra_warnings_string, (v) => { plpgsql_extra_warnings_string = v; }, "ptr"), $("none"), PGC_USERSET, GUC_LIST_INPUT, plpgsql_extra_checks_check_hook, plpgsql_extra_warnings_assign_hook, null);
  DefineCustomStringVariable($("plpgsql.extra_errors"), $("List of programming constructs that should produce an error."), null, globalRef(() => plpgsql_extra_errors_string, (v) => { plpgsql_extra_errors_string = v; }, "ptr"), $("none"), PGC_USERSET, GUC_LIST_INPUT, plpgsql_extra_checks_check_hook, plpgsql_extra_errors_assign_hook, null);
  MarkGUCPrefixReserved($("plpgsql"));
  RegisterXactCallback(plpgsql_xact_cb, null);
  RegisterSubXactCallback(plpgsql_subxact_cb, null);
  // Set up a rendezvous point with optional instrumentation plugin
  plpgsql_plugin_ptr = find_rendezvous_variable($("PLpgSQL_plugin"));
  _PG_init$inited = true;
}

/**
 * plpgsql_call_handler
 *
 * The PostgreSQL function manager and trigger manager
 * call this function for execution of PL/pgSQL procedures.
 */
let pg_finfo_plpgsql_call_handler$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_plpgsql_call_handler(): Pg_finfo_record {
  return pg_finfo_plpgsql_call_handler$my_finfo;
}

export function plpgsql_call_handler(fcinfo: FunctionCallInfoBaseData): Datum {
  let nonatomic: boolean = false;
  let func: PLpgSQL_function = null;
  let save_cur_estate: PLpgSQL_execstate = null;
  let procedure_resowner: ResourceOwnerData = null;
  let retval: Datum = 0;
  let rc: number = 0;
  nonatomic = fcinfo.context !== null && fcinfo.context.type === T_CallContext && !(fcinfo.context as any as CallContext).atomic;
  // Connect to SPI manager
  SPI_connect_ext(nonatomic ? SPI_OPT_NONATOMIC : 0);
  // Find or compile the function
  func = plpgsql_compile(fcinfo, false);
  // Must save and restore prior value of cur_estate
  save_cur_estate = func.cur_estate;
  // Mark the function as busy, so it can't be deleted from under us
  func.use_count++;
  // If we'll need a procedure-lifespan resowner to execute any CALL or DO
  // statements, create it now.  Since this resowner is not tied to any
  // parent, failing to free it would result in process-lifespan leaks.
  // Therefore, be very wary of adding any code between here and the PG_TRY
  // block.
  procedure_resowner = nonatomic && func.requires_procedure_resowner ? ResourceOwnerCreate(null, $("PL/pgSQL procedure resources")) : null;
  const $ctx1 = tryStart();
  try {
    {
      // Determine if called as function or trigger and call appropriate
      // subhandler
      if (fcinfo.context !== null && fcinfo.context.type === T_TriggerData) {
        retval = plpgsql_exec_trigger(func, fcinfo.context as any as TriggerData) ?? 0;
      } else if (fcinfo.context !== null && fcinfo.context.type === T_EventTriggerData) {
        plpgsql_exec_event_trigger(func, fcinfo.context as any as EventTriggerData);
        // there's no return value in this case
      } else {
        retval = plpgsql_exec_function(func, fcinfo, null, null, procedure_resowner, !nonatomic);
      }
    }
  } finally {
    finallyError($ctx1);
    {
      // Decrement use-count, restore cur_estate
      func.use_count--;
      func.cur_estate = save_cur_estate;
      // Be sure to release the procedure resowner if any
      if (procedure_resowner) {
        ReleaseAllPlanCacheRefsInOwner(procedure_resowner);
        ResourceOwnerDelete(procedure_resowner);
      }
    }
  }
  // Disconnect from SPI manager
  if ((rc = SPI_finish()) !== SPI_OK_FINISH) {
    throw elog(21, $c, 302, 'plpgsql_call_handler')("SPI_finish failed: %s", SPI_result_code_string(rc));
  }
  return retval;
}

/**
 * plpgsql_inline_handler
 *
 * Called by PostgreSQL to execute an anonymous code block
 */
let pg_finfo_plpgsql_inline_handler$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_plpgsql_inline_handler(): Pg_finfo_record {
  return pg_finfo_plpgsql_inline_handler$my_finfo;
}

export function plpgsql_inline_handler(fcinfo: FunctionCallInfoBaseData): Datum {
  const fake_fcinfo: FunctionCallInfoBaseData = callInfo(0);
  const codeblock: InlineCodeBlock = DatumGetPointer(fcinfo.args[0].value);
  let func: PLpgSQL_function = null;
  let simple_eval_estate: EState = null;
  let simple_eval_resowner: ResourceOwnerData = null;
  let retval: Datum = 0;
  let rc: number = 0;
  // Connect to SPI manager
  SPI_connect_ext(codeblock.atomic ? 0 : SPI_OPT_NONATOMIC);
  // Compile the anonymous code block
  func = plpgsql_compile_inline(codeblock.source_text);
  // Mark the function as busy, just pro forma
  func.use_count++;
  // Set up a fake fcinfo with just enough info to satisfy
  // plpgsql_exec_function().  In particular note that this sets things up
  // with no arguments passed.
  fillAs(fake_fcinfo, "obj", 0, 32);
  const flinfo = new FmgrInfo();
  fake_fcinfo.flinfo = flinfo;
  flinfo.fn_oid = InvalidOid;
  flinfo.fn_mcxt = CurrentMemoryContext;
  // Create a private EState and resowner for simple-expression execution.
  // Notice that these are NOT tied to transaction-level resources; they
  // must survive any COMMIT/ROLLBACK the DO block executes, since we will
  // unconditionally try to clean them up below.  (Hence, be wary of adding
  // anything that could fail between here and the PG_TRY block.)  See the
  // comments for shared_simple_eval_estate.
  //
  // Because this resowner isn't tied to the calling transaction, we can
  // also use it as the "procedure" resowner for any CALL statements.  That
  // helps reduce the opportunities for failure here.
  simple_eval_estate = CreateExecutorState();
  simple_eval_resowner = ResourceOwnerCreate(null, $("PL/pgSQL DO block simple expressions"));
  // And run the function
  const $ctx1 = tryStart();
  try {
    {
      retval = plpgsql_exec_function(func, fake_fcinfo, simple_eval_estate, simple_eval_resowner, simple_eval_resowner, codeblock.atomic);
      // see above
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      // We need to clean up what would otherwise be long-lived resources
      // accumulated by the failed DO block, principally cached plans for
      // statements (which can be flushed by plpgsql_free_function_memory),
      // execution trees for simple expressions, which are in the private
      // EState, and cached-plan refcounts held by the private resowner.
      //
      // Before releasing the private EState, we must clean up any
      // simple_econtext_stack entries pointing into it, which we can do by
      // invoking the subxact callback.  (It will be called again later if
      // some outer control level does a subtransaction abort, but no harm
      // is done.)  We cheat a bit knowing that plpgsql_subxact_cb does not
      // pay attention to its parentSubid argument.
      plpgsql_subxact_cb(SUBXACT_EVENT_ABORT_SUB, GetCurrentSubTransactionId(), 0, null);
      // Clean up the private EState and resowner
      FreeExecutorState(simple_eval_estate);
      ReleaseAllPlanCacheRefsInOwner(simple_eval_resowner);
      ResourceOwnerDelete(simple_eval_resowner);
      // Function should now have no remaining use-counts ...
      func.use_count--;
      // ... so we can free subsidiary storage
      plpgsql_free_function_memory(func);
      // And propagate the error
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  // Clean up the private EState and resowner
  FreeExecutorState(simple_eval_estate);
  ReleaseAllPlanCacheRefsInOwner(simple_eval_resowner);
  ResourceOwnerDelete(simple_eval_resowner);
  // Function should now have no remaining use-counts ...
  func.use_count--;
  // ... so we can free subsidiary storage
  plpgsql_free_function_memory(func);
  // Disconnect from SPI manager
  if ((rc = SPI_finish()) !== SPI_OK_FINISH) {
    throw elog(21, $c, 427, 'plpgsql_inline_handler')("SPI_finish failed: %s", SPI_result_code_string(rc));
  }
  return retval;
}

/**
 * plpgsql_validator
 *
 * This function attempts to validate a PL/pgSQL function at
 * CREATE FUNCTION time.
 */
let pg_finfo_plpgsql_validator$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_plpgsql_validator(): Pg_finfo_record {
  return pg_finfo_plpgsql_validator$my_finfo;
}

export function plpgsql_validator(fcinfo: FunctionCallInfoBaseData): Datum {
  const funcoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let tuple: HeapTupleData = null;
  let proc: FormData_pg_proc = null;
  let functyptype: number = 0;
  let numargs: number = 0;
  const argtypes = [null] as Arr<Arr<Oid>>;
  const argnames = [null] as Arr<Arr<Ptr>>;
  const argmodes = [null] as Arr<Ptr>;
  let is_dml_trigger: boolean = false;
  let is_event_trigger: boolean = false;
  let i: number = 0;
  if (!CheckFunctionValidatorAccess(fcinfo.flinfo.fn_oid, funcoid)) {
    return 0;
  }
  // Get the new function's pg_proc entry
  tuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcoid));
  if (tuple === null) {
    throw elog(21, $c, 462, 'plpgsql_validator')("cache lookup failed for function %u", funcoid);
  }
  proc = FormData_pg_proc.of(GETSTRUCT(tuple));
  functyptype = get_typtype(proc.prorettype);
  // Disallow pseudotype result
  // except for TRIGGER, EVTTRIGGER, RECORD, VOID, or polymorphic
  if (functyptype === TYPTYPE_PSEUDO) {
    if (proc.prorettype === TRIGGEROID) {
      is_dml_trigger = true;
    } else if (proc.prorettype === EVENT_TRIGGEROID) {
      is_event_trigger = true;
    } else if (proc.prorettype !== RECORDOID && proc.prorettype !== VOIDOID && !(proc.prorettype === 2283 || proc.prorettype === 2277 || proc.prorettype === 2776 || proc.prorettype === 3500 || proc.prorettype === 3831 || proc.prorettype === 4537 || (proc.prorettype === 5077 || proc.prorettype === 5078 || proc.prorettype === 5079 || proc.prorettype === 5080 || proc.prorettype === 4538))) {
      throw ereport(21, $c, 478, 'plpgsql_validator')(errcode(1088), errmsg("PL/pgSQL functions cannot return type %s", format_type_be(proc.prorettype)));
    }
  }
  // Disallow pseudotypes in arguments (either IN or OUT)
  // except for RECORD and polymorphic
  numargs = get_func_arg_info(tuple, argtypes, argnames, argmodes);
  for (i = 0; i < numargs; i++) {
    if (get_typtype(argtypes[0][i]) === TYPTYPE_PSEUDO) {
      if (argtypes[0][i] !== RECORDOID && !(argtypes[0][i] === 2283 || argtypes[0][i] === 2277 || argtypes[0][i] === 2776 || argtypes[0][i] === 3500 || argtypes[0][i] === 3831 || argtypes[0][i] === 4537 || (argtypes[0][i] === 5077 || argtypes[0][i] === 5078 || argtypes[0][i] === 5079 || argtypes[0][i] === 5080 || argtypes[0][i] === 4538))) {
        throw ereport(21, $c, 494, 'plpgsql_validator')(errcode(1088), errmsg("PL/pgSQL functions cannot accept type %s", format_type_be(argtypes[0][i])));
      }
    }
  }
  // Postpone body checks if !check_function_bodies
  if (check_function_bodies) {
    const fake_fcinfo: FunctionCallInfoBaseData = callInfo(0);
    let rc: number = 0;
    // Connect to SPI manager (is this needed for compilation?)
    SPI_connect();
    // Set up a fake fcinfo with just enough info to satisfy
    // plpgsql_compile().
    fillAs(fake_fcinfo, "obj", 0, 32);
    const flinfo = new FmgrInfo();
    fake_fcinfo.flinfo = flinfo;
    flinfo.fn_oid = funcoid;
    flinfo.fn_mcxt = CurrentMemoryContext;
    if (is_dml_trigger) {
      const trigdata = new TriggerData();
      trigdata.type = T_TriggerData;
      fake_fcinfo.context = trigdata as any as Node;
    } else {
      if (is_event_trigger) {
        const etrigdata = new EventTriggerData();
        etrigdata.type = T_EventTriggerData;
        fake_fcinfo.context = etrigdata as any as Node;
      }
    }
    // Test-compile the function
    plpgsql_compile(fake_fcinfo, true);
    // Disconnect from SPI manager
    if ((rc = SPI_finish()) !== SPI_OK_FINISH) {
      throw elog(21, $c, 544, 'plpgsql_validator')("SPI_finish failed: %s", SPI_result_code_string(rc));
    }
  }
  ReleaseSysCache(tuple);
  return 0;
}

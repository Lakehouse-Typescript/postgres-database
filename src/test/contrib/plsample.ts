// plsample.c
//   Handler for the PL/Sample procedural language
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/test/modules/plsample/plsample.c
import { SPI_connect, SPI_finish, SPI_getnspname, SPI_getrelname, SPI_register_trigger_data } from '../../backend/executor/spi.ts';
import { text_to_cstring } from '../../backend/utils/adt/varlena.ts';
import { getTypeIOParam } from '../../backend/utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttr } from '../../backend/utils/cache/syscache.ts';
import { errmsg } from '../../backend/utils/error/elog.ts';
import { InputFunctionCall, OutputFunctionCall, fmgr_info_cxt } from '../../backend/utils/fmgr/fmgr.ts';
import { get_func_arg_info } from '../../backend/utils/fmgr/funcapi.ts';
import { TopMemoryContext, pstrdup } from '../../backend/utils/mmgr/mcxt.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { FormData_pg_proc } from '../../include/catalog/pg_proc.ts';
import { Anum_pg_proc_prosrc, PROARGMODE_OUT, PROARGMODE_TABLE } from '../../include/catalog/pg_proc_d.ts';
import { FormData_pg_type } from '../../include/catalog/pg_type.ts';
import { TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { PROCOID, TYPEOID } from '../../include/catalog/syscache_ids.ts';
import { SPI_OK_FINISH } from '../../include/executor/spi.ts';
import { FmgrInfo, Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { T_EventTriggerData, T_TriggerData } from '../../include/nodes/nodes.ts';
import { $, Arr, Datum, Ptr, allocObjs, charArray, struct } from '../../runtime/c.ts';
import { DatumGetPointer, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { catchError, elog, ereport, finallyError, rethrow, tryEnd, tryStart } from '../../runtime/error.ts';
import { AllocSetContextCreateInternal } from '../../runtime/memory.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TriggerData } from '../../include/commands/trigger.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'plsample.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_plsample_call_handler$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_plsample_call_handler(): Pg_finfo_record {
  return pg_finfo_plsample_call_handler$my_finfo;
}

/** Handle function, procedure, and trigger calls. */
export function plsample_call_handler(fcinfo: FunctionCallInfoBaseData): Datum {
  let retval: Datum = 0;
  // Many languages will require cleanup that happens even in the event of
  // an error.  That can happen in the PG_FINALLY block.  If none is needed,
  // this PG_TRY construct can be omitted.
  const $ctx1 = tryStart();
  try {
    {
      // Determine if called as function or trigger and call appropriate
      // subhandler.
      if (fcinfo.context !== null && fcinfo.context.type === T_TriggerData) {
        // This function has been called as a trigger function, where
        // (TriggerData *) fcinfo->context includes the information of the
        // context.
        retval = plsample_trigger_handler(fcinfo) ?? 0;
      } else if (fcinfo.context !== null && fcinfo.context.type === T_EventTriggerData) {
        // This function is called as an event trigger function, where
        // (EventTriggerData *) fcinfo->context includes the information
        // of the context.
        //
        // TODO: provide an example handler.
      } else {
        // Regular function handler
        retval = plsample_func_handler(fcinfo);
      }
    }
  } finally {
    finallyError($ctx1);
  }
  return retval;
}

/**
 * plsample_func_handler
 *
 * Function called by the call handler for function execution.
 */
export function plsample_func_handler(fcinfo: FunctionCallInfoBaseData): Datum {
  let pl_tuple: HeapTupleData = null;
  let ret: Datum = 0;
  let source: Ptr = null;
  const isnull = [false];
  let arg_out_func: FmgrInfo = null;
  let type_struct: FormData_pg_type = null;
  let type_tuple: HeapTupleData = null;
  let pl_struct: FormData_pg_proc = null;
  let proc_cxt: MemoryContextData = null;
  const argtypes = [null] as Arr<Arr<Oid>>;
  const argnames = [null] as Arr<Arr<Ptr>>;
  const argmodes = [null] as Arr<Ptr>;
  let proname: Ptr = null;
  let pg_type_entry: FormData_pg_type = null;
  let result_typioparam: Oid = 0;
  let prorettype: Oid = 0;
  let numargs: number = 0;
  let inargno: number = 0;
  // Fetch the function's pg_proc entry.
  pl_tuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(fcinfo.flinfo.fn_oid));
  if (pl_tuple === null) {
    throw elog(21, $c, 120, 'plsample_func_handler')("cache lookup failed for function %u", fcinfo.flinfo.fn_oid);
  }
  // Extract and print the source text of the function.  This can be used as
  // a base for the function validation and execution.
  pl_struct = FormData_pg_proc.of(GETSTRUCT(pl_tuple));
  proname = pstrdup(pl_struct.proname.data);
  ret = SysCacheGetAttr(PROCOID, pl_tuple, Anum_pg_proc_prosrc, isnull);
  if (isnull[0]) {
    throw elog(21, $c, 131, 'plsample_func_handler')("could not find source text of function \"%s\"", proname);
  }
  source = text_to_cstring(DatumGetPointer(ret));
  ereport(18, $c, 134, 'plsample_func_handler')?.(errmsg("source text of function \"%s\": %s", proname, source));
  // Allocate a context that will hold all the Postgres data for the
  // procedure.
  proc_cxt = AllocSetContextCreateInternal(TopMemoryContext, $("PL/Sample function"), 0, 1024, 8192);
  arg_out_func = allocObjs(FmgrInfo, fcinfo.nargs);
  numargs = get_func_arg_info(pl_tuple, argtypes, argnames, argmodes);
  // Iterate through all of the function arguments, printing each input
  // value.
  inargno = 0;
  for (let i: number = 0; i < numargs; i++) {
    const argtype: Oid = argtypes[0][i];
    let value: Ptr = null;
    if (argmodes[0] !== null && (argmodes[0].$i8(i) === PROARGMODE_OUT || argmodes[0].$i8(i) === PROARGMODE_TABLE)) {
      continue;
    }
    // skip OUT arguments
    type_tuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(argtype));
    if (type_tuple === null) {
      throw elog(21, $c, 166, 'plsample_func_handler')("cache lookup failed for type %u", argtype);
    }
    type_struct = FormData_pg_type.of(GETSTRUCT(type_tuple));
    fmgr_info_cxt(type_struct.typoutput, FmgrInfo.at(arg_out_func, inargno), proc_cxt);
    ReleaseSysCache(type_tuple);
    value = OutputFunctionCall(FmgrInfo.at(arg_out_func, inargno), fcinfo.args[inargno].value);
    ereport(18, $c, 175, 'plsample_func_handler')?.(errmsg("argument: %d; name: %s; value: %s", inargno, argnames[0] !== null && argnames[0][i].$i8(0) !== 0 ? argnames[0][i] : $("(none)"), value));
    inargno++;
  }
  // Type of the result
  prorettype = pl_struct.prorettype;
  ReleaseSysCache(pl_tuple);
  // Get the required information for input conversion of the return value.
  //
  // If the function uses VOID as result, it is better to return NULL.
  // Anyway, let's be honest.  This is just a template, so there is not much
  // we can do here.  This returns NULL except if the result type is text,
  // where the result is the source text of the function.
  if (prorettype !== TEXTOID) {
    fcinfo.isnull = true;
    return 0;
  }
  type_tuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(prorettype));
  if (type_tuple === null) {
    throw elog(21, $c, 201, 'plsample_func_handler')("cache lookup failed for type %u", prorettype);
  }
  pg_type_entry = FormData_pg_type.of(GETSTRUCT(type_tuple));
  result_typioparam = getTypeIOParam(type_tuple);
  const result_in_func = new FmgrInfo();
  fmgr_info_cxt(pg_type_entry.typinput, result_in_func, proc_cxt);
  ReleaseSysCache(type_tuple);
  ret = InputFunctionCall(result_in_func, source, result_typioparam, -1);
  return ret;
}

/**
 * plsample_trigger_handler
 *
 * Function called by the call handler for trigger execution.
 */
export function plsample_trigger_handler(fcinfo: FunctionCallInfoBaseData): HeapTupleData {
  const trigdata: TriggerData = fcinfo.context as any as TriggerData;
  let string: Ptr = null;
  let rettup: HeapTupleData = null;
  let pl_tuple: HeapTupleData = null;
  let ret: Datum = 0;
  let source: Ptr = null;
  const isnull = [false];
  let pl_struct: FormData_pg_proc = null;
  let proname: Ptr = null;
  let rc: number = 0;
  // Make sure this is being called from a trigger.
  if (!(fcinfo.context !== null && fcinfo.context.type === T_TriggerData)) {
    throw elog(21, $c, 233, 'plsample_trigger_handler')("not called by trigger manager");
  }
  // Connect to the SPI manager
  SPI_connect();
  rc = SPI_register_trigger_data(trigdata);
  // Fetch the function's pg_proc entry.
  pl_tuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(fcinfo.flinfo.fn_oid));
  if (pl_tuple === null) {
    throw elog(21, $c, 245, 'plsample_trigger_handler')("cache lookup failed for function %u", fcinfo.flinfo.fn_oid);
  }
  // Code Retrieval
  //
  // Extract and print the source text of the function.  This can be used as
  // a base for the function validation and execution.
  pl_struct = FormData_pg_proc.of(GETSTRUCT(pl_tuple));
  proname = pstrdup(pl_struct.proname.data);
  ret = SysCacheGetAttr(PROCOID, pl_tuple, Anum_pg_proc_prosrc, isnull);
  if (isnull[0]) {
    throw elog(21, $c, 258, 'plsample_trigger_handler')("could not find source text of function \"%s\"", proname);
  }
  source = text_to_cstring(DatumGetPointer(ret));
  ereport(18, $c, 261, 'plsample_trigger_handler')?.(errmsg("source text of function \"%s\": %s", proname, source));
  // We're done with the pg_proc tuple, so release it.  (Note that the
  // "proname" and "source" strings are now standalone copies.)
  ReleaseSysCache(pl_tuple);
  // Code Augmentation
  //
  // The source text may be augmented here, such as by wrapping it as the
  // body of a function in the target language, prefixing a parameter list
  // with names like TD_name, TD_relid, TD_table_name, TD_table_schema,
  // TD_event, TD_when, TD_level, TD_NEW, TD_OLD, and args, using whatever
  // types in the target language are convenient. The augmented text can be
  // cached in a longer-lived memory context, or, if the target language
  // uses a compilation step, that can be done here, caching the result of
  // the compilation.
  // Code Execution
  //
  // Here the function (the possibly-augmented source text, or the result of
  // compilation if the target language uses such a step) should be
  // executed, after binding values from the TriggerData struct to the
  // appropriate parameters.
  //
  // In this example we just print a lot of info via ereport.
  const $ctx1 = tryStart();
  try {
    {
      ereport(18, $c, 297, 'plsample_trigger_handler')?.(errmsg("trigger name: %s", trigdata.tg_trigger.tgname));
      string = SPI_getrelname(trigdata.tg_relation);
      ereport(18, $c, 300, 'plsample_trigger_handler')?.(errmsg("trigger relation: %s", string));
      string = SPI_getnspname(trigdata.tg_relation);
      ereport(18, $c, 303, 'plsample_trigger_handler')?.(errmsg("trigger relation schema: %s", string));
      // Example handling of different trigger aspects.
      if ((trigdata.tg_event & 0x3) === 0x0) {
        ereport(18, $c, 309, 'plsample_trigger_handler')?.(errmsg("triggered by INSERT"));
        rettup = trigdata.tg_trigtuple;
      } else if ((trigdata.tg_event & 0x3) === 0x1) {
        ereport(18, $c, 314, 'plsample_trigger_handler')?.(errmsg("triggered by DELETE"));
        rettup = trigdata.tg_trigtuple;
      } else if ((trigdata.tg_event & 0x3) === 0x2) {
        ereport(18, $c, 319, 'plsample_trigger_handler')?.(errmsg("triggered by UPDATE"));
        rettup = trigdata.tg_trigtuple;
      } else if ((trigdata.tg_event & 0x3) === 0x3) {
        ereport(18, $c, 324, 'plsample_trigger_handler')?.(errmsg("triggered by TRUNCATE"));
        rettup = trigdata.tg_trigtuple;
      } else {
        throw elog(21, $c, 328, 'plsample_trigger_handler')("unrecognized event: %u", trigdata.tg_event);
      }
      if ((trigdata.tg_event & 0x18) === 0x8) {
        ereport(18, $c, 331, 'plsample_trigger_handler')?.(errmsg("triggered BEFORE"));
      } else if ((trigdata.tg_event & 0x18) === 0x0) {
        ereport(18, $c, 333, 'plsample_trigger_handler')?.(errmsg("triggered AFTER"));
      } else if ((trigdata.tg_event & 0x18) === 0x10) {
        ereport(18, $c, 335, 'plsample_trigger_handler')?.(errmsg("triggered INSTEAD OF"));
      } else {
        throw elog(21, $c, 337, 'plsample_trigger_handler')("unrecognized when: %u", trigdata.tg_event);
      }
      if (trigdata.tg_event & 0x4) {
        ereport(18, $c, 340, 'plsample_trigger_handler')?.(errmsg("triggered per row"));
      } else if ((trigdata.tg_event & 0x4) === 0) {
        ereport(18, $c, 342, 'plsample_trigger_handler')?.(errmsg("triggered per statement"));
      } else {
        throw elog(21, $c, 344, 'plsample_trigger_handler')("unrecognized level: %u", trigdata.tg_event);
      }
      // Iterate through all of the trigger arguments, printing each input
      // value.
      for (let i: number = 0; i < trigdata.tg_trigger.tgnargs; i++) {
        ereport(18, $c, 351, 'plsample_trigger_handler')?.(errmsg("trigger arg[%d]: %s", i, trigdata.tg_trigger.tgargs[i]));
      }
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      // Error cleanup code would go here
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  if (SPI_finish() !== SPI_OK_FINISH) {
    throw elog(21, $c, 363, 'plsample_trigger_handler')("SPI_finish() failed");
  }
  return rettup;
}

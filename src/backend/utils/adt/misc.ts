// misc.c
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/misc.c
import { heap_form_tuple } from '../../access/common/heaptuple.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { get_tablespace_location } from '../../catalog/pg_tablespace.ts';
import { directory_is_empty } from '../../commands/tablespace.ts';
import { BlessTupleDesc, BuildTupleFromCStrings, TupleDescGetAttInMetadata } from '../../executor/execTuples.ts';
import { bms_make_singleton } from '../../nodes/bitmapset.ts';
import { parseTypeString } from '../../parser/parse_type.ts';
import { downcase_identifier, scanner_isspace } from '../../parser/scansup.ts';
import { relation_is_updatable } from '../../rewrite/rewriteHandler.ts';
import { AllocateDir, AllocateFile, FreeDir, FreeFile, ReadDir } from '../../storage/file/fd.ts';
import { ResetLatch, WaitLatch } from '../../storage/ipc/latch.ts';
import { debug_query_string } from '../../tcop/postgres.ts';
import { accumArrayResult, makeArrayResult } from './arrayfuncs.ts';
import { ArrayGetNItems } from './arrayutils.ts';
import { format_type_be } from './format_type.ts';
import { namestrcpy } from './name.ts';
import { generate_collation_name } from './ruleutils.ts';
import { GetCurrentTimestamp } from './timestamp.ts';
import { cstring_to_text, cstring_to_text_with_len, text_to_cstring } from './varlena.ts';
import { getTypeInputInfo, get_database_name, type_is_collatable } from '../cache/lsyscache.ts';
import { RelationGetReplicaIndex } from '../cache/relcache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../cache/syscache.ts';
import { errcode, errcode_for_file_access, errdetail, errhint, errmsg, unpack_sql_state } from '../error/elog.ts';
import { FunctionCall3Coll, InputFunctionCallSafe, fmgr_info, fmgr_info_cxt, get_fn_expr_arg_stable, get_fn_expr_argtype, get_fn_expr_variadic, pg_detoast_datum, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { InitMaterializedSRF, end_MultiFuncCall, get_call_result_type, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { MyDatabaseId, MyLatch } from '../init/globals.ts';
import { CurrentMemoryContext } from '../mmgr/mcxt.ts';
import { tuplestore_putvalues } from '../sort/tuplestore.ts';
import { ScanKeywordBareLabel, ScanKeywordCategories } from '../../../common/keywords.ts';
import { ScanKeywords } from '../../../common/kwlist_d.inline.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../../include/access/sysattr.ts';
import { NameData } from '../../../include/c.ts';
import { DEFAULTTABLESPACE_OID, GLOBALTABLESPACE_OID } from '../../../include/catalog/pg_tablespace_d.ts';
import { FormData_pg_type } from '../../../include/catalog/pg_type.ts';
import { TEXTOID, TYPTYPE_DOMAIN, UNKNOWNOID } from '../../../include/catalog/pg_type_d.ts';
import { TYPEOID } from '../../../include/catalog/syscache_ids.ts';
import { SysFKRelationship } from '../../../include/catalog/system_fk_info.ts';
import { sys_fk_relationships } from '../../../include/catalog/system_fk_info.inline.ts';
import { COL_NAME_KEYWORD, RESERVED_KEYWORD, TYPE_FUNC_NAME_KEYWORD, UNRESERVED_KEYWORD } from '../../../include/common/keywords.ts';
import { GetScanKeyword } from '../../../include/common/kwlookup.inline.ts';
import { USECS_PER_SEC } from '../../../include/datatype/timestamp.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { MAT_SRF_USE_EXPECTED_DESC, TYPEFUNC_COMPOSITE } from '../../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../../include/funcapi.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import { CMD_DELETE, CMD_UPDATE, T_ErrorSaveContext } from '../../../include/nodes/nodes.ts';
import { NAMEDATALEN } from '../../../include/pg_config_manual.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_TIMEOUT } from '../../../include/storage/waiteventset.ts';
import { ENOENT } from '../../../include/system.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { F_ARRAY_IN } from '../../../include/utils/fmgroids.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { WAIT_EVENT_PG_SLEEP } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, arrAt, elemAt, fieldBox, fillAs, memOf, memmove, newArray, newBytes, offOf, ptrTo, toInt16 } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetFloat8, DatumGetInt16, DatumGetObjectId, DatumGetPointer, Int32GetDatum, NameGetDatum, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { ceil, errno, strchr, strcmp, strlen, strtoul } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { fgets } from '../../../runtime/stdio.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { DIR, dirent } from '../../../include/system.ts';
import type { ArrayBuildState } from '../../../include/utils/array.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { FILE } from '../../../runtime/stdio.ts';

/** structure to cache metadata needed in pg_input_is_valid_common */
export class ValidIOData extends Struct {
  typoid: Oid = 0;
  typmod$v: number = 0;
  typmod$p: Arr<number> = null;
  get typmod(): number { const p = this.typmod$p; return p === null ? this.typmod$v : p[0]; }
  set typmod(v: number) { const p = this.typmod$p; if (p === null) this.typmod$v = v; else p[0] = v; }
  get typmod$(): Arr<number> { return (this.typmod$p ??= fieldBox(this.typmod$v, "i32")); }
  typname_constant: boolean = false;
  typiofunc$v: Oid = 0;
  typiofunc$p: Arr<Oid> = null;
  get typiofunc(): Oid { const p = this.typiofunc$p; return p === null ? this.typiofunc$v : p[0]; }
  set typiofunc(v: Oid) { const p = this.typiofunc$p; if (p === null) this.typiofunc$v = v; else p[0] = v; }
  get typiofunc$(): Arr<Oid> { return (this.typiofunc$p ??= fieldBox(this.typiofunc$v, "u32")); }
  typioparam$v: Oid = 0;
  typioparam$p: Arr<Oid> = null;
  get typioparam(): Oid { const p = this.typioparam$p; return p === null ? this.typioparam$v : p[0]; }
  set typioparam(v: Oid) { const p = this.typioparam$p; if (p === null) this.typioparam$v = v; else p[0] = v; }
  get typioparam$(): Arr<Oid> { return (this.typioparam$p ??= fieldBox(this.typioparam$v, "u32")); }
  inputproc: FmgrInfo = new FmgrInfo();
  $copy(s: any): void { this.typoid = s.typoid; this.typmod = s.typmod; this.typname_constant = s.typname_constant; this.typiofunc = s.typiofunc; this.typioparam = s.typioparam; this.inputproc.$set(s.inputproc); }
  $clear(): void { this.typoid = 0; this.typmod = 0; this.typname_constant = false; this.typiofunc = 0; this.typioparam = 0; this.inputproc.$zero(); }
  static at(p: ValidIOData, i: number): ValidIOData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["typoid", 0, "u32", 0], ["typmod", 4, "i32", 0], ["typname_constant", 8, "bool", 0], ["typiofunc", 12, "u32", 0], ["typioparam", 16, "u32", 0], ["inputproc", 24, "obj", 0, () => FmgrInfo]];
}

/** For error reports. */
const $c = 'misc.c';

// structure to cache metadata needed in pg_input_is_valid_common

/**
 * Common subroutine for num_nulls() and num_nonnulls().
 * Returns true if successful, false if function should return NULL.
 * If successful, total argument count and number of nulls are
 * returned into *nargs and *nulls.
 */
export function count_nulls(fcinfo: FunctionCallInfoBaseData, nargs: Arr<number>, nulls: Arr<number>): boolean {
  let $tmp: Ptr;
  let count: number = 0;
  let i: number = 0;
  // Did we get a VARIADIC array argument, or separate arguments?
  if (get_fn_expr_variadic(fcinfo.flinfo)) {
    let arr: ArrayType = null;
    let ndims: number = 0;
    let nitems: number = 0;
    let dims: Arr<number> = null;
    let bitmap$: Mem = null, bitmap = 0;
    // If we get a null as VARIADIC array argument, we can't say anything
    // useful about the number of elements, so return NULL.  This behavior
    // is consistent with other variadic functions - see concat_internal.
    if (fcinfo.args[0].isnull) {
      return false;
    }
    // Non-null argument had better be an array.  We assume that any call
    // context that could let get_fn_expr_variadic return true will have
    // checked that a VARIADIC-labeled parameter actually is an array.  So
    // it should be okay to just Assert that it's an array rather than
    // doing a full-fledged error check.
    // OK, safe to fetch the array value
    arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
    // Count the array elements
    ndims = arr.ndim;
    dims = arrAt(arr.$add(ArrayType.$size), "i32");
    nitems = ArrayGetNItems(ndims, dims);
    // Count those that are NULL
    bitmap$ = memOf($tmp = arr.dataoffset !== 0 ? arr.$add(ArrayType.$size + (8 * arr.ndim)) : null), bitmap = offOf($tmp);
    if (bitmap$ !== null) {
      let bitmask: number = 1;
      for (i = 0; i < nitems; i++) {
        if ((bitmap$.u8[bitmap] & bitmask) === 0) {
          count++;
        }
        bitmask <<= 1;
        if (bitmask === 0x100) {
          bitmap++;
          bitmask = 1;
        }
      }
    }
    nargs[0] = nitems;
    nulls[0] = count;
  } else {
    // Separate arguments, so just count 'em
    for (i = 0; i < fcinfo.nargs; i++) {
      if (fcinfo.args[i].isnull) {
        count++;
      }
    }
    nargs[0] = fcinfo.nargs;
    nulls[0] = count;
  }
  return true;
}

/**
 * num_nulls()
 * Count the number of NULL arguments
 */
export function pg_num_nulls(fcinfo: FunctionCallInfoBaseData): Datum {
  const nargs = [0];
  const nulls = [0];
  if (!count_nulls(fcinfo, nargs, nulls)) {
    fcinfo.isnull = true;
    return 0;
  }
  return Int32GetDatum(nulls[0]);
}

/**
 * num_nonnulls()
 * Count the number of non-NULL arguments
 */
export function pg_num_nonnulls(fcinfo: FunctionCallInfoBaseData): Datum {
  const nargs = [0];
  const nulls = [0];
  if (!count_nulls(fcinfo, nargs, nulls)) {
    fcinfo.isnull = true;
    return 0;
  }
  return Int32GetDatum(nargs[0] - nulls[0]);
}

/**
 * error_on_null()
 * Check if the input is the NULL value
 */
export function pg_error_on_null(fcinfo: FunctionCallInfoBaseData): Datum {
  if (fcinfo.args[0].isnull) {
    throw ereport(21, $c, 199, 'pg_error_on_null')(errcode(67108994), errmsg("null value not allowed"));
  }
  return fcinfo.args[0].value;
}

/**
 * current_database()
 * Expose the current database to the user
 */
export function current_database(fcinfo: FunctionCallInfoBaseData): Datum {
  let db: NameData = null;
  db = NameData.palloc(NAMEDATALEN);
  namestrcpy(db, get_database_name(MyDatabaseId));
  return NameGetDatum(db);
}

/**
 * current_query()
 * Expose the current query to the user (useful in stored procedures)
 * We might want to use ActivePortal->sourceText someday.
 */
export function current_query(fcinfo: FunctionCallInfoBaseData): Datum {
  // there is no easy way to access the more concise 'query_string'
  if (debug_query_string) {
    return cstring_to_text(debug_query_string) ?? 0;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

/** Function to find out which databases make use of a tablespace */
export function pg_tablespace_databases(fcinfo: FunctionCallInfoBaseData): Datum {
  const tablespaceOid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let location: Ptr = null;
  let dirdesc: DIR = null;
  let de: dirent = null;
  InitMaterializedSRF(fcinfo, MAT_SRF_USE_EXPECTED_DESC);
  if (tablespaceOid === GLOBALTABLESPACE_OID) {
    ereport(19, $c, 252, 'pg_tablespace_databases')?.(errmsg("global tablespace never has databases"));
    // return empty tuplestore
    return 0;
  }
  if (tablespaceOid === DEFAULTTABLESPACE_OID) {
    location = $("base");
  } else {
    location = psprintf("%s/%u/%s", "pg_tblspc", tablespaceOid, "PG_19_202610061");
  }
  dirdesc = AllocateDir(location);
  if (dirdesc === null) {
    // the only expected error is ENOENT
    if (errno !== ENOENT) {
      throw ereport(21, $c, 270, 'pg_tablespace_databases')(errcode_for_file_access(), errmsg("could not open directory \"%s\": %m", location));
    }
    ereport(19, $c, 274, 'pg_tablespace_databases')?.(errmsg("%u is not a tablespace OID", tablespaceOid));
    // return empty tuplestore
    return 0;
  }
  while ((de = ReadDir(dirdesc, location)) !== null) {
    const datOid: Oid = strtoul(de.d_name, null, 10) >>> 0;
    let subdir: Ptr = null;
    let isempty: boolean = false;
    // this test skips . and .., but is awfully weak
    if (datOid === 0) {
      continue;
    }
    // if database subdir is empty, don't report tablespace as used
    subdir = psprintf("%s/%s", location, de.d_name);
    isempty = directory_is_empty(subdir);
    pfree(subdir);
    if (isempty) {
      continue;
    }
    const values = newArray<Datum>(1, 0);
    // indeed, nothing in it
    values[0] = ObjectIdGetDatum(datOid);
    const nulls = newArray(1, false);
    nulls[0] = false;
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  FreeDir(dirdesc);
  return 0;
}

/** pg_tablespace_location - get location for a tablespace */
export function pg_tablespace_location(fcinfo: FunctionCallInfoBaseData): Datum {
  const tablespaceOid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let tablespaceLoc: Ptr = null;
  // Get LOCATION string from its OID
  tablespaceLoc = get_tablespace_location(tablespaceOid);
  return cstring_to_text(tablespaceLoc) ?? 0;
}

/** pg_sleep - delay for N seconds */
export function pg_sleep(fcinfo: FunctionCallInfoBaseData): Datum {
  let secs: number = DatumGetFloat8(fcinfo.args[0].value);
  let usecs: bigint = 0n;
  let endtime: TimestampTz = 0n;
  // Convert the delay to int64 microseconds, rounding up any fraction, and
  // silently limiting it to PG_INT64_MAX/2 microseconds (about 150K years)
  // to ensure the computation of endtime won't overflow.  Historically
  // we've treated NaN as "no wait", not an error, so keep that behavior.
  if (Number.isNaN(secs) || secs <= 0) {
    return 0;
  }
  secs *= USECS_PER_SEC; // we assume overflow will produce +Inf
  secs = ceil(secs); // round up any fractional microsecond
  usecs = BigInt(Math.trunc(secs < 4611686018427387903 ? secs : 4611686018427387903));
  // We sleep using WaitLatch, to ensure that we'll wake up promptly if an
  // important signal (such as SIGALRM or SIGINT) arrives.  Because
  // WaitLatch's upper limit of delay is INT_MAX milliseconds, and the user
  // might ask for more than that, we sleep for at most 10 minutes and then
  // loop.
  //
  // By computing the intended stop time initially, we avoid accumulation of
  // extra delay across multiple sleeps.  This also ensures we won't delay
  // less than the specified time when WaitLatch is terminated early by a
  // non-query-canceling signal such as SIGHUP.
  endtime = BigInt.asIntN(64, GetCurrentTimestamp() + usecs);
  for (;;) {
    let delay: TimestampTz = 0n;
    let delay_ms: number = 0;
    CHECK_FOR_INTERRUPTS();
    delay = BigInt.asIntN(64, endtime - GetCurrentTimestamp());
    if (delay >= 600000000n) {
      delay_ms = 600000;
    } else if (delay > 0n) {
      delay_ms = Number(BigInt.asIntN(64, delay + 999n) / 1000n);
    } else {
      break;
    }
    WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, delay_ms, WAIT_EVENT_PG_SLEEP);
    ResetLatch(MyLatch);
  }
  return 0;
}

/** Function to return the list of grammar keywords */
export function pg_get_keywords(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  if (fcinfo.flinfo.fn_extra === null) {
    let oldcontext: MemoryContextData = null;
    const tupdesc = [null] as Arr<TupleDescData>;
    funcctx = init_MultiFuncCall(fcinfo);
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
      throw elog(21, $c, 404, 'pg_get_keywords')("return type must be a row type");
    }
    funcctx.tuple_desc = tupdesc[0];
    funcctx.attinmeta = TupleDescGetAttInMetadata(tupdesc[0]);
    MemoryContextSwitchTo(oldcontext);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  if (funcctx.call_cntr < BigInt.asUintN(64, BigInt(ScanKeywords.num_keywords))) {
    let tuple: HeapTupleData = null;
    const values: Arr<Ptr> = newArray(5, null);
    // cast-away-const is ugly but alternatives aren't much better
    values[0] = GetScanKeyword(Number(BigInt.asIntN(32, funcctx.call_cntr)), ScanKeywords);
    switch (ScanKeywordCategories.$m.u8[ScanKeywordCategories.$o + Number(funcctx.call_cntr)]) {
      case UNRESERVED_KEYWORD:
        values[1] = $("U");
        values[3] = $("unreserved");
        break;
      case COL_NAME_KEYWORD:
        values[1] = $("C");
        values[3] = $("unreserved (cannot be function or type name)");
        break;
      case TYPE_FUNC_NAME_KEYWORD:
        values[1] = $("T");
        values[3] = $("reserved (can be function or type name)");
        break;
      case RESERVED_KEYWORD:
        values[1] = $("R");
        values[3] = $("reserved");
        break;
      default: // shouldn't be possible
        values[1] = null;
        values[3] = null;
        break;
    }
    if (ScanKeywordBareLabel[Number(funcctx.call_cntr)]) {
      values[2] = $("true");
      values[4] = $("can be bare label");
    } else {
      values[2] = $("false");
      values[4] = $("requires AS");
    }
    tuple = BuildTupleFromCStrings(funcctx.attinmeta, values);
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return HeapTupleGetDatum(tuple);
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

/** Function to return the list of catalog foreign key relationships */
export function pg_get_catalog_foreign_keys(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let arrayinp: FmgrInfo = null;
  if (fcinfo.flinfo.fn_extra === null) {
    let oldcontext: MemoryContextData = null;
    const tupdesc = [null] as Arr<TupleDescData>;
    funcctx = init_MultiFuncCall(fcinfo);
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
      throw elog(21, $c, 483, 'pg_get_catalog_foreign_keys')("return type must be a row type");
    }
    funcctx.tuple_desc = BlessTupleDesc(tupdesc[0]);
    // We use array_in to convert the C strings in sys_fk_relationships[]
    // to text arrays.  But we cannot use DirectFunctionCallN to call
    // array_in, and it wouldn't be very efficient if we could.  Fill an
    // FmgrInfo to use for the call.
    arrayinp = new FmgrInfo();
    fmgr_info(F_ARRAY_IN, arrayinp);
    funcctx.user_fctx = arrayinp;
    MemoryContextSwitchTo(oldcontext);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  arrayinp = funcctx.user_fctx;
  if (funcctx.call_cntr < 226n) {
    const fkrel: SysFKRelationship = sys_fk_relationships[Number(funcctx.call_cntr)];
    let tuple: HeapTupleData = null;
    const nulls = newArray(6, false);
    fillAs(nulls, "bool", 0, 6);
    const values = newArray<Datum>(6, 0);
    values[0] = ObjectIdGetDatum(fkrel.fk_table);
    values[1] = FunctionCall3Coll(arrayinp, 0, CStringGetDatum(fkrel.fk_columns), ObjectIdGetDatum(25), Int32GetDatum(-1));
    values[2] = ObjectIdGetDatum(fkrel.pk_table);
    values[3] = FunctionCall3Coll(arrayinp, 0, CStringGetDatum(fkrel.pk_columns), ObjectIdGetDatum(25), Int32GetDatum(-1));
    values[4] = BoolGetDatum(fkrel.is_array);
    values[5] = BoolGetDatum(fkrel.is_opt);
    tuple = heap_form_tuple(funcctx.tuple_desc, values, nulls);
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return HeapTupleGetDatum(tuple);
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

/** Return the type of the argument. */
export function pg_typeof(fcinfo: FunctionCallInfoBaseData): Datum {
  return ObjectIdGetDatum(get_fn_expr_argtype(fcinfo.flinfo, 0));
}

/**
 * Return the base type of the argument.
 *   If the given type is a domain, return its base type;
 *   otherwise return the type's own OID.
 *   Return NULL if the type OID doesn't exist or points to a
 *   non-existent base type.
 *
 * This is a SQL-callable version of getBaseType().  Unlike that function,
 * we don't want to fail for a bogus type OID; this is helpful to keep race
 * conditions from turning into query failures when scanning the catalogs.
 * Hence we need our own implementation.
 */
export function pg_basetype(fcinfo: FunctionCallInfoBaseData): Datum {
  let typid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  // We loop to find the bottom base type in a stack of domains.
  for (;;) {
    let tup: HeapTupleData = null;
    let typTup: FormData_pg_type = null;
    tup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
    if (tup === null) {
      fcinfo.isnull = true; // return NULL for bogus OID
      return 0;
    }
    typTup = FormData_pg_type.of(GETSTRUCT(tup));
    if (typTup.typtype !== TYPTYPE_DOMAIN) {
      // Not a domain, so done
      ReleaseSysCache(tup);
      break;
    }
    typid = typTup.typbasetype;
    ReleaseSysCache(tup);
  }
  return ObjectIdGetDatum(typid);
}

/**
 * Implementation of the COLLATE FOR expression; returns the collation
 * of the argument.
 */
export function pg_collation_for(fcinfo: FunctionCallInfoBaseData): Datum {
  let typeid: Oid = 0;
  let collid: Oid = 0;
  typeid = get_fn_expr_argtype(fcinfo.flinfo, 0);
  if (typeid === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  if (!type_is_collatable(typeid) && typeid !== UNKNOWNOID) {
    throw ereport(21, $c, 601, 'pg_collation_for')(errcode(67141764), errmsg("collations are not supported by type %s", format_type_be(typeid)));
  }
  collid = fcinfo.fncollation;
  if (collid === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return cstring_to_text(generate_collation_name(collid)) ?? 0;
}

/**
 * pg_relation_is_updatable - determine which update events the specified
 * relation supports.
 *
 * This relies on relation_is_updatable() in rewriteHandler.c, which see
 * for additional information.
 */
export function pg_relation_is_updatable(fcinfo: FunctionCallInfoBaseData): Datum {
  const reloid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const include_triggers: boolean = DatumGetBool(fcinfo.args[1].value);
  return Int32GetDatum(relation_is_updatable(reloid, null, include_triggers, null));
}

/**
 * pg_column_is_updatable - determine whether a column is updatable
 *
 * This function encapsulates the decision about just what
 * information_schema.columns.is_updatable actually means.  It's not clear
 * whether deletability of the column's relation should be required, so
 * we want that decision in C code where we could change it without initdb.
 */
export function pg_column_is_updatable(fcinfo: FunctionCallInfoBaseData): Datum {
  const reloid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const attnum: AttrNumber = DatumGetInt16(fcinfo.args[1].value);
  const col: AttrNumber = toInt16(attnum - FirstLowInvalidHeapAttributeNumber);
  const include_triggers: boolean = DatumGetBool(fcinfo.args[2].value);
  let events: number = 0;
  // System columns are never updatable
  if (attnum <= 0) {
    return BoolGetDatum(false);
  }
  events = relation_is_updatable(reloid, null, include_triggers, bms_make_singleton(col));
  // We require both updatability and deletability of the relation
  return BoolGetDatum((events & 20) === 20);
}

/**
 * pg_input_is_valid - test whether string is valid input for datatype.
 *
 * Returns true if OK, false if not.
 *
 * This will only work usefully if the datatype's input function has been
 * updated to return "soft" errors via errsave/ereturn.
 */
export function pg_input_is_valid(fcinfo: FunctionCallInfoBaseData): Datum {
  const txt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const typname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  return BoolGetDatum(pg_input_is_valid_common(fcinfo, txt, typname, escontext));
}

/**
 * pg_input_error_info - test whether string is valid input for datatype.
 *
 * Returns NULL if OK, else the primary message, detail message, hint message
 * and sql error code from the error.
 *
 * This will only work usefully if the datatype's input function has been
 * updated to return "soft" errors via errsave/ereturn.
 */
export function pg_input_error_info(fcinfo: FunctionCallInfoBaseData): Datum {
  const txt: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const typname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  const tupdesc = [null] as Arr<TupleDescData>;
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 699, 'pg_input_error_info')("return type must be a row type");
  }
  // Enable details_wanted
  escontext.details_wanted = true;
  const isnull = newArray(4, false);
  const values = newArray<Datum>(4, 0);
  if (pg_input_is_valid_common(fcinfo, txt, typname, escontext)) {
    fillAs(isnull, "bool", 1, 4);
  } else {
    let sqlstate: Ptr = null;
    fillAs(isnull, "bool", 0, 4);
    values[0] = cstring_to_text(escontext.error_data.message) ?? 0;
    if (escontext.error_data.detail !== null) {
      values[1] = cstring_to_text(escontext.error_data.detail) ?? 0;
    } else {
      isnull[1] = true;
    }
    if (escontext.error_data.hint !== null) {
      values[2] = cstring_to_text(escontext.error_data.hint) ?? 0;
    } else {
      isnull[2] = true;
    }
    sqlstate = unpack_sql_state(escontext.error_data.sqlerrcode);
    values[3] = cstring_to_text(sqlstate) ?? 0;
  }
  return HeapTupleGetDatum(heap_form_tuple(tupdesc[0], values, isnull));
}

/** Common subroutine for the above */
export function pg_input_is_valid_common(fcinfo: FunctionCallInfoBaseData, txt: Ptr, typname: Ptr, escontext: ErrorSaveContext): boolean {
  const str: Ptr = text_to_cstring(txt);
  let my_extra: ValidIOData = null;
  const converted: Datum[] = [0];
  // We arrange to look up the needed I/O info just once per series of
  // calls, assuming the data type doesn't change underneath us.
  my_extra = fcinfo.flinfo.fn_extra;
  if (my_extra === null) {
    fcinfo.flinfo.fn_extra = new ValidIOData();
    my_extra = fcinfo.flinfo.fn_extra;
    my_extra.typoid = InvalidOid;
    // Detect whether typname argument is constant.
    my_extra.typname_constant = get_fn_expr_arg_stable(fcinfo.flinfo, 1);
  }
  // If the typname argument is constant, we only need to parse it the first
  // time through.
  if (my_extra.typoid === InvalidOid || !my_extra.typname_constant) {
    const typnamestr: Ptr = text_to_cstring(typname);
    const typoid = [0];
    // Parse type-name argument to obtain type OID and encoded typmod.
    parseTypeString(typnamestr, typoid, my_extra.typmod$, null);
    // Update type-specific info if typoid changed.
    if (my_extra.typoid !== typoid[0]) {
      getTypeInputInfo(typoid[0], my_extra.typiofunc$, my_extra.typioparam$);
      fmgr_info_cxt(my_extra.typiofunc, my_extra.inputproc, fcinfo.flinfo.fn_mcxt);
      my_extra.typoid = typoid[0];
    }
  }
  // Now we can try to perform the conversion.
  return InputFunctionCallSafe(my_extra.inputproc, str, my_extra.typioparam, my_extra.typmod, escontext as any as Node, converted);
}

/**
 * Is character a valid identifier start?
 * Must match scan.l's {ident_start} character class.
 */
export function is_ident_start(c: number): boolean {
  // Underscores and ASCII letters are OK
  if (c === 95 /* '_' */) {
    return true;
  }
  if (c >= 97 /* 'a' */ && c <= 122 /* 'z' */ || c >= 65 /* 'A' */ && c <= 90 /* 'Z' */) {
    return true;
  }
  // Any high-bit-set character is OK (might be part of a multibyte char)
  if (c & 0x80) {
    return true;
  }
  return false;
}

/**
 * Is character a valid identifier continuation?
 * Must match scan.l's {ident_cont} character class.
 */
export function is_ident_cont(c: number): boolean {
  // Can be digit or dollar sign ...
  if (c >= 48 /* '0' */ && c <= 57 /* '9' */ || c === 36 /* '$' */) {
    return true;
  }
  // ... or an identifier start character
  return is_ident_start(c);
}

/**
 * parse_ident - parse a SQL qualified identifier into separate identifiers.
 * When strict mode is active (second parameter), then any chars after
 * the last identifier are disallowed.
 */
export function parse_ident(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const qualname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const strict: boolean = DatumGetBool(fcinfo.args[1].value);
  const qualname_str: Ptr = text_to_cstring(qualname);
  let astate: ArrayBuildState = null;
  let nextp$: Mem = null, nextp = 0;
  let after_dot: boolean = false;
  // The code below scribbles on qualname_str in some cases, so we should
  // reconvert qualname if we need to show the original string in error
  // messages.
  nextp$ = memOf(qualname_str), nextp = offOf(qualname_str);
  // skip leading whitespace
  while (scanner_isspace(nextp$.i8[nextp])) {
    nextp++;
  }
  for (;;) {
    let curname: Ptr = null;
    let missing_ident: boolean = true;
    if (nextp$.i8[nextp] === 34 /* '"' */) {
      let endp: Ptr = null;
      curname = ptrTo(nextp$, nextp + 1);
      for (;;) {
        endp = strchr(ptrTo(nextp$, nextp + 1), 34 /* '"' */);
        if (endp === null) {
          throw ereport(21, $c, 868, 'parse_ident')(errcode(50856066), errmsg("string is not a valid identifier: \"%s\"", text_to_cstring(qualname)), errdetail("String has unclosed double quotes."));
        }
        if (endp.$m.i8[endp.$o + 1] !== 34 /* '"' */) {
          break;
        }
        memmove(endp, endp.$add(1), strlen(endp));
        nextp$ = memOf(endp), nextp = offOf(endp);
      }
      nextp$ = memOf($tmp = endp.$add(1)), nextp = offOf($tmp);
      endp.$m.i8[endp.$o] = 0 /* \x0 */;
      if (endp.$o - curname.$o === 0) {
        throw ereport(21, $c, 882, 'parse_ident')(errcode(50856066), errmsg("string is not a valid identifier: \"%s\"", text_to_cstring(qualname)), errdetail("Quoted identifier must not be empty."));
      }
      astate = accumArrayResult(astate, cstring_to_text(curname) ?? 0, false, TEXTOID, CurrentMemoryContext);
      missing_ident = false;
    } else if (is_ident_start(nextp$.i8[nextp] & 0xff)) {
      let downname: Ptr = null;
      let len: number = 0;
      let part: Ptr = null;
      curname = ptrTo(nextp$, nextp++);
      while (is_ident_cont(nextp$.i8[nextp] & 0xff)) {
        nextp++;
      }
      len = nextp - curname.$o | 0;
      // We don't implicitly truncate identifiers. This is useful for
      // allowing the user to check for specific parts of the identifier
      // being too long. It's easy enough for the user to get the
      // truncated names by casting our output to name[].
      downname = downcase_identifier(curname, len, false, false);
      part = cstring_to_text_with_len(downname, len);
      astate = accumArrayResult(astate, part ?? 0, false, TEXTOID, CurrentMemoryContext);
      missing_ident = false;
    }
    if (missing_ident) {
      // Different error messages based on where we failed.
      if (nextp$.i8[nextp] === 46 /* '.' */) {
        throw ereport(21, $c, 921, 'parse_ident')(errcode(50856066), errmsg("string is not a valid identifier: \"%s\"", text_to_cstring(qualname)), errdetail("No valid identifier before \".\"."));
      } else if (after_dot) {
        throw ereport(21, $c, 927, 'parse_ident')(errcode(50856066), errmsg("string is not a valid identifier: \"%s\"", text_to_cstring(qualname)), errdetail("No valid identifier after \".\"."));
      } else {
        throw ereport(21, $c, 933, 'parse_ident')(errcode(50856066), errmsg("string is not a valid identifier: \"%s\"", text_to_cstring(qualname)));
      }
    }
    while (scanner_isspace(nextp$.i8[nextp])) {
      nextp++;
    }
    if (nextp$.i8[nextp] === 46 /* '.' */) {
      after_dot = true;
      nextp++;
      while (scanner_isspace(nextp$.i8[nextp])) {
        nextp++;
      }
    } else if (nextp$.i8[nextp] === 0 /* \x0 */) {
      break;
    } else {
      if (strict) {
        throw ereport(21, $c, 956, 'parse_ident')(errcode(50856066), errmsg("string is not a valid identifier: \"%s\"", text_to_cstring(qualname)));
      }
      break;
    }
  }
  return makeArrayResult(astate, CurrentMemoryContext);
}

/**
 * pg_current_logfile
 *
 * Report current log file used by log collector by scanning current_logfiles.
 */
export function pg_current_logfile(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  let fd: FILE = null;
  let logfmt: Ptr = null;
  // The log format parameter is optional
  if (fcinfo.nargs === 0 || fcinfo.args[0].isnull) {
    logfmt = null;
  } else {
    logfmt = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
    if (strcmp(logfmt, $("stderr")) !== 0 && strcmp(logfmt, $("csvlog")) !== 0 && strcmp(logfmt, $("jsonlog")) !== 0) {
      throw ereport(21, $c, 989, 'pg_current_logfile')(errcode(50856066), errmsg("log format \"%s\" is not supported", logfmt), errhint("The supported log formats are \"stderr\", \"csvlog\", and \"jsonlog\"."));
    }
  }
  fd = AllocateFile($("current_logfiles"), $("r"));
  if (fd === null) {
    if (errno !== ENOENT) {
      throw ereport(21, $c, 999, 'pg_current_logfile')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", "current_logfiles"));
    }
    fcinfo.isnull = true;
    return 0;
  }
  const lbuffer = newBytes(1024);
  // Read the file to gather current log filename(s) registered by the
  // syslogger.
  while (fgets(lbuffer, 1024, fd) !== null) {
    let log_format: Ptr = null;
    let log_filepath$: Mem = null, log_filepath = 0;
    let nlpos: Ptr = null;
    // Extract log format and log file path from the line.
    log_format = lbuffer;
    log_filepath$ = memOf($tmp = strchr(lbuffer, 32 /* ' ' */)), log_filepath = offOf($tmp);
    if (log_filepath$ === null) {
      // Uh oh.  No space found, so file content is corrupted.
      throw elog(21, $c, 1027, 'pg_current_logfile')("missing space character in \"%s\"", "current_logfiles");
      break;
    }
    log_filepath$.i8[log_filepath] = 0 /* \x0 */;
    log_filepath++;
    nlpos = strchr(ptrTo(log_filepath$, log_filepath), 10 /* \xa */);
    if (nlpos === null) {
      // Uh oh.  No newline found, so file content is corrupted.
      throw elog(21, $c, 1038, 'pg_current_logfile')("missing newline character in \"%s\"", "current_logfiles");
      break;
    }
    nlpos.$m.i8[nlpos.$o] = 0 /* \x0 */;
    if (logfmt === null || strcmp(logfmt, log_format) === 0) {
      FreeFile(fd);
      return cstring_to_text(ptrTo(log_filepath$, log_filepath)) ?? 0;
    }
  }
  // Close the current log filename file.
  FreeFile(fd);
  fcinfo.isnull = true;
  return 0;
}

/**
 * Report current log file used by log collector (1 argument version)
 *
 * note: this wrapper is necessary to pass the sanity check in opr_sanity,
 * which checks that all built-in functions that share the implementing C
 * function take the same number of arguments
 */
export function pg_current_logfile_1arg(fcinfo: FunctionCallInfoBaseData): Datum {
  return pg_current_logfile(fcinfo);
}

/** SQL wrapper around RelationGetReplicaIndex(). */
export function pg_get_replica_identity_index(fcinfo: FunctionCallInfoBaseData): Datum {
  const reloid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let idxoid: Oid = 0;
  let rel: RelationData = null;
  rel = table_open(reloid, AccessShareLock);
  idxoid = RelationGetReplicaIndex(rel);
  table_close(rel, AccessShareLock);
  if (idxoid !== 0) {
    return ObjectIdGetDatum(idxoid);
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

/** Transition function for the ANY_VALUE aggregate */
export function any_value_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  return fcinfo.args[0].value;
}

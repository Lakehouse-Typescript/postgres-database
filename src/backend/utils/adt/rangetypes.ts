// rangetypes.c
//   I/O functions, operators, and support functions for range types.
//
// The stored (serialized) format of a range value is:
//
// 4 bytes: varlena header
// 4 bytes: range type's OID
// Lower boundary value, if any, aligned according to subtype's typalign
// Upper boundary value, if any, aligned according to subtype's typalign
// 1 byte for flags
//
// This representation is chosen to avoid needing any padding before the
// lower boundary value, even when it requires double alignment.  We can
// expect that the varlena header is presented to us on a suitably aligned
// boundary (possibly after detoasting), and then the lower boundary is too.
// Note that this means we can't work with a packed (short varlena header)
// value; we must detoast it first.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/rangetypes.c
import { AggCheckCallContext } from '../../executor/nodeAgg.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgbyte, pq_getmsgbytes, pq_getmsgend, pq_getmsgint, pq_sendbytes } from '../../libpq/pqformat.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { list_make2_impl } from '../../nodes/list.ts';
import { makeBoolConst, makeConst, make_andclause, make_opclause } from '../../nodes/makefuncs.ts';
import { cost_qual_eval_node, cpu_operator_cost } from '../../optimizer/path/costsize.ts';
import { contain_subplans, contain_volatile_functions } from '../../optimizer/util/clauses.ts';
import { format_type_be } from './format_type.ts';
import { NumericData, numeric_float8_no_overflow, numeric_lt, numeric_sub_safe } from './numeric.ts';
import { text_to_cstring } from './varlena.ts';
import { get_opfamily_member, get_type_io_data, type_is_range } from '../cache/lsyscache.ts';
import { lookup_type_cache } from '../cache/typcache.ts';
import { errcode, errdetail, errhint, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall2Coll, FunctionCall1Coll, FunctionCall2Coll, InputFunctionCallSafe, OutputFunctionCall, ReceiveFunctionCall, SendFunctionCall, fmgr_info_cxt, get_fn_expr_argtype, get_fn_expr_rettype, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { end_MultiFuncCall, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { pstrdup } from '../mmgr/mcxt.ts';
import { appendBinaryStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { BTGreaterEqualStrategyNumber, BTGreaterStrategyNumber, BTLessEqualStrategyNumber, BTLessStrategyNumber } from '../../../include/access/stratnum.ts';
import { typalign_to_alignby } from '../../../include/access/tupmacs.inline.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { BOOLOID } from '../../../include/catalog/pg_type_d.ts';
import { hash_uint32_extended } from '../../../include/common/hashfn.inline.ts';
import { USECS_PER_SEC } from '../../../include/datatype/timestamp.ts';
import { FmgrInfo, FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendbyte, pq_sendint32 } from '../../../include/libpq/pqformat.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import { T_Const, T_ErrorSaveContext, T_List, T_SupportRequestSimplify } from '../../../include/nodes/nodes.ts';
import { QualCost } from '../../../include/nodes/pathnodes.ts';
import { list_make_ptr_cell, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { pg_rotate_left32 } from '../../../include/port/pg_bitutils.inline.ts';
import { NullableDatum } from '../../../include/postgres.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { _ISspace } from '../../../include/system.ts';
import { DateADTGetDatum, DatumGetDateADT } from '../../../include/utils/date.inline.ts';
import { get_float8_infinity } from '../../../include/utils/float.inline.ts';
import { IOFunc_input, IOFunc_output, IOFunc_receive, IOFunc_send } from '../../../include/utils/lsyscache.ts';
import { DatumGetNumeric, NumericGetDatum } from '../../../include/utils/numeric.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { RANGE_CONTAIN_EMPTY, RANGE_EMPTY, RANGE_LB_INC, RANGE_LB_INF, RANGE_UB_INC, RANGE_UB_INF, RangeBound, RangeType } from '../../../include/utils/rangetypes.ts';
import { DatumGetRangeTypeP, RangeTypePGetDatum } from '../../../include/utils/rangetypes.inline.ts';
import { DatumGetTimestamp } from '../../../include/utils/timestamp.inline.ts';
import { TYPECACHE_HASH_EXTENDED_PROC_FINFO, TYPECACHE_HASH_PROC_FINFO, TYPECACHE_RANGE_INFO } from '../../../include/utils/typcache.ts';
import { pg_strncasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, addrOf, alignDown, alignPtr, byteBox, cloneAs, copyAs, elemAt, fieldBox, memOf, memcpy, newArray, offOf, ptrTo, samePtr, setArr, toInt16, toInt8, zeroArr } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetFloat8, DatumGetInt32, DatumGetInt64, DatumGetObjectId, DatumGetPointer, DatumGetUInt32, DatumGetUInt64, Float8GetDatum, Int32GetDatum, Int64GetDatum, SET_VARSIZE, SET_VARSIZE_SHORT, UInt64GetDatum, VARATT_CAN_MAKE_SHORT, VARATT_CONVERTED_SHORT_SIZE, VARATT_IS_EXTERNAL, VARATT_IS_SHORT, VARDATA, VARSIZE, VARSIZE_ANY, VARSIZE_SHORT, callInfo, fetch_att, store_att_byval } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc, strlen } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { hash_bytes_uint32 } from '../../../runtime/sums.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { Timestamp } from '../../../include/datatype/timestamp.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { PlannerInfo } from '../../../include/nodes/pathnodes.ts';
import type { Const, Expr, FuncExpr } from '../../../include/nodes/primnodes.ts';
import type { SupportRequestSimplify } from '../../../include/nodes/supportnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { DateADT } from '../../../include/utils/date.ts';
import type { IOFuncSelector } from '../../../include/utils/lsyscache.ts';
import type { SortSupportData } from '../../../include/utils/sortsupport.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';

/** fn_extra cache entry for one of the range I/O functions */
export class RangeIOData extends Struct {
  /** range type's typcache entry */
  typcache: TypeCacheEntry = null;
  /** element type's I/O function */
  typioproc: FmgrInfo = new FmgrInfo();
  /** element type's I/O parameter */
  typioparam$v: Oid = 0;
  typioparam$p: Arr<Oid> = null;
  get typioparam(): Oid { const p = this.typioparam$p; return p === null ? this.typioparam$v : p[0]; }
  set typioparam(v: Oid) { const p = this.typioparam$p; if (p === null) this.typioparam$v = v; else p[0] = v; }
  get typioparam$(): Arr<Oid> { return (this.typioparam$p ??= fieldBox(this.typioparam$v, "u32")); }
  $copy(s: any): void { this.typcache = s.typcache; this.typioproc.$set(s.typioproc); this.typioparam = s.typioparam; }
  $clear(): void { this.typcache = null; this.typioproc.$zero(); this.typioparam = 0; }
  static at(p: RangeIOData, i: number): RangeIOData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["typcache", 0, "ptr", 0], ["typioproc", 8, "obj", 0, () => FmgrInfo], ["typioparam", 56, "u32", 0]];
}

export class range_minus_multi_fctx extends Struct {
  rs: Arr<RangeType> = newArray(2, null);
  n$v: number = 0;
  n$p: Arr<number> = null;
  get n(): number { const p = this.n$p; return p === null ? this.n$v : p[0]; }
  set n(v: number) { const p = this.n$p; if (p === null) this.n$v = v; else p[0] = v; }
  get n$(): Arr<number> { return (this.n$p ??= fieldBox(this.n$v, "i32")); }
  $copy(s: any): void { setArr(this.rs, s.rs, 2); this.n = s.n; }
  $clear(): void { zeroArr(this.rs, "ptr", 2, null); this.n = 0; }
  static at(p: range_minus_multi_fctx, i: number): range_minus_multi_fctx { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["rs", 0, "ptr[]", 2], ["n", 16, "i32", 0]];
}

/** For error reports. */
const $c = 'rangetypes.c';

// fn_extra cache entry for one of the range I/O functions

// range type's typcache entry

// element type's I/O function

// element type's I/O parameter

/** I/O FUNCTIONS */
export function range_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const input_str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const rngtypoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const typmod: Oid = DatumGetInt32(fcinfo.args[2].value) >>> 0;
  const escontext: Node = fcinfo.context;
  let range: RangeType = null;
  let cache: RangeIOData = null;
  const flags = byteBox(0);
  const lbound_str = [null] as Arr<Ptr>;
  const ubound_str = [null] as Arr<Ptr>;
  check_stack_depth(); // recurses when subtype is a range type
  cache = get_range_io_data(fcinfo, rngtypoid, IOFunc_input);
  // parse
  if (!range_parse(input_str, flags, lbound_str, ubound_str, escontext)) {
    fcinfo.isnull = true;
    return 0;
  }
  const lower = new RangeBound();
  // call element type's input function
  if ((flags.$m.i8[flags.$o] & 41) === 0) {
    if (!InputFunctionCallSafe(cache.typioproc, lbound_str[0], cache.typioparam, typmod | 0, escontext, lower.val$)) {
      fcinfo.isnull = true;
      return 0;
    }
  }
  const upper = new RangeBound();
  if ((flags.$m.i8[flags.$o] & 81) === 0) {
    if (!InputFunctionCallSafe(cache.typioproc, ubound_str[0], cache.typioparam, typmod | 0, escontext, upper.val$)) {
      fcinfo.isnull = true;
      return 0;
    }
  }
  lower.infinite = (flags.$m.i8[flags.$o] & RANGE_LB_INF) !== 0;
  lower.inclusive = (flags.$m.i8[flags.$o] & RANGE_LB_INC) !== 0;
  lower.lower = true;
  upper.infinite = (flags.$m.i8[flags.$o] & RANGE_UB_INF) !== 0;
  upper.inclusive = (flags.$m.i8[flags.$o] & RANGE_UB_INC) !== 0;
  upper.lower = false;
  // serialize and canonicalize
  range = make_range(cache.typcache, lower, upper, (flags.$m.i8[flags.$o] & RANGE_EMPTY) !== 0, escontext);
  return RangeTypePGetDatum(range);
}

export function range_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const range: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  let output_str: Ptr = null;
  let cache: RangeIOData = null;
  let flags: number = 0;
  let lbound_str: Ptr = null;
  let ubound_str: Ptr = null;
  const empty = [false];
  check_stack_depth(); // recurses when subtype is a range type
  cache = get_range_io_data(fcinfo, range.rangetypid, IOFunc_output);
  const upper = new RangeBound();
  const lower = new RangeBound();
  // deserialize
  range_deserialize(cache.typcache, range, lower, upper, empty);
  flags = range_get_flags(range);
  // call element type's output function
  if ((flags & 41) === 0) {
    lbound_str = OutputFunctionCall(cache.typioproc, lower.val);
  }
  if ((flags & 81) === 0) {
    ubound_str = OutputFunctionCall(cache.typioproc, upper.val);
  }
  // construct result string
  output_str = range_deparse(flags, lbound_str, ubound_str);
  return CStringGetDatum(output_str);
}

/**
 * Binary representation: The first byte is the flags, then the lower bound
 * (if present), then the upper bound (if present).  Each bound is represented
 * by a 4-byte length header and the binary representation of that bound (as
 * returned by a call to the send function for the subtype).
 */
export function range_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  const rngtypoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const typmod: number = DatumGetInt32(fcinfo.args[2].value);
  let range: RangeType = null;
  let cache: RangeIOData = null;
  let flags: number = 0;
  check_stack_depth(); // recurses when subtype is a range type
  cache = get_range_io_data(fcinfo, rngtypoid, IOFunc_receive);
  // receive the flags...
  flags = toInt8(pq_getmsgbyte(buf) & 0xff);
  // Mask out any unsupported flags, particularly RANGE_xB_NULL which would
  // confuse following tests.  Note that range_serialize will take care of
  // cleaning up any inconsistencies in the remaining flags.
  flags &= RANGE_EMPTY | RANGE_LB_INC | RANGE_LB_INF | RANGE_UB_INC | RANGE_UB_INF;
  const lower = new RangeBound();
  // receive the bounds ...
  if ((flags & 41) === 0) {
    const bound_len: number = pq_getmsgint(buf, 4);
    const bound_data: Ptr = pq_getmsgbytes(buf, bound_len | 0);
    const bound_buf = new StringInfoData();
    initStringInfo(bound_buf);
    appendBinaryStringInfo(bound_buf, bound_data, bound_len | 0);
    lower.val = ReceiveFunctionCall(cache.typioproc, bound_buf, cache.typioparam, typmod);
    pfree(bound_buf.data);
  } else {
    lower.val = 0;
  }
  const upper = new RangeBound();
  if ((flags & 81) === 0) {
    const bound_len: number = pq_getmsgint(buf, 4);
    const bound_data: Ptr = pq_getmsgbytes(buf, bound_len | 0);
    const bound_buf = new StringInfoData();
    initStringInfo(bound_buf);
    appendBinaryStringInfo(bound_buf, bound_data, bound_len | 0);
    upper.val = ReceiveFunctionCall(cache.typioproc, bound_buf, cache.typioparam, typmod);
    pfree(bound_buf.data);
  } else {
    upper.val = 0;
  }
  pq_getmsgend(buf);
  // finish constructing RangeBound representation
  lower.infinite = (flags & RANGE_LB_INF) !== 0;
  lower.inclusive = (flags & RANGE_LB_INC) !== 0;
  lower.lower = true;
  upper.infinite = (flags & RANGE_UB_INF) !== 0;
  upper.inclusive = (flags & RANGE_UB_INC) !== 0;
  upper.lower = false;
  // serialize and canonicalize
  range = make_range(cache.typcache, lower, upper, (flags & RANGE_EMPTY) !== 0, null);
  return RangeTypePGetDatum(range);
}

export function range_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const range: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  let cache: RangeIOData = null;
  let flags: number = 0;
  const empty = [false];
  check_stack_depth(); // recurses when subtype is a range type
  const buf = new StringInfoData();
  initStringInfo(buf);
  cache = get_range_io_data(fcinfo, range.rangetypid, IOFunc_send);
  const upper = new RangeBound();
  const lower = new RangeBound();
  // deserialize
  range_deserialize(cache.typcache, range, lower, upper, empty);
  flags = range_get_flags(range);
  // construct output
  pq_begintypsend(buf);
  pq_sendbyte(buf, flags & 0xff);
  if ((flags & 41) === 0) {
    const bound: Ptr = SendFunctionCall(cache.typioproc, lower.val);
    const bound_len: number = VARSIZE(bound) - VARHDRSZ >>> 0;
    const bound_data: Ptr = VARDATA(bound);
    pq_sendint32(buf, bound_len);
    pq_sendbytes(buf, bound_data, bound_len | 0);
  }
  if ((flags & 81) === 0) {
    const bound: Ptr = SendFunctionCall(cache.typioproc, upper.val);
    const bound_len: number = VARSIZE(bound) - VARHDRSZ >>> 0;
    const bound_data: Ptr = VARDATA(bound);
    pq_sendint32(buf, bound_len);
    pq_sendbytes(buf, bound_data, bound_len | 0);
  }
  return pq_endtypsend(buf) ?? 0;
}

/**
 * get_range_io_data: get cached information needed for range type I/O
 *
 * The range I/O functions need a bit more cached info than other range
 * functions, so they store a RangeIOData struct in fn_extra, not just a
 * pointer to a type cache entry.
 */
export function get_range_io_data(fcinfo: FunctionCallInfoBaseData, rngtypid: Oid, func: IOFuncSelector): RangeIOData {
  let cache: RangeIOData = fcinfo.flinfo.fn_extra;
  if (cache === null || cache.typcache.type_id !== rngtypid) {
    const typlen = [0];
    const typbyval = [false];
    const typalign = byteBox(0);
    const typdelim = byteBox(0);
    const typiofunc = [0];
    cache = new RangeIOData();
    cache.typcache = lookup_type_cache(rngtypid, TYPECACHE_RANGE_INFO);
    if (cache.typcache.rngelemtype === null) {
      throw elog(21, $c, 341, 'get_range_io_data')("type %u is not a range type", rngtypid);
    }
    // get_type_io_data does more than we need, but is convenient
    get_type_io_data(cache.typcache.rngelemtype.type_id, func, typlen, typbyval, typalign, typdelim, cache.typioparam$, typiofunc);
    if (typiofunc[0] === 0) {
      // this could only happen for receive or send
      if (func === IOFunc_receive) {
        throw ereport(21, $c, 357, 'get_range_io_data')(errcode(52461700), errmsg("no binary input function available for type %s", format_type_be(cache.typcache.rngelemtype.type_id)));
      } else {
        throw ereport(21, $c, 362, 'get_range_io_data')(errcode(52461700), errmsg("no binary output function available for type %s", format_type_be(cache.typcache.rngelemtype.type_id)));
      }
    }
    fmgr_info_cxt(typiofunc[0], cache.typioproc, fcinfo.flinfo.fn_mcxt);
    fcinfo.flinfo.fn_extra = cache;
  }
  return cache;
}

// GENERIC FUNCTIONS

/** Construct standard-form range value from two arguments */
export function range_constructor2(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Datum = fcinfo.args[0].value;
  const arg2: Datum = fcinfo.args[1].value;
  const rngtypid: Oid = get_fn_expr_rettype(fcinfo.flinfo);
  let range: RangeType = null;
  let typcache: TypeCacheEntry = null;
  typcache = range_get_typcache(fcinfo, rngtypid);
  const lower = new RangeBound();
  lower.val = fcinfo.args[0].isnull ? 0 : arg1;
  lower.infinite = fcinfo.args[0].isnull;
  lower.inclusive = true;
  lower.lower = true;
  const upper = new RangeBound();
  upper.val = fcinfo.args[1].isnull ? 0 : arg2;
  upper.infinite = fcinfo.args[1].isnull;
  upper.inclusive = false;
  upper.lower = false;
  range = make_range(typcache, lower, upper, false, null);
  return RangeTypePGetDatum(range);
}

/** Construct general range value from three arguments */
export function range_constructor3(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Datum = fcinfo.args[0].value;
  const arg2: Datum = fcinfo.args[1].value;
  const rngtypid: Oid = get_fn_expr_rettype(fcinfo.flinfo);
  let range: RangeType = null;
  let typcache: TypeCacheEntry = null;
  let flags: number = 0;
  typcache = range_get_typcache(fcinfo, rngtypid);
  if (fcinfo.args[2].isnull) {
    throw ereport(21, $c, 428, 'range_constructor3')(errcode(130), errmsg("range constructor flags argument must not be null"));
  }
  flags = range_parse_flags(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value))));
  const lower = new RangeBound();
  lower.val = fcinfo.args[0].isnull ? 0 : arg1;
  lower.infinite = fcinfo.args[0].isnull;
  lower.inclusive = (flags & RANGE_LB_INC) !== 0;
  lower.lower = true;
  const upper = new RangeBound();
  upper.val = fcinfo.args[1].isnull ? 0 : arg2;
  upper.infinite = fcinfo.args[1].isnull;
  upper.inclusive = (flags & RANGE_UB_INC) !== 0;
  upper.lower = false;
  range = make_range(typcache, lower, upper, false, null);
  return RangeTypePGetDatum(range);
}

// range -> subtype functions

/** extract lower bound value */
export function range_lower(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  let typcache: TypeCacheEntry = null;
  const empty = [false];
  typcache = range_get_typcache(fcinfo, r1.rangetypid);
  const upper = new RangeBound();
  const lower = new RangeBound();
  range_deserialize(typcache, r1, lower, upper, empty);
  // Return NULL if there's no finite lower bound
  if (empty[0] || lower.infinite) {
    fcinfo.isnull = true;
    return 0;
  }
  return lower.val;
}

/** extract upper bound value */
export function range_upper(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  let typcache: TypeCacheEntry = null;
  const empty = [false];
  typcache = range_get_typcache(fcinfo, r1.rangetypid);
  const upper = new RangeBound();
  const lower = new RangeBound();
  range_deserialize(typcache, r1, lower, upper, empty);
  // Return NULL if there's no finite upper bound
  if (empty[0] || upper.infinite) {
    fcinfo.isnull = true;
    return 0;
  }
  return upper.val;
}

// range -> bool functions

/** is range empty? */
export function range_empty(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const flags: number = range_get_flags(r1);
  return BoolGetDatum((flags & 0x1) !== 0);
}

/** is lower bound inclusive? */
export function range_lower_inc(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const flags: number = range_get_flags(r1);
  return BoolGetDatum((flags & 0x2) !== 0);
}

/** is upper bound inclusive? */
export function range_upper_inc(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const flags: number = range_get_flags(r1);
  return BoolGetDatum((flags & 0x4) !== 0);
}

/** is lower bound infinite? */
export function range_lower_inf(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const flags: number = range_get_flags(r1);
  return BoolGetDatum((flags & 0x8) !== 0);
}

/** is upper bound infinite? */
export function range_upper_inf(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const flags: number = range_get_flags(r1);
  return BoolGetDatum((flags & 0x10) !== 0);
}

// range, element -> bool functions

/** contains? */
export function range_contains_elem(fcinfo: FunctionCallInfoBaseData): Datum {
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const val: Datum = fcinfo.args[1].value;
  let typcache: TypeCacheEntry = null;
  typcache = range_get_typcache(fcinfo, r.rangetypid);
  return BoolGetDatum(range_contains_elem_internal(typcache, r, val));
}

/** contained by? */
export function elem_contained_by_range(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: Datum = fcinfo.args[0].value;
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = range_get_typcache(fcinfo, r.rangetypid);
  return BoolGetDatum(range_contains_elem_internal(typcache, r, val));
}

// range, range -> bool functions

/** equality (internal version) */
export function range_eq_internal(typcache: TypeCacheEntry, r1: RangeType, r2: RangeType): boolean {
  const empty1 = [false];
  const empty2 = [false];
  // Different types should be prevented by ANYRANGE matching rules
  if (r1.rangetypid !== r2.rangetypid) {
    throw elog(21, $c, 592, 'range_eq_internal')("range types do not match");
  }
  const upper1 = new RangeBound();
  const lower1 = new RangeBound();
  range_deserialize(typcache, r1, lower1, upper1, empty1);
  const upper2 = new RangeBound();
  const lower2 = new RangeBound();
  range_deserialize(typcache, r2, lower2, upper2, empty2);
  if (empty1[0] && empty2[0]) {
    return true;
  }
  if (empty1[0] !== empty2[0]) {
    return false;
  }
  if (range_cmp_bounds(typcache, lower1, lower2) !== 0) {
    return false;
  }
  if (range_cmp_bounds(typcache, upper1, upper2) !== 0) {
    return false;
  }
  return true;
}

/** equality */
export function range_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const r2: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = range_get_typcache(fcinfo, r1.rangetypid);
  return BoolGetDatum(range_eq_internal(typcache, r1, r2));
}

/** inequality (internal version) */
export function range_ne_internal(typcache: TypeCacheEntry, r1: RangeType, r2: RangeType): boolean {
  return !range_eq_internal(typcache, r1, r2);
}

/** inequality */
export function range_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const r2: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = range_get_typcache(fcinfo, r1.rangetypid);
  return BoolGetDatum(range_ne_internal(typcache, r1, r2));
}

/** contains? */
export function range_contains(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const r2: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = range_get_typcache(fcinfo, r1.rangetypid);
  return BoolGetDatum(range_contains_internal(typcache, r1, r2));
}

/** contained by? */
export function range_contained_by(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const r2: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = range_get_typcache(fcinfo, r1.rangetypid);
  return BoolGetDatum(range_contained_by_internal(typcache, r1, r2));
}

/** strictly left of? (internal version) */
export function range_before_internal(typcache: TypeCacheEntry, r1: RangeType, r2: RangeType): boolean {
  const empty1 = [false];
  const empty2 = [false];
  // Different types should be prevented by ANYRANGE matching rules
  if (r1.rangetypid !== r2.rangetypid) {
    throw elog(21, $c, 683, 'range_before_internal')("range types do not match");
  }
  const upper1 = new RangeBound();
  const lower1 = new RangeBound();
  range_deserialize(typcache, r1, lower1, upper1, empty1);
  const upper2 = new RangeBound();
  const lower2 = new RangeBound();
  range_deserialize(typcache, r2, lower2, upper2, empty2);
  // An empty range is neither before nor after any other range
  if (empty1[0] || empty2[0]) {
    return false;
  }
  return range_cmp_bounds(typcache, upper1, lower2) < 0;
}

/** strictly left of? */
export function range_before(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const r2: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = range_get_typcache(fcinfo, r1.rangetypid);
  return BoolGetDatum(range_before_internal(typcache, r1, r2));
}

/** strictly right of? (internal version) */
export function range_after_internal(typcache: TypeCacheEntry, r1: RangeType, r2: RangeType): boolean {
  const empty1 = [false];
  const empty2 = [false];
  // Different types should be prevented by ANYRANGE matching rules
  if (r1.rangetypid !== r2.rangetypid) {
    throw elog(21, $c, 721, 'range_after_internal')("range types do not match");
  }
  const upper1 = new RangeBound();
  const lower1 = new RangeBound();
  range_deserialize(typcache, r1, lower1, upper1, empty1);
  const upper2 = new RangeBound();
  const lower2 = new RangeBound();
  range_deserialize(typcache, r2, lower2, upper2, empty2);
  // An empty range is neither before nor after any other range
  if (empty1[0] || empty2[0]) {
    return false;
  }
  return range_cmp_bounds(typcache, lower1, upper2) > 0;
}

/** strictly right of? */
export function range_after(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const r2: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = range_get_typcache(fcinfo, r1.rangetypid);
  return BoolGetDatum(range_after_internal(typcache, r1, r2));
}

/**
 * Check if two bounds A and B are "adjacent", where A is an upper bound and B
 * is a lower bound. For the bounds to be adjacent, each subtype value must
 * satisfy strictly one of the bounds: there are no values which satisfy both
 * bounds (i.e. less than A and greater than B); and there are no values which
 * satisfy neither bound (i.e. greater than A and less than B).
 *
 * For discrete ranges, we rely on the canonicalization function to see if A..B
 * normalizes to empty. (If there is no canonicalization function, it's
 * impossible for such a range to normalize to empty, so we needn't bother to
 * try.)
 *
 * If A == B, the ranges are adjacent only if the bounds have different
 * inclusive flags (i.e., exactly one of the ranges includes the common
 * boundary point).
 *
 * And if A > B then the ranges are not adjacent in this order.
 */
export function bounds_adjacent(typcache: TypeCacheEntry, boundA: RangeBound, boundB: RangeBound): boolean {
  let cmp: number = 0;
  cmp = range_cmp_bound_values(typcache, boundA, boundB);
  if (cmp < 0) {
    let r: RangeType = null;
    // Bounds do not overlap; see if there are points in between.
    // in a continuous subtype, there are assumed to be points between
    if (typcache.rng_canonical_finfo.fn_oid === 0) {
      return false;
    }
    // The bounds are of a discrete range type; so make a range A..B and
    // see if it's empty.
    // flip the inclusion flags
    boundA.inclusive = !boundA.inclusive;
    boundB.inclusive = !boundB.inclusive;
    // change upper/lower labels to avoid Assert failures
    boundA.lower = true;
    boundB.lower = false;
    r = make_range(typcache, boundA, boundB, false, null);
    return (range_get_flags(r) & 0x1) !== 0;
  } else if (cmp === 0) {
    return boundA.inclusive !== boundB.inclusive;
  } else {
    return false; // bounds overlap
  }
}

/** adjacent to (but not overlapping)? (internal version) */
export function range_adjacent_internal(typcache: TypeCacheEntry, r1: RangeType, r2: RangeType): boolean {
  const empty1 = [false];
  const empty2 = [false];
  // Different types should be prevented by ANYRANGE matching rules
  if (r1.rangetypid !== r2.rangetypid) {
    throw elog(21, $c, 817, 'range_adjacent_internal')("range types do not match");
  }
  const upper1 = new RangeBound();
  const lower1 = new RangeBound();
  range_deserialize(typcache, r1, lower1, upper1, empty1);
  const upper2 = new RangeBound();
  const lower2 = new RangeBound();
  range_deserialize(typcache, r2, lower2, upper2, empty2);
  // An empty range is not adjacent to any other range
  if (empty1[0] || empty2[0]) {
    return false;
  }
  // Given two ranges A..B and C..D, the ranges are adjacent if and only if
  // B is adjacent to C, or D is adjacent to A.
  return bounds_adjacent(typcache, cloneAs(RangeBound, upper1), cloneAs(RangeBound, lower2)) || bounds_adjacent(typcache, cloneAs(RangeBound, upper2), cloneAs(RangeBound, lower1));
}

/** adjacent to (but not overlapping)? */
export function range_adjacent(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const r2: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = range_get_typcache(fcinfo, r1.rangetypid);
  return BoolGetDatum(range_adjacent_internal(typcache, r1, r2));
}

/** overlaps? (internal version) */
export function range_overlaps_internal(typcache: TypeCacheEntry, r1: RangeType, r2: RangeType): boolean {
  const empty1 = [false];
  const empty2 = [false];
  // Different types should be prevented by ANYRANGE matching rules
  if (r1.rangetypid !== r2.rangetypid) {
    throw elog(21, $c, 860, 'range_overlaps_internal')("range types do not match");
  }
  const upper1 = new RangeBound();
  const lower1 = new RangeBound();
  range_deserialize(typcache, r1, lower1, upper1, empty1);
  const upper2 = new RangeBound();
  const lower2 = new RangeBound();
  range_deserialize(typcache, r2, lower2, upper2, empty2);
  // An empty range does not overlap any other range
  if (empty1[0] || empty2[0]) {
    return false;
  }
  if (range_cmp_bounds(typcache, lower1, lower2) >= 0 && range_cmp_bounds(typcache, lower1, upper2) <= 0) {
    return true;
  }
  if (range_cmp_bounds(typcache, lower2, lower1) >= 0 && range_cmp_bounds(typcache, lower2, upper1) <= 0) {
    return true;
  }
  return false;
}

/** overlaps? */
export function range_overlaps(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const r2: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = range_get_typcache(fcinfo, r1.rangetypid);
  return BoolGetDatum(range_overlaps_internal(typcache, r1, r2));
}

/** does not extend to right of? (internal version) */
export function range_overleft_internal(typcache: TypeCacheEntry, r1: RangeType, r2: RangeType): boolean {
  const empty1 = [false];
  const empty2 = [false];
  // Different types should be prevented by ANYRANGE matching rules
  if (r1.rangetypid !== r2.rangetypid) {
    throw elog(21, $c, 906, 'range_overleft_internal')("range types do not match");
  }
  const upper1 = new RangeBound();
  const lower1 = new RangeBound();
  range_deserialize(typcache, r1, lower1, upper1, empty1);
  const upper2 = new RangeBound();
  const lower2 = new RangeBound();
  range_deserialize(typcache, r2, lower2, upper2, empty2);
  // An empty range is neither before nor after any other range
  if (empty1[0] || empty2[0]) {
    return false;
  }
  if (range_cmp_bounds(typcache, upper1, upper2) <= 0) {
    return true;
  }
  return false;
}

/** does not extend to right of? */
export function range_overleft(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const r2: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = range_get_typcache(fcinfo, r1.rangetypid);
  return BoolGetDatum(range_overleft_internal(typcache, r1, r2));
}

/** does not extend to left of? (internal version) */
export function range_overright_internal(typcache: TypeCacheEntry, r1: RangeType, r2: RangeType): boolean {
  const empty1 = [false];
  const empty2 = [false];
  // Different types should be prevented by ANYRANGE matching rules
  if (r1.rangetypid !== r2.rangetypid) {
    throw elog(21, $c, 947, 'range_overright_internal')("range types do not match");
  }
  const upper1 = new RangeBound();
  const lower1 = new RangeBound();
  range_deserialize(typcache, r1, lower1, upper1, empty1);
  const upper2 = new RangeBound();
  const lower2 = new RangeBound();
  range_deserialize(typcache, r2, lower2, upper2, empty2);
  // An empty range is neither before nor after any other range
  if (empty1[0] || empty2[0]) {
    return false;
  }
  if (range_cmp_bounds(typcache, lower1, lower2) >= 0) {
    return true;
  }
  return false;
}

/** does not extend to left of? */
export function range_overright(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const r2: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = range_get_typcache(fcinfo, r1.rangetypid);
  return BoolGetDatum(range_overright_internal(typcache, r1, r2));
}

// range, range -> range functions

/** set difference */
export function range_minus(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const r2: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let ret: RangeType = null;
  let typcache: TypeCacheEntry = null;
  // Different types should be prevented by ANYRANGE matching rules
  if (r1.rangetypid !== r2.rangetypid) {
    throw elog(21, $c, 989, 'range_minus')("range types do not match");
  }
  typcache = range_get_typcache(fcinfo, r1.rangetypid);
  ret = range_minus_internal(typcache, r1, r2);
  if (ret) {
    return RangeTypePGetDatum(ret);
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

export function range_minus_internal(typcache: TypeCacheEntry, r1: RangeType, r2: RangeType): RangeType {
  const empty1 = [false];
  const empty2 = [false];
  let cmp_l1l2: number = 0;
  let cmp_l1u2: number = 0;
  let cmp_u1l2: number = 0;
  let cmp_u1u2: number = 0;
  const upper1 = new RangeBound();
  const lower1 = new RangeBound();
  range_deserialize(typcache, r1, lower1, upper1, empty1);
  const upper2 = new RangeBound();
  const lower2 = new RangeBound();
  range_deserialize(typcache, r2, lower2, upper2, empty2);
  // if either is empty, r1 is the correct answer
  if (empty1[0] || empty2[0]) {
    return r1;
  }
  cmp_l1l2 = range_cmp_bounds(typcache, lower1, lower2);
  cmp_l1u2 = range_cmp_bounds(typcache, lower1, upper2);
  cmp_u1l2 = range_cmp_bounds(typcache, upper1, lower2);
  cmp_u1u2 = range_cmp_bounds(typcache, upper1, upper2);
  if (cmp_l1l2 < 0 && cmp_u1u2 > 0) {
    throw ereport(21, $c, 1027, 'range_minus_internal')(errcode(130), errmsg("result of range difference would not be contiguous"));
  }
  if (cmp_l1u2 > 0 || cmp_u1l2 < 0) {
    return r1;
  }
  if (cmp_l1l2 >= 0 && cmp_u1u2 <= 0) {
    return make_empty_range(typcache);
  }
  if (cmp_l1l2 <= 0 && cmp_u1l2 >= 0 && cmp_u1u2 <= 0) {
    lower2.inclusive = !lower2.inclusive;
    lower2.lower = false; // it will become the upper bound
    return make_range(typcache, lower1, lower2, false, null);
  }
  if (cmp_l1l2 >= 0 && cmp_u1u2 >= 0 && cmp_l1u2 <= 0) {
    upper2.inclusive = !upper2.inclusive;
    upper2.lower = true; // it will become the lower bound
    return make_range(typcache, upper2, upper1, false, null);
  }
  throw elog(21, $c, 1051, 'range_minus_internal')("unexpected case in range_minus");
  return null;
}

/**
 * Set union.  If strict is true, it is an error that the two input ranges
 * are not adjacent or overlapping.
 */
export function range_union_internal(typcache: TypeCacheEntry, r1: RangeType, r2: RangeType, strict: boolean): RangeType {
  const empty1 = [false];
  const empty2 = [false];
  let result_lower: RangeBound = null;
  let result_upper: RangeBound = null;
  // Different types should be prevented by ANYRANGE matching rules
  if (r1.rangetypid !== r2.rangetypid) {
    throw elog(21, $c, 1074, 'range_union_internal')("range types do not match");
  }
  const upper1 = new RangeBound();
  const lower1 = new RangeBound();
  range_deserialize(typcache, r1, lower1, upper1, empty1);
  const upper2 = new RangeBound();
  const lower2 = new RangeBound();
  range_deserialize(typcache, r2, lower2, upper2, empty2);
  // if either is empty, the other is the correct answer
  if (empty1[0]) {
    return r2;
  }
  if (empty2[0]) {
    return r1;
  }
  if (strict && !range_overlaps_internal(typcache, r1, r2) && !range_adjacent_internal(typcache, r1, r2)) {
    throw ereport(21, $c, 1088, 'range_union_internal')(errcode(130), errmsg("result of range union would not be contiguous"));
  }
  if (range_cmp_bounds(typcache, lower1, lower2) < 0) {
    result_lower = lower1;
  } else {
    result_lower = lower2;
  }
  if (range_cmp_bounds(typcache, upper1, upper2) > 0) {
    result_upper = upper1;
  } else {
    result_upper = upper2;
  }
  return make_range(typcache, result_lower, result_upper, false, null);
}

export function range_union(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const r2: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = range_get_typcache(fcinfo, r1.rangetypid);
  return RangeTypePGetDatum(range_union_internal(typcache, r1, r2, true));
}

/**
 * range merge: like set union, except also allow and account for non-adjacent
 * input ranges.
 */
export function range_merge(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const r2: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = range_get_typcache(fcinfo, r1.rangetypid);
  return RangeTypePGetDatum(range_union_internal(typcache, r1, r2, false));
}

/** set intersection */
export function range_intersect(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const r2: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  // Different types should be prevented by ANYRANGE matching rules
  if (r1.rangetypid !== r2.rangetypid) {
    throw elog(21, $c, 1143, 'range_intersect')("range types do not match");
  }
  typcache = range_get_typcache(fcinfo, r1.rangetypid);
  return RangeTypePGetDatum(range_intersect_internal(typcache, r1, r2));
}

export function range_intersect_internal(typcache: TypeCacheEntry, r1: RangeType, r2: RangeType): RangeType {
  const empty1 = [false];
  const empty2 = [false];
  let result_lower: RangeBound = null;
  let result_upper: RangeBound = null;
  const upper1 = new RangeBound();
  const lower1 = new RangeBound();
  range_deserialize(typcache, r1, lower1, upper1, empty1);
  const upper2 = new RangeBound();
  const lower2 = new RangeBound();
  range_deserialize(typcache, r2, lower2, upper2, empty2);
  if (empty1[0] || empty2[0] || !range_overlaps_internal(typcache, r1, r2)) {
    return make_empty_range(typcache);
  }
  if (range_cmp_bounds(typcache, lower1, lower2) >= 0) {
    result_lower = lower1;
  } else {
    result_lower = lower2;
  }
  if (range_cmp_bounds(typcache, upper1, upper2) <= 0) {
    result_upper = upper1;
  } else {
    result_upper = upper2;
  }
  return make_range(typcache, result_lower, result_upper, false, null);
}

// range, range -> range, range functions

/**
 * range_split_internal - if r2 intersects the middle of r1, leaving non-empty
 * ranges on both sides, then return true and set output1 and output2 to the
 * results of r1 - r2 (in order). Otherwise return false and don't set output1
 * or output2. Neither input range should be empty.
 */
export function range_split_internal(typcache: TypeCacheEntry, r1: RangeType, r2: RangeType, output1: Arr<RangeType>, output2: Arr<RangeType>): boolean {
  const empty1 = [false];
  const empty2 = [false];
  const upper1 = new RangeBound();
  const lower1 = new RangeBound();
  range_deserialize(typcache, r1, lower1, upper1, empty1);
  const upper2 = new RangeBound();
  const lower2 = new RangeBound();
  range_deserialize(typcache, r2, lower2, upper2, empty2);
  if (range_cmp_bounds(typcache, lower1, lower2) < 0 && range_cmp_bounds(typcache, upper1, upper2) > 0) {
    // Need to invert inclusive/exclusive for the lower2 and upper2
    // points. They can't be infinite though. We're allowed to overwrite
    // these RangeBounds since they only exist locally.
    lower2.inclusive = !lower2.inclusive;
    lower2.lower = false;
    upper2.inclusive = !upper2.inclusive;
    upper2.lower = true;
    output1[0] = make_range(typcache, lower1, lower2, false, null);
    output2[0] = make_range(typcache, upper2, upper1, false, null);
    return true;
  }
  return false;
}

/**
 * range_minus_multi - like range_minus but as a SRF to accommodate splits,
 * with no result rows if the result would be empty.
 */
export function range_minus_multi(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let fctx: range_minus_multi_fctx = null;
  let oldcontext: MemoryContextData = null;
  // stuff done only on the first call of the function
  if (fcinfo.flinfo.fn_extra === null) {
    let r1: RangeType = null;
    let r2: RangeType = null;
    let rngtypid: Oid = 0;
    let typcache: TypeCacheEntry = null;
    // create a function context for cross-call persistence
    funcctx = init_MultiFuncCall(fcinfo);
    // switch to memory context appropriate for multiple function calls
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    r1 = DatumGetRangeTypeP(fcinfo.args[0].value);
    r2 = DatumGetRangeTypeP(fcinfo.args[1].value);
    // Different types should be prevented by ANYRANGE matching rules
    if (r1.rangetypid !== r2.rangetypid) {
      throw elog(21, $c, 1262, 'range_minus_multi')("range types do not match");
    }
    // allocate memory for user context
    fctx = new range_minus_multi_fctx();
    // Initialize state. We can't store the range typcache in fn_extra
    // because the caller uses that for the SRF state.
    rngtypid = r1.rangetypid;
    typcache = lookup_type_cache(rngtypid, TYPECACHE_RANGE_INFO);
    if (typcache.rngelemtype === null) {
      throw elog(21, $c, 1274, 'range_minus_multi')("type %u is not a range type", rngtypid);
    }
    range_minus_multi_internal(typcache, r1, r2, fctx.rs, fctx.n$);
    funcctx.user_fctx = fctx;
    MemoryContextSwitchTo(oldcontext);
  }
  // stuff done on every call of the function
  funcctx = per_MultiFuncCall(fcinfo);
  fctx = funcctx.user_fctx;
  if (funcctx.call_cntr < BigInt.asUintN(64, BigInt(fctx.n))) {
    // We must keep these on separate lines because SRF_RETURN_NEXT does
    // call_cntr++:
    const ret: RangeType = fctx.rs[Number(funcctx.call_cntr)];
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return RangeTypePGetDatum(ret);
    }
  } else {
    // do when there is no more left
    {
      let rsi: ReturnSetInfo = null;
      end_MultiFuncCall(fcinfo, funcctx);
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprEndResult;
      fcinfo.isnull = true;
      return 0;
    }
  }
}

/**
 * range_minus_multi_internal - Subtracts r2 from r1
 *
 * The subtraction can produce zero, one, or two resulting ranges. We return
 * the results by setting outputs and outputn to the ranges remaining and their
 * count (respectively). The results will never contain empty ranges and will
 * be ordered. Caller should set outputs to a two-element array of RangeType
 * pointers.
 */
export function range_minus_multi_internal(typcache: TypeCacheEntry, r1: RangeType, r2: RangeType, outputs: Arr<RangeType>, outputn: Arr<number>): void {
  let cmp_l1l2: number = 0;
  let cmp_l1u2: number = 0;
  let cmp_u1l2: number = 0;
  let cmp_u1u2: number = 0;
  const empty1 = [false];
  const empty2 = [false];
  const upper1 = new RangeBound();
  const lower1 = new RangeBound();
  range_deserialize(typcache, r1, lower1, upper1, empty1);
  const upper2 = new RangeBound();
  const lower2 = new RangeBound();
  range_deserialize(typcache, r2, lower2, upper2, empty2);
  if (empty1[0]) {
    // if r1 is empty then r1 - r2 is empty, so return zero results
    outputn[0] = 0;
    return;
  } else if (empty2[0]) {
    // r2 is empty so the result is just r1 (which we know is not empty)
    outputs[0] = r1;
    outputn[0] = 1;
    return;
  }
  // Use the same logic as range_minus_internal, but support the split case
  cmp_l1l2 = range_cmp_bounds(typcache, lower1, lower2);
  cmp_l1u2 = range_cmp_bounds(typcache, lower1, upper2);
  cmp_u1l2 = range_cmp_bounds(typcache, upper1, lower2);
  cmp_u1u2 = range_cmp_bounds(typcache, upper1, upper2);
  if (cmp_l1l2 < 0 && cmp_u1u2 > 0) {
    lower2.inclusive = !lower2.inclusive;
    lower2.lower = false; // it will become the upper bound
    outputs[0] = make_range(typcache, lower1, lower2, false, null);
    upper2.inclusive = !upper2.inclusive;
    upper2.lower = true; // it will become the lower bound
    outputs[1] = make_range(typcache, upper2, upper1, false, null);
    outputn[0] = 2;
  } else if (cmp_l1u2 > 0 || cmp_u1l2 < 0) {
    outputs[0] = r1;
    outputn[0] = 1;
  } else if (cmp_l1l2 >= 0 && cmp_u1u2 <= 0) {
    outputn[0] = 0;
  } else if (cmp_l1l2 <= 0 && cmp_u1l2 >= 0 && cmp_u1u2 <= 0) {
    lower2.inclusive = !lower2.inclusive;
    lower2.lower = false; // it will become the upper bound
    outputs[0] = make_range(typcache, lower1, lower2, false, null);
    outputn[0] = 1;
  } else if (cmp_l1l2 >= 0 && cmp_u1u2 >= 0 && cmp_l1u2 <= 0) {
    upper2.inclusive = !upper2.inclusive;
    upper2.lower = true; // it will become the lower bound
    outputs[0] = make_range(typcache, upper2, upper1, false, null);
    outputn[0] = 1;
  } else {
    throw elog(21, $c, 1386, 'range_minus_multi_internal')("unexpected case in range_minus_multi");
  }
}

/** range -> range aggregate functions */
export function range_intersect_agg_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  const aggContext = [null] as Arr<MemoryContextData>;
  let rngtypoid: Oid = 0;
  let typcache: TypeCacheEntry = null;
  let result: RangeType = null;
  let current: RangeType = null;
  if (AggCheckCallContext(fcinfo, aggContext) === 0) {
    throw elog(21, $c, 1402, 'range_intersect_agg_transfn')("range_intersect_agg_transfn called in non-aggregate context");
  }
  rngtypoid = get_fn_expr_argtype(fcinfo.flinfo, 1);
  if (!type_is_range(rngtypoid)) {
    throw elog(21, $c, 1406, 'range_intersect_agg_transfn')("range_intersect_agg must be called with a range");
  }
  typcache = range_get_typcache(fcinfo, rngtypoid);
  // strictness ensures these are non-null
  result = DatumGetRangeTypeP(fcinfo.args[0].value);
  current = DatumGetRangeTypeP(fcinfo.args[1].value);
  result = range_intersect_internal(typcache, result, current);
  return RangeTypePGetDatum(result);
}

// Btree support

/** btree comparator */
export function range_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const r2: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  const empty1 = [false];
  const empty2 = [false];
  let cmp: number = 0;
  check_stack_depth(); // recurses when subtype is a range type
  // Different types should be prevented by ANYRANGE matching rules
  if (r1.rangetypid !== r2.rangetypid) {
    throw elog(21, $c, 1440, 'range_cmp')("range types do not match");
  }
  typcache = range_get_typcache(fcinfo, r1.rangetypid);
  const upper1 = new RangeBound();
  const lower1 = new RangeBound();
  range_deserialize(typcache, r1, lower1, upper1, empty1);
  const upper2 = new RangeBound();
  const lower2 = new RangeBound();
  range_deserialize(typcache, r2, lower2, upper2, empty2);
  // For b-tree use, empty ranges sort before all else
  if (empty1[0] && empty2[0]) {
    cmp = 0;
  } else if (empty1[0]) {
    cmp = -1;
  } else if (empty2[0]) {
    cmp = 1;
  } else {
    cmp = range_cmp_bounds(typcache, lower1, lower2);
    if (cmp === 0) {
      cmp = range_cmp_bounds(typcache, upper1, upper2);
    }
  }
  if (!samePtr(r1, RangeType.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(r1);
  }
  if (!samePtr(r2, RangeType.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(r2);
  }
  return Int32GetDatum(cmp);
}

/** Sort support strategy routine */
export function range_sortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  ssup.comparator = range_fast_cmp;
  ssup.ssup_extra = null;
  return 0;
}

/** like range_cmp, but uses the new sortsupport interface */
export function range_fast_cmp(a: Datum, b: Datum, ssup: SortSupportData): number {
  const range_a: RangeType = DatumGetRangeTypeP(a);
  const range_b: RangeType = DatumGetRangeTypeP(b);
  let typcache: TypeCacheEntry = null;
  const empty1 = [false];
  const empty2 = [false];
  let cmp: number = 0;
  // cache the range info between calls
  if (ssup.ssup_extra === null) {
    ssup.ssup_extra = lookup_type_cache(range_a.rangetypid, TYPECACHE_RANGE_INFO);
  }
  typcache = ssup.ssup_extra;
  const upper1 = new RangeBound();
  const lower1 = new RangeBound();
  range_deserialize(typcache, range_a, lower1, upper1, empty1);
  const upper2 = new RangeBound();
  const lower2 = new RangeBound();
  range_deserialize(typcache, range_b, lower2, upper2, empty2);
  // For b-tree use, empty ranges sort before all else
  if (empty1[0] && empty2[0]) {
    cmp = 0;
  } else if (empty1[0]) {
    cmp = -1;
  } else if (empty2[0]) {
    cmp = 1;
  } else {
    cmp = range_cmp_bounds(typcache, lower1, lower2);
    if (cmp === 0) {
      cmp = range_cmp_bounds(typcache, upper1, upper2);
    }
  }
  if (!samePtr(range_a, RangeType.of(DatumGetPointer(a)))) {
    pfree(range_a);
  }
  if (!samePtr(range_b, RangeType.of(DatumGetPointer(b)))) {
    pfree(range_b);
  }
  return cmp;
}

/** inequality operators using the range_cmp function */
export function range_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const cmp: number = DatumGetInt32(range_cmp(fcinfo));
  return BoolGetDatum(cmp < 0);
}

export function range_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const cmp: number = DatumGetInt32(range_cmp(fcinfo));
  return BoolGetDatum(cmp <= 0);
}

export function range_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const cmp: number = DatumGetInt32(range_cmp(fcinfo));
  return BoolGetDatum(cmp >= 0);
}

export function range_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const cmp: number = DatumGetInt32(range_cmp(fcinfo));
  return BoolGetDatum(cmp > 0);
}

// Hash support

/** hash a range value */
export function hash_range(fcinfo: FunctionCallInfoBaseData): Datum {
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  let result: number = 0;
  let typcache: TypeCacheEntry = null;
  let scache: TypeCacheEntry = null;
  const empty = [false];
  let flags: number = 0;
  let lower_hash: number = 0;
  let upper_hash: number = 0;
  check_stack_depth(); // recurses when subtype is a range type
  typcache = range_get_typcache(fcinfo, r.rangetypid);
  const upper = new RangeBound();
  const lower = new RangeBound();
  // deserialize
  range_deserialize(typcache, r, lower, upper, empty);
  flags = range_get_flags(r);
  // Look up the element type's hash function, if not done already.
  scache = typcache.rngelemtype;
  if (scache.hash_proc_finfo.fn_oid === 0) {
    scache = lookup_type_cache(scache.type_id, TYPECACHE_HASH_PROC_FINFO);
    if (scache.hash_proc_finfo.fn_oid === 0) {
      throw ereport(21, $c, 1595, 'hash_range')(errcode(52461700), errmsg("could not identify a hash function for type %s", format_type_be(scache.type_id)));
    }
  }
  // Apply the hash function to each bound.
  if ((flags & 41) === 0) {
    lower_hash = DatumGetUInt32(FunctionCall1Coll(scache.hash_proc_finfo, typcache.rng_collation, lower.val));
  } else {
    lower_hash = 0;
  }
  if ((flags & 81) === 0) {
    upper_hash = DatumGetUInt32(FunctionCall1Coll(scache.hash_proc_finfo, typcache.rng_collation, upper.val));
  } else {
    upper_hash = 0;
  }
  // Merge hashes of flags and bounds
  result = hash_bytes_uint32(flags >>> 0);
  result = (result ^ lower_hash) >>> 0;
  result = pg_rotate_left32(result, 1);
  result = (result ^ upper_hash) >>> 0;
  return Int32GetDatum(result | 0);
}

/**
 * Returns 64-bit value by hashing a value to a 64-bit value, with a seed.
 * Otherwise, similar to hash_range.
 */
export function hash_range_extended(fcinfo: FunctionCallInfoBaseData): Datum {
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const seed: Datum = fcinfo.args[1].value;
  let result: bigint = 0n;
  let typcache: TypeCacheEntry = null;
  let scache: TypeCacheEntry = null;
  const empty = [false];
  let flags: number = 0;
  let lower_hash: bigint = 0n;
  let upper_hash: bigint = 0n;
  check_stack_depth();
  typcache = range_get_typcache(fcinfo, r.rangetypid);
  const upper = new RangeBound();
  const lower = new RangeBound();
  range_deserialize(typcache, r, lower, upper, empty);
  flags = range_get_flags(r);
  scache = typcache.rngelemtype;
  if (scache.hash_extended_proc_finfo.fn_oid === 0) {
    scache = lookup_type_cache(scache.type_id, TYPECACHE_HASH_EXTENDED_PROC_FINFO);
    if (scache.hash_extended_proc_finfo.fn_oid === 0) {
      throw ereport(21, $c, 1659, 'hash_range_extended')(errcode(52461700), errmsg("could not identify a hash function for type %s", format_type_be(scache.type_id)));
    }
  }
  if ((flags & 41) === 0) {
    lower_hash = DatumGetUInt64(FunctionCall2Coll(scache.hash_extended_proc_finfo, typcache.rng_collation, lower.val, seed));
  } else {
    lower_hash = 0n;
  }
  if ((flags & 81) === 0) {
    upper_hash = DatumGetUInt64(FunctionCall2Coll(scache.hash_extended_proc_finfo, typcache.rng_collation, upper.val, seed));
  } else {
    upper_hash = 0n;
  }
  // Merge hashes of flags and bounds
  result = DatumGetUInt64(hash_uint32_extended(flags >>> 0, BigInt.asUintN(64, DatumGetInt64(seed))));
  result = result ^ lower_hash;
  result = BigInt.asUintN(64, result << 1n) & 0xfffffffefffffffen | result >> 31n & 4294967297n;
  result = result ^ upper_hash;
  return UInt64GetDatum(result);
}

/**
 * CANONICAL FUNCTIONS
 *
 *  Functions for specific built-in range types.
 */
export function int4range_canonical(fcinfo: FunctionCallInfoBaseData): Datum {
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  let typcache: TypeCacheEntry = null;
  const empty = [false];
  typcache = range_get_typcache(fcinfo, r.rangetypid);
  const upper = new RangeBound();
  const lower = new RangeBound();
  range_deserialize(typcache, r, lower, upper, empty);
  if (empty[0]) {
    return RangeTypePGetDatum(r);
  }
  if (!lower.infinite && !lower.inclusive) {
    const bnd: number = DatumGetInt32(lower.val);
    // Handle possible overflow manually
    if (bnd === 2147483647) {
      errsave(escontext, $c, 1722, 'int4range_canonical')?.(errcode(50331778), errmsg("integer out of range"));
      return 0;
    }
    lower.val = Int32GetDatum(bnd + 1);
    lower.inclusive = true;
  }
  if (!upper.infinite && upper.inclusive) {
    const bnd: number = DatumGetInt32(upper.val);
    // Handle possible overflow manually
    if (bnd === 2147483647) {
      errsave(escontext, $c, 1735, 'int4range_canonical')?.(errcode(50331778), errmsg("integer out of range"));
      return 0;
    }
    upper.val = Int32GetDatum(bnd + 1);
    upper.inclusive = false;
  }
  return RangeTypePGetDatum(range_serialize(typcache, lower, upper, false, escontext));
}

export function int8range_canonical(fcinfo: FunctionCallInfoBaseData): Datum {
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  let typcache: TypeCacheEntry = null;
  const empty = [false];
  typcache = range_get_typcache(fcinfo, r.rangetypid);
  const upper = new RangeBound();
  const lower = new RangeBound();
  range_deserialize(typcache, r, lower, upper, empty);
  if (empty[0]) {
    return RangeTypePGetDatum(r);
  }
  if (!lower.infinite && !lower.inclusive) {
    const bnd: bigint = DatumGetInt64(lower.val);
    // Handle possible overflow manually
    if (bnd === 9223372036854775807n) {
      errsave(escontext, $c, 1769, 'int8range_canonical')?.(errcode(50331778), errmsg("bigint out of range"));
      return 0;
    }
    lower.val = Int64GetDatum(BigInt.asIntN(64, bnd + 1n));
    lower.inclusive = true;
  }
  if (!upper.infinite && upper.inclusive) {
    const bnd: bigint = DatumGetInt64(upper.val);
    // Handle possible overflow manually
    if (bnd === 9223372036854775807n) {
      errsave(escontext, $c, 1782, 'int8range_canonical')?.(errcode(50331778), errmsg("bigint out of range"));
      return 0;
    }
    upper.val = Int64GetDatum(BigInt.asIntN(64, bnd + 1n));
    upper.inclusive = false;
  }
  return RangeTypePGetDatum(range_serialize(typcache, lower, upper, false, escontext));
}

export function daterange_canonical(fcinfo: FunctionCallInfoBaseData): Datum {
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  let typcache: TypeCacheEntry = null;
  const empty = [false];
  typcache = range_get_typcache(fcinfo, r.rangetypid);
  const upper = new RangeBound();
  const lower = new RangeBound();
  range_deserialize(typcache, r, lower, upper, empty);
  if (empty[0]) {
    return RangeTypePGetDatum(r);
  }
  if (!lower.infinite && !(DatumGetDateADT(lower.val) === -2147483648 || DatumGetDateADT(lower.val) === 2147483647) && !lower.inclusive) {
    let bnd: DateADT = DatumGetDateADT(lower.val);
    // Check for overflow -- note we already eliminated PG_INT32_MAX
    bnd++;
    if (!(-2451545 <= bnd && bnd < 2145031949)) {
      errsave(escontext, $c, 1818, 'daterange_canonical')?.(errcode(134217858), errmsg("date out of range"));
      return 0;
    }
    lower.val = DateADTGetDatum(bnd);
    lower.inclusive = true;
  }
  if (!upper.infinite && !(DatumGetDateADT(upper.val) === -2147483648 || DatumGetDateADT(upper.val) === 2147483647) && upper.inclusive) {
    let bnd: DateADT = DatumGetDateADT(upper.val);
    // Check for overflow -- note we already eliminated PG_INT32_MAX
    bnd++;
    if (!(-2451545 <= bnd && bnd < 2145031949)) {
      errsave(escontext, $c, 1833, 'daterange_canonical')?.(errcode(134217858), errmsg("date out of range"));
      return 0;
    }
    upper.val = DateADTGetDatum(bnd);
    upper.inclusive = false;
  }
  return RangeTypePGetDatum(range_serialize(typcache, lower, upper, false, escontext));
}

/**
 * SUBTYPE_DIFF FUNCTIONS
 *
 * Functions for specific built-in range types.
 *
 * Note that subtype_diff does return the difference, not the absolute value
 * of the difference, and it must take care to avoid overflow.
 */
export function int4range_subdiff(fcinfo: FunctionCallInfoBaseData): Datum {
  const v1: number = DatumGetInt32(fcinfo.args[0].value);
  const v2: number = DatumGetInt32(fcinfo.args[1].value);
  return Float8GetDatum(v1 - v2);
}

export function int8range_subdiff(fcinfo: FunctionCallInfoBaseData): Datum {
  const v1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const v2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return Float8GetDatum(Number(v1) - Number(v2));
}

export function numrange_subdiff(fcinfo: FunctionCallInfoBaseData): Datum {
  const v1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const v2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let numresult: NumericData = null;
  let floatresult: number = 0;
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  // The difference can exceed numeric's range, or be unrepresentable in
  // float8.  None of the callers is prepared to handle an error, so
  // saturate to infinity (or round to zero) instead.
  numresult = numeric_sub_safe(v1, v2, escontext as any as Node);
  if (escontext.error_occurred) {
    // The values v1 and v2 may be in arbitrary order.
    if (DatumGetBool(DirectFunctionCall2Coll(numeric_lt, 0, NumericGetDatum(v1), NumericGetDatum(v2)))) {
      floatresult = -get_float8_infinity();
    } else {
      floatresult = get_float8_infinity();
    }
  } else {
    floatresult = DatumGetFloat8(DirectFunctionCall1Coll(numeric_float8_no_overflow, 0, NumericGetDatum(numresult)));
    pfree(numresult);
  }
  if (!samePtr(v1, NumericData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(v1);
  }
  if (!samePtr(v2, NumericData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(v2);
  }
  return Float8GetDatum(floatresult);
}

export function daterange_subdiff(fcinfo: FunctionCallInfoBaseData): Datum {
  const v1: number = DatumGetInt32(fcinfo.args[0].value);
  const v2: number = DatumGetInt32(fcinfo.args[1].value);
  return Float8GetDatum(v1 - v2);
}

export function tsrange_subdiff(fcinfo: FunctionCallInfoBaseData): Datum {
  const v1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const v2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  let result: number = 0;
  result = (Number(v1) - Number(v2)) / USECS_PER_SEC;
  return Float8GetDatum(result);
}

export function tstzrange_subdiff(fcinfo: FunctionCallInfoBaseData): Datum {
  const v1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const v2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  let result: number = 0;
  result = (Number(v1) - Number(v2)) / USECS_PER_SEC;
  return Float8GetDatum(result);
}

// SUPPORT FUNCTIONS
//
//  These functions aren't in pg_proc, but are useful for
//  defining new generic range functions in C.

/**
 * range_get_typcache: get cached information about a range type
 *
 * This is for use by range-related functions that follow the convention
 * of using the fn_extra field as a pointer to the type cache entry for
 * the range type.  Functions that need to cache more information than
 * that must fend for themselves.
 */
export function range_get_typcache(fcinfo: FunctionCallInfoBaseData, rngtypid: Oid): TypeCacheEntry {
  let typcache: TypeCacheEntry = fcinfo.flinfo.fn_extra;
  if (typcache === null || typcache.type_id !== rngtypid) {
    typcache = lookup_type_cache(rngtypid, TYPECACHE_RANGE_INFO);
    if (typcache.rngelemtype === null) {
      throw elog(21, $c, 1969, 'range_get_typcache')("type %u is not a range type", rngtypid);
    }
    fcinfo.flinfo.fn_extra = typcache;
  }
  return typcache;
}

/**
 * range_serialize: construct a range value from bounds and empty-flag
 *
 * This does not force canonicalization of the range value.  In most cases,
 * external callers should only be canonicalization functions.  Note that
 * we perform some datatype-independent canonicalization checks anyway.
 */
export function range_serialize(typcache: TypeCacheEntry, lower: RangeBound, upper: RangeBound, empty: boolean, escontext: Node): RangeType {
  let range: RangeType = null;
  let cmp: number = 0;
  let msize: number = 0;
  let ptr: any = null;
  let typlen: number = 0;
  let typbyval: boolean = false;
  let typalign: number = 0;
  let typstorage: number = 0;
  let flags: number = 0;
  // Verify range is not invalid on its face, and construct flags value,
  // preventing any non-canonical combinations such as infinite+inclusive.
  if (empty) {
    flags |= RANGE_EMPTY;
  } else {
    cmp = range_cmp_bound_values(typcache, lower, upper);
    // error check: if lower bound value is above upper, it's wrong
    if (cmp > 0) {
      errsave(escontext, $c, 2012, 'range_serialize')?.(errcode(130), errmsg("range lower bound must be less than or equal to range upper bound"));
      return null;
    }
    // if bounds are equal, and not both inclusive, range is empty
    if (cmp === 0 && !(lower.inclusive && upper.inclusive)) {
      flags |= RANGE_EMPTY;
    } else {
      // infinite boundaries are never inclusive
      if (lower.infinite) {
        flags |= RANGE_LB_INF;
      } else if (lower.inclusive) {
        flags |= RANGE_LB_INC;
      }
      if (upper.infinite) {
        flags |= RANGE_UB_INF;
      } else if (upper.inclusive) {
        flags |= RANGE_UB_INC;
      }
    }
  }
  // Fetch information about range's element type
  typlen = typcache.rngelemtype.typlen;
  typbyval = typcache.rngelemtype.typbyval;
  typalign = typcache.rngelemtype.typalign;
  typstorage = typcache.rngelemtype.typstorage;
  // Count space for varlena header and range type's OID
  msize = RangeType.$size;
  // Count space for bounds
  if ((flags & 41) === 0) {
    // Make sure item to be inserted is not toasted.  It is essential that
    // we not insert an out-of-line toast value pointer into a range
    // object, for the same reasons that arrays and records can't contain
    // them.  It would work to store a compressed-in-line value, but we
    // prefer to decompress and then let compression be applied to the
    // whole range object if necessary.  But, unlike arrays, we do allow
    // short-header varlena objects to stay as-is.
    if (typlen === -1) {
      lower.val = pg_detoast_datum_packed(DatumGetPointer(lower.val)) ?? 0;
    }
    msize = datum_compute_size(msize, lower.val, typbyval, typalign, typlen, typstorage);
  }
  if ((flags & 81) === 0) {
    // Make sure item to be inserted is not toasted
    if (typlen === -1) {
      upper.val = pg_detoast_datum_packed(DatumGetPointer(upper.val)) ?? 0;
    }
    msize = datum_compute_size(msize, upper.val, typbyval, typalign, typlen, typstorage);
  }
  // Add space for flag byte
  msize += 1;
  // Note: zero-fill is required here, just as in heap tuples
  range = RangeType.palloc(msize);
  SET_VARSIZE(range, msize);
  // Now fill in the datum
  range.rangetypid = typcache.type_id;
  ptr = RangeType.at(range, 1);
  if ((flags & 41) === 0) {
    ptr = datum_write(ptr, lower.val, typbyval, typalign, typlen, typstorage);
  }
  if ((flags & 81) === 0) {
    ptr = datum_write(ptr, upper.val, typbyval, typalign, typlen, typstorage);
  }
  ptr.$m.i8[ptr.$o] = flags;
  return range;
}

/**
 * range_deserialize: deconstruct a range value
 *
 * NB: the given range object must be fully detoasted; it cannot have a
 * short varlena header.
 *
 * Note that if the element type is pass-by-reference, the datums in the
 * RangeBound structs will be pointers into the given range object.
 */
export function range_deserialize(typcache: TypeCacheEntry, range: RangeType, lower: RangeBound, upper: RangeBound, empty: Arr<boolean>): void {
  let flags: number = 0;
  let typlen: number = 0;
  let typbyval: boolean = false;
  let typalign: number = 0;
  let ptr: Ptr = null;
  let lbound: Datum = 0;
  let ubound: Datum = 0;
  // assert caller passed the right typcache entry
  // fetch the flag byte from datum's last byte
  flags = range.$add(VARSIZE(range) + -1).$i8(0);
  // fetch information about range's element type
  typlen = typcache.rngelemtype.typlen;
  typbyval = typcache.rngelemtype.typbyval;
  typalign = typcache.rngelemtype.typalign;
  // initialize data pointer just after the range OID
  ptr = RangeType.at(range, 1);
  // fetch lower bound, if any
  if ((flags & 41) === 0) {
    // att_align_pointer cannot be necessary here
    lbound = fetch_att(ptr, typbyval, typlen);
    ptr = typlen > 0 ? ptr.$add(typlen) : typlen === -1 ? ptr.$add(VARSIZE_ANY(ptr)) : ptr.$add(strlen(ptr) + 1);
  } else {
    lbound = 0;
  }
  // fetch upper bound, if any
  if ((flags & 81) === 0) {
    ptr = (typlen === -1 && ptr.$m.u8[ptr.$o] !== 0 ? ptr : alignPtr(ptr, typalign_to_alignby(typalign)));
    ubound = fetch_att(ptr, typbyval, typlen);
    // no need for att_addlength_pointer
  } else {
    ubound = 0;
  }
  // emit results
  empty[0] = (flags & RANGE_EMPTY) !== 0;
  lower.val = lbound;
  lower.infinite = (flags & RANGE_LB_INF) !== 0;
  lower.inclusive = (flags & RANGE_LB_INC) !== 0;
  lower.lower = true;
  upper.val = ubound;
  upper.infinite = (flags & RANGE_UB_INF) !== 0;
  upper.inclusive = (flags & RANGE_UB_INC) !== 0;
  upper.lower = false;
}

/**
 * range_get_flags: just get the flags from a RangeType value.
 *
 * This is frequently useful in places that only need the flags and not
 * the full results of range_deserialize.
 */
export function range_get_flags(range: RangeType): number {
  // fetch the flag byte from datum's last byte
  return range.$add(VARSIZE(range) + -1).$i8(0);
}

/**
 * range_set_contain_empty: set the RANGE_CONTAIN_EMPTY bit in the value.
 *
 * This is only needed in GiST operations, so we don't include a provision
 * for setting it in range_serialize; rather, this function must be applied
 * afterwards.
 */
export function range_set_contain_empty(range: RangeType): void {
  let flagsp: Ptr = null;
  // flag byte is datum's last byte
  flagsp = range.$add(VARSIZE(range) + -1);
  flagsp.$m.i8[flagsp.$o] |= RANGE_CONTAIN_EMPTY;
}

/**
 * This both serializes and canonicalizes (if applicable) the range.
 * This should be used by most callers.
 */
export function make_range(typcache: TypeCacheEntry, lower: RangeBound, upper: RangeBound, empty: boolean, escontext: Node): RangeType {
  let range: RangeType = null;
  range = range_serialize(typcache, lower, upper, empty, escontext);
  if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
    return null;
  }
  // no need to call canonical on empty ranges ...
  if (typcache.rng_canonical_finfo.fn_oid !== 0 && !((range_get_flags(range) & 0x1) !== 0)) {
    // Do this the hard way so that we can pass escontext
    const fcinfo: FunctionCallInfoBaseData = callInfo(1);
    let result: Datum = 0;
    fcinfo.flinfo = typcache.rng_canonical_finfo;
    fcinfo.context = escontext;
    fcinfo.resultinfo = null;
    fcinfo.fncollation = 0;
    fcinfo.isnull = false;
    fcinfo.nargs = 1;
    fcinfo.args[0].value = RangeTypePGetDatum(range);
    fcinfo.args[0].isnull = false;
    result = fcinfo.flinfo.fn_addr(fcinfo);
    if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
      return null;
    }
    // Should not get a null result if there was no error
    if (fcinfo.isnull) {
      throw elog(21, $c, 2240, 'make_range')("function %u returned NULL", typcache.rng_canonical_finfo.fn_oid);
    }
    range = DatumGetRangeTypeP(result);
  }
  return range;
}

/**
 * Compare two range boundary points, returning <0, 0, or >0 according to
 * whether b1 is less than, equal to, or greater than b2.
 *
 * The boundaries can be any combination of upper and lower; so it's useful
 * for a variety of operators.
 *
 * The simple case is when b1 and b2 are both finite and inclusive, in which
 * case the result is just a comparison of the values held in b1 and b2.
 *
 * If a bound is exclusive, then we need to know whether it's a lower bound,
 * in which case we treat the boundary point as "just greater than" the held
 * value; or an upper bound, in which case we treat the boundary point as
 * "just less than" the held value.
 *
 * If a bound is infinite, it represents minus infinity (less than every other
 * point) if it's a lower bound; or plus infinity (greater than every other
 * point) if it's an upper bound.
 *
 * There is only one case where two boundaries compare equal but are not
 * identical: when both bounds are inclusive and hold the same finite value,
 * but one is an upper bound and the other a lower bound.
 */
export function range_cmp_bounds(typcache: TypeCacheEntry, b1: RangeBound, b2: RangeBound): number {
  let result: number = 0;
  // First, handle cases involving infinity, which don't require invoking
  // the comparison proc.
  if (b1.infinite && b2.infinite) {
    // Both are infinity, so they are equal unless one is lower and the
    // other not.
    if (b1.lower === b2.lower) {
      return 0;
    } else {
      return b1.lower ? -1 : 1;
    }
  } else if (b1.infinite) {
    return b1.lower ? -1 : 1;
  } else if (b2.infinite) {
    return b2.lower ? 1 : -1;
  }
  // Both boundaries are finite, so compare the held values.
  result = DatumGetInt32(FunctionCall2Coll(typcache.rng_cmp_proc_finfo, typcache.rng_collation, b1.val, b2.val));
  // If the comparison is anything other than equal, we're done. If they
  // compare equal though, we still have to consider whether the boundaries
  // are inclusive or exclusive.
  if (result === 0) {
    if (!b1.inclusive && !b2.inclusive) {
      // both are exclusive
      if (b1.lower === b2.lower) {
        return 0;
      } else {
        return b1.lower ? 1 : -1;
      }
    } else if (!b1.inclusive) {
      return b1.lower ? 1 : -1;
    } else if (!b2.inclusive) {
      return b2.lower ? -1 : 1;
    } else {
      // Both are inclusive and the values held are equal, so they are
      // equal regardless of whether they are upper or lower boundaries,
      // or a mix.
      return 0;
    }
  }
  return result;
}

/**
 * Compare two range boundary point values, returning <0, 0, or >0 according
 * to whether b1 is less than, equal to, or greater than b2.
 *
 * This is similar to but simpler than range_cmp_bounds().  We just compare
 * the values held in b1 and b2, ignoring inclusive/exclusive flags.  The
 * lower/upper flags only matter for infinities, where they tell us if the
 * infinity is plus or minus.
 */
export function range_cmp_bound_values(typcache: TypeCacheEntry, b1: RangeBound, b2: RangeBound): number {
  // First, handle cases involving infinity, which don't require invoking
  // the comparison proc.
  if (b1.infinite && b2.infinite) {
    // Both are infinity, so they are equal unless one is lower and the
    // other not.
    if (b1.lower === b2.lower) {
      return 0;
    } else {
      return b1.lower ? -1 : 1;
    }
  } else if (b1.infinite) {
    return b1.lower ? -1 : 1;
  } else if (b2.infinite) {
    return b2.lower ? 1 : -1;
  }
  // Both boundaries are finite, so compare the held values.
  return DatumGetInt32(FunctionCall2Coll(typcache.rng_cmp_proc_finfo, typcache.rng_collation, b1.val, b2.val));
}

/**
 * qsort callback for sorting ranges.
 *
 * Two empty ranges compare equal; an empty range sorts to the left of any
 * non-empty range.  Two non-empty ranges are sorted by lower bound first
 * and by upper bound next.
 */
export function range_compare(key1: any, key2: any, arg: any): number {
  const r1: RangeType = key1[0];
  const r2: RangeType = key2[0];
  const typcache: TypeCacheEntry = arg;
  const empty1 = [false];
  const empty2 = [false];
  let cmp: number = 0;
  const upper1 = new RangeBound();
  const lower1 = new RangeBound();
  range_deserialize(typcache, r1, lower1, upper1, empty1);
  const upper2 = new RangeBound();
  const lower2 = new RangeBound();
  range_deserialize(typcache, r2, lower2, upper2, empty2);
  if (empty1[0] && empty2[0]) {
    cmp = 0;
  } else if (empty1[0]) {
    cmp = -1;
  } else if (empty2[0]) {
    cmp = 1;
  } else {
    cmp = range_cmp_bounds(typcache, lower1, lower2);
    if (cmp === 0) {
      cmp = range_cmp_bounds(typcache, upper1, upper2);
    }
  }
  return cmp;
}

/** Build an empty range value of the type indicated by the typcache entry. */
export function make_empty_range(typcache: TypeCacheEntry): RangeType {
  const lower = new RangeBound();
  lower.val = 0;
  lower.infinite = false;
  lower.inclusive = false;
  lower.lower = true;
  const upper = new RangeBound();
  upper.val = 0;
  upper.infinite = false;
  upper.inclusive = false;
  upper.lower = false;
  return make_range(typcache, lower, upper, true, null);
}

/** Planner support function for elem_contained_by_range (<@ operator). */
export function elem_contained_by_range_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  let ret: Node = null;
  if (rawreq.type === T_SupportRequestSimplify) {
    const req: SupportRequestSimplify = rawreq as any as SupportRequestSimplify;
    const fexpr: FuncExpr = req.fcall;
    let leftop: Expr = null;
    let rightop: Expr = null;
    leftop = list_nth_cell(fexpr.args, 0).ptr_value;
    rightop = list_nth_cell(fexpr.args, 1).ptr_value;
    ret = find_simplified_clause(req.root, rightop, leftop);
  }
  return ret ?? 0;
}

/** Planner support function for range_contains_elem (@> operator). */
export function range_contains_elem_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  let ret: Node = null;
  if (rawreq.type === T_SupportRequestSimplify) {
    const req: SupportRequestSimplify = rawreq as any as SupportRequestSimplify;
    const fexpr: FuncExpr = req.fcall;
    let leftop: Expr = null;
    let rightop: Expr = null;
    leftop = list_nth_cell(fexpr.args, 0).ptr_value;
    rightop = list_nth_cell(fexpr.args, 1).ptr_value;
    ret = find_simplified_clause(req.root, leftop, rightop);
  }
  return ret ?? 0;
}

// STATIC FUNCTIONS

/**
 * Given a string representing the flags for the range type, return the flags
 * represented as a char.
 */
export function range_parse_flags(flags_str: Ptr): number {
  let flags: number = 0;
  if (flags_str.$m.i8[flags_str.$o] === 0 /* \x0 */ || flags_str.$m.i8[flags_str.$o + 1] === 0 /* \x0 */ || flags_str.$m.i8[flags_str.$o + 2] !== 0 /* \x0 */) {
    throw ereport(21, $c, 2511, 'range_parse_flags')(errcode(16801924), errmsg("invalid range bound flags"), errhint("Valid values are \"[]\", \"[)\", \"(]\", and \"()\"."));
  }
  switch (flags_str.$m.i8[flags_str.$o]) {
    case 91 /* '[' */:
      flags |= RANGE_LB_INC;
      break;
    case 40 /* '(' */:
      break;
    default:
      throw ereport(21, $c, 2524, 'range_parse_flags')(errcode(16801924), errmsg("invalid range bound flags"), errhint("Valid values are \"[]\", \"[)\", \"(]\", and \"()\"."));
  }
  switch (flags_str.$m.i8[flags_str.$o + 1]) {
    case 93 /* ']' */:
      flags |= RANGE_UB_INC;
      break;
    case 41 /* ')' */:
      break;
    default:
      throw ereport(21, $c, 2538, 'range_parse_flags')(errcode(16801924), errmsg("invalid range bound flags"), errhint("Valid values are \"[]\", \"[)\", \"(]\", and \"()\"."));
  }
  return flags;
}

/**
 * Parse range input.
 *
 * Input parameters:
 * string: input string to be parsed
 * Output parameters:
 * *flags: receives flags bitmask
 * *lbound_str: receives palloc'd lower bound string, or NULL if none
 * *ubound_str: receives palloc'd upper bound string, or NULL if none
 *
 * This is modeled somewhat after record_in in rowtypes.c.
 * The input syntax is:
 * <range>   := EMPTY
 *        | <lb-inc> <string>, <string> <ub-inc>
 * <lb-inc>  := '[' | '('
 * <ub-inc>  := ']' | ')'
 *
 * Whitespace before or after <range> is ignored.  Whitespace within a <string>
 * is taken literally and becomes part of the input string for that bound.
 *
 * A <string> of length zero is taken as "infinite" (i.e. no bound), unless it
 * is surrounded by double-quotes, in which case it is the literal empty
 * string.
 *
 * Within a <string>, special characters (such as comma, parenthesis, or
 * brackets) can be enclosed in double-quotes or escaped with backslash. Within
 * double-quotes, a double-quote can be escaped with double-quote or backslash.
 *
 * Returns true on success, false on failure (but failures will return only if
 * escontext is an ErrorSaveContext).
 */
export function range_parse(string: Ptr, flags: Ptr, lbound_str: Arr<Ptr>, ubound_str: Arr<Ptr>, escontext: Node): boolean {
  let $tmp: Ptr;
  let ptr$: Mem = memOf(string), ptr = offOf(string);
  const infinite = [false];
  flags.$m.i8[flags.$o] = 0;
  // consume whitespace
  while (ptr$.i8[ptr] !== 0 /* \x0 */ && (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) !== 0) {
    ptr++;
  }
  // check for empty range
  if (pg_strncasecmp(ptrTo(ptr$, ptr), $("empty"), strlen($("empty"))) === 0) {
    flags.$m.i8[flags.$o] = RANGE_EMPTY;
    lbound_str[0] = null;
    ubound_str[0] = null;
    ptr += strlen($("empty"));
    // the rest should be whitespace
    while (ptr$.i8[ptr] !== 0 /* \x0 */ && (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) !== 0) {
      ptr++;
    }
    // should have consumed everything
    if (ptr$.i8[ptr] !== 0 /* \x0 */) {
      errsave(escontext, $c, 2607, 'range_parse')?.(errcode(33685634), errmsg("malformed range literal: \"%s\"", string), errdetail("Junk after \"empty\" key word."));
      return false;
    }
    return true;
  }
  if (ptr$.i8[ptr] === 91 /* '[' */) {
    flags.$m.i8[flags.$o] |= RANGE_LB_INC;
    ptr++;
  } else if (ptr$.i8[ptr] === 40 /* '(' */) {
    ptr++;
  } else {
    errsave(escontext, $c, 2624, 'range_parse')?.(errcode(33685634), errmsg("malformed range literal: \"%s\"", string), errdetail("Missing left parenthesis or bracket."));
    return false;
  }
  ptr$ = memOf($tmp = range_parse_bound(string, ptrTo(ptr$, ptr), lbound_str, infinite, escontext)), ptr = offOf($tmp);
  if (ptr$ === null) {
    return false;
  }
  if (infinite[0]) {
    flags.$m.i8[flags.$o] |= RANGE_LB_INF;
  }
  if (ptr$.i8[ptr] === 44 /* ',' */) {
    ptr++;
  } else {
    errsave(escontext, $c, 2639, 'range_parse')?.(errcode(33685634), errmsg("malformed range literal: \"%s\"", string), errdetail("Missing comma after lower bound."));
    return false;
  }
  ptr$ = memOf($tmp = range_parse_bound(string, ptrTo(ptr$, ptr), ubound_str, infinite, escontext)), ptr = offOf($tmp);
  if (ptr$ === null) {
    return false;
  }
  if (infinite[0]) {
    flags.$m.i8[flags.$o] |= RANGE_UB_INF;
  }
  if (ptr$.i8[ptr] === 93 /* ']' */) {
    flags.$m.i8[flags.$o] |= RANGE_UB_INC;
    ptr++;
  } else if (ptr$.i8[ptr] === 41 /* ')' */) {
    ptr++;
  } else {
    // must be a comma
    errsave(escontext, $c, 2659, 'range_parse')?.(errcode(33685634), errmsg("malformed range literal: \"%s\"", string), errdetail("Too many commas."));
    return false;
  }
  // consume whitespace
  while (ptr$.i8[ptr] !== 0 /* \x0 */ && (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) !== 0) {
    ptr++;
  }
  if (ptr$.i8[ptr] !== 0 /* \x0 */) {
    errsave(escontext, $c, 2670, 'range_parse')?.(errcode(33685634), errmsg("malformed range literal: \"%s\"", string), errdetail("Junk after right parenthesis or bracket."));
    return false;
  }
  return true;
}

/**
 * Helper for range_parse: parse and de-quote one bound string.
 *
 * We scan until finding comma, right parenthesis, or right bracket.
 *
 * Input parameters:
 * string: entire input string (used only for error reports)
 * ptr: where to start parsing bound
 * Output parameters:
 * *bound_str: receives palloc'd bound string, or NULL if none
 * *infinite: set true if no bound, else false
 *
 * The return value is the scan ptr, advanced past the bound string.
 * However, if escontext is an ErrorSaveContext, we return NULL on failure.
 */
export function range_parse_bound(string: Ptr, ptr_in: Ptr, bound_str: Arr<Ptr>, infinite: Arr<boolean>, escontext: Node): Ptr {
  let ptr$ = memOf(ptr_in), ptr = offOf(ptr_in);
  // Check for null: completely empty input means null
  if (ptr$.i8[ptr] === 44 /* ',' */ || ptr$.i8[ptr] === 41 /* ')' */ || ptr$.i8[ptr] === 93 /* ']' */) {
    bound_str[0] = null;
    infinite[0] = true;
  } else {
    // Extract string for this bound
    let inquote: boolean = false;
    const buf = new StringInfoData();
    initStringInfo(buf);
    while (inquote || !(ptr$.i8[ptr] === 44 /* ',' */ || ptr$.i8[ptr] === 41 /* ')' */ || ptr$.i8[ptr] === 93 /* ']' */)) {
      const ch: number = ptr$.i8[ptr++];
      if (ch === 0 /* \x0 */) {
        errsave(escontext, $c, 2717, 'range_parse_bound')?.(errcode(33685634), errmsg("malformed range literal: \"%s\"", string), errdetail("Unexpected end of input."));
        return null;
      }
      if (ch === 92 /* '\' */) {
        if (ptr$.i8[ptr] === 0 /* \x0 */) {
          errsave(escontext, $c, 2725, 'range_parse_bound')?.(errcode(33685634), errmsg("malformed range literal: \"%s\"", string), errdetail("Unexpected end of input."));
          return null;
        }
        appendStringInfoChar(buf, ptr$.i8[ptr++]);
      } else if (ch === 34 /* '"' */) {
        if (!inquote) {
          inquote = true;
        } else if (ptr$.i8[ptr] === 34 /* '"' */) {
          // doubled quote within quote sequence
          appendStringInfoChar(buf, ptr$.i8[ptr++]);
        } else {
          inquote = false;
        }
      } else {
        appendStringInfoChar(buf, ch);
      }
    }
    bound_str[0] = buf.data;
    infinite[0] = false;
  }
  return ptrTo(ptr$, ptr);
}

/**
 * Convert a deserialized range value to text form
 *
 * Inputs are the flags byte, and the two bound values already converted to
 * text (but not yet quoted).  If no bound value, pass NULL.
 *
 * Result is a palloc'd string
 */
export function range_deparse(flags: number, lbound_str: Ptr, ubound_str: Ptr): Ptr {
  if (flags & RANGE_EMPTY) {
    return pstrdup($("empty"));
  }
  const buf = new StringInfoData();
  initStringInfo(buf);
  appendStringInfoChar(buf, toInt8(flags & RANGE_LB_INC ? 91 /* '[' */ : 40 /* '(' */));
  if ((flags & 41) === 0) {
    appendStringInfoString(buf, range_bound_escape(lbound_str));
  }
  appendStringInfoChar(buf, 44 /* ',' */);
  if ((flags & 81) === 0) {
    appendStringInfoString(buf, range_bound_escape(ubound_str));
  }
  appendStringInfoChar(buf, toInt8(flags & RANGE_UB_INC ? 93 /* ']' */ : 41 /* ')' */));
  return buf.data;
}

/**
 * Helper for range_deparse: quote a bound value as needed
 *
 * Result is a palloc'd string
 */
export function range_bound_escape(value: Ptr): Ptr {
  let nq: boolean = false;
  let ptr$: Mem = null, ptr = 0;
  const buf = new StringInfoData();
  initStringInfo(buf);
  // Detect whether we need double quotes for this value
  nq = value.$m.i8[value.$o] === 0 /* \x0 */; // force quotes for empty string
  for (ptr$ = memOf(value), ptr = offOf(value); ptr$.i8[ptr]; ptrTo(ptr$, ptr++)) {
    const ch: number = ptr$.i8[ptr];
    if (ch === 34 /* '"' */ || ch === 92 /* '\' */ || ch === 40 /* '(' */ || ch === 41 /* ')' */ || ch === 91 /* '[' */ || ch === 93 /* ']' */ || ch === 44 /* ',' */ || (__ctype_b_loc()[0][ch & 0xff] & _ISspace) !== 0) {
      nq = true;
      break;
    }
  }
  // And emit the string
  if (nq) {
    appendStringInfoChar(buf, 34 /* '"' */);
  }
  for (ptr$ = memOf(value), ptr = offOf(value); ptr$.i8[ptr]; ptrTo(ptr$, ptr++)) {
    const ch: number = ptr$.i8[ptr];
    if (ch === 34 /* '"' */ || ch === 92 /* '\' */) {
      appendStringInfoChar(buf, ch);
    }
    appendStringInfoChar(buf, ch);
  }
  if (nq) {
    appendStringInfoChar(buf, 34 /* '"' */);
  }
  return buf.data;
}

/**
 * Test whether range r1 contains range r2.
 *
 * Caller has already checked that they are the same range type, and looked up
 * the necessary typcache entry.
 */
export function range_contains_internal(typcache: TypeCacheEntry, r1: RangeType, r2: RangeType): boolean {
  const empty1 = [false];
  const empty2 = [false];
  // Different types should be prevented by ANYRANGE matching rules
  if (r1.rangetypid !== r2.rangetypid) {
    throw elog(21, $c, 2854, 'range_contains_internal')("range types do not match");
  }
  const upper1 = new RangeBound();
  const lower1 = new RangeBound();
  range_deserialize(typcache, r1, lower1, upper1, empty1);
  const upper2 = new RangeBound();
  const lower2 = new RangeBound();
  range_deserialize(typcache, r2, lower2, upper2, empty2);
  // If either range is empty, the answer is easy
  if (empty2[0]) {
    return true;
  } else if (empty1[0]) {
    return false;
  }
  // Else we must have lower1 <= lower2 and upper1 >= upper2
  if (range_cmp_bounds(typcache, lower1, lower2) > 0) {
    return false;
  }
  if (range_cmp_bounds(typcache, upper1, upper2) < 0) {
    return false;
  }
  return true;
}

export function range_contained_by_internal(typcache: TypeCacheEntry, r1: RangeType, r2: RangeType): boolean {
  return range_contains_internal(typcache, r2, r1);
}

/** Test whether range r contains a specific element value. */
export function range_contains_elem_internal(typcache: TypeCacheEntry, r: RangeType, val: Datum): boolean {
  const empty = [false];
  let cmp: number = 0;
  const upper = new RangeBound();
  const lower = new RangeBound();
  range_deserialize(typcache, r, lower, upper, empty);
  if (empty[0]) {
    return false;
  }
  if (!lower.infinite) {
    cmp = DatumGetInt32(FunctionCall2Coll(typcache.rng_cmp_proc_finfo, typcache.rng_collation, lower.val, val));
    if (cmp > 0) {
      return false;
    }
    if (cmp === 0 && !lower.inclusive) {
      return false;
    }
  }
  if (!upper.infinite) {
    cmp = DatumGetInt32(FunctionCall2Coll(typcache.rng_cmp_proc_finfo, typcache.rng_collation, upper.val, val));
    if (cmp < 0) {
      return false;
    }
    if (cmp === 0 && !upper.inclusive) {
      return false;
    }
  }
  return true;
}

// datum_compute_size() and datum_write() are used to insert the bound
// values into a range object.  They are modeled after heaptuple.c's
// heap_compute_data_size() and heap_fill_tuple(), but we need not handle
// null values here.  TYPE_IS_PACKABLE must test the same conditions as
// heaptuple.c's ATT_IS_PACKABLE macro.  See the comments there for more
// details.

// Does datatype allow packing into the 1-byte-header varlena format?

/**
 * Increment data_length by the space needed by the datum, including any
 * preceding alignment padding.
 */
export function datum_compute_size(data_length: number, val: Datum, typbyval: boolean, typalign: number, typlen: number, typstorage: number): number {
  if (typlen === -1 && typstorage !== 112 /* 'p' */ && VARATT_CAN_MAKE_SHORT(DatumGetPointer(val))) {
    // we're anticipating converting to a short varlena header, so adjust
    // length and don't count any alignment
    data_length += VARATT_CONVERTED_SHORT_SIZE(DatumGetPointer(val));
  } else {
    data_length = typlen === -1 && VARATT_IS_SHORT(DatumGetPointer(val)) ? data_length : alignDown(data_length + (typalign_to_alignby(typalign) - 1), typalign_to_alignby(typalign));
    data_length = typlen > 0 ? data_length + typlen : typlen === -1 ? data_length + VARSIZE_ANY(DatumGetPointer(val)) : data_length + (strlen(DatumGetPointer(val)) + 1);
  }
  return data_length;
}

/**
 * Write the given datum beginning at ptr (after advancing to correct
 * alignment, if needed).  Return the pointer incremented by space used.
 */
export function datum_write(ptr_in: Ptr, datum: Datum, typbyval: boolean, typalign: number, typlen: number, typstorage: number): Ptr {
  let $tmp: Ptr;
  let ptr$ = memOf(ptr_in), ptr = offOf(ptr_in);
  let data_length: number = 0;
  if (typbyval) {
    // pass-by-value
    ptr$ = memOf($tmp = alignPtr(ptrTo(ptr$, ptr), typalign_to_alignby(typalign))), ptr = offOf($tmp);
    store_att_byval(ptrTo(ptr$, ptr), datum, typlen);
    data_length = typlen;
  } else if (typlen === -1) {
    // varlena
    const val: any = DatumGetPointer(datum);
    if (VARATT_IS_EXTERNAL(val)) {
      // Throw error, because we must never put a toast pointer inside a
      // range object.  Caller should have detoasted it.
      throw elog(21, $c, 2989, 'datum_write')("cannot store a toast pointer inside a range");
      data_length = 0; // keep compiler quiet
    } else if (VARATT_IS_SHORT(val)) {
      // no alignment for short varlenas
      data_length = VARSIZE_SHORT(val);
      copyAs(ptrTo(ptr$, ptr), "mem", val, "any", data_length);
    } else if (typlen === -1 && typstorage !== 112 /* 'p' */ && VARATT_CAN_MAKE_SHORT(val)) {
      // convert to short varlena -- no alignment
      data_length = VARATT_CONVERTED_SHORT_SIZE(val);
      SET_VARSIZE_SHORT(ptrTo(ptr$, ptr), data_length);
      memcpy(ptrTo(ptr$, ptr + 1), VARDATA(val), data_length - 1);
    } else {
      // full 4-byte header varlena
      ptr$ = memOf($tmp = alignPtr(ptrTo(ptr$, ptr), typalign_to_alignby(typalign))), ptr = offOf($tmp);
      data_length = VARSIZE(val);
      copyAs(ptrTo(ptr$, ptr), "mem", val, "any", data_length);
    }
  } else if (typlen === -2) {
    // cstring ... never needs alignment
    data_length = strlen(DatumGetCString(datum)) + 1;
    copyAs(ptrTo(ptr$, ptr), "mem", DatumGetPointer(datum), "any", data_length);
  } else {
    // fixed-length pass-by-reference
    ptr$ = memOf($tmp = alignPtr(ptrTo(ptr$, ptr), typalign_to_alignby(typalign))), ptr = offOf($tmp);
    data_length = typlen;
    copyAs(ptrTo(ptr$, ptr), "mem", DatumGetPointer(datum), "any", data_length);
  }
  ptr += data_length;
  return ptrTo(ptr$, ptr);
}

/**
 * Common code for the elem_contained_by_range and range_contains_elem
 * support functions.  The caller has extracted the function argument
 * expressions, and swapped them if necessary to pass the range first.
 *
 * Returns a simplified replacement expression, or NULL if we can't simplify.
 */
export function find_simplified_clause(root: PlannerInfo, rangeExpr: Expr, elemExpr: Expr): Node {
  let range: RangeType = null;
  let rangetypcache: TypeCacheEntry = null;
  const empty = [false];
  // can't do anything unless the range is a non-null constant
  if ((rangeExpr as any as Node).type !== T_Const || (rangeExpr as any as Const).constisnull) {
    return null;
  }
  range = DatumGetRangeTypeP((rangeExpr as any as Const).constvalue);
  rangetypcache = lookup_type_cache(range.rangetypid, TYPECACHE_RANGE_INFO);
  if (rangetypcache.rngelemtype === null) {
    throw elog(21, $c, 3059, 'find_simplified_clause')("type %u is not a range type", range.rangetypid);
  }
  const upper = new RangeBound();
  const lower = new RangeBound();
  range_deserialize(rangetypcache, range, lower, upper, empty);
  if (empty[0]) {
    // if the range is empty, then there can be no matches
    return makeBoolConst(false, false);
  } else if (lower.infinite && upper.infinite) {
    // the range has infinite bounds, so it matches everything
    return makeBoolConst(true, false);
  } else {
    // at least one bound is available, we have something to work with
    const elemTypcache: TypeCacheEntry = rangetypcache.rngelemtype;
    const opfamily: Oid = rangetypcache.rng_opfamily;
    const rng_collation: Oid = rangetypcache.rng_collation;
    let lowerExpr: Expr = null;
    let upperExpr: Expr = null;
    if (!lower.infinite && !upper.infinite) {
      // When both bounds are present, we have a problem: the
      // "simplified" clause would need to evaluate the elemExpr twice.
      // That's definitely not okay if the elemExpr is volatile, and
      // it's also unattractive if the elemExpr is expensive.
      if (contain_volatile_functions(elemExpr as any as Node)) {
        return null;
      }
      // We define "expensive" as "contains any subplan or more than 10
      // operators".  Note that the subplan search has to be done
      // explicitly, since cost_qual_eval() will barf on unplanned
      // subselects.
      if (contain_subplans(elemExpr as any as Node)) {
        return null;
      }
      const eval_cost = new QualCost();
      cost_qual_eval_node(eval_cost, elemExpr as any as Node, root);
      if (eval_cost.startup + eval_cost.per_tuple > 10 * cpu_operator_cost) {
        return null;
      }
    }
    // Okay, try to build boundary comparison expressions
    if (!lower.infinite) {
      lowerExpr = build_bound_expr(elemExpr, lower.val, true, lower.inclusive, elemTypcache, opfamily, rng_collation);
      if (lowerExpr === null) {
        return null;
      }
    }
    if (!upper.infinite) {
      // Copy the elemExpr if we need two copies
      if (!lower.infinite) {
        elemExpr = copyObjectImpl(elemExpr);
      }
      upperExpr = build_bound_expr(elemExpr, upper.val, false, upper.inclusive, elemTypcache, opfamily, rng_collation);
      if (upperExpr === null) {
        return null;
      }
    }
    if (lowerExpr !== null && upperExpr !== null) {
      return make_andclause(list_make2_impl(T_List, list_make_ptr_cell(lowerExpr), list_make_ptr_cell(upperExpr))) as any as Node;
    } else if (lowerExpr !== null) {
      return lowerExpr as any as Node;
    } else if (upperExpr !== null) {
      return upperExpr as any as Node;
    } else {
      return null;
    }
  }
}

/**
 * Helper function for find_simplified_clause().
 *
 * Build the expression (elemExpr Operator val), where the operator is
 * the appropriate member of the given opfamily depending on
 * isLowerBound and isInclusive.  typeCache is the typcache entry for
 * the "val" value (presently, this will be the same type as elemExpr).
 * rng_collation is the collation to use in the comparison.
 *
 * Return NULL on failure (if, for some reason, we can't find the operator).
 */
export function build_bound_expr(elemExpr: Expr, val: Datum, isLowerBound: boolean, isInclusive: boolean, typeCache: TypeCacheEntry, opfamily: Oid, rng_collation: Oid): Expr {
  const elemType: Oid = typeCache.type_id;
  const elemTypeLen: number = typeCache.typlen;
  const elemByValue: boolean = typeCache.typbyval;
  const elemCollation: Oid = typeCache.typcollation;
  let strategy: number = 0;
  let oproid: Oid = 0;
  let constExpr: Expr = null;
  // Identify the comparison operator to use
  if (isLowerBound) {
    strategy = toInt16(isInclusive ? BTGreaterEqualStrategyNumber : BTGreaterStrategyNumber);
  } else {
    strategy = toInt16(isInclusive ? BTLessEqualStrategyNumber : BTLessStrategyNumber);
  }
  // We could use exprType(elemExpr) here, if it ever becomes possible that
  // elemExpr is not the exact same type as the range elements.
  oproid = get_opfamily_member(opfamily, elemType, elemType, strategy);
  // We don't really expect failure here, but just in case ...
  if (oproid === 0) {
    return null;
  }
  // OK, convert "val" to a full-fledged Const node, and make the OpExpr
  constExpr = makeConst(elemType, -1, elemCollation, elemTypeLen, val, false, elemByValue);
  return make_opclause(oproid, BOOLOID, false, elemExpr, constExpr, InvalidOid, rng_collation);
}

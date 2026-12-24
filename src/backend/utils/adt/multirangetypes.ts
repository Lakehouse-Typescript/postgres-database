// multirangetypes.c
//   I/O functions, operators, and support functions for multirange types.
//
// The stored (serialized) format of a multirange value is:
//
// 12 bytes: MultirangeType struct including varlena header, multirange
//       type's OID and the number of ranges in the multirange.
// 4 * (rangesCount - 1) bytes: 32-bit items pointing to the each range
//                in the multirange starting from
//                the second one.
// 1 * rangesCount bytes : 8-bit flags for each range in the multirange
// The rest of the multirange are range bound values pointed by multirange
// items.
//
// Majority of items contain lengths of corresponding range bound values.
// Thanks to that items are typically low numbers.  This makes multiranges
// compression-friendly.  Every MULTIRANGE_ITEM_OFFSET_STRIDE item contains
// an offset of the corresponding range bound values.  That allows fast lookups
// for a particular range index.  Offsets are counted starting from the end of
// flags aligned to the bound type.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/multirangetypes.c
import { AggCheckCallContext } from '../../executor/nodeAgg.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgbytes, pq_getmsgend, pq_getmsgint, pq_sendbytes } from '../../libpq/pqformat.ts';
import { accumArrayResult, deconstruct_array, initArrayResult } from './arrayfuncs.ts';
import { format_type_be } from './format_type.ts';
import { bounds_adjacent, make_empty_range, make_range, range_adjacent_internal, range_before_internal, range_cmp_bounds, range_compare, range_deserialize, range_get_flags, range_intersect_internal, range_minus_internal, range_overlaps_internal, range_overleft_internal, range_split_internal, range_union_internal } from './rangetypes.ts';
import { get_type_io_data, type_is_multirange, type_is_range } from '../cache/lsyscache.ts';
import { lookup_type_cache } from '../cache/typcache.ts';
import { errcode, errdetail, errmsg } from '../error/elog.ts';
import { FunctionCall1Coll, FunctionCall2Coll, InputFunctionCallSafe, OutputFunctionCall, ReceiveFunctionCall, SendFunctionCall, fmgr_info_cxt, get_fn_expr_argtype, get_fn_expr_rettype, pg_detoast_datum } from '../fmgr/fmgr.ts';
import { end_MultiFuncCall, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { pnstrdup } from '../mmgr/mcxt.ts';
import { appendBinaryStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo, resetStringInfo } from '../../../common/stringinfo.ts';
import { typalign_to_alignby } from '../../../include/access/tupmacs.inline.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { hash_uint32_extended } from '../../../include/common/hashfn.inline.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendint32 } from '../../../include/libpq/pqformat.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { pg_rotate_left32 } from '../../../include/port/pg_bitutils.inline.ts';
import { _ISspace } from '../../../include/system.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { IOFunc_input, IOFunc_output, IOFunc_receive, IOFunc_send } from '../../../include/utils/lsyscache.ts';
import { MultirangeType } from '../../../include/utils/multirangetypes.ts';
import { DatumGetMultirangeTypeP, MultirangeTypePGetDatum } from '../../../include/utils/multirangetypes.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { RANGE_LB_INC, RANGE_LB_INF, RANGE_UB_INC, RANGE_UB_INF, RangeBound, RangeType } from '../../../include/utils/rangetypes.ts';
import { DatumGetRangeTypeP, RangeTypePGetDatum } from '../../../include/utils/rangetypes.inline.ts';
import { TYPECACHE_HASH_EXTENDED_PROC_FINFO, TYPECACHE_HASH_PROC_FINFO, TYPECACHE_MULTIRANGE_INFO } from '../../../include/utils/typcache.ts';
import { pg_strncasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, addrOf, alignDown, alignPtr, allocArray, arrAt, byteBox, cloneAs, copyAs, elemAt, fieldBox, firstOf, memOf, memcpy, newArray, offOf, ptrTo, reallocArr, samePtr, subArr } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetCString, DatumGetInt32, DatumGetInt64, DatumGetObjectId, DatumGetPointer, DatumGetUInt32, DatumGetUInt64, Int32GetDatum, SET_VARSIZE, UInt32GetDatum, UInt64GetDatum, VARDATA, VARSIZE, VARSIZE_ANY, fetch_att } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc, strlen } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { qsort_arg } from '../../../runtime/sort.ts';
import { hash_bytes_uint32 } from '../../../runtime/sums.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ArrayBuildState } from '../../../include/utils/array.ts';
import type { IOFuncSelector } from '../../../include/utils/lsyscache.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';

export const MULTIRANGE_ITEM_OFFSET_STRIDE = 4;
export const MULTIRANGE_ITEM_OFF_BIT = 2147483648;
export const MULTIRANGE_BEFORE_RANGE: number = 0;
export const MULTIRANGE_IN_RANGE: number = 1;
export const MULTIRANGE_IN_RANGE_ESCAPED: number = 2;
export const MULTIRANGE_IN_RANGE_QUOTED: number = 3;
export const MULTIRANGE_IN_RANGE_QUOTED_ESCAPED: number = 4;
export const MULTIRANGE_AFTER_RANGE: number = 5;
export const MULTIRANGE_FINISHED: number = 6;

export type MultirangeParseState = number;

export type multirange_bsearch_comparison = (a0: TypeCacheEntry, a1: RangeBound, a2: RangeBound, a3: any, a4: Arr<boolean>) => number;

/** fn_extra cache entry for one of the range I/O functions */
export class MultirangeIOData extends Struct {
  /** multirange type's typcache entry */
  typcache: TypeCacheEntry = null;
  /** range type's I/O proc */
  typioproc: FmgrInfo = new FmgrInfo();
  /** range type's I/O parameter */
  typioparam$v: Oid = 0;
  typioparam$p: Arr<Oid> = null;
  get typioparam(): Oid { const p = this.typioparam$p; return p === null ? this.typioparam$v : p[0]; }
  set typioparam(v: Oid) { const p = this.typioparam$p; if (p === null) this.typioparam$v = v; else p[0] = v; }
  get typioparam$(): Arr<Oid> { return (this.typioparam$p ??= fieldBox(this.typioparam$v, "u32")); }
  $copy(s: any): void { this.typcache = s.typcache; this.typioproc.$set(s.typioproc); this.typioparam = s.typioparam; }
  $clear(): void { this.typcache = null; this.typioproc.$zero(); this.typioparam = 0; }
  static at(p: MultirangeIOData, i: number): MultirangeIOData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["typcache", 0, "ptr", 0], ["typioproc", 8, "obj", 0, () => FmgrInfo], ["typioparam", 56, "u32", 0]];
}

export class multirange_unnest_fctx extends Struct {
  mr: MultirangeType = null;
  typcache: TypeCacheEntry = null;
  index: number = 0;
  $copy(s: any): void { this.mr = s.mr; this.typcache = s.typcache; this.index = s.index; }
  $clear(): void { this.mr = null; this.typcache = null; this.index = 0; }
  static at(p: multirange_unnest_fctx, i: number): multirange_unnest_fctx { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["mr", 0, "ptr", 0], ["typcache", 8, "ptr", 0], ["index", 16, "i32", 0]];
}

/** For error reports. */
const $c = 'multirangetypes.c';

// fn_extra cache entry for one of the range I/O functions

// multirange type's typcache entry

// range type's I/O proc

// range type's I/O parameter

// Macros for accessing past MultirangeType parts of multirange: items, flags
// and boundaries.

// I/O FUNCTIONS

/**
 * Converts string to multirange.
 *
 * We expect curly brackets to bound the list, with zero or more ranges
 * separated by commas.  We accept whitespace anywhere: before/after our
 * brackets and around the commas.  Ranges can be the empty literal or some
 * stuff inside parens/brackets.  Mostly we delegate parsing the individual
 * range contents to range_in, but we have to detect quoting and
 * backslash-escaping which can happen for range bounds.  Backslashes can
 * escape something inside or outside a quoted string, and a quoted string
 * can escape quote marks with either backslashes or double double-quotes.
 */
export function multirange_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const input_str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const mltrngtypoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const typmod: Oid = DatumGetInt32(fcinfo.args[2].value) >>> 0;
  const escontext: Node = fcinfo.context;
  let rangetyp: TypeCacheEntry = null;
  let ranges_seen: number = 0;
  let range_count: number = 0;
  let range_capacity: number = 8;
  let range: RangeType = null;
  let ranges: Arr<RangeType> = newArray(range_capacity, null);
  let cache: MultirangeIOData = null;
  let ret: MultirangeType = null;
  let parse_state: number = 0;
  let ptr$: Mem = memOf(input_str), ptr = offOf(input_str);
  let range_str_begin: Ptr = null;
  let range_str_len: number = 0;
  let range_str: Ptr = null;
  const range_datum: Datum[] = [0];
  cache = get_multirange_io_data(fcinfo, mltrngtypoid, IOFunc_input);
  rangetyp = cache.typcache.rngtype;
  // consume whitespace
  while (ptr$.i8[ptr] !== 0 /* \x0 */ && (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) !== 0) {
    ptr++;
  }
  if (ptr$.i8[ptr] === 123 /* '{' */) {
    ptr++;
  } else {
    errsave(escontext, $c, 148, 'multirange_in')?.(errcode(33685634), errmsg("malformed multirange literal: \"%s\"", input_str), errdetail("Missing left brace."));
    return 0;
  }
  // consume ranges
  parse_state = MULTIRANGE_BEFORE_RANGE;
  for (; parse_state !== MULTIRANGE_FINISHED; ptrTo(ptr$, ptr++)) {
    const ch: number = ptr$.i8[ptr];
    if (ch === 0 /* \x0 */) {
      errsave(escontext, $c, 161, 'multirange_in')?.(errcode(33685634), errmsg("malformed multirange literal: \"%s\"", input_str), errdetail("Unexpected end of input."));
      return 0;
    }
    // skip whitespace
    if (__ctype_b_loc()[0][ch & 0xff] & _ISspace) {
      continue;
    }
    switch (parse_state) {
      case MULTIRANGE_BEFORE_RANGE:
        if (ch === 91 /* '[' */ || ch === 40 /* '(' */) {
          range_str_begin = ptrTo(ptr$, ptr);
          parse_state = MULTIRANGE_IN_RANGE;
        } else if (ch === 125 /* '}' */ && ranges_seen === 0) {
          parse_state = MULTIRANGE_FINISHED;
        } else if (pg_strncasecmp(ptrTo(ptr$, ptr), $("empty"), strlen($("empty"))) === 0) {
          ranges_seen++;
          // nothing to do with an empty range
          ptr += strlen($("empty")) - 1;
          parse_state = MULTIRANGE_AFTER_RANGE;
        } else {
          errsave(escontext, $c, 190, 'multirange_in')?.(errcode(33685634), errmsg("malformed multirange literal: \"%s\"", input_str), errdetail("Expected range start."));
          return 0;
        }
        break;
      case MULTIRANGE_IN_RANGE:
        if (ch === 93 /* ']' */ || ch === 41 /* ')' */) {
          range_str_len = ptr - range_str_begin.$o + 1 | 0;
          range_str = pnstrdup(range_str_begin, range_str_len);
          if (range_capacity === range_count) {
            range_capacity = range_capacity * 2;
            ranges = reallocArr(ranges, "ptr", range_capacity * 8);
          }
          ranges_seen++;
          if (!InputFunctionCallSafe(cache.typioproc, range_str, cache.typioparam, typmod | 0, escontext, range_datum)) {
            fcinfo.isnull = true;
            return 0;
          }
          range = DatumGetRangeTypeP(range_datum[0]);
          if (!((range_get_flags(range) & 0x1) !== 0)) {
            ranges[range_count++] = range;
          }
          parse_state = MULTIRANGE_AFTER_RANGE;
        } else {
          if (ch === 34 /* '"' */) {
            parse_state = MULTIRANGE_IN_RANGE_QUOTED;
          } else if (ch === 92 /* '\' */) {
            parse_state = MULTIRANGE_IN_RANGE_ESCAPED;
          }
          // We will include this character into range_str once we
          // find the end of the range value.
        }
        break;
      case MULTIRANGE_IN_RANGE_ESCAPED:
        // We will include this character into range_str once we find
        // the end of the range value.
        parse_state = MULTIRANGE_IN_RANGE;
        break;
      case MULTIRANGE_IN_RANGE_QUOTED:
        if (ch === 34 /* '"' */) {
          if (ptr$.i8[ptr + 1] === 34 /* '"' */) {
            // two quote marks means an escaped quote mark
            ptr++;
          } else {
            parse_state = MULTIRANGE_IN_RANGE;
          }
        } else if (ch === 92 /* '\' */) {
          parse_state = MULTIRANGE_IN_RANGE_QUOTED_ESCAPED;
        }
        // We will include this character into range_str once we find
        // the end of the range value.
        break;
      case MULTIRANGE_AFTER_RANGE:
        if (ch === 44 /* ',' */) {
          parse_state = MULTIRANGE_BEFORE_RANGE;
        } else if (ch === 125 /* '}' */) {
          parse_state = MULTIRANGE_FINISHED;
        } else {
          errsave(escontext, $c, 264, 'multirange_in')?.(errcode(33685634), errmsg("malformed multirange literal: \"%s\"", input_str), errdetail("Expected comma or end of multirange."));
          return 0;
        }
        break;
      case MULTIRANGE_IN_RANGE_QUOTED_ESCAPED:
        // We will include this character into range_str once we find
        // the end of the range value.
        parse_state = MULTIRANGE_IN_RANGE_QUOTED;
        break;
      default:
        throw elog(21, $c, 279, 'multirange_in')("unknown parse state: %d", parse_state);
    }
  }
  // consume whitespace
  while (ptr$.i8[ptr] !== 0 /* \x0 */ && (__ctype_b_loc()[0][ptr$.i8[ptr] & 0xff] & _ISspace) !== 0) {
    ptr++;
  }
  if (ptr$.i8[ptr] !== 0 /* \x0 */) {
    errsave(escontext, $c, 288, 'multirange_in')?.(errcode(33685634), errmsg("malformed multirange literal: \"%s\"", input_str), errdetail("Junk after closing right brace."));
    return 0;
  }
  ret = make_multirange(mltrngtypoid, rangetyp, range_count, ranges);
  return MultirangeTypePGetDatum(ret);
}

export function multirange_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const multirange: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const mltrngtypoid: Oid = multirange.multirangetypid;
  let cache: MultirangeIOData = null;
  let range: RangeType = null;
  let rangeStr: Ptr = null;
  const range_count = [0];
  let i: number = 0;
  const ranges = [null] as Arr<Arr<RangeType>>;
  cache = get_multirange_io_data(fcinfo, mltrngtypoid, IOFunc_output);
  const buf = new StringInfoData();
  initStringInfo(buf);
  appendStringInfoChar(buf, 123 /* '{' */);
  multirange_deserialize(cache.typcache.rngtype, multirange, range_count, ranges);
  for (i = 0; i < range_count[0]; i++) {
    if (i > 0) {
      appendStringInfoChar(buf, 44 /* ',' */);
    }
    range = ranges[0][i];
    rangeStr = OutputFunctionCall(cache.typioproc, RangeTypePGetDatum(range));
    appendStringInfoString(buf, rangeStr);
  }
  appendStringInfoChar(buf, 125 /* '}' */);
  return CStringGetDatum(buf.data);
}

/**
 * Binary representation: First an int32-sized count of ranges, followed by
 * ranges in their native binary representation.
 */
export function multirange_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  const mltrngtypoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const typmod: number = DatumGetInt32(fcinfo.args[2].value);
  let cache: MultirangeIOData = null;
  let range_count: number = 0;
  let ranges: Arr<RangeType> = null;
  let ret: MultirangeType = null;
  cache = get_multirange_io_data(fcinfo, mltrngtypoid, IOFunc_receive);
  range_count = pq_getmsgint(buf, 4) | 0;
  // palloc_array will enforce a more-or-less-sane range_count value
  ranges = newArray(range_count, null);
  const tmpbuf = new StringInfoData();
  initStringInfo(tmpbuf);
  for (let i: number = 0; i < range_count; i++) {
    const range_len: number = pq_getmsgint(buf, 4);
    const range_data: Ptr = pq_getmsgbytes(buf, range_len | 0);
    resetStringInfo(tmpbuf);
    appendBinaryStringInfo(tmpbuf, range_data, range_len | 0);
    ranges[i] = DatumGetRangeTypeP(ReceiveFunctionCall(cache.typioproc, tmpbuf, cache.typioparam, typmod));
  }
  pfree(tmpbuf.data);
  pq_getmsgend(buf);
  ret = make_multirange(mltrngtypoid, cache.typcache.rngtype, range_count, ranges);
  return MultirangeTypePGetDatum(ret);
}

export function multirange_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const multirange: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const mltrngtypoid: Oid = multirange.multirangetypid;
  const ranges = [null] as Arr<Arr<RangeType>>;
  const range_count = [0];
  let cache: MultirangeIOData = null;
  const buf = new StringInfoData();
  initStringInfo(buf);
  cache = get_multirange_io_data(fcinfo, mltrngtypoid, IOFunc_send);
  // construct output
  pq_begintypsend(buf);
  pq_sendint32(buf, multirange.rangeCount);
  multirange_deserialize(cache.typcache.rngtype, multirange, range_count, ranges);
  for (let i: number = 0; i < range_count[0]; i++) {
    let range: Datum = 0;
    let outputbytes: Ptr = null;
    range = RangeTypePGetDatum(ranges[0][i]);
    outputbytes = SendFunctionCall(cache.typioproc, range);
    pq_sendint32(buf, VARSIZE(outputbytes) - VARHDRSZ >>> 0);
    pq_sendbytes(buf, VARDATA(outputbytes), VARSIZE(outputbytes) - VARHDRSZ | 0);
  }
  return pq_endtypsend(buf) ?? 0;
}

/**
 * get_multirange_io_data: get cached information needed for multirange type I/O
 *
 * The multirange I/O functions need a bit more cached info than other multirange
 * functions, so they store a MultirangeIOData struct in fn_extra, not just a
 * pointer to a type cache entry.
 */
export function get_multirange_io_data(fcinfo: FunctionCallInfoBaseData, mltrngtypid: Oid, func: IOFuncSelector): MultirangeIOData {
  let cache: MultirangeIOData = fcinfo.flinfo.fn_extra;
  if (cache === null || cache.typcache.type_id !== mltrngtypid) {
    const typiofunc = [0];
    const typlen = [0];
    const typbyval = [false];
    const typalign = byteBox(0);
    const typdelim = byteBox(0);
    cache = new MultirangeIOData();
    cache.typcache = lookup_type_cache(mltrngtypid, TYPECACHE_MULTIRANGE_INFO);
    if (cache.typcache.rngtype === null) {
      throw elog(21, $c, 435, 'get_multirange_io_data')("type %u is not a multirange type", mltrngtypid);
    }
    // get_type_io_data does more than we need, but is convenient
    get_type_io_data(cache.typcache.rngtype.type_id, func, typlen, typbyval, typalign, typdelim, cache.typioparam$, typiofunc);
    if (typiofunc[0] === 0) {
      // this could only happen for receive or send
      if (func === IOFunc_receive) {
        throw ereport(21, $c, 451, 'get_multirange_io_data')(errcode(52461700), errmsg("no binary input function available for type %s", format_type_be(cache.typcache.rngtype.type_id)));
      } else {
        throw ereport(21, $c, 456, 'get_multirange_io_data')(errcode(52461700), errmsg("no binary output function available for type %s", format_type_be(cache.typcache.rngtype.type_id)));
      }
    }
    fmgr_info_cxt(typiofunc[0], cache.typioproc, fcinfo.flinfo.fn_mcxt);
    fcinfo.flinfo.fn_extra = cache;
  }
  return cache;
}

/**
 * Converts a list of arbitrary ranges into a list that is sorted and merged.
 * Changes the contents of `ranges`.
 *
 * Returns the number of slots actually used, which may be less than
 * input_range_count but never more.
 *
 * We assume that no input ranges are null, but empties are okay.
 */
export function multirange_canonicalize(rangetyp: TypeCacheEntry, input_range_count: number, ranges: Arr<RangeType>): number {
  let lastRange: RangeType = null;
  let currentRange: RangeType = null;
  let i: number = 0;
  let output_range_count: number = 0;
  // Sort the ranges so we can find the ones that overlap/meet.
  if (ranges !== null) {
    qsort_arg(ranges, input_range_count, 8, range_compare, rangetyp);
  }
  // Now merge where possible:
  for (i = 0; i < input_range_count; i++) {
    currentRange = ranges[i];
    if ((range_get_flags(currentRange) & 0x1) !== 0) {
      continue;
    }
    if (lastRange === null) {
      ranges[output_range_count++] = lastRange = currentRange;
      continue;
    }
    // range_adjacent_internal gives true if *either* A meets B or B meets
    // A, which is not quite want we want, but we rely on the sorting
    // above to rule out B meets A ever happening.
    if (range_adjacent_internal(rangetyp, lastRange, currentRange)) {
      // The two ranges touch (without overlap), so merge them:
      ranges[output_range_count - 1] = lastRange = range_union_internal(rangetyp, lastRange, currentRange, false);
    } else if (range_before_internal(rangetyp, lastRange, currentRange)) {
      // There's a gap, so make a new entry:
      lastRange = ranges[output_range_count] = currentRange;
      output_range_count++;
    } else {
      // They must overlap, so merge them:
      ranges[output_range_count - 1] = lastRange = range_union_internal(rangetyp, lastRange, currentRange, true);
    }
  }
  return output_range_count;
}

// SUPPORT FUNCTIONS
//
//  These functions aren't in pg_proc, but are useful for
//  defining new generic multirange functions in C.

/**
 * multirange_get_typcache: get cached information about a multirange type
 *
 * This is for use by multirange-related functions that follow the convention
 * of using the fn_extra field as a pointer to the type cache entry for
 * the multirange type.  Functions that need to cache more information than
 * that must fend for themselves.
 */
export function multirange_get_typcache(fcinfo: FunctionCallInfoBaseData, mltrngtypid: Oid): TypeCacheEntry {
  let typcache: TypeCacheEntry = fcinfo.flinfo.fn_extra;
  if (typcache === null || typcache.type_id !== mltrngtypid) {
    typcache = lookup_type_cache(mltrngtypid, TYPECACHE_MULTIRANGE_INFO);
    if (typcache.rngtype === null) {
      throw elog(21, $c, 561, 'multirange_get_typcache')("type %u is not a multirange type", mltrngtypid);
    }
    fcinfo.flinfo.fn_extra = typcache;
  }
  return typcache;
}

/** Estimate size occupied by serialized multirange. */
export function multirange_size_estimate(rangetyp: TypeCacheEntry, range_count: number, ranges: Arr<RangeType>): number {
  const elemalign: number = rangetyp.rngelemtype.typalign;
  const elemalignby: number = typalign_to_alignby(elemalign);
  let size: number = 0;
  let i: number = 0;
  // Count space for MultirangeType struct, items and flags.
  size = alignDown(MultirangeType.$size + (range_count - 1 > 0 ? range_count - 1 : 0) * 4 + range_count * 1 + (elemalignby - 1), elemalignby);
  // Count space for range bounds
  for (i = 0; i < range_count; i++) {
    size += alignDown(VARSIZE(ranges[i]) - RangeType.$size - 1 + (elemalignby - 1), elemalignby);
    if (!(size <= 0x3fffffff)) {
      throw ereport(21, $c, 596, 'multirange_size_estimate')(errcode(261), errmsg("multirange is too big"));
    }
  }
  return size;
}

/** Write multirange data into pre-allocated space. */
export function write_multirange_data(multirange: MultirangeType, rangetyp: TypeCacheEntry, range_count: number, ranges: Arr<RangeType>): void {
  let $tmp: Ptr;
  let items: Arr<number> = null;
  let prev_offset: number = 0;
  let flags: Ptr = null;
  let i: number = 0;
  let begin: Ptr = null;
  let ptr$: Mem = null, ptr = 0;
  const elemalign: number = rangetyp.rngelemtype.typalign;
  const elemalignby: number = typalign_to_alignby(elemalign);
  items = arrAt(multirange.$add(MultirangeType.$size), "u32");
  flags = multirange.$add(MultirangeType.$size + (((multirange.rangeCount - 1) >>> 0) * 4));
  begin = (ptr$ = memOf($tmp = multirange.$add(alignDown(MultirangeType.$size + ((multirange.rangeCount - 1) >>> 0) * 4 + multirange.rangeCount * 1 + (typalign_to_alignby(elemalign) - 1), typalign_to_alignby(elemalign)))), ptr = offOf($tmp), $tmp);
  for (i = 0; i < range_count; i++) {
    let len: number = 0;
    if (i > 0) {
      // Every range, except the first one, has an item.  Every
      // MULTIRANGE_ITEM_OFFSET_STRIDE item contains an offset, others
      // contain lengths.
      items[i - 1] = ptr - begin.$o >>> 0;
      if (i % MULTIRANGE_ITEM_OFFSET_STRIDE !== 0) {
        items[i - 1] = (items[i - 1] - prev_offset) >>> 0;
      } else {
        items[i - 1] = (items[i - 1] | MULTIRANGE_ITEM_OFF_BIT) >>> 0;
      }
      prev_offset = ptr - begin.$o >>> 0;
    }
    flags.$m.u8[flags.$o + i] = ranges[i].$add(VARSIZE(ranges[i]) + -1).$i8(0) & 0xff;
    len = VARSIZE(ranges[i]) - RangeType.$size - 1 >>> 0;
    memcpy(ptrTo(ptr$, ptr), RangeType.at(ranges[i], 1), len);
    ptr += alignDown(len + (elemalignby - 1), elemalignby);
  }
}

/**
 * This serializes the multirange from a list of non-null ranges.  It also
 * sorts the ranges and merges any that touch.  The ranges should already be
 * detoasted, and there should be no NULLs.  This should be used by most
 * callers.
 *
 * Note that we may change the `ranges` parameter (the pointers, but not
 * any already-existing RangeType contents).
 */
export function make_multirange(mltrngtypoid: Oid, rangetyp: TypeCacheEntry, range_count: number, ranges: Arr<RangeType>): MultirangeType {
  let multirange: MultirangeType = null;
  let size: number = 0;
  // Sort and merge input ranges.
  range_count = multirange_canonicalize(rangetyp, range_count, ranges);
  // Note: zero-fill is required here, just as in heap tuples
  size = multirange_size_estimate(rangetyp, range_count, ranges);
  multirange = MultirangeType.palloc(size);
  SET_VARSIZE(multirange, size);
  // Now fill in the datum
  multirange.multirangetypid = mltrngtypoid;
  multirange.rangeCount = range_count >>> 0;
  write_multirange_data(multirange, rangetyp, range_count, ranges);
  return multirange;
}

/** Get offset of bounds values of the i'th range in the multirange. */
export function multirange_get_bounds_offset(multirange: MultirangeType, i: number): number {
  const items: Arr<number> = arrAt(multirange.$add(MultirangeType.$size), "u32");
  let offset: number = 0;
  // Summarize lengths till we meet an offset.
  while (i > 0) {
    offset = (offset + (items[i - 1] & 0x7fffffff)) >>> 0;
    if ((items[i - 1] & 0x80000000) >>> 0) {
      break;
    }
    i--;
  }
  return offset;
}

/** Fetch the i'th range from the multirange. */
export function multirange_get_range(rangetyp: TypeCacheEntry, multirange: MultirangeType, i: number): RangeType {
  let offset: number = 0;
  let flags: number = 0;
  let begin: Ptr = null;
  let ptr: Ptr = null;
  const typlen: number = rangetyp.rngelemtype.typlen;
  const typalign: number = rangetyp.rngelemtype.typalign;
  let len: number = 0;
  let range: RangeType = null;
  offset = multirange_get_bounds_offset(multirange, i);
  flags = multirange.$add(MultirangeType.$size + (((multirange.rangeCount - 1) >>> 0) * 4)).$u8(i);
  begin = ptr = multirange.$add(alignDown(MultirangeType.$size + ((multirange.rangeCount - 1) >>> 0) * 4 + multirange.rangeCount * 1 + (typalign_to_alignby(typalign) - 1), typalign_to_alignby(typalign)) + offset);
  // Calculate the size of bound values.  In principle, we could get offset
  // of the next range bound values and calculate accordingly.  But range
  // bound values are aligned, so we have to walk the values to get the
  // exact size.
  if ((flags & 41) === 0) {
    ptr = typlen > 0 ? ptr.$add(typlen) : typlen === -1 ? ptr.$add(VARSIZE_ANY(ptr)) : ptr.$add(strlen(ptr) + 1);
  }
  if ((flags & 81) === 0) {
    ptr = (typlen === -1 && ptr.$m.u8[ptr.$o] !== 0 ? ptr : alignPtr(ptr, typalign_to_alignby(typalign)));
    ptr = typlen > 0 ? ptr.$add(typlen) : typlen === -1 ? ptr.$add(VARSIZE_ANY(ptr)) : ptr.$add(strlen(ptr) + 1);
  }
  len = ptr.$o - begin.$o + RangeType.$size + 1 >>> 0;
  range = RangeType.palloc(len);
  SET_VARSIZE(range, len);
  range.rangetypid = rangetyp.type_id;
  memcpy(RangeType.at(range, 1), begin, ptr.$o - begin.$o);
  RangeType.at(range, 1).$add(ptr.$o - begin.$o).$put(0, flags);
  return range;
}

/**
 * Fetch bounds from the i'th range of the multirange.  This is the shortcut for
 * doing the same thing as multirange_get_range() + range_deserialize(), but
 * performing fewer operations.
 */
export function multirange_get_bounds(rangetyp: TypeCacheEntry, multirange: MultirangeType, i: number, lower: RangeBound, upper: RangeBound): void {
  let offset: number = 0;
  let flags: number = 0;
  let ptr: Ptr = null;
  const typlen: number = rangetyp.rngelemtype.typlen;
  const typalign: number = rangetyp.rngelemtype.typalign;
  const typbyval: boolean = rangetyp.rngelemtype.typbyval;
  let lbound: Datum = 0;
  let ubound: Datum = 0;
  offset = multirange_get_bounds_offset(multirange, i | 0);
  flags = multirange.$add(MultirangeType.$size + (((multirange.rangeCount - 1) >>> 0) * 4)).$u8(i);
  ptr = multirange.$add(alignDown(MultirangeType.$size + ((multirange.rangeCount - 1) >>> 0) * 4 + multirange.rangeCount * 1 + (typalign_to_alignby(typalign) - 1), typalign_to_alignby(typalign)) + offset);
  // multirange can't contain empty ranges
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
  lower.val = lbound;
  lower.infinite = (flags & RANGE_LB_INF) !== 0;
  lower.inclusive = (flags & RANGE_LB_INC) !== 0;
  lower.lower = true;
  upper.val = ubound;
  upper.infinite = (flags & RANGE_UB_INF) !== 0;
  upper.inclusive = (flags & RANGE_UB_INC) !== 0;
  upper.lower = false;
}

/** Construct union range from the multirange. */
export function multirange_get_union_range(rangetyp: TypeCacheEntry, mr: MultirangeType): RangeType {
  if (mr.rangeCount === 0) {
    return make_empty_range(rangetyp);
  }
  const lower = new RangeBound();
  const tmp = new RangeBound();
  multirange_get_bounds(rangetyp, mr, 0, lower, tmp);
  const upper = new RangeBound();
  multirange_get_bounds(rangetyp, mr, (mr.rangeCount - 1) >>> 0, tmp, upper);
  return make_range(rangetyp, lower, upper, false, null);
}

/**
 * multirange_deserialize: deconstruct a multirange value
 *
 * NB: the given multirange object must be fully detoasted; it cannot have a
 * short varlena header.
 */
export function multirange_deserialize(rangetyp: TypeCacheEntry, multirange: MultirangeType, range_count: Arr<number>, ranges: Arr<Arr<RangeType>>): void {
  range_count[0] = multirange.rangeCount | 0;
  // Convert each ShortRangeType into a RangeType
  if (range_count[0] > 0) {
    let i: number = 0;
    ranges[0] = newArray(range_count[0], null);
    for (i = 0; i < range_count[0]; i++) {
      ranges[0][i] = multirange_get_range(rangetyp, multirange, i);
    }
  } else {
    ranges[0] = null;
  }
}

export function make_empty_multirange(mltrngtypoid: Oid, rangetyp: TypeCacheEntry): MultirangeType {
  return make_multirange(mltrngtypoid, rangetyp, 0, null);
}

/**
 * Similar to range_overlaps_internal(), but takes range bounds instead of
 * ranges as arguments.
 */
export function range_bounds_overlaps(typcache: TypeCacheEntry, lower1: RangeBound, upper1: RangeBound, lower2: RangeBound, upper2: RangeBound): boolean {
  if (range_cmp_bounds(typcache, lower1, lower2) >= 0 && range_cmp_bounds(typcache, lower1, upper2) <= 0) {
    return true;
  }
  if (range_cmp_bounds(typcache, lower2, lower1) >= 0 && range_cmp_bounds(typcache, lower2, upper1) <= 0) {
    return true;
  }
  return false;
}

/**
 * Similar to range_contains_internal(), but takes range bounds instead of
 * ranges as arguments.
 */
export function range_bounds_contains(typcache: TypeCacheEntry, lower1: RangeBound, upper1: RangeBound, lower2: RangeBound, upper2: RangeBound): boolean {
  if (range_cmp_bounds(typcache, lower1, lower2) <= 0 && range_cmp_bounds(typcache, upper1, upper2) >= 0) {
    return true;
  }
  return false;
}

/**
 * Check if the given key matches any range in multirange using binary search.
 * If the required range isn't found, that counts as a mismatch.  When the
 * required range is found, the comparison function can still report this as
 * either match or mismatch.  For instance, if we search for containment, we can
 * found a range, which is overlapping but not containing the key range, and
 * that would count as a mismatch.
 */
export function multirange_bsearch_match(typcache: TypeCacheEntry, mr: MultirangeType, key: any, cmp_func: (a0: TypeCacheEntry, a1: RangeBound, a2: RangeBound, a3: any, a4: Arr<boolean>) => number): boolean {
  let l: number = 0;
  let u: number = 0;
  let idx: number = 0;
  let comparison: number = 0;
  const match = [false];
  l = 0;
  u = mr.rangeCount;
  while (l < u) {
    idx = (((l + u) >>> 0) / 2) >>> 0;
    const lower = new RangeBound();
    const upper = new RangeBound();
    multirange_get_bounds(typcache, mr, idx, lower, upper);
    comparison = cmp_func(typcache, lower, upper, key, match);
    if (comparison < 0) {
      u = idx;
    } else if (comparison > 0) {
      l = (idx + 1) >>> 0;
    } else {
      return match[0];
    }
  }
  return false;
}

// GENERIC FUNCTIONS

/**
 * Construct multirange value from zero or more ranges.  Since this is a
 * variadic function we get passed an array.  The array must contain ranges
 * that match our return value, and there must be no NULLs.
 */
export function multirange_constructor2(fcinfo: FunctionCallInfoBaseData): Datum {
  const mltrngtypid: Oid = get_fn_expr_rettype(fcinfo.flinfo);
  let rngtypid: Oid = 0;
  let typcache: TypeCacheEntry = null;
  let rangetyp: TypeCacheEntry = null;
  let rangeArray: ArrayType = null;
  const range_count = [0];
  const elements = [null] as Arr<Arr<Datum>>;
  const nulls = [null] as Arr<Arr<boolean>>;
  let ranges: Arr<RangeType> = null;
  let dims: number = 0;
  let i: number = 0;
  typcache = multirange_get_typcache(fcinfo, mltrngtypid);
  rangetyp = typcache.rngtype;
  // A no-arg invocation should call multirange_constructor0 instead, but
  // returning an empty range is what that does.
  if (fcinfo.nargs === 0) {
    return MultirangeTypePGetDatum(make_multirange(mltrngtypid, rangetyp, 0, null));
  }
  // This check should be guaranteed by our signature, but let's do it just
  // in case.
  if (fcinfo.args[0].isnull) {
    throw elog(21, $c, 985, 'multirange_constructor2')("multirange values cannot contain null members");
  }
  rangeArray = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  dims = rangeArray.ndim;
  if (dims > 1) {
    throw ereport(21, $c, 992, 'multirange_constructor2')(errcode(66), errmsg("multiranges cannot be constructed from multidimensional arrays"));
  }
  rngtypid = rangeArray.elemtype;
  if (rngtypid !== rangetyp.type_id) {
    throw elog(21, $c, 998, 'multirange_constructor2')("type %u does not match constructor type", rngtypid);
  }
  // Be careful: we can still be called with zero ranges, like this:
  // `int4multirange(variadic '{}'::int4range[])
  if (dims === 0) {
    range_count[0] = 0;
    ranges = null;
  } else {
    deconstruct_array(rangeArray, rngtypid, rangetyp.typlen, rangetyp.typbyval, rangetyp.typalign, elements, nulls, range_count);
    ranges = newArray(range_count[0], null);
    for (i = 0; i < range_count[0]; i++) {
      if (nulls[0][i]) {
        throw ereport(21, $c, 1018, 'multirange_constructor2')(errcode(67108994), errmsg("multirange values cannot contain null members"));
      }
      // make_multirange will do its own copy
      ranges[i] = DatumGetRangeTypeP(elements[0][i]);
    }
  }
  return MultirangeTypePGetDatum(make_multirange(mltrngtypid, rangetyp, range_count[0], ranges));
}

/**
 * Construct multirange value from a single range.  It'd be nice if we could
 * just use multirange_constructor2 for this case, but we need a non-variadic
 * single-arg function to let us define a CAST from a range to its multirange.
 */
export function multirange_constructor1(fcinfo: FunctionCallInfoBaseData): Datum {
  const mltrngtypid: Oid = get_fn_expr_rettype(fcinfo.flinfo);
  let rngtypid: Oid = 0;
  let typcache: TypeCacheEntry = null;
  let rangetyp: TypeCacheEntry = null;
  const range = [null] as Arr<RangeType>;
  typcache = multirange_get_typcache(fcinfo, mltrngtypid);
  rangetyp = typcache.rngtype;
  // This check should be guaranteed by our signature, but let's do it just
  // in case.
  if (fcinfo.args[0].isnull) {
    throw elog(21, $c, 1053, 'multirange_constructor1')("multirange values cannot contain null members");
  }
  range[0] = DatumGetRangeTypeP(fcinfo.args[0].value);
  // Make sure the range type matches.
  rngtypid = range[0].rangetypid;
  if (rngtypid !== rangetyp.type_id) {
    throw elog(21, $c, 1061, 'multirange_constructor1')("type %u does not match constructor type", rngtypid);
  }
  return MultirangeTypePGetDatum(make_multirange(mltrngtypid, rangetyp, 1, range));
}

/**
 * Constructor just like multirange_constructor1, but opr_sanity gets angry
 * if the same internal function handles multiple functions with different arg
 * counts.
 */
export function multirange_constructor0(fcinfo: FunctionCallInfoBaseData): Datum {
  let mltrngtypid: Oid = 0;
  let typcache: TypeCacheEntry = null;
  let rangetyp: TypeCacheEntry = null;
  // This should always be called without arguments
  if (fcinfo.nargs !== 0) {
    throw elog(21, $c, 1080, 'multirange_constructor0')("niladic multirange constructor must not receive arguments");
  }
  mltrngtypid = get_fn_expr_rettype(fcinfo.flinfo);
  typcache = multirange_get_typcache(fcinfo, mltrngtypid);
  rangetyp = typcache.rngtype;
  return MultirangeTypePGetDatum(make_multirange(mltrngtypid, rangetyp, 0, null));
}

// multirange, multirange -> multirange type functions

/** multirange union */
export function multirange_union(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr1: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const mr2: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  const range_count1 = [0];
  const range_count2 = [0];
  let range_count3: number = 0;
  const ranges1 = [null] as Arr<Arr<RangeType>>;
  const ranges2 = [null] as Arr<Arr<RangeType>>;
  let ranges3: Arr<RangeType> = null;
  if (mr1.rangeCount === 0) {
    return MultirangeTypePGetDatum(mr2);
  }
  if (mr2.rangeCount === 0) {
    return MultirangeTypePGetDatum(mr1);
  }
  typcache = multirange_get_typcache(fcinfo, mr1.multirangetypid);
  multirange_deserialize(typcache.rngtype, mr1, range_count1, ranges1);
  multirange_deserialize(typcache.rngtype, mr2, range_count2, ranges2);
  range_count3 = range_count1[0] + range_count2[0];
  ranges3 = newArray(range_count3, null);
  copyAs(ranges3, "ptr", ranges1[0], "ptr", range_count1[0] * 8);
  copyAs(subArr(ranges3, range_count1[0]), "ptr", ranges2[0], "ptr", range_count2[0] * 8);
  return MultirangeTypePGetDatum(make_multirange(typcache.type_id, typcache.rngtype, range_count3, ranges3));
}

/** multirange minus */
export function multirange_minus(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr1: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const mr2: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  const mltrngtypoid: Oid = mr1.multirangetypid;
  let typcache: TypeCacheEntry = null;
  let rangetyp: TypeCacheEntry = null;
  const range_count1 = [0];
  const range_count2 = [0];
  const ranges1 = [null] as Arr<Arr<RangeType>>;
  const ranges2 = [null] as Arr<Arr<RangeType>>;
  typcache = multirange_get_typcache(fcinfo, mltrngtypoid);
  rangetyp = typcache.rngtype;
  if (mr1.rangeCount === 0 || mr2.rangeCount === 0) {
    return MultirangeTypePGetDatum(mr1);
  }
  multirange_deserialize(typcache.rngtype, mr1, range_count1, ranges1);
  multirange_deserialize(typcache.rngtype, mr2, range_count2, ranges2);
  return MultirangeTypePGetDatum(multirange_minus_internal(mltrngtypoid, rangetyp, range_count1[0], ranges1[0], range_count2[0], ranges2[0]));
}

export function multirange_minus_internal(mltrngtypoid: Oid, rangetyp: TypeCacheEntry, range_count1: number, ranges1: Arr<RangeType>, range_count2: number, ranges2: Arr<RangeType>): MultirangeType {
  const r1 = [null] as Arr<RangeType>;
  let r2: RangeType = null;
  let ranges3: Arr<RangeType> = null;
  let range_count3: number = 0;
  let i1: number = 0;
  let i2: number = 0;
  // Worst case: every range in ranges1 makes a different cut to some range
  // in ranges2.
  ranges3 = newArray(range_count1 + range_count2, null);
  range_count3 = 0;
  // For each range in mr1, keep subtracting until it's gone or the ranges
  // in mr2 have passed it. After a subtraction we assign what's left back
  // to r1. The parallel progress through mr1 and mr2 is similar to
  // multirange_overlaps_multirange_internal.
  r2 = ranges2[0];
  for (i1 = 0, i2 = 0; i1 < range_count1; i1++) {
    r1[0] = ranges1[i1];
    // Discard r2s while r2 << r1
    while (r2 !== null && range_before_internal(rangetyp, r2, r1[0])) {
      r2 = ++i2 >= range_count2 ? null : ranges2[i2];
    }
    while (r2 !== null) {
      if (range_split_internal(rangetyp, r1[0], r2, subArr(ranges3, range_count3), r1)) {
        // If r2 takes a bite out of the middle of r1, we need two
        // outputs
        range_count3++;
        r2 = ++i2 >= range_count2 ? null : ranges2[i2];
      } else if (range_overlaps_internal(rangetyp, r1[0], r2)) {
        // If r2 overlaps r1, replace r1 with r1 - r2.
        r1[0] = range_minus_internal(rangetyp, r1[0], r2);
        // If r2 goes past r1, then we need to stay with it, in case
        // it hits future r1s. Otherwise we need to keep r1, in case
        // future r2s hit it. Since we already subtracted, there's no
        // point in using the overright/overleft calls.
        if ((range_get_flags(r1[0]) & 0x1) !== 0 || range_before_internal(rangetyp, r1[0], r2)) {
          break;
        } else {
          r2 = ++i2 >= range_count2 ? null : ranges2[i2];
        }
      } else {
        // This and all future r2s are past r1, so keep them. Also
        // assign whatever is left of r1 to the result.
        break;
      }
    }
    // Nothing else can remove anything from r1, so keep it. Even if r1 is
    // empty here, make_multirange will remove it.
    ranges3[range_count3++] = r1[0];
  }
  return make_multirange(mltrngtypoid, rangetyp, range_count3, ranges3);
}

/**
 * multirange_minus_multi - like multirange_minus but returning the result as a
 * SRF, with no rows if the result would be empty.
 */
export function multirange_minus_multi(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let oldcontext: MemoryContextData = null;
  if (fcinfo.flinfo.fn_extra !== null) {
    // We never have more than one result
    funcctx = per_MultiFuncCall(fcinfo);
    {
      let rsi: ReturnSetInfo = null;
      end_MultiFuncCall(fcinfo, funcctx);
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprEndResult;
      fcinfo.isnull = true;
      return 0;
    }
  } else {
    let mr1: MultirangeType = null;
    let mr2: MultirangeType = null;
    let mltrngtypoid: Oid = 0;
    let typcache: TypeCacheEntry = null;
    let rangetyp: TypeCacheEntry = null;
    const range_count1 = [0];
    const range_count2 = [0];
    const ranges1 = [null] as Arr<Arr<RangeType>>;
    const ranges2 = [null] as Arr<Arr<RangeType>>;
    let mr: MultirangeType = null;
    funcctx = init_MultiFuncCall(fcinfo);
    // switch to memory context appropriate for multiple function calls
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    // get args, detoasting into multi-call memory context
    mr1 = DatumGetMultirangeTypeP(fcinfo.args[0].value);
    mr2 = DatumGetMultirangeTypeP(fcinfo.args[1].value);
    mltrngtypoid = mr1.multirangetypid;
    typcache = lookup_type_cache(mltrngtypoid, TYPECACHE_MULTIRANGE_INFO);
    if (typcache.rngtype === null) {
      throw elog(21, $c, 1284, 'multirange_minus_multi')("type %u is not a multirange type", mltrngtypoid);
    }
    rangetyp = typcache.rngtype;
    if (mr1.rangeCount === 0 || mr2.rangeCount === 0) {
      mr = mr1;
    } else {
      multirange_deserialize(rangetyp, mr1, range_count1, ranges1);
      multirange_deserialize(rangetyp, mr2, range_count2, ranges2);
      mr = multirange_minus_internal(mltrngtypoid, rangetyp, range_count1[0], ranges1[0], range_count2[0], ranges2[0]);
    }
    MemoryContextSwitchTo(oldcontext);
    funcctx = per_MultiFuncCall(fcinfo);
    if (mr.rangeCount === 0) {
      {
        let rsi: ReturnSetInfo = null;
        end_MultiFuncCall(fcinfo, funcctx);
        rsi = fcinfo.resultinfo as any as ReturnSetInfo;
        rsi.isDone = ExprEndResult;
        fcinfo.isnull = true;
        return 0;
      }
    } else {
      {
        let rsi: ReturnSetInfo = null;
        funcctx.call_cntr++;
        rsi = fcinfo.resultinfo as any as ReturnSetInfo;
        rsi.isDone = ExprMultipleResult;
        return MultirangeTypePGetDatum(mr);
      }
    }
  }
}

/** multirange intersection */
export function multirange_intersect(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr1: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const mr2: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  const mltrngtypoid: Oid = mr1.multirangetypid;
  let typcache: TypeCacheEntry = null;
  let rangetyp: TypeCacheEntry = null;
  const range_count1 = [0];
  const range_count2 = [0];
  const ranges1 = [null] as Arr<Arr<RangeType>>;
  const ranges2 = [null] as Arr<Arr<RangeType>>;
  typcache = multirange_get_typcache(fcinfo, mltrngtypoid);
  rangetyp = typcache.rngtype;
  if (mr1.rangeCount === 0 || mr2.rangeCount === 0) {
    return MultirangeTypePGetDatum(make_empty_multirange(mltrngtypoid, rangetyp));
  }
  multirange_deserialize(rangetyp, mr1, range_count1, ranges1);
  multirange_deserialize(rangetyp, mr2, range_count2, ranges2);
  return MultirangeTypePGetDatum(multirange_intersect_internal(mltrngtypoid, rangetyp, range_count1[0], ranges1[0], range_count2[0], ranges2[0]));
}

export function multirange_intersect_internal(mltrngtypoid: Oid, rangetyp: TypeCacheEntry, range_count1: number, ranges1: Arr<RangeType>, range_count2: number, ranges2: Arr<RangeType>): MultirangeType {
  let r1: RangeType = null;
  let r2: RangeType = null;
  let ranges3: Arr<RangeType> = null;
  let range_count3: number = 0;
  let i1: number = 0;
  let i2: number = 0;
  if (range_count1 === 0 || range_count2 === 0) {
    return make_multirange(mltrngtypoid, rangetyp, 0, null);
  }
  // Worst case is a stitching pattern like this:
  //
  // mr1: --- --- --- ---
  // mr2:   --- --- ---
  // mr3:   - - - - - -
  //
  // That seems to be range_count1 + range_count2 - 1,
  // but one extra won't hurt.
  ranges3 = newArray(range_count1 + range_count2, null);
  range_count3 = 0;
  // For each range in mr1, keep intersecting until the ranges in mr2 have
  // passed it. The parallel progress through mr1 and mr2 is similar to
  // multirange_minus_multirange_internal, but we don't have to assign back
  // to r1.
  r2 = ranges2[0];
  for (i1 = 0, i2 = 0; i1 < range_count1; i1++) {
    r1 = ranges1[i1];
    // Discard r2s while r2 << r1
    while (r2 !== null && range_before_internal(rangetyp, r2, r1)) {
      r2 = ++i2 >= range_count2 ? null : ranges2[i2];
    }
    while (r2 !== null) {
      if (range_overlaps_internal(rangetyp, r1, r2)) {
        // Keep the overlapping part
        ranges3[range_count3++] = range_intersect_internal(rangetyp, r1, r2);
        // If we "used up" all of r2, go to the next one...
        if (range_overleft_internal(rangetyp, r2, r1)) {
          r2 = ++i2 >= range_count2 ? null : ranges2[i2];
        } else {
          // ...otherwise go to the next r1
          break;
        }
      } else {
        // We're past r1, so move to the next one
        break;
      }
    }
    // If we're out of r2s, there can be no more intersections
    if (r2 === null) {
      break;
    }
  }
  return make_multirange(mltrngtypoid, rangetyp, range_count3, ranges3);
}

/**
 * range_agg_transfn: combine adjacent/overlapping ranges.
 *
 * All we do here is gather the input ranges into an array
 * so that the finalfn can sort and combine them.
 */
export function range_agg_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  const aggContext = [null] as Arr<MemoryContextData>;
  let rngtypoid: Oid = 0;
  let state_: ArrayBuildState = null;
  if (AggCheckCallContext(fcinfo, aggContext) === 0) {
    throw elog(21, $c, 1431, 'range_agg_transfn')("range_agg_transfn called in non-aggregate context");
  }
  rngtypoid = get_fn_expr_argtype(fcinfo.flinfo, 1);
  if (!type_is_range(rngtypoid)) {
    throw elog(21, $c, 1435, 'range_agg_transfn')("range_agg must be called with a range");
  }
  if (fcinfo.args[0].isnull) {
    state_ = initArrayResult(rngtypoid, aggContext[0], false);
  } else {
    state_ = DatumGetPointer(fcinfo.args[0].value);
  }
  // skip NULLs
  if (!fcinfo.args[1].isnull) {
    accumArrayResult(state_, fcinfo.args[1].value, false, rngtypoid, aggContext[0]);
  }
  return state_ ?? 0;
}

/**
 * range_agg_finalfn: use our internal array to merge touching ranges.
 *
 * Shared by range_agg_finalfn(anyrange) and
 * multirange_agg_finalfn(anymultirange).
 */
export function range_agg_finalfn(fcinfo: FunctionCallInfoBaseData): Datum {
  const aggContext = [null] as Arr<MemoryContextData>;
  let mltrngtypoid: Oid = 0;
  let typcache: TypeCacheEntry = null;
  let state_: ArrayBuildState = null;
  let range_count: number = 0;
  let ranges: Arr<RangeType> = null;
  let i: number = 0;
  if (AggCheckCallContext(fcinfo, aggContext) === 0) {
    throw elog(21, $c, 1467, 'range_agg_finalfn')("range_agg_finalfn called in non-aggregate context");
  }
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  if (state_ === null) {
    // This shouldn't be possible, but just in case....
    fcinfo.isnull = true;
    return 0;
  }
  // Also return NULL if we had zero inputs, like other aggregates
  range_count = state_.nelems;
  if (range_count === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  mltrngtypoid = get_fn_expr_rettype(fcinfo.flinfo);
  typcache = multirange_get_typcache(fcinfo, mltrngtypoid);
  ranges = newArray(range_count, null);
  for (i = 0; i < range_count; i++) {
    ranges[i] = DatumGetRangeTypeP(state_.dvalues[i]);
  }
  return MultirangeTypePGetDatum(make_multirange(mltrngtypoid, typcache.rngtype, range_count, ranges));
}

/**
 * multirange_agg_transfn: combine adjacent/overlapping multiranges.
 *
 * All we do here is gather the input multiranges' ranges into an array so
 * that the finalfn can sort and combine them.
 */
export function multirange_agg_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  const aggContext = [null] as Arr<MemoryContextData>;
  let mltrngtypoid: Oid = 0;
  let typcache: TypeCacheEntry = null;
  let rngtypcache: TypeCacheEntry = null;
  let state_: ArrayBuildState = null;
  if (AggCheckCallContext(fcinfo, aggContext) === 0) {
    throw elog(21, $c, 1505, 'multirange_agg_transfn')("multirange_agg_transfn called in non-aggregate context");
  }
  mltrngtypoid = get_fn_expr_argtype(fcinfo.flinfo, 1);
  if (!type_is_multirange(mltrngtypoid)) {
    throw elog(21, $c, 1509, 'multirange_agg_transfn')("range_agg must be called with a multirange");
  }
  typcache = multirange_get_typcache(fcinfo, mltrngtypoid);
  rngtypcache = typcache.rngtype;
  if (fcinfo.args[0].isnull) {
    state_ = initArrayResult(rngtypcache.type_id, aggContext[0], false);
  } else {
    state_ = DatumGetPointer(fcinfo.args[0].value);
  }
  // skip NULLs
  if (!fcinfo.args[1].isnull) {
    let current: MultirangeType = null;
    const range_count = [0];
    const ranges = [null] as Arr<Arr<RangeType>>;
    current = DatumGetMultirangeTypeP(fcinfo.args[1].value);
    multirange_deserialize(rngtypcache, current, range_count, ranges);
    if (range_count[0] === 0) {
      // Add an empty range so we get an empty result (not a null
      // result).
      accumArrayResult(state_, RangeTypePGetDatum(make_empty_range(rngtypcache)), false, rngtypcache.type_id, aggContext[0]);
    } else {
      for (let i: number = 0; i < range_count[0]; i++) {
        accumArrayResult(state_, RangeTypePGetDatum(ranges[0][i]), false, rngtypcache.type_id, aggContext[0]);
      }
    }
  }
  return state_ ?? 0;
}

export function multirange_intersect_agg_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  const aggContext = [null] as Arr<MemoryContextData>;
  let mltrngtypoid: Oid = 0;
  let typcache: TypeCacheEntry = null;
  let result: MultirangeType = null;
  let current: MultirangeType = null;
  const range_count1 = [0];
  const range_count2 = [0];
  const ranges1 = [null] as Arr<Arr<RangeType>>;
  const ranges2 = [null] as Arr<Arr<RangeType>>;
  if (AggCheckCallContext(fcinfo, aggContext) === 0) {
    throw elog(21, $c, 1562, 'multirange_intersect_agg_transfn')("multirange_intersect_agg_transfn called in non-aggregate context");
  }
  mltrngtypoid = get_fn_expr_argtype(fcinfo.flinfo, 1);
  if (!type_is_multirange(mltrngtypoid)) {
    throw elog(21, $c, 1566, 'multirange_intersect_agg_transfn')("range_intersect_agg must be called with a multirange");
  }
  typcache = multirange_get_typcache(fcinfo, mltrngtypoid);
  // strictness ensures these are non-null
  result = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  current = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  multirange_deserialize(typcache.rngtype, result, range_count1, ranges1);
  multirange_deserialize(typcache.rngtype, current, range_count2, ranges2);
  result = multirange_intersect_internal(mltrngtypoid, typcache.rngtype, range_count1[0], ranges1[0], range_count2[0], ranges2[0]);
  return MultirangeTypePGetDatum(result);
}

// multirange -> element type functions

/** extract lower bound value */
export function multirange_lower(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  let typcache: TypeCacheEntry = null;
  if (mr.rangeCount === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  const upper = new RangeBound();
  const lower = new RangeBound();
  multirange_get_bounds(typcache.rngtype, mr, 0, lower, upper);
  if (!lower.infinite) {
    return lower.val;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

/** extract upper bound value */
export function multirange_upper(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  let typcache: TypeCacheEntry = null;
  if (mr.rangeCount === 0) {
    fcinfo.isnull = true;
    return 0;
  }
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  const upper = new RangeBound();
  const lower = new RangeBound();
  multirange_get_bounds(typcache.rngtype, mr, (mr.rangeCount - 1) >>> 0, lower, upper);
  if (!upper.infinite) {
    return upper.val;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

// multirange -> bool functions

/** is multirange empty? */
export function multirange_empty(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  return BoolGetDatum(mr.rangeCount === 0);
}

/** is lower bound inclusive? */
export function multirange_lower_inc(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  let typcache: TypeCacheEntry = null;
  if (mr.rangeCount === 0) {
    return BoolGetDatum(false);
  }
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  const upper = new RangeBound();
  const lower = new RangeBound();
  multirange_get_bounds(typcache.rngtype, mr, 0, lower, upper);
  return BoolGetDatum(lower.inclusive);
}

/** is upper bound inclusive? */
export function multirange_upper_inc(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  let typcache: TypeCacheEntry = null;
  if (mr.rangeCount === 0) {
    return BoolGetDatum(false);
  }
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  const upper = new RangeBound();
  const lower = new RangeBound();
  multirange_get_bounds(typcache.rngtype, mr, (mr.rangeCount - 1) >>> 0, lower, upper);
  return BoolGetDatum(upper.inclusive);
}

/** is lower bound infinite? */
export function multirange_lower_inf(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  let typcache: TypeCacheEntry = null;
  if (mr.rangeCount === 0) {
    return BoolGetDatum(false);
  }
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  const upper = new RangeBound();
  const lower = new RangeBound();
  multirange_get_bounds(typcache.rngtype, mr, 0, lower, upper);
  return BoolGetDatum(lower.infinite);
}

/** is upper bound infinite? */
export function multirange_upper_inf(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  let typcache: TypeCacheEntry = null;
  if (mr.rangeCount === 0) {
    return BoolGetDatum(false);
  }
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  const upper = new RangeBound();
  const lower = new RangeBound();
  multirange_get_bounds(typcache.rngtype, mr, (mr.rangeCount - 1) >>> 0, lower, upper);
  return BoolGetDatum(upper.infinite);
}

// multirange, element -> bool functions

/** contains? */
export function multirange_contains_elem(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const val: Datum = fcinfo.args[1].value;
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  return BoolGetDatum(multirange_contains_elem_internal(typcache.rngtype, mr, val));
}

/** contained by? */
export function elem_contained_by_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: Datum = fcinfo.args[0].value;
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  return BoolGetDatum(multirange_contains_elem_internal(typcache.rngtype, mr, val));
}

/**
 * Comparison function for checking if any range of multirange contains given
 * key element using binary search.
 */
export function multirange_elem_bsearch_comparison(typcache: TypeCacheEntry, lower: RangeBound, upper: RangeBound, key: any, match: Arr<boolean>): number {
  const val: Datum = key[0];
  let cmp: number = 0;
  if (!lower.infinite) {
    cmp = DatumGetInt32(FunctionCall2Coll(typcache.rng_cmp_proc_finfo, typcache.rng_collation, lower.val, val));
    if (cmp > 0 || cmp === 0 && !lower.inclusive) {
      return -1;
    }
  }
  if (!upper.infinite) {
    cmp = DatumGetInt32(FunctionCall2Coll(typcache.rng_cmp_proc_finfo, typcache.rng_collation, upper.val, val));
    if (cmp < 0 || cmp === 0 && !upper.inclusive) {
      return 1;
    }
  }
  match[0] = true;
  return 0;
}

/** Test whether multirange mr contains a specific element value. */
export function multirange_contains_elem_internal(rangetyp: TypeCacheEntry, mr: MultirangeType, val_in: Datum): boolean {
  const val = [val_in];
  if (mr.rangeCount === 0) {
    return false;
  }
  return multirange_bsearch_match(rangetyp, mr, val, multirange_elem_bsearch_comparison);
}

// multirange, range -> bool functions

/** contains? */
export function multirange_contains_range(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  return BoolGetDatum(multirange_contains_range_internal(typcache.rngtype, mr, r));
}

export function range_contains_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  return BoolGetDatum(range_contains_multirange_internal(typcache.rngtype, r, mr));
}

/** contained by? */
export function range_contained_by_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  return BoolGetDatum(multirange_contains_range_internal(typcache.rngtype, mr, r));
}

export function multirange_contained_by_range(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  return BoolGetDatum(range_contains_multirange_internal(typcache.rngtype, r, mr));
}

/**
 * Comparison function for checking if any range of multirange contains given
 * key range using binary search.
 */
export function multirange_range_contains_bsearch_comparison(typcache: TypeCacheEntry, lower: RangeBound, upper: RangeBound, key: any, match: Arr<boolean>): number {
  const keyLower: RangeBound = key;
  const keyUpper: RangeBound = RangeBound.at(key, 1);
  // Check if key range is strictly in the left or in the right
  if (range_cmp_bounds(typcache, keyUpper, lower) < 0) {
    return -1;
  }
  if (range_cmp_bounds(typcache, keyLower, upper) > 0) {
    return 1;
  }
  // At this point we found overlapping range.  But we have to check if it
  // really contains the key range.  Anyway, we have to stop our search
  // here, because multirange contains only non-overlapping ranges.
  match[0] = range_bounds_contains(typcache, lower, upper, keyLower, keyUpper);
  return 0;
}

/** Test whether multirange mr contains a specific range r. */
export function multirange_contains_range_internal(rangetyp: TypeCacheEntry, mr: MultirangeType, r: RangeType): boolean {
  const empty = [false];
  // Every multirange contains an infinite number of empty ranges, even an
  // empty one.
  if ((range_get_flags(r) & 0x1) !== 0) {
    return true;
  }
  if (mr.rangeCount === 0) {
    return false;
  }
  const bounds = allocArray(RangeBound, 2);
  range_deserialize(rangetyp, r, bounds[0], bounds[1], empty);
  return multirange_bsearch_match(rangetyp, mr, firstOf(bounds), multirange_range_contains_bsearch_comparison);
}

/** Test whether range r contains a multirange mr. */
export function range_contains_multirange_internal(rangetyp: TypeCacheEntry, r: RangeType, mr: MultirangeType): boolean {
  const empty = [false];
  // Every range contains an infinite number of empty multiranges, even an
  // empty one.
  if (mr.rangeCount === 0) {
    return true;
  }
  if ((range_get_flags(r) & 0x1) !== 0) {
    return false;
  }
  const lower1 = new RangeBound();
  const upper1 = new RangeBound();
  // Range contains multirange iff it contains its union range.
  range_deserialize(rangetyp, r, lower1, upper1, empty);
  const lower2 = new RangeBound();
  const tmp = new RangeBound();
  multirange_get_bounds(rangetyp, mr, 0, lower2, tmp);
  const upper2 = new RangeBound();
  multirange_get_bounds(rangetyp, mr, (mr.rangeCount - 1) >>> 0, tmp, upper2);
  return range_bounds_contains(rangetyp, lower1, upper1, lower2, upper2);
}

// multirange, multirange -> bool functions

/** equality (internal version) */
export function multirange_eq_internal(rangetyp: TypeCacheEntry, mr1: MultirangeType, mr2: MultirangeType): boolean {
  let range_count_1: number = 0;
  let range_count_2: number = 0;
  let i: number = 0;
  // Different types should be prevented by ANYMULTIRANGE matching rules
  if (mr1.multirangetypid !== mr2.multirangetypid) {
    throw elog(21, $c, 1962, 'multirange_eq_internal')("multirange types do not match");
  }
  range_count_1 = mr1.rangeCount | 0;
  range_count_2 = mr2.rangeCount | 0;
  if (range_count_1 !== range_count_2) {
    return false;
  }
  const lower1 = new RangeBound();
  const upper1 = new RangeBound();
  const lower2 = new RangeBound();
  const upper2 = new RangeBound();
  for (i = 0; i < range_count_1; i++) {
    multirange_get_bounds(rangetyp, mr1, i >>> 0, lower1, upper1);
    multirange_get_bounds(rangetyp, mr2, i >>> 0, lower2, upper2);
    if (range_cmp_bounds(rangetyp, lower1, lower2) !== 0 || range_cmp_bounds(rangetyp, upper1, upper2) !== 0) {
      return false;
    }
  }
  return true;
}

/** equality */
export function multirange_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr1: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const mr2: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr1.multirangetypid);
  return BoolGetDatum(multirange_eq_internal(typcache.rngtype, mr1, mr2));
}

/** inequality (internal version) */
export function multirange_ne_internal(rangetyp: TypeCacheEntry, mr1: MultirangeType, mr2: MultirangeType): boolean {
  return !multirange_eq_internal(rangetyp, mr1, mr2);
}

/** inequality */
export function multirange_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr1: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const mr2: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr1.multirangetypid);
  return BoolGetDatum(multirange_ne_internal(typcache.rngtype, mr1, mr2));
}

/** overlaps? */
export function range_overlaps_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  return BoolGetDatum(range_overlaps_multirange_internal(typcache.rngtype, r, mr));
}

export function multirange_overlaps_range(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  return BoolGetDatum(range_overlaps_multirange_internal(typcache.rngtype, r, mr));
}

export function multirange_overlaps_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr1: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const mr2: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr1.multirangetypid);
  return BoolGetDatum(multirange_overlaps_multirange_internal(typcache.rngtype, mr1, mr2));
}

/**
 * Comparison function for checking if any range of multirange overlaps given
 * key range using binary search.
 */
export function multirange_range_overlaps_bsearch_comparison(typcache: TypeCacheEntry, lower: RangeBound, upper: RangeBound, key: any, match: Arr<boolean>): number {
  const keyLower: RangeBound = key;
  const keyUpper: RangeBound = RangeBound.at(key, 1);
  if (range_cmp_bounds(typcache, keyUpper, lower) < 0) {
    return -1;
  }
  if (range_cmp_bounds(typcache, keyLower, upper) > 0) {
    return 1;
  }
  match[0] = true;
  return 0;
}

export function range_overlaps_multirange_internal(rangetyp: TypeCacheEntry, r: RangeType, mr: MultirangeType): boolean {
  const empty = [false];
  // Empties never overlap, even with empties. (This seems strange since
  // they *do* contain each other, but we want to follow how ranges work.)
  if ((range_get_flags(r) & 0x1) !== 0 || mr.rangeCount === 0) {
    return false;
  }
  const bounds = allocArray(RangeBound, 2);
  range_deserialize(rangetyp, r, bounds[0], bounds[1], empty);
  return multirange_bsearch_match(rangetyp, mr, firstOf(bounds), multirange_range_overlaps_bsearch_comparison);
}

export function multirange_overlaps_multirange_internal(rangetyp: TypeCacheEntry, mr1: MultirangeType, mr2: MultirangeType): boolean {
  let range_count1: number = 0;
  let range_count2: number = 0;
  let i1: number = 0;
  let i2: number = 0;
  // Empties never overlap, even with empties. (This seems strange since
  // they *do* contain each other, but we want to follow how ranges work.)
  if (mr1.rangeCount === 0 || mr2.rangeCount === 0) {
    return false;
  }
  range_count1 = mr1.rangeCount | 0;
  range_count2 = mr2.rangeCount | 0;
  // Every range in mr1 gets a chance to overlap with the ranges in mr2, but
  // we can use their ordering to avoid O(n^2). This is similar to
  // range_overlaps_multirange where r1 : r2 :: mrr : r, but there if we
  // don't find an overlap with r we're done, and here if we don't find an
  // overlap with r2 we try the next r2.
  i1 = 0;
  const lower1 = new RangeBound();
  const upper1 = new RangeBound();
  multirange_get_bounds(rangetyp, mr1, i1 >>> 0, lower1, upper1);
  const lower2 = new RangeBound();
  const upper2 = new RangeBound();
  for (i1 = 0, i2 = 0; i2 < range_count2; i2++) {
    multirange_get_bounds(rangetyp, mr2, i2 >>> 0, lower2, upper2);
    // Discard r1s while r1 << r2
    while (range_cmp_bounds(rangetyp, upper1, lower2) < 0) {
      if (++i1 >= range_count1) {
        return false;
      }
      multirange_get_bounds(rangetyp, mr1, i1 >>> 0, lower1, upper1);
    }
    // If r1 && r2, we're done, otherwise we failed to find an overlap for
    // r2, so go to the next one.
    if (range_bounds_overlaps(rangetyp, lower1, upper1, lower2, upper2)) {
      return true;
    }
  }
  // We looked through all of mr2 without finding an overlap
  return false;
}

/** does not extend to right of? */
export function range_overleft_multirange_internal(rangetyp: TypeCacheEntry, r: RangeType, mr: MultirangeType): boolean {
  const empty = [false];
  if ((range_get_flags(r) & 0x1) !== 0 || mr.rangeCount === 0) {
    return false;
  }
  const lower1 = new RangeBound();
  const upper1 = new RangeBound();
  range_deserialize(rangetyp, r, lower1, upper1, empty);
  const lower2 = new RangeBound();
  const upper2 = new RangeBound();
  multirange_get_bounds(rangetyp, mr, (mr.rangeCount - 1) >>> 0, lower2, upper2);
  return range_cmp_bounds(rangetyp, upper1, upper2) <= 0;
}

export function range_overleft_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  return BoolGetDatum(range_overleft_multirange_internal(typcache.rngtype, r, mr));
}

export function multirange_overleft_range(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  const empty = [false];
  if (mr.rangeCount === 0 || (range_get_flags(r) & 0x1) !== 0) {
    return BoolGetDatum(false);
  }
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  const lower1 = new RangeBound();
  const upper1 = new RangeBound();
  multirange_get_bounds(typcache.rngtype, mr, (mr.rangeCount - 1) >>> 0, lower1, upper1);
  const lower2 = new RangeBound();
  const upper2 = new RangeBound();
  range_deserialize(typcache.rngtype, r, lower2, upper2, empty);
  return BoolGetDatum(range_cmp_bounds(typcache.rngtype, upper1, upper2) <= 0);
}

export function multirange_overleft_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr1: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const mr2: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  if (mr1.rangeCount === 0 || mr2.rangeCount === 0) {
    return BoolGetDatum(false);
  }
  typcache = multirange_get_typcache(fcinfo, mr1.multirangetypid);
  const lower1 = new RangeBound();
  const upper1 = new RangeBound();
  multirange_get_bounds(typcache.rngtype, mr1, (mr1.rangeCount - 1) >>> 0, lower1, upper1);
  const lower2 = new RangeBound();
  const upper2 = new RangeBound();
  multirange_get_bounds(typcache.rngtype, mr2, (mr2.rangeCount - 1) >>> 0, lower2, upper2);
  return BoolGetDatum(range_cmp_bounds(typcache.rngtype, upper1, upper2) <= 0);
}

/** does not extend to left of? */
export function range_overright_multirange_internal(rangetyp: TypeCacheEntry, r: RangeType, mr: MultirangeType): boolean {
  const empty = [false];
  if ((range_get_flags(r) & 0x1) !== 0 || mr.rangeCount === 0) {
    return false;
  }
  const lower1 = new RangeBound();
  const upper1 = new RangeBound();
  range_deserialize(rangetyp, r, lower1, upper1, empty);
  const lower2 = new RangeBound();
  const upper2 = new RangeBound();
  multirange_get_bounds(rangetyp, mr, 0, lower2, upper2);
  return range_cmp_bounds(rangetyp, lower1, lower2) >= 0;
}

export function range_overright_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  return BoolGetDatum(range_overright_multirange_internal(typcache.rngtype, r, mr));
}

export function multirange_overright_range(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  const empty = [false];
  if (mr.rangeCount === 0 || (range_get_flags(r) & 0x1) !== 0) {
    return BoolGetDatum(false);
  }
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  const lower1 = new RangeBound();
  const upper1 = new RangeBound();
  multirange_get_bounds(typcache.rngtype, mr, 0, lower1, upper1);
  const lower2 = new RangeBound();
  const upper2 = new RangeBound();
  range_deserialize(typcache.rngtype, r, lower2, upper2, empty);
  return BoolGetDatum(range_cmp_bounds(typcache.rngtype, lower1, lower2) >= 0);
}

export function multirange_overright_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr1: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const mr2: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  if (mr1.rangeCount === 0 || mr2.rangeCount === 0) {
    return BoolGetDatum(false);
  }
  typcache = multirange_get_typcache(fcinfo, mr1.multirangetypid);
  const lower1 = new RangeBound();
  const upper1 = new RangeBound();
  multirange_get_bounds(typcache.rngtype, mr1, 0, lower1, upper1);
  const lower2 = new RangeBound();
  const upper2 = new RangeBound();
  multirange_get_bounds(typcache.rngtype, mr2, 0, lower2, upper2);
  return BoolGetDatum(range_cmp_bounds(typcache.rngtype, lower1, lower2) >= 0);
}

/** contains? */
export function multirange_contains_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr1: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const mr2: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr1.multirangetypid);
  return BoolGetDatum(multirange_contains_multirange_internal(typcache.rngtype, mr1, mr2));
}

/** contained by? */
export function multirange_contained_by_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr1: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const mr2: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr1.multirangetypid);
  return BoolGetDatum(multirange_contains_multirange_internal(typcache.rngtype, mr2, mr1));
}

/** Test whether multirange mr1 contains every range from another multirange mr2. */
export function multirange_contains_multirange_internal(rangetyp: TypeCacheEntry, mr1: MultirangeType, mr2: MultirangeType): boolean {
  const range_count1: number = mr1.rangeCount | 0;
  const range_count2: number = mr2.rangeCount | 0;
  let i1: number = 0;
  let i2: number = 0;
  // We follow the same logic for empties as ranges: - an empty multirange
  // contains an empty range/multirange. - an empty multirange can't contain
  // any other range/multirange. - an empty multirange is contained by any
  // other range/multirange.
  if (range_count2 === 0) {
    return true;
  }
  if (range_count1 === 0) {
    return false;
  }
  // Every range in mr2 must be contained by some range in mr1. To avoid
  // O(n^2) we walk through both ranges in tandem.
  i1 = 0;
  const lower1 = new RangeBound();
  const upper1 = new RangeBound();
  multirange_get_bounds(rangetyp, mr1, i1 >>> 0, lower1, upper1);
  const lower2 = new RangeBound();
  const upper2 = new RangeBound();
  for (i2 = 0; i2 < range_count2; i2++) {
    multirange_get_bounds(rangetyp, mr2, i2 >>> 0, lower2, upper2);
    // Discard r1s while r1 << r2
    while (range_cmp_bounds(rangetyp, upper1, lower2) < 0) {
      if (++i1 >= range_count1) {
        return false;
      }
      multirange_get_bounds(rangetyp, mr1, i1 >>> 0, lower1, upper1);
    }
    // If r1 @> r2, go to the next r2, otherwise return false (since every
    // r1[n] and r1[n+1] must have a gap). Note this will give weird
    // answers if you don't canonicalize, e.g. with a custom
    // int2multirange {[1,1], [2,2]} there is a "gap". But that is
    // consistent with other range operators, e.g. '[1,1]'::int2range -|-
    // '[2,2]'::int2range is false.
    if (!range_bounds_contains(rangetyp, lower1, upper1, lower2, upper2)) {
      return false;
    }
  }
  // All ranges in mr2 are satisfied
  return true;
}

/** strictly left of? */
export function range_before_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  return BoolGetDatum(range_before_multirange_internal(typcache.rngtype, r, mr));
}

export function multirange_before_range(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  return BoolGetDatum(range_after_multirange_internal(typcache.rngtype, r, mr));
}

export function multirange_before_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr1: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const mr2: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr1.multirangetypid);
  return BoolGetDatum(multirange_before_multirange_internal(typcache.rngtype, mr1, mr2));
}

/** strictly right of? */
export function range_after_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  return BoolGetDatum(range_after_multirange_internal(typcache.rngtype, r, mr));
}

export function multirange_after_range(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  return BoolGetDatum(range_before_multirange_internal(typcache.rngtype, r, mr));
}

export function multirange_after_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr1: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const mr2: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr1.multirangetypid);
  return BoolGetDatum(multirange_before_multirange_internal(typcache.rngtype, mr2, mr1));
}

/** strictly left of? (internal version) */
export function range_before_multirange_internal(rangetyp: TypeCacheEntry, r: RangeType, mr: MultirangeType): boolean {
  const empty = [false];
  if ((range_get_flags(r) & 0x1) !== 0 || mr.rangeCount === 0) {
    return false;
  }
  const lower1 = new RangeBound();
  const upper1 = new RangeBound();
  range_deserialize(rangetyp, r, lower1, upper1, empty);
  const lower2 = new RangeBound();
  const upper2 = new RangeBound();
  multirange_get_bounds(rangetyp, mr, 0, lower2, upper2);
  return range_cmp_bounds(rangetyp, upper1, lower2) < 0;
}

export function multirange_before_multirange_internal(rangetyp: TypeCacheEntry, mr1: MultirangeType, mr2: MultirangeType): boolean {
  if (mr1.rangeCount === 0 || mr2.rangeCount === 0) {
    return false;
  }
  const lower1 = new RangeBound();
  const upper1 = new RangeBound();
  multirange_get_bounds(rangetyp, mr1, (mr1.rangeCount - 1) >>> 0, lower1, upper1);
  const lower2 = new RangeBound();
  const upper2 = new RangeBound();
  multirange_get_bounds(rangetyp, mr2, 0, lower2, upper2);
  return range_cmp_bounds(rangetyp, upper1, lower2) < 0;
}

/** strictly right of? (internal version) */
export function range_after_multirange_internal(rangetyp: TypeCacheEntry, r: RangeType, mr: MultirangeType): boolean {
  const empty = [false];
  let range_count: number = 0;
  if ((range_get_flags(r) & 0x1) !== 0 || mr.rangeCount === 0) {
    return false;
  }
  const lower1 = new RangeBound();
  const upper1 = new RangeBound();
  range_deserialize(rangetyp, r, lower1, upper1, empty);
  range_count = mr.rangeCount | 0;
  const lower2 = new RangeBound();
  const upper2 = new RangeBound();
  multirange_get_bounds(rangetyp, mr, range_count - 1 >>> 0, lower2, upper2);
  return range_cmp_bounds(rangetyp, lower1, upper2) > 0;
}

export function range_adjacent_multirange_internal(rangetyp: TypeCacheEntry, r: RangeType, mr: MultirangeType): boolean {
  const empty = [false];
  let range_count: number = 0;
  if ((range_get_flags(r) & 0x1) !== 0 || mr.rangeCount === 0) {
    return false;
  }
  const lower1 = new RangeBound();
  const upper1 = new RangeBound();
  range_deserialize(rangetyp, r, lower1, upper1, empty);
  range_count = mr.rangeCount | 0;
  const lower2 = new RangeBound();
  const upper2 = new RangeBound();
  multirange_get_bounds(rangetyp, mr, 0, lower2, upper2);
  if (bounds_adjacent(rangetyp, cloneAs(RangeBound, upper1), cloneAs(RangeBound, lower2))) {
    return true;
  }
  if (range_count > 1) {
    multirange_get_bounds(rangetyp, mr, range_count - 1 >>> 0, lower2, upper2);
  }
  if (bounds_adjacent(rangetyp, cloneAs(RangeBound, upper2), cloneAs(RangeBound, lower1))) {
    return true;
  }
  return false;
}

/** adjacent to? */
export function range_adjacent_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  return BoolGetDatum(range_adjacent_multirange_internal(typcache.rngtype, r, mr));
}

export function multirange_adjacent_range(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const r: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  if ((range_get_flags(r) & 0x1) !== 0 || mr.rangeCount === 0) {
    return BoolGetDatum(false);
  }
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  return BoolGetDatum(range_adjacent_multirange_internal(typcache.rngtype, r, mr));
}

export function multirange_adjacent_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr1: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const mr2: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  let range_count1: number = 0;
  let range_count2: number = 0;
  if (mr1.rangeCount === 0 || mr2.rangeCount === 0) {
    return BoolGetDatum(false);
  }
  typcache = multirange_get_typcache(fcinfo, mr1.multirangetypid);
  range_count1 = mr1.rangeCount | 0;
  range_count2 = mr2.rangeCount | 0;
  const lower1 = new RangeBound();
  const upper1 = new RangeBound();
  multirange_get_bounds(typcache.rngtype, mr1, range_count1 - 1 >>> 0, lower1, upper1);
  const lower2 = new RangeBound();
  const upper2 = new RangeBound();
  multirange_get_bounds(typcache.rngtype, mr2, 0, lower2, upper2);
  if (bounds_adjacent(typcache.rngtype, cloneAs(RangeBound, upper1), cloneAs(RangeBound, lower2))) {
    return BoolGetDatum(true);
  }
  if (range_count1 > 1) {
    multirange_get_bounds(typcache.rngtype, mr1, 0, lower1, upper1);
  }
  if (range_count2 > 1) {
    multirange_get_bounds(typcache.rngtype, mr2, range_count2 - 1 >>> 0, lower2, upper2);
  }
  if (bounds_adjacent(typcache.rngtype, cloneAs(RangeBound, upper2), cloneAs(RangeBound, lower1))) {
    return BoolGetDatum(true);
  }
  return BoolGetDatum(false);
}

// Btree support

/** btree comparator */
export function multirange_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr1: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const mr2: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[1].value);
  let range_count_1: number = 0;
  let range_count_2: number = 0;
  let range_count_max: number = 0;
  let i: number = 0;
  let typcache: TypeCacheEntry = null;
  let cmp: number = 0; // If both are empty we'll use this.
  // Different types should be prevented by ANYMULTIRANGE matching rules
  if (mr1.multirangetypid !== mr2.multirangetypid) {
    throw elog(21, $c, 2671, 'multirange_cmp')("multirange types do not match");
  }
  typcache = multirange_get_typcache(fcinfo, mr1.multirangetypid);
  range_count_1 = mr1.rangeCount | 0;
  range_count_2 = mr2.rangeCount | 0;
  // Loop over source data
  range_count_max = range_count_1 > range_count_2 ? range_count_1 : range_count_2;
  for (i = 0; i < range_count_max; i++) {
    // If one multirange is shorter, it's as if it had empty ranges at the
    // end to extend its length. An empty range compares earlier than any
    // other range, so the shorter multirange comes before the longer.
    // This is the same behavior as in other types, e.g. in strings 'aaa'
    // < 'aaaaaa'.
    if (i >= range_count_1) {
      cmp = -1;
      break;
    }
    if (i >= range_count_2) {
      cmp = 1;
      break;
    }
    const lower1 = new RangeBound();
    const upper1 = new RangeBound();
    multirange_get_bounds(typcache.rngtype, mr1, i >>> 0, lower1, upper1);
    const lower2 = new RangeBound();
    const upper2 = new RangeBound();
    multirange_get_bounds(typcache.rngtype, mr2, i >>> 0, lower2, upper2);
    cmp = range_cmp_bounds(typcache.rngtype, lower1, lower2);
    if (cmp === 0) {
      cmp = range_cmp_bounds(typcache.rngtype, upper1, upper2);
    }
    if (cmp !== 0) {
      break;
    }
  }
  if (!samePtr(mr1, MultirangeType.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(mr1);
  }
  if (!samePtr(mr2, MultirangeType.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(mr2);
  }
  return Int32GetDatum(cmp);
}

/** inequality operators using the multirange_cmp function */
export function multirange_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const cmp: number = DatumGetInt32(multirange_cmp(fcinfo));
  return BoolGetDatum(cmp < 0);
}

export function multirange_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const cmp: number = DatumGetInt32(multirange_cmp(fcinfo));
  return BoolGetDatum(cmp <= 0);
}

export function multirange_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const cmp: number = DatumGetInt32(multirange_cmp(fcinfo));
  return BoolGetDatum(cmp >= 0);
}

export function multirange_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const cmp: number = DatumGetInt32(multirange_cmp(fcinfo));
  return BoolGetDatum(cmp > 0);
}

// multirange -> range functions

/** Find the smallest range that includes everything in the multirange */
export function range_merge_from_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const mltrngtypoid: Oid = mr.multirangetypid;
  let typcache: TypeCacheEntry = null;
  let result: RangeType = null;
  typcache = multirange_get_typcache(fcinfo, mltrngtypoid);
  if (mr.rangeCount === 0) {
    result = make_empty_range(typcache.rngtype);
  } else if (mr.rangeCount === 1) {
    result = multirange_get_range(typcache.rngtype, mr, 0);
  } else {
    const firstLower = new RangeBound();
    const firstUpper = new RangeBound();
    multirange_get_bounds(typcache.rngtype, mr, 0, firstLower, firstUpper);
    const lastLower = new RangeBound();
    const lastUpper = new RangeBound();
    multirange_get_bounds(typcache.rngtype, mr, (mr.rangeCount - 1) >>> 0, lastLower, lastUpper);
    result = make_range(typcache.rngtype, firstLower, lastUpper, false, null);
  }
  return RangeTypePGetDatum(result);
}

/** Turn multirange into a set of ranges */
export function multirange_unnest(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let fctx: multirange_unnest_fctx = null;
  let oldcontext: MemoryContextData = null;
  // stuff done only on the first call of the function
  if (fcinfo.flinfo.fn_extra === null) {
    let mr: MultirangeType = null;
    // create a function context for cross-call persistence
    funcctx = init_MultiFuncCall(fcinfo);
    // switch to memory context appropriate for multiple function calls
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    // Get the multirange value and detoast if needed.  We can't do this
    // earlier because if we have to detoast, we want the detoasted copy
    // to be in multi_call_memory_ctx, so it will go away when we're done
    // and not before.  (If no detoast happens, we assume the originally
    // passed multirange will stick around till then.)
    mr = DatumGetMultirangeTypeP(fcinfo.args[0].value);
    // allocate memory for user context
    fctx = new multirange_unnest_fctx();
    // initialize state
    fctx.mr = mr;
    fctx.index = 0;
    fctx.typcache = lookup_type_cache(mr.multirangetypid, TYPECACHE_MULTIRANGE_INFO);
    funcctx.user_fctx = fctx;
    MemoryContextSwitchTo(oldcontext);
  }
  // stuff done on every call of the function
  funcctx = per_MultiFuncCall(fcinfo);
  fctx = funcctx.user_fctx;
  if (fctx.index >>> 0 < fctx.mr.rangeCount) {
    let range: RangeType = null;
    range = multirange_get_range(fctx.typcache.rngtype, fctx.mr, fctx.index);
    fctx.index++;
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return RangeTypePGetDatum(range);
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

// Hash support

/** hash a multirange value */
export function hash_multirange(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  let result: number = 1;
  let typcache: TypeCacheEntry = null;
  let scache: TypeCacheEntry = null;
  let range_count: number = 0;
  let i: number = 0;
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  scache = typcache.rngtype.rngelemtype;
  if (scache.hash_proc_finfo.fn_oid === 0) {
    scache = lookup_type_cache(scache.type_id, TYPECACHE_HASH_PROC_FINFO);
    if (scache.hash_proc_finfo.fn_oid === 0) {
      throw ereport(21, $c, 2886, 'hash_multirange')(errcode(52461700), errmsg("could not identify a hash function for type %s", format_type_be(scache.type_id)));
    }
  }
  range_count = mr.rangeCount | 0;
  for (i = 0; i < range_count; i++) {
    const flags: number = mr.$add(MultirangeType.$size + (((mr.rangeCount - 1) >>> 0) * 4)).$u8(i);
    let lower_hash: number = 0;
    let upper_hash: number = 0;
    let range_hash: number = 0;
    const lower = new RangeBound();
    const upper = new RangeBound();
    multirange_get_bounds(typcache.rngtype, mr, i >>> 0, lower, upper);
    if ((flags & 41) === 0) {
      lower_hash = DatumGetUInt32(FunctionCall1Coll(scache.hash_proc_finfo, typcache.rngtype.rng_collation, lower.val));
    } else {
      lower_hash = 0;
    }
    if ((flags & 81) === 0) {
      upper_hash = DatumGetUInt32(FunctionCall1Coll(scache.hash_proc_finfo, typcache.rngtype.rng_collation, upper.val));
    } else {
      upper_hash = 0;
    }
    // Merge hashes of flags and bounds
    range_hash = hash_bytes_uint32(flags);
    range_hash = (range_hash ^ lower_hash) >>> 0;
    range_hash = pg_rotate_left32(range_hash, 1);
    range_hash = (range_hash ^ upper_hash) >>> 0;
    // Use the same approach as hash_array to combine the individual
    // elements' hash values:
    result = (((((result << 5) >>> 0) - result) >>> 0) + range_hash) >>> 0;
  }
  if (!samePtr(mr, MultirangeType.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(mr);
  }
  return UInt32GetDatum(result);
}

/**
 * Returns 64-bit value by hashing a value to a 64-bit value, with a seed.
 * Otherwise, similar to hash_multirange.
 */
export function hash_multirange_extended(fcinfo: FunctionCallInfoBaseData): Datum {
  const mr: MultirangeType = DatumGetMultirangeTypeP(fcinfo.args[0].value);
  const seed: Datum = fcinfo.args[1].value;
  let result: bigint = 1n;
  let typcache: TypeCacheEntry = null;
  let scache: TypeCacheEntry = null;
  let range_count: number = 0;
  let i: number = 0;
  typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
  scache = typcache.rngtype.rngelemtype;
  if (scache.hash_extended_proc_finfo.fn_oid === 0) {
    scache = lookup_type_cache(scache.type_id, TYPECACHE_HASH_EXTENDED_PROC_FINFO);
    if (scache.hash_extended_proc_finfo.fn_oid === 0) {
      throw ereport(21, $c, 2958, 'hash_multirange_extended')(errcode(52461700), errmsg("could not identify a hash function for type %s", format_type_be(scache.type_id)));
    }
  }
  range_count = mr.rangeCount | 0;
  for (i = 0; i < range_count; i++) {
    const flags: number = mr.$add(MultirangeType.$size + (((mr.rangeCount - 1) >>> 0) * 4)).$u8(i);
    let lower_hash: bigint = 0n;
    let upper_hash: bigint = 0n;
    let range_hash: bigint = 0n;
    const lower = new RangeBound();
    const upper = new RangeBound();
    multirange_get_bounds(typcache.rngtype, mr, i >>> 0, lower, upper);
    if ((flags & 41) === 0) {
      lower_hash = DatumGetUInt64(FunctionCall2Coll(scache.hash_extended_proc_finfo, typcache.rngtype.rng_collation, lower.val, seed));
    } else {
      lower_hash = 0n;
    }
    if ((flags & 81) === 0) {
      upper_hash = DatumGetUInt64(FunctionCall2Coll(scache.hash_extended_proc_finfo, typcache.rngtype.rng_collation, upper.val, seed));
    } else {
      upper_hash = 0n;
    }
    // Merge hashes of flags and bounds
    range_hash = DatumGetUInt64(hash_uint32_extended(flags, BigInt.asUintN(64, DatumGetInt64(seed))));
    range_hash = range_hash ^ lower_hash;
    range_hash = BigInt.asUintN(64, range_hash << 1n) & 0xfffffffefffffffen | range_hash >> 31n & 4294967297n;
    range_hash = range_hash ^ upper_hash;
    // Use the same approach as hash_array to combine the individual
    // elements' hash values:
    result = BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, result << 5n) - result) + range_hash);
  }
  if (!samePtr(mr, MultirangeType.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(mr);
  }
  return UInt64GetDatum(result);
}

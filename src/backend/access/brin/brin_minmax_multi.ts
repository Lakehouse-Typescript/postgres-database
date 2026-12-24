// brin_minmax_multi.c
//   Implementation of Multi Min/Max opclass for BRIN
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// Implements a variant of minmax opclass, where the summary is composed of
// multiple smaller intervals. This allows us to handle outliers, which
// usually make the simple minmax opclass inefficient.
//
// Consider for example page range with simple minmax interval [1000,2000],
// and assume a new row gets inserted into the range with value 1000000.
// Due to that the interval gets [1000,1000000]. I.e. the minmax interval
// got 1000x wider and won't be useful to eliminate scan keys between 2001
// and 1000000.
//
// With minmax-multi opclass, we may have [1000,2000] interval initially,
// but after adding the new row we start tracking it as two interval:
//
//   [1000,2000] and [1000000,1000000]
//
// This allows us to still eliminate the page range when the scan keys hit
// the gap between 2000 and 1000000, making it useful in cases when the
// simple minmax opclass gets inefficient.
//
// The number of intervals tracked per page range is somewhat flexible.
// What is restricted is the number of values per page range, and the limit
// is currently 32 (see values_per_range reloption). Collapsed intervals
// (with equal minimum and maximum value) are stored as a single value,
// while regular intervals require two values.
//
// When the number of values gets too high (by adding new values to the
// summary), we merge some of the intervals to free space for more values.
// This is done in a greedy way - we simply pick the two closest intervals,
// merge them, and repeat this until the number of values to store gets
// sufficiently low (below 50% of maximum values), but that is mostly
// arbitrary threshold and may be changed easily).
//
// To pick the closest intervals we use the "distance" support procedure,
// which measures space between two ranges (i.e. the length of an interval).
// The computed value may be an approximation - in the worst case we will
// merge two ranges that are slightly less optimal at that step, but the
// index should still produce correct results.
//
// The compactions (reducing the number of values) is fairly expensive, as
// it requires calling the distance functions, sorting etc. So when building
// the summary, we use a significantly larger buffer, and only enforce the
// exact limit at the very end. This improves performance, and it also helps
// with building better ranges (due to the greedy approach).
//
//
// IDENTIFICATION
//   src/backend/access/brin/brin_minmax_multi.c
import { add_local_int_reloption, init_local_reloptions } from '../common/reloptions.ts';
import { index_getprocid, index_getprocinfo } from '../index/indexam.ts';
import { accumArrayResult, makeArrayResult } from '../../utils/adt/arrayfuncs.ts';
import { byteasend } from '../../utils/adt/bytea.ts';
import { datumCopy } from '../../utils/adt/datum.ts';
import { NumericData, numeric_float8_no_overflow, numeric_is_nan, numeric_sub_safe } from '../../utils/adt/numeric.ts';
import { cstring_to_text, cstring_to_text_with_len } from '../../utils/adt/varlena.ts';
import { getTypeOutputInfo, get_opcode, get_typbyval, get_typlen } from '../../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache4, SysCacheGetAttrNotNull } from '../../utils/cache/syscache.ts';
import { lookup_type_cache } from '../../utils/cache/typcache.ts';
import { errcode, errdetail_internal, errmsg, errmsg_internal } from '../../utils/error/elog.ts';
import { DirectFunctionCall1Coll, FunctionCall1Coll, FunctionCall2Coll, OidOutputFunctionCall, OutputFunctionCall, fmgr_info, fmgr_info_copy, fmgr_info_cxt, get_fn_opclass_options, pg_detoast_datum } from '../../utils/fmgr/fmgr.ts';
import { CurrentMemoryContext, MemoryContextDelete } from '../../utils/mmgr/mcxt.ts';
import { appendStringInfo, appendStringInfoChar, initStringInfo } from '../../../common/stringinfo.ts';
import { BrinOptions } from '../../../include/access/brin.ts';
import { BrinOpcInfo } from '../../../include/access/brin_internal.ts';
import { MaxHeapTuplesPerPage } from '../../../include/access/htup_details.ts';
import { SK_ISNULL } from '../../../include/access/skey.ts';
import { BTEqualStrategyNumber, BTGreaterEqualStrategyNumber, BTGreaterStrategyNumber, BTLessEqualStrategyNumber, BTLessStrategyNumber, BTMaxStrategyNumber } from '../../../include/access/stratnum.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { Anum_pg_amop_amopopr } from '../../../include/catalog/pg_amop_d.ts';
import { ANYARRAYOID, PG_BRIN_MINMAX_MULTI_SUMMARYOID, TEXTOID } from '../../../include/catalog/pg_type_d.ts';
import { AMOPSTRATEGY } from '../../../include/catalog/syscache_ids.ts';
import { USECS_PER_DAY, USECS_PER_SEC } from '../../../include/datatype/timestamp.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import { T_ErrorSaveContext } from '../../../include/nodes/nodes.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumberNoCheck, ItemPointerGetOffsetNumberNoCheck } from '../../../include/storage/itemptr.inline.ts';
import { DatumGetDateADT, DatumGetTimeADT, DatumGetTimeTzADTP } from '../../../include/utils/date.inline.ts';
import { get_float8_infinity } from '../../../include/utils/float.inline.ts';
import { inet_struct } from '../../../include/utils/inet.ts';
import { DatumGetInetPP, DatumGetMacaddr8P, DatumGetMacaddrP } from '../../../include/utils/inet.inline.ts';
import { DatumGetNumeric, NumericGetDatum } from '../../../include/utils/numeric.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { DatumGetLSN } from '../../../include/utils/pg_lsn.inline.ts';
import { DatumGetIntervalP, DatumGetTimestamp } from '../../../include/utils/timestamp.inline.ts';
import { UUID_LEN } from '../../../include/utils/uuid.ts';
import { DatumGetUUIDP } from '../../../include/utils/uuid.inline.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, addrOf, alignDown, alignPtr, allocArray, allocObjs, allocOf, allocSome, allocator, asObj, asView, copyAs, elemAt, memOf, memcpy, newArray, offOf, ptrTo, rawOf, reserve, reserved, samePtr, setArr, subArr, toInt16, zeroArr } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetFloat4, DatumGetFloat8, DatumGetInt16, DatumGetInt32, DatumGetInt64, DatumGetObjectId, DatumGetPointer, Float8GetDatum, ObjectIdGetDatum, SET_VARSIZE, UInt16GetDatum, VARDATA_ANY, VARSIZE_ANY, fetch_att, store_att_byval } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { bsearch_arg, strlen } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, palloc, pfree } from '../../../runtime/memory.ts';
import { pg_qsort, qsort_arg } from '../../../runtime/sort.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { BrinDesc } from '../../../include/access/brin_internal.ts';
import type { BrinValues } from '../../../include/access/brin_tuple.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { local_relopts } from '../../../include/access/reloptions.ts';
import type { ScanKeyData } from '../../../include/access/skey.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { Interval, Timestamp } from '../../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { ArrayBuildState } from '../../../include/utils/array.ts';
import type { DateADT, TimeADT, TimeTzADT } from '../../../include/utils/date.ts';
import type { inet, macaddr, macaddr8 } from '../../../include/utils/inet.ts';
import type { pg_uuid_t } from '../../../include/utils/uuid.ts';

export const MINMAX_BUFFER_LOAD_FACTOR = 0.5;
export const PROCNUM_DISTANCE = 11;
export const PROCNUM_BASE = 11;
export const MINMAX_MULTI_DEFAULT_VALUES_PER_PAGE = 32;

export class MinmaxMultiOpaque extends Struct {
  extra_procinfos: FmgrInfo[] = allocArray(FmgrInfo, 1);
  cached_subtype: Oid = 0;
  strategy_procinfos: FmgrInfo[] = allocArray(FmgrInfo, 5);
  $copy(s: any): void { setArr(this.extra_procinfos, s.extra_procinfos, 1); this.cached_subtype = s.cached_subtype; setArr(this.strategy_procinfos, s.strategy_procinfos, 5); }
  $clear(): void { zeroArr(this.extra_procinfos, "obj", 1, null); this.cached_subtype = 0; zeroArr(this.strategy_procinfos, "obj", 5, null); }
  static at(p: MinmaxMultiOpaque, i: number): MinmaxMultiOpaque { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 296;
  static $layout: Layout = [["extra_procinfos", 0, "obj[]", 1, () => FmgrInfo], ["cached_subtype", 48, "u32", 0], ["strategy_procinfos", 56, "obj[]", 5, () => FmgrInfo]];
}

/** Storage type for BRIN's minmax reloptions */
export class MinMaxMultiOptions extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  /** number of values per range */
  get valuesPerRange(): number { return this.$m.getI32(this.$o + 4); }
  set valuesPerRange(v: number) { this.$m.setI32(this.$o + 4, v); }
  static of(p: any): MinMaxMultiOptions { return p === null || p.constructor === MinMaxMultiOptions ? p : p.$m !== undefined ? new MinMaxMultiOptions(p.$m, p.$o) : asView(MinMaxMultiOptions, p); }
  static at(p: Ptr, i: number): MinMaxMultiOptions { return new MinMaxMultiOptions(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): MinMaxMultiOptions { return new MinMaxMultiOptions(p.$m, p.$o + n); }
  static alloc(n: number = 8): MinMaxMultiOptions { const o = reserve(n); return new MinMaxMultiOptions(reserved, o); }
  static palloc(n: number = 8): MinMaxMultiOptions { const o = allocator.take(allocator.current(), n); return new MinMaxMultiOptions(reserved, o); }
  static $size = 8;
}

/**
 * The summary of minmax-multi indexes has two representations - Ranges for
 * convenient processing, and SerializedRanges for storage in bytea value.
 *
 * The Ranges struct stores the boundary values in a single array, but we
 * treat regular and single-point ranges differently to save space. For
 * regular ranges (with different boundary values) we have to store both
 * the lower and upper bound of the range, while for "single-point ranges"
 * we only need to store a single value.
 *
 * The 'values' array stores boundary values for regular ranges first (there
 * are 2*nranges values to store), and then the nvalues boundary values for
 * single-point ranges. That is, we have (2*nranges + nvalues) boundary
 * values in the array.
 *
 * +-------------------------+----------------------------------+
 * | ranges (2 * nranges of) | single point values (nvalues of) |
 * +-------------------------+----------------------------------+
 *
 * This allows us to quickly add new values, and store outliers without
 * having to widen any of the existing range values.
 *
 * 'nsorted' denotes how many of 'nvalues' in the values[] array are sorted.
 * When nsorted == nvalues, all single point values are sorted.
 *
 * We never store more than maxvalues values (as set by values_per_range
 * reloption). If needed we merge some of the ranges.
 *
 * To minimize palloc overhead, we always allocate the full array with
 * space for maxvalues elements. This should be fine as long as the
 * maxvalues is reasonably small (64 seems fine), which is the case
 * thanks to values_per_range reloption being limited to 256.
 */
export class Ranges extends Struct {
  typid: Oid = 0;
  colloid: Oid = 0;
  attno: AttrNumber = 0;
  cmp: FmgrInfo = null;
  /** number of ranges in the values[] array */
  nranges: number = 0;
  /** number of nvalues which are sorted */
  nsorted: number = 0;
  /** number of point values in values[] array */
  nvalues: number = 0;
  /** number of elements in the values[] array */
  maxvalues: number = 0;
  target_maxvalues: number = 0;
  values: Arr<Datum> = null;
  $copy(s: any): void { this.typid = s.typid; this.colloid = s.colloid; this.attno = s.attno; this.cmp = s.cmp; this.nranges = s.nranges; this.nsorted = s.nsorted; this.nvalues = s.nvalues; this.maxvalues = s.maxvalues; this.target_maxvalues = s.target_maxvalues; }
  $clear(): void { this.typid = 0; this.colloid = 0; this.attno = 0; this.cmp = null; this.nranges = 0; this.nsorted = 0; this.nvalues = 0; this.maxvalues = 0; this.target_maxvalues = 0; }
  static at(p: Ranges, i: number): Ranges { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["typid", 0, "u32", 0], ["colloid", 4, "u32", 0], ["attno", 8, "i16", 0], ["cmp", 16, "ptr", 0], ["nranges", 24, "i32", 0], ["nsorted", 28, "i32", 0], ["nvalues", 32, "i32", 0], ["maxvalues", 36, "i32", 0], ["target_maxvalues", 40, "i32", 0], ["values", 48, "datum[]", -1]];
}

/**
 * On-disk the summary is stored as a bytea value, with a simple header
 * with basic metadata, followed by the boundary values. It has a varlena
 * header, so can be treated as varlena directly.
 *
 * See brin_range_serialize/brin_range_deserialize for serialization details.
 */
export class SerializedRanges extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  get typid(): Oid { return this.$m.getU32(this.$o + 4); }
  set typid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** number of ranges in the array (stored) */
  get nranges(): number { return this.$m.getI32(this.$o + 8); }
  set nranges(v: number) { this.$m.setI32(this.$o + 8, v); }
  /** number of values in the data array (all) */
  get nvalues(): number { return this.$m.getI32(this.$o + 12); }
  set nvalues(v: number) { this.$m.setI32(this.$o + 12, v); }
  /** maximum number of values (reloption) */
  get maxvalues(): number { return this.$m.getI32(this.$o + 16); }
  set maxvalues(v: number) { this.$m.setI32(this.$o + 16, v); }
  data$at(i: number): number { return this.$m.getI8(this.$o + 20 + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + 20 + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o + 20); }
  set data(v: Ptr) { setArr(this.data, v, -1); }
  static of(p: any): SerializedRanges { return p === null || p.constructor === SerializedRanges ? p : p.$m !== undefined ? new SerializedRanges(p.$m, p.$o) : asView(SerializedRanges, p); }
  static at(p: Ptr, i: number): SerializedRanges { return new SerializedRanges(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): SerializedRanges { return new SerializedRanges(p.$m, p.$o + n); }
  static alloc(n: number = 20): SerializedRanges { const o = reserve(n); return new SerializedRanges(reserved, o); }
  static palloc(n: number = 20): SerializedRanges { const o = allocator.take(allocator.current(), n); return new SerializedRanges(reserved, o); }
  static $size = 20;
}

/**
 * Used to represent ranges expanded to make merging and combining easier.
 *
 * Each expanded range is essentially an interval, represented by min/max
 * values, along with a flag whether it's a collapsed range (in which case
 * the min and max values are equal). We have the flag to handle by-ref
 * data types - we can't simply compare the datums, and this saves some
 * calls to the type-specific comparator function.
 */
export class ExpandedRange extends Struct {
  /** lower boundary */
  minval: Datum = 0;
  /** upper boundary */
  maxval: Datum = 0;
  /** true if minval==maxval */
  collapsed: boolean = false;
  $copy(s: any): void { this.minval = s.minval; this.maxval = s.maxval; this.collapsed = s.collapsed; }
  $clear(): void { this.minval = 0; this.maxval = 0; this.collapsed = false; }
  static at(p: ExpandedRange, i: number): ExpandedRange { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["minval", 0, "datum", 0], ["maxval", 8, "datum", 0], ["collapsed", 16, "bool", 0]];
}

/**
 * Represents a distance between two ranges (identified by index into
 * an array of extended ranges).
 */
export class DistanceValue extends Struct {
  index: number = 0;
  value: number = 0;
  $copy(s: any): void { this.index = s.index; this.value = s.value; }
  $clear(): void { this.index = 0; this.value = 0; }
  static at(p: DistanceValue, i: number): DistanceValue { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["index", 0, "i32", 0], ["value", 8, "f64", 0]];
}

export class compare_context extends Struct {
  cmpFn: FmgrInfo = null;
  colloid: Oid = 0;
  $copy(s: any): void { this.cmpFn = s.cmpFn; this.colloid = s.colloid; }
  $clear(): void { this.cmpFn = null; this.colloid = 0; }
  static at(p: compare_context, i: number): compare_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["cmpFn", 0, "ptr", 0], ["colloid", 8, "u32", 0]];
}

/** For error reports. */
const $c = 'brin_minmax_multi.c';

// needed for PGSQL_AF_INET

// Additional SQL level support functions
//
// Procedure numbers must not use values reserved for BRIN itself; see
// brin_internal.h.

// maximum support procs we need

// required, distance between values

// Subtract this from procnum to obtain index in MinmaxMultiOpaque arrays
// (Must be equal to minimum of private procnums).

// Sizing the insert buffer - we use 10x the number of values specified
// in the reloption, but we cap it to 8192 not to get too large. When
// the buffer gets full, we reduce the number of values by half.

// Storage type for BRIN's minmax reloptions

// varlena header (do not touch directly!)

// number of values per range

// The summary of minmax-multi indexes has two representations - Ranges for
// convenient processing, and SerializedRanges for storage in bytea value.
//
// The Ranges struct stores the boundary values in a single array, but we
// treat regular and single-point ranges differently to save space. For
// regular ranges (with different boundary values) we have to store both
// the lower and upper bound of the range, while for "single-point ranges"
// we only need to store a single value.
//
// The 'values' array stores boundary values for regular ranges first (there
// are 2*nranges values to store), and then the nvalues boundary values for
// single-point ranges. That is, we have (2*nranges + nvalues) boundary
// values in the array.
//
// +-------------------------+----------------------------------+
// | ranges (2 * nranges of) | single point values (nvalues of) |
// +-------------------------+----------------------------------+
//
// This allows us to quickly add new values, and store outliers without
// having to widen any of the existing range values.
//
// 'nsorted' denotes how many of 'nvalues' in the values[] array are sorted.
// When nsorted == nvalues, all single point values are sorted.
//
// We never store more than maxvalues values (as set by values_per_range
// reloption). If needed we merge some of the ranges.
//
// To minimize palloc overhead, we always allocate the full array with
// space for maxvalues elements. This should be fine as long as the
// maxvalues is reasonably small (64 seems fine), which is the case
// thanks to values_per_range reloption being limited to 256.

// Cache information that we need quite often.

// (2*nranges + nvalues) <= maxvalues

// number of ranges in the values[] array

// number of nvalues which are sorted

// number of point values in values[] array

// number of elements in the values[] array

// We simply add the values into a large buffer, without any expensive
// steps (sorting, deduplication, ...). The buffer is a multiple of the
// target number of values, so the compaction happens less often,
// amortizing the costs. We keep the actual target and compact to the
// requested number of values at the very end, before serializing to
// on-disk representation.

// requested number of values

// values stored for this range - either raw values, or ranges

// On-disk the summary is stored as a bytea value, with a simple header
// with basic metadata, followed by the boundary values. It has a varlena
// header, so can be treated as varlena directly.
//
// See brin_range_serialize/brin_range_deserialize for serialization details.

// varlena header (do not touch directly!)

// type of values stored in the data array

// (2*nranges + nvalues) <= maxvalues

// number of ranges in the array (stored)

// number of values in the data array (all)

// maximum number of values (reloption)

// contains the actual data

// Used to represent ranges expanded to make merging and combining easier.
//
// Each expanded range is essentially an interval, represented by min/max
// values, along with a flag whether it's a collapsed range (in which case
// the min and max values are equal). We have the flag to handle by-ref
// data types - we can't simply compare the datums, and this saves some
// calls to the type-specific comparator function.

// lower boundary

// upper boundary

// true if minval==maxval

// Represents a distance between two ranges (identified by index into
// an array of extended ranges).

// Cache for support and strategy procedures.

/** Comprehensive check of the Ranges structure. */
export function AssertCheckRanges(ranges: Ranges, cmpFn: FmgrInfo, colloid: Oid): void {

}

/**
 * Check that the expanded ranges (built when reducing the number of ranges
 * by combining some of them) are correctly sorted and do not overlap.
 */
export function AssertCheckExpandedRanges(bdesc: BrinDesc, colloid: Oid, attno: AttrNumber, attr: FormData_pg_attribute, ranges: ExpandedRange, nranges: number): void {

}

/**
 * minmax_multi_init
 *     Initialize the deserialized range list, allocate all the memory.
 *
 * This is only in-memory representation of the ranges, so we allocate
 * enough space for the maximum number of values (so as not to have to do
 * repallocs as the ranges grow).
 */
export function minmax_multi_init(maxvalues: number): Ranges {
  let len: number = 0;
  let ranges: Ranges = null;
  len = 48 /* values */; // fixed header
  len += maxvalues * 8; // Datum values
  ranges = allocSome(Ranges, len);
  ranges.maxvalues = maxvalues;
  return ranges;
}

/**
 * range_deduplicate_values
 *   Deduplicate the part with values in the simple points.
 *
 * This is meant to be a cheaper way of reducing the size of the ranges. It
 * does not touch the ranges, and only sorts the other values - it does not
 * call the distance functions, which may be quite expensive, etc.
 *
 * We do know the values are not duplicate with the ranges, because we check
 * that before adding a new value. Same for the sorted part of values.
 */
export function range_deduplicate_values(range: Ranges): void {
  let i: number = 0;
  let n: number = 0;
  let start: number = 0;
  // If there are no unsorted values, we're done (this probably can't
  // happen, as we're adding values to unsorted part).
  if (range.nsorted === range.nvalues) {
    return;
  }
  const cxt = new compare_context();
  // sort the values
  cxt.colloid = range.colloid;
  cxt.cmpFn = range.cmp;
  // the values start right after the ranges (which are always sorted)
  start = 2 * range.nranges;
  // XXX This might do a merge sort, to leverage that the first part of the
  // array is already sorted. If the sorted part is large, it might be quite
  // a bit faster.
  qsort_arg(subArr(range.values, start), range.nvalues, 8, compare_values, cxt);
  n = 1;
  for (i = 1; i < range.nvalues; i++) {
    // same as preceding value, so store it
    if (compare_values(subArr(range.values, start + i - 1), subArr(range.values, start + i), cxt) === 0) {
      continue;
    }
    range.values[start + n] = range.values[start + i];
    n++;
  }
  // now all the values are sorted
  range.nvalues = n;
  range.nsorted = n;
  AssertCheckRanges(range, range.cmp, range.colloid);
}

/**
 * brin_range_serialize
 *   Serialize the in-memory representation into a compact varlena value.
 *
 * Simply copy the header and then also the individual values, as stored
 * in the in-memory value array.
 */
export function brin_range_serialize(range: Ranges): SerializedRanges {
  let $tmp: Ptr;
  let len: number = 0;
  let nvalues: number = 0;
  let serialized: SerializedRanges = null;
  let typid: Oid = 0;
  let typlen: number = 0;
  let typbyval: boolean = false;
  let ptr$: Mem = null, ptr = 0;
  // simple sanity checks
  // at this point the range should be compacted to the target size
  // range boundaries are always sorted
  // deduplicate values, if there's unsorted part
  range_deduplicate_values(range);
  // see how many Datum values we actually have
  nvalues = 2 * range.nranges + range.nvalues;
  typid = range.typid;
  typbyval = get_typbyval(typid);
  typlen = get_typlen(typid);
  // header is always needed
  len = 20 /* data */;
  // The space needed depends on data type - for fixed-length data types
  // (by-value and some by-reference) it's pretty simple, just multiply
  // (attlen * nvalues) and we're done. For variable-length by-reference
  // types we need to actually walk all the values and sum the lengths.
  if (typlen === -1) {
    // varlena
    let i: number = 0;
    for (i = 0; i < nvalues; i++) {
      len += VARSIZE_ANY(DatumGetPointer(range.values[i]));
    }
  } else if (typlen === -2) {
    // cstring
    let i: number = 0;
    for (i = 0; i < nvalues; i++) {
      // don't forget to include the null terminator ;-)
      len += strlen(DatumGetCString(range.values[i])) + 1;
    }
  } else {
    // fixed-length types (even by-reference)
    len += nvalues * typlen;
  }
  // Allocate the serialized object, copy the basic information. The
  // serialized object is a varlena, so update the header.
  serialized = SerializedRanges.palloc(len);
  SET_VARSIZE(serialized, len);
  serialized.typid = typid;
  serialized.nranges = range.nranges;
  serialized.nvalues = range.nvalues;
  serialized.maxvalues = range.target_maxvalues;
  // And now copy also the boundary values (like the length calculation this
  // depends on the particular data type).
  ptr$ = memOf($tmp = serialized.data), ptr = offOf($tmp); // start of the serialized data
  for (let i: number = 0; i < nvalues; i++) {
    if (typbyval) { // simple by-value data types
      const tmp: Datum[] = [0];
      // For byval types, we need to copy just the significant bytes -
      // we can't use memcpy directly, as that assumes little-endian
      // behavior.  store_att_byval does almost what we need, but it
      // requires a properly aligned buffer - the output buffer does not
      // guarantee that. So we simply use a local Datum variable (which
      // guarantees proper alignment), and then copy the value from it.
      store_att_byval(ptrTo(ptr$, ptr), range.values[i], typlen);
      ptr += typlen;
    } else if (typlen > 0) {
      // fixed-length by-ref types
      copyAs(ptrTo(ptr$, ptr), "mem", DatumGetPointer(range.values[i]), "any", typlen);
      ptr += typlen;
    } else if (typlen === -1) {
      // varlena
      const tmp: number = VARSIZE_ANY(DatumGetPointer(range.values[i])) | 0;
      copyAs(ptrTo(ptr$, ptr), "mem", DatumGetPointer(range.values[i]), "any", tmp);
      ptr += tmp;
    } else if (typlen === -2) {
      // cstring
      const tmp: number = strlen(DatumGetCString(range.values[i])) + 1 | 0;
      memcpy(ptrTo(ptr$, ptr), DatumGetCString(range.values[i]), tmp);
      ptr += tmp;
    }
    // make sure we haven't overflown the buffer end
  }
  // exact size
  return serialized;
}

/**
 * brin_range_deserialize
 *   Deserialize a compact varlena value into the in-memory representation.
 *
 * Simply copy the header and then also the individual values, as stored
 * in the in-memory value array.
 */
export function brin_range_deserialize(maxvalues: number, serialized: SerializedRanges): Ranges {
  let $tmp: Ptr;
  let i: number = 0;
  let nvalues: number = 0;
  let ptr$: Mem = null, ptr = 0;
  let dataptr$: Mem = null, dataptr = 0;
  let typbyval: boolean = false;
  let typlen: number = 0;
  let datalen: number = 0;
  let range: Ranges = null;
  nvalues = 2 * serialized.nranges + serialized.nvalues;
  range = minmax_multi_init(maxvalues);
  // copy the header info
  range.nranges = serialized.nranges;
  range.nvalues = serialized.nvalues;
  range.nsorted = serialized.nvalues;
  range.maxvalues = maxvalues;
  range.target_maxvalues = serialized.maxvalues;
  range.typid = serialized.typid;
  typbyval = get_typbyval(serialized.typid);
  typlen = get_typlen(serialized.typid);
  // And now deconstruct the values into Datum array. We have to copy the
  // data because the serialized representation ignores alignment, and we
  // don't want to rely on it being kept around anyway.
  ptr$ = memOf($tmp = serialized.data), ptr = offOf($tmp);
  // We don't want to allocate many pieces, so we just allocate everything
  // in one chunk. How much space will we need?
  //
  // XXX We don't need to copy simple by-value data types.
  datalen = 0;
  dataptr$ = null, dataptr = 0;
  for (i = 0; i < nvalues && !typbyval; i++) {
    if (typlen > 0) {
      // fixed-length by-ref types
      datalen += alignDown(typlen + 7, 8);
    } else if (typlen === -1) {
      // varlena
      datalen += alignDown(VARSIZE_ANY(ptrTo(ptr$, ptr)) + 7, 8);
      ptr += VARSIZE_ANY(ptrTo(ptr$, ptr));
    } else if (typlen === -2) {
      // cstring
      const slen: number = strlen(ptrTo(ptr$, ptr)) + 1;
      datalen += alignDown(slen + 7, 8);
      ptr += slen;
    }
  }
  if (datalen > 0) {
    dataptr$ = memOf($tmp = palloc(datalen)), dataptr = offOf($tmp);
  }
  // Restore the source pointer (might have been modified when calculating
  // the space we need to allocate).
  ptr$ = memOf($tmp = serialized.data), ptr = offOf($tmp);
  for (i = 0; i < nvalues; i++) {
    if (typbyval) { // simple by-value data types
      const v: Datum[] = [0];
      range.values[i] = fetch_att(ptrTo(ptr$, ptr), true, typlen);
      ptr += typlen;
    } else if (typlen > 0) {
      // fixed-length by-ref types
      range.values[i] = ptrTo(dataptr$, dataptr) ?? 0;
      memcpy(ptrTo(dataptr$, dataptr), ptrTo(ptr$, ptr), typlen);
      dataptr += alignDown(typlen + 7, 8);
      ptr += typlen;
    } else if (typlen === -1) {
      // varlena
      range.values[i] = ptrTo(dataptr$, dataptr) ?? 0;
      memcpy(ptrTo(dataptr$, dataptr), ptrTo(ptr$, ptr), VARSIZE_ANY(ptrTo(ptr$, ptr)));
      dataptr += alignDown(VARSIZE_ANY(ptrTo(ptr$, ptr)) + 7, 8);
      ptr += VARSIZE_ANY(ptrTo(ptr$, ptr));
    } else if (typlen === -2) {
      // cstring
      const slen: number = strlen(ptrTo(ptr$, ptr)) + 1;
      range.values[i] = ptrTo(dataptr$, dataptr) ?? 0;
      memcpy(ptrTo(dataptr$, dataptr), ptrTo(ptr$, ptr), slen);
      dataptr += alignDown(slen + 7, 8);
      ptr += slen;
    }
    // make sure we haven't overflown the buffer end
  }
  // should have consumed the whole input value exactly
  // return the deserialized value
  return range;
}

/**
 * compare_expanded_ranges
 *   Compare the expanded ranges - first by minimum, then by maximum.
 *
 * We do guarantee that ranges in a single Ranges object do not overlap, so it
 * may seem strange that we don't order just by minimum. But when merging two
 * Ranges (which happens in the union function), the ranges may in fact
 * overlap. So we do compare both.
 */
export function compare_expanded_ranges(a: any, b: any, arg: any): number {
  const ra: ExpandedRange = a;
  const rb: ExpandedRange = b;
  let r: Datum = 0;
  const cxt: compare_context = arg;
  // first compare minvals
  r = FunctionCall2Coll(cxt.cmpFn, cxt.colloid, ra.minval, rb.minval);
  if (DatumGetBool(r)) {
    return -1;
  }
  r = FunctionCall2Coll(cxt.cmpFn, cxt.colloid, rb.minval, ra.minval);
  if (DatumGetBool(r)) {
    return 1;
  }
  // then compare maxvals
  r = FunctionCall2Coll(cxt.cmpFn, cxt.colloid, ra.maxval, rb.maxval);
  if (DatumGetBool(r)) {
    return -1;
  }
  r = FunctionCall2Coll(cxt.cmpFn, cxt.colloid, rb.maxval, ra.maxval);
  if (DatumGetBool(r)) {
    return 1;
  }
  return 0;
}

/**
 * compare_values
 *   Compare the values.
 */
export function compare_values(a: any, b: any, arg: any): number {
  const da: Arr<Datum> = a;
  const db: Arr<Datum> = b;
  let r: Datum = 0;
  const cxt: compare_context = arg;
  r = FunctionCall2Coll(cxt.cmpFn, cxt.colloid, da[0], db[0]);
  if (DatumGetBool(r)) {
    return -1;
  }
  r = FunctionCall2Coll(cxt.cmpFn, cxt.colloid, db[0], da[0]);
  if (DatumGetBool(r)) {
    return 1;
  }
  return 0;
}

/** Check if the new value matches one of the existing ranges. */
export function has_matching_range(bdesc: BrinDesc, colloid: Oid, ranges: Ranges, newval: Datum, attno: AttrNumber, typid: Oid): boolean {
  let compar: Datum = 0;
  let minvalue: Datum = 0;
  let maxvalue: Datum = 0;
  let cmpLessFn: FmgrInfo = null;
  let cmpGreaterFn: FmgrInfo = null;
  // binary search on ranges
  let start: number = 0;
  let end: number = 0;
  if (ranges.nranges === 0) {
    return false;
  }
  minvalue = ranges.values[0];
  maxvalue = ranges.values[2 * ranges.nranges - 1];
  // Otherwise, need to compare the new value with boundaries of all the
  // ranges. First check if it's less than the absolute minimum, which is
  // the first value in the array.
  cmpLessFn = minmax_multi_get_strategy_procinfo(bdesc, attno & 0xffff, typid, BTLessStrategyNumber);
  compar = FunctionCall2Coll(cmpLessFn, colloid, newval, minvalue);
  // smaller than the smallest value in the range list
  if (DatumGetBool(compar)) {
    return false;
  }
  // And now compare it to the existing maximum (last value in the data
  // array). But only if we haven't already ruled out a possible match in
  // the minvalue check.
  cmpGreaterFn = minmax_multi_get_strategy_procinfo(bdesc, attno & 0xffff, typid, BTGreaterStrategyNumber);
  compar = FunctionCall2Coll(cmpGreaterFn, colloid, newval, maxvalue);
  if (DatumGetBool(compar)) {
    return false;
  }
  // So we know it's in the general min/max, the question is whether it
  // falls in one of the ranges or gaps. We'll do a binary search on
  // individual ranges - for each range we check equality (value falls into
  // the range), and then check ranges either above or below the current
  // range.
  start = 0; // first range
  end = ranges.nranges - 1; // last range
  while (true) {
    const midpoint: number = Math.trunc((start + end) / 2);
    // this means we ran out of ranges in the last step
    if (start > end) {
      return false;
    }
    // copy the min/max values from the ranges
    minvalue = ranges.values[2 * midpoint];
    maxvalue = ranges.values[2 * midpoint + 1];
    // Is the value smaller than the minval? If yes, we'll recurse to the
    // left side of range array.
    compar = FunctionCall2Coll(cmpLessFn, colloid, newval, minvalue);
    // smaller than the smallest value in this range
    if (DatumGetBool(compar)) {
      end = midpoint - 1;
      continue;
    }
    // Is the value greater than the minval? If yes, we'll recurse to the
    // right side of range array.
    compar = FunctionCall2Coll(cmpGreaterFn, colloid, newval, maxvalue);
    // larger than the largest value in this range
    if (DatumGetBool(compar)) {
      start = midpoint + 1;
      continue;
    }
    // hey, we found a matching range
    return true;
  }
  return false;
}

/**
 * range_contains_value
 *     See if the new value is already contained in the range list.
 *
 * We first inspect the list of intervals. We use a small trick - we check
 * the value against min/max of the whole range (min of the first interval,
 * max of the last one) first, and only inspect the individual intervals if
 * this passes.
 *
 * If the value matches none of the intervals, we check the exact values.
 * We simply loop through them and invoke equality operator on them.
 *
 * The last parameter (full) determines whether we need to search all the
 * values, including the unsorted part. With full=false, the unsorted part
 * is not searched, which may produce false negatives and duplicate values
 * (in the unsorted part only), but when we're building the range that's
 * fine - we'll deduplicate before serialization, and it can only happen
 * if there already are unsorted values (so it was already modified).
 *
 * Serialized ranges don't have any unsorted values, so this can't cause
 * false negatives during querying.
 */
export function range_contains_value(bdesc: BrinDesc, colloid: Oid, attno: AttrNumber, attr: FormData_pg_attribute, ranges: Ranges, newval_in: Datum, full: boolean): boolean {
  const newval = [newval_in];
  let i: number = 0;
  let cmpEqualFn: FmgrInfo = null;
  const typid: Oid = attr.atttypid;
  // First inspect the ranges, if there are any. We first check the whole
  // range, and only when there's still a chance of getting a match we
  // inspect the individual ranges.
  if (has_matching_range(bdesc, colloid, ranges, newval[0], attno, typid)) {
    return true;
  }
  cmpEqualFn = minmax_multi_get_strategy_procinfo(bdesc, attno & 0xffff, typid, BTEqualStrategyNumber);
  // There is no matching range, so let's inspect the sorted values.
  //
  // We do a sequential search for small numbers of values, and binary
  // search once we have more than 16 values. This threshold is somewhat
  // arbitrary, as it depends on how expensive the comparison function is.
  //
  // XXX If we use the threshold here, maybe we should do the same thing in
  // has_matching_range? Or maybe we should do the bin search all the time?
  //
  // XXX We could use the same optimization as for ranges, to check if the
  // value is between min/max, to maybe rule out all sorted values without
  // having to inspect all of them.
  if (ranges.nsorted >= 16) {
    const cxt = new compare_context();
    cxt.colloid = ranges.colloid;
    cxt.cmpFn = ranges.cmp;
    if (bsearch_arg(newval, subArr(ranges.values, 2 * ranges.nranges), ranges.nsorted, 8, compare_values, cxt) !== null) {
      return true;
    }
  } else {
    for (i = 2 * ranges.nranges; i < 2 * ranges.nranges + ranges.nsorted; i++) {
      let compar: Datum = 0;
      compar = FunctionCall2Coll(cmpEqualFn, colloid, newval[0], ranges.values[i]);
      // found an exact match
      if (DatumGetBool(compar)) {
        return true;
      }
    }
  }
  // If not asked to inspect the unsorted part, we're done.
  if (!full) {
    return false;
  }
  // Inspect the unsorted part.
  for (i = 2 * ranges.nranges + ranges.nsorted; i < 2 * ranges.nranges + ranges.nvalues; i++) {
    let compar: Datum = 0;
    compar = FunctionCall2Coll(cmpEqualFn, colloid, newval[0], ranges.values[i]);
    // found an exact match
    if (DatumGetBool(compar)) {
      return true;
    }
  }
  // the value is not covered by this BRIN tuple
  return false;
}

/**
 * Expand ranges from Ranges into ExpandedRange array. This expects the
 * eranges to be pre-allocated and with the correct size - there needs to be
 * (nranges + nvalues) elements.
 *
 * The order of expanded ranges is arbitrary. We do expand the ranges first,
 * and this part is sorted. But then we expand the values, and this part may
 * be unsorted.
 */
export function fill_expanded_ranges(eranges: ExpandedRange, neranges: number, ranges: Ranges): void {
  let idx: number = 0;
  let i: number = 0;
  // Check that the output array has the right size.
  idx = 0;
  for (i = 0; i < ranges.nranges; i++) {
    ExpandedRange.at(eranges, idx).minval = ranges.values[2 * i];
    ExpandedRange.at(eranges, idx).maxval = ranges.values[2 * i + 1];
    ExpandedRange.at(eranges, idx).collapsed = false;
    idx++;
  }
  for (i = 0; i < ranges.nvalues; i++) {
    ExpandedRange.at(eranges, idx).minval = ranges.values[2 * ranges.nranges + i];
    ExpandedRange.at(eranges, idx).maxval = ranges.values[2 * ranges.nranges + i];
    ExpandedRange.at(eranges, idx).collapsed = true;
    idx++;
  }
  // Did we produce the expected number of elements?
  return;
}

/**
 * Sort and deduplicate expanded ranges.
 *
 * The ranges may be deduplicated - we're simply appending values, without
 * checking for duplicates etc. So maybe the deduplication will reduce the
 * number of ranges enough, and we won't have to compute the distances etc.
 *
 * Returns the number of expanded ranges.
 */
export function sort_expanded_ranges(cmp: FmgrInfo, colloid: Oid, eranges: ExpandedRange, neranges: number): number {
  let n: number = 0;
  let i: number = 0;
  const cxt = new compare_context();
  // sort the values
  cxt.colloid = colloid;
  cxt.cmpFn = cmp;
  // XXX We do qsort on all the values, but we could also leverage the fact
  // that some of the input data is already sorted (all the ranges and maybe
  // some of the points) and do merge sort.
  qsort_arg(eranges, neranges, ExpandedRange.$size, compare_expanded_ranges, cxt);
  // Deduplicate the ranges - simply compare each range to the preceding
  // one, and skip the duplicate ones.
  n = 1;
  for (i = 1; i < neranges; i++) {
    // if the current range is equal to the preceding one, do nothing
    if (compare_expanded_ranges(ExpandedRange.at(eranges, i - 1), ExpandedRange.at(eranges, i), cxt) === 0) {
      continue;
    }
    // otherwise, copy it to n-th place (if not already there)
    if (i !== n) {
      (ExpandedRange.at(eranges, n)).$set(ExpandedRange.at(eranges, i));
    }
    n++;
  }
  return n;
}

/**
 * When combining multiple Range values (in union function), some of the
 * ranges may overlap. We simply merge the overlapping ranges to fix that.
 *
 * XXX This assumes the expanded ranges were previously sorted (by minval
 * and then maxval). We leverage this when detecting overlap.
 */
export function merge_overlapping_ranges(cmp: FmgrInfo, colloid: Oid, eranges: ExpandedRange, neranges: number): number {
  let idx: number = 0;
  // Merge ranges (idx) and (idx+1) if they overlap.
  idx = 0;
  while (idx < neranges - 1) {
    let r: Datum = 0;
    // comparing [?,maxval] vs. [minval,?] - the ranges overlap if (minval
    // < maxval)
    r = FunctionCall2Coll(cmp, colloid, ExpandedRange.at(eranges, idx).maxval, ExpandedRange.at(eranges, idx + 1).minval);
    // Nope, maxval < minval, so no overlap. And we know the ranges are
    // ordered, so there are no more overlaps, because all the remaining
    // ranges have greater or equal minval.
    if (DatumGetBool(r)) {
      // proceed to the next range
      idx += 1;
      continue;
    }
    // So ranges 'idx' and 'idx+1' do overlap, but we don't know if
    // 'idx+1' is contained in 'idx', or if they overlap only partially.
    // So compare the upper bounds and keep the larger one.
    r = FunctionCall2Coll(cmp, colloid, ExpandedRange.at(eranges, idx).maxval, ExpandedRange.at(eranges, idx + 1).maxval);
    if (DatumGetBool(r)) {
      ExpandedRange.at(eranges, idx).maxval = ExpandedRange.at(eranges, idx + 1).maxval;
    }
    // The range certainly is no longer collapsed (irrespectively of the
    // previous state).
    ExpandedRange.at(eranges, idx).collapsed = false;
    // Now get rid of the (idx+1) range entirely by shifting the remaining
    // ranges by 1. There are neranges elements, and we need to move
    // elements from (idx+2). That means the number of elements to move is
    // [ncranges - (idx+2)].
    copyAs(ExpandedRange.at(eranges, idx + 1), "obj", ExpandedRange.at(eranges, idx + 2), "obj", (neranges - (idx + 2)) * ExpandedRange.$size);
    // Decrease the number of ranges, and repeat (with the same range, as
    // it might overlap with additional ranges thanks to the merge).
    neranges--;
  }
  return neranges;
}

/**
 * Simple comparator for distance values, comparing the double value.
 * This is intentionally sorting the distances in descending order, i.e.
 * the longer gaps will be at the front.
 */
export function compare_distances(a: any, b: any): number {
  const da: DistanceValue = a;
  const db: DistanceValue = b;
  if (da.value < db.value) {
    return 1;
  } else if (da.value > db.value) {
    return -1;
  }
  return 0;
}

/**
 * Given an array of expanded ranges, compute size of the gaps between each
 * range.  For neranges there are (neranges-1) gaps.
 *
 * We simply call the "distance" function to compute the (max-min) for pairs
 * of consecutive ranges. The function may be fairly expensive, so we do that
 * just once (and then use it to pick as many ranges to merge as possible).
 *
 * See reduce_expanded_ranges for details.
 */
export function build_distances(distanceFn: FmgrInfo, colloid: Oid, eranges: ExpandedRange, neranges: number): DistanceValue {
  let i: number = 0;
  let ndistances: number = 0;
  let distances: DistanceValue = null;
  // If there's only a single range, there's no distance to calculate.
  if (neranges === 1) {
    return null;
  }
  ndistances = neranges - 1;
  distances = allocObjs(DistanceValue, ndistances);
  // Walk through the ranges once and compute the distance between the
  // ranges so that we can sort them once.
  for (i = 0; i < ndistances; i++) {
    let a1: Datum = 0;
    let a2: Datum = 0;
    let r: Datum = 0;
    a1 = ExpandedRange.at(eranges, i).maxval;
    a2 = ExpandedRange.at(eranges, i + 1).minval;
    // compute length of the gap (between max/min)
    r = FunctionCall2Coll(distanceFn, colloid, a1, a2);
    // remember the index of the gap the distance is for
    DistanceValue.at(distances, i).index = i;
    DistanceValue.at(distances, i).value = DatumGetFloat8(r);
  }
  // Sort the distances in descending order, so that the longest gaps are at
  // the front.
  pg_qsort(distances, ndistances, DistanceValue.$size, compare_distances);
  return distances;
}

/**
 * Builds expanded ranges for the existing ranges (and single-point ranges),
 * and also the new value (which did not fit into the array).  This expanded
 * representation makes the processing a bit easier, as it allows handling
 * ranges and points the same way.
 *
 * We sort and deduplicate the expanded ranges - this is necessary, because
 * the points may be unsorted. And moreover the two parts (ranges and
 * points) are sorted on their own.
 */
export function build_expanded_ranges(cmp: FmgrInfo, colloid: Oid, ranges: Ranges, nranges: Arr<number>): ExpandedRange {
  let neranges: number = 0;
  let eranges: ExpandedRange = null;
  // both ranges and points are expanded into a separate element
  neranges = ranges.nranges + ranges.nvalues;
  eranges = allocObjs(ExpandedRange, neranges);
  // fill the expanded ranges
  fill_expanded_ranges(eranges, neranges, ranges);
  // sort and deduplicate the expanded ranges
  neranges = sort_expanded_ranges(cmp, colloid, eranges, neranges);
  // remember how many ranges we built
  nranges[0] = neranges;
  return eranges;
}

/**
 * reduce_expanded_ranges
 *   reduce the ranges until the number of values is low enough
 *
 * Combines ranges until the number of boundary values drops below the
 * threshold specified by max_values. This happens by merging enough
 * ranges by the distance between them.
 *
 * Returns the number of result ranges.
 *
 * We simply use the global min/max and then add boundaries for enough
 * largest gaps. Each gap adds 2 values, so we simply use (target/2-1)
 * distances. Then we simply sort all the values - each two values are
 * a boundary of a range (possibly collapsed).
 *
 * XXX Some of the ranges may be collapsed (i.e. the min/max values are
 * equal), but we ignore that for now. We could repeat the process,
 * adding a couple more gaps recursively.
 *
 * XXX The ranges to merge are selected solely using the distance. But
 * that may not be the best strategy, for example when multiple gaps
 * are of equal (or very similar) length.
 *
 * Consider for example points 1, 2, 3, .., 64, which have gaps of the
 * same length 1 of course. In that case, we tend to pick the first
 * gap of that length, which leads to this:
 *
 *    step 1:  [1, 2], 3, 4, 5, .., 64
 *    step 2:  [1, 3], 4, 5,    .., 64
 *    step 3:  [1, 4], 5,       .., 64
 *    ...
 *
 * So in the end we'll have one "large" range and multiple small points.
 * That may be fine, but it seems a bit strange and non-optimal. Maybe
 * we should consider other things when picking ranges to merge - e.g.
 * length of the ranges? Or perhaps randomize the choice of ranges, with
 * probability inversely proportional to the distance (the gap lengths
 * may be very close, but not exactly the same).
 *
 * XXX Or maybe we could just handle this by using random value as a
 * tie-break, or by adding random noise to the actual distance.
 */
export function reduce_expanded_ranges(eranges: ExpandedRange, neranges: number, distances: DistanceValue, max_values: number, cmp: FmgrInfo, colloid: Oid): number {
  let i: number = 0;
  let nvalues: number = 0;
  let values: Arr<Datum> = null;
  // total number of gaps between ranges
  const ndistances: number = neranges - 1;
  // number of gaps to keep
  const keep: number = Math.trunc(max_values / 2) - 1;
  // Maybe we have a sufficiently low number of ranges already?
  //
  // XXX This should happen before we actually do the expensive stuff like
  // sorting, so maybe this should be just an assert.
  if (keep >= ndistances) {
    return neranges;
  }
  const cxt = new compare_context();
  // sort the values
  cxt.colloid = colloid;
  cxt.cmpFn = cmp;
  // allocate space for the boundary values
  nvalues = 0;
  values = newArray<Datum>(max_values, 0);
  // add the global min/max values, from the first/last range
  values[nvalues++] = eranges.minval;
  values[nvalues++] = ExpandedRange.at(eranges, neranges - 1).maxval;
  // add boundary values for enough gaps
  for (i = 0; i < keep; i++) {
    // index of the gap between (index) and (index+1) ranges
    const index: number = DistanceValue.at(distances, i).index;
    // add max from the preceding range, minval from the next one
    values[nvalues++] = ExpandedRange.at(eranges, index).maxval;
    values[nvalues++] = ExpandedRange.at(eranges, index + 1).minval;
  }
  // We should have an even number of range values.
  // Sort the values using the comparator function, and form ranges from the
  // sorted result.
  qsort_arg(values, nvalues, 8, compare_values, cxt);
  // We have nvalues boundary values, which means nvalues/2 ranges.
  for (i = 0; i < Math.trunc(nvalues / 2); i++) {
    ExpandedRange.at(eranges, i).minval = values[2 * i];
    ExpandedRange.at(eranges, i).maxval = values[2 * i + 1];
    // if the boundary values are the same, it's a collapsed range
    ExpandedRange.at(eranges, i).collapsed = compare_values(subArr(values, 2 * i), subArr(values, 2 * i + 1), cxt) === 0;
  }
  return Math.trunc(nvalues / 2);
}

/**
 * Store the boundary values from ExpandedRanges back into 'ranges' (using
 * only the minimal number of values needed).
 */
export function store_expanded_ranges(ranges: Ranges, eranges: ExpandedRange, neranges: number): void {
  let i: number = 0;
  let idx: number = 0;
  // first copy in the regular ranges
  ranges.nranges = 0;
  for (i = 0; i < neranges; i++) {
    if (!ExpandedRange.at(eranges, i).collapsed) {
      ranges.values[idx++] = ExpandedRange.at(eranges, i).minval;
      ranges.values[idx++] = ExpandedRange.at(eranges, i).maxval;
      ranges.nranges++;
    }
  }
  // now copy in the collapsed ones
  ranges.nvalues = 0;
  for (i = 0; i < neranges; i++) {
    if (ExpandedRange.at(eranges, i).collapsed) {
      ranges.values[idx++] = ExpandedRange.at(eranges, i).minval;
      ranges.nvalues++;
    }
  }
  // all the values are sorted
  ranges.nsorted = ranges.nvalues;
}

/**
 * Consider freeing space in the ranges. Checks if there's space for at least
 * one new value, and performs compaction if needed.
 *
 * Returns true if the value was actually modified.
 */
export function ensure_free_space_in_buffer(bdesc: BrinDesc, colloid: Oid, attno: AttrNumber, attr: FormData_pg_attribute, range: Ranges): boolean {
  let ctx: MemoryContextData = null;
  let oldctx: MemoryContextData = null;
  let cmpFn: FmgrInfo = null;
  let distanceFn: FmgrInfo = null;
  // expanded ranges
  let eranges: ExpandedRange = null;
  const neranges = [0];
  let distances: DistanceValue = null;
  // If there is free space in the buffer, we're done without having to
  // modify anything.
  if (2 * range.nranges + range.nvalues < range.maxvalues) {
    return false;
  }
  // we'll certainly need the comparator, so just look it up now
  cmpFn = minmax_multi_get_strategy_procinfo(bdesc, attno & 0xffff, attr.atttypid, BTLessStrategyNumber);
  // deduplicate values, if there's an unsorted part
  range_deduplicate_values(range);
  // Did we reduce enough free space by just the deduplication?
  //
  // We don't simply check against range->maxvalues again. The deduplication
  // might have freed very little space (e.g. just one value), forcing us to
  // do deduplication very often. In that case, it's better to do the
  // compaction and reduce more space.
  if (2 * range.nranges + range.nvalues <= range.maxvalues * MINMAX_BUFFER_LOAD_FACTOR) {
    return true;
  }
  // We need to combine some of the existing ranges, to reduce the number of
  // values we have to store.
  //
  // The distanceFn calls (which may internally call e.g. numeric_le) may
  // allocate quite a bit of memory, and we must not leak it (we might have
  // to do this repeatedly, even for a single BRIN page range). Otherwise
  // we'd have problems e.g. when building new indexes. So we use a memory
  // context and make sure we free the memory at the end (so if we call the
  // distance function many times, it might be an issue, but meh).
  ctx = AllocSetContextCreateInternal(CurrentMemoryContext, $("minmax-multi context"), 0, 8192, 8388608);
  oldctx = MemoryContextSwitchTo(ctx);
  // build the expanded ranges
  eranges = build_expanded_ranges(cmpFn, colloid, range, neranges);
  // Is the expanded representation of ranges correct?
  AssertCheckExpandedRanges(bdesc, colloid, attno, attr, eranges, neranges[0]);
  // and we'll also need the 'distance' procedure
  distanceFn = minmax_multi_get_procinfo(bdesc, attno & 0xffff, PROCNUM_DISTANCE);
  // build array of gap distances and sort them in ascending order
  distances = build_distances(distanceFn, colloid, eranges, neranges[0]);
  // Combine ranges until we release at least 50% of the space. This
  // threshold is somewhat arbitrary, perhaps needs tuning. We must not use
  // too low or high value.
  neranges[0] = reduce_expanded_ranges(eranges, neranges[0], distances, Math.trunc(range.maxvalues * MINMAX_BUFFER_LOAD_FACTOR), cmpFn, colloid);
  // Is the result of reducing expanded ranges correct?
  AssertCheckExpandedRanges(bdesc, colloid, attno, attr, eranges, neranges[0]);
  // Make sure we've sufficiently reduced the number of ranges.
  // decompose the expanded ranges into regular ranges and single values
  store_expanded_ranges(range, eranges, neranges[0]);
  MemoryContextSwitchTo(oldctx);
  MemoryContextDelete(ctx);
  // Did we break the ranges somehow?
  AssertCheckRanges(range, cmpFn, colloid);
  return true;
}

/**
 * range_add_value
 *     Add the new value to the minmax-multi range.
 */
export function range_add_value(bdesc: BrinDesc, colloid: Oid, attno: AttrNumber, attr: FormData_pg_attribute, ranges: Ranges, newval: Datum): boolean {
  let cmpFn: FmgrInfo = null;
  let modified: boolean = false;
  // we'll certainly need the comparator, so just look it up now
  cmpFn = minmax_multi_get_strategy_procinfo(bdesc, attno & 0xffff, attr.atttypid, BTLessStrategyNumber);
  // comprehensive checks of the input ranges
  AssertCheckRanges(ranges, cmpFn, colloid);
  // Make sure there's enough free space in the buffer. We only trigger this
  // when the buffer is full, which means it had to be modified as we size
  // it to be larger than what is stored on disk.
  //
  // This needs to happen before we check if the value is contained in the
  // range, because the value might be in the unsorted part, and we don't
  // check that in range_contains_value. The deduplication would then move
  // it to the sorted part, and we'd add the value too, which violates the
  // rule that we never have duplicates with the ranges or sorted values.
  //
  // We might also deduplicate and recheck if the value is contained, but
  // that seems like overkill. We'd need to deduplicate anyway, so why not
  // do it now.
  modified = ensure_free_space_in_buffer(bdesc, colloid, attno, attr, ranges);
  // Bail out if the value already is covered by the range.
  //
  // We could also add values until we hit values_per_range, and then do the
  // deduplication in a batch, hoping for better efficiency. But that would
  // mean we actually modify the range every time, which means having to
  // serialize the value, which does palloc, walks the values, copies them,
  // etc. Not exactly cheap.
  //
  // So instead we do the check, which should be fairly cheap - assuming the
  // comparator function is not very expensive.
  //
  // This also implies the values array can't contain duplicate values.
  if (range_contains_value(bdesc, colloid, attno, attr, ranges, newval, false)) {
    return modified;
  }
  // Make a copy of the value, if needed.
  newval = datumCopy(newval, attr.attbyval, attr.attlen);
  // If there's space in the values array, copy it in and we're done.
  //
  // We do want to keep the values sorted (to speed up searches), so we do a
  // simple insertion sort. We could do something more elaborate, e.g. by
  // sorting the values only now and then, but for small counts (e.g. when
  // maxvalues is 64) this should be fine.
  ranges.values[2 * ranges.nranges + ranges.nvalues] = newval;
  ranges.nvalues++;
  // If we added the first value, we can consider it as sorted.
  if (ranges.nvalues === 1) {
    ranges.nsorted = 1;
  }
  // Check we haven't broken the ordering of boundary values (checks both
  // parts, but that doesn't hurt).
  AssertCheckRanges(ranges, cmpFn, colloid);
  // Check the range contains the value we just added.
  // yep, we've modified the range
  return true;
}

/**
 * Generate range representation of data collected during "batch mode".
 * This is similar to reduce_expanded_ranges, except that we can't assume
 * the values are sorted and there may be duplicate values.
 */
export function compactify_ranges(bdesc: BrinDesc, ranges: Ranges, max_values: number): void {
  let cmpFn: FmgrInfo = null;
  let distanceFn: FmgrInfo = null;
  // expanded ranges
  let eranges: ExpandedRange = null;
  const neranges = [0];
  let distances: DistanceValue = null;
  let ctx: MemoryContextData = null;
  let oldctx: MemoryContextData = null;
  // Do we need to actually compactify anything?
  //
  // There are two reasons why compaction may be needed - firstly, there may
  // be too many values, or some of the values may be unsorted.
  if (ranges.nranges * 2 + ranges.nvalues <= max_values && ranges.nsorted === ranges.nvalues) {
    return;
  }
  // we'll certainly need the comparator, so just look it up now
  cmpFn = minmax_multi_get_strategy_procinfo(bdesc, ranges.attno & 0xffff, ranges.typid, BTLessStrategyNumber);
  // and we'll also need the 'distance' procedure
  distanceFn = minmax_multi_get_procinfo(bdesc, ranges.attno & 0xffff, PROCNUM_DISTANCE);
  // The distanceFn calls (which may internally call e.g. numeric_le) may
  // allocate quite a bit of memory, and we must not leak it. Otherwise,
  // we'd have problems e.g. when building indexes. So we create a local
  // memory context and make sure we free the memory before leaving this
  // function (not after every call).
  ctx = AllocSetContextCreateInternal(CurrentMemoryContext, $("minmax-multi context"), 0, 8192, 8388608);
  oldctx = MemoryContextSwitchTo(ctx);
  // build the expanded ranges
  eranges = build_expanded_ranges(cmpFn, ranges.colloid, ranges, neranges);
  // build array of gap distances and sort them in ascending order
  distances = build_distances(distanceFn, ranges.colloid, eranges, neranges[0]);
  // Combine ranges until we get below max_values. We don't use any scale
  // factor, because this is used during serialization, and we don't expect
  // more tuples to be inserted anytime soon.
  neranges[0] = reduce_expanded_ranges(eranges, neranges[0], distances, max_values, cmpFn, ranges.colloid);
  // transform back into regular ranges and single values
  store_expanded_ranges(ranges, eranges, neranges[0]);
  // check all the range invariants
  AssertCheckRanges(ranges, cmpFn, ranges.colloid);
  MemoryContextSwitchTo(oldctx);
  MemoryContextDelete(ctx);
}

export function brin_minmax_multi_opcinfo(fcinfo: FunctionCallInfoBaseData): Datum {
  let result: BrinOpcInfo = null;
  // opaque->strategy_procinfos is initialized lazily; here it is set to
  // all-uninitialized by palloc0 which sets fn_oid to InvalidOid.
  result = allocOf(BrinOpcInfo, 320);
  result.oi_nstored = 1;
  result.oi_regular_nulls = true;
  result.oi_opaque = asObj(MinmaxMultiOpaque, alignPtr(rawOf(result).$add(24), 8));
  result.oi_typcache[0] = lookup_type_cache(PG_BRIN_MINMAX_MULTI_SUMMARYOID, 0);
  return result ?? 0;
}

/** Compute the distance between two float4 values (plain subtraction). */
export function brin_minmax_multi_distance_float4(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: number = DatumGetFloat4(fcinfo.args[0].value);
  const a2: number = DatumGetFloat4(fcinfo.args[1].value);
  // if both values are NaN, then we consider them the same
  if (Number.isNaN(a1) && Number.isNaN(a2)) {
    return Float8GetDatum(0);
  }
  // if one value is NaN, use infinite distance
  if (Number.isNaN(a1) || Number.isNaN(a2)) {
    return Float8GetDatum(get_float8_infinity());
  }
  // We know the values are range boundaries, but the range may be collapsed
  // (i.e. single points), with equal values.
  return Float8GetDatum(a2 - a1);
}

/** Compute the distance between two float8 values (plain subtraction). */
export function brin_minmax_multi_distance_float8(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: number = DatumGetFloat8(fcinfo.args[0].value);
  const a2: number = DatumGetFloat8(fcinfo.args[1].value);
  // if both values are NaN, then we consider them the same
  if (Number.isNaN(a1) && Number.isNaN(a2)) {
    return Float8GetDatum(0);
  }
  // if one value is NaN, use infinite distance
  if (Number.isNaN(a1) || Number.isNaN(a2)) {
    return Float8GetDatum(get_float8_infinity());
  }
  // We know the values are range boundaries, but the range may be collapsed
  // (i.e. single points), with equal values.
  return Float8GetDatum(a2 - a1);
}

/** Compute the distance between two int2 values (plain subtraction). */
export function brin_minmax_multi_distance_int2(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: number = DatumGetInt16(fcinfo.args[0].value);
  const a2: number = DatumGetInt16(fcinfo.args[1].value);
  // We know the values are range boundaries, but the range may be collapsed
  // (i.e. single points), with equal values.
  return Float8GetDatum(a2 - a1);
}

/** Compute the distance between two int4 values (plain subtraction). */
export function brin_minmax_multi_distance_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: number = DatumGetInt32(fcinfo.args[0].value);
  const a2: number = DatumGetInt32(fcinfo.args[1].value);
  // We know the values are range boundaries, but the range may be collapsed
  // (i.e. single points), with equal values.
  return Float8GetDatum(a2 - a1);
}

/** Compute the distance between two int8 values (plain subtraction). */
export function brin_minmax_multi_distance_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const a2: bigint = DatumGetInt64(fcinfo.args[1].value);
  // We know the values are range boundaries, but the range may be collapsed
  // (i.e. single points), with equal values.
  return Float8GetDatum(Number(a2) - Number(a1));
}

/**
 * Compute the distance between two tid values (by mapping them to float8 and
 * then subtracting them).
 */
export function brin_minmax_multi_distance_tid(fcinfo: FunctionCallInfoBaseData): Datum {
  let da1: number = 0;
  let da2: number = 0;
  const pa1: ItemPointerData = ItemPointerData.of(DatumGetPointer(fcinfo.args[0].value));
  const pa2: ItemPointerData = ItemPointerData.of(DatumGetPointer(fcinfo.args[1].value));
  // We know the values are range boundaries, but the range may be collapsed
  // (i.e. single points), with equal values.
  // We use the no-check variants here, because user-supplied values may
  // have (ip_posid == 0). See ItemPointerCompare.
  da1 = ItemPointerGetBlockNumberNoCheck(pa1) * MaxHeapTuplesPerPage + ItemPointerGetOffsetNumberNoCheck(pa1);
  da2 = ItemPointerGetBlockNumberNoCheck(pa2) * MaxHeapTuplesPerPage + ItemPointerGetOffsetNumberNoCheck(pa2);
  return Float8GetDatum(da2 - da1);
}

/** Compute the distance between two numeric values (plain subtraction). */
export function brin_minmax_multi_distance_numeric(fcinfo: FunctionCallInfoBaseData): Datum {
  let d: NumericData = null;
  const a1: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const a2: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let distance: number = 0;
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  // if both values are NaN, then we consider them the same
  if (numeric_is_nan(a1) && numeric_is_nan(a2)) {
    return Float8GetDatum(0);
  }
  // if one value is NaN, use infinite distance
  if (numeric_is_nan(a1) || numeric_is_nan(a2)) {
    return Float8GetDatum(get_float8_infinity());
  }
  // We know the values are range boundaries, but the range may be collapsed
  // (i.e. single points), with equal values.
  // Calculate the float8 distance in an overflow-safe way. Return infinity
  // instead of error-ing out.
  d = numeric_sub_safe(a2, a1, escontext as any as Node);
  if (escontext.error_occurred) {
    distance = get_float8_infinity();
  } else {
    distance = DatumGetFloat8(DirectFunctionCall1Coll(numeric_float8_no_overflow, 0, NumericGetDatum(d)));
    pfree(d);
  }
  if (!samePtr(a1, NumericData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a1);
  }
  if (!samePtr(a2, NumericData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(a2);
  }
  return Float8GetDatum(distance);
}

/**
 * Compute the approximate distance between two UUID values.
 *
 * XXX We do not need a perfectly accurate value, so we approximate the
 * deltas (which would have to be 128-bit integers) with a 64-bit float.
 * The small inaccuracies do not matter in practice, in the worst case
 * we'll decide to merge ranges that are not the closest ones.
 */
export function brin_minmax_multi_distance_uuid(fcinfo: FunctionCallInfoBaseData): Datum {
  let i: number = 0;
  let delta: number = 0;
  const a1: Datum = fcinfo.args[0].value;
  const a2: Datum = fcinfo.args[1].value;
  const u1: pg_uuid_t = DatumGetUUIDP(a1);
  const u2: pg_uuid_t = DatumGetUUIDP(a2);
  // We know the values are range boundaries, but the range may be collapsed
  // (i.e. single points), with equal values.
  // compute approximate delta as a double precision value
  for (i = UUID_LEN - 1; i >= 0; i--) {
    delta += u2.data$at(i) - u1.data$at(i);
    delta /= 256;
  }
  return Float8GetDatum(delta);
}

/** Compute the approximate distance between two dates. */
export function brin_minmax_multi_distance_date(fcinfo: FunctionCallInfoBaseData): Datum {
  let delta: number = 0;
  const dateVal1: DateADT = DatumGetDateADT(fcinfo.args[0].value);
  const dateVal2: DateADT = DatumGetDateADT(fcinfo.args[1].value);
  delta = dateVal2 - dateVal1;
  return Float8GetDatum(delta);
}

/**
 * Compute the approximate distance between two time (without tz) values.
 *
 * TimeADT is just an int64, so we simply subtract the values directly.
 */
export function brin_minmax_multi_distance_time(fcinfo: FunctionCallInfoBaseData): Datum {
  let delta: number = 0;
  const ta: TimeADT = DatumGetTimeADT(fcinfo.args[0].value);
  const tb: TimeADT = DatumGetTimeADT(fcinfo.args[1].value);
  delta = Number(BigInt.asIntN(64, tb - ta));
  return Float8GetDatum(delta);
}

/**
 * Compute the approximate distance between two timetz values.
 *
 * Simply subtracts the TimeADT (int64) values embedded in TimeTzADT.
 */
export function brin_minmax_multi_distance_timetz(fcinfo: FunctionCallInfoBaseData): Datum {
  let delta: number = 0;
  const ta: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[0].value);
  const tb: TimeTzADT = DatumGetTimeTzADTP(fcinfo.args[1].value);
  delta = Number(BigInt.asIntN(64, BigInt.asIntN(64, tb.time - ta.time) + BigInt((tb.zone - ta.zone) * USECS_PER_SEC)));
  return Float8GetDatum(delta);
}

/** Compute the distance between two timestamp values. */
export function brin_minmax_multi_distance_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  let delta: number = 0;
  const dt1: Timestamp = DatumGetTimestamp(fcinfo.args[0].value);
  const dt2: Timestamp = DatumGetTimestamp(fcinfo.args[1].value);
  delta = Number(dt2) - Number(dt1);
  return Float8GetDatum(delta);
}

/** Compute the distance between two interval values. */
export function brin_minmax_multi_distance_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  let delta: number = 0;
  const ia: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  const ib: Interval = DatumGetIntervalP(fcinfo.args[1].value);
  let dayfraction: bigint = 0n;
  let days: bigint = 0n;
  // Delta is (fractional) number of days between the intervals. Assume
  // months have 30 days for consistency with interval_cmp_internal. We
  // don't need to be exact, in the worst case we'll build a bit less
  // efficient ranges. But we should not contradict interval_cmp.
  dayfraction = BigInt.asIntN(64, ib.time % 86400000000n - ia.time % 86400000000n);
  days = BigInt.asIntN(64, ib.time / 86400000000n - ia.time / 86400000000n);
  days = BigInt.asIntN(64, days + BigInt.asIntN(64, BigInt(ib.day) - BigInt(ia.day)));
  days = BigInt.asIntN(64, days + BigInt.asIntN(64, BigInt.asIntN(64, BigInt(ib.month) - BigInt(ia.month)) * 30n));
  // convert to double precision
  delta = Number(days) + Number(dayfraction) / USECS_PER_DAY;
  return Float8GetDatum(delta);
}

/**
 * Compute the distance between two pg_lsn values.
 *
 * LSN is just an int64 encoding position in the stream, so just subtract
 * those int64 values directly.
 */
export function brin_minmax_multi_distance_pg_lsn(fcinfo: FunctionCallInfoBaseData): Datum {
  let delta: number = 0;
  const lsna: XLogRecPtr = DatumGetLSN(fcinfo.args[0].value);
  const lsnb: XLogRecPtr = DatumGetLSN(fcinfo.args[1].value);
  delta = lsnb - lsna;
  return Float8GetDatum(delta);
}

/**
 * Compute the distance between two macaddr values.
 *
 * mac addresses are treated as 6 unsigned chars, so do the same thing we
 * already do for UUID values.
 */
export function brin_minmax_multi_distance_macaddr(fcinfo: FunctionCallInfoBaseData): Datum {
  let delta: number = 0;
  const a: macaddr = DatumGetMacaddrP(fcinfo.args[0].value);
  const b: macaddr = DatumGetMacaddrP(fcinfo.args[1].value);
  delta = b.f - a.f;
  delta /= 256;
  delta += b.e - a.e;
  delta /= 256;
  delta += b.d - a.d;
  delta /= 256;
  delta += b.c - a.c;
  delta /= 256;
  delta += b.b - a.b;
  delta /= 256;
  delta += b.a - a.a;
  delta /= 256;
  return Float8GetDatum(delta);
}

/**
 * Compute the distance between two macaddr8 values.
 *
 * macaddr8 addresses are 8 unsigned chars, so do the same thing we
 * already do for UUID values.
 */
export function brin_minmax_multi_distance_macaddr8(fcinfo: FunctionCallInfoBaseData): Datum {
  let delta: number = 0;
  const a: macaddr8 = DatumGetMacaddr8P(fcinfo.args[0].value);
  const b: macaddr8 = DatumGetMacaddr8P(fcinfo.args[1].value);
  delta = b.h - a.h;
  delta /= 256;
  delta += b.g - a.g;
  delta /= 256;
  delta += b.f - a.f;
  delta /= 256;
  delta += b.e - a.e;
  delta /= 256;
  delta += b.d - a.d;
  delta /= 256;
  delta += b.c - a.c;
  delta /= 256;
  delta += b.b - a.b;
  delta /= 256;
  delta += b.a - a.a;
  delta /= 256;
  return Float8GetDatum(delta);
}

/**
 * Compute the distance between two inet values.
 *
 * The distance is defined as the difference between 32-bit/128-bit values,
 * depending on the IP version. The distance is computed by subtracting
 * the bytes and normalizing it to [0,1] range for each IP family.
 * Addresses from different families are considered to be in maximum
 * distance, which is 1.0.
 *
 * XXX Does this need to consider the mask (bits)?  For now, it's ignored.
 */
export function brin_minmax_multi_distance_inet(fcinfo: FunctionCallInfoBaseData): Datum {
  let delta: number = 0;
  let i: number = 0;
  let len: number = 0;
  let addra: Ptr = null;
  let addrb: Ptr = null;
  const ipa: inet = DatumGetInetPP(fcinfo.args[0].value);
  const ipb: inet = DatumGetInetPP(fcinfo.args[1].value);
  let lena: number = 0;
  let lenb: number = 0;
  // If the addresses are from different families, consider them to be in
  // maximal possible distance (which is 1.0).
  if (inet_struct.of(VARDATA_ANY(ipa)).family !== inet_struct.of(VARDATA_ANY(ipb)).family) {
    return Float8GetDatum(1);
  }
  addra = palloc(inet_struct.of(VARDATA_ANY(ipa)).family === 2 ? 4 : 16);
  memcpy(addra, inet_struct.of(VARDATA_ANY(ipa)).ipaddr, inet_struct.of(VARDATA_ANY(ipa)).family === 2 ? 4 : 16);
  addrb = palloc(inet_struct.of(VARDATA_ANY(ipb)).family === 2 ? 4 : 16);
  memcpy(addrb, inet_struct.of(VARDATA_ANY(ipb)).ipaddr, inet_struct.of(VARDATA_ANY(ipb)).family === 2 ? 4 : 16);
  // The length is calculated from the mask length, because we sort the
  // addresses by first address in the range, so A.B.C.D/24 < A.B.C.1 (the
  // first range starts at A.B.C.0, which is before A.B.C.1). We don't want
  // to produce a negative delta in this case, so we just cut the extra
  // bytes.
  //
  // XXX Maybe this should be a bit more careful and cut the bits, not just
  // whole bytes.
  lena = inet_struct.of(VARDATA_ANY(ipa)).bits;
  lenb = inet_struct.of(VARDATA_ANY(ipb)).bits;
  len = inet_struct.of(VARDATA_ANY(ipa)).family === 2 ? 4 : 16;
  // apply the network mask to both addresses
  for (i = 0; i < len; i++) {
    let mask: number = 0;
    let nbits: number = 0;
    nbits = 0 > lena - i * 8 ? 0 : lena - i * 8;
    if (nbits < 8) {
      mask = 0xff << 8 - nbits & 0xff;
      addra.$m.u8[addra.$o + i] = (addra.$m.u8[addra.$o + i] & mask) & 0xff;
    }
    nbits = 0 > lenb - i * 8 ? 0 : lenb - i * 8;
    if (nbits < 8) {
      mask = 0xff << 8 - nbits & 0xff;
      addrb.$m.u8[addrb.$o + i] = (addrb.$m.u8[addrb.$o + i] & mask) & 0xff;
    }
  }
  // Calculate the difference between the addresses.
  delta = 0;
  for (i = len - 1; i >= 0; i--) {
    const a: number = addra.$m.u8[addra.$o + i];
    const b: number = addrb.$m.u8[addrb.$o + i];
    delta += b - a;
    delta /= 256;
  }
  pfree(addra);
  pfree(addrb);
  return Float8GetDatum(delta);
}

export function brin_minmax_multi_serialize(bdesc: BrinDesc, src: Datum, dst: Arr<Datum>): void {
  const ranges: Ranges = DatumGetPointer(src);
  let s: SerializedRanges = null;
  // In batch mode, we need to compress the accumulated values to the
  // actually requested number of values/ranges.
  compactify_ranges(bdesc, ranges, ranges.target_maxvalues);
  // At this point everything has to be fully sorted.
  s = brin_range_serialize(ranges);
  dst[0] = s ?? 0;
}

export function brin_minmax_multi_get_values(bdesc: BrinDesc, opts: MinMaxMultiOptions): number {
  return opts !== null && opts.valuesPerRange !== 0 ? opts.valuesPerRange : 32;
}

/**
 * Examine the given index tuple (which contains the partial status of a
 * certain page range) by comparing it to the given value that comes from
 * another heap tuple.  If the new value is outside the min/max range
 * specified by the existing tuple values, update the index tuple and return
 * true.  Otherwise, return false and do not modify in this case.
 */
export function brin_minmax_multi_add_value(fcinfo: FunctionCallInfoBaseData): Datum {
  const bdesc: BrinDesc = DatumGetPointer(fcinfo.args[0].value);
  const column: BrinValues = DatumGetPointer(fcinfo.args[1].value);
  const newval: Datum = fcinfo.args[2].value;
  const isnull: boolean = DatumGetBool(fcinfo.args[3].value);
  const opts: MinMaxMultiOptions = MinMaxMultiOptions.of(get_fn_opclass_options(fcinfo.flinfo));
  const colloid: Oid = fcinfo.fncollation;
  let modified: boolean = false;
  let attr: FormData_pg_attribute = null;
  let attno: AttrNumber = 0;
  let ranges: Ranges = null;
  let serialized: SerializedRanges = null;
  attno = column.bv_attno;
  attr = TupleDescAttr(bdesc.bd_tupdesc, attno - 1);
  // use the already deserialized value, if possible
  ranges = DatumGetPointer(column.bv_mem_value);
  // If this is the first non-null value, we need to initialize the range
  // list. Otherwise, just extract the existing range list from BrinValues.
  //
  // When starting with an empty range, we assume this is a batch mode and
  // we use a larger buffer. The buffer size is derived from the BRIN range
  // size, number of rows per page, with some sensible min/max values. A
  // small buffer would be bad for performance, but a large buffer might
  // require a lot of memory (because of keeping all the values).
  if (column.bv_allnulls) {
    let oldctx: MemoryContextData = null;
    let target_maxvalues: number = 0;
    let maxvalues: number = 0;
    const pagesPerRange: BlockNumber = bdesc.bd_index.rd_options ? BrinOptions.of(bdesc.bd_index.rd_options).pagesPerRange : 128;
    // what was specified as a reloption?
    target_maxvalues = brin_minmax_multi_get_values(bdesc, opts);
    // Determine the insert buffer size - we use 10x the target, capped to
    // the maximum number of values in the heap range. This is more than
    // enough, considering the actual number of rows per page is likely
    // much lower, but meh.
    maxvalues = (target_maxvalues * 10 >>> 0 < Math.imul(291, pagesPerRange) >>> 0 ? target_maxvalues * 10 >>> 0 : Math.imul(291, pagesPerRange) >>> 0) | 0;
    // but always at least the original value
    maxvalues = maxvalues > target_maxvalues ? maxvalues : target_maxvalues;
    // always cap by MIN/MAX
    maxvalues = maxvalues > 256 ? maxvalues : 256;
    maxvalues = maxvalues < 8192 ? maxvalues : 8192;
    oldctx = MemoryContextSwitchTo(column.bv_context);
    ranges = minmax_multi_init(maxvalues);
    ranges.attno = attno;
    ranges.colloid = colloid;
    ranges.typid = attr.atttypid;
    ranges.target_maxvalues = target_maxvalues;
    // we'll certainly need the comparator, so just look it up now
    ranges.cmp = minmax_multi_get_strategy_procinfo(bdesc, attno & 0xffff, attr.atttypid, BTLessStrategyNumber);
    MemoryContextSwitchTo(oldctx);
    column.bv_allnulls = false;
    modified = true;
    column.bv_mem_value = ranges ?? 0;
    column.bv_serialize = brin_minmax_multi_serialize;
  } else if (ranges === null) {
    let oldctx: MemoryContextData = null;
    let maxvalues: number = 0;
    const pagesPerRange: BlockNumber = bdesc.bd_index.rd_options ? BrinOptions.of(bdesc.bd_index.rd_options).pagesPerRange : 128;
    oldctx = MemoryContextSwitchTo(column.bv_context);
    serialized = SerializedRanges.of(pg_detoast_datum(DatumGetPointer(column.bv_values[0])));
    // Determine the insert buffer size - we use 10x the target, capped to
    // the maximum number of values in the heap range. This is more than
    // enough, considering the actual number of rows per page is likely
    // much lower, but meh.
    maxvalues = (serialized.maxvalues * 10 >>> 0 < Math.imul(291, pagesPerRange) >>> 0 ? serialized.maxvalues * 10 >>> 0 : Math.imul(291, pagesPerRange) >>> 0) | 0;
    // but always at least the original value
    maxvalues = maxvalues > serialized.maxvalues ? maxvalues : serialized.maxvalues;
    // always cap by MIN/MAX
    maxvalues = maxvalues > 256 ? maxvalues : 256;
    maxvalues = maxvalues < 8192 ? maxvalues : 8192;
    ranges = brin_range_deserialize(maxvalues, serialized);
    ranges.attno = attno;
    ranges.colloid = colloid;
    ranges.typid = attr.atttypid;
    // we'll certainly need the comparator, so just look it up now
    ranges.cmp = minmax_multi_get_strategy_procinfo(bdesc, attno & 0xffff, attr.atttypid, BTLessStrategyNumber);
    column.bv_mem_value = ranges ?? 0;
    column.bv_serialize = brin_minmax_multi_serialize;
    MemoryContextSwitchTo(oldctx);
  }
  // Try to add the new value to the range. We need to update the modified
  // flag, so that we serialize the updated summary later.
  modified = (+modified | +range_add_value(bdesc, colloid, attno, attr, ranges, newval)) !== 0;
  return BoolGetDatum(modified);
}

/**
 * Given an index tuple corresponding to a certain page range and a scan key,
 * return whether the scan key is consistent with the index tuple's min/max
 * values.  Return true if so, false otherwise.
 */
export function brin_minmax_multi_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const bdesc: BrinDesc = DatumGetPointer(fcinfo.args[0].value);
  const column: BrinValues = DatumGetPointer(fcinfo.args[1].value);
  const keys: Arr<ScanKeyData> = DatumGetPointer(fcinfo.args[2].value);
  const nkeys: number = DatumGetInt32(fcinfo.args[3].value);
  const colloid: Oid = fcinfo.fncollation;
  let subtype: Oid = 0;
  let attno: AttrNumber = 0;
  let value: Datum = 0;
  let finfo: FmgrInfo = null;
  let serialized: SerializedRanges = null;
  let ranges: Ranges = null;
  let keyno: number = 0;
  let rangeno: number = 0;
  let i: number = 0;
  attno = column.bv_attno;
  serialized = SerializedRanges.of(pg_detoast_datum(DatumGetPointer(column.bv_values[0])));
  ranges = brin_range_deserialize(serialized.maxvalues, serialized);
  // inspect the ranges, and for each one evaluate the scan keys
  for (rangeno = 0; rangeno < ranges.nranges; rangeno++) {
    const minval: Datum = ranges.values[2 * rangeno];
    const maxval: Datum = ranges.values[2 * rangeno + 1];
    // assume the range is matching, and we'll try to prove otherwise
    let matching: boolean = true;
    for (keyno = 0; keyno < nkeys; keyno++) {
      let matches: boolean = false;
      const key: ScanKeyData = keys[keyno];
      // NULL keys are handled and filtered-out in bringetbitmap
      attno = key.sk_attno;
      subtype = key.sk_subtype;
      value = key.sk_argument;
      switch (key.sk_strategy) {
        case BTLessStrategyNumber:
        case BTLessEqualStrategyNumber:
          finfo = minmax_multi_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, key.sk_strategy);
          // first value from the array
          matches = DatumGetBool(FunctionCall2Coll(finfo, colloid, minval, value));
          break;
        case BTEqualStrategyNumber:
          {
            let compar: Datum = 0;
            let cmpFn: FmgrInfo = null;
            // by default this range does not match
            matches = false;
            // Otherwise, need to compare the new value with
            // boundaries of all the ranges. First check if it's
            // less than the absolute minimum, which is the first
            // value in the array.
            cmpFn = minmax_multi_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, BTGreaterStrategyNumber);
            compar = FunctionCall2Coll(cmpFn, colloid, minval, value);
            // smaller than the smallest value in this range
            if (DatumGetBool(compar)) {
              break;
            }
            cmpFn = minmax_multi_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, BTLessStrategyNumber);
            compar = FunctionCall2Coll(cmpFn, colloid, maxval, value);
            // larger than the largest value in this range
            if (DatumGetBool(compar)) {
              break;
            }
            // We haven't managed to eliminate this range, so
            // consider it matching.
            matches = true;
            break;
          }
        case BTGreaterEqualStrategyNumber:
        case BTGreaterStrategyNumber:
          finfo = minmax_multi_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, key.sk_strategy);
          // last value from the array
          matches = DatumGetBool(FunctionCall2Coll(finfo, colloid, maxval, value));
          break;
        default:
          // shouldn't happen
          throw elog(21, $c, 2676, 'brin_minmax_multi_consistent')("invalid strategy number %d", key.sk_strategy);
          matches = false;
          break;
      }
      // the range has to match all the scan keys
      matching = (+matching & +matches) !== 0;
      // once we find a non-matching key, we're done
      if (!matching) {
        break;
      }
    }
    // have we found a range matching all scan keys? if yes, we're done
    if (matching) {
      return BoolGetDatum(true);
    }
  }
  // And now inspect the values. We don't bother with doing a binary search
  // here, because we're dealing with serialized / fully compacted ranges,
  // so there should be only very few values.
  for (i = 0; i < ranges.nvalues; i++) {
    const val: Datum = ranges.values[2 * ranges.nranges + i];
    // assume the range is matching, and we'll try to prove otherwise
    let matching: boolean = true;
    for (keyno = 0; keyno < nkeys; keyno++) {
      let matches: boolean = false;
      const key: ScanKeyData = keys[keyno];
      // we've already dealt with NULL keys at the beginning
      if (key.sk_flags & SK_ISNULL) {
        continue;
      }
      attno = key.sk_attno;
      subtype = key.sk_subtype;
      value = key.sk_argument;
      switch (key.sk_strategy) {
        case BTLessStrategyNumber:
        case BTLessEqualStrategyNumber:
        case BTEqualStrategyNumber:
        case BTGreaterEqualStrategyNumber:
        case BTGreaterStrategyNumber:
          finfo = minmax_multi_get_strategy_procinfo(bdesc, attno & 0xffff, subtype, key.sk_strategy);
          matches = DatumGetBool(FunctionCall2Coll(finfo, colloid, val, value));
          break;
        default:
          // shouldn't happen
          throw elog(21, $c, 2735, 'brin_minmax_multi_consistent')("invalid strategy number %d", key.sk_strategy);
          matches = false;
          break;
      }
      // the range has to match all the scan keys
      matching = (+matching & +matches) !== 0;
      // once we find a non-matching key, we're done
      if (!matching) {
        break;
      }
    }
    // have we found a range matching all scan keys? if yes, we're done
    if (matching) {
      return BoolGetDatum(true);
    }
  }
  return BoolGetDatum(false);
}

/**
 * Given two BrinValues, update the first of them as a union of the summary
 * values contained in both.  The second one is untouched.
 */
export function brin_minmax_multi_union(fcinfo: FunctionCallInfoBaseData): Datum {
  const bdesc: BrinDesc = DatumGetPointer(fcinfo.args[0].value);
  const col_a: BrinValues = DatumGetPointer(fcinfo.args[1].value);
  const col_b: BrinValues = DatumGetPointer(fcinfo.args[2].value);
  const colloid: Oid = fcinfo.fncollation;
  let serialized_a: SerializedRanges = null;
  let serialized_b: SerializedRanges = null;
  let ranges_a: Ranges = null;
  let ranges_b: Ranges = null;
  let attno: AttrNumber = 0;
  let attr: FormData_pg_attribute = null;
  let eranges: ExpandedRange = null;
  let neranges: number = 0;
  let cmpFn: FmgrInfo = null;
  let distanceFn: FmgrInfo = null;
  let distances: DistanceValue = null;
  let ctx: MemoryContextData = null;
  let oldctx: MemoryContextData = null;
  attno = col_a.bv_attno;
  attr = TupleDescAttr(bdesc.bd_tupdesc, attno - 1);
  serialized_a = SerializedRanges.of(pg_detoast_datum(DatumGetPointer(col_a.bv_values[0])));
  serialized_b = SerializedRanges.of(pg_detoast_datum(DatumGetPointer(col_b.bv_values[0])));
  ranges_a = brin_range_deserialize(serialized_a.maxvalues, serialized_a);
  ranges_b = brin_range_deserialize(serialized_b.maxvalues, serialized_b);
  // make sure neither of the ranges is NULL
  neranges = ranges_a.nranges + ranges_a.nvalues + (ranges_b.nranges + ranges_b.nvalues);
  // The distanceFn calls (which may internally call e.g. numeric_le) may
  // allocate quite a bit of memory, and we must not leak it. Otherwise,
  // we'd have problems e.g. when building indexes. So we create a local
  // memory context and make sure we free the memory before leaving this
  // function (not after every call).
  ctx = AllocSetContextCreateInternal(CurrentMemoryContext, $("minmax-multi context"), 0, 8192, 8388608);
  oldctx = MemoryContextSwitchTo(ctx);
  // allocate and fill
  eranges = allocObjs(ExpandedRange, neranges);
  // fill the expanded ranges with entries for the first range
  fill_expanded_ranges(eranges, ranges_a.nranges + ranges_a.nvalues, ranges_a);
  // and now add combine ranges for the second range
  fill_expanded_ranges(ExpandedRange.at(eranges, ranges_a.nranges + ranges_a.nvalues), ranges_b.nranges + ranges_b.nvalues, ranges_b);
  cmpFn = minmax_multi_get_strategy_procinfo(bdesc, attno & 0xffff, attr.atttypid, BTLessStrategyNumber);
  // sort the expanded ranges
  neranges = sort_expanded_ranges(cmpFn, colloid, eranges, neranges);
  // We've loaded two different lists of expanded ranges, so some of them
  // may be overlapping. So walk through them and merge them.
  neranges = merge_overlapping_ranges(cmpFn, colloid, eranges, neranges);
  // check that the combine ranges are correct (no overlaps, ordering)
  AssertCheckExpandedRanges(bdesc, colloid, attno, attr, eranges, neranges);
  // If needed, reduce some of the ranges.
  //
  // XXX This may be fairly expensive, so maybe we should do it only when
  // it's actually needed (when we have too many ranges).
  // build array of gap distances and sort them in ascending order
  distanceFn = minmax_multi_get_procinfo(bdesc, attno & 0xffff, PROCNUM_DISTANCE);
  distances = build_distances(distanceFn, colloid, eranges, neranges);
  // See how many values would be needed to store the current ranges, and if
  // needed combine as many of them to get below the threshold. The
  // collapsed ranges will be stored as a single value.
  //
  // XXX This does not apply the load factor, as we don't expect to add more
  // values to the range, so we prefer to keep as many ranges as possible.
  //
  // XXX Can the maxvalues be different in the two ranges? Perhaps we should
  // use maximum of those?
  neranges = reduce_expanded_ranges(eranges, neranges, distances, ranges_a.maxvalues, cmpFn, colloid);
  // Is the result of reducing expanded ranges correct?
  AssertCheckExpandedRanges(bdesc, colloid, attno, attr, eranges, neranges);
  // update the first range summary
  store_expanded_ranges(ranges_a, eranges, neranges);
  MemoryContextSwitchTo(oldctx);
  MemoryContextDelete(ctx);
  // cleanup and update the serialized value
  pfree(serialized_a);
  col_a.bv_values[0] = brin_range_serialize(ranges_a) ?? 0;
  return 0;
}

/**
 * Cache and return minmax multi opclass support procedure
 *
 * Return the procedure corresponding to the given function support number
 * or null if it does not exist.
 */
export function minmax_multi_get_procinfo(bdesc: BrinDesc, attno: number, procnum: number): FmgrInfo {
  let opaque: MinmaxMultiOpaque = null;
  const basenum: number = procnum - PROCNUM_BASE & 0xffff;
  // We cache these in the opaque struct, to avoid repetitive syscache
  // lookups.
  opaque = bdesc.bd_info[attno - 1].oi_opaque;
  if (opaque.extra_procinfos[basenum].fn_oid === InvalidOid) {
    if (index_getprocid(bdesc.bd_index, toInt16(attno), procnum) !== 0) {
      fmgr_info_copy(opaque.extra_procinfos[basenum], index_getprocinfo(bdesc.bd_index, toInt16(attno), procnum), bdesc.bd_context);
    } else {
      throw ereport(21, $c, 2908, 'minmax_multi_get_procinfo')(errcode(117833860), errmsg_internal("invalid opclass definition"), errdetail_internal("The operator class is missing support function %d for column %d.", procnum, attno));
    }
  }
  return opaque.extra_procinfos[basenum];
}

/**
 * Cache and return the procedure for the given strategy.
 *
 * Note: this function mirrors minmax_multi_get_strategy_procinfo; see notes
 * there.  If changes are made here, see that function too.
 */
export function minmax_multi_get_strategy_procinfo(bdesc: BrinDesc, attno: number, subtype: Oid, strategynum: number): FmgrInfo {
  let opaque: MinmaxMultiOpaque = null;
  opaque = bdesc.bd_info[attno - 1].oi_opaque;
  // We cache the procedures for the previous subtype in the opaque struct,
  // to avoid repetitive syscache lookups.  If the subtype changed,
  // invalidate all the cached entries.
  if (opaque.cached_subtype !== subtype) {
    let i: number = 0;
    for (i = 1; i <= BTMaxStrategyNumber; i++) {
      opaque.strategy_procinfos[i - 1].fn_oid = InvalidOid;
    }
    opaque.cached_subtype = subtype;
  }
  if (opaque.strategy_procinfos[strategynum - 1].fn_oid === InvalidOid) {
    let attr: FormData_pg_attribute = null;
    let tuple: HeapTupleData = null;
    let opfamily: Oid = 0;
    let oprid: Oid = 0;
    opfamily = bdesc.bd_index.rd_opfamily[attno - 1];
    attr = TupleDescAttr(bdesc.bd_tupdesc, attno - 1);
    tuple = SearchSysCache4(AMOPSTRATEGY, ObjectIdGetDatum(opfamily), ObjectIdGetDatum(attr.atttypid), ObjectIdGetDatum(subtype), UInt16GetDatum(strategynum));
    if (tuple === null) {
      throw elog(21, $c, 2963, 'minmax_multi_get_strategy_procinfo')("missing operator %d(%u,%u) in opfamily %u", strategynum, attr.atttypid, subtype, opfamily);
    }
    oprid = DatumGetObjectId(SysCacheGetAttrNotNull(AMOPSTRATEGY, tuple, Anum_pg_amop_amopopr));
    ReleaseSysCache(tuple);
    fmgr_info_cxt(get_opcode(oprid), opaque.strategy_procinfos[strategynum - 1], bdesc.bd_context);
  }
  return opaque.strategy_procinfos[strategynum - 1];
}

export function brin_minmax_multi_options(fcinfo: FunctionCallInfoBaseData): Datum {
  const relopts: local_relopts = DatumGetPointer(fcinfo.args[0].value);
  init_local_reloptions(relopts, MinMaxMultiOptions.$size);
  add_local_int_reloption(relopts, $("values_per_range"), $("desc"), MINMAX_MULTI_DEFAULT_VALUES_PER_PAGE, 8, 256, 4 /* valuesPerRange */);
  return 0;
}

/**
 * brin_minmax_multi_summary_in
 *   - input routine for type brin_minmax_multi_summary.
 *
 * brin_minmax_multi_summary is only used internally to represent summaries
 * in BRIN minmax-multi indexes, so it has no operations of its own, and we
 * disallow input too.
 */
export function brin_minmax_multi_summary_in(fcinfo: FunctionCallInfoBaseData): Datum {
  // brin_minmax_multi_summary stores the data in binary form and parsing
  // text input is not needed, so disallow this.
  throw ereport(21, $c, 3008, 'brin_minmax_multi_summary_in')(errcode(1088), errmsg("cannot accept a value of type %s", "brin_minmax_multi_summary"));
  return 0; // keep compiler quiet
}

/**
 * brin_minmax_multi_summary_out
 *   - output routine for type brin_minmax_multi_summary.
 *
 * BRIN minmax-multi summaries are serialized into a bytea value, but we
 * want to output something nicer humans can understand.
 */
export function brin_minmax_multi_summary_out(fcinfo: FunctionCallInfoBaseData): Datum {
  let i: number = 0;
  let idx: number = 0;
  let ranges: SerializedRanges = null;
  let ranges_deserialized: Ranges = null;
  const isvarlena = [false];
  const outfunc = [0];
  let astate_values: ArrayBuildState = null;
  const str = new StringInfoData();
  initStringInfo(str);
  appendStringInfoChar(str, 123 /* '{' */);
  // Detoast to get value with full 4B header (can't be stored in a toast
  // table, but can use 1B header).
  ranges = SerializedRanges.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  // lookup output func for the type
  getTypeOutputInfo(ranges.typid, outfunc, isvarlena);
  const fmgrinfo = new FmgrInfo();
  fmgr_info(outfunc[0], fmgrinfo);
  // deserialize the range info easy-to-process pieces
  ranges_deserialized = brin_range_deserialize(ranges.maxvalues, ranges);
  appendStringInfo(str, "nranges: %d  nvalues: %d  maxvalues: %d", ranges_deserialized.nranges, ranges_deserialized.nvalues, ranges_deserialized.maxvalues);
  // serialize ranges
  idx = 0;
  for (i = 0; i < ranges_deserialized.nranges; i++) {
    let a: Ptr = null;
    let b: Ptr = null;
    let c: Ptr = null;
    const buf = new StringInfoData();
    initStringInfo(buf);
    a = OutputFunctionCall(fmgrinfo, ranges_deserialized.values[idx++]);
    b = OutputFunctionCall(fmgrinfo, ranges_deserialized.values[idx++]);
    appendStringInfo(buf, "%s ... %s", a, b);
    c = cstring_to_text_with_len(buf.data, buf.len);
    astate_values = accumArrayResult(astate_values, c ?? 0, false, TEXTOID, CurrentMemoryContext);
  }
  if (ranges_deserialized.nranges > 0) {
    const typoutput = [0];
    const typIsVarlena = [false];
    let val: Datum = 0;
    let extval: Ptr = null;
    getTypeOutputInfo(ANYARRAYOID, typoutput, typIsVarlena);
    val = makeArrayResult(astate_values, CurrentMemoryContext);
    extval = OidOutputFunctionCall(typoutput[0], val);
    appendStringInfo(str, " ranges: %s", extval);
  }
  // serialize individual values
  astate_values = null;
  for (i = 0; i < ranges_deserialized.nvalues; i++) {
    let a: Datum = 0;
    let b: Ptr = null;
    a = FunctionCall1Coll(fmgrinfo, 0, ranges_deserialized.values[idx++]);
    b = cstring_to_text(DatumGetCString(a));
    astate_values = accumArrayResult(astate_values, b ?? 0, false, TEXTOID, CurrentMemoryContext);
  }
  if (ranges_deserialized.nvalues > 0) {
    const typoutput = [0];
    const typIsVarlena = [false];
    let val: Datum = 0;
    let extval: Ptr = null;
    getTypeOutputInfo(ANYARRAYOID, typoutput, typIsVarlena);
    val = makeArrayResult(astate_values, CurrentMemoryContext);
    extval = OidOutputFunctionCall(typoutput[0], val);
    appendStringInfo(str, " values: %s", extval);
  }
  appendStringInfoChar(str, 125 /* '}' */);
  return CStringGetDatum(str.data);
}

/**
 * brin_minmax_multi_summary_recv
 *   - binary input routine for type brin_minmax_multi_summary.
 */
export function brin_minmax_multi_summary_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 3145, 'brin_minmax_multi_summary_recv')(errcode(1088), errmsg("cannot accept a value of type %s", "brin_minmax_multi_summary"));
  return 0; // keep compiler quiet
}

/**
 * brin_minmax_multi_summary_send
 *   - binary output routine for type brin_minmax_multi_summary.
 *
 * BRIN minmax-multi summaries are serialized in a bytea value (although
 * the type is named differently), so let's just send that.
 */
export function brin_minmax_multi_summary_send(fcinfo: FunctionCallInfoBaseData): Datum {
  return byteasend(fcinfo);
}

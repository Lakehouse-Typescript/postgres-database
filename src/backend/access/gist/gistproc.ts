// gistproc.c
//   Support procedures for GiSTs over 2-D objects (boxes, polygons, circles,
//   points).
//
// This gives R-tree behavior, with Guttman's poly-time split algorithm.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
// src/backend/access/gist/gistproc.c
import { float8_cmp_internal } from '../../utils/adt/float.ts';
import { box_above, box_below, box_contain, box_contained, box_left, box_overabove, box_overbelow, box_overlap, box_overleft, box_overright, box_right, box_same, circle_contain_pt, point_distance, poly_contain_pt } from '../../utils/adt/geo_ops.ts';
import { DirectFunctionCall2Coll, DirectFunctionCall5Coll } from '../../utils/fmgr/fmgr.ts';
import { ssup_datum_unsigned_cmp } from '../../utils/sort/tuplesort.ts';
import { GISTENTRY, GISTPageOpaqueData } from '../../../include/access/gist.ts';
import { RTAboveStrategyNumber, RTBelowStrategyNumber, RTContainedByStrategyNumber, RTContainsStrategyNumber, RTLeftStrategyNumber, RTOldAboveStrategyNumber, RTOldBelowStrategyNumber, RTOverAboveStrategyNumber, RTOverBelowStrategyNumber, RTOverLeftStrategyNumber, RTOverRightStrategyNumber, RTOverlapStrategyNumber, RTRightStrategyNumber, RTSameStrategyNumber } from '../../../include/access/stratnum.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { FirstOffsetNumber } from '../../../include/storage/off.ts';
import { float4_div, float8_div, float8_eq, float8_ge, float8_gt, float8_le, float8_lt, float8_max, float8_mi, float8_min, float8_mul, float8_pl, get_float8_infinity } from '../../../include/utils/float.inline.ts';
import { BOX, POLYGON, Point } from '../../../include/utils/geo_decls.ts';
import { BoxPGetDatum, CirclePGetDatum, DatumGetBoxP, DatumGetCircleP, DatumGetPointP, DatumGetPolygonP, FPeq, FPge, FPgt, FPle, FPlt, PointPGetDatum, PolygonPGetDatum } from '../../../include/utils/geo_decls.inline.ts';
import { Arr, Datum, Layout, Mem, Ptr, Struct, View, allocArr, allocObjs, allocator, asArr, asView, copyAs, elemAt, memcpy, memset, numbers, reserve, reserved, samePtr, setPlain, sizeof } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetFloat8, DatumGetPointer, DatumGetUInt16, Float8GetDatum, Int16GetDatum, UInt64GetDatum } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { ceil, fabs } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import type { GIST_SPLITVEC, GistEntryVector } from '../../../include/access/gist.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { CIRCLE } from '../../../include/utils/geo_decls.ts';
import type { SortSupportData } from '../../../include/utils/sortsupport.ts';

export const LIMIT_RATIO = 0.3;
export const GeoStrategyNumberOffset = 20;
export const PointStrategyNumberGroup = 0;
export const BoxStrategyNumberGroup = 1;
export const PolygonStrategyNumberGroup = 2;
export const CircleStrategyNumberGroup = 3;

/**
 * Represents information about an entry that can be placed to either group
 * without affecting overlap over selected axis ("common entry").
 */
export class CommonEntry extends Struct {
  index: number = 0;
  delta: number = 0;
  $copy(s: any): void { this.index = s.index; this.delta = s.delta; }
  $clear(): void { this.index = 0; this.delta = 0; }
  static at(p: CommonEntry, i: number): CommonEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["index", 0, "i32", 0], ["delta", 8, "f64", 0]];
}

/**
 * Context for g_box_consider_split. Contains information about currently
 * selected split and some general information.
 */
export class ConsiderSplitContext extends Struct {
  /** total number of entries being split */
  entriesCount: number = 0;
  /** minimum bounding box across all entries */
  boundingBox: BOX = BOX.alloc();
  /** true if no split was selected yet */
  first: boolean = false;
  /** upper bound of left interval */
  leftUpper: number = 0;
  /** lower bound of right interval */
  rightLower: number = 0;
  ratio: number = 0;
  overlap: number = 0;
  /** axis of this split */
  dim: number = 0;
  range: number = 0;
  $copy(s: any): void { this.entriesCount = s.entriesCount; this.boundingBox.$set(s.boundingBox); this.first = s.first; this.leftUpper = s.leftUpper; this.rightLower = s.rightLower; this.ratio = s.ratio; this.overlap = s.overlap; this.dim = s.dim; this.range = s.range; }
  $clear(): void { this.entriesCount = 0; memset(this.boundingBox, 0, BOX.$size); this.first = false; this.leftUpper = 0; this.rightLower = 0; this.ratio = 0; this.overlap = 0; this.dim = 0; this.range = 0; }
  static at(p: ConsiderSplitContext, i: number): ConsiderSplitContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["entriesCount", 0, "i32", 0], ["boundingBox", 8, "mem", 0, () => BOX], ["first", 40, "bool", 0], ["leftUpper", 48, "f64", 0], ["rightLower", 56, "f64", 0], ["ratio", 64, "f32", 0], ["overlap", 68, "f32", 0], ["dim", 72, "i32", 0], ["range", 80, "f64", 0]];
}

/** Interval represents projection of box to axis. */
export class SplitInterval extends Struct {
  lower: number = 0;
  upper: number = 0;
  $copy(s: any): void { this.lower = s.lower; this.upper = s.upper; }
  $clear(): void { this.lower = 0; this.upper = 0; }
  static at(p: SplitInterval, i: number): SplitInterval { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["lower", 0, "f64", 0], ["upper", 8, "f64", 0]];
}

export class Anon_gistproc_c_1655 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get f(): number { return this.$m.getF32(this.$o); }
  set f(v: number) { this.$m.setF32(this.$o, v); }
  get i(): number { return this.$m.getU32(this.$o); }
  set i(v: number) { this.$m.setU32(this.$o, v); }
  static of(p: any): Anon_gistproc_c_1655 { return p === null || p.constructor === Anon_gistproc_c_1655 ? p : p.$m !== undefined ? new Anon_gistproc_c_1655(p.$m, p.$o) : asView(Anon_gistproc_c_1655, p); }
  static at(p: Ptr, i: number): Anon_gistproc_c_1655 { return new Anon_gistproc_c_1655(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): Anon_gistproc_c_1655 { return new Anon_gistproc_c_1655(p.$m, p.$o + n); }
  static alloc(n: number = 4): Anon_gistproc_c_1655 { const o = reserve(n); return new Anon_gistproc_c_1655(reserved, o); }
  static palloc(n: number = 4): Anon_gistproc_c_1655 { const o = allocator.take(allocator.current(), n); return new Anon_gistproc_c_1655(reserved, o); }
  static $size = 4;
}

/** For error reports. */
const $c = 'gistproc.c';

// Minimum accepted ratio of split

// Box ops

/** Calculates union of two boxes, a and b. The result is stored in *n. */
export function rt_box_union(n: BOX, a: BOX, b: BOX): void {
  n.$m.setF64(n.$o /* high.x */, float8_max(a.$m.getF64(a.$o /* high.x */), b.$m.getF64(b.$o /* high.x */)));
  n.$m.setF64(n.$o + 8 /* high.y */, float8_max(a.$m.getF64(a.$o + 8 /* high.y */), b.$m.getF64(b.$o + 8 /* high.y */)));
  n.$m.setF64(n.$o + 16 /* low.x */, float8_min(a.$m.getF64(a.$o + 16 /* low.x */), b.$m.getF64(b.$o + 16 /* low.x */)));
  n.$m.setF64(n.$o + 24 /* low.y */, float8_min(a.$m.getF64(a.$o + 24 /* low.y */), b.$m.getF64(b.$o + 24 /* low.y */)));
}

/**
 * Size of a BOX for penalty-calculation purposes.
 * The result can be +Infinity, but not NaN.
 */
export function size_box(box: BOX): number {
  // Check for zero-width cases.  Note that we define the size of a zero-
  // by-infinity box as zero.  It's important to special-case this somehow,
  // as naively multiplying infinity by zero will produce NaN.
  //
  // The less-than cases should not happen, but if they do, say "zero".
  if (float8_le(box.$m.getF64(box.$o /* high.x */), box.$m.getF64(box.$o + 16 /* low.x */)) || float8_le(box.$m.getF64(box.$o + 8 /* high.y */), box.$m.getF64(box.$o + 24 /* low.y */))) {
    return 0;
  }
  // We treat NaN as larger than +Infinity, so any distance involving a NaN
  // and a non-NaN is infinite.  Note the previous check eliminated the
  // possibility that the low fields are NaNs.
  if (Number.isNaN(box.$m.getF64(box.$o /* high.x */)) || Number.isNaN(box.$m.getF64(box.$o + 8 /* high.y */))) {
    return get_float8_infinity();
  }
  return float8_mul(float8_mi(box.$m.getF64(box.$o /* high.x */), box.$m.getF64(box.$o + 16 /* low.x */)), float8_mi(box.$m.getF64(box.$o + 8 /* high.y */), box.$m.getF64(box.$o + 24 /* low.y */)));
}

/**
 * Return amount by which the union of the two boxes is larger than
 * the original BOX's area.  The result can be +Infinity, but not NaN.
 */
export function box_penalty(original: BOX, new_: BOX): number {
  const unionbox = BOX.alloc();
  rt_box_union(unionbox, original, new_);
  return float8_mi(size_box(unionbox), size_box(original));
}

/**
 * The GiST Consistent method for boxes
 *
 * Should return false if for all data items x below entry,
 * the predicate x op query must be false, where op is the oper
 * corresponding to strategy in the pg_amop table.
 */
export function gist_box_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const query: BOX = DatumGetBoxP(fcinfo.args[1].value);
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[2].value);
  const recheck: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[4].value), "bool");
  // All cases served by this function are exact
  recheck[0] = false;
  if (DatumGetBoxP(entry.key) === null || query === null) {
    return BoolGetDatum(false);
  }
  // if entry is not leaf, use rtree_internal_consistent, else use
  // gist_box_leaf_consistent
  if (GISTPageOpaqueData.of((PageValidateSpecialPointer(entry.page), entry.page.$add(PageHeaderData.of(entry.page).pd_special))).flags & 1) {
    return BoolGetDatum(gist_box_leaf_consistent(DatumGetBoxP(entry.key), query, strategy));
  } else {
    return BoolGetDatum(rtree_internal_consistent(DatumGetBoxP(entry.key), query, strategy));
  }
}

/** Increase BOX b to include addon. */
export function adjustBox(b: BOX, addon: BOX): void {
  if (float8_lt(b.$m.getF64(b.$o /* high.x */), addon.$m.getF64(addon.$o /* high.x */))) {
    b.$m.setF64(b.$o /* high.x */, addon.$m.getF64(addon.$o /* high.x */));
  }
  if (float8_gt(b.$m.getF64(b.$o + 16 /* low.x */), addon.$m.getF64(addon.$o + 16 /* low.x */))) {
    b.$m.setF64(b.$o + 16 /* low.x */, addon.$m.getF64(addon.$o + 16 /* low.x */));
  }
  if (float8_lt(b.$m.getF64(b.$o + 8 /* high.y */), addon.$m.getF64(addon.$o + 8 /* high.y */))) {
    b.$m.setF64(b.$o + 8 /* high.y */, addon.$m.getF64(addon.$o + 8 /* high.y */));
  }
  if (float8_gt(b.$m.getF64(b.$o + 24 /* low.y */), addon.$m.getF64(addon.$o + 24 /* low.y */))) {
    b.$m.setF64(b.$o + 24 /* low.y */, addon.$m.getF64(addon.$o + 24 /* low.y */));
  }
}

/**
 * The GiST Union method for boxes
 *
 * returns the minimal bounding box that encloses all the entries in entryvec
 */
export function gist_box_union(fcinfo: FunctionCallInfoBaseData): Datum {
  const entryvec: GistEntryVector = DatumGetPointer(fcinfo.args[0].value);
  const sizep: Arr<number> = asArr(DatumGetPointer(fcinfo.args[1].value), "i32");
  let numranges: number = 0;
  let i: number = 0;
  let cur: BOX = null;
  let pageunion: BOX = null;
  numranges = entryvec.n;
  pageunion = BOX.palloc();
  cur = DatumGetBoxP(entryvec.vector[0].key);
  memcpy(pageunion, cur, sizeof(BOX));
  for (i = 1; i < numranges; i++) {
    cur = DatumGetBoxP(entryvec.vector[i].key);
    adjustBox(pageunion, cur);
  }
  sizep[0] = sizeof(BOX);
  return pageunion ?? 0;
}

// We store boxes as boxes in GiST indexes, so we do not need
// compress, decompress, or fetch functions.

/**
 * The GiST Penalty method for boxes (also used for points)
 *
 * As in the R-tree paper, we use change in area as our penalty metric
 */
export function gist_box_penalty(fcinfo: FunctionCallInfoBaseData): Datum {
  const origentry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const newentry: GISTENTRY = DatumGetPointer(fcinfo.args[1].value);
  const result: Arr<number> = asArr(DatumGetPointer(fcinfo.args[2].value), "f32");
  const origbox: BOX = DatumGetBoxP(origentry.key);
  const newbox: BOX = DatumGetBoxP(newentry.key);
  result[0] = Math.fround(box_penalty(origbox, newbox));
  return result ?? 0;
}

/**
 * Trivial split: half of entries will be placed on one page
 * and another half - to another
 */
export function fallbackSplit(entryvec: GistEntryVector, v: GIST_SPLITVEC): void {
  let i: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let unionL: BOX = null;
  let unionR: BOX = null;
  let nbytes: number = 0;
  maxoff = entryvec.n - 1 & 0xffff;
  nbytes = (maxoff + 2) * 2 | 0;
  v.spl_left = allocArr("u16", nbytes);
  v.spl_right = allocArr("u16", nbytes);
  v.spl_nleft = v.spl_nright = 0;
  for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
    const cur: BOX = DatumGetBoxP(entryvec.vector[i].key);
    if (i <= Math.trunc((maxoff - FirstOffsetNumber + 1) / 2)) {
      v.spl_left[v.spl_nleft] = i;
      if (unionL === null) {
        unionL = BOX.palloc();
        setPlain(unionL, cur, 32);
      } else {
        adjustBox(unionL, cur);
      }
      v.spl_nleft++;
    } else {
      v.spl_right[v.spl_nright] = i;
      if (unionR === null) {
        unionR = BOX.palloc();
        setPlain(unionR, cur, 32);
      } else {
        adjustBox(unionR, cur);
      }
      v.spl_nright++;
    }
  }
  v.spl_ldatum = BoxPGetDatum(unionL);
  v.spl_rdatum = BoxPGetDatum(unionR);
}

// Represents information about an entry that can be placed to either group
// without affecting overlap over selected axis ("common entry").

// Index of entry in the initial array

// Delta between penalties of entry insertion into different groups

// Context for g_box_consider_split. Contains information about currently
// selected split and some general information.

// total number of entries being split

// minimum bounding box across all entries

// Information about currently selected split follows

// true if no split was selected yet

// upper bound of left interval

// lower bound of right interval

// axis of this split

// width of general MBR projection to the
// selected axis

// Interval represents projection of box to axis.

/** Interval comparison function by lower bound of the interval; */
export function interval_cmp_lower(i1: any, i2: any): number {
  const lower1: number = i1.lower;
  const lower2: number = i2.lower;
  return float8_cmp_internal(lower1, lower2);
}

/** Interval comparison function by upper bound of the interval; */
export function interval_cmp_upper(i1: any, i2: any): number {
  const upper1: number = i1.upper;
  const upper2: number = i2.upper;
  return float8_cmp_internal(upper1, upper2);
}

/** Replace negative (or NaN) value with zero. */
export function non_negative(val: number): number {
  if (val >= 0) {
    return val;
  } else {
    return 0;
  }
}

/** Consider replacement of currently selected split with the better one. */
export function g_box_consider_split(context: ConsiderSplitContext, dimNum: number, rightLower: number, minLeftCount: number, leftUpper: number, maxLeftCount: number): void {
  let leftCount: number = 0;
  let rightCount: number = 0;
  let ratio: number = 0;
  let overlap: number = 0;
  let range: number = 0;
  // Calculate entries distribution ratio assuming most uniform distribution
  // of common entries.
  if (minLeftCount >= Math.trunc((context.entriesCount + 1) / 2)) {
    leftCount = minLeftCount;
  } else {
    if (maxLeftCount <= Math.trunc(context.entriesCount / 2)) {
      leftCount = maxLeftCount;
    } else {
      leftCount = Math.trunc(context.entriesCount / 2);
    }
  }
  rightCount = context.entriesCount - leftCount;
  // Ratio of split - quotient between size of lesser group and total
  // entries count.
  ratio = float4_div(Math.fround(leftCount < rightCount ? leftCount : rightCount), Math.fround(context.entriesCount));
  if (ratio > LIMIT_RATIO) {
    let selectthis: boolean = false;
    // The ratio is acceptable, so compare current split with previously
    // selected one. Between splits of one dimension we search for minimal
    // overlap (allowing negative values) and minimal ration (between same
    // overlaps. We switch dimension if find less overlap (non-negative)
    // or less range with same overlap.
    if (dimNum === 0) {
      range = float8_mi(context.boundingBox.x, context.boundingBox.low.x);
    } else {
      range = float8_mi(context.boundingBox.y, context.boundingBox.low.y);
    }
    overlap = Math.fround(float8_div(float8_mi(leftUpper, rightLower), range));
    // If there is no previous selection, select this
    if (context.first) {
      selectthis = true;
    } else if (context.dim === dimNum) {
      // Within the same dimension, choose the new split if it has a
      // smaller overlap, or same overlap but better ratio.
      if (overlap < context.overlap || overlap === context.overlap && ratio > context.ratio) {
        selectthis = true;
      }
    } else {
      // Across dimensions, choose the new split if it has a smaller
      // *non-negative* overlap, or same *non-negative* overlap but
      // bigger range. This condition differs from the one described in
      // the article. On the datasets where leaf MBRs don't overlap
      // themselves, non-overlapping splits (i.e. splits which have zero
      // *non-negative* overlap) are frequently possible. In this case
      // splits tends to be along one dimension, because most distant
      // non-overlapping splits (i.e. having lowest negative overlap)
      // appears to be in the same dimension as in the previous split.
      // Therefore MBRs appear to be very prolonged along another
      // dimension, which leads to bad search performance. Using range
      // as the second split criteria makes MBRs more quadratic. Using
      // *non-negative* overlap instead of overlap as the first split
      // criteria gives to range criteria a chance to matter, because
      // non-overlapping splits are equivalent in this criteria.
      if (non_negative(overlap) < non_negative(context.overlap) || range > context.range && non_negative(overlap) <= non_negative(context.overlap)) {
        selectthis = true;
      }
    }
    if (selectthis) {
      // save information about selected split
      context.first = false;
      context.ratio = ratio;
      context.range = range;
      context.overlap = overlap;
      context.rightLower = rightLower;
      context.leftUpper = leftUpper;
      context.dim = dimNum;
    }
  }
}

/** Compare common entries by their deltas. */
export function common_entry_cmp(i1: any, i2: any): number {
  const delta1: number = i1.delta;
  const delta2: number = i2.delta;
  return float8_cmp_internal(delta1, delta2);
}

/**
 * Double sorting split algorithm. This is used for both boxes and points.
 *
 * The algorithm finds split of boxes by considering splits along each axis.
 * Each entry is first projected as an interval on the X-axis, and different
 * ways to split the intervals into two groups are considered, trying to
 * minimize the overlap of the groups. Then the same is repeated for the
 * Y-axis, and the overall best split is chosen. The quality of a split is
 * determined by overlap along that axis and some other criteria (see
 * g_box_consider_split).
 *
 * After that, all the entries are divided into three groups:
 *
 * 1) Entries which should be placed to the left group
 * 2) Entries which should be placed to the right group
 * 3) "Common entries" which can be placed to any of groups without affecting
 *   of overlap along selected axis.
 *
 * The common entries are distributed by minimizing penalty.
 *
 * For details see:
 * "A new double sorting-based node splitting algorithm for R-tree", A. Korotkov
 * http://syrcose.ispras.ru/2011/files/SYRCoSE2011_Proceedings.pdf#page=36
 */
export function gist_box_picksplit(fcinfo: FunctionCallInfoBaseData): Datum {
  const entryvec: GistEntryVector = DatumGetPointer(fcinfo.args[0].value);
  const v: GIST_SPLITVEC = DatumGetPointer(fcinfo.args[1].value);
  let i: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let box: BOX = null;
  let leftBox: BOX = null;
  let rightBox: BOX = null;
  let dim: number = 0;
  let commonEntriesCount: number = 0;
  let intervalsLower: SplitInterval = null;
  let intervalsUpper: SplitInterval = null;
  let commonEntries: CommonEntry = null;
  let nentries: number = 0;
  const context = new ConsiderSplitContext();
  maxoff = entryvec.n - 1 & 0xffff;
  nentries = context.entriesCount = maxoff - FirstOffsetNumber + 1;
  // Allocate arrays for intervals along axes
  intervalsLower = allocObjs(SplitInterval, nentries);
  intervalsUpper = allocObjs(SplitInterval, nentries);
  // Calculate the overall minimum bounding box over all the entries.
  for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
    box = DatumGetBoxP(entryvec.vector[i].key);
    if (i === FirstOffsetNumber) {
      setPlain(context.boundingBox, box, 32);
    } else {
      adjustBox(context.boundingBox, box);
    }
  }
  // Iterate over axes for optimal split searching.
  context.first = true; // nothing selected yet
  for (dim = 0; dim < 2; dim++) {
    let leftUpper: number = 0;
    let rightLower: number = 0;
    let i1: number = 0;
    let i2: number = 0;
    // Project each entry as an interval on the selected axis.
    for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
      box = DatumGetBoxP(entryvec.vector[i].key);
      if (dim === 0) {
        SplitInterval.at(intervalsLower, i - FirstOffsetNumber).lower = box.$m.getF64(box.$o + 16 /* low.x */);
        SplitInterval.at(intervalsLower, i - FirstOffsetNumber).upper = box.$m.getF64(box.$o /* high.x */);
      } else {
        SplitInterval.at(intervalsLower, i - FirstOffsetNumber).lower = box.$m.getF64(box.$o + 24 /* low.y */);
        SplitInterval.at(intervalsLower, i - FirstOffsetNumber).upper = box.$m.getF64(box.$o + 8 /* high.y */);
      }
    }
    // Make two arrays of intervals: one sorted by lower bound and another
    // sorted by upper bound.
    copyAs(intervalsUpper, "obj", intervalsLower, "obj", SplitInterval.$size * nentries);
    pg_qsort(intervalsLower, nentries, SplitInterval.$size, interval_cmp_lower);
    pg_qsort(intervalsUpper, nentries, SplitInterval.$size, interval_cmp_upper);
    // The goal is to form a left and right interval, so that every entry
    // interval is contained by either left or right interval (or both).
    //
    // For example, with the intervals (0,1), (1,3), (2,3), (2,4):
    //
    // 0 1 2 3 4
    // +-+
    //  +---+
    //    +-+
    //    +---+
    //
    // The left and right intervals are of the form (0,a) and (b,4).
    // We first consider splits where b is the lower bound of an entry.
    // We iterate through all entries, and for each b, calculate the
    // smallest possible a. Then we consider splits where a is the
    // upper bound of an entry, and for each a, calculate the greatest
    // possible b.
    //
    // In the above example, the first loop would consider splits:
    // b=0: (0,1)-(0,4)
    // b=1: (0,1)-(1,4)
    // b=2: (0,3)-(2,4)
    //
    // And the second loop:
    // a=1: (0,1)-(1,4)
    // a=3: (0,3)-(2,4)
    // a=4: (0,4)-(2,4)
    // Iterate over lower bound of right group, finding smallest possible
    // upper bound of left group.
    i1 = 0;
    i2 = 0;
    rightLower = SplitInterval.at(intervalsLower, i1).lower;
    leftUpper = SplitInterval.at(intervalsUpper, i2).lower;
    while (true) {
      // Find next lower bound of right group.
      while (i1 < nentries && float8_eq(rightLower, SplitInterval.at(intervalsLower, i1).lower)) {
        if (float8_lt(leftUpper, SplitInterval.at(intervalsLower, i1).upper)) {
          leftUpper = SplitInterval.at(intervalsLower, i1).upper;
        }
        i1++;
      }
      if (i1 >= nentries) {
        break;
      }
      rightLower = SplitInterval.at(intervalsLower, i1).lower;
      // Find count of intervals which anyway should be placed to the
      // left group.
      while (i2 < nentries && float8_le(SplitInterval.at(intervalsUpper, i2).upper, leftUpper)) {
        i2++;
      }
      // Consider found split.
      g_box_consider_split(context, dim, rightLower, i1, leftUpper, i2);
    }
    // Iterate over upper bound of left group finding greatest possible
    // lower bound of right group.
    i1 = nentries - 1;
    i2 = nentries - 1;
    rightLower = SplitInterval.at(intervalsLower, i1).upper;
    leftUpper = SplitInterval.at(intervalsUpper, i2).upper;
    while (true) {
      // Find next upper bound of left group.
      while (i2 >= 0 && float8_eq(leftUpper, SplitInterval.at(intervalsUpper, i2).upper)) {
        if (float8_gt(rightLower, SplitInterval.at(intervalsUpper, i2).lower)) {
          rightLower = SplitInterval.at(intervalsUpper, i2).lower;
        }
        i2--;
      }
      if (i2 < 0) {
        break;
      }
      leftUpper = SplitInterval.at(intervalsUpper, i2).upper;
      // Find count of intervals which anyway should be placed to the
      // right group.
      while (i1 >= 0 && float8_ge(SplitInterval.at(intervalsLower, i1).lower, rightLower)) {
        i1--;
      }
      // Consider found split.
      g_box_consider_split(context, dim, rightLower, i1 + 1, leftUpper, i2 + 1);
    }
  }
  // If we failed to find any acceptable splits, use trivial split.
  if (context.first) {
    fallbackSplit(entryvec, v);
    return v ?? 0;
  }
  // Ok, we have now selected the split across one axis.
  //
  // While considering the splits, we already determined that there will be
  // enough entries in both groups to reach the desired ratio, but we did
  // not memorize which entries go to which group. So determine that now.
  // Allocate vectors for results
  v.spl_left = numbers(Uint16Array, nentries);
  v.spl_right = numbers(Uint16Array, nentries);
  v.spl_nleft = 0;
  v.spl_nright = 0;
  // Allocate bounding boxes of left and right groups
  leftBox = BOX.palloc();
  rightBox = BOX.palloc();
  // Allocate an array for "common entries" - entries which can be placed to
  // either group without affecting overlap along selected axis.
  commonEntriesCount = 0;
  commonEntries = allocObjs(CommonEntry, nentries);
  // Helper macros to place an entry in the left or right group
  // Distribute entries which can be distributed unambiguously, and collect
  // common entries.
  for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
    let lower: number = 0;
    let upper: number = 0;
    // Get upper and lower bounds along selected axis.
    box = DatumGetBoxP(entryvec.vector[i].key);
    if (context.dim === 0) {
      lower = box.$m.getF64(box.$o + 16 /* low.x */);
      upper = box.$m.getF64(box.$o /* high.x */);
    } else {
      lower = box.$m.getF64(box.$o + 24 /* low.y */);
      upper = box.$m.getF64(box.$o + 8 /* high.y */);
    }
    if (float8_le(upper, context.leftUpper)) {
      // Fits to the left group
      if (float8_ge(lower, context.rightLower)) {
        // Fits also to the right group, so "common entry"
        CommonEntry.at(commonEntries, commonEntriesCount++).index = i;
      } else {
        // Doesn't fit to the right group, so join to the left group
        if (v.spl_nleft > 0) {
          adjustBox(leftBox, box);
        } else {
          setPlain(leftBox, box, 32);
        }
        v.spl_left[v.spl_nleft++] = i;
      }
    } else {
      // Each entry should fit on either left or right group. Since this
      // entry didn't fit on the left group, it better fit in the right
      // group.
      // Doesn't fit to the left group, so join to the right group
      if (v.spl_nright > 0) {
        adjustBox(rightBox, box);
      } else {
        setPlain(rightBox, box, 32);
      }
      v.spl_right[v.spl_nright++] = i;
    }
  }
  // Distribute "common entries", if any.
  if (commonEntriesCount > 0) {
    // Calculate minimum number of entries that must be placed in both
    // groups, to reach LIMIT_RATIO.
    const m: number = Math.trunc(ceil(LIMIT_RATIO * nentries));
    // Calculate delta between penalties of join "common entries" to
    // different groups.
    for (i = 0; i < commonEntriesCount; i++) {
      box = DatumGetBoxP(entryvec.vector[CommonEntry.at(commonEntries, i).index].key);
      CommonEntry.at(commonEntries, i).delta = fabs(float8_mi(box_penalty(leftBox, box), box_penalty(rightBox, box)));
    }
    // Sort "common entries" by calculated deltas in order to distribute
    // the most ambiguous entries first.
    pg_qsort(commonEntries, commonEntriesCount, CommonEntry.$size, common_entry_cmp);
    // Distribute "common entries" between groups.
    for (i = 0; i < commonEntriesCount; i++) {
      box = DatumGetBoxP(entryvec.vector[CommonEntry.at(commonEntries, i).index].key);
      // Check if we have to place this entry in either group to achieve
      // LIMIT_RATIO.
      if (v.spl_nleft + (commonEntriesCount - i) <= m) {
        if (v.spl_nleft > 0) {
          adjustBox(leftBox, box);
        } else {
          setPlain(leftBox, box, 32);
        }
        v.spl_left[v.spl_nleft++] = CommonEntry.at(commonEntries, i).index & 0xffff;
      } else if (v.spl_nright + (commonEntriesCount - i) <= m) {
        if (v.spl_nright > 0) {
          adjustBox(rightBox, box);
        } else {
          setPlain(rightBox, box, 32);
        }
        v.spl_right[v.spl_nright++] = CommonEntry.at(commonEntries, i).index & 0xffff;
      } else {
        // Otherwise select the group by minimal penalty
        if (box_penalty(leftBox, box) < box_penalty(rightBox, box)) {
          if (v.spl_nleft > 0) {
            adjustBox(leftBox, box);
          } else {
            setPlain(leftBox, box, 32);
          }
          v.spl_left[v.spl_nleft++] = CommonEntry.at(commonEntries, i).index & 0xffff;
        } else {
          if (v.spl_nright > 0) {
            adjustBox(rightBox, box);
          } else {
            setPlain(rightBox, box, 32);
          }
          v.spl_right[v.spl_nright++] = CommonEntry.at(commonEntries, i).index & 0xffff;
        }
      }
    }
  }
  v.spl_ldatum = leftBox ?? 0;
  v.spl_rdatum = rightBox ?? 0;
  return v ?? 0;
}

/**
 * Equality method
 *
 * This is used for boxes, points, circles, and polygons, all of which store
 * boxes as GiST index entries.
 *
 * Returns true only when boxes are exactly the same.  We can't use fuzzy
 * comparisons here without breaking index consistency; therefore, this isn't
 * equivalent to box_same().
 */
export function gist_box_same(fcinfo: FunctionCallInfoBaseData): Datum {
  const b1: BOX = DatumGetBoxP(fcinfo.args[0].value);
  const b2: BOX = DatumGetBoxP(fcinfo.args[1].value);
  const result: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[2].value), "bool");
  if (b1 !== null && b2 !== null) {
    result[0] = float8_eq(b1.$m.getF64(b1.$o + 16 /* low.x */), b2.$m.getF64(b2.$o + 16 /* low.x */)) && float8_eq(b1.$m.getF64(b1.$o + 24 /* low.y */), b2.$m.getF64(b2.$o + 24 /* low.y */)) && float8_eq(b1.$m.getF64(b1.$o /* high.x */), b2.$m.getF64(b2.$o /* high.x */)) && float8_eq(b1.$m.getF64(b1.$o + 8 /* high.y */), b2.$m.getF64(b2.$o + 8 /* high.y */));
  } else {
    result[0] = b1 === null && b2 === null;
  }
  return result ?? 0;
}

/** Leaf-level consistency for boxes: just apply the query operator */
export function gist_box_leaf_consistent(key: BOX, query: BOX, strategy: StrategyNumber): boolean {
  let retval: boolean = false;
  switch (strategy) {
    case RTLeftStrategyNumber:
      retval = DatumGetBool(DirectFunctionCall2Coll(box_left, 0, key ?? 0, query ?? 0));
      break;
    case RTOverLeftStrategyNumber:
      retval = DatumGetBool(DirectFunctionCall2Coll(box_overleft, 0, key ?? 0, query ?? 0));
      break;
    case RTOverlapStrategyNumber:
      retval = DatumGetBool(DirectFunctionCall2Coll(box_overlap, 0, key ?? 0, query ?? 0));
      break;
    case RTOverRightStrategyNumber:
      retval = DatumGetBool(DirectFunctionCall2Coll(box_overright, 0, key ?? 0, query ?? 0));
      break;
    case RTRightStrategyNumber:
      retval = DatumGetBool(DirectFunctionCall2Coll(box_right, 0, key ?? 0, query ?? 0));
      break;
    case RTSameStrategyNumber:
      retval = DatumGetBool(DirectFunctionCall2Coll(box_same, 0, key ?? 0, query ?? 0));
      break;
    case RTContainsStrategyNumber:
      retval = DatumGetBool(DirectFunctionCall2Coll(box_contain, 0, key ?? 0, query ?? 0));
      break;
    case RTContainedByStrategyNumber:
      retval = DatumGetBool(DirectFunctionCall2Coll(box_contained, 0, key ?? 0, query ?? 0));
      break;
    case RTOverBelowStrategyNumber:
      retval = DatumGetBool(DirectFunctionCall2Coll(box_overbelow, 0, key ?? 0, query ?? 0));
      break;
    case RTBelowStrategyNumber:
      retval = DatumGetBool(DirectFunctionCall2Coll(box_below, 0, key ?? 0, query ?? 0));
      break;
    case RTAboveStrategyNumber:
      retval = DatumGetBool(DirectFunctionCall2Coll(box_above, 0, key ?? 0, query ?? 0));
      break;
    case RTOverAboveStrategyNumber:
      retval = DatumGetBool(DirectFunctionCall2Coll(box_overabove, 0, key ?? 0, query ?? 0));
      break;
    default:
      throw elog(21, $c, 940, 'gist_box_leaf_consistent')("unrecognized strategy number: %d", strategy);
      retval = false; // keep compiler quiet
      break;
  }
  return retval;
}

// Common rtree functions (for boxes, polygons, and circles)

/**
 * Internal-page consistency for all these types
 *
 * We can use the same function since all types use bounding boxes as the
 * internal-page representation.
 */
export function rtree_internal_consistent(key: BOX, query: BOX, strategy: StrategyNumber): boolean {
  let retval: boolean = false;
  switch (strategy) {
    case RTLeftStrategyNumber:
      retval = !DatumGetBool(DirectFunctionCall2Coll(box_overright, 0, key ?? 0, query ?? 0));
      break;
    case RTOverLeftStrategyNumber:
      retval = !DatumGetBool(DirectFunctionCall2Coll(box_right, 0, key ?? 0, query ?? 0));
      break;
    case RTOverlapStrategyNumber:
      retval = DatumGetBool(DirectFunctionCall2Coll(box_overlap, 0, key ?? 0, query ?? 0));
      break;
    case RTOverRightStrategyNumber:
      retval = !DatumGetBool(DirectFunctionCall2Coll(box_left, 0, key ?? 0, query ?? 0));
      break;
    case RTRightStrategyNumber:
      retval = !DatumGetBool(DirectFunctionCall2Coll(box_overleft, 0, key ?? 0, query ?? 0));
      break;
    case RTSameStrategyNumber:
    case RTContainsStrategyNumber:
      retval = DatumGetBool(DirectFunctionCall2Coll(box_contain, 0, key ?? 0, query ?? 0));
      break;
    case RTContainedByStrategyNumber:
      retval = DatumGetBool(DirectFunctionCall2Coll(box_overlap, 0, key ?? 0, query ?? 0));
      break;
    case RTOverBelowStrategyNumber:
      retval = !DatumGetBool(DirectFunctionCall2Coll(box_above, 0, key ?? 0, query ?? 0));
      break;
    case RTBelowStrategyNumber:
      retval = !DatumGetBool(DirectFunctionCall2Coll(box_overabove, 0, key ?? 0, query ?? 0));
      break;
    case RTAboveStrategyNumber:
      retval = !DatumGetBool(DirectFunctionCall2Coll(box_overbelow, 0, key ?? 0, query ?? 0));
      break;
    case RTOverAboveStrategyNumber:
      retval = !DatumGetBool(DirectFunctionCall2Coll(box_below, 0, key ?? 0, query ?? 0));
      break;
    default:
      throw elog(21, $c, 1021, 'rtree_internal_consistent')("unrecognized strategy number: %d", strategy);
      retval = false; // keep compiler quiet
      break;
  }
  return retval;
}

// Polygon ops

/** GiST compress for polygons: represent a polygon by its bounding box */
export function gist_poly_compress(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  let retval: GISTENTRY = null;
  if (entry.leafkey) {
    const in_: POLYGON = DatumGetPolygonP(entry.key);
    let r: BOX = null;
    r = BOX.palloc();
    memcpy(r, in_.boundbox, sizeof(BOX));
    retval = new GISTENTRY();
    retval.key = r ?? 0;
    retval.rel = entry.rel;
    retval.page = entry.page;
    retval.offset = entry.offset;
    retval.leafkey = false;
  } else {
    retval = entry;
  }
  return retval ?? 0;
}

/** The GiST Consistent method for polygons */
export function gist_poly_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const query: POLYGON = DatumGetPolygonP(fcinfo.args[1].value);
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[2].value);
  const recheck: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[4].value), "bool");
  let result: boolean = false;
  // All cases served by this function are inexact
  recheck[0] = true;
  if (DatumGetBoxP(entry.key) === null || query === null) {
    return BoolGetDatum(false);
  }
  // Since the operators require recheck anyway, we can just use
  // rtree_internal_consistent even at leaf nodes.  (This works in part
  // because the index entries are bounding boxes not polygons.)
  result = rtree_internal_consistent(DatumGetBoxP(entry.key), query.boundbox, strategy);
  // Avoid memory leak if supplied poly is toasted
  if (!samePtr(query, POLYGON.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(query);
  }
  return BoolGetDatum(result);
}

// Circle ops

/** GiST compress for circles: represent a circle by its bounding box */
export function gist_circle_compress(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  let retval: GISTENTRY = null;
  if (entry.leafkey) {
    const in_: CIRCLE = DatumGetCircleP(entry.key);
    let r: BOX = null;
    r = BOX.palloc();
    r.$m.setF64(r.$o /* high.x */, float8_pl(in_.$m.getF64(in_.$o /* center.x */), in_.radius));
    r.$m.setF64(r.$o + 16 /* low.x */, float8_mi(in_.$m.getF64(in_.$o /* center.x */), in_.radius));
    r.$m.setF64(r.$o + 8 /* high.y */, float8_pl(in_.$m.getF64(in_.$o + 8 /* center.y */), in_.radius));
    r.$m.setF64(r.$o + 24 /* low.y */, float8_mi(in_.$m.getF64(in_.$o + 8 /* center.y */), in_.radius));
    retval = new GISTENTRY();
    retval.key = r ?? 0;
    retval.rel = entry.rel;
    retval.page = entry.page;
    retval.offset = entry.offset;
    retval.leafkey = false;
  } else {
    retval = entry;
  }
  return retval ?? 0;
}

/** The GiST Consistent method for circles */
export function gist_circle_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const query: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[2].value);
  const recheck: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[4].value), "bool");
  let result: boolean = false;
  // All cases served by this function are inexact
  recheck[0] = true;
  if (DatumGetBoxP(entry.key) === null || query === null) {
    return BoolGetDatum(false);
  }
  const bbox = BOX.alloc();
  // Since the operators require recheck anyway, we can just use
  // rtree_internal_consistent even at leaf nodes.  (This works in part
  // because the index entries are bounding boxes not circles.)
  bbox.$m.setF64(bbox.$o /* high.x */, float8_pl(query.$m.getF64(query.$o /* center.x */), query.radius));
  bbox.$m.setF64(bbox.$o + 16 /* low.x */, float8_mi(query.$m.getF64(query.$o /* center.x */), query.radius));
  bbox.$m.setF64(bbox.$o + 8 /* high.y */, float8_pl(query.$m.getF64(query.$o + 8 /* center.y */), query.radius));
  bbox.$m.setF64(bbox.$o + 24 /* low.y */, float8_mi(query.$m.getF64(query.$o + 8 /* center.y */), query.radius));
  result = rtree_internal_consistent(DatumGetBoxP(entry.key), bbox, strategy);
  return BoolGetDatum(result);
}

/** Point ops */
export function gist_point_compress(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  if (entry.leafkey) { // Point, actually
    const box: BOX = BOX.palloc();
    const point: Point = DatumGetPointP(entry.key);
    const retval: GISTENTRY = new GISTENTRY();
    setPlain(box, setPlain(box.low, point, 16), 16);
    retval.key = BoxPGetDatum(box);
    retval.rel = entry.rel;
    retval.page = entry.page;
    retval.offset = entry.offset;
    retval.leafkey = false;
    return retval ?? 0;
  }
  return entry ?? 0;
}

/**
 * GiST Fetch method for point
 *
 * Get point coordinates from its bounding box coordinates and form new
 * gistentry.
 */
export function gist_point_fetch(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const in_: BOX = DatumGetBoxP(entry.key);
  let r: Point = null;
  let retval: GISTENTRY = null;
  retval = new GISTENTRY();
  r = Point.palloc();
  r.x = in_.$m.getF64(in_.$o /* high.x */);
  r.y = in_.$m.getF64(in_.$o + 8 /* high.y */);
  retval.key = r ?? 0;
  retval.rel = entry.rel;
  retval.page = entry.page;
  retval.offset = entry.offset;
  retval.leafkey = false;
  return retval ?? 0;
}

export function computeDistance(isLeaf: boolean, box: BOX, point: Point): number {
  let result: number = 0;
  if (isLeaf) {
    // simple point to point distance
    result = DatumGetFloat8(DirectFunctionCall2Coll(point_distance, 0, PointPGetDatum(point), PointPGetDatum(box.low)));
  } else if (point.x <= box.$m.getF64(box.$o /* high.x */) && point.x >= box.$m.getF64(box.$o + 16 /* low.x */) && point.y <= box.$m.getF64(box.$o + 8 /* high.y */) && point.y >= box.$m.getF64(box.$o + 24 /* low.y */)) {
    // point inside the box
    result = 0;
  } else if (point.x <= box.$m.getF64(box.$o /* high.x */) && point.x >= box.$m.getF64(box.$o + 16 /* low.x */)) {
    // point is over or below box
    if (point.y > box.$m.getF64(box.$o + 8 /* high.y */)) {
      result = float8_mi(point.y, box.$m.getF64(box.$o + 8 /* high.y */));
    } else if (point.y < box.$m.getF64(box.$o + 24 /* low.y */)) {
      result = float8_mi(box.$m.getF64(box.$o + 24 /* low.y */), point.y);
    } else {
      throw elog(21, $c, 1248, 'computeDistance')("inconsistent point values");
    }
  } else if (point.y <= box.$m.getF64(box.$o + 8 /* high.y */) && point.y >= box.$m.getF64(box.$o + 24 /* low.y */)) {
    // point is to left or right of box
    if (point.x > box.$m.getF64(box.$o /* high.x */)) {
      result = float8_mi(point.x, box.$m.getF64(box.$o /* high.x */));
    } else if (point.x < box.$m.getF64(box.$o + 16 /* low.x */)) {
      result = float8_mi(box.$m.getF64(box.$o + 16 /* low.x */), point.x);
    } else {
      throw elog(21, $c, 1259, 'computeDistance')("inconsistent point values");
    }
  } else {
    // closest point will be a vertex
    let subresult: number = 0;
    result = DatumGetFloat8(DirectFunctionCall2Coll(point_distance, 0, PointPGetDatum(point), PointPGetDatum(box.low)));
    subresult = DatumGetFloat8(DirectFunctionCall2Coll(point_distance, 0, PointPGetDatum(point), PointPGetDatum(box)));
    if (result > subresult) {
      result = subresult;
    }
    const p = Point.alloc();
    p.x = box.$m.getF64(box.$o + 16 /* low.x */);
    p.y = box.$m.getF64(box.$o + 8 /* high.y */);
    subresult = DatumGetFloat8(DirectFunctionCall2Coll(point_distance, 0, PointPGetDatum(point), PointPGetDatum(p)));
    if (result > subresult) {
      result = subresult;
    }
    p.x = box.$m.getF64(box.$o /* high.x */);
    p.y = box.$m.getF64(box.$o + 24 /* low.y */);
    subresult = DatumGetFloat8(DirectFunctionCall2Coll(point_distance, 0, PointPGetDatum(point), PointPGetDatum(p)));
    if (result > subresult) {
      result = subresult;
    }
  }
  return result;
}

export function gist_point_consistent_internal(strategy: StrategyNumber, isLeaf: boolean, key: BOX, query: Point): boolean {
  let result: boolean = false;
  switch (strategy) {
    case RTLeftStrategyNumber:
      result = FPlt(key.$m.getF64(key.$o + 16 /* low.x */), query.x);
      break;
    case RTRightStrategyNumber:
      result = FPgt(key.$m.getF64(key.$o /* high.x */), query.x);
      break;
    case RTAboveStrategyNumber:
      result = FPgt(key.$m.getF64(key.$o + 8 /* high.y */), query.y);
      break;
    case RTBelowStrategyNumber:
      result = FPlt(key.$m.getF64(key.$o + 24 /* low.y */), query.y);
      break;
    case RTSameStrategyNumber:
      if (isLeaf) {
        // key.high must equal key.low, so we can disregard it
        result = FPeq(key.$m.getF64(key.$o + 16 /* low.x */), query.x) && FPeq(key.$m.getF64(key.$o + 24 /* low.y */), query.y);
      } else {
        result = FPle(query.x, key.$m.getF64(key.$o /* high.x */)) && FPge(query.x, key.$m.getF64(key.$o + 16 /* low.x */)) && FPle(query.y, key.$m.getF64(key.$o + 8 /* high.y */)) && FPge(query.y, key.$m.getF64(key.$o + 24 /* low.y */));
      }
      break;
    default:
      throw elog(21, $c, 1325, 'gist_point_consistent_internal')("unrecognized strategy number: %d", strategy);
      result = false; // keep compiler quiet
      break;
  }
  return result;
}

export function gist_point_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  let strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[2].value);
  const recheck: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[4].value), "bool");
  let result: boolean = false;
  let strategyGroup: StrategyNumber = 0;
  // We have to remap these strategy numbers to get this klugy
  // classification logic to work.
  if (strategy === RTOldBelowStrategyNumber) {
    strategy = RTBelowStrategyNumber;
  } else if (strategy === RTOldAboveStrategyNumber) {
    strategy = RTAboveStrategyNumber;
  }
  strategyGroup = Math.trunc(strategy / GeoStrategyNumberOffset) & 0xffff;
  switch (strategyGroup) {
    case PointStrategyNumberGroup:
      result = gist_point_consistent_internal(strategy % GeoStrategyNumberOffset & 0xffff, (GISTPageOpaqueData.of((PageValidateSpecialPointer(entry.page), entry.page.$add(PageHeaderData.of(entry.page).pd_special))).flags & 1) !== 0, DatumGetBoxP(entry.key), DatumGetPointP(fcinfo.args[1].value));
      recheck[0] = false;
      break;
    case BoxStrategyNumberGroup:
      {
        // The only operator in this group is point <@ box (on_pb), so
        // we needn't examine strategy again.
        //
        // For historical reasons, on_pb uses exact rather than fuzzy
        // comparisons.  We could use box_overlap when at an internal
        // page, but that would lead to possibly visiting child pages
        // uselessly, because box_overlap uses fuzzy comparisons.
        // Instead we write a non-fuzzy overlap test.  The same code
        // will also serve for leaf-page tests, since leaf keys have
        // high == low.
        let query: BOX = null;
        let key: BOX = null;
        query = DatumGetBoxP(fcinfo.args[1].value);
        key = DatumGetBoxP(entry.key);
        result = key.$m.getF64(key.$o /* high.x */) >= query.$m.getF64(query.$o + 16 /* low.x */) && key.$m.getF64(key.$o + 16 /* low.x */) <= query.$m.getF64(query.$o /* high.x */) && key.$m.getF64(key.$o + 8 /* high.y */) >= query.$m.getF64(query.$o + 24 /* low.y */) && key.$m.getF64(key.$o + 24 /* low.y */) <= query.$m.getF64(query.$o + 8 /* high.y */);
        recheck[0] = false;
      }
      break;
    case PolygonStrategyNumberGroup:
      {
        const query: POLYGON = DatumGetPolygonP(fcinfo.args[1].value);
        result = DatumGetBool(DirectFunctionCall5Coll(gist_poly_consistent, 0, entry ?? 0, PolygonPGetDatum(query), Int16GetDatum(3), 0, recheck ?? 0));
        if ((GISTPageOpaqueData.of((PageValidateSpecialPointer(entry.page), entry.page.$add(PageHeaderData.of(entry.page).pd_special))).flags & 1) !== 0 && result) {
          // We are on leaf page and quick check shows overlapping
          // of polygon's bounding box and point
          const box: BOX = DatumGetBoxP(entry.key);
          result = DatumGetBool(DirectFunctionCall2Coll(poly_contain_pt, 0, PolygonPGetDatum(query), PointPGetDatum(box)));
          recheck[0] = false;
        }
      }
      break;
    case CircleStrategyNumberGroup:
      {
        const query: CIRCLE = DatumGetCircleP(fcinfo.args[1].value);
        result = DatumGetBool(DirectFunctionCall5Coll(gist_circle_consistent, 0, entry ?? 0, CirclePGetDatum(query), Int16GetDatum(3), 0, recheck ?? 0));
        if ((GISTPageOpaqueData.of((PageValidateSpecialPointer(entry.page), entry.page.$add(PageHeaderData.of(entry.page).pd_special))).flags & 1) !== 0 && result) {
          // We are on leaf page and quick check shows overlapping
          // of polygon's bounding box and point
          const box: BOX = DatumGetBoxP(entry.key);
          result = DatumGetBool(DirectFunctionCall2Coll(circle_contain_pt, 0, CirclePGetDatum(query), PointPGetDatum(box)));
          recheck[0] = false;
        }
      }
      break;
    default:
      throw elog(21, $c, 1449, 'gist_point_consistent')("unrecognized strategy number: %d", strategy);
      result = false; // keep compiler quiet
      break;
  }
  return BoolGetDatum(result);
}

export function gist_point_distance(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[2].value);
  let distance: number = 0;
  const strategyGroup: StrategyNumber = Math.trunc(strategy / GeoStrategyNumberOffset) & 0xffff;
  switch (strategyGroup) {
    case PointStrategyNumberGroup:
      distance = computeDistance((GISTPageOpaqueData.of((PageValidateSpecialPointer(entry.page), entry.page.$add(PageHeaderData.of(entry.page).pd_special))).flags & 1) !== 0, DatumGetBoxP(entry.key), DatumGetPointP(fcinfo.args[1].value));
      break;
    default:
      throw elog(21, $c, 1473, 'gist_point_distance')("unrecognized strategy number: %d", strategy);
      distance = 0; // keep compiler quiet
      break;
  }
  return Float8GetDatum(distance);
}

export function gist_bbox_distance(entry: GISTENTRY, query: Datum, strategy: StrategyNumber): number {
  let distance: number = 0;
  const strategyGroup: StrategyNumber = Math.trunc(strategy / GeoStrategyNumberOffset) & 0xffff;
  switch (strategyGroup) {
    case PointStrategyNumberGroup:
      distance = computeDistance(false, DatumGetBoxP(entry.key), DatumGetPointP(query));
      break;
    default:
      throw elog(21, $c, 1495, 'gist_bbox_distance')("unrecognized strategy number: %d", strategy);
      distance = 0; // keep compiler quiet
  }
  return distance;
}

export function gist_box_distance(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const query: Datum = fcinfo.args[1].value;
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[2].value);
  let distance: number = 0;
  distance = gist_bbox_distance(entry, query, strategy);
  return Float8GetDatum(distance);
}

/**
 * The inexact GiST distance methods for geometric types that store bounding
 * boxes.
 *
 * Compute lossy distance from point to index entries.  The result is inexact
 * because index entries are bounding boxes, not the exact shapes of the
 * indexed geometric types.  We use distance from point to MBR of index entry.
 * This is a lower bound estimate of distance from point to indexed geometric
 * type.
 */
export function gist_circle_distance(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const query: Datum = fcinfo.args[1].value;
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[2].value);
  const recheck: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[4].value), "bool");
  let distance: number = 0;
  distance = gist_bbox_distance(entry, query, strategy);
  recheck[0] = true;
  return Float8GetDatum(distance);
}

export function gist_poly_distance(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const query: Datum = fcinfo.args[1].value;
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[2].value);
  const recheck: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[4].value), "bool");
  let distance: number = 0;
  distance = gist_bbox_distance(entry, query, strategy);
  recheck[0] = true;
  return Float8GetDatum(distance);
}

// Z-order routines for fast index build

/**
 * Compute Z-value of a point
 *
 * Z-order (also known as Morton Code) maps a two-dimensional point to a
 * single integer, in a way that preserves locality. Points that are close in
 * the two-dimensional space are mapped to integer that are not far from each
 * other. We do that by interleaving the bits in the X and Y components.
 *
 * Morton Code is normally defined only for integers, but the X and Y values
 * of a point are floating point. We expect floats to be in IEEE format.
 */
export function point_zorder_internal(x: number, y: number): bigint {
  const ix: number = ieee_float32_to_uint32(x);
  const iy: number = ieee_float32_to_uint32(y);
  // Interleave the bits
  return part_bits32_by2(ix) | BigInt.asUintN(64, part_bits32_by2(iy) << 1n);
}

/** Interleave 32 bits with zeroes */
export function part_bits32_by2(x: number): bigint {
  let n: bigint = BigInt(x);
  n = (n | BigInt.asUintN(64, n << 16n)) & 281470681808895n;
  n = (n | BigInt.asUintN(64, n << 8n)) & 0xff00ff00ff00ffn;
  n = (n | BigInt.asUintN(64, n << 4n)) & 0xf0f0f0f0f0f0f0fn;
  n = (n | BigInt.asUintN(64, n << 2n)) & 0x3333333333333333n;
  n = (n | BigInt.asUintN(64, n << 1n)) & 0x5555555555555555n;
  return n;
}

/** Convert a 32-bit IEEE float to uint32 in a way that preserves the ordering */
export function ieee_float32_to_uint32(f: number): number {
  // IEEE 754 floating point format
  //
  // IEEE 754 floating point numbers have this format:
  //
  //   exponent (8 bits)
  //   |
  // s eeeeeeee mmmmmmmmmmmmmmmmmmmmmmm
  // |          |
  // sign       mantissa (23 bits)
  //
  // Infinity has all bits in the exponent set and the mantissa is all
  // zeros. Negative infinity is the same but with the sign bit set.
  //
  // NaNs are represented with all bits in the exponent set, and the least
  // significant bit in the mantissa also set. The rest of the mantissa bits
  // can be used to distinguish different kinds of NaNs.
  //
  // The IEEE format has the nice property that when you take the bit
  // representation and interpret it as an integer, the order is preserved,
  // except for the sign. That holds for the +-Infinity values too.
  //
  // Mapping to uint32
  //
  // In order to have a smooth transition from negative to positive numbers,
  // we map floats to unsigned integers like this:
  //
  // x < 0 to range 0-7FFFFFFF
  // x = 0 to value 8000000 (both positive and negative zero)
  // x > 0 to range 8000001-FFFFFFFF
  //
  // We don't care to distinguish different kind of NaNs, so they are all
  // mapped to the same arbitrary value, FFFFFFFF. Because of the IEEE bit
  // representation of NaNs, there aren't any non-NaN values that would be
  // mapped to FFFFFFFF. In fact, there is a range of unused values on both
  // ends of the uint32 space.
  if (Number.isNaN(f)) {
    return 0xffffffff;
  } else {
    const u = Anon_gistproc_c_1655.alloc();
    u.f = f;
    // Check the sign bit
    if ((u.i & 0x80000000) >>> 0 !== 0) {
      // Map the negative value to range 0-7FFFFFFF. This flips the sign
      // bit to 0 in the same instruction. // can be -0
      u.i = (u.i ^ 0xffffffff) >>> 0;
    } else {
      // Map the positive value (or 0) to range 80000000-FFFFFFFF
      u.i = (u.i | 0x80000000) >>> 0;
    }
    return u.i;
  }
}

/** Compare the Z-order of points */
export function gist_bbox_zorder_cmp(a: Datum, b: Datum, ssup: SortSupportData): number {
  const p1: Point = DatumGetBoxP(a).low;
  const p2: Point = DatumGetBoxP(b).low;
  let z1: bigint = 0n;
  let z2: bigint = 0n;
  // Do a quick check for equality first. It's not clear if this is worth it
  // in general, but certainly is when used as tie-breaker with abbreviated
  // keys,
  if (p1.x === p2.x && p1.y === p2.y) {
    return 0;
  }
  z1 = point_zorder_internal(Math.fround(p1.x), Math.fround(p1.y));
  z2 = point_zorder_internal(Math.fround(p2.x), Math.fround(p2.y));
  if (z1 > z2) {
    return 1;
  } else if (z1 < z2) {
    return -1;
  } else {
    return 0;
  }
}

/**
 * Abbreviated version of Z-order comparison
 *
 * The abbreviated format is a Z-order value computed from the two 32-bit
 * floats.  Now that sizeof(Datum) is always 8, the 64-bit Z-order value
 * always fits fully in the abbreviated Datum.
 */
export function gist_bbox_zorder_abbrev_convert(original: Datum, ssup: SortSupportData): Datum {
  const p: Point = DatumGetBoxP(original).low;
  let z: bigint = 0n;
  z = point_zorder_internal(Math.fround(p.x), Math.fround(p.y));
  return UInt64GetDatum(z);
}

/**
 * We never consider aborting the abbreviation.
 *
 * On 64-bit systems, the abbreviation is not lossy so it is always
 * worthwhile. (Perhaps it's not on 32-bit systems, but we don't bother
 * with logic to decide.)
 */
export function gist_bbox_zorder_abbrev_abort(memtupcount: number, ssup: SortSupportData): boolean {
  return false;
}

/** Sort support routine for fast GiST index build by sorting. */
export function gist_point_sortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  if (ssup.abbreviate) {
    ssup.comparator = ssup_datum_unsigned_cmp;
    ssup.abbrev_converter = gist_bbox_zorder_abbrev_convert;
    ssup.abbrev_abort = gist_bbox_zorder_abbrev_abort;
    ssup.abbrev_full_comparator = gist_bbox_zorder_cmp;
  } else {
    ssup.comparator = gist_bbox_zorder_cmp;
  }
  return 0;
}

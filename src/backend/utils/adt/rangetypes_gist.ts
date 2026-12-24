// rangetypes_gist.c
//   GiST support for range types.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/rangetypes_gist.c
import { datumCopy } from './datum.ts';
import { multirange_contains_range_internal, multirange_get_bounds, multirange_get_typcache, multirange_get_union_range, range_adjacent_multirange_internal, range_after_multirange_internal, range_before_multirange_internal, range_contains_multirange_internal, range_overlaps_multirange_internal, range_overleft_multirange_internal, range_overright_multirange_internal } from './multirangetypes.ts';
import { make_range, range_adjacent_internal, range_after_internal, range_before_internal, range_cmp_bounds, range_contained_by_internal, range_contains_elem_internal, range_contains_internal, range_deserialize, range_eq_internal, range_get_flags, range_get_typcache, range_overlaps_internal, range_overleft_internal, range_overright_internal, range_set_contain_empty } from './rangetypes.ts';
import { FunctionCall2Coll } from '../fmgr/fmgr.ts';
import { GISTENTRY, GISTPageOpaqueData } from '../../../include/access/gist.ts';
import { ANYMULTIRANGEOID, ANYRANGEOID } from '../../../include/catalog/pg_type_d.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { FirstOffsetNumber } from '../../../include/storage/off.ts';
import { get_float4_infinity } from '../../../include/utils/float.inline.ts';
import { DatumGetMultirangeTypeP } from '../../../include/utils/multirangetypes.inline.ts';
import { RANGESTRAT_ADJACENT, RANGESTRAT_AFTER, RANGESTRAT_BEFORE, RANGESTRAT_CONTAINED_BY, RANGESTRAT_CONTAINS, RANGESTRAT_CONTAINS_ELEM, RANGESTRAT_EQ, RANGESTRAT_OVERLAPS, RANGESTRAT_OVERLEFT, RANGESTRAT_OVERRIGHT, RANGE_CONTAIN_EMPTY, RANGE_EMPTY, RANGE_LB_INF, RANGE_UB_INF, RangeBound, RangeType } from '../../../include/utils/rangetypes.ts';
import { DatumGetRangeTypeP, RangeTypePGetDatum } from '../../../include/utils/rangetypes.inline.ts';
import { Arr, Datum, Layout, Struct, allocArr, allocObjs, asArr, bare, copyAs, elemAt, fillAs, firstOf, numbers, sizeof } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetFloat8, DatumGetObjectId, DatumGetPointer, DatumGetUInt16 } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { abs } from '../../../runtime/libc.ts';
import { pg_qsort, qsort_arg } from '../../../runtime/sort.ts';
import type { GIST_SPLITVEC, GistEntryVector } from '../../../include/access/gist.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { MultirangeType } from '../../../include/utils/multirangetypes.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';

export const CONTAIN_EMPTY_PENALTY = 1;
export const INFINITE_BOUND_PENALTY = 2;
export const DEFAULT_SUBTYPE_DIFF_PENALTY = 1;
export const CLS_COUNT = 9;
export const CLS_CONTAIN_EMPTY = 4;
export const CLS_NORMAL = 0;
export const CLS_LOWER_INF = 1;
export const CLS_UPPER_INF = 2;
export const CLS_EMPTY = 8;
export const LIMIT_RATIO = 0.3;

/** place on left or right side of split? */

export const SPLIT_LEFT: number = 0;
export const SPLIT_RIGHT: number = 1;

export type SplitLR = number;

/** Per-item data for range_gist_single_sorting_split. */
export class SingleBoundSortItem extends Struct {
  index: number = 0;
  bound: RangeBound = new RangeBound();
  $copy(s: any): void { this.index = s.index; this.bound.$set(s.bound); }
  $clear(): void { this.index = 0; this.bound.$zero(); }
  static at(p: SingleBoundSortItem, i: number): SingleBoundSortItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["index", 0, "i32", 0], ["bound", 8, "obj", 0, () => RangeBound]];
}

/** Context for range_gist_consider_split. */
export class ConsiderSplitContext extends Struct {
  /** typcache for range type */
  typcache: TypeCacheEntry = null;
  /** does it have subtype_diff? */
  has_subtype_diff: boolean = false;
  /** total number of entries being split */
  entries_count: number = 0;
  /** true if no split was selected yet */
  first: boolean = false;
  /** upper bound of left interval */
  left_upper: RangeBound = null;
  /** lower bound of right interval */
  right_lower: RangeBound = null;
  /** split ratio */
  ratio: number = 0;
  /** overlap between left and right predicate */
  overlap: number = 0;
  /** # common entries destined for each side */
  common_left: number = 0;
  common_right: number = 0;
  $copy(s: any): void { this.typcache = s.typcache; this.has_subtype_diff = s.has_subtype_diff; this.entries_count = s.entries_count; this.first = s.first; this.left_upper = s.left_upper; this.right_lower = s.right_lower; this.ratio = s.ratio; this.overlap = s.overlap; this.common_left = s.common_left; this.common_right = s.common_right; }
  $clear(): void { this.typcache = null; this.has_subtype_diff = false; this.entries_count = 0; this.first = false; this.left_upper = null; this.right_lower = null; this.ratio = 0; this.overlap = 0; this.common_left = 0; this.common_right = 0; }
  static at(p: ConsiderSplitContext, i: number): ConsiderSplitContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["typcache", 0, "ptr", 0], ["has_subtype_diff", 8, "bool", 0], ["entries_count", 12, "i32", 0], ["first", 16, "bool", 0], ["left_upper", 24, "ptr", 0], ["right_lower", 32, "ptr", 0], ["ratio", 40, "f32", 0], ["overlap", 44, "f32", 0], ["common_left", 48, "i32", 0], ["common_right", 52, "i32", 0]];
}

/**
 * Bounds extracted from a non-empty range, for use in
 * range_gist_double_sorting_split.
 */
export class NonEmptyRange extends bare(RangeBound) {
  upper: RangeBound = new RangeBound();
  constructor() { super(); this.val$v = 0; this.val$p = null; this.infinite = false; this.inclusive = false; this.lower = false; }
  $copy(s: any): void { super.$copy(s); this.upper.$set(s.upper); }
  $clear(): void { super.$clear(); this.upper.$zero(); }
  static at(p: NonEmptyRange, i: number): NonEmptyRange { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["upper", 16, "obj", 0, () => RangeBound]];
}

/**
 * Represents information about an entry that can be placed in either group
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

/** For error reports. */
const $c = 'rangetypes_gist.c';

// Range class properties used to segregate different classes of ranges in
// GiST.  Each unique combination of properties is a class.  CLS_EMPTY cannot
// be combined with anything else.

// Ordinary finite range (no bits set)

// Lower bound is infinity

// Upper bound is infinity

// Contains underlying empty ranges

// Special class for empty ranges

// # of classes; includes all combinations of
// properties. CLS_EMPTY doesn't combine with
// anything else, so it's only 2^3 + 1.

// Minimum accepted ratio of split for items of the same class.  If the items
// are of different classes, we will separate along those lines regardless of
// the ratio.

// Constants for fixed penalty values

// Per-item data for range_gist_single_sorting_split.

// place on left or right side of split?

// makes initialization to SPLIT_LEFT easier

// Context for range_gist_consider_split.

// typcache for range type

// does it have subtype_diff?

// total number of entries being split

// Information about currently selected split follows

// true if no split was selected yet

// upper bound of left interval

// lower bound of right interval

// split ratio

// overlap between left and right predicate

// # common entries destined for each side

// Bounds extracted from a non-empty range, for use in
// range_gist_double_sorting_split.

// Represents information about an entry that can be placed in either group
// without affecting overlap over selected axis ("common entry").

// Index of entry in the initial array

// Delta between closeness of range to each of the two groups

// Helper macros to place an entry in the left or right group during split

// Note direct access to variables v, typcache, left_range, right_range

// Copy a RangeType datum (hardwires typbyval and typlen for ranges...)

/** GiST query consistency check */
export function range_gist_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const query: Datum = fcinfo.args[1].value;
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[2].value);
  let result: boolean = false;
  const subtype: Oid = DatumGetObjectId(fcinfo.args[3].value);
  const recheck: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[4].value), "bool");
  const key: RangeType = DatumGetRangeTypeP(entry.key);
  let typcache: TypeCacheEntry = null;
  // All operators served by this function are exact
  recheck[0] = false;
  typcache = range_get_typcache(fcinfo, key.rangetypid);
  // Perform consistent checking using function corresponding to key type
  // (leaf or internal) and query subtype (range, multirange, or element).
  // Note that invalid subtype means that query type matches key type
  // (range).
  if (GISTPageOpaqueData.of((PageValidateSpecialPointer(entry.page), entry.page.$add(PageHeaderData.of(entry.page).pd_special))).flags & 1) {
    if (subtype === 0 || subtype === ANYRANGEOID) {
      result = range_gist_consistent_leaf_range(typcache, strategy, key, DatumGetRangeTypeP(query));
    } else if (subtype === ANYMULTIRANGEOID) {
      result = range_gist_consistent_leaf_multirange(typcache, strategy, key, DatumGetMultirangeTypeP(query));
    } else {
      result = range_gist_consistent_leaf_element(typcache, strategy, key, query);
    }
  } else {
    if (subtype === 0 || subtype === ANYRANGEOID) {
      result = range_gist_consistent_int_range(typcache, strategy, key, DatumGetRangeTypeP(query));
    } else if (subtype === ANYMULTIRANGEOID) {
      result = range_gist_consistent_int_multirange(typcache, strategy, key, DatumGetMultirangeTypeP(query));
    } else {
      result = range_gist_consistent_int_element(typcache, strategy, key, query);
    }
  }
  return BoolGetDatum(result);
}

/**
 * GiST compress method for multiranges: multirange is approximated as union
 * range with no gaps.
 */
export function multirange_gist_compress(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  if (entry.leafkey) {
    const mr: MultirangeType = DatumGetMultirangeTypeP(entry.key);
    let r: RangeType = null;
    let typcache: TypeCacheEntry = null;
    const retval: GISTENTRY = new GISTENTRY();
    typcache = multirange_get_typcache(fcinfo, mr.multirangetypid);
    r = multirange_get_union_range(typcache.rngtype, mr);
    retval.key = RangeTypePGetDatum(r);
    retval.rel = entry.rel;
    retval.page = entry.page;
    retval.offset = entry.offset;
    retval.leafkey = false;
    return retval ?? 0;
  }
  return entry ?? 0;
}

/** GiST query consistency check for multiranges */
export function multirange_gist_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const query: Datum = fcinfo.args[1].value;
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[2].value);
  let result: boolean = false;
  const subtype: Oid = DatumGetObjectId(fcinfo.args[3].value);
  const recheck: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[4].value), "bool");
  const key: RangeType = DatumGetRangeTypeP(entry.key);
  let typcache: TypeCacheEntry = null;
  // All operators served by this function are inexact because multirange is
  // approximated by union range with no gaps.
  recheck[0] = true;
  typcache = range_get_typcache(fcinfo, key.rangetypid);
  // Perform consistent checking using function corresponding to key type
  // (leaf or internal) and query subtype (range, multirange, or element).
  // Note that invalid subtype means that query type matches key type
  // (multirange).
  if (GISTPageOpaqueData.of((PageValidateSpecialPointer(entry.page), entry.page.$add(PageHeaderData.of(entry.page).pd_special))).flags & 1) {
    if (subtype === 0 || subtype === ANYMULTIRANGEOID) {
      result = range_gist_consistent_leaf_multirange(typcache, strategy, key, DatumGetMultirangeTypeP(query));
    } else if (subtype === ANYRANGEOID) {
      result = range_gist_consistent_leaf_range(typcache, strategy, key, DatumGetRangeTypeP(query));
    } else {
      result = range_gist_consistent_leaf_element(typcache, strategy, key, query);
    }
  } else {
    if (subtype === 0 || subtype === ANYMULTIRANGEOID) {
      result = range_gist_consistent_int_multirange(typcache, strategy, key, DatumGetMultirangeTypeP(query));
    } else if (subtype === ANYRANGEOID) {
      result = range_gist_consistent_int_range(typcache, strategy, key, DatumGetRangeTypeP(query));
    } else {
      result = range_gist_consistent_int_element(typcache, strategy, key, query);
    }
  }
  return BoolGetDatum(result);
}

/** form union range */
export function range_gist_union(fcinfo: FunctionCallInfoBaseData): Datum {
  const entryvec: GistEntryVector = DatumGetPointer(fcinfo.args[0].value);
  const ent: GISTENTRY = firstOf(entryvec.vector);
  let result_range: RangeType = null;
  let typcache: TypeCacheEntry = null;
  let i: number = 0;
  result_range = DatumGetRangeTypeP(ent.key);
  typcache = range_get_typcache(fcinfo, result_range.rangetypid);
  for (i = 1; i < entryvec.n; i++) {
    result_range = range_super_union(typcache, result_range, DatumGetRangeTypeP(GISTENTRY.at(ent, i).key));
  }
  return RangeTypePGetDatum(result_range);
}

// We store ranges as ranges in GiST indexes, so we do not need
// compress, decompress, or fetch functions.  Note this implies a limit
// on the size of range values that can be indexed.

/**
 * GiST page split penalty function.
 *
 * The penalty function has the following goals (in order from most to least
 * important):
 * - Keep normal ranges separate
 * - Avoid broadening the class of the original predicate
 * - Avoid broadening (as determined by subtype_diff) the original predicate
 * - Favor adding ranges to narrower original predicates
 */
export function range_gist_penalty(fcinfo: FunctionCallInfoBaseData): Datum {
  const origentry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const newentry: GISTENTRY = DatumGetPointer(fcinfo.args[1].value);
  const penalty: Arr<number> = asArr(DatumGetPointer(fcinfo.args[2].value), "f32");
  const orig: RangeType = DatumGetRangeTypeP(origentry.key);
  const new_: RangeType = DatumGetRangeTypeP(newentry.key);
  let typcache: TypeCacheEntry = null;
  let has_subtype_diff: boolean = false;
  const orig_empty = [false];
  const new_empty = [false];
  if (orig.rangetypid !== new_.rangetypid) {
    throw elog(21, $c, 379, 'range_gist_penalty')("range types do not match");
  }
  typcache = range_get_typcache(fcinfo, orig.rangetypid);
  has_subtype_diff = typcache.rng_subdiff_finfo.fn_oid !== 0;
  const orig_lower = new RangeBound();
  const orig_upper = new RangeBound();
  range_deserialize(typcache, orig, orig_lower, orig_upper, orig_empty);
  const new_lower = new RangeBound();
  const new_upper = new RangeBound();
  range_deserialize(typcache, new_, new_lower, new_upper, new_empty);
  // Distinct branches for handling distinct classes of ranges.  Note that
  // penalty values only need to be commensurate within the same class of
  // new range.
  if (new_empty[0]) {
    // Handle insertion of empty range
    if (orig_empty[0]) {
      // The best case is to insert it to empty original range.
      // Insertion here means no broadening of original range. Also
      // original range is the most narrow.
      penalty[0] = Math.fround(0);
    } else if ((range_get_flags(orig) & 129) !== 0) {
      // The second case is to insert empty range into range which
      // contains at least one underlying empty range.  There is still
      // no broadening of original range, but original range is not as
      // narrow as possible.
      penalty[0] = CONTAIN_EMPTY_PENALTY;
    } else if (orig_lower.infinite && orig_upper.infinite) {
      // Original range requires broadening.  (-inf; +inf) is most far
      // from normal range in this case.
      penalty[0] = Math.fround(2 * CONTAIN_EMPTY_PENALTY);
    } else if (orig_lower.infinite || orig_upper.infinite) {
      // (-inf, x) or (x, +inf) original ranges are closer to normal
      // ranges, so it's worse to mix it with empty ranges.
      penalty[0] = Math.fround(3 * CONTAIN_EMPTY_PENALTY);
    } else {
      // The least preferred case is broadening of normal range.
      penalty[0] = Math.fround(4 * CONTAIN_EMPTY_PENALTY);
    }
  } else if (new_lower.infinite && new_upper.infinite) {
    // Handle insertion of (-inf, +inf) range
    if (orig_lower.infinite && orig_upper.infinite) {
      // Best case is inserting to (-inf, +inf) original range.
      penalty[0] = Math.fround(0);
    } else if (orig_lower.infinite || orig_upper.infinite) {
      // When original range is (-inf, x) or (x, +inf) it requires
      // broadening of original range (extension of one bound to
      // infinity).
      penalty[0] = INFINITE_BOUND_PENALTY;
    } else {
      // Insertion to normal original range is least preferred.
      penalty[0] = Math.fround(2 * INFINITE_BOUND_PENALTY);
    }
    if ((range_get_flags(orig) & 129) !== 0) {
      // Original range is narrower when it doesn't contain empty
      // ranges. Add additional penalty otherwise.
      penalty[0] = Math.fround(penalty[0] + CONTAIN_EMPTY_PENALTY);
    }
  } else if (new_lower.infinite) {
    // Handle insertion of (-inf, x) range
    if (!orig_empty[0] && orig_lower.infinite) {
      if (orig_upper.infinite) {
        // (-inf, +inf) range won't be extended by insertion of (-inf,
        // x) range. It's a less desirable case than insertion to
        // (-inf, y) original range without extension, because in that
        // case original range is narrower. But we can't express that
        // in single float value.
        penalty[0] = Math.fround(0);
      } else {
        if (range_cmp_bounds(typcache, new_upper, orig_upper) > 0) {
          // Get extension of original range using subtype_diff. Use
          // constant if subtype_diff unavailable.
          if (has_subtype_diff) {
            penalty[0] = Math.fround(call_subtype_diff(typcache, new_upper.val, orig_upper.val));
          } else {
            penalty[0] = DEFAULT_SUBTYPE_DIFF_PENALTY;
          }
        } else {
          // No extension of original range
          penalty[0] = Math.fround(0);
        }
      }
    } else {
      // If lower bound of original range is not -inf, then extension of
      // it is infinity.
      penalty[0] = get_float4_infinity();
    }
  } else if (new_upper.infinite) {
    // Handle insertion of (x, +inf) range
    if (!orig_empty[0] && orig_upper.infinite) {
      if (orig_lower.infinite) {
        // (-inf, +inf) range won't be extended by insertion of (x,
        // +inf) range. It's a less desirable case than insertion to
        // (y, +inf) original range without extension, because in that
        // case original range is narrower. But we can't express that
        // in single float value.
        penalty[0] = Math.fround(0);
      } else {
        if (range_cmp_bounds(typcache, new_lower, orig_lower) < 0) {
          // Get extension of original range using subtype_diff. Use
          // constant if subtype_diff unavailable.
          if (has_subtype_diff) {
            penalty[0] = Math.fround(call_subtype_diff(typcache, orig_lower.val, new_lower.val));
          } else {
            penalty[0] = DEFAULT_SUBTYPE_DIFF_PENALTY;
          }
        } else {
          // No extension of original range
          penalty[0] = Math.fround(0);
        }
      }
    } else {
      // If upper bound of original range is not +inf, then extension of
      // it is infinity.
      penalty[0] = get_float4_infinity();
    }
  } else {
    // Handle insertion of normal (non-empty, non-infinite) range
    if (orig_empty[0] || orig_lower.infinite || orig_upper.infinite) {
      // Avoid mixing normal ranges with infinite and empty ranges.
      penalty[0] = get_float4_infinity();
    } else {
      // Calculate extension of original range by calling subtype_diff.
      // Use constant if subtype_diff unavailable.
      let diff: number = 0;
      if (range_cmp_bounds(typcache, new_lower, orig_lower) < 0) {
        if (has_subtype_diff) {
          diff += call_subtype_diff(typcache, orig_lower.val, new_lower.val);
        } else {
          diff += DEFAULT_SUBTYPE_DIFF_PENALTY;
        }
      }
      if (range_cmp_bounds(typcache, new_upper, orig_upper) > 0) {
        if (has_subtype_diff) {
          diff += call_subtype_diff(typcache, new_upper.val, orig_upper.val);
        } else {
          diff += DEFAULT_SUBTYPE_DIFF_PENALTY;
        }
      }
      penalty[0] = Math.fround(diff);
    }
  }
  return penalty ?? 0;
}

/**
 * The GiST PickSplit method for ranges
 *
 * Primarily, we try to segregate ranges of different classes.  If splitting
 * ranges of the same class, use the appropriate split method for that class.
 */
export function range_gist_picksplit(fcinfo: FunctionCallInfoBaseData): Datum {
  const entryvec: GistEntryVector = DatumGetPointer(fcinfo.args[0].value);
  const v: GIST_SPLITVEC = DatumGetPointer(fcinfo.args[1].value);
  let typcache: TypeCacheEntry = null;
  let i: OffsetNumber = 0;
  let pred_left: RangeType = null;
  let nbytes: number = 0;
  let maxoff: OffsetNumber = 0;
  let j: number = 0;
  let non_empty_classes_count: number = 0;
  let biggest_class: number = -1;
  let biggest_class_count: number = 0;
  let total_count: number = 0;
  // use first item to look up range type's info
  pred_left = DatumGetRangeTypeP(entryvec.vector[FirstOffsetNumber].key);
  typcache = range_get_typcache(fcinfo, pred_left.rangetypid);
  maxoff = entryvec.n - 1 & 0xffff;
  nbytes = (maxoff + 1) * 2 | 0;
  v.spl_left = allocArr("u16", nbytes);
  v.spl_right = allocArr("u16", nbytes);
  const count_in_classes = new Int32Array(9);
  // Get count distribution of range classes.
  fillAs(count_in_classes, "i32", 0, 36);
  for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
    const range: RangeType = DatumGetRangeTypeP(entryvec.vector[i].key);
    count_in_classes[get_gist_range_class(range)]++;
  }
  // Count non-empty classes and find biggest class.
  total_count = maxoff;
  for (j = 0; j < CLS_COUNT; j++) {
    if (count_in_classes[j] > 0) {
      if (count_in_classes[j] > biggest_class_count) {
        biggest_class_count = count_in_classes[j];
        biggest_class = j;
      }
      non_empty_classes_count++;
    }
  }
  if (non_empty_classes_count === 1) {
    // One non-empty class, so split inside class
    if ((biggest_class & ~CLS_CONTAIN_EMPTY) === CLS_NORMAL) {
      // double sorting split for normal ranges
      range_gist_double_sorting_split(typcache, entryvec, v);
    } else if ((biggest_class & ~CLS_CONTAIN_EMPTY) === CLS_LOWER_INF) {
      // upper bound sorting split for (-inf, x) ranges
      range_gist_single_sorting_split(typcache, entryvec, v, true);
    } else if ((biggest_class & ~CLS_CONTAIN_EMPTY) === CLS_UPPER_INF) {
      // lower bound sorting split for (x, +inf) ranges
      range_gist_single_sorting_split(typcache, entryvec, v, false);
    } else {
      // trivial split for all (-inf, +inf) or all empty ranges
      range_gist_fallback_split(typcache, entryvec, v);
    }
  } else {
    // Class based split.
    //
    // To which side of the split should each class go?  Initialize them
    // all to go to the left side.
    const classes_groups = new Int32Array(9);
    fillAs(classes_groups, "e32", 0, 36);
    if (count_in_classes[CLS_NORMAL] > 0) {
      // separate normal ranges if any
      classes_groups[CLS_NORMAL] = SPLIT_RIGHT;
    } else {
      // Try to split classes in one of two ways:
      // 1) containing infinities - not containing infinities
      // 2) containing empty - not containing empty
      //
      // Select the way which balances the ranges between left and right
      // the best. If split in these ways is not possible, there are at
      // most 3 classes, so just separate biggest class.
      let infCount: number = 0;
      let nonInfCount: number = 0;
      let emptyCount: number = 0;
      let nonEmptyCount: number = 0;
      nonInfCount = count_in_classes[CLS_NORMAL] + count_in_classes[CLS_CONTAIN_EMPTY] + count_in_classes[CLS_EMPTY];
      infCount = total_count - nonInfCount;
      nonEmptyCount = count_in_classes[CLS_NORMAL] + count_in_classes[CLS_LOWER_INF] + count_in_classes[CLS_UPPER_INF] + count_in_classes[CLS_LOWER_INF | CLS_UPPER_INF];
      emptyCount = total_count - nonEmptyCount;
      if (infCount > 0 && nonInfCount > 0 && abs(infCount - nonInfCount) <= abs(emptyCount - nonEmptyCount)) {
        classes_groups[CLS_NORMAL] = SPLIT_RIGHT;
        classes_groups[CLS_CONTAIN_EMPTY] = SPLIT_RIGHT;
        classes_groups[CLS_EMPTY] = SPLIT_RIGHT;
      } else if (emptyCount > 0 && nonEmptyCount > 0) {
        classes_groups[CLS_NORMAL] = SPLIT_RIGHT;
        classes_groups[CLS_LOWER_INF] = SPLIT_RIGHT;
        classes_groups[CLS_UPPER_INF] = SPLIT_RIGHT;
        classes_groups[CLS_LOWER_INF | CLS_UPPER_INF] = SPLIT_RIGHT;
      } else {
        // Either total_count == emptyCount or total_count ==
        // infCount.
        classes_groups[biggest_class] = SPLIT_RIGHT;
      }
    }
    range_gist_class_split(typcache, entryvec, v, classes_groups);
  }
  return v ?? 0;
}

/** equality comparator for GiST */
export function range_gist_same(fcinfo: FunctionCallInfoBaseData): Datum {
  const r1: RangeType = DatumGetRangeTypeP(fcinfo.args[0].value);
  const r2: RangeType = DatumGetRangeTypeP(fcinfo.args[1].value);
  const result: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[2].value), "bool");
  // range_eq will ignore the RANGE_CONTAIN_EMPTY flag, so we have to check
  // that for ourselves.  More generally, if the entries have been properly
  // normalized, then unequal flags bytes must mean unequal ranges ... so
  // let's just test all the flag bits at once.
  if (range_get_flags(r1) !== range_get_flags(r2)) {
    result[0] = false;
  } else {
    let typcache: TypeCacheEntry = null;
    typcache = range_get_typcache(fcinfo, r1.rangetypid);
    result[0] = range_eq_internal(typcache, r1, r2);
  }
  return result ?? 0;
}

// STATIC FUNCTIONS

/**
 * Return the smallest range that contains r1 and r2
 *
 * This differs from regular range_union in two critical ways:
 * 1. It won't throw an error for non-adjacent r1 and r2, but just absorb
 * the intervening values into the result range.
 * 2. We track whether any empty range has been union'd into the result,
 * so that contained_by searches can be indexed.  Note that this means
 * that *all* unions formed within the GiST index must go through here.
 */
export function range_super_union(typcache: TypeCacheEntry, r1: RangeType, r2: RangeType): RangeType {
  let result: RangeType = null;
  const empty1 = [false];
  const empty2 = [false];
  let flags1: number = 0;
  let flags2: number = 0;
  let result_lower: RangeBound = null;
  let result_upper: RangeBound = null;
  const upper1 = new RangeBound();
  const lower1 = new RangeBound();
  range_deserialize(typcache, r1, lower1, upper1, empty1);
  const upper2 = new RangeBound();
  const lower2 = new RangeBound();
  range_deserialize(typcache, r2, lower2, upper2, empty2);
  flags1 = range_get_flags(r1);
  flags2 = range_get_flags(r2);
  if (empty1[0]) {
    // We can return r2 as-is if it already is or contains empty
    if (flags2 & (RANGE_EMPTY | RANGE_CONTAIN_EMPTY)) {
      return r2;
    }
    // Else we'd better copy it (modify-in-place isn't safe)
    r2 = RangeType.of(DatumGetPointer(datumCopy(r2 ?? 0, false, -1)));
    range_set_contain_empty(r2);
    return r2;
  }
  if (empty2[0]) {
    // We can return r1 as-is if it already is or contains empty
    if (flags1 & (RANGE_EMPTY | RANGE_CONTAIN_EMPTY)) {
      return r1;
    }
    // Else we'd better copy it (modify-in-place isn't safe)
    r1 = RangeType.of(DatumGetPointer(datumCopy(r1 ?? 0, false, -1)));
    range_set_contain_empty(r1);
    return r1;
  }
  if (range_cmp_bounds(typcache, lower1, lower2) <= 0) {
    result_lower = lower1;
  } else {
    result_lower = lower2;
  }
  if (range_cmp_bounds(typcache, upper1, upper2) >= 0) {
    result_upper = upper1;
  } else {
    result_upper = upper2;
  }
  // optimization to avoid constructing a new range
  if (result_lower === lower1 && result_upper === upper1 && ((flags1 & RANGE_CONTAIN_EMPTY) !== 0 || (flags2 & RANGE_CONTAIN_EMPTY) === 0)) {
    return r1;
  }
  if (result_lower === lower2 && result_upper === upper2 && ((flags2 & RANGE_CONTAIN_EMPTY) !== 0 || (flags1 & RANGE_CONTAIN_EMPTY) === 0)) {
    return r2;
  }
  result = make_range(typcache, result_lower, result_upper, false, null);
  if ((flags1 & RANGE_CONTAIN_EMPTY) !== 0 || (flags2 & RANGE_CONTAIN_EMPTY) !== 0) {
    range_set_contain_empty(result);
  }
  return result;
}

export function multirange_union_range_equal(typcache: TypeCacheEntry, r: RangeType, mr: MultirangeType): boolean {
  const empty = [false];
  if ((range_get_flags(r) & 0x1) !== 0 || mr.rangeCount === 0) {
    return (range_get_flags(r) & 0x1) !== 0 && mr.rangeCount === 0;
  }
  const lower1 = new RangeBound();
  const upper1 = new RangeBound();
  range_deserialize(typcache, r, lower1, upper1, empty);
  const lower2 = new RangeBound();
  const tmp = new RangeBound();
  multirange_get_bounds(typcache, mr, 0, lower2, tmp);
  const upper2 = new RangeBound();
  multirange_get_bounds(typcache, mr, (mr.rangeCount - 1) >>> 0, tmp, upper2);
  return range_cmp_bounds(typcache, lower1, lower2) === 0 && range_cmp_bounds(typcache, upper1, upper2) === 0;
}

/** GiST consistent test on an index internal page with range query */
export function range_gist_consistent_int_range(typcache: TypeCacheEntry, strategy: StrategyNumber, key: RangeType, query: RangeType): boolean {
  switch (strategy) {
    case RANGESTRAT_BEFORE:
      if ((range_get_flags(key) & 0x1) !== 0 || (range_get_flags(query) & 0x1) !== 0) {
        return false;
      }
      return !range_overright_internal(typcache, key, query);
    case RANGESTRAT_OVERLEFT:
      if ((range_get_flags(key) & 0x1) !== 0 || (range_get_flags(query) & 0x1) !== 0) {
        return false;
      }
      return !range_after_internal(typcache, key, query);
    case RANGESTRAT_OVERLAPS:
      return range_overlaps_internal(typcache, key, query);
    case RANGESTRAT_OVERRIGHT:
      if ((range_get_flags(key) & 0x1) !== 0 || (range_get_flags(query) & 0x1) !== 0) {
        return false;
      }
      return !range_before_internal(typcache, key, query);
    case RANGESTRAT_AFTER:
      if ((range_get_flags(key) & 0x1) !== 0 || (range_get_flags(query) & 0x1) !== 0) {
        return false;
      }
      return !range_overleft_internal(typcache, key, query);
    case RANGESTRAT_ADJACENT:
      if ((range_get_flags(key) & 0x1) !== 0 || (range_get_flags(query) & 0x1) !== 0) {
        return false;
      }
      if (range_adjacent_internal(typcache, key, query)) {
        return true;
      }
      return range_overlaps_internal(typcache, key, query);
    case RANGESTRAT_CONTAINS:
      return range_contains_internal(typcache, key, query);
    case RANGESTRAT_CONTAINED_BY:
      // Empty ranges are contained by anything, so if key is or
      // contains any empty ranges, we must descend into it.  Otherwise,
      // descend only if key overlaps the query.
      if ((range_get_flags(key) & 129) !== 0) {
        return true;
      }
      return range_overlaps_internal(typcache, key, query);
    case RANGESTRAT_EQ:
      // If query is empty, descend only if the key is or contains any
      // empty ranges.  Otherwise, descend if key contains query.
      if ((range_get_flags(query) & 0x1) !== 0) {
        return (range_get_flags(key) & 129) !== 0;
      }
      return range_contains_internal(typcache, key, query);
    default:
      throw elog(21, $c, 968, 'range_gist_consistent_int_range')("unrecognized range strategy: %d", strategy);
      return false; // keep compiler quiet
  }
}

/** GiST consistent test on an index internal page with multirange query */
export function range_gist_consistent_int_multirange(typcache: TypeCacheEntry, strategy: StrategyNumber, key: RangeType, query: MultirangeType): boolean {
  switch (strategy) {
    case RANGESTRAT_BEFORE:
      if ((range_get_flags(key) & 0x1) !== 0 || query.rangeCount === 0) {
        return false;
      }
      return !range_overright_multirange_internal(typcache, key, query);
    case RANGESTRAT_OVERLEFT:
      if ((range_get_flags(key) & 0x1) !== 0 || query.rangeCount === 0) {
        return false;
      }
      return !range_after_multirange_internal(typcache, key, query);
    case RANGESTRAT_OVERLAPS:
      return range_overlaps_multirange_internal(typcache, key, query);
    case RANGESTRAT_OVERRIGHT:
      if ((range_get_flags(key) & 0x1) !== 0 || query.rangeCount === 0) {
        return false;
      }
      return !range_before_multirange_internal(typcache, key, query);
    case RANGESTRAT_AFTER:
      if ((range_get_flags(key) & 0x1) !== 0 || query.rangeCount === 0) {
        return false;
      }
      return !range_overleft_multirange_internal(typcache, key, query);
    case RANGESTRAT_ADJACENT:
      if ((range_get_flags(key) & 0x1) !== 0 || query.rangeCount === 0) {
        return false;
      }
      if (range_adjacent_multirange_internal(typcache, key, query)) {
        return true;
      }
      return range_overlaps_multirange_internal(typcache, key, query);
    case RANGESTRAT_CONTAINS:
      return range_contains_multirange_internal(typcache, key, query);
    case RANGESTRAT_CONTAINED_BY:
      // Empty ranges are contained by anything, so if key is or
      // contains any empty ranges, we must descend into it.  Otherwise,
      // descend only if key overlaps the query.
      if ((range_get_flags(key) & 129) !== 0) {
        return true;
      }
      return range_overlaps_multirange_internal(typcache, key, query);
    case RANGESTRAT_EQ:
      // If query is empty, descend only if the key is or contains any
      // empty ranges.  Otherwise, descend if key contains query.
      if (query.rangeCount === 0) {
        return (range_get_flags(key) & 129) !== 0;
      }
      return range_contains_multirange_internal(typcache, key, query);
    default:
      throw elog(21, $c, 1030, 'range_gist_consistent_int_multirange')("unrecognized range strategy: %d", strategy);
      return false; // keep compiler quiet
  }
}

/** GiST consistent test on an index internal page with element query */
export function range_gist_consistent_int_element(typcache: TypeCacheEntry, strategy: StrategyNumber, key: RangeType, query: Datum): boolean {
  switch (strategy) {
    case RANGESTRAT_CONTAINS_ELEM:
      return range_contains_elem_internal(typcache, key, query);
    default:
      throw elog(21, $c, 1049, 'range_gist_consistent_int_element')("unrecognized range strategy: %d", strategy);
      return false; // keep compiler quiet
  }
}

/** GiST consistent test on an index leaf page with range query */
export function range_gist_consistent_leaf_range(typcache: TypeCacheEntry, strategy: StrategyNumber, key: RangeType, query: RangeType): boolean {
  switch (strategy) {
    case RANGESTRAT_BEFORE:
      return range_before_internal(typcache, key, query);
    case RANGESTRAT_OVERLEFT:
      return range_overleft_internal(typcache, key, query);
    case RANGESTRAT_OVERLAPS:
      return range_overlaps_internal(typcache, key, query);
    case RANGESTRAT_OVERRIGHT:
      return range_overright_internal(typcache, key, query);
    case RANGESTRAT_AFTER:
      return range_after_internal(typcache, key, query);
    case RANGESTRAT_ADJACENT:
      return range_adjacent_internal(typcache, key, query);
    case RANGESTRAT_CONTAINS:
      return range_contains_internal(typcache, key, query);
    case RANGESTRAT_CONTAINED_BY:
      return range_contained_by_internal(typcache, key, query);
    case RANGESTRAT_EQ:
      return range_eq_internal(typcache, key, query);
    default:
      throw elog(21, $c, 1084, 'range_gist_consistent_leaf_range')("unrecognized range strategy: %d", strategy);
      return false; // keep compiler quiet
  }
}

/** GiST consistent test on an index leaf page with multirange query */
export function range_gist_consistent_leaf_multirange(typcache: TypeCacheEntry, strategy: StrategyNumber, key: RangeType, query: MultirangeType): boolean {
  switch (strategy) {
    case RANGESTRAT_BEFORE:
      return range_before_multirange_internal(typcache, key, query);
    case RANGESTRAT_OVERLEFT:
      return range_overleft_multirange_internal(typcache, key, query);
    case RANGESTRAT_OVERLAPS:
      return range_overlaps_multirange_internal(typcache, key, query);
    case RANGESTRAT_OVERRIGHT:
      return range_overright_multirange_internal(typcache, key, query);
    case RANGESTRAT_AFTER:
      return range_after_multirange_internal(typcache, key, query);
    case RANGESTRAT_ADJACENT:
      return range_adjacent_multirange_internal(typcache, key, query);
    case RANGESTRAT_CONTAINS:
      return range_contains_multirange_internal(typcache, key, query);
    case RANGESTRAT_CONTAINED_BY:
      return multirange_contains_range_internal(typcache, query, key);
    case RANGESTRAT_EQ:
      return multirange_union_range_equal(typcache, key, query);
    default:
      throw elog(21, $c, 1119, 'range_gist_consistent_leaf_multirange')("unrecognized range strategy: %d", strategy);
      return false; // keep compiler quiet
  }
}

/** GiST consistent test on an index leaf page with element query */
export function range_gist_consistent_leaf_element(typcache: TypeCacheEntry, strategy: StrategyNumber, key: RangeType, query: Datum): boolean {
  switch (strategy) {
    case RANGESTRAT_CONTAINS_ELEM:
      return range_contains_elem_internal(typcache, key, query);
    default:
      throw elog(21, $c, 1138, 'range_gist_consistent_leaf_element')("unrecognized range strategy: %d", strategy);
      return false; // keep compiler quiet
  }
}

/**
 * Trivial split: half of entries will be placed on one page
 * and the other half on the other page.
 */
export function range_gist_fallback_split(typcache: TypeCacheEntry, entryvec: GistEntryVector, v: GIST_SPLITVEC): void {
  let left_range: RangeType = null;
  let right_range: RangeType = null;
  let i: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let split_idx: OffsetNumber = 0;
  maxoff = entryvec.n - 1 & 0xffff;
  // Split entries before this to left page, after to right:
  split_idx = Math.trunc((maxoff - FirstOffsetNumber) / 2) + FirstOffsetNumber & 0xffff;
  v.spl_nleft = 0;
  v.spl_nright = 0;
  for (i = FirstOffsetNumber; i <= maxoff; i++) {
    const range: RangeType = DatumGetRangeTypeP(entryvec.vector[i].key);
    if (i < split_idx) {
      if (v.spl_nleft > 0) {
        left_range = range_super_union(typcache, left_range, range);
      } else {
        left_range = range;
      }
      v.spl_left[v.spl_nleft++] = i;
    } else {
      if (v.spl_nright > 0) {
        right_range = range_super_union(typcache, right_range, range);
      } else {
        right_range = range;
      }
      v.spl_right[v.spl_nright++] = i;
    }
  }
  v.spl_ldatum = RangeTypePGetDatum(left_range);
  v.spl_rdatum = RangeTypePGetDatum(right_range);
}

/**
 * Split based on classes of ranges.
 *
 * See get_gist_range_class for class definitions.
 * classes_groups is an array of length CLS_COUNT indicating the side of the
 * split to which each class should go.
 */
export function range_gist_class_split(typcache: TypeCacheEntry, entryvec: GistEntryVector, v: GIST_SPLITVEC, classes_groups: Arr<number>): void {
  let left_range: RangeType = null;
  let right_range: RangeType = null;
  let i: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  maxoff = entryvec.n - 1 & 0xffff;
  v.spl_nleft = 0;
  v.spl_nright = 0;
  for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
    const range: RangeType = DatumGetRangeTypeP(entryvec.vector[i].key);
    let class_: number = 0;
    // Get class of range
    class_ = get_gist_range_class(range);
    // Place range to appropriate page
    if (classes_groups[class_] === SPLIT_LEFT) {
      if (v.spl_nleft > 0) {
        left_range = range_super_union(typcache, left_range, range);
      } else {
        left_range = range;
      }
      v.spl_left[v.spl_nleft++] = i;
    } else {
      if (v.spl_nright > 0) {
        right_range = range_super_union(typcache, right_range, range);
      } else {
        right_range = range;
      }
      v.spl_right[v.spl_nright++] = i;
    }
  }
  v.spl_ldatum = RangeTypePGetDatum(left_range);
  v.spl_rdatum = RangeTypePGetDatum(right_range);
}

/**
 * Sorting based split. First half of entries according to the sort will be
 * placed to one page, and second half of entries will be placed to other
 * page. use_upper_bound parameter indicates whether to use upper or lower
 * bound for sorting.
 */
export function range_gist_single_sorting_split(typcache: TypeCacheEntry, entryvec: GistEntryVector, v: GIST_SPLITVEC, use_upper_bound: boolean): void {
  let sortItems: SingleBoundSortItem = null;
  let left_range: RangeType = null;
  let right_range: RangeType = null;
  let i: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let split_idx: OffsetNumber = 0;
  maxoff = entryvec.n - 1 & 0xffff;
  sortItems = allocObjs(SingleBoundSortItem, maxoff);
  // Prepare auxiliary array and sort the values.
  for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
    const range: RangeType = DatumGetRangeTypeP(entryvec.vector[i].key);
    const empty = [false];
    SingleBoundSortItem.at(sortItems, i - 1).index = i;
    const bound2 = new RangeBound();
    // Put appropriate bound into array
    if (use_upper_bound) {
      range_deserialize(typcache, range, bound2, SingleBoundSortItem.at(sortItems, i - 1).bound, empty);
    } else {
      range_deserialize(typcache, range, SingleBoundSortItem.at(sortItems, i - 1).bound, bound2, empty);
    }
  }
  qsort_arg(sortItems, maxoff, SingleBoundSortItem.$size, single_bound_cmp, typcache);
  split_idx = Math.trunc(maxoff / 2) & 0xffff;
  v.spl_nleft = 0;
  v.spl_nright = 0;
  for (i = 0; i < maxoff; i++) {
    const idx: number = SingleBoundSortItem.at(sortItems, i).index;
    const range: RangeType = DatumGetRangeTypeP(entryvec.vector[idx].key);
    if (i < split_idx) {
      if (v.spl_nleft > 0) {
        left_range = range_super_union(typcache, left_range, range);
      } else {
        left_range = range;
      }
      v.spl_left[v.spl_nleft++] = idx & 0xffff;
    } else {
      if (v.spl_nright > 0) {
        right_range = range_super_union(typcache, right_range, range);
      } else {
        right_range = range;
      }
      v.spl_right[v.spl_nright++] = idx & 0xffff;
    }
  }
  v.spl_ldatum = RangeTypePGetDatum(left_range);
  v.spl_rdatum = RangeTypePGetDatum(right_range);
}

/**
 * Double sorting split algorithm.
 *
 * The algorithm considers dividing ranges into two groups. The first (left)
 * group contains general left bound. The second (right) group contains
 * general right bound. The challenge is to find upper bound of left group
 * and lower bound of right group so that overlap of groups is minimal and
 * ratio of distribution is acceptable. Algorithm finds for each lower bound of
 * right group minimal upper bound of left group, and for each upper bound of
 * left group maximal lower bound of right group. For each found pair
 * range_gist_consider_split considers replacement of currently selected
 * split with the new one.
 *
 * After that, all the entries are divided into three groups:
 * 1) Entries which should be placed to the left group
 * 2) Entries which should be placed to the right group
 * 3) "Common entries" which can be placed to either group without affecting
 *   amount of overlap.
 *
 * The common ranges are distributed by difference of distance from lower
 * bound of common range to lower bound of right group and distance from upper
 * bound of common range to upper bound of left group.
 *
 * For details see:
 * "A new double sorting-based node splitting algorithm for R-tree",
 * A. Korotkov
 * http://syrcose.ispras.ru/2011/files/SYRCoSE2011_Proceedings.pdf#page=36
 */
export function range_gist_double_sorting_split(typcache: TypeCacheEntry, entryvec: GistEntryVector, v: GIST_SPLITVEC): void {
  let i: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let left_range: RangeType = null;
  let right_range: RangeType = null;
  let common_entries_count: number = 0;
  let by_lower: NonEmptyRange = null;
  let by_upper: NonEmptyRange = null;
  let common_entries: CommonEntry = null;
  let nentries: number = 0;
  let i1: number = 0;
  let i2: number = 0;
  let right_lower: RangeBound = null;
  let left_upper: RangeBound = null;
  const context = new ConsiderSplitContext();
  context.typcache = typcache;
  context.has_subtype_diff = typcache.rng_subdiff_finfo.fn_oid !== 0;
  maxoff = entryvec.n - 1 & 0xffff;
  nentries = context.entries_count = maxoff - FirstOffsetNumber + 1;
  context.first = true;
  // Allocate arrays for sorted range bounds
  by_lower = allocObjs(NonEmptyRange, nentries);
  by_upper = allocObjs(NonEmptyRange, nentries);
  // Fill arrays of bounds
  for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
    const range: RangeType = DatumGetRangeTypeP(entryvec.vector[i].key);
    const empty = [false];
    range_deserialize(typcache, range, NonEmptyRange.at(by_lower, i - FirstOffsetNumber), NonEmptyRange.at(by_lower, i - FirstOffsetNumber).upper, empty);
  }
  // Make two arrays of range bounds: one sorted by lower bound and another
  // sorted by upper bound.
  copyAs(by_upper, "obj", by_lower, "obj", nentries * sizeof(NonEmptyRange));
  qsort_arg(by_lower, nentries, sizeof(NonEmptyRange), interval_cmp_lower, typcache);
  qsort_arg(by_upper, nentries, sizeof(NonEmptyRange), interval_cmp_upper, typcache);
  // The goal is to form a left and right range, so that every entry
  // range is contained by either left or right interval (or both).
  //
  // For example, with the ranges (0,1), (1,3), (2,3), (2,4):
  //
  // 0 1 2 3 4
  // +-+
  //  +---+
  //    +-+
  //    +---+
  //
  // The left and right ranges are of the form (0,a) and (b,4).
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
  right_lower = NonEmptyRange.at(by_lower, i1);
  left_upper = NonEmptyRange.at(by_upper, i2);
  while (true) {
    // Find next lower bound of right group.
    while (i1 < nentries && range_cmp_bounds(typcache, right_lower, NonEmptyRange.at(by_lower, i1)) === 0) {
      if (range_cmp_bounds(typcache, NonEmptyRange.at(by_lower, i1).upper, left_upper) > 0) {
        left_upper = NonEmptyRange.at(by_lower, i1).upper;
      }
      i1++;
    }
    if (i1 >= nentries) {
      break;
    }
    right_lower = NonEmptyRange.at(by_lower, i1);
    // Find count of ranges which anyway should be placed to the left
    // group.
    while (i2 < nentries && range_cmp_bounds(typcache, NonEmptyRange.at(by_upper, i2).upper, left_upper) <= 0) {
      i2++;
    }
    // Consider found split to see if it's better than what we had.
    range_gist_consider_split(context, right_lower, i1, left_upper, i2);
  }
  // Iterate over upper bound of left group finding greatest possible lower
  // bound of right group.
  i1 = nentries - 1;
  i2 = nentries - 1;
  right_lower = NonEmptyRange.at(by_lower, i1).upper;
  left_upper = NonEmptyRange.at(by_upper, i2).upper;
  while (true) {
    // Find next upper bound of left group.
    while (i2 >= 0 && range_cmp_bounds(typcache, left_upper, NonEmptyRange.at(by_upper, i2).upper) === 0) {
      if (range_cmp_bounds(typcache, NonEmptyRange.at(by_upper, i2), right_lower) < 0) {
        right_lower = NonEmptyRange.at(by_upper, i2);
      }
      i2--;
    }
    if (i2 < 0) {
      break;
    }
    left_upper = NonEmptyRange.at(by_upper, i2).upper;
    // Find count of intervals which anyway should be placed to the right
    // group.
    while (i1 >= 0 && range_cmp_bounds(typcache, NonEmptyRange.at(by_lower, i1), right_lower) >= 0) {
      i1--;
    }
    // Consider found split to see if it's better than what we had.
    range_gist_consider_split(context, right_lower, i1 + 1, left_upper, i2 + 1);
  }
  // If we failed to find any acceptable splits, use trivial split.
  if (context.first) {
    range_gist_fallback_split(typcache, entryvec, v);
    return;
  }
  // Ok, we have now selected bounds of the groups. Now we have to
  // distribute entries themselves. At first we distribute entries which can
  // be placed unambiguously and collect "common entries" to array.
  // Allocate vectors for results
  v.spl_left = numbers(Uint16Array, nentries);
  v.spl_right = numbers(Uint16Array, nentries);
  v.spl_nleft = 0;
  v.spl_nright = 0;
  // Allocate an array for "common entries" - entries which can be placed to
  // either group without affecting overlap along selected axis.
  common_entries_count = 0;
  common_entries = allocObjs(CommonEntry, nentries);
  // Distribute entries which can be distributed unambiguously, and collect
  // common entries.
  for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
    let range: RangeType = null;
    const empty = [false];
    // Get upper and lower bounds along selected axis.
    range = DatumGetRangeTypeP(entryvec.vector[i].key);
    const lower = new RangeBound();
    const upper = new RangeBound();
    range_deserialize(typcache, range, lower, upper, empty);
    if (range_cmp_bounds(typcache, upper, context.left_upper) <= 0) {
      // Fits in the left group
      if (range_cmp_bounds(typcache, lower, context.right_lower) >= 0) {
        // Fits also in the right group, so "common entry"
        CommonEntry.at(common_entries, common_entries_count).index = i;
        if (context.has_subtype_diff) {
          // delta = (lower - context.right_lower) -
          // (context.left_upper - upper)
          CommonEntry.at(common_entries, common_entries_count).delta = call_subtype_diff(typcache, lower.val, context.right_lower.val) - call_subtype_diff(typcache, context.left_upper.val, upper.val);
        } else {
          // Without subtype_diff, take all deltas as zero
          CommonEntry.at(common_entries, common_entries_count).delta = 0;
        }
        common_entries_count++;
      } else {
        // Doesn't fit to the right group, so join to the left group
        if (v.spl_nleft > 0) {
          left_range = range_super_union(typcache, left_range, range);
        } else {
          left_range = range;
        }
        v.spl_left[v.spl_nleft++] = i;
      }
    } else {
      // Each entry should fit on either left or right group. Since this
      // entry didn't fit in the left group, it better fit in the right
      // group.
      if (v.spl_nright > 0) {
        right_range = range_super_union(typcache, right_range, range);
      } else {
        right_range = range;
      }
      v.spl_right[v.spl_nright++] = i;
    }
  }
  // Distribute "common entries", if any.
  if (common_entries_count > 0) {
    // Sort "common entries" by calculated deltas in order to distribute
    // the most ambiguous entries first.
    pg_qsort(common_entries, common_entries_count, CommonEntry.$size, common_entry_cmp);
    // Distribute "common entries" between groups according to sorting.
    for (i = 0; i < common_entries_count; i++) {
      let range: RangeType = null;
      const idx: number = CommonEntry.at(common_entries, i).index;
      range = DatumGetRangeTypeP(entryvec.vector[idx].key);
      // Check if we have to place this entry in either group to achieve
      // LIMIT_RATIO.
      if (i < context.common_left) {
        if (v.spl_nleft > 0) {
          left_range = range_super_union(typcache, left_range, range);
        } else {
          left_range = range;
        }
        v.spl_left[v.spl_nleft++] = idx & 0xffff;
      } else {
        if (v.spl_nright > 0) {
          right_range = range_super_union(typcache, right_range, range);
        } else {
          right_range = range;
        }
        v.spl_right[v.spl_nright++] = idx & 0xffff;
      }
    }
  }
  v.spl_ldatum = left_range ?? 0;
  v.spl_rdatum = right_range ?? 0;
}

/**
 * Consider replacement of currently selected split with a better one
 * during range_gist_double_sorting_split.
 */
export function range_gist_consider_split(context: ConsiderSplitContext, right_lower: RangeBound, min_left_count: number, left_upper: RangeBound, max_left_count: number): void {
  let left_count: number = 0;
  let right_count: number = 0;
  let ratio: number = 0;
  let overlap: number = 0;
  // Calculate entries distribution ratio assuming most uniform distribution
  // of common entries.
  if (min_left_count >= Math.trunc((context.entries_count + 1) / 2)) {
    left_count = min_left_count;
  } else if (max_left_count <= Math.trunc(context.entries_count / 2)) {
    left_count = max_left_count;
  } else {
    left_count = Math.trunc(context.entries_count / 2);
  }
  right_count = context.entries_count - left_count;
  // Ratio of split: quotient between size of smaller group and total
  // entries count.  This is necessarily 0.5 or less; if it's less than
  // LIMIT_RATIO then we will never accept the new split.
  ratio = Math.fround(Math.fround(left_count < right_count ? left_count : right_count) / Math.fround(context.entries_count));
  if (ratio > LIMIT_RATIO) {
    let selectthis: boolean = false;
    // The ratio is acceptable, so compare current split with previously
    // selected one. We search for minimal overlap (allowing negative
    // values) and minimal ratio secondarily.  If subtype_diff is
    // available, it's used for overlap measure.  Without subtype_diff we
    // use number of "common entries" as an overlap measure.
    if (context.has_subtype_diff) {
      overlap = Math.fround(call_subtype_diff(context.typcache, left_upper.val, right_lower.val));
    } else {
      overlap = Math.fround(max_left_count - min_left_count);
    }
    // If there is no previous selection, select this split
    if (context.first) {
      selectthis = true;
    } else {
      // Choose the new split if it has a smaller overlap, or same
      // overlap but better ratio.
      if (overlap < context.overlap || overlap === context.overlap && ratio > context.ratio) {
        selectthis = true;
      }
    }
    if (selectthis) {
      // save information about selected split
      context.first = false;
      context.ratio = ratio;
      context.overlap = overlap;
      context.right_lower = right_lower;
      context.left_upper = left_upper;
      context.common_left = max_left_count - left_count;
      context.common_right = left_count - min_left_count;
    }
  }
}

/**
 * Find class number for range.
 *
 * The class number is a valid combination of the properties of the
 * range.  Note: the highest possible number is 8, because CLS_EMPTY
 * can't be combined with anything else.
 */
export function get_gist_range_class(range: RangeType): number {
  let classNumber: number = 0;
  let flags: number = 0;
  flags = range_get_flags(range);
  if (flags & RANGE_EMPTY) {
    classNumber = CLS_EMPTY;
  } else {
    classNumber = 0;
    if (flags & RANGE_LB_INF) {
      classNumber |= CLS_LOWER_INF;
    }
    if (flags & RANGE_UB_INF) {
      classNumber |= CLS_UPPER_INF;
    }
    if (flags & RANGE_CONTAIN_EMPTY) {
      classNumber |= CLS_CONTAIN_EMPTY;
    }
  }
  return classNumber;
}

/** Comparison function for range_gist_single_sorting_split. */
export function single_bound_cmp(a: any, b: any, arg: any): number {
  const i1: SingleBoundSortItem = a;
  const i2: SingleBoundSortItem = b;
  const typcache: TypeCacheEntry = arg;
  return range_cmp_bounds(typcache, i1.bound, i2.bound);
}

/** Compare NonEmptyRanges by lower bound. */
export function interval_cmp_lower(a: any, b: any, arg: any): number {
  const i1: NonEmptyRange = a;
  const i2: NonEmptyRange = b;
  const typcache: TypeCacheEntry = arg;
  return range_cmp_bounds(typcache, i1, i2);
}

/** Compare NonEmptyRanges by upper bound. */
export function interval_cmp_upper(a: any, b: any, arg: any): number {
  const i1: NonEmptyRange = a;
  const i2: NonEmptyRange = b;
  const typcache: TypeCacheEntry = arg;
  return range_cmp_bounds(typcache, i1.upper, i2.upper);
}

/** Compare CommonEntrys by their deltas. */
export function common_entry_cmp(i1: any, i2: any): number {
  const delta1: number = i1.delta;
  const delta2: number = i2.delta;
  if (delta1 < delta2) {
    return -1;
  } else if (delta1 > delta2) {
    return 1;
  } else {
    return 0;
  }
}

/**
 * Convenience function to invoke type-specific subtype_diff function.
 * Caller must have already checked that there is one for the range type.
 */
export function call_subtype_diff(typcache: TypeCacheEntry, val1: Datum, val2: Datum): number {
  let value: number = 0;
  value = DatumGetFloat8(FunctionCall2Coll(typcache.rng_subdiff_finfo, typcache.rng_collation, val1, val2));
  // Cope with buggy subtype_diff function by returning zero
  if (value >= 0) {
    return value;
  }
  return 0;
}

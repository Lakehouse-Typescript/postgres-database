// rangetypes_typanalyze.c
//   Functions for gathering statistics from range columns
//
// For a range type column, histograms of lower and upper bounds, and
// the fraction of NULL and empty ranges are collected.
//
// Both histograms have the same length, and they are combined into a
// single array of ranges. This has the same shape as the histogram that
// std_typanalyze would collect, but the values are different. Each range
// in the array is a valid range, even though the lower and upper bounds
// come from different tuples. In theory, the standard scalar selectivity
// functions could be used with the combined histogram.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/rangetypes_typanalyze.c
import { default_statistics_target } from '../../commands/analyze.ts';
import { vacuum_delay_point } from '../../commands/vacuum.ts';
import { multirange_get_bounds, multirange_get_typcache } from './multirangetypes.ts';
import { range_cmp_bounds, range_deserialize, range_get_typcache, range_serialize } from './rangetypes.ts';
import { getBaseType } from '../cache/lsyscache.ts';
import { FunctionCall2Coll } from '../fmgr/fmgr.ts';
import { Float8LessOperator } from '../../../include/catalog/pg_operator_d.ts';
import { STATISTIC_KIND_BOUNDS_HISTOGRAM, STATISTIC_KIND_RANGE_LENGTH_HISTOGRAM } from '../../../include/catalog/pg_statistic_d.ts';
import { FLOAT8OID, TYPALIGN_DOUBLE, TYPTYPE_MULTIRANGE } from '../../../include/catalog/pg_type_d.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { get_float8_infinity } from '../../../include/utils/float.inline.ts';
import { DatumGetMultirangeTypeP } from '../../../include/utils/multirangetypes.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { RangeBound } from '../../../include/utils/rangetypes.ts';
import { DatumGetRangeTypeP } from '../../../include/utils/rangetypes.inline.ts';
import { Arr, Datum, allocArr, allocObjs, asArr, assignAs, newArray, numbers, typed } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetFloat8, DatumGetPointer, Float8GetDatum, VARSIZE_ANY } from '../../../runtime/datum.ts';
import { qsort_interruptible } from '../../../runtime/sort.ts';
import type { AnalyzeAttrFetchFunc, VacAttrStats } from '../../../include/commands/vacuum.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { MultirangeType } from '../../../include/utils/multirangetypes.ts';
import type { RangeType } from '../../../include/utils/rangetypes.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';

/** range_typanalyze -- typanalyze function for range columns */
export function range_typanalyze(fcinfo: FunctionCallInfoBaseData): Datum {
  const stats: VacAttrStats = DatumGetPointer(fcinfo.args[0].value);
  let typcache: TypeCacheEntry = null;
  // Get information about range type; note column might be a domain
  typcache = range_get_typcache(fcinfo, getBaseType(stats.attrtypid));
  if (stats.attstattarget < 0) {
    stats.attstattarget = default_statistics_target;
  }
  stats.compute_stats = compute_range_stats;
  stats.extra_data = typcache;
  // same as in std_typanalyze
  stats.minrows = 300 * stats.attstattarget;
  return BoolGetDatum(true);
}

/**
 * multirange_typanalyze -- typanalyze function for multirange columns
 *
 * We do the same analysis as for ranges, but on the smallest range that
 * completely includes the multirange.
 */
export function multirange_typanalyze(fcinfo: FunctionCallInfoBaseData): Datum {
  const stats: VacAttrStats = DatumGetPointer(fcinfo.args[0].value);
  let typcache: TypeCacheEntry = null;
  // Get information about multirange type; note column might be a domain
  typcache = multirange_get_typcache(fcinfo, getBaseType(stats.attrtypid));
  if (stats.attstattarget < 0) {
    stats.attstattarget = default_statistics_target;
  }
  stats.compute_stats = compute_range_stats;
  stats.extra_data = typcache;
  // same as in std_typanalyze
  stats.minrows = 300 * stats.attstattarget;
  return BoolGetDatum(true);
}

/** Comparison function for sorting float8s, used for range lengths. */
export function float8_qsort_cmp(a1: any, a2: any, arg: any): number {
  const f1: Arr<number> = asArr(a1, "f64");
  const f2: Arr<number> = asArr(a2, "f64");
  if (f1[0] < f2[0]) {
    return -1;
  } else if (f1[0] === f2[0]) {
    return 0;
  } else {
    return 1;
  }
}

/** Comparison function for sorting RangeBounds. */
export function range_bound_qsort_cmp(a1: any, a2: any, arg: any): number {
  const b1: RangeBound = a1;
  const b2: RangeBound = a2;
  const typcache: TypeCacheEntry = arg;
  return range_cmp_bounds(typcache, b1, b2);
}

/** compute_range_stats() -- compute statistics for a range column */
export function compute_range_stats(stats: VacAttrStats, fetchfunc: AnalyzeAttrFetchFunc, samplerows: number, totalrows: number): void {
  let typcache: TypeCacheEntry = stats.extra_data;
  let mltrng_typcache: TypeCacheEntry = null;
  let has_subdiff: boolean = false;
  let null_cnt: number = 0;
  let non_null_cnt: number = 0;
  let non_empty_cnt: number = 0;
  let empty_cnt: number = 0;
  let range_no: number = 0;
  let slot_idx: number = 0;
  const num_bins: number = stats.attstattarget;
  let num_hist: number = 0;
  let lengths: Arr<number> = null;
  let lowers: RangeBound = null;
  let uppers: RangeBound = null;
  let total_width: number = 0;
  if (typcache.typtype === TYPTYPE_MULTIRANGE) {
    mltrng_typcache = typcache;
    typcache = typcache.rngtype;
  } else {
  }
  has_subdiff = typcache.rng_subdiff_finfo.fn_oid !== 0;
  // Allocate memory to hold range bounds and lengths of the sample ranges.
  lowers = allocObjs(RangeBound, samplerows);
  uppers = allocObjs(RangeBound, samplerows);
  lengths = numbers(Float64Array, samplerows);
  // Loop over the sample ranges.
  for (range_no = 0; range_no < samplerows; range_no++) {
    let value: Datum = 0;
    const isnull = [false];
    const empty = [false];
    let multirange: MultirangeType = null;
    let range: RangeType = null;
    let length: number = 0;
    vacuum_delay_point(true);
    value = fetchfunc(stats, range_no, isnull);
    if (isnull[0]) {
      // range is null, just count that
      null_cnt++;
      continue;
    }
    // XXX: should we ignore wide values, like std_typanalyze does, to
    // avoid bloating the statistics table?
    total_width += VARSIZE_ANY(DatumGetPointer(value));
    const lower = new RangeBound();
    const upper = new RangeBound();
    // Get range and deserialize it for further analysis.
    if (mltrng_typcache !== null) {
      // Treat multiranges like a big range without gaps.
      multirange = DatumGetMultirangeTypeP(value);
      if (multirange.rangeCount !== 0) {
        const tmp = new RangeBound();
        multirange_get_bounds(typcache, multirange, 0, lower, tmp);
        multirange_get_bounds(typcache, multirange, (multirange.rangeCount - 1) >>> 0, tmp, upper);
        empty[0] = false;
      } else {
        empty[0] = true;
      }
    } else {
      range = DatumGetRangeTypeP(value);
      range_deserialize(typcache, range, lower, upper, empty);
    }
    if (!empty[0]) {
      // Remember bounds and length for further usage in histograms
      assignAs(RangeBound, RangeBound.at(lowers, non_empty_cnt), lower);
      assignAs(RangeBound, RangeBound.at(uppers, non_empty_cnt), upper);
      if (lower.infinite || upper.infinite) {
        // Length of any kind of an infinite range is infinite
        length = get_float8_infinity();
      } else if (has_subdiff) {
        // For an ordinary range, use subdiff function between upper
        // and lower bound values.
        length = DatumGetFloat8(FunctionCall2Coll(typcache.rng_subdiff_finfo, typcache.rng_collation, upper.val, lower.val));
      } else {
        // Use default value of 1.0 if no subdiff is available.
        length = 1;
      }
      lengths[non_empty_cnt] = length;
      non_empty_cnt++;
    } else {
      empty_cnt++;
    }
    non_null_cnt++;
  }
  slot_idx = 0;
  // We can only compute real stats if we found some non-null values.
  if (non_null_cnt > 0) {
    let bound_hist_values: Arr<Datum> = null;
    let length_hist_values: Arr<Datum> = null;
    let pos: number = 0;
    let posfrac: number = 0;
    let delta: number = 0;
    let deltafrac: number = 0;
    let i: number = 0;
    let old_cxt: MemoryContextData = null;
    let emptyfrac: Arr<number> = null;
    stats.stats_valid = true;
    // Do the simple null-frac and width stats
    stats.stanullfrac = Math.fround(null_cnt / samplerows);
    stats.stawidth = Math.trunc(total_width / non_null_cnt);
    // Estimate that non-null values are unique
    stats.stadistinct = Math.fround(-1 * (1 - stats.stanullfrac));
    // Must copy the target values into anl_context
    old_cxt = MemoryContextSwitchTo(stats.anl_context);
    // Generate a bounds histogram slot entry if there are at least two
    // values.
    if (non_empty_cnt >= 2) {
      // Sort bound values
      qsort_interruptible(lowers, non_empty_cnt, RangeBound.$size, range_bound_qsort_cmp, typcache);
      qsort_interruptible(uppers, non_empty_cnt, RangeBound.$size, range_bound_qsort_cmp, typcache);
      num_hist = non_empty_cnt;
      if (num_hist > num_bins) {
        num_hist = num_bins + 1;
      }
      bound_hist_values = newArray<Datum>(num_hist, 0);
      // The object of this loop is to construct ranges from first and
      // last entries in lowers[] and uppers[] along with evenly-spaced
      // values in between. So the i'th value is a range of lowers[(i *
      // (nvals - 1)) / (num_hist - 1)] and uppers[(i * (nvals - 1)) /
      // (num_hist - 1)]. But computing that subscript directly risks
      // integer overflow when the stats target is more than a couple
      // thousand.  Instead we add (nvals - 1) / (num_hist - 1) to pos
      // at each step, tracking the integral and fractional parts of the
      // sum separately.
      delta = Math.trunc((non_empty_cnt - 1) / (num_hist - 1));
      deltafrac = (non_empty_cnt - 1) % (num_hist - 1);
      pos = posfrac = 0;
      for (i = 0; i < num_hist; i++) {
        bound_hist_values[i] = range_serialize(typcache, RangeBound.at(lowers, pos), RangeBound.at(uppers, pos), false, null) ?? 0;
        pos += delta;
        posfrac += deltafrac;
        if (posfrac >= num_hist - 1) {
          // fractional part exceeds 1, carry to integer part
          pos++;
          posfrac -= num_hist - 1;
        }
      }
      stats.stakind[slot_idx] = STATISTIC_KIND_BOUNDS_HISTOGRAM;
      stats.stavalues[slot_idx] = bound_hist_values;
      stats.numvalues[slot_idx] = num_hist;
      // Store ranges even if we're analyzing a multirange column
      stats.statypid[slot_idx] = typcache.type_id;
      stats.statyplen[slot_idx] = typcache.typlen;
      stats.statypbyval[slot_idx] = typcache.typbyval;
      stats.statypalign.$put(slot_idx, typcache.typalign);
      slot_idx++;
    }
    // Generate a length histogram slot entry if there are at least two
    // values.
    if (non_empty_cnt >= 2) {
      // Ascending sort of range lengths for further filling of
      // histogram
      qsort_interruptible(typed(lengths, "f64"), non_empty_cnt, 8, float8_qsort_cmp, null);
      num_hist = non_empty_cnt;
      if (num_hist > num_bins) {
        num_hist = num_bins + 1;
      }
      length_hist_values = newArray<Datum>(num_hist, 0);
      // The object of this loop is to copy the first and last lengths[]
      // entries along with evenly-spaced values in between. So the i'th
      // value is lengths[(i * (nvals - 1)) / (num_hist - 1)]. But
      // computing that subscript directly risks integer overflow when
      // the stats target is more than a couple thousand.  Instead we
      // add (nvals - 1) / (num_hist - 1) to pos at each step, tracking
      // the integral and fractional parts of the sum separately.
      delta = Math.trunc((non_empty_cnt - 1) / (num_hist - 1));
      deltafrac = (non_empty_cnt - 1) % (num_hist - 1);
      pos = posfrac = 0;
      for (i = 0; i < num_hist; i++) {
        length_hist_values[i] = Float8GetDatum(lengths[pos]);
        pos += delta;
        posfrac += deltafrac;
        if (posfrac >= num_hist - 1) {
          // fractional part exceeds 1, carry to integer part
          pos++;
          posfrac -= num_hist - 1;
        }
      }
    } else {
      // Even when we don't create the histogram, store an empty array
      // to mean "no histogram". We can't just leave stavalues NULL,
      // because get_attstatsslot() errors if you ask for stavalues, and
      // it's NULL. We'll still store the empty fraction in stanumbers.
      length_hist_values = allocArr("datum", 0);
      num_hist = 0;
    }
    stats.staop[slot_idx] = Float8LessOperator;
    stats.stacoll[slot_idx] = InvalidOid;
    stats.stavalues[slot_idx] = length_hist_values;
    stats.numvalues[slot_idx] = num_hist;
    stats.statypid[slot_idx] = FLOAT8OID;
    stats.statyplen[slot_idx] = 8;
    stats.statypbyval[slot_idx] = true;
    stats.statypalign.$put(slot_idx, TYPALIGN_DOUBLE);
    // Store the fraction of empty ranges
    emptyfrac = numbers(Float32Array, 1);
    emptyfrac[0] = Math.fround(empty_cnt / non_null_cnt);
    stats.stanumbers[slot_idx] = emptyfrac;
    stats.numnumbers[slot_idx] = 1;
    stats.stakind[slot_idx] = STATISTIC_KIND_RANGE_LENGTH_HISTOGRAM;
    slot_idx++;
    MemoryContextSwitchTo(old_cxt);
  } else if (null_cnt > 0) {
    // We found only nulls; assume the column is entirely null
    stats.stats_valid = true;
    stats.stanullfrac = Math.fround(1);
    stats.stawidth = 0; // "unknown"
    stats.stadistinct = Math.fround(0); // "unknown"
  }
  // We don't need to bother cleaning up any of our temporary palloc's. The
  // hashtable should also go away, as it used a child memory context.
}

// array_typanalyze.c
//   Functions for gathering statistics from array columns
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/array_typanalyze.c
import { toast_raw_datum_size } from '../../access/common/detoast.ts';
import { std_typanalyze } from '../../commands/analyze.ts';
import { vacuum_delay_point } from '../../commands/vacuum.ts';
import { deconstruct_array } from './arrayfuncs.ts';
import { datumCopy } from './datum.ts';
import { get_base_element_type } from '../cache/lsyscache.ts';
import { lookup_type_cache } from '../cache/typcache.ts';
import { FunctionCall1Coll, FunctionCall2Coll, pg_detoast_datum } from '../fmgr/fmgr.ts';
import { CurrentMemoryContext } from '../mmgr/mcxt.ts';
import { STATISTIC_NUM_SLOTS } from '../../../include/catalog/pg_statistic.ts';
import { STATISTIC_KIND_DECHIST, STATISTIC_KIND_MCELEM } from '../../../include/catalog/pg_statistic_d.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { HASHCTL, HASH_BLOBS, HASH_COMPARE, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FUNCTION, HASH_REMOVE, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { TYPECACHE_CMP_PROC_FINFO, TYPECACHE_EQ_OPR, TYPECACHE_HASH_PROC_FINFO } from '../../../include/utils/typcache.ts';
import { $, Arr, Datum, Layout, Struct, elemAt, fieldBox, newArray, numbers, scalarBox, typed } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt32, DatumGetPointer, DatumGetUInt32 } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { hash_create, hash_get_num_entries, hash_search, hash_seq_init, hash_seq_search } from '../../../runtime/hash.ts';
import { pfree } from '../../../runtime/memory.ts';
import { qsort_interruptible } from '../../../runtime/sort.ts';
import type { AnalyzeAttrComputeStatsFunc, AnalyzeAttrFetchFunc, VacAttrStats } from '../../../include/commands/vacuum.ts';
import type { FmgrInfo, FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const ARRAY_WIDTH_THRESHOLD = 65536;

/** Extra data for compute_array_stats function */
export class ArrayAnalyzeExtraData extends Struct {
  /** element type's OID */
  type_id: Oid = 0;
  /** default equality operator's OID */
  eq_opr: Oid = 0;
  /** collation to use */
  coll_id: Oid = 0;
  /** physical properties of element type */
  typbyval: boolean = false;
  typlen: number = 0;
  typalign: number = 0;
  cmp: FmgrInfo = null;
  hash: FmgrInfo = null;
  std_compute_stats: AnalyzeAttrComputeStatsFunc = null;
  std_extra_data: any = null;
  $copy(s: any): void { this.type_id = s.type_id; this.eq_opr = s.eq_opr; this.coll_id = s.coll_id; this.typbyval = s.typbyval; this.typlen = s.typlen; this.typalign = s.typalign; this.cmp = s.cmp; this.hash = s.hash; this.std_compute_stats = s.std_compute_stats; this.std_extra_data = s.std_extra_data; }
  $clear(): void { this.type_id = 0; this.eq_opr = 0; this.coll_id = 0; this.typbyval = false; this.typlen = 0; this.typalign = 0; this.cmp = null; this.hash = null; this.std_compute_stats = null; this.std_extra_data = null; }
  static at(p: ArrayAnalyzeExtraData, i: number): ArrayAnalyzeExtraData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type_id", 0, "u32", 0], ["eq_opr", 4, "u32", 0], ["coll_id", 8, "u32", 0], ["typbyval", 12, "bool", 0], ["typlen", 14, "i16", 0], ["typalign", 16, "i8", 0], ["cmp", 24, "ptr", 0], ["hash", 32, "ptr", 0], ["std_compute_stats", 40, "ptr", 0], ["std_extra_data", 48, "ptr", 0]];
}

/** A hash table entry for the Lossy Counting algorithm */
export class TrackItem extends Struct {
  /** This is 'e' from the LC algorithm. */
  key$v: Datum = 0;
  key$p: Arr<Datum> = null;
  get key(): Datum { const p = this.key$p; return p === null ? this.key$v : p[0]; }
  set key(v: Datum) { const p = this.key$p; if (p === null) this.key$v = v; else p[0] = v; }
  get key$(): Arr<Datum> { return (this.key$p ??= fieldBox(this.key$v, "datum")); }
  /** This is 'f'. */
  frequency: number = 0;
  /** And this is 'delta'. */
  delta: number = 0;
  /** For de-duplication of array elements. */
  last_container: number = 0;
  $copy(s: any): void { this.key = s.key; this.frequency = s.frequency; this.delta = s.delta; this.last_container = s.last_container; }
  $clear(): void { this.key = 0; this.frequency = 0; this.delta = 0; this.last_container = 0; }
  static at(p: TrackItem, i: number): TrackItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["key", 0, "datum", 0], ["frequency", 8, "i32", 0], ["delta", 12, "i32", 0], ["last_container", 16, "i32", 0]];
}

/** A hash table entry for distinct-elements counts */
export class DECountItem extends Struct {
  /** Count of distinct elements in an array */
  count: number = 0;
  /** Number of arrays seen with this count */
  frequency: number = 0;
  $copy(s: any): void { this.count = s.count; this.frequency = s.frequency; }
  $clear(): void { this.count = 0; this.frequency = 0; }
  static at(p: DECountItem, i: number): DECountItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["count", 0, "i32", 0], ["frequency", 4, "i32", 0]];
}

/** For error reports. */
const $c = 'array_typanalyze.c';

// To avoid consuming too much memory, IO and CPU load during analysis, and/or
// too much space in the resulting pg_statistic rows, we ignore arrays that
// are wider than ARRAY_WIDTH_THRESHOLD (after detoasting!).  Note that this
// number is considerably more than the similar WIDTH_THRESHOLD limit used
// in analyze.c's standard typanalyze code.
// Extra data for compute_array_stats function
// Information about array element type
// element type's OID
// default equality operator's OID
// collation to use
// physical properties of element type
// Lookup data for element type's comparison and hash functions (these are
// in the type's typcache entry, which we expect to remain valid over the
// lifespan of the ANALYZE run)
// Saved state from std_typanalyze()
// While compute_array_stats is running, we keep a pointer to the extra data
// here for use by assorted subroutines.  compute_array_stats doesn't
// currently need to be re-entrant, so avoiding this is not worth the extra
// notational cruft that would be needed.
export let array_extra_data: ArrayAnalyzeExtraData = null;
export function set_array_extra_data(v: ArrayAnalyzeExtraData): ArrayAnalyzeExtraData { return (array_extra_data = v); }

// A hash table entry for the Lossy Counting algorithm

// This is 'e' from the LC algorithm.

// This is 'f'.

// And this is 'delta'.

// For de-duplication of array elements.

// A hash table entry for distinct-elements counts

// Count of distinct elements in an array

// Number of arrays seen with this count

/** array_typanalyze -- typanalyze function for array columns */
export function array_typanalyze(fcinfo: FunctionCallInfoBaseData): Datum {
  const stats: VacAttrStats = DatumGetPointer(fcinfo.args[0].value);
  let element_typeid: Oid = 0;
  let typentry: TypeCacheEntry = null;
  let extra_data: ArrayAnalyzeExtraData = null;
  // Call the standard typanalyze function.  It may fail to find needed
  // operators, in which case we also can't do anything, so just fail.
  if (!std_typanalyze(stats)) {
    return BoolGetDatum(false);
  }
  // Check attribute data type is a varlena array (or a domain over one).
  element_typeid = get_base_element_type(stats.attrtypid);
  if (element_typeid === 0) {
    throw elog(21, $c, 117, 'array_typanalyze')("array_typanalyze was invoked for non-array type %u", stats.attrtypid);
  }
  // Gather information about the element type.  If we fail to find
  // something, return leaving the state from std_typanalyze() in place.
  typentry = lookup_type_cache(element_typeid, TYPECACHE_EQ_OPR | TYPECACHE_CMP_PROC_FINFO | TYPECACHE_HASH_PROC_FINFO);
  if (typentry.eq_opr === 0 || typentry.cmp_proc_finfo.fn_oid === 0 || typentry.hash_proc_finfo.fn_oid === 0) {
    return BoolGetDatum(true);
  }
  // Store our findings for use by compute_array_stats()
  extra_data = new ArrayAnalyzeExtraData();
  extra_data.type_id = typentry.type_id;
  extra_data.eq_opr = typentry.eq_opr;
  extra_data.coll_id = stats.attrcollid; // collation we should use
  extra_data.typbyval = typentry.typbyval;
  extra_data.typlen = typentry.typlen;
  extra_data.typalign = typentry.typalign;
  extra_data.cmp = typentry.cmp_proc_finfo;
  extra_data.hash = typentry.hash_proc_finfo;
  // Save old compute_stats and extra_data for scalar statistics ...
  extra_data.std_compute_stats = stats.compute_stats;
  extra_data.std_extra_data = stats.extra_data;
  // ... and replace with our info
  stats.compute_stats = compute_array_stats;
  stats.extra_data = extra_data;
  // Note we leave stats->minrows set as std_typanalyze set it.  Should it
  // be increased for array analysis purposes?
  return BoolGetDatum(true);
}

/**
 * compute_array_stats() -- compute statistics for an array column
 *
 * This function computes statistics useful for determining selectivity of
 * the array operators <@, &&, and @>.  It is invoked by ANALYZE via the
 * compute_stats hook after sample rows have been collected.
 *
 * We also invoke the standard compute_stats function, which will compute
 * "scalar" statistics relevant to the btree-style array comparison operators.
 * However, exact duplicates of an entire array may be rare despite many
 * arrays sharing individual elements.  This especially afflicts long arrays,
 * which are also liable to lack all scalar statistics due to the low
 * WIDTH_THRESHOLD used in analyze.c.  So, in addition to the standard stats,
 * we find the most common array elements and compute a histogram of distinct
 * element counts.
 *
 * The algorithm used is Lossy Counting, as proposed in the paper "Approximate
 * frequency counts over data streams" by G. S. Manku and R. Motwani, in
 * Proceedings of the 28th International Conference on Very Large Data Bases,
 * Hong Kong, China, August 2002, section 4.2. The paper is available at
 * http://www.vldb.org/conf/2002/S10P03.pdf
 *
 * The Lossy Counting (aka LC) algorithm goes like this:
 * Let s be the threshold frequency for an item (the minimum frequency we
 * are interested in) and epsilon the error margin for the frequency. Let D
 * be a set of triples (e, f, delta), where e is an element value, f is that
 * element's frequency (actually, its current occurrence count) and delta is
 * the maximum error in f. We start with D empty and process the elements in
 * batches of size w. (The batch size is also known as "bucket size" and is
 * equal to 1/epsilon.) Let the current batch number be b_current, starting
 * with 1. For each element e we either increment its f count, if it's
 * already in D, or insert a new triple into D with values (e, 1, b_current
 * - 1). After processing each batch we prune D, by removing from it all
 * elements with f + delta <= b_current.  After the algorithm finishes we
 * suppress all elements from D that do not satisfy f >= (s - epsilon) * N,
 * where N is the total number of elements in the input.  We emit the
 * remaining elements with estimated frequency f/N.  The LC paper proves
 * that this algorithm finds all elements with true frequency at least s,
 * and that no frequency is overestimated or is underestimated by more than
 * epsilon.  Furthermore, given reasonable assumptions about the input
 * distribution, the required table size is no more than about 7 times w.
 *
 * In the absence of a principled basis for other particular values, we
 * follow ts_typanalyze() and use parameters s = 0.07/K, epsilon = s/10.
 * But we leave out the correction for stopwords, which do not apply to
 * arrays.  These parameters give bucket width w = K/0.007 and maximum
 * expected hashtable size of about 1000 * K.
 *
 * Elements may repeat within an array.  Since duplicates do not change the
 * behavior of <@, && or @>, we want to count each element only once per
 * array.  Therefore, we store in the finished pg_statistic entry each
 * element's frequency as the fraction of all non-null rows that contain it.
 * We divide the raw counts by nonnull_cnt to get those figures.
 */
export function compute_array_stats(stats: VacAttrStats, fetchfunc: AnalyzeAttrFetchFunc, samplerows: number, totalrows: number): void {
  let extra_data: ArrayAnalyzeExtraData = null;
  let num_mcelem: number = 0;
  let null_elem_cnt: number = 0;
  let analyzed_rows: number = 0;
  // This is D from the LC algorithm.
  let elements_tab: HTAB = null;
  // This is the current bucket number from the LC algorithm
  let b_current: number = 0;
  // This is 'w' from the LC algorithm
  let bucket_width: number = 0;
  let array_no: number = 0;
  let element_no: bigint = 0n;
  let item: TrackItem = null;
  let slot_idx: number = 0;
  let count_tab: HTAB = null;
  let count_item: DECountItem = null;
  extra_data = stats.extra_data;
  // Invoke analyze.c's standard analysis function to create scalar-style
  // stats for the column.  It will expect its own extra_data pointer, so
  // temporarily install that.
  stats.extra_data = extra_data.std_extra_data;
  extra_data.std_compute_stats(stats, fetchfunc, samplerows, totalrows);
  stats.extra_data = extra_data;
  // Set up static pointer for use by subroutines.  We wait till here in
  // case std_compute_stats somehow recursively invokes us (probably not
  // possible, but ...)
  array_extra_data = extra_data;
  // We want statistics_target * 10 elements in the MCELEM array. This
  // multiplier is pretty arbitrary, but is meant to reflect the fact that
  // the number of individual elements tracked in pg_statistic ought to be
  // more than the number of values for a simple scalar column.
  num_mcelem = stats.attstattarget * 10;
  // We set bucket width equal to num_mcelem / 0.007 as per the comment
  // above.
  bucket_width = Math.trunc(num_mcelem * 1000 / 7);
  const elem_hash_ctl = new HASHCTL();
  // Create the hashtable. It will be in local memory, so we don't need to
  // worry about overflowing the initial size. Also we don't need to pay any
  // attention to locking and memory management.
  elem_hash_ctl.keysize = 8;
  elem_hash_ctl.entrysize = TrackItem.$size, elem_hash_ctl.$entry = TrackItem;
  elem_hash_ctl.hash = element_hash;
  elem_hash_ctl.match = element_match;
  elem_hash_ctl.hcxt = CurrentMemoryContext;
  elements_tab = hash_create($("Analyzed elements table"), BigInt(num_mcelem), elem_hash_ctl, HASH_ELEM | HASH_FUNCTION | HASH_COMPARE | HASH_CONTEXT);
  const count_hash_ctl = new HASHCTL();
  // hashtable for array distinct elements counts
  count_hash_ctl.keysize = 4;
  count_hash_ctl.entrysize = DECountItem.$size, count_hash_ctl.$entry = DECountItem;
  count_hash_ctl.hcxt = CurrentMemoryContext;
  count_tab = hash_create($("Array distinct element count table"), 64n, count_hash_ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  // Initialize counters.
  b_current = 1;
  element_no = 0n;
  // Loop over the arrays.
  for (array_no = 0; array_no < samplerows; array_no++) {
    let value: Datum = 0;
    const isnull = [false];
    let array: ArrayType = null;
    const num_elems = [0];
    const elem_values = [null] as Arr<Arr<Datum>>;
    const elem_nulls = [null] as Arr<Arr<boolean>>;
    let null_present: boolean = false;
    let j: number = 0;
    const prev_element_no: bigint = element_no;
    const distinct_count = scalarBox("i32", 0);
    const count_item_found = [false];
    vacuum_delay_point(true);
    value = fetchfunc(stats, array_no, isnull);
    if (isnull[0]) {
      // ignore arrays that are null overall
      continue;
    }
    // Skip too-large values.
    if (toast_raw_datum_size(value) > ARRAY_WIDTH_THRESHOLD) {
      continue;
    } else {
      analyzed_rows++;
    }
    // Now detoast the array if needed, and deconstruct into datums.
    array = ArrayType.of(pg_detoast_datum(DatumGetPointer(value)));
    deconstruct_array(array, extra_data.type_id, extra_data.typlen, extra_data.typbyval, extra_data.typalign, elem_values, elem_nulls, num_elems);
    // We loop through the elements in the array and add them to our
    // tracking hashtable.
    null_present = false;
    for (j = 0; j < num_elems[0]; j++) {
      const elem_value: Datum[] = [0];
      const found = [false];
      // No null element processing other than flag setting here
      if (elem_nulls[0][j]) {
        null_present = true;
        continue;
      }
      // Lookup current element in hashtable, adding it if new
      elem_value[0] = elem_values[0][j];
      item = hash_search(elements_tab, elem_value, HASH_ENTER, found);
      if (found[0]) {
        // The element value is already on the tracking list
        // The operators we assist ignore duplicate array elements, so
        // count a given distinct element only once per array.
        if (item.last_container === array_no) {
          continue;
        }
        item.frequency++;
        item.last_container = array_no;
      } else {
        // Initialize new tracking list element
        // If element type is pass-by-reference, we must copy it into
        // palloc'd space, so that we can release the array below. (We
        // do this so that the space needed for element values is
        // limited by the size of the hashtable; if we kept all the
        // array values around, it could be much more.)
        item.key = datumCopy(elem_value[0], extra_data.typbyval, extra_data.typlen);
        item.frequency = 1;
        item.delta = b_current - 1;
        item.last_container = array_no;
      }
      // element_no is the number of elements processed (ie N)
      element_no++;
      // We prune the D structure after processing each bucket
      if (element_no % BigInt(bucket_width) === 0n) {
        prune_element_hashtable(elements_tab, b_current);
        b_current++;
      }
    }
    // Count null element presence once per array.
    if (null_present) {
      null_elem_cnt++;
    }
    // Update frequency of the particular array distinct element count.
    distinct_count[0] = Number(BigInt.asIntN(32, BigInt.asIntN(64, element_no - prev_element_no)));
    count_item = hash_search(count_tab, typed(distinct_count, "i32"), HASH_ENTER, count_item_found);
    if (count_item_found[0]) {
      count_item.frequency++;
    } else {
      count_item.frequency = 1;
    }
    // Free memory allocated while detoasting.
    if ((array ?? 0) !== value) {
      pfree(array);
    }
    pfree(elem_values[0]);
    pfree(elem_nulls[0]);
  }
  // Skip pg_statistic slots occupied by standard statistics
  slot_idx = 0;
  while (slot_idx < STATISTIC_NUM_SLOTS && stats.stakind[slot_idx] !== 0) {
    slot_idx++;
  }
  if (slot_idx > STATISTIC_NUM_SLOTS - 2) {
    throw elog(21, $c, 440, 'compute_array_stats')("insufficient pg_statistic slots for array stats");
  }
  // We can only compute real stats if we found some non-null values.
  if (analyzed_rows > 0) {
    const nonnull_cnt: number = analyzed_rows;
    let count_items_count: number = 0;
    let i: number = 0;
    let sort_table: Arr<TrackItem> = null;
    let track_len: number = 0;
    let cutoff_freq: bigint = 0n;
    let minfreq: bigint = 0n;
    let maxfreq: bigint = 0n;
    // We assume the standard stats code already took care of setting
    // stats_valid, stanullfrac, stawidth, stadistinct.  We'd have to
    // re-compute those values if we wanted to not store the standard
    // stats.
    // Construct an array of the interesting hashtable items, that is,
    // those meeting the cutoff frequency (s - epsilon)*N.  Also identify
    // the maximum frequency among these items.
    //
    // Since epsilon = s/10 and bucket_width = 1/epsilon, the cutoff
    // frequency is 9*N / bucket_width.
    cutoff_freq = BigInt.asIntN(64, 9n * element_no) / BigInt(bucket_width);
    i = Number(BigInt.asIntN(32, hash_get_num_entries(elements_tab))); // surely enough space
    sort_table = newArray(i, null);
    const scan_status = new HASH_SEQ_STATUS();
    hash_seq_init(scan_status, elements_tab);
    track_len = 0;
    maxfreq = 0n;
    while ((item = hash_seq_search(scan_status)) !== null) {
      if (BigInt(item.frequency) > cutoff_freq) {
        sort_table[track_len++] = item;
        maxfreq = maxfreq > BigInt(item.frequency) ? maxfreq : BigInt(item.frequency);
      }
    }
    // emit some statistics for debug purposes
    elog(12, $c, 488, 'compute_array_stats')?.("compute_array_stats: target # mces = %d, bucket width = %d, # elements = %ld, hashtable size = %d, usable entries = %d", num_mcelem, bucket_width, element_no, i, track_len);
    // If we obtained more elements than we really want, get rid of those
    // with least frequencies.  The easiest way is to qsort the array into
    // descending frequency order and truncate the array.
    //
    // If we did not find more elements than we want, then it is safe to
    // assume that the stored MCE array will contain every element with
    // frequency above the cutoff.  In that case, rather than storing the
    // smallest frequency we are keeping, we want to store the minimum
    // frequency that would have been accepted as a valid MCE.  The
    // selectivity functions can assume that that is an upper bound on the
    // frequency of elements not present in the array.
    //
    // If we found no candidate MCEs at all, we still want to record the
    // cutoff frequency, since it's still valid to assume that no element
    // has frequency more than that.
    if (num_mcelem < track_len) {
      qsort_interruptible(sort_table, track_len, 8, trackitem_compare_frequencies_desc, null);
      // set minfreq to the smallest frequency we're keeping
      minfreq = BigInt(sort_table[num_mcelem - 1].frequency);
    } else {
      num_mcelem = track_len;
      // set minfreq to the minimum frequency above the cutoff
      minfreq = BigInt.asIntN(64, cutoff_freq + 1n);
      // ensure maxfreq is nonzero, too
      if (track_len === 0) {
        maxfreq = minfreq;
      }
    }
    // Generate MCELEM slot entry
    if (num_mcelem >= 0) {
      let old_context: MemoryContextData = null;
      let mcelem_values: Arr<Datum> = null;
      let mcelem_freqs: Arr<number> = null;
      // We want to store statistics sorted on the element value using
      // the element type's default comparison function.  This permits
      // fast binary searches in selectivity estimation functions.
      qsort_interruptible(sort_table, num_mcelem, 8, trackitem_compare_element, null);
      // Must copy the target values into anl_context
      old_context = MemoryContextSwitchTo(stats.anl_context);
      // We sorted statistics on the element value, but we want to be
      // able to find the minimal and maximal frequencies without going
      // through all the values.  We also want the frequency of null
      // elements.  Store these three values at the end of mcelem_freqs.
      mcelem_values = newArray<Datum>(num_mcelem, 0);
      mcelem_freqs = numbers(Float32Array, num_mcelem + 3);
      // See comments above about use of nonnull_cnt as the divisor for
      // the final frequency estimates.
      for (i = 0; i < num_mcelem; i++) {
        const titem: TrackItem = sort_table[i];
        mcelem_values[i] = datumCopy(titem.key, extra_data.typbyval, extra_data.typlen);
        mcelem_freqs[i] = Math.fround(titem.frequency / nonnull_cnt);
      }
      mcelem_freqs[i++] = Math.fround(Number(minfreq) / nonnull_cnt);
      mcelem_freqs[i++] = Math.fround(Number(maxfreq) / nonnull_cnt);
      mcelem_freqs[i++] = Math.fround(null_elem_cnt / nonnull_cnt);
      MemoryContextSwitchTo(old_context);
      stats.stakind[slot_idx] = STATISTIC_KIND_MCELEM;
      stats.staop[slot_idx] = extra_data.eq_opr;
      stats.stacoll[slot_idx] = extra_data.coll_id;
      stats.stanumbers[slot_idx] = mcelem_freqs;
      // See above comment about extra stanumber entries
      stats.numnumbers[slot_idx] = num_mcelem + 3;
      stats.stavalues[slot_idx] = mcelem_values;
      stats.numvalues[slot_idx] = num_mcelem;
      // We are storing values of element type
      stats.statypid[slot_idx] = extra_data.type_id;
      stats.statyplen[slot_idx] = extra_data.typlen;
      stats.statypbyval[slot_idx] = extra_data.typbyval;
      stats.statypalign.$put(slot_idx, extra_data.typalign);
      slot_idx++;
    }
    // Generate DECHIST slot entry
    count_items_count = Number(BigInt.asIntN(32, hash_get_num_entries(count_tab)));
    if (count_items_count > 0) {
      let num_hist: number = stats.attstattarget;
      let sorted_count_items: Arr<DECountItem> = null;
      let j: number = 0;
      let delta: number = 0;
      let frac: bigint = 0n;
      let hist: Arr<number> = null;
      // num_hist must be at least 2 for the loop below to work
      num_hist = num_hist > 2 ? num_hist : 2;
      // Create an array of DECountItem pointers, and sort them into
      // increasing count order.
      sorted_count_items = newArray(count_items_count, null);
      hash_seq_init(scan_status, count_tab);
      j = 0;
      while ((count_item = hash_seq_search(scan_status)) !== null) {
        sorted_count_items[j++] = count_item;
      }
      qsort_interruptible(sorted_count_items, count_items_count, 8, countitem_compare_count, null);
      // Prepare to fill stanumbers with the histogram, followed by the
      // average count.  This array must be stored in anl_context.
      hist = numbers(Float32Array, num_hist + 1);
      hist[num_hist] = Math.fround(Number(element_no) / nonnull_cnt);
      // Construct the histogram of distinct-element counts (DECs).
      //
      // The object of this loop is to copy the min and max DECs to
      // hist[0] and hist[num_hist - 1], along with evenly-spaced DECs
      // in between (where "evenly-spaced" is with reference to the
      // whole input population of arrays).  If we had a complete sorted
      // array of DECs, one per analyzed row, the i'th hist value would
      // come from DECs[i * (analyzed_rows - 1) / (num_hist - 1)]
      // (compare the histogram-making loop in compute_scalar_stats()).
      // But instead of that we have the sorted_count_items[] array,
      // which holds unique DEC values with their frequencies (that is,
      // a run-length-compressed version of the full array).  So we
      // control advancing through sorted_count_items[] with the
      // variable "frac", which is defined as (x - y) * (num_hist - 1),
      // where x is the index in the notional DECs array corresponding
      // to the start of the next sorted_count_items[] element's run,
      // and y is the index in DECs from which we should take the next
      // histogram value.  We have to advance whenever x <= y, that is
      // frac <= 0.  The x component is the sum of the frequencies seen
      // so far (up through the current sorted_count_items[] element),
      // and of course y * (num_hist - 1) = i * (analyzed_rows - 1),
      // per the subscript calculation above.  (The subscript calculation
      // implies dropping any fractional part of y; in this formulation
      // that's handled by not advancing until frac reaches 1.)
      //
      // Even though frac has a bounded range, it could overflow int32
      // when working with very large statistics targets, so we do that
      // math in int64.
      delta = analyzed_rows - 1;
      j = 0; // current index in sorted_count_items
      // Initialize frac for sorted_count_items[0]; y is initially 0
      frac = BigInt.asIntN(64, BigInt(sorted_count_items[0].frequency) * BigInt(num_hist - 1));
      for (i = 0; i < num_hist; i++) {
        while (frac <= 0n) {
          // Advance, and update x component of frac
          j++;
          frac = BigInt.asIntN(64, frac + BigInt.asIntN(64, BigInt(sorted_count_items[j].frequency) * BigInt(num_hist - 1)));
        }
        hist[i] = Math.fround(sorted_count_items[j].count);
        frac = BigInt.asIntN(64, frac - BigInt(delta)); // update y for upcoming i increment
      }
      stats.stakind[slot_idx] = STATISTIC_KIND_DECHIST;
      stats.staop[slot_idx] = extra_data.eq_opr;
      stats.stacoll[slot_idx] = extra_data.coll_id;
      stats.stanumbers[slot_idx] = hist;
      stats.numnumbers[slot_idx] = num_hist + 1;
      slot_idx++;
    }
  }
  // We don't need to bother cleaning up any of our temporary palloc's. The
  // hashtable should also go away, as it used a child memory context.
}

/**
 * A function to prune the D structure from the Lossy Counting algorithm.
 * Consult compute_tsvector_stats() for wider explanation.
 */
export function prune_element_hashtable(elements_tab: HTAB, b_current: number): void {
  let item: TrackItem = null;
  const scan_status = new HASH_SEQ_STATUS();
  hash_seq_init(scan_status, elements_tab);
  while ((item = hash_seq_search(scan_status)) !== null) {
    if (item.frequency + item.delta <= b_current) {
      const value: Datum = item.key;
      if (hash_search(elements_tab, item.key$, HASH_REMOVE, null) === null) {
        throw elog(21, $c, 711, 'prune_element_hashtable')("hash table corrupted");
      }
      // We should free memory if element is not passed by value
      if (!array_extra_data.typbyval) {
        pfree(DatumGetPointer(value));
      }
    }
  }
}

/**
 * Hash function for elements.
 *
 * We use the element type's default hash opclass, and the column collation
 * if the type is collation-sensitive.
 */
export function element_hash(key: any, keysize: number): number {
  const d: Datum = key[0];
  let h: Datum = 0;
  h = FunctionCall1Coll(array_extra_data.hash, array_extra_data.coll_id, d);
  return DatumGetUInt32(h);
}

/** Matching function for elements, to be used in hashtable lookups. */
export function element_match(key1: any, key2: any, keysize: number): number {
  // The keysize parameter is superfluous here
  return element_compare(key1, key2);
}

/**
 * Comparison function for elements.
 *
 * We use the element type's default btree opclass, and the column collation
 * if the type is collation-sensitive.
 *
 * XXX consider using SortSupport infrastructure
 */
export function element_compare(key1: any, key2: any): number {
  const d1: Datum = key1[0];
  const d2: Datum = key2[0];
  let c: Datum = 0;
  c = FunctionCall2Coll(array_extra_data.cmp, array_extra_data.coll_id, d1, d2);
  return DatumGetInt32(c);
}

/** Comparator for sorting TrackItems by frequencies (descending sort) */
export function trackitem_compare_frequencies_desc(e1: any, e2: any, arg: any): number {
  const t1: Arr<TrackItem> = e1;
  const t2: Arr<TrackItem> = e2;
  return t2[0].frequency - t1[0].frequency;
}

/** Comparator for sorting TrackItems by element values */
export function trackitem_compare_element(e1: any, e2: any, arg: any): number {
  const t1: Arr<TrackItem> = e1;
  const t2: Arr<TrackItem> = e2;
  return element_compare(t1[0].key$, t2[0].key$);
}

/** Comparator for sorting DECountItems by count */
export function countitem_compare_count(e1: any, e2: any, arg: any): number {
  const t1: Arr<DECountItem> = e1;
  const t2: Arr<DECountItem> = e2;
  if (t1[0].count < t2[0].count) {
    return -1;
  } else if (t1[0].count === t2[0].count) {
    return 0;
  } else {
    return 1;
  }
}

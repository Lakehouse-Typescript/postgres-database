// ts_typanalyze.c
//   functions for gathering statistics from tsvector columns
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/tsearch/ts_typanalyze.c
import { default_statistics_target } from '../commands/analyze.ts';
import { vacuum_delay_point } from '../commands/vacuum.ts';
import { cstring_to_text_with_len } from '../utils/adt/varlena.ts';
import { CurrentMemoryContext } from '../utils/mmgr/mcxt.ts';
import { DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { TextEqualOperator } from '../../include/catalog/pg_operator_d.ts';
import { STATISTIC_KIND_MCELEM } from '../../include/catalog/pg_statistic_d.ts';
import { TEXTOID, TYPALIGN_INT } from '../../include/catalog/pg_type_d.ts';
import { hash_any } from '../../include/common/hashfn.inline.ts';
import { WordEntry } from '../../include/tsearch/ts_type.ts';
import { DatumGetTSVector, TSVectorGetDatum } from '../../include/tsearch/ts_type.inline.ts';
import { HASHCTL, HASH_COMPARE, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FUNCTION, HASH_REMOVE, HASH_SEQ_STATUS } from '../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, bare, elemAt, memcpy, newArray, numbers, sizeof } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetPointer, DatumGetUInt32, VARSIZE_ANY } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { hash_create, hash_get_num_entries, hash_search, hash_seq_init, hash_seq_search } from '../../runtime/hash.ts';
import { strncmp } from '../../runtime/libc.ts';
import { palloc, pfree } from '../../runtime/memory.ts';
import { qsort_interruptible } from '../../runtime/sort.ts';
import type { AnalyzeAttrFetchFunc, VacAttrStats } from '../../include/commands/vacuum.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { TSVectorData } from '../../include/tsearch/ts_type.ts';
import type { HTAB } from '../../runtime/hash.ts';

/** A hash key for lexemes */
export class LexemeHashKey extends Struct {
  /** lexeme (not NULL terminated!) */
  lexeme: Ptr = null;
  /** its length in bytes */
  length: number = 0;
  $copy(s: any): void { this.lexeme = s.lexeme; this.length = s.length; }
  $clear(): void { this.lexeme = null; this.length = 0; }
  static at(p: LexemeHashKey, i: number): LexemeHashKey { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["lexeme", 0, "ptr", 0], ["length", 8, "i32", 0]];
}

/** A hash table entry for the Lossy Counting algorithm */
export class TrackItem extends bare(LexemeHashKey) {
  /** This is 'f'. */
  frequency: number = 0;
  /** And this is 'delta'. */
  delta: number = 0;
  constructor() { super(); this.lexeme = null; this.length = 0; }
  $copy(s: any): void { super.$copy(s); this.frequency = s.frequency; this.delta = s.delta; }
  $clear(): void { super.$clear(); this.frequency = 0; this.delta = 0; }
  static at(p: TrackItem, i: number): TrackItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["frequency", 16, "i32", 0], ["delta", 20, "i32", 0]];
}

/** For error reports. */
const $c = 'ts_typanalyze.c';

// A hash key for lexemes

// lexeme (not NULL terminated!)

// its length in bytes

// A hash table entry for the Lossy Counting algorithm

// This is 'e' from the LC algorithm.

// This is 'f'.

// And this is 'delta'.

/** ts_typanalyze -- a custom typanalyze function for tsvector columns */
export function ts_typanalyze(fcinfo: FunctionCallInfoBaseData): Datum {
  const stats: VacAttrStats = DatumGetPointer(fcinfo.args[0].value);
  // If the attstattarget column is negative, use the default value
  if (stats.attstattarget < 0) {
    stats.attstattarget = default_statistics_target;
  }
  stats.compute_stats = compute_tsvector_stats;
  // see comment about the choice of minrows in commands/analyze.c
  stats.minrows = 300 * stats.attstattarget;
  return BoolGetDatum(true);
}

/**
 * compute_tsvector_stats() -- compute statistics for a tsvector column
 *
 * This function computes statistics that are useful for determining @@
 * operations' selectivity, along with the fraction of non-null rows and
 * average width.
 *
 * Instead of finding the most common values, as we do for most datatypes,
 * we're looking for the most common lexemes. This is more useful, because
 * there most probably won't be any two rows with the same tsvector and thus
 * the notion of a MCV is a bit bogus with this datatype. With a list of the
 * most common lexemes we can do a better job at figuring out @@ selectivity.
 *
 * For the same reasons we assume that tsvector columns are unique when
 * determining the number of distinct values.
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
 * We set s to be the estimated frequency of the K'th word in a natural
 * language's frequency table, where K is the target number of entries in
 * the MCELEM array plus an arbitrary constant, meant to reflect the fact
 * that the most common words in any language would usually be stopwords
 * so we will not actually see them in the input.  We assume that the
 * distribution of word frequencies (including the stopwords) follows Zipf's
 * law with an exponent of 1.
 *
 * Assuming Zipfian distribution, the frequency of the K'th word is equal
 * to 1/(K * H(W)) where H(n) is 1/2 + 1/3 + ... + 1/n and W is the number of
 * words in the language.  Putting W as one million, we get roughly 0.07/K.
 * Assuming top 10 words are stopwords gives s = 0.07/(K + 10).  We set
 * epsilon = s/10, which gives bucket width w = (K + 10)/0.007 and
 * maximum expected hashtable size of about 1000 * (K + 10).
 *
 * Note: in the above discussion, s, epsilon, and f/N are in terms of a
 * lexeme's frequency as a fraction of all lexemes seen in the input.
 * However, what we actually want to store in the finished pg_statistic
 * entry is each lexeme's frequency as a fraction of all rows that it occurs
 * in.  Assuming that the input tsvectors are correctly constructed, no
 * lexeme occurs more than once per tsvector, so the final count f is a
 * correct estimate of the number of input tsvectors it occurs in, and we
 * need only change the divisor from N to nonnull_cnt to get the number we
 * want.
 */
export function compute_tsvector_stats(stats: VacAttrStats, fetchfunc: AnalyzeAttrFetchFunc, samplerows: number, totalrows: number): void {
  let num_mcelem: number = 0;
  let null_cnt: number = 0;
  let total_width: number = 0;
  // This is D from the LC algorithm.
  let lexemes_tab: HTAB = null;
  // This is the current bucket number from the LC algorithm
  let b_current: number = 0;
  // This is 'w' from the LC algorithm
  let bucket_width: number = 0;
  let vector_no: number = 0;
  let lexeme_no: number = 0;
  // We want statistics_target * 10 lexemes in the MCELEM array.  This
  // multiplier is pretty arbitrary, but is meant to reflect the fact that
  // the number of individual lexeme values tracked in pg_statistic ought to
  // be more than the number of values for a simple scalar column.
  num_mcelem = stats.attstattarget * 10;
  // We set bucket width equal to (num_mcelem + 10) / 0.007 as per the
  // comment above.
  bucket_width = Math.trunc((num_mcelem + 10) * 1000 / 7);
  const hash_ctl = new HASHCTL();
  // Create the hashtable. It will be in local memory, so we don't need to
  // worry about overflowing the initial size. Also we don't need to pay any
  // attention to locking and memory management.
  hash_ctl.keysize = LexemeHashKey.$size;
  hash_ctl.entrysize = sizeof(TrackItem), hash_ctl.$entry = TrackItem;
  hash_ctl.hash = lexeme_hash;
  hash_ctl.match = lexeme_match;
  hash_ctl.hcxt = CurrentMemoryContext;
  lexemes_tab = hash_create($("Analyzed lexemes table"), BigInt(num_mcelem), hash_ctl, HASH_ELEM | HASH_FUNCTION | HASH_COMPARE | HASH_CONTEXT);
  // Initialize counters.
  b_current = 1;
  lexeme_no = 0;
  const hash_key = new LexemeHashKey();
  // Loop over the tsvectors.
  for (vector_no = 0; vector_no < samplerows; vector_no++) {
    let value: Datum = 0;
    const isnull = [false];
    let vector: TSVectorData = null;
    let curentryptr: WordEntry = null;
    let lexemesptr: Ptr = null;
    let j: number = 0;
    vacuum_delay_point(true);
    value = fetchfunc(stats, vector_no, isnull);
    // Check for null/nonnull.
    if (isnull[0]) {
      null_cnt++;
      continue;
    }
    // Add up widths for average-width calculation.  Since it's a
    // tsvector, we know it's varlena.  As in the regular
    // compute_minimal_stats function, we use the toasted width for this
    // calculation.
    total_width += VARSIZE_ANY(DatumGetPointer(value));
    // Now detoast the tsvector if needed.
    vector = DatumGetTSVector(value);
    // We loop through the lexemes in the tsvector and add them to our
    // tracking hashtable.
    lexemesptr = WordEntry.at(vector.entries, vector.size);
    curentryptr = vector.entries;
    for (j = 0; j < vector.size; j++) {
      let item: TrackItem = null;
      const found = [false];
      // Construct a hash key.  The key points into the (detoasted)
      // tsvector value at this point, but if a new entry is created, we
      // make a copy of it.  This way we can free the tsvector value
      // once we've processed all its lexemes.
      hash_key.lexeme = lexemesptr.$add(curentryptr.pos | 0);
      hash_key.length = curentryptr.len | 0;
      // Lookup current lexeme in hashtable, adding it if new
      item = hash_search(lexemes_tab, hash_key, HASH_ENTER, found);
      if (found[0]) {
        // The lexeme is already on the tracking list
        item.frequency++;
      } else {
        // Initialize new tracking list element
        item.frequency = 1;
        item.delta = b_current - 1;
        item.lexeme = palloc(hash_key.length);
        memcpy(item.lexeme, hash_key.lexeme, hash_key.length);
      }
      // lexeme_no is the number of elements processed (ie N)
      lexeme_no++;
      // We prune the D structure after processing each bucket
      if (lexeme_no % bucket_width === 0) {
        prune_lexemes_hashtable(lexemes_tab, b_current);
        b_current++;
      }
      // Advance to the next WordEntry in the tsvector
      curentryptr = WordEntry.at(curentryptr, 1);
    }
    // If the vector was toasted, free the detoasted copy.
    if (TSVectorGetDatum(vector) !== value) {
      pfree(vector);
    }
  }
  // We can only compute real stats if we found some non-null values.
  if (null_cnt < samplerows) {
    const nonnull_cnt: number = samplerows - null_cnt;
    let i: number = 0;
    let sort_table: Arr<TrackItem> = null;
    let item: TrackItem = null;
    let track_len: number = 0;
    let cutoff_freq: number = 0;
    let minfreq: number = 0;
    let maxfreq: number = 0;
    stats.stats_valid = true;
    // Do the simple null-frac and average width stats
    stats.stanullfrac = Math.fround(null_cnt / samplerows);
    stats.stawidth = Math.trunc(total_width / nonnull_cnt);
    // Assume it's a unique column (see notes above)
    stats.stadistinct = Math.fround(-1 * (1 - stats.stanullfrac));
    // Construct an array of the interesting hashtable items, that is,
    // those meeting the cutoff frequency (s - epsilon)*N.  Also identify
    // the maximum frequency among these items.
    //
    // Since epsilon = s/10 and bucket_width = 1/epsilon, the cutoff
    // frequency is 9*N / bucket_width.
    cutoff_freq = Math.trunc(9 * lexeme_no / bucket_width);
    i = Number(BigInt.asIntN(32, hash_get_num_entries(lexemes_tab))); // surely enough space
    sort_table = newArray(i, null);
    const scan_status = new HASH_SEQ_STATUS();
    hash_seq_init(scan_status, lexemes_tab);
    track_len = 0;
    maxfreq = 0;
    while ((item = hash_seq_search(scan_status)) !== null) {
      if (item.frequency > cutoff_freq) {
        sort_table[track_len++] = item;
        maxfreq = maxfreq > item.frequency ? maxfreq : item.frequency;
      }
    }
    // emit some statistics for debug purposes
    elog(12, $c, 339, 'compute_tsvector_stats')?.("tsvector_stats: target # mces = %d, bucket width = %d, # lexemes = %d, hashtable size = %d, usable entries = %d", num_mcelem, bucket_width, lexeme_no, i, track_len);
    // If we obtained more lexemes than we really want, get rid of those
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
      minfreq = sort_table[num_mcelem - 1].frequency;
    } else {
      num_mcelem = track_len;
      // set minfreq to the minimum frequency above the cutoff
      minfreq = cutoff_freq + 1;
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
      // We want to store statistics sorted on the lexeme value using
      // first length, then byte-for-byte comparison. The reason for
      // doing length comparison first is that we don't care about the
      // ordering so long as it's consistent, and comparing lengths
      // first gives us a chance to avoid a strncmp() call.
      //
      // This is different from what we do with scalar statistics --
      // they get sorted on frequencies. The rationale is that we
      // usually search through most common elements looking for a
      // specific value, so we can grab its frequency.  When values are
      // presorted we can employ binary search for that.  See
      // ts_selfuncs.c for a real usage scenario.
      qsort_interruptible(sort_table, num_mcelem, 8, trackitem_compare_lexemes, null);
      // Must copy the target values into anl_context
      old_context = MemoryContextSwitchTo(stats.anl_context);
      // We sorted statistics on the lexeme value, but we want to be
      // able to find out the minimal and maximal frequency without
      // going through all the values.  We keep those two extra
      // frequencies in two extra cells in mcelem_freqs.
      //
      // (Note: the MCELEM statistics slot definition allows for a third
      // extra number containing the frequency of nulls, but we don't
      // create that for a tsvector column, since null elements aren't
      // possible.)
      mcelem_values = newArray<Datum>(num_mcelem, 0);
      mcelem_freqs = numbers(Float32Array, num_mcelem + 2);
      // See comments above about use of nonnull_cnt as the divisor for
      // the final frequency estimates.
      for (i = 0; i < num_mcelem; i++) {
        const titem: TrackItem = sort_table[i];
        mcelem_values[i] = cstring_to_text_with_len(titem.lexeme, titem.length) ?? 0;
        mcelem_freqs[i] = Math.fround(titem.frequency / nonnull_cnt);
      }
      mcelem_freqs[i++] = Math.fround(minfreq / nonnull_cnt);
      mcelem_freqs[i] = Math.fround(maxfreq / nonnull_cnt);
      MemoryContextSwitchTo(old_context);
      stats.stakind[0] = STATISTIC_KIND_MCELEM;
      stats.staop[0] = TextEqualOperator;
      stats.stacoll[0] = DEFAULT_COLLATION_OID;
      stats.stanumbers[0] = mcelem_freqs;
      // See above comment about two extra frequency fields
      stats.numnumbers[0] = num_mcelem + 2;
      stats.stavalues[0] = mcelem_values;
      stats.numvalues[0] = num_mcelem;
      // We are storing text values
      stats.statypid[0] = TEXTOID;
      stats.statyplen[0] = -1; // typlen, -1 for varlena
      stats.statypbyval[0] = false;
      stats.statypalign.$put(0, TYPALIGN_INT);
    }
  } else {
    // We found only nulls; assume the column is entirely null
    stats.stats_valid = true;
    stats.stanullfrac = Math.fround(1);
    stats.stawidth = 0; // "unknown"
    stats.stadistinct = Math.fround(0); // "unknown"
  }
  // We don't need to bother cleaning up any of our temporary palloc's. The
  // hashtable should also go away, as it used a child memory context.
}

/**
 * A function to prune the D structure from the Lossy Counting algorithm.
 * Consult compute_tsvector_stats() for wider explanation.
 */
export function prune_lexemes_hashtable(lexemes_tab: HTAB, b_current: number): void {
  let item: TrackItem = null;
  const scan_status = new HASH_SEQ_STATUS();
  hash_seq_init(scan_status, lexemes_tab);
  while ((item = hash_seq_search(scan_status)) !== null) {
    if (item.frequency + item.delta <= b_current) {
      const lexeme: Ptr = item.lexeme;
      if (hash_search(lexemes_tab, item, HASH_REMOVE, null) === null) {
        throw elog(21, $c, 484, 'prune_lexemes_hashtable')("hash table corrupted");
      }
      pfree(lexeme);
    }
  }
}

/**
 * Hash functions for lexemes. They are strings, but not NULL terminated,
 * so we need a special hash function.
 */
export function lexeme_hash(key: any, keysize: number): number {
  const l: LexemeHashKey = key;
  return DatumGetUInt32(hash_any(l.lexeme, l.length));
}

/** Matching function for lexemes, to be used in hashtable lookups. */
export function lexeme_match(key1: any, key2: any, keysize: number): number {
  // The keysize parameter is superfluous, the keys store their lengths
  return lexeme_compare(key1, key2);
}

/** Comparison function for lexemes. */
export function lexeme_compare(key1: any, key2: any): number {
  const d1: LexemeHashKey = key1;
  const d2: LexemeHashKey = key2;
  // First, compare by length
  if (d1.length > d2.length) {
    return 1;
  } else if (d1.length < d2.length) {
    return -1;
  }
  // Lengths are equal, do a byte-by-byte comparison
  return strncmp(d1.lexeme, d2.lexeme, d1.length);
}

/** Comparator for sorting TrackItems on frequencies (descending sort) */
export function trackitem_compare_frequencies_desc(e1: any, e2: any, arg: any): number {
  const t1: Arr<TrackItem> = e1;
  const t2: Arr<TrackItem> = e2;
  return t2[0].frequency - t1[0].frequency;
}

/** Comparator for sorting TrackItems on lexemes */
export function trackitem_compare_lexemes(e1: any, e2: any, arg: any): number {
  const t1: Arr<TrackItem> = e1;
  const t2: Arr<TrackItem> = e2;
  return lexeme_compare(t1[0], t2[0]);
}

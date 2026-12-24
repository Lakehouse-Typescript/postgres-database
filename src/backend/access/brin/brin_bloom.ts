// brin_bloom.c
//   Implementation of Bloom opclass for BRIN
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// A BRIN opclass summarizing page range into a bloom filter.
//
// Bloom filters allow efficient testing whether a given page range contains
// a particular value. Therefore, if we summarize each page range into a small
// bloom filter, we can easily (and cheaply) test whether it contains values
// we get later.
//
// The index only supports equality operators, similarly to hash indexes.
// Bloom indexes are however much smaller, and support only bitmap scans.
//
// Note: Don't confuse this with bloom indexes, implemented in a contrib
// module. That extension implements an entirely new AM, building a bloom
// filter on multiple columns in a single row. This opclass works with an
// existing AM (BRIN) and builds bloom filter on a column.
//
//
// values vs. hashes
//
// The original column values are not used directly, but are first hashed
// using the regular type-specific hash function, producing a uint32 hash.
// And this hash value is then added to the summary - i.e. it's hashed
// again and added to the bloom filter.
//
// This allows the code to treat all data types (byval/byref/...) the same
// way, with only minimal space requirements, because we're working with
// hashes and not the original values. Everything is uint32.
//
// Of course, this assumes the built-in hash function is reasonably good,
// without too many collisions etc. But that does seem to be the case, at
// least based on past experience. After all, the same hash functions are
// used for hash indexes, hash partitioning and so on.
//
//
// hashing scheme
//
// Bloom filters require a number of independent hash functions. There are
// different schemes how to construct them - for example we might use
// hash_uint32_extended with random seeds, but that seems fairly expensive.
// We use a scheme requiring only two functions described in this paper:
//
// Less Hashing, Same Performance:Building a Better Bloom Filter
// Adam Kirsch, Michael Mitzenmacher, Harvard School of Engineering and
// Applied Sciences, Cambridge, Massachusetts [DOI 10.1002/rsa.20208]
//
// The two hash functions h1 and h2 are calculated using hard-coded seeds,
// and then combined using (h1 + i * h2) to generate the hash functions.
//
//
// sizing the bloom filter
//
// Size of a bloom filter depends on the number of distinct values we will
// store in it, and the desired false positive rate. The higher the number
// of distinct values and/or the lower the false positive rate, the larger
// the bloom filter. On the other hand, we want to keep the index as small
// as possible - that's one of the basic advantages of BRIN indexes.
//
// Although the number of distinct elements (in a page range) depends on
// the data, we can consider it fixed. This simplifies the trade-off to
// just false positive rate vs. size.
//
// At the page range level, false positive rate is a probability the bloom
// filter matches a random value. For the whole index (with sufficiently
// many page ranges) it represents the fraction of the index ranges (and
// thus fraction of the table to be scanned) matching the random value.
//
// Furthermore, the size of the bloom filter is subject to implementation
// limits - it has to fit onto a single index page (8kB by default). As
// the bitmap is inherently random (when "full" about half the bits is set
// to 1, randomly), compression can't help very much.
//
// To reduce the size of a filter (to fit to a page), we have to either
// accept higher false positive rate (undesirable), or reduce the number
// of distinct items to be stored in the filter. We can't alter the input
// data, of course, but we may make the BRIN page ranges smaller - instead
// of the default 128 pages (1MB) we may build index with 16-page ranges,
// or something like that. This should reduce the number of distinct values
// in the page range, making the filter smaller (with fixed false positive
// rate). Even for random data sets this should help, as the number of rows
// per heap page is limited (to ~290 with very narrow tables, likely ~20
// in practice).
//
// Of course, good sizing decisions depend on having the necessary data,
// i.e. number of distinct values in a page range (of a given size) and
// table size (to estimate cost change due to change in false positive
// rate due to having larger index vs. scanning larger indexes). We may
// not have that data - for example when building an index on empty table
// it's not really possible. And for some data we only have estimates for
// the whole table and we can only estimate per-range values (ndistinct).
//
// Another challenge is that while the bloom filter is per-column, it's
// the whole index tuple that has to fit into a page. And for multi-column
// indexes that may include pieces we have no control over (not necessarily
// bloom filters, the other columns may use other BRIN opclasses). So it's
// not entirely clear how to distribute the space between those columns.
//
// The current logic, implemented in brin_bloom_get_ndistinct, attempts to
// make some basic sizing decisions, based on the size of BRIN ranges, and
// the maximum number of rows per range.
//
//
// IDENTIFICATION
//   src/backend/access/brin/brin_bloom.c
import { add_local_real_reloption, init_local_reloptions } from '../common/reloptions.ts';
import { index_getprocid, index_getprocinfo } from '../index/indexam.ts';
import { byteasend } from '../../utils/adt/bytea.ts';
import { lookup_type_cache } from '../../utils/cache/typcache.ts';
import { errcode, errdetail_internal, errmsg, errmsg_internal } from '../../utils/error/elog.ts';
import { FunctionCall1Coll, fmgr_info_copy, get_fn_opclass_options, pg_detoast_datum } from '../../utils/fmgr/fmgr.ts';
import { hash_bytes_uint32_extended } from '../../../common/hashfn.ts';
import { appendStringInfo, appendStringInfoChar, initStringInfo } from '../../../common/stringinfo.ts';
import { BrinOptions } from '../../../include/access/brin.ts';
import { BrinOpcInfo } from '../../../include/access/brin_internal.ts';
import { BrinSpecialSpace } from '../../../include/access/brin_page.ts';
import { MaxHeapTuplesPerPage } from '../../../include/access/htup_details.ts';
import { PG_BRIN_BLOOM_SUMMARYOID } from '../../../include/catalog/pg_type_d.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pg_popcount } from '../../../include/port/pg_bitutils.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { INT_MAX } from '../../../include/system.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, addrOf, alignDown, alignPtr, allocArray, allocOf, allocator, asObj, asView, elemAt, rawOf, reserve, reserved, setArr, toInt16, toInt8, zeroArr } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetInt32, DatumGetPointer, DatumGetUInt32, SET_VARSIZE } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { ceil, floor, log, pow } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { BrinDesc } from '../../../include/access/brin_internal.ts';
import type { BrinValues } from '../../../include/access/brin_tuple.ts';
import type { local_relopts } from '../../../include/access/reloptions.ts';
import type { ScanKeyData } from '../../../include/access/skey.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';

export const BloomMaxFilterSize = 8144;
export const BLOOM_SEED_1 = 1910056111;
export const BLOOM_SEED_2 = 3125326612;
export const PROCNUM_HASH = 11;
export const BloomEqualStrategyNumber = 1;
export const PROCNUM_BASE = 11;
export const BLOOM_DEFAULT_NDISTINCT_PER_RANGE = -0.1;
export const BLOOM_DEFAULT_FALSE_POSITIVE_RATE = 0.01;
export const BLOOM_MIN_FALSE_POSITIVE_RATE = 0.0001;
export const BLOOM_MAX_FALSE_POSITIVE_RATE = 0.25;

/** Storage type for BRIN's reloptions. */
export class BloomOptions extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  /** number of distinct values per range */
  get nDistinctPerRange(): number { return this.$m.getF64(this.$o + 8); }
  set nDistinctPerRange(v: number) { this.$m.setF64(this.$o + 8, v); }
  /** false positive for bloom filter */
  get falsePositiveRate(): number { return this.$m.getF64(this.$o + 16); }
  set falsePositiveRate(v: number) { this.$m.setF64(this.$o + 16, v); }
  static of(p: any): BloomOptions { return p === null || p.constructor === BloomOptions ? p : p.$m !== undefined ? new BloomOptions(p.$m, p.$o) : asView(BloomOptions, p); }
  static at(p: Ptr, i: number): BloomOptions { return new BloomOptions(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): BloomOptions { return new BloomOptions(p.$m, p.$o + n); }
  static alloc(n: number = 24): BloomOptions { const o = reserve(n); return new BloomOptions(reserved, o); }
  static palloc(n: number = 24): BloomOptions { const o = allocator.take(allocator.current(), n); return new BloomOptions(reserved, o); }
  static $size = 24;
}

/**
 * Bloom Filter
 *
 * Represents a bloom filter, built on hashes of the indexed values. That is,
 * we compute a uint32 hash of the value, and then store this hash into the
 * bloom filter (and compute additional hashes on it).
 *
 * XXX We could implement "sparse" bloom filters, keeping only the bytes that
 * are not entirely 0. But while indexes don't support TOAST, the varlena can
 * still be compressed. So this seems unnecessary, because the compression
 * should do the same job.
 *
 * XXX We can also watch the number of bits set in the bloom filter, and then
 * stop using it (and not store the bitmap, to save space) when the false
 * positive rate gets too high. But even if the false positive rate exceeds the
 * desired value, it still can eliminate some page ranges.
 */
export class BloomFilter extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  get flags(): number { return this.$m.getU16(this.$o + 4); }
  set flags(v: number) { this.$m.setU16(this.$o + 4, v); }
  /** number of hash functions */
  get nhashes(): number { return this.$m.getU8(this.$o + 6); }
  set nhashes(v: number) { this.$m.setU8(this.$o + 6, v); }
  /** number of bits in the bitmap (size) */
  get nbits(): number { return this.$m.getU32(this.$o + 8); }
  set nbits(v: number) { this.$m.setU32(this.$o + 8, v); }
  /** number of bits set to 1 */
  get nbits_set(): number { return this.$m.getU32(this.$o + 12); }
  set nbits_set(v: number) { this.$m.setU32(this.$o + 12, v); }
  data$at(i: number): number { return this.$m.getI8(this.$o + 16 + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + 16 + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o + 16); }
  set data(v: Ptr) { setArr(this.data, v, -1); }
  static of(p: any): BloomFilter { return p === null || p.constructor === BloomFilter ? p : p.$m !== undefined ? new BloomFilter(p.$m, p.$o) : asView(BloomFilter, p); }
  static at(p: Ptr, i: number): BloomFilter { return new BloomFilter(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): BloomFilter { return new BloomFilter(p.$m, p.$o + n); }
  static alloc(n: number = 16): BloomFilter { const o = reserve(n); return new BloomFilter(reserved, o); }
  static palloc(n: number = 16): BloomFilter { const o = allocator.take(allocator.current(), n); return new BloomFilter(reserved, o); }
  static $size = 16;
}

export class BloomOpaque extends Struct {
  extra_procinfos: FmgrInfo[] = allocArray(FmgrInfo, 1);
  $copy(s: any): void { setArr(this.extra_procinfos, s.extra_procinfos, 1); }
  $clear(): void { zeroArr(this.extra_procinfos, "obj", 1, null); }
  static at(p: BloomOpaque, i: number): BloomOpaque { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["extra_procinfos", 0, "obj[]", 1, () => FmgrInfo]];
}

/** For error reports. */
const $c = 'brin_bloom.c';

// Additional SQL level support functions. We only have one, which is
// used to calculate hash of the input value.
//
// Procedure numbers must not use values reserved for BRIN itself; see
// brin_internal.h.

// maximum support procs we need

// required

// Subtract this from procnum to obtain index in BloomOpaque arrays
// (Must be equal to minimum of private procnums).

// Storage type for BRIN's reloptions.

// varlena header (do not touch directly!)

// number of distinct values per range

// false positive for bloom filter

// The current min value (16) is somewhat arbitrary, but it's based
// on the fact that the filter header is ~20B alone, which is about
// the same as the filter bitmap for 16 distinct items with 1% false
// positive rate. So by allowing lower values we'd not gain much. In
// any case, the min should not be larger than MaxHeapTuplesPerPage
// (~290), which is the theoretical maximum for single-page ranges.

// Used to determine number of distinct items, based on the number of rows
// in a page range. The 10% is somewhat similar to what estimate_num_groups
// does, so we use the same factor here.

// 10% of values

// Allowed range and default value for the false positive range. The exact
// values are somewhat arbitrary, but were chosen considering the various
// parameters (size of filter vs. page size, etc.).
//
// The lower the false-positive rate, the more accurate the filter is, but
// it also gets larger - at some point this eliminates the main advantage
// of BRIN indexes, which is the tiny size. At 0.01% the index is about
// 10% of the table (assuming 290 distinct values per 8kB page).
//
// On the other hand, as the false-positive rate increases, larger part of
// the table has to be scanned due to mismatches - at 25% we're probably
// close to sequential scan being cheaper.

// 0.01% fp rate

// 25% fp rate

// 1% fp rate

// And estimate of the largest bloom we can fit onto a page. This is not
// a perfect guarantee, for a couple of reasons. For example, the row may
// be larger because the index has multiple columns.

// Seeds used to calculate two hash functions h1 and h2, which are then used
// to generate k hashes using the (h1 + i * h2) scheme.

// Bloom Filter
//
// Represents a bloom filter, built on hashes of the indexed values. That is,
// we compute a uint32 hash of the value, and then store this hash into the
// bloom filter (and compute additional hashes on it).
//
// XXX We could implement "sparse" bloom filters, keeping only the bytes that
// are not entirely 0. But while indexes don't support TOAST, the varlena can
// still be compressed. So this seems unnecessary, because the compression
// should do the same job.
//
// XXX We can also watch the number of bits set in the bloom filter, and then
// stop using it (and not store the bitmap, to save space) when the false
// positive rate gets too high. But even if the false positive rate exceeds the
// desired value, it still can eliminate some page ranges.

// varlena header (do not touch directly!)

// space for various flags (unused for now)

// fields for the HASHED phase

// number of hash functions

// number of bits in the bitmap (size)

// number of bits set to 1

// data of the bloom filter

/**
 * bloom_filter_size
 *   Calculate Bloom filter parameters (nbits, nbytes, nhashes).
 *
 * Given expected number of distinct values and desired false positive rate,
 * calculates the optimal parameters of the Bloom filter.
 *
 * The resulting parameters are returned through nbytesp (number of bytes),
 * nbitsp (number of bits) and nhashesp (number of hash functions). If a
 * pointer is NULL, the parameter is not returned.
 */
export function bloom_filter_size(ndistinct: number, false_positive_rate: number, nbytesp: Arr<number>, nbitsp: Arr<number>, nhashesp: Arr<number>): void {
  let k: number = 0;
  let nbits: number = 0;
  let nbytes: number = 0;
  // sizing bloom filter: -(n * ln(p)) / (ln(2))^2
  nbits = Math.trunc(ceil(-(ndistinct * log(false_positive_rate)) / pow(log(2), 2)));
  // round m to whole bytes
  nbytes = Math.trunc((nbits + 7) / 8);
  nbits = nbytes * 8;
  // round(log(2.0) * m / ndistinct), but assume round() may not be
  // available on Windows
  k = log(2) * nbits / ndistinct;
  k = k - floor(k) >= 0.5 ? ceil(k) : floor(k);
  if (nbytesp) {
    nbytesp[0] = nbytes;
  }
  if (nbitsp) {
    nbitsp[0] = nbits;
  }
  if (nhashesp) {
    nhashesp[0] = Math.trunc(k);
  }
}

/**
 * bloom_init
 *     Initialize the Bloom Filter, allocate all the memory.
 *
 * The filter is initialized with optimal size for ndistinct expected values
 * and the requested false positive rate. The filter is stored as varlena.
 */
export function bloom_init(ndistinct: number, false_positive_rate: number): BloomFilter {
  let len: number = 0;
  let filter: BloomFilter = null;
  const nbits = [0]; // size of filter / number of bits
  const nbytes = [0]; // size of filter / number of bytes
  const nhashes = [0]; // number of hash functions
  // calculate bloom filter size / parameters
  bloom_filter_size(ndistinct, false_positive_rate, nbytes, nbits, nhashes);
  // Reject filters that are obviously too large to store on a page.
  //
  // Initially the bloom filter is just zeroes and so very compressible, but
  // as we add values it gets more and more random, and so less and less
  // compressible. So initially everything fits on the page, but we might
  // get surprising failures later - we want to prevent that, so we reject
  // bloom filter that are obviously too large.
  //
  // XXX It's not uncommon to oversize the bloom filter a bit, to defend
  // against unexpected data anomalies (parts of table with more distinct
  // values per range etc.). But we still need to make sure even the
  // oversized filter fits on page, if such need arises.
  //
  // XXX This check is not perfect, because the index may have multiple
  // filters that are small individually, but too large when combined.
  if (nbytes[0] > BloomMaxFilterSize) {
    throw elog(21, $c, 345, 'bloom_init')("the bloom filter is too large (%d > %zu)", nbytes[0], 8144);
  }
  // We allocate the whole filter. Most of it is going to be 0 bits, so the
  // varlena is easy to compress.
  len = 16 /* data */ + nbytes[0];
  filter = BloomFilter.palloc(len);
  filter.flags = 0;
  filter.nhashes = nhashes[0] & 0xff;
  filter.nbits = nbits[0] >>> 0;
  SET_VARSIZE(filter, len);
  return filter;
}

/**
 * bloom_add_value
 *     Add value to the bloom filter.
 */
export function bloom_add_value(filter: BloomFilter, value: number, updated: Arr<boolean>): BloomFilter {
  let i: number = 0;
  let h1: bigint = 0n;
  let h2: bigint = 0n;
  // compute the hashes, used for the bloom filter
  h1 = hash_bytes_uint32_extended(value, 1910056111n) % BigInt(filter.nbits);
  h2 = hash_bytes_uint32_extended(value, 3125326612n) % BigInt(filter.nbits);
  // compute the requested number of hashes
  for (i = 0; i < filter.nhashes; i++) {
    // h1 + h2 + f(i)
    const h: number = Number(BigInt.asUintN(32, BigInt.asUintN(64, h1 + BigInt.asUintN(64, BigInt.asUintN(64, BigInt(i)) * h2)) % BigInt(filter.nbits)));
    const byte: number = (h / 8) >>> 0;
    const bit: number = h % 8;
    // if the bit is not set, set it and remember we did that
    if ((filter.data$at(byte) & 0x1 << bit) === 0) {
      filter.data$put(byte, toInt8(filter.data$at(byte) | 0x1 << bit));
      filter.nbits_set = (filter.nbits_set + 1) >>> 0;
      if (updated) {
        updated[0] = true;
      }
    }
  }
  return filter;
}

/**
 * bloom_contains_value
 *     Check if the bloom filter contains a particular value.
 */
export function bloom_contains_value(filter: BloomFilter, value: number): boolean {
  let i: number = 0;
  let h1: bigint = 0n;
  let h2: bigint = 0n;
  // calculate the two hashes
  h1 = hash_bytes_uint32_extended(value, 1910056111n) % BigInt(filter.nbits);
  h2 = hash_bytes_uint32_extended(value, 3125326612n) % BigInt(filter.nbits);
  // compute the requested number of hashes
  for (i = 0; i < filter.nhashes; i++) {
    // h1 + h2 + f(i)
    const h: number = Number(BigInt.asUintN(32, BigInt.asUintN(64, h1 + BigInt.asUintN(64, BigInt.asUintN(64, BigInt(i)) * h2)) % BigInt(filter.nbits)));
    const byte: number = (h / 8) >>> 0;
    const bit: number = h % 8;
    // if the bit is not set, the value is not there
    if ((filter.data$at(byte) & 0x1 << bit) === 0) {
      return false;
    }
  }
  // all hashes found in bloom filter
  return true;
}

/**
 * XXX At this point we only need a single proc (to compute the hash), but
 * let's keep the array just like inclusion and minmax opclasses, for
 * consistency. We may need additional procs in the future.
 */
export function brin_bloom_opcinfo(fcinfo: FunctionCallInfoBaseData): Datum {
  let result: BrinOpcInfo = null;
  // opaque->strategy_procinfos is initialized lazily; here it is set to
  // all-uninitialized by palloc0 which sets fn_oid to InvalidOid.
  //
  // bloom indexes only store the filter as a single BYTEA column
  result = allocOf(BrinOpcInfo, 72);
  result.oi_nstored = 1;
  result.oi_regular_nulls = true;
  result.oi_opaque = asObj(BloomOpaque, alignPtr(rawOf(result).$add(24), 8));
  result.oi_typcache[0] = lookup_type_cache(PG_BRIN_BLOOM_SUMMARYOID, 0);
  return result ?? 0;
}

/**
 * brin_bloom_get_ndistinct
 *   Determine the ndistinct value used to size bloom filter.
 *
 * Adjust the ndistinct value based on the pagesPerRange value. First,
 * if it's negative, it's assumed to be relative to maximum number of
 * tuples in the range (assuming each page gets MaxHeapTuplesPerPage
 * tuples, which is likely a significant over-estimate). We also clamp
 * the value, not to over-size the bloom filter unnecessarily.
 *
 * XXX We can only do this when the pagesPerRange value was supplied.
 * If it wasn't, it has to be a read-only access to the index, in which
 * case we don't really care. But perhaps we should fall-back to the
 * default pagesPerRange value?
 *
 * XXX We might also fetch info about ndistinct estimate for the column,
 * and compute the expected number of distinct values in a range. But
 * that may be tricky due to data being sorted in various ways, so it
 * seems better to rely on the upper estimate.
 *
 * XXX We might also calculate a better estimate of rows per BRIN range,
 * instead of using MaxHeapTuplesPerPage (which probably produces values
 * much higher than reality).
 */
export function brin_bloom_get_ndistinct(bdesc: BrinDesc, opts: BloomOptions): number {
  let ndistinct: number = 0;
  let maxtuples: number = 0;
  let pagesPerRange: BlockNumber = 0;
  pagesPerRange = bdesc.bd_index.rd_options ? BrinOptions.of(bdesc.bd_index.rd_options).pagesPerRange : 128;
  ndistinct = opts !== null && opts.nDistinctPerRange !== 0 ? opts.nDistinctPerRange : -0.1;
  maxtuples = Math.imul(MaxHeapTuplesPerPage, pagesPerRange) >>> 0;
  // Similarly to n_distinct, negative values are relative - in this case to
  // maximum number of tuples in the page range (maxtuples).
  if (ndistinct < 0) {
    ndistinct = -ndistinct * maxtuples;
  }
  // Positive values are to be used directly, but we still apply a couple of
  // safeties to avoid using unreasonably small bloom filters.
  ndistinct = ndistinct > 16 ? ndistinct : 16;
  // And don't use more than the maximum possible number of tuples, in the
  // range, which would be entirely wasteful.
  ndistinct = ndistinct < maxtuples ? ndistinct : maxtuples;
  return Math.trunc(ndistinct);
}

/**
 * Examine the given index tuple (which contains partial status of a certain
 * page range) by comparing it to the given value that comes from another heap
 * tuple.  If the new value is outside the bloom filter specified by the
 * existing tuple values, update the index tuple and return true.  Otherwise,
 * return false and do not modify in this case.
 */
export function brin_bloom_add_value(fcinfo: FunctionCallInfoBaseData): Datum {
  const bdesc: BrinDesc = DatumGetPointer(fcinfo.args[0].value);
  const column: BrinValues = DatumGetPointer(fcinfo.args[1].value);
  const newval: Datum = fcinfo.args[2].value;
  const isnull: boolean = DatumGetBool(fcinfo.args[3].value);
  const opts: BloomOptions = BloomOptions.of(get_fn_opclass_options(fcinfo.flinfo));
  const colloid: Oid = fcinfo.fncollation;
  let hashFn: FmgrInfo = null;
  let hashValue: number = 0;
  const updated = [false];
  let attno: AttrNumber = 0;
  let filter: BloomFilter = null;
  attno = column.bv_attno;
  // If this is the first non-null value, we need to initialize the bloom
  // filter. Otherwise just extract the existing bloom filter from
  // BrinValues.
  if (column.bv_allnulls) {
    filter = bloom_init(brin_bloom_get_ndistinct(bdesc, opts), opts !== null && opts.falsePositiveRate !== 0 ? opts.falsePositiveRate : 0.01);
    column.bv_values[0] = filter ?? 0;
    column.bv_allnulls = false;
    updated[0] = true;
  } else {
    filter = BloomFilter.of(pg_detoast_datum(DatumGetPointer(column.bv_values[0])));
  }
  // Compute the hash of the new value, using the supplied hash function,
  // and then add the hash value to the bloom filter.
  hashFn = bloom_get_procinfo(bdesc, attno & 0xffff, PROCNUM_HASH);
  hashValue = DatumGetUInt32(FunctionCall1Coll(hashFn, colloid, newval));
  filter = bloom_add_value(filter, hashValue, updated);
  column.bv_values[0] = filter ?? 0;
  return BoolGetDatum(updated[0]);
}

/**
 * Given an index tuple corresponding to a certain page range and a scan key,
 * return whether the scan key is consistent with the index tuple's bloom
 * filter.  Return true if so, false otherwise.
 */
export function brin_bloom_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const bdesc: BrinDesc = DatumGetPointer(fcinfo.args[0].value);
  const column: BrinValues = DatumGetPointer(fcinfo.args[1].value);
  const keys: Arr<ScanKeyData> = DatumGetPointer(fcinfo.args[2].value);
  const nkeys: number = DatumGetInt32(fcinfo.args[3].value);
  const colloid: Oid = fcinfo.fncollation;
  let attno: AttrNumber = 0;
  let value: Datum = 0;
  let matches: boolean = false;
  let finfo: FmgrInfo = null;
  let hashValue: number = 0;
  let filter: BloomFilter = null;
  let keyno: number = 0;
  filter = BloomFilter.of(pg_detoast_datum(DatumGetPointer(column.bv_values[0])));
  // Assume all scan keys match. We'll be searching for a scan key
  // eliminating the page range (we can stop on the first such key).
  matches = true;
  for (keyno = 0; keyno < nkeys; keyno++) {
    const key: ScanKeyData = keys[keyno];
    // NULL keys are handled and filtered-out in bringetbitmap
    attno = key.sk_attno;
    value = key.sk_argument;
    switch (key.sk_strategy) {
      case BloomEqualStrategyNumber:
        // We want to return the current page range if the bloom
        // filter seems to contain the value.
        finfo = bloom_get_procinfo(bdesc, attno & 0xffff, PROCNUM_HASH);
        hashValue = DatumGetUInt32(FunctionCall1Coll(finfo, colloid, value));
        matches = (+matches & +bloom_contains_value(filter, hashValue)) !== 0;
        break;
      default:
        // shouldn't happen
        throw elog(21, $c, 646, 'brin_bloom_consistent')("invalid strategy number %d", key.sk_strategy);
        matches = false;
        break;
    }
    if (!matches) {
      break;
    }
  }
  return BoolGetDatum(matches);
}

/**
 * Given two BrinValues, update the first of them as a union of the summary
 * values contained in both.  The second one is untouched.
 *
 * XXX We assume the bloom filters have the same parameters for now. In the
 * future we should have 'can union' function, to decide if we can combine
 * two particular bloom filters.
 */
export function brin_bloom_union(fcinfo: FunctionCallInfoBaseData): Datum {
  let i: number = 0;
  let nbytes: number = 0;
  const col_a: BrinValues = DatumGetPointer(fcinfo.args[1].value);
  const col_b: BrinValues = DatumGetPointer(fcinfo.args[2].value);
  let filter_a: BloomFilter = null;
  let filter_b: BloomFilter = null;
  filter_a = BloomFilter.of(pg_detoast_datum(DatumGetPointer(col_a.bv_values[0])));
  filter_b = BloomFilter.of(pg_detoast_datum(DatumGetPointer(col_b.bv_values[0])));
  // make sure the filters use the same parameters
  nbytes = (filter_a.nbits / 8) >>> 0 | 0;
  // simply OR the bitmaps
  for (i = 0; i < nbytes; i++) {
    filter_a.data$put(i, toInt8(filter_a.data$at(i) | filter_b.data$at(i)));
  }
  // update the number of bits set in the filter
  filter_a.nbits_set = Number(BigInt.asUintN(32, pg_popcount(filter_a.data, nbytes)));
  // if we decompressed filter_a, update the summary
  if ((filter_a ?? 0) !== col_a.bv_values[0]) {
    pfree(DatumGetPointer(col_a.bv_values[0]));
    col_a.bv_values[0] = filter_a ?? 0;
  }
  // also free filter_b, if it was decompressed
  if ((filter_b ?? 0) !== col_b.bv_values[0]) {
    pfree(filter_b);
  }
  return 0;
}

/**
 * Cache and return inclusion opclass support procedure
 *
 * Return the procedure corresponding to the given function support number
 * or null if it does not exist.
 */
export function bloom_get_procinfo(bdesc: BrinDesc, attno: number, procnum: number): FmgrInfo {
  let opaque: BloomOpaque = null;
  const basenum: number = procnum - PROCNUM_BASE & 0xffff;
  // We cache these in the opaque struct, to avoid repetitive syscache
  // lookups.
  opaque = bdesc.bd_info[attno - 1].oi_opaque;
  if (opaque.extra_procinfos[basenum].fn_oid === InvalidOid) {
    if (index_getprocid(bdesc.bd_index, toInt16(attno), procnum) !== 0) {
      fmgr_info_copy(opaque.extra_procinfos[basenum], index_getprocinfo(bdesc.bd_index, toInt16(attno), procnum), bdesc.bd_context);
    } else {
      throw ereport(21, $c, 737, 'bloom_get_procinfo')(errcode(117833860), errmsg_internal("invalid opclass definition"), errdetail_internal("The operator class is missing support function %d for column %d.", procnum, attno));
    }
  }
  return opaque.extra_procinfos[basenum];
}

export function brin_bloom_options(fcinfo: FunctionCallInfoBaseData): Datum {
  const relopts: local_relopts = DatumGetPointer(fcinfo.args[0].value);
  init_local_reloptions(relopts, BloomOptions.$size);
  add_local_real_reloption(relopts, $("n_distinct_per_range"), $("number of distinct items expected in a BRIN page range"), BLOOM_DEFAULT_NDISTINCT_PER_RANGE, -1, INT_MAX, 8 /* nDistinctPerRange */);
  add_local_real_reloption(relopts, $("false_positive_rate"), $("desired false-positive rate for the bloom filters"), BLOOM_DEFAULT_FALSE_POSITIVE_RATE, BLOOM_MIN_FALSE_POSITIVE_RATE, BLOOM_MAX_FALSE_POSITIVE_RATE, 16 /* falsePositiveRate */);
  return 0;
}

/**
 * brin_bloom_summary_in
 *   - input routine for type brin_bloom_summary.
 *
 * brin_bloom_summary is only used internally to represent summaries
 * in BRIN bloom indexes, so it has no operations of its own, and we
 * disallow input too.
 */
export function brin_bloom_summary_in(fcinfo: FunctionCallInfoBaseData): Datum {
  // brin_bloom_summary stores the data in binary form and parsing text
  // input is not needed, so disallow this.
  throw ereport(21, $c, 784, 'brin_bloom_summary_in')(errcode(1088), errmsg("cannot accept a value of type %s", "pg_brin_bloom_summary"));
  return 0; // keep compiler quiet
}

/**
 * brin_bloom_summary_out
 *   - output routine for type brin_bloom_summary.
 *
 * BRIN bloom summaries are serialized into a bytea value, but we want
 * to output something nicer humans can understand.
 */
export function brin_bloom_summary_out(fcinfo: FunctionCallInfoBaseData): Datum {
  let filter: BloomFilter = null;
  // detoast the data to get value with a full 4B header
  filter = BloomFilter.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const str = new StringInfoData();
  initStringInfo(str);
  appendStringInfoChar(str, 123 /* '{' */);
  appendStringInfo(str, "mode: hashed  nhashes: %u  nbits: %u  nbits_set: %u", filter.nhashes, filter.nbits, filter.nbits_set);
  appendStringInfoChar(str, 125 /* '}' */);
  return CStringGetDatum(str.data);
}

/**
 * brin_bloom_summary_recv
 *   - binary input routine for type brin_bloom_summary.
 */
export function brin_bloom_summary_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 826, 'brin_bloom_summary_recv')(errcode(1088), errmsg("cannot accept a value of type %s", "pg_brin_bloom_summary"));
  return 0; // keep compiler quiet
}

/**
 * brin_bloom_summary_send
 *   - binary output routine for type brin_bloom_summary.
 *
 * BRIN bloom summaries are serialized in a bytea value (although the
 * type is named differently), so let's just send that.
 */
export function brin_bloom_summary_send(fcinfo: FunctionCallInfoBaseData): Datum {
  return byteasend(fcinfo);
}

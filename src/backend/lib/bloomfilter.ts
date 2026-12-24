// bloomfilter.c
//   Space-efficient set membership testing
//
// A Bloom filter is a probabilistic data structure that is used to test an
// element's membership of a set.  False positives are possible, but false
// negatives are not; a test of membership of the set returns either "possibly
// in set" or "definitely not in set".  This is typically very space efficient,
// which can be a decisive advantage.
//
// Elements can be added to the set, but not removed.  The more elements that
// are added, the larger the probability of false positives.  Caller must hint
// an estimated total size of the set when the Bloom filter is initialized.
// This is used to balance the use of memory against the final false positive
// rate.
//
// The implementation is well suited to data synchronization problems between
// unordered sets, especially where predictable performance is important and
// some false positives are acceptable.  It's also well suited to cache
// filtering problems where a relatively small and/or low cardinality set is
// fingerprinted, especially when many subsequent membership tests end up
// indicating that values of interest are not present.  That should save the
// caller many authoritative lookups, such as expensive probes of a much larger
// on-disk structure.
//
// Copyright (c) 2018-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/lib/bloomfilter.c
import { hash_any_extended } from '../../include/common/hashfn.inline.ts';
import { BITS_PER_BYTE } from '../../include/pg_config_manual.ts';
import { pg_popcount } from '../../include/port/pg_bitutils.inline.ts';
import { Arr, Layout, Ptr, Struct, allocOf, elemAt, shl64 } from '../../runtime/c.ts';
import { DatumGetUInt64 } from '../../runtime/datum.ts';
import { log, rint } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';

export class bloom_filter extends Struct {
  k_hash_funcs: number = 0;
  seed: bigint = 0n;
  m: bigint = 0n;
  bitset: Ptr = null;
  $copy(s: any): void { this.k_hash_funcs = s.k_hash_funcs; this.seed = s.seed; this.m = s.m; }
  $clear(): void { this.k_hash_funcs = 0; this.seed = 0n; this.m = 0n; }
  static at(p: bloom_filter, i: number): bloom_filter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["k_hash_funcs", 0, "i32", 0], ["seed", 8, "u64", 0], ["m", 16, "u64", 0], ["bitset", 24, "mem[]", -1]];
}

// K hash functions are used, seeded by caller's seed

// m is bitset size, in bits.  Must be a power of two <= 2^32.

/**
 * Create Bloom filter in caller's memory context.  We aim for a false positive
 * rate of between 1% and 2% when bitset size is not constrained by memory
 * availability.
 *
 * total_elems is an estimate of the final size of the set.  It should be
 * approximately correct, but the implementation can cope well with it being
 * off by perhaps a factor of five or more.  See "Bloom Filters in
 * Probabilistic Verification" (Dillinger & Manolios, 2004) for details of why
 * this is the case.
 *
 * bloom_work_mem is sized in KB, in line with the general work_mem convention.
 * This determines the size of the underlying bitset (trivial bookkeeping space
 * isn't counted).  The bitset is always sized as a power of two number of
 * bits, and the largest possible bitset is 512MB (2^32 bits).  The
 * implementation allocates only enough memory to target its standard false
 * positive rate, using a simple formula with caller's total_elems estimate as
 * an input.  The bitset might be as small as 1MB, even when bloom_work_mem is
 * much higher.
 *
 * The Bloom filter is seeded using a value provided by the caller.  Using a
 * distinct seed value on every call makes it unlikely that the same false
 * positives will reoccur when the same set is fingerprinted a second time.
 * Callers that don't care about this pass a constant as their seed, typically
 * 0.  Callers can also use a pseudo-random seed, eg from pg_prng_uint64().
 */
export function bloom_create(total_elems: bigint, bloom_work_mem: number, seed: bigint): bloom_filter {
  let filter: bloom_filter = null;
  let bloom_power: number = 0;
  let bitset_bytes: bigint = 0n;
  let bitset_bits: bigint = 0n;
  // Aim for two bytes per element; this is sufficient to get a false
  // positive rate below 1%, independent of the size of the bitset or total
  // number of elements.  Also, if rounding down the size of the bitset to
  // the next lowest power of two turns out to be a significant drop, the
  // false positive rate still won't exceed 2% in almost all cases.
  bitset_bytes = BigInt(bloom_work_mem * 1024) < BigInt.asIntN(64, total_elems * 2n) ? BigInt(bloom_work_mem * 1024) : BigInt.asIntN(64, total_elems * 2n);
  bitset_bytes = 1048576n > bitset_bytes ? 1048576n : bitset_bytes;
  // Size in bits should be the highest power of two <= target.  bitset_bits
  // is uint64 because PG_UINT32_MAX is 2^32 - 1, not 2^32
  bloom_power = my_bloom_power(BigInt.asUintN(64, bitset_bytes * 8n));
  bitset_bits = BigInt(shl64(1, bloom_power));
  bitset_bytes = bitset_bits / 8n;
  // Allocate bloom filter with unset bitset
  filter = allocOf(bloom_filter, Number(BigInt.asUintN(64, 24n + BigInt.asUintN(64, 1n * bitset_bytes))));
  filter.k_hash_funcs = optimal_k(bitset_bits, total_elems);
  filter.seed = seed;
  filter.m = bitset_bits;
  return filter;
}

/** Free Bloom filter */
export function bloom_free(filter: bloom_filter): void {
  pfree(filter);
}

/** Add element to Bloom filter */
export function bloom_add_element(filter: bloom_filter, elem: Ptr, len: number): void {
  let i: number = 0;
  const hashes = new Uint32Array(10);
  k_hashes(filter, hashes, elem, len);
  // Map a bit-wise address to a byte-wise address + bit offset
  for (i = 0; i < filter.k_hash_funcs; i++) {
    filter.bitset.$put(hashes[i] >>> 3, (filter.bitset.$u8(hashes[i] >>> 3) | 1 << (hashes[i] & 7)) & 0xff);
  }
}

/**
 * Test if Bloom filter definitely lacks element.
 *
 * Returns true if the element is definitely not in the set of elements
 * observed by bloom_add_element().  Otherwise, returns false, indicating that
 * element is probably present in set.
 */
export function bloom_lacks_element(filter: bloom_filter, elem: Ptr, len: number): boolean {
  let i: number = 0;
  const hashes = new Uint32Array(10);
  k_hashes(filter, hashes, elem, len);
  // Map a bit-wise address to a byte-wise address + bit offset
  for (i = 0; i < filter.k_hash_funcs; i++) {
    if ((filter.bitset.$u8(hashes[i] >>> 3) & 1 << (hashes[i] & 7)) === 0) {
      return true;
    }
  }
  return false;
}

/**
 * What proportion of bits are currently set?
 *
 * Returns proportion, expressed as a multiplier of filter size.  That should
 * generally be close to 0.5, even when we have more than enough memory to
 * ensure a false positive rate within target 1% to 2% band, since more hash
 * functions are used as more memory is available per element.
 *
 * This is the only instrumentation that is low overhead enough to appear in
 * debug traces.  When debugging Bloom filter code, it's likely to be far more
 * interesting to directly test the false positive rate.
 */
export function bloom_prop_bits_set(filter: bloom_filter): number {
  const bitset_bytes: number = Number(BigInt.asIntN(32, filter.m / 8n));
  const bits_set: bigint = pg_popcount(filter.bitset, bitset_bytes);
  return Number(bits_set) / Number(filter.m);
}

/**
 * Which element in the sequence of powers of two is less than or equal to
 * target_bitset_bits?
 *
 * Value returned here must be generally safe as the basis for actual bitset
 * size.
 *
 * Bitset is never allowed to exceed 2 ^ 32 bits (512MB).  This is sufficient
 * for the needs of all current callers, and allows us to use 32-bit hash
 * functions.  It also makes it easy to stay under the MaxAllocSize restriction
 * (caller needs to leave room for non-bitset fields that appear before
 * flexible array member, so a 1GB bitset would use an allocation that just
 * exceeds MaxAllocSize).
 */
export function my_bloom_power(target_bitset_bits: bigint): number {
  let bloom_power: number = -1;
  while (target_bitset_bits > 0n && bloom_power < 32) {
    bloom_power++;
    target_bitset_bits = target_bitset_bits >> 1n;
  }
  return bloom_power;
}

/**
 * Determine optimal number of hash functions based on size of filter in bits,
 * and projected total number of elements.  The optimal number is the number
 * that minimizes the false positive rate.
 */
export function optimal_k(bitset_bits: bigint, total_elems: bigint): number {
  const k: number = Math.trunc(rint(log(2) * Number(bitset_bits) / Number(total_elems)));
  return 1 > (k < 10 ? k : 10) ? 1 : k < 10 ? k : 10;
}

/**
 * Generate k hash values for element.
 *
 * Caller passes array, which is filled-in with k values determined by hashing
 * caller's element.
 *
 * Only 2 real independent hash functions are actually used to support an
 * interface of up to MAX_HASH_FUNCS hash functions; enhanced double hashing is
 * used to make this work.  The main reason we prefer enhanced double hashing
 * to classic double hashing is that the latter has an issue with collisions
 * when using power of two sized bitsets.  See Dillinger & Manolios for full
 * details.
 */
export function k_hashes(filter: bloom_filter, hashes: Arr<number>, elem: Ptr, len: number): void {
  let hash: bigint = 0n;
  let x: number = 0;
  let y: number = 0;
  let m: bigint = 0n;
  let i: number = 0;
  // Use 64-bit hashing to get two independent 32-bit hashes
  hash = DatumGetUInt64(hash_any_extended(elem, len | 0, filter.seed));
  x = Number(BigInt.asUintN(32, hash));
  y = Number(BigInt.asUintN(32, hash >> 32n));
  m = filter.m;
  x = mod_m(x, m);
  y = mod_m(y, m);
  // Accumulate hashes
  hashes[0] = x;
  for (i = 1; i < filter.k_hash_funcs; i++) {
    x = mod_m((x + y) >>> 0, m);
    y = mod_m((y + (i >>> 0)) >>> 0, m);
    hashes[i] = x;
  }
}

/**
 * Calculate "val MOD m" inexpensively.
 *
 * Assumes that m (which is bitset size) is a power of two.
 *
 * Using a power of two number of bits for bitset size allows us to use bitwise
 * AND operations to calculate the modulo of a hash value.  It's also a simple
 * way of avoiding the modulo bias effect.
 */
export function mod_m(val: number, m: bigint): number {
  return Number(BigInt.asUintN(32, BigInt(val) & BigInt.asUintN(64, m - 1n)));
}

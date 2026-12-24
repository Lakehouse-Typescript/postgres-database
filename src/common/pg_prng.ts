// Pseudo-Random Number Generator
//
// We use Blackman and Vigna's xoroshiro128** 1.0 algorithm
// to have a small, fast PRNG suitable for generating reasonably
// good-quality 64-bit data.  This should not be considered
// cryptographically strong, however.
//
// About these generators: https://prng.di.unimi.it/
// See also https://en.wikipedia.org/wiki/List_of_random_number_generators
//
// Copyright (c) 2021-2026, PostgreSQL Global Development Group
//
// src/common/pg_prng.c
import { PG_INT64_MAX } from '../include/c.ts';
import { pg_prng_state } from '../include/common/pg_prng.ts';
import { pg_leftmost_one_pos64 } from '../include/port/pg_bitutils.inline.ts';
import { M_PI } from '../include/system.ts';
import { Arr } from '../runtime/c.ts';
import { ldexp, log, sin, sqrt } from '../runtime/libc.ts';

// X/Open (XSI) requires <math.h> to provide M_PI, but core POSIX does not
// process-wide state vector
export const pg_global_prng_state: pg_prng_state = new pg_prng_state();

/** 64-bit rotate left */
export function rotl(x: bigint, bits: number): bigint {
  return BigInt.asUintN(64, x << BigInt(bits & 63)) | x >> BigInt(64 - bits & 63);
}

/**
 * The basic xoroshiro128** algorithm.
 * Generates and returns a 64-bit uniformly distributed number,
 * updating the state vector for next time.
 *
 * Note: the state vector must not be all-zeroes, as that is a fixed point.
 */
export function xoroshiro128ss(state_: pg_prng_state): bigint {
  const s0: bigint = state_.s0;
  const sx: bigint = state_.s1 ^ s0;
  const val: bigint = BigInt.asUintN(64, rotl(BigInt.asUintN(64, s0 * 5n), 7) * 9n);
  // update state
  state_.s0 = rotl(s0, 24) ^ sx ^ BigInt.asUintN(64, sx << 16n);
  state_.s1 = rotl(sx, 37);
  return val;
}

/**
 * We use this generator just to fill the xoroshiro128** state vector
 * from a 64-bit seed.
 */
export function splitmix64(state_: Arr<bigint>): bigint {
  // state update
  let val: bigint = state_[0] = BigInt.asUintN(64, state_[0] + 0x9e3779b97f4a7c15n);
  // value extraction
  val = BigInt.asUintN(64, (val ^ val >> 30n) * 0xbf58476d1ce4e5b9n);
  val = BigInt.asUintN(64, (val ^ val >> 27n) * 0x94d049bb133111ebn);
  return val ^ val >> 31n;
}

/**
 * Initialize the PRNG state from a 64-bit integer,
 * taking care that we don't produce all-zeroes.
 */
export function pg_prng_seed(state_: pg_prng_state, seed_in: bigint): void {
  const seed = [seed_in];
  state_.s0 = splitmix64(seed);
  state_.s1 = splitmix64(seed);
  // Let's just make sure we didn't get all-zeroes
  pg_prng_seed_check(state_);
}

/**
 * Initialize the PRNG state from a double in the range [-1.0, 1.0],
 * taking care that we don't produce all-zeroes.
 */
export function pg_prng_fseed(state_: pg_prng_state, fseed: number): void {
  // Assume there's about 52 mantissa bits; the sign contributes too.
  const seed: bigint = BigInt(Math.trunc(4503599627370495 * fseed));
  pg_prng_seed(state_, BigInt.asUintN(64, seed));
}

/** Validate a PRNG seed value. */
export function pg_prng_seed_check(state_: pg_prng_state): boolean {
  // If the seeding mechanism chanced to produce all-zeroes, insert
  // something nonzero.  Anything would do; use Knuth's LCG parameters.
  if (state_.s0 === 0n && state_.s1 === 0n) {
    state_.s0 = 0x5851f42d4c957f2dn;
    state_.s1 = 0x14057b7ef767814fn;
  }
  // As a convenience for the pg_prng_strong_seed macro, return true
  return true;
}

/** Select a random uint64 uniformly from the range [0, PG_UINT64_MAX]. */
export function pg_prng_uint64(state_: pg_prng_state): bigint {
  return xoroshiro128ss(state_);
}

/**
 * Select a random uint64 uniformly from the range [rmin, rmax].
 * If the range is empty, rmin is always produced.
 */
export function pg_prng_uint64_range(state_: pg_prng_state, rmin: bigint, rmax: bigint): bigint {
  let val: bigint = 0n;
  if (rmax > rmin) {
    // Use bitmask rejection method to generate an offset in 0..range.
    // Each generated val is less than twice "range", so on average we
    // should not have to iterate more than twice.
    const range: bigint = BigInt.asUintN(64, rmax - rmin);
    const rshift: number = 63 - pg_leftmost_one_pos64(range) >>> 0;
    do {
      val = xoroshiro128ss(state_) >> BigInt(rshift & 63);
    } while (val > range);
  } else {
    val = 0n;
  }
  return BigInt.asUintN(64, rmin + val);
}

/** Select a random int64 uniformly from the range [PG_INT64_MIN, PG_INT64_MAX]. */
export function pg_prng_int64(state_: pg_prng_state): bigint {
  return BigInt.asIntN(64, xoroshiro128ss(state_));
}

/** Select a random int64 uniformly from the range [0, PG_INT64_MAX]. */
export function pg_prng_int64p(state_: pg_prng_state): bigint {
  return BigInt.asIntN(64, xoroshiro128ss(state_) & 0x7fffffffffffffffn);
}

/**
 * Select a random int64 uniformly from the range [rmin, rmax].
 * If the range is empty, rmin is always produced.
 */
export function pg_prng_int64_range(state_: pg_prng_state, rmin: bigint, rmax: bigint): bigint {
  let val: bigint = 0n;
  if (rmax > rmin) {
    let uval: bigint = 0n;
    // Use pg_prng_uint64_range().  Can't simply pass it rmin and rmax,
    // since (uint64) rmin will be larger than (uint64) rmax if rmin < 0.
    uval = BigInt.asUintN(64, BigInt.asUintN(64, rmin) + pg_prng_uint64_range(state_, 0n, BigInt.asUintN(64, BigInt.asUintN(64, rmax) - BigInt.asUintN(64, rmin))));
    // Safely convert back to int64, avoiding implementation-defined
    // behavior for values larger than PG_INT64_MAX.  Modern compilers
    // will reduce this to a simple assignment.
    if (uval > PG_INT64_MAX) {
      val = BigInt.asIntN(64, BigInt.asIntN(64, BigInt.asUintN(64, uval - 9223372036854775808n)) + -9223372036854775808n);
    } else {
      val = BigInt.asIntN(64, uval);
    }
  } else {
    val = rmin;
  }
  return val;
}

/** Select a random uint32 uniformly from the range [0, PG_UINT32_MAX]. */
export function pg_prng_uint32(state_: pg_prng_state): number {
  // Although xoroshiro128** is not known to have any weaknesses in
  // randomness of low-order bits, we prefer to use the upper bits of its
  // result here and below.
  const v: bigint = xoroshiro128ss(state_);
  return Number(BigInt.asUintN(32, v >> 32n));
}

/** Select a random int32 uniformly from the range [PG_INT32_MIN, PG_INT32_MAX]. */
export function pg_prng_int32(state_: pg_prng_state): number {
  const v: bigint = xoroshiro128ss(state_);
  return Number(BigInt.asIntN(32, v >> 32n));
}

/** Select a random int32 uniformly from the range [0, PG_INT32_MAX]. */
export function pg_prng_int32p(state_: pg_prng_state): number {
  const v: bigint = xoroshiro128ss(state_);
  return Number(BigInt.asIntN(32, v >> 33n));
}

/**
 * Select a random double uniformly from the range [0.0, 1.0).
 *
 * Note: if you want a result in the range (0.0, 1.0], the standard way
 * to get that is "1.0 - pg_prng_double(state)".
 */
export function pg_prng_double(state_: pg_prng_state): number {
  const v: bigint = xoroshiro128ss(state_);
  // As above, assume there's 52 mantissa bits in a double.  This result
  // could round to 1.0 if double's precision is less than that; but we
  // assume IEEE float arithmetic elsewhere in Postgres, so this seems OK.
  return ldexp(Number(v >> 12n), -52);
}

/**
 * Select a random double from the normal distribution with
 * mean = 0.0 and stddev = 1.0.
 *
 * To get a result from a different normal distribution use
 *   STDDEV * pg_prng_double_normal() + MEAN
 *
 * Uses https://en.wikipedia.org/wiki/Box%E2%80%93Muller_transform
 */
export function pg_prng_double_normal(state_: pg_prng_state): number {
  let u1: number = 0;
  let u2: number = 0;
  let z0: number = 0;
  // pg_prng_double generates [0, 1), but for the basic version of the
  // Box-Muller transform the two uniformly distributed random numbers are
  // expected to be in (0, 1]; in particular we'd better not compute log(0).
  u1 = 1 - pg_prng_double(state_);
  u2 = 1 - pg_prng_double(state_);
  // Apply Box-Muller transform to get one normal-valued output
  z0 = sqrt(-2 * log(u1)) * sin(2 * M_PI * u2);
  return z0;
}

/** Select a random boolean value. */
export function pg_prng_bool(state_: pg_prng_state): boolean {
  const v: bigint = xoroshiro128ss(state_);
  return v >> 63n !== 0n;
}

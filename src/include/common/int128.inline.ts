import { Arr } from '../../runtime/c.ts';
import type { INT128 } from './int128.ts';

/**
 * Construct an INT128 from (signed) high and (unsigned) low 64-bit integer
 * parts.
 */
export function make_int128(hi: bigint, lo: bigint): INT128 {
  return BigInt.asIntN(128, BigInt.asIntN(128, hi << 64n) + lo);
}

/** Add a signed int64 value into an INT128 variable. */
export function int128_add_int64(i128: Arr<INT128>, v: bigint): void {
  i128[0] = BigInt.asIntN(128, i128[0] + v);
}

/** Add an INT128 value into an INT128 variable. */
export function int128_add_int128(i128: Arr<INT128>, v: INT128): void {
  i128[0] = BigInt.asIntN(128, i128[0] + v);
}

/** Subtract a signed int64 value from an INT128 variable. */
export function int128_sub_int64(i128: Arr<INT128>, v: bigint): void {
  i128[0] = BigInt.asIntN(128, i128[0] - v);
}

/** Add the 128-bit product of two int64 values into an INT128 variable. */
export function int128_add_int64_mul_int64(i128: Arr<INT128>, x: bigint, y: bigint): void {
  i128[0] = BigInt.asIntN(128, i128[0] + BigInt.asIntN(128, x * y));
}

/** Subtract the 128-bit product of two int64 values from an INT128 variable. */
export function int128_sub_int64_mul_int64(i128: Arr<INT128>, x: bigint, y: bigint): void {
  i128[0] = BigInt.asIntN(128, i128[0] - BigInt.asIntN(128, x * y));
}

/**
 * Divide an INT128 variable by a signed int32 value, returning the quotient
 * and remainder.  The remainder will have the same sign as *i128.
 *
 * Note: This provides no protection against dividing by 0, or dividing
 * INT128_MIN by -1, which overflows.  It is the caller's responsibility to
 * guard against those.
 */
export function int128_div_mod_int32(i128: Arr<INT128>, v: number, remainder: Arr<number>): void {
  const old_i128: bigint = i128[0];
  i128[0] = i128[0] / BigInt(v);
  remainder[0] = Number(BigInt.asIntN(32, BigInt.asIntN(128, old_i128 - BigInt.asIntN(128, i128[0] * BigInt(v)))));
}

/** Test if an INT128 value is zero. */
export function int128_is_zero(x: INT128): boolean {
  return x === 0n;
}

/** Return the sign of an INT128 value (returns -1, 0, or +1). */
export function int128_sign(x: INT128): number {
  if (x < 0n) {
    return -1;
  }
  if (x > 0n) {
    return 1;
  }
  return 0;
}

/** Compare two INT128 values, return -1, 0, or +1. */
export function int128_compare(x: INT128, y: INT128): number {
  if (x < y) {
    return -1;
  }
  if (x > y) {
    return 1;
  }
  return 0;
}

/** Widen int64 to INT128. */
export function int64_to_int128(v: bigint): INT128 {
  return v;
}

/**
 * Convert INT128 to int64 (losing any high-order bits).
 * This also works fine for casting down to uint64.
 */
export function int128_to_int64(val: INT128): bigint {
  return BigInt.asIntN(64, val);
}

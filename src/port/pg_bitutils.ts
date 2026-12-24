// pg_bitutils.c
//   Miscellaneous functions for bit-wise operations.
//
// Copyright (c) 2019-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/port/pg_bitutils.c
import { pg_popcount64 } from '../include/port/pg_bitutils.inline.ts';
import { Arr, Ptr, addrOf, alignDown, alignPtr, arrAt, byteArray, bytesOf, memOf, offOf, ptrTo, samePtr, subArr } from '../runtime/c.ts';

// Array giving the position of the left-most set bit for each possible
// byte value.  We count the right-most position as the 0th bit, and the
// left-most the 7th bit.  The 0th entry of the array should not be used.
//
// Note: this is not used by the functions in pg_bitutils.h when
// HAVE__BUILTIN_CLZ is defined, but we provide it anyway, so that
// extensions possibly compiled with a different compiler can use it.
export const pg_leftmost_one_pos: Ptr = byteArray([0, 0, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7], 256);

// Array giving the position of the right-most set bit for each possible
// byte value.  We count the right-most position as the 0th bit, and the
// left-most the 7th bit.  The 0th entry of the array should not be used.
//
// Note: this is not used by the functions in pg_bitutils.h when
// HAVE__BUILTIN_CTZ is defined, but we provide it anyway, so that
// extensions possibly compiled with a different compiler can use it.
export const pg_rightmost_one_pos: Ptr = byteArray([0, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0, 4, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0, 5, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0, 4, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0, 6, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0, 4, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0, 5, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0, 4, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0, 7, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0, 4, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0, 5, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0, 4, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0, 6, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0, 4, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0, 5, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0, 4, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0], 256);

// Array giving the number of 1-bits in each possible byte value.
//
// Note: we export this for use by functions in which explicit use
// of the popcount functions seems unlikely to be a win.
export const pg_number_of_ones: Ptr = byteArray([0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4, 1, 2, 2, 3, 2, 3, 3, 4, 2, 3, 3, 4, 3, 4, 4, 5, 1, 2, 2, 3, 2, 3, 3, 4, 2, 3, 3, 4, 3, 4, 4, 5, 2, 3, 3, 4, 3, 4, 4, 5, 3, 4, 4, 5, 4, 5, 5, 6, 1, 2, 2, 3, 2, 3, 3, 4, 2, 3, 3, 4, 3, 4, 4, 5, 2, 3, 3, 4, 3, 4, 4, 5, 3, 4, 4, 5, 4, 5, 5, 6, 2, 3, 3, 4, 3, 4, 4, 5, 3, 4, 4, 5, 4, 5, 5, 6, 3, 4, 4, 5, 4, 5, 5, 6, 4, 5, 5, 6, 5, 6, 6, 7, 1, 2, 2, 3, 2, 3, 3, 4, 2, 3, 3, 4, 3, 4, 4, 5, 2, 3, 3, 4, 3, 4, 4, 5, 3, 4, 4, 5, 4, 5, 5, 6, 2, 3, 3, 4, 3, 4, 4, 5, 3, 4, 4, 5, 4, 5, 5, 6, 3, 4, 4, 5, 4, 5, 5, 6, 4, 5, 5, 6, 5, 6, 6, 7, 2, 3, 3, 4, 3, 4, 4, 5, 3, 4, 4, 5, 4, 5, 5, 6, 3, 4, 4, 5, 4, 5, 5, 6, 4, 5, 5, 6, 5, 6, 6, 7, 3, 4, 4, 5, 4, 5, 5, 6, 4, 5, 5, 6, 5, 6, 6, 7, 4, 5, 5, 6, 5, 6, 6, 7, 5, 6, 6, 7, 6, 7, 7, 8], 256);

/**
 * pg_popcount_portable
 *   Returns the number of 1-bits in buf
 */
export function pg_popcount_portable(buf_in: Ptr, bytes: number): bigint {
  let $tmp: Ptr;
  let buf$ = memOf(buf_in), buf = offOf(buf_in);
  let popcnt: bigint = 0n;
  // Process in 64-bit chunks if the buffer is aligned.
  if (samePtr(ptrTo(buf$, buf), alignPtr(ptrTo(buf$, buf), 8))) {
    let words$: Arr<bigint> = arrAt(ptrTo(buf$, buf), "u64"), words = 0;
    while (bytes >= 8) {
      popcnt = BigInt.asUintN(64, popcnt + BigInt.asUintN(64, BigInt(pg_popcount64(words$[words++]))));
      bytes -= 8;
    }
    buf$ = memOf($tmp = bytesOf(subArr(words$, words), "u64")), buf = offOf($tmp);
  }
  // Process any remaining bytes
  while (bytes--) {
    popcnt = BigInt.asUintN(64, popcnt + BigInt(pg_number_of_ones.$m.u8[pg_number_of_ones.$o + (buf$.i8[buf++] & 0xff)]));
  }
  return popcnt;
}

/**
 * pg_popcount_masked_portable
 *   Returns the number of 1-bits in buf after applying the mask to each byte
 */
export function pg_popcount_masked_portable(buf_in: Ptr, bytes: number, mask: number): bigint {
  let $tmp: Ptr;
  let buf$ = memOf(buf_in), buf = offOf(buf_in);
  let popcnt: bigint = 0n;
  // Process in 64-bit chunks if the buffer is aligned
  const maskv: bigint = BigInt.asUintN(64, 72340172838076673n * BigInt(mask));
  if (samePtr(ptrTo(buf$, buf), alignPtr(ptrTo(buf$, buf), 8))) {
    let words$: Arr<bigint> = arrAt(ptrTo(buf$, buf), "u64"), words = 0;
    while (bytes >= 8) {
      popcnt = BigInt.asUintN(64, popcnt + BigInt.asUintN(64, BigInt(pg_popcount64(words$[words++] & maskv))));
      bytes -= 8;
    }
    buf$ = memOf($tmp = bytesOf(subArr(words$, words), "u64")), buf = offOf($tmp);
  }
  // Process any remaining bytes
  while (bytes--) {
    popcnt = BigInt.asUintN(64, popcnt + BigInt(pg_number_of_ones.$m.u8[pg_number_of_ones.$o + (buf$.i8[buf++] & 0xff & mask)]));
  }
  return popcnt;
}

// When special CPU instructions are not available, there's no point in using
// function pointers to vary the implementation.  We instead just make these
// actual external functions.  The compiler should be able to inline the
// portable versions here.

/**
 * pg_popcount_optimized
 *   Returns the number of 1-bits in buf
 */
export function pg_popcount_optimized(buf: Ptr, bytes: number): bigint {
  return pg_popcount_portable(buf, bytes);
}

/**
 * pg_popcount_masked_optimized
 *   Returns the number of 1-bits in buf after applying the mask to each byte
 */
export function pg_popcount_masked_optimized(buf: Ptr, bytes: number, mask: number): bigint {
  return pg_popcount_masked_portable(buf, bytes, mask);
}

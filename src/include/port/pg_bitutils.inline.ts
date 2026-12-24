import { pg_leftmost_one_pos, pg_number_of_ones, pg_popcount_masked_optimized, pg_popcount_optimized, pg_rightmost_one_pos } from '../../port/pg_bitutils.ts';
import { Ptr, memOf, offOf, ptrTo } from '../../runtime/c.ts';

/**
 * pg_leftmost_one_pos32
 *   Returns the position of the most significant set bit in "word",
 *   measured from the least significant bit.  word must not be 0.
 */
export function pg_leftmost_one_pos32(word_: number): number {
  let shift: number = 24;
  while (word_ >>> shift === 0) {
    shift -= 8;
  }
  return shift + pg_leftmost_one_pos.$m.u8[pg_leftmost_one_pos.$o + (word_ >>> shift & 255)];
}

/**
 * pg_leftmost_one_pos64
 *   As above, but for a 64-bit word.
 */
export function pg_leftmost_one_pos64(word_: bigint): number {
  let shift: number = 56;
  while (word_ >> BigInt(shift & 63) === 0n) {
    shift -= 8;
  }
  return shift + pg_leftmost_one_pos.$m.u8[pg_leftmost_one_pos.$o + Number(word_ >> BigInt(shift & 63) & 255n)];
}

/**
 * pg_rightmost_one_pos32
 *   Returns the position of the least significant set bit in "word",
 *   measured from the least significant bit.  word must not be 0.
 */
export function pg_rightmost_one_pos32(word_: number): number {
  let result: number = 0;
  while ((word_ & 255) === 0) {
    word_ = word_ >>> 8;
    result += 8;
  }
  result += pg_rightmost_one_pos.$m.u8[pg_rightmost_one_pos.$o + (word_ & 255)];
  return result;
}

/**
 * pg_rightmost_one_pos64
 *   As above, but for a 64-bit word.
 */
export function pg_rightmost_one_pos64(word_: bigint): number {
  let result: number = 0;
  while ((word_ & 255n) === 0n) {
    word_ = word_ >> 8n;
    result += 8;
  }
  result += pg_rightmost_one_pos.$m.u8[pg_rightmost_one_pos.$o + Number(word_ & 255n)];
  return result;
}

/**
 * pg_nextpower2_32
 *   Returns the next higher power of 2 above 'num', or 'num' if it's
 *   already a power of 2.
 *
 * 'num' mustn't be 0 or be above PG_UINT32_MAX / 2 + 1.
 */
export function pg_nextpower2_32(num: number): number {
  if ((num & (num - 1) >>> 0) >>> 0 === 0) {
    return num;
  }
  return (1 << pg_leftmost_one_pos32(num) + 1) >>> 0;
}

/**
 * pg_nextpower2_64
 *   Returns the next higher power of 2 above 'num', or 'num' if it's
 *   already a power of 2.
 *
 * 'num' mustn't be 0 or be above PG_UINT64_MAX / 2  + 1.
 */
export function pg_nextpower2_64(num: bigint): bigint {
  if ((num & BigInt.asUintN(64, num - 1n)) === 0n) {
    return num;
  }
  return BigInt.asUintN(64, 1n << BigInt(pg_leftmost_one_pos64(num) + 1 & 63));
}

/**
 * pg_prevpower2_32
 *   Returns the next lower power of 2 below 'num', or 'num' if it's
 *   already a power of 2.
 *
 * 'num' mustn't be 0.
 */
export function pg_prevpower2_32(num: number): number {
  return (1 << pg_leftmost_one_pos32(num)) >>> 0;
}

/**
 * pg_prevpower2_64
 *   Returns the next lower power of 2 below 'num', or 'num' if it's
 *   already a power of 2.
 *
 * 'num' mustn't be 0.
 */
export function pg_prevpower2_64(num: bigint): bigint {
  return BigInt.asUintN(64, 1n << BigInt(pg_leftmost_one_pos64(num) & 63));
}

/**
 * pg_ceil_log2_32
 *   Returns equivalent of ceil(log2(num))
 */
export function pg_ceil_log2_32(num: number): number {
  if (num < 2) {
    return 0;
  } else {
    return pg_leftmost_one_pos32((num - 1) >>> 0) + 1 >>> 0;
  }
}

/**
 * pg_ceil_log2_64
 *   Returns equivalent of ceil(log2(num))
 */
export function pg_ceil_log2_64(num: bigint): bigint {
  if (num < 2n) {
    return 0n;
  } else {
    return BigInt.asUintN(64, BigInt(pg_leftmost_one_pos64(BigInt.asUintN(64, num - 1n)) + 1));
  }
}

/**
 * pg_popcount32
 *   Return the number of 1 bits set in word
 *
 * Adapted from
 * https://graphics.stanford.edu/~seander/bithacks.html#CountBitsSetParallel.
 *
 * Note that newer versions of popular compilers will automatically replace
 * this with a special popcount instruction if possible, so we don't bother
 * using builtin functions or intrinsics.
 */
export function pg_popcount32(word_: number): number {
  word_ = (word_ - (word_ >>> 1 & 0x55555555)) >>> 0;
  word_ = ((word_ & 0x33333333) + (word_ >>> 2 & 0x33333333)) >>> 0;
  return Math.imul((word_ + (word_ >>> 4)) >>> 0 & 0xf0f0f0f, 0x1010101) >>> 0 >>> 24 | 0;
}

/**
 * pg_popcount64
 *   Return the number of 1 bits set in word
 *
 * Adapted from
 * https://graphics.stanford.edu/~seander/bithacks.html#CountBitsSetParallel.
 *
 * Note that newer versions of popular compilers will automatically replace
 * this with a special popcount instruction if possible, so we don't bother
 * using builtin functions or intrinsics.
 */
export function pg_popcount64(word_: bigint): number {
  word_ = BigInt.asUintN(64, word_ - (word_ >> 1n & 0x5555555555555555n));
  word_ = BigInt.asUintN(64, (word_ & 0x3333333333333333n) + (word_ >> 2n & 0x3333333333333333n));
  word_ = BigInt.asUintN(64, word_ + (word_ >> 4n)) & 0xf0f0f0f0f0f0f0fn;
  return Number(BigInt.asIntN(32, BigInt.asUintN(64, word_ * 0x101010101010101n) >> 56n));
}

/**
 * Returns the number of 1-bits in buf.
 *
 * If there aren't many bytes to process, the function call overhead of the
 * optimized versions isn't worth taking, so we inline a loop that consults
 * pg_number_of_ones in that case.  If there are many bytes to process, we
 * accept the function call overhead because the optimized versions are likely
 * to be faster.
 */
export function pg_popcount(buf_in: Ptr, bytes: number): bigint {
  let buf$ = memOf(buf_in), buf = offOf(buf_in);
  if (bytes < 8) {
    let popcnt: bigint = 0n;
    while (bytes--) {
      popcnt = BigInt.asUintN(64, popcnt + BigInt(pg_number_of_ones.$m.u8[pg_number_of_ones.$o + (buf$.i8[buf++] & 0xff)]));
    }
    return popcnt;
  }
  return pg_popcount_optimized(ptrTo(buf$, buf), bytes);
}

/**
 * Returns the number of 1-bits in buf after applying the mask to each byte.
 *
 * Similar to pg_popcount(), we only take on the function pointer overhead when
 * it's likely to be faster.
 */
export function pg_popcount_masked(buf_in: Ptr, bytes: number, mask: number): bigint {
  let buf$ = memOf(buf_in), buf = offOf(buf_in);
  if (bytes < 8) {
    let popcnt: bigint = 0n;
    while (bytes--) {
      popcnt = BigInt.asUintN(64, popcnt + BigInt(pg_number_of_ones.$m.u8[pg_number_of_ones.$o + (buf$.i8[buf++] & 0xff & mask)]));
    }
    return popcnt;
  }
  return pg_popcount_masked_optimized(ptrTo(buf$, buf), bytes, mask);
}

/** Rotate the bits of "word" to the right/left by n bits. */
export function pg_rotate_right32(word_: number, n: number): number {
  return (word_ >>> n | (word_ << 32 - n) >>> 0) >>> 0;
}

export function pg_rotate_left32(word_: number, n: number): number {
  return ((word_ << n) >>> 0 | word_ >>> 32 - n) >>> 0;
}

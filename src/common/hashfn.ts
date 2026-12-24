// hashfn.c
//   Generic hashing functions, and hash functions for use in dynahash.c
//   hashtables
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/common/hashfn.c
//
// NOTES
//   It is expected that every bit of a hash function's 32-bit result is
//   as random as every other; failure to ensure this is likely to lead
//   to poor performance of hash tables.  In most cases a hash
//   function should use hash_bytes() or its variant hash_bytes_uint32(),
//   or the wrappers hash_any() and hash_uint32 defined in hashfn.h.
import { pg_rotate_left32 } from '../include/port/pg_bitutils.inline.ts';
import { asArr, toBytes } from '../runtime/c.ts';
import { strlen } from '../runtime/libc.ts';
import { hash_bytes, hash_bytes_uint32 } from '../runtime/sums.ts';

export const UINT32_ALIGN_MASK = 3;

// This hash function was written by Bob Jenkins
// (bob_jenkins@burtleburtle.net), and superficially adapted
// for PostgreSQL by Neil Conway. For more information on this
// hash function, see http://burtleburtle.net/bob/hash/doobs.html,
// or Bob's article in Dr. Dobb's Journal, Sept. 1997.
//
// In the current code, we have adopted Bob's 2006 update of his hash
// function to fetch the data a word at a time when it is suitably aligned.
// This makes for a useful speedup, at the cost of having to maintain
// four code paths (aligned vs unaligned, and little-endian vs big-endian).
// It also uses two separate mixing functions mix() and final(), instead
// of a slower multi-purpose function.

// Get a bit mask of the bits set in non-uint32 aligned addresses

// mix -- mix 3 32-bit values reversibly.
//
// This is reversible, so any information in (a,b,c) before mix() is
// still in (a,b,c) after mix().
//
// If four pairs of (a,b,c) inputs are run through mix(), or through
// mix() in reverse, there are at least 32 bits of the output that
// are sometimes the same for one pair and different for another pair.
// This was tested for:
// * pairs that differed by one bit, by two bits, in any combination
//  of top bits of (a,b,c), or in any combination of bottom bits of
//  (a,b,c).
// * "differ" is defined as +, -, ^, or ~^.  For + and -, I transformed
//  the output delta to a Gray code (a^(a>>1)) so a string of 1's (as
//  is commonly produced by subtraction) look like a single 1-bit
//  difference.
// * the base values were pseudorandom, all zero but one bit set, or
//  all zero plus a counter that starts at zero.
//
// This does not achieve avalanche.  There are input bits of (a,b,c)
// that fail to affect some output bits of (a,b,c), especially of a.  The
// most thoroughly mixed value is c, but it doesn't really even achieve
// avalanche in c.
//
// This allows some parallelism.  Read-after-writes are good at doubling
// the number of bits affected, so the goal of mixing pulls in the opposite
// direction from the goal of parallelism.  I did what I could.  Rotates
// seem to cost as much as shifts on every machine I could lay my hands on,
// and rotates are much kinder to the top and bottom bits, so I used rotates.

// final -- final mixing of 3 32-bit values (a,b,c) into c
//
// Pairs of (a,b,c) values differing in only a few bits will usually
// produce values of c that look totally different.  This was tested for
// * pairs that differed by one bit, by two bits, in any combination
//  of top bits of (a,b,c), or in any combination of bottom bits of
//  (a,b,c).
// * "differ" is defined as +, -, ^, or ~^.  For + and -, I transformed
//  the output delta to a Gray code (a^(a>>1)) so a string of 1's (as
//  is commonly produced by subtraction) look like a single 1-bit
//  difference.
// * the base values were pseudorandom, all zero but one bit set, or
//  all zero plus a counter that starts at zero.
//
// The use of separate functions for mix() and final() allow for a
// substantial performance increase since final() does not need to
// do well in reverse, but is does need to affect all output bits.
// mix(), on the other hand, does not need to affect all output
// bits (affecting 32 bits is enough).  The original hash function had
// a single mixing operation that had to satisfy both sets of requirements
// and was slower as a result.

// hash_bytes() -- hash a variable-length key into a 32-bit value
//   k    : the key (the unaligned variable-length array of bytes)
//   len    : the length of the key, counting by bytes
//
// Returns a uint32 value.  Every bit of the key affects every bit of
// the return value.  Every 1-bit and 2-bit delta achieves avalanche.
// About 6*len+35 instructions. The best hash table sizes are powers
// of 2.  There is no need to do mod a prime (mod is sooo slow!).
// If you need less than 32 bits, use a bitmask.
//
// This procedure must never throw elog(ERROR); the ResourceOwner code
// relies on this not to fail.
//
// Note: we could easily change this function to return a 64-bit hash value
// by using the final values of both b and c.  b is perhaps a little less
// well mixed than c, however.

// Set up the internal state

// If the source pointer is word-aligned, we use word-wide fetches

// Code path for aligned source data

// handle most of the key

// handle the last 11 bytes

// !WORDS_BIGENDIAN

// the lowest byte of c is reserved for the length

// case 0: nothing left to add

// WORDS_BIGENDIAN

// Code path for non-aligned source data

// handle most of the key

// !WORDS_BIGENDIAN

// WORDS_BIGENDIAN

// handle the last 11 bytes

// !WORDS_BIGENDIAN

// the lowest byte of c is reserved for the length

// case 0: nothing left to add

// WORDS_BIGENDIAN

// report the result

// hash_bytes_extended() -- hash into a 64-bit value, using an optional seed
//   k    : the key (the unaligned variable-length array of bytes)
//   len    : the length of the key, counting by bytes
//   seed  : a 64-bit seed (0 means no seed)
//
// Returns a uint64 value.  Otherwise similar to hash_bytes.

// Set up the internal state

// If the seed is non-zero, use it to perturb the internal state.

// In essence, the seed is treated as part of the data being hashed,
// but for simplicity, we pretend that it's padded with four bytes of
// zeroes so that the seed constitutes a 12-byte chunk.

// If the source pointer is word-aligned, we use word-wide fetches

// Code path for aligned source data

// handle most of the key

// handle the last 11 bytes

// !WORDS_BIGENDIAN

// the lowest byte of c is reserved for the length

// case 0: nothing left to add

// WORDS_BIGENDIAN

// Code path for non-aligned source data

// handle most of the key

// !WORDS_BIGENDIAN

// WORDS_BIGENDIAN

// handle the last 11 bytes

// !WORDS_BIGENDIAN

// the lowest byte of c is reserved for the length

// case 0: nothing left to add

// WORDS_BIGENDIAN

// report the result

// hash_bytes_uint32() -- hash a 32-bit value to a 32-bit value
//
// This has the same result as
//   hash_bytes(&k, sizeof(uint32))
// but is faster and doesn't force the caller to store k into memory.

// report the result

/**
 * hash_bytes_uint32_extended() -- hash 32-bit value to 64-bit value, with seed
 *
 * Like hash_bytes_uint32, this is a convenience function.
 */
export function hash_bytes_uint32_extended(k: number, seed: bigint): bigint {
  let a: number = 0;
  let b: number = 0;
  let c: number = 0;
  a = b = c = 2658358868;
  if (seed !== 0n) {
    a = (a + Number(BigInt.asUintN(32, seed >> 32n))) >>> 0;
    b = (b + Number(BigInt.asUintN(32, seed))) >>> 0;
    {
      a = (a - c) >>> 0;
      a = (a ^ pg_rotate_left32(c, 4)) >>> 0;
      c = (c + b) >>> 0;
      b = (b - a) >>> 0;
      b = (b ^ pg_rotate_left32(a, 6)) >>> 0;
      a = (a + c) >>> 0;
      c = (c - b) >>> 0;
      c = (c ^ pg_rotate_left32(b, 8)) >>> 0;
      b = (b + a) >>> 0;
      a = (a - c) >>> 0;
      a = (a ^ pg_rotate_left32(c, 16)) >>> 0;
      c = (c + b) >>> 0;
      b = (b - a) >>> 0;
      b = (b ^ pg_rotate_left32(a, 19)) >>> 0;
      a = (a + c) >>> 0;
      c = (c - b) >>> 0;
      c = (c ^ pg_rotate_left32(b, 4)) >>> 0;
      b = (b + a) >>> 0;
    }
  }
  a = (a + k) >>> 0;
  {
    c = (c ^ b) >>> 0;
    c = (c - pg_rotate_left32(b, 14)) >>> 0;
    a = (a ^ c) >>> 0;
    a = (a - pg_rotate_left32(c, 11)) >>> 0;
    b = (b ^ a) >>> 0;
    b = (b - pg_rotate_left32(a, 25)) >>> 0;
    c = (c ^ b) >>> 0;
    c = (c - pg_rotate_left32(b, 16)) >>> 0;
    a = (a ^ c) >>> 0;
    a = (a - pg_rotate_left32(c, 4)) >>> 0;
    b = (b ^ a) >>> 0;
    b = (b - pg_rotate_left32(a, 14)) >>> 0;
    c = (c ^ b) >>> 0;
    c = (c - pg_rotate_left32(b, 24)) >>> 0;
  }
  // report the result
  return BigInt.asUintN(64, BigInt(b) << 32n) | BigInt(c);
}

/**
 * string_hash: hash function for keys that are NUL-terminated strings.
 *
 * NOTE: this is the default hash function if none is specified.
 */
export function string_hash(key: any, keysize: number): number {
  // If the string exceeds keysize-1 bytes, we want to hash only that many,
  // because when it is copied into the hash table it will be truncated at
  // that length.
  let s_len: number = strlen(toBytes(key));
  s_len = s_len < keysize - 1 ? s_len : keysize - 1;
  return hash_bytes(toBytes(key), s_len | 0);
}

/** tag_hash: hash function for fixed-size tag values */
export function tag_hash(key: any, keysize: number): number {
  return hash_bytes(toBytes(key), keysize | 0);
}

/**
 * uint32_hash: hash function for keys that are uint32 or int32
 *
 * (tag_hash works for this case too, but is slower)
 */
export function uint32_hash(key: any, keysize: number): number {
  return hash_bytes_uint32(asArr(key, "u32")[0]);
}

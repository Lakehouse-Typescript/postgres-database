import { hash_bytes_uint32_extended } from '../../common/hashfn.ts';
import { Datum, Ptr } from '../../runtime/c.ts';
import { UInt32GetDatum, UInt64GetDatum } from '../../runtime/datum.ts';
import { hash_bytes, hash_bytes_extended, hash_bytes_uint32 } from '../../runtime/sums.ts';

export function hash_any(k: Ptr, keylen: number): Datum {
  return UInt32GetDatum(hash_bytes(k, keylen));
}

export function hash_any_extended(k: Ptr, keylen: number, seed: bigint): Datum {
  return UInt64GetDatum(hash_bytes_extended(k, keylen, seed));
}

export function hash_uint32(k: number): Datum {
  return UInt32GetDatum(hash_bytes_uint32(k));
}

export function hash_uint32_extended(k: number, seed: bigint): Datum {
  return UInt64GetDatum(hash_bytes_uint32_extended(k, seed));
}

/**
 * Combine two 32-bit hash values, resulting in another hash value, with
 * decent bit mixing.
 *
 * Similar to boost's hash_combine().
 */
export function hash_combine(a: number, b: number): number {
  a = (a ^ (((((b + 0x9e3779b9) >>> 0) + ((a << 6) >>> 0)) >>> 0) + (a >>> 2)) >>> 0) >>> 0;
  return a;
}

/**
 * Combine two 64-bit hash values, resulting in another hash value, using the
 * same kind of technique as hash_combine().  Testing shows that this also
 * produces good bit mixing.
 */
export function hash_combine64(a: bigint, b: bigint): bigint {
  a = a ^ BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, b + 0x49a0f4dd15e5a8e3n) + BigInt.asUintN(64, a << 54n)) + (a >> 7n));
  return a;
}

/**
 * Simple inline murmur hash implementation hashing a 32 bit integer, for
 * performance.
 */
export function murmurhash32(data: number): number {
  let h: number = data;
  h = (h ^ h >>> 16) >>> 0;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h = (h ^ h >>> 13) >>> 0;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h = (h ^ h >>> 16) >>> 0;
  return h;
}

/** 64-bit variant */
export function murmurhash64(data: bigint): bigint {
  let h: bigint = data;
  h = h ^ h >> 33n;
  h = BigInt.asUintN(64, h * 0xff51afd7ed558ccdn);
  h = h ^ h >> 33n;
  h = BigInt.asUintN(64, h * 0xc4ceb9fe1a85ec53n);
  h = h ^ h >> 33n;
  return h;
}

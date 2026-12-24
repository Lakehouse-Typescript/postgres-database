import { FH_SIZEOF_ACCUM, fasthash_state } from './hashfn_unstable.ts';
import { Ptr, addrOf, arrAt, memOf, offOf, peek, ptrTo, scalarBox } from '../../runtime/c.ts';

/**
 * Initialize the hash state.
 *
 * 'seed' can be zero.
 */
export function fasthash_init(hs: fasthash_state, seed: bigint): void {
  hs.$zero();
  hs.hash = seed ^ 0x880355f21e6d1965n;
}

/** both the finalizer and part of the combining step */
export function fasthash_mix(h: bigint, tweak: bigint): bigint {
  h = h ^ BigInt.asUintN(64, (h >> 23n) + tweak);
  h = BigInt.asUintN(64, h * 2388976653695081527n);
  h = h ^ h >> 47n;
  return h;
}

/** combine one chunk of input into the hash */
export function fasthash_combine(hs: fasthash_state): void {
  hs.hash = hs.hash ^ fasthash_mix(hs.accum, 0n);
  hs.hash = BigInt.asUintN(64, hs.hash * 0x880355f21e6d1965n);
}

/** accumulate up to 8 bytes of input and combine it into the hash */
export function fasthash_accum(hs: fasthash_state, k: Ptr, len: number): void {
  const lower_four = scalarBox("u32", 0);
  hs.accum = 0n;
  switch (len) {
    case 8:
      hs.accum = peek(k, "u64");
      break;
    case 7:
      hs.accum = hs.accum | BigInt.asUintN(64, BigInt.asUintN(64, BigInt(k.$m.i8[k.$o + 6])) << 48n);
    case 6:
      hs.accum = hs.accum | BigInt.asUintN(64, BigInt.asUintN(64, BigInt(k.$m.i8[k.$o + 5])) << 40n);
    case 5:
      hs.accum = hs.accum | BigInt.asUintN(64, BigInt.asUintN(64, BigInt(k.$m.i8[k.$o + 4])) << 32n);
    case 4:
      lower_four[0] = peek(k, "u32");
      hs.accum = hs.accum | BigInt(lower_four[0]);
      break;
    case 3:
      hs.accum = hs.accum | BigInt.asUintN(64, BigInt.asUintN(64, BigInt(k.$m.i8[k.$o + 2])) << 16n);
    case 2:
      hs.accum = hs.accum | BigInt.asUintN(64, BigInt.asUintN(64, BigInt(k.$m.i8[k.$o + 1])) << 8n);
    case 1:
      hs.accum = hs.accum | BigInt.asUintN(64, BigInt(k.$m.i8[k.$o]));
      break;
    case 0:
      return;
  }
  fasthash_combine(hs);
}

/** all-purpose workhorse for fasthash_accum_cstring */
export function fasthash_accum_cstring_unaligned(hs: fasthash_state, str_in: Ptr): number {
  let str$ = memOf(str_in), str = offOf(str_in);
  const start: Ptr = ptrTo(str$, str);
  while (str$.i8[str]) {
    let chunk_len: number = 0;
    while (chunk_len < FH_SIZEOF_ACCUM && str$.i8[str + chunk_len] !== 0 /* \x0 */) {
      chunk_len++;
    }
    fasthash_accum(hs, ptrTo(str$, str), chunk_len);
    str += chunk_len;
  }
  return str - start.$o;
}

/**
 * specialized workhorse for fasthash_accum_cstring
 *
 * With an aligned pointer, we consume the string a word at a time.
 * Loading the word containing the NUL terminator cannot segfault since
 * allocation boundaries are suitably aligned. To keep from setting
 * off alarms with address sanitizers, exclude this function from
 * such testing.
 */
export function fasthash_accum_cstring_aligned(hs: fasthash_state, str_in: Ptr): number {
  let str$ = memOf(str_in), str = offOf(str_in);
  const start: Ptr = ptrTo(str$, str);
  let remainder: number = 0;
  let zero_byte_low: bigint = 0n;
  for (;;) {
    const chunk: bigint = arrAt(ptrTo(str$, str), "u64")[0];
    zero_byte_low = BigInt.asUintN(64, chunk - 72340172838076673n) & BigInt.asUintN(64, ~chunk) & 0x8080808080808080n;
    if (zero_byte_low) {
      break;
    }
    hs.accum = chunk;
    fasthash_combine(hs);
    str += FH_SIZEOF_ACCUM;
  }
  remainder = fasthash_accum_cstring_unaligned(hs, ptrTo(str$, str));
  str += remainder;
  return str - start.$o;
}

/** Mix 'str' into the hash state and return the length of the string. */
export function fasthash_accum_cstring(hs: fasthash_state, str: Ptr): number {
  let len: number = 0;
  if (addrOf(str) % 8 === 0) {
    len = fasthash_accum_cstring_aligned(hs, str);
    return len;
  }
  return fasthash_accum_cstring_unaligned(hs, str);
}

/**
 * The finalizer
 *
 * 'tweak' is intended to be the input length when the caller doesn't know
 * the length ahead of time, such as for NUL-terminated strings, otherwise
 * zero.
 */
export function fasthash_final64(hs: fasthash_state, tweak: bigint): bigint {
  return fasthash_mix(hs.hash, tweak);
}

/**
 * Reduce a 64-bit hash to a 32-bit hash.
 *
 * This optional step provides a bit more additional mixing compared to
 * just taking the lower 32-bits.
 */
export function fasthash_reduce32(h: bigint): number {
  return Number(BigInt.asUintN(32, BigInt.asUintN(64, h - (h >> 32n))));
}

/** finalize and reduce */
export function fasthash_final32(hs: fasthash_state, tweak: bigint): number {
  return fasthash_reduce32(fasthash_final64(hs, tweak));
}

/**
 * The original fasthash64 function, re-implemented using the incremental
 * interface. Returns the same 64-bit hashcode as the original,
 * at least on little-endian machines. 'len' controls not only how
 * many bytes to hash, but also modifies the internal seed.
 * 'seed' can be zero.
 */
export function fasthash64(k_in: Ptr, len: number, seed: bigint): bigint {
  let k$ = memOf(k_in), k = offOf(k_in);
  const hs = new fasthash_state();
  fasthash_init(hs, 0n);
  hs.hash = seed ^ BigInt.asUintN(64, BigInt(len) * 0x880355f21e6d1965n);
  while (len >= FH_SIZEOF_ACCUM) {
    fasthash_accum(hs, ptrTo(k$, k), FH_SIZEOF_ACCUM);
    k += FH_SIZEOF_ACCUM;
    len -= 8;
  }
  fasthash_accum(hs, ptrTo(k$, k), len);
  return fasthash_final64(hs, 0n);
}

/** like fasthash64, but returns a 32-bit hashcode */
export function fasthash32(k: Ptr, len: number, seed: bigint): number {
  return fasthash_reduce32(fasthash64(k, len, seed));
}

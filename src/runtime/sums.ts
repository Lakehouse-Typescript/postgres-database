// CRC-32C and the hash function of hashfn.c, straight over the bytes of a memory.
import { Mem, Ptr, toBytes } from './c.ts';

/** Tables for eight bytes at a time, one after the other; the first is the plain one. */
const T = new Int32Array(2048);
for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0x82f63b78 : c >>> 1; T[i] = c; }
for (let i = 256; i < 2048; i++) T[i] = T[T[i - 256] & 255] ^ (T[i - 256] >>> 8);

/** Accumulate bytes into a running CRC-32C. */
export function pg_comp_crc32c_sb8(crc: number, data: any, len: number): number { const p = toBytes(data); return crcOf(crc, p.$m, p.$o, len); }
export function crcOf(crc: number, m: Mem, o: number, len: number): number {
  const u = m.u8, end = o + len; let c = crc | 0;
  if (len >= 12) {
    while ((o & 3) !== 0) c = T[(c ^ u[o++]) & 255] ^ (c >>> 8);
    const w = m.i32; let i = o >> 2; const stop = i + ((end - o) >> 3) * 2;
    for (; i < stop; i += 2) {
      const a = w[i] ^ c, b = w[i + 1];
      c = T[1792 + (a & 255)] ^ T[1536 + ((a >>> 8) & 255)] ^ T[1280 + ((a >>> 16) & 255)] ^ T[1024 + (a >>> 24)]
        ^ T[768 + (b & 255)] ^ T[512 + ((b >>> 8) & 255)] ^ T[256 + ((b >>> 16) & 255)] ^ T[b >>> 24];
    }
    o = i << 2;
  }
  while (o < end) c = T[(c ^ u[o++]) & 255] ^ (c >>> 8);
  return c >>> 0;
}

/** The upper half of the last 64-bit hash. */
let upper = 0;
/** Bob Jenkins' hash as in hashfn.c. The lower half is the result, both as signed numbers of 32 bits. */
function jenkins(m: Mem, o: number, len: number, hi: number, lo: number): number {
  const u = m.u8; let a = (0x9e3779b9 + len + 3923095) | 0, b = a, c = a;
  if (hi !== 0 || lo !== 0) {
    // the seed goes in as if it were the first part of the key
    a = (a + hi) | 0; b = (b + lo) | 0;
    a = (a - c) | 0; a ^= (c << 4) | (c >>> 28); c = (c + b) | 0;
    b = (b - a) | 0; b ^= (a << 6) | (a >>> 26); a = (a + c) | 0;
    c = (c - b) | 0; c ^= (b << 8) | (b >>> 24); b = (b + a) | 0;
    a = (a - c) | 0; a ^= (c << 16) | (c >>> 16); c = (c + b) | 0;
    b = (b - a) | 0; b ^= (a << 19) | (a >>> 13); a = (a + c) | 0;
    c = (c - b) | 0; c ^= (b << 4) | (b >>> 28); b = (b + a) | 0;
  }
  while (len >= 12) {
    a = (a + (u[o] | (u[o + 1] << 8) | (u[o + 2] << 16) | (u[o + 3] << 24))) | 0;
    b = (b + (u[o + 4] | (u[o + 5] << 8) | (u[o + 6] << 16) | (u[o + 7] << 24))) | 0;
    c = (c + (u[o + 8] | (u[o + 9] << 8) | (u[o + 10] << 16) | (u[o + 11] << 24))) | 0;
    a = (a - c) | 0; a ^= (c << 4) | (c >>> 28); c = (c + b) | 0;
    b = (b - a) | 0; b ^= (a << 6) | (a >>> 26); a = (a + c) | 0;
    c = (c - b) | 0; c ^= (b << 8) | (b >>> 24); b = (b + a) | 0;
    a = (a - c) | 0; a ^= (c << 16) | (c >>> 16); c = (c + b) | 0;
    b = (b - a) | 0; b ^= (a << 19) | (a >>> 13); a = (a + c) | 0;
    c = (c - b) | 0; c ^= (b << 4) | (b >>> 28); b = (b + a) | 0;
    o += 12; len -= 12;
  }
  // the last 11 bytes; the lowest byte of c is reserved for the length
  switch (len) {
    case 11: c = (c + (u[o + 10] << 24)) | 0;
    case 10: c = (c + (u[o + 9] << 16)) | 0;
    case 9: c = (c + (u[o + 8] << 8)) | 0;
    case 8: b = (b + (u[o + 7] << 24)) | 0;
    case 7: b = (b + (u[o + 6] << 16)) | 0;
    case 6: b = (b + (u[o + 5] << 8)) | 0;
    case 5: b = (b + u[o + 4]) | 0;
    case 4: a = (a + (u[o + 3] << 24)) | 0;
    case 3: a = (a + (u[o + 2] << 16)) | 0;
    case 2: a = (a + (u[o + 1] << 8)) | 0;
    case 1: a = (a + u[o]) | 0;
  }
  return final(a, b, c);
}
function final(a: number, b: number, c: number): number {
  c ^= b; c = (c - ((b << 14) | (b >>> 18))) | 0;
  a ^= c; a = (a - ((c << 11) | (c >>> 21))) | 0;
  b ^= a; b = (b - ((a << 25) | (a >>> 7))) | 0;
  c ^= b; c = (c - ((b << 16) | (b >>> 16))) | 0;
  a ^= c; a = (a - ((c << 4) | (c >>> 28))) | 0;
  b ^= a; b = (b - ((a << 14) | (a >>> 18))) | 0;
  c ^= b; c = (c - ((b << 24) | (b >>> 8))) | 0;
  upper = b; return c;
}
const whole = (c: number): bigint => (BigInt(upper >>> 0) << 32n) | BigInt(c >>> 0);

/** Hash a key of any length into 32 bits. */
export function hash_bytes(k: Ptr, keylen: number): number { return jenkins(k.$m, k.$o, keylen, 0, 0) >>> 0; }
/** Hash a key of any length into 64 bits, using a seed. */
export function hash_bytes_extended(k: Ptr, keylen: number, seed: bigint): bigint {
  return whole(jenkins(k.$m, k.$o, keylen, Number(BigInt.asIntN(32, seed >> 32n)), Number(BigInt.asIntN(32, seed))));
}
/** Hash a 32-bit value: the same as hash_bytes() of its four bytes. */
export function hash_bytes_uint32(k: number): number { const s = (0x9e3779b9 + 4 + 3923095) | 0; return final((s + k) | 0, s, s) >>> 0; }

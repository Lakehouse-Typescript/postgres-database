// LZ4, written from the description of its block and frame formats: the default
// compression of large values since PostgreSQL 19, one of those for the
// write-ahead log, and one for base backups.
import { cstr, type Ptr } from './c.ts';
import type { LZ4F_preferences_t } from '../include/lz4frame.ts';

// ---------------------------------------------------------------- blocks

const LEAST = 4, FAR = 65535, HASH_BITS = 13;
/** Where four bytes with this hash were seen last. Positions grow from call to call, so an old entry shows by its number. */
const seen = new Int32Array(1 << HASH_BITS);
let origin = 1;

/** Compress bytes s to s + n of src into dst at d. The answer is the size, 0 when `room` is too small. */
export function packBlock(src: Uint8Array, s: number, n: number, dst: Uint8Array, d: number, room: number): number {
  if (origin + n > 0x7fff0000) { seen.fill(0); origin = 1; }
  const shift = origin - s, end = s + n, stop = d + room; origin += n;
  let i = s, anchor = s, o = d;
  // a match starts 12 bytes before the end or earlier, and the last 5 bytes are literals
  if (n > 12) {
    const last = end - 12, matchEnd = end - 5;
    for (;;) {
      let ref = 0, tries = 64;
      for (;;) {
        if (i > last) { ref = -1; break; }
        const v = src[i] | src[i + 1] << 8 | src[i + 2] << 16 | src[i + 3] << 24, h = Math.imul(v, 0x9e3779b1) >>> 32 - HASH_BITS;
        ref = seen[h] - shift; seen[h] = i + shift;
        if (ref >= s && i - ref <= FAR && (src[ref] | src[ref + 1] << 8 | src[ref + 2] << 16 | src[ref + 3] << 24) === v) break;
        i += tries++ >> 6;
      }
      if (ref < 0) break;
      while (i > anchor && ref > s && src[i - 1] === src[ref - 1]) { i--; ref--; }
      let m = i + LEAST; for (let r = ref + LEAST; m < matchEnd && src[m] === src[r]; r++) m++;
      const literals = i - anchor, length = m - i - LEAST;
      if (o + 3 + literals + Math.trunc(literals / 255) + 1 + Math.trunc(length / 255) + 1 > stop) return 0;
      dst[o] = Math.min(literals, 15) << 4 | Math.min(length, 15); o = lengthBytes(dst, o + 1, literals);
      if (literals > 32) { dst.set(src.subarray(anchor, i), o); o += literals; } else while (anchor < i) dst[o++] = src[anchor++];
      dst[o++] = i - ref; dst[o++] = i - ref >> 8; o = lengthBytes(dst, o, length);
      anchor = i = m; if (i > last) break;
      const p = i - 2; seen[Math.imul(src[p] | src[p + 1] << 8 | src[p + 2] << 16 | src[p + 3] << 24, 0x9e3779b1) >>> 32 - HASH_BITS] = p + shift;
    }
  }
  const literals = end - anchor; if (o + 1 + literals + (literals < 15 ? 0 : Math.trunc((literals - 15) / 255) + 1) > stop) return 0;
  dst[o] = Math.min(literals, 15) << 4; o = lengthBytes(dst, o + 1, literals); dst.set(src.subarray(anchor, end), o);
  return o + literals - d;
}
function lengthBytes(dst: Uint8Array, o: number, n: number): number { if (n < 15) return o; for (n -= 15; n >= 255; n -= 255) dst[o++] = 255; dst[o++] = n; return o; }

/** The reverse. `part` stops when `room` is full. The answer is the size, -1 when the bytes make no sense. */
export function unpackBlock(src: Uint8Array, s: number, n: number, dst: Uint8Array, d: number, room: number, part: boolean): number {
  const end = s + n, stop = d + room; let i = s, o = d;
  while (i < end) {
    const token = src[i++]; let literals = token >> 4;
    if (literals === 15) for (let b = 255; b === 255; literals += b) { if (i >= end) return -1; b = src[i++]; }
    if (o + literals > stop) { if (!part) return -1; literals = stop - o; }
    if (i + literals > end) return -1;
    if (literals > 32) { dst.set(src.subarray(i, i + literals), o); i += literals; o += literals; } else for (const to = o + literals; o < to;) dst[o++] = src[i++];
    if (i === end || part && o === stop) return o - d;
    if (i + 2 > end) return -1;
    const back = src[i] | src[i + 1] << 8; i += 2; let r = o - back; if (back === 0 || r < d) return -1;
    let length = token & 15; if (length === 15) for (let b = 255; b === 255; length += b) { if (i >= end) return -1; b = src[i++]; }
    length += LEAST; if (o + length > stop) { if (!part) return -1; length = stop - o; }
    if (length > 32 && back >= length) { dst.copyWithin(o, r, r + length); o += length; } else if (back === 1) { dst.fill(dst[r], o, o + length); o += length; } else for (const to = o + length; o < to;) dst[o++] = dst[r++];
    if (part && o === stop) return o - d;
  }
  return -1;
}

const bound = (size: number): number => size + Math.trunc(size / 255) + 16;
export function LZ4_versionNumber(): number { return 11000; }
export function LZ4_compressBound(size: number): number { return size < 0 || size > 0x7e000000 ? 0 : bound(size); }
export function LZ4_compress_default(src: Ptr, dst: Ptr, size: number, room: number): number { return packBlock(src.$m.u8, src.$o, size, dst.$m.u8, dst.$o, room); }
export function LZ4_decompress_safe(src: Ptr, dst: Ptr, size: number, room: number): number { return unpackBlock(src.$m.u8, src.$o, size, dst.$m.u8, dst.$o, room, false); }
export function LZ4_decompress_safe_partial(src: Ptr, dst: Ptr, size: number, wanted: number, room: number): number { return unpackBlock(src.$m.u8, src.$o, size, dst.$m.u8, dst.$o, Math.min(wanted, room), true); }

// ---------------------------------------------------------------- files

const BLOCK = 256 << 10;
/** xxHash with 32 bits, for the two bytes of a file header. */
function headerHash(b: Uint8Array): number {
  let h = 374761393 + b.length | 0; for (const x of b) { h = h + Math.imul(x, 374761393) | 0; h = Math.imul(h << 11 | h >>> 21, 2654435761); }
  h = Math.imul(h ^ h >>> 15, 2246822519); h = Math.imul(h ^ h >>> 13, 3266489917); return (h ^ h >>> 16) >>> 0;
}
/** A file being written: blocks of 256 kB that stand for themselves. */
export class LZ4F_cctx { waiting = new Uint8Array(BLOCK); used = 0; }

function le32(b: Uint8Array, o: number, v: number): number { b[o] = v; b[o + 1] = v >> 8; b[o + 2] = v >> 16; b[o + 3] = v >>> 24; return o + 4; }
/** One block with its size in front; the top bit marks one that is stored as it is. */
function putBlock(b: Uint8Array, o: number, from: Uint8Array, n: number): number {
  const size = packBlock(from, 0, n, b, o + 4, n - 1); if (size > 0) { le32(b, o, size); return o + 4 + size; }
  le32(b, o, n | 0x80000000); b.set(from.subarray(0, n), o + 4); return o + 4 + n;
}
const NO_ROOM = -11;
export function LZ4F_isError(code: number): number { return code < 0 ? 1 : 0; }
export function LZ4F_getErrorName(code: number): Ptr { return cstr(code === NO_ROOM ? 'ERROR_dstMaxSize_tooSmall' : 'ERROR_GENERIC'); }
/** Enough for a block that waits, the new bytes and the end of the file. */
export function LZ4F_compressBound(size: number, _prefs: LZ4F_preferences_t): number { return BLOCK + size + 4 * (Math.trunc(size / BLOCK) + 2) + 8; }
export function LZ4F_createCompressionContext(ctx: any, _version: number): number { ctx[0] = new LZ4F_cctx(); return 0; }
export function LZ4F_freeCompressionContext(_ctx: LZ4F_cctx): number { return 0; }
export function LZ4F_compressBegin(ctx: LZ4F_cctx, dst: Ptr, room: number, _prefs: LZ4F_preferences_t): number {
  if (room < 7) return NO_ROOM; const b = dst.$m.u8, o = dst.$o; ctx.used = 0; le32(b, o, 0x184d2204);
  b[o + 4] = 0x60; b[o + 5] = 5 << 4; b[o + 6] = headerHash(b.slice(o + 4, o + 6)) >> 8; return 7;
}
export function LZ4F_compressUpdate(ctx: LZ4F_cctx, dst: Ptr, room: number, src: Ptr, size: number, _options: any): number {
  if (room < LZ4F_compressBound(size, null as any)) return NO_ROOM;
  const b = dst.$m.u8, from = src.$m.u8.subarray(src.$o, src.$o + size); let o = dst.$o;
  for (let i = 0; i < size;) {
    const n = Math.min(size - i, BLOCK - ctx.used); ctx.waiting.set(from.subarray(i, i + n), ctx.used); i += n; ctx.used += n;
    if (ctx.used === BLOCK) { o = putBlock(b, o, ctx.waiting, BLOCK); ctx.used = 0; }
  }
  return o - dst.$o;
}
export function LZ4F_compressEnd(ctx: LZ4F_cctx, dst: Ptr, room: number, _options: any): number {
  if (room < LZ4F_compressBound(0, null as any)) return NO_ROOM;
  let o = dst.$o; if (ctx.used > 0) o = putBlock(dst.$m.u8, o, ctx.waiting, ctx.used); ctx.used = 0; return le32(dst.$m.u8, o, 0) - dst.$o;
}

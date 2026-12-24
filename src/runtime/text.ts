// Whole numbers as decimal text, written straight into bytes.
import { Ptr } from './c.ts';
import type { StringInfoData } from '../include/lib/stringinfo.ts';
import { enlargeStringInfo } from '../common/stringinfo.ts';

/** How many digits a number of up to 32 bits has. */
const digits = (v: number): number => (v < 10000 ? (v < 100 ? (v < 10 ? 1 : 2) : v < 1000 ? 3 : 4) : v < 100000000 ? (v < 1000000 ? (v < 100000 ? 5 : 6) : v < 10000000 ? 7 : 8) : v < 1000000000 ? 9 : 10);
/** Writes the last n digits of a number of up to 32 bits. */
function fill(u: Uint8Array, o: number, v: number, n: number): number { for (let i = o + n - 1; i >= o; i--) { const q = (v / 10) >>> 0; u[i] = 48 + v - q * 10; v = q; } return o + n; }
/** Writes a number from 0 to 2^53. */
function put(u: Uint8Array, o: number, v: number): number { if (v <= 4294967295) return fill(u, o, v, digits(v)); const hi = Math.floor(v / 1e9); return fill(u, fill(u, o, hi, digits(hi)), v - hi * 1e9, 9); }
function putBig(u: Uint8Array, o: number, v: bigint): number { if (v < 9007199254740992n) return put(u, o, Number(v)); const hi = v / 1000000000n; return fill(u, putBig(u, o, hi), Number(v - hi * 1000000000n), 9); }

/** Converts an unsigned 32-bit number into text that is not ended by a zero. Returns the length. */
export function pg_ultoa_n(value: number, a: Ptr): number { return put(a.$m.u8, a.$o, value) - a.$o; }
export function pg_ltoa(value: number, a: Ptr): number { const u = a.$m.u8; let o = a.$o; if (value < 0) { u[o++] = 45; value = -value; } o = put(u, o, value); u[o] = 0; return o - a.$o; }
export function pg_ulltoa_n(value: bigint, a: Ptr): number { return putBig(a.$m.u8, a.$o, value) - a.$o; }
export function pg_lltoa(value: bigint, a: Ptr): number { const u = a.$m.u8; let o = a.$o; if (value < 0n) { u[o++] = 45; value = -value; } o = putBig(u, o, value); u[o] = 0; return o - a.$o; }

/** Appends a number as text with its length in front, the way pq_sendcountedtext() does. */
export function pq_sendnumber(buf: StringInfoData, v: number): void {
  enlargeStringInfo(buf, 15); const m = buf.data.$m, at = buf.data.$o + buf.len; let o = at + 4; if (v < 0) { m.u8[o++] = 45; v = -v; }
  o = put(m.u8, o, v); m.dv.setInt32(at, o - at - 4); buf.len += o - at;
}
/** Writes a string of ASCII characters; the result is its length. */
export function writeAscii(p: Ptr, s: string): number { const u = p.$m.u8, o = p.$o, n = s.length; for (let i = 0; i < n; i++) u[o + i] = s.charCodeAt(i); return n; }
const HEX = '0123456789abcdef', DIGIT = new Uint8Array(16), VALUE = new Int8Array(256).fill(-1);
for (let i = 0; i < 16; i++) { DIGIT[i] = HEX.charCodeAt(i); VALUE[HEX.charCodeAt(i)] = i; VALUE[HEX.toUpperCase().charCodeAt(i)] = i; }
export function writeHex(src: Ptr, n: number, dst: Ptr): void { const a = src.$m.u8, b = dst.$m.u8; let i = src.$o, o = dst.$o; for (const end = i + n; i < end; i++) { const v = a[i]; b[o] = DIGIT[v >> 4]; b[o + 1] = DIGIT[v & 15]; o += 2; } }
/** Reads pairs of hex digits: false if there is anything else. */
export function readHex(src: Ptr, n: number, dst: Ptr): boolean {
  if ((n & 1) !== 0) return false; const a = src.$m.u8, b = dst.$m.u8; let i = src.$o, o = dst.$o;
  for (const end = i + n; i < end; i += 2) { const v = (VALUE[a[i]] << 4) | VALUE[a[i + 1]]; if (v < 0) return false; b[o++] = v; }
  return true;
}

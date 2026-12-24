// numeric values as they lie in a tuple. Values of a common size take a short path here: their digits form one whole
// number that a double holds exactly. Every function returns null (or NaN) when a value needs the general code.
import type { Mem, Ptr } from './c.ts';
import { Ptr as Bytes } from './c.ts';
import { palloc } from './memory.ts';
import type { NumericData, NumericSumAccum, NumericVar } from '../backend/utils/adt/numeric.ts';

const BASE = 10000, NEGATIVE = 0x4000, LIMIT = 4.5e15; // two numbers up to the limit have an exact sum
const TEN = Array.from({ length: 23 }, (_, i) => Number(`1e${i}`));

// the header after the length word: sign, scale and weight share 16 bits in the short form
const short = (h: number): boolean => (h & 0x8000) !== 0;
const special = (h: number): boolean => (h & 0xc000) === 0xc000;
const weightOf = (m: Mem, o: number, h: number): number => (short(h) ? ((h & 0x40) !== 0 ? -64 : 0) | (h & 0x3f) : m.getI16(o + 6));
export const scaleOf = (h: number): number => (short(h) ? (h & 0x1f80) >> 7 : h & 0x3fff);
const signOf = (h: number): number => ((short(h) ? h & 0x2000 : h & 0x4000) !== 0 ? NEGATIVE : 0);
const digitsAt = (o: number, h: number): number => o + (short(h) ? 6 : 8);
const countOf = (m: Mem, o: number, h: number): number => ((m.getU32(o) >>> 2) - (short(h) ? 6 : 8)) >> 1;

/** The digits as one whole number, or NaN. */
function whole(m: Mem, at: number, n: number): number {
  if (n > 4) return NaN; const dv = m.dv; let v = 0; for (let i = 0; i < n; i++) v = v * BASE + dv.getInt16(at + 2 * i, true);
  return v < LIMIT ? v : NaN;
}
/** v * 10000^e with a sign and a display scale as a value of its own, or null. */
function build(v: number, e: number, negative: boolean, scale: number): any {
  if (!(v < 9e15) || scale > 63) return null;
  let n = 0, weight = 0, a = 0, b = 0, c = 0, d = 0;
  if (v > 0) {
    let q = Math.floor(v / BASE); d = v - q * BASE;
    while (d === 0) { v = q; e++; q = Math.floor(v / BASE); d = v - q * BASE; }
    n = 1; if (q > 0) { n = 2; const r = Math.floor(q / BASE); c = q - r * BASE; if (r > 0) { n = 3; a = Math.floor(r / BASE); b = r - a * BASE; if (a > 0) n = 4; } }
    weight = e + n - 1; if (weight > 63 || weight < -64) return null;
  } else negative = false;
  const p = palloc(6 + 2 * n), dv = p.$m.dv, o = p.$o; let at = o + 6;
  dv.setUint32(o, (6 + 2 * n) << 2, true); dv.setUint16(o + 4, 0x8000 | (negative ? 0x2000 : 0) | (scale << 7) | (weight & 0x7f), true);
  if (n > 3) { dv.setInt16(at, a, true); at += 2; } if (n > 2) { dv.setInt16(at, b, true); at += 2; } if (n > 1) { dv.setInt16(at, c, true); at += 2; } if (n > 0) dv.setInt16(at, d, true);
  return p;
}

/** num1 + num2, or num1 - num2. */
export function shortSum(num1: Ptr, num2: Ptr, minus: boolean): any {
  const m1 = num1.$m, o1 = num1.$o, h1 = m1.getU16(o1 + 4), m2 = num2.$m, o2 = num2.$o, h2 = m2.getU16(o2 + 4); if (special(h1) || special(h2)) return null;
  const n1 = countOf(m1, o1, h1), n2 = countOf(m2, o2, h2); let v1 = whole(m1, digitsAt(o1, h1), n1), v2 = whole(m2, digitsAt(o2, h2), n2);
  let e1 = n1 === 0 ? 0 : weightOf(m1, o1, h1) - n1 + 1, e2 = n2 === 0 ? e1 : weightOf(m2, o2, h2) - n2 + 1; if (n1 === 0) e1 = e2;
  const shift = Math.abs(e1 - e2); if (shift > 3) return null;
  if (e1 > e2) { v1 *= TEN[4 * shift]; e1 = e2; } else if (e2 > e1) v2 *= TEN[4 * shift];
  if (!(v1 < LIMIT && v2 < LIMIT)) return null;
  const r = (signOf(h1) !== 0 ? -v1 : v1) + ((signOf(h2) !== 0) !== minus ? -v2 : v2), s1 = scaleOf(h1), s2 = scaleOf(h2);
  return build(Math.abs(r), e1, r < 0, s1 > s2 ? s1 : s2);
}
export function shortProduct(num1: Ptr, num2: Ptr): any {
  const m1 = num1.$m, o1 = num1.$o, h1 = m1.getU16(o1 + 4), m2 = num2.$m, o2 = num2.$o, h2 = m2.getU16(o2 + 4); if (special(h1) || special(h2)) return null;
  const n1 = countOf(m1, o1, h1), n2 = countOf(m2, o2, h2), v = whole(m1, digitsAt(o1, h1), n1) * whole(m2, digitsAt(o2, h2), n2);
  return build(v, v === 0 ? 0 : weightOf(m1, o1, h1) - n1 + 1 + weightOf(m2, o2, h2) - n2 + 1, signOf(h1) !== signOf(h2), scaleOf(h1) + scaleOf(h2));
}
/** val / 10^log, where log is not negative. */
export function shortQuotient(val: bigint, log: number): any {
  if (log > 12 || log < 0) return null; const x = Number(val), v = Math.abs(x); if (!Number.isSafeInteger(x)) return null;
  const pad = (4 - (log & 3)) & 3, e = -((log + 3) >> 2), p = v * TEN[pad]; if (p < 9e15) return build(p, e, x < 0, log);
  // too long for one number: the part before the point and the part behind it
  const rem = v % TEN[log], q = (v - rem) / TEN[log]; if (rem === 0) return build(q, 0, x < 0, log);
  const head: number[] = []; for (let r = q; r > 0; r = Math.floor(r / BASE)) head.unshift(r % BASE);
  const tail: number[] = []; for (let r = rem * TEN[pad], i = 0; i < -e; i++, r = Math.floor(r / BASE)) tail.unshift(r % BASE);
  const all = head.concat(tail); let weight = head.length - 1; while (all[0] === 0) { all.shift(); weight--; } while (all[all.length - 1] === 0) all.pop();
  const n = all.length, r = palloc(6 + 2 * n), dv = r.$m.dv, o = r.$o; dv.setUint32(o, (6 + 2 * n) << 2, true);
  dv.setUint16(o + 4, 0x8000 | (x < 0 ? 0x2000 : 0) | (log << 7) | (weight & 0x7f), true); for (let i = 0; i < n; i++) dv.setInt16(o + 6 + 2 * i, all[i], true);
  return r;
}
/** The value rounded to a precision and scale, half away from zero. */
export function shortRound(num: Ptr, precision: number, scale: number): any {
  const m = num.$m, o = num.$o, h = m.getU16(o + 4), n = countOf(m, o, h); if (special(h) || scale < 0 || scale > 15) return null;
  let v = whole(m, digitsAt(o, h), n); const e = n === 0 ? 0 : weightOf(m, o, h) - n + 1; if (e < -5) return null;
  return fit(e >= 0 ? v * TEN[Math.min(4 * e, 22)] : v, e >= 0 ? 0 : -4 * e, signOf(h) !== 0, precision, scale);
}
/** v / 10^have, rounded to a scale. */
function fit(v: number, have: number, negative: boolean, precision: number, scale: number): any {
  if (have > scale) { const p = TEN[have - scale], rem = v % p; v = (v - rem) / p; if (rem * 2 >= p) v++; } else v *= TEN[scale - have];
  if (!(v < LIMIT) || (precision < 16 && v >= TEN[precision])) return null; const pad = (4 - (scale & 3)) & 3;
  return build(v * TEN[pad], -((scale + 3) >> 2), negative, scale);
}
/** A plain decimal number in a string, for a column with this typmod, or null. */
export function shortParse(str: Ptr, typmod: number): any {
  const u = str.$m.u8; let p = str.$o, c = u[p], v = 0, n = 0, scale = 0; const negative = c === 45; if (negative) c = u[++p];
  while (c >= 48 && c <= 57) { v = v * 10 + c - 48; n++; c = u[++p]; }
  if (c === 46) { c = u[++p]; while (c >= 48 && c <= 57) { v = v * 10 + c - 48; n++; scale++; c = u[++p]; } }
  if (c !== 0 || n === 0 || n > 15) return null; if (typmod < 4) { const pad = (4 - (scale & 3)) & 3; return build(v * TEN[pad], -((scale + 3) >> 2), negative, scale); }
  const t = typmod - 4, to = ((t & 0x7ff) ^ 1024) - 1024; return to < 0 || to > 15 ? null : fit(v, scale, negative, (t >> 16) & 0xffff, to);
}
/** The value as a double: one exact number times or by an exact power of ten rounds once, like strtod(). */
export function shortDouble(num: Ptr): number {
  const m = num.$m, o = num.$o, h = m.getU16(o + 4); if (special(h)) return NaN; const n = countOf(m, o, h); if (n === 0) return 0;
  const v = whole(m, digitsAt(o, h), n), e = 4 * (weightOf(m, o, h) - n + 1); if (e > 22 || e < -22) return NaN;
  const r = e < 0 ? v / TEN[-e] : v * TEN[e]; return signOf(h) !== 0 ? -r : r;
}
/** The nearest whole number, or NaN. */
export function shortInteger(num: Ptr): number {
  const m = num.$m, o = num.$o, h = m.getU16(o + 4); if (special(h)) return NaN; const n = countOf(m, o, h); if (n === 0) return 0;
  let v = whole(m, digitsAt(o, h), n); const e = 4 * (weightOf(m, o, h) - n + 1);
  if (e < -22 || e > 12) return NaN; if (e < 0) { const p = TEN[-e], rem = v % p; v = (v - rem) / p; if (rem * 2 >= p) v++; } else v *= TEN[e];
  return v < LIMIT ? (v !== 0 && signOf(h) !== 0 ? -v : v) : NaN;
}

/** cmp_var_common() on two values that are not special. */
export function compareNumerics(num1: Ptr, num2: Ptr): number {
  const m1 = num1.$m, o1 = num1.$o, h1 = m1.getU16(o1 + 4), m2 = num2.$m, o2 = num2.$o, h2 = m2.getU16(o2 + 4), n1 = countOf(m1, o1, h1), n2 = countOf(m2, o2, h2), neg1 = signOf(h1) !== 0, neg2 = signOf(h2) !== 0;
  if (n1 === 0) return n2 === 0 ? 0 : neg2 ? 1 : -1; if (n2 === 0) return neg1 ? -1 : 1; if (neg1 !== neg2) return neg1 ? -1 : 1;
  const more = neg1 ? -1 : 1, a = m1.dv, b = m2.dv, p1 = digitsAt(o1, h1), p2 = digitsAt(o2, h2); let w1 = weightOf(m1, o1, h1), w2 = weightOf(m2, o2, h2), i = 0, j = 0;
  while (w1 > w2 && i < n1) { if (a.getInt16(p1 + 2 * i++, true) !== 0) return more; w1--; }
  while (w2 > w1 && j < n2) { if (b.getInt16(p2 + 2 * j++, true) !== 0) return -more; w2--; }
  if (w1 === w2) while (i < n1 && j < n2) { const d = a.getInt16(p1 + 2 * i++, true) - b.getInt16(p2 + 2 * j++, true); if (d !== 0) return d > 0 ? more : -more; }
  while (i < n1) if (a.getInt16(p1 + 2 * i++, true) !== 0) return more;
  while (j < n2) if (b.getInt16(p2 + 2 * j++, true) !== 0) return -more;
  return 0;
}
/** The digits without the zeros at both ends, for hash functions: they and the weight of the first one, or null for zero. */
export function hashedDigits(num: Ptr): { digits: Ptr; length: number; weight: number } | null {
  const m = num.$m, o = num.$o, h = m.getU16(o + 4), at = digitsAt(o, h), n = countOf(m, o, h); let i = 0, j = n;
  while (i < n && m.getI16(at + 2 * i) === 0) i++; if (i === n) return null; while (m.getI16(at + 2 * j - 2) === 0) j--;
  return { digits: new Bytes(m, at + 2 * i), length: 2 * (j - i), weight: weightOf(m, o, h) - i };
}

/** Takes a value apart. The digits are a copy, with room for one more in front if `spare` is 1. */
export function loadVar(num: Ptr, dest: NumericVar, spare: number): void {
  const m = num.$m, o = num.$o, h = m.getU16(o + 4), at = digitsAt(o, h), n = countOf(m, o, h), d = new Int16Array(n + spare), dv = m.dv;
  for (let i = 0; i < n; i++) d[i + spare] = dv.getInt16(at + 2 * i, true);
  dest.ndigits = n; dest.weight = weightOf(m, o, h); dest.sign = special(h) ? h & 0xf000 : signOf(h); dest.dscale = scaleOf(h); dest.digits$ = d; dest.digits = spare; dest.buf = spare !== 0 ? d : null;
}
/** Puts n digits together with the rest of a value that is in range. */
export function storeVar(digits: any, at: number, n: number, weight: number, negative: boolean, dscale: number): any {
  const fits = dscale <= 63 && weight <= 63 && weight >= -64, size = (fits ? 6 : 8) + 2 * n, p = palloc(size), dv = p.$m.dv, o = p.$o; dv.setUint32(o, size << 2, true);
  if (fits) dv.setUint16(o + 4, 0x8000 | (negative ? 0x2000 : 0) | (dscale << 7) | (weight & 0x7f), true); else { dv.setUint16(o + 4, (negative ? NEGATIVE : 0) | (dscale & 0x3fff), true); dv.setInt16(o + 6, weight, true); }
  const to = o + (fits ? 6 : 8); for (let i = 0; i < n; i++) dv.setInt16(to + 2 * i, digits[at + i], true);
  return p;
}
/** A whole number as a variable: false if it is too long for a double. */
export function integerVar(val: bigint, dest: NumericVar): boolean {
  const x = Number(val); if (!Number.isSafeInteger(x)) return false; const d = new Int16Array(6); let i = 6;
  for (let v = Math.abs(x); v > 0; ) { const q = Math.floor(v / BASE); d[--i] = v - q * BASE; v = q; }
  dest.buf = d; dest.digits$ = d; dest.digits = i; dest.ndigits = 6 - i; dest.weight = i === 6 ? 0 : 5 - i; dest.sign = x < 0 ? NEGATIVE : 0; dest.dscale = 0; return true;
}
/** accum_sum_add() for a value that fits into the digits the sum has already: false if it does not. */
export function addToSum(accum: NumericSumAccum, num: Ptr): boolean {
  const m = num.$m, o = num.$o, h = m.getU16(o + 4), n = countOf(m, o, h), weight = weightOf(m, o, h), i = accum.weight - weight;
  if (accum.num_uncarried === BASE - 1 || !accum.have_carry_space || i < 1 || i + n > accum.ndigits || scaleOf(h) > accum.dscale) return false;
  const to = signOf(h) === 0 ? accum.pos_digits : accum.neg_digits, dv = m.dv, at = digitsAt(o, h); for (let k = 0; k < n; k++) to[i + k] += dv.getInt16(at + 2 * k, true);
  accum.num_uncarried++; return true;
}

/** Four characters for each digit, as the 32-bit number that writes them. */
const QUAD = new Uint32Array(BASE); for (let i = 0; i < BASE; i++) QUAD[i] = 0x30303030 + Math.floor(i / 1000) + ((Math.floor(i / 100) % 10) << 8) + ((Math.floor(i / 10) % 10) << 16) + ((i % 10) * 2 ** 24);
/** get_str_from_var() */
export function writeNumeric(var_: NumericVar): any {
  const { digits$, digits, ndigits, weight, dscale } = var_, str = palloc((weight < 0 ? 1 : (weight + 1) * 4) + dscale + 7), m: Mem = str.$m, dv = m.dv; let p: number = str.$o, d = 0; const at = (i: number): number => (i >= 0 && i < ndigits ? digits$[digits + i] : 0);
  if (var_.sign === NEGATIVE) m.u8[p++] = 45;
  if (weight < 0) { d = weight + 1; m.u8[p++] = 48; } else {
    const first = at(0); let skip = first >= 1000 ? 0 : first >= 100 ? 1 : first >= 10 ? 2 : 3; for (const w = QUAD[first]; skip < 4; skip++) m.u8[p++] = w >>> (8 * skip);
    for (d = 1; d <= weight; d++, p += 4) dv.setUint32(p, QUAD[at(d)], true);
  }
  if (dscale > 0) { m.u8[p++] = 46; const end = p + dscale; for (; p < end; d++, p += 4) dv.setUint32(p, QUAD[at(d)], true); p = end; }
  m.u8[p] = 0; return str;
}

// The C library functions the server uses: strings, characters, numbers, math.
// Text is bytes throughout; the locale is always "C" at this level.
import { $, Mem, Ptr, newBytes, cstring, latin1, memcpy, cstr, type Arr } from './c.ts';

// ---------------------------------------------------------------- strings

export function strlen(s: any): number { const u: Uint8Array = s.$m.u8, o = s.$o; let e = o; while (u[e] !== 0 && e < u.length) e++; return e - o; }
export function strnlen(s: Ptr, n: number): number { const u = s.$m.u8, o = s.$o; let i = 0; while (i < n && u[o + i] !== 0) i++; return i; }
export function strcmp(a: Ptr, b: Ptr): number { const u = a.$m.u8, v = b.$m.u8; let i = a.$o, j = b.$o; for (;; i++, j++) { const c = u[i], d = v[j]; if (c !== d) return c - d; if (c === 0 || c === undefined) return 0; } }
export function strncmp(a: Ptr, b: Ptr, n: number): number { const u = a.$m.u8, v = b.$m.u8; let i = a.$o, j = b.$o; for (const e = i + n; i < e; i++, j++) { const c = u[i], d = v[j]; if (c !== d) return c - d; if (c === 0) return 0; } return 0; }
export function strcpy(d: Ptr, s: Ptr): Ptr { memcpy(d, s, strlen(s) + 1); return d; }
export function strncpy(d: Ptr, s: Ptr, n: number): Ptr { const l = strnlen(s, n); memcpy(d, s, l); d.$m.u8.fill(0, d.$o + l, d.$o + n); return d; }
export function strcat(d: Ptr, s: Ptr): Ptr { memcpy(d.$add(strlen(d)), s, strlen(s) + 1); return d; }
export function strncat(d: Ptr, s: Ptr, n: number): Ptr { const at = d.$add(strlen(d)), l = strnlen(s, n); memcpy(at, s, l); at.$m.u8[at.$o + l] = 0; return d; }
export function strlcpy(d: Ptr, s: Ptr, size: number): number { const l = strlen(s); if (size > 0) { const n = Math.min(l, size - 1); memcpy(d, s, n); d.$m.u8[d.$o + n] = 0; } return l; }
export function strlcat(d: Ptr, s: Ptr, size: number): number { const l = strnlen(d, size); return l === size ? l + strlen(s) : l + strlcpy(d.$add(l), s, size - l); }
export function strchr(s: Ptr, c: number): Ptr { const u = s.$m.u8; c &= 255; for (let i = s.$o; ; i++) { if (u[i] === c) return new Ptr(s.$m, i); if (u[i] === 0 || i >= u.length) return null; } }
export function strrchr(s: Ptr, c: number): Ptr { const u = s.$m.u8; c &= 255; let at = -1; for (let i = s.$o; ; i++) { if (u[i] === c) at = i; if (u[i] === 0) return at < 0 ? null : new Ptr(s.$m, at); } }
export function strstr(h: Ptr, n: Ptr): Ptr { const len = strlen(n); if (len === 0) return h; const end = h.$o + strlen(h) - len; const u = h.$m.u8, v = n.$m.u8; outer: for (let i = h.$o; i <= end; i++) { for (let j = 0; j < len; j++) if (u[i + j] !== v[n.$o + j]) continue outer; return new Ptr(h.$m, i); } return null; }
export function memchr(s: Ptr, c: number, n: number): Ptr { const u = s.$m.u8; c &= 255; for (let i = s.$o, e = i + n; i < e; i++) if (u[i] === c) return new Ptr(s.$m, i); return null; }
const has = (set: Ptr, c: number): boolean => { const u = set.$m.u8; for (let i = set.$o; u[i] !== 0; i++) if (u[i] === c) return true; return false; };
export function strspn(s: Ptr, set: Ptr): number { const u = s.$m.u8; let i = s.$o; while (u[i] !== 0 && has(set, u[i])) i++; return i - s.$o; }
export function strcspn(s: Ptr, set: Ptr): number { const u = s.$m.u8; let i = s.$o; while (u[i] !== 0 && !has(set, u[i])) i++; return i - s.$o; }
export function strpbrk(s: Ptr, set: Ptr): Ptr { const n = strcspn(s, set); return s.$m.u8[s.$o + n] === 0 ? null : s.$add(n); }
export function strsep(sp: Arr<Ptr>, delim: Ptr): Ptr { const s = sp[0]; if (s === null) return null; const n = strcspn(s, delim); if (s.$m.u8[s.$o + n] === 0) sp[0] = null; else { s.$m.u8[s.$o + n] = 0; sp[0] = s.$add(n + 1); } return s; }
export function strtok_r(s: Ptr, delim: Ptr, save: Arr<Ptr>): Ptr { let p = s ?? save[0]; if (p === null) return null; p = p.$add(strspn(p, delim)); if (p.$m.u8[p.$o] === 0) { save[0] = null; return null; } const n = strcspn(p, delim); if (p.$m.u8[p.$o + n] === 0) save[0] = null; else { p.$m.u8[p.$o + n] = 0; save[0] = p.$add(n + 1); } return p; }
export function strdup(s: Ptr): Ptr { const n = strlen(s) + 1; return memcpy(newBytes(n), s, n); }
export function malloc(n: number): any { return newBytes(n); }
export function free(_p: any): void {}
export function realloc(p: Ptr, n: number): Ptr { const q = newBytes(n); if (p) memcpy(q, p, Math.min(n, p.$m.u8.length - p.$o)); return q; }
export function timingsafe_bcmp(a: Ptr, b: Ptr, n: number): number { let d = 0; for (let i = 0; i < n; i++) d |= a.$u8(i) ^ b.$u8(i); return d; }

/** Copy text and change the case of the 26 letters from `from` on. False when there is more than ASCII in it. */
export function asciiCase(d: Ptr, s: Ptr, n: number, from: number): boolean {
  const u = s.$m.u8, v = d.$m.u8, i = s.$o, j = d.$o; for (let k = 0; k < n; k++) { const c = u[i + k]; if (c > 127) return false; v[j + k] = c - from >>> 0 < 26 ? c ^ 32 : c; } v[j + n] = 0; return true;
}

// ---------------------------------------------------------------- characters

const ctype = new Uint16Array(256);
for (let c = 0; c < 128; c++) {
  const up = c >= 65 && c <= 90, lo = c >= 97 && c <= 122, di = c >= 48 && c <= 57, print = c >= 32 && c < 127, graph = c > 32 && c < 127, alnum = up || lo || di;
  ctype[c] = (up ? 256 : 0) | (lo ? 512 : 0) | (up || lo ? 1024 : 0) | (di ? 2048 : 0) | (di || (c >= 65 && c <= 70) || (c >= 97 && c <= 102) ? 4096 : 0) | (c === 32 || (c >= 9 && c <= 13) ? 8192 : 0) | (print ? 16384 : 0) | (graph ? 32768 : 0) | (c === 32 || c === 9 ? 1 : 0) | (c < 32 || c === 127 ? 2 : 0) | (graph && !alnum ? 4 : 0) | (alnum ? 8 : 0);
}
const ctypeRef = [ctype];
export function __ctype_b_loc(): any { return ctypeRef; }
export function tolower(c: number): number { return c >= 65 && c <= 90 ? c + 32 : c; }
export function toupper(c: number): number { return c >= 97 && c <= 122 ? c - 32 : c; }

// ---------------------------------------------------------------- numbers

export let errno = 0;
export function set_errno(v: number): number { return (errno = v); }
const ERANGE = 34;

function skipSpace(u: Uint8Array, i: number): number { while (u[i] === 32 || (u[i] >= 9 && u[i] <= 13)) i++; return i; }
const digit = (c: number): number => (c >= 48 && c <= 57 ? c - 48 : c >= 97 && c <= 122 ? c - 87 : c >= 65 && c <= 90 ? c - 55 : 99);
function parseInteger(s: Ptr, end: Arr<Ptr> | null, base: number): bigint | null {
  const u = s.$m.u8; let i = skipSpace(u, s.$o); let neg = false; if (u[i] === 45 || u[i] === 43) neg = u[i++] === 45;
  if ((base === 0 || base === 16) && u[i] === 48 && (u[i + 1] | 32) === 120 && digit(u[i + 2]) < 16) { i += 2; base = 16; } else if ((base === 0 || base === 2) && u[i] === 48 && (u[i + 1] | 32) === 98 && digit(u[i + 2]) < 2) { i += 2; base = 2; } else if (base === 0) base = u[i] === 48 ? 8 : 10;
  const from = i; let small = 0, big = 0n, n = 0; const B = BigInt(base);
  for (let d; (d = digit(u[i])) < base; i++, n++) { if (n < 9) small = small * base + d; else { if (n === 9) big = BigInt(small); big = big * B + BigInt(d); } }
  if (end) end[0] = i === from ? s : new Ptr(s.$m, i);
  if (i === from) return null; const v = n > 9 ? big : BigInt(small); return neg ? -v : v;
}
const MAX = 9223372036854775807n, MIN = -9223372036854775808n;
/** strtol for `long` results held as plain numbers. */
export function strtol(s: Ptr, end: Arr<Ptr>, base: number): number { const v = parseInteger(s, end, base); if (v === null) return 0; if (v > MAX) { errno = ERANGE; return Number(MAX); } if (v < MIN) { errno = ERANGE; return Number(MIN); } return Number(v); }
export function strtoul(s: Ptr, end: Arr<Ptr>, base: number): number { const v = parseInteger(s, end, base); if (v === null) return 0; if (v > 18446744073709551615n || v < -18446744073709551615n) { errno = ERANGE; return 18446744073709551615; } return Number(BigInt.asUintN(64, v)); }
export function strtoll(s: Ptr, end: Arr<Ptr>, base: number): bigint { const v = parseInteger(s, end, base); if (v === null) return 0n; if (v > MAX) { errno = ERANGE; return MAX; } if (v < MIN) { errno = ERANGE; return MIN; } return v; }
export function strtoull(s: Ptr, end: Arr<Ptr>, base: number): bigint { const v = parseInteger(s, end, base); if (v === null) return 0n; if (v > 18446744073709551615n || v < -18446744073709551615n) { errno = ERANGE; return 18446744073709551615n; } return BigInt.asUintN(64, v); }
export function atoi(s: Ptr): number { return Number(BigInt.asIntN(32, parseInteger(s, null, 10) ?? 0n)); }
export function atol(s: Ptr): number { return strtol(s, null, 10); }

const FLOAT = /^[+-]?(?:\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|inf(?:inity)?|nan(?:\(\w*\))?|0x[\da-f]+(?:\.[\da-f]*)?(?:p[+-]?\d+)?)/i;
function parseFloatAt(s: Ptr, end: Arr<Ptr> | null, single: boolean): number {
  const u = s.$m.u8; const i = skipSpace(u, s.$o); let e = i; while (e < u.length && e - i < 1200 && ((u[e] >= 43 && u[e] <= 57 && u[e] !== 44 && u[e] !== 47) || (u[e] | 32) >= 97 && (u[e] | 32) <= 122 || u[e] === 40 || u[e] === 41 || u[e] === 95)) e++;
  const text = latin1(u, i, e); let m = FLOAT.exec(text); if (m && /^[+-]?0$/.test(m[0]) && /^[+-]?0x[\da-f]/i.test(text)) m = /^[+-]?0x[\da-f]+(?:\.[\da-f]*)?(?:p[+-]?\d+)?/i.exec(text); if (!m) { if (end) end[0] = s; return 0; }
  if (end) end[0] = new Ptr(s.$m, i + m[0].length);
  const t = m[0].toLowerCase(); const neg = t[0] === '-'; const b = t.replace(/^[+-]/, ''); let v: number;
  if (b.startsWith('inf')) return neg ? -Infinity : Infinity; if (b.startsWith('nan')) return NaN;
  if (b.startsWith('0x')) { const h = /^0x([\da-f]+)(?:\.([\da-f]*))?(?:p([+-]?\d+))?/.exec(b)!; v = parseInt(h[1] + (h[2] ?? ''), 16) * 2 ** (Number(h[3] ?? 0) - 4 * (h[2]?.length ?? 0)); } else v = Number(b);
  let zero = v === 0 && /[1-9]/.test(b.replace(/e.*/, ''));
  if (single) { const f = roundToSingle(b, v); if (!Number.isFinite(f) && Number.isFinite(v)) { errno = ERANGE; return neg ? -Infinity : Infinity; } if ((f === 0 && v !== 0) || (Math.abs(f) < 1.1754943508222875e-38 && f !== 0 && f !== v)) { errno = ERANGE; } v = f; }
  else if (Math.abs(v) < 2.2250738585072014e-308 && v !== 0) errno = ERANGE;
  if (v === Infinity || zero) errno = ERANGE;
  return neg ? -v : v;
}
/** Decimal text straight to float4, without rounding twice. */
function roundToSingle(text: string, v: number): number {
  const f = Math.fround(v); if (f === v || !Number.isFinite(f) || text.startsWith('0x')) return f;
  // only a double exactly half way between two singles can go wrong
  const up = f > v ? f : nextSingle(f, 1), down = f > v ? nextSingle(f, -1) : f; if ((up - v) !== (v - down)) return f;
  const exact = compareDecimal(text, v); return exact > 0 ? up : exact < 0 ? down : f;
}
const sb = new Float32Array(1), sbi = new Int32Array(sb.buffer);
function nextSingle(f: number, d: number): number { sb[0] = f; if (f === 0) { sbi[0] = d > 0 ? 1 : 0x80000001 | 0; return sb[0]; } sbi[0] += (f > 0) === (d > 0) ? 1 : -1; return sb[0]; }
/** Compare decimal text with the exact value of a double. */
function compareDecimal(text: string, v: number): number {
  const m = /^(\d*)\.?(\d*)(?:e([+-]?\d+))?$/.exec(text)!; let n = BigInt((m[1] + m[2]) || '0'), e = Number(m[3] ?? 0) - m[2].length;
  let x = 0; let d = v; while (!Number.isInteger(d)) { d *= 2; x++; } let b = BigInt(d); if (e >= 0) n *= 10n ** BigInt(e); else b *= 10n ** BigInt(-e); n <<= BigInt(x); return n > b ? 1 : n < b ? -1 : 0;
}
export function strtod(s: Ptr, end: Arr<Ptr>): number { return parseFloatAt(s, end, false); }
export function strtof(s: Ptr, end: Arr<Ptr>): number { return parseFloatAt(s, end, true); }
export function atof(s: Ptr): number { return parseFloatAt(s, null, false); }

export function abs(x: number): number { return Math.abs(x) | 0; }
export function labs(x: number): number { return Math.abs(x); }
export function llabs(x: bigint): bigint { return x < 0n ? -x : x; }

// ---------------------------------------------------------------- math

export const fabs = Math.abs, fabsf = Math.abs, floor = Math.floor, ceil = Math.ceil, sqrt = Math.sqrt, trunc = Math.trunc;
export const sin = Math.sin, cos = Math.cos, asin = Math.asin, acos = Math.acos, atan = Math.atan, atan2 = Math.atan2, sinh = Math.sinh, cosh = Math.cosh, tanh = Math.tanh, asinh = Math.asinh, acosh = Math.acosh, atanh = Math.atanh, exp = Math.exp, log = Math.log, log10 = Math.log10;
export const tan = Math.tan, cbrt = Math.cbrt;
/** Length of a right triangle's long side, with the rounding error of the plain formula taken out. */
export function hypot(a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Math.abs(a) === Infinity || Math.abs(b) === Infinity ? Infinity : NaN;
  a = Math.abs(a); b = Math.abs(b);
  const x = a < b ? b : a, y = a < b ? a : b;
  if (y <= x * 2 ** -54) return x + y;
  if (x > 2 ** 511) return longSide(x * 2 ** -600, y * 2 ** -600) * 2 ** 600;
  if (y < 2 ** -459) return longSide(x * 2 ** 600, y * 2 ** 600) * 2 ** -600;
  return longSide(x, y);
}
function longSide(x: number, y: number): number {
  const h = Math.sqrt(x * x + y * y);
  if (h <= 2 * y) { const d = h - y; return h - (x * (2 * d - x) + (d - 2 * (x - y)) * d) / (2 * h); }
  const d = h - x; return h - (2 * d * (x - 2 * y) + ((4 * d - y) * y + d * d)) / (2 * h);
}
export function fmod(a: number, b: number): number { return a % b; }
/** Round half to even. */
export function rint(x: number): number { if (!Number.isFinite(x) || Math.abs(x) >= 4503599627370496) return x; const f = Math.floor(x), d = x - f; const r = d < 0.5 ? f : d > 0.5 ? f + 1 : f % 2 === 0 ? f : f + 1; return r === 0 && (x < 0 || Object.is(x, -0)) ? -0 : r; }
export function pow(x: number, y: number): number {
  if (x === 1 || y === 0) return 1; if (x === -1 && !Number.isFinite(y) && !Number.isNaN(y)) return 1;
  const r = Math.pow(x, y); if (Number.isNaN(r) && !Number.isNaN(x) && !Number.isNaN(y)) errno = 33; else if ((!Number.isFinite(r) && Number.isFinite(x) && Number.isFinite(y)) || (r === 0 && x !== 0 && Number.isFinite(x) && Number.isFinite(y))) errno = ERANGE; return r;
}
export function ldexp(x: number, e: number): number { if (e > 1000) return x * 2 ** 1000 * 2 ** (e - 1000); if (e < -1000) return x * 2 ** -1000 * 2 ** (e + 1000); return x * 2 ** e; }
const D = new DataView(new ArrayBuffer(8));
export function frexp(x: number, e: Arr<number>): number { if (x === 0 || !Number.isFinite(x)) { e[0] = 0; return x; } let k = 0; if (Math.abs(x) < 2.2250738585072014e-308) { x *= 2 ** 64; k = -64; } D.setFloat64(0, x); const hi = D.getUint32(0); e[0] = ((hi >>> 20) & 0x7ff) - 1022 + k; D.setUint32(0, ((hi & 0x800fffff) | 0x3fe00000) >>> 0); return D.getFloat64(0); }

// gamma and error functions after the FreeBSD msun and Lanczos formulas
const G = 607 / 128, L = [0.99999999999999709182, 57.156235665862923517, -59.597960355475491248, 14.136097974741747174, -0.49191381609762019978, 0.33994649984811888699e-4, 0.46523628927048575665e-4, -0.98374475304879564677e-4, 0.15808870322491248884e-3, -0.21026444172410488319e-3, 0.21743961811521264320e-3, -0.16431810653676389022e-3, 0.84418223983852743293e-4, -0.26190838401581408670e-4, 0.36899182659531624704e-5];
export function lgamma(x: number): number {
  if (Number.isNaN(x)) return x; if (!Number.isFinite(x)) return Infinity; if (x <= 0 && Number.isInteger(x)) { errno = ERANGE; return Infinity; }
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
  if (x === 1 || x === 2) return 0; if (Number.isInteger(x) && x < 100) { let f = 1; for (let i = 2; i < x; i++) f *= i; return Math.log(f); }
  let s = L[0]; for (let i = 1; i < L.length; i++) s += L[i] / (x - 1 + i); const t = x + G - 0.5; const r = 0.5 * Math.log(2 * Math.PI) + (x - 0.5) * Math.log(t) - t + Math.log(s); if (r === Infinity) errno = ERANGE; return r;
}
export function tgamma(x: number): number {
  if (Number.isNaN(x)) return x; if (x === Infinity) return x; if (x === -Infinity) { errno = 33; return NaN; } if (x === 0) { errno = ERANGE; return Object.is(x, -0) ? -Infinity : Infinity; }
  if (Number.isInteger(x)) { if (x < 0) { errno = 33; return NaN; } if (x > 171) { errno = ERANGE; return Infinity; } let f = 1; for (let i = 2; i < x; i++) f *= i; return f; }
  if (x > 171.7) { errno = ERANGE; return Infinity; } if (x < -184) { errno = ERANGE; return 0; }
  if (x < 0.5) return Math.PI / (Math.sin(Math.PI * x) * tgamma(1 - x));
  let s = L[0]; for (let i = 1; i < L.length; i++) s += L[i] / (x - 1 + i); const t = x + G - 0.5; const h = Math.pow(t, (x - 0.5) / 2); return Math.sqrt(2 * Math.PI) * h * Math.exp(-t) * h * s;
}
const poly = (x: number, c: number[]): number => { let r = 0; for (let i = c.length - 1; i >= 0; i--) r = r * x + c[i]; return r; };
const efx = 1.28379167095512586316e-01, erx = 8.45062911510467529297e-01;
const pp = [1.28379167095512558561e-01, -3.25042107247001499370e-01, -2.84817495755985104766e-02, -5.77027029648944159157e-03, -2.37630166566501626084e-05], qq = [1, 3.97917223959155352819e-01, 6.50222499887672944485e-02, 5.08130628187576562776e-03, 1.32494738004321644526e-04, -3.96022827877536812320e-06];
const pa = [-2.36211856075265944077e-03, 4.14856118683748331666e-01, -3.72207876035701323847e-01, 3.18346619901161753674e-01, -1.10894694282396677476e-01, 3.54783043256182359371e-02, -2.16637559486879084300e-03], qa = [1, 1.06420880400844228286e-01, 5.40397917702171048937e-01, 7.18286544141962662868e-02, 1.26171219808761642112e-01, 1.36370839120290507362e-02, 1.19844998467991074170e-02];
const ra = [-9.86494403484714822705e-03, -6.93858572707181764372e-01, -1.05586262253232909814e+01, -6.23753324503260060396e+01, -1.62396669462573470355e+02, -1.84605092906711035994e+02, -8.12874355063065934246e+01, -9.81432934416914548592e+00], sa = [1, 1.96512716674392571292e+01, 1.37657754143519042600e+02, 4.34565877475229228821e+02, 6.45387271733267880336e+02, 4.29008140027567833386e+02, 1.08635005541779435134e+02, 6.57024977031928170135e+00, -6.04244152148580987438e-02];
const rb = [-9.86494292470009928597e-03, -7.99283237680523006574e-01, -1.77579549177547519889e+01, -1.60636384855821916062e+02, -6.37566443368389627722e+02, -1.02509513161107724954e+03, -4.83519191608651397019e+02], sbb = [1, 3.03380607434824582924e+01, 3.25792512996573918826e+02, 1.53672958608443695994e+03, 3.19985821950859553908e+03, 2.55305040643316442583e+03, 4.74528541206955367215e+02, -2.24409524465858183362e+01];
function erfTail(a: number): number { const s = 1 / (a * a); const [R, S] = a < 1 / 0.35 ? [poly(s, ra), poly(s, sa)] : [poly(s, rb), poly(s, sbb)]; D.setFloat64(0, a); D.setUint32(4, 0); const z = D.getFloat64(0); return (Math.exp(-z * z - 0.5625) * Math.exp((z - a) * (z + a) + R / S)) / a; }
export function erf(x: number): number { if (Number.isNaN(x)) return x; const a = Math.abs(x); let r: number; if (a < 0.84375) { if (a < 2 ** -28) return x + efx * x; const z = x * x; return x + x * (poly(z, pp) / poly(z, qq)); } if (a < 1.25) { const s = a - 1; r = erx + poly(s, pa) / poly(s, qa); } else if (a >= 6) r = 1; else r = 1 - erfTail(a); return x < 0 ? -r : r; }
export function erfc(x: number): number { if (Number.isNaN(x)) return x; const a = Math.abs(x); if (a < 0.84375) { if (a < 2 ** -56) return 1 - x; const z = x * x; const y = poly(z, pp) / poly(z, qq); return x < 0.25 ? 1 - (x + x * y) : 0.5 - (x - 0.5 + x * y); } if (a < 1.25) { const s = a - 1; const q = poly(s, pa) / poly(s, qa); return x >= 0 ? 1 - erx - q : 1 + erx + q; } if (a < 28) { if (x < -6) return 2; const t = erfTail(a); return x > 0 ? t : 2 - t; } if (x > 0) { errno = ERANGE; return 0; } return 2; }

// ---------------------------------------------------------------- searching

import { elemAt, subArr } from './c.ts';
/** &base[i] for a table of `size`-byte entries, whatever kind of table it is. */
export function entryAt(base: any, i: number, size: number): any { if (base instanceof Ptr) { const C = base.constructor as any; return C.$size ? new C(base.$m, base.$o + i * size) : base.$add(i * size); } if (ArrayBuffer.isView(base)) return subArr(base, (i * size) / (base as Uint8Array).BYTES_PER_ELEMENT); if (Array.isArray(base) || base.$a !== undefined) return subArr(base, i); return elemAt(base, i); }
export function bsearch_arg(key: any, base: any, n: number, size: number, cmp: (a: any, b: any, arg: any) => number, arg: any): any { let from = 0; for (let lim = n; lim !== 0; lim >>>= 1) { const at = from + (lim >>> 1); const p = entryAt(base, at, size); const c = cmp(key, p, arg); if (c === 0) return p; if (c > 0) { from = at + 1; lim--; } } return null; }
export function bsearch(key: any, base: any, n: number, size: number, cmp: (a: any, b: any) => number): any { let lo = 0, hi = n; while (lo < hi) { const mid = (lo + hi) >>> 1; const e = entryAt(base, mid, size); const r = cmp(key, e); if (r === 0) return e; if (r < 0) hi = mid; else lo = mid + 1; } return null; }
export { cstring, cstr, Mem };

const SIGNALS: Record<number, string> = { 1: 'Hangup', 2: 'Interrupt', 3: 'Quit', 4: 'Illegal instruction', 6: 'Aborted', 7: 'Bus error', 8: 'Floating point exception', 9: 'Killed', 10: 'User defined signal 1', 11: 'Segmentation fault', 12: 'User defined signal 2', 13: 'Broken pipe', 14: 'Alarm clock', 15: 'Terminated', 17: 'Child exited', 18: 'Continued', 19: 'Stopped (signal)', 23: 'Urgent I/O condition' };
export function strsignal(sig: number): Ptr { return $(SIGNALS[sig] ?? `Unknown signal ${sig}`); }

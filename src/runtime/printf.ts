// printf and scanf with the rules of PostgreSQL's snprintf.c.
// Text is built as a string with one character per byte.
import { Ptr, VaList, cstring, latin1, newBytes, addrOf } from './c.ts';
import { ERROR_TEXT } from './host.ts';
import { errno } from './libc.ts';

type Format = Ptr | string;
const isDigit = (c: number): boolean => c >= 48 && c <= 57;

/** x with n decimals, rounded half to even on the exact value as C does. */
export function fixed(x: number, n: number): string {
  if (Number.isInteger(x)) { const s = Math.abs(x) < 1e21 ? x.toString() : BigInt(x).toString(); return n > 0 ? `${s}.${'0'.repeat(n)}` : s; }
  const cut = Math.min(n, 99); if (Math.abs(x) >= 1e21) return BigInt(x).toString();
  let s = x.toFixed(cut); const more = x.toFixed(Math.min(100, cut + 30)); const at = more.indexOf('.') + 1 + cut;
  if (/^50*$/.test(more.slice(at))) { const down = more.slice(0, cut === 0 ? at - 1 : at); if ((down.charCodeAt(down.length - 1) - 48) % 2 === 0) s = down; }
  if (n > cut) s += '0'.repeat(n - cut); return s;
}
/** Digits and exponent of x with n digits after the first, rounded like C. */
function scientific(x: number, n: number): [string, number] {
  const cut = Math.min(n, 99); let s = x.toExponential(cut); const more = x.toExponential(100); const at = 1 + (cut > 0 ? 1 + cut : 0); const tail = more.slice(cut > 0 ? at : 2, more.indexOf('e'));
  if (/^50*$/.test(tail)) { const down = more.slice(0, at); if ((down.charCodeAt(down.length - 1) - 48) % 2 === 0) s = down + more.slice(more.indexOf('e')); }
  const e = s.indexOf('e'); let m = s.slice(0, e); if (n > cut) m += '0'.repeat(n - cut); return [m, Number(s.slice(e + 1))];
}
const exponent = (e: number): string => (e < 0 ? '-' : '+') + (Math.abs(e) < 10 ? '0' : '') + Math.abs(e);
function general(x: number, p: number): string {
  if (p === 0) p = 1; if (x === 0) return '0'; const [m, e] = scientific(x, p - 1); const trim = (s: string): string => (s.includes('.') ? s.replace(/\.?0+$/, '') : s);
  return e < -4 || e >= p ? `${trim(m)}e${exponent(e)}` : trim(fixed(x, p - 1 - e));
}
/** Text of a finite x >= 0 for one of the letters e, f and g. */
function float(x: number, type: string, prec: number): string { switch (type) { case 'f': case 'F': return fixed(x, prec); case 'e': { const [m, e] = scientific(x, prec); return `${m}e${exponent(e)}`; } case 'E': { const [m, e] = scientific(x, prec); return `${m}E${exponent(e)}`; } case 'G': return general(x, prec).toUpperCase(); default: return general(x, prec); } }

export const errorText = (e: number): string => ERROR_TEXT[e] ?? `operating system error ${e}`;

function bytes(p: any, max: number): string {
  if (p === null || p === undefined) return '(null)'; if (typeof p === 'string') return max >= 0 ? p.slice(0, max) : p; if (!(p instanceof Ptr)) return String(p);
  const u = p.$m.u8; const o = p.$o; let e = o; const end = max >= 0 ? Math.min(u.length, o + max) : u.length; while (e < end && u[e] !== 0) e++; return latin1(u, o, e);
}
const wide = (v: any): boolean => typeof v === 'bigint';
function unsigned(v: any, long: number): number | bigint { if (typeof v === 'boolean') return v ? 1 : 0; if (wide(v)) return v < 0n ? BigInt.asUintN(64, v) : v; if (v >= 0) return v; return long ? BigInt.asUintN(64, BigInt(v)) : v >>> 0; }

const plainFormats = new Map<string, string>();
/** The formatted text. */
export function format(fmt: Format, ap: VaList): string {
  let f: string; if (typeof fmt === 'string') f = fmt; else f = cstring(fmt);
  if (ap.i >= ap.args.length && plainFormats.has(f)) return plainFormats.get(f)!;
  let out = '', i = 0, from = 0; const n = f.length; const positional = /%\d+\$/.test(f); const arg = (k: number): any => (k > 0 ? ap.args[ap.i + k - 1] : ap.next());
  for (;;) {
    i = f.indexOf('%', from); if (i < 0) { out += from === 0 ? f : f.slice(from); break; } out += f.slice(from, i); i++;
    let left = false, zero = false, plus = false, width = 0, prec = -1, long = 0, at = 0;
    if (positional) { let j = i; while (isDigit(f.charCodeAt(j))) j++; if (j > i && f[j] === '$') { at = Number(f.slice(i, j)); i = j + 1; } }
    for (;; i++) { const c = f[i]; if (c === '-') left = true; else if (c === '0') zero = true; else if (c === '+') plus = true; else if (c !== '#' && c !== ' ' && c !== "'") break; }
    const star = (): number => { i++; let k = 0; if (positional) { let j = i; while (isDigit(f.charCodeAt(j))) j++; if (f[j] === '$') { k = Number(f.slice(i, j)); i = j + 1; } } return Number(arg(k)); };
    if (f[i] === '*') { width = star(); if (width < 0) { left = true; width = -width; } } else while (isDigit(f.charCodeAt(i))) width = width * 10 + f.charCodeAt(i++) - 48;
    if (f[i] === '.') { i++; if (f[i] === '*') { prec = star(); if (prec < 0) prec = -1; } else { prec = 0; while (isDigit(f.charCodeAt(i))) prec = prec * 10 + f.charCodeAt(i++) - 48; } }
    while (i < n && (f[i] === 'l' || f[i] === 'z' || f[i] === 'h' || f[i] === 'j' || f[i] === 't')) { if (f[i] !== 'h') long++; i++; }
    const type = f[i++]; let s: string, sign = '';
    switch (type) {
      case 'd': case 'i': { let v = arg(at); if (typeof v === 'boolean') v = v ? 1 : 0; if (typeof v === 'bigint') { if (v > 0x7fffffffffffffffn) v = BigInt.asIntN(64, v); } else if (!long) v = v | 0; if (v < 0) { sign = '-'; v = -v; } else if (plus) sign = '+'; s = prec === 0 && v == 0 ? '' : v.toString(); if (s.length < prec) s = s.padStart(prec, '0'); break; }
      case 'u': s = unsigned(arg(at), long).toString(); if (s.length < prec) s = s.padStart(prec, '0'); break;
      case 'o': s = unsigned(arg(at), long).toString(8); if (s.length < prec) s = s.padStart(prec, '0'); break;
      case 'x': s = unsigned(arg(at), long).toString(16); if (s.length < prec) s = s.padStart(prec, '0'); break;
      case 'X': s = unsigned(arg(at), long).toString(16).toUpperCase(); if (s.length < prec) s = s.padStart(prec, '0'); break;
      case 'c': { const v = arg(at); s = String.fromCharCode(Number(v) & 255); zero = false; break; }
      case 's': s = bytes(arg(at), prec); zero = false; break;
      case 'p': s = `0x${addrOf(arg(at) ?? null).toString(16)}`; zero = false; break;
      case 'm': s = errorText(errno); if (prec >= 0) s = s.slice(0, prec); zero = false; break;
      case '%': s = '%'; break;
      case 'e': case 'E': case 'f': case 'F': case 'g': case 'G': {
        let v = Number(arg(at)); if (Number.isNaN(v)) { s = 'NaN'; zero = false; break; } if (v < 0 || Object.is(v, -0)) { sign = '-'; v = -v; } else if (plus) sign = '+'; if (v === Infinity) { s = 'Infinity'; zero = false; break; }
        if (prec < 0) prec = 6; else if (prec > 350) prec = 350; s = float(v, type, prec); break;
      }
      default: throw new Error(`unknown format %${type} in "${f}"`);
    }
    const pad = width - s.length - sign.length;
    if (pad <= 0) out += sign + s; else if (left) out += sign + s + ' '.repeat(pad); else if (zero) out += sign + '0'.repeat(pad) + s; else out += ' '.repeat(pad) + sign + s;
    from = i;
  }
  if (from === 0 && plainFormats.size < 5000) plainFormats.set(f, out); return out;
}

/** Store text and its end mark in at most size bytes; the full length comes back. */
export function putText(dst: Ptr | null, size: number, s: string): number { if (dst !== null && size > 0) { const u = dst.$m.u8, o = dst.$o; const n = Math.min(s.length, size - 1); for (let i = 0; i < n; i++) u[o + i] = s.charCodeAt(i); u[o + n] = 0; } return s.length; }
export function pg_vsnprintf(dst: Ptr, size: number, fmt: Format, ap: VaList): number { return putText(dst, size, format(fmt, ap)); }
export function pg_snprintf(dst: Ptr, size: number, fmt: Format, ...args: any[]): number { return putText(dst, size, format(fmt, new VaList(args))); }
export function pg_sprintf(dst: Ptr, fmt: Format, ...args: any[]): number { return putText(dst, Infinity, format(fmt, new VaList(args))); }
export function pg_vsprintf(dst: Ptr, fmt: Format, ap: VaList): number { return putText(dst, Infinity, format(fmt, ap)); }
/** One number with "%.*g". */
export function pg_strfromd(dst: Ptr, size: number, prec: number, x: number): number { return putText(dst, size, numberText(x, prec)); }
export function numberText(x: number, prec: number): string { if (Number.isNaN(x)) return 'NaN'; const neg = x < 0 || Object.is(x, -0); const a = Math.abs(x); return (neg ? '-' : '') + (a === Infinity ? 'Infinity' : general(a, Math.max(1, Math.min(prec, 32)))); }
export function pg_strerror(e: number): Ptr { const s = errorText(e); const p = newBytes(s.length + 1); putText(p, s.length + 1, s); return p; }
export function pg_strerror_r(e: number, buf: Ptr, size: number): Ptr { putText(buf, size, errorText(e)); return buf; }

// ---------------------------------------------------------------- scanf

const isSpace = (c: number): boolean => c === 32 || (c >= 9 && c <= 13);
/** Where the last scan stopped reading. */
export let scanned = 0;
export function scan(s: string, fmt: Format, out: any[]): number { const box = [0]; try { return scanInto(s, fmt, out, box); } finally { scanned = box[0]; } }
function scanInto(s: string, fmt: Format, out: any[], at: number[]): number {
  const f = typeof fmt === 'string' ? fmt : cstring(fmt); let p = 0, k = 0, got = 0; const n = s.length;
  for (let i = 0; i < f.length; at[0] = p) {
    at[0] = p; const c = f.charCodeAt(i); if (isSpace(c)) { while (isSpace(s.charCodeAt(p))) p++; i++; continue; }
    if (f[i] !== '%') { if (s.charCodeAt(p) !== c) return p >= n && got === 0 ? -1 : got; p++; i++; continue; }
    i++; let skip = false, width = 0; if (f[i] === '*') { skip = true; i++; } while (isDigit(f.charCodeAt(i))) width = width * 10 + f.charCodeAt(i++) - 48; while (f[i] === 'l' || f[i] === 'h' || f[i] === 'z') i++; const type = f[i++];
    if (type === 'n') { out[k++][0] = p; continue; } if (type === '%') { if (s[p] !== '%') return got; p++; continue; }
    if (type !== 'c' && type !== '[') while (isSpace(s.charCodeAt(p))) p++; at[0] = p; if (p >= n) return got === 0 ? -1 : got; const end = width > 0 ? Math.min(n, p + width) : n; const from = p;
    const store = (v: any): void => { if (skip) return; const d = out[k++]; if (d instanceof Ptr && !('0' in d)) d.$m.setI32(d.$o, v); else d[0] = ArrayBuffer.isView(d) && !(d instanceof BigInt64Array || d instanceof BigUint64Array) ? Number(v) : v; got++; };
    const text = (t: string): void => { if (skip) return; const d = out[k++] as Ptr; for (let j = 0; j < t.length; j++) d.$put(j, t.charCodeAt(j)); if (type !== 'c') d.$put(t.length, 0); got++; };
    switch (type) {
      case 'd': case 'i': case 'u': case 'x': case 'X': case 'o': {
        const base = type === 'x' || type === 'X' ? 16 : type === 'o' ? 8 : 10; let q = p, neg = false; if (q < end && (s[q] === '-' || s[q] === '+')) neg = s[q++] === '-'; if (base === 16 && s[q] === '0' && /x/i.test(s[q + 1] ?? '') && q + 2 < end) q += 2;
        const start = q; let v = 0; for (; q < end; q++) { const d = Number.parseInt(s[q], base); if (Number.isNaN(d)) break; v = v * base + d; } if (q === start) return got; p = q; store(neg ? (type === 'd' ? -v : (-v) >>> 0) : v); break;
      }
      case 's': while (p < end && !isSpace(s.charCodeAt(p))) p++; text(s.slice(from, p)); break;
      case 'c': { const w = width || 1; if (p + w > n) return got; p += w; text(s.slice(from, p)); break; }
      case 'f': case 'g': case 'e': { const m = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i.exec(s.slice(p, end)); if (!m) return got; p += m[0].length; store(Number(m[0])); break; }
      case '[': { const close = f.indexOf(']', f[i] === '^' ? i + 2 : i + 1); let set = f.slice(i, close); i = close + 1; const not = set[0] === '^'; if (not) set = set.slice(1); const inSet = (ch: string): boolean => { for (let j = 0; j < set.length; j++) if (set[j + 1] === '-' && j + 2 < set.length) { if (ch >= set[j] && ch <= set[j + 2]) return true; j += 2; } else if (set[j] === ch) return true; return false; }; while (p < end && inSet(s[p]) !== not) p++; if (p === from) return got; text(s.slice(from, p)); break; }
      default: throw new Error(`unknown format %${type} in "${f}"`);
    }
  }
  return got;
}
export function sscanf(s: Ptr, fmt: Format, ...out: any[]): number { return scan(cstring(s), fmt, out); }

// The C library's locales. "C" and "C.UTF-8" always exist. The others come from
// the operating system; where it has none, the JavaScript engine's rules stand
// in, and the version of the collation tells them apart.
import { Ptr, cstring, utf8, $, cstr, newBytes, type Arr } from './c.ts';
import { ERRNO, host } from './host.ts';
import { set_errno, strlen, strlcpy } from './libc.ts';
import { Characters, LocaleFile, Order, type CharClass } from './localefile.ts';
import type { __locale_struct, tm_ } from '../include/system.ts';
import { CODESET, LC_COLLATE, LC_CTYPE, LC_TIME, __DECIMAL_POINT, __THOUSANDS_SEP, __GROUPING, __INT_FRAC_DIGITS, __N_SIGN_POSN } from '../include/system.ts';

/** One bit per class, as ctype.h has them. */
const ASCII = Uint16Array.from({ length: 256 }, (_, c) => {
  const s = c < 128 ? String.fromCharCode(c) : '', is = (r: RegExp, bit: number): number => (r.test(s) ? bit : 0);
  return is(/[A-Z]/, 256) | is(/[a-z]/, 512) | is(/[A-Za-z]/, 1024) | is(/[0-9]/, 2048) | is(/[0-9A-Fa-f]/, 4096) | is(/[\t-\r ]/, 8192) | is(/[ -~]/, 16384) | is(/[!-~]/, 32768) | is(/[\t ]/, 1) | is(/[\0-\x1f\x7f]/, 2) | is(/[!-/:-@[-`{-~]/, 4) | is(/[A-Za-z0-9]/, 8);
});

const decoder = new TextDecoder();

class Locale {
  readonly name: string; readonly utf8: boolean; /** Language for the JavaScript engine. */ readonly lang: string | null;
  readonly #files: ((category: number) => Uint8Array | null) | null; readonly #read = new Map<number, LocaleFile | null>();
  /** Null for the engine's own rules. */
  readonly chars: Characters | null; readonly is: Record<string, CharClass> = {}; readonly upper: ((c: number) => number) | null = null; readonly lower: ((c: number) => number) | null = null;
  constructor(name: string, utf8: boolean, lang: string | null, files: ((category: number) => Uint8Array | null) | null = null) {
    this.name = name; this.lang = lang; this.#files = files; const f = this.file(LC_CTYPE); this.chars = f && new Characters(f); this.utf8 = this.chars ? this.chars.codeset === 'UTF-8' : utf8; if (this.chars) { this.upper = this.chars.map('toupper'); this.lower = this.chars.map('tolower'); }
  }
  get ofSystem(): boolean { return this.#files !== null; }
  file(category: number): LocaleFile | null { if (!this.#files) return null; let f = this.#read.get(category); if (f === undefined) { const b = this.#files(category); f = b && new LocaleFile(b); this.#read.set(category, f); } return f; }
  /** How the system's locale sorts; null for a comparison of bytes and for the engine's own rules. */
  get order(): Order | null { if (this.#order === undefined) { const f = this.file(LC_COLLATE); this.#order = f && Order.has(f) ? new Order(f) : null; } return this.#order; }
  #order: Order | null | undefined; #collator: Intl.Collator | null = null;
  compare(a: Uint8Array, a0: number, a1: number, b: Uint8Array, b0: number, b1: number): number {
    const o = this.order; if (o !== null) return o.compare(a, a0, a1, b, b0, b1);
    if (this.lang !== null) return (this.#collator ??= new Intl.Collator(this.lang)).compare(decoder.decode(a.subarray(a0, a1)), decoder.decode(b.subarray(b0, b1)));
    for (; a0 < a1 && b0 < b1; a0++, b0++) if (a[a0] !== b[b0]) return a[a0] - b[b0]; return a1 - a0 - (b1 - b0);
  }
}
/** What a locale_t is: a locale for each category. */
class LocaleSet { readonly by: Locale[]; readonly __ctype_b: Uint16Array; constructor(by: Locale[]) { this.by = by; this.__ctype_b = by[LC_CTYPE].chars?.byteClasses ?? ASCII; } }
const C = new Locale('C', false, null), found = new Map<string, Locale | null>();
/** Languages that the JavaScript engine knows by the name of a locale such as de_DE. */
function language(name: string): string | null { const m = /^([a-z]{2,3}(?:_[A-Z]{2})?)(?:\.|@|$)/.exec(name); if (!m) return null; const l = m[1].replace('_', '-'); return Intl.Collator.supportedLocalesOf([l]).length ? l : null; }
function find(name: string): Locale | null {
  if (name === 'C' || name === 'POSIX') return C; let l = found.get(name); if (l !== undefined) return l; l = null;
  const u = /\.utf-?8(@|$)/i.test(name), own = host.locale?.(name);
  if (typeof own === 'function') l = new Locale(name, u, null, own); else if (/^C\.utf-?8$/i.test(name)) l = new Locale(name, true, null); else if (u) { const lang = language(name); if (own === 'bytes') l = new Locale(name, true, null); else if (lang) l = new Locale(name, true, lang); }
  found.set(name, l); return l;
}
/** The version that PostgreSQL keeps with an index's collation. It warns when it is another one than before. */
export function libc_collation_version(name: Ptr): Ptr { const l = find(cstring(name)), v = l === null || l.ofSystem ? host.libcVersion?.() : l.lang === null ? null : `Intl ${host.intlVersion ?? ''}`.trim(); return v ? utf8(v) : (null as any); }

/** What "" stands for: the first of these variables that is set. */
const ENV = ['LC_CTYPE', 'LC_NUMERIC', 'LC_TIME', 'LC_COLLATE', 'LC_MONETARY', 'LC_MESSAGES'];
const current: string[] = ['C', 'C', 'C', 'C', 'C', 'C'];
export function setlocale(category: number, name: Ptr): Ptr {
  if (name !== null) { let n = cstring(name); if (n === '') n = host.env.get('LC_ALL') || host.env.get(ENV[category]) || host.env.get('LANG') || 'C'; if (find(n) === null) return null as any; current[category] = n; } return cstr(current[category]);
}
export function newlocale(mask: number, name: Ptr, old: __locale_struct): __locale_struct {
  const l = find(cstring(name)); if (l === null) { set_errno(ERRNO.ENOENT); return null as any; } return new LocaleSet((old ? (old as any as LocaleSet).by : ENV.map(() => C)).map((o, i) => (mask & (1 << i) ? l : o))) as any;
}
export function freelocale(_l: __locale_struct): void {}
let used: any = null;
export function uselocale(l: __locale_struct): __locale_struct { const was = used; if (l !== null) used = l; return was; }
const of = (l: __locale_struct, category: number): Locale => (l as any as LocaleSet).by[category];

export function strcoll_l(a: Ptr, b: Ptr, l: __locale_struct): number { return libc_strncoll(a, strlen(a), b, strlen(b), l); }
export function strxfrm_l(dst: Ptr, src: Ptr, size: number, l: __locale_struct): number {
  const o = of(l, LC_COLLATE).order, len = strlen(src); if (o === null) { if (dst !== null && size > 0) strlcpy(dst, src, size); return len; }
  const k = o.key(src.$m.u8, src.$o, src.$o + len); if (dst !== null && size > 0) { const n = Math.min(k.length, size - 1); dst.$m.u8.set(k.subarray(0, n), dst.$o); dst.$put(n, 0); } return k.length;
}
/** strcoll for texts that have a length in place of a zero at the end. */
export function libc_strncoll(a: Ptr, an: number, b: Ptr, bn: number, l: __locale_struct): number { return of(l, LC_COLLATE).compare(a.$m.u8, a.$o, a.$o + an, b.$m.u8, b.$o, b.$o + bn); }
export function libc_has_prefix(l: __locale_struct): boolean { return of(l, LC_COLLATE).order?.hasPrefix ?? false; }
export function libc_prefix(dst: Ptr, size: number, src: Ptr, len: number, l: __locale_struct): number { return dst === null || size === 0 ? 0 : of(l, LC_COLLATE).order!.prefix(dst.$m.u8, dst.$o, size, src.$m.u8, src.$o, src.$o + len); }

// ---------------------------------------------------------------- characters

const test = (name: string, r: RegExp) => (c: number, l: __locale_struct): number => { const t = of(l, LC_CTYPE); if (t.chars) return (t.is[name] ??= t.chars.class(name))(c) ? 1 : 0; return (c < 128 || t.utf8) && c < 0x110000 && r.test(String.fromCodePoint(c)) ? 1 : 0; };
export const iswalpha_l = test('alpha', /[\p{L}\p{Alphabetic}]/u);
export const iswdigit_l = (c: number, _l: __locale_struct): number => (c >= 48 && c <= 57 ? 1 : 0);
export const iswalnum_l = test('alnum', /[\p{L}\p{N}\p{Alphabetic}]/u);
export const iswupper_l = test('upper', /\p{Uppercase}/u);
export const iswlower_l = test('lower', /\p{Lowercase}/u);
export const iswspace_l = test('space', /[\t-\r \u1680\u2000-\u2006\u2008-\u200a\u2028\u2029\u205f\u3000]/u);
export const iswpunct_l = test('punct', /[\p{P}\p{S}]/u);
export const iswgraph_l = test('graph', /[^\p{C}\p{Z}]/u);
export const iswprint_l = test('print', /[^\p{C}\p{Zl}\p{Zp}]/u);
export const iswxdigit_l = (c: number, _l: __locale_struct): number => (/^[0-9a-f]$/i.test(String.fromCharCode(c)) ? 1 : 0);
/** A letter whose other case is one letter too changes; the rest stays. */
function changed(c: number, s: string): number { const n = s.codePointAt(0)!; return s.length === (n > 0xffff ? 2 : 1) ? n : c; }
export function towupper_l(c: number, l: __locale_struct): number { const t = of(l, LC_CTYPE); if (t.upper) return t.upper(c); if (c < 128) return c >= 97 && c <= 122 ? c - 32 : c; return t.utf8 && c < 0x110000 ? changed(c, String.fromCodePoint(c).toUpperCase()) : c; }
export function towlower_l(c: number, l: __locale_struct): number { const t = of(l, LC_CTYPE); if (t.lower) return t.lower(c); if (c < 128) return c >= 65 && c <= 90 ? c + 32 : c; return t.utf8 && c < 0x110000 ? changed(c, String.fromCodePoint(c).toLowerCase()) : c; }
export function toupper_l(c: number, l: __locale_struct): number { return of(l, LC_CTYPE).chars?.byteUpper(c) ?? (c >= 97 && c <= 122 ? c - 32 : c); }
export function tolower_l(c: number, l: __locale_struct): number { return of(l, LC_CTYPE).chars?.byteLower(c) ?? (c >= 65 && c <= 90 ? c + 32 : c); }
const wide = (): boolean => (used ? (used as LocaleSet).by[LC_CTYPE].utf8 : find(current[LC_CTYPE])?.utf8 ?? false);
/** Characters of a text up to its zero byte; -1 when it isn't valid. */
export function mbstowcs(dst: Arr<number>, src: Ptr, n: number): number {
  const u = src.$m.u8, isWide = wide(); let i = src.$o, k = 0;
  for (; k < n; k++) {
    let c = u[i++]; if (c === 0) { dst[k] = 0; return k; } if (c < 128) { dst[k] = c; continue; } if (!isWide || c < 0xc2 || c > 0xf4) return -1;
    let more = c < 0xe0 ? 1 : c < 0xf0 ? 2 : 3; const least = more === 1 ? 0x80 : more === 2 ? 0x800 : 0x10000; c &= 0x3f >> more;
    for (; more > 0; more--) { const b = u[i++]; if ((b & 0xc0) !== 0x80) return -1; c = (c << 6) | (b & 63); }
    if (c < least || c > 0x10ffff || (c >= 0xd800 && c < 0xe000)) return -1; dst[k] = c;
  }
  return k;
}
export function wcstombs(dst: Ptr, src: Arr<number>, n: number): number {
  const u = dst.$m.u8, at = dst.$o, isWide = wide();
  for (let i = 0, k = 0; ; i++) {
    const c = src[i]; if (c === 0) { if (k < n) u[at + k] = 0; return k; } if (c < 128) { if (k >= n) return k; u[at + k++] = c; continue; } if (!isWide || c > 0x10ffff || (c >= 0xd800 && c < 0xe000)) return -1;
    const more = c < 0x800 ? 1 : c < 0x10000 ? 2 : 3; if (k + more >= n) return k; u[at + k++] = (more === 1 ? 0xc0 : more === 2 ? 0xe0 : 0xf0) | (c >> (6 * more)); for (let m = more - 1; m >= 0; m--) u[at + k++] = 0x80 | ((c >> (6 * m)) & 63);
  }
}

// ---------------------------------------------------------------- names and number formats

/** Where the names of days and months start among the items of LC_TIME. */
const NAMES: Record<string, number> = { '%a': 0, '%A': 7, '%b': 14, '%B': 26 };
const names = new Map<string, string>();
export function strftime_l(dst: Ptr, size: number, fmt: Ptr, tm: tm_, l: __locale_struct): number {
  const f = cstring(fmt), day = f === '%a' || f === '%A', o = of(l, LC_TIME), file = o.file(LC_TIME); if (file) { const b = file.text(NAMES[f] + (day ? tm.tm_wday : tm.tm_mon)); if (b.length + 1 > size) return 0; dst.$m.u8.set(b, dst.$o); dst.$put(b.length, 0); return b.length; }
  const lang = o.lang ?? 'en-US', key = `${lang}${f}${tm.tm_wday} ${tm.tm_mon}`; let s = names.get(key);
  if (s === undefined) { const style = f === '%a' || f === '%b' ? 'short' : 'long'; const d = day ? new Date(Date.UTC(2023, 0, 1 + tm.tm_wday)) : new Date(Date.UTC(2023, tm.tm_mon, 1)); s = new Intl.DateTimeFormat(lang, day ? { weekday: style, timeZone: 'UTC' } : { month: style, timeZone: 'UTC' }).format(d); names.set(key, s); }
  const b = utf8(s); const n = strlen(b); if (n + 1 > size) return 0; strlcpy(dst, b, size); return n;
}
export function nl_langinfo_l(item: number, l: __locale_struct): Ptr {
  const o = of(l, item >> 16), file = o.file(item >> 16); if (file) { const t = file.text(item & 0xffff), p = newBytes(t.length + 1); p.$m.u8.set(t, p.$o); return p; }
  if (item === CODESET) return o.utf8 ? $('UTF-8') : $('ANSI_X3.4-1968'); if (item >= __INT_FRAC_DIGITS && item <= __N_SIGN_POSN) return $('\x7f');
  const lang = o.lang; if (lang === null) return item === __DECIMAL_POINT ? $('.') : $('');
  const parts = new Intl.NumberFormat(lang).formatToParts(1234567.5); const get = (t: string): Ptr => utf8(parts.find((p) => p.type === t)?.value ?? ''); if (item === __DECIMAL_POINT) return get('decimal'); if (item === __THOUSANDS_SEP) return get('group'); if (item === __GROUPING) return $('\x03\x03'); return $('');
}

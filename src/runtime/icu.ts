// ICU as Postgres knows it: the C functions on top of src/icu. Upper and lower
// case and words come from JavaScript, character classes from Postgres's tables.
import { $, fromUtf8, latin1, newBytes, numbers, subArr, utf8, type Arr, type Ptr } from './c.ts';
import { host } from './host.ts';
import * as icu from '../icu/index.ts';
import { my_exec_path } from '../backend/utils/init/globals.ts';
import { GetDatabaseEncoding, pg_any_to_server, pg_do_encoding_conversion, pg_server_to_any } from '../backend/utils/mb/mbutils.ts';
import { PG_UTF8 } from '../include/mb/pg_wchar.ts';
import { get_share_path } from '../port/path.ts';
import { unicode_lowercase_simple, unicode_strfold, unicode_strlower, unicode_strtitle, unicode_strupper, unicode_uppercase_simple } from '../common/unicode_case.ts';
import { pg_u_prop_cased, unicode_category } from '../common/unicode_category.ts';
import { pg_encoding_max_length } from '../common/wchar.ts';
import type { UCharIterator } from '../include/unicode/ucol.ts';

type Status = Arr<number>;
const NOT_TERMINATED = -124, NO_FILE = 4, ILLEGAL_ARGUMENT = 1, OVERFLOW = 15;
const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', { ignoreBOM: true });

let loaded = false;
/** The collations are in a file, which is read when the first one is opened. */
function data(): boolean {
  if (loaded) return true; const dir = newBytes(1024); get_share_path(my_exec_path, dir); const fd = host.fs.open(`${fromUtf8(dir)}/icu.bin`, 0, 0); if (fd < 0) return false;
  try {
    const s = host.fs.fstat(fd); if (typeof s === 'number') return false; const b = new Uint8Array(Number(s.size)); let at = 0;
    while (at < b.length) { const n = host.fs.read(fd, b.subarray(at), at); if (n <= 0) return false; at += n; } icu.load(b); return (loaded = true);
  } finally { host.fs.close(fd); }
}
/** Run f; what goes wrong in it becomes the status. */
function guard<T>(status: Status, f: () => T, otherwise: T): T {
  if (!data()) { status[0] = NO_FILE; return otherwise; }
  try { return f(); } catch (e) { if (e instanceof icu.IcuError) { status[0] = e.code; return otherwise; } throw e; }
}
const names = new Map<number, Ptr>();
export function u_errorName(code: number): Ptr { let p = names.get(code); if (!p) names.set(code, (p = $(icu.errorName(code)))); return p; }
export function u_versionToString(version: Ptr, dest: Ptr): void { const u = version.$m.u8, o = version.$o, v = [u[o], u[o + 1], u[o + 2], u[o + 3]]; while (v.length > 2 && v.at(-1) === 0) v.pop(); put(dest, 20, v.join('.'), [0]); }

/** Write a string of bytes, and say how long it is. */
function put(dest: Ptr, room: number, s: string, status: Status): number {
  if (dest) for (let i = 0; i < Math.min(room, s.length); i++) dest.$m.u8[dest.$o + i] = s.charCodeAt(i);
  if (s.length < room) dest.$m.u8[dest.$o + s.length] = 0; else status[0] = s.length === room ? NOT_TERMINATED : OVERFLOW; return s.length;
}
/** The same for UTF-8 and UTF-16. */
function put8(dest: Ptr, room: number, s: string, status: Status): number {
  const b = encoder.encode(s); if (b.length <= room) dest.$m.u8.set(b, dest.$o);
  if (b.length < room) dest.$m.u8[dest.$o + b.length] = 0; else status[0] = b.length === room ? NOT_TERMINATED : OVERFLOW; return b.length;
}
function put16(dest: Arr<number>, room: number, s: string, status: Status): number {
  for (let i = 0; i < Math.min(room, s.length); i++) dest[i] = s.charCodeAt(i);
  if (s.length < room) dest[s.length] = 0; else status[0] = s.length === room ? NOT_TERMINATED : OVERFLOW; return s.length;
}
const end = (s: Ptr, n: number): number => { if (n >= 0) return s.$o + n; const u = s.$m.u8; let e = s.$o; while (u[e] !== 0) e++; return e; };
function text8(s: Ptr, n: number): string {
  const u = s.$m.u8, from = s.$o, to = end(s, n); if (to - from < 200) { let i = from; while (i < to && u[i] < 128) i++; if (i === to) return latin1(u, from, to); }
  return decoder.decode(s.$m.shared ? u.slice(from, to) : u.subarray(from, to));
}
function text16(s: Arr<number>, n: number): string {
  if (n < 0) n = u_strlen(s); let r = ''; for (let i = 0; i < n; ) { const part: number[] = []; for (const stop = Math.min(n, i + 4096); i < stop; i++) part.push(s[i]); r += String.fromCharCode.apply(null, part); } return r;
}
/** A locale name; its bytes count as characters. */
const id = (p: Ptr): string => latin1(p.$m.u8, p.$o, end(p, -1));

// ---------------------------------------------------------------- locales

export function uloc_getLanguage(p: Ptr, dest: Ptr, room: number, status: Status): number { return guard(status, () => put(dest, room, icu.getLanguage(id(p)), status), 0); }
export function uloc_canonicalize(p: Ptr, dest: Ptr, room: number, status: Status): number { return guard(status, () => put(dest, room, icu.canonicalize(id(p)), status), 0); }
export function uloc_toLanguageTag(p: Ptr, dest: Ptr, room: number, strict: number, status: Status): number { return guard(status, () => put(dest, room, icu.toLanguageTag(id(p), Boolean(strict)), status), 0); }
/** In English, the only language that is asked for. */
export function uloc_getDisplayName(p: Ptr, _in: Ptr, dest: Arr<number>, room: number, status: Status): number { return guard(status, () => put16(dest, room, icu.displayName(id(p)), status), 0); }
let known: readonly string[] | null = null;
const all = (): readonly string[] => (known ??= data() ? icu.available() : []);
export function uloc_countAvailable(): number { return all().length; }
export function uloc_getAvailable(n: number): Ptr { return $(all()[n]); }

// ---------------------------------------------------------------- collations

export class UCollator { c: icu.Collator; constructor(c: icu.Collator) { this.c = c; } }

export function ucol_open(locale: Ptr, status: Status): UCollator { return guard<UCollator | null>(status, () => { const c = icu.openCollator(id(locale)); status[0] = c.warning; return new UCollator(c); }, null)!; }
export function ucol_openRules(rules: Arr<number>, length: number, normalization: number, strength: number, _error: any, status: Status): UCollator { return guard<UCollator | null>(status, () => new UCollator(icu.openRules(text16(rules, length), strength | 0, normalization | 0)), null)!; }
export function ucol_close(_c: UCollator): void {}
export function ucol_getRules(c: UCollator, length: Arr<number>): Arr<number> { const s = c.c.rules, r = numbers(Uint16Array, s.length + 1); put16(r, s.length + 1, s, [0]); length[0] = s.length; return r; }
export function ucol_getVersion(c: UCollator, version: Ptr): void { version.$m.u8.set(c.c.version, version.$o); }
/** Needed for ICU versions before 54 alone. */
export function ucol_setAttribute(_c: UCollator, _a: number, _v: number, status: Status): void { status[0] = ILLEGAL_ARGUMENT; }
export function ucol_strcoll(c: UCollator, a: Arr<number>, alen: number, b: Arr<number>, blen: number): number { return c.c.compare(text16(a, alen), text16(b, blen)); }
export function ucol_strcollUTF8(c: UCollator, a: Ptr, alen: number, b: Ptr, blen: number, _status: Status): number { return c.c.compareUTF8(a.$m.u8, a.$o, end(a, alen), b.$m.u8, b.$o, end(b, blen)); }
export function ucol_getSortKey(c: UCollator, s: Arr<number>, length: number, dest: Ptr, room: number): number { const k = c.c.sortKey(text16(s, length)); if (room > 0) dest.$m.u8.set(k.length > room ? k.subarray(0, room) : k, dest.$o); return k.length; }
export function uiter_setUTF8(iter: UCharIterator, s: Ptr, length: number): void { iter.utf8 = s; iter.utf16 = null as any; iter.length = length; }
export function uiter_setString(iter: UCharIterator, s: Arr<number>, length: number): void { iter.utf16 = s; iter.utf8 = null as any; iter.length = length; }
export function ucol_nextSortKeyPart(c: UCollator, iter: UCharIterator, _state: Arr<number>, dest: Ptr, count: number, _status: Status): number {
  const k = c.c.sortKeyPart(iter.utf8 ? text8(iter.utf8, iter.length) : text16(iter.utf16, iter.length), count); dest.$m.u8.set(k, dest.$o); return k.length;
}

// ---------------------------------------------------------------- encodings

/** Between UTF-16 and the encoding of the database, with Postgres's own conversions. */
export class UConverter {
  encoding: number; /** For encodings with one byte per character. */ table: Uint16Array | null = null; back: Map<number, number> | null = null;
  constructor(encoding: number) { this.encoding = encoding; if (encoding !== PG_UTF8 && pg_encoding_max_length(encoding) === 1) this.#fill(); }
  /** The bytes from 128 to 255; a few have no character in some encodings. */
  #fill(): void {
    const t = (this.table = new Uint16Array(256)), one = newBytes(2), back = (this.back = new Map());
    for (let i = 1; i < 256; i++) { let c = i; if (i > 127) { one.$m.u8[one.$o] = i; try { c = decoder.decode(encoder.encode(fromUtf8(pg_do_encoding_conversion(one, 1, this.encoding, PG_UTF8)))).charCodeAt(0); } catch { c = 0xfffd; } } t[i] = c; if (c !== 0xfffd) back.set(c, i); }
  }
  decode(s: Ptr, n: number): string {
    if (n < 0) n = end(s, n) - s.$o; if (n === 0) return ''; if (this.encoding === PG_UTF8) return text8(s, n);
    if (this.table) { const u = s.$m.u8; let r = ''; for (let i = s.$o; i < s.$o + n; i++) r += String.fromCharCode(this.table[u[i]]); return r; }
    const p = pg_server_to_any(s, n, PG_UTF8); return text8(p, p === s ? n : -1);
  }
  /** What the encoding can't express becomes a question mark. */
  encode(s: string): Uint8Array {
    if (this.encoding === PG_UTF8) return encoder.encode(s); if (this.back) return Uint8Array.from(s, (c) => this.back!.get(c.codePointAt(0)!) ?? 63); if (s === '') return new Uint8Array(0);
    const p = utf8(s), r = pg_any_to_server(p, end(p, -1) - p.$o, PG_UTF8); return r.$m.u8.slice(r.$o, end(r, -1));
  }
}
export function ucnv_open(_name: Ptr, _status: Status): UConverter { return new UConverter(GetDatabaseEncoding()); }
export function ucnv_toUChars(c: UConverter, dest: Arr<number>, room: number, src: Ptr, length: number, status: Status): number { return put16(dest, room, c.decode(src, length), status); }
export function ucnv_fromUChars(c: UConverter, dest: Ptr, room: number, src: Arr<number>, length: number, status: Status): number {
  const b = c.encode(text16(src, length)); if (b.length <= room) dest.$m.u8.set(b, dest?.$o ?? 0); if (b.length < room) dest.$m.u8[dest.$o + b.length] = 0; else status[0] = b.length === room ? NOT_TERMINATED : OVERFLOW; return b.length;
}

// ---------------------------------------------------------------- upper and lower case

type Convert = (dst: Ptr, room: number, src: Ptr, n: number, full: boolean) => number;
/** One of Postgres's conversions on a JavaScript text. */
function through(f: Convert, s: string): string { const p = utf8(s), n = end(p, -1) - p.$o; let d = newBytes(n + 16), m = f(d, n + 16, p, n, true); if (m > n + 16) f((d = newBytes(m)), m, p, n, true); return text8(d, m); }
const LETTERS = 1 << 1 | 1 << 2 | 1 << 3 | 1 << 5, NUMBERS = 1 << 9 | 1 << 10 | 1 << 11, SYMBOLS = 1 << 24 | 1 << 25 | 1 << 26 | 1 << 27, PRIVATE = 1 << 17, MODIFIER = 4;
/** What a title case letter is put at: a letter, number or symbol. */
const starts = (c: number): boolean => { const k = unicode_category(c); return ((1 << k) & (LETTERS | NUMBERS | SYMBOLS | PRIVATE)) !== 0 || (k === MODIFIER && pg_u_prop_cased(c)); };

/** Case for one locale. Turkish, Azerbaijani, Lithuanian, Greek, Armenian and Dutch have rules of their own; for the others Postgres's tables do. */
export class UCaseMap {
  readonly #language: string; readonly #locale: string; readonly #turkic: boolean; #words: icu.Words | null = null;
  constructor(locale: string, options: number) { this.#locale = locale; this.#language = icu.getLanguage(locale); this.#turkic = (options & 1) !== 0; }
  toLower(dest: Ptr, room: number, src: Ptr, n: number, status: Status): number { return /^(tr|az|lt)$/.test(this.#language) ? put8(dest, room, this.#lower(text8(src, n)), status) : direct(unicode_strlower, dest, room, src, n, status); }
  toUpper(dest: Ptr, room: number, src: Ptr, n: number, status: Status): number { return /^(tr|az|lt|el|hy)$/.test(this.#language) ? put8(dest, room, this.#upper(text8(src, n)), status) : direct(unicode_strupper, dest, room, src, n, status); }
  toFolded(dest: Ptr, room: number, src: Ptr, n: number, status: Status): number { return this.#turkic ? put8(dest, room, this.fold(text8(src, n)), status) : direct(unicode_strfold, dest, room, src, n, status); }
  toTitle(dest: Ptr, room: number, src: Ptr, n: number, status: Status): number {
    if (/^(tr|az|lt|hy)$/.test(this.#language)) return put8(dest, room, this.title(text8(src, n)), status);
    const at = this.#titles(text8(src, n)); let k = 0; return direct((d, r, s, m, full) => unicode_strtitle(d, r, s, m, full, () => (k < at.length ? at[k++] : -1), null), dest, room, src, n, status);
  }
  lower(s: string): string { return convert(s, (d, r, p, st) => this.toLower(d, r, p, -1, st)); }
  upper(s: string): string { return convert(s, (d, r, p, st) => this.toUpper(d, r, p, -1, st)); }
  fold(s: string): string { return through(unicode_strfold, this.#turkic ? s.replace(/[I\u0130]/g, (c) => (c === 'I' ? '\u0131' : 'i')) : s); }
  #lower(s: string): string { return s.toLocaleLowerCase(this.#language); }
  #upper(s: string): string { return this.#language === 'hy' ? through(unicode_strupper, s.replaceAll('\u0587', '\u0535\u054e')) : s.toLocaleUpperCase(this.#language); }
  /** Places of the title case letters, counted in UTF-8 bytes. */
  #titles(s: string): number[] {
    this.#words ??= icu.wordRules(this.#locale); const list: number[] = []; let bytes = 0;
    for (let from = 0, to = 0; from < s.length; from = to) {
      to = this.#words(s, from); let found = false;
      for (let i = from; i < to; ) {
        const c = s.codePointAt(i)!; if (!found && starts(c)) { found = true; list.push(bytes); if (this.#language === 'nl') { const j = dutchJ(s.slice(i, to)); if (j > 0) list.push(bytes + j); } }
        bytes += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; i += c > 0xffff ? 2 : 1;
      }
    }
    return list;
  }
  /** For languages in which a letter depends on the language. */
  title(s: string): string {
    if (!/^(tr|az|lt|hy)$/.test(this.#language)) return convert(s, (d, r, p, st) => this.toTitle(d, r, p, -1, st));
    this.#words ??= icu.wordRules(this.#locale); let r = '';
    for (let from = 0, to = 0; from < s.length; from = to) {
      to = this.#words(s, from); let at = from; while (at < to && !starts(s.codePointAt(at)!)) at += s.codePointAt(at)! > 0xffff ? 2 : 1;
      r += s.slice(from, at); if (at === to) continue; const c = String.fromCodePoint(s.codePointAt(at)!), rest = at + c.length;
      r += c === 'i' && /^(tr|az)$/.test(this.#language) ? '\u0130' : c === '\u0587' && this.#language === 'hy' ? '\u0535\u057e' : through((d, m, p, n, full) => { let k = 0; return unicode_strtitle(d, m, p, n, full, () => (k++ === 0 ? 0 : -1), null); }, c);
      // the letters around it decide about the form of a sigma and about dots
      const before = s.slice(Math.max(0, at - 16), at).replace(/^[\udc00-\udfff]/, '') + (this.#language === 'lt' && /[IJ\u012e]/.test(c) ? 'a' : c), after = s.slice(to, to + 16).replace(/[\ud800-\udbff]$/, ''), whole = this.lower(before + s.slice(rest, to) + after);
      r += whole.slice(this.lower(before).length, whole.length - this.lower(after).length);
    }
    return r;
  }
}
/** Run a conversion that knows the size of its result before the text fits. */
function direct(f: Convert, dest: Ptr, room: number, src: Ptr, n: number, status: Status): number {
  if (n < 0) n = end(src, n) - src.$o; const m = f(dest, room, src, n, true); if (m >= room) status[0] = m === room ? NOT_TERMINATED : OVERFLOW; return m;
}
function convert(s: string, f: (dest: Ptr, room: number, src: Ptr, status: Status) => number): string { const p = utf8(s), room = 3 * (end(p, -1) - p.$o) + 1, d = newBytes(room); return text8(d, f(d, room, p, [0])); }
/** Where the J of a Dutch IJ is, in bytes; 0 when the word doesn't start with one. */
function dutchJ(w: string): number {
  const m = /^(?:[iI\u0131]([jJ])|[iI\u0131]\u0301([jJ])\u0301|[\u00ed\u00cd]([jJ])\u0301)(?!\p{M})/u.exec(w); return !m ? 0 : new TextEncoder().encode(w.slice(0, m[0].search(/[jJ]/))).length;
}
const maps = new Map<string, UCaseMap>();
/** The functions on UTF-16 get the name of the locale each time. */
function mapOf(locale: Ptr): UCaseMap { const name = id(locale); let m = maps.get(name); if (!m) { data(); maps.set(name, (m = new UCaseMap(name, 0))); } return m; }

export function ucasemap_open(locale: Ptr, options: number, status: Status): UCaseMap { return guard<UCaseMap | null>(status, () => new UCaseMap(id(locale), options), null)!; }
export function ucasemap_utf8ToLower(m: UCaseMap, dest: Ptr, room: number, src: Ptr, length: number, status: Status): number { return m.toLower(dest, room, src, length, status); }
export function ucasemap_utf8ToUpper(m: UCaseMap, dest: Ptr, room: number, src: Ptr, length: number, status: Status): number { return m.toUpper(dest, room, src, length, status); }
export function ucasemap_utf8ToTitle(m: UCaseMap, dest: Ptr, room: number, src: Ptr, length: number, status: Status): number { return m.toTitle(dest, room, src, length, status); }
export function ucasemap_utf8FoldCase(m: UCaseMap, dest: Ptr, room: number, src: Ptr, length: number, status: Status): number { return m.toFolded(dest, room, src, length, status); }
export function u_strToLower(dest: Arr<number>, room: number, src: Arr<number>, length: number, locale: Ptr, status: Status): number { return put16(dest, room, mapOf(locale).lower(text16(src, length)), status); }
export function u_strToUpper(dest: Arr<number>, room: number, src: Arr<number>, length: number, locale: Ptr, status: Status): number { return put16(dest, room, mapOf(locale).upper(text16(src, length)), status); }
export function u_strToTitle(dest: Arr<number>, room: number, src: Arr<number>, length: number, _words: any, locale: Ptr, status: Status): number { return put16(dest, room, mapOf(locale).title(text16(src, length)), status); }
export function u_strFoldCase(dest: Arr<number>, room: number, src: Arr<number>, length: number, options: number, status: Status): number { const s = text16(src, length); return put16(dest, room, through(unicode_strfold, options & 1 ? s.replace(/[I\u0130]/g, (c) => (c === 'I' ? '\u0131' : 'i')) : s), status); }

export function u_strlen(s: Arr<number>): number { let n = 0; while (s[n]) n++; return n; }
export function u_strcpy(dst: Arr<number>, src: Arr<number>): Arr<number> { let i = 0; do dst[i] = src[i]; while (src[i++]); return dst; }
export function u_strcat(dst: Arr<number>, src: Arr<number>): Arr<number> { u_strcpy(subArr(dst, u_strlen(dst)), src); return dst; }

// ---------------------------------------------------------------- characters

/** Bits for general categories, whose numbers are the same in ICU and Postgres. */
const bits = (...c: number[]): number => c.reduce((m, x) => m | (1 << x), 0), LETTER = bits(1, 2, 3, 4, 5), DIGIT = bits(9), SPACE = bits(12, 13, 14), OTHER = bits(0, 15, 16, 17, 18), PUNCTUATION = bits(19, 20, 21, 22, 23, 28, 29);
const is = (c: number, m: number): number => ((1 << unicode_category(c >>> 0)) & m ? 1 : 0);
export const u_isdigit = (c: number): number => is(c, DIGIT);
export const u_isalpha = (c: number): number => is(c, LETTER);
export const u_isalnum = (c: number): number => is(c, LETTER | DIGIT);
export const u_isupper = (c: number): number => is(c, bits(1));
export const u_islower = (c: number): number => is(c, bits(2));
export const u_isgraph = (c: number): number => 1 - is(c, bits(0, 15, 16, 18) | SPACE);
export const u_isprint = (c: number): number => 1 - is(c, OTHER);
export const u_ispunct = (c: number): number => is(c, PUNCTUATION);
export const u_isspace = (c: number): number => ((c >= 9 && c <= 13) || (c >= 28 && c <= 31) || c === 0x85 ? 1 : is(c, SPACE));
export const u_isxdigit = (c: number): number => ((c >= 0x41 && c <= 0x46) || (c >= 0x61 && c <= 0x66) || (c >= 0xff21 && c <= 0xff26) || (c >= 0xff41 && c <= 0xff46) ? 1 : is(c, DIGIT));
/** Postgres asks for "cased" alone. */
export const u_hasBinaryProperty = (c: number, _which: number): number => (pg_u_prop_cased(c >>> 0) ? 1 : 0);
export const u_toupper = (c: number): number => unicode_uppercase_simple(c >>> 0);
export const u_tolower = (c: number): number => unicode_lowercase_simple(c >>> 0);

// Ported from ICU 76.1 uloc.cpp, Copyright (C) 2016 and later: Unicode, Inc. and others,
// Copyright (C) 1997-2016, International Business Machines Corporation. Unicode License v3.
//
// Locale IDs are byte strings in ICU. Here they are JS strings with one character per
// UTF-8 byte (see toBytes); only the exported functions of index.ts convert.
import { index } from './data.ts';
import { IcuError, U_ILLEGAL_ARGUMENT_ERROR, U_INTERNAL_PROGRAM_ERROR, U_INVALID_FORMAT_ERROR } from './error.ts';
import { forLanguageTag } from './langtag.ts';

const MAX_LANGUAGE = 11;
const MAX_COUNTRY = 3;
const MAX_VARIANTS = 179;
const MAX_CHARSET = 64;
const KEYWORD_BUFFER = 25;
const MAX_KEYWORDS = 25;

// ICU upper- and lowercases ASCII letters only.
export const lower = (s: string): string => s.replace(/[A-Z]+/g, (x) => x.toLowerCase());
export const upper = (s: string): string => s.replace(/[a-z]+/g, (x) => x.toUpperCase());
export const compareStrings = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function toBytes(s: string): string {
  const nul = s.indexOf('\0');
  if (nul >= 0) s = s.slice(0, nul);
  if (!/[^\x01-\x7f]/.test(s)) return s;
  let r = '';
  for (const b of new TextEncoder().encode(s)) r += String.fromCharCode(b);
  return r;
}

export function fromBytes(s: string): string {
  if (!/[\x80-\xff]/.test(s)) return s;
  return new TextDecoder().decode(Uint8Array.from(s, (c) => c.charCodeAt(0)));
}

const illegal = (): IcuError => new IcuError(U_ILLEGAL_ARGUMENT_ERROR);

// The last subtag does not count.
function shortestSubtag(id: string): number {
  let length = id.length;
  for (const s of id.split(/[-_]/).slice(0, -1)) if (s.length > 0 && s.length < length) length = s.length;
  return length;
}

const hasBCP47Extension = (id: string): boolean => !id.includes('@') && shortestSubtag(id) === 1;

const isSeparator = (c: string): boolean => c === '_' || c === '-';
// charAt gives '' at the end of the string, ICU sees the final NUL there
const isTerminator = (c: string): boolean => c === '' || c === '.' || c === '@';

const own = (table: Record<string, string>, key: string): string => (Object.hasOwn(table, key) ? table[key] : key);

export interface Subtags {
  language: string;
  script: string;
  region: string;
  variant: string;
  /** Where the parser stopped. */
  end: number;
}

function parseLanguage(id: string, out: Subtags): void {
  let at = 0;
  if (id.length === 4 && lower(id) === 'root') at = 4;
  else if (/^und(?:$|[-_@])/i.test(id)) at = 3;

  let len = /[xXiI]/.test(id.charAt(at)) && isSeparator(id.charAt(at + 1)) ? 2 : 0;
  while (!isTerminator(id.charAt(at + len)) && !isSeparator(id.charAt(at + len))) {
    if (len === MAX_LANGUAGE) throw illegal();
    len++;
  }
  out.end = at + len;
  if (len === 0) return;
  let language = lower(id.slice(at, at + len));
  if (len > 1 && isSeparator(language[1])) language = language[0] + '-' + language.slice(2);
  out.language = len === 3 ? own(index.tables.languages3, language) : language;
}

function parseVariant(id: string, at: number, prev: string, out: Subtags): void {
  const read = (from: number, pattern: RegExp): string => {
    let i = from;
    while (!isTerminator(id.charAt(i))) {
      if (i - from >= MAX_VARIANTS) throw illegal();
      i++;
    }
    out.end = i;
    return upper(id.slice(from, i)).replace(pattern, '_');
  };
  out.end = at;
  if (isSeparator(prev)) {
    out.variant = read(at, /-/g);
    if (out.end > at) return;
  }
  if (prev !== '@') {
    const p = id.indexOf('@', at);
    if (p < 0) return;
    at = p + 1;
  }
  out.variant = read(at, /[-,]/g);
}

/** ulocimp_getSubtags; `parts` says how far to go: errors in later parts do not matter to the earlier ones. */
export function getSubtags(id: string, parts: 'language' | 'region' | 'all' = 'all'): Subtags {
  const out: Subtags = { language: '', script: '', region: '', variant: '', end: 0 };
  parseLanguage(id, out);
  if (parts === 'language') return out;
  let at = out.end;
  if (isSeparator(id.charAt(at))) {
    const m = /^[A-Za-z]{4}(?![A-Za-z])/.exec(id.slice(at + 1, at + 6));
    if (m) {
      out.script = upper(m[0][0]) + lower(m[0].slice(1));
      at += 5;
    }
  }
  let hasRegion = false;
  if (isSeparator(id.charAt(at))) {
    let len = 0;
    while (len <= MAX_COUNTRY && !isTerminator(id.charAt(at + 1 + len)) && !isSeparator(id.charAt(at + 1 + len))) len++;
    if (len >= 2 && len <= MAX_COUNTRY) {
      out.region = own(index.tables.countries3, upper(id.slice(at + 1, at + 1 + len)));
      hasRegion = true;
      at += 1 + len;
    }
  }
  out.end = at;
  if (parts === 'region') return out;
  if (isSeparator(id.charAt(at)) && !/^-[tux]-/i.test(id.slice(at, at + 3))) {
    if (!hasRegion && isSeparator(id.charAt(at + 1))) at++;
    const end = out.end;
    parseVariant(id, at + 1, id.charAt(at), out);
    if (out.end === at + 1) out.end = end;
  }
  return out;
}

/** ulocimp_getKeywords on what follows the '@': the pairs sorted by name. */
export function getKeywords(list: string): [name: string, value: string][] {
  const found: [string, string][] = [];
  let pos = 0;
  for (;;) {
    while (list.charAt(pos) === ' ') pos++;
    if (pos >= list.length) break;
    if (found.length === MAX_KEYWORDS) throw new IcuError(U_INTERNAL_PROGRAM_ERROR);
    const equal = list.indexOf('=', pos);
    const semicolon = list.indexOf(';', pos);
    if (equal < 0 || (semicolon >= 0 && semicolon < equal)) throw new IcuError(U_INVALID_FORMAT_ERROR);
    if (equal - pos >= KEYWORD_BUFFER) throw new IcuError(U_INTERNAL_PROGRAM_ERROR);
    const name = lower(list.slice(pos, equal).replace(/ +/g, ''));
    if (name === '') throw new IcuError(U_INVALID_FORMAT_ERROR);
    const rest = semicolon >= 0 ? list.slice(equal + 1, semicolon) : list.slice(equal + 1);
    const value = rest.replace(/^ +| +$/g, '');
    if (value === '') throw new IcuError(U_INVALID_FORMAT_ERROR);
    if (!found.some((x) => x[0] === name)) found.push([name, value]);
    if (semicolon < 0) break;
    pos = semicolon + 1;
  }
  return found.sort((a, b) => compareStrings(a[0], b[0]));
}

const withoutExtension = (id: string): string => (hasBCP47Extension(id) ? forLanguageTag(id) || id : id);

/** uloc_openKeywords: the names, or null when there is no '@'. */
export function keywordNames(id: string): string[] | null {
  id = withoutExtension(id);
  const at = id.indexOf('@', getSubtags(id).end);
  return at < 0 ? null : getKeywords(id.slice(at + 1)).map((x) => x[0]);
}

/** ulocimp_getKeywordValue; '' when the keyword is not there. */
export function getKeywordValue(id: string, keyword: string): string {
  if (!/^[A-Za-z0-9]+$/.test(keyword)) throw illegal();
  keyword = lower(keyword);
  id = withoutExtension(id);
  let start = id.indexOf('@');
  while (start >= 0) {
    start++;
    const equal = id.indexOf('=', start);
    if (equal < 0) throw illegal();
    const name = id.slice(start, equal).replace(/^ +| +$/g, '');
    if (!/^[A-Za-z0-9]+$/.test(name)) throw illegal();
    start = id.indexOf(';', equal);
    if (lower(name) === keyword) {
      const value = id.slice(equal + 1, start < 0 ? undefined : start).replace(/^ +| +$/g, '');
      if (!/^[-_+/A-Za-z0-9]+$/.test(value)) throw illegal();
      return value;
    }
  }
  return '';
}

const canonicalIds: Record<string, string> = {
  art__LOJBAN: 'jbo',
  hy__AREVELA: 'hy',
  hy__AREVMDA: 'hyw',
  zh__GUOYU: 'zh',
  zh__HAKKA: 'hak',
  zh__XIANG: 'hsn',
  zh_GAN: 'gan',
  zh_MIN_NAN: 'nan',
  zh_WUU: 'wuu',
  zh_YUE: 'yue',
};

function canonicalizeWith(id: string, full: boolean): string {
  if (hasBCP47Extension(id)) {
    if (id.includes('_') && !isSeparator(id.charAt(1))) id = id.replaceAll('_', '-');
    id = forLanguageTag(id) || id;
  }
  const sub = getSubtags(id);
  let at = sub.end;
  let fields = 0;
  let tag = sub.language;
  if (tag === 'i-default' && id.startsWith('i-default')) {
    // the default locale of the process
    tag = 'en_US_POSIX';
  } else {
    if (sub.script !== '') {
      fields++;
      tag += '_' + sub.script;
    }
    if (sub.region !== '') {
      fields++;
      tag += '_' + sub.region;
    }
    if (sub.variant !== '') {
      fields++;
      tag += (sub.region === '' ? '__' : '_') + sub.variant;
    }
  }

  // POSIX charset, "mr.utf8"
  if (!full && id.charAt(at) === '.') {
    const p = id.indexOf('@', at);
    const end = p < 0 ? id.length : p;
    if (end - at - 1 > MAX_CHARSET) throw illegal();
    tag += id.slice(at, end);
    at = end;
  }

  at = id.indexOf('@', at);
  const equal = at < 0 ? -1 : id.indexOf('=', at);
  const semicolon = at < 0 ? -1 : id.indexOf(';', at);

  // POSIX variant, "mr@FOO"
  if (at >= 0 && equal < 0) {
    if (!full) {
      tag += id.slice(at);
    } else {
      if (fields < 2 || (fields < 3 && sub.script !== '')) {
        do {
          tag += '_';
          fields++;
        } while (fields < 2);
      }
      const v: Subtags = { language: '', script: '', region: '', variant: '', end: 0 };
      parseVariant(id, at + 1, '@', v);
      if (v.variant !== '') tag += (sub.variant !== '' ? '_' : '') + v.variant;
    }
  }
  if (full && Object.hasOwn(canonicalIds, tag)) tag = canonicalIds[tag];

  if (equal >= 0 && (semicolon < 0 || semicolon > equal)) {
    tag += '@' + getKeywords(id.slice(at + 1)).map(([k, v]) => k + '=' + v).join(';');
  }
  return tag;
}

/** uloc_getName */
export const getName = (id: string): string => canonicalizeWith(id, false);

/** uloc_canonicalize */
export const canonicalize = (id: string): string => canonicalizeWith(id, true);

export interface Locale {
  name: string;
  base: string;
}

/** Locale::init without canonicalization, as for ucol_open. */
export function createLocale(id: string): Locale {
  const name = getName(id);
  // the language field ends at the first '_' before any '@' or '.'
  const at = name.indexOf('@');
  const first = name.indexOf('_');
  const field = first >= 0 && (at < 0 || first < at) ? name.slice(0, first) : name.split(/[@.]/, 1)[0];
  if (field.length > MAX_LANGUAGE) throw illegal();
  const equal = name.indexOf('=');
  return { name, base: at >= 0 && equal > at ? name.slice(0, at) : name };
}

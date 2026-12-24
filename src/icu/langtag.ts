// Ported from ICU 76.1 uloc_tag.cpp, Copyright (C) 2016 and later: Unicode, Inc. and others,
// Copyright (C) 2009-2015, International Business Machines Corporation. Unicode License v3.
import { index } from './data.ts';
import { IcuError, U_ILLEGAL_ARGUMENT_ERROR } from './error.ts';
import { toBcpKey, toBcpType, toLegacyKey, toLegacyType } from './keytype.ts';
import { canonicalize, compareStrings, getKeywordValue, getSubtags, keywordNames, lower, upper } from './locale.ts';

const isLanguage = (s: string): boolean => /^[A-Za-z]{2,8}$/.test(s);
const isExtlang = (s: string): boolean => /^[A-Za-z]{3}$/.test(s);
const isScript = (s: string): boolean => /^[A-Za-z]{4}$/.test(s);
const isRegion = (s: string): boolean => /^(?:[A-Za-z]{2}|[0-9]{3})$/.test(s);
const isVariant = (s: string): boolean => /^(?:[A-Za-z0-9]{5,8}|[0-9][A-Za-z0-9]{3})$/.test(s);
const isSingleton = (s: string): boolean => /^[A-WYZa-wyz0-9]$/.test(s);
const isExtensionSubtag = (s: string): boolean => /^[A-Za-z0-9]{2,8}$/.test(s);
const isExtensionSubtags = (s: string): boolean => /^[A-Za-z0-9]{2,8}(?:-[A-Za-z0-9]{2,8})*$/.test(s);
const isPrivateSubtag = (s: string): boolean => /^[A-Za-z0-9]{1,8}$/.test(s);
const isPrivateSubtags = (s: string): boolean => /^[A-Za-z0-9]{1,8}(?:-[A-Za-z0-9]{1,8})*$/.test(s);
const isUnicodeKey = (s: string): boolean => /^[A-Za-z0-9][A-Za-z]$/.test(s);

const ATTRIBUTE = 'attribute';
const PRIVATE_VARIANT = 'lvariant';

const illegal = (): IcuError => new IcuError(U_ILLEGAL_ARGUMENT_ERROR);

interface Extension {
  key: string;
  value: string;
}

/** Sorted insertion; false when the key is already there. */
function addExtension(list: Extension[], ext: Extension, compare: (a: string, b: string) => number): boolean {
  for (let i = 0; i < list.length; i++) {
    const c = compare(ext.key, list[i].key);
    if (c === 0) return false;
    if (c < 0) {
      list.splice(i, 0, ext);
      return true;
    }
  }
  list.push(ext);
  return true;
}

/** The order of extensions in a language tag. */
function compareForTag(a: string, b: string): number {
  if (a.length === 1 && b.length === 1) {
    if (a === b) return 0;
    if (a === 'x') return 1;
    if (b === 'x') return -1;
    return a.charCodeAt(0) - b.charCodeAt(0);
  }
  if (a.length === 1) return a.charCodeAt(0) - 0x75;
  if (b.length === 1) return 0x75 - b.charCodeAt(0);
  if (a === b) return 0;
  if (b === ATTRIBUTE) return 1;
  if (a === ATTRIBUTE) return -1;
  return compareStrings(a, b);
}

function addAttribute(list: string[], attribute: string): boolean {
  if (list.includes(attribute)) return false;
  list.push(attribute);
  list.sort(compareStrings);
  return true;
}

// ---------------------------------------------------------------- BCP 47 -> locale ID

interface LanguageTag {
  language: string;
  extlang: string[];
  script: string;
  region: string;
  variants: string[];
  extensions: Extension[];
  privateUse: string;
  /** Has everything been understood? */
  complete: boolean;
}

const LANG = 1;
const EXTL = 2;
const SCRT = 4;
const REGN = 8;
const VART = 16;
const EXTS = 32;
const EXTV = 64;
const PRIV = 128;

function replaceIrregular(tag: string): string {
  for (const table of [index.tables.legacyTags, index.tables.redundantTags]) {
    for (const old of Object.keys(table)) {
      if (lower(tag.slice(0, old.length)) === old && (tag.length === old.length || tag[old.length] === '-')) {
        return table[old] + tag.slice(old.length);
      }
    }
  }
  return tag;
}

function parseTag(tag: string): LanguageTag {
  const t: LanguageTag = {
    language: '', extlang: [], script: '', region: '', variants: [], extensions: [], privateUse: '',
    complete: tag === '',
  };
  if (tag.length < 2) return t;
  tag = replaceIrregular(tag);

  let next = LANG | PRIV;
  let pos = 0; // -1 after the last subtag
  let subtag = '';
  let end = 0;
  let extension: Extension | null = null;
  let valueStart = -1;
  let valueEnd = -1;
  let privateVariant = false;
  let good = 0; // end of the last valid part

  const advance = (): number => {
    const start = pos;
    const p = tag.indexOf('-', start);
    end = p < 0 ? tag.length : p;
    pos = p < 0 ? -1 : p + 1;
    subtag = tag.slice(start, end);
    return start;
  };
  // false when the pending extension has no value or is a duplicate
  const closeExtension = (): boolean => {
    if (extension === null) return true;
    const e = extension;
    extension = null;
    if (valueStart < 0) return false;
    e.value = lower(tag.slice(valueStart, valueEnd));
    if (!addExtension(t.extensions, e, compareStrings)) return false;
    good = valueEnd;
    return true;
  };

  while (pos >= 0) {
    const start = advance();
    if (next & LANG && isLanguage(subtag)) {
      t.language = lower(subtag);
      good = end;
      next = SCRT | REGN | VART | EXTS | PRIV | (subtag.length <= 3 ? EXTL : 0);
      continue;
    }
    if (next & EXTL && isExtlang(subtag)) {
      t.extlang.push(lower(subtag));
      good = end;
      next = (t.extlang.length < 3 ? EXTL : 0) | SCRT | REGN | VART | EXTS | PRIV;
      continue;
    }
    if (next & SCRT && isScript(subtag)) {
      t.script = upper(subtag[0]) + lower(subtag.slice(1));
      good = end;
      next = REGN | VART | EXTS | PRIV;
      continue;
    }
    if (next & REGN && isRegion(subtag)) {
      t.region = upper(subtag);
      good = end;
      next = VART | EXTS | PRIV;
      continue;
    }
    if (next & VART && (isVariant(subtag) || (privateVariant && isPrivateSubtag(subtag)))) {
      const v = upper(subtag);
      if (t.variants.includes(v)) break;
      t.variants.push(v);
      good = end;
      next = VART | EXTS | PRIV;
      continue;
    }
    if (next & EXTS && isSingleton(subtag)) {
      if (!closeExtension()) break;
      extension = { key: lower(subtag), value: '' };
      valueStart = valueEnd = -1;
      next = EXTV;
      continue;
    }
    if (next & EXTV && isExtensionSubtag(subtag)) {
      if (valueStart < 0) valueStart = start;
      valueEnd = end;
      next = EXTS | EXTV | PRIV;
      continue;
    }
    if (next & PRIV && lower(subtag) === 'x') {
      if (!closeExtension() || pos < 0) break;
      const privateStart = pos;
      let privateEnd = -1;
      while (pos >= 0) {
        advance();
        if (subtag.startsWith(PRIVATE_VARIANT)) {
          next = VART;
          privateVariant = true;
          break;
        }
        if (!isPrivateSubtag(subtag)) break;
        good = privateEnd = end;
      }
      if (next === VART) continue;
      if (privateEnd > privateStart) t.privateUse = lower(tag.slice(privateStart, privateEnd));
    }
    break;
  }
  closeExtension();
  t.complete = good === tag.length;
  return t;
}

/** The value of a u extension: attributes and key-type pairs. Returns whether it holds va-posix. */
function addUnicodeKeywords(value: string, list: Extension[], variantExists: boolean): boolean {
  const own: Extension[] = [];
  const subtags = value.split('-');
  const attributes: string[] = [];
  let posix = false;
  let i = 0;
  for (; i < subtags.length && !isUnicodeKey(subtags[i]); i++) addAttribute(attributes, subtags[i]);
  if (attributes.length > 0) own.push({ key: ATTRIBUTE, value: attributes.join('-') });
  while (i < subtags.length) {
    const bcpKey = subtags[i++];
    const types: string[] = [];
    while (i < subtags.length && !isUnicodeKey(subtags[i])) types.push(subtags[i++]);
    const key = toLegacyKey(bcpKey);
    if (key === null) throw illegal();
    let type = 'yes';
    if (types.length > 0) {
      const legacy = toLegacyType(key, types.join('-'));
      if (legacy === null) throw illegal();
      type = legacy;
    }
    if (!variantExists && key === 'va' && type === 'posix') posix = true;
    else addExtension(own, { key, value: type }, compareStrings); // the first of several counts
  }
  for (const e of own) addExtension(list, e, compareStrings);
  return posix;
}

/** uloc_forLanguageTag: what can be parsed; the rest is ignored unless the whole tag is wanted. */
export function forLanguageTag(tag: string, whole = false): string {
  const t = parseTag(tag);
  if (whole && !t.complete) throw illegal();
  const language = t.extlang.length > 0 ? t.extlang[0] : t.language;
  let id = language === 'und' ? '' : language;
  if (t.script !== '') id += '_' + t.script;
  if (t.region !== '') id += '_' + t.region;
  if (t.variants.length > 0) id += (t.region === '' ? '__' : '_') + t.variants.sort(compareStrings).join('_');

  if (t.extensions.length > 0 || t.privateUse !== '') {
    if (id === '' && t.extensions.length > 0) id = 'und';
    const keywords: Extension[] = [];
    let posix = false;
    for (const e of t.extensions) {
      if (e.key === 'u') {
        posix = addUnicodeKeywords(e.value, keywords, t.variants.length > 0 || posix);
      } else if (!addExtension(keywords, e, compareStrings)) {
        throw illegal();
      }
    }
    if (t.privateUse !== '' && !addExtension(keywords, { key: 'x', value: t.privateUse }, compareStrings)) throw illegal();
    if (posix) id += '_POSIX';
    if (keywords.length > 0) id += '@' + keywords.map((k) => k.key + '=' + k.value).join(';');
  }
  return id;
}

// ---------------------------------------------------------------- locale ID -> BCP 47

/** Part of a tag, '' when that part of the ID is not valid; an error if strict. */
function check(strict: boolean, ok: boolean): boolean {
  if (!ok && strict) throw illegal();
  return ok;
}

function variantTags(variant: string, strict: boolean): { tags: string; posix: boolean } {
  let posix = false;
  const found: string[] = [];
  if (variant !== '') {
    for (const part of variant.split(/[-_]/)) {
      if (part === '') {
        check(strict, false);
        continue;
      }
      const v = lower(part);
      if (isVariant(v)) {
        if (v === 'posix' && variant.length === v.length) posix = true;
        else if (check(strict, !found.includes(v))) found.push(v);
      } else {
        check(strict, false);
        if (isPrivateSubtag(v)) break; // privateVariantTags() does these
      }
    }
  }
  return { tags: found.sort(compareStrings).map((v) => '-' + v).join(''), posix };
}

function privateVariantTags(variant: string, strict: boolean): string {
  let out = '';
  for (const part of variant.split(/[-_]/)) {
    if (part === '') continue;
    const v = lower(part);
    if (!check(strict, isPrivateSubtag(v))) break;
    if (out === '') {
      if (!isVariant(v)) out = '-x-' + PRIVATE_VARIANT + '-' + v;
    } else {
      out += '-' + v;
    }
  }
  return out;
}

function keywordTags(id: string, strict: boolean, posix: boolean): string {
  const extensions: Extension[] = [];
  const attributes: string[] = [];
  for (const key of keywordNames(id) ?? []) {
    let value: string;
    try {
      value = getKeywordValue(id, key);
    } catch (e) {
      if (strict) throw e instanceof IcuError ? illegal() : e;
      continue;
    }
    let ext: Extension;
    if (key === ATTRIBUTE) {
      const list = value.split('-');
      for (let n = 0; n < 2 && list[list.length - 1] === ''; n++) list.pop();
      for (const a of list) check(strict, addAttribute(attributes, a));
      ext = { key: ATTRIBUTE, value: '' };
    } else if (key.length > 1) {
      const bcpKey = toBcpKey(key);
      if (!check(strict, bcpKey !== null)) continue;
      const type = toBcpType(key, value);
      if (!check(strict, type !== null)) continue;
      ext = { key: bcpKey!, value: type! };
    } else {
      if (!check(strict, key === 'x' ? isPrivateSubtags(value) : isSingleton(key) && isExtensionSubtags(value))) continue;
      ext = { key, value };
    }
    check(strict, addExtension(extensions, ext, compareForTag));
  }
  if (posix) addExtension(extensions, { key: 'va', value: 'posix' }, compareForTag);

  let out = '';
  let started = false;
  for (const e of extensions) {
    if (!started && e.key.length > 1) {
      out += '-u';
      started = true;
    }
    if (e.key === ATTRIBUTE) {
      for (const a of attributes) out += '-' + a;
    } else {
      out += '-' + e.key;
      if (e.value !== 'true' && e.value !== 'yes') out += '-' + e.value;
    }
  }
  return out;
}

/** uloc_toLanguageTag */
export function toLanguageTag(original: string, strict: boolean): string {
  const id = canonicalize(original);
  if (id.startsWith('@')) {
    // only private use
    let names: string[] = [];
    try {
      names = keywordNames(id) ?? [];
    } catch (e) {
      if (!(e instanceof IcuError)) throw e;
    }
    if (names.length === 1 && names[0] === 'x') {
      const value = getKeywordValue(original, 'x');
      if (isPrivateSubtags(value)) return 'und-x-' + value;
      check(strict, false);
    }
  }

  const { language, script, region } = getSubtags(id, 'region');
  let tag = 'und';
  if (language !== '' && check(strict, isLanguage(language))) {
    tag = Object.hasOwn(index.tables.tagLanguages, language) ? index.tables.tagLanguages[language] : language;
  }
  if (script !== '' && check(strict, isScript(script))) tag += '-' + script;
  if (region !== '' && check(strict, isRegion(region))) {
    tag += '-' + (Object.hasOwn(index.tables.tagRegions, region) ? index.tables.tagRegions[region] : region);
  }
  const { variant } = getSubtags(id);
  const { tags, posix } = variantTags(variant, strict);
  tag += tags;
  tag += keywordTags(id, strict, posix);
  tag += privateVariantTags(variant, strict);
  return tag;
}

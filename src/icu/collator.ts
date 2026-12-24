// Ported from ICU 76.1 rulebasedcollator.cpp and coll.cpp, Copyright (C) 1996 and later: Unicode, Inc.
// and others, Copyright (C) 1996-2015, International Business Machines Corporation. Unicode License v3.
import { Builder } from './builder.ts';
import { type CollationData, REORDER_FIRST, SCRIPT_UNKNOWN } from './collation.ts';
import { compareFirst, compareIdentical, compareUpToQuaternary } from './compare.ts';
import { IcuError, U_ILLEGAL_ARGUMENT_ERROR, U_UNSUPPORTED_ERROR, U_ZERO_ERROR } from './error.ts';
import { BAIL_OUT_RESULT, compareUTF8, compareUTF16, updateFastLatin } from './fastlatin.ts';
import { CollationIterator } from './iterator.ts';
import { Bytes, writeIdenticalLevel, writeSortKey } from './keys.ts';
import { getRoot, loadRules, loadTailoring } from './loader.ts';
import { createLocale, getKeywordValue, lower, toBytes } from './locale.ts';
import type { Tailoring, Version } from './reader.ts';
import { groupCode, scriptCode } from './scripts.ts';
import * as S from './settings.ts';

const UCA_VERSION = 9; // UCOL_RUNTIME_VERSION and UCOL_BUILDER_VERSION

const key = new Bytes();

export class Collator {
  /** U_USING_DEFAULT_WARNING if there is no data for the locale or the collation type. */
  warning = U_ZERO_ERROR;
  private tailoring: Tailoring;
  private data: CollationData;
  private settings: S.Settings;
  private left: CollationIterator;
  private right: CollationIterator;

  constructor(tailoring: Tailoring, settings = tailoring.settings) {
    this.tailoring = tailoring;
    this.data = tailoring.data;
    this.settings = settings;
    this.left = new CollationIterator(this.data);
    this.right = new CollationIterator(this.data);
  }

  /** ucol_strcollUTF8: -1, 0 or 1 */
  compareUTF8(a: Uint8Array, aFrom: number, aTo: number, b: Uint8Array, bFrom: number, bTo: number): number {
    const { data, settings } = this;
    // Skip the common beginning.
    let i = aFrom;
    let j = bFrom;
    while (i !== aTo && j !== bTo && a[i] === b[j]) {
      ++i;
      ++j;
    }
    if (i === aTo && j === bTo) return 0;
    if (i !== aFrom) {
      if ((i !== aTo && (a[i] & 0xc0) === 0x80) || (j !== bTo && (b[j] & 0xc0) === 0x80)) {
        do --i;
        while (i > aFrom && (a[i] & 0xc0) === 0x80);
      }
      // The next character may belong to the one before it.
      if (i !== aFrom) {
        const numeric = (settings.options & S.NUMERIC) !== 0;
        j = i - aFrom + bFrom;
        if (
          (i !== aTo && data.isUnsafeBackward(codePoint(a, i, aTo), numeric)) ||
          (j !== bTo && data.isUnsafeBackward(codePoint(b, j, bTo), numeric))
        ) {
          do i = previous(a, aFrom, i);
          while (i > aFrom && data.isUnsafeBackward(codePoint(a, i, aTo), numeric));
        }
      }
      j = i - aFrom + bFrom;
    }

    const { fastLatinOptions } = settings;
    let result = BAIL_OUT_RESULT;
    if (fastLatinOptions >= 0 && (i === aTo || a[i] <= 0xc5) && (j === bTo || b[j] <= 0xc5)) {
      result = compareUTF8(data.fastLatinTable, settings.fastLatinPrimaries, fastLatinOptions, a, i, aTo, b, j, bTo);
    }
    if (result === 0 && settings.options >> S.STRENGTH_SHIFT !== S.IDENTICAL) return 0;
    if (result === 0 || result === BAIL_OUT_RESULT) {
      const numeric = (settings.options & S.NUMERIC) !== 0;
      if (result === BAIL_OUT_RESULT) {
        const c = i === aTo ? -1 : codePoint(a, i, aTo);
        const d = compareFirst(data, settings, c, j === bTo ? -1 : codePoint(b, j, bTo));
        if (d !== 0) return d;
      }
      const checkFCD = (settings.options & S.CHECK_FCD) !== 0;
      this.left.setUTF8(a, aFrom, i, aTo, numeric, checkFCD);
      this.right.setUTF8(b, bFrom, j, bTo, numeric, checkFCD);
      return this.compareIterators(result);
    }
    return result;
  }

  /** ucol_strcoll: -1, 0 or 1 */
  compare(a: string, b: string): number {
    if (a === b) return 0;
    const { data, settings } = this;
    const numeric = (settings.options & S.NUMERIC) !== 0;
    let i = 0;
    while (i !== a.length && i !== b.length && a.charCodeAt(i) === b.charCodeAt(i)) ++i;
    if (
      i !== 0 &&
      ((i !== a.length && data.isUnsafeBackward(a.charCodeAt(i), numeric)) ||
        (i !== b.length && data.isUnsafeBackward(b.charCodeAt(i), numeric)))
    ) {
      do --i;
      while (i > 0 && data.isUnsafeBackward(a.charCodeAt(i), numeric));
    }

    const { fastLatinOptions } = settings;
    let result = BAIL_OUT_RESULT;
    if (fastLatinOptions >= 0 && (i === a.length || a.charCodeAt(i) < 0x180) && (i === b.length || b.charCodeAt(i) < 0x180)) {
      result = compareUTF16(data.fastLatinTable, fastLatinOptions, a, b, i);
    }
    if (result === 0 && settings.options >> S.STRENGTH_SHIFT !== S.IDENTICAL) return 0;
    if (result === 0 || result === BAIL_OUT_RESULT) {
      if (result === BAIL_OUT_RESULT) {
        const c = i === a.length ? -1 : a.codePointAt(i);
        const d = compareFirst(data, settings, c, i === b.length ? -1 : b.codePointAt(i));
        if (d !== 0) return d;
      }
      const checkFCD = (settings.options & S.CHECK_FCD) !== 0;
      this.left.setUTF16(a, i, numeric, checkFCD);
      this.right.setUTF16(b, i, numeric, checkFCD);
      return this.compareIterators(result);
    }
    return result;
  }

  private compareIterators(result: number): number {
    const { left, right, settings } = this;
    if (result === BAIL_OUT_RESULT) {
      result = compareUpToQuaternary(left, right, settings);
      if (result !== 0 || settings.options >> S.STRENGTH_SHIFT !== S.IDENTICAL) return result;
      left.rewind();
      right.rewind();
    }
    return compareIdentical(left, right);
  }

  private writeKey(s: string, max: number): void {
    const { data, left, settings } = this;
    const { options } = settings;
    left.setUTF16(s, 0, (options & S.NUMERIC) !== 0, (options & S.CHECK_FCD) !== 0);
    key.length = 0;
    writeSortKey(left, data.compressibleBytes, settings, key, max);
    if (options >> S.STRENGTH_SHIFT === S.IDENTICAL && key.length <= max) writeIdenticalLevel(s, key);
  }

  /** ucol_getSortKey, with the 0 at the end */
  sortKey(s: string): Uint8Array {
    this.writeKey(s, Infinity);
    key.push(0);
    return key.bytes.slice(0, key.length);
  }

  /** The first n bytes of the sort key (without the 0 at its end), as from ucol_nextSortKeyPart. */
  sortKeyPart(s: string, n: number): Uint8Array {
    this.writeKey(s, n);
    return key.bytes.slice(0, Math.min(n, key.length));
  }

  /** ucol_getVersion */
  get version(): Version {
    const [a, b, c, d] = this.tailoring.version;
    return [(a + (UCA_VERSION << 4) + (UCA_VERSION >> 4)) & 0xff, b, c, d];
  }

  /** ucol_getRules: the tailoring without the rules of the root collation. */
  get rules(): string {
    return this.tailoring.rules;
  }

  // ---- settings, with the values of UColAttributeValue ----

  private set(change: (settings: S.Settings, defaults: number) => void): void {
    const settings = this.settings.clone();
    change(settings, this.tailoring.settings.options);
    updateFastLatin(this.data, settings);
    this.settings = settings;
  }

  private flag(bit: number): number {
    return (this.settings.options & bit) === 0 ? S.OFF : S.ON;
  }

  get strength(): number {
    return this.settings.strength;
  }

  set strength(value: number) {
    this.set((settings, defaults) => settings.setStrength(value, defaults));
  }

  get backwards(): number {
    return this.flag(S.BACKWARD_SECONDARY);
  }

  set backwards(value: number) {
    this.set((settings, defaults) => settings.setFlag(S.BACKWARD_SECONDARY, value, defaults));
  }

  get caseLevel(): number {
    return this.flag(S.CASE_LEVEL);
  }

  set caseLevel(value: number) {
    this.set((settings, defaults) => settings.setFlag(S.CASE_LEVEL, value, defaults));
  }

  get normalization(): number {
    return this.flag(S.CHECK_FCD);
  }

  set normalization(value: number) {
    this.set((settings, defaults) => settings.setFlag(S.CHECK_FCD, value, defaults));
  }

  get numeric(): number {
    return this.flag(S.NUMERIC);
  }

  set numeric(value: number) {
    this.set((settings, defaults) => settings.setFlag(S.NUMERIC, value, defaults));
  }

  get caseFirst(): number {
    const bits = this.settings.options & S.CASE_FIRST_AND_UPPER_MASK;
    return bits === 0 ? S.OFF : bits === S.CASE_FIRST ? S.LOWER_FIRST : S.UPPER_FIRST_VALUE;
  }

  set caseFirst(value: number) {
    this.set((settings, defaults) => settings.setCaseFirst(value, defaults));
  }

  get alternate(): number {
    return (this.settings.options & S.ALTERNATE_MASK) === 0 ? S.NON_IGNORABLE : S.SHIFTED_VALUE;
  }

  set alternate(value: number) {
    this.set((settings, defaults) => settings.setAlternate(value, defaults));
  }

  /** A reorder code from 0x1000 (space) to 0x1003 (currency). */
  get maxVariable(): number {
    return REORDER_FIRST + this.settings.maxVariable;
  }

  set maxVariable(code: number) {
    this.set((settings, defaults) => {
      settings.setMaxVariable(code === S.DEFAULT ? code : code < REORDER_FIRST ? NaN : code - REORDER_FIRST, defaults);
      settings.variableTop = this.data.lastPrimaryForGroup(REORDER_FIRST + settings.maxVariable);
    });
  }

  /** Script and reorder codes. */
  get reorderCodes(): number[] {
    return Array.from(this.settings.reorderCodes);
  }

  set reorderCodes(codes: number[]) {
    if (codes.length === 1 && codes[0] === SCRIPT_UNKNOWN) codes = [];
    const { settings } = this;
    if (codes.length === settings.reorderCodes.length && codes.every((x, i) => x === settings.reorderCodes[i])) return;
    if (codes.length === 1 && codes[0] === S.DEFAULT) codes = Array.from(this.tailoring.settings.reorderCodes);
    this.set((changed) => changed.setReordering(this.data, codes));
  }
}

/** The code point at i, which is not in the middle of a character. */
function codePoint(s: Uint8Array, i: number, to: number): number {
  const c = s[i];
  if (c <= 0x7f) return c;
  if (c >= 0xc2 && ++i !== to) {
    const t = s[i] ^ 0x80;
    if (t > 0x3f) return 0xfffd;
    if (c < 0xe0) return ((c & 0x1f) << 6) | t;
    if (++i === to) return 0xfffd;
    const u = s[i] ^ 0x80;
    if (u > 0x3f) return 0xfffd;
    if (c < 0xf0) {
      const point = ((c & 0xf) << 12) | (t << 6) | u;
      return point >= 0x800 && (point & 0xf800) !== 0xd800 ? point : 0xfffd;
    }
    if (++i === to || c > 0xf4) return 0xfffd;
    const v = s[i] ^ 0x80;
    if (v > 0x3f) return 0xfffd;
    const point = ((c & 7) << 18) | (t << 12) | (u << 6) | v;
    if (point >= 0x10000 && point <= 0x10ffff) return point;
  }
  return 0xfffd;
}

/** Start of the character before i, or of the maximal part of an ill-formed sequence. */
function previous(s: Uint8Array, from: number, i: number): number {
  let at = --i;
  if ((s[at] & 0xc0) !== 0x80) return at;
  for (let length = 2; at > from && length <= 4; ++length) {
    const lead = s[--at];
    if ((lead & 0xc0) === 0x80) continue;
    if (lead < 0xc2 || lead > 0xf4 || length > (lead < 0xe0 ? 2 : lead < 0xf0 ? 3 : 4)) return i;
    // the first trail byte has a smaller range after some lead bytes
    const t = s[at + 1];
    if (
      (lead === 0xe0 && t < 0xa0) || (lead === 0xed && t > 0x9f) ||
      (lead === 0xf0 && t < 0x90) || (lead === 0xf4 && t > 0x8f)
    ) {
      return i;
    }
    return at;
  }
  return i;
}

const attributeValues: Record<string, number> = {
  primary: S.PRIMARY,
  secondary: S.SECONDARY,
  tertiary: S.TERTIARY,
  quaternary: S.QUATERNARY,
  identical: S.IDENTICAL,
  no: S.OFF,
  yes: S.ON,
  shifted: S.SHIFTED_VALUE,
  'non-ignorable': S.NON_IGNORABLE,
  lower: S.LOWER_FIRST,
  upper: S.UPPER_FIRST_VALUE,
};

const attributes = [
  ['colStrength', 'strength'],
  ['colBackwards', 'backwards'],
  ['colCaseLevel', 'caseLevel'],
  ['colCaseFirst', 'caseFirst'],
  ['colAlternate', 'alternate'],
  ['colNormalization', 'normalization'],
  ['colNumeric', 'numeric'],
] as const;

const MAX_VALUE = 1023;

function setAttributes(collator: Collator, locale: string): void {
  const value = (keyword: string): string => {
    const v = getKeywordValue(locale, keyword);
    if (v.length > MAX_VALUE) throw new IcuError(U_ILLEGAL_ARGUMENT_ERROR);
    return v;
  };
  const known = <T>(x: T | undefined): T => {
    if (x === undefined) throw new IcuError(U_ILLEGAL_ARGUMENT_ERROR);
    return x;
  };
  for (const deprecated of ['colHiraganaQuaternary', 'variableTop']) {
    if (value(deprecated) !== '') throw new IcuError(U_UNSUPPORTED_ERROR);
  }
  try {
    for (const [keyword, attribute] of attributes) {
      const v = lower(value(keyword));
      if (v !== '') collator[attribute] = known(Object.hasOwn(attributeValues, v) ? attributeValues[v] : undefined);
    }
    const reorder = value('colReorder');
    if (reorder !== '') {
      collator.reorderCodes = reorder.split('-').map((name) => known(name.length === 4 ? scriptCode(name) : groupCode(name)));
    }
    const maxVariable = value('kv');
    if (maxVariable !== '') collator.maxVariable = known(groupCode(maxVariable));
  } catch (error) {
    // whatever it was
    throw error instanceof IcuError ? new IcuError(U_ILLEGAL_ARGUMENT_ERROR) : error;
  }
}

/** ucol_open */
export function openCollator(id: string): Collator {
  const locale = createLocale(toBytes(id));
  const { tailoring, warning } = loadTailoring(locale);
  const collator = new Collator(tailoring);
  collator.warning = warning;
  if (locale.name !== locale.base) setAttributes(collator, locale.name);
  return collator;
}

/** ucol_openRules */
export function openRules(rules: string, strength = S.DEFAULT, normalization = S.DEFAULT): Collator {
  const collator = new Collator(new Builder(getRoot()).build(rules, loadRules));
  if (strength !== S.DEFAULT) collator.strength = strength;
  if (normalization !== S.DEFAULT) collator.normalization = normalization;
  return collator;
}

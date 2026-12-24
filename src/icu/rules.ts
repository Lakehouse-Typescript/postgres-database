// Ported from ICU 76.1 collationruleparser.cpp, Copyright (C) 2013 and later: Unicode, Inc. and
// others, Copyright (C) 2013-2015, International Business Machines Corporation. Unicode License v3.
import { type CollationData, REORDER_FIRST, SCRIPT_UNKNOWN } from './collation.ts';
import { IcuError, U_INVALID_FORMAT_ERROR, U_INVARIANT_CONVERSION_ERROR } from './error.ts';
import { forLanguageTag } from './langtag.ts';
import { getKeywordValue, getName, lower } from './locale.ts';
import {
  getNorm16,
  isDecompNoAlgorithmic,
  JAMO_VT,
  MIN_NORMAL_MAYBE_YES,
  minCompNoMaybeCP,
  minMaybeYes,
  minNoNoCompNoMaybeCC,
  minYesNo,
} from './normalizer.ts';
import { groupCode, scriptCode } from './scripts.ts';
import * as S from './settings.ts';
import { parseUnicodeSet, type UnicodeSet } from './unicodeset.ts';

/** Starts the string for a special reset position, before a unit POSITION_BASE + index. */
export const POSITION_LEAD = '\ufffe';
export const POSITION_BASE = 0x2800;
export const positions = [
  'first tertiary ignorable',
  'last tertiary ignorable',
  'first secondary ignorable',
  'last secondary ignorable',
  'first primary ignorable',
  'last primary ignorable',
  'first variable',
  'last variable',
  'first regular',
  'last regular',
  'first implicit',
  'last implicit',
  'first trailing',
  'last trailing',
];

export interface Sink {
  /** The strength is IDENTICAL without [before n]. */
  addReset(strength: number, position: string): void;
  addRelation(strength: number, prefix: string, s: string, extension: string): void;
  suppressContractions(set: UnicodeSet): void;
  optimize(set: UnicodeSet): void;
}

/** The rules of a collation type, for [import]. */
export type Importer = (locale: string, type: string) => string;

const NOT_A_TAG = 'expected language tag in [import langTag]';
const MAX_KEYWORDS_LENGTH = 96;

const isWhiteSpace = (c: number): boolean =>
  (c >= 9 && c <= 13) || c === 0x20 || c === 0x85 || c === 0x200e || c === 0x200f || c === 0x2028 || c === 0x2029;

/** ASCII punctuation and symbols */
const isSyntax = (c: number): boolean =>
  c >= 0x21 && c <= 0x7e && (c <= 0x2f || (c >= 0x3a && c <= 0x40) || (c >= 0x5b && c <= 0x60) || c >= 0x7b);

const isSurrogate = (c: number): boolean => (c & 0x1ff800) === 0xd800;
const isForbidden = (c: number): boolean => c >= 0xfffd && c <= 0xffff;
const width = (c: number): number => (c > 0xffff ? 2 : 1);

function hasNFCBoundaryBefore(c: number): boolean {
  if (c < minCompNoMaybeCP) return true;
  const norm16 = getNorm16(c);
  return norm16 < minNoNoCompNoMaybeCC || isDecompNoAlgorithmic(norm16);
}

/** Has no decomposition and combining class 0. */
function isInert(c: number): boolean {
  const norm16 = getNorm16(c);
  return norm16 < minYesNo || norm16 === JAMO_VT || (minMaybeYes <= norm16 && norm16 <= MIN_NORMAL_MAYBE_YES);
}

interface Operator {
  strength: number;
  starred: boolean;
  end: number;
}

const onOff: Record<string, number> = { on: S.ON, off: S.OFF };

/** The settings with their values. */
const settingValues: Record<string, Record<string, number>> = {
  strength: { 1: S.PRIMARY, 2: S.SECONDARY, 3: S.TERTIARY, 4: S.QUATERNARY, I: S.IDENTICAL },
  alternate: { 'non-ignorable': S.NON_IGNORABLE, shifted: S.SHIFTED_VALUE },
  maxVariable: { space: 0, punct: 1, symbol: 2, currency: 3 },
  caseFirst: { off: S.OFF, lower: S.LOWER_FIRST, upper: S.UPPER_FIRST_VALUE },
  caseLevel: onOff,
  normalization: onOff,
  numericOrdering: onOff,
  hiraganaQ: onOff,
};

export class RuleParser {
  private base: CollationData;
  private settings: S.Settings;
  private sink: Sink;
  private importer: Importer;
  private rules = '';
  /** Start of the current reset, relation, setting: where errors are. */
  private at = 0;

  constructor(base: CollationData, settings: S.Settings, sink: Sink, importer: Importer) {
    this.base = base;
    this.settings = settings;
    this.sink = sink;
    this.importer = importer;
  }

  parse(rules: string): void {
    this.rules = rules;
    this.at = 0;
    while (this.at < rules.length) {
      const c = rules[this.at];
      if (c === '&') this.parseRuleChain();
      else if (c === '[') this.parseSetting();
      else if (c === '#') this.at = this.skipComment(this.at + 1);
      else if (c === '@') {
        // the same as [backwards 2]
        this.settings.setFlag(S.BACKWARD_SECONDARY, S.ON, 0);
        ++this.at;
      } else if (c === '!' || isWhiteSpace(c.charCodeAt(0))) ++this.at; // "!" was for Thai and Lao
      else throw this.error('expected a reset or setting or comment');
    }
  }

  private error(reason: string): IcuError {
    return new IcuError(U_INVALID_FORMAT_ERROR, reason, this.at);
  }

  /** For errors from the builder. */
  private located<T>(action: () => T): T {
    try {
      return action();
    } catch (error) {
      if (error instanceof IcuError) error.offset = this.at;
      throw error;
    }
  }

  // ---- & reset < relation ... ----

  private parseRuleChain(): void {
    const resetStrength = this.parseReset();
    let isFirst = true;
    for (;;) {
      const operator = this.parseOperator();
      if (operator === null) {
        if (this.rules[this.at] === '#') {
          this.at = this.skipComment(this.at + 1);
          continue;
        }
        if (isFirst) throw this.error('reset not followed by a relation');
        return;
      }
      const { strength, starred, end } = operator;
      if (resetStrength < S.IDENTICAL) {
        if (isFirst && strength !== resetStrength) {
          throw this.error('reset-before strength differs from its first relation');
        }
        if (strength < resetStrength) throw this.error('reset-before strength followed by a stronger relation');
      }
      if (starred) this.parseStarred(strength, end);
      else this.parseRelation(strength, end);
      isFirst = false;
    }
  }

  private parseReset(): number {
    const { rules } = this;
    let i = this.skipWhiteSpace(this.at + 1);
    let strength = S.IDENTICAL;
    if (rules.startsWith('[before', i)) {
      const j = this.skipWhiteSpace(i + 7);
      const digit = rules.charCodeAt(j) - 0x31;
      if (j > i + 7 && digit >= 0 && digit <= 2 && rules[j + 1] === ']') {
        strength = S.PRIMARY + digit;
        i = this.skipWhiteSpace(j + 2);
      }
    }
    if (i >= rules.length) throw this.error('reset without position');
    const [position, end] = rules[i] === '[' ? this.parseSpecialPosition(i) : this.parseRelationString(i);
    this.located(() => this.sink.addReset(strength, position));
    this.at = end;
    return strength;
  }

  private parseOperator(): Operator | null {
    const { rules } = this;
    this.at = this.skipWhiteSpace(this.at);
    let end = this.at + 1;
    let strength: number;
    switch (rules[this.at]) {
      case '<':
        strength = S.PRIMARY;
        while (strength < S.QUATERNARY && rules[end] === '<') {
          ++strength;
          ++end;
        }
        break;
      case '=':
        strength = S.IDENTICAL;
        break;
      case ';':
        return { strength: S.SECONDARY, starred: false, end };
      case ',':
        return { strength: S.TERTIARY, starred: false, end };
      default:
        return null;
    }
    const starred = rules[end] === '*';
    return { strength, starred, end: starred ? end + 1 : end };
  }

  /** prefix | s / extension, where prefix and extension are optional. */
  private parseRelation(strength: number, i: number): void {
    const { rules } = this;
    let prefix = '';
    let extension = '';
    let [s, end] = this.parseRelationString(i);
    if (rules[end] === '|') {
      prefix = s;
      [s, end] = this.parseRelationString(end + 1);
    }
    if (rules[end] === '/') [extension, end] = this.parseRelationString(end + 1);
    if (prefix !== '' && !(hasNFCBoundaryBefore(prefix.codePointAt(0)) && hasNFCBoundaryBefore(s.codePointAt(0)))) {
      throw this.error("in 'prefix|str', prefix and str must each start with an NFC boundary");
    }
    this.located(() => this.sink.addRelation(strength, prefix, s, extension));
    this.at = end;
  }

  /** <*abcx-z */
  private parseStarred(strength: number, i: number): void {
    const add = (c: number): void => {
      this.located(() => this.sink.addRelation(strength, '', String.fromCodePoint(c), ''));
    };
    let [s, end] = this.parseString(this.skipWhiteSpace(i));
    if (s === '') throw this.error('missing starred-relation string');
    let previous = -1;
    let j = 0;
    for (;;) {
      while (j < s.length) {
        const c = s.codePointAt(j);
        if (!isInert(c)) throw this.error('starred-relation string is not all NFD-inert');
        add(c);
        j += width(c);
        previous = c;
      }
      if (this.rules[end] !== '-') break;
      if (previous < 0) throw this.error('range without start in starred-relation string');
      [s, end] = this.parseString(end + 1);
      if (s === '') throw this.error('range without end in starred-relation string');
      const last = s.codePointAt(0);
      if (last < previous) throw this.error('range start greater than end in starred-relation string');
      while (++previous <= last) {
        if (!isInert(previous)) throw this.error('starred-relation string range is not all NFD-inert');
        if (isSurrogate(previous)) throw this.error('starred-relation string range contains a surrogate');
        if (isForbidden(previous)) throw this.error('starred-relation string range contains U+FFFD, U+FFFE or U+FFFF');
        add(previous);
      }
      previous = -1;
      j = width(last);
    }
    this.at = this.skipWhiteSpace(end);
  }

  private parseRelationString(i: number): [s: string, end: number] {
    const [s, end] = this.parseString(this.skipWhiteSpace(i));
    if (s === '') throw this.error('missing relation string');
    return [s, this.skipWhiteSpace(end)];
  }

  /** Text with '...' and \ up to white space or a syntax character. */
  private parseString(i: number): [s: string, end: number] {
    const { rules } = this;
    let s = '';
    while (i < rules.length) {
      const c = rules.charCodeAt(i);
      if (rules[i] === "'") {
        if (rules[++i] === "'") {
          s += rules[i++];
          continue;
        }
        for (;;) {
          if (i === rules.length) throw this.error('quoted literal text missing terminating apostrophe');
          if (rules[i] === "'" && rules[++i] !== "'") break;
          s += rules[i++];
        }
      } else if (rules[i] === '\\') {
        if (++i === rules.length) throw this.error('backslash escape at the end of the rule string');
        const escaped = String.fromCodePoint(rules.codePointAt(i));
        s += escaped;
        i += escaped.length;
      } else if (isSyntax(c) || isWhiteSpace(c)) {
        break;
      } else {
        s += rules[i++];
      }
    }
    for (const x of s) {
      const c = x.codePointAt(0);
      if (isSurrogate(c)) throw this.error('string contains an unpaired surrogate');
      if (isForbidden(c)) throw this.error('string contains U+FFFD, U+FFFE or U+FFFF');
    }
    return [s, i];
  }

  private parseSpecialPosition(i: number): [s: string, end: number] {
    const [words, end] = this.readWords(i + 1);
    if (this.rules[end] === ']') {
      const name = words === 'top' ? 'last regular' : words === 'variable top' ? 'last variable' : words;
      const position = positions.indexOf(name);
      if (position >= 0) return [POSITION_LEAD + String.fromCharCode(POSITION_BASE + position), end + 1];
    }
    throw this.error('not a valid special reset position');
  }

  // ---- [setting value] ----

  private parseSetting(): void {
    const { rules, settings } = this;
    const [words, end] = this.readWords(this.at + 1);
    if (words === '' || end < 0) throw this.error("expected a setting/option at '['");
    if (rules[end] === '[') {
      const [set, setEnd] = this.parseSet(end);
      if (words === 'optimize') this.located(() => this.sink.optimize(set));
      else if (words === 'suppressContractions') this.located(() => this.sink.suppressContractions(set));
      else throw this.error('not a valid setting/option');
      this.at = setEnd;
      return;
    }
    if (rules[end] !== ']') throw this.error('not a valid setting/option');

    const space = words.lastIndexOf(' ');
    const name = words.slice(0, Math.max(space, 0));
    const value = words.slice(space + 1);
    if (words === 'reorder' || words.startsWith('reorder ')) {
      this.parseReordering(words.split(' ').slice(1));
    } else if (words === 'backwards 2') {
      settings.setFlag(S.BACKWARD_SECONDARY, S.ON, 0);
    } else if (name === 'import') {
      this.import(value);
    } else {
      const values = Object.hasOwn(settingValues, name) ? settingValues[name] : {};
      if (!Object.hasOwn(values, value)) throw this.error('not a valid setting/option');
      this.set(name, values[value]);
    }
    this.at = end + 1;
  }

  private set(name: string, value: number): void {
    const { settings } = this;
    switch (name) {
      case 'strength':
        return settings.setStrength(value, 0);
      case 'alternate':
        return settings.setAlternate(value, 0);
      case 'maxVariable':
        settings.setMaxVariable(value, 0);
        settings.variableTop = this.base.lastPrimaryForGroup(REORDER_FIRST + value);
        return;
      case 'caseFirst':
        return settings.setCaseFirst(value, 0);
      case 'caseLevel':
        return settings.setFlag(S.CASE_LEVEL, value, 0);
      case 'normalization':
        return settings.setFlag(S.CHECK_FCD, value, 0);
      case 'numericOrdering':
        return settings.setFlag(S.NUMERIC, value, 0);
      case 'hiraganaQ':
        if (value === S.ON) throw this.error('[hiraganaQ on] is not supported');
    }
  }

  private parseReordering(names: string[]): void {
    const codes = names.map((name) => {
      if (/[^\0-\x7f]/.test(name)) throw new IcuError(U_INVARIANT_CONVERSION_ERROR);
      name = name.split('\0', 1)[0];
      const code = groupCode(name) ?? scriptCode(name) ?? (lower(name) === 'others' ? SCRIPT_UNKNOWN : undefined);
      if (code === undefined) throw this.error('unknown script or reorder code');
      return code;
    });
    this.settings.setReordering(this.base, codes);
  }

  private import(tag: string): void {
    let locale: string;
    let type: string;
    try {
      if (/[^\x01-\x7f]/.test(tag)) throw new IcuError(U_INVARIANT_CONVERSION_ERROR);
      const id = forLanguageTag(tag, true);
      locale = getName(id.split('@', 1)[0]);
      type = getKeywordValue(id, 'collation') || 'standard';
      if (locale.length >= MAX_KEYWORDS_LENGTH) throw this.error(NOT_A_TAG);
    } catch (error) {
      throw error instanceof IcuError ? this.error(NOT_A_TAG) : error;
    }
    if (locale === '') locale = 'root';
    else if (locale.startsWith('_')) locale = 'und' + locale;

    const { rules, at } = this;
    try {
      const imported = this.importer(locale, type);
      this.parse(imported);
    } catch (error) {
      if (!(error instanceof IcuError)) throw error;
      throw new IcuError(error.code, error.reason || '[import langTag] failed', at);
    }
    this.rules = rules;
    this.at = at;
  }

  private parseSet(start: number): [set: UnicodeSet, end: number] {
    const { rules } = this;
    let level = 0;
    let end = start;
    do {
      if (end === rules.length) throw this.error('unbalanced UnicodeSet pattern brackets');
      if (rules[end] === '[') ++level;
      else if (rules[end] === ']') --level;
      ++end;
    } while (level !== 0);
    const set = parseUnicodeSet(rules.slice(start, end));
    if (set === null) throw this.error('not a valid UnicodeSet pattern');
    end = this.skipWhiteSpace(end);
    if (rules[end] !== ']') throw this.error("missing option-terminating ']' after UnicodeSet pattern");
    return [set, end + 1];
  }

  /** Words up to a syntax character, with single spaces between them; the end is -1 if there is none. */
  private readWords(i: number): [words: string, end: number] {
    const { rules } = this;
    let words = '';
    i = this.skipWhiteSpace(i);
    for (;;) {
      if (i >= rules.length) return [words, -1];
      const c = rules.charCodeAt(i);
      if (isSyntax(c) && rules[i] !== '-' && rules[i] !== '_') return [words.replace(/ $/, ''), i];
      if (isWhiteSpace(c)) {
        words += ' ';
        i = this.skipWhiteSpace(i + 1);
      } else {
        words += rules[i++];
      }
    }
  }

  /** The start of the next line. */
  private skipComment(i: number): number {
    const { rules } = this;
    while (i < rules.length) if (/[\n\f\r\x85\u2028\u2029]/.test(rules[i++])) break;
    return i;
  }

  private skipWhiteSpace(i: number): number {
    while (i < this.rules.length && isWhiteSpace(this.rules.charCodeAt(i))) ++i;
    return i;
  }
}

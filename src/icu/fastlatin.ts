// Ported from ICU 76.1 collationfastlatin.cpp, Copyright (C) 2013 and later: Unicode, Inc. and others,
// Copyright (C) 2013-2015, International Business Machines Corporation. Unicode License v3.
//
// Compares text of U+0000..U+017F and U+2000..U+203F with 16-bit mini CEs from a table. For anything
// that does not fit in there the result is BAIL_OUT_RESULT, and the caller takes the normal way.
import { type CollationData, REORDER_DIGIT, REORDER_FIRST, SCRIPT_LATIN } from './collation.ts';
import {
  ALTERNATE_MASK,
  BACKWARD_SECONDARY,
  CASE_FIRST,
  CASE_LEVEL,
  NUMERIC,
  PRIMARY,
  SECONDARY,
  type Settings,
  sortsUpperCaseFirst,
  STRENGTH_SHIFT,
  TERTIARY,
  UPPER_FIRST,
} from './settings.ts';

export const VERSION = 2;
export const LATIN_LIMIT = 0x180;
export const PUNCT_START = 0x2000;
export const PUNCT_LIMIT = 0x2040;
export const NUM_FAST_CHARS = LATIN_LIMIT + 0x40;

// mini CE bits
export const SHORT_PRIMARY_MASK = 0xfc00;
export const INDEX_MASK = 0x3ff;
export const SECONDARY_MASK = 0x3e0;
export const CASE_MASK = 0x18;
const LONG_PRIMARY_MASK = 0xfff8;
const TERTIARY_MASK = 7;
export const CONTRACTION = 0x400;
export const EXPANSION = 0x800;
export const MIN_LONG = 0xc00;
export const MAX_LONG = 0xff8;
export const MIN_SHORT = 0x1000;
export const MAX_SHORT = 0xfc00;
export const COMMON_SEC = 0xa0;
export const MIN_SEC_HIGH = 0x180;
const SEC_OFFSET = 0x20;
export const LOWER_CASE = 8;
const TER_OFFSET = 0x20;
export const MERGE_WEIGHT = 3;
const EOS = 2;
export const BAIL_OUT = 1;
export const CONTR_CHAR_MASK = 0x1ff;
export const CONTR_LENGTH_SHIFT = 9;

const both = (x: number): number => (x << 16) | x;
const TWO_SHORT_PRIMARIES_MASK = both(SHORT_PRIMARY_MASK);
const TWO_LONG_PRIMARIES_MASK = both(LONG_PRIMARY_MASK);
const TWO_SECONDARIES_MASK = both(SECONDARY_MASK);
const TWO_CASES_MASK = both(CASE_MASK);
const TWO_TERTIARIES_MASK = both(TERTIARY_MASK);
const TWO_LOWER_CASES = both(LOWER_CASE);
const FFFF_CE = MAX_SHORT | COMMON_SEC | LOWER_CASE;

export const BAIL_OUT_RESULT = -2;

/** To be called after each change of the settings. */
export function updateFastLatin(data: CollationData, settings: Settings): void {
  settings.fastLatinOptions = fastLatinOptions(data, settings, settings.fastLatinPrimaries);
}

/** Fills the table of primaries for these settings. Returns the options for compare, or -1. */
function fastLatinOptions(data: CollationData, settings: Settings, primaries: Uint16Array): number {
  const { fastLatinHeader: header, fastLatinTable: table } = data;
  if (header === null) return -1;
  let miniVarTop = MIN_LONG - 1;
  if ((settings.options & ALTERNATE_MASK) !== 0) {
    const i = 1 + settings.maxVariable;
    if (i >= (header[0] & 0xff)) return -1;
    miniVarTop = header[i];
  }

  let digitsAreReordered = false;
  if (settings.reorderTable !== null) {
    let prevStart = 0;
    let beforeDigitStart = 0;
    let digitStart = 0;
    let afterDigitStart = 0;
    for (let group = REORDER_FIRST; group < REORDER_FIRST + 8; ++group) {
      const start = settings.reorder(data.firstPrimaryForGroup(group));
      if (group === REORDER_DIGIT) {
        beforeDigitStart = prevStart;
        digitStart = start;
      } else if (start !== 0) {
        // the groups up to Latin must stay in this order
        if (start < prevStart) return -1;
        if (digitStart !== 0 && afterDigitStart === 0 && prevStart === beforeDigitStart) afterDigitStart = start;
        prevStart = start;
      }
    }
    const latinStart = settings.reorder(data.firstPrimaryForGroup(SCRIPT_LATIN));
    if (latinStart < prevStart) return -1;
    if (afterDigitStart === 0) afterDigitStart = latinStart;
    digitsAreReordered = !(beforeDigitStart < digitStart && digitStart < afterDigitStart);
  }

  for (let c = 0; c < LATIN_LIMIT; ++c) {
    const p = table[c];
    primaries[c] = p >= MIN_SHORT ? p & SHORT_PRIMARY_MASK : p > miniVarTop ? p & LONG_PRIMARY_MASK : 0;
  }
  if (digitsAreReordered || (settings.options & NUMERIC) !== 0) primaries.fill(0, 0x30, 0x3a);
  return (miniVarTop << 16) | settings.options;
}

/** Set by contraction() when the next character belongs to it. */
let matched = false;

/**
 * The mini CEs of a contraction, two CEs with the second one in the upper half.
 * next is the index of the following character: -1 for none or one that never is in a contraction.
 */
function contraction(table: Uint16Array, ce: number, next: number): number {
  let index = NUM_FAST_CHARS + (ce & INDEX_MASK);
  matched = false;
  if (next >= 0) {
    // suffixes in ascending order after the default mapping, ended by an entry for 0x1ff
    let i = index;
    let head = table[i];
    let x: number;
    do {
      i += head >> CONTR_LENGTH_SHIFT;
      head = table[i];
      x = head & CONTR_CHAR_MASK;
    } while (x < next);
    if (x === next) {
      index = i;
      matched = true;
    }
  }
  const length = table[index] >> CONTR_LENGTH_SHIFT;
  if (length === 1) return BAIL_OUT;
  return length === 2 ? table[index + 1] : (table[index + 2] << 16) | table[index + 1];
}

function expansion(table: Uint16Array, ce: number): number {
  const index = NUM_FAST_CHARS + (ce & INDEX_MASK);
  return (table[index + 1] << 16) | table[index];
}

// The index in the table for U+FFFE, U+FFFF and for a character that is not in the table.
const FFFE_INDEX = 0x1c0;
const FFFF_INDEX = 0x1c1;
const OTHER_INDEX = 0x1c2;

/** The end of the character read by index8. */
let end8 = 0;

/** The table index of the UTF-8 character at pos, which is not ASCII. */
function index8(s: Uint8Array, pos: number, limit: number): number {
  const c = s[pos];
  if (c <= 0xc5) {
    if (c < 0xc2 || pos + 1 === limit) return OTHER_INDEX;
    const t = s[pos + 1];
    if ((t & 0xc0) !== 0x80) return OTHER_INDEX;
    end8 = pos + 2;
    return ((c - 0xc2) << 6) + t;
  }
  if (pos + 2 < limit) {
    end8 = pos + 3;
    const t = s[pos + 2];
    if (c === 0xe2 && s[pos + 1] === 0x80 && (t & 0xc0) === 0x80) return LATIN_LIMIT - 0x80 + t;
    if (c === 0xef && s[pos + 1] === 0xbf && t >= 0xbe) {
      if (t === 0xbe) return FFFE_INDEX;
      if (t === 0xbf) return FFFF_INDEX;
    }
  }
  return OTHER_INDEX;
}

/** Table indexes of the two strings, for all but the first pass over UTF-8. */
let left16 = new Uint16Array(256);
let right16 = new Uint16Array(256);

function grow(length: number): void {
  if (length > left16.length) {
    left16 = new Uint16Array(length * 2);
    right16 = new Uint16Array(length * 2);
  }
}

function indexes8(s: Uint8Array, pos: number, limit: number, to: Uint16Array): number {
  let length = 0;
  while (pos < limit) {
    const c = s[pos];
    if (c <= 0x7f) {
      to[length++] = c;
      ++pos;
    } else {
      to[length++] = index8(s, pos, limit);
      pos = end8;
    }
  }
  return length;
}

/** Stops at the first character that is not in the table. */
function indexes16(s: string, pos: number, to: Uint16Array): number {
  let length = 0;
  while (pos < s.length) {
    let c = s.charCodeAt(pos++);
    if (c >= LATIN_LIMIT) {
      if (PUNCT_START <= c && c < PUNCT_LIMIT) c = c - PUNCT_START + LATIN_LIMIT;
      else if (c >= 0xfffe) c = c - 0xfffe + FFFE_INDEX;
      else {
        to[length++] = OTHER_INDEX;
        break;
      }
    }
    to[length++] = c;
  }
  return length;
}

const isDigit = (c: number): boolean => c <= 0x39 && c >= 0x30;

/** The primaries of the next characters with any; the position after them is in end8. */
function nextPrimaries8(
  table: Uint16Array, primaries: Uint16Array, variableTop: number, options: number,
  s: Uint8Array, pos: number, limit: number,
): number {
  while (pos !== limit) {
    let c = s[pos];
    if (c <= 0x7f) {
      ++pos;
    } else {
      c = index8(s, pos, limit);
      pos = end8;
      if (c >= FFFE_INDEX) {
        end8 = pos;
        return c === FFFE_INDEX ? MERGE_WEIGHT : c === FFFF_INDEX ? MAX_SHORT : BAIL_OUT;
      }
    }
    if (c < LATIN_LIMIT) {
      const p = primaries[c];
      if (p !== 0) {
        end8 = pos;
        return p;
      }
      if (isDigit(c) && (options & NUMERIC) !== 0) return BAIL_OUT;
    }
    let pair = table[c];
    if (pair < MIN_LONG && pair >= CONTRACTION) {
      if (pair >= EXPANSION) {
        pair = expansion(table, pair);
      } else {
        let next = -1;
        let nextEnd = pos;
        if (pos !== limit) {
          next = s[pos];
          if (next <= 0x7f) {
            ++nextEnd;
          } else {
            next = index8(s, pos, limit);
            nextEnd = end8;
            if (next === OTHER_INDEX) return BAIL_OUT;
            if (next >= FFFE_INDEX) next = -1;
          }
        }
        pair = contraction(table, pair, next);
        if (matched) pos = nextEnd;
      }
      if (pair === BAIL_OUT) return BAIL_OUT;
    }
    pair = getPrimaries(variableTop, pair);
    if (pair !== 0) {
      end8 = pos;
      return pair;
    }
  }
  end8 = pos;
  return EOS;
}

/** The end of the characters read by nextPair16. */
let end16 = 0;

/** The mini CEs of the next character with any. */
function nextPair16(table: Uint16Array, s: Uint16Array, pos: number, limit: number): number {
  if (pos === limit) {
    end16 = pos;
    return EOS;
  }
  const c = s[pos++];
  end16 = pos;
  if (c >= FFFE_INDEX) return c === FFFE_INDEX ? MERGE_WEIGHT : c === FFFF_INDEX ? FFFF_CE : BAIL_OUT;
  const ce = table[c];
  if (ce >= MIN_LONG || ce < CONTRACTION) return ce;
  if (ce >= EXPANSION) return expansion(table, ce);
  let next = pos !== limit ? s[pos] : -1;
  if (next >= FFFE_INDEX) {
    if (next === OTHER_INDEX) return BAIL_OUT;
    next = -1;
  }
  const pair = contraction(table, ce, next);
  if (matched) end16 = pos + 1;
  return pair;
}

const isPair = (pair: number): boolean => pair >>> 16 !== 0;

function getPrimaries(variableTop: number, pair: number): number {
  const ce = pair & 0xffff;
  if (ce >= MIN_SHORT) return pair & TWO_SHORT_PRIMARIES_MASK;
  if (ce > variableTop) return pair & TWO_LONG_PRIMARIES_MASK;
  return ce >= MIN_LONG ? 0 : pair; // variable or special
}

function getSecondaries(variableTop: number, pair: number): number {
  const ce = pair & 0xffff;
  if (!isPair(pair)) {
    if (ce >= MIN_SHORT) {
      const sec = ce & SECONDARY_MASK;
      // a high secondary weight stands for a second CE
      return sec < MIN_SEC_HIGH ? sec + SEC_OFFSET : ((sec + SEC_OFFSET) << 16) | (COMMON_SEC + SEC_OFFSET);
    }
    if (ce > variableTop) return COMMON_SEC + SEC_OFFSET;
    return ce >= MIN_LONG ? 0 : pair;
  }
  if (ce >= MIN_SHORT) return (pair & TWO_SECONDARIES_MASK) + both(SEC_OFFSET);
  return ce > variableTop ? both(COMMON_SEC + SEC_OFFSET) : 0;
}

function getCases(variableTop: number, strengthIsPrimary: boolean, pair: number): number {
  const ce = pair & 0xffff;
  if (!isPair(pair)) {
    if (ce >= MIN_SHORT) {
      const cases = ce & CASE_MASK;
      return !strengthIsPrimary && (ce & SECONDARY_MASK) >= MIN_SEC_HIGH ? cases | (LOWER_CASE << 16) : cases;
    }
    if (ce > variableTop) return LOWER_CASE;
    return ce >= MIN_LONG ? 0 : pair;
  }
  if (ce >= MIN_SHORT) {
    return strengthIsPrimary && (pair & (SHORT_PRIMARY_MASK << 16)) === 0 ? pair & CASE_MASK : pair & TWO_CASES_MASK;
  }
  return ce > variableTop ? TWO_LOWER_CASES : 0;
}

function getTertiaries(variableTop: number, withCaseBits: boolean, pair: number): number {
  const ce = pair & 0xffff;
  if (!isPair(pair)) {
    if (ce >= MIN_SHORT) {
      const ter = (ce & (withCaseBits ? CASE_MASK | TERTIARY_MASK : TERTIARY_MASK)) + TER_OFFSET;
      if ((ce & SECONDARY_MASK) < MIN_SEC_HIGH) return ter;
      return ter | ((withCaseBits ? LOWER_CASE | TER_OFFSET : TER_OFFSET) << 16);
    }
    if (ce > variableTop) return ((ce & TERTIARY_MASK) + TER_OFFSET) | (withCaseBits ? LOWER_CASE : 0);
    return ce >= MIN_LONG ? 0 : pair;
  }
  if (ce >= MIN_SHORT) {
    return (pair & (withCaseBits ? TWO_CASES_MASK | TWO_TERTIARIES_MASK : TWO_TERTIARIES_MASK)) + both(TER_OFFSET);
  }
  if (ce > variableTop) return ((pair & TWO_TERTIARIES_MASK) + both(TER_OFFSET)) | (withCaseBits ? TWO_LOWER_CASES : 0);
  return 0;
}

/** The primary of a variable CE, the highest one for others. */
function getQuaternaries(variableTop: number, pair: number): number {
  const ce = pair & 0xffff;
  if (!isPair(pair)) {
    if (ce >= MIN_SHORT) {
      return (ce & SECONDARY_MASK) >= MIN_SEC_HIGH ? TWO_SHORT_PRIMARIES_MASK : SHORT_PRIMARY_MASK;
    }
    if (ce > variableTop) return SHORT_PRIMARY_MASK;
    return ce >= MIN_LONG ? ce & LONG_PRIMARY_MASK : pair;
  }
  return ce > variableTop ? TWO_SHORT_PRIMARIES_MASK : pair & TWO_LONG_PRIMARIES_MASK;
}

export function compareUTF8(
  table: Uint16Array, primaries: Uint16Array, allOptions: number,
  a: Uint8Array, aFrom: number, aTo: number, b: Uint8Array, bFrom: number, bTo: number,
): number {
  const variableTop = allOptions >>> 16;
  const options = allOptions & 0xffff;
  let aPos = aFrom;
  let bPos = bFrom;
  let aPair = 0;
  let bPair = 0;
  for (;;) {
    if (aPair === 0) {
      let c: number;
      if (aPos !== aTo && (c = a[aPos]) <= 0x7f && (aPair = primaries[c]) !== 0) {
        ++aPos;
      } else {
        aPair = nextPrimaries8(table, primaries, variableTop, options, a, aPos, aTo);
        if (aPair === BAIL_OUT) return BAIL_OUT_RESULT;
        aPos = end8;
      }
    }
    if (bPair === 0) {
      let c: number;
      if (bPos !== bTo && (c = b[bPos]) <= 0x7f && (bPair = primaries[c]) !== 0) {
        ++bPos;
      } else {
        bPair = nextPrimaries8(table, primaries, variableTop, options, b, bPos, bTo);
        if (bPair === BAIL_OUT) return BAIL_OUT_RESULT;
        bPos = end8;
      }
    }
    if (aPair === bPair) {
      if (aPair === EOS) break;
      aPair = bPair = 0;
      continue;
    }
    const d = (aPair & 0xffff) - (bPair & 0xffff);
    if (d !== 0) return d < 0 ? -1 : 1;
    aPair >>>= 16;
    bPair >>>= 16;
  }
  if (options >> STRENGTH_SHIFT === PRIMARY && (options & CASE_LEVEL) === 0) return 0;

  // all characters are in the table
  grow(Math.max(aTo - aFrom, bTo - bFrom));
  const aLength = indexes8(a, aFrom, aTo, left16);
  const bLength = indexes8(b, bFrom, bTo, right16);
  return compareLowerLevels(table, variableTop, options, left16, aLength, right16, bLength);
}

export function compareUTF16(
  table: Uint16Array, allOptions: number, a: string, b: string, from: number,
): number {
  const variableTop = allOptions >>> 16;
  const options = allOptions & 0xffff;
  grow(Math.max(a.length, b.length));
  const left = left16;
  const right = right16;
  const aLength = indexes16(a, from, left);
  const bLength = indexes16(b, from, right);
  let aPos = 0;
  let bPos = 0;
  let aPair = 0;
  let bPair = 0;
  for (;;) {
    while (aPair === 0) {
      if ((options & NUMERIC) !== 0 && aPos !== aLength && isDigit(left[aPos])) return BAIL_OUT_RESULT;
      aPair = nextPair16(table, left, aPos, aLength);
      if (aPair === BAIL_OUT) return BAIL_OUT_RESULT;
      aPair = getPrimaries(variableTop, aPair);
      aPos = end16;
    }
    while (bPair === 0) {
      if ((options & NUMERIC) !== 0 && bPos !== bLength && isDigit(right[bPos])) return BAIL_OUT_RESULT;
      bPair = nextPair16(table, right, bPos, bLength);
      if (bPair === BAIL_OUT) return BAIL_OUT_RESULT;
      bPair = getPrimaries(variableTop, bPair);
      bPos = end16;
    }
    if (aPair === bPair) {
      if (aPair === EOS) break;
      aPair = bPair = 0;
      continue;
    }
    const d = (aPair & 0xffff) - (bPair & 0xffff);
    if (d !== 0) return d < 0 ? -1 : 1;
    aPair >>>= 16;
    bPair >>>= 16;
  }
  if (options >> STRENGTH_SHIFT === PRIMARY && (options & CASE_LEVEL) === 0) return 0;
  return compareLowerLevels(table, variableTop, options, left, aLength, right, bLength);
}

/** The mini CE of a character that starts contractions, 0 if there is one here or if it has two mini CEs. */
function withoutContraction(table: Uint16Array, ce: number, s: Uint16Array, pos: number, limit: number): number {
  if (ce < CONTRACTION || ce >= EXPANSION) return 0;
  const next = pos !== limit && s[pos] < FFFE_INDEX ? s[pos] : -1;
  const pair = contraction(table, ce, next);
  return matched || isPair(pair) ? 0 : pair;
}

/**
 * Finds the first difference of secondary and tertiary weights where all characters have just one
 * mini CE, so that the weights of both strings are in the same places. Otherwise the result is -2.
 */
function compareSimple(
  table: Uint16Array, strength: number,
  left: Uint16Array, aLength: number, right: Uint16Array, bLength: number,
): number {
  if (aLength !== bLength) return BAIL_OUT_RESULT;
  let secondary = 0;
  let tertiary = 0;
  for (let i = 0; i < aLength; ++i) {
    const c = left[i];
    const d = right[i];
    if (c >= FFFE_INDEX || d >= FFFE_INDEX) return BAIL_OUT_RESULT;
    let x = table[c];
    let y = table[d];
    if (x < MIN_LONG && (x = withoutContraction(table, x, left, i + 1, aLength)) < MIN_LONG) return BAIL_OUT_RESULT;
    if (y < MIN_LONG && (y = withoutContraction(table, y, right, i + 1, bLength)) < MIN_LONG) return BAIL_OUT_RESULT;
    if (x === y) continue;
    if (x < MIN_SHORT || y < MIN_SHORT) {
      if (tertiary === 0) tertiary = (x & TERTIARY_MASK) - (y & TERTIARY_MASK);
      continue;
    }
    if (secondary === 0) {
      let s = x & SECONDARY_MASK;
      let t = y & SECONDARY_MASK;
      if (s !== t) {
        // a high weight comes after a common one, and is greater than the common one of the next character
        if (s < MIN_SEC_HIGH) s <<= 10;
        else s |= COMMON_SEC << 10;
        if (t < MIN_SEC_HIGH) t <<= 10;
        else t |= COMMON_SEC << 10;
        secondary = s - t;
      }
    }
    if (tertiary === 0) tertiary = (x & TERTIARY_MASK) - (y & TERTIARY_MASK);
  }
  const d = secondary !== 0 || strength === SECONDARY ? secondary : tertiary;
  return d === 0 ? 0 : d < 0 ? -1 : 1;
}

const CASES = -1;

function levelWeights(level: number, options: number, variableTop: number, pair: number): number {
  switch (level) {
    case SECONDARY:
      return getSecondaries(variableTop, pair);
    case CASES:
      return getCases(variableTop, options >> STRENGTH_SHIFT === PRIMARY, pair);
    case TERTIARY:
      return getTertiaries(variableTop, (options & (CASE_LEVEL | CASE_FIRST)) === CASE_FIRST, pair);
    default:
      return getQuaternaries(variableTop, pair);
  }
}

/** Difference on one level below the primary one. */
function compareLevel(
  table: Uint16Array, variableTop: number, options: number, level: number,
  left: Uint16Array, aLength: number, right: Uint16Array, bLength: number,
): number {
  let aPos = 0;
  let bPos = 0;
  let aPair = 0;
  let bPair = 0;
  for (;;) {
    while (aPair === 0) {
      aPair = levelWeights(level, options, variableTop, nextPair16(table, left, aPos, aLength));
      aPos = end16;
    }
    while (bPair === 0) {
      bPair = levelWeights(level, options, variableTop, nextPair16(table, right, bPos, bLength));
      bPos = end16;
    }
    if (aPair === bPair) {
      if (aPair === EOS) return 0;
      aPair = bPair = 0;
      continue;
    }
    let aWeight = aPair & 0xffff;
    let bWeight = bPair & 0xffff;
    if (aWeight !== bWeight) {
      if (level === TERTIARY && sortsUpperCaseFirst(options)) {
        // the end and the merge weight stay lowest
        if (aWeight > MERGE_WEIGHT) aWeight ^= CASE_MASK;
        if (bWeight > MERGE_WEIGHT) bWeight ^= CASE_MASK;
      }
      return aWeight < bWeight ? -1 : 1;
    }
    if (aPair === EOS) return 0;
    aPair >>>= 16;
    bPair >>>= 16;
  }
}

function compareLowerLevels(
  table: Uint16Array, variableTop: number, options: number,
  left: Uint16Array, aLength: number, right: Uint16Array, bLength: number,
): number {
  const strength = options >> STRENGTH_SHIFT;
  if (
    strength >= SECONDARY && variableTop < MIN_LONG &&
    (options & (BACKWARD_SECONDARY | CASE_LEVEL | CASE_FIRST)) === 0
  ) {
    const d = compareSimple(table, strength, left, aLength, right, bLength);
    if (d !== BAIL_OUT_RESULT) return d;
  }
  if (strength >= SECONDARY) {
    const d = compareLevel(table, variableTop, options, SECONDARY, left, aLength, right, bLength);
    // comparing backwards is not supported here
    if (d !== 0) return (options & BACKWARD_SECONDARY) !== 0 ? BAIL_OUT_RESULT : d;
  }
  if ((options & CASE_LEVEL) !== 0) {
    const d = compareLevel(table, variableTop, options, CASES, left, aLength, right, bLength);
    if (d !== 0) return (options & UPPER_FIRST) === 0 ? d : -d;
  }
  if (strength <= SECONDARY) return 0;
  const d = compareLevel(table, variableTop, options, TERTIARY, left, aLength, right, bLength);
  if (d !== 0 || strength <= TERTIARY) return d;
  return compareLevel(table, variableTop, options, TERTIARY + 1, left, aLength, right, bLength);
}

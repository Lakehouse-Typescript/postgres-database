// Ported from ICU 76.1 collationfastlatinbuilder.cpp, Copyright (C) 2013 and later: Unicode, Inc. and
// others, Copyright (C) 2013-2015, International Business Machines Corporation. Unicode License v3.
import * as C from './collation.ts';
import type { CE, CollationData } from './collation.ts';
import * as F from './fastlatin.ts';
import { readCharsTrie } from './triebuilder.ts';

/** Space, punctuation, symbols and currency: the ones that can be variable. */
const NUM_SPECIAL_GROUPS = 4;
const HEADER_LENGTH = 1 + NUM_SPECIAL_GROUPS;

const LONG_INC = 8;
const SHORT_INC = 0x400;
const SEC_INC = 0x20;
const MAX_SEC_BEFORE = 4 * SEC_INC;
const MIN_SEC_AFTER = F.COMMON_SEC + SEC_INC;
const MAX_SEC_AFTER = MIN_SEC_AFTER + 5 * SEC_INC;
const MAX_TER_AFTER = 7;
const CASE_BITS = 0xc000;

type Pair = [first: CE, second: CE];
/** For each following character its CEs, null if they do not fit. The first entry is the default. */
type Contraction = [x: number, pair: Pair | null][];

const ZERO: CE = [0, 0];
const isZero = ([hi, lo]: CE): boolean => hi === 0 && lo === 0;

/** A CE without its case bits as text that sorts like the CE. */
const keyOf = ([hi, lo]: CE): string =>
  (hi >>> 0).toString(16).padStart(8, '0') + ((lo & ~CASE_BITS) >>> 0).toString(16).padStart(8, '0');

function charIndex(c: number): number {
  if (c < F.LATIN_LIMIT) return c;
  return F.PUNCT_START <= c && c < F.PUNCT_LIMIT ? c - F.PUNCT_START + F.LATIN_LIMIT : -1;
}

class Builder {
  private data: CollationData;
  private specialPrimaries: number[];
  private firstShort: number;
  private lastLatin: number;
  private characters: ({ pair: Pair | null } | { contraction: Contraction })[] = [];
  private miniCEs = new Map<string, number>();
  private table: number[] = [];

  constructor(data: CollationData, specialPrimaries: number[], firstShort: number) {
    this.data = data;
    this.specialPrimaries = specialPrimaries;
    this.firstShort = firstShort;
    this.lastLatin = data.lastPrimaryForGroup(C.SCRIPT_LATIN) >>> 0;
  }

  build(): Uint16Array | null {
    this.table = [(F.VERSION << 8) | HEADER_LENGTH, 0, 0, 0, 0];
    this.collect();
    if (!this.assignMiniCEs()) return null;
    this.writeCharacters();
    this.writeContractions();
    return Uint16Array.from(this.table);
  }

  // ---- the CEs of the characters ----

  private collect(): void {
    for (let i = 0; i < F.NUM_FAST_CHARS; ++i) {
      const c = i < F.LATIN_LIMIT ? i : i - F.LATIN_LIMIT + F.PUNCT_START;
      let { data } = this;
      let ce32 = data.trie.get(c);
      if (ce32 === C.FALLBACK_CE32) {
        data = data.base;
        ce32 = data.trie.get(c);
      }
      ce32 = data.finalCE32(ce32);
      if (C.hasCE32Tag(ce32, C.CONTRACTION_TAG)) {
        this.characters.push({ contraction: this.getContraction(data, ce32) });
        continue;
      }
      const pair = this.getPair(data, c, ce32);
      if (pair !== null) this.addUnique(pair);
      // U+0000 always counts as a contraction, so that the end of a text can be told from it.
      this.characters.push(c === 0 ? { contraction: [[F.CONTR_CHAR_MASK, pair]] } : { pair });
    }
  }

  private addUnique(pair: Pair | null): void {
    for (const ce of pair ?? []) if (!isZero(ce)) this.miniCEs.set(keyOf(ce), 0);
  }

  private getContraction(data: CollationData, ce32: number): Contraction {
    const index = ce32 >>> 13;
    const list: Contraction = [];
    const add = (x: number, pair: Pair | null): void => {
      this.addUnique(pair);
      list.push([x, pair]);
    };
    add(F.CONTR_CHAR_MASK, this.getPair(data, -1, data.readCE32(index)));
    // Longer contractions do not fit, and with them all others that start with the same character.
    let previous = -1;
    let pending: Pair | null = null;
    for (const [suffix, value] of readCharsTrie(data.contexts, index + 2)) {
      const x = charIndex(suffix.charCodeAt(0));
      if (x < 0) continue;
      if (x === previous) {
        if (pending !== null) add(x, null);
        pending = null;
        continue;
      }
      if (pending !== null) add(previous, pending);
      pending = suffix.length === 1 ? this.getPair(data, -1, value) : null;
      if (pending === null) add(x, null);
      previous = x;
    }
    if (pending !== null) add(previous, pending);
    return list;
  }

  /** The two CEs of a mapping, null if they cannot be encoded. */
  private getPair(data: CollationData, c: number, ce32: number): Pair | null {
    ce32 = data.finalCE32(ce32);
    let first: CE;
    let second = ZERO;
    if (!C.isSpecialCE32(ce32) || C.hasCE32Tag(ce32, C.LONG_PRIMARY_TAG) || C.hasCE32Tag(ce32, C.LONG_SECONDARY_TAG)) {
      first = C.ceFromCE32(ce32);
    } else {
      const index = ce32 >>> 13;
      const length = (ce32 >> 8) & 31;
      switch (ce32 & 0xf) {
        case C.LATIN_EXPANSION_TAG:
          first = [ce32 & 0xff000000, 0x05000000 | ((ce32 & 0xff0000) >> 8)];
          second = [0, ((ce32 & 0xff00) << 16) | 0x0500];
          break;
        case C.EXPANSION32_TAG:
          if (length > 2) return null;
          first = C.ceFromCE32(data.ce32s[index]);
          if (length === 2) second = C.ceFromCE32(data.ce32s[index + 1]);
          break;
        case C.EXPANSION_TAG:
          if (length > 2) return null;
          first = [data.ces[2 * index + 1], data.ces[2 * index]];
          if (length === 2) second = [data.ces[2 * index + 3], data.ces[2 * index + 2]];
          break;
        case C.OFFSET_TAG:
          first = [C.primaryFromOffsetData(c, data.ces[2 * index + 1], data.ces[2 * index]), C.COMMON_SEC_AND_TER_CE];
          break;
        default:
          return null;
      }
    }
    return this.fits(first, second) ? [first, second] : null;
  }

  private fits(first: CE, second: CE): boolean {
    if (isZero(first)) return isZero(second);
    const { firstShort } = this;
    const p0 = first[0] >>> 0;
    if (p0 === 0 || p0 > this.lastLatin) return false;
    // Other secondary weights and case bits only together with short primaries, no lower tertiary weights.
    const isCommon = (lo: number): boolean => (lo & (0xffff0000 | CASE_BITS)) === 0x05000000;
    const isLow = (lo: number): boolean => (lo & C.ONLY_TERTIARY_MASK) < C.COMMON_WEIGHT16;
    if (p0 < firstShort && !isCommon(first[1])) return false;
    if (isLow(first[1])) return false;
    if (!isZero(second)) {
      const p1 = second[0] >>> 0;
      if (p1 === 0 ? p0 < firstShort : !this.inSameGroup(p0, p1)) return false;
      if (second[1] >>> 16 === 0) return false;
      if (p1 !== 0 && p1 < firstShort && !isCommon(second[1])) return false;
      if (isLow(second[1])) return false;
    }
    return ((first[1] | second[1]) & 0xc0) === 0;
  }

  /** So that both have the same form, and both or none are variable. */
  private inSameGroup(p: number, q: number): boolean {
    const { firstShort, specialPrimaries } = this;
    if (p >= firstShort || q >= firstShort) return p >= firstShort && q >= firstShort;
    const group = (x: number): number => specialPrimaries.findIndex((last) => x <= last);
    return group(p) === group(q);
  }

  // ---- mini CEs ----

  /** False if there are too many short primaries. */
  private assignMiniCEs(): boolean {
    const { miniCEs, specialPrimaries, firstShort } = this;
    let group = 0;
    let previousP = 0;
    let previousS = 0;
    let pri = 0;
    let sec = 0;
    let ter = 0;
    for (const key of Array.from(miniCEs.keys()).sort()) {
      const p = parseInt(key.slice(0, 8), 16);
      const s = parseInt(key.slice(8, 12), 16);
      const t = parseInt(key.slice(12), 16) & C.ONLY_TERTIARY_MASK;
      miniCEs.set(key, F.BAIL_OUT);
      if (p !== previousP) {
        // the last long primary before the end of each group
        while (group < NUM_SPECIAL_GROUPS && p > specialPrimaries[group]) this.table[1 + group++] = pri;
        if (p < firstShort) {
          if (pri === 0) pri = F.MIN_LONG;
          else if (pri < F.MAX_LONG) pri += LONG_INC;
          else continue;
        } else {
          if (pri < F.MIN_SHORT) pri = F.MIN_SHORT;
          else if (pri < F.MAX_SHORT - SHORT_INC) pri += SHORT_INC; // the highest one is for U+FFFF
          else return false;
        }
        previousP = p;
        previousS = C.COMMON_WEIGHT16;
        sec = F.COMMON_SEC;
        ter = 0;
      }
      if (s !== previousS) {
        if (pri === 0) {
          if (sec === 0) sec = F.MIN_SEC_HIGH;
          else if (sec < F.SECONDARY_MASK) sec += SEC_INC;
          else continue;
        } else if (s < C.COMMON_WEIGHT16) {
          if (sec === F.COMMON_SEC) sec = 0;
          else if (sec < MAX_SEC_BEFORE) sec += SEC_INC;
          else continue;
        } else if (s === C.COMMON_WEIGHT16) {
          sec = F.COMMON_SEC;
        } else {
          if (sec < MIN_SEC_AFTER) sec = MIN_SEC_AFTER;
          else if (sec < MAX_SEC_AFTER) sec += SEC_INC;
          else continue;
        }
        previousS = s;
        ter = 0;
      }
      if (t > C.COMMON_WEIGHT16) {
        if (ter < MAX_TER_AFTER) ++ter;
        else continue;
      }
      miniCEs.set(key, F.MIN_LONG <= pri && pri <= F.MAX_LONG ? pri | ter : pri | sec | ter);
    }
    return true;
  }

  /** One mini CE or two of them, the first one in the upper half. */
  private encode(pair: Pair | null): number {
    if (pair === null) return F.BAIL_OUT;
    const [first, second] = pair;
    if (isZero(first)) return 0;
    const caseBits = (lo: number): number => ((lo & CASE_BITS) >> 11) + F.LOWER_CASE;
    let mini = this.miniCEs.get(keyOf(first));
    if (mini === F.BAIL_OUT) return mini;
    if (mini >= F.MIN_SHORT) mini |= caseBits(first[1]);
    if (isZero(second)) return mini;

    let mini1 = this.miniCEs.get(keyOf(second));
    if (mini1 === F.BAIL_OUT) return mini1;
    if (mini >= F.MIN_SHORT && (mini & F.SECONDARY_MASK) === F.COMMON_SEC) {
      // put a high secondary weight into the first one
      const sec1 = mini1 & F.SECONDARY_MASK;
      if (sec1 >= F.MIN_SEC_HIGH && (second[1] & CASE_BITS) === 0 && (mini1 & 7) === 0) {
        return (mini & ~F.SECONDARY_MASK) | sec1;
      }
    }
    if (mini1 <= F.SECONDARY_MASK || F.MIN_SHORT <= mini1) mini1 |= caseBits(second[1]);
    return ((mini << 16) | mini1) >>> 0;
  }

  // ---- the table ----

  private writeCharacters(): void {
    const { table } = this;
    const indexBase = HEADER_LENGTH + F.NUM_FAST_CHARS;
    while (table.length < indexBase) table.push(0);
    this.characters.forEach((character, i) => {
      if ('contraction' in character) return;
      let mini = this.encode(character.pair);
      if (mini > 0xffff) {
        const index = table.length - indexBase;
        if (index > F.INDEX_MASK) {
          mini = F.BAIL_OUT;
        } else {
          table.push(mini >>> 16, mini & 0xffff);
          mini = F.EXPANSION | index;
        }
      }
      table[HEADER_LENGTH + i] = mini;
    });
  }

  private writeContractions(): void {
    const { table } = this;
    const indexBase = HEADER_LENGTH + F.NUM_FAST_CHARS;
    this.characters.forEach((character, i) => {
      if (!('contraction' in character)) return;
      const index = table.length - indexBase;
      if (index > F.INDEX_MASK) {
        table[HEADER_LENGTH + i] = F.BAIL_OUT;
        return;
      }
      // The default entry of each list ends the one before it.
      for (const [x, pair] of character.contraction) {
        const mini = this.encode(pair);
        if (mini === F.BAIL_OUT) table.push(x | (1 << F.CONTR_LENGTH_SHIFT));
        else if (mini <= 0xffff) table.push(x | (2 << F.CONTR_LENGTH_SHIFT), mini);
        else table.push(x | (3 << F.CONTR_LENGTH_SHIFT), mini >>> 16, mini & 0xffff);
      }
      table[HEADER_LENGTH + i] = F.CONTRACTION | index;
    });
    table.push(F.CONTR_CHAR_MASK);
  }
}

/** The table for the fast path of Latin text, or null if it cannot be made for this collation. */
export function buildFastLatin(data: CollationData): Uint16Array | null {
  const specialPrimaries: number[] = [];
  for (let i = 0; i < NUM_SPECIAL_GROUPS; ++i) specialPrimaries.push(data.lastPrimaryForGroup(C.REORDER_FIRST + i) >>> 0);
  // Give the digits long primaries if there would not be enough short ones for the letters.
  const firstDigit = data.firstPrimaryForGroup(C.REORDER_DIGIT) >>> 0;
  const firstLatin = data.firstPrimaryForGroup(C.SCRIPT_LATIN) >>> 0;
  return new Builder(data, specialPrimaries, firstDigit).build() ?? new Builder(data, specialPrimaries, firstLatin).build();
}

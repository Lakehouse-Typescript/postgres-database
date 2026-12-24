// Ported from ICU 76.1 collation.h, collation.cpp and collationdata.cpp, Copyright (C) 2016 and later:
// Unicode, Inc. and others, Copyright (C) 2010-2015, International Business Machines Corporation.
// Unicode License v3.
//
// A collation element (CE) has 64 bits: primary weight (32), secondary (16), case bits (2) and
// tertiary weight with quaternary bits (14). Here the two halves are kept in separate numbers.
// All 32-bit values are signed; use >>> 0 to compare them.
import { IcuError, U_BUFFER_OVERFLOW_ERROR, U_ILLEGAL_ARGUMENT_ERROR } from './error.ts';
import type { CodePointSet, Trie } from './trie.ts';

export const MERGE_SEPARATOR_PRIMARY = 0x02000000;
/** The lead byte for unassigned code points. */
export const UNASSIGNED_IMPLICIT_BYTE = 0xfe;
export const FIRST_TRAILING_PRIMARY = 0xff020200 | 0;
export const COMMON_WEIGHT16 = 0x0500;
export const COMMON_SEC_AND_TER_CE = 0x05000500;
export const ONLY_TERTIARY_MASK = 0x3f3f;
export const CASE_AND_TERTIARY_MASK = 0xff3f;
export const NO_CE_PRIMARY = 1;
export const NO_CE_WEIGHT16 = 0x0100;
/** The lower half of the CE at the end of the input. */
export const NO_CE_LOWER = 0x01000100;
export const FFFD_CE32 = 0xfffd0505 | 0;

// Special CE32s have a low byte of 0xc0 or more, with a tag in the lower 4 bits.
export const SPECIAL_LOW_BYTE = 0xc0;
export const FALLBACK_CE32 = 0xc0;
export const UNASSIGNED_CE32 = -1;
export const NO_CE32 = 1;
export const LONG_PRIMARY_TAG = 1;
export const LONG_SECONDARY_TAG = 2;
export const LATIN_EXPANSION_TAG = 4;
export const EXPANSION32_TAG = 5;
export const EXPANSION_TAG = 6;
export const BUILDER_DATA_TAG = 7;
export const PREFIX_TAG = 8;
export const CONTRACTION_TAG = 9;
export const DIGIT_TAG = 10;
export const U0000_TAG = 11;
export const HANGUL_TAG = 12;
export const LEAD_SURROGATE_TAG = 13;
export const OFFSET_TAG = 14;
export const IMPLICIT_TAG = 15;

export const CONTRACT_SINGLE_CP_NO_MATCH = 0x100;
export const CONTRACT_NEXT_CCC = 0x200;
export const CONTRACT_TRAILING_CCC = 0x400;
export const HANGUL_NO_SPECIAL_JAMO = 0x100;

export const REORDER_FIRST = 0x1000;
export const REORDER_DIGIT = 0x1004;
export const MAX_SPECIAL_REORDER_CODES = 8;
export const SCRIPT_HAN = 17;
export const SCRIPT_LATIN = 25;
/** Zzzz, "others" and "none" */
export const SCRIPT_UNKNOWN = 103;
export const REORDER_DEFAULT = -1;

export const isSpecialCE32 = (ce32: number): boolean => (ce32 & 0xff) >= SPECIAL_LOW_BYTE;

export const hasCE32Tag = (ce32: number, tag: number): boolean => isSpecialCE32(ce32) && (ce32 & 0xf) === tag;

/** Upper and lower half. */
export type CE = [hi: number, lo: number];

/** The CE of a simple, long-primary or long-secondary CE32. */
export function ceFromCE32(ce32: number): CE {
  const t = ce32 & 0xff;
  if (t < SPECIAL_LOW_BYTE) return [ce32 & 0xffff0000, ((ce32 & 0xff00) << 16) | (t << 8)];
  return (t & 0xf) === LONG_PRIMARY_TAG ? [ce32 & 0xffffff00, COMMON_SEC_AND_TER_CE] : [0, ce32 & 0xffffff00];
}

/** Adds an offset in code points to a three-byte primary weight. */
export function incThreeBytePrimary(primary: number, compressible: boolean, offset: number): number {
  offset += ((primary >> 8) & 0xff) - 2;
  let result = ((offset % 254) + 2) << 8;
  offset = (offset / 254) | 0;
  // the bytes 0..3 and 0xff are reserved as second bytes when the lead byte is compressible
  if (compressible) {
    offset += ((primary >> 16) & 0xff) - 4;
    result |= ((offset % 251) + 4) << 16;
    offset = (offset / 251) | 0;
  } else {
    offset += ((primary >> 16) & 0xff) - 2;
    result |= ((offset % 254) + 2) << 16;
    offset = (offset / 254) | 0;
  }
  return result | ((primary & 0xff000000) + (offset << 24));
}

export function incTwoBytePrimary(primary: number, compressible: boolean, offset: number): number {
  const min = compressible ? 4 : 2;
  const count = compressible ? 251 : 254;
  offset += ((primary >> 16) & 0xff) - min;
  return (((offset % count) + min) << 16) | ((primary & 0xff000000) + (((offset / count) | 0) << 24));
}

/** Primary weight of a character with an OFFSET_TAG, from the halves of its data CE. */
export function primaryFromOffsetData(c: number, hi: number, lo: number): number {
  return incThreeBytePrimary(hi, (lo & 0x80) !== 0, (c - (lo >> 8)) * (lo & 0x7f));
}

/** The implicit primary weight of an unassigned code point; -1 gives [first unassigned]. */
export function unassignedPrimary(c: number): number {
  ++c;
  let primary = 2 + (c % 18) * 14;
  c = (c / 18) | 0;
  primary |= (2 + (c % 254)) << 8;
  c = (c / 254) | 0;
  primary |= (4 + (c % 251)) << 16;
  return primary | 0xfe000000;
}

export class CollationData {
  base: CollationData | null;
  trie: Trie;
  ce32s: Int32Array;
  /** Lower and upper halves in turn. */
  ces: Int32Array;
  /** Default CE32s and tries for prefixes and contractions. */
  contexts: Uint16Array;
  jamoCE32s: Int32Array;
  numericPrimary = 0x12000000;
  compressibleBytes: Uint8Array;
  unsafeBackward: CodePointSet;
  /** Version, header length and variable tops, then the table proper; null if there is none. */
  fastLatinHeader: Uint16Array | null = null;
  fastLatinTable: Uint16Array | null = null;
  numScripts = 0;
  scriptsIndex: Uint16Array;
  scriptStarts: Uint16Array;
  rootElements: Uint32Array | null = null;

  constructor(base: CollationData | null) {
    this.base = base;
  }

  isUnsafeBackward(c: number, numeric: boolean): boolean {
    return this.unsafeBackward.has(c) || (numeric && this.isDigit(c));
  }

  /** The CE32 before a trie of prefixes or contractions, for no match. */
  readCE32(index: number): number {
    return (this.contexts[index] << 16) | this.contexts[index + 1];
  }

  /** Follows a CE32 that only marks a digit or U+0000. */
  finalCE32(ce32: number): number {
    if (hasCE32Tag(ce32, DIGIT_TAG)) return this.ce32s[ce32 >>> 13];
    if (hasCE32Tag(ce32, U0000_TAG)) return this.ce32s[0];
    return ce32;
  }

  setFastLatin(table: Uint16Array | null): void {
    this.fastLatinHeader = table;
    this.fastLatinTable = table === null ? null : table.subarray(table[0] & 0xff);
  }

  private isDigit(c: number): boolean {
    return c < 0x660 ? c <= 0x39 && 0x30 <= c : hasCE32Tag(this.trie.get(c), DIGIT_TAG);
  }

  private scriptIndex(script: number): number {
    if (script < 0) return 0;
    if (script < this.numScripts) return this.scriptsIndex[script];
    script -= REORDER_FIRST;
    return script >= 0 && script < MAX_SPECIAL_REORDER_CODES ? this.scriptsIndex[this.numScripts + script] : 0;
  }

  /** The first primary weight of the reordering group (only its lead byte is certain), or 0. */
  firstPrimaryForGroup(script: number): number {
    const index = this.scriptIndex(script);
    return index === 0 ? 0 : this.scriptStarts[index] << 16;
  }

  lastPrimaryForGroup(script: number): number {
    const index = this.scriptIndex(script);
    return index === 0 ? 0 : ((this.scriptStarts[index + 1] << 16) - 1) | 0;
  }

  /** The first script of the reordering group with the primary weight, or -1. */
  groupForPrimary(p: number): number {
    p >>>= 16;
    const { scriptStarts, scriptsIndex, numScripts } = this;
    if (p < scriptStarts[1] || scriptStarts[scriptStarts.length - 1] <= p) return -1;
    let index = 1;
    while (p >= scriptStarts[index + 1]) ++index;
    for (let i = 0; i < numScripts; ++i) {
      if (scriptsIndex[i] === index) return i;
    }
    for (let i = 0; i < MAX_SPECIAL_REORDER_CODES; ++i) {
      if (scriptsIndex[numScripts + i] === index) return REORDER_FIRST + i;
    }
    return -1;
  }

  /**
   * The ranges of primary weights that move for this order of scripts: each number has the limit
   * in the upper 16 bits and the offset for the lead byte in the lower 16 bits.
   */
  reorderRanges(reorder: ArrayLike<number>, latinMustMove = false): number[] {
    const ranges: number[] = [];
    let { length } = reorder;
    if (length === 0 || (length === 1 && reorder[0] === SCRIPT_UNKNOWN)) return ranges;
    const { scriptStarts, scriptsIndex, numScripts } = this;

    // new lead byte for each range
    const table = new Uint8Array(256);
    const addLow = (index: number, lowStart: number): number => {
      const start = scriptStarts[index];
      if ((start & 0xff) < (lowStart & 0xff)) lowStart += 0x100;
      table[index] = lowStart >> 8;
      const limit = scriptStarts[index + 1];
      return ((lowStart & 0xff00) + ((limit & 0xff00) - (start & 0xff00))) | (limit & 0xff);
    };
    const addHigh = (index: number, highLimit: number): number => {
      const limit = scriptStarts[index + 1];
      if ((limit & 0xff) > (highLimit & 0xff)) highLimit -= 0x100;
      const start = scriptStarts[index];
      highLimit = ((highLimit & 0xff00) - ((limit & 0xff00) - (start & 0xff00))) | (start & 0xff);
      table[index] = highLimit >> 8;
      return highLimit;
    };

    // reserved ranges before and after Latin: do not care
    for (const i of [14, 15]) {
      const index = scriptsIndex[numScripts + i];
      if (index !== 0) table[index] = 0xff;
    }
    // the lowest and highest primary weights never move
    let lowStart = scriptStarts[1];
    let highLimit = scriptStarts[scriptStarts.length - 1];

    let specials = 0;
    for (let i = 0; i < length; ++i) {
      const code = reorder[i] - REORDER_FIRST;
      if (0 <= code && code < MAX_SPECIAL_REORDER_CODES) specials |= 1 << code;
    }
    // first the special groups that are not in the list
    for (let i = 0; i < MAX_SPECIAL_REORDER_CODES; ++i) {
      const index = scriptsIndex[numScripts + i];
      if (index !== 0 && (specials & (1 << i)) === 0) lowStart = addLow(index, lowStart);
    }
    // do not move Latin if it comes first anyway
    let skippedReserved = 0;
    if (specials === 0 && reorder[0] === SCRIPT_LATIN && !latinMustMove) {
      const start = scriptStarts[scriptsIndex[SCRIPT_LATIN]];
      skippedReserved = start - lowStart;
      lowStart = start;
    }

    const place = (script: number): number => {
      if (script === REORDER_DEFAULT) throw new IcuError(U_ILLEGAL_ARGUMENT_ERROR);
      const index = this.scriptIndex(script);
      if (index !== 0 && table[index] !== 0) throw new IcuError(U_ILLEGAL_ARGUMENT_ERROR); // twice
      return index;
    };
    let hasReorderToEnd = false;
    for (let i = 0; i < length; ) {
      let script = reorder[i++];
      if (script === SCRIPT_UNKNOWN) {
        // the remaining ones go to the end
        hasReorderToEnd = true;
        while (i < length) {
          script = reorder[--length];
          if (script === SCRIPT_UNKNOWN) throw new IcuError(U_ILLEGAL_ARGUMENT_ERROR);
          const index = place(script);
          if (index !== 0) highLimit = addHigh(index, highLimit);
        }
        break;
      }
      const index = place(script);
      if (index !== 0) lowStart = addLow(index, lowStart);
    }

    // all other scripts in the middle
    for (let i = 1; i < scriptStarts.length - 1; ++i) {
      if (table[i] !== 0) continue;
      const start = scriptStarts[i];
      if (!hasReorderToEnd && start > lowStart) lowStart = start;
      lowStart = addLow(i, lowStart);
    }
    if (lowStart > highLimit) {
      if (lowStart - (skippedReserved & 0xff00) <= highLimit) return this.reorderRanges(reorder, true);
      throw new IcuError(U_BUFFER_OVERFLOW_ERROR);
    }

    let offset = 0;
    for (let i = 1; ; ++i) {
      let nextOffset = offset;
      for (; i < scriptStarts.length - 1; ++i) {
        if (table[i] === 0xff) continue;
        nextOffset = table[i] - (scriptStarts[i] >> 8);
        if (nextOffset !== offset) break;
      }
      if (offset !== 0 || i < scriptStarts.length - 1) ranges.push((scriptStarts[i] << 16) | (offset & 0xffff));
      if (i === scriptStarts.length - 1) return ranges;
      offset = nextOffset;
    }
  }
}

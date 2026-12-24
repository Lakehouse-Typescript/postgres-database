// Ported from ICU 76.1 collationcompare.cpp and rulebasedcollator.cpp, Copyright (C) 1996 and later:
// Unicode, Inc. and others, Copyright (C) 1996-2015, International Business Machines Corporation.
// Unicode License v3.
import {
  type CollationData,
  EXPANSION32_TAG,
  EXPANSION_TAG,
  FALLBACK_CE32,
  HANGUL_TAG,
  IMPLICIT_TAG,
  isSpecialCE32,
  LATIN_EXPANSION_TAG,
  LONG_PRIMARY_TAG,
  MERGE_SEPARATOR_PRIMARY,
  NO_CE_PRIMARY,
  NO_CE_WEIGHT16,
  OFFSET_TAG,
  primaryFromOffsetData,
  SPECIAL_LOW_BYTE,
  unassignedPrimary,
} from './collation.ts';
import type { CollationIterator } from './iterator.ts';
import { getDecomposition, getFCD16, HANGUL_BASE, isSyllable, ReorderingBuffer } from './normalizer.ts';
import {
  ALTERNATE_MASK,
  BACKWARD_SECONDARY,
  CASE_LEVEL,
  CHECK_FCD,
  PRIMARY,
  SECONDARY,
  type Settings,
  sortsUpperCaseFirst,
  STRENGTH_SHIFT,
  TERTIARY,
  tertiaryMask,
  UPPER_FIRST,
} from './settings.ts';

const simplePrimary = (ce32: number): number =>
  (ce32 & 0xff) < SPECIAL_LOW_BYTE ? ce32 & 0xffff0000
    : (ce32 & 0xf) === LONG_PRIMARY_TAG ? ce32 & 0xffffff00
    : 0;

/** The first primary weight of a character, or 0 if there is none or if it depends on others around it. */
function primaryOf(d: CollationData, c: number): number {
  let ce32 = d.trie.get(c);
  if (ce32 === FALLBACK_CE32) {
    d = d.base;
    ce32 = d.trie.get(c);
  }
  if (!isSpecialCE32(ce32)) return ce32 & 0xffff0000;
  const index = ce32 >>> 13;
  switch (ce32 & 0xf) {
    case LONG_PRIMARY_TAG:
      return ce32 & 0xffffff00;
    case OFFSET_TAG:
      return primaryFromOffsetData(c, d.ces[2 * index + 1], d.ces[2 * index]);
    case HANGUL_TAG:
      return simplePrimary(d.jamoCE32s[((c - HANGUL_BASE) / 588) | 0]);
    case LATIN_EXPANSION_TAG:
      return ce32 & 0xff000000;
    case EXPANSION32_TAG:
      return simplePrimary(d.ce32s[index]);
    case EXPANSION_TAG:
      return d.ces[2 * index + 1];
    case IMPLICIT_TAG:
      return unassignedPrimary(c);
  }
  return 0;
}

/**
 * The order of two strings from the first different characters alone (-1 for the end of a string).
 * The result is 0 if that is not enough.
 */
export function compareFirst(data: CollationData, settings: Settings, c: number, d: number): number {
  // marks after a character that ends with one may have to be sorted first
  if ((settings.options & CHECK_FCD) !== 0 && ((c >= 0 && getFCD16(c) !== 0) || (d >= 0 && getFCD16(d) !== 0))) return 0;
  let p = c < 0 ? NO_CE_PRIMARY : primaryOf(data, c);
  let q = d < 0 ? NO_CE_PRIMARY : primaryOf(data, d);
  if (p === q && p !== 0 && isSyllable(c) && isSyllable(d)) {
    // the first different vowel or final consonant
    const { jamoCE32s } = data;
    c -= HANGUL_BASE;
    d -= HANGUL_BASE;
    if (((c / 588) | 0) !== ((d / 588) | 0)) return 0;
    const v = ((c / 28) | 0) % 21;
    const w = ((d / 28) | 0) % 21;
    if (v !== w) {
      p = simplePrimary(jamoCE32s[19 + v]);
      q = simplePrimary(jamoCE32s[19 + w]);
    } else if (c % 28 !== 0 && d % 28 !== 0 && simplePrimary(jamoCE32s[19 + v]) !== 0) {
      p = simplePrimary(jamoCE32s[39 + (c % 28)]);
      q = simplePrimary(jamoCE32s[39 + (d % 28)]);
    }
  }
  if (p === q || p === 0 || q === 0) return 0;
  if ((settings.options & ALTERNATE_MASK) !== 0) {
    const variableTop = settings.variableTop >>> 0;
    if ((p >>> 0 <= variableTop && p !== NO_CE_PRIMARY) || (q >>> 0 <= variableTop && q !== NO_CE_PRIMARY)) return 0;
  }
  return settings.reorder(p) < settings.reorder(q) ? -1 : 1;
}

let anyVariable = false;

/** The next primary weight other than 0. Variable elements lose their lower weights. */
function nextPrimary(iterator: CollationIterator, variableTop: number): number {
  for (;;) {
    let p = iterator.nextCE() >>> 0;
    if (p < variableTop && p > MERGE_SEPARATOR_PRIMARY) {
      anyVariable = true;
      do {
        iterator.lo[iterator.current] = 0;
        // ignore the primary ignorables after it
        while ((p = iterator.nextCE() >>> 0) === 0) iterator.lo[iterator.current] = 0;
      } while (p < variableTop && p > MERGE_SEPARATOR_PRIMARY);
    }
    if (p !== 0) return p;
  }
}

export function compareUpToQuaternary(left: CollationIterator, right: CollationIterator, settings: Settings): number {
  const { options } = settings;
  const variableTop = (options & ALTERNATE_MASK) === 0 ? 0 : (settings.variableTop >>> 0) + 1;
  anyVariable = false;
  for (;;) {
    const p = nextPrimary(left, variableTop);
    const q = nextPrimary(right, variableTop);
    if (p !== q) return settings.reorder(p) < settings.reorder(q) ? -1 : 1;
    if (p === NO_CE_PRIMARY) break;
  }

  // The other levels come from the buffers with all elements.
  const strength = options >> STRENGTH_SHIFT;
  const { lo: a, hi: aPrimary } = left;
  const { lo: b, hi: bPrimary } = right;
  if (strength >= SECONDARY) {
    if ((options & BACKWARD_SECONDARY) === 0) {
      let i = 0;
      let j = 0;
      for (;;) {
        let s: number;
        let t: number;
        do s = a[i++] >>> 16;
        while (s === 0);
        do t = b[j++] >>> 16;
        while (t === 0);
        if (s !== t) return s < t ? -1 : 1;
        if (s === NO_CE_WEIGHT16) break;
      }
    } else {
      const d = compareBackwards(left, right);
      if (d !== 0) return d;
    }
  }

  if ((options & CASE_LEVEL) !== 0) {
    let i = 0;
    let j = 0;
    for (;;) {
      let s: number;
      let t: number;
      if (strength === PRIMARY) {
        // Ignore the case of primary ignorables, or a-umlaut would be greater than a.
        do s = a[i];
        while (aPrimary[i++] === 0 || s === 0);
        do t = b[j];
        while (bPrimary[j++] === 0 || t === 0);
      } else {
        // Ignore the case of secondary ignorables.
        do s = a[i++];
        while (s >>> 16 === 0);
        do t = b[j++];
        while (t >>> 16 === 0);
      }
      const d = (s & 0xc000) - (t & 0xc000);
      if (d !== 0) return d < 0 === ((options & UPPER_FIRST) === 0) ? -1 : 1;
      if (s >>> 16 === NO_CE_WEIGHT16) break;
    }
  }
  if (strength <= SECONDARY) return 0;

  const mask = tertiaryMask(options);
  let quaternaryBits = 0;
  for (let i = 0, j = 0; ; ) {
    let lowerA: number;
    let lowerB: number;
    let s: number;
    let t: number;
    do {
      lowerA = a[i++];
      quaternaryBits |= lowerA;
      s = lowerA & mask;
    } while (s === 0);
    do {
      lowerB = b[j++];
      quaternaryBits |= lowerB;
      t = lowerB & mask;
    } while (t === 0);
    if (s !== t) {
      if (sortsUpperCaseFirst(options)) {
        // The end stays lowest, and elements with only a tertiary weight stay above the others.
        if (s > NO_CE_WEIGHT16) s = lowerA >>> 16 !== 0 ? s ^ 0xc000 : s + 0x4000;
        if (t > NO_CE_WEIGHT16) t = lowerB >>> 16 !== 0 ? t ^ 0xc000 : t + 0x4000;
      }
      return s < t ? -1 : 1;
    }
    if (s === NO_CE_WEIGHT16) break;
  }
  if (strength <= TERTIARY || (!anyVariable && (quaternaryBits & 0xc0) === 0)) return 0;

  for (let i = 0, j = 0; ; ) {
    let s: number;
    let t: number;
    do {
      s = a[i] & 0xffff;
      s = s <= NO_CE_WEIGHT16 ? aPrimary[i] >>> 0 : (s | 0xffffff3f) >>> 0;
      ++i;
    } while (s === 0);
    do {
      t = b[j] & 0xffff;
      t = t <= NO_CE_WEIGHT16 ? bPrimary[j] >>> 0 : (t | 0xffffff3f) >>> 0;
      ++j;
    } while (t === 0);
    if (s !== t) return settings.reorder(s) < settings.reorder(t) ? -1 : 1;
    if (s === NO_CE_PRIMARY) return 0;
  }
}

/** Secondary weights from the end, within segments between merge separators (U+FFFE). */
function compareBackwards(left: CollationIterator, right: CollationIterator): number {
  const { lo: a } = left;
  const { lo: b } = right;
  const segmentEnd = ({ hi }: CollationIterator, i: number): number => {
    while (hi[i] >>> 0 > MERGE_SEPARATOR_PRIMARY || hi[i] === 0) ++i;
    return i;
  };
  let aStart = 0;
  let bStart = 0;
  for (;;) {
    const aLimit = segmentEnd(left, aStart);
    const bLimit = segmentEnd(right, bStart);
    let i = aLimit;
    let j = bLimit;
    for (;;) {
      let s = 0;
      let t = 0;
      while (s === 0 && i > aStart) s = a[--i] >>> 16;
      while (t === 0 && j > bStart) t = b[--j] >>> 16;
      if (s !== t) return s < t ? -1 : 1;
      if (s === 0) break;
    }
    if (right.hi[bLimit] === NO_CE_PRIMARY) return 0;
    aStart = aLimit + 1;
    bStart = bLimit + 1;
  }
}

/** Code points of the text, and of a decomposition once the texts are different. */
class Decomposer {
  iterator: CollationIterator;
  private buffer = new ReorderingBuffer();
  private pos = -1;

  constructor(iterator: CollationIterator) {
    this.iterator = iterator;
  }

  next(): number {
    if (this.pos >= 0) {
      if (this.pos !== this.buffer.length) return this.read();
      this.pos = -1;
    }
    return this.iterator.nextCodePoint();
  }

  decomposed(c: number): number {
    // c comes from the decomposition already
    if (this.pos >= 0) return c;
    if (!getDecomposition(c, this.buffer)) return c;
    this.pos = 0;
    return this.read();
  }

  private read(): number {
    const { units, length } = this.buffer;
    const c = units[this.pos++];
    if ((c & 0xfc00) !== 0xd800 || this.pos === length) return c;
    return (c << 10) + units[this.pos++] - 0x35fdc00;
  }
}

/** Compares the code points of the decomposed texts. */
export function compareIdentical(left: CollationIterator, right: CollationIterator): number {
  const a = new Decomposer(left);
  const b = new Decomposer(right);
  for (;;) {
    let c = a.next();
    let d = b.next();
    if (c === d) {
      if (c < 0) return 0;
      continue;
    }
    // the end is lowest, then the merge separator
    c = c < 0 ? -2 : c === 0xfffe ? -1 : a.decomposed(c);
    d = d < 0 ? -2 : d === 0xfffe ? -1 : b.decomposed(d);
    if (c !== d) return c < d ? -1 : 1;
  }
}

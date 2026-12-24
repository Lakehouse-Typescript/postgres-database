// Ported from ICU 76.1 collationrootelements.cpp, Copyright (C) 2013 and later: Unicode, Inc. and
// others, Copyright (C) 2013-2014, International Business Machines Corporation. Unicode License v3.
//
// All collation elements of the root collation in ascending order: a primary weight, followed by
// secondary/tertiary weights (with the flag DELTA) when there are others than the common ones. The
// low bits of a primary weight are the step of a range of weights that ends there.
// All weights here are unsigned numbers.
import { COMMON_SEC_AND_TER_CE, incThreeBytePrimary, incTwoBytePrimary } from './collation.ts';

const PRIMARY_MASK = 0xffffff00;
const DELTA = 0x80;
const STEP_MASK = 0x7f;

const FIRST_TERTIARY = 0;
const FIRST_SECONDARY = 1;
const FIRST_PRIMARY = 2;
const SEC_TER_BOUNDARIES = 4;

/** A secondary or tertiary weight below all others. */
export const BEFORE_WEIGHT16 = 0x0100;

const primaryPart = (element: number): number => (element & PRIMARY_MASK) >>> 0;
const withoutFlag = (element: number): number => (element & ~DELTA) >>> 0;

function decTwoBytePrimary(p: number, compressible: boolean, step: number): number {
  const min = compressible ? 4 : 2;
  let byte2 = ((p >>> 16) & 0xff) - step;
  if (byte2 < min) {
    byte2 += compressible ? 251 : 254;
    p -= 0x1000000;
  }
  return ((p & 0xff000000) | (byte2 << 16)) >>> 0;
}

function decThreeBytePrimary(p: number, compressible: boolean, step: number): number {
  let byte3 = ((p >>> 8) & 0xff) - step;
  if (byte3 >= 2) return ((p & 0xffff0000) | (byte3 << 8)) >>> 0;
  byte3 += 254;
  let byte2 = ((p >>> 16) & 0xff) - 1;
  if (byte2 < (compressible ? 4 : 2)) {
    byte2 = compressible ? 0xfe : 0xff;
    p -= 0x1000000;
  }
  return ((p & 0xff000000) | (byte2 << 16) | (byte3 << 8)) >>> 0;
}

export class RootElements {
  private elements: Uint32Array;

  constructor(elements: Uint32Array) {
    this.elements = elements;
  }

  /** Between the tertiary weights of primary or secondary CEs and those of tertiary CEs. */
  get tertiaryBoundary(): number {
    return (this.elements[SEC_TER_BOUNDARIES] << 8) & 0xff00;
  }

  get secondaryBoundary(): number {
    return (this.elements[SEC_TER_BOUNDARIES] >>> 8) & 0xff00;
  }

  get lastCommonSecondary(): number {
    return (this.elements[SEC_TER_BOUNDARIES] >>> 16) & 0xff00;
  }

  // The ignorable elements, with a primary weight of 0. These are lower halves.

  get firstTertiaryCE(): number {
    return withoutFlag(this.elements[this.elements[FIRST_TERTIARY]]);
  }

  get lastTertiaryCE(): number {
    return withoutFlag(this.elements[this.elements[FIRST_SECONDARY] - 1]);
  }

  get firstSecondaryCE(): number {
    return withoutFlag(this.elements[this.elements[FIRST_SECONDARY]]);
  }

  get lastSecondaryCE(): number {
    return withoutFlag(this.elements[this.elements[FIRST_PRIMARY] - 1]);
  }

  get firstPrimary(): number {
    return this.elements[this.elements[FIRST_PRIMARY]];
  }

  /** The last element with a primary weight below p, for boundaries of groups. */
  lastCEBefore(p: number): [hi: number, lo: number] {
    const { elements } = this;
    let index = this.find(p);
    const q = elements[index];
    if (p !== primaryPart(q)) {
      // the last weights of the primary weight before p
      let secTer = COMMON_SEC_AND_TER_CE;
      while ((elements[++index] & DELTA) !== 0) secTer = elements[index];
      return [primaryPart(q), withoutFlag(secTer)];
    }
    const secTer = elements[--index];
    if ((secTer & DELTA) === 0) return [primaryPart(secTer), COMMON_SEC_AND_TER_CE];
    while ((elements[--index] & DELTA) !== 0);
    return [primaryPart(elements[index]), withoutFlag(secTer)];
  }

  /** The first primary weight that is not below p. */
  firstPrimaryAtLeast(p: number): number {
    let index = this.find(p);
    if (p === primaryPart(this.elements[index])) return p;
    while ((this.elements[++index] & DELTA) !== 0);
    return this.elements[index];
  }

  primaryBefore(p: number, compressible: boolean): number {
    const { elements } = this;
    let index = this.find(p);
    let step: number;
    if (p === primaryPart(elements[index])) {
      step = elements[index] & STEP_MASK;
      if (step === 0) {
        while ((elements[--index] & DELTA) !== 0);
        return primaryPart(elements[index]);
      }
    } else {
      step = elements[index + 1] & STEP_MASK;
    }
    return (p & 0xffff) === 0 ? decTwoBytePrimary(p, compressible, step) : decThreeBytePrimary(p, compressible, step);
  }

  secondaryBefore(p: number, s: number): number {
    const { elements } = this;
    let index: number;
    let previous: number;
    let sec: number;
    if (p === 0) {
      index = elements[FIRST_SECONDARY];
      previous = 0;
      sec = elements[index] >>> 16;
    } else {
      index = this.find(p) + 1;
      previous = BEFORE_WEIGHT16;
      sec = this.firstSecTer(index) >>> 16;
    }
    while (s > sec) {
      previous = sec;
      sec = elements[index++] >>> 16;
    }
    return previous;
  }

  tertiaryBefore(p: number, s: number, t: number): number {
    const { elements } = this;
    let index: number;
    let previous = BEFORE_WEIGHT16;
    let secTer: number;
    if (p === 0) {
      if (s === 0) {
        index = elements[FIRST_TERTIARY];
        previous = 0;
      } else {
        index = elements[FIRST_SECONDARY];
      }
      secTer = withoutFlag(elements[index]);
    } else {
      index = this.find(p) + 1;
      secTer = this.firstSecTer(index);
    }
    const st = s * 0x10000 + t;
    while (st > secTer) {
      if (secTer >>> 16 === s) previous = secTer;
      secTer = withoutFlag(elements[index++]);
    }
    return previous & 0xffff;
  }

  /** The index for the following functions; p must be the weight of an element. */
  find(p: number): number {
    const { elements } = this;
    let start = elements[FIRST_PRIMARY];
    let limit = elements.length - 1;
    search: while (start + 1 < limit) {
      let i = (start + limit) >> 1;
      if ((elements[i] & DELTA) !== 0) {
        // the next or the previous primary weight
        let j = i + 1;
        while (j !== limit && (elements[j] & DELTA) !== 0) ++j;
        if (j === limit) {
          j = i - 1;
          while (j !== start && (elements[j] & DELTA) !== 0) --j;
          if (j === start) break search;
        }
        i = j;
      }
      if (p < primaryPart(elements[i])) limit = i;
      else start = i;
    }
    return start;
  }

  primaryAfter(p: number, index: number, compressible: boolean): number {
    const { elements } = this;
    const q = elements[++index];
    if ((q & DELTA) === 0 && (q & STEP_MASK) !== 0) {
      const inc = (p & 0xffff) === 0 ? incTwoBytePrimary : incThreeBytePrimary;
      return inc(p, compressible, q & STEP_MASK) >>> 0;
    }
    while ((elements[index] & DELTA) !== 0) ++index;
    return elements[index];
  }

  /** With index 0 for the primary weight 0. */
  secondaryAfter(index: number, s: number): number {
    const { elements } = this;
    let limit: number;
    let secTer: number;
    if (index === 0) {
      index = elements[FIRST_SECONDARY];
      secTer = elements[index];
      limit = 0x10000;
    } else {
      secTer = this.firstSecTer(index + 1);
      limit = this.secondaryBoundary;
    }
    for (;;) {
      if (secTer >>> 16 > s) return secTer >>> 16;
      secTer = elements[++index];
      if ((secTer & DELTA) === 0) return limit;
    }
  }

  tertiaryAfter(index: number, s: number, t: number): number {
    const { elements } = this;
    let limit = this.tertiaryBoundary;
    let secTer: number;
    if (index === 0) {
      if (s === 0) {
        index = elements[FIRST_TERTIARY];
        limit = 0x4000;
      } else {
        index = elements[FIRST_SECONDARY];
      }
      secTer = withoutFlag(elements[index]);
    } else {
      secTer = this.firstSecTer(index + 1);
    }
    const st = s * 0x10000 + t;
    for (;;) {
      if (secTer > st) return secTer & 0xffff;
      secTer = elements[++index];
      if ((secTer & DELTA) === 0 || secTer >>> 16 > s) return limit;
      secTer = withoutFlag(secTer);
    }
  }

  private firstSecTer(index: number): number {
    const secTer = this.elements[index];
    // The common weights are left out if they come first.
    return (secTer & DELTA) === 0 ? COMMON_SEC_AND_TER_CE : Math.min(withoutFlag(secTer), COMMON_SEC_AND_TER_CE);
  }
}

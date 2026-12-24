// Ported from ICU 76.1 collationsettings.cpp, Copyright (C) 2016 and later: Unicode, Inc. and others,
// Copyright (C) 2013-2015, International Business Machines Corporation. Unicode License v3.
import { CASE_AND_TERTIARY_MASK, type CollationData, ONLY_TERTIARY_MASK, SCRIPT_UNKNOWN } from './collation.ts';
import { IcuError, U_ILLEGAL_ARGUMENT_ERROR } from './error.ts';

// attribute values, as in ucol.h
export const DEFAULT = -1;
export const PRIMARY = 0;
export const SECONDARY = 1;
export const TERTIARY = 2;
export const QUATERNARY = 3;
export const IDENTICAL = 15;
export const OFF = 16;
export const ON = 17;
export const SHIFTED_VALUE = 20;
export const NON_IGNORABLE = 21;
export const LOWER_FIRST = 24;
export const UPPER_FIRST_VALUE = 25;

// bits of the options
export const CHECK_FCD = 1;
export const NUMERIC = 2;
export const SHIFTED = 4;
export const ALTERNATE_MASK = 0xc;
export const MAX_VARIABLE_SHIFT = 4;
export const MAX_VARIABLE_MASK = 0x70;
export const UPPER_FIRST = 0x100;
export const CASE_FIRST = 0x200;
export const CASE_FIRST_AND_UPPER_MASK = CASE_FIRST | UPPER_FIRST;
export const CASE_LEVEL = 0x400;
export const BACKWARD_SECONDARY = 0x800;
export const STRENGTH_SHIFT = 12;
export const STRENGTH_MASK = 0xf000;

/** The case bits count on the tertiary level when caseLevel is off and caseFirst is on. */
export const tertiaryMask = (options: number): number =>
  (options & (CASE_LEVEL | CASE_FIRST)) === CASE_FIRST ? CASE_AND_TERTIARY_MASK : ONLY_TERTIARY_MASK;

export const sortsUpperCaseFirst = (options: number): boolean =>
  (options & (CASE_LEVEL | CASE_FIRST_AND_UPPER_MASK)) === CASE_FIRST_AND_UPPER_MASK;

const invalid = (): never => {
  throw new IcuError(U_ILLEGAL_ARGUMENT_ERROR);
};

export class Settings {
  options = (TERTIARY << STRENGTH_SHIFT) | (1 << MAX_VARIABLE_SHIFT);
  /** The highest variable primary weight. */
  variableTop = 0;
  reorderCodes: ArrayLike<number> = [];
  /** New lead bytes, or 0 for a lead byte that needs reorderRanges; null without reordering. */
  reorderTable: Uint8Array | null = null;
  private reorderRanges: Uint32Array | null = null;
  private minHighNoReorder = 0;
  /** Negative if the fast path for Latin text cannot be used. */
  fastLatinOptions = -1;
  fastLatinPrimaries = new Uint16Array(0x180);

  clone(): Settings {
    const copy = Object.assign(new Settings(), this) as Settings;
    copy.fastLatinPrimaries = this.fastLatinPrimaries.slice();
    return copy;
  }

  get strength(): number {
    return this.options >> STRENGTH_SHIFT;
  }

  get maxVariable(): number {
    return (this.options & MAX_VARIABLE_MASK) >> MAX_VARIABLE_SHIFT;
  }

  setStrength(value: number, defaults: number): void {
    if (value === DEFAULT) value = defaults >> STRENGTH_SHIFT;
    else if (!(value >= PRIMARY && value <= QUATERNARY) && value !== IDENTICAL) invalid();
    this.options = (this.options & ~STRENGTH_MASK) | (value << STRENGTH_SHIFT);
  }

  setFlag(bit: number, value: number, defaults: number): void {
    this.setBits(bit, value === ON ? bit : value === OFF ? 0 : value === DEFAULT ? defaults : invalid());
  }

  setCaseFirst(value: number, defaults: number): void {
    this.setBits(
      CASE_FIRST_AND_UPPER_MASK,
      value === OFF ? 0
        : value === LOWER_FIRST ? CASE_FIRST
        : value === UPPER_FIRST_VALUE ? CASE_FIRST_AND_UPPER_MASK
        : value === DEFAULT ? defaults
        : invalid(),
    );
  }

  setAlternate(value: number, defaults: number): void {
    this.setBits(
      ALTERNATE_MASK,
      value === NON_IGNORABLE ? 0 : value === SHIFTED_VALUE ? SHIFTED : value === DEFAULT ? defaults : invalid(),
    );
  }

  /** 0 = space, 1 = punct, 2 = symbol, 3 = currency */
  setMaxVariable(value: number, defaults: number): void {
    if (value !== DEFAULT && !(value >= 0 && value <= 3)) invalid();
    this.setBits(MAX_VARIABLE_MASK, value === DEFAULT ? defaults : value << MAX_VARIABLE_SHIFT);
  }

  private setBits(mask: number, value: number): void {
    this.options = (this.options & ~mask) | (value & mask);
  }

  setReordering(data: CollationData, codes: ArrayLike<number>): void {
    this.reorderTable = null;
    this.reorderRanges = null;
    this.reorderCodes = [];
    this.minHighNoReorder = 0;
    if (codes.length === 0 || (codes.length === 1 && codes[0] === SCRIPT_UNKNOWN)) return;
    const ranges = data.reorderRanges(codes);
    if (ranges.length === 0) return;

    const table = new Uint8Array(256);
    let b = 0;
    let firstSplit = -1;
    ranges.forEach((pair, i) => {
      const limit = pair >>> 24;
      while (b < limit) {
        table[b] = b + pair;
        ++b;
      }
      if ((pair & 0xff0000) !== 0) {
        // the limit is inside this lead byte
        table[limit] = 0;
        b = limit + 1;
        if (firstSplit < 0) firstSplit = i;
      }
    });
    while (b <= 0xff) {
      table[b] = b;
      ++b;
    }
    this.reorderTable = table;
    this.reorderCodes = codes;
    this.minHighNoReorder = (ranges[ranges.length - 1] & 0xffff0000) >>> 0;
    if (firstSplit >= 0) this.reorderRanges = Uint32Array.from(ranges.slice(firstSplit));
  }

  /** The primary weight in the order of the reorder codes, unsigned. */
  reorder(p: number): number {
    const { reorderTable } = this;
    if (reorderTable === null) return p >>> 0;
    const b = reorderTable[p >>> 24];
    if (b !== 0 || (p >>> 0) <= 1) return ((b << 24) | (p & 0xffffff)) >>> 0;
    p >>>= 0;
    if (p >= this.minHighNoReorder) return p;
    const q = (p | 0xffff) >>> 0;
    let i = 0;
    while (q >= this.reorderRanges[i]) ++i;
    return (p + (this.reorderRanges[i] << 24)) >>> 0;
  }
}

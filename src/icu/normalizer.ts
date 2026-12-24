// Ported from ICU 76.1 normalizer2impl.cpp, Copyright (C) 2009 and later: Unicode, Inc. and others,
// Copyright (C) 2009-2014, International Business Machines Corporation. Unicode License v3.
// Decomposition and combining classes, from ICU's NFC data.
import { index as file, part, part16 } from './data.ts';

// norm16 values
export const INERT = 1;
export const JAMO_L = 2;
export const JAMO_VT = 0xfe00;
export const MIN_NORMAL_MAYBE_YES = 0xfc00;
const MAPPING_HAS_CCC_LCCC_WORD = 0x80;
const MAPPING_LENGTH_MASK = 0x1f;

export const HANGUL_BASE = 0xac00;
export const HANGUL_LIMIT = 0xd7a4;

export let minDecompNoCP: number;
export let minCompNoMaybeCP: number;
export let minYesNo: number;
export let minNoNo: number;
export let minNoNoCompNoMaybeCC: number;
export let limitNoNo: number;
export let minMaybeNo: number;
export let minMaybeYes: number;
let hangulLVT: number;
let centerNoNoDelta: number;

/** Offsets into data for blocks of 16 code points. */
let blocks: Uint16Array;
let data: Uint16Array;
/** Mappings and compositions. */
export let extra: Uint16Array;
/** One bit per 32 BMP code points, set if any FCD value is not 0. */
let smallFCD: Uint8Array;
let loaded: unknown;

export function loadNormalizer(): void {
  const { nfc } = file;
  if (loaded === nfc) return;
  loaded = nfc;
  const ix = nfc.indexes;
  minDecompNoCP = ix[8];
  minCompNoMaybeCP = ix[9];
  minYesNo = ix[10];
  minNoNo = ix[11];
  limitNoNo = ix[12];
  minMaybeYes = ix[13];
  hangulLVT = ix[14] | 1;
  minNoNoCompNoMaybeCC = ix[16];
  minMaybeNo = ix[20];
  centerNoNoDelta = (minMaybeNo >> 3) - 0x40 - 1;
  data = part16(nfc.trieData);
  extra = part16(nfc.extra);
  smallFCD = part(nfc.smallFCD);

  // flatten the index of the code point trie
  const trie = part16(nfc.trieIndex);
  const { highStart } = nfc;
  blocks = new Uint16Array(highStart >> 4);
  for (let i = 0; i < 0x1000; ++i) blocks[i] = trie[i >> 2] + ((i & 3) << 4);
  for (let c = 0x10000; c < highStart; c += 0x200) {
    const block = trie[trie[(c >> 14) + 0x400 - 4] + ((c >> 9) & 31)];
    for (let i = 0; i < 32; ++i) {
      let offset: number;
      if ((block & 0x8000) === 0) {
        offset = trie[block + i];
      } else {
        // 18-bit offsets in groups of 9 entries per 8
        const group = (block & 0x7fff) + (i & ~7) + (i >> 3);
        offset = ((trie[group] << (2 + 2 * (i & 7))) & 0x30000) | trie[group + 1 + (i & 7)];
      }
      blocks[(c >> 4) + i] = offset;
    }
  }
}

/** The value of a code point or, in the BMP, a code unit. */
export function getRawNorm16(c: number): number {
  const block = c >> 4;
  return block < blocks.length ? data[blocks[block] + (c & 15)] : INERT;
}

export const getNorm16 = (c: number): number => ((c & 0x1ffc00) === 0xd800 ? INERT : getRawNorm16(c));

/** Calls back for each range of code points with the same value other than INERT. */
export function forEachRange(callback: (start: number, end: number, norm16: number) => void): void {
  const limit = blocks.length << 4;
  let start = 0;
  let value = getNorm16(0);
  let inertBlock = -1;
  for (let c = 0; c < limit; ++c) {
    if ((c & 15) === 0) {
      const block = blocks[c >> 4];
      if (block === inertBlock && value === INERT) {
        c += 15;
        continue;
      }
      if (data.subarray(block, block + 16).every((v) => v === INERT)) inertBlock = block;
    }
    const v = getNorm16(c);
    if (v !== value) {
      if (value !== INERT) callback(start, c - 1, value);
      start = c;
      value = v;
    }
  }
  if (value !== INERT) callback(start, limit - 1, value);
}

/** For a character; isHangul takes its data. */
export const isSyllable = (c: number): boolean => c >= HANGUL_BASE && c < HANGUL_LIMIT;
export const isDecompNoAlgorithmic = (norm16: number): boolean => limitNoNo <= norm16 && norm16 < minMaybeNo;
export const isHangul = (norm16: number): boolean => norm16 === minYesNo || norm16 === hangulLVT;
export const mapAlgorithmic = (c: number, norm16: number): number => c + (norm16 >> 3) - centerNoNoDelta;

const ccFromYesOrMaybeYes = (norm16: number): number => (norm16 >= MIN_NORMAL_MAYBE_YES ? (norm16 >> 1) & 0xff : 0);

/** The offset of the mapping or compositions list in extra. */
export function dataOffset(norm16: number): number {
  if (norm16 >= minMaybeNo) norm16 = norm16 - minMaybeNo + limitNoNo;
  return norm16 >> 1;
}

export const mappingLength = (offset: number): number => extra[offset] & MAPPING_LENGTH_MASK;

const leadCC = (offset: number): number =>
  (extra[offset] & MAPPING_HAS_CCC_LCCC_WORD) !== 0 ? extra[offset - 1] >> 8 : 0;

/** The combining class of a character with a mapping that is not canonical. */
export const mappingCC = (offset: number): number =>
  (extra[offset] & MAPPING_HAS_CCC_LCCC_WORD) !== 0 ? extra[offset - 1] & 0xff : 0;

/** The canonical combining class. */
export function getCombiningClass(c: number): number {
  const norm16 = getNorm16(c);
  if (norm16 >= MIN_NORMAL_MAYBE_YES) return (norm16 >> 1) & 0xff;
  if (norm16 < minNoNo || limitNoNo <= norm16) return 0;
  return mappingCC(norm16 >> 1);
}

/** lccc(c) in bits 15..8 and tccc(c) in bits 7..0. */
export function getFCD16(c: number): number {
  if (c < minDecompNoCP) return 0;
  if (c <= 0xffff && ((smallFCD[c >> 8] >> ((c >> 5) & 7)) & 1) === 0) return 0;
  let norm16 = getNorm16(c);
  if (norm16 >= limitNoNo) {
    if (norm16 >= MIN_NORMAL_MAYBE_YES) {
      const cc = (norm16 >> 1) & 0xff;
      return cc | (cc << 8);
    }
    if (norm16 >= minMaybeYes) return 0;
    if (norm16 < minMaybeNo) {
      const deltaTrailCC = norm16 & 6;
      if (deltaTrailCC <= 2) return deltaTrailCC >> 1;
      norm16 = getRawNorm16(mapAlgorithmic(c, norm16));
    }
  }
  if (norm16 <= minYesNo || norm16 === hangulLVT) return 0;
  const offset = dataOffset(norm16);
  return (extra[offset] >> 8) | (leadCC(offset) << 8);
}

/** Text in UTF-16 that keeps combining marks in canonical order. */
export class ReorderingBuffer {
  units = new Uint16Array(64);
  length = 0;
  private lastCC = 0;

  clear(): void {
    this.length = this.lastCC = 0;
  }

  private reserve(count: number): void {
    if (this.length + count > this.units.length) {
      const units = new Uint16Array(Math.max(this.units.length * 2, this.length + count));
      units.set(this.units.subarray(0, this.length));
      this.units = units;
    }
  }

  append(c: number, cc: number): void {
    this.reserve(2);
    let at = this.length;
    const size = c > 0xffff ? 2 : 1;
    if (cc !== 0 && cc < this.lastCC) {
      // goes before the marks with a higher class
      while (at > 0) {
        const previous = this.previous(at);
        if (ccFromYesOrMaybeYes(getNorm16(previous)) <= cc) break;
        at -= previous > 0xffff ? 2 : 1;
      }
      this.units.copyWithin(at + size, at, this.length);
    } else {
      this.lastCC = cc;
    }
    if (size === 1) {
      this.units[at] = c;
    } else {
      this.units[at] = (c >> 10) + 0xd7c0;
      this.units[at + 1] = (c & 0x3ff) | 0xdc00;
    }
    this.length += size;
  }

  private previous(at: number): number {
    const c = this.units[at - 1];
    if ((c & 0xfc00) === 0xdc00 && at > 1) {
      const lead = this.units[at - 2];
      if ((lead & 0xfc00) === 0xd800) return (lead << 10) + c - 0x35fdc00;
    }
    return c;
  }

  /** Appends the canonical decomposition of a code point. */
  decompose(c: number): void {
    let norm16 = c < minDecompNoCP ? INERT : getNorm16(c);
    if (norm16 >= limitNoNo) {
      if (norm16 >= minMaybeYes) return this.append(c, ccFromYesOrMaybeYes(norm16));
      if (norm16 < minMaybeNo) {
        c = mapAlgorithmic(c, norm16);
        norm16 = getRawNorm16(c);
      }
    }
    if (norm16 < minYesNo) return this.append(c, 0);
    if (isHangul(norm16)) {
      c -= HANGUL_BASE;
      this.append(0x1100 + ((c / 588) | 0), 0);
      this.append(0x1161 + (((c % 588) / 28) | 0), 0);
      if (c % 28 !== 0) this.append(0x11a7 + (c % 28), 0);
      return;
    }
    const mapping = dataOffset(norm16);
    const length = mappingLength(mapping);
    let cc = leadCC(mapping);
    for (let i = 1; i <= length; ) {
      let d = extra[mapping + i++];
      if ((d & 0xfc00) === 0xd800) d = (d << 10) + extra[mapping + i++] - 0x35fdc00;
      if (i > length) cc = extra[mapping] >> 8;
      else if (i > 2 + Number(d > 0xffff)) cc = ccFromYesOrMaybeYes(getRawNorm16(d));
      this.append(d, cc);
    }
  }

  toString(): string {
    let s = '';
    for (let i = 0; i < this.length; i += 4096) {
      s += String.fromCharCode.apply(null, this.units.subarray(i, Math.min(i + 4096, this.length)) as unknown as number[]);
    }
    return s;
  }
}

const buffer = new ReorderingBuffer();

/** Canonical decomposition (NFD). */
export function nfd(s: string): string {
  let i = 0;
  while (i < s.length && s.charCodeAt(i) < minDecompNoCP) ++i;
  if (i === s.length) return s;
  buffer.clear();
  for (i = 0; i < s.length; ) {
    const c = s.codePointAt(i);
    i += c > 0xffff ? 2 : 1;
    buffer.decompose(c);
  }
  return buffer.toString();
}

/**
 * The decomposition of one code point as the caller's buffer content, or false if there is none.
 */
export function getDecomposition(c: number, out: ReorderingBuffer): boolean {
  if (c < minDecompNoCP) return false;
  const norm16 = getNorm16(c);
  if (norm16 >= minMaybeYes || norm16 < minYesNo) return false;
  out.clear();
  out.decompose(c);
  return true;
}

// Ported from ICU 76.1 caniter.cpp and normalizer2impl.cpp, Copyright (C) 2009 and later: Unicode, Inc.
// and others, Copyright (C) 1996-2015, International Business Machines Corporation. Unicode License v3.
import { index } from './data.ts';
import { IcuError, U_BUFFER_OVERFLOW_ERROR, U_ILLEGAL_ARGUMENT_ERROR, U_UNSUPPORTED_ERROR } from './error.ts';
import {
  dataOffset,
  extra,
  forEachRange,
  getCombiningClass,
  getFCD16,
  getNorm16,
  getRawNorm16,
  HANGUL_BASE,
  isDecompNoAlgorithmic,
  isHangul,
  JAMO_L,
  mapAlgorithmic,
  mappingCC,
  mappingLength,
  MIN_NORMAL_MAYBE_YES,
  minMaybeNo,
  minMaybeYes,
  minNoNo,
  minYesNo,
  nfd,
} from './normalizer.ts';

/** For each character the ones whose decomposition is one-way and starts with it. */
let origins: Map<number, number[]>;
/** Characters that may follow the first one of a decomposition. */
let continuing: Set<number>;
let loaded: unknown;

function load(): void {
  if (loaded === index.nfc) return;
  loaded = index.nfc;
  origins = new Map();
  continuing = new Set();
  forEachRange((start, end, norm16) => {
    // Nothing for 2-way mappings: their composites are found through the first character.
    if ((minYesNo <= norm16 && norm16 < minNoNo) || (minMaybeNo <= norm16 && norm16 < minMaybeYes)) return;
    for (let c = start; c <= end; ++c) {
      if (norm16 >= minMaybeYes) continuing.add(c);
      else if (norm16 >= minYesNo) addMapping(c, norm16);
    }
  });
}

function addMapping(c: number, norm16: number): void {
  let c2 = c;
  if (isDecompNoAlgorithmic(norm16)) {
    c2 = mapAlgorithmic(c2, norm16);
    norm16 = getRawNorm16(c2);
  }
  if (norm16 > minYesNo) {
    const mapping = dataOffset(norm16);
    if (c === c2 && mappingCC(mapping) !== 0) continuing.add(c);
    const length = mappingLength(mapping);
    if (length === 0) return;
    let i = mapping + 1;
    const next = (): number => {
      const unit = extra[i++];
      return (unit & 0xfc00) === 0xd800 ? (unit << 10) + extra[i++] - 0x35fdc00 : unit;
    };
    c2 = next();
    if (norm16 >= minNoNo) {
      while (i <= mapping + length) continuing.add(next());
    }
  }
  const list = origins.get(c2);
  if (list === undefined) origins.set(c2, [c]);
  else list.push(c);
}

const COMP_1_LAST_TUPLE = 0x8000;
const COMP_1_TRIPLE = 1;
const COMP_2_TRAIL_MASK = 0xffc0;

const isDecompYes = (norm16: number): boolean => norm16 < minYesNo || minMaybeYes <= norm16;

function addComposites(norm16: number, set: Set<number>): void {
  let list = dataOffset(norm16);
  if (!isDecompYes(norm16)) list += 1 + mappingLength(list);
  let first: number;
  do {
    first = extra[list];
    let compositeAndForward: number;
    if ((first & COMP_1_TRIPLE) === 0) {
      compositeAndForward = extra[list + 1];
      list += 2;
    } else {
      compositeAndForward = ((extra[list + 1] & ~COMP_2_TRAIL_MASK) << 16) | extra[list + 2];
      list += 3;
    }
    const composite = compositeAndForward >> 1;
    if ((compositeAndForward & 1) !== 0) addComposites(getRawNorm16(composite), set);
    set.add(composite);
  } while ((first & COMP_1_LAST_TUPLE) === 0);
}

/** Are the combining marks in canonical order, even if they are parts of composites? */
export function isFCD(s: string): boolean {
  let previous = 0;
  for (let i = 0; i < s.length; ) {
    const c = s.codePointAt(i);
    const fcd16 = getFCD16(c);
    if (fcd16 > 0xff && (previous & 0xff) > fcd16 >> 8) return false;
    previous = fcd16;
    i += c > 0xffff ? 2 : 1;
  }
  return true;
}

/** Calls back for all characters with a decomposition other than Hangul syllables, in ascending order. */
export function forEachComposite(callback: (c: number) => void): void {
  forEachRange((start, end, norm16) => {
    if (isDecompYes(norm16) || isHangul(norm16)) return;
    for (let c = start; c <= end; ++c) callback(c);
  });
}

const hasCompositions = (norm16: number): boolean =>
  (JAMO_L <= norm16 && norm16 < minYesNo) || (minMaybeYes <= norm16 && norm16 < MIN_NORMAL_MAYBE_YES);

/** The characters whose decomposition starts with c, in ascending order. */
export function getCanonStartSet(c: number): number[] {
  load();
  const set = new Set(origins.get(c));
  const norm16 = getNorm16(c);
  if (norm16 === JAMO_L) {
    const syllable = HANGUL_BASE + (c - 0x1100) * 588;
    for (let i = 0; i < 588; ++i) set.add(syllable + i);
  } else if (hasCompositions(norm16)) {
    addComposites(norm16, set);
  }
  return Array.from(set).sort((a, b) => a - b);
}

const isSegmentStarter = (c: number): boolean => !continuing.has(c);

const MAX_SEGMENT = 256;
const MAX_RESULTS = 4096;
const MAX_PERMUTE_DEPTH = 8;

/** All permutations of the characters, but those with combining class 0 only in the first place. */
function permute(s: string, result: Set<string>, depth: number): void {
  if (depth > MAX_PERMUTE_DEPTH) throw new IcuError(U_UNSUPPORTED_ERROR);
  if (s.length <= 1 || (s.length === 2 && s.codePointAt(0) > 0xffff)) {
    result.add(s);
    return;
  }
  for (let i = 0; i < s.length; ) {
    const c = String.fromCodePoint(s.codePointAt(i));
    if (i === 0 || getCombiningClass(c.codePointAt(0)) !== 0) {
      const rest = new Set<string>();
      permute(s.slice(0, i) + s.slice(i + c.length), rest, depth + 1);
      for (const x of rest) result.add(c + x);
    }
    i += c.length;
  }
}

/** Adds the segment and what results from replacing parts of it by composites. */
function addEquivalents(segment: string, result: Set<string>): void {
  result.add(segment);
  for (let i = 0; i < segment.length; ) {
    const c = segment.codePointAt(i);
    for (const composite of getCanonStartSet(c)) {
      const remainder = extract(composite, segment.slice(i));
      if (remainder === null) continue;
      const prefix = segment.slice(0, i) + String.fromCodePoint(composite);
      for (const x of remainder) result.add(prefix + x);
      if (result.size > MAX_RESULTS) throw new IcuError(U_UNSUPPORTED_ERROR);
    }
    i += c > 0xffff ? 2 : 1;
  }
}

/** The equivalents of what remains without the decomposition of the composite, null if it is not there. */
function extract(composite: number, segment: string): Set<string> | null {
  const decomposition = Array.from(nfd(String.fromCodePoint(composite)));
  let matched = 0;
  let rest = '';
  let i = 0;
  while (i < segment.length && matched < decomposition.length) {
    const c = String.fromCodePoint(segment.codePointAt(i));
    i += c.length;
    if (c === decomposition[matched]) ++matched;
    else rest += c;
  }
  if (matched < decomposition.length) return null;
  rest += segment.slice(i);
  const result = new Set<string>();
  if (rest === '') return result.add('');
  if (nfd(String.fromCodePoint(composite) + rest) !== segment) return null;
  addEquivalents(rest, result);
  return result;
}

function getEquivalents(segment: string): string[] {
  if (segment.length > MAX_SEGMENT) throw new IcuError(U_BUFFER_OVERFLOW_ERROR);
  const basic = new Set<string>();
  addEquivalents(segment, basic);
  const result = new Set<string>();
  for (const item of basic) {
    const permutations = new Set<string>();
    permute(item, permutations, 0);
    for (const x of permutations) if (nfd(x) === segment) result.add(x);
  }
  if (result.size === 0) throw new IcuError(U_ILLEGAL_ARGUMENT_ERROR);
  return Array.from(result);
}

/** The canonically equivalent forms of each part of a text in NFD. */
export function equivalentPieces(s: string): string[][] {
  load();
  const pieces: string[][] = [];
  let start = 0;
  for (let i = 0; i < s.length; ) {
    const c = s.codePointAt(i);
    if (i !== 0 && isSegmentStarter(c)) {
      pieces.push(getEquivalents(s.slice(start, i)));
      start = i;
    }
    i += c > 0xffff ? 2 : 1;
  }
  pieces.push(s === '' ? [''] : getEquivalents(s.slice(start)));
  return pieces;
}

/** All combinations of the pieces, the last piece changes fastest. */
export function* combinations(pieces: string[][]): Generator<string> {
  const current = pieces.map(() => 0);
  for (;;) {
    yield pieces.map((piece, i) => piece[current[i]]).join('');
    let i = pieces.length - 1;
    while (i >= 0 && ++current[i] === pieces[i].length) current[i--] = 0;
    if (i < 0) return;
  }
}

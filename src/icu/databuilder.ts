// Ported from ICU 76.1 collationdatabuilder.cpp, Copyright (C) 2012 and later: Unicode, Inc. and
// others, Copyright (C) 2012-2015, International Business Machines Corporation. Unicode License v3.
import * as C from './collation.ts';
import { CollationData } from './collation.ts';
import { IcuError, U_BUFFER_OVERFLOW_ERROR, U_UNSUPPORTED_ERROR } from './error.ts';
import { buildFastLatin } from './fastlatinbuilder.ts';
import { CollationIterator } from './iterator.ts';
import { getFCD16, HANGUL_BASE, HANGUL_LIMIT } from './normalizer.ts';
import { markLeadSurrogates } from './reader.ts';
import type { CodePointSet } from './trie.ts';
import { buildCharsTrie, MutableTrie, readCharsTrie } from './triebuilder.ts';

/** An expansion has at most so many CEs. */
export const MAX_EXPANSION = 31;
const MAX_INDEX = 0x7ffff;
const NUM_JAMO = 19 + 21 + 27;
const HANGUL_CE32 = C.SPECIAL_LOW_BYTE | C.HANGUL_TAG;
/** In the index of a BUILDER_DATA_TAG: not a list of contexts but a Jamo. */
const IS_BUILDER_JAMO = 0x100;

const makeCE32 = (tag: number, index: number, length = 0): number =>
  (index << 13) | (length << 8) | C.SPECIAL_LOW_BYTE | tag;

const tooBig = (): IcuError => new IcuError(U_BUFFER_OVERFLOW_ERROR);

function checkIndex(index: number): number {
  if (index > MAX_INDEX) throw tooBig();
  return index;
}

const jamoAt = (i: number): number => (i < 19 ? 0x1100 + i : i < 40 ? 0x1161 + i - 19 : 0x11a8 + i - 40);

const hasContext = (ce32: number): boolean => C.hasCE32Tag(ce32, C.PREFIX_TAG) || C.hasCE32Tag(ce32, C.CONTRACTION_TAG);

/** Collation elements; the length also counts those after the 31st, which are not stored. */
export class Elements {
  hi = new Int32Array(MAX_EXPANSION);
  lo = new Int32Array(MAX_EXPANSION);
  length = 0;

  push(hi: number, lo: number): void {
    if (this.length < MAX_EXPANSION) {
      this.hi[this.length] = hi;
      this.lo[this.length] = lo;
    }
    ++this.length;
  }

  equals(other: Elements): boolean {
    if (this.length !== other.length) return false;
    for (let i = 0; i < this.length; ++i) {
      if (this.hi[i] !== other.hi[i] || this.lo[i] !== other.lo[i]) return false;
    }
    return true;
  }
}

/**
 * One mapping of a character with contexts. They are in a list that starts with the mapping without
 * context, ordered by prefix length, prefix and contraction suffix.
 */
interface Conditional {
  index: number;
  /** One unit with the length of the prefix, the prefix, the suffix. */
  context: string;
  ce32: number;
  /** Set while building: the mapping for all contexts with this prefix. */
  defaultCE32: number;
  /** The serialized form of the list, in its first item. */
  builtCE32: number;
  next: Conditional | null;
}

/** The mapping of a character for its list of conditional mappings. */
const contextCE32 = (head: Conditional): number => makeCE32(C.BUILDER_DATA_TAG, head.index);

const isContextCE32 = (ce32: number): boolean => C.hasCE32Tag(ce32, C.BUILDER_DATA_TAG);

/** Something before the first item. */
const listStart = (): Conditional => ({ index: -1, context: '', ce32: 0, defaultCE32: 0, builtCE32: 0, next: null });

/** Growing typed arrays with the positions of each value. */
class Values {
  items = new Int32Array(256);
  length = 0;
  private positions = new Map<number, number[]>();

  /** width items make one entry, the last of them is the one to search for. */
  push(...entry: number[]): void {
    if (this.length + entry.length > this.items.length) {
      const items = new Int32Array(this.items.length * 2);
      items.set(this.items);
      this.items = items;
    }
    for (const x of entry) this.items[this.length++] = x;
    const last = this.items[this.length - 1];
    const list = this.positions.get(last);
    if (list === undefined) this.positions.set(last, [this.length - 1]);
    else list.push(this.length - 1);
  }

  /** Where the items are, or -1. */
  find(items: number[], width: number): number {
    for (const position of this.positions.get(items[width - 1]) ?? []) {
      const start = position - width + 1;
      if (start + items.length <= this.length && items.every((x, i) => this.items[start + i] === x)) return start;
    }
    return -1;
  }
}

/** Fetches CEs with the unfinished data. */
class BuilderIterator extends CollationIterator {
  private builder: DataBuilder;

  constructor(builder: DataBuilder, data: CollationData) {
    super(data);
    this.builder = builder;
  }

  fetch(s: string, start: number, out: Elements): void {
    const { data, builder } = this;
    data.ce32s = builder.ce32s.items;
    data.ces = builder.ces.items;
    this.setUTF16(s, start, false, false);
    let c: number;
    while ((c = this.nextCodePoint()) >= 0) {
      this.length = 0;
      let d = data;
      let ce32 = d.trie.get(c);
      if (ce32 === C.FALLBACK_CE32) {
        d = d.base;
        ce32 = d.trie.get(c);
      }
      this.appendCEs(d, c, ce32);
      for (let i = 0; i < this.length; ++i) {
        if (this.hi[i] !== 0 || this.lo[i] !== 0) out.push(this.hi[i], this.lo[i]);
      }
    }
  }

  protected override getCE32FromBuilderData(ce32: number): number {
    if ((ce32 & IS_BUILDER_JAMO) !== 0) return this.data.trie.get(ce32 >>> 13);
    return this.builder.getBuiltCE32(ce32);
  }
}

/** Gives the final CE for a temporary one, or null for any other. */
export type Modifier = (hi: number, lo: number) => C.CE | null;

export class DataBuilder {
  /** Has any mapping been added? */
  modified = false;
  ce32s = new Values();
  ces = new Values();
  private base: CollationData;
  private trie = new MutableTrie(C.FALLBACK_CE32);
  private conditionals: Conditional[] = [];
  /** Characters with prefixes or contractions. */
  private contextChars = new Set<number>();
  private contexts = new Uint16Array(1024);
  private contextsLength = 0;
  private contextIndexes = new Map<string, number>();
  private unsafeBackward: CodePointSet;
  private data: CollationData;
  private iterator: BuilderIterator;

  constructor(base: CollationData) {
    this.base = base;
    this.ce32s.push(0); // for U+0000
    this.trie.setRange(HANGUL_BASE, HANGUL_LIMIT - 1, HANGUL_CE32);
    this.unsafeBackward = base.unsafeBackward.clone();
    const data = new CollationData(base);
    data.trie = this.trie;
    data.contexts = this.contexts;
    data.jamoCE32s = Int32Array.from({ length: NUM_JAMO }, (_, i) => makeCE32(C.BUILDER_DATA_TAG, jamoAt(i)) | IS_BUILDER_JAMO);
    this.data = data;
    this.iterator = new BuilderIterator(this, data);
  }

  /** Appends the CEs for prefix | s. */
  getCEs(prefix: string, s: string, out: Elements): void {
    this.iterator.fetch(prefix + s, prefix.length, out);
  }

  private newConditional(context: string, ce32: number): Conditional {
    const index = checkIndex(this.conditionals.length);
    const cond = { index, context, ce32, defaultCE32: C.NO_CE32, builtCE32: C.NO_CE32, next: null };
    this.conditionals.push(cond);
    return cond;
  }

  getBuiltCE32(ce32: number): number {
    const cond = this.conditionals[ce32 >>> 13];
    if (cond.builtCE32 === C.NO_CE32) {
      if (this.contextsLength > MAX_INDEX >> 1) this.clearContexts();
      cond.builtCE32 = this.buildContext(cond);
    }
    return cond.builtCE32;
  }

  addCE32(prefix: string, s: string, ce32: number): void {
    const c = s.codePointAt(0);
    const suffix = s.slice(c > 0xffff ? 2 : 1);
    let old = this.trie.get(c);
    const conditional = prefix !== '' || suffix !== '';
    if (old === C.FALLBACK_CE32) {
      // Copy the mappings of the base if some of them will remain.
      const baseCE32 = this.finalBaseCE32(c);
      if (conditional || hasContext(baseCE32)) {
        old = this.copyFromBase(c, baseCE32, true);
        this.trie.set(c, old);
      }
    }
    this.modified = true;
    if (!conditional) {
      if (isContextCE32(old)) {
        const cond = this.conditionals[old >>> 13];
        cond.builtCE32 = C.NO_CE32;
        cond.ce32 = ce32;
      } else {
        this.trie.set(c, ce32);
      }
      return;
    }
    let cond: Conditional;
    if (isContextCE32(old)) {
      cond = this.conditionals[old >>> 13];
      cond.builtCE32 = C.NO_CE32;
    } else {
      cond = this.newConditional('\0', old);
      this.trie.set(c, contextCE32(cond));
      this.contextChars.add(c);
    }
    const context = String.fromCharCode(prefix.length) + prefix + suffix;
    this.addUnsafe(suffix);
    while (cond.next !== null && cond.next.context < context) cond = cond.next;
    if (cond.next !== null && cond.next.context === context) {
      cond.next.ce32 = ce32;
    } else {
      const added = this.newConditional(context, ce32);
      added.next = cond.next;
      cond.next = added;
    }
  }

  private addUnsafe(suffix: string): void {
    for (const c of suffix) this.unsafeBackward.add(c.codePointAt(0));
  }

  private finalBaseCE32(c: number): number {
    return this.base.finalCE32(this.base.trie.get(c));
  }

  /** The CE as a CE32, or NO_CE32 if it does not fit in there. */
  private simpleCE32(hi: number, lo: number): number {
    if ((hi & 0xffff) === 0 && (lo & 0xff00ff) === 0) return hi | (lo >>> 16) | ((lo >> 8) & 0xff);
    if ((hi & 0xff) === 0 && lo === C.COMMON_SEC_AND_TER_CE) return hi | C.SPECIAL_LOW_BYTE | C.LONG_PRIMARY_TAG;
    if (hi === 0 && (lo & 0xff) === 0) return lo | C.SPECIAL_LOW_BYTE | C.LONG_SECONDARY_TAG;
    return C.NO_CE32;
  }

  private encodeOne(hi: number, lo: number): number {
    const ce32 = this.simpleCE32(hi, lo);
    if (ce32 !== C.NO_CE32) return ce32;
    return this.encodeExpansion([lo | 0, hi | 0]);
  }

  encode(elements: Elements): number {
    const { hi, lo, length } = elements;
    if (length === 0) return 0;
    if (length === 1) return this.encodeOne(hi[0], lo[0]);
    if (
      length === 2 &&
      hi[0] !== 0 && (hi[0] & 0xffffff) === 0 && (lo[0] & 0xffff00ff) === 0x05000000 &&
      hi[1] === 0 && (lo[1] & 0xffffff) === 0x0500
    ) {
      return hi[0] | ((lo[0] & 0xff00) << 8) | ((lo[1] >>> 16) & 0xff00) | C.SPECIAL_LOW_BYTE | C.LATIN_EXPANSION_TAG;
    }
    const simple: number[] = [];
    const halves: number[] = [];
    for (let i = 0; i < length; ++i) {
      simple.push(this.simpleCE32(hi[i], lo[i]));
      halves.push(lo[i], hi[i]);
    }
    return simple.includes(C.NO_CE32) ? this.encodeExpansion(halves) : this.encodeExpansion32(simple);
  }

  /** Lower and upper halves in turn. */
  private encodeExpansion(halves: number[]): number {
    const { ces } = this;
    let index = ces.find(halves, 2);
    if (index < 0) {
      index = ces.length;
      for (let i = 0; i < halves.length; i += 2) ces.push(halves[i], halves[i + 1]);
    }
    return makeCE32(C.EXPANSION_TAG, checkIndex(index >> 1), halves.length >> 1);
  }

  private encodeExpansion32(items: number[]): number {
    const { ce32s } = this;
    let index = ce32s.find(items, 1);
    if (index < 0) {
      index = ce32s.length;
      for (const x of items) ce32s.push(x);
    }
    return makeCE32(C.EXPANSION32_TAG, checkIndex(index), items.length);
  }

  /** Copies a mapping of the base, with its prefixes and contractions as a list of conditional mappings. */
  private copyFromBase(c: number, ce32: number, withContext: boolean): number {
    if (!C.isSpecialCE32(ce32)) return ce32;
    const { base } = this;
    const index = ce32 >>> 13;
    const length = (ce32 >> 8) & 31;
    switch (ce32 & 0xf) {
      case C.LONG_PRIMARY_TAG:
      case C.LONG_SECONDARY_TAG:
      case C.LATIN_EXPANSION_TAG:
        return ce32;
      case C.EXPANSION32_TAG:
        return this.encodeExpansion32(Array.from(base.ce32s.subarray(index, index + length)));
      case C.EXPANSION_TAG:
        return this.encodeExpansion(Array.from(base.ces.subarray(2 * index, 2 * (index + length))));
      case C.PREFIX_TAG: {
        ce32 = base.readCE32(index); // without a prefix
        if (!withContext) return this.copyFromBase(c, ce32, false);
        const start = listStart();
        let last = this.copyContexts('\0', c, ce32, start);
        for (const [key, value] of readCharsTrie(base.contexts, index + 2)) {
          last = this.copyContexts(String.fromCharCode(key.length) + reverse(key), c, value, last);
        }
        this.contextChars.add(c);
        return contextCE32(start.next);
      }
      case C.CONTRACTION_TAG: {
        if (!withContext) return this.copyFromBase(c, base.readCE32(index), false);
        const start = listStart();
        this.copyContexts('\0', c, ce32, start);
        this.contextChars.add(c);
        return contextCE32(start.next);
      }
      case C.OFFSET_TAG:
        return C.primaryFromOffsetData(c, base.ces[2 * index + 1], base.ces[2 * index]) |
          C.SPECIAL_LOW_BYTE | C.LONG_PRIMARY_TAG;
      case C.IMPLICIT_TAG:
        return this.encodeOne(C.unassignedPrimary(c), C.COMMON_SEC_AND_TER_CE);
      default:
        throw new IcuError(U_UNSUPPORTED_ERROR); // Hangul syllables
    }
  }

  /** Appends the mappings for one prefix after the last item of a list and returns the new last one. */
  private copyContexts(context: string, c: number, ce32: number, last: Conditional): Conditional {
    const append = (key: string, value: number): void => {
      last = last.next = this.newConditional(key, this.copyFromBase(c, value, true));
    };
    if (!C.hasCE32Tag(ce32, C.CONTRACTION_TAG)) {
      append(context, ce32);
      return last;
    }
    const index = ce32 >>> 13;
    // Otherwise the default is only a fallback to a shorter prefix.
    if ((ce32 & C.CONTRACT_SINGLE_CP_NO_MATCH) === 0) append(context, this.base.readCE32(index));
    for (const [suffix, value] of readCharsTrie(this.base.contexts, index + 2)) append(context + suffix, value);
    return last;
  }

  /** Copies everything, with other CEs where the modifier has them. */
  copyFrom(source: DataBuilder, modify: Modifier): void {
    source.trie.forEach((c, ce32) => {
      if (ce32 === C.FALLBACK_CE32 || ce32 === HANGUL_CE32) return;
      this.trie.set(c, this.copyCE32(source, ce32, modify));
      if (isContextCE32(ce32)) this.contextChars.add(c);
    });
    this.modified ||= source.modified;
  }

  private copyCE32(source: DataBuilder, ce32: number, modify: Modifier): number {
    const index = ce32 >>> 13;
    const length = (ce32 >> 8) & 31;
    if (!C.isSpecialCE32(ce32)) {
      const ce = modify(ce32 & 0xffff0000, ((ce32 & 0xff00) << 16) | ((ce32 & 0xff) << 8));
      return ce === null ? ce32 : this.encodeOne(ce[0], ce[1]);
    }
    if (C.hasCE32Tag(ce32, C.EXPANSION32_TAG)) {
      const items = Array.from(source.ce32s.items.subarray(index, index + length));
      const modified = items.map((x) => {
        return C.isSpecialCE32(x) ? null : modify(x & 0xffff0000, ((x & 0xff00) << 16) | ((x & 0xff) << 8));
      });
      if (modified.every((x) => x === null)) return this.encodeExpansion32(items);
      const elements = new Elements();
      modified.forEach((ce, i) => elements.push(...(ce ?? C.ceFromCE32(items[i]))));
      return this.encode(elements);
    }
    if (C.hasCE32Tag(ce32, C.EXPANSION_TAG)) {
      const halves = Array.from(source.ces.items.subarray(2 * index, 2 * (index + length)));
      const elements = new Elements();
      let isModified = false;
      for (let i = 0; i < halves.length; i += 2) {
        const ce = modify(halves[i + 1], halves[i]);
        if (ce !== null) isModified = true;
        elements.push(...(ce ?? ([halves[i + 1], halves[i]] satisfies C.CE)));
      }
      return isModified ? this.encode(elements) : this.encodeExpansion(halves);
    }
    if (isContextCE32(ce32)) {
      let cond = source.conditionals[index];
      let last = this.newConditional(cond.context, this.copyCE32(source, cond.ce32, modify));
      const copy = contextCE32(last);
      while (cond.next !== null) {
        cond = cond.next;
        last = last.next = this.newConditional(cond.context, this.copyCE32(source, cond.ce32, modify));
        this.addUnsafe(cond.context.slice(cond.context.charCodeAt(0) + 1));
      }
      return copy;
    }
    return ce32; // long CEs and Latin expansions
  }

  /** Copies mappings of the base, so that there is no need to look them up in two places. */
  optimize(set: Iterable<number>): void {
    for (const c of set) {
      this.modified = true;
      if (this.trie.get(c) === C.FALLBACK_CE32) this.trie.set(c, this.copyFromBase(c, this.finalBaseCE32(c), true));
    }
  }

  suppressContractions(set: Iterable<number>): void {
    for (const c of set) {
      this.modified = true;
      const ce32 = this.trie.get(c);
      if (ce32 === C.FALLBACK_CE32) {
        const baseCE32 = this.finalBaseCE32(c);
        if (hasContext(baseCE32)) this.trie.set(c, this.copyFromBase(c, baseCE32, false));
      } else if (isContextCE32(ce32)) {
        this.trie.set(c, this.conditionals[ce32 >>> 13].ce32);
        this.contextChars.delete(c);
      }
    }
  }

  /** Makes the runtime data. The builder cannot be used after that. */
  build(): CollationData {
    const { base, trie, ce32s, data, unsafeBackward } = this;
    this.clearContexts();
    for (const c of Array.from(this.contextChars).sort((a, b) => a - b)) {
      trie.set(c, this.buildContext(this.conditionals[trie.get(c) >>> 13]));
    }

    const jamo = this.jamoCE32s();
    if (jamo !== null) {
      // a flag for the syllables with a leading Jamo if there are only simple CE32s
      const simpleVT = !jamo.slice(19).some(C.isSpecialCE32);
      for (let i = 0; i < 19; ++i) {
        const simple = simpleVT && !C.isSpecialCE32(jamo[i]);
        const start = HANGUL_BASE + i * 588;
        trie.setRange(start, start + 587, simple ? HANGUL_CE32 | C.HANGUL_NO_SPECIAL_JAMO : HANGUL_CE32);
      }
      data.jamoCE32s = Int32Array.from(jamo);
    } else {
      for (let start = HANGUL_BASE; start < HANGUL_LIMIT; start += 588) trie.setRange(start, start + 587, base.trie.get(start));
      data.jamoCE32s = base.jamoCE32s;
    }

    this.setDigits();
    trie.setLeadUnits(C.SPECIAL_LOW_BYTE | C.LEAD_SURROGATE_TAG);
    ce32s.items[0] = trie.get(0);
    trie.set(0, C.SPECIAL_LOW_BYTE | C.U0000_TAG);
    markLeadSurrogates(unsafeBackward);

    data.trie = trie;
    data.ce32s = ce32s.items.slice(0, ce32s.length);
    data.ces = this.ces.items.slice(0, this.ces.length);
    data.contexts = this.contexts.slice(0, this.contextsLength);
    data.unsafeBackward = unsafeBackward;
    data.numericPrimary = base.numericPrimary;
    data.compressibleBytes = base.compressibleBytes;
    data.numScripts = base.numScripts;
    data.scriptsIndex = base.scriptsIndex;
    data.scriptStarts = base.scriptStarts;
    data.setFastLatin(buildFastLatin(data));
    return data;
  }

  /** The CE32s of the conjoining Jamo, or null if none of them has been tailored. */
  private jamoCE32s(): number[] | null {
    const { base, trie } = this;
    const jamo = Array.from({ length: NUM_JAMO }, (_, i) => trie.get(jamoAt(i)));
    if (jamo.every((ce32) => ce32 === C.FALLBACK_CE32)) return null;
    return jamo.map((ce32, i) => {
      return ce32 === C.FALLBACK_CE32 ? this.copyFromBase(jamoAt(i), base.trie.get(jamoAt(i)), true) : ce32;
    });
  }

  /** Marks the digits that have their own mapping here; the base knows which characters are digits. */
  private setDigits(): void {
    this.trie.forEach((c, ce32) => {
      if (ce32 === C.FALLBACK_CE32) return;
      const baseCE32 = this.base.trie.get(c);
      if (!C.hasCE32Tag(baseCE32, C.DIGIT_TAG)) return;
      let index = this.ce32s.find([ce32], 1);
      if (index < 0) {
        index = this.ce32s.length;
        this.ce32s.push(ce32);
      }
      this.trie.set(c, makeCE32(C.DIGIT_TAG, checkIndex(index), (baseCE32 >> 8) & 0xf));
    });
  }

  // ---- contexts ----

  private clearContexts(): void {
    this.contextsLength = 0;
    this.contextIndexes.clear();
    for (const cond of this.conditionals) cond.builtCE32 = C.NO_CE32;
  }

  /** Serializes a list of conditional mappings: a trie of prefixes with tries of contraction suffixes. */
  private buildContext(head: Conditional): number {
    const prefixes: [string, number][] = [];
    let cond = head;
    for (;;) {
      // the items with the same prefix
      const prefixLength = cond.context.charCodeAt(0);
      const prefix = cond.context.slice(0, prefixLength + 1);
      const first = cond;
      let last: Conditional;
      do {
        last = cond;
        last.defaultCE32 = C.NO_CE32;
        cond = cond.next;
      } while (cond !== null && cond.context.startsWith(prefix));

      const suffixStart = prefixLength + 1;
      let ce32 = last.ce32;
      if (last.context.length !== suffixStart) {
        let emptySuffixCE32 = 0;
        let flags = C.CONTRACT_NEXT_CCC;
        let item = first;
        if (first.context.length === suffixStart) {
          emptySuffixCE32 = first.ce32;
          item = first.next;
        } else {
          // No mapping for the prefix and the character alone: take the one with the longest shorter prefix.
          flags |= C.CONTRACT_SINGLE_CP_NO_MATCH;
          for (let other = head; ; other = other.next) {
            const length = other.context.charCodeAt(0);
            if (length === prefixLength) break;
            if (other.defaultCE32 !== C.NO_CE32 && prefix.endsWith(other.context.slice(1, 1 + length))) {
              emptySuffixCE32 = other.defaultCE32;
            }
          }
        }
        const suffixes: [string, number][] = [];
        for (;;) {
          const suffix = item.context.slice(suffixStart);
          if (getFCD16(suffix.codePointAt(0)) <= 0xff) flags &= ~C.CONTRACT_NEXT_CCC;
          if (getFCD16(lastCodePoint(suffix)) > 0xff) flags |= C.CONTRACT_TRAILING_CCC;
          suffixes.push([suffix, item.ce32]);
          if (item === last) break;
          item = item.next;
        }
        ce32 = makeCE32(C.CONTRACTION_TAG, this.addTrie(emptySuffixCE32, suffixes)) | flags;
      }
      first.defaultCE32 = ce32;
      if (prefixLength === 0) {
        if (cond === null) return ce32;
      } else {
        prefixes.push([reverse(prefix.slice(1)), ce32]);
        if (cond === null) break;
      }
    }
    prefixes.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    return makeCE32(C.PREFIX_TAG, this.addTrie(head.defaultCE32, prefixes));
  }

  private addTrie(defaultCE32: number, entries: [string, number][]): number {
    const key = defaultCE32 + JSON.stringify(entries);
    let index = this.contextIndexes.get(key);
    if (index !== undefined) return index;
    index = checkIndex(this.contextsLength);
    const units = buildCharsTrie(entries);
    if (index + 2 + units.length > this.contexts.length) {
      const contexts = new Uint16Array((index + 2 + units.length) * 2);
      contexts.set(this.contexts);
      this.contexts = this.data.contexts = contexts;
    }
    this.contexts[index] = defaultCE32 >>> 16;
    this.contexts[index + 1] = defaultCE32;
    this.contexts.set(units, index + 2);
    this.contextsLength = index + 2 + units.length;
    this.contextIndexes.set(key, index);
    return index;
  }
}

function lastCodePoint(s: string): number {
  const c = s.codePointAt(s.length - 2);
  return c > 0xffff ? c : s.charCodeAt(s.length - 1);
}

/** Turns the code points around. */
const reverse = (s: string): string => Array.from(s).reverse().join('');

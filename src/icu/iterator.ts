// Ported from ICU 76.1 collationiterator.cpp and utf8/utf16collationiterator.cpp, Copyright (C) 2016
// and later: Unicode, Inc. and others, Copyright (C) 2010-2014, International Business Machines
// Corporation. Unicode License v3.
import {
  type CollationData,
  COMMON_SEC_AND_TER_CE,
  CONTRACT_NEXT_CCC,
  CONTRACT_SINGLE_CP_NO_MATCH,
  CONTRACT_TRAILING_CCC,
  CONTRACTION_TAG,
  DIGIT_TAG,
  EXPANSION32_TAG,
  EXPANSION_TAG,
  FALLBACK_CE32,
  FFFD_CE32,
  HANGUL_NO_SPECIAL_JAMO,
  HANGUL_TAG,
  hasCE32Tag,
  BUILDER_DATA_TAG,
  IMPLICIT_TAG,
  LATIN_EXPANSION_TAG,
  LEAD_SURROGATE_TAG,
  LONG_PRIMARY_TAG,
  LONG_SECONDARY_TAG,
  NO_CE32,
  NO_CE_LOWER,
  NO_CE_PRIMARY,
  OFFSET_TAG,
  PREFIX_TAG,
  primaryFromOffsetData,
  SPECIAL_LOW_BYTE,
  U0000_TAG,
  UNASSIGNED_CE32,
  unassignedPrimary,
} from './collation.ts';
import { IcuError, U_INTERNAL_PROGRAM_ERROR } from './error.ts';
import { getFCD16, HANGUL_BASE, ReorderingBuffer } from './normalizer.ts';
import { CharsTrie, NO_MATCH } from './trie.ts';

const LONG_PRIMARY_LOW_BYTE = SPECIAL_LOW_BYTE | LONG_PRIMARY_TAG;

/** Combining marks that a discontiguous contraction has skipped, to be read before the other text. */
class Skipped {
  private old: number[] = [];
  private fresh: number[] = [];
  /** Beyond the end of the old marks it counts the code points read from the text. */
  private pos = 0;
  private lengthAtMatch = 0;

  clear(): void {
    this.old.length = 0;
    this.pos = 0;
  }

  get isEmpty(): boolean {
    return this.old.length === 0;
  }

  get hasNext(): boolean {
    return this.pos < this.old.length;
  }

  next(): number {
    return this.old[this.pos++];
  }

  incBeyond(): void {
    ++this.pos;
  }

  /** Returns how many code points are to be taken back in the text. */
  backward(n: number): number {
    const beyond = this.pos - this.old.length;
    this.pos -= n;
    return beyond <= 0 ? 0 : Math.min(beyond, n);
  }

  setFirst(c: number): void {
    this.lengthAtMatch = 0;
    this.fresh.length = 1;
    this.fresh[0] = c;
  }

  skip(c: number): void {
    this.fresh.push(c);
  }

  recordMatch(): void {
    this.lengthAtMatch = this.fresh.length;
  }

  replaceMatch(): void {
    this.old.splice(0, this.pos, ...this.fresh.slice(0, this.lengthAtMatch));
    this.pos = 0;
  }
}

/**
 * Collation elements of a string in UTF-8 or UTF-16. The text is read in pieces into a buffer of
 * UTF-16 units, brought into FCD form (enough of a normal form for collation) if that is wanted.
 */
export class CollationIterator {
  data: CollationData;
  /** The elements so far: upper and lower halves. */
  hi = new Int32Array(64);
  lo = new Int32Array(64);
  length = 0;
  private next = 0;

  private text = new Uint16Array(256);
  private pos = 0;
  private limit = 0;
  /** Where the text began; there may be text before it for the look-behind. */
  private start = 0;

  private bytes: Uint8Array | null = null;
  private string = '';
  /** Borders of the source, and the parts of it that are in the buffer. */
  private sourceFrom = 0;
  private sourceStart = 0;
  private sourcePos = 0;
  private sourceTo = 0;

  private numeric = false;
  private checkFCD = false;
  private skipped = new Skipped();
  private buffer: ReorderingBuffer | null = null;
  private segment: number[] = [];

  constructor(data: CollationData) {
    this.data = data;
  }

  /** The text begins at pos; the part from "from" on is only looked at for contexts. */
  setUTF8(bytes: Uint8Array, from: number, pos: number, to: number, numeric: boolean, checkFCD: boolean): void {
    this.bytes = bytes;
    this.setSource(from, pos, to, numeric, checkFCD);
  }

  setUTF16(string: string, pos: number, numeric: boolean, checkFCD: boolean): void {
    this.bytes = null;
    this.string = string;
    this.setSource(0, pos, string.length, numeric, checkFCD);
  }

  private setSource(from: number, pos: number, to: number, numeric: boolean, checkFCD: boolean): void {
    this.sourceFrom = from;
    this.sourceStart = this.sourcePos = pos;
    this.sourceTo = to;
    this.numeric = numeric;
    this.checkFCD = checkFCD;
    this.pos = this.limit = this.start = 0;
    this.length = this.next = 0;
    this.skipped.clear();
  }

  /** Goes back to the beginning, for reading code points. */
  rewind(): void {
    this.pos = this.start;
  }

  /** Forgets the elements if all of them have been read. */
  clearIfNoneRemaining(): void {
    if (this.next === this.length) this.next = this.length = 0;
  }

  // ---- text ----

  private reserve(count: number): void {
    if (this.limit + count > this.text.length) {
      const text = new Uint16Array(Math.max(this.text.length * 2, this.limit + count));
      text.set(this.text.subarray(0, this.limit));
      this.text = text;
    }
  }

  /** Reads more of the source; false at its end. */
  private fill(): boolean {
    if (this.sourcePos === this.sourceTo) return false;
    // small pieces first, most comparisons end early
    const count = Math.min(this.sourceTo - this.sourcePos, Math.max(32, this.limit));
    this.reserve(count + 2);
    if (this.checkFCD) {
      this.fillFCD(this.limit + count);
    } else if (this.bytes !== null) {
      this.fillUTF8(this.sourcePos + count);
    } else {
      const { string, text } = this;
      let { sourcePos, limit } = this;
      for (const end = sourcePos + count; sourcePos < end; ) text[limit++] = string.charCodeAt(sourcePos++);
      this.sourcePos = sourcePos;
      this.limit = limit;
    }
    return true;
  }

  private fillUTF8(end: number): void {
    const { bytes, text } = this;
    let { limit } = this;
    while (this.sourcePos < end) {
      let c = bytes[this.sourcePos];
      if (c <= 0x7f) {
        ++this.sourcePos;
        text[limit++] = c;
        continue;
      }
      c = this.readUTF8();
      if (c <= 0xffff) {
        text[limit++] = c;
      } else {
        text[limit++] = (c >> 10) + 0xd7c0;
        text[limit++] = (c & 0x3ff) | 0xdc00;
      }
    }
    this.limit = limit;
  }

  /** The next code point of the source, U+FFFD for each maximal part of an ill-formed sequence. */
  private readUTF8(): number {
    const { bytes, sourceTo } = this;
    let i = this.sourcePos;
    const lead = bytes[i++];
    let c = 0xfffd;
    if (lead <= 0x7f) {
      c = lead;
    } else if (i !== sourceTo && lead >= 0xc2 && lead <= 0xf4) {
      const t = bytes[i];
      if (lead < 0xe0) {
        if ((t & 0xc0) === 0x80) {
          ++i;
          c = ((lead & 0x1f) << 6) | (t & 0x3f);
        }
      } else if (lead < 0xf0) {
        if ((t & 0xc0) === 0x80 && (lead !== 0xe0 || t >= 0xa0) && (lead !== 0xed || t < 0xa0)) {
          if (++i !== sourceTo && (bytes[i] & 0xc0) === 0x80) {
            c = ((lead & 0xf) << 12) | ((t & 0x3f) << 6) | (bytes[i++] & 0x3f);
          }
        }
      } else if ((t & 0xc0) === 0x80 && (lead !== 0xf0 || t >= 0x90) && (lead !== 0xf4 || t < 0x90)) {
        if (++i !== sourceTo && (bytes[i] & 0xc0) === 0x80) {
          const t2 = bytes[i];
          if (++i !== sourceTo && (bytes[i] & 0xc0) === 0x80) {
            c = ((lead & 7) << 18) | ((t & 0x3f) << 12) | ((t2 & 0x3f) << 6) | (bytes[i++] & 0x3f);
          }
        }
      }
    }
    this.sourcePos = i;
    return c;
  }

  private readSource(): number {
    if (this.bytes !== null) return this.readUTF8();
    const c = this.string.charCodeAt(this.sourcePos++);
    if ((c & 0xfc00) === 0xd800 && this.sourcePos < this.sourceTo) {
      const trail = this.string.charCodeAt(this.sourcePos);
      if ((trail & 0xfc00) === 0xdc00) {
        ++this.sourcePos;
        return (c << 10) + trail - 0x35fdc00;
      }
    }
    return c;
  }

  private push(c: number): void {
    if (c <= 0xffff) {
      this.text[this.limit++] = c;
    } else {
      this.text[this.limit++] = (c >> 10) + 0xd7c0;
      this.text[this.limit++] = (c & 0x3ff) | 0xdc00;
    }
  }

  private fillFCD(end: number): void {
    const { sourceTo } = this;
    while (this.sourcePos !== sourceTo && this.limit < end) {
      this.reserve(2);
      const at = this.sourcePos;
      const c = this.readSource();
      const fcd16 = c < 0xc0 ? 0 : getFCD16(c);
      if ((fcd16 & 0xff) === 0) {
        this.push(c);
      } else if (isTibetanCompositeVowel(fcd16) || (this.sourcePos !== sourceTo && this.nextHasLccc())) {
        this.sourcePos = at;
        this.fillSegment();
      } else {
        this.push(c);
      }
    }
  }

  private nextHasLccc(): boolean {
    const at = this.sourcePos;
    const fcd16 = getFCD16(this.readSource());
    this.sourcePos = at;
    return fcd16 > 0xff;
  }

  /** Reads up to the next FCD boundary and normalizes the segment if necessary. */
  private fillSegment(): void {
    const { segment, sourceTo } = this;
    segment.length = 0;
    let normalize = false;
    let prevCC = 0;
    while (this.sourcePos !== sourceTo) {
      const at = this.sourcePos;
      const c = this.readSource();
      const fcd16 = getFCD16(c);
      const leadCC = fcd16 >> 8;
      if (leadCC === 0 && segment.length !== 0) {
        this.sourcePos = at;
        break;
      }
      segment.push(c);
      if (leadCC !== 0 && (prevCC > leadCC || isTibetanCompositeVowel(fcd16))) normalize = true;
      prevCC = fcd16 & 0xff;
      if (prevCC === 0 && !normalize) break;
    }
    if (normalize) {
      this.buffer ??= new ReorderingBuffer();
      const { buffer } = this;
      buffer.clear();
      for (const c of segment) buffer.decompose(c);
      this.reserve(buffer.length);
      this.text.set(buffer.units.subarray(0, buffer.length), this.limit);
      this.limit += buffer.length;
    } else {
      this.reserve(segment.length * 2);
      for (const c of segment) this.push(c);
    }
  }

  /** Puts some of the text before the start into the buffer; false if there is none. */
  private prepend(): boolean {
    if (this.sourceStart === this.sourceFrom) return false;
    const { limit, sourcePos, sourceTo } = this;
    let from = Math.max(this.sourceFrom, this.sourceStart - 32);
    for (;;) {
      from = this.characterStart(from);
      if (!this.checkFCD || from === this.sourceFrom) break;
      this.sourcePos = from;
      if (getFCD16(this.readSource()) <= 0xff) break;
      --from;
    }
    // append it, then turn the buffer around
    this.sourcePos = from;
    this.sourceTo = this.sourceStart;
    while (this.fill());
    this.sourcePos = sourcePos;
    this.sourceTo = sourceTo;
    this.sourceStart = from;
    const added = this.text.slice(limit, this.limit);
    this.text.copyWithin(added.length, 0, limit);
    this.text.set(added);
    this.pos += added.length;
    this.start += added.length;
    return true;
  }

  private characterStart(at: number): number {
    if (this.bytes !== null) {
      while (at > this.sourceFrom && (this.bytes[at] & 0xc0) === 0x80) --at;
    } else if (
      at > 0 && (this.string.charCodeAt(at) & 0xfc00) === 0xdc00 && (this.string.charCodeAt(at - 1) & 0xfc00) === 0xd800
    ) {
      --at;
    }
    return at;
  }

  /** The next code point or -1. */
  nextCodePoint(): number {
    if (this.pos === this.limit && !this.fill()) return -1;
    const c = this.text[this.pos++];
    return (c & 0xfc00) === 0xd800 ? this.supplementary(c) : c;
  }

  private supplementary(lead: number): number {
    if (this.pos !== this.limit || this.fill()) {
      const trail = this.text[this.pos];
      if ((trail & 0xfc00) === 0xdc00) {
        ++this.pos;
        return (lead << 10) + trail - 0x35fdc00;
      }
    }
    return lead;
  }

  protected previousCodePoint(): number {
    if (this.pos === 0 && !this.prepend()) return -1;
    const c = this.text[--this.pos];
    if ((c & 0xfc00) === 0xdc00 && (this.pos !== 0 || this.prepend())) {
      const lead = this.text[this.pos - 1];
      if ((lead & 0xfc00) === 0xd800) {
        --this.pos;
        return (lead << 10) + c - 0x35fdc00;
      }
    }
    return c;
  }

  protected forward(n: number): void {
    while (n > 0 && this.nextCodePoint() >= 0) --n;
  }

  protected backward(n: number): void {
    while (n > 0 && this.previousCodePoint() >= 0) --n;
  }

  // ---- collation elements ----

  /** The upper half of the next element; the lower one is lo[length - 1] if this was the last one. */
  nextCE(): number {
    if (this.next < this.length) return this.hi[this.next++];
    let c: number;
    if (this.pos === this.limit && !this.fill()) {
      this.append(NO_CE_PRIMARY, NO_CE_LOWER);
      ++this.next;
      return NO_CE_PRIMARY;
    }
    c = this.text[this.pos++];
    let { data } = this;
    let ce32 = data.trie.unit(c);
    let t = ce32 & 0xff;
    if (t === FALLBACK_CE32) {
      data = data.base;
      ce32 = data.trie.unit(c);
      t = ce32 & 0xff;
    }
    if (t < SPECIAL_LOW_BYTE) {
      const hi = ce32 & 0xffff0000;
      this.append(hi, ((ce32 & 0xff00) << 16) | (t << 8));
      ++this.next;
      return hi;
    }
    if (t === LONG_PRIMARY_LOW_BYTE) {
      const hi = ce32 & 0xffffff00;
      this.append(hi, COMMON_SEC_AND_TER_CE);
      ++this.next;
      return hi;
    }
    this.appendCEs(data, c, ce32);
    return this.hi[this.next++];
  }

  /** The element that nextCE() has just returned. */
  get current(): number {
    return this.next - 1;
  }

  protected append(hi: number, lo: number): void {
    const i = this.length++;
    if (i >= this.hi.length) this.growCEs();
    this.hi[i] = hi;
    this.lo[i] = lo;
  }

  private growCEs(): void {
    const { hi, lo } = this;
    this.hi = new Int32Array(hi.length * 2);
    this.lo = new Int32Array(hi.length * 2);
    this.hi.set(hi);
    this.lo.set(lo);
  }

  /** Appends the element for a simple, long-primary or long-secondary CE32. */
  private appendCE32(ce32: number): void {
    const t = ce32 & 0xff;
    if (t < SPECIAL_LOW_BYTE) this.append(ce32 & 0xffff0000, ((ce32 & 0xff00) << 16) | (t << 8));
    else if (t === LONG_PRIMARY_LOW_BYTE) this.append(ce32 & 0xffffff00, COMMON_SEC_AND_TER_CE);
    else this.append(0, ce32 & 0xffffff00);
  }

  // The builder has its own versions of these two.

  protected getDataCE32(c: number): number {
    return this.data.trie.get(c);
  }

  protected getCE32FromBuilderData(_ce32: number): number {
    throw new IcuError(U_INTERNAL_PROGRAM_ERROR);
  }

  protected appendCEs(d: CollationData, c: number, ce32: number): void {
    while ((ce32 & 0xff) >= SPECIAL_LOW_BYTE) {
      const index = ce32 >>> 13;
      switch (ce32 & 0xf) {
        case LONG_PRIMARY_TAG:
        case LONG_SECONDARY_TAG:
          this.appendCE32(ce32);
          return;
        case LATIN_EXPANSION_TAG:
          this.append(ce32 & 0xff000000, 0x05000000 | ((ce32 & 0xff0000) >> 8));
          this.append(0, ((ce32 & 0xff00) << 16) | 0x0500);
          return;
        case EXPANSION32_TAG: {
          const end = index + ((ce32 >> 8) & 31);
          for (let i = index; i < end; ++i) this.appendCE32(d.ce32s[i]);
          return;
        }
        case EXPANSION_TAG: {
          const end = index + ((ce32 >> 8) & 31);
          for (let i = index; i < end; ++i) this.append(d.ces[2 * i + 1], d.ces[2 * i]);
          return;
        }
        case BUILDER_DATA_TAG:
          ce32 = this.getCE32FromBuilderData(ce32);
          if (ce32 === FALLBACK_CE32) {
            d = this.data.base;
            ce32 = c < 0 ? FFFD_CE32 : d.trie.get(c); // no code point for the Jamo of a Hangul syllable
          }
          break;
        case PREFIX_TAG:
          this.backward(1);
          ce32 = this.matchPrefix(d, index);
          this.forward(1);
          break;
        case CONTRACTION_TAG: {
          const { contexts } = d;
          const defaultCE32 = (contexts[index] << 16) | contexts[index + 1];
          const next = this.nextSkipped();
          if (next < 0) {
            ce32 = defaultCE32;
          } else if ((ce32 & CONTRACT_NEXT_CCC) !== 0 && getFCD16(next) <= 0xff) {
            this.backwardSkipped(1);
            ce32 = defaultCE32;
          } else {
            ce32 = this.matchContraction(d, ce32, index + 2, defaultCE32, next);
            if (ce32 === NO_CE32) return; // it has appended the elements already
          }
          break;
        }
        case DIGIT_TAG:
          if (this.numeric) {
            this.appendNumeric(ce32);
            return;
          }
          ce32 = d.ce32s[index];
          break;
        case U0000_TAG:
          ce32 = d.ce32s[0];
          break;
        case HANGUL_TAG: {
          const { jamoCE32s } = d;
          c -= HANGUL_BASE;
          const t = c % 28;
          const v = ((c / 28) | 0) % 21;
          const l = (c / 588) | 0;
          if ((ce32 & HANGUL_NO_SPECIAL_JAMO) !== 0) {
            this.appendCE32(jamoCE32s[l]);
            this.appendCE32(jamoCE32s[19 + v]);
            if (t !== 0) this.appendCE32(jamoCE32s[39 + t]);
            return;
          }
          this.appendCEs(d, -1, jamoCE32s[l]);
          this.appendCEs(d, -1, jamoCE32s[19 + v]);
          if (t === 0) return;
          ce32 = jamoCE32s[39 + t];
          c = -1;
          break;
        }
        case LEAD_SURROGATE_TAG:
          c = this.supplementary(c);
          if (c > 0xffff) {
            ce32 = d.trie.get(c);
            if (ce32 === FALLBACK_CE32) {
              d = d.base;
              ce32 = d.trie.get(c);
            }
          } else {
            ce32 = UNASSIGNED_CE32;
          }
          break;
        case OFFSET_TAG:
          this.append(primaryFromOffsetData(c, d.ces[2 * index + 1], d.ces[2 * index]), COMMON_SEC_AND_TER_CE);
          return;
        case IMPLICIT_TAG:
          this.append(unassignedPrimary(c), COMMON_SEC_AND_TER_CE);
          return;
        default:
          throw new IcuError(U_INTERNAL_PROGRAM_ERROR);
      }
    }
    this.append(ce32 & 0xffff0000, ((ce32 & 0xff00) << 16) | ((ce32 & 0xff) << 8));
  }

  private matchPrefix(d: CollationData, index: number): number {
    const { contexts } = d;
    let ce32 = (contexts[index] << 16) | contexts[index + 1];
    const prefixes = new CharsTrie().open(contexts, index + 2);
    let lookBehind = 0;
    for (;;) {
      const c = this.previousCodePoint();
      if (c < 0) break;
      ++lookBehind;
      const match = prefixes.next(c);
      if (match >= 2) ce32 = prefixes.value();
      if ((match & 1) === 0) break;
    }
    this.forward(lookBehind);
    return ce32;
  }

  private nextSkipped(): number {
    const { skipped } = this;
    if (skipped.hasNext) return skipped.next();
    const c = this.nextCodePoint();
    if (!skipped.isEmpty && c >= 0) skipped.incBeyond();
    return c;
  }

  private backwardSkipped(n: number): void {
    if (!this.skipped.isEmpty) n = this.skipped.backward(n);
    this.backward(n);
  }

  /** c is the first code point after the original one. */
  private matchContraction(d: CollationData, contraction: number, root: number, ce32: number, c: number): number {
    // code points read beyond the original one, and since the last match
    let lookAhead = 1;
    let sinceMatch = 1;
    const { skipped } = this;
    const suffixes = new CharsTrie().open(d.contexts, root);
    if (!skipped.isEmpty) suffixes.save();
    let match = suffixes.next(c);
    for (;;) {
      let next: number;
      if (match >= 2) {
        ce32 = suffixes.value();
        if ((match & 1) === 0 || (c = this.nextSkipped()) < 0) return ce32;
        if (!skipped.isEmpty) suffixes.save();
        sinceMatch = 1;
      } else if (match === NO_MATCH || (next = this.nextSkipped()) < 0) {
        // Discontiguous contractions extend an existing match.
        if (
          (contraction & CONTRACT_TRAILING_CCC) !== 0 &&
          ((contraction & CONTRACT_SINGLE_CP_NO_MATCH) === 0 || sinceMatch < lookAhead)
        ) {
          // UCA S2.1.1 only processes non-starters immediately following a match
          if (sinceMatch > 1) {
            this.backwardSkipped(sinceMatch);
            c = this.nextSkipped();
            lookAhead -= sinceMatch - 1;
            sinceMatch = 1;
          }
          if (getFCD16(c) > 0xff) return this.matchDiscontiguous(d, suffixes, ce32, lookAhead, c);
        }
        break;
      } else {
        // continue after a partial match
        c = next;
        ++sinceMatch;
      }
      ++lookAhead;
      match = suffixes.next(c);
    }
    this.backwardSkipped(sinceMatch);
    return ce32;
  }

  private matchDiscontiguous(d: CollationData, suffixes: CharsTrie, ce32: number, lookAhead: number, c: number): number {
    // UCA S2.1.2: a non-starter that is not blocked may extend the match
    let fcd16 = getFCD16(c);
    const next = this.nextSkipped();
    if (next < 0) {
      this.backwardSkipped(1);
      return ce32;
    }
    ++lookAhead;
    let prevCC = fcd16 & 0xff;
    fcd16 = getFCD16(next);
    if (fcd16 <= 0xff) {
      this.backwardSkipped(2);
      return ce32;
    }

    // Return to the state before the mismatch of c and continue with the one after it.
    const { skipped } = this;
    if (skipped.isEmpty) {
      suffixes.reset();
      if (lookAhead > 2) {
        this.backward(lookAhead);
        for (let i = 2; i < lookAhead; ++i) suffixes.next(this.nextCodePoint());
        this.forward(2);
      }
      suffixes.save();
    } else {
      suffixes.restore();
    }
    skipped.setFirst(c);
    let sinceMatch = 2;
    c = next;
    for (;;) {
      let match: number;
      if (prevCC < fcd16 >> 8 && (match = suffixes.next(c)) >= 2) {
        ce32 = suffixes.value();
        sinceMatch = 0;
        skipped.recordMatch();
        if ((match & 1) === 0) break;
        suffixes.save();
      } else {
        skipped.skip(c);
        suffixes.restore();
        prevCC = fcd16 & 0xff;
      }
      if ((c = this.nextSkipped()) < 0) break;
      ++sinceMatch;
      fcd16 = getFCD16(c);
      if (fcd16 <= 0xff) break;
    }
    this.backwardSkipped(sinceMatch);
    const isTop = skipped.isEmpty;
    skipped.replaceMatch();
    if (!isTop || skipped.isEmpty) return ce32;

    // Append the contraction, then the marks that were skipped before the match.
    c = -1;
    for (;;) {
      this.appendCEs(d, c, ce32);
      if (!skipped.hasNext) break;
      c = skipped.next();
      d = this.data;
      ce32 = this.getDataCE32(c);
      if (ce32 === FALLBACK_CE32) {
        d = d.base;
        ce32 = d.trie.get(c);
      }
    }
    skipped.clear();
    return NO_CE32;
  }

  private appendNumeric(ce32: number): void {
    const { data } = this;
    const digits: number[] = [];
    for (;;) {
      digits.push((ce32 >> 8) & 0xf);
      const c = this.nextCodePoint();
      if (c < 0) break;
      ce32 = data.trie.get(c);
      if (ce32 === FALLBACK_CE32) ce32 = data.base.trie.get(c);
      if (!hasCE32Tag(ce32, DIGIT_TAG)) {
        this.backward(1);
        break;
      }
    }
    // at most 254 digits at a time, without leading zeros
    let pos = 0;
    do {
      while (pos < digits.length - 1 && digits[pos] === 0) ++pos;
      const length = Math.min(digits.length - pos, 254);
      this.appendNumericSegment(digits, pos, length);
      pos += length;
    } while (pos < digits.length);
  }

  private appendNumericSegment(digits: number[], pos: number, length: number): void {
    const { numericPrimary } = this.data;
    if (length <= 7) {
      let value = 0;
      for (let i = 0; i < length; ++i) value = value * 10 + digits[pos + i];
      // second bytes 2..75: two-byte primaries for 0..73
      if (value < 74) return this.append(numericPrimary | ((2 + value) << 16), COMMON_SEC_AND_TER_CE);
      // 76..115: three-byte primaries for up to 10233
      value -= 74;
      if (value < 40 * 254) {
        const primary = numericPrimary | ((76 + ((value / 254) | 0)) << 16) | ((2 + (value % 254)) << 8);
        return this.append(primary, COMMON_SEC_AND_TER_CE);
      }
      // 116..131: four-byte primaries for up to 1042489
      value -= 40 * 254;
      if (value < 16 * 254 * 254) {
        const high = (value / 254) | 0;
        const primary =
          numericPrimary | ((116 + ((high / 254) | 0)) << 16) | ((2 + (high % 254)) << 8) | (2 + (value % 254));
        return this.append(primary, COMMON_SEC_AND_TER_CE);
      }
    }
    // 132..255: the number of digit pairs (4..127), then the pairs without trailing 00
    let primary = numericPrimary | ((132 - 4 + ((length + 1) >> 1)) << 16);
    let end = pos + length;
    while (digits[end - 1] === 0 && digits[end - 2] === 0) end -= 2;
    let pair = digits[pos++];
    if (((end - pos) & 1) !== 0) pair = pair * 10 + digits[pos++];
    pair = 11 + 2 * pair;
    let shift = 8;
    while (pos < end) {
      if (shift === 0) {
        this.append(primary | pair, COMMON_SEC_AND_TER_CE);
        primary = numericPrimary;
        shift = 16;
      } else {
        primary |= pair << shift;
        shift -= 8;
      }
      pair = 11 + 2 * (digits[pos] * 10 + digits[pos + 1]);
      pos += 2;
    }
    this.append(primary | ((pair - 1) << shift), COMMON_SEC_AND_TER_CE);
  }
}

const isTibetanCompositeVowel = (fcd16: number): boolean => fcd16 === 0x8182 || fcd16 === 0x8184;

// Ported from ICU 76.1 utrie2.h and ucharstrie.cpp, Copyright (C) 2016 and later: Unicode, Inc.
// and others, Copyright (C) 2001-2016, International Business Machines Corporation. Unicode License v3.

/** Added to a lead surrogate to get the value of the code point, not of the code unit. */
export const LEAD_POINTS = 0x110000 - 0xd800;
export const BLOCKS = 0x110000 >> 5;

/**
 * A 32-bit value for each code point. index holds a data offset (divided by 4) for every block of 32
 * code points, and at the end the blocks of the lead surrogates: ICU has separate values for these
 * as code units (used in UTF-16 text) and as code points.
 */
export class Trie {
  index: Uint16Array;
  data: Int32Array;

  constructor(index: Uint16Array, data: Int32Array) {
    this.index = index;
    this.data = data;
  }

  /** The value of a UTF-16 code unit or a supplementary code point. */
  unit(c: number): number {
    return this.data[(this.index[c >> 5] << 2) + (c & 31)];
  }

  /** The value of a code point. */
  get(c: number): number {
    if ((c & 0x1ffc00) === 0xd800) c += LEAD_POINTS;
    return this.data[(this.index[c >> 5] << 2) + (c & 31)];
  }
}

export function newTrieIndex(): Uint16Array {
  return new Uint16Array(BLOCKS + 32);
}

/** Reads a serialized UTrie2 with 32-bit values and flattens its index. */
export function readTrie(bytes: Uint8Array): Trie {
  const header = new Uint16Array(bytes.buffer, bytes.byteOffset, 8);
  const indexLength = header[3];
  const dataLength = header[4] << 2;
  const nullOffset = header[6];
  const highStart = header[7] << 11;
  const index2 = new Uint16Array(bytes.buffer, bytes.byteOffset + 16, indexLength);
  let data = new Int32Array(bytes.buffer, bytes.byteOffset + 16 + indexLength * 2, dataLength);
  const index = newTrieIndex();

  const high = data[dataLength - 4];
  let highBlock = nullOffset >> 2;
  if (data[nullOffset] !== high) {
    const longer = new Int32Array(dataLength + 32);
    longer.set(data);
    longer.fill(high, dataLength);
    data = longer;
    highBlock = dataLength >> 2;
  }
  index.fill(highBlock);
  index.set(index2.subarray(0, 0x800));
  for (let c = 0x10000; c < highStart; c += 0x800) {
    const from = index2[0x840 - 0x20 + (c >> 11)];
    for (let i = 0; i < 64; ++i) index[(c >> 5) + i] = index2[from + i];
  }
  index.set(index2.subarray(0x800, 0x820), BLOCKS);
  return new Trie(index, data);
}

/** A set of code points: bits in blocks of 256, block 0 is empty. */
export class CodePointSet {
  private index = new Uint16Array(0x1100);
  private bits = new Uint32Array(8 * 16);
  private blocks = 1;

  has(c: number): boolean {
    return ((this.bits[(this.index[c >> 8] << 3) + ((c >> 5) & 7)] >>> (c & 31)) & 1) !== 0;
  }

  add(start: number, end = start): void {
    for (let c = start; c <= end; ++c) {
      let block = this.index[c >> 8];
      if (block === 0) {
        block = this.index[c >> 8] = this.blocks++;
        if (block * 8 >= this.bits.length) {
          const bits = new Uint32Array(this.bits.length * 2);
          bits.set(this.bits);
          this.bits = bits;
        }
      }
      if ((c & 31) === 0 && c + 31 <= end) {
        this.bits[(block << 3) + ((c >> 5) & 7)] = -1;
        c += 31;
      } else {
        this.bits[(block << 3) + ((c >> 5) & 7)] |= 1 << (c & 31);
      }
    }
  }

  hasBlock(start: number): boolean {
    for (let i = start >> 8; i < (start >> 8) + 4; ++i) {
      if (this.index[i] !== 0) return true;
    }
    return false;
  }

  clone(): CodePointSet {
    const copy = new CodePointSet();
    copy.index = this.index.slice();
    copy.bits = this.bits.slice();
    copy.blocks = this.blocks;
    return copy;
  }
}

export const NO_MATCH = 0;
export const NO_VALUE = 1;
export const FINAL_VALUE = 2;
export const INTERMEDIATE_VALUE = 3;

// UCharsTrie node lead units
export const MIN_LINEAR_MATCH = 0x30;
export const MIN_VALUE_LEAD = 0x40;
export const VALUE_IS_FINAL = 0x8000;
export const MIN_TWO_UNIT_VALUE = 0x4000;
export const THREE_UNIT_VALUE = 0x7fff;
export const MIN_TWO_UNIT_NODE_VALUE = 0x4040;
export const THREE_UNIT_NODE_VALUE = 0x7fc0;
export const MIN_TWO_UNIT_DELTA = 0xfc00;
export const THREE_UNIT_DELTA = 0xffff;

const result = (node: number): number =>
  node >= MIN_VALUE_LEAD ? INTERMEDIATE_VALUE - (node >> 15) : NO_VALUE;

/** Matches strings one code point at a time in a serialized UCharsTrie. */
export class CharsTrie {
  private units: Uint16Array;
  private root = 0;
  private pos = 0;
  private rest = -1;
  private savedPos = 0;
  private savedRest = -1;

  open(units: Uint16Array, root: number): this {
    this.units = units;
    this.root = this.pos = root;
    this.rest = -1;
    return this;
  }

  reset(): void {
    this.pos = this.root;
    this.rest = -1;
  }

  save(): void {
    this.savedPos = this.pos;
    this.savedRest = this.rest;
  }

  restore(): void {
    this.pos = this.savedPos;
    this.rest = this.savedRest;
  }

  next(c: number): number {
    if (c <= 0xffff) return this.nextUnit(c);
    return (this.nextUnit((c >> 10) + 0xd7c0) & 1) !== 0 ? this.nextUnit((c & 0x3ff) | 0xdc00) : NO_MATCH;
  }

  /** The value after a match that has one. */
  value(): number {
    const { units } = this;
    let pos = this.pos;
    const lead = units[pos++];
    if ((lead & VALUE_IS_FINAL) !== 0) return this.readValue(pos, lead & 0x7fff);
    if (lead < MIN_TWO_UNIT_NODE_VALUE) return (lead >> 6) - 1;
    if (lead < THREE_UNIT_NODE_VALUE) return (((lead & 0x7fc0) - MIN_TWO_UNIT_NODE_VALUE) << 10) | units[pos];
    return (units[pos] << 16) | units[pos + 1];
  }

  private readValue(pos: number, lead: number): number {
    const { units } = this;
    if (lead < MIN_TWO_UNIT_VALUE) return lead;
    if (lead < THREE_UNIT_VALUE) return ((lead - MIN_TWO_UNIT_VALUE) << 16) | units[pos];
    return (units[pos] << 16) | units[pos + 1];
  }

  private stop(): number {
    this.pos = -1;
    return NO_MATCH;
  }

  private nextUnit(unit: number): number {
    const { units } = this;
    let { pos } = this;
    if (pos < 0) return NO_MATCH;
    if (this.rest >= 0) {
      // remaining part of a linear-match node
      if (unit !== units[pos++]) return this.stop();
      this.pos = pos;
      return --this.rest < 0 ? result(units[pos]) : NO_VALUE;
    }
    let node = units[pos++];
    if (node >= MIN_VALUE_LEAD) {
      if ((node & VALUE_IS_FINAL) !== 0) return this.stop();
      if (node >= MIN_TWO_UNIT_NODE_VALUE) pos += node < THREE_UNIT_NODE_VALUE ? 1 : 2;
      node &= MIN_VALUE_LEAD - 1;
    }
    if (node < MIN_LINEAR_MATCH) return this.branch(pos, node, unit);
    if (unit !== units[pos++]) return this.stop();
    this.pos = pos;
    this.rest = node - MIN_LINEAR_MATCH - 1;
    return this.rest < 0 ? result(units[pos]) : NO_VALUE;
  }

  private branch(pos: number, length: number, unit: number): number {
    const { units } = this;
    if (length === 0) length = units[pos++];
    ++length;
    while (length > 5) {
      const less = unit < units[pos++];
      let delta = units[pos++];
      if (delta >= MIN_TWO_UNIT_DELTA) {
        if (delta === THREE_UNIT_DELTA) {
          delta = (units[pos] << 16) | units[pos + 1];
          pos += 2;
        } else {
          delta = ((delta - MIN_TWO_UNIT_DELTA) << 16) | units[pos++];
        }
      }
      if (less) {
        length >>= 1;
        pos += delta;
      } else {
        length -= length >> 1;
      }
    }
    do {
      if (unit === units[pos++]) {
        const node = units[pos];
        if ((node & VALUE_IS_FINAL) !== 0) {
          this.pos = pos;
          return FINAL_VALUE;
        }
        // a value that is not final is the distance to the next node
        const delta = this.readValue(++pos, node);
        if (node >= MIN_TWO_UNIT_VALUE) pos += node < THREE_UNIT_VALUE ? 1 : 2;
        this.pos = pos += delta;
        return result(units[pos]);
      }
      const lead = units[pos++] & 0x7fff;
      if (lead >= MIN_TWO_UNIT_VALUE) pos += lead < THREE_UNIT_VALUE ? 1 : 2;
    } while (--length > 1);
    if (unit !== units[pos++]) return this.stop();
    this.pos = pos;
    return result(units[pos]);
  }
}

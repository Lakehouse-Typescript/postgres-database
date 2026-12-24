// Ported from ICU 76.1 utrie2_builder.cpp, ucharstriebuilder.cpp and ucharstrieiterator.cpp,
// Copyright (C) 2016 and later: Unicode, Inc. and others, Copyright (C) 2001-2014, International
// Business Machines Corporation. Unicode License v3.
import { IcuError, U_BUFFER_OVERFLOW_ERROR } from './error.ts';
import {
  BLOCKS,
  LEAD_POINTS,
  MIN_LINEAR_MATCH,
  MIN_TWO_UNIT_DELTA,
  MIN_TWO_UNIT_NODE_VALUE,
  MIN_TWO_UNIT_VALUE,
  MIN_VALUE_LEAD,
  newTrieIndex,
  THREE_UNIT_DELTA,
  THREE_UNIT_NODE_VALUE,
  THREE_UNIT_VALUE,
  Trie,
  VALUE_IS_FINAL,
} from './trie.ts';

const MAX_BLOCKS = 0x2000;

/** A trie that can be changed. Blocks with one value for all their code points are shared. */
export class MutableTrie extends Trie {
  private count = 1;
  private own = new Uint8Array(BLOCKS + 32);

  constructor(initial: number) {
    super(newTrieIndex(), new Int32Array(64 * 32).fill(initial, 0, 32));
  }

  private addBlock(): number {
    const block = this.count++;
    if (block === MAX_BLOCKS) throw new IcuError(U_BUFFER_OVERFLOW_ERROR);
    if (this.data.length === block << 5) {
      const data = new Int32Array(this.data.length * 2);
      data.set(this.data);
      this.data = data;
    }
    return block << 5;
  }

  set(c: number, value: number): void {
    if ((c & 0x1ffc00) === 0xd800) c += LEAD_POINTS;
    const i = c >> 5;
    if (this.own[i] === 0) {
      const from = this.index[i] << 2;
      const to = this.addBlock();
      this.data.copyWithin(to, from, from + 32);
      this.index[i] = to >> 2;
      this.own[i] = 1;
    }
    this.data[(this.index[i] << 2) + (c & 31)] = value;
  }

  /** For code points other than surrogates. */
  setRange(start: number, end: number, value: number): void {
    let uniform = -1;
    for (let c = start; c <= end; ++c) {
      if ((c & 31) === 0 && c + 31 <= end) {
        if (uniform < 0) {
          uniform = this.addBlock();
          this.data.fill(value, uniform, uniform + 32);
        }
        this.index[c >> 5] = uniform >> 2;
        this.own[c >> 5] = 0;
        c += 31;
      } else {
        this.set(c, value);
      }
    }
  }

  /** Sets the value of all lead surrogates as code units. */
  setLeadUnits(value: number): void {
    const block = this.addBlock();
    this.data.fill(value, block, block + 32);
    this.index.fill(block >> 2, 0xd800 >> 5, 0xdc00 >> 5);
  }

  /** Calls back for all code points in blocks that have been changed. */
  forEach(callback: (c: number, value: number) => void): void {
    for (let i = 0; i < BLOCKS + 32; ++i) {
      const from = this.index[i] << 2;
      if (from === 0) continue;
      const start = (i << 5) - (i < BLOCKS ? 0 : LEAD_POINTS);
      for (let j = 0; j < 32; ++j) callback(start + j, this.data[from + j]);
    }
  }
}

/** Units of a value or, with a node type below it, of an intermediate value. */
function valueUnits(value: number, final: boolean): number[] {
  const bit = final ? VALUE_IS_FINAL : 0;
  if (value >= 0 && value < MIN_TWO_UNIT_VALUE) return [bit | value];
  if (value < 0 || value >= (THREE_UNIT_VALUE - MIN_TWO_UNIT_VALUE) << 16) {
    return [bit | THREE_UNIT_VALUE, value >>> 16, value & 0xffff];
  }
  return [bit | (MIN_TWO_UNIT_VALUE + (value >> 16)), value & 0xffff];
}

function nodeValueUnits(value: number, node: number): number[] {
  if (value >= 0 && value <= 0xff) return [((value + 1) << 6) | node];
  if (value < 0 || value >= (THREE_UNIT_NODE_VALUE - MIN_TWO_UNIT_NODE_VALUE) << 10) {
    return [THREE_UNIT_NODE_VALUE | node, value >>> 16, value & 0xffff];
  }
  return [(MIN_TWO_UNIT_NODE_VALUE + ((value >> 10) & 0x7fc0)) | node, value & 0xffff];
}

function deltaUnits(delta: number): number[] {
  if (delta < MIN_TWO_UNIT_DELTA) return [delta];
  const high = delta >>> 16;
  return high < THREE_UNIT_DELTA - MIN_TWO_UNIT_DELTA
    ? [MIN_TWO_UNIT_DELTA + high, delta & 0xffff]
    : [THREE_UNIT_DELTA, high, delta & 0xffff];
}

/** Serializes a UCharsTrie; the strings must be different and in ascending order. */
export function buildCharsTrie(entries: [key: string, value: number][]): number[] {
  // The node for the strings from start to limit, which have the same first units up to pos.
  const node = (start: number, limit: number, pos: number): number[] => {
    const [key, value] = entries[start];
    const hasValue = key.length === pos;
    if (hasValue && start + 1 === limit) return valueUnits(value, true);
    if (hasValue) ++start;
    const [first] = entries[start];
    const [last] = entries[limit - 1];
    let common = 0;
    while (common < 16 && pos + common < first.length && first[pos + common] === last[pos + common]) ++common;
    let type: number;
    let rest: number[];
    if (common > 0) {
      type = MIN_LINEAR_MATCH + common - 1;
      rest = [];
      for (let i = 0; i < common; ++i) rest.push(first.charCodeAt(pos + i));
      append(rest, node(start, limit, pos + common));
    } else {
      // where each unit starts
      const starts: number[] = [];
      for (let i = start; i < limit; ++i) {
        if (i === start || entries[i][0][pos] !== entries[i - 1][0][pos]) starts.push(i);
      }
      starts.push(limit);
      const { length } = starts;
      type = length - 2 < MIN_LINEAR_MATCH && length > 2 ? length - 2 : 0;
      rest = type === 0 ? [length - 2] : [];
      append(rest, branch(starts, 0, length - 1, pos));
    }
    return append(hasValue ? nodeValueUnits(value, type) : [type], rest);
  };

  const branch = (starts: number[], from: number, to: number, pos: number): number[] => {
    if (to - from > 5) {
      const half = from + ((to - from) >> 1);
      const less = branch(starts, from, half, pos);
      const other = branch(starts, half, to, pos);
      const units = [entries[starts[half]][0].charCodeAt(pos)];
      append(units, deltaUnits(other.length));
      return append(append(units, other), less);
    }
    // a list of units with final values or distances to nodes, which follow in reverse order
    const parts: number[][] = [];
    let after = node(starts[to - 1], starts[to], pos + 1);
    parts.push([entries[starts[to - 1]][0].charCodeAt(pos)]);
    let distance = 1;
    const nodes = [after];
    for (let i = to - 2; i >= from; --i) {
      const [key, value] = entries[starts[i]];
      let entry: number[];
      if (starts[i] + 1 === starts[i + 1] && key.length === pos + 1) {
        entry = valueUnits(value, true);
      } else {
        // the last unit of the list is directly before its node
        entry = valueUnits(distance + nodes.reduce((sum, x) => sum + x.length, 0), false);
        after = node(starts[i], starts[i + 1], pos + 1);
        nodes.push(after);
      }
      entry = [key.charCodeAt(pos), ...entry];
      parts.push(entry);
      distance += entry.length;
    }
    const units: number[] = [];
    for (const part of parts.reverse()) append(units, part);
    for (const x of nodes) append(units, x);
    return units;
  };
  return node(0, entries.length, 0);
}

function append(units: number[], more: number[]): number[] {
  for (const unit of more) units.push(unit);
  return units;
}

/** All strings and values of a serialized UCharsTrie in ascending order. */
export function readCharsTrie(units: Uint16Array, root: number): [key: string, value: number][] {
  const entries: [string, number][] = [];
  const readValue = (pos: number, lead: number): [value: number, pos: number] => {
    if (lead < MIN_TWO_UNIT_VALUE) return [lead, pos];
    if (lead < THREE_UNIT_VALUE) return [((lead - MIN_TWO_UNIT_VALUE) << 16) | units[pos], pos + 1];
    return [(units[pos] << 16) | units[pos + 1], pos + 2];
  };
  const node = (pos: number, key: string): void => {
    let lead = units[pos++];
    if ((lead & VALUE_IS_FINAL) !== 0) {
      entries.push([key, readValue(pos, lead & 0x7fff)[0]]);
      return;
    }
    if (lead >= MIN_VALUE_LEAD) {
      if (lead < MIN_TWO_UNIT_NODE_VALUE) {
        entries.push([key, (lead >> 6) - 1]);
      } else if (lead < THREE_UNIT_NODE_VALUE) {
        entries.push([key, (((lead & 0x7fc0) - MIN_TWO_UNIT_NODE_VALUE) << 10) | units[pos++]]);
      } else {
        entries.push([key, (units[pos] << 16) | units[pos + 1]]);
        pos += 2;
      }
      lead &= MIN_VALUE_LEAD - 1;
    }
    if (lead < MIN_LINEAR_MATCH) {
      branch(pos, lead, key);
    } else {
      const length = lead - MIN_LINEAR_MATCH + 1;
      node(pos + length, key + String.fromCharCode(...units.subarray(pos, pos + length)));
    }
  };
  const branch = (pos: number, length: number, key: string): void => {
    if (length === 0) length = units[pos++];
    list(pos, length + 1, key);
  };
  const list = (pos: number, length: number, key: string): void => {
    while (length > 5) {
      ++pos; // the unit to compare
      let delta = units[pos++];
      if (delta === THREE_UNIT_DELTA) {
        delta = (units[pos] << 16) | units[pos + 1];
        pos += 2;
      } else if (delta >= MIN_TWO_UNIT_DELTA) {
        delta = ((delta - MIN_TWO_UNIT_DELTA) << 16) | units[pos++];
      }
      list(pos + delta, length >> 1, key);
      length -= length >> 1;
    }
    for (; length > 1; --length) {
      const next = key + String.fromCharCode(units[pos++]);
      const lead = units[pos++];
      const [value, after] = readValue(pos, lead & 0x7fff);
      pos = after;
      if ((lead & VALUE_IS_FINAL) !== 0) entries.push([next, value]);
      else node(pos + value, next);
    }
    node(pos + 1, key + String.fromCharCode(units[pos]));
  };
  node(root, '');
  return entries;
}

// Ported from ICU 76.1 collationdatareader.cpp and collationtailoring.cpp, Copyright (C) 2016 and
// later: Unicode, Inc. and others, Copyright (C) 2013-2015, International Business Machines
// Corporation. Unicode License v3.
import { CollationData, REORDER_FIRST } from './collation.ts';
import { index as file, part16 } from './data.ts';
import { updateFastLatin, VERSION as FAST_LATIN_VERSION } from './fastlatin.ts';
import { IcuError, U_COLLATOR_VERSION_MISMATCH, U_INVALID_FORMAT_ERROR } from './error.ts';
import { Settings } from './settings.ts';
import { CodePointSet, readTrie } from './trie.ts';

export type Version = [number, number, number, number];

/** The data and the default settings of a collation. */
export class Tailoring {
  data: CollationData;
  settings: Settings;
  /** The rules it was built from, without those of the root collation. */
  rules = '';
  version: Version = [0, 0, 0, 0];

  constructor(data: CollationData, settings: Settings) {
    this.data = data;
    this.settings = settings;
  }

  get ucaVersion(): number {
    return (this.version[1] << 4) | (this.version[2] >> 6);
  }
}

const invalid = (): never => {
  throw new IcuError(U_INVALID_FORMAT_ERROR);
};

// Parts of the data; indexes[] has the byte offset of each.
const IX_INDEXES_LENGTH = 0;
const IX_OPTIONS = 1;
const IX_JAMO_CE32S_START = 4;
const IX_REORDER_CODES = 5;
const IX_TRIE = 7;
const IX_CES = 9;
const IX_CE32S = 11;
const IX_ROOT_ELEMENTS = 12;
const IX_CONTEXTS = 13;
const IX_UNSAFE_BWD = 14;
const IX_FAST_LATIN_TABLE = 15;
const IX_SCRIPTS = 16;
const IX_COMPRESSIBLE_BYTES = 17;

/** Reads a compiled collation with its data header. Without a base it is the root collation. */
export function readTailoring(base: Tailoring | null, bytes: Uint8Array): Tailoring {
  // DataHeader: size, magic, UDataInfo with format "UCol" 5
  const format = String.fromCharCode(...bytes.subarray(12, 16));
  if (bytes[2] !== 0xda || bytes[3] !== 0x27 || format !== 'UCol' || bytes[16] !== 5) invalid();
  const version = Array.from(bytes.subarray(20, 24)) as Version;
  bytes = bytes.subarray(bytes[0] | (bytes[1] << 8));
  const { buffer, byteOffset } = bytes;
  const indexes = new Int32Array(buffer, byteOffset, 20);
  const bounds = (index: number): [offset: number, length: number] => {
    const { [IX_INDEXES_LENGTH]: length } = indexes;
    const offset = index < length ? indexes[index] : -1;
    return [byteOffset + offset, (index + 1 < length ? indexes[index + 1] : -1) - offset];
  };
  const int32 = (index: number): Int32Array | null => {
    const [offset, length] = bounds(index);
    return length < 4 ? null : new Int32Array(buffer, offset, length >> 2);
  };
  const uint16 = (index: number): Uint16Array | null => {
    const [offset, length] = bounds(index);
    return length < 2 ? null : new Uint16Array(buffer, offset, length >> 1);
  };

  const options = indexes[IX_OPTIONS];
  const baseData = base === null ? null : base.data;
  let data = baseData;
  const [trieOffset, trieLength] = bounds(IX_TRIE);
  if (trieLength >= 8) {
    data = new CollationData(baseData);
    data.numericPrimary = options & 0xff000000;
    data.trie = readTrie(new Uint8Array(buffer, trieOffset, trieLength));
    data.ces = int32(IX_CES);
    data.ce32s = int32(IX_CE32S);
    const jamoStart = IX_JAMO_CE32S_START < indexes[IX_INDEXES_LENGTH] ? indexes[IX_JAMO_CE32S_START] : -1;
    data.jamoCE32s = jamoStart >= 0 ? data.ce32s.subarray(jamoStart) : baseData.jamoCE32s;
    data.contexts = uint16(IX_CONTEXTS);
    const elements = int32(IX_ROOT_ELEMENTS);
    if (elements !== null) data.rootElements = new Uint32Array(elements.buffer, elements.byteOffset, elements.length);

    const unsafe = uint16(IX_UNSAFE_BWD);
    if (unsafe === null) data.unsafeBackward = baseData.unsafeBackward;
    else data.unsafeBackward = readUnsafeBackward(unsafe, baseData);

    data.setFastLatin(null);
    if (((options >> 16) & 0xff) === FAST_LATIN_VERSION) {
      data.setFastLatin(uint16(IX_FAST_LATIN_TABLE) ?? (baseData === null ? null : baseData.fastLatinHeader));
    }

    const scripts = uint16(IX_SCRIPTS);
    if (scripts !== null) {
      data.numScripts = scripts[0];
      data.scriptsIndex = scripts.subarray(1, 1 + scripts[0] + 16);
      data.scriptStarts = scripts.subarray(1 + scripts[0] + 16);
    } else {
      data.numScripts = baseData.numScripts;
      data.scriptsIndex = baseData.scriptsIndex;
      data.scriptStarts = baseData.scriptStarts;
    }
    const [offset, length] = bounds(IX_COMPRESSIBLE_BYTES);
    data.compressibleBytes = length >= 256 ? new Uint8Array(buffer, offset, 256) : baseData.compressibleBytes;
  }

  const settings = base === null ? new Settings() : base.settings.clone();
  settings.options = options & 0xffff;
  settings.variableTop = data.lastPrimaryForGroup(REORDER_FIRST + settings.maxVariable);
  // The reorder codes may be followed by the ranges and the table made from them.
  const codes = int32(IX_REORDER_CODES);
  if (codes !== null) settings.setReordering(baseData, codes.filter((code) => (code & 0xffff0000) === 0));
  updateFastLatin(data, settings);

  const tailoring = new Tailoring(data, settings);
  tailoring.version = version;
  if (base !== null && base.ucaVersion !== tailoring.ucaVersion) throw new IcuError(U_COLLATOR_VERSION_MISMATCH);
  return tailoring;
}

/** The characters that must not be the first one after a common beginning. */
function readUnsafeBackward(list: Uint16Array, base: CollationData | null): CodePointSet {
  let set: CodePointSet;
  if (base === null) {
    set = new CodePointSet();
    addSerializedSet(set, part16(file.unsafeBackward));
  } else {
    set = base.unsafeBackward.clone();
  }
  addSerializedSet(set, list);
  markLeadSurrogates(set);
  return set;
}

/** Adds the ranges of a serialized USet. */
function addSerializedSet(set: CodePointSet, list: Uint16Array): void {
  // starts and limits of ranges, first those in the BMP
  let bmpLength = list[0];
  let pos = 1;
  let length = bmpLength;
  if ((bmpLength & 0x8000) !== 0) {
    length = bmpLength & 0x7fff;
    bmpLength = list[pos++];
  }
  const points = [];
  for (let i = 0; i < bmpLength; ++i) points.push(list[pos + i]);
  for (let i = bmpLength; i < length; i += 2) points.push((list[pos + i] << 16) | list[pos + i + 1]);
  if ((points.length & 1) !== 0) points.push(0x110000);
  for (let i = 0; i < points.length; i += 2) set.add(points[i], points[i + 1] - 1);
}

/** A lead surrogate is unsafe if any of its characters is. */
export function markLeadSurrogates(set: CodePointSet): void {
  for (let lead = 0xd800; lead < 0xdc00; ++lead) {
    if (set.hasBlock(0x10000 + ((lead - 0xd800) << 10))) set.add(lead);
  }
}

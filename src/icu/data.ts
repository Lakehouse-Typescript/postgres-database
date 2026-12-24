// The data file made by tools/icu.mjs: a JSON index and a row of binary parts.

type Part = [offset: number, length: number];
type Strings = Record<string, string>;

export interface Tailorings {
  alias?: string;
  parent?: string;
  /** The default collation type. */
  default?: string;
  /** Rules and compiled data of each collation type; some have only rules. */
  types?: Record<string, [Part | null, Part?]>;
}

export interface Index {
  icu: string;
  root: Part;
  /** Characters that must not be the first ones after a common beginning of two texts. */
  unsafeBackward: Part;
  nfc: { indexes: number[]; trieIndex: Part; trieData: Part; highStart: number; extra: Part; smallFCD: Part };
  coll: Record<string, Tailorings>;
  /** For word boundaries: rows of states, and the classes of characters in blocks of 128. */
  words: Record<string, { width: number; rows: Part; stage1: Part; stage2: Part }>;
  keyType: {
    keyMap: Strings;
    typeMap: Record<string, Strings>;
    typeAlias: Record<string, Strings>;
    bcpTypeAlias: Record<string, Strings>;
  };
  tables: {
    languages3: Strings;
    countries3: Strings;
    currentLanguage: Strings;
    currentCountry: Strings;
    legacyTags: Strings;
    redundantTags: Strings;
    tagLanguages: Strings;
    tagRegions: Strings;
  };
  available: string[];
  /** Script code -> locale names, separated by spaces. */
  defaultScript: Strings;
  scriptNames: Record<string, number>;
  en: {
    Languages: Strings;
    Scripts: Strings;
    Variants: Strings;
    Keys: Strings;
    Types: Record<string, Strings>;
    Countries: Strings;
    Currencies: Strings;
  };
  languageAlias: Strings;
}

export let index: Index;
let parts: Uint8Array;

export function setData(data: Uint8Array): void {
  if (data.length < 8 || data[0] !== 0x49 || data[1] !== 0x43 || data[2] !== 0x55 || data[3] !== 0x31) {
    throw new Error('this is not the inflated ICU data file');
  }
  // the parts are read as 16 and 32 bit arrays
  if ((data.byteOffset & 15) !== 0) data = data.slice();
  const length = new DataView(data.buffer, data.byteOffset).getUint32(4, true);
  index = JSON.parse(new TextDecoder().decode(data.subarray(8, 8 + length)));
  parts = data.subarray((8 + length + 15) & ~15);
}

export function part([offset, length]: Part): Uint8Array {
  return parts.subarray(offset, offset + length);
}

export function part16(p: Part): Uint16Array {
  return new Uint16Array(parts.buffer, parts.byteOffset + p[0], p[1] >> 1);
}

const decoder = new TextDecoder();

export function text(p: Part): string {
  return decoder.decode(part(p));
}

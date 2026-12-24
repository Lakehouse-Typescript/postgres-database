// Builds share/postgresql/icu.bin, the data file of src/icu, from ICU 76.1.
//
//   node tools/icu.mjs <icudt76l.dat> <icu4c/source> [output]
//
// <icudt76l.dat>   from the release asset icu4c-76_1-data-bin-l.zip
// <icu4c/source>   the source folder with common/ and i18n/; the NFC data, the script names,
//                  the locale fallback tables and a set of characters for the root collation
//                  are compiled into the library and only exist there as C headers
//
// Content (everything little-endian):
//   "ICU1", u32 length of the JSON index, JSON index, padding to 16,
//   then the blobs, each padded to 16; blob offsets count from the first blob.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [datFile, sourceDir, outFile = fileURLToPath(new URL('../share/postgresql/icu.bin', import.meta.url))] = process.argv.slice(2);
if (!datFile || !sourceDir) {
  console.error('usage: node tools/icu.mjs <icudt76l.dat> <icu4c/source> [output]');
  process.exit(2);
}

// ---------------------------------------------------------------- .dat archive

const dat = new Uint8Array(readFileSync(datFile));
const datView = new DataView(dat.buffer, dat.byteOffset, dat.byteLength);

function readArchive() {
  const base = datView.getUint16(0, true);
  const count = datView.getUint32(base, true);
  const cstr = (p) => {
    let e = p;
    while (dat[e] !== 0) e++;
    return Buffer.from(dat.buffer, dat.byteOffset + p, e - p).toString('latin1');
  };
  const items = new Map();
  let previous = null;
  for (let i = 0; i < count; i++) {
    const name = cstr(base + datView.getUint32(base + 4 + i * 8, true));
    const start = base + datView.getUint32(base + 8 + i * 8, true);
    if (previous) previous.end = start;
    previous = { start, end: dat.length };
    items.set(name.slice(name.indexOf('/') + 1), previous);
  }
  return items;
}

const items = readArchive();

function item(name) {
  const it = items.get(name);
  if (!it) throw new Error('no ' + name + ' in ' + datFile);
  return dat.slice(it.start, it.end);
}

// ---------------------------------------------------------------- .res bundles (format version 2 and 3)

class Bundle {
  constructor(bytes, pool) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.bytes = bytes;
    this.version = [...bytes.slice(20, 24)]; // UDataInfo.dataVersion
    const root = this.view.getUint16(0, true);
    this.root = root;
    const ix = (i) => this.view.getInt32(root + 4 + i * 4, true);
    const n = ix(0) & 0xff;
    this.keysStart = root + 4 + n * 4;
    this.keyLimit = ix(1) > 1 + n ? ix(1) * 4 : 0;
    this.units = root + ix(1) * 4;
    const att = n > 5 ? ix(5) : 0;
    this.noFallback = (att & 1) !== 0;
    this.stringLimit = (ix(0) >>> 8) | ((att & 0xf000) << 12);
    this.stringLimit16 = att >>> 16;
    this.pool = (att & 4) !== 0 ? pool : null;
    if ((att & 4) !== 0 && !pool) throw new Error('pool bundle needed');
  }

  key(p) {
    let e = p;
    while (this.bytes[e] !== 0) e++;
    return Buffer.from(this.bytes.buffer, this.bytes.byteOffset + p, e - p).toString('latin1');
  }

  key16(o) {
    return o < this.keyLimit ? this.key(this.root + o) : this.pool.key(this.pool.keysStart + o - this.keyLimit);
  }

  key32(o) {
    return o >= 0 ? this.key(this.root + o) : this.pool.key(this.pool.keysStart + (o & 0x7fffffff));
  }

  string16(offset) {
    const u = (i) => this.view.getUint16(this.units + (offset + i) * 2, true);
    let first = u(0);
    let start = 1;
    let length = 0;
    if ((first & 0xfc00) !== 0xdc00) {
      start = 0;
      while (u(length) !== 0) length++;
    } else if (first < 0xdfef) length = first & 0x3ff;
    else if (first < 0xdfff) { length = ((first - 0xdfef) << 16) | u(1); start = 2; }
    else { length = (u(1) << 16) | u(2); start = 3; }
    let s = '';
    for (let i = 0; i < length; i++) s += String.fromCharCode(u(start + i));
    return s;
  }

  resource16(r) {
    return r < this.stringLimit16 ? this.pool.string16(r) : this.string16(r - this.stringLimit16);
  }

  // Tables become Maps in file order (sorted by key), binaries Uint8Arrays, integers numbers.
  value(res) {
    const type = res >>> 28;
    const offset = res & 0x0fffffff;
    const at = this.root + offset * 4;
    const v = this.view;
    switch (type) {
      case 0: {
        if (offset === 0) return '';
        let s = '';
        const n = v.getInt32(at, true);
        for (let i = 0; i < n; i++) s += String.fromCharCode(v.getUint16(at + 4 + i * 2, true));
        return s;
      }
      case 1: {
        if (offset === 0) return new Uint8Array(0);
        return this.bytes.slice(at + 4, at + 4 + v.getInt32(at, true));
      }
      case 2: {
        const m = new Map();
        if (offset === 0) return m;
        const n = v.getUint16(at, true);
        const values = at + 2 + n * 2 + ((n & 1) === 0 ? 2 : 0);
        for (let i = 0; i < n; i++) m.set(this.key16(v.getUint16(at + 2 + i * 2, true)), this.value(v.getUint32(values + i * 4, true)));
        return m;
      }
      case 3: {
        let s = '';
        const n = v.getInt32(at, true);
        for (let i = 0; i < n; i++) s += String.fromCharCode(v.getUint16(at + 4 + i * 2, true));
        return { alias: s };
      }
      case 4: {
        const m = new Map();
        if (offset === 0) return m;
        const n = v.getInt32(at, true);
        for (let i = 0; i < n; i++) m.set(this.key32(v.getInt32(at + 4 + i * 4, true)), this.value(v.getUint32(at + 4 + (n + i) * 4, true)));
        return m;
      }
      case 5: {
        const m = new Map();
        const p = this.units + offset * 2;
        const n = v.getUint16(p, true);
        for (let i = 0; i < n; i++) m.set(this.key16(v.getUint16(p + 2 + i * 2, true)), this.resource16(v.getUint16(p + 2 + (n + i) * 2, true)));
        return m;
      }
      case 6:
        return offset < this.stringLimit ? this.pool.string16(offset) : this.string16(offset - this.stringLimit);
      case 7:
        return (res << 4) >> 4;
      case 8: {
        if (offset === 0) return [];
        const n = v.getInt32(at, true);
        return Array.from({ length: n }, (_, i) => this.value(v.getUint32(at + 4 + i * 4, true)));
      }
      case 9: {
        const p = this.units + offset * 2;
        const n = v.getUint16(p, true);
        return Array.from({ length: n }, (_, i) => this.resource16(v.getUint16(p + 2 + i * 2, true)));
      }
      case 14: {
        if (offset === 0) return [];
        const n = v.getInt32(at, true);
        return Array.from({ length: n }, (_, i) => v.getInt32(at + 4 + i * 4, true));
      }
      default:
        throw new Error('resource type ' + type);
    }
  }

  read() {
    return this.value(this.view.getUint32(this.root, true));
  }
}

function bundle(tree, name) {
  const pool = items.has(tree + 'pool.res') ? new Bundle(item(tree + 'pool.res'), null) : null;
  return new Bundle(item(tree + name + '.res'), pool);
}

// ---------------------------------------------------------------- C headers

const header = (name, folder = 'common') => readFileSync(join(sourceDir, folder, name), 'utf8');
const addU16 = (values) => addBlob(new Uint8Array(Uint16Array.from(values).buffer));

function numbers(text, name) {
  const m = new RegExp('\\b' + name + '\\[[^\\]]*\\]\\s*=\\s*\\{([^}]*)\\}').exec(text);
  if (!m) throw new Error('no array ' + name);
  return m[1].replace(/\/\*[^]*?\*\/|\/\/.*$/gm, '').split(',').map((x) => x.trim()).filter(Boolean)
    .map((x) => (/^'(.)'$/.test(x) ? x.charCodeAt(1) : Number(x)));
}

function chars(text, name) {
  const m = new RegExp('\\b' + name + '\\[\\]\\s*=((?:\\s*"[^"]*")+);').exec(text);
  if (!m) throw new Error('no string ' + name);
  return [...m[1].matchAll(/"([^"]*)"/g)].map((x) => x[1]).join('').replaceAll('\\0', '\0');
}

// The words of a string table, null entries left out.
function words(text, name) {
  const m = new RegExp('\\b' + name + '\\[\\](?:\\[\\d\\])?\\s*=\\s*\\{([^;]*)\\};').exec(text);
  if (!m) throw new Error('no table ' + name);
  return [...m[1].replace(/\/\*[^]*?\*\/|\/\/.*$/gm, '').matchAll(/"([^"]*)"/g)].map((x) => x[1]);
}

// Later duplicates lose, as in a search from the front.
function pairs(from, to) {
  const out = {};
  if (from.length !== to.length) throw new Error('tables differ in length');
  from.forEach((k, i) => { if (!(k in out)) out[k] = to[i]; });
  for (const k of Object.keys(out)) if (out[k] === k) delete out[k];
  return out;
}

function localeTables() {
  const uloc = header('uloc.cpp');
  const tag = header('uloc_tag.cpp');
  const flat = (name) => {
    const w = words(tag, name);
    return pairs(w.filter((_, i) => i % 2 === 0), w.filter((_, i) => i % 2 === 1));
  };
  return {
    languages3: pairs(words(uloc, 'LANGUAGES_3'), words(uloc, 'LANGUAGES')),
    countries3: pairs(words(uloc, 'COUNTRIES_3'), words(uloc, 'COUNTRIES')),
    currentLanguage: pairs(words(uloc, 'DEPRECATED_LANGUAGES'), words(uloc, 'REPLACEMENT_LANGUAGES')),
    currentCountry: pairs(words(uloc, 'DEPRECATED_COUNTRIES'), words(uloc, 'REPLACEMENT_COUNTRIES')),
    legacyTags: flat('LEGACY'),
    redundantTags: flat('REDUNDANT'),
    tagLanguages: flat('DEPRECATEDLANGS'),
    tagRegions: flat('DEPRECATEDREGIONS'),
  };
}

// Script names and codes, as for u_getPropertyValueEnum(UCHAR_SCRIPT, ..); names are
// stored without delimiters and in lower case because lookups are loose.
function scriptNames() {
  const text = header('propname_data.h');
  const maps = numbers(text, 'PropNameData::valueMaps');
  const groups = [...new Uint8Array(Buffer.from(nameGroupText(text), 'latin1'))];
  const UCHAR_SCRIPT = 0x100a;
  let i = 1;
  let entry = 0;
  for (let n = maps[0]; n > 0 && entry === 0; n--) {
    const start = maps[i];
    const limit = maps[i + 1];
    i += 2;
    if (UCHAR_SCRIPT >= start && UCHAR_SCRIPT < limit) entry = i + (UCHAR_SCRIPT - start) * 2;
    i += (limit - start) * 2;
  }
  let v = maps[entry + 1] + 1; // skip the BytesTrie offset
  const names = {};
  const add = (code, group) => {
    if (group === 0) return;
    let p = group;
    for (let n = groups[p++]; n > 0; n--) {
      let s = '';
      while (groups[p] !== 0) s += String.fromCharCode(groups[p++]);
      p++;
      const key = s.replace(/[-_ \t-\r]/g, '').toLowerCase();
      if (key !== '' && !(key in names)) names[key] = code;
    }
  };
  const count = maps[v++];
  if (count < 0x10) {
    for (let n = count; n > 0; n--) {
      const start = maps[v];
      const limit = maps[v + 1];
      v += 2;
      for (let code = start; code < limit; code++) add(code, maps[v++]);
    }
  } else {
    const n = count - 0x10;
    for (let k = 0; k < n; k++) add(maps[v + k], maps[v + n + k]);
  }
  return names;
}

function nameGroupText(text) {
  const m = /PropNameData::nameGroups\[[^\]]*\]\s*=\s*\{([^}]*)\}/.exec(text);
  let s = '';
  const token = /'((?:\\.|[^'\\]))'|(\d+)/g;
  for (let t = token.exec(m[1]); t; t = token.exec(m[1])) s += t[1] === undefined ? String.fromCharCode(+t[2]) : t[1].slice(-1);
  return s;
}

function defaultScripts() {
  const text = header('localefallback_data.h');
  const ids = chars(text, 'dsLocaleIDChars');
  const scripts = chars(text, 'scriptCodeChars');
  const table = numbers(text, 'defaultScriptTable');
  const at = (s, p) => s.slice(p, s.indexOf('\0', p));
  const out = {};
  for (let i = 0; i < table.length; i += 2) (out[at(scripts, table[i + 1])] ??= []).push(at(ids, table[i]));
  for (const k of Object.keys(out)) out[k] = out[k].join(' ');
  return out;
}

// ---------------------------------------------------------------- code point tries (ucptrie)

/** A function that looks characters up. */
function codePointTrie(bytes, at) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), u16 = (p) => v.getUint16(p, true);
  if (v.getUint32(at, true) !== 0x54726933) throw new Error('not a code point trie');
  const options = u16(at + 4), indexLength = u16(at + 6), dataLength = ((options & 0xf000) << 4) | u16(at + 8), highStart = u16(at + 14) << 9;
  const fast = ((options >> 6) & 3) === 0, wide = (options & 7) === 0, dataAt = at + 16 + 2 * indexLength;
  if ((options & 7) === 1) throw new Error('32-bit trie');
  const index = (i) => u16(at + 16 + 2 * i), data = (i) => (wide ? u16(dataAt + 2 * i) : bytes[dataAt + i]);
  return (c) => {
    if (c < (fast ? 0x10000 : 0x1000)) return data(index(c >> 6) + (c & 63));
    if (c >= highStart) return data(dataLength - 2);
    let block = index(index((c >> 14) + (fast ? 1024 - 4 : 64)) + ((c >> 9) & 31)), i = (c >> 4) & 31;
    if ((block & 0x8000) === 0) return data(index(block + i) + (c & 15));
    block = (block & 0x7fff) + (i & ~7) + (i >> 3); i &= 7;
    return data((((index(block) << (2 + 2 * i)) & 0x30000) | index(block + 1 + i)) + (c & 15));
  };
}

// ---------------------------------------------------------------- output

const blobs = [];
let blobLength = 0;

function addBlob(bytes) {
  const offset = blobLength;
  blobs.push(bytes);
  blobLength += bytes.length;
  const pad = -blobLength & 15;
  if (pad) blobs.push(new Uint8Array(pad));
  blobLength += pad;
  return [offset, bytes.length];
}

const utf8 = (s) => new Uint8Array(Buffer.from(s, 'utf8'));
const object = (map) => Object.fromEntries([...map].map(([k, v]) => [k, v instanceof Map ? object(v) : v]));

const index = { icu: '76.1' };

// root collation
index.root = addBlob(item('coll/ucadata.icu'));
// It is from an older Unicode version, but that is what the library uses.
index.unsafeBackward = addU16(numbers(header('collunsafe.h', 'i18n'), 'unsafe_serializedData'));

// normalization
{
  const text = header('norm2_nfc_data.h');
  const u16 = (name) => addU16(numbers(text, name));
  const trie = /norm2_nfc_data_trie=\{[^}]*\},\s*\d+,\s*\d+,\s*(0x[0-9a-f]+)/.exec(text);
  index.nfc = {
    indexes: numbers(text, 'norm2_nfc_data_indexes'),
    trieIndex: u16('norm2_nfc_data_trieIndex'),
    trieData: u16('norm2_nfc_data_trieData'),
    highStart: Number(trie[1]),
    extra: u16('norm2_nfc_data_extraData'),
    smallFCD: addBlob(Uint8Array.from(numbers(text, 'norm2_nfc_data_smallFCD'))),
  };
}

// tailorings: per bundle [rules, binary] of each type; rules first, they compress better together
{
  const names = [...items.keys()].filter((n) => /^coll\/(?!res_index|pool)\w+\.res$/.test(n)).map((n) => n.slice(5, -4));
  const seen = new Map();
  const once = (bytes) => {
    const key = Buffer.from(bytes).toString('latin1');
    if (!seen.has(key)) seen.set(key, addBlob(bytes));
    return seen.get(key);
  };
  const bundles = names.map((name) => [name, bundle('coll/', name).read()]);
  const coll = {};
  for (const [name, res] of bundles) {
    const out = (coll[name] = {});
    if (res.has('%%ALIAS')) out.alias = res.get('%%ALIAS');
    if (res.has('%%Parent')) out.parent = res.get('%%Parent');
    const collations = res.get('collations');
    if (!collations) continue;
    out.types = {};
    for (const [type, v] of collations) {
      if (type === 'default') out.default = v;
      else if (v instanceof Map) out.types[type] = v.has('Sequence') ? [once(utf8(v.get('Sequence')))] : [null];
    }
  }
  for (const [name, res] of bundles) {
    for (const [type, v] of res.get('collations') ?? []) {
      if (v instanceof Map && v.has('%%CollationBin')) coll[name].types[type].push(once(v.get('%%CollationBin')));
    }
  }
  index.coll = coll;
}

// word boundaries: the state table, and the character classes in two stages of 128
{
  const words = (name) => {
    const it = item(`brkitr/${name}.brk`), v = new DataView(it.buffer, it.byteOffset, it.byteLength), u32 = (p) => v.getUint32(p, true), base = v.getUint16(0, true);
    const [magic, format, , columns, table, , , , trie, , , , ] = Array.from({ length: 13 }, (_, k) => u32(base + 4 * k));
    if (magic !== 0xb1a0 || format !== 6) throw new Error(`${name}.brk: unknown format`);
    const at = base + table, states = u32(at), width = u32(at + 4), flags = u32(at + 16), rows = it.slice(at + 20, at + 20 + states * width);
    // rows of bytes, a text that needs no mark at its start, and no rule that looks ahead
    if (flags !== 4 || width < columns + 3) throw new Error(`${name}.brk: unexpected flags ${flags}`);
    for (let k = 0; k < states; k++) if (rows[k * width] > 1 || rows[k * width + 1]) throw new Error(`${name}.brk: looks ahead`);
    const get = codePointTrie(it, base + trie), stage1 = [], blocks = [], seen = new Map();
    for (let c = 0; c < 0x110000; c += 128) {
      const b = Uint8Array.from({ length: 128 }, (_, k) => get(c + k)), key = b.join(); let n = seen.get(key);
      if (n === undefined) { seen.set(key, (n = blocks.length)); blocks.push(b); }
      stage1.push(n);
    }
    if (blocks.length > 256) throw new Error(`${name}.brk: too many blocks`);
    return { width, rows: addBlob(rows), stage1: addBlob(Uint8Array.from(stage1)), stage2: addBlob(new Uint8Array(Buffer.concat(blocks))) };
  };
  index.words = { root: words('word'), fi_sv: words('word_fi_sv'), POSIX: words('word_POSIX') };
}

// locale names
{
  const keyType = bundle('', 'keyTypeData').read();
  const zones = bundle('', 'timezoneTypes').read();
  const resolve = (v) => (v && v.alias ? v.alias.split('/').slice(3).reduce((m, k) => m.get(k), zones) : v);
  const tables = {};
  for (const table of ['keyMap', 'typeMap', 'typeAlias', 'bcpTypeAlias']) {
    const m = keyType.get(table);
    tables[table] = object(new Map([...m].map(([k, v]) => [k, resolve(v)])));
  }
  index.keyType = tables;

  index.tables = localeTables();
  index.available = [...bundle('', 'res_index').read().get('InstalledLocales').keys()];
  index.defaultScript = defaultScripts();
  index.scriptNames = scriptNames();

  const lang = bundle('lang/', 'en').read();
  const region = bundle('region/', 'en').read();
  const curr = bundle('curr/', 'en').read();
  const pattern = lang.get('localeDisplayPattern');
  if (pattern.get('pattern') !== '{0} ({1})' || pattern.get('separator') !== '{0}, {1}') throw new Error('English display patterns changed');
  const languages = object(lang.get('Languages'));
  index.en = {
    Languages: languages,
    Scripts: object(lang.get('Scripts')),
    Variants: object(lang.get('Variants')),
    Keys: object(lang.get('Keys')),
    Types: object(lang.get('Types')),
    Countries: object(region.get('Countries')),
    // root has only the symbols of a few currencies, with the code as name
    Currencies: Object.fromEntries([...curr.get('Currencies')].map(([k, v]) => [k, v[1]])),
  };

  // Codes that only have an English name under their canonical form, e.g. swc -> sw_CD.
  const alias = bundle('', 'metadata').read().get('alias');
  const aliases = {};
  for (const [from, v] of alias.get('language')) {
    if (from.includes('_')) continue;
    let id = v.get('replacement');
    for (let n = 0; n < 5 && alias.get('language').has(id); n++) id = alias.get('language').get(id).get('replacement');
    if (id in languages && !(from in languages)) aliases[from] = id;
  }
  index.languageAlias = aliases;
}

const json = utf8(JSON.stringify(index));
const headLength = (8 + json.length + 15) & ~15;
const out = new Uint8Array(headLength + blobLength);
out.set(utf8('ICU1'));
new DataView(out.buffer).setUint32(4, json.length, true);
out.set(json, 8);
let at = headLength;
for (const b of blobs) {
  out.set(b, at);
  at += b.length;
}
writeFileSync(outFile, out);
console.log(`${outFile}: ${out.length} bytes, index ${json.length}`);

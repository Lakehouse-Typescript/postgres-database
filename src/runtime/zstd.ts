// zstd, for page images in the write-ahead log and for base backups. Reading
// follows RFC 8878 and works everywhere. Compressing is up to the host; without
// its help the bytes are stored as they are, which is a valid file too.
import { cstr, type Ptr } from './c.ts';
import { host } from './host.ts';
import type { ZSTD_inBuffer, ZSTD_outBuffer } from '../include/zstd.ts';

const MAGIC = 0xfd2fb528, MAX_BLOCK = 128 << 10;
class Damaged extends Error {}

// ---------------------------------------------------------------- bits and tables

/** Reads a stream of bits from its end to its start. */
class Backwards {
  b: Uint8Array; start: number; /** Bits that are left. */ left: number;
  constructor(b: Uint8Array, start: number, end: number) {
    const last = end > start ? b[end - 1] : 0; if (last === 0) throw new Damaged();
    this.b = b; this.start = start; this.left = (end - start) * 8 - Math.clz32(last) + 23;
  }
  /** The next n bits, at most 24, without taking them; zeros follow the end. */
  peek(n: number): number {
    const at = this.left - n; if (at < 0) return this.left <= 0 ? 0 : this.bits(0, this.left) << -at;
    return this.bits(at, n);
  }
  private bits(at: number, n: number): number { const o = this.start + (at >> 3), b = this.b; return (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> (at & 7) & (1 << n) - 1; }
  take(n: number): number { if (n > 24) { const high = this.take(n - 16); return high * 65536 + this.take(16); } const v = this.peek(n); this.left -= n; return v; }
}
interface Fse { log: number; symbol: Uint8Array; bits: Uint8Array; base: Uint16Array }

function fseTable(counts: Int16Array | number[], n: number, log: number): Fse {
  const size = 1 << log, symbol = new Uint8Array(size), bits = new Uint8Array(size), base = new Uint16Array(size), next = new Uint16Array(n); let high = size - 1;
  for (let s = 0; s < n; s++) if (counts[s] === -1) { symbol[high--] = s; next[s] = 1; } else next[s] = counts[s];
  const step = (size >> 1) + (size >> 3) + 3; let at = 0;
  for (let s = 0; s < n; s++) for (let i = 0; i < counts[s]; i++) { symbol[at] = s; do at = at + step & size - 1; while (at > high); }
  if (at !== 0) throw new Damaged();
  for (let i = 0; i < size; i++) { const x = next[symbol[i]]++; bits[i] = log - 31 + Math.clz32(x); base[i] = (x << bits[i]) - size; }
  return { log, symbol, bits, base };
}
/** A table that always gives the same symbol. */
const constant = (s: number): Fse => ({ log: 0, symbol: Uint8Array.of(s), bits: new Uint8Array(1), base: new Uint16Array(1) });

/** Reads the description of a table. The answer is where it ends. */
function readFse(b: Uint8Array, start: number, end: number, maxLog: number, maxSymbol: number): { table: Fse; end: number } {
  let at = start * 8; const peek = (n: number): number => { const o = at >> 3; return (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> (at & 7) & (1 << n) - 1; };
  const log = peek(4) + 5; at += 4; if (log > maxLog) throw new Damaged();
  const counts = new Int16Array(256); let left = (1 << log) + 1, threshold = 1 << log, bits = log + 1, n = 0;
  while (left > 1 && n <= maxSymbol) {
    const spare = 2 * threshold - 1 - left; let c = peek(bits - 1);
    if (c < spare) at += bits - 1; else { c = peek(bits); if (c >= threshold) c -= spare; at += bits; }
    c--; left -= Math.abs(c); counts[n++] = c;
    if (c === 0) for (let more = 3; more === 3; n += more) { more = peek(2); at += 2; if (at > end * 8) throw new Damaged(); }
    while (left < threshold) { bits--; threshold >>= 1; }
  }
  if (left !== 1 || n > maxSymbol + 1 || at + 7 >> 3 > end) throw new Damaged();
  return { table: fseTable(counts, n, log), end: at + 7 >> 3 };
}

// ---------------------------------------------------------------- literals

interface Huffman { log: number; symbol: Uint8Array; bits: Uint8Array }

function readHuffman(b: Uint8Array, at: number, end: number): { table: Huffman; end: number } {
  if (at >= end) throw new Damaged(); const head = b[at++], weights = new Uint8Array(256); let n = 0;
  if (head >= 128) {
    n = head - 127; const size = n + 1 >> 1; if (at + size > end) throw new Damaged();
    for (let i = 0; i < n; i++) weights[i] = i & 1 ? b[at + (i >> 1)] & 15 : b[at + (i >> 1)] >> 4; at += size;
  } else {
    const stop = at + head; if (stop > end) throw new Damaged();
    const { table: t, end: from } = readFse(b, at, stop, 6, 11), r = new Backwards(b, from, stop); let one = r.take(t.log), two = r.take(t.log); if (r.left < 0) throw new Damaged();
    for (;;) { // two states take turns until the bits run out
      if (n > 253) throw new Damaged();
      weights[n++] = t.symbol[one]; if (r.left < t.bits[one]) { weights[n++] = t.symbol[two]; break; } one = t.base[one] + r.take(t.bits[one]);
      weights[n++] = t.symbol[two]; if (r.left < t.bits[two]) { weights[n++] = t.symbol[one]; break; } two = t.base[two] + r.take(t.bits[two]);
    }
    at = stop;
  }
  // the weight of the last symbol fills the sum up to a power of two
  let sum = 0; for (let i = 0; i < n; i++) sum += weights[i] === 0 ? 0 : 1 << weights[i] - 1; if (sum === 0) throw new Damaged();
  const log = 32 - Math.clz32(sum), rest = (1 << log) - sum; if (log > 11 || (rest & rest - 1) !== 0) throw new Damaged(); weights[n++] = 32 - Math.clz32(rest);
  const size = 1 << log, symbol = new Uint8Array(size), bits = new Uint8Array(size); let o = 0;
  for (let w = 1; w <= log; w++) for (let s = 0; s < n; s++) if (weights[s] === w) { const to = o + (1 << w - 1); symbol.fill(s, o, to); bits.fill(log + 1 - w, o, to); o = to; }
  return { table: { log, symbol, bits }, end: at };
}
function readStream(t: Huffman, b: Uint8Array, start: number, end: number, out: Uint8Array, from: number, to: number): void {
  const r = new Backwards(b, start, end), { log, symbol, bits } = t; while (from < to) { const i = r.peek(log); out[from++] = symbol[i]; r.left -= bits[i]; } if (r.left !== 0) throw new Damaged();
}

// ---------------------------------------------------------------- sequences

const LITERALS_BASE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32, 40, 48, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536];
const LITERALS_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 3, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const MATCH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 37, 39, 41, 43, 47, 51, 59, 67, 83, 99, 131, 259, 515, 1027, 2051, 4099, 8195, 16387, 32771, 65539];
const MATCH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
interface Kind { maxLog: number; maxSymbol: number; usual: Fse }
let kinds: [Kind, Kind, Kind] | undefined;
/** Literal lengths, offsets and match lengths, with the tables a block may take without describing them. */
const kindsOf = (): [Kind, Kind, Kind] => kinds ??= [
  { maxLog: 9, maxSymbol: 35, usual: fseTable([4, 3, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 2, 1, 1, 1, 1, 1, -1, -1, -1, -1], 36, 6) },
  { maxLog: 8, maxSymbol: 31, usual: fseTable([1, 1, 1, 1, 1, 1, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, -1, -1, -1, -1, -1], 29, 5) },
  { maxLog: 9, maxSymbol: 52, usual: fseTable([1, 4, 3, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, -1, -1, -1, -1, -1, -1, -1], 53, 6) },
];
/** What a block keeps for the next one. */
interface Memory { huffman: Huffman | null; tables: (Fse | null)[]; offsets: [number, number, number]; literals: Uint8Array }

/** One compressed block, b[at] to b[end], to out[o] on. The answer is the new end of the output. */
function readBlock(m: Memory, b: Uint8Array, at: number, end: number, out: Uint8Array, start: number, o: number): number {
  if (at + 2 > end) throw new Damaged();
  // the literals
  const kind = b[at] & 3, format = b[at] >> 2 & 3; let literals = m.literals, count = 0, l = 0;
  if (kind < 2) {
    if ((format & 1) === 0) count = b[at++] >> 3; else if (format === 1) { count = b[at] >> 4 | b[at + 1] << 4; at += 2; } else { count = b[at] >> 4 | b[at + 1] << 4 | b[at + 2] << 12; at += 3; }
    if (count > MAX_BLOCK) throw new Damaged();
    if (kind === 0) { if (at + count > end) throw new Damaged(); literals = b; l = at; at += count; } else literals.fill(b[at++], 0, count);
  } else {
    const head = b[at] + b[at + 1] * 2 ** 8 + b[at + 2] * 2 ** 16 + b[at + 3] * 2 ** 24 + b[at + 4] * 2 ** 32, bits = format < 2 ? 10 : format === 2 ? 14 : 18;
    count = Math.floor(head / 16) % 2 ** bits; let size = Math.floor(head / 2 ** (4 + bits)) % 2 ** bits; at += format < 2 ? 3 : format + 2;
    const stop = at + size; if (stop > end || count > MAX_BLOCK) throw new Damaged();
    if (kind === 2) { const h = readHuffman(b, at, stop); m.huffman = h.table; at = h.end; } if (m.huffman === null) throw new Damaged();
    if (format === 0) readStream(m.huffman, b, at, stop, literals, 0, count);
    else {
      const part = count + 3 >> 2; let from = at + 6; if (from > stop || 3 * part > count) throw new Damaged();
      for (let i = 0; i < 4; i++) { const to = i < 3 ? from + (b[at + 2 * i] | b[at + 2 * i + 1] << 8) : stop; if (to > stop) throw new Damaged(); readStream(m.huffman, b, from, to, literals, i * part, i < 3 ? (i + 1) * part : count); from = to; }
    }
    at = stop;
  }
  const lastLiteral = l + count;
  // the sequences
  if (at >= end) throw new Damaged(); let n = b[at++]; if (n === 255) { n = b[at] + (b[at + 1] << 8) + 0x7f00; at += 2; } else if (n > 127) n = (n - 128 << 8) + b[at++];
  if (n > 0) {
    if (at >= end) throw new Damaged(); const modes = b[at++];
    kindsOf().forEach((k, i) => {
      const mode = modes >> 6 - 2 * i & 3;
      if (mode === 0) m.tables[i] = k.usual; else if (mode === 1) { if (b[at] > k.maxSymbol) throw new Damaged(); m.tables[i] = constant(b[at++]); } else if (mode === 2) { const t = readFse(b, at, end, k.maxLog, k.maxSymbol); m.tables[i] = t.table; at = t.end; } else if (m.tables[i] === null) throw new Damaged();
    });
    const [ll, of, ml] = m.tables as Fse[], r = new Backwards(b, at, end); let a = r.take(ll.log), c = r.take(of.log), d = r.take(ml.log);
    for (let i = n; i > 0; i--) {
      const code = of.symbol[c], lc = ll.symbol[a], mc = ml.symbol[d]; if (code > 31) throw new Damaged();
      const v = 2 ** code + r.take(code), match = MATCH_BASE[mc] + r.take(MATCH_BITS[mc]), run = LITERALS_BASE[lc] + r.take(LITERALS_BITS[lc]), k = m.offsets; let back = v - 3;
      if (v > 3) { k[2] = k[1]; k[1] = k[0]; k[0] = back; } else {
        const which = run === 0 ? v : v - 1; back = which === 3 ? k[0] - 1 : k[which]; if (which > 1) k[2] = k[1]; if (which > 0) { k[1] = k[0]; k[0] = back; }
      }
      if (i > 1) { a = ll.base[a] + r.take(ll.bits[a]); d = ml.base[d] + r.take(ml.bits[d]); c = of.base[c] + r.take(of.bits[c]); }
      if (r.left < 0 || l + run > lastLiteral || o + run + match > out.length || back <= 0 || back > o + run - start) throw new Damaged();
      for (const to = l + run; l < to;) out[o++] = literals[l++];
      if (match > 32 && back >= match) { out.copyWithin(o, o - back, o - back + match); o += match; } else for (const to = o + match; o < to; o++) out[o] = out[o - back];
    }
    if (r.left !== 0) throw new Damaged();
  } else if (at !== end) throw new Damaged();
  if (o + lastLiteral - l > out.length) throw new Damaged(); while (l < lastLiteral) out[o++] = literals[l++];
  return o;
}

/** Decompress all of `b` into `out`. The answer is the size, -1 when the bytes make no sense or `out` is too small. */
export function unpack(b: Uint8Array, out: Uint8Array): number {
  const u32 = (at: number): number => (b[at] | b[at + 1] << 8 | b[at + 2] << 16 | b[at + 3] << 24) >>> 0; let at = 0, o = 0;
  try {
    while (at < b.length) {
      if (at + 5 > b.length) return -1; const magic = u32(at); at += 4;
      if ((magic & 0xfffffff0) >>> 0 === 0x184d2a50) { at += 4 + u32(at); if (at > b.length) return -1; continue; } if (magic !== MAGIC) return -1;
      const head = b[at++], single = (head & 32) !== 0; if (head & 8) return -1; at += (single ? 0 : 1) + [0, 1, 2, 4][head & 3] + (head >> 6 === 0 ? single ? 1 : 0 : 1 << (head >> 6));
      const m: Memory = { huffman: null, tables: [null, null, null], offsets: [1, 4, 8], literals: new Uint8Array(MAX_BLOCK) }, start = o;
      for (let last = false; !last;) {
        if (at + 3 > b.length) return -1; const h = b[at] | b[at + 1] << 8 | b[at + 2] << 16, kind = h >> 1 & 3, size = h >> 3; last = (h & 1) === 1; at += 3; if (kind === 3 || size > MAX_BLOCK || at + (kind === 1 ? 1 : size) > b.length) return -1;
        if (kind === 2) { o = readBlock(m, b, at, at + size, out, start, o); at += size; continue; }
        if (o + size > out.length) return -1; if (kind === 1) out.fill(b[at++], o, o + size); else { out.set(b.subarray(at, at + size), o); at += size; } o += size;
      }
      if (head & 4) at += 4;
    }
  } catch (e) { if (e instanceof Damaged) return -1; throw e; }
  return at === b.length ? o : -1;
}

/** A file of blocks that are not compressed. */
export function store(b: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(b.length / MAX_BLOCK)), out = new Uint8Array(9 + 3 * blocks + b.length), v = new DataView(out.buffer);
  v.setUint32(0, MAGIC, true); out[4] = 0xa0; v.setUint32(5, b.length, true); let o = 9;
  for (let i = 0; i < blocks; i++) { const p = b.subarray(i * MAX_BLOCK, (i + 1) * MAX_BLOCK), h = p.length << 3 | (i === blocks - 1 ? 1 : 0); out[o] = h; out[o + 1] = h >> 8; out[o + 2] = h >> 16; out.set(p, o + 3); o += 3 + p.length; }
  return out;
}
const pack = (b: Uint8Array, level: number, long: boolean): Uint8Array => (host.zstd === undefined ? store(b) : host.zstd(b, level, long));

// ---------------------------------------------------------------- what Postgres calls

const NO_ROOM = -70, UNKNOWN_PARAMETER = -40;
/** Bytes of a base backup that are compressed at a time. */
const PIECE = 2 << 20;

export function ZSTD_isError(code: number): number { return code < 0 ? 1 : 0; }
export function ZSTD_getErrorName(code: number): Ptr { return cstr(code === NO_ROOM ? 'Destination buffer is too small' : code === UNKNOWN_PARAMETER ? 'Unsupported parameter' : code < 0 ? 'Data corruption detected' : 'No error detected'); }
export function ZSTD_minCLevel(): number { return -131072; }
export function ZSTD_maxCLevel(): number { return 22; }
export function ZSTD_compressBound(size: number): number { return size + (size >>> 8) + (size < MAX_BLOCK ? MAX_BLOCK - size >>> 11 : 0); }
export function ZSTD_compress(dst: Ptr, room: number, src: Ptr, size: number, level: number): number {
  const b = pack(src.$m.u8.slice(src.$o, src.$o + size), level, false); if (b.length > room) return NO_ROOM; dst.$m.u8.set(b, dst.$o); return b.length;
}
export function ZSTD_decompress(dst: Ptr, room: number, src: Ptr, size: number): number { return unpack(src.$m.u8.subarray(src.$o, src.$o + size), dst.$m.u8.subarray(dst.$o, dst.$o + room)); }

/** A backup being written: every two megabytes are compressed for themselves. */
export class ZSTD_CCtx { level = 3; long = false; waiting = new Uint8Array(PIECE); used = 0; out: Uint8Array | null = null; at = 0; begun = false; }
export function ZSTD_createCCtx(): ZSTD_CCtx { return new ZSTD_CCtx(); }
export function ZSTD_freeCCtx(_c: ZSTD_CCtx): number { return 0; }
export function ZSTD_CCtx_setParameter(c: ZSTD_CCtx, parameter: number, value: number): number {
  if (parameter === 100) c.level = value; else if (parameter === 160) c.long = value !== 0; else if (parameter !== 400) return UNKNOWN_PARAMETER; return 0;
}
export function ZSTD_CCtx_reset(c: ZSTD_CCtx, _what: number): number { c.used = 0; c.out = null; c.at = 0; c.begun = false; return 0; }
export function ZSTD_compressStream2(c: ZSTD_CCtx, out: ZSTD_outBuffer, from: ZSTD_inBuffer, end: number): number {
  for (;;) {
    if (c.out !== null) {
      const dst = out.dst as Ptr, n = Math.min(c.out.length - c.at, out.size - out.pos); dst.$m.u8.set(c.out.subarray(c.at, c.at + n), dst.$o + out.pos); out.pos += n; c.at += n;
      if (c.at < c.out.length) return c.out.length - c.at; c.out = null; c.at = 0;
    }
    const n = Math.min(PIECE - c.used, from.size - from.pos);
    if (n > 0) { const src = from.src as Ptr, o = src.$o + from.pos; c.waiting.set(src.$m.u8.subarray(o, o + n), c.used); c.used += n; from.pos += n; }
    if (c.used === PIECE || end === 2 && from.pos === from.size && (c.used > 0 || !c.begun)) { c.out = pack(c.waiting.slice(0, c.used), c.level, c.long); c.used = 0; c.begun = true; continue; }
    return end === 2 ? 0 : 1;
  }
}

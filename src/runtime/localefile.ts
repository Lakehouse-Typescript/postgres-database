// Reads the compiled locales of the GNU C library. Text then sorts and changes
// case exactly as in every other program of the machine, a real PostgreSQL
// among them, so both can use the same indexes.
//
// A locale has one file per category: a magic number, the number of items and
// the position of each. nl_langinfo's constants say which item is which.

/** One category of a locale. */
export class LocaleFile {
  readonly #b: Uint8Array; readonly #at: Uint32Array;
  constructor(b: Uint8Array) {
    if (b.byteOffset % 4 !== 0 || b.length % 4 !== 0) { const c = new Uint8Array((b.length + 3) & ~3); c.set(b); this.#b = c; } else this.#b = b;
    const n = new Uint32Array(this.#b.buffer, this.#b.byteOffset, 2)[1]; this.#at = new Uint32Array(this.#b.buffer, this.#b.byteOffset + 8, n); if (n === 0 || n > 4096 || this.#at[n - 1] > b.length) throw new Error('no locale file');
  }
  get items(): number { return this.#at.length; }
  bytes(item: number): Uint8Array { return this.#b.subarray(this.#at[item], this.#at[item + 1]); }
  /** An item that is a number has it in place of a position. */
  number(item: number): number { return new DataView(this.#b.buffer, this.#b.byteOffset + this.#at[item], 4).getUint32(0, true); }
  int32(item: number): Int32Array { const b = this.bytes(item); return new Int32Array(b.buffer, b.byteOffset, b.length >> 2); }
  /** Up to the first zero byte. */
  text(item: number): Uint8Array { const b = this.#b.subarray(this.#at[item]); return b.subarray(0, b.indexOf(0)); }
  /** Texts one after the other, the last one empty. */
  names(item: number): string[] { const out: string[] = [], d = new TextDecoder(); let b = this.#b.subarray(this.#at[item]); for (;;) { const n = b.indexOf(0); if (n <= 0) return out; out.push(d.decode(b.subarray(0, n))); b = b.subarray(n + 1); } }
}

// ---------------------------------------------------------------- sorting

const NRULES = 0, RULESETS = 1, TABLE = 2, WEIGHTS = 3, EXTRA = 4, INDIRECT = 5;
const BACKWARD = 2, POSITION = 4;

/** Text as the numbers of its characters in the table of weights. */
class Elements { at = new Int32Array(256); n = 0; }
const one = new Elements(), two = new Elements();

/** The order of a locale. Characters have a weight on each level; the first level where two texts differ decides. */
export class Order {
  readonly #levels: number; readonly #rules: Uint8Array; readonly #table: Int32Array; readonly #weights: Uint8Array; readonly #extra: Uint8Array; readonly #extraInts: Int32Array; readonly #indirect: Int32Array;
  /** Levels where some character is weighed from the end, or by its place. */
  readonly #special: boolean[] = [];
  constructor(f: LocaleFile) {
    this.#levels = f.number(NRULES); this.#rules = f.bytes(RULESETS); this.#table = f.int32(TABLE); this.#weights = f.bytes(WEIGHTS); this.#extra = f.bytes(EXTRA); this.#extraInts = f.int32(EXTRA); this.#indirect = f.int32(INDIRECT);
    for (let l = 0; l < this.#levels; l++) { let s = false; for (let i = l; i < this.#rules.length; i += this.#levels) if (this.#rules[i] & (BACKWARD | POSITION)) s = true; this.#special.push(s); }
    this.hasPrefix = this.#code();
  }
  /** False when bytes are just compared. */
  static has(f: LocaleFile): boolean { return f.number(NRULES) !== 0; }

  #read(s: Uint8Array, from: number, to: number, into: Elements): void {
    if (into.at.length < to - from) into.at = new Int32Array((to - from) * 2); const out = into.at, table = this.#table; let n = 0;
    for (let i = from; i < to; ) { const t = table[s[i++]]; if (t >= 0) { out[n++] = t; continue; } i = this.#long(s, i, to, -t); out[n++] = this.#found; } into.n = n;
  }
  #found = 0;
  /** A character or a combination of several bytes. The entries for its first byte are tried in turn; the last one fits always. */
  #long(s: Uint8Array, i: number, to: number, at: number): number {
    const x = this.#extra;
    for (;;) {
      const v = this.#extraInts[at >> 2], n = x[at + 4], a = at + 5; let k = 0;
      if (v >= 0) { while (k < n && i + k < to && s[i + k] === x[a + k]) k++; if (k === n) { this.#found = v; return i + n; } at = (a + n + 3) & ~3; continue; }
      // a range: the first text, the last text, and a list of numbers for all of them
      if (i + n <= to) {
        while (k < n && s[i + k] === x[a + k]) k++; let low = k === n || s[i + k] > x[a + k];
        if (low) { let j = 0; while (j < n && s[i + j] === x[a + n + j]) j++; low = j === n || s[i + j] < x[a + n + j]; }
        if (low) { let d = 0; for (let j = 0; j < n; j++) d = d * 256 + (s[i + j] - x[a + j]); this.#found = this.#indirect[-v + d]; return i + n; }
      }
      at = (a + 2 * n + 3) & ~3;
    }
  }
  /** Where the weight of an element on this level starts: its length, then its bytes. */
  #weight(element: number, level: number): number { const w = this.#weights; let i = element & 0xffffff; while (level-- > 0) i += w[i] + 1; return i; }

  compare(a: Uint8Array, a0: number, a1: number, b: Uint8Array, b0: number, b1: number): number {
    let l = 0; if (!this.#special[0]) { const r = this.#first(a, a0, a1, b, b0, b1); if (r !== 0) return r; l = 1; }
    this.#read(a, a0, a1, one); this.#read(b, b0, b1, two); for (; l < this.#levels; l++) { const r = this.#special[l] ? bytewise(this.#key(one, l, true), this.#key(two, l, true)) : this.#compare(l); if (r !== 0) return r; } return 0;
  }
  /** Compare the first level, reading no further than to the first difference. */
  #first(a: Uint8Array, i: number, a1: number, b: Uint8Array, j: number, b1: number): number {
    const w = this.#weights, table = this.#table; let p = 0, pn = 0, q = 0, qn = 0;
    for (;;) {
      while (pn === 0 && i < a1) { let t = table[a[i++]]; if (t < 0) { i = this.#long(a, i, a1, -t); t = this.#found; } p = t & 0xffffff; pn = w[p++]; }
      while (qn === 0 && j < b1) { let t = table[b[j++]]; if (t < 0) { j = this.#long(b, j, b1, -t); t = this.#found; } q = t & 0xffffff; qn = w[q++]; }
      if (pn === 0 || qn === 0) return pn - qn; if (p !== q) { const d = w[p] - w[q]; if (d !== 0) return d; } p++; q++; pn--; qn--;
    }
  }
  /**
   * One byte for each weight that starts a sort: an even one for the weights of ASCII characters, in order, and
   * the odd ones between them for all other weights that lie there. Weights are numbers written like UTF-8.
   */
  #codes: Uint8Array | null = null;
  /** Whether a text has a prefix that sorts like the text itself, as long as two of them differ. */
  readonly hasPrefix: boolean;
  #code(): boolean {
    if (this.#levels === 0 || this.#special[0]) return false; const w = this.#weights, known = new Set<number>();
    for (let c = 1; c < 128; c++) { const t = this.#table[c]; if (t < 0) continue; for (let i = t & 0xffffff, end = i + w[i], p = i + 1; p <= end; p += units(w[p])) known.add(unit(w, p)); }
    if (known.size === 0 || known.size > 127) return false; const all = [...known].sort((a, b) => a - b), last = all[all.length - 1]; if (last > 0xffff) return false;
    const codes = new Uint8Array(last + 2); for (let v = 0, k = 0; v < codes.length; v++) { if (all[k] === v) codes[v] = 2 * ++k; else codes[v] = 2 * k + 1; } this.#codes = codes; return true;
  }
  /** Write the prefix and tell its length. It ends after a weight that stands for several. */
  prefix(out: Uint8Array, at: number, size: number, s: Uint8Array, i: number, to: number): number {
    const w = this.#weights, table = this.#table, codes = this.#codes!, last = codes.length - 1; let n = 0;
    while (i < to) {
      let t = table[s[i++]]; if (t < 0) { i = this.#long(s, i, to, -t); t = this.#found; }
      for (let q = t & 0xffffff, end = q + w[q], p = q + 1; p <= end; p += units(w[p])) { if (n === size) return n; const v = unit(w, p), c = codes[v < last ? v : last]; out[at + n++] = c; if (c & 1) return n; }
    }
    return n;
  }
  /** Compare a plain level: the bytes of all weights in a row. */
  #compare(level: number): number {
    const w = this.#weights, A = one.at, B = two.at, an = one.n, bn = two.n; let i = 0, j = 0, p = 0, pn = 0, q = 0, qn = 0;
    for (;;) {
      while (pn === 0 && i < an) { p = this.#weight(A[i++], level); pn = w[p++]; } while (qn === 0 && j < bn) { q = this.#weight(B[j++], level); qn = w[q++]; }
      if (pn === 0 || qn === 0) return pn - qn; if (p !== q) { const d = w[p] - w[q]; if (d !== 0) return d; } p++; q++; pn--; qn--;
    }
  }
  /**
   * What to compare on a level. Where places count, the number of characters without a weight goes before each one that has one.
   *
   * Characters weighed from the end come in reverse, a row of them at a time. strcoll makes two mistakes there that strxfrm
   * does not make: it leaves out the one before the last when others follow the row, and it counts from `start`, which is
   * further ahead when characters without a weight stand before the row. Indexes are in this order, so it has to stay.
   */
  #key(e: Elements, level: number, strcoll: boolean): number[] {
    const out: number[] = [], w = this.#weights, rules = this.#rules, n = this.#levels, all = e.at; let skipped = 0;
    const add = (x: number): boolean => { const at = this.#weight(x, level), len = w[at], place = rules[(x >>> 24) * n + level] & POSITION; if (len === 0) { if (place) skipped++; return false; } if (place) { out.push(...asUtf8(skipped + 1)); skipped = 0; } for (let k = 1; k <= len; k++) out.push(w[at + k]); return true; };
    for (let i = 0, start = 0; i < e.n; ) {
      let to = i; while (to < e.n && rules[(all[to] >>> 24) * n + level] & BACKWARD) to++; if (to === i) { if (add(all[i++])) start = i; continue; }
      if (strcoll) { add(all[to - 1]); for (let k = to - i - (to === e.n ? 2 : 3); k >= 0; k--) add(all[start + k]); } else for (let k = to - 1; k >= i; k--) add(all[k]);
      i = to; if (i < e.n) add(all[i++]); start = i;
    }
    return out;
  }
  /** A text whose bytes sort as the locale sorts the original. */
  key(s: Uint8Array, from: number, to: number): Uint8Array { this.#read(s, from, to, one); const out: number[] = []; for (let l = 0; l < this.#levels; l++) { if (l > 0) out.push(1); const k = this.#key(one, l, false); if (l > 0 && l === this.#levels - 1 && k.length === 0) out.pop(); for (const x of k) out.push(x); } return Uint8Array.from(one.n ? out : []); }
}
/** How many bytes a weight has, and its number. */
function units(b: number): number { return b < 0xc0 ? 1 : b < 0xe0 ? 2 : b < 0xf0 ? 3 : b < 0xf8 ? 4 : b < 0xfc ? 5 : 6; }
function unit(w: Uint8Array, p: number): number { const b = w[p]; if (b < 0xc0) return b; const n = units(b); let v = b & (0x7f >> n); for (let k = 1; k < n; k++) v = v * 64 + (w[p + k] & 63); return v; }
function bytewise(a: number[], b: number[]): number { const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; }
/** A number written so that bytes sort like numbers. */
function asUtf8(n: number): number[] { return n < 0x80 ? [n] : n < 0x800 ? [0xc0 | (n >> 6), 0x80 | (n & 63)] : n < 0x10000 ? [0xe0 | (n >> 12), 0x80 | ((n >> 6) & 63), 0x80 | (n & 63)] : [0xf0 | (n >> 18), 0x80 | ((n >> 12) & 63), 0x80 | ((n >> 6) & 63), 0x80 | (n & 63)]; }

// ---------------------------------------------------------------- characters

const CLASS_NAMES = 10, MAP_NAMES = 11, CODESET = 14, CLASS_OFFSET = 17, MAP_OFFSET = 18, BYTE_CLASS = 0, BYTE_UPPER = 1, BYTE_LOWER = 3;

/** Whether a character is in a class: three tables, each of which leads into the next; the last one has a bit per character. */
export type CharClass = (c: number) => boolean;
/** The classes and cases of a locale's characters. */
export class Characters {
  readonly codeset: string; readonly #f: LocaleFile; readonly #classes: string[]; readonly #maps: string[]; readonly #bits: Uint16Array; readonly #upper: Int32Array; readonly #lower: Int32Array;
  constructor(f: LocaleFile) {
    this.#f = f; this.codeset = new TextDecoder().decode(f.text(CODESET)); this.#classes = f.names(CLASS_NAMES); this.#maps = f.names(MAP_NAMES);
    const b = f.bytes(BYTE_CLASS); this.#bits = new Uint16Array(b.buffer, b.byteOffset, b.length >> 1); this.#upper = f.int32(BYTE_UPPER); this.#lower = f.int32(BYTE_LOWER);
  }
  class(name: string): CharClass {
    const i = this.#classes.indexOf(name); if (i < 0) return () => false; const t = this.#f.int32(this.#f.number(CLASS_OFFSET) + i), shift1 = t[0], bound = t[1], shift2 = t[2], mask2 = t[3], mask3 = t[4];
    return (c) => { const a = c >>> shift1; if (a >= bound) return false; const p = t[5 + a]; if (p === 0) return false; const q = t[(p >> 2) + ((c >>> shift2) & mask2)]; return q !== 0 && ((t[(q >> 2) + ((c >>> 5) & mask3)] >>> (c & 31)) & 1) === 1; };
  }
  map(name: string): (c: number) => number {
    const i = this.#maps.indexOf(name); if (i < 0) return (c) => c; const t = this.#f.int32(this.#f.number(MAP_OFFSET) + i), shift1 = t[0], bound = t[1], shift2 = t[2], mask2 = t[3], mask3 = t[4];
    return (c) => { const a = c >>> shift1; if (a >= bound) return c; const p = t[5 + a]; if (p === 0) return c; const q = t[(p >> 2) + ((c >>> shift2) & mask2)]; return q === 0 ? c : c + t[(q >> 2) + (c & mask3)]; };
  }
  /** The same for a character set of one byte. `bit` is the place of the class in ctype.h. */
  byteIs(c: number, bit: number): boolean { return ((this.#bits[128 + c] >> (bit < 8 ? bit + 8 : bit - 8)) & 1) === 1; }
  /** The classes of each byte, one bit for each, as ctype.h has them. */
  get byteClasses(): Uint16Array { return this.#bits.subarray(128); }
  byteUpper(c: number): number { return this.#upper[128 + c]; }
  byteLower(c: number): number { return this.#lower[128 + c]; }
}

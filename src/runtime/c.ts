// What the ported code needs from C: byte memory, pointers into it, structs
// and the integer operations JavaScript lacks.
//
//  - Bytes (pages, tuples, text values) live in Mem buffers; a Ptr is a place
//    in one. Structs with a fixed byte layout are View classes over a Ptr.
//  - Every other struct is an ordinary object (Struct).
//  - Pointers to numbers are arrays: `*p` in C is `p[0]` here.

export type Datum = any;
/** Anything that can be indexed: an array, a typed array, or a reference to one variable at [0]. */
export type Arr<T> = { [i: number]: T };

// ---------------------------------------------------------------- memory

export class Mem {
  buf: ArrayBufferLike;
  u8: Uint8Array;
  i8: Int8Array;
  dv: DataView;
  shared: boolean;
  /** Pointers stored here that C would keep as addresses, by offset. */
  refs: Map<number, any> | null = null;
  /** The same for the links of hash chains, by offset / 8. */
  links: any[] | null = null;
  /** Objects that live at an address of this memory, see rawOf(). */
  objs: Map<number, any> | null = null;
  /** Memory context the bytes were allocated in. */
  ctx: any = null;
  constructor(buf: ArrayBufferLike, shared = false) {
    this.buf = buf; this.u8 = new Uint8Array(buf); this.i8 = new Int8Array(buf); this.dv = new DataView(buf); this.shared = shared;
  }
  $i32: Int32Array | null = null;
  $i64: BigInt64Array | null = null;
  /** Whole-buffer views for Atomics. */
  get i32(): Int32Array { return this.$i32 ?? (this.$i32 = new Int32Array(this.buf, 0, this.buf.byteLength >> 2)); }
  get i64(): BigInt64Array { return this.$i64 ?? (this.$i64 = new BigInt64Array(this.buf, 0, Math.floor(this.buf.byteLength / 8))); }
  getI8(o: number): number { return this.i8[o]; }
  getU8(o: number): number { return this.u8[o]; }
  getI16(o: number): number { return this.dv.getInt16(o, true); }
  getU16(o: number): number { return this.dv.getUint16(o, true); }
  getI32(o: number): number { return this.dv.getInt32(o, true); }
  getU32(o: number): number { return this.dv.getUint32(o, true); }
  getF32(o: number): number { return this.dv.getFloat32(o, true); }
  getF64(o: number): number { return this.dv.getFloat64(o, true); }
  getI64(o: number): bigint { return this.dv.getBigInt64(o, true); }
  getU64(o: number): bigint { return this.dv.getBigUint64(o, true); }
  getN64(o: number): number { return this.dv.getInt32(o + 4, true) * 4294967296 + this.dv.getUint32(o, true); }
  getBool(o: number): boolean { return this.u8[o] !== 0; }
  setI8(o: number, v: number): number { this.i8[o] = v; return v; }
  setU8(o: number, v: number): number { this.u8[o] = v; return v; }
  setI16(o: number, v: number): number { this.dv.setInt16(o, v, true); return v; }
  setU16(o: number, v: number): number { this.dv.setUint16(o, v, true); return v; }
  setI32(o: number, v: number): number { this.dv.setInt32(o, v, true); return v; }
  setU32(o: number, v: number): number { this.dv.setUint32(o, v, true); return v; }
  setF32(o: number, v: number): number { this.dv.setFloat32(o, v, true); return v; }
  setF64(o: number, v: number): number { this.dv.setFloat64(o, v, true); return v; }
  setI64(o: number, v: bigint): bigint { this.dv.setBigInt64(o, v, true); return v; }
  setU64(o: number, v: bigint): bigint { this.dv.setBigUint64(o, v, true); return v; }
  setN64(o: number, v: number): number { this.dv.setUint32(o, v >>> 0, true); this.dv.setInt32(o + 4, Math.floor(v / 4294967296), true); return v; }
  // unsigned: all ones ("no limit") reads as 2^64
  getUn64(o: number): number { return this.dv.getUint32(o + 4, true) * 4294967296 + this.dv.getUint32(o, true); }
  setUn64(o: number, v: number): number { if (v >= 9223372036854775808) this.dv.setBigUint64(o, v >= 18446744073709551615 ? 18446744073709551615n : BigInt(v), true); else this.setN64(o, v); return v; }
  setBool(o: number, v: boolean): boolean { this.u8[o] = v ? 1 : 0; return v; }
  // pointers and datums in shared memory are positions in the same segment
  getPtr(o: number): any { const at = this.getN64(o); return at === 0 ? null : new Ptr(this, at); }
  setPtr(o: number, v: any): void { setPtr(this, o, v); }
  getDatum(o: number): any { return this.getI64(o); }
  setDatum(o: number, v: any): void { storeDatum8(this, o, v); }
}

/** A place in byte memory: char *, Page, bytea *, text *. */
export class Ptr {
  declare $m: Mem;
  declare $o: number;
  constructor(m: Mem, o: number) { this.$m = m; this.$o = o; }
  $add(n: number): Ptr { return new Ptr(this.$m, this.$o + n); }
  $u8(i: number): number { return this.$m.u8[this.$o + i]; }
  $i8(i: number): number { return this.$m.i8[this.$o + i]; }
  $put(i: number, v: number): number { this.$m.u8[this.$o + i] = v; return v; }
  /** The bytes up to the next zero, as text with one character per byte. */
  toString(): string { return cstring(this); }
  $bytes(n: number): Uint8Array { return this.$m.u8.subarray(this.$o, this.$o + n); }
  [Symbol.for('nodejs.util.inspect.custom')](): string { return `${this.constructor.name}@${this.$o} ${JSON.stringify(cstring(this).slice(0, 60))}`; }
}

const CHUNK = 16384;
let chunk: Mem = new Mem(new ArrayBuffer(CHUNK));
let used = 0;
/** Room for n zeroed bytes in the current chunk; 8 bytes in front of it hold the size. */
function place(n: number): number {
  if (used + n + 8 > CHUNK) { chunk = new Mem(new ArrayBuffer(CHUNK)); used = 0; }
  const o = used + 8; chunk.dv.setInt32(used, n, true); used = (o + n + 7) & ~7; return o;
}
function placeBig(n: number): Mem { const m = new Mem(new ArrayBuffer((n + 15) & ~7)); m.dv.setUint32(0, n, true); return m; }
/** For debugging: every allocation gets a buffer of its own, so that access past its end fails. */
let apart = false; export function setSeparateBytes(on: boolean): void { apart = on; }
/** Zeroed bytes, aligned to 8. Small requests share a buffer. */
export function newBytes(n: number): Ptr {
  if (n > CHUNK / 4 || apart) return new Ptr(placeBig(n), 8);
  const o = place(n); return new Ptr(chunk, o);
}
/** Size that was asked for when the bytes at p were allocated. */
export const allocSize = (p: Ptr): number => p.$m.dv.getUint32(p.$o - 8, true);

export const memOf = (p: Ptr | null): Mem => (p === null ? null as any : p.$m);
export const offOf = (p: Ptr | null): number => (p === null ? 0 : p.$o);
export const ptrTo = (m: Mem | null, o: number): Ptr => (m === null ? null as any : new Ptr(m, o));
export function samePtr(a: any, b: any): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (a instanceof Ptr && b instanceof Ptr) return a.$o === b.$o && (a.$m === b.$m || a.$m.buf === b.$m.buf);
  if (ArrayBuffer.isView(a) && ArrayBuffer.isView(b)) return a.buffer === b.buffer && a.byteOffset === b.byteOffset;
  if (a.$s !== undefined && b.$s !== undefined) return a.$s === b.$s && a.constructor === b.constructor && a.$f === b.$f; // fields
  if (a instanceof Slice || b instanceof Slice) return (a instanceof Slice ? a.$a : a) === (b instanceof Slice ? b.$a : b) && (a instanceof Slice ? a.$i : 0) === (b instanceof Slice ? b.$i : 0);
  return false;
}

const literals = new Map<string, Ptr>();
/** A C string constant. The same text always gives the same pointer. */
export function $(s: string): Ptr {
  let p = literals.get(s);
  if (p === undefined) { p = newBytes(s.length + 1); for (let i = 0; i < s.length; i++) p.$m.u8[p.$o + i] = s.charCodeAt(i); literals.set(s, p); }
  return p;
}
/** Zero-terminated copy of a string that has one character per byte. */
export function cstr(s: string): Ptr { const p = newBytes(s.length + 1); const u = p.$m.u8; for (let i = 0, o = p.$o; i < s.length; i++) u[o + i] = s.charCodeAt(i); return p; }
export function cstring(p: Ptr | string | null): string {
  if (p === null) return '(null)'; if (typeof p === 'string') return p;
  const u = p.$m.u8; let e = p.$o; while (e < u.length && u[e] !== 0) e++;
  return latin1(u, p.$o, e);
}
export function latin1(u: Uint8Array, from: number, to: number): string {
  let s = ''; for (; to - from > 4096; from += 4096) s += String.fromCharCode.apply(null, u.subarray(from, from + 4096) as any);
  if (to - from < 24) { for (let i = from; i < to; i++) s += String.fromCharCode(u[i]); return s; }
  return s + String.fromCharCode.apply(null, u.subarray(from, to) as any);
}
const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder();
/** JavaScript text to a UTF-8 C string and back. */
export function utf8(s: string): Ptr { const b = utf8Encoder.encode(s); const p = newBytes(b.length + 1); p.$m.u8.set(b, p.$o); return p; }
export function fromUtf8(p: Ptr, n?: number): string { const u = p.$m.u8; let e = p.$o; if (n === undefined) while (u[e] !== 0) e++; else e += n; return utf8Decoder.decode(p.$m.shared ? u.slice(p.$o, e) : u.subarray(p.$o, e)); }

// ---------------------------------------------------------------- structs over bytes

/**
 * A class to extend, with everything of C but its constructor. A class made this way sets all fields itself:
 * hundreds of classes that share one constructor would make it slow, because V8 sees too many shapes there.
 */
export function bare<T extends abstract new (...a: any[]) => any>(C: T): { new (): InstanceType<T> } & Pick<T, keyof T> {
  class Bare { static $of = C; } Object.setPrototypeOf(Bare.prototype, C.prototype); Object.setPrototypeOf(Bare, C); return Bare as any;
}
/** The class that C extends. */
const parentOf = (C: any): any => { const p = Object.getPrototypeOf(C); return Object.hasOwn(p, '$of') ? p.$of : p; };

/** Memory that reserve() and the allocator found; they return the place in it. */
export let reserved: Mem = chunk;
export function setReserved(m: Mem, o: number): number { reserved = m; return o; }
export function reserve(n: number): number { if (n > CHUNK / 4 || apart) { reserved = placeBig(n); return 8; } const o = place(n); reserved = chunk; return o; }
/** Set by memory.ts. */
export const allocator: { take: (c: any, n: number) => number; current: () => any } = { take: (_c, n) => reserve(n), current: () => null };
export class View extends bare(Ptr) {
  static $size = 0;
  static alloc(this: any, n?: number): any { const o = reserve(n ?? this.$size); return new this(reserved, o); }
  /** From the current memory context, or a given one. */
  static palloc(this: any, n?: number): any { const o = allocator.take(allocator.current(), n ?? (this as any).$size); return new this(reserved, o); }
  static allocIn(this: any, context: any, n?: number): any { const o = allocator.take(context, n ?? (this as any).$size); return new this(reserved, o); }
  /** The struct that starts at p. The generated classes have their own versions of these, which are faster. */
  static of(this: any, p: any): any { return asView(this, p); }
  /** The i-th struct counted from p, and the one n bytes behind it. */
  static at(this: any, p: any, i: number): any { return viewAt(this, p, i); }
  static from(this: any, p: any, n: number): any { return new this(p.$m, p.$o + n); }
  /** n structs in a row; the result is the first. */
  static array<T extends View>(this: new (m: Mem, o: number) => T, n: number): T { const p = newBytes(n * (this as any).$size); return new this(p.$m, p.$o); }
  $set(src: any): this { let n = (this.constructor as any).$size as number; if (src instanceof View && (src.constructor as any).$size < n) n = (src.constructor as any).$size; if (src instanceof Ptr) memmove(this, src, n); else for (const k of Object.keys(src)) (this as any)[k] = src[k]; return this; }
  $clone(): this { const C = this.constructor as any; return C.alloc().$set(this); }
}
export type ViewClass<T> = new (m: Mem, o: number) => T;

export function asView<T extends View>(C: ViewClass<T>, p: any): T {
  if (p === null) return null as any;
  if (p.constructor === C) return p;
  if (p instanceof Ptr) return new C(p.$m, p.$o);
  if (ArrayBuffer.isView(p)) return new C(memFor(p.buffer), p.byteOffset);
  if (p instanceof Struct) { const f = (p as any)[((p.constructor as any).$layout?.[0] ?? [])[0]]; if (f?.constructor === C) return f; const r = rawOf(p); return new C(r.$m, r.$o); }
  return p;
}
export const viewAt = <T extends View>(C: ViewClass<T>, p: Ptr, i: number): T => new C(p.$m, p.$o + i * (C as any).$size);
export function viewArray(C: any, m: Mem, o: number, n: number): any[] { const out = new Array(n); for (let i = 0; i < n; i++) { const v = new C(m, o + i * C.$size); v.$arr = out; v.$idx = i; out[i] = v; } return out; }

// ---------------------------------------------------------------- structs as objects

/** Per field: name, C offset, storage code, array length (-1 when open-ended), class of elements. */
export type Layout = [string, number, string, number, (() => any)?][];
export type StructClass<T> = { new (): T; $size: number; $layout: Layout };

export class Struct {
  static $size = 0;
  static $layout: Layout = [];
  /** Set for elements of an array of structs. */
  declare $arr: this[];
  declare $idx: number;
  /** For an embedded list node: the struct it is part of. */
  declare $owner: any;
  /** Class of the entries, for the description of a hash table. */
  declare $entry: any;
  /** Bytes that follow or shadow this struct, for code that addresses it as char *. */
  declare $raw: Ptr;
  /** Their number, when it differs from the size of the struct. */
  declare $rawSize: number;
  $set(src: any): this {
    if (src === this) return this; const C = this.constructor as any;
    if (src.constructor === C || src instanceof C) this.$copy(src); else setLayouts(layoutsOf(C), this, src); return this;
  }
  /** The i-th struct counted from p. */
  static at(p: any, i: number): any { return elemAt(p, i); }
  /** Take over every field; each class has its own version. */
  $copy(_src: any): void {}
  /** Every field back to zero. */
  $clear(): void {}
  $clone(): this { return new (this.constructor as any)().$set(this); }
  /** memset(x, 0, n): fields that start behind n stay as they are. */
  $zero(n?: number): this {
    if (n === undefined || n >= (this.constructor as any).$size) { this.$clear(); return this; }
    const me = this as any, z: any = new (this.constructor as any)();
    for (const L of layoutsOf(this.constructor)) for (const f of L) {
      if (f[1] >= n) continue; const k = f[0], c = f[2], v = me[k];
      if (c === 'lazy') me['$' + k] = undefined;
      else if (c === 'obj') v.$zero(n - f[1]);
      else if (c === 'mem') fillAs(v, 'mem', 0, Math.min(n - f[1], v.constructor.$size));
      else if (c.endsWith('[]')) { if (v) zeroArr(v, c.slice(0, -2), Math.floor((n - f[1]) / elemSize(f)), z[k]); }
      else me[k] = z[k];
    }
    return this;
  }
}
export function zeroArr(a: any, code: string, n: number, z: any): void {
  if (a instanceof Ptr) { memset(a, 0, Math.min(n * (SIZES[code] ?? (a.constructor as any).$size ?? 1), a.$m.u8.length - a.$o)); return; }
  if (ArrayBuffer.isView(a)) { (a as any).fill(typeof (a as any)[0] === 'bigint' ? 0n : 0, 0, Math.min(n, (a as any).length)); return; }
  const len = Math.min(n, a.length ?? n); if (code.startsWith('ptr')) { for (let i = 0; i < len; i++) a[i] = null; return; }
  for (let i = 0; i < len; i++) { const v = a[i]; if (v instanceof Struct) v.$zero(); else if (ArrayBuffer.isView(v)) zeroArr(v, code, Infinity, null); else if (v instanceof View) fillAs(v, 'mem', 0, (v.constructor as any).$size); else if (Array.isArray(v)) zeroArr(v, code, v.length, z?.[i]); else a[i] = z && i < z.length ? z[i] : typeof v === 'bigint' ? 0n : typeof v === 'boolean' ? false : typeof v === 'number' ? 0 : null; }
}
function setLayouts(layouts: Layout[], me: any, src: any): void {
    for (const L of layouts) for (const f of L) {
      const n = f[0]; const v = src[n]; if (v === undefined && !(n in src)) continue; const c = f[2];
      if (c === 'mem' || c === 'obj') me[n].$set(v);
      else if (c === 'lazy') { if (src['$' + n] !== undefined) me[n].$set(src['$' + n]); else if (!(src instanceof Struct) && v) me[n].$set(v); }
      else if (c === 'arr[]') copyNested(me[n], v);
      else if (c.endsWith('[]')) { if (f[3] >= 0) setArr(me[n], v, f[3]); }
      else me[n] = v;
    }
}
/** Copy only the part of a struct that belongs to its parent C. */
export function assignAs(C: any, d: any, s: any): any {
  if (d === s) return d; if (d instanceof Ptr) { if (s instanceof Ptr) return memmove(d, s, C.$size); storeObj(d, s, C.$size); return d; }
  if (s instanceof Ptr) { loadObj(d, s, C.$size); return d; } if (s instanceof C && d instanceof C) C.prototype.$copy.call(d, s); else setLayouts(layoutsOf(C), d, s); return d;
}
export function copyBytes(u: Uint8Array, a: number, v: Uint8Array, b: number, n: number): void { if (n <= 64) for (const e = b + n; b < e; ) u[a++] = v[b++]; else u.set(v.subarray(b, b + n), a); }
/** A length or a hash value, on its way to or from a temporary file. */
export const word = (v: number): number[] => [v];
/** What copyAs() has to know about it. */
export const wordCode = (x: any, n: number): string => (n === 4 && Array.isArray(x) && (x as any).$code === undefined ? 'u32' : 'any');
/** Puts bytes, or numbers of 4 bytes, into the block that a temporary file is written from. False if copyAs() has to do it. */
export function putBlock(block: Ptr, at: number, x: any, n: number): boolean {
  const m = block.$m; if (m.refs !== null) return false;
  if (x instanceof Ptr) { copyBytes(m.u8, block.$o + at, x.$m.u8, x.$o, n); return true; }
  if (n !== 4 || !Array.isArray(x)) return false;
  m.dv.setUint32(block.$o + at, x[0], true); return true;
}
/** The other way round. */
export function takeBlock(block: Ptr, at: number, x: any, n: number): boolean {
  const m = block.$m, o = block.$o + at; if (m.refs !== null) return false;
  if (x instanceof Ptr) { copyBytes(x.$m.u8, x.$o, m.u8, o, n); return true; }
  if (n === 4 && Array.isArray(x)) { x[0] = (x as any).$code === 'i32' ? m.dv.getInt32(o, true) : m.dv.getUint32(o, true); return true; }
  if (x instanceof Uint32Array && n % 4 === 0) { for (let i = 0; i < n >> 2; i++) x[i] = m.dv.getUint32(o + i * 4, true); return true; }
  return false;
}
/** d = s for structs of n bytes without pointers. */
export function setPlain(d: any, s: any, n: number): any {
  if (d.$m === undefined || s.$m === undefined) return d.$set(s);
  const u: Uint8Array = d.$m.u8, v: Uint8Array = s.$m.u8; let a: number = d.$o, b: number = s.$o;
  if (n <= 64) for (const e = b + n; b < e; ) u[a++] = v[b++]; else u.set(v.subarray(b, b + n), a);
  return d;
}
/** The pointer field that C keeps at this offset. */
export function textFieldAt(x: any, off: number): any { for (const l of layoutsOf(x.constructor)) for (const f of l) if (f[1] === off && f[2] === 'ptr') return new NamedRef(x, f[0], 'ptr'); throw new Error(`no pointer field at ${off}`); }
/** The struct that C keeps at this offset inside another one. */
export function memberAt(x: any, off: number): any { for (const l of layoutsOf(x.constructor)) for (const f of l) if (f[1] === off && /^(mem|obj)/.test(f[2])) return x[f[0]]; throw new Error(`no struct at ${off}`); }
/** A copy of the part of x that belongs to C. */
export function cloneAs(C: any, x: any): any { return C.alloc ? asView(C, memcpy(C.alloc(), x, C.$size)) : assignAs(C, new C(), x); }
function lastField(C: any): Layout[number] | undefined { const have = C.$tail; if (have !== undefined && have.C === C) return have.f; const L = layoutsOf(C); const f = L.length ? L[L.length - 1].at(-1) : undefined; C.$tail = { C, f }; return f; }
/** Layouts of a class and those it extends, kept with the class. */
function layoutsOf(C: any): Layout[] {
  const have = C.$all; if (have !== undefined && have.C === C) return have.l;
  const l: Layout[] = []; for (let c = C; c && c !== Struct; c = Object.getPrototypeOf(c)) if (Object.hasOwn(c, '$layout')) l.unshift(c.$layout); C.$all = { C, l }; return l;
}
const sizedUnder = new WeakMap<any, Map<number, any>>();
/** The C size of a struct. A struct that begins with another one is remembered, for allocations of the first one with this size. */
export function sizeof(C: { $size: number }): number {
  const c = C as any; if (c.$self !== C) { c.$self = C; const up = parentOf(C); c.$up = up === Struct || up === View || !up.$size ? null : up; }
  const up = c.$up; if (up !== null && up.$last !== C) { up.$last = C; let m = sizedUnder.get(up); if (m === undefined) sizedUnder.set(up, m = new Map()); m.set(c.$size, C); }
  return c.$size;
}

/** A struct initializer. */
export function struct<T>(C: new (...a: any[]) => T, fields: any): T { const s = (C as any).alloc ? (C as any).alloc() : new C(); return fill(s, fields); }
export function fill(s: any, fields: any): any {
  for (const k in fields) {
    const v = fields[k]; const cur = s[k];
    if (v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype && cur) fill(cur, v);
    else if (cur !== null && typeof cur === 'object' && (Array.isArray(cur) || ArrayBuffer.isView(cur) || (cur instanceof Ptr && v instanceof Ptr && !(cur instanceof View)))) s[k] = v;
    else s[k] = v;
  }
  return s;
}
export function structArray<T>(C: new (...a: any[]) => T, n: number, items: any[]): any { return structArray0(C, n, items); }
function structArray0(C: any, n: number, items: any[]): any {
  if (C.alloc) { const a = C.array(Math.max(n, items.length)); items.forEach((x, i) => (x instanceof View ? viewAt(C, a, i).$set(x) : fill(viewAt(C, a, i), x))); return a; }
  const a = allocArray(C, Math.max(n, items.length)); items.forEach((x, i) => (x instanceof Struct ? (a[i] as any).$set(x) : fill(a[i], x))); return a;
}

let shortC: any = null, shortTo = 0;
export function allocArray<T>(C: { new (): T }, n: number): T[] { if (C === shortC) { n = shortTo; shortC = null; } const a: any[] = new Array(n); for (let i = 0; i < n; i++) { const x: any = new C(); x.$arr = a; x.$idx = i; a[i] = x; } (a as any).$class = C; return a; }
/** n structs; the result points at the first. */
export function allocObjs<T>(C: { new (): T }, n: number): T { const a = allocArray(C, n); return n > 0 ? a[0] : beyond(a, 0); }
/** Struct number i of an array that grows by one. */
export function nextOf<T>(C: { new (): T }, first: T, i: number): T { const a = (first as any).$arr; if (i === a.length) { const x: any = new C(); x.$arr = a; x.$idx = i; a.push(x); } return a[i]; }
/** The one struct of a kind that a function fills and reads again before anybody else does. */
export function spareOf<T>(C: { alloc(): T }): T { return ((C as any).$spare ??= C.alloc()); }
export function linkAt(m: Mem, o: number): any { const l = m.links; return l === null ? null : l[o >> 3] ?? null; }
export function setLink(m: Mem, o: number, v: any): void { (m.links ??= new Array(m.u8.length >> 3))[o >> 3] = v; }
/** Puts structs into another order: place i gets what order[i] holds. Others may know the structs by their place. */
export function arrange(a: any[], from: number, order: number[]): void {
  for (let i = 0; i < order.length; i++) {
    if (order[i] === i) continue; const first = a[from + i].$clone();
    for (let at = i; ; ) { const j = order[at]; order[at] = at; if (j === i) { a[from + at].$set(first); break; } a[from + at].$set(a[from + j]); at = j; }
  }
}
/** Structs for a size in bytes: one with an open-ended array at its end, or several. */
export function allocOf<T>(C: new () => T, size: number): T {
  // a struct that needs only the first elements of its last member gets only those
  if (size < (C as any).$size) { const last = lastField(C); if (last !== undefined && last[2] === 'obj[]' && last[1] < size) { shortTo = Math.ceil((size - last[1]) / elemSize(last)); shortC = last[4]!(); } }
  const x: any = new C(); shortC = null; openEnd(x, C, size, true); if (size > (C as any).$size) x.$rawSize = size; return x;
}
/** Give the open-ended array at the end of a struct (or of its last member) its elements. A single struct may also have been given more of them than it declares. */
function openEnd(x: any, C: any, size: number, one = false): boolean {
  const last = lastField(C); if (last === undefined) return false;
  if (last[2] === 'obj') return openEnd(x[last[0]], last[4]!(), size - last[1], one);
  if (last[3] >= 0 && !(one && last[2].endsWith('[]') && size - last[1] >= (last[3] + 1) * elemSize(last))) return false;
  x[last[0]] = allocCode(last[2], Math.max(0, Math.floor((size - last[1]) / elemSize(last))), last[4]); return true;
}
/** The same when the size does not tell whether it is for n structs or for one with bytes behind it. */
export function allocSome<T>(C: new () => T, size: number): T {
  const D = sizedUnder.get(C)?.get(size); if (D !== undefined) return new D();
  if (size % (C as any).$size !== 0) return allocOf(C, size);
  const x: any = allocObjs(C, size / (C as any).$size); openEnd(x, C, size); if (size > (C as any).$size) x.$rawSize = size; return x;
}
function elemSize(f: Layout[number]): number { const c = f[2].slice(0, -2); return c === 'obj' ? f[4]!().$size : c === 'mem' ? (f[4] ? f[4]().$size : 1) : SIZES[c] ?? 8; }
function allocCode(code: string, n: number, cl?: () => any): any { const c = code.slice(0, -2); if (c === 'obj') return allocArray(cl!(), n); if (c === 'mem') return cl ? cl().array(n) : newBytes(n); return allocArr(c, n, true); }

export const SIZES: Record<string, number> = { i8: 1, u8: 1, bool: 1, i16: 2, u16: 2, i32: 4, u32: 4, e32: 4, f32: 4, i64: 8, u64: 8, n64: 8, un64: 8, f64: 8, datum: 8, ptr: 8, i128: 16 };
export function newArray<T>(n: number, v: T): T[] { const a: T[] = new Array(n); for (let i = 0; i < n; i++) a[i] = v; return a; }
export function newArrays<T>(n: number, f: () => T): T[] { const a: T[] = new Array(n); for (let i = 0; i < n; i++) a[i] = f(); return a; }
const ROOM = 32768; let shelf = new ArrayBuffer(ROOM), taken = 0;
/** n zeros. A typed array of more than 64 bytes would get a buffer of its own, which takes V8 fifty times as long as a part of one that is there. */
export function numbers<T>(C: { new (n: number): T; new (b: ArrayBuffer, o: number, n: number): T; BYTES_PER_ELEMENT: number }, n: number): T {
  const size = n * C.BYTES_PER_ELEMENT; if (size <= 64 || size > ROOM / 4) return new C(n);
  if (taken + size > ROOM) { shelf = new ArrayBuffer(ROOM); taken = 0; } const a = new C(shelf, taken, n); taken = (taken + size + 7) & ~7; return a;
}
export function allocArr(code: string, size: number, isCount = false): any {
  const n = Math.ceil(size / (isCount ? 1 : SIZES[code] ?? 8));
  switch (code) {
    case 'i8': case 'u8': return newBytes(n);
    case 'i16': return numbers(Int16Array, n); case 'u16': return numbers(Uint16Array, n); case 'i32': case 'e32': return numbers(Int32Array, n); case 'u32': return numbers(Uint32Array, n);
    case 'i64': return numbers(BigInt64Array, n); case 'u64': return numbers(BigUint64Array, n); case 'f32': return numbers(Float32Array, n); case 'f64': return numbers(Float64Array, n);
    case 'bool': return newArray(n, false); case 'n64': case 'un64': case 'datum': return newArray(n, 0); case 'i128': return newArray(n, 0n);
    default: return newArray(n, null);
  }
}
export function reallocArr(p: any, code: string, size: number): any {
  const n = Math.floor(size / (SIZES[code] ?? 8)); if (p === null) return allocArr(code, size);
  if (ArrayBuffer.isView(p)) { const q: any = allocArr(code, size); q.set((p as any).subarray(0, Math.min(n, (p as any).length))); return q; }
  if (p instanceof Slice) p = p.$a.slice(p.$i); const z = code === 'bool' ? false : code === 'n64' || code === 'un64' || code === 'datum' ? 0 : null; while (p.length < n) p.push(z); p.length = n; return p;
}
/** A large constant table, unpacked when first used. */
class Packed { code: string; n: number; text: string; table: any = null; constructor(code: string, n: number, text: string) { this.code = code; this.n = n; this.text = text; } }
export function packed(code: string, n: number, text: string): any { return new Packed(code, n, text); }
export function unpack(x: any): any {
  if (!(x instanceof Packed)) return x; if (x.table !== null) return x.table;
  const out = numberTable(x.code, x.n, x.text); x.text = ''; return (x.table = out);
}
/** Call f with n numbers written as text: runs of equal steps, each number in digits of five bits. */
function readNumbers(t: string, n: number, f: (i: number, v: number) => void): void {
  let p = 0, at = 0, v = 0;
  const next = (): number => { let r = 0, m = 1; for (;;) { const c = t.charCodeAt(p++); const d = c >= 97 ? c - 71 : c >= 65 && c <= 90 ? c - 65 : c >= 48 && c <= 57 ? c + 4 : c === 45 ? 62 : 63; r += (d & 31) * m; if (d < 32) return r; m *= 32; } };
  while (at < n) { const k = next(); const z = Math.floor(k / 2); const d = z % 2 ? -(z + 1) / 2 : z / 2; for (let j = k % 2 ? next() + 2 : 1; j > 0; j--) f(at++, v += d); }
}
/** A constant array of numbers. */
export function numberTable(code: string, n: number, text: string): any { const out: any = allocArr(code, n, true); readNumbers(text, n, (i, v) => { out[i] = v; }); return out; }
/** A constant array of small structs, given field by field. */
export function structTable(C: any, n: number, fields: Record<string, string>): any {
  const a: any = C.array(n); for (const f in fields) { const s = new (C as any)(a.$m, a.$o); readNumbers(fields[f], n, (_i, v) => { s[f] = v; s.$o += C.$size; }); } return a;
}
/** Grow or shrink an allocation of structs. */
/** Room for what the caller keeps behind a struct. */
function regrow(p: any, size: number): void {
  const old: Ptr | undefined = p.$raw; p.$rawSize = size; if (old === undefined) return;
  const q = newBytes(size); memcpy(q, old, Math.min(size, old.$m.u8.length - old.$o)); p.$raw = q; setObj(q, p);
}
export function reallocOf(p: any, C: any, size: number): any {
  if (p === null) return C.alloc ? C.alloc(size) : allocOf(C, size);
  if (p instanceof Ptr) { const q = newBytes(size); const room = p.$m.u8.length - p.$o; memcpy(q, p, Math.min(size, room)); return new C(q.$m, q.$o); }
  const L = layoutsOf(C); const last = L.at(-1)!.at(-1)!;
  if (last[3] < 0) { const n = Math.floor((size - last[1]) / elemSize(last)); const old = p[last[0]] ?? []; const now = allocCode(last[2], n, last[4]); if (last[2] === 'obj[]') for (let i = 0; i < Math.min(n, old.length); i++) { now[i] = old[i]; old[i].$arr = now; } else if (now instanceof Ptr) { if (old instanceof Ptr) memcpy(now, old, Math.min(n, old.$m.u8.length - old.$o)); } else for (let i = 0; i < Math.min(n, old.length); i++) now[i] = old[i]; p[last[0]] = now; regrow(p, size); return p; }
  const n = Math.floor(size / C.$size); if (!p.$arr) { p.$arr = [p]; p.$idx = 0; } const a = p.$arr; while (a.length < n) { const x: any = new C(); x.$arr = a; x.$idx = a.length; a.push(x); } a.length = Math.max(n, 1); return p;
}

function beyond(a: any[], i: number): any { const x: any = Object.create(Struct.prototype); x.$arr = a; x.$idx = i; return x; }
/** &p[i] for a pointer to structs. */
export function elemAt<T>(p: T, i: number): T {
  const q = p as any; if (q instanceof Ptr) return viewAt(q.constructor as any, q, i) as any;
  const a = q.$arr; if (a === undefined) { if (i === 0) return p; const size = q.constructor.$size; if (q.$rawSize >= i * size || (q.$raw !== undefined && q.$raw.$m.u8.length >= q.$raw.$o + (i + 1) * size)) return asObj(q.constructor, rawOf(q).$add(i * size)); q.$arr = [q]; q.$idx = 0; return beyond(q.$arr, i); }
  return a[q.$idx + i] ?? (a.$lazy === undefined ? beyond(a, q.$idx + i) : nextOf(a.$lazy, a[0], q.$idx + i));
}
/** Room for many structs of which few get used: each one is made when somebody asks for it, one after the other. */
export function lazyObjs<T>(C: { new (): T }, first: number = 1): T { const a = allocArray(C, first); (a as any).$lazy = C; return a[0]; }
/** Gives structs other places in their array: place i gets what order[i] names, the rest stays behind these. The result is the new first one. */
export function reorder<T>(first: T, n: number, order: number[]): T {
  const a: any[] = (first as any).$arr, from: number = (first as any).$idx, old = a.slice(from, from + n); let at = from;
  const put = (x: any): void => { a[at] = x; x.$idx = at++; };
  for (const i of order) { put(old[i]); old[i] = null; }
  if (order.length < n) for (const x of old) if (x !== null) put(x);
  return a[from];
}
export const indexOf = (p: any): number => (p === null ? 0 : p instanceof Ptr ? p.$o / (p.constructor as any).$size : p.$idx ?? 0);
/** Where one struct lies relative to another; NaN when they belong to different arrays, so that every comparison fails. */
export function ptrOrder(a: any, b: any): number { return a === b ? 0 : a?.$arr !== undefined && a.$arr === b?.$arr ? a.$idx - b.$idx : a instanceof Ptr && b instanceof Ptr && a.$m === b.$m ? a.$o - b.$o : a?.$raw !== undefined && b?.$raw !== undefined && a.$raw.$m === b.$raw.$m ? a.$raw.$o - b.$raw.$o : NaN; }
export const firstOf = <T>(a: T[]): T => (a === null ? null as any : a.length ? a[0] : beyond(a, 0));

/** makeNode: a new node with its tag set. */
export function makeNode<T>(C: { new (): T }, tag: number): T { const n: any = new C(); n.type = tag; return n; }

export const owned = <T extends Struct>(node: T, owner: any): T => { node.$owner = owner; return node; };
/** The struct that holds an embedded list node. */
export function containerOf(node: any, C: any, off: number): any {
  if (node === null) return null;
  if (node instanceof Ptr) return new C(node.$m, node.$o - off);
  if (node instanceof C) return node; if (node.$owner !== undefined) return node.$owner;
  throw new Error(`no owner known for a node of ${C.name}`);
}

// ---------------------------------------------------------------- objects at byte addresses

/** Functions that shared memory may point at; every process has the same list. */
export const sharedFunctions: any[] = [];
function setObj(p: Ptr, x: any): void { (p.$m.objs ??= new Map()).set(p.$o, x); }
/** The address of an object: bytes of its C size that stand for it. */
export function rawOf(x: any): Ptr { if (x === null) return null as any; if (x instanceof Ptr) return x; if (x.$raw === undefined) { x.$raw = newBytes(x.$rawSize ?? ((x.constructor as any).$size || 8)); setObj(x.$raw, x); } return x.$raw; }
/** The address i structs further on. */
export function rawAt(p: any, i: number): Ptr { return p.$arr === undefined ? rawOf(p).$add(i * p.constructor.$size) : rawOf(elemAt(p, i)); }
/** An object struct at a byte address: the one placed there before, or a new one. */
export function asObj(C: any, p: any): any { if (p === null || !(p instanceof Ptr)) return p; const have = p.$m.objs?.get(p.$o); if (have !== undefined) return have; const x: any = new C(); if (p.$m.u8.length - p.$o >= C.$size) loadObj(x, p, C.$size); x.$raw = p; setObj(p, x); return x; }
/** The segment all processes share. */
export let sharedMem: Mem | null = null;
export function setSharedMem(m: Mem): void { sharedMem = m; }
/** Pointers in shared memory that only mean something to this process, by the place they are stored at. */
const PRIVATE = 2 ** 52; const privateAt = new Map<number, any>();
export function getPtr(m: Mem, o: number, C: any): any {
  if (!m.shared) { const r = m.refs?.get(o); if (r !== undefined || sharedMem === null) return r ?? null; const at = m.getN64(o); if (at <= 0 || at >= sharedMem.u8.length) return null; return typeof C === 'string' ? arrIn(sharedMem, at, C, -1) : C === null ? new Ptr(sharedMem, at) : new C(sharedMem, at); }
  const at = m.getN64(o); if (at === 0) return null; if (at < 4096) return sharedFunctions[at - 1];
  if (at === PRIVATE) { const v = privateAt.get(o); if (v === undefined) throw new Error('pointer into the memory of another process'); return v; }
  if (typeof C === 'string') return sharedArray(m, at, C);
  return C === null ? new Ptr(m, at) : new C(m, at);
}
/** Arrays in shared memory that were looked at lately: V8 needs a while to make a typed array. */
const lately = new Map<number, any>(); let latelyIn: ArrayBufferLike | null = null; const CODE_NUMBER: Record<string, number> = { i16: 1, u16: 2, i32: 3, u32: 4, e32: 5, i64: 6, u64: 7 };
function sharedArray(m: Mem, at: number, code: string): any {
  const c = CODE_NUMBER[code]; if (c === undefined) return arrIn(m, at, code, -1); if (latelyIn !== m.buf || lately.size > 2000) { lately.clear(); latelyIn = m.buf; }
  const k = at * 8 + c; let a = lately.get(k); if (a === undefined) lately.set(k, (a = arrIn(m, at, code, -1))); return a;
}
export function setPtr(m: Mem, o: number, v: any): void {
  // private bytes that point into shared memory hold the position too, so they can be copied there
  if (!m.shared) { if (v === null) { m.refs?.delete(o); m.setN64(o, 0); } else { (m.refs ??= new Map()).set(o, v); if (v instanceof Ptr && v.$m.shared) m.setN64(o, v.$o); } return; }
  if (v === null) { m.setN64(o, 0); return; }
  if (v instanceof Ptr) { if (v.$m.buf !== m.buf) { privateAt.set(o, v); m.setN64(o, PRIVATE); } else m.setN64(o, v.$o); return; }
  if (ArrayBuffer.isView(v) && v.buffer === m.buf) { m.setN64(o, v.byteOffset); return; }
  if (typeof v === 'function') { const i = sharedFunctions.indexOf(v); if (i >= 0) { m.setN64(o, i + 1); return; } }
  privateAt.set(o, v); m.setN64(o, PRIVATE);
}

// ---------------------------------------------------------------- arrays and references

const CTOR: Record<string, any> = { i16: Int16Array, u16: Uint16Array, i32: Int32Array, u32: Uint32Array, e32: Int32Array, i64: BigInt64Array, u64: BigUint64Array, f32: Float32Array, f64: Float64Array };
/** n values of one type in byte memory. */
export function arrIn(m: Mem, o: number, code: string, n: number, P: any = null): any {
  const C = CTOR[code];
  if (C) { if (o % C.BYTES_PER_ELEMENT === 0) return new C(m.buf, o, n >= 0 ? n : Math.floor((m.buf.byteLength - o) / C.BYTES_PER_ELEMENT)); return bytesProxy(m, o, code); }
  if ((code === 'ptr' || code === 'datum') && !m.shared) { let a = m.refs?.get(o); if (!Array.isArray(a)) { a = new Array(Math.min(1024, Math.max(1, (m.u8.length - o) >> 3))).fill(null); (m.refs ??= new Map()).set(o, a); } return a; }
  return bytesProxy(m, o, code, P);
}
export const arrAt = (p: Ptr | null, code: string): any => (p === null ? null : arrIn(p.$m, p.$o, code, -1));
/** The number that a pointer points at. */
export const readI16 = (p: Ptr): number => p.$m.getI16(p.$o);
export const readU16 = (p: Ptr): number => p.$m.getU16(p.$o);
export const readI32 = (p: Ptr): number => p.$m.getI32(p.$o);
export const readU32 = (p: Ptr): number => p.$m.getU32(p.$o);
export const readUn64 = (p: Ptr): number => p.$m.getUn64(p.$o);
export const asArr = (x: any, code: string): any => (x instanceof Ptr && !(x instanceof BytesRef) ? arrAt(x, code) : x);
const cap = (c: string) => (c === 'e32' ? 'I32' : c === 'un64' ? 'Un64' : c[0].toUpperCase() + c.slice(1));
/** Values that are not aligned, or have no typed array: read and write one at a time. */
class Numbers extends Ptr { $c: string; $P: any; constructor(m: Mem, o: number, code: string, P: any) { super(m, o); this.$c = code; this.$P = P; } }
function bytesProxy(m: Mem, o: number, code: string, P: any = null): any {
  if (code === 'ptr') return new Proxy(new Numbers(m, o, code, P), {
    get(t: any, k) { const i = typeof k === 'string' ? Number(k) : NaN; return Number.isInteger(i) ? getPtr(m, o + i * 8, P) : t[k]; },
    set(_t, k, v) { setPtr(m, o + Number(k as string) * 8, v); return true; },
  });
  const g = 'get' + cap(code), s = 'set' + cap(code), size = SIZES[code];
  return new Proxy(new Numbers(m, o, code, P), {
    get(t: any, k) { const i = typeof k === 'string' ? Number(k) : NaN; return Number.isInteger(i) ? (m as any)[g](o + i * size) : t[k]; },
    set(_t, k, v) { (m as any)[s](o + Number(k as string) * size, v); return true; },
  });
}
/** An array of arrays over bytes. */
export function arrOfArr(p: Ptr, off: number, dims: number[], C: any): any[] {
  const out: any[] = []; const leaf = typeof C === 'string' ? SIZES[C] : C.$size; let step = leaf; for (let i = 1; i < dims.length; i++) step *= dims[i];
  for (let i = 0; i < dims[0]; i++) { const o = p.$o + off + i * step; out.push(dims.length > 2 ? arrOfArr(p, off + i * step, dims.slice(1), C) : typeof C === 'string' ? (C === 'i8' || C === 'u8' ? new Ptr(p.$m, o) : arrIn(p.$m, o, C, dims[1])) : new C(p.$m, o)); }
  return out;
}
export function copyNested(d: any, s: any): void { for (let i = 0; i < d.length; i++) { const v = d[i]; if (Array.isArray(v)) copyNested(v, s[i]); else if (ArrayBuffer.isView(v)) (v as any).set(s[i]); else if (v instanceof Struct) v.$set(s[i]); else d[i] = s[i]; } }
/** Part of a plain array, still pointing into it. */
export class Slice { $a: any; $i: number; constructor(a: any, i: number) { this.$a = a; this.$i = i; } }
const sliceHandler: ProxyHandler<Slice> = {
  get(t, k) { if (typeof k === 'string') { const i = Number(k); if (Number.isInteger(i)) return t.$a[t.$i + i]; if (k === 'length') return t.$a.length - t.$i; } return (t as any)[k]; },
  set(t, k, v) { t.$a[t.$i + Number(k as string)] = v; return true; },
};
export function subArr(a: any, i: number): any {
  if (i === 0 || a === null) return a;
  if (ArrayBuffer.isView(a)) { if (i < 0) return new (a.constructor as any)(a.buffer, a.byteOffset + i * (a as any).BYTES_PER_ELEMENT); return (a as any).subarray(i); }
  if (a instanceof Slice) return new Proxy(new Slice(a.$a, a.$i + i), sliceHandler);
  if (a instanceof Numbers || a instanceof BytesRef) return arrIn(a.$m, a.$o + i * SIZES[a.$c], a.$c, -1, (a as any).$P ?? null);
  if (a instanceof Ptr) { const C = a.constructor as any; return C.$size ? viewAt(C, a, i) : a.$add(i); }
  return new Proxy(new Slice(a, i), sliceHandler);
}
export function arrDiff(a: any, i: number, b: any, j: number): number {
  if (a === b) return i - j;
  if (ArrayBuffer.isView(a) && ArrayBuffer.isView(b)) return a.buffer !== b.buffer ? NaN : (a.byteOffset - b.byteOffset) / (a as any).BYTES_PER_ELEMENT + i - j;
  if (a instanceof Ptr && b instanceof Ptr) return a.$m !== b.$m ? NaN : (a.$o - b.$o) / (a instanceof Numbers || a instanceof BytesRef ? SIZES[a.$c] : (a.constructor as any).$size ?? 1) + i - j;
  if ((a instanceof Slice ? a.$a : a) !== (b instanceof Slice ? b.$a : b)) return NaN;
  const x = a instanceof Slice ? a.$i : 0, y = b instanceof Slice ? b.$i : 0; return x + i - y - j;
}
export function padArray(a: any, items: any[]): any { for (let i = 0; i < items.length; i++) a[i] = items[i]; return a; }
export function setArr(dst: any, src: any, n: number): void {
  if (dst === src) return;
  if (dst instanceof View || (dst instanceof Ptr && src instanceof Ptr)) { memmove(dst, src, n * (dst instanceof View ? (dst.constructor as any).$size : 1)); return; }
  if (n < 0) n = src.length; for (let i = 0; i < n && i < (src.length ?? n); i++) { if (dst[i] instanceof Struct) dst[i].$set(src[i]); else dst[i] = src[i]; }
}

/** Remember the C type of a pointer that is passed on as void *. */
export function typed(x: any, code: string): any { if (Array.isArray(x)) (x as any).$code = code; return x; }

/** &variable of a global */
export function globalRef(get: () => any, set: (v: any) => void, code?: string): any { return code === 'i8' || code === 'u8' ? byteRef(get, set) : new GlobalRef(get, set, code); }
class GlobalRef { $get: () => any; $setv: (v: any) => void; $code?: string; constructor(g: () => any, s: (v: any) => void, c?: string) { this.$get = g; this.$setv = s; this.$code = c; } get 0(): any { return this.$get(); } set 0(v: any) { this.$setv(v); } }
/** T **x used as void **: what is stored through it becomes a T again. */
export const viewRef = (r: any, C: any): any => new GlobalRef(() => r[0], (v) => { r[0] = asView(C, v); }, 'ptr');
export const arrRef = (r: any, code: string): any => new GlobalRef(() => r[0], (v) => { r[0] = asArr(v, code); }, 'ptr');
/** A pointer to 64-bit values kept as numbers, for code that wants bigint, and the reverse. */
export const asBigs = (r: any): any => (r === null || r instanceof Ptr ? r : new GlobalRef(() => BigInt(r[0]), (v) => { r[0] = Number(v); }, 'i64'));
export const asNumbers = (r: any): any => (r === null || r instanceof Ptr ? r : new GlobalRef(() => Number(r[0]), (v) => { r[0] = BigInt(v); }, 'n64'));
/** &object->field */
export class FieldRef { [i: number]: any; declare length: number; declare $s: any; get $code(): string { return ''; } get 0(): any { return undefined; } set 0(_v: any) {} }
/** &object->field for a field with a pointer of its own: from then on the value lives in this array. Reading p[0] of an array is much faster than an accessor. */
export function fieldBox(v: any, code: string): any { const a: any = [null]; a[0] = v; a.$code = code; return a; }
/** For a field that is only known by name; the modules have a class of their own for each field they point at. */
class NamedRef extends FieldRef { $f: string; $c: string; constructor(s: any, f: string, c: string) { super(); this.$s = s; this.$f = f; this.$c = c; } get $code(): string { return this.$c; } get 0(): any { return this.$s[this.$f]; } set 0(v: any) { this.$s[this.$f] = v; } }
export const fieldRef = (s: any, f: string, code: string): any => (code === 'i8' || code === 'u8' ? byteRef(() => s[f], (v) => { s[f] = v; }) : new NamedRef(s, f, code));
/** A char * to one variable: a byte pointer whose memory is that variable. */
function byteRef(get: () => number, set: (v: number) => void): Ptr { return new Ptr(new OneByte(get, set) as any, 0); }
class OneByte { get: () => number; set: (v: number) => void; shared = false; refs: any = null; ctx: any = null; constructor(get: () => number, set: (v: number) => void) { this.get = get; this.set = set; } get i8(): any { return new OneSigned(this); } get u8(): any { return new OneUnsigned(this); } get buf(): any { return this; } }
class OneSigned { $b: OneByte; constructor(b: OneByte) { this.$b = b; } get 0(): number { return (this.$b.get() << 24) >> 24; } set 0(v: number) { this.$b.set((v << 24) >> 24); } }
class OneUnsigned { $b: OneByte; constructor(b: OneByte) { this.$b = b; } get 0(): number { return this.$b.get() & 255; } set 0(v: number) { this.$b.set((v << 24) >> 24); } }
/** &view->field */
export class BytesRef extends Ptr { get $c(): string { return ''; } get 0(): any { return undefined; } set 0(_v: any) {} }
class I8Ref extends bare(BytesRef) { constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; } get $c(): string { return 'i8'; } get 0(): any { return this.$m.getI8(this.$o); } set 0(v: any) { this.$m.setI8(this.$o, v); } }
class U8Ref extends bare(BytesRef) { constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; } get $c(): string { return 'u8'; } get 0(): any { return this.$m.getU8(this.$o); } set 0(v: any) { this.$m.setU8(this.$o, v); } }
class I16Ref extends bare(BytesRef) { constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; } get $c(): string { return 'i16'; } get 0(): any { return this.$m.getI16(this.$o); } set 0(v: any) { this.$m.setI16(this.$o, v); } }
class U16Ref extends bare(BytesRef) { constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; } get $c(): string { return 'u16'; } get 0(): any { return this.$m.getU16(this.$o); } set 0(v: any) { this.$m.setU16(this.$o, v); } }
class I32Ref extends bare(BytesRef) { constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; } get $c(): string { return 'i32'; } get 0(): any { return this.$m.getI32(this.$o); } set 0(v: any) { this.$m.setI32(this.$o, v); } }
class U32Ref extends bare(BytesRef) { constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; } get $c(): string { return 'u32'; } get 0(): any { return this.$m.getU32(this.$o); } set 0(v: any) { this.$m.setU32(this.$o, v); } }
class I64Ref extends bare(BytesRef) { constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; } get $c(): string { return 'i64'; } get 0(): any { return this.$m.getI64(this.$o); } set 0(v: any) { this.$m.setI64(this.$o, v); } }
class U64Ref extends bare(BytesRef) { constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; } get $c(): string { return 'u64'; } get 0(): any { return this.$m.getU64(this.$o); } set 0(v: any) { this.$m.setU64(this.$o, v); } }
class N64Ref extends bare(BytesRef) { constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; } get $c(): string { return 'n64'; } get 0(): any { return this.$m.getN64(this.$o); } set 0(v: any) { this.$m.setN64(this.$o, v); } }
class Un64Ref extends bare(BytesRef) { constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; } get $c(): string { return 'un64'; } get 0(): any { return this.$m.getUn64(this.$o); } set 0(v: any) { this.$m.setUn64(this.$o, v); } }
class F32Ref extends bare(BytesRef) { constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; } get $c(): string { return 'f32'; } get 0(): any { return this.$m.getF32(this.$o); } set 0(v: any) { this.$m.setF32(this.$o, v); } }
class F64Ref extends bare(BytesRef) { constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; } get $c(): string { return 'f64'; } get 0(): any { return this.$m.getF64(this.$o); } set 0(v: any) { this.$m.setF64(this.$o, v); } }
class BoolRef extends bare(BytesRef) { constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; } get $c(): string { return 'bool'; } get 0(): any { return this.$m.getBool(this.$o); } set 0(v: any) { this.$m.setBool(this.$o, v); } }
function bytesRef(m: Mem, o: number, code: string): BytesRef {
  switch (code) {
    case 'i32': case 'e32': return new I32Ref(m, o); case 'u32': return new U32Ref(m, o); case 'i16': return new I16Ref(m, o); case 'u16': return new U16Ref(m, o); case 'bool': return new BoolRef(m, o); case 'n64': return new N64Ref(m, o); case 'un64': return new Un64Ref(m, o);
    case 'i64': return new I64Ref(m, o); case 'u64': return new U64Ref(m, o); case 'f64': return new F64Ref(m, o); case 'f32': return new F32Ref(m, o); case 'i8': return new I8Ref(m, o); case 'u8': return new U8Ref(m, o); default: throw new Error(`no reference to ${code}`);
  }
}
export function refAt(p: Ptr, off: number, code: string): any {
  if (code === 'ptr' || code === 'datum') { const m = p.$m, o = p.$o + off; return new GlobalRef(() => (code === 'datum' ? m.getI64(o) : getPtr(m, o, null)), (v) => (code === 'datum' ? storeDatum8(m, o, v) : setPtr(m, o, v)), code); }
  return bytesRef(p.$m, p.$o + off, code);
}
export const byteBox = (v: number): Ptr => { const p = newBytes(1); p.$m.u8[p.$o] = v; return p; };
export function scalarBox<T>(code: string, v: T): Arr<T> { if (code === 'n64' || code === 'un64') { const p = newBytes(8); const r = bytesRef(p.$m, p.$o, code); r[0] = v; return r as any; } const a = allocArr(code, 1, true); a[0] = v; return a; }
export const charArray = (s: string, n: number): Ptr => { const p = newBytes(Math.max(n, s.length + 1)); for (let i = 0; i < s.length; i++) p.$put(i, s.charCodeAt(i)); return p; };
export const byteArray = (v: number[], n: number): Ptr => { const p = newBytes(Math.max(n, v.length)); p.$m.u8.set(v, p.$o); return p; };

/** The bytes behind a pointer to numbers. For single variables this is a copy. */
/** Data for a WAL record. Small arrays are copied. */
export function recordData(x: any): Ptr { if (x instanceof Ptr) return x; if (ArrayBuffer.isView(x) && x.byteLength <= 64) { const p = newBytes(x.byteLength), u = new Uint8Array(x.buffer, x.byteOffset, x.byteLength); for (let i = 0; i < u.length; i++) p.$m.u8[p.$o + i] = u[i]; return p; } return toBytes(x); }
export function bytesOf(x: any, code: string): Ptr {
  if (x === null || x instanceof Ptr) return x;
  if (ArrayBuffer.isView(x)) return new Ptr(memFor(x.buffer), x.byteOffset);
  const size = SIZES[code] ?? 8; const n = x instanceof FieldRef || x instanceof GlobalRef ? 1 : x.length; const p = newBytes(n * size);
  if (code === 'ptr') return p;
  for (let i = 0; i < n; i++) putScalar(p.$m, p.$o + i * size, code, x[i]);
  return p;
}
/** A void * argument as bytes. Numbers and structs become a copy of their C bytes. */
export function toBytes(x: any): Ptr {
  if (x === null || x instanceof Ptr) return x; if (x instanceof Struct) { const n = (x.constructor as any).$size; const p = newBytes(n); storeObj(p, x, n); return p; }
  return bytesOf(x, codeOf(x, 'any'));
}
const memCache = new WeakMap<ArrayBufferLike, Mem>();
let lastBuffer: ArrayBufferLike | null = null, lastMem: Mem = null;
export function memFor(b: ArrayBufferLike): Mem { if (b === lastBuffer) return lastMem; let m = memCache.get(b); if (!m) memCache.set(b, (m = new Mem(b))); lastBuffer = b; return (lastMem = m); }
function putScalar(m: Mem, o: number, code: string, v: any): void { if (code === 'datum') storeDatum8(m, o, v); else if (code === 'i128') { m.setU64(o, BigInt.asUintN(64, v)); m.setI64(o + 8, v >> 64n); } else switch (code) {
  case 'i32': case 'e32': m.setI32(o, v); break; case 'u32': m.setU32(o, v); break; case 'i16': m.setI16(o, v); break; case 'u16': m.setU16(o, v); break; case 'bool': m.setBool(o, v); break; case 'u8': m.setU8(o, v); break; case 'i8': m.setI8(o, v); break;
  case 'n64': m.setN64(o, v); break; case 'un64': m.setUn64(o, v); break; case 'i64': m.setI64(o, v); break; case 'u64': m.setU64(o, v); break; case 'f64': m.setF64(o, v); break; case 'f32': m.setF32(o, v); break; default: (m as any)['set' + cap(code)](o, v);
} }
function takeScalar(m: Mem, o: number, code: string): any { if (code === 'datum') return m.getI64(o); if (code === 'i128') return (m.getI64(o + 8) << 64n) | m.getU64(o); switch (code) {
  case 'i32': case 'e32': return m.getI32(o); case 'u32': return m.getU32(o); case 'i16': return m.getI16(o); case 'u16': return m.getU16(o); case 'bool': return m.getBool(o); case 'u8': return m.getU8(o); case 'i8': return m.getI8(o); case 'n64': return m.getN64(o); case 'un64': return m.getUn64(o); case 'i64': return m.getI64(o); case 'u64': return m.getU64(o); case 'f64': return m.getF64(o); case 'f32': return m.getF32(o); default: return (m as any)['get' + cap(code)](o);
} }
/** Store one number at any address, and read it back. */
export function poke(p: Ptr, code: string, v: any): Ptr { const m = p.$m, o = p.$o; switch (code) { case 'u32': case 'i32': m.dv.setInt32(o, v, true); break; case 'u16': case 'i16': m.dv.setInt16(o, v, true); break; default: putScalar(m, o, code, v); } return p; }
export function peek(p: Ptr, code: string): any { const m = p.$m, o = p.$o; switch (code) { case 'u32': return m.dv.getUint32(o, true); case 'i32': return m.dv.getInt32(o, true); case 'u16': return m.dv.getUint16(o, true); case 'i16': return m.dv.getInt16(o, true); default: return takeScalar(m, o, code); } }
export function recast(x: any, code: string): any { return ArrayBuffer.isView(x) ? arrIn(memFor(x.buffer), x.byteOffset, code, -1) : x; }
/** Store an 8-byte Datum: bigint bits, or a float8 held as a number. */
export function storeDatum8(m: Mem, o: number, v: any): void { if (typeof v === 'bigint') m.setI64(o, BigInt.asIntN(64, v)); else if (typeof v === 'number') m.setF64(o, v); else if (m.shared) setPtr(m, o, v); else { (m.refs ??= new Map()).set(o, v); } }

// ---------------------------------------------------------------- memcpy and friends

export function memcpy(d: any, s: any, n: number): any { if (n > 0) { const u = d.$m.u8, v = s.$m.u8; let a = d.$o, b = s.$o; if (n < 48 && (u !== v || a < b || a >= b + n)) for (const e = b + n; b < e; ) u[a++] = v[b++]; else u.set(v.subarray(b, b + n), a); if (s.$m.refs !== null && !d.$m.shared) copyRefs(d, s, n); } return d; }
export const memmove = memcpy;
/** memcpy() of text or numbers, which hold no pointers. */
export function copyText(d: Ptr, s: Ptr, n: number): void { const u = d.$m.u8, v = s.$m.u8; let a = d.$o, b = s.$o; if (n < 48 && (u !== v || a < b || a >= b + n)) for (const e = b + n; b < e; ) u[a++] = v[b++]; else if (n > 0) u.set(v.subarray(b, b + n), a); }
function copyRefs(d: Ptr, s: Ptr, n: number): void {
  const r = s.$m.refs!, from = s.$o, move = d.$o - from; if (r.size === 0) return;
  const to = d.$m;
  if (r.size * 8 <= n) { for (const [o, v] of to.refs === r ? [...r] : r) if (o >= from && o < from + n) (to.refs ??= new Map()).set(o + move, v); return; }
  // pointers sit at multiples of 8, unless something was copied to an odd place
  if (move % 8 !== 0) oddRefs = true; const step = oddRefs ? 1 : 8;
  for (let o = oddRefs ? from : (from + 7) & ~7; o < from + n; o += step) { const v = r.get(o); if (v !== undefined) (to.refs ??= new Map()).set(o + move, v); }
}
let oddRefs = false;
export function memset(p: any, v: number, n: number): any { if (n > 0) { p.$m.u8.fill(v, p.$o, p.$o + n); const m = p.$m; if (m.refs !== null) forget(m.refs, p.$o, n); if (m.objs !== null) forget(m.objs, p.$o, n); } return p; }
/** The bytes at p are about to be read from outside: what pointed from them, or stood for them, is out of date. */
export function forgetObjects(p: Ptr, n: number): void { const m = p.$m; if (m.refs !== null) forget(m.refs, p.$o, n); if (m.objs !== null) forget(m.objs, p.$o, n); }
function forget(r: Map<number, any>, from: number, n: number): void { if (r.size === 0) return; if (r.size > n) { for (let o = from; o < from + n; o++) r.delete(o); } else for (const o of r.keys()) if (o >= from && o < from + n) r.delete(o); }
/** The length of a text up to a zero byte, where a C string ends. */
export function upToNul(p: Ptr, n: number): number { const u = p.$m.u8, o = p.$o; if (n > 64) { const at = u.subarray(o, o + n).indexOf(0); return at < 0 ? n : at; } for (let i = 0; i < n; i++) if (u[o + i] === 0) return i; return n; }
export function compareBytes(u: Uint8Array, i: number, v: Uint8Array, j: number, n: number): number { for (const e = i + n; i < e; i++, j++) { const d = u[i] - v[j]; if (d !== 0) return d; } return 0; }
export function memcmp(a: any, b: any, n: number): number { const u = a.$m.u8, v = b.$m.u8; let i = a.$o, j = b.$o; for (const e = i + n; i < e; i++, j++) { const d = u[i] - v[j]; if (d !== 0) return d; } return 0; }

/** Element type of a value whose C type is only void *. */
export function codeOf(x: any, c: string): string { if (c !== 'any') return c; if (x instanceof BytesRef || x instanceof Ptr) return 'mem'; if (x instanceof Struct) return 'obj'; if (x.$code !== undefined) return x.$code; if (x instanceof GlobalRef) return 'ptr'; if (ArrayBuffer.isView(x)) for (const k in CTOR) if (x instanceof CTOR[k]) return k; return typeof x[0] === 'boolean' ? 'bool' : 'ptr'; }
/** memcpy between two typed pointers. */
let keyBytes: Ptr | undefined;
/** The bytes that the fields of an object stand for, until the next call. */
export function objBytes(x: any, n: number): Ptr { if (keyBytes === undefined || keyBytes.$m.u8.length < n) keyBytes = newBytes(Math.max(n, 512)); return copyAs(keyBytes, 'mem', x, 'obj', n); }
/** memcpy() between places in two arrays of numbers. */
export function copyNumbers(d: any, i: number, s: any, j: number, code: string, bytes: number): any {
  if (!ArrayBuffer.isView(d) || !ArrayBuffer.isView(s) || d.constructor !== s.constructor) return copyAs(subArr(d, i), code, subArr(s, j), code, bytes);
  const n = bytes / (d as any).BYTES_PER_ELEMENT, a = d as any, b = s as any;
  if (n > 32) a.set(b.subarray(j, j + n), i); else if (i > j) for (let k = n - 1; k >= 0; k--) a[i + k] = b[j + k]; else for (let k = 0; k < n; k++) a[i + k] = b[j + k];
  return d;
}
export function copyAs(d: any, dc: string, s: any, sc: string, n: number): any {
  if (n <= 0) return d; dc = codeOf(d, dc); sc = codeOf(s, sc);
  if (d instanceof Ptr && dc !== 'mem') dc = 'mem'; if (s instanceof Ptr && sc !== 'mem') sc = 'mem';
  if (dc === 'mem' && sc === 'mem') return memcpy(d, s, n);
  if (dc === 'obj' && sc === 'obj') { const size = (d.constructor as any).$size || (s.constructor as any).$size; if (n < size) { copyPart(d, s, n); return d; } if (n > size && flexOf(d.constructor)) { copyFlex(d, s, n); return d; } const c = Math.floor(n / size); if (c === 1) d.$set(s); else if (indexOf(d) > indexOf(s)) for (let i = c - 1; i >= 0; i--) (elemAt(d, i) as any).$set(elemAt(s, i)); else for (let i = 0; i < c; i++) (elemAt(d, i) as any).$set(elemAt(s, i)); return d; }
  // several structs lie side by side; one with an open end takes all
  if (dc === 'obj') { const size = (d.constructor as any).$size; if (n >= 2 * size && !flexOf(d.constructor)) for (let i = 0; i < Math.floor(n / size); i++) loadObj(elemAt(d, i), s.$add(i * size), size); else loadObj(d, s, n); return d; }
  if (sc === 'obj') { const size = (s.constructor as any).$size; if (n >= 2 * size && !flexOf(s.constructor)) for (let i = 0; i < Math.floor(n / size); i++) storeObj(d.$add(i * size), elemAt(s, i), size); else storeObj(d, s, n); return d; }
  if (dc === 'mem') { const size = SIZES[sc] ?? 8; if (sc === 'ptr') { (d.$m.refs ??= new Map()).set(d.$o, s[0]); return d; } if (n < size) { const t = newBytes(size); putScalar(t.$m, t.$o, sc, s[0]); return memcpy(d, t, n); } for (let i = 0; i < n / size; i++) putScalar(d.$m, d.$o + i * size, sc, s[i]); return d; }
  if (sc === 'mem') { const size = SIZES[dc] ?? 8; if (dc === 'ptr') { d[0] = s.$m.refs?.get(s.$o) ?? null; return d; } if (n < size) { const t = newBytes(size); memcpy(t, s, n); d[0] = takeScalar(t.$m, t.$o, dc); return d; } for (let i = 0; i < Math.floor(n / size); i++) d[i] = takeScalar(s.$m, s.$o + i * size, dc); return d; }
  const c = Math.floor(n / (SIZES[dc] ?? 8));
  if (dc !== sc && (SIZES[dc] ?? 8) === (SIZES[sc] ?? 8) && (dc[0] === 'f') !== (sc[0] === 'f') && dc !== 'datum' && sc !== 'datum') { const t = newBytes(8); for (let i = 0; i < c; i++) { putScalar(t.$m, t.$o, sc, s[i]); d[i] = takeScalar(t.$m, t.$o, dc); } return d; }
  if (arrDiff(d, 0, s, 0) > 0) for (let i = c - 1; i >= 0; i--) d[i] = s[i]; else for (let i = 0; i < c; i++) d[i] = s[i];
  return d;
}
/** The open-ended array at the end of a struct. */
const flexOf = (C: any): Layout[number] | null => { const l = layoutsOf(C).at(-1)?.at(-1); return l && l[3] < 0 ? l : null; };
/** A struct with what follows it. */
function copyFlex(d: any, s: any, n: number): void {
  d.$set(s); const f = flexOf(d.constructor)!, size = elemSize(f), a = d[f[0]], b = s[f[0]]; if (a === null || b === null) return;
  const c = Math.min(Math.floor((n - f[1]) / size), a instanceof Ptr ? n : a.length, b instanceof Ptr ? n : b.length); setArr(a, b, c);
  const from = f[1] + c * size; if (n > from && s.$raw !== undefined && d.$rawSize !== undefined) memcpy(rawOf(d).$add(from), s.$raw.$add(from), n - from);
}
function copyPart(d: any, s: any, n: number): void { for (const L of layoutsOf(d.constructor)) for (const f of L) if (f[1] < n) { if (f[2] === 'mem' || f[2] === 'obj') d[f[0]].$set(s[f[0]]); else d[f[0]] = s[f[0]]; } }
/** An object struct to its C bytes and back, for structs written to files. */
export function storeObj(p: Ptr, x: any, n: number): void {
  for (const L of layoutsOf(x.constructor)) for (const f of L) { if (f[1] >= n) continue; const o = p.$o + f[1]; const c = f[2]; const v = c === 'lazy' ? null : x[f[0]]; if (c === 'mem') memcpy(new Ptr(p.$m, o), v, f[4] ? f[4]().$size : (v.constructor as any).$size ?? 0); else if (c === 'obj') storeObj(new Ptr(p.$m, o), v, n - f[1]); else if (c === 'arr[]') { const [dims, C] = f[4]!() as any; copyNested(arrOfArr(p, f[1], dims, C), v); } else if (c === 'mem[]') memcpy(new Ptr(p.$m, o), v, f[3] * (f[4] ? f[4]().$size : 1)); else if (c === 'ptr') { if (v !== null) (p.$m.refs ??= new Map()).set(o, v); else p.$m.refs?.delete(o); } else if (c === 'lazy') { const u = x['$' + f[0]]; if (u !== undefined) (p.$m.refs ??= new Map()).set(o, u); } else if (c.endsWith('[]')) { const e = c.slice(0, -2); for (let i = 0; i < f[3]; i++) if (e === 'obj') storeObj(new Ptr(p.$m, o + i * f[4]!().$size), v[i], n); else if (e !== 'ptr') putScalar(p.$m, o + i * SIZES[e], e, v[i]); } else putScalar(p.$m, o, c, v); }
}
export function loadObj(x: any, p: Ptr, n: number): void {
  for (const L of layoutsOf(x.constructor)) for (const f of L) { if (f[1] >= n) continue; const o = p.$o + f[1]; const c = f[2]; const k = f[0]; if (c === 'mem') memcpy(x[k], new Ptr(p.$m, o), (x[k].constructor as any).$size); else if (c === 'obj') loadObj(x[k], new Ptr(p.$m, o), n - f[1]); else if (c === 'arr[]') { const [dims, C] = f[4]!() as any; copyNested(x[k], arrOfArr(p, f[1], dims, C)); } else if (c === 'mem[]') memcpy(x[k], new Ptr(p.$m, o), f[3] * (f[4] ? f[4]().$size : 1)); else if (c === 'ptr') x[k] = p.$m.refs?.get(o) ?? null; else if (c === 'lazy') { const u = p.$m.refs?.get(o); if (u instanceof Struct) x[k] = u; } else if (c.endsWith('[]')) { const e = c.slice(0, -2); for (let i = 0; i < f[3]; i++) if (e === 'obj') loadObj(x[k][i], new Ptr(p.$m, o + i * f[4]!().$size), n); else if (e !== 'ptr') x[k][i] = takeScalar(p.$m, o + i * SIZES[e], e); } else x[k] = takeScalar(p.$m, o, c); }
}
export function compareAs(a: any, ac: string, b: any, bc: string, n: number): number {
  ac = codeOf(a, ac); bc = codeOf(b, bc); const flat = (x: any, c: string): Ptr => { if (x instanceof Ptr) return x; const t = newBytes(n + 8); copyAs(t, 'mem', x, c, n); return t; }; return memcmp(flat(a, ac), flat(b, bc), n);
}
export function fillAs(p: any, code: string, v: number, n: number): any {
  code = codeOf(p, code); if (p instanceof Ptr) return memset(p, v, n);
  if (code === 'obj') { const size = (p.constructor as any).$size; const c = Math.max(1, Math.floor(n / size)); if (n < size) return p.$zero(n); for (let i = 0; i < c; i++) (elemAt(p, i) as any).$zero(); return p; }
  if (ArrayBuffer.isView(p)) { new Uint8Array(p.buffer, p.byteOffset, Math.min(n, p.byteLength)).fill(v); return p; }
  const c = Math.floor(n / (SIZES[code] ?? 8)); const z: any = code === 'bool' ? v !== 0 : code === 'n64' || code === 'un64' || code === 'datum' || SIZES[code] < 8 ? (v === 0 ? 0 : -1) : code === 'i64' || code === 'u64' || code === 'i128' ? BigInt(v) : null; for (let i = 0; i < c; i++) p[i] = z; return p;
}

// ---------------------------------------------------------------- integers

export const toInt8 = (x: number): number => (x << 24) >> 24;
export const toInt16 = (x: number): number => (x << 16) >> 16;
/** x & ~(to - 1) for sizes and WAL positions beyond 32 bits */
export const alignDown = (x: number, to: number): number => x - (x % to);
/** An unsigned 64-bit number read as signed: "no limit" becomes -1. */
export const signed64 = (x: number): number => (x < 9223372036854775808 ? x : x >= 18446744073709551615 ? -1 : x - 18446744073709551616);
const T32 = 4294967296;
export const and64 = (a: number, b: number): number => { if (a >= 0 && b >= 0 && a < T32 && b < T32) return (a & b) >>> 0; if (a < 0 || b < 0) return Number(BigInt.asUintN(64, BigInt(a)) & BigInt.asUintN(64, BigInt(b))); return ((Math.floor(a / T32) & Math.floor(b / T32)) >>> 0) * T32 + ((a & b) >>> 0); };
export const or64 = (a: number, b: number): number => { if (a >= 0 && b >= 0 && a < T32 && b < T32) return (a | b) >>> 0; return ((Math.floor(a / T32) | Math.floor(b / T32)) >>> 0) * T32 + ((a | b) >>> 0); };
export const xor64 = (a: number, b: number): number => { if (a >= 0 && b >= 0 && a < T32 && b < T32) return (a ^ b) >>> 0; return ((Math.floor(a / T32) ^ Math.floor(b / T32)) >>> 0) * T32 + ((a ^ b) >>> 0); };
export const shl64 = (a: number, n: number): number => a * 2 ** n;
export const shr64 = (a: number, n: number): number => Math.floor(a / 2 ** n);
export const isinf = (x: number): number => (x === Infinity ? 1 : x === -Infinity ? -1 : 0);
export const signbit = (x: number): number => (x < 0 || Object.is(x, -0) ? 1 : 0);
/** A Datum as the pointer it holds. */
export const datumPtr = (d: any): any => (d === 0 || d === 0n ? null : d);
/** A pointer as a number, for alignment tests and hashing. */
export const addrOf = (p: any): any => (p === null ? 0 : p instanceof Ptr ? p.$o : typeof p === 'object' ? idOf(p) : p);
const ids = new WeakMap<object, number>(); let nextId = 8;
function idOf(x: object): number { let i = ids.get(x); if (i === undefined) { i = nextId; nextId += 8; ids.set(x, i); } return i; }
/** p moved up or down to a multiple of n. */
export function alignPtr(p: any, n: number): any { if (p === null) return p; if (!(p instanceof Ptr)) throw new Error('only byte pointers can be aligned'); const o = p.$o + n - 1; return new Ptr(p.$m, o - (o % n)); }
export const alignPtrDown = (p: any, n: number): any => (p === null ? p : new Ptr(p.$m, p.$o - (p.$o % n)));
/** A number stored in a pointer variable. */
export const intPtr = (n: any): any => n;

// ---------------------------------------------------------------- variable arguments

export class VaList { args: any[]; i = 0; constructor(args: any[], i = 0) { this.args = args; this.i = i; } next(): any { return this.args[this.i++]; } copy(): VaList { return new VaList(this.args, this.i); } }

export function notPorted(name: string): never { throw new Error(`${name} is not ported yet`); }

/** First values that need the data of another module; they run once every module is there. */
const waiting: (() => void)[] = [];
export function onLoad(f: () => void): void { waiting.push(f); }
export function finishLoading(): void { for (const f of waiting.splice(0)) f(); }

import { Arr, Mem, Ptr, View, allocator, arrIn, asView, reserve, reserved, setArr } from '../runtime/c.ts';

export class pg_sha1_ctx extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get h(): pg_sha1_ctx_h { return new pg_sha1_ctx_h(this.$m, this.$o); }
  set h(v: pg_sha1_ctx_h) { this.h.$set(v); }
  get c(): pg_sha1_ctx_c { return new pg_sha1_ctx_c(this.$m, this.$o + 24); }
  set c(v: pg_sha1_ctx_c) { this.c.$set(v); }
  get m(): pg_sha1_ctx_m { return new pg_sha1_ctx_m(this.$m, this.$o + 32); }
  set m(v: pg_sha1_ctx_m) { this.m.$set(v); }
  get count(): number { return this.$m.getU8(this.$o + 96); }
  set count(v: number) { this.$m.setU8(this.$o + 96, v); }
  static of(p: any): pg_sha1_ctx { return p === null || p.constructor === pg_sha1_ctx ? p : p.$m !== undefined ? new pg_sha1_ctx(p.$m, p.$o) : asView(pg_sha1_ctx, p); }
  static at(p: Ptr, i: number): pg_sha1_ctx { return new pg_sha1_ctx(p.$m, p.$o + i * 104); }
  static from(p: Ptr, n: number): pg_sha1_ctx { return new pg_sha1_ctx(p.$m, p.$o + n); }
  static alloc(n: number = 104): pg_sha1_ctx { const o = reserve(n); return new pg_sha1_ctx(reserved, o); }
  static palloc(n: number = 104): pg_sha1_ctx { const o = allocator.take(allocator.current(), n); return new pg_sha1_ctx(reserved, o); }
  static $size = 104;
}

export class pg_sha1_ctx_h extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  b8$at(i: number): number { return this.$m.getU8(this.$o + i); }
  b8$put(i: number, v: number): number { this.$m.setU8(this.$o + i, v); return v; }
  get b8(): Ptr { return new Ptr(this.$m, this.$o); }
  set b8(v: Ptr) { setArr(this.b8, v, 20); }
  b32$at(i: number): number { return this.$m.getU32(this.$o + i * 4); }
  b32$put(i: number, v: number): number { this.$m.setU32(this.$o + i * 4, v); return v; }
  get b32(): Arr<number> { return arrIn(this.$m, this.$o, "u32", 5) as any; }
  set b32(v: Arr<number>) { setArr(this.b32, v, 5); }
  static of(p: any): pg_sha1_ctx_h { return p === null || p.constructor === pg_sha1_ctx_h ? p : p.$m !== undefined ? new pg_sha1_ctx_h(p.$m, p.$o) : asView(pg_sha1_ctx_h, p); }
  static at(p: Ptr, i: number): pg_sha1_ctx_h { return new pg_sha1_ctx_h(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): pg_sha1_ctx_h { return new pg_sha1_ctx_h(p.$m, p.$o + n); }
  static alloc(n: number = 20): pg_sha1_ctx_h { const o = reserve(n); return new pg_sha1_ctx_h(reserved, o); }
  static palloc(n: number = 20): pg_sha1_ctx_h { const o = allocator.take(allocator.current(), n); return new pg_sha1_ctx_h(reserved, o); }
  static $size = 20;
}

export class pg_sha1_ctx_c extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  b8$at(i: number): number { return this.$m.getU8(this.$o + i); }
  b8$put(i: number, v: number): number { this.$m.setU8(this.$o + i, v); return v; }
  get b8(): Ptr { return new Ptr(this.$m, this.$o); }
  set b8(v: Ptr) { setArr(this.b8, v, 8); }
  b64$at(i: number): bigint { return this.$m.getU64(this.$o + i * 8); }
  b64$put(i: number, v: bigint): bigint { this.$m.setU64(this.$o + i * 8, v); return v; }
  get b64(): Arr<bigint> { return arrIn(this.$m, this.$o, "u64", 1) as any; }
  set b64(v: Arr<bigint>) { setArr(this.b64, v, 1); }
  static of(p: any): pg_sha1_ctx_c { return p === null || p.constructor === pg_sha1_ctx_c ? p : p.$m !== undefined ? new pg_sha1_ctx_c(p.$m, p.$o) : asView(pg_sha1_ctx_c, p); }
  static at(p: Ptr, i: number): pg_sha1_ctx_c { return new pg_sha1_ctx_c(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): pg_sha1_ctx_c { return new pg_sha1_ctx_c(p.$m, p.$o + n); }
  static alloc(n: number = 8): pg_sha1_ctx_c { const o = reserve(n); return new pg_sha1_ctx_c(reserved, o); }
  static palloc(n: number = 8): pg_sha1_ctx_c { const o = allocator.take(allocator.current(), n); return new pg_sha1_ctx_c(reserved, o); }
  static $size = 8;
}

export class pg_sha1_ctx_m extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  b8$at(i: number): number { return this.$m.getU8(this.$o + i); }
  b8$put(i: number, v: number): number { this.$m.setU8(this.$o + i, v); return v; }
  get b8(): Ptr { return new Ptr(this.$m, this.$o); }
  set b8(v: Ptr) { setArr(this.b8, v, 64); }
  b32$at(i: number): number { return this.$m.getU32(this.$o + i * 4); }
  b32$put(i: number, v: number): number { this.$m.setU32(this.$o + i * 4, v); return v; }
  get b32(): Arr<number> { return arrIn(this.$m, this.$o, "u32", 16) as any; }
  set b32(v: Arr<number>) { setArr(this.b32, v, 16); }
  static of(p: any): pg_sha1_ctx_m { return p === null || p.constructor === pg_sha1_ctx_m ? p : p.$m !== undefined ? new pg_sha1_ctx_m(p.$m, p.$o) : asView(pg_sha1_ctx_m, p); }
  static at(p: Ptr, i: number): pg_sha1_ctx_m { return new pg_sha1_ctx_m(p.$m, p.$o + i * 64); }
  static from(p: Ptr, n: number): pg_sha1_ctx_m { return new pg_sha1_ctx_m(p.$m, p.$o + n); }
  static alloc(n: number = 64): pg_sha1_ctx_m { const o = reserve(n); return new pg_sha1_ctx_m(reserved, o); }
  static palloc(n: number = 64): pg_sha1_ctx_m { const o = allocator.take(allocator.current(), n); return new pg_sha1_ctx_m(reserved, o); }
  static $size = 64;
}

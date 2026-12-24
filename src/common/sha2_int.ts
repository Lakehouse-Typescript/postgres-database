import { Arr, Mem, Ptr, View, allocator, arrIn, asView, reserve, reserved, setArr } from '../runtime/c.ts';

export class pg_sha224_ctx extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  state$at(i: number): number { return this.$m.getU32(this.$o + i * 4); }
  state$put(i: number, v: number): number { this.$m.setU32(this.$o + i * 4, v); return v; }
  get state(): Arr<number> { return arrIn(this.$m, this.$o, "u32", 8) as any; }
  set state(v: Arr<number>) { setArr(this.state, v, 8); }
  get bitcount(): bigint { return this.$m.getU64(this.$o + 32); }
  set bitcount(v: bigint) { this.$m.setU64(this.$o + 32, v); }
  buffer$at(i: number): number { return this.$m.getU8(this.$o + 40 + i); }
  buffer$put(i: number, v: number): number { this.$m.setU8(this.$o + 40 + i, v); return v; }
  get buffer(): Ptr { return new Ptr(this.$m, this.$o + 40); }
  set buffer(v: Ptr) { setArr(this.buffer, v, 64); }
  static of(p: any): pg_sha224_ctx { return p === null || p.constructor === pg_sha224_ctx ? p : p.$m !== undefined ? new pg_sha224_ctx(p.$m, p.$o) : asView(pg_sha224_ctx, p); }
  static at(p: Ptr, i: number): pg_sha224_ctx { return new pg_sha224_ctx(p.$m, p.$o + i * 104); }
  static from(p: Ptr, n: number): pg_sha224_ctx { return new pg_sha224_ctx(p.$m, p.$o + n); }
  static alloc(n: number = 104): pg_sha224_ctx { const o = reserve(n); return new pg_sha224_ctx(reserved, o); }
  static palloc(n: number = 104): pg_sha224_ctx { const o = allocator.take(allocator.current(), n); return new pg_sha224_ctx(reserved, o); }
  static $size = 104;
}

export class pg_sha384_ctx extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  state$at(i: number): bigint { return this.$m.getU64(this.$o + i * 8); }
  state$put(i: number, v: bigint): bigint { this.$m.setU64(this.$o + i * 8, v); return v; }
  get state(): Arr<bigint> { return arrIn(this.$m, this.$o, "u64", 8) as any; }
  set state(v: Arr<bigint>) { setArr(this.state, v, 8); }
  bitcount$at(i: number): bigint { return this.$m.getU64(this.$o + 64 + i * 8); }
  bitcount$put(i: number, v: bigint): bigint { this.$m.setU64(this.$o + 64 + i * 8, v); return v; }
  get bitcount(): Arr<bigint> { return arrIn(this.$m, this.$o + 64, "u64", 2) as any; }
  set bitcount(v: Arr<bigint>) { setArr(this.bitcount, v, 2); }
  buffer$at(i: number): number { return this.$m.getU8(this.$o + 80 + i); }
  buffer$put(i: number, v: number): number { this.$m.setU8(this.$o + 80 + i, v); return v; }
  get buffer(): Ptr { return new Ptr(this.$m, this.$o + 80); }
  set buffer(v: Ptr) { setArr(this.buffer, v, 128); }
  static of(p: any): pg_sha384_ctx { return p === null || p.constructor === pg_sha384_ctx ? p : p.$m !== undefined ? new pg_sha384_ctx(p.$m, p.$o) : asView(pg_sha384_ctx, p); }
  static at(p: Ptr, i: number): pg_sha384_ctx { return new pg_sha384_ctx(p.$m, p.$o + i * 208); }
  static from(p: Ptr, n: number): pg_sha384_ctx { return new pg_sha384_ctx(p.$m, p.$o + n); }
  static alloc(n: number = 208): pg_sha384_ctx { const o = reserve(n); return new pg_sha384_ctx(reserved, o); }
  static palloc(n: number = 208): pg_sha384_ctx { const o = allocator.take(allocator.current(), n); return new pg_sha384_ctx(reserved, o); }
  static $size = 208;
}

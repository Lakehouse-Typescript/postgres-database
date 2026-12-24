import { Arr, Mem, Ptr, View, allocator, arrIn, asView, reserve, reserved, setArr } from '../runtime/c.ts';

export const MD5_BUFLEN = 64;

/** Context data for MD5 */
export class pg_md5_ctx extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get md5_st(): pg_md5_ctx_md5_st { return new pg_md5_ctx_md5_st(this.$m, this.$o); }
  set md5_st(v: pg_md5_ctx_md5_st) { this.md5_st.$set(v); }
  get md5_count(): pg_md5_ctx_md5_count { return new pg_md5_ctx_md5_count(this.$m, this.$o + 16); }
  set md5_count(v: pg_md5_ctx_md5_count) { this.md5_count.$set(v); }
  get md5_i(): number { return this.$m.getU32(this.$o + 24); }
  set md5_i(v: number) { this.$m.setU32(this.$o + 24, v); }
  md5_buf$at(i: number): number { return this.$m.getU8(this.$o + 28 + i); }
  md5_buf$put(i: number, v: number): number { this.$m.setU8(this.$o + 28 + i, v); return v; }
  get md5_buf(): Ptr { return new Ptr(this.$m, this.$o + 28); }
  set md5_buf(v: Ptr) { setArr(this.md5_buf, v, 64); }
  static of(p: any): pg_md5_ctx { return p === null || p.constructor === pg_md5_ctx ? p : p.$m !== undefined ? new pg_md5_ctx(p.$m, p.$o) : asView(pg_md5_ctx, p); }
  static at(p: Ptr, i: number): pg_md5_ctx { return new pg_md5_ctx(p.$m, p.$o + i * 96); }
  static from(p: Ptr, n: number): pg_md5_ctx { return new pg_md5_ctx(p.$m, p.$o + n); }
  static alloc(n: number = 96): pg_md5_ctx { const o = reserve(n); return new pg_md5_ctx(reserved, o); }
  static palloc(n: number = 96): pg_md5_ctx { const o = allocator.take(allocator.current(), n); return new pg_md5_ctx(reserved, o); }
  static $size = 96;
}

/** Context data for MD5 */
export class pg_md5_ctx_md5_st extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  md5_state32$at(i: number): number { return this.$m.getU32(this.$o + i * 4); }
  md5_state32$put(i: number, v: number): number { this.$m.setU32(this.$o + i * 4, v); return v; }
  get md5_state32(): Arr<number> { return arrIn(this.$m, this.$o, "u32", 4) as any; }
  set md5_state32(v: Arr<number>) { setArr(this.md5_state32, v, 4); }
  md5_state8$at(i: number): number { return this.$m.getU8(this.$o + i); }
  md5_state8$put(i: number, v: number): number { this.$m.setU8(this.$o + i, v); return v; }
  get md5_state8(): Ptr { return new Ptr(this.$m, this.$o); }
  set md5_state8(v: Ptr) { setArr(this.md5_state8, v, 16); }
  static of(p: any): pg_md5_ctx_md5_st { return p === null || p.constructor === pg_md5_ctx_md5_st ? p : p.$m !== undefined ? new pg_md5_ctx_md5_st(p.$m, p.$o) : asView(pg_md5_ctx_md5_st, p); }
  static at(p: Ptr, i: number): pg_md5_ctx_md5_st { return new pg_md5_ctx_md5_st(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): pg_md5_ctx_md5_st { return new pg_md5_ctx_md5_st(p.$m, p.$o + n); }
  static alloc(n: number = 16): pg_md5_ctx_md5_st { const o = reserve(n); return new pg_md5_ctx_md5_st(reserved, o); }
  static palloc(n: number = 16): pg_md5_ctx_md5_st { const o = allocator.take(allocator.current(), n); return new pg_md5_ctx_md5_st(reserved, o); }
  static $size = 16;
}

export class pg_md5_ctx_md5_count extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get md5_count64(): bigint { return this.$m.getU64(this.$o); }
  set md5_count64(v: bigint) { this.$m.setU64(this.$o, v); }
  md5_count8$at(i: number): number { return this.$m.getU8(this.$o + i); }
  md5_count8$put(i: number, v: number): number { this.$m.setU8(this.$o + i, v); return v; }
  get md5_count8(): Ptr { return new Ptr(this.$m, this.$o); }
  set md5_count8(v: Ptr) { setArr(this.md5_count8, v, 8); }
  static of(p: any): pg_md5_ctx_md5_count { return p === null || p.constructor === pg_md5_ctx_md5_count ? p : p.$m !== undefined ? new pg_md5_ctx_md5_count(p.$m, p.$o) : asView(pg_md5_ctx_md5_count, p); }
  static at(p: Ptr, i: number): pg_md5_ctx_md5_count { return new pg_md5_ctx_md5_count(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): pg_md5_ctx_md5_count { return new pg_md5_ctx_md5_count(p.$m, p.$o + n); }
  static alloc(n: number = 8): pg_md5_ctx_md5_count { const o = reserve(n); return new pg_md5_ctx_md5_count(reserved, o); }
  static palloc(n: number = 8): pg_md5_ctx_md5_count { const o = allocator.take(allocator.current(), n); return new pg_md5_ctx_md5_count(reserved, o); }
  static $size = 8;
}

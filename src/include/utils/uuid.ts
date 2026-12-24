import { Mem, Ptr, View, allocator, asView, reserve, reserved, setArr } from '../../runtime/c.ts';

export const UUID_LEN = 16;

export class pg_uuid_t extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  data$at(i: number): number { return this.$m.getU8(this.$o + i); }
  data$put(i: number, v: number): number { this.$m.setU8(this.$o + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o); }
  set data(v: Ptr) { setArr(this.data, v, 16); }
  static of(p: any): pg_uuid_t { return p === null || p.constructor === pg_uuid_t ? p : p.$m !== undefined ? new pg_uuid_t(p.$m, p.$o) : asView(pg_uuid_t, p); }
  static at(p: Ptr, i: number): pg_uuid_t { return new pg_uuid_t(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): pg_uuid_t { return new pg_uuid_t(p.$m, p.$o + n); }
  static alloc(n: number = 16): pg_uuid_t { const o = reserve(n); return new pg_uuid_t(reserved, o); }
  static palloc(n: number = 16): pg_uuid_t { const o = allocator.take(allocator.current(), n); return new pg_uuid_t(reserved, o); }
  static $size = 16;
}

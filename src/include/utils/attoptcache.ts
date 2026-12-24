import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';

/** Attribute options. */
export class AttributeOpts extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  get n_distinct(): number { return this.$m.getF64(this.$o + 8); }
  set n_distinct(v: number) { this.$m.setF64(this.$o + 8, v); }
  get n_distinct_inherited(): number { return this.$m.getF64(this.$o + 16); }
  set n_distinct_inherited(v: number) { this.$m.setF64(this.$o + 16, v); }
  static of(p: any): AttributeOpts { return p === null || p.constructor === AttributeOpts ? p : p.$m !== undefined ? new AttributeOpts(p.$m, p.$o) : asView(AttributeOpts, p); }
  static at(p: Ptr, i: number): AttributeOpts { return new AttributeOpts(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): AttributeOpts { return new AttributeOpts(p.$m, p.$o + n); }
  static alloc(n: number = 24): AttributeOpts { const o = reserve(n); return new AttributeOpts(reserved, o); }
  static palloc(n: number = 24): AttributeOpts { const o = allocator.take(allocator.current(), n); return new AttributeOpts(reserved, o); }
  static $size = 24;
}

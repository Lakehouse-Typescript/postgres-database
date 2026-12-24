import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

/**
 * Multiranges are varlena objects, so must meet the varlena convention that
 * the first int32 of the object contains the total object size in bytes.
 * Be sure to use VARSIZE() and SET_VARSIZE() to access it, though!
 */
export class MultirangeType extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  /** multirange type's own OID */
  get multirangetypid(): Oid { return this.$m.getU32(this.$o + 4); }
  set multirangetypid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** the number of ranges */
  get rangeCount(): number { return this.$m.getU32(this.$o + 8); }
  set rangeCount(v: number) { this.$m.setU32(this.$o + 8, v); }
  static of(p: any): MultirangeType { return p === null || p.constructor === MultirangeType ? p : p.$m !== undefined ? new MultirangeType(p.$m, p.$o) : asView(MultirangeType, p); }
  static at(p: Ptr, i: number): MultirangeType { return new MultirangeType(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): MultirangeType { return new MultirangeType(p.$m, p.$o + n); }
  static alloc(n: number = 12): MultirangeType { const o = reserve(n); return new MultirangeType(reserved, o); }
  static palloc(n: number = 12): MultirangeType { const o = allocator.take(allocator.current(), n); return new MultirangeType(reserved, o); }
  static $size = 12;
}

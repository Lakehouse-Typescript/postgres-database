import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';

export const LP_UNUSED = 0;

/**
 * A line pointer on a buffer page.  See buffer page definitions and comments
 * for an explanation of how line pointers are used.
 *
 * In some cases a line pointer is "in use" but does not have any associated
 * storage on the page.  By convention, lp_len == 0 in every line pointer
 * that does not have storage, independently of its lp_flags state.
 */
export class ItemIdData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** offset to tuple (from start of page) */
  get lp_off(): number { return (this.$m.getU32(this.$o) >>> 0) & 32767; }
  set lp_off(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 4294934528) | ((v & 32767) << 0)); }
  /** state of line pointer, see below */
  get lp_flags(): number { return (this.$m.getU32(this.$o) >>> 15) & 3; }
  set lp_flags(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 4294868991) | ((v & 3) << 15)); }
  /** byte length of tuple */
  get lp_len(): number { return (this.$m.getU32(this.$o) >>> 17) & 32767; }
  set lp_len(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 131071) | ((v & 32767) << 17)); }
  static of(p: any): ItemIdData { return p === null || p.constructor === ItemIdData ? p : p.$m !== undefined ? new ItemIdData(p.$m, p.$o) : asView(ItemIdData, p); }
  static at(p: Ptr, i: number): ItemIdData { return new ItemIdData(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): ItemIdData { return new ItemIdData(p.$m, p.$o + n); }
  static alloc(n: number = 4): ItemIdData { const o = reserve(n); return new ItemIdData(reserved, o); }
  static palloc(n: number = 4): ItemIdData { const o = allocator.take(allocator.current(), n); return new ItemIdData(reserved, o); }
  static $size = 4;
}

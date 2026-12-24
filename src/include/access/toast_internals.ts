import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';

/** The information at the start of the compressed toast data. */
export class toast_compress_header extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  get tcinfo(): number { return this.$m.getU32(this.$o + 4); }
  set tcinfo(v: number) { this.$m.setU32(this.$o + 4, v); }
  static of(p: any): toast_compress_header { return p === null || p.constructor === toast_compress_header ? p : p.$m !== undefined ? new toast_compress_header(p.$m, p.$o) : asView(toast_compress_header, p); }
  static at(p: Ptr, i: number): toast_compress_header { return new toast_compress_header(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): toast_compress_header { return new toast_compress_header(p.$m, p.$o + n); }
  static alloc(n: number = 8): toast_compress_header { const o = reserve(n); return new toast_compress_header(reserved, o); }
  static palloc(n: number = 8): toast_compress_header { const o = allocator.take(allocator.current(), n); return new toast_compress_header(reserved, o); }
  static $size = 8;
}

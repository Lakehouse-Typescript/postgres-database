import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../../../../runtime/c.ts';

export class Anon_sjis_map_1 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** SJIS UDC (NEC selection IBM kanji) */
  get nec(): number { return this.$m.getU16(this.$o); }
  set nec(v: number) { this.$m.setU16(this.$o, v); }
  /** SJIS UDC (IBM kanji) */
  get sjis(): number { return this.$m.getU16(this.$o + 2); }
  set sjis(v: number) { this.$m.setU16(this.$o + 2, v); }
  /** EUC_JP */
  get euc(): number { return this.$m.getI32(this.$o + 4); }
  set euc(v: number) { this.$m.setI32(this.$o + 4, v); }
  static of(p: any): Anon_sjis_map_1 { return p === null || p.constructor === Anon_sjis_map_1 ? p : p.$m !== undefined ? new Anon_sjis_map_1(p.$m, p.$o) : asView(Anon_sjis_map_1, p); }
  static at(p: Ptr, i: number): Anon_sjis_map_1 { return new Anon_sjis_map_1(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): Anon_sjis_map_1 { return new Anon_sjis_map_1(p.$m, p.$o + n); }
  static alloc(n: number = 8): Anon_sjis_map_1 { const o = reserve(n); return new Anon_sjis_map_1(reserved, o); }
  static palloc(n: number = 8): Anon_sjis_map_1 { const o = allocator.take(allocator.current(), n); return new Anon_sjis_map_1(reserved, o); }
  static $size = 8;
}

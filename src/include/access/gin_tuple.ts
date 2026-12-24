import { Mem, Ptr, View, allocator, asView, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { OffsetNumber } from '../storage/off.ts';

/**
 * Data for one key in a GIN index.  (This is not the permanent in-index
 * representation, but just a convenient format to use during the tuplesort
 * stage of building a new GIN index.)
 */
export class GinTuple extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** length of the whole tuple */
  get tuplen(): number { return this.$m.getI32(this.$o); }
  set tuplen(v: number) { this.$m.setI32(this.$o, v); }
  /** attnum of index key */
  get attrnum(): OffsetNumber { return this.$m.getU16(this.$o + 4); }
  set attrnum(v: OffsetNumber) { this.$m.setU16(this.$o + 4, v); }
  /** bytes in data for key value */
  get keylen(): number { return this.$m.getUn64(this.$o + 8); }
  set keylen(v: number) { this.$m.setUn64(this.$o + 8, v); }
  /** typlen for key */
  get typlen(): number { return this.$m.getI16(this.$o + 16); }
  set typlen(v: number) { this.$m.setI16(this.$o + 16, v); }
  /** typbyval for key */
  get typbyval(): boolean { return this.$m.getBool(this.$o + 18); }
  set typbyval(v: boolean) { this.$m.setBool(this.$o + 18, v); }
  /** category: normal or NULL? */
  get category(): number { return this.$m.getI8(this.$o + 19); }
  set category(v: number) { this.$m.setI8(this.$o + 19, v); }
  /** number of TIDs in the data */
  get nitems(): number { return this.$m.getI32(this.$o + 20); }
  set nitems(v: number) { this.$m.setI32(this.$o + 20, v); }
  data$at(i: number): number { return this.$m.getI8(this.$o + 24 + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + 24 + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o + 24); }
  set data(v: Ptr) { setArr(this.data, v, -1); }
  static of(p: any): GinTuple { return p === null || p.constructor === GinTuple ? p : p.$m !== undefined ? new GinTuple(p.$m, p.$o) : asView(GinTuple, p); }
  static at(p: Ptr, i: number): GinTuple { return new GinTuple(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): GinTuple { return new GinTuple(p.$m, p.$o + n); }
  static alloc(n: number = 24): GinTuple { const o = reserve(n); return new GinTuple(reserved, o); }
  static palloc(n: number = 24): GinTuple { const o = allocator.take(allocator.current(), n); return new GinTuple(reserved, o); }
  static $size = 24;
}

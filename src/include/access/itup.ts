import { ItemPointerData } from '../storage/itemptr.ts';
import { Mem, Ptr, View, allocator, asView, bare, reserve, reserved, setArr } from '../../runtime/c.ts';

export const INDEX_NULL_MASK = 32768;
export const INDEX_VAR_MASK = 16384;
export const INDEX_SIZE_MASK = 8191;
export const MaxIndexTuplesPerPage = 408;

export class IndexTupleData extends bare(ItemPointerData) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** various info about tuple */
  get t_info(): number { return this.$m.getU16(this.$o + 6); }
  set t_info(v: number) { this.$m.setU16(this.$o + 6, v); }
  static of(p: any): IndexTupleData { return p === null || p.constructor === IndexTupleData ? p : p.$m !== undefined ? new IndexTupleData(p.$m, p.$o) : asView(IndexTupleData, p); }
  static at(p: Ptr, i: number): IndexTupleData { return new IndexTupleData(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): IndexTupleData { return new IndexTupleData(p.$m, p.$o + n); }
  static alloc(n: number = 8): IndexTupleData { const o = reserve(n); return new IndexTupleData(reserved, o); }
  static palloc(n: number = 8): IndexTupleData { const o = allocator.take(allocator.current(), n); return new IndexTupleData(reserved, o); }
  static $size = 8;
}

export class IndexAttributeBitMapData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  bits$at(i: number): number { return this.$m.getU8(this.$o + i); }
  bits$put(i: number, v: number): number { this.$m.setU8(this.$o + i, v); return v; }
  get bits(): Ptr { return new Ptr(this.$m, this.$o); }
  set bits(v: Ptr) { setArr(this.bits, v, 4); }
  static of(p: any): IndexAttributeBitMapData { return p === null || p.constructor === IndexAttributeBitMapData ? p : p.$m !== undefined ? new IndexAttributeBitMapData(p.$m, p.$o) : asView(IndexAttributeBitMapData, p); }
  static at(p: Ptr, i: number): IndexAttributeBitMapData { return new IndexAttributeBitMapData(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): IndexAttributeBitMapData { return new IndexAttributeBitMapData(p.$m, p.$o + n); }
  static alloc(n: number = 4): IndexAttributeBitMapData { const o = reserve(n); return new IndexAttributeBitMapData(reserved, o); }
  static palloc(n: number = 4): IndexAttributeBitMapData { const o = allocator.take(allocator.current(), n); return new IndexAttributeBitMapData(reserved, o); }
  static $size = 4;
}

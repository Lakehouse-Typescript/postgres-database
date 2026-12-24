import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';

export const MaxBlockNumber = 4294967294;
export const InvalidBlockNumber = 4294967295;
export type BlockNumber = number;

/**
 * BlockId:
 *
 * this is a storage type for BlockNumber.  in other words, this type
 * is used for on-disk structures (e.g., in HeapTupleData) whereas
 * BlockNumber is the type on which calculations are performed (e.g.,
 * in access method code).
 *
 * there doesn't appear to be any reason to have separate types except
 * for the fact that BlockIds can be SHORTALIGN'd (and therefore any
 * structures that contains them, such as ItemPointerData, can also be
 * SHORTALIGN'd).  this is an important consideration for reducing the
 * space requirements of the line pointer (ItemIdData) array on each
 * page and the header of each heap or index tuple, so it doesn't seem
 * wise to change this without good reason.
 */
export class BlockIdData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get bi_hi(): number { return this.$m.getU16(this.$o); }
  set bi_hi(v: number) { this.$m.setU16(this.$o, v); }
  get bi_lo(): number { return this.$m.getU16(this.$o + 2); }
  set bi_lo(v: number) { this.$m.setU16(this.$o + 2, v); }
  static of(p: any): BlockIdData { return p === null || p.constructor === BlockIdData ? p : p.$m !== undefined ? new BlockIdData(p.$m, p.$o) : asView(BlockIdData, p); }
  static at(p: Ptr, i: number): BlockIdData { return new BlockIdData(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): BlockIdData { return new BlockIdData(p.$m, p.$o + n); }
  static alloc(n: number = 4): BlockIdData { const o = reserve(n); return new BlockIdData(reserved, o); }
  static palloc(n: number = 4): BlockIdData { const o = allocator.take(allocator.current(), n); return new BlockIdData(reserved, o); }
  static $size = 4;
}

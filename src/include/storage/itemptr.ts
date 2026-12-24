import { BlockIdData } from './block.ts';
import { Mem, Ptr, allocator, asView, bare, reserve, reserved } from '../../runtime/c.ts';
import type { OffsetNumber } from './off.ts';

export const VersionedDatumOffsetNumber = 65532;
export const MovedPartitionsOffsetNumber = 65533;
export const MovedPartitionsBlockNumber = 4294967295;
export const SpecTokenOffsetNumber = 65534;

/**
 * ItemPointer:
 *
 * This is a pointer to an item within a disk page of a known file
 * (for example, a cross-link from an index to its parent table).
 * ip_blkid tells us which block, ip_posid tells us which entry in
 * the linp (ItemIdData) array we want.
 *
 * Note: because there is an item pointer in each tuple header and index
 * tuple header on disk, it's very important not to waste space with
 * structure padding bytes.  The struct is designed to be six bytes long
 * (it contains three int16 fields) but a few compilers will pad it to
 * eight bytes unless coerced.  We apply appropriate persuasion where
 * possible.  If your compiler can't be made to play along, you'll waste
 * lots of space.
 */
export class ItemPointerData extends bare(BlockIdData) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get ip_posid(): OffsetNumber { return this.$m.getU16(this.$o + 4); }
  set ip_posid(v: OffsetNumber) { this.$m.setU16(this.$o + 4, v); }
  static of(p: any): ItemPointerData { return p === null || p.constructor === ItemPointerData ? p : p.$m !== undefined ? new ItemPointerData(p.$m, p.$o) : asView(ItemPointerData, p); }
  static at(p: Ptr, i: number): ItemPointerData { return new ItemPointerData(p.$m, p.$o + i * 6); }
  static from(p: Ptr, n: number): ItemPointerData { return new ItemPointerData(p.$m, p.$o + n); }
  static alloc(n: number = 6): ItemPointerData { const o = reserve(n); return new ItemPointerData(reserved, o); }
  static palloc(n: number = 6): ItemPointerData { const o = allocator.take(allocator.current(), n); return new ItemPointerData(reserved, o); }
  static $size = 6;
}

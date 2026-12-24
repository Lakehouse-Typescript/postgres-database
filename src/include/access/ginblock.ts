import { BlockIdData } from '../storage/block.ts';
import { ItemPointerData } from '../storage/itemptr.ts';
import { Mem, Ptr, View, allocator, asView, bare, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { OffsetNumber } from '../storage/off.ts';

export const GIN_INCOMPLETE_SPLIT = 64;
export const GIN_LEAF = 2;
export const GIN_COMPRESSED = 128;
export const GIN_CAT_NORM_KEY = 0;
export const GinDataPageMaxDataSize = 8152;
export const GIN_DATA = 1;
export const GinMaxItemSize = 2712;
export const GIN_ROOT_BLKNO = 1;
export const GIN_LIST = 16;
export const GinListPageSize = 8160;
export const GIN_METAPAGE_BLKNO = 0;
export const GIN_DELETED = 4;
export const GIN_CAT_NULL_ITEM = 3;
export const GIN_CAT_EMPTY_QUERY = -1;
export const GIN_CAT_EMPTY_ITEM = 2;
export const GIN_CAT_NULL_KEY = 1;
export const GIN_META = 8;
export const GIN_CURRENT_VERSION = 2;
export const GIN_LIST_FULLROW = 32;
export type GinNullCategory = number;

/**
 * Page opaque data in an inverted index page.
 *
 * Note: GIN does not include a page ID word as do the other index types.
 * This is OK because the opaque data is only 8 bytes and so can be reliably
 * distinguished by size.  Revisit this if the size ever increases.
 * Further note: as of 9.2, SP-GiST also uses 8-byte special space, as does
 * BRIN as of 9.5.  This is still OK, as long as GIN isn't using all of the
 * high-order bits in its flags word, because that way the flags word cannot
 * match the page IDs used by SP-GiST and BRIN.
 */
export class GinPageOpaqueData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** next page if any */
  get rightlink(): BlockNumber { return this.$m.getU32(this.$o); }
  set rightlink(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  get maxoff(): OffsetNumber { return this.$m.getU16(this.$o + 4); }
  set maxoff(v: OffsetNumber) { this.$m.setU16(this.$o + 4, v); }
  /** see bit definitions below */
  get flags(): number { return this.$m.getU16(this.$o + 6); }
  set flags(v: number) { this.$m.setU16(this.$o + 6, v); }
  static of(p: any): GinPageOpaqueData { return p === null || p.constructor === GinPageOpaqueData ? p : p.$m !== undefined ? new GinPageOpaqueData(p.$m, p.$o) : asView(GinPageOpaqueData, p); }
  static at(p: Ptr, i: number): GinPageOpaqueData { return new GinPageOpaqueData(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): GinPageOpaqueData { return new GinPageOpaqueData(p.$m, p.$o + n); }
  static alloc(n: number = 8): GinPageOpaqueData { const o = reserve(n); return new GinPageOpaqueData(reserved, o); }
  static palloc(n: number = 8): GinPageOpaqueData { const o = allocator.take(allocator.current(), n); return new GinPageOpaqueData(reserved, o); }
  static $size = 8;
}

export class GinMetaPageData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get head(): BlockNumber { return this.$m.getU32(this.$o); }
  set head(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  get tail(): BlockNumber { return this.$m.getU32(this.$o + 4); }
  set tail(v: BlockNumber) { this.$m.setU32(this.$o + 4, v); }
  get tailFreeSize(): number { return this.$m.getU32(this.$o + 8); }
  set tailFreeSize(v: number) { this.$m.setU32(this.$o + 8, v); }
  get nPendingPages(): BlockNumber { return this.$m.getU32(this.$o + 12); }
  set nPendingPages(v: BlockNumber) { this.$m.setU32(this.$o + 12, v); }
  get nPendingHeapTuples(): bigint { return this.$m.getI64(this.$o + 16); }
  set nPendingHeapTuples(v: bigint) { this.$m.setI64(this.$o + 16, v); }
  get nTotalPages(): BlockNumber { return this.$m.getU32(this.$o + 24); }
  set nTotalPages(v: BlockNumber) { this.$m.setU32(this.$o + 24, v); }
  get nEntryPages(): BlockNumber { return this.$m.getU32(this.$o + 28); }
  set nEntryPages(v: BlockNumber) { this.$m.setU32(this.$o + 28, v); }
  get nDataPages(): BlockNumber { return this.$m.getU32(this.$o + 32); }
  set nDataPages(v: BlockNumber) { this.$m.setU32(this.$o + 32, v); }
  get nEntries(): bigint { return this.$m.getI64(this.$o + 40); }
  set nEntries(v: bigint) { this.$m.setI64(this.$o + 40, v); }
  get ginVersion(): number { return this.$m.getI32(this.$o + 48); }
  set ginVersion(v: number) { this.$m.setI32(this.$o + 48, v); }
  static of(p: any): GinMetaPageData { return p === null || p.constructor === GinMetaPageData ? p : p.$m !== undefined ? new GinMetaPageData(p.$m, p.$o) : asView(GinMetaPageData, p); }
  static at(p: Ptr, i: number): GinMetaPageData { return new GinMetaPageData(p.$m, p.$o + i * 56); }
  static from(p: Ptr, n: number): GinMetaPageData { return new GinMetaPageData(p.$m, p.$o + n); }
  static alloc(n: number = 56): GinMetaPageData { const o = reserve(n); return new GinMetaPageData(reserved, o); }
  static palloc(n: number = 56): GinMetaPageData { const o = allocator.take(allocator.current(), n); return new GinMetaPageData(reserved, o); }
  static $size = 56;
}

/** Posting item in a non-leaf posting-tree page */
export class PostingItem extends bare(BlockIdData) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get key(): ItemPointerData { return new ItemPointerData(this.$m, this.$o + 4); }
  set key(v: ItemPointerData) { this.key.$set(v); }
  static of(p: any): PostingItem { return p === null || p.constructor === PostingItem ? p : p.$m !== undefined ? new PostingItem(p.$m, p.$o) : asView(PostingItem, p); }
  static at(p: Ptr, i: number): PostingItem { return new PostingItem(p.$m, p.$o + i * 10); }
  static from(p: Ptr, n: number): PostingItem { return new PostingItem(p.$m, p.$o + n); }
  static alloc(n: number = 10): PostingItem { const o = reserve(n); return new PostingItem(reserved, o); }
  static palloc(n: number = 10): PostingItem { const o = allocator.take(allocator.current(), n); return new PostingItem(reserved, o); }
  static $size = 10;
}

/**
 * A compressed posting list.
 *
 * Note: This requires 2-byte alignment.
 */
export class GinPostingList extends bare(ItemPointerData) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** number of bytes that follow */
  get nbytes(): number { return this.$m.getU16(this.$o + 6); }
  set nbytes(v: number) { this.$m.setU16(this.$o + 6, v); }
  /** varbyte encoded items */
  bytes$at(i: number): number { return this.$m.getU8(this.$o + 8 + i); }
  bytes$put(i: number, v: number): number { this.$m.setU8(this.$o + 8 + i, v); return v; }
  get bytes(): Ptr { return new Ptr(this.$m, this.$o + 8); }
  set bytes(v: Ptr) { setArr(this.bytes, v, -1); }
  static of(p: any): GinPostingList { return p === null || p.constructor === GinPostingList ? p : p.$m !== undefined ? new GinPostingList(p.$m, p.$o) : asView(GinPostingList, p); }
  static at(p: Ptr, i: number): GinPostingList { return new GinPostingList(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): GinPostingList { return new GinPostingList(p.$m, p.$o + n); }
  static alloc(n: number = 8): GinPostingList { const o = reserve(n); return new GinPostingList(reserved, o); }
  static palloc(n: number = 8): GinPostingList { const o = allocator.take(allocator.current(), n); return new GinPostingList(reserved, o); }
  static $size = 8;
}

import { ItemPointerData } from '../storage/itemptr.ts';
import { Arr, Mem, Ptr, View, allocator, arrIn, asView, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { BlockNumber } from '../storage/block.ts';

export const BRIN_CURRENT_VERSION = 1;
export const BRIN_METAPAGE_BLKNO = 0;
export const BRIN_EVACUATE_PAGE = 1;
export const BRIN_PAGETYPE_REGULAR = 61587;
export const BRIN_PAGETYPE_META = 61585;
export const BRIN_META_MAGIC = 2819661050;
export const BRIN_PAGETYPE_REVMAP = 61586;
export const REVMAP_PAGE_MAXITEMS = 1360;

/**
 * Special area of BRIN pages.
 *
 * We define it in this odd way so that it always occupies the last
 * MAXALIGN-sized element of each page.
 */
export class BrinSpecialSpace extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  vector$at(i: number): number { return this.$m.getU16(this.$o + i * 2); }
  vector$put(i: number, v: number): number { this.$m.setU16(this.$o + i * 2, v); return v; }
  get vector(): Arr<number> { return arrIn(this.$m, this.$o, "u16", 4) as any; }
  set vector(v: Arr<number>) { setArr(this.vector, v, 4); }
  static of(p: any): BrinSpecialSpace { return p === null || p.constructor === BrinSpecialSpace ? p : p.$m !== undefined ? new BrinSpecialSpace(p.$m, p.$o) : asView(BrinSpecialSpace, p); }
  static at(p: Ptr, i: number): BrinSpecialSpace { return new BrinSpecialSpace(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): BrinSpecialSpace { return new BrinSpecialSpace(p.$m, p.$o + n); }
  static alloc(n: number = 8): BrinSpecialSpace { const o = reserve(n); return new BrinSpecialSpace(reserved, o); }
  static palloc(n: number = 8): BrinSpecialSpace { const o = allocator.take(allocator.current(), n); return new BrinSpecialSpace(reserved, o); }
  static $size = 8;
}

/** Metapage definitions */
export class BrinMetaPageData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get brinMagic(): number { return this.$m.getU32(this.$o); }
  set brinMagic(v: number) { this.$m.setU32(this.$o, v); }
  get brinVersion(): number { return this.$m.getU32(this.$o + 4); }
  set brinVersion(v: number) { this.$m.setU32(this.$o + 4, v); }
  get pagesPerRange(): BlockNumber { return this.$m.getU32(this.$o + 8); }
  set pagesPerRange(v: BlockNumber) { this.$m.setU32(this.$o + 8, v); }
  get lastRevmapPage(): BlockNumber { return this.$m.getU32(this.$o + 12); }
  set lastRevmapPage(v: BlockNumber) { this.$m.setU32(this.$o + 12, v); }
  static of(p: any): BrinMetaPageData { return p === null || p.constructor === BrinMetaPageData ? p : p.$m !== undefined ? new BrinMetaPageData(p.$m, p.$o) : asView(BrinMetaPageData, p); }
  static at(p: Ptr, i: number): BrinMetaPageData { return new BrinMetaPageData(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): BrinMetaPageData { return new BrinMetaPageData(p.$m, p.$o + n); }
  static alloc(n: number = 16): BrinMetaPageData { const o = reserve(n); return new BrinMetaPageData(reserved, o); }
  static palloc(n: number = 16): BrinMetaPageData { const o = allocator.take(allocator.current(), n); return new BrinMetaPageData(reserved, o); }
  static $size = 16;
}

/** Definitions for revmap pages */
export class RevmapContents extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get rm_tids(): ItemPointerData { return new ItemPointerData(this.$m, this.$o); }
  set rm_tids(v: ItemPointerData) { setArr(this.rm_tids, v, 1); }
  static of(p: any): RevmapContents { return p === null || p.constructor === RevmapContents ? p : p.$m !== undefined ? new RevmapContents(p.$m, p.$o) : asView(RevmapContents, p); }
  static at(p: Ptr, i: number): RevmapContents { return new RevmapContents(p.$m, p.$o + i * 6); }
  static from(p: Ptr, n: number): RevmapContents { return new RevmapContents(p.$m, p.$o + n); }
  static alloc(n: number = 6): RevmapContents { const o = reserve(n); return new RevmapContents(reserved, o); }
  static palloc(n: number = 6): RevmapContents { const o = allocator.take(allocator.current(), n); return new RevmapContents(reserved, o); }
  static $size = 6;
}

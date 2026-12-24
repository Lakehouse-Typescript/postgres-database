import { FullTransactionId } from './transam.ts';
import { RelFileLocator } from '../storage/relfilelocator.ts';
import { Arr, Mem, Ptr, View, allocator, arrIn, asView, bare, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { GistNSN } from './gist.ts';
import type { TransactionId } from '../c.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { OffsetNumber } from '../storage/off.ts';

export const XLOG_GIST_PAGE_UPDATE = 0;
export const XLOG_GIST_DELETE = 16;
export const XLOG_GIST_PAGE_REUSE = 32;
export const XLOG_GIST_PAGE_SPLIT = 48;
export const XLOG_GIST_PAGE_DELETE = 96;
export const SizeOfGistxlogPageDelete = 10;
export const SizeOfGistxlogPageReuse = 25;
export const SizeOfGistxlogDelete = 8;

/**
 * Backup Blk 0: updated page.
 * Backup Blk 1: If this operation completes a page split, by inserting a
 *        downlink for the split page, the left half of the split
 */
export class gistxlogPageUpdate extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get ntodelete(): number { return this.$m.getU16(this.$o); }
  set ntodelete(v: number) { this.$m.setU16(this.$o, v); }
  get ntoinsert(): number { return this.$m.getU16(this.$o + 2); }
  set ntoinsert(v: number) { this.$m.setU16(this.$o + 2, v); }
  static of(p: any): gistxlogPageUpdate { return p === null || p.constructor === gistxlogPageUpdate ? p : p.$m !== undefined ? new gistxlogPageUpdate(p.$m, p.$o) : asView(gistxlogPageUpdate, p); }
  static at(p: Ptr, i: number): gistxlogPageUpdate { return new gistxlogPageUpdate(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): gistxlogPageUpdate { return new gistxlogPageUpdate(p.$m, p.$o + n); }
  static alloc(n: number = 4): gistxlogPageUpdate { const o = reserve(n); return new gistxlogPageUpdate(reserved, o); }
  static palloc(n: number = 4): gistxlogPageUpdate { const o = allocator.take(allocator.current(), n); return new gistxlogPageUpdate(reserved, o); }
  static $size = 4;
}

/** Backup Blk 0: Leaf page, whose index tuples are deleted. */
export class gistxlogDelete extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get snapshotConflictHorizon(): TransactionId { return this.$m.getU32(this.$o); }
  set snapshotConflictHorizon(v: TransactionId) { this.$m.setU32(this.$o, v); }
  /** number of deleted offsets */
  get ntodelete(): number { return this.$m.getU16(this.$o + 4); }
  set ntodelete(v: number) { this.$m.setU16(this.$o + 4, v); }
  get isCatalogRel(): boolean { return this.$m.getBool(this.$o + 6); }
  set isCatalogRel(v: boolean) { this.$m.setBool(this.$o + 6, v); }
  offsets$at(i: number): OffsetNumber { return this.$m.getU16(this.$o + 8 + i * 2); }
  offsets$put(i: number, v: OffsetNumber): OffsetNumber { this.$m.setU16(this.$o + 8 + i * 2, v); return v; }
  get offsets(): Arr<OffsetNumber> { return arrIn(this.$m, this.$o + 8, "u16", -1) as any; }
  set offsets(v: Arr<OffsetNumber>) { setArr(this.offsets, v, -1); }
  static of(p: any): gistxlogDelete { return p === null || p.constructor === gistxlogDelete ? p : p.$m !== undefined ? new gistxlogDelete(p.$m, p.$o) : asView(gistxlogDelete, p); }
  static at(p: Ptr, i: number): gistxlogDelete { return new gistxlogDelete(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): gistxlogDelete { return new gistxlogDelete(p.$m, p.$o + n); }
  static alloc(n: number = 8): gistxlogDelete { const o = reserve(n); return new gistxlogDelete(reserved, o); }
  static palloc(n: number = 8): gistxlogDelete { const o = allocator.take(allocator.current(), n); return new gistxlogDelete(reserved, o); }
  static $size = 8;
}

/**
 * Backup Blk 0: If this operation completes a page split, by inserting a
 *        downlink for the split page, the left half of the split
 * Backup Blk 1 - npage: split pages (1 is the original page)
 */
export class gistxlogPageSplit extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** rightlink of the page before split */
  get origrlink(): BlockNumber { return this.$m.getU32(this.$o); }
  set origrlink(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  /** NSN of the page before split */
  get orignsn(): GistNSN { return this.$m.getUn64(this.$o + 8); }
  set orignsn(v: GistNSN) { this.$m.setUn64(this.$o + 8, v); }
  /** was split page a leaf page? */
  get origleaf(): boolean { return this.$m.getBool(this.$o + 16); }
  set origleaf(v: boolean) { this.$m.setBool(this.$o + 16, v); }
  /** # of pages in the split */
  get npage(): number { return this.$m.getU16(this.$o + 18); }
  set npage(v: number) { this.$m.setU16(this.$o + 18, v); }
  /** set F_FOLLOW_RIGHT flags */
  get markfollowright(): boolean { return this.$m.getBool(this.$o + 20); }
  set markfollowright(v: boolean) { this.$m.setBool(this.$o + 20, v); }
  static of(p: any): gistxlogPageSplit { return p === null || p.constructor === gistxlogPageSplit ? p : p.$m !== undefined ? new gistxlogPageSplit(p.$m, p.$o) : asView(gistxlogPageSplit, p); }
  static at(p: Ptr, i: number): gistxlogPageSplit { return new gistxlogPageSplit(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): gistxlogPageSplit { return new gistxlogPageSplit(p.$m, p.$o + n); }
  static alloc(n: number = 24): gistxlogPageSplit { const o = reserve(n); return new gistxlogPageSplit(reserved, o); }
  static palloc(n: number = 24): gistxlogPageSplit { const o = allocator.take(allocator.current(), n); return new gistxlogPageSplit(reserved, o); }
  static $size = 24;
}

/**
 * Backup Blk 0: page that was deleted.
 * Backup Blk 1: parent page, containing the downlink to the deleted page.
 */
export class gistxlogPageDelete extends bare(FullTransactionId) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get downlinkOffset(): OffsetNumber { return this.$m.getU16(this.$o + 8); }
  set downlinkOffset(v: OffsetNumber) { this.$m.setU16(this.$o + 8, v); }
  static of(p: any): gistxlogPageDelete { return p === null || p.constructor === gistxlogPageDelete ? p : p.$m !== undefined ? new gistxlogPageDelete(p.$m, p.$o) : asView(gistxlogPageDelete, p); }
  static at(p: Ptr, i: number): gistxlogPageDelete { return new gistxlogPageDelete(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): gistxlogPageDelete { return new gistxlogPageDelete(p.$m, p.$o + n); }
  static alloc(n: number = 16): gistxlogPageDelete { const o = reserve(n); return new gistxlogPageDelete(reserved, o); }
  static palloc(n: number = 16): gistxlogPageDelete { const o = allocator.take(allocator.current(), n); return new gistxlogPageDelete(reserved, o); }
  static $size = 16;
}

/** This is what we need to know about page reuse, for hot standby. */
export class gistxlogPageReuse extends bare(RelFileLocator) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get block(): BlockNumber { return this.$m.getU32(this.$o + 12); }
  set block(v: BlockNumber) { this.$m.setU32(this.$o + 12, v); }
  get snapshotConflictHorizon(): FullTransactionId { return new FullTransactionId(this.$m, this.$o + 16); }
  set snapshotConflictHorizon(v: FullTransactionId) { this.snapshotConflictHorizon.$set(v); }
  get isCatalogRel(): boolean { return this.$m.getBool(this.$o + 24); }
  set isCatalogRel(v: boolean) { this.$m.setBool(this.$o + 24, v); }
  static of(p: any): gistxlogPageReuse { return p === null || p.constructor === gistxlogPageReuse ? p : p.$m !== undefined ? new gistxlogPageReuse(p.$m, p.$o) : asView(gistxlogPageReuse, p); }
  static at(p: Ptr, i: number): gistxlogPageReuse { return new gistxlogPageReuse(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): gistxlogPageReuse { return new gistxlogPageReuse(p.$m, p.$o + n); }
  static alloc(n: number = 32): gistxlogPageReuse { const o = reserve(n); return new gistxlogPageReuse(reserved, o); }
  static palloc(n: number = 32): gistxlogPageReuse { const o = allocator.take(allocator.current(), n); return new gistxlogPageReuse(reserved, o); }
  static $size = 32;
}

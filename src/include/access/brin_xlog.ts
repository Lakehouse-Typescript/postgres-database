import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { OffsetNumber } from '../storage/off.ts';

export const SizeOfBrinCreateIdx = 6;
export const XLOG_BRIN_CREATE_INDEX = 0;
export const XLOG_BRIN_SAMEPAGE_UPDATE = 48;
export const SizeOfBrinSamepageUpdate = 2;
export const XLOG_BRIN_UPDATE = 32;
export const XLOG_BRIN_INIT_PAGE = 128;
export const SizeOfBrinUpdate = 14;
export const XLOG_BRIN_INSERT = 16;
export const SizeOfBrinInsert = 10;
export const SizeOfBrinDesummarize = 10;
export const XLOG_BRIN_DESUMMARIZE = 80;
export const SizeOfBrinRevmapExtend = 4;
export const XLOG_BRIN_REVMAP_EXTEND = 64;
export const XLOG_BRIN_OPMASK = 112;

/**
 * This is what we need to know about a BRIN index create.
 *
 * Backup block 0: metapage
 */
export class xl_brin_createidx extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get pagesPerRange(): BlockNumber { return this.$m.getU32(this.$o); }
  set pagesPerRange(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  get version(): number { return this.$m.getU16(this.$o + 4); }
  set version(v: number) { this.$m.setU16(this.$o + 4, v); }
  static of(p: any): xl_brin_createidx { return p === null || p.constructor === xl_brin_createidx ? p : p.$m !== undefined ? new xl_brin_createidx(p.$m, p.$o) : asView(xl_brin_createidx, p); }
  static at(p: Ptr, i: number): xl_brin_createidx { return new xl_brin_createidx(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): xl_brin_createidx { return new xl_brin_createidx(p.$m, p.$o + n); }
  static alloc(n: number = 8): xl_brin_createidx { const o = reserve(n); return new xl_brin_createidx(reserved, o); }
  static palloc(n: number = 8): xl_brin_createidx { const o = allocator.take(allocator.current(), n); return new xl_brin_createidx(reserved, o); }
  static $size = 8;
}

/**
 * This is what we need to know about a BRIN tuple insert
 *
 * Backup block 0: main page, block data is the new BrinTuple.
 * Backup block 1: revmap page
 */
export class xl_brin_insert extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get heapBlk(): BlockNumber { return this.$m.getU32(this.$o); }
  set heapBlk(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  get pagesPerRange(): BlockNumber { return this.$m.getU32(this.$o + 4); }
  set pagesPerRange(v: BlockNumber) { this.$m.setU32(this.$o + 4, v); }
  get offnum(): OffsetNumber { return this.$m.getU16(this.$o + 8); }
  set offnum(v: OffsetNumber) { this.$m.setU16(this.$o + 8, v); }
  static of(p: any): xl_brin_insert { return p === null || p.constructor === xl_brin_insert ? p : p.$m !== undefined ? new xl_brin_insert(p.$m, p.$o) : asView(xl_brin_insert, p); }
  static at(p: Ptr, i: number): xl_brin_insert { return new xl_brin_insert(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): xl_brin_insert { return new xl_brin_insert(p.$m, p.$o + n); }
  static alloc(n: number = 12): xl_brin_insert { const o = reserve(n); return new xl_brin_insert(reserved, o); }
  static palloc(n: number = 12): xl_brin_insert { const o = allocator.take(allocator.current(), n); return new xl_brin_insert(reserved, o); }
  static $size = 12;
}

/**
 * A cross-page update is the same as an insert, but also stores information
 * about the old tuple.
 *
 * Like in xl_brin_insert:
 * Backup block 0: new page, block data includes the new BrinTuple.
 * Backup block 1: revmap page
 *
 * And in addition:
 * Backup block 2: old page
 */
export class xl_brin_update extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get oldOffnum(): OffsetNumber { return this.$m.getU16(this.$o); }
  set oldOffnum(v: OffsetNumber) { this.$m.setU16(this.$o, v); }
  get insert(): xl_brin_insert { return new xl_brin_insert(this.$m, this.$o + 4); }
  set insert(v: xl_brin_insert) { this.insert.$set(v); }
  static of(p: any): xl_brin_update { return p === null || p.constructor === xl_brin_update ? p : p.$m !== undefined ? new xl_brin_update(p.$m, p.$o) : asView(xl_brin_update, p); }
  static at(p: Ptr, i: number): xl_brin_update { return new xl_brin_update(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): xl_brin_update { return new xl_brin_update(p.$m, p.$o + n); }
  static alloc(n: number = 16): xl_brin_update { const o = reserve(n); return new xl_brin_update(reserved, o); }
  static palloc(n: number = 16): xl_brin_update { const o = allocator.take(allocator.current(), n); return new xl_brin_update(reserved, o); }
  static $size = 16;
}

/**
 * This is what we need to know about a BRIN tuple samepage update
 *
 * Backup block 0: updated page, with new BrinTuple as block data
 */
export class xl_brin_samepage_update extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get offnum(): OffsetNumber { return this.$m.getU16(this.$o); }
  set offnum(v: OffsetNumber) { this.$m.setU16(this.$o, v); }
  static of(p: any): xl_brin_samepage_update { return p === null || p.constructor === xl_brin_samepage_update ? p : p.$m !== undefined ? new xl_brin_samepage_update(p.$m, p.$o) : asView(xl_brin_samepage_update, p); }
  static at(p: Ptr, i: number): xl_brin_samepage_update { return new xl_brin_samepage_update(p.$m, p.$o + i * 2); }
  static from(p: Ptr, n: number): xl_brin_samepage_update { return new xl_brin_samepage_update(p.$m, p.$o + n); }
  static alloc(n: number = 2): xl_brin_samepage_update { const o = reserve(n); return new xl_brin_samepage_update(reserved, o); }
  static palloc(n: number = 2): xl_brin_samepage_update { const o = allocator.take(allocator.current(), n); return new xl_brin_samepage_update(reserved, o); }
  static $size = 2;
}

/**
 * This is what we need to know about a revmap extension
 *
 * Backup block 0: metapage
 * Backup block 1: new revmap page
 */
export class xl_brin_revmap_extend extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get targetBlk(): BlockNumber { return this.$m.getU32(this.$o); }
  set targetBlk(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  static of(p: any): xl_brin_revmap_extend { return p === null || p.constructor === xl_brin_revmap_extend ? p : p.$m !== undefined ? new xl_brin_revmap_extend(p.$m, p.$o) : asView(xl_brin_revmap_extend, p); }
  static at(p: Ptr, i: number): xl_brin_revmap_extend { return new xl_brin_revmap_extend(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): xl_brin_revmap_extend { return new xl_brin_revmap_extend(p.$m, p.$o + n); }
  static alloc(n: number = 4): xl_brin_revmap_extend { const o = reserve(n); return new xl_brin_revmap_extend(reserved, o); }
  static palloc(n: number = 4): xl_brin_revmap_extend { const o = allocator.take(allocator.current(), n); return new xl_brin_revmap_extend(reserved, o); }
  static $size = 4;
}

/**
 * This is what we need to know about a range de-summarization
 *
 * Backup block 0: revmap page
 * Backup block 1: regular page
 */
export class xl_brin_desummarize extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get pagesPerRange(): BlockNumber { return this.$m.getU32(this.$o); }
  set pagesPerRange(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  get heapBlk(): BlockNumber { return this.$m.getU32(this.$o + 4); }
  set heapBlk(v: BlockNumber) { this.$m.setU32(this.$o + 4, v); }
  get regOffset(): OffsetNumber { return this.$m.getU16(this.$o + 8); }
  set regOffset(v: OffsetNumber) { this.$m.setU16(this.$o + 8, v); }
  static of(p: any): xl_brin_desummarize { return p === null || p.constructor === xl_brin_desummarize ? p : p.$m !== undefined ? new xl_brin_desummarize(p.$m, p.$o) : asView(xl_brin_desummarize, p); }
  static at(p: Ptr, i: number): xl_brin_desummarize { return new xl_brin_desummarize(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): xl_brin_desummarize { return new xl_brin_desummarize(p.$m, p.$o + n); }
  static alloc(n: number = 12): xl_brin_desummarize { const o = reserve(n); return new xl_brin_desummarize(reserved, o); }
  static palloc(n: number = 12): xl_brin_desummarize { const o = allocator.take(allocator.current(), n); return new xl_brin_desummarize(reserved, o); }
  static $size = 12;
}

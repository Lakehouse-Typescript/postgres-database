import { GinMetaPageData, PostingItem } from './ginblock.ts';
import { IndexTupleData } from './itup.ts';
import { RelFileLocator } from '../storage/relfilelocator.ts';
import { Mem, Ptr, View, allocator, asView, bare, reserve, reserved } from '../../runtime/c.ts';
import type { TransactionId } from '../c.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { OffsetNumber } from '../storage/off.ts';

export const GIN_INSERT_ISDATA = 1;
export const GIN_INSERT_ISLEAF = 2;
export const XLOG_GIN_INSERT = 32;
export const GIN_SPLIT_ROOT = 4;
export const XLOG_GIN_SPLIT = 48;
export const GIN_SEGMENT_DELETE = 1;
export const GIN_SEGMENT_REPLACE = 3;
export const GIN_SEGMENT_UNMODIFIED = 0;
export const XLOG_GIN_VACUUM_DATA_LEAF_PAGE = 144;
export const GIN_SEGMENT_ADDITEMS = 4;
export const GIN_SEGMENT_INSERT = 2;
export const XLOG_GIN_CREATE_PTREE = 16;
export const XLOG_GIN_INSERT_LISTPAGE = 112;
export const XLOG_GIN_UPDATE_META_PAGE = 96;
export const GIN_NDELETE_AT_ONCE = 16;
export const XLOG_GIN_DELETE_LISTPAGE = 128;
export const XLOG_GIN_VACUUM_PAGE = 64;
export const XLOG_GIN_DELETE_PAGE = 80;

export class ginxlogCreatePostingTree extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get size(): number { return this.$m.getU32(this.$o); }
  set size(v: number) { this.$m.setU32(this.$o, v); }
  static of(p: any): ginxlogCreatePostingTree { return p === null || p.constructor === ginxlogCreatePostingTree ? p : p.$m !== undefined ? new ginxlogCreatePostingTree(p.$m, p.$o) : asView(ginxlogCreatePostingTree, p); }
  static at(p: Ptr, i: number): ginxlogCreatePostingTree { return new ginxlogCreatePostingTree(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): ginxlogCreatePostingTree { return new ginxlogCreatePostingTree(p.$m, p.$o + n); }
  static alloc(n: number = 4): ginxlogCreatePostingTree { const o = reserve(n); return new ginxlogCreatePostingTree(reserved, o); }
  static palloc(n: number = 4): ginxlogCreatePostingTree { const o = allocator.take(allocator.current(), n); return new ginxlogCreatePostingTree(reserved, o); }
  static $size = 4;
}

export class ginxlogInsert extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** GIN_INSERT_ISLEAF and/or GIN_INSERT_ISDATA */
  get flags(): number { return this.$m.getU16(this.$o); }
  set flags(v: number) { this.$m.setU16(this.$o, v); }
  static of(p: any): ginxlogInsert { return p === null || p.constructor === ginxlogInsert ? p : p.$m !== undefined ? new ginxlogInsert(p.$m, p.$o) : asView(ginxlogInsert, p); }
  static at(p: Ptr, i: number): ginxlogInsert { return new ginxlogInsert(p.$m, p.$o + i * 2); }
  static from(p: Ptr, n: number): ginxlogInsert { return new ginxlogInsert(p.$m, p.$o + n); }
  static alloc(n: number = 2): ginxlogInsert { const o = reserve(n); return new ginxlogInsert(reserved, o); }
  static palloc(n: number = 2): ginxlogInsert { const o = allocator.take(allocator.current(), n); return new ginxlogInsert(reserved, o); }
  static $size = 2;
}

export class ginxlogInsertEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get offset(): OffsetNumber { return this.$m.getU16(this.$o); }
  set offset(v: OffsetNumber) { this.$m.setU16(this.$o, v); }
  get isDelete(): boolean { return this.$m.getBool(this.$o + 2); }
  set isDelete(v: boolean) { this.$m.setBool(this.$o + 2, v); }
  /** variable length */
  get tuple(): IndexTupleData { return new IndexTupleData(this.$m, this.$o + 4); }
  set tuple(v: IndexTupleData) { this.tuple.$set(v); }
  static of(p: any): ginxlogInsertEntry { return p === null || p.constructor === ginxlogInsertEntry ? p : p.$m !== undefined ? new ginxlogInsertEntry(p.$m, p.$o) : asView(ginxlogInsertEntry, p); }
  static at(p: Ptr, i: number): ginxlogInsertEntry { return new ginxlogInsertEntry(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): ginxlogInsertEntry { return new ginxlogInsertEntry(p.$m, p.$o + n); }
  static alloc(n: number = 12): ginxlogInsertEntry { const o = reserve(n); return new ginxlogInsertEntry(reserved, o); }
  static palloc(n: number = 12): ginxlogInsertEntry { const o = allocator.take(allocator.current(), n); return new ginxlogInsertEntry(reserved, o); }
  static $size = 12;
}

export class ginxlogRecompressDataLeaf extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get nactions(): number { return this.$m.getU16(this.$o); }
  set nactions(v: number) { this.$m.setU16(this.$o, v); }
  static of(p: any): ginxlogRecompressDataLeaf { return p === null || p.constructor === ginxlogRecompressDataLeaf ? p : p.$m !== undefined ? new ginxlogRecompressDataLeaf(p.$m, p.$o) : asView(ginxlogRecompressDataLeaf, p); }
  static at(p: Ptr, i: number): ginxlogRecompressDataLeaf { return new ginxlogRecompressDataLeaf(p.$m, p.$o + i * 2); }
  static from(p: Ptr, n: number): ginxlogRecompressDataLeaf { return new ginxlogRecompressDataLeaf(p.$m, p.$o + n); }
  static alloc(n: number = 2): ginxlogRecompressDataLeaf { const o = reserve(n); return new ginxlogRecompressDataLeaf(reserved, o); }
  static palloc(n: number = 2): ginxlogRecompressDataLeaf { const o = allocator.take(allocator.current(), n); return new ginxlogRecompressDataLeaf(reserved, o); }
  static $size = 2;
}

export class ginxlogInsertDataInternal extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get offset(): OffsetNumber { return this.$m.getU16(this.$o); }
  set offset(v: OffsetNumber) { this.$m.setU16(this.$o, v); }
  get newitem(): PostingItem { return new PostingItem(this.$m, this.$o + 2); }
  set newitem(v: PostingItem) { this.newitem.$set(v); }
  static of(p: any): ginxlogInsertDataInternal { return p === null || p.constructor === ginxlogInsertDataInternal ? p : p.$m !== undefined ? new ginxlogInsertDataInternal(p.$m, p.$o) : asView(ginxlogInsertDataInternal, p); }
  static at(p: Ptr, i: number): ginxlogInsertDataInternal { return new ginxlogInsertDataInternal(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): ginxlogInsertDataInternal { return new ginxlogInsertDataInternal(p.$m, p.$o + n); }
  static alloc(n: number = 12): ginxlogInsertDataInternal { const o = reserve(n); return new ginxlogInsertDataInternal(reserved, o); }
  static palloc(n: number = 12): ginxlogInsertDataInternal { const o = allocator.take(allocator.current(), n); return new ginxlogInsertDataInternal(reserved, o); }
  static $size = 12;
}

export class ginxlogSplit extends bare(RelFileLocator) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get rrlink(): BlockNumber { return this.$m.getU32(this.$o + 12); }
  set rrlink(v: BlockNumber) { this.$m.setU32(this.$o + 12, v); }
  /** valid on a non-leaf split */
  get leftChildBlkno(): BlockNumber { return this.$m.getU32(this.$o + 16); }
  set leftChildBlkno(v: BlockNumber) { this.$m.setU32(this.$o + 16, v); }
  get rightChildBlkno(): BlockNumber { return this.$m.getU32(this.$o + 20); }
  set rightChildBlkno(v: BlockNumber) { this.$m.setU32(this.$o + 20, v); }
  /** see below */
  get flags(): number { return this.$m.getU16(this.$o + 24); }
  set flags(v: number) { this.$m.setU16(this.$o + 24, v); }
  static of(p: any): ginxlogSplit { return p === null || p.constructor === ginxlogSplit ? p : p.$m !== undefined ? new ginxlogSplit(p.$m, p.$o) : asView(ginxlogSplit, p); }
  static at(p: Ptr, i: number): ginxlogSplit { return new ginxlogSplit(p.$m, p.$o + i * 28); }
  static from(p: Ptr, n: number): ginxlogSplit { return new ginxlogSplit(p.$m, p.$o + n); }
  static alloc(n: number = 28): ginxlogSplit { const o = reserve(n); return new ginxlogSplit(reserved, o); }
  static palloc(n: number = 28): ginxlogSplit { const o = allocator.take(allocator.current(), n); return new ginxlogSplit(reserved, o); }
  static $size = 28;
}

export class ginxlogVacuumDataLeafPage extends bare(ginxlogRecompressDataLeaf) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }

  static of(p: any): ginxlogVacuumDataLeafPage { return p === null || p.constructor === ginxlogVacuumDataLeafPage ? p : p.$m !== undefined ? new ginxlogVacuumDataLeafPage(p.$m, p.$o) : asView(ginxlogVacuumDataLeafPage, p); }
  static at(p: Ptr, i: number): ginxlogVacuumDataLeafPage { return new ginxlogVacuumDataLeafPage(p.$m, p.$o + i * 2); }
  static from(p: Ptr, n: number): ginxlogVacuumDataLeafPage { return new ginxlogVacuumDataLeafPage(p.$m, p.$o + n); }
  static alloc(n: number = 2): ginxlogVacuumDataLeafPage { const o = reserve(n); return new ginxlogVacuumDataLeafPage(reserved, o); }
  static palloc(n: number = 2): ginxlogVacuumDataLeafPage { const o = allocator.take(allocator.current(), n); return new ginxlogVacuumDataLeafPage(reserved, o); }
  static $size = 2;
}

export class ginxlogDeletePage extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get parentOffset(): OffsetNumber { return this.$m.getU16(this.$o); }
  set parentOffset(v: OffsetNumber) { this.$m.setU16(this.$o, v); }
  get rightLink(): BlockNumber { return this.$m.getU32(this.$o + 4); }
  set rightLink(v: BlockNumber) { this.$m.setU32(this.$o + 4, v); }
  /** last Xid which could see this page in scan */
  get deleteXid(): TransactionId { return this.$m.getU32(this.$o + 8); }
  set deleteXid(v: TransactionId) { this.$m.setU32(this.$o + 8, v); }
  static of(p: any): ginxlogDeletePage { return p === null || p.constructor === ginxlogDeletePage ? p : p.$m !== undefined ? new ginxlogDeletePage(p.$m, p.$o) : asView(ginxlogDeletePage, p); }
  static at(p: Ptr, i: number): ginxlogDeletePage { return new ginxlogDeletePage(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): ginxlogDeletePage { return new ginxlogDeletePage(p.$m, p.$o + n); }
  static alloc(n: number = 12): ginxlogDeletePage { const o = reserve(n); return new ginxlogDeletePage(reserved, o); }
  static palloc(n: number = 12): ginxlogDeletePage { const o = allocator.take(allocator.current(), n); return new ginxlogDeletePage(reserved, o); }
  static $size = 12;
}

/**
 * Backup Blk 0: metapage
 * Backup Blk 1: tail page
 */
export class ginxlogUpdateMeta extends bare(RelFileLocator) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get metadata(): GinMetaPageData { return new GinMetaPageData(this.$m, this.$o + 16); }
  set metadata(v: GinMetaPageData) { this.metadata.$set(v); }
  get prevTail(): BlockNumber { return this.$m.getU32(this.$o + 72); }
  set prevTail(v: BlockNumber) { this.$m.setU32(this.$o + 72, v); }
  get newRightlink(): BlockNumber { return this.$m.getU32(this.$o + 76); }
  set newRightlink(v: BlockNumber) { this.$m.setU32(this.$o + 76, v); }
  get ntuples(): number { return this.$m.getI32(this.$o + 80); }
  set ntuples(v: number) { this.$m.setI32(this.$o + 80, v); }
  static of(p: any): ginxlogUpdateMeta { return p === null || p.constructor === ginxlogUpdateMeta ? p : p.$m !== undefined ? new ginxlogUpdateMeta(p.$m, p.$o) : asView(ginxlogUpdateMeta, p); }
  static at(p: Ptr, i: number): ginxlogUpdateMeta { return new ginxlogUpdateMeta(p.$m, p.$o + i * 88); }
  static from(p: Ptr, n: number): ginxlogUpdateMeta { return new ginxlogUpdateMeta(p.$m, p.$o + n); }
  static alloc(n: number = 88): ginxlogUpdateMeta { const o = reserve(n); return new ginxlogUpdateMeta(reserved, o); }
  static palloc(n: number = 88): ginxlogUpdateMeta { const o = allocator.take(allocator.current(), n); return new ginxlogUpdateMeta(reserved, o); }
  static $size = 88;
}

/** Backup Blk 0: list page with inserted tuples */
export class ginxlogInsertListPage extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get rightlink(): BlockNumber { return this.$m.getU32(this.$o); }
  set rightlink(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  get ntuples(): number { return this.$m.getI32(this.$o + 4); }
  set ntuples(v: number) { this.$m.setI32(this.$o + 4, v); }
  static of(p: any): ginxlogInsertListPage { return p === null || p.constructor === ginxlogInsertListPage ? p : p.$m !== undefined ? new ginxlogInsertListPage(p.$m, p.$o) : asView(ginxlogInsertListPage, p); }
  static at(p: Ptr, i: number): ginxlogInsertListPage { return new ginxlogInsertListPage(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): ginxlogInsertListPage { return new ginxlogInsertListPage(p.$m, p.$o + n); }
  static alloc(n: number = 8): ginxlogInsertListPage { const o = reserve(n); return new ginxlogInsertListPage(reserved, o); }
  static palloc(n: number = 8): ginxlogInsertListPage { const o = allocator.take(allocator.current(), n); return new ginxlogInsertListPage(reserved, o); }
  static $size = 8;
}

/**
 * The WAL record for deleting list pages must contain a block reference to
 * all the deleted pages, so the number of pages that can be deleted in one
 * record is limited by XLR_MAX_BLOCK_ID. (block_id 0 is used for the
 * metapage.)
 */
export class ginxlogDeleteListPages extends bare(GinMetaPageData) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get ndeleted(): number { return this.$m.getI32(this.$o + 56); }
  set ndeleted(v: number) { this.$m.setI32(this.$o + 56, v); }
  static of(p: any): ginxlogDeleteListPages { return p === null || p.constructor === ginxlogDeleteListPages ? p : p.$m !== undefined ? new ginxlogDeleteListPages(p.$m, p.$o) : asView(ginxlogDeleteListPages, p); }
  static at(p: Ptr, i: number): ginxlogDeleteListPages { return new ginxlogDeleteListPages(p.$m, p.$o + i * 64); }
  static from(p: Ptr, n: number): ginxlogDeleteListPages { return new ginxlogDeleteListPages(p.$m, p.$o + n); }
  static alloc(n: number = 64): ginxlogDeleteListPages { const o = reserve(n); return new ginxlogDeleteListPages(reserved, o); }
  static palloc(n: number = 64): ginxlogDeleteListPages { const o = allocator.take(allocator.current(), n); return new ginxlogDeleteListPages(reserved, o); }
  static $size = 64;
}

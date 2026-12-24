import { Arr, Mem, Ptr, View, allocator, arrIn, asView, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { RegProcedure, TransactionId } from '../c.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { OffsetNumber } from '../storage/off.ts';

export const SizeOfHashUpdateMetaPage = 8;
export const XLOG_HASH_UPDATE_META_PAGE = 176;
export const SizeOfHashDelete = 2;
export const XLOG_HASH_DELETE = 144;
export const XLOG_HASH_SPLIT_CLEANUP = 160;
export const XLH_SPLIT_META_UPDATE_MASKS = 1;
export const XLH_SPLIT_META_UPDATE_SPLITPOINT = 2;
export const XLOG_HASH_INIT_META_PAGE = 0;
export const XLOG_HASH_INIT_BITMAP_PAGE = 16;
export const XLOG_HASH_INSERT = 32;
export const XLOG_HASH_ADD_OVFL_PAGE = 48;
export const XLOG_HASH_SPLIT_ALLOCATE_PAGE = 64;
export const XLOG_HASH_SPLIT_PAGE = 80;
export const XLOG_HASH_SPLIT_COMPLETE = 96;
export const XLOG_HASH_MOVE_PAGE_CONTENTS = 112;
export const XLOG_HASH_SQUEEZE_PAGE = 128;
export const XLOG_HASH_VACUUM_ONE_PAGE = 192;
export const SizeOfHashInsert = 2;
export const SizeOfHashVacuumOnePage = 8;
export const SizeOfHashAddOvflPage = 3;
export const HASH_XLOG_FREE_OVFL_BUFS = 6;
export const SizeOfHashSqueezePage = 12;
export const SizeOfHashMovePageContents = 3;
export const SizeOfHashInitMetaPage = 14;
export const SizeOfHashInitBitmapPage = 2;
export const SizeOfHashSplitAllocPage = 9;
export const SizeOfHashSplitComplete = 4;

/**
 * This is what we need to know about simple (without split) insert.
 *
 * This data record is used for XLOG_HASH_INSERT
 *
 * Backup Blk 0: original page (data contains the inserted tuple)
 * Backup Blk 1: metapage (HashMetaPageData)
 */
export class xl_hash_insert extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get offnum(): OffsetNumber { return this.$m.getU16(this.$o); }
  set offnum(v: OffsetNumber) { this.$m.setU16(this.$o, v); }
  static of(p: any): xl_hash_insert { return p === null || p.constructor === xl_hash_insert ? p : p.$m !== undefined ? new xl_hash_insert(p.$m, p.$o) : asView(xl_hash_insert, p); }
  static at(p: Ptr, i: number): xl_hash_insert { return new xl_hash_insert(p.$m, p.$o + i * 2); }
  static from(p: Ptr, n: number): xl_hash_insert { return new xl_hash_insert(p.$m, p.$o + n); }
  static alloc(n: number = 2): xl_hash_insert { const o = reserve(n); return new xl_hash_insert(reserved, o); }
  static palloc(n: number = 2): xl_hash_insert { const o = allocator.take(allocator.current(), n); return new xl_hash_insert(reserved, o); }
  static $size = 2;
}

/**
 * This is what we need to know about addition of overflow page.
 *
 * This data record is used for XLOG_HASH_ADD_OVFL_PAGE
 *
 * Backup Blk 0: newly allocated overflow page
 * Backup Blk 1: page before new overflow page in the bucket chain
 * Backup Blk 2: bitmap page
 * Backup Blk 3: new bitmap page
 * Backup Blk 4: metapage
 */
export class xl_hash_add_ovfl_page extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get bmsize(): number { return this.$m.getU16(this.$o); }
  set bmsize(v: number) { this.$m.setU16(this.$o, v); }
  get bmpage_found(): boolean { return this.$m.getBool(this.$o + 2); }
  set bmpage_found(v: boolean) { this.$m.setBool(this.$o + 2, v); }
  static of(p: any): xl_hash_add_ovfl_page { return p === null || p.constructor === xl_hash_add_ovfl_page ? p : p.$m !== undefined ? new xl_hash_add_ovfl_page(p.$m, p.$o) : asView(xl_hash_add_ovfl_page, p); }
  static at(p: Ptr, i: number): xl_hash_add_ovfl_page { return new xl_hash_add_ovfl_page(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): xl_hash_add_ovfl_page { return new xl_hash_add_ovfl_page(p.$m, p.$o + n); }
  static alloc(n: number = 4): xl_hash_add_ovfl_page { const o = reserve(n); return new xl_hash_add_ovfl_page(reserved, o); }
  static palloc(n: number = 4): xl_hash_add_ovfl_page { const o = allocator.take(allocator.current(), n); return new xl_hash_add_ovfl_page(reserved, o); }
  static $size = 4;
}

/**
 * This is what we need to know about allocating a page for split.
 *
 * This data record is used for XLOG_HASH_SPLIT_ALLOCATE_PAGE
 *
 * Backup Blk 0: page for old bucket
 * Backup Blk 1: page for new bucket
 * Backup Blk 2: metapage
 */
export class xl_hash_split_allocate_page extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get new_bucket(): number { return this.$m.getU32(this.$o); }
  set new_bucket(v: number) { this.$m.setU32(this.$o, v); }
  get old_bucket_flag(): number { return this.$m.getU16(this.$o + 4); }
  set old_bucket_flag(v: number) { this.$m.setU16(this.$o + 4, v); }
  get new_bucket_flag(): number { return this.$m.getU16(this.$o + 6); }
  set new_bucket_flag(v: number) { this.$m.setU16(this.$o + 6, v); }
  get flags(): number { return this.$m.getU8(this.$o + 8); }
  set flags(v: number) { this.$m.setU8(this.$o + 8, v); }
  static of(p: any): xl_hash_split_allocate_page { return p === null || p.constructor === xl_hash_split_allocate_page ? p : p.$m !== undefined ? new xl_hash_split_allocate_page(p.$m, p.$o) : asView(xl_hash_split_allocate_page, p); }
  static at(p: Ptr, i: number): xl_hash_split_allocate_page { return new xl_hash_split_allocate_page(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): xl_hash_split_allocate_page { return new xl_hash_split_allocate_page(p.$m, p.$o + n); }
  static alloc(n: number = 12): xl_hash_split_allocate_page { const o = reserve(n); return new xl_hash_split_allocate_page(reserved, o); }
  static palloc(n: number = 12): xl_hash_split_allocate_page { const o = allocator.take(allocator.current(), n); return new xl_hash_split_allocate_page(reserved, o); }
  static $size = 12;
}

/**
 * This is what we need to know about completing the split operation.
 *
 * This data record is used for XLOG_HASH_SPLIT_COMPLETE
 *
 * Backup Blk 0: page for old bucket
 * Backup Blk 1: page for new bucket
 */
export class xl_hash_split_complete extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get old_bucket_flag(): number { return this.$m.getU16(this.$o); }
  set old_bucket_flag(v: number) { this.$m.setU16(this.$o, v); }
  get new_bucket_flag(): number { return this.$m.getU16(this.$o + 2); }
  set new_bucket_flag(v: number) { this.$m.setU16(this.$o + 2, v); }
  static of(p: any): xl_hash_split_complete { return p === null || p.constructor === xl_hash_split_complete ? p : p.$m !== undefined ? new xl_hash_split_complete(p.$m, p.$o) : asView(xl_hash_split_complete, p); }
  static at(p: Ptr, i: number): xl_hash_split_complete { return new xl_hash_split_complete(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): xl_hash_split_complete { return new xl_hash_split_complete(p.$m, p.$o + n); }
  static alloc(n: number = 4): xl_hash_split_complete { const o = reserve(n); return new xl_hash_split_complete(reserved, o); }
  static palloc(n: number = 4): xl_hash_split_complete { const o = allocator.take(allocator.current(), n); return new xl_hash_split_complete(reserved, o); }
  static $size = 4;
}

/**
 * This is what we need to know about move page contents required during
 * squeeze operation.
 *
 * This data record is used for XLOG_HASH_MOVE_PAGE_CONTENTS
 *
 * Backup Blk 0: primary bucket page
 * Backup Blk 1: page containing moved tuples
 * Backup Blk 2: page from which tuples will be removed
 */
export class xl_hash_move_page_contents extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get ntups(): number { return this.$m.getU16(this.$o); }
  set ntups(v: number) { this.$m.setU16(this.$o, v); }
  get is_prim_bucket_same_wrt(): boolean { return this.$m.getBool(this.$o + 2); }
  set is_prim_bucket_same_wrt(v: boolean) { this.$m.setBool(this.$o + 2, v); }
  static of(p: any): xl_hash_move_page_contents { return p === null || p.constructor === xl_hash_move_page_contents ? p : p.$m !== undefined ? new xl_hash_move_page_contents(p.$m, p.$o) : asView(xl_hash_move_page_contents, p); }
  static at(p: Ptr, i: number): xl_hash_move_page_contents { return new xl_hash_move_page_contents(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): xl_hash_move_page_contents { return new xl_hash_move_page_contents(p.$m, p.$o + n); }
  static alloc(n: number = 4): xl_hash_move_page_contents { const o = reserve(n); return new xl_hash_move_page_contents(reserved, o); }
  static palloc(n: number = 4): xl_hash_move_page_contents { const o = allocator.take(allocator.current(), n); return new xl_hash_move_page_contents(reserved, o); }
  static $size = 4;
}

/**
 * This is what we need to know about the squeeze page operation.
 *
 * This data record is used for XLOG_HASH_SQUEEZE_PAGE
 *
 * Backup Blk 0: primary bucket page
 * Backup Blk 1: page containing tuples moved from freed overflow page
 * Backup Blk 2: freed overflow page
 * Backup Blk 3: page previous to the freed overflow page
 * Backup Blk 4: page next to the freed overflow page
 * Backup Blk 5: bitmap page containing info of freed overflow page
 * Backup Blk 6: meta page
 */
export class xl_hash_squeeze_page extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get prevblkno(): BlockNumber { return this.$m.getU32(this.$o); }
  set prevblkno(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  get nextblkno(): BlockNumber { return this.$m.getU32(this.$o + 4); }
  set nextblkno(v: BlockNumber) { this.$m.setU32(this.$o + 4, v); }
  get ntups(): number { return this.$m.getU16(this.$o + 8); }
  set ntups(v: number) { this.$m.setU16(this.$o + 8, v); }
  get is_prim_bucket_same_wrt(): boolean { return this.$m.getBool(this.$o + 10); }
  set is_prim_bucket_same_wrt(v: boolean) { this.$m.setBool(this.$o + 10, v); }
  get is_prev_bucket_same_wrt(): boolean { return this.$m.getBool(this.$o + 11); }
  set is_prev_bucket_same_wrt(v: boolean) { this.$m.setBool(this.$o + 11, v); }
  static of(p: any): xl_hash_squeeze_page { return p === null || p.constructor === xl_hash_squeeze_page ? p : p.$m !== undefined ? new xl_hash_squeeze_page(p.$m, p.$o) : asView(xl_hash_squeeze_page, p); }
  static at(p: Ptr, i: number): xl_hash_squeeze_page { return new xl_hash_squeeze_page(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): xl_hash_squeeze_page { return new xl_hash_squeeze_page(p.$m, p.$o + n); }
  static alloc(n: number = 12): xl_hash_squeeze_page { const o = reserve(n); return new xl_hash_squeeze_page(reserved, o); }
  static palloc(n: number = 12): xl_hash_squeeze_page { const o = allocator.take(allocator.current(), n); return new xl_hash_squeeze_page(reserved, o); }
  static $size = 12;
}

/**
 * This is what we need to know about the deletion of index tuples from a page.
 *
 * This data record is used for XLOG_HASH_DELETE
 *
 * Backup Blk 0: primary bucket page
 * Backup Blk 1: page from which tuples are deleted
 */
export class xl_hash_delete extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get clear_dead_marking(): boolean { return this.$m.getBool(this.$o); }
  set clear_dead_marking(v: boolean) { this.$m.setBool(this.$o, v); }
  get is_primary_bucket_page(): boolean { return this.$m.getBool(this.$o + 1); }
  set is_primary_bucket_page(v: boolean) { this.$m.setBool(this.$o + 1, v); }
  static of(p: any): xl_hash_delete { return p === null || p.constructor === xl_hash_delete ? p : p.$m !== undefined ? new xl_hash_delete(p.$m, p.$o) : asView(xl_hash_delete, p); }
  static at(p: Ptr, i: number): xl_hash_delete { return new xl_hash_delete(p.$m, p.$o + i * 2); }
  static from(p: Ptr, n: number): xl_hash_delete { return new xl_hash_delete(p.$m, p.$o + n); }
  static alloc(n: number = 2): xl_hash_delete { const o = reserve(n); return new xl_hash_delete(reserved, o); }
  static palloc(n: number = 2): xl_hash_delete { const o = allocator.take(allocator.current(), n); return new xl_hash_delete(reserved, o); }
  static $size = 2;
}

/**
 * This is what we need for metapage update operation.
 *
 * This data record is used for XLOG_HASH_UPDATE_META_PAGE
 *
 * Backup Blk 0: meta page
 */
export class xl_hash_update_meta_page extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get ntuples(): number { return this.$m.getF64(this.$o); }
  set ntuples(v: number) { this.$m.setF64(this.$o, v); }
  static of(p: any): xl_hash_update_meta_page { return p === null || p.constructor === xl_hash_update_meta_page ? p : p.$m !== undefined ? new xl_hash_update_meta_page(p.$m, p.$o) : asView(xl_hash_update_meta_page, p); }
  static at(p: Ptr, i: number): xl_hash_update_meta_page { return new xl_hash_update_meta_page(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): xl_hash_update_meta_page { return new xl_hash_update_meta_page(p.$m, p.$o + n); }
  static alloc(n: number = 8): xl_hash_update_meta_page { const o = reserve(n); return new xl_hash_update_meta_page(reserved, o); }
  static palloc(n: number = 8): xl_hash_update_meta_page { const o = allocator.take(allocator.current(), n); return new xl_hash_update_meta_page(reserved, o); }
  static $size = 8;
}

/**
 * This is what we need to initialize metapage.
 *
 * This data record is used for XLOG_HASH_INIT_META_PAGE
 *
 * Backup Blk 0: meta page
 */
export class xl_hash_init_meta_page extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get num_tuples(): number { return this.$m.getF64(this.$o); }
  set num_tuples(v: number) { this.$m.setF64(this.$o, v); }
  get procid(): RegProcedure { return this.$m.getU32(this.$o + 8); }
  set procid(v: RegProcedure) { this.$m.setU32(this.$o + 8, v); }
  get ffactor(): number { return this.$m.getU16(this.$o + 12); }
  set ffactor(v: number) { this.$m.setU16(this.$o + 12, v); }
  static of(p: any): xl_hash_init_meta_page { return p === null || p.constructor === xl_hash_init_meta_page ? p : p.$m !== undefined ? new xl_hash_init_meta_page(p.$m, p.$o) : asView(xl_hash_init_meta_page, p); }
  static at(p: Ptr, i: number): xl_hash_init_meta_page { return new xl_hash_init_meta_page(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): xl_hash_init_meta_page { return new xl_hash_init_meta_page(p.$m, p.$o + n); }
  static alloc(n: number = 16): xl_hash_init_meta_page { const o = reserve(n); return new xl_hash_init_meta_page(reserved, o); }
  static palloc(n: number = 16): xl_hash_init_meta_page { const o = allocator.take(allocator.current(), n); return new xl_hash_init_meta_page(reserved, o); }
  static $size = 16;
}

/**
 * This is what we need to initialize bitmap page.
 *
 * This data record is used for XLOG_HASH_INIT_BITMAP_PAGE
 *
 * Backup Blk 0: bitmap page
 * Backup Blk 1: meta page
 */
export class xl_hash_init_bitmap_page extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get bmsize(): number { return this.$m.getU16(this.$o); }
  set bmsize(v: number) { this.$m.setU16(this.$o, v); }
  static of(p: any): xl_hash_init_bitmap_page { return p === null || p.constructor === xl_hash_init_bitmap_page ? p : p.$m !== undefined ? new xl_hash_init_bitmap_page(p.$m, p.$o) : asView(xl_hash_init_bitmap_page, p); }
  static at(p: Ptr, i: number): xl_hash_init_bitmap_page { return new xl_hash_init_bitmap_page(p.$m, p.$o + i * 2); }
  static from(p: Ptr, n: number): xl_hash_init_bitmap_page { return new xl_hash_init_bitmap_page(p.$m, p.$o + n); }
  static alloc(n: number = 2): xl_hash_init_bitmap_page { const o = reserve(n); return new xl_hash_init_bitmap_page(reserved, o); }
  static palloc(n: number = 2): xl_hash_init_bitmap_page { const o = allocator.take(allocator.current(), n); return new xl_hash_init_bitmap_page(reserved, o); }
  static $size = 2;
}

/**
 * This is what we need for index tuple deletion and to
 * update the meta page.
 *
 * This data record is used for XLOG_HASH_VACUUM_ONE_PAGE
 *
 * Backup Blk 0: primary bucket page
 * Backup Blk 1: meta page
 */
export class xl_hash_vacuum_one_page extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get snapshotConflictHorizon(): TransactionId { return this.$m.getU32(this.$o); }
  set snapshotConflictHorizon(v: TransactionId) { this.$m.setU32(this.$o, v); }
  get ntuples(): number { return this.$m.getU16(this.$o + 4); }
  set ntuples(v: number) { this.$m.setU16(this.$o + 4, v); }
  get isCatalogRel(): boolean { return this.$m.getBool(this.$o + 6); }
  set isCatalogRel(v: boolean) { this.$m.setBool(this.$o + 6, v); }
  offsets$at(i: number): OffsetNumber { return this.$m.getU16(this.$o + 8 + i * 2); }
  offsets$put(i: number, v: OffsetNumber): OffsetNumber { this.$m.setU16(this.$o + 8 + i * 2, v); return v; }
  get offsets(): Arr<OffsetNumber> { return arrIn(this.$m, this.$o + 8, "u16", -1) as any; }
  set offsets(v: Arr<OffsetNumber>) { setArr(this.offsets, v, -1); }
  static of(p: any): xl_hash_vacuum_one_page { return p === null || p.constructor === xl_hash_vacuum_one_page ? p : p.$m !== undefined ? new xl_hash_vacuum_one_page(p.$m, p.$o) : asView(xl_hash_vacuum_one_page, p); }
  static at(p: Ptr, i: number): xl_hash_vacuum_one_page { return new xl_hash_vacuum_one_page(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): xl_hash_vacuum_one_page { return new xl_hash_vacuum_one_page(p.$m, p.$o + n); }
  static alloc(n: number = 8): xl_hash_vacuum_one_page { const o = reserve(n); return new xl_hash_vacuum_one_page(reserved, o); }
  static palloc(n: number = 8): xl_hash_vacuum_one_page { const o = allocator.take(allocator.current(), n); return new xl_hash_vacuum_one_page(reserved, o); }
  static $size = 8;
}

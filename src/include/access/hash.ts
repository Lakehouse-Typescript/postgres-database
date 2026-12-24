import { ItemPointerData } from '../storage/itemptr.ts';
import { Arr, Layout, Mem, Ptr, Struct, View, allocator, arrIn, asView, bare, elemAt, reserve, reserved, setArr, zeroArr } from '../../runtime/c.ts';
import type { RegProcedure } from '../c.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { Buffer } from '../storage/buf.ts';
import type { OffsetNumber } from '../storage/off.ts';

export const HASH_DEFAULT_FILLFACTOR = 75;
export const HASH_MIN_FILLFACTOR = 10;
export const HASHNProcs = 3;
export const HASHOPTIONS_PROC = 3;
export const LH_BUCKET_PAGE = 2;
export const HASH_METAPAGE = 0;
export const HASH_NOLOCK = -1;
export const LH_META_PAGE = 8;
export const InvalidBucket = 4294967295;
export const LH_PAGE_HAS_DEAD_TUPLES = 128;
export const HASH_WRITE = 3;
export const LH_OVERFLOW_PAGE = 1;
export const LH_BUCKET_NEEDS_SPLIT_CLEANUP = 64;
export const LH_UNUSED_PAGE = 0;
export const HASHO_PAGE_ID = 65408;
export const LH_PAGE_TYPE = 15;
export const BITS_PER_MAP = 32;
export const LH_BITMAP_PAGE = 4;
export const ALL_SET = 4294967295;
export const HASH_MAX_BITMAPS = 1024;
export const HASH_READ = 1;
export const HASHSTANDARD_PROC = 1;
export const HASH_MAGIC = 105121344;
export const HASH_VERSION = 4;
export const BYTE_TO_BIT = 3;
export const LH_BUCKET_BEING_SPLIT = 32;
export const LH_BUCKET_BEING_POPULATED = 16;
export const INDEX_MOVED_BY_SPLIT_MASK = 8192;
export const HASH_SPLITPOINT_GROUPS_WITH_ONE_PHASE = 10;
export const HASH_SPLITPOINT_PHASE_BITS = 2;
export const HASH_SPLITPOINT_PHASE_MASK = 3;
export const HASHEXTENDED_PROC = 2;
export const HASH_MAX_SPLITPOINTS = 98;
export type Bucket = number;

/**
 * In an overflow page, hasho_prevblkno stores the block number of the previous
 * page in the bucket chain; in a bucket page, hasho_prevblkno stores the
 * hashm_maxbucket value as of the last time the bucket was last split, or
 * else as of the time the bucket was created.  The latter convention is used
 * to determine whether a cached copy of the metapage is too stale to be used
 * without needing to lock or pin the metapage.
 *
 * hasho_nextblkno is always the block number of the next page in the
 * bucket chain, or InvalidBlockNumber if there are no more such pages.
 */
export class HashPageOpaqueData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** see above */
  get hasho_prevblkno(): BlockNumber { return this.$m.getU32(this.$o); }
  set hasho_prevblkno(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  /** see above */
  get hasho_nextblkno(): BlockNumber { return this.$m.getU32(this.$o + 4); }
  set hasho_nextblkno(v: BlockNumber) { this.$m.setU32(this.$o + 4, v); }
  /** bucket number this pg belongs to */
  get hasho_bucket(): Bucket { return this.$m.getU32(this.$o + 8); }
  set hasho_bucket(v: Bucket) { this.$m.setU32(this.$o + 8, v); }
  /** page type code + flag bits, see above */
  get hasho_flag(): number { return this.$m.getU16(this.$o + 12); }
  set hasho_flag(v: number) { this.$m.setU16(this.$o + 12, v); }
  /** for identification of hash indexes */
  get hasho_page_id(): number { return this.$m.getU16(this.$o + 14); }
  set hasho_page_id(v: number) { this.$m.setU16(this.$o + 14, v); }
  static of(p: any): HashPageOpaqueData { return p === null || p.constructor === HashPageOpaqueData ? p : p.$m !== undefined ? new HashPageOpaqueData(p.$m, p.$o) : asView(HashPageOpaqueData, p); }
  static at(p: Ptr, i: number): HashPageOpaqueData { return new HashPageOpaqueData(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): HashPageOpaqueData { return new HashPageOpaqueData(p.$m, p.$o + n); }
  static alloc(n: number = 16): HashPageOpaqueData { const o = reserve(n); return new HashPageOpaqueData(reserved, o); }
  static palloc(n: number = 16): HashPageOpaqueData { const o = allocator.take(allocator.current(), n); return new HashPageOpaqueData(reserved, o); }
  static $size = 16;
}

export class HashScanPosItem extends bare(ItemPointerData) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** index item's location within page */
  get indexOffset(): OffsetNumber { return this.$m.getU16(this.$o + 6); }
  set indexOffset(v: OffsetNumber) { this.$m.setU16(this.$o + 6, v); }
  static of(p: any): HashScanPosItem { return p === null || p.constructor === HashScanPosItem ? p : p.$m !== undefined ? new HashScanPosItem(p.$m, p.$o) : asView(HashScanPosItem, p); }
  static at(p: Ptr, i: number): HashScanPosItem { return new HashScanPosItem(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): HashScanPosItem { return new HashScanPosItem(p.$m, p.$o + n); }
  static alloc(n: number = 8): HashScanPosItem { const o = reserve(n); return new HashScanPosItem(reserved, o); }
  static palloc(n: number = 8): HashScanPosItem { const o = allocator.take(allocator.current(), n); return new HashScanPosItem(reserved, o); }
  static $size = 8;
}

export class HashScanPosData extends Struct {
  /** if valid, the buffer is pinned */
  buf: Buffer = 0;
  /** current hash index page */
  currPage: BlockNumber = 0;
  /** next overflow page */
  nextPage: BlockNumber = 0;
  /** prev overflow or bucket page */
  prevPage: BlockNumber = 0;
  /** first valid index in items[] */
  firstItem: number = 0;
  /** last valid index in items[] */
  lastItem: number = 0;
  /** current index in items[] */
  itemIndex: number = 0;
  /** MUST BE LAST */
  items: HashScanPosItem = HashScanPosItem.array(408);
  $copy(s: any): void { this.buf = s.buf; this.currPage = s.currPage; this.nextPage = s.nextPage; this.prevPage = s.prevPage; this.firstItem = s.firstItem; this.lastItem = s.lastItem; this.itemIndex = s.itemIndex; setArr(this.items, s.items, 408); }
  $clear(): void { this.buf = 0; this.currPage = 0; this.nextPage = 0; this.prevPage = 0; this.firstItem = 0; this.lastItem = 0; this.itemIndex = 0; zeroArr(this.items, "mem", 408, null); }
  static at(p: HashScanPosData, i: number): HashScanPosData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 3292;
  static $layout: Layout = [["buf", 0, "i32", 0], ["currPage", 4, "u32", 0], ["nextPage", 8, "u32", 0], ["prevPage", 12, "u32", 0], ["firstItem", 16, "i32", 0], ["lastItem", 20, "i32", 0], ["itemIndex", 24, "i32", 0], ["items", 28, "mem[]", 408, () => HashScanPosItem]];
}

/** HashScanOpaqueData is private state for a hash index scan. */
export class HashScanOpaqueData extends Struct {
  hashso_sk_hash: number = 0;
  hashso_bucket_buf: Buffer = 0;
  hashso_split_bucket_buf: Buffer = 0;
  hashso_buc_populated: boolean = false;
  hashso_buc_split: boolean = false;
  /** currPos.items indexes of killed items */
  killedItems: Arr<number> = null;
  /** number of currently stored items */
  numKilled: number = 0;
  /** current position data */
  currPos: HashScanPosData = new HashScanPosData();
  $copy(s: any): void { this.hashso_sk_hash = s.hashso_sk_hash; this.hashso_bucket_buf = s.hashso_bucket_buf; this.hashso_split_bucket_buf = s.hashso_split_bucket_buf; this.hashso_buc_populated = s.hashso_buc_populated; this.hashso_buc_split = s.hashso_buc_split; this.killedItems = s.killedItems; this.numKilled = s.numKilled; this.currPos.$set(s.currPos); }
  $clear(): void { this.hashso_sk_hash = 0; this.hashso_bucket_buf = 0; this.hashso_split_bucket_buf = 0; this.hashso_buc_populated = false; this.hashso_buc_split = false; this.killedItems = null; this.numKilled = 0; this.currPos.$zero(); }
  static at(p: HashScanOpaqueData, i: number): HashScanOpaqueData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 3320;
  static $layout: Layout = [["hashso_sk_hash", 0, "u32", 0], ["hashso_bucket_buf", 4, "i32", 0], ["hashso_split_bucket_buf", 8, "i32", 0], ["hashso_buc_populated", 12, "bool", 0], ["hashso_buc_split", 13, "bool", 0], ["killedItems", 16, "ptr", 0], ["numKilled", 24, "i32", 0], ["currPos", 28, "obj", 0, () => HashScanPosData]];
}

export class HashMetaPageData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** magic no. for hash tables */
  get hashm_magic(): number { return this.$m.getU32(this.$o); }
  set hashm_magic(v: number) { this.$m.setU32(this.$o, v); }
  /** version ID */
  get hashm_version(): number { return this.$m.getU32(this.$o + 4); }
  set hashm_version(v: number) { this.$m.setU32(this.$o + 4, v); }
  /** number of tuples stored in the table */
  get hashm_ntuples(): number { return this.$m.getF64(this.$o + 8); }
  set hashm_ntuples(v: number) { this.$m.setF64(this.$o + 8, v); }
  /** target fill factor (tuples/bucket) */
  get hashm_ffactor(): number { return this.$m.getU16(this.$o + 16); }
  set hashm_ffactor(v: number) { this.$m.setU16(this.$o + 16, v); }
  /** index page size (bytes) */
  get hashm_bsize(): number { return this.$m.getU16(this.$o + 18); }
  set hashm_bsize(v: number) { this.$m.setU16(this.$o + 18, v); }
  get hashm_bmsize(): number { return this.$m.getU16(this.$o + 20); }
  set hashm_bmsize(v: number) { this.$m.setU16(this.$o + 20, v); }
  /** log2(bitmap array size in BITS) */
  get hashm_bmshift(): number { return this.$m.getU16(this.$o + 22); }
  set hashm_bmshift(v: number) { this.$m.setU16(this.$o + 22, v); }
  /** ID of maximum bucket in use */
  get hashm_maxbucket(): number { return this.$m.getU32(this.$o + 24); }
  set hashm_maxbucket(v: number) { this.$m.setU32(this.$o + 24, v); }
  /** mask to modulo into entire table */
  get hashm_highmask(): number { return this.$m.getU32(this.$o + 28); }
  set hashm_highmask(v: number) { this.$m.setU32(this.$o + 28, v); }
  /** mask to modulo into lower half of table */
  get hashm_lowmask(): number { return this.$m.getU32(this.$o + 32); }
  set hashm_lowmask(v: number) { this.$m.setU32(this.$o + 32, v); }
  get hashm_ovflpoint(): number { return this.$m.getU32(this.$o + 36); }
  set hashm_ovflpoint(v: number) { this.$m.setU32(this.$o + 36, v); }
  /** lowest-number free ovflpage (bit#) */
  get hashm_firstfree(): number { return this.$m.getU32(this.$o + 40); }
  set hashm_firstfree(v: number) { this.$m.setU32(this.$o + 40, v); }
  /** number of bitmap pages */
  get hashm_nmaps(): number { return this.$m.getU32(this.$o + 44); }
  set hashm_nmaps(v: number) { this.$m.setU32(this.$o + 44, v); }
  /** hash function id from pg_proc */
  get hashm_procid(): RegProcedure { return this.$m.getU32(this.$o + 48); }
  set hashm_procid(v: RegProcedure) { this.$m.setU32(this.$o + 48, v); }
  hashm_spares$at(i: number): number { return this.$m.getU32(this.$o + 52 + i * 4); }
  hashm_spares$put(i: number, v: number): number { this.$m.setU32(this.$o + 52 + i * 4, v); return v; }
  get hashm_spares(): Arr<number> { return arrIn(this.$m, this.$o + 52, "u32", 98) as any; }
  set hashm_spares(v: Arr<number>) { setArr(this.hashm_spares, v, 98); }
  /** blknos of ovfl bitmaps */
  hashm_mapp$at(i: number): BlockNumber { return this.$m.getU32(this.$o + 444 + i * 4); }
  hashm_mapp$put(i: number, v: BlockNumber): BlockNumber { this.$m.setU32(this.$o + 444 + i * 4, v); return v; }
  get hashm_mapp(): Arr<BlockNumber> { return arrIn(this.$m, this.$o + 444, "u32", 1024) as any; }
  set hashm_mapp(v: Arr<BlockNumber>) { setArr(this.hashm_mapp, v, 1024); }
  static of(p: any): HashMetaPageData { return p === null || p.constructor === HashMetaPageData ? p : p.$m !== undefined ? new HashMetaPageData(p.$m, p.$o) : asView(HashMetaPageData, p); }
  static at(p: Ptr, i: number): HashMetaPageData { return new HashMetaPageData(p.$m, p.$o + i * 4544); }
  static from(p: Ptr, n: number): HashMetaPageData { return new HashMetaPageData(p.$m, p.$o + n); }
  static alloc(n: number = 4544): HashMetaPageData { const o = reserve(n); return new HashMetaPageData(reserved, o); }
  static palloc(n: number = 4544): HashMetaPageData { const o = allocator.take(allocator.current(), n); return new HashMetaPageData(reserved, o); }
  static $size = 4544;
}

export class HashOptions extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get varlena_header_(): number { return this.$m.getI32(this.$o); }
  set varlena_header_(v: number) { this.$m.setI32(this.$o, v); }
  /** page fill factor in percent (0..100) */
  get fillfactor(): number { return this.$m.getI32(this.$o + 4); }
  set fillfactor(v: number) { this.$m.setI32(this.$o + 4, v); }
  static of(p: any): HashOptions { return p === null || p.constructor === HashOptions ? p : p.$m !== undefined ? new HashOptions(p.$m, p.$o) : asView(HashOptions, p); }
  static at(p: Ptr, i: number): HashOptions { return new HashOptions(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): HashOptions { return new HashOptions(p.$m, p.$o + n); }
  static alloc(n: number = 8): HashOptions { const o = reserve(n); return new HashOptions(reserved, o); }
  static palloc(n: number = 8): HashOptions { const o = allocator.take(allocator.current(), n); return new HashOptions(reserved, o); }
  static $size = 8;
}

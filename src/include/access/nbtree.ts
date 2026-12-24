import { ScanKeyData } from './skey.ts';
import { FullTransactionId } from './transam.ts';
import { ItemPointerData } from '../storage/itemptr.ts';
import { Arr, Datum, Layout, Mem, Ptr, Struct, View, allocArray, allocator, asView, bare, elemAt, fieldBox, memset, reserve, reserved, setArr, zeroArr } from '../../runtime/c.ts';
import type { IndexBulkDeleteCallback, IndexBulkDeleteResult, IndexVacuumInfo } from './genam.ts';
import type { IndexTupleData } from './itup.ts';
import type { ScanDirection } from './sdir.ts';
import type { XLogRecPtr } from './xlogdefs.ts';
import type { FmgrInfo } from '../fmgr.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { Buffer } from '../storage/buf.ts';
import type { LocationIndex } from '../storage/bufpage.ts';
import type { OffsetNumber } from '../storage/off.ts';
import type { SkipSupportData } from '../utils/skipsupport.ts';

export const BTREE_DEFAULT_FILLFACTOR = 90;
export const BTREE_MIN_FILLFACTOR = 10;
export const P_HIKEY = 1;
export const BTP_HAS_GARBAGE = 64;
export const BTREE_SINGLEVAL_FILLFACTOR = 96;
export const INDEX_ALT_TID_MASK = 8192;
export const BT_IS_POSTING = 8192;
export const BT_OFFSET_MASK = 4095;
export const BT_PIVOT_HEAP_TID_ATTR = 4096;
export const BT_WRITE = 3;
export const BT_READ = 1;
export const BTREE_METAPAGE = 0;
export const BTREE_NOVAC_VERSION = 3;
export const BTP_INCOMPLETE_SPLIT = 128;
export const BTP_ROOT = 2;
export const BTP_SPLIT_END = 32;
export const P_NONE = 0;
export const MaxTIDsPerBTreePage = 1358;
export const BTREE_MAGIC = 340322;
export const BTREE_VERSION = 4;
export const BTP_META = 8;
export const BTREE_MIN_VERSION = 2;
export const BTP_LEAF = 1;
export const BTP_HALF_DEAD = 16;
export const BTP_DELETED = 4;
export const BTP_HAS_FULLXID = 256;
export const SK_BT_INDOPTION_SHIFT = 24;
export const SK_BT_NULLS_FIRST = 33554432;
export const SK_BT_DESC = 16777216;
export const SK_BT_REQFWD = 65536;
export const SK_BT_REQBKWD = 131072;
export const SK_BT_SKIP = 262144;
export const BTORDER_PROC = 1;
export const SK_BT_MINVAL = 524288;
export const SK_BT_MAXVAL = 1048576;
export const SK_BT_NEXT = 2097152;
export const SK_BT_PRIOR = 4194304;
export const BTNProcs = 6;
export const BTOPTIONS_PROC = 5;
export const BTMaxItemSize = 2704;
export const PROGRESS_BTREE_PHASE_INDEXBUILD_TABLESCAN = 2;
export const PROGRESS_BTREE_PHASE_PERFORMSORT_1 = 3;
export const PROGRESS_BTREE_PHASE_PERFORMSORT_2 = 4;
export const PROGRESS_BTREE_PHASE_LEAF_LOAD = 5;
export const BTREE_NONLEAF_FILLFACTOR = 70;
export const P_FIRSTKEY = 2;
export const MAX_BT_CYCLE_ID = 65407;
export const BTMaxItemSizeNoHeapTid = 2712;
export const BTEQUALIMAGE_PROC = 4;
export const BTSORTSUPPORT_PROC = 2;
export const BTINRANGE_PROC = 3;
export const BTSKIPSUPPORT_PROC = 6;
export type BTCycleId = number;

export class BTPageOpaqueData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** left sibling, or P_NONE if leftmost */
  get btpo_prev(): BlockNumber { return this.$m.getU32(this.$o); }
  set btpo_prev(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  /** right sibling, or P_NONE if rightmost */
  get btpo_next(): BlockNumber { return this.$m.getU32(this.$o + 4); }
  set btpo_next(v: BlockNumber) { this.$m.setU32(this.$o + 4, v); }
  /** tree level --- zero for leaf pages */
  get btpo_level(): number { return this.$m.getU32(this.$o + 8); }
  set btpo_level(v: number) { this.$m.setU32(this.$o + 8, v); }
  /** flag bits, see below */
  get btpo_flags(): number { return this.$m.getU16(this.$o + 12); }
  set btpo_flags(v: number) { this.$m.setU16(this.$o + 12, v); }
  /** vacuum cycle ID of latest split */
  get btpo_cycleid(): BTCycleId { return this.$m.getU16(this.$o + 14); }
  set btpo_cycleid(v: BTCycleId) { this.$m.setU16(this.$o + 14, v); }
  static of(p: any): BTPageOpaqueData { return p === null || p.constructor === BTPageOpaqueData ? p : p.$m !== undefined ? new BTPageOpaqueData(p.$m, p.$o) : asView(BTPageOpaqueData, p); }
  static at(p: Ptr, i: number): BTPageOpaqueData { return new BTPageOpaqueData(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): BTPageOpaqueData { return new BTPageOpaqueData(p.$m, p.$o + n); }
  static alloc(n: number = 16): BTPageOpaqueData { const o = reserve(n); return new BTPageOpaqueData(reserved, o); }
  static palloc(n: number = 16): BTPageOpaqueData { const o = allocator.take(allocator.current(), n); return new BTPageOpaqueData(reserved, o); }
  static $size = 16;
}

export class BTMetaPageData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** should contain BTREE_MAGIC */
  get btm_magic(): number { return this.$m.getU32(this.$o); }
  set btm_magic(v: number) { this.$m.setU32(this.$o, v); }
  /** nbtree version (always <= BTREE_VERSION) */
  get btm_version(): number { return this.$m.getU32(this.$o + 4); }
  set btm_version(v: number) { this.$m.setU32(this.$o + 4, v); }
  /** current root location */
  get btm_root(): BlockNumber { return this.$m.getU32(this.$o + 8); }
  set btm_root(v: BlockNumber) { this.$m.setU32(this.$o + 8, v); }
  /** tree level of the root page */
  get btm_level(): number { return this.$m.getU32(this.$o + 12); }
  set btm_level(v: number) { this.$m.setU32(this.$o + 12, v); }
  /** current "fast" root location */
  get btm_fastroot(): BlockNumber { return this.$m.getU32(this.$o + 16); }
  set btm_fastroot(v: BlockNumber) { this.$m.setU32(this.$o + 16, v); }
  /** tree level of the "fast" root page */
  get btm_fastlevel(): number { return this.$m.getU32(this.$o + 20); }
  set btm_fastlevel(v: number) { this.$m.setU32(this.$o + 20, v); }
  get btm_last_cleanup_num_delpages(): number { return this.$m.getU32(this.$o + 24); }
  set btm_last_cleanup_num_delpages(v: number) { this.$m.setU32(this.$o + 24, v); }
  get btm_last_cleanup_num_heap_tuples(): number { return this.$m.getF64(this.$o + 32); }
  set btm_last_cleanup_num_heap_tuples(v: number) { this.$m.setF64(this.$o + 32, v); }
  /** are all columns "equalimage"? */
  get btm_allequalimage(): boolean { return this.$m.getBool(this.$o + 40); }
  set btm_allequalimage(v: boolean) { this.$m.setBool(this.$o + 40, v); }
  static of(p: any): BTMetaPageData { return p === null || p.constructor === BTMetaPageData ? p : p.$m !== undefined ? new BTMetaPageData(p.$m, p.$o) : asView(BTMetaPageData, p); }
  static at(p: Ptr, i: number): BTMetaPageData { return new BTMetaPageData(p.$m, p.$o + i * 48); }
  static from(p: Ptr, n: number): BTMetaPageData { return new BTMetaPageData(p.$m, p.$o + n); }
  static alloc(n: number = 48): BTMetaPageData { const o = reserve(n); return new BTMetaPageData(reserved, o); }
  static palloc(n: number = 48): BTMetaPageData { const o = allocator.take(allocator.current(), n); return new BTMetaPageData(reserved, o); }
  static $size = 48;
}

/** BTDeletedPageData is the page contents of a deleted page */
export class BTDeletedPageData extends bare(FullTransactionId) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }

  static of(p: any): BTDeletedPageData { return p === null || p.constructor === BTDeletedPageData ? p : p.$m !== undefined ? new BTDeletedPageData(p.$m, p.$o) : asView(BTDeletedPageData, p); }
  static at(p: Ptr, i: number): BTDeletedPageData { return new BTDeletedPageData(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): BTDeletedPageData { return new BTDeletedPageData(p.$m, p.$o + n); }
  static alloc(n: number = 8): BTDeletedPageData { const o = reserve(n); return new BTDeletedPageData(reserved, o); }
  static palloc(n: number = 8): BTDeletedPageData { const o = allocator.take(allocator.current(), n); return new BTDeletedPageData(reserved, o); }
  static $size = 8;
}

/**
 * BTVacState and BTPendingFSM are private nbtree.c state used during VACUUM.
 * They are exported for use by page deletion related code in nbtpage.c.
 */
export class BTPendingFSM extends Struct {
  /** Page deleted by current VACUUM */
  target: BlockNumber = 0;
  /** Page's BTDeletedPageData.safexid */
  safexid: FullTransactionId = FullTransactionId.alloc();
  $copy(s: any): void { this.target = s.target; this.safexid.$set(s.safexid); }
  $clear(): void { this.target = 0; memset(this.safexid, 0, FullTransactionId.$size); }
  static at(p: BTPendingFSM, i: number): BTPendingFSM { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["target", 0, "u32", 0], ["safexid", 8, "mem", 0, () => FullTransactionId]];
}

export class BTVacState extends Struct {
  info: IndexVacuumInfo = null;
  stats: IndexBulkDeleteResult = null;
  callback: IndexBulkDeleteCallback = null;
  callback_state: any = null;
  cycleid: BTCycleId = 0;
  pagedelcontext: MemoryContextData = null;
  /** pendingpages space (in # elements) */
  bufsize: number = 0;
  /** max bufsize that respects work_mem */
  maxbufsize: number = 0;
  /** One entry per newly deleted page */
  pendingpages: BTPendingFSM = null;
  /** current # valid pendingpages */
  npendingpages: number = 0;
  $copy(s: any): void { this.info = s.info; this.stats = s.stats; this.callback = s.callback; this.callback_state = s.callback_state; this.cycleid = s.cycleid; this.pagedelcontext = s.pagedelcontext; this.bufsize = s.bufsize; this.maxbufsize = s.maxbufsize; this.pendingpages = s.pendingpages; this.npendingpages = s.npendingpages; }
  $clear(): void { this.info = null; this.stats = null; this.callback = null; this.callback_state = null; this.cycleid = 0; this.pagedelcontext = null; this.bufsize = 0; this.maxbufsize = 0; this.pendingpages = null; this.npendingpages = 0; }
  static at(p: BTVacState, i: number): BTVacState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["info", 0, "ptr", 0], ["stats", 8, "ptr", 0], ["callback", 16, "ptr", 0], ["callback_state", 24, "ptr", 0], ["cycleid", 32, "u16", 0], ["pagedelcontext", 40, "ptr", 0], ["bufsize", 48, "i32", 0], ["maxbufsize", 52, "i32", 0], ["pendingpages", 56, "ptr", 0], ["npendingpages", 64, "i32", 0]];
}

/**
 * BTStackData -- As we descend a tree, we push the location of pivot
 * tuples whose downlink we are about to follow onto a private stack.  If
 * we split a leaf, we use this stack to walk back up the tree and insert
 * data into its parent page at the correct location.  We also have to
 * recursively insert into the grandparent page if and when the parent page
 * splits.  Our private stack can become stale due to concurrent page
 * splits and page deletions, but it should never give us an irredeemably
 * bad picture.
 */
export class BTStackData extends Struct {
  bts_blkno: BlockNumber = 0;
  bts_offset: OffsetNumber = 0;
  bts_parent: BTStackData = null;
  $copy(s: any): void { this.bts_blkno = s.bts_blkno; this.bts_offset = s.bts_offset; this.bts_parent = s.bts_parent; }
  $clear(): void { this.bts_blkno = 0; this.bts_offset = 0; this.bts_parent = null; }
  static at(p: BTStackData, i: number): BTStackData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["bts_blkno", 0, "u32", 0], ["bts_offset", 4, "u16", 0], ["bts_parent", 8, "ptr", 0]];
}

/**
 * BTScanInsertData is the btree-private state needed to find an initial
 * position for an indexscan, or to insert new tuples -- an "insertion
 * scankey" (not to be confused with a search scankey).  It's used to descend
 * a B-Tree using _bt_search.
 *
 * heapkeyspace indicates if we expect all keys in the index to be physically
 * unique because heap TID is used as a tiebreaker attribute, and if index may
 * have truncated key attributes in pivot tuples.  This is actually a property
 * of the index relation itself (not an indexscan).  heapkeyspace indexes are
 * indexes whose version is >= version 4.  It's convenient to keep this close
 * by, rather than accessing the metapage repeatedly.
 *
 * allequalimage is set to indicate that deduplication is safe for the index.
 * This is also a property of the index relation rather than an indexscan.
 *
 * anynullkeys indicates if any of the keys had NULL value when scankey was
 * built from index tuple (note that already-truncated tuple key attributes
 * set NULL as a placeholder key value, which also affects value of
 * anynullkeys).  This is a convenience for unique index non-pivot tuple
 * insertion, which usually temporarily unsets scantid, but shouldn't iff
 * anynullkeys is true.  Value generally matches non-pivot tuple's HasNulls
 * bit, but may not when inserting into an INCLUDE index (tuple header value
 * is affected by the NULL-ness of both key and non-key attributes).
 *
 * See comments in _bt_first for an explanation of the nextkey and backward
 * fields.
 *
 * scantid is the heap TID that is used as a final tiebreaker attribute.  It
 * is set to NULL when index scan doesn't need to find a position for a
 * specific physical tuple.  Must be set when inserting new tuples into
 * heapkeyspace indexes, since every tuple in the tree unambiguously belongs
 * in one exact position (it's never set with !heapkeyspace indexes, though).
 * Despite the representational difference, nbtree search code considers
 * scantid to be just another insertion scankey attribute.
 *
 * scankeys is an array of scan key entries for attributes that are compared
 * before scantid (user-visible attributes).  keysz is the size of the array.
 * During insertion, there must be a scan key for every attribute, but when
 * starting a regular index scan some can be omitted.  The array is used as a
 * flexible array member, though it's sized in a way that makes it possible to
 * use stack allocations.  See nbtree/README for full details.
 */
export class BTScanInsertData extends Struct {
  heapkeyspace$v: boolean = false;
  heapkeyspace$p: Arr<boolean> = null;
  get heapkeyspace(): boolean { const p = this.heapkeyspace$p; return p === null ? this.heapkeyspace$v : p[0]; }
  set heapkeyspace(v: boolean) { const p = this.heapkeyspace$p; if (p === null) this.heapkeyspace$v = v; else p[0] = v; }
  get heapkeyspace$(): Arr<boolean> { return (this.heapkeyspace$p ??= fieldBox(this.heapkeyspace$v, "bool")); }
  allequalimage$v: boolean = false;
  allequalimage$p: Arr<boolean> = null;
  get allequalimage(): boolean { const p = this.allequalimage$p; return p === null ? this.allequalimage$v : p[0]; }
  set allequalimage(v: boolean) { const p = this.allequalimage$p; if (p === null) this.allequalimage$v = v; else p[0] = v; }
  get allequalimage$(): Arr<boolean> { return (this.allequalimage$p ??= fieldBox(this.allequalimage$v, "bool")); }
  anynullkeys: boolean = false;
  nextkey: boolean = false;
  /** backward index scan? */
  backward: boolean = false;
  /** tiebreaker for scankeys */
  scantid: ItemPointerData = null;
  /** Size of scankeys array */
  keysz: number = 0;
  /** Must appear last */
  scankeys: ScanKeyData[] = allocArray(ScanKeyData, 32);
  $copy(s: any): void { this.heapkeyspace = s.heapkeyspace; this.allequalimage = s.allequalimage; this.anynullkeys = s.anynullkeys; this.nextkey = s.nextkey; this.backward = s.backward; this.scantid = s.scantid; this.keysz = s.keysz; setArr(this.scankeys, s.scankeys, 32); }
  $clear(): void { this.heapkeyspace = false; this.allequalimage = false; this.anynullkeys = false; this.nextkey = false; this.backward = false; this.scantid = null; this.keysz = 0; zeroArr(this.scankeys, "obj", 32, null); }
  static at(p: BTScanInsertData, i: number): BTScanInsertData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 2328;
  static $layout: Layout = [["heapkeyspace", 0, "bool", 0], ["allequalimage", 1, "bool", 0], ["anynullkeys", 2, "bool", 0], ["nextkey", 3, "bool", 0], ["backward", 4, "bool", 0], ["scantid", 8, "ptr", 0], ["keysz", 16, "i32", 0], ["scankeys", 24, "obj[]", 32, () => ScanKeyData]];
}

/**
 * BTInsertStateData is a working area used during insertion.
 *
 * This is filled in after descending the tree to the first leaf page the new
 * tuple might belong on.  Tracks the current position while performing
 * uniqueness check, before we have determined which exact page to insert
 * to.
 *
 * (This should be private to nbtinsert.c, but it's also used by
 * _bt_binsrch_insert)
 */
export class BTInsertStateData extends Struct {
  /** Item we're inserting */
  itup: IndexTupleData = null;
  /** Size of itup -- should be MAXALIGN()'d */
  itemsz: number = 0;
  /** Insertion scankey */
  itup_key: BTScanInsertData = null;
  buf$v: Buffer = 0;
  buf$p: Arr<Buffer> = null;
  get buf(): Buffer { const p = this.buf$p; return p === null ? this.buf$v : p[0]; }
  set buf(v: Buffer) { const p = this.buf$p; if (p === null) this.buf$v = v; else p[0] = v; }
  get buf$(): Arr<Buffer> { return (this.buf$p ??= fieldBox(this.buf$v, "i32")); }
  bounds_valid: boolean = false;
  low: OffsetNumber = 0;
  stricthigh: OffsetNumber = 0;
  postingoff: number = 0;
  $copy(s: any): void { this.itup = s.itup; this.itemsz = s.itemsz; this.itup_key = s.itup_key; this.buf = s.buf; this.bounds_valid = s.bounds_valid; this.low = s.low; this.stricthigh = s.stricthigh; this.postingoff = s.postingoff; }
  $clear(): void { this.itup = null; this.itemsz = 0; this.itup_key = null; this.buf = 0; this.bounds_valid = false; this.low = 0; this.stricthigh = 0; this.postingoff = 0; }
  static at(p: BTInsertStateData, i: number): BTInsertStateData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["itup", 0, "ptr", 0], ["itemsz", 8, "un64", 0], ["itup_key", 16, "ptr", 0], ["buf", 24, "i32", 0], ["bounds_valid", 28, "bool", 0], ["low", 30, "u16", 0], ["stricthigh", 32, "u16", 0], ["postingoff", 36, "i32", 0]];
}

/**
 * State used to representing an individual pending tuple during
 * deduplication.
 */
export class BTDedupInterval extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get baseoff(): OffsetNumber { return this.$m.getU16(this.$o); }
  set baseoff(v: OffsetNumber) { this.$m.setU16(this.$o, v); }
  get nitems(): number { return this.$m.getU16(this.$o + 2); }
  set nitems(v: number) { this.$m.setU16(this.$o + 2, v); }
  static of(p: any): BTDedupInterval { return p === null || p.constructor === BTDedupInterval ? p : p.$m !== undefined ? new BTDedupInterval(p.$m, p.$o) : asView(BTDedupInterval, p); }
  static at(p: Ptr, i: number): BTDedupInterval { return new BTDedupInterval(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): BTDedupInterval { return new BTDedupInterval(p.$m, p.$o + n); }
  static alloc(n: number = 4): BTDedupInterval { const o = reserve(n); return new BTDedupInterval(reserved, o); }
  static palloc(n: number = 4): BTDedupInterval { const o = allocator.take(allocator.current(), n); return new BTDedupInterval(reserved, o); }
  static $size = 4;
}

/**
 * BTDedupStateData is a working area used during deduplication.
 *
 * The status info fields track the state of a whole-page deduplication pass.
 * State about the current pending posting list is also tracked.
 *
 * A pending posting list is comprised of a contiguous group of equal items
 * from the page, starting from page offset number 'baseoff'.  This is the
 * offset number of the "base" tuple for new posting list.  'nitems' is the
 * current total number of existing items from the page that will be merged to
 * make a new posting list tuple, including the base tuple item.  (Existing
 * items may themselves be posting list tuples, or regular non-pivot tuples.)
 *
 * The total size of the existing tuples to be freed when pending posting list
 * is processed gets tracked by 'phystupsize'.  This information allows
 * deduplication to calculate the space saving for each new posting list
 * tuple, and for the entire pass over the page as a whole.
 */
export class BTDedupStateData extends Struct {
  /** Still deduplicating page? */
  deduplicate: boolean = false;
  /** Number of max-sized tuples so far */
  nmaxitems: number = 0;
  /** Limit on size of final tuple */
  maxpostingsize: number = 0;
  /** Use to form new posting list */
  base: IndexTupleData = null;
  /** page offset of base */
  baseoff: OffsetNumber = 0;
  /** base size without original posting list */
  basetupsize: number = 0;
  /** Heap TIDs in pending posting list */
  htids: ItemPointerData = null;
  /** Number of heap TIDs in htids array */
  nhtids: number = 0;
  /** Number of existing tuples/line pointers */
  nitems: number = 0;
  /** Includes line pointer overhead */
  phystupsize: number = 0;
  /** current number of intervals in array */
  nintervals: number = 0;
  intervals: BTDedupInterval = BTDedupInterval.array(408);
  $copy(s: any): void { this.deduplicate = s.deduplicate; this.nmaxitems = s.nmaxitems; this.maxpostingsize = s.maxpostingsize; this.base = s.base; this.baseoff = s.baseoff; this.basetupsize = s.basetupsize; this.htids = s.htids; this.nhtids = s.nhtids; this.nitems = s.nitems; this.phystupsize = s.phystupsize; this.nintervals = s.nintervals; setArr(this.intervals, s.intervals, 408); }
  $clear(): void { this.deduplicate = false; this.nmaxitems = 0; this.maxpostingsize = 0; this.base = null; this.baseoff = 0; this.basetupsize = 0; this.htids = null; this.nhtids = 0; this.nitems = 0; this.phystupsize = 0; this.nintervals = 0; zeroArr(this.intervals, "mem", 408, null); }
  static at(p: BTDedupStateData, i: number): BTDedupStateData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1704;
  static $layout: Layout = [["deduplicate", 0, "bool", 0], ["nmaxitems", 4, "i32", 0], ["maxpostingsize", 8, "un64", 0], ["base", 16, "ptr", 0], ["baseoff", 24, "u16", 0], ["basetupsize", 32, "un64", 0], ["htids", 40, "ptr", 0], ["nhtids", 48, "i32", 0], ["nitems", 52, "i32", 0], ["phystupsize", 56, "un64", 0], ["nintervals", 64, "i32", 0], ["intervals", 68, "mem[]", 408, () => BTDedupInterval]];
}

/**
 * BTVacuumPostingData is state that represents how to VACUUM (or delete) a
 * posting list tuple when some (though not all) of its TIDs are to be
 * deleted.
 *
 * Convention is that itup field is the original posting list tuple on input,
 * and palloc()'d final tuple used to overwrite existing tuple on output.
 */
export class BTVacuumPostingData extends Struct {
  itup: IndexTupleData = null;
  updatedoffset: OffsetNumber = 0;
  ndeletedtids: number = 0;
  deletetids: Arr<number> = null;
  $copy(s: any): void { this.itup = s.itup; this.updatedoffset = s.updatedoffset; this.ndeletedtids = s.ndeletedtids; }
  $clear(): void { this.itup = null; this.updatedoffset = 0; this.ndeletedtids = 0; }
  static at(p: BTVacuumPostingData, i: number): BTVacuumPostingData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["itup", 0, "ptr", 0], ["updatedoffset", 8, "u16", 0], ["ndeletedtids", 10, "u16", 0], ["deletetids", 12, "u16[]", -1]];
}

export class BTScanPosItem extends bare(ItemPointerData) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** index item's location within page */
  get indexOffset(): OffsetNumber { return this.$m.getU16(this.$o + 6); }
  set indexOffset(v: OffsetNumber) { this.$m.setU16(this.$o + 6, v); }
  /** IndexTuple's offset in workspace, if any */
  get tupleOffset(): LocationIndex { return this.$m.getU16(this.$o + 8); }
  set tupleOffset(v: LocationIndex) { this.$m.setU16(this.$o + 8, v); }
  static of(p: any): BTScanPosItem { return p === null || p.constructor === BTScanPosItem ? p : p.$m !== undefined ? new BTScanPosItem(p.$m, p.$o) : asView(BTScanPosItem, p); }
  static at(p: Ptr, i: number): BTScanPosItem { return new BTScanPosItem(p.$m, p.$o + i * 10); }
  static from(p: Ptr, n: number): BTScanPosItem { return new BTScanPosItem(p.$m, p.$o + n); }
  static alloc(n: number = 10): BTScanPosItem { const o = reserve(n); return new BTScanPosItem(reserved, o); }
  static palloc(n: number = 10): BTScanPosItem { const o = allocator.take(allocator.current(), n); return new BTScanPosItem(reserved, o); }
  static $size = 10;
}

export class BTScanPosData extends Struct {
  /** currPage buf (invalid means unpinned) */
  buf$v: Buffer = 0;
  buf$p: Arr<Buffer> = null;
  get buf(): Buffer { const p = this.buf$p; return p === null ? this.buf$v : p[0]; }
  set buf(v: Buffer) { const p = this.buf$p; if (p === null) this.buf$v = v; else p[0] = v; }
  get buf$(): Arr<Buffer> { return (this.buf$p ??= fieldBox(this.buf$v, "i32")); }
  /** page referenced by items array */
  currPage: BlockNumber = 0;
  /** currPage's left link */
  prevPage: BlockNumber = 0;
  /** currPage's right link */
  nextPage: BlockNumber = 0;
  /** currPage's LSN (when so->dropPin) */
  lsn: XLogRecPtr = 0;
  dir: ScanDirection = 0;
  nextTupleOffset: number = 0;
  moreLeft: boolean = false;
  moreRight: boolean = false;
  /** first valid index in items[] */
  firstItem: number = 0;
  /** last valid index in items[] */
  lastItem: number = 0;
  /** current index in items[] */
  itemIndex: number = 0;
  /** MUST BE LAST */
  items: BTScanPosItem = BTScanPosItem.array(1358);
  $copy(s: any): void { this.buf = s.buf; this.currPage = s.currPage; this.prevPage = s.prevPage; this.nextPage = s.nextPage; this.lsn = s.lsn; this.dir = s.dir; this.nextTupleOffset = s.nextTupleOffset; this.moreLeft = s.moreLeft; this.moreRight = s.moreRight; this.firstItem = s.firstItem; this.lastItem = s.lastItem; this.itemIndex = s.itemIndex; setArr(this.items, s.items, 1358); }
  $clear(): void { this.buf = 0; this.currPage = 0; this.prevPage = 0; this.nextPage = 0; this.lsn = 0; this.dir = 0; this.nextTupleOffset = 0; this.moreLeft = false; this.moreRight = false; this.firstItem = 0; this.lastItem = 0; this.itemIndex = 0; zeroArr(this.items, "mem", 1358, null); }
  static at(p: BTScanPosData, i: number): BTScanPosData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 13632;
  static $layout: Layout = [["buf", 0, "i32", 0], ["currPage", 4, "u32", 0], ["prevPage", 8, "u32", 0], ["nextPage", 12, "u32", 0], ["lsn", 16, "un64", 0], ["dir", 24, "e32", 0], ["nextTupleOffset", 28, "i32", 0], ["moreLeft", 32, "bool", 0], ["moreRight", 33, "bool", 0], ["firstItem", 36, "i32", 0], ["lastItem", 40, "i32", 0], ["itemIndex", 44, "i32", 0], ["items", 48, "mem[]", 1358, () => BTScanPosItem]];
}

/** We need one of these for each equality-type SK_SEARCHARRAY scan key */
export class BTArrayKeyInfo extends Struct {
  /** index of associated key in keyData */
  scan_key: number = 0;
  /** number of elems (-1 means skip array) */
  num_elems$v: number = 0;
  num_elems$p: Arr<number> = null;
  get num_elems(): number { const p = this.num_elems$p; return p === null ? this.num_elems$v : p[0]; }
  set num_elems(v: number) { const p = this.num_elems$p; if (p === null) this.num_elems$v = v; else p[0] = v; }
  get num_elems$(): Arr<number> { return (this.num_elems$p ??= fieldBox(this.num_elems$v, "i32")); }
  /** array of num_elems Datums */
  elem_values: Arr<Datum> = null;
  /** index of current element in elem_values */
  cur_elem: number = 0;
  /** attr's length, in bytes */
  attlen: number = 0;
  /** attr's FormData_pg_attribute.attbyval */
  attbyval: boolean = false;
  /** NULL is lowest/highest element? */
  null_elem: boolean = false;
  /** skip support (NULL if opclass lacks it) */
  sksup: SkipSupportData = null;
  /** array's > or >= lower bound */
  low_compare: ScanKeyData = null;
  /** array's < or <= upper bound */
  high_compare: ScanKeyData = null;
  $copy(s: any): void { this.scan_key = s.scan_key; this.num_elems = s.num_elems; this.elem_values = s.elem_values; this.cur_elem = s.cur_elem; this.attlen = s.attlen; this.attbyval = s.attbyval; this.null_elem = s.null_elem; this.sksup = s.sksup; this.low_compare = s.low_compare; this.high_compare = s.high_compare; }
  $clear(): void { this.scan_key = 0; this.num_elems = 0; this.elem_values = null; this.cur_elem = 0; this.attlen = 0; this.attbyval = false; this.null_elem = false; this.sksup = null; this.low_compare = null; this.high_compare = null; }
  static at(p: BTArrayKeyInfo, i: number): BTArrayKeyInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["scan_key", 0, "i32", 0], ["num_elems", 4, "i32", 0], ["elem_values", 8, "ptr", 0], ["cur_elem", 16, "i32", 0], ["attlen", 20, "i16", 0], ["attbyval", 22, "bool", 0], ["null_elem", 23, "bool", 0], ["sksup", 24, "ptr", 0], ["low_compare", 32, "ptr", 0], ["high_compare", 40, "ptr", 0]];
}

export class BTScanOpaqueData extends Struct {
  /** false if qual can never be satisfied */
  qual_ok: boolean = false;
  /** number of preprocessed scan keys */
  numberOfKeys: number = 0;
  /** array of preprocessed scan keys */
  keyData: ScanKeyData = null;
  /** number of equality-type array keys */
  numArrayKeys: number = 0;
  /** At least one skip array in arrayKeys[]? */
  skipScan: boolean = false;
  /** New prim scan to continue in current dir? */
  needPrimScan: boolean = false;
  /** Check scan not still behind on next page? */
  scanBehind$v: boolean = false;
  scanBehind$p: Arr<boolean> = null;
  get scanBehind(): boolean { const p = this.scanBehind$p; return p === null ? this.scanBehind$v : p[0]; }
  set scanBehind(v: boolean) { const p = this.scanBehind$p; if (p === null) this.scanBehind$v = v; else p[0] = v; }
  get scanBehind$(): Arr<boolean> { return (this.scanBehind$p ??= fieldBox(this.scanBehind$v, "bool")); }
  /** scanBehind opposite-scan-dir check? */
  oppositeDirCheck: boolean = false;
  /** info about each equality-type array key */
  arrayKeys: BTArrayKeyInfo = null;
  /** ORDER procs for required equality keys */
  orderProcs: FmgrInfo = null;
  /** scan-lifespan context for array data */
  arrayContext: MemoryContextData = null;
  /** currPos.items indexes of killed items */
  killedItems: Arr<number> = null;
  /** number of currently stored items */
  numKilled: number = 0;
  /** drop leaf pin before btgettuple returns? */
  dropPin: boolean = false;
  /** tuple storage for currPos */
  currTuples: Ptr = null;
  /** tuple storage for markPos */
  markTuples: Ptr = null;
  /** itemIndex, or -1 if not valid */
  markItemIndex: number = 0;
  /** current position data */
  currPos: BTScanPosData = new BTScanPosData();
  /** marked position, if any */
  markPos: BTScanPosData = new BTScanPosData();
  $copy(s: any): void { this.qual_ok = s.qual_ok; this.numberOfKeys = s.numberOfKeys; this.keyData = s.keyData; this.numArrayKeys = s.numArrayKeys; this.skipScan = s.skipScan; this.needPrimScan = s.needPrimScan; this.scanBehind = s.scanBehind; this.oppositeDirCheck = s.oppositeDirCheck; this.arrayKeys = s.arrayKeys; this.orderProcs = s.orderProcs; this.arrayContext = s.arrayContext; this.killedItems = s.killedItems; this.numKilled = s.numKilled; this.dropPin = s.dropPin; this.currTuples = s.currTuples; this.markTuples = s.markTuples; this.markItemIndex = s.markItemIndex; this.currPos.$set(s.currPos); this.markPos.$set(s.markPos); }
  $clear(): void { this.qual_ok = false; this.numberOfKeys = 0; this.keyData = null; this.numArrayKeys = 0; this.skipScan = false; this.needPrimScan = false; this.scanBehind = false; this.oppositeDirCheck = false; this.arrayKeys = null; this.orderProcs = null; this.arrayContext = null; this.killedItems = null; this.numKilled = 0; this.dropPin = false; this.currTuples = null; this.markTuples = null; this.markItemIndex = 0; this.currPos.$zero(); this.markPos.$zero(); }
  static at(p: BTScanOpaqueData, i: number): BTScanOpaqueData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 27352;
  static $layout: Layout = [["qual_ok", 0, "bool", 0], ["numberOfKeys", 4, "i32", 0], ["keyData", 8, "ptr", 0], ["numArrayKeys", 16, "i32", 0], ["skipScan", 20, "bool", 0], ["needPrimScan", 21, "bool", 0], ["scanBehind", 22, "bool", 0], ["oppositeDirCheck", 23, "bool", 0], ["arrayKeys", 24, "ptr", 0], ["orderProcs", 32, "ptr", 0], ["arrayContext", 40, "ptr", 0], ["killedItems", 48, "ptr", 0], ["numKilled", 56, "i32", 0], ["dropPin", 60, "bool", 0], ["currTuples", 64, "ptr", 0], ["markTuples", 72, "ptr", 0], ["markItemIndex", 80, "i32", 0], ["currPos", 88, "obj", 0, () => BTScanPosData], ["markPos", 13720, "obj", 0, () => BTScanPosData]];
}

export class BTOptions extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get varlena_header_(): number { return this.$m.getI32(this.$o); }
  set varlena_header_(v: number) { this.$m.setI32(this.$o, v); }
  /** page fill factor in percent (0..100) */
  get fillfactor(): number { return this.$m.getI32(this.$o + 4); }
  set fillfactor(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** deprecated */
  get vacuum_cleanup_index_scale_factor(): number { return this.$m.getF64(this.$o + 8); }
  set vacuum_cleanup_index_scale_factor(v: number) { this.$m.setF64(this.$o + 8, v); }
  /** Try to deduplicate items? */
  get deduplicate_items(): boolean { return this.$m.getBool(this.$o + 16); }
  set deduplicate_items(v: boolean) { this.$m.setBool(this.$o + 16, v); }
  static of(p: any): BTOptions { return p === null || p.constructor === BTOptions ? p : p.$m !== undefined ? new BTOptions(p.$m, p.$o) : asView(BTOptions, p); }
  static at(p: Ptr, i: number): BTOptions { return new BTOptions(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): BTOptions { return new BTOptions(p.$m, p.$o + n); }
  static alloc(n: number = 24): BTOptions { const o = reserve(n); return new BTOptions(reserved, o); }
  static palloc(n: number = 24): BTOptions { const o = allocator.take(allocator.current(), n); return new BTOptions(reserved, o); }
  static $size = 24;
}

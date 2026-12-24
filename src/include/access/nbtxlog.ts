import { FullTransactionId } from './transam.ts';
import { RelFileLocator } from '../storage/relfilelocator.ts';
import { Mem, Ptr, View, allocator, asView, bare, reserve, reserved } from '../../runtime/c.ts';
import type { TransactionId } from '../c.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { OffsetNumber } from '../storage/off.ts';

export const SizeOfBtreeDedup = 2;
export const XLOG_BTREE_DEDUP = 96;
export const SizeOfBtreeInsert = 2;
export const XLOG_BTREE_INSERT_LEAF = 0;
export const XLOG_BTREE_INSERT_POST = 80;
export const XLOG_BTREE_INSERT_UPPER = 16;
export const XLOG_BTREE_INSERT_META = 32;
export const SizeOfBtreeSplit = 10;
export const XLOG_BTREE_SPLIT_L = 48;
export const XLOG_BTREE_SPLIT_R = 64;
export const SizeOfBtreeNewroot = 8;
export const XLOG_BTREE_NEWROOT = 160;
export const XLOG_BTREE_META_CLEANUP = 224;
export const SizeOfBtreeReusePage = 25;
export const XLOG_BTREE_REUSE_PAGE = 208;
export const SizeOfBtreeVacuum = 4;
export const XLOG_BTREE_VACUUM = 192;
export const SizeOfBtreeDelete = 9;
export const XLOG_BTREE_DELETE = 112;
export const SizeOfBtreeUpdate = 2;
export const SizeOfBtreeMarkPageHalfDead = 20;
export const XLOG_BTREE_MARK_PAGE_HALFDEAD = 176;
export const SizeOfBtreeUnlinkPage = 36;
export const XLOG_BTREE_UNLINK_PAGE_META = 144;
export const XLOG_BTREE_UNLINK_PAGE = 128;

/** All that we need to regenerate the meta-data page */
export class xl_btree_metadata extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get version(): number { return this.$m.getU32(this.$o); }
  set version(v: number) { this.$m.setU32(this.$o, v); }
  get root(): BlockNumber { return this.$m.getU32(this.$o + 4); }
  set root(v: BlockNumber) { this.$m.setU32(this.$o + 4, v); }
  get level(): number { return this.$m.getU32(this.$o + 8); }
  set level(v: number) { this.$m.setU32(this.$o + 8, v); }
  get fastroot(): BlockNumber { return this.$m.getU32(this.$o + 12); }
  set fastroot(v: BlockNumber) { this.$m.setU32(this.$o + 12, v); }
  get fastlevel(): number { return this.$m.getU32(this.$o + 16); }
  set fastlevel(v: number) { this.$m.setU32(this.$o + 16, v); }
  get last_cleanup_num_delpages(): number { return this.$m.getU32(this.$o + 20); }
  set last_cleanup_num_delpages(v: number) { this.$m.setU32(this.$o + 20, v); }
  get allequalimage(): boolean { return this.$m.getBool(this.$o + 24); }
  set allequalimage(v: boolean) { this.$m.setBool(this.$o + 24, v); }
  static of(p: any): xl_btree_metadata { return p === null || p.constructor === xl_btree_metadata ? p : p.$m !== undefined ? new xl_btree_metadata(p.$m, p.$o) : asView(xl_btree_metadata, p); }
  static at(p: Ptr, i: number): xl_btree_metadata { return new xl_btree_metadata(p.$m, p.$o + i * 28); }
  static from(p: Ptr, n: number): xl_btree_metadata { return new xl_btree_metadata(p.$m, p.$o + n); }
  static alloc(n: number = 28): xl_btree_metadata { const o = reserve(n); return new xl_btree_metadata(reserved, o); }
  static palloc(n: number = 28): xl_btree_metadata { const o = allocator.take(allocator.current(), n); return new xl_btree_metadata(reserved, o); }
  static $size = 28;
}

/**
 * This is what we need to know about simple (without split) insert.
 *
 * This data record is used for INSERT_LEAF, INSERT_UPPER, INSERT_META, and
 * INSERT_POST.  Note that INSERT_META and INSERT_UPPER implies it's not a
 * leaf page, while INSERT_POST and INSERT_LEAF imply that it must be a leaf
 * page.
 *
 * Backup Blk 0: original page
 * Backup Blk 1: child's left sibling, if INSERT_UPPER or INSERT_META
 * Backup Blk 2: xl_btree_metadata, if INSERT_META
 *
 * Note: The new tuple is actually the "original" new item in the posting
 * list split insert case (i.e. the INSERT_POST case).  A split offset for
 * the posting list is logged before the original new item.  Recovery needs
 * both, since it must do an in-place update of the existing posting list
 * that was split as an extra step.  Also, recovery generates a "final"
 * newitem.  See _bt_swap_posting() for details on posting list splits.
 */
export class xl_btree_insert extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get offnum(): OffsetNumber { return this.$m.getU16(this.$o); }
  set offnum(v: OffsetNumber) { this.$m.setU16(this.$o, v); }
  static of(p: any): xl_btree_insert { return p === null || p.constructor === xl_btree_insert ? p : p.$m !== undefined ? new xl_btree_insert(p.$m, p.$o) : asView(xl_btree_insert, p); }
  static at(p: Ptr, i: number): xl_btree_insert { return new xl_btree_insert(p.$m, p.$o + i * 2); }
  static from(p: Ptr, n: number): xl_btree_insert { return new xl_btree_insert(p.$m, p.$o + n); }
  static alloc(n: number = 2): xl_btree_insert { const o = reserve(n); return new xl_btree_insert(reserved, o); }
  static palloc(n: number = 2): xl_btree_insert { const o = allocator.take(allocator.current(), n); return new xl_btree_insert(reserved, o); }
  static $size = 2;
}

/**
 * On insert with split, we save all the items going into the right sibling
 * so that we can restore it completely from the log record.  This way takes
 * less xlog space than the normal approach, because if we did it standardly,
 * XLogInsert would almost always think the right page is new and store its
 * whole page image.  The left page, however, is handled in the normal
 * incremental-update fashion.
 *
 * Note: XLOG_BTREE_SPLIT_L and XLOG_BTREE_SPLIT_R share this data record.
 * There are two variants to indicate whether the inserted tuple went into the
 * left or right split page (and thus, whether the new item is stored or not).
 * We always log the left page high key because suffix truncation can generate
 * a new leaf high key using user-defined code.  This is also necessary on
 * internal pages, since the firstright item that the left page's high key was
 * based on will have been truncated to zero attributes in the right page (the
 * separator key is unavailable from the right page).
 *
 * Backup Blk 0: original page / new left page
 *
 * The left page's data portion contains the new item, if it's the _L variant.
 * _R variant split records generally do not have a newitem (_R variant leaf
 * page split records that must deal with a posting list split will include an
 * explicit newitem, though it is never used on the right page -- it is
 * actually an orignewitem needed to update existing posting list).  The new
 * high key of the left/original page appears last of all (and must always be
 * present).
 *
 * Page split records that need the REDO routine to deal with a posting list
 * split directly will have an explicit newitem, which is actually an
 * orignewitem (the newitem as it was before the posting list split, not
 * after).  A posting list split always has a newitem that comes immediately
 * after the posting list being split (which would have overlapped with
 * orignewitem prior to split).  Usually REDO must deal with posting list
 * splits with an _L variant page split record, and usually both the new
 * posting list and the final newitem go on the left page (the existing
 * posting list will be inserted instead of the old, and the final newitem
 * will be inserted next to that).  However, _R variant split records will
 * include an orignewitem when the split point for the page happens to have a
 * lastleft tuple that is also the posting list being split (leaving newitem
 * as the page split's firstright tuple).  The existence of this corner case
 * does not change the basic fact about newitem/orignewitem for the REDO
 * routine: it is always state used for the left page alone.  (This is why the
 * record's postingoff field isn't a reliable indicator of whether or not a
 * posting list split occurred during the page split; a non-zero value merely
 * indicates that the REDO routine must reconstruct a new posting list tuple
 * that is needed for the left page.)
 *
 * This posting list split handling is equivalent to the xl_btree_insert REDO
 * routine's INSERT_POST handling.  While the details are more complicated
 * here, the concept and goals are exactly the same.  See _bt_swap_posting()
 * for details on posting list splits.
 *
 * Backup Blk 1: new right page
 *
 * The right page's data portion contains the right page's tuples in the form
 * used by _bt_restore_page.  This includes the new item, if it's the _R
 * variant.  The right page's tuples also include the right page's high key
 * with either variant (moved from the left/original page during the split),
 * unless the split happened to be of the rightmost page on its level, where
 * there is no high key for new right page.
 *
 * Backup Blk 2: next block (orig page's rightlink), if any
 * Backup Blk 3: child's left sibling, if non-leaf split
 */
export class xl_btree_split extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** tree level of page being split */
  get level(): number { return this.$m.getU32(this.$o); }
  set level(v: number) { this.$m.setU32(this.$o, v); }
  /** first origpage item on rightpage */
  get firstrightoff(): OffsetNumber { return this.$m.getU16(this.$o + 4); }
  set firstrightoff(v: OffsetNumber) { this.$m.setU16(this.$o + 4, v); }
  /** new item's offset */
  get newitemoff(): OffsetNumber { return this.$m.getU16(this.$o + 6); }
  set newitemoff(v: OffsetNumber) { this.$m.setU16(this.$o + 6, v); }
  /** offset inside orig posting tuple */
  get postingoff(): number { return this.$m.getU16(this.$o + 8); }
  set postingoff(v: number) { this.$m.setU16(this.$o + 8, v); }
  static of(p: any): xl_btree_split { return p === null || p.constructor === xl_btree_split ? p : p.$m !== undefined ? new xl_btree_split(p.$m, p.$o) : asView(xl_btree_split, p); }
  static at(p: Ptr, i: number): xl_btree_split { return new xl_btree_split(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): xl_btree_split { return new xl_btree_split(p.$m, p.$o + n); }
  static alloc(n: number = 12): xl_btree_split { const o = reserve(n); return new xl_btree_split(reserved, o); }
  static palloc(n: number = 12): xl_btree_split { const o = allocator.take(allocator.current(), n); return new xl_btree_split(reserved, o); }
  static $size = 12;
}

/**
 * When page is deduplicated, consecutive groups of tuples with equal keys are
 * merged together into posting list tuples.
 *
 * The WAL record represents a deduplication pass for a leaf page.  An array
 * of BTDedupInterval structs follows.
 */
export class xl_btree_dedup extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get nintervals(): number { return this.$m.getU16(this.$o); }
  set nintervals(v: number) { this.$m.setU16(this.$o, v); }
  static of(p: any): xl_btree_dedup { return p === null || p.constructor === xl_btree_dedup ? p : p.$m !== undefined ? new xl_btree_dedup(p.$m, p.$o) : asView(xl_btree_dedup, p); }
  static at(p: Ptr, i: number): xl_btree_dedup { return new xl_btree_dedup(p.$m, p.$o + i * 2); }
  static from(p: Ptr, n: number): xl_btree_dedup { return new xl_btree_dedup(p.$m, p.$o + n); }
  static alloc(n: number = 2): xl_btree_dedup { const o = reserve(n); return new xl_btree_dedup(reserved, o); }
  static palloc(n: number = 2): xl_btree_dedup { const o = allocator.take(allocator.current(), n); return new xl_btree_dedup(reserved, o); }
  static $size = 2;
}

/**
 * This is what we need to know about page reuse within btree.  This record
 * only exists to generate a conflict point for Hot Standby.
 *
 * Note that we must include a RelFileLocator in the record because we don't
 * actually register the buffer with the record.
 */
export class xl_btree_reuse_page extends bare(RelFileLocator) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get block(): BlockNumber { return this.$m.getU32(this.$o + 12); }
  set block(v: BlockNumber) { this.$m.setU32(this.$o + 12, v); }
  get snapshotConflictHorizon(): FullTransactionId { return new FullTransactionId(this.$m, this.$o + 16); }
  set snapshotConflictHorizon(v: FullTransactionId) { this.snapshotConflictHorizon.$set(v); }
  get isCatalogRel(): boolean { return this.$m.getBool(this.$o + 24); }
  set isCatalogRel(v: boolean) { this.$m.setBool(this.$o + 24, v); }
  static of(p: any): xl_btree_reuse_page { return p === null || p.constructor === xl_btree_reuse_page ? p : p.$m !== undefined ? new xl_btree_reuse_page(p.$m, p.$o) : asView(xl_btree_reuse_page, p); }
  static at(p: Ptr, i: number): xl_btree_reuse_page { return new xl_btree_reuse_page(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): xl_btree_reuse_page { return new xl_btree_reuse_page(p.$m, p.$o + n); }
  static alloc(n: number = 32): xl_btree_reuse_page { const o = reserve(n); return new xl_btree_reuse_page(reserved, o); }
  static palloc(n: number = 32): xl_btree_reuse_page { const o = allocator.take(allocator.current(), n); return new xl_btree_reuse_page(reserved, o); }
  static $size = 32;
}

/**
 * xl_btree_vacuum and xl_btree_delete records describe deletion of index
 * tuples on a leaf page.  The former variant is used by VACUUM, while the
 * latter variant is used by the ad-hoc deletions that sometimes take place
 * when btinsert() is called.
 *
 * The records are very similar.  The only difference is that xl_btree_delete
 * have snapshotConflictHorizon/isCatalogRel fields for recovery conflicts.
 * (VACUUM operations can just rely on earlier conflicts generated during
 * pruning of the table whose TIDs the to-be-deleted index tuples point to.
 * There are also small differences between each REDO routine that we don't go
 * into here.)
 *
 * xl_btree_vacuum and xl_btree_delete both represent deletion of any number
 * of index tuples on a single leaf page using page offset numbers.  Both also
 * support "updates" of index tuples, which is how deletes of a subset of TIDs
 * contained in an existing posting list tuple are implemented.
 *
 * Updated posting list tuples are represented using xl_btree_update metadata.
 * The REDO routines each use the xl_btree_update entries (plus each
 * corresponding original index tuple from the target leaf page) to generate
 * the final updated tuple.
 *
 * Updates are only used when there will be some remaining TIDs left by the
 * REDO routine.  Otherwise the posting list tuple just gets deleted outright.
 */
export class xl_btree_vacuum extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get ndeleted(): number { return this.$m.getU16(this.$o); }
  set ndeleted(v: number) { this.$m.setU16(this.$o, v); }
  get nupdated(): number { return this.$m.getU16(this.$o + 2); }
  set nupdated(v: number) { this.$m.setU16(this.$o + 2, v); }
  static of(p: any): xl_btree_vacuum { return p === null || p.constructor === xl_btree_vacuum ? p : p.$m !== undefined ? new xl_btree_vacuum(p.$m, p.$o) : asView(xl_btree_vacuum, p); }
  static at(p: Ptr, i: number): xl_btree_vacuum { return new xl_btree_vacuum(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): xl_btree_vacuum { return new xl_btree_vacuum(p.$m, p.$o + n); }
  static alloc(n: number = 4): xl_btree_vacuum { const o = reserve(n); return new xl_btree_vacuum(reserved, o); }
  static palloc(n: number = 4): xl_btree_vacuum { const o = allocator.take(allocator.current(), n); return new xl_btree_vacuum(reserved, o); }
  static $size = 4;
}

export class xl_btree_delete extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get snapshotConflictHorizon(): TransactionId { return this.$m.getU32(this.$o); }
  set snapshotConflictHorizon(v: TransactionId) { this.$m.setU32(this.$o, v); }
  get ndeleted(): number { return this.$m.getU16(this.$o + 4); }
  set ndeleted(v: number) { this.$m.setU16(this.$o + 4, v); }
  get nupdated(): number { return this.$m.getU16(this.$o + 6); }
  set nupdated(v: number) { this.$m.setU16(this.$o + 6, v); }
  get isCatalogRel(): boolean { return this.$m.getBool(this.$o + 8); }
  set isCatalogRel(v: boolean) { this.$m.setBool(this.$o + 8, v); }
  static of(p: any): xl_btree_delete { return p === null || p.constructor === xl_btree_delete ? p : p.$m !== undefined ? new xl_btree_delete(p.$m, p.$o) : asView(xl_btree_delete, p); }
  static at(p: Ptr, i: number): xl_btree_delete { return new xl_btree_delete(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): xl_btree_delete { return new xl_btree_delete(p.$m, p.$o + n); }
  static alloc(n: number = 12): xl_btree_delete { const o = reserve(n); return new xl_btree_delete(reserved, o); }
  static palloc(n: number = 12): xl_btree_delete { const o = allocator.take(allocator.current(), n); return new xl_btree_delete(reserved, o); }
  static $size = 12;
}

/**
 * The offsets that appear in xl_btree_update metadata are offsets into the
 * original posting list from tuple, not page offset numbers.  These are
 * 0-based.  The page offset number for the original posting list tuple comes
 * from the main xl_btree_vacuum/xl_btree_delete record.
 */
export class xl_btree_update extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get ndeletedtids(): number { return this.$m.getU16(this.$o); }
  set ndeletedtids(v: number) { this.$m.setU16(this.$o, v); }
  static of(p: any): xl_btree_update { return p === null || p.constructor === xl_btree_update ? p : p.$m !== undefined ? new xl_btree_update(p.$m, p.$o) : asView(xl_btree_update, p); }
  static at(p: Ptr, i: number): xl_btree_update { return new xl_btree_update(p.$m, p.$o + i * 2); }
  static from(p: Ptr, n: number): xl_btree_update { return new xl_btree_update(p.$m, p.$o + n); }
  static alloc(n: number = 2): xl_btree_update { const o = reserve(n); return new xl_btree_update(reserved, o); }
  static palloc(n: number = 2): xl_btree_update { const o = allocator.take(allocator.current(), n); return new xl_btree_update(reserved, o); }
  static $size = 2;
}

/**
 * This is what we need to know about marking an empty subtree for deletion.
 * The target identifies the tuple removed from the parent page (note that we
 * remove this tuple's downlink and the *following* tuple's key).  Note that
 * the leaf page is empty, so we don't need to store its content --- it is
 * just reinitialized during recovery using the rest of the fields.
 *
 * Backup Blk 0: leaf block
 * Backup Blk 1: top parent
 */
export class xl_btree_mark_page_halfdead extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** deleted tuple id in parent page */
  get poffset(): OffsetNumber { return this.$m.getU16(this.$o); }
  set poffset(v: OffsetNumber) { this.$m.setU16(this.$o, v); }
  /** leaf block ultimately being deleted */
  get leafblk(): BlockNumber { return this.$m.getU32(this.$o + 4); }
  set leafblk(v: BlockNumber) { this.$m.setU32(this.$o + 4, v); }
  /** leaf block's left sibling, if any */
  get leftblk(): BlockNumber { return this.$m.getU32(this.$o + 8); }
  set leftblk(v: BlockNumber) { this.$m.setU32(this.$o + 8, v); }
  /** leaf block's right sibling */
  get rightblk(): BlockNumber { return this.$m.getU32(this.$o + 12); }
  set rightblk(v: BlockNumber) { this.$m.setU32(this.$o + 12, v); }
  /** topmost internal page in the subtree */
  get topparent(): BlockNumber { return this.$m.getU32(this.$o + 16); }
  set topparent(v: BlockNumber) { this.$m.setU32(this.$o + 16, v); }
  static of(p: any): xl_btree_mark_page_halfdead { return p === null || p.constructor === xl_btree_mark_page_halfdead ? p : p.$m !== undefined ? new xl_btree_mark_page_halfdead(p.$m, p.$o) : asView(xl_btree_mark_page_halfdead, p); }
  static at(p: Ptr, i: number): xl_btree_mark_page_halfdead { return new xl_btree_mark_page_halfdead(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): xl_btree_mark_page_halfdead { return new xl_btree_mark_page_halfdead(p.$m, p.$o + n); }
  static alloc(n: number = 20): xl_btree_mark_page_halfdead { const o = reserve(n); return new xl_btree_mark_page_halfdead(reserved, o); }
  static palloc(n: number = 20): xl_btree_mark_page_halfdead { const o = allocator.take(allocator.current(), n); return new xl_btree_mark_page_halfdead(reserved, o); }
  static $size = 20;
}

/**
 * This is what we need to know about deletion of a btree page.  Note that we
 * only leave behind a small amount of bookkeeping information in deleted
 * pages (deleted pages must be kept around as tombstones for a while).  It is
 * convenient for the REDO routine to regenerate its target page from scratch.
 * This is why WAL record describes certain details that are actually directly
 * available from the target page.
 *
 * Backup Blk 0: target block being deleted
 * Backup Blk 1: target block's left sibling, if any
 * Backup Blk 2: target block's right sibling
 * Backup Blk 3: leaf block (if different from target)
 * Backup Blk 4: metapage (if rightsib becomes new fast root)
 */
export class xl_btree_unlink_page extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** target block's left sibling, if any */
  get leftsib(): BlockNumber { return this.$m.getU32(this.$o); }
  set leftsib(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  /** target block's right sibling */
  get rightsib(): BlockNumber { return this.$m.getU32(this.$o + 4); }
  set rightsib(v: BlockNumber) { this.$m.setU32(this.$o + 4, v); }
  /** target block's level */
  get level(): number { return this.$m.getU32(this.$o + 8); }
  set level(v: number) { this.$m.setU32(this.$o + 8, v); }
  /** target block's BTPageSetDeleted() XID */
  get safexid(): FullTransactionId { return new FullTransactionId(this.$m, this.$o + 16); }
  set safexid(v: FullTransactionId) { this.safexid.$set(v); }
  get leafleftsib(): BlockNumber { return this.$m.getU32(this.$o + 24); }
  set leafleftsib(v: BlockNumber) { this.$m.setU32(this.$o + 24, v); }
  get leafrightsib(): BlockNumber { return this.$m.getU32(this.$o + 28); }
  set leafrightsib(v: BlockNumber) { this.$m.setU32(this.$o + 28, v); }
  /** next child down in the subtree */
  get leaftopparent(): BlockNumber { return this.$m.getU32(this.$o + 32); }
  set leaftopparent(v: BlockNumber) { this.$m.setU32(this.$o + 32, v); }
  static of(p: any): xl_btree_unlink_page { return p === null || p.constructor === xl_btree_unlink_page ? p : p.$m !== undefined ? new xl_btree_unlink_page(p.$m, p.$o) : asView(xl_btree_unlink_page, p); }
  static at(p: Ptr, i: number): xl_btree_unlink_page { return new xl_btree_unlink_page(p.$m, p.$o + i * 40); }
  static from(p: Ptr, n: number): xl_btree_unlink_page { return new xl_btree_unlink_page(p.$m, p.$o + n); }
  static alloc(n: number = 40): xl_btree_unlink_page { const o = reserve(n); return new xl_btree_unlink_page(reserved, o); }
  static palloc(n: number = 40): xl_btree_unlink_page { const o = allocator.take(allocator.current(), n); return new xl_btree_unlink_page(reserved, o); }
  static $size = 40;
}

/**
 * New root log record.  There are zero tuples if this is to establish an
 * empty root, or two if it is the result of splitting an old root.
 *
 * Note that although this implies rewriting the metadata page, we don't need
 * an xl_btree_metadata record --- the rootblk and level are sufficient.
 *
 * Backup Blk 0: new root page (2 tuples as payload, if splitting old root)
 * Backup Blk 1: left child (if splitting an old root)
 * Backup Blk 2: metapage
 */
export class xl_btree_newroot extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** location of new root (redundant with blk 0) */
  get rootblk(): BlockNumber { return this.$m.getU32(this.$o); }
  set rootblk(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  /** its tree level */
  get level(): number { return this.$m.getU32(this.$o + 4); }
  set level(v: number) { this.$m.setU32(this.$o + 4, v); }
  static of(p: any): xl_btree_newroot { return p === null || p.constructor === xl_btree_newroot ? p : p.$m !== undefined ? new xl_btree_newroot(p.$m, p.$o) : asView(xl_btree_newroot, p); }
  static at(p: Ptr, i: number): xl_btree_newroot { return new xl_btree_newroot(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): xl_btree_newroot { return new xl_btree_newroot(p.$m, p.$o + n); }
  static alloc(n: number = 8): xl_btree_newroot { const o = reserve(n); return new xl_btree_newroot(reserved, o); }
  static palloc(n: number = 8): xl_btree_newroot { const o = allocator.take(allocator.current(), n); return new xl_btree_newroot(reserved, o); }
  static $size = 8;
}

// ginvacuum.c
//   delete & vacuum routines for the postgres GIN
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/gin/ginvacuum.c
import { GinPageDeletePostingItem, ginVacuumPostingTreeLeaf } from './gindatapage.ts';
import { GinFormTuple } from './ginentrypage.ts';
import { ginInsertCleanup } from './ginfast.ts';
import { ginCompressPostingList, ginPostingListDecode } from './ginpostinglist.ts';
import { ginUpdateStats, gintuple_get_attrnum, gintuple_get_key, initGinState } from './ginutil.ts';
import { wal_level } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterBuffer, XLogRegisterData } from '../transam/xloginsert.ts';
import { vacuum_delay_point } from '../../commands/vacuum.ts';
import { block_range_read_stream_cb, read_stream_begin_relation, read_stream_end, read_stream_next_buffer } from '../../storage/aio/read_stream.ts';
import { BufferGetBlockNumber, LockBufferForCleanup, MarkBufferDirty, ReadBufferExtended, RelationGetNumberOfBlocksInFork, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { IndexFreeSpaceMapVacuum, RecordFreeIndexPage } from '../../storage/freespace/indexfsm.ts';
import { GlobalVisCheckRemovableXid } from '../../storage/ipc/procarray.ts';
import { LockRelationForExtension, UnlockRelationForExtension } from '../../storage/lmgr/lmgr.ts';
import { PredicateLockPageCombine } from '../../storage/lmgr/predicate.ts';
import { PageAddItemExtended, PageGetTempPageCopy, PageIndexTupleDelete, PageRestoreTempPage } from '../../storage/page/bufpage.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { IndexBulkDeleteResult } from '../../../include/access/genam.ts';
import { GinStatsData } from '../../../include/access/gin.ts';
import { GIN_EXCLUSIVE, GIN_SHARE, GIN_UNLOCK, GinState } from '../../../include/access/gin_private.ts';
import { GIN_ROOT_BLKNO, GinMaxItemSize, GinPageOpaqueData, GinPostingList, PostingItem } from '../../../include/access/ginblock.ts';
import { XLOG_GIN_DELETE_PAGE, XLOG_GIN_VACUUM_PAGE, ginxlogDeletePage } from '../../../include/access/ginxlog.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { RM_GIN_ID } from '../../../include/access/rmgr.ts';
import { ReadNextTransactionId } from '../../../include/access/transam.inline.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { REGBUF_FORCE_IMAGE, REGBUF_STANDARD } from '../../../include/access/xloginsert.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BlockIdGetBlockNumber } from '../../../include/storage/block.inline.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { RBM_NORMAL } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetContents, PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageIsNew, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumberNoCheck, ItemPointerGetOffsetNumberNoCheck } from '../../../include/storage/itemptr.inline.ts';
import { ExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { BlockRangeReadStreamPrivate, READ_STREAM_FULL, READ_STREAM_MAINTENANCE, READ_STREAM_USE_BATCHING } from '../../../include/storage/read_stream.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, byteBox, elemAt, memcpy, numbers, samePtr, setPlain, sizeof } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import type { ReadStream } from '../../storage/aio/read_stream.ts';
import type { BufferAccessStrategyData } from '../../storage/buffer/freelist.ts';
import type { IndexBulkDeleteCallback, IndexVacuumInfo } from '../../../include/access/genam.ts';
import type { GinNullCategory } from '../../../include/access/ginblock.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export class GinVacuumState extends Struct {
  index: RelationData = null;
  result: IndexBulkDeleteResult = null;
  callback: IndexBulkDeleteCallback = null;
  callback_state: any = null;
  ginstate: GinState = new GinState();
  strategy: BufferAccessStrategyData = null;
  tmpCxt: MemoryContextData = null;
  $copy(s: any): void { this.index = s.index; this.result = s.result; this.callback = s.callback; this.callback_state = s.callback_state; this.ginstate.$set(s.ginstate); this.strategy = s.strategy; this.tmpCxt = s.tmpCxt; }
  $clear(): void { this.index = null; this.result = null; this.callback = null; this.callback_state = null; this.ginstate.$zero(); this.strategy = null; this.tmpCxt = null; }
  static at(p: GinVacuumState, i: number): GinVacuumState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 9704;
  static $layout: Layout = [["index", 0, "ptr", 0], ["result", 8, "ptr", 0], ["callback", 16, "ptr", 0], ["callback_state", 24, "ptr", 0], ["ginstate", 32, "obj", 0, () => GinState], ["strategy", 9688, "ptr", 0], ["tmpCxt", 9696, "ptr", 0]];
}

/**
 * Stack entry used during posting tree empty-page deletion scan.
 *
 * One DataPageDeleteStack entry is allocated per tree level.  As
 * ginScanPostingTreeToDelete() recurses down the tree, each entry tracks
 * the buffer of the page currently being visited at that level ('buffer'),
 * and the buffer of its left sibling ('leftBuffer').  The left page is kept
 * pinned and exclusively locked because ginDeletePostingPage() needs it to
 * update the sibling chain; acquiring it later could deadlock with
 * ginStepRight(), which locks pages left-to-right.
 */
export class DataPageDeleteStack extends Struct {
  child: DataPageDeleteStack = null;
  parent: DataPageDeleteStack = null;
  buffer: Buffer = 0;
  leftBuffer: Buffer = 0;
  myoff: OffsetNumber = 0;
  isRoot: boolean = false;
  $copy(s: any): void { this.child = s.child; this.parent = s.parent; this.buffer = s.buffer; this.leftBuffer = s.leftBuffer; this.myoff = s.myoff; this.isRoot = s.isRoot; }
  $clear(): void { this.child = null; this.parent = null; this.buffer = 0; this.leftBuffer = 0; this.myoff = 0; this.isRoot = false; }
  static at(p: DataPageDeleteStack, i: number): DataPageDeleteStack { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["child", 0, "ptr", 0], ["parent", 8, "ptr", 0], ["buffer", 16, "i32", 0], ["leftBuffer", 20, "i32", 0], ["myoff", 24, "u16", 0], ["isRoot", 26, "bool", 0]];
}

/** For error reports. */
const $c = 'ginvacuum.c';

/**
 * Vacuums an uncompressed posting list. The size of the must can be specified
 * in number of items (nitems).
 *
 * If none of the items need to be removed, returns NULL. Otherwise returns
 * a new palloc'd array with the remaining items. The number of remaining
 * items is returned in *nremaining.
 */
export function ginVacuumItemPointers(gvs: GinVacuumState, items: ItemPointerData, nitem: number, nremaining: Arr<number>): ItemPointerData {
  let i: number = 0;
  let remaining: number = 0;
  let tmpitems: ItemPointerData = null;
  // Iterate over TIDs array
  for (i = 0; i < nitem; i++) {
    if (gvs.callback(ItemPointerData.at(items, i), gvs.callback_state)) {
      gvs.result.tuples_removed += 1;
      if (tmpitems === null) {
        // First TID to be deleted: allocate memory to hold the
        // remaining items.
        tmpitems = ItemPointerData.palloc(sizeof(ItemPointerData) * nitem);
        memcpy(tmpitems, items, sizeof(ItemPointerData) * i);
      }
    } else {
      gvs.result.num_index_tuples += 1;
      if (tmpitems) {
        setPlain(ItemPointerData.at(tmpitems, remaining), ItemPointerData.at(items, i), 6);
      }
      remaining++;
    }
  }
  nremaining[0] = remaining;
  return tmpitems;
}

/** Create a WAL record for vacuuming entry tree leaf page. */
export function xlogVacuumPage(index: RelationData, buffer: Buffer): void {
  const page: Ptr = BufferGetPage(buffer);
  let recptr: XLogRecPtr = 0;
  // This is only used for entry tree leaf pages.
  if (!(index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0))) {
    return;
  }
  // Always create a full image, we don't track the changes on the page at
  // any more fine-grained level. This could obviously be improved...
  XLogBeginInsert();
  XLogRegisterBuffer(0, buffer, REGBUF_FORCE_IMAGE | REGBUF_STANDARD);
  recptr = XLogInsert(RM_GIN_ID, XLOG_GIN_VACUUM_PAGE);
  PageSetLSN(page, recptr);
}

// Stack entry used during posting tree empty-page deletion scan.
//
// One DataPageDeleteStack entry is allocated per tree level.  As
// ginScanPostingTreeToDelete() recurses down the tree, each entry tracks
// the buffer of the page currently being visited at that level ('buffer'),
// and the buffer of its left sibling ('leftBuffer').  The left page is kept
// pinned and exclusively locked because ginDeletePostingPage() needs it to
// update the sibling chain; acquiring it later could deadlock with
// ginStepRight(), which locks pages left-to-right.

// buffer for the page being visited at this
// tree level

// pinned and locked rightmost non-deleted
// sibling to the left of the current page

// offset of this page's downlink in the
// parent

/**
 * Delete a posting tree page.
 *
 * Removes the page identified by dBuffer from the posting tree by updating
 * the left sibling's rightlink (in lBuffer) to skip over the deleted page,
 * and removing the downlink from the parent page (in pBuffer).  All three
 * buffers must already have been pinned and exclusively locked by the caller.
 *
 * The buffers are NOT released nor unlocked here; the caller is responsible
 * for this.
 */
export function ginDeletePostingPage(gvs: GinVacuumState, dBuffer: Buffer, lBuffer: Buffer, pBuffer: Buffer, myoff: OffsetNumber, isParentRoot: boolean): void {
  let page: Ptr = null;
  let parentPage: Ptr = null;
  let rightlink: BlockNumber = 0;
  const deleteBlkno: BlockNumber = BufferGetBlockNumber(dBuffer);
  // This function MUST be called only if someone of parent pages hold
  // exclusive cleanup lock. This guarantees that no insertions currently
  // happen in this subtree. Caller also acquires Exclusive locks on
  // deletable, parent and left pages.
  page = BufferGetPage(dBuffer);
  rightlink = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink;
  // Any insert which would have gone on the leaf block will now go to its
  // right sibling.
  PredicateLockPageCombine(gvs.index, deleteBlkno, rightlink);
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // Unlink the page by changing left sibling's rightlink
  page = BufferGetPage(lBuffer);
  GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink = rightlink;
  // Delete downlink from parent
  parentPage = BufferGetPage(pBuffer);
  GinPageDeletePostingItem(parentPage, myoff);
  page = BufferGetPage(dBuffer);
  // we shouldn't change rightlink field to save workability of running
  // search scan
  // Mark page as deleted, and remember last xid which could know its
  // address.
  GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags |= 4;
  PageHeaderData.of(page).pd_prune_xid = ReadNextTransactionId();
  MarkBufferDirty(pBuffer);
  MarkBufferDirty(lBuffer);
  MarkBufferDirty(dBuffer);
  if (gvs.index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || gvs.index.rd_createSubid === 0 && gvs.index.rd_firstRelfilelocatorSubid === 0)) {
    let recptr: XLogRecPtr = 0;
    // We can't pass REGBUF_STANDARD for the deleted page, because we
    // didn't set pd_lower on pre-9.4 versions. The page might've been
    // binary-upgraded from an older version, and hence not have pd_lower
    // set correctly. Ditto for the left page, but removing the item from
    // the parent updated its pd_lower, so we know that's OK at this
    // point.
    XLogBeginInsert();
    XLogRegisterBuffer(0, dBuffer, 0);
    XLogRegisterBuffer(1, pBuffer, REGBUF_STANDARD);
    XLogRegisterBuffer(2, lBuffer, 0);
    const data = ginxlogDeletePage.alloc();
    data.parentOffset = myoff;
    data.rightLink = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink;
    data.deleteXid = PageHeaderData.of(page).pd_prune_xid;
    XLogRegisterData(data, ginxlogDeletePage.$size);
    recptr = XLogInsert(RM_GIN_ID, XLOG_GIN_DELETE_PAGE);
    PageSetLSN(page, recptr);
    PageSetLSN(parentPage, recptr);
    PageSetLSN(BufferGetPage(lBuffer), recptr);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  gvs.result.pages_newly_deleted = (gvs.result.pages_newly_deleted + 1) >>> 0;
  gvs.result.pages_deleted = (gvs.result.pages_deleted + 1) >>> 0;
}

/**
 * Scans a posting tree and deletes empty pages.
 *
 * The caller must hold a cleanup lock on the root page to prevent concurrent
 * inserts.  The entire path from the root down to the current page is kept
 * exclusively locked throughout the scan.  The left sibling at each level is
 * also kept locked, because ginDeletePostingPage() needs it to update the
 * rightlink of the left sibling; re-acquiring the left sibling lock later
 * could deadlock with ginStepRight(), which acquires page locks
 * left-to-right.
 *
 * All per-level state is carried in 'myStackItem': the buffer to process
 * (must already be pinned and exclusively locked), the left sibling buffer,
 * and this page's offset in the parent's downlink array.  The root entry is
 * set up by ginVacuumPostingTree(); child entries are populated here before
 * recursing.
 *
 * Returns true if the page was deleted, false otherwise.
 */
export function ginScanPostingTreeToDelete(gvs: GinVacuumState, myStackItem: DataPageDeleteStack): boolean {
  const buffer: Buffer = myStackItem.buffer;
  let page: Ptr = null;
  let pageWasDeleted: boolean = false;
  let isempty: boolean = false;
  page = BufferGetPage(buffer);
  if (!((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0)) {
    let i: OffsetNumber = 0;
    for (i = FirstOffsetNumber; i <= GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff; ) {
      const pitem: PostingItem = PostingItem.from(PageGetContents(page), 8 + ((i - 1) * sizeof(PostingItem)));
      let childBuffer: Buffer = 0;
      childBuffer = ReadBufferExtended(gvs.index, MAIN_FORKNUM, BlockIdGetBlockNumber(pitem), RBM_NORMAL, gvs.strategy);
      LockBuffer(childBuffer, GIN_EXCLUSIVE);
      // Allocate a child stack entry on first use; reuse thereafter
      if (myStackItem.child === null) {
        myStackItem.child = new DataPageDeleteStack();
        myStackItem.child.parent = myStackItem;
        myStackItem.child.leftBuffer = InvalidBuffer;
      }
      myStackItem.child.buffer = childBuffer;
      myStackItem.child.isRoot = false;
      myStackItem.child.myoff = i;
      // Recurse into child.  If the child page was deleted, its
      // downlink was removed from our page, so re-examine the same
      // offset; otherwise advance to the next downlink.
      if (!ginScanPostingTreeToDelete(gvs, myStackItem.child)) {
        i++;
      }
    }
    myStackItem.buffer = InvalidBuffer;
    // After processing all children at this level, release the child
    // level's leftBuffer if we're at the rightmost page.  There is no
    // right sibling that could need it for deletion.
    if (GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink === 0xffffffff && BufferIsValid(myStackItem.child.leftBuffer)) {
      UnlockReleaseBuffer(myStackItem.child.leftBuffer);
      myStackItem.child.leftBuffer = InvalidBuffer;
    }
  }
  if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0) {
    isempty = (GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 128) !== 0 ? PageHeaderData.of(page).pd_lower - 24 - 8 === 0 : GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff < 1;
  } else {
    isempty = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff < FirstOffsetNumber;
  }
  if (isempty) {
    // Proceed to the ginDeletePostingPage() if target page is not the
    // leftmost or the rightmost page.
    //
    // leftBuffer is the target's left sibling according to the parent
    // level, which is not necessarily its left sibling in the sibling
    // link chain (the rightlinks stored on pages): the new right half of
    // an incompletely split page is in the sibling chain, but has no
    // downlink yet.  ginDeletePostingPage isn't prepared to deal with
    // that, so we must refuse to delete when either the target or its
    // left sibling page is marked incompletely split.
    if (BufferIsValid(myStackItem.leftBuffer) && !(GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink === 0xffffffff) && !((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 64) !== 0) && !((GinPageOpaqueData.of((PageValidateSpecialPointer(BufferGetPage(myStackItem.leftBuffer)), BufferGetPage(myStackItem.leftBuffer).$add(PageHeaderData.of(BufferGetPage(myStackItem.leftBuffer)).pd_special))).flags & 64) !== 0)) {
      ginDeletePostingPage(gvs, buffer, myStackItem.leftBuffer, myStackItem.parent.buffer, myStackItem.myoff, myStackItem.parent.isRoot);
      pageWasDeleted = true;
    }
  }
  if (!pageWasDeleted) {
    // Keep this page as the new leftBuffer for this level: the next
    // sibling to the right might need it for deletion.  Release any
    // previously held left page first.
    if (BufferIsValid(myStackItem.leftBuffer)) {
      UnlockReleaseBuffer(myStackItem.leftBuffer);
    }
    myStackItem.leftBuffer = buffer;
  } else {
    // Page was deleted; release the buffer.  leftBuffer remains the same.
    UnlockReleaseBuffer(buffer);
  }
  return pageWasDeleted;
}

/**
 * Scan through posting tree leafs, delete empty tuples.  Returns true if there
 * is at least one empty page.
 */
export function ginVacuumPostingTreeLeaves(gvs: GinVacuumState, blkno: BlockNumber): boolean {
  let buffer: Buffer = 0;
  let page: Ptr = null;
  let hasVoidPage: boolean = false;
  let oldCxt: MemoryContextData = null;
  // Find leftmost leaf page of posting tree and lock it in exclusive mode
  while (true) {
    let pitem: PostingItem = null;
    buffer = ReadBufferExtended(gvs.index, MAIN_FORKNUM, blkno, RBM_NORMAL, gvs.strategy);
    LockBuffer(buffer, GIN_SHARE);
    page = BufferGetPage(buffer);
    if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0) {
      LockBuffer(buffer, GIN_UNLOCK);
      LockBuffer(buffer, GIN_EXCLUSIVE);
      if (!((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0)) {
        // The root page was a leaf page, but became an internal page
        // while no lock was held.  Unlock and reacquire a share lock.
        UnlockReleaseBuffer(buffer);
        continue;
      }
      break;
    }
    pitem = PostingItem.from(PageGetContents(page), 8);
    blkno = BlockIdGetBlockNumber(pitem);
    UnlockReleaseBuffer(buffer);
  }
  // Iterate all posting tree leaves using rightlinks and vacuum them
  while (true) {
    oldCxt = MemoryContextSwitchTo(gvs.tmpCxt);
    ginVacuumPostingTreeLeaf(gvs.index, buffer, gvs);
    MemoryContextSwitchTo(oldCxt);
    MemoryContextReset(gvs.tmpCxt);
    if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 128) !== 0 ? PageHeaderData.of(page).pd_lower - 24 - 8 === 0 : GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff < 1) {
      hasVoidPage = true;
    }
    blkno = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink;
    UnlockReleaseBuffer(buffer);
    if (blkno === InvalidBlockNumber) {
      break;
    }
    // A safe point to delay/accept interrupts: the previous page has been
    // unlocked and released, so we hold no buffer content lock (nor any
    // other LWLock) here and CHECK_FOR_INTERRUPTS() can do its job.
    vacuum_delay_point(false);
    buffer = ReadBufferExtended(gvs.index, MAIN_FORKNUM, blkno, RBM_NORMAL, gvs.strategy);
    LockBuffer(buffer, GIN_EXCLUSIVE);
    page = BufferGetPage(buffer);
  }
  return hasVoidPage;
}

export function ginVacuumPostingTree(gvs: GinVacuumState, rootBlkno: BlockNumber): void {
  if (ginVacuumPostingTreeLeaves(gvs, rootBlkno)) {
    // There is at least one empty page.  So we have to rescan the tree
    // deleting empty pages.
    let buffer: Buffer = 0;
    let ptr: DataPageDeleteStack = null;
    let tmp: DataPageDeleteStack = null;
    let deleted: boolean = false;
    buffer = ReadBufferExtended(gvs.index, MAIN_FORKNUM, rootBlkno, RBM_NORMAL, gvs.strategy);
    // Lock posting tree root for cleanup to ensure there are no
    // concurrent inserts.
    LockBufferForCleanup(buffer);
    const root = new DataPageDeleteStack();
    root.buffer = buffer;
    root.leftBuffer = InvalidBuffer;
    root.myoff = InvalidOffsetNumber;
    root.isRoot = true;
    deleted = ginScanPostingTreeToDelete(gvs, root);
    ptr = root.child;
    while (ptr) {
      tmp = ptr.child;
      pfree(ptr);
      ptr = tmp;
    }
    UnlockReleaseBuffer(buffer);
  }
}

/**
 * returns modified page or NULL if page isn't modified.
 * Function works with original page until first change is occurred,
 * then page is copied into temporary one.
 */
export function ginVacuumEntryPage(gvs: GinVacuumState, buffer: Buffer, roots: Arr<BlockNumber>, nroot: Arr<number>): Ptr {
  const origpage: Ptr = BufferGetPage(buffer);
  let tmppage: Ptr = null;
  let i: OffsetNumber = 0;
  const maxoff: OffsetNumber = PageGetMaxOffsetNumber(origpage);
  tmppage = origpage;
  nroot[0] = 0;
  for (i = FirstOffsetNumber; i <= maxoff; i++) {
    let itup: IndexTupleData = IndexTupleData.of(PageGetItem(tmppage, PageGetItemId(tmppage, i)));
    if (ItemPointerGetOffsetNumberNoCheck(itup) === 0xffff) {
      // store posting tree's roots for further processing, we can't
      // vacuum it just now due to risk of deadlocks with scans/inserts
      roots[nroot[0]] = ItemPointerGetBlockNumberNoCheck(itup);
      nroot[0] = (nroot[0] + 1) >>> 0;
    } else if (ItemPointerGetOffsetNumberNoCheck(itup) > 0) {
      const nitems = [0];
      let items_orig: ItemPointerData = null;
      let free_items_orig: boolean = false;
      let items: ItemPointerData = null;
      // Get list of item pointers from the tuple.
      if ((ItemPointerGetBlockNumberNoCheck(itup) & 2147483648) >>> 0 !== 0) {
        items_orig = ginPostingListDecode(GinPostingList.from(itup, ItemPointerGetBlockNumberNoCheck(itup) & 2147483647), nitems);
        free_items_orig = true;
      } else {
        items_orig = ItemPointerData.from(itup, ItemPointerGetBlockNumberNoCheck(itup) & 2147483647);
        nitems[0] = ItemPointerGetOffsetNumberNoCheck(itup);
        free_items_orig = false;
      }
      // Remove any items from the list that need to be vacuumed.
      items = ginVacuumItemPointers(gvs, items_orig, nitems[0], nitems);
      if (free_items_orig) {
        pfree(items_orig);
      }
      // If any item pointers were removed, recreate the tuple.
      if (items) {
        let attnum: OffsetNumber = 0;
        let key: Datum = 0;
        const category = byteBox(0);
        let plist: GinPostingList = null;
        let plistsize: number = 0;
        if (nitems[0] > 0) {
          plist = ginCompressPostingList(items, nitems[0], GinMaxItemSize, null);
          plistsize = 8 /* bytes */ + alignDown(plist.nbytes + 1, 2) | 0;
        } else {
          plist = null;
          plistsize = 0;
        }
        // if we already created a temporary page, make changes in
        // place
        if (samePtr(tmppage, origpage)) {
          // On first difference, create a temporary copy of the
          // page and copy the tuple's posting list to it.
          tmppage = PageGetTempPageCopy(origpage);
          // set itup pointer to new page
          itup = IndexTupleData.of(PageGetItem(tmppage, PageGetItemId(tmppage, i)));
        }
        attnum = gintuple_get_attrnum(gvs.ginstate, itup);
        key = gintuple_get_key(gvs.ginstate, itup, category);
        itup = GinFormTuple(gvs.ginstate, attnum, key, category.$m.i8[category.$o], plist, plistsize, nitems[0], true);
        if (plist) {
          pfree(plist);
        }
        PageIndexTupleDelete(tmppage, i);
        if (PageAddItemExtended(tmppage, itup, IndexTupleSize(itup), i, 0) !== i) {
          throw elog(21, $c, 618, 'ginVacuumEntryPage')("failed to add item to index page in \"%s\"", gvs.index.rd_rel.relname.data);
        }
        pfree(itup);
        pfree(items);
      }
    }
  }
  return samePtr(tmppage, origpage) ? null : tmppage;
}

export function ginbulkdelete(info: IndexVacuumInfo, stats: IndexBulkDeleteResult, callback: IndexBulkDeleteCallback, callback_state: any): IndexBulkDeleteResult {
  const index: RelationData = info.index;
  let blkno: BlockNumber = GIN_ROOT_BLKNO;
  let buffer: Buffer = 0;
  const nRoot = [0];
  const gvs = new GinVacuumState();
  gvs.tmpCxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("Gin vacuum temporary context"), 0, 8192, 8388608);
  gvs.index = index;
  gvs.callback = callback;
  gvs.callback_state = callback_state;
  gvs.strategy = info.strategy;
  initGinState(gvs.ginstate, index);
  // first time through?
  if (stats === null) {
    // Yes, so initialize stats to zeroes
    stats = IndexBulkDeleteResult.palloc();
  }
  // The pending list might have already-dead TIDs that VACUUM now requires
  // us to remove from the index.  We must force cleanup of the pending list
  // now, before vacuuming proper begins, to make sure nothing is missed.
  //
  // When called by autovacuum, we won't necessarily _fully_ empty the
  // pending list.  This is still safe; concurrent inserters cannot insert
  // new tuples whose TIDs VACUUM needs us to remove.
  ginInsertCleanup(gvs.ginstate, !info.is_autovacuum, false, true, stats);
  // we'll re-count the tuples each time
  stats.num_index_tuples = 0;
  gvs.result = stats;
  buffer = ReadBufferExtended(index, MAIN_FORKNUM, blkno, RBM_NORMAL, info.strategy);
  // find leaf page
  for (;;) {
    const page: Ptr = BufferGetPage(buffer);
    let itup: IndexTupleData = null;
    LockBuffer(buffer, GIN_SHARE);
    if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0) {
      LockBuffer(buffer, GIN_UNLOCK);
      LockBuffer(buffer, GIN_EXCLUSIVE);
      if (blkno === GIN_ROOT_BLKNO && !((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0)) {
        LockBuffer(buffer, GIN_UNLOCK);
        continue;
        // check it one more
      }
      break;
    }
    itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, FirstOffsetNumber)));
    blkno = ItemPointerGetBlockNumberNoCheck(itup);
    UnlockReleaseBuffer(buffer);
    buffer = ReadBufferExtended(index, MAIN_FORKNUM, blkno, RBM_NORMAL, info.strategy);
  }
  const rootOfPostingTree = numbers(Uint32Array, 512);
  // right now we found leftmost page in entry's BTree
  for (;;) {
    const page: Ptr = BufferGetPage(buffer);
    let resPage: Ptr = null;
    let i: number = 0;
    resPage = ginVacuumEntryPage(gvs, buffer, rootOfPostingTree, nRoot);
    blkno = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink;
    if (resPage) {
      set_CritSectionCount((CritSectionCount + 1) >>> 0);
      PageRestoreTempPage(resPage, page);
      MarkBufferDirty(buffer);
      xlogVacuumPage(gvs.index, buffer);
      set_CritSectionCount((CritSectionCount - 1) >>> 0);
      UnlockReleaseBuffer(buffer);
    } else {
      UnlockReleaseBuffer(buffer);
    }
    vacuum_delay_point(false);
    for (i = 0; i < nRoot[0]; i++) {
      ginVacuumPostingTree(gvs, rootOfPostingTree[i]);
      vacuum_delay_point(false);
    }
    if (blkno === InvalidBlockNumber) {
      // rightmost page
      break;
    }
    buffer = ReadBufferExtended(index, MAIN_FORKNUM, blkno, RBM_NORMAL, info.strategy);
    LockBuffer(buffer, GIN_EXCLUSIVE);
  }
  MemoryContextDelete(gvs.tmpCxt);
  return gvs.result;
}

export function ginvacuumcleanup(info: IndexVacuumInfo, stats: IndexBulkDeleteResult): IndexBulkDeleteResult {
  const index: RelationData = info.index;
  let needLock: boolean = false;
  let npages: BlockNumber = 0;
  let blkno: BlockNumber = 0;
  let totFreePages: BlockNumber = 0;
  let stream: ReadStream = null;
  const ginstate = new GinState();
  // In an autovacuum analyze, we want to clean up pending insertions.
  // Otherwise, an ANALYZE-only call is a no-op.
  if (info.analyze_only) {
    if (info.is_autovacuum) {
      initGinState(ginstate, index);
      ginInsertCleanup(ginstate, false, true, true, stats);
    }
    return stats;
  }
  // Set up all-zero stats and cleanup pending inserts if ginbulkdelete
  // wasn't called
  if (stats === null) {
    stats = IndexBulkDeleteResult.palloc();
    initGinState(ginstate, index);
    ginInsertCleanup(ginstate, !info.is_autovacuum, false, true, stats);
  }
  const idxStat = new GinStatsData();
  // XXX we always report the heap tuple count as the number of index
  // entries.  This is bogus if the index is partial, but it's real hard to
  // tell how many distinct heap entries are referenced by a GIN index.
  stats.num_index_tuples = info.num_heap_tuples > 0 ? info.num_heap_tuples : 0;
  stats.estimated_count = info.estimated_count;
  // Need lock unless it's local to this backend.
  needLock = !(index.rd_islocaltemp || index.rd_createSubid !== 0);
  if (needLock) {
    LockRelationForExtension(index, ExclusiveLock);
  }
  npages = RelationGetNumberOfBlocksInFork(index, MAIN_FORKNUM);
  if (needLock) {
    UnlockRelationForExtension(index, ExclusiveLock);
  }
  totFreePages = 0;
  const p = new BlockRangeReadStreamPrivate();
  // Scan all blocks starting from the root using streaming reads
  p.current_blocknum = GIN_ROOT_BLKNO;
  p.last_exclusive = npages;
  // It is safe to use batchmode as block_range_read_stream_cb takes no
  // locks.
  stream = read_stream_begin_relation(READ_STREAM_MAINTENANCE | READ_STREAM_FULL | READ_STREAM_USE_BATCHING, info.strategy, index, MAIN_FORKNUM, block_range_read_stream_cb, p, 0);
  for (blkno = GIN_ROOT_BLKNO; blkno < npages; blkno++) {
    let buffer: Buffer = 0;
    let page: Ptr = null;
    vacuum_delay_point(false);
    buffer = read_stream_next_buffer(stream, null);
    LockBuffer(buffer, GIN_SHARE);
    page = BufferGetPage(buffer);
    if (GinPageIsRecyclable(page)) {
      RecordFreeIndexPage(index, blkno);
      totFreePages = (totFreePages + 1) >>> 0;
    } else if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 1) !== 0) {
      idxStat.nDataPages = (idxStat.nDataPages + 1) >>> 0;
    } else if (!((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 16) !== 0)) {
      idxStat.nEntryPages = (idxStat.nEntryPages + 1) >>> 0;
      if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0) {
        idxStat.nEntries = BigInt.asIntN(64, idxStat.nEntries + BigInt(PageGetMaxOffsetNumber(page)));
      }
    }
    UnlockReleaseBuffer(buffer);
  }
  read_stream_end(stream);
  // Update the metapage with accurate page and entry counts
  idxStat.nTotalPages = npages;
  ginUpdateStats(info.index, idxStat, false);
  // Finally, vacuum the FSM
  IndexFreeSpaceMapVacuum(info.index);
  stats.pages_free = totFreePages;
  if (needLock) {
    LockRelationForExtension(index, ExclusiveLock);
  }
  stats.num_pages = RelationGetNumberOfBlocksInFork(index, MAIN_FORKNUM);
  if (needLock) {
    UnlockRelationForExtension(index, ExclusiveLock);
  }
  return stats;
}

/** Return whether Page can safely be recycled. */
export function GinPageIsRecyclable(page: Ptr): boolean {
  let delete_xid: TransactionId = 0;
  if (PageIsNew(page)) {
    return true;
  }
  if (!((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 4) !== 0)) {
    return false;
  }
  delete_xid = PageHeaderData.of(page).pd_prune_xid;
  if (delete_xid === 0) {
    return true;
  }
  // If no backend still could view delete_xid as in running, all scans
  // concurrent with ginDeletePostingPage() must have finished.
  return GlobalVisCheckRemovableXid(null, delete_xid);
}

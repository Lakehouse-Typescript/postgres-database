// ginbtree.c
//   page utilities routines for the postgres inverted index access method.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/gin/ginbtree.c
import { GinInitPage, GinNewBuffer } from './ginutil.ts';
import { wal_level } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterBuffer, XLogRegisterData } from '../transam/xloginsert.ts';
import { BufferGetBlockNumber, MarkBufferDirty, ReadBuffer, ReleaseAndReadBuffer, ReleaseBuffer, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { CheckForSerializableConflictIn, PredicateLockPageSplit } from '../../storage/lmgr/predicate.ts';
import { PageGetTempPage } from '../../storage/page/bufpage.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { InjectionPointRun } from '../../utils/misc/injection_point.ts';
import { CurrentMemoryContext, MemoryContextDelete } from '../../utils/mmgr/mcxt.ts';
import { GIN_EXCLUSIVE, GIN_SHARE, GIN_UNLOCK, GPTP_INSERT, GPTP_NO_WORK, GPTP_SPLIT, GinBtreeStack } from '../../../include/access/gin_private.ts';
import { GIN_COMPRESSED, GIN_INCOMPLETE_SPLIT, GIN_LEAF, GinPageOpaqueData } from '../../../include/access/ginblock.ts';
import { GIN_INSERT_ISDATA, GIN_INSERT_ISLEAF, GIN_SPLIT_ROOT, XLOG_GIN_INSERT, XLOG_GIN_SPLIT, ginxlogInsert, ginxlogSplit } from '../../../include/access/ginxlog.ts';
import { RM_GIN_ID } from '../../../include/access/rmgr.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { REGBUF_FORCE_IMAGE, REGBUF_STANDARD } from '../../../include/access/xloginsert.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { BlockIdData, InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BlockIdSet } from '../../../include/storage/block.inline.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Ptr, memcpy, setPlain, sizeof } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { testing } from '../../../runtime/testing.ts';
import type { GinStatsData } from '../../../include/access/gin.ts';
import type { GinBtreeData, GinPlaceToPageRC } from '../../../include/access/gin_private.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'ginbtree.c';

/** Lock buffer by needed method for search. */
export function ginTraverseLock(buffer: Buffer, searchMode: boolean): number {
  let page: Ptr = null;
  let access: number = GIN_SHARE;
  LockBuffer(buffer, GIN_SHARE);
  page = BufferGetPage(buffer);
  if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0) {
    if (searchMode === false) {
      // we should relock our page
      LockBuffer(buffer, GIN_UNLOCK);
      LockBuffer(buffer, GIN_EXCLUSIVE);
      // But root can become non-leaf during relock
      if (!((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0)) {
        // restore old lock type (very rare)
        LockBuffer(buffer, GIN_UNLOCK);
        LockBuffer(buffer, GIN_SHARE);
      } else {
        access = GIN_EXCLUSIVE;
      }
    }
  }
  return access;
}

/**
 * Descend the tree to the leaf page that contains or would contain the key
 * we're searching for. The key should already be filled in 'btree', in
 * tree-type specific manner. If btree->fullScan is true, descends to the
 * leftmost leaf page.
 *
 * If 'searchmode' is false, on return stack->buffer is exclusively locked,
 * and the stack represents the full path to the root. Otherwise stack->buffer
 * is share-locked, and stack->parent is NULL.
 *
 * If 'rootConflictCheck' is true, tree root is checked for serialization
 * conflict.
 */
export function ginFindLeafPage(btree: GinBtreeData, searchMode: boolean, rootConflictCheck: boolean): GinBtreeStack {
  let stack: GinBtreeStack = null;
  stack = new GinBtreeStack();
  stack.blkno = btree.rootBlkno;
  stack.buffer = ReadBuffer(btree.index, btree.rootBlkno);
  stack.parent = null;
  stack.predictNumber = 1;
  if (rootConflictCheck) {
    CheckForSerializableConflictIn(btree.index, null, btree.rootBlkno);
  }
  for (;;) {
    let page: Ptr = null;
    let child: BlockNumber = 0;
    let access: number = 0;
    stack.off = InvalidOffsetNumber;
    page = BufferGetPage(stack.buffer);
    access = ginTraverseLock(stack.buffer, searchMode);
    // If we're going to modify the tree, finish any incomplete splits we
    // encounter on the way.
    if (!searchMode && (GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 64) !== 0) {
      ginFinishOldSplit(btree, stack, null, access);
    }
    // ok, page is correctly locked, we should check to move right ..,
    // root never has a right link, so small optimization
    while (btree.fullScan === false && stack.blkno !== btree.rootBlkno && btree.isMoveRight(btree, page)) {
      const rightlink: BlockNumber = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink;
      if (rightlink === InvalidBlockNumber) {
        // rightmost page
        break;
      }
      stack.buffer = ginStepRight(stack.buffer, btree.index, access);
      stack.blkno = rightlink;
      page = BufferGetPage(stack.buffer);
      if (!searchMode && (GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 64) !== 0) {
        ginFinishOldSplit(btree, stack, null, access);
      }
    }
    if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0) {
      // we found, return locked page
      return stack;
    }
    // now we have correct buffer, try to find child
    child = btree.findChildPage(btree, stack);
    LockBuffer(stack.buffer, GIN_UNLOCK);
    if (searchMode) {
      // in search mode we may forget path to leaf
      stack.blkno = child;
      stack.buffer = ReleaseAndReadBuffer(stack.buffer, btree.index, stack.blkno);
    } else {
      const ptr: GinBtreeStack = new GinBtreeStack();
      ptr.parent = stack;
      stack = ptr;
      stack.blkno = child;
      stack.buffer = ReadBuffer(btree.index, stack.blkno);
      stack.predictNumber = 1;
    }
  }
}

/**
 * Step right from current page.
 *
 * The next page is locked first, before releasing the current page. This is
 * crucial to prevent concurrent VACUUM from deleting a page that we are about
 * to step to. (The lock-coupling isn't strictly necessary when we are
 * traversing the tree to find an insert location, because page deletion grabs
 * a cleanup lock on the root to prevent any concurrent inserts. See Page
 * deletion section in the README. But there's no harm in doing it always.)
 */
export function ginStepRight(buffer: Buffer, index: RelationData, lockmode: number): Buffer {
  let nextbuffer: Buffer = 0;
  let page: Ptr = BufferGetPage(buffer);
  const isLeaf: boolean = (GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0;
  const isData: boolean = (GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 1) !== 0;
  const blkno: BlockNumber = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink;
  nextbuffer = ReadBuffer(index, blkno);
  LockBuffer(nextbuffer, lockmode >>> 0);
  UnlockReleaseBuffer(buffer);
  // Sanity check that the page we stepped to is of similar kind.
  page = BufferGetPage(nextbuffer);
  if (isLeaf !== ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0) || isData !== ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 1) !== 0)) {
    throw elog(21, $c, 192, 'ginStepRight')("right sibling of GIN page is of different type");
  }
  return nextbuffer;
}

export function freeGinBtreeStack(stack: GinBtreeStack): void {
  while (stack) {
    const tmp: GinBtreeStack = stack.parent;
    if (stack.buffer !== InvalidBuffer) {
      ReleaseBuffer(stack.buffer);
    }
    pfree(stack);
    stack = tmp;
  }
}

/**
 * Try to find parent for current stack position. Returns correct parent and
 * child's offset in stack->parent. The root page is never released, to
 * prevent conflict with vacuum process.
 */
export function ginFindParents(btree: GinBtreeData, stack: GinBtreeStack): void {
  let page: Ptr = null;
  let buffer: Buffer = 0;
  let blkno: BlockNumber = 0;
  let leftmostBlkno: BlockNumber = 0;
  let offset: OffsetNumber = 0;
  let root: GinBtreeStack = null;
  let ptr: GinBtreeStack = null;
  // Unwind the stack all the way up to the root, leaving only the root
  // item.
  //
  // Be careful not to release the pin on the root page! The pin on root
  // page is required to lock out concurrent vacuums on the tree.
  root = stack.parent;
  while (root.parent) {
    ReleaseBuffer(root.buffer);
    root = root.parent;
  }
  root.off = InvalidOffsetNumber;
  blkno = root.blkno;
  buffer = root.buffer;
  ptr = new GinBtreeStack();
  for (;;) {
    LockBuffer(buffer, GIN_EXCLUSIVE);
    page = BufferGetPage(buffer);
    if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0) {
      throw elog(21, $c, 256, 'ginFindParents')("Lost path");
    }
    if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 64) !== 0) {
      ptr.blkno = blkno;
      ptr.buffer = buffer;
      // parent may be wrong, but if so, the ginFinishSplit call will
      // recurse to call ginFindParents again to fix it.
      ptr.parent = root;
      ptr.off = InvalidOffsetNumber;
      ginFinishOldSplit(btree, ptr, null, GIN_EXCLUSIVE);
    }
    leftmostBlkno = btree.getLeftMostChild(btree, page);
    while ((offset = btree.findChildPtr(btree, page, stack.blkno, InvalidOffsetNumber)) === InvalidOffsetNumber) {
      blkno = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink;
      if (blkno === InvalidBlockNumber) {
        // Link not present in this level
        LockBuffer(buffer, GIN_UNLOCK);
        // Do not release pin on the root buffer
        if (buffer !== root.buffer) {
          ReleaseBuffer(buffer);
        }
        break;
      }
      buffer = ginStepRight(buffer, btree.index, GIN_EXCLUSIVE);
      page = BufferGetPage(buffer);
      // finish any incomplete splits, as above
      if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 64) !== 0) {
        ptr.blkno = blkno;
        ptr.buffer = buffer;
        ptr.parent = root;
        ptr.off = InvalidOffsetNumber;
        ginFinishOldSplit(btree, ptr, null, GIN_EXCLUSIVE);
      }
    }
    if (blkno !== InvalidBlockNumber) {
      ptr.blkno = blkno;
      ptr.buffer = buffer;
      ptr.parent = root;
      // it may be wrong, but in next call we will
      // correct
      ptr.off = offset;
      stack.parent = ptr;
      return;
    }
    // Descend down to next level
    blkno = leftmostBlkno;
    buffer = ReadBuffer(btree.index, blkno);
  }
}

/**
 * Insert a new item to a page.
 *
 * Returns true if the insertion was finished. On false, the page was split and
 * the parent needs to be updated. (A root split returns true as it doesn't
 * need any further action by the caller to complete.)
 *
 * When inserting a downlink to an internal page, 'childbuf' contains the
 * child page that was split. Its GIN_INCOMPLETE_SPLIT flag will be cleared
 * atomically with the insert. Also, the existing item at offset stack->off
 * in the target page is updated to point to updateblkno.
 *
 * stack->buffer is locked on entry, and is kept locked.
 * Likewise for childbuf, if given.
 */
export function ginPlaceToPage(btree: GinBtreeData, stack: GinBtreeStack, insertdata: any, updateblkno: BlockNumber, childbuf: Buffer, buildStats: GinStatsData): boolean {
  const page: Ptr = BufferGetPage(stack.buffer);
  let result: boolean = false;
  let rc: GinPlaceToPageRC = 0;
  let xlflags: number = 0;
  let childpage: Ptr = null;
  const newlpage = [null] as Arr<Ptr>;
  const newrpage = [null] as Arr<Ptr>;
  const ptp_workspace = [null] as Arr<any>;
  let tmpCxt: MemoryContextData = null;
  let oldCxt: MemoryContextData = null;
  // We do all the work of this function and its subfunctions in a temporary
  // memory context.  This avoids leakages and simplifies APIs, since some
  // subfunctions allocate storage that has to survive until we've finished
  // the WAL insertion.
  tmpCxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("ginPlaceToPage temporary context"), 0, 8192, 8388608);
  oldCxt = MemoryContextSwitchTo(tmpCxt);
  if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 1) !== 0) {
    xlflags |= GIN_INSERT_ISDATA;
  }
  if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0) {
    xlflags |= GIN_INSERT_ISLEAF;
  } else {
    childpage = BufferGetPage(childbuf);
  }
  // See if the incoming tuple will fit on the page.  beginPlaceToPage will
  // decide if the page needs to be split, and will compute the split
  // contents if so.  See comments for beginPlaceToPage and execPlaceToPage
  // functions for more details of the API here.
  rc = btree.beginPlaceToPage(btree, stack.buffer, stack, insertdata, updateblkno, ptp_workspace, newlpage, newrpage);
  if (rc === GPTP_NO_WORK) {
    // Nothing to do
    result = true;
  } else if (rc === GPTP_INSERT) {
    // It will fit, perform the insertion
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    if (btree.index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || btree.index.rd_createSubid === 0 && btree.index.rd_firstRelfilelocatorSubid === 0) && !btree.isBuild) {
      XLogBeginInsert();
    }
    // Perform the page update, dirty and register stack->buffer, and
    // register any extra WAL data.
    btree.execPlaceToPage(btree, stack.buffer, stack, insertdata, updateblkno, ptp_workspace[0]);
    // An insert to an internal page finishes the split of the child.
    if (BufferIsValid(childbuf)) {
      GinPageOpaqueData.of((PageValidateSpecialPointer(childpage), childpage.$add(PageHeaderData.of(childpage).pd_special))).flags &= ~GIN_INCOMPLETE_SPLIT;
      MarkBufferDirty(childbuf);
      if (btree.index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || btree.index.rd_createSubid === 0 && btree.index.rd_firstRelfilelocatorSubid === 0) && !btree.isBuild) {
        XLogRegisterBuffer(1, childbuf, REGBUF_STANDARD);
      }
    }
    if (btree.index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || btree.index.rd_createSubid === 0 && btree.index.rd_firstRelfilelocatorSubid === 0) && !btree.isBuild) {
      let recptr: XLogRecPtr = 0;
      const xlrec = ginxlogInsert.alloc();
      xlrec.flags = xlflags;
      XLogRegisterData(xlrec, ginxlogInsert.$size);
      // Log information about child if this was an insertion of a
      // downlink.
      if (BufferIsValid(childbuf)) {
        const childblknos = BlockIdData.array(2);
        BlockIdSet(childblknos, BufferGetBlockNumber(childbuf));
        BlockIdSet(BlockIdData.at(childblknos, 1), GinPageOpaqueData.of((PageValidateSpecialPointer(childpage), childpage.$add(PageHeaderData.of(childpage).pd_special))).rightlink);
        XLogRegisterData(childblknos, 8);
      }
      recptr = XLogInsert(RM_GIN_ID, XLOG_GIN_INSERT);
      PageSetLSN(page, recptr);
      if (BufferIsValid(childbuf)) {
        PageSetLSN(childpage, recptr);
      }
    }
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
    // Insertion is complete.
    result = true;
  } else if (rc === GPTP_SPLIT) {
    // Didn't fit, need to split.  The split has been computed in newlpage
    // and newrpage, which are pointers to palloc'd pages, not associated
    // with buffers.  stack->buffer is not touched yet.
    let rbuffer: Buffer = 0;
    let savedRightLink: BlockNumber = 0;
    let lbuffer: Buffer = InvalidBuffer;
    let newrootpg: Ptr = null;
    // Get a new index page to become the right page
    rbuffer = GinNewBuffer(btree.index);
    // During index build, count the new page
    if (buildStats) {
      if (btree.isData) {
        buildStats.nDataPages = (buildStats.nDataPages + 1) >>> 0;
      } else {
        buildStats.nEntryPages = (buildStats.nEntryPages + 1) >>> 0;
      }
    }
    savedRightLink = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink;
    const data = ginxlogSplit.alloc();
    // Begin setting up WAL record
    setPlain(data, btree.index.rd_locator, 12);
    data.flags = xlflags;
    if (BufferIsValid(childbuf)) {
      data.leftChildBlkno = BufferGetBlockNumber(childbuf);
      data.rightChildBlkno = GinPageOpaqueData.of((PageValidateSpecialPointer(childpage), childpage.$add(PageHeaderData.of(childpage).pd_special))).rightlink;
    } else {
      data.leftChildBlkno = data.rightChildBlkno = InvalidBlockNumber;
    }
    if (stack.parent === null) {
      // splitting the root, so we need to allocate new left page and
      // place pointers to left and right page on root page.
      lbuffer = GinNewBuffer(btree.index);
      // During index build, count the new left page
      if (buildStats) {
        if (btree.isData) {
          buildStats.nDataPages = (buildStats.nDataPages + 1) >>> 0;
        } else {
          buildStats.nEntryPages = (buildStats.nEntryPages + 1) >>> 0;
        }
      }
      data.rrlink = InvalidBlockNumber;
      data.flags |= GIN_SPLIT_ROOT;
      GinPageOpaqueData.of((PageValidateSpecialPointer(newrpage[0]), newrpage[0].$add(PageHeaderData.of(newrpage[0]).pd_special))).rightlink = InvalidBlockNumber;
      GinPageOpaqueData.of((PageValidateSpecialPointer(newlpage[0]), newlpage[0].$add(PageHeaderData.of(newlpage[0]).pd_special))).rightlink = BufferGetBlockNumber(rbuffer);
      // Construct a new root page containing downlinks to the new left
      // and right pages.  (Do this in a temporary copy rather than
      // overwriting the original page directly, since we're not in the
      // critical section yet.)
      newrootpg = PageGetTempPage(newrpage[0]);
      GinInitPage(newrootpg, (GinPageOpaqueData.of((PageValidateSpecialPointer(newlpage[0]), newlpage[0].$add(PageHeaderData.of(newlpage[0]).pd_special))).flags & -131) >>> 0, BLCKSZ);
      btree.fillRoot(btree, newrootpg, BufferGetBlockNumber(lbuffer), newlpage[0], BufferGetBlockNumber(rbuffer), newrpage[0]);
      if ((GinPageOpaqueData.of((PageValidateSpecialPointer(BufferGetPage(stack.buffer)), BufferGetPage(stack.buffer).$add(PageHeaderData.of(BufferGetPage(stack.buffer)).pd_special))).flags & 2) !== 0) {
        PredicateLockPageSplit(btree.index, BufferGetBlockNumber(stack.buffer), BufferGetBlockNumber(lbuffer));
        PredicateLockPageSplit(btree.index, BufferGetBlockNumber(stack.buffer), BufferGetBlockNumber(rbuffer));
      }
    } else {
      // splitting a non-root page
      data.rrlink = savedRightLink;
      GinPageOpaqueData.of((PageValidateSpecialPointer(newrpage[0]), newrpage[0].$add(PageHeaderData.of(newrpage[0]).pd_special))).rightlink = savedRightLink;
      GinPageOpaqueData.of((PageValidateSpecialPointer(newlpage[0]), newlpage[0].$add(PageHeaderData.of(newlpage[0]).pd_special))).flags |= GIN_INCOMPLETE_SPLIT;
      GinPageOpaqueData.of((PageValidateSpecialPointer(newlpage[0]), newlpage[0].$add(PageHeaderData.of(newlpage[0]).pd_special))).rightlink = BufferGetBlockNumber(rbuffer);
      if ((GinPageOpaqueData.of((PageValidateSpecialPointer(BufferGetPage(stack.buffer)), BufferGetPage(stack.buffer).$add(PageHeaderData.of(BufferGetPage(stack.buffer)).pd_special))).flags & 2) !== 0) {
        PredicateLockPageSplit(btree.index, BufferGetBlockNumber(stack.buffer), BufferGetBlockNumber(rbuffer));
      }
    }
    // OK, we have the new contents of the left page in a temporary copy
    // now (newlpage), and likewise for the new contents of the
    // newly-allocated right block. The original page is still unchanged.
    //
    // If this is a root split, we also have a temporary page containing
    // the new contents of the root.
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    MarkBufferDirty(rbuffer);
    MarkBufferDirty(stack.buffer);
    // Restore the temporary copies over the real buffers.
    if (stack.parent === null) {
      // Splitting the root, three pages to update
      MarkBufferDirty(lbuffer);
      memcpy(page, newrootpg, BLCKSZ);
      memcpy(BufferGetPage(lbuffer), newlpage[0], BLCKSZ);
      memcpy(BufferGetPage(rbuffer), newrpage[0], BLCKSZ);
    } else {
      // Normal split, only two pages to update
      memcpy(page, newlpage[0], BLCKSZ);
      memcpy(BufferGetPage(rbuffer), newrpage[0], BLCKSZ);
    }
    // We also clear childbuf's INCOMPLETE_SPLIT flag, if passed
    if (BufferIsValid(childbuf)) {
      GinPageOpaqueData.of((PageValidateSpecialPointer(childpage), childpage.$add(PageHeaderData.of(childpage).pd_special))).flags &= ~GIN_INCOMPLETE_SPLIT;
      MarkBufferDirty(childbuf);
    }
    // write WAL record
    if (btree.index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || btree.index.rd_createSubid === 0 && btree.index.rd_firstRelfilelocatorSubid === 0) && !btree.isBuild) {
      let recptr: XLogRecPtr = 0;
      XLogBeginInsert();
      // We just take full page images of all the split pages. Splits
      // are uncommon enough that it's not worth complicating the code
      // to be more efficient.
      if (stack.parent === null) {
        XLogRegisterBuffer(0, lbuffer, REGBUF_FORCE_IMAGE | REGBUF_STANDARD);
        XLogRegisterBuffer(1, rbuffer, REGBUF_FORCE_IMAGE | REGBUF_STANDARD);
        XLogRegisterBuffer(2, stack.buffer, REGBUF_FORCE_IMAGE | REGBUF_STANDARD);
      } else {
        XLogRegisterBuffer(0, stack.buffer, REGBUF_FORCE_IMAGE | REGBUF_STANDARD);
        XLogRegisterBuffer(1, rbuffer, REGBUF_FORCE_IMAGE | REGBUF_STANDARD);
      }
      if (BufferIsValid(childbuf)) {
        XLogRegisterBuffer(3, childbuf, REGBUF_STANDARD);
      }
      XLogRegisterData(data, sizeof(ginxlogSplit));
      recptr = XLogInsert(RM_GIN_ID, XLOG_GIN_SPLIT);
      PageSetLSN(page, recptr);
      PageSetLSN(BufferGetPage(rbuffer), recptr);
      if (stack.parent === null) {
        PageSetLSN(BufferGetPage(lbuffer), recptr);
      }
      if (BufferIsValid(childbuf)) {
        PageSetLSN(childpage, recptr);
      }
    }
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
    // We can release the locks/pins on the new pages now, but keep
    // stack->buffer locked.  childbuf doesn't get unlocked either.
    UnlockReleaseBuffer(rbuffer);
    if (stack.parent === null) {
      UnlockReleaseBuffer(lbuffer);
    }
    // If we split the root, we're done. Otherwise the split is not
    // complete until the downlink for the new page has been inserted to
    // the parent.
    result = stack.parent === null;
  } else {
    throw elog(21, $c, 650, 'ginPlaceToPage')("invalid return code from GIN beginPlaceToPage method: %d", rc);
    result = false; // keep compiler quiet
  }
  // Clean up temp context
  MemoryContextSwitchTo(oldCxt);
  MemoryContextDelete(tmpCxt);
  return result;
}

/**
 * Finish a split by inserting the downlink for the new page to parent.
 *
 * On entry, stack->buffer is exclusively locked.
 *
 * If freestack is true, all the buffers are released and unlocked as we
 * crawl up the tree, and 'stack' is freed. Otherwise stack->buffer is kept
 * locked, and stack is unmodified, except for possibly moving right to find
 * the correct parent of page.
 */
export function ginFinishSplit(btree: GinBtreeData, stack: GinBtreeStack, freestack: boolean, buildStats: GinStatsData): void {
  let page: Ptr = null;
  let done: boolean = false;
  let first: boolean = true;
  // this loop crawls up the stack until the insertion is complete
  do {
    let parent: GinBtreeStack = stack.parent;
    let insertdata: any = null;
    let updateblkno: BlockNumber = 0;
    if ((GinPageOpaqueData.of((PageValidateSpecialPointer(BufferGetPage(stack.buffer)), BufferGetPage(stack.buffer).$add(PageHeaderData.of(BufferGetPage(stack.buffer)).pd_special))).flags & 2) !== 0) {
      if (testing) {
        InjectionPointRun($("gin-leave-leaf-split-incomplete"), null);
      }
    } else {
      if (testing) {
        InjectionPointRun($("gin-leave-internal-split-incomplete"), null);
      }
    }
    // search parent to lock
    LockBuffer(parent.buffer, GIN_EXCLUSIVE);
    // If the parent page was incompletely split, finish that split first,
    // then continue with the current one.
    //
    // Note: we have to finish *all* incomplete splits we encounter, even
    // if we have to move right. Otherwise we might choose as the target a
    // page that has no downlink in the parent, and splitting it further
    // would fail.
    if ((GinPageOpaqueData.of((PageValidateSpecialPointer(BufferGetPage(parent.buffer)), BufferGetPage(parent.buffer).$add(PageHeaderData.of(BufferGetPage(parent.buffer)).pd_special))).flags & 64) !== 0) {
      ginFinishOldSplit(btree, parent, buildStats, GIN_EXCLUSIVE);
    }
    // move right if it's needed
    page = BufferGetPage(parent.buffer);
    while ((parent.off = btree.findChildPtr(btree, page, stack.blkno, parent.off)) === InvalidOffsetNumber) {
      if (GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink === 0xffffffff) {
        // rightmost page, but we don't find parent, we should use
        // plain search...
        LockBuffer(parent.buffer, GIN_UNLOCK);
        ginFindParents(btree, stack);
        parent = stack.parent;
        break;
      }
      parent.buffer = ginStepRight(parent.buffer, btree.index, GIN_EXCLUSIVE);
      parent.blkno = BufferGetBlockNumber(parent.buffer);
      page = BufferGetPage(parent.buffer);
      if ((GinPageOpaqueData.of((PageValidateSpecialPointer(BufferGetPage(parent.buffer)), BufferGetPage(parent.buffer).$add(PageHeaderData.of(BufferGetPage(parent.buffer)).pd_special))).flags & 64) !== 0) {
        ginFinishOldSplit(btree, parent, buildStats, GIN_EXCLUSIVE);
      }
    }
    // insert the downlink
    insertdata = btree.prepareDownlink(btree, stack.buffer);
    updateblkno = GinPageOpaqueData.of((PageValidateSpecialPointer(BufferGetPage(stack.buffer)), BufferGetPage(stack.buffer).$add(PageHeaderData.of(BufferGetPage(stack.buffer)).pd_special))).rightlink;
    done = ginPlaceToPage(btree, parent, insertdata, updateblkno, stack.buffer, buildStats);
    pfree(insertdata);
    // If the caller requested to free the stack, unlock and release the
    // child buffer now. Otherwise keep it pinned and locked, but if we
    // have to recurse up the tree, we can unlock the upper pages, only
    // keeping the page at the bottom of the stack locked.
    if (!first || freestack) {
      LockBuffer(stack.buffer, GIN_UNLOCK);
    }
    if (freestack) {
      ReleaseBuffer(stack.buffer);
      pfree(stack);
    }
    stack = parent;
    first = false;
  } while (!done);
  // unlock the parent
  LockBuffer(stack.buffer, GIN_UNLOCK);
  if (freestack) {
    freeGinBtreeStack(stack);
  }
}

/**
 * An entry point to ginFinishSplit() that is used when we stumble upon an
 * existing incompletely split page in the tree, as opposed to completing a
 * split that we just made ourselves. The difference is that stack->buffer may
 * be merely share-locked on entry, and will be upgraded to exclusive mode.
 *
 * Note: Upgrading the lock momentarily releases it. Doing that in a scan
 * would not be OK, because a concurrent VACUUM might delete the page while
 * we're not holding the lock. It's OK in an insert, though, because VACUUM
 * has a different mechanism that prevents it from running concurrently with
 * inserts. (Namely, it holds a cleanup lock on the root.)
 */
export function ginFinishOldSplit(btree: GinBtreeData, stack: GinBtreeStack, buildStats: GinStatsData, access: number): void {
  if (testing) {
    InjectionPointRun($("gin-finish-incomplete-split"), null);
  }
  elog(14, $c, 782, 'ginFinishOldSplit')?.("finishing incomplete split of block %u in gin index \"%s\"", stack.blkno, btree.index.rd_rel.relname.data);
  if (access === GIN_SHARE) {
    LockBuffer(stack.buffer, GIN_UNLOCK);
    LockBuffer(stack.buffer, GIN_EXCLUSIVE);
    if (!((GinPageOpaqueData.of((PageValidateSpecialPointer(BufferGetPage(stack.buffer)), BufferGetPage(stack.buffer).$add(PageHeaderData.of(BufferGetPage(stack.buffer)).pd_special))).flags & 64) !== 0)) {
      // Someone else already completed the split while we were not
      // holding the lock.
      return;
    }
  }
  ginFinishSplit(btree, stack, false, buildStats);
}

/**
 * Insert a value to tree described by stack.
 *
 * The value to be inserted is given in 'insertdata'. Its format depends
 * on whether this is an entry or data tree, ginInsertValue just passes it
 * through to the tree-specific callback function.
 *
 * During an index build, buildStats is non-null and the counters it contains
 * are incremented as needed.
 *
 * NB: the passed-in stack is freed, as though by freeGinBtreeStack.
 */
export function ginInsertValue(btree: GinBtreeData, stack: GinBtreeStack, insertdata: any, buildStats: GinStatsData): void {
  let done: boolean = false;
  // If the leaf page was incompletely split, finish the split first
  if ((GinPageOpaqueData.of((PageValidateSpecialPointer(BufferGetPage(stack.buffer)), BufferGetPage(stack.buffer).$add(PageHeaderData.of(BufferGetPage(stack.buffer)).pd_special))).flags & 64) !== 0) {
    ginFinishOldSplit(btree, stack, buildStats, GIN_EXCLUSIVE);
  }
  done = ginPlaceToPage(btree, stack, insertdata, InvalidBlockNumber, InvalidBuffer, buildStats);
  if (done) {
    LockBuffer(stack.buffer, GIN_UNLOCK);
    freeGinBtreeStack(stack);
  } else {
    ginFinishSplit(btree, stack, true, buildStats);
  }
}

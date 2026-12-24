// brin_pageops.c
//   Page-handling routines for BRIN indexes
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/brin/brin_pageops.c
import { brinLockRevmapPageForUpdate, brinRevmapExtend, brinSetHeapBlockItemptr } from './brin_revmap.ts';
import { brin_copy_tuple, brin_tuples_equal } from './brin_tuple.ts';
import { wal_level } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterBufData, XLogRegisterBuffer, XLogRegisterData, log_newpage_buffer } from '../transam/xloginsert.ts';
import { BufferGetBlockNumber, MarkBufferDirty, MarkBufferDirtyHint, ReadBuffer, ReleaseBuffer, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { FreeSpaceMapVacuumRange, GetPageWithFreeSpace, RecordAndGetPageWithFreeSpace, RecordPageWithFreeSpace } from '../../storage/freespace/freespace.ts';
import { LockRelationForExtension, UnlockRelationForExtension } from '../../storage/lmgr/lmgr.ts';
import { PageAddItemExtended, PageGetExactFreeSpace, PageGetFreeSpace, PageIndexTupleDeleteNoCompact, PageIndexTupleOverwrite, PageInit } from '../../storage/page/bufpage.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { BRIN_EVACUATE_PAGE, BRIN_META_MAGIC, BRIN_PAGETYPE_META, BRIN_PAGETYPE_REGULAR, BrinMetaPageData, BrinSpecialSpace } from '../../../include/access/brin_page.ts';
import { BrinTuple } from '../../../include/access/brin_tuple.ts';
import { SizeOfBrinInsert, SizeOfBrinSamepageUpdate, SizeOfBrinUpdate, XLOG_BRIN_INIT_PAGE, XLOG_BRIN_INSERT, XLOG_BRIN_SAMEPAGE_UPDATE, XLOG_BRIN_UPDATE, xl_brin_insert, xl_brin_samepage_update, xl_brin_update } from '../../../include/access/brin_xlog.ts';
import { RM_BRIN_ID } from '../../../include/access/rmgr.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { REGBUF_STANDARD, REGBUF_WILL_INIT } from '../../../include/access/xloginsert.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BUFFER_LOCK_EXCLUSIVE, BUFFER_LOCK_SHARE, BUFFER_LOCK_UNLOCK, P_NEW } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetContents, PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageIsNew, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerSet } from '../../../include/storage/itemptr.inline.ts';
import { ExclusiveLock, ShareLock } from '../../../include/storage/lockdefs.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { RelationGetSmgr } from '../../../include/utils/rel.inline.ts';
import { Arr, Ptr, setPlain } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { BrinRevmap } from './brin_revmap.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const BrinMaxItemSize = 8152;

/** For error reports. */
const $c = 'brin_pageops.c';

// Maximum size of an entry in a BRIN_PAGETYPE_REGULAR page.  We can tolerate
// a single item per page, unlike other index AMs.

/**
 * Update tuple origtup (size origsz), located in offset oldoff of buffer
 * oldbuf, to newtup (size newsz) as summary tuple for the page range starting
 * at heapBlk.  oldbuf must not be locked on entry, and is not locked at exit.
 *
 * If samepage is true, attempt to put the new tuple in the same page, but if
 * there's no room, use some other one.
 *
 * If the update is successful, return true; the revmap is updated to point to
 * the new tuple.  If the update is not done for whatever reason, return false.
 * Caller may retry the update if this happens.
 */
export function brin_doupdate(idxrel: RelationData, pagesPerRange: BlockNumber, revmap: BrinRevmap, heapBlk: BlockNumber, oldbuf: Buffer, oldoff: OffsetNumber, origtup: BrinTuple, origsz: number, newtup: BrinTuple, newsz: number, samepage: boolean): boolean {
  let oldpage: Ptr = null;
  let oldlp: ItemIdData = null;
  let oldtup: BrinTuple = null;
  let oldsz: number = 0;
  let newbuf: Buffer = 0;
  let newblk: BlockNumber = InvalidBlockNumber;
  const extended = [false];
  // If the item is oversized, don't bother.
  if (newsz > BrinMaxItemSize) {
    throw ereport(21, $c, 73, 'brin_doupdate')(errcode(261), errmsg("index row size %zu exceeds maximum %zu for index \"%s\"", newsz, 8152, idxrel.rd_rel.relname.data));
    return false; // keep compiler quiet
  }
  // make sure the revmap is long enough to contain the entry we need
  brinRevmapExtend(revmap, heapBlk);
  if (!samepage) {
    // need a page on which to put the item
    newbuf = brin_getinsertbuffer(idxrel, oldbuf, newsz, extended);
    if (!BufferIsValid(newbuf)) {
      return false;
    }
    // Note: it's possible (though unlikely) that the returned newbuf is
    // the same as oldbuf, if brin_getinsertbuffer determined that the old
    // buffer does in fact have enough space.
    if (newbuf === oldbuf) {
      newbuf = InvalidBuffer;
    } else {
      newblk = BufferGetBlockNumber(newbuf);
    }
  } else {
    LockBuffer(oldbuf, BUFFER_LOCK_EXCLUSIVE);
    newbuf = InvalidBuffer;
    extended[0] = false;
  }
  oldpage = BufferGetPage(oldbuf);
  oldlp = PageGetItemId(oldpage, oldoff);
  // Check that the old tuple wasn't updated concurrently: it might have
  // moved someplace else entirely, and for that matter the whole page
  // might've become a revmap page.  Note that in the first two cases
  // checked here, the "oldlp" we just calculated is garbage; but
  // PageGetItemId() is simple enough that it was safe to do that
  // calculation anyway.
  if (!(BrinSpecialSpace.of((PageValidateSpecialPointer(oldpage), oldpage.$add(PageHeaderData.of(oldpage).pd_special))).vector$at(3) === 0xf093) || oldoff > PageGetMaxOffsetNumber(oldpage) || !((oldlp.lp_flags | 0) === 1)) {
    LockBuffer(oldbuf, BUFFER_LOCK_UNLOCK);
    // If this happens, and the new buffer was obtained by extending the
    // relation, then we need to ensure we don't leave it uninitialized or
    // forget about it.
    if (BufferIsValid(newbuf)) {
      if (extended[0]) {
        brin_initialize_empty_new_buffer(idxrel, newbuf);
      }
      UnlockReleaseBuffer(newbuf);
      if (extended[0]) {
        FreeSpaceMapVacuumRange(idxrel, newblk, (newblk + 1) >>> 0);
      }
    }
    return false;
  }
  oldsz = oldlp.lp_len;
  oldtup = BrinTuple.of(PageGetItem(oldpage, oldlp));
  // ... or it might have been updated in place to different contents.
  if (!brin_tuples_equal(oldtup, oldsz, origtup, origsz)) {
    LockBuffer(oldbuf, BUFFER_LOCK_UNLOCK);
    if (BufferIsValid(newbuf)) {
      // As above, initialize and record new page if we got one
      if (extended[0]) {
        brin_initialize_empty_new_buffer(idxrel, newbuf);
      }
      UnlockReleaseBuffer(newbuf);
      if (extended[0]) {
        FreeSpaceMapVacuumRange(idxrel, newblk, (newblk + 1) >>> 0);
      }
    }
    return false;
  }
  // Great, the old tuple is intact.  We can proceed with the update.
  //
  // If there's enough room in the old page for the new tuple, replace it.
  //
  // Note that there might now be enough space on the page even though the
  // caller told us there isn't, if a concurrent update moved another tuple
  // elsewhere or replaced a tuple with a smaller one.
  if ((BrinSpecialSpace.of((PageValidateSpecialPointer(oldpage), oldpage.$add(PageHeaderData.of(oldpage).pd_special))).vector$at(2) & BRIN_EVACUATE_PAGE) === 0 && brin_can_do_samepage_update(oldbuf, origsz, newsz)) {
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    if (!PageIndexTupleOverwrite(oldpage, oldoff, newtup, newsz)) {
      throw elog(21, $c, 180, 'brin_doupdate')("failed to replace BRIN tuple");
    }
    MarkBufferDirty(oldbuf);
    // XLOG stuff
    if (idxrel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || idxrel.rd_createSubid === 0 && idxrel.rd_firstRelfilelocatorSubid === 0)) {
      let recptr: XLogRecPtr = 0;
      const info: number = XLOG_BRIN_SAMEPAGE_UPDATE;
      const xlrec = xl_brin_samepage_update.alloc();
      xlrec.offnum = oldoff;
      XLogBeginInsert();
      XLogRegisterData(xlrec, SizeOfBrinSamepageUpdate);
      XLogRegisterBuffer(0, oldbuf, REGBUF_STANDARD);
      XLogRegisterBufData(0, newtup, newsz >>> 0);
      recptr = XLogInsert(RM_BRIN_ID, info);
      PageSetLSN(oldpage, recptr);
    }
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
    LockBuffer(oldbuf, BUFFER_LOCK_UNLOCK);
    if (BufferIsValid(newbuf)) {
      // As above, initialize and record new page if we got one
      if (extended[0]) {
        brin_initialize_empty_new_buffer(idxrel, newbuf);
      }
      UnlockReleaseBuffer(newbuf);
      if (extended[0]) {
        FreeSpaceMapVacuumRange(idxrel, newblk, (newblk + 1) >>> 0);
      }
    }
    return true;
  } else if (newbuf === InvalidBuffer) {
    // Not enough space, but caller said that there was. Tell them to
    // start over.
    LockBuffer(oldbuf, BUFFER_LOCK_UNLOCK);
    return false;
  } else {
    // Not enough free space on the oldpage. Put the new tuple on the new
    // page, and update the revmap.
    const newpage: Ptr = BufferGetPage(newbuf);
    let revmapbuf: Buffer = 0;
    let newoff: OffsetNumber = 0;
    let freespace: number = 0;
    revmapbuf = brinLockRevmapPageForUpdate(revmap, heapBlk);
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    // We need to initialize the page if it's newly obtained.  Note we
    // will WAL-log the initialization as part of the update, so we don't
    // need to do that here.
    if (extended[0]) {
      brin_page_init(newpage, BRIN_PAGETYPE_REGULAR);
    }
    PageIndexTupleDeleteNoCompact(oldpage, oldoff);
    newoff = PageAddItemExtended(newpage, newtup, newsz, 0, 0);
    if (newoff === InvalidOffsetNumber) {
      throw elog(21, $c, 255, 'brin_doupdate')("failed to add BRIN tuple to new page");
    }
    MarkBufferDirty(oldbuf);
    MarkBufferDirty(newbuf);
    // needed to update FSM below
    if (extended[0]) {
      freespace = br_page_get_freespace(newpage);
    }
    const newtid = ItemPointerData.alloc();
    ItemPointerSet(newtid, newblk, newoff);
    brinSetHeapBlockItemptr(revmapbuf, pagesPerRange, heapBlk, setPlain(ItemPointerData.alloc(), newtid, 6));
    MarkBufferDirty(revmapbuf);
    // XLOG stuff
    if (idxrel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || idxrel.rd_createSubid === 0 && idxrel.rd_firstRelfilelocatorSubid === 0)) {
      let recptr: XLogRecPtr = 0;
      let info: number = 0;
      info = (XLOG_BRIN_UPDATE | (extended[0] ? XLOG_BRIN_INIT_PAGE : 0)) & 0xff;
      const xlrec = xl_brin_update.alloc();
      xlrec.$m.setU16(xlrec.$o + 12 /* insert.offnum */, newoff);
      xlrec.$m.setU32(xlrec.$o + 4 /* insert.heapBlk */, heapBlk);
      xlrec.$m.setU32(xlrec.$o + 8 /* insert.pagesPerRange */, pagesPerRange);
      xlrec.oldOffnum = oldoff;
      XLogBeginInsert();
      // new page
      XLogRegisterData(xlrec, SizeOfBrinUpdate);
      XLogRegisterBuffer(0, newbuf, (REGBUF_STANDARD | (extended[0] ? REGBUF_WILL_INIT : 0)) & 0xff);
      XLogRegisterBufData(0, newtup, newsz >>> 0);
      // revmap page
      XLogRegisterBuffer(1, revmapbuf, 0);
      // old page
      XLogRegisterBuffer(2, oldbuf, REGBUF_STANDARD);
      recptr = XLogInsert(RM_BRIN_ID, info);
      PageSetLSN(oldpage, recptr);
      PageSetLSN(newpage, recptr);
      PageSetLSN(BufferGetPage(revmapbuf), recptr);
    }
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
    LockBuffer(revmapbuf, BUFFER_LOCK_UNLOCK);
    LockBuffer(oldbuf, BUFFER_LOCK_UNLOCK);
    UnlockReleaseBuffer(newbuf);
    if (extended[0]) {
      RecordPageWithFreeSpace(idxrel, newblk, freespace);
      FreeSpaceMapVacuumRange(idxrel, newblk, (newblk + 1) >>> 0);
    }
    return true;
  }
}

/** Return whether brin_doupdate can do a samepage update. */
export function brin_can_do_samepage_update(buffer: Buffer, origsz: number, newsz: number): boolean {
  return newsz <= origsz || PageGetExactFreeSpace(BufferGetPage(buffer)) >= newsz - origsz;
}

/**
 * Insert an index tuple into the index relation.  The revmap is updated to
 * mark the range containing the given page as pointing to the inserted entry.
 * A WAL record is written.
 *
 * The buffer, if valid, is first checked for free space to insert the new
 * entry; if there isn't enough, a new buffer is obtained and pinned.  No
 * buffer lock must be held on entry, no buffer lock is held on exit.
 *
 * Return value is the offset number where the tuple was inserted.
 */
export function brin_doinsert(idxrel: RelationData, pagesPerRange: BlockNumber, revmap: BrinRevmap, buffer: Arr<Buffer>, heapBlk: BlockNumber, tup: BrinTuple, itemsz: number): OffsetNumber {
  let page: Ptr = null;
  let blk: BlockNumber = 0;
  let off: OffsetNumber = 0;
  let freespace: number = 0;
  let revmapbuf: Buffer = 0;
  const extended = [false];
  // If the item is oversized, don't even bother.
  if (itemsz > BrinMaxItemSize) {
    throw ereport(21, $c, 358, 'brin_doinsert')(errcode(261), errmsg("index row size %zu exceeds maximum %zu for index \"%s\"", itemsz, 8152, idxrel.rd_rel.relname.data));
    return InvalidOffsetNumber; // keep compiler quiet
  }
  // Make sure the revmap is long enough to contain the entry we need
  brinRevmapExtend(revmap, heapBlk);
  // Acquire lock on buffer supplied by caller, if any.  If it doesn't have
  // enough space, unpin it to obtain a new one below.
  if (BufferIsValid(buffer[0])) {
    // It's possible that another backend (or ourselves!) extended the
    // revmap over the page we held a pin on, so we cannot assume that
    // it's still a regular page.
    LockBuffer(buffer[0], BUFFER_LOCK_EXCLUSIVE);
    if (br_page_get_freespace(BufferGetPage(buffer[0])) < itemsz) {
      UnlockReleaseBuffer(buffer[0]);
      buffer[0] = InvalidBuffer;
    }
  }
  // If we still don't have a usable buffer, have brin_getinsertbuffer
  // obtain one for us.
  if (!BufferIsValid(buffer[0])) {
    do {
      buffer[0] = brin_getinsertbuffer(idxrel, InvalidBuffer, itemsz, extended);
    } while (!BufferIsValid(buffer[0]));
  } else {
    extended[0] = false;
  }
  // Now obtain lock on revmap buffer
  revmapbuf = brinLockRevmapPageForUpdate(revmap, heapBlk);
  page = BufferGetPage(buffer[0]);
  blk = BufferGetBlockNumber(buffer[0]);
  // Execute the actual insertion
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  if (extended[0]) {
    brin_page_init(page, BRIN_PAGETYPE_REGULAR);
  }
  off = PageAddItemExtended(page, tup, itemsz, 0, 0);
  if (off === InvalidOffsetNumber) {
    throw elog(21, $c, 412, 'brin_doinsert')("failed to add BRIN tuple to new page");
  }
  MarkBufferDirty(buffer[0]);
  // needed to update FSM below
  if (extended[0]) {
    freespace = br_page_get_freespace(page);
  }
  const tid = ItemPointerData.alloc();
  ItemPointerSet(tid, blk, off);
  brinSetHeapBlockItemptr(revmapbuf, pagesPerRange, heapBlk, setPlain(ItemPointerData.alloc(), tid, 6));
  MarkBufferDirty(revmapbuf);
  // XLOG stuff
  if (idxrel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || idxrel.rd_createSubid === 0 && idxrel.rd_firstRelfilelocatorSubid === 0)) {
    let recptr: XLogRecPtr = 0;
    let info: number = 0;
    info = (XLOG_BRIN_INSERT | (extended[0] ? XLOG_BRIN_INIT_PAGE : 0)) & 0xff;
    const xlrec = xl_brin_insert.alloc();
    xlrec.heapBlk = heapBlk;
    xlrec.pagesPerRange = pagesPerRange;
    xlrec.offnum = off;
    XLogBeginInsert();
    XLogRegisterData(xlrec, SizeOfBrinInsert);
    XLogRegisterBuffer(0, buffer[0], (REGBUF_STANDARD | (extended[0] ? REGBUF_WILL_INIT : 0)) & 0xff);
    XLogRegisterBufData(0, tup, itemsz >>> 0);
    XLogRegisterBuffer(1, revmapbuf, 0);
    recptr = XLogInsert(RM_BRIN_ID, info);
    PageSetLSN(page, recptr);
    PageSetLSN(BufferGetPage(revmapbuf), recptr);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // Tuple is firmly on buffer; we can release our locks
  LockBuffer(buffer[0], BUFFER_LOCK_UNLOCK);
  LockBuffer(revmapbuf, BUFFER_LOCK_UNLOCK);
  if (extended[0]) {
    RecordPageWithFreeSpace(idxrel, blk, freespace);
    FreeSpaceMapVacuumRange(idxrel, blk, (blk + 1) >>> 0);
  }
  return off;
}

/**
 * Initialize a page with the given type.
 *
 * Caller is responsible for marking it dirty, as appropriate.
 */
export function brin_page_init(page: Ptr, type: number): void {
  PageInit(page, BLCKSZ, BrinSpecialSpace.$size);
  BrinSpecialSpace.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).vector$put(3, type);
}

/** Initialize a new BRIN index's metapage. */
export function brin_metapage_init(page: Ptr, pagesPerRange: BlockNumber, version: number): void {
  let metadata: BrinMetaPageData = null;
  brin_page_init(page, BRIN_PAGETYPE_META);
  metadata = BrinMetaPageData.of(PageGetContents(page));
  metadata.brinMagic = BRIN_META_MAGIC;
  metadata.brinVersion = version;
  metadata.pagesPerRange = pagesPerRange;
  // Note we cheat here a little.  0 is not a valid revmap block number
  // (because it's the metapage buffer), but doing this enables the first
  // revmap page to be created when the index is.
  metadata.lastRevmapPage = 0;
  // Set pd_lower just past the end of the metadata.  This is essential,
  // because without doing so, metadata will be lost if xlog.c compresses
  // the page.
  PageHeaderData.of(page).pd_lower = metadata.$add(BrinMetaPageData.$size).$o - page.$o & 0xffff;
}

/**
 * Initiate page evacuation protocol.
 *
 * The page must be locked in exclusive mode by the caller.
 *
 * If the page is not yet initialized or empty, return false without doing
 * anything; it can be used for revmap without any further changes.  If it
 * contains tuples, mark it for evacuation and return true.
 */
export function brin_start_evacuating_page(idxRel: RelationData, buf: Buffer): boolean {
  let off: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let page: Ptr = null;
  page = BufferGetPage(buf);
  if (PageIsNew(page)) {
    return false;
  }
  maxoff = PageGetMaxOffsetNumber(page);
  for (off = FirstOffsetNumber; off <= maxoff; off++) {
    let lp: ItemIdData = null;
    lp = PageGetItemId(page, off);
    if ((lp.lp_flags | 0) !== 0) {
      // Prevent other backends from adding more stuff to this page:
      // BRIN_EVACUATE_PAGE informs br_page_get_freespace that this page
      // can no longer be used to add new tuples.  Note that this flag
      // is not WAL-logged, except accidentally.
      BrinSpecialSpace.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).vector$put(2, (BrinSpecialSpace.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).vector$at(2) | BRIN_EVACUATE_PAGE) & 0xffff);
      MarkBufferDirtyHint(buf, true);
      return true;
    }
  }
  return false;
}

/**
 * Move all tuples out of a page.
 *
 * The caller must hold lock on the page. The lock and pin are released.
 */
export function brin_evacuate_page(idxRel: RelationData, pagesPerRange: BlockNumber, revmap: BrinRevmap, buf: Buffer): void {
  let off: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let page: Ptr = null;
  const btup: BrinTuple = null;
  const btupsz = [0];
  page = BufferGetPage(buf);
  maxoff = PageGetMaxOffsetNumber(page);
  for (off = FirstOffsetNumber; off <= maxoff; off++) {
    let tup: BrinTuple = null;
    let sz: number = 0;
    let lp: ItemIdData = null;
    CHECK_FOR_INTERRUPTS();
    lp = PageGetItemId(page, off);
    if ((lp.lp_flags | 0) !== 0) {
      sz = lp.lp_len;
      tup = BrinTuple.of(PageGetItem(page, lp));
      tup = brin_copy_tuple(tup, sz, btup, btupsz);
      LockBuffer(buf, BUFFER_LOCK_UNLOCK);
      if (!brin_doupdate(idxRel, pagesPerRange, revmap, tup.bt_blkno, buf, off, tup, sz, tup, sz, false)) {
        off = off - 1; // retry
      }
      LockBuffer(buf, BUFFER_LOCK_SHARE);
      // It's possible that someone extended the revmap over this page
      if (!(BrinSpecialSpace.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).vector$at(3) === 0xf093)) {
        break;
      }
    }
  }
  UnlockReleaseBuffer(buf);
}

/**
 * Given a BRIN index page, initialize it if necessary, and record its
 * current free space in the FSM.
 *
 * The main use for this is when, during vacuuming, an uninitialized page is
 * found, which could be the result of relation extension followed by a crash
 * before the page can be used.
 *
 * Here, we don't bother to update upper FSM pages, instead expecting that our
 * caller (brin_vacuum_scan) will fix them at the end of the scan.  Elsewhere
 * in this file, it's generally a good idea to propagate additions of free
 * space into the upper FSM pages immediately.
 */
export function brin_page_cleanup(idxrel: RelationData, buf: Buffer): void {
  const page: Ptr = BufferGetPage(buf);
  // If a page was left uninitialized, initialize it now; also record it in
  // FSM.
  //
  // Somebody else might be extending the relation concurrently.  To avoid
  // re-initializing the page before they can grab the buffer lock, we
  // acquire the extension lock momentarily.  Since they hold the extension
  // lock from before getting the page and after its been initialized, we're
  // sure to see their initialization.
  if (PageIsNew(page)) {
    LockRelationForExtension(idxrel, ShareLock);
    UnlockRelationForExtension(idxrel, ShareLock);
    LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
    if (PageIsNew(page)) {
      brin_initialize_empty_new_buffer(idxrel, buf);
      LockBuffer(buf, BUFFER_LOCK_UNLOCK);
      return;
    }
    LockBuffer(buf, BUFFER_LOCK_UNLOCK);
  }
  // Nothing to be done for non-regular index pages
  if (BrinSpecialSpace.of((PageValidateSpecialPointer(BufferGetPage(buf)), BufferGetPage(buf).$add(PageHeaderData.of(BufferGetPage(buf)).pd_special))).vector$at(3) === 0xf091 || BrinSpecialSpace.of((PageValidateSpecialPointer(BufferGetPage(buf)), BufferGetPage(buf).$add(PageHeaderData.of(BufferGetPage(buf)).pd_special))).vector$at(3) === 0xf092) {
    return;
  }
  // Measure free space and record it
  RecordPageWithFreeSpace(idxrel, BufferGetBlockNumber(buf), br_page_get_freespace(page));
}

/**
 * Return a pinned and exclusively locked buffer which can be used to insert an
 * index item of size itemsz (caller must ensure not to request sizes
 * impossible to fulfill).  If oldbuf is a valid buffer, it is also locked (in
 * an order determined to avoid deadlocks).
 *
 * If we find that the old page is no longer a regular index page (because
 * of a revmap extension), the old buffer is unlocked and we return
 * InvalidBuffer.
 *
 * If there's no existing page with enough free space to accommodate the new
 * item, the relation is extended.  If this happens, *extended is set to true,
 * and it is the caller's responsibility to initialize the page (and WAL-log
 * that fact) prior to use.  The caller should also update the FSM with the
 * page's remaining free space after the insertion.
 *
 * Note that the caller is not expected to update FSM unless *extended is set
 * true.  This policy means that we'll update FSM when a page is created, and
 * when it's found to have too little space for a desired tuple insertion,
 * but not every single time we add a tuple to the page.
 *
 * Note that in some corner cases it is possible for this routine to extend
 * the relation and then not return the new page.  It is this routine's
 * responsibility to WAL-log the page initialization and to record the page in
 * FSM if that happens, since the caller certainly can't do it.
 */
export function brin_getinsertbuffer(irel: RelationData, oldbuf: Buffer, itemsz: number, extended: Arr<boolean>): Buffer {
  let oldblk: BlockNumber = 0;
  let newblk: BlockNumber = 0;
  let page: Ptr = null;
  let freespace: number = 0;
  // callers must have checked
  if (BufferIsValid(oldbuf)) {
    oldblk = BufferGetBlockNumber(oldbuf);
  } else {
    oldblk = InvalidBlockNumber;
  }
  // Choose initial target page, re-using existing target if known
  newblk = irel.rd_smgr !== null ? irel.rd_smgr.smgr_targblock : 0xffffffff;
  if (newblk === InvalidBlockNumber) {
    newblk = GetPageWithFreeSpace(irel, itemsz);
  }
  // Loop until we find a page with sufficient free space.  By the time we
  // return to caller out of this loop, both buffers are valid and locked;
  // if we have to restart here, neither page is locked and newblk isn't
  // pinned (if it's even valid).
  for (;;) {
    let buf: Buffer = 0;
    let extensionLockHeld: boolean = false;
    CHECK_FOR_INTERRUPTS();
    extended[0] = false;
    if (newblk === InvalidBlockNumber) {
      // There's not enough free space in any existing index page,
      // according to the FSM: extend the relation to obtain a shiny new
      // page.
      //
      // XXX: It's likely possible to use RBM_ZERO_AND_LOCK here,
      // which'd avoid the need to hold the extension lock during buffer
      // reclaim.
      if (!(irel.rd_islocaltemp || irel.rd_createSubid !== 0)) {
        LockRelationForExtension(irel, ExclusiveLock);
        extensionLockHeld = true;
      }
      buf = ReadBuffer(irel, P_NEW);
      newblk = BufferGetBlockNumber(buf);
      extended[0] = true;
    } else if (newblk === oldblk) {
      // There's an odd corner-case here where the FSM is out-of-date,
      // and gave us the old page.
      buf = oldbuf;
    } else {
      buf = ReadBuffer(irel, newblk);
    }
    // We lock the old buffer first, if it's earlier than the new one; but
    // then we need to check that it hasn't been turned into a revmap page
    // concurrently.  If we detect that that happened, give up and tell
    // caller to start over.
    if (BufferIsValid(oldbuf) && oldblk < newblk) {
      LockBuffer(oldbuf, BUFFER_LOCK_EXCLUSIVE);
      if (!(BrinSpecialSpace.of((PageValidateSpecialPointer(BufferGetPage(oldbuf)), BufferGetPage(oldbuf).$add(PageHeaderData.of(BufferGetPage(oldbuf)).pd_special))).vector$at(3) === 0xf093)) {
        LockBuffer(oldbuf, BUFFER_LOCK_UNLOCK);
        // It is possible that the new page was obtained from
        // extending the relation.  In that case, we must be sure to
        // record it in the FSM before leaving, because otherwise the
        // space would be lost forever.  However, we cannot let an
        // uninitialized page get in the FSM, so we need to initialize
        // it first.
        if (extended[0]) {
          brin_initialize_empty_new_buffer(irel, buf);
        }
        if (extensionLockHeld) {
          UnlockRelationForExtension(irel, ExclusiveLock);
        }
        ReleaseBuffer(buf);
        if (extended[0]) {
          FreeSpaceMapVacuumRange(irel, newblk, (newblk + 1) >>> 0);
          // shouldn't matter, but don't confuse caller
          extended[0] = false;
        }
        return InvalidBuffer;
      }
    }
    LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
    if (extensionLockHeld) {
      UnlockRelationForExtension(irel, ExclusiveLock);
    }
    page = BufferGetPage(buf);
    // We have a new buffer to insert into.  Check that the new page has
    // enough free space, and return it if it does; otherwise start over.
    // (br_page_get_freespace also checks that the FSM didn't hand us a
    // page that has since been repurposed for the revmap.)
    freespace = extended[0] ? BrinMaxItemSize : br_page_get_freespace(page);
    if (freespace >= itemsz) {
      RelationGetSmgr(irel).smgr_targblock = newblk;
      // Lock the old buffer if not locked already.  Note that in this
      // case we know for sure it's a regular page: it's later than the
      // new page we just got, which is not a revmap page, and revmap
      // pages are always consecutive.
      if (BufferIsValid(oldbuf) && oldblk > newblk) {
        LockBuffer(oldbuf, BUFFER_LOCK_EXCLUSIVE);
      }
      return buf;
    }
    // This page is no good.
    // If an entirely new page does not contain enough free space for the
    // new item, then surely that item is oversized.  Complain loudly; but
    // first make sure we initialize the page and record it as free, for
    // next time.
    if (extended[0]) {
      brin_initialize_empty_new_buffer(irel, buf);
      // since this should not happen, skip FreeSpaceMapVacuum
      throw ereport(21, $c, 847, 'brin_getinsertbuffer')(errcode(261), errmsg("index row size %zu exceeds maximum %zu for index \"%s\"", itemsz, freespace, irel.rd_rel.relname.data));
      return InvalidBuffer; // keep compiler quiet
    }
    if (newblk !== oldblk) {
      UnlockReleaseBuffer(buf);
    }
    if (BufferIsValid(oldbuf) && oldblk <= newblk) {
      LockBuffer(oldbuf, BUFFER_LOCK_UNLOCK);
    }
    // Update the FSM with the new, presumably smaller, freespace value
    // for this page, then search for a new target page.
    newblk = RecordAndGetPageWithFreeSpace(irel, newblk, freespace, itemsz);
  }
}

/**
 * Initialize a page as an empty regular BRIN page, WAL-log this, and record
 * the page in FSM.
 *
 * There are several corner situations in which we extend the relation to
 * obtain a new page and later find that we cannot use it immediately.  When
 * that happens, we don't want to leave the page go unrecorded in FSM, because
 * there is no mechanism to get the space back and the index would bloat.
 * Also, because we would not WAL-log the action that would initialize the
 * page, the page would go uninitialized in a standby (or after recovery).
 *
 * While we record the page in FSM here, caller is responsible for doing FSM
 * upper-page update if that seems appropriate.
 */
export function brin_initialize_empty_new_buffer(idxrel: RelationData, buffer: Buffer): void {
  let page: Ptr = null;
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  page = BufferGetPage(buffer);
  brin_page_init(page, BRIN_PAGETYPE_REGULAR);
  MarkBufferDirty(buffer);
  // XLOG stuff
  if (idxrel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || idxrel.rd_createSubid === 0 && idxrel.rd_firstRelfilelocatorSubid === 0)) {
    log_newpage_buffer(buffer, true);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // We update the FSM for this page, but this is not WAL-logged.  This is
  // acceptable because VACUUM will scan the index and update the FSM with
  // pages whose FSM records were forgotten in a crash.
  RecordPageWithFreeSpace(idxrel, BufferGetBlockNumber(buffer), br_page_get_freespace(page));
}

/**
 * Return the amount of free space on a regular BRIN index page.
 *
 * If the page is not a regular page, or has been marked with the
 * BRIN_EVACUATE_PAGE flag, returns 0.
 */
export function br_page_get_freespace(page: Ptr): number {
  if (!(BrinSpecialSpace.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).vector$at(3) === 0xf093) || (BrinSpecialSpace.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).vector$at(2) & BRIN_EVACUATE_PAGE) !== 0) {
    return 0;
  } else {
    return PageGetFreeSpace(page);
  }
}

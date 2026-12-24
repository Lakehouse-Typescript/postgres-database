// brin_revmap.c
//   Range map for BRIN indexes
//
// The range map (revmap) is a translation structure for BRIN indexes: for each
// page range there is one summary tuple, and its location is tracked by the
// revmap.  Whenever a new tuple is inserted into a table that violates the
// previously recorded summary values, a new tuple is inserted into the index
// and the revmap is updated to point to it.
//
// The revmap is stored in the first pages of the index, immediately following
// the metapage.  When the revmap needs to be expanded, all tuples on the
// regular BRIN page at that block (if any) are moved out of the way.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/brin/brin_revmap.c
import { brin_evacuate_page, brin_page_init, brin_start_evacuating_page } from './brin_pageops.ts';
import { wal_level } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterBuffer, XLogRegisterData } from '../transam/xloginsert.ts';
import { BufferGetBlockNumber, ExtendBufferedRel, MarkBufferDirty, ReadBuffer, RelationGetNumberOfBlocksInFork, ReleaseBuffer, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { PageIndexTupleDeleteNoCompact } from '../../storage/page/bufpage.ts';
import { ItemPointerEquals } from '../../storage/page/itemptr.ts';
import { errcode, errmsg, errmsg_internal } from '../../utils/error/elog.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { BRIN_METAPAGE_BLKNO, BRIN_PAGETYPE_REVMAP, BrinMetaPageData, BrinSpecialSpace, RevmapContents } from '../../../include/access/brin_page.ts';
import { BrinTuple } from '../../../include/access/brin_tuple.ts';
import { SizeOfBrinDesummarize, SizeOfBrinRevmapExtend, XLOG_BRIN_DESUMMARIZE, XLOG_BRIN_REVMAP_EXTEND, xl_brin_desummarize, xl_brin_revmap_extend } from '../../../include/access/brin_xlog.ts';
import { RM_BRIN_ID } from '../../../include/access/rmgr.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { REGBUF_STANDARD, REGBUF_WILL_INIT } from '../../../include/access/xloginsert.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BlockNumberIsValid } from '../../../include/storage/block.inline.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BUFFER_LOCK_EXCLUSIVE, BUFFER_LOCK_SHARE, BUFFER_LOCK_UNLOCK, BufferManagerRelation, EB_LOCK_FIRST } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetContents, PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageIsNew, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber, ItemPointerIsValid, ItemPointerSet, ItemPointerSetInvalid } from '../../../include/storage/itemptr.inline.ts';
import { InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { Arr, Layout, Ptr, Struct, elemAt, setPlain, sizeof, struct } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { ItemIdData } from '../../../include/storage/itemid.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export class BrinRevmap extends Struct {
  rm_irel: RelationData = null;
  rm_pagesPerRange: BlockNumber = 0;
  /** cached from the metapage */
  rm_lastRevmapPage: BlockNumber = 0;
  rm_metaBuf: Buffer = 0;
  rm_currBuf: Buffer = 0;
  $copy(s: any): void { this.rm_irel = s.rm_irel; this.rm_pagesPerRange = s.rm_pagesPerRange; this.rm_lastRevmapPage = s.rm_lastRevmapPage; this.rm_metaBuf = s.rm_metaBuf; this.rm_currBuf = s.rm_currBuf; }
  $clear(): void { this.rm_irel = null; this.rm_pagesPerRange = 0; this.rm_lastRevmapPage = 0; this.rm_metaBuf = 0; this.rm_currBuf = 0; }
  static at(p: BrinRevmap, i: number): BrinRevmap { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["rm_irel", 0, "ptr", 0], ["rm_pagesPerRange", 8, "u32", 0], ["rm_lastRevmapPage", 12, "u32", 0], ["rm_metaBuf", 16, "i32", 0], ["rm_currBuf", 20, "i32", 0]];
}

/** For error reports. */
const $c = 'brin_revmap.c';

// In revmap pages, each item stores an ItemPointerData.  These defines let one
// find the logical revmap page number and index number of the revmap item for
// the given heap block number.

// cached from the metapage

// typedef appears in brin_revmap.h

/**
 * Initialize an access object for a range map.  This must be freed by
 * brinRevmapTerminate when caller is done with it.
 */
export function brinRevmapInitialize(idxrel: RelationData, pagesPerRange: Arr<BlockNumber>): BrinRevmap {
  let revmap: BrinRevmap = null;
  let meta: Buffer = 0;
  let metadata: BrinMetaPageData = null;
  let page: Ptr = null;
  meta = ReadBuffer(idxrel, BRIN_METAPAGE_BLKNO);
  LockBuffer(meta, BUFFER_LOCK_SHARE);
  page = BufferGetPage(meta);
  metadata = BrinMetaPageData.of(PageGetContents(page));
  revmap = new BrinRevmap();
  revmap.rm_irel = idxrel;
  revmap.rm_pagesPerRange = metadata.pagesPerRange;
  revmap.rm_lastRevmapPage = metadata.lastRevmapPage;
  revmap.rm_metaBuf = meta;
  revmap.rm_currBuf = InvalidBuffer;
  pagesPerRange[0] = metadata.pagesPerRange;
  LockBuffer(meta, BUFFER_LOCK_UNLOCK);
  return revmap;
}

/** Release resources associated with a revmap access object. */
export function brinRevmapTerminate(revmap: BrinRevmap): void {
  ReleaseBuffer(revmap.rm_metaBuf);
  if (revmap.rm_currBuf !== InvalidBuffer) {
    ReleaseBuffer(revmap.rm_currBuf);
  }
  pfree(revmap);
}

/** Extend the revmap to cover the given heap block number. */
export function brinRevmapExtend(revmap: BrinRevmap, heapBlk: BlockNumber): void {
  let mapBlk: BlockNumber = 0;
  mapBlk = revmap_extend_and_get_blkno(revmap, heapBlk);
  // Ensure the buffer we got is in the expected range
}

/**
 * Prepare to insert an entry into the revmap; the revmap buffer in which the
 * entry is to reside is locked and returned.  Most callers should call
 * brinRevmapExtend beforehand, as this routine does not extend the revmap if
 * it's not long enough.
 *
 * The returned buffer is also recorded in the revmap struct; finishing that
 * releases the buffer, therefore the caller needn't do it explicitly.
 */
export function brinLockRevmapPageForUpdate(revmap: BrinRevmap, heapBlk: BlockNumber): Buffer {
  let rmBuf: Buffer = 0;
  rmBuf = revmap_get_buffer(revmap, heapBlk);
  LockBuffer(rmBuf, BUFFER_LOCK_EXCLUSIVE);
  return rmBuf;
}

/**
 * In the given revmap buffer (locked appropriately by caller), which is used
 * in a BRIN index of pagesPerRange pages per range, set the element
 * corresponding to heap block number heapBlk to the given TID.
 *
 * Once the operation is complete, the caller must update the LSN on the
 * returned buffer.
 *
 * This is used both in regular operation and during WAL replay.
 */
export function brinSetHeapBlockItemptr(buf: Buffer, pagesPerRange: BlockNumber, heapBlk: BlockNumber, tid: ItemPointerData): void {
  let contents: RevmapContents = null;
  let iptr: ItemPointerData = null;
  let page: Ptr = null;
  // The correct page should already be pinned and locked
  page = BufferGetPage(buf);
  contents = RevmapContents.of(PageGetContents(page));
  iptr = contents.rm_tids;
  iptr = ItemPointerData.at(iptr, ((heapBlk / pagesPerRange) >>> 0) % 1360);
  if (ItemPointerIsValid(tid)) {
    ItemPointerSet(iptr, ItemPointerGetBlockNumber(tid), ItemPointerGetOffsetNumber(tid));
  } else {
    ItemPointerSetInvalid(iptr);
  }
}

/**
 * Fetch the BrinTuple for a given heap block.
 *
 * The buffer containing the tuple is locked, and returned in *buf.  The
 * returned tuple points to the shared buffer and must not be freed; if caller
 * wants to use it after releasing the buffer lock, it must create its own
 * palloc'ed copy.  As an optimization, the caller can pass a pinned buffer
 * *buf on entry, which will avoid a pin-unpin cycle when the next tuple is on
 * the same page as a previous one.
 *
 * If no tuple is found for the given heap range, returns NULL. In that case,
 * *buf might still be updated (and pin must be released by caller), but it's
 * not locked.
 *
 * The output tuple offset within the buffer is returned in *off, and its size
 * is returned in *size.
 */
export function brinGetTupleForHeapBlock(revmap: BrinRevmap, heapBlk: BlockNumber, buf: Arr<Buffer>, off: Arr<OffsetNumber>, size: Arr<number>, mode: number): BrinTuple {
  const idxRel: RelationData = revmap.rm_irel;
  let mapBlk: BlockNumber = 0;
  let contents: RevmapContents = null;
  let iptr: ItemPointerData = null;
  let blk: BlockNumber = 0;
  let page: Ptr = null;
  let lp: ItemIdData = null;
  let tup: BrinTuple = null;
  // normalize the heap block number to be the first page in the range
  heapBlk = Math.imul((heapBlk / revmap.rm_pagesPerRange) >>> 0, revmap.rm_pagesPerRange) >>> 0;
  // Compute the revmap page number we need.  If Invalid is returned (i.e.,
  // the revmap page hasn't been created yet), the requested page range is
  // not summarized.
  mapBlk = revmap_get_blkno(revmap, heapBlk);
  if (mapBlk === InvalidBlockNumber) {
    off[0] = InvalidOffsetNumber;
    return null;
  }
  let previptr = ItemPointerData.alloc();
  ItemPointerSetInvalid(previptr);
  for (;;) {
    CHECK_FOR_INTERRUPTS();
    if (revmap.rm_currBuf === InvalidBuffer || BufferGetBlockNumber(revmap.rm_currBuf) !== mapBlk) {
      if (revmap.rm_currBuf !== InvalidBuffer) {
        ReleaseBuffer(revmap.rm_currBuf);
      }
      revmap.rm_currBuf = ReadBuffer(revmap.rm_irel, mapBlk);
    }
    LockBuffer(revmap.rm_currBuf, BUFFER_LOCK_SHARE);
    contents = RevmapContents.of(PageGetContents(BufferGetPage(revmap.rm_currBuf)));
    iptr = contents.rm_tids;
    iptr = ItemPointerData.at(iptr, ((heapBlk / revmap.rm_pagesPerRange) >>> 0) % 1360);
    if (!ItemPointerIsValid(iptr)) {
      LockBuffer(revmap.rm_currBuf, BUFFER_LOCK_UNLOCK);
      return null;
    }
    // Check the TID we got in a previous iteration, if any, and save the
    // current TID we got from the revmap; if we loop, we can sanity-check
    // that the next one we get is different.  Otherwise we might be stuck
    // looping forever if the revmap is somehow badly broken.
    if (ItemPointerIsValid(previptr) && ItemPointerEquals(previptr, iptr)) {
      throw ereport(21, $c, 257, 'brinGetTupleForHeapBlock')(errcode(33557032), errmsg_internal("corrupted BRIN index: inconsistent range map"));
    }
    setPlain(previptr, iptr, 6);
    blk = ItemPointerGetBlockNumber(iptr);
    off[0] = ItemPointerGetOffsetNumber(iptr);
    LockBuffer(revmap.rm_currBuf, BUFFER_LOCK_UNLOCK);
    // Ok, got a pointer to where the BrinTuple should be. Fetch it.
    if (!BufferIsValid(buf[0]) || BufferGetBlockNumber(buf[0]) !== blk) {
      if (BufferIsValid(buf[0])) {
        ReleaseBuffer(buf[0]);
      }
      buf[0] = ReadBuffer(idxRel, blk);
    }
    LockBuffer(buf[0], mode >>> 0);
    page = BufferGetPage(buf[0]);
    // If we land on a revmap page, start over
    if (BrinSpecialSpace.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).vector$at(3) === 0xf093) {
      // If the offset number is greater than what's in the page, it's
      // possible that the range was desummarized concurrently. Just
      // return NULL to handle that case.
      if (off[0] > PageGetMaxOffsetNumber(page)) {
        LockBuffer(buf[0], BUFFER_LOCK_UNLOCK);
        return null;
      }
      lp = PageGetItemId(page, off[0]);
      if ((lp.lp_flags | 0) !== 0) {
        tup = BrinTuple.of(PageGetItem(page, lp));
        if (tup.bt_blkno === heapBlk) {
          if (size) {
            size[0] = lp.lp_len;
          }
          // found it!
          return tup;
        }
      }
    }
    // No luck. Assume that the revmap was updated concurrently.
    LockBuffer(buf[0], BUFFER_LOCK_UNLOCK);
  }
  // not reached, but keep compiler quiet
  return null;
}

/**
 * Delete an index tuple, marking a page range as unsummarized.
 *
 * Index must be locked in ShareUpdateExclusiveLock mode.
 *
 * Return false if caller should retry.
 */
export function brinRevmapDesummarizeRange(idxrel: RelationData, heapBlk: BlockNumber): boolean {
  let revmap: BrinRevmap = null;
  const pagesPerRange = [0];
  let contents: RevmapContents = null;
  let iptr: ItemPointerData = null;
  let revmapBlk: BlockNumber = 0;
  let revmapBuf: Buffer = 0;
  let regBuf: Buffer = 0;
  let revmapPg: Ptr = null;
  let regPg: Ptr = null;
  let revmapOffset: OffsetNumber = 0;
  let regOffset: OffsetNumber = 0;
  let lp: ItemIdData = null;
  revmap = brinRevmapInitialize(idxrel, pagesPerRange);
  revmapBlk = revmap_get_blkno(revmap, heapBlk);
  if (!BlockNumberIsValid(revmapBlk)) {
    // revmap page doesn't exist: range not summarized, we're done
    brinRevmapTerminate(revmap);
    return true;
  }
  // Lock the revmap page, obtain the index tuple pointer from it
  revmapBuf = brinLockRevmapPageForUpdate(revmap, heapBlk);
  revmapPg = BufferGetPage(revmapBuf);
  revmapOffset = ((heapBlk / revmap.rm_pagesPerRange) >>> 0) % 1360 & 0xffff;
  contents = RevmapContents.of(PageGetContents(revmapPg));
  iptr = contents.rm_tids;
  iptr = ItemPointerData.at(iptr, revmapOffset);
  if (!ItemPointerIsValid(iptr)) {
    // no index tuple: range not summarized, we're done
    LockBuffer(revmapBuf, BUFFER_LOCK_UNLOCK);
    brinRevmapTerminate(revmap);
    return true;
  }
  regBuf = ReadBuffer(idxrel, ItemPointerGetBlockNumber(iptr));
  LockBuffer(regBuf, BUFFER_LOCK_EXCLUSIVE);
  regPg = BufferGetPage(regBuf);
  // if this is no longer a regular page, tell caller to start over
  if (!(BrinSpecialSpace.of((PageValidateSpecialPointer(regPg), regPg.$add(PageHeaderData.of(regPg).pd_special))).vector$at(3) === 0xf093)) {
    LockBuffer(revmapBuf, BUFFER_LOCK_UNLOCK);
    LockBuffer(regBuf, BUFFER_LOCK_UNLOCK);
    brinRevmapTerminate(revmap);
    return false;
  }
  regOffset = ItemPointerGetOffsetNumber(iptr);
  if (regOffset > PageGetMaxOffsetNumber(regPg)) {
    throw ereport(21, $c, 381, 'brinRevmapDesummarizeRange')(errcode(33557032), errmsg("corrupted BRIN index: inconsistent range map"));
  }
  lp = PageGetItemId(regPg, regOffset);
  if (!((lp.lp_flags | 0) !== 0)) {
    throw ereport(21, $c, 387, 'brinRevmapDesummarizeRange')(errcode(33557032), errmsg("corrupted BRIN index: inconsistent range map"));
  }
  // Placeholder tuples only appear during unfinished summarization, and we
  // hold ShareUpdateExclusiveLock, so this function cannot run concurrently
  // with that.  So any placeholder tuples that exist are leftovers from a
  // crashed or aborted summarization; remove them silently.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  const invalidIptr = ItemPointerData.alloc();
  ItemPointerSetInvalid(invalidIptr);
  brinSetHeapBlockItemptr(revmapBuf, revmap.rm_pagesPerRange, heapBlk, setPlain(ItemPointerData.alloc(), invalidIptr, 6));
  PageIndexTupleDeleteNoCompact(regPg, regOffset);
  // XXX record free space in FSM?
  MarkBufferDirty(regBuf);
  MarkBufferDirty(revmapBuf);
  if (idxrel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || idxrel.rd_createSubid === 0 && idxrel.rd_firstRelfilelocatorSubid === 0)) {
    let recptr: XLogRecPtr = 0;
    const xlrec = xl_brin_desummarize.alloc();
    xlrec.pagesPerRange = revmap.rm_pagesPerRange;
    xlrec.heapBlk = heapBlk;
    xlrec.regOffset = regOffset;
    XLogBeginInsert();
    XLogRegisterData(xlrec, SizeOfBrinDesummarize);
    XLogRegisterBuffer(0, revmapBuf, 0);
    XLogRegisterBuffer(1, regBuf, REGBUF_STANDARD);
    recptr = XLogInsert(RM_BRIN_ID, XLOG_BRIN_DESUMMARIZE);
    PageSetLSN(revmapPg, recptr);
    PageSetLSN(regPg, recptr);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  UnlockReleaseBuffer(regBuf);
  LockBuffer(revmapBuf, BUFFER_LOCK_UNLOCK);
  brinRevmapTerminate(revmap);
  return true;
}

/**
 * Given a heap block number, find the corresponding physical revmap block
 * number and return it.  If the revmap page hasn't been allocated yet, return
 * InvalidBlockNumber.
 */
export function revmap_get_blkno(revmap: BrinRevmap, heapBlk: BlockNumber): BlockNumber {
  let targetblk: BlockNumber = 0;
  // obtain revmap block number, skip 1 for metapage block
  targetblk = Math.trunc(((heapBlk / revmap.rm_pagesPerRange) >>> 0) / 1360) + 1 >>> 0;
  // Normal case: the revmap page is already allocated
  if (targetblk <= revmap.rm_lastRevmapPage) {
    return targetblk;
  }
  return InvalidBlockNumber;
}

/**
 * Obtain and return a buffer containing the revmap page for the given heap
 * page.  The revmap must have been previously extended to cover that page.
 * The returned buffer is also recorded in the revmap struct; finishing that
 * releases the buffer, therefore the caller needn't do it explicitly.
 */
export function revmap_get_buffer(revmap: BrinRevmap, heapBlk: BlockNumber): Buffer {
  let mapBlk: BlockNumber = 0;
  // Translate the heap block number to physical index location.
  mapBlk = revmap_get_blkno(revmap, heapBlk);
  if (mapBlk === InvalidBlockNumber) {
    throw elog(21, $c, 471, 'revmap_get_buffer')("revmap does not cover heap block %u", heapBlk);
  }
  // Ensure the buffer we got is in the expected range
  // Obtain the buffer from which we need to read.  If we already have the
  // correct buffer in our access struct, use that; otherwise, release that,
  // (if valid) and read the one we need.
  if (revmap.rm_currBuf === InvalidBuffer || mapBlk !== BufferGetBlockNumber(revmap.rm_currBuf)) {
    if (revmap.rm_currBuf !== InvalidBuffer) {
      ReleaseBuffer(revmap.rm_currBuf);
    }
    revmap.rm_currBuf = ReadBuffer(revmap.rm_irel, mapBlk);
  }
  return revmap.rm_currBuf;
}

/**
 * Given a heap block number, find the corresponding physical revmap block
 * number and return it. If the revmap page hasn't been allocated yet, extend
 * the revmap until it is.
 */
export function revmap_extend_and_get_blkno(revmap: BrinRevmap, heapBlk: BlockNumber): BlockNumber {
  let targetblk: BlockNumber = 0;
  // obtain revmap block number, skip 1 for metapage block
  targetblk = Math.trunc(((heapBlk / revmap.rm_pagesPerRange) >>> 0) / 1360) + 1 >>> 0;
  // Extend the revmap, if necessary
  while (targetblk > revmap.rm_lastRevmapPage) {
    CHECK_FOR_INTERRUPTS();
    revmap_physical_extend(revmap);
  }
  return targetblk;
}

/**
 * Try to extend the revmap by one page.  This might not happen for a number of
 * reasons; caller is expected to retry until the expected outcome is obtained.
 */
export function revmap_physical_extend(revmap: BrinRevmap): void {
  let buf: Buffer = 0;
  let page: Ptr = null;
  let metapage: Ptr = null;
  let metadata: BrinMetaPageData = null;
  let mapBlk: BlockNumber = 0;
  let nblocks: BlockNumber = 0;
  const irel: RelationData = revmap.rm_irel;
  // Lock the metapage. This locks out concurrent extensions of the revmap,
  // but note that we still need to grab the relation extension lock because
  // another backend can extend the index with regular BRIN pages.
  LockBuffer(revmap.rm_metaBuf, BUFFER_LOCK_EXCLUSIVE);
  metapage = BufferGetPage(revmap.rm_metaBuf);
  metadata = BrinMetaPageData.of(PageGetContents(metapage));
  // Check that our cached lastRevmapPage value was up-to-date; if it
  // wasn't, update the cached copy and have caller start over.
  if (metadata.lastRevmapPage !== revmap.rm_lastRevmapPage) {
    revmap.rm_lastRevmapPage = metadata.lastRevmapPage;
    LockBuffer(revmap.rm_metaBuf, BUFFER_LOCK_UNLOCK);
    return;
  }
  mapBlk = (metadata.lastRevmapPage + 1) >>> 0;
  nblocks = RelationGetNumberOfBlocksInFork(irel, MAIN_FORKNUM);
  if (mapBlk < nblocks) {
    buf = ReadBuffer(irel, mapBlk);
    LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
    page = BufferGetPage(buf);
  } else {
    buf = ExtendBufferedRel(struct(BufferManagerRelation, { rel: irel }), MAIN_FORKNUM, null, EB_LOCK_FIRST);
    if (BufferGetBlockNumber(buf) !== mapBlk) {
      // Very rare corner case: somebody extended the relation
      // concurrently after we read its length.  If this happens, give
      // up and have caller start over.  We will have to evacuate that
      // page from under whoever is using it.
      LockBuffer(revmap.rm_metaBuf, BUFFER_LOCK_UNLOCK);
      UnlockReleaseBuffer(buf);
      return;
    }
    page = BufferGetPage(buf);
  }
  // Check that it's a regular block (or an empty page)
  if (!PageIsNew(page) && !(BrinSpecialSpace.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).vector$at(3) === 0xf093)) {
    throw ereport(21, $c, 581, 'revmap_physical_extend')(errcode(33557032), errmsg("unexpected page type 0x%04X in BRIN index \"%s\" block %u", BrinSpecialSpace.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).vector$at(3), irel.rd_rel.relname.data, BufferGetBlockNumber(buf)));
  }
  // If the page is in use, evacuate it and restart
  if (brin_start_evacuating_page(irel, buf)) {
    LockBuffer(revmap.rm_metaBuf, BUFFER_LOCK_UNLOCK);
    brin_evacuate_page(irel, revmap.rm_pagesPerRange, revmap, buf);
    // have caller start over
    return;
  }
  // Ok, we have now locked the metapage and the target block. Re-initialize
  // the target block as a revmap page, and update the metapage.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // the rm_tids array is initialized to all invalid by PageInit
  brin_page_init(page, BRIN_PAGETYPE_REVMAP);
  MarkBufferDirty(buf);
  metadata.lastRevmapPage = mapBlk;
  // Set pd_lower just past the end of the metadata.  This is essential,
  // because without doing so, metadata will be lost if xlog.c compresses
  // the page.  (We must do this here because pre-v11 versions of PG did not
  // set the metapage's pd_lower correctly, so a pg_upgraded index might
  // contain the wrong value.)
  PageHeaderData.of(metapage).pd_lower = metadata.$add(BrinMetaPageData.$size).$o - metapage.$o & 0xffff;
  MarkBufferDirty(revmap.rm_metaBuf);
  if (revmap.rm_irel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || revmap.rm_irel.rd_createSubid === 0 && revmap.rm_irel.rd_firstRelfilelocatorSubid === 0)) {
    let recptr: XLogRecPtr = 0;
    const xlrec = xl_brin_revmap_extend.alloc();
    xlrec.targetBlk = mapBlk;
    XLogBeginInsert();
    XLogRegisterData(xlrec, SizeOfBrinRevmapExtend);
    XLogRegisterBuffer(0, revmap.rm_metaBuf, REGBUF_STANDARD);
    XLogRegisterBuffer(1, buf, REGBUF_WILL_INIT);
    recptr = XLogInsert(RM_BRIN_ID, XLOG_BRIN_REVMAP_EXTEND);
    PageSetLSN(metapage, recptr);
    PageSetLSN(page, recptr);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  LockBuffer(revmap.rm_metaBuf, BUFFER_LOCK_UNLOCK);
  UnlockReleaseBuffer(buf);
}

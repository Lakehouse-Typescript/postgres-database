// gistxlog.c
//   WAL replay logic for GiST.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//      src/backend/access/gist/gistxlog.c
import { mask_lp_flags, mask_page_hint_bits, mask_page_lsn_and_checksum, mask_unused_space } from '../common/bufmask.ts';
import { createTempGistContext } from './gist.ts';
import { GISTInitBuffer, gistfillbuffer } from './gistutil.ts';
import { wal_level } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterBufData, XLogRegisterBuffer, XLogRegisterData } from '../transam/xloginsert.ts';
import { XLogRecGetBlockData, XLogRecGetBlockTag } from '../transam/xlogreader.ts';
import { XLogInitBufferForRedo, XLogReadBufferForRedo, standbyState } from '../transam/xlogutils.ts';
import { IsCatalogRelation } from '../../catalog/catalog.ts';
import { XLogLogicalInfo } from '../../replication/logical/logicalctl.ts';
import { MarkBufferDirty, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { ResolveRecoveryConflictWithSnapshot, ResolveRecoveryConflictWithSnapshotFullXid } from '../../storage/ipc/standby.ts';
import { PageAddItemExtended, PageIndexMultiDelete, PageIndexTupleDelete, PageIndexTupleOverwrite } from '../../storage/page/bufpage.ts';
import { MemoryContextDelete, MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { F_LEAF, GISTPageOpaqueData } from '../../../include/access/gist.ts';
import { GistPageSetDeleted } from '../../../include/access/gist.inline.ts';
import { GIST_ROOT_BLKNO } from '../../../include/access/gist_private.ts';
import { SizeOfGistxlogDelete, SizeOfGistxlogPageDelete, SizeOfGistxlogPageReuse, XLOG_GIST_DELETE, XLOG_GIST_PAGE_DELETE, XLOG_GIST_PAGE_REUSE, XLOG_GIST_PAGE_SPLIT, XLOG_GIST_PAGE_UPDATE, gistxlogDelete, gistxlogPageDelete, gistxlogPageReuse, gistxlogPageSplit, gistxlogPageUpdate } from '../../../include/access/gistxlog.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { RM_GIST_ID } from '../../../include/access/rmgr.ts';
import { FullTransactionId } from '../../../include/access/transam.ts';
import { WAL_LEVEL_LOGICAL, WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { REGBUF_STANDARD, REGBUF_WILL_INIT } from '../../../include/access/xloginsert.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { BLK_NEEDS_REDO, BLK_RESTORED, STANDBY_SNAPSHOT_PENDING } from '../../../include/access/xlogutils.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BufferGetPage, BufferIsValid } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetMaxOffsetNumber, PageIsEmpty, PageSetLSN, PageValidateSpecialPointer, PageXLogRecPtrSet } from '../../../include/storage/bufpage.inline.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { StdRdOptions } from '../../../include/utils/rel.ts';
import { Arr, Mem, Ptr, arrAt, copyAs, memOf, newArray, offOf, ptrTo, readU16, refAt, setPlain, typed } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import type { GistNSN } from '../../../include/access/gist.ts';
import type { SplitPageLayout } from '../../../include/access/gist_private.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { XLogRedoAction } from '../../../include/access/xlogutils.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'gistxlog.c';

export let opCtx: MemoryContextData = null; // working memory for operations
export function set_opCtx(v: MemoryContextData): MemoryContextData { return (opCtx = v); }

/**
 * Replay the clearing of F_FOLLOW_RIGHT flag on a child page.
 *
 * Even if the WAL record includes a full-page image, we have to update the
 * follow-right flag, because that change is not included in the full-page
 * image.  To be sure that the intermediate state with the wrong flag value is
 * not visible to concurrent Hot Standby queries, this function handles
 * restoring the full-page image as well as updating the flag.  (Note that
 * we never need to do anything else to the child page in the current WAL
 * action.)
 */
export function gistRedoClearFollowRight(record: XLogReaderState, block_id: number): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const buffer = [0];
  let page: Ptr = null;
  let action: XLogRedoAction = 0;
  // Note that we still update the page even if it was restored from a full
  // page image, because the updated NSN is not included in the image.
  action = XLogReadBufferForRedo(record, block_id, buffer);
  if (action === BLK_NEEDS_REDO || action === BLK_RESTORED) {
    page = BufferGetPage(buffer[0]);
    PageXLogRecPtrSet(GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))), lsn);
    GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags &= -9;
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

/** redo any page update (except page split) */
export function gistRedoPageUpdateRecord(record: XLogReaderState): void {
  let $tmp: Ptr;
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xldata: gistxlogPageUpdate = gistxlogPageUpdate.of(record.record.main_data);
  const buffer = [0];
  let page: Ptr = null;
  if (XLogReadBufferForRedo(record, 0, buffer) === BLK_NEEDS_REDO) {
    let begin: Ptr = null;
    let data$: Mem = null, data = 0;
    const datalen = [0];
    let ninserted: number = 0;
    data$ = memOf($tmp = begin = XLogRecGetBlockData(record, 0, datalen)), data = offOf($tmp);
    page = BufferGetPage(buffer[0]);
    if (xldata.ntodelete === 1 && xldata.ntoinsert === 1) {
      // When replacing one tuple with one other tuple, we must use
      // PageIndexTupleOverwrite for consistency with gistplacetopage.
      const offnum: OffsetNumber = readU16(ptrTo(data$, data));
      let itup: IndexTupleData = null;
      let itupsize: number = 0;
      data += 2;
      itup = IndexTupleData.of(ptrTo(data$, data));
      itupsize = IndexTupleSize(itup);
      if (!PageIndexTupleOverwrite(page, offnum, itup, itupsize)) {
        throw elog(21, $c, 102, 'gistRedoPageUpdateRecord')("failed to add item to GiST index page, size %zu bytes", itupsize);
      }
      data += itupsize;
      // should be nothing left after consuming 1 tuple
      // update insertion count for assert check below
      ninserted++;
    } else if (xldata.ntodelete > 0) {
      // Otherwise, delete old tuples if any
      const todelete: Arr<OffsetNumber> = arrAt(ptrTo(data$, data), "u16");
      data += 2 * xldata.ntodelete;
      PageIndexMultiDelete(page, todelete, xldata.ntodelete);
    }
    // Add new tuples if any
    if (data - begin.$o < datalen[0]) {
      let off: OffsetNumber = (PageIsEmpty(page) ? FirstOffsetNumber : 1 + PageGetMaxOffsetNumber(page) & 0xffff) & 0xffff;
      while (data - begin.$o < datalen[0]) {
        const itup: IndexTupleData = IndexTupleData.of(ptrTo(data$, data));
        const sz: number = IndexTupleSize(itup);
        let l: OffsetNumber = 0;
        data += sz;
        l = PageAddItemExtended(page, itup, sz, off, 0);
        if (l === InvalidOffsetNumber) {
          throw elog(21, $c, 135, 'gistRedoPageUpdateRecord')("failed to add item to GiST index page, size %zu bytes", sz);
        }
        off++;
        ninserted++;
      }
    }
    // Check that XLOG record contained expected number of tuples
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  // Fix follow-right data on left child page
  //
  // This must be done while still holding the lock on the target page. Note
  // that even if the target page no longer exists, we still attempt to
  // replay the change on the child page.
  if (record.record.max_block_id >= 1 && record.record.blocks[1].in_use) {
    gistRedoClearFollowRight(record, 1);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

/**
 * redo delete on gist index page to remove tuples marked as DEAD during index
 * tuple insertion
 */
export function gistRedoDeleteRecord(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xldata: gistxlogDelete = gistxlogDelete.of(record.record.main_data);
  const buffer = [0];
  let page: Ptr = null;
  const toDelete: Arr<OffsetNumber> = xldata.offsets;
  // If we have any conflict processing to do, it must happen before we
  // update the page.
  //
  // GiST delete records can conflict with standby queries.  You might think
  // that vacuum records would conflict as well, but we've handled that
  // already.  XLOG_HEAP2_PRUNE_VACUUM_SCAN records provide the highest xid
  // cleaned by the vacuum of the heap and so we can resolve any conflicts
  // just once when that arrives.  After that we know that no conflicts
  // exist from individual gist vacuum records on that index.
  if (standbyState >= STANDBY_SNAPSHOT_PENDING) {
    const rlocator = RelFileLocator.alloc();
    XLogRecGetBlockTag(record, 0, rlocator, null, null);
    ResolveRecoveryConflictWithSnapshot(xldata.snapshotConflictHorizon, xldata.isCatalogRel, setPlain(RelFileLocator.alloc(), rlocator, 12));
  }
  if (XLogReadBufferForRedo(record, 0, buffer) === BLK_NEEDS_REDO) {
    page = BufferGetPage(buffer[0]);
    PageIndexMultiDelete(page, toDelete, xldata.ntodelete);
    GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags &= -17;
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

/** Returns an array of index pointers. */
export function decodePageSplitRecord(begin: Ptr, len: number, n: Arr<number>): Arr<IndexTupleData> {
  let $tmp: Ptr;
  let ptr$: Mem = null, ptr = 0;
  let i: number = 0;
  let tuples: Arr<IndexTupleData> = null;
  // extract the number of tuples
  copyAs(n, "i32", begin, "mem", 4);
  ptr$ = memOf($tmp = begin.$add(4)), ptr = offOf($tmp);
  tuples = newArray(n[0], null);
  for (i = 0; i < n[0]; i++) {
    tuples[i] = IndexTupleData.of(ptrTo(ptr$, ptr));
    ptr += IndexTupleSize(IndexTupleData.of(ptrTo(ptr$, ptr)));
  }
  return tuples;
}

export function gistRedoPageSplitRecord(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xldata: gistxlogPageSplit = gistxlogPageSplit.of(record.record.main_data);
  let firstbuffer: Buffer = InvalidBuffer;
  let buffer: Buffer = 0;
  let page: Ptr = null;
  let i: number = 0;
  let isrootsplit: boolean = false;
  // We must hold lock on the first-listed page throughout the action,
  // including while updating the left child page (if any).  We can unlock
  // remaining pages in the list as soon as they've been written, because
  // there is no path for concurrent queries to reach those pages without
  // first visiting the first-listed page.
  // loop around all pages
  for (i = 0; i < xldata.npage; i++) {
    let flags: number = 0;
    let data: Ptr = null;
    const datalen = [0];
    const num = [0];
    const blkno = [0];
    let tuples: Arr<IndexTupleData> = null;
    XLogRecGetBlockTag(record, i + 1 & 0xff, null, null, blkno);
    if (blkno[0] === GIST_ROOT_BLKNO) {
      isrootsplit = true;
    }
    buffer = XLogInitBufferForRedo(record, i + 1 & 0xff);
    page = BufferGetPage(buffer);
    data = XLogRecGetBlockData(record, i + 1 & 0xff, datalen);
    tuples = decodePageSplitRecord(data, datalen[0] | 0, num);
    // ok, clear buffer
    if (xldata.origleaf && blkno[0] !== GIST_ROOT_BLKNO) {
      flags = F_LEAF;
    } else {
      flags = 0;
    }
    GISTInitBuffer(buffer, flags >>> 0);
    // and fill it
    gistfillbuffer(page, tuples, num[0], FirstOffsetNumber);
    if (blkno[0] === GIST_ROOT_BLKNO) {
      GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink = InvalidBlockNumber;
      PageXLogRecPtrSet(GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))), xldata.orignsn);
      GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags &= -9;
    } else {
      if (i < xldata.npage - 1) {
        const nextblkno = [0];
        XLogRecGetBlockTag(record, i + 2 & 0xff, null, null, nextblkno);
        GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink = nextblkno[0];
      } else {
        GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink = xldata.origrlink;
      }
      PageXLogRecPtrSet(GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))), xldata.orignsn);
      if (i < xldata.npage - 1 && !isrootsplit && xldata.markfollowright) {
        GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags |= 8;
      } else {
        GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags &= -9;
      }
    }
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer);
    if (i === 0) {
      firstbuffer = buffer;
    } else {
      UnlockReleaseBuffer(buffer);
    }
  }
  // Fix follow-right data on left child page, if any
  if (record.record.max_block_id >= 0 && record.record.blocks[0].in_use) {
    gistRedoClearFollowRight(record, 0);
  }
  // Finally, release lock on the first page
  UnlockReleaseBuffer(firstbuffer);
}

/** redo page deletion */
export function gistRedoPageDelete(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xldata: gistxlogPageDelete = gistxlogPageDelete.of(record.record.main_data);
  const parentBuffer = [0];
  const leafBuffer = [0];
  if (XLogReadBufferForRedo(record, 0, leafBuffer) === BLK_NEEDS_REDO) {
    const page: Ptr = BufferGetPage(leafBuffer[0]);
    GistPageSetDeleted(page, setPlain(FullTransactionId.alloc(), xldata, 8));
    PageSetLSN(page, lsn);
    MarkBufferDirty(leafBuffer[0]);
  }
  if (XLogReadBufferForRedo(record, 1, parentBuffer) === BLK_NEEDS_REDO) {
    const page: Ptr = BufferGetPage(parentBuffer[0]);
    PageIndexTupleDelete(page, xldata.downlinkOffset);
    PageSetLSN(page, lsn);
    MarkBufferDirty(parentBuffer[0]);
  }
  if (BufferIsValid(parentBuffer[0])) {
    UnlockReleaseBuffer(parentBuffer[0]);
  }
  if (BufferIsValid(leafBuffer[0])) {
    UnlockReleaseBuffer(leafBuffer[0]);
  }
}

export function gistRedoPageReuse(record: XLogReaderState): void {
  const xlrec: gistxlogPageReuse = gistxlogPageReuse.of(record.record.main_data);
  // PAGE_REUSE records exist to provide a conflict point when we reuse
  // pages in the index via the FSM.  That's all they do though.
  //
  // snapshotConflictHorizon was the page's deleteXid.  The
  // GlobalVisCheckRemovableFullXid(deleteXid) test in gistPageRecyclable()
  // conceptually mirrors the PGPROC->xmin > limitXmin test in
  // GetConflictingVirtualXIDs().  Consequently, one XID value achieves the
  // same exclusion effect on primary and standby.
  if (standbyState >= STANDBY_SNAPSHOT_PENDING) {
    ResolveRecoveryConflictWithSnapshotFullXid(setPlain(FullTransactionId.alloc(), xlrec.snapshotConflictHorizon, 8), xlrec.isCatalogRel, setPlain(RelFileLocator.alloc(), xlrec, 12));
  }
}

export function gist_redo(record: XLogReaderState): void {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  let oldCxt: MemoryContextData = null;
  // GiST indexes do not require any conflict processing. NB: If we ever
  // implement a similar optimization we have in b-tree, and remove killed
  // tuples outside VACUUM, we'll need to handle that here.
  oldCxt = MemoryContextSwitchTo(opCtx);
  switch (info) {
    case XLOG_GIST_PAGE_UPDATE:
      gistRedoPageUpdateRecord(record);
      break;
    case XLOG_GIST_DELETE:
      gistRedoDeleteRecord(record);
      break;
    case XLOG_GIST_PAGE_REUSE:
      gistRedoPageReuse(record);
      break;
    case XLOG_GIST_PAGE_SPLIT:
      gistRedoPageSplitRecord(record);
      break;
    case XLOG_GIST_PAGE_DELETE:
      gistRedoPageDelete(record);
      break;
    default:
      throw elog(24, $c, 422, 'gist_redo')("gist_redo: unknown op code %u", info);
  }
  MemoryContextSwitchTo(oldCxt);
  MemoryContextReset(opCtx);
}

export function gist_xlog_startup(): void {
  opCtx = createTempGistContext();
}

export function gist_xlog_cleanup(): void {
  MemoryContextDelete(opCtx);
}

/** Mask a Gist page before running consistency checks on it. */
export function gist_mask(pagedata: Ptr, blkno: BlockNumber): void {
  const page: Ptr = pagedata;
  mask_page_lsn_and_checksum(page);
  mask_page_hint_bits(page);
  mask_unused_space(page);
  // NSN is nothing but a special purpose LSN. Hence, mask it for the same
  // reason as mask_page_lsn_and_checksum.
  PageXLogRecPtrSet(GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))), 0);
  // We update F_FOLLOW_RIGHT flag on the left child after writing WAL
  // record. Hence, mask this flag. See gistplacetopage() for details.
  GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags |= 8;
  if (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 1) {
    // In gist leaf pages, it is possible to modify the LP_FLAGS without
    // emitting any WAL record. Hence, mask the line pointer flags. See
    // gistkillitems() for details.
    mask_lp_flags(page);
  }
  // During gist redo, we never mark a page as garbage. Hence, mask it to
  // ignore any differences.
  GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags &= -17;
}

/** Write WAL record of a page split. */
export function gistXLogSplit(page_is_leaf: boolean, dist: SplitPageLayout, origrlink: BlockNumber, orignsn: GistNSN, leftchildbuf: Buffer, markfollowright: boolean): XLogRecPtr {
  let ptr: SplitPageLayout = null;
  let npage: number = 0;
  let recptr: XLogRecPtr = 0;
  let i: number = 0;
  for (ptr = dist; ptr; ptr = ptr.next) {
    npage++;
  }
  const xlrec = gistxlogPageSplit.alloc();
  xlrec.origrlink = origrlink;
  xlrec.orignsn = orignsn;
  xlrec.origleaf = page_is_leaf;
  xlrec.npage = npage & 0xffff;
  xlrec.markfollowright = markfollowright;
  XLogBeginInsert();
  // Include a full page image of the child buf. (only necessary if a
  // checkpoint happened since the child page was split)
  if (BufferIsValid(leftchildbuf)) {
    XLogRegisterBuffer(0, leftchildbuf, REGBUF_STANDARD);
  }
  // NOTE: We register a lot of data. The caller must've called
  // XLogEnsureRecordSpace() to prepare for that. We cannot do it here,
  // because we're already in a critical section. If you change the number
  // of buffer or data registrations here, make sure you modify the
  // XLogEnsureRecordSpace() calls accordingly!
  XLogRegisterData(xlrec, gistxlogPageSplit.$size);
  i = 1;
  for (ptr = dist; ptr; ptr = ptr.next) {
    XLogRegisterBuffer(i & 0xff, ptr.buffer, REGBUF_WILL_INIT);
    XLogRegisterBufData(i & 0xff, refAt(ptr.block, 4, "i32"), 4);
    XLogRegisterBufData(i & 0xff, ptr.list, ptr.lenlist >>> 0);
    i++;
  }
  recptr = XLogInsert(RM_GIST_ID, XLOG_GIST_PAGE_SPLIT);
  return recptr;
}

/**
 * Write XLOG record describing a page deletion. This also includes removal of
 * downlink from the parent page.
 */
export function gistXLogPageDelete(buffer: Buffer, xid: FullTransactionId, parentBuffer: Buffer, downlinkOffset: OffsetNumber): XLogRecPtr {
  let recptr: XLogRecPtr = 0;
  const xlrec = gistxlogPageDelete.alloc();
  setPlain(xlrec, xid, 8);
  xlrec.downlinkOffset = downlinkOffset;
  XLogBeginInsert();
  XLogRegisterData(xlrec, SizeOfGistxlogPageDelete);
  XLogRegisterBuffer(0, buffer, REGBUF_STANDARD);
  XLogRegisterBuffer(1, parentBuffer, REGBUF_STANDARD);
  recptr = XLogInsert(RM_GIST_ID, XLOG_GIST_PAGE_DELETE);
  return recptr;
}

/** Write XLOG record about reuse of a deleted page. */
export function gistXLogPageReuse(rel: RelationData, heaprel: RelationData, blkno: BlockNumber, deleteXid: FullTransactionId): void {
  const xlrec_reuse = gistxlogPageReuse.alloc();
  // Note that we don't register the buffer with the record, because this
  // operation doesn't modify the page. This record only exists to provide a
  // conflict point for Hot Standby.
  // XLOG stuff
  xlrec_reuse.isCatalogRel = (wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (heaprel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || heaprel.rd_createSubid === 0 && heaprel.rd_firstRelfilelocatorSubid === 0)) && (IsCatalogRelation(heaprel) || (heaprel.rd_options !== null && (heaprel.rd_rel.relkind === 114 /* 'r' */ || heaprel.rd_rel.relkind === 109 /* 'm' */) ? +StdRdOptions.of(heaprel.rd_options).user_catalog_table : 0) !== 0);
  setPlain(xlrec_reuse, rel.rd_locator, 12);
  xlrec_reuse.block = blkno;
  setPlain(xlrec_reuse.snapshotConflictHorizon, deleteXid, 8);
  XLogBeginInsert();
  XLogRegisterData(xlrec_reuse, SizeOfGistxlogPageReuse);
  XLogInsert(RM_GIST_ID, XLOG_GIST_PAGE_REUSE);
}

/**
 * Write XLOG record describing a page update. The update can include any
 * number of deletions and/or insertions of tuples on a single index page.
 *
 * If this update inserts a downlink for a split page, also record that
 * the F_FOLLOW_RIGHT flag on the child page is cleared and NSN set.
 *
 * Note that both the todelete array and the tuples are marked as belonging
 * to the target buffer; they need not be stored in XLOG if XLogInsert decides
 * to log the whole buffer contents instead.
 */
export function gistXLogUpdate(buffer: Buffer, todelete: Arr<OffsetNumber>, ntodelete: number, itup: Arr<IndexTupleData>, ituplen: number, leftchildbuf: Buffer): XLogRecPtr {
  let i: number = 0;
  let recptr: XLogRecPtr = 0;
  const xlrec = gistxlogPageUpdate.alloc();
  xlrec.ntodelete = ntodelete & 0xffff;
  xlrec.ntoinsert = ituplen & 0xffff;
  XLogBeginInsert();
  XLogRegisterData(xlrec, gistxlogPageUpdate.$size);
  XLogRegisterBuffer(0, buffer, REGBUF_STANDARD);
  XLogRegisterBufData(0, typed(todelete, "u16"), 2 * ntodelete >>> 0);
  // new tuples
  for (i = 0; i < ituplen; i++) {
    XLogRegisterBufData(0, itup[i], IndexTupleSize(itup[i]) >>> 0);
  }
  // Include a full page image of the child buf. (only necessary if a
  // checkpoint happened since the child page was split)
  if (BufferIsValid(leftchildbuf)) {
    XLogRegisterBuffer(1, leftchildbuf, REGBUF_STANDARD);
  }
  recptr = XLogInsert(RM_GIST_ID, XLOG_GIST_PAGE_UPDATE);
  return recptr;
}

/**
 * Write XLOG record describing a delete of leaf index tuples marked as DEAD
 * during new tuple insertion.  One may think that this case is already covered
 * by gistXLogUpdate().  But deletion of index tuples might conflict with
 * standby queries and needs special handling.
 */
export function gistXLogDelete(buffer: Buffer, todelete: Arr<OffsetNumber>, ntodelete: number, snapshotConflictHorizon: TransactionId, heaprel: RelationData): XLogRecPtr {
  let recptr: XLogRecPtr = 0;
  const xlrec = gistxlogDelete.alloc();
  xlrec.isCatalogRel = (wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (heaprel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || heaprel.rd_createSubid === 0 && heaprel.rd_firstRelfilelocatorSubid === 0)) && (IsCatalogRelation(heaprel) || (heaprel.rd_options !== null && (heaprel.rd_rel.relkind === 114 /* 'r' */ || heaprel.rd_rel.relkind === 109 /* 'm' */) ? +StdRdOptions.of(heaprel.rd_options).user_catalog_table : 0) !== 0);
  xlrec.snapshotConflictHorizon = snapshotConflictHorizon;
  xlrec.ntodelete = ntodelete & 0xffff;
  XLogBeginInsert();
  XLogRegisterData(xlrec, SizeOfGistxlogDelete);
  // We need the target-offsets array whether or not we store the whole
  // buffer, to allow us to find the snapshotConflictHorizon on a standby
  // server.
  XLogRegisterData(typed(todelete, "u16"), ntodelete * 2 >>> 0);
  XLogRegisterBuffer(0, buffer, REGBUF_STANDARD);
  recptr = XLogInsert(RM_GIST_ID, XLOG_GIST_DELETE);
  return recptr;
}

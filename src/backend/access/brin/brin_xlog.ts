// brin_xlog.c
//   XLog replay routines for BRIN indexes
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/brin/brin_xlog.c
import { brin_metapage_init, brin_page_init } from './brin_pageops.ts';
import { brinSetHeapBlockItemptr } from './brin_revmap.ts';
import { mask_page_hint_bits, mask_page_lsn_and_checksum, mask_unused_space } from '../common/bufmask.ts';
import { XLogRecGetBlockData, XLogRecGetBlockTag } from '../transam/xlogreader.ts';
import { XLogInitBufferForRedo, XLogReadBufferForRedo } from '../transam/xlogutils.ts';
import { BufferGetBlockNumber, MarkBufferDirty, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { PageAddItemExtended, PageIndexTupleDeleteNoCompact, PageIndexTupleOverwrite } from '../../storage/page/bufpage.ts';
import { BRIN_EVACUATE_PAGE, BRIN_PAGETYPE_REGULAR, BRIN_PAGETYPE_REVMAP, BrinMetaPageData, BrinSpecialSpace } from '../../../include/access/brin_page.ts';
import { BrinTuple } from '../../../include/access/brin_tuple.ts';
import { XLOG_BRIN_CREATE_INDEX, XLOG_BRIN_DESUMMARIZE, XLOG_BRIN_INIT_PAGE, XLOG_BRIN_INSERT, XLOG_BRIN_OPMASK, XLOG_BRIN_REVMAP_EXTEND, XLOG_BRIN_SAMEPAGE_UPDATE, XLOG_BRIN_UPDATE, xl_brin_createidx, xl_brin_desummarize, xl_brin_insert, xl_brin_revmap_extend, xl_brin_samepage_update, xl_brin_update } from '../../../include/access/brin_xlog.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { BLK_NEEDS_REDO } from '../../../include/access/xlogutils.ts';
import { BufferGetPage, BufferIsValid } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData, SizeOfPageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetContents, PageGetMaxOffsetNumber, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerSet, ItemPointerSetInvalid } from '../../../include/storage/itemptr.inline.ts';
import { InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { Ptr, setPlain } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { XLogRedoAction } from '../../../include/access/xlogutils.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';

/** For error reports. */
const $c = 'brin_xlog.c';

/** xlog replay routines */
export function brin_xlog_createidx(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_brin_createidx = xl_brin_createidx.of(record.record.main_data);
  let buf: Buffer = 0;
  let page: Ptr = null;
  // create the index' metapage
  buf = XLogInitBufferForRedo(record, 0);
  page = BufferGetPage(buf);
  brin_metapage_init(page, xlrec.pagesPerRange, xlrec.version);
  PageSetLSN(page, lsn);
  MarkBufferDirty(buf);
  UnlockReleaseBuffer(buf);
}

/**
 * Common part of an insert or update. Inserts the new tuple and updates the
 * revmap.
 */
export function brin_xlog_insert_update(record: XLogReaderState, xlrec: xl_brin_insert): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const buffer = [0];
  let regpgno: BlockNumber = 0;
  let page: Ptr = null;
  let action: XLogRedoAction = 0;
  // If we inserted the first and only tuple on the page, re-initialize the
  // page from scratch.
  if (record.record.header.xl_info & XLOG_BRIN_INIT_PAGE) {
    buffer[0] = XLogInitBufferForRedo(record, 0);
    page = BufferGetPage(buffer[0]);
    brin_page_init(page, BRIN_PAGETYPE_REGULAR);
    action = BLK_NEEDS_REDO;
  } else {
    action = XLogReadBufferForRedo(record, 0, buffer);
  }
  // need this page's blkno to store in revmap
  regpgno = BufferGetBlockNumber(buffer[0]);
  // insert the index item into the page
  if (action === BLK_NEEDS_REDO) {
    let offnum: OffsetNumber = 0;
    let tuple: BrinTuple = null;
    const tuplen = [0];
    tuple = BrinTuple.of(XLogRecGetBlockData(record, 0, tuplen));
    page = BufferGetPage(buffer[0]);
    offnum = xlrec.offnum;
    if (PageGetMaxOffsetNumber(page) + 1 < offnum) {
      throw elog(24, $c, 88, 'brin_xlog_insert_update')("brin_xlog_insert_update: invalid max offset number");
    }
    offnum = PageAddItemExtended(page, tuple, tuplen[0], offnum, 1);
    if (offnum === InvalidOffsetNumber) {
      throw elog(24, $c, 92, 'brin_xlog_insert_update')("brin_xlog_insert_update: failed to add tuple");
    }
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
  // update the revmap
  action = XLogReadBufferForRedo(record, 1, buffer);
  if (action === BLK_NEEDS_REDO) {
    const tid = ItemPointerData.alloc();
    ItemPointerSet(tid, regpgno, xlrec.offnum);
    page = BufferGetPage(buffer[0]);
    brinSetHeapBlockItemptr(buffer[0], xlrec.pagesPerRange, xlrec.heapBlk, setPlain(ItemPointerData.alloc(), tid, 6));
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
  // XXX no FSM updates here ...
}

/** replay a BRIN index insertion */
export function brin_xlog_insert(record: XLogReaderState): void {
  const xlrec: xl_brin_insert = xl_brin_insert.of(record.record.main_data);
  brin_xlog_insert_update(record, xlrec);
}

/** replay a BRIN index update */
export function brin_xlog_update(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_brin_update = xl_brin_update.of(record.record.main_data);
  const buffer = [0];
  let action: XLogRedoAction = 0;
  // First remove the old tuple
  action = XLogReadBufferForRedo(record, 2, buffer);
  if (action === BLK_NEEDS_REDO) {
    let page: Ptr = null;
    let offnum: OffsetNumber = 0;
    page = BufferGetPage(buffer[0]);
    offnum = xlrec.oldOffnum;
    PageIndexTupleDeleteNoCompact(page, offnum);
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  // Then insert the new tuple and update revmap, like in an insertion.
  brin_xlog_insert_update(record, xlrec.insert);
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

/** Update a tuple on a single page. */
export function brin_xlog_samepage_update(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  let xlrec: xl_brin_samepage_update = null;
  const buffer = [0];
  let action: XLogRedoAction = 0;
  xlrec = xl_brin_samepage_update.of(record.record.main_data);
  action = XLogReadBufferForRedo(record, 0, buffer);
  if (action === BLK_NEEDS_REDO) {
    const tuplen = [0];
    let brintuple: BrinTuple = null;
    let page: Ptr = null;
    let offnum: OffsetNumber = 0;
    brintuple = BrinTuple.of(XLogRecGetBlockData(record, 0, tuplen));
    page = BufferGetPage(buffer[0]);
    offnum = xlrec.offnum;
    if (!PageIndexTupleOverwrite(page, offnum, brintuple, tuplen[0])) {
      throw elog(24, $c, 193, 'brin_xlog_samepage_update')("brin_xlog_samepage_update: failed to replace tuple");
    }
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
  // XXX no FSM updates here ...
}

/** Replay a revmap page extension */
export function brin_xlog_revmap_extend(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  let xlrec: xl_brin_revmap_extend = null;
  const metabuf = [0];
  let buf: Buffer = 0;
  let page: Ptr = null;
  const targetBlk = [0];
  let action: XLogRedoAction = 0;
  xlrec = xl_brin_revmap_extend.of(record.record.main_data);
  XLogRecGetBlockTag(record, 1, null, null, targetBlk);
  // Update the metapage
  action = XLogReadBufferForRedo(record, 0, metabuf);
  if (action === BLK_NEEDS_REDO) {
    let metapg: Ptr = null;
    let metadata: BrinMetaPageData = null;
    metapg = BufferGetPage(metabuf[0]);
    metadata = BrinMetaPageData.of(PageGetContents(metapg));
    metadata.lastRevmapPage = xlrec.targetBlk;
    PageSetLSN(metapg, lsn);
    // Set pd_lower just past the end of the metadata.  This is essential,
    // because without doing so, metadata will be lost if xlog.c
    // compresses the page.  (We must do this here because pre-v11
    // versions of PG did not set the metapage's pd_lower correctly, so a
    // pg_upgraded index might contain the wrong value.)
    PageHeaderData.of(metapg).pd_lower = metadata.$add(BrinMetaPageData.$size).$o - metapg.$o & 0xffff;
    MarkBufferDirty(metabuf[0]);
  }
  // Re-init the target block as a revmap page.  There's never a full- page
  // image here.
  buf = XLogInitBufferForRedo(record, 1);
  page = BufferGetPage(buf);
  brin_page_init(page, BRIN_PAGETYPE_REVMAP);
  PageSetLSN(page, lsn);
  MarkBufferDirty(buf);
  UnlockReleaseBuffer(buf);
  if (BufferIsValid(metabuf[0])) {
    UnlockReleaseBuffer(metabuf[0]);
  }
}

export function brin_xlog_desummarize_page(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  let xlrec: xl_brin_desummarize = null;
  const buffer = [0];
  let action: XLogRedoAction = 0;
  xlrec = xl_brin_desummarize.of(record.record.main_data);
  // Update the revmap
  action = XLogReadBufferForRedo(record, 0, buffer);
  if (action === BLK_NEEDS_REDO) {
    const iptr = ItemPointerData.alloc();
    ItemPointerSetInvalid(iptr);
    brinSetHeapBlockItemptr(buffer[0], xlrec.pagesPerRange, xlrec.heapBlk, setPlain(ItemPointerData.alloc(), iptr, 6));
    PageSetLSN(BufferGetPage(buffer[0]), lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
  // remove the leftover entry from the regular page
  action = XLogReadBufferForRedo(record, 1, buffer);
  if (action === BLK_NEEDS_REDO) {
    const regPg: Ptr = BufferGetPage(buffer[0]);
    PageIndexTupleDeleteNoCompact(regPg, xlrec.regOffset);
    PageSetLSN(regPg, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

export function brin_redo(record: XLogReaderState): void {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  switch (info & XLOG_BRIN_OPMASK) {
    case XLOG_BRIN_CREATE_INDEX:
      brin_xlog_createidx(record);
      break;
    case XLOG_BRIN_INSERT:
      brin_xlog_insert(record);
      break;
    case XLOG_BRIN_UPDATE:
      brin_xlog_update(record);
      break;
    case XLOG_BRIN_SAMEPAGE_UPDATE:
      brin_xlog_samepage_update(record);
      break;
    case XLOG_BRIN_REVMAP_EXTEND:
      brin_xlog_revmap_extend(record);
      break;
    case XLOG_BRIN_DESUMMARIZE:
      brin_xlog_desummarize_page(record);
      break;
    default:
      throw elog(24, $c, 334, 'brin_redo')("brin_redo: unknown op code %u", info);
  }
}

/** Mask a BRIN page before doing consistency checks. */
export function brin_mask(pagedata: Ptr, blkno: BlockNumber): void {
  const page: Ptr = pagedata;
  const pagehdr: PageHeaderData = PageHeaderData.of(page);
  mask_page_lsn_and_checksum(page);
  mask_page_hint_bits(page);
  // Regular brin pages contain unused space which needs to be masked.
  // Similarly for meta pages, but mask it only if pd_lower appears to have
  // been set correctly.
  if (BrinSpecialSpace.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).vector$at(3) === 0xf093 || BrinSpecialSpace.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).vector$at(3) === 0xf091 && pagehdr.pd_lower > SizeOfPageHeaderData) {
    mask_unused_space(page);
  }
  // BRIN_EVACUATE_PAGE is not WAL-logged, since it's of no use in recovery.
  // Mask it.  See brin_start_evacuating_page() for details.
  BrinSpecialSpace.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).vector$put(2, (BrinSpecialSpace.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).vector$at(2) & ~BRIN_EVACUATE_PAGE) & 0xffff);
}

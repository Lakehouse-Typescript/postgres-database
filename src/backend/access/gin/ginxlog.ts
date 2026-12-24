// ginxlog.c
//   WAL replay logic for inverted index.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//      src/backend/access/gin/ginxlog.c
import { mask_page_content, mask_page_hint_bits, mask_page_lsn_and_checksum, mask_unused_space } from '../common/bufmask.ts';
import { GinDataPageAddPostingItem, GinPageDeletePostingItem } from './gindatapage.ts';
import { ginCompressPostingList, ginMergeItemPointers, ginPostingListDecode } from './ginpostinglist.ts';
import { GinInitBuffer, GinInitMetabuffer } from './ginutil.ts';
import { XLogRecGetBlockData } from '../transam/xlogreader.ts';
import { XLogInitBufferForRedo, XLogReadBufferForRedo } from '../transam/xlogutils.ts';
import { BufferGetTag, MarkBufferDirty, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { PageAddItemExtended, PageIndexTupleDelete } from '../../storage/page/bufpage.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { GIN_COMPRESSED, GIN_DATA, GIN_DELETED, GIN_INCOMPLETE_SPLIT, GIN_LEAF, GIN_LIST, GinMetaPageData, GinPageOpaqueData, GinPostingList, PostingItem } from '../../../include/access/ginblock.ts';
import { GIN_INSERT_ISDATA, GIN_INSERT_ISLEAF, GIN_SEGMENT_ADDITEMS, GIN_SEGMENT_DELETE, GIN_SEGMENT_INSERT, GIN_SEGMENT_REPLACE, GIN_SPLIT_ROOT, XLOG_GIN_CREATE_PTREE, XLOG_GIN_DELETE_LISTPAGE, XLOG_GIN_DELETE_PAGE, XLOG_GIN_INSERT, XLOG_GIN_INSERT_LISTPAGE, XLOG_GIN_SPLIT, XLOG_GIN_UPDATE_META_PAGE, XLOG_GIN_VACUUM_DATA_LEAF_PAGE, XLOG_GIN_VACUUM_PAGE, ginxlogCreatePostingTree, ginxlogDeleteListPages, ginxlogDeletePage, ginxlogInsert, ginxlogInsertDataInternal, ginxlogInsertEntry, ginxlogInsertListPage, ginxlogRecompressDataLeaf, ginxlogSplit, ginxlogUpdateMeta, ginxlogVacuumDataLeafPage } from '../../../include/access/ginxlog.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { BLK_NEEDS_REDO, BLK_RESTORED } from '../../../include/access/xlogutils.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { BlockIdData, InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BlockIdGetBlockNumber, BlockIdSet } from '../../../include/storage/block.inline.ts';
import { BufferGetPage, BufferIsValid } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData, SizeOfPageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetContents, PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageIsEmpty, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerSet } from '../../../include/storage/itemptr.inline.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Mem, Ptr, alignDown, copyAs, memOf, memcpy, offOf, peek, ptrTo, samePtr, scalarBox, sizeof } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal, palloc } from '../../../runtime/memory.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { ForkNumber } from '../../../include/common/relpath.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';

/** For error reports. */
const $c = 'ginxlog.c';

export let opCtx: MemoryContextData = null; // working memory for operations
export function set_opCtx(v: MemoryContextData): MemoryContextData { return (opCtx = v); }

export function ginRedoClearIncompleteSplit(record: XLogReaderState, block_id: number): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const buffer = [0];
  let page: Ptr = null;
  if (XLogReadBufferForRedo(record, block_id, buffer) === BLK_NEEDS_REDO) {
    page = BufferGetPage(buffer[0]);
    GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags &= ~GIN_INCOMPLETE_SPLIT;
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

export function ginRedoCreatePTree(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const data: ginxlogCreatePostingTree = ginxlogCreatePostingTree.of(record.record.main_data);
  let ptr: Ptr = null;
  let buffer: Buffer = 0;
  let page: Ptr = null;
  buffer = XLogInitBufferForRedo(record, 0);
  page = BufferGetPage(buffer);
  GinInitBuffer(buffer, GIN_DATA | GIN_LEAF | GIN_COMPRESSED);
  ptr = record.record.main_data.$add(ginxlogCreatePostingTree.$size);
  // Place page data
  memcpy(GinPostingList.from(PageGetContents(page), 8), ptr, data.size);
  {
    PageHeaderData.of(page).pd_lower = data.size + 24 + 8 & 0xffff;
  }
  PageSetLSN(page, lsn);
  MarkBufferDirty(buffer);
  UnlockReleaseBuffer(buffer);
}

export function ginRedoInsertEntry(buffer: Buffer, isLeaf: boolean, rightblkno: BlockNumber, rdata: any): void {
  const page: Ptr = BufferGetPage(buffer);
  const data: ginxlogInsertEntry = ginxlogInsertEntry.of(rdata);
  const offset: OffsetNumber = data.offset;
  let itup: IndexTupleData = null;
  if (rightblkno !== InvalidBlockNumber) {
    // update link to right page after split
    itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, offset)));
    ItemPointerSet(itup, rightblkno, 0);
  }
  if (data.isDelete) {
    PageIndexTupleDelete(page, offset);
  }
  itup = data.tuple;
  if (PageAddItemExtended(page, itup, IndexTupleSize(itup), offset, 0) === InvalidOffsetNumber) {
    const forknum = [0];
    const blknum = [0];
    const locator = RelFileLocator.alloc();
    BufferGetTag(buffer, locator, forknum, blknum);
    throw elog(21, $c, 103, 'ginRedoInsertEntry')("failed to add item to index page in %u/%u/%u", locator.spcOid, locator.dbOid, locator.relNumber);
  }
}

/**
 * Redo recompression of posting list.  Doing all the changes in-place is not
 * always possible, because it might require more space than we've on the page.
 * Instead, once modification is required we copy unprocessed tail of the page
 * into separately allocated chunk of memory for further reading original
 * versions of segments.  Thanks to that we don't bother about moving page data
 * in-place.
 */
export function ginRedoRecompress(page: Ptr, data: ginxlogRecompressDataLeaf): void {
  let $tmp: Ptr;
  let actionno: number = 0;
  let segno: number = 0;
  let oldseg: GinPostingList = null;
  let segmentend: Ptr = null;
  let walbuf$: Mem = null, walbuf = 0;
  let totalsize: number = 0;
  let tailCopy: any = null;
  let writePtr$: Mem = null, writePtr = 0;
  let segptr$: Mem = null, segptr = 0;
  // If the page is in pre-9.4 format, convert to new format first.
  if (!((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 128) !== 0)) {
    const uncompressed: ItemPointerData = ItemPointerData.from(PageGetContents(page), 8);
    const nuncompressed: number = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff;
    const npacked = [0];
    // Empty leaf pages are deleted as part of vacuum, but leftmost and
    // rightmost pages are never deleted.  So, pg_upgrade'd from pre-9.4
    // instances might contain empty leaf pages, and we need to handle
    // them correctly.
    if (nuncompressed > 0) {
      let plist: GinPostingList = null;
      plist = ginCompressPostingList(uncompressed, nuncompressed, BLCKSZ, npacked);
      totalsize = 8 /* bytes */ + alignDown(plist.nbytes + 1, 2) | 0;
      memcpy(GinPostingList.from(PageGetContents(page), 8), plist, totalsize);
    } else {
      totalsize = 0;
    }
    {
      PageHeaderData.of(page).pd_lower = totalsize + 24 + 8 & 0xffff;
    }
    GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags |= 128;
    GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff = InvalidOffsetNumber;
  }
  oldseg = GinPostingList.from(PageGetContents(page), 8);
  writePtr$ = memOf(oldseg), writePtr = offOf(oldseg);
  segmentend = oldseg.$add(PageHeaderData.of(page).pd_lower - 24 - 8);
  segno = 0;
  walbuf$ = memOf($tmp = data.$add(ginxlogRecompressDataLeaf.$size)), walbuf = offOf($tmp);
  for (actionno = 0; actionno < data.nactions; actionno++) {
    const a_segno: number = walbuf$.u8[walbuf++];
    let a_action: number = walbuf$.u8[walbuf++];
    let newseg: GinPostingList = null;
    let newsegsize: number = 0;
    let items: ItemPointerData = null;
    const nitems = scalarBox("u16", 0);
    let olditems: ItemPointerData = null;
    const nolditems = [0];
    let newitems: ItemPointerData = null;
    const nnewitems = [0];
    let segsize: number = 0;
    // Extract all the information we need from the WAL record
    if (a_action === GIN_SEGMENT_INSERT || a_action === GIN_SEGMENT_REPLACE) {
      newseg = GinPostingList.of(ptrTo(walbuf$, walbuf));
      newsegsize = 8 /* bytes */ + alignDown(newseg.nbytes + 1, 2) | 0;
      walbuf += alignDown(newsegsize + 1, 2);
    }
    if (a_action === GIN_SEGMENT_ADDITEMS) {
      nitems[0] = peek(ptrTo(walbuf$, walbuf), "u16");
      walbuf += 2;
      items = ItemPointerData.of(ptrTo(walbuf$, walbuf));
      walbuf += nitems[0] * sizeof(ItemPointerData);
    }
    // Skip to the segment that this action concerns
    while (segno < a_segno) {
      // Once modification is started and page tail is copied, we've to
      // copy unmodified segments.
      segsize = 8 /* bytes */ + alignDown(oldseg.nbytes + 1, 2) | 0;
      if (tailCopy) {
        memcpy(ptrTo(writePtr$, writePtr), oldseg, segsize);
      }
      writePtr += segsize;
      oldseg = GinPostingList.from(oldseg, 8 /* bytes */ + alignDown(oldseg.nbytes + 1, 2));
      segno++;
    }
    // ADDITEMS action is handled like REPLACE, but the new segment to
    // replace the old one is reconstructed using the old segment from
    // disk and the new items from the WAL record.
    if (a_action === GIN_SEGMENT_ADDITEMS) {
      const npacked = [0];
      olditems = ginPostingListDecode(oldseg, nolditems);
      newitems = ginMergeItemPointers(items, nitems[0], olditems, nolditems[0] >>> 0, nnewitems);
      newseg = ginCompressPostingList(newitems, nnewitems[0], BLCKSZ, npacked);
      newsegsize = 8 /* bytes */ + alignDown(newseg.nbytes + 1, 2) | 0;
      a_action = GIN_SEGMENT_REPLACE;
    }
    segptr$ = memOf(oldseg), segptr = offOf(oldseg);
    if (!samePtr(ptrTo(segptr$, segptr), segmentend)) {
      segsize = 8 /* bytes */ + alignDown(oldseg.nbytes + 1, 2) | 0;
    } else {
      // Positioned after the last existing segment. Only INSERTs
      // expected here.
      segsize = 0;
    }
    // We're about to start modification of the page.  So, copy tail of
    // the page if it's not done already.
    if (tailCopy === null && !samePtr(ptrTo(segptr$, segptr), segmentend)) {
      const tailSize: number = segmentend.$o - segptr | 0;
      tailCopy = palloc(tailSize);
      copyAs(tailCopy, "any", ptrTo(segptr$, segptr), "mem", tailSize);
      segptr$ = memOf(tailCopy), segptr = offOf(tailCopy);
      oldseg = GinPostingList.of(ptrTo(segptr$, segptr));
      segmentend = ptrTo(segptr$, segptr + tailSize);
    }
    switch (a_action) {
      case GIN_SEGMENT_DELETE:
        segptr += segsize;
        segno++;
        break;
      case GIN_SEGMENT_INSERT:
        // copy the new segment in place
        memcpy(ptrTo(writePtr$, writePtr), newseg, newsegsize);
        writePtr += newsegsize;
        break;
      case GIN_SEGMENT_REPLACE:
        // copy the new version of segment in place
        memcpy(ptrTo(writePtr$, writePtr), newseg, newsegsize);
        writePtr += newsegsize;
        segptr += segsize;
        segno++;
        break;
      default:
        throw elog(21, $c, 298, 'ginRedoRecompress')("unexpected GIN leaf action: %u", a_action);
    }
    oldseg = GinPostingList.of(ptrTo(segptr$, segptr));
  }
  // Copy the rest of unmodified segments if any.
  segptr$ = memOf(oldseg), segptr = offOf(oldseg);
  if (!samePtr(ptrTo(segptr$, segptr), segmentend) && tailCopy !== null) {
    const restSize: number = segmentend.$o - segptr | 0;
    memcpy(ptrTo(writePtr$, writePtr), ptrTo(segptr$, segptr), restSize);
    writePtr += restSize;
  }
  totalsize = writePtr - GinPostingList.from(PageGetContents(page), 8).$o | 0;
  {
    PageHeaderData.of(page).pd_lower = totalsize + 24 + 8 & 0xffff;
  }
}

export function ginRedoInsertData(buffer: Buffer, isLeaf: boolean, rightblkno: BlockNumber, rdata: any): void {
  const page: Ptr = BufferGetPage(buffer);
  if (isLeaf) {
    const data: ginxlogRecompressDataLeaf = ginxlogRecompressDataLeaf.of(rdata);
    ginRedoRecompress(page, data);
  } else {
    const data: ginxlogInsertDataInternal = ginxlogInsertDataInternal.of(rdata);
    let oldpitem: PostingItem = null;
    // update link to right page after split
    oldpitem = PostingItem.from(PageGetContents(page), 8 + ((data.offset - 1) * sizeof(PostingItem)));
    BlockIdSet(oldpitem, rightblkno);
    GinDataPageAddPostingItem(page, data.newitem, data.offset);
  }
}

export function ginRedoInsert(record: XLogReaderState): void {
  let $tmp: Ptr;
  const lsn: XLogRecPtr = record.EndRecPtr;
  const data: ginxlogInsert = ginxlogInsert.of(record.record.main_data);
  const buffer = [0];
  let rightChildBlkno: BlockNumber = InvalidBlockNumber;
  const isLeaf: boolean = (data.flags & GIN_INSERT_ISLEAF) !== 0;
  // First clear incomplete-split flag on child page if this finishes a
  // split.
  if (!isLeaf) {
    let payload$: Mem = memOf($tmp = record.record.main_data.$add(ginxlogInsert.$size)), payload = offOf($tmp);
    payload += BlockIdData.$size;
    rightChildBlkno = BlockIdGetBlockNumber(BlockIdData.of(ptrTo(payload$, payload)));
    ginRedoClearIncompleteSplit(record, 1);
  }
  if (XLogReadBufferForRedo(record, 0, buffer) === BLK_NEEDS_REDO) {
    const page: Ptr = BufferGetPage(buffer[0]);
    const len = [0];
    const payload: Ptr = XLogRecGetBlockData(record, 0, len);
    // How to insert the payload is tree-type specific
    if (data.flags & GIN_INSERT_ISDATA) {
      ginRedoInsertData(buffer[0], isLeaf, rightChildBlkno, payload);
    } else {
      ginRedoInsertEntry(buffer[0], isLeaf, rightChildBlkno, payload);
    }
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

export function ginRedoSplit(record: XLogReaderState): void {
  const data: ginxlogSplit = ginxlogSplit.of(record.record.main_data);
  const lbuffer = [0];
  const rbuffer = [0];
  const rootbuf = [0];
  const isLeaf: boolean = (data.flags & GIN_INSERT_ISLEAF) !== 0;
  const isRoot: boolean = (data.flags & GIN_SPLIT_ROOT) !== 0;
  // First clear incomplete-split flag on child page if this finishes a
  // split
  if (!isLeaf) {
    ginRedoClearIncompleteSplit(record, 3);
  }
  if (XLogReadBufferForRedo(record, 0, lbuffer) !== BLK_RESTORED) {
    throw elog(21, $c, 418, 'ginRedoSplit')("GIN split record did not contain a full-page image of left page");
  }
  if (XLogReadBufferForRedo(record, 1, rbuffer) !== BLK_RESTORED) {
    throw elog(21, $c, 421, 'ginRedoSplit')("GIN split record did not contain a full-page image of right page");
  }
  if (isRoot) {
    if (XLogReadBufferForRedo(record, 2, rootbuf) !== BLK_RESTORED) {
      throw elog(21, $c, 426, 'ginRedoSplit')("GIN split record did not contain a full-page image of root page");
    }
    UnlockReleaseBuffer(rootbuf[0]);
  }
  UnlockReleaseBuffer(rbuffer[0]);
  UnlockReleaseBuffer(lbuffer[0]);
}

/**
 * VACUUM_PAGE record contains simply a full image of the page, similar to
 * an XLOG_FPI record.
 */
export function ginRedoVacuumPage(record: XLogReaderState): void {
  const buffer = [0];
  if (XLogReadBufferForRedo(record, 0, buffer) !== BLK_RESTORED) {
    throw elog(21, $c, 445, 'ginRedoVacuumPage')("replay of gin entry tree page vacuum did not restore the page");
  }
  UnlockReleaseBuffer(buffer[0]);
}

export function ginRedoVacuumDataLeafPage(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const buffer = [0];
  if (XLogReadBufferForRedo(record, 0, buffer) === BLK_NEEDS_REDO) {
    const page: Ptr = BufferGetPage(buffer[0]);
    const len = [0];
    let xlrec: ginxlogVacuumDataLeafPage = null;
    xlrec = ginxlogVacuumDataLeafPage.of(XLogRecGetBlockData(record, 0, len));
    ginRedoRecompress(page, xlrec);
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

export function ginRedoDeletePage(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const data: ginxlogDeletePage = ginxlogDeletePage.of(record.record.main_data);
  const dbuffer = [0];
  const pbuffer = [0];
  const lbuffer = [0];
  let page: Ptr = null;
  // Lock left page first in order to prevent possible deadlock with
  // ginStepRight().
  if (XLogReadBufferForRedo(record, 2, lbuffer) === BLK_NEEDS_REDO) {
    page = BufferGetPage(lbuffer[0]);
    GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink = data.rightLink;
    PageSetLSN(page, lsn);
    MarkBufferDirty(lbuffer[0]);
  }
  if (XLogReadBufferForRedo(record, 0, dbuffer) === BLK_NEEDS_REDO) {
    page = BufferGetPage(dbuffer[0]);
    GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags |= 4;
    PageHeaderData.of(page).pd_prune_xid = data.deleteXid;
    PageSetLSN(page, lsn);
    MarkBufferDirty(dbuffer[0]);
  }
  if (XLogReadBufferForRedo(record, 1, pbuffer) === BLK_NEEDS_REDO) {
    page = BufferGetPage(pbuffer[0]);
    GinPageDeletePostingItem(page, data.parentOffset);
    PageSetLSN(page, lsn);
    MarkBufferDirty(pbuffer[0]);
  }
  if (BufferIsValid(lbuffer[0])) {
    UnlockReleaseBuffer(lbuffer[0]);
  }
  if (BufferIsValid(pbuffer[0])) {
    UnlockReleaseBuffer(pbuffer[0]);
  }
  if (BufferIsValid(dbuffer[0])) {
    UnlockReleaseBuffer(dbuffer[0]);
  }
}

export function ginRedoUpdateMetapage(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const data: ginxlogUpdateMeta = ginxlogUpdateMeta.of(record.record.main_data);
  let metabuffer: Buffer = 0;
  let metapage: Ptr = null;
  const buffer = [0];
  // Restore the metapage. This is essentially the same as a full-page
  // image, so restore the metapage unconditionally without looking at the
  // LSN, to avoid torn page hazards.
  metabuffer = XLogInitBufferForRedo(record, 0);
  metapage = BufferGetPage(metabuffer);
  GinInitMetabuffer(metabuffer);
  memcpy(GinMetaPageData.of(PageGetContents(metapage)), data.metadata, GinMetaPageData.$size);
  PageSetLSN(metapage, lsn);
  MarkBufferDirty(metabuffer);
  if (data.ntuples > 0) {
    // insert into tail page
    if (XLogReadBufferForRedo(record, 1, buffer) === BLK_NEEDS_REDO) {
      const page: Ptr = BufferGetPage(buffer[0]);
      let off: OffsetNumber = 0;
      let i: number = 0;
      let tupsize: number = 0;
      let payload: Ptr = null;
      let tuples: IndexTupleData = null;
      const totaltupsize = [0];
      payload = XLogRecGetBlockData(record, 1, totaltupsize);
      tuples = IndexTupleData.of(payload);
      if (PageIsEmpty(page)) {
        off = FirstOffsetNumber;
      } else {
        off = 1 + PageGetMaxOffsetNumber(page) & 0xffff;
      }
      for (i = 0; i < data.ntuples; i++) {
        tupsize = IndexTupleSize(tuples);
        if (PageAddItemExtended(page, tuples, tupsize, off, 0) === InvalidOffsetNumber) {
          throw elog(21, $c, 577, 'ginRedoUpdateMetapage')("failed to add item to index page");
        }
        tuples = IndexTupleData.from(tuples, tupsize);
        off++;
      }
      // Increase counter of heap tuples
      GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff++;
      PageSetLSN(page, lsn);
      MarkBufferDirty(buffer[0]);
    }
    if (BufferIsValid(buffer[0])) {
      UnlockReleaseBuffer(buffer[0]);
    }
  } else if (data.prevTail !== InvalidBlockNumber) {
    // New tail
    if (XLogReadBufferForRedo(record, 1, buffer) === BLK_NEEDS_REDO) {
      const page: Ptr = BufferGetPage(buffer[0]);
      GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink = data.newRightlink;
      PageSetLSN(page, lsn);
      MarkBufferDirty(buffer[0]);
    }
    if (BufferIsValid(buffer[0])) {
      UnlockReleaseBuffer(buffer[0]);
    }
  }
  UnlockReleaseBuffer(metabuffer);
}

export function ginRedoInsertListPage(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const data: ginxlogInsertListPage = ginxlogInsertListPage.of(record.record.main_data);
  let buffer: Buffer = 0;
  let page: Ptr = null;
  let l: OffsetNumber = 0;
  let off: OffsetNumber = FirstOffsetNumber;
  let i: number = 0;
  let tupsize: number = 0;
  let payload: Ptr = null;
  let tuples: IndexTupleData = null;
  const totaltupsize = [0];
  // We always re-initialize the page.
  buffer = XLogInitBufferForRedo(record, 0);
  page = BufferGetPage(buffer);
  GinInitBuffer(buffer, GIN_LIST);
  GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink = data.rightlink;
  if (data.rightlink === InvalidBlockNumber) {
    // tail of sublist
    GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags |= 32;
    GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff = 1;
  } else {
    GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff = 0;
  }
  payload = XLogRecGetBlockData(record, 0, totaltupsize);
  tuples = IndexTupleData.of(payload);
  for (i = 0; i < data.ntuples; i++) {
    tupsize = IndexTupleSize(tuples) | 0;
    l = PageAddItemExtended(page, tuples, tupsize, off, 0);
    if (l === InvalidOffsetNumber) {
      throw elog(21, $c, 659, 'ginRedoInsertListPage')("failed to add item to index page");
    }
    tuples = IndexTupleData.from(tuples, tupsize);
    off++;
  }
  PageSetLSN(page, lsn);
  MarkBufferDirty(buffer);
  UnlockReleaseBuffer(buffer);
}

export function ginRedoDeleteListPages(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const data: ginxlogDeleteListPages = ginxlogDeleteListPages.of(record.record.main_data);
  let metabuffer: Buffer = 0;
  let metapage: Ptr = null;
  let i: number = 0;
  metabuffer = XLogInitBufferForRedo(record, 0);
  metapage = BufferGetPage(metabuffer);
  GinInitMetabuffer(metabuffer);
  memcpy(GinMetaPageData.of(PageGetContents(metapage)), data, GinMetaPageData.$size);
  PageSetLSN(metapage, lsn);
  MarkBufferDirty(metabuffer);
  // In normal operation, shiftList() takes exclusive lock on all the
  // pages-to-be-deleted simultaneously.  During replay, however, it should
  // be all right to lock them one at a time.  This is dependent on the fact
  // that we are deleting pages from the head of the list, and that readers
  // share-lock the next page before releasing the one they are on. So we
  // cannot get past a reader that is on, or due to visit, any page we are
  // going to delete.  New incoming readers will block behind our metapage
  // lock and then see a fully updated page list.
  //
  // No full-page images are taken of the deleted pages. Instead, they are
  // re-initialized as empty, deleted pages. Their right-links don't need to
  // be preserved, because no new readers can see the pages, as explained
  // above.
  for (i = 0; i < data.ndeleted; i++) {
    let buffer: Buffer = 0;
    let page: Ptr = null;
    buffer = XLogInitBufferForRedo(record, i + 1 & 0xff);
    page = BufferGetPage(buffer);
    GinInitBuffer(buffer, GIN_DELETED);
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer);
    UnlockReleaseBuffer(buffer);
  }
  UnlockReleaseBuffer(metabuffer);
}

export function gin_redo(record: XLogReaderState): void {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  let oldCtx: MemoryContextData = null;
  // GIN indexes do not require any conflict processing. NB: If we ever
  // implement a similar optimization as we have in b-tree, and remove
  // killed tuples outside VACUUM, we'll need to handle that here.
  oldCtx = MemoryContextSwitchTo(opCtx);
  switch (info) {
    case XLOG_GIN_CREATE_PTREE:
      ginRedoCreatePTree(record);
      break;
    case XLOG_GIN_INSERT:
      ginRedoInsert(record);
      break;
    case XLOG_GIN_SPLIT:
      ginRedoSplit(record);
      break;
    case XLOG_GIN_VACUUM_PAGE:
      ginRedoVacuumPage(record);
      break;
    case XLOG_GIN_VACUUM_DATA_LEAF_PAGE:
      ginRedoVacuumDataLeafPage(record);
      break;
    case XLOG_GIN_DELETE_PAGE:
      ginRedoDeletePage(record);
      break;
    case XLOG_GIN_UPDATE_META_PAGE:
      ginRedoUpdateMetapage(record);
      break;
    case XLOG_GIN_INSERT_LISTPAGE:
      ginRedoInsertListPage(record);
      break;
    case XLOG_GIN_DELETE_LISTPAGE:
      ginRedoDeleteListPages(record);
      break;
    default:
      throw elog(24, $c, 766, 'gin_redo')("gin_redo: unknown op code %u", info);
  }
  MemoryContextSwitchTo(oldCtx);
  MemoryContextReset(opCtx);
}

export function gin_xlog_startup(): void {
  opCtx = AllocSetContextCreateInternal(CurrentMemoryContext, $("GIN recovery temporary context"), 0, 8192, 8388608);
}

export function gin_xlog_cleanup(): void {
  MemoryContextDelete(opCtx);
  opCtx = null;
}

/** Mask a GIN page before running consistency checks on it. */
export function gin_mask(pagedata: Ptr, blkno: BlockNumber): void {
  const page: Ptr = pagedata;
  const pagehdr: PageHeaderData = PageHeaderData.of(page);
  let opaque: GinPageOpaqueData = null;
  mask_page_lsn_and_checksum(page);
  opaque = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  mask_page_hint_bits(page);
  // For a GIN_DELETED page, the page is initialized to empty.  Hence, mask
  // the whole page content.  For other pages, mask the hole if pd_lower
  // appears to have been set correctly.
  if (opaque.flags & GIN_DELETED) {
    mask_page_content(page);
  } else if (pagehdr.pd_lower > SizeOfPageHeaderData) {
    mask_unused_space(page);
  }
}

// ginentrypage.c
//   routines for handling GIN entry tree pages.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/gin/ginentrypage.c
import { index_form_tuple } from '../common/indextuple.ts';
import { ginPostingListDecode } from './ginpostinglist.ts';
import { GinInitPage, gintuple_get_attrnum, gintuple_get_key } from './ginutil.ts';
import { wal_level } from '../transam/xlog.ts';
import { XLogRegisterBufData, XLogRegisterBuffer } from '../transam/xloginsert.ts';
import { BufferGetBlockNumber, MarkBufferDirty } from '../../storage/buffer/bufmgr.ts';
import { PageAddItemExtended, PageGetFreeSpace, PageGetTempPageCopy, PageIndexTupleDelete } from '../../storage/page/bufpage.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { GPTP_INSERT, GPTP_SPLIT, GinBtreeData, GinBtreeEntryInsertData } from '../../../include/access/gin_private.ts';
import { ginCompareAttEntries } from '../../../include/access/gin_private.inline.ts';
import { GIN_CAT_NORM_KEY, GIN_ROOT_BLKNO, GinMaxItemSize, GinPageOpaqueData, GinPostingList } from '../../../include/access/ginblock.ts';
import { ginxlogInsertEntry } from '../../../include/access/ginxlog.ts';
import { INDEX_SIZE_MASK, IndexTupleData } from '../../../include/access/itup.ts';
import { IndexInfoFindDataOffset, IndexTupleHasNulls, IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { REGBUF_STANDARD } from '../../../include/access/xloginsert.ts';
import { PGAlignedBlock } from '../../../include/c.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BufferGetPage } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageGetPageSize, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumberNoCheck, ItemPointerGetOffsetNumberNoCheck, ItemPointerSet, ItemPointerSetBlockNumber, ItemPointerSetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { Arr, Datum, Mem, Ptr, alignDown, byteBox, copyAs, memOf, memcpy, memset, newArray, offOf, ptrTo, reallocOf, sizeof } from '../../../runtime/c.ts';
import { UInt16GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { GinBtreeStack, GinPlaceToPageRC, GinState } from '../../../include/access/gin_private.ts';
import type { GinNullCategory } from '../../../include/access/ginblock.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';

/** For error reports. */
const $c = 'ginentrypage.c';

/**
 * Form a tuple for entry tree.
 *
 * If the tuple would be too big to be stored, function throws a suitable
 * error if errorTooBig is true, or returns NULL if errorTooBig is false.
 *
 * See src/backend/access/gin/README for a description of the index tuple
 * format that is being built here.  We build on the assumption that we
 * are making a leaf-level key entry containing a posting list of nipd items.
 * If the caller is actually trying to make a posting-tree entry, non-leaf
 * entry, or pending-list entry, it should pass dataSize = 0 and then overwrite
 * the t_tid fields as necessary.  In any case, 'data' can be NULL to skip
 * filling in the posting list; the caller is responsible for filling it
 * afterwards if data = NULL and nipd > 0.
 */
export function GinFormTuple(ginstate: GinState, attnum: OffsetNumber, key: Datum, category: GinNullCategory, data: any, dataSize: number, nipd: number, errorTooBig: boolean): IndexTupleData {
  let itup: IndexTupleData = null;
  let newsize: number = 0;
  const isnull = newArray(2, false);
  const datums = newArray<Datum>(2, 0);
  // Build the basic tuple: optional column number, plus key datum
  if (ginstate.oneCol) {
    datums[0] = key;
    isnull[0] = category !== GIN_CAT_NORM_KEY;
  } else {
    datums[0] = UInt16GetDatum(attnum);
    isnull[0] = false;
    datums[1] = key;
    isnull[1] = category !== GIN_CAT_NORM_KEY;
  }
  itup = index_form_tuple(ginstate.tupdesc[attnum - 1], datums, isnull);
  // Determine and store offset to the posting list, making sure there is
  // room for the category byte if needed.
  //
  // Note: because index_form_tuple MAXALIGNs the tuple size, there may well
  // be some wasted pad space.  Is it worth recomputing the data length to
  // prevent that?  That would also allow us to Assert that the real data
  // doesn't overlap the GinNullCategory byte, which this code currently
  // takes on faith.
  newsize = IndexTupleSize(itup) >>> 0;
  if (IndexTupleHasNulls(itup)) {
    let minsize: number = 0;
    minsize = IndexInfoFindDataOffset(itup.t_info) + (ginstate.oneCol ? 0 : 2) + 1 >>> 0;
    newsize = newsize > minsize ? newsize : minsize;
  }
  newsize = alignDown(newsize + 1, 2) >>> 0;
  ItemPointerSetBlockNumber(itup, (newsize | 2147483648) >>> 0);
  ItemPointerSetOffsetNumber(itup, nipd & 0xffff);
  // Add space needed for posting list, if any.  Then check that the tuple
  // won't be too big to store.
  newsize = newsize + dataSize >>> 0;
  newsize = alignDown(newsize + 7, 8) >>> 0;
  if (newsize > GinMaxItemSize) {
    if (errorTooBig) {
      throw ereport(21, $c, 107, 'GinFormTuple')(errcode(261), errmsg("index row size %zu exceeds maximum %zu for index \"%s\"", newsize, 2712, ginstate.index.rd_rel.relname.data));
    }
    pfree(itup);
    return null;
  }
  // Resize tuple if needed
  if (newsize !== IndexTupleSize(itup)) {
    itup = reallocOf(itup, IndexTupleData, newsize);
    // PostgreSQL 9.3 and earlier did not clear this new space, so we
    // might find uninitialized padding when reading tuples from disk.
    memset(itup.$add(IndexTupleSize(itup)), 0, newsize - IndexTupleSize(itup));
    // set new size in tuple header
    itup.t_info &= ~INDEX_SIZE_MASK;
    itup.t_info |= newsize;
  }
  // Copy in the posting list, if provided
  if (data) {
    const ptr: Ptr = itup.$add(ItemPointerGetBlockNumberNoCheck(itup) & 2147483647);
    copyAs(ptr, "mem", data, "any", dataSize);
  }
  // Insert category byte, if needed
  if (category !== GIN_CAT_NORM_KEY) {
    itup.$add(IndexInfoFindDataOffset(itup.t_info) + (ginstate.oneCol ? 0 : 2)).$put(0, category);
  }
  return itup;
}

/**
 * Read item pointers from leaf entry tuple.
 *
 * Returns a palloc'd array of ItemPointers. The number of items is returned
 * in *nitems.
 */
export function ginReadTuple(ginstate: GinState, attnum: OffsetNumber, itup: IndexTupleData, nitems: Arr<number>): ItemPointerData {
  const ptr: any = itup.$add(ItemPointerGetBlockNumberNoCheck(itup) & 2147483647);
  const nipd: number = ItemPointerGetOffsetNumberNoCheck(itup);
  let ipd: ItemPointerData = null;
  const ndecoded = [0];
  if ((ItemPointerGetBlockNumberNoCheck(itup) & 2147483648) >>> 0 !== 0) {
    if (nipd > 0) {
      ipd = ginPostingListDecode(GinPostingList.of(ptr), ndecoded);
      if (nipd !== ndecoded[0]) {
        throw elog(21, $c, 176, 'ginReadTuple')("number of items mismatch in GIN entry tuple, %d in tuple header, %d decoded", nipd, ndecoded[0]);
      }
    } else {
      ipd = ItemPointerData.palloc(0);
    }
  } else {
    ipd = ItemPointerData.palloc(sizeof(ItemPointerData) * nipd);
    copyAs(ipd, "mem", ptr, "any", sizeof(ItemPointerData) * nipd);
  }
  nitems[0] = nipd;
  return ipd;
}

/**
 * Form a non-leaf entry tuple by copying the key data from the given tuple,
 * which can be either a leaf or non-leaf entry tuple.
 *
 * Any posting list in the source tuple is not copied.  The specified child
 * block number is inserted into t_tid.
 */
export function GinFormInteriorTuple(itup: IndexTupleData, page: Ptr, childblk: BlockNumber): IndexTupleData {
  let nitup: IndexTupleData = null;
  if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0 && ItemPointerGetOffsetNumberNoCheck(itup) !== 0xffff) {
    // Tuple contains a posting list, just copy stuff before that
    let origsize: number = ItemPointerGetBlockNumberNoCheck(itup) & 2147483647;
    origsize = alignDown(origsize + 7, 8) >>> 0;
    nitup = IndexTupleData.palloc(origsize);
    memcpy(nitup, itup, origsize);
    // ... be sure to fix the size header field ...
    nitup.t_info &= ~INDEX_SIZE_MASK;
    nitup.t_info |= origsize;
  } else {
    // Copy the tuple as-is
    nitup = IndexTupleData.palloc(IndexTupleSize(itup));
    memcpy(nitup, itup, IndexTupleSize(itup));
  }
  // Now insert the correct downlink
  ItemPointerSet(nitup, childblk, 0);
  return nitup;
}

/**
 * Entry tree is a "static", ie tuple never deletes from it,
 * so we don't use right bound, we use rightmost key instead.
 */
export function getRightMostTuple(page: Ptr): IndexTupleData {
  const maxoff: OffsetNumber = PageGetMaxOffsetNumber(page);
  return IndexTupleData.of(PageGetItem(page, PageGetItemId(page, maxoff)));
}

export function entryIsMoveRight(btree: GinBtreeData, page: Ptr): boolean {
  let itup: IndexTupleData = null;
  let attnum: OffsetNumber = 0;
  let key: Datum = 0;
  const category = byteBox(0);
  if (GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink === 0xffffffff) {
    return false;
  }
  itup = getRightMostTuple(page);
  attnum = gintuple_get_attrnum(btree.ginstate, itup);
  key = gintuple_get_key(btree.ginstate, itup, category);
  if (ginCompareAttEntries(btree.ginstate, btree.entryAttnum, btree.entryKey, btree.entryCategory, attnum, key, category.$m.i8[category.$o]) > 0) {
    return true;
  }
  return false;
}

/**
 * Find correct tuple in non-leaf page. It supposed that
 * page correctly chosen and searching value SHOULD be on page
 */
export function entryLocateEntry(btree: GinBtreeData, stack: GinBtreeStack): BlockNumber {
  let low: OffsetNumber = 0;
  let high: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let itup: IndexTupleData = null;
  let result: number = 0;
  const page: Ptr = BufferGetPage(stack.buffer);
  if (btree.fullScan) {
    stack.off = FirstOffsetNumber;
    stack.predictNumber = Math.imul(stack.predictNumber, PageGetMaxOffsetNumber(page)) >>> 0;
    return btree.getLeftMostChild(btree, page);
  }
  low = FirstOffsetNumber;
  maxoff = high = PageGetMaxOffsetNumber(page);
  high++;
  while (high > low) {
    const mid: OffsetNumber = low + Math.trunc((high - low) / 2) & 0xffff;
    if (mid === maxoff && GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink === 0xffffffff) {
      // Right infinity
      result = -1;
    } else {
      let attnum: OffsetNumber = 0;
      let key: Datum = 0;
      const category = byteBox(0);
      itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, mid)));
      attnum = gintuple_get_attrnum(btree.ginstate, itup);
      key = gintuple_get_key(btree.ginstate, itup, category);
      result = ginCompareAttEntries(btree.ginstate, btree.entryAttnum, btree.entryKey, btree.entryCategory, attnum, key, category.$m.i8[category.$o]);
    }
    if (result === 0) {
      stack.off = mid;
      return ItemPointerGetBlockNumberNoCheck(itup);
    } else if (result > 0) {
      low = mid + 1 & 0xffff;
    } else {
      high = mid;
    }
  }
  stack.off = high;
  itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, high)));
  return ItemPointerGetBlockNumberNoCheck(itup);
}

/**
 * Searches correct position for value on leaf page.
 * Page should be correctly chosen.
 * Returns true if value found on page.
 */
export function entryLocateLeafEntry(btree: GinBtreeData, stack: GinBtreeStack): boolean {
  const page: Ptr = BufferGetPage(stack.buffer);
  let low: OffsetNumber = 0;
  let high: OffsetNumber = 0;
  if (btree.fullScan) {
    stack.off = FirstOffsetNumber;
    return true;
  }
  low = FirstOffsetNumber;
  high = PageGetMaxOffsetNumber(page);
  if (high < low) {
    stack.off = FirstOffsetNumber;
    return false;
  }
  high++;
  while (high > low) {
    const mid: OffsetNumber = low + Math.trunc((high - low) / 2) & 0xffff;
    let itup: IndexTupleData = null;
    let attnum: OffsetNumber = 0;
    let key: Datum = 0;
    const category = byteBox(0);
    let result: number = 0;
    itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, mid)));
    attnum = gintuple_get_attrnum(btree.ginstate, itup);
    key = gintuple_get_key(btree.ginstate, itup, category);
    result = ginCompareAttEntries(btree.ginstate, btree.entryAttnum, btree.entryKey, btree.entryCategory, attnum, key, category.$m.i8[category.$o]);
    if (result === 0) {
      stack.off = mid;
      return true;
    } else if (result > 0) {
      low = mid + 1 & 0xffff;
    } else {
      high = mid;
    }
  }
  stack.off = high;
  return false;
}

export function entryFindChildPtr(btree: GinBtreeData, page: Ptr, blkno: BlockNumber, storedOff: OffsetNumber): OffsetNumber {
  let i: OffsetNumber = 0;
  let maxoff: OffsetNumber = PageGetMaxOffsetNumber(page);
  let itup: IndexTupleData = null;
  // if page isn't changed, we returns storedOff
  if (storedOff >= FirstOffsetNumber && storedOff <= maxoff) {
    itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, storedOff)));
    if (ItemPointerGetBlockNumberNoCheck(itup) === blkno) {
      return storedOff;
    }
    // we hope, that needed pointer goes to right. It's true if there
    // wasn't a deletion
    for (i = storedOff + 1 & 0xffff; i <= maxoff; i++) {
      itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, i)));
      if (ItemPointerGetBlockNumberNoCheck(itup) === blkno) {
        return i;
      }
    }
    maxoff = storedOff - 1 & 0xffff;
  }
  // last chance
  for (i = FirstOffsetNumber; i <= maxoff; i++) {
    itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, i)));
    if (ItemPointerGetBlockNumberNoCheck(itup) === blkno) {
      return i;
    }
  }
  return InvalidOffsetNumber;
}

export function entryGetLeftMostPage(btree: GinBtreeData, page: Ptr): BlockNumber {
  let itup: IndexTupleData = null;
  itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, FirstOffsetNumber)));
  return ItemPointerGetBlockNumberNoCheck(itup);
}

export function entryIsEnoughSpace(btree: GinBtreeData, buf: Buffer, off: OffsetNumber, insertData: GinBtreeEntryInsertData): boolean {
  let releasedsz: number = 0;
  let addedsz: number = 0;
  const page: Ptr = BufferGetPage(buf);
  if (insertData.isDelete) {
    const itup: IndexTupleData = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, off)));
    releasedsz = alignDown(IndexTupleSize(itup) + 7, 8) + ItemIdData.$size;
  }
  addedsz = alignDown(IndexTupleSize(insertData.entry) + 7, 8) + ItemIdData.$size;
  if (PageGetFreeSpace(page) + releasedsz >= addedsz) {
    return true;
  }
  return false;
}

/**
 * Delete tuple on leaf page if tuples existed and we
 * should update it, update old child blkno to new right page
 * if child split occurred
 */
export function entryPreparePage(btree: GinBtreeData, page: Ptr, off: OffsetNumber, insertData: GinBtreeEntryInsertData, updateblkno: BlockNumber): void {
  if (insertData.isDelete) {
    PageIndexTupleDelete(page, off);
  }
  if (!((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0) && updateblkno !== InvalidBlockNumber) {
    const itup: IndexTupleData = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, off)));
    ItemPointerSet(itup, updateblkno, 0);
  }
}

/**
 * Prepare to insert data on an entry page.
 *
 * If it will fit, return GPTP_INSERT after doing whatever setup is needed
 * before we enter the insertion critical section.  *ptp_workspace can be
 * set to pass information along to the execPlaceToPage function.
 *
 * If it won't fit, perform a page split and return two temporary page
 * images into *newlpage and *newrpage, with result GPTP_SPLIT.
 *
 * In neither case should the given page buffer be modified here.
 *
 * Note: on insertion to an internal node, in addition to inserting the given
 * item, the downlink of the existing item at stack->off will be updated to
 * point to updateblkno.
 */
export function entryBeginPlaceToPage(btree: GinBtreeData, buf: Buffer, stack: GinBtreeStack, insertPayload: any, updateblkno: BlockNumber, ptp_workspace: Arr<any>, newlpage: Arr<Ptr>, newrpage: Arr<Ptr>): GinPlaceToPageRC {
  const insertData: GinBtreeEntryInsertData = insertPayload;
  const off: OffsetNumber = stack.off;
  // If it doesn't fit, deal with split case
  if (!entryIsEnoughSpace(btree, buf, off, insertData)) {
    entrySplitPage(btree, buf, stack, insertData, updateblkno, newlpage, newrpage);
    return GPTP_SPLIT;
  }
  // Else, we're ready to proceed with insertion
  return GPTP_INSERT;
}

/**
 * Perform data insertion after beginPlaceToPage has decided it will fit.
 *
 * This is invoked within a critical section, and XLOG record creation (if
 * needed) is already started.  The target buffer is registered in slot 0.
 */
let entryExecPlaceToPage$data: ginxlogInsertEntry = ginxlogInsertEntry.alloc();

export function entryExecPlaceToPage(btree: GinBtreeData, buf: Buffer, stack: GinBtreeStack, insertPayload: any, updateblkno: BlockNumber, ptp_workspace: any): void {
  const insertData: GinBtreeEntryInsertData = insertPayload;
  const page: Ptr = BufferGetPage(buf);
  const off: OffsetNumber = stack.off;
  let placed: OffsetNumber = 0;
  entryPreparePage(btree, page, off, insertData, updateblkno);
  placed = PageAddItemExtended(page, insertData.entry, IndexTupleSize(insertData.entry), off, 0);
  if (placed !== off) {
    throw elog(21, $c, 570, 'entryExecPlaceToPage')("failed to add item to index page in \"%s\"", btree.index.rd_rel.relname.data);
  }
  MarkBufferDirty(buf);
  if (btree.index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || btree.index.rd_createSubid === 0 && btree.index.rd_firstRelfilelocatorSubid === 0) && !btree.isBuild) {
    // This must be static, because it has to survive until XLogInsert,
    // and we can't palloc here.  Ugly, but the XLogInsert infrastructure
    // isn't reentrant anyway.
    entryExecPlaceToPage$data.isDelete = insertData.isDelete;
    entryExecPlaceToPage$data.offset = off;
    XLogRegisterBuffer(0, buf, REGBUF_STANDARD);
    XLogRegisterBufData(0, entryExecPlaceToPage$data, 4 /* tuple */);
    XLogRegisterBufData(0, insertData.entry, IndexTupleSize(insertData.entry) >>> 0);
  }
}

/**
 * Split entry page and insert new data.
 *
 * Returns new temp pages to *newlpage and *newrpage.
 * The original buffer is left untouched.
 */
export function entrySplitPage(btree: GinBtreeData, origbuf: Buffer, stack: GinBtreeStack, insertData: GinBtreeEntryInsertData, updateblkno: BlockNumber, newlpage: Arr<Ptr>, newrpage: Arr<Ptr>): void {
  let $tmp: Ptr;
  const off: OffsetNumber = stack.off;
  let i: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let separator: OffsetNumber = InvalidOffsetNumber;
  let totalsize: number = 0;
  let lsize: number = 0;
  let size: number = 0;
  let ptr$: Mem = null, ptr = 0;
  let itup: IndexTupleData = null;
  let page: Ptr = null;
  const lpage: Ptr = PageGetTempPageCopy(BufferGetPage(origbuf));
  const rpage: Ptr = PageGetTempPageCopy(BufferGetPage(origbuf));
  const pageSize: number = PageGetPageSize(lpage);
  // could need 2 pages' worth of tuples
  entryPreparePage(btree, lpage, off, insertData, updateblkno);
  // First, append all the existing tuples and the new tuple we're inserting
  // one after another in a temporary workspace.
  maxoff = PageGetMaxOffsetNumber(lpage);
  const tupstore = PGAlignedBlock.array(2);
  ptr$ = memOf($tmp = tupstore.data), ptr = offOf($tmp);
  for (i = FirstOffsetNumber; i <= maxoff; i++) {
    if (i === off) {
      size = alignDown(IndexTupleSize(insertData.entry) + 7, 8);
      memcpy(ptrTo(ptr$, ptr), insertData.entry, size);
      ptr += size;
      totalsize += size + ItemIdData.$size;
    }
    itup = IndexTupleData.of(PageGetItem(lpage, PageGetItemId(lpage, i)));
    size = alignDown(IndexTupleSize(itup) + 7, 8);
    memcpy(ptrTo(ptr$, ptr), itup, size);
    ptr += size;
    totalsize += size + ItemIdData.$size;
  }
  if (off === maxoff + 1) {
    size = alignDown(IndexTupleSize(insertData.entry) + 7, 8);
    memcpy(ptrTo(ptr$, ptr), insertData.entry, size);
    ptr += size;
    totalsize += size + ItemIdData.$size;
  }
  // Initialize the left and right pages, and copy all the tuples back to
  // them.
  GinInitPage(rpage, GinPageOpaqueData.of((PageValidateSpecialPointer(lpage), lpage.$add(PageHeaderData.of(lpage).pd_special))).flags, pageSize);
  GinInitPage(lpage, GinPageOpaqueData.of((PageValidateSpecialPointer(rpage), rpage.$add(PageHeaderData.of(rpage).pd_special))).flags, pageSize);
  ptr$ = memOf($tmp = tupstore.data), ptr = offOf($tmp);
  maxoff++;
  lsize = 0;
  page = lpage;
  for (i = FirstOffsetNumber; i <= maxoff; i++) {
    itup = IndexTupleData.of(ptrTo(ptr$, ptr));
    // Decide where to split.  We try to equalize the pages' total data
    // size, not number of tuples.
    if (lsize > Math.trunc(totalsize / 2)) {
      if (separator === InvalidOffsetNumber) {
        separator = i - 1 & 0xffff;
      }
      page = rpage;
    } else {
      lsize += alignDown(IndexTupleSize(itup) + 7, 8) + ItemIdData.$size;
    }
    if (PageAddItemExtended(page, itup, IndexTupleSize(itup), 0, 0) === InvalidOffsetNumber) {
      throw elog(21, $c, 688, 'entrySplitPage')("failed to add item to index page in \"%s\"", btree.index.rd_rel.relname.data);
    }
    ptr += alignDown(IndexTupleSize(itup) + 7, 8);
  }
  // return temp pages to caller
  newlpage[0] = lpage;
  newrpage[0] = rpage;
}

/** Construct insertion payload for inserting the downlink for given buffer. */
export function entryPrepareDownlink(btree: GinBtreeData, lbuf: Buffer): any {
  let insertData: GinBtreeEntryInsertData = null;
  const lpage: Ptr = BufferGetPage(lbuf);
  const lblkno: BlockNumber = BufferGetBlockNumber(lbuf);
  let itup: IndexTupleData = null;
  itup = getRightMostTuple(lpage);
  insertData = new GinBtreeEntryInsertData();
  insertData.entry = GinFormInteriorTuple(itup, lpage, lblkno);
  insertData.isDelete = false;
  return insertData;
}

/**
 * Fills new root by rightest values from child.
 * Also called from ginxlog, should not use btree
 */
export function ginEntryFillRoot(btree: GinBtreeData, root: Ptr, lblkno: BlockNumber, lpage: Ptr, rblkno: BlockNumber, rpage: Ptr): void {
  let itup: IndexTupleData = null;
  itup = GinFormInteriorTuple(getRightMostTuple(lpage), lpage, lblkno);
  if (PageAddItemExtended(root, itup, IndexTupleSize(itup), 0, 0) === InvalidOffsetNumber) {
    throw elog(21, $c, 731, 'ginEntryFillRoot')("failed to add item to index root page");
  }
  pfree(itup);
  itup = GinFormInteriorTuple(getRightMostTuple(rpage), rpage, rblkno);
  if (PageAddItemExtended(root, itup, IndexTupleSize(itup), 0, 0) === InvalidOffsetNumber) {
    throw elog(21, $c, 736, 'ginEntryFillRoot')("failed to add item to index root page");
  }
  pfree(itup);
}

/**
 * Set up GinBtree for entry page access
 *
 * Note: during WAL recovery, there may be no valid data in ginstate
 * other than a faked-up Relation pointer; the key datum is bogus too.
 */
export function ginPrepareEntryScan(btree: GinBtreeData, attnum: OffsetNumber, key: Datum, category: GinNullCategory, ginstate: GinState): void {
  btree.$zero();
  btree.index = ginstate.index;
  btree.rootBlkno = GIN_ROOT_BLKNO;
  btree.ginstate = ginstate;
  btree.findChildPage = entryLocateEntry;
  btree.getLeftMostChild = entryGetLeftMostPage;
  btree.isMoveRight = entryIsMoveRight;
  btree.findItem = entryLocateLeafEntry;
  btree.findChildPtr = entryFindChildPtr;
  btree.beginPlaceToPage = entryBeginPlaceToPage;
  btree.execPlaceToPage = entryExecPlaceToPage;
  btree.fillRoot = ginEntryFillRoot;
  btree.prepareDownlink = entryPrepareDownlink;
  btree.isData = false;
  btree.fullScan = false;
  btree.isBuild = false;
  btree.entryAttnum = attnum;
  btree.entryKey = key;
  btree.entryCategory = category;
}

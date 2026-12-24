// ginfast.c
//   Fast insert routines for the Postgres inverted index access method.
//   Pending entries are stored in linear list of pages.  Later on
//   (typically during VACUUM), ginInsertCleanup() will be invoked to
//   transfer pending entries into the regular index structure.  This
//   wins because bulk insertion is much more efficient than retail.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/gin/ginfast.c
import { ginBeginBAScan, ginGetBAEntry, ginInitBA, ginInsertBAEntries } from './ginbulk.ts';
import { GinFormTuple } from './ginentrypage.ts';
import { ginEntryInsert } from './gininsert.ts';
import { GinInitBuffer, GinNewBuffer, ginExtractEntries, gintuple_get_attrnum, gintuple_get_key, initGinState } from './ginutil.ts';
import { index_close, index_open } from '../index/indexam.ts';
import { RecoveryInProgress, wal_level } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogEnsureRecordSpace, XLogInsert, XLogRegisterBufData, XLogRegisterBuffer, XLogRegisterData } from '../transam/xloginsert.ts';
import { aclcheck_error, object_ownercheck } from '../../catalog/aclchk.ts';
import { vacuum_delay_point } from '../../commands/vacuum.ts';
import { autovacuum_work_mem } from '../../postmaster/autovacuum.ts';
import { BufferGetBlockNumber, MarkBufferDirty, ReadBuffer, ReleaseBuffer, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { IndexFreeSpaceMapVacuum, RecordFreeIndexPage } from '../../storage/freespace/indexfsm.ts';
import { ConditionalLockPage, LockPage, UnlockPage } from '../../storage/lmgr/lmgr.ts';
import { CheckForSerializableConflictIn } from '../../storage/lmgr/predicate.ts';
import { PageAddItemExtended, PageGetExactFreeSpace } from '../../storage/page/bufpage.ts';
import { ItemPointerEquals } from '../../storage/page/itemptr.ts';
import { errcode, errhint, errmsg } from '../../utils/error/elog.ts';
import { CritSectionCount, maintenance_work_mem, set_CritSectionCount, work_mem } from '../../utils/init/globals.ts';
import { GetUserId, MyBackendType } from '../../utils/init/miscinit.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { IndexBulkDeleteResult } from '../../../include/access/genam.ts';
import { BuildAccumulator, GIN_EXCLUSIVE, GIN_SHARE, GIN_UNLOCK, GinOptions, GinState } from '../../../include/access/gin_private.ts';
import { GIN_DELETED, GIN_LIST, GIN_METAPAGE_BLKNO, GinListPageSize, GinMetaPageData, GinPageOpaqueData } from '../../../include/access/ginblock.ts';
import { GIN_NDELETE_AT_ONCE, XLOG_GIN_DELETE_LISTPAGE, XLOG_GIN_INSERT_LISTPAGE, XLOG_GIN_UPDATE_META_PAGE, ginxlogDeleteListPages, ginxlogInsertListPage, ginxlogUpdateMeta } from '../../../include/access/ginxlog.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { RM_GIN_ID } from '../../../include/access/rmgr.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { REGBUF_STANDARD, REGBUF_WILL_INIT } from '../../../include/access/xloginsert.ts';
import { PGAlignedBlock } from '../../../include/c.ts';
import { GIN_AM_OID } from '../../../include/catalog/pg_am_d.ts';
import { RELKIND_INDEX, RelationRelationId } from '../../../include/catalog/pg_class_d.ts';
import { B_AUTOVAC_WORKER } from '../../../include/miscadmin.ts';
import { OBJECT_INDEX } from '../../../include/nodes/parsenodes.ts';
import { pg_nextpower2_32 } from '../../../include/port/pg_bitutils.inline.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BufferGetPage, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetContents, PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageIsEmpty, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerIsValid, ItemPointerSetInvalid } from '../../../include/storage/itemptr.inline.ts';
import { ExclusiveLock, RowExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { ACLCHECK_NOT_OWNER } from '../../../include/utils/acl.ts';
import { MaxAllocSize } from '../../../include/utils/memutils.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, alignDown, byteBox, elemAt, memOf, memcpy, memset, newArray, offOf, ptrTo, reallocArr, setPlain, sizeof, subArr } from '../../../runtime/c.ts';
import { DatumGetObjectId, Int64GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal, palloc, palloc_mul, repalloc_mul } from '../../../runtime/memory.ts';
import type { GinTupleCollector } from '../../../include/access/gin_private.ts';
import type { GinNullCategory } from '../../../include/access/ginblock.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const GIN_PAGE_FREESIZE = 8160;

export class KeyArray extends Struct {
  /** expansible array */
  keys: Arr<Datum> = null;
  /** another expansible array */
  categories: Ptr = null;
  /** current number of valid entries */
  nvalues: number = 0;
  /** allocated size of arrays */
  maxvalues: number = 0;
  $copy(s: any): void { this.keys = s.keys; this.categories = s.categories; this.nvalues = s.nvalues; this.maxvalues = s.maxvalues; }
  $clear(): void { this.keys = null; this.categories = null; this.nvalues = 0; this.maxvalues = 0; }
  static at(p: KeyArray, i: number): KeyArray { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["keys", 0, "ptr", 0], ["categories", 8, "ptr", 0], ["nvalues", 16, "i32", 0], ["maxvalues", 20, "i32", 0]];
}

/** For error reports. */
const $c = 'ginfast.c';

// GUC parameter
export let gin_pending_list_limit: number = 0;
export function set_gin_pending_list_limit(v: number): number { return (gin_pending_list_limit = v); }

// expansible array

// another expansible array

// current number of valid entries

// allocated size of arrays

/**
 * Build a pending-list page from the given array of tuples, and write it out.
 *
 * Returns amount of free space left on the page.
 */
export function writeListPage(index: RelationData, buffer: Buffer, tuples: Arr<IndexTupleData>, ntuples: number, rightlink: BlockNumber): number {
  let $tmp: Ptr;
  const page: Ptr = BufferGetPage(buffer);
  let i: number = 0;
  let freesize: number = 0;
  let size: number = 0;
  let l: OffsetNumber = 0;
  let off: OffsetNumber = 0;
  let ptr$: Mem = null, ptr = 0;
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  GinInitBuffer(buffer, GIN_LIST);
  off = FirstOffsetNumber;
  const workspace = PGAlignedBlock.alloc();
  ptr$ = memOf($tmp = workspace.data), ptr = offOf($tmp);
  for (i = 0; i < ntuples; i++) {
    const this_size: number = IndexTupleSize(tuples[i]) | 0;
    memcpy(ptrTo(ptr$, ptr), tuples[i], this_size);
    ptr += this_size;
    size += this_size;
    l = PageAddItemExtended(page, tuples[i], this_size, off, 0);
    if (l === InvalidOffsetNumber) {
      throw elog(21, $c, 89, 'writeListPage')("failed to add item to index page in \"%s\"", index.rd_rel.relname.data);
    }
    off++;
  } // else we overran workspace
  GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink = rightlink;
  // tail page may contain only whole row(s) or final part of row placed on
  // previous pages (a "row" here meaning all the index tuples generated for
  // one heap tuple)
  if (rightlink === InvalidBlockNumber) {
    GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags |= 32;
    GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff = 1;
  } else {
    GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff = 0;
  }
  MarkBufferDirty(buffer);
  if (index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0)) {
    let recptr: XLogRecPtr = 0;
    const data = ginxlogInsertListPage.alloc();
    data.rightlink = rightlink;
    data.ntuples = ntuples;
    XLogBeginInsert();
    XLogRegisterData(data, ginxlogInsertListPage.$size);
    XLogRegisterBuffer(0, buffer, REGBUF_WILL_INIT);
    XLogRegisterBufData(0, workspace.data, size >>> 0);
    recptr = XLogInsert(RM_GIN_ID, XLOG_GIN_INSERT_LISTPAGE);
    PageSetLSN(page, recptr);
  }
  // get free space before releasing buffer
  freesize = PageGetExactFreeSpace(page) | 0;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  UnlockReleaseBuffer(buffer);
  return freesize;
}

export function makeSublist(index: RelationData, tuples: Arr<IndexTupleData>, ntuples: number, res: GinMetaPageData): void {
  let curBuffer: Buffer = InvalidBuffer;
  let prevBuffer: Buffer = InvalidBuffer;
  let i: number = 0;
  let size: number = 0;
  let tupsize: number = 0;
  let startTuple: number = 0;
  // Split tuples into pages
  for (i = 0; i < ntuples; i++) {
    if (curBuffer === InvalidBuffer) {
      curBuffer = GinNewBuffer(index);
      if (prevBuffer !== InvalidBuffer) {
        res.nPendingPages = (res.nPendingPages + 1) >>> 0;
        writeListPage(index, prevBuffer, subArr(tuples, startTuple), i - startTuple, BufferGetBlockNumber(curBuffer));
      } else {
        res.head = BufferGetBlockNumber(curBuffer);
      }
      prevBuffer = curBuffer;
      startTuple = i;
      size = 0;
    }
    tupsize = alignDown(IndexTupleSize(tuples[i]) + 7, 8) + ItemIdData.$size | 0;
    if (size + tupsize > GinListPageSize) {
      // won't fit, force a new page and reprocess
      i--;
      curBuffer = InvalidBuffer;
    } else {
      size += tupsize;
    }
  }
  // Write last page
  res.tail = BufferGetBlockNumber(curBuffer);
  res.tailFreeSize = writeListPage(index, curBuffer, subArr(tuples, startTuple), ntuples - startTuple, InvalidBlockNumber) >>> 0;
  res.nPendingPages = (res.nPendingPages + 1) >>> 0;
  // that was only one heap tuple
  res.nPendingHeapTuples = 1n;
}

/**
 * Write the index tuples contained in *collector into the index's
 * pending list.
 *
 * Function guarantees that all these tuples will be inserted consecutively,
 * preserving order
 */
export function ginHeapTupleFastInsert(ginstate: GinState, collector: GinTupleCollector): void {
  let $tmp: Ptr;
  const index: RelationData = ginstate.index;
  let metabuffer: Buffer = 0;
  let metapage: Ptr = null;
  let metadata: GinMetaPageData = null;
  let buffer: Buffer = InvalidBuffer;
  let page: Ptr = null;
  let separateList: boolean = false;
  let needCleanup: boolean = false;
  let cleanupSize: number = 0;
  let needWal: boolean = false;
  if (collector.ntuples === 0) {
    return;
  }
  needWal = index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0);
  const data = ginxlogUpdateMeta.alloc();
  setPlain(data, index.rd_locator, 12);
  data.ntuples = 0;
  data.newRightlink = data.prevTail = InvalidBlockNumber;
  metabuffer = ReadBuffer(index, GIN_METAPAGE_BLKNO);
  metapage = BufferGetPage(metabuffer);
  // An insertion to the pending list could logically belong anywhere in the
  // tree, so it conflicts with all serializable scans.  All scans acquire a
  // predicate lock on the metabuffer to represent that.  Therefore we'll
  // check for conflicts in, but not until we have the page locked and are
  // ready to modify the page.
  if (collector.sumsize + collector.ntuples * ItemIdData.$size > GinListPageSize) {
    // Total size is greater than one page => make sublist
    separateList = true;
  } else {
    LockBuffer(metabuffer, GIN_EXCLUSIVE);
    metadata = GinMetaPageData.of(PageGetContents(metapage));
    if (metadata.head === InvalidBlockNumber || collector.sumsize + collector.ntuples * ItemIdData.$size > metadata.tailFreeSize) {
      // Pending list is empty or total size is greater than freespace
      // on tail page => make sublist
      //
      // We unlock metabuffer to keep high concurrency
      separateList = true;
      LockBuffer(metabuffer, GIN_UNLOCK);
    }
  }
  if (separateList) {
    // We should make sublist separately and append it to the tail
    const sublist = GinMetaPageData.alloc();
    memset(sublist, 0, GinMetaPageData.$size);
    makeSublist(index, collector.tuples, collector.ntuples | 0, sublist);
    // metapage was unlocked, see above
    LockBuffer(metabuffer, GIN_EXCLUSIVE);
    metadata = GinMetaPageData.of(PageGetContents(metapage));
    CheckForSerializableConflictIn(index, null, GIN_METAPAGE_BLKNO);
    if (metadata.head === InvalidBlockNumber) {
      // Main list is empty, so just insert sublist as main list
      set_CritSectionCount((CritSectionCount + 1) >>> 0);
      metadata.head = sublist.head;
      metadata.tail = sublist.tail;
      metadata.tailFreeSize = sublist.tailFreeSize;
      metadata.nPendingPages = sublist.nPendingPages;
      metadata.nPendingHeapTuples = sublist.nPendingHeapTuples;
      if (needWal) {
        XLogBeginInsert();
      }
    } else {
      // Merge lists
      data.prevTail = metadata.tail;
      data.newRightlink = sublist.head;
      buffer = ReadBuffer(index, metadata.tail);
      LockBuffer(buffer, GIN_EXCLUSIVE);
      page = BufferGetPage(buffer);
      set_CritSectionCount((CritSectionCount + 1) >>> 0);
      GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink = sublist.head;
      MarkBufferDirty(buffer);
      metadata.tail = sublist.tail;
      metadata.tailFreeSize = sublist.tailFreeSize;
      metadata.nPendingPages = (metadata.nPendingPages + sublist.nPendingPages) >>> 0;
      metadata.nPendingHeapTuples = BigInt.asIntN(64, metadata.nPendingHeapTuples + sublist.nPendingHeapTuples);
      if (needWal) {
        XLogBeginInsert();
        XLogRegisterBuffer(1, buffer, REGBUF_STANDARD);
      }
    }
  } else {
    // Insert into tail page.  Metapage is already locked
    let l: OffsetNumber = 0;
    let off: OffsetNumber = 0;
    let i: number = 0;
    let tupsize: number = 0;
    let ptr$: Mem = null, ptr = 0;
    let collectordata: Ptr = null;
    CheckForSerializableConflictIn(index, null, GIN_METAPAGE_BLKNO);
    buffer = ReadBuffer(index, metadata.tail);
    LockBuffer(buffer, GIN_EXCLUSIVE);
    page = BufferGetPage(buffer);
    off = (PageIsEmpty(page) ? FirstOffsetNumber : 1 + PageGetMaxOffsetNumber(page) & 0xffff) & 0xffff;
    collectordata = (ptr$ = memOf($tmp = palloc(collector.sumsize)), ptr = offOf($tmp), $tmp);
    data.ntuples = collector.ntuples | 0;
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    if (needWal) {
      XLogBeginInsert();
    }
    // Increase counter of heap tuples
    GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff++;
    metadata.nPendingHeapTuples++;
    for (i = 0; i >>> 0 < collector.ntuples; i++) {
      tupsize = IndexTupleSize(collector.tuples[i]) | 0;
      l = PageAddItemExtended(page, collector.tuples[i], tupsize, off, 0);
      if (l === InvalidOffsetNumber) {
        throw elog(21, $c, 390, 'ginHeapTupleFastInsert')("failed to add item to index page in \"%s\"", index.rd_rel.relname.data);
      }
      memcpy(ptrTo(ptr$, ptr), collector.tuples[i], tupsize);
      ptr += tupsize;
      off++;
    }
    MarkBufferDirty(buffer);
    if (needWal) {
      XLogRegisterBuffer(1, buffer, REGBUF_STANDARD);
      XLogRegisterBufData(1, collectordata, collector.sumsize);
    }
    metadata.tailFreeSize = PageGetExactFreeSpace(page) >>> 0;
  }
  // Set pd_lower just past the end of the metadata.  This is essential,
  // because without doing so, metadata will be lost if xlog.c compresses
  // the page.  (We must do this here because pre-v11 versions of PG did not
  // set the metapage's pd_lower correctly, so a pg_upgraded index might
  // contain the wrong value.)
  PageHeaderData.of(metapage).pd_lower = metadata.$add(GinMetaPageData.$size).$o - metapage.$o & 0xffff;
  // Write metabuffer, make xlog entry
  MarkBufferDirty(metabuffer);
  if (needWal) {
    let recptr: XLogRecPtr = 0;
    memcpy(data.metadata, metadata, GinMetaPageData.$size);
    XLogRegisterBuffer(0, metabuffer, REGBUF_WILL_INIT | REGBUF_STANDARD);
    XLogRegisterData(data, sizeof(ginxlogUpdateMeta));
    recptr = XLogInsert(RM_GIN_ID, XLOG_GIN_UPDATE_META_PAGE);
    PageSetLSN(metapage, recptr);
    if (buffer !== InvalidBuffer) {
      PageSetLSN(page, recptr);
    }
  }
  if (buffer !== InvalidBuffer) {
    UnlockReleaseBuffer(buffer);
  }
  // Force pending list cleanup when it becomes too long. And,
  // ginInsertCleanup could take significant amount of time, so we prefer to
  // call it when it can do all the work in a single collection cycle. In
  // non-vacuum mode, it shouldn't require maintenance_work_mem, so fire it
  // while pending list is still small enough to fit into
  // gin_pending_list_limit.
  //
  // ginInsertCleanup() should not be called inside our CRIT_SECTION.
  cleanupSize = index.rd_options !== null && GinOptions.of(index.rd_options).pendingListCleanupSize !== -1 ? GinOptions.of(index.rd_options).pendingListCleanupSize : gin_pending_list_limit;
  if (metadata.nPendingPages * GIN_PAGE_FREESIZE > cleanupSize * 1024) {
    needCleanup = true;
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  UnlockReleaseBuffer(metabuffer);
  // Since it could contend with concurrent cleanup process we cleanup
  // pending list not forcibly.
  if (needCleanup) {
    ginInsertCleanup(ginstate, false, true, false, null);
  }
}

/**
 * Create temporary index tuples for a single indexable item (one index column
 * for the heap tuple specified by ht_ctid), and append them to the array
 * in *collector.  They will subsequently be written out using
 * ginHeapTupleFastInsert.  Note that to guarantee consistent state, all
 * temp tuples for a given heap tuple must be written in one call to
 * ginHeapTupleFastInsert.
 */
export function ginHeapTupleFastCollect(ginstate: GinState, collector: GinTupleCollector, attnum: OffsetNumber, value: Datum, isNull: boolean, ht_ctid: ItemPointerData): void {
  let entries: Arr<Datum> = null;
  const categories = [null] as Arr<Ptr>;
  let i: number = 0;
  const nentries = [0];
  // Extract the key values that need to be inserted in the index
  entries = ginExtractEntries(ginstate, attnum, value, isNull, nentries, categories);
  // Protect against integer overflow in allocation calculations
  if (nentries[0] < 0 || (collector.ntuples + (nentries[0] >>> 0)) >>> 0 > Math.trunc(MaxAllocSize / 8)) {
    throw elog(21, $c, 504, 'ginHeapTupleFastCollect')("too many entries for GIN index");
  }
  // Allocate/reallocate memory for storing collected tuples
  if (collector.tuples === null) {
    // Determine the number of elements to allocate in the tuples array
    // initially.  Make it a power of 2 to avoid wasting memory when
    // resizing (since palloc likes powers of 2).
    collector.lentuples = pg_nextpower2_32((16 > nentries[0] ? 16 : nentries[0]) >>> 0);
    collector.tuples = newArray(collector.lentuples, null);
  } else if (collector.lentuples < (collector.ntuples + (nentries[0] >>> 0)) >>> 0) {
    // Advance lentuples to the next suitable power of 2.  This won't
    // overflow, though we could get to a value that exceeds
    // MaxAllocSize/sizeof(IndexTuple), causing an error in repalloc.
    collector.lentuples = pg_nextpower2_32((collector.ntuples + (nentries[0] >>> 0)) >>> 0);
    collector.tuples = reallocArr(collector.tuples, "ptr", 8 * collector.lentuples);
  }
  // Build an index tuple for each key value, and add to array.  In pending
  // tuples we just stick the heap TID into t_tid.
  for (i = 0; i < nentries[0]; i++) {
    let itup: IndexTupleData = null;
    itup = GinFormTuple(ginstate, attnum, entries[i], categories[0].$i8(i), null, 0, 0, true);
    setPlain(itup, ht_ctid, 6);
    collector.tuples[collector.ntuples++] = itup;
    collector.sumsize = collector.sumsize + IndexTupleSize(itup) >>> 0;
  }
}

/**
 * Deletes pending list pages up to (not including) newHead page.
 * If newHead == InvalidBlockNumber then function drops the whole list.
 *
 * metapage is pinned and exclusive-locked throughout this function.
 */
export function shiftList(index: RelationData, metabuffer: Buffer, newHead: BlockNumber, fill_fsm: boolean, stats: IndexBulkDeleteResult): void {
  let metapage: Ptr = null;
  let metadata: GinMetaPageData = null;
  let blknoToDelete: BlockNumber = 0;
  metapage = BufferGetPage(metabuffer);
  metadata = GinMetaPageData.of(PageGetContents(metapage));
  blknoToDelete = metadata.head;
  do {
    let page: Ptr = null;
    let i: number = 0;
    let nDeletedHeapTuples: bigint = 0n;
    const data = ginxlogDeleteListPages.alloc();
    data.ndeleted = 0;
    const freespace = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const buffers = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    while (data.ndeleted < GIN_NDELETE_AT_ONCE && blknoToDelete !== newHead) {
      freespace[data.ndeleted] = blknoToDelete;
      buffers[data.ndeleted] = ReadBuffer(index, blknoToDelete);
      LockBuffer(buffers[data.ndeleted], GIN_EXCLUSIVE);
      page = BufferGetPage(buffers[data.ndeleted]);
      data.ndeleted++;
      nDeletedHeapTuples = BigInt.asIntN(64, nDeletedHeapTuples + BigInt(GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff));
      blknoToDelete = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink;
    }
    if (stats) {
      stats.pages_deleted = (stats.pages_deleted + (data.ndeleted >>> 0)) >>> 0;
    }
    // This operation touches an unusually large number of pages, so
    // prepare the XLogInsert machinery for that before entering the
    // critical section.
    if (index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0)) {
      XLogEnsureRecordSpace(data.ndeleted, 0);
    }
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    metadata.head = blknoToDelete;
    metadata.nPendingPages = (metadata.nPendingPages - (data.ndeleted >>> 0)) >>> 0;
    metadata.nPendingHeapTuples = BigInt.asIntN(64, metadata.nPendingHeapTuples - nDeletedHeapTuples);
    if (blknoToDelete === InvalidBlockNumber) {
      metadata.tail = InvalidBlockNumber;
      metadata.tailFreeSize = 0;
      metadata.nPendingPages = 0;
      metadata.nPendingHeapTuples = 0n;
    }
    // Set pd_lower just past the end of the metadata.  This is essential,
    // because without doing so, metadata will be lost if xlog.c
    // compresses the page.  (We must do this here because pre-v11
    // versions of PG did not set the metapage's pd_lower correctly, so a
    // pg_upgraded index might contain the wrong value.)
    PageHeaderData.of(metapage).pd_lower = metadata.$add(GinMetaPageData.$size).$o - metapage.$o & 0xffff;
    MarkBufferDirty(metabuffer);
    for (i = 0; i < data.ndeleted; i++) {
      page = BufferGetPage(buffers[i]);
      GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags = GIN_DELETED;
      MarkBufferDirty(buffers[i]);
    }
    if (index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0)) {
      let recptr: XLogRecPtr = 0;
      XLogBeginInsert();
      XLogRegisterBuffer(0, metabuffer, REGBUF_WILL_INIT | REGBUF_STANDARD);
      for (i = 0; i < data.ndeleted; i++) {
        XLogRegisterBuffer(i + 1 & 0xff, buffers[i], REGBUF_WILL_INIT);
      }
      memcpy(data, metadata, GinMetaPageData.$size);
      XLogRegisterData(data, sizeof(ginxlogDeleteListPages));
      recptr = XLogInsert(RM_GIN_ID, XLOG_GIN_DELETE_LISTPAGE);
      PageSetLSN(metapage, recptr);
      for (i = 0; i < data.ndeleted; i++) {
        page = BufferGetPage(buffers[i]);
        PageSetLSN(page, recptr);
      }
    }
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
    for (i = 0; i < data.ndeleted; i++) {
      UnlockReleaseBuffer(buffers[i]);
    }
    for (i = 0; fill_fsm && i < data.ndeleted; i++) {
      RecordFreeIndexPage(index, freespace[i]);
    }
  } while (blknoToDelete !== newHead);
}

/** Initialize empty KeyArray */
export function initKeyArray(keys: KeyArray, maxvalues: number): void {
  keys.keys = newArray<Datum>(maxvalues, 0);
  keys.categories = palloc_mul(1, maxvalues);
  keys.nvalues = 0;
  keys.maxvalues = maxvalues;
}

/** Add datum to KeyArray, resizing if needed */
export function addDatum(keys: KeyArray, datum: Datum, category: GinNullCategory): void {
  if (keys.nvalues >= keys.maxvalues) {
    keys.maxvalues = keys.maxvalues * 2;
    keys.keys = reallocArr(keys.keys, "datum", 8 * keys.maxvalues);
    keys.categories = repalloc_mul(keys.categories, 1, keys.maxvalues);
  }
  keys.keys[keys.nvalues] = datum;
  keys.categories.$put(keys.nvalues, category);
  keys.nvalues++;
}

/**
 * Collect data from a pending-list page in preparation for insertion into
 * the main index.
 *
 * Go through all tuples >= startoff on page and collect values in accum
 *
 * Note that ka is just workspace --- it does not carry any state across
 * calls.
 */
export function processPendingPage(accum: BuildAccumulator, ka: KeyArray, page: Ptr, startoff: OffsetNumber): void {
  let i: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let attrnum: OffsetNumber = 0;
  // reset *ka to empty
  ka.nvalues = 0;
  maxoff = PageGetMaxOffsetNumber(page);
  let heapptr = ItemPointerData.alloc();
  ItemPointerSetInvalid(heapptr);
  attrnum = 0;
  for (i = startoff; i <= maxoff; i = 1 + i & 0xffff) {
    const itup: IndexTupleData = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, i)));
    let curattnum: OffsetNumber = 0;
    let curkey: Datum = 0;
    const curcategory = byteBox(0);
    // Check for change of heap TID or attnum
    curattnum = gintuple_get_attrnum(accum.ginstate, itup);
    if (!ItemPointerIsValid(heapptr)) {
      setPlain(heapptr, itup, 6);
      attrnum = curattnum;
    } else if (!(ItemPointerEquals(heapptr, itup) && curattnum === attrnum)) {
      // ginInsertBAEntries can insert several datums per call, but only
      // for one heap tuple and one column.  So call it at a boundary,
      // and reset ka.
      ginInsertBAEntries(accum, heapptr, attrnum, ka.keys, ka.categories, ka.nvalues);
      ka.nvalues = 0;
      setPlain(heapptr, itup, 6);
      attrnum = curattnum;
    }
    // Add key to KeyArray
    curkey = gintuple_get_key(accum.ginstate, itup, curcategory);
    addDatum(ka, curkey, curcategory.$m.i8[curcategory.$o]);
  }
  // Dump out all remaining keys
  ginInsertBAEntries(accum, heapptr, attrnum, ka.keys, ka.categories, ka.nvalues);
}

/**
 * Move tuples from pending pages into regular GIN structure.
 *
 * On first glance it looks completely not crash-safe. But if we crash
 * after posting entries to the main index and before removing them from the
 * pending list, it's okay because when we redo the posting later on, nothing
 * bad will happen.
 *
 * fill_fsm indicates that ginInsertCleanup should add deleted pages
 * to FSM otherwise caller is responsible to put deleted pages into
 * FSM.
 *
 * If stats isn't null, we count deleted pending pages into the counts.
 */
export function ginInsertCleanup(ginstate: GinState, must_empty_list: boolean, fill_fsm: boolean, forceCleanup: boolean, stats: IndexBulkDeleteResult): void {
  const index: RelationData = ginstate.index;
  let metabuffer: Buffer = 0;
  let buffer: Buffer = 0;
  let metapage: Ptr = null;
  let page: Ptr = null;
  let metadata: GinMetaPageData = null;
  let opCtx: MemoryContextData = null;
  let oldCtx: MemoryContextData = null;
  let blkno: BlockNumber = 0;
  let blknoFinish: BlockNumber = 0;
  let cleanupFinish: boolean = false;
  let fsm_vac: boolean = false;
  let workMemory: number = 0;
  // We would like to prevent concurrent cleanup process. For that we will
  // lock metapage in exclusive mode using LockPage() call. Nobody other
  // will use that lock for metapage, so we keep possibility of concurrent
  // insertion into pending list
  if (forceCleanup) {
    // We are called from [auto]vacuum/analyze or gin_clean_pending_list()
    // and we must wait for concurrent cleanup to finish.  In particular,
    // VACUUM must have the opportunity to remove any dead TIDs that are
    // now in the pending list.
    LockPage(index, GIN_METAPAGE_BLKNO, ExclusiveLock);
    workMemory = MyBackendType === B_AUTOVAC_WORKER && autovacuum_work_mem !== -1 ? autovacuum_work_mem : maintenance_work_mem;
  } else {
    // We are called from regular insert and if we see concurrent cleanup
    // just exit in hope that concurrent process will clean up pending
    // list.
    if (!ConditionalLockPage(index, GIN_METAPAGE_BLKNO, ExclusiveLock)) {
      return;
    }
    workMemory = work_mem;
  }
  metabuffer = ReadBuffer(index, GIN_METAPAGE_BLKNO);
  LockBuffer(metabuffer, GIN_SHARE);
  metapage = BufferGetPage(metabuffer);
  metadata = GinMetaPageData.of(PageGetContents(metapage));
  if (metadata.head === InvalidBlockNumber) {
    // Nothing to do
    UnlockReleaseBuffer(metabuffer);
    UnlockPage(index, GIN_METAPAGE_BLKNO, ExclusiveLock);
    return;
  }
  // Remember a tail page to prevent infinite cleanup if other backends add
  // new tuples faster than we can cleanup.
  blknoFinish = metadata.tail;
  // Read and lock head of pending list
  blkno = metadata.head;
  buffer = ReadBuffer(index, blkno);
  LockBuffer(buffer, GIN_SHARE);
  page = BufferGetPage(buffer);
  LockBuffer(metabuffer, GIN_UNLOCK);
  // Initialize.  All temporary space will be in opCtx
  opCtx = AllocSetContextCreateInternal(CurrentMemoryContext, $("GIN insert cleanup temporary context"), 0, 8192, 8388608);
  oldCtx = MemoryContextSwitchTo(opCtx);
  const datums = new KeyArray();
  initKeyArray(datums, 128);
  const accum = new BuildAccumulator();
  ginInitBA(accum);
  accum.ginstate = ginstate;
  // At the top of this loop, we have pin and lock on the current page of
  // the pending list.  However, we'll release that before exiting the loop.
  // Note we also have pin but not lock on the metapage.
  for (;;) {
    // Are we walk through the page which as we remember was a tail when
    // we start our cleanup?  But if caller asks us to fully empty the
    // pending list (not just move all items that were in the list when
    // blknoFinish was established) then ignore old tail and work until
    // the list is fully empty.
    if (blkno === blknoFinish && !must_empty_list) {
      cleanupFinish = true;
    }
    // read page's datums into accum
    processPendingPage(accum, datums, page, FirstOffsetNumber);
    // Is it time to flush memory to disk?  Flush if we are at the end of
    // the pending list, or if we have a full row and memory is getting
    // full.
    if (GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink === InvalidBlockNumber || (GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 32) !== 0 && accum.allocatedMemory >= workMemory * 1024) {
      let list: ItemPointerData = null;
      const nlist = [0];
      const key: Datum[] = [0];
      const category = byteBox(0);
      let maxoff: OffsetNumber = 0;
      const attnum = [0];
      // Unlock current page to increase performance. Changes of page
      // will be checked later by comparing maxoff after completion of
      // memory flush.
      maxoff = PageGetMaxOffsetNumber(page);
      LockBuffer(buffer, GIN_UNLOCK);
      // Moving collected data into regular structure can take
      // significant amount of time - so, run it without locking pending
      // list.
      ginBeginBAScan(accum);
      while ((list = ginGetBAEntry(accum, attnum, key, category, nlist)) !== null) {
        ginEntryInsert(ginstate, attnum[0], key[0], category.$m.i8[category.$o], list, nlist[0], null);
        vacuum_delay_point(false);
      }
      // Lock the whole list to remove pages
      LockBuffer(metabuffer, GIN_EXCLUSIVE);
      LockBuffer(buffer, GIN_SHARE);
      // While we left the page unlocked, more stuff might have gotten
      // added to it.  If so, process those entries immediately.  There
      // shouldn't be very many, so we don't worry about the fact that
      // we're doing this with exclusive lock. Insertion algorithm
      // guarantees that inserted row(s) will not continue on next page.
      // NOTE: intentionally no vacuum_delay_point in this loop.
      if (PageGetMaxOffsetNumber(page) !== maxoff) {
        ginInitBA(accum);
        processPendingPage(accum, datums, page, maxoff + 1 & 0xffff);
        ginBeginBAScan(accum);
        while ((list = ginGetBAEntry(accum, attnum, key, category, nlist)) !== null) {
          ginEntryInsert(ginstate, attnum[0], key[0], category.$m.i8[category.$o], list, nlist[0], null);
        }
      }
      // Remember next page - it will become the new list head
      blkno = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink;
      UnlockReleaseBuffer(buffer);
      // shiftList will do exclusive
      // locking
      // remove read pages from pending list, at this point all content
      // of read pages is in regular structure
      shiftList(index, metabuffer, blkno, fill_fsm, stats);
      // At this point, some pending pages have been freed up
      fsm_vac = true;
      LockBuffer(metabuffer, GIN_UNLOCK);
      // if we removed the whole pending list or we cleanup tail (which
      // we remembered on start our cleanup process) then just exit
      if (blkno === InvalidBlockNumber || cleanupFinish) {
        break;
      }
      // release memory used so far and reinit state
      MemoryContextReset(opCtx);
      initKeyArray(datums, datums.maxvalues);
      ginInitBA(accum);
    } else {
      blkno = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink;
      UnlockReleaseBuffer(buffer);
    }
    // call vacuum_delay_point while not holding any buffer lock
    vacuum_delay_point(false);
    // Read next page in pending list
    buffer = ReadBuffer(index, blkno);
    LockBuffer(buffer, GIN_SHARE);
    page = BufferGetPage(buffer);
  }
  UnlockPage(index, GIN_METAPAGE_BLKNO, ExclusiveLock);
  ReleaseBuffer(metabuffer);
  // As pending list pages can have a high churn rate, it is desirable to
  // recycle them immediately to the FreeSpaceMap when ordinary backends
  // clean the list.
  if (fsm_vac && fill_fsm) {
    IndexFreeSpaceMapVacuum(index);
  }
  // Clean up temporary space
  MemoryContextSwitchTo(oldCtx);
  MemoryContextDelete(opCtx);
}

/** SQL-callable function to clean the insert pending list */
export function gin_clean_pending_list(fcinfo: FunctionCallInfoBaseData): Datum {
  const indexoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const indexRel: RelationData = index_open(indexoid, RowExclusiveLock);
  if (RecoveryInProgress()) {
    throw ereport(21, $c, 1041, 'gin_clean_pending_list')(errcode(325), errmsg("recovery is in progress"), errhint("GIN pending list cannot be cleaned up during recovery."));
  }
  // Must be a GIN index
  if (indexRel.rd_rel.relkind !== RELKIND_INDEX || indexRel.rd_rel.relam !== GIN_AM_OID) {
    throw ereport(21, $c, 1049, 'gin_clean_pending_list')(errcode(151027844), errmsg("\"%s\" is not a GIN index", indexRel.rd_rel.relname.data));
  }
  // Reject attempts to read non-local temporary relations; we would be
  // likely to get wrong data since we have no visibility into the owning
  // session's local buffers.
  if (indexRel.rd_rel.relpersistence === 116 /* 't' */ && !indexRel.rd_islocaltemp) {
    throw ereport(21, $c, 1060, 'gin_clean_pending_list')(errcode(1088), errmsg("cannot access temporary indexes of other sessions"));
  }
  // User must own the index (comparable to privileges needed for VACUUM)
  if (!object_ownercheck(RelationRelationId, indexoid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_INDEX, indexRel.rd_rel.relname.data);
  }
  const stats = IndexBulkDeleteResult.alloc();
  memset(stats, 0, IndexBulkDeleteResult.$size);
  // Can't assume anything about the content of an !indisready index.  Make
  // those a no-op, not an error, so users can just run this function on all
  // indexes of the access method.  Since an indisready&&!indisvalid index
  // is merely awaiting missed aminsert calls, we're capable of processing
  // it.  Decline to do so, out of an abundance of caution.
  if (indexRel.rd_index.indisvalid) {
    const ginstate = new GinState();
    initGinState(ginstate, indexRel);
    ginInsertCleanup(ginstate, true, true, true, stats);
  } else {
    ereport(14, $c, 1086, 'gin_clean_pending_list')?.(errcode(325), errmsg("index \"%s\" is not valid", indexRel.rd_rel.relname.data));
  }
  index_close(indexRel, RowExclusiveLock);
  return Int64GetDatum(BigInt(stats.pages_deleted));
}

// spgvacuum.c
//   vacuum for SP-GiST
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/spgist/spgvacuum.c
import { spgPageIndexMultiDelete } from './spgdoinsert.ts';
import { SpGistSetLastUsedPage, SpGistUpdateMetaPage, initSpGistState } from './spgutils.ts';
import { wal_level } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterBuffer, XLogRegisterData } from '../transam/xloginsert.ts';
import { IsCatalogRelation } from '../../catalog/catalog.ts';
import { vacuum_delay_point } from '../../commands/vacuum.ts';
import { XLogLogicalInfo } from '../../replication/logical/logicalctl.ts';
import { block_range_read_stream_cb, read_stream_begin_relation, read_stream_end, read_stream_next_buffer, read_stream_reset } from '../../storage/aio/read_stream.ts';
import { BufferGetBlockNumber, MarkBufferDirty, ReadBufferExtended, RelationGetNumberOfBlocksInFork, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { IndexFreeSpaceMapVacuum, RecordFreeIndexPage } from '../../storage/freespace/indexfsm.ts';
import { GlobalVisTestFor, GlobalVisTestIsRemovableXid } from '../../storage/ipc/procarray.ts';
import { LockRelationForExtension, UnlockRelationForExtension } from '../../storage/lmgr/lmgr.ts';
import { PageIndexMultiDelete } from '../../storage/page/bufpage.ts';
import { ItemPointerEquals } from '../../storage/page/itemptr.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { GetActiveSnapshot } from '../../utils/time/snapmgr.ts';
import { IndexBulkDeleteResult } from '../../../include/access/genam.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { RM_SPGIST_ID } from '../../../include/access/rmgr.ts';
import { SPGIST_DEAD, SPGIST_LAST_FIXED_BLKNO, SPGIST_LIVE, SPGIST_METAPAGE_BLKNO, SPGIST_PLACEHOLDER, SPGIST_REDIRECT, SpGistDeadTupleData, SpGistInnerTupleData, SpGistLeafTupleData, SpGistPageOpaqueData, SpGistState } from '../../../include/access/spgist_private.ts';
import { SizeOfSpgxlogVacuumLeaf, SizeOfSpgxlogVacuumRedirect, SizeOfSpgxlogVacuumRoot, XLOG_SPGIST_VACUUM_LEAF, XLOG_SPGIST_VACUUM_REDIRECT, XLOG_SPGIST_VACUUM_ROOT, spgxlogVacuumLeaf, spgxlogVacuumRedirect, spgxlogVacuumRoot } from '../../../include/access/spgxlog.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { TransactionIdFollowsOrEquals, TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { WAL_LEVEL_LOGICAL, WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { REGBUF_STANDARD } from '../../../include/access/xloginsert.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BUFFER_LOCK_EXCLUSIVE, RBM_NORMAL } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageIsEmpty, PageIsNew, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber, ItemPointerIsValid, ItemPointerSetInvalid } from '../../../include/storage/itemptr.inline.ts';
import { ExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { BlockRangeReadStreamPrivate, READ_STREAM_FULL, READ_STREAM_MAINTENANCE, READ_STREAM_USE_BATCHING } from '../../../include/storage/read_stream.ts';
import { StdRdOptions } from '../../../include/utils/rel.ts';
import { Arr, Layout, Ptr, Struct, elemAt, fieldBox, fillAs, memset, newArray, numbers, setPlain, typed } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { ReadStream } from '../../storage/aio/read_stream.ts';
import type { GlobalVisState } from '../../storage/ipc/procarray.ts';
import type { IndexBulkDeleteCallback, IndexVacuumInfo } from '../../../include/access/genam.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** Entry in pending-list of TIDs we need to revisit */
export class spgVacPendingItem extends Struct {
  /** redirection target to visit */
  tid: ItemPointerData = ItemPointerData.alloc();
  /** have we dealt with this? */
  done: boolean = false;
  /** list link */
  next$v: spgVacPendingItem = null;
  next$p: Arr<spgVacPendingItem> = null;
  get next(): spgVacPendingItem { const p = this.next$p; return p === null ? this.next$v : p[0]; }
  set next(v: spgVacPendingItem) { const p = this.next$p; if (p === null) this.next$v = v; else p[0] = v; }
  get next$(): Arr<spgVacPendingItem> { return (this.next$p ??= fieldBox(this.next$v, "ptr")); }
  $copy(s: any): void { this.tid.$set(s.tid); this.done = s.done; this.next = s.next; }
  $clear(): void { memset(this.tid, 0, ItemPointerData.$size); this.done = false; this.next = null; }
  static at(p: spgVacPendingItem, i: number): spgVacPendingItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["tid", 0, "mem", 0, () => ItemPointerData], ["done", 6, "bool", 0], ["next", 8, "ptr", 0]];
}

/** Local state for vacuum operations */
export class spgBulkDeleteState extends Struct {
  info: IndexVacuumInfo = null;
  stats: IndexBulkDeleteResult = null;
  callback: IndexBulkDeleteCallback = null;
  callback_state: any = null;
  /** for SPGiST operations that need one */
  spgstate: SpGistState = new SpGistState();
  /** TIDs we need to (re)visit */
  pendingList$v: spgVacPendingItem = null;
  pendingList$p: Arr<spgVacPendingItem> = null;
  get pendingList(): spgVacPendingItem { const p = this.pendingList$p; return p === null ? this.pendingList$v : p[0]; }
  set pendingList(v: spgVacPendingItem) { const p = this.pendingList$p; if (p === null) this.pendingList$v = v; else p[0] = v; }
  get pendingList$(): Arr<spgVacPendingItem> { return (this.pendingList$p ??= fieldBox(this.pendingList$v, "ptr")); }
  /** for detecting newly-added redirects */
  myXmin: TransactionId = 0;
  /** last non-deletable block */
  lastFilledBlock: BlockNumber = 0;
  $copy(s: any): void { this.info = s.info; this.stats = s.stats; this.callback = s.callback; this.callback_state = s.callback_state; this.spgstate.$set(s.spgstate); this.pendingList = s.pendingList; this.myXmin = s.myXmin; this.lastFilledBlock = s.lastFilledBlock; }
  $clear(): void { this.info = null; this.stats = null; this.callback = null; this.callback_state = null; this.spgstate.$zero(); this.pendingList = null; this.myXmin = 0; this.lastFilledBlock = 0; }
  static at(p: spgBulkDeleteState, i: number): spgBulkDeleteState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["info", 0, "ptr", 0], ["stats", 8, "ptr", 0], ["callback", 16, "ptr", 0], ["callback_state", 24, "ptr", 0], ["spgstate", 32, "obj", 0, () => SpGistState], ["pendingList", 128, "ptr", 0], ["myXmin", 136, "u32", 0], ["lastFilledBlock", 140, "u32", 0]];
}

/** For error reports. */
const $c = 'spgvacuum.c';

// Entry in pending-list of TIDs we need to revisit

// redirection target to visit

// have we dealt with this?

// list link

// Local state for vacuum operations

// Parameters passed in to spgvacuumscan

// Additional working state

// for SPGiST operations that need one

// TIDs we need to (re)visit

// for detecting newly-added redirects

// last non-deletable block

/**
 * Add TID to pendingList, but only if not already present.
 *
 * Note that new items are always appended at the end of the list; this
 * ensures that scans of the list don't miss items added during the scan.
 */
export function spgAddPendingTID(bds: spgBulkDeleteState, tid: ItemPointerData): void {
  let pitem: spgVacPendingItem = null;
  let listLink: Arr<spgVacPendingItem> = null;
  // search the list for pre-existing entry
  listLink = bds.pendingList$;
  while (listLink[0] !== null) {
    pitem = listLink[0];
    if (ItemPointerEquals(tid, pitem.tid)) {
      return; // already in list, do nothing
    }
    listLink = pitem.next$;
  }
  // not there, so append new entry
  pitem = new spgVacPendingItem();
  setPlain(pitem.tid, tid, 6);
  pitem.done = false;
  pitem.next = null;
  listLink[0] = pitem;
}

/** Clear pendingList */
export function spgClearPendingList(bds: spgBulkDeleteState): void {
  let pitem: spgVacPendingItem = null;
  let nitem: spgVacPendingItem = null;
  for (pitem = bds.pendingList; pitem !== null; pitem = nitem) {
    nitem = pitem.next;
    // All items in list should have been dealt with
    pfree(pitem);
  }
  bds.pendingList = null;
}

/**
 * Vacuum a regular (non-root) leaf page
 *
 * We must delete tuples that are targeted for deletion by the VACUUM,
 * but not move any tuples that are referenced by outside links; we assume
 * those are the ones that are heads of chains.
 *
 * If we find a REDIRECT that was made by a concurrently-running transaction,
 * we must add its target TID to pendingList.  (We don't try to visit the
 * target immediately, first because we don't want VACUUM locking more than
 * one buffer at a time, and second because the duplicate-filtering logic
 * in spgAddPendingTID is useful to ensure we can't get caught in an infinite
 * loop in the face of continuous concurrent insertions.)
 *
 * If forPending is true, we are examining the page as a consequence of
 * chasing a redirect link, not as part of the normal sequential scan.
 * We still vacuum the page normally, but we don't increment the stats
 * about live tuples; else we'd double-count those tuples, since the page
 * has been or will be visited in the sequential scan as well.
 */
export function vacuumLeafPage(bds: spgBulkDeleteState, index: RelationData, buffer: Buffer, forPending: boolean): void {
  const page: Ptr = BufferGetPage(buffer);
  let nDeletable: number = 0;
  let i: OffsetNumber = 0;
  const max: OffsetNumber = PageGetMaxOffsetNumber(page);
  const predecessor = numbers(Uint16Array, 409);
  fillAs(predecessor, "u16", 0, 818);
  const deletable = newArray(409, false);
  fillAs(deletable, "bool", 0, 409);
  nDeletable = 0;
  // Scan page, identify tuples to delete, accumulate stats
  for (i = FirstOffsetNumber; i <= max; i++) {
    let lt: SpGistLeafTupleData = null;
    lt = SpGistLeafTupleData.of(PageGetItem(page, PageGetItemId(page, i)));
    if ((lt.tupstate | 0) === SPGIST_LIVE) {
      if (bds.callback(lt.heapPtr, bds.callback_state)) {
        bds.stats.tuples_removed += 1;
        deletable[i] = true;
        nDeletable++;
      } else {
        if (!forPending) {
          bds.stats.num_index_tuples += 1;
        }
      }
      // Form predecessor map, too
      if ((lt.t_info & 0x3fff) !== InvalidOffsetNumber) {
        // paranoia about corrupted chain links
        if ((lt.t_info & 0x3fff) < FirstOffsetNumber || (lt.t_info & 0x3fff) > max || predecessor[lt.t_info & 0x3fff] !== InvalidOffsetNumber) {
          throw elog(21, $c, 177, 'vacuumLeafPage')("inconsistent tuple chain links in page %u of index \"%s\"", BufferGetBlockNumber(buffer), index.rd_rel.relname.data);
        }
        predecessor[lt.t_info & 0x3fff] = i;
      }
    } else if ((lt.tupstate | 0) === SPGIST_REDIRECT) {
      const dt: SpGistDeadTupleData = SpGistDeadTupleData.of(lt);
      // Add target TID to pending list if the redirection could have
      // happened since VACUUM started.  (If xid is invalid, assume it
      // must have happened before VACUUM started, since REINDEX
      // CONCURRENTLY locks out VACUUM.)
      //
      // Note: we could make a tighter test by seeing if the xid is
      // "running" according to the active snapshot; but snapmgr.c
      // doesn't currently export a suitable API, and it's not entirely
      // clear that a tighter test is worth the cycles anyway.
      if (TransactionIdFollowsOrEquals(dt.xid, bds.myXmin)) {
        spgAddPendingTID(bds, dt.pointer);
      }
    } else {
    }
  }
  if (nDeletable === 0) {
    return; // nothing more to do
  }
  const xlrec = spgxlogVacuumLeaf.alloc();
  // Figure out exactly what we have to do.  We do this separately from
  // actually modifying the page, mainly so that we have a representation
  // that can be dumped into WAL and then the replay code can do exactly
  // the same thing.  The output of this step consists of six arrays
  // describing four kinds of operations, to be performed in this order:
  //
  // toDead[]: tuple numbers to be replaced with DEAD tuples
  // toPlaceholder[]: tuple numbers to be replaced with PLACEHOLDER tuples
  // moveSrc[]: tuple numbers that need to be relocated to another offset
  // (replacing the tuple there) and then replaced with PLACEHOLDER tuples
  // moveDest[]: new locations for moveSrc tuples
  // chainSrc[]: tuple numbers whose chain links (nextOffset) need updates
  // chainDest[]: new values of nextOffset for chainSrc members
  //
  // It's easiest to figure out what we have to do by processing tuple
  // chains, so we iterate over all the tuples (not just the deletable
  // ones!) to identify chain heads, then chase down each chain and make
  // work item entries for deletable tuples within the chain.
  xlrec.nDead = xlrec.nPlaceholder = xlrec.nMove = xlrec.nChain = 0;
  const chainDest = numbers(Uint16Array, 408);
  const chainSrc = numbers(Uint16Array, 408);
  const moveDest = numbers(Uint16Array, 408);
  const moveSrc = numbers(Uint16Array, 408);
  const toPlaceholder = numbers(Uint16Array, 408);
  const toDead = numbers(Uint16Array, 408);
  for (i = FirstOffsetNumber; i <= max; i++) {
    let head: SpGistLeafTupleData = null;
    let interveningDeletable: boolean = false;
    let prevLive: OffsetNumber = 0;
    let j: OffsetNumber = 0;
    head = SpGistLeafTupleData.of(PageGetItem(page, PageGetItemId(page, i)));
    if ((head.tupstate | 0) !== SPGIST_LIVE) {
      continue;
    }
    // can't be a chain member
    if (predecessor[i] !== 0) {
      continue;
    }
    // not a chain head
    // initialize ...
    interveningDeletable = false;
    prevLive = (deletable[i] ? InvalidOffsetNumber : i) & 0xffff;
    // scan down the chain ...
    j = (head.t_info & 0x3fff) & 0xffff;
    while (j !== InvalidOffsetNumber) {
      let lt: SpGistLeafTupleData = null;
      lt = SpGistLeafTupleData.of(PageGetItem(page, PageGetItemId(page, j)));
      if ((lt.tupstate | 0) !== SPGIST_LIVE) {
        // all tuples in chain should be live
        throw elog(21, $c, 265, 'vacuumLeafPage')("unexpected SPGiST tuple state: %d", lt.tupstate | 0);
      }
      if (deletable[j]) {
        // This tuple should be replaced by a placeholder
        toPlaceholder[xlrec.nPlaceholder] = j;
        xlrec.nPlaceholder = xlrec.nPlaceholder + 1;
        // previous live tuple's chain link will need an update
        interveningDeletable = true;
      } else if (prevLive === InvalidOffsetNumber) {
        // This is the first live tuple in the chain.  It has to move
        // to the head position.
        moveSrc[xlrec.nMove] = j;
        moveDest[xlrec.nMove] = i;
        xlrec.nMove = xlrec.nMove + 1;
        // Chain updates will be applied after the move
        prevLive = i;
        interveningDeletable = false;
      } else {
        // Second or later live tuple.  Arrange to re-chain it to the
        // previous live one, if there was a gap.
        if (interveningDeletable) {
          chainSrc[xlrec.nChain] = prevLive;
          chainDest[xlrec.nChain] = j;
          xlrec.nChain = xlrec.nChain + 1;
        }
        prevLive = j;
        interveningDeletable = false;
      }
      j = (lt.t_info & 0x3fff) & 0xffff;
    }
    if (prevLive === InvalidOffsetNumber) {
      // The chain is entirely removable, so we need a DEAD tuple
      toDead[xlrec.nDead] = i;
      xlrec.nDead = xlrec.nDead + 1;
    } else if (interveningDeletable) {
      // One or more deletions at end of chain, so close it off
      chainSrc[xlrec.nChain] = prevLive;
      chainDest[xlrec.nChain] = InvalidOffsetNumber;
      xlrec.nChain = xlrec.nChain + 1;
    }
  }
  // sanity check ...
  if (nDeletable !== xlrec.nDead + xlrec.nPlaceholder + xlrec.nMove) {
    throw elog(21, $c, 326, 'vacuumLeafPage')("inconsistent counts of deletable tuples");
  }
  // Do the updates
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  spgPageIndexMultiDelete(bds.spgstate, page, toDead, xlrec.nDead, SPGIST_DEAD, SPGIST_DEAD, InvalidBlockNumber, InvalidOffsetNumber);
  spgPageIndexMultiDelete(bds.spgstate, page, toPlaceholder, xlrec.nPlaceholder, SPGIST_PLACEHOLDER, SPGIST_PLACEHOLDER, InvalidBlockNumber, InvalidOffsetNumber);
  // We implement the move step by swapping the line pointers of the source
  // and target tuples, then replacing the newly-source tuples with
  // placeholders.  This is perhaps unduly friendly with the page data
  // representation, but it's fast and doesn't risk page overflow when a
  // tuple to be relocated is large.
  for (i = 0; i < xlrec.nMove; i++) {
    const idSrc: ItemIdData = PageGetItemId(page, moveSrc[i]);
    const idDest: ItemIdData = PageGetItemId(page, moveDest[i]);
    let tmp = ItemIdData.alloc();
    setPlain(tmp, idSrc, 4);
    setPlain(idSrc, idDest, 4);
    setPlain(idDest, tmp, 4);
  }
  spgPageIndexMultiDelete(bds.spgstate, page, moveSrc, xlrec.nMove, SPGIST_PLACEHOLDER, SPGIST_PLACEHOLDER, InvalidBlockNumber, InvalidOffsetNumber);
  for (i = 0; i < xlrec.nChain; i++) {
    let lt: SpGistLeafTupleData = null;
    lt = SpGistLeafTupleData.of(PageGetItem(page, PageGetItemId(page, chainSrc[i])));
    lt.t_info = (lt.t_info & 0xc000 | chainDest[i] & 0x3fff) & 0xffff;
  }
  MarkBufferDirty(buffer);
  if (index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0)) {
    let recptr: XLogRecPtr = 0;
    XLogBeginInsert();
    xlrec.$m.setU32(xlrec.$o + 8 /* stateSrc.redirectXid */, bds.spgstate.redirectXid);
    xlrec.$m.setBool(xlrec.$o + 12 /* stateSrc.isBuild */, bds.spgstate.isBuild);
    XLogRegisterData(xlrec, SizeOfSpgxlogVacuumLeaf);
    // sizeof(xlrec) should be a multiple of sizeof(OffsetNumber)
    XLogRegisterData(typed(toDead, "u16"), 2 * xlrec.nDead >>> 0);
    XLogRegisterData(typed(toPlaceholder, "u16"), 2 * xlrec.nPlaceholder >>> 0);
    XLogRegisterData(typed(moveSrc, "u16"), 2 * xlrec.nMove >>> 0);
    XLogRegisterData(typed(moveDest, "u16"), 2 * xlrec.nMove >>> 0);
    XLogRegisterData(typed(chainSrc, "u16"), 2 * xlrec.nChain >>> 0);
    XLogRegisterData(typed(chainDest, "u16"), 2 * xlrec.nChain >>> 0);
    XLogRegisterBuffer(0, buffer, REGBUF_STANDARD);
    recptr = XLogInsert(RM_SPGIST_ID, XLOG_SPGIST_VACUUM_LEAF);
    PageSetLSN(page, recptr);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * Vacuum a root page when it is also a leaf
 *
 * On the root, we just delete any dead leaf tuples; no fancy business
 */
export function vacuumLeafRoot(bds: spgBulkDeleteState, index: RelationData, buffer: Buffer): void {
  const page: Ptr = BufferGetPage(buffer);
  let i: OffsetNumber = 0;
  const max: OffsetNumber = PageGetMaxOffsetNumber(page);
  const xlrec = spgxlogVacuumRoot.alloc();
  xlrec.nDelete = 0;
  const toDelete = numbers(Uint16Array, 408);
  // Scan page, identify tuples to delete, accumulate stats
  for (i = FirstOffsetNumber; i <= max; i++) {
    let lt: SpGistLeafTupleData = null;
    lt = SpGistLeafTupleData.of(PageGetItem(page, PageGetItemId(page, i)));
    if ((lt.tupstate | 0) === SPGIST_LIVE) {
      if (bds.callback(lt.heapPtr, bds.callback_state)) {
        bds.stats.tuples_removed += 1;
        toDelete[xlrec.nDelete] = i;
        xlrec.nDelete = xlrec.nDelete + 1;
      } else {
        bds.stats.num_index_tuples += 1;
      }
    } else {
      // all tuples on root should be live
      throw elog(21, $c, 444, 'vacuumLeafRoot')("unexpected SPGiST tuple state: %d", lt.tupstate | 0);
    }
  }
  if (xlrec.nDelete === 0) {
    return; // nothing more to do
  }
  // Do the update
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // The tuple numbers are in order, so we can use PageIndexMultiDelete
  PageIndexMultiDelete(page, toDelete, xlrec.nDelete);
  MarkBufferDirty(buffer);
  if (index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0)) {
    let recptr: XLogRecPtr = 0;
    XLogBeginInsert();
    // Prepare WAL record
    xlrec.$m.setU32(xlrec.$o + 4 /* stateSrc.redirectXid */, bds.spgstate.redirectXid);
    xlrec.$m.setBool(xlrec.$o + 8 /* stateSrc.isBuild */, bds.spgstate.isBuild);
    XLogRegisterData(xlrec, SizeOfSpgxlogVacuumRoot);
    // sizeof(xlrec) should be a multiple of sizeof(OffsetNumber)
    XLogRegisterData(typed(toDelete, "u16"), 2 * xlrec.nDelete >>> 0);
    XLogRegisterBuffer(0, buffer, REGBUF_STANDARD);
    recptr = XLogInsert(RM_SPGIST_ID, XLOG_SPGIST_VACUUM_ROOT);
    PageSetLSN(page, recptr);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * Clean up redirect and placeholder tuples on the given page
 *
 * Redirect tuples can be marked placeholder once they're old enough.
 * Placeholder tuples can be removed if it won't change the offsets of
 * non-placeholder ones.
 *
 * Unlike the routines above, this works on both leaf and inner pages.
 */
export function vacuumRedirectAndPlaceholder(index: RelationData, heaprel: RelationData, buffer: Buffer): void {
  const page: Ptr = BufferGetPage(buffer);
  const opaque: SpGistPageOpaqueData = SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  let i: OffsetNumber = 0;
  const max: OffsetNumber = PageGetMaxOffsetNumber(page);
  let firstPlaceholder: OffsetNumber = InvalidOffsetNumber;
  let hasNonPlaceholder: boolean = false;
  let hasUpdate: boolean = false;
  let vistest: GlobalVisState = null;
  const xlrec = spgxlogVacuumRedirect.alloc();
  xlrec.isCatalogRel = (wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (heaprel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || heaprel.rd_createSubid === 0 && heaprel.rd_firstRelfilelocatorSubid === 0)) && (IsCatalogRelation(heaprel) || (heaprel.rd_options !== null && (heaprel.rd_rel.relkind === 114 /* 'r' */ || heaprel.rd_rel.relkind === 109 /* 'm' */) ? +StdRdOptions.of(heaprel.rd_options).user_catalog_table : 0) !== 0);
  xlrec.nToPlaceholder = 0;
  xlrec.snapshotConflictHorizon = InvalidTransactionId;
  vistest = GlobalVisTestFor(heaprel);
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  const itemToPlaceholder = numbers(Uint16Array, 408);
  // Scan backwards to convert old redirection tuples to placeholder tuples,
  // and identify location of last non-placeholder tuple while at it.
  for (i = max; i >= FirstOffsetNumber && (opaque.nRedirection > 0 || !hasNonPlaceholder); i = i - 1) {
    let dt: SpGistDeadTupleData = null;
    dt = SpGistDeadTupleData.of(PageGetItem(page, PageGetItemId(page, i)));
    // We can convert a REDIRECT to a PLACEHOLDER if there could no longer
    // be any index scans "in flight" to it.  Such an index scan would
    // have to be in a transaction whose snapshot sees the REDIRECT's XID
    // as still running, so comparing the XID against global xmin is a
    // conservatively safe test.  If the XID is invalid, it must have been
    // inserted by REINDEX CONCURRENTLY, so we can zap it immediately.
    if ((dt.tupstate | 0) === SPGIST_REDIRECT && (dt.xid === 0 || GlobalVisTestIsRemovableXid(vistest, dt.xid, true))) {
      dt.tupstate = SPGIST_PLACEHOLDER;
      opaque.nRedirection = opaque.nRedirection - 1;
      opaque.nPlaceholder = opaque.nPlaceholder + 1;
      // remember newest XID among the removed redirects
      if (xlrec.snapshotConflictHorizon === 0 || TransactionIdPrecedes(xlrec.snapshotConflictHorizon, dt.xid)) {
        xlrec.snapshotConflictHorizon = dt.xid;
      }
      ItemPointerSetInvalid(dt.pointer);
      itemToPlaceholder[xlrec.nToPlaceholder] = i;
      xlrec.nToPlaceholder = xlrec.nToPlaceholder + 1;
      hasUpdate = true;
    }
    if ((dt.tupstate | 0) === SPGIST_PLACEHOLDER) {
      if (!hasNonPlaceholder) {
        firstPlaceholder = i;
      }
    } else {
      hasNonPlaceholder = true;
    }
  }
  // Any placeholder tuples at the end of page can safely be removed.  We
  // can't remove ones before the last non-placeholder, though, because we
  // can't alter the offset numbers of non-placeholder tuples.
  if (firstPlaceholder !== InvalidOffsetNumber) {
    const itemnos = numbers(Uint16Array, 408);
    // We do not store this array to rdata because it's easy to recreate.
    for (i = firstPlaceholder; i <= max; i++) {
      itemnos[i - firstPlaceholder] = i;
    }
    i = max - firstPlaceholder + 1 & 0xffff;
    opaque.nPlaceholder = opaque.nPlaceholder - i & 0xffff;
    // The array is surely sorted, so can use PageIndexMultiDelete
    PageIndexMultiDelete(page, itemnos, i);
    hasUpdate = true;
  }
  xlrec.firstPlaceholder = firstPlaceholder;
  if (hasUpdate) {
    MarkBufferDirty(buffer);
  }
  if (hasUpdate && (index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0))) {
    let recptr: XLogRecPtr = 0;
    XLogBeginInsert();
    XLogRegisterData(xlrec, SizeOfSpgxlogVacuumRedirect);
    XLogRegisterData(typed(itemToPlaceholder, "u16"), 2 * xlrec.nToPlaceholder >>> 0);
    XLogRegisterBuffer(0, buffer, REGBUF_STANDARD);
    recptr = XLogInsert(RM_SPGIST_ID, XLOG_SPGIST_VACUUM_REDIRECT);
    PageSetLSN(page, recptr);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/** Process one page during a bulkdelete scan */
export function spgvacuumpage(bds: spgBulkDeleteState, buffer: Buffer): void {
  const index: RelationData = bds.info.index;
  const blkno: BlockNumber = BufferGetBlockNumber(buffer);
  let page: Ptr = null;
  LockBuffer(buffer, BUFFER_LOCK_EXCLUSIVE);
  page = BufferGetPage(buffer);
  if (PageIsNew(page)) {
    // We found an all-zero page, which could happen if the database
    // crashed just after extending the file.  Recycle it.
  } else if (PageIsEmpty(page)) {
    // nothing to do
  } else if (SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 4) {
    if (blkno === 1 || blkno === 2) {
      vacuumLeafRoot(bds, index, buffer);
      // no need for vacuumRedirectAndPlaceholder
    } else {
      vacuumLeafPage(bds, index, buffer, false);
      vacuumRedirectAndPlaceholder(index, bds.info.heaprel, buffer);
    }
  } else {
    // inner page
    vacuumRedirectAndPlaceholder(index, bds.info.heaprel, buffer);
  }
  // The root pages must never be deleted, nor marked as available in FSM,
  // because we don't want them ever returned by a search for a place to put
  // a new tuple.  Otherwise, check for empty page, and make sure the FSM
  // knows about it.
  if (!(blkno === 1 || blkno === 2)) {
    if (PageIsNew(page) || PageIsEmpty(page)) {
      RecordFreeIndexPage(index, blkno);
      bds.stats.pages_deleted = (bds.stats.pages_deleted + 1) >>> 0;
    } else {
      SpGistSetLastUsedPage(index, buffer);
      bds.lastFilledBlock = blkno;
    }
  }
  UnlockReleaseBuffer(buffer);
}

/** Process the pending-TID list between pages of the main scan */
export function spgprocesspending(bds: spgBulkDeleteState): void {
  const index: RelationData = bds.info.index;
  let pitem: spgVacPendingItem = null;
  let nitem: spgVacPendingItem = null;
  let blkno: BlockNumber = 0;
  let buffer: Buffer = 0;
  let page: Ptr = null;
  for (pitem = bds.pendingList; pitem !== null; pitem = pitem.next) {
    if (pitem.done) {
      continue;
    }
    // ignore already-done items
    // call vacuum_delay_point while not holding any buffer lock
    vacuum_delay_point(false);
    // examine the referenced page
    blkno = ItemPointerGetBlockNumber(pitem.tid);
    buffer = ReadBufferExtended(index, MAIN_FORKNUM, blkno, RBM_NORMAL, bds.info.strategy);
    LockBuffer(buffer, BUFFER_LOCK_EXCLUSIVE);
    page = BufferGetPage(buffer);
    if (PageIsNew(page) || (SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0) {
      // Probably shouldn't happen, but ignore it
    } else if (SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 4) {
      if (blkno === 1 || blkno === 2) {
        // this should definitely not happen
        throw elog(21, $c, 721, 'spgprocesspending')("redirection leads to root page of index \"%s\"", index.rd_rel.relname.data);
      }
      // deal with any deletable tuples
      vacuumLeafPage(bds, index, buffer, true);
      // might as well do this while we are here
      vacuumRedirectAndPlaceholder(index, bds.info.heaprel, buffer);
      SpGistSetLastUsedPage(index, buffer);
      // We can mark as done not only this item, but any later ones
      // pointing at the same page, since we vacuumed the whole page.
      pitem.done = true;
      for (nitem = pitem.next; nitem !== null; nitem = nitem.next) {
        if (ItemPointerGetBlockNumber(nitem.tid) === blkno) {
          nitem.done = true;
        }
      }
    } else {
      // On an inner page, visit the referenced inner tuple and add all
      // its downlinks to the pending list.  We might have pending items
      // for more than one inner tuple on the same page (in fact this is
      // pretty likely given the way space allocation works), so get
      // them all while we are here.
      for (nitem = pitem; nitem !== null; nitem = nitem.next) {
        if (nitem.done) {
          continue;
        }
        if (ItemPointerGetBlockNumber(nitem.tid) === blkno) {
          let offset: OffsetNumber = 0;
          let innerTuple: SpGistInnerTupleData = null;
          offset = ItemPointerGetOffsetNumber(nitem.tid);
          innerTuple = SpGistInnerTupleData.of(PageGetItem(page, PageGetItemId(page, offset)));
          if ((innerTuple.tupstate | 0) === SPGIST_LIVE) {
            let node: IndexTupleData = null;
            let i: number = 0;
            for (i = 0, node = IndexTupleData.from(innerTuple, 8 + (innerTuple.prefixSize | 0)); i < (innerTuple.nNodes | 0); i++, node = IndexTupleData.from(node, IndexTupleSize(node))) {
              if (ItemPointerIsValid(node)) {
                spgAddPendingTID(bds, node);
              }
            }
          } else if ((innerTuple.tupstate | 0) === SPGIST_REDIRECT) {
            // transfer attention to redirect point
            spgAddPendingTID(bds, SpGistDeadTupleData.of(innerTuple).pointer);
          } else {
            throw elog(21, $c, 782, 'spgprocesspending')("unexpected SPGiST tuple state: %d", innerTuple.tupstate | 0);
          }
          nitem.done = true;
        }
      }
    }
    UnlockReleaseBuffer(buffer);
  }
  spgClearPendingList(bds);
}

/** Perform a bulkdelete scan */
export function spgvacuumscan(bds: spgBulkDeleteState): void {
  const index: RelationData = bds.info.index;
  let needLock: boolean = false;
  let num_pages: BlockNumber = 0;
  let stream: ReadStream = null;
  // Finish setting up spgBulkDeleteState
  initSpGistState(bds.spgstate, index);
  bds.pendingList = null;
  bds.myXmin = GetActiveSnapshot().xmin;
  bds.lastFilledBlock = SPGIST_LAST_FIXED_BLKNO;
  // Reset counts that will be incremented during the scan; needed in case
  // of multiple scans during a single VACUUM command
  bds.stats.estimated_count = false;
  bds.stats.num_index_tuples = 0;
  bds.stats.pages_deleted = 0;
  // We can skip locking for new or temp relations
  needLock = !(index.rd_islocaltemp || index.rd_createSubid !== 0);
  const p = new BlockRangeReadStreamPrivate();
  p.current_blocknum = SPGIST_METAPAGE_BLKNO + 1;
  // It is safe to use batchmode as block_range_read_stream_cb takes no
  // locks.
  stream = read_stream_begin_relation(READ_STREAM_MAINTENANCE | READ_STREAM_FULL | READ_STREAM_USE_BATCHING, bds.info.strategy, index, MAIN_FORKNUM, block_range_read_stream_cb, p, 0);
  // The outer loop iterates over all index pages except the metapage, in
  // physical order (we hope the kernel will cooperate in providing
  // read-ahead for speed).  It is critical that we visit all leaf pages,
  // including ones added after we start the scan, else we might fail to
  // delete some deletable tuples.  See more extensive comments about this
  // in btvacuumscan().
  for (;;) {
    // Get the current relation length
    if (needLock) {
      LockRelationForExtension(index, ExclusiveLock);
    }
    num_pages = RelationGetNumberOfBlocksInFork(index, MAIN_FORKNUM);
    if (needLock) {
      UnlockRelationForExtension(index, ExclusiveLock);
    }
    // Quit if we've scanned the whole relation
    if (p.current_blocknum >= num_pages) {
      break;
    }
    p.last_exclusive = num_pages;
    // Iterate over pages, then loop back to recheck length
    while (true) {
      let buf: Buffer = 0;
      // call vacuum_delay_point while not holding any buffer lock
      vacuum_delay_point(false);
      buf = read_stream_next_buffer(stream, null);
      if (!BufferIsValid(buf)) {
        break;
      }
      spgvacuumpage(bds, buf);
      // empty the pending-list after each page
      if (bds.pendingList !== null) {
        spgprocesspending(bds);
      }
    }
    // We have to reset the read stream to use it again. After returning
    // InvalidBuffer, the read stream API won't invoke our callback again
    // until the stream has been reset.
    read_stream_reset(stream);
  }
  read_stream_end(stream);
  // Propagate local lastUsedPages cache to metablock
  SpGistUpdateMetaPage(index);
  // If we found any empty pages (and recorded them in the FSM), then
  // forcibly update the upper-level FSM pages to ensure that searchers can
  // find them.  It's possible that the pages were also found during
  // previous scans and so this is a waste of time, but it's cheap enough
  // relative to scanning the index that it shouldn't matter much, and
  // making sure that free pages are available sooner not later seems
  // worthwhile.
  //
  // Note that if no empty pages exist, we don't bother vacuuming the FSM at
  // all.
  if (bds.stats.pages_deleted > 0) {
    IndexFreeSpaceMapVacuum(index);
  }
  // Truncate index if possible
  //
  // XXX disabled because it's unsafe due to possible concurrent inserts.
  // We'd have to rescan the pages to make sure they're still empty, and it
  // doesn't seem worth it.  Note that btree doesn't do this either.
  //
  // Another reason not to truncate is that it could invalidate the cached
  // pages-with-freespace pointers in the metapage and other backends'
  // relation caches, that is leave them pointing to nonexistent pages.
  // Adding RelationGetNumberOfBlocks calls to protect the places that use
  // those pointers would be unduly expensive.
  // Report final stats
  bds.stats.num_pages = num_pages;
  bds.stats.pages_newly_deleted = bds.stats.pages_deleted;
  bds.stats.pages_free = bds.stats.pages_deleted;
}

/**
 * Bulk deletion of all index entries pointing to a set of heap tuples.
 * The set of target tuples is specified via a callback routine that tells
 * whether any given heap tuple (identified by ItemPointer) is being deleted.
 *
 * Result: a palloc'd struct containing statistical info for VACUUM displays.
 */
export function spgbulkdelete(info: IndexVacuumInfo, stats: IndexBulkDeleteResult, callback: IndexBulkDeleteCallback, callback_state: any): IndexBulkDeleteResult {
  // allocate stats if first time through, else re-use existing struct
  if (stats === null) {
    stats = IndexBulkDeleteResult.palloc();
  }
  const bds = new spgBulkDeleteState();
  bds.info = info;
  bds.stats = stats;
  bds.callback = callback;
  bds.callback_state = callback_state;
  spgvacuumscan(bds);
  return stats;
}

/** Dummy callback to delete no tuples during spgvacuumcleanup */
export function dummy_callback(itemptr: ItemPointerData, state_: any): boolean {
  return false;
}

/**
 * Post-VACUUM cleanup.
 *
 * Result: a palloc'd struct containing statistical info for VACUUM displays.
 */
export function spgvacuumcleanup(info: IndexVacuumInfo, stats: IndexBulkDeleteResult): IndexBulkDeleteResult {
  // No-op in ANALYZE ONLY mode
  if (info.analyze_only) {
    return stats;
  }
  // We don't need to scan the index if there was a preceding bulkdelete
  // pass.  Otherwise, make a pass that won't delete any live tuples, but
  // might still accomplish useful stuff with redirect/placeholder cleanup
  // and/or FSM housekeeping, and in any case will provide stats.
  if (stats === null) {
    stats = IndexBulkDeleteResult.palloc();
    const bds = new spgBulkDeleteState();
    bds.info = info;
    bds.stats = stats;
    bds.callback = dummy_callback;
    bds.callback_state = null;
    spgvacuumscan(bds);
  }
  // It's quite possible for us to be fooled by concurrent tuple moves into
  // double-counting some index tuples, so disbelieve any total that exceeds
  // the underlying heap's count ... if we know that accurately.  Otherwise
  // this might just make matters worse.
  if (!info.estimated_count) {
    if (stats.num_index_tuples > info.num_heap_tuples) {
      stats.num_index_tuples = info.num_heap_tuples;
    }
  }
  return stats;
}

// spgdoinsert.c
//   implementation of insert algorithm
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/spgist/spgdoinsert.c
import { index_getprocid, index_getprocinfo } from '../index/indexam.ts';
import { SpGistGetBuffer, SpGistGetLeafTupleSize, SpGistInitBuffer, SpGistPageAddNewItem, SpGistSetLastUsedPage, spgDeformLeafTuple, spgExtractNodeLabels, spgFormDeadTuple, spgFormInnerTuple, spgFormLeafTuple, spgFormNodeTuple } from './spgutils.ts';
import { wal_level } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterBuffer, XLogRegisterData } from '../transam/xloginsert.ts';
import { BufferGetBlockNumber, ConditionalLockBuffer, MarkBufferDirty, ReadBuffer, ReleaseBuffer, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { PageAddItemExtended, PageGetExactFreeSpace, PageIndexMultiDelete, PageIndexTupleDelete } from '../../storage/page/bufpage.ts';
import { errcode, errhint, errmsg } from '../../utils/error/elog.ts';
import { FunctionCall1Coll, FunctionCall2Coll, pg_detoast_datum } from '../../utils/fmgr/fmgr.ts';
import { CritSectionCount, InterruptPending, set_CritSectionCount } from '../../utils/init/globals.ts';
import { pg_global_prng_state, pg_prng_uint64_range } from '../../../common/pg_prng.ts';
import { IndexAttributeBitMapData, IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { RM_SPGIST_ID } from '../../../include/access/rmgr.ts';
import { SPGIST_CHOOSE_PROC, SPGIST_COMPRESS_PROC, SPGIST_PICKSPLIT_PROC, spgAddNode, spgChooseIn, spgChooseOut, spgMatchNode, spgPickSplitIn, spgPickSplitOut, spgSplitTuple } from '../../../include/access/spgist.ts';
import { GBUF_LEAF, GBUF_NULLS, SGDTSIZE, SGITMAXNNODES, SPGIST_DEAD, SPGIST_LEAF, SPGIST_LIVE, SPGIST_METAPAGE_BLKNO, SPGIST_NULLS, SPGIST_NULL_BLKNO, SPGIST_PAGE_CAPACITY, SPGIST_PLACEHOLDER, SPGIST_REDIRECT, SPGIST_ROOT_BLKNO, SpGistDeadTupleData, SpGistInnerTupleData, SpGistLeafTupleData, SpGistPageOpaqueData, spgFirstIncludeColumn, spgKeyColumn } from '../../../include/access/spgist_private.ts';
import { SizeOfSpgxlogMoveLeafs, SizeOfSpgxlogPickSplit, XLOG_SPGIST_ADD_LEAF, XLOG_SPGIST_ADD_NODE, XLOG_SPGIST_MOVE_LEAFS, XLOG_SPGIST_PICKSPLIT, XLOG_SPGIST_SPLIT_TUPLE, spgxlogAddLeaf, spgxlogAddNode, spgxlogMoveLeafs, spgxlogPickSplit, spgxlogSplitTuple } from '../../../include/access/spgxlog.ts';
import { TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { REGBUF_STANDARD, REGBUF_WILL_INIT } from '../../../include/access/xloginsert.ts';
import { pg_cmp_u16 } from '../../../include/common/int.inline.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BUFFER_LOCK_EXCLUSIVE } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber, ItemPointerIsValid, ItemPointerSet } from '../../../include/storage/itemptr.inline.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { Arr, Datum, Layout, Mem, Ptr, Struct, arrAt, asArr, copyNumbers, elemAt, memOf, memcpy, newArray, numbers, offOf, ptrTo, refAt, subArr, typed } from '../../../runtime/c.ts';
import { DatumGetPointer, fetch_att, getDatum8 } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { palloc, palloc_mul, pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import type { SpGistState } from '../../../include/access/spgist_private.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { FmgrInfo } from '../../../include/fmgr.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { ItemPointerData } from '../../../include/storage/itemptr.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/**
 * SPPageDesc tracks all info about a page we are inserting into.  In some
 * situations it actually identifies a tuple, or even a specific node within
 * an inner tuple.  But any of the fields can be invalid.  If the buffer
 * field is valid, it implies we hold pin and exclusive lock on that buffer.
 * page pointer should be valid exactly when buffer is.
 */
export class SPPageDesc extends Struct {
  /** block number, or InvalidBlockNumber */
  blkno: BlockNumber = 0;
  /** page's buffer number, or InvalidBuffer */
  buffer: Buffer = 0;
  /** pointer to page buffer, or NULL */
  page: Ptr = null;
  /** offset of tuple, or InvalidOffsetNumber */
  offnum: OffsetNumber = 0;
  /** node number within inner tuple, or -1 */
  node: number = 0;
  $copy(s: any): void { this.blkno = s.blkno; this.buffer = s.buffer; this.page = s.page; this.offnum = s.offnum; this.node = s.node; }
  $clear(): void { this.blkno = 0; this.buffer = 0; this.page = null; this.offnum = 0; this.node = 0; }
  static at(p: SPPageDesc, i: number): SPPageDesc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["blkno", 0, "u32", 0], ["buffer", 4, "i32", 0], ["page", 8, "ptr", 0], ["offnum", 16, "u16", 0], ["node", 20, "i32", 0]];
}

/** For error reports. */
const $c = 'spgdoinsert.c';

// SPPageDesc tracks all info about a page we are inserting into.  In some
// situations it actually identifies a tuple, or even a specific node within
// an inner tuple.  But any of the fields can be invalid.  If the buffer
// field is valid, it implies we hold pin and exclusive lock on that buffer.
// page pointer should be valid exactly when buffer is.

// block number, or InvalidBlockNumber

// page's buffer number, or InvalidBuffer

// pointer to page buffer, or NULL

// offset of tuple, or InvalidOffsetNumber

// node number within inner tuple, or -1

/**
 * Set the item pointer in the nodeN'th entry in inner tuple tup.  This
 * is used to update the parent inner tuple's downlink after a move or
 * split operation.
 */
export function spgUpdateNodeLink(tup: SpGistInnerTupleData, nodeN: number, blkno: BlockNumber, offset: OffsetNumber): void {
  let i: number = 0;
  let node: IndexTupleData = null;
  for (i = 0, node = IndexTupleData.from(tup, 8 + (tup.prefixSize | 0)); i < (tup.nNodes | 0); i++, node = IndexTupleData.from(node, IndexTupleSize(node))) {
    if (i === nodeN) {
      ItemPointerSet(node, blkno, offset);
      return;
    }
  }
  throw elog(21, $c, 67, 'spgUpdateNodeLink')("failed to find requested node %d in SPGiST inner tuple", nodeN);
}

/**
 * Form a new inner tuple containing one more node than the given one, with
 * the specified label datum, inserted at offset "offset" in the node array.
 * The new tuple's prefix is the same as the old one's.
 *
 * Note that the new node initially has an invalid downlink.  We'll find a
 * page to point it to later.
 */
export function addNode(state_: SpGistState, tuple: SpGistInnerTupleData, label: Datum, offset: number): SpGistInnerTupleData {
  let node: IndexTupleData = null;
  let nodes: Arr<IndexTupleData> = null;
  let i: number = 0;
  // if offset is negative, insert at end
  if (offset < 0) {
    offset = tuple.nNodes | 0;
  } else if (offset > (tuple.nNodes | 0)) {
    throw elog(21, $c, 90, 'addNode')("invalid offset for adding node to SPGiST inner tuple");
  }
  nodes = newArray((tuple.nNodes | 0) + 1, null);
  for (i = 0, node = IndexTupleData.from(tuple, 8 + (tuple.prefixSize | 0)); i < (tuple.nNodes | 0); i++, node = IndexTupleData.from(node, IndexTupleSize(node))) {
    if (i < offset) {
      nodes[i] = node;
    } else {
      nodes[i + 1] = node;
    }
  }
  nodes[offset] = spgFormNodeTuple(state_, label, false);
  return spgFormInnerTuple(state_, (tuple.prefixSize | 0) > 0, tuple.prefixSize | 0 ? state_.attPrefixType.attbyval ? getDatum8(tuple.$add(8), state_.attPrefixType.attlen) : tuple.$add(8) : 0, (tuple.nNodes | 0) + 1, nodes);
}

/** qsort comparator for sorting OffsetNumbers */
export function cmpOffsetNumbers(a: any, b: any): number {
  return pg_cmp_u16(asArr(a, "u16")[0], asArr(b, "u16")[0]);
}

/**
 * Delete multiple tuples from an index page, preserving tuple offset numbers.
 *
 * The first tuple in the given list is replaced with a dead tuple of type
 * "firststate" (REDIRECT/DEAD/PLACEHOLDER); the remaining tuples are replaced
 * with dead tuples of type "reststate".  If either firststate or reststate
 * is REDIRECT, blkno/offnum specify where to link to.
 *
 * NB: this is used during WAL replay, so beware of trying to make it too
 * smart.  In particular, it shouldn't use "state" except for calling
 * spgFormDeadTuple().  This is also used in a critical section, so no
 * pallocs either!
 */
export function spgPageIndexMultiDelete(state_: SpGistState, page: Ptr, itemnos: Arr<OffsetNumber>, nitems: number, firststate: number, reststate: number, blkno: BlockNumber, offnum: OffsetNumber): void {
  let firstItem: OffsetNumber = 0;
  let tuple: SpGistDeadTupleData = null;
  let i: number = 0;
  if (nitems === 0) {
    return; // nothing to do
  }
  const sortednos = numbers(Uint16Array, 408);
  // For efficiency we want to use PageIndexMultiDelete, which requires the
  // targets to be listed in sorted order, so we have to sort the itemnos
  // array.  (This also greatly simplifies the math for reinserting the
  // replacement tuples.)  However, we must not scribble on the caller's
  // array, so we have to make a copy.
  copyNumbers(sortednos, 0, itemnos, 0, "u16", 2 * nitems);
  if (nitems > 1) {
    pg_qsort(typed(sortednos, "u16"), nitems, 2, cmpOffsetNumbers);
  }
  PageIndexMultiDelete(page, sortednos, nitems);
  firstItem = itemnos[0];
  for (i = 0; i < nitems; i++) {
    const itemno: OffsetNumber = sortednos[i];
    let tupstate: number = 0;
    tupstate = itemno === firstItem ? firststate : reststate;
    if (tuple === null || (tuple.tupstate | 0) !== tupstate) {
      tuple = spgFormDeadTuple(state_, tupstate, blkno, offnum);
    }
    if (PageAddItemExtended(page, tuple, tuple.size, itemno, 0) !== itemno) {
      throw elog(21, $c, 169, 'spgPageIndexMultiDelete')("failed to add item of size %u to SPGiST index page", tuple.size | 0);
    }
    if (tupstate === SPGIST_REDIRECT) {
      SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).nRedirection++;
    } else if (tupstate === SPGIST_PLACEHOLDER) {
      SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).nPlaceholder++;
    }
  }
}

/**
 * Update the parent inner tuple's downlink, and mark the parent buffer
 * dirty (this must be the last change to the parent page in the current
 * WAL action).
 */
export function saveNodeLink(index: RelationData, parent: SPPageDesc, blkno: BlockNumber, offnum: OffsetNumber): void {
  let innerTuple: SpGistInnerTupleData = null;
  innerTuple = SpGistInnerTupleData.of(PageGetItem(parent.page, PageGetItemId(parent.page, parent.offnum)));
  spgUpdateNodeLink(innerTuple, parent.node, blkno, offnum);
  MarkBufferDirty(parent.buffer);
}

/** Add a leaf tuple to a leaf page where there is known to be room for it */
export function addLeafTuple(index: RelationData, state_: SpGistState, leafTuple: SpGistLeafTupleData, current: SPPageDesc, parent: SPPageDesc, isNulls: boolean, isNew: boolean): void {
  const xlrec = spgxlogAddLeaf.alloc();
  xlrec.newPage = isNew;
  xlrec.storesNulls = isNulls;
  // these will be filled below as needed
  xlrec.offnumLeaf = InvalidOffsetNumber;
  xlrec.offnumHeadLeaf = InvalidOffsetNumber;
  xlrec.offnumParent = InvalidOffsetNumber;
  xlrec.nodeI = 0;
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  if (current.offnum === InvalidOffsetNumber || (current.blkno === 1 || current.blkno === 2)) {
    // Tuple is not part of a chain
    leafTuple.t_info = (leafTuple.t_info & 0xc000 | 0) & 0xffff;
    current.offnum = SpGistPageAddNewItem(state_, current.page, leafTuple, leafTuple.size, null, false);
    xlrec.offnumLeaf = current.offnum;
    // Must update parent's downlink if any
    if (parent.buffer !== InvalidBuffer) {
      xlrec.offnumParent = parent.offnum;
      xlrec.nodeI = parent.node & 0xffff;
      saveNodeLink(index, parent, current.blkno, current.offnum);
    }
  } else {
    // Tuple must be inserted into existing chain.  We mustn't change the
    // chain's head address, but we don't need to chase the entire chain
    // to put the tuple at the end; we can insert it second.
    //
    // Also, it's possible that the "chain" consists only of a DEAD tuple,
    // in which case we should replace the DEAD tuple in-place.
    let head: SpGistLeafTupleData = null;
    let offnum: OffsetNumber = 0;
    head = SpGistLeafTupleData.of(PageGetItem(current.page, PageGetItemId(current.page, current.offnum)));
    if ((head.tupstate | 0) === SPGIST_LIVE) {
      leafTuple.t_info = (leafTuple.t_info & 0xc000 | head.t_info & 0x3fff & 0x3fff) & 0xffff;
      offnum = SpGistPageAddNewItem(state_, current.page, leafTuple, leafTuple.size, null, false);
      // re-get head of list because it could have been moved on page,
      // and set new second element
      head = SpGistLeafTupleData.of(PageGetItem(current.page, PageGetItemId(current.page, current.offnum)));
      head.t_info = (head.t_info & 0xc000 | offnum & 0x3fff) & 0xffff;
      xlrec.offnumLeaf = offnum;
      xlrec.offnumHeadLeaf = current.offnum;
    } else if ((head.tupstate | 0) === SPGIST_DEAD) {
      leafTuple.t_info = (leafTuple.t_info & 0xc000 | 0) & 0xffff;
      PageIndexTupleDelete(current.page, current.offnum);
      if (PageAddItemExtended(current.page, leafTuple, leafTuple.size, current.offnum, 0) !== current.offnum) {
        throw elog(21, $c, 278, 'addLeafTuple')("failed to add item of size %u to SPGiST index page", leafTuple.size | 0);
      }
      // WAL replay distinguishes this case by equal offnums
      xlrec.offnumLeaf = current.offnum;
      xlrec.offnumHeadLeaf = current.offnum;
    } else {
      throw elog(21, $c, 286, 'addLeafTuple')("unexpected SPGiST tuple state: %d", head.tupstate | 0);
    }
  }
  MarkBufferDirty(current.buffer);
  if (index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0) && !state_.isBuild) {
    let recptr: XLogRecPtr = 0;
    let flags: number = 0;
    XLogBeginInsert();
    XLogRegisterData(xlrec, spgxlogAddLeaf.$size);
    XLogRegisterData(leafTuple, leafTuple.size);
    flags = REGBUF_STANDARD;
    if (xlrec.newPage) {
      flags |= REGBUF_WILL_INIT;
    }
    XLogRegisterBuffer(0, current.buffer, flags & 0xff);
    if (xlrec.offnumParent !== InvalidOffsetNumber) {
      XLogRegisterBuffer(1, parent.buffer, REGBUF_STANDARD);
    }
    recptr = XLogInsert(RM_SPGIST_ID, XLOG_SPGIST_ADD_LEAF);
    PageSetLSN(current.page, recptr);
    // update parent only if we actually changed it
    if (xlrec.offnumParent !== InvalidOffsetNumber) {
      PageSetLSN(parent.page, recptr);
    }
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * Count the number and total size of leaf tuples in the chain starting at
 * current->offnum.  Return number into *nToSplit and total size as function
 * result.
 *
 * Klugy special case when considering the root page (i.e., root is a leaf
 * page, but we're about to split for the first time): return fake large
 * values to force spgdoinsert() to take the doPickSplit rather than
 * moveLeafs code path.  moveLeafs is not prepared to deal with root page.
 */
export function checkSplitConditions(index: RelationData, state_: SpGistState, current: SPPageDesc, nToSplit: Arr<number>): number {
  let i: number = 0;
  let n: number = 0;
  let totalSize: number = 0;
  if (current.blkno === 1 || current.blkno === 2) {
    // return impossible values to force split
    nToSplit[0] = BLCKSZ;
    return BLCKSZ;
  }
  i = current.offnum;
  while (i !== InvalidOffsetNumber) {
    let it: SpGistLeafTupleData = null;
    it = SpGistLeafTupleData.of(PageGetItem(current.page, PageGetItemId(current.page, i & 0xffff)));
    if ((it.tupstate | 0) === SPGIST_LIVE) {
      n++;
      totalSize = totalSize + (it.size + ItemIdData.$size) | 0;
    } else if ((it.tupstate | 0) === SPGIST_DEAD) {
      // We could see a DEAD tuple as first/only chain item
      // Don't count it in result, because it won't go to other page
    } else {
      throw elog(21, $c, 368, 'checkSplitConditions')("unexpected SPGiST tuple state: %d", it.tupstate | 0);
    }
    i = it.t_info & 0x3fff;
  }
  nToSplit[0] = n;
  return totalSize;
}

/**
 * current points to a leaf-tuple chain that we wanted to add newLeafTuple to,
 * but the chain has to be moved because there's not enough room to add
 * newLeafTuple to its page.  We use this method when the chain contains
 * very little data so a split would be inefficient.  We are sure we can
 * fit the chain plus newLeafTuple on one other page.
 */
export function moveLeafs(index: RelationData, state_: SpGistState, current: SPPageDesc, parent: SPPageDesc, newLeafTuple: SpGistLeafTupleData, isNulls: boolean): void {
  let $tmp: Ptr;
  let i: number = 0;
  let nDelete: number = 0;
  let nInsert: number = 0;
  let size: number = 0;
  let nbuf: Buffer = 0;
  let npage: Ptr = null;
  let r: OffsetNumber = InvalidOffsetNumber;
  const startOffset = [InvalidOffsetNumber];
  let replaceDead: boolean = false;
  let toDelete: Arr<OffsetNumber> = null;
  let toInsert: Arr<OffsetNumber> = null;
  let nblkno: BlockNumber = 0;
  let leafdata: Ptr = null;
  let leafptr$: Mem = null, leafptr = 0;
  // This doesn't work on root page
  // Locate the tuples to be moved, and count up the space needed
  i = PageGetMaxOffsetNumber(current.page);
  toDelete = numbers(Uint16Array, i);
  toInsert = numbers(Uint16Array, i + 1);
  size = newLeafTuple.size + ItemIdData.$size | 0;
  nDelete = 0;
  i = current.offnum;
  while (i !== InvalidOffsetNumber) {
    let it: SpGistLeafTupleData = null;
    it = SpGistLeafTupleData.of(PageGetItem(current.page, PageGetItemId(current.page, i & 0xffff)));
    if ((it.tupstate | 0) === SPGIST_LIVE) {
      toDelete[nDelete] = i & 0xffff;
      size = size + (it.size + ItemIdData.$size) | 0;
      nDelete++;
    } else if ((it.tupstate | 0) === SPGIST_DEAD) {
      // We could see a DEAD tuple as first/only chain item
      // We don't want to move it, so don't count it in size
      toDelete[nDelete] = i & 0xffff;
      nDelete++;
      replaceDead = true;
    } else {
      throw elog(21, $c, 445, 'moveLeafs')("unexpected SPGiST tuple state: %d", it.tupstate | 0);
    }
    i = it.t_info & 0x3fff;
  }
  const xlrec = spgxlogMoveLeafs.alloc();
  // Find a leaf page that will hold them
  nbuf = SpGistGetBuffer(index, GBUF_LEAF | (isNulls ? GBUF_NULLS : 0), size, refAt(xlrec, 2, "bool"));
  npage = BufferGetPage(nbuf);
  nblkno = BufferGetBlockNumber(nbuf);
  leafdata = (leafptr$ = memOf($tmp = palloc(size)), leafptr = offOf($tmp), $tmp);
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // copy all the old tuples to new page, unless they're dead
  nInsert = 0;
  if (!replaceDead) {
    for (i = 0; i < nDelete; i++) {
      let it: SpGistLeafTupleData = null;
      it = SpGistLeafTupleData.of(PageGetItem(current.page, PageGetItemId(current.page, toDelete[i])));
      // Update chain link (notice the chain order gets reversed, but we
      // don't care).  We're modifying the tuple on the source page
      // here, but it's okay since we're about to delete it.
      it.t_info = (it.t_info & 0xc000 | r & 0x3fff) & 0xffff;
      r = SpGistPageAddNewItem(state_, npage, it, it.size, startOffset, false);
      toInsert[nInsert] = r;
      nInsert++;
      // save modified tuple into leafdata as well
      memcpy(ptrTo(leafptr$, leafptr), it, it.size);
      leafptr += it.size | 0;
    }
  }
  // add the new tuple as well
  newLeafTuple.t_info = (newLeafTuple.t_info & 0xc000 | r & 0x3fff) & 0xffff;
  r = SpGistPageAddNewItem(state_, npage, newLeafTuple, newLeafTuple.size, startOffset, false);
  toInsert[nInsert] = r;
  nInsert++;
  memcpy(ptrTo(leafptr$, leafptr), newLeafTuple, newLeafTuple.size);
  leafptr += newLeafTuple.size | 0;
  // Now delete the old tuples, leaving a redirection pointer behind for the
  // first one, unless we're doing an index build; in which case there can't
  // be any concurrent scan so we need not provide a redirect.
  spgPageIndexMultiDelete(state_, current.page, toDelete, nDelete, state_.isBuild ? SPGIST_PLACEHOLDER : SPGIST_REDIRECT, SPGIST_PLACEHOLDER, nblkno, r);
  // Update parent's downlink and mark parent page dirty
  saveNodeLink(index, parent, nblkno, r);
  // Mark the leaf pages too
  MarkBufferDirty(current.buffer);
  MarkBufferDirty(nbuf);
  if (index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0) && !state_.isBuild) {
    let recptr: XLogRecPtr = 0;
    // prepare WAL info
    xlrec.$m.setU32(xlrec.$o + 12 /* stateSrc.redirectXid */, state_.redirectXid);
    xlrec.$m.setBool(xlrec.$o + 16 /* stateSrc.isBuild */, state_.isBuild);
    xlrec.nMoves = nDelete & 0xffff;
    xlrec.replaceDead = replaceDead;
    xlrec.storesNulls = isNulls;
    xlrec.offnumParent = parent.offnum;
    xlrec.nodeI = parent.node & 0xffff;
    XLogBeginInsert();
    XLogRegisterData(xlrec, SizeOfSpgxlogMoveLeafs);
    XLogRegisterData(typed(toDelete, "u16"), 2 * nDelete >>> 0);
    XLogRegisterData(typed(toInsert, "u16"), 2 * nInsert >>> 0);
    XLogRegisterData(leafdata, leafptr - leafdata.$o >>> 0);
    XLogRegisterBuffer(0, current.buffer, REGBUF_STANDARD);
    XLogRegisterBuffer(1, nbuf, (REGBUF_STANDARD | (xlrec.newPage ? REGBUF_WILL_INIT : 0)) & 0xff);
    XLogRegisterBuffer(2, parent.buffer, REGBUF_STANDARD);
    recptr = XLogInsert(RM_SPGIST_ID, XLOG_SPGIST_MOVE_LEAFS);
    PageSetLSN(current.page, recptr);
    PageSetLSN(npage, recptr);
    PageSetLSN(parent.page, recptr);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // Update local free-space cache and release new buffer
  SpGistSetLastUsedPage(index, nbuf);
  UnlockReleaseBuffer(nbuf);
}

/**
 * Update previously-created redirection tuple with appropriate destination
 *
 * We use this when it's not convenient to know the destination first.
 * The tuple should have been made with the "impossible" destination of
 * the metapage.
 */
export function setRedirectionTuple(current: SPPageDesc, position: OffsetNumber, blkno: BlockNumber, offnum: OffsetNumber): void {
  let dt: SpGistDeadTupleData = null;
  dt = SpGistDeadTupleData.of(PageGetItem(current.page, PageGetItemId(current.page, position)));
  ItemPointerSet(dt.pointer, blkno, offnum);
}

/**
 * Test to see if the user-defined picksplit function failed to do its job,
 * ie, it put all the leaf tuples into the same node.
 * If so, randomly divide the tuples into several nodes (all with the same
 * label) and return true to select allTheSame mode for this inner tuple.
 *
 * (This code is also used to forcibly select allTheSame mode for nulls.)
 *
 * If we know that the leaf tuples wouldn't all fit on one page, then we
 * exclude the last tuple (which is the incoming new tuple that forced a split)
 * from the check to see if more than one node is used.  The reason for this
 * is that if the existing tuples are put into only one chain, then even if
 * we move them all to an empty page, there would still not be room for the
 * new tuple, so we'd get into an infinite loop of picksplit attempts.
 * Forcing allTheSame mode dodges this problem by ensuring the old tuples will
 * be split across pages.  (Exercise for the reader: figure out why this
 * fixes the problem even when there is only one old tuple.)
 */
export function checkAllTheSame(in_: spgPickSplitIn, out: spgPickSplitOut, tooBig: boolean, includeNew: Arr<boolean>): boolean {
  let theNode: number = 0;
  let limit: number = 0;
  let i: number = 0;
  // For the moment, assume we can include the new leaf tuple
  includeNew[0] = true;
  // If there's only the new leaf tuple, don't select allTheSame mode
  if (in_.nTuples <= 1) {
    return false;
  }
  // If tuple set doesn't fit on one page, ignore the new tuple in test
  limit = tooBig ? in_.nTuples - 1 : in_.nTuples;
  // Check to see if more than one node is populated
  theNode = out.mapTuplesToNodes[0];
  for (i = 1; i < limit; i++) {
    if (out.mapTuplesToNodes[i] !== theNode) {
      return false;
    }
  }
  // Nope, so override the picksplit function's decisions
  // If the new tuple is in its own node, it can't be included in split
  if (tooBig && out.mapTuplesToNodes[in_.nTuples - 1] !== theNode) {
    includeNew[0] = false;
  }
  out.nNodes = 8; // arbitrary number of child nodes
  // Random assignment of tuples to nodes (note we include new tuple)
  for (i = 0; i < in_.nTuples; i++) {
    out.mapTuplesToNodes[i] = i % out.nNodes;
  }
  // The opclass may not use node labels, but if it does, duplicate 'em
  if (out.nodeLabels) {
    const theLabel: Datum = out.nodeLabels[theNode];
    out.nodeLabels = newArray<Datum>(out.nNodes, 0);
    for (i = 0; i < out.nNodes; i++) {
      out.nodeLabels[i] = theLabel;
    }
  }
  // We don't touch the prefix or the leaf tuple datum assignments
  return true;
}

/**
 * current points to a leaf-tuple chain that we wanted to add newLeafTuple to,
 * but the chain has to be split because there's not enough room to add
 * newLeafTuple to its page.
 *
 * This function splits the leaf tuple set according to picksplit's rules,
 * creating one or more new chains that are spread across the current page
 * and an additional leaf page (we assume that two leaf pages will be
 * sufficient).  A new inner tuple is created, and the parent downlink
 * pointer is updated to point to that inner tuple instead of the leaf chain.
 *
 * On exit, current contains the address of the new inner tuple.
 *
 * Returns true if we successfully inserted newLeafTuple during this function,
 * false if caller still has to do it (meaning another picksplit operation is
 * probably needed).  Failure could occur if the picksplit result is fairly
 * unbalanced, or if newLeafTuple is just plain too big to fit on a page.
 * Because we force the picksplit result to be at least two chains, each
 * cycle will get rid of at least one leaf tuple from the chain, so the loop
 * will eventually terminate if lack of balance is the issue.  If the tuple
 * is too big, we assume that repeated picksplit operations will eventually
 * make it small enough by repeated prefix-stripping.  A broken opclass could
 * make this an infinite loop, though, so spgdoinsert() checks that the
 * leaf datums get smaller each time.
 */
export function doPickSplit(index: RelationData, state_: SpGistState, current: SPPageDesc, parent: SPPageDesc, newLeafTuple: SpGistLeafTupleData, level: number, isNulls: boolean, isNew: boolean): boolean {
  let $tmp: Ptr;
  let insertedNew: boolean = false;
  let procinfo: FmgrInfo = null;
  const includeNew = [false];
  let i: number = 0;
  let max: number = 0;
  let n: number = 0;
  let innerTuple: SpGistInnerTupleData = null;
  let node: IndexTupleData = null;
  let nodes: Arr<IndexTupleData> = null;
  let newInnerBuffer: Buffer = 0;
  let newLeafBuffer: Buffer = 0;
  let leafPageSelect: Ptr = null;
  let leafSizes: Arr<number> = null;
  let toDelete: Arr<OffsetNumber> = null;
  let toInsert: Arr<OffsetNumber> = null;
  let redirectTuplePos: OffsetNumber = InvalidOffsetNumber;
  let oldLeafs: Arr<SpGistLeafTupleData> = null;
  let newLeafs: Arr<SpGistLeafTupleData> = null;
  let spaceToDelete: number = 0;
  let currentFreeSpace: number = 0;
  let totalLeafSizes: number = 0;
  let allTheSame: boolean = false;
  let leafdata: Ptr = null;
  let leafptr$: Mem = null, leafptr = 0;
  let nToDelete: number = 0;
  let nToInsert: number = 0;
  let maxToInclude: number = 0;
  const in_ = new spgPickSplitIn();
  in_.level = level;
  // Allocate per-leaf-tuple work arrays with max possible size
  max = PageGetMaxOffsetNumber(current.page);
  n = max + 1;
  in_.datums = newArray<Datum>(n, 0);
  toDelete = numbers(Uint16Array, n);
  toInsert = numbers(Uint16Array, n);
  oldLeafs = newArray(n, null);
  newLeafs = newArray(n, null);
  leafPageSelect = palloc_mul(1, n);
  const xlrec = spgxlogPickSplit.alloc();
  xlrec.$m.setU32(xlrec.$o + 20 /* stateSrc.redirectXid */, state_.redirectXid);
  xlrec.$m.setBool(xlrec.$o + 24 /* stateSrc.isBuild */, state_.isBuild);
  // Form list of leaf tuples which will be distributed as split result;
  // also, count up the amount of space that will be freed from current.
  // (Note that in the non-root case, we won't actually delete the old
  // tuples, only replace them with redirects or placeholders.)
  nToInsert = 0;
  nToDelete = 0;
  spaceToDelete = 0;
  if (current.blkno === 1 || current.blkno === 2) {
    // We are splitting the root (which up to now is also a leaf page).
    // Its tuples are not linked, so scan sequentially to get them all. We
    // ignore the original value of current->offnum.
    for (i = FirstOffsetNumber; i <= max; i++) {
      let it: SpGistLeafTupleData = null;
      it = SpGistLeafTupleData.of(PageGetItem(current.page, PageGetItemId(current.page, i & 0xffff)));
      if ((it.tupstate | 0) === SPGIST_LIVE) {
        in_.datums[nToInsert] = isNulls ? 0 : fetch_att(it.$add((it.t_info & 0x8000 ? 1 : 0) ? 16 : 16), state_.attLeafType.attbyval, state_.attLeafType.attlen);
        oldLeafs[nToInsert] = it;
        nToInsert++;
        toDelete[nToDelete] = i & 0xffff;
        nToDelete++;
        // we will delete the tuple altogether, so count full space
        spaceToDelete = spaceToDelete + (it.size + ItemIdData.$size) | 0;
      } else {
        // tuples on root should be live
        throw elog(21, $c, 763, 'doPickSplit')("unexpected SPGiST tuple state: %d", it.tupstate | 0);
      }
    }
  } else {
    // Normal case, just collect the leaf tuples in the chain
    i = current.offnum;
    while (i !== InvalidOffsetNumber) {
      let it: SpGistLeafTupleData = null;
      it = SpGistLeafTupleData.of(PageGetItem(current.page, PageGetItemId(current.page, i & 0xffff)));
      if ((it.tupstate | 0) === SPGIST_LIVE) {
        in_.datums[nToInsert] = isNulls ? 0 : fetch_att(it.$add((it.t_info & 0x8000 ? 1 : 0) ? 16 : 16), state_.attLeafType.attbyval, state_.attLeafType.attlen);
        oldLeafs[nToInsert] = it;
        nToInsert++;
        toDelete[nToDelete] = i & 0xffff;
        nToDelete++;
        // we will not delete the tuple, only replace with dead
        spaceToDelete = spaceToDelete + (it.size - SGDTSIZE) | 0;
      } else if ((it.tupstate | 0) === SPGIST_DEAD) {
        // We could see a DEAD tuple as first/only chain item
        toDelete[nToDelete] = i & 0xffff;
        nToDelete++;
        // replacing it with redirect will save no space
      } else {
        throw elog(21, $c, 799, 'doPickSplit')("unexpected SPGiST tuple state: %d", it.tupstate | 0);
      }
      i = it.t_info & 0x3fff;
    }
  }
  in_.nTuples = nToInsert;
  // We may not actually insert new tuple because another picksplit may be
  // necessary due to too large value, but we will try to allocate enough
  // space to include it; and in any case it has to be included in the input
  // for the picksplit function.  So don't increment nToInsert yet.
  in_.datums[in_.nTuples] = isNulls ? 0 : fetch_att(newLeafTuple.$add((newLeafTuple.t_info & 0x8000 ? 1 : 0) ? 16 : 16), state_.attLeafType.attbyval, state_.attLeafType.attlen);
  oldLeafs[in_.nTuples] = newLeafTuple;
  in_.nTuples++;
  const out = new spgPickSplitOut();
  const leafIsnulls = newArray(32, false);
  const leafDatums = newArray<Datum>(32, 0);
  if (!isNulls) {
    // Perform split using user-defined method.
    procinfo = index_getprocinfo(index, 1, SPGIST_PICKSPLIT_PROC);
    FunctionCall2Coll(procinfo, index.rd_indcollation[0], in_ ?? 0, out ?? 0);
    // Form new leaf tuples and count up the total space needed.
    totalLeafSizes = 0;
    for (i = 0; i < in_.nTuples; i++) {
      if (state_.leafTupDesc.natts > 1) {
        spgDeformLeafTuple(oldLeafs[i], state_.leafTupDesc, leafDatums, leafIsnulls, isNulls);
      }
      leafDatums[spgKeyColumn] = out.leafTupleDatums[i];
      leafIsnulls[spgKeyColumn] = false;
      newLeafs[i] = spgFormLeafTuple(state_, oldLeafs[i].heapPtr, leafDatums, leafIsnulls);
      totalLeafSizes = totalLeafSizes + (newLeafs[i].size + ItemIdData.$size) | 0;
    }
  } else {
    // Perform dummy split that puts all tuples into one node.
    // checkAllTheSame will override this and force allTheSame mode.
    out.hasPrefix = false;
    out.nNodes = 1;
    out.nodeLabels = null;
    out.mapTuplesToNodes = numbers(Int32Array, in_.nTuples);
    // Form new leaf tuples and count up the total space needed.
    totalLeafSizes = 0;
    for (i = 0; i < in_.nTuples; i++) {
      if (state_.leafTupDesc.natts > 1) {
        spgDeformLeafTuple(oldLeafs[i], state_.leafTupDesc, leafDatums, leafIsnulls, isNulls);
      }
      // Nulls tree can contain only null key values.
      leafDatums[spgKeyColumn] = 0;
      leafIsnulls[spgKeyColumn] = true;
      newLeafs[i] = spgFormLeafTuple(state_, oldLeafs[i].heapPtr, leafDatums, leafIsnulls);
      totalLeafSizes = totalLeafSizes + (newLeafs[i].size + ItemIdData.$size) | 0;
    }
  }
  // Check to see if the picksplit function failed to separate the values,
  // ie, it put them all into the same child node.  If so, select allTheSame
  // mode and create a random split instead.  See comments for
  // checkAllTheSame as to why we need to know if the new leaf tuples could
  // fit on one page.
  allTheSame = checkAllTheSame(in_, out, totalLeafSizes > SPGIST_PAGE_CAPACITY, includeNew);
  // If checkAllTheSame decided we must exclude the new tuple, don't
  // consider it any further.
  if (includeNew[0]) {
    maxToInclude = in_.nTuples;
  } else {
    maxToInclude = in_.nTuples - 1;
    totalLeafSizes = totalLeafSizes - (newLeafs[in_.nTuples - 1].size + ItemIdData.$size) | 0;
  }
  // Allocate per-node work arrays.  Since checkAllTheSame could replace
  // out.nNodes with a value larger than the number of tuples on the input
  // page, we can't allocate these arrays before here.
  nodes = newArray(out.nNodes, null);
  leafSizes = numbers(Int32Array, out.nNodes);
  // Form nodes of inner tuple and inner tuple itself
  for (i = 0; i < out.nNodes; i++) {
    let label: Datum = 0;
    const labelisnull: boolean = out.nodeLabels === null;
    if (!labelisnull) {
      label = out.nodeLabels[i];
    }
    nodes[i] = spgFormNodeTuple(state_, label, labelisnull);
  }
  innerTuple = spgFormInnerTuple(state_, out.hasPrefix, out.prefixDatum, out.nNodes, nodes);
  innerTuple.allTheSame = +allTheSame;
  // Update nodes[] array to point into the newly formed innerTuple, so that
  // we can adjust their downlinks below.
  for (i = 0, node = IndexTupleData.from(innerTuple, 8 + (innerTuple.prefixSize | 0)); i < (innerTuple.nNodes | 0); i++, node = IndexTupleData.from(node, IndexTupleSize(node))) {
    nodes[i] = node;
  }
  // Re-scan new leaf tuples and count up the space needed under each node.
  for (i = 0; i < maxToInclude; i++) {
    n = out.mapTuplesToNodes[i];
    if (n < 0 || n >= out.nNodes) {
      throw elog(21, $c, 953, 'doPickSplit')("inconsistent result of SPGiST picksplit function");
    }
    leafSizes[n] = leafSizes[n] + (newLeafs[i].size + ItemIdData.$size) | 0;
  }
  // To perform the split, we must insert a new inner tuple, which can't go
  // on a leaf page; and unless we are splitting the root page, we must then
  // update the parent tuple's downlink to point to the inner tuple.  If
  // there is room, we'll put the new inner tuple on the same page as the
  // parent tuple, otherwise we need another non-leaf buffer. But if the
  // parent page is the root, we can't add the new inner tuple there,
  // because the root page must have only one inner tuple.
  xlrec.initInner = false;
  if (parent.buffer !== InvalidBuffer && !(parent.blkno === 1 || parent.blkno === 2) && PageGetExactFreeSpace(parent.page) + (SpGistPageOpaqueData.of((PageValidateSpecialPointer(parent.page), parent.page.$add(PageHeaderData.of(parent.page).pd_special))).nPlaceholder < 1 ? SpGistPageOpaqueData.of((PageValidateSpecialPointer(parent.page), parent.page.$add(PageHeaderData.of(parent.page).pd_special))).nPlaceholder : 1) * 20 >= innerTuple.size + ItemIdData.$size) {
    // New inner tuple will fit on parent page
    newInnerBuffer = parent.buffer;
  } else if (parent.buffer !== InvalidBuffer) {
    // Send tuple to page with next triple parity (see README)
    newInnerBuffer = SpGistGetBuffer(index, (((parent.blkno + 1) >>> 0) % 3 | (isNulls ? GBUF_NULLS : 0) >>> 0) >>> 0 | 0, innerTuple.size + ItemIdData.$size | 0, refAt(xlrec, 10, "bool"));
  } else {
    // Root page split ... inner tuple will go to root page
    newInnerBuffer = InvalidBuffer;
  }
  // The new leaf tuples converted from the existing ones should require the
  // same or less space, and therefore should all fit onto one page
  // (although that's not necessarily the current page, since we can't
  // delete the old tuples but only replace them with placeholders).
  // However, the incoming new tuple might not also fit, in which case we
  // might need another picksplit cycle to reduce it some more.
  //
  // If there's not room to put everything back onto the current page, then
  // we decide on a per-node basis which tuples go to the new page. (We do
  // it like that because leaf tuple chains can't cross pages, so we must
  // place all leaf tuples belonging to the same parent node on the same
  // page.)
  //
  // If we are splitting the root page (turning it from a leaf page into an
  // inner page), then no leaf tuples can go back to the current page; they
  // must all go somewhere else.
  if (!(current.blkno === 1 || current.blkno === 2)) {
    currentFreeSpace = PageGetExactFreeSpace(current.page) + spaceToDelete | 0;
  } else {
    currentFreeSpace = 0; // prevent assigning any tuples to current
  }
  xlrec.initDest = false;
  if (totalLeafSizes <= currentFreeSpace) {
    // All the leaf tuples will fit on current page
    newLeafBuffer = InvalidBuffer;
    // mark new leaf tuple as included in insertions, if allowed
    if (includeNew[0]) {
      nToInsert++;
      insertedNew = true;
    }
    for (i = 0; i < nToInsert; i++) {
      leafPageSelect.$m.u8[leafPageSelect.$o + i] = 0; // signifies current page
    }
  } else if (in_.nTuples === 1 && totalLeafSizes > SPGIST_PAGE_CAPACITY) {
    // We're trying to split up a long value by repeated suffixing, but
    // it's not going to fit yet.  Don't bother allocating a second leaf
    // buffer that we won't be able to use.
    newLeafBuffer = InvalidBuffer;
  } else {
    // We will need another leaf page
    let nodePageSelect: Ptr = null;
    let curspace: number = 0;
    let newspace: number = 0;
    newLeafBuffer = SpGistGetBuffer(index, GBUF_LEAF | (isNulls ? GBUF_NULLS : 0), (totalLeafSizes < 8160 ? totalLeafSizes : 8160) | 0, refAt(xlrec, 7, "bool"));
    // Attempt to assign node groups to the two pages.  We might fail to
    // do so, even if totalLeafSizes is less than the available space,
    // because we can't split a group across pages.
    nodePageSelect = palloc_mul(1, out.nNodes);
    curspace = currentFreeSpace;
    newspace = PageGetExactFreeSpace(BufferGetPage(newLeafBuffer)) | 0;
    for (i = 0; i < out.nNodes; i++) {
      if (leafSizes[i] <= curspace) {
        nodePageSelect.$m.u8[nodePageSelect.$o + i] = 0; // signifies current page
        curspace -= leafSizes[i];
      } else {
        nodePageSelect.$m.u8[nodePageSelect.$o + i] = 1; // signifies new leaf page
        newspace -= leafSizes[i];
      }
    }
    if (curspace >= 0 && newspace >= 0) {
      // Successful assignment, so we can include the new leaf tuple
      if (includeNew[0]) {
        nToInsert++;
        insertedNew = true;
      }
    } else if (includeNew[0]) {
      // We must exclude the new leaf tuple from the split
      const nodeOfNewTuple: number = out.mapTuplesToNodes[in_.nTuples - 1];
      leafSizes[nodeOfNewTuple] = leafSizes[nodeOfNewTuple] - (newLeafs[in_.nTuples - 1].size + ItemIdData.$size) | 0;
      // Repeat the node assignment process --- should succeed now
      curspace = currentFreeSpace;
      newspace = PageGetExactFreeSpace(BufferGetPage(newLeafBuffer)) | 0;
      for (i = 0; i < out.nNodes; i++) {
        if (leafSizes[i] <= curspace) {
          nodePageSelect.$m.u8[nodePageSelect.$o + i] = 0; // signifies current page
          curspace -= leafSizes[i];
        } else {
          nodePageSelect.$m.u8[nodePageSelect.$o + i] = 1; // signifies new leaf page
          newspace -= leafSizes[i];
        }
      }
      if (curspace < 0 || newspace < 0) {
        throw elog(21, $c, 1108, 'doPickSplit')("failed to divide leaf tuple groups across pages");
      }
    } else {
      // oops, we already excluded new tuple ... should not get here
      throw elog(21, $c, 1113, 'doPickSplit')("failed to divide leaf tuple groups across pages");
    }
    // Expand the per-node assignments to be shown per leaf tuple
    for (i = 0; i < nToInsert; i++) {
      n = out.mapTuplesToNodes[i];
      leafPageSelect.$m.u8[leafPageSelect.$o + i] = nodePageSelect.$m.u8[nodePageSelect.$o + n];
    }
  }
  // Start preparing WAL record
  xlrec.nDelete = 0;
  xlrec.initSrc = isNew;
  xlrec.storesNulls = isNulls;
  xlrec.isRootSplit = current.blkno === 1 || current.blkno === 2;
  leafdata = (leafptr$ = memOf($tmp = palloc(totalLeafSizes)), leafptr = offOf($tmp), $tmp);
  // Here we begin making the changes to the target pages
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // Delete old leaf tuples from current buffer, except when we're splitting
  // the root; in that case there's no need because we'll re-init the page
  // below.  We do this first to make room for reinserting new leaf tuples.
  if (!(current.blkno === 1 || current.blkno === 2)) {
    // Init buffer instead of deleting individual tuples, but only if
    // there aren't any other live tuples and only during build; otherwise
    // we need to set a redirection tuple for concurrent scans.
    if (state_.isBuild && nToDelete + SpGistPageOpaqueData.of((PageValidateSpecialPointer(current.page), current.page.$add(PageHeaderData.of(current.page).pd_special))).nPlaceholder === PageGetMaxOffsetNumber(current.page)) {
      SpGistInitBuffer(current.buffer, (SPGIST_LEAF | (isNulls ? SPGIST_NULLS : 0)) & 0xffff);
      xlrec.initSrc = true;
    } else if (isNew) {
      // don't expose the freshly init'd buffer as a backup block
    } else {
      xlrec.nDelete = nToDelete & 0xffff;
      if (!state_.isBuild) {
        // Need to create redirect tuple (it will point to new inner
        // tuple) but right now the new tuple's location is not known
        // yet.  So, set the redirection pointer to "impossible" value
        // and remember its position to update tuple later.
        if (nToDelete > 0) {
          redirectTuplePos = toDelete[0];
        }
        spgPageIndexMultiDelete(state_, current.page, toDelete, nToDelete, SPGIST_REDIRECT, SPGIST_PLACEHOLDER, SPGIST_METAPAGE_BLKNO, FirstOffsetNumber);
      } else {
        // During index build there is not concurrent searches, so we
        // don't need to create redirection tuple.
        spgPageIndexMultiDelete(state_, current.page, toDelete, nToDelete, SPGIST_PLACEHOLDER, SPGIST_PLACEHOLDER, InvalidBlockNumber, InvalidOffsetNumber);
      }
    }
  }
  const startOffsets = new Uint16Array(2);
  // Put leaf tuples on proper pages, and update downlinks in innerTuple's
  // nodes.
  startOffsets[0] = startOffsets[1] = InvalidOffsetNumber;
  for (i = 0; i < nToInsert; i++) {
    const it: SpGistLeafTupleData = newLeafs[i];
    let leafBuffer: Buffer = 0;
    let leafBlock: BlockNumber = 0;
    let newoffset: OffsetNumber = 0;
    // Which page is it going to?
    leafBuffer = leafPageSelect.$m.u8[leafPageSelect.$o + i] ? newLeafBuffer : current.buffer;
    leafBlock = BufferGetBlockNumber(leafBuffer);
    // Link tuple into correct chain for its node
    n = out.mapTuplesToNodes[i];
    if (ItemPointerIsValid(nodes[n])) {
      it.t_info = (it.t_info & 0xc000 | ItemPointerGetOffsetNumber(nodes[n]) & 0x3fff) & 0xffff;
    } else {
      it.t_info = (it.t_info & 0xc000 | 0) & 0xffff;
    }
    // Insert it on page
    newoffset = SpGistPageAddNewItem(state_, BufferGetPage(leafBuffer), it, it.size, subArr(startOffsets, leafPageSelect.$m.u8[leafPageSelect.$o + i]), false);
    toInsert[i] = newoffset;
    // ... and complete the chain linking
    ItemPointerSet(nodes[n], leafBlock, newoffset);
    // Also copy leaf tuple into WAL data
    memcpy(ptrTo(leafptr$, leafptr), newLeafs[i], newLeafs[i].size);
    leafptr += newLeafs[i].size | 0;
  }
  // We're done modifying the other leaf buffer (if any), so mark it dirty.
  // current->buffer will be marked below, after we're entirely done
  // modifying it.
  if (newLeafBuffer !== InvalidBuffer) {
    MarkBufferDirty(newLeafBuffer);
  }
  let saveCurrent = new SPPageDesc();
  // Remember current buffer, since we're about to change "current"
  saveCurrent.$set(current);
  // Store the new innerTuple
  if (newInnerBuffer === parent.buffer && newInnerBuffer !== InvalidBuffer) {
    // new inner tuple goes to parent page
    // Repoint "current" at the new inner tuple
    current.blkno = parent.blkno;
    current.buffer = parent.buffer;
    current.page = parent.page;
    xlrec.offnumInner = current.offnum = SpGistPageAddNewItem(state_, current.page, innerTuple, innerTuple.size, null, false);
    // Update parent node link and mark parent page dirty
    xlrec.innerIsParent = true;
    xlrec.offnumParent = parent.offnum;
    xlrec.nodeI = parent.node & 0xffff;
    saveNodeLink(index, parent, current.blkno, current.offnum);
    // Update redirection link (in old current buffer)
    if (redirectTuplePos !== InvalidOffsetNumber) {
      setRedirectionTuple(saveCurrent, redirectTuplePos, current.blkno, current.offnum);
    }
    // Done modifying old current buffer, mark it dirty
    MarkBufferDirty(saveCurrent.buffer);
  } else if (parent.buffer !== InvalidBuffer) {
    // new inner tuple will be stored on a new page
    // Repoint "current" at the new inner tuple
    current.buffer = newInnerBuffer;
    current.blkno = BufferGetBlockNumber(current.buffer);
    current.page = BufferGetPage(current.buffer);
    xlrec.offnumInner = current.offnum = SpGistPageAddNewItem(state_, current.page, innerTuple, innerTuple.size, null, false);
    // Done modifying new current buffer, mark it dirty
    MarkBufferDirty(current.buffer);
    // Update parent node link and mark parent page dirty
    xlrec.innerIsParent = parent.buffer === current.buffer;
    xlrec.offnumParent = parent.offnum;
    xlrec.nodeI = parent.node & 0xffff;
    saveNodeLink(index, parent, current.blkno, current.offnum);
    // Update redirection link (in old current buffer)
    if (redirectTuplePos !== InvalidOffsetNumber) {
      setRedirectionTuple(saveCurrent, redirectTuplePos, current.blkno, current.offnum);
    }
    // Done modifying old current buffer, mark it dirty
    MarkBufferDirty(saveCurrent.buffer);
  } else {
    // Splitting root page, which was a leaf but now becomes inner page
    // (and so "current" continues to point at it)
    SpGistInitBuffer(current.buffer, (isNulls ? SPGIST_NULLS : 0) & 0xffff);
    xlrec.initInner = true;
    xlrec.innerIsParent = false;
    xlrec.offnumInner = current.offnum = PageAddItemExtended(current.page, innerTuple, innerTuple.size, 0, 0);
    if (current.offnum !== FirstOffsetNumber) {
      throw elog(21, $c, 1342, 'doPickSplit')("failed to add item of size %u to SPGiST index page", innerTuple.size);
    }
    // No parent link to update, nor redirection to do
    xlrec.offnumParent = InvalidOffsetNumber;
    xlrec.nodeI = 0;
    // Done modifying new current buffer, mark it dirty
    MarkBufferDirty(current.buffer);
    // saveCurrent doesn't represent a different buffer
    saveCurrent.buffer = InvalidBuffer;
  }
  if (index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0) && !state_.isBuild) {
    let recptr: XLogRecPtr = 0;
    let flags: number = 0;
    XLogBeginInsert();
    xlrec.nInsert = nToInsert & 0xffff;
    XLogRegisterData(xlrec, SizeOfSpgxlogPickSplit);
    XLogRegisterData(typed(toDelete, "u16"), 2 * xlrec.nDelete >>> 0);
    XLogRegisterData(typed(toInsert, "u16"), 2 * xlrec.nInsert >>> 0);
    XLogRegisterData(leafPageSelect, 1 * xlrec.nInsert >>> 0);
    XLogRegisterData(innerTuple, innerTuple.size);
    XLogRegisterData(leafdata, leafptr - leafdata.$o >>> 0);
    // Old leaf page
    if (BufferIsValid(saveCurrent.buffer)) {
      flags = REGBUF_STANDARD;
      if (xlrec.initSrc) {
        flags |= REGBUF_WILL_INIT;
      }
      XLogRegisterBuffer(0, saveCurrent.buffer, flags & 0xff);
    }
    // New leaf page
    if (BufferIsValid(newLeafBuffer)) {
      flags = REGBUF_STANDARD;
      if (xlrec.initDest) {
        flags |= REGBUF_WILL_INIT;
      }
      XLogRegisterBuffer(1, newLeafBuffer, flags & 0xff);
    }
    // Inner page
    flags = REGBUF_STANDARD;
    if (xlrec.initInner) {
      flags |= REGBUF_WILL_INIT;
    }
    XLogRegisterBuffer(2, current.buffer, flags & 0xff);
    // Parent page, if different from inner page
    if (parent.buffer !== InvalidBuffer) {
      if (parent.buffer !== current.buffer) {
        XLogRegisterBuffer(3, parent.buffer, REGBUF_STANDARD);
      } else {
      }
    }
    // Issue the WAL record
    recptr = XLogInsert(RM_SPGIST_ID, XLOG_SPGIST_PICKSPLIT);
    // Update page LSNs on all affected pages
    if (newLeafBuffer !== InvalidBuffer) {
      const page: Ptr = BufferGetPage(newLeafBuffer);
      PageSetLSN(page, recptr);
    }
    if (saveCurrent.buffer !== InvalidBuffer) {
      const page: Ptr = BufferGetPage(saveCurrent.buffer);
      PageSetLSN(page, recptr);
    }
    PageSetLSN(current.page, recptr);
    if (parent.buffer !== InvalidBuffer) {
      PageSetLSN(parent.page, recptr);
    }
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // Update local free-space cache and unlock buffers
  if (newLeafBuffer !== InvalidBuffer) {
    SpGistSetLastUsedPage(index, newLeafBuffer);
    UnlockReleaseBuffer(newLeafBuffer);
  }
  if (saveCurrent.buffer !== InvalidBuffer) {
    SpGistSetLastUsedPage(index, saveCurrent.buffer);
    UnlockReleaseBuffer(saveCurrent.buffer);
  }
  return insertedNew;
}

/** spgMatchNode action: descend to N'th child node of current inner tuple */
export function spgMatchNodeAction(index: RelationData, state_: SpGistState, innerTuple: SpGistInnerTupleData, current: SPPageDesc, parent: SPPageDesc, nodeN: number): void {
  let i: number = 0;
  let node: IndexTupleData = null;
  // Release previous parent buffer if any
  if (parent.buffer !== InvalidBuffer && parent.buffer !== current.buffer) {
    SpGistSetLastUsedPage(index, parent.buffer);
    UnlockReleaseBuffer(parent.buffer);
  }
  // Repoint parent to specified node of current inner tuple
  parent.blkno = current.blkno;
  parent.buffer = current.buffer;
  parent.page = current.page;
  parent.offnum = current.offnum;
  parent.node = nodeN;
  // Locate that node
  for (i = 0, node = IndexTupleData.from(innerTuple, 8 + (innerTuple.prefixSize | 0)); i < (innerTuple.nNodes | 0); i++, node = IndexTupleData.from(node, IndexTupleSize(node))) {
    if (i === nodeN) {
      break;
    }
  }
  if (i !== nodeN) {
    throw elog(21, $c, 1485, 'spgMatchNodeAction')("failed to find requested node %d in SPGiST inner tuple", nodeN);
  }
  // Point current to the downlink location, if any
  if (ItemPointerIsValid(node)) {
    current.blkno = ItemPointerGetBlockNumber(node);
    current.offnum = ItemPointerGetOffsetNumber(node);
  } else {
    // Downlink is empty, so we'll need to find a new page
    current.blkno = InvalidBlockNumber;
    current.offnum = InvalidOffsetNumber;
  }
  current.buffer = InvalidBuffer;
  current.page = null;
}

/** spgAddNode action: add a node to the inner tuple at current */
export function spgAddNodeAction(index: RelationData, state_: SpGistState, innerTuple: SpGistInnerTupleData, current: SPPageDesc, parent: SPPageDesc, nodeN: number, nodeLabel: Datum): void {
  let newInnerTuple: SpGistInnerTupleData = null;
  // Should not be applied to nulls
  // Construct new inner tuple with additional node
  newInnerTuple = addNode(state_, innerTuple, nodeLabel, nodeN);
  const xlrec = spgxlogAddNode.alloc();
  // Prepare WAL record
  xlrec.$m.setU32(xlrec.$o + 12 /* stateSrc.redirectXid */, state_.redirectXid);
  xlrec.$m.setBool(xlrec.$o + 16 /* stateSrc.isBuild */, state_.isBuild);
  xlrec.offnum = current.offnum;
  // we don't fill these unless we need to change the parent downlink
  xlrec.parentBlk = -1;
  xlrec.offnumParent = InvalidOffsetNumber;
  xlrec.nodeI = 0;
  // we don't fill these unless tuple has to be moved
  xlrec.offnumNew = InvalidOffsetNumber;
  xlrec.newPage = false;
  if (PageGetExactFreeSpace(current.page) >= newInnerTuple.size - innerTuple.size) {
    // We can replace the inner tuple by new version in-place
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    PageIndexTupleDelete(current.page, current.offnum);
    if (PageAddItemExtended(current.page, newInnerTuple, newInnerTuple.size, current.offnum, 0) !== current.offnum) {
      throw elog(21, $c, 1548, 'spgAddNodeAction')("failed to add item of size %u to SPGiST index page", newInnerTuple.size);
    }
    MarkBufferDirty(current.buffer);
    if (index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0) && !state_.isBuild) {
      let recptr: XLogRecPtr = 0;
      XLogBeginInsert();
      XLogRegisterData(xlrec, spgxlogAddNode.$size);
      XLogRegisterData(newInnerTuple, newInnerTuple.size);
      XLogRegisterBuffer(0, current.buffer, REGBUF_STANDARD);
      recptr = XLogInsert(RM_SPGIST_ID, XLOG_SPGIST_ADD_NODE);
      PageSetLSN(current.page, recptr);
    }
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
  } else {
    // move inner tuple to another page, and update parent
    let dt: SpGistDeadTupleData = null;
    // It should not be possible to get here for the root page, since we
    // allow only one inner tuple on the root page, and spgFormInnerTuple
    // always checks that inner tuples don't exceed the size of a page.
    if (current.blkno === 1 || current.blkno === 2) {
      throw elog(21, $c, 1584, 'spgAddNodeAction')("cannot enlarge root tuple any more");
    }
    let saveCurrent = new SPPageDesc();
    saveCurrent.$set(current);
    xlrec.offnumParent = parent.offnum;
    xlrec.nodeI = parent.node & 0xffff;
    // obtain new buffer with the same parity as current, since it will be
    // a child of same parent tuple
    current.buffer = SpGistGetBuffer(index, current.blkno % 3 | 0, newInnerTuple.size + ItemIdData.$size | 0, refAt(xlrec, 4, "bool"));
    current.blkno = BufferGetBlockNumber(current.buffer);
    current.page = BufferGetPage(current.buffer);
    // Let's just make real sure new current isn't same as old.  Right now
    // that's impossible, but if SpGistGetBuffer ever got smart enough to
    // delete placeholder tuples before checking space, maybe it wouldn't
    // be impossible.  The case would appear to work except that WAL
    // replay would be subtly wrong, so I think a mere assert isn't enough
    // here.
    if (current.blkno === saveCurrent.blkno) {
      throw elog(21, $c, 1612, 'spgAddNodeAction')("SPGiST new buffer shouldn't be same as old buffer");
    }
    // New current and parent buffer will both be modified; but note that
    // parent buffer could be same as either new or old current.
    if (parent.buffer === saveCurrent.buffer) {
      xlrec.parentBlk = 0;
    } else if (parent.buffer === current.buffer) {
      xlrec.parentBlk = 1;
    } else {
      xlrec.parentBlk = 2;
    }
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    // insert new ...
    xlrec.offnumNew = current.offnum = SpGistPageAddNewItem(state_, current.page, newInnerTuple, newInnerTuple.size, null, false);
    MarkBufferDirty(current.buffer);
    // update parent's downlink and mark parent page dirty
    saveNodeLink(index, parent, current.blkno, current.offnum);
    // Replace old tuple with a placeholder or redirection tuple.  Unless
    // doing an index build, we have to insert a redirection tuple for
    // possible concurrent scans.  We can't just delete it in any case,
    // because that could change the offsets of other tuples on the page,
    // breaking downlinks from their parents.
    if (state_.isBuild) {
      dt = spgFormDeadTuple(state_, SPGIST_PLACEHOLDER, InvalidBlockNumber, InvalidOffsetNumber);
    } else {
      dt = spgFormDeadTuple(state_, SPGIST_REDIRECT, current.blkno, current.offnum);
    }
    PageIndexTupleDelete(saveCurrent.page, saveCurrent.offnum);
    if (PageAddItemExtended(saveCurrent.page, dt, dt.size, saveCurrent.offnum, 0) !== saveCurrent.offnum) {
      throw elog(21, $c, 1656, 'spgAddNodeAction')("failed to add item of size %u to SPGiST index page", dt.size | 0);
    }
    if (state_.isBuild) {
      SpGistPageOpaqueData.of((PageValidateSpecialPointer(saveCurrent.page), saveCurrent.page.$add(PageHeaderData.of(saveCurrent.page).pd_special))).nPlaceholder++;
    } else {
      SpGistPageOpaqueData.of((PageValidateSpecialPointer(saveCurrent.page), saveCurrent.page.$add(PageHeaderData.of(saveCurrent.page).pd_special))).nRedirection++;
    }
    MarkBufferDirty(saveCurrent.buffer);
    if (index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0) && !state_.isBuild) {
      let recptr: XLogRecPtr = 0;
      let flags: number = 0;
      XLogBeginInsert();
      // orig page
      XLogRegisterBuffer(0, saveCurrent.buffer, REGBUF_STANDARD);
      // new page
      flags = REGBUF_STANDARD;
      if (xlrec.newPage) {
        flags |= REGBUF_WILL_INIT;
      }
      XLogRegisterBuffer(1, current.buffer, flags & 0xff);
      // parent page (if different from orig and new)
      if (xlrec.parentBlk === 2) {
        XLogRegisterBuffer(2, parent.buffer, REGBUF_STANDARD);
      }
      XLogRegisterData(xlrec, spgxlogAddNode.$size);
      XLogRegisterData(newInnerTuple, newInnerTuple.size);
      recptr = XLogInsert(RM_SPGIST_ID, XLOG_SPGIST_ADD_NODE);
      // we don't bother to check if any of these are redundant
      PageSetLSN(current.page, recptr);
      PageSetLSN(parent.page, recptr);
      PageSetLSN(saveCurrent.page, recptr);
    }
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
    // Release saveCurrent if it's not same as current or parent
    if (saveCurrent.buffer !== current.buffer && saveCurrent.buffer !== parent.buffer) {
      SpGistSetLastUsedPage(index, saveCurrent.buffer);
      UnlockReleaseBuffer(saveCurrent.buffer);
    }
  }
}

/** spgSplitNode action: split inner tuple at current into prefix and postfix */
export function spgSplitNodeAction(index: RelationData, state_: SpGistState, innerTuple: SpGistInnerTupleData, current: SPPageDesc, out: spgChooseOut): void {
  let prefixTuple: SpGistInnerTupleData = null;
  let postfixTuple: SpGistInnerTupleData = null;
  let node: IndexTupleData = null;
  let nodes: Arr<IndexTupleData> = null;
  let postfixBlkno: BlockNumber = 0;
  let postfixOffset: OffsetNumber = 0;
  let i: number = 0;
  let newBuffer: Buffer = InvalidBuffer;
  // Should not be applied to nulls
  // Check opclass gave us sane values
  if (out.result.splitTuple.prefixNNodes <= 0 || out.result.splitTuple.prefixNNodes > SGITMAXNNODES) {
    throw elog(21, $c, 1731, 'spgSplitNodeAction')("invalid number of prefix nodes: %d", out.result.splitTuple.prefixNNodes);
  }
  if (out.result.splitTuple.childNodeN < 0 || out.result.splitTuple.childNodeN >= out.result.splitTuple.prefixNNodes) {
    throw elog(21, $c, 1736, 'spgSplitNodeAction')("invalid child node number: %d", out.result.splitTuple.childNodeN);
  }
  // Construct new prefix tuple with requested number of nodes.  We'll fill
  // in the childNodeN'th node's downlink below.
  nodes = newArray(out.result.splitTuple.prefixNNodes, null);
  for (i = 0; i < out.result.splitTuple.prefixNNodes; i++) {
    let label: Datum = 0;
    let labelisnull: boolean = false;
    labelisnull = out.result.splitTuple.prefixNodeLabels === null;
    if (!labelisnull) {
      label = out.result.splitTuple.prefixNodeLabels[i];
    }
    nodes[i] = spgFormNodeTuple(state_, label, labelisnull);
  }
  prefixTuple = spgFormInnerTuple(state_, out.result.splitTuple.prefixHasPrefix, out.result.splitTuple.prefixPrefixDatum, out.result.splitTuple.prefixNNodes, nodes);
  // it must fit in the space that innerTuple now occupies
  if (prefixTuple.size > innerTuple.size) {
    throw elog(21, $c, 1764, 'spgSplitNodeAction')("SPGiST inner-tuple split must not produce longer prefix");
  }
  // Construct new postfix tuple, containing all nodes of innerTuple with
  // same node datums, but with the prefix specified by the picksplit
  // function.
  nodes = newArray(innerTuple.nNodes, null);
  for (i = 0, node = IndexTupleData.from(innerTuple, 8 + (innerTuple.prefixSize | 0)); i < (innerTuple.nNodes | 0); i++, node = IndexTupleData.from(node, IndexTupleSize(node))) {
    nodes[i] = node;
  }
  postfixTuple = spgFormInnerTuple(state_, out.result.splitTuple.postfixHasPrefix, out.result.splitTuple.postfixPrefixDatum, innerTuple.nNodes | 0, nodes);
  // Postfix tuple is allTheSame if original tuple was
  postfixTuple.allTheSame = innerTuple.allTheSame;
  const xlrec = spgxlogSplitTuple.alloc();
  // prep data for WAL record
  xlrec.newPage = false;
  // If we can't fit both tuples on the current page, get a new page for the
  // postfix tuple.  In particular, can't split to the root page.
  //
  // For the space calculation, note that prefixTuple replaces innerTuple
  // but postfixTuple will be a new entry.
  if (current.blkno === 1 || current.blkno === 2 || PageGetExactFreeSpace(current.page) + (SpGistPageOpaqueData.of((PageValidateSpecialPointer(current.page), current.page.$add(PageHeaderData.of(current.page).pd_special))).nPlaceholder < 1 ? SpGistPageOpaqueData.of((PageValidateSpecialPointer(current.page), current.page.$add(PageHeaderData.of(current.page).pd_special))).nPlaceholder : 1) * 20 + innerTuple.size < prefixTuple.size + postfixTuple.size + ItemIdData.$size) {
    // Choose page with next triple parity, because postfix tuple is a
    // child of prefix one
    newBuffer = SpGistGetBuffer(index, ((current.blkno + 1) >>> 0) % 3 | 0, postfixTuple.size + ItemIdData.$size | 0, refAt(xlrec, 4, "bool"));
  }
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // Replace old tuple by prefix tuple
  PageIndexTupleDelete(current.page, current.offnum);
  xlrec.offnumPrefix = PageAddItemExtended(current.page, prefixTuple, prefixTuple.size, current.offnum, 0);
  if (xlrec.offnumPrefix !== current.offnum) {
    throw elog(21, $c, 1819, 'spgSplitNodeAction')("failed to add item of size %u to SPGiST index page", prefixTuple.size);
  }
  // put postfix tuple into appropriate page
  if (newBuffer === InvalidBuffer) {
    postfixBlkno = current.blkno;
    xlrec.offnumPostfix = postfixOffset = SpGistPageAddNewItem(state_, current.page, postfixTuple, postfixTuple.size, null, false);
    xlrec.postfixBlkSame = true;
  } else {
    postfixBlkno = BufferGetBlockNumber(newBuffer);
    xlrec.offnumPostfix = postfixOffset = SpGistPageAddNewItem(state_, BufferGetPage(newBuffer), postfixTuple, postfixTuple.size, null, false);
    MarkBufferDirty(newBuffer);
    xlrec.postfixBlkSame = false;
  }
  // And set downlink pointer in the prefix tuple to point to postfix tuple.
  // (We can't avoid this step by doing the above two steps in opposite
  // order, because there might not be enough space on the page to insert
  // the postfix tuple first.)  We have to update the local copy of the
  // prefixTuple too, because that's what will be written to WAL.
  spgUpdateNodeLink(prefixTuple, out.result.splitTuple.childNodeN, postfixBlkno, postfixOffset);
  prefixTuple = SpGistInnerTupleData.of(PageGetItem(current.page, PageGetItemId(current.page, current.offnum)));
  spgUpdateNodeLink(prefixTuple, out.result.splitTuple.childNodeN, postfixBlkno, postfixOffset);
  MarkBufferDirty(current.buffer);
  if (index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0) && !state_.isBuild) {
    let recptr: XLogRecPtr = 0;
    XLogBeginInsert();
    XLogRegisterData(xlrec, spgxlogSplitTuple.$size);
    XLogRegisterData(prefixTuple, prefixTuple.size);
    XLogRegisterData(postfixTuple, postfixTuple.size);
    XLogRegisterBuffer(0, current.buffer, REGBUF_STANDARD);
    if (newBuffer !== InvalidBuffer) {
      let flags: number = 0;
      flags = REGBUF_STANDARD;
      if (xlrec.newPage) {
        flags |= REGBUF_WILL_INIT;
      }
      XLogRegisterBuffer(1, newBuffer, flags & 0xff);
    }
    recptr = XLogInsert(RM_SPGIST_ID, XLOG_SPGIST_SPLIT_TUPLE);
    PageSetLSN(current.page, recptr);
    if (newBuffer !== InvalidBuffer) {
      PageSetLSN(BufferGetPage(newBuffer), recptr);
    }
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // Update local free-space cache and release buffer
  if (newBuffer !== InvalidBuffer) {
    SpGistSetLastUsedPage(index, newBuffer);
    UnlockReleaseBuffer(newBuffer);
  }
}

/**
 * Insert one item into the index.
 *
 * Returns true on success, false if we failed to complete the insertion
 * (typically because of conflict with a concurrent insert).  In the latter
 * case, caller should re-call spgdoinsert() with the same args.
 */
export function spgdoinsert(index: RelationData, state_: SpGistState, heapPtr: ItemPointerData, datums: Arr<Datum>, isnulls: Arr<boolean>): boolean {
  let innerTuple: SpGistInnerTupleData = null;
  let in_: spgChooseIn;
  let out: spgChooseOut;
  let inner_only: boolean = false;
  let result: boolean = true;
  const leafDescriptor: TupleDescData = state_.leafTupDesc;
  const isnull: boolean = isnulls[spgKeyColumn];
  let level: number = 0;
  let leafSize: number = 0;
  let bestLeafSize: number = 0;
  let numNoProgressCycles: number = 0;
  let procinfo: FmgrInfo = null;
  // Look up FmgrInfo of the user-defined choose function once, to save
  // cycles in the loop below.
  if (!isnull) {
    procinfo = index_getprocinfo(index, 1, SPGIST_CHOOSE_PROC);
  }
  const leafDatums = newArray<Datum>(32, 0);
  // Prepare the leaf datum to insert.
  //
  // If an optional "compress" method is provided, then call it to form the
  // leaf key datum from the input datum.  Otherwise, store the input datum
  // as is.  Since we don't use index_form_tuple in this AM, we have to make
  // sure value to be inserted is not toasted; FormIndexDatum doesn't
  // guarantee that.  But we assume the "compress" method to return an
  // untoasted value.
  if (!isnull) {
    if (index_getprocid(index, 1, 6) !== 0) {
      let compressProcinfo: FmgrInfo = null;
      compressProcinfo = index_getprocinfo(index, 1, SPGIST_COMPRESS_PROC);
      leafDatums[spgKeyColumn] = FunctionCall1Coll(compressProcinfo, index.rd_indcollation[spgKeyColumn], datums[spgKeyColumn]);
    } else {
      if (state_.attType.attlen === -1) {
        leafDatums[spgKeyColumn] = pg_detoast_datum(DatumGetPointer(datums[0])) ?? 0;
      } else {
        leafDatums[spgKeyColumn] = datums[spgKeyColumn];
      }
    }
  } else {
    leafDatums[spgKeyColumn] = 0;
  }
  // Likewise, ensure that any INCLUDE values are not toasted
  for (let i: number = spgFirstIncludeColumn; i < leafDescriptor.natts; i++) {
    if (!isnulls[i]) {
      if (TupleDescCompactAttr(leafDescriptor, i).attlen === -1) {
        leafDatums[i] = pg_detoast_datum(DatumGetPointer(datums[i])) ?? 0;
      } else {
        leafDatums[i] = datums[i];
      }
    } else {
      leafDatums[i] = 0;
    }
  }
  // Compute space needed for a leaf tuple containing the given data.
  leafSize = SpGistGetLeafTupleSize(leafDescriptor, leafDatums, isnulls) | 0;
  // Account for an item pointer, too
  leafSize = leafSize + ItemIdData.$size | 0;
  // If it isn't gonna fit, and the opclass can't reduce the datum size by
  // suffixing, bail out now rather than doing a lot of useless work.
  if (leafSize > SPGIST_PAGE_CAPACITY && (isnull || !state_.config.longValuesOK)) {
    throw ereport(21, $c, 1994, 'spgdoinsert')(errcode(261), errmsg("index row size %zu exceeds maximum %zu for index \"%s\"", leafSize - ItemIdData.$size, 8156, index.rd_rel.relname.data), errhint("Values larger than a buffer page cannot be indexed."));
  }
  bestLeafSize = leafSize;
  const current = new SPPageDesc();
  // Initialize "current" to the appropriate root page
  current.blkno = (isnull ? SPGIST_NULL_BLKNO : SPGIST_ROOT_BLKNO) >>> 0;
  current.buffer = InvalidBuffer;
  current.page = null;
  current.offnum = FirstOffsetNumber;
  current.node = -1;
  const parent = new SPPageDesc();
  // "parent" is invalid for the moment
  parent.blkno = InvalidBlockNumber;
  parent.buffer = InvalidBuffer;
  parent.page = null;
  parent.offnum = InvalidOffsetNumber;
  parent.node = -1;
  // Before entering the loop, try to clear any pending interrupt condition.
  // If a query cancel is pending, we might as well accept it now not later;
  // while if a non-canceling condition is pending, servicing it here avoids
  // having to restart the insertion and redo all the work so far.
  CHECK_FOR_INTERRUPTS();
  out: for (;;) {
    const isNew = [false];
    // Bail out if query cancel is pending.  We must have this somewhere
    // in the loop since a broken opclass could produce an infinite
    // picksplit loop.  However, because we'll be holding buffer lock(s)
    // after the first iteration, ProcessInterrupts() wouldn't be able to
    // throw a cancel error here.  Hence, if we see that an interrupt is
    // pending, break out of the loop and deal with the situation below.
    // Set result = false because we must restart the insertion if the
    // interrupt isn't a query-cancel-or-die case.
    if (InterruptPending !== 0) {
      result = false;
      break;
    }
    if (inner_only) {
      inner_only = false;
    } else if (current.blkno === InvalidBlockNumber) {
      // Create a leaf page.  If leafSize is too large to fit on a page,
      // we won't actually use the page yet, but it simplifies the API
      // for doPickSplit to always have a leaf page at hand; so just
      // quietly limit our request to a page size.
      current.buffer = SpGistGetBuffer(index, GBUF_LEAF | (isnull ? GBUF_NULLS : 0), (leafSize < 8160 ? leafSize : 8160) | 0, isNew);
      current.blkno = BufferGetBlockNumber(current.buffer);
    } else if (parent.buffer === InvalidBuffer) {
      // we hold no parent-page lock, so no deadlock is possible
      current.buffer = ReadBuffer(index, current.blkno);
      LockBuffer(current.buffer, BUFFER_LOCK_EXCLUSIVE);
    } else if (current.blkno !== parent.blkno) {
      // descend to a new child page
      current.buffer = ReadBuffer(index, current.blkno);
      // Attempt to acquire lock on child page.  We must beware of
      // deadlock against another insertion process descending from that
      // page to our parent page (see README).  If we fail to get lock,
      // abandon the insertion and tell our caller to start over.
      //
      // XXX this could be improved, because failing to get lock on a
      // buffer is not proof of a deadlock situation; the lock might be
      // held by a reader, or even just background writer/checkpointer
      // process.  Perhaps it'd be worth retrying after sleeping a bit?
      if (!ConditionalLockBuffer(current.buffer)) {
        ReleaseBuffer(current.buffer);
        UnlockReleaseBuffer(parent.buffer);
        return false;
      }
    } else {
      // inner tuple can be stored on the same page as parent one
      current.buffer = parent.buffer;
    }
    current.page = BufferGetPage(current.buffer);
    // should not arrive at a page of the wrong type
    if (isnull ? +((SpGistPageOpaqueData.of((PageValidateSpecialPointer(current.page), current.page.$add(PageHeaderData.of(current.page).pd_special))).flags & 8) === 0) : SpGistPageOpaqueData.of((PageValidateSpecialPointer(current.page), current.page.$add(PageHeaderData.of(current.page).pd_special))).flags & 8) {
      throw elog(21, $c, 2099, 'spgdoinsert')("SPGiST index page %u has wrong nulls flag", current.blkno);
    }
    if (SpGistPageOpaqueData.of((PageValidateSpecialPointer(current.page), current.page.$add(PageHeaderData.of(current.page).pd_special))).flags & 4) {
      let leafTuple: SpGistLeafTupleData = null;
      const nToSplit = [0];
      let sizeToSplit: number = 0;
      leafTuple = spgFormLeafTuple(state_, heapPtr, leafDatums, isnulls);
      if (leafTuple.size + ItemIdData.$size <= PageGetExactFreeSpace(current.page) + (SpGistPageOpaqueData.of((PageValidateSpecialPointer(current.page), current.page.$add(PageHeaderData.of(current.page).pd_special))).nPlaceholder < 1 ? SpGistPageOpaqueData.of((PageValidateSpecialPointer(current.page), current.page.$add(PageHeaderData.of(current.page).pd_special))).nPlaceholder : 1) * 20) {
        // it fits on page, so insert it and we're done
        addLeafTuple(index, state_, leafTuple, current, parent, isnull, isNew[0]);
        break;
      } else if ((sizeToSplit = checkSplitConditions(index, state_, current, nToSplit)) < Math.trunc(SPGIST_PAGE_CAPACITY / 2) && nToSplit[0] < 64 && leafTuple.size + ItemIdData.$size + sizeToSplit <= SPGIST_PAGE_CAPACITY) {
        // the amount of data is pretty small, so just move the whole
        // chain to another leaf page rather than splitting it.
        moveLeafs(index, state_, current, parent, leafTuple, isnull);
        break;
        // we're done
      } else {
        // picksplit
        if (doPickSplit(index, state_, current, parent, leafTuple, level, isnull, isNew[0])) {
          break;
        }
        // doPickSplit installed new tuples
        // leaf tuple will not be inserted yet
        pfree(leafTuple);
        // current now describes new inner tuple, go insert into it
        inner_only = true;
        continue;
      }
    } else {
      // non-leaf page
      // Apply the opclass choose function to figure out how to insert
      // the given datum into the current inner tuple.
      in_ = new spgChooseIn();
      out = new spgChooseOut();
      process_inner_tuple$again: for (;;) {
        // spgAddNode and spgSplitTuple cases will loop back to here to
        // complete the insertion operation.  Just in case the choose
        // function is broken and produces add or split requests
        // repeatedly, check for query cancel (see comments above).
        if (InterruptPending !== 0) {
          result = false;
          break out;
        }
        innerTuple = SpGistInnerTupleData.of(PageGetItem(current.page, PageGetItemId(current.page, current.offnum)));
        in_.datum = datums[spgKeyColumn];
        in_.leafDatum = leafDatums[spgKeyColumn];
        in_.level = level;
        in_.allTheSame = innerTuple.allTheSame !== 0;
        in_.hasPrefix = (innerTuple.prefixSize | 0) > 0;
        in_.prefixDatum = innerTuple.prefixSize | 0 ? state_.attPrefixType.attbyval ? getDatum8(innerTuple.$add(8), state_.attPrefixType.attlen) : innerTuple.$add(8) : 0;
        in_.nNodes = innerTuple.nNodes | 0;
        in_.nodeLabels = spgExtractNodeLabels(state_, innerTuple);
        out.$zero();
        if (!isnull) {
          // use user-defined choose method
          FunctionCall2Coll(procinfo, index.rd_indcollation[0], in_ ?? 0, out ?? 0);
        } else {
          // force "match" action (to insert to random subnode)
          out.resultType = spgMatchNode;
        }
        if (innerTuple.allTheSame) {
          // It's not allowed to do an AddNode at an allTheSame tuple.
          // Opclass must say "match", in which case we choose a random
          // one of the nodes to descend into, or "split".
          if (out.resultType === spgAddNode) {
            throw elog(21, $c, 2207, 'spgdoinsert')("cannot add a node to an allTheSame inner tuple");
          } else if (out.resultType === spgMatchNode) {
            out.result.matchNode.nodeN = Number(BigInt.asIntN(32, pg_prng_uint64_range(pg_global_prng_state, 0n, BigInt.asUintN(64, BigInt((innerTuple.nNodes | 0) - 1)))));
          }
        }
        switch (out.resultType) {
          case spgMatchNode:
            // Descend to N'th child node
            spgMatchNodeAction(index, state_, innerTuple, current, parent, out.result.matchNode.nodeN);
            // Adjust level as per opclass request
            level += out.result.matchNode.levelAdd;
            // Replace leafDatum and recompute leafSize
            if (!isnull) {
              leafDatums[spgKeyColumn] = out.result.matchNode.restDatum;
              leafSize = SpGistGetLeafTupleSize(leafDescriptor, leafDatums, isnulls) | 0;
              leafSize = leafSize + ItemIdData.$size | 0;
            }
            // Check new tuple size; fail if it can't fit, unless the
            // opclass says it can handle the situation by suffixing.
            //
            // However, the opclass can only shorten the leaf datum,
            // which may not be enough to ever make the tuple fit,
            // since INCLUDE columns might alone use more than a page.
            // Depending on the opclass' behavior, that could lead to
            // an infinite loop --- spgtextproc.c, for example, will
            // just repeatedly generate an empty-string leaf datum
            // once it runs out of data.  Actual bugs in opclasses
            // might cause infinite looping, too.  To detect such a
            // loop, check to see if we are making progress by
            // reducing the leafSize in each pass.  This is a bit
            // tricky though.  Because of alignment considerations,
            // the total tuple size might not decrease on every pass.
            // Also, there are edge cases where the choose method
            // might seem to not make progress for a cycle or two.
            // Somewhat arbitrarily, we allow up to 10 no-progress
            // iterations before failing.  (This limit should be more
            // than MAXALIGN, to accommodate opclasses that trim one
            // byte from the leaf datum per pass.)
            if (leafSize > SPGIST_PAGE_CAPACITY) {
              let ok: boolean = false;
              if (state_.config.longValuesOK && !isnull) {
                if (leafSize < bestLeafSize) {
                  ok = true;
                  bestLeafSize = leafSize;
                  numNoProgressCycles = 0;
                } else if (++numNoProgressCycles < 10) {
                  ok = true;
                }
              }
              if (!ok) {
                throw ereport(21, $c, 2271, 'spgdoinsert')(errcode(261), errmsg("index row size %zu exceeds maximum %zu for index \"%s\"", leafSize - ItemIdData.$size, 8156, index.rd_rel.relname.data), errhint("Values larger than a buffer page cannot be indexed."));
              }
            }
            // Loop around and attempt to insert the new leafDatum at
            // "current" (which might reference an existing child
            // tuple, or might be invalid to force us to find a new
            // page for the tuple).
            break;
          case spgAddNode:
            // AddNode is not sensible if nodes don't have labels
            if (in_.nodeLabels === null) {
              throw elog(21, $c, 2290, 'spgdoinsert')("cannot add a node to an inner tuple without node labels");
            }
            // Add node to inner tuple, per request
            spgAddNodeAction(index, state_, innerTuple, current, parent, out.result.addNode.nodeN, out.result.addNode.nodeLabel);
            // Retry insertion into the enlarged node.  We assume that
            // we'll get a MatchNode result this time.
            continue process_inner_tuple$again;
            break;
          case spgSplitTuple:
            // Split inner tuple, per request
            spgSplitNodeAction(index, state_, innerTuple, current, out);
            // Retry insertion into the split node
            continue process_inner_tuple$again;
            break;
          default:
            throw elog(21, $c, 2312, 'spgdoinsert')("unrecognized SPGiST choose result: %d", out.resultType | 0);
            break;
        }
        break;
      }
    }
  }
  // end loop
  // Release any buffers we're still holding.  Beware of possibility that
  // current and parent reference same buffer.
  if (current.buffer !== InvalidBuffer) {
    SpGistSetLastUsedPage(index, current.buffer);
    UnlockReleaseBuffer(current.buffer);
  }
  if (parent.buffer !== InvalidBuffer && parent.buffer !== current.buffer) {
    SpGistSetLastUsedPage(index, parent.buffer);
    UnlockReleaseBuffer(parent.buffer);
  }
  // We do not support being called while some outer function is holding a
  // buffer lock (or any other reason to postpone query cancels).  If that
  // were the case, telling the caller to retry would create an infinite
  // loop.
  // Finally, check for interrupts again.  If there was a query cancel,
  // ProcessInterrupts() will be able to throw the error here.  If it was
  // some other kind of interrupt that can just be cleared, return false to
  // tell our caller to retry.
  CHECK_FOR_INTERRUPTS();
  return result;
}

// spgxlog.c
//   WAL replay logic for SP-GiST
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//      src/backend/access/spgist/spgxlog.c
import { mask_page_hint_bits, mask_page_lsn_and_checksum, mask_unused_space } from '../common/bufmask.ts';
import { spgPageIndexMultiDelete, spgUpdateNodeLink } from './spgdoinsert.ts';
import { SpGistInitBuffer, spgFormDeadTuple } from './spgutils.ts';
import { XLogRecGetBlockTag } from '../transam/xlogreader.ts';
import { XLogInitBufferForRedo, XLogReadBufferForRedo, standbyState } from '../transam/xlogutils.ts';
import { MarkBufferDirty, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { ResolveRecoveryConflictWithSnapshot } from '../../storage/ipc/standby.ts';
import { PageAddItemExtended, PageIndexMultiDelete, PageIndexTupleDelete } from '../../storage/page/bufpage.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { SGDTSIZE, SPGIST_DEAD, SPGIST_LEAF, SPGIST_NULLS, SPGIST_PLACEHOLDER, SPGIST_REDIRECT, SpGistDeadTupleData, SpGistInnerTupleData, SpGistLeafTupleData, SpGistPageOpaqueData, SpGistState } from '../../../include/access/spgist_private.ts';
import { SizeOfSpgxlogMoveLeafs, SizeOfSpgxlogPickSplit, SizeOfSpgxlogVacuumLeaf, XLOG_SPGIST_ADD_LEAF, XLOG_SPGIST_ADD_NODE, XLOG_SPGIST_MOVE_LEAFS, XLOG_SPGIST_PICKSPLIT, XLOG_SPGIST_SPLIT_TUPLE, XLOG_SPGIST_VACUUM_LEAF, XLOG_SPGIST_VACUUM_REDIRECT, XLOG_SPGIST_VACUUM_ROOT, spgxlogAddLeaf, spgxlogAddNode, spgxlogMoveLeafs, spgxlogPickSplit, spgxlogSplitTuple, spgxlogState, spgxlogVacuumLeaf, spgxlogVacuumRedirect, spgxlogVacuumRoot } from '../../../include/access/spgxlog.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { BLK_NEEDS_REDO, STANDBY_SNAPSHOT_PENDING } from '../../../include/access/xlogutils.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BufferGetPage, BufferIsValid } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData, SizeOfPageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerSetInvalid } from '../../../include/storage/itemptr.inline.ts';
import { InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Mem, Ptr, arrAt, memOf, memcpy, numbers, offOf, ptrTo, setPlain, typed } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal, palloc0, pfree } from '../../../runtime/memory.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { XLogRedoAction } from '../../../include/access/xlogutils.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';

/** For error reports. */
const $c = 'spgxlog.c';

export let opCtx: MemoryContextData = null; // working memory for operations
export function set_opCtx(v: MemoryContextData): MemoryContextData { return (opCtx = v); }

/**
 * Prepare a dummy SpGistState, with just the minimum info needed for replay.
 *
 * At present, all we need is enough info to support spgFormDeadTuple(),
 * plus the isBuild flag.
 */
export function fillFakeState(state_: SpGistState, stateSrc: spgxlogState): void {
  state_.$zero();
  state_.redirectXid = stateSrc.redirectXid;
  state_.isBuild = stateSrc.isBuild;
  state_.deadTupleStorage = palloc0(SGDTSIZE);
}

/**
 * Add a leaf tuple, or replace an existing placeholder tuple.  This is used
 * to replay SpGistPageAddNewItem() operations.  If the offset points at an
 * existing tuple, it had better be a placeholder tuple.
 */
export function addOrReplaceTuple(page: Ptr, tuple: any, size: number, offset: OffsetNumber): void {
  if (offset <= PageGetMaxOffsetNumber(page)) {
    const dt: SpGistDeadTupleData = SpGistDeadTupleData.of(PageGetItem(page, PageGetItemId(page, offset)));
    if ((dt.tupstate | 0) !== SPGIST_PLACEHOLDER) {
      throw elog(21, $c, 58, 'addOrReplaceTuple')("SPGiST tuple to be replaced is not a placeholder");
    }
    SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).nPlaceholder--;
    PageIndexTupleDelete(page, offset);
  }
  if (PageAddItemExtended(page, tuple, size, offset, 0) !== offset) {
    throw elog(21, $c, 69, 'addOrReplaceTuple')("failed to add item of size %u to SPGiST index page", size);
  }
}

export function spgRedoAddLeaf(record: XLogReaderState): void {
  let $tmp: Ptr;
  const lsn: XLogRecPtr = record.EndRecPtr;
  let ptr$: Mem = memOf($tmp = record.record.main_data), ptr = offOf($tmp);
  const xldata: spgxlogAddLeaf = spgxlogAddLeaf.of(ptrTo(ptr$, ptr));
  let leafTuple: Ptr = null;
  const buffer = [0];
  let page: Ptr = null;
  let action: XLogRedoAction = 0;
  ptr += spgxlogAddLeaf.$size;
  leafTuple = ptrTo(ptr$, ptr);
  const leafTupleHdr = SpGistLeafTupleData.alloc();
  // the leaf tuple is unaligned, so make a copy to access its header
  memcpy(leafTupleHdr, leafTuple, SpGistLeafTupleData.$size);
  // In normal operation we would have both current and parent pages locked
  // simultaneously; but in WAL replay it should be safe to update the leaf
  // page before updating the parent.
  if (xldata.newPage) {
    buffer[0] = XLogInitBufferForRedo(record, 0);
    SpGistInitBuffer(buffer[0], (SPGIST_LEAF | (xldata.storesNulls ? SPGIST_NULLS : 0)) & 0xffff);
    action = BLK_NEEDS_REDO;
  } else {
    action = XLogReadBufferForRedo(record, 0, buffer);
  }
  if (action === BLK_NEEDS_REDO) {
    page = BufferGetPage(buffer[0]);
    // insert new tuple
    if (xldata.offnumLeaf !== xldata.offnumHeadLeaf) {
      // normal cases, tuple was added by SpGistPageAddNewItem
      addOrReplaceTuple(page, leafTuple, leafTupleHdr.size | 0, xldata.offnumLeaf);
      // update head tuple's chain link if needed
      if (xldata.offnumHeadLeaf !== InvalidOffsetNumber) {
        let head: SpGistLeafTupleData = null;
        head = SpGistLeafTupleData.of(PageGetItem(page, PageGetItemId(page, xldata.offnumHeadLeaf)));
        head.t_info = (head.t_info & 0xc000 | xldata.offnumLeaf & 0x3fff) & 0xffff;
      }
    } else {
      // replacing a DEAD tuple
      PageIndexTupleDelete(page, xldata.offnumLeaf);
      if (PageAddItemExtended(page, leafTuple, leafTupleHdr.size, xldata.offnumLeaf, 0) !== xldata.offnumLeaf) {
        throw elog(21, $c, 133, 'spgRedoAddLeaf')("failed to add item of size %u to SPGiST index page", leafTupleHdr.size | 0);
      }
    }
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
  // update parent downlink if necessary
  if (xldata.offnumParent !== InvalidOffsetNumber) {
    if (XLogReadBufferForRedo(record, 1, buffer) === BLK_NEEDS_REDO) {
      let tuple: SpGistInnerTupleData = null;
      const blknoLeaf = [0];
      XLogRecGetBlockTag(record, 0, null, null, blknoLeaf);
      page = BufferGetPage(buffer[0]);
      tuple = SpGistInnerTupleData.of(PageGetItem(page, PageGetItemId(page, xldata.offnumParent)));
      spgUpdateNodeLink(tuple, xldata.nodeI, blknoLeaf[0], xldata.offnumLeaf);
      PageSetLSN(page, lsn);
      MarkBufferDirty(buffer[0]);
    }
    if (BufferIsValid(buffer[0])) {
      UnlockReleaseBuffer(buffer[0]);
    }
  }
}

export function spgRedoMoveLeafs(record: XLogReaderState): void {
  let $tmp: Ptr;
  const lsn: XLogRecPtr = record.EndRecPtr;
  let ptr$: Mem = memOf($tmp = record.record.main_data), ptr = offOf($tmp);
  const xldata: spgxlogMoveLeafs = spgxlogMoveLeafs.of(ptrTo(ptr$, ptr));
  let toDelete: Arr<OffsetNumber> = null;
  let toInsert: Arr<OffsetNumber> = null;
  let nInsert: number = 0;
  const buffer = [0];
  let page: Ptr = null;
  let action: XLogRedoAction = 0;
  const blknoDst = [0];
  XLogRecGetBlockTag(record, 1, null, null, blknoDst);
  const state_ = new SpGistState();
  fillFakeState(state_, setPlain(spgxlogState.alloc(), xldata.stateSrc, 8));
  nInsert = xldata.replaceDead ? 1 : xldata.nMoves + 1;
  ptr += SizeOfSpgxlogMoveLeafs;
  toDelete = arrAt(ptrTo(ptr$, ptr), "u16");
  ptr += 2 * xldata.nMoves;
  toInsert = arrAt(ptrTo(ptr$, ptr), "u16");
  ptr += 2 * nInsert;
  // now ptr points to the list of leaf tuples
  // In normal operation we would have all three pages (source, dest, and
  // parent) locked simultaneously; but in WAL replay it should be safe to
  // update them one at a time, as long as we do it in the right order.
  // Insert tuples on the dest page (do first, so redirect is valid)
  if (xldata.newPage) {
    buffer[0] = XLogInitBufferForRedo(record, 1);
    SpGistInitBuffer(buffer[0], (SPGIST_LEAF | (xldata.storesNulls ? SPGIST_NULLS : 0)) & 0xffff);
    action = BLK_NEEDS_REDO;
  } else {
    action = XLogReadBufferForRedo(record, 1, buffer);
  }
  if (action === BLK_NEEDS_REDO) {
    let i: number = 0;
    page = BufferGetPage(buffer[0]);
    for (i = 0; i < nInsert; i++) {
      let leafTuple: Ptr = null;
      // the tuples are not aligned, so must copy to access the size
      // field.
      leafTuple = ptrTo(ptr$, ptr);
      const leafTupleHdr = SpGistLeafTupleData.alloc();
      memcpy(leafTupleHdr, leafTuple, SpGistLeafTupleData.$size);
      addOrReplaceTuple(page, leafTuple, leafTupleHdr.size | 0, toInsert[i]);
      ptr += leafTupleHdr.size | 0;
    }
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
  // Delete tuples from the source page, inserting a redirection pointer
  if (XLogReadBufferForRedo(record, 0, buffer) === BLK_NEEDS_REDO) {
    page = BufferGetPage(buffer[0]);
    spgPageIndexMultiDelete(state_, page, toDelete, xldata.nMoves, state_.isBuild ? SPGIST_PLACEHOLDER : SPGIST_REDIRECT, SPGIST_PLACEHOLDER, blknoDst[0], toInsert[nInsert - 1]);
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
  // And update the parent downlink
  if (XLogReadBufferForRedo(record, 2, buffer) === BLK_NEEDS_REDO) {
    let tuple: SpGistInnerTupleData = null;
    page = BufferGetPage(buffer[0]);
    tuple = SpGistInnerTupleData.of(PageGetItem(page, PageGetItemId(page, xldata.offnumParent)));
    spgUpdateNodeLink(tuple, xldata.nodeI, blknoDst[0], toInsert[nInsert - 1]);
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

export function spgRedoAddNode(record: XLogReaderState): void {
  let $tmp: Ptr;
  const lsn: XLogRecPtr = record.EndRecPtr;
  let ptr$: Mem = memOf($tmp = record.record.main_data), ptr = offOf($tmp);
  const xldata: spgxlogAddNode = spgxlogAddNode.of(ptrTo(ptr$, ptr));
  let innerTuple: Ptr = null;
  const buffer = [0];
  let page: Ptr = null;
  let action: XLogRedoAction = 0;
  ptr += spgxlogAddNode.$size;
  innerTuple = ptrTo(ptr$, ptr);
  const innerTupleHdr = SpGistInnerTupleData.alloc();
  // the tuple is unaligned, so make a copy to access its header
  memcpy(innerTupleHdr, innerTuple, SpGistInnerTupleData.$size);
  const state_ = new SpGistState();
  fillFakeState(state_, setPlain(spgxlogState.alloc(), xldata.stateSrc, 8));
  if (!(record.record.max_block_id >= 1 && record.record.blocks[1].in_use)) {
    // update in place
    if (XLogReadBufferForRedo(record, 0, buffer) === BLK_NEEDS_REDO) {
      page = BufferGetPage(buffer[0]);
      PageIndexTupleDelete(page, xldata.offnum);
      if (PageAddItemExtended(page, innerTuple, innerTupleHdr.size, xldata.offnum, 0) !== xldata.offnum) {
        throw elog(21, $c, 313, 'spgRedoAddNode')("failed to add item of size %u to SPGiST index page", innerTupleHdr.size);
      }
      PageSetLSN(page, lsn);
      MarkBufferDirty(buffer[0]);
    }
    if (BufferIsValid(buffer[0])) {
      UnlockReleaseBuffer(buffer[0]);
    }
  } else {
    const blkno = [0];
    const blknoNew = [0];
    XLogRecGetBlockTag(record, 0, null, null, blkno);
    XLogRecGetBlockTag(record, 1, null, null, blknoNew);
    // In normal operation we would have all three pages (source, dest,
    // and parent) locked simultaneously; but in WAL replay it should be
    // safe to update them one at a time, as long as we do it in the right
    // order. We must insert the new tuple before replacing the old tuple
    // with the redirect tuple.
    // Install new tuple first so redirect is valid
    if (xldata.newPage) {
      // AddNode is not used for nulls pages
      buffer[0] = XLogInitBufferForRedo(record, 1);
      SpGistInitBuffer(buffer[0], 0);
      action = BLK_NEEDS_REDO;
    } else {
      action = XLogReadBufferForRedo(record, 1, buffer);
    }
    if (action === BLK_NEEDS_REDO) {
      page = BufferGetPage(buffer[0]);
      addOrReplaceTuple(page, innerTuple, innerTupleHdr.size, xldata.offnumNew);
      // If parent is in this same page, update it now.
      if (xldata.parentBlk === 1) {
        let parentTuple: SpGistInnerTupleData = null;
        parentTuple = SpGistInnerTupleData.of(PageGetItem(page, PageGetItemId(page, xldata.offnumParent)));
        spgUpdateNodeLink(parentTuple, xldata.nodeI, blknoNew[0], xldata.offnumNew);
      }
      PageSetLSN(page, lsn);
      MarkBufferDirty(buffer[0]);
    }
    if (BufferIsValid(buffer[0])) {
      UnlockReleaseBuffer(buffer[0]);
    }
    // Delete old tuple, replacing it with redirect or placeholder tuple
    if (XLogReadBufferForRedo(record, 0, buffer) === BLK_NEEDS_REDO) {
      let dt: SpGistDeadTupleData = null;
      page = BufferGetPage(buffer[0]);
      if (state_.isBuild) {
        dt = spgFormDeadTuple(state_, SPGIST_PLACEHOLDER, InvalidBlockNumber, InvalidOffsetNumber);
      } else {
        dt = spgFormDeadTuple(state_, SPGIST_REDIRECT, blknoNew[0], xldata.offnumNew);
      }
      PageIndexTupleDelete(page, xldata.offnum);
      if (PageAddItemExtended(page, dt, dt.size, xldata.offnum, 0) !== xldata.offnum) {
        throw elog(21, $c, 393, 'spgRedoAddNode')("failed to add item of size %u to SPGiST index page", dt.size | 0);
      }
      if (state_.isBuild) {
        SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).nPlaceholder++;
      } else {
        SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).nRedirection++;
      }
      // If parent is in this same page, update it now.
      if (xldata.parentBlk === 0) {
        let parentTuple: SpGistInnerTupleData = null;
        parentTuple = SpGistInnerTupleData.of(PageGetItem(page, PageGetItemId(page, xldata.offnumParent)));
        spgUpdateNodeLink(parentTuple, xldata.nodeI, blknoNew[0], xldata.offnumNew);
      }
      PageSetLSN(page, lsn);
      MarkBufferDirty(buffer[0]);
    }
    if (BufferIsValid(buffer[0])) {
      UnlockReleaseBuffer(buffer[0]);
    }
    // Update parent downlink (if we didn't do it as part of the source or
    // destination page update already).
    if (xldata.parentBlk === 2) {
      if (XLogReadBufferForRedo(record, 2, buffer) === BLK_NEEDS_REDO) {
        let parentTuple: SpGistInnerTupleData = null;
        page = BufferGetPage(buffer[0]);
        parentTuple = SpGistInnerTupleData.of(PageGetItem(page, PageGetItemId(page, xldata.offnumParent)));
        spgUpdateNodeLink(parentTuple, xldata.nodeI, blknoNew[0], xldata.offnumNew);
        PageSetLSN(page, lsn);
        MarkBufferDirty(buffer[0]);
      }
      if (BufferIsValid(buffer[0])) {
        UnlockReleaseBuffer(buffer[0]);
      }
    }
  }
}

export function spgRedoSplitTuple(record: XLogReaderState): void {
  let $tmp: Ptr;
  const lsn: XLogRecPtr = record.EndRecPtr;
  let ptr$: Mem = memOf($tmp = record.record.main_data), ptr = offOf($tmp);
  const xldata: spgxlogSplitTuple = spgxlogSplitTuple.of(ptrTo(ptr$, ptr));
  let prefixTuple: Ptr = null;
  let postfixTuple: Ptr = null;
  const buffer = [0];
  let page: Ptr = null;
  let action: XLogRedoAction = 0;
  ptr += spgxlogSplitTuple.$size;
  prefixTuple = ptrTo(ptr$, ptr);
  const prefixTupleHdr = SpGistInnerTupleData.alloc();
  // the prefix tuple is unaligned, so make a copy to access its header
  memcpy(prefixTupleHdr, prefixTuple, SpGistInnerTupleData.$size);
  ptr += prefixTupleHdr.size;
  postfixTuple = ptrTo(ptr$, ptr);
  const postfixTupleHdr = SpGistInnerTupleData.alloc();
  // postfix tuple is also unaligned
  memcpy(postfixTupleHdr, postfixTuple, SpGistInnerTupleData.$size);
  // In normal operation we would have both pages locked simultaneously; but
  // in WAL replay it should be safe to update them one at a time, as long
  // as we do it in the right order.
  // insert postfix tuple first to avoid dangling link
  if (!xldata.postfixBlkSame) {
    if (xldata.newPage) {
      buffer[0] = XLogInitBufferForRedo(record, 1);
      // SplitTuple is not used for nulls pages
      SpGistInitBuffer(buffer[0], 0);
      action = BLK_NEEDS_REDO;
    } else {
      action = XLogReadBufferForRedo(record, 1, buffer);
    }
    if (action === BLK_NEEDS_REDO) {
      page = BufferGetPage(buffer[0]);
      addOrReplaceTuple(page, postfixTuple, postfixTupleHdr.size, xldata.offnumPostfix);
      PageSetLSN(page, lsn);
      MarkBufferDirty(buffer[0]);
    }
    if (BufferIsValid(buffer[0])) {
      UnlockReleaseBuffer(buffer[0]);
    }
  }
  // now handle the original page
  if (XLogReadBufferForRedo(record, 0, buffer) === BLK_NEEDS_REDO) {
    page = BufferGetPage(buffer[0]);
    PageIndexTupleDelete(page, xldata.offnumPrefix);
    if (PageAddItemExtended(page, prefixTuple, prefixTupleHdr.size, xldata.offnumPrefix, 0) !== xldata.offnumPrefix) {
      throw elog(21, $c, 509, 'spgRedoSplitTuple')("failed to add item of size %u to SPGiST index page", prefixTupleHdr.size);
    }
    if (xldata.postfixBlkSame) {
      addOrReplaceTuple(page, postfixTuple, postfixTupleHdr.size, xldata.offnumPostfix);
    }
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

export function spgRedoPickSplit(record: XLogReaderState): void {
  let $tmp: Ptr;
  const lsn: XLogRecPtr = record.EndRecPtr;
  let ptr$: Mem = memOf($tmp = record.record.main_data), ptr = offOf($tmp);
  const xldata: spgxlogPickSplit = spgxlogPickSplit.of(ptrTo(ptr$, ptr));
  let innerTuple: Ptr = null;
  let toDelete: Arr<OffsetNumber> = null;
  let toInsert: Arr<OffsetNumber> = null;
  let leafPageSelect: Ptr = null;
  const srcBuffer = [0];
  const destBuffer = [0];
  const innerBuffer = [0];
  let srcPage: Ptr = null;
  let destPage: Ptr = null;
  let page: Ptr = null;
  let i: number = 0;
  const blknoInner = [0];
  let action: XLogRedoAction = 0;
  XLogRecGetBlockTag(record, 2, null, null, blknoInner);
  const state_ = new SpGistState();
  fillFakeState(state_, setPlain(spgxlogState.alloc(), xldata.stateSrc, 8));
  ptr += SizeOfSpgxlogPickSplit;
  toDelete = arrAt(ptrTo(ptr$, ptr), "u16");
  ptr += 2 * xldata.nDelete;
  toInsert = arrAt(ptrTo(ptr$, ptr), "u16");
  ptr += 2 * xldata.nInsert;
  leafPageSelect = ptrTo(ptr$, ptr);
  ptr += 1 * xldata.nInsert;
  innerTuple = ptrTo(ptr$, ptr);
  const innerTupleHdr = SpGistInnerTupleData.alloc();
  // the inner tuple is unaligned, so make a copy to access its header
  memcpy(innerTupleHdr, innerTuple, SpGistInnerTupleData.$size);
  ptr += innerTupleHdr.size;
  // now ptr points to the list of leaf tuples
  if (xldata.isRootSplit) {
    // when splitting root, we touch it only in the guise of new inner
    srcBuffer[0] = InvalidBuffer;
    srcPage = null;
  } else if (xldata.initSrc) {
    // just re-init the source page
    srcBuffer[0] = XLogInitBufferForRedo(record, 0);
    srcPage = BufferGetPage(srcBuffer[0]);
    SpGistInitBuffer(srcBuffer[0], (SPGIST_LEAF | (xldata.storesNulls ? SPGIST_NULLS : 0)) & 0xffff);
    // don't update LSN etc till we're done with it
  } else {
    // Delete the specified tuples from source page.  (In case we're in
    // Hot Standby, we need to hold lock on the page till we're done
    // inserting leaf tuples and the new inner tuple, else the added
    // redirect tuple will be a dangling link.)
    srcPage = null;
    if (XLogReadBufferForRedo(record, 0, srcBuffer) === BLK_NEEDS_REDO) {
      srcPage = BufferGetPage(srcBuffer[0]);
      // We have it a bit easier here than in doPickSplit(), because we
      // know the inner tuple's location already, so we can inject the
      // correct redirection tuple now.
      if (!state_.isBuild) {
        spgPageIndexMultiDelete(state_, srcPage, toDelete, xldata.nDelete, SPGIST_REDIRECT, SPGIST_PLACEHOLDER, blknoInner[0], xldata.offnumInner);
      } else {
        spgPageIndexMultiDelete(state_, srcPage, toDelete, xldata.nDelete, SPGIST_PLACEHOLDER, SPGIST_PLACEHOLDER, InvalidBlockNumber, InvalidOffsetNumber);
      }
      // don't update LSN etc till we're done with it
    }
  }
  // try to access dest page if any
  if (!(record.record.max_block_id >= 1 && record.record.blocks[1].in_use)) {
    destBuffer[0] = InvalidBuffer;
    destPage = null;
  } else if (xldata.initDest) {
    // just re-init the dest page
    destBuffer[0] = XLogInitBufferForRedo(record, 1);
    destPage = BufferGetPage(destBuffer[0]);
    SpGistInitBuffer(destBuffer[0], (SPGIST_LEAF | (xldata.storesNulls ? SPGIST_NULLS : 0)) & 0xffff);
    // don't update LSN etc till we're done with it
  } else {
    // We could probably release the page lock immediately in the
    // full-page-image case, but for safety let's hold it till later.
    if (XLogReadBufferForRedo(record, 1, destBuffer) === BLK_NEEDS_REDO) {
      destPage = BufferGetPage(destBuffer[0]);
    } else {
      destPage = null; // don't do any page updates
    }
  }
  // restore leaf tuples to src and/or dest page
  for (i = 0; i < xldata.nInsert; i++) {
    let leafTuple: Ptr = null;
    // the tuples are not aligned, so must copy to access the size field.
    leafTuple = ptrTo(ptr$, ptr);
    const leafTupleHdr = SpGistLeafTupleData.alloc();
    memcpy(leafTupleHdr, leafTuple, SpGistLeafTupleData.$size);
    ptr += leafTupleHdr.size | 0;
    page = leafPageSelect.$m.u8[leafPageSelect.$o + i] ? destPage : srcPage;
    if (page === null) {
      continue;
    }
    // no need to touch this page
    addOrReplaceTuple(page, leafTuple, leafTupleHdr.size | 0, toInsert[i]);
  }
  // Now update src and dest page LSNs if needed
  if (srcPage !== null) {
    PageSetLSN(srcPage, lsn);
    MarkBufferDirty(srcBuffer[0]);
  }
  if (destPage !== null) {
    PageSetLSN(destPage, lsn);
    MarkBufferDirty(destBuffer[0]);
  }
  // restore new inner tuple
  if (xldata.initInner) {
    innerBuffer[0] = XLogInitBufferForRedo(record, 2);
    SpGistInitBuffer(innerBuffer[0], (xldata.storesNulls ? SPGIST_NULLS : 0) & 0xffff);
    action = BLK_NEEDS_REDO;
  } else {
    action = XLogReadBufferForRedo(record, 2, innerBuffer);
  }
  if (action === BLK_NEEDS_REDO) {
    page = BufferGetPage(innerBuffer[0]);
    addOrReplaceTuple(page, innerTuple, innerTupleHdr.size, xldata.offnumInner);
    // if inner is also parent, update link while we're here
    if (xldata.innerIsParent) {
      let parent: SpGistInnerTupleData = null;
      parent = SpGistInnerTupleData.of(PageGetItem(page, PageGetItemId(page, xldata.offnumParent)));
      spgUpdateNodeLink(parent, xldata.nodeI, blknoInner[0], xldata.offnumInner);
    }
    PageSetLSN(page, lsn);
    MarkBufferDirty(innerBuffer[0]);
  }
  if (BufferIsValid(innerBuffer[0])) {
    UnlockReleaseBuffer(innerBuffer[0]);
  }
  // Now we can release the leaf-page locks.  It's okay to do this before
  // updating the parent downlink.
  if (BufferIsValid(srcBuffer[0])) {
    UnlockReleaseBuffer(srcBuffer[0]);
  }
  if (BufferIsValid(destBuffer[0])) {
    UnlockReleaseBuffer(destBuffer[0]);
  }
  // update parent downlink, unless we did it above
  if (record.record.max_block_id >= 3 && record.record.blocks[3].in_use) {
    const parentBuffer = [0];
    if (XLogReadBufferForRedo(record, 3, parentBuffer) === BLK_NEEDS_REDO) {
      let parent: SpGistInnerTupleData = null;
      page = BufferGetPage(parentBuffer[0]);
      parent = SpGistInnerTupleData.of(PageGetItem(page, PageGetItemId(page, xldata.offnumParent)));
      spgUpdateNodeLink(parent, xldata.nodeI, blknoInner[0], xldata.offnumInner);
      PageSetLSN(page, lsn);
      MarkBufferDirty(parentBuffer[0]);
    }
    if (BufferIsValid(parentBuffer[0])) {
      UnlockReleaseBuffer(parentBuffer[0]);
    }
  } else {
  }
}

export function spgRedoVacuumLeaf(record: XLogReaderState): void {
  let $tmp: Ptr;
  const lsn: XLogRecPtr = record.EndRecPtr;
  let ptr$: Mem = memOf($tmp = record.record.main_data), ptr = offOf($tmp);
  const xldata: spgxlogVacuumLeaf = spgxlogVacuumLeaf.of(ptrTo(ptr$, ptr));
  let toDead: Arr<OffsetNumber> = null;
  let toPlaceholder: Arr<OffsetNumber> = null;
  let moveSrc: Arr<OffsetNumber> = null;
  let moveDest: Arr<OffsetNumber> = null;
  let chainSrc: Arr<OffsetNumber> = null;
  let chainDest: Arr<OffsetNumber> = null;
  const buffer = [0];
  let page: Ptr = null;
  let i: number = 0;
  const state_ = new SpGistState();
  fillFakeState(state_, setPlain(spgxlogState.alloc(), xldata.stateSrc, 8));
  ptr += SizeOfSpgxlogVacuumLeaf;
  toDead = arrAt(ptrTo(ptr$, ptr), "u16");
  ptr += 2 * xldata.nDead;
  toPlaceholder = arrAt(ptrTo(ptr$, ptr), "u16");
  ptr += 2 * xldata.nPlaceholder;
  moveSrc = arrAt(ptrTo(ptr$, ptr), "u16");
  ptr += 2 * xldata.nMove;
  moveDest = arrAt(ptrTo(ptr$, ptr), "u16");
  ptr += 2 * xldata.nMove;
  chainSrc = arrAt(ptrTo(ptr$, ptr), "u16");
  ptr += 2 * xldata.nChain;
  chainDest = arrAt(ptrTo(ptr$, ptr), "u16");
  if (XLogReadBufferForRedo(record, 0, buffer) === BLK_NEEDS_REDO) {
    page = BufferGetPage(buffer[0]);
    spgPageIndexMultiDelete(state_, page, toDead, xldata.nDead, SPGIST_DEAD, SPGIST_DEAD, InvalidBlockNumber, InvalidOffsetNumber);
    spgPageIndexMultiDelete(state_, page, toPlaceholder, xldata.nPlaceholder, SPGIST_PLACEHOLDER, SPGIST_PLACEHOLDER, InvalidBlockNumber, InvalidOffsetNumber);
    // see comments in vacuumLeafPage()
    for (i = 0; i < xldata.nMove; i++) {
      const idSrc: ItemIdData = PageGetItemId(page, moveSrc[i]);
      const idDest: ItemIdData = PageGetItemId(page, moveDest[i]);
      let tmp = ItemIdData.alloc();
      setPlain(tmp, idSrc, 4);
      setPlain(idSrc, idDest, 4);
      setPlain(idDest, tmp, 4);
    }
    spgPageIndexMultiDelete(state_, page, moveSrc, xldata.nMove, SPGIST_PLACEHOLDER, SPGIST_PLACEHOLDER, InvalidBlockNumber, InvalidOffsetNumber);
    for (i = 0; i < xldata.nChain; i++) {
      let lt: SpGistLeafTupleData = null;
      lt = SpGistLeafTupleData.of(PageGetItem(page, PageGetItemId(page, chainSrc[i])));
      lt.t_info = (lt.t_info & 0xc000 | chainDest[i] & 0x3fff) & 0xffff;
    }
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

export function spgRedoVacuumRoot(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const ptr: Ptr = record.record.main_data;
  const xldata: spgxlogVacuumRoot = spgxlogVacuumRoot.of(ptr);
  let toDelete: Arr<OffsetNumber> = null;
  const buffer = [0];
  let page: Ptr = null;
  toDelete = xldata.offsets;
  if (XLogReadBufferForRedo(record, 0, buffer) === BLK_NEEDS_REDO) {
    page = BufferGetPage(buffer[0]);
    // The tuple numbers are in order
    PageIndexMultiDelete(page, toDelete, xldata.nDelete);
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

export function spgRedoVacuumRedirect(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const ptr: Ptr = record.record.main_data;
  const xldata: spgxlogVacuumRedirect = spgxlogVacuumRedirect.of(ptr);
  let itemToPlaceholder: Arr<OffsetNumber> = null;
  const buffer = [0];
  itemToPlaceholder = xldata.offsets;
  // If any redirection tuples are being removed, make sure there are no
  // live Hot Standby transactions that might need to see them.
  if (standbyState >= STANDBY_SNAPSHOT_PENDING) {
    const locator = RelFileLocator.alloc();
    XLogRecGetBlockTag(record, 0, locator, null, null);
    ResolveRecoveryConflictWithSnapshot(xldata.snapshotConflictHorizon, xldata.isCatalogRel, setPlain(RelFileLocator.alloc(), locator, 12));
  }
  if (XLogReadBufferForRedo(record, 0, buffer) === BLK_NEEDS_REDO) {
    const page: Ptr = BufferGetPage(buffer[0]);
    const opaque: SpGistPageOpaqueData = SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    let i: number = 0;
    // Convert redirect pointers to plain placeholders
    for (i = 0; i < xldata.nToPlaceholder; i++) {
      let dt: SpGistDeadTupleData = null;
      dt = SpGistDeadTupleData.of(PageGetItem(page, PageGetItemId(page, itemToPlaceholder[i])));
      dt.tupstate = SPGIST_PLACEHOLDER;
      ItemPointerSetInvalid(dt.pointer);
    }
    opaque.nRedirection = opaque.nRedirection - xldata.nToPlaceholder & 0xffff;
    opaque.nPlaceholder = opaque.nPlaceholder + xldata.nToPlaceholder & 0xffff;
    // Remove placeholder tuples at end of page
    if (xldata.firstPlaceholder !== InvalidOffsetNumber) {
      const max: number = PageGetMaxOffsetNumber(page);
      let toDelete: Arr<OffsetNumber> = null;
      toDelete = numbers(Uint16Array, max);
      for (i = xldata.firstPlaceholder; i <= max; i++) {
        toDelete[i - xldata.firstPlaceholder] = i & 0xffff;
      }
      i = max - xldata.firstPlaceholder + 1;
      opaque.nPlaceholder = opaque.nPlaceholder - i & 0xffff;
      // The array is sorted, so can use PageIndexMultiDelete
      PageIndexMultiDelete(page, toDelete, i);
      pfree(typed(toDelete, "u16"));
    }
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

export function spg_redo(record: XLogReaderState): void {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  let oldCxt: MemoryContextData = null;
  oldCxt = MemoryContextSwitchTo(opCtx);
  switch (info) {
    case XLOG_SPGIST_ADD_LEAF:
      spgRedoAddLeaf(record);
      break;
    case XLOG_SPGIST_MOVE_LEAFS:
      spgRedoMoveLeafs(record);
      break;
    case XLOG_SPGIST_ADD_NODE:
      spgRedoAddNode(record);
      break;
    case XLOG_SPGIST_SPLIT_TUPLE:
      spgRedoSplitTuple(record);
      break;
    case XLOG_SPGIST_PICKSPLIT:
      spgRedoPickSplit(record);
      break;
    case XLOG_SPGIST_VACUUM_LEAF:
      spgRedoVacuumLeaf(record);
      break;
    case XLOG_SPGIST_VACUUM_ROOT:
      spgRedoVacuumRoot(record);
      break;
    case XLOG_SPGIST_VACUUM_REDIRECT:
      spgRedoVacuumRedirect(record);
      break;
    default:
      throw elog(24, $c, 960, 'spg_redo')("spg_redo: unknown op code %u", info);
  }
  MemoryContextSwitchTo(oldCxt);
  MemoryContextReset(opCtx);
}

export function spg_xlog_startup(): void {
  opCtx = AllocSetContextCreateInternal(CurrentMemoryContext, $("SP-GiST temporary context"), 0, 8192, 8388608);
}

export function spg_xlog_cleanup(): void {
  MemoryContextDelete(opCtx);
  opCtx = null;
}

/** Mask a SpGist page before performing consistency checks on it. */
export function spg_mask(pagedata: Ptr, blkno: BlockNumber): void {
  const page: Ptr = pagedata;
  const pagehdr: PageHeaderData = PageHeaderData.of(page);
  mask_page_lsn_and_checksum(page);
  mask_page_hint_bits(page);
  // Mask the unused space, but only if the page's pd_lower appears to have
  // been set correctly.
  if (pagehdr.pd_lower >= SizeOfPageHeaderData) {
    mask_unused_space(page);
  }
}

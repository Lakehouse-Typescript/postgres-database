// nbtxlog.c
//   WAL replay logic for btrees.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/nbtree/nbtxlog.c
import { mask_lp_flags, mask_page_hint_bits, mask_page_lsn_and_checksum, mask_unused_space } from '../common/bufmask.ts';
import { CopyIndexTuple } from '../common/indextuple.ts';
import { _bt_dedup_finish_pending, _bt_dedup_save_htid, _bt_dedup_start_pending, _bt_swap_posting, _bt_update_posting } from './nbtdedup.ts';
import { _bt_pageinit } from './nbtpage.ts';
import { XLogRecGetBlockData, XLogRecGetBlockTag, XLogRecGetBlockTagExtended } from '../transam/xlogreader.ts';
import { XLogInitBufferForRedo, XLogReadBufferForRedo, XLogReadBufferForRedoExtended, standbyState } from '../transam/xlogutils.ts';
import { MarkBufferDirty, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { ResolveRecoveryConflictWithSnapshot, ResolveRecoveryConflictWithSnapshotFullXid } from '../../storage/ipc/standby.ts';
import { PageAddItemExtended, PageGetTempPageCopySpecial, PageIndexMultiDelete, PageIndexTupleDelete, PageIndexTupleOverwrite, PageRestoreTempPage } from '../../storage/page/bufpage.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { BTDedupInterval, BTDedupStateData, BTMaxItemSize, BTMetaPageData, BTP_HALF_DEAD, BTP_HAS_GARBAGE, BTP_INCOMPLETE_SPLIT, BTP_LEAF, BTP_META, BTP_ROOT, BTP_SPLIT_END, BTPageOpaqueData, BTREE_MAGIC, BTVacuumPostingData, P_HIKEY, P_NONE } from '../../../include/access/nbtree.ts';
import { BTPageSetDeleted, BTreeTupleGetDownLink, BTreeTupleSetDownLink, BTreeTupleSetTopParent } from '../../../include/access/nbtree.inline.ts';
import { SizeOfBtreeUpdate, XLOG_BTREE_DEDUP, XLOG_BTREE_DELETE, XLOG_BTREE_INSERT_LEAF, XLOG_BTREE_INSERT_META, XLOG_BTREE_INSERT_POST, XLOG_BTREE_INSERT_UPPER, XLOG_BTREE_MARK_PAGE_HALFDEAD, XLOG_BTREE_META_CLEANUP, XLOG_BTREE_NEWROOT, XLOG_BTREE_REUSE_PAGE, XLOG_BTREE_SPLIT_L, XLOG_BTREE_SPLIT_R, XLOG_BTREE_UNLINK_PAGE, XLOG_BTREE_UNLINK_PAGE_META, XLOG_BTREE_VACUUM, xl_btree_dedup, xl_btree_delete, xl_btree_insert, xl_btree_mark_page_halfdead, xl_btree_metadata, xl_btree_newroot, xl_btree_reuse_page, xl_btree_split, xl_btree_unlink_page, xl_btree_update, xl_btree_vacuum } from '../../../include/access/nbtxlog.ts';
import { FullTransactionId } from '../../../include/access/transam.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { BLK_NEEDS_REDO, STANDBY_SNAPSHOT_PENDING } from '../../../include/access/xlogutils.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { RBM_NORMAL } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferGetPageSize, BufferIsValid } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetContents, PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Mem, Ptr, alignDown, allocOf, arrAt, bytesOf, copyAs, memOf, memcpy, memset, newArray, numbers, offOf, ptrTo, readU16, setPlain, sizeof } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { ItemIdData } from '../../../include/storage/itemid.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';

/** For error reports. */
const $c = 'nbtxlog.c';

export let opCtx: MemoryContextData = null; // working memory for operations
export function set_opCtx(v: MemoryContextData): MemoryContextData { return (opCtx = v); }

/**
 * _bt_restore_page -- re-enter all the index tuples on a page
 *
 * The page is freshly init'd, and *from (length len) is a copy of what
 * had been its upper part (pd_upper to pd_special).  We assume that the
 * tuples had been added to the page in item-number order, and therefore
 * the one with highest item number appears first (lowest on the page).
 */
export function _bt_restore_page(page: Ptr, from_in: Ptr, len: number): void {
  let from$ = memOf(from_in), from = offOf(from_in);
  let itemsz: number = 0;
  const end: Ptr = ptrTo(from$, from + len);
  let i: number = 0;
  let nitems: number = 0;
  // To get the items back in the original order, we add them to the page in
  // reverse.  To figure out where one tuple ends and another begins, we
  // have to scan them in forward order first.
  i = 0;
  const itemsizes = numbers(Uint16Array, 408);
  const items: Arr<any> = newArray(408, null);
  const itupdata = IndexTupleData.alloc();
  while (from < end.$o) {
    // As we step through the items, 'from' won't always be properly
    // aligned, so we need to use memcpy().  Further, we use void * here
    // for our items array for the same reason; wouldn't want the compiler
    // or anyone thinking that an item is aligned when it isn't.
    memcpy(itupdata, ptrTo(from$, from), sizeof(IndexTupleData));
    itemsz = IndexTupleSize(itupdata);
    itemsz = alignDown(itemsz + 7, 8);
    items[i] = ptrTo(from$, from);
    itemsizes[i] = itemsz & 0xffff;
    i++;
    from += itemsz;
  }
  nitems = i;
  for (i = nitems - 1; i >= 0; i--) {
    if (PageAddItemExtended(page, items[i], itemsizes[i], nitems - i & 0xffff, 0) === InvalidOffsetNumber) {
      throw elog(24, $c, 75, '_bt_restore_page')("_bt_restore_page: cannot add item to page");
    }
  }
}

export function _bt_restore_meta(record: XLogReaderState, block_id: number): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  let metabuf: Buffer = 0;
  let metapg: Ptr = null;
  let md: BTMetaPageData = null;
  let pageop: BTPageOpaqueData = null;
  let xlrec: xl_btree_metadata = null;
  let ptr: Ptr = null;
  const len = [0];
  metabuf = XLogInitBufferForRedo(record, block_id);
  ptr = XLogRecGetBlockData(record, block_id, len);
  xlrec = xl_btree_metadata.of(ptr);
  metapg = BufferGetPage(metabuf);
  _bt_pageinit(metapg, BufferGetPageSize(metabuf));
  md = BTMetaPageData.of(PageGetContents(metapg));
  md.btm_magic = BTREE_MAGIC;
  md.btm_version = xlrec.version;
  md.btm_root = xlrec.root;
  md.btm_level = xlrec.level;
  md.btm_fastroot = xlrec.fastroot;
  md.btm_fastlevel = xlrec.fastlevel;
  // Cannot log BTREE_MIN_VERSION index metapage without upgrade
  md.btm_last_cleanup_num_delpages = xlrec.last_cleanup_num_delpages;
  md.btm_last_cleanup_num_heap_tuples = -1;
  md.btm_allequalimage = xlrec.allequalimage;
  pageop = BTPageOpaqueData.of((PageValidateSpecialPointer(metapg), metapg.$add(PageHeaderData.of(metapg).pd_special)));
  pageop.btpo_flags = BTP_META;
  // Set pd_lower just past the end of the metadata.  This is essential,
  // because without doing so, metadata will be lost if xlog.c compresses
  // the page.
  PageHeaderData.of(metapg).pd_lower = md.$add(BTMetaPageData.$size).$o - metapg.$o & 0xffff;
  PageSetLSN(metapg, lsn);
  MarkBufferDirty(metabuf);
  UnlockReleaseBuffer(metabuf);
}

/**
 * _bt_clear_incomplete_split -- clear INCOMPLETE_SPLIT flag on a page
 *
 * This is a common subroutine of the redo functions of all the WAL record
 * types that can insert a downlink: insert, split, and newroot.
 */
export function _bt_clear_incomplete_split(record: XLogReaderState, block_id: number): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const buf = [0];
  if (XLogReadBufferForRedo(record, block_id, buf) === BLK_NEEDS_REDO) {
    const page: Ptr = BufferGetPage(buf[0]);
    const pageop: BTPageOpaqueData = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    pageop.btpo_flags &= ~BTP_INCOMPLETE_SPLIT;
    PageSetLSN(page, lsn);
    MarkBufferDirty(buf[0]);
  }
  if (BufferIsValid(buf[0])) {
    UnlockReleaseBuffer(buf[0]);
  }
}

export function btree_xlog_insert(isleaf: boolean, ismeta: boolean, posting: boolean, record: XLogReaderState): void {
  let $tmp: Ptr;
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_btree_insert = xl_btree_insert.of(record.record.main_data);
  const buffer = [0];
  let page: Ptr = null;
  // Insertion to an internal page finishes an incomplete split at the child
  // level.  Clear the incomplete-split flag in the child.  Note: during
  // normal operation, the child and parent pages are locked at the same
  // time (the locks are coupled), so that clearing the flag and inserting
  // the downlink appear atomic to other backends.  We don't bother with
  // that during replay, because readers don't care about the
  // incomplete-split flag and there cannot be updates happening.
  if (!isleaf) {
    _bt_clear_incomplete_split(record, 1);
  }
  if (XLogReadBufferForRedo(record, 0, buffer) === BLK_NEEDS_REDO) {
    const datalen = [0];
    let datapos$: Mem = memOf($tmp = XLogRecGetBlockData(record, 0, datalen)), datapos = offOf($tmp);
    page = BufferGetPage(buffer[0]);
    if (!posting) {
      // Simple retail insertion
      if (PageAddItemExtended(page, ptrTo(datapos$, datapos), datalen[0], xlrec.offnum, 0) === InvalidOffsetNumber) {
        throw elog(24, $c, 188, 'btree_xlog_insert')("failed to add new item");
      }
    } else {
      let itemid: ItemIdData = null;
      let oposting: IndexTupleData = null;
      let newitem: IndexTupleData = null;
      let nposting: IndexTupleData = null;
      let postingoff: number = 0;
      // A posting list split occurred during leaf page insertion.  WAL
      // record data will start with an offset number representing the
      // point in an existing posting list that a split occurs at.
      //
      // Use _bt_swap_posting() to repeat posting list split steps from
      // primary.  Note that newitem from WAL record is 'orignewitem',
      // not the final version of newitem that is actually inserted on
      // page.
      postingoff = readU16(ptrTo(datapos$, datapos));
      datapos += 2;
      datalen[0] -= 2;
      itemid = PageGetItemId(page, -1 + xlrec.offnum & 0xffff);
      oposting = IndexTupleData.of(PageGetItem(page, itemid));
      // Use mutable, aligned newitem copy in _bt_swap_posting()
      newitem = CopyIndexTuple(IndexTupleData.of(ptrTo(datapos$, datapos)));
      nposting = _bt_swap_posting(newitem, oposting, postingoff);
      // Replace existing posting list with post-split version
      memcpy(oposting, nposting, alignDown(IndexTupleSize(nposting) + 7, 8));
      // Insert "final" new item (not orignewitem from WAL stream)
      if (PageAddItemExtended(page, newitem, datalen[0], xlrec.offnum, 0) === InvalidOffsetNumber) {
        throw elog(24, $c, 226, 'btree_xlog_insert')("failed to add posting split new item");
      }
    }
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
  // Note: in normal operation, we'd update the metapage while still holding
  // lock on the page we inserted into.  But during replay it's not
  // necessary to hold that lock, since no other index updates can be
  // happening concurrently, and readers will cope fine with following an
  // obsolete link from the metapage.
  if (ismeta) {
    _bt_restore_meta(record, 2);
  }
}

export function btree_xlog_split(newitemonleft: boolean, record: XLogReaderState): void {
  let $tmp: Ptr;
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_btree_split = xl_btree_split.of(record.record.main_data);
  const isleaf: boolean = xlrec.level === 0;
  const buf = [0];
  let rbuf: Buffer = 0;
  let rpage: Ptr = null;
  let ropaque: BTPageOpaqueData = null;
  let datapos$: Mem = null, datapos = 0;
  const datalen = [0];
  const origpagenumber = [0];
  const rightpagenumber = [0];
  const spagenumber = [0];
  XLogRecGetBlockTag(record, 0, null, null, origpagenumber);
  XLogRecGetBlockTag(record, 1, null, null, rightpagenumber);
  if (!XLogRecGetBlockTagExtended(record, 2, null, null, spagenumber, null)) {
    spagenumber[0] = P_NONE;
  }
  // Clear the incomplete split flag on the appropriate child page one level
  // down when origpage/buf is an internal page (there must have been
  // cascading page splits during original execution in the event of an
  // internal page split).  This is like the corresponding btree_xlog_insert
  // call for internal pages.  We're not clearing the incomplete split flag
  // for the current page split here (you can think of this as part of the
  // insert of newitem that the page split action needs to perform in
  // passing).
  //
  // Like in btree_xlog_insert, this can be done before locking other pages.
  // We never need to couple cross-level locks in REDO routines.
  if (!isleaf) {
    _bt_clear_incomplete_split(record, 3);
  }
  // Reconstruct right (new) sibling page from scratch
  rbuf = XLogInitBufferForRedo(record, 1);
  datapos$ = memOf($tmp = XLogRecGetBlockData(record, 1, datalen)), datapos = offOf($tmp);
  rpage = BufferGetPage(rbuf);
  _bt_pageinit(rpage, BufferGetPageSize(rbuf));
  ropaque = BTPageOpaqueData.of((PageValidateSpecialPointer(rpage), rpage.$add(PageHeaderData.of(rpage).pd_special)));
  ropaque.btpo_prev = origpagenumber[0];
  ropaque.btpo_next = spagenumber[0];
  ropaque.btpo_level = xlrec.level;
  ropaque.btpo_flags = (isleaf ? BTP_LEAF : 0) & 0xffff;
  ropaque.btpo_cycleid = 0;
  _bt_restore_page(rpage, ptrTo(datapos$, datapos), datalen[0] | 0);
  PageSetLSN(rpage, lsn);
  MarkBufferDirty(rbuf);
  // Now reconstruct original page (left half of split)
  if (XLogReadBufferForRedo(record, 0, buf) === BLK_NEEDS_REDO) {
    // To retain the same physical order of the tuples that they had, we
    // initialize a temporary empty page for the left page and add all the
    // items to that in item number order.  This mirrors how _bt_split()
    // works.  Retaining the same physical order makes WAL consistency
    // checking possible.  See also _bt_restore_page(), which does the
    // same for the right page.
    const origpage: Ptr = BufferGetPage(buf[0]);
    const oopaque: BTPageOpaqueData = BTPageOpaqueData.of((PageValidateSpecialPointer(origpage), origpage.$add(PageHeaderData.of(origpage).pd_special)));
    let off: OffsetNumber = 0;
    let newitem: IndexTupleData = null;
    let left_hikey: IndexTupleData = null;
    let nposting: IndexTupleData = null;
    let newitemsz: number = 0;
    let left_hikeysz: number = 0;
    let leftpage: Ptr = null;
    let leftoff: OffsetNumber = 0;
    let replacepostingoff: OffsetNumber = InvalidOffsetNumber;
    datapos$ = memOf($tmp = XLogRecGetBlockData(record, 0, datalen)), datapos = offOf($tmp);
    if (newitemonleft || xlrec.postingoff !== 0) {
      newitem = IndexTupleData.of(ptrTo(datapos$, datapos));
      newitemsz = alignDown(IndexTupleSize(newitem) + 7, 8);
      datapos += newitemsz;
      datalen[0] -= newitemsz;
      if (xlrec.postingoff !== 0) {
        let itemid: ItemIdData = null;
        let oposting: IndexTupleData = null;
        // Posting list must be at offset number before new item's
        replacepostingoff = -1 + xlrec.newitemoff & 0xffff;
        // Use mutable, aligned newitem copy in _bt_swap_posting()
        newitem = CopyIndexTuple(newitem);
        itemid = PageGetItemId(origpage, replacepostingoff);
        oposting = IndexTupleData.of(PageGetItem(origpage, itemid));
        nposting = _bt_swap_posting(newitem, oposting, xlrec.postingoff);
      }
    }
    // Extract left hikey and its size.  We assume that 16-bit alignment
    // is enough to apply IndexTupleSize (since it's fetching from a
    // uint16 field).
    left_hikey = IndexTupleData.of(ptrTo(datapos$, datapos));
    left_hikeysz = alignDown(IndexTupleSize(left_hikey) + 7, 8);
    datapos += left_hikeysz;
    datalen[0] -= left_hikeysz;
    leftpage = PageGetTempPageCopySpecial(origpage);
    // Add high key tuple from WAL record to temp page
    leftoff = P_HIKEY;
    if (PageAddItemExtended(leftpage, left_hikey, left_hikeysz, 1, 0) === InvalidOffsetNumber) {
      throw elog(21, $c, 368, 'btree_xlog_split')("failed to add high key to left page after split");
    }
    leftoff = 1 + leftoff & 0xffff;
    for (off = (oopaque.btpo_next === 0 ? 1 : 2) & 0xffff; off < xlrec.firstrightoff; off++) {
      let itemid: ItemIdData = null;
      let itemsz: number = 0;
      let item: IndexTupleData = null;
      // Add replacement posting list when required
      if (off === replacepostingoff) {
        if (PageAddItemExtended(leftpage, nposting, alignDown(IndexTupleSize(nposting) + 7, 8), leftoff, 0) === InvalidOffsetNumber) {
          throw elog(21, $c, 383, 'btree_xlog_split')("failed to add new posting list item to left page after split");
        }
        leftoff = 1 + leftoff & 0xffff;
        continue;
        // don't insert oposting
      // add the new item if it was inserted on left page
      } else if (newitemonleft && off === xlrec.newitemoff) {
        if (PageAddItemExtended(leftpage, newitem, newitemsz, leftoff, 0) === InvalidOffsetNumber) {
          throw elog(21, $c, 392, 'btree_xlog_split')("failed to add new item to left page after split");
        }
        leftoff = 1 + leftoff & 0xffff;
      }
      itemid = PageGetItemId(origpage, off);
      itemsz = itemid.lp_len;
      item = IndexTupleData.of(PageGetItem(origpage, itemid));
      if (PageAddItemExtended(leftpage, item, itemsz, leftoff, 0) === InvalidOffsetNumber) {
        throw elog(21, $c, 400, 'btree_xlog_split')("failed to add old item to left page after split");
      }
      leftoff = 1 + leftoff & 0xffff;
    }
    // cope with possibility that newitem goes at the end
    if (newitemonleft && off === xlrec.newitemoff) {
      if (PageAddItemExtended(leftpage, newitem, newitemsz, leftoff, 0) === InvalidOffsetNumber) {
        throw elog(21, $c, 408, 'btree_xlog_split')("failed to add new item to left page after split");
      }
      leftoff = 1 + leftoff & 0xffff;
    }
    PageRestoreTempPage(leftpage, origpage);
    // Fix opaque fields
    oopaque.btpo_flags = BTP_INCOMPLETE_SPLIT;
    if (isleaf) {
      oopaque.btpo_flags |= BTP_LEAF;
    }
    oopaque.btpo_next = rightpagenumber[0];
    oopaque.btpo_cycleid = 0;
    PageSetLSN(origpage, lsn);
    MarkBufferDirty(buf[0]);
  }
  // Fix left-link of the page to the right of the new right sibling
  if (spagenumber[0] !== P_NONE) {
    const sbuf = [0];
    if (XLogReadBufferForRedo(record, 2, sbuf) === BLK_NEEDS_REDO) {
      const spage: Ptr = BufferGetPage(sbuf[0]);
      const spageop: BTPageOpaqueData = BTPageOpaqueData.of((PageValidateSpecialPointer(spage), spage.$add(PageHeaderData.of(spage).pd_special)));
      spageop.btpo_prev = rightpagenumber[0];
      PageSetLSN(spage, lsn);
      MarkBufferDirty(sbuf[0]);
    }
    if (BufferIsValid(sbuf[0])) {
      UnlockReleaseBuffer(sbuf[0]);
    }
  }
  // Finally, release the remaining buffers.  sbuf, rbuf, and buf must be
  // released together, so that readers cannot observe inconsistencies.
  UnlockReleaseBuffer(rbuf);
  if (BufferIsValid(buf[0])) {
    UnlockReleaseBuffer(buf[0]);
  }
}

export function btree_xlog_dedup(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_btree_dedup = xl_btree_dedup.of(record.record.main_data);
  const buf = [0];
  if (XLogReadBufferForRedo(record, 0, buf) === BLK_NEEDS_REDO) {
    const ptr: Ptr = XLogRecGetBlockData(record, 0, null);
    const page: Ptr = BufferGetPage(buf[0]);
    const opaque: BTPageOpaqueData = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    let offnum: OffsetNumber = 0;
    let minoff: OffsetNumber = 0;
    let maxoff: OffsetNumber = 0;
    let state_: BTDedupStateData = null;
    let intervals: BTDedupInterval = null;
    let newpage: Ptr = null;
    state_ = new BTDedupStateData();
    state_.deduplicate = true; // unused
    state_.nmaxitems = 0; // unused
    // Conservatively use larger maxpostingsize than primary
    state_.maxpostingsize = BTMaxItemSize;
    state_.base = null;
    state_.baseoff = InvalidOffsetNumber;
    state_.basetupsize = 0;
    state_.htids = ItemPointerData.palloc(state_.maxpostingsize);
    state_.nhtids = 0;
    state_.nitems = 0;
    state_.phystupsize = 0;
    state_.nintervals = 0;
    minoff = (opaque.btpo_next === 0 ? 1 : 2) & 0xffff;
    maxoff = PageGetMaxOffsetNumber(page);
    newpage = PageGetTempPageCopySpecial(page);
    if (opaque.btpo_next !== 0) {
      const itemid: ItemIdData = PageGetItemId(page, P_HIKEY);
      const itemsz: number = itemid.lp_len;
      const item: IndexTupleData = IndexTupleData.of(PageGetItem(page, itemid));
      if (PageAddItemExtended(newpage, item, itemsz, 1, 0) === InvalidOffsetNumber) {
        throw elog(21, $c, 497, 'btree_xlog_dedup')("deduplication failed to add highkey");
      }
    }
    intervals = BTDedupInterval.of(ptr);
    for (offnum = minoff; offnum <= maxoff; offnum = 1 + offnum & 0xffff) {
      const itemid: ItemIdData = PageGetItemId(page, offnum);
      const itup: IndexTupleData = IndexTupleData.of(PageGetItem(page, itemid));
      if (offnum === minoff) {
        _bt_dedup_start_pending(state_, itup, offnum);
      } else if (state_.nintervals < xlrec.nintervals && state_.baseoff === BTDedupInterval.at(intervals, state_.nintervals).baseoff && state_.nitems < BTDedupInterval.at(intervals, state_.nintervals).nitems) {
        if (!_bt_dedup_save_htid(state_, itup)) {
          throw elog(21, $c, 515, 'btree_xlog_dedup')("deduplication failed to add heap tid to pending posting list");
        }
      } else {
        _bt_dedup_finish_pending(newpage, state_);
        _bt_dedup_start_pending(state_, itup, offnum);
      }
    }
    _bt_dedup_finish_pending(newpage, state_);
    if ((opaque.btpo_flags & 64) !== 0) {
      const nopaque: BTPageOpaqueData = BTPageOpaqueData.of((PageValidateSpecialPointer(newpage), newpage.$add(PageHeaderData.of(newpage).pd_special)));
      nopaque.btpo_flags &= ~BTP_HAS_GARBAGE;
    }
    PageRestoreTempPage(newpage, page);
    PageSetLSN(page, lsn);
    MarkBufferDirty(buf[0]);
  }
  if (BufferIsValid(buf[0])) {
    UnlockReleaseBuffer(buf[0]);
  }
}

export function btree_xlog_updates(page: Ptr, updatedoffsets: Arr<OffsetNumber>, updates: xl_btree_update, nupdated: number): void {
  let vacposting: BTVacuumPostingData = null;
  let origtuple: IndexTupleData = null;
  let itemid: ItemIdData = null;
  let itemsz: number = 0;
  for (let i: number = 0; i < nupdated; i++) {
    itemid = PageGetItemId(page, updatedoffsets[i]);
    origtuple = IndexTupleData.of(PageGetItem(page, itemid));
    vacposting = allocOf(BTVacuumPostingData, 12 /* deletetids */ + updates.ndeletedtids * 2);
    vacposting.updatedoffset = updatedoffsets[i];
    vacposting.itup = origtuple;
    vacposting.ndeletedtids = updates.ndeletedtids;
    copyAs(vacposting.deletetids, "u16", updates.$add(SizeOfBtreeUpdate), "mem", updates.ndeletedtids * 2);
    _bt_update_posting(vacposting);
    // Overwrite updated version of tuple
    itemsz = alignDown(IndexTupleSize(vacposting.itup) + 7, 8);
    if (!PageIndexTupleOverwrite(page, updatedoffsets[i], vacposting.itup, itemsz)) {
      throw elog(24, $c, 573, 'btree_xlog_updates')("failed to update partially dead item");
    }
    pfree(vacposting.itup);
    pfree(vacposting);
    // advance to next xl_btree_update from array
    updates = xl_btree_update.from(updates, SizeOfBtreeUpdate + (updates.ndeletedtids * 2));
  }
}

export function btree_xlog_vacuum(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_btree_vacuum = xl_btree_vacuum.of(record.record.main_data);
  const buffer = [0];
  let page: Ptr = null;
  let opaque: BTPageOpaqueData = null;
  // We need to take a cleanup lock here, just like btvacuumpage(). However,
  // it isn't necessary to exhaustively get a cleanup lock on every block in
  // the index during recovery (just getting a cleanup lock on pages with
  // items to kill suffices).  See nbtree/README for details.
  if (XLogReadBufferForRedoExtended(record, 0, RBM_NORMAL, true, buffer) === BLK_NEEDS_REDO) {
    const ptr: Ptr = XLogRecGetBlockData(record, 0, null);
    page = BufferGetPage(buffer[0]);
    if (xlrec.nupdated > 0) {
      let updatedoffsets: Arr<OffsetNumber> = null;
      let updates: xl_btree_update = null;
      updatedoffsets = arrAt(ptr.$add(xlrec.ndeleted * 2), "u16");
      updates = xl_btree_update.of(bytesOf(updatedoffsets, "u16").$add(xlrec.nupdated * 2));
      btree_xlog_updates(page, updatedoffsets, updates, xlrec.nupdated);
    }
    if (xlrec.ndeleted > 0) {
      PageIndexMultiDelete(page, arrAt(ptr, "u16"), xlrec.ndeleted);
    }
    // Clear the vacuum cycle ID, and mark the page as not containing any
    // LP_DEAD items
    opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    opaque.btpo_cycleid = 0;
    opaque.btpo_flags &= ~BTP_HAS_GARBAGE;
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

export function btree_xlog_delete(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_btree_delete = xl_btree_delete.of(record.record.main_data);
  const buffer = [0];
  let page: Ptr = null;
  let opaque: BTPageOpaqueData = null;
  // If we have any conflict processing to do, it must happen before we
  // update the page
  if (standbyState >= STANDBY_SNAPSHOT_PENDING) {
    const rlocator = RelFileLocator.alloc();
    XLogRecGetBlockTag(record, 0, rlocator, null, null);
    ResolveRecoveryConflictWithSnapshot(xlrec.snapshotConflictHorizon, xlrec.isCatalogRel, setPlain(RelFileLocator.alloc(), rlocator, 12));
  }
  // We don't need to take a cleanup lock to apply these changes. See
  // nbtree/README for details.
  if (XLogReadBufferForRedo(record, 0, buffer) === BLK_NEEDS_REDO) {
    const ptr: Ptr = XLogRecGetBlockData(record, 0, null);
    page = BufferGetPage(buffer[0]);
    if (xlrec.nupdated > 0) {
      let updatedoffsets: Arr<OffsetNumber> = null;
      let updates: xl_btree_update = null;
      updatedoffsets = arrAt(ptr.$add(xlrec.ndeleted * 2), "u16");
      updates = xl_btree_update.of(bytesOf(updatedoffsets, "u16").$add(xlrec.nupdated * 2));
      btree_xlog_updates(page, updatedoffsets, updates, xlrec.nupdated);
    }
    if (xlrec.ndeleted > 0) {
      PageIndexMultiDelete(page, arrAt(ptr, "u16"), xlrec.ndeleted);
    }
    // Do *not* clear the vacuum cycle ID, but do mark the page as not
    // containing any LP_DEAD items
    opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    opaque.btpo_flags &= ~BTP_HAS_GARBAGE;
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

export function btree_xlog_mark_page_halfdead(info: number, record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_btree_mark_page_halfdead = xl_btree_mark_page_halfdead.of(record.record.main_data);
  const buffer = [0];
  let page: Ptr = null;
  let pageop: BTPageOpaqueData = null;
  // In normal operation, we would lock all the pages this WAL record
  // touches before changing any of them.  In WAL replay, it should be okay
  // to lock just one page at a time, since no concurrent index updates can
  // be happening, and readers should not care whether they arrive at the
  // target page or not (since it's surely empty).
  // to-be-deleted subtree's parent page
  if (XLogReadBufferForRedo(record, 1, buffer) === BLK_NEEDS_REDO) {
    let poffset: OffsetNumber = 0;
    let itemid: ItemIdData = null;
    let itup: IndexTupleData = null;
    let nextoffset: OffsetNumber = 0;
    let rightsib: BlockNumber = 0;
    page = BufferGetPage(buffer[0]);
    pageop = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    poffset = xlrec.poffset;
    nextoffset = 1 + poffset & 0xffff;
    itemid = PageGetItemId(page, nextoffset);
    itup = IndexTupleData.of(PageGetItem(page, itemid));
    rightsib = BTreeTupleGetDownLink(itup);
    itemid = PageGetItemId(page, poffset);
    itup = IndexTupleData.of(PageGetItem(page, itemid));
    BTreeTupleSetDownLink(itup, rightsib);
    nextoffset = 1 + poffset & 0xffff;
    PageIndexTupleDelete(page, nextoffset);
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  // Don't need to couple cross-level locks in REDO routines, so release
  // lock on internal page immediately
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
  // Rewrite the leaf page as a halfdead page
  buffer[0] = XLogInitBufferForRedo(record, 0);
  page = BufferGetPage(buffer[0]);
  _bt_pageinit(page, BufferGetPageSize(buffer[0]));
  pageop = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  pageop.btpo_prev = xlrec.leftblk;
  pageop.btpo_next = xlrec.rightblk;
  pageop.btpo_level = 0;
  pageop.btpo_flags = BTP_HALF_DEAD | BTP_LEAF;
  pageop.btpo_cycleid = 0;
  const trunctuple = IndexTupleData.alloc();
  // Construct a dummy high key item that points to top parent page (value
  // is InvalidBlockNumber when the top parent page is the leaf page itself)
  memset(trunctuple, 0, sizeof(IndexTupleData));
  trunctuple.t_info = sizeof(IndexTupleData);
  BTreeTupleSetTopParent(trunctuple, xlrec.topparent);
  if (PageAddItemExtended(page, trunctuple, sizeof(IndexTupleData), 1, 0) === InvalidOffsetNumber) {
    throw elog(21, $c, 780, 'btree_xlog_mark_page_halfdead')("could not add dummy high key to half-dead page");
  }
  PageSetLSN(page, lsn);
  MarkBufferDirty(buffer[0]);
  UnlockReleaseBuffer(buffer[0]);
}

export function btree_xlog_unlink_page(info: number, record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_btree_unlink_page = xl_btree_unlink_page.of(record.record.main_data);
  let leftsib: BlockNumber = 0;
  let rightsib: BlockNumber = 0;
  let level: number = 0;
  let isleaf: boolean = false;
  const leftbuf = [0];
  let target: Buffer = 0;
  const rightbuf = [0];
  let page: Ptr = null;
  let pageop: BTPageOpaqueData = null;
  leftsib = xlrec.leftsib;
  rightsib = xlrec.rightsib;
  level = xlrec.level;
  isleaf = level === 0;
  let safexid = FullTransactionId.alloc();
  setPlain(safexid, xlrec.safexid, 8);
  // No leaftopparent for level 0 (leaf page) or level 1 target
  // In normal operation, we would lock all the pages this WAL record
  // touches before changing any of them.  In WAL replay, we at least lock
  // the pages in the same standard left-to-right order (leftsib, target,
  // rightsib), and don't release the sibling locks until the target is
  // marked deleted.
  // Fix right-link of left sibling, if any
  if (leftsib !== P_NONE) {
    if (XLogReadBufferForRedo(record, 1, leftbuf) === BLK_NEEDS_REDO) {
      page = BufferGetPage(leftbuf[0]);
      pageop = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
      pageop.btpo_next = rightsib;
      PageSetLSN(page, lsn);
      MarkBufferDirty(leftbuf[0]);
    }
  } else {
    leftbuf[0] = InvalidBuffer;
  }
  // Rewrite target page as empty deleted page
  target = XLogInitBufferForRedo(record, 0);
  page = BufferGetPage(target);
  _bt_pageinit(page, BufferGetPageSize(target));
  pageop = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  pageop.btpo_prev = leftsib;
  pageop.btpo_next = rightsib;
  pageop.btpo_level = level;
  BTPageSetDeleted(page, setPlain(FullTransactionId.alloc(), safexid, 8));
  if (isleaf) {
    pageop.btpo_flags |= BTP_LEAF;
  }
  pageop.btpo_cycleid = 0;
  PageSetLSN(page, lsn);
  MarkBufferDirty(target);
  // Fix left-link of right sibling
  if (XLogReadBufferForRedo(record, 2, rightbuf) === BLK_NEEDS_REDO) {
    page = BufferGetPage(rightbuf[0]);
    pageop = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    pageop.btpo_prev = leftsib;
    PageSetLSN(page, lsn);
    MarkBufferDirty(rightbuf[0]);
  }
  // Release siblings
  if (BufferIsValid(leftbuf[0])) {
    UnlockReleaseBuffer(leftbuf[0]);
  }
  if (BufferIsValid(rightbuf[0])) {
    UnlockReleaseBuffer(rightbuf[0]);
  }
  // Release target
  UnlockReleaseBuffer(target);
  // If we deleted a parent of the targeted leaf page, instead of the leaf
  // itself, update the leaf to point to the next remaining child in the
  // to-be-deleted subtree
  if (record.record.max_block_id >= 3 && record.record.blocks[3].in_use) {
    // There is no real data on the page, so we just re-create it from
    // scratch using the information from the WAL record.
    //
    // Note that we don't end up here when the target page is also the
    // leafbuf page.  There is no need to add a dummy hikey item with a
    // top parent link when deleting leafbuf because it's the last page
    // we'll delete in the subtree undergoing deletion.
    let leafbuf: Buffer = 0;
    leafbuf = XLogInitBufferForRedo(record, 3);
    page = BufferGetPage(leafbuf);
    _bt_pageinit(page, BufferGetPageSize(leafbuf));
    pageop = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    pageop.btpo_flags = BTP_HALF_DEAD | BTP_LEAF;
    pageop.btpo_prev = xlrec.leafleftsib;
    pageop.btpo_next = xlrec.leafrightsib;
    pageop.btpo_level = 0;
    pageop.btpo_cycleid = 0;
    const trunctuple = IndexTupleData.alloc();
    // Add a dummy hikey item
    memset(trunctuple, 0, sizeof(IndexTupleData));
    trunctuple.t_info = sizeof(IndexTupleData);
    BTreeTupleSetTopParent(trunctuple, xlrec.leaftopparent);
    if (PageAddItemExtended(page, trunctuple, sizeof(IndexTupleData), 1, 0) === InvalidOffsetNumber) {
      throw elog(21, $c, 914, 'btree_xlog_unlink_page')("could not add dummy high key to half-dead page");
    }
    PageSetLSN(page, lsn);
    MarkBufferDirty(leafbuf);
    UnlockReleaseBuffer(leafbuf);
  }
  // Update metapage if needed
  if (info === XLOG_BTREE_UNLINK_PAGE_META) {
    _bt_restore_meta(record, 4);
  }
}

export function btree_xlog_newroot(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_btree_newroot = xl_btree_newroot.of(record.record.main_data);
  let buffer: Buffer = 0;
  let page: Ptr = null;
  let pageop: BTPageOpaqueData = null;
  let ptr: Ptr = null;
  const len = [0];
  buffer = XLogInitBufferForRedo(record, 0);
  page = BufferGetPage(buffer);
  _bt_pageinit(page, BufferGetPageSize(buffer));
  pageop = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  pageop.btpo_flags = BTP_ROOT;
  pageop.btpo_prev = pageop.btpo_next = P_NONE;
  pageop.btpo_level = xlrec.level;
  if (xlrec.level === 0) {
    pageop.btpo_flags |= BTP_LEAF;
  }
  pageop.btpo_cycleid = 0;
  if (xlrec.level > 0) {
    ptr = XLogRecGetBlockData(record, 0, len);
    _bt_restore_page(page, ptr, len[0] | 0);
    // Clear the incomplete-split flag in left child
    _bt_clear_incomplete_split(record, 1);
  }
  PageSetLSN(page, lsn);
  MarkBufferDirty(buffer);
  UnlockReleaseBuffer(buffer);
  _bt_restore_meta(record, 2);
}

/**
 * In general VACUUM must defer recycling as a way of avoiding certain race
 * conditions.  Deleted pages contain a safexid value that is used by VACUUM
 * to determine whether or not it's safe to place a page that was deleted by
 * VACUUM earlier into the FSM now.  See nbtree/README.
 *
 * As far as any backend operating during original execution is concerned, the
 * FSM is a cache of recycle-safe pages; the mere presence of the page in the
 * FSM indicates that the page must already be safe to recycle (actually,
 * _bt_allocbuf() verifies it's safe using BTPageIsRecyclable(), but that's
 * just because it would be unwise to completely trust the FSM, given its
 * current limitations).
 *
 * This isn't sufficient to prevent similar concurrent recycling race
 * conditions during Hot Standby, though.  For that we need to log a
 * xl_btree_reuse_page record at the point that a page is actually recycled
 * and reused for an entirely unrelated page inside _bt_split().  These
 * records include the same safexid value from the original deleted page,
 * stored in the record's snapshotConflictHorizon field.
 *
 * The GlobalVisCheckRemovableFullXid() test in BTPageIsRecyclable() is used
 * to determine if it's safe to recycle a page.  This mirrors our own test:
 * the PGPROC->xmin > limitXmin test inside GetConflictingVirtualXIDs().
 * Consequently, one XID value achieves the same exclusion effect on primary
 * and standby.
 */
export function btree_xlog_reuse_page(record: XLogReaderState): void {
  const xlrec: xl_btree_reuse_page = xl_btree_reuse_page.of(record.record.main_data);
  if (standbyState >= STANDBY_SNAPSHOT_PENDING) {
    ResolveRecoveryConflictWithSnapshotFullXid(setPlain(FullTransactionId.alloc(), xlrec.snapshotConflictHorizon, 8), xlrec.isCatalogRel, setPlain(RelFileLocator.alloc(), xlrec, 12));
  }
}

export function btree_redo(record: XLogReaderState): void {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  let oldCtx: MemoryContextData = null;
  oldCtx = MemoryContextSwitchTo(opCtx);
  switch (info) {
    case XLOG_BTREE_INSERT_LEAF:
      btree_xlog_insert(true, false, false, record);
      break;
    case XLOG_BTREE_INSERT_UPPER:
      btree_xlog_insert(false, false, false, record);
      break;
    case XLOG_BTREE_INSERT_META:
      btree_xlog_insert(false, true, false, record);
      break;
    case XLOG_BTREE_SPLIT_L:
      btree_xlog_split(true, record);
      break;
    case XLOG_BTREE_SPLIT_R:
      btree_xlog_split(false, record);
      break;
    case XLOG_BTREE_INSERT_POST:
      btree_xlog_insert(true, false, true, record);
      break;
    case XLOG_BTREE_DEDUP:
      btree_xlog_dedup(record);
      break;
    case XLOG_BTREE_VACUUM:
      btree_xlog_vacuum(record);
      break;
    case XLOG_BTREE_DELETE:
      btree_xlog_delete(record);
      break;
    case XLOG_BTREE_MARK_PAGE_HALFDEAD:
      btree_xlog_mark_page_halfdead(info, record);
      break;
    case XLOG_BTREE_UNLINK_PAGE:
    case XLOG_BTREE_UNLINK_PAGE_META:
      btree_xlog_unlink_page(info, record);
      break;
    case XLOG_BTREE_NEWROOT:
      btree_xlog_newroot(record);
      break;
    case XLOG_BTREE_REUSE_PAGE:
      btree_xlog_reuse_page(record);
      break;
    case XLOG_BTREE_META_CLEANUP:
      _bt_restore_meta(record, 0);
      break;
    default:
      throw elog(24, $c, 1056, 'btree_redo')("btree_redo: unknown op code %u", info);
  }
  MemoryContextSwitchTo(oldCtx);
  MemoryContextReset(opCtx);
}

export function btree_xlog_startup(): void {
  opCtx = AllocSetContextCreateInternal(CurrentMemoryContext, $("Btree recovery temporary context"), 0, 8192, 8388608);
}

export function btree_xlog_cleanup(): void {
  MemoryContextDelete(opCtx);
  opCtx = null;
}

/** Mask a btree page before performing consistency checks on it. */
export function btree_mask(pagedata: Ptr, blkno: BlockNumber): void {
  const page: Ptr = pagedata;
  let maskopaq: BTPageOpaqueData = null;
  mask_page_lsn_and_checksum(page);
  mask_page_hint_bits(page);
  mask_unused_space(page);
  maskopaq = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  if ((maskopaq.btpo_flags & 1) !== 0) {
    // In btree leaf pages, it is possible to modify the LP_FLAGS without
    // emitting any WAL record. Hence, mask the line pointer flags. See
    // _bt_killitems(), _bt_check_unique() for details.
    mask_lp_flags(page);
  }
  // BTP_HAS_GARBAGE is just an un-logged hint bit. So, mask it. See
  // _bt_delete_or_dedup_one_page(), _bt_killitems(), and _bt_check_unique()
  // for details.
  maskopaq.btpo_flags &= ~BTP_HAS_GARBAGE;
  // During replay of a btree page split, we don't set the BTP_SPLIT_END
  // flag of the right sibling and initialize the cycle_id to 0 for the same
  // page. See btree_xlog_split() for details.
  maskopaq.btpo_flags &= ~BTP_SPLIT_END;
  maskopaq.btpo_cycleid = 0;
}

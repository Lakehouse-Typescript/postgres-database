// nbtdedup.c
//   Deduplicate or bottom-up delete items in Postgres btrees.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/nbtree/nbtdedup.c
import { CopyIndexTuple } from '../common/indextuple.ts';
import { _bt_delitems_delete_check } from './nbtpage.ts';
import { _bt_keep_natts_fast } from './nbtutils.ts';
import { wal_level } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogGetFakeLSN, XLogInsert, XLogRegisterBufData, XLogRegisterBuffer, XLogRegisterData } from '../transam/xloginsert.ts';
import { BufferGetBlockNumber, MarkBufferDirty } from '../../storage/buffer/bufmgr.ts';
import { PageAddItemExtended, PageGetExactFreeSpace, PageGetTempPageCopySpecial, PageRestoreTempPage } from '../../storage/page/bufpage.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { INDEX_SIZE_MASK, IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { BTDedupInterval, BTDedupStateData, BTP_HAS_GARBAGE, BTPageOpaqueData, BTREE_SINGLEVAL_FILLFACTOR, INDEX_ALT_TID_MASK, P_HIKEY } from '../../../include/access/nbtree.ts';
import { BTreeTupleGetHeapTID, BTreeTupleGetMaxHeapTID, BTreeTupleGetNPosting, BTreeTupleGetPosting, BTreeTupleGetPostingN, BTreeTupleGetPostingOffset, BTreeTupleIsPosting, BTreeTupleSetPosting } from '../../../include/access/nbtree.inline.ts';
import { SizeOfBtreeDedup, XLOG_BTREE_DEDUP, xl_btree_dedup } from '../../../include/access/nbtxlog.ts';
import { RM_BTREE_ID } from '../../../include/access/rmgr.ts';
import { TM_IndexDelete, TM_IndexDeleteOp, TM_IndexStatus } from '../../../include/access/tableam.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { REGBUF_STANDARD } from '../../../include/access/xloginsert.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { BufferGetPage } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData, SizeOfPageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetLSN, PageGetMaxOffsetNumber, PageGetPageSize, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerCopy, ItemPointerGetBlockNumber } from '../../../include/storage/itemptr.inline.ts';
import { InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { Ptr, alignDown, allocObjs, lazyObjs, memcpy, memmove, setPlain, sizeof, toInt16 } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { BTVacuumPostingData } from '../../../include/access/nbtree.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'nbtdedup.c';

/**
 * Perform a deduplication pass.
 *
 * The general approach taken here is to perform as much deduplication as
 * possible to free as much space as possible.  Note, however, that "single
 * value" strategy is used for !bottomupdedup callers when the page is full of
 * tuples of a single value.  Deduplication passes that apply the strategy
 * will leave behind a few untouched tuples at the end of the page, preparing
 * the page for an anticipated page split that uses nbtsplitloc.c's own single
 * value strategy.  Our high level goal is to delay merging the untouched
 * tuples until after the page splits.
 *
 * When a call to _bt_bottomupdel_pass() just took place (and failed), our
 * high level goal is to prevent a page split entirely by buying more time.
 * We still hope that a page split can be avoided altogether.  That's why
 * single value strategy is not even considered for bottomupdedup callers.
 *
 * The page will have to be split if we cannot successfully free at least
 * newitemsz (we also need space for newitem's line pointer, which isn't
 * included in caller's newitemsz).
 *
 * Note: Caller should have already deleted all existing items with their
 * LP_DEAD bits set.
 */
export function _bt_dedup_pass(rel: RelationData, buf: Buffer, newitem: IndexTupleData, newitemsz: number, bottomupdedup: boolean): void {
  let offnum: OffsetNumber = 0;
  let minoff: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  const page: Ptr = BufferGetPage(buf);
  const opaque: BTPageOpaqueData = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  let newpage: Ptr = null;
  let state_: BTDedupStateData = null;
  let pagesaving: number = 0;
  let singlevalstrat: boolean = false;
  const nkeyatts: number = rel.rd_index.indnkeyatts;
  let recptr: XLogRecPtr = 0;
  // Passed-in newitemsz is MAXALIGNED but does not include line pointer
  newitemsz += 4;
  // Initialize deduplication state.
  //
  // It would be possible for maxpostingsize (limit on posting list tuple
  // size) to be set to one third of the page.  However, it seems like a
  // good idea to limit the size of posting lists to one sixth of a page.
  // That ought to leave us with a good split point when pages full of
  // duplicates can be split several times.
  state_ = new BTDedupStateData();
  state_.deduplicate = true;
  state_.nmaxitems = 0;
  state_.maxpostingsize = 1352;
  // Metadata about base tuple of current pending posting list
  state_.base = null;
  state_.baseoff = InvalidOffsetNumber;
  state_.basetupsize = 0;
  // Metadata about current pending posting list TIDs
  state_.htids = ItemPointerData.palloc(state_.maxpostingsize);
  state_.nhtids = 0;
  state_.nitems = 0;
  // Size of all physical tuples to be replaced by pending posting list
  state_.phystupsize = 0;
  // nintervals should be initialized to zero
  state_.nintervals = 0;
  minoff = (opaque.btpo_next === 0 ? 1 : 2) & 0xffff;
  maxoff = PageGetMaxOffsetNumber(page);
  // Consider applying "single value" strategy, though only if the page
  // seems likely to be split in the near future
  if (!bottomupdedup) {
    singlevalstrat = _bt_do_singleval(rel, page, state_, minoff, newitem);
  }
  // Deduplicate items from page, and write them to newpage.
  //
  // Copy the original page's LSN into newpage copy.  This will become the
  // updated version of the page.  We need this because XLogInsert will
  // examine the LSN and possibly dump it in a page image.
  newpage = PageGetTempPageCopySpecial(page);
  PageSetLSN(newpage, PageGetLSN(page));
  // Copy high key, if any
  if (opaque.btpo_next !== 0) {
    const hitemid: ItemIdData = PageGetItemId(page, P_HIKEY);
    const hitemsz: number = hitemid.lp_len;
    const hitem: IndexTupleData = IndexTupleData.of(PageGetItem(page, hitemid));
    if (PageAddItemExtended(newpage, hitem, hitemsz, 1, 0) === InvalidOffsetNumber) {
      throw elog(21, $c, 131, '_bt_dedup_pass')("deduplication failed to add highkey");
    }
  }
  for (offnum = minoff; offnum <= maxoff; offnum = 1 + offnum & 0xffff) {
    const itemid: ItemIdData = PageGetItemId(page, offnum);
    const itup: IndexTupleData = IndexTupleData.of(PageGetItem(page, itemid));
    if (offnum === minoff) {
      // No previous/base tuple for the data item -- use the data item
      // as base tuple of pending posting list
      _bt_dedup_start_pending(state_, itup, offnum);
    } else if (state_.deduplicate && _bt_keep_natts_fast(rel, state_.base, itup) > nkeyatts && _bt_dedup_save_htid(state_, itup)) {
      // Tuple is equal to base tuple of pending posting list.  Heap
      // TID(s) for itup have been saved in state.
    } else {
      // Tuple is not equal to pending posting list tuple, or
      // _bt_dedup_save_htid() opted to not merge current item into
      // pending posting list for some other reason (e.g., adding more
      // TIDs would have caused posting list to exceed current
      // maxpostingsize).
      //
      // If state contains pending posting list with more than one item,
      // form new posting tuple and add it to our temp page (newpage).
      // Else add pending interval's base tuple to the temp page as-is.
      pagesaving += _bt_dedup_finish_pending(newpage, state_);
      if (singlevalstrat) {
        // Single value strategy's extra steps.
        //
        // Lower maxpostingsize for sixth and final large posting list
        // tuple at the point where 5 maxpostingsize-capped tuples
        // have either been formed or observed.
        //
        // When a sixth maxpostingsize-capped item is formed/observed,
        // stop merging together tuples altogether.  The few tuples
        // that remain at the end of the page won't be merged together
        // at all (at least not until after a future page split takes
        // place, when this page's newly allocated right sibling page
        // gets its first deduplication pass).
        if (state_.nmaxitems === 5) {
          _bt_singleval_fillfactor(page, state_, newitemsz);
        } else if (state_.nmaxitems === 6) {
          state_.deduplicate = false;
          singlevalstrat = false; // won't be back here
        }
      }
      // itup starts new pending posting list
      _bt_dedup_start_pending(state_, itup, offnum);
    }
  }
  // Handle the last item
  pagesaving += _bt_dedup_finish_pending(newpage, state_);
  // If no items suitable for deduplication were found, newpage must be
  // exactly the same as the original page, so just return from function.
  //
  // We could determine whether or not to proceed on the basis the space
  // savings being sufficient to avoid an immediate page split instead.  We
  // don't do that because there is some small value in nbtsplitloc.c always
  // operating against a page that is fully deduplicated (apart from
  // newitem).  Besides, most of the cost has already been paid.
  if (state_.nintervals === 0) {
    // cannot leak memory here
    pfree(newpage);
    pfree(state_.htids);
    pfree(state_);
    return;
  }
  // By here, it's clear that deduplication will definitely go ahead.
  //
  // Clear the BTP_HAS_GARBAGE page flag.  The index must be a heapkeyspace
  // index, and as such we'll never pay attention to BTP_HAS_GARBAGE anyway.
  // But keep things tidy.
  if ((opaque.btpo_flags & 64) !== 0) {
    const nopaque: BTPageOpaqueData = BTPageOpaqueData.of((PageValidateSpecialPointer(newpage), newpage.$add(PageHeaderData.of(newpage).pd_special)));
    nopaque.btpo_flags &= ~BTP_HAS_GARBAGE;
  }
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  PageRestoreTempPage(newpage, page);
  MarkBufferDirty(buf);
  // XLOG stuff
  if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
    const xlrec_dedup = xl_btree_dedup.alloc();
    xlrec_dedup.nintervals = state_.nintervals & 0xffff;
    XLogBeginInsert();
    XLogRegisterBuffer(0, buf, REGBUF_STANDARD);
    XLogRegisterData(xlrec_dedup, SizeOfBtreeDedup);
    // The intervals array is not in the buffer, but pretend that it is.
    // When XLogInsert stores the whole buffer, the array need not be
    // stored too.
    XLogRegisterBufData(0, state_.intervals, state_.nintervals * BTDedupInterval.$size >>> 0);
    recptr = XLogInsert(RM_BTREE_ID, XLOG_BTREE_DEDUP);
  } else {
    recptr = XLogGetFakeLSN(rel);
  }
  PageSetLSN(page, recptr);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // Local space accounting should agree with page accounting
  // cannot leak memory here
  pfree(state_.htids);
  pfree(state_);
}

/**
 * Perform bottom-up index deletion pass.
 *
 * See if duplicate index tuples (plus certain nearby tuples) are eligible to
 * be deleted via bottom-up index deletion.  The high level goal here is to
 * entirely prevent "unnecessary" page splits caused by MVCC version churn
 * from UPDATEs (when the UPDATEs don't logically modify any of the columns
 * covered by the 'rel' index).  This is qualitative, not quantitative -- we
 * do not particularly care about once-off opportunities to delete many index
 * tuples together.
 *
 * See nbtree/README for details on the design of nbtree bottom-up deletion.
 * See access/tableam.h for a description of how we're expected to cooperate
 * with the tableam.
 *
 * Returns true on success, in which case caller can assume page split will be
 * avoided for a reasonable amount of time.  Returns false when caller should
 * deduplicate the page (if possible at all).
 *
 * Note: Occasionally we return true despite failing to delete enough items to
 * avoid a split.  This makes caller skip deduplication and go split the page
 * right away.  Our return value is always just advisory information.
 *
 * Note: Caller should have already deleted all existing items with their
 * LP_DEAD bits set.
 */
export function _bt_bottomupdel_pass(rel: RelationData, buf: Buffer, heapRel: RelationData, newitemsz: number): boolean {
  let offnum: OffsetNumber = 0;
  let minoff: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  const page: Ptr = BufferGetPage(buf);
  const opaque: BTPageOpaqueData = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  let state_: BTDedupStateData = null;
  let neverdedup: boolean = false;
  const nkeyatts: number = rel.rd_index.indnkeyatts;
  // Passed-in newitemsz is MAXALIGNED but does not include line pointer
  newitemsz += 4;
  // Initialize deduplication state
  state_ = new BTDedupStateData();
  state_.deduplicate = true;
  state_.nmaxitems = 0;
  state_.maxpostingsize = BLCKSZ; // We're not really deduplicating
  state_.base = null;
  state_.baseoff = InvalidOffsetNumber;
  state_.basetupsize = 0;
  state_.htids = ItemPointerData.palloc(state_.maxpostingsize);
  state_.nhtids = 0;
  state_.nitems = 0;
  state_.phystupsize = 0;
  state_.nintervals = 0;
  const delstate = new TM_IndexDeleteOp();
  // Initialize tableam state that describes bottom-up index deletion
  // operation.
  //
  // We'll go on to ask the tableam to search for TIDs whose index tuples we
  // can safely delete.  The tableam will search until our leaf page space
  // target is satisfied, or until the cost of continuing with the tableam
  // operation seems too high.  It focuses its efforts on TIDs associated
  // with duplicate index tuples that we mark "promising".
  //
  // This space target is a little arbitrary.  The tableam must be able to
  // keep the costs and benefits in balance.  We provide the tableam with
  // exhaustive information about what might work, without directly
  // concerning ourselves with avoiding work during the tableam call.  Our
  // role in costing the bottom-up deletion process is strictly advisory.
  delstate.irel = rel;
  delstate.iblknum = BufferGetBlockNumber(buf);
  delstate.bottomup = true;
  delstate.bottomupfreespace = (512 > newitemsz ? 512 : newitemsz) | 0;
  delstate.ndeltids = 0;
  delstate.deltids = lazyObjs(TM_IndexDelete);
  delstate.status = lazyObjs(TM_IndexStatus);
  minoff = (opaque.btpo_next === 0 ? 1 : 2) & 0xffff;
  maxoff = PageGetMaxOffsetNumber(page);
  for (offnum = minoff; offnum <= maxoff; offnum = 1 + offnum & 0xffff) {
    const itemid: ItemIdData = PageGetItemId(page, offnum);
    const itup: IndexTupleData = IndexTupleData.of(PageGetItem(page, itemid));
    if (offnum === minoff) {
      // itup starts first pending interval
      _bt_dedup_start_pending(state_, itup, offnum);
    } else if (_bt_keep_natts_fast(rel, state_.base, itup) > nkeyatts && _bt_dedup_save_htid(state_, itup)) {
      // Tuple is equal; just added its TIDs to pending interval
    } else {
      // Finalize interval -- move its TIDs to delete state
      _bt_bottomupdel_finish_pending(page, state_, delstate);
      // itup starts new pending interval
      _bt_dedup_start_pending(state_, itup, offnum);
    }
  }
  // Finalize final interval -- move its TIDs to delete state
  _bt_bottomupdel_finish_pending(page, state_, delstate);
  // We don't give up now in the event of having few (or even zero)
  // promising tuples for the tableam because it's not up to us as the index
  // AM to manage costs (note that the tableam might have heuristics of its
  // own that work out what to do).  We should at least avoid having our
  // caller do a useless deduplication pass after we return in the event of
  // zero promising tuples, though.
  neverdedup = false;
  if (state_.nintervals === 0) {
    neverdedup = true;
  }
  pfree(state_.htids);
  pfree(state_);
  // Ask tableam which TIDs are deletable, then physically delete them
  _bt_delitems_delete_check(rel, buf, heapRel, delstate);
  pfree(delstate.deltids);
  pfree(delstate.status);
  // Report "success" to caller unconditionally to avoid deduplication
  if (neverdedup) {
    return true;
  }
  // Don't dedup when we won't end up back here any time soon anyway
  return PageGetExactFreeSpace(page) >= (341 > newitemsz ? 341 : newitemsz);
}

/**
 * Create a new pending posting list tuple based on caller's base tuple.
 *
 * Every tuple processed by deduplication either becomes the base tuple for a
 * posting list, or gets its heap TID(s) accepted into a pending posting list.
 * A tuple that starts out as the base tuple for a posting list will only
 * actually be rewritten within _bt_dedup_finish_pending() when it turns out
 * that there are duplicates that can be merged into the base tuple.
 */
export function _bt_dedup_start_pending(state_: BTDedupStateData, base: IndexTupleData, baseoff: OffsetNumber): void {
  // Copy heap TID(s) from new base tuple for new candidate posting list
  // into working state's array
  if (!BTreeTupleIsPosting(base)) {
    memcpy(state_.htids, base, sizeof(ItemPointerData));
    state_.nhtids = 1;
    state_.basetupsize = IndexTupleSize(base);
  } else {
    let nposting: number = 0;
    nposting = BTreeTupleGetNPosting(base);
    memcpy(state_.htids, BTreeTupleGetPosting(base), sizeof(ItemPointerData) * nposting);
    state_.nhtids = nposting;
    // basetupsize should not include existing posting list
    state_.basetupsize = BTreeTupleGetPostingOffset(base);
  }
  // Save new base tuple itself -- it'll be needed if we actually create a
  // new posting list from new pending posting list.
  //
  // Must maintain physical size of all existing tuples (including line
  // pointer overhead) so that we can calculate space savings on page.
  state_.nitems = 1;
  state_.base = base;
  state_.baseoff = baseoff;
  state_.phystupsize = alignDown(IndexTupleSize(base) + 7, 8) + ItemIdData.$size;
  // Also save baseoff in pending state for interval
  BTDedupInterval.at(state_.intervals, state_.nintervals).baseoff = state_.baseoff;
}

/**
 * Save itup heap TID(s) into pending posting list where possible.
 *
 * Returns bool indicating if the pending posting list managed by state now
 * includes itup's heap TID(s).
 */
export function _bt_dedup_save_htid(state_: BTDedupStateData, itup: IndexTupleData): boolean {
  let nhtids: number = 0;
  let htids: ItemPointerData = null;
  let mergedtupsz: number = 0;
  if (!BTreeTupleIsPosting(itup)) {
    nhtids = 1;
    htids = itup;
  } else {
    nhtids = BTreeTupleGetNPosting(itup);
    htids = BTreeTupleGetPosting(itup);
  }
  // Don't append (have caller finish pending posting list as-is) if
  // appending heap TID(s) from itup would put us over maxpostingsize limit.
  //
  // This calculation needs to match the code used within _bt_form_posting()
  // for new posting list tuples.
  mergedtupsz = alignDown(state_.basetupsize + (state_.nhtids + nhtids) * sizeof(ItemPointerData) + 7, 8);
  if (mergedtupsz > state_.maxpostingsize) {
    // Count this as an oversized item for single value strategy, though
    // only when there are 50 TIDs in the final posting list tuple.  This
    // limit (which is fairly arbitrary) avoids confusion about how many
    // 1/6 of a page tuples have been encountered/created by the current
    // deduplication pass.
    //
    // Note: We deliberately don't consider which deduplication pass
    // merged together tuples to create this item (could be a previous
    // deduplication pass, or current pass).  See _bt_do_singleval()
    // comments.
    if (state_.nhtids > 50) {
      state_.nmaxitems++;
    }
    return false;
  }
  // Save heap TIDs to pending posting list tuple -- itup can be merged into
  // pending posting list
  state_.nitems++;
  memcpy(ItemPointerData.at(state_.htids, state_.nhtids), htids, sizeof(ItemPointerData) * nhtids);
  state_.nhtids += nhtids;
  state_.phystupsize += alignDown(IndexTupleSize(itup) + 7, 8) + ItemIdData.$size;
  return true;
}

/**
 * Finalize pending posting list tuple, and add it to the page.  Final tuple
 * is based on saved base tuple, and saved list of heap TIDs.
 *
 * Returns space saving from deduplicating to make a new posting list tuple.
 * Note that this includes line pointer overhead.  This is zero in the case
 * where no deduplication was possible.
 */
export function _bt_dedup_finish_pending(newpage: Ptr, state_: BTDedupStateData): number {
  let tupoff: OffsetNumber = 0;
  let tuplesz: number = 0;
  let spacesaving: number = 0;
  tupoff = 1 + PageGetMaxOffsetNumber(newpage) & 0xffff;
  if (state_.nitems === 1) {
    // Use original, unchanged base tuple
    tuplesz = IndexTupleSize(state_.base);
    if (PageAddItemExtended(newpage, state_.base, tuplesz, tupoff, 0) === InvalidOffsetNumber) {
      throw elog(21, $c, 575, '_bt_dedup_finish_pending')("deduplication failed to add tuple to page");
    }
    spacesaving = 0;
  } else {
    let final: IndexTupleData = null;
    // Form a tuple with a posting list
    final = _bt_form_posting(state_.base, state_.htids, state_.nhtids);
    tuplesz = IndexTupleSize(final);
    // Save final number of items for posting list
    BTDedupInterval.at(state_.intervals, state_.nintervals).nitems = state_.nitems & 0xffff;
    if (PageAddItemExtended(newpage, final, tuplesz, tupoff, 0) === InvalidOffsetNumber) {
      throw elog(21, $c, 594, '_bt_dedup_finish_pending')("deduplication failed to add tuple to page");
    }
    pfree(final);
    spacesaving = state_.phystupsize - (tuplesz + ItemIdData.$size);
    // Increment nintervals, since we wrote a new posting list tuple
    state_.nintervals++;
  }
  // Reset state for next pending posting list
  state_.nhtids = 0;
  state_.nitems = 0;
  state_.phystupsize = 0;
  return spacesaving;
}

/**
 * Finalize interval during bottom-up index deletion.
 *
 * During a bottom-up pass we expect that TIDs will be recorded in dedup state
 * first, and then get moved over to delstate (in variable-sized batches) by
 * calling here.  Call here happens when the number of TIDs in a dedup
 * interval is known, and interval gets finalized (i.e. when caller sees next
 * tuple on the page is not a duplicate, or when caller runs out of tuples to
 * process from leaf page).
 *
 * This is where bottom-up deletion determines and remembers which entries are
 * duplicates.  This will be important information to the tableam delete
 * infrastructure later on.  Plain index tuple duplicates are marked
 * "promising" here, per tableam contract.
 *
 * Our approach to marking entries whose TIDs come from posting lists is more
 * complicated.  Posting lists can only be formed by a deduplication pass (or
 * during an index build), so recent version churn affecting the pointed-to
 * logical rows is not particularly likely.  We may still give a weak signal
 * about posting list tuples' entries (by marking just one of its TIDs/entries
 * promising), though this is only a possibility in the event of further
 * duplicate index tuples in final interval that covers posting list tuple (as
 * in the plain tuple case).  A weak signal/hint will be useful to the tableam
 * when it has no stronger signal to go with for the deletion operation as a
 * whole.
 *
 * The heuristics we use work well in practice because we only need to give
 * the tableam the right _general_ idea about where to look.  Garbage tends to
 * naturally get concentrated in relatively few table blocks with workloads
 * that bottom-up deletion targets.  The tableam cannot possibly rank all
 * available table blocks sensibly based on the hints we provide, but that's
 * okay -- only the extremes matter.  The tableam just needs to be able to
 * predict which few table blocks will have the most tuples that are safe to
 * delete for each deletion operation, with low variance across related
 * deletion operations.
 */
export function _bt_bottomupdel_finish_pending(page: Ptr, state_: BTDedupStateData, delstate: TM_IndexDeleteOp): void {
  const dupinterval: boolean = state_.nitems > 1;
  for (let i: number = 0; i < state_.nitems; i++) {
    const offnum: OffsetNumber = state_.baseoff + i & 0xffff;
    const itemid: ItemIdData = PageGetItemId(page, offnum);
    const itup: IndexTupleData = IndexTupleData.of(PageGetItem(page, itemid));
    let ideltid: TM_IndexDelete = TM_IndexDelete.at(delstate.deltids, delstate.ndeltids);
    let istatus: TM_IndexStatus = TM_IndexStatus.at(delstate.status, delstate.ndeltids);
    if (!BTreeTupleIsPosting(itup)) {
      // Simple case: A plain non-pivot tuple
      setPlain(ideltid.tid, itup, 6);
      ideltid.id = toInt16(delstate.ndeltids);
      istatus.idxoffnum = offnum;
      istatus.knowndeletable = false; // for now
      istatus.promising = dupinterval; // simple rule
      istatus.freespace = toInt16(itemid.lp_len + ItemIdData.$size);
      delstate.ndeltids++;
    } else {
      // Complicated case: A posting list tuple.
      //
      // We make the conservative assumption that there can only be at
      // most one affected logical row per posting list tuple.  There
      // will be at most one promising entry in deltids to represent
      // this presumed lone logical row.  Note that this isn't even
      // considered unless the posting list tuple is also in an interval
      // of duplicates -- this complicated rule is just a variant of the
      // simple rule used to decide if plain index tuples are promising.
      const nitem: number = BTreeTupleGetNPosting(itup);
      let firstpromising: boolean = false;
      let lastpromising: boolean = false;
      if (dupinterval) {
        // Complicated rule: either the first or last TID in the
        // posting list gets marked promising (if any at all)
        let minblocklist: BlockNumber = 0;
        let midblocklist: BlockNumber = 0;
        let maxblocklist: BlockNumber = 0;
        let mintid: ItemPointerData = null;
        let midtid: ItemPointerData = null;
        let maxtid: ItemPointerData = null;
        mintid = BTreeTupleGetHeapTID(itup);
        midtid = BTreeTupleGetPostingN(itup, Math.trunc(nitem / 2));
        maxtid = BTreeTupleGetMaxHeapTID(itup);
        minblocklist = ItemPointerGetBlockNumber(mintid);
        midblocklist = ItemPointerGetBlockNumber(midtid);
        maxblocklist = ItemPointerGetBlockNumber(maxtid);
        // Only entry with predominant table block can be promising
        firstpromising = minblocklist === midblocklist;
        lastpromising = !firstpromising && midblocklist === maxblocklist;
      }
      for (let p: number = 0; p < nitem; p++) {
        const htid: ItemPointerData = BTreeTupleGetPostingN(itup, p);
        setPlain(ideltid.tid, htid, 6);
        ideltid.id = toInt16(delstate.ndeltids);
        istatus.idxoffnum = offnum;
        istatus.knowndeletable = false; // for now
        istatus.promising = false;
        if (firstpromising && p === 0 || lastpromising && p === nitem - 1) {
          istatus.promising = true;
        }
        istatus.freespace = sizeof(ItemPointerData); // at worst
        ideltid = TM_IndexDelete.at(ideltid, 1);
        istatus = TM_IndexStatus.at(istatus, 1);
        delstate.ndeltids++;
      }
    }
  }
  if (dupinterval) {
    BTDedupInterval.at(state_.intervals, state_.nintervals).nitems = state_.nitems & 0xffff;
    state_.nintervals++;
  }
  // Reset state for next interval
  state_.nhtids = 0;
  state_.nitems = 0;
  state_.phystupsize = 0;
}

/**
 * Determine if page non-pivot tuples (data items) are all duplicates of the
 * same value -- if they are, deduplication's "single value" strategy should
 * be applied.  The general goal of this strategy is to ensure that
 * nbtsplitloc.c (which uses its own single value strategy) will find a useful
 * split point as further duplicates are inserted, and successive rightmost
 * page splits occur among pages that store the same duplicate value.  When
 * the page finally splits, it should end up BTREE_SINGLEVAL_FILLFACTOR% full,
 * just like it would if deduplication were disabled.
 *
 * We expect that affected workloads will require _several_ single value
 * strategy deduplication passes (over a page that only stores duplicates)
 * before the page is finally split.  The first deduplication pass should only
 * find regular non-pivot tuples.  Later deduplication passes will find
 * existing maxpostingsize-capped posting list tuples, which must be skipped
 * over.  The penultimate pass is generally the first pass that actually
 * reaches _bt_singleval_fillfactor(), and so will deliberately leave behind a
 * few untouched non-pivot tuples.  The final deduplication pass won't free
 * any space -- it will skip over everything without merging anything (it
 * retraces the steps of the penultimate pass).
 *
 * Fortunately, having several passes isn't too expensive.  Each pass (after
 * the first pass) won't spend many cycles on the large posting list tuples
 * left by previous passes.  Each pass will find a large contiguous group of
 * smaller duplicate tuples to merge together at the end of the page.
 */
export function _bt_do_singleval(rel: RelationData, page: Ptr, state_: BTDedupStateData, minoff: OffsetNumber, newitem: IndexTupleData): boolean {
  const nkeyatts: number = rel.rd_index.indnkeyatts;
  let itemid: ItemIdData = null;
  let itup: IndexTupleData = null;
  itemid = PageGetItemId(page, minoff);
  itup = IndexTupleData.of(PageGetItem(page, itemid));
  if (_bt_keep_natts_fast(rel, newitem, itup) > nkeyatts) {
    itemid = PageGetItemId(page, PageGetMaxOffsetNumber(page));
    itup = IndexTupleData.of(PageGetItem(page, itemid));
    if (_bt_keep_natts_fast(rel, newitem, itup) > nkeyatts) {
      return true;
    }
  }
  return false;
}

/**
 * Lower maxpostingsize when using "single value" strategy, to avoid a sixth
 * and final maxpostingsize-capped tuple.  The sixth and final posting list
 * tuple will end up somewhat smaller than the first five.  (Note: The first
 * five tuples could actually just be very large duplicate tuples that
 * couldn't be merged together at all.  Deduplication will simply not modify
 * the page when that happens.)
 *
 * When there are six posting lists on the page (after current deduplication
 * pass goes on to create/observe a sixth very large tuple), caller should end
 * its deduplication pass.  It isn't useful to try to deduplicate items that
 * are supposed to end up on the new right sibling page following the
 * anticipated page split.  A future deduplication pass of future right
 * sibling page might take care of it.  (This is why the first single value
 * strategy deduplication pass for a given leaf page will generally find only
 * plain non-pivot tuples -- see _bt_do_singleval() comments.)
 */
export function _bt_singleval_fillfactor(page: Ptr, state_: BTDedupStateData, newitemsz: number): void {
  let leftfree: number = 0;
  let reduction: number = 0;
  // This calculation needs to match nbtsplitloc.c
  leftfree = PageGetPageSize(page) - SizeOfPageHeaderData - 16;
  // Subtract size of new high key (includes pivot heap TID space)
  leftfree -= newitemsz + 8;
  // Reduce maxpostingsize by an amount equal to target free space on left
  // half of page
  reduction = Math.trunc(leftfree * ((100 - BTREE_SINGLEVAL_FILLFACTOR) / 100));
  if (state_.maxpostingsize > reduction) {
    state_.maxpostingsize -= reduction;
  } else {
    state_.maxpostingsize = 0;
  }
}

/**
 * Build a posting list tuple based on caller's "base" index tuple and list of
 * heap TIDs.  When nhtids == 1, builds a standard non-pivot tuple without a
 * posting list. (Posting list tuples can never have a single heap TID, partly
 * because that ensures that deduplication always reduces final MAXALIGN()'d
 * size of entire tuple.)
 *
 * Convention is that posting list starts at a MAXALIGN()'d offset (rather
 * than a SHORTALIGN()'d offset), in line with the approach taken when
 * appending a heap TID to new pivot tuple/high key during suffix truncation.
 * This sometimes wastes a little space that was only needed as alignment
 * padding in the original tuple.  Following this convention simplifies the
 * space accounting used when deduplicating a page (the same convention
 * simplifies the accounting for choosing a point to split a page at).
 *
 * Note: Caller's "htids" array must be unique and already in ascending TID
 * order.  Any existing heap TIDs from "base" won't automatically appear in
 * returned posting list tuple (they must be included in htids array.)
 */
export function _bt_form_posting(base: IndexTupleData, htids: ItemPointerData, nhtids: number): IndexTupleData {
  let keysize: number = 0;
  let newsize: number = 0;
  let itup: IndexTupleData = null;
  if (BTreeTupleIsPosting(base)) {
    keysize = BTreeTupleGetPostingOffset(base);
  } else {
    keysize = IndexTupleSize(base) >>> 0;
  }
  // Determine final size of new tuple
  if (nhtids > 1) {
    newsize = alignDown(keysize + nhtids * sizeof(ItemPointerData) + 7, 8) >>> 0;
  } else {
    newsize = keysize;
  }
  // Allocate memory using palloc0() (matches index_form_tuple())
  itup = IndexTupleData.palloc(newsize);
  memcpy(itup, base, keysize);
  itup.t_info &= ~INDEX_SIZE_MASK;
  itup.t_info |= newsize;
  if (nhtids > 1) {
    // Form posting list tuple
    BTreeTupleSetPosting(itup, nhtids & 0xffff, keysize | 0);
    memcpy(BTreeTupleGetPosting(itup), htids, sizeof(ItemPointerData) * nhtids);
  } else {
    // Form standard non-pivot tuple
    itup.t_info &= ~INDEX_ALT_TID_MASK;
    ItemPointerCopy(htids, itup);
  }
  return itup;
}

/**
 * Generate a replacement tuple by "updating" a posting list tuple so that it
 * no longer has TIDs that need to be deleted.
 *
 * Used by both VACUUM and index deletion.  Caller's vacposting argument
 * points to the existing posting list tuple to be updated.
 *
 * On return, caller's vacposting argument will point to final "updated"
 * tuple, which will be palloc()'d in caller's memory context.
 */
export function _bt_update_posting(vacposting: BTVacuumPostingData): void {
  const origtuple: IndexTupleData = vacposting.itup;
  let keysize: number = 0;
  let newsize: number = 0;
  let itup: IndexTupleData = null;
  let nhtids: number = 0;
  let ui: number = 0;
  let d: number = 0;
  let htids: ItemPointerData = null;
  nhtids = BTreeTupleGetNPosting(origtuple) - vacposting.ndeletedtids;
  // Determine final size of new tuple.
  //
  // This calculation needs to match the code used within _bt_form_posting()
  // for new posting list tuples.  We avoid calling _bt_form_posting() here
  // to save ourselves a second memory allocation for a htids workspace.
  keysize = BTreeTupleGetPostingOffset(origtuple);
  if (nhtids > 1) {
    newsize = alignDown(keysize + nhtids * sizeof(ItemPointerData) + 7, 8) >>> 0;
  } else {
    newsize = keysize;
  }
  // Allocate memory using palloc0() (matches index_form_tuple())
  itup = IndexTupleData.palloc(newsize);
  memcpy(itup, origtuple, keysize);
  itup.t_info &= ~INDEX_SIZE_MASK;
  itup.t_info |= newsize;
  if (nhtids > 1) {
    // Form posting list tuple
    BTreeTupleSetPosting(itup, nhtids & 0xffff, keysize | 0);
    htids = BTreeTupleGetPosting(itup);
  } else {
    // Form standard non-pivot tuple
    itup.t_info &= ~INDEX_ALT_TID_MASK;
    htids = itup;
  }
  ui = 0;
  d = 0;
  for (let i: number = 0; i < BTreeTupleGetNPosting(origtuple); i++) {
    if (d < vacposting.ndeletedtids && vacposting.deletetids[d] === i) {
      d++;
      continue;
    }
    setPlain(ItemPointerData.at(htids, ui++), BTreeTupleGetPostingN(origtuple, i), 6);
  }
  // vacposting arg's itup will now point to updated version
  vacposting.itup = itup;
}

/**
 * Prepare for a posting list split by swapping heap TID in newitem with heap
 * TID from original posting list (the 'oposting' heap TID located at offset
 * 'postingoff').  Modifies newitem, so caller should pass their own private
 * copy that can safely be modified.
 *
 * Returns new posting list tuple, which is palloc()'d in caller's context.
 * This is guaranteed to be the same size as 'oposting'.  Modified newitem is
 * what caller actually inserts. (This happens inside the same critical
 * section that performs an in-place update of old posting list using new
 * posting list returned here.)
 *
 * While the keys from newitem and oposting must be opclass equal, and must
 * generate identical output when run through the underlying type's output
 * function, it doesn't follow that their representations match exactly.
 * Caller must avoid assuming that there can't be representational differences
 * that make datums from oposting bigger or smaller than the corresponding
 * datums from newitem.  For example, differences in TOAST input state might
 * break a faulty assumption about tuple size (the executor is entitled to
 * apply TOAST compression based on its own criteria).  It also seems possible
 * that further representational variation will be introduced in the future,
 * in order to support nbtree features like page-level prefix compression.
 *
 * See nbtree/README for details on the design of posting list splits.
 */
export function _bt_swap_posting(newitem: IndexTupleData, oposting: IndexTupleData, postingoff: number): IndexTupleData {
  let nhtids: number = 0;
  let replacepos: Ptr = null;
  let replaceposright: Ptr = null;
  let nmovebytes: number = 0;
  let nposting: IndexTupleData = null;
  nhtids = BTreeTupleGetNPosting(oposting);
  // The postingoff argument originated as a _bt_binsrch_posting() return
  // value.  It will be 0 in the event of corruption that makes a leaf page
  // contain a non-pivot tuple that's somehow identical to newitem (no two
  // non-pivot tuples should ever have the same TID).  This has been known
  // to happen in the field from time to time.
  //
  // Perform a basic sanity check to catch this case now.
  if (!(postingoff > 0 && postingoff < nhtids)) {
    throw elog(21, $c, 1043, '_bt_swap_posting')("posting list tuple with %d items cannot be split at offset %d", nhtids, postingoff);
  }
  // Move item pointers in posting list to make a gap for the new item's
  // heap TID.  We shift TIDs one place to the right, losing original
  // rightmost TID. (nmovebytes must not include TIDs to the left of
  // postingoff, nor the existing rightmost/max TID that gets overwritten.)
  nposting = CopyIndexTuple(oposting);
  replacepos = BTreeTupleGetPostingN(nposting, postingoff);
  replaceposright = BTreeTupleGetPostingN(nposting, postingoff + 1);
  nmovebytes = (nhtids - postingoff - 1) * sizeof(ItemPointerData);
  memmove(replaceposright, replacepos, nmovebytes);
  // Fill the gap at postingoff with TID of new item (original new TID)
  ItemPointerCopy(newitem, ItemPointerData.of(replacepos));
  // Now copy oposting's rightmost/max TID into new item (final new TID)
  ItemPointerCopy(BTreeTupleGetMaxHeapTID(oposting), newitem);
  return nposting;
}

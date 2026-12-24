import { GlobalVisCheckRemovableFullXid } from '../../backend/storage/ipc/procarray.ts';
import { IndexTupleSize } from './itup.inline.ts';
import { BTDeletedPageData, BTP_DELETED, BTP_HALF_DEAD, BTP_HAS_FULLXID, BTPageOpaqueData, BT_IS_POSTING, BT_OFFSET_MASK, BT_PIVOT_HEAP_TID_ATTR, INDEX_ALT_TID_MASK } from './nbtree.ts';
import { FullTransactionId } from './transam.ts';
import { FullTransactionIdFromEpochAndXid } from './transam.inline.ts';
import { PageHeaderData } from '../storage/bufpage.ts';
import { PageGetContents, PageValidateSpecialPointer } from '../storage/bufpage.inline.ts';
import { ItemPointerData } from '../storage/itemptr.ts';
import { ItemPointerGetBlockNumberNoCheck, ItemPointerGetOffsetNumberNoCheck, ItemPointerSetBlockNumber, ItemPointerSetOffsetNumber } from '../storage/itemptr.inline.ts';
import { Ptr, setPlain, sizeof } from '../../runtime/c.ts';
import type { IndexTupleData } from './itup.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { OffsetNumber } from '../storage/off.ts';
import type { RelationData } from '../utils/rel.ts';

export function BTPageSetDeleted(page: Ptr, safexid: FullTransactionId): void {
  let opaque: BTPageOpaqueData = null;
  let header: PageHeaderData = null;
  let contents: BTDeletedPageData = null;
  opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  header = PageHeaderData.of(page);
  opaque.btpo_flags &= ~BTP_HALF_DEAD;
  opaque.btpo_flags |= BTP_DELETED | BTP_HAS_FULLXID;
  header.pd_lower = 32;
  header.pd_upper = header.pd_special;
  contents = BTDeletedPageData.of(PageGetContents(page));
  setPlain(contents, safexid, 8);
}

export function BTPageGetDeleteXid(page: Ptr): FullTransactionId {
  let opaque: BTPageOpaqueData = null;
  let contents: BTDeletedPageData = null;
  opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  if (!((opaque.btpo_flags & 256) !== 0)) {
    return FullTransactionIdFromEpochAndXid(0, 3);
  }
  contents = BTDeletedPageData.of(PageGetContents(page));
  return setPlain(FullTransactionId.alloc(), contents, 8);
}

/**
 * Is an existing page recyclable?
 *
 * This exists to centralize the policy on which deleted pages are now safe to
 * re-use.  However, _bt_pendingfsm_finalize() duplicates some of the same
 * logic because it doesn't work directly with pages -- keep the two in sync.
 *
 * Note: PageIsNew() pages are always safe to recycle, but we can't deal with
 * them here (caller is responsible for that case themselves).  Caller might
 * well need special handling for new pages anyway.
 */
export function BTPageIsRecyclable(page: Ptr, heaprel: RelationData): boolean {
  let opaque: BTPageOpaqueData = null;
  opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  if ((opaque.btpo_flags & 4) !== 0) {
    const safexid = BTPageGetDeleteXid(page);
    return GlobalVisCheckRemovableFullXid(heaprel, setPlain(FullTransactionId.alloc(), safexid, 8));
  }
  return false;
}

/**
 * Note: BTreeTupleIsPivot() can have false negatives (but not false
 * positives) when used with !heapkeyspace indexes
 */
export function BTreeTupleIsPivot(itup: IndexTupleData): boolean {
  if ((itup.t_info & INDEX_ALT_TID_MASK) === 0) {
    return false;
  }
  if ((ItemPointerGetOffsetNumberNoCheck(itup) & BT_IS_POSTING) !== 0) {
    return false;
  }
  return true;
}

export function BTreeTupleIsPosting(itup: IndexTupleData): boolean {
  if ((itup.t_info & INDEX_ALT_TID_MASK) === 0) {
    return false;
  }
  if ((ItemPointerGetOffsetNumberNoCheck(itup) & BT_IS_POSTING) === 0) {
    return false;
  }
  return true;
}

export function BTreeTupleSetPosting(itup: IndexTupleData, nhtids: number, postingoffset: number): void {
  itup.t_info |= INDEX_ALT_TID_MASK;
  ItemPointerSetOffsetNumber(itup, (nhtids | BT_IS_POSTING) & 0xffff);
  ItemPointerSetBlockNumber(itup, postingoffset >>> 0);
}

export function BTreeTupleGetNPosting(posting: IndexTupleData): number {
  let existing: OffsetNumber = 0;
  existing = ItemPointerGetOffsetNumberNoCheck(posting);
  return (existing & BT_OFFSET_MASK) & 0xffff;
}

export function BTreeTupleGetPostingOffset(posting: IndexTupleData): number {
  return ItemPointerGetBlockNumberNoCheck(posting);
}

export function BTreeTupleGetPosting(posting: IndexTupleData): ItemPointerData {
  return ItemPointerData.from(posting, BTreeTupleGetPostingOffset(posting));
}

export function BTreeTupleGetPostingN(posting: IndexTupleData, n: number): ItemPointerData {
  return ItemPointerData.at(BTreeTupleGetPosting(posting), n);
}

/**
 * Get/set downlink block number in pivot tuple.
 *
 * Note: Cannot assert that tuple is a pivot tuple.  If we did so then
 * !heapkeyspace indexes would exhibit false positive assertion failures.
 */
export function BTreeTupleGetDownLink(pivot: IndexTupleData): BlockNumber {
  return ItemPointerGetBlockNumberNoCheck(pivot);
}

export function BTreeTupleSetDownLink(pivot: IndexTupleData, blkno: BlockNumber): void {
  ItemPointerSetBlockNumber(pivot, blkno);
}

/**
 * Set number of key attributes in tuple.
 *
 * The heap TID tiebreaker attribute bit may also be set here, indicating that
 * a heap TID value will be stored at the end of the tuple (i.e. using the
 * special pivot tuple representation).
 */
export function BTreeTupleSetNAtts(itup: IndexTupleData, nkeyatts: number, heaptid: boolean): void {
  itup.t_info |= INDEX_ALT_TID_MASK;
  if (heaptid) {
    nkeyatts |= BT_PIVOT_HEAP_TID_ATTR;
  }
  ItemPointerSetOffsetNumber(itup, nkeyatts);
}

/**
 * Get/set leaf page's "top parent" link from its high key.  Used during page
 * deletion.
 *
 * Note: Cannot assert that tuple is a pivot tuple.  If we did so then
 * !heapkeyspace indexes would exhibit false positive assertion failures.
 */
export function BTreeTupleGetTopParent(leafhikey: IndexTupleData): BlockNumber {
  return ItemPointerGetBlockNumberNoCheck(leafhikey);
}

export function BTreeTupleSetTopParent(leafhikey: IndexTupleData, blkno: BlockNumber): void {
  ItemPointerSetBlockNumber(leafhikey, blkno);
  BTreeTupleSetNAtts(leafhikey, 0, false);
}

/**
 * Get tiebreaker heap TID attribute, if any.
 *
 * This returns the first/lowest heap TID in the case of a posting list tuple.
 */
export function BTreeTupleGetHeapTID(itup: IndexTupleData): ItemPointerData {
  if (BTreeTupleIsPivot(itup)) {
    if ((ItemPointerGetOffsetNumberNoCheck(itup) & BT_PIVOT_HEAP_TID_ATTR) !== 0) {
      return ItemPointerData.from(itup, IndexTupleSize(itup) + -sizeof(ItemPointerData));
    }
    return null;
  } else if (BTreeTupleIsPosting(itup)) {
    return BTreeTupleGetPosting(itup);
  }
  return itup;
}

/**
 * Get maximum heap TID attribute, which could be the only TID in the case of
 * a non-pivot tuple that does not have a posting list.
 *
 * Works with non-pivot tuples only.
 */
export function BTreeTupleGetMaxHeapTID(itup: IndexTupleData): ItemPointerData {
  if (BTreeTupleIsPosting(itup)) {
    const nposting: number = BTreeTupleGetNPosting(itup);
    return BTreeTupleGetPostingN(itup, nposting - 1);
  }
  return itup;
}

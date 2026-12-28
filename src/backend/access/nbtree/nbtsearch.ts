// nbtsearch.c
//   Search code for postgres btrees.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/nbtree/nbtsearch.c
import { ScanKeyEntryInitialize, ScanKeyEntryInitializeWithInfo } from '../common/scankey.ts';
import { index_getprocinfo } from '../index/indexam.ts';
import { btint4cmp, btint8cmp, btoidcmp } from './nbtcompare.ts';
import { _bt_finish_split } from './nbtinsert.ts';
import { _bt_getbuf, _bt_getroot, _bt_gettrueroot, _bt_lockbuf, _bt_metaversion, _bt_relandgetbuf, _bt_relbuf, _bt_unlockbuf } from './nbtpage.ts';
import { _bt_preprocess_keys } from './nbtpreprocesskeys.ts';
import { _bt_readpage, _bt_start_array_keys } from './nbtreadpage.ts';
import { _bt_parallel_done, _bt_parallel_release, _bt_parallel_seize } from './nbtree.ts';
import { _bt_killitems } from './nbtutils.ts';
import { XactIsoLevel } from '../transam/xact.ts';
import { BufferGetBlockNumber, BufferGetLSNAtomic, IncrBufferRefCount, ReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { PredicateLockRelation } from '../../storage/lmgr/predicate.ts';
import { ItemPointerCompare } from '../../storage/page/itemptr.ts';
import { pgstat_assoc_relation } from '../../utils/activity/pgstat_relation.ts';
import { timestamp_cmp } from '../../utils/adt/timestamp.ts';
import { get_opfamily_proc } from '../../utils/cache/lsyscache.ts';
import { errcode, errmsg_internal } from '../../utils/error/elog.ts';
import { FunctionCall2Coll } from '../../utils/fmgr/fmgr.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { index_getattr } from '../../../include/access/itup.inline.ts';
import { BTArrayKeyInfo, BTORDER_PROC, BTPageOpaqueData, BTScanInsertData, BTScanPosItem, BTStackData, BT_READ, BT_WRITE, INDEX_ALT_TID_MASK, P_HIKEY, P_NONE, SK_BT_DESC, SK_BT_MAXVAL, SK_BT_MINVAL, SK_BT_NEXT, SK_BT_NULLS_FIRST, SK_BT_PRIOR, SK_BT_REQBKWD, SK_BT_REQFWD } from '../../../include/access/nbtree.ts';
import { BTreeTupleGetDownLink, BTreeTupleGetHeapTID, BTreeTupleGetMaxHeapTID, BTreeTupleGetNPosting, BTreeTupleGetPostingN, BTreeTupleIsPivot, BTreeTupleIsPosting } from '../../../include/access/nbtree.inline.ts';
import { BackwardScanDirection, ForwardScanDirection } from '../../../include/access/sdir.ts';
import { SK_ISNULL, SK_ROW_END, SK_ROW_HEADER, SK_SEARCHNOTNULL, ScanKeyData } from '../../../include/access/skey.ts';
import { BTEqualStrategyNumber, BTGreaterEqualStrategyNumber, BTGreaterStrategyNumber, BTLessEqualStrategyNumber, BTLessStrategyNumber, InvalidStrategy } from '../../../include/access/stratnum.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BufferGetPage, BufferIsValid } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber, ItemPointerGetOffsetNumberNoCheck } from '../../../include/storage/itemptr.inline.ts';
import { InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { Arr, Datum, Ptr, copyAs, firstOf, indexOf, memcpy, newArray, setPlain, sizeof } from '../../../runtime/c.ts';
import { DatumGetInt32, DatumGetInt64, DatumGetObjectId, DatumGetPointer } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { BTInsertStateData, BTScanOpaqueData } from '../../../include/access/nbtree.ts';
import type { IndexScanDescData } from '../../../include/access/relscan.ts';
import type { ScanDirection } from '../../../include/access/sdir.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { RegProcedure } from '../../../include/c.ts';
import type { FmgrInfo } from '../../../include/fmgr.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { ItemIdData } from '../../../include/storage/itemid.ts';
import type { ItemPointerData } from '../../../include/storage/itemptr.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'nbtsearch.c';

export let spare_inskey: BTScanInsertData = null;
export function set_spare_inskey(v: BTScanInsertData): BTScanInsertData { return (spare_inskey = v); }

/**
 * _bt_drop_lock_and_maybe_pin()
 *
 * Unlock so->currPos.buf.  If scan is so->dropPin, drop the pin, too.
 * Dropping the pin prevents VACUUM from blocking on acquiring a cleanup lock.
 */
export function _bt_drop_lock_and_maybe_pin(rel: RelationData, so: BTScanOpaqueData): void {
  if (!so.dropPin) {
    // Just drop the lock (not the pin)
    _bt_unlockbuf(rel, so.currPos.buf);
    return;
  }
  // Drop both the lock and the pin.
  //
  // Have to set so->currPos.lsn so that _bt_killitems has a way to detect
  // when concurrent heap TID recycling by VACUUM might have taken place.
  so.currPos.lsn = BufferGetLSNAtomic(so.currPos.buf);
  _bt_relbuf(rel, so.currPos.buf);
  so.currPos.buf = InvalidBuffer;
}

/**
 * _bt_search() -- Search the tree for a particular scankey,
 *   or more precisely for the first leaf page it could be on.
 *
 * The passed scankey is an insertion-type scankey (see nbtree/README),
 * but it can omit the rightmost column(s) of the index.
 *
 * If returnstack is true, return value is a stack of parent-page pointers
 * (i.e. there is no entry for the leaf level/page).  If returnstack is false,
 * we just return NULL.  This scheme allows callers that don't need a descent
 * stack to avoid palloc churn.
 *
 * When we return, *bufP is set to the address of the leaf-page buffer, which
 * is locked and pinned.  No locks are held on the parent pages, however!
 *
 * The returned buffer is locked according to access parameter.  Additionally,
 * access = BT_WRITE will allow an empty root page to be created and returned.
 * When access = BT_READ, an empty index will result in *bufP being set to
 * InvalidBuffer.  Also, in BT_WRITE mode, any incomplete splits encountered
 * during the search will be finished.
 *
 * heaprel must be provided by callers that pass access = BT_WRITE, since we
 * might need to allocate a new root page for caller -- see _bt_allocbuf.
 */
export function _bt_search(rel: RelationData, heaprel: RelationData, key: BTScanInsertData, bufP: Arr<Buffer>, access: number, returnstack: boolean): BTStackData {
  let stack_in: BTStackData = null;
  let page_access: number = BT_READ;
  // heaprel must be set whenever _bt_allocbuf is reachable
  // Get the root page to start with
  bufP[0] = _bt_getroot(rel, heaprel, access);
  // If index is empty and access = BT_READ, no root page is created.
  if (!BufferIsValid(bufP[0])) {
    return null;
  }
  // Loop iterates once per level descended in the tree
  for (;;) {
    let page: Ptr = null;
    let opaque: BTPageOpaqueData = null;
    let offnum: OffsetNumber = 0;
    let itemid: ItemIdData = null;
    let itup: IndexTupleData = null;
    let child: BlockNumber = 0;
    let new_stack: BTStackData = null;
    // Race -- the page we just grabbed may have split since we read its
    // downlink in its parent page (or the metapage).  If it has, we may
    // need to move right to its new sibling.  Do that.
    //
    // In write-mode, allow _bt_moveright to finish any incomplete splits
    // along the way.  Strictly speaking, we'd only need to finish an
    // incomplete split on the leaf page we're about to insert to, not on
    // any of the upper levels (internal pages with incomplete splits are
    // also taken care of in _bt_getstackbuf).  But this is a good
    // opportunity to finish splits of internal pages too.
    bufP[0] = _bt_moveright(rel, heaprel, key, bufP[0], access === BT_WRITE, stack_in, page_access);
    // if this is a leaf page, we're done
    page = BufferGetPage(bufP[0]);
    opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    if ((opaque.btpo_flags & 1) !== 0) {
      break;
    }
    // Find the appropriate pivot tuple on this page.  Its downlink points
    // to the child page that we're about to descend to.
    offnum = _bt_binsrch(rel, key, bufP[0]);
    itemid = PageGetItemId(page, offnum);
    itup = IndexTupleData.of(PageGetItem(page, itemid));
    child = BTreeTupleGetDownLink(itup);
    // We need to save the location of the pivot tuple we chose in a new
    // stack entry for this page/level.  If caller ends up splitting a
    // page one level down, it usually ends up inserting a new pivot
    // tuple/downlink immediately after the location recorded here.
    if (returnstack) {
      new_stack = new BTStackData();
      new_stack.bts_blkno = BufferGetBlockNumber(bufP[0]);
      new_stack.bts_offset = offnum;
      new_stack.bts_parent = stack_in;
      stack_in = new_stack;
    }
    // Page level 1 is lowest non-leaf page level prior to leaves.  So, if
    // we're on the level 1 and asked to lock leaf page in write mode,
    // then lock next page in write mode, because it must be a leaf.
    if (opaque.btpo_level === 1 && access === BT_WRITE) {
      page_access = BT_WRITE;
    }
    // drop the read lock on the page, then acquire one on its child
    bufP[0] = _bt_relandgetbuf(rel, bufP[0], child, page_access);
    // okay, all set to move down a level
  }
  // If we're asked to lock leaf in write mode, but didn't manage to, then
  // relock.  This should only happen when the root page is a leaf page (and
  // the only page in the index other than the metapage).
  if (access === BT_WRITE && page_access === BT_READ) {
    // trade in our read lock for a write lock
    _bt_unlockbuf(rel, bufP[0]);
    _bt_lockbuf(rel, bufP[0], BT_WRITE);
    // Race -- the leaf page may have split after we dropped the read lock
    // but before we acquired a write lock.  If it has, we may need to
    // move right to its new sibling.  Do that.
    bufP[0] = _bt_moveright(rel, heaprel, key, bufP[0], true, stack_in, BT_WRITE);
  }
  return stack_in;
}

/**
 * _bt_moveright() -- move right in the btree if necessary.
 *
 * When we follow a pointer to reach a page, it is possible that
 * the page has changed in the meanwhile.  If this happens, we're
 * guaranteed that the page has "split right" -- that is, that any
 * data that appeared on the page originally is either on the page
 * or strictly to the right of it.
 *
 * This routine decides whether or not we need to move right in the
 * tree by examining the high key entry on the page.  If that entry is
 * strictly less than the scankey, or <= the scankey in the
 * key.nextkey=true case, then we followed the wrong link and we need
 * to move right.
 *
 * The passed insertion-type scankey can omit the rightmost column(s) of the
 * index. (see nbtree/README)
 *
 * When key.nextkey is false (the usual case), we are looking for the first
 * item >= key.  When key.nextkey is true, we are looking for the first item
 * strictly greater than key.
 *
 * If forupdate is true, we will attempt to finish any incomplete splits
 * that we encounter.  This is required when locking a target page for an
 * insertion, because we don't allow inserting on a page before the split is
 * completed.  'heaprel' and 'stack' are only used if forupdate is true.
 *
 * On entry, we have the buffer pinned and a lock of the type specified by
 * 'access'.  If we move right, we release the buffer and lock and acquire
 * the same on the right sibling.  Return value is the buffer we stop at.
 */
export function _bt_moveright(rel: RelationData, heaprel: RelationData, key: BTScanInsertData, buf: Buffer, forupdate: boolean, stack: BTStackData, access: number): Buffer {
  let page: Ptr = null;
  let opaque: BTPageOpaqueData = null;
  let cmpval: number = 0;
  // When nextkey = false (normal case): if the scan key that brought us to
  // this page is > the high key stored on the page, then the page has split
  // and we need to move right.  (pg_upgrade'd !heapkeyspace indexes could
  // have some duplicates to the right as well as the left, but that's
  // something that's only ever dealt with on the leaf level, after
  // _bt_search has found an initial leaf page.)
  //
  // When nextkey = true: move right if the scan key is >= page's high key.
  // (Note that key.scantid cannot be set in this case.)
  //
  // The page could even have split more than once, so scan as far as
  // needed.
  //
  // We also have to move right if we followed a link that brought us to a
  // dead page.
  cmpval = key.nextkey ? 0 : 1;
  for (;;) {
    page = BufferGetPage(buf);
    opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    if (opaque.btpo_next === 0) {
      break;
    }
    // Finish any incomplete splits we encounter along the way.
    if (forupdate && (opaque.btpo_flags & 128) !== 0) {
      const blkno: BlockNumber = BufferGetBlockNumber(buf);
      // upgrade our lock if necessary
      if (access === BT_READ) {
        _bt_unlockbuf(rel, buf);
        _bt_lockbuf(rel, buf, BT_WRITE);
      }
      if ((opaque.btpo_flags & 128) !== 0) {
        _bt_finish_split(rel, heaprel, buf, stack);
      } else {
        _bt_relbuf(rel, buf);
      }
      // re-acquire the lock in the right mode, and re-check
      buf = _bt_getbuf(rel, blkno, access);
      continue;
    }
    if ((opaque.btpo_flags & 20) !== 0 || _bt_compare(rel, key, page, P_HIKEY) >= cmpval) {
      // step right one page
      buf = _bt_relandgetbuf(rel, buf, opaque.btpo_next, access);
      continue;
    } else {
      break;
    }
  }
  if ((opaque.btpo_flags & 20) !== 0) {
    throw elog(21, $c, 318, '_bt_moveright')("fell off the end of index \"%s\"", rel.rd_rel.relname.data);
  }
  return buf;
}

/**
 * _bt_binsrch() -- Do a binary search for a key on a particular page.
 *
 * On an internal (non-leaf) page, _bt_binsrch() returns the OffsetNumber
 * of the last key < given scankey, or last key <= given scankey if nextkey
 * is true.  (Since _bt_compare treats the first data key of such a page as
 * minus infinity, there will be at least one key < scankey, so the result
 * always points at one of the keys on the page.)
 *
 * On a leaf page, _bt_binsrch() returns the final result of the initial
 * positioning process that started with _bt_first's call to _bt_search.
 * We're returning a non-pivot tuple offset, so things are a little different.
 * It is possible that we'll return an offset that's either past the last
 * non-pivot slot, or (in the case of a backward scan) before the first slot.
 *
 * This procedure is not responsible for walking right, it just examines
 * the given page.  _bt_binsrch() has no lock or refcount side effects
 * on the buffer.
 */
export function _bt_binsrch(rel: RelationData, key: BTScanInsertData, buf: Buffer): OffsetNumber {
  let page: Ptr = null;
  let opaque: BTPageOpaqueData = null;
  let low: OffsetNumber = 0;
  let high: OffsetNumber = 0;
  let result: number = 0;
  let cmpval: number = 0;
  page = BufferGetPage(buf);
  opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  // Requesting nextkey semantics while using scantid seems nonsensical
  // scantid-set callers must use _bt_binsrch_insert() on leaf pages
  low = (opaque.btpo_next === 0 ? 1 : 2) & 0xffff;
  high = PageGetMaxOffsetNumber(page);
  // If there are no keys on the page, return the first available slot. Note
  // this covers two cases: the page is really empty (no keys), or it
  // contains only a high key.  The latter case is possible after vacuuming.
  // This can never happen on an internal page, however, since they are
  // never empty (an internal page must have at least one child).
  if (high < low) {
    return low;
  }
  // Binary search to find the first key on the page >= scan key, or first
  // key > scankey when nextkey is true.
  //
  // For nextkey=false (cmpval=1), the loop invariant is: all slots before
  // 'low' are < scan key, all slots at or after 'high' are >= scan key.
  //
  // For nextkey=true (cmpval=0), the loop invariant is: all slots before
  // 'low' are <= scan key, all slots at or after 'high' are > scan key.
  //
  // We can fall out when high == low.
  high++; // establish the loop invariant for high
  cmpval = key.nextkey ? 0 : 1; // select comparison value
  if (opaque.btpo_next === 0 && high - low > 1 && _bt_compare(rel, key, page, high - 1) >= cmpval) {
    low = high;
  }
  while (high > low) {
    const mid: OffsetNumber = low + Math.trunc((high - low) / 2) & 0xffff;
    // We have low <= mid < high, so mid points at a real slot
    result = _bt_compare(rel, key, page, mid);
    if (result >= cmpval) {
      low = mid + 1 & 0xffff;
    } else {
      high = mid;
    }
  }
  // At this point we have high == low.
  //
  // On a leaf page we always return the first non-pivot tuple >= scan key
  // (resp. > scan key) for forward scan callers.  For backward scans, it's
  // always the _last_ non-pivot tuple < scan key (resp. <= scan key).
  if ((opaque.btpo_flags & 1) !== 0) {
    // In the backward scan case we're supposed to locate the last
    // matching tuple on the leaf level -- not the first matching tuple
    // (the last tuple will be the first one returned by the scan).
    //
    // At this point we've located the first non-pivot tuple immediately
    // after the last matching tuple (which might just be maxoff + 1).
    // Compensate by stepping back.
    if (key.backward) {
      return -1 + low & 0xffff;
    }
    return low;
  }
  // On a non-leaf page, return the last key < scan key (resp. <= scan key).
  // There must be one if _bt_compare() is playing by the rules.
  //
  // _bt_compare() will seldom see any exactly-matching pivot tuples, since
  // a truncated -inf heap TID is usually enough to prevent it altogether.
  // Even omitted scan key entries are treated as > truncated attributes.
  //
  // However, during backward scans _bt_compare() interprets omitted scan
  // key attributes as == corresponding truncated -inf attributes instead.
  // This works just like < would work here.  Under this scheme, < strategy
  // backward scans will always directly descend to the correct leaf page.
  // In particular, they will never incur an "extra" leaf page access with a
  // scan key that happens to contain the same prefix of values as some
  // pivot tuple's untruncated prefix.  VACUUM relies on this guarantee when
  // it uses a leaf page high key to "re-find" a page undergoing deletion.
  return -1 + low & 0xffff;
}

/**
 * _bt_binsrch_insert() -- Cacheable, incremental leaf page binary search.
 *
 * Like _bt_binsrch(), but with support for caching the binary search
 * bounds.  Only used during insertion, and only on the leaf page that it
 * looks like caller will insert tuple on.  Exclusive-locked and pinned
 * leaf page is contained within insertstate.
 *
 * Caches the bounds fields in insertstate so that a subsequent call can
 * reuse the low and strict high bounds of original binary search.  Callers
 * that use these fields directly must be prepared for the case where low
 * and/or stricthigh are not on the same page (one or both exceed maxoff
 * for the page).  The case where there are no items on the page (high <
 * low) makes bounds invalid.
 *
 * Caller is responsible for invalidating bounds when it modifies the page
 * before calling here a second time, and for dealing with posting list
 * tuple matches (callers can use insertstate's postingoff field to
 * determine which existing heap TID will need to be replaced by a posting
 * list split).
 */
export function _bt_binsrch_insert(rel: RelationData, insertstate: BTInsertStateData): OffsetNumber {
  const key: BTScanInsertData = insertstate.itup_key;
  let page: Ptr = null;
  let opaque: BTPageOpaqueData = null;
  let low: OffsetNumber = 0;
  let high: OffsetNumber = 0;
  let stricthigh: OffsetNumber = 0;
  let result: number = 0;
  let cmpval: number = 0;
  page = BufferGetPage(insertstate.buf);
  opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  if (!insertstate.bounds_valid) {
    // Start new binary search
    low = (opaque.btpo_next === 0 ? 1 : 2) & 0xffff;
    high = PageGetMaxOffsetNumber(page);
  } else {
    // Restore result of previous binary search against same page
    low = insertstate.low;
    high = insertstate.stricthigh;
  }
  // If there are no keys on the page, return the first available slot
  if (high < low) {
    // Caller can't reuse bounds
    insertstate.low = InvalidOffsetNumber;
    insertstate.stricthigh = InvalidOffsetNumber;
    insertstate.bounds_valid = false;
    return low;
  }
  // Binary search to find the first key on the page >= scan key. (nextkey
  // is always false when inserting).
  //
  // The loop invariant is: all slots before 'low' are < scan key, all slots
  // at or after 'high' are >= scan key.  'stricthigh' is > scan key, and is
  // maintained to save additional search effort for caller.
  //
  // We can fall out when high == low.
  if (!insertstate.bounds_valid) {
    high++; // establish the loop invariant for high
  }
  stricthigh = high; // high initially strictly higher
  if (!insertstate.bounds_valid && opaque.btpo_next === 0 && high - low > 1 && _bt_compare(rel, key, page, high - 1) > 0) {
    low = high;
  }
  cmpval = 1; // !nextkey comparison value
  while (high > low) {
    const mid: OffsetNumber = low + Math.trunc((high - low) / 2) & 0xffff;
    // We have low <= mid < high, so mid points at a real slot
    result = _bt_compare(rel, key, page, mid);
    if (result >= cmpval) {
      low = mid + 1 & 0xffff;
    } else {
      high = mid;
      if (result !== 0) {
        stricthigh = high;
      }
    }
    // If tuple at offset located by binary search is a posting list whose
    // TID range overlaps with caller's scantid, perform posting list
    // binary search to set postingoff for caller.  Caller must split the
    // posting list when postingoff is set.  This should happen
    // infrequently.
    if (result === 0 && key.scantid !== null) {
      // postingoff should never be set more than once per leaf page
      // binary search.  That would mean that there are duplicate table
      // TIDs in the index, which is never okay.  Check for that here.
      if (insertstate.postingoff !== 0) {
        throw ereport(21, $c, 564, '_bt_binsrch_insert')(errcode(33557032), errmsg_internal("table tid from new index tuple (%u,%u) cannot find insert offset between offsets %u and %u of block %u in index \"%s\"", ItemPointerGetBlockNumber(key.scantid), ItemPointerGetOffsetNumber(key.scantid), low, stricthigh, BufferGetBlockNumber(insertstate.buf), rel.rd_rel.relname.data));
      }
      insertstate.postingoff = _bt_binsrch_posting(key, page, mid);
    }
  }
  // On a leaf page, a binary search always returns the first key >= scan
  // key (at least in !nextkey case), which could be the last slot + 1. This
  // is also the lower bound of cached search.
  //
  // stricthigh may also be the last slot + 1, which prevents caller from
  // using bounds directly, but is still useful to us if we're called a
  // second time with cached bounds (cached low will be < stricthigh when
  // that happens).
  insertstate.low = low;
  insertstate.stricthigh = stricthigh;
  insertstate.bounds_valid = true;
  return low;
}

/**
 * _bt_binsrch_posting() -- posting list binary search.
 *
 * Helper routine for _bt_binsrch_insert().
 *
 * Returns offset into posting list where caller's scantid belongs.
 */
export function _bt_binsrch_posting(key: BTScanInsertData, page: Ptr, offnum: OffsetNumber): number {
  let itup: IndexTupleData = null;
  let itemid: ItemIdData = null;
  let low: number = 0;
  let high: number = 0;
  let mid: number = 0;
  let res: number = 0;
  // If this isn't a posting tuple, then the index must be corrupt (if it is
  // an ordinary non-pivot tuple then there must be an existing tuple with a
  // heap TID that equals inserter's new heap TID/scantid).  Defensively
  // check that tuple is a posting list tuple whose posting list range
  // includes caller's scantid.
  //
  // (This is also needed because contrib/amcheck's rootdescend option needs
  // to be able to relocate a non-pivot tuple using _bt_binsrch_insert().)
  itemid = PageGetItemId(page, offnum);
  itup = IndexTupleData.of(PageGetItem(page, itemid));
  if (!BTreeTupleIsPosting(itup)) {
    return 0;
  }
  // In the event that posting list tuple has LP_DEAD bit set, indicate this
  // to _bt_binsrch_insert() caller by returning -1, a sentinel value.  A
  // second call to _bt_binsrch_insert() can take place when its caller has
  // removed the dead item.
  if ((itemid.lp_flags | 0) === 3) {
    return -1;
  }
  // "high" is past end of posting list for loop invariant
  low = 0;
  high = BTreeTupleGetNPosting(itup);
  while (high > low) {
    mid = low + Math.trunc((high - low) / 2);
    res = ItemPointerCompare(key.scantid, BTreeTupleGetPostingN(itup, mid));
    if (res > 0) {
      low = mid + 1;
    } else if (res < 0) {
      high = mid;
    } else {
      return mid;
    }
  }
  // Exact match not found
  return low;
}

/**
 * _bt_compare() -- Compare insertion-type scankey to tuple on a page.
 *
 * page/offnum: location of btree item to be compared to.
 *
 *   This routine returns:
 *     <0 if scankey < tuple at offnum;
 *      0 if scankey == tuple at offnum;
 *     >0 if scankey > tuple at offnum.
 *
 * NULLs in the keys are treated as sortable values.  Therefore
 * "equality" does not necessarily mean that the item should be returned
 * to the caller as a matching key.  Similarly, an insertion scankey
 * with its scantid set is treated as equal to a posting tuple whose TID
 * range overlaps with their scantid.  There generally won't be a
 * matching TID in the posting tuple, which caller must handle
 * themselves (e.g., by splitting the posting list tuple).
 *
 * CRUCIAL NOTE: on a non-leaf page, the first data key is assumed to be
 * "minus infinity": this routine will always claim it is less than the
 * scankey.  The actual key value stored is explicitly truncated to 0
 * attributes (explicitly minus infinity) with version 3+ indexes, but
 * that isn't relied upon.  This allows us to implement the Lehman and
 * Yao convention that the first down-link pointer is before the first
 * key.  See backend/access/nbtree/README for details.
 */
export function _bt_compare(rel: RelationData, key: BTScanInsertData, page: Ptr, offnum: OffsetNumber): number {
  const m = page.$m, base = page.$o, special = base + m.getU16(base + 16);
  // Force result ">" if target item is first data item on an internal page
  // --- see NOTE above.
  if ((m.getU16(special + 12) & 1) === 0 && offnum === (m.getU32(special + 4) === 0 ? 1 : 2)) {
    return 1;
  }
  const at = base + (m.getU32(base + 24 - 4 + offnum * 4) & 0x7fff), info = m.getU16(at + 6);
  // Most leaf comparisons finish on the first column, before we need a tuple view.
  const alt = (info & INDEX_ALT_TID_MASK) !== 0 ? new IndexTupleData(m, at) : null;
  const ntupatts = alt !== null && BTreeTupleIsPivot(alt) ? ItemPointerGetOffsetNumberNoCheck(alt) & 0xfff : rel.rd_index.indnatts;
  const ncmpkey = ntupatts < key.keysz ? ntupatts : key.keysz;
  let scankey: ScanKeyData = firstOf(key.scankeys), i = 1;
  // The first column of the usual types, when the tuple has no nulls and its data starts right after the header.
  if (ncmpkey > 0 && (info & 0x8000) === 0 && (scankey.sk_flags & SK_ISNULL) === 0) {
    const cmp = scankey.sk_func.fn_addr, b = scankey.sk_argument;
    let result = NaN;
    if (cmp === btint4cmp) {
      const x = m.getI32(at + 8), y = DatumGetInt32(b);
      result = x > y ? 1 : x === y ? 0 : -1;
    } else if (cmp === btint8cmp || cmp === timestamp_cmp) {
      const x = m.getI64(at + 8), y = DatumGetInt64(b);
      result = x > y ? 1 : x === y ? 0 : -1;
    } else if (cmp === btoidcmp) {
      const x = m.getU32(at + 8), y = DatumGetObjectId(b);
      result = x > y ? 1 : x === y ? 0 : -1;
    }
    if (result === result) {
      if (result !== 0) {
        return (scankey.sk_flags & SK_BT_DESC) === 0 ? -result : result;
      }
      scankey = ScanKeyData.at(scankey, 1);
      i = 2;
    }
  }
  const itup = alt ?? new IndexTupleData(m, at), itupdesc: TupleDescData = rel.rd_att;
  const isNull = [false];
  for (; i <= ncmpkey; i++) {
    const datum = index_getattr(itup, scankey.sk_attno, itupdesc, isNull);
    let result: number = 0;
    if (scankey.sk_flags & SK_ISNULL) {
      if (isNull[0]) {
        result = 0; // NULL "=" NULL
      } else if (scankey.sk_flags & SK_BT_NULLS_FIRST) {
        result = -1; // NULL "<" NOT_NULL
      } else {
        result = 1; // NULL ">" NOT_NULL
      }
    } else if (isNull[0]) {
      if (scankey.sk_flags & SK_BT_NULLS_FIRST) {
        result = 1; // NOT_NULL ">" NULL
      } else {
        result = -1; // NOT_NULL "<" NULL
      }
    } else {
      // The sk_func needs to be passed the index value as left arg and
      // the sk_argument as right arg (they might be of different
      // types).  Since it is convenient for callers to think of
      // _bt_compare as comparing the scankey to the index item, we have
      // to flip the sign of the comparison result.  (Unless it's a DESC
      // column, in which case we *don't* flip the sign.)
      result = DatumGetInt32(FunctionCall2Coll(scankey.sk_func, scankey.sk_collation, datum, scankey.sk_argument));
      if ((scankey.sk_flags & SK_BT_DESC) === 0) {
        result = result < 0 ? 1 : -result;
      }
    }
    // if the keys are unequal, return the difference
    if (result !== 0) {
      return result;
    }
    scankey = ScanKeyData.at(scankey, 1);
  }
  // All non-truncated attributes (other than heap TID) were found to be
  // equal.  Treat truncated attributes as minus infinity when scankey has a
  // key attribute value that would otherwise be compared directly.
  if (key.keysz > ntupatts) {
    return 1;
  }
  // Use the heap TID attribute and scantid to try to break the tie.  The
  // rules are the same as any other key attribute -- only the
  // representation differs.
  const heapTid: ItemPointerData = BTreeTupleGetHeapTID(itup);
  if (key.scantid === null) {
    // Most searches have a scankey that is considered greater than a
    // truncated pivot tuple if and when the scankey has equal values for
    // attributes up to and including the least significant untruncated
    // attribute in tuple.
    if (!key.backward && key.keysz === ntupatts && heapTid === null && key.heapkeyspace) {
      return 1;
    }
    // All provided scankey arguments found to be equal
    return 0;
  }
  // Treat truncated heap TID as minus infinity, since scankey has a key
  // attribute value (scantid) that would otherwise be compared directly
  if (heapTid === null) {
    return 1;
  }
  const result = ItemPointerCompare(key.scantid, heapTid);
  if (result <= 0 || !BTreeTupleIsPosting(itup)) {
    return result;
  }
  return ItemPointerCompare(key.scantid, BTreeTupleGetMaxHeapTID(itup)) > 0 ? 1 : 0;
}

/**
 * _bt_first() -- Find the first item in a scan.
 *
 *   We need to be clever about the direction of scan, the search
 *   conditions, and the tree ordering.  We find the first item (or,
 *   if backwards scan, the last item) in the tree that satisfies the
 *   qualifications in the scan key.  On success exit, data about the
 *   matching tuple(s) on the page has been loaded into so->currPos.  We'll
 *   drop all locks and hold onto a pin on page's buffer, except during
 *   so->dropPin scans, when we drop both the lock and the pin.
 *   _bt_returnitem sets the next item to return to scan on success exit.
 *
 * If there are no matching items in the index, we return false, with no
 * pins or locks held.  so->currPos will remain invalid.
 *
 * Note that scan->keyData[], and the so->keyData[] scankey built from it,
 * are both search-type scankeys (see nbtree/README for more about this).
 * Within this routine, we build a temporary insertion-type scankey to use
 * in locating the scan start position.
 */
export function _bt_first(scan: IndexScanDescData, dir: ScanDirection): boolean {
  const rel: RelationData = scan.indexRelation;
  const so: BTScanOpaqueData = scan.opaque;
  let offnum: OffsetNumber = 0;
  const inskey: BTScanInsertData = spare_inskey !== null ? spare_inskey : new BTScanInsertData();
  let keysz: number = 0;
  let strat_total: StrategyNumber = InvalidStrategy;
  const blkno = [InvalidBlockNumber];
  const lastcurrblkno = [0];
  spare_inskey = null;
  // Examine the scan keys and eliminate any redundant keys; also mark the
  // keys that must be matched to continue the scan.
  _bt_preprocess_keys(scan);
  // Quit now if _bt_preprocess_keys() discovered that the scan keys can
  // never be satisfied (eg, x == 1 AND x > 2).
  if (!so.qual_ok) {
    _bt_parallel_done(scan);
    return false;
  }
  // If this is a parallel scan, we must seize the scan.  _bt_readfirstpage
  // will likely release the parallel scan later on.
  if (scan.parallel_scan !== null && !_bt_parallel_seize(scan, blkno, lastcurrblkno, true)) {
    return false;
  }
  // Initialize the scan's arrays (if any) for the current scan direction
  // (except when they were already set to later values as part of
  // scheduling the primitive index scan that is now underway)
  if (so.numArrayKeys !== 0 && !so.needPrimScan) {
    _bt_start_array_keys(scan, dir);
  }
  if (blkno[0] !== InvalidBlockNumber) {
    // We anticipated calling _bt_search, but another worker bet us to it.
    // _bt_readnextpage releases the scan for us (not _bt_readfirstpage).
    if (!_bt_readnextpage(scan, blkno[0], lastcurrblkno[0], dir, true)) {
      return false;
    }
    _bt_returnitem(scan, so);
    return true;
  }
  // Count an indexscan for stats, now that we know that we'll call
  // _bt_search/_bt_endpoint below
  if (rel.pgstat_info !== null ? 1 : rel.pgstat_enabled ? (pgstat_assoc_relation(rel), 1) : 0) {
    rel.pgstat_info.counts.numscans++;
  }
  if (scan.instrument) {
    scan.instrument.nsearches++;
  }
  const startKeys: ScanKeyData[] = [];
  // Examine the scan keys to discover where we need to start the scan.
  // The selected scan keys (at most one per index column) are remembered by
  // storing their addresses into the local startKeys[] array.  The final
  // startKeys[] entry's strategy is set in strat_total. (Actually, there
  // are a couple of cases where we force a less/more restrictive strategy.)
  //
  // We must use the key that was marked required (in the direction opposite
  // our own scan's) during preprocessing.  Each index attribute can only
  // have one such required key.  In general, the keys that we use to find
  // an initial position when scanning forwards are the same keys that end
  // the scan on the leaf level when scanning backwards (and vice-versa).
  //
  // When the scan keys include cross-type operators, _bt_preprocess_keys
  // may not be able to eliminate redundant keys; in such cases it will
  // arbitrarily pick a usable key for each attribute (and scan direction),
  // ensuring that there is no more than one key required in each direction.
  // We stop considering further keys once we reach the first nonrequired
  // key (which must come after all required keys), so this can't affect us.
  //
  // The required keys that we use as starting boundaries have to be =, >,
  // or >= keys for a forward scan or =, <, <= keys for a backwards scan.
  // We can use keys for multiple attributes so long as the prior attributes
  // had only =, >= (resp. =, <=) keys.  These rules are very similar to the
  // rules that preprocessing used to determine which keys to mark required.
  // We cannot always use every required key as a positioning key, though.
  // Skip arrays necessitate independently applying our own rules here.
  // Skip arrays are always generally considered = array keys, but we'll
  // nevertheless treat them as inequalities at certain points of the scan.
  // When that happens, it _might_ have implications for the number of
  // required keys that we can safely use for initial positioning purposes.
  //
  // For example, a forward scan with a skip array on its leading attribute
  // (with no low_compare/high_compare) will have at least two required scan
  // keys, but we won't use any of them as boundary keys during the scan's
  // initial call here.  Our positioning key during the first call here can
  // be thought of as representing "> -infinity".  Similarly, if such a skip
  // array's low_compare is "a > 'foo'", then we position using "a > 'foo'"
  // during the scan's initial call here; a lower-order key such as "b = 42"
  // can't be used until the "a" array advances beyond MINVAL/low_compare.
  //
  // On the other hand, if such a skip array's low_compare was "a >= 'foo'",
  // then we _can_ use "a >= 'foo' AND b = 42" during the initial call here.
  // A subsequent call here might have us use "a = 'fop' AND b = 42".  Note
  // that we treat = and >= as equivalent when scanning forwards (just as we
  // treat = and <= as equivalent when scanning backwards).  We effectively
  // do the same thing (though with a distinct "a" element/value) each time.
  //
  // All keys (with the exception of SK_SEARCHNULL keys and SK_BT_SKIP
  // array keys whose array is "null_elem=true") imply a NOT NULL qualifier.
  // If the index stores nulls at the end of the index we'll be starting
  // from, and we have no boundary key for the column (which means the key
  // we deduced NOT NULL from is an inequality key that constrains the other
  // end of the index), then we cons up an explicit SK_SEARCHNOTNULL key to
  // use as a boundary key.  If we didn't do this, we might find ourselves
  // traversing a lot of null entries at the start of the scan.
  //
  // In this loop, row-comparison keys are treated the same as keys on their
  // first (leftmost) columns.  We'll add all lower-order columns of the row
  // comparison that were marked required during preprocessing below.
  //
  // _bt_advance_array_keys needs to know exactly how we'll reposition the
  // scan (should it opt to schedule another primitive index scan).  It is
  // critical that primscans only be scheduled when they'll definitely make
  // some useful progress.  _bt_advance_array_keys does this by calling
  // _bt_checkkeys routines that report whether a tuple is past the end of
  // matches for the scan's keys (given the scan's current array elements).
  // If the page's final tuple is "after the end of matches" for a scan that
  // uses the *opposite* scan direction, then it must follow that it's also
  // "before the start of matches" for the actual current scan direction.
  // It is therefore essential that all of our initial positioning rules are
  // symmetric with _bt_checkkeys's corresponding continuescan=false rule.
  // If you update anything here, _bt_checkkeys/_bt_advance_array_keys might
  // need to be kept in sync.
  if (so.numberOfKeys > 0) {
    let curattr: AttrNumber = 0;
    let bkey: ScanKeyData = null;
    let impliesNN: ScanKeyData = null;
    let cur: ScanKeyData = null;
    // bkey will be set to the key that preprocessing left behind as the
    // boundary key for this attribute, in this scan direction (if any)
    cur = so.keyData;
    curattr = 1;
    bkey = null;
    // Also remember any scankey that implies a NOT NULL constraint
    impliesNN = null;
    // Loop iterates from 0 to numberOfKeys inclusive; we use the last
    // pass to handle after-last-key processing.  Actual exit from the
    // loop is at one of the "break" statements below.
    for (let i: number = 0; ; cur = ScanKeyData.at(cur, 1), i++) {
      if (i >= so.numberOfKeys || cur.sk_attno !== curattr) {
        // Done looking for the curattr boundary key
        // If this is a scan key for a skip array whose current
        // element is MINVAL, choose low_compare (when scanning
        // backwards it'll be MAXVAL, and we'll choose high_compare).
        //
        // Note: if the array's low_compare key makes 'bkey' NULL,
        // then we behave as if the array's first element is -inf,
        // except when !array->null_elem implies a usable NOT NULL
        // constraint.
        if (bkey !== null && (bkey.sk_flags & (SK_BT_MINVAL | SK_BT_MAXVAL)) !== 0) {
          const ikey: number = indexOf(bkey) - indexOf(so.keyData) | 0;
          const skipequalitykey: ScanKeyData = bkey;
          let array: BTArrayKeyInfo = null;
          for (let arridx: number = 0; arridx < so.numArrayKeys; arridx++) {
            array = BTArrayKeyInfo.at(so.arrayKeys, arridx);
            if (array.scan_key === ikey) {
              break;
            }
          }
          if ((dir | 0) === ForwardScanDirection) {
            bkey = array.low_compare;
          } else {
            bkey = array.high_compare;
          }
          if (!array.null_elem) {
            impliesNN = skipequalitykey;
          } else {
          }
        }
        // If we didn't find a usable boundary key, see if we can
        // deduce a NOT NULL key
        if (bkey === null && impliesNN !== null && (impliesNN.sk_flags & SK_BT_NULLS_FIRST ? (dir | 0) === ForwardScanDirection : (dir | 0) === BackwardScanDirection)) {
          // Final startKeys[] entry will be deduced NOT NULL key
          bkey = new ScanKeyData();
          ScanKeyEntryInitialize(bkey, SK_SEARCHNOTNULL | SK_ISNULL | impliesNN.sk_flags & (SK_BT_DESC | SK_BT_NULLS_FIRST), curattr, ((dir | 0) === ForwardScanDirection ? BTGreaterStrategyNumber : BTLessStrategyNumber) & 0xffff, InvalidOid, InvalidOid, InvalidOid, 0);
        }
        // If preprocessing didn't leave a usable boundary key, quit;
        // else save the boundary key pointer in startKeys[]
        if (bkey === null) {
          break;
        }
        startKeys[keysz++] = bkey;
        // We can only consider adding more boundary keys when the one
        // that we just chose to add uses either the = or >= strategy
        // (during backwards scans we can only do so when the key that
        // we just added to startKeys[] uses the = or <= strategy)
        strat_total = bkey.sk_strategy;
        if (strat_total === BTGreaterStrategyNumber || strat_total === BTLessStrategyNumber) {
          break;
        }
        // If the key that we just added to startKeys[] is a skip
        // array = key whose current element is marked NEXT or PRIOR,
        // make strat_total > or < (and stop adding boundary keys).
        // This can only happen with opclasses that lack skip support.
        if (bkey.sk_flags & (SK_BT_NEXT | SK_BT_PRIOR)) {
          if ((dir | 0) === ForwardScanDirection) {
            strat_total = BTGreaterStrategyNumber;
          } else {
            strat_total = BTLessStrategyNumber;
          }
          // We're done.  We'll never find an exact = match for a
          // NEXT or PRIOR sentinel sk_argument value.  There's no
          // sense in trying to add more keys to startKeys[].
          break;
        }
        // Done if that was the last scan key output by preprocessing.
        // Also done if we've now examined all keys marked required.
        if (i >= so.numberOfKeys || (cur.sk_flags & (SK_BT_REQFWD | SK_BT_REQBKWD)) === 0) {
          break;
        }
        // Reset for next attr.
        curattr = cur.sk_attno;
        bkey = null;
        impliesNN = null;
      }
      // If we've located the starting boundary key for curattr, we have
      // no interest in curattr's other required key
      if (bkey !== null) {
        continue;
      }
      // Is this key the starting boundary key for curattr?
      //
      // If not, does it imply a NOT NULL constraint?  (Because
      // SK_SEARCHNULL keys are always assigned BTEqualStrategyNumber,
      // *any* inequality key works for that; we need not test.)
      switch (cur.sk_strategy) {
        case BTLessStrategyNumber:
        case BTLessEqualStrategyNumber:
          if ((dir | 0) === BackwardScanDirection) {
            bkey = cur;
          } else if (impliesNN === null) {
            impliesNN = cur;
          }
          break;
        case BTEqualStrategyNumber:
          bkey = cur;
          break;
        case BTGreaterEqualStrategyNumber:
        case BTGreaterStrategyNumber:
          if ((dir | 0) === ForwardScanDirection) {
            bkey = cur;
          } else if (impliesNN === null) {
            impliesNN = cur;
          }
          break;
      }
    }
  }
  // If we found no usable boundary keys, we have to start from one end of
  // the tree.  Walk down that edge to the first or last key, and scan from
  // there.
  //
  // Note: calls _bt_readfirstpage for us, which releases the parallel scan.
  if (keysz === 0) {
    return _bt_endpoint(scan, dir);
  }
  // We want to start the scan somewhere within the index.  Set up an
  // insertion scankey we can use to search for the boundary point we
  // identified above.  The insertion scankey is built using the keys
  // identified by startKeys[].  (Remaining insertion scankey fields are
  // initialized after initial-positioning scan keys are finalized.)
  for (let i: number = 0; i < keysz; i++) {
    const bkey: ScanKeyData = startKeys[i];
    if (bkey.sk_flags & SK_ROW_HEADER) {
      // Row comparison header: look to the first row member instead
      let subkey: ScanKeyData = DatumGetPointer(bkey.sk_argument);
      let loosen_strat: boolean = false;
      let tighten_strat: boolean = false;
      // Cannot be a NULL in the first row member: _bt_preprocess_keys
      // would've marked the qual as unsatisfiable, preventing us from
      // ever getting this far
      // This is either a > or >= key (during backwards scans it is
      // either < or <=) that was marked required during preprocessing.
      // Later so->keyData[] keys can't have been marked required, so
      // our row compare header key must be the final startKeys[] entry.
      // The member scankeys are already in insertion format (ie, they
      // have sk_func = 3-way-comparison function)
      (ScanKeyData.at(firstOf(inskey.scankeys), i)).$set(subkey);
      // Now look to later row compare members.
      //
      // If there's an "index attribute gap" between two row compare
      // members, the second member won't have been marked required, and
      // so can't be used as a starting boundary key here.  The part of
      // the row comparison that we do still use has to be treated as a
      // ">=" or "<=" condition.  For example, a qual "(a, c) > (1, 42)"
      // with an omitted intervening index attribute "b" will use an
      // insertion scan key "a >= 1".  Even the first "a = 1" tuple on
      // the leaf level might satisfy the row compare qual.
      //
      // We're able to use a _more_ restrictive strategy when we reach a
      // NULL row compare member, since they're always unsatisfiable.
      // For example, a qual "(a, b, c) >= (1, NULL, 77)" will use an
      // insertion scan key "a > 1".  All tuples where "a = 1" cannot
      // possibly satisfy the row compare qual, so this is safe.
      for (;;) {
        subkey = ScanKeyData.at(subkey, 1);
        if (subkey.sk_flags & SK_ISNULL) {
          // NULL member key, can only use earlier keys.
          //
          // We deliberately avoid checking if this key is marked
          // required.  All earlier keys are required, and this key
          // is unsatisfiable either way, so we can't miss anything.
          tighten_strat = true;
          break;
        }
        if ((subkey.sk_flags & (SK_BT_REQFWD | SK_BT_REQBKWD)) === 0) {
          // nonrequired member key, can only use earlier keys
          loosen_strat = true;
          break;
        }
        (ScanKeyData.at(firstOf(inskey.scankeys), keysz)).$set(subkey);
        keysz++;
        if (subkey.sk_flags & SK_ROW_END) {
          break;
        }
      }
      if (loosen_strat) {
        // Use less restrictive strategy (and fewer member keys)
        switch (strat_total) {
          case BTLessStrategyNumber:
            strat_total = BTLessEqualStrategyNumber;
            break;
          case BTGreaterStrategyNumber:
            strat_total = BTGreaterEqualStrategyNumber;
            break;
        }
      }
      if (tighten_strat) {
        // Use more restrictive strategy (and fewer member keys)
        switch (strat_total) {
          case BTLessEqualStrategyNumber:
            strat_total = BTLessStrategyNumber;
            break;
          case BTGreaterEqualStrategyNumber:
            strat_total = BTGreaterStrategyNumber;
            break;
        }
      }
      // Done (row compare header key is always last startKeys[] key)
      break;
    }
    // Ordinary comparison key/search-style key.
    //
    // Transform the search-style scan key to an insertion scan key by
    // replacing the sk_func with the appropriate btree 3-way-comparison
    // function.
    //
    // If scankey operator is not a cross-type comparison, we can use the
    // cached comparison function; otherwise gotta look it up in the
    // catalogs.  (That can't lead to infinite recursion, since no
    // indexscan initiated by syscache lookup will use cross-data-type
    // operators.)
    //
    // We support the convention that sk_subtype == InvalidOid means the
    // opclass input type; this hack simplifies life for ScanKeyInit().
    if (bkey.sk_subtype === rel.rd_opcintype[i] || bkey.sk_subtype === InvalidOid) {
      let procinfo: FmgrInfo = null;
      procinfo = index_getprocinfo(rel, bkey.sk_attno, BTORDER_PROC);
      ScanKeyEntryInitializeWithInfo(ScanKeyData.at(firstOf(inskey.scankeys), i), bkey.sk_flags, bkey.sk_attno, InvalidStrategy, bkey.sk_subtype, bkey.sk_collation, procinfo, bkey.sk_argument);
    } else {
      let cmp_proc: RegProcedure = 0;
      cmp_proc = get_opfamily_proc(rel.rd_opfamily[i], rel.rd_opcintype[i], bkey.sk_subtype, BTORDER_PROC);
      if (cmp_proc === 0) {
        throw elog(21, $c, 1421, '_bt_first')("missing support function %d(%u,%u) for attribute %d of index \"%s\"", 1, rel.rd_opcintype[i], bkey.sk_subtype, bkey.sk_attno, rel.rd_rel.relname.data);
      }
      ScanKeyEntryInitialize(ScanKeyData.at(firstOf(inskey.scankeys), i), bkey.sk_flags, bkey.sk_attno, InvalidStrategy, bkey.sk_subtype, bkey.sk_collation, cmp_proc, bkey.sk_argument);
    }
  }
  // Examine the selected initial-positioning strategy to determine exactly
  // where we need to start the scan, and set flag variables to control the
  // initial descent by _bt_search (and our _bt_binsrch call for the leaf
  // page _bt_search returns).
  _bt_metaversion(rel, inskey.heapkeyspace$, inskey.allequalimage$);
  inskey.anynullkeys = false; // unused
  inskey.scantid = null;
  inskey.keysz = keysz;
  switch (strat_total) {
    case BTLessStrategyNumber:
      inskey.nextkey = false;
      inskey.backward = true;
      break;
    case BTLessEqualStrategyNumber:
      inskey.nextkey = true;
      inskey.backward = true;
      break;
    case BTEqualStrategyNumber:
      // If a backward scan was specified, need to start with last equal
      // item not first one.
      if ((dir | 0) === BackwardScanDirection) {
        // This is the same as the <= strategy
        inskey.nextkey = true;
        inskey.backward = true;
      } else {
        // This is the same as the >= strategy
        inskey.nextkey = false;
        inskey.backward = false;
      }
      break;
    case BTGreaterEqualStrategyNumber:
      // Find first item >= scankey
      inskey.nextkey = false;
      inskey.backward = false;
      break;
    case BTGreaterStrategyNumber:
      // Find first item > scankey
      inskey.nextkey = true;
      inskey.backward = false;
      break;
    default:
      // can't get here, but keep compiler quiet
      throw elog(21, $c, 1504, '_bt_first')("unrecognized strat_total: %d", strat_total);
      return false;
  }
  // Use the manufactured insertion scan key to descend the tree and
  // position ourselves on the target leaf page.
  _bt_search(rel, null, inskey, so.currPos.buf$, BT_READ, false);
  if (!BufferIsValid(so.currPos.buf)) {
    // We only get here if the index is completely empty. Lock relation
    // because nothing finer to lock exists.  Without a buffer lock, it's
    // possible for another transaction to insert data between
    // _bt_search() and PredicateLockRelation().  We have to try again
    // after taking the relation-level predicate lock, to close a narrow
    // window where we wouldn't scan concurrently inserted tuples, but the
    // writer wouldn't see our predicate lock.
    if (XactIsoLevel === 3) {
      PredicateLockRelation(rel, scan.xs_snapshot);
      _bt_search(rel, null, inskey, so.currPos.buf$, BT_READ, false);
    }
    if (!BufferIsValid(so.currPos.buf)) {
      _bt_parallel_done(scan);
      return false;
    }
  }
  // position to the precise item on the page
  offnum = _bt_binsrch(rel, inskey, so.currPos.buf);
  spare_inskey = inskey;
  // Now load data from the first page of the scan (usually the page
  // currently in so->currPos.buf).
  //
  // If inskey->nextkey = false and inskey->backward = false, offnum is
  // positioned at the first non-pivot tuple >= inskey.scankeys.
  //
  // If inskey->nextkey = false and inskey->backward = true, offnum is
  // positioned at the last non-pivot tuple < inskey.scankeys.
  //
  // If inskey->nextkey = true and inskey->backward = false, offnum is
  // positioned at the first non-pivot tuple > inskey.scankeys.
  //
  // If inskey->nextkey = true and inskey->backward = true, offnum is
  // positioned at the last non-pivot tuple <= inskey.scankeys.
  //
  // It's possible that _bt_binsrch returned an offnum that is out of bounds
  // for the page.  For example, when inskey is both < the leaf page's high
  // key and > all of its non-pivot tuples, offnum will be "maxoff + 1".
  if (!_bt_readfirstpage(scan, offnum, dir)) {
    return false;
  }
  _bt_returnitem(scan, so);
  return true;
}

/**
 * _bt_next() -- Get the next item in a scan.
 *
 *   On entry, so->currPos describes the current page, which may be pinned
 *   but is not locked, and so->currPos.itemIndex identifies which item was
 *   previously returned.
 *
 *   On success exit, so->currPos is updated as needed, and _bt_returnitem
 *   sets the next item to return to the scan.  so->currPos remains valid.
 *
 *   On failure exit (no more tuples), we invalidate so->currPos.  It'll
 *   still be possible for the scan to return tuples by changing direction,
 *   though we'll need to call _bt_first anew in that other direction.
 */
export function _bt_next(scan: IndexScanDescData, dir: ScanDirection): boolean {
  const so: BTScanOpaqueData = scan.opaque;
  // Advance to next tuple on current page; or if there's no more, try to
  // step to the next page with data.
  if ((dir | 0) === ForwardScanDirection) {
    if (++so.currPos.itemIndex > so.currPos.lastItem) {
      if (!_bt_steppage(scan, dir)) {
        return false;
      }
    }
  } else {
    if (--so.currPos.itemIndex < so.currPos.firstItem) {
      if (!_bt_steppage(scan, dir)) {
        return false;
      }
    }
  }
  _bt_returnitem(scan, so);
  return true;
}

/**
 * Return the index item from so->currPos.items[so->currPos.itemIndex] to the
 * index scan by setting the relevant fields in caller's index scan descriptor
 */
export function _bt_returnitem(scan: IndexScanDescData, so: BTScanOpaqueData): void {
  const currItem: BTScanPosItem = BTScanPosItem.at(so.currPos.items, so.currPos.itemIndex);
  // Most recent _bt_readpage must have succeeded
  // Return next item, per amgettuple contract
  setPlain(scan.xs_heaptid, currItem, 6);
  if (so.currTuples) {
    scan.xs_itup = IndexTupleData.from(so.currTuples, currItem.tupleOffset);
  }
}

/**
 * _bt_steppage() -- Step to next page containing valid data for scan
 *
 * Wrapper on _bt_readnextpage that performs final steps for the current page.
 *
 * On entry, so->currPos must be valid.  Its buffer will be pinned, though
 * never locked. (Actually, when so->dropPin there won't even be a pin held,
 * though so->currPos.currPage must still be set to a valid block number.)
 */
export function _bt_steppage(scan: IndexScanDescData, dir: ScanDirection): boolean {
  const so: BTScanOpaqueData = scan.opaque;
  let blkno: BlockNumber = 0;
  let lastcurrblkno: BlockNumber = 0;
  // Before leaving current page, deal with any killed items
  if (so.numKilled > 0) {
    _bt_killitems(scan);
  }
  // Before we modify currPos, make a copy of the page data if there was a
  // mark position that needs it.
  if (so.markItemIndex >= 0) {
    // bump pin on current buffer for assignment to mark buffer
    if (BufferIsValid(so.currPos.buf)) {
      IncrBufferRefCount(so.currPos.buf);
    }
    copyAs(so.markPos, "obj", so.currPos, "obj", 58 /* items */ + so.currPos.lastItem * sizeof(BTScanPosItem));
    if (so.markTuples) {
      memcpy(so.markTuples, so.currTuples, so.currPos.nextTupleOffset);
    }
    so.markPos.itemIndex = so.markItemIndex;
    so.markItemIndex = -1;
    // If we're just about to start the next primitive index scan
    // (possible with a scan that has arrays keys, and needs to skip to
    // continue in the current scan direction), moreLeft/moreRight only
    // indicate the end of the current primitive index scan.  They must
    // never be taken to indicate that the top-level index scan has ended
    // (that would be wrong).
    //
    // We could handle this case by treating the current array keys as
    // markPos state.  But depending on the current array state like this
    // would add complexity.  Instead, we just unset markPos's copy of
    // moreRight or moreLeft (whichever might be affected), while making
    // btrestrpos reset the scan's arrays to their initial scan positions.
    // In effect, btrestrpos leaves advancing the arrays up to the first
    // _bt_readpage call (that takes place after it has restored markPos).
    if (so.needPrimScan) {
      if ((so.currPos.dir | 0) === ForwardScanDirection) {
        so.markPos.moreRight = true;
      } else {
        so.markPos.moreLeft = true;
      }
    }
    // mark/restore not supported by parallel scans
  }
  if (BufferIsValid(so.currPos.buf)) {
    ReleaseBuffer(so.currPos.buf);
    so.currPos.buf = 0;
  }
  // Walk to the next page with data
  if ((dir | 0) === ForwardScanDirection) {
    blkno = so.currPos.nextPage;
  } else {
    blkno = so.currPos.prevPage;
  }
  lastcurrblkno = so.currPos.currPage;
  // Cancel primitive index scans that were scheduled when the call to
  // _bt_readpage for currPos happened to use the opposite direction to the
  // one that we're stepping in now.  (It's okay to leave the scan's array
  // keys as-is, since the next _bt_readpage will advance them.)
  if ((so.currPos.dir | 0) !== (dir | 0)) {
    so.needPrimScan = false;
  }
  return _bt_readnextpage(scan, blkno, lastcurrblkno, dir, false);
}

/**
 * _bt_readfirstpage() -- Read first page containing valid data for _bt_first
 *
 * _bt_first caller passes us an offnum returned by _bt_binsrch, which might
 * be an out of bounds offnum such as "maxoff + 1" in certain corner cases.
 * When we're passed an offnum past the end of the page, we might still manage
 * to stop the scan on this page by calling _bt_checkkeys against the high
 * key.  See _bt_readpage for full details.
 *
 * On entry, so->currPos must be pinned and locked (so offnum stays valid).
 * Parallel scan callers must have seized the scan before calling here.
 *
 * On exit, we'll have updated so->currPos and retained locks and pins
 * according to the same rules as those laid out for _bt_readnextpage exit.
 * Like _bt_readnextpage, our return value indicates if there are any matching
 * records in the given direction.
 *
 * We always release the scan for a parallel scan caller, regardless of
 * success or failure; we'll call _bt_parallel_release as soon as possible.
 */
export function _bt_readfirstpage(scan: IndexScanDescData, offnum: OffsetNumber, dir: ScanDirection): boolean {
  const so: BTScanOpaqueData = scan.opaque;
  so.numKilled = 0; // just paranoia
  so.markItemIndex = -1; // ditto
  // Initialize so->currPos for the first page (page in so->currPos.buf)
  if (so.needPrimScan) {
    so.currPos.moreLeft = true;
    so.currPos.moreRight = true;
    so.needPrimScan = false;
  } else if ((dir | 0) === ForwardScanDirection) {
    so.currPos.moreLeft = false;
    so.currPos.moreRight = true;
  } else {
    so.currPos.moreLeft = true;
    so.currPos.moreRight = false;
  }
  // Attempt to load matching tuples from the first page.
  //
  // Note that _bt_readpage will finish initializing the so->currPos fields.
  // _bt_readpage also releases parallel scan (even when it returns false).
  if (_bt_readpage(scan, dir, offnum, true)) {
    const rel: RelationData = scan.indexRelation;
    // _bt_readpage succeeded.  Drop the lock (and maybe the pin) on
    // so->currPos.buf in preparation for btgettuple returning tuples.
    _bt_drop_lock_and_maybe_pin(rel, so);
    return true;
  }
  // There's no actually-matching data on the page in so->currPos.buf
  _bt_unlockbuf(scan.indexRelation, so.currPos.buf);
  // Call _bt_readnextpage using its _bt_steppage wrapper function
  if (!_bt_steppage(scan, dir)) {
    return false;
  }
  // _bt_readpage for a later page (now in so->currPos) succeeded
  return true;
}

/**
 * _bt_readnextpage() -- Read next page containing valid data for _bt_next
 *
 * Caller's blkno is the next interesting page's link, taken from either the
 * previously-saved right link or left link.  lastcurrblkno is the page that
 * was current at the point where the blkno link was saved, which we use to
 * reason about concurrent page splits/page deletions during backwards scans.
 * In the common case where seized=false, blkno is either so->currPos.nextPage
 * or so->currPos.prevPage, and lastcurrblkno is so->currPos.currPage.
 *
 * On entry, so->currPos shouldn't be locked by caller.  so->currPos.buf must
 * be InvalidBuffer/unpinned as needed by caller (note that lastcurrblkno
 * won't need to be read again in almost all cases).  Parallel scan callers
 * that seized the scan before calling here should pass seized=true; such a
 * caller's blkno and lastcurrblkno arguments come from the seized scan.
 * seized=false callers just pass us the blkno/lastcurrblkno taken from their
 * so->currPos, which (along with so->currPos itself) can be used to end the
 * scan.  A seized=false caller's blkno can never be assumed to be the page
 * that must be read next during a parallel scan, though.  We must figure that
 * part out for ourselves by seizing the scan (the correct page to read might
 * already be beyond the seized=false caller's blkno during a parallel scan,
 * unless blkno/so->currPos.nextPage/so->currPos.prevPage is already P_NONE,
 * or unless so->currPos.moreRight/so->currPos.moreLeft is already unset).
 *
 * On success exit, so->currPos is updated to contain data from the next
 * interesting page, and we return true.  We hold a pin on the buffer on
 * success exit (except during so->dropPin index scans, when we drop the pin
 * eagerly to avoid blocking VACUUM).
 *
 * If there are no more matching records in the given direction, we invalidate
 * so->currPos (while ensuring it retains no locks or pins), and return false.
 *
 * We always release the scan for a parallel scan caller, regardless of
 * success or failure; we'll call _bt_parallel_release as soon as possible.
 */
export function _bt_readnextpage(scan: IndexScanDescData, blkno_in: BlockNumber, lastcurrblkno_in: BlockNumber, dir: ScanDirection, seized: boolean): boolean {
  const blkno = [blkno_in];
  const lastcurrblkno = [lastcurrblkno_in];
  const rel: RelationData = scan.indexRelation;
  const so: BTScanOpaqueData = scan.opaque;
  // Remember that the scan already read lastcurrblkno, a page to the left
  // of blkno (or remember reading a page to the right, for backwards scans)
  if ((dir | 0) === ForwardScanDirection) {
    so.currPos.moreLeft = true;
  } else {
    so.currPos.moreRight = true;
  }
  for (;;) {
    let page: Ptr = null;
    let opaque: BTPageOpaqueData = null;
    if (blkno[0] === P_NONE || ((dir | 0) === ForwardScanDirection ? !so.currPos.moreRight : !so.currPos.moreLeft)) {
      // most recent _bt_readpage call (for lastcurrblkno) ended scan,
      // or lastcurrblkno is a half-dead leftmost page (not read by
      // _bt_readpage, so so->currPos doesn't describe it)
      so.currPos.buf = 0;
      so.currPos.currPage = 0xffffffff;
      _bt_parallel_done(scan); // iff !so->needPrimScan
      return false;
    }
    // parallel scan must never actually visit so->currPos blkno
    if (!seized && scan.parallel_scan !== null && !_bt_parallel_seize(scan, blkno, lastcurrblkno, false)) {
      // whole scan is now done (or another primitive scan required)
      so.currPos.buf = 0;
      so.currPos.currPage = 0xffffffff;
      return false;
    }
    if ((dir | 0) === ForwardScanDirection) {
      // read blkno, but check for interrupts first
      CHECK_FOR_INTERRUPTS();
      so.currPos.buf = _bt_getbuf(rel, blkno[0], BT_READ);
    } else {
      // read blkno, avoiding race (also checks for interrupts)
      so.currPos.buf = _bt_lock_and_validate_left(rel, blkno, lastcurrblkno[0]);
      if (so.currPos.buf === InvalidBuffer) {
        // must have been a concurrent deletion of leftmost page
        so.currPos.buf = 0;
        so.currPos.currPage = 0xffffffff;
        _bt_parallel_done(scan);
        return false;
      }
    }
    page = BufferGetPage(so.currPos.buf);
    opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    lastcurrblkno[0] = blkno[0];
    if (!((opaque.btpo_flags & 20) !== 0)) {
      // see if there are any matches on this page
      if ((dir | 0) === ForwardScanDirection) {
        // note that this will clear moreRight if we can stop
        if (_bt_readpage(scan, dir, (opaque.btpo_next === 0 ? 1 : 2) & 0xffff, seized)) {
          break;
        }
        blkno[0] = so.currPos.nextPage;
      } else {
        // note that this will clear moreLeft if we can stop
        if (_bt_readpage(scan, dir, PageGetMaxOffsetNumber(page), seized)) {
          break;
        }
        blkno[0] = so.currPos.prevPage;
      }
    } else {
      // _bt_readpage not called, so do all this for ourselves
      if ((dir | 0) === ForwardScanDirection) {
        blkno[0] = opaque.btpo_next;
      } else {
        blkno[0] = opaque.btpo_prev;
      }
      if (scan.parallel_scan !== null) {
        _bt_parallel_release(scan, blkno[0], lastcurrblkno[0]);
      }
    }
    // no matching tuples on this page
    _bt_relbuf(rel, so.currPos.buf);
    seized = false; // released by _bt_readpage (or by us)
  }
  // _bt_readpage succeeded.  Drop the lock (and maybe the pin) on
  // so->currPos.buf in preparation for btgettuple returning tuples.
  _bt_drop_lock_and_maybe_pin(rel, so);
  return true;
}

/**
 * _bt_lock_and_validate_left() -- lock caller's left sibling blkno,
 * recovering from concurrent page splits/page deletions when necessary
 *
 * Called during backwards scans, to deal with their unique concurrency rules.
 *
 * blkno points to the block number of the page that we expect to move the
 * scan to.  We'll successfully move the scan there when we find that its
 * right sibling link still points to lastcurrblkno (the page we just read).
 * Otherwise, we have to figure out which page is the correct one for the scan
 * to now read the hard way, reasoning about concurrent splits and deletions.
 * See nbtree/README.
 *
 * On return, we have both a pin and a read lock on the returned page, whose
 * block number will be set in *blkno.  Returns InvalidBuffer if there is no
 * page to the left (no lock or pin is held in that case).
 *
 * It is possible for the returned leaf page to be half-dead; caller must
 * check that condition and step left again when required.
 */
export function _bt_lock_and_validate_left(rel: RelationData, blkno: Arr<BlockNumber>, lastcurrblkno: BlockNumber): Buffer {
  let origblkno: BlockNumber = blkno[0]; // detects circular links
  for (;;) {
    let buf: Buffer = 0;
    let page: Ptr = null;
    let opaque: BTPageOpaqueData = null;
    let tries: number = 0;
    // check for interrupts while we're not holding any buffer lock
    CHECK_FOR_INTERRUPTS();
    buf = _bt_getbuf(rel, blkno[0], BT_READ);
    page = BufferGetPage(buf);
    opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    // If this isn't the page we want, walk right till we find what we
    // want --- but go no more than four hops (an arbitrary limit). If we
    // don't find the correct page by then, the most likely bet is that
    // lastcurrblkno got deleted and isn't in the sibling chain at all
    // anymore, not that its left sibling got split more than four times.
    //
    // Note that it is correct to test P_ISDELETED not P_IGNORE here,
    // because half-dead pages are still in the sibling chain.
    tries = 0;
    for (;;) {
      if (!((opaque.btpo_flags & 4) !== 0) && opaque.btpo_next === lastcurrblkno) {
        // Found desired page, return it
        return buf;
      }
      if (opaque.btpo_next === 0 || ++tries > 4) {
        break;
      }
      // step right
      blkno[0] = opaque.btpo_next;
      buf = _bt_relandgetbuf(rel, buf, blkno[0], BT_READ);
      page = BufferGetPage(buf);
      opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    }
    // Return to the original page (usually the page most recently read by
    // _bt_readpage, which is passed by caller as lastcurrblkno) to see
    // what's up with its prev sibling link
    buf = _bt_relandgetbuf(rel, buf, lastcurrblkno, BT_READ);
    page = BufferGetPage(buf);
    opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    if ((opaque.btpo_flags & 4) !== 0) {
      // It was deleted.  Move right to first nondeleted page (there
      // must be one); that is the page that has acquired the deleted
      // one's keyspace, so stepping left from it will take us where we
      // want to be.
      for (;;) {
        if (opaque.btpo_next === 0) {
          throw elog(21, $c, 2045, '_bt_lock_and_validate_left')("fell off the end of index \"%s\"", rel.rd_rel.relname.data);
        }
        lastcurrblkno = opaque.btpo_next;
        buf = _bt_relandgetbuf(rel, buf, lastcurrblkno, BT_READ);
        page = BufferGetPage(buf);
        opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
        if (!((opaque.btpo_flags & 4) !== 0)) {
          break;
        }
      }
    } else {
      // Original lastcurrblkno wasn't deleted; the explanation had
      // better be that the page to the left got split or deleted.
      // Without this check, we risk going into an infinite loop.
      if (opaque.btpo_prev === origblkno) {
        throw elog(21, $c, 2063, '_bt_lock_and_validate_left')("could not find left sibling of block %u in index \"%s\"", lastcurrblkno, rel.rd_rel.relname.data);
      }
      // Okay to try again, since left sibling link changed
    }
    // Original lastcurrblkno from caller was concurrently deleted (could
    // also have been a great many concurrent left sibling page splits).
    // Found a non-deleted page that should now act as our lastcurrblkno.
    if (opaque.btpo_prev === 0) {
      // New lastcurrblkno has no left sibling (concurrently deleted)
      _bt_relbuf(rel, buf);
      break;
    }
    // Start from scratch with new lastcurrblkno's blkno/prev link
    blkno[0] = origblkno = opaque.btpo_prev;
    _bt_relbuf(rel, buf);
  }
  return InvalidBuffer;
}

/**
 * _bt_get_endpoint() -- Find the first or last page on a given tree level
 *
 * If the index is empty, we will return InvalidBuffer; any other failure
 * condition causes ereport().  We will not return a dead page.
 *
 * The returned buffer is pinned and read-locked.
 */
export function _bt_get_endpoint(rel: RelationData, level: number, rightmost: boolean): Buffer {
  let buf: Buffer = 0;
  let page: Ptr = null;
  let opaque: BTPageOpaqueData = null;
  let offnum: OffsetNumber = 0;
  let blkno: BlockNumber = 0;
  let itup: IndexTupleData = null;
  // If we are looking for a leaf page, okay to descend from fast root;
  // otherwise better descend from true root.  (There is no point in being
  // smarter about intermediate levels.)
  if (level === 0) {
    buf = _bt_getroot(rel, null, BT_READ);
  } else {
    buf = _bt_gettrueroot(rel);
  }
  if (!BufferIsValid(buf)) {
    return InvalidBuffer;
  }
  page = BufferGetPage(buf);
  opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  for (;;) {
    // If we landed on a deleted page, step right to find a live page
    // (there must be one).  Also, if we want the rightmost page, step
    // right if needed to get to it (this could happen if the page split
    // since we obtained a pointer to it).
    while ((opaque.btpo_flags & 20) !== 0 || rightmost && opaque.btpo_next !== 0) {
      blkno = opaque.btpo_next;
      if (blkno === P_NONE) {
        throw elog(21, $c, 2135, '_bt_get_endpoint')("fell off the end of index \"%s\"", rel.rd_rel.relname.data);
      }
      buf = _bt_relandgetbuf(rel, buf, blkno, BT_READ);
      page = BufferGetPage(buf);
      opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    }
    // Done?
    if (opaque.btpo_level === level) {
      break;
    }
    if (opaque.btpo_level < level) {
      throw ereport(21, $c, 2146, '_bt_get_endpoint')(errcode(33557032), errmsg_internal("btree level %u not found in index \"%s\"", level, rel.rd_rel.relname.data));
    }
    // Descend to leftmost or rightmost child page
    if (rightmost) {
      offnum = PageGetMaxOffsetNumber(page);
    } else {
      offnum = (opaque.btpo_next === 0 ? 1 : 2) & 0xffff;
    }
    if (offnum < 1 || offnum > PageGetMaxOffsetNumber(page)) {
      throw elog(24, $c, 2158, '_bt_get_endpoint')("offnum out of range");
    }
    itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, offnum)));
    blkno = BTreeTupleGetDownLink(itup);
    buf = _bt_relandgetbuf(rel, buf, blkno, BT_READ);
    page = BufferGetPage(buf);
    opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  }
  return buf;
}

/**
 * _bt_endpoint() -- Find the first or last page in the index, and scan
 * from there to the first key satisfying all the quals.
 *
 * This is used by _bt_first() to set up a scan when we've determined
 * that the scan must start at the beginning or end of the index (for
 * a forward or backward scan respectively).
 *
 * Parallel scan callers must have seized the scan before calling here.
 * Exit conditions are the same as for _bt_first().
 */
export function _bt_endpoint(scan: IndexScanDescData, dir: ScanDirection): boolean {
  const rel: RelationData = scan.indexRelation;
  const so: BTScanOpaqueData = scan.opaque;
  let page: Ptr = null;
  let opaque: BTPageOpaqueData = null;
  let start: OffsetNumber = 0;
  // Scan down to the leftmost or rightmost leaf page.  This is a simplified
  // version of _bt_search().
  so.currPos.buf = _bt_get_endpoint(rel, 0, (dir | 0) === BackwardScanDirection);
  if (!BufferIsValid(so.currPos.buf)) {
    // Empty index. Lock the whole relation using the approach explained
    // at the same point in the _bt_first path.
    if (XactIsoLevel === 3) {
      PredicateLockRelation(rel, scan.xs_snapshot);
      so.currPos.buf = _bt_get_endpoint(rel, 0, (dir | 0) === BackwardScanDirection);
    }
    if (!BufferIsValid(so.currPos.buf)) {
      _bt_parallel_done(scan);
      return false;
    }
  }
  page = BufferGetPage(so.currPos.buf);
  opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  if ((dir | 0) === ForwardScanDirection) {
    // There could be dead pages to the left, so not this:
    // Assert(P_LEFTMOST(opaque));
    start = (opaque.btpo_next === 0 ? 1 : 2) & 0xffff;
  } else if ((dir | 0) === BackwardScanDirection) {
    start = PageGetMaxOffsetNumber(page);
  } else {
    throw elog(21, $c, 2239, '_bt_endpoint')("invalid scan direction: %d", dir | 0);
    start = 0; // keep compiler quiet
  }
  // Now load data from the first page of the scan.
  if (!_bt_readfirstpage(scan, start, dir)) {
    return false;
  }
  _bt_returnitem(scan, so);
  return true;
}

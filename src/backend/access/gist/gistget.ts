// gistget.c
//   fetch tuples from a GiST scan.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/gist/gistget.c
import { gistFetchTuple, gistcheckpage, gistdentryinit } from './gistutil.ts';
import { index_getprocid, index_store_float8_orderby_distances } from '../index/indexam.ts';
import { pairingheap_add, pairingheap_remove_first } from '../../lib/pairingheap.ts';
import { tbm_add_tuples } from '../../nodes/tidbitmap.ts';
import { BufferBeginSetHintBits, BufferFinishSetHintBits, BufferGetBlockNumber, BufferGetLSNAtomic, ReadBuffer, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { PredicateLockPage } from '../../storage/lmgr/predicate.ts';
import { pgstat_assoc_relation } from '../../utils/activity/pgstat_relation.ts';
import { FunctionCall5Coll } from '../../utils/fmgr/fmgr.ts';
import { MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { IndexOrderByDistance } from '../../../include/access/genam.ts';
import { GISTENTRY, GISTPageOpaqueData } from '../../../include/access/gist.ts';
import { GISTSearchItem, GIST_ROOT_BLKNO, GIST_SHARE } from '../../../include/access/gist_private.ts';
import { IndexTupleData, MaxIndexTuplesPerPage } from '../../../include/access/itup.ts';
import { index_getattr } from '../../../include/access/itup.inline.ts';
import { ForwardScanDirection } from '../../../include/access/sdir.ts';
import { SK_ISNULL, SK_SEARCHNULL, ScanKeyData } from '../../../include/access/skey.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageValidateSpecialPointer, PageXLogRecPtrGet } from '../../../include/storage/bufpage.inline.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { FirstOffsetNumber } from '../../../include/storage/off.ts';
import { get_float8_infinity } from '../../../include/utils/float.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { Arr, Datum, Ptr, allocOf, containerOf, copyAs, fillAs, firstOf, numbers, setPlain, toInt16 } from '../../../runtime/c.ts';
import { DatumGetBool, DatumGetFloat8, ObjectIdGetDatum, UInt16GetDatum } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { TIDBitmap } from '../../nodes/tidbitmap.ts';
import type { GISTSTATE, GISTScanOpaqueData } from '../../../include/access/gist_private.ts';
import type { IndexScanDescData } from '../../../include/access/relscan.ts';
import type { ScanDirection } from '../../../include/access/sdir.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { ItemIdData } from '../../../include/storage/itemid.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'gistget.c';

/**
 * gistkillitems() -- set LP_DEAD state for items an indexscan caller has
 * told us were killed.
 *
 * We re-read page here, so it's important to check page LSN. If the page
 * has been modified since the last read (as determined by LSN), we cannot
 * flag any entries because it is possible that the old entry was vacuumed
 * away and the TID was re-used by a completely different heap tuple.
 */
export function gistkillitems(scan: IndexScanDescData): void {
  let so: GISTScanOpaqueData = null;
  let buffer: Buffer = 0;
  let page: Ptr = null;
  let offnum: OffsetNumber = 0;
  let iid: ItemIdData = null;
  let i: number = 0;
  let killedsomething: boolean = false;
  unlock: {
    so = scan.opaque;
    killedsomething = false;
    buffer = ReadBuffer(scan.indexRelation, so.curBlkno);
    if (!BufferIsValid(buffer)) {
      return;
    }
    LockBuffer(buffer, GIST_SHARE);
    gistcheckpage(scan.indexRelation, buffer);
    page = BufferGetPage(buffer);
    // If page LSN differs it means that the page was modified since the last
    // read. killedItems could be not valid so LP_DEAD hints applying is not
    // safe.
    if (BufferGetLSNAtomic(buffer) !== so.curPageLSN) {
      break unlock;
    }
    // Mark all killedItems as dead. We need no additional recheck, because,
    // if page was modified, curPageLSN must have changed.
    for (i = 0; i < so.numKilled; i++) {
      if (!killedsomething) {
        // Use the hint bit infrastructure to check if we can update the
        // page while just holding a share lock. If we are not allowed,
        // there's no point continuing.
        if (!BufferBeginSetHintBits(buffer)) {
          break unlock;
        }
      }
      offnum = so.killedItems[i];
      iid = PageGetItemId(page, offnum);
      iid.lp_flags = 3;
      killedsomething = true;
    }
    if (killedsomething) {
      GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags |= 16;
      BufferFinishSetHintBits(buffer, true, true);
    }
  }
  UnlockReleaseBuffer(buffer);
  // Always reset the scan state, so we don't look for same items on other
  // pages.
  so.numKilled = 0;
}

/**
 * gistindex_keytest() -- does this index tuple satisfy the scan key(s)?
 *
 * The index tuple might represent either a heap tuple or a lower index page,
 * depending on whether the containing page is a leaf page or not.
 *
 * On success return for a heap tuple, *recheck_p is set to indicate whether
 * the quals need to be rechecked.  We recheck if any of the consistent()
 * functions request it.  recheck is not interesting when examining a non-leaf
 * entry, since we must visit the lower index page if there's any doubt.
 * Similarly, *recheck_distances_p is set to indicate whether the distances
 * need to be rechecked, and it is also ignored for non-leaf entries.
 *
 * If we are doing an ordered scan, so->distances[] is filled with distance
 * data from the distance() functions before returning success.
 *
 * We must decompress the key in the IndexTuple before passing it to the
 * sk_funcs (which actually are the opclass Consistent or Distance methods).
 *
 * Note that this function is always invoked in a short-lived memory context,
 * so we don't need to worry about cleaning up allocated memory, either here
 * or in the implementation of any Consistent or Distance methods.
 */
export function gistindex_keytest(scan: IndexScanDescData, tuple: IndexTupleData, page: Ptr, offset: OffsetNumber, recheck_p: Arr<boolean>, recheck_distances_p: Arr<boolean>): boolean {
  const so: GISTScanOpaqueData = scan.opaque;
  const giststate: GISTSTATE = so.giststate;
  let key: ScanKeyData = scan.keyData;
  let keySize: number = scan.numberOfKeys;
  let distance_p: IndexOrderByDistance = null;
  const r: RelationData = scan.indexRelation;
  recheck_p[0] = false;
  recheck_distances_p[0] = false;
  // If it's a leftover invalid tuple from pre-9.1, treat it as a match with
  // minimum possible distances.  This means we'll always follow it to the
  // referenced page.
  if (ItemPointerGetOffsetNumber(tuple) === 0xfffe) {
    let i: number = 0;
    if (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 1) {
      // shouldn't happen
      throw elog(21, $c, 161, 'gistindex_keytest')("invalid GiST tuple found on leaf page");
    }
    for (i = 0; i < scan.numberOfOrderBys; i++) {
      IndexOrderByDistance.at(so.distances, i).value = -get_float8_infinity();
      IndexOrderByDistance.at(so.distances, i).isnull = false;
    }
    return true;
  }
  // Check whether it matches according to the Consistent functions
  while (keySize > 0) {
    let datum: Datum = 0;
    const isNull = [false];
    datum = index_getattr(tuple, key.sk_attno, giststate.leafTupdesc, isNull);
    if (key.sk_flags & SK_ISNULL) {
      // On non-leaf page we can't conclude that child hasn't NULL
      // values because of assumption in GiST: union (VAL, NULL) is VAL.
      // But if on non-leaf page key IS NULL, then all children are
      // NULL.
      if (key.sk_flags & SK_SEARCHNULL) {
        if ((GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 1) !== 0 && !isNull[0]) {
          return false;
        }
      } else {
        if (isNull[0]) {
          return false;
        }
      }
    } else if (isNull[0]) {
      return false;
    } else {
      let test: Datum = 0;
      const recheck = [false];
      const de = new GISTENTRY();
      gistdentryinit(giststate, key.sk_attno - 1, de, datum, r, page, offset, false, isNull[0]);
      // Call the Consistent function to evaluate the test.  The
      // arguments are the index datum (as a GISTENTRY*), the comparison
      // datum, the comparison operator's strategy number and subtype
      // from pg_amop, and the recheck flag.
      //
      // (Presently there's no need to pass the subtype since it'll
      // always be zero, but might as well pass it for possible future
      // use.)
      //
      // We initialize the recheck flag to true (the safest assumption)
      // in case the Consistent function forgets to set it.
      recheck[0] = true;
      test = FunctionCall5Coll(key.sk_func, key.sk_collation, de ?? 0, key.sk_argument, UInt16GetDatum(key.sk_strategy), ObjectIdGetDatum(key.sk_subtype), recheck ?? 0);
      if (!DatumGetBool(test)) {
        return false;
      }
      recheck_p[0] = (+recheck_p[0] | +recheck[0]) !== 0;
    }
    key = ScanKeyData.at(key, 1);
    keySize--;
  }
  // OK, it passes --- now let's compute the distances
  key = scan.orderByData;
  distance_p = so.distances;
  keySize = scan.numberOfOrderBys;
  while (keySize > 0) {
    let datum: Datum = 0;
    const isNull = [false];
    datum = index_getattr(tuple, key.sk_attno, giststate.leafTupdesc, isNull);
    if ((key.sk_flags & SK_ISNULL) !== 0 || isNull[0]) {
      // Assume distance computes as null
      distance_p.value = 0;
      distance_p.isnull = true;
    } else {
      let dist: Datum = 0;
      const recheck = [false];
      const de = new GISTENTRY();
      gistdentryinit(giststate, key.sk_attno - 1, de, datum, r, page, offset, false, isNull[0]);
      // Call the Distance function to evaluate the distance.  The
      // arguments are the index datum (as a GISTENTRY*), the comparison
      // datum, the ordering operator's strategy number and subtype from
      // pg_amop, and the recheck flag.
      //
      // (Presently there's no need to pass the subtype since it'll
      // always be zero, but might as well pass it for possible future
      // use.)
      //
      // If the function sets the recheck flag, the returned distance is
      // a lower bound on the true distance and needs to be rechecked.
      // We initialize the flag to 'false'.  This flag was added in
      // version 9.5; distance functions written before that won't know
      // about the flag, but are expected to never be lossy.
      recheck[0] = false;
      dist = FunctionCall5Coll(key.sk_func, key.sk_collation, de ?? 0, key.sk_argument, UInt16GetDatum(key.sk_strategy), ObjectIdGetDatum(key.sk_subtype), recheck ?? 0);
      recheck_distances_p[0] = (+recheck_distances_p[0] | +recheck[0]) !== 0;
      distance_p.value = DatumGetFloat8(dist);
      distance_p.isnull = false;
    }
    key = ScanKeyData.at(key, 1);
    distance_p = IndexOrderByDistance.at(distance_p, 1);
    keySize--;
  }
  return true;
}

/**
 * Scan all items on the GiST index page identified by *pageItem, and insert
 * them into the queue (or directly to output areas)
 *
 * scan: index scan we are executing
 * pageItem: search queue item identifying an index page to scan
 * myDistances: distances array associated with pageItem, or NULL at the root
 * tbm: if not NULL, gistgetbitmap's output bitmap
 * ntids: if not NULL, gistgetbitmap's output tuple counter
 *
 * If tbm/ntids aren't NULL, we are doing an amgetbitmap scan, and heap
 * tuples should be reported directly into the bitmap.  If they are NULL,
 * we're doing a plain or ordered indexscan.  For a plain indexscan, heap
 * tuple TIDs are returned into so->pageData[].  For an ordered indexscan,
 * heap tuple TIDs are pushed into individual search queue items.  In an
 * index-only scan, reconstructed index tuples are returned along with the
 * TIDs.
 *
 * If we detect that the index page has split since we saw its downlink
 * in the parent, we push its new right sibling onto the queue so the
 * sibling will be processed next.
 */
export function gistScanPage(scan: IndexScanDescData, pageItem: GISTSearchItem, myDistances: IndexOrderByDistance, tbm: TIDBitmap, ntids: Arr<bigint>): void {
  const so: GISTScanOpaqueData = scan.opaque;
  const giststate: GISTSTATE = so.giststate;
  const r: RelationData = scan.indexRelation;
  let buffer: Buffer = 0;
  let page: Ptr = null;
  let opaque: GISTPageOpaqueData = null;
  let maxoff: OffsetNumber = 0;
  let i: OffsetNumber = 0;
  let oldcxt: MemoryContextData = null;
  buffer = ReadBuffer(scan.indexRelation, pageItem.blkno);
  LockBuffer(buffer, GIST_SHARE);
  PredicateLockPage(r, BufferGetBlockNumber(buffer), scan.xs_snapshot);
  gistcheckpage(scan.indexRelation, buffer);
  page = BufferGetPage(buffer);
  opaque = GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  // Check if we need to follow the rightlink. We need to follow it if the
  // page was concurrently split since we visited the parent (in which case
  // parentlsn < nsn), or if the system crashed after a page split but
  // before the downlink was inserted into the parent.
  if (pageItem.data.parentlsn !== 0 && ((GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 8) !== 0 || pageItem.data.parentlsn < PageXLogRecPtrGet(GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))))) && opaque.rightlink !== InvalidBlockNumber) {
    // sanity check
    // There was a page split, follow right link to add pages
    let item: GISTSearchItem = null;
    // This can't happen when starting at the root
    oldcxt = MemoryContextSwitchTo(so.queueCxt);
    // Create new GISTSearchItem for the right sibling index page
    item = allocOf(GISTSearchItem, 56 /* distances */ + IndexOrderByDistance.$size * scan.numberOfOrderBys);
    item.blkno = opaque.rightlink;
    item.data.parentlsn = pageItem.data.parentlsn;
    // Insert it into the queue using same distances as for this page
    copyAs(firstOf(item.distances), "obj", myDistances, "obj", IndexOrderByDistance.$size * scan.numberOfOrderBys);
    pairingheap_add(so.queue, item.phNode);
    MemoryContextSwitchTo(oldcxt);
  }
  // Check if the page was deleted after we saw the downlink. There's
  // nothing of interest on a deleted page. Note that we must do this after
  // checking the NSN for concurrent splits! It's possible that the page
  // originally contained some tuples that are visible to us, but was split
  // so that all the visible tuples were moved to another page, and then
  // this page was deleted.
  if (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) {
    UnlockReleaseBuffer(buffer);
    return;
  }
  so.nPageData = so.curPageData = 0;
  scan.xs_hitup = null; // might point into pageDataCxt
  if (so.pageDataCxt) {
    MemoryContextReset(so.pageDataCxt);
  }
  // We save the LSN of the page as we read it, so that we know whether it
  // is safe to apply LP_DEAD hints to the page later. This allows us to
  // drop the pin for MVCC scans, which allows vacuum to avoid blocking.
  so.curPageLSN = BufferGetLSNAtomic(buffer);
  // check all tuples on page
  maxoff = PageGetMaxOffsetNumber(page);
  for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
    const iid: ItemIdData = PageGetItemId(page, i);
    let it: IndexTupleData = null;
    let match: boolean = false;
    const recheck = [false];
    const recheck_distances = [false];
    // If the scan specifies not to return killed tuples, then we treat a
    // killed tuple as not passing the qual.
    if (scan.ignore_killed_tuples && (iid.lp_flags | 0) === 3) {
      continue;
    }
    it = IndexTupleData.of(PageGetItem(page, iid));
    // Must call gistindex_keytest in tempCxt, and clean up any leftover
    // junk afterward.
    oldcxt = MemoryContextSwitchTo(so.giststate.tempCxt);
    match = gistindex_keytest(scan, it, page, i, recheck, recheck_distances);
    MemoryContextSwitchTo(oldcxt);
    MemoryContextReset(so.giststate.tempCxt);
    // Ignore tuple if it doesn't match
    if (!match) {
      continue;
    }
    if (tbm !== null && (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 1) !== 0) {
      // getbitmap scan, so just push heap tuple TIDs into the bitmap
      // without worrying about ordering
      tbm_add_tuples(tbm, it, 1, recheck[0]);
      ntids[0]++;
    } else if (scan.numberOfOrderBys === 0 && (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 1) !== 0) {
      // Non-ordered scan, so report tuples in so->pageData[]
      setPlain(so.pageData[so.nPageData].heapPtr, it, 6);
      so.pageData[so.nPageData].recheck = recheck[0];
      so.pageData[so.nPageData].offnum = i;
      // In an index-only scan, also fetch the data from the tuple.  The
      // reconstructed tuples are stored in pageDataCxt.
      if (scan.xs_want_itup) {
        oldcxt = MemoryContextSwitchTo(so.pageDataCxt);
        so.pageData[so.nPageData].recontup = gistFetchTuple(giststate, r, it);
        MemoryContextSwitchTo(oldcxt);
      }
      so.nPageData++;
    } else {
      // Must push item into search queue.  We get here for any lower
      // index page, and also for heap tuples if doing an ordered
      // search.
      let item: GISTSearchItem = null;
      const nOrderBys: number = scan.numberOfOrderBys;
      oldcxt = MemoryContextSwitchTo(so.queueCxt);
      // Create new GISTSearchItem for this item
      item = allocOf(GISTSearchItem, 56 /* distances */ + IndexOrderByDistance.$size * scan.numberOfOrderBys);
      if (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 1) {
        // Creating heap-tuple GISTSearchItem
        item.blkno = InvalidBlockNumber;
        setPlain(item.data.heap.heapPtr, it, 6);
        item.data.heap.recheck = recheck[0];
        item.data.heap.recheckDistances = recheck_distances[0];
        // In an index-only scan, also fetch the data from the tuple.
        if (scan.xs_want_itup) {
          item.data.heap.recontup = gistFetchTuple(giststate, r, it);
        }
      } else {
        // Creating index-page GISTSearchItem
        item.blkno = ItemPointerGetBlockNumber(it);
        // LSN of current page is lsn of parent page for child. We
        // only have a shared lock, so we need to get the LSN
        // atomically.
        item.data.parentlsn = BufferGetLSNAtomic(buffer);
      }
      // Insert it into the queue using new distance data
      copyAs(firstOf(item.distances), "obj", so.distances, "obj", IndexOrderByDistance.$size * nOrderBys);
      pairingheap_add(so.queue, item.phNode);
      MemoryContextSwitchTo(oldcxt);
    }
  }
  UnlockReleaseBuffer(buffer);
}

/**
 * Extract next item (in order) from search queue
 *
 * Returns a GISTSearchItem or NULL.  Caller must pfree item when done with it.
 */
export function getNextGISTSearchItem(so: GISTScanOpaqueData): GISTSearchItem {
  let item: GISTSearchItem = null;
  if (so.queue.ph_root !== null) {
    item = containerOf(pairingheap_remove_first(so.queue), GISTSearchItem, 0);
  } else {
    // Done when both heaps are empty
    item = null;
  }
  // Return item; caller is responsible to pfree it
  return item;
}

/** Fetch next heap tuple in an ordered search */
export function getNextNearest(scan: IndexScanDescData): boolean {
  const so: GISTScanOpaqueData = scan.opaque;
  let res: boolean = false;
  if (scan.xs_hitup) {
    // free previously returned tuple
    pfree(scan.xs_hitup);
    scan.xs_hitup = null;
  }
  do {
    const item: GISTSearchItem = getNextGISTSearchItem(so);
    if (item === null) {
      break;
    }
    if (item.blkno === 0xffffffff) {
      // found a heap item at currently minimal distance
      setPlain(scan.xs_heaptid, item.data.heap.heapPtr, 6);
      scan.xs_recheck = item.data.heap.recheck;
      index_store_float8_orderby_distances(scan, so.orderByTypes, firstOf(item.distances), item.data.heap.recheckDistances);
      // in an index-only scan, also return the reconstructed tuple.
      if (scan.xs_want_itup) {
        scan.xs_hitup = item.data.heap.recontup;
      }
      res = true;
    } else {
      // visit an index page, extract its items into queue
      CHECK_FOR_INTERRUPTS();
      gistScanPage(scan, item, firstOf(item.distances), null, null);
    }
    pfree(item);
  } while (!res);
  return res;
}

/** gistgettuple() -- Get the next tuple in the scan */
export function gistgettuple(scan: IndexScanDescData, dir: ScanDirection): boolean {
  const so: GISTScanOpaqueData = scan.opaque;
  if ((dir | 0) !== ForwardScanDirection) {
    throw elog(21, $c, 629, 'gistgettuple')("GiST only supports forward scan direction");
  }
  if (!so.qual_ok) {
    return false;
  }
  if (so.firstCall) {
    // Begin the scan by processing the root page
    if (scan.indexRelation.pgstat_info !== null ? 1 : scan.indexRelation.pgstat_enabled ? (pgstat_assoc_relation(scan.indexRelation), 1) : 0) {
      scan.indexRelation.pgstat_info.counts.numscans++;
    }
    if (scan.instrument) {
      scan.instrument.nsearches++;
    }
    so.firstCall = false;
    so.curPageData = so.nPageData = 0;
    scan.xs_hitup = null;
    if (so.pageDataCxt) {
      MemoryContextReset(so.pageDataCxt);
    }
    const fakeItem = new GISTSearchItem();
    fakeItem.blkno = GIST_ROOT_BLKNO;
    fillAs(fakeItem.data.parentlsn$, "un64", 0, 8);
    gistScanPage(scan, fakeItem, null, null, null);
  }
  if (scan.numberOfOrderBys > 0) {
    // Must fetch tuples in strict distance order
    return getNextNearest(scan);
  } else {
    // Fetch tuples index-page-at-a-time
    for (;;) {
      if (so.curPageData < so.nPageData) {
        if (scan.kill_prior_tuple && so.curPageData > 0) {
          if (so.killedItems === null) {
            const oldCxt: MemoryContextData = MemoryContextSwitchTo(so.giststate.scanCxt);
            so.killedItems = numbers(Uint16Array, MaxIndexTuplesPerPage);
            MemoryContextSwitchTo(oldCxt);
          }
          if (so.numKilled < MaxIndexTuplesPerPage) {
            so.killedItems[so.numKilled++] = so.pageData[so.curPageData - 1].offnum;
          }
        }
        // continuing to return tuples from a leaf page
        setPlain(scan.xs_heaptid, so.pageData[so.curPageData].heapPtr, 6);
        scan.xs_recheck = so.pageData[so.curPageData].recheck;
        // in an index-only scan, also return the reconstructed tuple
        if (scan.xs_want_itup) {
          scan.xs_hitup = so.pageData[so.curPageData].recontup;
        }
        so.curPageData++;
        return true;
      }
      // Check the last returned tuple and add it to killedItems if
      // necessary
      if (scan.kill_prior_tuple && so.curPageData > 0 && so.curPageData === so.nPageData) {
        if (so.killedItems === null) {
          const oldCxt: MemoryContextData = MemoryContextSwitchTo(so.giststate.scanCxt);
          so.killedItems = numbers(Uint16Array, MaxIndexTuplesPerPage);
          MemoryContextSwitchTo(oldCxt);
        }
        if (so.numKilled < MaxIndexTuplesPerPage) {
          so.killedItems[so.numKilled++] = so.pageData[so.curPageData - 1].offnum;
        }
      }
      // find and process the next index page
      do {
        let item: GISTSearchItem = null;
        if (so.curBlkno !== InvalidBlockNumber && so.numKilled > 0) {
          gistkillitems(scan);
        }
        item = getNextGISTSearchItem(so);
        if (item === null) {
          return false;
        }
        CHECK_FOR_INTERRUPTS();
        // save current item BlockNumber for next gistkillitems() call
        so.curBlkno = item.blkno;
        // While scanning a leaf page, ItemPointers of matching heap
        // tuples are stored in so->pageData.  If there are any on
        // this page, we fall out of the inner "do" and loop around to
        // return them.
        gistScanPage(scan, item, firstOf(item.distances), null, null);
        pfree(item);
      } while (so.nPageData === 0);
    }
  }
}

/** gistgetbitmap() -- Get a bitmap of all heap tuple locations */
export function gistgetbitmap(scan: IndexScanDescData, tbm: TIDBitmap): bigint {
  const so: GISTScanOpaqueData = scan.opaque;
  const ntids = [0n];
  if (!so.qual_ok) {
    return 0n;
  }
  if (scan.indexRelation.pgstat_info !== null ? 1 : scan.indexRelation.pgstat_enabled ? (pgstat_assoc_relation(scan.indexRelation), 1) : 0) {
    scan.indexRelation.pgstat_info.counts.numscans++;
  }
  if (scan.instrument) {
    scan.instrument.nsearches++;
  }
  // Begin the scan by processing the root page
  so.curPageData = so.nPageData = 0;
  scan.xs_hitup = null;
  if (so.pageDataCxt) {
    MemoryContextReset(so.pageDataCxt);
  }
  const fakeItem = new GISTSearchItem();
  fakeItem.blkno = GIST_ROOT_BLKNO;
  fillAs(fakeItem.data.parentlsn$, "un64", 0, 8);
  gistScanPage(scan, fakeItem, null, tbm, ntids);
  // While scanning a leaf page, ItemPointers of matching heap tuples will
  // be stored directly into tbm, so we don't need to deal with them here.
  for (;;) {
    const item: GISTSearchItem = getNextGISTSearchItem(so);
    if (item === null) {
      break;
    }
    CHECK_FOR_INTERRUPTS();
    gistScanPage(scan, item, firstOf(item.distances), tbm, ntids);
    pfree(item);
  }
  return ntids[0];
}

/**
 * Can we do index-only scans on the given index column?
 *
 * Opclasses that implement a fetch function support index-only scans.
 * Opclasses without compression functions also support index-only scans.
 * Included attributes always can be fetched for index-only scans.
 */
export function gistcanreturn(index: RelationData, attno: number): boolean {
  if (attno > index.rd_index.indnkeyatts || index_getprocid(index, toInt16(attno), 9) !== 0 || !(index_getprocid(index, toInt16(attno), 3) !== 0)) {
    return true;
  } else {
    return false;
  }
}

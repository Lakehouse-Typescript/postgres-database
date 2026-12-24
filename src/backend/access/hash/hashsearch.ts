// hashsearch.c
//   search code for postgres hash tables
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/hash/hashsearch.c
import { _hash_dropbuf, _hash_dropscanbuf, _hash_getbucketbuf_from_hashkey, _hash_getbuf, _hash_relbuf } from './hashpage.ts';
import { _hash_binsearch, _hash_binsearch_last, _hash_checkpage, _hash_checkqual, _hash_datum2hashkey, _hash_datum2hashkey_type, _hash_get_indextuple_hashkey, _hash_get_oldblock_from_newbucket, _hash_kill_items } from './hashutil.ts';
import { BufferGetBlockNumber } from '../../storage/buffer/bufmgr.ts';
import { PredicateLockPage } from '../../storage/lmgr/predicate.ts';
import { pgstat_assoc_relation } from '../../utils/activity/pgstat_relation.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { HASH_READ, HashPageOpaqueData, HashScanPosItem, INDEX_MOVED_BY_SPLIT_MASK, LH_BUCKET_PAGE, LH_OVERFLOW_PAGE } from '../../../include/access/hash.ts';
import { IndexTupleData, MaxIndexTuplesPerPage } from '../../../include/access/itup.ts';
import { BackwardScanDirection, ForwardScanDirection } from '../../../include/access/sdir.ts';
import { SK_ISNULL } from '../../../include/access/skey.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BlockNumberIsValid } from '../../../include/storage/block.inline.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BUFFER_LOCK_SHARE, BUFFER_LOCK_UNLOCK } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { FirstOffsetNumber } from '../../../include/storage/off.ts';
import { Arr, Ptr, setPlain } from '../../../runtime/c.ts';
import { ereport } from '../../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { Bucket, HashScanOpaqueData } from '../../../include/access/hash.ts';
import type { IndexScanDescData } from '../../../include/access/relscan.ts';
import type { ScanDirection } from '../../../include/access/sdir.ts';
import type { ScanKeyData } from '../../../include/access/skey.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'hashsearch.c';

/**
 * _hash_next() -- Get the next item in a scan.
 *
 *   On entry, so->currPos describes the current page, which may
 *   be pinned but not locked, and so->currPos.itemIndex identifies
 *   which item was previously returned.
 *
 *   On successful exit, scan->xs_heaptid is set to the TID of the next
 *   heap tuple.  so->currPos is updated as needed.
 *
 *   On failure exit (no more tuples), we return false with pin
 *   held on bucket page but no pins or locks held on overflow
 *   page.
 */
export function _hash_next(scan: IndexScanDescData, dir: ScanDirection): boolean {
  const rel: RelationData = scan.indexRelation;
  const so: HashScanOpaqueData = scan.opaque;
  let currItem: HashScanPosItem = null;
  let blkno: BlockNumber = 0;
  const buf = [0];
  let end_of_scan: boolean = false;
  // Advance to the next tuple on the current page; or if done, try to read
  // data from the next or previous page based on the scan direction. Before
  // moving to the next or previous page make sure that we deal with all the
  // killed items.
  if ((dir | 0) === ForwardScanDirection) {
    if (++so.currPos.itemIndex > so.currPos.lastItem) {
      if (so.numKilled > 0) {
        _hash_kill_items(scan);
      }
      blkno = so.currPos.nextPage;
      if (BlockNumberIsValid(blkno)) {
        buf[0] = _hash_getbuf(rel, blkno, HASH_READ, LH_OVERFLOW_PAGE);
        if (!_hash_readpage(scan, buf, dir)) {
          end_of_scan = true;
        }
      } else if (so.hashso_buc_populated && !so.hashso_buc_split) {
        buf[0] = _hash_step_to_split_bucket(scan);
        if (!_hash_readpage(scan, buf, dir)) {
          end_of_scan = true;
        }
      } else {
        end_of_scan = true;
      }
    }
  } else {
    if (--so.currPos.itemIndex < so.currPos.firstItem) {
      if (so.numKilled > 0) {
        _hash_kill_items(scan);
      }
      blkno = so.currPos.prevPage;
      if (BlockNumberIsValid(blkno)) {
        buf[0] = _hash_getbuf(rel, blkno, HASH_READ, LH_BUCKET_PAGE | LH_OVERFLOW_PAGE);
        // We always maintain the pin on bucket page for whole scan
        // operation, so releasing the additional pin we have acquired
        // here.
        if (buf[0] === so.hashso_bucket_buf || buf[0] === so.hashso_split_bucket_buf) {
          _hash_dropbuf(rel, buf[0]);
        }
        if (!_hash_readpage(scan, buf, dir)) {
          end_of_scan = true;
        }
      } else if (so.hashso_buc_populated && so.hashso_buc_split) {
        buf[0] = _hash_step_to_populated_bucket(scan);
        if (!_hash_readpage(scan, buf, dir)) {
          end_of_scan = true;
        }
      } else {
        end_of_scan = true;
      }
    }
  }
  if (end_of_scan) {
    // A scan that started during a bucket split ends in the bucket that
    // its direction visits last: forward scans end in the bucket being
    // split, backward scans in the bucket being populated.
    _hash_dropscanbuf(rel, so);
    so.currPos.buf = 0;
    so.currPos.currPage = 0xffffffff;
    so.currPos.nextPage = 0xffffffff;
    so.currPos.prevPage = 0xffffffff;
    so.currPos.firstItem = 0;
    so.currPos.lastItem = 0;
    so.currPos.itemIndex = 0;
    return false;
  }
  // OK, itemIndex says what to return
  currItem = HashScanPosItem.at(so.currPos.items, so.currPos.itemIndex);
  setPlain(scan.xs_heaptid, currItem, 6);
  return true;
}

/**
 * Advance to next page in a bucket, if any.  If we are scanning the bucket
 * being populated during split operation then this function advances to the
 * bucket being split after the last bucket page of bucket being populated.
 */
export function _hash_readnext(scan: IndexScanDescData, bufp: Arr<Buffer>, pagep: Arr<Ptr>, opaquep: Arr<HashPageOpaqueData>): void {
  let blkno: BlockNumber = 0;
  const rel: RelationData = scan.indexRelation;
  const so: HashScanOpaqueData = scan.opaque;
  let block_found: boolean = false;
  blkno = opaquep[0].hasho_nextblkno;
  // Retain the pin on primary bucket page till the end of scan.  Refer the
  // comments in _hash_first to know the reason of retaining pin.
  if (bufp[0] === so.hashso_bucket_buf || bufp[0] === so.hashso_split_bucket_buf) {
    LockBuffer(bufp[0], BUFFER_LOCK_UNLOCK);
  } else {
    _hash_relbuf(rel, bufp[0]);
  }
  bufp[0] = InvalidBuffer;
  // check for interrupts while we're not holding any buffer lock
  CHECK_FOR_INTERRUPTS();
  if (BlockNumberIsValid(blkno)) {
    bufp[0] = _hash_getbuf(rel, blkno, HASH_READ, LH_OVERFLOW_PAGE);
    block_found = true;
  } else if (so.hashso_buc_populated && !so.hashso_buc_split) {
    // end of bucket, scan bucket being split if there was a split in
    // progress at the start of scan.
    bufp[0] = _hash_step_to_split_bucket(scan);
    block_found = true;
  }
  if (block_found) {
    pagep[0] = BufferGetPage(bufp[0]);
    opaquep[0] = HashPageOpaqueData.of((PageValidateSpecialPointer(pagep[0]), pagep[0].$add(PageHeaderData.of(pagep[0]).pd_special)));
  }
}

/**
 * Advance to previous page in a bucket, if any.  If the current scan has
 * started during split operation then this function advances to bucket
 * being populated after the first bucket page of bucket being split.
 */
export function _hash_readprev(scan: IndexScanDescData, bufp: Arr<Buffer>, pagep: Arr<Ptr>, opaquep: Arr<HashPageOpaqueData>): void {
  let blkno: BlockNumber = 0;
  const rel: RelationData = scan.indexRelation;
  const so: HashScanOpaqueData = scan.opaque;
  let haveprevblk: boolean = false;
  blkno = opaquep[0].hasho_prevblkno;
  // Retain the pin on primary bucket page till the end of scan.  Refer the
  // comments in _hash_first to know the reason of retaining pin.
  if (bufp[0] === so.hashso_bucket_buf || bufp[0] === so.hashso_split_bucket_buf) {
    LockBuffer(bufp[0], BUFFER_LOCK_UNLOCK);
    haveprevblk = false;
  } else {
    _hash_relbuf(rel, bufp[0]);
    haveprevblk = true;
  }
  bufp[0] = InvalidBuffer;
  // check for interrupts while we're not holding any buffer lock
  CHECK_FOR_INTERRUPTS();
  if (haveprevblk) {
    bufp[0] = _hash_getbuf(rel, blkno, HASH_READ, LH_BUCKET_PAGE | LH_OVERFLOW_PAGE);
    pagep[0] = BufferGetPage(bufp[0]);
    opaquep[0] = HashPageOpaqueData.of((PageValidateSpecialPointer(pagep[0]), pagep[0].$add(PageHeaderData.of(pagep[0]).pd_special)));
    // We always maintain the pin on bucket page for whole scan operation,
    // so releasing the additional pin we have acquired here.
    if (bufp[0] === so.hashso_bucket_buf || bufp[0] === so.hashso_split_bucket_buf) {
      _hash_dropbuf(rel, bufp[0]);
    }
  } else if (so.hashso_buc_populated && so.hashso_buc_split) {
    // end of bucket, scan bucket being populated if there was a split in
    // progress at the start of scan.
    bufp[0] = _hash_step_to_populated_bucket(scan);
    pagep[0] = BufferGetPage(bufp[0]);
    opaquep[0] = HashPageOpaqueData.of((PageValidateSpecialPointer(pagep[0]), pagep[0].$add(PageHeaderData.of(pagep[0]).pd_special)));
  }
}

/**
 * Cross over from the bucket being populated to the bucket being split, on
 * whose primary page we have held a pin since _hash_first.  Called on
 * reaching the end of the populated bucket's chain while moving forward
 * through it.
 *
 * Returns the split bucket's primary page, pinned and share-locked, and
 * sets hashso_buc_split to indicate that we are now scanning that bucket.
 */
export function _hash_step_to_split_bucket(scan: IndexScanDescData): Buffer {
  const rel: RelationData = scan.indexRelation;
  const so: HashScanOpaqueData = scan.opaque;
  const buf: Buffer = so.hashso_split_bucket_buf;
  // buffer for bucket being split must be valid as we acquire the pin on it
  // before the start of scan and retain it till end of scan.
  LockBuffer(buf, BUFFER_LOCK_SHARE);
  PredicateLockPage(rel, BufferGetBlockNumber(buf), scan.xs_snapshot);
  so.hashso_buc_split = true;
  return buf;
}

/**
 * Cross over from the bucket being split back to the bucket being
 * populated, on whose primary page we have held a pin since _hash_first,
 * and walk to the end of its chain (backward scans read chains tail to
 * head).  Called on reaching the start of the split bucket's chain while
 * moving backward through it.
 *
 * Returns the last page in the populated bucket's chain, pinned and
 * share-locked, and clears hashso_buc_split: from here on the scan skips
 * the moved-by-split tuples, whose originals it reads in the split
 * bucket, and stops at the populated bucket's primary page instead of
 * crossing again.
 */
export function _hash_step_to_populated_bucket(scan: IndexScanDescData): Buffer {
  const so: HashScanOpaqueData = scan.opaque;
  const buf = [so.hashso_bucket_buf];
  const page = [null] as Arr<Ptr>;
  const opaque = [null] as Arr<HashPageOpaqueData>;
  // buffer for bucket being populated must be valid as we acquire the pin
  // on it before the start of scan and retain it till end of scan.
  LockBuffer(buf[0], BUFFER_LOCK_SHARE);
  page[0] = BufferGetPage(buf[0]);
  opaque[0] = HashPageOpaqueData.of((PageValidateSpecialPointer(page[0]), page[0].$add(PageHeaderData.of(page[0]).pd_special)));
  // move to the end of bucket chain
  while (BlockNumberIsValid(opaque[0].hasho_nextblkno)) {
    _hash_readnext(scan, buf, page, opaque);
  }
  so.hashso_buc_split = false;
  return buf[0];
}

/**
 * _hash_first() -- Find the first item in a scan.
 *
 *   We find the first item (or, if backward scan, the last item) in the
 *   index that satisfies the qualification associated with the scan
 *   descriptor.
 *
 *   On successful exit, if the page containing current index tuple is an
 *   overflow page, both pin and lock are released whereas if it is a bucket
 *   page then it is pinned but not locked and data about the matching
 *   tuple(s) on the page has been loaded into so->currPos,
 *   scan->xs_heaptid is set to the heap TID of the current tuple.
 *
 *   On failure exit (no more tuples), we return false, with pin held on
 *   bucket page but no pins or locks held on overflow page.
 */
export function _hash_first(scan: IndexScanDescData, dir: ScanDirection): boolean {
  const rel: RelationData = scan.indexRelation;
  const so: HashScanOpaqueData = scan.opaque;
  let cur: ScanKeyData = null;
  let hashkey: number = 0;
  let bucket: Bucket = 0;
  const buf = [0];
  const page = [null] as Arr<Ptr>;
  const opaque = [null] as Arr<HashPageOpaqueData>;
  let currItem: HashScanPosItem = null;
  if (rel.pgstat_info !== null ? 1 : rel.pgstat_enabled ? (pgstat_assoc_relation(rel), 1) : 0) {
    rel.pgstat_info.counts.numscans++;
  }
  if (scan.instrument) {
    scan.instrument.nsearches++;
  }
  // We do not support hash scans with no index qualification, because we
  // would have to read the whole index rather than just one bucket. That
  // creates a whole raft of problems, since we haven't got a practical way
  // to lock all the buckets against splits or compactions.
  if (scan.numberOfKeys < 1) {
    throw ereport(21, $c, 374, '_hash_first')(errcode(1088), errmsg("hash indexes do not support whole-index scans"));
  }
  // There may be more than one index qual, but we hash only the first
  cur = scan.keyData;
  // We support only single-column hash indexes
  // And there's only one operator strategy, too
  // If the constant in the index qual is NULL, assume it cannot match any
  // items in the index.
  if (cur.sk_flags & SK_ISNULL) {
    return false;
  }
  // Okay to compute the hash key.  We want to do this before acquiring any
  // locks, in case a user-defined hash function happens to be slow.
  //
  // If scankey operator is not a cross-type comparison, we can use the
  // cached hash function; otherwise gotta look it up in the catalogs.
  //
  // We support the convention that sk_subtype == InvalidOid means the
  // opclass input type; this is a hack to simplify life for ScanKeyInit().
  if (cur.sk_subtype === rel.rd_opcintype[0] || cur.sk_subtype === InvalidOid) {
    hashkey = _hash_datum2hashkey(rel, cur.sk_argument);
  } else {
    hashkey = _hash_datum2hashkey_type(rel, cur.sk_argument, cur.sk_subtype);
  }
  so.hashso_sk_hash = hashkey;
  buf[0] = _hash_getbucketbuf_from_hashkey(rel, hashkey, HASH_READ, null);
  PredicateLockPage(rel, BufferGetBlockNumber(buf[0]), scan.xs_snapshot);
  page[0] = BufferGetPage(buf[0]);
  opaque[0] = HashPageOpaqueData.of((PageValidateSpecialPointer(page[0]), page[0].$add(PageHeaderData.of(page[0]).pd_special)));
  bucket = opaque[0].hasho_bucket;
  so.hashso_bucket_buf = buf[0];
  // If a bucket split is in progress, then while scanning the bucket being
  // populated, we need to skip tuples that were copied from bucket being
  // split.  We also need to maintain a pin on the bucket being split to
  // ensure that split-cleanup work done by vacuum doesn't remove tuples
  // from it till this scan is done.  We need to maintain a pin on the
  // bucket being populated to ensure that vacuum doesn't squeeze that
  // bucket till this scan is complete; otherwise, the ordering of tuples
  // can't be maintained during forward and backward scans.  Here, we have
  // to be cautious about locking order: first, acquire the lock on bucket
  // being split; then, release the lock on it but not the pin; then,
  // acquire a lock on bucket being populated and again re-verify whether
  // the bucket split is still in progress.  Acquiring the lock on bucket
  // being split first ensures that the vacuum waits for this scan to
  // finish.
  if ((opaque[0].hasho_flag & 16) !== 0) {
    let old_blkno: BlockNumber = 0;
    let old_buf: Buffer = 0;
    old_blkno = _hash_get_oldblock_from_newbucket(rel, bucket);
    // release the lock on new bucket and re-acquire it after acquiring
    // the lock on old bucket.
    LockBuffer(buf[0], BUFFER_LOCK_UNLOCK);
    old_buf = _hash_getbuf(rel, old_blkno, HASH_READ, LH_BUCKET_PAGE);
    // remember the split bucket buffer so as to use it later for
    // scanning.
    so.hashso_split_bucket_buf = old_buf;
    LockBuffer(old_buf, BUFFER_LOCK_UNLOCK);
    LockBuffer(buf[0], BUFFER_LOCK_SHARE);
    page[0] = BufferGetPage(buf[0]);
    opaque[0] = HashPageOpaqueData.of((PageValidateSpecialPointer(page[0]), page[0].$add(PageHeaderData.of(page[0]).pd_special)));
    if ((opaque[0].hasho_flag & 16) !== 0) {
      so.hashso_buc_populated = true;
    } else {
      _hash_dropbuf(rel, so.hashso_split_bucket_buf);
      so.hashso_split_bucket_buf = InvalidBuffer;
    }
  }
  // If a backwards scan is requested, move to the end of the chain
  if ((dir | 0) === BackwardScanDirection) {
    // Backward scans that start during split needs to start from end of
    // bucket being split.
    while (BlockNumberIsValid(opaque[0].hasho_nextblkno) || so.hashso_buc_populated && !so.hashso_buc_split) {
      _hash_readnext(scan, buf, page, opaque);
    }
  }
  // remember which buffer we have pinned, if any
  so.currPos.buf = buf[0];
  // Now find all the tuples satisfying the qualification from a page
  if (!_hash_readpage(scan, buf, dir)) {
    return false;
  }
  // OK, itemIndex says what to return
  currItem = HashScanPosItem.at(so.currPos.items, so.currPos.itemIndex);
  setPlain(scan.xs_heaptid, currItem, 6);
  // if we're here, _hash_readpage found a valid tuples
  return true;
}

/**
 * _hash_readpage() -- Load data from current index page into so->currPos
 *
 * We scan all the items in the current index page and save them into
 * so->currPos if it satisfies the qualification. If no matching items
 * are found in the current page, we move to the next or previous page
 * in a bucket chain as indicated by the direction.
 *
 * Return true if any matching items are found else return false.
 */
export function _hash_readpage(scan: IndexScanDescData, bufP: Arr<Buffer>, dir: ScanDirection): boolean {
  const rel: RelationData = scan.indexRelation;
  const so: HashScanOpaqueData = scan.opaque;
  const buf = [0];
  const page = [null] as Arr<Ptr>;
  const opaque = [null] as Arr<HashPageOpaqueData>;
  let offnum: OffsetNumber = 0;
  let itemIndex: number = 0;
  buf[0] = bufP[0];
  _hash_checkpage(rel, buf[0], LH_BUCKET_PAGE | LH_OVERFLOW_PAGE);
  page[0] = BufferGetPage(buf[0]);
  opaque[0] = HashPageOpaqueData.of((PageValidateSpecialPointer(page[0]), page[0].$add(PageHeaderData.of(page[0]).pd_special)));
  so.currPos.buf = buf[0];
  so.currPos.currPage = BufferGetBlockNumber(buf[0]);
  if ((dir | 0) === ForwardScanDirection) {
    let prev_blkno: BlockNumber = InvalidBlockNumber;
    for (;;) {
      // new page, locate starting position by binary search
      offnum = _hash_binsearch(page[0], so.hashso_sk_hash);
      itemIndex = _hash_load_qualified_items(scan, page[0], offnum, dir) & 0xffff;
      if (itemIndex !== 0) {
        break;
      }
      // Could not find any matching tuples in the current page, move to
      // the next page. Before leaving the current page, deal with any
      // killed items.
      if (so.numKilled > 0) {
        _hash_kill_items(scan);
      }
      // If this is a primary bucket page, hasho_prevblkno is not a real
      // block number.
      if (so.currPos.buf === so.hashso_bucket_buf || so.currPos.buf === so.hashso_split_bucket_buf) {
        prev_blkno = InvalidBlockNumber;
      } else {
        prev_blkno = opaque[0].hasho_prevblkno;
      }
      _hash_readnext(scan, buf, page, opaque);
      if (BufferIsValid(buf[0])) {
        so.currPos.buf = buf[0];
        so.currPos.currPage = BufferGetBlockNumber(buf[0]);
      } else {
        // Remember next and previous block numbers for scrollable
        // cursors to know the start position and return false
        // indicating that no more matching tuples were found. Also,
        // don't reset currPage or lsn, because we expect
        // _hash_kill_items to be called for the old page after this
        // function returns.
        so.currPos.prevPage = prev_blkno;
        so.currPos.nextPage = InvalidBlockNumber;
        so.currPos.buf = buf[0];
        return false;
      }
    }
    so.currPos.firstItem = 0;
    so.currPos.lastItem = itemIndex - 1;
    so.currPos.itemIndex = 0;
  } else {
    let next_blkno: BlockNumber = InvalidBlockNumber;
    for (;;) {
      // new page, locate starting position by binary search
      offnum = _hash_binsearch_last(page[0], so.hashso_sk_hash);
      itemIndex = _hash_load_qualified_items(scan, page[0], offnum, dir) & 0xffff;
      if (itemIndex !== MaxIndexTuplesPerPage) {
        break;
      }
      // Could not find any matching tuples in the current page, move to
      // the previous page. Before leaving the current page, deal with
      // any killed items.
      if (so.numKilled > 0) {
        _hash_kill_items(scan);
      }
      if (so.currPos.buf === so.hashso_bucket_buf || so.currPos.buf === so.hashso_split_bucket_buf) {
        next_blkno = opaque[0].hasho_nextblkno;
      }
      _hash_readprev(scan, buf, page, opaque);
      if (BufferIsValid(buf[0])) {
        so.currPos.buf = buf[0];
        so.currPos.currPage = BufferGetBlockNumber(buf[0]);
      } else {
        // Remember next and previous block numbers for scrollable
        // cursors to know the start position and return false
        // indicating that no more matching tuples were found. Also,
        // don't reset currPage or lsn, because we expect
        // _hash_kill_items to be called for the old page after this
        // function returns.
        so.currPos.prevPage = InvalidBlockNumber;
        so.currPos.nextPage = next_blkno;
        so.currPos.buf = buf[0];
        return false;
      }
    }
    so.currPos.firstItem = itemIndex;
    so.currPos.lastItem = MaxIndexTuplesPerPage - 1;
    so.currPos.itemIndex = MaxIndexTuplesPerPage - 1;
  }
  if (so.currPos.buf === so.hashso_bucket_buf || so.currPos.buf === so.hashso_split_bucket_buf) {
    so.currPos.prevPage = InvalidBlockNumber;
    so.currPos.nextPage = opaque[0].hasho_nextblkno;
    LockBuffer(so.currPos.buf, BUFFER_LOCK_UNLOCK);
  } else {
    so.currPos.prevPage = opaque[0].hasho_prevblkno;
    so.currPos.nextPage = opaque[0].hasho_nextblkno;
    _hash_relbuf(rel, so.currPos.buf);
    so.currPos.buf = InvalidBuffer;
  }
  return true;
}

/**
 * Load all the qualified items from a current index page
 * into so->currPos. Helper function for _hash_readpage.
 */
export function _hash_load_qualified_items(scan: IndexScanDescData, page: Ptr, offnum: OffsetNumber, dir: ScanDirection): number {
  const so: HashScanOpaqueData = scan.opaque;
  let itup: IndexTupleData = null;
  let itemIndex: number = 0;
  let maxoff: OffsetNumber = 0;
  maxoff = PageGetMaxOffsetNumber(page);
  if ((dir | 0) === ForwardScanDirection) {
    // load items[] in ascending order
    itemIndex = 0;
    while (offnum <= maxoff) {
      itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, offnum)));
      // skip the tuples that are moved by split operation for the scan
      // that has started when split was in progress. Also, skip the
      // tuples that are marked as dead.
      if (so.hashso_buc_populated && !so.hashso_buc_split && (itup.t_info & INDEX_MOVED_BY_SPLIT_MASK) !== 0 || scan.ignore_killed_tuples && (PageGetItemId(page, offnum).lp_flags | 0) === 3) {
        offnum = 1 + offnum & 0xffff; // move forward
        continue;
      }
      if (so.hashso_sk_hash === _hash_get_indextuple_hashkey(itup) && _hash_checkqual(scan, itup)) {
        // tuple is qualified, so remember it
        _hash_saveitem(so, itemIndex, offnum, itup);
        itemIndex++;
      } else {
        // No more matching tuples exist in this page. so, exit while
        // loop.
        break;
      }
      offnum = 1 + offnum & 0xffff;
    }
    return itemIndex;
  } else {
    // load items[] in descending order
    itemIndex = MaxIndexTuplesPerPage;
    while (offnum >= FirstOffsetNumber) {
      itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, offnum)));
      // skip the tuples that are moved by split operation for the scan
      // that has started when split was in progress. Also, skip the
      // tuples that are marked as dead.
      if (so.hashso_buc_populated && !so.hashso_buc_split && (itup.t_info & INDEX_MOVED_BY_SPLIT_MASK) !== 0 || scan.ignore_killed_tuples && (PageGetItemId(page, offnum).lp_flags | 0) === 3) {
        offnum = -1 + offnum & 0xffff; // move back
        continue;
      }
      if (so.hashso_sk_hash === _hash_get_indextuple_hashkey(itup) && _hash_checkqual(scan, itup)) {
        itemIndex--;
        // tuple is qualified, so remember it
        _hash_saveitem(so, itemIndex, offnum, itup);
      } else {
        // No more matching tuples exist in this page. so, exit while
        // loop.
        break;
      }
      offnum = -1 + offnum & 0xffff;
    }
    return itemIndex;
  }
}

/** Save an index item into so->currPos.items[itemIndex] */
export function _hash_saveitem(so: HashScanOpaqueData, itemIndex: number, offnum: OffsetNumber, itup: IndexTupleData): void {
  const currItem: HashScanPosItem = HashScanPosItem.at(so.currPos.items, itemIndex);
  setPlain(currItem, itup, 6);
  currItem.indexOffset = offnum;
}

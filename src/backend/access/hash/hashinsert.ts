// hashinsert.c
//   Item insertion in hash tables for Postgres.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/hash/hashinsert.c
import { _hash_addovflpage } from './hashovfl.ts';
import { _hash_dropbuf, _hash_expandtable, _hash_finish_split, _hash_getbucketbuf_from_hashkey, _hash_getbuf, _hash_relbuf } from './hashpage.ts';
import { _hash_binsearch, _hash_checkpage, _hash_get_indextuple_hashkey } from './hashutil.ts';
import { index_compute_xid_horizon_for_tuples } from '../index/genam.ts';
import { wal_level } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogGetFakeLSN, XLogInsert, XLogRegisterBufData, XLogRegisterBuffer, XLogRegisterData } from '../transam/xloginsert.ts';
import { IsCatalogRelation } from '../../catalog/catalog.ts';
import { XLogLogicalInfo } from '../../replication/logical/logicalctl.ts';
import { BufferGetBlockNumber, IsBufferCleanupOK, MarkBufferDirty } from '../../storage/buffer/bufmgr.ts';
import { CheckForSerializableConflictIn } from '../../storage/lmgr/predicate.ts';
import { PageAddItemExtended, PageGetFreeSpace, PageIndexMultiDelete } from '../../storage/page/bufpage.ts';
import { errcode, errhint, errmsg } from '../../utils/error/elog.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { HASH_METAPAGE, HASH_NOLOCK, HASH_WRITE, HashMetaPageData, HashPageOpaqueData, LH_BUCKET_PAGE, LH_META_PAGE, LH_OVERFLOW_PAGE, LH_PAGE_HAS_DEAD_TUPLES } from '../../../include/access/hash.ts';
import { SizeOfHashInsert, SizeOfHashVacuumOnePage, XLOG_HASH_INSERT, XLOG_HASH_VACUUM_ONE_PAGE, xl_hash_insert, xl_hash_vacuum_one_page } from '../../../include/access/hash_xlog.ts';
import { IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { RM_HASH_ID } from '../../../include/access/rmgr.ts';
import { WAL_LEVEL_LOGICAL, WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { REGBUF_STANDARD } from '../../../include/access/xloginsert.ts';
import { BlockNumberIsValid } from '../../../include/storage/block.inline.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BUFFER_LOCK_EXCLUSIVE, BUFFER_LOCK_UNLOCK } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetContents, PageGetItemId, PageGetMaxOffsetNumber, PageGetPageSize, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { StdRdOptions } from '../../../include/utils/rel.ts';
import { Arr, Ptr, alignDown, numbers, typed } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import type { Bucket } from '../../../include/access/hash.ts';
import type { IndexTupleData } from '../../../include/access/itup.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'hashinsert.c';

/**
 * _hash_doinsert() -- Handle insertion of a single index tuple.
 *
 *   This routine is called by the public interface routines, hashbuild
 *   and hashinsert.  By here, itup is completely filled in.
 *
 * 'sorted' must only be passed as 'true' when inserts are done in hashkey
 * order.
 */
export function _hash_doinsert(rel: RelationData, itup: IndexTupleData, heapRel: RelationData, sorted: boolean): void {
  let buf: Buffer = 0;
  let bucket_buf: Buffer = 0;
  let metabuf: Buffer = 0;
  let metap: HashMetaPageData = null;
  let usedmetap = [null] as Arr<HashMetaPageData>;
  let metapage: Ptr = null;
  let page: Ptr = null;
  let pageopaque: HashPageOpaqueData = null;
  let itemsz: number = 0;
  let do_expand: boolean = false;
  let hashkey: number = 0;
  let bucket: Bucket = 0;
  let itup_off: OffsetNumber = 0;
  let recptr: XLogRecPtr = 0;
  buf = InvalidBuffer;
  usedmetap[0] = null;
  // Get the hash key for the item (it's stored in the index tuple itself).
  hashkey = _hash_get_indextuple_hashkey(itup);
  // compute item size too
  itemsz = IndexTupleSize(itup);
  itemsz = alignDown(itemsz + 7, 8);
  restart_insert$again: for (;;) {
    // be safe, PageAddItem will do this but we
    // need to be consistent
    // Read the metapage.  We don't lock it yet; HashMaxItemSize() will
    // examine pd_pagesize_version, but that can't change so we can examine it
    // without a lock.
    metabuf = _hash_getbuf(rel, HASH_METAPAGE, HASH_NOLOCK, LH_META_PAGE);
    metapage = BufferGetPage(metabuf);
    // Check whether the item can fit on a hash page at all. (Eventually, we
    // ought to try to apply TOAST methods if not.)  Note that at this point,
    // itemsz doesn't include the ItemId.
    //
    // XXX this is useless code if we are only storing hash keys.
    if (itemsz > alignDown(PageGetPageSize(metapage) - 24 /* pd_linp */ - ItemIdData.$size - 16, 8)) {
      throw ereport(21, $c, 83, '_hash_doinsert')(errcode(261), errmsg("index row size %zu exceeds hash maximum %zu", itemsz, alignDown(PageGetPageSize(metapage) - 24 /* pd_linp */ - ItemIdData.$size - 16, 8)), errhint("Values larger than a buffer page cannot be indexed."));
    }
    // Lock the primary bucket page for the target bucket.
    buf = _hash_getbucketbuf_from_hashkey(rel, hashkey, HASH_WRITE, usedmetap);
    CheckForSerializableConflictIn(rel, null, BufferGetBlockNumber(buf));
    // remember the primary bucket buffer to release the pin on it at end.
    bucket_buf = buf;
    page = BufferGetPage(buf);
    pageopaque = HashPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    bucket = pageopaque.hasho_bucket;
    // If this bucket is in the process of being split, try to finish the
    // split before inserting, because that might create room for the
    // insertion to proceed without allocating an additional overflow page.
    // It's only interesting to finish the split if we're trying to insert
    // into the bucket from which we're removing tuples (the "old" bucket),
    // not if we're trying to insert into the bucket into which tuples are
    // being moved (the "new" bucket).
    if ((pageopaque.hasho_flag & 32) !== 0 && IsBufferCleanupOK(buf)) {
      // release the lock on bucket buffer, before completing the split.
      LockBuffer(buf, BUFFER_LOCK_UNLOCK);
      _hash_finish_split(rel, metabuf, buf, bucket, usedmetap[0].hashm_maxbucket, usedmetap[0].hashm_highmask, usedmetap[0].hashm_lowmask);
      // release the pin on old and meta buffer.  retry for insert.
      _hash_dropbuf(rel, buf);
      _hash_dropbuf(rel, metabuf);
      continue restart_insert$again;
    }
    // Do the insertion
    while (PageGetFreeSpace(page) < itemsz) {
      let nextblkno: BlockNumber = 0;
      // Check if current page has any DEAD tuples. If yes, delete these
      // tuples and see if we can get a space for the new item to be
      // inserted before moving to the next page in the bucket chain.
      if ((pageopaque.hasho_flag & 128) !== 0) {
        if (IsBufferCleanupOK(buf)) {
          _hash_vacuum_one_page(rel, heapRel, metabuf, buf);
          if (PageGetFreeSpace(page) >= itemsz) {
            break;
          }
          // OK, now we have enough space
        }
      }
      // no space on this page; check for an overflow page
      nextblkno = pageopaque.hasho_nextblkno;
      if (BlockNumberIsValid(nextblkno)) {
        // ovfl page exists; go get it.  if it doesn't have room, we'll
        // find out next pass through the loop test above.  we always
        // release both the lock and pin if this is an overflow page, but
        // only the lock if this is the primary bucket page, since the pin
        // on the primary bucket must be retained throughout the scan.
        if (buf !== bucket_buf) {
          _hash_relbuf(rel, buf);
        } else {
          LockBuffer(buf, BUFFER_LOCK_UNLOCK);
        }
        buf = _hash_getbuf(rel, nextblkno, HASH_WRITE, LH_OVERFLOW_PAGE);
        page = BufferGetPage(buf);
      } else {
        // we're at the end of the bucket chain and we haven't found a
        // page with enough room.  allocate a new overflow page.
        // release our write lock without modifying buffer
        LockBuffer(buf, BUFFER_LOCK_UNLOCK);
        // chain to a new overflow page
        buf = _hash_addovflpage(rel, metabuf, buf, buf === bucket_buf);
        page = BufferGetPage(buf);
        // should fit now, given test above
      }
      pageopaque = HashPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    }
    // Write-lock the metapage so we can increment the tuple count. After
    // incrementing it, check to see if it's time for a split.
    LockBuffer(metabuf, BUFFER_LOCK_EXCLUSIVE);
    // Do the update.  No ereport(ERROR) until changes are logged
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    // found page with enough space, so add the item here
    itup_off = _hash_pgaddtup(rel, buf, itemsz, itup, sorted);
    MarkBufferDirty(buf);
    // metapage operations
    metap = HashMetaPageData.of(PageGetContents(metapage));
    metap.hashm_ntuples += 1;
    // Make sure this stays in sync with _hash_expandtable()
    do_expand = metap.hashm_ntuples > metap.hashm_ffactor * ((metap.hashm_maxbucket + 1) >>> 0);
    MarkBufferDirty(metabuf);
    // XLOG stuff
    if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
      const xlrec = xl_hash_insert.alloc();
      xlrec.offnum = itup_off;
      XLogBeginInsert();
      XLogRegisterData(xlrec, SizeOfHashInsert);
      XLogRegisterBuffer(1, metabuf, REGBUF_STANDARD);
      XLogRegisterBuffer(0, buf, REGBUF_STANDARD);
      XLogRegisterBufData(0, itup, IndexTupleSize(itup) >>> 0);
      recptr = XLogInsert(RM_HASH_ID, XLOG_HASH_INSERT);
    } else {
      recptr = XLogGetFakeLSN(rel);
    }
    PageSetLSN(BufferGetPage(buf), recptr);
    PageSetLSN(BufferGetPage(metabuf), recptr);
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
    // drop lock on metapage, but keep pin
    LockBuffer(metabuf, BUFFER_LOCK_UNLOCK);
    // Release the modified page and ensure to release the pin on primary
    // page.
    _hash_relbuf(rel, buf);
    if (buf !== bucket_buf) {
      _hash_dropbuf(rel, bucket_buf);
    }
    // Attempt to split if a split is needed
    if (do_expand) {
      _hash_expandtable(rel, metabuf);
    }
    // Finally drop our pin on the metapage
    _hash_dropbuf(rel, metabuf);
    break;
  }
}

/**
 * _hash_pgaddtup() -- add a tuple to a particular page in the index.
 *
 * This routine adds the tuple to the page as requested; it does not write out
 * the page.  It is an error to call this function without pin and write lock
 * on the target buffer.
 *
 * Returns the offset number at which the tuple was inserted.  This function
 * is responsible for preserving the condition that tuples in a hash index
 * page are sorted by hashkey value, however, if the caller is certain that
 * the hashkey for the tuple being added is >= the hashkeys of all existing
 * tuples on the page, then the 'appendtup' flag may be passed as true.  This
 * saves from having to binary search for the correct location to insert the
 * tuple.
 */
export function _hash_pgaddtup(rel: RelationData, buf: Buffer, itemsize: number, itup: IndexTupleData, appendtup: boolean): OffsetNumber {
  let itup_off: OffsetNumber = 0;
  let page: Ptr = null;
  _hash_checkpage(rel, buf, LH_BUCKET_PAGE | LH_OVERFLOW_PAGE);
  page = BufferGetPage(buf);
  // Find where to insert the tuple (preserving page's hashkey ordering). If
  // 'appendtup' is true then we just insert it at the end.
  if (appendtup) {
    itup_off = PageGetMaxOffsetNumber(page) + 1 & 0xffff;
  } else {
    const hashkey: number = _hash_get_indextuple_hashkey(itup);
    itup_off = _hash_binsearch(page, hashkey);
  }
  if (PageAddItemExtended(page, itup, itemsize, itup_off, 0) === InvalidOffsetNumber) {
    throw elog(21, $c, 316, '_hash_pgaddtup')("failed to add index item to \"%s\"", rel.rd_rel.relname.data);
  }
  return itup_off;
}

/**
 * _hash_pgaddmultitup() -- add a tuple vector to a particular page in the
 *              index.
 *
 * This routine has same requirements for locking and tuple ordering as
 * _hash_pgaddtup().
 *
 * Returns the offset number array at which the tuples were inserted.
 */
export function _hash_pgaddmultitup(rel: RelationData, buf: Buffer, itups: Arr<IndexTupleData>, itup_offsets: Arr<OffsetNumber>, nitups: number): void {
  let itup_off: OffsetNumber = 0;
  let page: Ptr = null;
  let hashkey: number = 0;
  let i: number = 0;
  _hash_checkpage(rel, buf, LH_BUCKET_PAGE | LH_OVERFLOW_PAGE);
  page = BufferGetPage(buf);
  for (i = 0; i < nitups; i++) {
    let itemsize: number = 0;
    itemsize = IndexTupleSize(itups[i]);
    itemsize = alignDown(itemsize + 7, 8);
    // Find where to insert the tuple (preserving page's hashkey ordering)
    hashkey = _hash_get_indextuple_hashkey(itups[i]);
    itup_off = _hash_binsearch(page, hashkey);
    itup_offsets[i] = itup_off;
    if (PageAddItemExtended(page, itups[i], itemsize, itup_off, 0) === InvalidOffsetNumber) {
      throw elog(21, $c, 356, '_hash_pgaddmultitup')("failed to add index item to \"%s\"", rel.rd_rel.relname.data);
    }
  }
}

/**
 * _hash_vacuum_one_page - vacuum just one index page.
 *
 * Try to remove LP_DEAD items from the given page. We must acquire cleanup
 * lock on the page being modified before calling this function.
 */
export function _hash_vacuum_one_page(rel: RelationData, hrel: RelationData, metabuf: Buffer, buf: Buffer): void {
  let ndeletable: number = 0;
  let offnum: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  const page: Ptr = BufferGetPage(buf);
  let pageopaque: HashPageOpaqueData = null;
  let metap: HashMetaPageData = null;
  let recptr: XLogRecPtr = 0;
  // Scan each tuple in page to see if it is marked as LP_DEAD
  maxoff = PageGetMaxOffsetNumber(page);
  const deletable = numbers(Uint16Array, 2048);
  for (offnum = FirstOffsetNumber; offnum <= maxoff; offnum = 1 + offnum & 0xffff) {
    const itemId: ItemIdData = PageGetItemId(page, offnum);
    if ((itemId.lp_flags | 0) === 3) {
      deletable[ndeletable++] = offnum;
    }
  }
  if (ndeletable > 0) {
    let snapshotConflictHorizon: TransactionId = 0;
    snapshotConflictHorizon = index_compute_xid_horizon_for_tuples(rel, hrel, buf, deletable, ndeletable);
    // Write-lock the meta page so that we can decrement tuple count.
    LockBuffer(metabuf, BUFFER_LOCK_EXCLUSIVE);
    // No ereport(ERROR) until changes are logged
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    PageIndexMultiDelete(page, deletable, ndeletable);
    // Mark the page as not containing any LP_DEAD items. This is not
    // certainly true (there might be some that have recently been marked,
    // but weren't included in our target-item list), but it will almost
    // always be true and it doesn't seem worth an additional page scan to
    // check it. Remember that LH_PAGE_HAS_DEAD_TUPLES is only a hint
    // anyway.
    pageopaque = HashPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    pageopaque.hasho_flag &= ~LH_PAGE_HAS_DEAD_TUPLES;
    metap = HashMetaPageData.of(PageGetContents(BufferGetPage(metabuf)));
    metap.hashm_ntuples -= ndeletable;
    MarkBufferDirty(buf);
    MarkBufferDirty(metabuf);
    // XLOG stuff
    if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
      const xlrec = xl_hash_vacuum_one_page.alloc();
      xlrec.isCatalogRel = (wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (hrel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || hrel.rd_createSubid === 0 && hrel.rd_firstRelfilelocatorSubid === 0)) && (IsCatalogRelation(hrel) || (hrel.rd_options !== null && (hrel.rd_rel.relkind === 114 /* 'r' */ || hrel.rd_rel.relkind === 109 /* 'm' */) ? +StdRdOptions.of(hrel.rd_options).user_catalog_table : 0) !== 0);
      xlrec.snapshotConflictHorizon = snapshotConflictHorizon;
      xlrec.ntuples = ndeletable & 0xffff;
      XLogBeginInsert();
      XLogRegisterBuffer(0, buf, REGBUF_STANDARD);
      XLogRegisterData(xlrec, SizeOfHashVacuumOnePage);
      // We need the target-offsets array whether or not we store the
      // whole buffer, to allow us to find the snapshotConflictHorizon
      // on a standby server.
      XLogRegisterData(typed(deletable, "u16"), ndeletable * 2 >>> 0);
      XLogRegisterBuffer(1, metabuf, REGBUF_STANDARD);
      recptr = XLogInsert(RM_HASH_ID, XLOG_HASH_VACUUM_ONE_PAGE);
    } else {
      recptr = XLogGetFakeLSN(rel);
    }
    PageSetLSN(BufferGetPage(buf), recptr);
    PageSetLSN(BufferGetPage(metabuf), recptr);
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
    // Releasing write lock on meta page as we have updated the tuple
    // count.
    LockBuffer(metabuf, BUFFER_LOCK_UNLOCK);
  }
}

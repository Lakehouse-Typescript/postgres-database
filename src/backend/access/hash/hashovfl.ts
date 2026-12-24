// hashovfl.c
//   Overflow page management code for the Postgres hash access method
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/hash/hashovfl.c
//
// NOTES
//   Overflow pages look like ordinary relation pages.
import { CopyIndexTuple } from '../common/indextuple.ts';
import { _hash_pgaddmultitup } from './hashinsert.ts';
import { _hash_getbuf, _hash_getbuf_with_strategy, _hash_getinitbuf, _hash_getnewbuf, _hash_pageinit, _hash_relbuf } from './hashpage.ts';
import { _hash_checkpage, _hash_get_totalbuckets } from './hashutil.ts';
import { wal_level } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogEnsureRecordSpace, XLogGetFakeLSN, XLogInsert, XLogRegisterBufData, XLogRegisterBuffer, XLogRegisterData } from '../transam/xloginsert.ts';
import { BufferGetBlockNumber, MarkBufferDirty } from '../../storage/buffer/bufmgr.ts';
import { PageGetFreeSpaceForMultipleTuples, PageIndexMultiDelete } from '../../storage/page/bufpage.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { ALL_SET, BITS_PER_MAP, HASHO_PAGE_ID, HASH_MAX_BITMAPS, HASH_METAPAGE, HASH_READ, HASH_WRITE, HashMetaPageData, HashPageOpaqueData, InvalidBucket, LH_BITMAP_PAGE, LH_BUCKET_PAGE, LH_META_PAGE, LH_OVERFLOW_PAGE, LH_UNUSED_PAGE } from '../../../include/access/hash.ts';
import { HASH_XLOG_FREE_OVFL_BUFS, SizeOfHashAddOvflPage, SizeOfHashMovePageContents, SizeOfHashSqueezePage, XLOG_HASH_ADD_OVFL_PAGE, XLOG_HASH_MOVE_PAGE_CONTENTS, XLOG_HASH_SQUEEZE_PAGE, xl_hash_add_ovfl_page, xl_hash_move_page_contents, xl_hash_squeeze_page } from '../../../include/access/hash_xlog.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { RM_HASH_ID } from '../../../include/access/rmgr.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { REGBUF_NO_CHANGE, REGBUF_NO_IMAGE, REGBUF_STANDARD, REGBUF_WILL_INIT } from '../../../include/access/xloginsert.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BlockNumberIsValid } from '../../../include/storage/block.inline.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BUFFER_LOCK_EXCLUSIVE, BUFFER_LOCK_UNLOCK } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferGetPageSize, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetContents, PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { FirstOffsetNumber } from '../../../include/storage/off.ts';
import { Arr, Ptr, alignDown, arrAt, bytesOf, fillAs, newArray, numbers, refAt, scalarBox, typed } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { BufferAccessStrategyData } from '../../storage/buffer/freelist.ts';
import type { Bucket } from '../../../include/access/hash.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'hashovfl.c';

/**
 * Convert overflow page bit number (its index in the free-page bitmaps)
 * to block number within the index.
 */
export function bitno_to_blkno(metap: HashMetaPageData, ovflbitnum: number): BlockNumber {
  const splitnum: number = metap.hashm_ovflpoint;
  let i: number = 0;
  // Convert zero-based bitnumber to 1-based page number
  ovflbitnum = (ovflbitnum + 1) >>> 0;
  // Determine the split number for this page (must be >= 1)
  for (i = 1; i < splitnum && ovflbitnum > metap.hashm_spares$at(i); i++) {
  }
  // loop
  // Convert to absolute page number by adding the number of bucket pages
  // that exist before this split point.
  return (_hash_get_totalbuckets(i) + ovflbitnum) >>> 0;
}

/**
 * _hash_ovflblkno_to_bitno
 *
 * Convert overflow page block number to bit number for free-page bitmap.
 */
export function _hash_ovflblkno_to_bitno(metap: HashMetaPageData, ovflblkno: BlockNumber): number {
  const splitnum: number = metap.hashm_ovflpoint;
  let i: number = 0;
  let bitnum: number = 0;
  // Determine the split number containing this page
  for (i = 1; i <= splitnum; i++) {
    if (ovflblkno <= _hash_get_totalbuckets(i)) {
      break;
    }
    // oops
    bitnum = (ovflblkno - _hash_get_totalbuckets(i)) >>> 0;
    // bitnum has to be greater than number of overflow page added in
    // previous split point. The overflow page at this splitnum (i) if any
    // should start from (_hash_get_totalbuckets(i) +
    // metap->hashm_spares[i - 1] + 1).
    if (bitnum > metap.hashm_spares$at((i - 1) >>> 0) && bitnum <= metap.hashm_spares$at(i)) {
      return (bitnum - 1) >>> 0; // -1 to convert 1-based to 0-based
    }
  }
  throw ereport(21, $c, 86, '_hash_ovflblkno_to_bitno')(errcode(50856066), errmsg("invalid overflow block number %u", ovflblkno));
  return 0; // keep compiler quiet
}

/**
 * _hash_addovflpage
 *
 * Add an overflow page to the bucket whose last page is pointed to by 'buf'.
 *
 * On entry, the caller must hold a pin but no lock on 'buf'.  The pin is
 * dropped before exiting (we assume the caller is not interested in 'buf'
 * anymore) if not asked to retain.  The pin will be retained only for the
 * primary bucket.  The returned overflow page will be pinned and
 * write-locked; it is guaranteed to be empty.
 *
 * The caller must hold a pin, but no lock, on the metapage buffer.
 * That buffer is returned in the same state.
 *
 * NB: since this could be executed concurrently by multiple processes,
 * one should not assume that the returned overflow page will be the
 * immediate successor of the originally passed 'buf'.  Additional overflow
 * pages might have been added to the bucket chain in between.
 */
export function _hash_addovflpage(rel: RelationData, metabuf: Buffer, buf: Buffer, retain_pin: boolean): Buffer {
  let ovflbuf: Buffer = 0;
  let page: Ptr = null;
  let ovflpage: Ptr = null;
  let pageopaque: HashPageOpaqueData = null;
  let ovflopaque: HashPageOpaqueData = null;
  let metap: HashMetaPageData = null;
  let mapbuf: Buffer = 0;
  let newmapbuf: Buffer = 0;
  let blkno: BlockNumber = 0;
  let orig_firstfree: number = 0;
  let splitnum: number = 0;
  let freep: Arr<number> = null;
  let max_ovflpg: number = 0;
  let bit: number = 0;
  let bitmap_page_bit = scalarBox("u32", 0);
  let first_page: number = 0;
  let last_bit: number = 0;
  let last_page: number = 0;
  let i: number = 0;
  let j: number = 0;
  let page_found: boolean = false;
  let recptr: XLogRecPtr = 0;
  found: {
    mapbuf = InvalidBuffer;
    newmapbuf = InvalidBuffer;
    freep = null;
    page_found = false;
    // Write-lock the tail page.  Here, we need to maintain locking order such
    // that, first acquire the lock on tail page of bucket, then on meta page
    // to find and lock the bitmap page and if it is found, then lock on meta
    // page is released, then finally acquire the lock on new overflow buffer.
    // We need this locking order to avoid deadlock with backends that are
    // doing inserts.
    //
    // Note: We could have avoided locking many buffers here if we made two
    // WAL records for acquiring an overflow page (one to allocate an overflow
    // page and another to add it to overflow bucket chain).  However, doing
    // so can leak an overflow page, if the system crashes after allocation.
    // Needless to say, it is better to have a single record from a
    // performance point of view as well.
    LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
    // probably redundant...
    _hash_checkpage(rel, buf, LH_BUCKET_PAGE | LH_OVERFLOW_PAGE);
    // loop to find current tail page, in case someone else inserted too
    for (;;) {
      let nextblkno: BlockNumber = 0;
      page = BufferGetPage(buf);
      pageopaque = HashPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
      nextblkno = pageopaque.hasho_nextblkno;
      if (!BlockNumberIsValid(nextblkno)) {
        break;
      }
      // we assume we do not need to write the unmodified page
      if (retain_pin) {
        // pin will be retained only for the primary bucket page
        LockBuffer(buf, BUFFER_LOCK_UNLOCK);
      } else {
        _hash_relbuf(rel, buf);
      }
      retain_pin = false;
      buf = _hash_getbuf(rel, nextblkno, HASH_WRITE, LH_OVERFLOW_PAGE);
    }
    // Get exclusive lock on the meta page
    LockBuffer(metabuf, BUFFER_LOCK_EXCLUSIVE);
    _hash_checkpage(rel, metabuf, LH_META_PAGE);
    metap = HashMetaPageData.of(PageGetContents(BufferGetPage(metabuf)));
    // start search at hashm_firstfree
    orig_firstfree = metap.hashm_firstfree;
    first_page = orig_firstfree >>> metap.hashm_bmshift;
    bit = (orig_firstfree & (metap.hashm_bmsize << 3) - 1 >>> 0) >>> 0;
    i = first_page;
    j = (bit / BITS_PER_MAP) >>> 0;
    bit = (bit & 4294967264) >>> 0;
    // outer loop iterates once per bitmap page
    for (;;) {
      let mapblkno: BlockNumber = 0;
      let mappage: Ptr = null;
      let last_inpage: number = 0;
      // want to end search with the last existing overflow page
      splitnum = metap.hashm_ovflpoint;
      max_ovflpg = (metap.hashm_spares$at(splitnum) - 1) >>> 0;
      last_page = max_ovflpg >>> metap.hashm_bmshift;
      last_bit = (max_ovflpg & (metap.hashm_bmsize << 3) - 1 >>> 0) >>> 0;
      if (i > last_page) {
        break;
      }
      mapblkno = metap.hashm_mapp$at(i);
      if (i === last_page) {
        last_inpage = last_bit;
      } else {
        last_inpage = (metap.hashm_bmsize << 3) - 1 >>> 0;
      }
      // Release exclusive lock on metapage while reading bitmap page
      LockBuffer(metabuf, BUFFER_LOCK_UNLOCK);
      mapbuf = _hash_getbuf(rel, mapblkno, HASH_WRITE, LH_BITMAP_PAGE);
      mappage = BufferGetPage(mapbuf);
      freep = arrAt(PageGetContents(mappage), "u32");
      for (; bit <= last_inpage; j = (j + 1) >>> 0, bit = (bit + BITS_PER_MAP) >>> 0) {
        if (freep[j] !== ALL_SET) {
          page_found = true;
          // Reacquire exclusive lock on the meta page
          LockBuffer(metabuf, BUFFER_LOCK_EXCLUSIVE);
          // convert bit to bit number within page
          bit = (bit + _hash_firstfreebit(freep[j])) >>> 0;
          bitmap_page_bit[0] = bit;
          // convert bit to absolute bit number
          bit = (bit + ((i << metap.hashm_bmshift) >>> 0)) >>> 0;
          // Calculate address of the recycled overflow page
          blkno = bitno_to_blkno(metap, bit);
          // Fetch and init the recycled page
          ovflbuf = _hash_getinitbuf(rel, blkno);
          break found;
        }
      }
      // No free space here, try to advance to next map page
      _hash_relbuf(rel, mapbuf);
      mapbuf = InvalidBuffer;
      i = (i + 1) >>> 0;
      j = 0; // scan from start of next map page
      bit = 0;
      // Reacquire exclusive lock on the meta page
      LockBuffer(metabuf, BUFFER_LOCK_EXCLUSIVE);
    }
    // No free pages --- have to extend the relation to add an overflow page.
    // First, check to see if we have to add a new bitmap page too.
    if (last_bit === (metap.hashm_bmsize << 3) - 1 >>> 0) {
      // We create the new bitmap page with all pages marked "in use".
      // Actually two pages in the new bitmap's range will exist
      // immediately: the bitmap page itself, and the following page which
      // is the one we return to the caller.  Both of these are correctly
      // marked "in use".  Subsequent pages do not exist yet, but it is
      // convenient to pre-mark them as "in use" too.
      bit = metap.hashm_spares$at(splitnum);
      // metapage already has a write lock
      if (metap.hashm_nmaps >= HASH_MAX_BITMAPS) {
        throw ereport(21, $c, 283, '_hash_addovflpage')(errcode(261), errmsg("out of overflow pages in hash index \"%s\"", rel.rd_rel.relname.data));
      }
      newmapbuf = _hash_getnewbuf(rel, bitno_to_blkno(metap, bit), MAIN_FORKNUM);
    }
    // Nothing to do here; since the page will be past the last used page,
    // we know its bitmap bit was preinitialized to "in use".
    // Calculate address of the new overflow page
    bit = BufferIsValid(newmapbuf) ? (metap.hashm_spares$at(splitnum) + 1) >>> 0 : metap.hashm_spares$at(splitnum);
    blkno = bitno_to_blkno(metap, bit);
    // Fetch the page with _hash_getnewbuf to ensure smgr's idea of the
    // relation length stays in sync with ours.  XXX It's annoying to do this
    // with metapage write lock held; would be better to use a lock that
    // doesn't block incoming searches.
    //
    // It is okay to hold two buffer locks here (one on tail page of bucket
    // and other on new overflow page) since there cannot be anyone else
    // contending for access to ovflbuf.
    ovflbuf = _hash_getnewbuf(rel, blkno, MAIN_FORKNUM);
  }
  // Do the update.  No ereport(ERROR) until changes are logged. We want to
  // log the changes for bitmap page and overflow page together to avoid
  // loss of pages in case the new page is added.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  if (page_found) {
    // mark page "in use" in the bitmap
    freep[(bitmap_page_bit[0] / 32) >>> 0] = (freep[(bitmap_page_bit[0] / 32) >>> 0] | 1 << bitmap_page_bit[0] % 32 >>> 0) >>> 0;
    MarkBufferDirty(mapbuf);
  } else {
    // update the count to indicate new overflow page is added
    metap.hashm_spares$put(splitnum, (metap.hashm_spares$at(splitnum) + 1) >>> 0);
    if (BufferIsValid(newmapbuf)) {
      _hash_initbitmapbuffer(newmapbuf, metap.hashm_bmsize, false);
      MarkBufferDirty(newmapbuf);
      // add the new bitmap page to the metapage's list of bitmaps
      metap.hashm_mapp$put(metap.hashm_nmaps, BufferGetBlockNumber(newmapbuf));
      metap.hashm_nmaps = (metap.hashm_nmaps + 1) >>> 0;
      metap.hashm_spares$put(splitnum, (metap.hashm_spares$at(splitnum) + 1) >>> 0);
    }
    MarkBufferDirty(metabuf);
    // for new overflow page, we don't need to explicitly set the bit in
    // bitmap page, as by default that will be set to "in use".
  }
  // Adjust hashm_firstfree to avoid redundant searches.  But don't risk
  // changing it if someone moved it while we were searching bitmap pages.
  if (metap.hashm_firstfree === orig_firstfree) {
    metap.hashm_firstfree = (bit + 1) >>> 0;
    MarkBufferDirty(metabuf);
  }
  // initialize new overflow page
  ovflpage = BufferGetPage(ovflbuf);
  ovflopaque = HashPageOpaqueData.of((PageValidateSpecialPointer(ovflpage), ovflpage.$add(PageHeaderData.of(ovflpage).pd_special)));
  ovflopaque.hasho_prevblkno = BufferGetBlockNumber(buf);
  ovflopaque.hasho_nextblkno = InvalidBlockNumber;
  ovflopaque.hasho_bucket = pageopaque.hasho_bucket;
  ovflopaque.hasho_flag = LH_OVERFLOW_PAGE;
  ovflopaque.hasho_page_id = HASHO_PAGE_ID;
  MarkBufferDirty(ovflbuf);
  // logically chain overflow page to previous page
  pageopaque.hasho_nextblkno = BufferGetBlockNumber(ovflbuf);
  MarkBufferDirty(buf);
  // XLOG stuff
  if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
    const xlrec = xl_hash_add_ovfl_page.alloc();
    xlrec.bmpage_found = page_found;
    xlrec.bmsize = metap.hashm_bmsize;
    XLogBeginInsert();
    XLogRegisterData(xlrec, SizeOfHashAddOvflPage);
    XLogRegisterBuffer(0, ovflbuf, REGBUF_WILL_INIT);
    XLogRegisterBufData(0, refAt(pageopaque, 8, "u32"), 4);
    XLogRegisterBuffer(1, buf, REGBUF_STANDARD);
    if (BufferIsValid(mapbuf)) {
      XLogRegisterBuffer(2, mapbuf, REGBUF_STANDARD);
      XLogRegisterBufData(2, typed(bitmap_page_bit, "u32"), 4);
    }
    if (BufferIsValid(newmapbuf)) {
      XLogRegisterBuffer(3, newmapbuf, REGBUF_WILL_INIT);
    }
    XLogRegisterBuffer(4, metabuf, REGBUF_STANDARD);
    XLogRegisterBufData(4, refAt(metap, 40, "u32"), 4);
    recptr = XLogInsert(RM_HASH_ID, XLOG_HASH_ADD_OVFL_PAGE);
  } else {
    recptr = XLogGetFakeLSN(rel);
  }
  PageSetLSN(BufferGetPage(ovflbuf), recptr);
  PageSetLSN(BufferGetPage(buf), recptr);
  if (BufferIsValid(mapbuf)) {
    PageSetLSN(BufferGetPage(mapbuf), recptr);
  }
  if (BufferIsValid(newmapbuf)) {
    PageSetLSN(BufferGetPage(newmapbuf), recptr);
  }
  PageSetLSN(BufferGetPage(metabuf), recptr);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  if (retain_pin) {
    LockBuffer(buf, BUFFER_LOCK_UNLOCK);
  } else {
    _hash_relbuf(rel, buf);
  }
  if (BufferIsValid(mapbuf)) {
    _hash_relbuf(rel, mapbuf);
  }
  LockBuffer(metabuf, BUFFER_LOCK_UNLOCK);
  if (BufferIsValid(newmapbuf)) {
    _hash_relbuf(rel, newmapbuf);
  }
  return ovflbuf;
}

/**
 * _hash_firstfreebit()
 *
 * Return the number of the first bit that is not set in the word 'map'.
 */
export function _hash_firstfreebit(map: number): number {
  let i: number = 0;
  let mask: number = 0;
  mask = 0x1;
  for (i = 0; i < BITS_PER_MAP; i++) {
    if ((mask & map) >>> 0 === 0) {
      return i;
    }
    mask = (mask << 1) >>> 0;
  }
  throw elog(21, $c, 463, '_hash_firstfreebit')("firstfreebit found no free bit");
  return 0; // keep compiler quiet
}

/**
 * _hash_freeovflpage() -
 *
 * Remove this overflow page from its bucket's chain, and mark the page as
 * free.  On entry, ovflbuf is write-locked; it is released before exiting.
 *
 * Add the tuples (itups) to wbuf in this function.  We could do that in the
 * caller as well, but the advantage of doing it here is we can easily write
 * the WAL for XLOG_HASH_SQUEEZE_PAGE operation.  Addition of tuples and
 * removal of overflow page has to done as an atomic operation, otherwise
 * during replay on standby users might find duplicate records.
 *
 * Since this function is invoked in VACUUM, we provide an access strategy
 * parameter that controls fetches of the bucket pages.
 *
 * Returns the block number of the page that followed the given page
 * in the bucket, or InvalidBlockNumber if no following page.
 *
 * NB: caller must not hold lock on metapage, nor on page, that's next to
 * ovflbuf in the bucket chain.  We don't acquire the lock on page that's
 * prior to ovflbuf in chain if it is same as wbuf because the caller already
 * has a lock on same.
 */
export function _hash_freeovflpage(rel: RelationData, bucketbuf: Buffer, ovflbuf: Buffer, wbuf: Buffer, itups: Arr<IndexTupleData>, itup_offsets: Arr<OffsetNumber>, tups_size: Arr<number>, nitups: number, bstrategy: BufferAccessStrategyData): BlockNumber {
  let metap: HashMetaPageData = null;
  let metabuf: Buffer = 0;
  let mapbuf: Buffer = 0;
  let ovflblkno: BlockNumber = 0;
  let prevblkno: BlockNumber = 0;
  let blkno: BlockNumber = 0;
  let nextblkno: BlockNumber = 0;
  let writeblkno: BlockNumber = 0;
  let ovflopaque: HashPageOpaqueData = null;
  let ovflpage: Ptr = null;
  let mappage: Ptr = null;
  let freep: Arr<number> = null;
  let ovflbitno: number = 0;
  let bitmappage: number = 0;
  const bitmapbit = scalarBox("i32", 0);
  let bucket: Bucket = 0;
  let prevbuf: Buffer = InvalidBuffer;
  let nextbuf: Buffer = InvalidBuffer;
  let update_metap: boolean = false;
  let mod_wbuf: boolean = false;
  let is_prim_bucket_same_wrt: boolean = false;
  let is_prev_bucket_same_wrt: boolean = false;
  let recptr: XLogRecPtr = 0;
  // Get information from the doomed page
  _hash_checkpage(rel, ovflbuf, LH_OVERFLOW_PAGE);
  ovflblkno = BufferGetBlockNumber(ovflbuf);
  ovflpage = BufferGetPage(ovflbuf);
  ovflopaque = HashPageOpaqueData.of((PageValidateSpecialPointer(ovflpage), ovflpage.$add(PageHeaderData.of(ovflpage).pd_special)));
  nextblkno = ovflopaque.hasho_nextblkno;
  prevblkno = ovflopaque.hasho_prevblkno;
  writeblkno = BufferGetBlockNumber(wbuf);
  bucket = ovflopaque.hasho_bucket;
  // Fix up the bucket chain.  this is a doubly-linked list, so we must fix
  // up the bucket chain members behind and ahead of the overflow page being
  // deleted.  Concurrency issues are avoided by using lock chaining as
  // described atop hashbucketcleanup.
  if (BlockNumberIsValid(prevblkno)) {
    if (prevblkno === writeblkno) {
      prevbuf = wbuf;
    } else {
      prevbuf = _hash_getbuf_with_strategy(rel, prevblkno, HASH_WRITE, LH_BUCKET_PAGE | LH_OVERFLOW_PAGE, bstrategy);
    }
  }
  if (BlockNumberIsValid(nextblkno)) {
    nextbuf = _hash_getbuf_with_strategy(rel, nextblkno, HASH_WRITE, LH_OVERFLOW_PAGE, bstrategy);
  }
  // Note: bstrategy is intentionally not used for metapage and bitmap
  // Read the metapage so we can determine which bitmap page to use
  metabuf = _hash_getbuf(rel, HASH_METAPAGE, HASH_READ, LH_META_PAGE);
  metap = HashMetaPageData.of(PageGetContents(BufferGetPage(metabuf)));
  // Identify which bit to set
  ovflbitno = _hash_ovflblkno_to_bitno(metap, ovflblkno);
  bitmappage = ovflbitno >>> metap.hashm_bmshift | 0;
  bitmapbit[0] = (ovflbitno & (metap.hashm_bmsize << 3) - 1 >>> 0) >>> 0 | 0;
  if (bitmappage >>> 0 >= metap.hashm_nmaps) {
    throw elog(21, $c, 568, '_hash_freeovflpage')("invalid overflow bit number %u", ovflbitno);
  }
  blkno = metap.hashm_mapp$at(bitmappage);
  // Release metapage lock while we access the bitmap page
  LockBuffer(metabuf, BUFFER_LOCK_UNLOCK);
  // read the bitmap page to clear the bitmap bit
  mapbuf = _hash_getbuf(rel, blkno, HASH_WRITE, LH_BITMAP_PAGE);
  mappage = BufferGetPage(mapbuf);
  freep = arrAt(PageGetContents(mappage), "u32");
  // Get write-lock on metapage to update firstfree
  LockBuffer(metabuf, BUFFER_LOCK_EXCLUSIVE);
  // This operation needs to log multiple tuples, prepare WAL for that
  if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
    XLogEnsureRecordSpace(HASH_XLOG_FREE_OVFL_BUFS, 4 + nitups);
  }
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // we have to insert tuples on the "write" page, being careful to preserve
  // hashkey ordering.  (If we insert many tuples into the same "write" page
  // it would be worth qsort'ing them).
  if (nitups > 0) {
    _hash_pgaddmultitup(rel, wbuf, itups, itup_offsets, nitups);
    MarkBufferDirty(wbuf);
  }
  // Reinitialize the freed overflow page.  Just zeroing the page won't
  // work, because WAL replay routines expect pages to be initialized. See
  // explanation of RBM_NORMAL mode atop XLogReadBufferExtended.  We are
  // careful to make the special space valid here so that tools like
  // pageinspect won't get confused.
  _hash_pageinit(ovflpage, BufferGetPageSize(ovflbuf));
  ovflopaque = HashPageOpaqueData.of((PageValidateSpecialPointer(ovflpage), ovflpage.$add(PageHeaderData.of(ovflpage).pd_special)));
  ovflopaque.hasho_prevblkno = InvalidBlockNumber;
  ovflopaque.hasho_nextblkno = InvalidBlockNumber;
  ovflopaque.hasho_bucket = InvalidBucket;
  ovflopaque.hasho_flag = LH_UNUSED_PAGE;
  ovflopaque.hasho_page_id = HASHO_PAGE_ID;
  MarkBufferDirty(ovflbuf);
  if (BufferIsValid(prevbuf)) {
    const prevpage: Ptr = BufferGetPage(prevbuf);
    const prevopaque: HashPageOpaqueData = HashPageOpaqueData.of((PageValidateSpecialPointer(prevpage), prevpage.$add(PageHeaderData.of(prevpage).pd_special)));
    prevopaque.hasho_nextblkno = nextblkno;
    MarkBufferDirty(prevbuf);
  }
  if (BufferIsValid(nextbuf)) {
    const nextpage: Ptr = BufferGetPage(nextbuf);
    const nextopaque: HashPageOpaqueData = HashPageOpaqueData.of((PageValidateSpecialPointer(nextpage), nextpage.$add(PageHeaderData.of(nextpage).pd_special)));
    nextopaque.hasho_prevblkno = prevblkno;
    MarkBufferDirty(nextbuf);
  }
  // Clear the bitmap bit to indicate that this overflow page is free
  freep[Math.trunc(bitmapbit[0] / 32)] = (freep[Math.trunc(bitmapbit[0] / 32)] & ~(1 << bitmapbit[0] % 32) >>> 0) >>> 0;
  MarkBufferDirty(mapbuf);
  // if this is now the first free page, update hashm_firstfree
  if (ovflbitno < metap.hashm_firstfree) {
    metap.hashm_firstfree = ovflbitno;
    update_metap = true;
    MarkBufferDirty(metabuf);
  }
  // Determine which pages are modified
  is_prim_bucket_same_wrt = wbuf === bucketbuf;
  is_prev_bucket_same_wrt = wbuf === prevbuf;
  mod_wbuf = nitups > 0 || is_prev_bucket_same_wrt;
  // XLOG stuff
  if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
    const xlrec = xl_hash_squeeze_page.alloc();
    xlrec.prevblkno = prevblkno;
    xlrec.nextblkno = nextblkno;
    xlrec.ntups = nitups;
    xlrec.is_prim_bucket_same_wrt = is_prim_bucket_same_wrt;
    xlrec.is_prev_bucket_same_wrt = is_prev_bucket_same_wrt;
    XLogBeginInsert();
    XLogRegisterData(xlrec, SizeOfHashSqueezePage);
    // bucket buffer was not changed, but still needs to be registered to
    // ensure that we can acquire a cleanup lock on it during replay.
    if (!is_prim_bucket_same_wrt) {
      const flags: number = REGBUF_STANDARD | REGBUF_NO_IMAGE | REGBUF_NO_CHANGE;
      XLogRegisterBuffer(0, bucketbuf, flags);
    }
    if (nitups > 0) {
      XLogRegisterBuffer(1, wbuf, REGBUF_STANDARD);
      XLogRegisterBufData(1, typed(itup_offsets, "u16"), nitups * 2 >>> 0);
      for (let i: number = 0; i < nitups; i++) {
        XLogRegisterBufData(1, itups[i], tups_size[i] >>> 0);
      }
    } else if (is_prim_bucket_same_wrt || is_prev_bucket_same_wrt) {
      let wbuf_flags: number = 0;
      // A write buffer needs to be registered even if no tuples are
      // added to it to ensure that we can acquire a cleanup lock on it
      // if it is the same as primary bucket buffer or update the
      // nextblkno if it is same as the previous bucket buffer.
      wbuf_flags = REGBUF_STANDARD;
      if (!is_prev_bucket_same_wrt) {
        wbuf_flags |= REGBUF_NO_CHANGE;
      } else {
      }
      XLogRegisterBuffer(1, wbuf, wbuf_flags);
    }
    XLogRegisterBuffer(2, ovflbuf, REGBUF_STANDARD);
    // If prevpage and the writepage (block in which we are moving tuples
    // from overflow) are same, then no need to separately register
    // prevpage.  During replay, we can directly update the nextblock in
    // writepage.
    if (BufferIsValid(prevbuf) && !is_prev_bucket_same_wrt) {
      XLogRegisterBuffer(3, prevbuf, REGBUF_STANDARD);
    }
    if (BufferIsValid(nextbuf)) {
      XLogRegisterBuffer(4, nextbuf, REGBUF_STANDARD);
    }
    XLogRegisterBuffer(5, mapbuf, REGBUF_STANDARD);
    XLogRegisterBufData(5, typed(bitmapbit, "i32"), 4);
    if (update_metap) {
      XLogRegisterBuffer(6, metabuf, REGBUF_STANDARD);
      XLogRegisterBufData(6, refAt(metap, 40, "u32"), 4);
    }
    recptr = XLogInsert(RM_HASH_ID, XLOG_HASH_SQUEEZE_PAGE);
  } else {
    // !RelationNeedsWAL(rel)
    recptr = XLogGetFakeLSN(rel);
  }
  // Set LSN iff wbuf is modified.
  if (mod_wbuf) {
    PageSetLSN(BufferGetPage(wbuf), recptr);
  }
  PageSetLSN(BufferGetPage(ovflbuf), recptr);
  if (BufferIsValid(prevbuf) && !is_prev_bucket_same_wrt) {
    PageSetLSN(BufferGetPage(prevbuf), recptr);
  }
  if (BufferIsValid(nextbuf)) {
    PageSetLSN(BufferGetPage(nextbuf), recptr);
  }
  PageSetLSN(BufferGetPage(mapbuf), recptr);
  if (update_metap) {
    PageSetLSN(BufferGetPage(metabuf), recptr);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // release previous bucket if it is not same as write bucket
  if (BufferIsValid(prevbuf) && prevblkno !== writeblkno) {
    _hash_relbuf(rel, prevbuf);
  }
  if (BufferIsValid(ovflbuf)) {
    _hash_relbuf(rel, ovflbuf);
  }
  if (BufferIsValid(nextbuf)) {
    _hash_relbuf(rel, nextbuf);
  }
  _hash_relbuf(rel, mapbuf);
  _hash_relbuf(rel, metabuf);
  return nextblkno;
}

/**
 * _hash_initbitmapbuffer()
 *
 *  Initialize a new bitmap page.  All bits in the new bitmap page are set to
 *  "1", indicating "in use".
 */
export function _hash_initbitmapbuffer(buf: Buffer, bmsize: number, initpage: boolean): void {
  let pg: Ptr = null;
  let op: HashPageOpaqueData = null;
  let freep: Arr<number> = null;
  pg = BufferGetPage(buf);
  // initialize the page
  if (initpage) {
    _hash_pageinit(pg, BufferGetPageSize(buf));
  }
  // initialize the page's special space
  op = HashPageOpaqueData.of((PageValidateSpecialPointer(pg), pg.$add(PageHeaderData.of(pg).pd_special)));
  op.hasho_prevblkno = InvalidBlockNumber;
  op.hasho_nextblkno = InvalidBlockNumber;
  op.hasho_bucket = InvalidBucket;
  op.hasho_flag = LH_BITMAP_PAGE;
  op.hasho_page_id = HASHO_PAGE_ID;
  // set all of the bits to 1
  freep = arrAt(PageGetContents(pg), "u32");
  fillAs(freep, "u32", 0xff, bmsize);
  // Set pd_lower just past the end of the bitmap page data.  We could even
  // set pd_lower equal to pd_upper, but this is more precise and makes the
  // page look compressible to xlog.c.
  PageHeaderData.of(pg).pd_lower = bytesOf(freep, "u32").$add(bmsize).$o - pg.$o & 0xffff;
}

/**
 * _hash_squeezebucket(rel, bucket)
 *
 * Try to squeeze the tuples onto pages occurring earlier in the
 * bucket chain in an attempt to free overflow pages. When we start
 * the "squeezing", the page from which we start taking tuples (the
 * "read" page) is the last bucket in the bucket chain and the page
 * onto which we start squeezing tuples (the "write" page) is the
 * first page in the bucket chain.  The read page works backward and
 * the write page works forward; the procedure terminates when the
 * read page and write page are the same page.
 *
 * At completion of this procedure, it is guaranteed that all pages in
 * the bucket are nonempty, unless the bucket is totally empty (in
 * which case all overflow pages will be freed).  The original implementation
 * required that to be true on entry as well, but it's a lot easier for
 * callers to leave empty overflow pages and let this guy clean it up.
 *
 * Caller must acquire cleanup lock on the primary page of the target
 * bucket to exclude any scans that are in progress, which could easily
 * be confused into returning the same tuple more than once or some tuples
 * not at all by the rearrangement we are performing here.  To prevent
 * any concurrent scan to cross the squeeze scan we use lock chaining
 * similar to hashbucketcleanup.  Refer comments atop hashbucketcleanup.
 *
 * We need to retain a pin on the primary bucket to ensure that no concurrent
 * split can start.
 *
 * Since this function is invoked in VACUUM, we provide an access strategy
 * parameter that controls fetches of the bucket pages.
 */
export function _hash_squeezebucket(rel: RelationData, bucket: Bucket, bucket_blkno: BlockNumber, bucket_buf: Buffer, bstrategy: BufferAccessStrategyData): void {
  let roffnum: OffsetNumber = 0;
  let maxroffnum: OffsetNumber = 0;
  let deletable: Arr<OffsetNumber>;
  let itups: Arr<IndexTupleData>;
  let tups_size: Arr<number>;
  let itup_offsets: Arr<OffsetNumber>;
  let ndeletable: number = 0;
  let nitups: number = 0;
  let all_tups_size: number = 0;
  let i: number = 0;
  let retain_pin: boolean = false;
  let wblkno: BlockNumber = 0;
  let rblkno: BlockNumber = 0;
  let wbuf: Buffer = 0;
  let rbuf: Buffer = 0;
  let wpage: Ptr = null;
  let rpage: Ptr = null;
  let wopaque: HashPageOpaqueData = null;
  let ropaque: HashPageOpaqueData = null;
  // start squeezing into the primary bucket page.
  wblkno = bucket_blkno;
  wbuf = bucket_buf;
  wpage = BufferGetPage(wbuf);
  wopaque = HashPageOpaqueData.of((PageValidateSpecialPointer(wpage), wpage.$add(PageHeaderData.of(wpage).pd_special)));
  // if there aren't any overflow pages, there's nothing to squeeze. caller
  // is responsible for releasing the pin on primary bucket page.
  if (!BlockNumberIsValid(wopaque.hasho_nextblkno)) {
    LockBuffer(wbuf, BUFFER_LOCK_UNLOCK);
    return;
  }
  // Find the last page in the bucket chain by starting at the base bucket
  // page and working forward.  Note: we assume that a hash bucket chain is
  // usually smaller than the buffer ring being used by VACUUM, else using
  // the access strategy here would be counterproductive.
  rbuf = InvalidBuffer;
  ropaque = wopaque;
  do {
    rblkno = ropaque.hasho_nextblkno;
    if (rbuf !== InvalidBuffer) {
      _hash_relbuf(rel, rbuf);
    }
    rbuf = _hash_getbuf_with_strategy(rel, rblkno, HASH_WRITE, LH_OVERFLOW_PAGE, bstrategy);
    rpage = BufferGetPage(rbuf);
    ropaque = HashPageOpaqueData.of((PageValidateSpecialPointer(rpage), rpage.$add(PageHeaderData.of(rpage).pd_special)));
  } while (BlockNumberIsValid(ropaque.hasho_nextblkno));
  // squeeze the tuples.
  for (;;) {
    deletable = numbers(Uint16Array, 2048);
    itups = newArray(408, null);
    tups_size = newArray(408, 0);
    itup_offsets = numbers(Uint16Array, 408);
    ndeletable = 0;
    nitups = 0;
    all_tups_size = 0;
    retain_pin = false;
    readpage$again: for (;;) {
      // Scan each tuple in "read" page
      maxroffnum = PageGetMaxOffsetNumber(rpage);
      for (roffnum = FirstOffsetNumber; roffnum <= maxroffnum; roffnum = 1 + roffnum & 0xffff) {
        let itup: IndexTupleData = null;
        let itemsz: number = 0;
        // skip dead tuples
        if ((PageGetItemId(rpage, roffnum).lp_flags | 0) === 3) {
          continue;
        }
        itup = IndexTupleData.of(PageGetItem(rpage, PageGetItemId(rpage, roffnum)));
        itemsz = IndexTupleSize(itup);
        itemsz = alignDown(itemsz + 7, 8);
        // Walk up the bucket chain, looking for a page big enough for
        // this item and all other accumulated items.  Exit if we reach
        // the read page.
        while (PageGetFreeSpaceForMultipleTuples(wpage, nitups + 1) < all_tups_size + itemsz) {
          let next_wbuf: Buffer = InvalidBuffer;
          let tups_moved: boolean = false;
          if (wblkno === bucket_blkno) {
            retain_pin = true;
          }
          wblkno = wopaque.hasho_nextblkno;
          // don't need to move to next page if we reached the read page
          if (wblkno !== rblkno) {
            next_wbuf = _hash_getbuf_with_strategy(rel, wblkno, HASH_WRITE, LH_OVERFLOW_PAGE, bstrategy);
          }
          if (nitups > 0) {
            let recptr: XLogRecPtr = 0;
            // This operation needs to log multiple tuples, prepare
            // WAL for that.
            if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
              XLogEnsureRecordSpace(0, 3 + nitups);
            }
            set_CritSectionCount((CritSectionCount + 1) >>> 0);
            // we have to insert tuples on the "write" page, being
            // careful to preserve hashkey ordering.  (If we insert
            // many tuples into the same "write" page it would be
            // worth qsort'ing them).
            _hash_pgaddmultitup(rel, wbuf, itups, itup_offsets, nitups);
            MarkBufferDirty(wbuf);
            // Delete tuples we already moved off read page
            PageIndexMultiDelete(rpage, deletable, ndeletable);
            MarkBufferDirty(rbuf);
            // XLOG stuff
            if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
              const xlrec = xl_hash_move_page_contents.alloc();
              xlrec.ntups = nitups;
              xlrec.is_prim_bucket_same_wrt = wbuf === bucket_buf;
              XLogBeginInsert();
              XLogRegisterData(xlrec, SizeOfHashMovePageContents);
              // bucket buffer was not changed, but still needs to
              // be registered to ensure that we can acquire a
              // cleanup lock on it during replay.
              if (!xlrec.is_prim_bucket_same_wrt) {
                const flags: number = REGBUF_STANDARD | REGBUF_NO_IMAGE | REGBUF_NO_CHANGE;
                XLogRegisterBuffer(0, bucket_buf, flags & 0xff);
              }
              XLogRegisterBuffer(1, wbuf, REGBUF_STANDARD);
              XLogRegisterBufData(1, typed(itup_offsets, "u16"), nitups * 2 >>> 0);
              for (i = 0; i < nitups; i++) {
                XLogRegisterBufData(1, itups[i], tups_size[i] >>> 0);
              }
              XLogRegisterBuffer(2, rbuf, REGBUF_STANDARD);
              XLogRegisterBufData(2, typed(deletable, "u16"), ndeletable * 2 >>> 0);
              recptr = XLogInsert(RM_HASH_ID, XLOG_HASH_MOVE_PAGE_CONTENTS);
            } else {
              recptr = XLogGetFakeLSN(rel);
            }
            PageSetLSN(BufferGetPage(wbuf), recptr);
            PageSetLSN(BufferGetPage(rbuf), recptr);
            set_CritSectionCount((CritSectionCount - 1) >>> 0);
            tups_moved = true;
          }
          // release the lock on previous page after acquiring the lock
          // on next page
          if (retain_pin) {
            LockBuffer(wbuf, BUFFER_LOCK_UNLOCK);
          } else {
            _hash_relbuf(rel, wbuf);
          }
          // nothing more to do if we reached the read page
          if (rblkno === wblkno) {
            _hash_relbuf(rel, rbuf);
            return;
          }
          wbuf = next_wbuf;
          wpage = BufferGetPage(wbuf);
          wopaque = HashPageOpaqueData.of((PageValidateSpecialPointer(wpage), wpage.$add(PageHeaderData.of(wpage).pd_special)));
          retain_pin = false;
          // be tidy
          for (i = 0; i < nitups; i++) {
            pfree(itups[i]);
          }
          nitups = 0;
          all_tups_size = 0;
          ndeletable = 0;
          // after moving the tuples, rpage would have been compacted,
          // so we need to rescan it.
          if (tups_moved) {
            continue readpage$again;
          }
        }
        // remember tuple for deletion from "read" page
        deletable[ndeletable++] = roffnum;
        // we need a copy of index tuples as they can be freed as part of
        // overflow page, however we need them to write a WAL record in
        // _hash_freeovflpage.
        itups[nitups] = CopyIndexTuple(itup);
        tups_size[nitups++] = itemsz;
        all_tups_size += itemsz;
      }
      // If we reach here, there are no live tuples on the "read" page ---
      // it was empty when we got to it, or we moved them all.  So we can
      // just free the page without bothering with deleting tuples
      // individually.  Then advance to the previous "read" page.
      //
      // Tricky point here: if our read and write pages are adjacent in the
      // bucket chain, our write lock on wbuf will conflict with
      // _hash_freeovflpage's attempt to update the sibling links of the
      // removed page.  In that case, we don't need to lock it again.
      rblkno = ropaque.hasho_prevblkno;
      // free this overflow page (releases rbuf)
      _hash_freeovflpage(rel, bucket_buf, rbuf, wbuf, itups, itup_offsets, tups_size, nitups, bstrategy);
      // be tidy
      for (i = 0; i < nitups; i++) {
        pfree(itups[i]);
      }
      // are we freeing the page adjacent to wbuf?
      if (rblkno === wblkno) {
        // retain the pin on primary bucket page till end of bucket scan
        if (wblkno === bucket_blkno) {
          LockBuffer(wbuf, BUFFER_LOCK_UNLOCK);
        } else {
          _hash_relbuf(rel, wbuf);
        }
        return;
      }
      rbuf = _hash_getbuf_with_strategy(rel, rblkno, HASH_WRITE, LH_OVERFLOW_PAGE, bstrategy);
      rpage = BufferGetPage(rbuf);
      ropaque = HashPageOpaqueData.of((PageValidateSpecialPointer(rpage), rpage.$add(PageHeaderData.of(rpage).pd_special)));
      break;
    }
  }
  // NOTREACHED
}

// hash_xlog.c
//   WAL replay logic for hash index.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/hash/hash_xlog.c
import { mask_lp_flags, mask_page_content, mask_page_hint_bits, mask_page_lsn_and_checksum, mask_unused_space } from '../common/bufmask.ts';
import { _hash_initbitmapbuffer } from './hashovfl.ts';
import { _hash_init_metabuffer, _hash_initbuf, _hash_pageinit } from './hashpage.ts';
import { XLogRecGetBlockData, XLogRecGetBlockTag } from '../transam/xlogreader.ts';
import { XLogFlushBufferForRedoIfInit, XLogInitBufferForRedo, XLogReadBufferForRedo, XLogReadBufferForRedoExtended, standbyState } from '../transam/xlogutils.ts';
import { BufferGetBlockNumber, MarkBufferDirty, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { ResolveRecoveryConflictWithSnapshot } from '../../storage/ipc/standby.ts';
import { PageAddItemExtended, PageIndexMultiDelete } from '../../storage/page/bufpage.ts';
import { HASHO_PAGE_ID, HashMetaPageData, HashPageOpaqueData, InvalidBucket, LH_BUCKET_NEEDS_SPLIT_CLEANUP, LH_BUCKET_PAGE, LH_OVERFLOW_PAGE, LH_PAGE_HAS_DEAD_TUPLES, LH_PAGE_TYPE, LH_UNUSED_PAGE } from '../../../include/access/hash.ts';
import { XLH_SPLIT_META_UPDATE_MASKS, XLH_SPLIT_META_UPDATE_SPLITPOINT, XLOG_HASH_ADD_OVFL_PAGE, XLOG_HASH_DELETE, XLOG_HASH_INIT_BITMAP_PAGE, XLOG_HASH_INIT_META_PAGE, XLOG_HASH_INSERT, XLOG_HASH_MOVE_PAGE_CONTENTS, XLOG_HASH_SPLIT_ALLOCATE_PAGE, XLOG_HASH_SPLIT_CLEANUP, XLOG_HASH_SPLIT_COMPLETE, XLOG_HASH_SPLIT_PAGE, XLOG_HASH_SQUEEZE_PAGE, XLOG_HASH_UPDATE_META_PAGE, XLOG_HASH_VACUUM_ONE_PAGE, xl_hash_add_ovfl_page, xl_hash_delete, xl_hash_init_bitmap_page, xl_hash_init_meta_page, xl_hash_insert, xl_hash_move_page_contents, xl_hash_split_allocate_page, xl_hash_split_complete, xl_hash_squeeze_page, xl_hash_update_meta_page, xl_hash_vacuum_one_page } from '../../../include/access/hash_xlog.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { BLK_NEEDS_REDO, BLK_NOTFOUND, BLK_RESTORED, STANDBY_SNAPSHOT_PENDING } from '../../../include/access/xlogutils.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { RBM_NORMAL, RBM_ZERO_AND_CLEANUP_LOCK } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferGetPageSize, BufferIsValid } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetContents, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { Arr, Mem, Ptr, alignDown, arrAt, arrDiff, memOf, offOf, ptrTo, setPlain } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { XLogRedoAction } from '../../../include/access/xlogutils.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';

/** For error reports. */
const $c = 'hash_xlog.c';

/** replay a hash index meta page */
export function hash_xlog_init_meta_page(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  let page: Ptr = null;
  let metabuf: Buffer = 0;
  const xlrec: xl_hash_init_meta_page = xl_hash_init_meta_page.of(record.record.main_data);
  // create the index' metapage
  metabuf = XLogInitBufferForRedo(record, 0);
  _hash_init_metabuffer(metabuf, xlrec.num_tuples, xlrec.procid, xlrec.ffactor, true);
  page = BufferGetPage(metabuf);
  PageSetLSN(page, lsn);
  MarkBufferDirty(metabuf);
  XLogFlushBufferForRedoIfInit(record, 0, metabuf);
  // all done
  UnlockReleaseBuffer(metabuf);
}

/** replay a hash index bitmap page */
export function hash_xlog_init_bitmap_page(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  let bitmapbuf: Buffer = 0;
  const metabuf = [0];
  let page: Ptr = null;
  let metap: HashMetaPageData = null;
  let num_buckets: number = 0;
  const xlrec: xl_hash_init_bitmap_page = xl_hash_init_bitmap_page.of(record.record.main_data);
  // Initialize bitmap page
  bitmapbuf = XLogInitBufferForRedo(record, 0);
  _hash_initbitmapbuffer(bitmapbuf, xlrec.bmsize, true);
  PageSetLSN(BufferGetPage(bitmapbuf), lsn);
  MarkBufferDirty(bitmapbuf);
  XLogFlushBufferForRedoIfInit(record, 0, bitmapbuf);
  UnlockReleaseBuffer(bitmapbuf);
  // add the new bitmap page to the metapage's list of bitmaps
  if (XLogReadBufferForRedo(record, 1, metabuf) === BLK_NEEDS_REDO) {
    // Note: in normal operation, we'd update the metapage while still
    // holding lock on the bitmap page.  But during replay it's not
    // necessary to hold that lock, since nobody can see it yet; the
    // creating transaction hasn't yet committed.
    page = BufferGetPage(metabuf[0]);
    metap = HashMetaPageData.of(PageGetContents(page));
    num_buckets = (metap.hashm_maxbucket + 1) >>> 0;
    metap.hashm_mapp$put(metap.hashm_nmaps, (num_buckets + 1) >>> 0);
    metap.hashm_nmaps = (metap.hashm_nmaps + 1) >>> 0;
    PageSetLSN(page, lsn);
    MarkBufferDirty(metabuf[0]);
    XLogFlushBufferForRedoIfInit(record, 1, metabuf[0]);
  }
  if (BufferIsValid(metabuf[0])) {
    UnlockReleaseBuffer(metabuf[0]);
  }
}

/** replay a hash index insert without split */
export function hash_xlog_insert(record: XLogReaderState): void {
  let metap: HashMetaPageData = null;
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_hash_insert = xl_hash_insert.of(record.record.main_data);
  const buffer = [0];
  let page: Ptr = null;
  if (XLogReadBufferForRedo(record, 0, buffer) === BLK_NEEDS_REDO) {
    const datalen = [0];
    const datapos: Ptr = XLogRecGetBlockData(record, 0, datalen);
    page = BufferGetPage(buffer[0]);
    if (PageAddItemExtended(page, datapos, datalen[0], xlrec.offnum, 0) === InvalidOffsetNumber) {
      throw elog(24, $c, 118, 'hash_xlog_insert')("hash_xlog_insert: failed to add item");
    }
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
  if (XLogReadBufferForRedo(record, 1, buffer) === BLK_NEEDS_REDO) {
    // Note: in normal operation, we'd update the metapage while still
    // holding lock on the page we inserted into.  But during replay it's
    // not necessary to hold that lock, since no other index updates can
    // be happening concurrently.
    page = BufferGetPage(buffer[0]);
    metap = HashMetaPageData.of(PageGetContents(page));
    metap.hashm_ntuples += 1;
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

/** replay addition of overflow page for hash index */
export function hash_xlog_add_ovfl_page(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_hash_add_ovfl_page = xl_hash_add_ovfl_page.of(record.record.main_data);
  const leftbuf = [0];
  let ovflbuf: Buffer = 0;
  const metabuf = [0];
  const leftblk = [0];
  const rightblk = [0];
  let newmapblk: BlockNumber = InvalidBlockNumber;
  let ovflpage: Ptr = null;
  let ovflopaque: HashPageOpaqueData = null;
  let num_bucket: Arr<number> = null;
  let data: Ptr = null;
  const datalen = [0];
  let new_bmpage: boolean = false;
  XLogRecGetBlockTag(record, 0, null, null, rightblk);
  XLogRecGetBlockTag(record, 1, null, null, leftblk);
  ovflbuf = XLogInitBufferForRedo(record, 0);
  data = XLogRecGetBlockData(record, 0, datalen);
  num_bucket = arrAt(data, "u32");
  _hash_initbuf(ovflbuf, InvalidBlockNumber, num_bucket[0], LH_OVERFLOW_PAGE, true);
  // update backlink
  ovflpage = BufferGetPage(ovflbuf);
  ovflopaque = HashPageOpaqueData.of((PageValidateSpecialPointer(ovflpage), ovflpage.$add(PageHeaderData.of(ovflpage).pd_special)));
  ovflopaque.hasho_prevblkno = leftblk[0];
  PageSetLSN(ovflpage, lsn);
  MarkBufferDirty(ovflbuf);
  if (XLogReadBufferForRedo(record, 1, leftbuf) === BLK_NEEDS_REDO) {
    let leftpage: Ptr = null;
    let leftopaque: HashPageOpaqueData = null;
    leftpage = BufferGetPage(leftbuf[0]);
    leftopaque = HashPageOpaqueData.of((PageValidateSpecialPointer(leftpage), leftpage.$add(PageHeaderData.of(leftpage).pd_special)));
    leftopaque.hasho_nextblkno = rightblk[0];
    PageSetLSN(leftpage, lsn);
    MarkBufferDirty(leftbuf[0]);
  }
  if (BufferIsValid(leftbuf[0])) {
    UnlockReleaseBuffer(leftbuf[0]);
  }
  UnlockReleaseBuffer(ovflbuf);
  // Note: in normal operation, we'd update the bitmap and meta page while
  // still holding lock on the overflow pages.  But during replay it's not
  // necessary to hold those locks, since no other index updates can be
  // happening concurrently.
  if (record.record.max_block_id >= 2 && record.record.blocks[2].in_use) {
    const mapbuffer = [0];
    if (XLogReadBufferForRedo(record, 2, mapbuffer) === BLK_NEEDS_REDO) {
      const mappage: Ptr = BufferGetPage(mapbuffer[0]);
      let freep: Arr<number> = null;
      let bitmap_page_bit: Arr<number> = null;
      freep = arrAt(PageGetContents(mappage), "u32");
      data = XLogRecGetBlockData(record, 2, datalen);
      bitmap_page_bit = arrAt(data, "u32");
      freep[(bitmap_page_bit[0] / 32) >>> 0] = (freep[(bitmap_page_bit[0] / 32) >>> 0] | 1 << bitmap_page_bit[0] % 32 >>> 0) >>> 0;
      PageSetLSN(mappage, lsn);
      MarkBufferDirty(mapbuffer[0]);
    }
    if (BufferIsValid(mapbuffer[0])) {
      UnlockReleaseBuffer(mapbuffer[0]);
    }
  }
  if (record.record.max_block_id >= 3 && record.record.blocks[3].in_use) {
    let newmapbuf: Buffer = 0;
    newmapbuf = XLogInitBufferForRedo(record, 3);
    _hash_initbitmapbuffer(newmapbuf, xlrec.bmsize, true);
    new_bmpage = true;
    newmapblk = BufferGetBlockNumber(newmapbuf);
    MarkBufferDirty(newmapbuf);
    PageSetLSN(BufferGetPage(newmapbuf), lsn);
    UnlockReleaseBuffer(newmapbuf);
  }
  if (XLogReadBufferForRedo(record, 4, metabuf) === BLK_NEEDS_REDO) {
    let metap: HashMetaPageData = null;
    let page: Ptr = null;
    let firstfree_ovflpage: Arr<number> = null;
    data = XLogRecGetBlockData(record, 4, datalen);
    firstfree_ovflpage = arrAt(data, "u32");
    page = BufferGetPage(metabuf[0]);
    metap = HashMetaPageData.of(PageGetContents(page));
    metap.hashm_firstfree = firstfree_ovflpage[0];
    if (!xlrec.bmpage_found) {
      metap.hashm_spares$put(metap.hashm_ovflpoint, (metap.hashm_spares$at(metap.hashm_ovflpoint) + 1) >>> 0);
      if (new_bmpage) {
        metap.hashm_mapp$put(metap.hashm_nmaps, newmapblk);
        metap.hashm_nmaps = (metap.hashm_nmaps + 1) >>> 0;
        metap.hashm_spares$put(metap.hashm_ovflpoint, (metap.hashm_spares$at(metap.hashm_ovflpoint) + 1) >>> 0);
      }
    }
    PageSetLSN(page, lsn);
    MarkBufferDirty(metabuf[0]);
  }
  if (BufferIsValid(metabuf[0])) {
    UnlockReleaseBuffer(metabuf[0]);
  }
}

/** replay allocation of page for split operation */
export function hash_xlog_split_allocate_page(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_hash_split_allocate_page = xl_hash_split_allocate_page.of(record.record.main_data);
  const oldbuf = [0];
  const newbuf = [0];
  const metabuf = [0];
  let action: XLogRedoAction = 0;
  // To be consistent with normal operation, here we take cleanup locks on
  // both the old and new buckets even though there can't be any concurrent
  // inserts.
  // replay the record for old bucket
  action = XLogReadBufferForRedoExtended(record, 0, RBM_NORMAL, true, oldbuf);
  // Note that we still update the page even if it was restored from a full
  // page image, because the special space is not included in the image.
  if (action === BLK_NEEDS_REDO || action === BLK_RESTORED) {
    let oldpage: Ptr = null;
    let oldopaque: HashPageOpaqueData = null;
    oldpage = BufferGetPage(oldbuf[0]);
    oldopaque = HashPageOpaqueData.of((PageValidateSpecialPointer(oldpage), oldpage.$add(PageHeaderData.of(oldpage).pd_special)));
    oldopaque.hasho_flag = xlrec.old_bucket_flag;
    oldopaque.hasho_prevblkno = xlrec.new_bucket;
    PageSetLSN(oldpage, lsn);
    MarkBufferDirty(oldbuf[0]);
  }
  // replay the record for new bucket
  XLogReadBufferForRedoExtended(record, 1, RBM_ZERO_AND_CLEANUP_LOCK, true, newbuf);
  _hash_initbuf(newbuf[0], xlrec.new_bucket, xlrec.new_bucket, xlrec.new_bucket_flag, true);
  MarkBufferDirty(newbuf[0]);
  PageSetLSN(BufferGetPage(newbuf[0]), lsn);
  // We can release the lock on old bucket early as well but doing here to
  // consistent with normal operation.
  if (BufferIsValid(oldbuf[0])) {
    UnlockReleaseBuffer(oldbuf[0]);
  }
  if (BufferIsValid(newbuf[0])) {
    UnlockReleaseBuffer(newbuf[0]);
  }
  // Note: in normal operation, we'd update the meta page while still
  // holding lock on the old and new bucket pages.  But during replay it's
  // not necessary to hold those locks, since no other bucket splits can be
  // happening concurrently.
  // replay the record for metapage changes
  if (XLogReadBufferForRedo(record, 2, metabuf) === BLK_NEEDS_REDO) {
    let page: Ptr = null;
    let metap: HashMetaPageData = null;
    const datalen = [0];
    let data: Ptr = null;
    let uidata: Arr<number> = null;
    let uidatacount: number = 0;
    page = BufferGetPage(metabuf[0]);
    metap = HashMetaPageData.of(PageGetContents(page));
    metap.hashm_maxbucket = xlrec.new_bucket;
    data = XLogRecGetBlockData(record, 2, datalen);
    // This cast is ok because XLogRecGetBlockData() returns a MAXALIGNed
    // buffer.
    uidata = arrAt(data, "u32");
    uidatacount = 0;
    if (xlrec.flags & XLH_SPLIT_META_UPDATE_MASKS) {
      const lowmask: number = uidata[uidatacount++];
      const highmask: number = uidata[uidatacount++];
      // update metapage
      metap.hashm_lowmask = lowmask;
      metap.hashm_highmask = highmask;
    }
    if (xlrec.flags & XLH_SPLIT_META_UPDATE_SPLITPOINT) {
      const ovflpoint: number = uidata[uidatacount++];
      const ovflpages: number = uidata[uidatacount++];
      // update metapage
      metap.hashm_ovflpoint = ovflpoint;
      metap.hashm_spares$put(ovflpoint, ovflpages);
    }
    MarkBufferDirty(metabuf[0]);
    PageSetLSN(BufferGetPage(metabuf[0]), lsn);
  }
  if (BufferIsValid(metabuf[0])) {
    UnlockReleaseBuffer(metabuf[0]);
  }
}

/** replay of split operation */
export function hash_xlog_split_page(record: XLogReaderState): void {
  const buf = [0];
  if (XLogReadBufferForRedo(record, 0, buf) !== BLK_RESTORED) {
    throw elog(21, $c, 408, 'hash_xlog_split_page')("Hash split record did not contain a full-page image");
  }
  UnlockReleaseBuffer(buf[0]);
}

/** replay completion of split operation */
export function hash_xlog_split_complete(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_hash_split_complete = xl_hash_split_complete.of(record.record.main_data);
  const oldbuf = [0];
  const newbuf = [0];
  let action: XLogRedoAction = 0;
  // replay the record for old bucket
  action = XLogReadBufferForRedo(record, 0, oldbuf);
  // Note that we still update the page even if it was restored from a full
  // page image, because the bucket flag is not included in the image.
  if (action === BLK_NEEDS_REDO || action === BLK_RESTORED) {
    let oldpage: Ptr = null;
    let oldopaque: HashPageOpaqueData = null;
    oldpage = BufferGetPage(oldbuf[0]);
    oldopaque = HashPageOpaqueData.of((PageValidateSpecialPointer(oldpage), oldpage.$add(PageHeaderData.of(oldpage).pd_special)));
    oldopaque.hasho_flag = xlrec.old_bucket_flag;
    PageSetLSN(oldpage, lsn);
    MarkBufferDirty(oldbuf[0]);
  }
  if (BufferIsValid(oldbuf[0])) {
    UnlockReleaseBuffer(oldbuf[0]);
  }
  // replay the record for new bucket
  action = XLogReadBufferForRedo(record, 1, newbuf);
  // Note that we still update the page even if it was restored from a full
  // page image, because the bucket flag is not included in the image.
  if (action === BLK_NEEDS_REDO || action === BLK_RESTORED) {
    let newpage: Ptr = null;
    let nopaque: HashPageOpaqueData = null;
    newpage = BufferGetPage(newbuf[0]);
    nopaque = HashPageOpaqueData.of((PageValidateSpecialPointer(newpage), newpage.$add(PageHeaderData.of(newpage).pd_special)));
    nopaque.hasho_flag = xlrec.new_bucket_flag;
    PageSetLSN(newpage, lsn);
    MarkBufferDirty(newbuf[0]);
  }
  if (BufferIsValid(newbuf[0])) {
    UnlockReleaseBuffer(newbuf[0]);
  }
}

/** replay move of page contents for squeeze operation of hash index */
export function hash_xlog_move_page_contents(record: XLogReaderState): void {
  let $tmp: Ptr;
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xldata: xl_hash_move_page_contents = xl_hash_move_page_contents.of(record.record.main_data);
  const bucketbuf = [InvalidBuffer];
  const writebuf = [InvalidBuffer];
  const deletebuf = [InvalidBuffer];
  let action: XLogRedoAction = 0;
  // Ensure we have a cleanup lock on primary bucket page before we start
  // with the actual replay operation.  This is to ensure that neither a
  // scan can start nor a scan can be already-in-progress during the replay
  // of this operation.  If we allow scans during this operation, then they
  // can miss some records or show the same record multiple times.
  if (xldata.is_prim_bucket_same_wrt) {
    action = XLogReadBufferForRedoExtended(record, 1, RBM_NORMAL, true, writebuf);
  } else {
    // we don't care for return value as the purpose of reading bucketbuf
    // is to ensure a cleanup lock on primary bucket page.
    XLogReadBufferForRedoExtended(record, 0, RBM_NORMAL, true, bucketbuf);
    action = XLogReadBufferForRedo(record, 1, writebuf);
  }
  // replay the record for adding entries in overflow buffer
  if (action === BLK_NEEDS_REDO) {
    let writepage: Ptr = null;
    let begin: Ptr = null;
    let data$: Mem = null, data = 0;
    const datalen = [0];
    let ninserted: number = 0;
    data$ = memOf($tmp = begin = XLogRecGetBlockData(record, 1, datalen)), data = offOf($tmp);
    writepage = BufferGetPage(writebuf[0]);
    if (xldata.ntups > 0) {
      const towrite: Arr<OffsetNumber> = arrAt(ptrTo(data$, data), "u16");
      data += 2 * xldata.ntups;
      while (data - begin.$o < datalen[0]) {
        const itup: IndexTupleData = IndexTupleData.of(ptrTo(data$, data));
        let itemsz: number = 0;
        let l: OffsetNumber = 0;
        itemsz = IndexTupleSize(itup);
        itemsz = alignDown(itemsz + 7, 8);
        data += itemsz;
        l = PageAddItemExtended(writepage, itup, itemsz, towrite[ninserted], 0);
        if (l === InvalidOffsetNumber) {
          throw elog(21, $c, 537, 'hash_xlog_move_page_contents')("hash_xlog_move_page_contents: failed to add item to hash index page, size %zu bytes", itemsz);
        }
        ninserted = ninserted + 1;
      }
    }
    // number of tuples inserted must be same as requested in REDO record.
    PageSetLSN(writepage, lsn);
    MarkBufferDirty(writebuf[0]);
  }
  // replay the record for deleting entries from overflow buffer
  if (XLogReadBufferForRedo(record, 2, deletebuf) === BLK_NEEDS_REDO) {
    let page: Ptr = null;
    let ptr: Ptr = null;
    const len = [0];
    ptr = XLogRecGetBlockData(record, 2, len);
    page = BufferGetPage(deletebuf[0]);
    if (len[0] > 0) {
      let unused: Arr<OffsetNumber> = null;
      let unend: Arr<OffsetNumber> = null;
      unused = arrAt(ptr, "u16");
      unend = arrAt(ptr.$add(len[0]), "u16");
      if (arrDiff(unend, 0, unused, 0) > 0) {
        PageIndexMultiDelete(page, unused, arrDiff(unend, 0, unused, 0) | 0);
      }
    }
    PageSetLSN(page, lsn);
    MarkBufferDirty(deletebuf[0]);
  }
  // Replay is complete, now we can release the buffers. We release locks at
  // end of replay operation to ensure that we hold lock on primary bucket
  // page till end of operation.  We can optimize by releasing the lock on
  // write buffer as soon as the operation for same is complete, if it is
  // not same as primary bucket page, but that doesn't seem to be worth
  // complicating the code.
  if (BufferIsValid(deletebuf[0])) {
    UnlockReleaseBuffer(deletebuf[0]);
  }
  if (BufferIsValid(writebuf[0])) {
    UnlockReleaseBuffer(writebuf[0]);
  }
  if (BufferIsValid(bucketbuf[0])) {
    UnlockReleaseBuffer(bucketbuf[0]);
  }
}

/** replay squeeze page operation of hash index */
export function hash_xlog_squeeze_page(record: XLogReaderState): void {
  let $tmp: Ptr;
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xldata: xl_hash_squeeze_page = xl_hash_squeeze_page.of(record.record.main_data);
  const bucketbuf = [InvalidBuffer];
  const writebuf = [InvalidBuffer];
  const ovflbuf = [0];
  const prevbuf = [InvalidBuffer];
  const mapbuf = [0];
  let action: XLogRedoAction = 0;
  // Ensure we have a cleanup lock on primary bucket page before we start
  // with the actual replay operation.  This is to ensure that neither a
  // scan can start nor a scan can be already-in-progress during the replay
  // of this operation.  If we allow scans during this operation, then they
  // can miss some records or show the same record multiple times.
  if (xldata.is_prim_bucket_same_wrt) {
    action = XLogReadBufferForRedoExtended(record, 1, RBM_NORMAL, true, writebuf);
  } else {
    // we don't care for return value as the purpose of reading bucketbuf
    // is to ensure a cleanup lock on primary bucket page.
    XLogReadBufferForRedoExtended(record, 0, RBM_NORMAL, true, bucketbuf);
    if (xldata.ntups > 0 || xldata.is_prev_bucket_same_wrt) {
      action = XLogReadBufferForRedo(record, 1, writebuf);
    } else {
      action = BLK_NOTFOUND;
    }
  }
  // replay the record for adding entries in overflow buffer
  if (action === BLK_NEEDS_REDO) {
    let writepage: Ptr = null;
    let begin: Ptr = null;
    let data$: Mem = null, data = 0;
    const datalen = [0];
    let ninserted: number = 0;
    let mod_wbuf: boolean = false;
    data$ = memOf($tmp = begin = XLogRecGetBlockData(record, 1, datalen)), data = offOf($tmp);
    writepage = BufferGetPage(writebuf[0]);
    if (xldata.ntups > 0) {
      const towrite: Arr<OffsetNumber> = arrAt(ptrTo(data$, data), "u16");
      data += 2 * xldata.ntups;
      while (data - begin.$o < datalen[0]) {
        const itup: IndexTupleData = IndexTupleData.of(ptrTo(data$, data));
        let itemsz: number = 0;
        let l: OffsetNumber = 0;
        itemsz = IndexTupleSize(itup);
        itemsz = alignDown(itemsz + 7, 8);
        data += itemsz;
        l = PageAddItemExtended(writepage, itup, itemsz, towrite[ninserted], 0);
        if (l === InvalidOffsetNumber) {
          throw elog(21, $c, 668, 'hash_xlog_squeeze_page')("hash_xlog_squeeze_page: failed to add item to hash index page, size %zu bytes", itemsz);
        }
        ninserted = ninserted + 1;
      }
      mod_wbuf = true;
    } else {
      // Ensure that the required flags are set when there are no
      // tuples.  See _hash_freeovflpage().
    }
    // number of tuples inserted must be same as requested in REDO record.
    // if the page on which are adding tuples is a page previous to freed
    // overflow page, then update its nextblkno.
    if (xldata.is_prev_bucket_same_wrt) {
      const writeopaque: HashPageOpaqueData = HashPageOpaqueData.of((PageValidateSpecialPointer(writepage), writepage.$add(PageHeaderData.of(writepage).pd_special)));
      writeopaque.hasho_nextblkno = xldata.nextblkno;
      mod_wbuf = true;
    }
    // Set LSN and mark writebuf dirty iff it is modified
    if (mod_wbuf) {
      PageSetLSN(writepage, lsn);
      MarkBufferDirty(writebuf[0]);
    }
  }
  // replay the record for initializing overflow buffer
  if (XLogReadBufferForRedo(record, 2, ovflbuf) === BLK_NEEDS_REDO) {
    let ovflpage: Ptr = null;
    let ovflopaque: HashPageOpaqueData = null;
    ovflpage = BufferGetPage(ovflbuf[0]);
    _hash_pageinit(ovflpage, BufferGetPageSize(ovflbuf[0]));
    ovflopaque = HashPageOpaqueData.of((PageValidateSpecialPointer(ovflpage), ovflpage.$add(PageHeaderData.of(ovflpage).pd_special)));
    ovflopaque.hasho_prevblkno = InvalidBlockNumber;
    ovflopaque.hasho_nextblkno = InvalidBlockNumber;
    ovflopaque.hasho_bucket = InvalidBucket;
    ovflopaque.hasho_flag = LH_UNUSED_PAGE;
    ovflopaque.hasho_page_id = HASHO_PAGE_ID;
    PageSetLSN(ovflpage, lsn);
    MarkBufferDirty(ovflbuf[0]);
  }
  if (BufferIsValid(ovflbuf[0])) {
    UnlockReleaseBuffer(ovflbuf[0]);
  }
  // replay the record for page previous to the freed overflow page
  if (!xldata.is_prev_bucket_same_wrt && XLogReadBufferForRedo(record, 3, prevbuf) === BLK_NEEDS_REDO) {
    const prevpage: Ptr = BufferGetPage(prevbuf[0]);
    const prevopaque: HashPageOpaqueData = HashPageOpaqueData.of((PageValidateSpecialPointer(prevpage), prevpage.$add(PageHeaderData.of(prevpage).pd_special)));
    prevopaque.hasho_nextblkno = xldata.nextblkno;
    PageSetLSN(prevpage, lsn);
    MarkBufferDirty(prevbuf[0]);
  }
  if (BufferIsValid(prevbuf[0])) {
    UnlockReleaseBuffer(prevbuf[0]);
  }
  // replay the record for page next to the freed overflow page
  if (record.record.max_block_id >= 4 && record.record.blocks[4].in_use) {
    const nextbuf = [0];
    if (XLogReadBufferForRedo(record, 4, nextbuf) === BLK_NEEDS_REDO) {
      const nextpage: Ptr = BufferGetPage(nextbuf[0]);
      const nextopaque: HashPageOpaqueData = HashPageOpaqueData.of((PageValidateSpecialPointer(nextpage), nextpage.$add(PageHeaderData.of(nextpage).pd_special)));
      nextopaque.hasho_prevblkno = xldata.prevblkno;
      PageSetLSN(nextpage, lsn);
      MarkBufferDirty(nextbuf[0]);
    }
    if (BufferIsValid(nextbuf[0])) {
      UnlockReleaseBuffer(nextbuf[0]);
    }
  }
  if (BufferIsValid(writebuf[0])) {
    UnlockReleaseBuffer(writebuf[0]);
  }
  if (BufferIsValid(bucketbuf[0])) {
    UnlockReleaseBuffer(bucketbuf[0]);
  }
  // Note: in normal operation, we'd update the bitmap and meta page while
  // still holding lock on the primary bucket page and overflow pages.  But
  // during replay it's not necessary to hold those locks, since no other
  // index updates can be happening concurrently.
  // replay the record for bitmap page
  if (XLogReadBufferForRedo(record, 5, mapbuf) === BLK_NEEDS_REDO) {
    const mappage: Ptr = BufferGetPage(mapbuf[0]);
    let freep: Arr<number> = null;
    let data: Ptr = null;
    let bitmap_page_bit: Arr<number> = null;
    const datalen = [0];
    freep = arrAt(PageGetContents(mappage), "u32");
    data = XLogRecGetBlockData(record, 5, datalen);
    bitmap_page_bit = arrAt(data, "u32");
    freep[(bitmap_page_bit[0] / 32) >>> 0] = (freep[(bitmap_page_bit[0] / 32) >>> 0] & ~(1 << bitmap_page_bit[0] % 32) >>> 0) >>> 0;
    PageSetLSN(mappage, lsn);
    MarkBufferDirty(mapbuf[0]);
  }
  if (BufferIsValid(mapbuf[0])) {
    UnlockReleaseBuffer(mapbuf[0]);
  }
  // replay the record for meta page
  if (record.record.max_block_id >= 6 && record.record.blocks[6].in_use) {
    const metabuf = [0];
    if (XLogReadBufferForRedo(record, 6, metabuf) === BLK_NEEDS_REDO) {
      let metap: HashMetaPageData = null;
      let page: Ptr = null;
      let data: Ptr = null;
      let firstfree_ovflpage: Arr<number> = null;
      const datalen = [0];
      data = XLogRecGetBlockData(record, 6, datalen);
      firstfree_ovflpage = arrAt(data, "u32");
      page = BufferGetPage(metabuf[0]);
      metap = HashMetaPageData.of(PageGetContents(page));
      metap.hashm_firstfree = firstfree_ovflpage[0];
      PageSetLSN(page, lsn);
      MarkBufferDirty(metabuf[0]);
    }
    if (BufferIsValid(metabuf[0])) {
      UnlockReleaseBuffer(metabuf[0]);
    }
  }
}

/** replay delete operation of hash index */
export function hash_xlog_delete(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xldata: xl_hash_delete = xl_hash_delete.of(record.record.main_data);
  const bucketbuf = [InvalidBuffer];
  const deletebuf = [0];
  let page: Ptr = null;
  let action: XLogRedoAction = 0;
  // Ensure we have a cleanup lock on primary bucket page before we start
  // with the actual replay operation.  This is to ensure that neither a
  // scan can start nor a scan can be already-in-progress during the replay
  // of this operation.  If we allow scans during this operation, then they
  // can miss some records or show the same record multiple times.
  if (xldata.is_primary_bucket_page) {
    action = XLogReadBufferForRedoExtended(record, 1, RBM_NORMAL, true, deletebuf);
  } else {
    // we don't care for return value as the purpose of reading bucketbuf
    // is to ensure a cleanup lock on primary bucket page.
    XLogReadBufferForRedoExtended(record, 0, RBM_NORMAL, true, bucketbuf);
    action = XLogReadBufferForRedo(record, 1, deletebuf);
  }
  // replay the record for deleting entries in bucket page
  if (action === BLK_NEEDS_REDO) {
    let ptr: Ptr = null;
    const len = [0];
    ptr = XLogRecGetBlockData(record, 1, len);
    page = BufferGetPage(deletebuf[0]);
    if (len[0] > 0) {
      let unused: Arr<OffsetNumber> = null;
      let unend: Arr<OffsetNumber> = null;
      unused = arrAt(ptr, "u16");
      unend = arrAt(ptr.$add(len[0]), "u16");
      if (arrDiff(unend, 0, unused, 0) > 0) {
        PageIndexMultiDelete(page, unused, arrDiff(unend, 0, unused, 0) | 0);
      }
    }
    // Mark the page as not containing any LP_DEAD items only if
    // clear_dead_marking flag is set to true. See comments in
    // hashbucketcleanup() for details.
    if (xldata.clear_dead_marking) {
      let pageopaque: HashPageOpaqueData = null;
      pageopaque = HashPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
      pageopaque.hasho_flag &= ~LH_PAGE_HAS_DEAD_TUPLES;
    }
    PageSetLSN(page, lsn);
    MarkBufferDirty(deletebuf[0]);
  }
  if (BufferIsValid(deletebuf[0])) {
    UnlockReleaseBuffer(deletebuf[0]);
  }
  if (BufferIsValid(bucketbuf[0])) {
    UnlockReleaseBuffer(bucketbuf[0]);
  }
}

/** replay split cleanup flag operation for primary bucket page. */
export function hash_xlog_split_cleanup(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const buffer = [0];
  let page: Ptr = null;
  if (XLogReadBufferForRedo(record, 0, buffer) === BLK_NEEDS_REDO) {
    let bucket_opaque: HashPageOpaqueData = null;
    page = BufferGetPage(buffer[0]);
    bucket_opaque = HashPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    bucket_opaque.hasho_flag &= ~LH_BUCKET_NEEDS_SPLIT_CLEANUP;
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

/** replay for update meta page */
export function hash_xlog_update_meta_page(record: XLogReaderState): void {
  let metap: HashMetaPageData = null;
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xldata: xl_hash_update_meta_page = xl_hash_update_meta_page.of(record.record.main_data);
  const metabuf = [0];
  let page: Ptr = null;
  if (XLogReadBufferForRedo(record, 0, metabuf) === BLK_NEEDS_REDO) {
    page = BufferGetPage(metabuf[0]);
    metap = HashMetaPageData.of(PageGetContents(page));
    metap.hashm_ntuples = xldata.ntuples;
    PageSetLSN(page, lsn);
    MarkBufferDirty(metabuf[0]);
  }
  if (BufferIsValid(metabuf[0])) {
    UnlockReleaseBuffer(metabuf[0]);
  }
}

/**
 * replay delete operation in hash index to remove
 * tuples marked as DEAD during index tuple insertion.
 */
export function hash_xlog_vacuum_one_page(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  let xldata: xl_hash_vacuum_one_page = null;
  const buffer = [0];
  const metabuf = [0];
  let page: Ptr = null;
  let action: XLogRedoAction = 0;
  let pageopaque: HashPageOpaqueData = null;
  let toDelete: Arr<OffsetNumber> = null;
  xldata = xl_hash_vacuum_one_page.of(record.record.main_data);
  toDelete = xldata.offsets;
  // If we have any conflict processing to do, it must happen before we
  // update the page.
  //
  // Hash index records that are marked as LP_DEAD and being removed during
  // hash index tuple insertion can conflict with standby queries. You might
  // think that vacuum records would conflict as well, but we've handled
  // that already.  XLOG_HEAP2_PRUNE_VACUUM_SCAN records provide the highest
  // xid cleaned by the vacuum of the heap and so we can resolve any
  // conflicts just once when that arrives.  After that we know that no
  // conflicts exist from individual hash index vacuum records on that
  // index.
  if (standbyState >= STANDBY_SNAPSHOT_PENDING) {
    const rlocator = RelFileLocator.alloc();
    XLogRecGetBlockTag(record, 0, rlocator, null, null);
    ResolveRecoveryConflictWithSnapshot(xldata.snapshotConflictHorizon, xldata.isCatalogRel, setPlain(RelFileLocator.alloc(), rlocator, 12));
  }
  action = XLogReadBufferForRedoExtended(record, 0, RBM_NORMAL, true, buffer);
  if (action === BLK_NEEDS_REDO) {
    page = BufferGetPage(buffer[0]);
    PageIndexMultiDelete(page, toDelete, xldata.ntuples);
    // Mark the page as not containing any LP_DEAD items. See comments in
    // _hash_vacuum_one_page() for details.
    pageopaque = HashPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    pageopaque.hasho_flag &= ~LH_PAGE_HAS_DEAD_TUPLES;
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
  if (XLogReadBufferForRedo(record, 1, metabuf) === BLK_NEEDS_REDO) {
    let metapage: Ptr = null;
    let metap: HashMetaPageData = null;
    metapage = BufferGetPage(metabuf[0]);
    metap = HashMetaPageData.of(PageGetContents(metapage));
    metap.hashm_ntuples -= xldata.ntuples;
    PageSetLSN(metapage, lsn);
    MarkBufferDirty(metabuf[0]);
  }
  if (BufferIsValid(metabuf[0])) {
    UnlockReleaseBuffer(metabuf[0]);
  }
}

export function hash_redo(record: XLogReaderState): void {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  switch (info) {
    case XLOG_HASH_INIT_META_PAGE:
      hash_xlog_init_meta_page(record);
      break;
    case XLOG_HASH_INIT_BITMAP_PAGE:
      hash_xlog_init_bitmap_page(record);
      break;
    case XLOG_HASH_INSERT:
      hash_xlog_insert(record);
      break;
    case XLOG_HASH_ADD_OVFL_PAGE:
      hash_xlog_add_ovfl_page(record);
      break;
    case XLOG_HASH_SPLIT_ALLOCATE_PAGE:
      hash_xlog_split_allocate_page(record);
      break;
    case XLOG_HASH_SPLIT_PAGE:
      hash_xlog_split_page(record);
      break;
    case XLOG_HASH_SPLIT_COMPLETE:
      hash_xlog_split_complete(record);
      break;
    case XLOG_HASH_MOVE_PAGE_CONTENTS:
      hash_xlog_move_page_contents(record);
      break;
    case XLOG_HASH_SQUEEZE_PAGE:
      hash_xlog_squeeze_page(record);
      break;
    case XLOG_HASH_DELETE:
      hash_xlog_delete(record);
      break;
    case XLOG_HASH_SPLIT_CLEANUP:
      hash_xlog_split_cleanup(record);
      break;
    case XLOG_HASH_UPDATE_META_PAGE:
      hash_xlog_update_meta_page(record);
      break;
    case XLOG_HASH_VACUUM_ONE_PAGE:
      hash_xlog_vacuum_one_page(record);
      break;
    default:
      throw elog(24, $c, 1086, 'hash_redo')("hash_redo: unknown op code %u", info);
  }
}

/** Mask a hash page before performing consistency checks on it. */
export function hash_mask(pagedata: Ptr, blkno: BlockNumber): void {
  const page: Ptr = pagedata;
  let opaque: HashPageOpaqueData = null;
  let pagetype: number = 0;
  mask_page_lsn_and_checksum(page);
  mask_page_hint_bits(page);
  mask_unused_space(page);
  opaque = HashPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  pagetype = opaque.hasho_flag & LH_PAGE_TYPE;
  if (pagetype === LH_UNUSED_PAGE) {
    // Mask everything on a UNUSED page.
    mask_page_content(page);
  } else if (pagetype === LH_BUCKET_PAGE || pagetype === LH_OVERFLOW_PAGE) {
    // In hash bucket and overflow pages, it is possible to modify the
    // LP_FLAGS without emitting any WAL record. Hence, mask the line
    // pointer flags. See hashgettuple(), _hash_kill_items() for details.
    mask_lp_flags(page);
  }
  // It is possible that the hint bit LH_PAGE_HAS_DEAD_TUPLES may remain
  // unlogged. So, mask it. See _hash_kill_items() for details.
  opaque.hasho_flag &= ~LH_PAGE_HAS_DEAD_TUPLES;
}

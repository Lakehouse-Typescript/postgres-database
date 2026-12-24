// generic_xlog.c
//  Implementation of generic xlog records.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/access/transam/generic_xlog.c
import { mask_page_lsn_and_checksum, mask_unused_space } from '../common/bufmask.ts';
import { wal_level } from './xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterBufData, XLogRegisterBuffer } from './xloginsert.ts';
import { XLogRecGetBlockData } from './xlogreader.ts';
import { XLogReadBufferForRedo } from './xlogutils.ts';
import { MarkBufferDirty, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { GENERIC_XLOG_FULL_IMAGE, MAX_GENERIC_XLOG_PAGES } from '../../../include/access/generic_xlog.ts';
import { RM_GENERIC_ID } from '../../../include/access/rmgr.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { REGBUF_FORCE_IMAGE, REGBUF_STANDARD } from '../../../include/access/xloginsert.ts';
import { BLK_NEEDS_REDO } from '../../../include/access/xlogutils.ts';
import { PGIOAlignedBlock } from '../../../include/c.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BufferGetPage, BufferIsValid } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageSetLSN } from '../../../include/storage/bufpage.inline.ts';
import { Arr, Layout, Mem, Ptr, Struct, allocArray, elemAt, memOf, memcpy, memset, newBytes, offOf, peek, poke, ptrTo, scalarBox, setArr, subArr, zeroArr } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { XLogRedoAction } from '../../../include/access/xlogutils.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const MATCH_THRESHOLD = 4;

/** Struct of generic xlog data for single page */
export class GenericXLogPageData extends Struct {
  /** registered buffer */
  buffer: Buffer = 0;
  /** flags for this buffer */
  flags: number = 0;
  /** space consumed in delta field */
  deltaLen: number = 0;
  image: Ptr = null;
  /** delta between page images */
  delta: Ptr = newBytes(8200);
  $copy(s: any): void { this.buffer = s.buffer; this.flags = s.flags; this.deltaLen = s.deltaLen; this.image = s.image; setArr(this.delta, s.delta, 8200); }
  $clear(): void { this.buffer = 0; this.flags = 0; this.deltaLen = 0; this.image = null; zeroArr(this.delta, "mem", 8200, null); }
  static at(p: GenericXLogPageData, i: number): GenericXLogPageData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8224;
  static $layout: Layout = [["buffer", 0, "i32", 0], ["flags", 4, "i32", 0], ["deltaLen", 8, "i32", 0], ["image", 16, "ptr", 0], ["delta", 24, "mem[]", 8200]];
}

/**
 * State of generic xlog record construction.  Must be allocated at an I/O
 * aligned address.
 */
export class GenericXLogState extends Struct {
  images: PGIOAlignedBlock = PGIOAlignedBlock.array(4);
  pages: GenericXLogPageData[] = allocArray(GenericXLogPageData, 4);
  isLogged: boolean = false;
  $copy(s: any): void { setArr(this.images, s.images, 4); setArr(this.pages, s.pages, 4); this.isLogged = s.isLogged; }
  $clear(): void { zeroArr(this.images, "mem", 4, null); zeroArr(this.pages, "obj", 4, null); this.isLogged = false; }
  static at(p: GenericXLogState, i: number): GenericXLogState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 69632;
  static $layout: Layout = [["images", 0, "mem[]", 4, () => PGIOAlignedBlock], ["pages", 32768, "obj[]", 4, () => GenericXLogPageData], ["isLogged", 65664, "bool", 0]];
}

/** For error reports. */
const $c = 'generic_xlog.c';

// Internally, a delta between pages consists of a set of fragments.  Each
// fragment represents changes made in a given region of a page.  A fragment
// is made up as follows:
//
// - offset of page region (OffsetNumber)
// - length of page region (OffsetNumber)
// - data - the data to place into the region ('length' number of bytes)
//
// Unchanged regions of a page are not represented in its delta.  As a result,
// a delta can be more compact than the full page image.  But having an
// unchanged region between two fragments that is smaller than the fragment
// header (offset+length) does not pay off in terms of the overall size of
// the delta.  For this reason, we merge adjacent fragments if the unchanged
// region between them is <= MATCH_THRESHOLD bytes.
//
// We do not bother to merge fragments across the "lower" and "upper" parts
// of a page; it's very seldom the case that pd_lower and pd_upper are within
// MATCH_THRESHOLD bytes of each other, and handling that infrequent case
// would complicate and slow down the delta-computation code unduly.
// Therefore, the worst-case delta size includes two fragment headers plus
// a full page's worth of data.

// Struct of generic xlog data for single page

// registered buffer

// flags for this buffer

// space consumed in delta field

// copy of page image for modification, do not
// do it in-place to have aligned memory chunk

// delta between page images

// State of generic xlog record construction.  Must be allocated at an I/O
// aligned address.

// Page images (properly aligned, must be first)

// Info about each page, see above

/**
 * Write next fragment into pageData's delta.
 *
 * The fragment has the given offset and length, and data points to the
 * actual data (of length length).
 */
export function writeFragment(pageData: GenericXLogPageData, offset_in: OffsetNumber, length_in: OffsetNumber, data: Ptr): void {
  let $tmp: Ptr;
  const offset = scalarBox("u16", offset_in);
  const length = scalarBox("u16", length_in);
  let ptr$: Mem = memOf($tmp = pageData.delta.$add(pageData.deltaLen)), ptr = offOf($tmp);
  // Verify we have enough space
  // Write fragment data
  poke(ptrTo(ptr$, ptr), "u16", offset[0]);
  ptr += 2;
  poke(ptrTo(ptr$, ptr), "u16", length[0]);
  ptr += 2;
  memcpy(ptrTo(ptr$, ptr), data, length[0]);
  ptr += length[0];
  pageData.deltaLen = ptr - pageData.delta.$o | 0;
}

/**
 * Compute the XLOG fragments needed to transform a region of curpage into the
 * corresponding region of targetpage, and append them to pageData's delta
 * field.  The region to transform runs from targetStart to targetEnd-1.
 * Bytes in curpage outside the range validStart to validEnd-1 should be
 * considered invalid, and always overwritten with target data.
 *
 * This function is a hot spot, so it's worth being as tense as possible
 * about the data-matching loops.
 */
export function computeRegionDelta(pageData: GenericXLogPageData, curpage: Ptr, targetpage: Ptr, targetStart: number, targetEnd: number, validStart: number, validEnd: number): void {
  let i: number = 0;
  let loopEnd: number = 0;
  let fragmentBegin: number = -1;
  let fragmentEnd: number = -1;
  // Deal with any invalid start region by including it in first fragment
  if (validStart > targetStart) {
    fragmentBegin = targetStart;
    targetStart = validStart;
  }
  // We'll deal with any invalid end region after the main loop
  loopEnd = targetEnd < validEnd ? targetEnd : validEnd;
  // Examine all the potentially matchable bytes
  i = targetStart;
  while (i < loopEnd) {
    if (curpage.$m.i8[curpage.$o + i] !== targetpage.$m.i8[targetpage.$o + i]) {
      // On unmatched byte, start new fragment if not already in one
      if (fragmentBegin < 0) {
        fragmentBegin = i;
      }
      // Mark unmatched-data endpoint as uncertain
      fragmentEnd = -1;
      // Extend the fragment as far as possible in a tight loop
      i++;
      while (i < loopEnd && curpage.$m.i8[curpage.$o + i] !== targetpage.$m.i8[targetpage.$o + i]) {
        i++;
      }
      if (i >= loopEnd) {
        break;
      }
    }
    // Found a matched byte, so remember end of unmatched fragment
    fragmentEnd = i;
    // Extend the match as far as possible in a tight loop.  (On typical
    // workloads, this inner loop is the bulk of this function's runtime.)
    i++;
    while (i < loopEnd && curpage.$m.i8[curpage.$o + i] === targetpage.$m.i8[targetpage.$o + i]) {
      i++;
    }
    // There are several possible cases at this point:
    //
    // 1. We have no unwritten fragment (fragmentBegin < 0).  There's
    // nothing to write; and it doesn't matter what fragmentEnd is.
    //
    // 2. We found more than MATCH_THRESHOLD consecutive matching bytes.
    // Dump out the unwritten fragment, stopping at fragmentEnd.
    //
    // 3. The match extends to loopEnd.  We'll do nothing here, exit the
    // loop, and then dump the unwritten fragment, after merging it with
    // the invalid end region if any.  If we don't so merge, fragmentEnd
    // establishes how much the final writeFragment call needs to write.
    //
    // 4. We found an unmatched byte before loopEnd.  The loop will repeat
    // and will enter the unmatched-byte stanza above.  So in this case
    // also, it doesn't matter what fragmentEnd is.  The matched bytes
    // will get merged into the continuing unmatched fragment.
    //
    // Only in case 3 do we reach the bottom of the loop with a meaningful
    // fragmentEnd value, which is why it's OK that we unconditionally
    // assign "fragmentEnd = i" above.
    if (fragmentBegin >= 0 && i - fragmentEnd > MATCH_THRESHOLD) {
      writeFragment(pageData, fragmentBegin & 0xffff, fragmentEnd - fragmentBegin & 0xffff, targetpage.$add(fragmentBegin));
      fragmentBegin = -1;
      fragmentEnd = -1; // not really necessary
    }
  }
  // Deal with any invalid end region by including it in final fragment
  if (loopEnd < targetEnd) {
    if (fragmentBegin < 0) {
      fragmentBegin = loopEnd;
    }
    fragmentEnd = targetEnd;
  }
  // Write final fragment if any
  if (fragmentBegin >= 0) {
    if (fragmentEnd < 0) {
      fragmentEnd = targetEnd;
    }
    writeFragment(pageData, fragmentBegin & 0xffff, fragmentEnd - fragmentBegin & 0xffff, targetpage.$add(fragmentBegin));
  }
}

/**
 * Compute the XLOG delta record needed to transform curpage into targetpage,
 * and store it in pageData's delta field.
 */
export function computeDelta(pageData: GenericXLogPageData, curpage: Ptr, targetpage: Ptr): void {
  const targetLower: number = PageHeaderData.of(targetpage).pd_lower;
  const targetUpper: number = PageHeaderData.of(targetpage).pd_upper;
  const curLower: number = PageHeaderData.of(curpage).pd_lower;
  const curUpper: number = PageHeaderData.of(curpage).pd_upper;
  pageData.deltaLen = 0;
  // Compute delta records for lower part of page ...
  computeRegionDelta(pageData, curpage, targetpage, 0, targetLower, 0, curLower);
  // ... and for upper part, ignoring what's between
  computeRegionDelta(pageData, curpage, targetpage, targetUpper, BLCKSZ, curUpper, BLCKSZ);
  // If xlog debug is enabled, then check produced delta.  Result of delta
  // application to curpage should be equivalent to targetpage.
}

/** Start new generic xlog record for modifications to specified relation. */
export function GenericXLogStart(relation: RelationData): GenericXLogState {
  let state_: GenericXLogState = null;
  let i: number = 0;
  state_ = new GenericXLogState();
  state_.isLogged = relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0);
  for (i = 0; i < MAX_GENERIC_XLOG_PAGES; i++) {
    state_.pages[i].image = PGIOAlignedBlock.at(state_.images, i).data;
    state_.pages[i].buffer = InvalidBuffer;
  }
  return state_;
}

/**
 * Register new buffer for generic xlog record.
 *
 * Returns pointer to the page's image in the GenericXLogState, which
 * is what the caller should modify.
 *
 * If the buffer is already registered, just return its existing entry.
 * (It's not very clear what to do with the flags in such a case, but
 * for now we stay with the original flags.)
 */
export function GenericXLogRegisterBuffer(state_: GenericXLogState, buffer: Buffer, flags: number): Ptr {
  let block_id: number = 0;
  // Search array for existing entry or first unused slot
  for (block_id = 0; block_id < MAX_GENERIC_XLOG_PAGES; block_id++) {
    const page: GenericXLogPageData = state_.pages[block_id];
    if (page.buffer === 0) {
      // Empty slot, so use it (there cannot be a match later)
      page.buffer = buffer;
      page.flags = flags;
      memcpy(page.image, BufferGetPage(buffer), BLCKSZ);
      return page.image;
    } else if (page.buffer === buffer) {
      // Buffer is already registered.  Just return the image, which is
      // already prepared.
      return page.image;
    }
  }
  throw elog(21, $c, 326, 'GenericXLogRegisterBuffer')("maximum number %d of generic xlog buffers is exceeded", 4);
  // keep compiler quiet
  return null;
}

/**
 * Apply changes represented by GenericXLogState to the actual buffers,
 * and emit a generic xlog record.
 */
export function GenericXLogFinish(state_: GenericXLogState): XLogRecPtr {
  let lsn: XLogRecPtr = 0;
  let i: number = 0;
  if (state_.isLogged) {
    // Logged relation: make xlog record in critical section.
    XLogBeginInsert();
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    // Compute deltas if necessary, write changes to buffers, mark buffers
    // dirty, and register changes.
    for (i = 0; i < MAX_GENERIC_XLOG_PAGES; i++) {
      const pageData: GenericXLogPageData = state_.pages[i];
      let page: Ptr = null;
      let pageHeader: PageHeaderData = null;
      if (pageData.buffer === 0) {
        continue;
      }
      page = BufferGetPage(pageData.buffer);
      pageHeader = PageHeaderData.of(pageData.image);
      // Compute delta while we still have both the unmodified page and
      // the new image. Not needed if we are logging the full image.
      if ((pageData.flags & GENERIC_XLOG_FULL_IMAGE) === 0) {
        computeDelta(pageData, page, pageData.image);
      }
      // Apply the image, being careful to zero the "hole" between
      // pd_lower and pd_upper in order to avoid divergence between
      // actual page state and what replay would produce.
      memcpy(page, pageData.image, pageHeader.pd_lower);
      memset(page.$add(pageHeader.pd_lower), 0, pageHeader.pd_upper - pageHeader.pd_lower);
      memcpy(page.$add(pageHeader.pd_upper), pageData.image.$add(pageHeader.pd_upper), BLCKSZ - pageHeader.pd_upper);
      MarkBufferDirty(pageData.buffer);
      if (pageData.flags & GENERIC_XLOG_FULL_IMAGE) {
        XLogRegisterBuffer(i & 0xff, pageData.buffer, REGBUF_FORCE_IMAGE | REGBUF_STANDARD);
      } else {
        XLogRegisterBuffer(i & 0xff, pageData.buffer, REGBUF_STANDARD);
        XLogRegisterBufData(i & 0xff, pageData.delta, pageData.deltaLen >>> 0);
      }
    }
    // Insert xlog record
    lsn = XLogInsert(RM_GENERIC_ID, 0);
    // Set LSN
    for (i = 0; i < MAX_GENERIC_XLOG_PAGES; i++) {
      const pageData: GenericXLogPageData = state_.pages[i];
      if (pageData.buffer === 0) {
        continue;
      }
      PageSetLSN(BufferGetPage(pageData.buffer), lsn);
    }
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
  } else {
    // Unlogged relation: skip xlog-related stuff
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    for (i = 0; i < MAX_GENERIC_XLOG_PAGES; i++) {
      const pageData: GenericXLogPageData = state_.pages[i];
      if (pageData.buffer === 0) {
        continue;
      }
      memcpy(BufferGetPage(pageData.buffer), pageData.image, BLCKSZ);
      // We don't worry about zeroing the "hole" in this case
      MarkBufferDirty(pageData.buffer);
    }
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
    // We don't have a LSN to return, in this case
    lsn = InvalidXLogRecPtr;
  }
  pfree(state_);
  return lsn;
}

/**
 * Abort generic xlog record construction.  No changes are applied to buffers.
 *
 * Note: caller is responsible for releasing locks/pins on buffers, if needed.
 */
export function GenericXLogAbort(state_: GenericXLogState): void {
  pfree(state_);
}

/** Apply delta to given page image. */
export function applyPageRedo(page: Ptr, delta: Ptr, deltaSize: number): void {
  let ptr$: Mem = memOf(delta), ptr = offOf(delta);
  const end: Ptr = delta.$add(deltaSize);
  while (ptr < end.$o) {
    const offset = scalarBox("u16", 0);
    const length = scalarBox("u16", 0);
    offset[0] = peek(ptrTo(ptr$, ptr), "u16");
    ptr += 2;
    length[0] = peek(ptrTo(ptr$, ptr), "u16");
    ptr += 2;
    memcpy(page.$add(offset[0]), ptrTo(ptr$, ptr), length[0]);
    ptr += length[0];
  }
}

/** Redo function for generic xlog record. */
export function generic_redo(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  let block_id: number = 0;
  // Protect limited size of buffers[] array
  const buffers = new Int32Array(4);
  // Iterate over blocks
  for (block_id = 0; block_id <= record.record.max_block_id; block_id++) {
    let action: XLogRedoAction = 0;
    if (!(record.record.max_block_id >= block_id && record.record.blocks[block_id].in_use)) {
      buffers[block_id] = InvalidBuffer;
      continue;
    }
    action = XLogReadBufferForRedo(record, block_id, subArr(buffers, block_id));
    // Apply redo to given block if needed
    if (action === BLK_NEEDS_REDO) {
      let page: Ptr = null;
      let pageHeader: PageHeaderData = null;
      let blockDelta: Ptr = null;
      const blockDeltaSize = [0];
      page = BufferGetPage(buffers[block_id]);
      blockDelta = XLogRecGetBlockData(record, block_id, blockDeltaSize);
      applyPageRedo(page, blockDelta, blockDeltaSize[0]);
      // Since the delta contains no information about what's in the
      // "hole" between pd_lower and pd_upper, set that to zero to
      // ensure we produce the same page state that application of the
      // logged action by GenericXLogFinish did.
      pageHeader = PageHeaderData.of(page);
      memset(page.$add(pageHeader.pd_lower), 0, pageHeader.pd_upper - pageHeader.pd_lower);
      PageSetLSN(page, lsn);
      MarkBufferDirty(buffers[block_id]);
    }
  }
  // Changes are done: unlock and release all buffers
  for (block_id = 0; block_id <= record.record.max_block_id; block_id++) {
    if (BufferIsValid(buffers[block_id])) {
      UnlockReleaseBuffer(buffers[block_id]);
    }
  }
}

/** Mask a generic page before performing consistency checks on it. */
export function generic_mask(page: Ptr, blkno: BlockNumber): void {
  mask_page_lsn_and_checksum(page);
  mask_unused_space(page);
}

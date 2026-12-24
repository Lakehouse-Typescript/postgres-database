// freespace.c
//   POSTGRES free space map for quickly finding free space in relations
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/storage/freespace/freespace.c
//
//
// NOTES:
//
// Free Space Map keeps track of the amount of free space on pages, and
// allows quickly searching for a page with enough free space. The FSM is
// stored in a dedicated relation fork of all heap relations, and those
// index access methods that need it (see also indexfsm.c). See README for
// more information.
import { DataChecksumsEnabled, wal_level, wal_log_hints } from '../../access/transam/xlog.ts';
import { log_newpage_buffer } from '../../access/transam/xloginsert.ts';
import { InRecovery, XLogReadBufferExtended } from '../../access/transam/xlogutils.ts';
import { BufferBeginSetHintBits, BufferFinishSetHintBits, ExtendBufferedRelTo, MarkBufferDirty, MarkBufferDirtyHint, ReadBufferExtended, RelationGetNumberOfBlocksInFork, ReleaseBuffer, UnlockReleaseBuffer } from '../buffer/bufmgr.ts';
import { fsm_get_avail, fsm_get_max_avail, fsm_search_avail, fsm_set_avail, fsm_truncate_avail } from './fsmpage.ts';
import { PageInit } from '../page/bufpage.ts';
import { smgrexists, smgrnblocks } from '../smgr/smgr.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { FSM_FORKNUM, MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BlockNumberIsValid } from '../../../include/storage/block.inline.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BUFFER_LOCK_EXCLUSIVE, BUFFER_LOCK_SHARE, BUFFER_LOCK_UNLOCK, BufferManagerRelation, EB_CLEAR_SIZE_CACHE, EB_CREATE_FORK_IF_NEEDED, RBM_ZERO_ON_ERROR } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageGetContents, PageIsNew } from '../../../include/storage/bufpage.inline.ts';
import { FSMPageData, SlotsPerFSMPage } from '../../../include/storage/fsm_internals.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { RelationGetSmgr } from '../../../include/utils/rel.inline.ts';
import { Arr, Layout, Ptr, Struct, elemAt, setPlain, struct } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { SMgrRelationData } from '../../../include/storage/smgr.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const FSM_ROOT_LEVEL = 2;
export const MaxFSMRequestSize = 8160;
export const FSM_CAT_STEP = 32;
export const FSM_TREE_DEPTH = 3;
export const FSM_BOTTOM_LEVEL = 0;

/**
 * The internal FSM routines work on a logical addressing scheme. Each
 * level of the tree can be thought of as a separately addressable file.
 */
export class FSMAddress extends Struct {
  /** level */
  level: number = 0;
  /** page number within the level */
  logpageno: number = 0;
  $copy(s: any): void { this.level = s.level; this.logpageno = s.logpageno; }
  $clear(): void { this.level = 0; this.logpageno = 0; }
  static at(p: FSMAddress, i: number): FSMAddress { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["level", 0, "i32", 0], ["logpageno", 4, "i32", 0]];
}

/** For error reports. */
const $c = 'freespace.c';

// We use just one byte to store the amount of free space on a page, so we
// divide the amount of free space a page can have into 256 different
// categories. The highest category, 255, represents a page with at least
// MaxFSMRequestSize bytes of free space, and the second highest category
// represents the range from 254 * FSM_CAT_STEP, inclusive, to
// MaxFSMRequestSize, exclusive.
//
// MaxFSMRequestSize depends on the architecture and BLCKSZ, but assuming
// default 8k BLCKSZ, and that MaxFSMRequestSize is 8164 bytes, the
// categories look like this:
//
//
// Range   Category
// 0  - 31   0
// 32  - 63   1
// ...    ...  ...
// 8096 - 8127 253
// 8128 - 8163 254
// 8164 - 8192 255
//
// The reason that MaxFSMRequestSize is special is that if MaxFSMRequestSize
// isn't equal to a range boundary, a page with exactly MaxFSMRequestSize
// bytes of free space wouldn't satisfy a request for MaxFSMRequestSize
// bytes. If there isn't more than MaxFSMRequestSize bytes of free space on a
// completely empty page, that would mean that we could never satisfy a
// request of exactly MaxFSMRequestSize bytes.
// Depth of the on-disk tree. We need to be able to address 2^32-1 blocks,
// and 1626 is the smallest number that satisfies X^3 >= 2^32-1. Likewise,
// 256 is the smallest number that satisfies X^4 >= 2^32-1. In practice,
// this means that 4096 bytes is the smallest BLCKSZ that we can get away
// with a 3-level tree, and 512 is the smallest we support.
// The internal FSM routines work on a logical addressing scheme. Each
// level of the tree can be thought of as a separately addressable file.
// level
// page number within the level
// Address of the root page.
export const FSM_ROOT_ADDRESS: FSMAddress = struct(FSMAddress, { level: FSM_ROOT_LEVEL, logpageno: 0 });

// functions to navigate the tree

// functions to convert amount of free space to a FSM category

// workhorse functions for various operations

// Public API

/**
 * GetPageWithFreeSpace - try to find a page in the given relation with
 *   at least the specified amount of free space.
 *
 * If successful, return the block number; if not, return InvalidBlockNumber.
 *
 * The caller must be prepared for the possibility that the returned page
 * will turn out to have too little space available by the time the caller
 * gets a lock on it.  In that case, the caller should report the actual
 * amount of free space available on that page and then try again (see
 * RecordAndGetPageWithFreeSpace).  If InvalidBlockNumber is returned,
 * extend the relation.
 *
 * This can trigger FSM updates if any FSM entry is found to point to a block
 * past the end of the relation.
 */
export function GetPageWithFreeSpace(rel: RelationData, spaceNeeded: number): BlockNumber {
  const min_cat: number = fsm_space_needed_to_cat(spaceNeeded);
  return fsm_search(rel, min_cat);
}

/**
 * RecordAndGetPageWithFreeSpace - update info about a page and try again.
 *
 * We provide this combo form to save some locking overhead, compared to
 * separate RecordPageWithFreeSpace + GetPageWithFreeSpace calls. There's
 * also some effort to return a page close to the old page; if there's a
 * page with enough free space on the same FSM page where the old one page
 * is located, it is preferred.
 */
export function RecordAndGetPageWithFreeSpace(rel: RelationData, oldPage: BlockNumber, oldSpaceAvail: number, spaceNeeded: number): BlockNumber {
  const old_cat: number = fsm_space_avail_to_cat(oldSpaceAvail);
  const search_cat: number = fsm_space_needed_to_cat(spaceNeeded);
  const slot = [0];
  let search_slot: number = 0;
  let addr = new FSMAddress();
  // Get the location of the FSM byte representing the heap block
  addr.$set(fsm_get_location(oldPage, slot));
  search_slot = fsm_set_and_search(rel, addr.$clone(), slot[0], old_cat & 0xff, search_cat & 0xff);
  // If fsm_set_and_search found a suitable new block, return that.
  // Otherwise, search as usual.
  if (search_slot !== -1) {
    const blknum: BlockNumber = fsm_get_heap_blk(addr.$clone(), search_slot & 0xffff);
    // Check that the blknum is actually in the relation. Don't try to
    // update the FSM in that case, just fall back to the other case
    if (fsm_does_block_exist(rel, blknum)) {
      return blknum;
    }
  }
  return fsm_search(rel, search_cat & 0xff);
}

/**
 * RecordPageWithFreeSpace - update info about a page.
 *
 * Note that if the new spaceAvail value is higher than the old value stored
 * in the FSM, the space might not become visible to searchers until the next
 * FreeSpaceMapVacuum call, which updates the upper level pages.
 */
export function RecordPageWithFreeSpace(rel: RelationData, heapBlk: BlockNumber, spaceAvail: number): void {
  const new_cat: number = fsm_space_avail_to_cat(spaceAvail);
  const slot = [0];
  let addr = new FSMAddress();
  // Get the location of the FSM byte representing the heap block
  addr.$set(fsm_get_location(heapBlk, slot));
  fsm_set_and_search(rel, addr.$clone(), slot[0], new_cat & 0xff, 0);
}

/**
 * XLogRecordPageWithFreeSpace - like RecordPageWithFreeSpace, for use in
 *   WAL replay
 */
export function XLogRecordPageWithFreeSpace(rlocator: RelFileLocator, heapBlk: BlockNumber, spaceAvail: number): void {
  const new_cat: number = fsm_space_avail_to_cat(spaceAvail);
  const slot = [0];
  let blkno: BlockNumber = 0;
  let buf: Buffer = 0;
  let page: Ptr = null;
  let addr = new FSMAddress();
  // Get the location of the FSM byte representing the heap block
  addr.$set(fsm_get_location(heapBlk, slot));
  blkno = fsm_logical_to_physical(addr.$clone());
  // If the page doesn't exist already, extend
  buf = XLogReadBufferExtended(setPlain(RelFileLocator.alloc(), rlocator, 12), FSM_FORKNUM, blkno, RBM_ZERO_ON_ERROR, InvalidBuffer);
  LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
  page = BufferGetPage(buf);
  if (PageIsNew(page)) {
    PageInit(page, BLCKSZ, 0);
  }
  if (fsm_set_avail(page, slot[0], new_cat & 0xff)) {
    MarkBufferDirtyHint(buf, false);
  }
  UnlockReleaseBuffer(buf);
}

/**
 * GetRecordedFreeSpace - return the amount of free space on a particular page,
 *   according to the FSM.
 */
export function GetRecordedFreeSpace(rel: RelationData, heapBlk: BlockNumber): number {
  const slot = [0];
  let buf: Buffer = 0;
  let cat: number = 0;
  let addr = new FSMAddress();
  // Get the location of the FSM byte representing the heap block
  addr.$set(fsm_get_location(heapBlk, slot));
  buf = fsm_readbuf(rel, addr.$clone(), false);
  if (!BufferIsValid(buf)) {
    return 0;
  }
  cat = fsm_get_avail(BufferGetPage(buf), slot[0]);
  ReleaseBuffer(buf);
  return fsm_space_cat_to_avail(cat);
}

/**
 * FreeSpaceMapPrepareTruncateRel - prepare for truncation of a relation.
 *
 * nblocks is the new size of the heap.
 *
 * Return the number of blocks of new FSM.
 * If it's InvalidBlockNumber, there is nothing to truncate;
 * otherwise the caller is responsible for calling smgrtruncate()
 * to truncate the FSM pages, and FreeSpaceMapVacuumRange()
 * to update upper-level pages in the FSM.
 */
export function FreeSpaceMapPrepareTruncateRel(rel: RelationData, nblocks: BlockNumber): BlockNumber {
  let new_nfsmblocks: BlockNumber = 0;
  const first_removed_slot = [0];
  let buf: Buffer = 0;
  // If no FSM has been created yet for this relation, there's nothing to
  // truncate.
  if (!smgrexists(RelationGetSmgr(rel), FSM_FORKNUM)) {
    return InvalidBlockNumber;
  }
  let first_removed_address = new FSMAddress();
  // Get the location in the FSM of the first removed heap block
  first_removed_address.$set(fsm_get_location(nblocks, first_removed_slot));
  // Zero out the tail of the last remaining FSM page. If the slot
  // representing the first removed heap block is at a page boundary, as the
  // first slot on the FSM page that first_removed_address points to, we can
  // just truncate that page altogether.
  if (first_removed_slot[0] > 0) {
    buf = fsm_readbuf(rel, first_removed_address.$clone(), false);
    if (!BufferIsValid(buf)) {
      return InvalidBlockNumber;
    }
    // nothing to do; the FSM was already
    // smaller
    LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
    // NO EREPORT(ERROR) from here till changes are logged
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    fsm_truncate_avail(BufferGetPage(buf), first_removed_slot[0]);
    // This change is non-critical, because fsm_does_block_exist() would
    // stop us from returning a truncated-away block.  However, since this
    // may remove up to SlotsPerFSMPage slots, it's nice to avoid the cost
    // of that many fsm_does_block_exist() rejections.  Use a full
    // MarkBufferDirty(), not MarkBufferDirtyHint().
    MarkBufferDirty(buf);
    // WAL-log like MarkBufferDirtyHint() might have done, just to avoid
    // differing from the rest of the file in this respect.  This is
    // optional; see README mention of full page images.  XXX consider
    // XLogSaveBufferForHint() for even closer similarity.
    //
    // A higher-level operation calls us at WAL replay.  If we crash
    // before the XLOG_SMGR_TRUNCATE flushes to disk, main fork length has
    // not changed, and our fork remains valid.  If we crash after that
    // flush, redo will return here.
    if (!InRecovery && (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) && (wal_log_hints || DataChecksumsEnabled())) {
      log_newpage_buffer(buf, false);
    }
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
    UnlockReleaseBuffer(buf);
    new_nfsmblocks = (fsm_logical_to_physical(first_removed_address.$clone()) + 1) >>> 0;
  } else {
    new_nfsmblocks = fsm_logical_to_physical(first_removed_address.$clone());
    if (smgrnblocks(RelationGetSmgr(rel), FSM_FORKNUM) <= new_nfsmblocks) {
      return InvalidBlockNumber;
    }
    // nothing to do; the FSM was already
    // smaller
  }
  return new_nfsmblocks;
}

/**
 * FreeSpaceMapVacuum - update upper-level pages in the rel's FSM
 *
 * We assume that the bottom-level pages have already been updated with
 * new free-space information.
 */
export function FreeSpaceMapVacuum(rel: RelationData): void {
  const dummy = [false];
  // Recursively scan the tree, starting at the root
  fsm_vacuum_page(rel, FSM_ROOT_ADDRESS.$clone(), 0, InvalidBlockNumber, dummy);
}

/**
 * FreeSpaceMapVacuumRange - update upper-level pages in the rel's FSM
 *
 * As above, but assume that only heap pages between start and end-1 inclusive
 * have new free-space information, so update only the upper-level slots
 * covering that block range.  end == InvalidBlockNumber is equivalent to
 * "all the rest of the relation".
 */
export function FreeSpaceMapVacuumRange(rel: RelationData, start: BlockNumber, end: BlockNumber): void {
  const dummy = [false];
  // Recursively scan the tree, starting at the root
  if (end > start) {
    fsm_vacuum_page(rel, FSM_ROOT_ADDRESS.$clone(), start, end, dummy);
  }
}

// Internal routines

/** Return category corresponding x bytes of free space */
export function fsm_space_avail_to_cat(avail: number): number {
  let cat: number = 0;
  if (avail >= MaxFSMRequestSize) {
    return 255;
  }
  cat = Math.trunc(avail / FSM_CAT_STEP) | 0;
  // The highest category, 255, is reserved for MaxFSMRequestSize bytes or
  // more.
  if (cat > 254) {
    cat = 254;
  }
  return cat & 0xff;
}

/**
 * Return the lower bound of the range of free space represented by given
 * category.
 */
export function fsm_space_cat_to_avail(cat: number): number {
  // The highest category represents exactly MaxFSMRequestSize bytes.
  if (cat === 255) {
    return MaxFSMRequestSize;
  } else {
    return cat * FSM_CAT_STEP;
  }
}

/**
 * Which category does a page need to have, to accommodate x bytes of data?
 * While fsm_space_avail_to_cat() rounds down, this needs to round up.
 */
export function fsm_space_needed_to_cat(needed: number): number {
  let cat: number = 0;
  // Can't ask for more space than the highest category represents
  if (needed > MaxFSMRequestSize) {
    throw elog(21, $c, 438, 'fsm_space_needed_to_cat')("invalid FSM request size %zu", needed);
  }
  if (needed === 0) {
    return 1;
  }
  cat = Math.trunc((needed + FSM_CAT_STEP - 1) / FSM_CAT_STEP) | 0;
  if (cat > 255) {
    cat = 255;
  }
  return cat & 0xff;
}

/** Returns the physical block number of a FSM page */
export function fsm_logical_to_physical(addr: FSMAddress): BlockNumber {
  let pages: BlockNumber = 0;
  let leafno: number = 0;
  let l: number = 0;
  // Calculate the logical page number of the first leaf page below the
  // given page.
  leafno = addr.logpageno;
  for (l = 0; l < addr.level; l++) {
    leafno = leafno * SlotsPerFSMPage | 0;
  }
  // Count upper level nodes required to address the leaf page
  pages = 0;
  for (l = 0; l < FSM_TREE_DEPTH; l++) {
    pages = (pages + (leafno + 1 >>> 0)) >>> 0;
    leafno = Math.trunc(leafno / SlotsPerFSMPage) | 0;
  }
  // If the page we were asked for wasn't at the bottom level, subtract the
  // additional lower level pages we counted above.
  pages = (pages - (addr.level >>> 0)) >>> 0;
  // Turn the page count into 0-based block number
  return (pages - 1) >>> 0;
}

/** Return the FSM location corresponding to given heap block. */
export function fsm_get_location(heapblk: BlockNumber, slot: Arr<number>): FSMAddress {
  const addr = new FSMAddress();
  addr.level = FSM_BOTTOM_LEVEL;
  addr.logpageno = Math.trunc(heapblk / SlotsPerFSMPage) | 0;
  slot[0] = heapblk % SlotsPerFSMPage & 0xffff;
  return addr;
}

/** Return the heap block number corresponding to given location in the FSM. */
export function fsm_get_heap_blk(addr: FSMAddress, slot: number): BlockNumber {
  return (addr.logpageno >>> 0) * SlotsPerFSMPage + slot >>> 0;
}

/**
 * Given a logical address of a child page, get the logical page number of
 * the parent, and the slot within the parent corresponding to the child.
 */
export function fsm_get_parent(child: FSMAddress, slot: Arr<number>): FSMAddress {
  const parent = new FSMAddress();
  parent.level = child.level + 1;
  parent.logpageno = Math.trunc(child.logpageno / SlotsPerFSMPage) | 0;
  slot[0] = child.logpageno % SlotsPerFSMPage & 0xffff;
  return parent;
}

/**
 * Given a logical address of a parent page and a slot number, get the
 * logical address of the corresponding child page.
 */
export function fsm_get_child(parent: FSMAddress, slot: number): FSMAddress {
  const child = new FSMAddress();
  child.level = parent.level - 1;
  child.logpageno = parent.logpageno * SlotsPerFSMPage + slot | 0;
  return child;
}

/**
 * Read a FSM page.
 *
 * If the page doesn't exist, InvalidBuffer is returned, or if 'extend' is
 * true, the FSM file is extended.
 */
export function fsm_readbuf(rel: RelationData, addr: FSMAddress, extend: boolean): Buffer {
  const blkno: BlockNumber = fsm_logical_to_physical(addr.$clone());
  let buf: Buffer = 0;
  const reln: SMgrRelationData = RelationGetSmgr(rel);
  // If we haven't cached the size of the FSM yet, check it first.  Also
  // recheck if the requested block seems to be past end, since our cached
  // value might be stale.  (We send smgr inval messages on truncation, but
  // not on extension.)
  if (reln.smgr_cached_nblocks[FSM_FORKNUM] === InvalidBlockNumber || blkno >= reln.smgr_cached_nblocks[FSM_FORKNUM]) {
    // Invalidate the cache so smgrnblocks asks the kernel.
    reln.smgr_cached_nblocks[FSM_FORKNUM] = InvalidBlockNumber;
    if (smgrexists(reln, FSM_FORKNUM)) {
      smgrnblocks(reln, FSM_FORKNUM);
    } else {
      reln.smgr_cached_nblocks[FSM_FORKNUM] = 0;
    }
  }
  // For reading we use ZERO_ON_ERROR mode, and initialize the page if
  // necessary.  The FSM information is not accurate anyway, so it's better
  // to clear corrupt pages than error out. Since the FSM changes are not
  // WAL-logged, the so-called torn page problem on crash can lead to pages
  // with corrupt headers, for example.
  //
  // We use the same path below to initialize pages when extending the
  // relation, as a concurrent extension can end up with vm_extend()
  // returning an already-initialized page.
  if (blkno >= reln.smgr_cached_nblocks[FSM_FORKNUM]) {
    if (extend) {
      buf = fsm_extend(rel, (blkno + 1) >>> 0);
    } else {
      return InvalidBuffer;
    }
  } else {
    buf = ReadBufferExtended(rel, FSM_FORKNUM, blkno, RBM_ZERO_ON_ERROR, null);
  }
  // Initializing the page when needed is trickier than it looks, because of
  // the possibility of multiple backends doing this concurrently, and our
  // desire to not uselessly take the buffer lock in the normal path where
  // the page is OK.  We must take the lock to initialize the page, so
  // recheck page newness after we have the lock, in case someone else
  // already did it.  Also, because we initially check PageIsNew with no
  // lock, it's possible to fall through and return the buffer while someone
  // else is still initializing the page (i.e., we might see pd_upper as set
  // but other page header fields are still zeroes).  This is harmless for
  // callers that will take a buffer lock themselves, but some callers
  // inspect the page without any lock at all.  The latter is OK only so
  // long as it doesn't depend on the page header having correct contents.
  // Current usage is safe because PageGetContents() does not require that.
  if (PageIsNew(BufferGetPage(buf))) {
    LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
    if (PageIsNew(BufferGetPage(buf))) {
      PageInit(BufferGetPage(buf), BLCKSZ, 0);
    }
    LockBuffer(buf, BUFFER_LOCK_UNLOCK);
  }
  return buf;
}

/**
 * Ensure that the FSM fork is at least fsm_nblocks long, extending
 * it if necessary with empty pages. And by empty, I mean pages filled
 * with zeros, meaning there's no free space.
 */
export function fsm_extend(rel: RelationData, fsm_nblocks: BlockNumber): Buffer {
  return ExtendBufferedRelTo(struct(BufferManagerRelation, { rel: rel }), FSM_FORKNUM, null, EB_CREATE_FORK_IF_NEEDED | EB_CLEAR_SIZE_CACHE, fsm_nblocks, RBM_ZERO_ON_ERROR);
}

/**
 * Set value in given FSM page and slot.
 *
 * If minValue > 0, the updated page is also searched for a page with at
 * least minValue of free space. If one is found, its slot number is
 * returned, -1 otherwise.
 */
export function fsm_set_and_search(rel: RelationData, addr: FSMAddress, slot: number, newValue: number, minValue: number): number {
  let buf: Buffer = 0;
  let page: Ptr = null;
  let newslot: number = -1;
  buf = fsm_readbuf(rel, addr.$clone(), true);
  LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
  page = BufferGetPage(buf);
  if (fsm_set_avail(page, slot, newValue)) {
    MarkBufferDirtyHint(buf, false);
  }
  if (minValue !== 0) {
    // Search while we still hold the lock
    newslot = fsm_search_avail(buf, minValue, addr.level === FSM_BOTTOM_LEVEL, true);
  }
  UnlockReleaseBuffer(buf);
  return newslot;
}

/** Search the tree for a heap page with at least min_cat of free space */
export function fsm_search(rel: RelationData, min_cat: number): BlockNumber {
  let restarts: number = 0;
  let addr = FSM_ROOT_ADDRESS.$clone();
  for (;;) {
    let slot: number = 0;
    let buf: Buffer = 0;
    let max_avail: number = 0;
    // Read the FSM page.
    buf = fsm_readbuf(rel, addr.$clone(), false);
    // Search within the page
    if (BufferIsValid(buf)) {
      LockBuffer(buf, BUFFER_LOCK_SHARE);
      slot = fsm_search_avail(buf, min_cat, addr.level === FSM_BOTTOM_LEVEL, false);
      if (slot === -1) {
        max_avail = fsm_get_max_avail(BufferGetPage(buf));
        UnlockReleaseBuffer(buf);
      } else {
        // Keep the pin for possible update below
        LockBuffer(buf, BUFFER_LOCK_UNLOCK);
      }
    } else {
      slot = -1;
    }
    if (slot !== -1) {
      // Descend the tree, or return the found block if we're at the
      // bottom.
      if (addr.level === FSM_BOTTOM_LEVEL) {
        const blkno: BlockNumber = fsm_get_heap_blk(addr.$clone(), slot & 0xffff);
        let page: Ptr = null;
        if (fsm_does_block_exist(rel, blkno)) {
          ReleaseBuffer(buf);
          return blkno;
        }
        // Block is past the end of the relation.  Update FSM, and
        // restart from root.  The usual "advancenext" behavior is
        // pessimal for this rare scenario, since every later slot is
        // unusable in the same way.  We could zero all affected slots
        // on the same FSM page, but don't bet on the benefits of that
        // optimization justifying its compiled code bulk.
        page = BufferGetPage(buf);
        LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
        fsm_set_avail(page, slot, 0);
        MarkBufferDirtyHint(buf, false);
        UnlockReleaseBuffer(buf);
        if (restarts++ > 10000) {
          // same rationale as below
          return InvalidBlockNumber;
        }
        addr.$set(FSM_ROOT_ADDRESS);
      } else {
        ReleaseBuffer(buf);
      }
      addr.$set(fsm_get_child(addr.$clone(), slot & 0xffff));
    } else if (addr.level === FSM_ROOT_LEVEL) {
      // At the root, failure means there's no page with enough free
      // space in the FSM. Give up.
      return InvalidBlockNumber;
    } else {
      const parentslot = [0];
      let parent = new FSMAddress();
      // At lower level, failure can happen if the value in the upper-
      // level node didn't reflect the value on the lower page. Update
      // the upper node, to avoid falling into the same trap again, and
      // start over.
      //
      // There's a race condition here, if another backend updates this
      // page right after we release it, and gets the lock on the parent
      // page before us. We'll then update the parent page with the now
      // stale information we had. It's OK, because it should happen
      // rarely, and will be fixed by the next vacuum.
      parent.$set(fsm_get_parent(addr.$clone(), parentslot));
      fsm_set_and_search(rel, parent.$clone(), parentslot[0], max_avail, 0);
      // If the upper pages are badly out of date, we might need to loop
      // quite a few times, updating them as we go. Any inconsistencies
      // should eventually be corrected and the loop should end. Looping
      // indefinitely is nevertheless scary, so provide an emergency
      // valve.
      if (restarts++ > 10000) {
        return InvalidBlockNumber;
      }
      // Start search all over from the root
      addr.$set(FSM_ROOT_ADDRESS);
    }
  }
}

/**
 * Recursive guts of FreeSpaceMapVacuum
 *
 * Examine the FSM page indicated by addr, as well as its children, updating
 * upper-level nodes that cover the heap block range from start to end-1.
 * (It's okay if end is beyond the actual end of the map.)
 * Return the maximum freespace value on this page.
 *
 * If addr is past the end of the FSM, set *eof_p to true and return 0.
 *
 * This traverses the tree in depth-first order.  The tree is stored
 * physically in depth-first order, so this should be pretty I/O efficient.
 */
export function fsm_vacuum_page(rel: RelationData, addr: FSMAddress, start: BlockNumber, end: BlockNumber, eof_p: Arr<boolean>): number {
  let buf: Buffer = 0;
  let page: Ptr = null;
  let max_avail: number = 0;
  // Read the page if it exists, or return EOF
  buf = fsm_readbuf(rel, addr.$clone(), false);
  if (!BufferIsValid(buf)) {
    eof_p[0] = true;
    return 0;
  } else {
    eof_p[0] = false;
  }
  page = BufferGetPage(buf);
  // If we're above the bottom level, recurse into children, and fix the
  // information stored about them at this level.
  if (addr.level > FSM_BOTTOM_LEVEL) {
    const fsm_start_slot = [0];
    const fsm_end_slot = [0];
    let slot: number = 0;
    let start_slot: number = 0;
    let end_slot: number = 0;
    const eof = [false];
    let fsm_start = new FSMAddress();
    // Compute the range of slots we need to update on this page, given
    // the requested range of heap blocks to consider.  The first slot to
    // update is the one covering the "start" block, and the last slot is
    // the one covering "end - 1".  (Some of this work will be duplicated
    // in each recursive call, but it's cheap enough to not worry about.)
    fsm_start.$set(fsm_get_location(start, fsm_start_slot));
    let fsm_end = new FSMAddress();
    fsm_end.$set(fsm_get_location((end - 1) >>> 0, fsm_end_slot));
    while (fsm_start.level < addr.level) {
      fsm_start.$set(fsm_get_parent(fsm_start.$clone(), fsm_start_slot));
      fsm_end.$set(fsm_get_parent(fsm_end.$clone(), fsm_end_slot));
    }
    if (fsm_start.logpageno === addr.logpageno) {
      start_slot = fsm_start_slot[0];
    } else if (fsm_start.logpageno > addr.logpageno) {
      start_slot = SlotsPerFSMPage; // shouldn't get here...
    } else {
      start_slot = 0;
    }
    if (fsm_end.logpageno === addr.logpageno) {
      end_slot = fsm_end_slot[0];
    } else if (fsm_end.logpageno > addr.logpageno) {
      end_slot = SlotsPerFSMPage - 1;
    } else {
      end_slot = -1; // shouldn't get here...
    }
    for (slot = start_slot; slot <= end_slot; slot++) {
      let child_avail: number = 0;
      CHECK_FOR_INTERRUPTS();
      // After we hit end-of-file, just clear the rest of the slots
      if (!eof[0]) {
        child_avail = fsm_vacuum_page(rel, fsm_get_child(addr.$clone(), slot & 0xffff), start, end, eof);
      } else {
        child_avail = 0;
      }
      // Update information about the child
      if (fsm_get_avail(page, slot) !== child_avail) {
        LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
        fsm_set_avail(page, slot, child_avail & 0xff);
        MarkBufferDirtyHint(buf, false);
        LockBuffer(buf, BUFFER_LOCK_UNLOCK);
      }
    }
  }
  // Now get the maximum value on the page, to return to caller
  max_avail = fsm_get_max_avail(page);
  // Try to reset the next slot pointer. This encourages the use of
  // low-numbered pages, increasing the chances that a later vacuum can
  // truncate the relation. We don't bother with marking the page dirty if
  // it wasn't already, since this is just a hint.
  LockBuffer(buf, BUFFER_LOCK_SHARE);
  if (BufferBeginSetHintBits(buf)) {
    FSMPageData.of(PageGetContents(page)).fp_next_slot = 0;
    BufferFinishSetHintBits(buf, false, false);
  }
  UnlockReleaseBuffer(buf);
  return max_avail;
}

/**
 * Check whether a block number is past the end of the relation.  This can
 * happen after WAL replay, if the FSM reached disk but newly-extended pages
 * it refers to did not.
 */
export function fsm_does_block_exist(rel: RelationData, blknumber: BlockNumber): boolean {
  const smgr: SMgrRelationData = RelationGetSmgr(rel);
  // If below the cached nblocks, the block surely exists.  Otherwise, we
  // face a trade-off.  We opt to compare to a fresh nblocks, incurring
  // lseek() overhead.  The alternative would be to assume the block does
  // not exist, but that would cause FSM to set zero space available for
  // blocks that main fork extension just recorded.
  return BlockNumberIsValid(smgr.smgr_cached_nblocks[MAIN_FORKNUM]) && blknumber < smgr.smgr_cached_nblocks[MAIN_FORKNUM] || blknumber < RelationGetNumberOfBlocksInFork(rel, MAIN_FORKNUM);
}

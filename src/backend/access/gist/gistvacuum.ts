// gistvacuum.c
//   vacuuming routines for the postgres GiST index access method.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/gist/gistvacuum.c
import { gistPageRecyclable, gistcheckpage } from './gistutil.ts';
import { gistXLogPageDelete, gistXLogUpdate } from './gistxlog.ts';
import { ReadNextFullTransactionId } from '../transam/varsup.ts';
import { GetInsertRecPtr, wal_level } from '../transam/xlog.ts';
import { XLogGetFakeLSN } from '../transam/xloginsert.ts';
import { vacuum_delay_point } from '../../commands/vacuum.ts';
import { intset_add_member, intset_begin_iterate, intset_create, intset_is_member, intset_iterate_next, intset_num_entries } from '../../lib/integerset.ts';
import { block_range_read_stream_cb, read_stream_begin_relation, read_stream_end, read_stream_next_buffer, read_stream_reset } from '../../storage/aio/read_stream.ts';
import { BufferGetBlockNumber, MarkBufferDirty, ReadBufferExtended, RelationGetNumberOfBlocksInFork, ReleaseBuffer, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { IndexFreeSpaceMapVacuum, RecordFreeIndexPage } from '../../storage/freespace/indexfsm.ts';
import { LockRelationForExtension, UnlockRelationForExtension } from '../../storage/lmgr/lmgr.ts';
import { PageIndexMultiDelete, PageIndexTupleDelete } from '../../storage/page/bufpage.ts';
import { errdetail, errhint, errmsg } from '../../utils/error/elog.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { CurrentMemoryContext, MemoryContextDelete } from '../../utils/mmgr/mcxt.ts';
import { IndexBulkDeleteResult } from '../../../include/access/genam.ts';
import { GISTPageOpaqueData } from '../../../include/access/gist.ts';
import { GistPageSetDeleted } from '../../../include/access/gist.inline.ts';
import { GIST_EXCLUSIVE, GIST_ROOT_BLKNO, GIST_SHARE, GIST_UNLOCK } from '../../../include/access/gist_private.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { FullTransactionId } from '../../../include/access/transam.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { RBM_NORMAL } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageIsNew, PageSetLSN, PageValidateSpecialPointer, PageXLogRecPtrGet } from '../../../include/storage/bufpage.inline.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { ExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { BlockRangeReadStreamPrivate, READ_STREAM_FULL, READ_STREAM_MAINTENANCE, READ_STREAM_USE_BATCHING } from '../../../include/storage/read_stream.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Layout, Ptr, Struct, elemAt, numbers, setPlain } from '../../../runtime/c.ts';
import { ereport } from '../../../runtime/error.ts';
import { GenerationContextCreate } from '../../../runtime/memory.ts';
import type { IntegerSet } from '../../lib/integerset.ts';
import type { ReadStream } from '../../storage/aio/read_stream.ts';
import type { IndexBulkDeleteCallback, IndexVacuumInfo } from '../../../include/access/genam.ts';
import type { GistNSN } from '../../../include/access/gist.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { ItemIdData } from '../../../include/storage/itemid.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** Working state needed by gistbulkdelete */
export class GistVacState extends Struct {
  info: IndexVacuumInfo = null;
  stats: IndexBulkDeleteResult = null;
  callback: IndexBulkDeleteCallback = null;
  callback_state: any = null;
  startNSN: GistNSN = 0;
  internal_page_set: IntegerSet = null;
  empty_leaf_set: IntegerSet = null;
  page_set_context: MemoryContextData = null;
  $copy(s: any): void { this.info = s.info; this.stats = s.stats; this.callback = s.callback; this.callback_state = s.callback_state; this.startNSN = s.startNSN; this.internal_page_set = s.internal_page_set; this.empty_leaf_set = s.empty_leaf_set; this.page_set_context = s.page_set_context; }
  $clear(): void { this.info = null; this.stats = null; this.callback = null; this.callback_state = null; this.startNSN = 0; this.internal_page_set = null; this.empty_leaf_set = null; this.page_set_context = null; }
  static at(p: GistVacState, i: number): GistVacState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["info", 0, "ptr", 0], ["stats", 8, "ptr", 0], ["callback", 16, "ptr", 0], ["callback_state", 24, "ptr", 0], ["startNSN", 32, "un64", 0], ["internal_page_set", 40, "ptr", 0], ["empty_leaf_set", 48, "ptr", 0], ["page_set_context", 56, "ptr", 0]];
}

/** For error reports. */
const $c = 'gistvacuum.c';

// Working state needed by gistbulkdelete

// These are used to memorize all internal and empty leaf pages.  They are
// used for deleting all the empty pages.

/** VACUUM bulkdelete stage: remove index entries. */
export function gistbulkdelete(info: IndexVacuumInfo, stats: IndexBulkDeleteResult, callback: IndexBulkDeleteCallback, callback_state: any): IndexBulkDeleteResult {
  // allocate stats if first time through, else re-use existing struct
  if (stats === null) {
    stats = IndexBulkDeleteResult.palloc();
  }
  gistvacuumscan(info, stats, callback, callback_state);
  return stats;
}

/** VACUUM cleanup stage: delete empty pages, and update index statistics. */
export function gistvacuumcleanup(info: IndexVacuumInfo, stats: IndexBulkDeleteResult): IndexBulkDeleteResult {
  // No-op in ANALYZE ONLY mode
  if (info.analyze_only) {
    return stats;
  }
  // If gistbulkdelete was called, we need not do anything, just return the
  // stats from the latest gistbulkdelete call.  If it wasn't called, we
  // still need to do a pass over the index, to obtain index statistics.
  if (stats === null) {
    stats = IndexBulkDeleteResult.palloc();
    gistvacuumscan(info, stats, null, null);
  }
  // It's quite possible for us to be fooled by concurrent page splits into
  // double-counting some index tuples, so disbelieve any total that exceeds
  // the underlying heap's count ... if we know that accurately.  Otherwise
  // this might just make matters worse.
  if (!info.estimated_count) {
    if (stats.num_index_tuples > info.num_heap_tuples) {
      stats.num_index_tuples = info.num_heap_tuples;
    }
  }
  return stats;
}

/**
 * gistvacuumscan --- scan the index for VACUUMing purposes
 *
 * This scans the index for leaf tuples that are deletable according to the
 * vacuum callback, and updates the stats.  Both btbulkdelete and
 * btvacuumcleanup invoke this (the latter only if no btbulkdelete call
 * occurred).
 *
 * This also makes note of any empty leaf pages, as well as all internal
 * pages while looping over all index pages.  After scanning all the pages, we
 * remove the empty pages so that they can be reused.  Any deleted pages are
 * added directly to the free space map.  (They should've been added there
 * when they were originally deleted, already, but it's possible that the FSM
 * was lost at a crash, for example.)
 *
 * The caller is responsible for initially allocating/zeroing a stats struct.
 */
export function gistvacuumscan(info: IndexVacuumInfo, stats: IndexBulkDeleteResult, callback: IndexBulkDeleteCallback, callback_state: any): void {
  const rel: RelationData = info.index;
  let num_pages: BlockNumber = 0;
  let needLock: boolean = false;
  let oldctx: MemoryContextData = null;
  let stream: ReadStream = null;
  // Reset fields that track information about the entire index now.  This
  // avoids double-counting in the case where a single VACUUM command
  // requires multiple scans of the index.
  //
  // Avoid resetting the tuples_removed and pages_newly_deleted fields here,
  // since they track information about the VACUUM command, and so must last
  // across each call to gistvacuumscan().
  //
  // (Note that pages_free is treated as state about the whole index, not
  // the current VACUUM.  This is appropriate because RecordFreeIndexPage()
  // calls are idempotent, and get repeated for the same deleted pages in
  // some scenarios.  The point for us is to track the number of recyclable
  // pages in the index at the end of the VACUUM command.)
  stats.num_pages = 0;
  stats.estimated_count = false;
  stats.num_index_tuples = 0;
  stats.pages_deleted = 0;
  stats.pages_free = 0;
  const vstate = new GistVacState();
  // Create the integer sets to remember all the internal and the empty leaf
  // pages in page_set_context.  Internally, the integer set will remember
  // this context so that the subsequent allocations for these integer sets
  // will be done from the same context.
  //
  // XXX the allocation sizes used below pre-date generation context's block
  // growing code.  These values should likely be benchmarked and set to
  // more suitable values.
  vstate.page_set_context = GenerationContextCreate(CurrentMemoryContext, $("GiST VACUUM page set context"), 16384, 16384, 16384);
  oldctx = MemoryContextSwitchTo(vstate.page_set_context);
  vstate.internal_page_set = intset_create();
  vstate.empty_leaf_set = intset_create();
  MemoryContextSwitchTo(oldctx);
  // Set up info to pass down to gistvacuumpage
  vstate.info = info;
  vstate.stats = stats;
  vstate.callback = callback;
  vstate.callback_state = callback_state;
  if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
    vstate.startNSN = GetInsertRecPtr();
  } else {
    vstate.startNSN = XLogGetFakeLSN(rel);
  }
  // The outer loop iterates over all index pages, in physical order (we
  // hope the kernel will cooperate in providing read-ahead for speed).  It
  // is critical that we visit all leaf pages, including ones added after we
  // start the scan, else we might fail to delete some deletable tuples.
  // Hence, we must repeatedly check the relation length.  We must acquire
  // the relation-extension lock while doing so to avoid a race condition:
  // if someone else is extending the relation, there is a window where
  // bufmgr/smgr have created a new all-zero page but it hasn't yet been
  // write-locked by gistNewBuffer().  If we manage to scan such a page
  // here, we'll improperly assume it can be recycled.  Taking the lock
  // synchronizes things enough to prevent a problem: either num_pages won't
  // include the new page, or gistNewBuffer already has write lock on the
  // buffer and it will be fully initialized before we can examine it.  (See
  // also vacuumlazy.c, which has the same issue.)  Also, we need not worry
  // if a page is added immediately after we look; the page splitting code
  // already has write-lock on the left page before it adds a right page, so
  // we must already have processed any tuples due to be moved into such a
  // page.
  //
  // We can skip locking for new or temp relations, however, since no one
  // else could be accessing them.
  needLock = !(rel.rd_islocaltemp || rel.rd_createSubid !== 0);
  const p = new BlockRangeReadStreamPrivate();
  p.current_blocknum = GIST_ROOT_BLKNO;
  // It is safe to use batchmode as block_range_read_stream_cb takes no
  // locks.
  stream = read_stream_begin_relation(READ_STREAM_MAINTENANCE | READ_STREAM_FULL | READ_STREAM_USE_BATCHING, info.strategy, rel, MAIN_FORKNUM, block_range_read_stream_cb, p, 0);
  for (;;) {
    // Get the current relation length
    if (needLock) {
      LockRelationForExtension(rel, ExclusiveLock);
    }
    num_pages = RelationGetNumberOfBlocksInFork(rel, MAIN_FORKNUM);
    if (needLock) {
      UnlockRelationForExtension(rel, ExclusiveLock);
    }
    // Quit if we've scanned the whole relation
    if (p.current_blocknum >= num_pages) {
      break;
    }
    p.last_exclusive = num_pages;
    // Iterate over pages, then loop back to recheck relation length
    while (true) {
      let buf: Buffer = 0;
      // call vacuum_delay_point while not holding any buffer lock
      vacuum_delay_point(false);
      buf = read_stream_next_buffer(stream, null);
      if (!BufferIsValid(buf)) {
        break;
      }
      gistvacuumpage(vstate, buf);
    }
    // We have to reset the read stream to use it again. After returning
    // InvalidBuffer, the read stream API won't invoke our callback again
    // until the stream has been reset.
    read_stream_reset(stream);
  }
  read_stream_end(stream);
  // If we found any recyclable pages (and recorded them in the FSM), then
  // forcibly update the upper-level FSM pages to ensure that searchers can
  // find them.  It's possible that the pages were also found during
  // previous scans and so this is a waste of time, but it's cheap enough
  // relative to scanning the index that it shouldn't matter much, and
  // making sure that free pages are available sooner not later seems
  // worthwhile.
  //
  // Note that if no recyclable pages exist, we don't bother vacuuming the
  // FSM at all.
  if (stats.pages_free > 0) {
    IndexFreeSpaceMapVacuum(rel);
  }
  // update statistics
  stats.num_pages = num_pages;
  // If we saw any empty pages, try to unlink them from the tree so that
  // they can be reused.
  gistvacuum_delete_empty_pages(info, vstate);
  // we don't need the internal and empty page sets anymore
  MemoryContextDelete(vstate.page_set_context);
  vstate.page_set_context = null;
  vstate.internal_page_set = null;
  vstate.empty_leaf_set = null;
}

/**
 * gistvacuumpage --- VACUUM one page
 *
 * This processes a single page for gistbulkdelete(). `buffer` contains the
 * page to process. In some cases we must go back and reexamine
 * previously-scanned pages; this routine recurses when necessary to handle
 * that case.
 */
export function gistvacuumpage(vstate: GistVacState, buffer: Buffer): void {
  let info: IndexVacuumInfo = null;
  let callback: IndexBulkDeleteCallback = null;
  let callback_state: any = null;
  let rel: RelationData = null;
  let orig_blkno: BlockNumber = 0;
  let page: Ptr = null;
  let recurse_to: BlockNumber = 0;
  let blkno: BlockNumber = 0;
  info = vstate.info;
  callback = vstate.callback;
  callback_state = vstate.callback_state;
  rel = info.index;
  orig_blkno = BufferGetBlockNumber(buffer);
  // orig_blkno is the highest block number reached by the outer
  // gistvacuumscan() loop. This will be the same as blkno unless we are
  // recursing to reexamine a previous page.
  blkno = orig_blkno;
  restart$again: for (;;) {
    recurse_to = InvalidBlockNumber;
    // We are not going to stay here for a long time, aggressively grab an
    // exclusive lock.
    LockBuffer(buffer, GIST_EXCLUSIVE);
    page = BufferGetPage(buffer);
    if (gistPageRecyclable(page)) {
      // Okay to recycle this page
      RecordFreeIndexPage(rel, blkno);
      vstate.stats.pages_deleted = (vstate.stats.pages_deleted + 1) >>> 0;
      vstate.stats.pages_free = (vstate.stats.pages_free + 1) >>> 0;
    } else if (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) {
      // Already deleted, but can't recycle yet
      vstate.stats.pages_deleted = (vstate.stats.pages_deleted + 1) >>> 0;
    } else if (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 1) {
      let ntodelete: number = 0;
      let nremain: number = 0;
      const opaque: GISTPageOpaqueData = GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
      let maxoff: OffsetNumber = PageGetMaxOffsetNumber(page);
      // Check whether we need to recurse back to earlier pages.  What we
      // are concerned about is a page split that happened since we started
      // the vacuum scan.  If the split moved some tuples to a lower page
      // then we might have missed 'em.  If so, set up for tail recursion.
      //
      // This is similar to the checks we do during searches, when following
      // a downlink, but we don't need to jump to higher-numbered pages,
      // because we will process them later, anyway.
      if (((GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 8) !== 0 || vstate.startNSN < PageXLogRecPtrGet(GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))))) && opaque.rightlink !== InvalidBlockNumber && opaque.rightlink < orig_blkno) {
        recurse_to = opaque.rightlink;
      }
      const todelete = numbers(Uint16Array, 2048);
      // Scan over all items to see which ones need to be deleted according
      // to the callback function.
      if (callback) {
        let off: OffsetNumber = 0;
        for (off = FirstOffsetNumber; off <= maxoff; off = 1 + off & 0xffff) {
          const iid: ItemIdData = PageGetItemId(page, off);
          const idxtuple: IndexTupleData = IndexTupleData.of(PageGetItem(page, iid));
          if (callback(idxtuple, callback_state)) {
            todelete[ntodelete++] = off;
          }
        }
      }
      // Apply any needed deletes.  We issue just one WAL record per page,
      // so as to minimize WAL traffic.
      if (ntodelete > 0) {
        set_CritSectionCount((CritSectionCount + 1) >>> 0);
        MarkBufferDirty(buffer);
        PageIndexMultiDelete(page, todelete, ntodelete);
        if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
          let recptr: XLogRecPtr = 0;
          recptr = gistXLogUpdate(buffer, todelete, ntodelete, null, 0, InvalidBuffer);
          PageSetLSN(page, recptr);
        } else {
          PageSetLSN(page, XLogGetFakeLSN(rel));
        }
        set_CritSectionCount((CritSectionCount - 1) >>> 0);
        vstate.stats.tuples_removed += ntodelete;
        // must recompute maxoff
        maxoff = PageGetMaxOffsetNumber(page);
      }
      nremain = maxoff - FirstOffsetNumber + 1;
      if (nremain === 0) {
        // The page is now completely empty.  Remember its block number,
        // so that we will try to delete the page in the second stage.
        //
        // Skip this when recursing, because IntegerSet requires that the
        // values are added in ascending order.  The next VACUUM will pick
        // it up.
        if (blkno === orig_blkno) {
          intset_add_member(vstate.empty_leaf_set, BigInt(blkno));
        }
      } else {
        vstate.stats.num_index_tuples += nremain;
      }
    } else {
      // On an internal page, check for "invalid tuples", left behind by an
      // incomplete page split on PostgreSQL 9.0 or below.  These are not
      // created by newer PostgreSQL versions, but unfortunately, there is
      // no version number anywhere in a GiST index, so we don't know
      // whether this index might still contain invalid tuples or not.
      const maxoff: OffsetNumber = PageGetMaxOffsetNumber(page);
      let off: OffsetNumber = 0;
      for (off = FirstOffsetNumber; off <= maxoff; off = 1 + off & 0xffff) {
        const iid: ItemIdData = PageGetItemId(page, off);
        const idxtuple: IndexTupleData = IndexTupleData.of(PageGetItem(page, iid));
        if (ItemPointerGetOffsetNumber(idxtuple) === 0xfffe) {
          ereport(15, $c, 461, 'gistvacuumpage')?.(errmsg("index \"%s\" contains an inner tuple marked as invalid", rel.rd_rel.relname.data), errdetail("This is caused by an incomplete page split at crash recovery before upgrading to PostgreSQL 9.1."), errhint("Please REINDEX it."));
        }
      }
      // Remember the block number of this page, so that we can revisit it
      // later in gistvacuum_delete_empty_pages(), when we search for
      // parents of empty leaf pages.
      if (blkno === orig_blkno) {
        intset_add_member(vstate.internal_page_set, BigInt(blkno));
      }
    }
    UnlockReleaseBuffer(buffer);
    // This is really tail recursion, but if the compiler is too stupid to
    // optimize it as such, we'd eat an uncomfortably large amount of stack
    // space per recursion level (due to the deletable[] array).  A failure is
    // improbable since the number of levels isn't likely to be large ... but
    // just in case, let's hand-optimize into a loop.
    if (recurse_to !== InvalidBlockNumber) {
      blkno = recurse_to;
      // check for vacuum delay while not holding any buffer lock
      vacuum_delay_point(false);
      buffer = ReadBufferExtended(rel, MAIN_FORKNUM, blkno, RBM_NORMAL, info.strategy);
      continue restart$again;
    }
    break;
  }
}

/** Scan all internal pages, and try to delete their empty child pages. */
export function gistvacuum_delete_empty_pages(info: IndexVacuumInfo, vstate: GistVacState): void {
  const rel: RelationData = info.index;
  let empty_pages_remaining: BlockNumber = 0;
  const blkno = [0n];
  // Rescan all inner pages to find those that have empty child pages.
  empty_pages_remaining = Number(BigInt.asUintN(32, intset_num_entries(vstate.empty_leaf_set)));
  intset_begin_iterate(vstate.internal_page_set);
  while (empty_pages_remaining > 0 && intset_iterate_next(vstate.internal_page_set, blkno)) {
    let buffer: Buffer = 0;
    let page: Ptr = null;
    let off: OffsetNumber = 0;
    let maxoff: OffsetNumber = 0;
    let ntodelete: number = 0;
    let deleted: number = 0;
    buffer = ReadBufferExtended(rel, MAIN_FORKNUM, Number(BigInt.asUintN(32, blkno[0])), RBM_NORMAL, info.strategy);
    LockBuffer(buffer, GIST_SHARE);
    page = BufferGetPage(buffer);
    if (PageIsNew(page) || (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0 || (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 1) !== 0) {
      // This page was an internal page earlier, but now it's something
      // else. Shouldn't happen...
      UnlockReleaseBuffer(buffer);
      continue;
    }
    // Scan all the downlinks, and see if any of them point to empty leaf
    // pages.
    maxoff = PageGetMaxOffsetNumber(page);
    ntodelete = 0;
    const leafs_to_delete = numbers(Uint32Array, 2048);
    const todelete = numbers(Uint16Array, 2048);
    for (off = FirstOffsetNumber; off <= maxoff && ntodelete < maxoff - 1; off = 1 + off & 0xffff) {
      const iid: ItemIdData = PageGetItemId(page, off);
      const idxtuple: IndexTupleData = IndexTupleData.of(PageGetItem(page, iid));
      let leafblk: BlockNumber = 0;
      leafblk = ItemPointerGetBlockNumber(idxtuple);
      if (intset_is_member(vstate.empty_leaf_set, BigInt(leafblk))) {
        leafs_to_delete[ntodelete] = leafblk;
        todelete[ntodelete++] = off;
      }
    }
    // In order to avoid deadlock, child page must be locked before
    // parent, so we must release the lock on the parent, lock the child,
    // and then re-acquire the lock the parent.  (And we wouldn't want to
    // do I/O, while holding a lock, anyway.)
    //
    // At the instant that we're not holding a lock on the parent, the
    // downlink might get moved by a concurrent insert, so we must
    // re-check that it still points to the same child page after we have
    // acquired both locks.  Also, another backend might have inserted a
    // tuple to the page, so that it is no longer empty.  gistdeletepage()
    // re-checks all these conditions.
    LockBuffer(buffer, GIST_UNLOCK);
    deleted = 0;
    for (let i: number = 0; i < ntodelete; i++) {
      let leafbuf: Buffer = 0;
      // Don't remove the last downlink from the parent.  That would
      // confuse the insertion code.
      if (PageGetMaxOffsetNumber(page) === FirstOffsetNumber) {
        break;
      }
      leafbuf = ReadBufferExtended(rel, MAIN_FORKNUM, leafs_to_delete[i], RBM_NORMAL, info.strategy);
      LockBuffer(leafbuf, GIST_EXCLUSIVE);
      gistcheckpage(rel, leafbuf);
      LockBuffer(buffer, GIST_EXCLUSIVE);
      if (gistdeletepage(info, vstate.stats, buffer, todelete[i] - deleted & 0xffff, leafbuf)) {
        deleted++;
      }
      LockBuffer(buffer, GIST_UNLOCK);
      UnlockReleaseBuffer(leafbuf);
    }
    ReleaseBuffer(buffer);
    // We can stop the scan as soon as we have seen the downlinks, even if
    // we were not able to remove them all.
    empty_pages_remaining = (empty_pages_remaining - (ntodelete >>> 0)) >>> 0;
  }
}

/**
 * gistdeletepage takes a leaf page, and its parent, and tries to delete the
 * leaf.  Both pages must be locked.
 *
 * Even if the page was empty when we first saw it, a concurrent inserter might
 * have added a tuple to it since.  Similarly, the downlink might have moved.
 * We re-check all the conditions, to make sure the page is still deletable,
 * before modifying anything.
 *
 * Returns true, if the page was deleted, and false if a concurrent update
 * prevented it.
 */
export function gistdeletepage(info: IndexVacuumInfo, stats: IndexBulkDeleteResult, parentBuffer: Buffer, downlink: OffsetNumber, leafBuffer: Buffer): boolean {
  const parentPage: Ptr = BufferGetPage(parentBuffer);
  const leafPage: Ptr = BufferGetPage(leafBuffer);
  let iid: ItemIdData = null;
  let idxtuple: IndexTupleData = null;
  let recptr: XLogRecPtr = 0;
  // Check that the leaf is still empty and deletable.
  if ((GISTPageOpaqueData.of((PageValidateSpecialPointer(leafPage), leafPage.$add(PageHeaderData.of(leafPage).pd_special))).flags & 1) === 0) {
    // a leaf page should never become a non-leaf page
    return false;
  }
  if (GISTPageOpaqueData.of((PageValidateSpecialPointer(leafPage), leafPage.$add(PageHeaderData.of(leafPage).pd_special))).flags & 8) {
    return false; // don't mess with a concurrent page split
  }
  if (PageGetMaxOffsetNumber(leafPage) !== InvalidOffsetNumber) {
    return false; // not empty anymore
  }
  // Ok, the leaf is deletable.  Is the downlink in the parent page still
  // valid?  It might have been moved by a concurrent insert.  We could try
  // to re-find it by scanning the page again, possibly moving right if the
  // was split.  But for now, let's keep it simple and just give up.  The
  // next VACUUM will pick it up.
  if (PageIsNew(parentPage) || (GISTPageOpaqueData.of((PageValidateSpecialPointer(parentPage), parentPage.$add(PageHeaderData.of(parentPage).pd_special))).flags & 2) !== 0 || (GISTPageOpaqueData.of((PageValidateSpecialPointer(parentPage), parentPage.$add(PageHeaderData.of(parentPage).pd_special))).flags & 1) !== 0) {
    // shouldn't happen, internal pages are never deleted
    return false;
  }
  if (PageGetMaxOffsetNumber(parentPage) < downlink || PageGetMaxOffsetNumber(parentPage) <= FirstOffsetNumber) {
    return false;
  }
  iid = PageGetItemId(parentPage, downlink);
  idxtuple = IndexTupleData.of(PageGetItem(parentPage, iid));
  if (BufferGetBlockNumber(leafBuffer) !== ItemPointerGetBlockNumber(idxtuple)) {
    return false;
  }
  let txid = FullTransactionId.alloc();
  // All good, proceed with the deletion.
  //
  // The page cannot be immediately recycled, because in-progress scans that
  // saw the downlink might still visit it.  Mark the page with the current
  // next-XID counter, so that we know when it can be recycled.  Once that
  // XID becomes older than GlobalXmin, we know that all scans that are
  // currently in progress must have ended.  (That's much more conservative
  // than needed, but let's keep it safe and simple.)
  setPlain(txid, ReadNextFullTransactionId(), 8);
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // mark the page as deleted
  MarkBufferDirty(leafBuffer);
  GistPageSetDeleted(leafPage, setPlain(FullTransactionId.alloc(), txid, 8));
  stats.pages_newly_deleted = (stats.pages_newly_deleted + 1) >>> 0;
  stats.pages_deleted = (stats.pages_deleted + 1) >>> 0;
  // remove the downlink from the parent
  MarkBufferDirty(parentBuffer);
  PageIndexTupleDelete(parentPage, downlink);
  if (info.index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || info.index.rd_createSubid === 0 && info.index.rd_firstRelfilelocatorSubid === 0)) {
    recptr = gistXLogPageDelete(leafBuffer, setPlain(FullTransactionId.alloc(), txid, 8), parentBuffer, downlink);
  } else {
    recptr = XLogGetFakeLSN(info.index);
  }
  PageSetLSN(parentPage, recptr);
  PageSetLSN(leafPage, recptr);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  return true;
}

// gist.c
//   interface routines for the postgres GiST index access method.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/gist/gist.c
import { CopyIndexTuple } from '../common/indextuple.ts';
import { CreateTupleDescTruncatedCopy } from '../common/tupdesc.ts';
import { gistbuild } from './gistbuild.ts';
import { gistcanreturn, gistgetbitmap, gistgettuple } from './gistget.ts';
import { gistbeginscan, gistendscan, gistrescan } from './gistscan.ts';
import { gistSplitByKey } from './gistsplit.ts';
import { GISTInitBuffer, gistFormTuple, gistNewBuffer, gistcheckpage, gistchoose, gistextractpage, gistfillbuffer, gistfillitupvec, gistfitpage, gistgetadjusted, gistjoinvector, gistnospace, gistoptions, gistproperty, gisttranslatecmptype } from './gistutil.ts';
import { gistbulkdelete, gistvacuumcleanup } from './gistvacuum.ts';
import { gistadjustmembers, gistvalidate } from './gistvalidate.ts';
import { gistXLogDelete, gistXLogSplit, gistXLogUpdate } from './gistxlog.ts';
import { index_compute_xid_horizon_for_tuples } from '../index/genam.ts';
import { index_getprocid, index_getprocinfo } from '../index/indexam.ts';
import { wal_level } from '../transam/xlog.ts';
import { XLogEnsureRecordSpace, XLogGetFakeLSN, log_newpage_buffer } from '../transam/xloginsert.ts';
import { lappend, lcons, list_delete_first, list_make1_impl } from '../../nodes/list.ts';
import { BufferGetBlockNumber, BufferGetLSNAtomic, ExtendBufferedRel, MarkBufferDirty, ReadBuffer, ReleaseBuffer, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { CheckForSerializableConflictIn, PredicateLockPageSplit } from '../../storage/lmgr/predicate.ts';
import { PageAddItemExtended, PageGetTempPageCopySpecial, PageIndexMultiDelete, PageIndexTupleDelete, PageIndexTupleOverwrite, PageRestoreTempPage } from '../../storage/page/bufpage.ts';
import { ItemPointerEquals } from '../../storage/page/itemptr.ts';
import { gistcostestimate } from '../../utils/adt/selfuncs.ts';
import { errcode, errdetail, errhint, errmsg } from '../../utils/error/elog.ts';
import { fmgr_info_copy } from '../../utils/fmgr/fmgr.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { IndexAmRoutine } from '../../../include/access/amapi.ts';
import { F_LEAF, GISTNProcs, GISTPageOpaqueData, GIST_COMPRESS_PROC, GIST_CONSISTENT_PROC, GIST_DECOMPRESS_PROC, GIST_DISTANCE_PROC, GIST_EQUAL_PROC, GIST_FETCH_PROC, GIST_OPTIONS_PROC, GIST_PENALTY_PROC, GIST_PICKSPLIT_PROC, GIST_UNION_PROC, GistBuildLSN } from '../../../include/access/gist.ts';
import { GISTInsertStack, GISTInsertState, GISTPageSplitInfo, GISTSTATE, GIST_EXCLUSIVE, GIST_MAX_SPLIT_PAGES, GIST_ROOT_BLKNO, GIST_SHARE, GIST_UNLOCK, GistSplitVector, SplitPageLayout } from '../../../include/access/gist_private.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { DEFAULT_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { VACUUM_OPTION_PARALLEL_BULKDEL, VACUUM_OPTION_PARALLEL_COND_CLEANUP } from '../../../include/commands/vacuum.ts';
import { INIT_FORKNUM } from '../../../include/common/relpath.ts';
import { T_IndexAmRoutine, T_List } from '../../../include/nodes/nodes.ts';
import { list_length, list_make_ptr_cell, list_nth, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { INDEX_MAX_KEYS } from '../../../include/pg_config_manual.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BufferManagerRelation, EB_LOCK_FIRST, EB_SKIP_EXTENSION_LOCK } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetLSN, PageGetMaxOffsetNumber, PageSetLSN, PageValidateSpecialPointer, PageXLogRecPtrGet, PageXLogRecPtrSet } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber, ItemPointerSetBlockNumber, ItemPointerSetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Mem, Ptr, copyAs, fillAs, memOf, newArray, numbers, offOf, ptrTo, setPlain, sizeof, struct, subArr, toInt16 } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal } from '../../../runtime/memory.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { IndexUniqueCheck } from '../../../include/access/genam.ts';
import type { GistNSN } from '../../../include/access/gist.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { IndexInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { ItemPointerData } from '../../../include/storage/itemptr.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'gist.c';

// non-export function prototypes

/**
 * GiST handler function: return IndexAmRoutine with access method parameters
 * and callbacks.
 */
let gisthandler$amroutine: IndexAmRoutine = struct(IndexAmRoutine, { type: T_IndexAmRoutine, amstrategies: 0, amsupport: GISTNProcs, amoptsprocnum: GIST_OPTIONS_PROC, amcanorder: false, amcanorderbyop: true, amcanhash: false, amconsistentequality: false, amconsistentordering: false, amcanbackward: false, amcanunique: false, amcanmulticol: true, amoptionalkey: true, amsearcharray: false, amsearchnulls: true, amstorage: true, amclusterable: true, ampredlocks: true, amcanparallel: false, amcanbuildparallel: false, amcaninclude: true, amusemaintenanceworkmem: false, amsummarizing: false, amparallelvacuumoptions: VACUUM_OPTION_PARALLEL_BULKDEL | VACUUM_OPTION_PARALLEL_COND_CLEANUP, amkeytype: InvalidOid, ambuild: gistbuild, ambuildempty: gistbuildempty, aminsert: gistinsert, aminsertcleanup: null, ambulkdelete: gistbulkdelete, amvacuumcleanup: gistvacuumcleanup, amcanreturn: gistcanreturn, amcostestimate: gistcostestimate, amgettreeheight: null, amoptions: gistoptions, amproperty: gistproperty, ambuildphasename: null, amvalidate: gistvalidate, amadjustmembers: gistadjustmembers, ambeginscan: gistbeginscan, amrescan: gistrescan, amgettuple: gistgettuple, amgetbitmap: gistgetbitmap, amendscan: gistendscan, ammarkpos: null, amrestrpos: null, amestimateparallelscan: null, aminitparallelscan: null, amparallelrescan: null, amtranslatestrategy: null, amtranslatecmptype: gisttranslatecmptype });

export function gisthandler(fcinfo: FunctionCallInfoBaseData): Datum {
  return gisthandler$amroutine ?? 0;
}

/**
 * Create and return a temporary memory context for use by GiST. We
 * _always_ invoke user-provided methods in a temporary memory
 * context, so that memory leaks in those functions cannot cause
 * problems. Also, we use some additional temporary contexts in the
 * GiST code itself, to avoid the need to do some awkward manual
 * memory management.
 */
export function createTempGistContext(): MemoryContextData {
  return AllocSetContextCreateInternal(CurrentMemoryContext, $("GiST temporary context"), 0, 8192, 8388608);
}

/** gistbuildempty() -- build an empty gist index in the initialization fork */
export function gistbuildempty(index: RelationData): void {
  let buffer: Buffer = 0;
  // Initialize the root page
  buffer = ExtendBufferedRel(struct(BufferManagerRelation, { rel: index }), INIT_FORKNUM, null, EB_SKIP_EXTENSION_LOCK | EB_LOCK_FIRST);
  // Initialize and xlog buffer
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  GISTInitBuffer(buffer, F_LEAF);
  MarkBufferDirty(buffer);
  log_newpage_buffer(buffer, true);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // Unlock and release the buffer
  UnlockReleaseBuffer(buffer);
}

/**
 * gistinsert -- wrapper for GiST tuple insertion.
 *
 *   This is the public interface routine for tuple insertion in GiSTs.
 *   It doesn't do any work; just locks the relation and passes the buck.
 */
export function gistinsert(r: RelationData, values: Arr<Datum>, isnull: Arr<boolean>, ht_ctid: ItemPointerData, heapRel: RelationData, checkUnique: IndexUniqueCheck, indexUnchanged: boolean, indexInfo: IndexInfo): boolean {
  let giststate: GISTSTATE = indexInfo.ii_AmCache;
  let itup: IndexTupleData = null;
  let oldCxt: MemoryContextData = null;
  // Initialize GISTSTATE cache if first call in this statement
  if (giststate === null) {
    oldCxt = MemoryContextSwitchTo(indexInfo.ii_Context);
    giststate = initGISTstate(r);
    giststate.tempCxt = createTempGistContext();
    indexInfo.ii_AmCache = giststate;
    MemoryContextSwitchTo(oldCxt);
  }
  oldCxt = MemoryContextSwitchTo(giststate.tempCxt);
  itup = gistFormTuple(giststate, r, values, isnull, true);
  setPlain(itup, ht_ctid, 6);
  gistdoinsert(r, itup, 0, giststate, heapRel, false);
  // cleanup
  MemoryContextSwitchTo(oldCxt);
  MemoryContextReset(giststate.tempCxt);
  return false;
}

/**
 * Place tuples from 'itup' to 'buffer'. If 'oldoffnum' is valid, the tuple
 * at that offset is atomically removed along with inserting the new tuples.
 * This is used to replace a tuple with a new one.
 *
 * If 'leftchildbuf' is valid, we're inserting the downlink for the page
 * to the right of 'leftchildbuf', or updating the downlink for 'leftchildbuf'.
 * F_FOLLOW_RIGHT flag on 'leftchildbuf' is cleared and NSN is set.
 *
 * If 'markfollowright' is true and the page is split, the left child is
 * marked with F_FOLLOW_RIGHT flag. That is the normal case. During buffered
 * index build, however, there is no concurrent access and the page splitting
 * is done in a slightly simpler fashion, and false is passed.
 *
 * If there is not enough room on the page, it is split. All the split
 * pages are kept pinned and locked and returned in *splitinfo, the caller
 * is responsible for inserting the downlinks for them. However, if
 * 'buffer' is the root page and it needs to be split, gistplacetopage()
 * performs the split as one atomic operation, and *splitinfo is set to NIL.
 * In that case, we continue to hold the root page locked, and the child
 * pages are released; note that new tuple(s) are *not* on the root page
 * but in one of the new child pages.
 *
 * If 'newblkno' is not NULL, returns the block number of page the first
 * new/updated tuple was inserted to. Usually it's the given page, but could
 * be its right sibling if the page was split.
 *
 * Returns 'true' if the page was split, 'false' otherwise.
 */
export function gistplacetopage(rel: RelationData, freespace: number, giststate: GISTSTATE, buffer: Buffer, itup: Arr<IndexTupleData>, ntup: number, oldoffnum: OffsetNumber, newblkno: Arr<BlockNumber>, leftchildbuf: Buffer, splitinfo: Arr<List>, markfollowright: boolean, heapRel: RelationData, is_build: boolean): boolean {
  let $tmp: Ptr;
  const blkno: BlockNumber = BufferGetBlockNumber(buffer);
  const page: Ptr = BufferGetPage(buffer);
  const is_leaf: boolean = GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 1 ? true : false;
  let recptr: XLogRecPtr = 0;
  let is_split: boolean = false;
  // Refuse to modify a page that's incompletely split. This should not
  // happen because we finish any incomplete splits while we walk down the
  // tree. However, it's remotely possible that another concurrent inserter
  // splits a parent page, and errors out before completing the split. We
  // will just throw an error in that case, and leave any split we had in
  // progress unfinished too. The next insert that comes along will clean up
  // the mess.
  if (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 8) {
    throw elog(21, $c, 257, 'gistplacetopage')("concurrent GiST page split was incomplete");
  }
  // should never try to insert to a deleted page
  splitinfo[0] = null;
  // if isupdate, remove old key: This node's key has been modified, either
  // because a child split occurred or because we needed to adjust our key
  // for an insert in a child node. Therefore, remove the old version of
  // this node's key.
  //
  // for WAL replay, in the non-split case we handle this by setting up a
  // one-element todelete array; in the split case, it's handled implicitly
  // because the tuple vector passed to gistSplit won't include this tuple.
  is_split = gistnospace(page, itup, ntup, oldoffnum, freespace);
  // If leaf page is full, try at first to delete dead tuples. And then
  // check again.
  if (is_split && (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 1) !== 0 && (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 16) !== 0) {
    gistprunepage(rel, page, buffer, heapRel);
    is_split = gistnospace(page, itup, ntup, oldoffnum, freespace);
  }
  if (is_split) {
    // no space for insertion
    let itvec: Arr<IndexTupleData> = null;
    const tlen = [0];
    let dist: SplitPageLayout = null;
    let ptr: SplitPageLayout = null;
    let oldrlink: BlockNumber = InvalidBlockNumber;
    let oldnsn: GistNSN = InvalidXLogRecPtr;
    let is_rootsplit: boolean = false;
    let npage: number = 0;
    is_rootsplit = blkno === GIST_ROOT_BLKNO;
    // Form index tuples vector to split. If we're replacing an old tuple,
    // remove the old version from the vector.
    itvec = gistextractpage(page, tlen);
    if (oldoffnum !== 0 && oldoffnum <= 2048) {
      // on inner page we should remove old tuple
      const pos: number = oldoffnum - FirstOffsetNumber;
      tlen[0]--;
      if (pos !== tlen[0]) {
        copyAs(subArr(itvec, pos), "ptr", subArr(subArr(itvec, pos), 1), "ptr", 8 * (tlen[0] - pos));
      }
    }
    itvec = gistjoinvector(itvec, tlen, itup, ntup);
    dist = gistSplit(rel, page, itvec, tlen[0], giststate);
    // Check that split didn't produce too many pages.
    npage = 0;
    for (ptr = dist; ptr; ptr = ptr.next) {
      npage++;
    }
    // in a root split, we'll add one more page to the list below
    if (is_rootsplit) {
      npage++;
    }
    if (npage > GIST_MAX_SPLIT_PAGES) {
      throw elog(21, $c, 328, 'gistplacetopage')("GiST page split into too many halves (%d, maximum %d)", npage, 75);
    }
    // Set up pages to work with. Allocate new buffers for all but the
    // leftmost page. The original page becomes the new leftmost page, and
    // is just replaced with the new contents.
    //
    // For a root-split, allocate new buffers for all child pages, the
    // original page is overwritten with new root page containing
    // downlinks to the new child pages.
    ptr = dist;
    if (!is_rootsplit) {
      // save old rightlink and NSN
      oldrlink = GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink;
      oldnsn = PageXLogRecPtrGet(GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))));
      dist.buffer = buffer;
      dist.block.blkno = BufferGetBlockNumber(buffer);
      dist.page = PageGetTempPageCopySpecial(BufferGetPage(buffer));
      // clean all flags except F_LEAF
      GISTPageOpaqueData.of((PageValidateSpecialPointer(dist.page), dist.page.$add(PageHeaderData.of(dist.page).pd_special))).flags = (is_leaf ? F_LEAF : 0) & 0xffff;
      ptr = ptr.next;
    }
    for (; ptr; ptr = ptr.next) {
      // Allocate new page
      ptr.buffer = gistNewBuffer(rel, heapRel);
      GISTInitBuffer(ptr.buffer, (is_leaf ? F_LEAF : 0) >>> 0);
      ptr.page = BufferGetPage(ptr.buffer);
      ptr.block.blkno = BufferGetBlockNumber(ptr.buffer);
      PredicateLockPageSplit(rel, BufferGetBlockNumber(buffer), BufferGetBlockNumber(ptr.buffer));
    }
    // Now that we know which blocks the new pages go to, set up downlink
    // tuples to point to them.
    for (ptr = dist; ptr; ptr = ptr.next) {
      ItemPointerSetBlockNumber(ptr.itup, ptr.block.blkno);
      ItemPointerSetOffsetNumber(ptr.itup, 0xffff);
    }
    // If this is a root split, we construct the new root page with the
    // downlinks here directly, instead of requiring the caller to insert
    // them. Add the new root page to the list along with the child pages.
    if (is_rootsplit) {
      let downlinks: Arr<IndexTupleData> = null;
      let ndownlinks: number = 0;
      let i: number = 0;
      const rootpg = new SplitPageLayout();
      rootpg.buffer = buffer;
      rootpg.page = PageGetTempPageCopySpecial(BufferGetPage(rootpg.buffer));
      GISTPageOpaqueData.of((PageValidateSpecialPointer(rootpg.page), rootpg.page.$add(PageHeaderData.of(rootpg.page).pd_special))).flags = 0;
      // Prepare a vector of all the downlinks
      for (ptr = dist; ptr; ptr = ptr.next) {
        ndownlinks++;
      }
      downlinks = newArray(ndownlinks, null);
      for (i = 0, ptr = dist; ptr; ptr = ptr.next) {
        downlinks[i++] = ptr.itup;
      }
      rootpg.block.blkno = GIST_ROOT_BLKNO;
      rootpg.block.num = ndownlinks;
      rootpg.list = gistfillitupvec(downlinks, ndownlinks, rootpg.lenlist$);
      rootpg.itup = null;
      rootpg.next = dist;
      dist = rootpg;
    } else {
      // Prepare split-info to be returned to caller
      for (ptr = dist; ptr; ptr = ptr.next) {
        const si: GISTPageSplitInfo = new GISTPageSplitInfo();
        si.buf = ptr.buffer;
        si.downlink = ptr.itup;
        splitinfo[0] = lappend(splitinfo[0], si);
      }
    }
    // Fill all pages. All the pages are new, ie. freshly allocated empty
    // pages, or a temporary copy of the old page.
    for (ptr = dist; ptr; ptr = ptr.next) {
      let data$: Mem = memOf($tmp = ptr.list), data = offOf($tmp);
      for (let i: number = 0; i < ptr.block.num; i++) {
        const thistup: IndexTupleData = IndexTupleData.of(ptrTo(data$, data));
        if (PageAddItemExtended(ptr.page, ptrTo(data$, data), IndexTupleSize(thistup), i + 1 & 0xffff, 0) === InvalidOffsetNumber) {
          throw elog(21, $c, 435, 'gistplacetopage')("failed to add item to index page in \"%s\"", rel.rd_rel.relname.data);
        }
        // If this is the first inserted/updated tuple, let the caller
        // know which page it landed on.
        if (newblkno !== null && ItemPointerEquals(thistup, itup[0])) {
          newblkno[0] = ptr.block.blkno;
        }
        data += IndexTupleSize(thistup);
      }
      // Set up rightlinks
      if (ptr.next !== null && ptr.block.blkno !== GIST_ROOT_BLKNO) {
        GISTPageOpaqueData.of((PageValidateSpecialPointer(ptr.page), ptr.page.$add(PageHeaderData.of(ptr.page).pd_special))).rightlink = ptr.next.block.blkno;
      } else {
        GISTPageOpaqueData.of((PageValidateSpecialPointer(ptr.page), ptr.page.$add(PageHeaderData.of(ptr.page).pd_special))).rightlink = oldrlink;
      }
      // Mark the all but the right-most page with the follow-right
      // flag. It will be cleared as soon as the downlink is inserted
      // into the parent, but this ensures that if we error out before
      // that, the index is still consistent. (in buffering build mode,
      // any error will abort the index build anyway, so this is not
      // needed.)
      if (ptr.next !== null && !is_rootsplit && markfollowright) {
        GISTPageOpaqueData.of((PageValidateSpecialPointer(ptr.page), ptr.page.$add(PageHeaderData.of(ptr.page).pd_special))).flags |= 8;
      } else {
        GISTPageOpaqueData.of((PageValidateSpecialPointer(ptr.page), ptr.page.$add(PageHeaderData.of(ptr.page).pd_special))).flags &= -9;
      }
      // Copy the NSN of the original page to all pages. The
      // F_FOLLOW_RIGHT flags ensure that scans will follow the
      // rightlinks until the downlinks are inserted.
      PageXLogRecPtrSet(GISTPageOpaqueData.of((PageValidateSpecialPointer(ptr.page), ptr.page.$add(PageHeaderData.of(ptr.page).pd_special))), oldnsn);
    }
    // gistXLogSplit() needs to WAL log a lot of pages, prepare WAL
    // insertion for that. NB: The number of pages and data segments
    // specified here must match the calculations in gistXLogSplit()!
    if (!is_build && (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0))) {
      XLogEnsureRecordSpace(npage, 1 + npage * 2);
    }
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    // Must mark buffers dirty before XLogInsert, even though we'll still
    // be changing their opaque fields below.
    for (ptr = dist; ptr; ptr = ptr.next) {
      MarkBufferDirty(ptr.buffer);
    }
    if (BufferIsValid(leftchildbuf)) {
      MarkBufferDirty(leftchildbuf);
    }
    // The first page in the chain was a temporary working copy meant to
    // replace the old page. Copy it over the old page.
    PageRestoreTempPage(dist.page, BufferGetPage(dist.buffer));
    dist.page = BufferGetPage(dist.buffer);
    // Write the WAL record.
    //
    // If we're building a new index, however, we don't WAL-log changes
    // yet. The LSN-NSN interlock between parent and child requires that
    // LSNs never move backwards, so set the LSNs to a value that's
    // smaller than any real or fake unlogged LSN that might be generated
    // later. (There can't be any concurrent scans during index build, so
    // we don't need to be able to detect concurrent splits yet.)
    if (is_build) {
      recptr = GistBuildLSN;
    } else {
      if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
        recptr = gistXLogSplit(is_leaf, dist, oldrlink, oldnsn, leftchildbuf, markfollowright);
      } else {
        recptr = XLogGetFakeLSN(rel);
      }
    }
    for (ptr = dist; ptr; ptr = ptr.next) {
      PageSetLSN(ptr.page, recptr);
    }
    // Return the new child buffers to the caller.
    //
    // If this was a root split, we've already inserted the downlink
    // pointers, in the form of a new root page. Therefore we can release
    // all the new buffers, and keep just the root page locked.
    if (is_rootsplit) {
      for (ptr = dist.next; ptr; ptr = ptr.next) {
        UnlockReleaseBuffer(ptr.buffer);
      }
    }
  } else {
    // Enough space.  We always get here if ntup==0.
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    // Delete old tuple if any, then insert new tuple(s) if any.  If
    // possible, use the fast path of PageIndexTupleOverwrite.
    if (oldoffnum !== 0 && oldoffnum <= 2048) {
      if (ntup === 1) {
        // One-for-one replacement, so use PageIndexTupleOverwrite
        if (!PageIndexTupleOverwrite(page, oldoffnum, itup[0], IndexTupleSize(itup[0]))) {
          throw elog(21, $c, 556, 'gistplacetopage')("failed to add item to index page in \"%s\"", rel.rd_rel.relname.data);
        }
      } else {
        // Delete old, then append new tuple(s) to page
        PageIndexTupleDelete(page, oldoffnum);
        gistfillbuffer(page, itup, ntup, InvalidOffsetNumber);
      }
    } else {
      // Just append new tuples at the end of the page
      gistfillbuffer(page, itup, ntup, InvalidOffsetNumber);
    }
    MarkBufferDirty(buffer);
    if (BufferIsValid(leftchildbuf)) {
      MarkBufferDirty(leftchildbuf);
    }
    if (is_build) {
      recptr = GistBuildLSN;
    } else {
      if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
        let ndeloffs: OffsetNumber = 0;
        const deloffs = new Uint16Array(1);
        if (oldoffnum !== 0 && oldoffnum <= 2048) {
          deloffs[0] = oldoffnum;
          ndeloffs = 1;
        }
        recptr = gistXLogUpdate(buffer, deloffs, ndeloffs, itup, ntup, leftchildbuf);
      } else {
        recptr = XLogGetFakeLSN(rel);
      }
    }
    PageSetLSN(page, recptr);
    if (newblkno) {
      newblkno[0] = blkno;
    }
  }
  // If we inserted the downlink for a child page, set NSN and clear
  // F_FOLLOW_RIGHT flag on the left child, so that concurrent scans know to
  // follow the rightlink if and only if they looked at the parent page
  // before we inserted the downlink.
  //
  // Note that we do this *after* writing the WAL record. That means that
  // the possible full page image in the WAL record does not include these
  // changes, and they must be replayed even if the page is restored from
  // the full page image. There's a chicken-and-egg problem: if we updated
  // the child pages first, we wouldn't know the recptr of the WAL record
  // we're about to write.
  if (BufferIsValid(leftchildbuf)) {
    const leftpg: Ptr = BufferGetPage(leftchildbuf);
    PageXLogRecPtrSet(GISTPageOpaqueData.of((PageValidateSpecialPointer(leftpg), leftpg.$add(PageHeaderData.of(leftpg).pd_special))), recptr);
    GISTPageOpaqueData.of((PageValidateSpecialPointer(leftpg), leftpg.$add(PageHeaderData.of(leftpg).pd_special))).flags &= -9;
    PageSetLSN(leftpg, recptr);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  return is_split;
}

/**
 * Workhorse routine for doing insertion into a GiST index. Note that
 * this routine assumes it is invoked in a short-lived memory context,
 * so it does not bother releasing palloc'd allocations.
 */
export function gistdoinsert(r: RelationData, itup: IndexTupleData, freespace: number, giststate: GISTSTATE, heapRel: RelationData, is_build: boolean): void {
  let iid: ItemIdData = null;
  let idxtuple: IndexTupleData = null;
  let stack: GISTInsertStack = null;
  let xlocked: boolean = false;
  const state_ = new GISTInsertState();
  state_.freespace = freespace;
  state_.r = r;
  state_.heapRel = heapRel;
  state_.is_build = is_build;
  const firststack = new GISTInsertStack();
  // Start from the root
  firststack.blkno = GIST_ROOT_BLKNO;
  firststack.lsn = InvalidXLogRecPtr;
  firststack.retry_from_parent = false;
  firststack.parent = null;
  firststack.downlinkoffnum = InvalidOffsetNumber;
  state_.stack = stack = firststack;
  // Walk down along the path of smallest penalty, updating the parent
  // pointers with the key we're inserting as we go. If we crash in the
  // middle, the tree is consistent, although the possible parent updates
  // were a waste.
  for (;;) {
    // If we split an internal page while descending the tree, we have to
    // retry at the parent. (Normally, the LSN-NSN interlock below would
    // also catch this and cause us to retry. But LSNs are not updated
    // during index build.)
    while (stack.retry_from_parent) {
      if (xlocked) {
        LockBuffer(stack.buffer, GIST_UNLOCK);
      }
      xlocked = false;
      ReleaseBuffer(stack.buffer);
      state_.stack = stack = stack.parent;
    }
    if (stack.lsn === 0) {
      stack.buffer = ReadBuffer(state_.r, stack.blkno);
    }
    // Be optimistic and grab shared lock first. Swap it for an exclusive
    // lock later if we need to update the page.
    if (!xlocked) {
      LockBuffer(stack.buffer, GIST_SHARE);
      gistcheckpage(state_.r, stack.buffer);
    }
    stack.page = BufferGetPage(stack.buffer);
    stack.lsn = xlocked ? PageGetLSN(stack.page) : BufferGetLSNAtomic(stack.buffer);
    // If this page was split but the downlink was never inserted to the
    // parent because the inserting backend crashed before doing that, fix
    // that now.
    if (GISTPageOpaqueData.of((PageValidateSpecialPointer(stack.page), stack.page.$add(PageHeaderData.of(stack.page).pd_special))).flags & 8) {
      if (!xlocked) {
        LockBuffer(stack.buffer, GIST_UNLOCK);
        LockBuffer(stack.buffer, GIST_EXCLUSIVE);
        xlocked = true;
        // someone might've completed the split when we unlocked
        if ((GISTPageOpaqueData.of((PageValidateSpecialPointer(stack.page), stack.page.$add(PageHeaderData.of(stack.page).pd_special))).flags & 8) === 0) {
          continue;
        }
      }
      gistfixsplit(state_, giststate);
      UnlockReleaseBuffer(stack.buffer);
      xlocked = false;
      state_.stack = stack = stack.parent;
      continue;
    }
    if (stack.blkno !== GIST_ROOT_BLKNO && stack.parent.lsn < PageXLogRecPtrGet(GISTPageOpaqueData.of((PageValidateSpecialPointer(stack.page), stack.page.$add(PageHeaderData.of(stack.page).pd_special)))) || (GISTPageOpaqueData.of((PageValidateSpecialPointer(stack.page), stack.page.$add(PageHeaderData.of(stack.page).pd_special))).flags & 2) !== 0) {
      // Concurrent split or page deletion detected. There's no
      // guarantee that the downlink for this page is consistent with
      // the tuple we're inserting anymore, so go back to parent and
      // rechoose the best child.
      UnlockReleaseBuffer(stack.buffer);
      xlocked = false;
      state_.stack = stack = stack.parent;
      continue;
    }
    if ((GISTPageOpaqueData.of((PageValidateSpecialPointer(stack.page), stack.page.$add(PageHeaderData.of(stack.page).pd_special))).flags & 1) === 0) {
      // This is an internal page so continue to walk down the tree.
      // Find the child node that has the minimum insertion penalty.
      let childblkno: BlockNumber = 0;
      let newtup: IndexTupleData = null;
      let item: GISTInsertStack = null;
      let downlinkoffnum: OffsetNumber = 0;
      downlinkoffnum = gistchoose(state_.r, stack.page, itup, giststate);
      iid = PageGetItemId(stack.page, downlinkoffnum);
      idxtuple = IndexTupleData.of(PageGetItem(stack.page, iid));
      childblkno = ItemPointerGetBlockNumber(idxtuple);
      // Check that it's not a leftover invalid tuple from pre-9.1
      if (ItemPointerGetOffsetNumber(idxtuple) === 0xfffe) {
        throw ereport(21, $c, 764, 'gistdoinsert')(errmsg("index \"%s\" contains an inner tuple marked as invalid", r.rd_rel.relname.data), errdetail("This is caused by an incomplete page split at crash recovery before upgrading to PostgreSQL 9.1."), errhint("Please REINDEX it."));
      }
      // Check that the key representing the target child node is
      // consistent with the key we're inserting. Update it if it's not.
      newtup = gistgetadjusted(state_.r, idxtuple, itup, giststate);
      if (newtup) {
        // Swap shared lock for an exclusive one. Beware, the page may
        // change while we unlock/lock the page...
        if (!xlocked) {
          LockBuffer(stack.buffer, GIST_UNLOCK);
          LockBuffer(stack.buffer, GIST_EXCLUSIVE);
          xlocked = true;
          stack.page = BufferGetPage(stack.buffer);
          if (PageGetLSN(stack.page) !== stack.lsn) {
            // the page was changed while we unlocked it, retry
            continue;
          }
        }
        // Update the tuple.
        //
        // We still hold the lock after gistinserttuple(), but it
        // might have to split the page to make the updated tuple fit.
        // In that case the updated tuple might migrate to the other
        // half of the split, so we have to go back to the parent and
        // descend back to the half that's a better fit for the new
        // tuple.
        if (gistinserttuple(state_, stack, giststate, newtup, downlinkoffnum)) {
          // If this was a root split, the root page continues to be
          // the parent and the updated tuple went to one of the
          // child pages, so we just need to retry from the root
          // page.
          if (stack.blkno !== GIST_ROOT_BLKNO) {
            UnlockReleaseBuffer(stack.buffer);
            xlocked = false;
            state_.stack = stack = stack.parent;
          }
          continue;
        }
      }
      LockBuffer(stack.buffer, GIST_UNLOCK);
      xlocked = false;
      // descend to the chosen child
      item = new GISTInsertStack();
      item.blkno = childblkno;
      item.parent = stack;
      item.downlinkoffnum = downlinkoffnum;
      state_.stack = stack = item;
    } else {
      // Leaf page. Insert the new key. We've already updated all the
      // parents on the way down, but we might have to split the page if
      // it doesn't fit. gistinserttuple() will take care of that.
      // Swap shared lock for an exclusive one. Be careful, the page may
      // change while we unlock/lock the page...
      if (!xlocked) {
        LockBuffer(stack.buffer, GIST_UNLOCK);
        LockBuffer(stack.buffer, GIST_EXCLUSIVE);
        xlocked = true;
        stack.page = BufferGetPage(stack.buffer);
        stack.lsn = PageGetLSN(stack.page);
        if (stack.blkno === GIST_ROOT_BLKNO) {
          // the only page that can become inner instead of leaf is
          // the root page, so for root we should recheck it
          if ((GISTPageOpaqueData.of((PageValidateSpecialPointer(stack.page), stack.page.$add(PageHeaderData.of(stack.page).pd_special))).flags & 1) === 0) {
            // very rare situation: during unlock/lock index with
            // number of pages = 1 was increased
            LockBuffer(stack.buffer, GIST_UNLOCK);
            xlocked = false;
            continue;
          }
          // we don't need to check root split, because checking
          // leaf/inner is enough to recognize split for root
        } else if ((GISTPageOpaqueData.of((PageValidateSpecialPointer(stack.page), stack.page.$add(PageHeaderData.of(stack.page).pd_special))).flags & 8) !== 0 || stack.parent.lsn < PageXLogRecPtrGet(GISTPageOpaqueData.of((PageValidateSpecialPointer(stack.page), stack.page.$add(PageHeaderData.of(stack.page).pd_special)))) || (GISTPageOpaqueData.of((PageValidateSpecialPointer(stack.page), stack.page.$add(PageHeaderData.of(stack.page).pd_special))).flags & 2) !== 0) {
          // The page was split or deleted while we momentarily
          // unlocked the page. Go back to parent.
          UnlockReleaseBuffer(stack.buffer);
          xlocked = false;
          state_.stack = stack = stack.parent;
          continue;
        }
      }
      // now state.stack->(page, buffer and blkno) points to leaf page
      gistinserttuple(state_, stack, giststate, itup, InvalidOffsetNumber);
      LockBuffer(stack.buffer, GIST_UNLOCK);
      // Release any pins we might still hold before exiting
      for (; stack; stack = stack.parent) {
        ReleaseBuffer(stack.buffer);
      }
      break;
    }
  }
}

/**
 * Traverse the tree to find path from root page to specified "child" block.
 *
 * returns a new insertion stack, starting from the parent of "child", up
 * to the root. *downlinkoffnum is set to the offset of the downlink in the
 * direct parent of child.
 *
 * To prevent deadlocks, this should lock only one page at a time.
 */
export function gistFindPath(r: RelationData, child: BlockNumber, downlinkoffnum: Arr<OffsetNumber>): GISTInsertStack {
  let page: Ptr = null;
  let buffer: Buffer = 0;
  let i: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let iid: ItemIdData = null;
  let idxtuple: IndexTupleData = null;
  let fifo: List = null;
  let top: GISTInsertStack = null;
  let ptr: GISTInsertStack = null;
  let blkno: BlockNumber = 0;
  top = new GISTInsertStack();
  top.blkno = GIST_ROOT_BLKNO;
  top.downlinkoffnum = InvalidOffsetNumber;
  fifo = list_make1_impl(T_List, list_make_ptr_cell(top));
  while (fifo !== null) {
    // Get next page to visit
    top = list_nth_cell(fifo, 0).ptr_value;
    fifo = list_delete_first(fifo);
    buffer = ReadBuffer(r, top.blkno);
    LockBuffer(buffer, GIST_SHARE);
    gistcheckpage(r, buffer);
    page = BufferGetPage(buffer);
    if (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 1) {
      // Because we scan the index top-down, all the rest of the pages
      // in the queue must be leaf pages as well.
      UnlockReleaseBuffer(buffer);
      break;
    }
    // currently, internal pages are never deleted
    top.lsn = BufferGetLSNAtomic(buffer);
    // If F_FOLLOW_RIGHT is set, the page to the right doesn't have a
    // downlink. This should not normally happen..
    if (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 8) {
      throw elog(21, $c, 963, 'gistFindPath')("concurrent GiST page split was incomplete");
    }
    if (top.parent !== null && top.parent.lsn < PageXLogRecPtrGet(GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)))) && GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink !== InvalidBlockNumber) {
      // sanity check
      // Page was split while we looked elsewhere. We didn't see the
      // downlink to the right page when we scanned the parent, so add
      // it to the queue now.
      //
      // Put the right page ahead of the queue, so that we visit it
      // next. That's important, because if this is the lowest internal
      // level, just above leaves, we might already have queued up some
      // leaf pages, and we assume that there can't be any non-leaf
      // pages behind leaf pages.
      ptr = new GISTInsertStack();
      ptr.blkno = GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink;
      ptr.downlinkoffnum = InvalidOffsetNumber;
      ptr.parent = top.parent;
      fifo = lcons(ptr, fifo);
    }
    maxoff = PageGetMaxOffsetNumber(page);
    for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
      iid = PageGetItemId(page, i);
      idxtuple = IndexTupleData.of(PageGetItem(page, iid));
      blkno = ItemPointerGetBlockNumber(idxtuple);
      if (blkno === child) {
        // Found it!
        UnlockReleaseBuffer(buffer);
        downlinkoffnum[0] = i;
        return top;
      } else {
        // Append this child to the list of pages to visit later
        ptr = new GISTInsertStack();
        ptr.blkno = blkno;
        ptr.downlinkoffnum = i;
        ptr.parent = top;
        fifo = lappend(fifo, ptr);
      }
    }
    UnlockReleaseBuffer(buffer);
  }
  throw elog(21, $c, 1016, 'gistFindPath')("failed to re-find parent of a page in index \"%s\", block %u", r.rd_rel.relname.data, child);
  return null; // keep compiler quiet
}

/**
 * Updates the stack so that child->parent is the correct parent of the
 * child. child->parent must be exclusively locked on entry, and will
 * remain so at exit, but it might not be the same page anymore.
 */
export function gistFindCorrectParent(r: RelationData, child: GISTInsertStack, is_build: boolean): void {
  let parent: GISTInsertStack = child.parent;
  let iid: ItemIdData = null;
  let idxtuple: IndexTupleData = null;
  let maxoff: OffsetNumber = 0;
  let ptr: GISTInsertStack = null;
  gistcheckpage(r, parent.buffer);
  parent.page = BufferGetPage(parent.buffer);
  maxoff = PageGetMaxOffsetNumber(parent.page);
  // Check if the downlink is still where it was before
  if (child.downlinkoffnum !== InvalidOffsetNumber && child.downlinkoffnum <= maxoff) {
    iid = PageGetItemId(parent.page, child.downlinkoffnum);
    idxtuple = IndexTupleData.of(PageGetItem(parent.page, iid));
    if (ItemPointerGetBlockNumber(idxtuple) === child.blkno) {
      return; // still there
    }
  }
  // The page has changed since we looked. During normal operation, every
  // update of a page changes its LSN, so the LSN we memorized should have
  // changed too.
  //
  // During index build, however, we don't WAL-log the changes until we have
  // built the index, so the LSN doesn't change. There is no concurrent
  // activity during index build, but we might have changed the parent
  // ourselves.
  //
  // We will also get here if child->downlinkoffnum is invalid. That happens
  // if 'parent' had been updated by an earlier call to this function on its
  // grandchild, which had to move right.
  // Scan the page to re-find the downlink. If the page was split, it might
  // have moved to a different page, so follow the right links until we find
  // it.
  while (true) {
    let i: OffsetNumber = 0;
    maxoff = PageGetMaxOffsetNumber(parent.page);
    for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
      iid = PageGetItemId(parent.page, i);
      idxtuple = IndexTupleData.of(PageGetItem(parent.page, iid));
      if (ItemPointerGetBlockNumber(idxtuple) === child.blkno) {
        // yes!!, found
        child.downlinkoffnum = i;
        return;
      }
    }
    parent.blkno = GISTPageOpaqueData.of((PageValidateSpecialPointer(parent.page), parent.page.$add(PageHeaderData.of(parent.page).pd_special))).rightlink;
    parent.downlinkoffnum = InvalidOffsetNumber;
    UnlockReleaseBuffer(parent.buffer);
    if (parent.blkno === InvalidBlockNumber) {
      // End of chain and still didn't find parent. It's a very-very
      // rare situation when the root was split.
      break;
    }
    parent.buffer = ReadBuffer(r, parent.blkno);
    LockBuffer(parent.buffer, GIST_EXCLUSIVE);
    gistcheckpage(r, parent.buffer);
    parent.page = BufferGetPage(parent.buffer);
  }
  // awful!!, we need search tree to find parent ... , but before we should
  // release all old parent
  ptr = child.parent.parent; // child->parent already released above
  while (ptr) {
    ReleaseBuffer(ptr.buffer);
    ptr = ptr.parent;
  }
  // ok, find new path
  ptr = parent = gistFindPath(r, child.blkno, child.downlinkoffnum$);
  // read all buffers as expected by caller
  // note we don't lock them or gistcheckpage them here!
  while (ptr) {
    ptr.buffer = ReadBuffer(r, ptr.blkno);
    ptr.page = BufferGetPage(ptr.buffer);
    ptr = ptr.parent;
  }
  // install new chain of parents to stack
  child.parent = parent;
  // make recursive call to normal processing
  LockBuffer(child.parent.buffer, GIST_EXCLUSIVE);
  gistFindCorrectParent(r, child, is_build);
}

/** Form a downlink pointer for the page in 'buf'. */
export function gistformdownlink(rel: RelationData, buf: Buffer, giststate: GISTSTATE, stack: GISTInsertStack, is_build: boolean): IndexTupleData {
  const page: Ptr = BufferGetPage(buf);
  let maxoff: OffsetNumber = 0;
  let offset: OffsetNumber = 0;
  let downlink: IndexTupleData = null;
  maxoff = PageGetMaxOffsetNumber(page);
  for (offset = FirstOffsetNumber; offset <= maxoff; offset = 1 + offset & 0xffff) {
    const ituple: IndexTupleData = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, offset)));
    if (downlink === null) {
      downlink = CopyIndexTuple(ituple);
    } else {
      let newdownlink: IndexTupleData = null;
      newdownlink = gistgetadjusted(rel, downlink, ituple, giststate);
      if (newdownlink) {
        downlink = newdownlink;
      }
    }
  }
  // If the page is completely empty, we can't form a meaningful downlink
  // for it. But we have to insert a downlink for the page. Any key will do,
  // as long as its consistent with the downlink of parent page, so that we
  // can legally insert it to the parent. A minimal one that matches as few
  // scans as possible would be best, to keep scans from doing useless work,
  // but we don't know how to construct that. So we just use the downlink of
  // the original page that was split - that's as far from optimal as it can
  // get but will do..
  if (downlink === null) {
    let iid: ItemIdData = null;
    LockBuffer(stack.parent.buffer, GIST_EXCLUSIVE);
    gistFindCorrectParent(rel, stack, is_build);
    iid = PageGetItemId(stack.parent.page, stack.downlinkoffnum);
    downlink = IndexTupleData.of(PageGetItem(stack.parent.page, iid));
    downlink = CopyIndexTuple(downlink);
    LockBuffer(stack.parent.buffer, GIST_UNLOCK);
  }
  ItemPointerSetBlockNumber(downlink, BufferGetBlockNumber(buf));
  ItemPointerSetOffsetNumber(downlink, 0xffff);
  return downlink;
}

/** Complete the incomplete split of state->stack->page. */
export function gistfixsplit(state_: GISTInsertState, giststate: GISTSTATE): void {
  const stack: GISTInsertStack = state_.stack;
  let buf: Buffer = 0;
  let page: Ptr = null;
  let splitinfo: List = null;
  ereport(15, $c, 1207, 'gistfixsplit')?.(errmsg("fixing incomplete split in index \"%s\", block %u", state_.r.rd_rel.relname.data, stack.blkno));
  buf = stack.buffer;
  // Read the chain of split pages, following the rightlinks. Construct a
  // downlink tuple for each page.
  for (;;) {
    const si: GISTPageSplitInfo = new GISTPageSplitInfo();
    let downlink: IndexTupleData = null;
    page = BufferGetPage(buf);
    // Form the new downlink tuples to insert to parent
    downlink = gistformdownlink(state_.r, buf, giststate, stack, state_.is_build);
    si.buf = buf;
    si.downlink = downlink;
    splitinfo = lappend(splitinfo, si);
    if (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 8) {
      // lock next page
      buf = ReadBuffer(state_.r, GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink);
      LockBuffer(buf, GIST_EXCLUSIVE);
    } else {
      break;
    }
  }
  // Insert the downlinks
  gistfinishsplit(state_, stack, giststate, splitinfo, false);
}

/**
 * Insert or replace a tuple in stack->buffer. If 'oldoffnum' is valid, the
 * tuple at 'oldoffnum' is replaced, otherwise the tuple is inserted as new.
 * 'stack' represents the path from the root to the page being updated.
 *
 * The caller must hold an exclusive lock on stack->buffer.  The lock is still
 * held on return, but the page might not contain the inserted tuple if the
 * page was split. The function returns true if the page was split, false
 * otherwise.
 */
export function gistinserttuple(state_: GISTInsertState, stack: GISTInsertStack, giststate: GISTSTATE, tuple_in: IndexTupleData, oldoffnum: OffsetNumber): boolean {
  const tuple = [tuple_in];
  return gistinserttuples(state_, stack, giststate, tuple, 1, oldoffnum, InvalidBuffer, InvalidBuffer, false, false);
}

/**
 * An extended workhorse version of gistinserttuple(). This version allows
 * inserting multiple tuples, or replacing a single tuple with multiple tuples.
 * This is used to recursively update the downlinks in the parent when a page
 * is split.
 *
 * If leftchild and rightchild are valid, we're inserting/replacing the
 * downlink for rightchild, and leftchild is its left sibling. We clear the
 * F_FOLLOW_RIGHT flag and update NSN on leftchild, atomically with the
 * insertion of the downlink.
 *
 * To avoid holding locks for longer than necessary, when recursing up the
 * tree to update the parents, the locking is a bit peculiar here. On entry,
 * the caller must hold an exclusive lock on stack->buffer, as well as
 * leftchild and rightchild if given. On return:
 *
 * - Lock on stack->buffer is released, if 'unlockbuf' is true. The page is
 *   always kept pinned, however.
 * - Lock on 'leftchild' is released, if 'unlockleftchild' is true. The page
 *   is kept pinned.
 * - Lock and pin on 'rightchild' are always released.
 *
 * Returns 'true' if the page had to be split. Note that if the page was
 * split, the inserted/updated tuples might've been inserted to a right
 * sibling of stack->buffer instead of stack->buffer itself.
 */
export function gistinserttuples(state_: GISTInsertState, stack: GISTInsertStack, giststate: GISTSTATE, tuples: Arr<IndexTupleData>, ntup: number, oldoffnum: OffsetNumber, leftchild: Buffer, rightchild: Buffer, unlockbuf: boolean, unlockleftchild: boolean): boolean {
  const splitinfo = [null] as Arr<List>;
  let is_split: boolean = false;
  // Check for any rw conflicts (in serializable isolation level) just
  // before we intend to modify the page
  CheckForSerializableConflictIn(state_.r, null, BufferGetBlockNumber(stack.buffer));
  // Insert the tuple(s) to the page, splitting the page if necessary
  is_split = gistplacetopage(state_.r, state_.freespace, giststate, stack.buffer, tuples, ntup, oldoffnum, null, leftchild, splitinfo, true, state_.heapRel, state_.is_build);
  // Before recursing up in case the page was split, release locks on the
  // child pages. We don't need to keep them locked when updating the
  // parent.
  if (BufferIsValid(rightchild)) {
    UnlockReleaseBuffer(rightchild);
  }
  if (BufferIsValid(leftchild) && unlockleftchild) {
    LockBuffer(leftchild, GIST_UNLOCK);
  }
  // If we had to split, insert/update the downlinks in the parent. If the
  // caller requested us to release the lock on stack->buffer, tell
  // gistfinishsplit() to do that as soon as it's safe to do so. If we
  // didn't have to split, release it ourselves.
  if (splitinfo[0]) {
    gistfinishsplit(state_, stack, giststate, splitinfo[0], unlockbuf);
  } else if (unlockbuf) {
    LockBuffer(stack.buffer, GIST_UNLOCK);
  }
  return is_split;
}

/**
 * Finish an incomplete split by inserting/updating the downlinks in parent
 * page. 'splitinfo' contains all the child pages involved in the split,
 * from left-to-right.
 *
 * On entry, the caller must hold a lock on stack->buffer and all the child
 * pages in 'splitinfo'. If 'unlockbuf' is true, the lock on stack->buffer is
 * released on return. The child pages are always unlocked and unpinned.
 */
export function gistfinishsplit(state_: GISTInsertState, stack: GISTInsertStack, giststate: GISTSTATE, splitinfo: List, unlockbuf: boolean): void {
  let right: GISTPageSplitInfo = null;
  let left: GISTPageSplitInfo = null;
  // A split always contains at least two halves
  // We need to insert downlinks for each new page, and update the downlink
  // for the original (leftmost) page in the split. Begin at the rightmost
  // page, inserting one downlink at a time until there's only two pages
  // left. Finally insert the downlink for the last new page and update the
  // downlink for the original page as one operation.
  LockBuffer(stack.parent.buffer, GIST_EXCLUSIVE);
  // Insert downlinks for the siblings from right to left, until there are
  // only two siblings left.
  for (let pos: number = list_length(splitinfo) - 1; pos > 1; pos--) {
    right = list_nth(splitinfo, pos);
    left = list_nth(splitinfo, pos - 1);
    gistFindCorrectParent(state_.r, stack, state_.is_build);
    if (gistinserttuples(state_, stack.parent, giststate, right.downlink$, 1, InvalidOffsetNumber, left.buf, right.buf, false, false)) {
      // If the parent page was split, the existing downlink might have
      // moved.
      stack.downlinkoffnum = InvalidOffsetNumber;
    }
    // gistinserttuples() released the lock on right->buf.
  }
  right = list_nth_cell(splitinfo, 1).ptr_value;
  left = list_nth_cell(splitinfo, 0).ptr_value;
  const tuples: Arr<IndexTupleData> = newArray(2, null);
  // Finally insert downlink for the remaining right page and update the
  // downlink for the original page to not contain the tuples that were
  // moved to the new pages.
  tuples[0] = left.downlink;
  tuples[1] = right.downlink;
  gistFindCorrectParent(state_.r, stack, state_.is_build);
  gistinserttuples(state_, stack.parent, giststate, tuples, 2, stack.downlinkoffnum, left.buf, right.buf, true, unlockbuf);
  // Unlock parent
  // Unlock stack->buffer if caller
  // wants that
  // The downlink might have moved when we updated it. Even if the page
  // wasn't split, because gistinserttuples() implements updating the old
  // tuple by removing and re-inserting it!
  stack.downlinkoffnum = InvalidOffsetNumber;
  // If we split the page because we had to adjust the downlink on an
  // internal page, while descending the tree for inserting a new tuple,
  // then this might no longer be the correct page for the new tuple. The
  // downlink to this page might not cover the new tuple anymore, it might
  // need to go to the newly-created right sibling instead. Tell the caller
  // to walk back up the stack, to re-check at the parent which page to
  // insert to.
  //
  // Normally, the LSN-NSN interlock during the tree descend would also
  // detect that a concurrent split happened (by ourselves), and cause us to
  // retry at the parent. But that mechanism doesn't work during index
  // build, because we don't do WAL-logging, and don't update LSNs, during
  // index build.
  stack.retry_from_parent = true;
}

/**
 * gistSplit -- split a page in the tree and fill struct
 * used for XLOG and real writes buffers. Function is recursive, ie
 * it will split page until keys will fit in every page.
 */
export function gistSplit(r: RelationData, page: Ptr, itup: Arr<IndexTupleData>, len: number, giststate: GISTSTATE): SplitPageLayout {
  let lvectup: Arr<IndexTupleData> = null;
  let rvectup: Arr<IndexTupleData> = null;
  let i: number = 0;
  let res: SplitPageLayout = null;
  // this should never recurse very deeply, but better safe than sorry
  check_stack_depth();
  // there's no point in splitting an empty page
  // If a single tuple doesn't fit on a page, no amount of splitting will
  // help.
  if (len === 1) {
    throw ereport(21, $c, 1473, 'gistSplit')(errcode(261), errmsg("index row size %zu exceeds maximum %zu for index \"%s\"", IndexTupleSize(itup[0]), 8152, r.rd_rel.relname.data));
  }
  const v = new GistSplitVector();
  fillAs(v.spl_lisnull, "bool", 1, 1 * giststate.nonLeafTupdesc.natts);
  fillAs(v.spl_risnull, "bool", 1, 1 * giststate.nonLeafTupdesc.natts);
  gistSplitByKey(r, page, itup, len, giststate, v, 0);
  // form left and right vector
  lvectup = newArray(len + 1, null);
  rvectup = newArray(len + 1, null);
  for (i = 0; i < v.spl_nleft; i++) {
    lvectup[i] = itup[v.spl_left[i] - 1];
  }
  for (i = 0; i < v.spl_nright; i++) {
    rvectup[i] = itup[v.spl_right[i] - 1];
  }
  // finalize splitting (may need another split)
  if (!gistfitpage(rvectup, v.spl_nright)) {
    res = gistSplit(r, page, rvectup, v.spl_nright, giststate);
  } else {
    {
      const tmp: SplitPageLayout = new SplitPageLayout();
      tmp.block.blkno = 0xffffffff;
      tmp.buffer = 0;
      tmp.next = res;
      res = tmp;
    }
    res.block.num = v.spl_nright;
    res.list = gistfillitupvec(rvectup, v.spl_nright, res.lenlist$);
    res.itup = gistFormTuple(giststate, r, v.spl_rattr, v.spl_risnull, false);
  }
  if (!gistfitpage(lvectup, v.spl_nleft)) {
    let resptr: SplitPageLayout = null;
    let subres: SplitPageLayout = null;
    resptr = subres = gistSplit(r, page, lvectup, v.spl_nleft, giststate);
    // install on list's tail
    while (resptr.next) {
      resptr = resptr.next;
    }
    resptr.next = res;
    res = subres;
  } else {
    {
      const tmp: SplitPageLayout = new SplitPageLayout();
      tmp.block.blkno = 0xffffffff;
      tmp.buffer = 0;
      tmp.next = res;
      res = tmp;
    }
    res.block.num = v.spl_nleft;
    res.list = gistfillitupvec(lvectup, v.spl_nleft, res.lenlist$);
    res.itup = gistFormTuple(giststate, r, v.spl_lattr, v.spl_lisnull, false);
  }
  return res;
}

/** Create a GISTSTATE and fill it with information about the index */
export function initGISTstate(index: RelationData): GISTSTATE {
  let giststate: GISTSTATE = null;
  let scanCxt: MemoryContextData = null;
  let oldCxt: MemoryContextData = null;
  let i: number = 0;
  // safety check to protect fixed-size arrays in GISTSTATE
  if (index.rd_att.natts > INDEX_MAX_KEYS) {
    throw elog(21, $c, 1546, 'initGISTstate')("numberOfAttributes %d > %d", index.rd_att.natts, 32);
  }
  // Create the memory context that will hold the GISTSTATE
  scanCxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("GiST scan context"), 0, 8192, 8388608);
  oldCxt = MemoryContextSwitchTo(scanCxt);
  // Create and fill in the GISTSTATE
  giststate = new GISTSTATE();
  giststate.scanCxt = scanCxt;
  giststate.tempCxt = scanCxt; // caller must change this if needed
  giststate.leafTupdesc = index.rd_att;
  // The truncated tupdesc for non-leaf index tuples, which doesn't contain
  // the INCLUDE attributes.
  //
  // It is used to form tuples during tuple adjustment and page split.
  // B-tree creates shortened tuple descriptor for every truncated tuple,
  // because it is doing this less often: it does not have to form truncated
  // tuples during page split.  Also, B-tree is not adjusting tuples on
  // internal pages the way GiST does.
  giststate.nonLeafTupdesc = CreateTupleDescTruncatedCopy(index.rd_att, index.rd_index.indnkeyatts);
  for (i = 0; i < index.rd_index.indnkeyatts; i++) {
    fmgr_info_copy(giststate.consistentFn[i], index_getprocinfo(index, toInt16(i + 1), GIST_CONSISTENT_PROC), scanCxt);
    fmgr_info_copy(giststate.unionFn[i], index_getprocinfo(index, toInt16(i + 1), GIST_UNION_PROC), scanCxt);
    // opclasses are not required to provide a Compress method
    if (index_getprocid(index, toInt16(i + 1), 3) !== 0) {
      fmgr_info_copy(giststate.compressFn[i], index_getprocinfo(index, toInt16(i + 1), GIST_COMPRESS_PROC), scanCxt);
    } else {
      giststate.compressFn[i].fn_oid = InvalidOid;
    }
    // opclasses are not required to provide a Decompress method
    if (index_getprocid(index, toInt16(i + 1), 4) !== 0) {
      fmgr_info_copy(giststate.decompressFn[i], index_getprocinfo(index, toInt16(i + 1), GIST_DECOMPRESS_PROC), scanCxt);
    } else {
      giststate.decompressFn[i].fn_oid = InvalidOid;
    }
    fmgr_info_copy(giststate.penaltyFn[i], index_getprocinfo(index, toInt16(i + 1), GIST_PENALTY_PROC), scanCxt);
    fmgr_info_copy(giststate.picksplitFn[i], index_getprocinfo(index, toInt16(i + 1), GIST_PICKSPLIT_PROC), scanCxt);
    fmgr_info_copy(giststate.equalFn[i], index_getprocinfo(index, toInt16(i + 1), GIST_EQUAL_PROC), scanCxt);
    // opclasses are not required to provide a Distance method
    if (index_getprocid(index, toInt16(i + 1), 8) !== 0) {
      fmgr_info_copy(giststate.distanceFn[i], index_getprocinfo(index, toInt16(i + 1), GIST_DISTANCE_PROC), scanCxt);
    } else {
      giststate.distanceFn[i].fn_oid = InvalidOid;
    }
    // opclasses are not required to provide a Fetch method
    if (index_getprocid(index, toInt16(i + 1), 9) !== 0) {
      fmgr_info_copy(giststate.fetchFn[i], index_getprocinfo(index, toInt16(i + 1), GIST_FETCH_PROC), scanCxt);
    } else {
      giststate.fetchFn[i].fn_oid = InvalidOid;
    }
    // If the index column has a specified collation, we should honor that
    // while doing comparisons.  However, we may have a collatable storage
    // type for a noncollatable indexed data type.  If there's no index
    // collation then specify default collation in case the support
    // functions need collation.  This is harmless if the support
    // functions don't care about collation, so we just do it
    // unconditionally.  (We could alternatively call get_typcollation,
    // but that seems like expensive overkill --- there aren't going to be
    // any cases where a GiST storage type has a nondefault collation.)
    if (index.rd_indcollation[i] !== 0) {
      giststate.supportCollation[i] = index.rd_indcollation[i];
    } else {
      giststate.supportCollation[i] = DEFAULT_COLLATION_OID;
    }
  }
  // No opclass information for INCLUDE attributes
  for (; i < index.rd_att.natts; i++) {
    giststate.consistentFn[i].fn_oid = InvalidOid;
    giststate.unionFn[i].fn_oid = InvalidOid;
    giststate.compressFn[i].fn_oid = InvalidOid;
    giststate.decompressFn[i].fn_oid = InvalidOid;
    giststate.penaltyFn[i].fn_oid = InvalidOid;
    giststate.picksplitFn[i].fn_oid = InvalidOid;
    giststate.equalFn[i].fn_oid = InvalidOid;
    giststate.distanceFn[i].fn_oid = InvalidOid;
    giststate.fetchFn[i].fn_oid = InvalidOid;
    giststate.supportCollation[i] = InvalidOid;
  }
  MemoryContextSwitchTo(oldCxt);
  return giststate;
}

export function freeGISTstate(giststate: GISTSTATE): void {
  // It's sufficient to delete the scanCxt
  MemoryContextDelete(giststate.scanCxt);
}

/**
 * gistprunepage() -- try to remove LP_DEAD items from the given page.
 * Function assumes that buffer is exclusively locked.
 */
export function gistprunepage(rel: RelationData, page: Ptr, buffer: Buffer, heapRel: RelationData): void {
  let ndeletable: number = 0;
  let offnum: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  // Scan over all items to see which ones need to be deleted according to
  // LP_DEAD flags.
  maxoff = PageGetMaxOffsetNumber(page);
  const deletable = numbers(Uint16Array, 408);
  for (offnum = FirstOffsetNumber; offnum <= maxoff; offnum = 1 + offnum & 0xffff) {
    const itemId: ItemIdData = PageGetItemId(page, offnum);
    if ((itemId.lp_flags | 0) === 3) {
      deletable[ndeletable++] = offnum;
    }
  }
  if (ndeletable > 0) {
    let snapshotConflictHorizon: TransactionId = InvalidTransactionId;
    if (wal_level >= WAL_LEVEL_REPLICA && (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0))) {
      snapshotConflictHorizon = index_compute_xid_horizon_for_tuples(rel, heapRel, buffer, deletable, ndeletable);
    }
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    PageIndexMultiDelete(page, deletable, ndeletable);
    // Mark the page as not containing any LP_DEAD items.  This is not
    // certainly true (there might be some that have recently been marked,
    // but weren't included in our target-item list), but it will almost
    // always be true and it doesn't seem worth an additional page scan to
    // check it. Remember that F_HAS_GARBAGE is only a hint anyway.
    GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags &= -17;
    MarkBufferDirty(buffer);
    // XLOG stuff
    if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
      let recptr: XLogRecPtr = 0;
      recptr = gistXLogDelete(buffer, deletable, ndeletable, snapshotConflictHorizon, heapRel);
      PageSetLSN(page, recptr);
    } else {
      PageSetLSN(page, XLogGetFakeLSN(rel));
    }
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
  }
  // Note: if we didn't find any LP_DEAD items, then the page's
  // F_HAS_GARBAGE hint bit is falsely set.  We do not bother expending a
  // separate write to clear it, however.  We will clear it when we split
  // the page.
}

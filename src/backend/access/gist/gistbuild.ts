// gistbuild.c
//   build algorithm for GiST indexes implementation.
//
// There are two different strategies:
//
// 1. Sort all input tuples, pack them into GiST leaf pages in the sorted
//    order, and create downlinks and internal pages as we go. This builds
//    the index from the bottom up, similar to how B-tree index build
//    works.
//
// 2. Start with an empty index, and insert all tuples one by one.
//
// The sorted method is used if the operator classes for all columns have
// a 'sortsupport' defined. Otherwise, we resort to the second strategy.
//
// The second strategy can optionally use buffers at different levels of
// the tree to reduce I/O, see "Buffering build algorithm" in the README
// for a more detailed explanation. It initially calls insert over and
// over, but switches to the buffered algorithm after a certain number of
// tuples (unless buffering mode is disabled).
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/gist/gistbuild.c
import { createTempGistContext, freeGISTstate, gistSplit, gistdoinsert, gistplacetopage, initGISTstate } from './gist.ts';
import { gistFreeBuildBuffers, gistGetNodeBuffer, gistInitBuildBuffers, gistPopItupFromNodeBuffer, gistPushItupToNodeBuffer, gistRelocateBuildBuffersOnSplit, gistUnloadNodeBuffers } from './gistbuildbuffers.ts';
import { GISTInitBuffer, gistCompressValues, gistFormTuple, gistNewBuffer, gistcheckpage, gistchoose, gistextractpage, gistfillbuffer, gistfillitupvec, gistgetadjusted, gistinitpage, gistjoinvector, gistunion } from './gistutil.ts';
import { index_getprocid } from '../index/indexam.ts';
import { wal_level } from '../transam/xlog.ts';
import { log_newpage_range } from '../transam/xloginsert.ts';
import { lcons, list_delete_first, list_free_deep } from '../../nodes/list.ts';
import { effective_cache_size } from '../../optimizer/path/costsize.ts';
import { BufferGetBlockNumber, MarkBufferDirty, ReadBuffer, RelationGetNumberOfBlocksInFork, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { PageAddItemExtended, PageGetFreeSpace } from '../../storage/page/bufpage.ts';
import { smgr_bulk_finish, smgr_bulk_get_buf, smgr_bulk_start_rel, smgr_bulk_write } from '../../storage/smgr/bulk_write.ts';
import { smgrnblocks } from '../../storage/smgr/smgr.ts';
import { CritSectionCount, maintenance_work_mem, set_CritSectionCount } from '../../utils/init/globals.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { tuplesort_end, tuplesort_performsort } from '../../utils/sort/tuplesort.ts';
import { tuplesort_begin_index_gist, tuplesort_getindextuple, tuplesort_putindextuplevalues } from '../../utils/sort/tuplesortvariants.ts';
import { IndexBuildResult } from '../../../include/access/genam.ts';
import { F_LEAF, GISTPageOpaqueData, GIST_SORTSUPPORT_PROC, GistBuildLSN } from '../../../include/access/gist.ts';
import { GIST_DEFAULT_FILLFACTOR, GIST_EXCLUSIVE, GIST_OPTION_BUFFERING_OFF, GIST_OPTION_BUFFERING_ON, GIST_ROOT_BLKNO, GIST_SHARE, GiSTOptions, SplitPageLayout } from '../../../include/access/gist_private.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { table_index_build_scan } from '../../../include/access/tableam.inline.ts';
import { TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BufferGetPage, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData, SizeOfPageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerGetBlockNumber, ItemPointerSetBlockNumber } from '../../../include/storage/itemptr.inline.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { RelationGetSmgr } from '../../../include/utils/rel.inline.ts';
import { TUPLESORT_NONE } from '../../../include/utils/tuplesort.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, elemAt, memOf, memcpy, newArray, numbers, offOf, ptrTo, scalarBox, setArr, setPlain, sizeof, toInt16, typed, zeroArr } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { hash_create, hash_search } from '../../../runtime/hash.ts';
import { pow, rint } from '../../../runtime/libc.ts';
import { palloc, palloc0, pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { BulkWriteState } from '../../storage/smgr/bulk_write.ts';
import type { Tuplesortstate } from '../../utils/sort/tuplesort.ts';
import type { GISTBuildBuffers, GISTNodeBuffer, GISTPageSplitInfo, GISTSTATE } from '../../../include/access/gist_private.ts';
import type { CompactAttribute } from '../../../include/access/tupdesc.ts';
import type { PGIOAlignedBlock } from '../../../include/c.ts';
import type { IndexInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { ItemPointerData } from '../../../include/storage/itemptr.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const GIST_SORTED_BUILD_PAGE_NUM = 4;
export const BUFFERING_MODE_TUPLE_SIZE_STATS_TARGET = 4096;
export const BUFFERING_MODE_SWITCH_CHECK_STEP = 256;

/**
 * Strategy used to build the index. It can change between the
 * GIST_BUFFERING_* modes on the fly, but if the Sorted method is used,
 * that needs to be decided up-front and cannot be changed afterwards.
 */

export const GIST_SORTED_BUILD: number = 0;
export const GIST_BUFFERING_DISABLED: number = 1;
export const GIST_BUFFERING_AUTO: number = 2;
export const GIST_BUFFERING_STATS: number = 3;
export const GIST_BUFFERING_ACTIVE: number = 4;

export type GistBuildMode = number;

/** Working state for gistbuild and its callback */
export class GISTBuildState extends Struct {
  indexrel: RelationData = null;
  heaprel: RelationData = null;
  giststate: GISTSTATE = null;
  /** amount of free space to leave on pages */
  freespace: number = 0;
  buildMode: number = 0;
  /** number of tuples indexed */
  indtuples: bigint = 0n;
  /** total size of all indexed tuples */
  indtuplesSize: bigint = 0n;
  gfbb: GISTBuildBuffers = null;
  parentMap: HTAB = null;
  /** state data for tuplesort.c */
  sortstate: Tuplesortstate = null;
  pages_allocated: BlockNumber = 0;
  bulkstate: BulkWriteState = null;
  $copy(s: any): void { this.indexrel = s.indexrel; this.heaprel = s.heaprel; this.giststate = s.giststate; this.freespace = s.freespace; this.buildMode = s.buildMode; this.indtuples = s.indtuples; this.indtuplesSize = s.indtuplesSize; this.gfbb = s.gfbb; this.parentMap = s.parentMap; this.sortstate = s.sortstate; this.pages_allocated = s.pages_allocated; this.bulkstate = s.bulkstate; }
  $clear(): void { this.indexrel = null; this.heaprel = null; this.giststate = null; this.freespace = 0; this.buildMode = 0; this.indtuples = 0n; this.indtuplesSize = 0n; this.gfbb = null; this.parentMap = null; this.sortstate = null; this.pages_allocated = 0; this.bulkstate = null; }
  static at(p: GISTBuildState, i: number): GISTBuildState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["indexrel", 0, "ptr", 0], ["heaprel", 8, "ptr", 0], ["giststate", 16, "ptr", 0], ["freespace", 24, "un64", 0], ["buildMode", 32, "e32", 0], ["indtuples", 40, "i64", 0], ["indtuplesSize", 48, "i64", 0], ["gfbb", 56, "ptr", 0], ["parentMap", 64, "ptr", 0], ["sortstate", 72, "ptr", 0], ["pages_allocated", 80, "u32", 0], ["bulkstate", 88, "ptr", 0]];
}

/**
 * In sorted build, we use a stack of these structs, one for each level,
 * to hold an in-memory buffer of last pages at the level.
 *
 * Sorting GiST build requires good linearization of the sort opclass. This is
 * not always the case in multidimensional data. To tackle the anomalies, we
 * buffer index tuples and apply picksplit that can be multidimension-aware.
 */
export class GistSortedBuildLevelState extends Struct {
  current_page: number = 0;
  last_blkno: BlockNumber = 0;
  /** Upper level, if any */
  parent: GistSortedBuildLevelState = null;
  pages: Arr<Ptr> = newArray(4, null);
  $copy(s: any): void { this.current_page = s.current_page; this.last_blkno = s.last_blkno; this.parent = s.parent; setArr(this.pages, s.pages, 4); }
  $clear(): void { this.current_page = 0; this.last_blkno = 0; this.parent = null; zeroArr(this.pages, "ptr", 4, null); }
  static at(p: GistSortedBuildLevelState, i: number): GistSortedBuildLevelState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["current_page", 0, "i32", 0], ["last_blkno", 4, "u32", 0], ["parent", 8, "ptr", 0], ["pages", 16, "ptr[]", 4]];
}

export class ParentMapEntry extends Struct {
  /** hash key */
  childblkno: BlockNumber = 0;
  parentblkno: BlockNumber = 0;
  $copy(s: any): void { this.childblkno = s.childblkno; this.parentblkno = s.parentblkno; }
  $clear(): void { this.childblkno = 0; this.parentblkno = 0; }
  static at(p: ParentMapEntry, i: number): ParentMapEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["childblkno", 0, "u32", 0], ["parentblkno", 4, "u32", 0]];
}

/** For error reports. */
const $c = 'gistbuild.c';

// Step of index tuples for check whether to switch to buffering build mode

// Number of tuples to process in the slow way before switching to buffering
// mode, when buffering is explicitly turned on. Also, the number of tuples
// to process between readjusting the buffer size parameter, while in
// buffering mode.

// Strategy used to build the index. It can change between the
// GIST_BUFFERING_* modes on the fly, but if the Sorted method is used,
// that needs to be decided up-front and cannot be changed afterwards.

// bottom-up build by sorting

// in regular build mode and aren't going to
// switch

// in regular build mode, but will switch to
// buffering build mode if the index grows too
// big

// gathering statistics of index tuple size
// before switching to the buffering build
// mode

// in buffering build mode

// Working state for gistbuild and its callback

// amount of free space to leave on pages

// number of tuples indexed

// Extra data structures used during a buffering build. 'gfbb' contains
// information related to managing the build buffers. 'parentMap' is a
// lookup table of the parent of each internal page.

// total size of all indexed tuples

// Extra data structures used during a sorting build.

// state data for tuplesort.c

// In sorted build, we use a stack of these structs, one for each level,
// to hold an in-memory buffer of last pages at the level.
//
// Sorting GiST build requires good linearization of the sort opclass. This is
// not always the case in multidimensional data. To tackle the anomalies, we
// buffer index tuples and apply picksplit that can be multidimension-aware.

// Upper level, if any

// prototypes for private functions

/** Main entry point to GiST index build. */
export function gistbuild(heap: RelationData, index: RelationData, indexInfo: IndexInfo): IndexBuildResult {
  let result: IndexBuildResult = null;
  let reltuples: number = 0;
  const oldcxt: MemoryContextData = CurrentMemoryContext;
  let fillfactor: number = 0;
  const options: GiSTOptions = GiSTOptions.of(index.rd_options);
  // We expect to be called exactly once for any index relation. If that's
  // not the case, big trouble's what we have.
  if (RelationGetNumberOfBlocksInFork(index, MAIN_FORKNUM) !== 0) {
    throw elog(21, $c, 194, 'gistbuild')("index \"%s\" already contains data", index.rd_rel.relname.data);
  }
  const buildstate = new GISTBuildState();
  buildstate.indexrel = index;
  buildstate.heaprel = heap;
  buildstate.sortstate = null;
  buildstate.giststate = initGISTstate(index);
  // Create a temporary memory context that is reset once for each tuple
  // processed.  (Note: we don't bother to make this a child of the
  // giststate's scanCxt, so we have to delete it separately at the end.)
  buildstate.giststate.tempCxt = createTempGistContext();
  // Choose build strategy.  First check whether the user specified to use
  // buffering mode.  (The use-case for that in the field is somewhat
  // questionable perhaps, but it's important for testing purposes.)
  if (options) {
    if (options.buffering_mode === GIST_OPTION_BUFFERING_ON) {
      buildstate.buildMode = GIST_BUFFERING_STATS;
    } else if (options.buffering_mode === GIST_OPTION_BUFFERING_OFF) {
      buildstate.buildMode = GIST_BUFFERING_DISABLED;
    } else {
      // must be "auto"
      buildstate.buildMode = GIST_BUFFERING_AUTO;
    }
  } else {
    buildstate.buildMode = GIST_BUFFERING_AUTO;
  }
  // Unless buffering mode was forced, see if we can use sorting instead.
  if (buildstate.buildMode !== GIST_BUFFERING_STATS) {
    let hasallsortsupports: boolean = true;
    const keyscount: number = index.rd_index.indnkeyatts;
    const SortSupportFnOids = numbers(Uint32Array, 32);
    for (let i: number = 0; i < keyscount; i++) {
      SortSupportFnOids[i] = index_getprocid(index, toInt16(i + 1), GIST_SORTSUPPORT_PROC);
      if (SortSupportFnOids[i] === 0) {
        hasallsortsupports = false;
        break;
      }
    }
    if (hasallsortsupports) {
      buildstate.buildMode = GIST_SORTED_BUILD;
    }
  }
  // Calculate target amount of free space to leave on pages.
  fillfactor = options ? options.fillfactor : GIST_DEFAULT_FILLFACTOR;
  buildstate.freespace = Math.trunc(BLCKSZ * (100 - fillfactor) / 100);
  // Build the index using the chosen strategy.
  buildstate.indtuples = 0n;
  buildstate.indtuplesSize = 0n;
  if (buildstate.buildMode === GIST_SORTED_BUILD) {
    // Sort all data, build the index from bottom up.
    buildstate.sortstate = tuplesort_begin_index_gist(heap, index, maintenance_work_mem, null, TUPLESORT_NONE);
    // Scan the table, adding all tuples to the tuplesort
    reltuples = table_index_build_scan(heap, index, indexInfo, true, true, gistSortedBuildCallback, buildstate, null);
    // Perform the sort and build index pages.
    tuplesort_performsort(buildstate.sortstate);
    gist_indexsortbuild(buildstate);
    tuplesort_end(buildstate.sortstate);
  } else {
    // Initialize an empty index and insert all tuples, possibly using
    // buffers on intermediate levels.
    let buffer: Buffer = 0;
    let page: Ptr = null;
    // initialize the root page
    buffer = gistNewBuffer(index, heap);
    page = BufferGetPage(buffer);
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    GISTInitBuffer(buffer, F_LEAF);
    MarkBufferDirty(buffer);
    PageSetLSN(page, GistBuildLSN);
    UnlockReleaseBuffer(buffer);
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
    // Scan the table, inserting all the tuples to the index.
    reltuples = table_index_build_scan(heap, index, indexInfo, true, true, gistBuildCallback, buildstate, null);
    // If buffering was used, flush out all the tuples that are still in
    // the buffers.
    if (buildstate.buildMode === GIST_BUFFERING_ACTIVE) {
      elog(14, $c, 323, 'gistbuild')?.("all tuples processed, emptying buffers");
      gistEmptyAllBuffers(buildstate);
      gistFreeBuildBuffers(buildstate.gfbb);
    }
    // We didn't write WAL records as we built the index, so if
    // WAL-logging is required, write all pages to the WAL now.
    if (index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0)) {
      log_newpage_range(index, MAIN_FORKNUM, 0, RelationGetNumberOfBlocksInFork(index, MAIN_FORKNUM), true);
    }
  }
  // okay, all heap tuples are indexed
  MemoryContextSwitchTo(oldcxt);
  MemoryContextDelete(buildstate.giststate.tempCxt);
  freeGISTstate(buildstate.giststate);
  // Return statistics
  result = new IndexBuildResult();
  result.heap_tuples = reltuples;
  result.index_tuples = Number(buildstate.indtuples);
  return result;
}

// Routines for sorted build

/** Per-tuple callback for table_index_build_scan. */
export function gistSortedBuildCallback(index: RelationData, tid: ItemPointerData, values: Arr<Datum>, isnull: Arr<boolean>, tupleIsAlive: boolean, state_: any): void {
  const buildstate: GISTBuildState = state_;
  let oldCtx: MemoryContextData = null;
  oldCtx = MemoryContextSwitchTo(buildstate.giststate.tempCxt);
  const compressed_values = newArray<Datum>(32, 0);
  // Form an index tuple and point it at the heap tuple
  gistCompressValues(buildstate.giststate, index, values, isnull, true, compressed_values);
  tuplesort_putindextuplevalues(buildstate.sortstate, buildstate.indexrel, tid, compressed_values, isnull);
  MemoryContextSwitchTo(oldCtx);
  MemoryContextReset(buildstate.giststate.tempCxt);
  // Update tuple count.
  buildstate.indtuples = BigInt.asIntN(64, buildstate.indtuples + 1n);
}

/** Build GiST index from bottom up from pre-sorted tuples. */
export function gist_indexsortbuild(state_: GISTBuildState): void {
  let itup: IndexTupleData = null;
  let levelstate: GistSortedBuildLevelState = null;
  let rootbuf: PGIOAlignedBlock = null;
  // Reserve block 0 for the root page
  state_.pages_allocated = 1;
  state_.bulkstate = smgr_bulk_start_rel(state_.indexrel, MAIN_FORKNUM);
  // Allocate a temporary buffer for the first leaf page batch.
  levelstate = new GistSortedBuildLevelState();
  levelstate.pages[0] = palloc(BLCKSZ);
  levelstate.parent = null;
  gistinitpage(levelstate.pages[0], F_LEAF);
  // Fill index pages with tuples in the sorted order.
  while ((itup = tuplesort_getindextuple(state_.sortstate, true)) !== null) {
    gist_indexsortbuild_levelstate_add(state_, levelstate, itup);
    MemoryContextReset(state_.giststate.tempCxt);
  }
  // Write out the partially full non-root pages.
  //
  // Keep in mind that flush can build a new root. If number of pages is > 1
  // then new root is required.
  while (levelstate.parent !== null || levelstate.current_page !== 0) {
    let parent: GistSortedBuildLevelState = null;
    gist_indexsortbuild_levelstate_flush(state_, levelstate);
    parent = levelstate.parent;
    for (let i: number = 0; i < GIST_SORTED_BUILD_PAGE_NUM; i++) {
      if (levelstate.pages[i]) {
        pfree(levelstate.pages[i]);
      }
    }
    pfree(levelstate);
    levelstate = parent;
  }
  // Write out the root
  PageSetLSN(levelstate.pages[0], GistBuildLSN);
  rootbuf = smgr_bulk_get_buf(state_.bulkstate);
  memcpy(rootbuf, levelstate.pages[0], BLCKSZ);
  smgr_bulk_write(state_.bulkstate, GIST_ROOT_BLKNO, rootbuf, true);
  pfree(levelstate);
  smgr_bulk_finish(state_.bulkstate);
}

/**
 * Add tuple to a page. If the pages are full, write them out and re-initialize
 * a new page first.
 */
export function gist_indexsortbuild_levelstate_add(state_: GISTBuildState, levelstate: GistSortedBuildLevelState, itup_in: IndexTupleData): void {
  const itup = [itup_in];
  let sizeNeeded: number = 0;
  // Check if tuple can be added to the current page
  sizeNeeded = IndexTupleSize(itup[0]) + ItemIdData.$size; // fillfactor ignored
  if (PageGetFreeSpace(levelstate.pages[levelstate.current_page]) < sizeNeeded) {
    let newPage: Ptr = null;
    const old_page: Ptr = levelstate.pages[levelstate.current_page];
    const old_page_flags: number = GISTPageOpaqueData.of((PageValidateSpecialPointer(old_page), old_page.$add(PageHeaderData.of(old_page).pd_special))).flags;
    if (levelstate.current_page + 1 === GIST_SORTED_BUILD_PAGE_NUM) {
      gist_indexsortbuild_levelstate_flush(state_, levelstate);
    } else {
      levelstate.current_page++;
    }
    if (levelstate.pages[levelstate.current_page] === null) {
      levelstate.pages[levelstate.current_page] = palloc0(BLCKSZ);
    }
    newPage = levelstate.pages[levelstate.current_page];
    gistinitpage(newPage, old_page_flags);
  }
  gistfillbuffer(levelstate.pages[levelstate.current_page], itup, 1, InvalidOffsetNumber);
}

export function gist_indexsortbuild_levelstate_flush(state_: GISTBuildState, levelstate: GistSortedBuildLevelState): void {
  let $tmp: Ptr;
  let parent: GistSortedBuildLevelState = null;
  let blkno: BlockNumber = 0;
  let oldCtx: MemoryContextData = null;
  let union_tuple: IndexTupleData = null;
  let dist: SplitPageLayout = null;
  let itvec: Arr<IndexTupleData> = null;
  const vect_len = [0];
  const isleaf: boolean = (GISTPageOpaqueData.of((PageValidateSpecialPointer(levelstate.pages[0]), levelstate.pages[0].$add(PageHeaderData.of(levelstate.pages[0]).pd_special))).flags & 1) !== 0;
  CHECK_FOR_INTERRUPTS();
  oldCtx = MemoryContextSwitchTo(state_.giststate.tempCxt);
  // Get index tuples from first page
  itvec = gistextractpage(levelstate.pages[0], vect_len);
  if (levelstate.current_page > 0) {
    // Append tuples from each page
    for (let i: number = 1; i < levelstate.current_page + 1; i++) {
      const len_local = [0];
      const itvec_local: Arr<IndexTupleData> = gistextractpage(levelstate.pages[i], len_local);
      itvec = gistjoinvector(itvec, vect_len, itvec_local, len_local[0]);
      pfree(itvec_local);
    }
    // Apply picksplit to list of all collected tuples
    dist = gistSplit(state_.indexrel, levelstate.pages[0], itvec, vect_len[0], state_.giststate);
  } else {
    // Create split layout from single page
    dist = new SplitPageLayout();
    union_tuple = gistunion(state_.indexrel, itvec, vect_len[0], state_.giststate);
    dist.itup = union_tuple;
    dist.list = gistfillitupvec(itvec, vect_len[0], dist.lenlist$);
    dist.block.num = vect_len[0];
  }
  MemoryContextSwitchTo(oldCtx);
  // Reset page counter
  levelstate.current_page = 0;
  // Create pages for all partitions in split result
  for (; dist !== null; dist = dist.next) {
    let data$: Mem = null, data = 0;
    let buf: PGIOAlignedBlock = null;
    let target: Ptr = null;
    // check once per page
    CHECK_FOR_INTERRUPTS();
    // Create page and copy data
    data$ = memOf($tmp = dist.list), data = offOf($tmp);
    buf = smgr_bulk_get_buf(state_.bulkstate);
    target = buf;
    gistinitpage(target, (isleaf ? F_LEAF : 0) >>> 0);
    for (let i: number = 0; i < dist.block.num; i++) {
      const thistup: IndexTupleData = IndexTupleData.of(ptrTo(data$, data));
      if (PageAddItemExtended(target, ptrTo(data$, data), IndexTupleSize(thistup), i + 1 & 0xffff, 0) === InvalidOffsetNumber) {
        throw elog(21, $c, 562, 'gist_indexsortbuild_levelstate_flush')("failed to add item to index page in \"%s\"", state_.indexrel.rd_rel.relname.data);
      }
      data += IndexTupleSize(thistup);
    }
    union_tuple = dist.itup;
    // Set the right link to point to the previous page. This is just for
    // debugging purposes: GiST only follows the right link if a page is
    // split concurrently to a scan, and that cannot happen during index
    // build.
    //
    // It's a bit counterintuitive that we set the right link on the new
    // page to point to the previous page, not the other way around. But
    // GiST pages are not ordered like B-tree pages are, so as long as the
    // right-links form a chain through all the pages at the same level,
    // the order doesn't matter.
    if (levelstate.last_blkno) {
      GISTPageOpaqueData.of((PageValidateSpecialPointer(target), target.$add(PageHeaderData.of(target).pd_special))).rightlink = levelstate.last_blkno;
    }
    // The page is now complete. Assign a block number to it, and pass it
    // to the bulk writer.
    blkno = state_.pages_allocated++;
    PageSetLSN(target, GistBuildLSN);
    smgr_bulk_write(state_.bulkstate, blkno, buf, true);
    ItemPointerSetBlockNumber(union_tuple, blkno);
    levelstate.last_blkno = blkno;
    // Insert the downlink to the parent page. If this was the root,
    // create a new page as the parent, which becomes the new root.
    parent = levelstate.parent;
    if (parent === null) {
      parent = new GistSortedBuildLevelState();
      parent.pages[0] = palloc(BLCKSZ);
      parent.parent = null;
      gistinitpage(parent.pages[0], 0);
      levelstate.parent = parent;
    }
    gist_indexsortbuild_levelstate_add(state_, parent, union_tuple);
  }
}

// Routines for non-sorted build

/**
 * Attempt to switch to buffering mode.
 *
 * If there is not enough memory for buffering build, sets bufferingMode
 * to GIST_BUFFERING_DISABLED, so that we don't bother to try the switch
 * anymore. Otherwise initializes the build buffers, and sets bufferingMode to
 * GIST_BUFFERING_ACTIVE.
 */
export function gistInitBuffering(buildstate: GISTBuildState): void {
  const index: RelationData = buildstate.indexrel;
  let pagesPerBuffer: number = 0;
  let pageFreeSpace: number = 0;
  let itupAvgSize: number = 0;
  let itupMinSize: number = 0;
  let avgIndexTuplesPerPage: number = 0;
  let maxIndexTuplesPerPage: number = 0;
  let i: number = 0;
  let levelStep: number = 0;
  // Calc space of index page which is available for index tuples
  pageFreeSpace = 8148 - buildstate.freespace;
  // Calculate average size of already inserted index tuples using gathered
  // statistics.
  itupAvgSize = Math.trunc(Number(buildstate.indtuplesSize) / Number(buildstate.indtuples));
  // Calculate minimal possible size of index tuple by index metadata.
  // Minimal possible size of varlena is VARHDRSZ.
  //
  // XXX: that's not actually true, as a short varlen can be just 2 bytes.
  // And we should take padding into account here.
  itupMinSize = 8;
  for (i = 0; i < index.rd_att.natts; i++) {
    const attr: CompactAttribute = TupleDescCompactAttr(index.rd_att, i);
    if (attr.attlen < 0) {
      itupMinSize += 4;
    } else {
      itupMinSize += attr.attlen;
    }
  }
  // Calculate average and maximal number of index tuples which fit to page
  avgIndexTuplesPerPage = Math.trunc(pageFreeSpace / itupAvgSize);
  maxIndexTuplesPerPage = Math.trunc(pageFreeSpace / itupMinSize);
  // We need to calculate two parameters for the buffering algorithm:
  // levelStep and pagesPerBuffer.
  //
  // levelStep determines the size of subtree that we operate on, while
  // emptying a buffer. A higher value is better, as you need fewer buffer
  // emptying steps to build the index. However, if you set it too high, the
  // subtree doesn't fit in cache anymore, and you quickly lose the benefit
  // of the buffers.
  //
  // In Arge et al's paper, levelStep is chosen as logB(M/4B), where B is
  // the number of tuples on page (ie. fanout), and M is the amount of
  // internal memory available. Curiously, they doesn't explain *why* that
  // setting is optimal. We calculate it by taking the highest levelStep so
  // that a subtree still fits in cache. For a small B, our way of
  // calculating levelStep is very close to Arge et al's formula. For a
  // large B, our formula gives a value that is 2x higher.
  //
  // The average size (in pages) of a subtree of depth n can be calculated
  // as a geometric series:
  //
  // B^0 + B^1 + B^2 + ... + B^n = (1 - B^(n + 1)) / (1 - B)
  //
  // where B is the average number of index tuples on page. The subtree is
  // cached in the shared buffer cache and the OS cache, so we choose
  // levelStep so that the subtree size is comfortably smaller than
  // effective_cache_size, with a safety factor of 4.
  //
  // The estimate on the average number of index tuples on page is based on
  // average tuple sizes observed before switching to buffered build, so the
  // real subtree size can be somewhat larger. Also, it would selfish to
  // gobble the whole cache for our index build. The safety factor of 4
  // should account for those effects.
  //
  // The other limiting factor for setting levelStep is that while
  // processing a subtree, we need to hold one page for each buffer at the
  // next lower buffered level. The max. number of buffers needed for that
  // is maxIndexTuplesPerPage^levelStep. This is very conservative, but
  // hopefully maintenance_work_mem is set high enough that you're
  // constrained by effective_cache_size rather than maintenance_work_mem.
  //
  // XXX: the buffer hash table consumes a fair amount of memory too per
  // buffer, but that is not currently taken into account. That scales on
  // the total number of buffers used, ie. the index size and on levelStep.
  // Note that a higher levelStep *reduces* the amount of memory needed for
  // the hash table.
  levelStep = 1;
  for (;;) {
    let subtreesize: number = 0;
    let maxlowestlevelpages: number = 0;
    // size of an average subtree at this levelStep (in pages).
    subtreesize = (1 - pow(avgIndexTuplesPerPage, levelStep + 1)) / (1 - avgIndexTuplesPerPage);
    // max number of pages at the lowest level of a subtree
    maxlowestlevelpages = pow(maxIndexTuplesPerPage, levelStep);
    // subtree must fit in cache (with safety factor of 4)
    if (subtreesize > Math.trunc(effective_cache_size / 4)) {
      break;
    }
    // each node in the lowest level of a subtree has one page in memory
    if (maxlowestlevelpages > maintenance_work_mem * 1024 / BLCKSZ) {
      break;
    }
    // Good, we can handle this levelStep. See if we can go one higher.
    levelStep++;
  }
  // We just reached an unacceptable value of levelStep in previous loop.
  // So, decrease levelStep to get last acceptable value.
  levelStep--;
  // If there's not enough cache or maintenance_work_mem, fall back to plain
  // inserts.
  if (levelStep <= 0) {
    elog(14, $c, 757, 'gistInitBuffering')?.("failed to switch to buffered GiST build");
    buildstate.buildMode = GIST_BUFFERING_DISABLED;
    return;
  }
  // The second parameter to set is pagesPerBuffer, which determines the
  // size of each buffer. We adjust pagesPerBuffer also during the build,
  // which is why this calculation is in a separate function.
  pagesPerBuffer = calculatePagesPerBuffer(buildstate, levelStep);
  // Initialize GISTBuildBuffers with these parameters
  buildstate.gfbb = gistInitBuildBuffers(pagesPerBuffer, levelStep, gistGetMaxLevel(index));
  gistInitParentMap(buildstate);
  buildstate.buildMode = GIST_BUFFERING_ACTIVE;
  elog(14, $c, 777, 'gistInitBuffering')?.("switched to buffered GiST build; level step = %d, pagesPerBuffer = %d", levelStep, pagesPerBuffer);
}

/**
 * Calculate pagesPerBuffer parameter for the buffering algorithm.
 *
 * Buffer size is chosen so that assuming that tuples are distributed
 * randomly, emptying half a buffer fills on average one page in every buffer
 * at the next lower level.
 */
export function calculatePagesPerBuffer(buildstate: GISTBuildState, levelStep: number): number {
  let pagesPerBuffer: number = 0;
  let avgIndexTuplesPerPage: number = 0;
  let itupAvgSize: number = 0;
  let pageFreeSpace: number = 0;
  // Calc space of index page which is available for index tuples
  pageFreeSpace = 8148 - buildstate.freespace;
  // Calculate average size of already inserted index tuples using gathered
  // statistics.
  itupAvgSize = Number(buildstate.indtuplesSize) / Number(buildstate.indtuples);
  avgIndexTuplesPerPage = pageFreeSpace / itupAvgSize;
  // Recalculate required size of buffers.
  pagesPerBuffer = 2 * pow(avgIndexTuplesPerPage, levelStep);
  return Math.trunc(rint(pagesPerBuffer));
}

/** Per-tuple callback for table_index_build_scan. */
export function gistBuildCallback(index: RelationData, tid: ItemPointerData, values: Arr<Datum>, isnull: Arr<boolean>, tupleIsAlive: boolean, state_: any): void {
  const buildstate: GISTBuildState = state_;
  let itup: IndexTupleData = null;
  let oldCtx: MemoryContextData = null;
  oldCtx = MemoryContextSwitchTo(buildstate.giststate.tempCxt);
  // form an index tuple and point it at the heap tuple
  itup = gistFormTuple(buildstate.giststate, index, values, isnull, true);
  setPlain(itup, tid, 6);
  // Update tuple count and total size.
  buildstate.indtuples = BigInt.asIntN(64, buildstate.indtuples + 1n);
  buildstate.indtuplesSize = BigInt.asIntN(64, BigInt.asUintN(64, buildstate.indtuplesSize + BigInt(IndexTupleSize(itup))));
  // XXX In buffering builds, the tempCxt is also reset down inside
  // gistProcessEmptyingQueue().  This is not great because it risks
  // confusion and possible use of dangling pointers (for example, itup
  // might be already freed when control returns here).  It's generally
  // better that a memory context be "owned" by only one function.  However,
  // currently this isn't causing issues so it doesn't seem worth the amount
  // of refactoring that would be needed to avoid it.
  if (buildstate.buildMode === GIST_BUFFERING_ACTIVE) {
    // We have buffers, so use them.
    gistBufferingBuildInsert(buildstate, itup);
  } else {
    // There's no buffers (yet). Since we already have the index relation
    // locked, we call gistdoinsert directly.
    gistdoinsert(index, itup, buildstate.freespace, buildstate.giststate, buildstate.heaprel, true);
  }
  MemoryContextSwitchTo(oldCtx);
  MemoryContextReset(buildstate.giststate.tempCxt);
  if (buildstate.buildMode === GIST_BUFFERING_ACTIVE && buildstate.indtuples % 4096n === 0n) {
    // Adjust the target buffer size now
    buildstate.gfbb.pagesPerBuffer = calculatePagesPerBuffer(buildstate, buildstate.gfbb.levelStep);
  }
  // In 'auto' mode, check if the index has grown too large to fit in cache,
  // and switch to buffering mode if it has.
  //
  // To avoid excessive calls to smgrnblocks(), only check this every
  // BUFFERING_MODE_SWITCH_CHECK_STEP index tuples.
  //
  // In 'stats' state, switch as soon as we have seen enough tuples to have
  // some idea of the average tuple size.
  if (buildstate.buildMode === GIST_BUFFERING_AUTO && buildstate.indtuples % 256n === 0n && effective_cache_size >>> 0 < smgrnblocks(RelationGetSmgr(index), MAIN_FORKNUM) || buildstate.buildMode === GIST_BUFFERING_STATS && buildstate.indtuples >= 4096n) {
    // Index doesn't fit in effective cache anymore. Try to switch to
    // buffering build mode.
    gistInitBuffering(buildstate);
  }
}

/** Insert function for buffering index build. */
export function gistBufferingBuildInsert(buildstate: GISTBuildState, itup: IndexTupleData): void {
  // Insert the tuple to buffers.
  gistProcessItup(buildstate, itup, 0, buildstate.gfbb.rootlevel);
  // If we filled up (half of a) buffer, process buffer emptying.
  gistProcessEmptyingQueue(buildstate);
}

/**
 * Process an index tuple. Runs the tuple down the tree until we reach a leaf
 * page or node buffer, and inserts the tuple there. Returns true if we have
 * to stop buffer emptying process (because one of child buffers can't take
 * index tuples anymore).
 */
export function gistProcessItup(buildstate: GISTBuildState, itup_in: IndexTupleData, startblkno: BlockNumber, startlevel: number): boolean {
  const itup = [itup_in];
  const giststate: GISTSTATE = buildstate.giststate;
  const gfbb: GISTBuildBuffers = buildstate.gfbb;
  const indexrel: RelationData = buildstate.indexrel;
  let childblkno: BlockNumber = 0;
  let buffer: Buffer = 0;
  let result: boolean = false;
  let blkno: BlockNumber = 0;
  let level: number = 0;
  let downlinkoffnum: OffsetNumber = InvalidOffsetNumber;
  let parentblkno: BlockNumber = InvalidBlockNumber;
  CHECK_FOR_INTERRUPTS();
  // Loop until we reach a leaf page (level == 0) or a level with buffers
  // (not including the level we start at, because we would otherwise make
  // no progress).
  blkno = startblkno;
  level = startlevel;
  for (;;) {
    let iid: ItemIdData = null;
    let idxtuple: IndexTupleData = null;
    const newtup = [null] as Arr<IndexTupleData>;
    let page: Ptr = null;
    let childoffnum: OffsetNumber = 0;
    // Have we reached a level with buffers?
    if (level !== 0 && level % gfbb.levelStep === 0 && level !== gfbb.rootlevel && level !== startlevel) {
      break;
    }
    // Have we reached a leaf page?
    if (level === 0) {
      break;
    }
    // Nope. Descend down to the next level then. Choose a child to
    // descend down to.
    buffer = ReadBuffer(indexrel, blkno);
    LockBuffer(buffer, GIST_EXCLUSIVE);
    page = BufferGetPage(buffer);
    childoffnum = gistchoose(indexrel, page, itup[0], giststate);
    iid = PageGetItemId(page, childoffnum);
    idxtuple = IndexTupleData.of(PageGetItem(page, iid));
    childblkno = ItemPointerGetBlockNumber(idxtuple);
    if (level > 1) {
      gistMemorizeParent(buildstate, childblkno, blkno);
    }
    // Check that the key representing the target child node is consistent
    // with the key we're inserting. Update it if it's not.
    newtup[0] = gistgetadjusted(indexrel, idxtuple, itup[0], giststate);
    if (newtup[0]) {
      blkno = gistbufferinginserttuples(buildstate, buffer, level, newtup, 1, childoffnum, InvalidBlockNumber, InvalidOffsetNumber);
      // gistbufferinginserttuples() released the buffer
    } else {
      UnlockReleaseBuffer(buffer);
    }
    // Descend to the child
    parentblkno = blkno;
    blkno = childblkno;
    downlinkoffnum = childoffnum;
    level--;
  }
  if (level !== 0 && level % gfbb.levelStep === 0 && level !== gfbb.rootlevel) {
    // We've reached level with buffers. Place the index tuple to the
    // buffer, and add the buffer to the emptying queue if it overflows.
    let childNodeBuffer: GISTNodeBuffer = null;
    // Find the buffer or create a new one
    childNodeBuffer = gistGetNodeBuffer(gfbb, giststate, blkno, level);
    // Add index tuple to it
    gistPushItupToNodeBuffer(gfbb, childNodeBuffer, itup[0]);
    if (childNodeBuffer.blocksCount > gfbb.pagesPerBuffer) {
      result = true;
    }
  } else {
    // We've reached a leaf page. Place the tuple here.
    buffer = ReadBuffer(indexrel, blkno);
    LockBuffer(buffer, GIST_EXCLUSIVE);
    gistbufferinginserttuples(buildstate, buffer, level, itup, 1, InvalidOffsetNumber, parentblkno, downlinkoffnum);
    // gistbufferinginserttuples() released the buffer
  }
  return result;
}

/**
 * Insert tuples to a given page.
 *
 * This is analogous with gistinserttuples() in the regular insertion code.
 *
 * Returns the block number of the page where the (first) new or updated tuple
 * was inserted. Usually that's the original page, but might be a sibling page
 * if the original page was split.
 *
 * Caller should hold a lock on 'buffer' on entry. This function will unlock
 * and unpin it.
 */
export function gistbufferinginserttuples(buildstate: GISTBuildState, buffer: Buffer, level: number, itup: Arr<IndexTupleData>, ntup: number, oldoffnum: OffsetNumber, parentblk_in: BlockNumber, downlinkoffnum_in: OffsetNumber): BlockNumber {
  const parentblk = [parentblk_in];
  const downlinkoffnum = [downlinkoffnum_in];
  const gfbb: GISTBuildBuffers = buildstate.gfbb;
  const splitinfo = [null] as Arr<List>;
  let is_split: boolean = false;
  const placed_to_blk = [InvalidBlockNumber];
  is_split = gistplacetopage(buildstate.indexrel, buildstate.freespace, buildstate.giststate, buffer, itup, ntup, oldoffnum, placed_to_blk, InvalidBuffer, splitinfo, false, buildstate.heaprel, true);
  // If this is a root split, update the root path item kept in memory. This
  // ensures that all path stacks are always complete, including all parent
  // nodes up to the root. That simplifies the algorithm to re-find correct
  // parent.
  if (is_split && BufferGetBlockNumber(buffer) === GIST_ROOT_BLKNO) {
    const page: Ptr = BufferGetPage(buffer);
    let off: OffsetNumber = 0;
    let maxoff: OffsetNumber = 0;
    gfbb.rootlevel++;
    elog(13, $c, 1090, 'gistbufferinginserttuples')?.("splitting GiST root page, now %d levels deep", gfbb.rootlevel);
    // All the downlinks on the old root page are now on one of the child
    // pages. Visit all the new child pages to memorize the parents of the
    // grandchildren.
    if (gfbb.rootlevel > 1) {
      maxoff = PageGetMaxOffsetNumber(page);
      for (off = FirstOffsetNumber; off <= maxoff; off++) {
        const iid: ItemIdData = PageGetItemId(page, off);
        const idxtuple: IndexTupleData = IndexTupleData.of(PageGetItem(page, iid));
        const childblkno: BlockNumber = ItemPointerGetBlockNumber(idxtuple);
        const childbuf: Buffer = ReadBuffer(buildstate.indexrel, childblkno);
        LockBuffer(childbuf, GIST_SHARE);
        gistMemorizeAllDownlinks(buildstate, childbuf);
        UnlockReleaseBuffer(childbuf);
        // Also remember that the parent of the new child page is the
        // root block.
        gistMemorizeParent(buildstate, childblkno, GIST_ROOT_BLKNO);
      }
    }
  }
  if (splitinfo[0]) {
    // Insert the downlinks to the parent. This is analogous with
    // gistfinishsplit() in the regular insertion code, but the locking is
    // simpler, and we have to maintain the buffers on internal nodes and
    // the parent map.
    let downlinks: Arr<IndexTupleData> = null;
    let ndownlinks: number = 0;
    let i: number = 0;
    let parentBuffer: Buffer = 0;
    let lc: ListCell = null;
    // Parent may have changed since we memorized this path.
    parentBuffer = gistBufferingFindCorrectParent(buildstate, BufferGetBlockNumber(buffer), level, parentblk, downlinkoffnum);
    // If there's a buffer associated with this page, that needs to be
    // split too. gistRelocateBuildBuffersOnSplit() will also adjust the
    // downlinks in 'splitinfo', to make sure they're consistent not only
    // with the tuples already on the pages, but also the tuples in the
    // buffers that will eventually be inserted to them.
    gistRelocateBuildBuffersOnSplit(gfbb, buildstate.giststate, buildstate.indexrel, level, buffer, splitinfo[0]);
    // Create an array of all the downlink tuples
    ndownlinks = list_length(splitinfo[0]);
    downlinks = newArray(ndownlinks, null);
    i = 0;
    for (let lc__state = { l: splitinfo[0], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const splitinfo: GISTPageSplitInfo = lc.ptr_value;
      // Remember the parent of each new child page in our parent map.
      // This assumes that the downlinks fit on the parent page. If the
      // parent page is split, too, when we recurse up to insert the
      // downlinks, the recursive gistbufferinginserttuples() call will
      // update the map again.
      if (level > 0) {
        gistMemorizeParent(buildstate, BufferGetBlockNumber(splitinfo.buf), BufferGetBlockNumber(parentBuffer));
      }
      // Also update the parent map for all the downlinks that got moved
      // to a different page. (actually this also loops through the
      // downlinks that stayed on the original page, but it does no
      // harm).
      if (level > 1) {
        gistMemorizeAllDownlinks(buildstate, splitinfo.buf);
      }
      // Since there's no concurrent access, we can release the lower
      // level buffers immediately. This includes the original page.
      UnlockReleaseBuffer(splitinfo.buf);
      downlinks[i++] = splitinfo.downlink;
    }
    // Insert them into parent.
    gistbufferinginserttuples(buildstate, parentBuffer, level + 1, downlinks, ndownlinks, downlinkoffnum[0], InvalidBlockNumber, InvalidOffsetNumber);
    list_free_deep(splitinfo[0]); // we don't need this anymore
  } else {
    UnlockReleaseBuffer(buffer);
  }
  return placed_to_blk[0];
}

/**
 * Find the downlink pointing to a child page.
 *
 * 'childblkno' indicates the child page to find the parent for. 'level' is
 * the level of the child. On entry, *parentblkno and *downlinkoffnum can
 * point to a location where the downlink used to be - we will check that
 * location first, and save some cycles if it hasn't moved. The function
 * returns a buffer containing the downlink, exclusively-locked, and
 * *parentblkno and *downlinkoffnum are set to the real location of the
 * downlink.
 *
 * If the child page is a leaf (level == 0), the caller must supply a correct
 * parentblkno. Otherwise we use the parent map hash table to find the parent
 * block.
 *
 * This function serves the same purpose as gistFindCorrectParent() during
 * normal index inserts, but this is simpler because we don't need to deal
 * with concurrent inserts.
 */
export function gistBufferingFindCorrectParent(buildstate: GISTBuildState, childblkno: BlockNumber, level: number, parentblkno: Arr<BlockNumber>, downlinkoffnum: Arr<OffsetNumber>): Buffer {
  let parent: BlockNumber = 0;
  let buffer: Buffer = 0;
  let page: Ptr = null;
  let maxoff: OffsetNumber = 0;
  let off: OffsetNumber = 0;
  if (level > 0) {
    parent = gistGetParent(buildstate, childblkno);
  } else {
    // For a leaf page, the caller must supply a correct parent block
    // number.
    if (parentblkno[0] === InvalidBlockNumber) {
      throw elog(21, $c, 1245, 'gistBufferingFindCorrectParent')("no parent buffer provided of child %u", childblkno);
    }
    parent = parentblkno[0];
  }
  buffer = ReadBuffer(buildstate.indexrel, parent);
  page = BufferGetPage(buffer);
  LockBuffer(buffer, GIST_EXCLUSIVE);
  gistcheckpage(buildstate.indexrel, buffer);
  maxoff = PageGetMaxOffsetNumber(page);
  // Check if it was not moved
  if (parent === parentblkno[0] && parentblkno[0] !== InvalidBlockNumber && downlinkoffnum[0] !== InvalidOffsetNumber && downlinkoffnum[0] <= maxoff) {
    const iid: ItemIdData = PageGetItemId(page, downlinkoffnum[0]);
    const idxtuple: IndexTupleData = IndexTupleData.of(PageGetItem(page, iid));
    if (ItemPointerGetBlockNumber(idxtuple) === childblkno) {
      // Still there
      return buffer;
    }
  }
  // Downlink was not at the offset where it used to be. Scan the page to
  // find it. During normal gist insertions, it might've moved to another
  // page, to the right, but during a buffering build, we keep track of the
  // parent of each page in the lookup table so we should always know what
  // page it's on.
  for (off = FirstOffsetNumber; off <= maxoff; off = 1 + off & 0xffff) {
    const iid: ItemIdData = PageGetItemId(page, off);
    const idxtuple: IndexTupleData = IndexTupleData.of(PageGetItem(page, iid));
    if (ItemPointerGetBlockNumber(idxtuple) === childblkno) {
      // yes!!, found it
      downlinkoffnum[0] = off;
      return buffer;
    }
  }
  throw elog(21, $c, 1289, 'gistBufferingFindCorrectParent')("failed to re-find parent for block %u", childblkno);
  return InvalidBuffer; // keep compiler quiet
}

/**
 * Process buffers emptying stack. Emptying of one buffer can cause emptying
 * of other buffers. This function iterates until this cascading emptying
 * process finished, e.g. until buffers emptying stack is empty.
 */
export function gistProcessEmptyingQueue(buildstate: GISTBuildState): void {
  const gfbb: GISTBuildBuffers = buildstate.gfbb;
  // Iterate while we have elements in buffers emptying stack.
  while (gfbb.bufferEmptyingQueue !== null) {
    let emptyingNodeBuffer: GISTNodeBuffer = null;
    // Get node buffer from emptying stack.
    emptyingNodeBuffer = list_nth_cell(gfbb.bufferEmptyingQueue, 0).ptr_value;
    gfbb.bufferEmptyingQueue = list_delete_first(gfbb.bufferEmptyingQueue);
    emptyingNodeBuffer.queuedForEmptying = false;
    // We are going to load last pages of buffers where emptying will be
    // to. So let's unload any previously loaded buffers.
    gistUnloadNodeBuffers(gfbb);
    // Pop tuples from the buffer and run them down to the buffers at
    // lower level, or leaf pages. We continue until one of the lower
    // level buffers fills up, or this buffer runs empty.
    //
    // In Arge et al's paper, the buffer emptying is stopped after
    // processing 1/2 node buffer worth of tuples, to avoid overfilling
    // any of the lower level buffers. However, it's more efficient to
    // keep going until one of the lower level buffers actually fills up,
    // so that's what we do. This doesn't need to be exact, if a buffer
    // overfills by a few tuples, there's no harm done.
    while (true) {
      const itup = [null] as Arr<IndexTupleData>;
      // Get next index tuple from the buffer
      if (!gistPopItupFromNodeBuffer(gfbb, emptyingNodeBuffer, itup)) {
        break;
      }
      // Run it down to the underlying node buffer or leaf page.
      //
      // Note: it's possible that the buffer we're emptying splits as a
      // result of this call. If that happens, our emptyingNodeBuffer
      // points to the left half of the split. After split, it's very
      // likely that the new left buffer is no longer over the half-full
      // threshold, but we might as well keep flushing tuples from it
      // until we fill a lower-level buffer.
      if (gistProcessItup(buildstate, itup[0], emptyingNodeBuffer.nodeBlocknum, emptyingNodeBuffer.level)) {
        // A lower level buffer filled up. Stop emptying this buffer,
        // to avoid overflowing the lower level buffer.
        break;
      }
      // Free all the memory allocated during index tuple processing
      MemoryContextReset(buildstate.giststate.tempCxt);
    }
  }
}

/**
 * Empty all node buffers, from top to bottom. This is done at the end of
 * index build to flush all remaining tuples to the index.
 *
 * Note: This destroys the buffersOnLevels lists, so the buffers should not
 * be inserted to after this call.
 */
export function gistEmptyAllBuffers(buildstate: GISTBuildState): void {
  const gfbb: GISTBuildBuffers = buildstate.gfbb;
  let oldCtx: MemoryContextData = null;
  let i: number = 0;
  oldCtx = MemoryContextSwitchTo(buildstate.giststate.tempCxt);
  // Iterate through the levels from top to bottom.
  for (i = gfbb.buffersOnLevelsLen - 1; i >= 0; i--) {
    // Empty all buffers on this level. Note that new buffers can pop up
    // in the list during the processing, as a result of page splits, so a
    // simple walk through the list won't work. We remove buffers from the
    // list when we see them empty; a buffer can't become non-empty once
    // it's been fully emptied.
    while (gfbb.buffersOnLevels[i] !== null) {
      let nodeBuffer: GISTNodeBuffer = null;
      nodeBuffer = list_nth_cell(gfbb.buffersOnLevels[i], 0).ptr_value;
      if (nodeBuffer.blocksCount !== 0) {
        // Add this buffer to the emptying queue, and proceed to empty
        // the queue.
        if (!nodeBuffer.queuedForEmptying) {
          MemoryContextSwitchTo(gfbb.context);
          nodeBuffer.queuedForEmptying = true;
          gfbb.bufferEmptyingQueue = lcons(nodeBuffer, gfbb.bufferEmptyingQueue);
          MemoryContextSwitchTo(buildstate.giststate.tempCxt);
        }
        gistProcessEmptyingQueue(buildstate);
      } else {
        gfbb.buffersOnLevels[i] = list_delete_first(gfbb.buffersOnLevels[i]);
      }
    }
    elog(13, $c, 1418, 'gistEmptyAllBuffers')?.("emptied all buffers at level %d", i);
  }
  MemoryContextSwitchTo(oldCtx);
}

/** Get the depth of the GiST index. */
export function gistGetMaxLevel(index: RelationData): number {
  let maxLevel: number = 0;
  let blkno: BlockNumber = 0;
  // Traverse down the tree, starting from the root, until we hit the leaf
  // level.
  maxLevel = 0;
  blkno = GIST_ROOT_BLKNO;
  while (true) {
    let buffer: Buffer = 0;
    let page: Ptr = null;
    let itup: IndexTupleData = null;
    buffer = ReadBuffer(index, blkno);
    // There's no concurrent access during index build, so locking is just
    // pro forma.
    LockBuffer(buffer, GIST_SHARE);
    page = BufferGetPage(buffer);
    if (GISTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 1) {
      // We hit the bottom, so we're done.
      UnlockReleaseBuffer(buffer);
      break;
    }
    // Pick the first downlink on the page, and follow it. It doesn't
    // matter which downlink we choose, the tree has the same depth
    // everywhere, so we just pick the first one.
    itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, FirstOffsetNumber)));
    blkno = ItemPointerGetBlockNumber(itup);
    UnlockReleaseBuffer(buffer);
    // We're going down on the tree. It means that there is yet one more
    // level in the tree.
    maxLevel++;
  }
  return maxLevel;
}

// Routines for managing the parent map.
//
// Whenever a page is split, we need to insert the downlinks into the parent.
// We need to somehow find the parent page to do that. In normal insertions,
// we keep a stack of nodes visited when we descend the tree. However, in
// buffering build, we can start descending the tree from any internal node,
// when we empty a buffer by cascading tuples to its children. So we don't
// have a full stack up to the root available at that time.
//
// So instead, we maintain a hash table to track the parent of every internal
// page. We don't need to track the parents of leaf nodes, however. Whenever
// we insert to a leaf, we've just descended down from its parent, so we know
// its immediate parent already. This helps a lot to limit the memory used
// by this hash table.
//
// Whenever an internal node is split, the parent map needs to be updated.
// the parent of the new child page needs to be recorded, and also the
// entries for all page whose downlinks are moved to a new page at the split
// needs to be updated.
//
// We also update the parent map whenever we descend the tree. That might seem
// unnecessary, because we maintain the map whenever a downlink is moved or
// created, but it is needed because we switch to buffering mode after
// creating a tree with regular index inserts. Any pages created before
// switching to buffering mode will not be present in the parent map initially,
// but will be added there the first time we visit them.

/** hash key */
export function gistInitParentMap(buildstate: GISTBuildState): void {
  const hashCtl = new HASHCTL();
  hashCtl.keysize = 4;
  hashCtl.entrysize = ParentMapEntry.$size, hashCtl.$entry = ParentMapEntry;
  hashCtl.hcxt = CurrentMemoryContext;
  buildstate.parentMap = hash_create($("gistbuild parent map"), 1024n, hashCtl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
}

export function gistMemorizeParent(buildstate: GISTBuildState, child_in: BlockNumber, parent: BlockNumber): void {
  const child = scalarBox("u32", child_in);
  let entry: ParentMapEntry = null;
  const found = [false];
  entry = hash_search(buildstate.parentMap, typed(child, "u32"), HASH_ENTER, found);
  entry.parentblkno = parent;
}

/** Scan all downlinks on a page, and memorize their parent. */
export function gistMemorizeAllDownlinks(buildstate: GISTBuildState, parentbuf: Buffer): void {
  let maxoff: OffsetNumber = 0;
  let off: OffsetNumber = 0;
  const parentblkno: BlockNumber = BufferGetBlockNumber(parentbuf);
  const page: Ptr = BufferGetPage(parentbuf);
  maxoff = PageGetMaxOffsetNumber(page);
  for (off = FirstOffsetNumber; off <= maxoff; off++) {
    const iid: ItemIdData = PageGetItemId(page, off);
    const idxtuple: IndexTupleData = IndexTupleData.of(PageGetItem(page, iid));
    const childblkno: BlockNumber = ItemPointerGetBlockNumber(idxtuple);
    gistMemorizeParent(buildstate, childblkno, parentblkno);
  }
}

export function gistGetParent(buildstate: GISTBuildState, child_in: BlockNumber): BlockNumber {
  const child = scalarBox("u32", child_in);
  let entry: ParentMapEntry = null;
  const found = [false];
  // Find node buffer in hash table
  entry = hash_search(buildstate.parentMap, typed(child, "u32"), HASH_FIND, found);
  if (!found[0]) {
    throw elog(21, $c, 1578, 'gistGetParent')("could not find parent of block %u in lookup table", child[0]);
  }
  return entry.parentblkno;
}

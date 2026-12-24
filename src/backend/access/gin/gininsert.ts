// gininsert.c
//   insert routines for the postgres inverted index access method.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/gin/gininsert.c
import { freeGinBtreeStack, ginFindLeafPage, ginInsertValue } from './ginbtree.ts';
import { ginBeginBAScan, ginGetBAEntry, ginInitBA, ginInsertBAEntries } from './ginbulk.ts';
import { createPostingTree, ginInsertItemPointers } from './gindatapage.ts';
import { GinFormTuple, ginPrepareEntryScan, ginReadTuple } from './ginentrypage.ts';
import { ginHeapTupleFastCollect, ginHeapTupleFastInsert } from './ginfast.ts';
import { ginCompressPostingList, ginMergeItemPointers, ginPostingListDecodeAllSegments } from './ginpostinglist.ts';
import { GinInitBuffer, GinInitMetabuffer, GinNewBuffer, ginExtractEntries, ginUpdateStats, gintuple_get_attrnum, gintuple_get_key, initGinState } from './ginutil.ts';
import { index_close, index_getprocid, index_open } from '../index/indexam.ts';
import { table_close, table_open } from '../table/table.ts';
import { table_beginscan_parallel, table_parallelscan_estimate, table_parallelscan_initialize } from '../table/tableam.ts';
import { CreateParallelContext, DestroyParallelContext, InitializeParallelDSM, LaunchParallelWorkers, ParallelWorkerNumber, WaitForParallelWorkersToAttach, WaitForParallelWorkersToFinish } from '../transam/parallel.ts';
import { EnterParallelMode, ExitParallelMode } from '../transam/xact.ts';
import { wal_level } from '../transam/xlog.ts';
import { log_newpage_buffer, log_newpage_range } from '../transam/xloginsert.ts';
import { BuildIndexInfo } from '../../catalog/index.ts';
import { InstrAccumParallelQuery, InstrEndParallelQuery, InstrStartParallelQuery } from '../../executor/instrument.ts';
import { BufferGetBlockNumber, ExtendBufferedRel, MarkBufferDirty, RelationGetNumberOfBlocksInFork, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { shm_toc_allocate, shm_toc_insert, shm_toc_lookup } from '../../storage/ipc/shm_toc.ts';
import { ConditionVariableCancelSleep, ConditionVariableInit, ConditionVariableSignal, ConditionVariableSleep } from '../../storage/lmgr/condition_variable.ts';
import { CheckForSerializableConflictIn } from '../../storage/lmgr/predicate.ts';
import { ItemPointerCompare } from '../../storage/page/itemptr.ts';
import { debug_query_string, set_debug_query_string } from '../../tcop/postgres.ts';
import { pgstat_progress_update_multi_param, pgstat_progress_update_param } from '../../utils/activity/backend_progress.ts';
import { pgstat_report_activity } from '../../utils/activity/backend_status.ts';
import { datumCopy } from '../../utils/adt/datum.ts';
import { format_type_be } from '../../utils/adt/format_type.ts';
import { lookup_type_cache } from '../../utils/cache/typcache.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { CritSectionCount, maintenance_work_mem, set_CritSectionCount } from '../../utils/init/globals.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset, add_size, mul_size } from '../../utils/mmgr/mcxt.ts';
import { PrepareSortSupportComparisonShim } from '../../utils/sort/sortsupport.ts';
import { Sharedsort, tuplesort_attach_shared, tuplesort_end, tuplesort_estimate_shared, tuplesort_initialize_shared, tuplesort_performsort } from '../../utils/sort/tuplesort.ts';
import { tuplesort_begin_index_gin, tuplesort_getgintuple, tuplesort_putgintuple } from '../../utils/sort/tuplesortvariants.ts';
import { GetTransactionSnapshot, RegisterSnapshot, SnapshotAnyData, UnregisterSnapshot } from '../../utils/time/snapmgr.ts';
import { IndexBuildResult } from '../../../include/access/genam.ts';
import { GIN_COMPARE_PROC, GinStatsData, PROGRESS_GIN_PHASE_INDEXBUILD_TABLESCAN, PROGRESS_GIN_PHASE_MERGE_1, PROGRESS_GIN_PHASE_MERGE_2, PROGRESS_GIN_PHASE_PERFORMSORT_1, PROGRESS_GIN_PHASE_PERFORMSORT_2 } from '../../../include/access/gin.ts';
import { BuildAccumulator, GIN_UNLOCK, GinBtreeData, GinBtreeEntryInsertData, GinOptions, GinState, GinTupleCollector } from '../../../include/access/gin_private.ts';
import { GinTuple } from '../../../include/access/gin_tuple.ts';
import { GinTupleGetFirst } from '../../../include/access/gin_tuple.inline.ts';
import { GIN_CAT_NORM_KEY, GIN_LEAF, GinMaxItemSize, GinPostingList } from '../../../include/access/ginblock.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { ParallelTableScanDescData } from '../../../include/access/relscan.ts';
import { SO_NONE } from '../../../include/access/tableam.ts';
import { table_index_build_scan } from '../../../include/access/tableam.inline.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { DEFAULT_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { PROGRESS_CREATEIDX_SUBPHASE, PROGRESS_CREATEIDX_TUPLES_DONE, PROGRESS_CREATEIDX_TUPLES_TOTAL, PROGRESS_SCAN_BLOCKS_DONE, PROGRESS_SCAN_BLOCKS_TOTAL } from '../../../include/commands/progress.ts';
import { INIT_FORKNUM, MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { BufferUsage, WalUsage } from '../../../include/executor/instrument.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { dlist_head, dlist_mutable_iter, dlist_node } from '../../../include/lib/ilist.ts';
import { dlist_delete, dlist_init, dlist_push_tail } from '../../../include/lib/ilist.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { BufferManagerRelation, EB_LOCK_FIRST, EB_SKIP_EXTENSION_LOCK } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageGetItem, PageGetItemId } from '../../../include/storage/bufpage.inline.ts';
import { ConditionVariable } from '../../../include/storage/condition_variable.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumberNoCheck, ItemPointerGetOffsetNumberNoCheck, ItemPointerSetBlockNumber, ItemPointerSetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { AccessExclusiveLock, RowExclusiveLock, ShareLock, ShareUpdateExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { UINT16_MAX } from '../../../include/system.ts';
import { STATE_RUNNING } from '../../../include/utils/backend_status.ts';
import { MaxAllocSize } from '../../../include/utils/memutils.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { SNAPSHOT_MVCC } from '../../../include/utils/snapshot.ts';
import { SortSupportData } from '../../../include/utils/sortsupport.ts';
import { ApplySortComparator } from '../../../include/utils/sortsupport.inline.ts';
import { SortCoordinateData, TUPLESORT_NONE } from '../../../include/utils/tuplesort.ts';
import { TYPECACHE_CMP_PROC_FINFO } from '../../../include/utils/typcache.ts';
import { WAIT_EVENT_PARALLEL_CREATE_INDEX_SCAN } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, alignDown, allocArray, allocObjs, allocator, arrAt, asView, bare, byteBox, containerOf, copyAs, elemAt, memOf, memcpy, memmove, memset, newArray, numbers, offOf, owned, ptrTo, reallocOf, refAt, reserve, reserved, samePtr, setPlain, sizeof, struct, toInt16, toInt8 } from '../../../runtime/c.ts';
import { DatumGetPointer, VARSIZE_ANY, getDatum8, putDatum8 } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS, SpinLockInit, spinOff, spinOn } from '../../../runtime/process.ts';
import type { dsm_segment } from '../../storage/ipc/dsm.ts';
import type { shm_toc } from '../../storage/ipc/shm_toc.ts';
import type { Tuplesortstate } from '../../utils/sort/tuplesort.ts';
import type { IndexUniqueCheck } from '../../../include/access/genam.ts';
import type { GinBtreeStack } from '../../../include/access/gin_private.ts';
import type { GinNullCategory } from '../../../include/access/ginblock.ts';
import type { ParallelContext } from '../../../include/access/parallel.ts';
import type { TableScanDescData } from '../../../include/access/relscan.ts';
import type { CompactAttribute, TupleDescData } from '../../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { IndexInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { slock_t } from '../../../include/storage/s_lock.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';

export const PARALLEL_KEY_GIN_SHARED = 12682136550675316737n;
export const PARALLEL_KEY_TUPLESORT = 12682136550675316738n;
export const PARALLEL_KEY_QUERY_TEXT = 12682136550675316739n;
export const PARALLEL_KEY_WAL_USAGE = 12682136550675316740n;
export const PARALLEL_KEY_BUFFER_USAGE = 12682136550675316741n;

/**
 * Status for index builds performed in parallel.  This is allocated in a
 * dynamic shared memory segment.
 */
export class GinBuildShared extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get heaprelid(): Oid { return this.$m.getU32(this.$o); }
  set heaprelid(v: Oid) { this.$m.setU32(this.$o, v); }
  get indexrelid(): Oid { return this.$m.getU32(this.$o + 4); }
  set indexrelid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get isconcurrent(): boolean { return this.$m.getBool(this.$o + 8); }
  set isconcurrent(v: boolean) { this.$m.setBool(this.$o + 8, v); }
  get scantuplesortstates(): number { return this.$m.getI32(this.$o + 12); }
  set scantuplesortstates(v: number) { this.$m.setI32(this.$o + 12, v); }
  get workersdonecv(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 16); }
  set workersdonecv(v: ConditionVariable) { this.workersdonecv.$set(v); }
  get mutex(): slock_t { return this.$m.getI32(this.$o + 28); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o + 28, v); }
  get nparticipantsdone(): number { return this.$m.getI32(this.$o + 32); }
  set nparticipantsdone(v: number) { this.$m.setI32(this.$o + 32, v); }
  get reltuples(): number { return this.$m.getF64(this.$o + 40); }
  set reltuples(v: number) { this.$m.setF64(this.$o + 40, v); }
  get indtuples(): number { return this.$m.getF64(this.$o + 48); }
  set indtuples(v: number) { this.$m.setF64(this.$o + 48, v); }
  static of(p: any): GinBuildShared { return p === null || p.constructor === GinBuildShared ? p : p.$m !== undefined ? new GinBuildShared(p.$m, p.$o) : asView(GinBuildShared, p); }
  static at(p: Ptr, i: number): GinBuildShared { return new GinBuildShared(p.$m, p.$o + i * 56); }
  static from(p: Ptr, n: number): GinBuildShared { return new GinBuildShared(p.$m, p.$o + n); }
  static alloc(n: number = 56): GinBuildShared { const o = reserve(n); return new GinBuildShared(reserved, o); }
  static palloc(n: number = 56): GinBuildShared { const o = allocator.take(allocator.current(), n); return new GinBuildShared(reserved, o); }
  static $size = 56;
}

/** Status for leader in parallel index build. */
export class GinLeader extends Struct {
  pcxt: ParallelContext = null;
  nparticipanttuplesorts: number = 0;
  ginshared: GinBuildShared = null;
  sharedsort: Sharedsort = null;
  snapshot: SnapshotData = null;
  walusage: WalUsage = null;
  bufferusage: BufferUsage = null;
  $copy(s: any): void { this.pcxt = s.pcxt; this.nparticipanttuplesorts = s.nparticipanttuplesorts; this.ginshared = s.ginshared; this.sharedsort = s.sharedsort; this.snapshot = s.snapshot; this.walusage = s.walusage; this.bufferusage = s.bufferusage; }
  $clear(): void { this.pcxt = null; this.nparticipanttuplesorts = 0; this.ginshared = null; this.sharedsort = null; this.snapshot = null; this.walusage = null; this.bufferusage = null; }
  static at(p: GinLeader, i: number): GinLeader { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["pcxt", 0, "ptr", 0], ["nparticipanttuplesorts", 8, "i32", 0], ["ginshared", 16, "ptr", 0], ["sharedsort", 24, "ptr", 0], ["snapshot", 32, "ptr", 0], ["walusage", 40, "ptr", 0], ["bufferusage", 48, "ptr", 0]];
}

export class GinBuildState extends bare(GinState) {
  indtuples: number = 0;
  buildStats: GinStatsData = new GinStatsData();
  tmpCtx: MemoryContextData = null;
  funcCtx: MemoryContextData = null;
  accum: BuildAccumulator = new BuildAccumulator();
  tid: ItemPointerData = ItemPointerData.alloc();
  work_mem: number = 0;
  bs_leader: GinLeader = null;
  bs_num_workers: number = 0;
  bs_numtuples: number = 0;
  bs_reltuples: number = 0;
  bs_sortstate: Tuplesortstate = null;
  bs_worker_sort: Tuplesortstate = null;
  constructor() { super(); this.index = null; this.oneCol = false; this.origTupdesc = null; this.tupdesc = newArray(32, null); this.compareFn = allocArray(FmgrInfo, 32); this.extractValueFn = allocArray(FmgrInfo, 32); this.extractQueryFn = allocArray(FmgrInfo, 32); this.consistentFn = allocArray(FmgrInfo, 32); this.triConsistentFn = allocArray(FmgrInfo, 32); this.comparePartialFn = allocArray(FmgrInfo, 32); this.canPartialMatch = newArray(32, false); this.supportCollation = numbers(Uint32Array, 32); }
  $copy(s: any): void { super.$copy(s); this.indtuples = s.indtuples; this.buildStats.$set(s.buildStats); this.tmpCtx = s.tmpCtx; this.funcCtx = s.funcCtx; this.accum.$set(s.accum); this.tid.$set(s.tid); this.work_mem = s.work_mem; this.bs_leader = s.bs_leader; this.bs_num_workers = s.bs_num_workers; this.bs_numtuples = s.bs_numtuples; this.bs_reltuples = s.bs_reltuples; this.bs_sortstate = s.bs_sortstate; this.bs_worker_sort = s.bs_worker_sort; }
  $clear(): void { super.$clear(); this.indtuples = 0; this.buildStats.$zero(); this.tmpCtx = null; this.funcCtx = null; this.accum.$zero(); memset(this.tid, 0, ItemPointerData.$size); this.work_mem = 0; this.bs_leader = null; this.bs_num_workers = 0; this.bs_numtuples = 0; this.bs_reltuples = 0; this.bs_sortstate = null; this.bs_worker_sort = null; }
  static at(p: GinBuildState, i: number): GinBuildState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 9848;
  static $layout: Layout = [["indtuples", 9656, "f64", 0], ["buildStats", 9664, "obj", 0, () => GinStatsData], ["tmpCtx", 9696, "ptr", 0], ["funcCtx", 9704, "ptr", 0], ["accum", 9712, "obj", 0, () => BuildAccumulator], ["tid", 9784, "mem", 0, () => ItemPointerData], ["work_mem", 9792, "i32", 0], ["bs_leader", 9800, "ptr", 0], ["bs_num_workers", 9808, "i32", 0], ["bs_numtuples", 9816, "f64", 0], ["bs_reltuples", 9824, "f64", 0], ["bs_sortstate", 9832, "ptr", 0], ["bs_worker_sort", 9840, "ptr", 0]];
}

/**
 * Buffer used to accumulate TIDs from multiple GinTuples for the same key
 * (we read these from the tuplesort, sorted by the key).
 *
 * This is similar to BuildAccumulator in that it's used to collect TIDs
 * in memory before inserting them into the index, but it's much simpler
 * as it only deals with a single index key at a time.
 *
 * When adding TIDs to the buffer, we make sure to keep them sorted, both
 * during the initial table scan (and detecting when the scan wraps around),
 * and during merging (where we do mergesort).
 */
export class GinBuffer extends Struct {
  attnum: OffsetNumber = 0;
  category: GinNullCategory = 0;
  /** 0 if no key (and keylen == 0) */
  key: Datum = 0;
  /** number of bytes (not typlen) */
  keylen: number = 0;
  typlen: number = 0;
  typbyval: boolean = false;
  maxitems: number = 0;
  nitems: number = 0;
  nfrozen: number = 0;
  /** for sorting/comparing keys */
  ssup: SortSupportData = null;
  items: ItemPointerData = null;
  $copy(s: any): void { this.attnum = s.attnum; this.category = s.category; this.key = s.key; this.keylen = s.keylen; this.typlen = s.typlen; this.typbyval = s.typbyval; this.maxitems = s.maxitems; this.nitems = s.nitems; this.nfrozen = s.nfrozen; this.ssup = s.ssup; this.items = s.items; }
  $clear(): void { this.attnum = 0; this.category = 0; this.key = 0; this.keylen = 0; this.typlen = 0; this.typbyval = false; this.maxitems = 0; this.nitems = 0; this.nfrozen = 0; this.ssup = null; this.items = null; }
  static at(p: GinBuffer, i: number): GinBuffer { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["attnum", 0, "u16", 0], ["category", 2, "i8", 0], ["key", 8, "datum", 0], ["keylen", 16, "un64", 0], ["typlen", 24, "i16", 0], ["typbyval", 26, "bool", 0], ["maxitems", 28, "i32", 0], ["nitems", 32, "i32", 0], ["nfrozen", 36, "i32", 0], ["ssup", 40, "ptr", 0], ["items", 48, "ptr", 0]];
}

/** Used to keep track of compressed TID lists when building a GIN tuple. */
export class GinSegmentInfo extends Struct {
  /** linked list pointers */
  node: dlist_node = owned(new dlist_node(), this);
  seg: GinPostingList = null;
  $copy(s: any): void { this.node.$set(s.node); this.seg = s.seg; }
  $clear(): void { this.node.$zero(); this.seg = null; }
  static at(p: GinSegmentInfo, i: number): GinSegmentInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["node", 0, "obj", 0, () => dlist_node], ["seg", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'gininsert.c';

// Magic numbers for parallel state sharing

// Status for index builds performed in parallel.  This is allocated in a
// dynamic shared memory segment.

// These fields are not modified during the build.  They primarily exist
// for the benefit of worker processes that need to create state
// corresponding to that used by the leader.

// workersdonecv is used to monitor the progress of workers.  All parallel
// participants must indicate that they are done before leader can use
// results built by the workers (and before leader can write the data into
// the index).

// mutex protects all following fields
//
// These fields contain status information of interest to GIN index builds
// that must work just the same when an index is built in parallel.

// Mutable state that is maintained by workers, and reported back to
// leader at end of the scans.
//
// nparticipantsdone is number of worker processes finished.
//
// reltuples is the total number of input heap tuples.
//
// indtuples is the total number of tuples that made it into the index.

// ParallelTableScanDescData data follows. Can't directly embed here, as
// implementations of the parallel table scan desc interface might need
// stronger alignment.

// Return pointer to a GinBuildShared's parallel table scan.
//
// c.f. shm_toc_allocate as to why BUFFERALIGN is used, rather than just
// MAXALIGN.

// Status for leader in parallel index build.

// parallel context itself

// nparticipanttuplesorts is the exact number of worker processes
// successfully launched, plus one leader process if it participates as a
// worker (only DISABLE_LEADER_PARTICIPATION builds avoid leader
// participating as a worker).

// Leader process convenience pointers to shared state (leader avoids TOC
// lookups).
//
// GinBuildShared is the shared state for entire build.  sharedsort is the
// shared, tuplesort-managed state passed to each process tuplesort.
// snapshot is the snapshot used by the scan iff an MVCC snapshot is
// required.

// bs_leader is only present when a parallel index build is performed, and
// only in the leader process.

// number of participating workers (including leader)

// used to pass information from workers to leader

// The sortstate is used by workers (including the leader). It has to be
// part of the build state, because that's the only thing passed to the
// build callback etc.

// The sortstate used only within a single worker for the first merge pass
// happening there. In principle it doesn't need to be part of the build
// state and we could pass it around directly, but it's more convenient
// this way. And it's part of the build state, after all.

// parallel index builds

/**
 * Adds array of item pointers to tuple's posting list, or
 * creates posting tree and tuple pointing to tree in case
 * of not enough space.  Max size of tuple is defined in
 * GinFormTuple().  Returns a new, modified index tuple.
 * items[] must be in sorted order with no duplicates.
 */
export function addItemPointersToLeafTuple(ginstate: GinState, old: IndexTupleData, items: ItemPointerData, nitem: number, buildStats: GinStatsData, buffer: Buffer): IndexTupleData {
  let attnum: OffsetNumber = 0;
  let key: Datum = 0;
  const category = byteBox(0);
  let res: IndexTupleData = null;
  let newItems: ItemPointerData = null;
  let oldItems: ItemPointerData = null;
  const oldNPosting = [0];
  const newNPosting = [0];
  const nwritten = [0];
  let compressedList: GinPostingList = null;
  attnum = gintuple_get_attrnum(ginstate, old);
  key = gintuple_get_key(ginstate, old, category);
  // merge the old and new posting lists
  oldItems = ginReadTuple(ginstate, attnum, old, oldNPosting);
  newItems = ginMergeItemPointers(items, nitem, oldItems, oldNPosting[0] >>> 0, newNPosting);
  // Compress the posting list, and try to a build tuple with room for it
  res = null;
  compressedList = ginCompressPostingList(newItems, newNPosting[0], GinMaxItemSize, nwritten);
  if (nwritten[0] === newNPosting[0]) {
    res = GinFormTuple(ginstate, attnum, key, category.$m.i8[category.$o], compressedList, 8 /* bytes */ + alignDown(compressedList.nbytes + 1, 2), newNPosting[0], false);
  }
  pfree(newItems);
  pfree(compressedList);
  if (res === null) {
    // posting list would be too big, convert to posting tree
    let postingRoot: BlockNumber = 0;
    // Initialize posting tree with the old tuple's posting list.  It's
    // surely small enough to fit on one posting-tree page, and should
    // already be in order with no duplicates.
    postingRoot = createPostingTree(ginstate.index, oldItems, oldNPosting[0] >>> 0, buildStats, buffer);
    // Now insert the TIDs-to-be-added into the posting tree
    ginInsertItemPointers(ginstate.index, postingRoot, items, nitem, buildStats);
    // And build a new posting-tree-only result tuple
    res = GinFormTuple(ginstate, attnum, key, category.$m.i8[category.$o], null, 0, 0, true);
    ItemPointerSetOffsetNumber(res, 0xffff), ItemPointerSetBlockNumber(res, postingRoot);
  }
  pfree(oldItems);
  return res;
}

/**
 * Build a fresh leaf tuple, either posting-list or posting-tree format
 * depending on whether the given items list will fit.
 * items[] must be in sorted order with no duplicates.
 *
 * This is basically the same logic as in addItemPointersToLeafTuple,
 * but working from slightly different input.
 */
export function buildFreshLeafTuple(ginstate: GinState, attnum: OffsetNumber, key: Datum, category: GinNullCategory, items: ItemPointerData, nitem: number, buildStats: GinStatsData, buffer: Buffer): IndexTupleData {
  let res: IndexTupleData = null;
  let compressedList: GinPostingList = null;
  const nwritten = [0];
  // try to build a posting list tuple with all the items
  compressedList = ginCompressPostingList(items, nitem | 0, GinMaxItemSize, nwritten);
  if (nwritten[0] >>> 0 === nitem) {
    res = GinFormTuple(ginstate, attnum, key, category, compressedList, 8 /* bytes */ + alignDown(compressedList.nbytes + 1, 2), nitem | 0, false);
  }
  pfree(compressedList);
  if (res === null) {
    // posting list would be too big, build posting tree
    let postingRoot: BlockNumber = 0;
    // Build posting-tree-only result tuple.  We do this first so as to
    // fail quickly if the key is too big.
    res = GinFormTuple(ginstate, attnum, key, category, null, 0, 0, true);
    // Initialize a new posting tree with the TIDs.
    postingRoot = createPostingTree(ginstate.index, items, nitem, buildStats, buffer);
    // And save the root link in the result tuple
    ItemPointerSetOffsetNumber(res, 0xffff), ItemPointerSetBlockNumber(res, postingRoot);
  }
  return res;
}

/**
 * Insert one or more heap TIDs associated with the given key value.
 * This will either add a single key entry, or enlarge a pre-existing entry.
 *
 * During an index build, buildStats is non-null and the counters
 * it contains should be incremented as needed.
 */
export function ginEntryInsert(ginstate: GinState, attnum: OffsetNumber, key: Datum, category: GinNullCategory, items: ItemPointerData, nitem: number, buildStats: GinStatsData): void {
  let stack: GinBtreeStack = null;
  let itup: IndexTupleData = null;
  let page: Ptr = null;
  const insertdata = new GinBtreeEntryInsertData();
  insertdata.isDelete = false;
  const btree = new GinBtreeData();
  ginPrepareEntryScan(btree, attnum, key, category, ginstate);
  btree.isBuild = buildStats !== null;
  stack = ginFindLeafPage(btree, false, false);
  page = BufferGetPage(stack.buffer);
  if (btree.findItem(btree, stack)) {
    // found pre-existing entry
    itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, stack.off)));
    if (ItemPointerGetOffsetNumberNoCheck(itup) === 0xffff) {
      // add entries to existing posting tree
      const rootPostingTree: BlockNumber = ItemPointerGetBlockNumberNoCheck(itup);
      // release all stack
      LockBuffer(stack.buffer, GIN_UNLOCK);
      freeGinBtreeStack(stack);
      // insert into posting tree
      ginInsertItemPointers(ginstate.index, rootPostingTree, items, nitem, buildStats);
      return;
    }
    CheckForSerializableConflictIn(ginstate.index, null, BufferGetBlockNumber(stack.buffer));
    // modify an existing leaf entry
    itup = addItemPointersToLeafTuple(ginstate, itup, items, nitem, buildStats, stack.buffer);
    insertdata.isDelete = true;
  } else {
    CheckForSerializableConflictIn(ginstate.index, null, BufferGetBlockNumber(stack.buffer));
    // no match, so construct a new leaf entry
    itup = buildFreshLeafTuple(ginstate, attnum, key, category, items, nitem, buildStats, stack.buffer);
    // nEntries counts leaf tuples, so increment it only when we make a
    // new one.
    if (buildStats) {
      buildStats.nEntries++;
    }
  }
  // Insert the new or modified leaf tuple
  insertdata.entry = itup;
  ginInsertValue(btree, stack, insertdata, buildStats);
  pfree(itup);
}

/**
 * Extract index entries for a single indexable item, and add them to the
 * BuildAccumulator's state.
 *
 * This function is used only during initial index creation.
 */
export function ginHeapTupleBulkInsert(buildstate: GinBuildState, attnum: OffsetNumber, value: Datum, isNull: boolean, heapptr: ItemPointerData): void {
  let entries: Arr<Datum> = null;
  const categories = [null] as Arr<Ptr>;
  const nentries = [0];
  let oldCtx: MemoryContextData = null;
  oldCtx = MemoryContextSwitchTo(buildstate.funcCtx);
  entries = ginExtractEntries(buildstate.accum.ginstate, attnum, value, isNull, nentries, categories);
  MemoryContextSwitchTo(oldCtx);
  ginInsertBAEntries(buildstate.accum, heapptr, attnum, entries, categories[0], nentries[0]);
  buildstate.indtuples += nentries[0];
  MemoryContextReset(buildstate.funcCtx);
}

export function ginBuildCallback(index: RelationData, tid: ItemPointerData, values: Arr<Datum>, isnull: Arr<boolean>, tupleIsAlive: boolean, state_: any): void {
  const buildstate: GinBuildState = state_;
  let oldCtx: MemoryContextData = null;
  let i: number = 0;
  oldCtx = MemoryContextSwitchTo(buildstate.tmpCtx);
  for (i = 0; i < buildstate.origTupdesc.natts; i++) {
    ginHeapTupleBulkInsert(buildstate, i + 1 & 0xffff, values[i], isnull[i], tid);
  }
  // If we've maxed out our available memory, dump everything to the index
  if (buildstate.accum.allocatedMemory >= maintenance_work_mem * 1024) {
    let list: ItemPointerData = null;
    const key: Datum[] = [0];
    const category = byteBox(0);
    const nlist = [0];
    const attnum = [0];
    ginBeginBAScan(buildstate.accum);
    while ((list = ginGetBAEntry(buildstate.accum, attnum, key, category, nlist)) !== null) {
      // there could be many entries, so be willing to abort here
      CHECK_FOR_INTERRUPTS();
      ginEntryInsert(buildstate, attnum[0], key[0], category.$m.i8[category.$o], list, nlist[0], buildstate.buildStats);
    }
    MemoryContextReset(buildstate.tmpCtx);
    ginInitBA(buildstate.accum);
  }
  MemoryContextSwitchTo(oldCtx);
}

/**
 * ginFlushBuildState
 *   Write all data from BuildAccumulator into the tuplesort.
 *
 * The number of TIDs written to the tuplesort at once is limited, to reduce
 * the amount of memory needed when merging the intermediate results later.
 * The leader will see up to two chunks per worker, so calculate the limit to
 * not need more than MaxAllocSize overall.
 *
 * We don't need to worry about overflowing maintenance_work_mem. We can't
 * build chunks larger than work_mem, and that limit was set so that workers
 * produce sufficiently small chunks.
 */
export function ginFlushBuildState(buildstate: GinBuildState, index: RelationData): void {
  let list: ItemPointerData = null;
  const key: Datum[] = [0];
  const category = byteBox(0);
  const nlist = [0];
  const attnum = [0];
  const tdesc: TupleDescData = index.rd_att;
  let maxlen: number = 0;
  // maximum number of TIDs per chunk (two chunks per worker)
  maxlen = Math.trunc(MaxAllocSize / sizeof(ItemPointerData));
  maxlen = (maxlen / (2 * buildstate.bs_num_workers >>> 0)) >>> 0;
  ginBeginBAScan(buildstate.accum);
  while ((list = ginGetBAEntry(buildstate.accum, attnum, key, category, nlist)) !== null) {
    // information about the key
    const attr: CompactAttribute = TupleDescCompactAttr(tdesc, attnum[0] - 1);
    // start of the chunk
    let offset: number = 0;
    // split the entry into smaller chunk with up to maxlen items
    while (offset < nlist[0]) {
      // GIN tuple and tuple length
      let tup: GinTuple = null;
      const tuplen = [0];
      const len: number = maxlen < (nlist[0] - offset) >>> 0 ? maxlen : (nlist[0] - offset) >>> 0;
      // there could be many entries, so be willing to abort here
      CHECK_FOR_INTERRUPTS();
      tup = _gin_build_tuple(attnum[0], category.$m.i8[category.$o] & 0xff, key[0], attr.attlen, attr.attbyval, ItemPointerData.at(list, offset), len, tuplen);
      offset = (offset + len) >>> 0;
      tuplesort_putgintuple(buildstate.bs_worker_sort, tup, tuplen[0]);
      pfree(tup);
    }
  }
  MemoryContextReset(buildstate.tmpCtx);
  ginInitBA(buildstate.accum);
}

/**
 * ginBuildCallbackParallel
 *   Callback for the parallel index build.
 *
 * This is similar to the serial build callback ginBuildCallback, but
 * instead of writing the accumulated entries into the index, each worker
 * writes them into a (local) tuplesort.
 *
 * The worker then sorts and combines these entries, before writing them
 * into a shared tuplesort for the leader (see _gin_parallel_scan_and_build
 * for the whole process).
 */
export function ginBuildCallbackParallel(index: RelationData, tid: ItemPointerData, values: Arr<Datum>, isnull: Arr<boolean>, tupleIsAlive: boolean, state_: any): void {
  const buildstate: GinBuildState = state_;
  let oldCtx: MemoryContextData = null;
  let i: number = 0;
  oldCtx = MemoryContextSwitchTo(buildstate.tmpCtx);
  // if scan wrapped around - flush accumulated entries and start anew
  //
  // With parallel scans, we don't have a guarantee the scan does not start
  // half-way through the relation (serial builds disable sync scans and
  // always start from block 0, parallel scans require allow_sync=true).
  //
  // Building the posting lists assumes the TIDs are monotonic and never go
  // back, and the wrap around would break that. We handle that by detecting
  // the wraparound, and flushing all entries. This means we'll later see
  // two separate entries with non-overlapping TID lists (which can be
  // combined by merge sort).
  //
  // To detect a wraparound, we remember the last TID seen by each worker
  // (for any key). If the next TID seen by the worker is lower, the scan
  // must have wrapped around.
  if (ItemPointerCompare(tid, buildstate.tid) < 0) {
    ginFlushBuildState(buildstate, index);
  }
  // remember the TID we're about to process
  setPlain(buildstate.tid, tid, 6);
  for (i = 0; i < buildstate.origTupdesc.natts; i++) {
    ginHeapTupleBulkInsert(buildstate, i + 1 & 0xffff, values[i], isnull[i], tid);
  }
  // If we've maxed out our available memory, dump everything to the
  // tuplesort. We use half the per-worker fraction of maintenance_work_mem,
  // the other half is used for the tuplesort.
  if (buildstate.accum.allocatedMemory >= buildstate.work_mem * 1024) {
    ginFlushBuildState(buildstate, index);
  }
  MemoryContextSwitchTo(oldCtx);
}

export function ginbuild(heap: RelationData, index: RelationData, indexInfo: IndexInfo): IndexBuildResult {
  let result: IndexBuildResult = null;
  let reltuples: number = 0;
  const buildstate = new GinBuildState();
  const state_: GinBuildState = buildstate;
  let RootBuffer: Buffer = 0;
  let MetaBuffer: Buffer = 0;
  let list: ItemPointerData = null;
  const key: Datum[] = [0];
  const category = byteBox(0);
  const nlist = [0];
  let oldCtx: MemoryContextData = null;
  const attnum = [0];
  if (RelationGetNumberOfBlocksInFork(index, MAIN_FORKNUM) !== 0) {
    throw elog(21, $c, 634, 'ginbuild')("index \"%s\" already contains data", index.rd_rel.relname.data);
  }
  initGinState(buildstate, index);
  buildstate.indtuples = 0;
  buildstate.buildStats.$zero();
  // Initialize fields for parallel build too.
  buildstate.bs_numtuples = 0;
  buildstate.bs_reltuples = 0;
  buildstate.bs_leader = null;
  memset(buildstate.tid, 0, sizeof(ItemPointerData));
  // initialize the meta page
  MetaBuffer = GinNewBuffer(index);
  // initialize the root page
  RootBuffer = GinNewBuffer(index);
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  GinInitMetabuffer(MetaBuffer);
  MarkBufferDirty(MetaBuffer);
  GinInitBuffer(RootBuffer, GIN_LEAF);
  MarkBufferDirty(RootBuffer);
  UnlockReleaseBuffer(MetaBuffer);
  UnlockReleaseBuffer(RootBuffer);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // count the root as first entry page
  buildstate.buildStats.nEntryPages = (buildstate.buildStats.nEntryPages + 1) >>> 0;
  // create a temporary memory context that is used to hold data not yet
  // dumped out to the index
  buildstate.tmpCtx = AllocSetContextCreateInternal(CurrentMemoryContext, $("Gin build temporary context"), 0, 8192, 8388608);
  // create a temporary memory context that is used for calling
  // ginExtractEntries(), and can be reset after each tuple
  buildstate.funcCtx = AllocSetContextCreateInternal(CurrentMemoryContext, $("Gin build temporary context for user-defined function"), 0, 8192, 8388608);
  buildstate.accum.ginstate = buildstate;
  ginInitBA(buildstate.accum);
  // Report table scan phase started
  pgstat_progress_update_param(PROGRESS_CREATEIDX_SUBPHASE, 2n);
  // Attempt to launch parallel worker scan when required
  //
  // XXX plan_create_index_workers makes the number of workers dependent on
  // maintenance_work_mem, requiring 32MB for each worker. For GIN that's
  // reasonable too, because we sort the data just like btree. It does
  // ignore the memory used to accumulate data in memory (set by work_mem),
  // but there is no way to communicate that to plan_create_index_workers.
  if (indexInfo.ii_ParallelWorkers > 0) {
    _gin_begin_parallel(state_, heap, index, indexInfo.ii_Concurrent, indexInfo.ii_ParallelWorkers);
  }
  // If parallel build requested and at least one worker process was
  // successfully launched, set up coordination state, wait for workers to
  // complete. Then read all tuples from the shared tuplesort and insert
  // them into the index.
  //
  // In serial mode, simply scan the table and build the index one index
  // tuple at a time.
  if (state_.bs_leader) {
    let coordinate: SortCoordinateData = null;
    coordinate = new SortCoordinateData();
    coordinate.isWorker = false;
    coordinate.nParticipants = state_.bs_leader.nparticipanttuplesorts;
    coordinate.sharedsort = state_.bs_leader.sharedsort;
    // Begin leader tuplesort.
    //
    // In cases where parallelism is involved, the leader receives the
    // same share of maintenance_work_mem as a serial sort (it is
    // generally treated in the same way as a serial sort once we return).
    // Parallel worker Tuplesortstates will have received only a fraction
    // of maintenance_work_mem, though.
    //
    // We rely on the lifetime of the Leader Tuplesortstate almost not
    // overlapping with any worker Tuplesortstate's lifetime.  There may
    // be some small overlap, but that's okay because we rely on leader
    // Tuplesortstate only allocating a small, fixed amount of memory
    // here. When its tuplesort_performsort() is called (by our caller),
    // and significant amounts of memory are likely to be used, all
    // workers must have already freed almost all memory held by their
    // Tuplesortstates (they are about to go away completely, too).  The
    // overall effect is that maintenance_work_mem always represents an
    // absolute high watermark on the amount of memory used by a CREATE
    // INDEX operation, regardless of the use of parallelism or any other
    // factor.
    state_.bs_sortstate = tuplesort_begin_index_gin(heap, index, maintenance_work_mem, coordinate, TUPLESORT_NONE);
    // scan the relation in parallel and merge per-worker results
    reltuples = _gin_parallel_merge(state_);
    _gin_end_parallel(state_.bs_leader, state_);
  } else {
    // no parallel index build
    // Do the heap scan.  We disallow sync scan here because
    // dataPlaceToPage prefers to receive tuples in TID order.
    reltuples = table_index_build_scan(heap, index, indexInfo, false, true, ginBuildCallback, buildstate, null);
    // dump remaining entries to the index
    oldCtx = MemoryContextSwitchTo(buildstate.tmpCtx);
    ginBeginBAScan(buildstate.accum);
    while ((list = ginGetBAEntry(buildstate.accum, attnum, key, category, nlist)) !== null) {
      // there could be many entries, so be willing to abort here
      CHECK_FOR_INTERRUPTS();
      ginEntryInsert(buildstate, attnum[0], key[0], category.$m.i8[category.$o], list, nlist[0], buildstate.buildStats);
    }
    MemoryContextSwitchTo(oldCtx);
  }
  MemoryContextDelete(buildstate.funcCtx);
  MemoryContextDelete(buildstate.tmpCtx);
  // Update metapage stats
  buildstate.buildStats.nTotalPages = RelationGetNumberOfBlocksInFork(index, MAIN_FORKNUM);
  ginUpdateStats(index, buildstate.buildStats, true);
  // We didn't write WAL records as we built the index, so if WAL-logging is
  // required, write all pages to the WAL now.
  if (index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0)) {
    log_newpage_range(index, MAIN_FORKNUM, 0, RelationGetNumberOfBlocksInFork(index, MAIN_FORKNUM), true);
  }
  // Return statistics
  result = new IndexBuildResult();
  result.heap_tuples = reltuples;
  result.index_tuples = buildstate.indtuples;
  return result;
}

/** ginbuildempty() -- build an empty gin index in the initialization fork */
export function ginbuildempty(index: RelationData): void {
  let RootBuffer: Buffer = 0;
  let MetaBuffer: Buffer = 0;
  // An empty GIN index has two pages.
  MetaBuffer = ExtendBufferedRel(struct(BufferManagerRelation, { rel: index }), INIT_FORKNUM, null, EB_LOCK_FIRST | EB_SKIP_EXTENSION_LOCK);
  RootBuffer = ExtendBufferedRel(struct(BufferManagerRelation, { rel: index }), INIT_FORKNUM, null, EB_LOCK_FIRST | EB_SKIP_EXTENSION_LOCK);
  // Initialize and xlog metabuffer and root buffer.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  GinInitMetabuffer(MetaBuffer);
  MarkBufferDirty(MetaBuffer);
  log_newpage_buffer(MetaBuffer, true);
  GinInitBuffer(RootBuffer, GIN_LEAF);
  MarkBufferDirty(RootBuffer);
  log_newpage_buffer(RootBuffer, false);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // Unlock and release the buffers.
  UnlockReleaseBuffer(MetaBuffer);
  UnlockReleaseBuffer(RootBuffer);
}

/**
 * Insert index entries for a single indexable item during "normal"
 * (non-fast-update) insertion
 */
export function ginHeapTupleInsert(ginstate: GinState, attnum: OffsetNumber, value: Datum, isNull: boolean, item: ItemPointerData): void {
  let entries: Arr<Datum> = null;
  const categories = [null] as Arr<Ptr>;
  let i: number = 0;
  const nentries = [0];
  entries = ginExtractEntries(ginstate, attnum, value, isNull, nentries, categories);
  for (i = 0; i < nentries[0]; i++) {
    // there could be many entries, so be willing to abort here
    CHECK_FOR_INTERRUPTS();
    ginEntryInsert(ginstate, attnum, entries[i], categories[0].$i8(i), item, 1, null);
  }
}

export function gininsert(index: RelationData, values: Arr<Datum>, isnull: Arr<boolean>, ht_ctid: ItemPointerData, heapRel: RelationData, checkUnique: IndexUniqueCheck, indexUnchanged: boolean, indexInfo: IndexInfo): boolean {
  let ginstate: GinState = indexInfo.ii_AmCache;
  let oldCtx: MemoryContextData = null;
  let insertCtx: MemoryContextData = null;
  let i: number = 0;
  // Initialize GinState cache if first call in this statement
  if (ginstate === null) {
    oldCtx = MemoryContextSwitchTo(indexInfo.ii_Context);
    ginstate = new GinState();
    initGinState(ginstate, index);
    indexInfo.ii_AmCache = ginstate;
    MemoryContextSwitchTo(oldCtx);
  }
  insertCtx = AllocSetContextCreateInternal(CurrentMemoryContext, $("Gin insert temporary context"), 0, 8192, 8388608);
  oldCtx = MemoryContextSwitchTo(insertCtx);
  if (index.rd_options ? +GinOptions.of(index.rd_options).useFastUpdate : 1) {
    const collector = new GinTupleCollector();
    for (i = 0; i < ginstate.origTupdesc.natts; i++) {
      ginHeapTupleFastCollect(ginstate, collector, i + 1 & 0xffff, values[i], isnull[i], ht_ctid);
    }
    ginHeapTupleFastInsert(ginstate, collector);
  } else {
    for (i = 0; i < ginstate.origTupdesc.natts; i++) {
      ginHeapTupleInsert(ginstate, i + 1 & 0xffff, values[i], isnull[i], ht_ctid);
    }
  }
  MemoryContextSwitchTo(oldCtx);
  MemoryContextDelete(insertCtx);
  return false;
}

/**
 * Create parallel context, and launch workers for leader.
 *
 * buildstate argument should be initialized (with the exception of the
 * tuplesort states, which may later be created based on shared
 * state initially set up here).
 *
 * isconcurrent indicates if operation is CREATE INDEX CONCURRENTLY.
 *
 * request is the target number of parallel worker processes to launch.
 *
 * Sets buildstate's GinLeader, which caller must use to shut down parallel
 * mode by passing it to _gin_end_parallel() at the very end of its index
 * build.  If not even a single worker process can be launched, this is
 * never set, and caller should proceed with a serial index build.
 */
export function _gin_begin_parallel(buildstate: GinBuildState, heap: RelationData, index: RelationData, isconcurrent: boolean, request: number): void {
  let pcxt: ParallelContext = null;
  let scantuplesortstates: number = 0;
  let snapshot: SnapshotData = null;
  let estginshared: number = 0;
  let estsort: number = 0;
  let ginshared: GinBuildShared = null;
  let sharedsort: Sharedsort = null;
  const ginleader: GinLeader = new GinLeader();
  let walusage: WalUsage = null;
  let bufferusage: BufferUsage = null;
  const leaderparticipates: boolean = true;
  let querylen: number = 0;
  // Enter parallel mode, and create context for parallel build of gin index
  EnterParallelMode();
  pcxt = CreateParallelContext($("postgres"), $("_gin_parallel_build_main"), request);
  scantuplesortstates = leaderparticipates ? request + 1 : request;
  // Prepare for scan of the base relation.  In a normal index build, we use
  // SnapshotAny because we must retrieve all tuples and do our own time
  // qual checks (because we have to index RECENTLY_DEAD tuples).  In a
  // concurrent build, we take a regular MVCC snapshot and index whatever's
  // live according to that.
  if (!isconcurrent) {
    snapshot = SnapshotAnyData;
  } else {
    snapshot = RegisterSnapshot(GetTransactionSnapshot());
  }
  // Estimate size for our own PARALLEL_KEY_GIN_SHARED workspace.
  estginshared = _gin_parallel_estimate_shared(heap, snapshot);
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(estginshared + 31, 32));
  estsort = tuplesort_estimate_shared(scantuplesortstates);
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(estsort + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 2);
  // Estimate space for WalUsage and BufferUsage -- PARALLEL_KEY_WAL_USAGE
  // and PARALLEL_KEY_BUFFER_USAGE.
  //
  // If there are no extensions loaded that care, we could skip this.  We
  // have no way of knowing whether anyone's looking at pgWalUsage or
  // pgBufferUsage, so do it unconditionally.
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(mul_size(WalUsage.$size, pcxt.nworkers) + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(mul_size(BufferUsage.$size, pcxt.nworkers) + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  // Finally, estimate PARALLEL_KEY_QUERY_TEXT space
  if (debug_query_string) {
    querylen = strlen(debug_query_string) | 0;
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(querylen + 1 + 31, 32));
    pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  } else {
    querylen = 0; // keep compiler quiet
  }
  // Everyone's had a chance to ask for space, so now create the DSM
  InitializeParallelDSM(pcxt);
  // If no DSM segment was available, back out (do serial build)
  if (pcxt.seg === null) {
    if (snapshot.snapshot_type === SNAPSHOT_MVCC) {
      UnregisterSnapshot(snapshot);
    }
    DestroyParallelContext(pcxt);
    ExitParallelMode();
    return;
  }
  // Store shared build state, for which we reserved space
  ginshared = GinBuildShared.of(shm_toc_allocate(pcxt.toc, estginshared));
  // Initialize immutable state
  ginshared.heaprelid = heap.rd_id;
  ginshared.indexrelid = index.rd_id;
  ginshared.isconcurrent = isconcurrent;
  ginshared.scantuplesortstates = scantuplesortstates;
  ConditionVariableInit(ginshared.workersdonecv);
  SpinLockInit(refAt(ginshared, 28, "i32"));
  // Initialize mutable state
  ginshared.nparticipantsdone = 0;
  ginshared.reltuples = 0;
  ginshared.indtuples = 0;
  table_parallelscan_initialize(heap, ParallelTableScanDescData.from(ginshared, 64), snapshot);
  // Store shared tuplesort-private state, for which we reserved space.
  // Then, initialize opaque state using tuplesort routine.
  sharedsort = Sharedsort.of(shm_toc_allocate(pcxt.toc, estsort));
  tuplesort_initialize_shared(sharedsort, scantuplesortstates, pcxt.seg);
  shm_toc_insert(pcxt.toc, PARALLEL_KEY_GIN_SHARED, ginshared);
  shm_toc_insert(pcxt.toc, PARALLEL_KEY_TUPLESORT, sharedsort);
  // Store query string for workers
  if (debug_query_string) {
    let sharedquery: Ptr = null;
    sharedquery = shm_toc_allocate(pcxt.toc, querylen + 1);
    memcpy(sharedquery, debug_query_string, querylen + 1);
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_QUERY_TEXT, sharedquery);
  }
  // Allocate space for each worker's WalUsage and BufferUsage; no need to
  // initialize.
  walusage = WalUsage.of(shm_toc_allocate(pcxt.toc, mul_size(WalUsage.$size, pcxt.nworkers)));
  shm_toc_insert(pcxt.toc, PARALLEL_KEY_WAL_USAGE, walusage);
  bufferusage = BufferUsage.of(shm_toc_allocate(pcxt.toc, mul_size(BufferUsage.$size, pcxt.nworkers)));
  shm_toc_insert(pcxt.toc, PARALLEL_KEY_BUFFER_USAGE, bufferusage);
  // Launch workers, saving status for leader/caller
  LaunchParallelWorkers(pcxt);
  ginleader.pcxt = pcxt;
  ginleader.nparticipanttuplesorts = pcxt.nworkers_launched;
  if (leaderparticipates) {
    ginleader.nparticipanttuplesorts++;
  }
  ginleader.ginshared = ginshared;
  ginleader.sharedsort = sharedsort;
  ginleader.snapshot = snapshot;
  ginleader.walusage = walusage;
  ginleader.bufferusage = bufferusage;
  // If no workers were successfully launched, back out (do serial build)
  if (pcxt.nworkers_launched === 0) {
    _gin_end_parallel(ginleader, null);
    return;
  }
  // Save leader state now that it's clear build will be parallel
  buildstate.bs_leader = ginleader;
  // Join heap scan ourselves
  if (leaderparticipates) {
    _gin_leader_participate_as_worker(buildstate, heap, index);
  }
  // Caller needs to wait for all launched workers when we return.  Make
  // sure that the failure-to-start case will not hang forever.
  WaitForParallelWorkersToAttach(pcxt);
}

/** Shut down workers, destroy parallel context, and end parallel mode. */
export function _gin_end_parallel(ginleader: GinLeader, state_: GinBuildState): void {
  let i: number = 0;
  // Shutdown worker processes
  WaitForParallelWorkersToFinish(ginleader.pcxt);
  // Next, accumulate WAL usage.  (This must wait for the workers to finish,
  // or we might get incomplete data.)
  for (i = 0; i < ginleader.pcxt.nworkers_launched; i++) {
    InstrAccumParallelQuery(BufferUsage.at(ginleader.bufferusage, i), WalUsage.at(ginleader.walusage, i));
  }
  // Free last reference to MVCC snapshot, if one was used
  if (ginleader.snapshot.snapshot_type === SNAPSHOT_MVCC) {
    UnregisterSnapshot(ginleader.snapshot);
  }
  DestroyParallelContext(ginleader.pcxt);
  ExitParallelMode();
}

/**
 * Within leader, wait for end of heap scan.
 *
 * When called, parallel heap scan started by _gin_begin_parallel() will
 * already be underway within worker processes (when leader participates
 * as a worker, we should end up here just as workers are finishing).
 *
 * Returns the total number of heap tuples scanned.
 */
export function _gin_parallel_heapscan(state_: GinBuildState): number {
  const ginshared: GinBuildShared = state_.bs_leader.ginshared;
  let nparticipanttuplesorts: number = 0;
  nparticipanttuplesorts = state_.bs_leader.nparticipanttuplesorts;
  for (;;) {
    spinOn(ginshared.$m, ginshared.$o + 28);
    if (ginshared.nparticipantsdone === nparticipanttuplesorts) {
      // copy the data into leader state
      state_.bs_reltuples = ginshared.reltuples;
      state_.bs_numtuples = ginshared.indtuples;
      spinOff(ginshared.$m, ginshared.$o + 28);
      break;
    }
    spinOff(ginshared.$m, ginshared.$o + 28);
    ConditionVariableSleep(ginshared.workersdonecv, WAIT_EVENT_PARALLEL_CREATE_INDEX_SCAN);
  }
  ConditionVariableCancelSleep();
  return state_.bs_reltuples;
}

// Buffer used to accumulate TIDs from multiple GinTuples for the same key
// (we read these from the tuplesort, sorted by the key).
//
// This is similar to BuildAccumulator in that it's used to collect TIDs
// in memory before inserting them into the index, but it's much simpler
// as it only deals with a single index key at a time.
//
// When adding TIDs to the buffer, we make sure to keep them sorted, both
// during the initial table scan (and detecting when the scan wraps around),
// and during merging (where we do mergesort).

// 0 if no key (and keylen == 0)

// number of bytes (not typlen)

// type info

// Number of TIDs to collect before attempt to write some out.

// array of TID values

// for sorting/comparing keys

/**
 * Check that TID array contains valid values, and that it's sorted (if we
 * expect it to be).
 */
export function AssertCheckItemPointers(buffer: GinBuffer): void {

}

/**
 * GinBuffer checks
 *
 * Make sure the nitems/items fields are consistent (either the array is empty
 * or not empty, the fields need to agree). If there are items, check ordering.
 */
export function AssertCheckGinBuffer(buffer: GinBuffer): void {

}

/**
 * GinBufferInit
 *   Initialize buffer to store tuples for a GIN index.
 *
 * Initialize the buffer used to accumulate TID for a single key at a time
 * (we process the data sorted), so we know when we received all data for
 * a given key.
 *
 * Initializes sort support procedures for all index attributes.
 */
export function GinBufferInit(index: RelationData): GinBuffer {
  const buffer: GinBuffer = new GinBuffer();
  let i: number = 0;
  let nKeys: number = 0;
  const desc: TupleDescData = index.rd_att;
  // How many items can we fit into the memory limit? We don't want to end
  // with too many TIDs. and 64kB seems more than enough. But maybe this
  // should be tied to maintenance_work_mem or something like that?
  buffer.maxitems = 10922;
  nKeys = index.rd_index.indnkeyatts;
  buffer.ssup = allocObjs(SortSupportData, nKeys);
  // Lookup ordering operator for the index key data type, and initialize
  // the sort support function.
  for (i = 0; i < nKeys; i++) {
    let cmpFunc: Oid = 0;
    const sortKey: SortSupportData = SortSupportData.at(buffer.ssup, i);
    const att: FormData_pg_attribute = TupleDescAttr(desc, i);
    sortKey.ssup_cxt = CurrentMemoryContext;
    sortKey.ssup_collation = index.rd_indcollation[i];
    if (sortKey.ssup_collation === 0) {
      sortKey.ssup_collation = DEFAULT_COLLATION_OID;
    }
    sortKey.ssup_nulls_first = false;
    sortKey.ssup_attno = toInt16(i + 1);
    sortKey.abbreviate = false;
    // If the compare proc isn't specified in the opclass definition, look
    // up the index key type's default btree comparator.
    cmpFunc = index_getprocid(index, toInt16(i + 1), GIN_COMPARE_PROC);
    if (cmpFunc === InvalidOid) {
      let typentry: TypeCacheEntry = null;
      typentry = lookup_type_cache(att.atttypid, TYPECACHE_CMP_PROC_FINFO);
      if (typentry.cmp_proc_finfo.fn_oid === 0) {
        throw ereport(21, $c, 1322, 'GinBufferInit')(errcode(52461700), errmsg("could not identify a comparison function for type %s", format_type_be(att.atttypid)));
      }
      cmpFunc = typentry.cmp_proc_finfo.fn_oid;
    }
    PrepareSortSupportComparisonShim(cmpFunc, sortKey);
  }
  return buffer;
}

/** Is the buffer empty, i.e. has no TID values in the array? */
export function GinBufferIsEmpty(buffer: GinBuffer): boolean {
  return buffer.nitems === 0;
}

/**
 * GinBufferKeyEquals
 *   Can the buffer store TIDs for the provided GIN tuple (same key)?
 *
 * Compare if the tuple matches the already accumulated data in the GIN
 * buffer. Compare scalar fields first, before the actual key.
 *
 * Returns true if the key matches, and the TID belongs to the buffer, or
 * false if the key does not match.
 */
export function GinBufferKeyEquals(buffer: GinBuffer, tup: GinTuple): boolean {
  let r: number = 0;
  let tupkey: Datum = 0;
  AssertCheckGinBuffer(buffer);
  if (tup.attrnum !== buffer.attnum) {
    return false;
  }
  // same attribute should have the same type info
  if (tup.category !== buffer.category) {
    return false;
  }
  // For NULL/empty keys, this means equality, for normal keys we need to
  // compare the actual key value.
  if (buffer.category !== GIN_CAT_NORM_KEY) {
    return true;
  }
  // For the tuple, get either the first sizeof(Datum) bytes for byval
  // types, or a pointer to the beginning of the data array.
  tupkey = buffer.typbyval ? getDatum8(tup.data, tup.typlen) : tup.data ?? 0;
  r = ApplySortComparator(buffer.key, false, tupkey, false, SortSupportData.at(buffer.ssup, buffer.attnum - 1));
  return r === 0;
}

/**
 * GinBufferShouldTrim
 *   Should we trim the list of item pointers?
 *
 * By trimming we understand writing out and removing the tuple IDs that
 * we know can't change by future merges. We can deduce the TID up to which
 * this is guaranteed from the "first" TID in each GIN tuple, which provides
 * a "horizon" (for a given key) thanks to the sort.
 *
 * We don't want to do this too often - compressing longer TID lists is more
 * efficient. But we also don't want to accumulate too many TIDs, for two
 * reasons. First, it consumes memory and we might exceed maintenance_work_mem
 * (or whatever limit applies), even if that's unlikely because TIDs are very
 * small so we can fit a lot of them. Second, and more importantly, long TID
 * lists are an issue if the scan wraps around, because a key may get a very
 * wide list (with min/max TID for that key), forcing "full" mergesorts for
 * every list merged into it (instead of the efficient append).
 *
 * So we look at two things when deciding if to trim - if the resulting list
 * (after adding TIDs from the new tuple) would be too long, and if there is
 * enough TIDs to trim (with values less than "first" TID from the new tuple),
 * we do the trim. By enough we mean at least 128 TIDs (mostly an arbitrary
 * number).
 *
 * We try freezing TIDs at the beginning of the list first, before attempting
 * to trim the buffer. This may allow trimming the data earlier, reducing the
 * memory usage and excluding it from the mergesort.
 */
export function GinBufferShouldTrim(buffer: GinBuffer, tup: GinTuple): boolean {
  // Check if the last TID in the current list is frozen. This is the case
  // when merging non-overlapping lists, e.g. in each parallel worker.
  if (buffer.nitems > 0 && ItemPointerCompare(ItemPointerData.at(buffer.items, buffer.nitems - 1), GinTupleGetFirst(tup)) === 0) {
    buffer.nfrozen = buffer.nitems;
  }
  // Now find the last TID we know to be frozen, i.e. the last TID right
  // before the new GIN tuple.
  //
  // Start with the first not-yet-frozen tuple, and walk until we find the
  // first TID that's higher. If we already know the whole list is frozen
  // (i.e. nfrozen == nitems), this does nothing.
  //
  // XXX This might do a binary search for sufficiently long lists, but it
  // does not seem worth the complexity. Overlapping lists should be rare
  // common, TID comparisons are cheap, and we should quickly freeze most of
  // the list.
  for (let i: number = buffer.nfrozen; i < buffer.nitems; i++) {
    // Is the TID after the first TID of the new tuple? Can't freeze.
    if (ItemPointerCompare(ItemPointerData.at(buffer.items, i), GinTupleGetFirst(tup)) > 0) {
      break;
    }
    buffer.nfrozen++;
  }
  // not enough TIDs to trim (1024 is somewhat arbitrary number)
  if (buffer.nfrozen < 1024) {
    return false;
  }
  // no need to trim if we have not hit the memory limit yet
  if (buffer.nitems + tup.nitems < buffer.maxitems) {
    return false;
  }
  // OK, we have enough frozen TIDs to flush, and we have hit the memory
  // limit, so it's time to write it out.
  return true;
}

/**
 * GinBufferStoreTuple
 *   Add data (especially TID list) from a GIN tuple to the buffer.
 *
 * The buffer is expected to be empty (in which case it's initialized), or
 * having the same key. The TID values from the tuple are combined with the
 * stored values using a merge sort.
 *
 * The tuples (for the same key) are expected to be sorted by first TID. But
 * this does not guarantee the lists do not overlap, especially in the leader,
 * because the workers process interleaving data. There should be no overlaps
 * in a single worker - it could happen when the parallel scan wraps around,
 * but we detect that and flush the data (see ginBuildCallbackParallel).
 *
 * By sorting the GinTuple not only by key, but also by the first TID, we make
 * it more less likely the lists will overlap during merge. We merge them using
 * mergesort, but it's cheaper to just append one list to the other.
 *
 * How often can the lists overlap? There should be no overlaps in workers,
 * and in the leader we can see overlaps between lists built by different
 * workers. But the workers merge the items as much as possible, so there
 * should not be too many.
 */
export function GinBufferStoreTuple(buffer: GinBuffer, tup: GinTuple): void {
  let items: ItemPointerData = null;
  let key: Datum = 0;
  AssertCheckGinBuffer(buffer);
  key = _gin_parse_tuple_key(tup);
  items = _gin_parse_tuple_items(tup);
  // if the buffer is empty, set the fields (and copy the key)
  if (GinBufferIsEmpty(buffer)) {
    buffer.category = tup.category;
    buffer.keylen = tup.keylen;
    buffer.attnum = tup.attrnum;
    buffer.typlen = tup.typlen;
    buffer.typbyval = tup.typbyval;
    if (tup.category === GIN_CAT_NORM_KEY) {
      buffer.key = datumCopy(key, buffer.typbyval, buffer.typlen);
    } else {
      buffer.key = 0;
    }
  }
  {
    // add the new TIDs into the buffer, combine using merge-sort
    const nnew = [0];
    let new_: ItemPointerData = null;
    // Resize the array - we do this first, because we'll dereference the
    // first unfrozen TID, which would fail if the array is NULL. We'll
    // still pass 0 as number of elements in that array though.
    if (buffer.items === null) {
      buffer.items = ItemPointerData.palloc((buffer.nitems + tup.nitems) * sizeof(ItemPointerData));
    } else {
      buffer.items = reallocOf(buffer.items, ItemPointerData, (buffer.nitems + tup.nitems) * sizeof(ItemPointerData));
    }
    new_ = ginMergeItemPointers(ItemPointerData.at(buffer.items, buffer.nfrozen), buffer.nitems - buffer.nfrozen >>> 0, items, tup.nitems >>> 0, nnew);
    // first unfrozen
    // num of unfrozen
    memcpy(ItemPointerData.at(buffer.items, buffer.nfrozen), new_, nnew[0] * sizeof(ItemPointerData));
    pfree(new_);
    buffer.nitems += tup.nitems;
    AssertCheckItemPointers(buffer);
  }
  // free the decompressed TID list
  pfree(items);
}

/**
 * GinBufferReset
 *   Reset the buffer into a state as if it contains no data.
 */
export function GinBufferReset(buffer: GinBuffer): void {
  // release byref values, do nothing for by-val ones
  if (buffer.category === GIN_CAT_NORM_KEY && !buffer.typbyval) {
    pfree(DatumGetPointer(buffer.key));
  }
  // Not required, but makes it more likely to trigger NULL dereference if
  // using the value incorrectly, etc.
  buffer.key = 0;
  buffer.attnum = 0;
  buffer.category = 0;
  buffer.keylen = 0;
  buffer.nitems = 0;
  buffer.nfrozen = 0;
  buffer.typlen = 0;
  buffer.typbyval = false;
}

/**
 * GinBufferTrim
 *   Discard the "frozen" part of the TID list (which should have been
 *   written to disk/index before this call).
 */
export function GinBufferTrim(buffer: GinBuffer): void {
  memmove(buffer.items, ItemPointerData.at(buffer.items, buffer.nfrozen), sizeof(ItemPointerData) * (buffer.nitems - buffer.nfrozen));
  buffer.nitems -= buffer.nfrozen;
  buffer.nfrozen = 0;
}

/**
 * GinBufferFree
 *   Release memory associated with the GinBuffer (including TID array).
 */
export function GinBufferFree(buffer: GinBuffer): void {
  if (buffer.items) {
    pfree(buffer.items);
  }
  // release byref values, do nothing for by-val ones
  if (!GinBufferIsEmpty(buffer) && buffer.category === GIN_CAT_NORM_KEY && !buffer.typbyval) {
    pfree(DatumGetPointer(buffer.key));
  }
  pfree(buffer);
}

/**
 * GinBufferCanAddKey
 *   Check if a given GIN tuple can be added to the current buffer.
 *
 * Returns true if the buffer is either empty or for the same index key.
 */
export function GinBufferCanAddKey(buffer: GinBuffer, tup: GinTuple): boolean {
  // empty buffer can accept data for any key
  if (GinBufferIsEmpty(buffer)) {
    return true;
  }
  // otherwise just data for the same key
  return GinBufferKeyEquals(buffer, tup);
}

/**
 * Within leader, wait for end of heap scan and merge per-worker results.
 *
 * After waiting for all workers to finish, merge the per-worker results into
 * the complete index. The results from each worker are sorted by block number
 * (start of the page range). While combining the per-worker results we merge
 * summaries for the same page range, and also fill-in empty summaries for
 * ranges without any tuples.
 *
 * Returns the total number of heap tuples scanned.
 */
export function _gin_parallel_merge(state_: GinBuildState): number {
  let tup: GinTuple = null;
  const tuplen = [0];
  let reltuples: number = 0;
  let buffer: GinBuffer = null;
  // GIN tuples from workers, merged by leader
  let numtuples: number = 0;
  // wait for workers to scan table and produce partial results
  reltuples = _gin_parallel_heapscan(state_);
  // Execute the sort
  pgstat_progress_update_param(PROGRESS_CREATEIDX_SUBPHASE, 5n);
  // do the actual sort in the leader
  tuplesort_performsort(state_.bs_sortstate);
  // Initialize buffer to combine entries for the same key.
  //
  // The leader is allowed to use the whole maintenance_work_mem buffer to
  // combine data. The parallel workers already completed.
  buffer = GinBufferInit(state_.index);
  {
    // Set the progress target for the next phase.  Reset the block number
    // values set by table_index_build_scan
    const progress_vals = new BigInt64Array([6n, BigInt(Math.trunc(state_.bs_numtuples)), 0n, 0n]);
    const progress_index = new Int32Array([PROGRESS_CREATEIDX_SUBPHASE, PROGRESS_CREATEIDX_TUPLES_TOTAL, PROGRESS_SCAN_BLOCKS_TOTAL, PROGRESS_SCAN_BLOCKS_DONE]);
    pgstat_progress_update_multi_param(4, progress_index, progress_vals);
  }
  // Read the GIN tuples from the shared tuplesort, sorted by category and
  // key. That probably gives us order matching how data is organized in the
  // index.
  //
  // We don't insert the GIN tuples right away, but instead accumulate as
  // many TIDs for the same key as possible, and then insert that at once.
  // This way we don't need to decompress/recompress the posting lists, etc.
  while ((tup = tuplesort_getgintuple(state_.bs_sortstate, tuplen, true)) !== null) {
    let oldCtx: MemoryContextData = null;
    CHECK_FOR_INTERRUPTS();
    // If the buffer can accept the new GIN tuple, just store it there and
    // we're done. If it's a different key (or maybe too much data) flush
    // the current contents into the index first.
    if (!GinBufferCanAddKey(buffer, tup)) {
      // Buffer is not empty and it's storing a different key - flush
      // the data into the insert, and start a new entry for current
      // GinTuple.
      AssertCheckItemPointers(buffer);
      oldCtx = MemoryContextSwitchTo(state_.tmpCtx);
      ginEntryInsert(state_, buffer.attnum, buffer.key, buffer.category, buffer.items, buffer.nitems >>> 0, state_.buildStats);
      MemoryContextSwitchTo(oldCtx);
      MemoryContextReset(state_.tmpCtx);
      // discard the existing data
      GinBufferReset(buffer);
    }
    // We're about to add a GIN tuple to the buffer - check the memory
    // limit first, and maybe write out some of the data into the index
    // first, if needed (and possible). We only flush the part of the TID
    // list that we know won't change, and only if there's enough data for
    // compression to work well.
    if (GinBufferShouldTrim(buffer, tup)) {
      // Buffer is not empty and it's storing a different key - flush
      // the data into the insert, and start a new entry for current
      // GinTuple.
      AssertCheckItemPointers(buffer);
      oldCtx = MemoryContextSwitchTo(state_.tmpCtx);
      ginEntryInsert(state_, buffer.attnum, buffer.key, buffer.category, buffer.items, buffer.nfrozen >>> 0, state_.buildStats);
      MemoryContextSwitchTo(oldCtx);
      MemoryContextReset(state_.tmpCtx);
      // truncate the data we've just discarded
      GinBufferTrim(buffer);
    }
    // Remember data for the current tuple (either remember the new key,
    // or append if to the existing data).
    GinBufferStoreTuple(buffer, tup);
    // Report progress
    pgstat_progress_update_param(PROGRESS_CREATEIDX_TUPLES_DONE, BigInt(Math.trunc(++numtuples)));
  }
  // flush data remaining in the buffer (for the last key)
  if (!GinBufferIsEmpty(buffer)) {
    AssertCheckItemPointers(buffer);
    ginEntryInsert(state_, buffer.attnum, buffer.key, buffer.category, buffer.items, buffer.nitems >>> 0, state_.buildStats);
    // discard the existing data
    GinBufferReset(buffer);
    // Report progress
    pgstat_progress_update_param(PROGRESS_CREATEIDX_TUPLES_DONE, BigInt(Math.trunc(++numtuples)));
  }
  // release all the memory
  GinBufferFree(buffer);
  tuplesort_end(state_.bs_sortstate);
  return reltuples;
}

/**
 * Returns size of shared memory required to store state for a parallel
 * gin index build based on the snapshot its parallel scan will use.
 */
export function _gin_parallel_estimate_shared(heap: RelationData, snapshot: SnapshotData): number {
  // c.f. shm_toc_allocate as to why BUFFERALIGN is used
  return add_size(64, table_parallelscan_estimate(heap, snapshot));
}

/** Within leader, participate as a parallel worker. */
export function _gin_leader_participate_as_worker(buildstate: GinBuildState, heap: RelationData, index: RelationData): void {
  const ginleader: GinLeader = buildstate.bs_leader;
  let sortmem: number = 0;
  // Might as well use reliable figure when doling out maintenance_work_mem
  // (when requested number of workers were not launched, this will be
  // somewhat higher than it is for other workers).
  sortmem = Math.trunc(maintenance_work_mem / ginleader.nparticipanttuplesorts);
  // Perform work common to all participants
  _gin_parallel_scan_and_build(buildstate, ginleader.ginshared, ginleader.sharedsort, heap, index, sortmem, true);
}

/**
 * _gin_process_worker_data
 *   First phase of the key merging, happening in the worker.
 *
 * Depending on the number of distinct keys, the TID lists produced by the
 * callback may be very short (due to frequent evictions in the callback).
 * But combining many tiny lists is expensive, so we try to do as much as
 * possible in the workers and only then pass the results to the leader.
 *
 * We read the tuples sorted by the key, and merge them into larger lists.
 * At the moment there's no memory limit, so this will just produce one
 * huge (sorted) list per key in each worker. Which means the leader will
 * do a very limited number of mergesorts, which is good.
 */
export function _gin_process_worker_data(state_: GinBuildState, worker_sort: Tuplesortstate, progress: boolean): void {
  let tup: GinTuple = null;
  const tuplen = [0];
  let buffer: GinBuffer = null;
  // Initialize buffer to combine entries for the same key.
  //
  // The workers are limited to the same amount of memory as during the sort
  // in ginBuildCallbackParallel. But this probably should be the 32MB used
  // during planning, just like there.
  buffer = GinBufferInit(state_.index);
  // sort the raw per-worker data
  if (progress) {
    pgstat_progress_update_param(PROGRESS_CREATEIDX_SUBPHASE, 3n);
  }
  tuplesort_performsort(state_.bs_worker_sort);
  if (progress) {
    pgstat_progress_update_param(PROGRESS_CREATEIDX_SUBPHASE, 4n);
  }
  // Read the GIN tuples from the shared tuplesort, sorted by the key, and
  // merge them into larger chunks for the leader to combine.
  while ((tup = tuplesort_getgintuple(worker_sort, tuplen, true)) !== null) {
    CHECK_FOR_INTERRUPTS();
    // If the buffer can accept the new GIN tuple, just store it there and
    // we're done. If it's a different key (or maybe too much data) flush
    // the current contents into the index first.
    if (!GinBufferCanAddKey(buffer, tup)) {
      let ntup: GinTuple = null;
      const ntuplen = [0];
      // Buffer is not empty and it's storing a different key - flush
      // the data into the insert, and start a new entry for current
      // GinTuple.
      AssertCheckItemPointers(buffer);
      ntup = _gin_build_tuple(buffer.attnum, buffer.category & 0xff, buffer.key, buffer.typlen, buffer.typbyval, buffer.items, buffer.nitems >>> 0, ntuplen);
      tuplesort_putgintuple(state_.bs_sortstate, ntup, ntuplen[0]);
      state_.bs_numtuples++;
      pfree(ntup);
      // discard the existing data
      GinBufferReset(buffer);
    }
    // We're about to add a GIN tuple to the buffer - check the memory
    // limit first, and maybe write out some of the data into the index
    // first, if needed (and possible). We only flush the part of the TID
    // list that we know won't change, and only if there's enough data for
    // compression to work well.
    if (GinBufferShouldTrim(buffer, tup)) {
      let ntup: GinTuple = null;
      const ntuplen = [0];
      // Buffer is not empty and it's storing a different key - flush
      // the data into the insert, and start a new entry for current
      // GinTuple.
      AssertCheckItemPointers(buffer);
      ntup = _gin_build_tuple(buffer.attnum, buffer.category & 0xff, buffer.key, buffer.typlen, buffer.typbyval, buffer.items, buffer.nfrozen >>> 0, ntuplen);
      tuplesort_putgintuple(state_.bs_sortstate, ntup, ntuplen[0]);
      pfree(ntup);
      // truncate the data we've just discarded
      GinBufferTrim(buffer);
    }
    // Remember data for the current tuple (either remember the new key,
    // or append if to the existing data).
    GinBufferStoreTuple(buffer, tup);
  }
  // flush data remaining in the buffer (for the last key)
  if (!GinBufferIsEmpty(buffer)) {
    let ntup: GinTuple = null;
    const ntuplen = [0];
    AssertCheckItemPointers(buffer);
    ntup = _gin_build_tuple(buffer.attnum, buffer.category & 0xff, buffer.key, buffer.typlen, buffer.typbyval, buffer.items, buffer.nitems >>> 0, ntuplen);
    tuplesort_putgintuple(state_.bs_sortstate, ntup, ntuplen[0]);
    state_.bs_numtuples++;
    pfree(ntup);
    // discard the existing data
    GinBufferReset(buffer);
  }
  // release all the memory
  GinBufferFree(buffer);
  tuplesort_end(worker_sort);
}

/**
 * Perform a worker's portion of a parallel GIN index build sort.
 *
 * This generates a tuplesort for the worker portion of the table.
 *
 * sortmem is the amount of working memory to use within each worker,
 * expressed in KBs.
 *
 * When this returns, workers are done, and need only release resources.
 *
 * Before feeding data into a shared tuplesort (for the leader process),
 * the workers process data in two phases.
 *
 * 1) A worker reads a portion of rows from the table, accumulates entries
 * in memory, and flushes them into a private tuplesort (e.g. because of
 * using too much memory).
 *
 * 2) The private tuplesort gets sorted (by key and TID), the worker reads
 * the data again, and combines the entries as much as possible. This has
 * to happen eventually, and this way it's done in workers in parallel.
 *
 * Finally, the combined entries are written into the shared tuplesort, so
 * that the leader can process them.
 *
 * How well this works (compared to just writing entries into the shared
 * tuplesort) depends on the data set. For large tables with many distinct
 * keys this helps a lot. With many distinct keys it's likely the buffers has
 * to be flushed often, generating many entries with the same key and short
 * TID lists. These entries need to be sorted and merged at some point,
 * before writing them to the index. The merging is quite expensive, it can
 * easily be ~50% of a serial build, and doing as much of it in the workers
 * means it's parallelized. The leader still has to merge results from the
 * workers, but it's much more efficient to merge few large entries than
 * many tiny ones.
 *
 * This also reduces the amount of data the workers pass to the leader through
 * the shared tuplesort. OTOH the workers need more space for the private sort,
 * possibly up to 2x of the data, if no entries be merged in a worker. But this
 * is very unlikely, and the only consequence is inefficiency, so we ignore it.
 */
export function _gin_parallel_scan_and_build(state_: GinBuildState, ginshared: GinBuildShared, sharedsort: Sharedsort, heap: RelationData, index: RelationData, sortmem: number, progress: boolean): void {
  let coordinate: SortCoordinateData = null;
  let scan: TableScanDescData = null;
  let reltuples: number = 0;
  let indexInfo: IndexInfo = null;
  // Initialize local tuplesort coordination state
  coordinate = new SortCoordinateData();
  coordinate.isWorker = true;
  coordinate.nParticipants = -1;
  coordinate.sharedsort = sharedsort;
  // remember how much space is allowed for the accumulated entries
  state_.work_mem = Math.trunc(sortmem / 2);
  // remember how many workers participate in the build
  state_.bs_num_workers = ginshared.scantuplesortstates;
  // Begin "partial" tuplesort
  state_.bs_sortstate = tuplesort_begin_index_gin(heap, index, state_.work_mem, coordinate, TUPLESORT_NONE);
  // Local per-worker sort of raw-data
  state_.bs_worker_sort = tuplesort_begin_index_gin(heap, index, state_.work_mem, null, TUPLESORT_NONE);
  // Join parallel scan
  indexInfo = BuildIndexInfo(index);
  indexInfo.ii_Concurrent = ginshared.isconcurrent;
  scan = table_beginscan_parallel(heap, ParallelTableScanDescData.from(ginshared, 64), SO_NONE);
  reltuples = table_index_build_scan(heap, index, indexInfo, true, progress, ginBuildCallbackParallel, state_, scan);
  // write remaining accumulated entries
  ginFlushBuildState(state_, index);
  // Do the first phase of in-worker processing - sort the data produced by
  // the callback, and combine them into much larger chunks and place that
  // into the shared tuplestore for leader to process.
  _gin_process_worker_data(state_, state_.bs_worker_sort, progress);
  // sort the GIN tuples built by this worker
  tuplesort_performsort(state_.bs_sortstate);
  state_.bs_reltuples += reltuples;
  // Done.  Record ambuild statistics.
  spinOn(ginshared.$m, ginshared.$o + 28);
  ginshared.nparticipantsdone++;
  ginshared.reltuples += state_.bs_reltuples;
  ginshared.indtuples += state_.bs_numtuples;
  spinOff(ginshared.$m, ginshared.$o + 28);
  // Notify leader
  ConditionVariableSignal(ginshared.workersdonecv);
  tuplesort_end(state_.bs_sortstate);
}

/** Perform work within a launched parallel process. */
export function _gin_parallel_build_main(seg: dsm_segment, toc: shm_toc): void {
  let sharedquery: Ptr = null;
  let ginshared: GinBuildShared = null;
  let sharedsort: Sharedsort = null;
  let heapRel: RelationData = null;
  let indexRel: RelationData = null;
  let heapLockmode: LOCKMODE = 0;
  let indexLockmode: LOCKMODE = 0;
  let walusage: WalUsage = null;
  let bufferusage: BufferUsage = null;
  let sortmem: number = 0;
  // The only possible status flag that can be set to the parallel worker is
  // PROC_IN_SAFE_IC.
  // Set debug_query_string for individual workers first
  sharedquery = shm_toc_lookup(toc, PARALLEL_KEY_QUERY_TEXT, true);
  set_debug_query_string(sharedquery);
  // Report the query string from leader
  pgstat_report_activity(STATE_RUNNING, debug_query_string);
  // Look up gin shared state
  ginshared = GinBuildShared.of(shm_toc_lookup(toc, PARALLEL_KEY_GIN_SHARED, false));
  // Open relations using lock modes known to be obtained by index.c
  if (!ginshared.isconcurrent) {
    heapLockmode = ShareLock;
    indexLockmode = AccessExclusiveLock;
  } else {
    heapLockmode = ShareUpdateExclusiveLock;
    indexLockmode = RowExclusiveLock;
  }
  // Open relations within worker
  heapRel = table_open(ginshared.heaprelid, heapLockmode);
  indexRel = index_open(ginshared.indexrelid, indexLockmode);
  const buildstate = new GinBuildState();
  // initialize the GIN build state
  initGinState(buildstate, indexRel);
  buildstate.indtuples = 0;
  // Initialize counters used to report tuple counts to the leader
  buildstate.bs_numtuples = 0;
  buildstate.bs_reltuples = 0;
  buildstate.buildStats.$zero();
  memset(buildstate.tid, 0, sizeof(ItemPointerData));
  // create a temporary memory context that is used to hold data not yet
  // dumped out to the index
  buildstate.tmpCtx = AllocSetContextCreateInternal(CurrentMemoryContext, $("Gin build temporary context"), 0, 8192, 8388608);
  // create a temporary memory context that is used for calling
  // ginExtractEntries(), and can be reset after each tuple
  buildstate.funcCtx = AllocSetContextCreateInternal(CurrentMemoryContext, $("Gin build temporary context for user-defined function"), 0, 8192, 8388608);
  buildstate.accum.ginstate = buildstate;
  ginInitBA(buildstate.accum);
  // Look up shared state private to tuplesort.c
  sharedsort = Sharedsort.of(shm_toc_lookup(toc, PARALLEL_KEY_TUPLESORT, false));
  tuplesort_attach_shared(sharedsort, seg);
  // Prepare to track buffer usage during parallel execution
  InstrStartParallelQuery();
  // Might as well use reliable figure when doling out maintenance_work_mem
  // (when requested number of workers were not launched, this will be
  // somewhat higher than it is for other workers).
  sortmem = Math.trunc(maintenance_work_mem / ginshared.scantuplesortstates);
  _gin_parallel_scan_and_build(buildstate, ginshared, sharedsort, heapRel, indexRel, sortmem, false);
  // Report WAL/buffer usage during parallel execution
  bufferusage = BufferUsage.of(shm_toc_lookup(toc, PARALLEL_KEY_BUFFER_USAGE, false));
  walusage = WalUsage.of(shm_toc_lookup(toc, PARALLEL_KEY_WAL_USAGE, false));
  InstrEndParallelQuery(BufferUsage.at(bufferusage, ParallelWorkerNumber), WalUsage.at(walusage, ParallelWorkerNumber));
  index_close(indexRel, indexLockmode);
  table_close(heapRel, heapLockmode);
}

// Used to keep track of compressed TID lists when building a GIN tuple.

// linked list pointers

/**
 * _gin_build_tuple
 *   Serialize the state for an index key into a tuple for tuplesort.
 *
 * The tuple has a number of scalar fields (mostly matching the build state),
 * and then a data array that stores the key first, and then the TID list.
 *
 * For by-reference data types, we store the actual data. For by-val types
 * we simply copy the whole Datum, so that we don't have to care about stuff
 * like endianness etc. We could make it a little bit smaller, but it's not
 * worth it - it's a tiny fraction of the data, and we need to MAXALIGN the
 * start of the TID list anyway. So we wouldn't save anything. (This would
 * not be a good idea for the permanent in-index data, since we'd prefer
 * that that not depend on sizeof(Datum). But this is just a transient
 * representation to use while sorting the data.)
 *
 * The TID list is serialized as compressed - it's highly compressible, and
 * we already have ginCompressPostingList for this purpose. The list may be
 * pretty long, so we compress it into multiple segments and then copy all
 * of that into the GIN tuple.
 */
export function _gin_build_tuple(attrnum: OffsetNumber, category: number, key_in: Datum, typlen: number, typbyval: boolean, items: ItemPointerData, nitems: number, len: Arr<number>): GinTuple {
  let $tmp: Ptr;
  const key = [key_in];
  let tuple: GinTuple = null;
  let ptr$: Mem = null, ptr = 0;
  let tuplen: number = 0;
  let keylen: number = 0;
  let ncompressed: number = 0;
  let compresslen: number = 0;
  // Calculate how long is the key value. Only keys with GIN_CAT_NORM_KEY
  // have actual non-empty key. We include varlena headers and \0 bytes for
  // strings, to make it easier to access the data in-line.
  //
  // For byval types we simply copy the whole Datum. We could store just the
  // necessary bytes, but this is simpler to work with and not worth the
  // extra complexity. Moreover we still need to do the MAXALIGN to allow
  // direct access to items pointers.
  //
  // XXX Note that for byval types we store the whole datum, no matter what
  // the typlen value is.
  if (category !== GIN_CAT_NORM_KEY) {
    keylen = 0;
  } else if (typbyval) {
    keylen = 8;
  } else if (typlen > 0) {
    keylen = typlen;
  } else if (typlen === -1) {
    keylen = VARSIZE_ANY(DatumGetPointer(key[0]));
  } else if (typlen === -2) {
    keylen = strlen(DatumGetPointer(key[0])) + 1;
  } else {
    throw elog(21, $c, 2284, '_gin_build_tuple')("unexpected typlen value (%d)", typlen);
  }
  // compress the item pointers
  ncompressed = 0;
  compresslen = 0;
  const segments = new dlist_head();
  dlist_init(segments);
  // generate compressed segments of TID list chunks
  while (ncompressed >>> 0 < nitems) {
    const cnt = [0];
    const seginfo: GinSegmentInfo = new GinSegmentInfo();
    seginfo.seg = ginCompressPostingList(ItemPointerData.at(items, ncompressed), (nitems - (ncompressed >>> 0)) >>> 0 | 0, UINT16_MAX, cnt);
    ncompressed += cnt[0];
    compresslen += 8 /* bytes */ + alignDown(seginfo.seg.nbytes + 1, 2);
    dlist_push_tail(segments, seginfo.node);
  }
  // Determine GIN tuple length with all the data included. Be careful about
  // alignment, to allow direct access to compressed segments (those require
  // only SHORTALIGN).
  tuplen = alignDown(24 /* data */ + keylen + 1, 2) + compresslen;
  len[0] = tuplen;
  // Allocate space for the whole GIN tuple.
  //
  // The palloc0 is needed - writetup_index_gin will write the whole tuple
  // to disk, so we need to make sure the padding bytes are defined
  // (otherwise valgrind would report this).
  tuple = GinTuple.palloc(tuplen);
  tuple.tuplen = tuplen | 0;
  tuple.attrnum = attrnum;
  tuple.category = toInt8(category);
  tuple.keylen = keylen;
  tuple.nitems = nitems | 0;
  // key type info
  tuple.typlen = typlen;
  tuple.typbyval = typbyval;
  // Copy the key and items into the tuple. First the key value, which we
  // can simply copy right at the beginning of the data array.
  if (category === GIN_CAT_NORM_KEY) {
    if (typbyval) {
      putDatum8(tuple.data, key[0], typlen);
    } else if (typlen > 0) {
      // byref, fixed length
      copyAs(tuple.data, "mem", DatumGetPointer(key[0]), "any", typlen);
    } else if (typlen === -1) {
      copyAs(tuple.data, "mem", DatumGetPointer(key[0]), "any", keylen);
    } else if (typlen === -2) {
      copyAs(tuple.data, "mem", DatumGetPointer(key[0]), "any", keylen);
    }
  }
  // finally, copy the TIDs into the array
  ptr$ = memOf($tmp = tuple.$add(alignDown(24 /* data */ + keylen + 1, 2))), ptr = offOf($tmp);
  const iter = new dlist_mutable_iter();
  // copy in the compressed data, and free the segments
  for (iter.end = segments, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    const seginfo: GinSegmentInfo = containerOf(iter.cur, GinSegmentInfo, 0);
    memcpy(ptrTo(ptr$, ptr), seginfo.seg, 8 /* bytes */ + alignDown(seginfo.seg.nbytes + 1, 2));
    ptr += 8 /* bytes */ + alignDown(seginfo.seg.nbytes + 1, 2);
    dlist_delete(seginfo.node);
    pfree(seginfo.seg);
    pfree(seginfo);
  }
  return tuple;
}

/**
 * _gin_parse_tuple_key
 *   Return a Datum representing the key stored in the tuple.
 *
 * Most of the tuple fields are directly accessible, the only thing that
 * needs more care is the key and the TID list.
 *
 * For the key, this returns a regular Datum representing it. It's either the
 * actual key value, or a pointer to the beginning of the data array (which is
 * where the data was copied by _gin_build_tuple).
 */
export function _gin_parse_tuple_key(a: GinTuple): Datum {
  const key: Datum[] = [0];
  if (a.category !== GIN_CAT_NORM_KEY) {
    return 0;
  }
  if (a.typbyval) {
    return getDatum8(a.data, a.typlen);
  }
  return a.data ?? 0;
}

/**
 * _gin_parse_tuple_items
 *   Return a pointer to a palloc'd array of decompressed TID array.
 */
export function _gin_parse_tuple_items(a: GinTuple): ItemPointerData {
  let len: number = 0;
  let ptr: Ptr = null;
  const ndecoded = [0];
  let items: ItemPointerData = null;
  len = a.tuplen - alignDown(24 /* data */ + a.keylen + 1, 2) | 0;
  ptr = a.$add(alignDown(24 /* data */ + a.keylen + 1, 2));
  items = ginPostingListDecodeAllSegments(GinPostingList.of(ptr), len, ndecoded);
  return items;
}

/**
 * _gin_compare_tuples
 *   Compare GIN tuples, used by tuplesort during parallel index build.
 *
 * The scalar fields (attrnum, category) are compared first, the key value is
 * compared last. The comparisons are done using type-specific sort support
 * functions.
 *
 * If the key value matches, we compare the first TID value in the TID list,
 * which means the tuples are merged in an order in which they are most
 * likely to be simply concatenated. (This "first" TID will also allow us
 * to determine a point up to which the list is fully determined and can be
 * written into the index to enforce a memory limit etc.)
 */
export function _gin_compare_tuples(a: GinTuple, b: GinTuple, ssup: SortSupportData): number {
  let r: number = 0;
  let keya: Datum = 0;
  let keyb: Datum = 0;
  if (a.attrnum < b.attrnum) {
    return -1;
  }
  if (a.attrnum > b.attrnum) {
    return 1;
  }
  if (a.category < b.category) {
    return -1;
  }
  if (a.category > b.category) {
    return 1;
  }
  if (a.category === GIN_CAT_NORM_KEY) {
    keya = _gin_parse_tuple_key(a);
    keyb = _gin_parse_tuple_key(b);
    r = ApplySortComparator(keya, false, keyb, false, SortSupportData.at(ssup, a.attrnum - 1));
    // if the key is the same, consider the first TID in the array
    return r !== 0 ? r : ItemPointerCompare(GinTupleGetFirst(a), GinTupleGetFirst(b));
  }
  return ItemPointerCompare(GinTupleGetFirst(a), GinTupleGetFirst(b));
}

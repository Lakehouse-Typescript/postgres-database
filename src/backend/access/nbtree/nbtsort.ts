// nbtsort.c
//   Build a btree from sorted input by loading leaf pages sequentially.
//
// NOTES
//
// We use tuplesort.c to sort the given index tuples into order.
// Then we scan the index tuples in order and build the btree pages
// for each level.  We load source tuples into leaf-level pages.
// Whenever we fill a page at one level, we add a link to it to its
// parent level (starting a new parent level if necessary).  When
// done, we write out each final page on each level, adding it to
// its parent level.  When we have only one page on a level, it must be
// the root -- it can be attached to the btree metapage and we are done.
//
// It is not wise to pack the pages entirely full, since then *any*
// insertion would cause a split (and not only of the leaf page; the need
// for a split would cascade right up the tree).  The steady-state load
// factor for btrees is usually estimated at 70%.  We choose to pack leaf
// pages to the user-controllable fill factor (default 90%) while upper pages
// are always packed to 70%.  This gives us reasonable density (there aren't
// many upper pages if the keys are reasonable-size) without risking a lot of
// cascading splits during early insertions.
//
// We use the bulk smgr loading facility to bypass the buffer cache and
// WAL-log the pages efficiently.
//
// This code isn't concerned about the FSM at all. The caller is responsible
// for initializing that.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/nbtree/nbtsort.c
import { CopyIndexTuple } from '../common/indextuple.ts';
import { index_close, index_open } from '../index/indexam.ts';
import { _bt_dedup_save_htid, _bt_dedup_start_pending, _bt_form_posting } from './nbtdedup.ts';
import { _bt_initmetapage, _bt_pageinit } from './nbtpage.ts';
import { _bt_allequalimage, _bt_check_third_page, _bt_keep_natts_fast, _bt_mkscankey, _bt_truncate } from './nbtutils.ts';
import { table_close, table_open } from '../table/table.ts';
import { table_beginscan_parallel, table_parallelscan_estimate, table_parallelscan_initialize } from '../table/tableam.ts';
import { CreateParallelContext, DestroyParallelContext, InitializeParallelDSM, LaunchParallelWorkers, ParallelWorkerNumber, WaitForParallelWorkersToAttach, WaitForParallelWorkersToFinish } from '../transam/parallel.ts';
import { EnterParallelMode, ExitParallelMode } from '../transam/xact.ts';
import { BuildIndexInfo } from '../../catalog/index.ts';
import { InstrAccumParallelQuery, InstrEndParallelQuery, InstrStartParallelQuery } from '../../executor/instrument.ts';
import { RelationGetNumberOfBlocksInFork } from '../../storage/buffer/bufmgr.ts';
import { shm_toc_allocate, shm_toc_insert, shm_toc_lookup } from '../../storage/ipc/shm_toc.ts';
import { ConditionVariableCancelSleep, ConditionVariableInit, ConditionVariableSignal, ConditionVariableSleep } from '../../storage/lmgr/condition_variable.ts';
import { PageAddItemExtended, PageGetFreeSpace, PageIndexTupleOverwrite } from '../../storage/page/bufpage.ts';
import { ItemPointerCompare } from '../../storage/page/itemptr.ts';
import { smgr_bulk_finish, smgr_bulk_get_buf, smgr_bulk_start_rel, smgr_bulk_write } from '../../storage/smgr/bulk_write.ts';
import { debug_query_string, set_debug_query_string } from '../../tcop/postgres.ts';
import { pgstat_progress_update_multi_param, pgstat_progress_update_param } from '../../utils/activity/backend_progress.ts';
import { pgstat_get_my_query_id, pgstat_report_activity, pgstat_report_query_id } from '../../utils/activity/backend_status.ts';
import { maintenance_work_mem, work_mem } from '../../utils/init/globals.ts';
import { CurrentMemoryContext, add_size, mul_size } from '../../utils/mmgr/mcxt.ts';
import { PrepareSortSupportFromIndexRel } from '../../utils/sort/sortsupport.ts';
import { Sharedsort, tuplesort_attach_shared, tuplesort_end, tuplesort_estimate_shared, tuplesort_initialize_shared, tuplesort_performsort } from '../../utils/sort/tuplesort.ts';
import { tuplesort_begin_index_btree, tuplesort_getindextuple, tuplesort_putindextuplevalues } from '../../utils/sort/tuplesortvariants.ts';
import { GetTransactionSnapshot, RegisterSnapshot, SnapshotAnyData, UnregisterSnapshot } from '../../utils/time/snapmgr.ts';
import { IndexBuildResult } from '../../../include/access/genam.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize, index_getattr } from '../../../include/access/itup.inline.ts';
import { BTDedupStateData, BTOptions, BTP_LEAF, BTP_ROOT, BTPageOpaqueData, BTREE_METAPAGE, BTREE_NONLEAF_FILLFACTOR, PROGRESS_BTREE_PHASE_INDEXBUILD_TABLESCAN, PROGRESS_BTREE_PHASE_LEAF_LOAD, PROGRESS_BTREE_PHASE_PERFORMSORT_1, PROGRESS_BTREE_PHASE_PERFORMSORT_2, P_FIRSTKEY, P_HIKEY, P_NONE, SK_BT_DESC, SK_BT_NULLS_FIRST } from '../../../include/access/nbtree.ts';
import { BTreeTupleGetPostingOffset, BTreeTupleSetDownLink, BTreeTupleSetNAtts } from '../../../include/access/nbtree.inline.ts';
import { ParallelTableScanDescData } from '../../../include/access/relscan.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { SO_NONE } from '../../../include/access/tableam.ts';
import { table_index_build_scan } from '../../../include/access/tableam.inline.ts';
import { PROGRESS_CREATEIDX_SUBPHASE, PROGRESS_CREATEIDX_TUPLES_DONE, PROGRESS_CREATEIDX_TUPLES_TOTAL, PROGRESS_SCAN_BLOCKS_DONE, PROGRESS_SCAN_BLOCKS_TOTAL } from '../../../include/commands/progress.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { BufferUsage, WalUsage } from '../../../include/executor/instrument.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ConditionVariable } from '../../../include/storage/condition_variable.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { AccessExclusiveLock, RowExclusiveLock, ShareLock, ShareUpdateExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { STATE_RUNNING } from '../../../include/utils/backend_status.ts';
import { SNAPSHOT_MVCC } from '../../../include/utils/snapshot.ts';
import { SortSupportData } from '../../../include/utils/sortsupport.ts';
import { ApplySortComparator } from '../../../include/utils/sortsupport.inline.ts';
import { SortCoordinateData, TUPLESORT_NONE } from '../../../include/utils/tuplesort.ts';
import { WAIT_EVENT_PARALLEL_CREATE_INDEX_SCAN } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, alignDown, allocObjs, allocator, asView, elemAt, firstOf, memcpy, refAt, reserve, reserved, setPlain, sizeof } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS, SpinLockInit, spinOff, spinOn } from '../../../runtime/process.ts';
import type { dsm_segment } from '../../storage/ipc/dsm.ts';
import type { shm_toc } from '../../storage/ipc/shm_toc.ts';
import type { BulkWriteState } from '../../storage/smgr/bulk_write.ts';
import type { Tuplesortstate } from '../../utils/sort/tuplesort.ts';
import type { BTScanInsertData } from '../../../include/access/nbtree.ts';
import type { ParallelContext } from '../../../include/access/parallel.ts';
import type { TableScanDescData } from '../../../include/access/relscan.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { PGIOAlignedBlock } from '../../../include/c.ts';
import type { IndexInfo } from '../../../include/nodes/execnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { slock_t } from '../../../include/storage/s_lock.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';

export const PARALLEL_KEY_BTREE_SHARED = 11529215046068469761n;
export const PARALLEL_KEY_TUPLESORT = 11529215046068469762n;
export const PARALLEL_KEY_TUPLESORT_SPOOL2 = 11529215046068469763n;
export const PARALLEL_KEY_QUERY_TEXT = 11529215046068469764n;
export const PARALLEL_KEY_WAL_USAGE = 11529215046068469765n;
export const PARALLEL_KEY_BUFFER_USAGE = 11529215046068469766n;

/**
 * Status record for spooling/sorting phase.  (Note we may have two of
 * these due to the special requirements for uniqueness-checking with
 * dead tuples.)
 */
export class BTSpool extends Struct {
  /** state data for tuplesort.c */
  sortstate: Tuplesortstate = null;
  heap: RelationData = null;
  index: RelationData = null;
  isunique: boolean = false;
  nulls_not_distinct: boolean = false;
  $copy(s: any): void { this.sortstate = s.sortstate; this.heap = s.heap; this.index = s.index; this.isunique = s.isunique; this.nulls_not_distinct = s.nulls_not_distinct; }
  $clear(): void { this.sortstate = null; this.heap = null; this.index = null; this.isunique = false; this.nulls_not_distinct = false; }
  static at(p: BTSpool, i: number): BTSpool { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["sortstate", 0, "ptr", 0], ["heap", 8, "ptr", 0], ["index", 16, "ptr", 0], ["isunique", 24, "bool", 0], ["nulls_not_distinct", 25, "bool", 0]];
}

/**
 * Status for index builds performed in parallel.  This is allocated in a
 * dynamic shared memory segment.  Note that there is a separate tuplesort TOC
 * entry, private to tuplesort.c but allocated by this module on its behalf.
 */
export class BTShared extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get heaprelid(): Oid { return this.$m.getU32(this.$o); }
  set heaprelid(v: Oid) { this.$m.setU32(this.$o, v); }
  get indexrelid(): Oid { return this.$m.getU32(this.$o + 4); }
  set indexrelid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get isunique(): boolean { return this.$m.getBool(this.$o + 8); }
  set isunique(v: boolean) { this.$m.setBool(this.$o + 8, v); }
  get nulls_not_distinct(): boolean { return this.$m.getBool(this.$o + 9); }
  set nulls_not_distinct(v: boolean) { this.$m.setBool(this.$o + 9, v); }
  get isconcurrent(): boolean { return this.$m.getBool(this.$o + 10); }
  set isconcurrent(v: boolean) { this.$m.setBool(this.$o + 10, v); }
  get scantuplesortstates(): number { return this.$m.getI32(this.$o + 12); }
  set scantuplesortstates(v: number) { this.$m.setI32(this.$o + 12, v); }
  get queryid(): bigint { return this.$m.getI64(this.$o + 16); }
  set queryid(v: bigint) { this.$m.setI64(this.$o + 16, v); }
  get workersdonecv(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 24); }
  set workersdonecv(v: ConditionVariable) { this.workersdonecv.$set(v); }
  get mutex(): slock_t { return this.$m.getI32(this.$o + 36); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o + 36, v); }
  get nparticipantsdone(): number { return this.$m.getI32(this.$o + 40); }
  set nparticipantsdone(v: number) { this.$m.setI32(this.$o + 40, v); }
  get reltuples(): number { return this.$m.getF64(this.$o + 48); }
  set reltuples(v: number) { this.$m.setF64(this.$o + 48, v); }
  get havedead(): boolean { return this.$m.getBool(this.$o + 56); }
  set havedead(v: boolean) { this.$m.setBool(this.$o + 56, v); }
  get indtuples(): number { return this.$m.getF64(this.$o + 64); }
  set indtuples(v: number) { this.$m.setF64(this.$o + 64, v); }
  get brokenhotchain(): boolean { return this.$m.getBool(this.$o + 72); }
  set brokenhotchain(v: boolean) { this.$m.setBool(this.$o + 72, v); }
  static of(p: any): BTShared { return p === null || p.constructor === BTShared ? p : p.$m !== undefined ? new BTShared(p.$m, p.$o) : asView(BTShared, p); }
  static at(p: Ptr, i: number): BTShared { return new BTShared(p.$m, p.$o + i * 80); }
  static from(p: Ptr, n: number): BTShared { return new BTShared(p.$m, p.$o + n); }
  static alloc(n: number = 80): BTShared { const o = reserve(n); return new BTShared(reserved, o); }
  static palloc(n: number = 80): BTShared { const o = allocator.take(allocator.current(), n); return new BTShared(reserved, o); }
  static $size = 80;
}

/** Status for leader in parallel index build. */
export class BTLeader extends Struct {
  pcxt: ParallelContext = null;
  nparticipanttuplesorts: number = 0;
  btshared: BTShared = null;
  sharedsort: Sharedsort = null;
  sharedsort2: Sharedsort = null;
  snapshot: SnapshotData = null;
  walusage: WalUsage = null;
  bufferusage: BufferUsage = null;
  $copy(s: any): void { this.pcxt = s.pcxt; this.nparticipanttuplesorts = s.nparticipanttuplesorts; this.btshared = s.btshared; this.sharedsort = s.sharedsort; this.sharedsort2 = s.sharedsort2; this.snapshot = s.snapshot; this.walusage = s.walusage; this.bufferusage = s.bufferusage; }
  $clear(): void { this.pcxt = null; this.nparticipanttuplesorts = 0; this.btshared = null; this.sharedsort = null; this.sharedsort2 = null; this.snapshot = null; this.walusage = null; this.bufferusage = null; }
  static at(p: BTLeader, i: number): BTLeader { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["pcxt", 0, "ptr", 0], ["nparticipanttuplesorts", 8, "i32", 0], ["btshared", 16, "ptr", 0], ["sharedsort", 24, "ptr", 0], ["sharedsort2", 32, "ptr", 0], ["snapshot", 40, "ptr", 0], ["walusage", 48, "ptr", 0], ["bufferusage", 56, "ptr", 0]];
}

/**
 * Working state for btbuild and its callback.
 *
 * When parallel CREATE INDEX is used, there is a BTBuildState for each
 * participant.
 */
export class BTBuildState extends Struct {
  isunique: boolean = false;
  nulls_not_distinct: boolean = false;
  havedead: boolean = false;
  heap: RelationData = null;
  spool: BTSpool = null;
  spool2: BTSpool = null;
  indtuples: number = 0;
  btleader: BTLeader = null;
  $copy(s: any): void { this.isunique = s.isunique; this.nulls_not_distinct = s.nulls_not_distinct; this.havedead = s.havedead; this.heap = s.heap; this.spool = s.spool; this.spool2 = s.spool2; this.indtuples = s.indtuples; this.btleader = s.btleader; }
  $clear(): void { this.isunique = false; this.nulls_not_distinct = false; this.havedead = false; this.heap = null; this.spool = null; this.spool2 = null; this.indtuples = 0; this.btleader = null; }
  static at(p: BTBuildState, i: number): BTBuildState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["isunique", 0, "bool", 0], ["nulls_not_distinct", 1, "bool", 0], ["havedead", 2, "bool", 0], ["heap", 8, "ptr", 0], ["spool", 16, "ptr", 0], ["spool2", 24, "ptr", 0], ["indtuples", 32, "f64", 0], ["btleader", 40, "ptr", 0]];
}

/**
 * Status record for a btree page being built.  We have one of these
 * for each active tree level.
 */
export class BTPageState extends Struct {
  /** workspace for page building */
  btps_buf: PGIOAlignedBlock = null;
  /** block # to write this page at */
  btps_blkno: BlockNumber = 0;
  /** page's strict lower bound pivot tuple */
  btps_lowkey: IndexTupleData = null;
  /** last item offset loaded */
  btps_lastoff: OffsetNumber = 0;
  /** last item's extra posting list space */
  btps_lastextra: number = 0;
  /** tree level (0 = leaf) */
  btps_level: number = 0;
  /** "full" if less than this much free space */
  btps_full: number = 0;
  /** link to parent level, if any */
  btps_next: BTPageState = null;
  $copy(s: any): void { this.btps_buf = s.btps_buf; this.btps_blkno = s.btps_blkno; this.btps_lowkey = s.btps_lowkey; this.btps_lastoff = s.btps_lastoff; this.btps_lastextra = s.btps_lastextra; this.btps_level = s.btps_level; this.btps_full = s.btps_full; this.btps_next = s.btps_next; }
  $clear(): void { this.btps_buf = null; this.btps_blkno = 0; this.btps_lowkey = null; this.btps_lastoff = 0; this.btps_lastextra = 0; this.btps_level = 0; this.btps_full = 0; this.btps_next = null; }
  static at(p: BTPageState, i: number): BTPageState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["btps_buf", 0, "ptr", 0], ["btps_blkno", 8, "u32", 0], ["btps_lowkey", 16, "ptr", 0], ["btps_lastoff", 24, "u16", 0], ["btps_lastextra", 32, "un64", 0], ["btps_level", 40, "u32", 0], ["btps_full", 48, "un64", 0], ["btps_next", 56, "ptr", 0]];
}

/** Overall status record for index writing phase. */
export class BTWriteState extends Struct {
  heap: RelationData = null;
  index: RelationData = null;
  bulkstate: BulkWriteState = null;
  /** generic insertion scankey */
  inskey: BTScanInsertData = null;
  /** # pages allocated */
  btws_pages_alloced: BlockNumber = 0;
  $copy(s: any): void { this.heap = s.heap; this.index = s.index; this.bulkstate = s.bulkstate; this.inskey = s.inskey; this.btws_pages_alloced = s.btws_pages_alloced; }
  $clear(): void { this.heap = null; this.index = null; this.bulkstate = null; this.inskey = null; this.btws_pages_alloced = 0; }
  static at(p: BTWriteState, i: number): BTWriteState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["heap", 0, "ptr", 0], ["index", 8, "ptr", 0], ["bulkstate", 16, "ptr", 0], ["inskey", 24, "ptr", 0], ["btws_pages_alloced", 32, "u32", 0]];
}

/** For error reports. */
const $c = 'nbtsort.c';

// Magic numbers for parallel state sharing

// DISABLE_LEADER_PARTICIPATION disables the leader's participation in
// parallel index builds.  This may be useful as a debugging aid.

// #define DISABLE_LEADER_PARTICIPATION

// Status record for spooling/sorting phase.  (Note we may have two of
// these due to the special requirements for uniqueness-checking with
// dead tuples.)

// state data for tuplesort.c

// Status for index builds performed in parallel.  This is allocated in a
// dynamic shared memory segment.  Note that there is a separate tuplesort TOC
// entry, private to tuplesort.c but allocated by this module on its behalf.

// These fields are not modified during the sort.  They primarily exist
// for the benefit of worker processes that need to create BTSpool state
// corresponding to that used by the leader.

// Query ID, for report in worker processes

// workersdonecv is used to monitor the progress of workers.  All parallel
// participants must indicate that they are done before leader can use
// mutable state that workers maintain during scan (and before leader can
// proceed to tuplesort_performsort()).

// mutex protects all fields before heapdesc.
//
// These fields contain status information of interest to B-Tree index
// builds that must work just the same when an index is built in parallel.

// Mutable state that is maintained by workers, and reported back to
// leader at end of parallel scan.
//
// nparticipantsdone is number of worker processes finished.
//
// reltuples is the total number of input heap tuples.
//
// havedead indicates if RECENTLY_DEAD tuples were encountered during
// build.
//
// indtuples is the total number of tuples that made it into the index.
//
// brokenhotchain indicates if any worker detected a broken HOT chain
// during build.

// ParallelTableScanDescData data follows. Can't directly embed here, as
// implementations of the parallel table scan desc interface might need
// stronger alignment.

// Return pointer to a BTShared's parallel table scan.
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
// btshared is the shared state for entire build.  sharedsort is the
// shared, tuplesort-managed state passed to each process tuplesort.
// sharedsort2 is the corresponding btspool2 shared state, used only when
// building unique indexes.  snapshot is the snapshot used by the scan iff
// an MVCC snapshot is required.

// Working state for btbuild and its callback.
//
// When parallel CREATE INDEX is used, there is a BTBuildState for each
// participant.

// spool2 is needed only when the index is a unique index. Dead tuples are
// put into spool2 instead of spool in order to avoid uniqueness check.

// btleader is only present when a parallel index build is performed, and
// only in the leader process. (Actually, only the leader has a
// BTBuildState.  Workers have their own spool and spool2, though.)

// Status record for a btree page being built.  We have one of these
// for each active tree level.

// workspace for page building

// block # to write this page at

// page's strict lower bound pivot tuple

// last item offset loaded

// last item's extra posting list space

// tree level (0 = leaf)

// "full" if less than this much free space

// link to parent level, if any

// Overall status record for index writing phase.

// generic insertion scankey

// # pages allocated

/** btbuild() -- build a new btree index. */
export function btbuild(heap: RelationData, index: RelationData, indexInfo: IndexInfo): IndexBuildResult {
  let result: IndexBuildResult = null;
  let reltuples: number = 0;
  const buildstate = new BTBuildState();
  // BTREE_BUILD_STATS
  buildstate.isunique = indexInfo.ii_Unique;
  buildstate.nulls_not_distinct = indexInfo.ii_NullsNotDistinct;
  buildstate.havedead = false;
  buildstate.heap = heap;
  buildstate.spool = null;
  buildstate.spool2 = null;
  buildstate.indtuples = 0;
  buildstate.btleader = null;
  // We expect to be called exactly once for any index relation. If that's
  // not the case, big trouble's what we have.
  if (RelationGetNumberOfBlocksInFork(index, MAIN_FORKNUM) !== 0) {
    throw elog(21, $c, 324, 'btbuild')("index \"%s\" already contains data", index.rd_rel.relname.data);
  }
  reltuples = _bt_spools_heapscan(heap, index, buildstate, indexInfo);
  // Finish the build by (1) completing the sort of the spool file, (2)
  // inserting the sorted tuples into btree pages and (3) building the upper
  // levels.  Finally, it may also be necessary to end use of parallelism.
  _bt_leafbuild(buildstate.spool, buildstate.spool2);
  _bt_spooldestroy(buildstate.spool);
  if (buildstate.spool2) {
    _bt_spooldestroy(buildstate.spool2);
  }
  if (buildstate.btleader) {
    _bt_end_parallel(buildstate.btleader);
  }
  result = new IndexBuildResult();
  result.heap_tuples = reltuples;
  result.index_tuples = buildstate.indtuples;
  // BTREE_BUILD_STATS
  return result;
}

/**
 * Create and initialize one or two spool structures, and save them in caller's
 * buildstate argument.  May also fill-in fields within indexInfo used by index
 * builds.
 *
 * Scans the heap, possibly in parallel, filling spools with IndexTuples.  This
 * routine encapsulates all aspects of managing parallelism.  Caller need only
 * call _bt_end_parallel() in parallel case after it is done with spool/spool2.
 *
 * Returns the total number of heap tuples scanned.
 */
export function _bt_spools_heapscan(heap: RelationData, index: RelationData, buildstate: BTBuildState, indexInfo: IndexInfo): number {
  const btspool: BTSpool = new BTSpool();
  let coordinate: SortCoordinateData = null;
  let reltuples: number = 0;
  // We size the sort area as maintenance_work_mem rather than work_mem to
  // speed index creation.  This should be OK since a single backend can't
  // run multiple index creations in parallel (see also: notes on
  // parallelism and maintenance_work_mem below).
  btspool.heap = heap;
  btspool.index = index;
  btspool.isunique = indexInfo.ii_Unique;
  btspool.nulls_not_distinct = indexInfo.ii_NullsNotDistinct;
  // Save as primary spool
  buildstate.spool = btspool;
  // Report table scan phase started
  pgstat_progress_update_param(PROGRESS_CREATEIDX_SUBPHASE, 2n);
  // Attempt to launch parallel worker scan when required
  if (indexInfo.ii_ParallelWorkers > 0) {
    _bt_begin_parallel(buildstate, indexInfo.ii_Concurrent, indexInfo.ii_ParallelWorkers);
  }
  // If parallel build requested and at least one worker process was
  // successfully launched, set up coordination state
  if (buildstate.btleader) {
    coordinate = new SortCoordinateData();
    coordinate.isWorker = false;
    coordinate.nParticipants = buildstate.btleader.nparticipanttuplesorts;
    coordinate.sharedsort = buildstate.btleader.sharedsort;
  }
  // Begin serial/leader tuplesort.
  //
  // In cases where parallelism is involved, the leader receives the same
  // share of maintenance_work_mem as a serial sort (it is generally treated
  // in the same way as a serial sort once we return).  Parallel worker
  // Tuplesortstates will have received only a fraction of
  // maintenance_work_mem, though.
  //
  // We rely on the lifetime of the Leader Tuplesortstate almost not
  // overlapping with any worker Tuplesortstate's lifetime.  There may be
  // some small overlap, but that's okay because we rely on leader
  // Tuplesortstate only allocating a small, fixed amount of memory here.
  // When its tuplesort_performsort() is called (by our caller), and
  // significant amounts of memory are likely to be used, all workers must
  // have already freed almost all memory held by their Tuplesortstates
  // (they are about to go away completely, too).  The overall effect is
  // that maintenance_work_mem always represents an absolute high watermark
  // on the amount of memory used by a CREATE INDEX operation, regardless of
  // the use of parallelism or any other factor.
  buildstate.spool.sortstate = tuplesort_begin_index_btree(heap, index, buildstate.isunique, buildstate.nulls_not_distinct, maintenance_work_mem, coordinate, TUPLESORT_NONE);
  // If building a unique index, put dead tuples in a second spool to keep
  // them out of the uniqueness check.  We expect that the second spool (for
  // dead tuples) won't get very full, so we give it only work_mem.
  if (indexInfo.ii_Unique) {
    const btspool2: BTSpool = new BTSpool();
    let coordinate2: SortCoordinateData = null;
    // Initialize secondary spool
    btspool2.heap = heap;
    btspool2.index = index;
    btspool2.isunique = false;
    // Save as secondary spool
    buildstate.spool2 = btspool2;
    if (buildstate.btleader) {
      // Set up non-private state that is passed to
      // tuplesort_begin_index_btree() about the basic high level
      // coordination of a parallel sort.
      coordinate2 = new SortCoordinateData();
      coordinate2.isWorker = false;
      coordinate2.nParticipants = buildstate.btleader.nparticipanttuplesorts;
      coordinate2.sharedsort = buildstate.btleader.sharedsort2;
    }
    // We expect that the second one (for dead tuples) won't get very
    // full, so we give it only work_mem
    buildstate.spool2.sortstate = tuplesort_begin_index_btree(heap, index, false, false, work_mem, coordinate2, TUPLESORT_NONE);
  }
  // Fill spool using either serial or parallel heap scan
  if (buildstate.btleader === null) {
    reltuples = table_index_build_scan(heap, index, indexInfo, true, true, _bt_build_callback, buildstate, null);
  } else {
    reltuples = _bt_parallel_heapscan(buildstate, indexInfo.ii_BrokenHotChain$);
  }
  {
    // Set the progress target for the next phase.  Reset the block number
    // values set by table_index_build_scan
    const progress_vals = new BigInt64Array([BigInt(Math.trunc(buildstate.indtuples)), 0n, 0n]);
    const progress_index = new Int32Array([PROGRESS_CREATEIDX_TUPLES_TOTAL, PROGRESS_SCAN_BLOCKS_TOTAL, PROGRESS_SCAN_BLOCKS_DONE]);
    pgstat_progress_update_multi_param(3, progress_index, progress_vals);
  }
  // okay, all heap tuples are spooled
  if (buildstate.spool2 !== null && !buildstate.havedead) {
    // spool2 turns out to be unnecessary
    _bt_spooldestroy(buildstate.spool2);
    buildstate.spool2 = null;
  }
  return reltuples;
}

/** clean up a spool structure and its substructures. */
export function _bt_spooldestroy(btspool: BTSpool): void {
  tuplesort_end(btspool.sortstate);
  pfree(btspool);
}

/** spool an index entry into the sort file. */
export function _bt_spool(btspool: BTSpool, self: ItemPointerData, values: Arr<Datum>, isnull: Arr<boolean>): void {
  tuplesort_putindextuplevalues(btspool.sortstate, btspool.index, self, values, isnull);
}

/**
 * given a spool loaded by successive calls to _bt_spool,
 * create an entire btree.
 */
export function _bt_leafbuild(btspool: BTSpool, btspool2: BTSpool): void {
  // BTREE_BUILD_STATS
  // Execute the sort
  pgstat_progress_update_param(PROGRESS_CREATEIDX_SUBPHASE, 3n);
  tuplesort_performsort(btspool.sortstate);
  if (btspool2) {
    pgstat_progress_update_param(PROGRESS_CREATEIDX_SUBPHASE, 4n);
    tuplesort_performsort(btspool2.sortstate);
  }
  const wstate = new BTWriteState();
  wstate.heap = btspool.heap;
  wstate.index = btspool.index;
  wstate.inskey = _bt_mkscankey(wstate.index, null);
  // _bt_mkscankey() won't set allequalimage without metapage
  wstate.inskey.allequalimage = _bt_allequalimage(wstate.index, true);
  // reserve the metapage
  wstate.btws_pages_alloced = BTREE_METAPAGE + 1;
  pgstat_progress_update_param(PROGRESS_CREATEIDX_SUBPHASE, 5n);
  _bt_load(wstate, btspool, btspool2);
}

/** Per-tuple callback for table_index_build_scan */
export function _bt_build_callback(index: RelationData, tid: ItemPointerData, values: Arr<Datum>, isnull: Arr<boolean>, tupleIsAlive: boolean, state_: any): void {
  const buildstate: BTBuildState = state_;
  // insert the index tuple into the appropriate spool file for subsequent
  // processing
  if (tupleIsAlive || buildstate.spool2 === null) {
    _bt_spool(buildstate.spool, tid, values, isnull);
  } else {
    // dead tuples are put into spool2
    buildstate.havedead = true;
    _bt_spool(buildstate.spool2, tid, values, isnull);
  }
  buildstate.indtuples += 1;
}

/** allocate workspace for a new, clean btree page, not linked to any siblings. */
export function _bt_blnewpage(wstate: BTWriteState, level: number): PGIOAlignedBlock {
  let buf: PGIOAlignedBlock = null;
  let page: Ptr = null;
  let opaque: BTPageOpaqueData = null;
  buf = smgr_bulk_get_buf(wstate.bulkstate);
  page = buf;
  // Zero the page and set up standard page header info
  _bt_pageinit(page, BLCKSZ);
  // Initialize BT opaque state
  opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  opaque.btpo_prev = opaque.btpo_next = P_NONE;
  opaque.btpo_level = level;
  opaque.btpo_flags = (level > 0 ? 0 : BTP_LEAF) & 0xffff;
  opaque.btpo_cycleid = 0;
  // Make the P_HIKEY line pointer appear allocated
  PageHeaderData.of(page).pd_lower = PageHeaderData.of(page).pd_lower + ItemIdData.$size & 0xffff;
  return buf;
}

/** emit a completed btree page, and release the working storage. */
export function _bt_blwritepage(wstate: BTWriteState, buf: PGIOAlignedBlock, blkno: BlockNumber): void {
  smgr_bulk_write(wstate.bulkstate, blkno, buf, true);
  // smgr_bulk_write took ownership of 'buf'
}

/**
 * allocate and initialize a new BTPageState.  the returned structure
 * is suitable for immediate use by _bt_buildadd.
 */
export function _bt_pagestate(wstate: BTWriteState, level: number): BTPageState {
  const state_: BTPageState = new BTPageState();
  // create initial page for level
  state_.btps_buf = _bt_blnewpage(wstate, level);
  // and assign it a page position
  state_.btps_blkno = wstate.btws_pages_alloced++;
  state_.btps_lowkey = null;
  // initialize lastoff so first item goes into P_FIRSTKEY
  state_.btps_lastoff = P_HIKEY;
  state_.btps_lastextra = 0;
  state_.btps_level = level;
  // set "full" threshold based on level.  See notes at head of file.
  if (level > 0) {
    state_.btps_full = 2457;
  } else {
    state_.btps_full = Math.trunc(8192 * (100 - (wstate.index.rd_options ? BTOptions.of(wstate.index.rd_options).fillfactor : 90)) / 100);
  }
  // no parent level, yet
  state_.btps_next = null;
  return state_;
}

/**
 * Slide the array of ItemIds from the page back one slot (from P_FIRSTKEY to
 * P_HIKEY, overwriting P_HIKEY).
 *
 * _bt_blnewpage() makes the P_HIKEY line pointer appear allocated, but the
 * rightmost page on its level is not supposed to get a high key.  Now that
 * it's clear that this page is a rightmost page, remove the unneeded empty
 * P_HIKEY line pointer space.
 */
export function _bt_slideleft(rightmostpage: Ptr): void {
  let off: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let previi: ItemIdData = null;
  maxoff = PageGetMaxOffsetNumber(rightmostpage);
  previi = PageGetItemId(rightmostpage, P_HIKEY);
  for (off = P_FIRSTKEY; off <= maxoff; off = 1 + off & 0xffff) {
    const thisii: ItemIdData = PageGetItemId(rightmostpage, off);
    setPlain(previi, thisii, 4);
    previi = thisii;
  }
  PageHeaderData.of(rightmostpage).pd_lower = PageHeaderData.of(rightmostpage).pd_lower - ItemIdData.$size & 0xffff;
}

/**
 * Add an item to a page being built.
 *
 * This is very similar to nbtinsert.c's _bt_pgaddtup(), but this variant
 * raises an error directly.
 *
 * Note that our nbtsort.c caller does not know yet if the page will be
 * rightmost.  Offset P_FIRSTKEY is always assumed to be the first data key by
 * caller.  Page that turns out to be the rightmost on its level is fixed by
 * calling _bt_slideleft().
 */
export function _bt_sortaddtup(page: Ptr, itemsize: number, itup: IndexTupleData, itup_off: OffsetNumber, newfirstdataitem: boolean): void {
  if (newfirstdataitem) {
    let trunctuple = IndexTupleData.alloc();
    setPlain(trunctuple, itup, 8);
    trunctuple.t_info = sizeof(IndexTupleData);
    BTreeTupleSetNAtts(trunctuple, 0, false);
    itup = trunctuple;
    itemsize = sizeof(IndexTupleData);
  }
  if (PageAddItemExtended(page, itup, itemsize, itup_off, 0) === InvalidOffsetNumber) {
    throw elog(21, $c, 738, '_bt_sortaddtup')("failed to add item to the index page");
  }
}

/**
 * Add an item to a disk page from the sort output (or add a posting list
 * item formed from the sort output).
 *
 * We must be careful to observe the page layout conventions of nbtsearch.c:
 * - rightmost pages start data items at P_HIKEY instead of at P_FIRSTKEY.
 * - on non-leaf pages, the key portion of the first item need not be
 *  stored, we should store only the link.
 *
 * A leaf page being built looks like:
 *
 * +----------------+---------------------------------+
 * | PageHeaderData | linp0 linp1 linp2 ...           |
 * +-----------+----+---------------------------------+
 * | ... linpN |                    |
 * +-----------+--------------------------------------+
 * |   ^ last                      |
 * |                          |
 * +-------------+------------------------------------+
 * |       | itemN ...                          |
 * +-------------+------------------+-----------------+
 * |      ... item3 item2 item1 | "special space" |
 * +--------------------------------+-----------------+
 *
 * Contrast this with the diagram in bufpage.h; note the mismatch
 * between linps and items.  This is because we reserve linp0 as a
 * placeholder for the pointer to the "high key" item; when we have
 * filled up the page, we will set linp0 to point to itemN and clear
 * linpN.  On the other hand, if we find this is the last (rightmost)
 * page, we leave the items alone and slide the linp array over.  If
 * the high key is to be truncated, offset 1 is deleted, and we insert
 * the truncated high key at offset 1.
 *
 * 'last' pointer indicates the last offset added to the page.
 *
 * 'truncextra' is the size of the posting list in itup, if any.  This
 * information is stashed for the next call here, when we may benefit
 * from considering the impact of truncating away the posting list on
 * the page before deciding to finish the page off.  Posting lists are
 * often relatively large, so it is worth going to the trouble of
 * accounting for the saving from truncating away the posting list of
 * the tuple that becomes the high key (that may be the only way to
 * get close to target free space on the page).  Note that this is
 * only used for the soft fillfactor-wise limit, not the critical hard
 * limit.
 */
export function _bt_buildadd(wstate: BTWriteState, state_: BTPageState, itup: IndexTupleData, truncextra: number): void {
  let nbuf: PGIOAlignedBlock = null;
  let npage: Ptr = null;
  let nblkno: BlockNumber = 0;
  let last_off: OffsetNumber = 0;
  let last_truncextra: number = 0;
  let pgspc: number = 0;
  let itupsz: number = 0;
  let isleaf: boolean = false;
  // This is a handy place to check for cancel interrupts during the btree
  // load phase of index creation.
  CHECK_FOR_INTERRUPTS();
  nbuf = state_.btps_buf;
  npage = nbuf;
  nblkno = state_.btps_blkno;
  last_off = state_.btps_lastoff;
  last_truncextra = state_.btps_lastextra;
  state_.btps_lastextra = truncextra;
  pgspc = PageGetFreeSpace(npage);
  itupsz = IndexTupleSize(itup);
  itupsz = alignDown(itupsz + 7, 8);
  // Leaf case has slightly different rules due to suffix truncation
  isleaf = state_.btps_level === 0;
  // Check whether the new item can fit on a btree page on current level at
  // all.
  //
  // Every newly built index will treat heap TID as part of the keyspace,
  // which imposes the requirement that new high keys must occasionally have
  // a heap TID appended within _bt_truncate().  That may leave a new pivot
  // tuple one or two MAXALIGN() quantums larger than the original
  // firstright tuple it's derived from.  v4 deals with the problem by
  // decreasing the limit on the size of tuples inserted on the leaf level
  // by the same small amount.  Enforce the new v4+ limit on the leaf level,
  // and the old limit on internal levels, since pivot tuples may need to
  // make use of the reserved space.  This should never fail on internal
  // pages.
  if (itupsz > 2704) {
    _bt_check_third_page(wstate.index, wstate.heap, isleaf, npage, itup);
  }
  // Check to see if current page will fit new item, with space left over to
  // append a heap TID during suffix truncation when page is a leaf page.
  //
  // It is guaranteed that we can fit at least 2 non-pivot tuples plus a
  // high key with heap TID when finishing off a leaf page, since we rely on
  // _bt_check_third_page() rejecting oversized non-pivot tuples.  On
  // internal pages we can always fit 3 pivot tuples with larger internal
  // page tuple limit (includes page high key).
  //
  // Most of the time, a page is only "full" in the sense that the soft
  // fillfactor-wise limit has been exceeded.  However, we must always leave
  // at least two items plus a high key on each page before starting a new
  // page.  Disregard fillfactor and insert on "full" current page if we
  // don't have the minimum number of items yet.  (Note that we deliberately
  // assume that suffix truncation neither enlarges nor shrinks new high key
  // when applying soft limit, except when last tuple has a posting list.)
  if (pgspc < itupsz + (isleaf ? 8 : 0) || pgspc + last_truncextra < state_.btps_full && last_off > P_FIRSTKEY) {
    // Finish off the page and write it out.
    const obuf: PGIOAlignedBlock = nbuf;
    const opage: Ptr = npage;
    const oblkno: BlockNumber = nblkno;
    let ii: ItemIdData = null;
    let hii: ItemIdData = null;
    let oitup: IndexTupleData = null;
    // Create new page of same level
    nbuf = _bt_blnewpage(wstate, state_.btps_level);
    npage = nbuf;
    // and assign it a page position
    nblkno = wstate.btws_pages_alloced++;
    // We copy the last item on the page into the new page, and then
    // rearrange the old page so that the 'last item' becomes its high key
    // rather than a true data item.  There had better be at least two
    // items on the page already, else the page would be empty of useful
    // data.
    ii = PageGetItemId(opage, last_off);
    oitup = IndexTupleData.of(PageGetItem(opage, ii));
    _bt_sortaddtup(npage, ii.lp_len, oitup, P_FIRSTKEY, !isleaf);
    // Move 'last' into the high key position on opage.  _bt_blnewpage()
    // allocated empty space for a line pointer when opage was first
    // created, so this is a matter of rearranging already-allocated space
    // on page, and initializing high key line pointer. (Actually, leaf
    // pages must also swap oitup with a truncated version of oitup, which
    // is sometimes larger than oitup, though never by more than the space
    // needed to append a heap TID.)
    hii = PageGetItemId(opage, P_HIKEY);
    setPlain(hii, ii, 4);
    ii.lp_flags = 0, ii.lp_off = 0, ii.lp_len = 0; // redundant
    PageHeaderData.of(opage).pd_lower = PageHeaderData.of(opage).pd_lower - ItemIdData.$size & 0xffff;
    if (isleaf) {
      let lastleft: IndexTupleData = null;
      let truncated: IndexTupleData = null;
      // Truncate away any unneeded attributes from high key on leaf
      // level.  This is only done at the leaf level because downlinks
      // in internal pages are either negative infinity items, or get
      // their contents from copying from one level down.  See also:
      // _bt_split().
      //
      // We don't try to bias our choice of split point to make it more
      // likely that _bt_truncate() can truncate away more attributes,
      // whereas the split point used within _bt_split() is chosen much
      // more delicately.  Even still, the lastleft and firstright
      // tuples passed to _bt_truncate() here are at least not fully
      // equal to each other when deduplication is used, unless there is
      // a large group of duplicates (also, unique index builds usually
      // have few or no spool2 duplicates).  When the split point is
      // between two unequal tuples, _bt_truncate() will avoid including
      // a heap TID in the new high key, which is the most important
      // benefit of suffix truncation.
      //
      // Overwrite the old item with new truncated high key directly.
      // oitup is already located at the physical beginning of tuple
      // space, so this should directly reuse the existing tuple space.
      ii = PageGetItemId(opage, -1 + last_off & 0xffff);
      lastleft = IndexTupleData.of(PageGetItem(opage, ii));
      truncated = _bt_truncate(wstate.index, lastleft, oitup, wstate.inskey);
      if (!PageIndexTupleOverwrite(opage, P_HIKEY, truncated, IndexTupleSize(truncated))) {
        throw elog(21, $c, 940, '_bt_buildadd')("failed to add high key to the index page");
      }
      pfree(truncated);
      // oitup should continue to point to the page's high key
      hii = PageGetItemId(opage, P_HIKEY);
      oitup = IndexTupleData.of(PageGetItem(opage, hii));
    }
    // Link the old page into its parent, using its low key.  If we don't
    // have a parent, we have to create one; this adds a new btree level.
    if (state_.btps_next === null) {
      state_.btps_next = _bt_pagestate(wstate, (state_.btps_level + 1) >>> 0);
    }
    BTreeTupleSetDownLink(state_.btps_lowkey, oblkno);
    _bt_buildadd(wstate, state_.btps_next, state_.btps_lowkey, 0);
    pfree(state_.btps_lowkey);
    // Save a copy of the high key from the old page.  It is also the low
    // key for the new page.
    state_.btps_lowkey = CopyIndexTuple(oitup);
    {
      // Set the sibling links for both pages.
      const oopaque: BTPageOpaqueData = BTPageOpaqueData.of((PageValidateSpecialPointer(opage), opage.$add(PageHeaderData.of(opage).pd_special)));
      const nopaque: BTPageOpaqueData = BTPageOpaqueData.of((PageValidateSpecialPointer(npage), npage.$add(PageHeaderData.of(npage).pd_special)));
      oopaque.btpo_next = nblkno;
      nopaque.btpo_prev = oblkno;
      nopaque.btpo_next = P_NONE; // redundant
    }
    // Write out the old page. _bt_blwritepage takes ownership of the
    // 'opage' buffer.
    _bt_blwritepage(wstate, obuf, oblkno);
    // Reset last_off to point to new page
    last_off = P_FIRSTKEY;
  }
  // By here, either original page is still the current page, or a new page
  // was created that became the current page.  Either way, the current page
  // definitely has space for new item.
  //
  // If the new item is the first for its page, it must also be the first
  // item on its entire level.  On later same-level pages, a low key for a
  // page will be copied from the prior page in the code above.  Generate a
  // minus infinity low key here instead.
  if (last_off === P_HIKEY) {
    state_.btps_lowkey = IndexTupleData.palloc();
    state_.btps_lowkey.t_info = sizeof(IndexTupleData);
    BTreeTupleSetNAtts(state_.btps_lowkey, 0, false);
  }
  // Add the new item into the current page.
  last_off = 1 + last_off & 0xffff;
  _bt_sortaddtup(npage, itupsz, itup, last_off, !isleaf && last_off === P_FIRSTKEY);
  state_.btps_buf = nbuf;
  state_.btps_blkno = nblkno;
  state_.btps_lastoff = last_off;
}

/**
 * Finalize pending posting list tuple, and add it to the index.  Final tuple
 * is based on saved base tuple, and saved list of heap TIDs.
 *
 * This is almost like _bt_dedup_finish_pending(), but it adds a new tuple
 * using _bt_buildadd().
 */
export function _bt_sort_dedup_finish_pending(wstate: BTWriteState, state_: BTPageState, dstate: BTDedupStateData): void {
  if (dstate.nitems === 1) {
    _bt_buildadd(wstate, state_, dstate.base, 0);
  } else {
    let postingtuple: IndexTupleData = null;
    let truncextra: number = 0;
    // form a tuple with a posting list
    postingtuple = _bt_form_posting(dstate.base, dstate.htids, dstate.nhtids);
    // Calculate posting list overhead
    truncextra = IndexTupleSize(postingtuple) - BTreeTupleGetPostingOffset(postingtuple);
    _bt_buildadd(wstate, state_, postingtuple, truncextra);
    pfree(postingtuple);
  }
  dstate.nmaxitems = 0;
  dstate.nhtids = 0;
  dstate.nitems = 0;
  dstate.phystupsize = 0;
}

/** Finish writing out the completed btree. */
export function _bt_uppershutdown(wstate: BTWriteState, state_: BTPageState): void {
  let s: BTPageState = null;
  let rootblkno: BlockNumber = P_NONE;
  let rootlevel: number = 0;
  let metabuf: PGIOAlignedBlock = null;
  // Each iteration of this loop completes one more level of the tree.
  for (s = state_; s !== null; s = s.btps_next) {
    let blkno: BlockNumber = 0;
    let opaque: BTPageOpaqueData = null;
    blkno = s.btps_blkno;
    opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(s.btps_buf), s.btps_buf.$add(PageHeaderData.of(s.btps_buf).pd_special)));
    // We have to link the last page on this level to somewhere.
    //
    // If we're at the top, it's the root, so attach it to the metapage.
    // Otherwise, add an entry for it to its parent using its low key.
    // This may cause the last page of the parent level to split, but
    // that's not a problem -- we haven't gotten to it yet.
    if (s.btps_next === null) {
      opaque.btpo_flags |= BTP_ROOT;
      rootblkno = blkno;
      rootlevel = s.btps_level;
    } else {
      BTreeTupleSetDownLink(s.btps_lowkey, blkno);
      _bt_buildadd(wstate, s.btps_next, s.btps_lowkey, 0);
      pfree(s.btps_lowkey);
      s.btps_lowkey = null;
    }
    // This is the rightmost page, so the ItemId array needs to be slid
    // back one slot.  Then we can dump out the page.
    _bt_slideleft(s.btps_buf);
    _bt_blwritepage(wstate, s.btps_buf, s.btps_blkno);
    s.btps_buf = null; // writepage took ownership of the buffer
  }
  // As the last step in the process, construct the metapage and make it
  // point to the new root (unless we had no data at all, in which case it's
  // set to point to "P_NONE").  This changes the index to the "valid" state
  // by filling in a valid magic number in the metapage.
  metabuf = smgr_bulk_get_buf(wstate.bulkstate);
  _bt_initmetapage(metabuf, rootblkno, rootlevel, wstate.inskey.allequalimage);
  _bt_blwritepage(wstate, metabuf, BTREE_METAPAGE);
}

/**
 * Read tuples in correct sort order from tuplesort, and load them into
 * btree leaves.
 */
export function _bt_load(wstate: BTWriteState, btspool: BTSpool, btspool2: BTSpool): void {
  let state_: BTPageState = null;
  const merge: boolean = btspool2 !== null;
  let itup: IndexTupleData = null;
  let itup2: IndexTupleData = null;
  let load1: boolean = false;
  const tupdes: TupleDescData = wstate.index.rd_att;
  let i: number = 0;
  const keysz: number = wstate.index.rd_index.indnkeyatts;
  let sortKeys: SortSupportData = null;
  let tuples_done: bigint = 0n;
  let deduplicate: boolean = false;
  wstate.bulkstate = smgr_bulk_start_rel(wstate.index, MAIN_FORKNUM);
  deduplicate = wstate.inskey.allequalimage && !btspool.isunique && (wstate.index.rd_options ? +BTOptions.of(wstate.index.rd_options).deduplicate_items : 1) !== 0;
  if (merge) {
    // Another BTSpool for dead tuples exists. Now we have to merge
    // btspool and btspool2.
    // the preparation of merge
    itup = tuplesort_getindextuple(btspool.sortstate, true);
    itup2 = tuplesort_getindextuple(btspool2.sortstate, true);
    // Prepare SortSupport data for each column
    sortKeys = allocObjs(SortSupportData, keysz);
    for (i = 0; i < keysz; i++) {
      const sortKey: SortSupportData = SortSupportData.at(sortKeys, i);
      const scanKey: ScanKeyData = ScanKeyData.at(firstOf(wstate.inskey.scankeys), i);
      let reverse: boolean = false;
      sortKey.ssup_cxt = CurrentMemoryContext;
      sortKey.ssup_collation = scanKey.sk_collation;
      sortKey.ssup_nulls_first = (scanKey.sk_flags & SK_BT_NULLS_FIRST) !== 0;
      sortKey.ssup_attno = scanKey.sk_attno;
      // Abbreviation is not supported here
      sortKey.abbreviate = false;
      reverse = (scanKey.sk_flags & SK_BT_DESC) !== 0;
      PrepareSortSupportFromIndexRel(wstate.index, reverse, sortKey);
    }
    for (;;) {
      load1 = true; // load BTSpool next ?
      if (itup2 === null) {
        if (itup === null) {
          break;
        }
      } else if (itup !== null) {
        let compare: number = 0;
        for (i = 1; i <= keysz; i++) {
          let entry: SortSupportData = null;
          let attrDatum1: Datum = 0;
          let attrDatum2: Datum = 0;
          const isNull1 = [false];
          const isNull2 = [false];
          entry = SortSupportData.at(SortSupportData.at(sortKeys, i), -1);
          attrDatum1 = index_getattr(itup, i, tupdes, isNull1);
          attrDatum2 = index_getattr(itup2, i, tupdes, isNull2);
          compare = ApplySortComparator(attrDatum1, isNull1[0], attrDatum2, isNull2[0], entry);
          if (compare > 0) {
            load1 = false;
            break;
          } else if (compare < 0) {
            break;
          }
        }
        // If key values are equal, we sort on ItemPointer.  This is
        // required for btree indexes, since heap TID is treated as an
        // implicit last key attribute in order to ensure that all
        // keys in the index are physically unique.
        if (compare === 0) {
          compare = ItemPointerCompare(itup, itup2);
          if (compare > 0) {
            load1 = false;
          }
        }
      } else {
        load1 = false;
      }
      // When we see first tuple, create first index page
      if (state_ === null) {
        state_ = _bt_pagestate(wstate, 0);
      }
      if (load1) {
        _bt_buildadd(wstate, state_, itup, 0);
        itup = tuplesort_getindextuple(btspool.sortstate, true);
      } else {
        _bt_buildadd(wstate, state_, itup2, 0);
        itup2 = tuplesort_getindextuple(btspool2.sortstate, true);
      }
      // Report progress
      pgstat_progress_update_param(PROGRESS_CREATEIDX_TUPLES_DONE, ++tuples_done);
    }
    pfree(sortKeys);
  } else if (deduplicate) {
    // merge is unnecessary, deduplicate into posting lists
    let dstate: BTDedupStateData = null;
    dstate = new BTDedupStateData();
    dstate.deduplicate = true; // unused
    dstate.nmaxitems = 0; // unused
    dstate.maxpostingsize = 0; // set later
    // Metadata about base tuple of current pending posting list
    dstate.base = null;
    dstate.baseoff = InvalidOffsetNumber; // unused
    dstate.basetupsize = 0;
    // Metadata about current pending posting list TIDs
    dstate.htids = null;
    dstate.nhtids = 0;
    dstate.nitems = 0;
    dstate.phystupsize = 0; // unused
    dstate.nintervals = 0; // unused
    while ((itup = tuplesort_getindextuple(btspool.sortstate, true)) !== null) {
      // When we see first tuple, create first index page
      if (state_ === null) {
        state_ = _bt_pagestate(wstate, 0);
        // Limit size of posting list tuples to 1/10 space we want to
        // leave behind on the page, plus space for final item's line
        // pointer.  This is equal to the space that we'd like to
        // leave behind on each leaf page when fillfactor is 90,
        // allowing us to get close to fillfactor% space utilization
        // when there happen to be a great many duplicates.  (This
        // makes higher leaf fillfactor settings ineffective when
        // building indexes that have many duplicates, but packing
        // leaf pages full with few very large tuples doesn't seem
        // like a useful goal.)
        dstate.maxpostingsize = 812;
        dstate.htids = ItemPointerData.palloc(dstate.maxpostingsize);
        // start new pending posting list with itup copy
        _bt_dedup_start_pending(dstate, CopyIndexTuple(itup), InvalidOffsetNumber);
      } else if (_bt_keep_natts_fast(wstate.index, dstate.base, itup) > keysz && _bt_dedup_save_htid(dstate, itup)) {
        // Tuple is equal to base tuple of pending posting list.  Heap
        // TID from itup has been saved in state.
      } else {
        // Tuple is not equal to pending posting list tuple, or
        // _bt_dedup_save_htid() opted to not merge current item into
        // pending posting list.
        _bt_sort_dedup_finish_pending(wstate, state_, dstate);
        pfree(dstate.base);
        // start new pending posting list with itup copy
        _bt_dedup_start_pending(dstate, CopyIndexTuple(itup), InvalidOffsetNumber);
      }
      // Report progress
      pgstat_progress_update_param(PROGRESS_CREATEIDX_TUPLES_DONE, ++tuples_done);
    }
    if (state_) {
      // Handle the last item (there must be a last item when the
      // tuplesort returned one or more tuples)
      _bt_sort_dedup_finish_pending(wstate, state_, dstate);
      pfree(dstate.base);
      pfree(dstate.htids);
    }
    pfree(dstate);
  } else {
    // merging and deduplication are both unnecessary
    while ((itup = tuplesort_getindextuple(btspool.sortstate, true)) !== null) {
      // When we see first tuple, create first index page
      if (state_ === null) {
        state_ = _bt_pagestate(wstate, 0);
      }
      _bt_buildadd(wstate, state_, itup, 0);
      // Report progress
      pgstat_progress_update_param(PROGRESS_CREATEIDX_TUPLES_DONE, ++tuples_done);
    }
  }
  // Close down final pages and write the metapage
  _bt_uppershutdown(wstate, state_);
  smgr_bulk_finish(wstate.bulkstate);
}

/**
 * Create parallel context, and launch workers for leader.
 *
 * buildstate argument should be initialized (with the exception of the
 * tuplesort state in spools, which may later be created based on shared
 * state initially set up here).
 *
 * isconcurrent indicates if operation is CREATE INDEX CONCURRENTLY.
 *
 * request is the target number of parallel worker processes to launch.
 *
 * Sets buildstate's BTLeader, which caller must use to shut down parallel
 * mode by passing it to _bt_end_parallel() at the very end of its index
 * build.  If not even a single worker process can be launched, this is
 * never set, and caller should proceed with a serial index build.
 */
export function _bt_begin_parallel(buildstate: BTBuildState, isconcurrent: boolean, request: number): void {
  let pcxt: ParallelContext = null;
  let scantuplesortstates: number = 0;
  let snapshot: SnapshotData = null;
  let estbtshared: number = 0;
  let estsort: number = 0;
  let btshared: BTShared = null;
  let sharedsort: Sharedsort = null;
  let sharedsort2: Sharedsort = null;
  const btspool: BTSpool = buildstate.spool;
  const btleader: BTLeader = new BTLeader();
  let walusage: WalUsage = null;
  let bufferusage: BufferUsage = null;
  const leaderparticipates: boolean = true;
  let querylen: number = 0;
  // Enter parallel mode, and create context for parallel build of btree
  // index
  EnterParallelMode();
  pcxt = CreateParallelContext($("postgres"), $("_bt_parallel_build_main"), request);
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
  // Estimate size for our own PARALLEL_KEY_BTREE_SHARED workspace, and
  // PARALLEL_KEY_TUPLESORT tuplesort workspace
  estbtshared = _bt_parallel_estimate_shared(btspool.heap, snapshot);
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(estbtshared + 31, 32));
  estsort = tuplesort_estimate_shared(scantuplesortstates);
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(estsort + 31, 32));
  // Unique case requires a second spool, and so we may have to account for
  // another shared workspace for that -- PARALLEL_KEY_TUPLESORT_SPOOL2
  if (!btspool.isunique) {
    pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 2);
  } else {
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(estsort + 31, 32));
    pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 3);
  }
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
  btshared = BTShared.of(shm_toc_allocate(pcxt.toc, estbtshared));
  // Initialize immutable state
  btshared.heaprelid = btspool.heap.rd_id;
  btshared.indexrelid = btspool.index.rd_id;
  btshared.isunique = btspool.isunique;
  btshared.nulls_not_distinct = btspool.nulls_not_distinct;
  btshared.isconcurrent = isconcurrent;
  btshared.scantuplesortstates = scantuplesortstates;
  btshared.queryid = pgstat_get_my_query_id();
  ConditionVariableInit(btshared.workersdonecv);
  SpinLockInit(refAt(btshared, 36, "i32"));
  // Initialize mutable state
  btshared.nparticipantsdone = 0;
  btshared.reltuples = 0;
  btshared.havedead = false;
  btshared.indtuples = 0;
  btshared.brokenhotchain = false;
  table_parallelscan_initialize(btspool.heap, ParallelTableScanDescData.from(btshared, 96), snapshot);
  // Store shared tuplesort-private state, for which we reserved space.
  // Then, initialize opaque state using tuplesort routine.
  sharedsort = Sharedsort.of(shm_toc_allocate(pcxt.toc, estsort));
  tuplesort_initialize_shared(sharedsort, scantuplesortstates, pcxt.seg);
  shm_toc_insert(pcxt.toc, PARALLEL_KEY_BTREE_SHARED, btshared);
  shm_toc_insert(pcxt.toc, PARALLEL_KEY_TUPLESORT, sharedsort);
  // Unique case requires a second spool, and associated shared state
  if (!btspool.isunique) {
    sharedsort2 = null;
  } else {
    // Store additional shared tuplesort-private state, for which we
    // reserved space.  Then, initialize opaque state using tuplesort
    // routine.
    sharedsort2 = Sharedsort.of(shm_toc_allocate(pcxt.toc, estsort));
    tuplesort_initialize_shared(sharedsort2, scantuplesortstates, pcxt.seg);
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_TUPLESORT_SPOOL2, sharedsort2);
  }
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
  btleader.pcxt = pcxt;
  btleader.nparticipanttuplesorts = pcxt.nworkers_launched;
  if (leaderparticipates) {
    btleader.nparticipanttuplesorts++;
  }
  btleader.btshared = btshared;
  btleader.sharedsort = sharedsort;
  btleader.sharedsort2 = sharedsort2;
  btleader.snapshot = snapshot;
  btleader.walusage = walusage;
  btleader.bufferusage = bufferusage;
  // If no workers were successfully launched, back out (do serial build)
  if (pcxt.nworkers_launched === 0) {
    _bt_end_parallel(btleader);
    return;
  }
  // Save leader state now that it's clear build will be parallel
  buildstate.btleader = btleader;
  // Join heap scan ourselves
  if (leaderparticipates) {
    _bt_leader_participate_as_worker(buildstate);
  }
  // Caller needs to wait for all launched workers when we return.  Make
  // sure that the failure-to-start case will not hang forever.
  WaitForParallelWorkersToAttach(pcxt);
}

/** Shut down workers, destroy parallel context, and end parallel mode. */
export function _bt_end_parallel(btleader: BTLeader): void {
  let i: number = 0;
  // Shutdown worker processes
  WaitForParallelWorkersToFinish(btleader.pcxt);
  // Next, accumulate WAL usage.  (This must wait for the workers to finish,
  // or we might get incomplete data.)
  for (i = 0; i < btleader.pcxt.nworkers_launched; i++) {
    InstrAccumParallelQuery(BufferUsage.at(btleader.bufferusage, i), WalUsage.at(btleader.walusage, i));
  }
  // Free last reference to MVCC snapshot, if one was used
  if (btleader.snapshot.snapshot_type === SNAPSHOT_MVCC) {
    UnregisterSnapshot(btleader.snapshot);
  }
  DestroyParallelContext(btleader.pcxt);
  ExitParallelMode();
}

/**
 * Returns size of shared memory required to store state for a parallel
 * btree index build based on the snapshot its parallel scan will use.
 */
export function _bt_parallel_estimate_shared(heap: RelationData, snapshot: SnapshotData): number {
  // c.f. shm_toc_allocate as to why BUFFERALIGN is used
  return add_size(96, table_parallelscan_estimate(heap, snapshot));
}

/**
 * Within leader, wait for end of heap scan.
 *
 * When called, parallel heap scan started by _bt_begin_parallel() will
 * already be underway within worker processes (when leader participates
 * as a worker, we should end up here just as workers are finishing).
 *
 * Fills in fields needed for ambuild statistics, and lets caller set
 * field indicating that some worker encountered a broken HOT chain.
 *
 * Returns the total number of heap tuples scanned.
 */
export function _bt_parallel_heapscan(buildstate: BTBuildState, brokenhotchain: Arr<boolean>): number {
  const btshared: BTShared = buildstate.btleader.btshared;
  let nparticipanttuplesorts: number = 0;
  let reltuples: number = 0;
  nparticipanttuplesorts = buildstate.btleader.nparticipanttuplesorts;
  for (;;) {
    spinOn(btshared.$m, btshared.$o + 36);
    if (btshared.nparticipantsdone === nparticipanttuplesorts) {
      buildstate.havedead = btshared.havedead;
      buildstate.indtuples = btshared.indtuples;
      brokenhotchain[0] = btshared.brokenhotchain;
      reltuples = btshared.reltuples;
      spinOff(btshared.$m, btshared.$o + 36);
      break;
    }
    spinOff(btshared.$m, btshared.$o + 36);
    ConditionVariableSleep(btshared.workersdonecv, WAIT_EVENT_PARALLEL_CREATE_INDEX_SCAN);
  }
  ConditionVariableCancelSleep();
  return reltuples;
}

/** Within leader, participate as a parallel worker. */
export function _bt_leader_participate_as_worker(buildstate: BTBuildState): void {
  const btleader: BTLeader = buildstate.btleader;
  let leaderworker: BTSpool = null;
  let leaderworker2: BTSpool = null;
  let sortmem: number = 0;
  // Allocate memory and initialize private spool
  leaderworker = new BTSpool();
  leaderworker.heap = buildstate.spool.heap;
  leaderworker.index = buildstate.spool.index;
  leaderworker.isunique = buildstate.spool.isunique;
  leaderworker.nulls_not_distinct = buildstate.spool.nulls_not_distinct;
  // Initialize second spool, if required
  if (!btleader.btshared.isunique) {
    leaderworker2 = null;
  } else {
    // Allocate memory for worker's own private secondary spool
    leaderworker2 = new BTSpool();
    // Initialize worker's own secondary spool
    leaderworker2.heap = leaderworker.heap;
    leaderworker2.index = leaderworker.index;
    leaderworker2.isunique = false;
  }
  // Might as well use reliable figure when doling out maintenance_work_mem
  // (when requested number of workers were not launched, this will be
  // somewhat higher than it is for other workers).
  sortmem = Math.trunc(maintenance_work_mem / btleader.nparticipanttuplesorts);
  // Perform work common to all participants
  _bt_parallel_scan_and_sort(leaderworker, leaderworker2, btleader.btshared, btleader.sharedsort, btleader.sharedsort2, sortmem, true);
  // BTREE_BUILD_STATS
}

/** Perform work within a launched parallel process. */
export function _bt_parallel_build_main(seg: dsm_segment, toc: shm_toc): void {
  let sharedquery: Ptr = null;
  let btspool: BTSpool = null;
  let btspool2: BTSpool = null;
  let btshared: BTShared = null;
  let sharedsort: Sharedsort = null;
  let sharedsort2: Sharedsort = null;
  let heapRel: RelationData = null;
  let indexRel: RelationData = null;
  let heapLockmode: LOCKMODE = 0;
  let indexLockmode: LOCKMODE = 0;
  let walusage: WalUsage = null;
  let bufferusage: BufferUsage = null;
  let sortmem: number = 0;
  // BTREE_BUILD_STATS
  // The only possible status flag that can be set to the parallel worker is
  // PROC_IN_SAFE_IC.
  // Set debug_query_string for individual workers first
  sharedquery = shm_toc_lookup(toc, PARALLEL_KEY_QUERY_TEXT, true);
  set_debug_query_string(sharedquery);
  // Report the query string from leader
  pgstat_report_activity(STATE_RUNNING, debug_query_string);
  // Look up nbtree shared state
  btshared = BTShared.of(shm_toc_lookup(toc, PARALLEL_KEY_BTREE_SHARED, false));
  // Open relations using lock modes known to be obtained by index.c
  if (!btshared.isconcurrent) {
    heapLockmode = ShareLock;
    indexLockmode = AccessExclusiveLock;
  } else {
    heapLockmode = ShareUpdateExclusiveLock;
    indexLockmode = RowExclusiveLock;
  }
  // Track query ID
  pgstat_report_query_id(btshared.queryid, false);
  // Open relations within worker
  heapRel = table_open(btshared.heaprelid, heapLockmode);
  indexRel = index_open(btshared.indexrelid, indexLockmode);
  // Initialize worker's own spool
  btspool = new BTSpool();
  btspool.heap = heapRel;
  btspool.index = indexRel;
  btspool.isunique = btshared.isunique;
  btspool.nulls_not_distinct = btshared.nulls_not_distinct;
  // Look up shared state private to tuplesort.c
  sharedsort = Sharedsort.of(shm_toc_lookup(toc, PARALLEL_KEY_TUPLESORT, false));
  tuplesort_attach_shared(sharedsort, seg);
  if (!btshared.isunique) {
    btspool2 = null;
    sharedsort2 = null;
  } else {
    // Allocate memory for worker's own private secondary spool
    btspool2 = new BTSpool();
    // Initialize worker's own secondary spool
    btspool2.heap = btspool.heap;
    btspool2.index = btspool.index;
    btspool2.isunique = false;
    // Look up shared state private to tuplesort.c
    sharedsort2 = Sharedsort.of(shm_toc_lookup(toc, PARALLEL_KEY_TUPLESORT_SPOOL2, false));
    tuplesort_attach_shared(sharedsort2, seg);
  }
  // Prepare to track buffer usage during parallel execution
  InstrStartParallelQuery();
  // Perform sorting of spool, and possibly a spool2
  sortmem = Math.trunc(maintenance_work_mem / btshared.scantuplesortstates);
  _bt_parallel_scan_and_sort(btspool, btspool2, btshared, sharedsort, sharedsort2, sortmem, false);
  // Report WAL/buffer usage during parallel execution
  bufferusage = BufferUsage.of(shm_toc_lookup(toc, PARALLEL_KEY_BUFFER_USAGE, false));
  walusage = WalUsage.of(shm_toc_lookup(toc, PARALLEL_KEY_WAL_USAGE, false));
  InstrEndParallelQuery(BufferUsage.at(bufferusage, ParallelWorkerNumber), WalUsage.at(walusage, ParallelWorkerNumber));
  // BTREE_BUILD_STATS
  index_close(indexRel, indexLockmode);
  table_close(heapRel, heapLockmode);
}

/**
 * Perform a worker's portion of a parallel sort.
 *
 * This generates a tuplesort for passed btspool, and a second tuplesort
 * state if a second btspool is need (i.e. for unique index builds).  All
 * other spool fields should already be set when this is called.
 *
 * sortmem is the amount of working memory to use within each worker,
 * expressed in KBs.
 *
 * When this returns, workers are done, and need only release resources.
 */
export function _bt_parallel_scan_and_sort(btspool: BTSpool, btspool2: BTSpool, btshared: BTShared, sharedsort: Sharedsort, sharedsort2: Sharedsort, sortmem: number, progress: boolean): void {
  let coordinate: SortCoordinateData = null;
  let scan: TableScanDescData = null;
  let reltuples: number = 0;
  let indexInfo: IndexInfo = null;
  // Initialize local tuplesort coordination state
  coordinate = new SortCoordinateData();
  coordinate.isWorker = true;
  coordinate.nParticipants = -1;
  coordinate.sharedsort = sharedsort;
  // Begin "partial" tuplesort
  btspool.sortstate = tuplesort_begin_index_btree(btspool.heap, btspool.index, btspool.isunique, btspool.nulls_not_distinct, sortmem, coordinate, TUPLESORT_NONE);
  // Just as with serial case, there may be a second spool.  If so, a
  // second, dedicated spool2 partial tuplesort is required.
  if (btspool2) {
    let coordinate2: SortCoordinateData = null;
    // We expect that the second one (for dead tuples) won't get very
    // full, so we give it only work_mem (unless sortmem is less for
    // worker).  Worker processes are generally permitted to allocate
    // work_mem independently.
    coordinate2 = new SortCoordinateData();
    coordinate2.isWorker = true;
    coordinate2.nParticipants = -1;
    coordinate2.sharedsort = sharedsort2;
    btspool2.sortstate = tuplesort_begin_index_btree(btspool.heap, btspool.index, false, false, sortmem < work_mem ? sortmem : work_mem, coordinate2, 0);
  }
  const buildstate = new BTBuildState();
  // Fill in buildstate for _bt_build_callback()
  buildstate.isunique = btshared.isunique;
  buildstate.nulls_not_distinct = btshared.nulls_not_distinct;
  buildstate.havedead = false;
  buildstate.heap = btspool.heap;
  buildstate.spool = btspool;
  buildstate.spool2 = btspool2;
  buildstate.indtuples = 0;
  buildstate.btleader = null;
  // Join parallel scan
  indexInfo = BuildIndexInfo(btspool.index);
  indexInfo.ii_Concurrent = btshared.isconcurrent;
  scan = table_beginscan_parallel(btspool.heap, ParallelTableScanDescData.from(btshared, 96), SO_NONE);
  reltuples = table_index_build_scan(btspool.heap, btspool.index, indexInfo, true, progress, _bt_build_callback, buildstate, scan);
  // Execute this worker's part of the sort
  if (progress) {
    pgstat_progress_update_param(PROGRESS_CREATEIDX_SUBPHASE, 3n);
  }
  tuplesort_performsort(btspool.sortstate);
  if (btspool2) {
    if (progress) {
      pgstat_progress_update_param(PROGRESS_CREATEIDX_SUBPHASE, 4n);
    }
    tuplesort_performsort(btspool2.sortstate);
  }
  // Done.  Record ambuild statistics, and whether we encountered a broken
  // HOT chain.
  spinOn(btshared.$m, btshared.$o + 36);
  btshared.nparticipantsdone++;
  btshared.reltuples += reltuples;
  if (buildstate.havedead) {
    btshared.havedead = true;
  }
  btshared.indtuples += buildstate.indtuples;
  if (indexInfo.ii_BrokenHotChain) {
    btshared.brokenhotchain = true;
  }
  spinOff(btshared.$m, btshared.$o + 36);
  // Notify leader
  ConditionVariableSignal(btshared.workersdonecv);
  // We can end tuplesorts immediately
  tuplesort_end(btspool.sortstate);
  if (btspool2) {
    tuplesort_end(btspool2.sortstate);
  }
}

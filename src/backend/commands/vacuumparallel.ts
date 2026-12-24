// vacuumparallel.c
//   Support routines for parallel vacuum and autovacuum execution. In the
//   comments below, the word "vacuum" will refer to both vacuum and
//   autovacuum.
//
// This file contains routines that are intended to support setting up, using,
// and tearing down a ParallelVacuumState.
//
// In a parallel vacuum, we perform both index bulk deletion and index cleanup
// with parallel worker processes.  Individual indexes are processed by one
// vacuum process.  ParallelVacuumState contains shared information as well as
// the memory space for storing dead items allocated in the DSA area.  We
// launch parallel worker processes at the start of parallel index
// bulk-deletion and index cleanup and once all indexes are processed, the
// parallel worker processes exit.  Each time we process indexes in parallel,
// the parallel context is re-initialized so that the same DSM can be used for
// multiple passes of index bulk-deletion and index cleanup.
//
// For parallel autovacuum, we need to propagate cost-based vacuum delay
// parameters from the leader to its workers, as the leader's parameters can
// change even while processing a table (e.g., due to a config reload).
// The PVSharedCostParams struct manages these parameters using a
// generation counter. Each parallel worker polls this shared state and
// refreshes its local delay parameters whenever a change is detected.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/commands/vacuumparallel.c
import { TidStoreAttach, TidStoreCreateShared, TidStoreDestroy, TidStoreDetach, TidStoreGetDSA, TidStoreGetHandle } from '../access/common/tidstore.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CreateParallelContext, DestroyParallelContext, InitializeParallelDSM, LaunchParallelWorkers, ParallelWorkerNumber, ReinitializeParallelDSM, ReinitializeParallelWorkers, WaitForParallelWorkersToFinish } from '../access/transam/parallel.ts';
import { EnterParallelMode, ExitParallelMode } from '../access/transam/xact.ts';
import { VacuumActiveNWorkers, VacuumSharedCostBalance, parallel_vacuum_worker_delay_ns, set_VacuumActiveNWorkers, set_VacuumCostBalanceLocal, set_VacuumSharedCostBalance, set_track_cost_delay_timing, track_cost_delay_timing, vac_bulkdel_one_index, vac_cleanup_one_index, vac_close_indexes, vac_open_indexes, vacuum_cost_delay, vacuum_cost_limit } from './vacuum.ts';
import { InstrAccumParallelQuery, InstrEndParallelQuery, InstrStartParallelQuery } from '../executor/instrument.ts';
import { min_parallel_index_scan_size } from '../optimizer/path/allpaths.ts';
import { AutoVacuumUpdateCostLimit, VacuumUpdateCosts } from '../postmaster/autovacuum.ts';
import { ConfigReloadPending, set_ConfigReloadPending } from '../postmaster/interrupt.ts';
import { RelationGetNumberOfBlocksInFork } from '../storage/buffer/bufmgr.ts';
import { FreeAccessStrategy, GetAccessStrategyBufferCount, GetAccessStrategyWithSize } from '../storage/buffer/freelist.ts';
import { on_dsm_detach } from '../storage/ipc/dsm.ts';
import { shm_toc_allocate, shm_toc_insert, shm_toc_lookup } from '../storage/ipc/shm_toc.ts';
import { debug_query_string, set_debug_query_string } from '../tcop/postgres.ts';
import { pgstat_progress_parallel_incr_param } from '../utils/activity/backend_progress.ts';
import { pgstat_get_my_query_id, pgstat_report_activity, pgstat_report_query_id } from '../utils/activity/backend_status.ts';
import { get_namespace_name } from '../utils/cache/lsyscache.ts';
import { errcontext_msg, errmsg, error_context_stack, set_error_context_stack } from '../utils/error/elog.ts';
import { IsUnderPostmaster, VacuumCostBalance, VacuumCostPageDirty, VacuumCostPageHit, VacuumCostPageMiss, autovacuum_max_parallel_workers, max_parallel_maintenance_workers, set_VacuumCostBalance, set_VacuumCostDelay, set_VacuumCostLimit, set_VacuumCostPageDirty, set_VacuumCostPageHit, set_VacuumCostPageMiss, set_maintenance_work_mem } from '../utils/init/globals.ts';
import { MyBackendType } from '../utils/init/miscinit.ts';
import { ProcessConfigFile } from '../utils/misc/guc-file.ts';
import { InjectionPointRun } from '../utils/misc/injection_point.ts';
import { dsa_get_handle } from '../utils/mmgr/dsa.ts';
import { add_size, mul_size, pstrdup } from '../utils/mmgr/mcxt.ts';
import { IndexBulkDeleteResult, IndexVacuumInfo } from '../../include/access/genam.ts';
import { PROGRESS_VACUUM_DELAY_TIME, PROGRESS_VACUUM_INDEXES_PROCESSED } from '../../include/commands/progress.ts';
import { VACUUM_OPTION_NO_PARALLEL, VACUUM_OPTION_PARALLEL_BULKDEL, VACUUM_OPTION_PARALLEL_CLEANUP, VACUUM_OPTION_PARALLEL_COND_CLEANUP, VacDeadItemsInfo } from '../../include/commands/vacuum.ts';
import { MAIN_FORKNUM } from '../../include/common/relpath.ts';
import { BufferUsage, WalUsage } from '../../include/executor/instrument.ts';
import { B_AUTOVAC_WORKER } from '../../include/miscadmin.ts';
import { BLCKSZ } from '../../include/pg_config.ts';
import { pg_atomic_uint32 } from '../../include/port/atomics.ts';
import { BAS_VACUUM } from '../../include/storage/bufmgr.ts';
import { RowExclusiveLock, ShareUpdateExclusiveLock } from '../../include/storage/lockdefs.ts';
import { LWTRANCHE_PARALLEL_VACUUM_DSA } from '../../include/storage/lwlock.ts';
import { STATE_RUNNING } from '../../include/utils/backend_status.ts';
import { DEBUG2, ErrorContextCallback } from '../../include/utils/elog.ts';
import { PGC_SIGHUP } from '../../include/utils/guc.ts';
import { pg_atomic_add_fetch_u32, pg_atomic_fetch_add_u32, pg_atomic_init_u32, pg_atomic_read_u32, pg_atomic_sub_fetch_u32, pg_atomic_write_u32 } from '../../runtime/atomics.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, alignDown, allocator, asView, bare, elemAt, memcpy, memset, newArray, refAt, reserve, reserved, typed } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { SpinLockInit, spinOff, spinOn } from '../../runtime/process.ts';
import { testing } from '../../runtime/testing.ts';
import type { TidStore } from '../access/common/tidstore.ts';
import type { BufferAccessStrategyData } from '../storage/buffer/freelist.ts';
import type { dsm_segment } from '../storage/ipc/dsm.ts';
import type { shm_toc } from '../storage/ipc/shm_toc.ts';
import type { ParallelContext } from '../../include/access/parallel.ts';
import type { PVWorkerStats } from '../../include/commands/vacuum.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { slock_t } from '../../include/storage/s_lock.ts';
import type { dsa_handle, dsa_pointer } from '../../include/utils/dsa.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const PARALLEL_VACUUM_KEY_INDEX_STATS = 5;
export const PARALLEL_VACUUM_KEY_SHARED = 1;
export const PARALLEL_VACUUM_KEY_BUFFER_USAGE = 3;
export const PARALLEL_VACUUM_KEY_WAL_USAGE = 4;
export const PARALLEL_VACUUM_KEY_QUERY_TEXT = 2;

/** Status used during parallel index vacuum or cleanup */

export const PARALLEL_INDVAC_STATUS_INITIAL: number = 0;
export const PARALLEL_INDVAC_STATUS_NEED_BULKDELETE: number = 1;
export const PARALLEL_INDVAC_STATUS_NEED_CLEANUP: number = 2;
export const PARALLEL_INDVAC_STATUS_COMPLETED: number = 3;

export type PVIndVacStatus = number;

/**
 * Struct for cost-based vacuum delay related parameters to share among an
 * autovacuum worker and its parallel vacuum workers.
 */
export class PVSharedCostParams extends bare(pg_atomic_uint32) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** protects all fields below */
  get mutex(): slock_t { return this.$m.getI32(this.$o + 4); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o + 4, v); }
  get cost_delay(): number { return this.$m.getF64(this.$o + 8); }
  set cost_delay(v: number) { this.$m.setF64(this.$o + 8, v); }
  get cost_limit(): number { return this.$m.getI32(this.$o + 16); }
  set cost_limit(v: number) { this.$m.setI32(this.$o + 16, v); }
  get cost_page_dirty(): number { return this.$m.getI32(this.$o + 20); }
  set cost_page_dirty(v: number) { this.$m.setI32(this.$o + 20, v); }
  get cost_page_hit(): number { return this.$m.getI32(this.$o + 24); }
  set cost_page_hit(v: number) { this.$m.setI32(this.$o + 24, v); }
  get cost_page_miss(): number { return this.$m.getI32(this.$o + 28); }
  set cost_page_miss(v: number) { this.$m.setI32(this.$o + 28, v); }
  get track_cost_delay_timing(): boolean { return this.$m.getBool(this.$o + 32); }
  set track_cost_delay_timing(v: boolean) { this.$m.setBool(this.$o + 32, v); }
  static of(p: any): PVSharedCostParams { return p === null || p.constructor === PVSharedCostParams ? p : p.$m !== undefined ? new PVSharedCostParams(p.$m, p.$o) : asView(PVSharedCostParams, p); }
  static at(p: Ptr, i: number): PVSharedCostParams { return new PVSharedCostParams(p.$m, p.$o + i * 40); }
  static from(p: Ptr, n: number): PVSharedCostParams { return new PVSharedCostParams(p.$m, p.$o + n); }
  static alloc(n: number = 40): PVSharedCostParams { const o = reserve(n); return new PVSharedCostParams(reserved, o); }
  static palloc(n: number = 40): PVSharedCostParams { const o = allocator.take(allocator.current(), n); return new PVSharedCostParams(reserved, o); }
  static $size = 40;
}

/**
 * Shared information among parallel workers.  So this is allocated in the DSM
 * segment.
 */
export class PVShared extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get relid(): Oid { return this.$m.getU32(this.$o); }
  set relid(v: Oid) { this.$m.setU32(this.$o, v); }
  get elevel(): number { return this.$m.getI32(this.$o + 4); }
  set elevel(v: number) { this.$m.setI32(this.$o + 4, v); }
  get queryid(): bigint { return this.$m.getI64(this.$o + 8); }
  set queryid(v: bigint) { this.$m.setI64(this.$o + 8, v); }
  get reltuples(): number { return this.$m.getF64(this.$o + 16); }
  set reltuples(v: number) { this.$m.setF64(this.$o + 16, v); }
  get estimated_count(): boolean { return this.$m.getBool(this.$o + 24); }
  set estimated_count(v: boolean) { this.$m.setBool(this.$o + 24, v); }
  get maintenance_work_mem_worker(): number { return this.$m.getI32(this.$o + 28); }
  set maintenance_work_mem_worker(v: number) { this.$m.setI32(this.$o + 28, v); }
  get ring_nbuffers(): number { return this.$m.getI32(this.$o + 32); }
  set ring_nbuffers(v: number) { this.$m.setI32(this.$o + 32, v); }
  get cost_balance(): pg_atomic_uint32 { return new pg_atomic_uint32(this.$m, this.$o + 36); }
  set cost_balance(v: pg_atomic_uint32) { this.cost_balance.$set(v); }
  get active_nworkers(): pg_atomic_uint32 { return new pg_atomic_uint32(this.$m, this.$o + 40); }
  set active_nworkers(v: pg_atomic_uint32) { this.active_nworkers.$set(v); }
  get idx(): pg_atomic_uint32 { return new pg_atomic_uint32(this.$m, this.$o + 44); }
  set idx(v: pg_atomic_uint32) { this.idx.$set(v); }
  get dead_items_dsa_handle(): dsa_handle { return this.$m.getU32(this.$o + 48); }
  set dead_items_dsa_handle(v: dsa_handle) { this.$m.setU32(this.$o + 48, v); }
  get dead_items_handle(): dsa_pointer { return this.$m.getU32(this.$o + 52); }
  set dead_items_handle(v: dsa_pointer) { this.$m.setU32(this.$o + 52, v); }
  get dead_items_info(): VacDeadItemsInfo { return new VacDeadItemsInfo(this.$m, this.$o + 56); }
  set dead_items_info(v: VacDeadItemsInfo) { this.dead_items_info.$set(v); }
  get is_autovacuum(): boolean { return this.$m.getBool(this.$o + 72); }
  set is_autovacuum(v: boolean) { this.$m.setBool(this.$o + 72, v); }
  get cost_params(): PVSharedCostParams { return new PVSharedCostParams(this.$m, this.$o + 80); }
  set cost_params(v: PVSharedCostParams) { this.cost_params.$set(v); }
  static of(p: any): PVShared { return p === null || p.constructor === PVShared ? p : p.$m !== undefined ? new PVShared(p.$m, p.$o) : asView(PVShared, p); }
  static at(p: Ptr, i: number): PVShared { return new PVShared(p.$m, p.$o + i * 120); }
  static from(p: Ptr, n: number): PVShared { return new PVShared(p.$m, p.$o + n); }
  static alloc(n: number = 120): PVShared { const o = reserve(n); return new PVShared(reserved, o); }
  static palloc(n: number = 120): PVShared { const o = allocator.take(allocator.current(), n); return new PVShared(reserved, o); }
  static $size = 120;
}

/**
 * Struct for index vacuum statistics of an index that is used for parallel vacuum.
 * This includes the status of parallel index vacuum as well as index statistics.
 */
export class PVIndStats extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get status(): number { return this.$m.getI32(this.$o); }
  set status(v: number) { this.$m.setI32(this.$o, v); }
  get parallel_workers_can_process(): boolean { return this.$m.getBool(this.$o + 4); }
  set parallel_workers_can_process(v: boolean) { this.$m.setBool(this.$o + 4, v); }
  /** are the stats updated? */
  get istat_updated(): boolean { return this.$m.getBool(this.$o + 5); }
  set istat_updated(v: boolean) { this.$m.setBool(this.$o + 5, v); }
  get istat(): IndexBulkDeleteResult { return new IndexBulkDeleteResult(this.$m, this.$o + 8); }
  set istat(v: IndexBulkDeleteResult) { this.istat.$set(v); }
  static of(p: any): PVIndStats { return p === null || p.constructor === PVIndStats ? p : p.$m !== undefined ? new PVIndStats(p.$m, p.$o) : asView(PVIndStats, p); }
  static at(p: Ptr, i: number): PVIndStats { return new PVIndStats(p.$m, p.$o + i * 48); }
  static from(p: Ptr, n: number): PVIndStats { return new PVIndStats(p.$m, p.$o + n); }
  static alloc(n: number = 48): PVIndStats { const o = reserve(n); return new PVIndStats(reserved, o); }
  static palloc(n: number = 48): PVIndStats { const o = allocator.take(allocator.current(), n); return new PVIndStats(reserved, o); }
  static $size = 48;
}

/** Struct for maintaining a parallel vacuum state. typedef appears in vacuum.h. */
export class ParallelVacuumState extends Struct {
  pcxt: ParallelContext = null;
  heaprel: RelationData = null;
  indrels: Arr<RelationData> = null;
  nindexes: number = 0;
  shared: PVShared = null;
  indstats: PVIndStats = null;
  dead_items: TidStore = null;
  buffer_usage: BufferUsage = null;
  wal_usage: WalUsage = null;
  will_parallel_vacuum: Arr<boolean> = null;
  nindexes_parallel_bulkdel: number = 0;
  nindexes_parallel_cleanup: number = 0;
  nindexes_parallel_condcleanup: number = 0;
  bstrategy: BufferAccessStrategyData = null;
  relnamespace: Ptr = null;
  relname: Ptr = null;
  indname: Ptr = null;
  status: number = 0;
  $copy(s: any): void { this.pcxt = s.pcxt; this.heaprel = s.heaprel; this.indrels = s.indrels; this.nindexes = s.nindexes; this.shared = s.shared; this.indstats = s.indstats; this.dead_items = s.dead_items; this.buffer_usage = s.buffer_usage; this.wal_usage = s.wal_usage; this.will_parallel_vacuum = s.will_parallel_vacuum; this.nindexes_parallel_bulkdel = s.nindexes_parallel_bulkdel; this.nindexes_parallel_cleanup = s.nindexes_parallel_cleanup; this.nindexes_parallel_condcleanup = s.nindexes_parallel_condcleanup; this.bstrategy = s.bstrategy; this.relnamespace = s.relnamespace; this.relname = s.relname; this.indname = s.indname; this.status = s.status; }
  $clear(): void { this.pcxt = null; this.heaprel = null; this.indrels = null; this.nindexes = 0; this.shared = null; this.indstats = null; this.dead_items = null; this.buffer_usage = null; this.wal_usage = null; this.will_parallel_vacuum = null; this.nindexes_parallel_bulkdel = 0; this.nindexes_parallel_cleanup = 0; this.nindexes_parallel_condcleanup = 0; this.bstrategy = null; this.relnamespace = null; this.relname = null; this.indname = null; this.status = 0; }
  static at(p: ParallelVacuumState, i: number): ParallelVacuumState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["pcxt", 0, "ptr", 0], ["heaprel", 8, "ptr", 0], ["indrels", 16, "ptr", 0], ["nindexes", 24, "i32", 0], ["shared", 32, "ptr", 0], ["indstats", 40, "ptr", 0], ["dead_items", 48, "ptr", 0], ["buffer_usage", 56, "ptr", 0], ["wal_usage", 64, "ptr", 0], ["will_parallel_vacuum", 72, "ptr", 0], ["nindexes_parallel_bulkdel", 80, "i32", 0], ["nindexes_parallel_cleanup", 84, "i32", 0], ["nindexes_parallel_condcleanup", 88, "i32", 0], ["bstrategy", 96, "ptr", 0], ["relnamespace", 104, "ptr", 0], ["relname", 112, "ptr", 0], ["indname", 120, "ptr", 0], ["status", 128, "e32", 0]];
}

/** For error reports. */
const $c = 'vacuumparallel.c';

// DSM keys for parallel vacuum.  Unlike other parallel execution code, since
// we don't need to worry about DSM keys conflicting with plan_node_id we can
// use small integers.
// Struct for cost-based vacuum delay related parameters to share among an
// autovacuum worker and its parallel vacuum workers.
// The generation counter is incremented by the leader process each time
// it updates the shared cost-based vacuum delay parameters. Parallel
// vacuum workers compare it with their local generation,
// shared_params_generation_local, to detect whether they need to refresh
// their local parameters. The generation starts from 1 so that a freshly
// started worker (whose local copy is 0) will always load the initial
// parameters on its first check.
// protects all fields below
// Parameters to share with parallel workers
// Shared information among parallel workers.  So this is allocated in the DSM
// segment.
// Target table relid, log level (for messages about parallel workers
// launched during VACUUM VERBOSE) and query ID.  These fields are not
// modified during the parallel vacuum.
// Fields for both index vacuum and cleanup.
//
// reltuples is the total number of input heap tuples.  We set either old
// live tuples in the index vacuum case or the new live tuples in the
// index cleanup case.
//
// estimated_count is true if reltuples is an estimated value.  (Note that
// reltuples could be -1 in this case, indicating we have no idea.)
// In single process vacuum we could consume more memory during index
// vacuuming or cleanup apart from the memory for heap scanning.  In
// parallel vacuum, since individual vacuum workers can consume memory
// equal to maintenance_work_mem, the new maintenance_work_mem for each
// worker is set such that the parallel operation doesn't consume more
// memory than single process vacuum.
// The number of buffers each worker's Buffer Access Strategy ring should
// contain.
// Shared vacuum cost balance.  During parallel vacuum,
// VacuumSharedCostBalance points to this value and it accumulates the
// balance of each parallel vacuum worker.
// Number of active parallel workers.  This is used for computing the
// minimum threshold of the vacuum cost balance before a worker sleeps for
// cost-based delay.
// Counter for vacuuming and cleanup
// DSA handle where the TidStore lives
// DSA pointer to the shared TidStore
// Statistics of shared dead items
// If 'true' then we are running parallel autovacuum. Otherwise, we are
// running parallel maintenance VACUUM.
// Cost-based vacuum delay parameters shared between the autovacuum leader
// and its parallel workers.
// Status used during parallel index vacuum or cleanup
// Struct for index vacuum statistics of an index that is used for parallel vacuum.
// This includes the status of parallel index vacuum as well as index statistics.
// The following two fields are set by leader process before executing
// parallel index vacuum or parallel index cleanup.  These fields are not
// fixed for the entire VACUUM operation.  They are only fixed for an
// individual parallel index vacuum and cleanup.
//
// parallel_workers_can_process is true if both leader and worker can
// process the index, otherwise only leader can process it.
// Individual worker or leader stores the result of index vacuum or
// cleanup.
// are the stats updated?
// Struct for maintaining a parallel vacuum state. typedef appears in vacuum.h.
// NULL for worker processes
// Parent Heap Relation
// Target indexes
// Shared information among parallel vacuum workers
// Shared index statistics among parallel vacuum workers. The array
// element is allocated for every index, even those indexes where parallel
// index vacuuming is unsafe or not worthwhile (e.g.,
// will_parallel_vacuum[] is false).  During parallel vacuum,
// IndexBulkDeleteResult of each index is kept in DSM and is copied into
// local memory at the end of parallel vacuum.
// Shared dead items space among parallel vacuum workers
// Points to buffer usage area in DSM
// Points to WAL usage area in DSM
// False if the index is totally unsuitable target for all parallel
// processing. For example, the index could be <
// min_parallel_index_scan_size cutoff.
// The number of indexes that support parallel index bulk-deletion and
// parallel index cleanup respectively.
// Buffer access strategy used by leader process
// Error reporting state.  The error callback is set only for workers
// processes during parallel index vacuum.
export let pv_shared_cost_params: PVSharedCostParams = null;
export function set_pv_shared_cost_params(v: PVSharedCostParams): PVSharedCostParams { return (pv_shared_cost_params = v); }

// Worker-local copy of the last cost-parameter generation this worker has
// applied.  Initialized to 0; since the leader initializes the shared
// generation counter to 1, the first call to
// parallel_vacuum_update_shared_delay_params() will always detect a
// mismatch and read the initial parameters from shared memory.
export let shared_params_generation_local: number = 0;
export function set_shared_params_generation_local(v: number): number { return (shared_params_generation_local = v); }

/**
 * Try to enter parallel mode and create a parallel context.  Then initialize
 * shared memory state.
 *
 * On success, return parallel vacuum state.  Otherwise return NULL.
 */
export function parallel_vacuum_init(rel: RelationData, indrels: Arr<RelationData>, nindexes: number, nrequested_workers: number, vac_work_mem: number, elevel: number, bstrategy: BufferAccessStrategyData): ParallelVacuumState {
  let pvs: ParallelVacuumState = null;
  let pcxt: ParallelContext = null;
  let shared: PVShared = null;
  let dead_items: TidStore = null;
  let indstats: PVIndStats = null;
  let buffer_usage: BufferUsage = null;
  let wal_usage: WalUsage = null;
  let will_parallel_vacuum: Arr<boolean> = null;
  let est_indstats_len: number = 0;
  let est_shared_len: number = 0;
  let nindexes_mwm: number = 0;
  let parallel_workers: number = 0;
  let querylen: number = 0;
  // A parallel vacuum must be requested and there must be indexes on the
  // relation
  // Compute the number of parallel vacuum workers to launch
  will_parallel_vacuum = newArray(nindexes, false);
  parallel_workers = parallel_vacuum_compute_workers(indrels, nindexes, nrequested_workers, will_parallel_vacuum);
  if (parallel_workers <= 0) {
    // Can't perform vacuum in parallel -- return NULL
    pfree(typed(will_parallel_vacuum, "bool"));
    return null;
  }
  pvs = new ParallelVacuumState();
  pvs.indrels = indrels;
  pvs.nindexes = nindexes;
  pvs.will_parallel_vacuum = will_parallel_vacuum;
  pvs.bstrategy = bstrategy;
  pvs.heaprel = rel;
  EnterParallelMode();
  pcxt = CreateParallelContext($("postgres"), $("parallel_vacuum_main"), parallel_workers);
  pvs.pcxt = pcxt;
  // Estimate size for index vacuum stats -- PARALLEL_VACUUM_KEY_INDEX_STATS
  est_indstats_len = mul_size(PVIndStats.$size, nindexes);
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(est_indstats_len + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  // Estimate size for shared information -- PARALLEL_VACUUM_KEY_SHARED
  est_shared_len = PVShared.$size;
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(est_shared_len + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  // Estimate space for BufferUsage and WalUsage --
  // PARALLEL_VACUUM_KEY_BUFFER_USAGE and PARALLEL_VACUUM_KEY_WAL_USAGE.
  //
  // If there are no extensions loaded that care, we could skip this.  We
  // have no way of knowing whether anyone's looking at pgBufferUsage or
  // pgWalUsage, so do it unconditionally.
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(mul_size(BufferUsage.$size, pcxt.nworkers) + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(mul_size(WalUsage.$size, pcxt.nworkers) + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  // Finally, estimate PARALLEL_VACUUM_KEY_QUERY_TEXT space
  if (debug_query_string) {
    querylen = strlen(debug_query_string) | 0;
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(querylen + 1 + 31, 32));
    pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  } else {
    querylen = 0; // keep compiler quiet
  }
  InitializeParallelDSM(pcxt);
  // Prepare index vacuum stats
  indstats = PVIndStats.of(shm_toc_allocate(pcxt.toc, est_indstats_len));
  memset(indstats, 0, est_indstats_len);
  for (let i: number = 0; i < nindexes; i++) {
    const indrel: RelationData = indrels[i];
    const vacoptions: number = indrel.rd_indam.amparallelvacuumoptions;
    // Cleanup option should be either disabled, always performing in
    // parallel or conditionally performing in parallel.
    if (!will_parallel_vacuum[i]) {
      continue;
    }
    if (indrel.rd_indam.amusemaintenanceworkmem) {
      nindexes_mwm++;
    }
    // Remember the number of indexes that support parallel operation for
    // each phase.
    if ((vacoptions & VACUUM_OPTION_PARALLEL_BULKDEL) !== 0) {
      pvs.nindexes_parallel_bulkdel++;
    }
    if ((vacoptions & VACUUM_OPTION_PARALLEL_CLEANUP) !== 0) {
      pvs.nindexes_parallel_cleanup++;
    }
    if ((vacoptions & VACUUM_OPTION_PARALLEL_COND_CLEANUP) !== 0) {
      pvs.nindexes_parallel_condcleanup++;
    }
  }
  shm_toc_insert(pcxt.toc, 5n, indstats);
  pvs.indstats = indstats;
  // Prepare shared information
  shared = PVShared.of(shm_toc_allocate(pcxt.toc, est_shared_len));
  memset(shared, 0, est_shared_len);
  shared.relid = rel.rd_id;
  shared.elevel = elevel;
  shared.queryid = pgstat_get_my_query_id();
  shared.maintenance_work_mem_worker = nindexes_mwm > 0 ? Math.trunc(vac_work_mem / (parallel_workers < nindexes_mwm ? parallel_workers : nindexes_mwm)) : vac_work_mem;
  shared.$m.setUn64(shared.$o + 56 /* dead_items_info.max_bytes */, vac_work_mem * 1024);
  // Prepare DSA space for dead items
  dead_items = TidStoreCreateShared(shared.$m.getUn64(shared.$o + 56 /* dead_items_info.max_bytes */), LWTRANCHE_PARALLEL_VACUUM_DSA);
  pvs.dead_items = dead_items;
  shared.dead_items_handle = TidStoreGetHandle(dead_items);
  shared.dead_items_dsa_handle = dsa_get_handle(TidStoreGetDSA(dead_items));
  // Use the same buffer size for all workers
  shared.ring_nbuffers = GetAccessStrategyBufferCount(bstrategy);
  pg_atomic_init_u32(shared.cost_balance, 0);
  pg_atomic_init_u32(shared.active_nworkers, 0);
  pg_atomic_init_u32(shared.idx, 0);
  shared.is_autovacuum = MyBackendType === B_AUTOVAC_WORKER;
  // Initialize shared cost-based vacuum delay parameters if it's for
  // autovacuum and the parallel context has workers. Note that the parallel
  // context falls back to the leader's private memory with no workers and
  // no segment when the maximum number of DSM segments has been reached.
  // There are then no workers to propagate the parameters to, and no
  // segment to register the detach callback on.
  if (shared.is_autovacuum && pcxt.nworkers > 0) {
    parallel_vacuum_set_cost_parameters(shared.cost_params);
    pg_atomic_init_u32(shared.cost_params, 1);
    SpinLockInit(refAt(shared.cost_params, 4, "i32"));
    pv_shared_cost_params = shared.cost_params;
    on_dsm_detach(pcxt.seg, parallel_vacuum_dsm_detach, 0);
  }
  shm_toc_insert(pcxt.toc, 1n, shared);
  pvs.shared = shared;
  // Allocate space for each worker's BufferUsage and WalUsage; no need to
  // initialize
  buffer_usage = BufferUsage.of(shm_toc_allocate(pcxt.toc, mul_size(BufferUsage.$size, pcxt.nworkers)));
  shm_toc_insert(pcxt.toc, 3n, buffer_usage);
  pvs.buffer_usage = buffer_usage;
  wal_usage = WalUsage.of(shm_toc_allocate(pcxt.toc, mul_size(WalUsage.$size, pcxt.nworkers)));
  shm_toc_insert(pcxt.toc, 4n, wal_usage);
  pvs.wal_usage = wal_usage;
  // Store query string for workers
  if (debug_query_string) {
    let sharedquery: Ptr = null;
    sharedquery = shm_toc_allocate(pcxt.toc, querylen + 1);
    memcpy(sharedquery, debug_query_string, querylen + 1);
    sharedquery.$m.i8[sharedquery.$o + querylen] = 0 /* \x0 */;
    shm_toc_insert(pcxt.toc, 2n, sharedquery);
  }
  // Success -- return parallel vacuum state
  return pvs;
}

/**
 * Destroy the parallel context, and end parallel mode.
 *
 * Since writes are not allowed during parallel mode, copy the
 * updated index statistics from DSM into local memory and then later use that
 * to update the index statistics.  One might think that we can exit from
 * parallel mode, update the index statistics and then destroy parallel
 * context, but that won't be safe (see ExitParallelMode).
 */
export function parallel_vacuum_end(pvs: ParallelVacuumState, istats: Arr<IndexBulkDeleteResult>): void {
  // Copy the updated statistics
  for (let i: number = 0; i < pvs.nindexes; i++) {
    const indstats: PVIndStats = PVIndStats.at(pvs.indstats, i);
    if (indstats.istat_updated) {
      istats[i] = IndexBulkDeleteResult.palloc();
      memcpy(istats[i], indstats.istat, IndexBulkDeleteResult.$size);
    } else {
      istats[i] = null;
    }
  }
  TidStoreDestroy(pvs.dead_items);
  DestroyParallelContext(pvs.pcxt);
  ExitParallelMode();
  if (MyBackendType === B_AUTOVAC_WORKER) {
    pv_shared_cost_params = null;
  }
  pfree(typed(pvs.will_parallel_vacuum, "bool"));
  pfree(pvs);
}

/**
 * DSM detach callback. This is invoked when an autovacuum worker detaches
 * from the DSM segment holding PVShared. It ensures to reset the local pointer
 * to the shared state even if parallel vacuum raises an error and doesn't
 * call parallel_vacuum_end().
 */
export function parallel_vacuum_dsm_detach(seg: dsm_segment, arg: Datum): void {
  pv_shared_cost_params = null;
}

/** Returns the dead items space and dead items information. */
export function parallel_vacuum_get_dead_items(pvs: ParallelVacuumState, dead_items_info_p: Arr<VacDeadItemsInfo>): TidStore {
  dead_items_info_p[0] = pvs.shared.dead_items_info;
  return pvs.dead_items;
}

/** Forget all items in dead_items */
export function parallel_vacuum_reset_dead_items(pvs: ParallelVacuumState): void {
  const dead_items_info: VacDeadItemsInfo = pvs.shared.dead_items_info;
  // Free the current tidstore and return allocated DSA segments to the
  // operating system. Then we recreate the tidstore with the same max_bytes
  // limitation we just used.
  TidStoreDestroy(pvs.dead_items);
  pvs.dead_items = TidStoreCreateShared(dead_items_info.max_bytes, LWTRANCHE_PARALLEL_VACUUM_DSA);
  // Update the DSA pointer for dead_items to the new one
  pvs.shared.dead_items_dsa_handle = dsa_get_handle(TidStoreGetDSA(pvs.dead_items));
  pvs.shared.dead_items_handle = TidStoreGetHandle(pvs.dead_items);
  // Reset the counter
  dead_items_info.num_items = 0n;
}

/** Do parallel index bulk-deletion with parallel workers. */
export function parallel_vacuum_bulkdel_all_indexes(pvs: ParallelVacuumState, num_table_tuples: number, num_index_scans: number, wstats: PVWorkerStats): void {
  // We can only provide an approximate value of num_heap_tuples, at least
  // for now.
  pvs.shared.reltuples = num_table_tuples;
  pvs.shared.estimated_count = true;
  parallel_vacuum_process_all_indexes(pvs, num_index_scans, true, wstats);
}

/** Do parallel index cleanup with parallel workers. */
export function parallel_vacuum_cleanup_all_indexes(pvs: ParallelVacuumState, num_table_tuples: number, num_index_scans: number, estimated_count: boolean, wstats: PVWorkerStats): void {
  // We can provide a better estimate of total number of surviving tuples
  // (we assume indexes are more interested in that than in the number of
  // nominally live tuples).
  pvs.shared.reltuples = num_table_tuples;
  pvs.shared.estimated_count = estimated_count;
  parallel_vacuum_process_all_indexes(pvs, num_index_scans, false, wstats);
}

/** Fill in the given structure with cost-based vacuum delay parameter values. */
export function parallel_vacuum_set_cost_parameters(params: PVSharedCostParams): void {
  params.cost_delay = vacuum_cost_delay;
  params.cost_limit = vacuum_cost_limit;
  params.cost_page_dirty = VacuumCostPageDirty;
  params.cost_page_hit = VacuumCostPageHit;
  params.cost_page_miss = VacuumCostPageMiss;
  params.track_cost_delay_timing = track_cost_delay_timing;
}

/**
 * Updates the cost-based vacuum delay parameters for parallel autovacuum
 * workers.
 *
 * For non-autovacuum parallel workers, this function will have no effect.
 */
export function parallel_vacuum_update_shared_delay_params(): void {
  let params_generation: number = 0;
  // Quick return if the worker is not running for the autovacuum
  if (pv_shared_cost_params === null) {
    return;
  }
  params_generation = pg_atomic_read_u32(pv_shared_cost_params);
  // Return if parameters had not changed in the leader
  if (params_generation === shared_params_generation_local) {
    return;
  }
  spinOn(pv_shared_cost_params.$m, pv_shared_cost_params.$o + 4);
  set_VacuumCostDelay(pv_shared_cost_params.cost_delay);
  set_VacuumCostLimit(pv_shared_cost_params.cost_limit);
  set_VacuumCostPageDirty(pv_shared_cost_params.cost_page_dirty);
  set_VacuumCostPageHit(pv_shared_cost_params.cost_page_hit);
  set_VacuumCostPageMiss(pv_shared_cost_params.cost_page_miss);
  set_track_cost_delay_timing(pv_shared_cost_params.track_cost_delay_timing);
  spinOff(pv_shared_cost_params.$m, pv_shared_cost_params.$o + 4);
  VacuumUpdateCosts();
  shared_params_generation_local = params_generation;
  elog(13, $c, 689, 'parallel_vacuum_update_shared_delay_params')?.("parallel autovacuum worker updated cost params: cost_limit=%d, cost_delay=%g, cost_page_miss=%d, cost_page_dirty=%d, cost_page_hit=%d, track_cost_delay_timing=%s", vacuum_cost_limit, vacuum_cost_delay, VacuumCostPageMiss, VacuumCostPageDirty, VacuumCostPageHit, track_cost_delay_timing ? $("yes") : $("no"));
}

/**
 * Store the cost-based vacuum delay parameters in the shared memory so that
 * parallel vacuum workers can consume them (see
 * parallel_vacuum_update_shared_delay_params()).
 */
export function parallel_vacuum_propagate_shared_delay_params(): void {
  // Quick return if the leader process is not sharing the delay parameters.
  if (pv_shared_cost_params === null) {
    return;
  }
  // Check if any delay parameters have changed. We can read them without
  // locks as only the leader can modify them.
  if (vacuum_cost_delay === pv_shared_cost_params.cost_delay && vacuum_cost_limit === pv_shared_cost_params.cost_limit && VacuumCostPageDirty === pv_shared_cost_params.cost_page_dirty && VacuumCostPageHit === pv_shared_cost_params.cost_page_hit && VacuumCostPageMiss === pv_shared_cost_params.cost_page_miss && track_cost_delay_timing === pv_shared_cost_params.track_cost_delay_timing) {
    return;
  }
  // Update the shared delay parameters
  spinOn(pv_shared_cost_params.$m, pv_shared_cost_params.$o + 4);
  parallel_vacuum_set_cost_parameters(pv_shared_cost_params);
  spinOff(pv_shared_cost_params.$m, pv_shared_cost_params.$o + 4);
  // Increment the generation of the parameters, i.e. let parallel workers
  // know that they should re-read shared cost params.
  pg_atomic_fetch_add_u32(pv_shared_cost_params, 1);
}

/**
 * Reload the configuration file if requested, and refresh the cost-based
 * delay parameters of an autovacuum worker running a parallel vacuum
 * (leader), propagating any change to its parallel workers.
 */
export function parallel_vacuum_refresh_cost_params(): void {
  // Quick return if the leader is not sharing the delay parameters with
  // parallel workers.
  if (pv_shared_cost_params === null) {
    return;
  }
  if (ConfigReloadPending) {
    set_ConfigReloadPending(0);
    ProcessConfigFile(PGC_SIGHUP);
    // This re-divides the cost limit too
    VacuumUpdateCosts();
  } else {
    // The number of workers sharing the cost limit may have changed
    AutoVacuumUpdateCostLimit();
  }
  parallel_vacuum_propagate_shared_delay_params();
}

/**
 * Compute the number of parallel worker processes to request.  Both index
 * vacuum and index cleanup can be executed with parallel workers.
 * The index is eligible for parallel vacuum iff its size is greater than
 * min_parallel_index_scan_size as invoking workers for very small indexes
 * can hurt performance.
 *
 * nrequested is the number of parallel workers that user requested.  If
 * nrequested is 0, we compute the parallel degree based on nindexes, that is
 * the number of indexes that support parallel vacuum.  This function also
 * sets will_parallel_vacuum to remember indexes that participate in parallel
 * vacuum.
 */
export function parallel_vacuum_compute_workers(indrels: Arr<RelationData>, nindexes: number, nrequested: number, will_parallel_vacuum: Arr<boolean>): number {
  let nindexes_parallel: number = 0;
  let nindexes_parallel_bulkdel: number = 0;
  let nindexes_parallel_cleanup: number = 0;
  let parallel_workers: number = 0;
  let max_workers: number = 0;
  max_workers = MyBackendType === B_AUTOVAC_WORKER ? autovacuum_max_parallel_workers : max_parallel_maintenance_workers;
  // We don't allow performing parallel operation in standalone backend or
  // when parallelism is disabled.
  if (!IsUnderPostmaster || max_workers === 0) {
    return 0;
  }
  // Compute the number of indexes that can participate in parallel vacuum.
  for (let i: number = 0; i < nindexes; i++) {
    const indrel: RelationData = indrels[i];
    const vacoptions: number = indrel.rd_indam.amparallelvacuumoptions;
    // Skip index that is not a suitable target for parallel index vacuum
    if (vacoptions === VACUUM_OPTION_NO_PARALLEL || RelationGetNumberOfBlocksInFork(indrel, MAIN_FORKNUM) < min_parallel_index_scan_size >>> 0) {
      continue;
    }
    will_parallel_vacuum[i] = true;
    if ((vacoptions & VACUUM_OPTION_PARALLEL_BULKDEL) !== 0) {
      nindexes_parallel_bulkdel++;
    }
    if ((vacoptions & VACUUM_OPTION_PARALLEL_CLEANUP) !== 0 || (vacoptions & VACUUM_OPTION_PARALLEL_COND_CLEANUP) !== 0) {
      nindexes_parallel_cleanup++;
    }
  }
  nindexes_parallel = nindexes_parallel_bulkdel > nindexes_parallel_cleanup ? nindexes_parallel_bulkdel : nindexes_parallel_cleanup;
  // The leader process takes one index
  nindexes_parallel--;
  // No index supports parallel vacuum
  if (nindexes_parallel <= 0) {
    return 0;
  }
  // Compute the parallel degree
  parallel_workers = nrequested > 0 ? nrequested < nindexes_parallel ? nrequested : nindexes_parallel : nindexes_parallel;
  // Cap by GUC variable
  parallel_workers = parallel_workers < max_workers ? parallel_workers : max_workers;
  return parallel_workers;
}

/**
 * Perform index vacuum or index cleanup with parallel workers.  This function
 * must be used by the parallel vacuum leader process.
 *
 * If wstats is not NULL, the parallel worker statistics are updated.
 */
export function parallel_vacuum_process_all_indexes(pvs: ParallelVacuumState, num_index_scans: number, vacuum: boolean, wstats: PVWorkerStats): void {
  let nworkers: number = 0;
  let new_status: number = 0;
  if (vacuum) {
    new_status = PARALLEL_INDVAC_STATUS_NEED_BULKDELETE;
    // Determine the number of parallel workers to launch
    nworkers = pvs.nindexes_parallel_bulkdel;
  } else {
    new_status = PARALLEL_INDVAC_STATUS_NEED_CLEANUP;
    // Determine the number of parallel workers to launch
    nworkers = pvs.nindexes_parallel_cleanup;
    // Add conditionally parallel-aware indexes if in the first time call
    if (num_index_scans === 0) {
      nworkers += pvs.nindexes_parallel_condcleanup;
    }
  }
  // The leader process will participate
  nworkers--;
  // It is possible that parallel context is initialized with fewer workers
  // than the number of indexes that need a separate worker in the current
  // phase, so we need to consider it.  See
  // parallel_vacuum_compute_workers().
  nworkers = nworkers < pvs.pcxt.nworkers ? nworkers : pvs.pcxt.nworkers;
  // Update the statistics, if we asked to
  if (wstats !== null && nworkers > 0) {
    wstats.nplanned += nworkers;
  }
  // Set index vacuum status and mark whether parallel vacuum worker can
  // process it.
  for (let i: number = 0; i < pvs.nindexes; i++) {
    const indstats: PVIndStats = PVIndStats.at(pvs.indstats, i);
    indstats.status = new_status;
    indstats.parallel_workers_can_process = pvs.will_parallel_vacuum[i] && parallel_vacuum_index_is_parallel_safe(pvs.indrels[i], num_index_scans, vacuum);
  }
  // Reset the parallel index processing and progress counters
  pg_atomic_write_u32(pvs.shared.idx, 0);
  // Setup the shared cost-based vacuum delay and launch workers
  if (nworkers > 0) {
    // Reinitialize parallel context to relaunch parallel workers
    if (num_index_scans > 0) {
      ReinitializeParallelDSM(pvs.pcxt);
    }
    // Set up shared cost balance and the number of active workers for
    // vacuum delay.  We need to do this before launching workers as
    // otherwise, they might not see the updated values for these
    // parameters.
    pg_atomic_write_u32(pvs.shared.cost_balance, VacuumCostBalance >>> 0);
    pg_atomic_write_u32(pvs.shared.active_nworkers, 0);
    // The number of workers can vary between bulkdelete and cleanup
    // phase.
    ReinitializeParallelWorkers(pvs.pcxt, nworkers);
    LaunchParallelWorkers(pvs.pcxt);
    if (pvs.pcxt.nworkers_launched > 0) {
      // Reset the local cost values for leader backend as we have
      // already accumulated the remaining balance of heap.
      set_VacuumCostBalance(0);
      set_VacuumCostBalanceLocal(0);
      // Enable shared cost balance for leader backend
      set_VacuumSharedCostBalance(pvs.shared.cost_balance);
      set_VacuumActiveNWorkers(pvs.shared.active_nworkers);
      // Update the statistics, if we asked to
      if (wstats !== null) {
        wstats.nlaunched += pvs.pcxt.nworkers_launched;
      }
    }
    if (vacuum) {
      ereport(pvs.shared.elevel, $c, 961, 'parallel_vacuum_process_all_indexes')?.(errmsg(pvs.pcxt.nworkers_launched === 1 ? "launched %d parallel vacuum worker for index vacuuming (planned: %d)" : "launched %d parallel vacuum workers for index vacuuming (planned: %d)", pvs.pcxt.nworkers_launched, nworkers));
    } else {
      ereport(pvs.shared.elevel, $c, 967, 'parallel_vacuum_process_all_indexes')?.(errmsg(pvs.pcxt.nworkers_launched === 1 ? "launched %d parallel vacuum worker for index cleanup (planned: %d)" : "launched %d parallel vacuum workers for index cleanup (planned: %d)", pvs.pcxt.nworkers_launched, nworkers));
    }
  }
  // Vacuum the indexes that can be processed by only leader process
  parallel_vacuum_process_unsafe_indexes(pvs);
  // Join as a parallel worker.  The leader vacuums alone processes all
  // parallel-safe indexes in the case where no workers are launched.
  parallel_vacuum_process_safe_indexes(pvs);
  // Next, accumulate buffer and WAL usage.  (This must wait for the workers
  // to finish, or we might get incomplete data.)
  if (nworkers > 0) {
    // Wait for all vacuum workers to finish
    WaitForParallelWorkersToFinish(pvs.pcxt);
    for (let i: number = 0; i < pvs.pcxt.nworkers_launched; i++) {
      InstrAccumParallelQuery(BufferUsage.at(pvs.buffer_usage, i), WalUsage.at(pvs.wal_usage, i));
    }
  }
  // Reset all index status back to initial (while checking that we have
  // vacuumed all indexes).
  for (let i: number = 0; i < pvs.nindexes; i++) {
    const indstats: PVIndStats = PVIndStats.at(pvs.indstats, i);
    if (indstats.status !== PARALLEL_INDVAC_STATUS_COMPLETED) {
      throw elog(21, $c, 1005, 'parallel_vacuum_process_all_indexes')("parallel index vacuum on index \"%s\" is not completed", pvs.indrels[i].rd_rel.relname.data);
    }
    indstats.status = PARALLEL_INDVAC_STATUS_INITIAL;
  }
  // Carry the shared balance value to heap scan and disable shared costing
  if (VacuumSharedCostBalance) {
    set_VacuumCostBalance(pg_atomic_read_u32(VacuumSharedCostBalance) | 0);
    set_VacuumSharedCostBalance(null);
    set_VacuumActiveNWorkers(null);
  }
}

/**
 * Index vacuum/cleanup routine used by the leader process and parallel
 * vacuum worker processes to vacuum the indexes in parallel.
 */
export function parallel_vacuum_process_safe_indexes(pvs: ParallelVacuumState): void {
  // Increment the active worker count if we are able to launch any worker.
  if (VacuumActiveNWorkers) {
    pg_atomic_add_fetch_u32(VacuumActiveNWorkers, 1);
  }
  // Loop until all indexes are vacuumed
  for (;;) {
    let idx: number = 0;
    let indstats: PVIndStats = null;
    // Get an index number to process
    idx = pg_atomic_fetch_add_u32(pvs.shared.idx, 1) | 0;
    // Done for all indexes?
    if (idx >= pvs.nindexes) {
      break;
    }
    indstats = PVIndStats.at(pvs.indstats, idx);
    // Skip vacuuming index that is unsafe for workers or has an
    // unsuitable target for parallel index vacuum (this is vacuumed in
    // parallel_vacuum_process_unsafe_indexes() by the leader).
    if (!indstats.parallel_workers_can_process) {
      continue;
    }
    // Do vacuum or cleanup of the index
    parallel_vacuum_process_one_index(pvs, pvs.indrels[idx], indstats);
  }
  // We have completed the index vacuum so decrement the active worker
  // count.
  if (VacuumActiveNWorkers) {
    pg_atomic_sub_fetch_u32(VacuumActiveNWorkers, 1);
  }
}

/**
 * Perform parallel vacuuming of indexes in leader process.
 *
 * Handles index vacuuming (or index cleanup) for indexes that are not
 * parallel safe.  It's possible that this will vary for a given index, based
 * on details like whether we're performing index cleanup right now.
 *
 * Also performs vacuuming of smaller indexes that fell under the size cutoff
 * enforced by parallel_vacuum_compute_workers().
 */
export function parallel_vacuum_process_unsafe_indexes(pvs: ParallelVacuumState): void {
  // Increment the active worker count if we are able to launch any worker.
  if (VacuumActiveNWorkers) {
    pg_atomic_add_fetch_u32(VacuumActiveNWorkers, 1);
  }
  for (let i: number = 0; i < pvs.nindexes; i++) {
    const indstats: PVIndStats = PVIndStats.at(pvs.indstats, i);
    // Skip, indexes that are safe for workers
    if (indstats.parallel_workers_can_process) {
      continue;
    }
    // Do vacuum or cleanup of the index
    parallel_vacuum_process_one_index(pvs, pvs.indrels[i], indstats);
  }
  // We have completed the index vacuum so decrement the active worker
  // count.
  if (VacuumActiveNWorkers) {
    pg_atomic_sub_fetch_u32(VacuumActiveNWorkers, 1);
  }
}

/**
 * Vacuum or cleanup index either by leader process or by one of the worker
 * process.  After vacuuming the index this function copies the index
 * statistics returned from ambulkdelete and amvacuumcleanup to the DSM
 * segment.
 */
export function parallel_vacuum_process_one_index(pvs: ParallelVacuumState, indrel: RelationData, indstats: PVIndStats): void {
  let istat: IndexBulkDeleteResult = null;
  let istat_res: IndexBulkDeleteResult = null;
  // Update the pointer to the corresponding bulk-deletion result if someone
  // has already updated it
  if (indstats.istat_updated) {
    istat = indstats.istat;
  }
  const ivinfo = new IndexVacuumInfo();
  ivinfo.index = indrel;
  ivinfo.heaprel = pvs.heaprel;
  ivinfo.analyze_only = false;
  ivinfo.is_autovacuum = pvs.shared.is_autovacuum;
  ivinfo.report_progress = false;
  ivinfo.message_level = DEBUG2;
  ivinfo.estimated_count = pvs.shared.estimated_count;
  ivinfo.num_heap_tuples = pvs.shared.reltuples;
  ivinfo.strategy = pvs.bstrategy;
  // Update error traceback information
  pvs.indname = pstrdup(indrel.rd_rel.relname.data);
  pvs.status = indstats.status;
  switch (indstats.status) {
    case PARALLEL_INDVAC_STATUS_NEED_BULKDELETE:
      istat_res = vac_bulkdel_one_index(ivinfo, istat, pvs.dead_items, pvs.shared.dead_items_info);
      break;
    case PARALLEL_INDVAC_STATUS_NEED_CLEANUP:
      istat_res = vac_cleanup_one_index(ivinfo, istat);
      break;
    default:
      throw elog(21, $c, 1156, 'parallel_vacuum_process_one_index')("unexpected parallel vacuum index status %d for index \"%s\"", indstats.status, indrel.rd_rel.relname.data);
  }
  // Copy the index bulk-deletion result returned from ambulkdelete and
  // amvacuumcleanup to the DSM segment if it's the first cycle because they
  // allocate locally and it's possible that an index will be vacuumed by a
  // different vacuum process the next cycle.  Copying the result normally
  // happens only the first time an index is vacuumed.  For any additional
  // vacuum pass, we directly point to the result on the DSM segment and
  // pass it to vacuum index APIs so that workers can update it directly.
  //
  // Since all vacuum workers write the bulk-deletion result at different
  // slots we can write them without locking.
  if (!indstats.istat_updated && istat_res !== null) {
    memcpy(indstats.istat, istat_res, IndexBulkDeleteResult.$size);
    indstats.istat_updated = true;
    // Free the locally-allocated bulk-deletion result
    pfree(istat_res);
  }
  // Update the status to completed. No need to lock here since each worker
  // touches different indexes.
  indstats.status = PARALLEL_INDVAC_STATUS_COMPLETED;
  // Reset error traceback information
  pvs.status = PARALLEL_INDVAC_STATUS_COMPLETED;
  pfree(pvs.indname);
  pvs.indname = null;
  // Call the parallel variant of pgstat_progress_incr_param so workers can
  // report progress of index vacuum to the leader.
  pgstat_progress_parallel_incr_param(PROGRESS_VACUUM_INDEXES_PROCESSED, 1n);
}

/**
 * Returns false, if the given index can't participate in the next execution of
 * parallel index vacuum or parallel index cleanup.
 */
export function parallel_vacuum_index_is_parallel_safe(indrel: RelationData, num_index_scans: number, vacuum: boolean): boolean {
  let vacoptions: number = 0;
  vacoptions = indrel.rd_indam.amparallelvacuumoptions;
  // In parallel vacuum case, check if it supports parallel bulk-deletion
  if (vacuum) {
    return (vacoptions & VACUUM_OPTION_PARALLEL_BULKDEL) !== 0;
  }
  // Not safe, if the index does not support parallel cleanup
  if ((vacoptions & VACUUM_OPTION_PARALLEL_CLEANUP) === 0 && (vacoptions & VACUUM_OPTION_PARALLEL_COND_CLEANUP) === 0) {
    return false;
  }
  // Not safe, if the index supports parallel cleanup conditionally, but we
  // have already processed the index (for bulkdelete).  We do this to avoid
  // the need to invoke workers when parallel index cleanup doesn't need to
  // scan the index.  See the comments for option
  // VACUUM_OPTION_PARALLEL_COND_CLEANUP to know when indexes support
  // parallel cleanup conditionally.
  if (num_index_scans > 0 && (vacoptions & VACUUM_OPTION_PARALLEL_COND_CLEANUP) !== 0) {
    return false;
  }
  return true;
}

/**
 * Perform work within a launched parallel process.
 *
 * Since parallel vacuum workers perform only index vacuum or index cleanup,
 * we don't need to report progress information.
 */
export function parallel_vacuum_main(seg: dsm_segment, toc: shm_toc): void {
  let rel: RelationData = null;
  const indrels = [null] as Arr<Arr<RelationData>>;
  let indstats: PVIndStats = null;
  let shared: PVShared = null;
  let dead_items: TidStore = null;
  let buffer_usage: BufferUsage = null;
  let wal_usage: WalUsage = null;
  const nindexes = [0];
  let sharedquery: Ptr = null;
  // A parallel vacuum worker carries only the PROC_IN_VACUUM flag. The
  // leader, whether it's a backend running a VACUUM command or an
  // autovacuum worker, sets PROC_IN_VACUUM when it starts vacuuming the
  // table, and the worker inherits the flag by importing the leader's
  // snapshot (see ProcArrayInstallRestoredXmin). The leader's other flags
  // don't reach the worker: the snapshot import copies only the
  // PROC_XMIN_FLAGS bits, so PROC_VACUUM_FOR_WRAPAROUND isn't carried over,
  // and PROC_IS_AUTOVACUUM is never set on the worker in the first place
  // since parallel workers run as regular background workers, not
  // autovacuum workers.
  elog(14, $c, 1271, 'parallel_vacuum_main')?.("starting parallel vacuum worker");
  // Used by tests to hold a worker while it is attached to its leader
  if (testing) {
    InjectionPointRun($("parallel-vacuum-worker-start"), null);
  }
  shared = PVShared.of(shm_toc_lookup(toc, 1n, false));
  // Set debug_query_string for individual workers
  sharedquery = shm_toc_lookup(toc, 2n, true);
  set_debug_query_string(sharedquery);
  pgstat_report_activity(STATE_RUNNING, debug_query_string);
  // Track query ID
  pgstat_report_query_id(shared.queryid, false);
  // Open table.  The lock mode is the same as the leader process.  It's
  // okay because the lock mode does not conflict among the parallel
  // workers.
  rel = table_open(shared.relid, ShareUpdateExclusiveLock);
  // Open all indexes. indrels are sorted in order by OID, which should be
  // matched to the leader's one.
  vac_open_indexes(rel, RowExclusiveLock, nindexes, indrels);
  // Apply the desired value of maintenance_work_mem within this process.
  // Really we should use SetConfigOption() to change a GUC, but since we're
  // already in parallel mode guc.c would complain about that.  Fortunately,
  // by the same token guc.c will not let any user-defined code change it.
  // So just avert your eyes while we do this:
  if (shared.maintenance_work_mem_worker > 0) {
    set_maintenance_work_mem(shared.maintenance_work_mem_worker);
  }
  // Set index statistics
  indstats = PVIndStats.of(shm_toc_lookup(toc, 5n, false));
  // Find dead_items in shared memory
  dead_items = TidStoreAttach(shared.dead_items_dsa_handle, shared.dead_items_handle);
  // Set cost-based vacuum delay
  if (shared.is_autovacuum) {
    // Parallel autovacuum workers initialize cost-based delay parameters
    // from the leader's shared state rather than GUC defaults, because
    // the leader may have applied per-table or autovacuum-specific
    // overrides. pv_shared_cost_params must be set before calling
    // parallel_vacuum_update_shared_delay_params().
    pv_shared_cost_params = shared.cost_params;
    parallel_vacuum_update_shared_delay_params();
  } else {
    VacuumUpdateCosts();
  }
  set_VacuumCostBalance(0);
  set_VacuumCostBalanceLocal(0);
  set_VacuumSharedCostBalance(shared.cost_balance);
  set_VacuumActiveNWorkers(shared.active_nworkers);
  const pvs = new ParallelVacuumState();
  // Set parallel vacuum state
  pvs.indrels = indrels[0];
  pvs.nindexes = nindexes[0];
  pvs.indstats = indstats;
  pvs.shared = shared;
  pvs.dead_items = dead_items;
  pvs.relnamespace = get_namespace_name(rel.rd_rel.relnamespace);
  pvs.relname = pstrdup(rel.rd_rel.relname.data);
  pvs.heaprel = rel;
  // These fields will be filled during index vacuum or cleanup
  pvs.indname = null;
  pvs.status = PARALLEL_INDVAC_STATUS_INITIAL;
  // Each parallel VACUUM worker gets its own access strategy.
  pvs.bstrategy = GetAccessStrategyWithSize(BAS_VACUUM, shared.ring_nbuffers * Math.trunc(BLCKSZ / 1024));
  const errcallback = new ErrorContextCallback();
  // Setup error traceback support for ereport()
  errcallback.callback = parallel_vacuum_error_callback;
  errcallback.arg = pvs;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // Prepare to track buffer usage during parallel execution
  InstrStartParallelQuery();
  // Process indexes to perform vacuum/cleanup
  parallel_vacuum_process_safe_indexes(pvs);
  // Report buffer/WAL usage during parallel execution
  buffer_usage = BufferUsage.of(shm_toc_lookup(toc, 3n, false));
  wal_usage = WalUsage.of(shm_toc_lookup(toc, 4n, false));
  InstrEndParallelQuery(BufferUsage.at(buffer_usage, ParallelWorkerNumber), WalUsage.at(wal_usage, ParallelWorkerNumber));
  // Report any remaining cost-based vacuum delay time
  if (parallel_vacuum_worker_delay_ns > 0n) {
    pgstat_progress_parallel_incr_param(PROGRESS_VACUUM_DELAY_TIME, parallel_vacuum_worker_delay_ns);
  }
  TidStoreDetach(dead_items);
  // Pop the error context stack
  set_error_context_stack(errcallback.previous);
  vac_close_indexes(nindexes[0], indrels[0], RowExclusiveLock);
  table_close(rel, ShareUpdateExclusiveLock);
  FreeAccessStrategy(pvs.bstrategy);
  if (shared.is_autovacuum) {
    pv_shared_cost_params = null;
  }
}

/**
 * Error context callback for errors occurring during parallel index vacuum.
 * The error context messages should match the messages set in the lazy vacuum
 * error context.  If you change this function, change vacuum_error_callback()
 * as well.
 */
export function parallel_vacuum_error_callback(arg: any): void {
  const errinfo: ParallelVacuumState = arg;
  switch (errinfo.status) {
    case PARALLEL_INDVAC_STATUS_NEED_BULKDELETE:
      errcontext_msg("while vacuuming index \"%s\" of relation \"%s.%s\"", errinfo.indname, errinfo.relnamespace, errinfo.relname);
      break;
    case PARALLEL_INDVAC_STATUS_NEED_CLEANUP:
      errcontext_msg("while cleaning up index \"%s\" of relation \"%s.%s\"", errinfo.indname, errinfo.relnamespace, errinfo.relname);
      break;
    case PARALLEL_INDVAC_STATUS_INITIAL:
    case PARALLEL_INDVAC_STATUS_COMPLETED:
    default:
      return;
  }
}

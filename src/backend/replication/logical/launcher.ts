// launcher.c
//    PostgreSQL logical replication worker launcher process
//
// Copyright (c) 2016-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/replication/logical/launcher.c
//
// NOTES
//   This module contains the logical replication worker launcher which
//   uses the background worker infrastructure to start the logical
//   replication workers for every enabled subscription.
import { heap_getnext } from '../../access/heap/heapam.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { table_beginscan_catalog } from '../../access/table/tableam.ts';
import { CommitTransactionCommand, StartTransactionCommand } from '../../access/transam/xact.ts';
import { wal_retrieve_retry_interval } from '../../access/transam/xlog.ts';
import { dshash_attach, dshash_create, dshash_delete_key, dshash_find, dshash_find_or_insert_extended, dshash_get_hash_table_handle, dshash_memcmp, dshash_memcpy, dshash_memhash, dshash_release_lock } from '../../lib/dshash.ts';
import { lappend, list_append_unique_oid, list_copy, list_free, list_member_oid } from '../../nodes/list.ts';
import { BackgroundWorkerInitializeConnection, BackgroundWorkerUnblockSignals, GetBackgroundWorkerPid, RegisterBackgroundWorker, RegisterDynamicBackgroundWorker } from '../../postmaster/bgworker.ts';
import { ConfigReloadPending, SignalHandlerForConfigReload, set_ConfigReloadPending } from '../../postmaster/interrupt.ts';
import { pa_detach_all_error_mq } from './applyparallelworker.ts';
import { max_active_replication_origins } from './origin.ts';
import { InitializingApplyWorker, LogRepWorkerWalRcvConn } from './worker.ts';
import { MyReplicationSlot, ReplicationSlotAcquire, ReplicationSlotCreate, ReplicationSlotDropAcquired, ReplicationSlotMarkDirty, ReplicationSlotSave, ReplicationSlotsComputeRequiredXmin, SearchNamedReplicationSlot } from '../slot.ts';
import { WalReceiverFunctions, wal_receiver_timeout } from '../walreceiver.ts';
import { FileSetDeleteAll } from '../../storage/file/fileset.ts';
import { before_shmem_exit } from '../../storage/ipc/ipc.ts';
import { ResetLatch, SetLatch, WaitLatch } from '../../storage/ipc/latch.ts';
import { GetOldestSafeDecodingTransactionId, IsBackendPid } from '../../storage/ipc/procarray.ts';
import { shm_mq_detach } from '../../storage/ipc/shm_mq.ts';
import { ShmemRequestStructWithOpts } from '../../storage/ipc/shmem.ts';
import { LockReleaseAll } from '../../storage/lmgr/lock.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { MyProc } from '../../storage/lmgr/proc.ts';
import { GetCurrentTimestamp, TimestampDifferenceExceeds, TimestampDifferenceMilliseconds } from '../../utils/adt/timestamp.ts';
import { cstring_to_text } from '../../utils/adt/varlena.ts';
import { errcode, errhint, errmsg, errmsg_internal } from '../../utils/error/elog.ts';
import { InitMaterializedSRF } from '../../utils/fmgr/funcapi.ts';
import { IsBinaryUpgrade, MyLatch, MyProcPid } from '../../utils/init/globals.ts';
import { ProcessConfigFile } from '../../utils/misc/guc-file.ts';
import { dsa_attach, dsa_create_ext, dsa_get_handle, dsa_pin, dsa_pin_mapping } from '../../utils/mmgr/dsa.ts';
import { CurrentMemoryContext, MemoryContextDelete, TopMemoryContext, add_size, mul_size, pstrdup } from '../../utils/mmgr/mcxt.ts';
import { tuplestore_putvalues } from '../../utils/sort/tuplestore.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../../include/access/sdir.ts';
import { table_endscan } from '../../../include/access/tableam.inline.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { TransactionIdPrecedes, TransactionIdPrecedesOrEquals } from '../../../include/access/transam.inline.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { FormData_pg_subscription, Subscription } from '../../../include/catalog/pg_subscription.ts';
import { SubscriptionRelationId } from '../../../include/catalog/pg_subscription_d.ts';
import { SUBREL_STATE_UNKNOWN } from '../../../include/catalog/pg_subscription_rel_d.ts';
import { DSHASH_HANDLE_INVALID, dshash_parameters } from '../../../include/lib/dshash.ts';
import { InvalidPid } from '../../../include/miscadmin.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { MAXPGPATH } from '../../../include/pg_config_manual.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { BGWH_STOPPED, BGWORKER_BACKEND_DATABASE_CONNECTION, BGWORKER_SHMEM_ACCESS, BGW_MAXLEN, BGW_NEVER_RESTART, BackgroundWorker, BgWorkerStart_RecoveryFinished } from '../../../include/postmaster/bgworker.ts';
import { RS_PERSISTENT } from '../../../include/replication/slot.ts';
import { LogicalRepWorker, WORKERTYPE_APPLY, WORKERTYPE_PARALLEL_APPLY, WORKERTYPE_SEQUENCESYNC, WORKERTYPE_TABLESYNC, WORKERTYPE_UNKNOWN } from '../../../include/replication/worker_internal.ts';
import { am_leader_apply_worker } from '../../../include/replication/worker_internal.inline.ts';
import { DSM_HANDLE_INVALID } from '../../../include/storage/dsm_impl.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { DEFAULT_LOCKMETHOD } from '../../../include/storage/locktag.ts';
import { LWLockPadded, LWTRANCHE_LAUNCHER_DSA, LWTRANCHE_LAUNCHER_HASH, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_TIMEOUT } from '../../../include/storage/waiteventset.ts';
import { SIGHUP, SIGTERM, SIGUSR1, SIGUSR2 } from '../../../include/system.ts';
import { DSA_HANDLE_INVALID } from '../../../include/utils/dsa.ts';
import { PGC_SIGHUP } from '../../../include/utils/guc.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { LSNGetDatum } from '../../../include/utils/pg_lsn.inline.ts';
import { TimestampTzGetDatum } from '../../../include/utils/timestamp.inline.ts';
import { WAIT_EVENT_BGWORKER_SHUTDOWN, WAIT_EVENT_BGWORKER_STARTUP, WAIT_EVENT_LOGICAL_LAUNCHER_MAIN } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Datum, Mem, Ptr, View, alignDown, allocator, asView, globalRef, memcpy, memset, newArray, padArray, poke, refAt, reserve, reserved, scalarBox, setArr, signed64, struct, typed, viewRef } from '../../../runtime/c.ts';
import { DatumGetObjectId, Int32GetDatum, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, SpinLockAcquire, SpinLockInit, SpinLockRelease, kill, pqsignal_be, spinOff, spinOn } from '../../../runtime/process.ts';
import type { dshash_table } from '../../lib/dshash.ts';
import type { BackgroundWorkerHandle } from '../../postmaster/bgworker.ts';
import type { dsa_area } from '../../utils/mmgr/dsa.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TableScanDescData } from '../../../include/access/relscan.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { dshash_table_handle } from '../../../include/lib/dshash.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BgwHandleStatus } from '../../../include/postmaster/bgworker.ts';
import type { LogicalRepWorkerType, ParallelApplyWorkerInfo } from '../../../include/replication/worker_internal.ts';
import type { dsm_handle } from '../../../include/storage/dsm_impl.ts';
import type { dsa_handle } from '../../../include/utils/dsa.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const DEFAULT_NAPTIME_PER_CYCLE = 180000;

export class LogicalRepCtxStruct extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get launcher_pid(): number { return this.$m.getI32(this.$o); }
  set launcher_pid(v: number) { this.$m.setI32(this.$o, v); }
  get last_start_dsa(): dsa_handle { return this.$m.getU32(this.$o + 4); }
  set last_start_dsa(v: dsa_handle) { this.$m.setU32(this.$o + 4, v); }
  get last_start_dsh(): dshash_table_handle { return this.$m.getU32(this.$o + 8); }
  set last_start_dsh(v: dshash_table_handle) { this.$m.setU32(this.$o + 8, v); }
  get workers(): LogicalRepWorker { return new LogicalRepWorker(this.$m, this.$o + 16); }
  set workers(v: LogicalRepWorker) { setArr(this.workers, v, -1); }
  static of(p: any): LogicalRepCtxStruct { return p === null || p.constructor === LogicalRepCtxStruct ? p : p.$m !== undefined ? new LogicalRepCtxStruct(p.$m, p.$o) : asView(LogicalRepCtxStruct, p); }
  static at(p: Ptr, i: number): LogicalRepCtxStruct { return new LogicalRepCtxStruct(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): LogicalRepCtxStruct { return new LogicalRepCtxStruct(p.$m, p.$o + n); }
  static alloc(n: number = 16): LogicalRepCtxStruct { const o = reserve(n); return new LogicalRepCtxStruct(reserved, o); }
  static palloc(n: number = 16): LogicalRepCtxStruct { const o = allocator.take(allocator.current(), n); return new LogicalRepCtxStruct(reserved, o); }
  static $size = 16;
}

/** an entry in the last-start-times shared hash table */
export class LauncherLastStartTimesEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** OID of logrep subscription (hash key) */
  get subid(): Oid { return this.$m.getU32(this.$o); }
  set subid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** last time its apply worker was started */
  get last_start_time(): TimestampTz { return this.$m.getI64(this.$o + 8); }
  set last_start_time(v: TimestampTz) { this.$m.setI64(this.$o + 8, v); }
  static of(p: any): LauncherLastStartTimesEntry { return p === null || p.constructor === LauncherLastStartTimesEntry ? p : p.$m !== undefined ? new LauncherLastStartTimesEntry(p.$m, p.$o) : asView(LauncherLastStartTimesEntry, p); }
  static at(p: Ptr, i: number): LauncherLastStartTimesEntry { return new LauncherLastStartTimesEntry(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): LauncherLastStartTimesEntry { return new LauncherLastStartTimesEntry(p.$m, p.$o + n); }
  static alloc(n: number = 16): LauncherLastStartTimesEntry { const o = reserve(n); return new LauncherLastStartTimesEntry(reserved, o); }
  static palloc(n: number = 16): LauncherLastStartTimesEntry { const o = allocator.take(allocator.current(), n); return new LauncherLastStartTimesEntry(reserved, o); }
  static $size = 16;
}

/** For error reports. */
const $c = 'launcher.c';

// max sleep time between cycles (3min)
// GUC variables
export let max_logical_replication_workers: number = 4;
export function set_max_logical_replication_workers(v: number): number { return (max_logical_replication_workers = v); }

export let max_sync_workers_per_subscription: number = 2;
export function set_max_sync_workers_per_subscription(v: number): number { return (max_sync_workers_per_subscription = v); }

export let max_parallel_apply_workers_per_subscription: number = 2;
export function set_max_parallel_apply_workers_per_subscription(v: number): number { return (max_parallel_apply_workers_per_subscription = v); }

export let MyLogicalRepWorker: LogicalRepWorker = null;
export function set_MyLogicalRepWorker(v: LogicalRepWorker): LogicalRepWorker { return (MyLogicalRepWorker = v); }

// Supervisor process.
// Hash table holding last start times of subscriptions' apply workers.
// Background workers.
export let LogicalRepCtx: LogicalRepCtxStruct = null;
export function set_LogicalRepCtx(v: LogicalRepCtxStruct): LogicalRepCtxStruct { return (LogicalRepCtx = v); }

export const ApplyLauncherShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: ApplyLauncherShmemRequest, init_fn: ApplyLauncherShmemInit });

// an entry in the last-start-times shared hash table
// OID of logrep subscription (hash key)
// last time its apply worker was started
// parameters for the last-start-times shared hash table
export const dsh_params: dshash_parameters = struct(dshash_parameters, { key_size: 4, entry_size: LauncherLastStartTimesEntry.$size, compare_function: dshash_memcmp, hash_function: dshash_memhash, copy_function: dshash_memcpy, tranche_id: LWTRANCHE_LAUNCHER_HASH });

export let last_start_times_dsa: dsa_area = null;
export function set_last_start_times_dsa(v: dsa_area): dsa_area { return (last_start_times_dsa = v); }

export let last_start_times: dshash_table = null;
export function set_last_start_times(v: dshash_table): dshash_table { return (last_start_times = v); }

export let on_commit_launcher_wakeup: boolean = false;
export function set_on_commit_launcher_wakeup(v: boolean): boolean { return (on_commit_launcher_wakeup = v); }

/**
 * Load the list of subscriptions.
 *
 * Only the fields interesting for worker start/stop functions are filled for
 * each subscription.
 */
export function get_subscription_list(): List {
  let res: List = null;
  let rel: RelationData = null;
  let scan: TableScanDescData = null;
  let tup: HeapTupleData = null;
  let resultcxt: MemoryContextData = null;
  // This is the context that we will allocate our output data in
  resultcxt = CurrentMemoryContext;
  // Start a transaction so we can access pg_subscription.
  StartTransactionCommand();
  rel = table_open(SubscriptionRelationId, AccessShareLock);
  scan = table_beginscan_catalog(rel, 0, null);
  while ((tup = heap_getnext(scan, ForwardScanDirection)) !== null) {
    const subform: FormData_pg_subscription = FormData_pg_subscription.of(GETSTRUCT(tup));
    let sub: Subscription = null;
    let oldcxt: MemoryContextData = null;
    // Allocate our results in the caller's context, not the
    // transaction's. We do this inside the loop, and restore the original
    // context at the end, so that leaky things like heap_getnext() are
    // not called in a potentially long-lived context.
    oldcxt = MemoryContextSwitchTo(resultcxt);
    sub = new Subscription();
    sub.oid = subform.oid;
    sub.dbid = subform.subdbid;
    sub.owner = subform.subowner;
    sub.enabled = subform.subenabled;
    sub.name = pstrdup(subform.subname.data);
    sub.retaindeadtuples = subform.subretaindeadtuples;
    sub.retentionactive = subform.subretentionactive;
    // We don't fill fields we are not interested in.
    res = lappend(res, sub);
    MemoryContextSwitchTo(oldcxt);
  }
  table_endscan(scan);
  table_close(rel, AccessShareLock);
  CommitTransactionCommand();
  return res;
}

/**
 * Wait for a background worker to start up and attach to the shmem context.
 *
 * This is only needed for cleaning up the shared memory in case the worker
 * fails to attach.
 *
 * Returns whether the attach was successful.
 */
export function WaitForReplicationWorkerAttach(worker: LogicalRepWorker, generation: number, handle: BackgroundWorkerHandle): boolean {
  let result: boolean = false;
  let dropped_latch: boolean = false;
  for (;;) {
    let status: BgwHandleStatus = 0;
    const pid = [0];
    let rc: number = 0;
    CHECK_FOR_INTERRUPTS();
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_SHARED);
    // Worker either died or has started. Return false if died.
    if (!worker.in_use || worker.proc !== null) {
      result = worker.in_use;
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
      break;
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
    // Check if worker has died before attaching, and clean up after it.
    status = GetBackgroundWorkerPid(handle, pid);
    if (status === BGWH_STOPPED) {
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_EXCLUSIVE);
      // Ensure that this was indeed the worker we waited for.
      if (generation === worker.generation) {
        logicalrep_worker_cleanup(worker);
      }
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
      break;
      // result is already false
    }
    // We need timeout because we generally don't get notified via latch
    // about the worker attach.  But we don't expect to have to wait long.
    rc = WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, 10, WAIT_EVENT_BGWORKER_STARTUP);
    if (rc & WL_LATCH_SET) {
      ResetLatch(MyLatch);
      CHECK_FOR_INTERRUPTS();
      dropped_latch = true;
    }
  }
  // If we had to clear a latch event in order to wait, be sure to restore
  // it before exiting.  Otherwise caller may miss events.
  if (dropped_latch) {
    SetLatch(MyLatch);
  }
  return result;
}

/**
 * Walks the workers array and searches for one that matches given worker type,
 * subscription id, and relation id.
 *
 * For both apply workers and sequencesync workers, the relid should be set to
 * InvalidOid, as these workers handle changes across all tables and sequences
 * respectively, rather than targeting a specific relation. For tablesync
 * workers, the relid should be set to the OID of the relation being
 * synchronized.
 */
export function logicalrep_worker_find(wtype: LogicalRepWorkerType, subid: Oid, relid: Oid, only_running: boolean): LogicalRepWorker {
  let i: number = 0;
  let res: LogicalRepWorker = null;
  // relid must be valid only for table sync workers
  // Search for an attached worker that matches the specified criteria.
  for (i = 0; i < max_logical_replication_workers; i++) {
    const w: LogicalRepWorker = LogicalRepWorker.at(LogicalRepCtx.workers, i);
    // Skip parallel apply workers.
    if (w.in_use && w.type === WORKERTYPE_PARALLEL_APPLY) {
      continue;
    }
    if (w.in_use && w.subid === subid && w.relid === relid && w.type === wtype && (!only_running || w.proc !== null)) {
      res = w;
      break;
    }
  }
  return res;
}

/**
 * Similar to logicalrep_worker_find(), but returns a list of all workers for
 * the subscription, instead of just one.
 */
export function logicalrep_workers_find(subid: Oid, only_running: boolean, acquire_lock: boolean): List {
  let i: number = 0;
  let res: List = null;
  if (acquire_lock) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_SHARED);
  }
  // Search for attached worker for a given subscription id.
  for (i = 0; i < max_logical_replication_workers; i++) {
    const w: LogicalRepWorker = LogicalRepWorker.at(LogicalRepCtx.workers, i);
    if (w.in_use && w.subid === subid && (!only_running || w.proc !== null)) {
      res = lappend(res, w);
    }
  }
  if (acquire_lock) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
  }
  return res;
}

/**
 * Start new logical replication background worker, if possible.
 *
 * Returns true on success, false on failure.
 */
export function logicalrep_worker_launch(wtype: LogicalRepWorkerType, dbid: Oid, subid: Oid, subname: Ptr, userid: Oid, relid: Oid, subworker_dsm_in: dsm_handle, retain_dead_tuples: boolean): boolean {
  const subworker_dsm = scalarBox("u32", subworker_dsm_in);
  let bgw: BackgroundWorker;
  let bgw_handle = [null] as Arr<BackgroundWorkerHandle>;
  let generation: number = 0;
  let i: number = 0;
  let slot: number = 0;
  let worker: LogicalRepWorker = null;
  let nsyncworkers: number = 0;
  let nparallelapplyworkers: number = 0;
  let now: TimestampTz = 0n;
  let is_tablesync_worker: boolean = false;
  let is_sequencesync_worker: boolean = false;
  let is_parallel_apply_worker: boolean = false;
  bgw = BackgroundWorker.alloc();
  slot = 0;
  worker = null;
  is_tablesync_worker = wtype === WORKERTYPE_TABLESYNC;
  is_sequencesync_worker = wtype === WORKERTYPE_SEQUENCESYNC;
  is_parallel_apply_worker = wtype === WORKERTYPE_PARALLEL_APPLY;
  // Sanity checks:
  // - must be valid worker type
  // - tablesync workers are only ones to have relid
  // - parallel apply worker is the only kind of subworker
  // - The replication slot used in conflict detection is created when
  //   retain_dead_tuples is enabled
  ereport(14, $c, 367, 'logicalrep_worker_launch')?.(errmsg_internal("starting logical replication worker for subscription \"%s\"", subname));
  // Report this after the initial starting message for consistency.
  if (max_active_replication_origins === 0) {
    throw ereport(21, $c, 373, 'logicalrep_worker_launch')(errcode(16581), errmsg("cannot start logical replication workers when \"max_active_replication_origins\" is 0"));
  }
  // We need to do the modification of the shared memory under lock so that
  // we have consistent view.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_EXCLUSIVE);
  retry$again: for (;;) {
    // Find unused worker slot.
    for (i = 0; i < max_logical_replication_workers; i++) {
      const w: LogicalRepWorker = LogicalRepWorker.at(LogicalRepCtx.workers, i);
      if (!w.in_use) {
        worker = w;
        slot = i;
        break;
      }
    }
    nsyncworkers = logicalrep_sync_worker_count(subid);
    now = GetCurrentTimestamp();
    // If we didn't find a free slot, try to do garbage collection.  The
    // reason we do this is because if some worker failed to start up and its
    // parent has crashed while waiting, the in_use state was never cleared.
    if (worker === null || nsyncworkers >= max_sync_workers_per_subscription) {
      let did_cleanup: boolean = false;
      for (i = 0; i < max_logical_replication_workers; i++) {
        const w: LogicalRepWorker = LogicalRepWorker.at(LogicalRepCtx.workers, i);
        // If the worker was marked in use but didn't manage to attach in
        // time, clean it up.
        if (w.in_use && w.proc === null && TimestampDifferenceExceeds(w.launch_time, now, wal_receiver_timeout)) {
          elog(19, $c, 422, 'logicalrep_worker_launch')?.("logical replication worker for subscription %u took too long to start; canceled", w.subid);
          logicalrep_worker_cleanup(w);
          did_cleanup = true;
        }
      }
      if (did_cleanup) {
        continue retry$again;
      }
    }
    // We don't allow to invoke more sync workers once we have reached the
    // sync worker limit per subscription. So, just return silently as we
    // might get here because of an otherwise harmless race condition.
    if ((is_tablesync_worker || is_sequencesync_worker) && nsyncworkers >= max_sync_workers_per_subscription) {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
      return false;
    }
    nparallelapplyworkers = logicalrep_pa_worker_count(subid);
    // Return false if the number of parallel apply workers reached the limit
    // per subscription.
    if (is_parallel_apply_worker && nparallelapplyworkers >= max_parallel_apply_workers_per_subscription) {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
      return false;
    }
    // However if there are no more free worker slots, inform user about it
    // before exiting.
    if (worker === null) {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
      ereport(19, $c, 467, 'logicalrep_worker_launch')?.(errcode(16581), errmsg("out of logical replication worker slots"), errhint("You might need to increase \"%s\".", "max_logical_replication_workers"));
      return false;
    }
    // Prepare the worker slot.
    worker.type = wtype;
    worker.launch_time = now;
    worker.in_use = true;
    worker.generation = worker.generation + 1;
    worker.proc = null;
    worker.dbid = dbid;
    worker.userid = userid;
    worker.subid = subid;
    worker.relid = relid;
    worker.relstate = SUBREL_STATE_UNKNOWN;
    worker.relstate_lsn = InvalidXLogRecPtr;
    worker.stream_fileset = null;
    worker.leader_pid = is_parallel_apply_worker ? MyProcPid : InvalidPid;
    worker.parallel_apply = is_parallel_apply_worker;
    worker.oldest_nonremovable_xid = retain_dead_tuples ? MyReplicationSlot.$m.getU32(MyReplicationSlot.$o + 96 /* data.xmin */) : InvalidTransactionId;
    worker.last_lsn = InvalidXLogRecPtr;
    worker.last_send_time = -9223372036854775808n;
    worker.last_recv_time = -9223372036854775808n;
    worker.reply_lsn = InvalidXLogRecPtr;
    worker.reply_time = -9223372036854775808n;
    worker.last_seqsync_start_time = 0n;
    // Before releasing lock, remember generation for future identification.
    generation = worker.generation;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
    // Register the new dynamic worker.
    memset(bgw, 0, BackgroundWorker.$size);
    bgw.bgw_flags = BGWORKER_SHMEM_ACCESS | BGWORKER_BACKEND_DATABASE_CONNECTION;
    bgw.bgw_start_time = BgWorkerStart_RecoveryFinished;
    pg_snprintf(bgw.bgw_library_name, MAXPGPATH, "postgres");
    switch (worker.type) {
      case WORKERTYPE_APPLY:
        pg_snprintf(bgw.bgw_function_name, BGW_MAXLEN, "ApplyWorkerMain");
        pg_snprintf(bgw.bgw_name, BGW_MAXLEN, "logical replication apply worker for subscription %u", subid);
        pg_snprintf(bgw.bgw_type, BGW_MAXLEN, "logical replication apply worker");
        break;
      case WORKERTYPE_PARALLEL_APPLY:
        pg_snprintf(bgw.bgw_function_name, BGW_MAXLEN, "ParallelApplyWorkerMain");
        pg_snprintf(bgw.bgw_name, BGW_MAXLEN, "logical replication parallel apply worker for subscription %u", subid);
        pg_snprintf(bgw.bgw_type, BGW_MAXLEN, "logical replication parallel worker");
        poke(bgw.bgw_extra, "u32", subworker_dsm[0]);
        break;
      case WORKERTYPE_SEQUENCESYNC:
        pg_snprintf(bgw.bgw_function_name, BGW_MAXLEN, "SequenceSyncWorkerMain");
        pg_snprintf(bgw.bgw_name, BGW_MAXLEN, "logical replication sequencesync worker for subscription %u", subid);
        pg_snprintf(bgw.bgw_type, BGW_MAXLEN, "logical replication sequencesync worker");
        break;
      case WORKERTYPE_TABLESYNC:
        pg_snprintf(bgw.bgw_function_name, BGW_MAXLEN, "TableSyncWorkerMain");
        pg_snprintf(bgw.bgw_name, BGW_MAXLEN, "logical replication tablesync worker for subscription %u sync %u", subid, relid);
        pg_snprintf(bgw.bgw_type, BGW_MAXLEN, "logical replication tablesync worker");
        break;
      case WORKERTYPE_UNKNOWN:
        // Should never happen.
        throw elog(21, $c, 550, 'logicalrep_worker_launch')("unknown worker type");
    }
    bgw.bgw_restart_time = BGW_NEVER_RESTART;
    bgw.bgw_notify_pid = MyProcPid;
    bgw.bgw_main_arg = Int32GetDatum(slot);
    if (!RegisterDynamicBackgroundWorker(bgw, bgw_handle)) {
      // Failed to start worker, so clean up the worker slot.
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_EXCLUSIVE);
      logicalrep_worker_cleanup(worker);
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
      ereport(19, $c, 565, 'logicalrep_worker_launch')?.(errcode(16581), errmsg("out of background worker slots"), errhint("You might need to increase \"%s\".", "max_worker_processes"));
      return false;
    }
    // Now wait until it attaches.
    return WaitForReplicationWorkerAttach(worker, generation, bgw_handle[0]);
  }
}

/**
 * Internal function to stop the worker and wait until it detaches from the
 * slot.
 */
export function logicalrep_worker_stop_internal(worker: LogicalRepWorker, signo: number): void {
  let generation: number = 0;
  // Remember which generation was our worker so we can check if what we see
  // is still the same one.
  generation = worker.generation;
  // If we found a worker but it does not have proc set then it is still
  // starting up; wait for it to finish starting and then kill it.
  while (worker.in_use && worker.proc === null) {
    let rc: number = 0;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
    // Wait a bit --- we don't expect to have to wait long.
    rc = WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, 10, WAIT_EVENT_BGWORKER_STARTUP);
    if (rc & WL_LATCH_SET) {
      ResetLatch(MyLatch);
      CHECK_FOR_INTERRUPTS();
    }
    // Recheck worker status.
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_SHARED);
    // Check whether the worker slot is no longer used, which would mean
    // that the worker has exited, or whether the worker generation is
    // different, meaning that a different worker has taken the slot.
    if (!worker.in_use || worker.generation !== generation) {
      return;
    }
    // Worker has assigned proc, so it has started.
    if (worker.proc) {
      break;
    }
  }
  // Now terminate the worker ...
  kill(worker.proc.pid, signo);
  // ... and wait for it to die.
  for (;;) {
    let rc: number = 0;
    // is it gone?
    if (worker.proc === null || worker.generation !== generation) {
      break;
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
    // Wait a bit --- we don't expect to have to wait long.
    rc = WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, 10, WAIT_EVENT_BGWORKER_SHUTDOWN);
    if (rc & WL_LATCH_SET) {
      ResetLatch(MyLatch);
      CHECK_FOR_INTERRUPTS();
    }
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_SHARED);
  }
}

/**
 * Stop the logical replication worker that matches the specified worker type,
 * subscription id, and relation id.
 */
export function logicalrep_worker_stop(wtype: LogicalRepWorkerType, subid: Oid, relid: Oid): void {
  let worker: LogicalRepWorker = null;
  // relid must be valid only for table sync workers
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_SHARED);
  worker = logicalrep_worker_find(wtype, subid, relid, false);
  if (worker) {
    logicalrep_worker_stop_internal(worker, SIGTERM);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
}

/**
 * Stop the given logical replication parallel apply worker.
 *
 * Node that the function sends SIGUSR2 instead of SIGTERM to the parallel apply
 * worker so that the worker exits cleanly.
 */
export function logicalrep_pa_worker_stop(winfo: ParallelApplyWorkerInfo): void {
  let slot_no: number = 0;
  let generation: number = 0;
  let worker: LogicalRepWorker = null;
  SpinLockAcquire(refAt(winfo.shared, 0, "i32"));
  generation = winfo.shared.logicalrep_worker_generation;
  slot_no = winfo.shared.logicalrep_worker_slot_no;
  SpinLockRelease(refAt(winfo.shared, 0, "i32"));
  // Detach from the error_mq_handle for the parallel apply worker before
  // stopping it. This prevents the leader apply worker from trying to
  // receive the message from the error queue that might already be detached
  // by the parallel apply worker.
  if (winfo.error_mq_handle) {
    shm_mq_detach(winfo.error_mq_handle);
    winfo.error_mq_handle = null;
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_SHARED);
  worker = LogicalRepWorker.at(LogicalRepCtx.workers, slot_no);
  // Only stop the worker if the generation matches and the worker is alive.
  if (worker.generation === generation && worker.proc !== null) {
    logicalrep_worker_stop_internal(worker, SIGUSR2);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
}

/**
 * Wake up (using latch) any logical replication worker that matches the
 * specified worker type, subscription id, and relation id.
 */
export function logicalrep_worker_wakeup(wtype: LogicalRepWorkerType, subid: Oid, relid: Oid): void {
  let worker: LogicalRepWorker = null;
  // relid must be valid only for table sync workers
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_SHARED);
  worker = logicalrep_worker_find(wtype, subid, relid, true);
  if (worker) {
    logicalrep_worker_wakeup_ptr(worker);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
}

/**
 * Wake up (using latch) the specified logical replication worker.
 *
 * Caller must hold lock, else worker->proc could change under us.
 */
export function logicalrep_worker_wakeup_ptr(worker: LogicalRepWorker): void {
  SetLatch(worker.proc.procLatch);
}

/** Attach to a slot. */
export function logicalrep_worker_attach(slot: number): void {
  // Block concurrent access.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_EXCLUSIVE);
  MyLogicalRepWorker = LogicalRepWorker.at(LogicalRepCtx.workers, slot);
  if (!MyLogicalRepWorker.in_use) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
    throw ereport(21, $c, 780, 'logicalrep_worker_attach')(errcode(325), errmsg("logical replication worker slot %d is empty, cannot attach", slot));
  }
  if (MyLogicalRepWorker.proc) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
    throw ereport(21, $c, 789, 'logicalrep_worker_attach')(errcode(325), errmsg("logical replication worker slot %d is already used by another worker, cannot attach", slot));
  }
  MyLogicalRepWorker.proc = MyProc;
  before_shmem_exit(logicalrep_worker_onexit, 0);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
}

/**
 * Stop the parallel apply workers if any, and detach the leader apply worker
 * (cleans up the worker info).
 */
export function logicalrep_worker_detach(): void {
  // Stop the parallel apply workers.
  if (am_leader_apply_worker()) {
    let workers: List = null;
    let lc: ListCell = null;
    // Detach from the error_mq_handle for all parallel apply workers
    // before terminating them. This prevents the leader apply worker from
    // receiving the worker termination message and sending it to logs
    // when the same is already done by the parallel worker.
    pa_detach_all_error_mq();
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_SHARED);
    workers = logicalrep_workers_find(MyLogicalRepWorker.subid, true, false);
    for (let lc__state = { l: workers, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const w: LogicalRepWorker = LogicalRepWorker.of(lc.ptr_value);
      if (w.in_use && w.type === WORKERTYPE_PARALLEL_APPLY) {
        logicalrep_worker_stop_internal(w, SIGTERM);
      }
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
    list_free(workers);
  }
  // Block concurrent access.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_EXCLUSIVE);
  logicalrep_worker_cleanup(MyLogicalRepWorker);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
}

/** Clean up worker info. */
export function logicalrep_worker_cleanup(worker: LogicalRepWorker): void {
  worker.type = WORKERTYPE_UNKNOWN;
  worker.in_use = false;
  worker.proc = null;
  worker.dbid = InvalidOid;
  worker.userid = InvalidOid;
  worker.subid = InvalidOid;
  worker.relid = InvalidOid;
  worker.leader_pid = InvalidPid;
  worker.parallel_apply = false;
}

/**
 * Cleanup function for logical replication launcher.
 *
 * Called on logical replication launcher exit.
 */
export function logicalrep_launcher_onexit(code: number, arg: Datum): void {
  LogicalRepCtx.launcher_pid = 0;
}

/**
 * Reset the last_seqsync_start_time of the sequencesync worker in the
 * subscription's apply worker.
 *
 * Note that this value is not stored in the sequencesync worker, because that
 * has finished already and is about to exit.
 */
export function logicalrep_reset_seqsync_start_time(): void {
  let worker: LogicalRepWorker = null;
  // The apply worker can't access last_seqsync_start_time concurrently, so
  // it is okay to use SHARED lock here. See ProcessSequencesForSync().
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_SHARED);
  worker = logicalrep_worker_find(WORKERTYPE_APPLY, MyLogicalRepWorker.subid, InvalidOid, true);
  if (worker) {
    worker.last_seqsync_start_time = 0n;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
}

/**
 * Cleanup function.
 *
 * Called on logical replication worker exit.
 */
export function logicalrep_worker_onexit(code: number, arg: Datum): void {
  // Disconnect gracefully from the remote side.
  if (LogRepWorkerWalRcvConn) {
    WalReceiverFunctions.walrcv_disconnect(LogRepWorkerWalRcvConn);
  }
  logicalrep_worker_detach();
  // Cleanup fileset used for streaming transactions.
  if (MyLogicalRepWorker.stream_fileset !== null) {
    FileSetDeleteAll(MyLogicalRepWorker.stream_fileset);
  }
  // Session level locks may be acquired outside of a transaction in
  // parallel apply mode and will not be released when the worker
  // terminates, so manually release all locks before the worker exits.
  //
  // The locks will be acquired once the worker is initialized.
  if (!InitializingApplyWorker) {
    LockReleaseAll(DEFAULT_LOCKMETHOD, true);
  }
  ApplyLauncherWakeup();
}

/**
 * Count the number of registered (not necessarily running) sync workers
 * for a subscription.
 */
export function logicalrep_sync_worker_count(subid: Oid): number {
  let i: number = 0;
  let res: number = 0;
  // Search for attached worker for a given subscription id.
  for (i = 0; i < max_logical_replication_workers; i++) {
    const w: LogicalRepWorker = LogicalRepWorker.at(LogicalRepCtx.workers, i);
    if (w.subid === subid && (w.in_use && w.type === WORKERTYPE_TABLESYNC || w.in_use && w.type === WORKERTYPE_SEQUENCESYNC)) {
      res++;
    }
  }
  return res;
}

/**
 * Count the number of registered (but not necessarily running) parallel apply
 * workers for a subscription.
 */
export function logicalrep_pa_worker_count(subid: Oid): number {
  let i: number = 0;
  let res: number = 0;
  // Scan all attached parallel apply workers, only counting those which
  // have the given subscription id.
  for (i = 0; i < max_logical_replication_workers; i++) {
    const w: LogicalRepWorker = LogicalRepWorker.at(LogicalRepCtx.workers, i);
    if (w.in_use && w.type === WORKERTYPE_PARALLEL_APPLY && w.subid === subid) {
      res++;
    }
  }
  return res;
}

/**
 * ApplyLauncherShmemRequest
 *   Register shared memory space needed for replication launcher
 */
export function ApplyLauncherShmemRequest(arg: any): void {
  let size: number = 0;
  // Need the fixed struct and the array of LogicalRepWorker.
  size = LogicalRepCtxStruct.$size;
  size = alignDown(size + 7, 8);
  size = add_size(size, mul_size(max_logical_replication_workers, LogicalRepWorker.$size));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Logical Replication Launcher Data"), size: signed64(size), ptr: viewRef(globalRef(() => LogicalRepCtx, (v) => { LogicalRepCtx = v; }, "ptr"), LogicalRepCtxStruct) }));
}

/**
 * ApplyLauncherRegister
 *   Register a background worker running the logical replication launcher.
 */
export function ApplyLauncherRegister(): void {
  // The logical replication launcher is disabled during binary upgrades, to
  // prevent logical replication workers from running on the source cluster.
  // That could cause replication origins to move forward after having been
  // copied to the target cluster, potentially creating conflicts with the
  // copied data files.
  if (max_logical_replication_workers === 0 || IsBinaryUpgrade) {
    return;
  }
  const bgw = BackgroundWorker.alloc();
  memset(bgw, 0, BackgroundWorker.$size);
  bgw.bgw_flags = BGWORKER_SHMEM_ACCESS | BGWORKER_BACKEND_DATABASE_CONNECTION;
  bgw.bgw_start_time = BgWorkerStart_RecoveryFinished;
  pg_snprintf(bgw.bgw_library_name, MAXPGPATH, "postgres");
  pg_snprintf(bgw.bgw_function_name, BGW_MAXLEN, "ApplyLauncherMain");
  pg_snprintf(bgw.bgw_name, BGW_MAXLEN, "logical replication launcher");
  pg_snprintf(bgw.bgw_type, BGW_MAXLEN, "logical replication launcher");
  bgw.bgw_restart_time = 5;
  bgw.bgw_notify_pid = 0;
  bgw.bgw_main_arg = 0;
  RegisterBackgroundWorker(bgw);
}

/**
 * ApplyLauncherShmemInit
 *   Initialize replication launcher shared memory
 */
export function ApplyLauncherShmemInit(arg: any): void {
  let slot: number = 0;
  LogicalRepCtx.last_start_dsa = DSA_HANDLE_INVALID;
  LogicalRepCtx.last_start_dsh = DSHASH_HANDLE_INVALID;
  // Initialize memory and spin locks for each worker slot.
  for (slot = 0; slot < max_logical_replication_workers; slot++) {
    const worker: LogicalRepWorker = LogicalRepWorker.at(LogicalRepCtx.workers, slot);
    memset(worker, 0, LogicalRepWorker.$size);
    SpinLockInit(refAt(worker, 64, "i32"));
  }
}

/**
 * Initialize or attach to the dynamic shared hash table that stores the
 * last-start times, if not already done.
 * This must be called before accessing the table.
 */
export function logicalrep_launcher_attach_dshmem(): void {
  let oldcontext: MemoryContextData = null;
  // Quick exit if we already did this.
  if (LogicalRepCtx.last_start_dsh !== DSHASH_HANDLE_INVALID && last_start_times !== null) {
    return;
  }
  // Otherwise, use a lock to ensure only one process creates the table.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_EXCLUSIVE);
  // Be sure any local memory allocated by DSA routines is persistent.
  oldcontext = MemoryContextSwitchTo(TopMemoryContext);
  if (LogicalRepCtx.last_start_dsh === DSHASH_HANDLE_INVALID) {
    // Initialize dynamic shared hash table for last-start times.
    last_start_times_dsa = dsa_create_ext(LWTRANCHE_LAUNCHER_DSA, 1048576, 134217728);
    dsa_pin(last_start_times_dsa);
    dsa_pin_mapping(last_start_times_dsa);
    last_start_times = dshash_create(last_start_times_dsa, dsh_params, null);
    // Store handles in shared memory for other backends to use.
    LogicalRepCtx.last_start_dsa = dsa_get_handle(last_start_times_dsa);
    LogicalRepCtx.last_start_dsh = dshash_get_hash_table_handle(last_start_times);
  } else if (last_start_times === null) {
    // Attach to existing dynamic shared hash table.
    last_start_times_dsa = dsa_attach(LogicalRepCtx.last_start_dsa);
    dsa_pin_mapping(last_start_times_dsa);
    last_start_times = dshash_attach(last_start_times_dsa, dsh_params, LogicalRepCtx.last_start_dsh, null);
  }
  MemoryContextSwitchTo(oldcontext);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
}

/** Set the last-start time for the subscription. */
export function ApplyLauncherSetWorkerStartTime(subid_in: Oid, start_time: TimestampTz): void {
  const subid = scalarBox("u32", subid_in);
  let entry: LauncherLastStartTimesEntry = null;
  const found = [false];
  logicalrep_launcher_attach_dshmem();
  entry = LauncherLastStartTimesEntry.of(dshash_find_or_insert_extended(last_start_times, typed(subid, "u32"), found, 0));
  entry.last_start_time = start_time;
  dshash_release_lock(last_start_times, entry);
}

/** Return the last-start time for the subscription, or 0 if there isn't one. */
export function ApplyLauncherGetWorkerStartTime(subid_in: Oid): TimestampTz {
  const subid = scalarBox("u32", subid_in);
  let entry: LauncherLastStartTimesEntry = null;
  let ret: TimestampTz = 0n;
  logicalrep_launcher_attach_dshmem();
  entry = LauncherLastStartTimesEntry.of(dshash_find(last_start_times, typed(subid, "u32"), false));
  if (entry === null) {
    return 0n;
  }
  ret = entry.last_start_time;
  dshash_release_lock(last_start_times, entry);
  return ret;
}

/**
 * Remove the last-start-time entry for the subscription, if one exists.
 *
 * This has two use-cases: to remove the entry related to a subscription
 * that's been deleted or disabled (just to avoid leaking shared memory),
 * and to allow immediate restart of an apply worker that has exited
 * due to subscription parameter changes.
 */
export function ApplyLauncherForgetWorkerStartTime(subid_in: Oid): void {
  const subid = scalarBox("u32", subid_in);
  logicalrep_launcher_attach_dshmem();
  dshash_delete_key(last_start_times, typed(subid, "u32"));
}

/** Wakeup the launcher on commit if requested. */
export function AtEOXact_ApplyLauncher(isCommit: boolean): void {
  if (isCommit) {
    if (on_commit_launcher_wakeup) {
      ApplyLauncherWakeup();
    }
  }
  on_commit_launcher_wakeup = false;
}

/**
 * Request wakeup of the launcher on commit of the transaction.
 *
 * This is used to send launcher signal to stop sleeping and process the
 * subscriptions when current transaction commits. Should be used when new
 * tuple was added to the pg_subscription catalog.
 */
export function ApplyLauncherWakeupAtCommit(): void {
  if (!on_commit_launcher_wakeup) {
    on_commit_launcher_wakeup = true;
  }
}

/** Wakeup the launcher immediately. */
export function ApplyLauncherWakeup(): void {
  if (LogicalRepCtx.launcher_pid !== 0) {
    kill(LogicalRepCtx.launcher_pid, SIGUSR1);
  }
}

/** Main loop for the apply launcher process. */
export function ApplyLauncherMain(main_arg: Datum): void {
  let retained_dbids: List = null;
  ereport(14, $c, 1211, 'ApplyLauncherMain')?.(errmsg_internal("logical replication launcher started"));
  before_shmem_exit(logicalrep_launcher_onexit, 0);
  LogicalRepCtx.launcher_pid = MyProcPid;
  // Establish signal handlers.
  pqsignal_be(SIGHUP, SignalHandlerForConfigReload);
  BackgroundWorkerUnblockSignals();
  // Establish connection to nailed catalogs (we only ever access
  // pg_subscription).
  BackgroundWorkerInitializeConnection(null, null, 0);
  // Databases with actively-retaining subscriptions as of the previous
  // cycle. Local memory only, so every such database counts as new after a
  // launcher restart, resetting the slot's xmin once at startup.
  retained_dbids = null;
  // Acquire the conflict detection slot at startup to ensure it can be
  // dropped if no longer needed after a restart.
  acquire_conflict_slot_if_exists();
  // Enter main loop
  for (;;) {
    let rc: number = 0;
    let sublist: List = null;
    let lc: ListCell = null;
    let subctx: MemoryContextData = null;
    let oldctx: MemoryContextData = null;
    let wait_time: number = DEFAULT_NAPTIME_PER_CYCLE;
    let can_update_xmin: boolean = true;
    let retain_dead_tuples: boolean = false;
    let reset_done: boolean = false;
    const xmin = [InvalidTransactionId];
    let current_dbids: List = null;
    CHECK_FOR_INTERRUPTS();
    // Use temporary context to avoid leaking memory across cycles.
    subctx = AllocSetContextCreateInternal(TopMemoryContext, $("Logical Replication Launcher sublist"), 0, 8192, 8388608);
    oldctx = MemoryContextSwitchTo(subctx);
    // Start any missing workers for enabled subscriptions.
    //
    // Also, during the iteration through all subscriptions, we compute
    // the minimum XID required to protect deleted tuples for conflict
    // detection if one of the subscription enables retain_dead_tuples
    // option.
    sublist = get_subscription_list();
    for (let lc__state = { l: sublist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const sub: Subscription = lc.ptr_value;
      let w: LogicalRepWorker = null;
      let last_start: TimestampTz = 0n;
      let now: TimestampTz = 0n;
      let elapsed: number = 0;
      if (sub.retaindeadtuples) {
        retain_dead_tuples = true;
        // Create a (physical) replication slot to retain information
        // necessary for conflict detection such as dead tuples,
        // commit timestamps, and origins.
        //
        // The slot is created before starting the apply worker to
        // prevent the worker from unnecessarily maintaining its
        // oldest_nonremovable_xid.
        //
        // The slot is created even for a disabled subscription to
        // ensure that conflict-related information is available when
        // applying remote changes that occurred before the
        // subscription was enabled.
        CreateConflictDetectionSlot();
        if (sub.retentionactive) {
          // Remember the retained databases for the next cycle.
          current_dbids = list_append_unique_oid(current_dbids, sub.dbid);
          // Can't advance xmin of the slot unless all the
          // subscriptions actively retaining dead tuples are
          // enabled. This is required to ensure that we don't
          // advance the xmin of CONFLICT_DETECTION_SLOT if one of
          // the subscriptions is not enabled. Otherwise, we won't
          // be able to detect conflicts reliably for such a
          // subscription even though it has set the
          // retain_dead_tuples option.
          can_update_xmin = (+can_update_xmin & +sub.enabled) !== 0;
          // A retaining apply worker starts with the slot's xmin as
          // its oldest_nonremovable_xid (see
          // logicalrep_worker_launch()), so a database whose oldest
          // active transaction ID precedes that xmin would trip the
          // assertion in get_candidate_xid(). Reset the xmin before
          // starting the worker, which also seeds it on the first
          // cycle. The set of retained databases is keyed on
          // subretentionactive, so a subscription resuming
          // retention is also treated as a new arrival. One call
          // per cycle is enough, as a single reset covers all such
          // databases.
          if (!reset_done && (MyReplicationSlot.$m.getU32(MyReplicationSlot.$o + 96 /* data.xmin */) === 0 || !list_member_oid(retained_dbids, sub.dbid))) {
            reset_conflict_slot_xmin_to_safe_horizon();
            reset_done = true;
          }
        }
      }
      if (!sub.enabled) {
        continue;
      }
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_SHARED);
      w = logicalrep_worker_find(WORKERTYPE_APPLY, sub.oid, InvalidOid, false);
      // Compute the minimum xmin required to protect dead tuples
      // required for conflict detection among all running apply
      // workers.
      can_update_xmin = can_update_xmin && collect_min_nonremovable_xid(sub, w, xmin);
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
      if (w !== null) {
        continue;
      }
      // worker is running already
      // If the worker is eligible to start now, launch it.  Otherwise,
      // adjust wait_time so that we'll wake up as soon as it can be
      // started.
      //
      // Each subscription's apply worker can only be restarted once per
      // wal_retrieve_retry_interval, so that errors do not cause us to
      // repeatedly restart the worker as fast as possible.  In cases
      // where a restart is expected (e.g., subscription parameter
      // changes), another process should remove the last-start entry
      // for the subscription so that the worker can be restarted
      // without waiting for wal_retrieve_retry_interval to elapse.
      last_start = ApplyLauncherGetWorkerStartTime(sub.oid);
      now = GetCurrentTimestamp();
      if (last_start === 0n || (elapsed = TimestampDifferenceMilliseconds(last_start, now)) >= wal_retrieve_retry_interval) {
        ApplyLauncherSetWorkerStartTime(sub.oid, now);
        if (!logicalrep_worker_launch(WORKERTYPE_APPLY, sub.dbid, sub.oid, sub.name, sub.owner, InvalidOid, DSM_HANDLE_INVALID, sub.retaindeadtuples && sub.retentionactive)) {
          // We get here either if we failed to launch a worker
          // (perhaps for resource-exhaustion reasons) or if we
          // launched one but it immediately quit.  Either way, it
          // seems appropriate to try again after
          // wal_retrieve_retry_interval.
          wait_time = wait_time < wal_retrieve_retry_interval ? wait_time : wal_retrieve_retry_interval;
        }
      } else {
        wait_time = wait_time < wal_retrieve_retry_interval - elapsed ? wait_time : wal_retrieve_retry_interval - elapsed;
      }
    }
    // Drop the CONFLICT_DETECTION_SLOT slot if there is no subscription
    // that requires us to retain dead tuples. Otherwise, if required,
    // advance the slot's xmin to protect dead tuples required for the
    // conflict detection.
    //
    // Additionally, if all apply workers for subscriptions with
    // retain_dead_tuples enabled have requested to stop retention, the
    // slot's xmin will be set to InvalidTransactionId allowing the
    // removal of dead tuples.
    if (MyReplicationSlot) {
      if (!retain_dead_tuples) {
        ReplicationSlotDropAcquired(false);
      } else if (can_update_xmin) {
        update_conflict_slot_xmin(xmin[0]);
      }
    }
    // Switch back to original memory context.
    MemoryContextSwitchTo(oldctx);
    // Remember the current set of retained databases for the next cycle,
    // in long-lived memory.
    list_free(retained_dbids);
    retained_dbids = list_copy(current_dbids);
    // Clean the temporary memory.
    MemoryContextDelete(subctx);
    // Wait for more work.
    rc = WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, wait_time, WAIT_EVENT_LOGICAL_LAUNCHER_MAIN);
    if (rc & WL_LATCH_SET) {
      ResetLatch(MyLatch);
      CHECK_FOR_INTERRUPTS();
    }
    if (ConfigReloadPending) {
      set_ConfigReloadPending(0);
      ProcessConfigFile(PGC_SIGHUP);
    }
  }
  // Not reachable
}

/**
 * Determine the minimum non-removable transaction ID required for conflict
 * detection, accumulating the contribution of the given subscription in
 * *xmin. Subscriptions that are not actively retaining conflict information
 * are ignored.
 *
 * Returns false if the slot's xmin cannot be advanced in this cycle, which is
 * the case when the apply worker is not running (worker is NULL) or does not
 * yet hold a valid oldest_nonremovable_xid.
 *
 * The caller must hold LogicalRepWorkerLock, to prevent accessing invalid
 * worker data in scenarios where a worker might exit and reset its state
 * concurrently.
 */
export function collect_min_nonremovable_xid(sub: Subscription, worker: LogicalRepWorker, xmin: Arr<TransactionId>): boolean {
  let nonremovable_xid: TransactionId = InvalidTransactionId;
  // Skip subscriptions that are not actively retaining dead tuples
  if (!sub.retaindeadtuples || !sub.retentionactive) {
    return true;
  }
  // The replication slot for conflict detection must be created before the
  // worker starts.
  if (worker) {
    spinOn(worker.$m, worker.$o + 64);
    nonremovable_xid = worker.oldest_nonremovable_xid;
    spinOff(worker.$m, worker.$o + 64);
  }
  // Skip the xmin update if the apply worker's oldest_nonremovable_xid is
  // invalid, or if the worker is not running (worker is NULL).
  //
  // Although this function proceeds only when retentionactive is true,
  // worker's oldest_nonremovable_xid being invalid can still happen when
  // the worker has stopped retention after the launcher fetched
  // retentionactive, or when the worker recently enabled retention but
  // hasn't restarted yet and the XID is still invalid. In either case, it's
  // unnecessary to update the slot's xmin in this cycle.
  if (nonremovable_xid === 0) {
    return false;
  }
  if (xmin[0] === 0 || TransactionIdPrecedes(nonremovable_xid, xmin[0])) {
    xmin[0] = nonremovable_xid;
  }
  return true;
}

/**
 * Acquire the replication slot used to retain information for conflict
 * detection, if it exists.
 *
 * Return true if successfully acquired, otherwise return false.
 */
export function acquire_conflict_slot_if_exists(): boolean {
  if (SearchNamedReplicationSlot($("pg_conflict_detection"), true) === null) {
    return false;
  }
  ReplicationSlotAcquire($("pg_conflict_detection"), true, false);
  return true;
}

/**
 * Update the xmin the replication slot used to retain information required
 * for conflict detection.
 */
export function update_conflict_slot_xmin(new_xmin: TransactionId): void {
  // Return if the xmin value of the slot cannot be updated
  if (MyReplicationSlot.$m.getU32(MyReplicationSlot.$o + 96 /* data.xmin */) === new_xmin) {
    return;
  }
  spinOn(MyReplicationSlot.$m, MyReplicationSlot.$o);
  MyReplicationSlot.effective_xmin = new_xmin;
  MyReplicationSlot.$m.setU32(MyReplicationSlot.$o + 96 /* data.xmin */, new_xmin);
  spinOff(MyReplicationSlot.$m, MyReplicationSlot.$o);
  elog(14, $c, 1555, 'update_conflict_slot_xmin')?.("updated xmin: %u", MyReplicationSlot.$m.getU32(MyReplicationSlot.$o + 96 /* data.xmin */));
  ReplicationSlotMarkDirty();
  ReplicationSlotsComputeRequiredXmin(false);
  // Like PhysicalConfirmReceivedLocation(), do not save slot information
  // each time. This is acceptable because all concurrent transactions on
  // the publisher that require the data preceding the slot's xmin should
  // have already been applied and flushed on the subscriber before the xmin
  // is advanced. So, even if the slot's xmin regresses after a restart, it
  // will be advanced again in the next cycle. Therefore, no data required
  // for conflict detection will be prematurely removed.
  return;
}

/**
 * Reset the xmin of the conflict detection slot to the cluster-wide safe
 * decoding horizon, which accounts for all running transactions and is
 * therefore safe for an apply worker in any database. Called when the slot is
 * created and when a database newly needs retention.
 *
 * The xmin is left unchanged if it is already at or before the horizon.
 */
export function reset_conflict_slot_xmin_to_safe_horizon(): void {
  let xmin_horizon: TransactionId = 0;
  let old_xmin: TransactionId = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_EXCLUSIVE);
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
  xmin_horizon = GetOldestSafeDecodingTransactionId(false);
  old_xmin = MyReplicationSlot.$m.getU32(MyReplicationSlot.$o + 96 /* data.xmin */);
  // Nothing to do if the current xmin is valid and not newer than the
  // horizon. The xmin must not be advanced here, as advancing is only safe
  // once the apply workers confirm that all concurrent transactions have
  // been applied. Regressing it only retains more than necessary, and the
  // workers will advance it again in later cycles.
  if (old_xmin !== 0 && TransactionIdPrecedesOrEquals(old_xmin, xmin_horizon)) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
    return;
  }
  spinOn(MyReplicationSlot.$m, MyReplicationSlot.$o);
  MyReplicationSlot.effective_xmin = xmin_horizon;
  MyReplicationSlot.$m.setU32(MyReplicationSlot.$o + 96 /* data.xmin */, xmin_horizon);
  spinOff(MyReplicationSlot.$m, MyReplicationSlot.$o);
  elog(14, $c, 1614, 'reset_conflict_slot_xmin_to_safe_horizon')?.("reset conflict detection slot's xmin to %u", xmin_horizon);
  ReplicationSlotsComputeRequiredXmin(true);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
  // Write this slot to disk
  ReplicationSlotMarkDirty();
  ReplicationSlotSave();
}

/**
 * Create and acquire the replication slot used to retain information for
 * conflict detection, if not yet.
 *
 * A physical slot is enough, as no logical decoding is going to be performed
 * through it.  In fact, the slot will only be used through its xmin horizon
 * to prevent the removal of dead tuples and commit timestamp data required by
 * subscriptions with retain_dead_tuples enabled in any database.
 */
export function CreateConflictDetectionSlot(): void {
  // Exit early, if the replication slot is already created and acquired
  if (MyReplicationSlot) {
    return;
  }
  ereport(15, $c, 1642, 'CreateConflictDetectionSlot')?.(errmsg("creating replication conflict detection slot"));
  ReplicationSlotCreate($("pg_conflict_detection"), false, RS_PERSISTENT, false, false, false, false);
  reset_conflict_slot_xmin_to_safe_horizon();
}

/** Is current process the logical replication launcher? */
export function IsLogicalLauncher(): boolean {
  return LogicalRepCtx.launcher_pid === MyProcPid;
}

/**
 * Return the pid of the leader apply worker if the given pid is the pid of a
 * parallel apply worker, otherwise, return InvalidPid.
 */
export function GetLeaderApplyWorkerPid(pid: number): number {
  let leader_pid: number = InvalidPid;
  let i: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_SHARED);
  for (i = 0; i < max_logical_replication_workers; i++) {
    const w: LogicalRepWorker = LogicalRepWorker.at(LogicalRepCtx.workers, i);
    if (w.in_use && w.type === WORKERTYPE_PARALLEL_APPLY && w.proc !== null && pid === w.proc.pid) {
      leader_pid = w.leader_pid;
      break;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
  return leader_pid;
}

/** Returns state of the subscriptions. */
export function pg_stat_get_subscription(fcinfo: FunctionCallInfoBaseData): Datum {
  const subid: Oid = fcinfo.args[0].isnull ? InvalidOid : DatumGetObjectId(fcinfo.args[0].value);
  let i: number = 0;
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  InitMaterializedSRF(fcinfo, 0);
  // Make sure we get consistent view of the workers.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 43).lock, LW_SHARED);
  for (i = 0; i < max_logical_replication_workers; i++) {
    // for each row
    let worker_pid: number = 0;
    const worker = LogicalRepWorker.alloc();
    memcpy(worker, LogicalRepWorker.at(LogicalRepCtx.workers, i), LogicalRepWorker.$size);
    if (worker.proc === null || !IsBackendPid(worker.proc.pid)) {
      continue;
    }
    if (subid !== 0 && worker.subid !== subid) {
      continue;
    }
    worker_pid = worker.proc.pid;
    const values = padArray(newArray<Datum>(10, 0), [0]);
    values[0] = ObjectIdGetDatum(worker.subid);
    const nulls = padArray(newArray(10, false), [false]);
    if (worker.in_use && worker.type === WORKERTYPE_TABLESYNC) {
      values[1] = ObjectIdGetDatum(worker.relid);
    } else {
      nulls[1] = true;
    }
    values[2] = Int32GetDatum(worker_pid);
    if (worker.in_use && worker.type === WORKERTYPE_PARALLEL_APPLY) {
      values[3] = Int32GetDatum(worker.leader_pid);
    } else {
      nulls[3] = true;
    }
    if (worker.last_lsn === 0) {
      nulls[4] = true;
    } else {
      values[4] = LSNGetDatum(worker.last_lsn);
    }
    if (worker.last_send_time === 0n) {
      nulls[5] = true;
    } else {
      values[5] = TimestampTzGetDatum(worker.last_send_time);
    }
    if (worker.last_recv_time === 0n) {
      nulls[6] = true;
    } else {
      values[6] = TimestampTzGetDatum(worker.last_recv_time);
    }
    if (worker.reply_lsn === 0) {
      nulls[7] = true;
    } else {
      values[7] = LSNGetDatum(worker.reply_lsn);
    }
    if (worker.reply_time === 0n) {
      nulls[8] = true;
    } else {
      values[8] = TimestampTzGetDatum(worker.reply_time);
    }
    switch (worker.type) {
      case WORKERTYPE_APPLY:
        values[9] = cstring_to_text($("apply")) ?? 0;
        break;
      case WORKERTYPE_PARALLEL_APPLY:
        values[9] = cstring_to_text($("parallel apply")) ?? 0;
        break;
      case WORKERTYPE_SEQUENCESYNC:
        values[9] = cstring_to_text($("sequence synchronization")) ?? 0;
        break;
      case WORKERTYPE_TABLESYNC:
        values[9] = cstring_to_text($("table synchronization")) ?? 0;
        break;
      case WORKERTYPE_UNKNOWN:
        // Should never happen.
        throw elog(21, $c, 1771, 'pg_stat_get_subscription')("unknown worker type");
    }
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
    // If only a single subscription was requested, and we found it,
    // break.
    if (subid !== 0) {
      break;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 43).lock);
  return 0;
}

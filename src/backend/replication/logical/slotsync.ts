// slotsync.c
//    Functionality for synchronizing slots to a standby server from the
//         primary server.
//
// Copyright (c) 2024-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/replication/logical/slotsync.c
//
// This file contains the code for slot synchronization on a physical standby
// to fetch logical failover slots information from the primary server, create
// the slots on the standby and synchronize them periodically.
//
// Slot synchronization can be performed either automatically by enabling slot
// sync worker or manually by calling SQL function pg_sync_replication_slots().
//
// If the WAL corresponding to the remote's restart_lsn is not available on the
// physical standby or the remote's catalog_xmin precedes the oldest xid for
// which it is guaranteed that rows wouldn't have been removed then we cannot
// create the local standby slot because that would mean moving the local slot
// backward and decoding won't be possible via such a slot. In this case, the
// slot will be marked as RS_TEMPORARY. Once the primary server catches up,
// the slot will be marked as RS_PERSISTENT (which means sync-ready) after
// which slot sync worker can perform the sync periodically or user can call
// pg_sync_replication_slots() periodically to perform the syncs.
//
// If synchronized slots fail to build a consistent snapshot from the
// restart_lsn before reaching confirmed_flush_lsn, they would become
// unreliable after promotion due to potential data loss from changes
// before reaching a consistent point. This can happen because the slots can
// be synced at some random time and we may not reach the consistent point
// at the same WAL location as the primary. So, we mark such slots as
// RS_TEMPORARY. Once the decoding from corresponding LSNs can reach a
// consistent point, they will be marked as RS_PERSISTENT.
//
// If the WAL prior to the remote slot's confirmed_flush_lsn has not been
// flushed on the standby, the slot is marked as RS_TEMPORARY. Once the standby
// catches up and flushes that WAL, the slot will be marked as RS_PERSISTENT.
//
// The slot sync worker waits for some time before the next synchronization,
// with the duration varying based on whether any slots were updated during
// the last cycle. Refer to the comments above wait_for_slot_activity() for
// more details.
//
// If the SQL function pg_sync_replication_slots() is used to sync the slots,
// and if the slots are not ready to be synced and are marked as RS_TEMPORARY
// because of any of the reasons mentioned above, then the SQL function also
// waits and retries until the slots are marked as RS_PERSISTENT (which means
// sync-ready). Refer to the comments in SyncReplicationSlots() for more
// details.
//
// Any standby synchronized slots will be dropped if they no longer need
// to be synchronized. See comment atop drop_local_obsolete_slots() for more
// details.
import { CommitTransactionCommand, IsTransactionState, StartTransactionCommand } from '../../access/transam/xact.ts';
import { GetRedoRecPtr, XLogGetLastRemovedSegno, XLogGetReplicationSlotMinimumLSN, wal_segment_size } from '../../access/transam/xlog.ts';
import { GetXLogReplayRecPtr, PrimaryConnInfo, PrimarySlotName, StandbyMode } from '../../access/transam/xlogrecovery.ts';
import { get_database_oid } from '../../commands/dbcommands.ts';
import { ExecDropSingleTupleTableSlot, MakeSingleTupleTableSlot, TTSOpsMinimalTuple } from '../../executor/execTuples.ts';
import { UnBlockSig } from '../../libpq/pqsignal.ts';
import { lappend, list_free_deep } from '../../nodes/list.ts';
import { ConfigReloadPending, SignalHandlerForConfigReload, set_ConfigReloadPending } from '../../postmaster/interrupt.ts';
import { LogicalSlotAdvanceAndCheckSnapState } from './logical.ts';
import { IsLogicalDecodingEnabled, StandbyLogicalDecodingEnabledSince } from './logicalctl.ts';
import { SnapBuildSnapshotExists } from './snapbuild.ts';
import { GetSlotInvalidationCause, MyReplicationSlot, ReplicationSlotAcquire, ReplicationSlotCleanup, ReplicationSlotCreate, ReplicationSlotCtl, ReplicationSlotDropAcquired, ReplicationSlotMarkDirty, ReplicationSlotPersist, ReplicationSlotRelease, ReplicationSlotSave, ReplicationSlotsComputeRequiredLSN, ReplicationSlotsComputeRequiredXmin, SearchNamedReplicationSlot, max_repack_replication_slots, max_replication_slots } from '../slot.ts';
import { WalReceiverFunctions, hot_standby_feedback } from '../walreceiver.ts';
import { GetStandbyFlushRecPtr } from '../walsender.ts';
import { before_shmem_exit, cancel_before_shmem_exit, proc_exit } from '../../storage/ipc/ipc.ts';
import { ResetLatch, WaitLatch } from '../../storage/ipc/latch.ts';
import { GetOldestSafeDecodingTransactionId } from '../../storage/ipc/procarray.ts';
import { SendProcSignal, procsignal_sigusr1_handler } from '../../storage/ipc/procsignal.ts';
import { ShmemRequestStructWithOpts } from '../../storage/ipc/shmem.ts';
import { LockSharedObject, UnlockSharedObject } from '../../storage/lmgr/lmgr.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { InitProcess } from '../../storage/lmgr/proc.ts';
import { FloatExceptionHandler, StatementCancelHandler, die } from '../../tcop/postgres.ts';
import { pgstat_report_replslotsync } from '../../utils/activity/pgstat_replslot.ts';
import { namestrcpy } from '../../utils/adt/name.ts';
import { quote_literal_cstr } from '../../utils/adt/quote.ts';
import { GetCurrentTimestamp } from '../../utils/adt/timestamp.ts';
import { text_to_cstring } from '../../utils/adt/varlena.ts';
import { EmitErrorReport, errcode, errdetail, errdetail_internal, errhint, errmsg, errmsg_internal, set_error_context_stack } from '../../utils/error/elog.ts';
import { load_file } from '../../utils/fmgr/dfmgr.ts';
import { InterruptHoldoffCount, MyLatch, MyProcPid, set_InterruptHoldoffCount, set_InterruptPending } from '../../utils/init/globals.ts';
import { MyBackendType, set_Mode } from '../../utils/init/miscinit.ts';
import { BaseInit, InitPostgres } from '../../utils/init/postinit.ts';
import { SetConfigOption } from '../../utils/misc/guc.ts';
import { ProcessConfigFile } from '../../utils/misc/guc-file.ts';
import { cluster_name } from '../../utils/misc/guc_tables.ts';
import { init_ps_display } from '../../utils/misc/ps_status.ts';
import { InitializeTimeouts } from '../../utils/misc/timeout.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset, PostmasterContext, pstrdup, set_PostmasterContext } from '../../utils/mmgr/mcxt.ts';
import { tuplestore_gettupleslot } from '../../utils/sort/tuplestore.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { TransactionIdFollows, TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { NameData } from '../../../include/c.ts';
import { DatabaseRelationId } from '../../../include/catalog/pg_database_d.ts';
import { BOOLOID, LSNOID, TEXTOID, XIDOID } from '../../../include/catalog/pg_type_d.ts';
import { ExecClearTuple, slot_getattr } from '../../../include/executor/tuptable.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { B_SLOTSYNC_WORKER, InvalidPid, NormalProcessing } from '../../../include/miscadmin.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { RS_INVAL_NONE, RS_TEMPORARY, ReplicationSlot, SS_SKIP_INVALID, SS_SKIP_NONE, SS_SKIP_NO_CONSISTENT_SNAPSHOT, SS_SKIP_WAL_NOT_FLUSHED, SS_SKIP_WAL_OR_ROWS_REMOVED } from '../../../include/replication/slot.ts';
import { ReplicationSlotSetInactiveSince } from '../../../include/replication/slot.inline.ts';
import { WALRCV_OK_TUPLES } from '../../../include/replication/walreceiver.ts';
import { walrcv_clear_result } from '../../../include/replication/walreceiver.inline.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { LWLockPadded, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { PROCSIG_SLOTSYNC_MESSAGE } from '../../../include/storage/procsignal.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_TIMEOUT } from '../../../include/storage/waiteventset.ts';
import { SIGCHLD, SIGFPE, SIGHUP, SIGINT, SIGPIPE, SIGTERM, SIGUSR1, SIGUSR2, SIG_SETMASK, __jmp_buf_tag } from '../../../include/system.ts';
import { PGC_SIGHUP, PGC_SUSET, PGC_S_OVERRIDE } from '../../../include/utils/guc.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { DatumGetLSN } from '../../../include/utils/pg_lsn.inline.ts';
import { WAIT_EVENT_REPLICATION_SLOTSYNC_MAIN, WAIT_EVENT_REPLICATION_SLOTSYNC_SHUTDOWN } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, allocArray, allocator, asView, elemAt, firstOf, globalRef, intPtr, memset, refAt, reserve, reserved, setPlain, shr64, struct, viewRef } from '../../../runtime/c.ts';
import { DatumGetBool, DatumGetPointer, DatumGetTransactionId } from '../../../runtime/datum.ts';
import { catchError, caughtInMain, elog, ereport, rethrow, set_PG_exception_stack, tryEnd, tryStart } from '../../../runtime/error.ts';
import { strcmp } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS, SpinLockInit, pqsignal_be, sigprocmask, spinOff, spinOn } from '../../../runtime/process.ts';
import { time } from '../../../runtime/sys.ts';
import type { WalReceiverConn } from '../libpqwalreceiver/libpqwalreceiver.ts';
import type { XLogRecPtr, XLogSegNo } from '../../../include/access/xlogdefs.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ReplicationSlotInvalidationCause, SlotSyncSkipReason } from '../../../include/replication/slot.ts';
import type { WalRcvExecResult } from '../../../include/replication/walreceiver.ts';
import type { slock_t } from '../../../include/storage/s_lock.ts';

export const MIN_SLOTSYNC_WORKER_NAPTIME_MS = 200;
export const SLOTSYNC_RESTART_INTERVAL_SEC = 10;

/**
 * Struct for sharing information to control slot synchronization.
 *
 * The 'pid' is either the slot sync worker's pid or the backend's pid running
 * the SQL function pg_sync_replication_slots(). On promotion, the startup
 * process sets 'stopSignaled' and uses this 'pid' to signal the synchronizing
 * process with PROCSIG_SLOTSYNC_MESSAGE and also to wake it up so that the
 * process can immediately stop its synchronizing work.
 * Setting 'stopSignaled' on the other hand is used to handle the race
 * condition when the postmaster has not noticed the promotion yet and thus may
 * end up restarting the slot sync worker. If 'stopSignaled' is set, the worker
 * will exit in such a case. The SQL function pg_sync_replication_slots() will
 * also error out if this flag is set. Note that we don't need to reset this
 * variable as after promotion the slot sync worker won't be restarted because
 * the pmState changes to PM_RUN from PM_HOT_STANDBY and we don't support
 * demoting primary without restarting the server.
 * See LaunchMissingBackgroundProcesses.
 *
 * The 'syncing' flag is needed to prevent concurrent slot syncs to avoid slot
 * overwrites.
 *
 * The 'last_start_time' is needed by postmaster to start the slot sync worker
 * once per SLOTSYNC_RESTART_INTERVAL_SEC. In cases where an immediate restart
 * is expected (e.g., slot sync GUCs change), slot sync worker will reset
 * last_start_time before exiting, so that postmaster can start the worker
 * without waiting for SLOTSYNC_RESTART_INTERVAL_SEC.
 */
export class SlotSyncCtxStruct extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get pid(): number { return this.$m.getI32(this.$o); }
  set pid(v: number) { this.$m.setI32(this.$o, v); }
  get stopSignaled(): boolean { return this.$m.getBool(this.$o + 4); }
  set stopSignaled(v: boolean) { this.$m.setBool(this.$o + 4, v); }
  get syncing(): boolean { return this.$m.getBool(this.$o + 5); }
  set syncing(v: boolean) { this.$m.setBool(this.$o + 5, v); }
  get last_start_time(): number { return this.$m.getN64(this.$o + 8); }
  set last_start_time(v: number) { this.$m.setN64(this.$o + 8, v); }
  get mutex(): slock_t { return this.$m.getI32(this.$o + 16); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o + 16, v); }
  static of(p: any): SlotSyncCtxStruct { return p === null || p.constructor === SlotSyncCtxStruct ? p : p.$m !== undefined ? new SlotSyncCtxStruct(p.$m, p.$o) : asView(SlotSyncCtxStruct, p); }
  static at(p: Ptr, i: number): SlotSyncCtxStruct { return new SlotSyncCtxStruct(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): SlotSyncCtxStruct { return new SlotSyncCtxStruct(p.$m, p.$o + n); }
  static alloc(n: number = 24): SlotSyncCtxStruct { const o = reserve(n); return new SlotSyncCtxStruct(reserved, o); }
  static palloc(n: number = 24): SlotSyncCtxStruct { const o = allocator.take(allocator.current(), n); return new SlotSyncCtxStruct(reserved, o); }
  static $size = 24;
}

/**
 * Structure to hold information fetched from the primary server about a logical
 * replication slot.
 */
export class RemoteSlot extends Struct {
  name: Ptr = null;
  plugin: Ptr = null;
  database: Ptr = null;
  two_phase: boolean = false;
  failover: boolean = false;
  restart_lsn: XLogRecPtr = 0;
  confirmed_lsn: XLogRecPtr = 0;
  two_phase_at: XLogRecPtr = 0;
  catalog_xmin: TransactionId = 0;
  invalidated: ReplicationSlotInvalidationCause = 0;
  $copy(s: any): void { this.name = s.name; this.plugin = s.plugin; this.database = s.database; this.two_phase = s.two_phase; this.failover = s.failover; this.restart_lsn = s.restart_lsn; this.confirmed_lsn = s.confirmed_lsn; this.two_phase_at = s.two_phase_at; this.catalog_xmin = s.catalog_xmin; this.invalidated = s.invalidated; }
  $clear(): void { this.name = null; this.plugin = null; this.database = null; this.two_phase = false; this.failover = false; this.restart_lsn = 0; this.confirmed_lsn = 0; this.two_phase_at = 0; this.catalog_xmin = 0; this.invalidated = 0; }
  static at(p: RemoteSlot, i: number): RemoteSlot { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["name", 0, "ptr", 0], ["plugin", 8, "ptr", 0], ["database", 16, "ptr", 0], ["two_phase", 24, "bool", 0], ["failover", 25, "bool", 0], ["restart_lsn", 32, "un64", 0], ["confirmed_lsn", 40, "un64", 0], ["two_phase_at", 48, "un64", 0], ["catalog_xmin", 56, "u32", 0], ["invalidated", 60, "e32", 0]];
}

/** For error reports. */
const $c = 'slotsync.c';

// Struct for sharing information to control slot synchronization.
//
// The 'pid' is either the slot sync worker's pid or the backend's pid running
// the SQL function pg_sync_replication_slots(). On promotion, the startup
// process sets 'stopSignaled' and uses this 'pid' to signal the synchronizing
// process with PROCSIG_SLOTSYNC_MESSAGE and also to wake it up so that the
// process can immediately stop its synchronizing work.
// Setting 'stopSignaled' on the other hand is used to handle the race
// condition when the postmaster has not noticed the promotion yet and thus may
// end up restarting the slot sync worker. If 'stopSignaled' is set, the worker
// will exit in such a case. The SQL function pg_sync_replication_slots() will
// also error out if this flag is set. Note that we don't need to reset this
// variable as after promotion the slot sync worker won't be restarted because
// the pmState changes to PM_RUN from PM_HOT_STANDBY and we don't support
// demoting primary without restarting the server.
// See LaunchMissingBackgroundProcesses.
//
// The 'syncing' flag is needed to prevent concurrent slot syncs to avoid slot
// overwrites.
//
// The 'last_start_time' is needed by postmaster to start the slot sync worker
// once per SLOTSYNC_RESTART_INTERVAL_SEC. In cases where an immediate restart
// is expected (e.g., slot sync GUCs change), slot sync worker will reset
// last_start_time before exiting, so that postmaster can start the worker
// without waiting for SLOTSYNC_RESTART_INTERVAL_SEC.
export let SlotSyncCtx: SlotSyncCtxStruct = null;
export function set_SlotSyncCtx(v: SlotSyncCtxStruct): SlotSyncCtxStruct { return (SlotSyncCtx = v); }

export const SlotSyncShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: SlotSyncShmemRequest, init_fn: SlotSyncShmemInit });

// GUC variable
export let sync_replication_slots: boolean = false;
export function set_sync_replication_slots(v: boolean): boolean { return (sync_replication_slots = v); }

// The sleep time (ms) between slot-sync cycles varies dynamically
// (within a MIN/MAX range) according to slot activity. See
// wait_for_slot_activity() for details.
// 30s
export let sleep_ms: number = MIN_SLOTSYNC_WORKER_NAPTIME_MS;
export function set_sleep_ms(v: number): number { return (sleep_ms = v); }

// The restart interval for slot sync work used by postmaster
// Flag to tell if we are syncing replication slots. Unlike the 'syncing' flag
// in SlotSyncCtxStruct, this flag is true only if the current process is
// performing slot synchronization.
export let syncing_slots: boolean = false;
export function set_syncing_slots(v: boolean): boolean { return (syncing_slots = v); }

// Interrupt flag set when PROCSIG_SLOTSYNC_MESSAGE is received, asking the
// slotsync worker or pg_sync_replication_slots() to stop because
// standby promotion has been triggered.
export let SlotSyncShutdownPending: number = 0;
export function set_SlotSyncShutdownPending(v: number): number { return (SlotSyncShutdownPending = v); }

// Structure to hold information fetched from the primary server about a logical
// replication slot.

// RS_INVAL_NONE if valid, or the reason of invalidation

/**
 * Update slot sync skip stats. This function requires the caller to acquire
 * the slot.
 */
export function update_slotsync_skip_stats(skip_reason: SlotSyncSkipReason): void {
  let slot: ReplicationSlot = null;
  slot = MyReplicationSlot;
  // Update the slot sync related stats in pg_stat_replication_slots when a
  // slot sync is skipped
  if (skip_reason !== SS_SKIP_NONE) {
    pgstat_report_replslotsync(slot);
  }
  // Update the slot sync skip reason
  if (slot.slotsync_skip_reason !== skip_reason) {
    spinOn(slot.$m, slot.$o);
    slot.slotsync_skip_reason = skip_reason;
    spinOff(slot.$m, slot.$o);
  }
}

/**
 * If necessary, update the local synced slot's metadata based on the data
 * from the remote slot.
 *
 * If no update was needed (the data of the remote slot is the same as the
 * local slot) return false, otherwise true.
 */
export function update_local_synced_slot(remote_slot: RemoteSlot, remote_dbid: Oid): boolean {
  const slot: ReplicationSlot = MyReplicationSlot;
  let updated_xmin_or_lsn: boolean = false;
  let updated_config: boolean = false;
  let skip_reason: SlotSyncSkipReason = SS_SKIP_NONE;
  const latestFlushPtr: XLogRecPtr = GetStandbyFlushRecPtr(null);
  // Make sure that concerned WAL is received and flushed before syncing
  // slot to target lsn received from the primary server.
  if (remote_slot.confirmed_lsn > latestFlushPtr) {
    update_slotsync_skip_stats(SS_SKIP_WAL_NOT_FLUSHED);
    // Can get here only if GUC 'synchronized_standby_slots' on the
    // primary server was not configured correctly.
    ereport(15, $c, 244, 'update_local_synced_slot')?.(errcode(325), errmsg("skipping slot synchronization because the received slot sync LSN %X/%08X for slot \"%s\" is ahead of the standby position %X/%08X", shr64(remote_slot.confirmed_lsn, 32) >>> 0, remote_slot.confirmed_lsn >>> 0, remote_slot.name, shr64(latestFlushPtr, 32) >>> 0, latestFlushPtr >>> 0));
    return false;
  }
  // Don't overwrite if we already have a newer catalog_xmin and
  // restart_lsn.
  if (remote_slot.restart_lsn < slot.$m.getUn64(slot.$o + 104 /* data.restart_lsn */) || TransactionIdPrecedes(remote_slot.catalog_xmin, slot.$m.getU32(slot.$o + 100 /* data.catalog_xmin */))) {
    // Update slot sync skip stats
    update_slotsync_skip_stats(SS_SKIP_WAL_OR_ROWS_REMOVED);
    // This can happen in following situations:
    //
    // If the slot is temporary, it means either the initial WAL location
    // reserved for the local slot is ahead of the remote slot's
    // restart_lsn or the initial xmin_horizon computed for the local slot
    // is ahead of the remote slot.
    //
    // If the slot is persistent, both restart_lsn and catalog_xmin of the
    // synced slot could still be ahead of the remote slot. Since we use
    // slot advance functionality to keep snapbuild/slot updated, it is
    // possible that the restart_lsn and catalog_xmin are advanced to a
    // later position than it has on the primary. This can happen when
    // slot advancing machinery finds running xacts record after reaching
    // the consistent state at a later point than the primary where it
    // serializes the snapshot and updates the restart_lsn.
    //
    // We LOG the message if the slot is temporary as it can help the user
    // to understand why the slot is not sync-ready. In the case of a
    // persistent slot, it would be a more common case and won't directly
    // impact the users, so we used DEBUG1 level to log the message.
    ereport(slot.$m.getI32(slot.$o + 92 /* data.persistency */) === RS_TEMPORARY ? 15 : 14, $c, 288, 'update_local_synced_slot')?.(errmsg("could not synchronize replication slot \"%s\"", remote_slot.name), errdetail("Synchronization could lead to data loss, because the remote slot needs WAL at LSN %X/%08X and catalog xmin %u, but the standby has LSN %X/%08X and catalog xmin %u.", shr64(remote_slot.restart_lsn, 32) >>> 0, remote_slot.restart_lsn >>> 0, remote_slot.catalog_xmin, shr64(slot.$m.getUn64(slot.$o + 104 /* data.restart_lsn */), 32) >>> 0, slot.$m.getUn64(slot.$o + 104 /* data.restart_lsn */) >>> 0, slot.$m.getU32(slot.$o + 100 /* data.catalog_xmin */)));
    // Skip updating the configuration. This is required to avoid syncing
    // two_phase_at without syncing confirmed_lsn. Otherwise, the prepared
    // transaction between old confirmed_lsn and two_phase_at will
    // unexpectedly get decoded and sent to the downstream after
    // promotion. See comments in ReorderBufferFinishPrepared.
    return false;
  }
  // Attempt to sync LSNs and xmins only if remote slot is ahead of local
  // slot.
  if (remote_slot.confirmed_lsn > slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */) || remote_slot.restart_lsn > slot.$m.getUn64(slot.$o + 104 /* data.restart_lsn */) || TransactionIdFollows(remote_slot.catalog_xmin, slot.$m.getU32(slot.$o + 100 /* data.catalog_xmin */))) {
    // We can't directly copy the remote slot's LSN or xmin unless there
    // exists a consistent snapshot at that point. Otherwise, after
    // promotion, the slots may not reach a consistent point before the
    // confirmed_flush_lsn which can lead to a data loss. To avoid data
    // loss, we let slot machinery advance the slot which ensures that
    // snapbuilder/slot statuses are updated properly.
    if (SnapBuildSnapshotExists(remote_slot.restart_lsn)) {
      // Update the slot info directly if there is a serialized snapshot
      // at the restart_lsn, as the slot can quickly reach consistency
      // at restart_lsn by restoring the snapshot.
      spinOn(slot.$m, slot.$o);
      slot.$m.setUn64(slot.$o + 104 /* data.restart_lsn */, remote_slot.restart_lsn);
      slot.$m.setUn64(slot.$o + 120 /* data.confirmed_flush */, remote_slot.confirmed_lsn);
      slot.$m.setU32(slot.$o + 100 /* data.catalog_xmin */, remote_slot.catalog_xmin);
      spinOff(slot.$m, slot.$o);
      updated_xmin_or_lsn = true;
    } else {
      const found_consistent_snapshot = [false];
      const old_confirmed_lsn: XLogRecPtr = slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */);
      const old_restart_lsn: XLogRecPtr = slot.$m.getUn64(slot.$o + 104 /* data.restart_lsn */);
      const old_catalog_xmin: TransactionId = slot.$m.getU32(slot.$o + 100 /* data.catalog_xmin */);
      LogicalSlotAdvanceAndCheckSnapState(remote_slot.confirmed_lsn, found_consistent_snapshot);
      // Sanity check
      if (slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */) !== remote_slot.confirmed_lsn) {
        throw ereport(21, $c, 351, 'update_local_synced_slot')(errmsg_internal("synchronized confirmed_flush for slot \"%s\" differs from remote slot", remote_slot.name), errdetail_internal("Remote slot has LSN %X/%08X but local slot has LSN %X/%08X.", shr64(remote_slot.confirmed_lsn, 32) >>> 0, remote_slot.confirmed_lsn >>> 0, shr64(slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */), 32) >>> 0, slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */) >>> 0));
      }
      // If we can't reach a consistent snapshot, the slot won't be
      // persisted. See update_and_persist_local_synced_slot().
      if (!found_consistent_snapshot[0]) {
        ereport(15, $c, 366, 'update_local_synced_slot')?.(errmsg("could not synchronize replication slot \"%s\"", remote_slot.name), errdetail("Synchronization could lead to data loss, because the standby could not build a consistent snapshot to decode WALs at LSN %X/%08X.", shr64(slot.$m.getUn64(slot.$o + 104 /* data.restart_lsn */), 32) >>> 0, slot.$m.getUn64(slot.$o + 104 /* data.restart_lsn */) >>> 0));
        skip_reason = SS_SKIP_NO_CONSISTENT_SNAPSHOT;
      }
      // It is possible that the slot's xmin or LSNs are not updated,
      // when the synced slot has reached consistent snapshot state or
      // cannot build one at all.
      updated_xmin_or_lsn = old_confirmed_lsn !== slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */) || old_restart_lsn !== slot.$m.getUn64(slot.$o + 104 /* data.restart_lsn */) || old_catalog_xmin !== slot.$m.getU32(slot.$o + 100 /* data.catalog_xmin */);
    }
  }
  // Update slot sync skip stats
  update_slotsync_skip_stats(skip_reason);
  if (remote_dbid !== slot.$m.getU32(slot.$o + 88 /* data.database */) || remote_slot.two_phase !== slot.$m.getBool(slot.$o + 136 /* data.two_phase */) || remote_slot.failover !== slot.$m.getBool(slot.$o + 202 /* data.failover */) || strcmp(remote_slot.plugin, slot.data.plugin.data) !== 0 || remote_slot.two_phase_at !== slot.$m.getUn64(slot.$o + 128 /* data.two_phase_at */)) {
    const plugin_name = NameData.alloc();
    // Avoid expensive operations while holding a spinlock.
    namestrcpy(plugin_name, remote_slot.plugin);
    spinOn(slot.$m, slot.$o);
    setPlain(slot.data.plugin, plugin_name, 64);
    slot.$m.setU32(slot.$o + 88 /* data.database */, remote_dbid);
    slot.$m.setBool(slot.$o + 136 /* data.two_phase */, remote_slot.two_phase);
    slot.$m.setUn64(slot.$o + 128 /* data.two_phase_at */, remote_slot.two_phase_at);
    slot.$m.setBool(slot.$o + 202 /* data.failover */, remote_slot.failover);
    spinOff(slot.$m, slot.$o);
    updated_config = true;
    // Ensure that there is no risk of sending prepared transactions
    // unexpectedly after the promotion.
  }
  // We have to write the changed xmin to disk *before* we change the
  // in-memory value, otherwise after a crash we wouldn't know that some
  // catalog tuples might have been removed already.
  if (updated_config || updated_xmin_or_lsn) {
    ReplicationSlotMarkDirty();
    ReplicationSlotSave();
  }
  // Now the new xmin is safely on disk, we can let the global value
  // advance. We do not take ProcArrayLock or similar since we only advance
  // xmin here and there's not much harm done by a concurrent computation
  // missing that.
  if (updated_xmin_or_lsn) {
    spinOn(slot.$m, slot.$o);
    slot.effective_catalog_xmin = remote_slot.catalog_xmin;
    spinOff(slot.$m, slot.$o);
    ReplicationSlotsComputeRequiredXmin(false);
    ReplicationSlotsComputeRequiredLSN();
  }
  return updated_config || updated_xmin_or_lsn;
}

/**
 * Get the list of local logical slots that are synchronized from the
 * primary server.
 */
export function get_local_synced_slots(): List {
  let local_slots: List = null;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
  for (let i: number = 0; i < max_replication_slots + max_repack_replication_slots; i++) {
    const s: ReplicationSlot = ReplicationSlot.at(ReplicationSlotCtl.replication_slots, i);
    // Check if it is a synchronized slot
    if (s.in_use && s.$m.getBool(s.$o + 201 /* data.synced */)) {
      local_slots = lappend(local_slots, s);
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
  return local_slots;
}

/**
 * Helper function to check if local_slot is required to be retained.
 *
 * Return false either if local_slot does not exist in the remote_slots list
 * or is invalidated while the corresponding remote slot is still valid,
 * otherwise true.
 */
export function local_sync_slot_required(local_slot: ReplicationSlot, remote_slots: List): boolean {
  let remote_exists: boolean = false;
  let locally_invalidated: boolean = false;
  {
    let remote_slot: RemoteSlot = null;
    let remote_slot__outerloop: RemoteSlot = intPtr(1);
    for (; remote_slot__outerloop; remote_slot__outerloop = null) {
      for (let remote_slot__state = { l: remote_slots, i: 0 } as ForEachState; remote_slot__state.l !== null && remote_slot__state.i < remote_slot__state.l.length && (remote_slot = ListCell.at(remote_slot__state.l.elements, remote_slot__state.i).ptr_value, true); remote_slot__state.i++) {
        if (strcmp(remote_slot.name, local_slot.data.data) === 0) {
          remote_exists = true;
          // If remote slot is not invalidated but local slot is marked as
          // invalidated, then set locally_invalidated flag.
          spinOn(local_slot.$m, local_slot.$o);
          locally_invalidated = remote_slot.invalidated === RS_INVAL_NONE && local_slot.$m.getI32(local_slot.$o + 112 /* data.invalidated */) !== RS_INVAL_NONE;
          spinOff(local_slot.$m, local_slot.$o);
          break;
        }
      }
    }
  }
  return remote_exists && !locally_invalidated;
}

/**
 * Drop local obsolete slots.
 *
 * Drop the local slots that no longer need to be synced i.e. these either do
 * not exist on the primary or are no longer enabled for failover.
 *
 * Additionally, drop any slots that are valid on the primary but got
 * invalidated on the standby. This situation may occur due to the following
 * reasons:
 * - The 'max_slot_wal_keep_size' on the standby is insufficient to retain WAL
 *   records from the restart_lsn of the slot.
 * - 'primary_slot_name' is temporarily reset to null and the physical slot is
 *   removed.
 * These dropped slots will get recreated in next sync-cycle and it is okay to
 * drop and recreate such slots as long as these are not consumable on the
 * standby (which is the case currently).
 *
 * Note: Change of 'wal_level' on the primary server to a level lower than
 * logical may also result in slot invalidation and removal on the standby.
 * This is because such 'wal_level' change is only possible if the logical
 * slots are removed on the primary server, so it's expected to see the
 * slots being invalidated and removed on the standby too (and re-created
 * if they are re-created on the primary server).
 */
export function drop_local_obsolete_slots(remote_slot_list: List): void {
  const local_slots: List = get_local_synced_slots();
  {
    let local_slot: ReplicationSlot = null;
    let local_slot__outerloop: ReplicationSlot = intPtr(1);
    for (; local_slot__outerloop; local_slot__outerloop = null) {
      for (let local_slot__state = { l: local_slots, i: 0 } as ForEachState; local_slot__state.l !== null && local_slot__state.i < local_slot__state.l.length && (local_slot = ReplicationSlot.of(ListCell.at(local_slot__state.l.elements, local_slot__state.i).ptr_value), true); local_slot__state.i++) {
        // Drop the local slot if it is not required to be retained.
        if (!local_sync_slot_required(local_slot, remote_slot_list)) {
          const slot_database: Oid = local_slot.$m.getU32(local_slot.$o + 88 /* data.database */);
          let synced_slot: boolean = false;
          // Use shared lock to prevent a conflict with
          // ReplicationSlotsDropDBSlots(), trying to drop the same slot
          // during a drop-database operation.
          LockSharedObject(DatabaseRelationId, slot_database, 0, AccessShareLock);
          // In the small window between getting the slot to drop and
          // locking the database, there is a possibility of a parallel
          // database drop by the startup process and the creation of a new
          // slot by the user. This new user-created slot may end up using
          // the same shared memory as that of 'local_slot'. Thus check if
          // local_slot is still the synced one before performing the actual
          // drop.
          spinOn(local_slot.$m, local_slot.$o);
          synced_slot = local_slot.in_use && local_slot.$m.getBool(local_slot.$o + 201 /* data.synced */);
          spinOff(local_slot.$m, local_slot.$o);
          if (synced_slot) {
            const slot_name = setPlain(NameData.alloc(), local_slot.data, 64);
            // Now acquire and drop the slot.  Note we purposely don't
            // request logical decoding to be disabled here: since this is
            // a standby, which derives its logical decoding state from
            // the primary, it would be wrong to do so.
            ReplicationSlotAcquire(slot_name.data, true, false);
            ReplicationSlotDropAcquired(false);
            ereport(15, $c, 582, 'drop_local_obsolete_slots')?.(errmsg("dropped replication slot \"%s\" of database with OID %u", slot_name.data, slot_database));
          }
          UnlockSharedObject(DatabaseRelationId, slot_database, 0, AccessShareLock);
        }
      }
    }
  }
}

/**
 * Reserve WAL for the currently active local slot using the specified WAL
 * location (restart_lsn).
 *
 * If the given WAL location has been removed or is at risk of removal,
 * reserve WAL using the oldest segment that is non-removable.
 */
export function reserve_wal_for_local_slot(restart_lsn: XLogRecPtr): void {
  let slot_min_lsn: XLogRecPtr = 0;
  let min_safe_lsn: XLogRecPtr = 0;
  let segno: XLogSegNo = 0;
  const slot: ReplicationSlot = MyReplicationSlot;
  // Acquire an exclusive lock to prevent the checkpoint process from
  // concurrently calculating the minimum slot LSN (see
  // CheckPointReplicationSlots), ensuring that if WAL reservation occurs
  // first, the checkpoint must wait for the restart_lsn update before
  // calculating the minimum LSN.
  //
  // Note: Unlike ReplicationSlotReserveWal(), this lock does not protect a
  // newly synced slot from being invalidated if a concurrent checkpoint has
  // invoked CheckPointReplicationSlots() before the WAL reservation here.
  // This can happen because the initial restart_lsn received from the
  // remote server can precede the redo pointer. Therefore, when selecting
  // the initial restart_lsn, we consider using the redo pointer or the
  // minimum slot LSN (if those values are greater than the remote
  // restart_lsn) instead of relying solely on the remote value.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 36).lock, LW_EXCLUSIVE);
  // Determine the minimum non-removable LSN by comparing the redo pointer
  // with the minimum slot LSN.
  //
  // The minimum slot LSN is considered because the redo pointer advances at
  // every checkpoint, even when replication slots are present on the
  // standby. In such scenarios, the redo pointer can exceed the remote
  // restart_lsn, while WALs preceding the remote restart_lsn remain
  // protected by a local replication slot.
  min_safe_lsn = GetRedoRecPtr();
  slot_min_lsn = XLogGetReplicationSlotMinimumLSN();
  if (slot_min_lsn !== 0 && min_safe_lsn > slot_min_lsn) {
    min_safe_lsn = slot_min_lsn;
  }
  // If the minimum safe LSN is greater than the given restart_lsn, use it
  // as the initial restart_lsn for the newly synced slot. Otherwise, use
  // the given remote restart_lsn.
  spinOn(slot.$m, slot.$o);
  slot.$m.setUn64(slot.$o + 104 /* data.restart_lsn */, restart_lsn > min_safe_lsn ? restart_lsn : min_safe_lsn);
  spinOff(slot.$m, slot.$o);
  ReplicationSlotsComputeRequiredLSN();
  segno = Math.trunc(slot.$m.getUn64(slot.$o + 104 /* data.restart_lsn */) / wal_segment_size);
  if (XLogGetLastRemovedSegno() >= segno) {
    throw elog(21, $c, 659, 'reserve_wal_for_local_slot')("WAL required by replication slot %s has been removed concurrently", slot.data.data);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 36).lock);
}

/**
 * If the remote restart_lsn and catalog_xmin have caught up with the
 * local ones, then update the LSNs and persist the local synced slot for
 * future synchronization; otherwise, do nothing.
 *
 * *slot_persistence_pending is set to true if any of the slots fail to
 * persist.
 *
 * Return true if the slot is marked as RS_PERSISTENT (sync-ready), otherwise
 * false.
 */
export function update_and_persist_local_synced_slot(remote_slot: RemoteSlot, remote_dbid: Oid, slot_persistence_pending: Arr<boolean>): boolean {
  const slot: ReplicationSlot = MyReplicationSlot;
  // Slotsync skip stats are handled in function update_local_synced_slot()
  update_local_synced_slot(remote_slot, remote_dbid);
  // Check if the slot cannot be synchronized. Refer to the comment atop the
  // file for details on this check.
  if (slot.slotsync_skip_reason !== SS_SKIP_NONE) {
    // We reach this point when the remote slot didn't catch up to locally
    // reserved position, or it cannot reach the consistent point from the
    // restart_lsn, or the WAL prior to the remote confirmed flush LSN has
    // not been received and flushed.
    //
    // We do not drop the slot because the restart_lsn and confirmed_lsn
    // can be ahead of the current location when recreating the slot in
    // the next cycle. It may take more time to create such a slot or
    // reach the consistent point. Therefore, we keep this slot and
    // attempt the synchronization in the next cycle.
    //
    // We also update the slot_persistence_pending parameter, so the SQL
    // function can retry.
    if (slot_persistence_pending) {
      slot_persistence_pending[0] = true;
    }
    return false;
  }
  ReplicationSlotPersist();
  ereport(15, $c, 714, 'update_and_persist_local_synced_slot')?.(errmsg("newly created replication slot \"%s\" is sync-ready now", remote_slot.name));
  return true;
}

/**
 * Synchronize a single slot to the given position.
 *
 * This creates a new slot if there is no existing one and updates the
 * metadata of the slot as per the data received from the primary server.
 *
 * The slot is created as a temporary slot and stays in the same state until the
 * remote_slot catches up with locally reserved position and local slot is
 * updated. The slot is then persisted and is considered as sync-ready for
 * periodic syncs.
 *
 * *slot_persistence_pending is set to true if any of the slots fail to
 * persist.
 *
 * Returns TRUE if the local slot is updated.
 */
export function synchronize_one_slot(remote_slot: RemoteSlot, remote_dbid: Oid, slot_persistence_pending: Arr<boolean>): boolean {
  let slot: ReplicationSlot = null;
  let slot_updated: boolean = false;
  // Search for the named slot
  if (slot = SearchNamedReplicationSlot(remote_slot.name, true)) {
    let synced: boolean = false;
    spinOn(slot.$m, slot.$o);
    synced = slot.$m.getBool(slot.$o + 201 /* data.synced */);
    spinOff(slot.$m, slot.$o);
    // User-created slot with the same name exists, raise ERROR.
    if (!synced) {
      throw ereport(21, $c, 755, 'synchronize_one_slot')(errcode(325), errmsg("exiting from slot synchronization because same name slot \"%s\" already exists on the standby", remote_slot.name));
    }
    // The slot has been synchronized before.
    //
    // It is important to acquire the slot here before checking
    // invalidation. If we don't acquire the slot first, there could be a
    // race condition that the local slot could be invalidated just after
    // checking the 'invalidated' flag here and we could end up
    // overwriting 'invalidated' flag to remote_slot's value. See
    // InvalidatePossiblyObsoleteSlot() where it invalidates slot directly
    // if the slot is not acquired by other processes.
    //
    // XXX: If it ever turns out that slot acquire/release is costly for
    // cases when none of the slot properties is changed then we can do a
    // pre-check to ensure that at least one of the slot properties is
    // changed before acquiring the slot.
    ReplicationSlotAcquire(remote_slot.name, true, false);
    // Copy the invalidation cause from remote only if local slot is not
    // invalidated locally, we don't want to overwrite existing one.
    if (slot.$m.getI32(slot.$o + 112 /* data.invalidated */) === RS_INVAL_NONE && remote_slot.invalidated !== RS_INVAL_NONE) {
      spinOn(slot.$m, slot.$o);
      slot.$m.setI32(slot.$o + 112 /* data.invalidated */, remote_slot.invalidated);
      spinOff(slot.$m, slot.$o);
      // Make sure the invalidated state persists across server restart
      ReplicationSlotMarkDirty();
      ReplicationSlotSave();
      slot_updated = true;
    }
    // Skip the sync of an invalidated slot
    if (slot.$m.getI32(slot.$o + 112 /* data.invalidated */) !== RS_INVAL_NONE) {
      update_slotsync_skip_stats(SS_SKIP_INVALID);
      ReplicationSlotRelease();
      return slot_updated;
    }
    // Slot not ready yet, let's attempt to make it sync-ready now.
    if (slot.$m.getI32(slot.$o + 92 /* data.persistency */) === RS_TEMPORARY) {
      slot_updated = update_and_persist_local_synced_slot(remote_slot, remote_dbid, slot_persistence_pending);
    } else {
      // Slot ready for sync, so sync it.
      // Sanity check: As long as the invalidations are handled
      // appropriately as above, this should never happen.
      //
      // We don't need to check restart_lsn here. See the comments in
      // update_local_synced_slot() for details.
      if (remote_slot.confirmed_lsn < slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */)) {
        throw ereport(21, $c, 827, 'synchronize_one_slot')(errmsg_internal("cannot synchronize local slot \"%s\"", remote_slot.name), errdetail_internal("Local slot's start streaming location LSN(%X/%08X) is ahead of remote slot's LSN(%X/%08X).", shr64(slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */), 32) >>> 0, slot.$m.getUn64(slot.$o + 120 /* data.confirmed_flush */) >>> 0, shr64(remote_slot.confirmed_lsn, 32) >>> 0, remote_slot.confirmed_lsn >>> 0));
      }
      slot_updated = update_local_synced_slot(remote_slot, remote_dbid);
    }
  } else {
    // Otherwise create the slot first.
    let xmin_horizon: TransactionId = InvalidTransactionId;
    let replay_lsn: XLogRecPtr = 0;
    // Skip creating the local slot if remote_slot is invalidated already
    if (remote_slot.invalidated !== RS_INVAL_NONE) {
      return false;
    }
    // We create temporary slots instead of ephemeral slots here because
    // we want the slots to survive after releasing them. This is done to
    // avoid dropping and re-creating the slots in each synchronization
    // cycle if the restart_lsn or catalog_xmin of the remote slot has not
    // caught up.
    ReplicationSlotCreate(remote_slot.name, true, RS_TEMPORARY, remote_slot.two_phase, false, remote_slot.failover, true);
    // The remote slot information can predate a status change record that
    // this standby has already replayed. That happens when the last
    // logical slot on the primary is dropped, and possibly re-created
    // with the same name, after fetch_remote_slots() ran. The resulting
    // deactivation could not invalidate our slot because it did not exist
    // yet, and WAL following the (stale) remote restart_lsn may lack the
    // information logical decoding needs. Checking only whether logical
    // decoding is enabled is not enough, as it can have been disabled and
    // enabled again in the meantime.
    //
    // The check has to come after ReplicationSlotCreate(), which makes
    // the slot both visible and acquired. A deactivation replayed from
    // here on finds the slot in InvalidatePossiblyObsoleteSlot(), signals
    // a recovery conflict and waits for the slot to be released before
    // invalidating it (only in hot standby, which slot synchronization
    // requires anyway). Replay therefore cannot get past that record
    // behind our back, so the slot never needs to be rechecked before
    // being persisted.
    //
    // The check only runs once replay has reached the remote restart_lsn;
    // otherwise it is skipped and the slot is kept as-is. Without this, a
    // standby lagging behind the primary (replay paused, or a large
    // recovery_min_apply_delay) could fetch a live, valid restart_lsn
    // from the primary and have it rejected by
    // StandbyLogicalDecodingEnabledSince(), whose answer reflects only
    // WAL replayed so far and says nothing about an LSN replay hasn't
    // reached yet. That would drop a perfectly good slot every cycle.
    // Skipping the check is safe: only a deactivation at or after the
    // remote restart_lsn can leave the WAL that follows it without the
    // information logical decoding needs, and replay has not reached such
    // a record yet. Replaying it later invalidates the slot whether or
    // not it has been persisted by then.
    //
    // Even so, the comparison uses the remote restart_lsn rather than the
    // local one, so a slot that would have been usable may be dropped;
    // the next cycle fetches fresh information. The slot cannot be kept,
    // as it would go on using the stale restart_lsn.
    replay_lsn = GetXLogReplayRecPtr(null);
    if (remote_slot.restart_lsn <= replay_lsn && !StandbyLogicalDecodingEnabledSince(remote_slot.restart_lsn)) {
      ereport(15, $c, 904, 'synchronize_one_slot')?.(errmsg("could not synchronize replication slot \"%s\"", remote_slot.name), errdetail("Logical decoding was disabled after the remote slot's restart LSN %X/%08X.", shr64(remote_slot.restart_lsn, 32) >>> 0, remote_slot.restart_lsn >>> 0));
      ReplicationSlotDropAcquired(false);
      if (slot_persistence_pending) {
        slot_persistence_pending[0] = true;
      }
      return false;
    }
    // For shorter lines.
    slot = MyReplicationSlot;
    const plugin_name = NameData.alloc();
    // Avoid expensive operations while holding a spinlock.
    namestrcpy(plugin_name, remote_slot.plugin);
    spinOn(slot.$m, slot.$o);
    slot.$m.setU32(slot.$o + 88 /* data.database */, remote_dbid);
    setPlain(slot.data.plugin, plugin_name, 64);
    spinOff(slot.$m, slot.$o);
    reserve_wal_for_local_slot(remote_slot.restart_lsn);
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_EXCLUSIVE);
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
    xmin_horizon = GetOldestSafeDecodingTransactionId(true);
    spinOn(slot.$m, slot.$o);
    slot.effective_catalog_xmin = xmin_horizon;
    slot.$m.setU32(slot.$o + 100 /* data.catalog_xmin */, xmin_horizon);
    spinOff(slot.$m, slot.$o);
    ReplicationSlotsComputeRequiredXmin(true);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
    update_and_persist_local_synced_slot(remote_slot, remote_dbid, slot_persistence_pending);
    slot_updated = true;
  }
  ReplicationSlotRelease();
  return slot_updated;
}

/**
 * Fetch remote slots.
 *
 * If slot_names is NIL, fetches all failover logical slots from the
 * primary server, otherwise fetches only the ones with names in slot_names.
 *
 * Returns a list of remote slot information structures, or NIL if none
 * are found.
 */
export function fetch_remote_slots(wrconn: WalReceiverConn, slot_names: List): List {
  let res: WalRcvExecResult = null;
  let tupslot: TupleTableSlot = null;
  let remote_slot_list: List = null;
  const query = new StringInfoData();
  initStringInfo(query);
  appendStringInfoString(query, $("SELECT slot_name, plugin, confirmed_flush_lsn, restart_lsn, catalog_xmin, two_phase, two_phase_at, failover, database, invalidation_reason FROM pg_catalog.pg_replication_slots WHERE failover and NOT temporary"));
  if (slot_names !== null) {
    let first_slot: boolean = true;
    // Construct the query to fetch only the specified slots
    appendStringInfoString(query, $(" AND slot_name IN ("));
    {
      let slot_name: Ptr = null;
      let slot_name__outerloop: Ptr = intPtr(1);
      for (; slot_name__outerloop; slot_name__outerloop = null) {
        for (let slot_name__state = { l: slot_names, i: 0 } as ForEachState; slot_name__state.l !== null && slot_name__state.i < slot_name__state.l.length && (slot_name = ListCell.at(slot_name__state.l.elements, slot_name__state.i).ptr_value, true); slot_name__state.i++) {
          if (!first_slot) {
            appendStringInfoString(query, $(", "));
          }
          appendStringInfoString(query, quote_literal_cstr(slot_name));
          first_slot = false;
        }
      }
    }
    appendStringInfoChar(query, 41 /* ')' */);
  }
  const slotRow = new Uint32Array([TEXTOID, TEXTOID, LSNOID, LSNOID, XIDOID, BOOLOID, LSNOID, BOOLOID, TEXTOID, TEXTOID]);
  // Execute the query
  res = WalReceiverFunctions.walrcv_exec(wrconn, query.data, 10, slotRow);
  pfree(query.data);
  if (res.status !== WALRCV_OK_TUPLES) {
    throw ereport(21, $c, 1007, 'fetch_remote_slots')(errmsg("could not fetch failover logical slots info from the primary server: %s", res.err));
  }
  tupslot = MakeSingleTupleTableSlot(res.tupledesc, TTSOpsMinimalTuple);
  while (tuplestore_gettupleslot(res.tuplestore, true, false, tupslot)) {
    const isnull = [false];
    const remote_slot: RemoteSlot = new RemoteSlot();
    let d: Datum = 0;
    let col: number = 0;
    remote_slot.name = text_to_cstring(DatumGetPointer(slot_getattr(tupslot, ++col, isnull)));
    remote_slot.plugin = text_to_cstring(DatumGetPointer(slot_getattr(tupslot, ++col, isnull)));
    // It is possible to get null values for LSN and Xmin if slot is
    // invalidated on the primary server, so handle accordingly.
    d = slot_getattr(tupslot, ++col, isnull);
    remote_slot.confirmed_lsn = isnull[0] ? InvalidXLogRecPtr : DatumGetLSN(d);
    d = slot_getattr(tupslot, ++col, isnull);
    remote_slot.restart_lsn = isnull[0] ? InvalidXLogRecPtr : DatumGetLSN(d);
    d = slot_getattr(tupslot, ++col, isnull);
    remote_slot.catalog_xmin = isnull[0] ? InvalidTransactionId : DatumGetTransactionId(d);
    remote_slot.two_phase = DatumGetBool(slot_getattr(tupslot, ++col, isnull));
    d = slot_getattr(tupslot, ++col, isnull);
    remote_slot.two_phase_at = isnull[0] ? InvalidXLogRecPtr : DatumGetLSN(d);
    remote_slot.failover = DatumGetBool(slot_getattr(tupslot, ++col, isnull));
    remote_slot.database = text_to_cstring(DatumGetPointer(slot_getattr(tupslot, ++col, isnull)));
    d = slot_getattr(tupslot, ++col, isnull);
    remote_slot.invalidated = isnull[0] ? RS_INVAL_NONE : GetSlotInvalidationCause(text_to_cstring(DatumGetPointer(d)));
    // Sanity check
    // If restart_lsn, confirmed_lsn or catalog_xmin is invalid but the
    // slot is valid, that means we have fetched the remote_slot in its
    // RS_EPHEMERAL state. In such a case, don't sync it; we can always
    // sync it in the next sync cycle when the remote_slot is persisted
    // and has valid lsn(s) and xmin values.
    //
    // XXX: In future, if we plan to expose 'slot->data.persistency' in
    // pg_replication_slots view, then we can avoid fetching RS_EPHEMERAL
    // slots in the first place.
    if ((remote_slot.restart_lsn === 0 || remote_slot.confirmed_lsn === 0 || remote_slot.catalog_xmin === 0) && remote_slot.invalidated === RS_INVAL_NONE) {
      pfree(remote_slot);
    } else {
      // Create list of remote slots
      remote_slot_list = lappend(remote_slot_list, remote_slot);
    }
    ExecClearTuple(tupslot);
  }
  ExecDropSingleTupleTableSlot(tupslot);
  walrcv_clear_result(res);
  return remote_slot_list;
}

/**
 * Synchronize slots.
 *
 * This function takes a list of remote slots and synchronizes them locally. It
 * creates the slots if not present on the standby and updates existing ones.
 *
 * If slot_persistence_pending is not NULL, it will be set to true if one or
 * more slots could not be persisted. This allows callers such as
 * SyncReplicationSlots() to retry those slots.
 *
 * Returns TRUE if any of the slots gets updated in this sync-cycle.
 */
export function synchronize_slots(wrconn: WalReceiverConn, remote_slot_list: List, slot_persistence_pending: Arr<boolean>): boolean {
  let some_slot_updated: boolean = false;
  // Drop local slots that no longer need to be synced.
  drop_local_obsolete_slots(remote_slot_list);
  // Now sync the slots locally
  {
    let remote_slot: RemoteSlot = null;
    let remote_slot__outerloop: RemoteSlot = intPtr(1);
    for (; remote_slot__outerloop; remote_slot__outerloop = null) {
      for (let remote_slot__state = { l: remote_slot_list, i: 0 } as ForEachState; remote_slot__state.l !== null && remote_slot__state.i < remote_slot__state.l.length && (remote_slot = ListCell.at(remote_slot__state.l.elements, remote_slot__state.i).ptr_value, true); remote_slot__state.i++) {
        const remote_dbid: Oid = get_database_oid(remote_slot.database, false);
        // Use shared lock to prevent a conflict with
        // ReplicationSlotsDropDBSlots(), trying to drop the same slot during
        // a drop-database operation.
        LockSharedObject(DatabaseRelationId, remote_dbid, 0, AccessShareLock);
        some_slot_updated = (+some_slot_updated | +synchronize_one_slot(remote_slot, remote_dbid, slot_persistence_pending)) !== 0;
        UnlockSharedObject(DatabaseRelationId, remote_dbid, 0, AccessShareLock);
      }
    }
  }
  return some_slot_updated;
}

/**
 * Checks the remote server info.
 *
 * We ensure that the 'primary_slot_name' exists on the remote server and the
 * remote server is not a standby node.
 */
export function validate_remote_info(wrconn: WalReceiverConn): void {
  let res: WalRcvExecResult = null;
  const isnull = [false];
  let tupslot: TupleTableSlot = null;
  let remote_in_recovery: boolean = false;
  let primary_slot_valid: boolean = false;
  let started_tx: boolean = false;
  const cmd = new StringInfoData();
  initStringInfo(cmd);
  appendStringInfo(cmd, "SELECT pg_is_in_recovery(), count(*) = 1 FROM pg_catalog.pg_replication_slots WHERE slot_type='physical' AND slot_name=%s", quote_literal_cstr(PrimarySlotName));
  // The syscache access in walrcv_exec() needs a transaction env.
  if (!IsTransactionState()) {
    StartTransactionCommand();
    started_tx = true;
  }
  const slotRow = new Uint32Array([BOOLOID, BOOLOID]);
  res = WalReceiverFunctions.walrcv_exec(wrconn, cmd.data, 2, slotRow);
  pfree(cmd.data);
  if (res.status !== WALRCV_OK_TUPLES) {
    throw ereport(21, $c, 1172, 'validate_remote_info')(errmsg("could not fetch primary slot name \"%s\" info from the primary server: %s", PrimarySlotName, res.err), errhint("Check if \"primary_slot_name\" is configured correctly."));
  }
  tupslot = MakeSingleTupleTableSlot(res.tupledesc, TTSOpsMinimalTuple);
  if (!tuplestore_gettupleslot(res.tuplestore, true, false, tupslot)) {
    throw elog(21, $c, 1179, 'validate_remote_info')("failed to fetch tuple for the primary server slot specified by \"primary_slot_name\"");
  }
  remote_in_recovery = DatumGetBool(slot_getattr(tupslot, 1, isnull));
  // Slot sync is currently not supported on a cascading standby. This is
  // because if we allow it, the primary server needs to wait for all the
  // cascading standbys, otherwise, logical subscribers can still be ahead
  // of one of the cascading standbys which we plan to promote. Thus, to
  // avoid this additional complexity, we restrict it for the time being.
  if (remote_in_recovery) {
    throw ereport(21, $c, 1193, 'validate_remote_info')(errcode(1088), errmsg("cannot synchronize replication slots from a standby server"));
  }
  primary_slot_valid = DatumGetBool(slot_getattr(tupslot, 2, isnull));
  if (!primary_slot_valid) {
    throw ereport(21, $c, 1201, 'validate_remote_info')(errcode(50856066), errmsg("replication slot \"%s\" specified by \"%s\" does not exist on primary server", PrimarySlotName, "primary_slot_name"));
  }
  // translator: second %s is a GUC variable name
  ExecDropSingleTupleTableSlot(tupslot);
  walrcv_clear_result(res);
  if (started_tx) {
    CommitTransactionCommand();
  }
}

/**
 * Checks if dbname is specified in 'primary_conninfo'.
 *
 * Error out if not specified otherwise return it.
 */
export function CheckAndGetDbnameFromConninfo(): Ptr {
  let dbname: Ptr = null;
  // The slot synchronization needs a database connection for walrcv_exec to
  // work.
  dbname = WalReceiverFunctions.walrcv_get_dbname_from_conninfo(PrimaryConnInfo);
  if (dbname === null) {
    throw ereport(21, $c, 1230, 'CheckAndGetDbnameFromConninfo')(errcode(50856066), errmsg("replication slot synchronization requires \"%s\" to be specified in \"%s\"", "dbname", "primary_conninfo"));
  }
  // translator: first %s is a connection option; second %s is a GUC
  // variable name
  return dbname;
}

/**
 * Return true if all necessary GUCs for slot synchronization are set
 * appropriately, otherwise, return false.
 */
export function ValidateSlotSyncParams(elevel: number): boolean {
  // Logical slot sync/creation requires logical decoding to be enabled.
  if (!IsLogicalDecodingEnabled()) {
    ereport(elevel, $c, 1254, 'ValidateSlotSyncParams')?.(errcode(50856066), errmsg("replication slot synchronization requires \"effective_wal_level\" >= \"logical\" on the primary"), errhint("To enable logical decoding on primary, set \"wal_level\" >= \"logical\" or create at least one logical slot when \"wal_level\" = \"replica\"."));
    return false;
  }
  // A physical replication slot(primary_slot_name) is required on the
  // primary to ensure that the rows needed by the standby are not removed
  // after restarting, so that the synchronized slot on the standby will not
  // be invalidated.
  if (PrimarySlotName === null || PrimarySlotName.$m.i8[PrimarySlotName.$o] === 0 /* \x0 */) {
    ereport(elevel, $c, 1270, 'ValidateSlotSyncParams')?.(errcode(50856066), errmsg("replication slot synchronization requires \"%s\" to be set", "primary_slot_name"));
    // translator: %s is a GUC variable name
    return false;
  }
  // hot_standby_feedback must be enabled to cooperate with the physical
  // replication slot, which allows informing the primary about the xmin and
  // catalog_xmin values on the standby.
  if (!hot_standby_feedback) {
    ereport(elevel, $c, 1284, 'ValidateSlotSyncParams')?.(errcode(50856066), errmsg("replication slot synchronization requires \"%s\" to be enabled", "hot_standby_feedback"));
    // translator: %s is a GUC variable name
    return false;
  }
  // The primary_conninfo is required to make connection to primary for
  // getting slots information.
  if (PrimaryConnInfo === null || PrimaryConnInfo.$m.i8[PrimaryConnInfo.$o] === 0 /* \x0 */) {
    ereport(elevel, $c, 1298, 'ValidateSlotSyncParams')?.(errcode(50856066), errmsg("replication slot synchronization requires \"%s\" to be set", "primary_conninfo"));
    // translator: %s is a GUC variable name
    return false;
  }
  return true;
}

/**
 * Re-read the config file for slot synchronization.
 *
 * Exit or throw error if relevant GUCs have changed depending on whether
 * called from slot sync worker or from the SQL function pg_sync_replication_slots()
 */
export function slotsync_reread_config(): void {
  const old_primary_conninfo: Ptr = pstrdup(PrimaryConnInfo);
  const old_primary_slotname: Ptr = pstrdup(PrimarySlotName);
  const old_sync_replication_slots: boolean = sync_replication_slots;
  const old_hot_standby_feedback: boolean = hot_standby_feedback;
  let conninfo_changed: boolean = false;
  let primary_slotname_changed: boolean = false;
  const is_slotsync_worker: boolean = MyBackendType === B_SLOTSYNC_WORKER;
  let parameter_changed: boolean = false;
  if (is_slotsync_worker) {
  }
  set_ConfigReloadPending(0);
  ProcessConfigFile(PGC_SIGHUP);
  conninfo_changed = strcmp(old_primary_conninfo, PrimaryConnInfo) !== 0;
  primary_slotname_changed = strcmp(old_primary_slotname, PrimarySlotName) !== 0;
  pfree(old_primary_conninfo);
  pfree(old_primary_slotname);
  if (old_sync_replication_slots !== sync_replication_slots) {
    if (is_slotsync_worker) {
      ereport(15, $c, 1342, 'slotsync_reread_config')?.(errmsg("replication slot synchronization worker will stop because \"%s\" is disabled", "sync_replication_slots"));
      // translator: %s is a GUC variable name
      proc_exit(0);
    }
    parameter_changed = true;
  } else {
    if (conninfo_changed || primary_slotname_changed || old_hot_standby_feedback !== hot_standby_feedback) {
      if (is_slotsync_worker) {
        ereport(15, $c, 1361, 'slotsync_reread_config')?.(errmsg("replication slot synchronization worker will restart because of a parameter change"));
        // Reset the last-start time for this worker so that the
        // postmaster can restart it without waiting for
        // SLOTSYNC_RESTART_INTERVAL_SEC.
        SlotSyncCtx.last_start_time = 0;
        proc_exit(0);
      }
      parameter_changed = true;
    }
  }
  // If we have reached here with a parameter change, we must be running in
  // SQL function, emit error in such a case.
  if (parameter_changed) {
    throw ereport(21, $c, 1385, 'slotsync_reread_config')(errcode(50856066), errmsg("replication slot synchronization will stop because of a parameter change"));
  }
}

/**
 * Handle receipt of an interrupt indicating a slotsync shutdown message.
 *
 * This is called within the SIGUSR1 handler.  All we do here is set a flag
 * that will cause the next CHECK_FOR_INTERRUPTS() to invoke
 * ProcessSlotSyncMessage().
 */
export function HandleSlotSyncMessageInterrupt(): void {
  set_InterruptPending(1);
  SlotSyncShutdownPending = 1;
  // latch will be set by procsignal_sigusr1_handler
}

/**
 * Handle a PROCSIG_SLOTSYNC_MESSAGE signal, called from ProcessInterrupts().
 *
 * If the current process is the slotsync background worker, log a message
 * and exit cleanly.  If it is a backend executing pg_sync_replication_slots(),
 * raise an error, unless the sync has already finished, in which case there
 * is no need to interrupt the caller.
 */
export function ProcessSlotSyncMessage(): void {
  SlotSyncShutdownPending = 0;
  if (MyBackendType === B_SLOTSYNC_WORKER) {
    ereport(15, $c, 1422, 'ProcessSlotSyncMessage')?.(errmsg("replication slot synchronization worker will stop because promotion is triggered"));
    proc_exit(0);
  } else {
    // If sync has already completed, there is no need to interrupt the
    // caller with an error.
    if (!IsSyncingReplicationSlots()) {
      return;
    }
    throw ereport(21, $c, 1435, 'ProcessSlotSyncMessage')(errcode(325), errmsg("replication slot synchronization will stop because promotion is triggered"));
  }
}

/**
 * Connection cleanup function for slotsync worker.
 *
 * Called on slotsync worker exit.
 */
export function slotsync_worker_disconnect(code: number, arg: Datum): void {
  const wrconn: WalReceiverConn = DatumGetPointer(arg);
  WalReceiverFunctions.walrcv_disconnect(wrconn);
}

/**
 * Cleanup function for slotsync worker.
 *
 * Called on slotsync worker exit.
 */
export function slotsync_worker_onexit(code: number, arg: Datum): void {
  // We need to do slots cleanup here just like WalSndErrorCleanup() does.
  //
  // The startup process during promotion invokes ShutDownSlotSync() which
  // waits for slot sync to finish and it does that by checking the
  // 'syncing' flag. Thus the slot sync worker must be done with slots'
  // release and cleanup to avoid any dangling temporary slots or active
  // slots before it marks itself as finished syncing.
  // Make sure active replication slots are released
  if (MyReplicationSlot !== null) {
    ReplicationSlotRelease();
  }
  // Also cleanup the temporary slots.
  ReplicationSlotCleanup(false);
  spinOn(SlotSyncCtx.$m, SlotSyncCtx.$o + 16);
  SlotSyncCtx.pid = InvalidPid;
  // If syncing_slots is true, it indicates that the process errored out
  // without resetting the flag. So, we need to clean up shared memory and
  // reset the flag here.
  if (syncing_slots) {
    SlotSyncCtx.syncing = false;
    syncing_slots = false;
  }
  spinOff(SlotSyncCtx.$m, SlotSyncCtx.$o + 16);
}

/**
 * Sleep for long enough that we believe it's likely that the slots on primary
 * get updated.
 *
 * If there is no slot activity the wait time between sync-cycles will double
 * (to a maximum of 30s). If there is some slot activity the wait time between
 * sync-cycles is reset to the minimum (200ms).
 */
export function wait_for_slot_activity(some_slot_updated: boolean): void {
  let rc: number = 0;
  if (!some_slot_updated) {
    // No slots were updated, so double the sleep time, but not beyond the
    // maximum allowable value.
    sleep_ms = sleep_ms * 2 < 30000 ? sleep_ms * 2 : 30000;
  } else {
    // Some slots were updated since the last sleep, so reset the sleep
    // time.
    sleep_ms = MIN_SLOTSYNC_WORKER_NAPTIME_MS;
  }
  rc = WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, sleep_ms, WAIT_EVENT_REPLICATION_SLOTSYNC_MAIN);
  if (rc & WL_LATCH_SET) {
    ResetLatch(MyLatch);
  }
}

/**
 * Emit an error if a concurrent sync call is in progress.
 * Otherwise, advertise that a sync is in progress.
 */
export function check_and_set_sync_info(sync_process_pid: number): void {
  spinOn(SlotSyncCtx.$m, SlotSyncCtx.$o + 16);
  // Exit immediately if promotion has been triggered.  This guards against
  // a new worker (or a call to pg_sync_replication_slots()) that starts
  // after the old worker was stopped by ShutDownSlotSync().
  if (SlotSyncCtx.stopSignaled) {
    spinOff(SlotSyncCtx.$m, SlotSyncCtx.$o + 16);
    if (MyBackendType === B_SLOTSYNC_WORKER) {
      ereport(14, $c, 1556, 'check_and_set_sync_info')?.(errmsg("replication slot synchronization worker will not start because promotion was triggered"));
      proc_exit(0);
    } else {
      // For the backend executing SQL function
      // pg_sync_replication_slots().
      throw ereport(21, $c, 1567, 'check_and_set_sync_info')(errcode(325), errmsg("replication slot synchronization will not start because promotion was triggered"));
    }
  }
  if (SlotSyncCtx.syncing) {
    spinOff(SlotSyncCtx.$m, SlotSyncCtx.$o + 16);
    throw ereport(21, $c, 1576, 'check_and_set_sync_info')(errcode(325), errmsg("cannot synchronize replication slots concurrently"));
  }
  // The pid must not be already assigned in SlotSyncCtx
  SlotSyncCtx.syncing = true;
  // Advertise the required PID so that the startup process can kill the
  // slot sync process on promotion.
  SlotSyncCtx.pid = sync_process_pid;
  spinOff(SlotSyncCtx.$m, SlotSyncCtx.$o + 16);
  syncing_slots = true;
}

/** Reset syncing flag. */
export function reset_syncing_flag(): void {
  spinOn(SlotSyncCtx.$m, SlotSyncCtx.$o + 16);
  SlotSyncCtx.syncing = false;
  SlotSyncCtx.pid = InvalidPid;
  spinOff(SlotSyncCtx.$m, SlotSyncCtx.$o + 16);
  syncing_slots = false;
}

/**
 * The main loop of our worker process.
 *
 * It connects to the primary server, fetches logical failover slots
 * information periodically in order to create and sync the slots.
 *
 * Note: If any changes are made here, check if the corresponding SQL
 * function logic in SyncReplicationSlots() also needs to be changed.
 */
export function ReplSlotSyncWorkerMain(startup_data: any, startup_data_len: number): never {
  let wrconn: WalReceiverConn = null;
  let dbname: Ptr = null;
  const err = [null] as Arr<Ptr>;
  const local_sigjmp_buf = allocArray(__jmp_buf_tag, 1);
  const app_name = new StringInfoData();
  // Release postmaster's working memory context
  if (PostmasterContext) {
    MemoryContextDelete(PostmasterContext);
    set_PostmasterContext(null);
  }
  init_ps_display(null);
  // Create a per-backend PGPROC struct in shared memory.  We must do this
  // before we access any shared memory.
  InitProcess();
  // Early initialization.
  BaseInit();
  // If an exception is encountered, processing resumes here.
  //
  // We just need to clean up, report the error, and go away.
  //
  // If we do not have this handling here, then since this worker process
  // operates at the bottom of the exception stack, ERRORs turn into FATALs.
  // Therefore, we create our own exception handler to catch ERRORs.
  for (let $failed = false; ; ) {
    try {
      if ($failed) {
        // since not using PG_TRY, must reset error stack by hand
        set_error_context_stack(null);
        // Prevents interrupts while cleaning up
        set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
        // Report the error to the server log
        EmitErrorReport();
        // We can now go away.  Note that because we called InitProcess, a
        // callback was registered to do ProcKill, which will clean up
        // necessary state.
        proc_exit(0);
      }
      // We can now handle ereport(ERROR)
      set_PG_exception_stack(firstOf(local_sigjmp_buf));
      // Setup signal handling
      pqsignal_be(SIGHUP, SignalHandlerForConfigReload);
      pqsignal_be(SIGINT, StatementCancelHandler);
      pqsignal_be(SIGTERM, die);
      pqsignal_be(SIGFPE, FloatExceptionHandler);
      pqsignal_be(SIGUSR1, procsignal_sigusr1_handler);
      pqsignal_be(SIGUSR2, intPtr(1) as any as any);
      pqsignal_be(SIGPIPE, intPtr(1) as any as any);
      pqsignal_be(SIGCHLD, null);
      check_and_set_sync_info(MyProcPid);
      ereport(15, $c, 1698, 'ReplSlotSyncWorkerMain')?.(errmsg("slot sync worker started"));
      // Register it as soon as SlotSyncCtx->pid is initialized.
      before_shmem_exit(slotsync_worker_onexit, 0);
      // Establishes SIGALRM handler and initialize timeout module. It is needed
      // by InitPostgres to register different timeouts.
      InitializeTimeouts();
      // Load the libpq-specific functions
      load_file($("libpqwalreceiver"), false);
      // Unblock signals (they were blocked when the postmaster forked us)
      sigprocmask(SIG_SETMASK, UnBlockSig, null);
      // Set always-secure search path, so malicious users can't redirect user
      // code (e.g. operators).
      //
      // It's not strictly necessary since we won't be scanning or writing to
      // any user table locally, but it's good to retain it here for added
      // precaution.
      SetConfigOption($("search_path"), $(""), PGC_SUSET, PGC_S_OVERRIDE);
      dbname = CheckAndGetDbnameFromConninfo();
      // Connect to the database specified by the user in primary_conninfo. We
      // need a database connection for walrcv_exec to work which we use to
      // fetch slot information from the remote node. See comments atop
      // libpqrcv_exec.
      //
      // We do not specify a specific user here since the slot sync worker will
      // operate as a superuser. This is safe because the slot sync worker does
      // not interact with user tables, eliminating the risk of executing
      // arbitrary code within triggers.
      InitPostgres(dbname, InvalidOid, null, InvalidOid, 0, null);
      set_Mode(NormalProcessing);
      initStringInfo(app_name);
      if (cluster_name.$m.i8[cluster_name.$o]) {
        appendStringInfo(app_name, "%s_%s", cluster_name, "slotsync worker");
      } else {
        appendStringInfoString(app_name, $("slotsync worker"));
      }
      // Establish the connection to the primary server for slot
      // synchronization.
      wrconn = WalReceiverFunctions.walrcv_connect(PrimaryConnInfo, false, false, false, app_name.data, err);
      if (wrconn === null) {
        throw ereport(21, $c, 1758, 'ReplSlotSyncWorkerMain')(errcode(100663808), errmsg("synchronization worker \"%s\" could not connect to the primary server: %s", app_name.data, err[0]));
      }
      pfree(app_name.data);
      // Register the disconnection callback.
      //
      // XXX: This can be combined with previous cleanup registration of
      // slotsync_worker_onexit() but that will need the connection to be made
      // global and we want to avoid introducing global for this purpose.
      before_shmem_exit(slotsync_worker_disconnect, wrconn ?? 0);
      // Using the specified primary server connection, check that we are not a
      // cascading standby and slot configured in 'primary_slot_name' exists on
      // the primary server.
      validate_remote_info(wrconn);
      // Main loop to synchronize slots
      for (;;) {
        let some_slot_updated: boolean = false;
        let started_tx: boolean = false;
        let remote_slots: List = null;
        CHECK_FOR_INTERRUPTS();
        if (ConfigReloadPending) {
          slotsync_reread_config();
        }
        // The syscache access in fetch_remote_slots() needs a transaction
        // env.
        if (!IsTransactionState()) {
          StartTransactionCommand();
          started_tx = true;
        }
        remote_slots = fetch_remote_slots(wrconn, null);
        some_slot_updated = synchronize_slots(wrconn, remote_slots, null);
        list_free_deep(remote_slots);
        if (started_tx) {
          CommitTransactionCommand();
        }
        wait_for_slot_activity(some_slot_updated);
      }
      // The slot sync worker can't get here because it will only stop when it
      // receives a stop request from the startup process, or when there is an
      // error.
      throw new Error('unreachable');
    } catch ($e) {
      caughtInMain($e);
      $failed = true;
    }
  }
}

/**
 * Update the inactive_since property for synced slots.
 *
 * Note that this function is currently called when we shutdown the slot
 * sync machinery.
 */
export function update_synced_slots_inactive_since(): void {
  let now: TimestampTz = 0n;
  // We need to update inactive_since only when we are promoting standby to
  // correctly interpret the inactive_since if the standby gets promoted
  // without a restart. We don't want the slots to appear inactive for a
  // long time after promotion if they haven't been synchronized recently.
  // Whoever acquires the slot, i.e., makes the slot active, will reset it.
  if (!StandbyMode) {
    return;
  }
  // The slot sync worker or the SQL function mustn't be running by now
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
  for (let i: number = 0; i < max_replication_slots + max_repack_replication_slots; i++) {
    const s: ReplicationSlot = ReplicationSlot.at(ReplicationSlotCtl.replication_slots, i);
    // Check if it is a synchronized slot
    if (s.in_use && s.$m.getBool(s.$o + 201 /* data.synced */)) {
      // The slot must not be acquired by any process
      // Use the same inactive_since time for all the slots.
      if (now === 0n) {
        now = GetCurrentTimestamp();
      }
      ReplicationSlotSetInactiveSince(s, now, true);
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
}

/**
 * Shut down slot synchronization.
 *
 * This function sets stopSignaled=true and wakes up the slot sync process
 * (either worker or backend running the SQL function pg_sync_replication_slots())
 * so that worker can exit or the SQL function pg_sync_replication_slots() can
 * finish. It also waits till the slot sync worker has exited or
 * pg_sync_replication_slots() has finished.
 */
export function ShutDownSlotSync(): void {
  let sync_process_pid: number = 0;
  spinOn(SlotSyncCtx.$m, SlotSyncCtx.$o + 16);
  SlotSyncCtx.stopSignaled = true;
  // Return if neither the slot sync worker is running nor the function
  // pg_sync_replication_slots() is executing.
  if (!SlotSyncCtx.syncing) {
    spinOff(SlotSyncCtx.$m, SlotSyncCtx.$o + 16);
    update_synced_slots_inactive_since();
    return;
  }
  sync_process_pid = SlotSyncCtx.pid;
  spinOff(SlotSyncCtx.$m, SlotSyncCtx.$o + 16);
  // Signal process doing slotsync, if any, asking it to stop.
  if (sync_process_pid !== InvalidPid) {
    SendProcSignal(sync_process_pid, PROCSIG_SLOTSYNC_MESSAGE, -1);
  }
  // Wait for slot sync to end
  for (;;) {
    let rc: number = 0;
    // Wait a bit, we don't expect to have to wait long
    rc = WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, 10, WAIT_EVENT_REPLICATION_SLOTSYNC_SHUTDOWN);
    if (rc & WL_LATCH_SET) {
      ResetLatch(MyLatch);
      CHECK_FOR_INTERRUPTS();
    }
    spinOn(SlotSyncCtx.$m, SlotSyncCtx.$o + 16);
    // Ensure that no process is syncing the slots.
    if (!SlotSyncCtx.syncing) {
      break;
    }
    spinOff(SlotSyncCtx.$m, SlotSyncCtx.$o + 16);
  }
  spinOff(SlotSyncCtx.$m, SlotSyncCtx.$o + 16);
  update_synced_slots_inactive_since();
}

/**
 * SlotSyncWorkerCanRestart
 *
 * Return true, indicating worker is allowed to restart, if enough time has
 * passed since it was last launched to reach SLOTSYNC_RESTART_INTERVAL_SEC.
 * Otherwise return false.
 *
 * This is a safety valve to protect against continuous respawn attempts if the
 * worker is dying immediately at launch. Note that since we will retry to
 * launch the worker from the postmaster main loop, we will get another
 * chance later.
 */
export function SlotSyncWorkerCanRestart(): boolean {
  const curtime: number = time(null);
  // If first time through, or time somehow went backwards, always update
  // last_start_time to match the current clock and allow worker start.
  // Otherwise allow it only once enough time has elapsed.
  if (SlotSyncCtx.last_start_time === 0 || curtime < SlotSyncCtx.last_start_time || curtime - SlotSyncCtx.last_start_time >= SLOTSYNC_RESTART_INTERVAL_SEC) {
    SlotSyncCtx.last_start_time = curtime;
    return true;
  }
  return false;
}

/**
 * Is current process syncing replication slots?
 *
 * Could be either backend executing SQL function or slot sync worker.
 */
export function IsSyncingReplicationSlots(): boolean {
  return syncing_slots;
}

/** Register shared memory space needed for slot synchronization. */
export function SlotSyncShmemRequest(arg: any): void {
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Slot Sync Data"), size: SlotSyncCtxStruct.$size, ptr: viewRef(globalRef(() => SlotSyncCtx, (v) => { SlotSyncCtx = v; }, "ptr"), SlotSyncCtxStruct) }));
}

/** Initialize shared memory for slot synchronization. */
export function SlotSyncShmemInit(arg: any): void {
  memset(SlotSyncCtx, 0, SlotSyncCtxStruct.$size);
  SlotSyncCtx.pid = InvalidPid;
  SpinLockInit(refAt(SlotSyncCtx, 16, "i32"));
}

/** Error cleanup callback for slot sync SQL function. */
export function slotsync_failure_callback(code: number, arg: Datum): void {
  const wrconn: WalReceiverConn = DatumGetPointer(arg);
  // We need to do slots cleanup here just like WalSndErrorCleanup() does.
  //
  // The startup process during promotion invokes ShutDownSlotSync() which
  // waits for slot sync to finish and it does that by checking the
  // 'syncing' flag. Thus the SQL function must be done with slots' release
  // and cleanup to avoid any dangling temporary slots or active slots
  // before it marks itself as finished syncing.
  // Make sure active replication slots are released
  if (MyReplicationSlot !== null) {
    ReplicationSlotRelease();
  }
  // Also cleanup the synced temporary slots.
  ReplicationSlotCleanup(true);
  // The set syncing_slots indicates that the process errored out without
  // resetting the flag. So, we need to clean up shared memory and reset the
  // flag here.
  if (syncing_slots) {
    reset_syncing_flag();
  }
  WalReceiverFunctions.walrcv_disconnect(wrconn);
}

/** Helper function to extract slot names from a list of remote slots */
export function extract_slot_names(remote_slots: List): List {
  let slot_names: List = null;
  {
    let remote_slot: RemoteSlot = null;
    let remote_slot__outerloop: RemoteSlot = intPtr(1);
    for (; remote_slot__outerloop; remote_slot__outerloop = null) {
      for (let remote_slot__state = { l: remote_slots, i: 0 } as ForEachState; remote_slot__state.l !== null && remote_slot__state.i < remote_slot__state.l.length && (remote_slot = ListCell.at(remote_slot__state.l.elements, remote_slot__state.i).ptr_value, true); remote_slot__state.i++) {
        let slot_name: Ptr = null;
        slot_name = pstrdup(remote_slot.name);
        slot_names = lappend(slot_names, slot_name);
      }
    }
  }
  return slot_names;
}

/**
 * Synchronize the failover enabled replication slots using the specified
 * primary server connection.
 *
 * Repeatedly fetches and updates replication slot information from the
 * primary until all slots are at least "sync ready".
 *
 * Exits early if promotion is triggered or certain critical
 * configuration parameters have changed.
 */
export function SyncReplicationSlots(wrconn: WalReceiverConn): void {
  before_shmem_exit(slotsync_failure_callback, wrconn ?? 0);
  const $ctx1 = tryStart();
  try {
    {
      let remote_slots: List = null;
      let slot_names: List = null; // List of slot names to track
      let sync_retry_ctx: MemoryContextData = null;
      check_and_set_sync_info(MyProcPid);
      validate_remote_info(wrconn);
      // Setup and use a per-sync-cycle memory context, which is reset every
      // time we loop below. This avoids having to retail freeing the memory
      // used in each sync cycle.
      sync_retry_ctx = AllocSetContextCreateInternal(CurrentMemoryContext, $("slot sync retry context"), 0, 8192, 8388608);
      // Retry until all the slots are sync-ready
      for (;;) {
        const slot_persistence_pending = [false];
        let some_slot_updated: boolean = false;
        let oldctx: MemoryContextData = null;
        // Check for interrupts and config changes
        CHECK_FOR_INTERRUPTS();
        if (ConfigReloadPending) {
          slotsync_reread_config();
        }
        // We must be in a valid transaction state
        MemoryContextReset(sync_retry_ctx);
        oldctx = MemoryContextSwitchTo(sync_retry_ctx);
        // Fetch remote slot info for the given slot_names. If slot_names
        // is NIL, fetch all failover-enabled slots. Note that we reuse
        // slot_names from the first iteration; re-fetching all failover
        // slots each time could cause an endless loop. Instead of
        // reprocessing only the pending slots in each iteration, it's
        // better to process all the slots received in the first
        // iteration. This ensures that by the time we're done, all slots
        // reflect the latest values.
        remote_slots = fetch_remote_slots(wrconn, slot_names);
        // Attempt to synchronize slots
        some_slot_updated = synchronize_slots(wrconn, remote_slots, slot_persistence_pending);
        // slot_names must survive later sync_retry_ctx resets, so copy it
        // in the outer context.
        MemoryContextSwitchTo(oldctx);
        // If slot_persistence_pending is true, extract slot names for
        // future iterations (only needed if we haven't done it yet)
        if (slot_names === null && slot_persistence_pending[0]) {
          slot_names = extract_slot_names(remote_slots);
        }
        // Done if all slots are persisted i.e are sync-ready
        if (!slot_persistence_pending[0]) {
          break;
        }
        // wait before retrying again
        wait_for_slot_activity(some_slot_updated);
      }
      MemoryContextDelete(sync_retry_ctx);
      if (slot_names) {
        list_free_deep(slot_names);
      }
      // Cleanup the synced temporary slots
      ReplicationSlotCleanup(true);
      // We are done with sync, so reset sync flag
      reset_syncing_flag();
    }
    cancel_before_shmem_exit(slotsync_failure_callback, wrconn ?? 0);
  } catch ($e) {
    catchError($e, $ctx1);
    {
      cancel_before_shmem_exit(slotsync_failure_callback, wrconn ?? 0);
      slotsync_failure_callback(0, wrconn ?? 0);
      throw rethrow();
    }
  }
  tryEnd($ctx1);
}

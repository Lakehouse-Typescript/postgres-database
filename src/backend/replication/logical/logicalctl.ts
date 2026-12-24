// logicalctl.c
//   Functionality to control logical decoding status online.
//
// This module enables dynamic control of logical decoding availability.
// Logical decoding becomes active under two conditions: when the wal_level
// parameter is set to 'logical', or when at least one valid logical replication
// slot exists with wal_level set to 'replica'. The system disables logical
// decoding when neither condition is met. Therefore, the dynamic control
// of logical decoding availability is required only when wal_level is set
// to 'replica'. Logical decoding is always enabled when wal_level='logical'
// and always disabled when wal_level='minimal'.
//
// The core concept of dynamically enabling and disabling logical decoding
// is to separately control two aspects: writing information required for
// logical decoding to WAL records, and using logical decoding itself. During
// activation, we first enable logical WAL writing while keeping logical
// decoding disabled. This change is reflected in the read-only
// effective_wal_level GUC parameter. Once we ensure that all processes have
// updated to the latest effective_wal_level value, we then enable logical
// decoding. Deactivation follows a similar careful, multi-step process
// in reverse order.
//
// While activation occurs synchronously right after creating the first
// logical slot, deactivation happens asynchronously through the checkpointer
// process. This design avoids a race condition at the end of recovery; see
// the comments in UpdateLogicalDecodingStatusEndOfRecovery() for details.
// Asynchronous deactivation also avoids excessive toggling of the logical
// decoding status in workloads that repeatedly create and drop a single
// logical slot. On the other hand, this lazy approach can delay changes
// to effective_wal_level and the disabling logical decoding, especially
// when the checkpointer is busy with other tasks. We chose this lazy approach
// in all deactivation paths to keep the implementation simple, even though
// laziness is strictly required only for end-of-recovery cases. Future work
// might address this limitation either by using a dedicated worker instead
// of the checkpointer, or by implementing synchronous waiting during slot
// drops if workloads are significantly affected by the lazy deactivation
// of logical decoding.
//
// Standby servers use the primary server's effective_wal_level and logical
// decoding status. Unlike normal activation and deactivation, these
// are updated simultaneously without status change coordination, solely by
// replaying XLOG_LOGICAL_DECODING_STATUS_CHANGE records. The local wal_level
// setting has no effect during this time. Upon promotion, we update the
// logical decoding status based on local conditions: the wal_level value and
// the presence of logical slots.
//
// In the future, we could extend support to include automatic transitions
// of effective_wal_level between 'minimal' and 'logical' WAL levels. However,
// this enhancement would require additional coordination mechanisms and
// careful implementation of operations such as terminating walsenders and
// archiver processes while carefully considering the sequence of operations
// to ensure system stability during these transitions.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/replication/logical/logicalctl.c
import { GetTopTransactionIdIfAny } from '../../access/transam/xact.ts';
import { RecoveryInProgress, XLogFlush, wal_level } from '../../access/transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterData } from '../../access/transam/xloginsert.ts';
import { WakeupCheckpointer } from '../../postmaster/checkpointer.ts';
import { CheckLogicalSlotExists } from '../slot.ts';
import { before_shmem_exit, cancel_before_shmem_exit } from '../../storage/ipc/ipc.ts';
import { EmitProcSignalBarrier, WaitForProcSignalBarrier } from '../../storage/ipc/procsignal.ts';
import { ShmemRequestStructWithOpts } from '../../storage/ipc/shmem.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { errcode, errdetail, errmsg } from '../../utils/error/elog.ts';
import { CritSectionCount, IsUnderPostmaster, set_CritSectionCount } from '../../utils/init/globals.ts';
import { InjectionPointRun } from '../../utils/misc/injection_point.ts';
import { RM_XLOG_ID } from '../../../include/access/rmgr.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { WAL_LEVEL_LOGICAL, WAL_LEVEL_MINIMAL, WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { XLOG_LOGICAL_DECODING_STATUS_CHANGE } from '../../../include/catalog/pg_control.ts';
import { LWLockPadded, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { PROCSIGNAL_BARRIER_UPDATE_XLOG_LOGICAL_INFO } from '../../../include/storage/procsignal.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { $, Datum, Mem, Ptr, View, allocator, asView, globalRef, reserve, reserved, struct, typed, viewRef } from '../../../runtime/c.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../../runtime/error.ts';
import { testing } from '../../../runtime/testing.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';

/**
 * Struct for controlling the logical decoding status.
 *
 * This struct is protected by LogicalDecodingControlLock.
 */
export class LogicalDecodingCtlData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get xlog_logical_info(): boolean { return this.$m.getBool(this.$o); }
  set xlog_logical_info(v: boolean) { this.$m.setBool(this.$o, v); }
  get logical_decoding_enabled(): boolean { return this.$m.getBool(this.$o + 1); }
  set logical_decoding_enabled(v: boolean) { this.$m.setBool(this.$o + 1, v); }
  get pending_disable(): boolean { return this.$m.getBool(this.$o + 2); }
  set pending_disable(v: boolean) { this.$m.setBool(this.$o + 2, v); }
  get last_replayed_enable_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 8); }
  set last_replayed_enable_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 8, v); }
  static of(p: any): LogicalDecodingCtlData { return p === null || p.constructor === LogicalDecodingCtlData ? p : p.$m !== undefined ? new LogicalDecodingCtlData(p.$m, p.$o) : asView(LogicalDecodingCtlData, p); }
  static at(p: Ptr, i: number): LogicalDecodingCtlData { return new LogicalDecodingCtlData(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): LogicalDecodingCtlData { return new LogicalDecodingCtlData(p.$m, p.$o + n); }
  static alloc(n: number = 16): LogicalDecodingCtlData { const o = reserve(n); return new LogicalDecodingCtlData(reserved, o); }
  static palloc(n: number = 16): LogicalDecodingCtlData { const o = allocator.take(allocator.current(), n); return new LogicalDecodingCtlData(reserved, o); }
  static $size = 16;
}

/** For error reports. */
const $c = 'logicalctl.c';

// Struct for controlling the logical decoding status.
//
// This struct is protected by LogicalDecodingControlLock.
// This is the authoritative value used by all processes to determine
// whether to write additional information required by logical decoding to
// WAL. Since this information could be checked frequently, each process
// caches this value in XLogLogicalInfo for better performance.
// True if logical decoding is available in the system
// True if logical decoding might need to be disabled
// End LSN of the last XLOG_LOGICAL_DECODING_STATUS_CHANGE record that
// enabled logical decoding, or InvalidXLogRecPtr if none has been
// replayed since the server started. Checking it with
// logical_decoding_enabled tells from which point on WAL was written with
// logical decoding enabled; see StandbyLogicalDecodingEnabledSince().
//
// WAL records that disable logical decoding are deliberately not tracked
// here. logical_decoding_enabled is false while decoding is off, which is
// all the check needs.
//
// This is maintained only during recovery and is not persisted, so it
// says nothing about a status change replayed in an earlier server run.
export let LogicalDecodingCtl: LogicalDecodingCtlData = null;
export function set_LogicalDecodingCtl(v: LogicalDecodingCtlData): LogicalDecodingCtlData { return (LogicalDecodingCtl = v); }

export const LogicalDecodingCtlShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: LogicalDecodingCtlShmemRequest, init_fn: LogicalDecodingCtlShmemInit });

// A process-local cache of LogicalDecodingCtl->xlog_logical_info. This is
// initialized at process startup, and updated when processing the process
// barrier signal in ProcessBarrierUpdateXLogLogicalInfo(). If the process
// is in an XID-assigned transaction, the cache update is delayed until the
// transaction ends. See the comments for XLogLogicalInfoUpdatePending for details.
export let XLogLogicalInfo: boolean = false;
export function set_XLogLogicalInfo(v: boolean): boolean { return (XLogLogicalInfo = v); }

// When receiving the PROCSIGNAL_BARRIER_UPDATE_XLOG_LOGICAL_INFO signal, if
// an XID is assigned to the current transaction, the process sets this flag and
// delays the XLogLogicalInfo update until the transaction ends. This ensures
// that the XLogLogicalInfo value (typically accessed via XLogLogicalInfoActive)
// remains consistent throughout the transaction.
export let XLogLogicalInfoUpdatePending: boolean = false;
export function set_XLogLogicalInfoUpdatePending(v: boolean): boolean { return (XLogLogicalInfoUpdatePending = v); }

export function LogicalDecodingCtlShmemRequest(arg: any): void {
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Logical decoding control"), size: LogicalDecodingCtlData.$size, ptr: viewRef(globalRef(() => LogicalDecodingCtl, (v) => { LogicalDecodingCtl = v; }, "ptr"), LogicalDecodingCtlData) }));
}

export function LogicalDecodingCtlShmemInit(arg: any): void {
  LogicalDecodingCtl.xlog_logical_info = false;
  LogicalDecodingCtl.logical_decoding_enabled = false;
  LogicalDecodingCtl.pending_disable = false;
  LogicalDecodingCtl.last_replayed_enable_lsn = InvalidXLogRecPtr;
}

/**
 * Initialize the logical decoding status in shmem at server startup. This
 * must be called ONCE during postmaster or standalone-backend startup.
 */
export function StartupLogicalDecodingStatus(last_status: boolean): void {
  // Logical decoding is always disabled when 'minimal' WAL level
  if (wal_level === WAL_LEVEL_MINIMAL) {
    return;
  }
  // Set the initial logical decoding status based on the last status. If
  // logical decoding was enabled before the last shutdown, it remains
  // enabled as we might have set wal_level='logical' or have at least one
  // logical slot.
  LogicalDecodingCtl.xlog_logical_info = last_status;
  LogicalDecodingCtl.logical_decoding_enabled = last_status;
}

/** Update the XLogLogicalInfo cache. */
export function update_xlog_logical_info(): void {
  XLogLogicalInfo = IsXLogLogicalInfoEnabled();
}

/**
 * Initialize XLogLogicalInfo backend-private cache. This routine is called
 * during process initialization.
 */
export function InitializeProcessXLogLogicalInfo(): void {
  update_xlog_logical_info();
}

/**
 * This routine is called when we are told to update XLogLogicalInfo
 * by a ProcSignalBarrier.
 */
export function ProcessBarrierUpdateXLogLogicalInfo(): boolean {
  if (GetTopTransactionIdIfAny() !== InvalidTransactionId) {
    // Delay updating XLogLogicalInfo until the transaction end
    XLogLogicalInfoUpdatePending = true;
  } else {
    update_xlog_logical_info();
  }
  return true;
}

/**
 * Check the shared memory state and return true if logical decoding is
 * enabled on the system.
 */
export function IsLogicalDecodingEnabled(): boolean {
  let enabled: boolean = false;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 55).lock, LW_SHARED);
  enabled = LogicalDecodingCtl.logical_decoding_enabled;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 55).lock);
  return enabled;
}

/**
 * Return true if logical decoding has been enabled continuously from the given
 * LSN up to the current replay position, that is, if the WAL in that range
 * was written with logical decoding enabled.
 *
 * The given LSN must have been replayed already; nothing can be said about
 * WAL this server has not replayed yet. The caller is responsible for checking
 * that.
 */
export function StandbyLogicalDecodingEnabledSince(lsn: XLogRecPtr): boolean {
  let result: boolean = false;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 55).lock, LW_SHARED);
  result = LogicalDecodingCtl.logical_decoding_enabled && lsn >= LogicalDecodingCtl.last_replayed_enable_lsn;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 55).lock);
  return result;
}

/**
 * Returns true if logical WAL logging is enabled based on the shared memory
 * status.
 */
export function IsXLogLogicalInfoEnabled(): boolean {
  let xlog_logical_info: boolean = false;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 55).lock, LW_SHARED);
  xlog_logical_info = LogicalDecodingCtl.xlog_logical_info;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 55).lock);
  return xlog_logical_info;
}

/**
 * Apply a pending XLogLogicalInfo update at end of the top-level transaction.
 *
 * This is called from CommitTransaction(), PrepareTransaction(), and
 * CleanupTransaction(), which are the only places where the top-level XID is
 * reset, so the next transaction always starts with the latest value.
 */
export function AtEOXact_LogicalCtl(): void {
  // Update the local cache if there is a pending update
  if (XLogLogicalInfoUpdatePending) {
    update_xlog_logical_info();
    XLogLogicalInfoUpdatePending = false;
  }
}

/**
 * Writes an XLOG_LOGICAL_DECODING_STATUS_CHANGE WAL record with the given
 * status.
 */
export function write_logical_decoding_status_update_record(status_in: boolean): void {
  const status = [status_in];
  let recptr: XLogRecPtr = 0;
  XLogBeginInsert();
  XLogRegisterData(typed(status, "bool"), 1);
  recptr = XLogInsert(RM_XLOG_ID, XLOG_LOGICAL_DECODING_STATUS_CHANGE);
  XLogFlush(recptr);
}

/**
 * A PG_ENSURE_ERROR_CLEANUP callback for activating logical decoding.
 *
 * Rather than directly reverting xlog_logical_info here, we request
 * that the checkpointer handle it via the normal disable path. This
 * avoids race conditions when multiple backends attempt concurrent
 * activation: the checkpointer will reset xlog_logical_info when
 * no valid logical slots exist.
 */
export function abort_logical_decoding_activation(code: number, arg: Datum): void {
  elog(14, $c, 327, 'abort_logical_decoding_activation')?.("aborting logical decoding activation process");
  RequestDisableLogicalDecoding();
}

/**
 * Enable logical decoding if disabled.
 *
 * If this function is called during recovery, it just checks that logical
 * decoding is still enabled, since the logical decoding status cannot be
 * changed during this time. The logical decoding status depends on the
 * status on the primary.
 *
 * Note that there is no interlock between logical decoding activation
 * and slot creation. To ensure enabling logical decoding, the caller
 * needs to call this function after creating a logical slot before
 * initializing the logical decoding context.
 */
export function EnsureLogicalDecodingEnabled(): void {
  // Logical decoding is always enabled
  if (wal_level >= WAL_LEVEL_LOGICAL) {
    return;
  }
  if (RecoveryInProgress()) {
    // The caller has already checked that logical decoding is enabled via
    // CheckLogicalDecodingRequirements(), but the status could have been
    // disabled concurrently before we created our slot: either by
    // replaying an XLOG_LOGICAL_DECODING_STATUS_CHANGE record, or by
    // UpdateLogicalDecodingStatusEndOfRecovery() upon promotion. We
    // cannot enable logical decoding during recovery, so raise an error.
    //
    // Our slot has already been created, so its in_use flag is set and
    // the slot scans performed by a deactivation can see it. It
    // guarantees that this check doesn't miss a concurrent deactivation:
    // UpdateLogicalDecodingStatusEndOfRecovery() won't disable logical
    // decoding since CheckLogicalSlotExists() finds our valid slot, and
    // replaying a status change record after this check invalidates our
    // slot, so this slot creation fails afterwards anyway (by a recovery
    // conflict or the requirement re-check in
    // CreateInitDecodingContext()). Hence, this check only needs to catch
    // deactivations that completed before our slot's in_use flag was set.
    if (!IsLogicalDecodingEnabled()) {
      throw ereport(21, $c, 376, 'EnsureLogicalDecodingEnabled')(errcode(325), errmsg("logical decoding on standby requires \"effective_wal_level\" >= \"logical\" on the primary"), errdetail("Logical decoding was concurrently disabled during the logical replication slot creation."));
    }
    return;
  }
  // Ensure to abort the activation process in cases where there in an
  // interruption during the wait.
  before_shmem_exit(abort_logical_decoding_activation, 0);
  const $ctx1 = tryStart();
  try {
    {
      EnableLogicalDecoding(InvalidXLogRecPtr);
    }
    cancel_before_shmem_exit(abort_logical_decoding_activation, 0);
  } catch ($e) {
    catchError($e, $ctx1);
    {
      cancel_before_shmem_exit(abort_logical_decoding_activation, 0);
      abort_logical_decoding_activation(0, 0);
      throw rethrow();
    }
  }
  tryEnd($ctx1);
}

/**
 * A workhorse function to enable logical decoding.
 *
 * lsn is the end LSN of the XLOG_LOGICAL_DECODING_STATUS_CHANGE record
 * being replayed, and is InvalidXLogRecPtr when not called from redo.
 */
export function EnableLogicalDecoding(lsn: XLogRecPtr): void {
  let in_recovery: boolean = false;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 55).lock, LW_EXCLUSIVE);
  // Remember where logical decoding was enabled. This has to happen before
  // the early return below, because replay can reach here with the status
  // already on. For example, CreateCheckPoint() fixes the redo point before
  // it records logicalDecodingEnabled, so a checkpoint can claim logical
  // decoding is enabled while the record that enabled it still follows the
  // redo point.
  if (lsn !== 0) {
    LogicalDecodingCtl.last_replayed_enable_lsn = lsn;
  }
  // Return if it is already enabled
  if (LogicalDecodingCtl.logical_decoding_enabled) {
    LogicalDecodingCtl.pending_disable = false;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 55).lock);
    return;
  }
  // Set logical info WAL logging in shmem. All process starts after this
  // point will include the information required by logical decoding to WAL
  // records.
  LogicalDecodingCtl.xlog_logical_info = true;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 55).lock);
  // Tell all running processes to reflect the xlog_logical_info update, and
  // wait. This ensures that all running processes have enabled logical
  // information WAL logging.
  WaitForProcSignalBarrier(EmitProcSignalBarrier(PROCSIGNAL_BARRIER_UPDATE_XLOG_LOGICAL_INFO));
  if (testing) {
    InjectionPointRun($("logical-decoding-activation"), null);
  }
  in_recovery = RecoveryInProgress();
  // There could be some transactions that might have started with the old
  // status, but we don't need to wait for these transactions to complete as
  // long as they have valid XIDs. These transactions will appear in the
  // xl_running_xacts record and therefore the snapshot builder will not try
  // to decode the transaction during the logical decoding initialization.
  //
  // There is a theoretical case where a transaction decides whether to
  // include logical-info to WAL records before getting an XID. In this
  // case, the transaction won't appear in xl_running_xacts.
  //
  // For operations that do not require an XID assignment, the process
  // starts including logical-info immediately upon receiving the signal
  // (barrier). If such an operation checks the effective_wal_level multiple
  // times within a single execution, the resulting WAL records might be
  // inconsistent (i.e., logical-info is included in some records but not in
  // others). However, this is harmless because logical decoding generally
  // ignores WAL records that are not associated with an assigned XID.
  //
  // One might think we need to wait for all running transactions, including
  // those without XIDs and read-only transactions, to finish before
  // enabling logical decoding. However, such a requirement would force the
  // slot creation to wait for a potentially very long time due to
  // long-running read queries, which is practically unacceptable.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 55).lock, LW_EXCLUSIVE);
  // Re-check whether logical decoding got enabled while we waited for the
  // barrier above.
  if (LogicalDecodingCtl.logical_decoding_enabled) {
    LogicalDecodingCtl.pending_disable = false;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 55).lock);
    return;
  }
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // We enable logical decoding first, followed by writing the WAL record.
  // This sequence ensures logical decoding becomes available on the primary
  // first.
  LogicalDecodingCtl.logical_decoding_enabled = true;
  if (!in_recovery) {
    write_logical_decoding_status_update_record(true);
  }
  LogicalDecodingCtl.pending_disable = false;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 55).lock);
  // We log the activation message after releasing the slot lock. This is
  // safe because the activation is performed while holding a logical slot,
  // meaning, a concurrent deactivation cannot interleave its log message
  // ahead of ours.
  if (!in_recovery) {
    ereport(15, $c, 513, 'EnableLogicalDecoding')?.(errmsg("logical decoding is enabled upon creating a new logical replication slot"));
  }
}

/**
 * Initiate a request for disabling logical decoding.
 *
 * Note that this function does not verify whether logical slots exist. The
 * checkpointer will verify if logical decoding should actually be disabled.
 *
 * This may be called during recovery, for example when a standby invalidates
 * its last valid logical slot. That is safe because the queued request is only
 * acted upon outside recovery. See the RecoveryInProgress() check in
 * DisableLogicalDecodingIfNecessary().
 */
export function RequestDisableLogicalDecoding(): void {
  if (wal_level !== WAL_LEVEL_REPLICA) {
    return;
  }
  // It's possible that we might not actually need to disable logical
  // decoding if someone creates a new logical slot concurrently. We set the
  // flag anyway and the checkpointer will check it and disable logical
  // decoding if necessary.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 55).lock, LW_EXCLUSIVE);
  LogicalDecodingCtl.pending_disable = true;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 55).lock);
  WakeupCheckpointer();
  elog(14, $c, 546, 'RequestDisableLogicalDecoding')?.("requested disabling logical decoding");
}

/**
 * Disable logical decoding if necessary.
 *
 * This function disables logical decoding upon a request initiated by
 * RequestDisableLogicalDecoding(). Otherwise, it performs no action.
 */
export function DisableLogicalDecodingIfNecessary(): void {
  let pending_disable: boolean = false;
  if (wal_level !== WAL_LEVEL_REPLICA) {
    return;
  }
  // Sanity check as we cannot disable logical decoding while holding a
  // logical slot.
  // During recovery the logical decoding status follows the primary via WAL
  // replay, so we must not disable it here. A pending_disable request
  // queued during recovery, for example by a local slot invalidation, is
  // intentionally left for the end-of-recovery transition or the
  // post-promotion checkpointer to act on. See
  // UpdateLogicalDecodingStatusEndOfRecovery().
  if (RecoveryInProgress()) {
    return;
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 55).lock, LW_SHARED);
  pending_disable = LogicalDecodingCtl.pending_disable;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 55).lock);
  // Quick return if no pending disable request
  if (!pending_disable) {
    return;
  }
  DisableLogicalDecoding();
}

/** A workhorse function to disable logical decoding. */
export function DisableLogicalDecoding(): void {
  const in_recovery: boolean = RecoveryInProgress();
  let was_enabled: boolean = false;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 55).lock, LW_EXCLUSIVE);
  // Check if we can disable logical decoding.
  //
  // Nothing to do if both flags are already off, or if valid slots exist
  // (skip the slot check during recovery because the existing slots will be
  // invalidated after disabling logical decoding.)
  if (!LogicalDecodingCtl.logical_decoding_enabled && !LogicalDecodingCtl.xlog_logical_info || !in_recovery && CheckLogicalSlotExists()) {
    LogicalDecodingCtl.pending_disable = false;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 55).lock);
    return;
  }
  // Remember if logical decoding was enabled. An interrupted activation can
  // leave xlog_logical_info=true while logical_decoding_enabled remains
  // false.
  was_enabled = LogicalDecodingCtl.logical_decoding_enabled;
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // We need to disable logical decoding first and then disable logical
  // information WAL logging in order to ensure that no logical decoding
  // processes WAL records with insufficient information.
  LogicalDecodingCtl.logical_decoding_enabled = false;
  // Write the WAL to disable logical decoding on standbys too
  if (!in_recovery && was_enabled) {
    write_logical_decoding_status_update_record(false);
  }
  // Now disable logical information WAL logging
  LogicalDecodingCtl.xlog_logical_info = false;
  LogicalDecodingCtl.pending_disable = false;
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // Logging under the lock guarantees our "is disabled" message appears in
  // the server log before its eventual "is enabled", making server log
  // diagnostics easy.
  if (!in_recovery && was_enabled) {
    ereport(15, $c, 650, 'DisableLogicalDecoding')?.(errmsg("logical decoding is disabled because there are no valid logical replication slots"));
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 55).lock);
  // Tell all running processes to reflect the xlog_logical_info update.
  // Unlike when enabling logical decoding, we don't need to wait for all
  // processes to complete it in this case. We already disabled logical
  // decoding and it's always safe to write logical information to WAL
  // records, even when not strictly required. Therefore, we don't need to
  // wait for all running transactions to finish either.
  EmitProcSignalBarrier(PROCSIGNAL_BARRIER_UPDATE_XLOG_LOGICAL_INFO);
}

/**
 * Update the logical decoding status at end of recovery, synchronizing
 * process-local WAL logging state when necessary. This function must
 * be called before accepting writes.
 */
export function UpdateLogicalDecodingStatusEndOfRecovery(): void {
  let new_status: boolean = false;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 55).lock, LW_EXCLUSIVE);
  // With 'minimal' WAL level, no logical replication slot can exist (see
  // RestoreSlotFromDisk()), so the new status is always false. However,
  // logical decoding could have been enabled during recovery by replaying
  // an XLOG_LOGICAL_DECODING_STATUS_CHANGE record from WAL generated with a
  // higher wal_level, e.g. if the server crashed right after the last
  // logical slot was dropped and then restarted with wal_level='minimal'.
  // The code below disables logical decoding in that case.
  if (wal_level === WAL_LEVEL_LOGICAL || CheckLogicalSlotExists()) {
    new_status = true;
  }
  // When recovery ends, we need to either enable or disable logical
  // decoding based on the wal_level setting and the presence of logical
  // slots. We need to note that concurrent slot creation and deletion could
  // happen but WAL writes are still not permitted until recovery fully
  // completes. Here's how we handle concurrent toggling of logical
  // decoding:
  //
  // For 'enable' case, if there's a concurrent disable request before
  // recovery fully completes, the checkpointer will handle it after
  // recovery is done. This means there might be a brief period after
  // recovery where logical decoding remains enabled even with no logical
  // replication slots present. This temporary state is not new - it can
  // already occur due to the checkpointer's asynchronous deactivation
  // process.
  //
  // For 'disable' case, a backend concurrently creating a logical slot on a
  // standby could have passed its CheckLogicalDecodingRequirements() check
  // when creating its slot only after our slot check above. Such a backend
  // rechecks the status after creating the slot in
  // EnsureLogicalDecodingEnabled() and raises an error if logical decoding
  // has been disabled meanwhile, so it cannot end up with a logical slot
  // while logical decoding remains disabled. (If recovery has already ended
  // by the time of the recheck, the backend instead enables logical
  // decoding by itself, which is fine after promotion.)
  if (new_status !== LogicalDecodingCtl.logical_decoding_enabled) {
    // Update both the logical decoding status and logical WAL logging
    // status. Unlike toggling these status during non-recovery, we don't
    // need to worry about the operation order as WAL writes are still not
    // permitted.
    LogicalDecodingCtl.xlog_logical_info = new_status;
    LogicalDecodingCtl.logical_decoding_enabled = new_status;
    elog(14, $c, 729, 'UpdateLogicalDecodingStatusEndOfRecovery')?.("update logical decoding status to %d at the end of recovery", new_status);
    // Now that we updated the logical decoding status, clear the pending
    // disable flag. It's possible that a concurrent process drops the
    // last logical slot and initiates the pending disable again. The
    // checkpointer process will check it.
    LogicalDecodingCtl.pending_disable = false;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 55).lock);
    write_logical_decoding_status_update_record(new_status);
  } else {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 55).lock);
  }
  // With wal_level = logical, XLogLogicalInfoActive() is always true, so no
  // barrier is needed.
  //
  // Otherwise, notify all processes to refresh XLogLogicalInfo. Wait only
  // if new_status is true, even if the shared status is unchanged, since
  // recovery may have left stale caches. Writes are not yet allowed, so we
  // need not wait for running transactions to finish.
  //
  // If new_status is false, stale caches only cause extra logical
  // information in WAL, which is safe (see DisableLogicalDecoding()).
  if (IsUnderPostmaster && wal_level !== WAL_LEVEL_LOGICAL) {
    let generation: bigint = 0n;
    generation = EmitProcSignalBarrier(PROCSIGNAL_BARRIER_UPDATE_XLOG_LOGICAL_INFO);
    if (new_status) {
      WaitForProcSignalBarrier(generation);
    }
  }
  if (testing) {
    InjectionPointRun($("startup-logical-decoding-status-change-end-of-recovery"), null);
  }
}

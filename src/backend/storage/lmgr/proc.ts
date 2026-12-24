// proc.c
//   routines to manage per-process shared memory data structure
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/lmgr/proc.c
import { max_prepared_xacts } from '../../access/transam/twophase.ts';
import { RecoveryInProgress } from '../../access/transam/xlog.ts';
import { InRecovery, standbyState } from '../../access/transam/xlogutils.ts';
import { autovacuum_worker_slots } from '../../postmaster/autovacuum.ts';
import { SyncRepCleanupAtProcExit } from '../../replication/syncrep.ts';
import { max_wal_senders } from '../../replication/walsender.ts';
import { on_shmem_exit } from '../ipc/ipc.ts';
import { AttachSharedMemoryStructs } from '../ipc/ipci.ts';
import { DisownLatch, InitSharedLatch, OwnLatch, ResetLatch, SetLatch, WaitLatch } from '../ipc/latch.ts';
import { RegisterPostmasterChildActive } from '../ipc/pmsignal.ts';
import { ProcArrayAdd, ProcArrayRemove } from '../ipc/procarray.ts';
import { ShmemRequestStructWithOpts } from '../ipc/shmem.ts';
import { CheckRecoveryConflictDeadlock, LogRecoveryConflict, ResolveRecoveryConflictWithLock, log_recovery_conflict_waits } from '../ipc/standby.ts';
import { ConditionVariableCancelSleep } from './condition_variable.ts';
import { DeadLockCheck, GetBlockingAutoVacuumPgproc, InitDeadLockChecking, RememberSimpleDeadLock } from './deadlock.ts';
import { DescribeLockTag } from './lmgr.ts';
import { AbortStrongLockAcquire, FastPathLockGroupsPerBackend, GetAwaitedLock, GetLockConflicts, GetLockmodeName, GrantAwaitedLock, GrantLock, LockCheckConflicts, LockReleaseAll, LockTagHashCode, RemoveFromWaitQueue, ResetAwaitedLock } from './lock.ts';
import { InitLWLockAccess, LWLockAcquire, LWLockInitialize, LWLockRelease, LWLockReleaseAll, MainLWLockArray } from './lwlock.ts';
import { pgstat_count_lock_waits } from '../../utils/activity/pgstat_lock.ts';
import { pgstat_reset_wait_event_storage, pgstat_set_wait_event_storage } from '../../utils/activity/wait_event.ts';
import { GetCurrentTimestamp, TimestampDifference, TimestampDifferenceExceeds } from '../../utils/adt/timestamp.ts';
import { errcode, errdetail_log, errdetail_log_plural, errmsg, errmsg_internal, message_level_is_interesting } from '../../utils/error/elog.ts';
import { InterruptHoldoffCount, IsUnderPostmaster, MaxBackends, MaxConnections, MyLatch, MyProcNumber, MyProcPid, max_worker_processes, set_InterruptHoldoffCount, set_MyProcNumber } from '../../utils/init/globals.ts';
import { MyBackendType, SwitchBackToLocalLatch, SwitchToSharedLatch } from '../../utils/init/miscinit.ts';
import { InjectionPointRun } from '../../utils/misc/injection_point.ts';
import { disable_timeout, disable_timeouts, enable_timeout_after, enable_timeouts, get_timeout_start_time } from '../../utils/misc/timeout.ts';
import { add_size, mul_size } from '../../utils/mmgr/mcxt.ts';
import { appendStringInfo, initStringInfo } from '../../../common/stringinfo.ts';
import { TRANSACTION_STATUS_IN_PROGRESS } from '../../../include/access/clog.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { STANDBY_SNAPSHOT_PENDING } from '../../../include/access/xlogutils.ts';
import { dlist_iter, dlist_mutable_iter } from '../../../include/lib/ilist.ts';
import { dclist_delete_from_thoroughly, dclist_insert_before, dclist_is_empty, dclist_push_tail, dlist_delete, dlist_init, dlist_is_empty, dlist_node_init, dlist_node_is_detached, dlist_pop_head_node, dlist_push_head, dlist_push_tail } from '../../../include/lib/ilist.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { B_AUTOVAC_LAUNCHER, B_AUTOVAC_WORKER, B_BG_WORKER, B_SLOTSYNC_WORKER, B_WAL_SENDER } from '../../../include/miscadmin.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { SYNC_REP_NOT_WAITING } from '../../../include/replication/syncrep.ts';
import { DS_BLOCKED_BY_AUTOVACUUM, DS_HARD_DEADLOCK, DS_NOT_YET_CHECKED, DS_NO_DEADLOCK, DS_SOFT_DEADLOCK, InvalidLocalTransactionId, PROCLOCK } from '../../../include/storage/lock.ts';
import { AccessExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { DEFAULT_LOCKMETHOD, LOCKTAG, USER_LOCKMETHOD } from '../../../include/storage/locktag.ts';
import { LWLockPadded, LWTRANCHE_LOCK_FASTPATH, LW_EXCLUSIVE, LW_SHARED, LW_WS_NOT_WAITING, NUM_LOCK_PARTITIONS } from '../../../include/storage/lwlock.ts';
import { NUM_AUXILIARY_PROCS, NUM_SPECIAL_WORKER_PROCS, PGPROC, PROC_HDR, PROC_IS_AUTOVACUUM, PROC_VACUUM_FOR_WRAPAROUND, PROC_WAIT_STATUS_ERROR, PROC_WAIT_STATUS_OK, PROC_WAIT_STATUS_WAITING, XidCacheStatus } from '../../../include/storage/proc.ts';
import { DEFAULT_SPINS_PER_DELAY } from '../../../include/storage/s_lock.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { RECOVERY_CONFLICT_LOCK } from '../../../include/storage/standby.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET } from '../../../include/storage/waiteventset.ts';
import { ESRCH, SIGINT } from '../../../include/system.ts';
import { DEBUG1 } from '../../../include/utils/elog.ts';
import { DEADLOCK_TIMEOUT, DisableTimeoutParams, EnableTimeoutParams, LOCK_TIMEOUT, TMPARAM_AFTER } from '../../../include/utils/timeout.ts';
import { PG_WAIT_LOCK } from '../../../include/utils/wait_classes.ts';
import { pg_atomic_init_u32, pg_atomic_init_u64, pg_atomic_write_u32, pg_atomic_write_u64 } from '../../../runtime/atomics.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, alignDown, allocArray, arrAt, containerOf, elemAt, firstOf, globalRef, memOf, memset, offOf, ptrTo, refAt, samePtr, setPlain, signed64, struct, viewRef } from '../../../runtime/c.ts';
import { DatumGetInt32, Int32GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { errno, set_errno } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS, PGSemaphoreCreate, PGSemaphoreInit, PGSemaphoreReset, SpinLockInit, getpid, kill, set_spins_per_delay, spinOff, spinOn, update_spins_per_delay } from '../../../runtime/process.ts';
import { PGSemaphoreShmemRequest } from '../../../runtime/shmem.ts';
import { testing } from '../../../runtime/testing.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { dclist_head, dlist_head } from '../../../include/lib/ilist.ts';
import type { DeadLockState, LOCALLOCK, LOCK, LockMethodData, VirtualTransactionId } from '../../../include/storage/lock.ts';
import type { LOCKMASK, LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { LWLock } from '../../../include/storage/lwlock.ts';
import type { ProcWaitStatus } from '../../../include/storage/proc.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';

/** For error reports. */
const $c = 'proc.c';

// Interface (a):
//   JoinWaitQueue(), ProcSleep(), ProcWakeup()
//
// Waiting for a lock causes the backend to be put to sleep.  Whoever releases
// the lock wakes the process up again (and gives it an error code so it knows
// whether it was awoken on an error condition).
//
// Interface (b):
//
// ProcReleaseLocks -- frees the locks associated with current transaction
//
// ProcKill -- destroys the shared memory state (and locks)
// associated with the process.
// GUC variables
export let DeadlockTimeout: number = 1000;
export function set_DeadlockTimeout(v: number): number { return (DeadlockTimeout = v); }

export let StatementTimeout: number = 0;
export function set_StatementTimeout(v: number): number { return (StatementTimeout = v); }

export let LockTimeout: number = 0;
export function set_LockTimeout(v: number): number { return (LockTimeout = v); }

export let IdleInTransactionSessionTimeout: number = 0;
export function set_IdleInTransactionSessionTimeout(v: number): number { return (IdleInTransactionSessionTimeout = v); }

export let TransactionTimeout: number = 0;
export function set_TransactionTimeout(v: number): number { return (TransactionTimeout = v); }

export let IdleSessionTimeout: number = 0;
export function set_IdleSessionTimeout(v: number): number { return (IdleSessionTimeout = v); }

export let log_lock_waits: boolean = true;
export function set_log_lock_waits(v: boolean): boolean { return (log_lock_waits = v); }

// Pointer to this process's PGPROC struct, if any
export let MyProc: PGPROC = null;
export function set_MyProc(v: PGPROC): PGPROC { return (MyProc = v); }

// Pointers to shared-memory structures
export let ProcGlobal: PROC_HDR = null;
export function set_ProcGlobal(v: PROC_HDR): PROC_HDR { return (ProcGlobal = v); }

export let AllProcsShmemPtr: any = null;
export function set_AllProcsShmemPtr(v: any): any { return (AllProcsShmemPtr = v); }

export let FastPathLockArrayShmemPtr: any = null;
export function set_FastPathLockArrayShmemPtr(v: any): any { return (FastPathLockArrayShmemPtr = v); }

export let AuxiliaryProcs: PGPROC = null;
export function set_AuxiliaryProcs(v: PGPROC): PGPROC { return (AuxiliaryProcs = v); }

export let PreparedXactProcs: PGPROC = null;
export function set_PreparedXactProcs(v: PGPROC): PGPROC { return (PreparedXactProcs = v); }

export const ProcGlobalShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: ProcGlobalShmemRequest, init_fn: ProcGlobalShmemInit });

export let TotalProcs: number = 0;
export function set_TotalProcs(v: number): number { return (TotalProcs = v); }

export let ProcGlobalAllProcsShmemSize: number = 0;
export function set_ProcGlobalAllProcsShmemSize(v: number): number { return (ProcGlobalAllProcsShmemSize = v); }

export let FastPathLockArrayShmemSize: number = 0;
export function set_FastPathLockArrayShmemSize(v: number): number { return (FastPathLockArrayShmemSize = v); }

// Is a deadlock check pending?
export let got_deadlock_timeout: number = 0;
export function set_got_deadlock_timeout(v: number): number { return (got_deadlock_timeout = v); }

/** Calculate shared-memory space needed by Fast-Path locks. */
export function CalculateFastPathLockShmemSize(): number {
  let size: number = 0;
  let fpLockBitsSize: number = 0;
  let fpRelIdSize: number = 0;
  // Memory needed for PGPROC fast-path lock arrays. Make sure the sizes are
  // nicely aligned in each backend.
  fpLockBitsSize = alignDown(FastPathLockGroupsPerBackend * 8 + 7, 8);
  fpRelIdSize = alignDown(16 * FastPathLockGroupsPerBackend * 4 + 7, 8);
  size = add_size(size, mul_size(TotalProcs, fpLockBitsSize + fpRelIdSize));
  return size;
}

/** Report number of semaphores needed by ProcGlobalShmemInit. */
export function ProcGlobalSemas(): number {
  // We need a sema per backend (including autovacuum), plus one for each
  // auxiliary process.
  return MaxBackends + NUM_AUXILIARY_PROCS;
}

/**
 * ProcGlobalShmemRequest
 *   Register shared memory needs.
 *
 * This is called during postmaster or standalone backend startup, and also
 * during backend startup in EXEC_BACKEND mode.
 */
export function ProcGlobalShmemRequest(arg: any): void {
  let size: number = 0;
  // Reserve all the PGPROC structures we'll need.  There are six separate
  // consumers: (1) normal backends, (2) autovacuum workers and special
  // workers, (3) background workers, (4) walsenders, (5) auxiliary
  // processes, and (6) prepared transactions.  (For largely-historical
  // reasons, we combine autovacuum and special workers into one category
  // with a single freelist.)  Each PGPROC structure is dedicated to exactly
  // one of these purposes, and they do not move between groups.
  TotalProcs = add_size(MaxBackends, add_size(NUM_AUXILIARY_PROCS, max_prepared_xacts)) >>> 0;
  size = 0;
  size = add_size(size, mul_size(TotalProcs, PGPROC.$size));
  size = add_size(size, mul_size(TotalProcs, 4));
  size = add_size(size, mul_size(TotalProcs, XidCacheStatus.$size));
  size = add_size(size, mul_size(TotalProcs, 1));
  ProcGlobalAllProcsShmemSize = size;
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("PGPROC structures"), size: signed64(ProcGlobalAllProcsShmemSize), ptr: globalRef(() => AllProcsShmemPtr, (v) => { AllProcsShmemPtr = v; }, "ptr") }));
  if (!IsUnderPostmaster) {
    size = FastPathLockArrayShmemSize = CalculateFastPathLockShmemSize();
  } else {
    size = 18446744073709551615;
  }
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Fast-Path Lock Array"), size: signed64(size), ptr: globalRef(() => FastPathLockArrayShmemPtr, (v) => { FastPathLockArrayShmemPtr = v; }, "ptr") }));
  // ProcGlobal is registered here in .ptr as usual, but it needs to be
  // propagated specially in EXEC_BACKEND mode, because ProcGlobal needs to
  // be accessed early at backend startup, before ShmemAttachRequested() has
  // been called.
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Proc Header"), size: PROC_HDR.$size, ptr: viewRef(globalRef(() => ProcGlobal, (v) => { ProcGlobal = v; }, "ptr"), PROC_HDR) }));
  // Let the semaphore implementation register its shared memory needs
  PGSemaphoreShmemRequest(ProcGlobalSemas());
}

/**
 * ProcGlobalShmemInit -
 *   Initialize the global process table during postmaster or standalone
 *   backend startup.
 *
 *   We also create all the per-process semaphores we will need to support
 *   the requested number of backends.  We used to allocate semaphores
 *   only when backends were actually started up, but that is bad because
 *   it lets Postgres fail under load --- a lot of Unix systems are
 *   (mis)configured with small limits on the number of semaphores, and
 *   running out when trying to start another backend is a common failure.
 *   So, now we grab enough semaphores to support the desired max number
 *   of backends immediately at initialization --- if the sysadmin has set
 *   MaxConnections, max_worker_processes, max_wal_senders, or
 *   autovacuum_worker_slots higher than his kernel will support, he'll
 *   find out sooner rather than later.
 *
 *   Another reason for creating semaphores here is that the semaphore
 *   implementation typically requires us to create semaphores in the
 *   postmaster, not in backends.
 */
export function ProcGlobalShmemInit(arg: any): void {
  let ptr: Ptr = null;
  let requestSize: number = 0;
  let procs: PGPROC = null;
  let i: number = 0;
  let j: number = 0;
  // Used for setup of per-backend fast-path slots.
  let fpPtr$: Mem = null, fpPtr = 0;
  let fpEndPtr: Ptr = null;
  let fpLockBitsSize: number = 0;
  let fpRelIdSize: number = 0;
  ProcGlobal.spins_per_delay = DEFAULT_SPINS_PER_DELAY;
  SpinLockInit(refAt(ProcGlobal, 36, "i32"));
  dlist_init(ProcGlobal.freeProcs);
  dlist_init(ProcGlobal.autovacFreeProcs);
  dlist_init(ProcGlobal.bgworkerFreeProcs);
  dlist_init(ProcGlobal.walsenderFreeProcs);
  ProcGlobal.startupBufferPinWaitBufId = -1;
  ProcGlobal.walwriterProc = -1;
  ProcGlobal.checkpointerProc = -1;
  pg_atomic_init_u32(ProcGlobal.procArrayGroupFirst, 4294967295);
  pg_atomic_init_u32(ProcGlobal.clogGroupFirst, 4294967295);
  ptr = AllProcsShmemPtr;
  requestSize = ProcGlobalAllProcsShmemSize;
  memset(ptr, 0, requestSize);
  // Carve out the allProcs array from the shared memory area
  procs = PGPROC.of(ptr);
  ptr = ptr.$add(TotalProcs * PGPROC.$size);
  ProcGlobal.allProcs = procs;
  // XXX allProcCount isn't really all of them; it excludes prepared xacts
  ProcGlobal.allProcCount = MaxBackends + NUM_AUXILIARY_PROCS >>> 0;
  // Carve out arrays mirroring PGPROC fields in a dense manner. See
  // PROC_HDR.
  //
  // XXX: It might make sense to increase padding for these arrays, given
  // how hotly they are accessed.
  ProcGlobal.xids = arrAt(ptr, "u32");
  ptr = ptr.$add(TotalProcs * 4);
  ProcGlobal.subxidStates = XidCacheStatus.of(ptr);
  ptr = ptr.$add(TotalProcs * XidCacheStatus.$size);
  ProcGlobal.statusFlags = ptr;
  ptr = ptr.$add(TotalProcs * 1);
  // make sure we didn't overflow
  // Initialize arrays for fast-path locks. Those are variable-length, so
  // can't be included in PGPROC directly. We allocate a separate piece of
  // shared memory and then divide that between backends.
  fpLockBitsSize = alignDown(FastPathLockGroupsPerBackend * 8 + 7, 8);
  fpRelIdSize = alignDown(16 * FastPathLockGroupsPerBackend * 4 + 7, 8);
  fpPtr$ = memOf(FastPathLockArrayShmemPtr), fpPtr = offOf(FastPathLockArrayShmemPtr);
  requestSize = FastPathLockArrayShmemSize;
  memset(ptrTo(fpPtr$, fpPtr), 0, requestSize);
  // For asserts checking we did not overflow.
  fpEndPtr = ptrTo(fpPtr$, fpPtr + requestSize);
  // Initialize semaphores
  PGSemaphoreInit(ProcGlobalSemas());
  for (i = 0; i >>> 0 < TotalProcs; i++) {
    const proc: PGPROC = PGPROC.at(procs, i);
    // Common initialization for all PGPROCs, regardless of type.
    // Set the fast-path lock arrays, and move the pointer. We interleave
    // the two arrays, to (hopefully) get some locality for each backend.
    proc.fpLockBits = arrAt(ptrTo(fpPtr$, fpPtr), "u64");
    fpPtr += fpLockBitsSize;
    proc.fpRelId = arrAt(ptrTo(fpPtr$, fpPtr), "u32");
    fpPtr += fpRelIdSize;
    // Set up per-PGPROC semaphore, latch, and fpInfoLock.  Prepared xact
    // dummy PGPROCs don't need these though - they're never associated
    // with a real process
    if (i < MaxBackends + 38) {
      proc.sem = PGSemaphoreCreate();
      InitSharedLatch(proc.procLatch);
      LWLockInitialize(proc.fpInfoLock, LWTRANCHE_LOCK_FASTPATH);
    }
    // Newly created PGPROCs for normal backends, autovacuum workers,
    // special workers, bgworkers, and walsenders must be queued up on the
    // appropriate free list.  Because there can only ever be a small,
    // fixed number of auxiliary processes, no free list is used in that
    // case; InitAuxiliaryProcess() instead uses a linear search.  PGPROCs
    // for prepared transactions are added to a free list by
    // TwoPhaseShmemInit().
    if (i < MaxConnections) {
      // PGPROC for normal backend, add to freeProcs list
      dlist_push_tail(ProcGlobal.freeProcs, proc.freeProcsLink);
      proc.procgloballist = ProcGlobal.freeProcs;
    } else if (i < MaxConnections + autovacuum_worker_slots + NUM_SPECIAL_WORKER_PROCS) {
      // PGPROC for AV or special worker, add to autovacFreeProcs list
      dlist_push_tail(ProcGlobal.autovacFreeProcs, proc.freeProcsLink);
      proc.procgloballist = ProcGlobal.autovacFreeProcs;
    } else if (i < MaxConnections + autovacuum_worker_slots + NUM_SPECIAL_WORKER_PROCS + max_worker_processes) {
      // PGPROC for bgworker, add to bgworkerFreeProcs list
      dlist_push_tail(ProcGlobal.bgworkerFreeProcs, proc.freeProcsLink);
      proc.procgloballist = ProcGlobal.bgworkerFreeProcs;
    } else if (i < MaxBackends) {
      // PGPROC for walsender, add to walsenderFreeProcs list
      dlist_push_tail(ProcGlobal.walsenderFreeProcs, proc.freeProcsLink);
      proc.procgloballist = ProcGlobal.walsenderFreeProcs;
    }
    // Initialize myProcLocks[] shared memory queues.
    for (j = 0; j < NUM_LOCK_PARTITIONS; j++) {
      dlist_init(proc.myProcLocks$at(j));
    }
    // Initialize lockGroupMembers list.
    dlist_init(proc.lockGroupMembers);
    // Initialize the atomic variables, otherwise, it won't be safe to
    // access them for backends that aren't currently in use.
    pg_atomic_init_u32(proc.procArrayGroupNext, 4294967295);
    pg_atomic_init_u32(proc.clogGroupNext, 4294967295);
    pg_atomic_init_u64(proc.waitStart, 0n);
  }
  // Should have consumed exactly the expected amount of fast-path memory.
  // Save pointers to the blocks of PGPROC structures reserved for auxiliary
  // processes and prepared transactions.
  AuxiliaryProcs = PGPROC.at(procs, MaxBackends);
  PreparedXactProcs = PGPROC.at(procs, MaxBackends + 38);
}

/** InitProcess -- initialize a per-process PGPROC entry for this backend */
export function InitProcess(): void {
  let procgloballist: dlist_head = null;
  // ProcGlobal should be set up already (if we are a backend, we inherit
  // this by fork() or EXEC_BACKEND mechanism from the postmaster).
  if (ProcGlobal === null) {
    throw elog(24, $c, 400, 'InitProcess')("proc header uninitialized");
  }
  if (MyProc !== null) {
    throw elog(21, $c, 403, 'InitProcess')("you already exist");
  }
  // Before we start accessing the shared memory in a serious way, mark
  // ourselves as an active postmaster child; this is so that the postmaster
  // can detect it if we exit without cleaning up.
  if (IsUnderPostmaster) {
    RegisterPostmasterChildActive();
  }
  // Decide which list should supply our PGPROC.  This logic must match the
  // way the freelists were constructed in ProcGlobalShmemInit().
  if (MyBackendType === B_AUTOVAC_WORKER || (MyBackendType === B_AUTOVAC_LAUNCHER || MyBackendType === B_SLOTSYNC_WORKER)) {
    procgloballist = ProcGlobal.autovacFreeProcs;
  } else if (MyBackendType === B_BG_WORKER) {
    procgloballist = ProcGlobal.bgworkerFreeProcs;
  } else if (MyBackendType === B_WAL_SENDER) {
    procgloballist = ProcGlobal.walsenderFreeProcs;
  } else {
    procgloballist = ProcGlobal.freeProcs;
  }
  // Try to get a proc struct from the appropriate free list.  If this
  // fails, we must be out of PGPROC structures (not to mention semaphores).
  //
  // While we are holding the spinlock, also copy the current shared
  // estimate of spins_per_delay to local storage.
  spinOn(ProcGlobal.$m, ProcGlobal.$o + 36);
  set_spins_per_delay(ProcGlobal.spins_per_delay);
  if (!dlist_is_empty(procgloballist)) {
    MyProc = containerOf(dlist_pop_head_node(procgloballist), PGPROC, 8);
    spinOff(ProcGlobal.$m, ProcGlobal.$o + 36);
  } else {
    // If we reach here, all the PGPROCs are in use.  This is one of the
    // possible places to detect "too many backends", so give the standard
    // error message.  XXX do we need to give a different failure message
    // in the autovacuum case?
    spinOff(ProcGlobal.$m, ProcGlobal.$o + 36);
    if (MyBackendType === B_WAL_SENDER) {
      throw ereport(22, $c, 452, 'InitProcess')(errcode(12485), errmsg("number of requested standby connections exceeds \"max_wal_senders\" (currently %d)", max_wal_senders));
    }
    throw ereport(22, $c, 456, 'InitProcess')(errcode(12485), errmsg("sorry, too many clients already"));
  }
  set_MyProcNumber((MyProc.$o - ProcGlobal.allProcs.$o) / 896 | 0);
  // Cross-check that the PGPROC is of the type we expect; if this were not
  // the case, it would get returned to the wrong list.
  // Initialize all fields of MyProc, except for those previously
  // initialized by ProcGlobalShmemInit.
  dlist_node_init(MyProc.freeProcsLink);
  MyProc.waitStatus = PROC_WAIT_STATUS_OK;
  MyProc.fpVXIDLock = false;
  MyProc.fpLocalTransactionId = InvalidLocalTransactionId;
  MyProc.xid = InvalidTransactionId;
  MyProc.xmin = InvalidTransactionId;
  MyProc.pid = MyProcPid;
  MyProc.$m.setI32(MyProc.$o + 52 /* vxid.procNumber */, MyProcNumber);
  MyProc.$m.setU32(MyProc.$o + 56 /* vxid.lxid */, InvalidLocalTransactionId);
  // databaseId and roleId will be filled in later
  MyProc.databaseId = InvalidOid;
  MyProc.roleId = InvalidOid;
  MyProc.tempNamespaceId = InvalidOid;
  MyProc.backendType = MyBackendType;
  MyProc.delayChkptFlags = 0;
  MyProc.statusFlags = 0;
  // NB -- autovac launcher intentionally does not set IS_AUTOVACUUM
  if (MyBackendType === B_AUTOVAC_WORKER) {
    MyProc.statusFlags |= PROC_IS_AUTOVACUUM;
  }
  MyProc.lwWaiting = LW_WS_NOT_WAITING;
  MyProc.lwWaitMode = 0;
  MyProc.waitLock = null;
  dlist_node_init(MyProc.waitLink);
  MyProc.waitProcLock = null;
  pg_atomic_write_u64(MyProc.waitStart, 0n);
  pg_atomic_write_u32(MyProc.pendingRecoveryConflicts, 0);
  // Initialize fields for sync rep
  MyProc.waitLSN = InvalidXLogRecPtr;
  MyProc.syncRepState = SYNC_REP_NOT_WAITING;
  dlist_node_init(MyProc.syncRepLinks);
  // Initialize fields for group XID clearing.
  MyProc.procArrayGroupMember = false;
  MyProc.procArrayGroupMemberXid = InvalidTransactionId;
  // Check that group locking fields are in a proper initial state.
  // Initialize wait event information.
  MyProc.wait_event_info = 0;
  // Initialize fields for group transaction status update.
  MyProc.clogGroupMember = false;
  MyProc.clogGroupMemberXid = InvalidTransactionId;
  MyProc.clogGroupMemberXidStatus = TRANSACTION_STATUS_IN_PROGRESS;
  MyProc.clogGroupMemberPage = -1n;
  MyProc.clogGroupMemberLsn = InvalidXLogRecPtr;
  // Acquire ownership of the PGPROC's latch, so that we can use WaitLatch
  // on it.  That allows us to repoint the process latch, which so far
  // points to process local one, to the shared one.
  OwnLatch(MyProc.procLatch);
  SwitchToSharedLatch();
  // now that we have a proc, report wait events to shared memory
  pgstat_set_wait_event_storage(refAt(MyProc, 856, "u32"));
  // We might be reusing a semaphore that belonged to a failed process. So
  // be careful and reinitialize its value here.  (This is not strictly
  // necessary anymore, but seems like a good idea for cleanliness.)
  PGSemaphoreReset(MyProc.sem);
  // Arrange to clean up at backend exit.
  on_shmem_exit(ProcKill, 0);
  // Now that we have a PGPROC, we could try to acquire locks, so initialize
  // local state needed for LWLocks, and the deadlock checker.
  InitLWLockAccess();
  InitDeadLockChecking();
  // Initialize backend-local pointers to all the shared data structures.
  // (We couldn't do this until now because it needs LWLocks.)
  if (IsUnderPostmaster) {
    AttachSharedMemoryStructs();
  }
}

/**
 * InitProcessPhase2 -- make MyProc visible in the shared ProcArray.
 *
 * This is separate from InitProcess because we can't acquire LWLocks until
 * we've created a PGPROC, but in the EXEC_BACKEND case ProcArrayAdd won't
 * work until after we've done AttachSharedMemoryStructs.
 */
export function InitProcessPhase2(): void {
  // Add our PGPROC to the PGPROC array in shared memory.
  ProcArrayAdd(MyProc);
  // Arrange to clean that up at backend exit.
  on_shmem_exit(RemoveProcFromArray, 0);
}

/**
 * InitAuxiliaryProcess -- create a PGPROC entry for an auxiliary process
 *
 * This is called by bgwriter and similar processes so that they will have a
 * MyProc value that's real enough to let them wait for LWLocks.  The PGPROC
 * and sema that are assigned are one of the extra ones created during
 * ProcGlobalShmemInit.
 *
 * Auxiliary processes are presently not expected to wait for real (lockmgr)
 * locks, so we need not set up the deadlock checker.  They are never added
 * to the ProcArray or the sinval messaging mechanism, either.  They also
 * don't get a VXID assigned, since this is only useful when we actually
 * hold lockmgr locks.
 *
 * Startup process however uses locks but never waits for them in the
 * normal backend sense. Startup process also takes part in sinval messaging
 * as a sendOnly process, so never reads messages from sinval queue. So
 * Startup process does have a VXID and does show up in pg_locks.
 */
export function InitAuxiliaryProcess(): void {
  let auxproc: PGPROC = null;
  let proctype: number = 0;
  // ProcGlobal should be set up already (if we are a backend, we inherit
  // this by fork() or EXEC_BACKEND mechanism from the postmaster).
  if (ProcGlobal === null || AuxiliaryProcs === null) {
    throw elog(24, $c, 627, 'InitAuxiliaryProcess')("proc header uninitialized");
  }
  if (MyProc !== null) {
    throw elog(21, $c, 630, 'InitAuxiliaryProcess')("you already exist");
  }
  if (IsUnderPostmaster) {
    RegisterPostmasterChildActive();
  }
  // We use the freeProcsLock to protect assignment and releasing of
  // AuxiliaryProcs entries.
  //
  // While we are holding the spinlock, also copy the current shared
  // estimate of spins_per_delay to local storage.
  spinOn(ProcGlobal.$m, ProcGlobal.$o + 36);
  set_spins_per_delay(ProcGlobal.spins_per_delay);
  // Find a free auxproc ... *big* trouble if there isn't one ...
  for (proctype = 0; proctype < NUM_AUXILIARY_PROCS; proctype++) {
    auxproc = PGPROC.at(AuxiliaryProcs, proctype);
    if (auxproc.pid === 0) {
      break;
    }
  }
  if (proctype >= NUM_AUXILIARY_PROCS) {
    spinOff(ProcGlobal.$m, ProcGlobal.$o + 36);
    throw elog(22, $c, 658, 'InitAuxiliaryProcess')("all AuxiliaryProcs are in use");
  }
  // Mark auxiliary proc as in use by me
  // use volatile pointer to prevent code rearrangement
  auxproc.pid = MyProcPid;
  spinOff(ProcGlobal.$m, ProcGlobal.$o + 36);
  MyProc = auxproc;
  set_MyProcNumber((MyProc.$o - ProcGlobal.allProcs.$o) / 896 | 0);
  // Initialize all fields of MyProc, except for those previously
  // initialized by ProcGlobalShmemInit.
  dlist_node_init(MyProc.freeProcsLink);
  MyProc.waitStatus = PROC_WAIT_STATUS_OK;
  MyProc.fpVXIDLock = false;
  MyProc.fpLocalTransactionId = InvalidLocalTransactionId;
  MyProc.xid = InvalidTransactionId;
  MyProc.xmin = InvalidTransactionId;
  MyProc.$m.setI32(MyProc.$o + 52 /* vxid.procNumber */, -1);
  MyProc.$m.setU32(MyProc.$o + 56 /* vxid.lxid */, InvalidLocalTransactionId);
  MyProc.databaseId = InvalidOid;
  MyProc.roleId = InvalidOid;
  MyProc.tempNamespaceId = InvalidOid;
  MyProc.backendType = MyBackendType;
  MyProc.delayChkptFlags = 0;
  MyProc.statusFlags = 0;
  MyProc.lwWaiting = LW_WS_NOT_WAITING;
  MyProc.lwWaitMode = 0;
  MyProc.waitLock = null;
  dlist_node_init(MyProc.waitLink);
  MyProc.waitProcLock = null;
  pg_atomic_write_u64(MyProc.waitStart, 0n);
  pg_atomic_write_u32(MyProc.pendingRecoveryConflicts, 0);
  // Acquire ownership of the PGPROC's latch, so that we can use WaitLatch
  // on it.  That allows us to repoint the process latch, which so far
  // points to process local one, to the shared one.
  OwnLatch(MyProc.procLatch);
  SwitchToSharedLatch();
  // now that we have a proc, report wait events to shared memory
  pgstat_set_wait_event_storage(refAt(MyProc, 856, "u32"));
  // Check that group locking fields are in a proper initial state.
  // We might be reusing a semaphore that belonged to a failed process. So
  // be careful and reinitialize its value here.  (This is not strictly
  // necessary anymore, but seems like a good idea for cleanliness.)
  PGSemaphoreReset(MyProc.sem);
  // Arrange to clean up at process exit.
  on_shmem_exit(AuxiliaryProcKill, Int32GetDatum(proctype));
  // Now that we have a PGPROC, we could try to acquire lightweight locks.
  // Initialize local state needed for them.  (Heavyweight locks cannot be
  // acquired in aux processes.)
  InitLWLockAccess();
  // Initialize backend-local pointers to all the shared data structures.
  // (We couldn't do this until now because it needs LWLocks.)
  if (IsUnderPostmaster) {
    AttachSharedMemoryStructs();
  }
}

/**
 * Used from bufmgr to share the value of the buffer that Startup waits on,
 * or to reset the value to "not waiting" (-1). This allows processing
 * of recovery conflicts for buffer pins. Set is made before backends look
 * at this value, so locking not required, especially since the set is
 * an atomic integer set operation.
 */
export function SetStartupBufferPinWaitBufId(bufid: number): void {
  // use volatile pointer to prevent code rearrangement
  const procglobal: PROC_HDR = ProcGlobal;
  procglobal.startupBufferPinWaitBufId = bufid;
}

/** Used by backends when they receive a request to check for buffer pin waits. */
export function GetStartupBufferPinWaitBufId(): number {
  // use volatile pointer to prevent code rearrangement
  const procglobal: PROC_HDR = ProcGlobal;
  return procglobal.startupBufferPinWaitBufId;
}

/**
 * Check whether there are at least N free PGPROC objects.  If false is
 * returned, *nfree will be set to the number of free PGPROC objects.
 * Otherwise, *nfree will be set to n.
 *
 * Note: this is designed on the assumption that N will generally be small.
 */
export function HaveNFreeProcs(n: number, nfree: Arr<number>): boolean {
  spinOn(ProcGlobal.$m, ProcGlobal.$o + 36);
  nfree[0] = 0;
  const iter = new dlist_iter();
  for (iter.end = ProcGlobal.freeProcs, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    nfree[0]++;
    if (nfree[0] === n) {
      break;
    }
  }
  spinOff(ProcGlobal.$m, ProcGlobal.$o + 36);
  return nfree[0] === n;
}

/**
 * Cancel any pending wait for lock, when aborting a transaction, and revert
 * any strong lock count acquisition for a lock being acquired.
 *
 * (Normally, this would only happen if we accept a cancel/die
 * interrupt while waiting; but an ereport(ERROR) before or during the lock
 * wait is within the realm of possibility, too.)
 */
export function LockErrorCleanup(): void {
  let lockAwaited: LOCALLOCK = null;
  let partitionLock: LWLock = null;
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  AbortStrongLockAcquire();
  // Nothing to do if we weren't waiting for a lock
  lockAwaited = GetAwaitedLock();
  if (lockAwaited === null) {
    set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
    return;
  }
  const timeouts = allocArray(DisableTimeoutParams, 2);
  // Turn off the deadlock and lock timeout timers, if they are still
  // running (see ProcSleep).  Note we must preserve the LOCK_TIMEOUT
  // indicator flag, since this function is executed before
  // ProcessInterrupts when responding to SIGINT; else we'd lose the
  // knowledge that the SIGINT came from a lock timeout and not an external
  // source.
  timeouts[0].id = DEADLOCK_TIMEOUT;
  timeouts[0].keep_indicator = false;
  timeouts[1].id = LOCK_TIMEOUT;
  timeouts[1].keep_indicator = true;
  disable_timeouts(firstOf(timeouts), 2);
  // Unlink myself from the wait queue, if on it (might not be anymore!)
  partitionLock = LWLockPadded.at(MainLWLockArray, (186 + lockAwaited.hashcode % 16) >>> 0).lock;
  LWLockAcquire(partitionLock, LW_EXCLUSIVE);
  if (!dlist_node_is_detached(MyProc.waitLink)) {
    // We could not have been granted the lock yet
    RemoveFromWaitQueue(MyProc, lockAwaited.hashcode);
  } else {
    // Somebody kicked us off the lock queue already.  Perhaps they
    // granted us the lock, or perhaps they detected a deadlock. If they
    // did grant us the lock, we'd better remember it in our local lock
    // table.
    if (MyProc.waitStatus === PROC_WAIT_STATUS_OK) {
      GrantAwaitedLock();
    }
  }
  // An error can bypass ProcSleep()'s reset, so clear waitStart here
  pg_atomic_write_u64(MyProc.waitStart, 0n);
  ResetAwaitedLock();
  LWLockRelease(partitionLock);
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * ProcReleaseLocks() -- release locks associated with current transaction
 *     at main transaction commit or abort
 *
 * At main transaction commit, we release standard locks except session locks.
 * At main transaction abort, we release all locks including session locks.
 *
 * Advisory locks are released only if they are transaction-level;
 * session-level holds remain, whether this is a commit or not.
 *
 * At subtransaction commit, we don't release any locks (so this func is not
 * needed at all); we will defer the releasing to the parent transaction.
 * At subtransaction abort, we release all locks held by the subtransaction;
 * this is implemented by retail releasing of the locks under control of
 * the ResourceOwner mechanism.
 */
export function ProcReleaseLocks(isCommit: boolean): void {
  if (MyProc === null) {
    return;
  }
  // If waiting, get off wait queue (should only be needed after error)
  LockErrorCleanup();
  // Release standard locks, including session-level if aborting
  LockReleaseAll(DEFAULT_LOCKMETHOD, !isCommit);
  // Release transaction-level advisory locks
  LockReleaseAll(USER_LOCKMETHOD, false);
}

/** RemoveProcFromArray() -- Remove this process from the shared ProcArray. */
export function RemoveProcFromArray(code: number, arg: Datum): void {
  ProcArrayRemove(MyProc, InvalidTransactionId);
}

/**
 * ProcKill() -- Destroy the per-proc data structure for
 *   this process. Release any of its held LW locks.
 */
export function ProcKill(code: number, arg: Datum): void {
  let proc: PGPROC = null;
  let leader: PGPROC = null;
  let procgloballist: dlist_head = null;
  let push_leader: boolean = false;
  let push_self: boolean = false;
  // not safe if forked by system(), etc.
  if (MyProc.pid !== getpid()) {
    throw elog(24, $c, 938, 'ProcKill')("ProcKill() called in child process");
  }
  // Make sure we're out of the sync rep lists
  SyncRepCleanupAtProcExit();
  // Release any LW locks I am holding.  There really shouldn't be any, but
  // it's cheap to check again before we cut the knees off the LWLock
  // facility by releasing our PGPROC ...
  LWLockReleaseAll();
  // Cancel any pending condition variable sleep, too
  ConditionVariableCancelSleep();
  // Reset MyLatch to the process local one and disown the shared latch, so
  // that signal handlers et al can continue using the latch after the
  // shared latch isn't ours anymore.
  //
  // DisownLatch() must happen before our PGPROC can appear on a freelist: a
  // newly-forked backend that pops our slot and calls OwnLatch() would
  // PANIC on a still-owned latch.
  //
  // pgstat_reset_wait_event_storage() is intentionally deferred until after
  // the lock-group block so that wait_event_info remains visible in our
  // PGPROC slot while we may be observed there.  It is safe to defer
  // because our slot is not yet on any freelist at this point, and useful
  // for testing purposes.
  SwitchBackToLocalLatch();
  DisownLatch(MyProc.procLatch);
  proc = MyProc;
  procgloballist = proc.procgloballist;
  // Detach from any lock group of which we are a member, deciding under
  // leader_lwlock whether we (via push_self) and/or the leader (via
  // push_leader) need to be pushed onto a freelist.  The actual pushes
  // happen after evaluating if any of these are required, under a single
  // ProcGlobal->freeProcsLock.
  //
  // The decision whether any of the freelists needs to be updated is taken
  // under a single leader_lwlock.
  push_leader = false;
  push_self = true;
  leader = null;
  if (proc.lockGroupLeader !== null) {
    let leader_lwlock: LWLock = null;
    leader = proc.lockGroupLeader;
    leader_lwlock = LWLockPadded.at(MainLWLockArray, 186 + (leader.$o - ProcGlobal.allProcs.$o) / 896 % 16).lock;
    LWLockAcquire(leader_lwlock, LW_EXCLUSIVE);
    dlist_delete(proc.lockGroupLink);
    if (dlist_is_empty(leader.lockGroupMembers)) {
      leader.lockGroupLeader = null;
      if (!samePtr(leader, proc)) {
        // We are the last follower and the leader exited earlier; its
        // PGPROC is still allocated and must be pushed here.
        push_leader = true;
        proc.lockGroupLeader = null;
      }
    } else if (!samePtr(leader, proc)) {
      // Non-last follower; leader still present in the group.
      proc.lockGroupLeader = null;
    } else {
      // We are the leader and followers remain.  Skip our own push; the
      // last follower to exit will push us back to the freelist.
      push_self = false;
    }
    LWLockRelease(leader_lwlock);
  }
  // See comment above, close to DisownLatch()
  pgstat_reset_wait_event_storage();
  MyProc = null;
  set_MyProcNumber(-1);
  // Mark the proc no longer in use
  proc.pid = 0;
  proc.$m.setI32(proc.$o + 52 /* vxid.procNumber */, -1);
  proc.$m.setU32(proc.$o + 56 /* vxid.lxid */, InvalidTransactionId);
  spinOn(ProcGlobal.$m, ProcGlobal.$o + 36);
  if (push_leader) {
    // Return leader PGPROC (and semaphore) to appropriate freelist
    dlist_push_head(leader.procgloballist, leader.freeProcsLink);
  }
  if (push_self) {
    // Since lockGroupLeader is NULL, lockGroupMembers should be empty.
    // Return PGPROC structure (and semaphore) to appropriate freelist
    dlist_push_tail(procgloballist, proc.freeProcsLink);
  }
  // Update shared estimate of spins_per_delay
  ProcGlobal.spins_per_delay = update_spins_per_delay(ProcGlobal.spins_per_delay);
  spinOff(ProcGlobal.$m, ProcGlobal.$o + 36);
}

/**
 * AuxiliaryProcKill() -- Cut-down version of ProcKill for auxiliary
 *   processes (bgwriter, etc).  The PGPROC and sema are not released, only
 *   marked as not-in-use.
 */
export function AuxiliaryProcKill(code: number, arg: Datum): void {
  const proctype: number = DatumGetInt32(arg);
  let auxproc: PGPROC = null;
  let proc: PGPROC = null;
  // not safe if forked by system(), etc.
  if (MyProc.pid !== getpid()) {
    throw elog(24, $c, 1086, 'AuxiliaryProcKill')("AuxiliaryProcKill() called in child process");
  }
  auxproc = PGPROC.at(AuxiliaryProcs, proctype);
  // Release any LW locks I am holding (see notes above)
  LWLockReleaseAll();
  // Cancel any pending condition variable sleep, too
  ConditionVariableCancelSleep();
  // look at the equivalent ProcKill() code for comments
  SwitchBackToLocalLatch();
  pgstat_reset_wait_event_storage();
  proc = MyProc;
  MyProc = null;
  set_MyProcNumber(-1);
  DisownLatch(proc.procLatch);
  spinOn(ProcGlobal.$m, ProcGlobal.$o + 36);
  // Mark auxiliary proc no longer in use
  proc.pid = 0;
  proc.$m.setI32(proc.$o + 52 /* vxid.procNumber */, -1);
  proc.$m.setU32(proc.$o + 56 /* vxid.lxid */, InvalidTransactionId);
  // Update shared estimate of spins_per_delay
  ProcGlobal.spins_per_delay = update_spins_per_delay(ProcGlobal.spins_per_delay);
  spinOff(ProcGlobal.$m, ProcGlobal.$o + 36);
}

/**
 * AuxiliaryPidGetProc -- get PGPROC for an auxiliary process
 * given its PID
 *
 * Returns NULL if not found.
 */
export function AuxiliaryPidGetProc(pid: number): PGPROC {
  let result: PGPROC = null;
  let index: number = 0;
  if (pid === 0) {
    // never match dummy PGPROCs
    return null;
  }
  for (index = 0; index < NUM_AUXILIARY_PROCS; index++) {
    const proc: PGPROC = PGPROC.at(AuxiliaryProcs, index);
    if (proc.pid === pid) {
      result = proc;
      break;
    }
  }
  return result;
}

/**
 * JoinWaitQueue -- join the wait queue on the specified lock
 *
 * It's not actually guaranteed that we need to wait when this function is
 * called, because it could be that when we try to find a position at which
 * to insert ourself into the wait queue, we discover that we must be inserted
 * ahead of everyone who wants a lock that conflict with ours. In that case,
 * we get the lock immediately. Because of this, it's sensible for this function
 * to have a dontWait argument, despite the name.
 *
 * On entry, the caller has already set up LOCK and PROCLOCK entries to
 * reflect that we have "requested" the lock.  The caller is responsible for
 * cleaning that up, if we end up not joining the queue after all.
 *
 * The lock table's partition lock must be held at entry, and is still held
 * at exit.  The caller must release it before calling ProcSleep().
 *
 * Result is one of the following:
 *
 *  PROC_WAIT_STATUS_OK       - lock was immediately granted
 *  PROC_WAIT_STATUS_WAITING  - joined the wait queue; call ProcSleep()
 *  PROC_WAIT_STATUS_ERROR    - immediate deadlock was detected, or would
 *                              need to wait and dontWait == true
 *
 * NOTES: The process queue is now a priority queue for locking.
 */
export function JoinWaitQueue(locallock: LOCALLOCK, lockMethodTable: LockMethodData, dontWait: boolean): ProcWaitStatus {
  const lockmode: LOCKMODE = locallock.tag.mode;
  const lock: LOCK = locallock.lock;
  const proclock: PROCLOCK = locallock.proclock;
  const hashcode: number = locallock.hashcode;
  const partitionLock: LWLock = LWLockPadded.at(MainLWLockArray, (186 + hashcode % 16) >>> 0).lock;
  const waitQueue: dclist_head = lock.waitProcs;
  let insert_before: PGPROC = null;
  let myProcHeldLocks: LOCKMASK = 0;
  let myHeldLocks: LOCKMASK = 0;
  let early_deadlock: boolean = false;
  const leader: PGPROC = MyProc.lockGroupLeader;
  // Set bitmask of locks this process already holds on this object.
  myHeldLocks = MyProc.heldLocks = proclock.holdMask;
  // Determine which locks we're already holding.
  //
  // If group locking is in use, locks held by members of my locking group
  // need to be included in myHeldLocks.  This is not required for relation
  // extension lock which conflict among group members. However, including
  // them in myHeldLocks will give group members the priority to get those
  // locks as compared to other backends which are also trying to acquire
  // those locks.  OTOH, we can avoid giving priority to group members for
  // that kind of locks, but there doesn't appear to be a clear advantage of
  // the same.
  myProcHeldLocks = proclock.holdMask;
  myHeldLocks = myProcHeldLocks;
  if (leader !== null) {
    const iter = new dlist_iter();
    for (iter.end = lock.procLocks, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
      let otherproclock: PROCLOCK = null;
      otherproclock = containerOf(iter.cur, PROCLOCK, 32);
      if (samePtr(otherproclock.groupLeader, leader)) {
        myHeldLocks |= otherproclock.holdMask;
      }
    }
  }
  // Determine where to add myself in the wait queue.
  //
  // Normally I should go at the end of the queue.  However, if I already
  // hold locks that conflict with the request of any previous waiter, put
  // myself in the queue just in front of the first such waiter. This is not
  // a necessary step, since deadlock detection would move me to before that
  // waiter anyway; but it's relatively cheap to detect such a conflict
  // immediately, and avoid delaying till deadlock timeout.
  //
  // Special case: if I find I should go in front of some waiter, check to
  // see if I conflict with already-held locks or the requests before that
  // waiter.  If not, then just grant myself the requested lock immediately.
  // This is the same as the test for immediate grant in LockAcquire, except
  // we are only considering the part of the wait queue before my insertion
  // point.
  if (myHeldLocks !== 0 && !dclist_is_empty(waitQueue)) {
    let aheadRequests: LOCKMASK = 0;
    const iter = new dlist_iter();
    for (iter.end = waitQueue, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
      const proc: PGPROC = containerOf(iter.cur, PGPROC, 432);
      // If we're part of the same locking group as this waiter, its
      // locks neither conflict with ours nor contribute to
      // aheadRequests.
      if (leader !== null && samePtr(leader, proc.lockGroupLeader)) {
        continue;
      }
      // Must he wait for me?
      if (lockMethodTable.conflictTab[proc.waitLockMode] & myHeldLocks) {
        // Must I wait for him ?
        if (lockMethodTable.conflictTab[lockmode] & proc.heldLocks) {
          // Yes, so we have a deadlock.  Easiest way to clean up
          // correctly is to call RemoveFromWaitQueue(), but we
          // can't do that until we are *on* the wait queue. So, set
          // a flag to check below, and break out of loop.  Also,
          // record deadlock info for later message.
          RememberSimpleDeadLock(MyProc, lockmode, lock, proc);
          early_deadlock = true;
          break;
        }
        // I must go before this waiter.  Check special case.
        if ((lockMethodTable.conflictTab[lockmode] & aheadRequests) === 0 && !LockCheckConflicts(lockMethodTable, lockmode, lock, proclock)) {
          // Skip the wait and just grant myself the lock.
          GrantLock(lock, proclock, lockmode);
          return PROC_WAIT_STATUS_OK;
        }
        // Put myself into wait queue before conflicting process
        insert_before = proc;
        break;
      }
      // Nope, so advance to next waiter
      aheadRequests |= 1 << proc.waitLockMode;
    }
  }
  // If we detected deadlock, give up without waiting.  This must agree with
  // CheckDeadLock's recovery code.
  if (early_deadlock) {
    return PROC_WAIT_STATUS_ERROR;
  }
  // At this point we know that we'd really need to sleep. If we've been
  // commanded not to do that, bail out.
  if (dontWait) {
    return PROC_WAIT_STATUS_ERROR;
  }
  // Insert self into queue, at the position determined above.
  if (insert_before) {
    dclist_insert_before(waitQueue, insert_before.waitLink, MyProc.waitLink);
  } else {
    dclist_push_tail(waitQueue, MyProc.waitLink);
  }
  lock.waitMask |= 1 << lockmode;
  // Set up wait information in PGPROC object, too
  MyProc.heldLocks = myProcHeldLocks;
  MyProc.waitLock = lock;
  MyProc.waitProcLock = proclock;
  MyProc.waitLockMode = lockmode;
  MyProc.waitStatus = PROC_WAIT_STATUS_WAITING;
  return PROC_WAIT_STATUS_WAITING;
}

/**
 * ProcSleep -- put process to sleep waiting on lock
 *
 * This must be called when JoinWaitQueue() returns PROC_WAIT_STATUS_WAITING.
 * Returns after the lock has been granted, or if a deadlock is detected.  Can
 * also bail out with ereport(ERROR), if some other error condition, or a
 * timeout or cancellation is triggered.
 *
 * Result is one of the following:
 *
 *  PROC_WAIT_STATUS_OK      - lock was granted
 *  PROC_WAIT_STATUS_ERROR   - a deadlock was detected
 */
export function ProcSleep(locallock: LOCALLOCK): ProcWaitStatus {
  const lockmode: LOCKMODE = locallock.tag.mode;
  const lock: LOCK = locallock.lock;
  const hashcode: number = locallock.hashcode;
  const partitionLock: LWLock = LWLockPadded.at(MainLWLockArray, (186 + hashcode % 16) >>> 0).lock;
  let standbyWaitStart: TimestampTz = 0n;
  let allow_autovacuum_cancel: boolean = true;
  let logged_recovery_conflict: boolean = false;
  let logged_lock_wait: boolean = false;
  let myWaitStatus: ProcWaitStatus = 0;
  let deadlock_state: DeadLockState = 0;
  // The caller must've armed the on-error cleanup mechanism
  // Now that we will successfully clean up after an ereport, it's safe to
  // check to see if there's a buffer pin deadlock against the Startup
  // process.  Of course, that's only necessary if we're doing Hot Standby
  // and are not the Startup process ourselves.
  if (RecoveryInProgress() && !InRecovery) {
    CheckRecoveryConflictDeadlock();
  }
  // Reset deadlock_state before enabling the timeout handler
  deadlock_state = DS_NOT_YET_CHECKED;
  got_deadlock_timeout = 0;
  // Set timer so we can wake up after awhile and check for a deadlock. If a
  // deadlock is detected, the handler sets MyProc->waitStatus =
  // PROC_WAIT_STATUS_ERROR, allowing us to know that we must report failure
  // rather than success.
  //
  // By delaying the check until we've waited for a bit, we can avoid
  // running the rather expensive deadlock-check code in most cases.
  //
  // If LockTimeout is set, also enable the timeout for that.  We can save a
  // few cycles by enabling both timeout sources in one call.
  //
  // If InHotStandby we set lock waits slightly later for clarity with other
  // code.
  if (!(standbyState >= STANDBY_SNAPSHOT_PENDING)) {
    if (LockTimeout > 0) {
      const timeouts = allocArray(EnableTimeoutParams, 2);
      timeouts[0].id = DEADLOCK_TIMEOUT;
      timeouts[0].type = TMPARAM_AFTER;
      timeouts[0].delay_ms = DeadlockTimeout;
      timeouts[1].id = LOCK_TIMEOUT;
      timeouts[1].type = TMPARAM_AFTER;
      timeouts[1].delay_ms = LockTimeout;
      enable_timeouts(firstOf(timeouts), 2);
    } else {
      enable_timeout_after(DEADLOCK_TIMEOUT, DeadlockTimeout);
    }
    // Use the current time obtained for the deadlock timeout timer as
    // waitStart (i.e., the time when this process started waiting for the
    // lock). Since getting the current time newly can cause overhead, we
    // reuse the already-obtained time to avoid that overhead.
    //
    // Note that waitStart is updated without holding the lock table's
    // partition lock, to avoid the overhead by additional lock
    // acquisition. This can cause "waitstart" in pg_locks to become NULL
    // for a very short period of time after the wait started even though
    // "granted" is false. This is OK in practice because we can assume
    // that users are likely to look at "waitstart" when waiting for the
    // lock for a long time.
    pg_atomic_write_u64(MyProc.waitStart, BigInt.asUintN(64, get_timeout_start_time(DEADLOCK_TIMEOUT)));
  } else if (log_recovery_conflict_waits) {
    // Set the wait start timestamp if logging is enabled and in hot
    // standby.
    standbyWaitStart = GetCurrentTimestamp();
  }
  // If somebody wakes us between LWLockRelease and WaitLatch, the latch
  // will not wait. But a set latch does not necessarily mean that the lock
  // is free now, as there are many other sources for latch sets than
  // somebody releasing the lock.
  //
  // We process interrupts whenever the latch has been set, so cancel/die
  // interrupts are processed quickly. This means we must not mind losing
  // control to a cancel/die interrupt here.  We don't, because we have no
  // shared-state-change work to do after being granted the lock (the
  // grantor did it all).  We do have to worry about canceling the deadlock
  // timeout and updating the locallock table, but if we lose control to an
  // error, LockErrorCleanup will fix that up.
  do {
    if (standbyState >= STANDBY_SNAPSHOT_PENDING) {
      const maybe_log_conflict: boolean = standbyWaitStart !== 0n && !logged_recovery_conflict;
      // Set a timer and wait for that or for the lock to be granted
      ResolveRecoveryConflictWithLock(setPlain(LOCKTAG.alloc(), locallock.tag, 16), maybe_log_conflict);
      // Emit the log message if the startup process is waiting longer
      // than deadlock_timeout for recovery conflict on lock.
      if (maybe_log_conflict) {
        const now: TimestampTz = GetCurrentTimestamp();
        if (TimestampDifferenceExceeds(standbyWaitStart, now, DeadlockTimeout)) {
          let vxids: VirtualTransactionId = null;
          const cnt = [0];
          vxids = GetLockConflicts(locallock.tag, AccessExclusiveLock, cnt);
          // Log the recovery conflict and the list of PIDs of
          // backends holding the conflicting lock. Note that we do
          // logging even if there are no such backends right now
          // because the startup process here has already waited
          // longer than deadlock_timeout.
          LogRecoveryConflict(RECOVERY_CONFLICT_LOCK, standbyWaitStart, now, cnt[0] > 0 ? vxids : null, true);
          logged_recovery_conflict = true;
        }
      }
    } else {
      WaitLatch(MyLatch, WL_LATCH_SET | WL_EXIT_ON_PM_DEATH, 0, (PG_WAIT_LOCK | locallock.tag.locktag_type) >>> 0);
      ResetLatch(MyLatch);
      // check for deadlocks first, as that's probably log-worthy
      if (got_deadlock_timeout) {
        deadlock_state = CheckDeadLock();
        got_deadlock_timeout = 0;
      }
      CHECK_FOR_INTERRUPTS();
    }
    // waitStatus could change from PROC_WAIT_STATUS_WAITING to something
    // else asynchronously.  Read it just once per loop to prevent
    // surprising behavior (such as missing log messages).
    myWaitStatus = refAt(MyProc, 472, "e32")[0];
    // If we are not deadlocked, but are waiting on an autovacuum-induced
    // task, send a signal to interrupt it.
    if (deadlock_state === DS_BLOCKED_BY_AUTOVACUUM && allow_autovacuum_cancel) {
      const autovac: PGPROC = GetBlockingAutoVacuumPgproc();
      let statusFlags: number = 0;
      let lockmethod_copy: number = 0;
      // Grab info we need, then release lock immediately.  Note this
      // coding means that there is a tiny chance that the process
      // terminates its current transaction and starts a different one
      // before we have a change to send the signal; the worst possible
      // consequence is that a for-wraparound vacuum is canceled.  But
      // that could happen in any case unless we were to do kill() with
      // the lock held, which is much more undesirable.
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_EXCLUSIVE);
      statusFlags = ProcGlobal.statusFlags.$u8(autovac.pgxactoff);
      lockmethod_copy = lock.$m.getU8(lock.$o + 15 /* tag.locktag_lockmethodid */);
      let locktag_copy = LOCKTAG.alloc();
      setPlain(locktag_copy, lock, 16);
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
      // Only do it if the worker is not working to protect against Xid
      // wraparound.
      if ((statusFlags & PROC_IS_AUTOVACUUM) !== 0 && (statusFlags & PROC_VACUUM_FOR_WRAPAROUND) === 0) {
        const pid: number = autovac.pid;
        // report the case, if configured to do so
        if (message_level_is_interesting(DEBUG1)) {
          const locktagbuf = new StringInfoData();
          // errdetail for server log
          initStringInfo(locktagbuf);
          const logbuf = new StringInfoData();
          initStringInfo(logbuf);
          DescribeLockTag(locktagbuf, locktag_copy);
          appendStringInfo(logbuf, "Process %d waits for %s on %s.", MyProcPid, GetLockmodeName(lockmethod_copy, lockmode), locktagbuf.data);
          ereport(14, $c, 1560, 'ProcSleep')?.(errmsg_internal("sending cancel to blocking autovacuum PID %d", pid), errdetail_log("%s", logbuf.data));
          pfree(locktagbuf.data);
          pfree(logbuf.data);
        }
        // send the autovacuum worker Back to Old Kent Road
        if (kill(pid, SIGINT) < 0) {
          // There's a race condition here: once we release the
          // ProcArrayLock, it's possible for the autovac worker to
          // close up shop and exit before we can do the kill().
          // Therefore, we do not whinge about no-such-process.
          // Other errors such as EPERM could conceivably happen if
          // the kernel recycles the PID fast enough, but such cases
          // seem improbable enough that it's probably best to issue
          // a warning if we see some other errno.
          if (errno !== ESRCH) {
            ereport(19, $c, 1583, 'ProcSleep')?.(errmsg("could not send signal to process %d: %m", pid));
          }
        }
      }
      // prevent signal from being sent again more than once
      allow_autovacuum_cancel = false;
    }
    // If awoken after the deadlock check interrupt has run, increment the
    // lock statistics counters and if log_lock_waits is on, then report
    // about the wait.
    if (deadlock_state !== DS_NOT_YET_CHECKED) {
      const secs = [0];
      const usecs = [0];
      let msecs: number = 0;
      if (testing) {
        InjectionPointRun($("deadlock-timeout-fired"), null);
      }
      TimestampDifference(get_timeout_start_time(DEADLOCK_TIMEOUT), GetCurrentTimestamp(), secs, usecs);
      // Increment the lock statistics counters if done waiting.
      if (myWaitStatus === PROC_WAIT_STATUS_OK) {
        pgstat_count_lock_waits(locallock.tag.locktag_type, secs[0] * 1000000 + usecs[0]);
      }
      msecs = secs[0] * 1000 + Math.trunc(usecs[0] / 1000);
      usecs[0] = usecs[0] % 1000;
      if (log_lock_waits) {
        let modename: Ptr = null;
        const lockHoldersNum = [0];
        const buf = new StringInfoData();
        initStringInfo(buf);
        const lock_waiters_sbuf = new StringInfoData();
        initStringInfo(lock_waiters_sbuf);
        const lock_holders_sbuf = new StringInfoData();
        initStringInfo(lock_holders_sbuf);
        DescribeLockTag(buf, locallock.tag);
        modename = GetLockmodeName(locallock.tag.locktag_lockmethodid, lockmode);
        // Gather a list of all lock holders and waiters
        LWLockAcquire(partitionLock, LW_SHARED);
        GetLockHoldersAndWaiters(locallock, lock_holders_sbuf, lock_waiters_sbuf, lockHoldersNum);
        LWLockRelease(partitionLock);
        if (deadlock_state === DS_SOFT_DEADLOCK) {
          ereport(15, $c, 1639, 'ProcSleep')?.(errmsg("process %d avoided deadlock for %s on %s by rearranging queue order after %ld.%03d ms", MyProcPid, modename, buf.data, msecs, usecs[0]), errdetail_log_plural($("Process holding the lock: %s. Wait queue: %s."), $("Processes holding the lock: %s. Wait queue: %s."), lockHoldersNum[0], lock_holders_sbuf.data, lock_waiters_sbuf.data));
        } else if (deadlock_state === DS_HARD_DEADLOCK) {
          // This message is a bit redundant with the error that
          // will be reported subsequently, but in some cases the
          // error report might not make it to the log (eg, if it's
          // caught by an exception handler), and we want to ensure
          // all long-wait events get logged.
          ereport(15, $c, 1654, 'ProcSleep')?.(errmsg("process %d detected deadlock while waiting for %s on %s after %ld.%03d ms", MyProcPid, modename, buf.data, msecs, usecs[0]), errdetail_log_plural($("Process holding the lock: %s. Wait queue: %s."), $("Processes holding the lock: %s. Wait queue: %s."), lockHoldersNum[0], lock_holders_sbuf.data, lock_waiters_sbuf.data));
        }
        if (myWaitStatus === PROC_WAIT_STATUS_WAITING) {
          // Guard the "still waiting on lock" log message so it is
          // reported at most once while waiting for the lock.
          //
          // Without this guard, the message can be emitted whenever
          // the lock-wait sleep is interrupted (for example by
          // SIGHUP for config reload or by
          // client_connection_check_interval). For example, if
          // client_connection_check_interval is set very low (e.g.,
          // 100 ms), the message could be logged repeatedly,
          // flooding the log and making it difficult to use.
          if (!logged_lock_wait) {
            ereport(15, $c, 1678, 'ProcSleep')?.(errmsg("process %d still waiting for %s on %s after %ld.%03d ms", MyProcPid, modename, buf.data, msecs, usecs[0]), errdetail_log_plural($("Process holding the lock: %s. Wait queue: %s."), $("Processes holding the lock: %s. Wait queue: %s."), lockHoldersNum[0], lock_holders_sbuf.data, lock_waiters_sbuf.data));
            logged_lock_wait = true;
          }
        } else if (myWaitStatus === PROC_WAIT_STATUS_OK) {
          ereport(15, $c, 1688, 'ProcSleep')?.(errmsg("process %d acquired %s on %s after %ld.%03d ms", MyProcPid, modename, buf.data, msecs, usecs[0]));
        } else {
          // Currently, the deadlock checker always kicks its own
          // process, which means that we'll only see
          // PROC_WAIT_STATUS_ERROR when deadlock_state ==
          // DS_HARD_DEADLOCK, and there's no need to print
          // redundant messages.  But for completeness and
          // future-proofing, print a message if it looks like
          // someone else kicked us off the lock.
          if (deadlock_state !== DS_HARD_DEADLOCK) {
            ereport(15, $c, 1705, 'ProcSleep')?.(errmsg("process %d failed to acquire %s on %s after %ld.%03d ms", MyProcPid, modename, buf.data, msecs, usecs[0]), errdetail_log_plural($("Process holding the lock: %s. Wait queue: %s."), $("Processes holding the lock: %s. Wait queue: %s."), lockHoldersNum[0], lock_holders_sbuf.data, lock_waiters_sbuf.data));
          }
        }
        pfree(buf.data);
        pfree(lock_holders_sbuf.data);
        pfree(lock_waiters_sbuf.data);
      }
      // At this point we might still need to wait for the lock. Reset
      // state so we don't print the above messages again if
      // log_lock_waits is on.
      deadlock_state = DS_NO_DEADLOCK;
    }
  } while (myWaitStatus === PROC_WAIT_STATUS_WAITING);
  // Clear waitStart after the wait, as we may have set it after
  // ProcWakeup() cleared it.
  pg_atomic_write_u64(MyProc.waitStart, 0n);
  // Disable the timers, if they are still running.  As in LockErrorCleanup,
  // we must preserve the LOCK_TIMEOUT indicator flag: if a lock timeout has
  // already caused QueryCancelPending to become set, we want the cancel to
  // be reported as a lock timeout, not a user cancel.
  if (!(standbyState >= STANDBY_SNAPSHOT_PENDING)) {
    if (LockTimeout > 0) {
      const timeouts = allocArray(DisableTimeoutParams, 2);
      timeouts[0].id = DEADLOCK_TIMEOUT;
      timeouts[0].keep_indicator = false;
      timeouts[1].id = LOCK_TIMEOUT;
      timeouts[1].keep_indicator = true;
      disable_timeouts(firstOf(timeouts), 2);
    } else {
      disable_timeout(DEADLOCK_TIMEOUT, false);
    }
  }
  // Emit the log message if recovery conflict on lock was resolved but the
  // startup process waited longer than deadlock_timeout for it.
  if (standbyState >= STANDBY_SNAPSHOT_PENDING && logged_recovery_conflict) {
    LogRecoveryConflict(RECOVERY_CONFLICT_LOCK, standbyWaitStart, GetCurrentTimestamp(), null, false);
  }
  // We don't have to do anything else, because the awaker did all the
  // necessary updates of the lock table and MyProc. (The caller is
  // responsible for updating the local lock table.)
  return myWaitStatus;
}

/**
 * ProcWakeup -- wake up a process by setting its latch.
 *
 *  Also remove the process from the wait queue and set its waitLink invalid.
 *
 * The appropriate lock partition lock must be held by caller.
 *
 * XXX: presently, this code is only used for the "success" case, and only
 * works correctly for that case.  To clean up in failure case, would need
 * to twiddle the lock's request counts too --- see RemoveFromWaitQueue.
 * Hence, in practice the waitStatus parameter must be PROC_WAIT_STATUS_OK.
 */
export function ProcWakeup(proc: PGPROC, waitStatus: ProcWaitStatus): void {
  if (dlist_node_is_detached(proc.waitLink)) {
    return;
  }
  // Remove process from wait queue
  dclist_delete_from_thoroughly(proc.waitLock.waitProcs, proc.waitLink);
  // Clean up process' state and pass it the ok/fail signal
  proc.waitLock = null;
  proc.waitProcLock = null;
  proc.waitStatus = waitStatus;
  pg_atomic_write_u64(proc.waitStart, 0n);
  // And awaken it
  SetLatch(proc.procLatch);
}

/**
 * ProcLockWakeup -- routine for waking up processes when a lock is
 *   released (or a prior waiter is aborted).  Scan all waiters
 *   for lock, waken any that are no longer blocked.
 *
 * The appropriate lock partition lock must be held by caller.
 */
export function ProcLockWakeup(lockMethodTable: LockMethodData, lock: LOCK): void {
  const waitQueue: dclist_head = lock.waitProcs;
  let aheadRequests: LOCKMASK = 0;
  if (dclist_is_empty(waitQueue)) {
    return;
  }
  const miter = new dlist_mutable_iter();
  for (miter.end = waitQueue, miter.cur = miter.end.next ? miter.end.next : miter.end, miter.next = miter.cur.next; !samePtr(miter.cur, miter.end); miter.cur = miter.next, miter.next = miter.cur.next) {
    const proc: PGPROC = containerOf(miter.cur, PGPROC, 432);
    const lockmode: LOCKMODE = proc.waitLockMode;
    // Waken if (a) doesn't conflict with requests of earlier waiters, and
    // (b) doesn't conflict with already-held locks.
    if ((lockMethodTable.conflictTab[lockmode] & aheadRequests) === 0 && !LockCheckConflicts(lockMethodTable, lockmode, lock, proc.waitProcLock)) {
      // OK to waken
      GrantLock(lock, proc.waitProcLock, lockmode);
      // removes proc from the lock's waiting process queue
      ProcWakeup(proc, PROC_WAIT_STATUS_OK);
    } else {
      // Lock conflicts: Don't wake, but remember requested mode for
      // later checks.
      aheadRequests |= 1 << lockmode;
    }
  }
}

/**
 * CheckDeadLock
 *
 * We only get to this routine, if DEADLOCK_TIMEOUT fired while waiting for a
 * lock to be released by some other process.  Check if there's a deadlock; if
 * not, just return.  If we have a real deadlock, remove ourselves from the
 * lock's wait queue.
 */
export function CheckDeadLock(): DeadLockState {
  let i: number = 0;
  let result: DeadLockState = 0;
  check_done: {
    // Acquire exclusive lock on the entire shared lock data structures. Must
    // grab LWLocks in partition-number order to avoid LWLock deadlock.
    //
    // Note that the deadlock check interrupt had better not be enabled
    // anywhere that this process itself holds lock partition locks, else this
    // will wait forever.  Also note that LWLockAcquire creates a critical
    // section, so that this routine cannot be interrupted by cancel/die
    // interrupts.
    for (i = 0; i < NUM_LOCK_PARTITIONS; i++) {
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 186 + i).lock, LW_EXCLUSIVE);
    }
    // Check to see if we've been awoken by anyone in the interim.
    //
    // If we have, we can return and resume our transaction -- happy day.
    // Before we are awoken the process releasing the lock grants it to us so
    // we know that we don't have to wait anymore.
    //
    // We check by looking to see if we've been unlinked from the wait queue.
    // This is safe because we hold the lock partition lock.
    if (dlist_node_is_detached(MyProc.waitLink)) {
      result = DS_NO_DEADLOCK;
      break check_done;
    }
    // Run the deadlock check
    result = DeadLockCheck(MyProc);
    if (result === DS_HARD_DEADLOCK) {
      // Oops.  We have a deadlock.
      //
      // Get this process out of wait state. (Note: we could do this more
      // efficiently by relying on lockAwaited, but use this coding to
      // preserve the flexibility to kill some other transaction than the
      // one detecting the deadlock.)
      //
      // RemoveFromWaitQueue sets MyProc->waitStatus to
      // PROC_WAIT_STATUS_ERROR, so ProcSleep will report an error after we
      // return.
      RemoveFromWaitQueue(MyProc, LockTagHashCode(MyProc.waitLock));
      // We're done here.  Transaction abort caused by the error that
      // ProcSleep will raise will cause any other locks we hold to be
      // released, thus allowing other processes to wake up; we don't need
      // to do that here.  NOTE: an exception is that releasing locks we
      // hold doesn't consider the possibility of waiters that were blocked
      // behind us on the lock we just failed to get, and might now be
      // wakable because we're not in front of them anymore.  However,
      // RemoveFromWaitQueue took care of waking up any such processes.
    }
  }
  // And release locks.  We do this in reverse order for two reasons: (1)
  // Anyone else who needs more than one of the locks will be trying to lock
  // them in increasing order; we don't want to release the other process
  // until it can get all the locks it needs. (2) This avoids O(N^2)
  // behavior inside LWLockRelease.
  for (i = NUM_LOCK_PARTITIONS; --i >= 0; ) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 186 + i).lock);
  }
  return result;
}

/**
 * CheckDeadLockAlert - Handle the expiry of deadlock_timeout.
 *
 * NB: Runs inside a signal handler, be careful.
 */
export function CheckDeadLockAlert(): void {
  const save_errno: number = errno;
  got_deadlock_timeout = 1;
  // Have to set the latch again, even if handle_sig_alarm already did. Back
  // then got_deadlock_timeout wasn't yet set... It's unlikely that this
  // ever would be a problem, but setting a set latch again is cheap.
  //
  // Note that, when this function runs inside procsignal_sigusr1_handler(),
  // the handler function sets the latch again after the latch is set here.
  SetLatch(MyLatch);
  set_errno(save_errno);
}

/**
 * GetLockHoldersAndWaiters - get lock holders and waiters for a lock
 *
 * Fill lock_holders_sbuf and lock_waiters_sbuf with the PIDs of processes holding
 * and waiting for the lock, and set lockHoldersNum to the number of lock holders.
 *
 * The lock table's partition lock must be held on entry and remains held on exit.
 */
export function GetLockHoldersAndWaiters(locallock: LOCALLOCK, lock_holders_sbuf: StringInfoData, lock_waiters_sbuf: StringInfoData, lockHoldersNum: Arr<number>): void {
  let curproclock: PROCLOCK = null;
  const lock: LOCK = locallock.lock;
  let first_holder: boolean = true;
  let first_waiter: boolean = true;
  lockHoldersNum[0] = 0;
  const proc_iter = new dlist_iter();
  // Loop over the lock's procLocks to gather a list of all holders and
  // waiters. Thus we will be able to provide more detailed information for
  // lock debugging purposes.
  //
  // lock->procLocks contains all processes which hold or wait for this
  // lock.
  for (proc_iter.end = lock.procLocks, proc_iter.cur = proc_iter.end.next ? proc_iter.end.next : proc_iter.end; !samePtr(proc_iter.cur, proc_iter.end); proc_iter.cur = proc_iter.cur.next) {
    curproclock = containerOf(proc_iter.cur, PROCLOCK, 32);
    // We are a waiter if myProc->waitProcLock == curproclock; we are a
    // holder if it is NULL or something different.
    if (samePtr(curproclock.myProc.waitProcLock, curproclock)) {
      if (first_waiter) {
        appendStringInfo(lock_waiters_sbuf, "%d", curproclock.myProc.pid);
        first_waiter = false;
      } else {
        appendStringInfo(lock_waiters_sbuf, ", %d", curproclock.myProc.pid);
      }
    } else {
      if (first_holder) {
        appendStringInfo(lock_holders_sbuf, "%d", curproclock.myProc.pid);
        first_holder = false;
      } else {
        appendStringInfo(lock_holders_sbuf, ", %d", curproclock.myProc.pid);
      }
      lockHoldersNum[0]++;
    }
  }
}

/**
 * ProcWaitForSignal - wait for a signal from another backend.
 *
 * As this uses the generic process latch the caller has to be robust against
 * unrelated wakeups: Always check that the desired state has occurred, and
 * wait again if not.
 */
export function ProcWaitForSignal(wait_event_info: number): void {
  WaitLatch(MyLatch, WL_LATCH_SET | WL_EXIT_ON_PM_DEATH, 0, wait_event_info);
  ResetLatch(MyLatch);
  CHECK_FOR_INTERRUPTS();
}

/** ProcSendSignal - set the latch of a backend identified by ProcNumber */
export function ProcSendSignal(procNumber: ProcNumber): void {
  if (procNumber < 0 || procNumber >>> 0 >= ProcGlobal.allProcCount) {
    throw elog(21, $c, 2067, 'ProcSendSignal')("procNumber out of range");
  }
  SetLatch(PGPROC.at(ProcGlobal.allProcs, procNumber).procLatch);
}

/**
 * BecomeLockGroupLeader - designate process as lock group leader
 *
 * Once this function has returned, other processes can join the lock group
 * by calling BecomeLockGroupMember.
 */
export function BecomeLockGroupLeader(): void {
  let leader_lwlock: LWLock = null;
  // If we already did it, we don't need to do it again.
  if (samePtr(MyProc.lockGroupLeader, MyProc)) {
    return;
  }
  // We had better not be a follower.
  // Create single-member group, containing only ourselves.
  leader_lwlock = LWLockPadded.at(MainLWLockArray, 186 + (MyProc.$o - ProcGlobal.allProcs.$o) / 896 % 16).lock;
  LWLockAcquire(leader_lwlock, LW_EXCLUSIVE);
  MyProc.lockGroupLeader = MyProc;
  dlist_push_head(MyProc.lockGroupMembers, MyProc.lockGroupLink);
  LWLockRelease(leader_lwlock);
}

/**
 * BecomeLockGroupMember - designate process as lock group member
 *
 * This is pretty straightforward except for the possibility that the leader
 * whose group we're trying to join might exit before we manage to do so;
 * and the PGPROC might get recycled for an unrelated process.  To avoid
 * that, we require the caller to pass the PID of the intended PGPROC as
 * an interlock.  Returns true if we successfully join the intended lock
 * group, and false if not.
 */
export function BecomeLockGroupMember(leader: PGPROC, pid: number): boolean {
  let leader_lwlock: LWLock = null;
  let ok: boolean = false;
  // Group leader can't become member of group
  // Can't already be a member of a group
  // PID must be valid.
  // Get lock protecting the group fields.  Note LockHashPartitionLockByProc
  // calculates the proc number based on the PGPROC slot without looking at
  // its contents, so we will acquire the correct lock even if the leader
  // PGPROC is in process of being recycled.
  leader_lwlock = LWLockPadded.at(MainLWLockArray, 186 + (leader.$o - ProcGlobal.allProcs.$o) / 896 % 16).lock;
  LWLockAcquire(leader_lwlock, LW_EXCLUSIVE);
  // Is this the leader we're looking for?
  if (leader.pid === pid && samePtr(leader.lockGroupLeader, leader)) {
    // OK, join the group
    ok = true;
    MyProc.lockGroupLeader = leader;
    dlist_push_tail(leader.lockGroupMembers, MyProc.lockGroupLink);
  }
  LWLockRelease(leader_lwlock);
  return ok;
}

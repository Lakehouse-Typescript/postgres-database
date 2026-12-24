// checkpointer.c
//
// The checkpointer is new as of Postgres 9.2.  It handles all checkpoints.
// Checkpoints are automatically dispatched after a certain amount of time has
// elapsed since the last one, and it can be signaled to perform requested
// checkpoints as well.  (The GUC parameter that mandates a checkpoint every
// so many WAL segments is implemented by having backends signal when they
// fill WAL segments; the checkpointer itself doesn't watch for the
// condition.)
//
// The normal termination sequence is that checkpointer is instructed to
// execute the shutdown checkpoint by SIGINT.  After that checkpointer waits
// to be terminated via SIGUSR2, which instructs the checkpointer to exit(0).
// All backends must be stopped before SIGINT or SIGUSR2 is issued!
//
// Emergency termination is by SIGQUIT; like any backend, the checkpointer
// will simply abort and exit on SIGQUIT.
//
// If the checkpointer exits unexpectedly, the postmaster treats that the same
// as a backend crash: shared memory may be corrupted, so remaining backends
// should be killed by SIGQUIT and then a recovery cycle started.  (Even if
// shared memory isn't corrupted, we have lost information about which
// files need to be fsync'd for the next checkpoint, and so a system
// restart needs to be forced.)
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/postmaster/checkpointer.c
import { CheckPointSegments, CreateCheckPoint, CreateRestartPoint, GetInsertRecPtr, GetLastImportantRecPtr, GetLastSegSwitchData, RecoveryInProgress, RequestXLogSwitch, ShutdownXLOG, UpdateFullPageWrites, XLogArchiveTimeout, wal_segment_size } from '../access/transam/xlog.ts';
import { GetXLogReplayRecPtr } from '../access/transam/xlogrecovery.ts';
import { defGetBoolean, defGetString } from '../commands/define.ts';
import { UnBlockSig } from '../libpq/pqsignal.ts';
import { parser_errposition } from '../parser/parse_node.ts';
import { AuxiliaryProcessMainCommon } from './auxprocess.ts';
import { ConfigReloadPending, ShutdownRequestPending, SignalHandlerForConfigReload, SignalHandlerForShutdownRequest, set_ConfigReloadPending } from './interrupt.ts';
import { DisableLogicalDecodingIfNecessary } from '../replication/logical/logicalctl.ts';
import { SyncRepUpdateSyncStandbysDefined } from '../replication/syncrep.ts';
import { pgaio_error_cleanup } from '../storage/aio/aio.ts';
import { AtEOXact_Buffers, UnlockBuffers } from '../storage/buffer/bufmgr.ts';
import { AtEOXact_Files } from '../storage/file/fd.ts';
import { before_shmem_exit, proc_exit } from '../storage/ipc/ipc.ts';
import { ResetLatch, SetLatch, WaitLatch } from '../storage/ipc/latch.ts';
import { SendPostmasterSignal } from '../storage/ipc/pmsignal.ts';
import { ProcessProcSignalBarrier, procsignal_sigusr1_handler } from '../storage/ipc/procsignal.ts';
import { ShmemRequestStructWithOpts } from '../storage/ipc/shmem.ts';
import { ConditionVariableBroadcast, ConditionVariableCancelSleep, ConditionVariableInit, ConditionVariablePrepareToSleep, ConditionVariableSleep } from '../storage/lmgr/condition_variable.ts';
import { LWLockAcquire, LWLockRelease, LWLockReleaseAll, MainLWLockArray } from '../storage/lmgr/lwlock.ts';
import { ProcGlobal } from '../storage/lmgr/proc.ts';
import { AtEOXact_SMgr, smgrdestroyall } from '../storage/smgr/smgr.ts';
import { RememberSyncRequest } from '../storage/sync/sync.ts';
import { pgstat_before_server_shutdown } from '../utils/activity/pgstat.ts';
import { PendingCheckpointerStats, pgstat_report_checkpointer } from '../utils/activity/pgstat_checkpointer.ts';
import { pgstat_report_wal } from '../utils/activity/pgstat_wal.ts';
import { has_privs_of_role } from '../utils/adt/acl.ts';
import { EmitErrorReport, FlushErrorState, errcode, errdetail, errhint, errmsg, errmsg_internal, errmsg_plural, set_error_context_stack } from '../utils/error/elog.ts';
import { CritSectionCount, InterruptHoldoffCount, IsPostmasterEnvironment, IsUnderPostmaster, LogMemoryContextPending, MyLatch, MyProcNumber, MyProcPid, NBuffers, ProcSignalBarrierPending, set_CritSectionCount, set_ExitOnAnyError, set_InterruptHoldoffCount } from '../utils/init/globals.ts';
import { GetUserId, MyBackendType } from '../utils/init/miscinit.ts';
import { ProcessConfigFile } from '../utils/misc/guc-file.ts';
import { CurrentMemoryContext, MemoryContextReset, ProcessLogMemoryContextInterrupt, TopMemoryContext, add_size, mul_size } from '../utils/mmgr/mcxt.ts';
import { ReleaseAuxProcessResources } from '../utils/resowner/resowner.ts';
import { CHECKPOINT_CAUSE_TIME, CHECKPOINT_CAUSE_XLOG, CHECKPOINT_END_OF_RECOVERY, CHECKPOINT_FAST, CHECKPOINT_FLUSH_UNLOGGED, CHECKPOINT_FORCE, CHECKPOINT_REQUESTED, CHECKPOINT_WAIT } from '../../include/access/xlog.ts';
import { ROLE_PG_CHECKPOINT } from '../../include/catalog/pg_authid_d.ts';
import { B_CHECKPOINTER } from '../../include/miscadmin.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { ConditionVariable } from '../../include/storage/condition_variable.ts';
import { LWLockPadded, LW_EXCLUSIVE } from '../../include/storage/lwlock.ts';
import { PMSIGNAL_XLOG_IS_SHUTDOWN } from '../../include/storage/pmsignal.ts';
import { PGPROC } from '../../include/storage/proc.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../include/storage/shmem.ts';
import { FileTag } from '../../include/storage/sync.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_TIMEOUT } from '../../include/storage/waiteventset.ts';
import { SIGALRM, SIGCHLD, SIGHUP, SIGINT, SIGPIPE, SIGTERM, SIGUSR1, SIGUSR2, SIG_SETMASK, __jmp_buf_tag, timeval } from '../../include/system.ts';
import { PGC_SIGHUP } from '../../include/utils/guc.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER } from '../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { pgstat_report_wait_end } from '../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_CHECKPOINTER_MAIN, WAIT_EVENT_CHECKPOINTER_SHUTDOWN, WAIT_EVENT_CHECKPOINT_DONE, WAIT_EVENT_CHECKPOINT_START, WAIT_EVENT_CHECKPOINT_WRITE_DELAY } from '../../include/utils/wait_event_types.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, View, allocArray, allocator, and64, asView, elemAt, firstOf, globalRef, intPtr, memset, newArray, refAt, reserve, reserved, setArr, setPlain, signed64, struct, typed, viewRef } from '../../runtime/c.ts';
import { caughtInMain, elog, ereport, set_PG_exception_stack } from '../../runtime/error.ts';
import { AtEOXact_HashTables, hash_create, hash_destroy, hash_search } from '../../runtime/hash.ts';
import { strcmp } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS, SpinLockInit, pg_usleep, pqsignal_be, sigprocmask, spinOff, spinOn } from '../../runtime/process.ts';
import { gettimeofday, time } from '../../runtime/sys.ts';
import type { XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { pg_signal_info } from '../../include/c.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { CheckPointStmt, DefElem } from '../../include/nodes/parsenodes.ts';
import type { ForEachState } from '../../include/nodes/pg_list.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { pg_time_t } from '../../include/pgtime.ts';
import type { PROC_HDR } from '../../include/storage/proc.ts';
import type { ProcNumber } from '../../include/storage/procnumber.ts';
import type { slock_t } from '../../include/storage/s_lock.ts';
import type { SyncRequestType } from '../../include/storage/sync.ts';
import type { HTAB } from '../../runtime/hash.ts';

export const WRITES_PER_ABSORB = 1000;
export const MAX_SIGNAL_TRIES = 600;

/**
 * Shared memory area for communication between checkpointer and backends
 *
 * The ckpt counters allow backends to watch for completion of a checkpoint
 * request they send.  Here's how it works:
 * * At start of a checkpoint, checkpointer reads (and clears) the request
 *   flags and increments ckpt_started, while holding ckpt_lck.
 * * On completion of a checkpoint, checkpointer sets ckpt_done to
 *   equal ckpt_started.
 * * On failure of a checkpoint, checkpointer increments ckpt_failed
 *   and sets ckpt_done to equal ckpt_started.
 *
 * The algorithm for backends is:
 * 1. Record current values of ckpt_failed and ckpt_started, and
 *    set request flags, while holding ckpt_lck.
 * 2. Send signal to request checkpoint.
 * 3. Sleep until ckpt_started changes.  Now you know a checkpoint has
 *    begun since you started this algorithm (although *not* that it was
 *    specifically initiated by your signal), and that it is using your flags.
 * 4. Record new value of ckpt_started.
 * 5. Sleep until ckpt_done >= saved value of ckpt_started.  (Use modulo
 *    arithmetic here in case counters wrap around.)  Now you know a
 *    checkpoint has started and completed, but not whether it was
 *    successful.
 * 6. If ckpt_failed is different from the originally saved value,
 *    assume request failed; otherwise it was definitely successful.
 *
 * ckpt_flags holds the OR of the checkpoint request flags sent by all
 * requesting backends since the last checkpoint start.  The flags are
 * chosen so that OR'ing is the correct way to combine multiple requests.
 *
 * The requests array holds fsync requests sent by backends and not yet
 * absorbed by the checkpointer.
 *
 * Unlike the checkpoint fields, requests related fields are protected by
 * CheckpointerCommLock.
 */
export class CheckpointerRequest extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** request type */
  get type(): SyncRequestType { return this.$m.getI32(this.$o); }
  set type(v: SyncRequestType) { this.$m.setI32(this.$o, v); }
  /** file identifier */
  get ftag(): FileTag { return new FileTag(this.$m, this.$o + 8); }
  set ftag(v: FileTag) { this.ftag.$set(v); }
  static of(p: any): CheckpointerRequest { return p === null || p.constructor === CheckpointerRequest ? p : p.$m !== undefined ? new CheckpointerRequest(p.$m, p.$o) : asView(CheckpointerRequest, p); }
  static at(p: Ptr, i: number): CheckpointerRequest { return new CheckpointerRequest(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): CheckpointerRequest { return new CheckpointerRequest(p.$m, p.$o + n); }
  static alloc(n: number = 32): CheckpointerRequest { const o = reserve(n); return new CheckpointerRequest(reserved, o); }
  static palloc(n: number = 32): CheckpointerRequest { const o = allocator.take(allocator.current(), n); return new CheckpointerRequest(reserved, o); }
  static $size = 32;
}

export class CheckpointerShmemStruct extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** PID (0 if not started) */
  get checkpointer_pid(): number { return this.$m.getI32(this.$o); }
  set checkpointer_pid(v: number) { this.$m.setI32(this.$o, v); }
  /** protects all the ckpt_* fields */
  get ckpt_lck(): slock_t { return this.$m.getI32(this.$o + 4); }
  set ckpt_lck(v: slock_t) { this.$m.setI32(this.$o + 4, v); }
  /** advances when checkpoint starts */
  get ckpt_started(): number { return this.$m.getI32(this.$o + 8); }
  set ckpt_started(v: number) { this.$m.setI32(this.$o + 8, v); }
  /** advances when checkpoint done */
  get ckpt_done(): number { return this.$m.getI32(this.$o + 12); }
  set ckpt_done(v: number) { this.$m.setI32(this.$o + 12, v); }
  /** advances when checkpoint fails */
  get ckpt_failed(): number { return this.$m.getI32(this.$o + 16); }
  set ckpt_failed(v: number) { this.$m.setI32(this.$o + 16, v); }
  /** checkpoint flags, as defined in xlog.h */
  get ckpt_flags(): number { return this.$m.getI32(this.$o + 20); }
  set ckpt_flags(v: number) { this.$m.setI32(this.$o + 20, v); }
  /** signaled when ckpt_started advances */
  get start_cv(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 24); }
  set start_cv(v: ConditionVariable) { this.start_cv.$set(v); }
  /** signaled when ckpt_done advances */
  get done_cv(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 36); }
  set done_cv(v: ConditionVariable) { this.done_cv.$set(v); }
  /** current # of requests */
  get num_requests(): number { return this.$m.getI32(this.$o + 48); }
  set num_requests(v: number) { this.$m.setI32(this.$o + 48, v); }
  /** allocated array size */
  get max_requests(): number { return this.$m.getI32(this.$o + 52); }
  set max_requests(v: number) { this.$m.setI32(this.$o + 52, v); }
  get head(): number { return this.$m.getI32(this.$o + 56); }
  set head(v: number) { this.$m.setI32(this.$o + 56, v); }
  get tail(): number { return this.$m.getI32(this.$o + 60); }
  set tail(v: number) { this.$m.setI32(this.$o + 60, v); }
  get requests(): CheckpointerRequest { return new CheckpointerRequest(this.$m, this.$o + 64); }
  set requests(v: CheckpointerRequest) { setArr(this.requests, v, -1); }
  static of(p: any): CheckpointerShmemStruct { return p === null || p.constructor === CheckpointerShmemStruct ? p : p.$m !== undefined ? new CheckpointerShmemStruct(p.$m, p.$o) : asView(CheckpointerShmemStruct, p); }
  static at(p: Ptr, i: number): CheckpointerShmemStruct { return new CheckpointerShmemStruct(p.$m, p.$o + i * 64); }
  static from(p: Ptr, n: number): CheckpointerShmemStruct { return new CheckpointerShmemStruct(p.$m, p.$o + n); }
  static alloc(n: number = 64): CheckpointerShmemStruct { const o = reserve(n); return new CheckpointerShmemStruct(reserved, o); }
  static palloc(n: number = 64): CheckpointerShmemStruct { const o = allocator.take(allocator.current(), n); return new CheckpointerShmemStruct(reserved, o); }
  static $size = 64;
}

export class CheckpointerSlotMapping extends Struct {
  request: CheckpointerRequest = CheckpointerRequest.alloc();
  ring_idx: number = 0;
  $copy(s: any): void { this.request.$set(s.request); this.ring_idx = s.ring_idx; }
  $clear(): void { memset(this.request, 0, CheckpointerRequest.$size); this.ring_idx = 0; }
  static at(p: CheckpointerSlotMapping, i: number): CheckpointerSlotMapping { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["request", 0, "mem", 0, () => CheckpointerRequest], ["ring_idx", 32, "i32", 0]];
}

/** For error reports. */
const $c = 'checkpointer.c';

// Shared memory area for communication between checkpointer and backends
//
// The ckpt counters allow backends to watch for completion of a checkpoint
// request they send.  Here's how it works:
// * At start of a checkpoint, checkpointer reads (and clears) the request
//   flags and increments ckpt_started, while holding ckpt_lck.
// * On completion of a checkpoint, checkpointer sets ckpt_done to
//   equal ckpt_started.
// * On failure of a checkpoint, checkpointer increments ckpt_failed
//   and sets ckpt_done to equal ckpt_started.
//
// The algorithm for backends is:
// 1. Record current values of ckpt_failed and ckpt_started, and
//    set request flags, while holding ckpt_lck.
// 2. Send signal to request checkpoint.
// 3. Sleep until ckpt_started changes.  Now you know a checkpoint has
//    begun since you started this algorithm (although *not* that it was
//    specifically initiated by your signal), and that it is using your flags.
// 4. Record new value of ckpt_started.
// 5. Sleep until ckpt_done >= saved value of ckpt_started.  (Use modulo
//    arithmetic here in case counters wrap around.)  Now you know a
//    checkpoint has started and completed, but not whether it was
//    successful.
// 6. If ckpt_failed is different from the originally saved value,
//    assume request failed; otherwise it was definitely successful.
//
// ckpt_flags holds the OR of the checkpoint request flags sent by all
// requesting backends since the last checkpoint start.  The flags are
// chosen so that OR'ing is the correct way to combine multiple requests.
//
// The requests array holds fsync requests sent by backends and not yet
// absorbed by the checkpointer.
//
// Unlike the checkpoint fields, requests related fields are protected by
// CheckpointerCommLock.
// request type
// file identifier
// PID (0 if not started)
// protects all the ckpt_* fields
// advances when checkpoint starts
// advances when checkpoint done
// advances when checkpoint fails
// checkpoint flags, as defined in xlog.h
// signaled when ckpt_started advances
// signaled when ckpt_done advances
// current # of requests
// allocated array size
// Index of the first request in the ring
// buffer
// Index of the last request in the ring
// buffer
// The ring buffer of pending checkpointer requests
export let CheckpointerShmem: CheckpointerShmemStruct = null;
export function set_CheckpointerShmem(v: CheckpointerShmemStruct): CheckpointerShmemStruct { return (CheckpointerShmem = v); }

export const CheckpointerShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: CheckpointerShmemRequest, init_fn: CheckpointerShmemInit });

// interval for calling AbsorbSyncRequests in CheckpointWriteDelay
// Maximum number of checkpointer requests to process in one batch
// Max number of requests the checkpointer request queue can hold
// GUC parameters
export let CheckPointTimeout: number = 300;
export function set_CheckPointTimeout(v: number): number { return (CheckPointTimeout = v); }

export let CheckPointWarning: number = 30;
export function set_CheckPointWarning(v: number): number { return (CheckPointWarning = v); }

export let CheckPointCompletionTarget: number = 0.9;
export function set_CheckPointCompletionTarget(v: number): number { return (CheckPointCompletionTarget = v); }

// Private state
export let ckpt_active: boolean = false;
export function set_ckpt_active(v: boolean): boolean { return (ckpt_active = v); }

export let ShutdownXLOGPending: number = 0;
export function set_ShutdownXLOGPending(v: number): number { return (ShutdownXLOGPending = v); }

// these values are valid when ckpt_active is true:
export let ckpt_start_time: pg_time_t = 0;
export function set_ckpt_start_time(v: pg_time_t): pg_time_t { return (ckpt_start_time = v); }

export let ckpt_start_recptr: XLogRecPtr = 0;
export function set_ckpt_start_recptr(v: XLogRecPtr): XLogRecPtr { return (ckpt_start_recptr = v); }

export let ckpt_cached_elapsed: number = 0;
export function set_ckpt_cached_elapsed(v: number): number { return (ckpt_cached_elapsed = v); }

export let last_checkpoint_time: pg_time_t = 0;
export function set_last_checkpoint_time(v: pg_time_t): pg_time_t { return (last_checkpoint_time = v); }

export let last_xlog_switch_time: pg_time_t = 0;
export function set_last_xlog_switch_time(v: pg_time_t): pg_time_t { return (last_xlog_switch_time = v); }

// Prototypes for private functions

// Signal handlers

/**
 * Main entry point for checkpointer process
 *
 * This is invoked from AuxiliaryProcessMain, which has already created the
 * basic execution environment, but not enabled signals yet.
 */
export function CheckpointerMain(startup_data: any, startup_data_len: number): never {
  const local_sigjmp_buf = allocArray(__jmp_buf_tag, 1);
  let checkpointer_context: MemoryContextData = null;
  AuxiliaryProcessMainCommon();
  CheckpointerShmem.checkpointer_pid = MyProcPid;
  // Properly accept or ignore signals the postmaster might send us
  //
  // Note: we deliberately ignore SIGTERM, because during a standard Unix
  // system shutdown cycle, init will SIGTERM all processes at once.  We
  // want to wait for the backends to exit, whereupon the postmaster will
  // tell us it's okay to shut down (via SIGUSR2).
  pqsignal_be(SIGHUP, SignalHandlerForConfigReload);
  pqsignal_be(SIGINT, ReqShutdownXLOG);
  pqsignal_be(SIGTERM, intPtr(1) as any as any); // ignore SIGTERM
  // SIGQUIT handler was already set up by InitPostmasterChild
  pqsignal_be(SIGALRM, intPtr(1) as any as any);
  pqsignal_be(SIGPIPE, intPtr(1) as any as any);
  pqsignal_be(SIGUSR1, procsignal_sigusr1_handler);
  pqsignal_be(SIGUSR2, SignalHandlerForShutdownRequest);
  // Reset some signals that are accepted by postmaster but not here
  pqsignal_be(SIGCHLD, null);
  // Initialize so that first time-driven event happens at the correct time.
  last_checkpoint_time = last_xlog_switch_time = time(null);
  // Write out stats after shutdown. This needs to be called by exactly one
  // process during a normal shutdown, and since checkpointer is shut down
  // very late...
  //
  // While e.g. walsenders are active after the shutdown checkpoint has been
  // written (and thus could produce more stats), checkpointer stays around
  // after the shutdown checkpoint has been written. postmaster will only
  // signal checkpointer to exit after all processes that could emit stats
  // have been shut down.
  before_shmem_exit(pgstat_before_server_shutdown, 0);
  // Create a memory context that we will do all our work in.  We do this so
  // that we can reset the context during error recovery and thereby avoid
  // possible memory leaks.  Formerly this code just ran in
  // TopMemoryContext, but resetting that would be a really bad idea.
  checkpointer_context = AllocSetContextCreateInternal(TopMemoryContext, $("Checkpointer"), 0, 8192, 8388608);
  MemoryContextSwitchTo(checkpointer_context);
  // If an exception is encountered, processing resumes here.
  //
  // You might wonder why this isn't coded as an infinite loop around a
  // PG_TRY construct.  The reason is that this is the bottom of the
  // exception stack, and so with PG_TRY there would be no exception handler
  // in force at all during the CATCH part.  By leaving the outermost setjmp
  // always active, we have at least some chance of recovering from an error
  // during error recovery.  (If we get into an infinite loop thereby, it
  // will soon be stopped by overflow of elog.c's internal state stack.)
  //
  // Note that we use sigsetjmp(..., 1), so that the prevailing signal mask
  // (to wit, BlockSig) will be restored when longjmp'ing to here.  Thus,
  // signals other than SIGQUIT will be blocked until we complete error
  // recovery.  It might seem that this policy makes the HOLD_INTERRUPTS()
  // call redundant, but it is not since InterruptPending might be set
  // already.
  for (let $failed = false; ; ) {
    try {
      if ($failed) {
        // Since not using PG_TRY, must reset error stack by hand
        set_error_context_stack(null);
        // Prevent interrupts while cleaning up
        set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
        // Report the error to the server log
        EmitErrorReport();
        // These operations are really just a minimal subset of
        // AbortTransaction().  We don't have very many resources to worry
        // about in checkpointer, but we do have LWLocks, buffers, and temp
        // files.
        LWLockReleaseAll();
        ConditionVariableCancelSleep();
        pgstat_report_wait_end();
        pgaio_error_cleanup();
        UnlockBuffers();
        ReleaseAuxProcessResources(false);
        AtEOXact_Buffers(false);
        AtEOXact_SMgr();
        AtEOXact_Files(false);
        AtEOXact_HashTables(false);
        // Warn any waiting backends that the checkpoint failed.
        if (ckpt_active) {
          spinOn(CheckpointerShmem.$m, CheckpointerShmem.$o + 4);
          CheckpointerShmem.ckpt_failed++;
          CheckpointerShmem.ckpt_done = CheckpointerShmem.ckpt_started;
          spinOff(CheckpointerShmem.$m, CheckpointerShmem.$o + 4);
          ConditionVariableBroadcast(CheckpointerShmem.done_cv);
          ckpt_active = false;
        }
        // Now return to normal top-level context and clear ErrorContext for
        // next time.
        MemoryContextSwitchTo(checkpointer_context);
        FlushErrorState();
        // Flush any leaked data in the top-level context
        MemoryContextReset(checkpointer_context);
        // Now we can allow interrupts again
        set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
        // Sleep at least 1 second after any error.  A write error is likely
        // to be repeated, and we don't want to be filling the error logs as
        // fast as we can.
        pg_usleep(1000000);
      }
      // We can now handle ereport(ERROR)
      set_PG_exception_stack(firstOf(local_sigjmp_buf));
      // Unblock signals (they were blocked when the postmaster forked us)
      sigprocmask(SIG_SETMASK, UnBlockSig, null);
      // Ensure all shared memory values are set correctly for the config. Doing
      // this here ensures no race conditions from other concurrent updaters.
      UpdateSharedMemoryConfig();
      // Advertise our proc number that backends can use to wake us up while
      // we're sleeping.
      ProcGlobal.checkpointerProc = MyProcNumber;
      // Loop until we've been asked to write the shutdown checkpoint or
      // terminate.
      for (;;) {
        let do_checkpoint: boolean = false;
        let flags: number = 0;
        let now: pg_time_t = 0;
        let elapsed_secs: number = 0;
        let cur_timeout: number = 0;
        let chkpt_or_rstpt_requested: boolean = false;
        let chkpt_or_rstpt_timed: boolean = false;
        // Clear any already-pending wakeups
        ResetLatch(MyLatch);
        // Process any requests or signals received recently.
        AbsorbSyncRequests();
        ProcessCheckpointerInterrupts();
        if (ShutdownXLOGPending !== 0 || ShutdownRequestPending !== 0) {
          break;
        }
        // Detect a pending checkpoint request by checking whether the flags
        // word in shared memory is nonzero.  We shouldn't need to acquire the
        // ckpt_lck for this.
        if (CheckpointerShmem.ckpt_flags) {
          do_checkpoint = true;
          chkpt_or_rstpt_requested = true;
        }
        // Force a checkpoint if too much time has elapsed since the last one.
        // Note that we count a timed checkpoint in stats only when this
        // occurs without an external request, but we set the CAUSE_TIME flag
        // bit even if there is also an external request.
        now = time(null);
        elapsed_secs = now - last_checkpoint_time | 0;
        if (elapsed_secs >= CheckPointTimeout) {
          if (!do_checkpoint) {
            chkpt_or_rstpt_timed = true;
          }
          do_checkpoint = true;
          flags |= CHECKPOINT_CAUSE_TIME;
        }
        // Do a checkpoint if requested.
        if (do_checkpoint) {
          let ckpt_performed: boolean = false;
          let do_restartpoint: boolean = false;
          // Check if we should perform a checkpoint or a restartpoint.
          do_restartpoint = RecoveryInProgress();
          // Atomically fetch the request flags to figure out what kind of a
          // checkpoint we should perform, and increase the started-counter
          // to acknowledge that we've started a new checkpoint.
          spinOn(CheckpointerShmem.$m, CheckpointerShmem.$o + 4);
          flags |= CheckpointerShmem.ckpt_flags;
          CheckpointerShmem.ckpt_flags = 0;
          CheckpointerShmem.ckpt_started++;
          spinOff(CheckpointerShmem.$m, CheckpointerShmem.$o + 4);
          ConditionVariableBroadcast(CheckpointerShmem.start_cv);
          // The end-of-recovery checkpoint is a real checkpoint that's
          // performed while we're still in recovery.
          if (flags & CHECKPOINT_END_OF_RECOVERY) {
            do_restartpoint = false;
          }
          if (chkpt_or_rstpt_timed) {
            chkpt_or_rstpt_timed = false;
            if (do_restartpoint) {
              PendingCheckpointerStats.restartpoints_timed++;
            } else {
              PendingCheckpointerStats.num_timed++;
            }
          }
          if (chkpt_or_rstpt_requested) {
            chkpt_or_rstpt_requested = false;
            if (do_restartpoint) {
              PendingCheckpointerStats.restartpoints_requested++;
            } else {
              PendingCheckpointerStats.num_requested++;
            }
          }
          // We will warn if (a) too soon since last checkpoint (whatever
          // caused it) and (b) somebody set the CHECKPOINT_CAUSE_XLOG flag
          // since the last checkpoint start.  Note in particular that this
          // implementation will not generate warnings caused by
          // CheckPointTimeout < CheckPointWarning.
          if (!do_restartpoint && (flags & CHECKPOINT_CAUSE_XLOG) !== 0 && elapsed_secs < CheckPointWarning) {
            ereport(15, $c, 479, 'CheckpointerMain')?.(errmsg_plural($("checkpoints are occurring too frequently (%d second apart)"), $("checkpoints are occurring too frequently (%d seconds apart)"), elapsed_secs, elapsed_secs), errhint("Consider increasing the configuration parameter \"%s\".", "max_wal_size"));
          }
          // Initialize checkpointer-private variables used during
          // checkpoint.
          ckpt_active = true;
          if (do_restartpoint) {
            ckpt_start_recptr = GetXLogReplayRecPtr(null);
          } else {
            ckpt_start_recptr = GetInsertRecPtr();
          }
          ckpt_start_time = now;
          ckpt_cached_elapsed = 0;
          // Do the checkpoint.
          if (!do_restartpoint) {
            ckpt_performed = CreateCheckPoint(flags);
          } else {
            ckpt_performed = CreateRestartPoint(flags);
          }
          // After any checkpoint, free all smgr objects.  Otherwise we
          // would never do so for dropped relations, as the checkpointer
          // does not process shared invalidation messages or call
          // AtEOXact_SMgr().
          smgrdestroyall();
          // Indicate checkpoint completion to any waiting backends.
          spinOn(CheckpointerShmem.$m, CheckpointerShmem.$o + 4);
          CheckpointerShmem.ckpt_done = CheckpointerShmem.ckpt_started;
          spinOff(CheckpointerShmem.$m, CheckpointerShmem.$o + 4);
          ConditionVariableBroadcast(CheckpointerShmem.done_cv);
          if (!do_restartpoint) {
            // Note we record the checkpoint start time not end time as
            // last_checkpoint_time.  This is so that time-driven
            // checkpoints happen at a predictable spacing.
            last_checkpoint_time = now;
            if (ckpt_performed) {
              PendingCheckpointerStats.num_performed++;
            }
          } else {
            if (ckpt_performed) {
              // The same as for checkpoint. Please see the
              // corresponding comment.
              last_checkpoint_time = now;
              PendingCheckpointerStats.restartpoints_performed++;
            } else {
              // We were not able to perform the restartpoint
              // (checkpoints throw an ERROR in case of error).  Most
              // likely because we have not received any new checkpoint
              // WAL records since the last restartpoint. Try again in
              // 15 s.
              last_checkpoint_time = now - CheckPointTimeout + 15;
            }
          }
          ckpt_active = false;
          // We may have received an interrupt during the checkpoint and the
          // latch might have been reset (e.g. in CheckpointWriteDelay).
          ProcessCheckpointerInterrupts();
          if (ShutdownXLOGPending !== 0 || ShutdownRequestPending !== 0) {
            break;
          }
        }
        // Disable logical decoding if someone requested it. See comments atop
        // logicalctl.c.
        DisableLogicalDecodingIfNecessary();
        // Check for archive_timeout and switch xlog files if necessary.
        CheckArchiveTimeout();
        // Report pending statistics to the cumulative stats system
        pgstat_report_checkpointer();
        pgstat_report_wal(true);
        // If any checkpoint flags have been set, redo the loop to handle the
        // checkpoint without sleeping.
        if (CheckpointerShmem.ckpt_flags) {
          continue;
        }
        // Sleep until we are signaled or it's time for another checkpoint or
        // xlog file switch.
        now = time(null);
        elapsed_secs = now - last_checkpoint_time | 0;
        if (elapsed_secs >= CheckPointTimeout) {
          continue;
        }
        // no sleep for us ...
        cur_timeout = CheckPointTimeout - elapsed_secs;
        if (XLogArchiveTimeout > 0 && !RecoveryInProgress()) {
          elapsed_secs = now - last_xlog_switch_time | 0;
          if (elapsed_secs >= XLogArchiveTimeout) {
            continue;
          }
          // no sleep for us ...
          cur_timeout = cur_timeout < XLogArchiveTimeout - elapsed_secs ? cur_timeout : XLogArchiveTimeout - elapsed_secs;
        }
        WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, cur_timeout * 1000, WAIT_EVENT_CHECKPOINTER_MAIN);
        // convert to ms
      }
      // From here on, elog(ERROR) should end with exit(1), not send control
      // back to the sigsetjmp block above.
      set_ExitOnAnyError(true);
      if (ShutdownXLOGPending) {
        // Close down the database.
        //
        // Since ShutdownXLOG() creates restartpoint or checkpoint, and
        // updates the statistics, increment the checkpoint request and flush
        // out pending statistic.
        PendingCheckpointerStats.num_requested++;
        ShutdownXLOG(0, 0);
        pgstat_report_checkpointer();
        pgstat_report_wal(true);
        // Tell postmaster that we're done.
        SendPostmasterSignal(PMSIGNAL_XLOG_IS_SHUTDOWN);
        ShutdownXLOGPending = 0;
      }
      // Wait until we're asked to shut down. By separating the writing of the
      // shutdown checkpoint from checkpointer exiting, checkpointer can perform
      // some should-be-as-late-as-possible work like writing out stats.
      for (;;) {
        // Clear any already-pending wakeups
        ResetLatch(MyLatch);
        ProcessCheckpointerInterrupts();
        if (ShutdownRequestPending) {
          break;
        }
        WaitLatch(MyLatch, WL_LATCH_SET | WL_EXIT_ON_PM_DEATH, 0, WAIT_EVENT_CHECKPOINTER_SHUTDOWN);
      }
      // Normal exit from the checkpointer is here
      proc_exit(0); // done
      throw new Error('unreachable');
    } catch ($e) {
      caughtInMain($e);
      $failed = true;
    }
  }
}

/** Process any new interrupts. */
export function ProcessCheckpointerInterrupts(): void {
  if (ProcSignalBarrierPending) {
    ProcessProcSignalBarrier();
  }
  if (ConfigReloadPending) {
    set_ConfigReloadPending(0);
    ProcessConfigFile(PGC_SIGHUP);
    // Checkpointer is the last process to shut down, so we ask it to hold
    // the keys for a range of other tasks required most of which have
    // nothing to do with checkpointing at all.
    //
    // For various reasons, some config values can change dynamically so
    // the primary copy of them is held in shared memory to make sure all
    // backends see the same value.  We make Checkpointer responsible for
    // updating the shared memory copy if the parameter setting changes
    // because of SIGHUP.
    UpdateSharedMemoryConfig();
  }
  // Perform logging of memory contexts of this process
  if (LogMemoryContextPending) {
    ProcessLogMemoryContextInterrupt();
  }
}

/**
 * CheckArchiveTimeout -- check for archive_timeout and switch xlog files
 *
 * This will switch to a new WAL file and force an archive file write if
 * meaningful activity is recorded in the current WAL file. This includes most
 * writes, including just a single checkpoint record, but excludes WAL records
 * that were inserted with the XLOG_MARK_UNIMPORTANT flag being set (like
 * snapshots of running transactions).  Such records, depending on
 * configuration, occur on regular intervals and don't contain important
 * information.  This avoids generating archives with a few unimportant
 * records.
 */
export function CheckArchiveTimeout(): void {
  let now: pg_time_t = 0;
  let last_time: pg_time_t = 0;
  const last_switch_lsn = [0];
  if (XLogArchiveTimeout <= 0 || RecoveryInProgress()) {
    return;
  }
  now = time(null);
  // First we do a quick check using possibly-stale local state.
  if ((now - last_xlog_switch_time | 0) < XLogArchiveTimeout) {
    return;
  }
  // Update local state ... note that last_xlog_switch_time is the last time
  // a switch was performed *or requested*.
  last_time = GetLastSegSwitchData(last_switch_lsn);
  last_xlog_switch_time = last_xlog_switch_time > last_time ? last_xlog_switch_time : last_time;
  // Now we can do the real checks
  if ((now - last_xlog_switch_time | 0) >= XLogArchiveTimeout) {
    // Switch segment only when "important" WAL has been logged since the
    // last segment switch (last_switch_lsn points to end of segment
    // switch occurred in).
    if (GetLastImportantRecPtr() > last_switch_lsn[0]) {
      let switchpoint: XLogRecPtr = 0;
      // mark switch as unimportant, avoids triggering checkpoints
      switchpoint = RequestXLogSwitch(true);
      // If the returned pointer points exactly to a segment boundary,
      // assume nothing happened.
      if (and64(switchpoint, wal_segment_size - 1) !== 0) {
        elog(14, $c, 755, 'CheckArchiveTimeout')?.("write-ahead log switch forced (\"archive_timeout\"=%d)", XLogArchiveTimeout);
      }
    }
    // Update state in any case, so we don't retry constantly when the
    // system is idle.
    last_xlog_switch_time = now;
  }
}

/**
 * Returns true if a fast checkpoint request is pending.  (Note that this does
 * not check the *current* checkpoint's FAST flag, but whether there is one
 * pending behind it.)
 */
export function FastCheckpointRequested(): boolean {
  const cps: CheckpointerShmemStruct = CheckpointerShmem;
  // We don't need to acquire the ckpt_lck in this case because we're only
  // looking at a single flag bit.
  if (cps.ckpt_flags & CHECKPOINT_FAST) {
    return true;
  }
  return false;
}

/**
 * CheckpointWriteDelay -- control rate of checkpoint
 *
 * This function is called after each page write performed by BufferSync().
 * It is responsible for throttling BufferSync()'s write rate to hit
 * checkpoint_completion_target.
 *
 * The checkpoint request flags should be passed in; currently the only one
 * examined is CHECKPOINT_FAST, which disables delays between writes.
 *
 * 'progress' is an estimate of how much of the work has been done, as a
 * fraction between 0.0 meaning none, and 1.0 meaning all done.
 */
let CheckpointWriteDelay$absorb_counter: number = WRITES_PER_ABSORB;

export function CheckpointWriteDelay(flags: number, progress: number): void {
  // Do nothing if checkpoint is being executed by non-checkpointer process
  if (MyBackendType !== B_CHECKPOINTER) {
    return;
  }
  // Perform the usual duties and take a nap, unless we're behind schedule,
  // in which case we just try to catch up as quickly as possible.
  if ((flags & CHECKPOINT_FAST) === 0 && ShutdownXLOGPending === 0 && ShutdownRequestPending === 0 && !FastCheckpointRequested() && IsCheckpointOnSchedule(progress)) {
    if (ConfigReloadPending) {
      set_ConfigReloadPending(0);
      ProcessConfigFile(PGC_SIGHUP);
      // update shmem copies of config variables
      UpdateSharedMemoryConfig();
    }
    AbsorbSyncRequests();
    CheckpointWriteDelay$absorb_counter = WRITES_PER_ABSORB;
    CheckArchiveTimeout();
    // Report interim statistics to the cumulative stats system
    pgstat_report_checkpointer();
    // This sleep used to be connected to bgwriter_delay, typically 200ms.
    // That resulted in more frequent wakeups if not much work to do.
    // Checkpointer and bgwriter are no longer related so take the Big
    // Sleep.
    WaitLatch(MyLatch, WL_LATCH_SET | WL_EXIT_ON_PM_DEATH | WL_TIMEOUT, 100, WAIT_EVENT_CHECKPOINT_WRITE_DELAY);
    ResetLatch(MyLatch);
  } else if (--CheckpointWriteDelay$absorb_counter <= 0) {
    // Absorb pending fsync requests after each WRITES_PER_ABSORB write
    // operations even when we don't sleep, to prevent overflow of the
    // fsync request queue.
    AbsorbSyncRequests();
    CheckpointWriteDelay$absorb_counter = WRITES_PER_ABSORB;
  }
  // Check for barrier events.
  if (ProcSignalBarrierPending) {
    ProcessProcSignalBarrier();
  }
}

/**
 * IsCheckpointOnSchedule -- are we on schedule to finish this checkpoint
 *    (or restartpoint) in time?
 *
 * Compares the current progress against the time/segments elapsed since last
 * checkpoint, and returns true if the progress we've made this far is greater
 * than the elapsed time/segments.
 */
export function IsCheckpointOnSchedule(progress: number): boolean {
  let recptr: XLogRecPtr = 0;
  let elapsed_xlogs: number = 0;
  let elapsed_time: number = 0;
  // Scale progress according to checkpoint_completion_target.
  progress *= CheckPointCompletionTarget;
  // Check against the cached value first. Only do the more expensive
  // calculations once we reach the target previously calculated. Since
  // neither time or WAL insert pointer moves backwards, a freshly
  // calculated value can only be greater than or equal to the cached value.
  if (progress < ckpt_cached_elapsed) {
    return false;
  }
  // Check progress against WAL segments written and CheckPointSegments.
  //
  // We compare the current WAL insert location against the location
  // computed before calling CreateCheckPoint. The code in XLogInsert that
  // actually triggers a checkpoint when CheckPointSegments is exceeded
  // compares against RedoRecPtr, so this is not completely accurate.
  // However, it's good enough for our purposes, we're only calculating an
  // estimate anyway.
  //
  // During recovery, we compare last replayed WAL record's location with
  // the location computed before calling CreateRestartPoint. That maintains
  // the same pacing as we have during checkpoints in normal operation, but
  // we might exceed max_wal_size by a fair amount. That's because there can
  // be a large gap between a checkpoint's redo-pointer and the checkpoint
  // record itself, and we only start the restartpoint after we've seen the
  // checkpoint record. (The gap is typically up to CheckPointSegments *
  // checkpoint_completion_target where checkpoint_completion_target is the
  // value that was in effect when the WAL was generated).
  if (RecoveryInProgress()) {
    recptr = GetXLogReplayRecPtr(null);
  } else {
    recptr = GetInsertRecPtr();
  }
  elapsed_xlogs = (recptr - ckpt_start_recptr) / wal_segment_size / CheckPointSegments;
  if (progress < elapsed_xlogs) {
    ckpt_cached_elapsed = elapsed_xlogs;
    return false;
  }
  const now = new timeval();
  // Check progress against time elapsed and checkpoint_timeout.
  gettimeofday(now, null);
  elapsed_time = (now.tv_sec - ckpt_start_time + now.tv_usec / 1000000) / CheckPointTimeout;
  if (progress < elapsed_time) {
    ckpt_cached_elapsed = elapsed_time;
    return false;
  }
  // It looks like we're on schedule.
  return true;
}

// signal handler routines

/** SIGINT: set flag to trigger writing of shutdown checkpoint */
export function ReqShutdownXLOG(postgres_signal_arg: number, pg_siginfo: pg_signal_info): void {
  ShutdownXLOGPending = 1;
  SetLatch(MyLatch);
}

// communication with backends

/**
 * CheckpointerShmemRequest
 *   Register shared memory space needed for checkpointer
 */
export function CheckpointerShmemRequest(arg: any): void {
  let size: number = 0;
  // The size of the requests[] array is arbitrarily set equal to NBuffers.
  // But there is a cap of MAX_CHECKPOINT_REQUESTS to prevent accumulating
  // too many checkpoint requests in the ring buffer.
  size = 64 /* requests */;
  size = add_size(size, mul_size(NBuffers < 10000000 ? NBuffers : 10000000, CheckpointerRequest.$size));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Checkpointer Data"), size: signed64(size), ptr: viewRef(globalRef(() => CheckpointerShmem, (v) => { CheckpointerShmem = v; }, "ptr"), CheckpointerShmemStruct) }));
}

/**
 * CheckpointerShmemInit
 *   Initialize checkpointer-related shared memory
 */
export function CheckpointerShmemInit(arg: any): void {
  SpinLockInit(refAt(CheckpointerShmem, 4, "i32"));
  CheckpointerShmem.max_requests = NBuffers < 10000000 ? NBuffers : 10000000;
  CheckpointerShmem.head = CheckpointerShmem.tail = 0;
  ConditionVariableInit(CheckpointerShmem.start_cv);
  ConditionVariableInit(CheckpointerShmem.done_cv);
}

/**
 * ExecCheckpoint
 *   Primary entry point for manual CHECKPOINT commands
 *
 * This is mainly a wrapper for RequestCheckpoint().
 */
export function ExecCheckpoint(pstate: ParseState, stmt: CheckPointStmt): void {
  let fast: boolean = true;
  let unlogged: boolean = false;
  {
    let opt: DefElem = null;
    let opt__outerloop: DefElem = intPtr(1);
    for (; opt__outerloop; opt__outerloop = null) {
      for (let opt__state = { l: stmt.options, i: 0 } as ForEachState; opt__state.l !== null && opt__state.i < opt__state.l.length && (opt = ListCell.at(opt__state.l.elements, opt__state.i).ptr_value, true); opt__state.i++) {
        if (strcmp(opt.defname, $("mode")) === 0) {
          const mode: Ptr = defGetString(opt);
          if (strcmp(mode, $("spread")) === 0) {
            fast = false;
          } else if (strcmp(mode, $("fast")) !== 0) {
            throw ereport(21, $c, 1020, 'ExecCheckpoint')(errcode(16801924), errmsg("unrecognized value for %s option \"%s\": \"%s\"", "CHECKPOINT", "mode", mode), parser_errposition(pstate, opt.location));
          }
        } else if (strcmp(opt.defname, $("flush_unlogged")) === 0) {
          unlogged = defGetBoolean(opt);
        } else {
          throw ereport(21, $c, 1029, 'ExecCheckpoint')(errcode(16801924), errmsg("unrecognized %s option \"%s\"", "CHECKPOINT", opt.defname), parser_errposition(pstate, opt.location));
        }
      }
    }
  }
  if (!has_privs_of_role(GetUserId(), ROLE_PG_CHECKPOINT)) {
    throw ereport(21, $c, 1037, 'ExecCheckpoint')(errcode(16797828), errmsg("permission denied to execute %s command", "CHECKPOINT"), errdetail("Only roles with privileges of the \"%s\" role may execute this command.", "pg_checkpoint"));
  }
  // translator: %s is name of an SQL command (e.g., CHECKPOINT)
  RequestCheckpoint(CHECKPOINT_WAIT | (fast ? CHECKPOINT_FAST : 0) | (unlogged ? CHECKPOINT_FLUSH_UNLOGGED : 0) | (RecoveryInProgress() ? 0 : CHECKPOINT_FORCE));
}

/**
 * RequestCheckpoint
 *   Called in backend processes to request a checkpoint
 *
 * flags is a bitwise OR of the following:
 * CHECKPOINT_IS_SHUTDOWN: checkpoint is for database shutdown.
 * CHECKPOINT_END_OF_RECOVERY: checkpoint is for end of WAL recovery.
 * CHECKPOINT_FAST: finish the checkpoint ASAP,
 *   ignoring checkpoint_completion_target parameter.
 * CHECKPOINT_FORCE: force a checkpoint even if no XLOG activity has occurred
 *   since the last one (implied by CHECKPOINT_IS_SHUTDOWN or
 *   CHECKPOINT_END_OF_RECOVERY, and the CHECKPOINT command).
 * CHECKPOINT_WAIT: wait for completion before returning (otherwise,
 *   just signal checkpointer to do it, and return).
 * CHECKPOINT_CAUSE_XLOG: checkpoint is requested due to xlog filling.
 *   (This affects logging, and in particular enables CheckPointWarning.)
 */
export function RequestCheckpoint(flags: number): void {
  let ntries: number = 0;
  let old_failed: number = 0;
  let old_started: number = 0;
  // If in a standalone backend, just do it ourselves.
  if (!IsPostmasterEnvironment) {
    // There's no point in doing slow checkpoints in a standalone backend,
    // because there's no other backends the checkpoint could disrupt.
    CreateCheckPoint(flags | CHECKPOINT_FAST);
    // Free all smgr objects, as CheckpointerMain() normally would.
    smgrdestroyall();
    return;
  }
  // Atomically set the request flags, and take a snapshot of the counters.
  // When we see ckpt_started > old_started, we know the flags we set here
  // have been seen by checkpointer.
  //
  // Note that we OR the flags with any existing flags, to avoid overriding
  // a "stronger" request by another backend.  The flag senses must be
  // chosen to make this work!
  spinOn(CheckpointerShmem.$m, CheckpointerShmem.$o + 4);
  old_failed = CheckpointerShmem.ckpt_failed;
  old_started = CheckpointerShmem.ckpt_started;
  CheckpointerShmem.ckpt_flags |= flags | CHECKPOINT_REQUESTED;
  spinOff(CheckpointerShmem.$m, CheckpointerShmem.$o + 4);
  // Set checkpointer's latch to request checkpoint.  It's possible that the
  // checkpointer hasn't started yet, so we will retry a few times if
  // needed.  (Actually, more than a few times, since on slow or overloaded
  // buildfarm machines, it's been observed that the checkpointer can take
  // several seconds to start.)  However, if not told to wait for the
  // checkpoint to occur, we consider failure to set the latch to be
  // nonfatal and merely LOG it.  The checkpointer should see the request
  // when it does start, with or without the SetLatch().
  // max wait 60.0 sec
  for (ntries = 0; ; ntries++) {
    const procglobal: PROC_HDR = ProcGlobal;
    const checkpointerProc: ProcNumber = procglobal.checkpointerProc;
    if (checkpointerProc === -1) {
      if (ntries >= MAX_SIGNAL_TRIES || (flags & CHECKPOINT_WAIT) === 0) {
        elog(flags & 0x20 ? 21 : 15, $c, 1129, 'RequestCheckpoint')?.("could not notify checkpoint: checkpointer is not running");
        break;
      }
    } else {
      SetLatch(PGPROC.at(ProcGlobal.allProcs, checkpointerProc).procLatch);
      // notified successfully
      break;
    }
    CHECK_FOR_INTERRUPTS();
    pg_usleep(100000); // wait 0.1 sec, then retry
  }
  // If requested, wait for completion.  We detect completion according to
  // the algorithm given above.
  if (flags & CHECKPOINT_WAIT) {
    let new_started: number = 0;
    let new_failed: number = 0;
    // Wait for a new checkpoint to start.
    ConditionVariablePrepareToSleep(CheckpointerShmem.start_cv);
    for (;;) {
      spinOn(CheckpointerShmem.$m, CheckpointerShmem.$o + 4);
      new_started = CheckpointerShmem.ckpt_started;
      spinOff(CheckpointerShmem.$m, CheckpointerShmem.$o + 4);
      if (new_started !== old_started) {
        break;
      }
      ConditionVariableSleep(CheckpointerShmem.start_cv, WAIT_EVENT_CHECKPOINT_START);
    }
    ConditionVariableCancelSleep();
    // We are waiting for ckpt_done >= new_started, in a modulo sense.
    ConditionVariablePrepareToSleep(CheckpointerShmem.done_cv);
    for (;;) {
      let new_done: number = 0;
      spinOn(CheckpointerShmem.$m, CheckpointerShmem.$o + 4);
      new_done = CheckpointerShmem.ckpt_done;
      new_failed = CheckpointerShmem.ckpt_failed;
      spinOff(CheckpointerShmem.$m, CheckpointerShmem.$o + 4);
      if (new_done - new_started >= 0) {
        break;
      }
      ConditionVariableSleep(CheckpointerShmem.done_cv, WAIT_EVENT_CHECKPOINT_DONE);
    }
    ConditionVariableCancelSleep();
    if (new_failed !== old_failed) {
      throw ereport(21, $c, 1192, 'RequestCheckpoint')(errmsg("checkpoint request failed"), errhint("Consult recent messages in the server log for details."));
    }
  }
}

/**
 * ForwardSyncRequest
 *   Forward a file-fsync request from a backend to the checkpointer
 *
 * Whenever a backend is compelled to write directly to a relation
 * (which should be seldom, if the background writer is getting its job done),
 * the backend calls this routine to pass over knowledge that the relation
 * is dirty and must be fsync'd before next checkpoint.  We also use this
 * opportunity to count such writes for statistical purposes.
 *
 * To avoid holding the lock for longer than necessary, we normally write
 * to the requests[] queue without checking for duplicates.  The checkpointer
 * will have to eliminate dups internally anyway.  However, if we discover
 * that the queue is full, we make a pass over the entire queue to compact
 * it.  This is somewhat expensive, but the alternative is for the backend
 * to perform its own fsync, which is far more expensive in practice.  It
 * is theoretically possible a backend fsync might still be necessary, if
 * the queue is full and contains no duplicate entries.  In that case, we
 * let the backend know by returning false.
 */
export function ForwardSyncRequest(ftag: FileTag, type: SyncRequestType): boolean {
  let request: CheckpointerRequest = null;
  let too_full: boolean = false;
  let insert_pos: number = 0;
  if (!IsUnderPostmaster) {
    return false; // probably shouldn't even get here
  }
  if (MyBackendType === B_CHECKPOINTER) {
    throw elog(21, $c, 1229, 'ForwardSyncRequest')("ForwardSyncRequest must not be called in checkpointer");
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 17).lock, LW_EXCLUSIVE);
  // If the checkpointer isn't running or the request queue is full, the
  // backend will have to perform its own fsync request.  But before forcing
  // that to happen, we can try to compact the request queue.
  if (CheckpointerShmem.checkpointer_pid === 0 || CheckpointerShmem.num_requests >= CheckpointerShmem.max_requests && !CompactCheckpointerRequestQueue()) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 17).lock);
    return false;
  }
  // OK, insert request
  insert_pos = CheckpointerShmem.tail;
  request = CheckpointerRequest.at(CheckpointerShmem.requests, insert_pos);
  setPlain(request.ftag, ftag, 24);
  request.type = type;
  CheckpointerShmem.tail = (CheckpointerShmem.tail + 1) % CheckpointerShmem.max_requests;
  CheckpointerShmem.num_requests++;
  // If queue is more than half full, nudge the checkpointer to empty it
  too_full = CheckpointerShmem.num_requests >= Math.trunc(CheckpointerShmem.max_requests / 2);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 17).lock);
  // ... but not till after we release the lock
  if (too_full) {
    const procglobal: PROC_HDR = ProcGlobal;
    const checkpointerProc: ProcNumber = procglobal.checkpointerProc;
    if (checkpointerProc !== -1) {
      SetLatch(PGPROC.at(ProcGlobal.allProcs, checkpointerProc).procLatch);
    }
  }
  return true;
}

/**
 * CompactCheckpointerRequestQueue
 *   Remove duplicates from the request queue to avoid backend fsyncs.
 *   Returns "true" if any entries were removed.
 *
 * Although a full fsync request queue is not common, it can lead to severe
 * performance problems when it does happen.  So far, this situation has
 * only been observed to occur when the system is under heavy write load,
 * and especially during the "sync" phase of a checkpoint.  Without this
 * logic, each backend begins doing an fsync for every block written, which
 * gets very expensive and can slow down the whole system.
 *
 * Trying to do this every time the queue is full could lose if there
 * aren't any removable entries.  But that should be vanishingly rare in
 * practice: there's one queue entry per shared buffer.
 */
export function CompactCheckpointerRequestQueue(): boolean {
  let n: number = 0;
  let num_skipped: number = 0;
  let head: number = 0;
  let max_requests: number = 0;
  let num_requests: number = 0;
  let read_idx: number = 0;
  let write_idx: number = 0;
  let htab: HTAB = null;
  let skip_slot: Arr<boolean> = null;
  // must hold CheckpointerCommLock in exclusive mode
  // Avoid memory allocations in a critical section.
  if (CritSectionCount > 0) {
    return false;
  }
  max_requests = CheckpointerShmem.max_requests;
  num_requests = CheckpointerShmem.num_requests;
  // Initialize skip_slot array
  skip_slot = newArray(max_requests, false);
  head = CheckpointerShmem.head;
  const ctl = new HASHCTL();
  // Initialize temporary hash table
  ctl.keysize = CheckpointerRequest.$size;
  ctl.entrysize = CheckpointerSlotMapping.$size, ctl.$entry = CheckpointerSlotMapping;
  ctl.hcxt = CurrentMemoryContext;
  htab = hash_create($("CompactCheckpointerRequestQueue"), BigInt(CheckpointerShmem.num_requests), ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  // The basic idea here is that a request can be skipped if it's followed
  // by a later, identical request.  It might seem more sensible to work
  // backwards from the end of the queue and check whether a request is
  // *preceded* by an earlier, identical request, in the hopes of doing less
  // copying.  But that might change the semantics, if there's an
  // intervening SYNC_FORGET_REQUEST or SYNC_FILTER_REQUEST, so we do it
  // this way.  It would be possible to be even smarter if we made the code
  // below understand the specific semantics of such requests (it could blow
  // away preceding entries that would end up being canceled anyhow), but
  // it's not clear that the extra complexity would buy us anything.
  read_idx = head;
  for (n = 0; n < num_requests; n++) {
    let request: CheckpointerRequest = null;
    let slotmap: CheckpointerSlotMapping = null;
    const found = [false];
    // We use the request struct directly as a hashtable key.  This
    // assumes that any padding bytes in the structs are consistently the
    // same, which should be okay because we zeroed them in
    // CheckpointerShmemInit.  Note also that RelFileLocator had better
    // contain no pad bytes.
    request = CheckpointerRequest.at(CheckpointerShmem.requests, read_idx);
    slotmap = hash_search(htab, request, HASH_ENTER, found);
    if (found[0]) {
      // Duplicate, so mark the previous occurrence as skippable
      skip_slot[slotmap.ring_idx] = true;
      num_skipped++;
    }
    // Remember slot containing latest occurrence of this request value
    slotmap.ring_idx = read_idx;
    // Move to the next request in the ring buffer
    read_idx = (read_idx + 1) % max_requests;
  }
  // Done with the hash table.
  hash_destroy(htab);
  // If no duplicates, we're out of luck.
  if (num_skipped === 0) {
    pfree(typed(skip_slot, "bool"));
    return false;
  }
  // We found some duplicates; remove them.
  read_idx = write_idx = head;
  for (n = 0; n < num_requests; n++) {
    // If this slot is NOT skipped, keep it
    if (!skip_slot[read_idx]) {
      // If the read and write positions are different, copy the request
      if (write_idx !== read_idx) {
        setPlain(CheckpointerRequest.at(CheckpointerShmem.requests, write_idx), CheckpointerRequest.at(CheckpointerShmem.requests, read_idx), 32);
      }
      // Advance the write position
      write_idx = (write_idx + 1) % max_requests;
    }
    read_idx = (read_idx + 1) % max_requests;
  }
  // Update ring buffer state: head remains the same, tail moves, count
  // decreases
  CheckpointerShmem.tail = write_idx;
  CheckpointerShmem.num_requests -= num_skipped;
  ereport(14, $c, 1412, 'CompactCheckpointerRequestQueue')?.(errmsg_internal("compacted fsync request queue from %d entries to %d entries", num_requests, CheckpointerShmem.num_requests));
  // Cleanup.
  pfree(typed(skip_slot, "bool"));
  return true;
}

/**
 * AbsorbSyncRequests
 *   Retrieve queued sync requests and pass them to sync mechanism.
 *
 * This is exported because it must be called during CreateCheckPoint;
 * we have to be sure we have accepted all pending requests just before
 * we start fsync'ing.  Since CreateCheckPoint sometimes runs in
 * non-checkpointer processes, do nothing if not checkpointer.
 */
export function AbsorbSyncRequests(): void {
  let requests: CheckpointerRequest = null;
  let request: CheckpointerRequest = null;
  let n: number = 0;
  let i: number = 0;
  let loop: boolean = false;
  if (MyBackendType !== B_CHECKPOINTER) {
    return;
  }
  do {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 17).lock, LW_EXCLUSIVE);
    // ---
    // We try to avoid holding the lock for a long time by:
    // 1. Copying the request array and processing the requests after
    //    releasing the lock;
    // 2. Processing not the whole queue, but only batches of
    //    CKPT_REQ_BATCH_SIZE at once.
    //
    // Once we have cleared the requests from shared memory, we must
    // PANIC if we then fail to absorb them (e.g., because our hashtable
    // runs out of memory).  This is because the system cannot run safely
    // if we are unable to fsync what we have been told to fsync.
    // Fortunately, the hashtable is so small that the problem is quite
    // unlikely to arise in practice.
    //
    // Note: The maximum possible size of a ring buffer is
    // MAX_CHECKPOINT_REQUESTS entries, which fit into a maximum palloc
    // allocation size of 1Gb.  Our maximum batch size,
    // CKPT_REQ_BATCH_SIZE, is even smaller.
    n = CheckpointerShmem.num_requests < 10000 ? CheckpointerShmem.num_requests : 10000;
    if (n > 0) {
      if (requests === null) {
        requests = CheckpointerRequest.palloc(n * CheckpointerRequest.$size);
      }
      for (i = 0; i < n; i++) {
        setPlain(CheckpointerRequest.at(requests, i), CheckpointerRequest.at(CheckpointerShmem.requests, CheckpointerShmem.head), 32);
        CheckpointerShmem.head = (CheckpointerShmem.head + 1) % CheckpointerShmem.max_requests;
      }
      CheckpointerShmem.num_requests -= n;
    }
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    // Are there any requests in the queue? If so, keep going.
    loop = CheckpointerShmem.num_requests !== 0;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 17).lock);
    for (request = requests; n > 0; request = CheckpointerRequest.at(request, 1), n--) {
      RememberSyncRequest(request.ftag, request.type);
    }
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
  } while (loop);
  if (requests) {
    pfree(requests);
  }
}

/** Update any shared memory configurations based on config parameters */
export function UpdateSharedMemoryConfig(): void {
  // update global shmem state for sync rep
  SyncRepUpdateSyncStandbysDefined();
  // If full_page_writes has been changed by SIGHUP, we update it in shared
  // memory and write an XLOG_FPW_CHANGE record.
  UpdateFullPageWrites();
  elog(13, $c, 1513, 'UpdateSharedMemoryConfig')?.("checkpointer updated shared memory configuration values");
}

/**
 * FirstCallSinceLastCheckpoint allows a process to take an action once
 * per checkpoint cycle by asynchronously checking for checkpoint completion.
 */
let FirstCallSinceLastCheckpoint$ckpt_done: number = 0;

export function FirstCallSinceLastCheckpoint(): boolean {
  let new_done: number = 0;
  let FirstCall: boolean = false;
  spinOn(CheckpointerShmem.$m, CheckpointerShmem.$o + 4);
  new_done = CheckpointerShmem.ckpt_done;
  spinOff(CheckpointerShmem.$m, CheckpointerShmem.$o + 4);
  if (new_done !== FirstCallSinceLastCheckpoint$ckpt_done) {
    FirstCall = true;
  }
  FirstCallSinceLastCheckpoint$ckpt_done = new_done;
  return FirstCall;
}

/** Wake up the checkpointer process. */
export function WakeupCheckpointer(): void {
  const procglobal: PROC_HDR = ProcGlobal;
  const checkpointerProc: ProcNumber = procglobal.checkpointerProc;
  if (checkpointerProc !== -1) {
    SetLatch(PGPROC.at(ProcGlobal.allProcs, checkpointerProc).procLatch);
  }
}

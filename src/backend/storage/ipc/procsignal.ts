// procsignal.c
//   Routines for interprocess signaling
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/storage/ipc/procsignal.c
import { HandleParallelMessageInterrupt } from '../../access/transam/parallel.ts';
import { HandleNotifyInterrupt } from '../../commands/async.ts';
import { HandleRepackMessageInterrupt } from '../../commands/repack.ts';
import { HandleParallelApplyMessageInterrupt } from '../../replication/logical/applyparallelworker.ts';
import { ProcessBarrierUpdateXLogLogicalInfo } from '../../replication/logical/logicalctl.ts';
import { HandleSlotSyncMessageInterrupt } from '../../replication/logical/slotsync.ts';
import { HandleWalSndInitStopping } from '../../replication/walsender.ts';
import { on_shmem_exit } from './ipc.ts';
import { SetLatch } from './latch.ts';
import { ShmemRequestStructWithOpts } from './shmem.ts';
import { HandleCatchupInterrupt } from './sinval.ts';
import { ConditionVariableBroadcast, ConditionVariableCancelSleep, ConditionVariableInit, ConditionVariableTimedSleep } from '../lmgr/condition_variable.ts';
import { ProcessBarrierSmgrRelease } from '../smgr/smgr.ts';
import { HandleRecoveryConflictInterrupt } from '../../tcop/postgres.ts';
import { errmsg, errmsg_internal } from '../../utils/error/elog.ts';
import { MaxBackends, MyLatch, MyProcNumber, MyProcPid, ProcSignalBarrierPending, set_InterruptPending, set_ProcSignalBarrierPending } from '../../utils/init/globals.ts';
import { HandleLogMemoryContextInterrupt, add_size, mul_size } from '../../utils/mmgr/mcxt.ts';
import { PG_UINT64_MAX } from '../../../include/c.ts';
import { pg_atomic_uint32, pg_atomic_uint64 } from '../../../include/port/atomics.ts';
import { pg_rightmost_one_pos32 } from '../../../include/port/pg_bitutils.inline.ts';
import { ConditionVariable } from '../../../include/storage/condition_variable.ts';
import { PROCSIGNAL_BARRIER_SMGRRELEASE, PROCSIGNAL_BARRIER_UPDATE_XLOG_LOGICAL_INFO, PROCSIG_BARRIER, PROCSIG_CATCHUP_INTERRUPT, PROCSIG_LOG_MEMORY_CONTEXT, PROCSIG_NOTIFY_INTERRUPT, PROCSIG_PARALLEL_APPLY_MESSAGE, PROCSIG_PARALLEL_MESSAGE, PROCSIG_RECOVERY_CONFLICT, PROCSIG_REPACK_MESSAGE, PROCSIG_SLOTSYNC_MESSAGE, PROCSIG_WALSND_INIT_STOPPING } from '../../../include/storage/procsignal.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { ESRCH, SIGINT, SIGUSR1 } from '../../../include/system.ts';
import { WAIT_EVENT_PROC_SIGNAL_BARRIER } from '../../../include/utils/wait_event_types.ts';
import { pg_atomic_add_fetch_u64, pg_atomic_exchange_u32, pg_atomic_fetch_or_u32, pg_atomic_init_u32, pg_atomic_init_u64, pg_atomic_read_u32, pg_atomic_read_u64, pg_atomic_write_membarrier_u32, pg_atomic_write_u32, pg_atomic_write_u64 } from '../../../runtime/atomics.ts';
import { $, Arr, Datum, Mem, Ptr, allocator, arrIn, asView, bare, fillAs, globalRef, memcpy, refAt, reserve, reserved, setArr, signed64, sizeof, struct, viewRef } from '../../../runtime/c.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../../runtime/error.ts';
import { set_errno, timingsafe_bcmp } from '../../../runtime/libc.ts';
import { SpinLockInit, kill, pg_memory_barrier, spinOff, spinOn } from '../../../runtime/process.ts';
import type { pg_signal_info } from '../../../include/c.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';
import type { ProcSignalBarrierType, ProcSignalReason } from '../../../include/storage/procsignal.ts';
import type { slock_t } from '../../../include/storage/s_lock.ts';

/**
 * The SIGUSR1 signal is multiplexed to support signaling multiple event
 * types. The specific reason is communicated via flags in shared memory.
 * We keep a boolean flag for each possible "reason", so that different
 * reasons can be signaled to a process concurrently.  (However, if the same
 * reason is signaled more than once nearly simultaneously, the process may
 * observe it only once.)
 *
 * Each process that wants to receive signals registers its process ID
 * in the ProcSignalSlots array. The array is indexed by ProcNumber to make
 * slot allocation simple, and to avoid having to search the array when you
 * know the ProcNumber of the process you're signaling.  (We do support
 * signaling without ProcNumber, but it's a bit less efficient.)
 *
 * The fields in each slot are protected by a spinlock, pss_mutex. pss_pid can
 * also be read without holding the spinlock, as a quick preliminary check
 * when searching for a particular PID in the array.
 *
 * pss_signalFlags are intended to be set in cases where we don't need to
 * keep track of whether or not the target process has handled the signal,
 * but sometimes we need confirmation, as when making a global state change
 * that cannot be considered complete until all backends have taken notice
 * of it. For such use cases, we set a bit in pss_barrierCheckMask and then
 * increment the current "barrier generation"; when the new barrier generation
 * (or greater) appears in the pss_barrierGeneration flag of every process,
 * we know that the message has been received everywhere.
 */
export class ProcSignalSlot extends bare(pg_atomic_uint32) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** 0 means no cancellation is possible */
  get pss_cancel_key_len(): number { return this.$m.getI32(this.$o + 4); }
  set pss_cancel_key_len(v: number) { this.$m.setI32(this.$o + 4, v); }
  pss_cancel_key$at(i: number): number { return this.$m.getU8(this.$o + 8 + i); }
  pss_cancel_key$put(i: number, v: number): number { this.$m.setU8(this.$o + 8 + i, v); return v; }
  get pss_cancel_key(): Ptr { return new Ptr(this.$m, this.$o + 8); }
  set pss_cancel_key(v: Ptr) { setArr(this.pss_cancel_key, v, 32); }
  pss_signalFlags$at(i: number): number { return this.$m.getI32(this.$o + 40 + i * 4); }
  pss_signalFlags$put(i: number, v: number): number { this.$m.setI32(this.$o + 40 + i * 4, v); return v; }
  get pss_signalFlags(): Arr<number> { return arrIn(this.$m, this.$o + 40, "i32", 10) as any; }
  set pss_signalFlags(v: Arr<number>) { setArr(this.pss_signalFlags, v, 10); }
  /** protects the above fields */
  get pss_mutex(): slock_t { return this.$m.getI32(this.$o + 80); }
  set pss_mutex(v: slock_t) { this.$m.setI32(this.$o + 80, v); }
  get pss_barrierGeneration(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 88); }
  set pss_barrierGeneration(v: pg_atomic_uint64) { this.pss_barrierGeneration.$set(v); }
  get pss_barrierCheckMask(): pg_atomic_uint32 { return new pg_atomic_uint32(this.$m, this.$o + 96); }
  set pss_barrierCheckMask(v: pg_atomic_uint32) { this.pss_barrierCheckMask.$set(v); }
  get pss_barrierCV(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 100); }
  set pss_barrierCV(v: ConditionVariable) { this.pss_barrierCV.$set(v); }
  static of(p: any): ProcSignalSlot { return p === null || p.constructor === ProcSignalSlot ? p : p.$m !== undefined ? new ProcSignalSlot(p.$m, p.$o) : asView(ProcSignalSlot, p); }
  static at(p: Ptr, i: number): ProcSignalSlot { return new ProcSignalSlot(p.$m, p.$o + i * 112); }
  static from(p: Ptr, n: number): ProcSignalSlot { return new ProcSignalSlot(p.$m, p.$o + n); }
  static alloc(n: number = 112): ProcSignalSlot { const o = reserve(n); return new ProcSignalSlot(reserved, o); }
  static palloc(n: number = 112): ProcSignalSlot { const o = allocator.take(allocator.current(), n); return new ProcSignalSlot(reserved, o); }
  static $size = 112;
}

/**
 * Information that is global to the entire ProcSignal system can be stored
 * here.
 *
 * psh_barrierGeneration is the highest barrier generation in existence.
 */
export class ProcSignalHeader extends bare(pg_atomic_uint64) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get psh_slot(): ProcSignalSlot { return new ProcSignalSlot(this.$m, this.$o + 8); }
  set psh_slot(v: ProcSignalSlot) { setArr(this.psh_slot, v, -1); }
  static of(p: any): ProcSignalHeader { return p === null || p.constructor === ProcSignalHeader ? p : p.$m !== undefined ? new ProcSignalHeader(p.$m, p.$o) : asView(ProcSignalHeader, p); }
  static at(p: Ptr, i: number): ProcSignalHeader { return new ProcSignalHeader(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): ProcSignalHeader { return new ProcSignalHeader(p.$m, p.$o + n); }
  static alloc(n: number = 8): ProcSignalHeader { const o = reserve(n); return new ProcSignalHeader(reserved, o); }
  static palloc(n: number = 8): ProcSignalHeader { const o = allocator.take(allocator.current(), n); return new ProcSignalHeader(reserved, o); }
  static $size = 8;
}

/** For error reports. */
const $c = 'procsignal.c';

// The SIGUSR1 signal is multiplexed to support signaling multiple event
// types. The specific reason is communicated via flags in shared memory.
// We keep a boolean flag for each possible "reason", so that different
// reasons can be signaled to a process concurrently.  (However, if the same
// reason is signaled more than once nearly simultaneously, the process may
// observe it only once.)
//
// Each process that wants to receive signals registers its process ID
// in the ProcSignalSlots array. The array is indexed by ProcNumber to make
// slot allocation simple, and to avoid having to search the array when you
// know the ProcNumber of the process you're signaling.  (We do support
// signaling without ProcNumber, but it's a bit less efficient.)
//
// The fields in each slot are protected by a spinlock, pss_mutex. pss_pid can
// also be read without holding the spinlock, as a quick preliminary check
// when searching for a particular PID in the array.
//
// pss_signalFlags are intended to be set in cases where we don't need to
// keep track of whether or not the target process has handled the signal,
// but sometimes we need confirmation, as when making a global state change
// that cannot be considered complete until all backends have taken notice
// of it. For such use cases, we set a bit in pss_barrierCheckMask and then
// increment the current "barrier generation"; when the new barrier generation
// (or greater) appears in the pss_barrierGeneration flag of every process,
// we know that the message has been received everywhere.
// 0 means no cancellation is possible
// protects the above fields
// Barrier-related fields (not protected by pss_mutex)
// Information that is global to the entire ProcSignal system can be stored
// here.
//
// psh_barrierGeneration is the highest barrier generation in existence.
// We reserve a slot for each possible ProcNumber, plus one for each
// possible auxiliary process type.  (This scheme assumes there is not
// more than one of any auxiliary process type at a time, except for
// IO workers.)
// Check whether the relevant type bit is set in the flags.
// Clear the relevant type bit from the flags.
export const ProcSignalShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: ProcSignalShmemRequest, init_fn: ProcSignalShmemInit });

export let ProcSignal: ProcSignalHeader = null;
export function set_ProcSignal(v: ProcSignalHeader): ProcSignalHeader { return (ProcSignal = v); }

export let MyProcSignalSlot: ProcSignalSlot = null;
export function set_MyProcSignalSlot(v: ProcSignalSlot): ProcSignalSlot { return (MyProcSignalSlot = v); }

/**
 * ProcSignalShmemRequest
 *   Register ProcSignal's shared memory needs at postmaster startup
 */
export function ProcSignalShmemRequest(arg: any): void {
  let size: number = 0;
  size = mul_size(MaxBackends + 38, sizeof(ProcSignalSlot));
  size = add_size(size, 8 /* psh_slot */);
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("ProcSignal"), size: signed64(size), ptr: viewRef(globalRef(() => ProcSignal, (v) => { ProcSignal = v; }, "ptr"), ProcSignalHeader) }));
}

export function ProcSignalShmemInit(arg: any): void {
  pg_atomic_init_u64(ProcSignal, 0n);
  for (let i: number = 0; i < MaxBackends + 38; ++i) {
    const slot: ProcSignalSlot = ProcSignalSlot.at(ProcSignal.psh_slot, i);
    SpinLockInit(refAt(slot, 80, "i32"));
    pg_atomic_init_u32(slot, 0);
    slot.pss_cancel_key_len = 0;
    fillAs(slot.pss_signalFlags, "i32", 0, 40);
    pg_atomic_init_u64(slot.pss_barrierGeneration, 18446744073709551615n);
    pg_atomic_init_u32(slot.pss_barrierCheckMask, 0);
    ConditionVariableInit(slot.pss_barrierCV);
  }
}

/**
 * ProcSignalInit
 *   Register the current process in the ProcSignal array
 */
export function ProcSignalInit(cancel_key: Ptr, cancel_key_len: number): void {
  let slot: ProcSignalSlot = null;
  let barrier_generation: bigint = 0n;
  let old_pss_pid: number = 0;
  if (MyProcNumber < 0) {
    throw elog(21, $c, 177, 'ProcSignalInit')("MyProcNumber not set");
  }
  if (MyProcNumber >= MaxBackends + 38) {
    throw elog(21, $c, 179, 'ProcSignalInit')("unexpected MyProcNumber %d in ProcSignalInit (max %d)", MyProcNumber, MaxBackends + 38);
  }
  slot = ProcSignalSlot.at(ProcSignal.psh_slot, MyProcNumber);
  spinOn(slot.$m, slot.$o + 80);
  // Value used for sanity check below
  old_pss_pid = pg_atomic_read_u32(slot);
  // Clear out any leftover signal reasons
  fillAs(slot.pss_signalFlags, "i32", 0, 40);
  // Publish the PID before reading the global barrier generation to ensure
  // that EmitProcSignalBarrier() doesn't skip us while we are grabbing an
  // older generation. We need a memory barrier here to make sure that the
  // update of pss_pid is ordered before the subsequent load of
  // psh_barrierGeneration.
  pg_atomic_write_membarrier_u32(slot, MyProcPid >>> 0);
  // Initialize barrier state. Since we're a brand-new process, there
  // shouldn't be any leftover backend-private state that needs to be
  // updated. Therefore, we can broadcast the latest barrier generation and
  // disregard any previously-set check bits.
  //
  // NB: This only works if this initialization happens early enough in the
  // startup sequence that we haven't yet cached any state that might need
  // to be invalidated. That's also why we have a memory barrier here, to be
  // sure that any later reads of memory happen strictly after this.
  pg_atomic_write_u32(slot.pss_barrierCheckMask, 0);
  barrier_generation = pg_atomic_read_u64(ProcSignal);
  pg_atomic_write_u64(slot.pss_barrierGeneration, barrier_generation);
  if (cancel_key_len > 0) {
    memcpy(slot.pss_cancel_key, cancel_key, cancel_key_len);
  }
  slot.pss_cancel_key_len = cancel_key_len;
  spinOff(slot.$m, slot.$o + 80);
  // Spinlock is released, do the check
  if (old_pss_pid !== 0) {
    elog(15, $c, 223, 'ProcSignalInit')?.("process %d taking over ProcSignal slot %d, but it's not empty", MyProcPid, MyProcNumber);
  }
  // Remember slot location for CheckProcSignal
  MyProcSignalSlot = slot;
  // Set up to release the slot on process exit
  on_shmem_exit(CleanupProcSignalState, 0);
}

/**
 * CleanupProcSignalState
 *   Remove current process from ProcSignal mechanism
 *
 * This function is called via on_shmem_exit() during backend shutdown.
 */
export function CleanupProcSignalState(status: number, arg: Datum): void {
  let old_pid: number = 0;
  const slot: ProcSignalSlot = MyProcSignalSlot;
  // Clear MyProcSignalSlot, so that a SIGUSR1 received after this point
  // won't try to access it after it's no longer ours (and perhaps even
  // after we've unmapped the shared memory segment).
  MyProcSignalSlot = null;
  // sanity check
  spinOn(slot.$m, slot.$o + 80);
  old_pid = pg_atomic_read_u32(slot) | 0;
  if (old_pid !== MyProcPid) {
    // don't ERROR here. We're exiting anyway, and don't want to get into
    // infinite loop trying to exit
    spinOff(slot.$m, slot.$o + 80);
    elog(15, $c, 263, 'CleanupProcSignalState')?.("process %d releasing ProcSignal slot %d, but it contains %d", MyProcPid, (slot.$o - ProcSignal.psh_slot.$o) / 112 | 0, old_pid);
    return; // XXX better to zero the slot anyway?
  }
  // Mark the slot as unused
  pg_atomic_write_u32(slot, 0);
  slot.pss_cancel_key_len = 0;
  // Make this slot look like it's absorbed all possible barriers, so that
  // no barrier waits block on it.
  pg_atomic_write_u64(slot.pss_barrierGeneration, 18446744073709551615n);
  spinOff(slot.$m, slot.$o + 80);
  ConditionVariableBroadcast(slot.pss_barrierCV);
}

/**
 * SendProcSignal
 *   Send a signal to a Postgres process
 *
 * Providing procNumber is optional, but it will speed up the operation.
 *
 * On success (a signal was sent), zero is returned.
 * On error, -1 is returned, and errno is set (typically to ESRCH or EPERM).
 *
 * Not to be confused with ProcSendSignal
 */
export function SendProcSignal(pid: number, reason: ProcSignalReason, procNumber: ProcNumber): number {
  let slot: ProcSignalSlot = null;
  if (procNumber !== -1) {
    slot = ProcSignalSlot.at(ProcSignal.psh_slot, procNumber);
    spinOn(slot.$m, slot.$o + 80);
    if (pg_atomic_read_u32(slot) === pid >>> 0) {
      // Atomically set the proper flag
      slot.pss_signalFlags$put(reason, 1);
      spinOff(slot.$m, slot.$o + 80);
      // Send signal
      return kill(pid, SIGUSR1);
    }
    spinOff(slot.$m, slot.$o + 80);
  } else {
    // procNumber not provided, so search the array using pid.  We search
    // the array back to front so as to reduce search overhead.  Passing
    // INVALID_PROC_NUMBER means that the target is most likely an
    // auxiliary process, which will have a slot near the end of the
    // array.
    let i: number = 0;
    for (i = MaxBackends + 38 - 1; i >= 0; i--) {
      slot = ProcSignalSlot.at(ProcSignal.psh_slot, i);
      if (pg_atomic_read_u32(slot) === pid >>> 0) {
        spinOn(slot.$m, slot.$o + 80);
        if (pg_atomic_read_u32(slot) === pid >>> 0) {
          // Atomically set the proper flag
          slot.pss_signalFlags$put(reason, 1);
          spinOff(slot.$m, slot.$o + 80);
          // Send signal
          return kill(pid, SIGUSR1);
        }
        spinOff(slot.$m, slot.$o + 80);
      }
    }
  }
  set_errno(ESRCH);
  return -1;
}

/**
 * EmitProcSignalBarrier
 *   Send a signal to every Postgres process
 *
 * The return value of this function is the barrier "generation" created
 * by this operation. This value can be passed to WaitForProcSignalBarrier
 * to wait until it is known that every participant in the ProcSignal
 * mechanism has absorbed the signal (or started afterwards).
 *
 * Note that it would be a bad idea to use this for anything that happens
 * frequently, as interrupting every backend could cause a noticeable
 * performance hit.
 *
 * Callers are entitled to assume that this function will not throw ERROR
 * or FATAL.
 */
export function EmitProcSignalBarrier(type: ProcSignalBarrierType): bigint {
  const flagbit: number = 1 << type >>> 0;
  let generation: bigint = 0n;
  // Set all the flags.
  //
  // Note that pg_atomic_fetch_or_u32 has full barrier semantics, so this is
  // totally ordered with respect to anything the caller did before, and
  // anything that we do afterwards. (This is also true of the later call to
  // pg_atomic_add_fetch_u64.)
  for (let i: number = 0; i < MaxBackends + 38; i++) {
    const slot: ProcSignalSlot = ProcSignalSlot.at(ProcSignal.psh_slot, i);
    pg_atomic_fetch_or_u32(slot.pss_barrierCheckMask, flagbit);
  }
  // Increment the generation counter.
  generation = pg_atomic_add_fetch_u64(ProcSignal, 1n);
  // Signal all the processes, so that they update their advertised barrier
  // generation.
  //
  // Concurrency is not a problem here. Backends that have exited don't
  // matter, and new backends that have joined since we entered this
  // function must already have current state, since the caller is
  // responsible for making sure that the relevant state is entirely visible
  // before calling this function in the first place. We still have to wake
  // them up - because we can't distinguish between such backends and older
  // backends that need to update state - but they won't actually need to
  // change any state.
  for (let i: number = MaxBackends + 38 - 1; i >= 0; i--) {
    const slot: ProcSignalSlot = ProcSignalSlot.at(ProcSignal.psh_slot, i);
    let pid: number = pg_atomic_read_u32(slot) | 0;
    if (pid !== 0) {
      spinOn(slot.$m, slot.$o + 80);
      pid = pg_atomic_read_u32(slot) | 0;
      if (pid !== 0) {
        // see SendProcSignal for details
        slot.pss_signalFlags$put(PROCSIG_BARRIER, 1);
        spinOff(slot.$m, slot.$o + 80);
        kill(pid, SIGUSR1);
      } else {
        spinOff(slot.$m, slot.$o + 80);
      }
    }
  }
  return generation;
}

/**
 * WaitForProcSignalBarrier - wait until it is guaranteed that all changes
 * requested by a specific call to EmitProcSignalBarrier() have taken effect.
 */
export function WaitForProcSignalBarrier(generation: bigint): void {
  elog(14, $c, 439, 'WaitForProcSignalBarrier')?.("waiting for all backends to process ProcSignalBarrier generation %lu", generation);
  for (let i: number = MaxBackends + 38 - 1; i >= 0; i--) {
    const slot: ProcSignalSlot = ProcSignalSlot.at(ProcSignal.psh_slot, i);
    let oldval: bigint = 0n;
    // It's important that we check only pss_barrierGeneration here and
    // not pss_barrierCheckMask. Bits in pss_barrierCheckMask get cleared
    // before the barrier is actually absorbed, but pss_barrierGeneration
    // is updated only afterward.
    oldval = pg_atomic_read_u64(slot.pss_barrierGeneration);
    while (oldval < generation) {
      if (ConditionVariableTimedSleep(slot.pss_barrierCV, 5000, WAIT_EVENT_PROC_SIGNAL_BARRIER)) {
        ereport(15, $c, 461, 'WaitForProcSignalBarrier')?.(errmsg("still waiting for backend with PID %d to accept ProcSignalBarrier", pg_atomic_read_u32(slot) | 0));
      }
      oldval = pg_atomic_read_u64(slot.pss_barrierGeneration);
    }
    ConditionVariableCancelSleep();
  }
  elog(14, $c, 469, 'WaitForProcSignalBarrier')?.("finished waiting for all backends to process ProcSignalBarrier generation %lu", generation);
  // The caller is probably calling this function because it wants to read
  // the shared state or perform further writes to shared state once all
  // backends are known to have absorbed the barrier. However, the read of
  // pss_barrierGeneration was performed unlocked; insert a memory barrier
  // to separate it from whatever follows.
  pg_memory_barrier();
}

/**
 * Handle receipt of an interrupt indicating a global barrier event.
 *
 * All the actual work is deferred to ProcessProcSignalBarrier(), because we
 * cannot safely access the barrier generation inside the signal handler as
 * 64bit atomics might use spinlock based emulation, even for reads. As this
 * routine only gets called when PROCSIG_BARRIER is sent that won't cause a
 * lot of unnecessary work.
 */
export function HandleProcSignalBarrierInterrupt(): void {
  set_InterruptPending(1);
  set_ProcSignalBarrierPending(1);
  // latch will be set by procsignal_sigusr1_handler
}

/**
 * Perform global barrier related interrupt checking.
 *
 * Any backend that participates in ProcSignal signaling must arrange to
 * call this function periodically. It is called from CHECK_FOR_INTERRUPTS(),
 * which is enough for normal backends, but not necessarily for all types of
 * background processes.
 */
export function ProcessProcSignalBarrier(): void {
  let local_gen: bigint = 0n;
  let shared_gen: bigint = 0n;
  let flags: number = 0;
  // Exit quickly if there's no work to do.
  if (ProcSignalBarrierPending === 0) {
    return;
  }
  set_ProcSignalBarrierPending(0);
  // It's not unlikely to process multiple barriers at once, before the
  // signals for all the barriers have arrived. To avoid unnecessary work in
  // response to subsequent signals, exit early if we already have processed
  // all of them.
  local_gen = pg_atomic_read_u64(MyProcSignalSlot.pss_barrierGeneration);
  shared_gen = pg_atomic_read_u64(ProcSignal);
  if (local_gen === shared_gen) {
    return;
  }
  // Get and clear the flags that are set for this backend. Note that
  // pg_atomic_exchange_u32 is a full barrier, so we're guaranteed that the
  // read of the barrier generation above happens before we atomically
  // extract the flags, and that any subsequent state changes happen
  // afterward.
  //
  // NB: In order to avoid race conditions, we must zero
  // pss_barrierCheckMask first and only afterwards try to do barrier
  // processing. If we did it in the other order, someone could send us
  // another barrier of some type right after we called the
  // barrier-processing function but before we cleared the bit. We would
  // have no way of knowing that the bit needs to stay set in that case, so
  // the need to call the barrier-processing function again would just get
  // forgotten. So instead, we tentatively clear all the bits and then put
  // back any for which we don't manage to successfully absorb the barrier.
  flags = pg_atomic_exchange_u32(MyProcSignalSlot.pss_barrierCheckMask, 0);
  // If there are no flags set, then we can skip doing any real work.
  // Otherwise, establish a PG_TRY block, so that we don't lose track of
  // which types of barrier processing are needed if an ERROR occurs.
  if (flags !== 0) {
    let success: boolean = true;
    const $ctx1 = tryStart();
    try {
      {
        // Process each type of barrier. The barrier-processing functions
        // should normally return true, but may return false if the
        // barrier can't be absorbed at the current time. This should be
        // rare, because it's pretty expensive.  Every single
        // CHECK_FOR_INTERRUPTS() will return here until we manage to
        // absorb the barrier, and that cost will add up in a hurry.
        //
        // NB: It ought to be OK to call the barrier-processing functions
        // unconditionally, but it's more efficient to call only the ones
        // that might need us to do something based on the flags.
        while (flags !== 0) {
          let type: ProcSignalBarrierType = 0;
          let processed: boolean = true;
          type = pg_rightmost_one_pos32(flags) >>> 0;
          switch (type) {
            case PROCSIGNAL_BARRIER_SMGRRELEASE:
              processed = ProcessBarrierSmgrRelease();
              break;
            case PROCSIGNAL_BARRIER_UPDATE_XLOG_LOGICAL_INFO:
              processed = ProcessBarrierUpdateXLogLogicalInfo();
              break;
          }
          // To avoid an infinite loop, we must always unset the bit in
          // flags.
          flags = (flags & ~((1 << type) >>> 0) >>> 0) >>> 0;
          // If we failed to process the barrier, reset the shared bit
          // so we try again later, and set a flag so that we don't bump
          // our generation.
          if (!processed) {
            ResetProcSignalBarrierBits((1 << type) >>> 0);
            success = false;
          }
        }
      }
    } catch ($e) {
      catchError($e, $ctx1);
      {
        // If an ERROR occurred, we'll need to try again later to handle
        // that barrier type and any others that haven't been handled yet
        // or weren't successfully absorbed.
        ResetProcSignalBarrierBits(flags);
        throw rethrow();
      }
    }
    tryEnd($ctx1);
    // If some barrier types were not successfully absorbed, we will have
    // to try again later.
    if (!success) {
      return;
    }
  }
  // State changes related to all types of barriers that might have been
  // emitted have now been handled, so we can update our notion of the
  // generation to the one we observed before beginning the updates. If
  // things have changed further, it'll get fixed up when this function is
  // next called.
  pg_atomic_write_u64(MyProcSignalSlot.pss_barrierGeneration, shared_gen);
  ConditionVariableBroadcast(MyProcSignalSlot.pss_barrierCV);
}

/**
 * If it turns out that we couldn't absorb one or more barrier types, either
 * because the barrier-processing functions returned false or due to an error,
 * arrange for processing to be retried later.
 */
export function ResetProcSignalBarrierBits(flags: number): void {
  pg_atomic_fetch_or_u32(MyProcSignalSlot.pss_barrierCheckMask, flags);
  set_ProcSignalBarrierPending(1);
  set_InterruptPending(1);
}

/**
 * CheckProcSignal - check to see if a particular reason has been
 * signaled, and clear the signal flag.  Should be called after receiving
 * SIGUSR1.
 */
export function CheckProcSignal(reason: ProcSignalReason): boolean {
  const slot: ProcSignalSlot = MyProcSignalSlot;
  if (slot !== null) {
    // Careful here --- don't clear flag if we haven't seen it set.
    // pss_signalFlags is of type "volatile sig_atomic_t" to allow us to
    // read it here safely, without holding the spinlock.
    if (slot.pss_signalFlags$at(reason)) {
      slot.pss_signalFlags$put(reason, 0);
      return true;
    }
  }
  return false;
}

/** procsignal_sigusr1_handler - handle SIGUSR1 signal. */
export function procsignal_sigusr1_handler(postgres_signal_arg: number, pg_siginfo: pg_signal_info): void {
  if (CheckProcSignal(PROCSIG_CATCHUP_INTERRUPT)) {
    HandleCatchupInterrupt();
  }
  if (CheckProcSignal(PROCSIG_NOTIFY_INTERRUPT)) {
    HandleNotifyInterrupt();
  }
  if (CheckProcSignal(PROCSIG_PARALLEL_MESSAGE)) {
    HandleParallelMessageInterrupt();
  }
  if (CheckProcSignal(PROCSIG_WALSND_INIT_STOPPING)) {
    HandleWalSndInitStopping();
  }
  if (CheckProcSignal(PROCSIG_BARRIER)) {
    HandleProcSignalBarrierInterrupt();
  }
  if (CheckProcSignal(PROCSIG_LOG_MEMORY_CONTEXT)) {
    HandleLogMemoryContextInterrupt();
  }
  if (CheckProcSignal(PROCSIG_PARALLEL_APPLY_MESSAGE)) {
    HandleParallelApplyMessageInterrupt();
  }
  if (CheckProcSignal(PROCSIG_REPACK_MESSAGE)) {
    HandleRepackMessageInterrupt();
  }
  if (CheckProcSignal(PROCSIG_SLOTSYNC_MESSAGE)) {
    HandleSlotSyncMessageInterrupt();
  }
  if (CheckProcSignal(PROCSIG_RECOVERY_CONFLICT)) {
    HandleRecoveryConflictInterrupt();
  }
  SetLatch(MyLatch);
}

/**
 * Send a query cancellation signal to backend.
 *
 * Note: This is called from a backend process before authentication.  We
 * cannot take LWLocks yet, but that's OK; we rely on atomic reads of the
 * fields in the ProcSignal slots.
 */
export function SendCancelRequest(backendPID: number, cancel_key: Ptr, cancel_key_len: number): void {
  if (backendPID === 0) {
    ereport(15, $c, 735, 'SendCancelRequest')?.(errmsg("invalid cancel request with PID 0"));
    return;
  }
  // See if we have a matching backend. Reading the pss_pid and
  // pss_cancel_key fields is racy, a backend might die and remove itself
  // from the array at any time.  The probability of the cancellation key
  // matching wrong process is miniscule, however, so we can live with that.
  // PIDs are reused too, so sending the signal based on PID is inherently
  // racy anyway, although OS's avoid reusing PIDs too soon.
  for (let i: number = 0; i < MaxBackends + 38; i++) {
    const slot: ProcSignalSlot = ProcSignalSlot.at(ProcSignal.psh_slot, i);
    let match: boolean = false;
    if (pg_atomic_read_u32(slot) !== backendPID >>> 0) {
      continue;
    }
    // Acquire the spinlock and re-check
    spinOn(slot.$m, slot.$o + 80);
    if (pg_atomic_read_u32(slot) !== backendPID >>> 0) {
      spinOff(slot.$m, slot.$o + 80);
      continue;
    } else {
      match = slot.pss_cancel_key_len === cancel_key_len && timingsafe_bcmp(slot.pss_cancel_key, cancel_key, cancel_key_len) === 0;
      spinOff(slot.$m, slot.$o + 80);
      if (match) {
        // Found a match; signal that backend to cancel current op
        ereport(13, $c, 772, 'SendCancelRequest')?.(errmsg_internal("processing cancel request: sending SIGINT to process %d", backendPID));
        // If we have setsid(), signal the backend's whole process
        // group
        kill(-backendPID, SIGINT);
      } else {
        // Right PID, wrong key: no way, Jose
        ereport(15, $c, 789, 'SendCancelRequest')?.(errmsg("wrong key in cancel request for process %d", backendPID));
      }
      return;
    }
  }
  // No matching backend
  ereport(15, $c, 798, 'SendCancelRequest')?.(errmsg("PID %d in cancel request did not match any process", backendPID));
}

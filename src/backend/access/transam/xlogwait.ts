// xlogwait.c
//   Implements waiting for WAL operations to reach specific LSNs.
//
// Copyright (c) 2025-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/access/transam/xlogwait.c
//
// NOTES
//   This file implements waiting for WAL operations to reach specific LSNs
//   on both physical standby and primary servers. The core idea is simple:
//   every process that wants to wait publishes the LSN it needs to the
//   shared memory, and the appropriate process (startup on standby,
//   walreceiver on standby, or WAL writer/backend on primary) wakes it
//   once that LSN has been reached.
//
//   The shared memory used by this module comprises a procInfos
//   per-backend array with the information of the awaited LSN for each
//   of the backend processes.  The elements of that array are organized
//   into pairing heaps (waitersHeap), one for each WaitLSNType, which
//   allows for very fast finding of the least awaited LSN for each type.
//
//   In addition, the least-awaited LSN for each type is cached in the
//   minWaitedLSN array.  The waiter process publishes information about
//   itself to the shared memory and waits on the latch until it is woken
//   up by the appropriate process, standby is promoted, or the postmaster
//   dies.  Then, it cleans information about itself in the shared memory.
//
//   On standby servers:
//   - After replaying a WAL record, the startup process performs a fast
//     path check minWaitedLSN[REPLAY] > replayLSN.  If this check is
//     negative, it checks waitersHeap[REPLAY] and wakes up the backends
//     whose awaited LSNs are reached.
//   - After receiving WAL, the walreceiver process performs similar checks
//     against the flush and write LSNs, waking up waiters in the FLUSH
//     and WRITE heaps, respectively.
//
//   On primary servers: After flushing WAL, the WAL writer or backend
//   process performs a similar check against the flush LSN and wakes up
//   waiters whose target flush LSNs have been reached.
import { GetFlushRecPtr, RecoveryInProgress } from './xlog.ts';
import { GetXLogReplayRecPtr, PromoteIsTriggered } from './xlogrecovery.ts';
import { pairingheap_add, pairingheap_first, pairingheap_initialize, pairingheap_remove, pairingheap_remove_first } from '../../lib/pairingheap.ts';
import { GetWalRcvFlushRecPtr, GetWalRcvWriteRecPtr } from '../../replication/walreceiverfuncs.ts';
import { on_shmem_exit } from '../../storage/ipc/ipc.ts';
import { ResetLatch, SetLatch, WaitLatch } from '../../storage/ipc/latch.ts';
import { ShmemRequestStructWithOpts } from '../../storage/ipc/shmem.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { ProcGlobal } from '../../storage/lmgr/proc.ts';
import { GetCurrentTimestamp, TimestampDifferenceMilliseconds } from '../../utils/adt/timestamp.ts';
import { errcode, errcontext_msg, errmsg } from '../../utils/error/elog.ts';
import { MaxBackends, MyLatch, MyProcNumber } from '../../utils/init/globals.ts';
import { InjectionPointRun } from '../../utils/misc/injection_point.ts';
import { add_size, mul_size } from '../../utils/mmgr/mcxt.ts';
import { WAIT_LSN_RESULT_NOT_IN_RECOVERY, WAIT_LSN_RESULT_SUCCESS, WAIT_LSN_RESULT_TIMEOUT, WAIT_LSN_TYPE_COUNT, WAIT_LSN_TYPE_PRIMARY_FLUSH, WAIT_LSN_TYPE_STANDBY_FLUSH, WAIT_LSN_TYPE_STANDBY_REPLAY, WAIT_LSN_TYPE_STANDBY_WRITE, WaitLSNProcInfo, WaitLSNState } from '../../../include/access/xlogwait.ts';
import { PG_UINT64_MAX } from '../../../include/c.ts';
import { pg_atomic_uint64 } from '../../../include/port/atomics.ts';
import { LWLockPadded, LW_EXCLUSIVE } from '../../../include/storage/lwlock.ts';
import { NUM_AUXILIARY_PROCS, PGPROC } from '../../../include/storage/proc.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { WL_LATCH_SET, WL_POSTMASTER_DEATH, WL_TIMEOUT } from '../../../include/storage/waiteventset.ts';
import { WAIT_EVENT_WAIT_FOR_WAL_FLUSH, WAIT_EVENT_WAIT_FOR_WAL_REPLAY, WAIT_EVENT_WAIT_FOR_WAL_WRITE } from '../../../include/utils/wait_event_types.ts';
import { pg_atomic_init_u64, pg_atomic_read_membarrier_u64, pg_atomic_write_membarrier_u64 } from '../../../runtime/atomics.ts';
import { $, Arr, Datum, containerOf, globalRef, memset, signed64, struct, viewRef } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS, abort } from '../../../runtime/process.ts';
import { testing } from '../../../runtime/testing.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { WaitLSNResult, WaitLSNType } from '../../../include/access/xlogwait.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { pairingheap_node } from '../../../include/lib/pairingheap.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';

export const WAKEUP_PROC_STATIC_ARRAY_SIZE = 16;

/** For error reports. */
const $c = 'xlogwait.c';

export let waitLSNState: WaitLSNState = null;
export function set_waitLSNState(v: WaitLSNState): WaitLSNState { return (waitLSNState = v); }

export let waitLSNShmemExitRegistered: boolean = false;
export function set_waitLSNShmemExitRegistered(v: boolean): boolean { return (waitLSNShmemExitRegistered = v); }

export const WaitLSNShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: WaitLSNShmemRequest, init_fn: WaitLSNShmemInit });

// Wait event for each WaitLSNType, used with WaitLatch() to report
// the wait in pg_stat_activity.
export const WaitLSNWaitEvents: Arr<number> = new Uint32Array([WAIT_EVENT_WAIT_FOR_WAL_REPLAY, WAIT_EVENT_WAIT_FOR_WAL_WRITE, WAIT_EVENT_WAIT_FOR_WAL_FLUSH, WAIT_EVENT_WAIT_FOR_WAL_FLUSH]);

/**
 * Get the current LSN for the specified wait type.  Provide memory
 * barrier semantics before getting the value.
 */
export function GetCurrentLSNForWaitType(lsnType: WaitLSNType): XLogRecPtr {
  // All of the cases below provide memory barrier semantics:
  // GetWalRcvWriteRecPtr() and GetFlushRecPtr() have explicit barriers,
  // while GetXLogReplayRecPtr() and GetWalRcvFlushRecPtr() use spinlocks.
  switch (lsnType) {
    case WAIT_LSN_TYPE_STANDBY_REPLAY:
      return GetXLogReplayRecPtr(null);
    case WAIT_LSN_TYPE_STANDBY_WRITE:
      {
        const recptr: XLogRecPtr = GetWalRcvWriteRecPtr();
        const replay: XLogRecPtr = GetXLogReplayRecPtr(null);
        // Use the replay position as a floor.  WAL up to the replay
        // point is already on disk from a base backup, archive
        // restore, or prior streaming, so there is no reason to wait
        // for the walreceiver to re-receive it.
        return recptr > replay ? recptr : replay;
      }
    case WAIT_LSN_TYPE_STANDBY_FLUSH:
      {
        const recptr: XLogRecPtr = GetWalRcvFlushRecPtr(null, null);
        const replay: XLogRecPtr = GetXLogReplayRecPtr(null);
        // Same floor as standby_write; see comment above.
        return recptr > replay ? recptr : replay;
      }
    case WAIT_LSN_TYPE_PRIMARY_FLUSH:
      return GetFlushRecPtr(null);
  }
  throw elog(21, $c, 146, 'GetCurrentLSNForWaitType')("invalid LSN wait type: %d", lsnType);
  abort();
}

/** Register the shared memory space needed for WaitLSNState. */
export function WaitLSNShmemRequest(arg: any): void {
  let size: number = 0;
  size = 128 /* procInfos */;
  size = add_size(size, mul_size(MaxBackends + NUM_AUXILIARY_PROCS, WaitLSNProcInfo.$size));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("WaitLSNState"), size: signed64(size), ptr: viewRef(globalRef(() => waitLSNState, (v) => { waitLSNState = v; }, "ptr"), WaitLSNState) }));
}

/** Initialize the WaitLSNState in the shared memory. */
export function WaitLSNShmemInit(arg: any): void {
  // Initialize heaps and tracking
  for (let i: number = 0; i < WAIT_LSN_TYPE_COUNT; i++) {
    pg_atomic_init_u64(pg_atomic_uint64.at(waitLSNState.minWaitedLSN, i), 18446744073709551615n);
    pairingheap_initialize(waitLSNState.waitersHeap$at(i), waitlsn_cmp, null);
  }
  // Initialize process info array
  memset(waitLSNState.procInfos, 0, (MaxBackends + NUM_AUXILIARY_PROCS) * WaitLSNProcInfo.$size);
}

/**
 * Comparison function for LSN waiters heaps. Waiting processes are ordered by
 * LSN, so that the waiter with smallest LSN is at the top.
 */
export function waitlsn_cmp(a: pairingheap_node, b: pairingheap_node, arg: any): number {
  const aproc: WaitLSNProcInfo = containerOf(a, WaitLSNProcInfo, 24);
  const bproc: WaitLSNProcInfo = containerOf(b, WaitLSNProcInfo, 24);
  if (aproc.waitLSN < bproc.waitLSN) {
    return 1;
  } else if (aproc.waitLSN > bproc.waitLSN) {
    return -1;
  } else {
    return 0;
  }
}

/** Update minimum waited LSN for the specified LSN type */
export function updateMinWaitedLSN(lsnType: WaitLSNType): void {
  let minWaitedLSN: XLogRecPtr = PG_UINT64_MAX;
  const i: number = lsnType | 0;
  if (waitLSNState.waitersHeap$at(i).ph_root !== null) {
    const node: pairingheap_node = pairingheap_first(waitLSNState.waitersHeap$at(i));
    const procInfo: WaitLSNProcInfo = containerOf(node, WaitLSNProcInfo, 24);
    minWaitedLSN = procInfo.waitLSN;
  }
  // Pairs with pg_atomic_read_membarrier_u64() in WaitLSNWakeup().
  pg_atomic_write_membarrier_u64(pg_atomic_uint64.at(waitLSNState.minWaitedLSN, i), BigInt(minWaitedLSN));
}

/** Add current process to appropriate waiters heap based on LSN type */
export function addLSNWaiter(lsn: XLogRecPtr, lsnType: WaitLSNType): void {
  const procInfo: WaitLSNProcInfo = WaitLSNProcInfo.at(waitLSNState.procInfos, MyProcNumber);
  const i: number = lsnType | 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 54).lock, LW_EXCLUSIVE);
  procInfo.procno = MyProcNumber;
  procInfo.waitLSN = lsn;
  procInfo.lsnType = lsnType;
  pairingheap_add(waitLSNState.waitersHeap$at(i), procInfo.heapNode);
  procInfo.inHeap = true;
  updateMinWaitedLSN(lsnType);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 54).lock);
  if (testing) {
    InjectionPointRun($("wait-for-lsn-after-register"), null);
  }
}

/** Remove current process from appropriate waiters heap based on LSN type */
export function deleteLSNWaiter(lsnType: WaitLSNType): void {
  const procInfo: WaitLSNProcInfo = WaitLSNProcInfo.at(waitLSNState.procInfos, MyProcNumber);
  const i: number = lsnType | 0;
  // Avoid taking WaitLSNLock if a waker has already removed us.  Only this
  // backend can set inHeap; other processes can only clear it.  Therefore
  // false is conclusive, while a stale true is harmless because it is
  // rechecked under WaitLSNLock below.
  if (!procInfo.inHeap) {
    return;
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 54).lock, LW_EXCLUSIVE);
  if (procInfo.inHeap) {
    pairingheap_remove(waitLSNState.waitersHeap$at(i), procInfo.heapNode);
    procInfo.inHeap = false;
    updateMinWaitedLSN(lsnType);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 54).lock);
}

// Size of a static array of procs to wakeup by WaitLSNWakeup() allocated
// on the stack.  It should be enough to take single iteration for most cases.

/**
 * Remove waiters whose LSN has been reached from the heap and set their
 * latches.  If InvalidXLogRecPtr is given, remove all waiters from the heap
 * and set latches for all waiters.
 *
 * This function first accumulates waiters to wake up into an array, then
 * wakes them up without holding a WaitLSNLock.  The array size is static and
 * equal to WAKEUP_PROC_STATIC_ARRAY_SIZE.  That should be more than enough
 * to wake up all the waiters at once in the vast majority of cases.  However,
 * if there are more waiters, this function will loop to process them in
 * multiple chunks.
 */
export function wakeupWaiters(lsnType: WaitLSNType, currentLSN: XLogRecPtr): void {
  let numWakeUpProcs: number = 0;
  const i: number = lsnType | 0;
  const wakeUpProcs = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  do {
    let j: number = 0;
    numWakeUpProcs = 0;
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 54).lock, LW_EXCLUSIVE);
    // Iterate the waiters heap until we find LSN not yet reached. Record
    // process numbers to wake up, but send wakeups after releasing lock.
    while (waitLSNState.waitersHeap$at(i).ph_root !== null) {
      const node: pairingheap_node = pairingheap_first(waitLSNState.waitersHeap$at(i));
      let procInfo: WaitLSNProcInfo = null;
      // Get procInfo using appropriate heap node
      procInfo = containerOf(node, WaitLSNProcInfo, 24);
      if (currentLSN !== 0 && procInfo.waitLSN > currentLSN) {
        break;
      }
      wakeUpProcs[numWakeUpProcs++] = procInfo.procno;
      pairingheap_remove_first(waitLSNState.waitersHeap$at(i));
      // Update appropriate flag
      procInfo.inHeap = false;
      if (numWakeUpProcs === WAKEUP_PROC_STATIC_ARRAY_SIZE) {
        break;
      }
    }
    updateMinWaitedLSN(lsnType);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 54).lock);
    // Set latches for processes whose waited LSNs have been reached.
    // Since SetLatch() is a time-consuming operation, we do this outside
    // of WaitLSNLock. This is safe because procLatch is never freed, so
    // at worst we may set a latch for the wrong process or for no process
    // at all, which is harmless.
    for (j = 0; j < numWakeUpProcs; j++) {
      SetLatch(PGPROC.at(ProcGlobal.allProcs, wakeUpProcs[j]).procLatch);
    }
  } while (numWakeUpProcs === WAKEUP_PROC_STATIC_ARRAY_SIZE);
}

/** Wake up processes waiting for LSN to reach currentLSN */
export function WaitLSNWakeup(lsnType: WaitLSNType, currentLSN: XLogRecPtr): void {
  const i: number = lsnType | 0;
  // Fast path check.  Skip if currentLSN is InvalidXLogRecPtr, which means
  // "wake all waiters" (e.g., during promotion when recovery ends). Pairs
  // with pg_atomic_write_membarrier_u64() in updateMinWaitedLSN().
  if (currentLSN !== 0 && pg_atomic_read_membarrier_u64(pg_atomic_uint64.at(waitLSNState.minWaitedLSN, i)) > BigInt(currentLSN)) {
    return;
  }
  wakeupWaiters(lsnType, currentLSN);
}

/** Clean up any LSN wait state for the current process. */
export function WaitLSNCleanup(): void {
  // deleteLSNWaiter() starts with the same lockless inHeap check, so
  // calling it unconditionally costs nothing when this process isn't
  // waiting.  Its lsnType is then unused, and reading it is harmless in any
  // case: an entry that was never used is zeroed, which is a valid
  // WaitLSNType.
  if (waitLSNState) {
    deleteLSNWaiter(WaitLSNProcInfo.at(waitLSNState.procInfos, MyProcNumber).lsnType);
  }
}

/**
 * Exit callback to clean up any LSN wait state left behind if this process
 * exits while waiting.  Transaction abort paths call WaitLSNCleanup()
 * directly.
 */
export function WaitLSNShmemExit(code: number, arg: Datum): void {
  WaitLSNCleanup();
}

/**
 * Register shared-memory exit cleanup once per process.  A backend may
 * execute WAIT FOR LSN more than once.
 */
export function RegisterWaitLSNShmemExit(): void {
  if (!waitLSNShmemExitRegistered) {
    on_shmem_exit(WaitLSNShmemExit, 0);
    waitLSNShmemExitRegistered = true;
  }
}

/**
 * Check if the given LSN type requires recovery to be in progress.
 * Standby wait types (replay, write, flush) require recovery;
 * primary wait types (flush) do not.
 */
export function WaitLSNTypeRequiresRecovery(t: WaitLSNType): boolean {
  return t === WAIT_LSN_TYPE_STANDBY_REPLAY || t === WAIT_LSN_TYPE_STANDBY_WRITE || t === WAIT_LSN_TYPE_STANDBY_FLUSH;
}

/**
 * Wait using MyLatch till the given LSN is reached, the replica gets
 * promoted, or the postmaster dies.
 *
 * Returns WAIT_LSN_RESULT_SUCCESS if target LSN was reached.
 * Returns WAIT_LSN_RESULT_NOT_IN_RECOVERY if run not in recovery,
 * or replica got promoted before the target LSN reached.
 */
export function WaitForLSN(lsnType: WaitLSNType, targetLSN: XLogRecPtr, timeout: number): WaitLSNResult {
  let currentLSN: XLogRecPtr = 0;
  let procInfo: WaitLSNProcInfo = null;
  let endtime: TimestampTz = 0n;
  let wake_events: number = WL_LATCH_SET | WL_POSTMASTER_DEATH;
  // Shouldn't be called when shmem isn't initialized
  // Should have a valid proc number
  procInfo = WaitLSNProcInfo.at(waitLSNState.procInfos, MyProcNumber);
  // Ensure cleanup is registered before publishing our waiter entry.
  // on_shmem_exit callbacks run in reverse registration order, so this
  // callback runs before the earlier-registered ProcKill() and removes the
  // entry before our PGPROC slot can be reused.
  RegisterWaitLSNShmemExit();
  if (timeout > 0) {
    endtime = BigInt.asIntN(64, GetCurrentTimestamp() + BigInt.asIntN(64, BigInt(timeout) * 1000n));
    wake_events |= WL_TIMEOUT;
  }
  // Add our process to the waiters heap.  It might happen that target LSN
  // gets reached before we do.  The check at the beginning of the loop
  // below prevents the race condition.
  addLSNWaiter(targetLSN, lsnType);
  for (;;) {
    let rc: number = 0;
    let delay_ms: number = -1;
    // Get current LSN for the wait type
    currentLSN = GetCurrentLSNForWaitType(lsnType);
    // Check that recovery is still in-progress
    if (WaitLSNTypeRequiresRecovery(lsnType) && !RecoveryInProgress()) {
      // Recovery has ended, but check if target LSN was already
      // reached.
      deleteLSNWaiter(lsnType);
      // Recovery may have advanced the current position after
      // currentLSN was read above.  Once RecoveryInProgress() returns
      // false, the final position is stable, so read it again before
      // deciding whether promotion reached the target.
      currentLSN = GetCurrentLSNForWaitType(lsnType);
      if (PromoteIsTriggered() && targetLSN <= currentLSN) {
        return WAIT_LSN_RESULT_SUCCESS;
      }
      return WAIT_LSN_RESULT_NOT_IN_RECOVERY;
    } else {
      // Check if the waited LSN has been reached
      if (targetLSN <= currentLSN) {
        break;
      }
    }
    CHECK_FOR_INTERRUPTS();
    // The target is not reached.  Normally we remain in the waiters heap
    // and can sleep again.  A wakeup can become stale, however, if the
    // position moves backwards after the waker removed us.  That happens
    // with the walreceiver-tracked positions: when streaming starts on a
    // new timeline, or after receiveStart was reset,
    // RequestXLogStreaming() re-seeds writtenUpto and flushedUpto with
    // the requested start position, which can be below what was published
    // before.  Re-register in that case and reread the position, since an
    // advance between the previous read and the re-add could not have
    // woken us.
    //
    // A wakeup that goes stale again sends us around the loop once more,
    // so interrupts are processed before we re-register: however often
    // that repeats, the wait stays cancellable.  Repeating requires a
    // fresh wakeup, hence the position reaching the target and falling
    // back below it, so it follows streaming restarts rather than burning
    // CPU.  The deadline is checked on every iteration that goes on to
    // sleep, which is the only place it matters.
    //
    // It is safe to read inHeap without the lock because only this
    // process sets it true.  If a waker clears it concurrently, it also
    // sets our latch, so we will recheck and re-register if necessary.
    if (!procInfo.inHeap) {
      addLSNWaiter(targetLSN, lsnType);
      continue;
    }
    if (timeout > 0) {
      delay_ms = TimestampDifferenceMilliseconds(GetCurrentTimestamp(), endtime);
      if (delay_ms <= 0) {
        break;
      }
    }
    rc = WaitLatch(MyLatch, wake_events, delay_ms, WaitLSNWaitEvents[lsnType]);
    // Emergency bailout if postmaster has died.  This is to avoid the
    // necessity for manual cleanup of all postmaster children.
    if (rc & WL_POSTMASTER_DEATH) {
      throw ereport(22, $c, 562, 'WaitForLSN')(errcode(16908741), errmsg("terminating connection due to unexpected postmaster exit"), errcontext_msg("while waiting for LSN"));
    }
    ResetLatch(MyLatch);
  }
  // A progress waker, such as the startup process during WAL replay, may
  // already have removed this waiter through WaitLSNWakeup() before setting
  // its latch.  The inHeap flag makes this cleanup safe whether or not the
  // entry remains in the heap.
  deleteLSNWaiter(lsnType);
  // If we didn't reach the target LSN, we must be exited by timeout.
  if (targetLSN > currentLSN) {
    return WAIT_LSN_RESULT_TIMEOUT;
  }
  return WAIT_LSN_RESULT_SUCCESS;
}

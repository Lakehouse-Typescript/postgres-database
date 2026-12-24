// method_worker.c
//    AIO - perform AIO using worker processes
//
// IO workers consume IOs from a shared memory submission queue, run
// traditional synchronous system calls, and perform the shared completion
// handling immediately.  Client code submits most requests by pushing IOs
// into the submission queue, and waits (if necessary) using condition
// variables.  Some IOs cannot be performed in another process due to lack of
// infrastructure for reopening the file, and must processed synchronously by
// the client code when submitted.
//
// The pool of workers tries to stabilize at a size that can handle recently
// seen variation in demand, within the configured limits.
//
// This method of AIO is available in all builds on all operating systems, and
// is the default.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/storage/aio/method_worker.c
import { UnBlockSig } from '../../libpq/pqsignal.ts';
import { AuxiliaryProcessMainCommon } from '../../postmaster/auxprocess.ts';
import { ConfigReloadPending, ShutdownRequestPending, SignalHandlerForConfigReload, SignalHandlerForShutdownRequest, set_ConfigReloadPending } from '../../postmaster/interrupt.ts';
import { io_method, pgaio_ctl, pgaio_io_get_id, pgaio_io_get_state_name, pgaio_io_prepare_submit, pgaio_io_process_completion } from './aio.ts';
import { pgaio_io_get_op_name, pgaio_io_perform_synchronously } from './aio_io.ts';
import { pgaio_io_can_reopen, pgaio_io_get_target_name, pgaio_io_reopen } from './aio_target.ts';
import { on_shmem_exit, proc_exit } from '../ipc/ipc.ts';
import { ResetLatch, SetLatch, WaitLatch } from '../ipc/latch.ts';
import { SendPostmasterSignal } from '../ipc/pmsignal.ts';
import { procsignal_sigusr1_handler } from '../ipc/procsignal.ts';
import { ShmemRequestStructWithOpts } from '../ipc/shmem.ts';
import { LWLockAcquire, LWLockConditionalAcquire, LWLockRelease, LWLockReleaseAll, MainLWLockArray } from '../lmgr/lwlock.ts';
import { ProcGlobal } from '../lmgr/proc.ts';
import { die } from '../../tcop/postgres.ts';
import { GetCurrentTimestamp, TimestampDifferenceMilliseconds } from '../../utils/adt/timestamp.ts';
import { EmitErrorReport, errcontext_msg, errhidecontext, errhidestmt, errmsg_internal, error_context_stack, set_error_context_stack } from '../../utils/error/elog.ts';
import { CritSectionCount, InterruptHoldoffCount, IsUnderPostmaster, MyLatch, MyProcNumber, set_CritSectionCount, set_InterruptHoldoffCount } from '../../utils/init/globals.ts';
import { ProcessConfigFile } from '../../utils/misc/guc-file.ts';
import { InjectionPointRun } from '../../utils/misc/injection_point.ts';
import { pg_leftmost_one_pos64, pg_nextpower2_32, pg_rightmost_one_pos64 } from '../../../include/port/pg_bitutils.inline.ts';
import { IOMETHOD_WORKER, PGAIO_HF_REFERENCES_LOCAL } from '../../../include/storage/aio.ts';
import { IoMethodOps, PgAioHandle } from '../../../include/storage/aio_internal.ts';
import { LWLockPadded, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { PMSIGNAL_IO_WORKER_GROW } from '../../../include/storage/pmsignal.ts';
import { MAX_IO_WORKERS, PGPROC } from '../../../include/storage/proc.ts';
import { ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_TIMEOUT } from '../../../include/storage/waiteventset.ts';
import { ENOENT, SIGALRM, SIGHUP, SIGINT, SIGPIPE, SIGTERM, SIGUSR1, SIGUSR2, SIG_SETMASK, UINT64_MAX, __jmp_buf_tag } from '../../../include/system.ts';
import { ErrorContextCallback } from '../../../include/utils/elog.ts';
import { PGC_SIGHUP } from '../../../include/utils/guc.ts';
import { set_ps_display } from '../../../include/utils/ps_status.inline.ts';
import { WAIT_EVENT_IO_WORKER_MAIN } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Datum, Mem, Ptr, View, allocArray, allocator, arrIn, asView, firstOf, globalRef, intPtr, newBytes, refAt, reserve, reserved, setArr, shl64, shr64, signed64, struct, subArr, viewRef } from '../../../runtime/c.ts';
import { caughtInMain, elog, ereport, set_PG_exception_stack } from '../../../runtime/error.ts';
import { set_errno } from '../../../runtime/libc.ts';
import { pg_sprintf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, pg_memory_barrier, pqsignal_be, sigprocmask } from '../../../runtime/process.ts';
import { testing } from '../../../runtime/testing.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';

export const PGAIO_WORKERSET_BITS = 64;
export const PGAIO_WORKER_WAKEUP_RATIO_SATURATE = 4;

export type PgAioWorkerSet = bigint;

export class PgAioWorkerSubmissionQueue extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get size(): number { return this.$m.getU32(this.$o); }
  set size(v: number) { this.$m.setU32(this.$o, v); }
  get head(): number { return this.$m.getU32(this.$o + 4); }
  set head(v: number) { this.$m.setU32(this.$o + 4, v); }
  get tail(): number { return this.$m.getU32(this.$o + 8); }
  set tail(v: number) { this.$m.setU32(this.$o + 8, v); }
  sqes$at(i: number): number { return this.$m.getI32(this.$o + 12 + i * 4); }
  sqes$put(i: number, v: number): number { this.$m.setI32(this.$o + 12 + i * 4, v); return v; }
  get sqes(): Arr<number> { return arrIn(this.$m, this.$o + 12, "i32", -1) as any; }
  set sqes(v: Arr<number>) { setArr(this.sqes, v, -1); }
  static of(p: any): PgAioWorkerSubmissionQueue { return p === null || p.constructor === PgAioWorkerSubmissionQueue ? p : p.$m !== undefined ? new PgAioWorkerSubmissionQueue(p.$m, p.$o) : asView(PgAioWorkerSubmissionQueue, p); }
  static at(p: Ptr, i: number): PgAioWorkerSubmissionQueue { return new PgAioWorkerSubmissionQueue(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): PgAioWorkerSubmissionQueue { return new PgAioWorkerSubmissionQueue(p.$m, p.$o + n); }
  static alloc(n: number = 12): PgAioWorkerSubmissionQueue { const o = reserve(n); return new PgAioWorkerSubmissionQueue(reserved, o); }
  static palloc(n: number = 12): PgAioWorkerSubmissionQueue { const o = allocator.take(allocator.current(), n); return new PgAioWorkerSubmissionQueue(reserved, o); }
  static $size = 12;
}

export class PgAioWorkerSlot extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get proc_number(): ProcNumber { return this.$m.getI32(this.$o); }
  set proc_number(v: ProcNumber) { this.$m.setI32(this.$o, v); }
  static of(p: any): PgAioWorkerSlot { return p === null || p.constructor === PgAioWorkerSlot ? p : p.$m !== undefined ? new PgAioWorkerSlot(p.$m, p.$o) : asView(PgAioWorkerSlot, p); }
  static at(p: Ptr, i: number): PgAioWorkerSlot { return new PgAioWorkerSlot(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): PgAioWorkerSlot { return new PgAioWorkerSlot(p.$m, p.$o + n); }
  static alloc(n: number = 4): PgAioWorkerSlot { const o = reserve(n); return new PgAioWorkerSlot(reserved, o); }
  static palloc(n: number = 4): PgAioWorkerSlot { const o = allocator.take(allocator.current(), n); return new PgAioWorkerSlot(reserved, o); }
  static $size = 4;
}

export class PgAioWorkerControl extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get grow(): boolean { return this.$m.getBool(this.$o); }
  set grow(v: boolean) { this.$m.setBool(this.$o, v); }
  get grow_signal_sent(): boolean { return this.$m.getBool(this.$o + 1); }
  set grow_signal_sent(v: boolean) { this.$m.setBool(this.$o + 1, v); }
  get idle_workerset(): bigint { return this.$m.getU64(this.$o + 8); }
  set idle_workerset(v: bigint) { this.$m.setU64(this.$o + 8, v); }
  get workerset(): bigint { return this.$m.getU64(this.$o + 16); }
  set workerset(v: bigint) { this.$m.setU64(this.$o + 16, v); }
  get nworkers(): number { return this.$m.getI32(this.$o + 24); }
  set nworkers(v: number) { this.$m.setI32(this.$o + 24, v); }
  get workers(): PgAioWorkerSlot { return new PgAioWorkerSlot(this.$m, this.$o + 28); }
  set workers(v: PgAioWorkerSlot) { setArr(this.workers, v, -1); }
  static of(p: any): PgAioWorkerControl { return p === null || p.constructor === PgAioWorkerControl ? p : p.$m !== undefined ? new PgAioWorkerControl(p.$m, p.$o) : asView(PgAioWorkerControl, p); }
  static at(p: Ptr, i: number): PgAioWorkerControl { return new PgAioWorkerControl(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): PgAioWorkerControl { return new PgAioWorkerControl(p.$m, p.$o + n); }
  static alloc(n: number = 32): PgAioWorkerControl { const o = reserve(n); return new PgAioWorkerControl(reserved, o); }
  static palloc(n: number = 32): PgAioWorkerControl { const o = allocator.take(allocator.current(), n); return new PgAioWorkerControl(reserved, o); }
  static $size = 32;
}

/** For error reports. */
const $c = 'method_worker.c';

// Saturation for counters used to estimate wakeup:IO ratio.
//
// We maintain hist_wakeups for wakeups received and hist_ios for IOs
// processed by each worker.  When either counter reaches this saturation
// value, we divide both by two.  The result is an exponentially decaying
// ratio of wakeups to IOs, with a very short memory.
//
// If a worker is itself experiencing useless wakeups, it assumes that
// higher-numbered workers would experience even more, so it should end the
// chain.
// Debugging support: show current IO and wakeups:ios statistics in ps.
// #define PGAIO_WORKER_SHOW_PS_INFO
// Sets of worker IDs are held in a simple bitmap, accessed through functions
// that provide a more readable abstraction.  If we wanted to support more
// workers than that, the contention on the single queue would surely get too
// high, so we might want to consider multiple pools instead of widening this.
// Seen by postmaster
// Protected by AioWorkerSubmissionQueueLock.
// Protected by AioWorkerControlLock.
// Protected by AioWorkerControlLock.
export const pgaio_worker_ops: IoMethodOps = struct(IoMethodOps, { shmem_callbacks: { request_fn: pgaio_worker_shmem_request, init_fn: pgaio_worker_shmem_init }, needs_synchronous_execution: pgaio_worker_needs_synchronous_execution, submit: pgaio_worker_submit });

// GUCs
export let io_min_workers: number = 2;
export function set_io_min_workers(v: number): number { return (io_min_workers = v); }

export let io_max_workers: number = 8;
export function set_io_max_workers(v: number): number { return (io_max_workers = v); }

export let io_worker_idle_timeout: number = 60000;
export function set_io_worker_idle_timeout(v: number): number { return (io_worker_idle_timeout = v); }

export let io_worker_launch_interval: number = 100;
export function set_io_worker_launch_interval(v: number): number { return (io_worker_launch_interval = v); }

export let io_worker_queue_size: number = 64;
export function set_io_worker_queue_size(v: number): number { return (io_worker_queue_size = v); }

export let MyIoWorkerId: number = -1;
export function set_MyIoWorkerId(v: number): number { return (MyIoWorkerId = v); }

export let io_worker_submission_queue: PgAioWorkerSubmissionQueue = null;
export function set_io_worker_submission_queue(v: PgAioWorkerSubmissionQueue): PgAioWorkerSubmissionQueue { return (io_worker_submission_queue = v); }

export let io_worker_control: PgAioWorkerControl = null;
export function set_io_worker_control(v: PgAioWorkerControl): PgAioWorkerControl { return (io_worker_control = v); }

export function pgaio_workerset_initialize(set: Arr<bigint>): void {
  set[0] = 0n;
}

export function pgaio_workerset_is_empty(set: Arr<bigint>): boolean {
  return set[0] === 0n;
}

export function pgaio_workerset_singleton(worker: number): bigint {
  return BigInt(shl64(1, worker));
}

export function pgaio_workerset_all(set: Arr<bigint>): void {
  set[0] = 4294967295n;
}

export function pgaio_workerset_subtract(set1: Arr<bigint>, set2: Arr<bigint>): void {
  set1[0] = set1[0] & BigInt.asUintN(64, ~set2[0]);
}

export function pgaio_workerset_insert(set: Arr<bigint>, worker: number): void {
  set[0] = set[0] | pgaio_workerset_singleton(worker);
}

export function pgaio_workerset_remove(set: Arr<bigint>, worker: number): void {
  set[0] = set[0] & BigInt.asUintN(64, ~pgaio_workerset_singleton(worker));
}

export function pgaio_workerset_remove_lte(set: Arr<bigint>, worker: number): void {
  set[0] = set[0] & BigInt.asUintN(64, 18446744073709551615n << BigInt(worker + 1 & 63));
}

export function pgaio_workerset_get_highest(set: Arr<bigint>): number {
  return pg_leftmost_one_pos64(set[0]);
}

export function pgaio_workerset_get_lowest(set: Arr<bigint>): number {
  return pg_rightmost_one_pos64(set[0]);
}

export function pgaio_workerset_pop_lowest(set: Arr<bigint>): number {
  const worker: number = pgaio_workerset_get_lowest(set);
  pgaio_workerset_remove(set, worker);
  return worker;
}

export function pgaio_worker_shmem_request(arg: any): void {
  let size: number = 0;
  let queue_size: number = 0;
  // Round size up to next power of two so we can make a mask.
  queue_size = pg_nextpower2_32(io_worker_queue_size >>> 0) | 0;
  size = 12 /* sqes */ + 4 * queue_size;
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("AioWorkerSubmissionQueue"), size: signed64(size), ptr: viewRef(globalRef(() => io_worker_submission_queue, (v) => { io_worker_submission_queue = v; }, "ptr"), PgAioWorkerSubmissionQueue) }));
  size = 156;
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("AioWorkerControl"), size: signed64(size), ptr: viewRef(globalRef(() => io_worker_control, (v) => { io_worker_control = v; }, "ptr"), PgAioWorkerControl) }));
}

export function pgaio_worker_shmem_init(arg: any): void {
  let queue_size: number = 0;
  // Round size up like in pgaio_worker_shmem_request()
  queue_size = pg_nextpower2_32(io_worker_queue_size >>> 0) | 0;
  io_worker_submission_queue.size = queue_size >>> 0;
  io_worker_submission_queue.head = 0;
  io_worker_submission_queue.tail = 0;
  io_worker_control.grow = false;
  pgaio_workerset_initialize(refAt(io_worker_control, 16, "u64"));
  pgaio_workerset_initialize(refAt(io_worker_control, 8, "u64"));
  for (let i: number = 0; i < MAX_IO_WORKERS; ++i) {
    PgAioWorkerSlot.at(io_worker_control.workers, i).proc_number = -1;
  }
}

/** Tell postmaster that we think a new worker is needed. */
export function pgaio_worker_request_grow(): void {
  // Suppress useless signaling if we already know that we're at the
  // maximum.  This uses an unlocked read of nworkers, but that's OK for
  // this heuristic purpose.
  if (io_worker_control.nworkers >= io_max_workers) {
    return;
  }
  // Already requested?
  if (io_worker_control.grow) {
    return;
  }
  io_worker_control.grow = true;
  pg_memory_barrier();
  // If the postmaster has already been signaled, don't do it again until
  // the postmaster clears this flag.  There is no point in repeated signals
  // if grow is being set and cleared repeatedly while the postmaster is
  // waiting for io_worker_launch_interval, which it applies even to
  // canceled requests.
  if (io_worker_control.grow_signal_sent) {
    return;
  }
  io_worker_control.grow_signal_sent = true;
  pg_memory_barrier();
  SendPostmasterSignal(PMSIGNAL_IO_WORKER_GROW);
}

/** Cancel any request for a new worker, after observing an empty queue. */
export function pgaio_worker_cancel_grow(): void {
  if (!io_worker_control.grow) {
    return;
  }
  io_worker_control.grow = false;
  pg_memory_barrier();
}

/**
 * Called by the postmaster to check if a new worker has been requested (but
 * possibly canceled since).
 */
export function pgaio_worker_pm_test_grow_signal_sent(): boolean {
  pg_memory_barrier();
  return io_worker_control !== null && io_worker_control.grow_signal_sent;
}

/**
 * Called by the postmaster to check if a new worker has been requested and
 * not canceled since.
 */
export function pgaio_worker_pm_test_grow(): boolean {
  pg_memory_barrier();
  return io_worker_control !== null && io_worker_control.grow;
}

/** Called by the postmaster to clear the request for a new worker. */
export function pgaio_worker_pm_clear_grow_signal_sent(): void {
  if (io_worker_control === null) {
    return;
  }
  io_worker_control.grow = false;
  io_worker_control.grow_signal_sent = false;
  pg_memory_barrier();
}

export function pgaio_worker_choose_idle(only_workers_above: number): number {
  const workerset = [0n];
  let worker: number = 0;
  workerset[0] = io_worker_control.idle_workerset;
  if (only_workers_above >= 0) {
    pgaio_workerset_remove_lte(workerset, only_workers_above);
  }
  if (pgaio_workerset_is_empty(workerset)) {
    return -1;
  }
  // Find the lowest numbered idle worker and mark it not idle.
  worker = pgaio_workerset_get_lowest(workerset);
  pgaio_workerset_remove(refAt(io_worker_control, 8, "u64"), worker);
  return worker;
}

/**
 * Try to wake a worker by setting its latch, to tell it there are IOs to
 * process in the submission queue.
 */
export function pgaio_worker_wake(worker: number): void {
  let proc_number: ProcNumber = 0;
  // If the selected worker is concurrently exiting, then pgaio_worker_die()
  // had not yet removed it as of when we saw it in idle_workerset.  That's
  // OK, because it will wake all remaining workers to close wakeup-vs-exit
  // races: *someone* will see the queued IO.  If there are no workers
  // running, the postmaster will start a new one.
  proc_number = PgAioWorkerSlot.at(io_worker_control.workers, worker).proc_number;
  if (proc_number !== -1) {
    SetLatch(PGPROC.at(ProcGlobal.allProcs, proc_number).procLatch);
  }
}

/**
 * Try to wake a set of workers.  Used on pool change, to close races
 * described in the callers.
 */
export function pgaio_workerset_wake(workerset_in: bigint): void {
  const workerset = [workerset_in];
  while (!pgaio_workerset_is_empty(workerset)) {
    pgaio_worker_wake(pgaio_workerset_pop_lowest(workerset));
  }
}

export function pgaio_worker_submission_queue_insert(ioh: PgAioHandle): boolean {
  let queue: PgAioWorkerSubmissionQueue = null;
  let new_head: number = 0;
  queue = io_worker_submission_queue;
  new_head = ((queue.head + 1) >>> 0 & (queue.size - 1) >>> 0) >>> 0;
  if (new_head === queue.tail) {
    ereport(12, $c, 424, 'pgaio_worker_submission_queue_insert')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("io queue is full, at %u elements", io_worker_submission_queue.size));
    return false; // full
  }
  queue.sqes$put(queue.head, pgaio_io_get_id(ioh));
  queue.head = new_head;
  return true;
}

export function pgaio_worker_submission_queue_consume(): number {
  let queue: PgAioWorkerSubmissionQueue = null;
  let result: number = 0;
  queue = io_worker_submission_queue;
  if (queue.tail === queue.head) {
    return -1; // empty
  }
  result = queue.sqes$at(queue.tail);
  queue.tail = ((queue.tail + 1) >>> 0 & (queue.size - 1) >>> 0) >>> 0;
  return result;
}

export function pgaio_worker_submission_queue_depth(): number {
  let head: number = 0;
  let tail: number = 0;
  head = io_worker_submission_queue.head;
  tail = io_worker_submission_queue.tail;
  if (tail > head) {
    head = (head + io_worker_submission_queue.size) >>> 0;
  }
  return (head - tail) >>> 0;
}

export function pgaio_worker_needs_synchronous_execution(ioh: PgAioHandle): boolean {
  return !IsUnderPostmaster || (ioh.flags & PGAIO_HF_REFERENCES_LOCAL) !== 0 || !pgaio_io_can_reopen(ioh);
}

export function pgaio_worker_submit(num_staged_ios: number, staged_ios: Arr<PgAioHandle>): number {
  let synchronous_ios: Arr<PgAioHandle> = null;
  let nsync: number = 0;
  let worker: number = -1;
  for (let i: number = 0; i < num_staged_ios; i++) {
    pgaio_io_prepare_submit(staged_ios[i]);
  }
  if (LWLockConditionalAcquire(LWLockPadded.at(MainLWLockArray, 53).lock, LW_EXCLUSIVE)) {
    for (let i: number = 0; i < num_staged_ios; ++i) {
      if (!pgaio_worker_submission_queue_insert(staged_ios[i])) {
        // Do the rest synchronously. If the queue is full, give up
        // and do the rest synchronously. We're holding an exclusive
        // lock on the queue so nothing can consume entries.
        synchronous_ios = subArr(staged_ios, i);
        nsync = num_staged_ios - i;
        break;
      }
    }
    // Choose one worker to wake for this batch.
    worker = pgaio_worker_choose_idle(-1);
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 53).lock);
    // Wake up chosen worker.  It will wake peers if necessary.
    if (worker !== -1) {
      pgaio_worker_wake(worker);
    }
  } else {
    // do everything synchronously, no wakeup needed
    synchronous_ios = staged_ios;
    nsync = num_staged_ios;
  }
  // Run whatever is left synchronously.
  if (nsync > 0) {
    for (let i: number = 0; i < nsync; ++i) {
      pgaio_io_perform_synchronously(synchronous_ios[i]);
    }
  }
  return num_staged_ios;
}

/**
 * on_shmem_exit() callback that releases the worker's slot in
 * io_worker_control.
 */
export function pgaio_worker_die(code: number, arg: Datum): void {
  let notify_set: bigint = 0n;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 53).lock, LW_EXCLUSIVE);
  pgaio_workerset_remove(refAt(io_worker_control, 8, "u64"), MyIoWorkerId);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 53).lock);
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 57).lock, LW_EXCLUSIVE);
  PgAioWorkerSlot.at(io_worker_control.workers, MyIoWorkerId).proc_number = -1;
  pgaio_workerset_remove(refAt(io_worker_control, 16, "u64"), MyIoWorkerId);
  notify_set = io_worker_control.workerset;
  io_worker_control.nworkers--;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 57).lock);
  // Notify other workers on pool change.  This allows the new highest
  // worker to know that it is now the one that can time out, and closes a
  // wakeup-loss race described in pgaio_worker_wake().
  pgaio_workerset_wake(notify_set);
}

/**
 * Register the worker in shared memory, assign MyIoWorkerId and register a
 * shutdown callback to release registration.
 */
export function pgaio_worker_register(): void {
  const free_workerset = [0n];
  let old_workerset: bigint = 0n;
  MyIoWorkerId = -1;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 57).lock, LW_EXCLUSIVE);
  // Find lowest unused worker ID.
  pgaio_workerset_all(free_workerset);
  pgaio_workerset_subtract(free_workerset, refAt(io_worker_control, 16, "u64"));
  if (!pgaio_workerset_is_empty(free_workerset)) {
    MyIoWorkerId = pgaio_workerset_get_lowest(free_workerset);
  }
  if (MyIoWorkerId === -1) {
    throw elog(21, $c, 590, 'pgaio_worker_register')("couldn't find a free worker ID");
  }
  PgAioWorkerSlot.at(io_worker_control.workers, MyIoWorkerId).proc_number = MyProcNumber;
  old_workerset = io_worker_control.workerset;
  pgaio_workerset_insert(refAt(io_worker_control, 16, "u64"), MyIoWorkerId);
  io_worker_control.nworkers++;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 57).lock);
  // Notify other workers on pool change.  If we were the highest worker,
  // this allows the new highest worker to know that it can time out.
  pgaio_workerset_wake(old_workerset);
  on_shmem_exit(pgaio_worker_die, 0);
}

export function pgaio_worker_error_callback(arg: any): void {
  let owner: ProcNumber = 0;
  let owner_proc: PGPROC = null;
  let owner_pid: number = 0;
  const ioh: PgAioHandle = PgAioHandle.of(arg);
  if (ioh === null) {
    return;
  }
  owner = ioh.owner_procno;
  owner_proc = PGPROC.at(ProcGlobal.allProcs, owner);
  owner_pid = owner_proc.pid;
  errcontext_msg("I/O worker executing I/O on behalf of process %d", owner_pid);
}

/**
 * Check if this backend is allowed to time out, and thus should use a
 * non-infinite sleep time.  Only the highest-numbered worker is allowed to
 * time out, and only if the pool is above io_min_workers.  Serializing
 * timeouts keeps IDs in a range 0..N without gaps, and avoids undershooting
 * io_min_workers.
 *
 * The result is only instantaneously true and may be temporarily inconsistent
 * in different workers around transitions, but all workers are woken up on
 * pool size or GUC changes making the result eventually consistent.
 */
export function pgaio_worker_can_timeout(): boolean {
  const workerset = [0n];
  if (MyIoWorkerId < io_min_workers) {
    return false;
  }
  // Serialize against pool size changes.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 57).lock, LW_SHARED);
  workerset[0] = io_worker_control.workerset;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 57).lock);
  if (MyIoWorkerId !== pgaio_workerset_get_highest(workerset)) {
    return false;
  }
  return true;
}

export function IoWorkerMain(startup_data: any, startup_data_len: number): never {
  const local_sigjmp_buf = allocArray(__jmp_buf_tag, 1);
  let idle_timeout_abs: TimestampTz = 0n;
  let timeout_guc_used: number = 0;
  let error_ioh: PgAioHandle = null;
  const errcallback = new ErrorContextCallback();
  let error_errno: number = 0;
  const cmd = newBytes(128);
  let hist_ios: number = 0;
  let hist_wakeups: number = 0;
  AuxiliaryProcessMainCommon();
  pqsignal_be(SIGHUP, SignalHandlerForConfigReload);
  pqsignal_be(SIGINT, die); // to allow manually triggering worker restart
  // Ignore SIGTERM, will get explicit shutdown via SIGUSR2 later in the
  // shutdown sequence, similar to checkpointer.
  pqsignal_be(SIGTERM, intPtr(1) as any as any);
  // SIGQUIT handler was already set up by InitPostmasterChild
  pqsignal_be(SIGALRM, intPtr(1) as any as any);
  pqsignal_be(SIGPIPE, intPtr(1) as any as any);
  pqsignal_be(SIGUSR1, procsignal_sigusr1_handler);
  pqsignal_be(SIGUSR2, SignalHandlerForShutdownRequest);
  // also registers a shutdown callback to unregister
  pgaio_worker_register();
  pg_sprintf(cmd, "%d", MyIoWorkerId);
  set_ps_display(cmd);
  errcallback.callback = pgaio_worker_error_callback;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  // see PostgresMain()
  for (let $failed = false; ; ) {
    try {
      if ($failed) {
        set_error_context_stack(null);
        set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
        EmitErrorReport();
        // In the - very unlikely - case that the IO failed in a way that
        // raises an error we need to mark the IO as failed.
        //
        // Need to do just enough error recovery so that we can mark the IO as
        // failed and then exit (postmaster will start a new worker).
        LWLockReleaseAll();
        if (error_ioh !== null) {
          // should never fail without setting error_errno
          set_errno(error_errno);
          set_CritSectionCount((CritSectionCount + 1) >>> 0);
          pgaio_io_process_completion(error_ioh, -error_errno);
          set_CritSectionCount((CritSectionCount - 1) >>> 0);
        }
        proc_exit(1);
      }
      // We can now handle ereport(ERROR)
      set_PG_exception_stack(firstOf(local_sigjmp_buf));
      sigprocmask(SIG_SETMASK, UnBlockSig, null);
      while (ShutdownRequestPending === 0) {
        let io_index: number = 0;
        let worker: number = -1;
        let queue_depth: number = 0;
        let maybe_grow: boolean = false;
        // Try to get a job to do.
        //
        // The lwlock acquisition also provides the necessary memory barrier
        // to ensure that we don't see an outdated data in the handle.
        LWLockAcquire(LWLockPadded.at(MainLWLockArray, 53).lock, LW_EXCLUSIVE);
        if ((io_index = pgaio_worker_submission_queue_consume() >>> 0) === 4294967295) {
          // Nothing to do.  Mark self idle.
          pgaio_workerset_insert(refAt(io_worker_control, 8, "u64"), MyIoWorkerId);
        } else {
          // Got one.  Clear idle flag.
          pgaio_workerset_remove(refAt(io_worker_control, 8, "u64"), MyIoWorkerId);
          // See if we should wake up a higher numbered peer.  Only do that
          // if this worker is not receiving spurious wakeups itself.  The
          // intention is create a frontier beyond which idle workers stay
          // asleep.
          //
          // This heuristic tries to discover the useful wakeup propagation
          // chain length when IOs are very fast and workers wake up to find
          // that all IOs have already been taken.
          //
          // If we chose not to wake a worker when we ideally should have,
          // then the ratio will soon change to correct that.
          if (hist_wakeups <= hist_ios) {
            queue_depth = pgaio_worker_submission_queue_depth() | 0;
            if (queue_depth > 0) {
              // Choose a worker higher than me to wake.
              worker = pgaio_worker_choose_idle(MyIoWorkerId);
              if (worker === -1) {
                maybe_grow = true;
              }
            }
          }
        }
        LWLockRelease(LWLockPadded.at(MainLWLockArray, 53).lock);
        // Propagate wakeups.
        if (worker !== -1) {
          pgaio_worker_wake(worker);
        } else if (maybe_grow) {
          // We know there was at least one more item in the queue, and we
          // failed to find a higher-numbered idle worker to wake.  Now we
          // decide if we should try to start one more worker.
          //
          // We do this with a simple heuristic: is the queue depth greater
          // than the current number of workers?
          //
          // Consider the following situations:
          //
          // 1. The queue depth is constantly increasing, because IOs are
          // arriving faster than they can possibly be serviced.  It doesn't
          // matter much which threshold we choose, as we will surely hit
          // it.  Crossing the current worker count is a useful signal
          // because it's clearly too deep to avoid queuing latency already,
          // but still leaves a small window of opportunity to improve the
          // situation before the queue overflows.
          //
          // 2. The worker pool is keeping up, no latency is being
          // introduced and an extra worker would be a waste of resources.
          // Queue depth distributions tend to be heavily skewed, with long
          // tails of low probability spikes (due to submission clustering,
          // scheduling, jitter, stalls, noisy neighbors, etc).  We want a
          // number that is very unlikely to be triggered by an outlier, and
          // we bet that an exponential or similar distribution whose
          // outliers never reach this threshold must be almost entirely
          // concentrated at the low end.  If we do see a spike as big as
          // the worker count, we take it as a signal that the distribution
          // is surely too wide.
          //
          // On its own, this is an extremely crude signal.  When combined
          // with the wakeup propagation test that precedes it (but on its
          // own tends to overshoot) and io_worker_launch_interval, the
          // result is that we gradually test each pool size until we find
          // one that doesn't trigger further expansion, and then hold it
          // for at least io_worker_idle_timeout.
          //
          // XXX Perhaps ideas from queueing theory or control theory could
          // do a better job of this.
          // Read nworkers without lock for this heuristic purpose.
          if (queue_depth > io_worker_control.nworkers) {
            pgaio_worker_request_grow();
          }
        }
        if (io_index !== 4294967295) {
          let ioh: PgAioHandle = null;
          // Cancel timeout and update wakeup:work ratio.
          idle_timeout_abs = 0n;
          if (++hist_ios === PGAIO_WORKER_WAKEUP_RATIO_SATURATE) {
            hist_wakeups = Math.trunc(hist_wakeups / 2);
            hist_ios = Math.trunc(hist_ios / 2);
          }
          ioh = PgAioHandle.at(pgaio_ctl.io_handles, io_index);
          error_ioh = ioh;
          errcallback.arg = ioh;
          ereport(11, $c, 863, 'IoWorkerMain')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("io %-10d|op %-5s|target %-4s|state %-16s: worker %d processing IO", pgaio_io_get_id(ioh), pgaio_io_get_op_name(ioh), pgaio_io_get_target_name(ioh), pgaio_io_get_state_name(ioh), MyIoWorkerId));
          // Prevent interrupts between pgaio_io_reopen() and
          // pgaio_io_perform_synchronously() that otherwise could lead to
          // the FD getting closed in that window.
          set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
          // It's very unlikely, but possible, that reopen fails. E.g. due
          // to memory allocations failing or file permissions changing or
          // such.  In that case we need to fail the IO.
          //
          // There's not really a good errno we can report here.
          error_errno = ENOENT;
          pgaio_io_reopen(ioh);
          // To be able to exercise the reopen-fails path, allow injection
          // points to trigger a failure at this point.
          if (testing) {
            InjectionPointRun($("aio-worker-after-reopen"), ioh);
          }
          error_errno = 0;
          error_ioh = null;
          // As part of IO completion the buffer will be marked as NOACCESS,
          // until the buffer is pinned again - which never happens in io
          // workers. Therefore the next time there is IO for the same
          // buffer, the memory will be considered inaccessible. To avoid
          // that, explicitly allow access to the memory before reading data
          // into it.
          // We don't expect this to ever fail with ERROR or FATAL, no need
          // to keep error_ioh set to the IO.
          // pgaio_io_perform_synchronously() contains a critical section to
          // ensure we don't accidentally fail.
          pgaio_io_perform_synchronously(ioh);
          set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
          errcallback.arg = null;
        } else {
          let timeout_ms: number = 0;
          // Cancel new worker request if pending.
          pgaio_worker_cancel_grow();
          // Compute the remaining allowed idle time.
          if (io_worker_idle_timeout === -1) {
            // Never time out.
            timeout_ms = -1;
          } else {
            const now: TimestampTz = GetCurrentTimestamp();
            // If the GUC changes, reset timer.
            if (idle_timeout_abs !== 0n && io_worker_idle_timeout !== timeout_guc_used) {
              idle_timeout_abs = 0n;
            }
            // Only the highest-numbered worker can time out.
            if (pgaio_worker_can_timeout()) {
              if (idle_timeout_abs === 0n) {
                // I have just been promoted to the timeout worker, or
                // the GUC changed.  Compute new absolute time from
                // now.
                idle_timeout_abs = BigInt.asIntN(64, now + BigInt.asIntN(64, BigInt(io_worker_idle_timeout) * 1000n));
                timeout_guc_used = io_worker_idle_timeout;
              }
              timeout_ms = TimestampDifferenceMilliseconds(now, idle_timeout_abs) | 0;
            } else {
              // No timeout for me.
              idle_timeout_abs = 0n;
              timeout_ms = -1;
            }
          }
          if (WaitLatch(MyLatch, WL_LATCH_SET | WL_EXIT_ON_PM_DEATH | WL_TIMEOUT, timeout_ms, WAIT_EVENT_IO_WORKER_MAIN) === WL_TIMEOUT) {
            // WL_TIMEOUT
            if (pgaio_worker_can_timeout()) {
              if (GetCurrentTimestamp() >= idle_timeout_abs) {
                break;
              }
            }
          } else {
            // WL_LATCH_SET
            if (++hist_wakeups === PGAIO_WORKER_WAKEUP_RATIO_SATURATE) {
              hist_wakeups = Math.trunc(hist_wakeups / 2);
              hist_ios = Math.trunc(hist_ios / 2);
            }
          }
          ResetLatch(MyLatch);
        }
        CHECK_FOR_INTERRUPTS();
        if (ConfigReloadPending) {
          set_ConfigReloadPending(0);
          ProcessConfigFile(PGC_SIGHUP);
          // If io_max_workers has been decreased, exit highest first.
          if (MyIoWorkerId >= io_max_workers) {
            break;
          }
        }
      }
      set_error_context_stack(errcallback.previous);
      proc_exit(0);
      throw new Error('unreachable');
    } catch ($e) {
      caughtInMain($e);
      $failed = true;
    }
  }
}

export function pgaio_workers_enabled(): boolean {
  return io_method === IOMETHOD_WORKER;
}

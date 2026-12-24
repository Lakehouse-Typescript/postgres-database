// bgworker.c
//   POSTGRES pluggable background workers implementation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/postmaster/bgworker.c
import { ParallelWorkerMain } from '../access/transam/parallel.ts';
import { RepackWorkerMain } from '../commands/repack_worker.ts';
import { BlockSig, UnBlockSig } from '../libpq/pqsignal.ts';
import { MyBgworkerEntry, PostmasterMarkPIDForWorkerNotify, set_MyBgworkerEntry } from './postmaster.ts';
import { ParallelApplyWorkerMain } from '../replication/logical/applyparallelworker.ts';
import { ApplyLauncherMain } from '../replication/logical/launcher.ts';
import { SequenceSyncWorkerMain } from '../replication/logical/sequencesync.ts';
import { TableSyncWorkerMain } from '../replication/logical/tablesync.ts';
import { ApplyWorkerMain } from '../replication/logical/worker.ts';
import { proc_exit } from '../storage/ipc/ipc.ts';
import { ResetLatch, WaitLatch } from '../storage/ipc/latch.ts';
import { SendPostmasterSignal } from '../storage/ipc/pmsignal.ts';
import { BackendPidGetProcWithLock } from '../storage/ipc/procarray.ts';
import { procsignal_sigusr1_handler } from '../storage/ipc/procsignal.ts';
import { ShmemRequestStructWithOpts } from '../storage/ipc/shmem.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../storage/lmgr/lwlock.ts';
import { InitProcess } from '../storage/lmgr/proc.ts';
import { FloatExceptionHandler, PostAuthDelay, StatementCancelHandler, die } from '../tcop/postgres.ts';
import { ascii_safe_strlcpy } from '../utils/adt/ascii.ts';
import { EmitErrorReport, errcode, errdetail_plural, errhint, errmsg, errmsg_internal, set_error_context_stack } from '../utils/error/elog.ts';
import { load_external_function } from '../utils/fmgr/dfmgr.ts';
import { InterruptHoldoffCount, IsPostmasterEnvironment, IsUnderPostmaster, MyLatch, max_parallel_workers, max_worker_processes, set_InterruptHoldoffCount } from '../utils/init/globals.ts';
import { Mode, process_shared_preload_libraries_in_progress, set_Mode } from '../utils/init/miscinit.ts';
import { BaseInit, InitPostgres } from '../utils/init/postinit.ts';
import { init_ps_display } from '../utils/misc/ps_status.ts';
import { InitializeTimeouts } from '../utils/misc/timeout.ts';
import { MemoryContextDelete, PostmasterContext, TopMemoryContext, add_size, mul_size, set_PostmasterContext } from '../utils/mmgr/mcxt.ts';
import { USECS_PER_DAY } from '../../include/datatype/timestamp.ts';
import { dlist_head, dlist_iter, dlist_mutable_iter } from '../../include/lib/ilist.ts';
import { dlist_delete, dlist_push_head } from '../../include/lib/ilist.inline.ts';
import { INIT_PG_OVERRIDE_ALLOW_CONNS, INIT_PG_OVERRIDE_ROLE_LOGIN, InitProcessing, InvalidPid, NormalProcessing } from '../../include/miscadmin.ts';
import { MAXPGPATH } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { BGWH_NOT_YET_STARTED, BGWH_POSTMASTER_DIED, BGWH_STARTED, BGWH_STOPPED, BGWORKER_BACKEND_DATABASE_CONNECTION, BGWORKER_BYPASS_ALLOWCONN, BGWORKER_BYPASS_ROLELOGINCHECK, BGWORKER_CLASS_PARALLEL, BGWORKER_INTERRUPTIBLE, BGWORKER_SHMEM_ACCESS, BGW_EXTRALEN, BGW_MAXLEN, BGW_NEVER_RESTART, BackgroundWorker, BgWorkerStart_PostmasterStart } from '../../include/postmaster/bgworker.ts';
import { RegisteredBgWorker } from '../../include/postmaster/bgworker_internals.ts';
import { LWLockPadded, LW_EXCLUSIVE, LW_SHARED } from '../../include/storage/lwlock.ts';
import { PMSIGNAL_BACKGROUND_WORKER_CHANGE } from '../../include/storage/pmsignal.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../include/storage/shmem.ts';
import { WL_LATCH_SET, WL_POSTMASTER_DEATH } from '../../include/storage/waiteventset.ts';
import { SIGCHLD, SIGFPE, SIGHUP, SIGINT, SIGPIPE, SIGTERM, SIGUSR1, SIGUSR2, SIG_SETMASK, __jmp_buf_tag } from '../../include/system.ts';
import { ERROR, LOG } from '../../include/utils/elog.ts';
import { WAIT_EVENT_BGWORKER_SHUTDOWN, WAIT_EVENT_BGWORKER_STARTUP } from '../../include/utils/wait_event_types.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, View, allocArray, allocator, asView, containerOf, copyAs, elemAt, fill, firstOf, globalRef, intPtr, memcpy, newBytes, numbers, reserve, reserved, samePtr, setArr, signed64, struct, structArray, typed, viewRef } from '../../runtime/c.ts';
import { caughtInMain, elog, ereport, set_PG_exception_stack } from '../../runtime/error.ts';
import { strcmp, strcpy } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS, kill, pg_memory_barrier, pg_read_barrier, pg_usleep, pg_write_barrier, pqsignal_be, sigprocmask } from '../../runtime/process.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { BgwHandleStatus, bgworker_main_type } from '../../include/postmaster/bgworker.ts';
import type { PGPROC } from '../../include/storage/proc.ts';

/**
 * BackgroundWorkerSlots exist in shared memory and can be accessed (via
 * the BackgroundWorkerArray) by both the postmaster and by regular backends.
 * However, the postmaster cannot take locks, even spinlocks, because this
 * might allow it to crash or become wedged if shared memory gets corrupted.
 * Such an outcome is intolerable.  Therefore, we need a lockless protocol
 * for coordinating access to this data.
 *
 * The 'in_use' flag is used to hand off responsibility for the slot between
 * the postmaster and the rest of the system.  When 'in_use' is false,
 * the postmaster will ignore the slot entirely, except for the 'in_use' flag
 * itself, which it may read.  In this state, regular backends may modify the
 * slot.  Once a backend sets 'in_use' to true, the slot becomes the
 * responsibility of the postmaster.  Regular backends may no longer modify it,
 * but the postmaster may examine it.  Thus, a backend initializing a slot
 * must fully initialize the slot - and insert a write memory barrier - before
 * marking it as in use.
 *
 * As an exception, however, even when the slot is in use, regular backends
 * may set the 'terminate' flag for a slot, telling the postmaster not
 * to restart it.  Once the background worker is no longer running, the slot
 * will be released for reuse.
 *
 * In addition to coordinating with the postmaster, backends modifying this
 * data structure must coordinate with each other.  Since they can take locks,
 * this is straightforward: any backend wishing to manipulate a slot must
 * take BackgroundWorkerLock in exclusive mode.  Backends wishing to read
 * data that might get concurrently modified by other backends should take
 * this lock in shared mode.  No matter what, backends reading this data
 * structure must be able to tolerate concurrent modifications by the
 * postmaster.
 */
export class BackgroundWorkerSlot extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get in_use(): boolean { return this.$m.getBool(this.$o); }
  set in_use(v: boolean) { this.$m.setBool(this.$o, v); }
  get terminate(): boolean { return this.$m.getBool(this.$o + 1); }
  set terminate(v: boolean) { this.$m.setBool(this.$o + 1, v); }
  /** InvalidPid = not started yet; 0 = dead */
  get pid(): number { return this.$m.getI32(this.$o + 4); }
  set pid(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** incremented when slot is recycled */
  get generation(): bigint { return this.$m.getU64(this.$o + 8); }
  set generation(v: bigint) { this.$m.setU64(this.$o + 8, v); }
  get worker(): BackgroundWorker { return new BackgroundWorker(this.$m, this.$o + 16); }
  set worker(v: BackgroundWorker) { this.worker.$set(v); }
  static of(p: any): BackgroundWorkerSlot { return p === null || p.constructor === BackgroundWorkerSlot ? p : p.$m !== undefined ? new BackgroundWorkerSlot(p.$m, p.$o) : asView(BackgroundWorkerSlot, p); }
  static at(p: Ptr, i: number): BackgroundWorkerSlot { return new BackgroundWorkerSlot(p.$m, p.$o + i * 1488); }
  static from(p: Ptr, n: number): BackgroundWorkerSlot { return new BackgroundWorkerSlot(p.$m, p.$o + n); }
  static alloc(n: number = 1488): BackgroundWorkerSlot { const o = reserve(n); return new BackgroundWorkerSlot(reserved, o); }
  static palloc(n: number = 1488): BackgroundWorkerSlot { const o = allocator.take(allocator.current(), n); return new BackgroundWorkerSlot(reserved, o); }
  static $size = 1488;
}

/**
 * In order to limit the total number of parallel workers (according to
 * max_parallel_workers GUC), we maintain the number of active parallel
 * workers.  Since the postmaster cannot take locks, two variables are used for
 * this purpose: the number of registered parallel workers (modified by the
 * backends, protected by BackgroundWorkerLock) and the number of terminated
 * parallel workers (modified only by the postmaster, lockless).  The active
 * number of parallel workers is the number of registered workers minus the
 * terminated ones.  These counters can of course overflow, but it's not
 * important here since the subtraction will still give the right number.
 */
export class BackgroundWorkerArray extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get total_slots(): number { return this.$m.getI32(this.$o); }
  set total_slots(v: number) { this.$m.setI32(this.$o, v); }
  get parallel_register_count(): number { return this.$m.getU32(this.$o + 4); }
  set parallel_register_count(v: number) { this.$m.setU32(this.$o + 4, v); }
  get parallel_terminate_count(): number { return this.$m.getU32(this.$o + 8); }
  set parallel_terminate_count(v: number) { this.$m.setU32(this.$o + 8, v); }
  get slot(): BackgroundWorkerSlot { return new BackgroundWorkerSlot(this.$m, this.$o + 16); }
  set slot(v: BackgroundWorkerSlot) { setArr(this.slot, v, -1); }
  static of(p: any): BackgroundWorkerArray { return p === null || p.constructor === BackgroundWorkerArray ? p : p.$m !== undefined ? new BackgroundWorkerArray(p.$m, p.$o) : asView(BackgroundWorkerArray, p); }
  static at(p: Ptr, i: number): BackgroundWorkerArray { return new BackgroundWorkerArray(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): BackgroundWorkerArray { return new BackgroundWorkerArray(p.$m, p.$o + n); }
  static alloc(n: number = 16): BackgroundWorkerArray { const o = reserve(n); return new BackgroundWorkerArray(reserved, o); }
  static palloc(n: number = 16): BackgroundWorkerArray { const o = allocator.take(allocator.current(), n); return new BackgroundWorkerArray(reserved, o); }
  static $size = 16;
}

export class BackgroundWorkerHandle extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get slot(): number { return this.$m.getI32(this.$o); }
  set slot(v: number) { this.$m.setI32(this.$o, v); }
  get generation(): bigint { return this.$m.getU64(this.$o + 8); }
  set generation(v: bigint) { this.$m.setU64(this.$o + 8, v); }
  static of(p: any): BackgroundWorkerHandle { return p === null || p.constructor === BackgroundWorkerHandle ? p : p.$m !== undefined ? new BackgroundWorkerHandle(p.$m, p.$o) : asView(BackgroundWorkerHandle, p); }
  static at(p: Ptr, i: number): BackgroundWorkerHandle { return new BackgroundWorkerHandle(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): BackgroundWorkerHandle { return new BackgroundWorkerHandle(p.$m, p.$o + n); }
  static alloc(n: number = 16): BackgroundWorkerHandle { const o = reserve(n); return new BackgroundWorkerHandle(reserved, o); }
  static palloc(n: number = 16): BackgroundWorkerHandle { const o = allocator.take(allocator.current(), n); return new BackgroundWorkerHandle(reserved, o); }
  static $size = 16;
}

/**
 * List of internal background worker entry points.  We need this for
 * reasons explained in LookupBackgroundWorkerFunction(), below.
 */
export class Anon_bgworker_c_126 extends Struct {
  fn_name: Ptr = null;
  fn_addr: bgworker_main_type = null;
  $copy(s: any): void { this.fn_name = s.fn_name; this.fn_addr = s.fn_addr; }
  $clear(): void { this.fn_name = null; this.fn_addr = null; }
  static at(p: Anon_bgworker_c_126, i: number): Anon_bgworker_c_126 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["fn_name", 0, "ptr", 0], ["fn_addr", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'bgworker.c';

// The postmaster's list of registered background workers, in private memory.
export const BackgroundWorkerList: dlist_head = new dlist_head();
fill(BackgroundWorkerList, { prev: BackgroundWorkerList, next: BackgroundWorkerList });

// BackgroundWorkerSlots exist in shared memory and can be accessed (via
// the BackgroundWorkerArray) by both the postmaster and by regular backends.
// However, the postmaster cannot take locks, even spinlocks, because this
// might allow it to crash or become wedged if shared memory gets corrupted.
// Such an outcome is intolerable.  Therefore, we need a lockless protocol
// for coordinating access to this data.
//
// The 'in_use' flag is used to hand off responsibility for the slot between
// the postmaster and the rest of the system.  When 'in_use' is false,
// the postmaster will ignore the slot entirely, except for the 'in_use' flag
// itself, which it may read.  In this state, regular backends may modify the
// slot.  Once a backend sets 'in_use' to true, the slot becomes the
// responsibility of the postmaster.  Regular backends may no longer modify it,
// but the postmaster may examine it.  Thus, a backend initializing a slot
// must fully initialize the slot - and insert a write memory barrier - before
// marking it as in use.
//
// As an exception, however, even when the slot is in use, regular backends
// may set the 'terminate' flag for a slot, telling the postmaster not
// to restart it.  Once the background worker is no longer running, the slot
// will be released for reuse.
//
// In addition to coordinating with the postmaster, backends modifying this
// data structure must coordinate with each other.  Since they can take locks,
// this is straightforward: any backend wishing to manipulate a slot must
// take BackgroundWorkerLock in exclusive mode.  Backends wishing to read
// data that might get concurrently modified by other backends should take
// this lock in shared mode.  No matter what, backends reading this data
// structure must be able to tolerate concurrent modifications by the
// postmaster.
// InvalidPid = not started yet; 0 = dead
// incremented when slot is recycled
// In order to limit the total number of parallel workers (according to
// max_parallel_workers GUC), we maintain the number of active parallel
// workers.  Since the postmaster cannot take locks, two variables are used for
// this purpose: the number of registered parallel workers (modified by the
// backends, protected by BackgroundWorkerLock) and the number of terminated
// parallel workers (modified only by the postmaster, lockless).  The active
// number of parallel workers is the number of registered workers minus the
// terminated ones.  These counters can of course overflow, but it's not
// important here since the subtraction will still give the right number.
export let BackgroundWorkerData: BackgroundWorkerArray = null;
export function set_BackgroundWorkerData(v: BackgroundWorkerArray): BackgroundWorkerArray { return (BackgroundWorkerData = v); }

export const BackgroundWorkerShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: BackgroundWorkerShmemRequest, init_fn: BackgroundWorkerShmemInit });

// List of internal background worker entry points.  We need this for
// reasons explained in LookupBackgroundWorkerFunction(), below.
export const InternalBGWorkers: Anon_bgworker_c_126[] = structArray(Anon_bgworker_c_126, 7, [{ fn_name: $("ApplyLauncherMain"), fn_addr: ApplyLauncherMain }, { fn_name: $("ApplyWorkerMain"), fn_addr: ApplyWorkerMain }, { fn_name: $("ParallelApplyWorkerMain"), fn_addr: ParallelApplyWorkerMain }, { fn_name: $("ParallelWorkerMain"), fn_addr: ParallelWorkerMain }, { fn_name: $("RepackWorkerMain"), fn_addr: RepackWorkerMain }, { fn_name: $("SequenceSyncWorkerMain"), fn_addr: SequenceSyncWorkerMain }, { fn_name: $("TableSyncWorkerMain"), fn_addr: TableSyncWorkerMain }]);

// Private functions.

/** Register shared memory needed for background workers. */
export function BackgroundWorkerShmemRequest(arg: any): void {
  let size: number = 0;
  // Array of workers is variably sized.
  size = 16 /* slot */;
  size = add_size(size, mul_size(max_worker_processes, BackgroundWorkerSlot.$size));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Background Worker Data"), size: signed64(size), ptr: viewRef(globalRef(() => BackgroundWorkerData, (v) => { BackgroundWorkerData = v; }, "ptr"), BackgroundWorkerArray) }));
}

/** Initialize shared memory for background workers. */
export function BackgroundWorkerShmemInit(arg: any): void {
  let slotno: number = 0;
  BackgroundWorkerData.total_slots = max_worker_processes;
  BackgroundWorkerData.parallel_register_count = 0;
  BackgroundWorkerData.parallel_terminate_count = 0;
  const iter = new dlist_iter();
  // Copy contents of worker list into shared memory.  Record the shared
  // memory slot assigned to each worker.  This ensures a 1-to-1
  // correspondence between the postmaster's private list and the array in
  // shared memory.
  for (iter.end = BackgroundWorkerList, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const slot: BackgroundWorkerSlot = BackgroundWorkerSlot.at(BackgroundWorkerData.slot, slotno);
    let rw: RegisteredBgWorker = null;
    rw = containerOf(iter.cur, RegisteredBgWorker, 1496);
    slot.in_use = true;
    slot.terminate = false;
    slot.pid = InvalidPid;
    slot.generation = 0n;
    rw.rw_shmem_slot = slotno;
    rw.rw_worker.bgw_notify_pid = 0; // might be reinit after crash
    memcpy(slot.worker, rw.rw_worker, BackgroundWorker.$size);
    ++slotno;
  }
  // Mark any remaining slots as not in use.
  while (slotno < max_worker_processes) {
    const slot: BackgroundWorkerSlot = BackgroundWorkerSlot.at(BackgroundWorkerData.slot, slotno);
    slot.in_use = false;
    ++slotno;
  }
}

/**
 * Search the postmaster's backend-private list of RegisteredBgWorker objects
 * for the one that maps to the given slot number.
 */
export function FindRegisteredWorkerBySlotNumber(slotno: number): RegisteredBgWorker {
  const iter = new dlist_iter();
  for (iter.end = BackgroundWorkerList, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    let rw: RegisteredBgWorker = null;
    rw = containerOf(iter.cur, RegisteredBgWorker, 1496);
    if (rw.rw_shmem_slot === slotno) {
      return rw;
    }
  }
  return null;
}

/**
 * Notice changes to shared memory made by other backends.
 * Accept new worker requests only if allow_new_workers is true.
 *
 * This code runs in the postmaster, so we must be very careful not to assume
 * that shared memory contents are sane.  Otherwise, a rogue backend could
 * take out the postmaster.
 */
export function BackgroundWorkerStateChange(allow_new_workers: boolean): void {
  let slotno: number = 0;
  // The total number of slots stored in shared memory should match our
  // notion of max_worker_processes.  If it does not, something is very
  // wrong.  Further down, we always refer to this value as
  // max_worker_processes, in case shared memory gets corrupted while we're
  // looping.
  if (max_worker_processes !== BackgroundWorkerData.total_slots) {
    ereport(15, $c, 276, 'BackgroundWorkerStateChange')?.(errmsg("inconsistent background worker state (\"max_worker_processes\"=%d, total slots=%d)", max_worker_processes, BackgroundWorkerData.total_slots));
    return;
  }
  // Iterate through slots, looking for newly-registered workers or workers
  // who must die.
  for (slotno = 0; slotno < max_worker_processes; ++slotno) {
    const slot: BackgroundWorkerSlot = BackgroundWorkerSlot.at(BackgroundWorkerData.slot, slotno);
    let rw: RegisteredBgWorker = null;
    if (!slot.in_use) {
      continue;
    }
    // Make sure we don't see the in_use flag before the updated slot
    // contents.
    pg_read_barrier();
    // See whether we already know about this worker.
    rw = FindRegisteredWorkerBySlotNumber(slotno);
    if (rw !== null) {
      // In general, the worker data can't change after it's initially
      // registered.  However, someone can set the terminate flag.
      if (slot.terminate && !rw.rw_terminate) {
        rw.rw_terminate = true;
        if (rw.rw_pid !== 0) {
          kill(rw.rw_pid, SIGTERM);
        } else {
          // Report never-started, now-terminated worker as dead.
          ReportBackgroundWorkerPID(rw);
        }
      }
      continue;
    }
    // If we aren't allowing new workers, then immediately mark it for
    // termination; the next stanza will take care of cleaning it up.
    // Doing this ensures that any process waiting for the worker will get
    // awoken, even though the worker will never be allowed to run.
    if (!allow_new_workers) {
      slot.terminate = true;
    }
    // If the worker is marked for termination, we don't need to add it to
    // the registered workers list; we can just free the slot. However, if
    // bgw_notify_pid is set, the process that registered the worker may
    // need to know that we've processed the terminate request, so be sure
    // to signal it.
    if (slot.terminate) {
      let notify_pid: number = 0;
      // We need a memory barrier here to make sure that the load of
      // bgw_notify_pid and the update of parallel_terminate_count
      // complete before the store to in_use.
      notify_pid = slot.$m.getI32(slot.$o + 1480 /* worker.bgw_notify_pid */);
      if ((slot.$m.getI32(slot.$o + 208 /* worker.bgw_flags */) & BGWORKER_CLASS_PARALLEL) !== 0) {
        BackgroundWorkerData.parallel_terminate_count = (BackgroundWorkerData.parallel_terminate_count + 1) >>> 0;
      }
      slot.pid = 0;
      pg_memory_barrier();
      slot.in_use = false;
      if (notify_pid !== 0) {
        kill(notify_pid, SIGUSR1);
      }
      continue;
    }
    // Copy the registration data into the registered workers list.
    rw = new RegisteredBgWorker();
    if (rw === null) {
      ereport(15, $c, 370, 'BackgroundWorkerStateChange')?.(errcode(8389), errmsg("out of memory"));
      return;
    }
    // Copy strings in a paranoid way.  If shared memory is corrupted, the
    // source data might not even be NUL-terminated.
    ascii_safe_strlcpy(rw.rw_worker.bgw_name, slot.worker.bgw_name, BGW_MAXLEN);
    ascii_safe_strlcpy(rw.rw_worker.bgw_type, slot.worker.bgw_type, BGW_MAXLEN);
    ascii_safe_strlcpy(rw.rw_worker.bgw_library_name, slot.worker.bgw_library_name, MAXPGPATH);
    ascii_safe_strlcpy(rw.rw_worker.bgw_function_name, slot.worker.bgw_function_name, BGW_MAXLEN);
    // Copy various fixed-size fields.
    //
    // flags, start_time, and restart_time are examined by the postmaster,
    // but nothing too bad will happen if they are corrupted.  The
    // remaining fields will only be examined by the child process.  It
    // might crash, but we won't.
    rw.rw_worker.bgw_flags = slot.$m.getI32(slot.$o + 208 /* worker.bgw_flags */);
    rw.rw_worker.bgw_start_time = slot.$m.getI32(slot.$o + 212 /* worker.bgw_start_time */);
    rw.rw_worker.bgw_restart_time = slot.$m.getI32(slot.$o + 216 /* worker.bgw_restart_time */);
    rw.rw_worker.bgw_main_arg = slot.worker.bgw_main_arg;
    memcpy(rw.rw_worker.bgw_extra, slot.worker.bgw_extra, BGW_EXTRALEN);
    // Copy the PID to be notified about state changes, but only if the
    // postmaster knows about a backend with that PID.  It isn't an error
    // if the postmaster doesn't know about the PID, because the backend
    // that requested the worker could have died (or been killed) just
    // after doing so.  Nonetheless, at least until we get some experience
    // with how this plays out in the wild, log a message at a relative
    // high debug level.
    rw.rw_worker.bgw_notify_pid = slot.$m.getI32(slot.$o + 1480 /* worker.bgw_notify_pid */);
    if (!PostmasterMarkPIDForWorkerNotify(rw.rw_worker.bgw_notify_pid)) {
      elog(14, $c, 415, 'BackgroundWorkerStateChange')?.("worker notification PID %d is not valid", rw.rw_worker.bgw_notify_pid);
      rw.rw_worker.bgw_notify_pid = 0;
    }
    // Initialize postmaster bookkeeping.
    rw.rw_pid = 0;
    rw.rw_crashed_at = 0n;
    rw.rw_shmem_slot = slotno;
    rw.rw_terminate = false;
    // Log it!
    ereport(14, $c, 427, 'BackgroundWorkerStateChange')?.(errmsg_internal("registering background worker \"%s\"", rw.rw_worker.bgw_name));
    dlist_push_head(BackgroundWorkerList, rw.rw_lnode);
  }
}

/**
 * Forget about a background worker that's no longer needed.
 *
 * NOTE: The entry is unlinked from BackgroundWorkerList.  If the caller is
 * iterating through it, better use a mutable iterator!
 *
 * Caller is responsible for notifying bgw_notify_pid, if appropriate.
 *
 * This function must be invoked only in the postmaster.
 */
export function ForgetBackgroundWorker(rw: RegisteredBgWorker): void {
  let slot: BackgroundWorkerSlot = null;
  slot = BackgroundWorkerSlot.at(BackgroundWorkerData.slot, rw.rw_shmem_slot);
  // We need a memory barrier here to make sure that the update of
  // parallel_terminate_count completes before the store to in_use.
  if ((rw.rw_worker.bgw_flags & BGWORKER_CLASS_PARALLEL) !== 0) {
    BackgroundWorkerData.parallel_terminate_count = (BackgroundWorkerData.parallel_terminate_count + 1) >>> 0;
  }
  pg_memory_barrier();
  slot.in_use = false;
  ereport(14, $c, 464, 'ForgetBackgroundWorker')?.(errmsg_internal("unregistering background worker \"%s\"", rw.rw_worker.bgw_name));
  dlist_delete(rw.rw_lnode);
  pfree(rw);
}

/**
 * Report the PID of a newly-launched background worker in shared memory.
 *
 * This function should only be called from the postmaster.
 */
export function ReportBackgroundWorkerPID(rw: RegisteredBgWorker): void {
  let slot: BackgroundWorkerSlot = null;
  slot = BackgroundWorkerSlot.at(BackgroundWorkerData.slot, rw.rw_shmem_slot);
  slot.pid = rw.rw_pid;
  if (rw.rw_worker.bgw_notify_pid !== 0) {
    kill(rw.rw_worker.bgw_notify_pid, SIGUSR1);
  }
}

/**
 * Report that the PID of a background worker is now zero because a
 * previously-running background worker has exited.
 *
 * NOTE: The entry may be unlinked from BackgroundWorkerList.  If the caller
 * is iterating through it, better use a mutable iterator!
 *
 * This function should only be called from the postmaster.
 */
export function ReportBackgroundWorkerExit(rw: RegisteredBgWorker): void {
  let slot: BackgroundWorkerSlot = null;
  let notify_pid: number = 0;
  slot = BackgroundWorkerSlot.at(BackgroundWorkerData.slot, rw.rw_shmem_slot);
  slot.pid = rw.rw_pid;
  notify_pid = rw.rw_worker.bgw_notify_pid;
  // If this worker is slated for deregistration, do that before notifying
  // the process which started it.  Otherwise, if that process tries to
  // reuse the slot immediately, it might not be available yet.  In theory
  // that could happen anyway if the process checks slot->pid at just the
  // wrong moment, but this makes the window narrower.
  if (rw.rw_terminate || rw.rw_worker.bgw_restart_time === BGW_NEVER_RESTART) {
    ForgetBackgroundWorker(rw);
  }
  if (notify_pid !== 0) {
    kill(notify_pid, SIGUSR1);
  }
}

/**
 * Cancel SIGUSR1 notifications for a PID belonging to an exiting backend.
 *
 * This function should only be called from the postmaster.
 */
export function BackgroundWorkerStopNotifications(pid: number): void {
  const iter = new dlist_iter();
  for (iter.end = BackgroundWorkerList, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    let rw: RegisteredBgWorker = null;
    rw = containerOf(iter.cur, RegisteredBgWorker, 1496);
    if (rw.rw_worker.bgw_notify_pid === pid) {
      rw.rw_worker.bgw_notify_pid = 0;
    }
  }
}

/**
 * Cancel any not-yet-started worker requests that have waiting processes.
 *
 * This is called during a normal ("smart" or "fast") database shutdown.
 * After this point, no new background workers will be started, so anything
 * that might be waiting for them needs to be kicked off its wait.  We do
 * that by canceling the bgworker registration entirely, which is perhaps
 * overkill, but since we're shutting down it does not matter whether the
 * registration record sticks around.
 *
 * This function should only be called from the postmaster.
 */
export function ForgetUnstartedBackgroundWorkers(): void {
  const iter = new dlist_mutable_iter();
  for (iter.end = BackgroundWorkerList, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    let rw: RegisteredBgWorker = null;
    let slot: BackgroundWorkerSlot = null;
    rw = containerOf(iter.cur, RegisteredBgWorker, 1496);
    slot = BackgroundWorkerSlot.at(BackgroundWorkerData.slot, rw.rw_shmem_slot);
    // If it's not yet started, and there's someone waiting ...
    if (slot.pid === InvalidPid && rw.rw_worker.bgw_notify_pid !== 0) {
      // ... then zap it, and notify the waiter
      const notify_pid: number = rw.rw_worker.bgw_notify_pid;
      ForgetBackgroundWorker(rw);
      if (notify_pid !== 0) {
        kill(notify_pid, SIGUSR1);
      }
    }
  }
}

/**
 * Reset background worker crash state.
 *
 * We assume that, after a crash-and-restart cycle, background workers without
 * the never-restart flag should be restarted immediately, instead of waiting
 * for bgw_restart_time to elapse.  On the other hand, workers with that flag
 * should be forgotten immediately, since we won't ever restart them.
 *
 * This function should only be called from the postmaster.
 */
export function ResetBackgroundWorkerCrashTimes(): void {
  const iter = new dlist_mutable_iter();
  for (iter.end = BackgroundWorkerList, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    let rw: RegisteredBgWorker = null;
    rw = containerOf(iter.cur, RegisteredBgWorker, 1496);
    if (rw.rw_worker.bgw_restart_time === BGW_NEVER_RESTART) {
      // Workers marked BGW_NEVER_RESTART shouldn't get relaunched after
      // the crash, so forget about them.  (If we wait until after the
      // crash to forget about them, and they are parallel workers,
      // parallel_terminate_count will get incremented after we've
      // already zeroed parallel_register_count, which would be bad.)
      ForgetBackgroundWorker(rw);
    } else {
      // The accounting which we do via parallel_register_count and
      // parallel_terminate_count would get messed up if a worker marked
      // parallel could survive a crash and restart cycle. All such
      // workers should be marked BGW_NEVER_RESTART, and thus control
      // should never reach this branch.
      // Allow this worker to be restarted immediately after we finish
      // resetting.
      rw.rw_crashed_at = 0n;
      rw.rw_pid = 0;
      // If there was anyone waiting for it, they're history.
      rw.rw_worker.bgw_notify_pid = 0;
    }
  }
}

/**
 * Complain about the BackgroundWorker definition using error level elevel.
 * Return true if it looks ok, false if not (unless elevel >= ERROR, in
 * which case we won't return at all in the not-OK case).
 */
export function SanityCheckBackgroundWorker(worker: BackgroundWorker, elevel: number): boolean {
  // sanity check for flags
  // We used to support workers not connected to shared memory, but don't
  // anymore. Thus this is a required flag now. We're not removing the flag
  // for compatibility reasons and because the flag still provides some
  // signal when reading code.
  if ((worker.bgw_flags & BGWORKER_SHMEM_ACCESS) === 0) {
    ereport(elevel, $c, 661, 'SanityCheckBackgroundWorker')?.(errcode(50856066), errmsg("background worker \"%s\": background workers without shared memory access are not supported", worker.bgw_name));
    return false;
  }
  if (worker.bgw_flags & BGWORKER_BACKEND_DATABASE_CONNECTION) {
    if (worker.bgw_start_time === BgWorkerStart_PostmasterStart) {
      ereport(elevel, $c, 672, 'SanityCheckBackgroundWorker')?.(errcode(50856066), errmsg("background worker \"%s\": cannot request database access if starting at postmaster start", worker.bgw_name));
      return false;
    }
    // XXX other checks?
  }
  // Interruptible workers require a database connection
  if ((worker.bgw_flags & BGWORKER_INTERRUPTIBLE) !== 0 && (worker.bgw_flags & BGWORKER_BACKEND_DATABASE_CONNECTION) === 0) {
    ereport(elevel, $c, 686, 'SanityCheckBackgroundWorker')?.(errcode(50856066), errmsg("background worker \"%s\": cannot make background workers interruptible without database access", worker.bgw_name));
    return false;
  }
  if (worker.bgw_restart_time < 0 && worker.bgw_restart_time !== BGW_NEVER_RESTART || worker.bgw_restart_time > Math.trunc(USECS_PER_DAY / 1000)) {
    ereport(elevel, $c, 697, 'SanityCheckBackgroundWorker')?.(errcode(50856066), errmsg("background worker \"%s\": invalid restart interval", worker.bgw_name));
    return false;
  }
  // Parallel workers may not be configured for restart, because the
  // parallel_register_count/parallel_terminate_count accounting can't
  // handle parallel workers lasting through a crash-and-restart cycle.
  if (worker.bgw_restart_time !== BGW_NEVER_RESTART && (worker.bgw_flags & BGWORKER_CLASS_PARALLEL) !== 0) {
    ereport(elevel, $c, 712, 'SanityCheckBackgroundWorker')?.(errcode(50856066), errmsg("background worker \"%s\": parallel workers may not be configured for restart", worker.bgw_name));
    return false;
  }
  // If bgw_type is not filled in, use bgw_name.
  if (strcmp(worker.bgw_type, $("")) === 0) {
    strcpy(worker.bgw_type, worker.bgw_name);
  }
  return true;
}

/** Main entry point for background worker processes. */
export function BackgroundWorkerMain(startup_data: any, startup_data_len: number): never {
  const local_sigjmp_buf = allocArray(__jmp_buf_tag, 1);
  let worker: BackgroundWorker = null;
  let entrypt: bgworker_main_type = null;
  if (startup_data === null) {
    throw elog(22, $c, 739, 'BackgroundWorkerMain')("unable to find bgworker entry");
  }
  worker = BackgroundWorker.allocIn(TopMemoryContext);
  copyAs(worker, "mem", startup_data, "any", BackgroundWorker.$size);
  // Now that we're done reading the startup data, release postmaster's
  // working memory context.
  if (PostmasterContext) {
    MemoryContextDelete(PostmasterContext);
    set_PostmasterContext(null);
  }
  set_MyBgworkerEntry(worker);
  init_ps_display(worker.bgw_name);
  // Apply PostAuthDelay
  if (PostAuthDelay > 0) {
    pg_usleep(PostAuthDelay * 1000000);
  }
  // Set up signal handlers.
  if (worker.bgw_flags & BGWORKER_BACKEND_DATABASE_CONNECTION) {
    // SIGINT is used to signal canceling the current action
    pqsignal_be(SIGINT, StatementCancelHandler);
    pqsignal_be(SIGUSR1, procsignal_sigusr1_handler);
    pqsignal_be(SIGFPE, FloatExceptionHandler);
    // XXX Any other handlers needed here?
  } else {
    pqsignal_be(SIGINT, intPtr(1) as any as any);
    pqsignal_be(SIGUSR1, intPtr(1) as any as any);
    pqsignal_be(SIGFPE, intPtr(1) as any as any);
  }
  pqsignal_be(SIGTERM, die);
  // SIGQUIT handler was already set up by InitPostmasterChild
  pqsignal_be(SIGHUP, intPtr(1) as any as any);
  InitializeTimeouts(); // establishes SIGALRM handler
  pqsignal_be(SIGPIPE, intPtr(1) as any as any);
  pqsignal_be(SIGUSR2, intPtr(1) as any as any);
  pqsignal_be(SIGCHLD, null);
  // If an exception is encountered, processing resumes here.
  //
  // We just need to clean up, report the error, and go away.
  for (let $failed = false; ; ) {
    try {
      if ($failed) {
        // Since not using PG_TRY, must reset error stack by hand
        set_error_context_stack(null);
        // Prevent interrupts while cleaning up
        set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
        // sigsetjmp will have blocked all signals, but we may need to accept
        // signals while communicating with our parallel leader.  Once we've
        // done HOLD_INTERRUPTS() it should be safe to unblock signals.
        BackgroundWorkerUnblockSignals();
        // Report the error to the parallel leader and the server log
        EmitErrorReport();
        // Do we need more cleanup here?  For shmem-connected bgworkers, we
        // will call InitProcess below, which will install ProcKill as exit
        // callback.  That will take care of releasing locks, etc.
        // and go away
        proc_exit(1);
      }
      // We can now handle ereport(ERROR)
      set_PG_exception_stack(firstOf(local_sigjmp_buf));
      // Create a per-backend PGPROC struct in shared memory.  We must do this
      // before we can use LWLocks or access any shared memory.
      InitProcess();
      // Early initialization.
      BaseInit();
      // Look up the entry point function, loading its library if necessary.
      entrypt = LookupBackgroundWorkerFunction(worker.bgw_library_name, worker.bgw_function_name);
      // Note that in normal processes, we would call InitPostgres here.  For a
      // worker, however, we don't know what database to connect to, yet; so we
      // need to wait until the user code does it via
      // BackgroundWorkerInitializeConnection().
      // Now invoke the user-defined worker code
      entrypt(worker.bgw_main_arg);
      // ... and if it returns, we're done
      proc_exit(0);
      throw new Error('unreachable');
    } catch ($e) {
      caughtInMain($e);
      $failed = true;
    }
  }
}

/** Connect background worker to a database. */
export function BackgroundWorkerInitializeConnection(dbname: Ptr, username: Ptr, flags: number): void {
  const worker: BackgroundWorker = MyBgworkerEntry;
  let init_flags: number = 0; // never honor session_preload_libraries
  // ignore datallowconn and ACL_CONNECT?
  if (flags & BGWORKER_BYPASS_ALLOWCONN) {
    init_flags = (init_flags | INIT_PG_OVERRIDE_ALLOW_CONNS) >>> 0;
  }
  // ignore rolcanlogin?
  if (flags & BGWORKER_BYPASS_ROLELOGINCHECK) {
    init_flags = (init_flags | INIT_PG_OVERRIDE_ROLE_LOGIN) >>> 0;
  }
  // XXX is this the right errcode?
  if ((worker.bgw_flags & BGWORKER_BACKEND_DATABASE_CONNECTION) === 0) {
    throw ereport(22, $c, 880, 'BackgroundWorkerInitializeConnection')(errcode(261), errmsg("database connection requirement not indicated during registration"));
  }
  InitPostgres(dbname, InvalidOid, username, InvalidOid, init_flags, null);
  // database to connect to
  // role to connect as
  // no out_dbname
  // it had better not gotten out of "init" mode yet
  if (Mode !== InitProcessing) {
    throw ereport(21, $c, 891, 'BackgroundWorkerInitializeConnection')(errmsg("invalid processing mode in background worker"));
  }
  set_Mode(NormalProcessing);
}

/** Connect background worker to a database using OIDs. */
export function BackgroundWorkerInitializeConnectionByOid(dboid: Oid, useroid: Oid, flags: number): void {
  const worker: BackgroundWorker = MyBgworkerEntry;
  let init_flags: number = 0; // never honor session_preload_libraries
  // ignore datallowconn and ACL_CONNECT?
  if (flags & BGWORKER_BYPASS_ALLOWCONN) {
    init_flags = (init_flags | INIT_PG_OVERRIDE_ALLOW_CONNS) >>> 0;
  }
  // ignore rolcanlogin?
  if (flags & BGWORKER_BYPASS_ROLELOGINCHECK) {
    init_flags = (init_flags | INIT_PG_OVERRIDE_ROLE_LOGIN) >>> 0;
  }
  // XXX is this the right errcode?
  if ((worker.bgw_flags & BGWORKER_BACKEND_DATABASE_CONNECTION) === 0) {
    throw ereport(22, $c, 914, 'BackgroundWorkerInitializeConnectionByOid')(errcode(261), errmsg("database connection requirement not indicated during registration"));
  }
  InitPostgres(null, dboid, null, useroid, init_flags, null);
  // database to connect to
  // role to connect as
  // no out_dbname
  // it had better not gotten out of "init" mode yet
  if (Mode !== InitProcessing) {
    throw ereport(21, $c, 925, 'BackgroundWorkerInitializeConnectionByOid')(errmsg("invalid processing mode in background worker"));
  }
  set_Mode(NormalProcessing);
}

/** Block/unblock signals in a background worker */
export function BackgroundWorkerBlockSignals(): void {
  sigprocmask(SIG_SETMASK, BlockSig, null);
}

export function BackgroundWorkerUnblockSignals(): void {
  sigprocmask(SIG_SETMASK, UnBlockSig, null);
}

/**
 * Register a new static background worker.
 *
 * This can only be called directly from postmaster or in the _PG_init
 * function of a module library that's loaded by shared_preload_libraries;
 * otherwise it will have no effect.
 */
let RegisterBackgroundWorker$numworkers: number = 0;

export function RegisterBackgroundWorker(worker: BackgroundWorker): void {
  let rw: RegisteredBgWorker = null;
  // Static background workers can only be registered in the postmaster
  // process.
  if (IsUnderPostmaster || !IsPostmasterEnvironment) {
    // In EXEC_BACKEND or single-user mode, we process
    // shared_preload_libraries in backend processes too.  We cannot
    // register static background workers at that stage, but many
    // libraries' _PG_init() functions don't distinguish whether they're
    // being loaded in the postmaster or in a backend, they just check
    // process_shared_preload_libraries_in_progress.  It's a bit sloppy,
    // but for historical reasons we tolerate it.  In EXEC_BACKEND mode,
    // the background workers should already have been registered when the
    // library was loaded in postmaster.
    if (process_shared_preload_libraries_in_progress) {
      return;
    }
    ereport(15, $c, 977, 'RegisterBackgroundWorker')?.(errcode(1088), errmsg("background worker \"%s\": must be registered in \"shared_preload_libraries\"", worker.bgw_name));
    return;
  }
  // Cannot register static background workers after calling
  // BackgroundWorkerShmemInit().
  if (BackgroundWorkerData !== null) {
    throw elog(21, $c, 989, 'RegisterBackgroundWorker')("cannot register background worker \"%s\" after shmem init", worker.bgw_name);
  }
  ereport(14, $c, 992, 'RegisterBackgroundWorker')?.(errmsg_internal("registering background worker \"%s\"", worker.bgw_name));
  if (!SanityCheckBackgroundWorker(worker, LOG)) {
    return;
  }
  if (worker.bgw_notify_pid !== 0) {
    ereport(15, $c, 1000, 'RegisterBackgroundWorker')?.(errcode(1088), errmsg("background worker \"%s\": only dynamic background workers can request notification", worker.bgw_name));
    return;
  }
  // Enforce maximum number of workers.  Note this is overly restrictive: we
  // could allow more non-shmem-connected workers, because these don't count
  // towards the MAX_BACKENDS limit elsewhere.  For now, it doesn't seem
  // important to relax this restriction.
  if (++RegisterBackgroundWorker$numworkers > max_worker_processes) {
    ereport(15, $c, 1015, 'RegisterBackgroundWorker')?.(errcode(16581), errmsg("too many background workers"), errdetail_plural($("Up to %d background worker can be registered with the current settings."), $("Up to %d background workers can be registered with the current settings."), max_worker_processes, max_worker_processes), errhint("Consider increasing the configuration parameter \"%s\".", "max_worker_processes"));
    return;
  }
  // Copy the registration data into the registered workers list.
  rw = new RegisteredBgWorker();
  if (rw === null) {
    ereport(15, $c, 1034, 'RegisterBackgroundWorker')?.(errcode(8389), errmsg("out of memory"));
    return;
  }
  rw.rw_worker.$set(worker);
  rw.rw_pid = 0;
  rw.rw_crashed_at = 0n;
  rw.rw_terminate = false;
  dlist_push_head(BackgroundWorkerList, rw.rw_lnode);
}

/**
 * Register a new background worker from a regular backend.
 *
 * Returns true on success and false on failure.  Failure typically indicates
 * that no background worker slots are currently available.
 *
 * If handle != NULL, we'll set *handle to a pointer that can subsequently
 * be used as an argument to GetBackgroundWorkerPid().  The caller can
 * free this pointer using pfree(), if desired.
 */
export function RegisterDynamicBackgroundWorker(worker: BackgroundWorker, handle: Arr<BackgroundWorkerHandle>): boolean {
  let slotno: number = 0;
  let success: boolean = false;
  let parallel: boolean = false;
  let generation: bigint = 0n;
  // We can't register dynamic background workers from the postmaster. If
  // this is a standalone backend, we're the only process and can't start
  // any more.  In a multi-process environment, it might be theoretically
  // possible, but we don't currently support it due to locking
  // considerations; see comments on the BackgroundWorkerSlot data
  // structure.
  if (!IsUnderPostmaster) {
    return false;
  }
  if (!SanityCheckBackgroundWorker(worker, ERROR)) {
    return false;
  }
  parallel = (worker.bgw_flags & BGWORKER_CLASS_PARALLEL) !== 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 33).lock, LW_EXCLUSIVE);
  // If this is a parallel worker, check whether there are already too many
  // parallel workers; if so, don't register another one.  Our view of
  // parallel_terminate_count may be slightly stale, but that doesn't really
  // matter: we would have gotten the same result if we'd arrived here
  // slightly earlier anyway.  There's no help for it, either, since the
  // postmaster must not take locks; a memory barrier wouldn't guarantee
  // anything useful.
  if (parallel && (BackgroundWorkerData.parallel_register_count - BackgroundWorkerData.parallel_terminate_count) >>> 0 >= max_parallel_workers >>> 0) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 33).lock);
    return false;
  }
  // Look for an unused slot.  If we find one, grab it.
  for (slotno = 0; slotno < BackgroundWorkerData.total_slots; ++slotno) {
    const slot: BackgroundWorkerSlot = BackgroundWorkerSlot.at(BackgroundWorkerData.slot, slotno);
    if (!slot.in_use) {
      memcpy(slot.worker, worker, BackgroundWorker.$size);
      slot.pid = InvalidPid; // indicates not started yet
      slot.generation++;
      slot.terminate = false;
      generation = slot.generation;
      if (parallel) {
        BackgroundWorkerData.parallel_register_count = (BackgroundWorkerData.parallel_register_count + 1) >>> 0;
      }
      // Make sure postmaster doesn't see the slot as in use before it
      // sees the new contents.
      pg_write_barrier();
      slot.in_use = true;
      success = true;
      break;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 33).lock);
  // If we found a slot, tell the postmaster to notice the change.
  if (success) {
    SendPostmasterSignal(PMSIGNAL_BACKGROUND_WORKER_CHANGE);
  }
  // If we found a slot and the user has provided a handle, initialize it.
  if (success && handle !== null) {
    handle[0] = BackgroundWorkerHandle.palloc();
    handle[0].slot = slotno;
    handle[0].generation = generation;
  }
  return success;
}

/**
 * Get the PID of a dynamically-registered background worker.
 *
 * If the worker is determined to be running, the return value will be
 * BGWH_STARTED and *pidp will get the PID of the worker process.  If the
 * postmaster has not yet attempted to start the worker, the return value will
 * be BGWH_NOT_YET_STARTED.  Otherwise, the return value is BGWH_STOPPED.
 *
 * BGWH_STOPPED can indicate either that the worker is temporarily stopped
 * (because it is configured for automatic restart and exited non-zero),
 * or that the worker is permanently stopped (because it exited with exit
 * code 0, or was not configured for automatic restart), or even that the
 * worker was unregistered without ever starting (either because startup
 * failed and the worker is not configured for automatic restart, or because
 * TerminateBackgroundWorker was used before the worker was successfully
 * started).
 */
export function GetBackgroundWorkerPid(handle: BackgroundWorkerHandle, pidp: Arr<number>): BgwHandleStatus {
  let slot: BackgroundWorkerSlot = null;
  let pid: number = 0;
  slot = BackgroundWorkerSlot.at(BackgroundWorkerData.slot, handle.slot);
  // We could probably arrange to synchronize access to data using memory
  // barriers only, but for now, let's just keep it simple and grab the
  // lock.  It seems unlikely that there will be enough traffic here to
  // result in meaningful contention.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 33).lock, LW_SHARED);
  // The generation number can't be concurrently changed while we hold the
  // lock.  The pid, which is updated by the postmaster, can change at any
  // time, but we assume such changes are atomic.  So the value we read
  // won't be garbage, but it might be out of date by the time the caller
  // examines it (but that's unavoidable anyway).
  //
  // The in_use flag could be in the process of changing from true to false,
  // but if it is already false then it can't change further.
  if (handle.generation !== slot.generation || !slot.in_use) {
    pid = 0;
  } else {
    pid = slot.pid;
  }
  // All done.
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 33).lock);
  if (pid === 0) {
    return BGWH_STOPPED;
  } else if (pid === InvalidPid) {
    return BGWH_NOT_YET_STARTED;
  }
  pidp[0] = pid;
  return BGWH_STARTED;
}

/**
 * Wait for a background worker to start up.
 *
 * This is like GetBackgroundWorkerPid(), except that if the worker has not
 * yet started, we wait for it to do so; thus, BGWH_NOT_YET_STARTED is never
 * returned.  However, if the postmaster has died, we give up and return
 * BGWH_POSTMASTER_DIED, since it that case we know that startup will not
 * take place.
 *
 * The caller *must* have set our PID as the worker's bgw_notify_pid,
 * else we will not be awoken promptly when the worker's state changes.
 */
export function WaitForBackgroundWorkerStartup(handle: BackgroundWorkerHandle, pidp: Arr<number>): BgwHandleStatus {
  let status: BgwHandleStatus = 0;
  let rc: number = 0;
  for (;;) {
    const pid = [0];
    CHECK_FOR_INTERRUPTS();
    status = GetBackgroundWorkerPid(handle, pid);
    if (status === BGWH_STARTED) {
      pidp[0] = pid[0];
    }
    if (status !== BGWH_NOT_YET_STARTED) {
      break;
    }
    rc = WaitLatch(MyLatch, WL_LATCH_SET | WL_POSTMASTER_DEATH, 0, WAIT_EVENT_BGWORKER_STARTUP);
    if (rc & WL_POSTMASTER_DEATH) {
      status = BGWH_POSTMASTER_DIED;
      break;
    }
    ResetLatch(MyLatch);
  }
  return status;
}

/**
 * Wait for a background worker to stop.
 *
 * If the worker hasn't yet started, or is running, we wait for it to stop
 * and then return BGWH_STOPPED.  However, if the postmaster has died, we give
 * up and return BGWH_POSTMASTER_DIED, because it's the postmaster that
 * notifies us when a worker's state changes.
 *
 * The caller *must* have set our PID as the worker's bgw_notify_pid,
 * else we will not be awoken promptly when the worker's state changes.
 */
export function WaitForBackgroundWorkerShutdown(handle: BackgroundWorkerHandle): BgwHandleStatus {
  let status: BgwHandleStatus = 0;
  let rc: number = 0;
  for (;;) {
    const pid = [0];
    CHECK_FOR_INTERRUPTS();
    status = GetBackgroundWorkerPid(handle, pid);
    if (status === BGWH_STOPPED) {
      break;
    }
    rc = WaitLatch(MyLatch, WL_LATCH_SET | WL_POSTMASTER_DEATH, 0, WAIT_EVENT_BGWORKER_SHUTDOWN);
    if (rc & WL_POSTMASTER_DEATH) {
      status = BGWH_POSTMASTER_DIED;
      break;
    }
    ResetLatch(MyLatch);
  }
  return status;
}

/**
 * Instruct the postmaster to terminate a background worker.
 *
 * Note that it's safe to do this without regard to whether the worker is
 * still running, or even if the worker may already have exited and been
 * unregistered.
 */
export function TerminateBackgroundWorker(handle: BackgroundWorkerHandle): void {
  let slot: BackgroundWorkerSlot = null;
  let signal_postmaster: boolean = false;
  slot = BackgroundWorkerSlot.at(BackgroundWorkerData.slot, handle.slot);
  // Set terminate flag in shared memory, unless slot has been reused.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 33).lock, LW_EXCLUSIVE);
  if (handle.generation === slot.generation) {
    slot.terminate = true;
    signal_postmaster = true;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 33).lock);
  // Make sure the postmaster notices the change to shared memory.
  if (signal_postmaster) {
    SendPostmasterSignal(PMSIGNAL_BACKGROUND_WORKER_CHANGE);
  }
}

/**
 * Look up (and possibly load) a bgworker entry point function.
 *
 * For functions contained in the core code, we use library name "postgres"
 * and consult the InternalBGWorkers array.  External functions are
 * looked up, and loaded if necessary, using load_external_function().
 *
 * The point of this is to pass function names as strings across process
 * boundaries.  We can't pass actual function addresses because of the
 * possibility that the function has been loaded at a different address
 * in a different process.  This is obviously a hazard for functions in
 * loadable libraries, but it can happen even for functions in the core code
 * on platforms using EXEC_BACKEND (e.g., Windows).
 *
 * At some point it might be worthwhile to get rid of InternalBGWorkers[]
 * in favor of applying load_external_function() for core functions too;
 * but that raises portability issues that are not worth addressing now.
 */
export function LookupBackgroundWorkerFunction(libraryname: Ptr, funcname: Ptr): bgworker_main_type {
  // If the function is to be loaded from postgres itself, search the
  // InternalBGWorkers array.
  if (strcmp(libraryname, $("postgres")) === 0) {
    let i: number = 0;
    for (i = 0; i < 7; i++) {
      if (strcmp(InternalBGWorkers[i].fn_name, funcname) === 0) {
        return InternalBGWorkers[i].fn_addr;
      }
    }
    // We can only reach this by programming error.
    throw elog(21, $c, 1368, 'LookupBackgroundWorkerFunction')("internal function \"%s\" not found", funcname);
  }
  // Otherwise load from external library.
  return load_external_function(libraryname, funcname, true, null);
}

/**
 * Given a PID, get the bgw_type of the background worker.  Returns NULL if
 * not a valid background worker.
 *
 * The return value is in static memory belonging to this function, so it has
 * to be used before calling this function again.  This is so that the caller
 * doesn't have to worry about the background worker locking protocol.
 */
let GetBackgroundWorkerTypeByPid$result: Ptr = newBytes(96);

export function GetBackgroundWorkerTypeByPid(pid: number): Ptr {
  let slotno: number = 0;
  let found: boolean = false;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 33).lock, LW_SHARED);
  for (slotno = 0; slotno < BackgroundWorkerData.total_slots; slotno++) {
    const slot: BackgroundWorkerSlot = BackgroundWorkerSlot.at(BackgroundWorkerData.slot, slotno);
    if (slot.pid > 0 && slot.pid === pid) {
      strcpy(GetBackgroundWorkerTypeByPid$result, slot.worker.bgw_type);
      found = true;
      break;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 33).lock);
  if (!found) {
    return null;
  }
  return GetBackgroundWorkerTypeByPid$result;
}

/**
 * Terminate all background workers connected to the given database, if the
 * workers can be interrupted.  The workers are signaled directly, so that
 * they can be restarted based on their bgw_restart_time.
 */
export function TerminateBackgroundWorkersForDatabase(databaseId: Oid): void {
  let pids: Arr<number> = null;
  let npids: number = 0;
  elog(14, $c, 1424, 'TerminateBackgroundWorkersForDatabase')?.("attempting worker termination for database %u", databaseId);
  pids = numbers(Int32Array, BackgroundWorkerData.total_slots);
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 33).lock, LW_SHARED);
  // Iterate through slots, looking for workers connected to the given
  // database.
  for (let slotno: number = 0; slotno < BackgroundWorkerData.total_slots; slotno++) {
    const slot: BackgroundWorkerSlot = BackgroundWorkerSlot.at(BackgroundWorkerData.slot, slotno);
    if (slot.in_use && (slot.$m.getI32(slot.$o + 208 /* worker.bgw_flags */) & BGWORKER_INTERRUPTIBLE) !== 0) {
      let proc: PGPROC = null;
      const pid: number = slot.pid;
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
      proc = BackendPidGetProcWithLock(pid);
      if (proc !== null && proc.databaseId === databaseId) {
        pids[npids++] = pid;
      }
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 33).lock);
  // Signal the workers, avoiding kill() while holding the locks.
  for (let i: number = 0; i < npids; i++) {
    elog(14, $c, 1460, 'TerminateBackgroundWorkersForDatabase')?.("termination requested for worker (PID %d) on database %u", pids[i], databaseId);
    kill(pids[i], SIGTERM); // ignore any error
  }
  pfree(typed(pids, "i32"));
}

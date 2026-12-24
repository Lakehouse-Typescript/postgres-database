// lwlock.c
//   Lightweight lock manager
//
// Lightweight locks are intended primarily to provide mutual exclusion of
// access to shared-memory data structures.  Therefore, they offer both
// exclusive and shared lock modes (to support read/write and read-only
// access to a shared object).  There are few other frammishes.  User-level
// locking should be done with the full lock manager --- which depends on
// LWLocks to protect its shared state.
//
// In addition to exclusive and shared modes, lightweight locks can be used to
// wait until a variable changes value.  The variable is initially not set
// when the lock is acquired with LWLockAcquire, i.e. it remains set to the
// value it was set to when the lock was released last, and can be updated
// without releasing the lock by calling LWLockUpdateVar.  LWLockWaitForVar
// waits for the variable to be updated, or until the lock is free.  When
// releasing the lock with LWLockReleaseClearVar() the value can be set to an
// appropriate value for a free lock.  The meaning of the variable is up to
// the caller, the lightweight lock code just assigns and compares it.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/storage/lmgr/lwlock.c
//
// NOTES:
//
// This used to be a pretty straight forward reader-writer lock
// implementation, in which the internal state was protected by a
// spinlock. Unfortunately the overhead of taking the spinlock proved to be
// too high for workloads/locks that were taken in shared mode very
// frequently. Often we were spinning in the (obviously exclusive) spinlock,
// while trying to acquire a shared lock that was actually free.
//
// Thus a new implementation was devised that provides wait-free shared lock
// acquisition for locks that aren't exclusively locked.
//
// The basic idea is to have a single atomic variable 'lockcount' instead of
// the formerly separate shared and exclusive counters and to use atomic
// operations to acquire the lock. That's fairly easy to do for plain
// rw-spinlocks, but a lot harder for something like LWLocks that want to wait
// in the OS.
//
// For lock acquisition we use an atomic compare-and-exchange on the lockcount
// variable. For exclusive lock we swap in a sentinel value
// (LW_VAL_EXCLUSIVE), for shared locks we count the number of holders.
//
// To release the lock we use an atomic decrement to release the lock. If the
// new value is zero (we get that atomically), we know we can/have to release
// waiters.
//
// Obviously it is important that the sentinel value for exclusive locks
// doesn't conflict with the maximum number of possible share lockers -
// luckily MAX_BACKENDS makes that easily possible.
//
//
// The attentive reader might have noticed that naively doing the above has a
// glaring race condition: We try to lock using the atomic operations and
// notice that we have to wait. Unfortunately by the time we have finished
// queuing, the former locker very well might have already finished its
// work. That's problematic because we're now stuck waiting inside the OS.
//
// To mitigate those races we use a two phased attempt at locking:
//  Phase 1: Try to do it atomically, if we succeed, nice
//  Phase 2: Add ourselves to the waitqueue of the lock
//  Phase 3: Try to grab the lock again, if we succeed, remove ourselves from
//       the queue
//  Phase 4: Sleep till wake-up, goto Phase 1
//
// This protects us against the problem from above as nobody can release too
//   quick, before we're queued, since after Phase 2 we're already queued.
import { lappend } from '../../nodes/list.ts';
import { ShmemRequestStructWithOpts } from '../ipc/shmem.ts';
import { MyProc, ProcGlobal } from './proc.ts';
import { errcode, errdetail, errmsg } from '../../utils/error/elog.ts';
import { InterruptHoldoffCount, IsPostmasterEnvironment, IsUnderPostmaster, MyProcNumber, set_InterruptHoldoffCount } from '../../utils/init/globals.ts';
import { process_shmem_requests_in_progress } from '../../utils/init/miscinit.ts';
import { PostmasterContext, TopMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length } from '../../../include/nodes/pg_list.inline.ts';
import { NAMEDATALEN } from '../../../include/pg_config_manual.ts';
import { LWLockPadded, LWTRANCHE_BUFFER_MAPPING, LWTRANCHE_FIRST_USER_DEFINED, LWTRANCHE_LOCK_MANAGER, LWTRANCHE_PREDICATE_LOCK_MANAGER, LW_EXCLUSIVE, LW_WAIT_UNTIL_FREE, LW_WS_NOT_WAITING, LW_WS_PENDING_WAKEUP, LW_WS_WAITING, NUM_BUFFER_PARTITIONS, NUM_FIXED_LWLOCKS, NUM_LOCK_PARTITIONS, NUM_PREDICATELOCK_PARTITIONS } from '../../../include/storage/lwlock.ts';
import { NUM_INDIVIDUAL_LWLOCKS } from '../../../include/storage/lwlocknames.ts';
import { PGPROC } from '../../../include/storage/proc.ts';
import { proclist_delete_offset, proclist_init, proclist_is_empty, proclist_node_get, proclist_push_head_offset, proclist_push_tail_offset } from '../../../include/storage/proclist.inline.ts';
import { proclist_head, proclist_mutable_iter } from '../../../include/storage/proclist_types.ts';
import { SpinDelayStatus } from '../../../include/storage/s_lock.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { PG_WAIT_LWLOCK } from '../../../include/utils/wait_classes.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { pg_atomic_compare_exchange_u32, pg_atomic_exchange_u64, pg_atomic_fetch_and_u32, pg_atomic_fetch_or_u32, pg_atomic_init_u32, pg_atomic_read_u32, pg_atomic_read_u64, pg_atomic_sub_fetch_u32 } from '../../../runtime/atomics.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, View, allocArray, allocator, asView, elemAt, globalRef, intPtr, newBytes, refAt, reserve, reserved, samePtr, setArr, signed64, struct, viewRef, zeroArr } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strcmp, strlcpy, strlen } from '../../../runtime/libc.ts';
import { PGSemaphoreLock, PGSemaphoreUnlock, SpinLockInit, abort, finish_spin_delay, init_spin_delay, perform_spin_delay, pg_write_barrier, spinOff, spinOn } from '../../../runtime/process.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { pg_atomic_uint64 } from '../../../include/port/atomics.ts';
import type { LWLock, LWLockMode } from '../../../include/storage/lwlock.ts';
import type { slock_t } from '../../../include/storage/s_lock.ts';

export const MAX_USER_DEFINED_TRANCHES = 256;
export const LW_LOCK_MASK = 524287;
export const LW_VAL_EXCLUSIVE = 262144;
export const LW_VAL_SHARED = 1;
export const LW_FLAG_LOCKED = 536870912;
export const LW_FLAG_WAKE_IN_PROGRESS = 1073741824;
export const LW_FLAG_HAS_WAITERS = 2147483648;
export const MAX_SIMUL_LWLOCKS = 200;

/** struct representing the LWLocks we're holding */
export class LWLockHandle extends Struct {
  lock: LWLock = null;
  mode: LWLockMode = 0;
  $copy(s: any): void { this.lock = s.lock; this.mode = s.mode; }
  $clear(): void { this.lock = null; this.mode = 0; }
  static at(p: LWLockHandle, i: number): LWLockHandle { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["lock", 0, "ptr", 0], ["mode", 8, "e32", 0]];
}

/** Shared memory structure holding user-defined tranches. */
export class LWLockTrancheShmemData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get user_defined(): LWLockTrancheShmemData_user_defined { return new LWLockTrancheShmemData_user_defined(this.$m, this.$o); }
  set user_defined(v: LWLockTrancheShmemData_user_defined) { setArr(this.user_defined, v, 256); }
  /** 'user_defined' entries in use */
  get num_user_defined(): number { return this.$m.getI32(this.$o + 17408); }
  set num_user_defined(v: number) { this.$m.setI32(this.$o + 17408, v); }
  /** protects the above */
  get lock(): slock_t { return this.$m.getI32(this.$o + 17412); }
  set lock(v: slock_t) { this.$m.setI32(this.$o + 17412, v); }
  static of(p: any): LWLockTrancheShmemData { return p === null || p.constructor === LWLockTrancheShmemData ? p : p.$m !== undefined ? new LWLockTrancheShmemData(p.$m, p.$o) : asView(LWLockTrancheShmemData, p); }
  static at(p: Ptr, i: number): LWLockTrancheShmemData { return new LWLockTrancheShmemData(p.$m, p.$o + i * 17416); }
  static from(p: Ptr, n: number): LWLockTrancheShmemData { return new LWLockTrancheShmemData(p.$m, p.$o + n); }
  static alloc(n: number = 17416): LWLockTrancheShmemData { const o = reserve(n); return new LWLockTrancheShmemData(reserved, o); }
  static palloc(n: number = 17416): LWLockTrancheShmemData { const o = allocator.take(allocator.current(), n); return new LWLockTrancheShmemData(reserved, o); }
  static $size = 17416;
}

/** This is indexed by tranche ID minus LWTRANCHE_FIRST_USER_DEFINED */
export class LWLockTrancheShmemData_user_defined extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  name$at(i: number): number { return this.$m.getI8(this.$o + i); }
  name$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get name(): Ptr { return new Ptr(this.$m, this.$o); }
  set name(v: Ptr) { setArr(this.name, v, 64); }
  get main_array_idx(): number { return this.$m.getI32(this.$o + 64); }
  set main_array_idx(v: number) { this.$m.setI32(this.$o + 64, v); }
  static of(p: any): LWLockTrancheShmemData_user_defined { return p === null || p.constructor === LWLockTrancheShmemData_user_defined ? p : p.$m !== undefined ? new LWLockTrancheShmemData_user_defined(p.$m, p.$o) : asView(LWLockTrancheShmemData_user_defined, p); }
  static at(p: Ptr, i: number): LWLockTrancheShmemData_user_defined { return new LWLockTrancheShmemData_user_defined(p.$m, p.$o + i * 68); }
  static from(p: Ptr, n: number): LWLockTrancheShmemData_user_defined { return new LWLockTrancheShmemData_user_defined(p.$m, p.$o + n); }
  static alloc(n: number = 68): LWLockTrancheShmemData_user_defined { const o = reserve(n); return new LWLockTrancheShmemData_user_defined(reserved, o); }
  static palloc(n: number = 68): LWLockTrancheShmemData_user_defined { const o = allocator.take(allocator.current(), n); return new LWLockTrancheShmemData_user_defined(reserved, o); }
  static $size = 68;
}

/**
 * NamedLWLockTrancheRequests is a list of tranches requested with
 * RequestNamedLWLockTranche().  It is only valid in the postmaster; after
 * startup the tranches are tracked in LWLockTranches in shared memory.
 */
export class NamedLWLockTrancheRequest extends Struct {
  tranche_name: Ptr = newBytes(64);
  num_lwlocks: number = 0;
  $copy(s: any): void { setArr(this.tranche_name, s.tranche_name, 64); this.num_lwlocks = s.num_lwlocks; }
  $clear(): void { zeroArr(this.tranche_name, "mem", 64, null); this.num_lwlocks = 0; }
  static at(p: NamedLWLockTrancheRequest, i: number): NamedLWLockTrancheRequest { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 68;
  static $layout: Layout = [["tranche_name", 0, "mem[]", 64], ["num_lwlocks", 64, "i32", 0]];
}

/** For error reports. */
const $c = 'lwlock.c';

// assumes MAX_BACKENDS is a (power of 2) - 1, checked below
// already (power of 2)-1, i.e. suitable for a mask
// There are three sorts of LWLock "tranches":
//
// 1. The individually-named locks defined in lwlocklist.h each have their
// own tranche.  We absorb the names of these tranches from there into
// BuiltinTrancheNames here.
//
// 2. There are some predefined tranches for built-in groups of locks defined
// in lwlocklist.h.  We absorb the names of these tranches, too.
//
// 3. Extensions can create new tranches, via either RequestNamedLWLockTranche
// or LWLockNewTrancheId.  These are stored in shared memory and can be
// accessed via LWLockTranches.
//
// All these names are user-visible as wait event names, so choose with care
// ... and do not forget to update the documentation's list of wait events.
export const BuiltinTrancheNames: Arr<Ptr> = [null, null, $("OidGen"), $("XidGen"), $("ProcArray"), $("SInvalRead"), $("SInvalWrite"), $("WALBufMapping"), $("WALWrite"), $("ControlFile"), null, null, null, $("MultiXactGen"), null, null, $("RelCacheInit"), $("CheckpointerComm"), $("TwoPhaseState"), $("TablespaceCreate"), $("BtreeVacuum"), $("AddinShmemInit"), $("Autovacuum"), $("AutovacuumSchedule"), $("SyncScan"), $("RelationMapping"), null, $("NotifyQueue"), $("SerializableXactHash"), $("SerializableFinishedList"), $("SerializablePredicateList"), null, $("SyncRep"), $("BackgroundWorker"), $("DynamicSharedMemoryControl"), $("AutoFile"), $("ReplicationSlotAllocation"), $("ReplicationSlotControl"), null, $("CommitTs"), $("ReplicationOrigin"), $("MultiXactTruncation"), null, $("LogicalRepWorker"), $("XactTruncation"), null, $("WrapLimitsVacuum"), $("NotifyQueueTail"), $("WaitEventCustom"), $("WALSummarizer"), $("DSMRegistry"), $("InjectionPoint"), $("SerialControl"), $("AioWorkerSubmissionQueue"), $("WaitLSN"), $("LogicalDecodingControl"), null, $("AioWorkerControl"), $("XactBuffer"), $("CommitTsBuffer"), $("SubtransBuffer"), $("MultiXactOffsetBuffer"), $("MultiXactMemberBuffer"), $("NotifyBuffer"), $("NotifyChannelHash"), $("SerialBuffer"), $("WALInsert"), $("ReplicationOriginState"), $("ReplicationSlotIO"), $("LockFastPath"), $("BufferMapping"), $("LockManager"), $("PredicateLockManager"), $("ParallelHashJoin"), $("ParallelBtreeScan"), $("ParallelQueryDSA"), $("PerSessionDSA"), $("PerSessionRecordType"), $("PerSessionRecordTypmod"), $("SharedTupleStore"), $("SharedTidBitmap"), $("ParallelAppend"), $("PerXactPredicateList"), $("PgStatsDSA"), $("PgStatsHash"), $("PgStatsData"), $("LogicalRepLauncherDSA"), $("LogicalRepLauncherHash"), $("DSMRegistryDSA"), $("DSMRegistryHash"), $("CommitTsSLRU"), $("MultiXactOffsetSLRU"), $("MultiXactMemberSLRU"), $("NotifySLRU"), $("SerialSLRU"), $("SubtransSLRU"), $("XactSLRU"), $("ParallelVacuumDSA"), $("AioUringCompletion"), $("ShmemIndex")];

// Main array of LWLocks in shared memory
export let MainLWLockArray: LWLockPadded = null;
export function set_MainLWLockArray(v: LWLockPadded): LWLockPadded { return (MainLWLockArray = v); }

// We use this structure to keep track of locked LWLocks for release
// during error recovery.  Normally, only a few will be held at once, but
// occasionally the number can be much higher.
// struct representing the LWLocks we're holding
export let num_held_lwlocks: number = 0;
export function set_num_held_lwlocks(v: number): number { return (num_held_lwlocks = v); }

export const held_lwlocks: LWLockHandle[] = allocArray(LWLockHandle, 200);

// Maximum number of LWLock tranches that can be assigned by extensions
// Shared memory structure holding user-defined tranches.
// This is indexed by tranche ID minus LWTRANCHE_FIRST_USER_DEFINED
// Index of the tranche's locks in MainLWLockArray if this tranche was
// allocated with RequestNamedLWLockTranche(), or -1 if the tranche
// was allocated with LWLockNewTrancheId()
// 'user_defined' entries in use
// protects the above
export let LWLockTranches: LWLockTrancheShmemData = null;
export function set_LWLockTranches(v: LWLockTrancheShmemData): LWLockTrancheShmemData { return (LWLockTranches = v); }

// backend-local copy of LWLockTranches->num_user_defined
export let LocalNumUserDefinedTranches: number = 0;
export function set_LocalNumUserDefinedTranches(v: number): number { return (LocalNumUserDefinedTranches = v); }

// NamedLWLockTrancheRequests is a list of tranches requested with
// RequestNamedLWLockTranche().  It is only valid in the postmaster; after
// startup the tranches are tracked in LWLockTranches in shared memory.
export let NamedLWLockTrancheRequests: List = null;
export function set_NamedLWLockTrancheRequests(v: List): List { return (NamedLWLockTrancheRequests = v); }

// Size of MainLWLockArray.  Only valid in postmaster.
export let num_main_array_locks: number = 0;
export function set_num_main_array_locks(v: number): number { return (num_main_array_locks = v); }

export const LWLockCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: LWLockShmemRequest, init_fn: LWLockShmemInit });

// not LOCK_DEBUG

// LOCK_DEBUG

// LWLOCK_STATS

/**
 * Compute number of LWLocks required by user-defined tranches requested with
 * RequestNamedLWLockTranche().  These will be allocated in the main array.
 */
export function NumLWLocksForNamedTranches(): number {
  let numLocks: number = 0;
  {
    let request: NamedLWLockTrancheRequest = null;
    let request__outerloop: NamedLWLockTrancheRequest = intPtr(1);
    for (; request__outerloop; request__outerloop = null) {
      for (let request__state = { l: NamedLWLockTrancheRequests, i: 0 } as ForEachState; request__state.l !== null && request__state.i < request__state.l.length && (request = ListCell.at(request__state.l.elements, request__state.i).ptr_value, true); request__state.i++) {
        numLocks += request.num_lwlocks;
      }
    }
  }
  return numLocks;
}

/** Request shmem space for user-defined tranches and the main LWLock array. */
export function LWLockShmemRequest(arg: any): void {
  let size: number = 0;
  // Space for user-defined tranches
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("LWLock tranches"), size: LWLockTrancheShmemData.$size, ptr: viewRef(globalRef(() => LWLockTranches, (v) => { LWLockTranches = v; }, "ptr"), LWLockTrancheShmemData) }));
  // Space for the LWLock array
  if (!IsUnderPostmaster) {
    num_main_array_locks = NUM_FIXED_LWLOCKS + NumLWLocksForNamedTranches();
    size = num_main_array_locks * LWLockPadded.$size;
  } else {
    size = 18446744073709551615;
  }
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Main LWLock array"), size: signed64(size), ptr: viewRef(globalRef(() => MainLWLockArray, (v) => { MainLWLockArray = v; }, "ptr"), LWLockPadded) }));
}

/** Initialize shmem space for user-defined tranches and the main LWLock array. */
export function LWLockShmemInit(arg: any): void {
  let pos: number = 0;
  // Initialize the dynamic-allocation counter for tranches
  LWLockTranches.num_user_defined = 0;
  SpinLockInit(refAt(LWLockTranches, 17412, "i32"));
  // Allocate and initialize all LWLocks in the main array.  It includes all
  // LWLocks for built-in tranches and those requested with
  // RequestNamedLWLockTranche().
  pos = 0;
  // Initialize all individual LWLocks in main array
  for (let id: number = 0; id < NUM_INDIVIDUAL_LWLOCKS; id++) {
    LWLockInitialize(LWLockPadded.at(MainLWLockArray, pos++).lock, id);
  }
  // Initialize buffer mapping LWLocks in main array
  for (let i: number = 0; i < NUM_BUFFER_PARTITIONS; i++) {
    LWLockInitialize(LWLockPadded.at(MainLWLockArray, pos++).lock, LWTRANCHE_BUFFER_MAPPING);
  }
  // Initialize lmgrs' LWLocks in main array
  for (let i: number = 0; i < NUM_LOCK_PARTITIONS; i++) {
    LWLockInitialize(LWLockPadded.at(MainLWLockArray, pos++).lock, LWTRANCHE_LOCK_MANAGER);
  }
  // Initialize predicate lmgrs' LWLocks in main array
  for (let i: number = 0; i < NUM_PREDICATELOCK_PARTITIONS; i++) {
    LWLockInitialize(LWLockPadded.at(MainLWLockArray, pos++).lock, LWTRANCHE_PREDICATE_LOCK_MANAGER);
  }
  // Copy the info about any user-defined tranches into shared memory (so
  // that other processes can see it), and initialize the requested LWLocks.
  {
    let request: NamedLWLockTrancheRequest = null;
    let request__outerloop: NamedLWLockTrancheRequest = intPtr(1);
    for (; request__outerloop; request__outerloop = null) {
      for (let request__state = { l: NamedLWLockTrancheRequests, i: 0 } as ForEachState; request__state.l !== null && request__state.i < request__state.l.length && (request = ListCell.at(request__state.l.elements, request__state.i).ptr_value, true); request__state.i++) {
        const idx: number = LWLockTranches.num_user_defined++;
        strlcpy(LWLockTrancheShmemData_user_defined.at(LWLockTranches.user_defined, idx).name, request.tranche_name, NAMEDATALEN);
        LWLockTrancheShmemData_user_defined.at(LWLockTranches.user_defined, idx).main_array_idx = pos;
        for (let i: number = 0; i < request.num_lwlocks; i++) {
          LWLockInitialize(LWLockPadded.at(MainLWLockArray, pos++).lock, LWTRANCHE_FIRST_USER_DEFINED + idx);
        }
      }
    }
  }
  // Cross-check that we agree on the total size with LWLockShmemRequest()
}

/** InitLWLockAccess - initialize backend-local state needed to hold LWLocks */
export function InitLWLockAccess(): void {

}

/**
 * GetNamedLWLockTranche - returns the base address of LWLock from the
 *   specified tranche.
 *
 * Caller needs to retrieve the requested number of LWLocks starting from
 * the base lock address returned by this API.  This can be used for
 * tranches that are requested by using RequestNamedLWLockTranche() API.
 */
export function GetNamedLWLockTranche(tranche_name: Ptr): LWLockPadded {
  spinOn(LWLockTranches.$m, LWLockTranches.$o + 17412);
  LocalNumUserDefinedTranches = LWLockTranches.num_user_defined;
  spinOff(LWLockTranches.$m, LWLockTranches.$o + 17412);
  // Obtain the position of base address of LWLock belonging to requested
  // tranche_name in MainLWLockArray.  LWLocks for user-defined tranches
  // requested with RequestNamedLWLockTranche() are placed in
  // MainLWLockArray after fixed locks.
  for (let i: number = 0; i < LocalNumUserDefinedTranches; i++) {
    if (strcmp(LWLockTrancheShmemData_user_defined.at(LWLockTranches.user_defined, i).name, tranche_name) === 0) {
      const lock_pos: number = LWLockTrancheShmemData_user_defined.at(LWLockTranches.user_defined, i).main_array_idx;
      // GetNamedLWLockTranche() should only be used for locks requested
      // with RequestNamedLWLockTranche(), not those allocated with
      // LWLockNewTrancheId().
      if (lock_pos === -1) {
        throw elog(21, $c, 547, 'GetNamedLWLockTranche')("requested tranche was not registered with RequestNamedLWLockTranche()");
      }
      return LWLockPadded.at(MainLWLockArray, lock_pos);
    }
  }
  throw elog(21, $c, 552, 'GetNamedLWLockTranche')("requested tranche is not registered");
  // just to keep compiler quiet
  return null;
}

/** Allocate a new tranche ID with the provided name. */
export function LWLockNewTrancheId(name: Ptr): number {
  let idx: number = 0;
  if (name === null) {
    throw ereport(21, $c, 567, 'LWLockNewTrancheId')(errcode(33579140), errmsg("tranche name cannot be NULL"));
  }
  if (strlen(name) >= NAMEDATALEN) {
    throw ereport(21, $c, 572, 'LWLockNewTrancheId')(errcode(34103428), errmsg("tranche name too long"), errdetail("LWLock tranche names must be no longer than %d bytes.", 63));
  }
  // The counter and the tranche names are protected by the spinlock
  spinOn(LWLockTranches.$m, LWLockTranches.$o + 17412);
  if (LWLockTranches.num_user_defined >= MAX_USER_DEFINED_TRANCHES) {
    spinOff(LWLockTranches.$m, LWLockTranches.$o + 17412);
    throw ereport(21, $c, 584, 'LWLockNewTrancheId')(errmsg("maximum number of tranches already registered"), errdetail("No more than %d tranches may be registered.", 256));
  }
  // Allocate an entry in the user_defined array
  idx = LWLockTranches.num_user_defined++;
  // update our local copy while we're at it
  LocalNumUserDefinedTranches = LWLockTranches.num_user_defined;
  // Initialize it
  strlcpy(LWLockTrancheShmemData_user_defined.at(LWLockTranches.user_defined, idx).name, name, NAMEDATALEN);
  // the locks are not in the main array
  LWLockTrancheShmemData_user_defined.at(LWLockTranches.user_defined, idx).main_array_idx = -1;
  spinOff(LWLockTranches.$m, LWLockTranches.$o + 17412);
  return LWTRANCHE_FIRST_USER_DEFINED + idx;
}

/**
 * RequestNamedLWLockTranche
 *   Request that extra LWLocks be allocated during postmaster
 *   startup.
 *
 * This may only be called via the shmem_request_hook of a library that is
 * loaded into the postmaster via shared_preload_libraries.  Calls from
 * elsewhere will fail.
 *
 * The tranche name will be user-visible as a wait event name, so try to
 * use a name that fits the style for those.
 */
export function RequestNamedLWLockTranche(tranche_name: Ptr, num_lwlocks: number): void {
  let request: NamedLWLockTrancheRequest = null;
  let oldcontext: MemoryContextData = null;
  if (!process_shmem_requests_in_progress) {
    throw elog(22, $c, 626, 'RequestNamedLWLockTranche')("cannot request additional LWLocks outside shmem_request_hook");
  }
  if (tranche_name === null) {
    throw ereport(21, $c, 629, 'RequestNamedLWLockTranche')(errcode(33579140), errmsg("tranche name cannot be NULL"));
  }
  if (strlen(tranche_name) >= NAMEDATALEN) {
    throw ereport(21, $c, 634, 'RequestNamedLWLockTranche')(errcode(34103428), errmsg("tranche name too long"), errdetail("LWLock tranche names must be no longer than %d bytes.", 63));
  }
  if (list_length(NamedLWLockTrancheRequests) >= MAX_USER_DEFINED_TRANCHES) {
    throw ereport(21, $c, 641, 'RequestNamedLWLockTranche')(errmsg("maximum number of tranches already registered"), errdetail("No more than %d tranches may be registered.", 256));
  }
  // Check that the name isn't already in use
  {
    let existing: NamedLWLockTrancheRequest = null;
    let existing__outerloop: NamedLWLockTrancheRequest = intPtr(1);
    for (; existing__outerloop; existing__outerloop = null) {
      for (let existing__state = { l: NamedLWLockTrancheRequests, i: 0 } as ForEachState; existing__state.l !== null && existing__state.i < existing__state.l.length && (existing = ListCell.at(existing__state.l.elements, existing__state.i).ptr_value, true); existing__state.i++) {
        if (strcmp(existing.tranche_name, tranche_name) === 0) {
          throw elog(21, $c, 650, 'RequestNamedLWLockTranche')("requested tranche \"%s\" is already registered", tranche_name);
        }
      }
    }
  }
  if (IsPostmasterEnvironment) {
    oldcontext = MemoryContextSwitchTo(PostmasterContext);
  } else {
    oldcontext = MemoryContextSwitchTo(TopMemoryContext);
  }
  request = new NamedLWLockTrancheRequest();
  strlcpy(request.tranche_name, tranche_name, NAMEDATALEN);
  request.num_lwlocks = num_lwlocks;
  NamedLWLockTrancheRequests = lappend(NamedLWLockTrancheRequests, request);
  MemoryContextSwitchTo(oldcontext);
}

/** LWLockInitialize - initialize a new lwlock; it's initially unlocked */
export function LWLockInitialize(lock: LWLock, tranche_id: number): void {
  // verify the tranche_id is valid
  GetLWTrancheName(tranche_id & 0xffff);
  pg_atomic_init_u32(lock.state, 0);
  lock.tranche = tranche_id & 0xffff;
  proclist_init(lock.waiters);
}

/**
 * Report start of wait event for light-weight locks.
 *
 * This function will be used by all the light-weight lock calls which
 * needs to wait to acquire the lock.  This function distinguishes wait
 * event based on tranche and lock id.
 */
export function LWLockReportWaitStart(lock: LWLock): void {
  pgstat_report_wait_start((PG_WAIT_LWLOCK | lock.tranche) >>> 0);
}

/** Report end of wait event for light-weight locks. */
export function LWLockReportWaitEnd(): void {
  pgstat_report_wait_end();
}

/** Return the name of an LWLock tranche. */
export function GetLWTrancheName(trancheId: number): Ptr {
  let idx: number = 0;
  // Built-in tranche or individual LWLock?
  if (trancheId < LWTRANCHE_FIRST_USER_DEFINED) {
    return BuiltinTrancheNames[trancheId];
  }
  // It's an extension tranche, so look in LWLockTranches->user_defined.
  idx = trancheId - LWTRANCHE_FIRST_USER_DEFINED;
  // We only ever add new entries to LWLockTranches->user_defined, so most
  // lookups can avoid taking the spinlock as long as the backend-local
  // counter (LocalNumUserDefinedTranches) is greater than the requested
  // tranche ID.  Else, we need to first update the backend-local counter
  // with the spinlock held before attempting the lookup again.  In
  // practice, the latter case is probably rare.
  if (idx >= LocalNumUserDefinedTranches) {
    spinOn(LWLockTranches.$m, LWLockTranches.$o + 17412);
    LocalNumUserDefinedTranches = LWLockTranches.num_user_defined;
    spinOff(LWLockTranches.$m, LWLockTranches.$o + 17412);
    if (idx >= LocalNumUserDefinedTranches) {
      throw elog(21, $c, 737, 'GetLWTrancheName')("tranche %d is not registered", trancheId);
    }
  }
  return LWLockTrancheShmemData_user_defined.at(LWLockTranches.user_defined, idx).name;
}

/** Return an identifier for an LWLock based on the wait class and event. */
export function GetLWLockIdentifier(classId: number, eventId: number): Ptr {
  // The event IDs are just tranche numbers.
  return GetLWTrancheName(eventId);
}

/**
 * Internal function that tries to atomically acquire the lwlock in the passed
 * in mode.
 *
 * This function will not block waiting for a lock to become free - that's the
 * caller's job.
 *
 * Returns true if the lock isn't free and we need to wait.
 */
export function LWLockAttemptLock(lock: LWLock, mode: LWLockMode): boolean {
  const s = lock.$m.i32, at = (lock.$o + 4) / 4;
  const add = mode === LW_EXCLUSIVE ? LW_VAL_EXCLUSIVE : LW_VAL_SHARED, busy = mode === LW_EXCLUSIVE ? LW_LOCK_MASK : LW_VAL_EXCLUSIVE;
  // loop until we've determined whether we could acquire the lock or not
  for (let old = Atomics.load(s, at); ; ) {
    if ((old & busy) !== 0) {
      return true; // somebody else has the lock
    }
    const was = Atomics.compareExchange(s, at, old, old + add);
    if (was === old) {
      return false;
    }
    old = was;
  }
}

/**
 * Lock the LWLock's wait list against concurrent activity.
 *
 * NB: even though the wait list is locked, non-conflicting lock operations
 * may still happen concurrently.
 *
 * Time spent holding mutex should be short!
 */
export function LWLockWaitListLock(lock: LWLock): void {
  let old_state: number = 0;
  while (true) {
    // Always try once to acquire the lock directly, without setting up
    // the spin-delay infrastructure. The work necessary for that shows up
    // in profiles and is rarely necessary.
    old_state = pg_atomic_fetch_or_u32(lock.state, LW_FLAG_LOCKED);
    if ((old_state & 536870912) === 0) {
      break;
    }
    {
      // got lock
      // and then spin without atomic operations until lock is released
      const delayStatus = new SpinDelayStatus();
      init_spin_delay(delayStatus);
      while (old_state & LW_FLAG_LOCKED) {
        perform_spin_delay(delayStatus);
        old_state = pg_atomic_read_u32(lock.state);
      }
      finish_spin_delay(delayStatus);
    }
    // Retry. The lock might obviously already be re-acquired by the time
    // we're attempting to get it again.
  }
}

/**
 * Unlock the LWLock's wait list.
 *
 * Note that it can be more efficient to manipulate flags and release the
 * locks in a single atomic operation.
 */
export function LWLockWaitListUnlock(lock: LWLock): void {
  let old_state: number = 0;
  old_state = pg_atomic_fetch_and_u32(lock.state, ~LW_FLAG_LOCKED >>> 0);
}

/** Wakeup all the lockers that currently have a chance to acquire the lock. */
export function LWLockWakeup(lock: LWLock): void {
  let new_wake_in_progress: boolean = false;
  let wokeup_somebody: boolean = false;
  const wakeup = proclist_head.alloc();
  proclist_init(wakeup);
  // lock wait list while collecting backends to wake up
  LWLockWaitListLock(lock);
  const iter = proclist_mutable_iter.alloc();
  for (iter.cur = lock.waiters.head, iter.next = iter.cur === -1 ? -1 : proclist_node_get(iter.cur, 364 /* lwWaitLink */).next; iter.cur !== -1; iter.cur = iter.next, iter.next = iter.cur === -1 ? -1 : proclist_node_get(iter.cur, 364 /* lwWaitLink */).next) {
    const waiter: PGPROC = PGPROC.at(ProcGlobal.allProcs, iter.cur);
    if (wokeup_somebody && waiter.lwWaitMode === LW_EXCLUSIVE) {
      continue;
    }
    proclist_delete_offset(lock.waiters, iter.cur, 364 /* lwWaitLink */);
    proclist_push_tail_offset(wakeup, iter.cur, 364 /* lwWaitLink */);
    if (waiter.lwWaitMode !== LW_WAIT_UNTIL_FREE) {
      // Prevent additional wakeups until retryer gets to run. Backends
      // that are just waiting for the lock to become free don't retry
      // automatically.
      new_wake_in_progress = true;
      // Don't wakeup (further) exclusive locks.
      wokeup_somebody = true;
    }
    // Signal that the process isn't on the wait list anymore. This allows
    // LWLockDequeueSelf() to remove itself of the waitlist with a
    // proclist_delete(), rather than having to check if it has been
    // removed from the list.
    waiter.lwWaiting = LW_WS_PENDING_WAKEUP;
    // Once we've woken up an exclusive lock, there's no point in waking
    // up anybody else.
    if (waiter.lwWaitMode === LW_EXCLUSIVE) {
      break;
    }
  }
  {
    // unset required flags, and release lock, in one fell swoop
    const old_state = [0];
    let desired_state: number = 0;
    old_state[0] = pg_atomic_read_u32(lock.state);
    while (true) {
      desired_state = old_state[0];
      // compute desired flags
      if (new_wake_in_progress) {
        desired_state = (desired_state | LW_FLAG_WAKE_IN_PROGRESS) >>> 0;
      } else {
        desired_state = (desired_state & ~LW_FLAG_WAKE_IN_PROGRESS >>> 0) >>> 0;
      }
      if (proclist_is_empty(lock.waiters)) {
        desired_state = desired_state & ~LW_FLAG_HAS_WAITERS >>> 0;
      }
      desired_state = (desired_state & ~LW_FLAG_LOCKED >>> 0) >>> 0; // release lock
      if (pg_atomic_compare_exchange_u32(lock.state, old_state, desired_state)) {
        break;
      }
    }
  }
  // Awaken any waiters I removed from the queue.
  for (iter.cur = wakeup.head, iter.next = iter.cur === -1 ? -1 : proclist_node_get(iter.cur, 364 /* lwWaitLink */).next; iter.cur !== -1; iter.cur = iter.next, iter.next = iter.cur === -1 ? -1 : proclist_node_get(iter.cur, 364 /* lwWaitLink */).next) {
    const waiter: PGPROC = PGPROC.at(ProcGlobal.allProcs, iter.cur);
    proclist_delete_offset(wakeup, iter.cur, 364 /* lwWaitLink */);
    // Guarantee that lwWaiting being unset only becomes visible once the
    // unlink from the link has completed. Otherwise the target backend
    // could be woken up for other reason and enqueue for a new lock - if
    // that happens before the list unlink happens, the list would end up
    // being corrupted.
    //
    // The barrier pairs with the LWLockWaitListLock() when enqueuing for
    // another lock.
    pg_write_barrier();
    waiter.lwWaiting = LW_WS_NOT_WAITING;
    PGSemaphoreUnlock(waiter.sem);
  }
}

/**
 * Add ourselves to the end of the queue.
 *
 * NB: Mode can be LW_WAIT_UNTIL_FREE here!
 */
export function LWLockQueueSelf(lock: LWLock, mode: LWLockMode): void {
  // If we don't have a PGPROC structure, there's no way to wait. This
  // should never occur, since MyProc should only be null during shared
  // memory initialization.
  if (MyProc === null) {
    throw elog(24, $c, 1026, 'LWLockQueueSelf')("cannot wait without a PGPROC structure");
  }
  if (MyProc.lwWaiting !== LW_WS_NOT_WAITING) {
    throw elog(24, $c, 1029, 'LWLockQueueSelf')("queueing for lock while waiting on another one");
  }
  LWLockWaitListLock(lock);
  // setting the flag is protected by the spinlock
  pg_atomic_fetch_or_u32(lock.state, LW_FLAG_HAS_WAITERS);
  MyProc.lwWaiting = LW_WS_WAITING;
  MyProc.lwWaitMode = mode & 0xff;
  // LW_WAIT_UNTIL_FREE waiters are always at the front of the queue
  if (mode === LW_WAIT_UNTIL_FREE) {
    proclist_push_head_offset(lock.waiters, MyProcNumber, 364 /* lwWaitLink */);
  } else {
    proclist_push_tail_offset(lock.waiters, MyProcNumber, 364 /* lwWaitLink */);
  }
  // Can release the mutex now
  LWLockWaitListUnlock(lock);
}

/**
 * Remove ourselves from the waitlist.
 *
 * This is used if we queued ourselves because we thought we needed to sleep
 * but, after further checking, we discovered that we don't actually need to
 * do so.
 */
export function LWLockDequeueSelf(lock: LWLock): void {
  let on_waitlist: boolean = false;
  LWLockWaitListLock(lock);
  // Remove ourselves from the waitlist, unless we've already been removed.
  // The removal happens with the wait list lock held, so there's no race in
  // this check.
  on_waitlist = MyProc.lwWaiting === LW_WS_WAITING;
  if (on_waitlist) {
    proclist_delete_offset(lock.waiters, MyProcNumber, 364 /* lwWaitLink */);
  }
  if (proclist_is_empty(lock.waiters) && (pg_atomic_read_u32(lock.state) & LW_FLAG_HAS_WAITERS) >>> 0 !== 0) {
    pg_atomic_fetch_and_u32(lock.state, ~LW_FLAG_HAS_WAITERS >>> 0);
  }
  // XXX: combine with fetch_and above?
  LWLockWaitListUnlock(lock);
  // clear waiting state again, nice for debugging
  if (on_waitlist) {
    MyProc.lwWaiting = LW_WS_NOT_WAITING;
  } else {
    let extraWaits: number = 0;
    // Somebody else dequeued us and has or will wake us up. Deal with the
    // superfluous absorption of a wakeup.
    // Clear LW_FLAG_WAKE_IN_PROGRESS if somebody woke us before we
    // removed ourselves - they'll have set it.
    pg_atomic_fetch_and_u32(lock.state, ~LW_FLAG_WAKE_IN_PROGRESS >>> 0);
    // Now wait for the scheduled wakeup, otherwise our ->lwWaiting would
    // get reset at some inconvenient point later. Most of the time this
    // will immediately return.
    for (;;) {
      PGSemaphoreLock(MyProc.sem);
      if (MyProc.lwWaiting === LW_WS_NOT_WAITING) {
        break;
      }
      extraWaits++;
    }
    // Fix the process wait semaphore's count for any absorbed wakeups.
    while (extraWaits-- > 0) {
      PGSemaphoreUnlock(MyProc.sem);
    }
  }
}

/**
 * LWLockAcquire - acquire a lightweight lock in the specified mode
 *
 * If the lock is not available, sleep until it is.  Returns true if the lock
 * was available immediately, false if we had to sleep.
 *
 * Side effect: cancel/die interrupts are held off until lock release.
 */
export function LWLockAcquire(lock: LWLock, mode: LWLockMode): boolean {
  const proc: PGPROC = MyProc;
  let result: boolean = true;
  let extraWaits: number = 0;
  // LWLOCK_STATS
  // We can't wait if we haven't got a PGPROC.  This should only occur
  // during bootstrap or shared memory initialization.  Put an Assert here
  // to catch unsafe coding practices.
  // Ensure we will have room to remember the lock
  if (num_held_lwlocks >= MAX_SIMUL_LWLOCKS) {
    throw elog(21, $c, 1182, 'LWLockAcquire')("too many LWLocks taken");
  }
  // Lock out cancel/die interrupts until we exit the code section protected
  // by the LWLock.  This ensures that interrupts will not interfere with
  // manipulations of data structures in shared memory.
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  // Loop here to try to acquire lock after each time we are signaled by
  // LWLockRelease.
  //
  // NOTE: it might seem better to have LWLockRelease actually grant us the
  // lock, rather than retrying and possibly having to go back to sleep. But
  // in practice that is no good because it means a process swap for every
  // lock acquisition when two or more processes are contending for the same
  // lock.  Since LWLocks are normally used to protect not-very-long
  // sections of computation, a process needs to be able to acquire and
  // release the same lock many times during a single CPU time slice, even
  // in the presence of contention.  The efficiency of being able to do that
  // outweighs the inefficiency of sometimes wasting a process dispatch
  // cycle because the lock is not free when a released waiter finally gets
  // to run.  See pgsql-hackers archives for 29-Dec-01.
  for (;;) {
    let mustwait: boolean = false;
    // Try to grab the lock the first time, we're not in the waitqueue
    // yet/anymore.
    mustwait = LWLockAttemptLock(lock, mode);
    if (!mustwait) {
      break;
      // got the lock
    }
    // Ok, at this point we couldn't grab the lock on the first try. We
    // cannot simply queue ourselves to the end of the list and wait to be
    // woken up because by now the lock could long have been released.
    // Instead add us to the queue and try to grab the lock again. If we
    // succeed we need to revert the queuing and be happy, otherwise we
    // recheck the lock. If we still couldn't grab it, we know that the
    // other locker will see our queue entries when releasing since they
    // existed before we checked for the lock.
    // add to the queue
    LWLockQueueSelf(lock, mode);
    // we're now guaranteed to be woken up if necessary
    mustwait = LWLockAttemptLock(lock, mode);
    // ok, grabbed the lock the second time round, need to undo queueing
    if (!mustwait) {
      LWLockDequeueSelf(lock);
      break;
    }
    // Wait until awakened.
    //
    // It is possible that we get awakened for a reason other than being
    // signaled by LWLockRelease.  If so, loop back and wait again.  Once
    // we've gotten the LWLock, re-increment the sema by the number of
    // additional signals received.
    LWLockReportWaitStart(lock);
    for (;;) {
      PGSemaphoreLock(proc.sem);
      if (proc.lwWaiting === LW_WS_NOT_WAITING) {
        break;
      }
      extraWaits++;
    }
    // Retrying, allow LWLockRelease to release waiters again.
    pg_atomic_fetch_and_u32(lock.state, ~LW_FLAG_WAKE_IN_PROGRESS >>> 0);
    LWLockReportWaitEnd();
    // Now loop back and try to acquire lock again.
    result = false;
  }
  // Add lock to list of locks held by this backend
  held_lwlocks[num_held_lwlocks].lock = lock;
  held_lwlocks[num_held_lwlocks++].mode = mode;
  // Fix the process wait semaphore's count for any absorbed wakeups.
  while (extraWaits-- > 0) {
    PGSemaphoreUnlock(proc.sem);
  }
  return result;
}

/**
 * LWLockConditionalAcquire - acquire a lightweight lock in the specified mode
 *
 * If the lock is not available, return false with no side-effects.
 *
 * If successful, cancel/die interrupts are held off until lock release.
 */
export function LWLockConditionalAcquire(lock: LWLock, mode: LWLockMode): boolean {
  let mustwait: boolean = false;
  // Ensure we will have room to remember the lock
  if (num_held_lwlocks >= MAX_SIMUL_LWLOCKS) {
    throw elog(21, $c, 1331, 'LWLockConditionalAcquire')("too many LWLocks taken");
  }
  // Lock out cancel/die interrupts until we exit the code section protected
  // by the LWLock.  This ensures that interrupts will not interfere with
  // manipulations of data structures in shared memory.
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  // Check for the lock
  mustwait = LWLockAttemptLock(lock, mode);
  if (mustwait) {
    // Failed to get lock, so release interrupt holdoff
    set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
  } else {
    // Add lock to list of locks held by this backend
    held_lwlocks[num_held_lwlocks].lock = lock;
    held_lwlocks[num_held_lwlocks++].mode = mode;
  }
  return !mustwait;
}

/**
 * LWLockAcquireOrWait - Acquire lock, or wait until it's free
 *
 * The semantics of this function are a bit funky.  If the lock is currently
 * free, it is acquired in the given mode, and the function returns true.  If
 * the lock isn't immediately free, the function waits until it is released
 * and returns false, but does not acquire the lock.
 *
 * This is currently used for WALWriteLock: when a backend flushes the WAL,
 * holding WALWriteLock, it can flush the commit records of many other
 * backends as a side-effect.  Those other backends need to wait until the
 * flush finishes, but don't need to acquire the lock anymore.  They can just
 * wake up, observe that their records have already been flushed, and return.
 */
export function LWLockAcquireOrWait(lock: LWLock, mode: LWLockMode): boolean {
  const proc: PGPROC = MyProc;
  let mustwait: boolean = false;
  let extraWaits: number = 0;
  // Ensure we will have room to remember the lock
  if (num_held_lwlocks >= MAX_SIMUL_LWLOCKS) {
    throw elog(21, $c, 1395, 'LWLockAcquireOrWait')("too many LWLocks taken");
  }
  // Lock out cancel/die interrupts until we exit the code section protected
  // by the LWLock.  This ensures that interrupts will not interfere with
  // manipulations of data structures in shared memory.
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  // NB: We're using nearly the same twice-in-a-row lock acquisition
  // protocol as LWLockAcquire(). Check its comments for details.
  mustwait = LWLockAttemptLock(lock, mode);
  if (mustwait) {
    LWLockQueueSelf(lock, LW_WAIT_UNTIL_FREE);
    mustwait = LWLockAttemptLock(lock, mode);
    if (mustwait) {
      // Wait until awakened.  Like in LWLockAcquire, be prepared for
      // bogus wakeups.
      LWLockReportWaitStart(lock);
      for (;;) {
        PGSemaphoreLock(proc.sem);
        if (proc.lwWaiting === LW_WS_NOT_WAITING) {
          break;
        }
        extraWaits++;
      }
      LWLockReportWaitEnd();
    } else {
      // Got lock in the second attempt, undo queueing. We need to treat
      // this as having successfully acquired the lock, otherwise we'd
      // not necessarily wake up people we've prevented from acquiring
      // the lock.
      LWLockDequeueSelf(lock);
    }
  }
  // Fix the process wait semaphore's count for any absorbed wakeups.
  while (extraWaits-- > 0) {
    PGSemaphoreUnlock(proc.sem);
  }
  if (mustwait) {
    // Failed to get lock, so release interrupt holdoff
    set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
  } else {
    // Add lock to list of locks held by this backend
    held_lwlocks[num_held_lwlocks].lock = lock;
    held_lwlocks[num_held_lwlocks++].mode = mode;
  }
  return !mustwait;
}

/**
 * Does the lwlock in its current state need to wait for the variable value to
 * change?
 *
 * If we don't need to wait, and it's because the value of the variable has
 * changed, store the current value in newval.
 *
 * *result is set to true if the lock was free, and false otherwise.
 */
export function LWLockConflictsWithVar(lock: LWLock, valptr: pg_atomic_uint64, oldval: bigint, newval: Arr<bigint>, result: Arr<boolean>): boolean {
  let mustwait: boolean = false;
  let value: bigint = 0n;
  // Test first to see if it the slot is free right now.
  //
  // XXX: the unique caller of this routine, WaitXLogInsertionsToFinish()
  // via LWLockWaitForVar(), uses an implied barrier with a spinlock before
  // this, so we don't need a memory barrier here as far as the current
  // usage is concerned.  But that might not be safe in general.
  mustwait = (pg_atomic_read_u32(lock.state) & LW_VAL_EXCLUSIVE) !== 0;
  if (!mustwait) {
    result[0] = true;
    return false;
  }
  result[0] = false;
  // Reading this value atomically is safe even on platforms where uint64
  // cannot be read without observing a torn value.
  value = pg_atomic_read_u64(valptr);
  if (value !== oldval) {
    mustwait = false;
    newval[0] = value;
  } else {
    mustwait = true;
  }
  return mustwait;
}

/**
 * LWLockWaitForVar - Wait until lock is free, or a variable is updated.
 *
 * If the lock is held and *valptr equals oldval, waits until the lock is
 * either freed, or the lock holder updates *valptr by calling
 * LWLockUpdateVar.  If the lock is free on exit (immediately or after
 * waiting), returns true.  If the lock is still held, but *valptr no longer
 * matches oldval, returns false and sets *newval to the current value in
 * *valptr.
 *
 * Note: this function ignores shared lock holders; if the lock is held
 * in shared mode, returns 'true'.
 *
 * Be aware that LWLockConflictsWithVar() does not include a memory barrier,
 * hence the caller of this function may want to rely on an explicit barrier or
 * an implied barrier via spinlock or LWLock to avoid memory ordering issues.
 */
export function LWLockWaitForVar(lock: LWLock, valptr: pg_atomic_uint64, oldval: bigint, newval: Arr<bigint>): boolean {
  const proc: PGPROC = MyProc;
  let extraWaits: number = 0;
  const result = [false];
  // Lock out cancel/die interrupts while we sleep on the lock.  There is no
  // cleanup mechanism to remove us from the wait queue if we got
  // interrupted.
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  // Loop here to check the lock's status after each time we are signaled.
  for (;;) {
    let mustwait: boolean = false;
    mustwait = LWLockConflictsWithVar(lock, valptr, oldval, newval, result);
    if (!mustwait) {
      break;
    }
    // the lock was free or value didn't match
    // Add myself to wait queue. Note that this is racy, somebody else
    // could wakeup before we're finished queuing. NB: We're using nearly
    // the same twice-in-a-row lock acquisition protocol as
    // LWLockAcquire(). Check its comments for details. The only
    // difference is that we also have to check the variable's values when
    // checking the state of the lock.
    LWLockQueueSelf(lock, LW_WAIT_UNTIL_FREE);
    // Clear LW_FLAG_WAKE_IN_PROGRESS flag, to make sure we get woken up
    // as soon as the lock is released.
    pg_atomic_fetch_and_u32(lock.state, ~LW_FLAG_WAKE_IN_PROGRESS >>> 0);
    // We're now guaranteed to be woken up if necessary. Recheck the lock
    // and variables state.
    mustwait = LWLockConflictsWithVar(lock, valptr, oldval, newval, result);
    // Ok, no conflict after we queued ourselves. Undo queueing.
    if (!mustwait) {
      LWLockDequeueSelf(lock);
      break;
    }
    // Wait until awakened.
    //
    // It is possible that we get awakened for a reason other than being
    // signaled by LWLockRelease.  If so, loop back and wait again.  Once
    // we've gotten the LWLock, re-increment the sema by the number of
    // additional signals received.
    LWLockReportWaitStart(lock);
    for (;;) {
      PGSemaphoreLock(proc.sem);
      if (proc.lwWaiting === LW_WS_NOT_WAITING) {
        break;
      }
      extraWaits++;
    }
    LWLockReportWaitEnd();
    // Now loop back and check the status of the lock again.
  }
  // Fix the process wait semaphore's count for any absorbed wakeups.
  while (extraWaits-- > 0) {
    PGSemaphoreUnlock(proc.sem);
  }
  // Now okay to allow cancel/die interrupts.
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
  return result[0];
}

/**
 * LWLockUpdateVar - Update a variable and wake up waiters atomically
 *
 * Sets *valptr to 'val', and wakes up all processes waiting for us with
 * LWLockWaitForVar().  It first sets the value atomically and then wakes up
 * waiting processes so that any process calling LWLockWaitForVar() on the same
 * lock is guaranteed to see the new value, and act accordingly.
 *
 * The caller must be holding the lock in exclusive mode.
 */
export function LWLockUpdateVar(lock: LWLock, valptr: pg_atomic_uint64, val: bigint): void {
  // Note that pg_atomic_exchange_u64 is a full barrier, so we're guaranteed
  // that the variable is updated before waking up waiters.
  pg_atomic_exchange_u64(valptr, val);
  const wakeup = proclist_head.alloc();
  proclist_init(wakeup);
  LWLockWaitListLock(lock);
  const iter = proclist_mutable_iter.alloc();
  // See if there are any LW_WAIT_UNTIL_FREE waiters that need to be woken
  // up. They are always in the front of the queue.
  for (iter.cur = lock.waiters.head, iter.next = iter.cur === -1 ? -1 : proclist_node_get(iter.cur, 364 /* lwWaitLink */).next; iter.cur !== -1; iter.cur = iter.next, iter.next = iter.cur === -1 ? -1 : proclist_node_get(iter.cur, 364 /* lwWaitLink */).next) {
    const waiter: PGPROC = PGPROC.at(ProcGlobal.allProcs, iter.cur);
    if (waiter.lwWaitMode !== LW_WAIT_UNTIL_FREE) {
      break;
    }
    proclist_delete_offset(lock.waiters, iter.cur, 364 /* lwWaitLink */);
    proclist_push_tail_offset(wakeup, iter.cur, 364 /* lwWaitLink */);
    // see LWLockWakeup()
    waiter.lwWaiting = LW_WS_PENDING_WAKEUP;
  }
  // We are done updating shared state of the lock itself.
  LWLockWaitListUnlock(lock);
  // Awaken any waiters I removed from the queue.
  for (iter.cur = wakeup.head, iter.next = iter.cur === -1 ? -1 : proclist_node_get(iter.cur, 364 /* lwWaitLink */).next; iter.cur !== -1; iter.cur = iter.next, iter.next = iter.cur === -1 ? -1 : proclist_node_get(iter.cur, 364 /* lwWaitLink */).next) {
    const waiter: PGPROC = PGPROC.at(ProcGlobal.allProcs, iter.cur);
    proclist_delete_offset(wakeup, iter.cur, 364 /* lwWaitLink */);
    // check comment in LWLockWakeup() about this barrier
    pg_write_barrier();
    waiter.lwWaiting = LW_WS_NOT_WAITING;
    PGSemaphoreUnlock(waiter.sem);
  }
}

/**
 * LWLockRelease - release a previously acquired lock
 *
 * NB: This will leave lock->owner pointing to the current backend (if
 * LOCK_DEBUG is set). This is somewhat intentional, as it makes it easier to
 * debug cases of missing wakeups during lock release.
 */
export function LWLockRelease(lock: LWLock): void {
  let mode: LWLockMode = 0;
  let oldstate: number = 0;
  let check_waiters: boolean = false;
  let i: number = 0;
  // Remove lock from list of locks held.  Usually, but not always, it will
  // be the latest-acquired lock; so search array backwards.
  for (i = num_held_lwlocks; --i >= 0; ) {
    if (samePtr(lock, held_lwlocks[i].lock)) {
      break;
    }
  }
  if (i < 0) {
    throw elog(21, $c, 1783, 'LWLockRelease')("lock %s is not held", GetLWTrancheName(lock.tranche));
  }
  mode = held_lwlocks[i].mode;
  num_held_lwlocks--;
  for (; i < num_held_lwlocks; i++) {
    held_lwlocks[i].$set(held_lwlocks[i + 1]);
  }
  // Release my hold on lock, after that it can immediately be acquired by
  // others, even if we still have to wakeup other waiters.
  if (mode === LW_EXCLUSIVE) {
    oldstate = pg_atomic_sub_fetch_u32(lock.state, LW_VAL_EXCLUSIVE);
  } else {
    oldstate = pg_atomic_sub_fetch_u32(lock.state, LW_VAL_SHARED);
  }
  // nobody else can have that kind of lock
  // Check if we're still waiting for backends to get scheduled, if so,
  // don't wake them up again.
  if ((oldstate & LW_FLAG_HAS_WAITERS) >>> 0 !== 0 && (oldstate & LW_FLAG_WAKE_IN_PROGRESS) === 0 && (oldstate & LW_LOCK_MASK) === 0) {
    check_waiters = true;
  } else {
    check_waiters = false;
  }
  // As waking up waiters requires the spinlock to be acquired, only do so
  // if necessary.
  if (check_waiters) {
    // XXX: remove before commit?
    LWLockWakeup(lock);
  }
  // Now okay to allow cancel/die interrupts.
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/** LWLockReleaseClearVar - release a previously acquired lock, reset variable */
export function LWLockReleaseClearVar(lock: LWLock, valptr: pg_atomic_uint64, val: bigint): void {
  // Note that pg_atomic_exchange_u64 is a full barrier, so we're guaranteed
  // that the variable is updated before releasing the lock.
  pg_atomic_exchange_u64(valptr, val);
  LWLockRelease(lock);
}

/**
 * LWLockReleaseAll - release all currently-held locks
 *
 * Used to clean up after ereport(ERROR). An important difference between this
 * function and retail LWLockRelease calls is that InterruptHoldoffCount is
 * unchanged by this operation.  This is necessary since InterruptHoldoffCount
 * has been set to an appropriate level earlier in error recovery. We could
 * decrement it below zero if we allow it to drop for each released lock!
 *
 * Note that this function must be safe to call even before the LWLock
 * subsystem has been initialized (e.g., during early startup failures).
 * In that case, num_held_lwlocks will be 0 and we do nothing.
 */
export function LWLockReleaseAll(): void {
  while (num_held_lwlocks > 0) {
    set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0); // match the upcoming RESUME_INTERRUPTS
    LWLockRelease(held_lwlocks[num_held_lwlocks - 1].lock);
  }
}

/**
 * LWLockHeldByMe - test whether my process holds a lock in any mode
 *
 * This is meant as debug support only.
 */
export function LWLockHeldByMe(lock: LWLock): boolean {
  let i: number = 0;
  for (i = 0; i < num_held_lwlocks; i++) {
    if (samePtr(held_lwlocks[i].lock, lock)) {
      return true;
    }
  }
  return false;
}

/**
 * LWLockAnyHeldByMe - test whether my process holds any of an array of locks
 *
 * This is meant as debug support only.
 */
export function LWLockAnyHeldByMe(lock: LWLock, nlocks: number, stride: number): boolean {
  let held_lock_addr: Ptr = null;
  let begin: Ptr = null;
  let end: Ptr = null;
  let i: number = 0;
  begin = lock;
  end = begin.$add(nlocks * stride);
  for (i = 0; i < num_held_lwlocks; i++) {
    held_lock_addr = held_lwlocks[i].lock;
    if (held_lock_addr.$o >= begin.$o && held_lock_addr.$o < end.$o && (held_lock_addr.$o - begin.$o) % stride === 0) {
      return true;
    }
  }
  return false;
}

/**
 * LWLockHeldByMeInMode - test whether my process holds a lock in given mode
 *
 * This is meant as debug support only.
 */
export function LWLockHeldByMeInMode(lock: LWLock, mode: LWLockMode): boolean {
  let i: number = 0;
  for (i = 0; i < num_held_lwlocks; i++) {
    if (samePtr(held_lwlocks[i].lock, lock) && held_lwlocks[i].mode === mode) {
      return true;
    }
  }
  return false;
}

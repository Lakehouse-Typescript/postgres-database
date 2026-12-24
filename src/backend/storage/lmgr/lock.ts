// lock.c
//   POSTGRES primary lock mechanism
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/lmgr/lock.c
//
// NOTES
//   A lock table is a shared memory hash table.  When
//   a process tries to acquire a lock of a type that conflicts
//   with existing locks, it is put to sleep using the routines
//   in storage/lmgr/proc.c.
//
//   For the most part, this code should be invoked via lmgr.c
//   or another lock-management module, not directly.
//
// Interface:
//
// LockManagerShmemInit(), GetLocksMethodTable(), GetLockTagsMethodTable(),
// LockAcquire(), LockRelease(), LockReleaseAll(),
// LockCheckConflicts(), GrantLock()
import { RegisterTwoPhaseRecord, TwoPhaseGetDummyProc, TwoPhaseGetXidByVirtualXID, max_prepared_xacts } from '../../access/transam/twophase.ts';
import { RecoveryInProgress, wal_level } from '../../access/transam/xlog.ts';
import { InRecovery, standbyState } from '../../access/transam/xlogutils.ts';
import { BackendPidGetProcWithLock, ProcNumberGetProc } from '../ipc/procarray.ts';
import { ShmemRequestStructWithOpts } from '../ipc/shmem.ts';
import { ShmemRequestHashWithOpts } from '../ipc/shmem_hash.ts';
import { LogAccessExclusiveLock, LogAccessExclusiveLockPrepare, StandbyAcquireAccessExclusiveLock } from '../ipc/standby.ts';
import { DeadLockReport } from './deadlock.ts';
import { DescribeLockTag } from './lmgr.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from './lwlock.ts';
import { GetLockHoldersAndWaiters, JoinWaitQueue, MyProc, ProcGlobal, ProcLockWakeup, ProcSleep } from './proc.ts';
import { pgstat_count_lock_fastpath_exceeded } from '../../utils/activity/pgstat_lock.ts';
import { errcode, errcontext_msg, errdetail_log_plural, errhint, errmsg, error_context_stack, set_error_context_stack } from '../../utils/error/elog.ts';
import { CritSectionCount, MaxBackends, MyDatabaseId, MyProcNumber, MyProcPid, set_CritSectionCount } from '../../utils/init/globals.ts';
import { set_ps_display_remove_suffix, set_ps_display_suffix } from '../../utils/misc/ps_status.ts';
import { CurrentMemoryContext, TopMemoryContext, add_size, mul_size } from '../../utils/mmgr/mcxt.ts';
import { CurrentResourceOwner, ResourceOwnerForgetLock, ResourceOwnerGetParent, ResourceOwnerRememberLock } from '../../utils/resowner/resowner.ts';
import { initStringInfo } from '../../../common/stringinfo.ts';
import { FullTransactionId, InvalidTransactionId } from '../../../include/access/transam.ts';
import { TWOPHASE_RM_LOCK_ID } from '../../../include/access/twophase_rmgr.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { STANDBY_SNAPSHOT_PENDING } from '../../../include/access/xlogutils.ts';
import { dlist_iter, dlist_mutable_iter } from '../../../include/lib/ilist.ts';
import { dclist_count, dclist_delete_from_thoroughly, dclist_init, dlist_delete, dlist_init, dlist_is_empty, dlist_push_tail } from '../../../include/lib/ilist.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { BlockedProcData, BlockedProcsData, InvalidLocalTransactionId, LOCALLOCK, LOCALLOCKOWNER, LOCALLOCKTAG, LOCK, LOCKACQUIRE_ALREADY_CLEAR, LOCKACQUIRE_ALREADY_HELD, LOCKACQUIRE_NOT_AVAIL, LOCKACQUIRE_OK, LockData, LockInstanceData, LockMethodData, PROCLOCK, PROCLOCKTAG, VirtualTransactionId } from '../../../include/storage/lock.ts';
import { AccessExclusiveLock, ExclusiveLock, MaxLockMode, NoLock, RowExclusiveLock, ShareLock, xl_standby_lock } from '../../../include/storage/lockdefs.ts';
import { DEFAULT_LOCKMETHOD, LOCKTAG, LOCKTAG_OBJECT, LOCKTAG_RELATION, LOCKTAG_RELATION_EXTEND, LOCKTAG_TRANSACTION, LOCKTAG_VIRTUALTRANSACTION } from '../../../include/storage/locktag.ts';
import { LOG2_NUM_LOCK_PARTITIONS, LWLockPadded, LW_EXCLUSIVE, LW_SHARED, NUM_LOCK_PARTITIONS } from '../../../include/storage/lwlock.ts';
import { FP_LOCK_SLOTS_PER_GROUP, PGPROC, PROC_WAIT_STATUS_ERROR, PROC_WAIT_STATUS_OK, PROC_WAIT_STATUS_WAITING } from '../../../include/storage/proc.ts';
import { ShmemCallbacks, ShmemHashOpts, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { ErrorContextCallback } from '../../../include/utils/elog.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_ENTER_NULL, HASH_FIND, HASH_REMOVE, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { pg_atomic_read_u64, pg_atomic_write_u64 } from '../../../runtime/atomics.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, allocObjs, allocator, arrIn, asView, bare, containerOf, elemAt, fillAs, globalRef, lazyObjs, memcpy, memset, numbers, reallocArr, reallocOf, refAt, reserve, reserved, samePtr, setArr, setPlain, shl64, sizeof, struct, viewRef } from '../../../runtime/c.ts';
import { DatumGetUInt32 } from '../../../runtime/datum.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../../runtime/error.ts';
import { get_hash_value, hash_create, hash_destroy, hash_get_num_entries, hash_search, hash_search_with_hash_value, hash_seq_init, hash_seq_search, hash_seq_term, hash_update_hash_key } from '../../../runtime/hash.ts';
import { pfree } from '../../../runtime/memory.ts';
import { SpinLockInit, spinOff, spinOn } from '../../../runtime/process.ts';
import type { LocalTransactionId, TransactionId } from '../../../include/c.ts';
import type { dclist_head, dlist_head } from '../../../include/lib/ilist.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { LockAcquireResult } from '../../../include/storage/lock.ts';
import type { LOCKMASK, LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { LOCKMETHODID } from '../../../include/storage/locktag.ts';
import type { LWLock } from '../../../include/storage/lwlock.ts';
import type { ProcWaitStatus } from '../../../include/storage/proc.ts';
import type { slock_t } from '../../../include/storage/s_lock.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const FAST_PATH_LOCKNUMBER_OFFSET = 1;
export const FAST_PATH_BITS_PER_SLOT = 3;

/** Record that's written to 2PC state file when a lock is persisted */
export class TwoPhaseLockRecord extends bare(LOCKTAG) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get lockmode(): LOCKMODE { return this.$m.getI32(this.$o + 16); }
  set lockmode(v: LOCKMODE) { this.$m.setI32(this.$o + 16, v); }
  static of(p: any): TwoPhaseLockRecord { return p === null || p.constructor === TwoPhaseLockRecord ? p : p.$m !== undefined ? new TwoPhaseLockRecord(p.$m, p.$o) : asView(TwoPhaseLockRecord, p); }
  static at(p: Ptr, i: number): TwoPhaseLockRecord { return new TwoPhaseLockRecord(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): TwoPhaseLockRecord { return new TwoPhaseLockRecord(p.$m, p.$o + n); }
  static alloc(n: number = 20): TwoPhaseLockRecord { const o = reserve(n); return new TwoPhaseLockRecord(reserved, o); }
  static palloc(n: number = 20): TwoPhaseLockRecord { const o = allocator.take(allocator.current(), n); return new TwoPhaseLockRecord(reserved, o); }
  static $size = 20;
}

export class FastPathStrongRelationLockData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get mutex(): slock_t { return this.$m.getI32(this.$o); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o, v); }
  count$at(i: number): number { return this.$m.getU32(this.$o + 4 + i * 4); }
  count$put(i: number, v: number): number { this.$m.setU32(this.$o + 4 + i * 4, v); return v; }
  get count(): Arr<number> { return arrIn(this.$m, this.$o + 4, "u32", 1024) as any; }
  set count(v: Arr<number>) { setArr(this.count, v, 1024); }
  static of(p: any): FastPathStrongRelationLockData { return p === null || p.constructor === FastPathStrongRelationLockData ? p : p.$m !== undefined ? new FastPathStrongRelationLockData(p.$m, p.$o) : asView(FastPathStrongRelationLockData, p); }
  static at(p: Ptr, i: number): FastPathStrongRelationLockData { return new FastPathStrongRelationLockData(p.$m, p.$o + i * 4100); }
  static from(p: Ptr, n: number): FastPathStrongRelationLockData { return new FastPathStrongRelationLockData(p.$m, p.$o + n); }
  static alloc(n: number = 4100): FastPathStrongRelationLockData { const o = reserve(n); return new FastPathStrongRelationLockData(reserved, o); }
  static palloc(n: number = 4100): FastPathStrongRelationLockData { const o = allocator.take(allocator.current(), n); return new FastPathStrongRelationLockData(reserved, o); }
  static $size = 4100;
}

export class PerLockTagEntry extends Struct {
  /** identifies the lockable object */
  lock: LOCKTAG = LOCKTAG.alloc();
  /** is any lockmode held at session level? */
  sessLock: boolean = false;
  /** is any lockmode held at xact level? */
  xactLock: boolean = false;
  $copy(s: any): void { this.lock.$set(s.lock); this.sessLock = s.sessLock; this.xactLock = s.xactLock; }
  $clear(): void { memset(this.lock, 0, LOCKTAG.$size); this.sessLock = false; this.xactLock = false; }
  static at(p: PerLockTagEntry, i: number): PerLockTagEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 20;
  static $layout: Layout = [["lock", 0, "mem", 0, () => LOCKTAG], ["sessLock", 16, "bool", 0], ["xactLock", 17, "bool", 0]];
}

/** For error reports. */
const $c = 'lock.c';

// GUC variables
export let max_locks_per_xact: number = 0; // used to set the lock table size
export function set_max_locks_per_xact(v: number): number { return (max_locks_per_xact = v); }

export let log_lock_failures: boolean = false;
export function set_log_lock_failures(v: boolean): boolean { return (log_lock_failures = v); }

// Data structures defining the semantics of the standard lock methods.
//
// The conflict table defines the semantics of the various lock modes.
export const LockConflicts: Arr<LOCKMASK> = new Int32Array([0, 256, 384, 480, 496, 472, 504, 508, 510]);

// AccessShareLock
// RowShareLock
// RowExclusiveLock
// ShareUpdateExclusiveLock
// ShareLock
// ShareRowExclusiveLock
// ExclusiveLock
// AccessExclusiveLock
// Names of lock modes, for debug printouts
export const lock_mode_names: Arr<Ptr> = [$("INVALID"), $("AccessShareLock"), $("RowShareLock"), $("RowExclusiveLock"), $("ShareUpdateExclusiveLock"), $("ShareLock"), $("ShareRowExclusiveLock"), $("ExclusiveLock"), $("AccessExclusiveLock")];

export let Dummy_trace: boolean = false;
export function set_Dummy_trace(v: boolean): boolean { return (Dummy_trace = v); }

export const default_lockmethod: LockMethodData = struct(LockMethodData, { numLockModes: MaxLockMode, conflictTab: LockConflicts, lockModeNames: lock_mode_names, trace_flag: globalRef(() => Dummy_trace, (v) => { Dummy_trace = v; }, "bool") });
export const user_lockmethod: LockMethodData = struct(LockMethodData, { numLockModes: MaxLockMode, conflictTab: LockConflicts, lockModeNames: lock_mode_names, trace_flag: globalRef(() => Dummy_trace, (v) => { Dummy_trace = v; }, "bool") });

// map from lock method id to the lock table data structures
export const LockMethods: Arr<LockMethodData> = [null, default_lockmethod, user_lockmethod];

// Record that's written to 2PC state file when a lock is persisted
// Count of the number of fast path lock slots we believe to be used.  This
// might be higher than the real number if another backend has transferred
// our locks to the primary lock table, but it can never be lower than the
// real value, since only we can acquire locks on our own behalf.
//
// XXX Allocate a static array of the maximum size. We could use a pointer
// and then allocate just the right size to save a couple kB, but then we
// would have to initialize that, while for the static array that happens
// automatically. Doesn't seem worth the extra complexity.
export const FastPathLocalUseCounts: Arr<number> = numbers(Int32Array, 1024);

// Flag to indicate if the relation extension lock is held by this backend.
// This flag is used to ensure that while holding the relation extension lock
// we don't try to acquire a heavyweight lock on any other object.  This
// restriction implies that the relation extension lock won't ever participate
// in the deadlock cycle because we can never wait for any other heavyweight
// lock after acquiring this lock.
//
// Such a restriction is okay for relation extension locks as unlike other
// heavyweight locks these are not held till the transaction end.  These are
// taken for a short duration to extend a particular relation and then
// released.
export let IsRelationExtensionLockHeld: boolean = false;
export function set_IsRelationExtensionLockHeld(v: boolean): boolean { return (IsRelationExtensionLockHeld = v); }

// Number of fast-path locks per backend - size of the arrays in PGPROC.
// This is set only once during start, before initializing shared memory,
// and remains constant after that.
//
// We set the limit based on max_locks_per_transaction GUC, because that's
// the best information about expected number of locks per backend we have.
// See InitializeFastPathLocks() for details.
export let FastPathLockGroupsPerBackend: number = 0;
export function set_FastPathLockGroupsPerBackend(v: number): number { return (FastPathLockGroupsPerBackend = v); }

// Macros to calculate the fast-path group and index for a relation.
//
// The formula is a simple hash function, designed to spread the OIDs a bit,
// so that even contiguous values end up in different groups. In most cases
// there will be gaps anyway, but the multiplication should help a bit.
//
// The selected constant (49157) is a prime not too close to 2^k, and it's
// small enough to not cause overflows (in 64-bit).
//
// We can assume that FastPathLockGroupsPerBackend is a power-of-two per
// InitializeFastPathLocks().
// Given the group/slot indexes, calculate the slot index in the whole array
// of fast-path lock slots.
// Given a slot index (into the whole per-backend array), calculated using
// the FAST_PATH_SLOT macro, split it into group and index (in the group).
// Macros for manipulating proc->fpLockBits
// The fast-path lock mechanism is concerned only with relation locks on
// unshared relations by backends bound to a database.  The fast-path
// mechanism exists mostly to accelerate acquisition and release of locks
// that rarely conflict.  Because ShareUpdateExclusiveLock is
// self-conflicting, it can't use the fast-path mechanism; but it also does
// not conflict with any of the locks that do, so we can ignore it completely.
// To make the fast-path lock mechanism work, we must have some way of
// preventing the use of the fast-path when a conflicting lock might be present.
// We partition* the locktag space into FAST_PATH_STRONG_LOCK_HASH_PARTITIONS,
// and maintain an integer count of the number of "strong" lockers
// in each partition.  When any "strong" lockers are present (which is
// hopefully not very often), the fast-path mechanism can't be used, and we
// must fall back to the slower method of pushing matching locks directly
// into the main lock tables.
//
// The deadlock detector does not know anything about the fast path mechanism,
// so any locks that might be involved in a deadlock must be transferred from
// the fast-path queues to the main lock table.
export let FastPathStrongRelationLocks: FastPathStrongRelationLockData = null;
export function set_FastPathStrongRelationLocks(v: FastPathStrongRelationLockData): FastPathStrongRelationLockData { return (FastPathStrongRelationLocks = v); }

export const LockManagerShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: LockManagerShmemRequest, init_fn: LockManagerShmemInit });

// Pointers to hash tables containing lock state
//
// The LockMethodLockHash and LockMethodProcLockHash hash tables are in
// shared memory; LockMethodLocalHash is local to each backend.
export let LockMethodLockHash: HTAB = null;
export function set_LockMethodLockHash(v: HTAB): HTAB { return (LockMethodLockHash = v); }

export let LockMethodProcLockHash: HTAB = null;
export function set_LockMethodProcLockHash(v: HTAB): HTAB { return (LockMethodProcLockHash = v); }

export let LockMethodLocalHash: HTAB = null;
export function set_LockMethodLocalHash(v: HTAB): HTAB { return (LockMethodLocalHash = v); }

// private state for error cleanup
export let StrongLockInProgress: LOCALLOCK = null;
export function set_StrongLockInProgress(v: LOCALLOCK): LOCALLOCK { return (StrongLockInProgress = v); }

export let awaitedLock: LOCALLOCK = null;
export function set_awaitedLock(v: LOCALLOCK): LOCALLOCK { return (awaitedLock = v); }

export let awaitedOwner: ResourceOwnerData = null;
export function set_awaitedOwner(v: ResourceOwnerData): ResourceOwnerData { return (awaitedOwner = v); }

// not LOCK_DEBUG

// not LOCK_DEBUG

/**
 * Register the lock manager's shmem data structures.
 *
 * In addition to this, each backend must also call InitLockManagerAccess() to
 * create the locallock hash table.
 */
export function LockManagerShmemRequest(arg: any): void {
  let max_table_size: bigint = 0n;
  // Compute sizes for lock hashtables.
  max_table_size = BigInt(mul_size(max_locks_per_xact, add_size(MaxBackends, max_prepared_xacts)));
  // Hash table for LOCK structs.  This stores per-locked-object
  // information.
  ShmemRequestHashWithOpts(struct(ShmemHashOpts, { name_: $("LOCK hash"), nelems: max_table_size, hash_info: { num_partitions: 16n, keysize: LOCKTAG.$size, entrysize: sizeof(LOCK) }, hash_flags: 41, ptr_: globalRef(() => LockMethodLockHash, (v) => { LockMethodLockHash = v; }, "ptr") }));
  // Assume an average of 2 holders per lock
  max_table_size = BigInt.asIntN(64, max_table_size * 2n);
  ShmemRequestHashWithOpts(struct(ShmemHashOpts, { name_: $("PROCLOCK hash"), nelems: max_table_size, hash_info: { num_partitions: 16n, keysize: PROCLOCKTAG.$size, entrysize: sizeof(PROCLOCK), hash: proclock_hash }, hash_flags: 73, ptr_: globalRef(() => LockMethodProcLockHash, (v) => { LockMethodProcLockHash = v; }, "ptr") }));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Fast Path Strong Relation Lock Data"), size: FastPathStrongRelationLockData.$size, ptr: viewRef(globalRef(() => FastPathStrongRelationLocks, (v) => { FastPathStrongRelationLocks = v; }, "ptr"), FastPathStrongRelationLockData) }));
}

export function LockManagerShmemInit(arg: any): void {
  SpinLockInit(refAt(FastPathStrongRelationLocks, 0, "i32"));
}

/** Initialize the lock manager's backend-private data structures. */
export function InitLockManagerAccess(): void {
  // Allocate non-shared hash table for LOCALLOCK structs.  This stores lock
  // counts and resource owner information.
  const info = new HASHCTL();
  info.keysize = sizeof(LOCALLOCKTAG);
  info.entrysize = LOCALLOCK.$size, info.$entry = LOCALLOCK;
  LockMethodLocalHash = hash_create($("LOCALLOCK hash"), 16n, info, HASH_ELEM | HASH_BLOBS);
}

/** Fetch the lock method table associated with a given lock */
export function GetLocksMethodTable(lock: LOCK): LockMethodData {
  const lockmethodid: LOCKMETHODID = lock.$m.getU8(lock.$o + 15 /* tag.locktag_lockmethodid */);
  return LockMethods[lockmethodid];
}

/** Fetch the lock method table associated with a given locktag */
export function GetLockTagsMethodTable(locktag: LOCKTAG): LockMethodData {
  const lockmethodid: LOCKMETHODID = locktag.locktag_lockmethodid;
  return LockMethods[lockmethodid];
}

/**
 * Compute the hash code associated with a LOCKTAG.
 *
 * To avoid unnecessary recomputations of the hash code, we try to do this
 * just once per function, and then pass it around as needed.  Aside from
 * passing the hashcode to hash_search_with_hash_value(), we can extract
 * the lock partition number from the hashcode.
 */
export function LockTagHashCode(locktag: LOCKTAG): number {
  return get_hash_value(LockMethodLockHash, locktag);
}

/**
 * Compute the hash code associated with a PROCLOCKTAG.
 *
 * Because we want to use just one set of partition locks for both the
 * LOCK and PROCLOCK hash tables, we have to make sure that PROCLOCKs
 * fall into the same partition number as their associated LOCKs.
 * dynahash.c expects the partition number to be the low-order bits of
 * the hash code, and therefore a PROCLOCKTAG's hash code must have the
 * same low-order bits as the associated LOCKTAG's hash code.  We achieve
 * this with this specialized hash function.
 */
export function proclock_hash(key: any, keysize: number): number {
  const proclocktag: PROCLOCKTAG = PROCLOCKTAG.of(key);
  let lockhash: number = 0;
  let procptr: Datum = 0;
  // Look into the associated LOCK object, and compute its hash code
  lockhash = LockTagHashCode(proclocktag.myLock);
  // To make the hash code also depend on the PGPROC, we xor the proc
  // struct's address into the hash code, left-shifted so that the
  // partition-number bits don't change.  Since this is only a hash, we
  // don't care if we lose high-order bits of the address; use an
  // intermediate variable to suppress cast-pointer-to-int warnings.
  procptr = proclocktag.myProc ?? 0;
  lockhash = (lockhash ^ (DatumGetUInt32(procptr) << LOG2_NUM_LOCK_PARTITIONS) >>> 0) >>> 0;
  return lockhash;
}

/**
 * Compute the hash code associated with a PROCLOCKTAG, given the hashcode
 * for its underlying LOCK.
 *
 * We use this just to avoid redundant calls of LockTagHashCode().
 */
export function ProcLockHashCode(proclocktag: PROCLOCKTAG, hashcode: number): number {
  let lockhash: number = hashcode;
  let procptr: Datum = 0;
  // This must match proclock_hash()!
  procptr = proclocktag.myProc ?? 0;
  lockhash = (lockhash ^ (DatumGetUInt32(procptr) << LOG2_NUM_LOCK_PARTITIONS) >>> 0) >>> 0;
  return lockhash;
}

/** Given two lock modes, return whether they would conflict. */
export function DoLockModesConflict(mode1: LOCKMODE, mode2: LOCKMODE): boolean {
  const lockMethodTable: LockMethodData = LockMethods[DEFAULT_LOCKMETHOD];
  if (lockMethodTable.conflictTab[mode1] & 1 << mode2) {
    return true;
  }
  return false;
}

/**
 * LockHeldByMe -- test whether lock 'locktag' is held by the current
 *   transaction
 *
 * Returns true if current transaction holds a lock on 'tag' of mode
 * 'lockmode'.  If 'orstronger' is true, a stronger lockmode is also OK.
 * ("Stronger" is defined as "numerically higher", which is a bit
 * semantically dubious but is OK for the purposes we use this for.)
 */
export function LockHeldByMe(locktag: LOCKTAG, lockmode: LOCKMODE, orstronger: boolean): boolean {
  let locallock: LOCALLOCK = null;
  const localtag = LOCALLOCKTAG.alloc();
  // See if there is a LOCALLOCK entry for this lock and lockmode
  memset(localtag, 0, sizeof(LOCALLOCKTAG)); // must clear padding
  setPlain(localtag, locktag, 16);
  localtag.mode = lockmode;
  locallock = hash_search(LockMethodLocalHash, localtag, HASH_FIND, null);
  if (locallock !== null && locallock.nLocks > 0) {
    return true;
  }
  if (orstronger) {
    let slockmode: LOCKMODE = 0;
    for (slockmode = lockmode + 1; slockmode <= MaxLockMode; slockmode++) {
      if (LockHeldByMe(locktag, slockmode, false)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * GetAnyGrantedHeavyweightLock -- find some heavyweight lock this backend owns
 *
 * Returns true and stores the tag of an arbitrary granted lock in *locktag if
 * the local lock table represents any lock we own, false otherwise.  Which
 * lock is reported is unspecified when we hold several; callers use it only to
 * give the user a starting point.
 *
 * A LOCALLOCK entry can remain after an unsuccessful lock acquisition, so only
 * entries with a positive local hold count represent locks we own.
 */
export function GetAnyGrantedHeavyweightLock(locktag: LOCKTAG): boolean {
  let locallock: LOCALLOCK = null;
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, LockMethodLocalHash);
  while ((locallock = hash_seq_search(status)) !== null) {
    if (locallock.nLocks > 0) {
      setPlain(locktag, locallock.tag, 16);
      hash_seq_term(status);
      return true;
    }
  }
  return false;
}

/**
 * LockHasWaiters -- look up 'locktag' and check if releasing this
 *   lock would wake up other processes waiting for it.
 */
export function LockHasWaiters(locktag: LOCKTAG, lockmode: LOCKMODE, sessionLock: boolean): boolean {
  const lockmethodid: LOCKMETHODID = locktag.locktag_lockmethodid;
  let lockMethodTable: LockMethodData = null;
  let locallock: LOCALLOCK = null;
  let lock: LOCK = null;
  let proclock: PROCLOCK = null;
  let partitionLock: LWLock = null;
  let hasWaiters: boolean = false;
  if (lockmethodid <= 0 || lockmethodid >= 3) {
    throw elog(21, $c, 737, 'LockHasWaiters')("unrecognized lock method: %d", lockmethodid);
  }
  lockMethodTable = LockMethods[lockmethodid];
  if (lockmode <= 0 || lockmode > lockMethodTable.numLockModes) {
    throw elog(21, $c, 740, 'LockHasWaiters')("unrecognized lock mode: %d", lockmode);
  }
  const localtag = LOCALLOCKTAG.alloc();
  // Find the LOCALLOCK entry for this lock and lockmode
  memset(localtag, 0, sizeof(LOCALLOCKTAG)); // must clear padding
  setPlain(localtag, locktag, 16);
  localtag.mode = lockmode;
  locallock = hash_search(LockMethodLocalHash, localtag, HASH_FIND, null);
  // let the caller print its own error message, too. Do not ereport(ERROR).
  if (locallock === null || locallock.nLocks <= 0) {
    elog(19, $c, 765, 'LockHasWaiters')?.("you don't own a lock of type %s", lockMethodTable.lockModeNames[lockmode]);
    return false;
  }
  // Check the shared lock table.
  partitionLock = LWLockPadded.at(MainLWLockArray, (186 + locallock.hashcode % 16) >>> 0).lock;
  LWLockAcquire(partitionLock, LW_SHARED);
  // We don't need to re-find the lock or proclock, since we kept their
  // addresses in the locallock table, and they couldn't have been removed
  // while we were holding a lock on them.
  lock = locallock.lock;
  proclock = locallock.proclock;
  // Double-check that we are actually holding a lock of the type we want to
  // release.
  if ((proclock.holdMask & 1 << lockmode) === 0) {
    LWLockRelease(partitionLock);
    elog(19, $c, 795, 'LockHasWaiters')?.("you don't own a lock of type %s", lockMethodTable.lockModeNames[lockmode]);
    RemoveLocalLock(locallock);
    return false;
  }
  // Do the checking.
  if ((lockMethodTable.conflictTab[lockmode] & lock.waitMask) !== 0) {
    hasWaiters = true;
  }
  LWLockRelease(partitionLock);
  return hasWaiters;
}

/**
 * LockAcquire -- Check for lock conflicts, sleep if conflict found,
 *   set lock if/when no conflicts.
 *
 * Inputs:
 * locktag: unique identifier for the lockable object
 * lockmode: lock mode to acquire
 * sessionLock: if true, acquire lock for session not current transaction
 * dontWait: if true, don't wait to acquire lock
 *
 * Returns one of:
 *   LOCKACQUIRE_NOT_AVAIL    lock not available, and dontWait=true
 *   LOCKACQUIRE_OK        lock successfully acquired
 *   LOCKACQUIRE_ALREADY_HELD  incremented count for lock already held
 *   LOCKACQUIRE_ALREADY_CLEAR  incremented count for lock already clear
 *
 * In the normal case where dontWait=false and the caller doesn't need to
 * distinguish a freshly acquired lock from one already taken earlier in
 * this same transaction, there is no need to examine the return value.
 *
 * Side Effects: The lock is acquired and recorded in lock tables.
 *
 * NOTE: if we wait for the lock, there is no way to abort the wait
 * short of aborting the transaction.
 */
export function LockAcquire(locktag: LOCKTAG, lockmode: LOCKMODE, sessionLock: boolean, dontWait: boolean): LockAcquireResult {
  return LockAcquireExtended(locktag, lockmode, sessionLock, dontWait, true, null, false);
}

/**
 * LockAcquireExtended - allows us to specify additional options
 *
 * reportMemoryError specifies whether a lock request that fills the lock
 * table should generate an ERROR or not.  Passing "false" allows the caller
 * to attempt to recover from lock-table-full situations, perhaps by forcibly
 * canceling other lock holders and then retrying.  Note, however, that the
 * return code for that is LOCKACQUIRE_NOT_AVAIL, so that it's unsafe to use
 * in combination with dontWait = true, as the cause of failure couldn't be
 * distinguished.
 *
 * If locallockp isn't NULL, *locallockp receives a pointer to the LOCALLOCK
 * table entry if a lock is successfully acquired, or NULL if not.
 *
 * logLockFailure indicates whether to log details when a lock acquisition
 * fails with dontWait = true.
 */
export function LockAcquireExtended(locktag: LOCKTAG, lockmode: LOCKMODE, sessionLock: boolean, dontWait: boolean, reportMemoryError: boolean, locallockp: Arr<LOCALLOCK>, logLockFailure: boolean): LockAcquireResult {
  const lockmethodid: LOCKMETHODID = locktag.locktag_lockmethodid;
  let lockMethodTable: LockMethodData = null;
  let locallock: LOCALLOCK = null;
  let lock: LOCK = null;
  let proclock: PROCLOCK = null;
  const found = [false];
  let owner: ResourceOwnerData = null;
  let hashcode: number = 0;
  let partitionLock: LWLock = null;
  let found_conflict: boolean = false;
  let waitResult: ProcWaitStatus = 0;
  let log_lock: boolean = false;
  if (lockmethodid <= 0 || lockmethodid >= 3) {
    throw elog(21, $c, 888, 'LockAcquireExtended')("unrecognized lock method: %d", lockmethodid);
  }
  lockMethodTable = LockMethods[lockmethodid];
  if (lockmode <= 0 || lockmode > lockMethodTable.numLockModes) {
    throw elog(21, $c, 891, 'LockAcquireExtended')("unrecognized lock mode: %d", lockmode);
  }
  if (RecoveryInProgress() && !InRecovery && (locktag.locktag_type === LOCKTAG_OBJECT || locktag.locktag_type === LOCKTAG_RELATION) && lockmode > RowExclusiveLock) {
    throw ereport(21, $c, 897, 'LockAcquireExtended')(errcode(325), errmsg("cannot acquire lock mode %s on database objects while recovery is in progress", lockMethodTable.lockModeNames[lockmode]), errhint("Only RowExclusiveLock or less can be acquired on database objects during recovery."));
  }
  // Identify owner for lock
  if (sessionLock) {
    owner = null;
  } else {
    owner = CurrentResourceOwner;
  }
  const localtag = LOCALLOCKTAG.alloc();
  // Find or create a LOCALLOCK entry for this lock and lockmode
  memset(localtag, 0, sizeof(LOCALLOCKTAG)); // must clear padding
  setPlain(localtag, locktag, 16);
  localtag.mode = lockmode;
  locallock = hash_search(LockMethodLocalHash, localtag, HASH_ENTER, found);
  // if it's a new locallock object, initialize it
  if (!found[0]) {
    locallock.lock = null;
    locallock.proclock = null;
    locallock.hashcode = LockTagHashCode(localtag);
    locallock.nLocks = 0;
    locallock.holdsStrongLockCount = false;
    locallock.lockCleared = false;
    locallock.numLockOwners = 0;
    locallock.maxLockOwners = 8;
    locallock.lockOwners = null; // in case next line fails
    locallock.lockOwners = lazyObjs(LOCALLOCKOWNER);
  } else {
    // Make sure there will be room to remember the lock
    if (locallock.numLockOwners >= locallock.maxLockOwners) {
      const newsize: number = locallock.maxLockOwners * 2;
      locallock.lockOwners = reallocOf(locallock.lockOwners, LOCALLOCKOWNER, newsize * LOCALLOCKOWNER.$size);
      locallock.maxLockOwners = newsize;
    }
  }
  hashcode = locallock.hashcode;
  if (locallockp) {
    locallockp[0] = locallock;
  }
  // If we already hold the lock, we can just increase the count locally.
  //
  // If lockCleared is already set, caller need not worry about absorbing
  // sinval messages related to the lock's object.
  if (locallock.nLocks > 0) {
    GrantLockLocal(locallock, owner);
    if (locallock.lockCleared) {
      return LOCKACQUIRE_ALREADY_CLEAR;
    } else {
      return LOCKACQUIRE_ALREADY_HELD;
    }
  }
  // We don't acquire any other heavyweight lock while holding the relation
  // extension lock.  We do allow to acquire the same relation extension
  // lock more than once but that case won't reach here.
  // Prepare to emit a WAL record if acquisition of this lock needs to be
  // replayed in a standby server.
  //
  // Here we prepare to log; after lock is acquired we'll issue log record.
  // This arrangement simplifies error recovery in case the preparation step
  // fails.
  //
  // Only AccessExclusiveLocks can conflict with lock types that read-only
  // transactions can acquire in a standby server. Make sure this definition
  // matches the one in GetRunningTransactionLocks().
  if (lockmode >= AccessExclusiveLock && locktag.locktag_type === LOCKTAG_RELATION && !RecoveryInProgress() && wal_level >= WAL_LEVEL_REPLICA) {
    LogAccessExclusiveLockPrepare();
    log_lock = true;
  }
  // Attempt to take lock via fast path, if eligible.  But if we remember
  // having filled up the fast path array, we don't attempt to make any
  // further use of it until we release some locks.  It's possible that some
  // other backend has transferred some of those locks to the shared hash
  // table, leaving space free, but it's not worth acquiring the LWLock just
  // to check.  It's also possible that we're acquiring a second or third
  // lock type on a relation we have already locked using the fast-path, but
  // for now we don't worry about that case either.
  if (locktag.locktag_lockmethodid === 1 && locktag.locktag_type === LOCKTAG_RELATION && locktag.locktag_field1 === MyDatabaseId && MyDatabaseId !== 0 && lockmode < 4) {
    if (FastPathLocalUseCounts[(locktag.locktag_field2 * 49157 & FastPathLockGroupsPerBackend - 1)] < FP_LOCK_SLOTS_PER_GROUP) {
      const fasthashcode: number = hashcode % 1024;
      let acquired: boolean = false;
      // LWLockAcquire acts as a memory sequencing point, so it's safe
      // to assume that any strong locker whose increment to
      // FastPathStrongRelationLocks->counts becomes visible after we
      // test it has yet to begin to transfer fast-path locks.
      LWLockAcquire(MyProc.fpInfoLock, LW_EXCLUSIVE);
      if (FastPathStrongRelationLocks.count$at(fasthashcode) !== 0) {
        acquired = false;
      } else {
        acquired = FastPathGrantRelationLock(locktag.locktag_field2, lockmode);
      }
      LWLockRelease(MyProc.fpInfoLock);
      if (acquired) {
        // The locallock might contain stale pointers to some old
        // shared objects; we MUST reset these to null before
        // considering the lock to be acquired via fast-path.
        locallock.lock = null;
        locallock.proclock = null;
        GrantLockLocal(locallock, owner);
        return LOCKACQUIRE_OK;
      }
    } else {
      // Increment the lock statistics counter if lock could not be
      // acquired via the fast-path.
      pgstat_count_lock_fastpath_exceeded(locallock.tag.locktag_type);
    }
  }
  // If this lock could potentially have been taken via the fast-path by
  // some other backend, we must (temporarily) disable further use of the
  // fast-path for this lock tag, and migrate any locks already taken via
  // this method to the main lock table.
  if (locktag.locktag_lockmethodid === 1 && locktag.locktag_type === LOCKTAG_RELATION && locktag.locktag_field1 !== 0 && lockmode > 4) {
    const fasthashcode: number = hashcode % 1024;
    BeginStrongLockAcquire(locallock, fasthashcode);
    if (!FastPathTransferRelationLocks(lockMethodTable, locktag, hashcode)) {
      AbortStrongLockAcquire();
      if (locallock.nLocks === 0) {
        RemoveLocalLock(locallock);
      }
      if (locallockp) {
        locallockp[0] = null;
      }
      if (reportMemoryError) {
        throw ereport(21, $c, 1080, 'LockAcquireExtended')(errcode(8389), errmsg("out of shared memory"), errhint("You might need to increase \"%s\".", "max_locks_per_transaction"));
      } else {
        return LOCKACQUIRE_NOT_AVAIL;
      }
    }
  }
  // We didn't find the lock in our LOCALLOCK table, and we didn't manage to
  // take it via the fast-path, either, so we've got to mess with the shared
  // lock table.
  partitionLock = LWLockPadded.at(MainLWLockArray, (186 + hashcode % 16) >>> 0).lock;
  LWLockAcquire(partitionLock, LW_EXCLUSIVE);
  // Find or create lock and proclock entries with this tag
  //
  // Note: if the locallock object already existed, it might have a pointer
  // to the lock already ... but we should not assume that that pointer is
  // valid, since a lock object with zero hold and request counts can go
  // away anytime.  So we have to use SetupLockInTable() to recompute the
  // lock and proclock pointers, even if they're already set.
  proclock = SetupLockInTable(lockMethodTable, MyProc, locktag, hashcode, lockmode);
  if (proclock === null) {
    AbortStrongLockAcquire();
    LWLockRelease(partitionLock);
    if (locallock.nLocks === 0) {
      RemoveLocalLock(locallock);
    }
    if (locallockp) {
      locallockp[0] = null;
    }
    if (reportMemoryError) {
      throw ereport(21, $c, 1118, 'LockAcquireExtended')(errcode(8389), errmsg("out of shared memory"), errhint("You might need to increase \"%s\".", "max_locks_per_transaction"));
    } else {
      return LOCKACQUIRE_NOT_AVAIL;
    }
  }
  locallock.proclock = proclock;
  lock = proclock.myLock;
  locallock.lock = lock;
  // If lock requested conflicts with locks requested by waiters, must join
  // wait queue.  Otherwise, check for conflict with already-held locks.
  // (That's last because most complex check.)
  if (lockMethodTable.conflictTab[lockmode] & lock.waitMask) {
    found_conflict = true;
  } else {
    found_conflict = LockCheckConflicts(lockMethodTable, lockmode, lock, proclock);
  }
  if (!found_conflict) {
    // No conflict with held or previously requested locks
    GrantLock(lock, proclock, lockmode);
    waitResult = PROC_WAIT_STATUS_OK;
  } else {
    // Join the lock's wait queue.  We call this even in the dontWait
    // case, because JoinWaitQueue() may discover that we can acquire the
    // lock immediately after all.
    waitResult = JoinWaitQueue(locallock, lockMethodTable, dontWait);
  }
  if (waitResult === PROC_WAIT_STATUS_ERROR) {
    // We're not getting the lock because a deadlock was detected already
    // while trying to join the wait queue, or because we would have to
    // wait but the caller requested no blocking.
    //
    // Undo the changes to shared entries before releasing the partition
    // lock.
    AbortStrongLockAcquire();
    if (proclock.holdMask === 0) {
      let proclock_hashcode: number = 0;
      proclock_hashcode = ProcLockHashCode(proclock, hashcode);
      dlist_delete(proclock.lockLink);
      dlist_delete(proclock.procLink);
      if (hash_search_with_hash_value(LockMethodProcLockHash, proclock, proclock_hashcode, HASH_REMOVE, null) === null) {
        throw elog(24, $c, 1181, 'LockAcquireExtended')("proclock table corrupted");
      }
    } else {
    }
    lock.nRequested--;
    lock.requested$put(lockmode, lock.requested$at(lockmode) - 1);
    LWLockRelease(partitionLock);
    if (locallock.nLocks === 0) {
      RemoveLocalLock(locallock);
    }
    if (dontWait) {
      // Log lock holders and waiters as a detail log message if
      // logLockFailure = true and lock acquisition fails with dontWait
      // = true
      if (logLockFailure) {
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
        ereport(15, $c, 1225, 'LockAcquireExtended')?.(errmsg("process %d could not obtain %s on %s", MyProcPid, modename, buf.data), errdetail_log_plural($("Process holding the lock: %s, Wait queue: %s."), $("Processes holding the lock: %s, Wait queue: %s."), lockHoldersNum[0], lock_holders_sbuf.data, lock_waiters_sbuf.data));
        pfree(buf.data);
        pfree(lock_holders_sbuf.data);
        pfree(lock_waiters_sbuf.data);
      }
      if (locallockp) {
        locallockp[0] = null;
      }
      return LOCKACQUIRE_NOT_AVAIL;
    } else {
      DeadLockReport();
      // DeadLockReport() will not return
    }
  }
  // We are now in the lock queue, or the lock was already granted.  If
  // queued, go to sleep.
  if (waitResult === PROC_WAIT_STATUS_WAITING) {
    LWLockRelease(partitionLock);
    waitResult = WaitOnLock(locallock, owner);
    // NOTE: do not do any material change of state between here and
    // return.  All required changes in locktable state must have been
    // done when the lock was granted to us --- see notes in WaitOnLock.
    if (waitResult === PROC_WAIT_STATUS_ERROR) {
      // We failed as a result of a deadlock, see CheckDeadLock(). Quit
      // now.
      DeadLockReport();
      // DeadLockReport() will not return
    }
  } else {
    LWLockRelease(partitionLock);
  }
  // The lock was granted to us.  Update the local lock entry accordingly
  GrantLockLocal(locallock, owner);
  // Lock state is fully up-to-date now; if we error out after this, no
  // special error cleanup is required.
  FinishStrongLockAcquire();
  // Emit a WAL record if acquisition of this lock needs to be replayed in a
  // standby server.
  if (log_lock) {
    // Decode the locktag back to the original values, to avoid sending
    // lots of empty bytes with every message.  See lock.h to check how a
    // locktag is defined for LOCKTAG_RELATION
    LogAccessExclusiveLock(locktag.locktag_field1, locktag.locktag_field2);
  }
  return LOCKACQUIRE_OK;
}

/**
 * Find or create LOCK and PROCLOCK objects as needed for a new lock
 * request.
 *
 * Returns the PROCLOCK object, or NULL if we failed to create the objects
 * for lack of shared memory.
 *
 * The appropriate partition lock must be held at entry, and will be
 * held at exit.
 */
export function SetupLockInTable(lockMethodTable: LockMethodData, proc: PGPROC, locktag: LOCKTAG, hashcode: number, lockmode: LOCKMODE): PROCLOCK {
  let lock: LOCK = null;
  let proclock: PROCLOCK = null;
  let proclock_hashcode: number = 0;
  const found = [false];
  // Find or create a lock with this tag.
  lock = LOCK.of(hash_search_with_hash_value(LockMethodLockHash, locktag, hashcode, HASH_ENTER_NULL, found));
  if (lock === null) {
    return null;
  }
  // if it's a new lock object, initialize it
  if (!found[0]) {
    lock.grantMask = 0;
    lock.waitMask = 0;
    dlist_init(lock.procLocks);
    dclist_init(lock.waitProcs);
    lock.nRequested = 0;
    lock.nGranted = 0;
    fillAs(lock.requested, "i32", 0, 40);
    fillAs(lock.granted, "i32", 0, 40);
  } else {
  }
  const proclocktag = PROCLOCKTAG.alloc();
  // Create the hash key for the proclock table.
  proclocktag.myLock = lock;
  proclocktag.myProc = proc;
  proclock_hashcode = ProcLockHashCode(proclocktag, hashcode);
  // Find or create a proclock entry with this tag
  proclock = PROCLOCK.of(hash_search_with_hash_value(LockMethodProcLockHash, proclocktag, proclock_hashcode, HASH_ENTER_NULL, found));
  if (proclock === null) {
    // Oops, not enough shmem for the proclock
    if (lock.nRequested === 0) {
      // There are no other requestors of this lock, so garbage-collect
      // the lock object.  We *must* do this to avoid a permanent leak
      // of shared memory, because there won't be anything to cause
      // anyone to release the lock object later.
      if (hash_search_with_hash_value(LockMethodLockHash, lock, hashcode, HASH_REMOVE, null) === null) {
        throw elog(24, $c, 1399, 'SetupLockInTable')("lock table corrupted");
      }
    }
    return null;
  }
  // If new, initialize the new entry
  if (!found[0]) {
    const partition: number = hashcode % 16;
    // It might seem unsafe to access proclock->groupLeader without a
    // lock, but it's not really.  Either we are initializing a proclock
    // on our own behalf, in which case our group leader isn't changing
    // because the group leader for a process can only ever be changed by
    // the process itself; or else we are transferring a fast-path lock to
    // the main lock table, in which case that process can't change its
    // lock group leader without first releasing all of its locks (and in
    // particular the one we are currently transferring).
    proclock.groupLeader = proc.lockGroupLeader !== null ? proc.lockGroupLeader : proc;
    proclock.holdMask = 0;
    proclock.releaseMask = 0;
    // Add proclock to appropriate lists
    dlist_push_tail(lock.procLocks, proclock.lockLink);
    dlist_push_tail(proc.myProcLocks$at(partition), proclock.procLink);
  } else {
    // CHECK_DEADLOCK_RISK
  }
  // lock->nRequested and lock->requested[] count the total number of
  // requests, whether granted or waiting, so increment those immediately.
  // The other counts don't increment till we get the lock.
  lock.nRequested++;
  lock.requested$put(lockmode, lock.requested$at(lockmode) + 1);
  // We shouldn't already hold the desired lock; else locallock table is
  // broken.
  if (proclock.holdMask & 1 << lockmode) {
    throw elog(21, $c, 1487, 'SetupLockInTable')("lock %s on object %u/%u/%u is already held", lockMethodTable.lockModeNames[lockmode], lock.$m.getU32(lock.$o /* tag.locktag_field1 */), lock.$m.getU32(lock.$o + 4 /* tag.locktag_field2 */), lock.$m.getU32(lock.$o + 8 /* tag.locktag_field3 */));
  }
  return proclock;
}

/**
 * Check and set/reset the flag that we hold the relation extension lock.
 *
 * It is callers responsibility that this function is called after
 * acquiring/releasing the relation extension lock.
 *
 * Pass acquired as true if lock is acquired, false otherwise.
 */
export function CheckAndSetLockHeld(locallock: LOCALLOCK, acquired: boolean): void {

}

/** Subroutine to free a locallock entry */
export function RemoveLocalLock(locallock: LOCALLOCK): void {
  let i: number = 0;
  for (i = locallock.numLockOwners - 1; i >= 0; i--) {
    if (LOCALLOCKOWNER.at(locallock.lockOwners, i).owner !== null) {
      ResourceOwnerForgetLock(LOCALLOCKOWNER.at(locallock.lockOwners, i).owner, locallock);
    }
  }
  locallock.numLockOwners = 0;
  if (locallock.lockOwners !== null) {
    pfree(locallock.lockOwners);
  }
  locallock.lockOwners = null;
  if (locallock.holdsStrongLockCount) {
    let fasthashcode: number = 0;
    fasthashcode = locallock.hashcode % 1024;
    spinOn(FastPathStrongRelationLocks.$m, FastPathStrongRelationLocks.$o);
    FastPathStrongRelationLocks.count$put(fasthashcode, (FastPathStrongRelationLocks.count$at(fasthashcode) - 1) >>> 0);
    locallock.holdsStrongLockCount = false;
    spinOff(FastPathStrongRelationLocks.$m, FastPathStrongRelationLocks.$o);
  }
  if (hash_search(LockMethodLocalHash, locallock.tag, HASH_REMOVE, null) === null) {
    elog(19, $c, 1546, 'RemoveLocalLock')?.("locallock table corrupted");
  }
  // Indicate that the lock is released for certain types of locks
  CheckAndSetLockHeld(locallock, false);
}

/**
 * LockCheckConflicts -- test whether requested lock conflicts
 *   with those already granted
 *
 * Returns true if conflict, false if no conflict.
 *
 * NOTES:
 *   Here's what makes this complicated: one process's locks don't
 * conflict with one another, no matter what purpose they are held for
 * (eg, session and transaction locks do not conflict).  Nor do the locks
 * of one process in a lock group conflict with those of another process in
 * the same group.  So, we must subtract off these locks when determining
 * whether the requested new lock conflicts with those already held.
 */
export function LockCheckConflicts(lockMethodTable: LockMethodData, lockmode: LOCKMODE, lock: LOCK, proclock: PROCLOCK): boolean {
  const numLockModes: number = lockMethodTable.numLockModes;
  let myLocks: LOCKMASK = 0;
  const conflictMask: number = lockMethodTable.conflictTab[lockmode];
  let totalConflictsRemaining: number = 0;
  let i: number = 0;
  // first check for global conflicts: If no locks conflict with my request,
  // then I get the lock.
  //
  // Checking for conflict: lock->grantMask represents the types of
  // currently held locks.  conflictTable[lockmode] has a bit set for each
  // type of lock that conflicts with request.   Bitwise compare tells if
  // there is a conflict.
  if ((conflictMask & lock.grantMask) === 0) {
    return false;
  }
  // Rats.  Something conflicts.  But it could still be my own lock, or a
  // lock held by another member of my locking group.  First, figure out how
  // many conflicts remain after subtracting out any locks I hold myself.
  myLocks = proclock.holdMask;
  const conflictsRemaining = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (i = 1; i <= numLockModes; i++) {
    if ((conflictMask & 1 << i) === 0) {
      conflictsRemaining[i] = 0;
      continue;
    }
    conflictsRemaining[i] = lock.granted$at(i);
    if (myLocks & 1 << i) {
      --conflictsRemaining[i];
    }
    totalConflictsRemaining += conflictsRemaining[i];
  }
  // If no conflicts remain, we get the lock.
  if (totalConflictsRemaining === 0) {
    return false;
  }
  // If no group locking, it's definitely a conflict.
  if (samePtr(proclock.groupLeader, MyProc) && MyProc.lockGroupLeader === null) {
    return true;
  }
  // The relation extension lock conflict even between the group members.
  if (lock.$m.getU8(lock.$o + 14 /* tag.locktag_type */) === LOCKTAG_RELATION_EXTEND) {
    return true;
  }
  const proclock_iter = new dlist_iter();
  // Locks held in conflicting modes by members of our own lock group are
  // not real conflicts; we can subtract those out and see if we still have
  // a conflict.  This is O(N) in the number of processes holding or
  // awaiting locks on this object.  We could improve that by making the
  // shared memory state more complex (and larger) but it doesn't seem worth
  // it.
  for (proclock_iter.end = lock.procLocks, proclock_iter.cur = proclock_iter.end.next ? proclock_iter.end.next : proclock_iter.end; !samePtr(proclock_iter.cur, proclock_iter.end); proclock_iter.cur = proclock_iter.cur.next) {
    const otherproclock: PROCLOCK = containerOf(proclock_iter.cur, PROCLOCK, 32);
    if (!samePtr(proclock, otherproclock) && samePtr(proclock.groupLeader, otherproclock.groupLeader) && (otherproclock.holdMask & conflictMask) !== 0) {
      const intersectMask: number = otherproclock.holdMask & conflictMask;
      for (i = 1; i <= numLockModes; i++) {
        if ((intersectMask & 1 << i) !== 0) {
          if (conflictsRemaining[i] <= 0) {
            throw elog(24, $c, 1666, 'LockCheckConflicts')("proclocks held do not match lock");
          }
          conflictsRemaining[i]--;
          totalConflictsRemaining--;
        }
      }
      if (totalConflictsRemaining === 0) {
        return false;
      }
    }
  }
  // Nope, it's a real conflict.
  return true;
}

/**
 * GrantLock -- update the lock and proclock data structures to show
 *   the lock request has been granted.
 *
 * NOTE: if proc was blocked, it also needs to be removed from the wait list
 * and have its waitLock/waitProcLock fields cleared.  That's not done here.
 *
 * NOTE: the lock grant also has to be recorded in the associated LOCALLOCK
 * table entry; but since we may be awaking some other process, we can't do
 * that here; it's done by GrantLockLocal, instead.
 */
export function GrantLock(lock: LOCK, proclock: PROCLOCK, lockmode: LOCKMODE): void {
  lock.nGranted++;
  lock.granted$put(lockmode, lock.granted$at(lockmode) + 1);
  lock.grantMask |= 1 << lockmode;
  if (lock.granted$at(lockmode) === lock.requested$at(lockmode)) {
    lock.waitMask &= ~(1 << lockmode);
  }
  proclock.holdMask |= 1 << lockmode;
}

/**
 * UnGrantLock -- opposite of GrantLock.
 *
 * Updates the lock and proclock data structures to show that the lock
 * is no longer held nor requested by the current holder.
 *
 * Returns true if there were any waiters waiting on the lock that
 * should now be woken up with ProcLockWakeup.
 */
export function UnGrantLock(lock: LOCK, lockmode: LOCKMODE, proclock: PROCLOCK, lockMethodTable: LockMethodData): boolean {
  let wakeupNeeded: boolean = false;
  // fix the general lock stats
  lock.nRequested--;
  lock.requested$put(lockmode, lock.requested$at(lockmode) - 1);
  lock.nGranted--;
  lock.granted$put(lockmode, lock.granted$at(lockmode) - 1);
  if (lock.granted$at(lockmode) === 0) {
    // change the conflict mask.  No more of this lock type.
    lock.grantMask &= ~(1 << lockmode);
  }
  // We need only run ProcLockWakeup if the released lock conflicts with at
  // least one of the lock types requested by waiter(s).  Otherwise whatever
  // conflict made them wait must still exist.  NOTE: before MVCC, we could
  // skip wakeup if lock->granted[lockmode] was still positive. But that's
  // not true anymore, because the remaining granted locks might belong to
  // some waiter, who could now be awakened because he doesn't conflict with
  // his own locks.
  if (lockMethodTable.conflictTab[lockmode] & lock.waitMask) {
    wakeupNeeded = true;
  }
  // Now fix the per-proclock state.
  proclock.holdMask &= ~(1 << lockmode);
  return wakeupNeeded;
}

/**
 * CleanUpLock -- clean up after releasing a lock.  We garbage-collect the
 * proclock and lock objects if possible, and call ProcLockWakeup if there
 * are remaining requests and the caller says it's OK.  (Normally, this
 * should be called after UnGrantLock, and wakeupNeeded is the result from
 * UnGrantLock.)
 *
 * The appropriate partition lock must be held at entry, and will be
 * held at exit.
 */
export function CleanUpLock(lock: LOCK, proclock: PROCLOCK, lockMethodTable: LockMethodData, hashcode: number, wakeupNeeded: boolean): void {
  // If this was my last hold on this lock, delete my entry in the proclock
  // table.
  if (proclock.holdMask === 0) {
    let proclock_hashcode: number = 0;
    dlist_delete(proclock.lockLink);
    dlist_delete(proclock.procLink);
    proclock_hashcode = ProcLockHashCode(proclock, hashcode);
    if (hash_search_with_hash_value(LockMethodProcLockHash, proclock, proclock_hashcode, HASH_REMOVE, null) === null) {
      throw elog(24, $c, 1799, 'CleanUpLock')("proclock table corrupted");
    }
  }
  if (lock.nRequested === 0) {
    // The caller just released the last lock, so garbage-collect the lock
    // object.
    if (hash_search_with_hash_value(LockMethodLockHash, lock, hashcode, HASH_REMOVE, null) === null) {
      throw elog(24, $c, 1815, 'CleanUpLock')("lock table corrupted");
    }
  } else if (wakeupNeeded) {
    // There are waiters on this lock, so wake them up.
    ProcLockWakeup(lockMethodTable, lock);
  }
}

/**
 * GrantLockLocal -- update the locallock data structures to show
 *   the lock request has been granted.
 *
 * We expect that LockAcquire made sure there is room to add a new
 * ResourceOwner entry.
 */
export function GrantLockLocal(locallock: LOCALLOCK, owner: ResourceOwnerData): void {
  const lockOwners: LOCALLOCKOWNER = locallock.lockOwners;
  let i: number = 0;
  // Count the total
  locallock.nLocks++;
  // Count the per-owner lock
  for (i = 0; i < locallock.numLockOwners; i++) {
    if (LOCALLOCKOWNER.at(lockOwners, i).owner === owner) {
      LOCALLOCKOWNER.at(lockOwners, i).nLocks++;
      return;
    }
  }
  LOCALLOCKOWNER.at(lockOwners, i).owner = owner;
  LOCALLOCKOWNER.at(lockOwners, i).nLocks = 1;
  locallock.numLockOwners++;
  if (owner !== null) {
    ResourceOwnerRememberLock(owner, locallock);
  }
  // Indicate that the lock is acquired for certain types of locks.
  CheckAndSetLockHeld(locallock, true);
}

/**
 * BeginStrongLockAcquire - inhibit use of fastpath for a given LOCALLOCK,
 * and arrange for error cleanup if it fails
 */
export function BeginStrongLockAcquire(locallock: LOCALLOCK, fasthashcode: number): void {
  // Adding to a memory location is not atomic, so we take a spinlock to
  // ensure we don't collide with someone else trying to bump the count at
  // the same time.
  //
  // XXX: It might be worth considering using an atomic fetch-and-add
  // instruction here, on architectures where that is supported.
  spinOn(FastPathStrongRelationLocks.$m, FastPathStrongRelationLocks.$o);
  FastPathStrongRelationLocks.count$put(fasthashcode, (FastPathStrongRelationLocks.count$at(fasthashcode) + 1) >>> 0);
  locallock.holdsStrongLockCount = true;
  StrongLockInProgress = locallock;
  spinOff(FastPathStrongRelationLocks.$m, FastPathStrongRelationLocks.$o);
}

/**
 * FinishStrongLockAcquire - cancel pending cleanup for a strong lock
 * acquisition once it's no longer needed
 */
export function FinishStrongLockAcquire(): void {
  StrongLockInProgress = null;
}

/**
 * AbortStrongLockAcquire - undo strong lock state changes performed by
 * BeginStrongLockAcquire.
 */
export function AbortStrongLockAcquire(): void {
  let fasthashcode: number = 0;
  const locallock: LOCALLOCK = StrongLockInProgress;
  if (locallock === null) {
    return;
  }
  fasthashcode = locallock.hashcode % 1024;
  spinOn(FastPathStrongRelationLocks.$m, FastPathStrongRelationLocks.$o);
  FastPathStrongRelationLocks.count$put(fasthashcode, (FastPathStrongRelationLocks.count$at(fasthashcode) - 1) >>> 0);
  locallock.holdsStrongLockCount = false;
  StrongLockInProgress = null;
  spinOff(FastPathStrongRelationLocks.$m, FastPathStrongRelationLocks.$o);
}

/**
 * GrantAwaitedLock -- call GrantLockLocal for the lock we are doing
 *   WaitOnLock on.
 *
 * proc.c needs this for the case where we are booted off the lock by
 * timeout, but discover that someone granted us the lock anyway.
 *
 * We could just export GrantLockLocal, but that would require including
 * resowner.h in lock.h, which creates circularity.
 */
export function GrantAwaitedLock(): void {
  GrantLockLocal(awaitedLock, awaitedOwner);
}

/** GetAwaitedLock -- Return the lock we're currently doing WaitOnLock on. */
export function GetAwaitedLock(): LOCALLOCK {
  return awaitedLock;
}

/** ResetAwaitedLock -- Forget that we are waiting on a lock. */
export function ResetAwaitedLock(): void {
  awaitedLock = null;
}

/**
 * MarkLockClear -- mark an acquired lock as "clear"
 *
 * This means that we know we have absorbed all sinval messages that other
 * sessions generated before we acquired this lock, and so we can confidently
 * assume we know about any catalog changes protected by this lock.
 */
export function MarkLockClear(locallock: LOCALLOCK): void {
  locallock.lockCleared = true;
}

/**
 * WaitOnLock -- wait to acquire a lock
 *
 * This is a wrapper around ProcSleep, with extra tracing and bookkeeping.
 */
export function WaitOnLock(locallock: LOCALLOCK, owner: ResourceOwnerData): ProcWaitStatus {
  let result: ProcWaitStatus = 0;
  const waiterrcontext = new ErrorContextCallback();
  // Setup error traceback support for ereport()
  waiterrcontext.callback = waitonlock_error_callback;
  waiterrcontext.arg = locallock;
  waiterrcontext.previous = error_context_stack;
  set_error_context_stack(waiterrcontext);
  // adjust the process title to indicate that it's waiting
  set_ps_display_suffix($("waiting"));
  // Record the fact that we are waiting for a lock, so that
  // LockErrorCleanup will clean up if cancel/die happens.
  awaitedLock = locallock;
  awaitedOwner = owner;
  // NOTE: Think not to put any shared-state cleanup after the call to
  // ProcSleep, in either the normal or failure path.  The lock state must
  // be fully set by the lock grantor, or by CheckDeadLock if we give up
  // waiting for the lock.  This is necessary because of the possibility
  // that a cancel/die interrupt will interrupt ProcSleep after someone else
  // grants us the lock, but before we've noticed it. Hence, after granting,
  // the locktable state must fully reflect the fact that we own the lock;
  // we can't do additional work on return.
  //
  // We can and do use a PG_TRY block to try to clean up after failure, but
  // this still has a major limitation: elog(FATAL) can occur while waiting
  // (eg, a "die" interrupt), and then control won't come back here. So all
  // cleanup of essential state should happen in LockErrorCleanup, not here.
  // We can use PG_TRY to clear the "waiting" status flags, since doing that
  // is unimportant if the process exits.
  const $ctx1 = tryStart();
  try {
    {
      result = ProcSleep(locallock);
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      // In this path, awaitedLock remains set until LockErrorCleanup
      // reset ps display to remove the suffix
      set_ps_display_remove_suffix();
      // and propagate the error
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  // We no longer want LockErrorCleanup to do anything.
  awaitedLock = null;
  // reset ps display to remove the suffix
  set_ps_display_remove_suffix();
  set_error_context_stack(waiterrcontext.previous);
  return result;
}

/**
 * error context callback for failures in WaitOnLock
 *
 * We report which lock was being waited on, in the same style used in
 * deadlock reports.  This helps with lock timeout errors in particular.
 */
export function waitonlock_error_callback(arg: any): void {
  const locallock: LOCALLOCK = arg;
  const tag: LOCKTAG = locallock.tag;
  const mode: LOCKMODE = locallock.tag.mode;
  const locktagbuf = new StringInfoData();
  initStringInfo(locktagbuf);
  DescribeLockTag(locktagbuf, tag);
  errcontext_msg("waiting for %s on %s", GetLockmodeName(tag.locktag_lockmethodid, mode), locktagbuf.data);
}

/**
 * Remove a proc from the wait-queue it is on (caller must know it is on one).
 * This is only used when the proc has failed to get the lock, so we set its
 * waitStatus to PROC_WAIT_STATUS_ERROR.
 *
 * Appropriate partition lock must be held by caller.  Also, caller is
 * responsible for signaling the proc if needed.
 *
 * NB: this does not clean up any locallock object that may exist for the lock.
 */
export function RemoveFromWaitQueue(proc: PGPROC, hashcode: number): void {
  const waitLock: LOCK = proc.waitLock;
  const proclock: PROCLOCK = proc.waitProcLock;
  const lockmode: LOCKMODE = proc.waitLockMode;
  const lockmethodid: LOCKMETHODID = waitLock.$m.getU8(waitLock.$o + 15 /* tag.locktag_lockmethodid */);
  // Make sure proc is waiting
  // Remove proc from lock's wait queue
  dclist_delete_from_thoroughly(waitLock.waitProcs, proc.waitLink);
  // Undo increments of request counts by waiting process
  waitLock.nRequested--;
  waitLock.requested$put(lockmode, waitLock.requested$at(lockmode) - 1);
  // don't forget to clear waitMask bit if appropriate
  if (waitLock.granted$at(lockmode) === waitLock.requested$at(lockmode)) {
    waitLock.waitMask &= ~(1 << lockmode);
  }
  // Clean up the proc's own state, and pass it the ok/fail signal
  proc.waitLock = null;
  proc.waitProcLock = null;
  proc.waitStatus = PROC_WAIT_STATUS_ERROR;
  pg_atomic_write_u64(proc.waitStart, 0n);
  // Delete the proclock immediately if it represents no already-held locks.
  // (This must happen now because if the owner of the lock decides to
  // release it, and the requested/granted counts then go to zero,
  // LockRelease expects there to be no remaining proclocks.) Then see if
  // any other waiters for the lock can be woken up now.
  CleanUpLock(waitLock, proclock, LockMethods[lockmethodid], hashcode, true);
}

/**
 * LockRelease -- look up 'locktag' and release one 'lockmode' lock on it.
 *   Release a session lock if 'sessionLock' is true, else release a
 *   regular transaction lock.
 *
 * Side Effects: find any waiting processes that are now wakable,
 *   grant them their requested locks and awaken them.
 *   (We have to grant the lock here to avoid a race between
 *   the waking process and any new process to
 *   come along and request the lock.)
 */
export function LockRelease(locktag: LOCKTAG, lockmode: LOCKMODE, sessionLock: boolean): boolean {
  const lockmethodid: LOCKMETHODID = locktag.locktag_lockmethodid;
  let lockMethodTable: LockMethodData = null;
  let locallock: LOCALLOCK = null;
  let lock: LOCK = null;
  let proclock: PROCLOCK = null;
  let partitionLock: LWLock = null;
  let wakeupNeeded: boolean = false;
  if (lockmethodid <= 0 || lockmethodid >= 3) {
    throw elog(21, $c, 2155, 'LockRelease')("unrecognized lock method: %d", lockmethodid);
  }
  lockMethodTable = LockMethods[lockmethodid];
  if (lockmode <= 0 || lockmode > lockMethodTable.numLockModes) {
    throw elog(21, $c, 2158, 'LockRelease')("unrecognized lock mode: %d", lockmode);
  }
  const localtag = LOCALLOCKTAG.alloc();
  // Find the LOCALLOCK entry for this lock and lockmode
  memset(localtag, 0, sizeof(LOCALLOCKTAG)); // must clear padding
  setPlain(localtag, locktag, 16);
  localtag.mode = lockmode;
  locallock = hash_search(LockMethodLocalHash, localtag, HASH_FIND, null);
  // let the caller print its own error message, too. Do not ereport(ERROR).
  if (locallock === null || locallock.nLocks <= 0) {
    elog(19, $c, 2183, 'LockRelease')?.("you don't own a lock of type %s", lockMethodTable.lockModeNames[lockmode]);
    return false;
  }
  {
    // Decrease the count for the resource owner.
    const lockOwners: LOCALLOCKOWNER = locallock.lockOwners;
    let owner: ResourceOwnerData = null;
    let i: number = 0;
    // Identify owner for lock
    if (sessionLock) {
      owner = null;
    } else {
      owner = CurrentResourceOwner;
    }
    for (i = locallock.numLockOwners - 1; i >= 0; i--) {
      if (LOCALLOCKOWNER.at(lockOwners, i).owner === owner) {
        if ((--LOCALLOCKOWNER.at(lockOwners, i).nLocks) === 0) {
          if (owner !== null) {
            ResourceOwnerForgetLock(owner, locallock);
          }
          // compact out unused slot
          locallock.numLockOwners--;
          if (i < locallock.numLockOwners) {
            LOCALLOCKOWNER.at(lockOwners, i).$set(LOCALLOCKOWNER.at(lockOwners, locallock.numLockOwners));
          }
        }
        break;
      }
    }
    if (i < 0) {
      // don't release a lock belonging to another owner
      elog(19, $c, 2222, 'LockRelease')?.("you don't own a lock of type %s", lockMethodTable.lockModeNames[lockmode]);
      return false;
    }
  }
  // Decrease the total local count.  If we're still holding the lock, we're
  // done.
  locallock.nLocks--;
  if (locallock.nLocks > 0) {
    return true;
  }
  // At this point we can no longer suppose we are clear of invalidation
  // messages related to this lock.  Although we'll delete the LOCALLOCK
  // object before any intentional return from this routine, it seems worth
  // the trouble to explicitly reset lockCleared right now, just in case
  // some error prevents us from deleting the LOCALLOCK.
  locallock.lockCleared = false;
  // Attempt fast release of any lock eligible for the fast path.
  if (locktag.locktag_lockmethodid === 1 && locktag.locktag_type === LOCKTAG_RELATION && locktag.locktag_field1 === MyDatabaseId && MyDatabaseId !== 0 && lockmode < 4 && FastPathLocalUseCounts[(locktag.locktag_field2 * 49157 & FastPathLockGroupsPerBackend - 1)] > 0) {
    let released: boolean = false;
    // We might not find the lock here, even if we originally entered it
    // here.  Another backend may have moved it to the main table.
    LWLockAcquire(MyProc.fpInfoLock, LW_EXCLUSIVE);
    released = FastPathUnGrantRelationLock(locktag.locktag_field2, lockmode);
    LWLockRelease(MyProc.fpInfoLock);
    if (released) {
      RemoveLocalLock(locallock);
      return true;
    }
  }
  // Otherwise we've got to mess with the shared lock table.
  partitionLock = LWLockPadded.at(MainLWLockArray, (186 + locallock.hashcode % 16) >>> 0).lock;
  LWLockAcquire(partitionLock, LW_EXCLUSIVE);
  // Normally, we don't need to re-find the lock or proclock, since we kept
  // their addresses in the locallock table, and they couldn't have been
  // removed while we were holding a lock on them.  But it's possible that
  // the lock was taken fast-path and has since been moved to the main hash
  // table by another backend, in which case we will need to look up the
  // objects here.  We assume the lock field is NULL if so.
  lock = locallock.lock;
  if (lock === null) {
    lock = LOCK.of(hash_search_with_hash_value(LockMethodLockHash, locktag, locallock.hashcode, HASH_FIND, null));
    if (lock === null) {
      throw elog(21, $c, 2294, 'LockRelease')("failed to re-find shared lock object");
    }
    locallock.lock = lock;
    const proclocktag = PROCLOCKTAG.alloc();
    proclocktag.myLock = lock;
    proclocktag.myProc = MyProc;
    locallock.proclock = PROCLOCK.of(hash_search(LockMethodProcLockHash, proclocktag, HASH_FIND, null));
    if (locallock.proclock === null) {
      throw elog(21, $c, 2304, 'LockRelease')("failed to re-find shared proclock object");
    }
  }
  proclock = locallock.proclock;
  // Double-check that we are actually holding a lock of the type we want to
  // release.
  if ((proclock.holdMask & 1 << lockmode) === 0) {
    LWLockRelease(partitionLock);
    elog(19, $c, 2318, 'LockRelease')?.("you don't own a lock of type %s", lockMethodTable.lockModeNames[lockmode]);
    RemoveLocalLock(locallock);
    return false;
  }
  // Do the releasing.  CleanUpLock will waken any now-wakable waiters.
  wakeupNeeded = UnGrantLock(lock, lockmode, proclock, lockMethodTable);
  CleanUpLock(lock, proclock, lockMethodTable, locallock.hashcode, wakeupNeeded);
  LWLockRelease(partitionLock);
  RemoveLocalLock(locallock);
  return true;
}

/**
 * LockReleaseAll -- Release all locks of the specified lock method that
 *   are held by the current process.
 *
 * Well, not necessarily *all* locks.  The available behaviors are:
 *   allLocks == true: release all locks including session locks.
 *   allLocks == false: release all non-session locks.
 */
export function LockReleaseAll(lockmethodid: LOCKMETHODID, allLocks: boolean): void {
  let lockMethodTable: LockMethodData = null;
  let i: number = 0;
  let numLockModes: number = 0;
  let locallock: LOCALLOCK = null;
  let lock: LOCK = null;
  let partition: number = 0;
  let have_fast_path_lwlock: boolean = false;
  if (lockmethodid <= 0 || lockmethodid >= 3) {
    throw elog(21, $c, 2360, 'LockReleaseAll')("unrecognized lock method: %d", lockmethodid);
  }
  lockMethodTable = LockMethods[lockmethodid];
  // Get rid of our fast-path VXID lock, if appropriate.  Note that this is
  // the only way that the lock we hold on our own VXID can ever get
  // released: it is always and only released when a toplevel transaction
  // ends.
  if (lockmethodid === DEFAULT_LOCKMETHOD) {
    VirtualXactLockTableCleanup();
  }
  numLockModes = lockMethodTable.numLockModes;
  const status = new HASH_SEQ_STATUS();
  // First we run through the locallock table and get rid of unwanted
  // entries, then we scan the process's proclocks and get rid of those. We
  // do this separately because we may have multiple locallock entries
  // pointing to the same proclock, and we daren't end up with any dangling
  // pointers.  Fast-path locks are cleaned up during the locallock table
  // scan, though.
  hash_seq_init(status, LockMethodLocalHash);
  while ((locallock = hash_seq_search(status)) !== null) {
    // If the LOCALLOCK entry is unused, something must've gone wrong
    // while trying to acquire this lock.  Just forget the local entry.
    if (locallock.nLocks === 0) {
      RemoveLocalLock(locallock);
      continue;
    }
    // Ignore items that are not of the lockmethod to be removed
    if (locallock.tag.locktag_lockmethodid !== lockmethodid) {
      continue;
    }
    // If we are asked to release all locks, we can just zap the entry.
    // Otherwise, must scan to see if there are session locks. We assume
    // there is at most one lockOwners entry for session locks.
    if (!allLocks) {
      const lockOwners: LOCALLOCKOWNER = locallock.lockOwners;
      // If session lock is above array position 0, move it down to 0
      for (i = 0; i < locallock.numLockOwners; i++) {
        if (LOCALLOCKOWNER.at(lockOwners, i).owner === null) {
          lockOwners.$set(LOCALLOCKOWNER.at(lockOwners, i));
        } else {
          ResourceOwnerForgetLock(LOCALLOCKOWNER.at(lockOwners, i).owner, locallock);
        }
      }
      if (locallock.numLockOwners > 0 && lockOwners.owner === null && lockOwners.nLocks > 0) {
        // Fix the locallock to show just the session locks
        locallock.nLocks = lockOwners.nLocks;
        locallock.numLockOwners = 1;
        // We aren't deleting this locallock, so done
        continue;
      } else {
        locallock.numLockOwners = 0;
      }
    }
    // If the lock or proclock pointers are NULL, this lock was taken via
    // the relation fast-path (and is not known to have been transferred).
    if (locallock.proclock === null || locallock.lock === null) {
      const lockmode: LOCKMODE = locallock.tag.mode;
      let relid: Oid = 0;
      // Verify that a fast-path lock is what we've got.
      if (!(locallock.tag.locktag_lockmethodid === 1 && locallock.tag.locktag_type === LOCKTAG_RELATION && locallock.tag.locktag_field1 === MyDatabaseId && MyDatabaseId !== 0 && lockmode < 4)) {
        throw elog(24, $c, 2458, 'LockReleaseAll')("locallock table corrupted");
      }
      // If we don't currently hold the LWLock that protects our
      // fast-path data structures, we must acquire it before attempting
      // to release the lock via the fast-path.  We will continue to
      // hold the LWLock until we're done scanning the locallock table,
      // unless we hit a transferred fast-path lock.  (XXX is this
      // really such a good idea?  There could be a lot of entries ...)
      if (!have_fast_path_lwlock) {
        LWLockAcquire(MyProc.fpInfoLock, LW_EXCLUSIVE);
        have_fast_path_lwlock = true;
      }
      // Attempt fast-path release.
      relid = locallock.tag.locktag_field2;
      if (FastPathUnGrantRelationLock(relid, lockmode)) {
        RemoveLocalLock(locallock);
        continue;
      }
      // Our lock, originally taken via the fast path, has been
      // transferred to the main lock table.  That's going to require
      // some extra work, so release our fast-path lock before starting.
      LWLockRelease(MyProc.fpInfoLock);
      have_fast_path_lwlock = false;
      // Now dump the lock.  We haven't got a pointer to the LOCK or
      // PROCLOCK in this case, so we have to handle this a bit
      // differently than a normal lock release.  Unfortunately, this
      // requires an extra LWLock acquire-and-release cycle on the
      // partitionLock, but hopefully it shouldn't happen often.
      LockRefindAndRelease(lockMethodTable, MyProc, locallock.tag, lockmode, false);
      RemoveLocalLock(locallock);
      continue;
    }
    // Mark the proclock to show we need to release this lockmode
    if (locallock.nLocks > 0) {
      locallock.proclock.releaseMask |= 1 << locallock.tag.mode;
    }
    // And remove the locallock hashtable entry
    RemoveLocalLock(locallock);
  }
  // Done with the fast-path data structures
  if (have_fast_path_lwlock) {
    LWLockRelease(MyProc.fpInfoLock);
  }
  // Now, scan each lock partition separately.
  for (partition = 0; partition < NUM_LOCK_PARTITIONS; partition++) {
    let partitionLock: LWLock = null;
    const procLocks: dlist_head = MyProc.myProcLocks$at(partition);
    partitionLock = LWLockPadded.at(MainLWLockArray, 186 + partition).lock;
    // If the proclock list for this partition is empty, we can skip
    // acquiring the partition lock.  This optimization is trickier than
    // it looks, because another backend could be in process of adding
    // something to our proclock list due to promoting one of our
    // fast-path locks.  However, any such lock must be one that we
    // decided not to delete above, so it's okay to skip it again now;
    // we'd just decide not to delete it again.  We must, however, be
    // careful to re-fetch the list header once we've acquired the
    // partition lock, to be sure we have a valid, up-to-date pointer.
    // (There is probably no significant risk if pointer fetch/store is
    // atomic, but we don't wish to assume that.)
    //
    // XXX This argument assumes that the locallock table correctly
    // represents all of our fast-path locks.  While allLocks mode
    // guarantees to clean up all of our normal locks regardless of the
    // locallock situation, we lose that guarantee for fast-path locks.
    // This is not ideal.
    if (dlist_is_empty(procLocks)) {
      continue;
    }
    // needn't examine this partition
    LWLockAcquire(partitionLock, LW_EXCLUSIVE);
    const proclock_iter = new dlist_mutable_iter();
    for (proclock_iter.end = procLocks, proclock_iter.cur = proclock_iter.end.next ? proclock_iter.end.next : proclock_iter.end, proclock_iter.next = proclock_iter.cur.next; !samePtr(proclock_iter.cur, proclock_iter.end); proclock_iter.cur = proclock_iter.next, proclock_iter.next = proclock_iter.cur.next) {
      const proclock: PROCLOCK = containerOf(proclock_iter.cur, PROCLOCK, 48);
      let wakeupNeeded: boolean = false;
      lock = proclock.myLock;
      // Ignore items that are not of the lockmethod to be removed
      if (lock.$m.getU8(lock.$o + 15 /* tag.locktag_lockmethodid */) !== lockmethodid) {
        continue;
      }
      // In allLocks mode, force release of all locks even if locallock
      // table had problems
      if (allLocks) {
        proclock.releaseMask = proclock.holdMask;
      } else {
      }
      // Ignore items that have nothing to be released, unless they have
      // holdMask == 0 and are therefore recyclable
      if (proclock.releaseMask === 0 && proclock.holdMask !== 0) {
        continue;
      }
      // Release the previously-marked lock modes
      for (i = 1; i <= numLockModes; i++) {
        if (proclock.releaseMask & 1 << i) {
          wakeupNeeded = (+wakeupNeeded | +UnGrantLock(lock, i, proclock, lockMethodTable)) !== 0;
        }
      }
      proclock.releaseMask = 0;
      // CleanUpLock will wake up waiters if needed.
      CleanUpLock(lock, proclock, lockMethodTable, LockTagHashCode(lock), wakeupNeeded);
    }
    // loop over PROCLOCKs within this partition
    LWLockRelease(partitionLock);
  }
  // loop over partitions
}

/**
 * LockReleaseSession -- Release all session locks of the specified lock method
 *   that are held by the current process.
 */
export function LockReleaseSession(lockmethodid: LOCKMETHODID): void {
  let locallock: LOCALLOCK = null;
  if (lockmethodid <= 0 || lockmethodid >= 3) {
    throw elog(21, $c, 2628, 'LockReleaseSession')("unrecognized lock method: %d", lockmethodid);
  }
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, LockMethodLocalHash);
  while ((locallock = hash_seq_search(status)) !== null) {
    // Ignore items that are not of the specified lock method
    if (locallock.tag.locktag_lockmethodid !== lockmethodid) {
      continue;
    }
    ReleaseLockIfHeld(locallock, true);
  }
}

/**
 * LockReleaseCurrentOwner
 *   Release all locks belonging to CurrentResourceOwner
 *
 * If the caller knows what those locks are, it can pass them as an array.
 * That speeds up the call significantly, when a lot of locks are held.
 * Otherwise, pass NULL for locallocks, and we'll traverse through our hash
 * table to find them.
 */
export function LockReleaseCurrentOwner(locallocks: Arr<LOCALLOCK>, nlocks: number): void {
  if (locallocks === null) {
    let locallock: LOCALLOCK = null;
    const status = new HASH_SEQ_STATUS();
    hash_seq_init(status, LockMethodLocalHash);
    while ((locallock = hash_seq_search(status)) !== null) {
      ReleaseLockIfHeld(locallock, false);
    }
  } else {
    let i: number = 0;
    for (i = nlocks - 1; i >= 0; i--) {
      ReleaseLockIfHeld(locallocks[i], false);
    }
  }
}

/**
 * ReleaseLockIfHeld
 *   Release any session-level locks on this lockable object if sessionLock
 *   is true; else, release any locks held by CurrentResourceOwner.
 *
 * It is tempting to pass this a ResourceOwner pointer (or NULL for session
 * locks), but without refactoring LockRelease() we cannot support releasing
 * locks belonging to resource owners other than CurrentResourceOwner.
 * If we were to refactor, it'd be a good idea to fix it so we don't have to
 * do a hashtable lookup of the locallock, too.  However, currently this
 * function isn't used heavily enough to justify refactoring for its
 * convenience.
 */
export function ReleaseLockIfHeld(locallock: LOCALLOCK, sessionLock: boolean): void {
  let owner: ResourceOwnerData = null;
  let lockOwners: LOCALLOCKOWNER = null;
  let i: number = 0;
  // Identify owner for lock (must match LockRelease!)
  if (sessionLock) {
    owner = null;
  } else {
    owner = CurrentResourceOwner;
  }
  // Scan to see if there are any locks belonging to the target owner
  lockOwners = locallock.lockOwners;
  for (i = locallock.numLockOwners - 1; i >= 0; i--) {
    if (LOCALLOCKOWNER.at(lockOwners, i).owner === owner) {
      if (LOCALLOCKOWNER.at(lockOwners, i).nLocks < locallock.nLocks) {
        // We will still hold this lock after forgetting this
        // ResourceOwner.
        locallock.nLocks -= LOCALLOCKOWNER.at(lockOwners, i).nLocks;
        // compact out unused slot
        locallock.numLockOwners--;
        if (owner !== null) {
          ResourceOwnerForgetLock(owner, locallock);
        }
        if (i < locallock.numLockOwners) {
          LOCALLOCKOWNER.at(lockOwners, i).$set(LOCALLOCKOWNER.at(lockOwners, locallock.numLockOwners));
        }
      } else {
        // We want to call LockRelease just once
        LOCALLOCKOWNER.at(lockOwners, i).nLocks = 1;
        locallock.nLocks = 1;
        if (!LockRelease(locallock.tag, locallock.tag.mode, sessionLock)) {
          elog(19, $c, 2729, 'ReleaseLockIfHeld')?.("ReleaseLockIfHeld: failed??");
        }
      }
      break;
    }
  }
}

/**
 * LockReassignCurrentOwner
 *   Reassign all locks belonging to CurrentResourceOwner to belong
 *   to its parent resource owner.
 *
 * If the caller knows what those locks are, it can pass them as an array.
 * That speeds up the call significantly, when a lot of locks are held
 * (e.g pg_dump with a large schema).  Otherwise, pass NULL for locallocks,
 * and we'll traverse through our hash table to find them.
 */
export function LockReassignCurrentOwner(locallocks: Arr<LOCALLOCK>, nlocks: number): void {
  const parent: ResourceOwnerData = ResourceOwnerGetParent(CurrentResourceOwner);
  if (locallocks === null) {
    let locallock: LOCALLOCK = null;
    const status = new HASH_SEQ_STATUS();
    hash_seq_init(status, LockMethodLocalHash);
    while ((locallock = hash_seq_search(status)) !== null) {
      LockReassignOwner(locallock, parent);
    }
  } else {
    let i: number = 0;
    for (i = nlocks - 1; i >= 0; i--) {
      LockReassignOwner(locallocks[i], parent);
    }
  }
}

/**
 * Subroutine of LockReassignCurrentOwner. Reassigns a given lock belonging to
 * CurrentResourceOwner to its parent.
 */
export function LockReassignOwner(locallock: LOCALLOCK, parent: ResourceOwnerData): void {
  let lockOwners: LOCALLOCKOWNER = null;
  let i: number = 0;
  let ic: number = -1;
  let ip: number = -1;
  // Scan to see if there are any locks belonging to current owner or its
  // parent
  lockOwners = locallock.lockOwners;
  for (i = locallock.numLockOwners - 1; i >= 0; i--) {
    if (LOCALLOCKOWNER.at(lockOwners, i).owner === CurrentResourceOwner) {
      ic = i;
    } else if (LOCALLOCKOWNER.at(lockOwners, i).owner === parent) {
      ip = i;
    }
  }
  if (ic < 0) {
    return; // no current locks
  }
  if (ip < 0) {
    // Parent has no slot, so just give it the child's slot
    LOCALLOCKOWNER.at(lockOwners, ic).owner = parent;
    ResourceOwnerRememberLock(parent, locallock);
  } else {
    // Merge child's count with parent's
    LOCALLOCKOWNER.at(lockOwners, ip).nLocks += LOCALLOCKOWNER.at(lockOwners, ic).nLocks;
    // compact out unused slot
    locallock.numLockOwners--;
    if (ic < locallock.numLockOwners) {
      LOCALLOCKOWNER.at(lockOwners, ic).$set(LOCALLOCKOWNER.at(lockOwners, locallock.numLockOwners));
    }
  }
  ResourceOwnerForgetLock(CurrentResourceOwner, locallock);
}

/**
 * FastPathGrantRelationLock
 *   Grant lock using per-backend fast-path array, if there is space.
 */
export function FastPathGrantRelationLock(relid: Oid, lockmode: LOCKMODE): boolean {
  const group = (relid * 49157) & (FastPathLockGroupsPerBackend - 1), ids = MyProc.fpRelId as Uint32Array, all = MyProc.fpLockBits as BigUint64Array;
  const bits = Number(all[group]);
  let unused = -1;
  // Scan for existing entry for this relid, remembering empty slot.
  for (let i = 0, place = 1; i < FP_LOCK_SLOTS_PER_GROUP; i++, place *= 8) {
    const held = (bits / place) & 7;
    if (held === 0) {
      unused = i;
    } else if (ids[group * FP_LOCK_SLOTS_PER_GROUP + i] === relid) {
      all[group] = BigInt(bits + ((1 << (lockmode - 1)) & ~held) * place);
      return true;
    }
  }
  // If no existing entry, use any empty slot.
  if (unused < 0) {
    return false;
  }
  ids[group * FP_LOCK_SLOTS_PER_GROUP + unused] = relid;
  all[group] = BigInt(bits + (1 << (lockmode - 1)) * 8 ** unused);
  ++FastPathLocalUseCounts[group];
  return true;
}

/**
 * FastPathUnGrantRelationLock
 *   Release fast-path lock, if present.  Update backend-private local
 *   use count, while we're at it.
 */
export function FastPathUnGrantRelationLock(relid: Oid, lockmode: LOCKMODE): boolean {
  const group = (relid * 49157) & (FastPathLockGroupsPerBackend - 1), ids = MyProc.fpRelId as Uint32Array, all = MyProc.fpLockBits as BigUint64Array;
  const bits = Number(all[group]), mode = 1 << (lockmode - 1);
  let result = false, used = 0;
  for (let i = 0, place = 1; i < FP_LOCK_SLOTS_PER_GROUP; i++, place *= 8) {
    let held = (bits / place) & 7;
    if ((held & mode) !== 0 && ids[group * FP_LOCK_SLOTS_PER_GROUP + i] === relid) {
      held &= ~mode;
      all[group] = BigInt(bits - mode * place);
      // we continue iterating so as to update FastPathLocalUseCount
      result = true;
    }
    if (held !== 0) {
      used++;
    }
  }
  FastPathLocalUseCounts[group] = used;
  return result;
}

/**
 * FastPathTransferRelationLocks
 *   Transfer locks matching the given lock tag from per-backend fast-path
 *   arrays to the shared hash table.
 *
 * Returns true if successful, false if ran out of shared memory.
 */
export function FastPathTransferRelationLocks(lockMethodTable: LockMethodData, locktag: LOCKTAG, hashcode: number): boolean {
  const partitionLock: LWLock = LWLockPadded.at(MainLWLockArray, (186 + hashcode % 16) >>> 0).lock;
  const relid: Oid = locktag.locktag_field2;
  let i: number = 0;
  // fast-path group the lock belongs to
  const group_: number = Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt(relid) * 49157n) & BigInt.asUintN(64, BigInt(FastPathLockGroupsPerBackend - 1))));
  // Every PGPROC that can potentially hold a fast-path lock is present in
  // ProcGlobal->allProcs.  Prepared transactions are not, but any
  // outstanding fast-path locks held by prepared transactions are
  // transferred to the main lock table.
  for (i = 0; i < ProcGlobal.allProcCount; i++) {
    const proc: PGPROC = PGPROC.at(ProcGlobal.allProcs, i);
    let j: number = 0;
    LWLockAcquire(proc.fpInfoLock, LW_EXCLUSIVE);
    // If the target backend isn't referencing the same database as the
    // lock, then we needn't examine the individual relation IDs at all;
    // none of them can be relevant.
    //
    // proc->databaseId is set at backend startup time and never changes
    // thereafter, so it might be safe to perform this test before
    // acquiring &proc->fpInfoLock.  In particular, it's certainly safe to
    // assume that if the target backend holds any fast-path locks, it
    // must have performed a memory-fencing operation (in particular, an
    // LWLock acquisition) since setting proc->databaseId.  However, it's
    // less clear that our backend is certain to have performed a memory
    // fencing operation since the other backend set proc->databaseId.  So
    // for now, we test it after acquiring the LWLock just to be safe.
    //
    // Also skip groups without any registered fast-path locks.
    if (proc.databaseId !== locktag.locktag_field1 || proc.fpLockBits[group_] === 0n) {
      LWLockRelease(proc.fpInfoLock);
      continue;
    }
    for (j = 0; j < FP_LOCK_SLOTS_PER_GROUP; j++) {
      let lockmode: number = 0;
      // index into the whole per-backend array
      const f: number = ((Math.imul(group_, 16) >>> 0) + j) >>> 0;
      // Look for an allocated slot matching the given relid.
      if (relid !== proc.fpRelId[f] || (proc.fpLockBits[(f / 16) >>> 0] >> BigInt(Math.imul(3, f % 16) >>> 0 & 63) & 7n) === 0n) {
        continue;
      }
      // Find or create lock object.
      LWLockAcquire(partitionLock, LW_EXCLUSIVE);
      for (lockmode = FAST_PATH_LOCKNUMBER_OFFSET; lockmode < FAST_PATH_LOCKNUMBER_OFFSET + FAST_PATH_BITS_PER_SLOT; ++lockmode) {
        let proclock: PROCLOCK = null;
        if (!(proc.fpLockBits[(f / 16) >>> 0] & BigInt(shl64(1, (((lockmode - 1) >>> 0) + (Math.imul(3, f % 16) >>> 0)) >>> 0)))) {
          continue;
        }
        proclock = SetupLockInTable(lockMethodTable, proc, locktag, hashcode, lockmode | 0);
        if (proclock === null) {
          LWLockRelease(partitionLock);
          LWLockRelease(proc.fpInfoLock);
          return false;
        }
        GrantLock(proclock.myLock, proclock, lockmode | 0);
        proc.fpLockBits[(f / 16) >>> 0] = proc.fpLockBits[(f / 16) >>> 0] & BigInt.asUintN(64, BigInt(-1 - shl64(1, (((lockmode - 1) >>> 0) + (Math.imul(3, f % 16) >>> 0)) >>> 0)));
      }
      LWLockRelease(partitionLock);
      // No need to examine remaining slots.
      break;
    }
    LWLockRelease(proc.fpInfoLock);
  }
  return true;
}

/**
 * FastPathGetRelationLockEntry
 *   Return the PROCLOCK for a lock originally taken via the fast-path,
 *   transferring it to the primary lock table if necessary.
 *
 * Note: caller takes care of updating the locallock object.
 */
export function FastPathGetRelationLockEntry(locallock: LOCALLOCK): PROCLOCK {
  const lockMethodTable: LockMethodData = LockMethods[DEFAULT_LOCKMETHOD];
  const locktag: LOCKTAG = locallock.tag;
  let proclock: PROCLOCK = null;
  const partitionLock: LWLock = LWLockPadded.at(MainLWLockArray, (186 + locallock.hashcode % 16) >>> 0).lock;
  const relid: Oid = locktag.locktag_field2;
  let i: number = 0;
  let group_: number = 0;
  // fast-path group the lock belongs to
  group_ = Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt(relid) * 49157n) & BigInt.asUintN(64, BigInt(FastPathLockGroupsPerBackend - 1))));
  LWLockAcquire(MyProc.fpInfoLock, LW_EXCLUSIVE);
  for (i = 0; i < FP_LOCK_SLOTS_PER_GROUP; i++) {
    let lockmode: number = 0;
    // index into the whole per-backend array
    const f: number = ((Math.imul(group_, 16) >>> 0) + i) >>> 0;
    // Look for an allocated slot matching the given relid.
    if (relid !== MyProc.fpRelId[f] || (MyProc.fpLockBits[(f / 16) >>> 0] >> BigInt(Math.imul(3, f % 16) >>> 0 & 63) & 7n) === 0n) {
      continue;
    }
    // If we don't have a lock of the given mode, forget it!
    lockmode = locallock.tag.mode >>> 0;
    if (!(MyProc.fpLockBits[(f / 16) >>> 0] & BigInt(shl64(1, (((lockmode - 1) >>> 0) + (Math.imul(3, f % 16) >>> 0)) >>> 0)))) {
      break;
    }
    // Find or create lock object.
    LWLockAcquire(partitionLock, LW_EXCLUSIVE);
    proclock = SetupLockInTable(lockMethodTable, MyProc, locktag, locallock.hashcode, lockmode | 0);
    if (proclock === null) {
      LWLockRelease(partitionLock);
      LWLockRelease(MyProc.fpInfoLock);
      throw ereport(21, $c, 3039, 'FastPathGetRelationLockEntry')(errcode(8389), errmsg("out of shared memory"), errhint("You might need to increase \"%s\".", "max_locks_per_transaction"));
    }
    GrantLock(proclock.myLock, proclock, lockmode | 0);
    MyProc.fpLockBits[(f / 16) >>> 0] = MyProc.fpLockBits[(f / 16) >>> 0] & BigInt.asUintN(64, BigInt(-1 - shl64(1, (((lockmode - 1) >>> 0) + (Math.imul(3, f % 16) >>> 0)) >>> 0)));
    LWLockRelease(partitionLock);
    // No need to examine remaining slots.
    break;
  }
  LWLockRelease(MyProc.fpInfoLock);
  // Lock may have already been transferred by some other backend.
  if (proclock === null) {
    let lock: LOCK = null;
    let proclock_hashcode: number = 0;
    LWLockAcquire(partitionLock, LW_SHARED);
    lock = LOCK.of(hash_search_with_hash_value(LockMethodLockHash, locktag, locallock.hashcode, HASH_FIND, null));
    if (lock === null) {
      throw elog(21, $c, 3070, 'FastPathGetRelationLockEntry')("failed to re-find shared lock object");
    }
    const proclocktag = PROCLOCKTAG.alloc();
    proclocktag.myLock = lock;
    proclocktag.myProc = MyProc;
    proclock_hashcode = ProcLockHashCode(proclocktag, locallock.hashcode);
    proclock = PROCLOCK.of(hash_search_with_hash_value(LockMethodProcLockHash, proclocktag, proclock_hashcode, HASH_FIND, null));
    if (proclock === null) {
      throw elog(21, $c, 3083, 'FastPathGetRelationLockEntry')("failed to re-find shared proclock object");
    }
    LWLockRelease(partitionLock);
  }
  return proclock;
}

/**
 * GetLockConflicts
 *   Get an array of VirtualTransactionIds of xacts currently holding locks
 *   that would conflict with the specified lock/lockmode.
 *   xacts merely awaiting such a lock are NOT reported.
 *
 * The result array is palloc'd and is terminated with an invalid VXID.
 * *countp, if not null, is updated to the number of items set.
 *
 * Of course, the result could be out of date by the time it's returned, so
 * use of this function has to be thought about carefully.  Similarly, a
 * PGPROC with no "lxid" will be considered non-conflicting regardless of any
 * lock it holds.  Existing callers don't care about a locker after that
 * locker's pg_xact updates complete.  CommitTransaction() clears "lxid" after
 * pg_xact updates and before releasing locks.
 *
 * Note we never include the current xact's vxid in the result array,
 * since an xact never blocks itself.
 */
let GetLockConflicts$vxids: VirtualTransactionId = null;

export function GetLockConflicts(locktag: LOCKTAG, lockmode: LOCKMODE, countp: Arr<number>): VirtualTransactionId {
  const lockmethodid: LOCKMETHODID = locktag.locktag_lockmethodid;
  let lockMethodTable: LockMethodData = null;
  let lock: LOCK = null;
  let conflictMask: LOCKMASK = 0;
  let proclock: PROCLOCK = null;
  let hashcode: number = 0;
  let partitionLock: LWLock = null;
  let count: number = 0;
  let fast_count: number = 0;
  if (lockmethodid <= 0 || lockmethodid >= 3) {
    throw elog(21, $c, 3125, 'GetLockConflicts')("unrecognized lock method: %d", lockmethodid);
  }
  lockMethodTable = LockMethods[lockmethodid];
  if (lockmode <= 0 || lockmode > lockMethodTable.numLockModes) {
    throw elog(21, $c, 3128, 'GetLockConflicts')("unrecognized lock mode: %d", lockmode);
  }
  // Allocate memory to store results, and fill with InvalidVXID.  We only
  // need enough space for MaxBackends + max_prepared_xacts + a terminator.
  // InHotStandby allocate once in TopMemoryContext.
  if (standbyState >= STANDBY_SNAPSHOT_PENDING) {
    if (GetLockConflicts$vxids === null) {
      GetLockConflicts$vxids = VirtualTransactionId.allocIn(TopMemoryContext, VirtualTransactionId.$size * (MaxBackends + max_prepared_xacts + 1));
    }
  } else {
    GetLockConflicts$vxids = VirtualTransactionId.palloc(VirtualTransactionId.$size * (MaxBackends + max_prepared_xacts + 1));
  }
  // Compute hash code and partition lock, and look up conflicting modes.
  hashcode = LockTagHashCode(locktag);
  partitionLock = LWLockPadded.at(MainLWLockArray, (186 + hashcode % 16) >>> 0).lock;
  conflictMask = lockMethodTable.conflictTab[lockmode];
  // Fast path locks might not have been entered in the primary lock table.
  // If the lock we're dealing with could conflict with such a lock, we must
  // examine each backend's fast-path array for conflicts.
  if (locktag.locktag_lockmethodid === 1 && locktag.locktag_type === LOCKTAG_RELATION && locktag.locktag_field1 !== 0 && lockmode > 4) {
    let i: number = 0;
    const relid: Oid = locktag.locktag_field2;
    // fast-path group the lock belongs to
    const group_: number = Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt(relid) * 49157n) & BigInt.asUintN(64, BigInt(FastPathLockGroupsPerBackend - 1))));
    const vxid = VirtualTransactionId.alloc();
    // Iterate over relevant PGPROCs.  Anything held by a prepared
    // transaction will have been transferred to the primary lock table,
    // so we need not worry about those.  This is all a bit fuzzy, because
    // new locks could be taken after we've visited a particular
    // partition, but the callers had better be prepared to deal with that
    // anyway, since the locks could equally well be taken between the
    // time we return the value and the time the caller does something
    // with it.
    for (i = 0; i >>> 0 < ProcGlobal.allProcCount; i++) {
      const proc: PGPROC = PGPROC.at(ProcGlobal.allProcs, i);
      let j: number = 0;
      // A backend never blocks itself
      if (samePtr(proc, MyProc)) {
        continue;
      }
      LWLockAcquire(proc.fpInfoLock, LW_SHARED);
      // If the target backend isn't referencing the same database as
      // the lock, then we needn't examine the individual relation IDs
      // at all; none of them can be relevant.
      //
      // See FastPathTransferRelationLocks() for discussion of why we do
      // this test after acquiring the lock.
      //
      // Also skip groups without any registered fast-path locks.
      if (proc.databaseId !== locktag.locktag_field1 || proc.fpLockBits[group_] === 0n) {
        LWLockRelease(proc.fpInfoLock);
        continue;
      }
      for (j = 0; j < FP_LOCK_SLOTS_PER_GROUP; j++) {
        let lockmask: number = 0;
        // index into the whole per-backend array
        const f: number = ((Math.imul(group_, 16) >>> 0) + j) >>> 0;
        // Look for an allocated slot matching the given relid.
        if (relid !== proc.fpRelId[f]) {
          continue;
        }
        lockmask = Number(BigInt.asUintN(32, proc.fpLockBits[(f / 16) >>> 0] >> BigInt(Math.imul(3, f % 16) >>> 0 & 63) & 7n));
        if (lockmask === 0) {
          continue;
        }
        lockmask = (lockmask << FAST_PATH_LOCKNUMBER_OFFSET) >>> 0;
        // There can only be one entry per relation, so if we found it
        // and it doesn't conflict, we can skip the rest of the slots.
        if ((lockmask & conflictMask >>> 0) >>> 0 === 0) {
          break;
        }
        // Conflict!
        vxid.procNumber = proc.$m.getI32(proc.$o + 52 /* vxid.procNumber */), vxid.localTransactionId = proc.$m.getU32(proc.$o + 56 /* vxid.lxid */);
        if (vxid.localTransactionId !== 0) {
          setPlain(VirtualTransactionId.at(GetLockConflicts$vxids, count++), vxid, 8);
        }
        // else, xact already committed or aborted
        // No need to examine remaining slots.
        break;
      }
      LWLockRelease(proc.fpInfoLock);
    }
  }
  // Remember how many fast-path conflicts we found.
  fast_count = count;
  // Look up the lock object matching the tag.
  LWLockAcquire(partitionLock, LW_SHARED);
  lock = LOCK.of(hash_search_with_hash_value(LockMethodLockHash, locktag, hashcode, HASH_FIND, null));
  if (lock === null) {
    // If the lock object doesn't exist, there is nothing holding a lock
    // on this lockable object.
    LWLockRelease(partitionLock);
    VirtualTransactionId.at(GetLockConflicts$vxids, count).procNumber = -1;
    VirtualTransactionId.at(GetLockConflicts$vxids, count).localTransactionId = InvalidLocalTransactionId;
    if (countp) {
      countp[0] = count;
    }
    return GetLockConflicts$vxids;
  }
  const proclock_iter = new dlist_iter();
  // Examine each existing holder (or awaiter) of the lock.
  for (proclock_iter.end = lock.procLocks, proclock_iter.cur = proclock_iter.end.next ? proclock_iter.end.next : proclock_iter.end; !samePtr(proclock_iter.cur, proclock_iter.end); proclock_iter.cur = proclock_iter.cur.next) {
    proclock = containerOf(proclock_iter.cur, PROCLOCK, 32);
    if (conflictMask & proclock.holdMask) {
      const proc: PGPROC = proclock.myProc;
      // A backend never blocks itself
      if (!samePtr(proc, MyProc)) {
        const vxid = VirtualTransactionId.alloc();
        vxid.procNumber = proc.$m.getI32(proc.$o + 52 /* vxid.procNumber */), vxid.localTransactionId = proc.$m.getU32(proc.$o + 56 /* vxid.lxid */);
        if (vxid.localTransactionId !== 0) {
          let i: number = 0;
          // Avoid duplicate entries.
          for (i = 0; i < fast_count; ++i) {
            if (VirtualTransactionId.at(GetLockConflicts$vxids, i).procNumber === vxid.procNumber && VirtualTransactionId.at(GetLockConflicts$vxids, i).localTransactionId === vxid.localTransactionId) {
              break;
            }
          }
          if (i >= fast_count) {
            setPlain(VirtualTransactionId.at(GetLockConflicts$vxids, count++), vxid, 8);
          }
        }
        // else, xact already committed or aborted
      }
    }
  }
  LWLockRelease(partitionLock);
  if (count > MaxBackends + max_prepared_xacts) {
    // should never happen
    throw elog(24, $c, 3304, 'GetLockConflicts')("too many conflicting locks found");
  }
  VirtualTransactionId.at(GetLockConflicts$vxids, count).procNumber = -1;
  VirtualTransactionId.at(GetLockConflicts$vxids, count).localTransactionId = InvalidLocalTransactionId;
  if (countp) {
    countp[0] = count;
  }
  return GetLockConflicts$vxids;
}

/**
 * Find a lock in the shared lock table and release it.  It is the caller's
 * responsibility to verify that this is a sane thing to do.  (For example, it
 * would be bad to release a lock here if there might still be a LOCALLOCK
 * object with pointers to it.)
 *
 * We currently use this in two situations: first, to release locks held by
 * prepared transactions on commit (see lock_twophase_postcommit); and second,
 * to release locks taken via the fast-path, transferred to the main hash
 * table, and then released (see LockReleaseAll).
 */
export function LockRefindAndRelease(lockMethodTable: LockMethodData, proc: PGPROC, locktag: LOCKTAG, lockmode: LOCKMODE, decrement_strong_lock_count: boolean): void {
  let lock: LOCK = null;
  let proclock: PROCLOCK = null;
  let hashcode: number = 0;
  let proclock_hashcode: number = 0;
  let partitionLock: LWLock = null;
  let wakeupNeeded: boolean = false;
  hashcode = LockTagHashCode(locktag);
  partitionLock = LWLockPadded.at(MainLWLockArray, (186 + hashcode % 16) >>> 0).lock;
  LWLockAcquire(partitionLock, LW_EXCLUSIVE);
  // Re-find the lock object (it had better be there).
  lock = LOCK.of(hash_search_with_hash_value(LockMethodLockHash, locktag, hashcode, HASH_FIND, null));
  if (lock === null) {
    throw elog(24, $c, 3351, 'LockRefindAndRelease')("failed to re-find shared lock object");
  }
  const proclocktag = PROCLOCKTAG.alloc();
  // Re-find the proclock object (ditto).
  proclocktag.myLock = lock;
  proclocktag.myProc = proc;
  proclock_hashcode = ProcLockHashCode(proclocktag, hashcode);
  proclock = PROCLOCK.of(hash_search_with_hash_value(LockMethodProcLockHash, proclocktag, proclock_hashcode, HASH_FIND, null));
  if (proclock === null) {
    throw elog(24, $c, 3367, 'LockRefindAndRelease')("failed to re-find shared proclock object");
  }
  // Double-check that we are actually holding a lock of the type we want to
  // release.
  if ((proclock.holdMask & 1 << lockmode) === 0) {
    LWLockRelease(partitionLock);
    elog(19, $c, 3377, 'LockRefindAndRelease')?.("you don't own a lock of type %s", lockMethodTable.lockModeNames[lockmode]);
    return;
  }
  // Do the releasing.  CleanUpLock will waken any now-wakable waiters.
  wakeupNeeded = UnGrantLock(lock, lockmode, proclock, lockMethodTable);
  CleanUpLock(lock, proclock, lockMethodTable, hashcode, wakeupNeeded);
  LWLockRelease(partitionLock);
  // Decrement strong lock count.  This logic is needed only for 2PC.
  if (decrement_strong_lock_count && (locktag.locktag_lockmethodid === 1 && locktag.locktag_type === LOCKTAG_RELATION && locktag.locktag_field1 !== 0 && lockmode > 4)) {
    const fasthashcode: number = hashcode % 1024;
    spinOn(FastPathStrongRelationLocks.$m, FastPathStrongRelationLocks.$o);
    FastPathStrongRelationLocks.count$put(fasthashcode, (FastPathStrongRelationLocks.count$at(fasthashcode) - 1) >>> 0);
    spinOff(FastPathStrongRelationLocks.$m, FastPathStrongRelationLocks.$o);
  }
}

/**
 * CheckForSessionAndXactLocks
 *   Check to see if transaction holds both session-level and xact-level
 *   locks on the same object; if so, throw an error.
 *
 * If we have both session- and transaction-level locks on the same object,
 * PREPARE TRANSACTION must fail.  This should never happen with regular
 * locks, since we only take those at session level in some special operations
 * like VACUUM.  It's possible to hit this with advisory locks, though.
 *
 * It would be nice if we could keep the session hold and give away the
 * transactional hold to the prepared xact.  However, that would require two
 * PROCLOCK objects, and we cannot be sure that another PROCLOCK will be
 * available when it comes time for PostPrepare_Locks to do the deed.
 * So for now, we error out while we can still do so safely.
 *
 * Since the LOCALLOCK table stores a separate entry for each lockmode,
 * we can't implement this check by examining LOCALLOCK entries in isolation.
 * We must build a transient hashtable that is indexed by locktag only.
 */
export function CheckForSessionAndXactLocks(): void {
  // identifies the lockable object
  // is any lockmode held at session level?
  // is any lockmode held at xact level?
  let lockhtab: HTAB = null;
  let locallock: LOCALLOCK = null;
  const hash_ctl = new HASHCTL();
  // Create a local hash table keyed by LOCKTAG only
  hash_ctl.keysize = LOCKTAG.$size;
  hash_ctl.entrysize = PerLockTagEntry.$size, hash_ctl.$entry = PerLockTagEntry;
  hash_ctl.hcxt = CurrentMemoryContext;
  lockhtab = hash_create($("CheckForSessionAndXactLocks table"), 256n, hash_ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  const status = new HASH_SEQ_STATUS();
  // arbitrary initial size
  // Scan local lock table to find entries for each LOCKTAG
  hash_seq_init(status, LockMethodLocalHash);
  while ((locallock = hash_seq_search(status)) !== null) {
    const lockOwners: LOCALLOCKOWNER = locallock.lockOwners;
    let hentry: PerLockTagEntry = null;
    const found = [false];
    let i: number = 0;
    // Ignore VXID locks.  We don't want those to be held by prepared
    // transactions, since they aren't meaningful after a restart.
    if (locallock.tag.locktag_type === LOCKTAG_VIRTUALTRANSACTION) {
      continue;
    }
    // Ignore it if we don't actually hold the lock
    if (locallock.nLocks <= 0) {
      continue;
    }
    // Otherwise, find or make an entry in lockhtab
    hentry = hash_search(lockhtab, locallock.tag, HASH_ENTER, found);
    if (!found[0]) { // initialize, if newly created
      hentry.sessLock = hentry.xactLock = false;
    }
    // Scan to see if we hold lock at session or xact level or both
    for (i = locallock.numLockOwners - 1; i >= 0; i--) {
      if (LOCALLOCKOWNER.at(lockOwners, i).owner === null) {
        hentry.sessLock = true;
      } else {
        hentry.xactLock = true;
      }
    }
    // We can throw error immediately when we see both types of locks; no
    // need to wait around to see if there are more violations.
    if (hentry.sessLock && hentry.xactLock) {
      throw ereport(21, $c, 3495, 'CheckForSessionAndXactLocks')(errcode(1088), errmsg("cannot PREPARE while holding both session-level and transaction-level locks on the same object"));
    }
  }
  // Success, so clean up
  hash_destroy(lockhtab);
}

/**
 * AtPrepare_Locks
 *   Do the preparatory work for a PREPARE: make 2PC state file records
 *   for all locks currently held.
 *
 * Session-level locks are ignored, as are VXID locks.
 *
 * For the most part, we don't need to touch shared memory for this ---
 * all the necessary state information is in the locallock table.
 * Fast-path locks are an exception, however: we move any such locks to
 * the main table before allowing PREPARE TRANSACTION to succeed.
 */
export function AtPrepare_Locks(): void {
  let locallock: LOCALLOCK = null;
  // First, verify there aren't locks of both xact and session level
  CheckForSessionAndXactLocks();
  const status = new HASH_SEQ_STATUS();
  // Now do the per-locallock cleanup work
  hash_seq_init(status, LockMethodLocalHash);
  while ((locallock = hash_seq_search(status)) !== null) {
    const lockOwners: LOCALLOCKOWNER = locallock.lockOwners;
    let haveSessionLock: boolean = false;
    let haveXactLock: boolean = false;
    let i: number = 0;
    // Ignore VXID locks.  We don't want those to be held by prepared
    // transactions, since they aren't meaningful after a restart.
    if (locallock.tag.locktag_type === LOCKTAG_VIRTUALTRANSACTION) {
      continue;
    }
    // Ignore it if we don't actually hold the lock
    if (locallock.nLocks <= 0) {
      continue;
    }
    // Scan to see whether we hold it at session or transaction level
    haveSessionLock = haveXactLock = false;
    for (i = locallock.numLockOwners - 1; i >= 0; i--) {
      if (LOCALLOCKOWNER.at(lockOwners, i).owner === null) {
        haveSessionLock = true;
      } else {
        haveXactLock = true;
      }
    }
    // Ignore it if we have only session lock
    if (!haveXactLock) {
      continue;
    }
    // This can't happen, because we already checked it
    if (haveSessionLock) {
      throw ereport(21, $c, 3563, 'AtPrepare_Locks')(errcode(1088), errmsg("cannot PREPARE while holding both session-level and transaction-level locks on the same object"));
    }
    // If the local lock was taken via the fast-path, we need to move it
    // to the primary lock table, or just get a pointer to the existing
    // primary lock table entry if by chance it's already been
    // transferred.
    if (locallock.proclock === null) {
      locallock.proclock = FastPathGetRelationLockEntry(locallock);
      locallock.lock = locallock.proclock.myLock;
    }
    // Arrange to not release any strong lock count held by this lock
    // entry.  We must retain the count until the prepared transaction is
    // committed or rolled back.
    locallock.holdsStrongLockCount = false;
    const record = TwoPhaseLockRecord.alloc();
    // Create a 2PC record.
    memcpy(record, locallock.tag, LOCKTAG.$size);
    record.lockmode = locallock.tag.mode;
    RegisterTwoPhaseRecord(TWOPHASE_RM_LOCK_ID, 0, record, sizeof(TwoPhaseLockRecord));
  }
}

/**
 * PostPrepare_Locks
 *   Clean up after successful PREPARE
 *
 * Here, we want to transfer ownership of our locks to a dummy PGPROC
 * that's now associated with the prepared transaction, and we want to
 * clean out the corresponding entries in the LOCALLOCK table.
 *
 * Note: by removing the LOCALLOCK entries, we are leaving dangling
 * pointers in the transaction's resource owner.  This is OK at the
 * moment since resowner.c doesn't try to free locks retail at a toplevel
 * transaction commit or abort.  We could alternatively zero out nLocks
 * and leave the LOCALLOCK entries to be garbage-collected by LockReleaseAll,
 * but that probably costs more cycles.
 */
export function PostPrepare_Locks(fxid: FullTransactionId): void {
  const newproc: PGPROC = TwoPhaseGetDummyProc(setPlain(FullTransactionId.alloc(), fxid, 8), false);
  let locallock: LOCALLOCK = null;
  let lock: LOCK = null;
  let proclock: PROCLOCK = null;
  let partition: number = 0;
  // Can't prepare a lock group follower.
  // This is a critical section: any error means big trouble
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  const status = new HASH_SEQ_STATUS();
  // First we run through the locallock table and get rid of unwanted
  // entries, then we scan the process's proclocks and transfer them to the
  // target proc.
  //
  // We do this separately because we may have multiple locallock entries
  // pointing to the same proclock, and we daren't end up with any dangling
  // pointers.
  hash_seq_init(status, LockMethodLocalHash);
  while ((locallock = hash_seq_search(status)) !== null) {
    const lockOwners: LOCALLOCKOWNER = locallock.lockOwners;
    let haveSessionLock: boolean = false;
    let haveXactLock: boolean = false;
    let i: number = 0;
    if (locallock.proclock === null || locallock.lock === null) {
      // We must've run out of shared memory while trying to set up this
      // lock.  Just forget the local entry.
      RemoveLocalLock(locallock);
      continue;
    }
    // Ignore VXID locks
    if (locallock.tag.locktag_type === LOCKTAG_VIRTUALTRANSACTION) {
      continue;
    }
    // Scan to see whether we hold it at session or transaction level
    haveSessionLock = haveXactLock = false;
    for (i = locallock.numLockOwners - 1; i >= 0; i--) {
      if (LOCALLOCKOWNER.at(lockOwners, i).owner === null) {
        haveSessionLock = true;
      } else {
        haveXactLock = true;
      }
    }
    // Ignore it if we have only session lock
    if (!haveXactLock) {
      continue;
    }
    // This can't happen, because we already checked it
    if (haveSessionLock) {
      throw ereport(24, $c, 3679, 'PostPrepare_Locks')(errcode(1088), errmsg("cannot PREPARE while holding both session-level and transaction-level locks on the same object"));
    }
    // Mark the proclock to show we need to release this lockmode
    if (locallock.nLocks > 0) {
      locallock.proclock.releaseMask |= 1 << locallock.tag.mode;
    }
    // And remove the locallock hashtable entry
    RemoveLocalLock(locallock);
  }
  const proclocktag = PROCLOCKTAG.alloc();
  // Now, scan each lock partition separately.
  for (partition = 0; partition < NUM_LOCK_PARTITIONS; partition++) {
    let partitionLock: LWLock = null;
    const procLocks: dlist_head = MyProc.myProcLocks$at(partition);
    partitionLock = LWLockPadded.at(MainLWLockArray, 186 + partition).lock;
    // If the proclock list for this partition is empty, we can skip
    // acquiring the partition lock.  This optimization is safer than the
    // situation in LockReleaseAll, because we got rid of any fast-path
    // locks during AtPrepare_Locks, so there cannot be any case where
    // another backend is adding something to our lists now.  For safety,
    // though, we code this the same way as in LockReleaseAll.
    if (dlist_is_empty(procLocks)) {
      continue;
    }
    // needn't examine this partition
    LWLockAcquire(partitionLock, LW_EXCLUSIVE);
    const proclock_iter = new dlist_mutable_iter();
    for (proclock_iter.end = procLocks, proclock_iter.cur = proclock_iter.end.next ? proclock_iter.end.next : proclock_iter.end, proclock_iter.next = proclock_iter.cur.next; !samePtr(proclock_iter.cur, proclock_iter.end); proclock_iter.cur = proclock_iter.next, proclock_iter.next = proclock_iter.cur.next) {
      proclock = containerOf(proclock_iter.cur, PROCLOCK, 48);
      lock = proclock.myLock;
      // Ignore VXID locks
      if (lock.$m.getU8(lock.$o + 14 /* tag.locktag_type */) === LOCKTAG_VIRTUALTRANSACTION) {
        continue;
      }
      // Ignore it if nothing to release (must be a session lock)
      if (proclock.releaseMask === 0) {
        continue;
      }
      // Else we should be releasing all locks
      if (proclock.releaseMask !== proclock.holdMask) {
        throw elog(24, $c, 3740, 'PostPrepare_Locks')("we seem to have dropped a bit somewhere");
      }
      // We cannot simply modify proclock->tag.myProc to reassign
      // ownership of the lock, because that's part of the hash key and
      // the proclock would then be in the wrong hash chain.  Instead
      // use hash_update_hash_key.  (We used to create a new hash entry,
      // but that risks out-of-memory failure if other processes are
      // busy making proclocks too.)  We must unlink the proclock from
      // our procLink chain and put it into the new proc's chain, too.
      //
      // Note: the updated proclock hash key will still belong to the
      // same hash partition, cf proclock_hash().  So the partition lock
      // we already hold is sufficient for this.
      dlist_delete(proclock.procLink);
      // Create the new hash key for the proclock.
      proclocktag.myLock = lock;
      proclocktag.myProc = newproc;
      // Update groupLeader pointer to point to the new proc.  (We'd
      // better not be a member of somebody else's lock group!)
      proclock.groupLeader = newproc;
      // Update the proclock.  We should not find any existing entry for
      // the same hash key, since there can be only one entry for any
      // given lock with my own proc.
      if (!hash_update_hash_key(LockMethodProcLockHash, proclock, proclocktag)) {
        throw elog(24, $c, 3778, 'PostPrepare_Locks')("duplicate entry found while reassigning a prepared transaction's locks");
      }
      // Re-link into the new proc's proclock list
      dlist_push_tail(newproc.myProcLocks$at(partition), proclock.procLink);
    }
    // loop over PROCLOCKs within this partition
    LWLockRelease(partitionLock);
  }
  // loop over partitions
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * GetLockStatusData - Return a summary of the lock manager's internal
 * status, for use in a user-level reporting function.
 *
 * The return data consists of an array of LockInstanceData objects,
 * which are a lightly abstracted version of the PROCLOCK data structures,
 * i.e. there is one entry for each unique lock and interested PGPROC.
 * It is the caller's responsibility to match up related items (such as
 * references to the same lockable object or PGPROC) if wanted.
 *
 * The design goal is to hold the LWLocks for as short a time as possible;
 * thus, this function simply makes a copy of the necessary data and releases
 * the locks, allowing the caller to contemplate and format the data for as
 * long as it pleases.
 */
export function GetLockStatusData(): LockData {
  let data: LockData = null;
  let proclock: PROCLOCK = null;
  let els: number = 0;
  let el: number = 0;
  let i: number = 0;
  data = new LockData();
  // Guess how much space we'll need.
  els = MaxBackends;
  el = 0;
  data.locks = allocObjs(LockInstanceData, els);
  // First, we iterate through the per-backend fast-path arrays, locking
  // them one at a time.  This might produce an inconsistent picture of the
  // system state, but taking all of those LWLocks at the same time seems
  // impractical (in particular, note MAX_SIMUL_LWLOCKS).  It shouldn't
  // matter too much, because none of these locks can be involved in lock
  // conflicts anyway - anything that might must be present in the main lock
  // table.  (For the same reason, we don't sweat about making leaderPid
  // completely valid.  We cannot safely dereference another backend's
  // lockGroupLeader field without holding all lock partition locks, and
  // it's not worth that.)
  for (i = 0; i >>> 0 < ProcGlobal.allProcCount; ++i) {
    const proc: PGPROC = PGPROC.at(ProcGlobal.allProcs, i);
    // Skip backends with pid=0, as they don't hold fast-path locks
    if (proc.pid === 0) {
      continue;
    }
    LWLockAcquire(proc.fpInfoLock, LW_SHARED);
    for (let g: number = 0; g < FastPathLockGroupsPerBackend >>> 0; g++) {
      // Skip groups without registered fast-path locks
      if (proc.fpLockBits[g] === 0n) {
        continue;
      }
      for (let j: number = 0; j < FP_LOCK_SLOTS_PER_GROUP; j++) {
        let instance: LockInstanceData = null;
        const f: number = ((Math.imul(g, 16) >>> 0) + (j >>> 0)) >>> 0;
        const lockbits: number = Number(BigInt.asUintN(32, proc.fpLockBits[(f / 16) >>> 0] >> BigInt(Math.imul(3, f % 16) >>> 0 & 63) & 7n));
        // Skip unallocated slots
        if (lockbits === 0) {
          continue;
        }
        if (el >= els) {
          els += MaxBackends;
          data.locks = reallocOf(data.locks, LockInstanceData, LockInstanceData.$size * els);
        }
        instance = LockInstanceData.at(data.locks, el);
        instance.locktag.locktag_field1 = proc.databaseId, instance.locktag.locktag_field2 = proc.fpRelId[f], instance.locktag.locktag_field3 = 0, instance.locktag.locktag_field4 = 0, instance.locktag.locktag_type = LOCKTAG_RELATION, instance.locktag.locktag_lockmethodid = 1;
        instance.holdMask = (lockbits << FAST_PATH_LOCKNUMBER_OFFSET) >>> 0 | 0;
        instance.waitLockMode = NoLock;
        instance.vxid.procNumber = proc.$m.getI32(proc.$o + 52 /* vxid.procNumber */);
        instance.vxid.localTransactionId = proc.$m.getU32(proc.$o + 56 /* vxid.lxid */);
        instance.pid = proc.pid;
        instance.leaderPid = proc.pid;
        instance.fastpath = true;
        // Successfully taking fast path lock means there were no
        // conflicting locks.
        instance.waitStart = 0n;
        el++;
      }
    }
    if (proc.fpVXIDLock) {
      let instance: LockInstanceData = null;
      if (el >= els) {
        els += MaxBackends;
        data.locks = reallocOf(data.locks, LockInstanceData, LockInstanceData.$size * els);
      }
      const vxid = VirtualTransactionId.alloc();
      vxid.procNumber = proc.$m.getI32(proc.$o + 52 /* vxid.procNumber */);
      vxid.localTransactionId = proc.fpLocalTransactionId;
      instance = LockInstanceData.at(data.locks, el);
      instance.locktag.locktag_field1 = vxid.procNumber >>> 0, instance.locktag.locktag_field2 = vxid.localTransactionId, instance.locktag.locktag_field3 = 0, instance.locktag.locktag_field4 = 0, instance.locktag.locktag_type = LOCKTAG_VIRTUALTRANSACTION, instance.locktag.locktag_lockmethodid = 1;
      instance.holdMask = 128;
      instance.waitLockMode = NoLock;
      instance.vxid.procNumber = proc.$m.getI32(proc.$o + 52 /* vxid.procNumber */);
      instance.vxid.localTransactionId = proc.$m.getU32(proc.$o + 56 /* vxid.lxid */);
      instance.pid = proc.pid;
      instance.leaderPid = proc.pid;
      instance.fastpath = true;
      instance.waitStart = 0n;
      el++;
    }
    LWLockRelease(proc.fpInfoLock);
  }
  // Next, acquire lock on the entire shared lock data structure.  We do
  // this so that, at least for locks in the primary lock table, the state
  // will be self-consistent.
  //
  // Since this is a read-only operation, we take shared instead of
  // exclusive lock.  There's not a whole lot of point to this, because all
  // the normal operations require exclusive lock, but it doesn't hurt
  // anything either. It will at least allow two backends to do
  // GetLockStatusData in parallel.
  //
  // Must grab LWLocks in partition-number order to avoid LWLock deadlock.
  for (i = 0; i < NUM_LOCK_PARTITIONS; i++) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 186 + i).lock, LW_SHARED);
  }
  // Now we can safely count the number of proclocks
  data.nelements = Number(BigInt.asIntN(32, BigInt.asIntN(64, BigInt(el) + hash_get_num_entries(LockMethodProcLockHash))));
  if (data.nelements > els) {
    els = data.nelements;
    data.locks = reallocOf(data.locks, LockInstanceData, LockInstanceData.$size * els);
  }
  const seqstat = new HASH_SEQ_STATUS();
  // Now scan the tables to copy the data
  hash_seq_init(seqstat, LockMethodProcLockHash);
  while (proclock = PROCLOCK.of(hash_seq_search(seqstat))) {
    const proc: PGPROC = proclock.myProc;
    const lock: LOCK = proclock.myLock;
    const instance: LockInstanceData = LockInstanceData.at(data.locks, el);
    memcpy(instance.locktag, lock, LOCKTAG.$size);
    instance.holdMask = proclock.holdMask;
    if (samePtr(proc.waitLock, proclock.myLock)) {
      instance.waitLockMode = proc.waitLockMode;
    } else {
      instance.waitLockMode = NoLock;
    }
    instance.vxid.procNumber = proc.$m.getI32(proc.$o + 52 /* vxid.procNumber */);
    instance.vxid.localTransactionId = proc.$m.getU32(proc.$o + 56 /* vxid.lxid */);
    instance.pid = proc.pid;
    instance.leaderPid = proclock.groupLeader.pid;
    instance.fastpath = false;
    instance.waitStart = BigInt.asIntN(64, pg_atomic_read_u64(proc.waitStart));
    el++;
  }
  // And release locks.  We do this in reverse order for two reasons: (1)
  // Anyone else who needs more than one of the locks will be trying to lock
  // them in increasing order; we don't want to release the other process
  // until it can get all the locks it needs. (2) This avoids O(N^2)
  // behavior inside LWLockRelease.
  for (i = NUM_LOCK_PARTITIONS; --i >= 0; ) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 186 + i).lock);
  }
  return data;
}

/**
 * GetBlockerStatusData - Return a summary of the lock manager's state
 * concerning locks that are blocking the specified PID or any member of
 * the PID's lock group, for use in a user-level reporting function.
 *
 * For each PID within the lock group that is awaiting some heavyweight lock,
 * the return data includes an array of LockInstanceData objects, which are
 * the same data structure used by GetLockStatusData; but unlike that function,
 * this one reports only the PROCLOCKs associated with the lock that that PID
 * is blocked on.  (Hence, all the locktags should be the same for any one
 * blocked PID.)  In addition, we return an array of the PIDs of those backends
 * that are ahead of the blocked PID in the lock's wait queue.  These can be
 * compared with the PIDs in the LockInstanceData objects to determine which
 * waiters are ahead of or behind the blocked PID in the queue.
 *
 * If blocked_pid isn't a valid backend PID or nothing in its lock group is
 * waiting on any heavyweight lock, return empty arrays.
 *
 * The design goal is to hold the LWLocks for as short a time as possible;
 * thus, this function simply makes a copy of the necessary data and releases
 * the locks, allowing the caller to contemplate and format the data for as
 * long as it pleases.
 */
export function GetBlockerStatusData(blocked_pid: number): BlockedProcsData {
  let data: BlockedProcsData = null;
  let proc: PGPROC = null;
  let i: number = 0;
  data = new BlockedProcsData();
  // Guess how much space we'll need, and preallocate.  Most of the time
  // this will avoid needing to do repalloc while holding the LWLocks.  (We
  // assume, but check with an Assert, that MaxBackends is enough entries
  // for the procs[] array; the other two could need enlargement, though.)
  data.nprocs = data.nlocks = data.npids = 0;
  data.maxprocs = data.maxlocks = data.maxpids = MaxBackends;
  data.procs = allocObjs(BlockedProcData, data.maxprocs);
  data.locks = allocObjs(LockInstanceData, data.maxlocks);
  data.waiter_pids = numbers(Int32Array, data.maxpids);
  // In order to search the ProcArray for blocked_pid and assume that that
  // entry won't immediately disappear under us, we must hold ProcArrayLock.
  // In addition, to examine the lock grouping fields of any other backend,
  // we must hold all the hash partition locks.  (Only one of those locks is
  // actually relevant for any one lock group, but we can't know which one
  // ahead of time.)  It's fairly annoying to hold all those locks
  // throughout this, but it's no worse than GetLockStatusData(), and it
  // does have the advantage that we're guaranteed to return a
  // self-consistent instantaneous state.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  proc = BackendPidGetProcWithLock(blocked_pid);
  // Nothing to do if it's gone
  if (proc !== null) {
    // Acquire lock on the entire shared lock data structure.  See notes
    // in GetLockStatusData().
    for (i = 0; i < NUM_LOCK_PARTITIONS; i++) {
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 186 + i).lock, LW_SHARED);
    }
    if (proc.lockGroupLeader === null) {
      // Easy case, proc is not a lock group member
      GetSingleProcBlockerStatusData(proc, data);
    } else {
      // Examine all procs in proc's lock group
      const iter = new dlist_iter();
      for (iter.end = proc.lockGroupLeader.lockGroupMembers, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
        let memberProc: PGPROC = null;
        memberProc = containerOf(iter.cur, PGPROC, 408);
        GetSingleProcBlockerStatusData(memberProc, data);
      }
    }
    // And release locks.  See notes in GetLockStatusData().
    for (i = NUM_LOCK_PARTITIONS; --i >= 0; ) {
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 186 + i).lock);
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  return data;
}

/** Accumulate data about one possibly-blocked proc for GetBlockerStatusData */
export function GetSingleProcBlockerStatusData(blocked_proc: PGPROC, data: BlockedProcsData): void {
  const theLock: LOCK = blocked_proc.waitLock;
  let bproc: BlockedProcData = null;
  let waitQueue: dclist_head = null;
  let queue_size: number = 0;
  // Nothing to do if this proc is not blocked
  if (theLock === null) {
    return;
  }
  // Set up a procs[] element
  bproc = BlockedProcData.at(data.procs, data.nprocs++);
  bproc.pid = blocked_proc.pid;
  bproc.first_lock = data.nlocks;
  bproc.first_waiter = data.npids;
  const proclock_iter = new dlist_iter();
  // We may ignore the proc's fast-path arrays, since nothing in those could
  // be related to a contended lock.
  // Collect all PROCLOCKs associated with theLock
  for (proclock_iter.end = theLock.procLocks, proclock_iter.cur = proclock_iter.end.next ? proclock_iter.end.next : proclock_iter.end; !samePtr(proclock_iter.cur, proclock_iter.end); proclock_iter.cur = proclock_iter.cur.next) {
    const proclock: PROCLOCK = containerOf(proclock_iter.cur, PROCLOCK, 32);
    const proc: PGPROC = proclock.myProc;
    const lock: LOCK = proclock.myLock;
    let instance: LockInstanceData = null;
    if (data.nlocks >= data.maxlocks) {
      data.maxlocks += MaxBackends;
      data.locks = reallocOf(data.locks, LockInstanceData, LockInstanceData.$size * data.maxlocks);
    }
    instance = LockInstanceData.at(data.locks, data.nlocks);
    memcpy(instance.locktag, lock, LOCKTAG.$size);
    instance.holdMask = proclock.holdMask;
    if (samePtr(proc.waitLock, lock)) {
      instance.waitLockMode = proc.waitLockMode;
    } else {
      instance.waitLockMode = NoLock;
    }
    instance.vxid.procNumber = proc.$m.getI32(proc.$o + 52 /* vxid.procNumber */);
    instance.vxid.localTransactionId = proc.$m.getU32(proc.$o + 56 /* vxid.lxid */);
    instance.pid = proc.pid;
    instance.leaderPid = proclock.groupLeader.pid;
    instance.fastpath = false;
    data.nlocks++;
  }
  // Enlarge waiter_pids[] if it's too small to hold all wait queue PIDs
  waitQueue = theLock.waitProcs;
  queue_size = dclist_count(waitQueue) | 0;
  if (queue_size > data.maxpids - data.npids) {
    data.maxpids = data.maxpids + MaxBackends > data.npids + queue_size ? data.maxpids + MaxBackends : data.npids + queue_size;
    data.waiter_pids = reallocArr(data.waiter_pids, "i32", 4 * data.maxpids);
  }
  const proc_iter = new dlist_iter();
  // Collect PIDs from the lock's wait queue, stopping at blocked_proc
  for (proc_iter.end = waitQueue, proc_iter.cur = proc_iter.end.next ? proc_iter.end.next : proc_iter.end; !samePtr(proc_iter.cur, proc_iter.end); proc_iter.cur = proc_iter.cur.next) {
    const queued_proc: PGPROC = containerOf(proc_iter.cur, PGPROC, 432);
    if (samePtr(queued_proc, blocked_proc)) {
      break;
    }
    data.waiter_pids[data.npids++] = queued_proc.pid;
  }
  bproc.num_locks = data.nlocks - bproc.first_lock;
  bproc.num_waiters = data.npids - bproc.first_waiter;
}

/**
 * Returns a list of currently held AccessExclusiveLocks, for use by
 * LogStandbySnapshot().  The result is a palloc'd array,
 * with the number of elements returned into *nlocks.
 *
 * XXX This currently takes a lock on all partitions of the lock table,
 * but it's possible to do better.  By reference counting locks and storing
 * the value in the ProcArray entry for each backend we could tell if any
 * locks need recording without having to acquire the partition locks and
 * scan the lock table.  Whether that's worth the additional overhead
 * is pretty dubious though.
 */
export function GetRunningTransactionLocks(nlocks: Arr<number>): xl_standby_lock {
  let accessExclusiveLocks: xl_standby_lock = null;
  let proclock: PROCLOCK = null;
  let i: number = 0;
  let index: number = 0;
  let els: number = 0;
  // Acquire lock on the entire shared lock data structure.
  //
  // Must grab LWLocks in partition-number order to avoid LWLock deadlock.
  for (i = 0; i < NUM_LOCK_PARTITIONS; i++) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 186 + i).lock, LW_SHARED);
  }
  // Now we can safely count the number of proclocks
  els = Number(BigInt.asIntN(32, hash_get_num_entries(LockMethodProcLockHash)));
  // Allocating enough space for all locks in the lock table is overkill,
  // but it's more convenient and faster than having to enlarge the array.
  accessExclusiveLocks = xl_standby_lock.palloc(els * xl_standby_lock.$size);
  const seqstat = new HASH_SEQ_STATUS();
  // Now scan the tables to copy the data
  hash_seq_init(seqstat, LockMethodProcLockHash);
  // If lock is a currently granted AccessExclusiveLock then it will have
  // just one proclock holder, so locks are never accessed twice in this
  // particular case. Don't copy this code for use elsewhere because in the
  // general case this will give you duplicate locks when looking at
  // non-exclusive lock types.
  index = 0;
  while (proclock = PROCLOCK.of(hash_seq_search(seqstat))) {
    // make sure this definition matches the one used in LockAcquire
    if ((proclock.holdMask & 256) !== 0 && proclock.myLock.locktag_type === LOCKTAG_RELATION) {
      const proc: PGPROC = proclock.myProc;
      const lock: LOCK = proclock.myLock;
      const xid: TransactionId = proc.xid;
      // Don't record locks for transactions if we know they have
      // already issued their WAL record for commit but not yet released
      // lock. It is still possible that we see locks held by already
      // complete transactions, if they haven't yet zeroed their xids.
      if (xid === 0) {
        continue;
      }
      xl_standby_lock.at(accessExclusiveLocks, index).xid = xid;
      xl_standby_lock.at(accessExclusiveLocks, index).dbOid = lock.$m.getU32(lock.$o /* tag.locktag_field1 */);
      xl_standby_lock.at(accessExclusiveLocks, index).relOid = lock.$m.getU32(lock.$o + 4 /* tag.locktag_field2 */);
      index++;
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
  nlocks[0] = index;
  return accessExclusiveLocks;
}

/** Provide the textual name of any lock mode */
export function GetLockmodeName(lockmethodid: LOCKMETHODID, mode: LOCKMODE): Ptr {
  return LockMethods[lockmethodid].lockModeNames[mode];
}

// LOCK_DEBUG

// LOCK 2PC resource manager's routines

/**
 * Re-acquire a lock belonging to a transaction that was prepared.
 *
 * Because this function is run at db startup, re-acquiring the locks should
 * never conflict with running transactions because there are none.  We
 * assume that the lock state represented by the stored 2PC files is legal.
 *
 * When switching from Hot Standby mode to normal operation, the locks will
 * be already held by the startup process. The locks are acquired for the new
 * procs without checking for conflicts, so we don't get a conflict between the
 * startup process and the dummy procs, even though we will momentarily have
 * a situation where two procs are holding the same AccessExclusiveLock,
 * which isn't normally possible because the conflict. If we're in standby
 * mode, but a recovery snapshot hasn't been established yet, it's possible
 * that some but not all of the locks are already held by the startup process.
 *
 * This approach is simple, but also a bit dangerous, because if there isn't
 * enough shared memory to acquire the locks, an error will be thrown, which
 * is promoted to FATAL and recovery will abort, bringing down postmaster.
 * A safer approach would be to transfer the locks like we do in
 * AtPrepare_Locks, but then again, in hot standby mode it's possible for
 * read-only backends to use up all the shared lock memory anyway, so that
 * replaying the WAL record that needs to acquire a lock will throw an error
 * and PANIC anyway.
 */
export function lock_twophase_recover(fxid: FullTransactionId, info: number, recdata: any, len: number): void {
  const rec: TwoPhaseLockRecord = TwoPhaseLockRecord.of(recdata);
  const proc: PGPROC = TwoPhaseGetDummyProc(setPlain(FullTransactionId.alloc(), fxid, 8), false);
  let locktag: LOCKTAG = null;
  let lockmode: LOCKMODE = 0;
  let lockmethodid: LOCKMETHODID = 0;
  let lock: LOCK = null;
  let proclock: PROCLOCK = null;
  const found = [false];
  let hashcode: number = 0;
  let proclock_hashcode: number = 0;
  let partition: number = 0;
  let partitionLock: LWLock = null;
  let lockMethodTable: LockMethodData = null;
  locktag = rec;
  lockmode = rec.lockmode;
  lockmethodid = locktag.locktag_lockmethodid;
  if (lockmethodid <= 0 || lockmethodid >= 3) {
    throw elog(21, $c, 4396, 'lock_twophase_recover')("unrecognized lock method: %d", lockmethodid);
  }
  lockMethodTable = LockMethods[lockmethodid];
  hashcode = LockTagHashCode(locktag);
  partition = hashcode % 16 | 0;
  partitionLock = LWLockPadded.at(MainLWLockArray, (186 + hashcode % 16) >>> 0).lock;
  LWLockAcquire(partitionLock, LW_EXCLUSIVE);
  // Find or create a lock with this tag.
  lock = LOCK.of(hash_search_with_hash_value(LockMethodLockHash, locktag, hashcode, HASH_ENTER_NULL, found));
  if (lock === null) {
    LWLockRelease(partitionLock);
    throw ereport(21, $c, 4416, 'lock_twophase_recover')(errcode(8389), errmsg("out of shared memory"), errhint("You might need to increase \"%s\".", "max_locks_per_transaction"));
  }
  // if it's a new lock object, initialize it
  if (!found[0]) {
    lock.grantMask = 0;
    lock.waitMask = 0;
    dlist_init(lock.procLocks);
    dclist_init(lock.waitProcs);
    lock.nRequested = 0;
    lock.nGranted = 0;
    fillAs(lock.requested, "i32", 0, 40);
    fillAs(lock.granted, "i32", 0, 40);
  } else {
  }
  const proclocktag = PROCLOCKTAG.alloc();
  // Create the hash key for the proclock table.
  proclocktag.myLock = lock;
  proclocktag.myProc = proc;
  proclock_hashcode = ProcLockHashCode(proclocktag, hashcode);
  // Find or create a proclock entry with this tag
  proclock = PROCLOCK.of(hash_search_with_hash_value(LockMethodProcLockHash, proclocktag, proclock_hashcode, HASH_ENTER_NULL, found));
  if (proclock === null) {
    // Oops, not enough shmem for the proclock
    if (lock.nRequested === 0) {
      // There are no other requestors of this lock, so garbage-collect
      // the lock object.  We *must* do this to avoid a permanent leak
      // of shared memory, because there won't be anything to cause
      // anyone to release the lock object later.
      if (hash_search_with_hash_value(LockMethodLockHash, lock, hashcode, HASH_REMOVE, null) === null) {
        throw elog(24, $c, 4478, 'lock_twophase_recover')("lock table corrupted");
      }
    }
    LWLockRelease(partitionLock);
    throw ereport(21, $c, 4481, 'lock_twophase_recover')(errcode(8389), errmsg("out of shared memory"), errhint("You might need to increase \"%s\".", "max_locks_per_transaction"));
  }
  // If new, initialize the new entry
  if (!found[0]) {
    proclock.groupLeader = proc;
    proclock.holdMask = 0;
    proclock.releaseMask = 0;
    // Add proclock to appropriate lists
    dlist_push_tail(lock.procLocks, proclock.lockLink);
    dlist_push_tail(proc.myProcLocks$at(partition), proclock.procLink);
  } else {
  }
  // lock->nRequested and lock->requested[] count the total number of
  // requests, whether granted or waiting, so increment those immediately.
  lock.nRequested++;
  lock.requested$put(lockmode, lock.requested$at(lockmode) + 1);
  // We shouldn't already hold the desired lock.
  if (proclock.holdMask & 1 << lockmode) {
    throw elog(21, $c, 4520, 'lock_twophase_recover')("lock %s on object %u/%u/%u is already held", lockMethodTable.lockModeNames[lockmode], lock.$m.getU32(lock.$o /* tag.locktag_field1 */), lock.$m.getU32(lock.$o + 4 /* tag.locktag_field2 */), lock.$m.getU32(lock.$o + 8 /* tag.locktag_field3 */));
  }
  // We ignore any possible conflicts and just grant ourselves the lock. Not
  // only because we don't bother, but also to avoid deadlocks when
  // switching from standby to normal mode. See function comment.
  GrantLock(lock, proclock, lockmode);
  // Bump strong lock count, to make sure any fast-path lock requests won't
  // be granted without consulting the primary lock table.
  if (lock.locktag_lockmethodid === 1 && lock.locktag_type === LOCKTAG_RELATION && lock.locktag_field1 !== 0 && lockmode > 4) {
    const fasthashcode: number = hashcode % 1024;
    spinOn(FastPathStrongRelationLocks.$m, FastPathStrongRelationLocks.$o);
    FastPathStrongRelationLocks.count$put(fasthashcode, (FastPathStrongRelationLocks.count$at(fasthashcode) + 1) >>> 0);
    spinOff(FastPathStrongRelationLocks.$m, FastPathStrongRelationLocks.$o);
  }
  LWLockRelease(partitionLock);
}

/**
 * Re-acquire a lock belonging to a transaction that was prepared, when
 * starting up into hot standby mode.
 */
export function lock_twophase_standby_recover(fxid: FullTransactionId, info: number, recdata: any, len: number): void {
  const rec: TwoPhaseLockRecord = TwoPhaseLockRecord.of(recdata);
  let locktag: LOCKTAG = null;
  let lockmode: LOCKMODE = 0;
  let lockmethodid: LOCKMETHODID = 0;
  locktag = rec;
  lockmode = rec.lockmode;
  lockmethodid = locktag.locktag_lockmethodid;
  if (lockmethodid <= 0 || lockmethodid >= 3) {
    throw elog(21, $c, 4567, 'lock_twophase_standby_recover')("unrecognized lock method: %d", lockmethodid);
  }
  if (lockmode === AccessExclusiveLock && locktag.locktag_type === LOCKTAG_RELATION) {
    StandbyAcquireAccessExclusiveLock(Number(BigInt.asUintN(32, fxid.value)), locktag.locktag_field1, locktag.locktag_field2);
    // dboid
    // reloid
  }
}

/**
 * 2PC processing routine for COMMIT PREPARED case.
 *
 * Find and release the lock indicated by the 2PC record.
 */
export function lock_twophase_postcommit(fxid: FullTransactionId, info: number, recdata: any, len: number): void {
  const rec: TwoPhaseLockRecord = TwoPhaseLockRecord.of(recdata);
  const proc: PGPROC = TwoPhaseGetDummyProc(setPlain(FullTransactionId.alloc(), fxid, 8), true);
  let locktag: LOCKTAG = null;
  let lockmethodid: LOCKMETHODID = 0;
  let lockMethodTable: LockMethodData = null;
  locktag = rec;
  lockmethodid = locktag.locktag_lockmethodid;
  if (lockmethodid <= 0 || lockmethodid >= 3) {
    throw elog(21, $c, 4599, 'lock_twophase_postcommit')("unrecognized lock method: %d", lockmethodid);
  }
  lockMethodTable = LockMethods[lockmethodid];
  LockRefindAndRelease(lockMethodTable, proc, locktag, rec.lockmode, true);
}

/**
 * 2PC processing routine for ROLLBACK PREPARED case.
 *
 * This is actually just the same as the COMMIT case.
 */
export function lock_twophase_postabort(fxid: FullTransactionId, info: number, recdata: any, len: number): void {
  lock_twophase_postcommit(setPlain(FullTransactionId.alloc(), fxid, 8), info, recdata, len);
}

/**
 *   VirtualXactLockTableInsert
 *
 *   Take vxid lock via the fast-path.  There can't be any pre-existing
 *   lockers, as we haven't advertised this vxid via the ProcArray yet.
 *
 *   Since MyProc->fpLocalTransactionId will normally contain the same data
 *   as MyProc->vxid.lxid, you might wonder if we really need both.  The
 *   difference is that MyProc->vxid.lxid is set and cleared unlocked, and
 *   examined by procarray.c, while fpLocalTransactionId is protected by
 *   fpInfoLock and is used only by the locking subsystem.  Doing it this
 *   way makes it easier to verify that there are no funny race conditions.
 *
 *   We don't bother recording this lock in the local lock table, since it's
 *   only ever released at the end of a transaction.  Instead,
 *   LockReleaseAll() calls VirtualXactLockTableCleanup().
 */
export function VirtualXactLockTableInsert(vxid: VirtualTransactionId): void {
  LWLockAcquire(MyProc.fpInfoLock, LW_EXCLUSIVE);
  MyProc.fpVXIDLock = true;
  MyProc.fpLocalTransactionId = vxid.localTransactionId;
  LWLockRelease(MyProc.fpInfoLock);
}

/**
 *   VirtualXactLockTableCleanup
 *
 *   Check whether a VXID lock has been materialized; if so, release it,
 *   unblocking waiters.
 */
export function VirtualXactLockTableCleanup(): void {
  let fastpath: boolean = false;
  let lxid: LocalTransactionId = 0;
  // Clean up shared memory state.
  LWLockAcquire(MyProc.fpInfoLock, LW_EXCLUSIVE);
  fastpath = MyProc.fpVXIDLock;
  lxid = MyProc.fpLocalTransactionId;
  MyProc.fpVXIDLock = false;
  MyProc.fpLocalTransactionId = InvalidLocalTransactionId;
  LWLockRelease(MyProc.fpInfoLock);
  // If fpVXIDLock has been cleared without touching fpLocalTransactionId,
  // that means someone transferred the lock to the main lock table.
  if (!fastpath && lxid !== 0) {
    const vxid = VirtualTransactionId.alloc();
    vxid.procNumber = MyProcNumber;
    vxid.localTransactionId = lxid;
    const locktag = LOCKTAG.alloc();
    locktag.locktag_field1 = vxid.procNumber >>> 0, locktag.locktag_field2 = vxid.localTransactionId, locktag.locktag_field3 = 0, locktag.locktag_field4 = 0, locktag.locktag_type = LOCKTAG_VIRTUALTRANSACTION, locktag.locktag_lockmethodid = 1;
    LockRefindAndRelease(LockMethods[DEFAULT_LOCKMETHOD], MyProc, locktag, ExclusiveLock, false);
  }
}

/**
 *   XactLockForVirtualXact
 *
 * If TransactionIdIsValid(xid), this is essentially XactLockTableWait(xid,
 * NULL, NULL, XLTW_None) or ConditionalXactLockTableWait(xid).  Unlike those
 * functions, it assumes "xid" is never a subtransaction and that "xid" is
 * prepared, committed, or aborted.
 *
 * If !TransactionIdIsValid(xid), this locks every prepared XID having been
 * known as "vxid" before its PREPARE TRANSACTION.
 */
export function XactLockForVirtualXact(vxid: VirtualTransactionId, xid: TransactionId, wait: boolean): boolean {
  const more = [false];
  // There is no point to wait for 2PCs if you have no 2PCs.
  if (max_prepared_xacts === 0) {
    return true;
  }
  do {
    let lar: LockAcquireResult = 0;
    // Clear state from previous iterations.
    if (more[0]) {
      xid = InvalidTransactionId;
      more[0] = false;
    }
    // If we have no xid, try to find one.
    if (xid === 0) {
      xid = TwoPhaseGetXidByVirtualXID(setPlain(VirtualTransactionId.alloc(), vxid, 8), more);
    }
    if (xid === 0) {
      return true;
    }
    const tag = LOCKTAG.alloc();
    // Check or wait for XID completion.
    tag.locktag_field1 = xid, tag.locktag_field2 = 0, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_TRANSACTION, tag.locktag_lockmethodid = 1;
    lar = LockAcquire(tag, ShareLock, false, !wait);
    if (lar === LOCKACQUIRE_NOT_AVAIL) {
      return false;
    }
    LockRelease(tag, ShareLock, false);
  } while (more[0]);
  return true;
}

/**
 *   VirtualXactLock
 *
 * If wait = true, wait as long as the given VXID or any XID acquired by the
 * same transaction is still running.  Then, return true.
 *
 * If wait = false, just check whether that VXID or one of those XIDs is still
 * running, and return true or false.
 */
export function VirtualXactLock(vxid: VirtualTransactionId, wait: boolean): boolean {
  let proc: PGPROC = null;
  let xid: TransactionId = InvalidTransactionId;
  if (vxid.procNumber === -1) {
    // no vxid lock; localTransactionId is a normal, locked XID
    return XactLockForVirtualXact(setPlain(VirtualTransactionId.alloc(), vxid, 8), vxid.localTransactionId, wait);
  }
  const tag = LOCKTAG.alloc();
  tag.locktag_field1 = vxid.procNumber >>> 0, tag.locktag_field2 = vxid.localTransactionId, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_VIRTUALTRANSACTION, tag.locktag_lockmethodid = 1;
  // If a lock table entry must be made, this is the PGPROC on whose behalf
  // it must be done.  Note that the transaction might end or the PGPROC
  // might be reassigned to a new backend before we get around to examining
  // it, but it doesn't matter.  If we find upon examination that the
  // relevant lxid is no longer running here, that's enough to prove that
  // it's no longer running anywhere.
  proc = ProcNumberGetProc(vxid.procNumber);
  if (proc === null) {
    return XactLockForVirtualXact(setPlain(VirtualTransactionId.alloc(), vxid, 8), InvalidTransactionId, wait);
  }
  // We must acquire this lock before checking the procNumber and lxid
  // against the ones we're waiting for.  The target backend will only set
  // or clear lxid while holding this lock.
  LWLockAcquire(proc.fpInfoLock, LW_EXCLUSIVE);
  if (proc.$m.getI32(proc.$o + 52 /* vxid.procNumber */) !== vxid.procNumber || proc.fpLocalTransactionId !== vxid.localTransactionId) {
    // VXID ended
    LWLockRelease(proc.fpInfoLock);
    return XactLockForVirtualXact(setPlain(VirtualTransactionId.alloc(), vxid, 8), InvalidTransactionId, wait);
  }
  // If we aren't asked to wait, there's no need to set up a lock table
  // entry.  The transaction is still in progress, so just return false.
  if (!wait) {
    LWLockRelease(proc.fpInfoLock);
    return false;
  }
  // OK, we're going to need to sleep on the VXID.  But first, we must set
  // up the primary lock table entry, if needed (ie, convert the proc's
  // fast-path lock on its VXID to a regular lock).
  if (proc.fpVXIDLock) {
    let proclock: PROCLOCK = null;
    let hashcode: number = 0;
    let partitionLock: LWLock = null;
    hashcode = LockTagHashCode(tag);
    partitionLock = LWLockPadded.at(MainLWLockArray, (186 + hashcode % 16) >>> 0).lock;
    LWLockAcquire(partitionLock, LW_EXCLUSIVE);
    proclock = SetupLockInTable(LockMethods[DEFAULT_LOCKMETHOD], proc, tag, hashcode, ExclusiveLock);
    if (proclock === null) {
      LWLockRelease(partitionLock);
      LWLockRelease(proc.fpInfoLock);
      throw ereport(21, $c, 4831, 'VirtualXactLock')(errcode(8389), errmsg("out of shared memory"), errhint("You might need to increase \"%s\".", "max_locks_per_transaction"));
    }
    GrantLock(proclock.myLock, proclock, ExclusiveLock);
    LWLockRelease(partitionLock);
    proc.fpVXIDLock = false;
  }
  // If the proc has an XID now, we'll avoid a TwoPhaseGetXidByVirtualXID()
  // search.  The proc might have assigned this XID but not yet locked it,
  // in which case the proc will lock this XID before releasing the VXID.
  // The fpInfoLock critical section excludes VirtualXactLockTableCleanup(),
  // so we won't save an XID of a different VXID.  It doesn't matter whether
  // we save this before or after setting up the primary lock table entry.
  xid = proc.xid;
  // Done with proc->fpLockBits
  LWLockRelease(proc.fpInfoLock);
  // Time to wait.
  LockAcquire(tag, ShareLock, false, false);
  LockRelease(tag, ShareLock, false);
  return XactLockForVirtualXact(setPlain(VirtualTransactionId.alloc(), vxid, 8), xid, wait);
}

/**
 * LockWaiterCount
 *
 * Find the number of lock requester on this locktag
 */
export function LockWaiterCount(locktag: LOCKTAG): number {
  const lockmethodid: LOCKMETHODID = locktag.locktag_lockmethodid;
  let lock: LOCK = null;
  const found = [false];
  let hashcode: number = 0;
  let partitionLock: LWLock = null;
  let waiters: number = 0;
  if (lockmethodid <= 0 || lockmethodid >= 3) {
    throw elog(21, $c, 4879, 'LockWaiterCount')("unrecognized lock method: %d", lockmethodid);
  }
  hashcode = LockTagHashCode(locktag);
  partitionLock = LWLockPadded.at(MainLWLockArray, (186 + hashcode % 16) >>> 0).lock;
  LWLockAcquire(partitionLock, LW_EXCLUSIVE);
  lock = LOCK.of(hash_search_with_hash_value(LockMethodLockHash, locktag, hashcode, HASH_FIND, found));
  if (found[0]) {
    waiters = lock.nRequested;
  }
  LWLockRelease(partitionLock);
  return waiters;
}

import { dclist_head, dclist_head$V, dlist_head, dlist_head$V, dlist_node, dlist_node$V } from '../lib/ilist.ts';
import { LOCKTAG } from './locktag.ts';
import { PGPROC } from './proc.ts';
import { Arr, Layout, Mem, Ptr, Struct, View, allocator, arrIn, asView, bare, elemAt, getPtr, memset, reserve, reserved, setArr, setPtr } from '../../runtime/c.ts';
import type { LocalTransactionId } from '../c.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';
import type { PgStat_Counter } from '../pgstat.ts';
import type { LOCKMASK, LOCKMODE } from './lockdefs.ts';
import type { ProcNumber } from './procnumber.ts';
import type { ResourceOwnerData } from '../utils/resowner.ts';

export const InvalidLocalTransactionId = 0;
export const MAX_LOCKMODES = 10;

/** Result codes for LockAcquire() */

export const LOCKACQUIRE_NOT_AVAIL: number = 0;
export const LOCKACQUIRE_OK: number = 1;
export const LOCKACQUIRE_ALREADY_HELD: number = 2;
export const LOCKACQUIRE_ALREADY_CLEAR: number = 3;

/** Deadlock states identified by DeadLockCheck() */

export const DS_NOT_YET_CHECKED: number = 0;
export const DS_NO_DEADLOCK: number = 1;
export const DS_SOFT_DEADLOCK: number = 2;
export const DS_HARD_DEADLOCK: number = 3;
export const DS_BLOCKED_BY_AUTOVACUUM: number = 4;
export type LockAcquireResult = number;
export type DeadLockState = number;

/**
 * Top-level transactions are identified by VirtualTransactionIDs comprising
 * PGPROC fields procNumber and lxid.  For recovered prepared transactions, the
 * LocalTransactionId is an ordinary XID; LOCKTAG_VIRTUALTRANSACTION never
 * refers to that kind.  These are guaranteed unique over the short term, but
 * will be reused after a database restart or XID wraparound; hence they
 * should never be stored on disk.
 *
 * Note that struct VirtualTransactionId can not be assumed to be atomically
 * assignable as a whole.  However, type LocalTransactionId is assumed to
 * be atomically assignable, and the proc number doesn't change often enough
 * to be a problem, so we can fetch or assign the two fields separately.
 * We deliberately refrain from using the struct within PGPROC, to prevent
 * coding errors from trying to use struct assignment with it; instead use
 * GET_VXID_FROM_PGPROC().
 */
export class VirtualTransactionId extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** proc number of the PGPROC */
  get procNumber(): ProcNumber { return this.$m.getI32(this.$o); }
  set procNumber(v: ProcNumber) { this.$m.setI32(this.$o, v); }
  /** lxid from PGPROC */
  get localTransactionId(): LocalTransactionId { return this.$m.getU32(this.$o + 4); }
  set localTransactionId(v: LocalTransactionId) { this.$m.setU32(this.$o + 4, v); }
  static of(p: any): VirtualTransactionId { return p === null || p.constructor === VirtualTransactionId ? p : p.$m !== undefined ? new VirtualTransactionId(p.$m, p.$o) : asView(VirtualTransactionId, p); }
  static at(p: Ptr, i: number): VirtualTransactionId { return new VirtualTransactionId(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): VirtualTransactionId { return new VirtualTransactionId(p.$m, p.$o + n); }
  static alloc(n: number = 8): VirtualTransactionId { const o = reserve(n); return new VirtualTransactionId(reserved, o); }
  static palloc(n: number = 8): VirtualTransactionId { const o = allocator.take(allocator.current(), n); return new VirtualTransactionId(reserved, o); }
  static $size = 8;
}

/**
 * This data structure defines the locking semantics associated with a
 * "lock method".  The semantics specify the meaning of each lock mode
 * (by defining which lock modes it conflicts with).
 * All of this data is constant and is kept in const tables.
 *
 * numLockModes -- number of lock modes (READ,WRITE,etc) that
 *   are defined in this lock method.  Must be less than MAX_LOCKMODES.
 *
 * conflictTab -- this is an array of bitmasks showing lock
 *   mode conflicts.  conflictTab[i] is a mask with the j-th bit
 *   turned on if lock modes i and j conflict.  Lock modes are
 *   numbered 1..numLockModes; conflictTab[0] is unused.
 *
 * lockModeNames -- ID strings for debug printouts.
 *
 * trace_flag -- pointer to GUC trace flag for this lock method.  (The
 * GUC variable is not constant, but we use "const" here to denote that
 * it can't be changed through this reference.)
 */
export class LockMethodData extends Struct {
  numLockModes: number = 0;
  conflictTab: Arr<LOCKMASK> = null;
  lockModeNames: Arr<Ptr> = null;
  trace_flag: Arr<boolean> = null;
  $copy(s: any): void { this.numLockModes = s.numLockModes; this.conflictTab = s.conflictTab; this.lockModeNames = s.lockModeNames; this.trace_flag = s.trace_flag; }
  $clear(): void { this.numLockModes = 0; this.conflictTab = null; this.lockModeNames = null; this.trace_flag = null; }
  static at(p: LockMethodData, i: number): LockMethodData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["numLockModes", 0, "i32", 0], ["conflictTab", 8, "ptr", 0], ["lockModeNames", 16, "ptr", 0], ["trace_flag", 24, "ptr", 0]];
}

/**
 * Per-locked-object lock information:
 *
 * tag -- uniquely identifies the object being locked
 * grantMask -- bitmask for all lock types currently granted on this object.
 * waitMask -- bitmask for all lock types currently awaited on this object.
 * procLocks -- list of PROCLOCK objects for this lock.
 * waitProcs -- queue of processes waiting for this lock.
 * requested -- count of each lock type currently requested on the lock
 *   (includes requests already granted!!).
 * nRequested -- total requested locks of all types.
 * granted -- count of each lock type currently granted on the lock.
 * nGranted -- total granted locks of all types.
 *
 * Note: these counts count 1 for each backend.  Internally to a backend,
 * there may be multiple grabs on a particular lock, but this is not reflected
 * into shared memory.
 */
export class LOCK extends bare(LOCKTAG) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** bitmask for lock types already granted */
  get grantMask(): LOCKMASK { return this.$m.getI32(this.$o + 16); }
  set grantMask(v: LOCKMASK) { this.$m.setI32(this.$o + 16, v); }
  /** bitmask for lock types awaited */
  get waitMask(): LOCKMASK { return this.$m.getI32(this.$o + 20); }
  set waitMask(v: LOCKMASK) { this.$m.setI32(this.$o + 20, v); }
  /** list of PROCLOCK objects assoc. with lock */
  get procLocks(): dlist_head { return new dlist_head$V(this.$m, this.$o + 24) as any as dlist_head; }
  set procLocks(v: dlist_head) { this.procLocks.$set(v); }
  /** list of PGPROC objects waiting on lock */
  get waitProcs(): dclist_head { return new dclist_head$V(this.$m, this.$o + 40) as any as dclist_head; }
  set waitProcs(v: dclist_head) { this.waitProcs.$set(v); }
  /** counts of requested locks */
  requested$at(i: number): number { return this.$m.getI32(this.$o + 64 + i * 4); }
  requested$put(i: number, v: number): number { this.$m.setI32(this.$o + 64 + i * 4, v); return v; }
  get requested(): Arr<number> { return arrIn(this.$m, this.$o + 64, "i32", 10) as any; }
  set requested(v: Arr<number>) { setArr(this.requested, v, 10); }
  /** total of requested[] array */
  get nRequested(): number { return this.$m.getI32(this.$o + 104); }
  set nRequested(v: number) { this.$m.setI32(this.$o + 104, v); }
  /** counts of granted locks */
  granted$at(i: number): number { return this.$m.getI32(this.$o + 108 + i * 4); }
  granted$put(i: number, v: number): number { this.$m.setI32(this.$o + 108 + i * 4, v); return v; }
  get granted(): Arr<number> { return arrIn(this.$m, this.$o + 108, "i32", 10) as any; }
  set granted(v: Arr<number>) { setArr(this.granted, v, 10); }
  /** total of granted[] array */
  get nGranted(): number { return this.$m.getI32(this.$o + 148); }
  set nGranted(v: number) { this.$m.setI32(this.$o + 148, v); }
  static of(p: any): LOCK { return p === null || p.constructor === LOCK ? p : p.$m !== undefined ? new LOCK(p.$m, p.$o) : asView(LOCK, p); }
  static at(p: Ptr, i: number): LOCK { return new LOCK(p.$m, p.$o + i * 152); }
  static from(p: Ptr, n: number): LOCK { return new LOCK(p.$m, p.$o + n); }
  static alloc(n: number = 152): LOCK { const o = reserve(n); return new LOCK(reserved, o); }
  static palloc(n: number = 152): LOCK { const o = allocator.take(allocator.current(), n); return new LOCK(reserved, o); }
  static $size = 152;
}

/**
 * We may have several different backends holding or awaiting locks
 * on the same lockable object.  We need to store some per-holder/waiter
 * information for each such holder (or would-be holder).  This is kept in
 * a PROCLOCK struct.
 *
 * PROCLOCKTAG is the key information needed to look up a PROCLOCK item in the
 * proclock hashtable.  A PROCLOCKTAG value uniquely identifies the combination
 * of a lockable object and a holder/waiter for that object.  (We can use
 * pointers here because the PROCLOCKTAG need only be unique for the lifespan
 * of the PROCLOCK, and it will never outlive the lock or the proc.)
 *
 * Internally to a backend, it is possible for the same lock to be held
 * for different purposes: the backend tracks transaction locks separately
 * from session locks.  However, this is not reflected in the shared-memory
 * state: we only track which backend(s) hold the lock.  This is OK since a
 * backend can never block itself.
 *
 * The holdMask field shows the already-granted locks represented by this
 * proclock.  Note that there will be a proclock object, possibly with
 * zero holdMask, for any lock that the process is currently waiting on.
 * Otherwise, proclock objects whose holdMasks are zero are recycled
 * as soon as convenient.
 *
 * releaseMask is workspace for LockReleaseAll(): it shows the locks due
 * to be released during the current call.  This must only be examined or
 * set by the backend owning the PROCLOCK.
 *
 * Each PROCLOCK object is linked into lists for both the associated LOCK
 * object and the owning PGPROC object.  Note that the PROCLOCK is entered
 * into these lists as soon as it is created, even if no lock has yet been
 * granted.  A PGPROC that is waiting for a lock to be granted will also be
 * linked into the lock's waitProcs queue.
 */
export class PROCLOCKTAG extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** link to per-lockable-object information */
  get myLock(): LOCK { return getPtr(this.$m, this.$o, LOCK) as any; }
  set myLock(v: LOCK) { setPtr(this.$m, this.$o, v); }
  /** link to PGPROC of owning backend */
  get myProc(): PGPROC { return getPtr(this.$m, this.$o + 8, PGPROC) as any; }
  set myProc(v: PGPROC) { setPtr(this.$m, this.$o + 8, v); }
  static of(p: any): PROCLOCKTAG { return p === null || p.constructor === PROCLOCKTAG ? p : p.$m !== undefined ? new PROCLOCKTAG(p.$m, p.$o) : asView(PROCLOCKTAG, p); }
  static at(p: Ptr, i: number): PROCLOCKTAG { return new PROCLOCKTAG(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): PROCLOCKTAG { return new PROCLOCKTAG(p.$m, p.$o + n); }
  static alloc(n: number = 16): PROCLOCKTAG { const o = reserve(n); return new PROCLOCKTAG(reserved, o); }
  static palloc(n: number = 16): PROCLOCKTAG { const o = allocator.take(allocator.current(), n); return new PROCLOCKTAG(reserved, o); }
  static $size = 16;
}

export class PROCLOCK extends bare(PROCLOCKTAG) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** proc's lock group leader, or proc itself */
  get groupLeader(): PGPROC { return getPtr(this.$m, this.$o + 16, PGPROC) as any; }
  set groupLeader(v: PGPROC) { setPtr(this.$m, this.$o + 16, v); }
  /** bitmask for lock types currently held */
  get holdMask(): LOCKMASK { return this.$m.getI32(this.$o + 24); }
  set holdMask(v: LOCKMASK) { this.$m.setI32(this.$o + 24, v); }
  /** bitmask for lock types to be released */
  get releaseMask(): LOCKMASK { return this.$m.getI32(this.$o + 28); }
  set releaseMask(v: LOCKMASK) { this.$m.setI32(this.$o + 28, v); }
  /** list link in LOCK's list of proclocks */
  get lockLink(): dlist_node { return new dlist_node$V(this.$m, this.$o + 32) as any as dlist_node; }
  set lockLink(v: dlist_node) { this.lockLink.$set(v); }
  /** list link in PGPROC's list of proclocks */
  get procLink(): dlist_node { return new dlist_node$V(this.$m, this.$o + 48) as any as dlist_node; }
  set procLink(v: dlist_node) { this.procLink.$set(v); }
  static of(p: any): PROCLOCK { return p === null || p.constructor === PROCLOCK ? p : p.$m !== undefined ? new PROCLOCK(p.$m, p.$o) : asView(PROCLOCK, p); }
  static at(p: Ptr, i: number): PROCLOCK { return new PROCLOCK(p.$m, p.$o + i * 64); }
  static from(p: Ptr, n: number): PROCLOCK { return new PROCLOCK(p.$m, p.$o + n); }
  static alloc(n: number = 64): PROCLOCK { const o = reserve(n); return new PROCLOCK(reserved, o); }
  static palloc(n: number = 64): PROCLOCK { const o = allocator.take(allocator.current(), n); return new PROCLOCK(reserved, o); }
  static $size = 64;
}

/**
 * Each backend also maintains a local hash table with information about each
 * lock it is currently interested in.  In particular the local table counts
 * the number of times that lock has been acquired.  This allows multiple
 * requests for the same lock to be executed without additional accesses to
 * shared memory.  We also track the number of lock acquisitions per
 * ResourceOwner, so that we can release just those locks belonging to a
 * particular ResourceOwner.
 *
 * When holding a lock taken "normally", the lock and proclock fields always
 * point to the associated objects in shared memory.  However, if we acquired
 * the lock via the fast-path mechanism, the lock and proclock fields are set
 * to NULL, since there probably aren't any such objects in shared memory.
 * (If the lock later gets promoted to normal representation, we may eventually
 * update our locallock's lock/proclock fields after finding the shared
 * objects.)
 *
 * Caution: a locallock object can be left over from a failed lock acquisition
 * attempt.  In this case its lock/proclock fields are untrustworthy, since
 * the shared lock object is neither held nor awaited, and hence is available
 * to be reclaimed.  If nLocks > 0 then these pointers must either be valid or
 * NULL, but when nLocks == 0 they should be considered garbage.
 */
export class LOCALLOCKTAG extends bare(LOCKTAG) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** lock mode for this table entry */
  get mode(): LOCKMODE { return this.$m.getI32(this.$o + 16); }
  set mode(v: LOCKMODE) { this.$m.setI32(this.$o + 16, v); }
  static of(p: any): LOCALLOCKTAG { return p === null || p.constructor === LOCALLOCKTAG ? p : p.$m !== undefined ? new LOCALLOCKTAG(p.$m, p.$o) : asView(LOCALLOCKTAG, p); }
  static at(p: Ptr, i: number): LOCALLOCKTAG { return new LOCALLOCKTAG(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): LOCALLOCKTAG { return new LOCALLOCKTAG(p.$m, p.$o + n); }
  static alloc(n: number = 20): LOCALLOCKTAG { const o = reserve(n); return new LOCALLOCKTAG(reserved, o); }
  static palloc(n: number = 20): LOCALLOCKTAG { const o = allocator.take(allocator.current(), n); return new LOCALLOCKTAG(reserved, o); }
  static $size = 20;
}

export class LOCALLOCKOWNER extends Struct {
  owner: ResourceOwnerData = null;
  /** # of times held by this owner */
  nLocks: PgStat_Counter = 0;
  $copy(s: any): void { this.owner = s.owner; this.nLocks = s.nLocks; }
  $clear(): void { this.owner = null; this.nLocks = 0; }
  static at(p: LOCALLOCKOWNER, i: number): LOCALLOCKOWNER { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["owner", 0, "ptr", 0], ["nLocks", 8, "n64", 0]];
}

export class LOCALLOCK extends Struct {
  /** unique identifier of locallock entry */
  tag: LOCALLOCKTAG = LOCALLOCKTAG.alloc();
  /** copy of LOCKTAG's hash value */
  hashcode: number = 0;
  /** associated LOCK object, if any */
  lock: LOCK = null;
  /** associated PROCLOCK object, if any */
  proclock: PROCLOCK = null;
  /** total number of times lock is held */
  nLocks: PgStat_Counter = 0;
  /** # of relevant ResourceOwners */
  numLockOwners: number = 0;
  /** allocated size of array */
  maxLockOwners: number = 0;
  /** dynamically resizable array */
  lockOwners: LOCALLOCKOWNER = null;
  /** bumped FastPathStrongRelationLocks */
  holdsStrongLockCount: boolean = false;
  /** we read all sinval msgs for lock */
  lockCleared: boolean = false;
  $copy(s: any): void { this.tag.$set(s.tag); this.hashcode = s.hashcode; this.lock = s.lock; this.proclock = s.proclock; this.nLocks = s.nLocks; this.numLockOwners = s.numLockOwners; this.maxLockOwners = s.maxLockOwners; this.lockOwners = s.lockOwners; this.holdsStrongLockCount = s.holdsStrongLockCount; this.lockCleared = s.lockCleared; }
  $clear(): void { memset(this.tag, 0, LOCALLOCKTAG.$size); this.hashcode = 0; this.lock = null; this.proclock = null; this.nLocks = 0; this.numLockOwners = 0; this.maxLockOwners = 0; this.lockOwners = null; this.holdsStrongLockCount = false; this.lockCleared = false; }
  static at(p: LOCALLOCK, i: number): LOCALLOCK { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["tag", 0, "mem", 0, () => LOCALLOCKTAG], ["hashcode", 20, "u32", 0], ["lock", 24, "ptr", 0], ["proclock", 32, "ptr", 0], ["nLocks", 40, "n64", 0], ["numLockOwners", 48, "i32", 0], ["maxLockOwners", 52, "i32", 0], ["lockOwners", 56, "ptr", 0], ["holdsStrongLockCount", 64, "bool", 0], ["lockCleared", 65, "bool", 0]];
}

export class LockInstanceData extends Struct {
  /** tag for locked object */
  locktag: LOCKTAG = LOCKTAG.alloc();
  /** locks held by this PGPROC */
  holdMask: LOCKMASK = 0;
  /** lock awaited by this PGPROC, if any */
  waitLockMode: LOCKMODE = 0;
  /** virtual transaction ID of this PGPROC */
  vxid: VirtualTransactionId = VirtualTransactionId.alloc();
  waitStart: TimestampTz = 0n;
  /** pid of this PGPROC */
  pid: number = 0;
  /** pid of group leader; = pid if no group */
  leaderPid: number = 0;
  /** taken via fastpath? */
  fastpath: boolean = false;
  $copy(s: any): void { this.locktag.$set(s.locktag); this.holdMask = s.holdMask; this.waitLockMode = s.waitLockMode; this.vxid.$set(s.vxid); this.waitStart = s.waitStart; this.pid = s.pid; this.leaderPid = s.leaderPid; this.fastpath = s.fastpath; }
  $clear(): void { memset(this.locktag, 0, LOCKTAG.$size); this.holdMask = 0; this.waitLockMode = 0; memset(this.vxid, 0, VirtualTransactionId.$size); this.waitStart = 0n; this.pid = 0; this.leaderPid = 0; this.fastpath = false; }
  static at(p: LockInstanceData, i: number): LockInstanceData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["locktag", 0, "mem", 0, () => LOCKTAG], ["holdMask", 16, "i32", 0], ["waitLockMode", 20, "i32", 0], ["vxid", 24, "mem", 0, () => VirtualTransactionId], ["waitStart", 32, "i64", 0], ["pid", 40, "i32", 0], ["leaderPid", 44, "i32", 0], ["fastpath", 48, "bool", 0]];
}

export class LockData extends Struct {
  /** The length of the array */
  nelements: number = 0;
  /** Array of per-PROCLOCK information */
  locks: LockInstanceData = null;
  $copy(s: any): void { this.nelements = s.nelements; this.locks = s.locks; }
  $clear(): void { this.nelements = 0; this.locks = null; }
  static at(p: LockData, i: number): LockData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["nelements", 0, "i32", 0], ["locks", 8, "ptr", 0]];
}

export class BlockedProcData extends Struct {
  /** pid of a blocked PGPROC */
  pid: number = 0;
  /** index of first relevant LockInstanceData */
  first_lock: number = 0;
  /** number of relevant LockInstanceDatas */
  num_locks: number = 0;
  /** index of first preceding waiter */
  first_waiter: number = 0;
  /** number of preceding waiters */
  num_waiters: number = 0;
  $copy(s: any): void { this.pid = s.pid; this.first_lock = s.first_lock; this.num_locks = s.num_locks; this.first_waiter = s.first_waiter; this.num_waiters = s.num_waiters; }
  $clear(): void { this.pid = 0; this.first_lock = 0; this.num_locks = 0; this.first_waiter = 0; this.num_waiters = 0; }
  static at(p: BlockedProcData, i: number): BlockedProcData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 20;
  static $layout: Layout = [["pid", 0, "i32", 0], ["first_lock", 4, "i32", 0], ["num_locks", 8, "i32", 0], ["first_waiter", 12, "i32", 0], ["num_waiters", 16, "i32", 0]];
}

export class BlockedProcsData extends Struct {
  /** Array of per-blocked-proc information */
  procs: BlockedProcData = null;
  /** Array of per-PROCLOCK information */
  locks: LockInstanceData = null;
  /** Array of PIDs of other blocked PGPROCs */
  waiter_pids: Arr<number> = null;
  /** # of valid entries in procs[] array */
  nprocs: number = 0;
  /** Allocated length of procs[] array */
  maxprocs: number = 0;
  /** # of valid entries in locks[] array */
  nlocks: number = 0;
  /** Allocated length of locks[] array */
  maxlocks: number = 0;
  /** # of valid entries in waiter_pids[] array */
  npids: number = 0;
  /** Allocated length of waiter_pids[] array */
  maxpids: number = 0;
  $copy(s: any): void { this.procs = s.procs; this.locks = s.locks; this.waiter_pids = s.waiter_pids; this.nprocs = s.nprocs; this.maxprocs = s.maxprocs; this.nlocks = s.nlocks; this.maxlocks = s.maxlocks; this.npids = s.npids; this.maxpids = s.maxpids; }
  $clear(): void { this.procs = null; this.locks = null; this.waiter_pids = null; this.nprocs = 0; this.maxprocs = 0; this.nlocks = 0; this.maxlocks = 0; this.npids = 0; this.maxpids = 0; }
  static at(p: BlockedProcsData, i: number): BlockedProcsData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["procs", 0, "ptr", 0], ["locks", 8, "ptr", 0], ["waiter_pids", 16, "ptr", 0], ["nprocs", 24, "i32", 0], ["maxprocs", 28, "i32", 0], ["nlocks", 32, "i32", 0], ["maxlocks", 36, "i32", 0], ["npids", 40, "i32", 0], ["maxpids", 44, "i32", 0]];
}

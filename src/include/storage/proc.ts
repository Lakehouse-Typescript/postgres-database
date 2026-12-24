import { dlist_head, dlist_head$V, dlist_node, dlist_node$V } from '../lib/ilist.ts';
import { pg_atomic_uint32, pg_atomic_uint64 } from '../port/atomics.ts';
import { Latch } from './latch.ts';
import { LOCK, PROCLOCK } from './lock.ts';
import { LWLock } from './lwlock.ts';
import { proclist_node } from './proclist_types.ts';
import { Arr, Mem, Ptr, View, allocator, arrIn, asView, getPtr, reserve, reserved, setArr, setPtr, viewArray } from '../../runtime/c.ts';
import { PGSemaphoreData } from '../../runtime/semaphore.ts';
import type { XidStatus } from '../access/clog.ts';
import type { XLogRecPtr } from '../access/xlogdefs.ts';
import type { LocalTransactionId, TransactionId } from '../c.ts';
import type { BackendType } from '../miscadmin.ts';
import type { Oid } from '../postgres_ext.ts';
import type { LOCKMASK, LOCKMODE } from './lockdefs.ts';
import type { ProcNumber } from './procnumber.ts';
import type { slock_t } from './s_lock.ts';

export const DELAY_CHKPT_START = 1;
export const PGPROC_MAX_CACHED_SUBXIDS = 64;
export const DELAY_CHKPT_IN_COMMIT = 5;
export const DELAY_CHKPT_COMPLETE = 2;
export const NUM_AUXILIARY_PROCS = 38;
export const PROC_IS_AUTOVACUUM = 1;
export const PROC_IN_VACUUM = 2;
export const PROC_IN_SAFE_IC = 4;
export const PROC_VACUUM_FOR_WRAPAROUND = 8;
export const MAX_IO_WORKERS = 32;
export const PROC_IN_LOGICAL_DECODING = 16;
export const PROC_AFFECTS_ALL_HORIZONS = 32;
export const PROC_VACUUM_STATE_MASK = 14;
export const PROC_XMIN_FLAGS = 6;
export const FP_LOCK_SLOTS_PER_GROUP = 16;
export const NUM_SPECIAL_WORKER_PROCS = 2;
export const PROC_WAIT_STATUS_OK: number = 0;
export const PROC_WAIT_STATUS_WAITING: number = 1;
export const PROC_WAIT_STATUS_ERROR: number = 2;
export type ProcWaitStatus = number;

export class XidCacheStatus extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get count(): number { return this.$m.getU8(this.$o); }
  set count(v: number) { this.$m.setU8(this.$o, v); }
  get overflowed(): boolean { return this.$m.getBool(this.$o + 1); }
  set overflowed(v: boolean) { this.$m.setBool(this.$o + 1, v); }
  static of(p: any): XidCacheStatus { return p === null || p.constructor === XidCacheStatus ? p : p.$m !== undefined ? new XidCacheStatus(p.$m, p.$o) : asView(XidCacheStatus, p); }
  static at(p: Ptr, i: number): XidCacheStatus { return new XidCacheStatus(p.$m, p.$o + i * 2); }
  static from(p: Ptr, n: number): XidCacheStatus { return new XidCacheStatus(p.$m, p.$o + n); }
  static alloc(n: number = 2): XidCacheStatus { const o = reserve(n); return new XidCacheStatus(reserved, o); }
  static palloc(n: number = 2): XidCacheStatus { const o = allocator.take(allocator.current(), n); return new XidCacheStatus(reserved, o); }
  static $size = 2;
}

export class XidCache extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  xids$at(i: number): TransactionId { return this.$m.getU32(this.$o + i * 4); }
  xids$put(i: number, v: TransactionId): TransactionId { this.$m.setU32(this.$o + i * 4, v); return v; }
  get xids(): Arr<TransactionId> { return arrIn(this.$m, this.$o, "u32", 64) as any; }
  set xids(v: Arr<TransactionId>) { setArr(this.xids, v, 64); }
  static of(p: any): XidCache { return p === null || p.constructor === XidCache ? p : p.$m !== undefined ? new XidCache(p.$m, p.$o) : asView(XidCache, p); }
  static at(p: Ptr, i: number): XidCache { return new XidCache(p.$m, p.$o + i * 256); }
  static from(p: Ptr, n: number): XidCache { return new XidCache(p.$m, p.$o + n); }
  static alloc(n: number = 256): XidCache { const o = reserve(n); return new XidCache(reserved, o); }
  static palloc(n: number = 256): XidCache { const o = allocator.take(allocator.current(), n); return new XidCache(reserved, o); }
  static $size = 256;
}

/**
 * Each backend has a PGPROC struct in shared memory.  There is also a list of
 * currently-unused PGPROC structs that will be reallocated to new backends.
 *
 * Note: twophase.c also sets up a dummy PGPROC struct for each currently
 * prepared transaction.  These PGPROCs appear in the ProcArray data structure
 * so that the prepared transactions appear to be still running and are
 * correctly shown as holding locks.  A prepared transaction PGPROC can be
 * distinguished from a real one at need by the fact that it has pid == 0.
 * The semaphore and lock-activity fields in a prepared-xact PGPROC are unused,
 * but its myProcLocks[] lists are valid.
 *
 * We allow many fields of this struct to be accessed without locks, such as
 * delayChkptFlags and backendType. However, keep in mind that writing
 * mirrored ones (see below) requires holding ProcArrayLock or XidGenLock in
 * at least shared mode, so that pgxactoff does not change concurrently.
 *
 * Mirrored fields:
 *
 * Some fields in PGPROC (see "mirrored in ..." comment) are mirrored into an
 * element of more densely packed ProcGlobal arrays. These arrays are indexed
 * by PGPROC->pgxactoff. Both copies need to be maintained coherently.
 *
 * NB: The pgxactoff indexed value can *never* be accessed without holding
 * locks.
 *
 * See PROC_HDR for details.
 */
export class PGPROC extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** procglobal list that owns this PGPROC */
  get procgloballist(): dlist_head { return getPtr(this.$m, this.$o, dlist_head$V) as any; }
  set procgloballist(v: dlist_head) { setPtr(this.$m, this.$o, v); }
  get freeProcsLink(): dlist_node { return new dlist_node$V(this.$m, this.$o + 8) as any as dlist_node; }
  set freeProcsLink(v: dlist_node) { this.freeProcsLink.$set(v); }
  /** Backend's process ID; 0 if prepared xact */
  get pid(): number { return this.$m.getI32(this.$o + 24); }
  set pid(v: number) { this.$m.setI32(this.$o + 24, v); }
  /** what kind of process is this? */
  get backendType(): BackendType { return this.$m.getI32(this.$o + 28); }
  set backendType(v: BackendType) { this.$m.setI32(this.$o + 28, v); }
  /** OID of database this backend is using */
  get databaseId(): Oid { return this.$m.getU32(this.$o + 32); }
  set databaseId(v: Oid) { this.$m.setU32(this.$o + 32, v); }
  /** OID of role using this backend */
  get roleId(): Oid { return this.$m.getU32(this.$o + 36); }
  set roleId(v: Oid) { this.$m.setU32(this.$o + 36, v); }
  get tempNamespaceId(): Oid { return this.$m.getU32(this.$o + 40); }
  set tempNamespaceId(v: Oid) { this.$m.setU32(this.$o + 40, v); }
  get pgxactoff(): number { return this.$m.getI32(this.$o + 44); }
  set pgxactoff(v: number) { this.$m.setI32(this.$o + 44, v); }
  get statusFlags(): number { return this.$m.getU8(this.$o + 48); }
  set statusFlags(v: number) { this.$m.setU8(this.$o + 48, v); }
  get vxid(): PGPROC_vxid { return new PGPROC_vxid(this.$m, this.$o + 52); }
  set vxid(v: PGPROC_vxid) { this.vxid.$set(v); }
  get xid(): TransactionId { return this.$m.getU32(this.$o + 60); }
  set xid(v: TransactionId) { this.$m.setU32(this.$o + 60, v); }
  get xmin(): TransactionId { return this.$m.getU32(this.$o + 64); }
  set xmin(v: TransactionId) { this.$m.setU32(this.$o + 64, v); }
  get subxidStatus(): XidCacheStatus { return new XidCacheStatus(this.$m, this.$o + 68); }
  set subxidStatus(v: XidCacheStatus) { this.subxidStatus.$set(v); }
  /** cache for subtransaction XIDs */
  get subxids(): XidCache { return new XidCache(this.$m, this.$o + 72); }
  set subxids(v: XidCache) { this.subxids.$set(v); }
  /** generic latch for process */
  get procLatch(): Latch { return new Latch(this.$m, this.$o + 328); }
  set procLatch(v: Latch) { this.procLatch.$set(v); }
  /** ONE semaphore to sleep on */
  get sem(): PGSemaphoreData { return getPtr(this.$m, this.$o + 344, PGSemaphoreData) as any; }
  set sem(v: PGSemaphoreData) { setPtr(this.$m, this.$o + 344, v); }
  /** for DELAY_CHKPT_* flags */
  get delayChkptFlags(): number { return this.$m.getI32(this.$o + 352); }
  set delayChkptFlags(v: number) { this.$m.setI32(this.$o + 352, v); }
  get pendingRecoveryConflicts(): pg_atomic_uint32 { return new pg_atomic_uint32(this.$m, this.$o + 356); }
  set pendingRecoveryConflicts(v: pg_atomic_uint32) { this.pendingRecoveryConflicts.$set(v); }
  /** see LWLockWaitState */
  get lwWaiting(): number { return this.$m.getU8(this.$o + 360); }
  set lwWaiting(v: number) { this.$m.setU8(this.$o + 360, v); }
  /** lwlock mode being waited for */
  get lwWaitMode(): number { return this.$m.getU8(this.$o + 361); }
  set lwWaitMode(v: number) { this.$m.setU8(this.$o + 361, v); }
  /** position in LW lock wait list */
  get lwWaitLink(): proclist_node { return new proclist_node(this.$m, this.$o + 364); }
  set lwWaitLink(v: proclist_node) { this.lwWaitLink.$set(v); }
  /** position in CV wait list */
  get cvWaitLink(): proclist_node { return new proclist_node(this.$m, this.$o + 372); }
  set cvWaitLink(v: proclist_node) { this.cvWaitLink.$set(v); }
  /** lock group leader, if I'm a member */
  get lockGroupLeader(): PGPROC { return getPtr(this.$m, this.$o + 384, PGPROC) as any; }
  set lockGroupLeader(v: PGPROC) { setPtr(this.$m, this.$o + 384, v); }
  /** list of members, if I'm a leader */
  get lockGroupMembers(): dlist_head { return new dlist_head$V(this.$m, this.$o + 392) as any as dlist_head; }
  set lockGroupMembers(v: dlist_head) { this.lockGroupMembers.$set(v); }
  /** my member link, if I'm a member */
  get lockGroupLink(): dlist_node { return new dlist_node$V(this.$m, this.$o + 408) as any as dlist_node; }
  set lockGroupLink(v: dlist_node) { this.lockGroupLink.$set(v); }
  /** Lock object we're sleeping on ... */
  get waitLock(): LOCK { return getPtr(this.$m, this.$o + 424, LOCK) as any; }
  set waitLock(v: LOCK) { setPtr(this.$m, this.$o + 424, v); }
  /** position in waitLock->waitProcs queue */
  get waitLink(): dlist_node { return new dlist_node$V(this.$m, this.$o + 432) as any as dlist_node; }
  set waitLink(v: dlist_node) { this.waitLink.$set(v); }
  /** Per-holder info for awaited lock */
  get waitProcLock(): PROCLOCK { return getPtr(this.$m, this.$o + 448, PROCLOCK) as any; }
  set waitProcLock(v: PROCLOCK) { setPtr(this.$m, this.$o + 448, v); }
  /** type of lock we're waiting for */
  get waitLockMode(): LOCKMODE { return this.$m.getI32(this.$o + 456); }
  set waitLockMode(v: LOCKMODE) { this.$m.setI32(this.$o + 456, v); }
  get heldLocks(): LOCKMASK { return this.$m.getI32(this.$o + 460); }
  set heldLocks(v: LOCKMASK) { this.$m.setI32(this.$o + 460, v); }
  get waitStart(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 464); }
  set waitStart(v: pg_atomic_uint64) { this.waitStart.$set(v); }
  get waitStatus(): ProcWaitStatus { return this.$m.getI32(this.$o + 472); }
  set waitStatus(v: ProcWaitStatus) { this.$m.setI32(this.$o + 472, v); }
  get myProcLocks(): dlist_head[] { return viewArray(dlist_head$V, this.$m, this.$o + 480, 16) as any; }
  /** One of them. */
  myProcLocks$at(i: number): dlist_head { return new dlist_head$V(this.$m, this.$o + 480 + i * dlist_head$V.$size) as any; }
  set myProcLocks(v: dlist_head[]) { setArr(this.myProcLocks, v, 16); }
  /** protects per-backend fast-path state */
  get fpInfoLock(): LWLock { return new LWLock(this.$m, this.$o + 736); }
  set fpInfoLock(v: LWLock) { this.fpInfoLock.$set(v); }
  /** lock modes held for each fast-path slot */
  get fpLockBits(): Arr<bigint> { return getPtr(this.$m, this.$o + 752, "u64") as any; }
  set fpLockBits(v: Arr<bigint>) { setPtr(this.$m, this.$o + 752, v); }
  /** slots for rel oids */
  get fpRelId(): Arr<Oid> { return getPtr(this.$m, this.$o + 760, "u32") as any; }
  set fpRelId(v: Arr<Oid>) { setPtr(this.$m, this.$o + 760, v); }
  /** are we holding a fast-path VXID lock? */
  get fpVXIDLock(): boolean { return this.$m.getBool(this.$o + 768); }
  set fpVXIDLock(v: boolean) { this.$m.setBool(this.$o + 768, v); }
  get fpLocalTransactionId(): LocalTransactionId { return this.$m.getU32(this.$o + 772); }
  set fpLocalTransactionId(v: LocalTransactionId) { this.$m.setU32(this.$o + 772, v); }
  /** waiting for this LSN or higher */
  get waitLSN(): XLogRecPtr { return this.$m.getUn64(this.$o + 776); }
  set waitLSN(v: XLogRecPtr) { this.$m.setUn64(this.$o + 776, v); }
  /** wait state for sync rep */
  get syncRepState(): number { return this.$m.getI32(this.$o + 784); }
  set syncRepState(v: number) { this.$m.setI32(this.$o + 784, v); }
  /** list link if process is in syncrep queue */
  get syncRepLinks(): dlist_node { return new dlist_node$V(this.$m, this.$o + 792) as any as dlist_node; }
  set syncRepLinks(v: dlist_node) { this.syncRepLinks.$set(v); }
  get procArrayGroupMember(): boolean { return this.$m.getBool(this.$o + 808); }
  set procArrayGroupMember(v: boolean) { this.$m.setBool(this.$o + 808, v); }
  get procArrayGroupNext(): pg_atomic_uint32 { return new pg_atomic_uint32(this.$m, this.$o + 812); }
  set procArrayGroupNext(v: pg_atomic_uint32) { this.procArrayGroupNext.$set(v); }
  get procArrayGroupMemberXid(): TransactionId { return this.$m.getU32(this.$o + 816); }
  set procArrayGroupMemberXid(v: TransactionId) { this.$m.setU32(this.$o + 816, v); }
  /** true, if member of clog group */
  get clogGroupMember(): boolean { return this.$m.getBool(this.$o + 820); }
  set clogGroupMember(v: boolean) { this.$m.setBool(this.$o + 820, v); }
  /** next clog group member */
  get clogGroupNext(): pg_atomic_uint32 { return new pg_atomic_uint32(this.$m, this.$o + 824); }
  set clogGroupNext(v: pg_atomic_uint32) { this.clogGroupNext.$set(v); }
  /** transaction id of clog group member */
  get clogGroupMemberXid(): TransactionId { return this.$m.getU32(this.$o + 828); }
  set clogGroupMemberXid(v: TransactionId) { this.$m.setU32(this.$o + 828, v); }
  get clogGroupMemberXidStatus(): XidStatus { return this.$m.getI32(this.$o + 832); }
  set clogGroupMemberXidStatus(v: XidStatus) { this.$m.setI32(this.$o + 832, v); }
  get clogGroupMemberPage(): bigint { return this.$m.getI64(this.$o + 840); }
  set clogGroupMemberPage(v: bigint) { this.$m.setI64(this.$o + 840, v); }
  get clogGroupMemberLsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 848); }
  set clogGroupMemberLsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 848, v); }
  /** proc's wait information */
  get wait_event_info(): number { return this.$m.getU32(this.$o + 856); }
  set wait_event_info(v: number) { this.$m.setU32(this.$o + 856, v); }
  static of(p: any): PGPROC { return p === null || p.constructor === PGPROC ? p : p.$m !== undefined ? new PGPROC(p.$m, p.$o) : asView(PGPROC, p); }
  static at(p: Ptr, i: number): PGPROC { return new PGPROC(p.$m, p.$o + i * 896); }
  static from(p: Ptr, n: number): PGPROC { return new PGPROC(p.$m, p.$o + n); }
  static alloc(n: number = 896): PGPROC { const o = reserve(n); return new PGPROC(reserved, o); }
  static palloc(n: number = 896): PGPROC { const o = allocator.take(allocator.current(), n); return new PGPROC(reserved, o); }
  static $size = 896;
}

/**
 * Currently running top-level transaction's virtual xid. Together these
 * form a VirtualTransactionId, but we don't use that struct because this
 * is not atomically assignable as whole, and we want to enforce code to
 * consider both parts separately.  See comments at VirtualTransactionId.
 */
export class PGPROC_vxid extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get procNumber(): ProcNumber { return this.$m.getI32(this.$o); }
  set procNumber(v: ProcNumber) { this.$m.setI32(this.$o, v); }
  get lxid(): LocalTransactionId { return this.$m.getU32(this.$o + 4); }
  set lxid(v: LocalTransactionId) { this.$m.setU32(this.$o + 4, v); }
  static of(p: any): PGPROC_vxid { return p === null || p.constructor === PGPROC_vxid ? p : p.$m !== undefined ? new PGPROC_vxid(p.$m, p.$o) : asView(PGPROC_vxid, p); }
  static at(p: Ptr, i: number): PGPROC_vxid { return new PGPROC_vxid(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): PGPROC_vxid { return new PGPROC_vxid(p.$m, p.$o + n); }
  static alloc(n: number = 8): PGPROC_vxid { const o = reserve(n); return new PGPROC_vxid(reserved, o); }
  static palloc(n: number = 8): PGPROC_vxid { const o = allocator.take(allocator.current(), n); return new PGPROC_vxid(reserved, o); }
  static $size = 8;
}

/**
 * There is one ProcGlobal struct for the whole database cluster.
 *
 * Adding/Removing an entry into the procarray requires holding *both*
 * ProcArrayLock and XidGenLock in exclusive mode (in that order). Both are
 * needed because the dense arrays (see below) are accessed from
 * GetNewTransactionId() and GetSnapshotData(), and we don't want to add
 * further contention by both using the same lock. Adding/Removing a procarray
 * entry is much less frequent.
 *
 * Some fields in PGPROC are mirrored into more densely packed arrays (e.g.
 * xids), with one entry for each backend. These arrays only contain entries
 * for PGPROCs that have been added to the shared array with ProcArrayAdd()
 * (in contrast to PGPROC array which has unused PGPROCs interspersed).
 *
 * The dense arrays are indexed by PGPROC->pgxactoff. Any concurrent
 * ProcArrayAdd() / ProcArrayRemove() can lead to pgxactoff of a procarray
 * member to change.  Therefore it is only safe to use PGPROC->pgxactoff to
 * access the dense array while holding either ProcArrayLock or XidGenLock.
 *
 * As long as a PGPROC is in the procarray, the mirrored values need to be
 * maintained in both places in a coherent manner.
 *
 * The denser separate arrays are beneficial for three main reasons: First, to
 * allow for as tight loops accessing the data as possible. Second, to prevent
 * updates of frequently changing data (e.g. xmin) from invalidating
 * cachelines also containing less frequently changing data (e.g. xid,
 * statusFlags). Third to condense frequently accessed data into as few
 * cachelines as possible.
 *
 * There are two main reasons to have the data mirrored between these dense
 * arrays and PGPROC. First, as explained above, a PGPROC's array entries can
 * only be accessed with either ProcArrayLock or XidGenLock held, whereas the
 * PGPROC entries do not require that (obviously there may still be locking
 * requirements around the individual field, separate from the concerns
 * here). That is particularly important for a backend to efficiently checks
 * it own values, which it often can safely do without locking.  Second, the
 * PGPROC fields allow to avoid unnecessary accesses and modification to the
 * dense arrays. A backend's own PGPROC is more likely to be in a local cache,
 * whereas the cachelines for the dense array will be modified by other
 * backends (often removing it from the cache for other cores/sockets). At
 * commit/abort time a check of the PGPROC value can avoid accessing/dirtying
 * the corresponding array value.
 *
 * Basically it makes sense to access the PGPROC variable when checking a
 * single backend's data, especially when already looking at the PGPROC for
 * other reasons already.  It makes sense to look at the "dense" arrays if we
 * need to look at many / most entries, because we then benefit from the
 * reduced indirection and better cross-process cache-ability.
 *
 * When entering a PGPROC for 2PC transactions with ProcArrayAdd(), the data
 * in the dense arrays is initialized from the PGPROC while it already holds
 * ProcArrayLock.
 */
export class PROC_HDR extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get allProcs(): PGPROC { return getPtr(this.$m, this.$o, PGPROC) as any; }
  set allProcs(v: PGPROC) { setPtr(this.$m, this.$o, v); }
  get xids(): Arr<TransactionId> { return getPtr(this.$m, this.$o + 8, "u32") as any; }
  set xids(v: Arr<TransactionId>) { setPtr(this.$m, this.$o + 8, v); }
  get subxidStates(): XidCacheStatus { return getPtr(this.$m, this.$o + 16, XidCacheStatus) as any; }
  set subxidStates(v: XidCacheStatus) { setPtr(this.$m, this.$o + 16, v); }
  get statusFlags(): Ptr { return getPtr(this.$m, this.$o + 24, Ptr) as any; }
  set statusFlags(v: Ptr) { setPtr(this.$m, this.$o + 24, v); }
  get allProcCount(): number { return this.$m.getU32(this.$o + 32); }
  set allProcCount(v: number) { this.$m.setU32(this.$o + 32, v); }
  get freeProcsLock(): slock_t { return this.$m.getI32(this.$o + 36); }
  set freeProcsLock(v: slock_t) { this.$m.setI32(this.$o + 36, v); }
  get freeProcs(): dlist_head { return new dlist_head$V(this.$m, this.$o + 40) as any as dlist_head; }
  set freeProcs(v: dlist_head) { this.freeProcs.$set(v); }
  get autovacFreeProcs(): dlist_head { return new dlist_head$V(this.$m, this.$o + 56) as any as dlist_head; }
  set autovacFreeProcs(v: dlist_head) { this.autovacFreeProcs.$set(v); }
  get bgworkerFreeProcs(): dlist_head { return new dlist_head$V(this.$m, this.$o + 72) as any as dlist_head; }
  set bgworkerFreeProcs(v: dlist_head) { this.bgworkerFreeProcs.$set(v); }
  get walsenderFreeProcs(): dlist_head { return new dlist_head$V(this.$m, this.$o + 88) as any as dlist_head; }
  set walsenderFreeProcs(v: dlist_head) { this.walsenderFreeProcs.$set(v); }
  get procArrayGroupFirst(): pg_atomic_uint32 { return new pg_atomic_uint32(this.$m, this.$o + 104); }
  set procArrayGroupFirst(v: pg_atomic_uint32) { this.procArrayGroupFirst.$set(v); }
  get clogGroupFirst(): pg_atomic_uint32 { return new pg_atomic_uint32(this.$m, this.$o + 108); }
  set clogGroupFirst(v: pg_atomic_uint32) { this.clogGroupFirst.$set(v); }
  get walwriterProc(): ProcNumber { return this.$m.getI32(this.$o + 112); }
  set walwriterProc(v: ProcNumber) { this.$m.setI32(this.$o + 112, v); }
  get checkpointerProc(): ProcNumber { return this.$m.getI32(this.$o + 116); }
  set checkpointerProc(v: ProcNumber) { this.$m.setI32(this.$o + 116, v); }
  get spins_per_delay(): number { return this.$m.getI32(this.$o + 120); }
  set spins_per_delay(v: number) { this.$m.setI32(this.$o + 120, v); }
  get startupBufferPinWaitBufId(): number { return this.$m.getI32(this.$o + 124); }
  set startupBufferPinWaitBufId(v: number) { this.$m.setI32(this.$o + 124, v); }
  static of(p: any): PROC_HDR { return p === null || p.constructor === PROC_HDR ? p : p.$m !== undefined ? new PROC_HDR(p.$m, p.$o) : asView(PROC_HDR, p); }
  static at(p: Ptr, i: number): PROC_HDR { return new PROC_HDR(p.$m, p.$o + i * 128); }
  static from(p: Ptr, n: number): PROC_HDR { return new PROC_HDR(p.$m, p.$o + n); }
  static alloc(n: number = 128): PROC_HDR { const o = reserve(n); return new PROC_HDR(reserved, o); }
  static palloc(n: number = 128): PROC_HDR { const o = allocator.take(allocator.current(), n); return new PROC_HDR(reserved, o); }
  static $size = 128;
}

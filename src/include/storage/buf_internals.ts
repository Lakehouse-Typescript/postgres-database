import { pg_atomic_uint64 } from '../port/atomics.ts';
import { PgAioWaitRef } from './aio_types.ts';
import { proclist_head } from './proclist_types.ts';
import { Arr, Layout, Mem, Ptr, Struct, View, allocArray, allocator, asView, bare, elemAt, memset, reserve, reserved, setArr, zeroArr } from '../../runtime/c.ts';
import type { ForkNumber, RelFileNumber } from '../common/relpath.ts';
import type { Oid } from '../postgres_ext.ts';
import type { BlockNumber } from './block.ts';

export const BM_VALID = 16777216;
export const BM_TAG_VALID = 33554432;
export const BUF_USAGECOUNT_ONE = 262144;
export const BM_PERMANENT = 2147483648;
export const BUF_FLAG_MASK = 17175674880;
export const BUF_USAGECOUNT_MASK = 3932160;
export const BM_DIRTY = 8388608;
export const BM_LOCKED = 4194304;
export const BUF_REFCOUNT_ONE = 1;
export const BM_MAX_USAGE_COUNT = 5;
export const BM_PIN_COUNT_WAITER = 536870912;
export const BM_CHECKPOINT_NEEDED = 1073741824;
export const BM_LOCK_WAKE_IN_PROGRESS = 8589934592;
export const BM_LOCK_MASK = 18014381329612800n;
export const BM_LOCK_VAL_EXCLUSIVE = 9007199254740992;
export const BM_LOCK_VAL_SHARE_EXCLUSIVE = 4503599627370496;
export const BM_LOCK_VAL_SHARED = 17179869184;
export const BM_LOCK_HAS_WAITERS = 4294967296;
export const BM_IO_IN_PROGRESS = 67108864;
export const BM_IO_ERROR = 134217728;

/**
 * Return value for StartBufferIO / StartSharedBufferIO / StartLocalBufferIO.
 *
 * When preparing a buffer for I/O and setting BM_IO_IN_PROGRESS, the buffer
 * may already have I/O in progress or the I/O may have been done by another
 * backend.  See the documentation of StartSharedBufferIO for more details.
 */

export const BUFFER_IO_ALREADY_DONE: number = 0;
export const BUFFER_IO_IN_PROGRESS: number = 1;
export const BUFFER_IO_READY_FOR_IO: number = 2;
export type StartBufferIOResult = number;

/**
 * Buffer tag identifies which disk block the buffer contains.
 *
 * Note: the BufferTag data must be sufficient to determine where to write the
 * block, without reference to pg_class or pg_tablespace entries.  It's
 * possible that the backend flushing the buffer doesn't even believe the
 * relation is visible yet (its xact may have started before the xact that
 * created the rel).  The storage manager must be able to cope anyway.
 *
 * Note: if there's any pad bytes in the struct, InitBufferTag will have
 * to be fixed to zero them, since this struct is used as a hash key.
 */
export class BufferTag extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** tablespace oid */
  get spcOid(): Oid { return this.$m.getU32(this.$o); }
  set spcOid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** database oid */
  get dbOid(): Oid { return this.$m.getU32(this.$o + 4); }
  set dbOid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** relation file number */
  get relNumber(): RelFileNumber { return this.$m.getU32(this.$o + 8); }
  set relNumber(v: RelFileNumber) { this.$m.setU32(this.$o + 8, v); }
  /** fork number */
  get forkNum(): ForkNumber { return this.$m.getI32(this.$o + 12); }
  set forkNum(v: ForkNumber) { this.$m.setI32(this.$o + 12, v); }
  /** blknum relative to begin of reln */
  get blockNum(): BlockNumber { return this.$m.getU32(this.$o + 16); }
  set blockNum(v: BlockNumber) { this.$m.setU32(this.$o + 16, v); }
  static of(p: any): BufferTag { return p === null || p.constructor === BufferTag ? p : p.$m !== undefined ? new BufferTag(p.$m, p.$o) : asView(BufferTag, p); }
  static at(p: Ptr, i: number): BufferTag { return new BufferTag(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): BufferTag { return new BufferTag(p.$m, p.$o + n); }
  static alloc(n: number = 20): BufferTag { const o = reserve(n); return new BufferTag(reserved, o); }
  static palloc(n: number = 20): BufferTag { const o = allocator.take(allocator.current(), n); return new BufferTag(reserved, o); }
  static $size = 20;
}

/**
 * BufferDesc -- shared descriptor/state data for a single shared buffer.
 *
 * The state of the buffer is controlled by the, drumroll, state variable. It
 * only may be modified using atomic operations.  The state variable combines
 * various flags, the buffer's refcount and usage count. See comment above
 * BUF_REFCOUNT_BITS for details about the division.  This layout allow us to
 * do some operations in a single atomic operation, without actually acquiring
 * and releasing the spinlock; for instance, increasing or decreasing the
 * refcount.
 *
 * One of the aforementioned flags is BM_LOCKED, used to implement the buffer
 * header lock. See the following paragraphs, as well as the documentation for
 * individual fields, for more details.
 *
 * The identity of the buffer (BufferDesc.tag) can only be changed by the
 * backend holding the buffer header lock.
 *
 * If the lock is held by another backend, neither additional buffer pins may
 * be established (we would like to relax this eventually), nor can flags be
 * set/cleared. These operations either need to acquire the buffer header
 * spinlock, or need to use a CAS loop, waiting for the lock to be released if
 * it is held.  However, existing buffer pins may be released while the buffer
 * header spinlock is held, using an atomic subtraction.
 *
 * If we have the buffer pinned, its tag can't change underneath us, so we can
 * examine the tag without locking the buffer header.  Also, in places we do
 * one-time reads of the flags without bothering to lock the buffer header;
 * this is generally for situations where we don't expect the flag bit being
 * tested to be changing.
 *
 * We can't physically remove items from a disk page if another backend has
 * the buffer pinned.  Hence, a backend may need to wait for all other pins
 * to go away.  This is signaled by storing its own pgprocno into
 * wait_backend_pgprocno and setting flag bit BM_PIN_COUNT_WAITER.  At present,
 * there can be only one such waiter per buffer.
 *
 * The content of buffers is protected via the buffer content lock,
 * implemented as part of the buffer state. Note that the buffer header lock
 * is *not* used to control access to the data in the buffer! We used to use
 * an LWLock to implement the content lock, but having a dedicated
 * implementation of content locks allows us to implement some otherwise hard
 * things (e.g. race-freely checking if AIO is in progress before locking a
 * buffer exclusively) and enables otherwise impossible optimizations
 * (e.g. unlocking and unpinning a buffer in one atomic operation).
 *
 * We use this same struct for local buffer headers, but the locks are not
 * used and not all of the flag bits are useful either. To avoid unnecessary
 * overhead, manipulations of the state field should be done without actual
 * atomic operations (i.e. only pg_atomic_read_u64() and
 * pg_atomic_unlocked_write_u64()).
 *
 * Be careful to avoid increasing the size of the struct when adding or
 * reordering members.  Keeping it below 64 bytes (the most common CPU
 * cache line size) is fairly important for performance.
 *
 * Per-buffer I/O condition variables are currently kept outside this struct in
 * a separate array.  They could be moved in here and still fit within that
 * limit on common systems, but for now that is not done.
 */
export class BufferDesc extends bare(BufferTag) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get buf_id(): number { return this.$m.getI32(this.$o + 20); }
  set buf_id(v: number) { this.$m.setI32(this.$o + 20, v); }
  get state(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 24); }
  set state(v: pg_atomic_uint64) { this.state.$set(v); }
  get wait_backend_pgprocno(): number { return this.$m.getI32(this.$o + 32); }
  set wait_backend_pgprocno(v: number) { this.$m.setI32(this.$o + 32, v); }
  /** set iff AIO is in progress */
  get io_wref(): PgAioWaitRef { return new PgAioWaitRef(this.$m, this.$o + 36); }
  set io_wref(v: PgAioWaitRef) { this.io_wref.$set(v); }
  get lock_waiters(): proclist_head { return new proclist_head(this.$m, this.$o + 48); }
  set lock_waiters(v: proclist_head) { this.lock_waiters.$set(v); }
  static of(p: any): BufferDesc { return p === null || p.constructor === BufferDesc ? p : p.$m !== undefined ? new BufferDesc(p.$m, p.$o) : asView(BufferDesc, p); }
  static at(p: Ptr, i: number): BufferDesc { return new BufferDesc(p.$m, p.$o + i * 56); }
  static from(p: Ptr, n: number): BufferDesc { return new BufferDesc(p.$m, p.$o + n); }
  static alloc(n: number = 56): BufferDesc { const o = reserve(n); return new BufferDesc(reserved, o); }
  static palloc(n: number = 56): BufferDesc { const o = allocator.take(allocator.current(), n); return new BufferDesc(reserved, o); }
  static $size = 56;
}

export class BufferDescPadded extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get bufferdesc(): BufferDesc { return new BufferDesc(this.$m, this.$o); }
  set bufferdesc(v: BufferDesc) { this.bufferdesc.$set(v); }
  pad$at(i: number): number { return this.$m.getI8(this.$o + i); }
  pad$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get pad(): Ptr { return new Ptr(this.$m, this.$o); }
  set pad(v: Ptr) { setArr(this.pad, v, 64); }
  static of(p: any): BufferDescPadded { return p === null || p.constructor === BufferDescPadded ? p : p.$m !== undefined ? new BufferDescPadded(p.$m, p.$o) : asView(BufferDescPadded, p); }
  static at(p: Ptr, i: number): BufferDescPadded { return new BufferDescPadded(p.$m, p.$o + i * 64); }
  static from(p: Ptr, n: number): BufferDescPadded { return new BufferDescPadded(p.$m, p.$o + n); }
  static alloc(n: number = 64): BufferDescPadded { const o = reserve(n); return new BufferDescPadded(reserved, o); }
  static palloc(n: number = 64): BufferDescPadded { const o = allocator.take(allocator.current(), n); return new BufferDescPadded(reserved, o); }
  static $size = 64;
}

/**
 * The PendingWriteback & WritebackContext structure are used to keep
 * information about pending flush requests to be issued to the OS.
 */
export class PendingWriteback extends Struct {
  tag: BufferTag = BufferTag.alloc();
  $copy(s: any): void { this.tag.$set(s.tag); }
  $clear(): void { memset(this.tag, 0, BufferTag.$size); }
  static at(p: PendingWriteback, i: number): PendingWriteback { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 20;
  static $layout: Layout = [["tag", 0, "mem", 0, () => BufferTag]];
}

/** struct forward declared in bufmgr.h */
export class WritebackContext extends Struct {
  max_pending: Arr<number> = null;
  nr_pending: number = 0;
  pending_writebacks: PendingWriteback[] = allocArray(PendingWriteback, 256);
  $copy(s: any): void { this.max_pending = s.max_pending; this.nr_pending = s.nr_pending; setArr(this.pending_writebacks, s.pending_writebacks, 256); }
  $clear(): void { this.max_pending = null; this.nr_pending = 0; zeroArr(this.pending_writebacks, "obj", 256, null); }
  static at(p: WritebackContext, i: number): WritebackContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 5136;
  static $layout: Layout = [["max_pending", 0, "ptr", 0], ["nr_pending", 8, "i32", 0], ["pending_writebacks", 12, "obj[]", 256, () => PendingWriteback]];
}

/**
 * Structure to sort buffers per file on checkpoints.
 *
 * This structure is allocated per buffer in shared memory, so it should be
 * kept as small as possible.
 */
export class CkptSortItem extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get tsId(): Oid { return this.$m.getU32(this.$o); }
  set tsId(v: Oid) { this.$m.setU32(this.$o, v); }
  get relNumber(): RelFileNumber { return this.$m.getU32(this.$o + 4); }
  set relNumber(v: RelFileNumber) { this.$m.setU32(this.$o + 4, v); }
  get forkNum(): ForkNumber { return this.$m.getI32(this.$o + 8); }
  set forkNum(v: ForkNumber) { this.$m.setI32(this.$o + 8, v); }
  get blockNum(): BlockNumber { return this.$m.getU32(this.$o + 12); }
  set blockNum(v: BlockNumber) { this.$m.setU32(this.$o + 12, v); }
  get buf_id(): number { return this.$m.getI32(this.$o + 16); }
  set buf_id(v: number) { this.$m.setI32(this.$o + 16, v); }
  static of(p: any): CkptSortItem { return p === null || p.constructor === CkptSortItem ? p : p.$m !== undefined ? new CkptSortItem(p.$m, p.$o) : asView(CkptSortItem, p); }
  static at(p: Ptr, i: number): CkptSortItem { return new CkptSortItem(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): CkptSortItem { return new CkptSortItem(p.$m, p.$o + n); }
  static alloc(n: number = 20): CkptSortItem { const o = reserve(n); return new CkptSortItem(reserved, o); }
  static palloc(n: number = 20): CkptSortItem { const o = allocator.take(allocator.current(), n); return new CkptSortItem(reserved, o); }
  static $size = 20;
}

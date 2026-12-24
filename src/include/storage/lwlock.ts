import { pg_atomic_uint32 } from '../port/atomics.ts';
import { proclist_head } from './proclist_types.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved, setArr } from '../../runtime/c.ts';

export const NUM_LOCK_PARTITIONS = 16;
export const NUM_BUFFER_PARTITIONS = 128;
export const BUFFER_MAPPING_LWLOCK_OFFSET = 58;
export const LOG2_NUM_LOCK_PARTITIONS = 4;
export const NUM_FIXED_LWLOCKS = 218;
export const NUM_PREDICATELOCK_PARTITIONS = 16;

/**
 * Every tranche ID less than NUM_INDIVIDUAL_LWLOCKS is reserved; also,
 * we reserve additional tranche IDs for builtin tranches not included in
 * the set of individual LWLocks.  A call to LWLockNewTrancheId will never
 * return a value less than LWTRANCHE_FIRST_USER_DEFINED.  The actual list of
 * built-in tranches is kept in lwlocklist.h.
 */

export type BuiltinTrancheIds = number;
export const LWTRANCHE_INVALID: number = 57;
export const LWTRANCHE_XACT_BUFFER: number = 58;
export const LWTRANCHE_COMMITTS_BUFFER: number = 59;
export const LWTRANCHE_SUBTRANS_BUFFER: number = 60;
export const LWTRANCHE_MULTIXACTOFFSET_BUFFER: number = 61;
export const LWTRANCHE_MULTIXACTMEMBER_BUFFER: number = 62;
export const LWTRANCHE_NOTIFY_BUFFER: number = 63;
export const LWTRANCHE_NOTIFY_CHANNEL_HASH: number = 64;
export const LWTRANCHE_SERIAL_BUFFER: number = 65;
export const LWTRANCHE_WAL_INSERT: number = 66;
export const LWTRANCHE_REPLICATION_ORIGIN_STATE: number = 67;
export const LWTRANCHE_REPLICATION_SLOT_IO: number = 68;
export const LWTRANCHE_LOCK_FASTPATH: number = 69;
export const LWTRANCHE_BUFFER_MAPPING: number = 70;
export const LWTRANCHE_LOCK_MANAGER: number = 71;
export const LWTRANCHE_PREDICATE_LOCK_MANAGER: number = 72;
export const LWTRANCHE_PARALLEL_HASH_JOIN: number = 73;
export const LWTRANCHE_PARALLEL_BTREE_SCAN: number = 74;
export const LWTRANCHE_PARALLEL_QUERY_DSA: number = 75;
export const LWTRANCHE_PER_SESSION_DSA: number = 76;
export const LWTRANCHE_PER_SESSION_RECORD_TYPE: number = 77;
export const LWTRANCHE_PER_SESSION_RECORD_TYPMOD: number = 78;
export const LWTRANCHE_SHARED_TUPLESTORE: number = 79;
export const LWTRANCHE_SHARED_TIDBITMAP: number = 80;
export const LWTRANCHE_PARALLEL_APPEND: number = 81;
export const LWTRANCHE_PER_XACT_PREDICATE_LIST: number = 82;
export const LWTRANCHE_PGSTATS_DSA: number = 83;
export const LWTRANCHE_PGSTATS_HASH: number = 84;
export const LWTRANCHE_PGSTATS_DATA: number = 85;
export const LWTRANCHE_LAUNCHER_DSA: number = 86;
export const LWTRANCHE_LAUNCHER_HASH: number = 87;
export const LWTRANCHE_DSM_REGISTRY_DSA: number = 88;
export const LWTRANCHE_DSM_REGISTRY_HASH: number = 89;
export const LWTRANCHE_COMMITTS_SLRU: number = 90;
export const LWTRANCHE_MULTIXACTOFFSET_SLRU: number = 91;
export const LWTRANCHE_MULTIXACTMEMBER_SLRU: number = 92;
export const LWTRANCHE_NOTIFY_SLRU: number = 93;
export const LWTRANCHE_SERIAL_SLRU: number = 94;
export const LWTRANCHE_SUBTRANS_SLRU: number = 95;
export const LWTRANCHE_XACT_SLRU: number = 96;
export const LWTRANCHE_PARALLEL_VACUUM_DSA: number = 97;
export const LWTRANCHE_AIO_URING_COMPLETION: number = 98;
export const LWTRANCHE_SHMEM_INDEX: number = 99;
export const LWTRANCHE_FIRST_USER_DEFINED: number = 100;
export const LW_EXCLUSIVE: number = 0;
export const LW_SHARED: number = 1;
export const LW_WAIT_UNTIL_FREE: number = 2;

/** what state of the wait process is a backend in */

export type LWLockWaitState = number;
export const LW_WS_NOT_WAITING: number = 0;
export const LW_WS_WAITING: number = 1;
export const LW_WS_PENDING_WAKEUP: number = 2;
export type LWLockMode = number;

/**
 * Code outside of lwlock.c should not manipulate the contents of this
 * structure directly, but we have to declare it here to allow LWLocks to be
 * incorporated into other data structures.
 */
export class LWLock extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** tranche ID */
  get tranche(): number { return this.$m.getU16(this.$o); }
  set tranche(v: number) { this.$m.setU16(this.$o, v); }
  /** state of exclusive/nonexclusive lockers */
  get state(): pg_atomic_uint32 { return new pg_atomic_uint32(this.$m, this.$o + 4); }
  set state(v: pg_atomic_uint32) { this.state.$set(v); }
  /** list of waiting PGPROCs */
  get waiters(): proclist_head { return new proclist_head(this.$m, this.$o + 8); }
  set waiters(v: proclist_head) { this.waiters.$set(v); }
  static of(p: any): LWLock { return p === null || p.constructor === LWLock ? p : p.$m !== undefined ? new LWLock(p.$m, p.$o) : asView(LWLock, p); }
  static at(p: Ptr, i: number): LWLock { return new LWLock(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): LWLock { return new LWLock(p.$m, p.$o + n); }
  static alloc(n: number = 16): LWLock { const o = reserve(n); return new LWLock(reserved, o); }
  static palloc(n: number = 16): LWLock { const o = allocator.take(allocator.current(), n); return new LWLock(reserved, o); }
  static $size = 16;
}

/** LWLock, padded to a full cache line size */
export class LWLockPadded extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get lock(): LWLock { return new LWLock(this.$m, this.$o); }
  set lock(v: LWLock) { this.lock.$set(v); }
  pad$at(i: number): number { return this.$m.getI8(this.$o + i); }
  pad$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get pad(): Ptr { return new Ptr(this.$m, this.$o); }
  set pad(v: Ptr) { setArr(this.pad, v, 128); }
  static of(p: any): LWLockPadded { return p === null || p.constructor === LWLockPadded ? p : p.$m !== undefined ? new LWLockPadded(p.$m, p.$o) : asView(LWLockPadded, p); }
  static at(p: Ptr, i: number): LWLockPadded { return new LWLockPadded(p.$m, p.$o + i * 128); }
  static from(p: Ptr, n: number): LWLockPadded { return new LWLockPadded(p.$m, p.$o + n); }
  static alloc(n: number = 128): LWLockPadded { const o = reserve(n); return new LWLockPadded(reserved, o); }
  static palloc(n: number = 128): LWLockPadded { const o = allocator.take(allocator.current(), n); return new LWLockPadded(reserved, o); }
  static $size = 128;
}

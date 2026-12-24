import { xl_standby_lock } from './lockdefs.ts';
import { SharedInvalidationMessage } from './sinval.ts';
import { Arr, Mem, Ptr, View, allocator, arrIn, asView, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { TransactionId } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export const XLOG_STANDBY_LOCK = 0;
export const XLOG_RUNNING_XACTS = 16;
export const XLOG_INVALIDATIONS = 32;
export const MinSizeOfInvalidations = 16;

export class xl_standby_locks extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** number of entries in locks array */
  get nlocks(): number { return this.$m.getI32(this.$o); }
  set nlocks(v: number) { this.$m.setI32(this.$o, v); }
  get locks(): xl_standby_lock { return new xl_standby_lock(this.$m, this.$o + 4); }
  set locks(v: xl_standby_lock) { setArr(this.locks, v, -1); }
  static of(p: any): xl_standby_locks { return p === null || p.constructor === xl_standby_locks ? p : p.$m !== undefined ? new xl_standby_locks(p.$m, p.$o) : asView(xl_standby_locks, p); }
  static at(p: Ptr, i: number): xl_standby_locks { return new xl_standby_locks(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): xl_standby_locks { return new xl_standby_locks(p.$m, p.$o + n); }
  static alloc(n: number = 4): xl_standby_locks { const o = reserve(n); return new xl_standby_locks(reserved, o); }
  static palloc(n: number = 4): xl_standby_locks { const o = allocator.take(allocator.current(), n); return new xl_standby_locks(reserved, o); }
  static $size = 4;
}

/** When we write running xact data to WAL, we use this structure. */
export class xl_running_xacts extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** # of xact ids in xids[] */
  get xcnt(): number { return this.$m.getI32(this.$o); }
  set xcnt(v: number) { this.$m.setI32(this.$o, v); }
  /** # of subxact ids in xids[] */
  get subxcnt(): number { return this.$m.getI32(this.$o + 4); }
  set subxcnt(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** snapshot overflowed, subxids missing */
  get subxid_overflow(): boolean { return this.$m.getBool(this.$o + 8); }
  set subxid_overflow(v: boolean) { this.$m.setBool(this.$o + 8, v); }
  /** xid from TransamVariables->nextXid */
  get nextXid(): TransactionId { return this.$m.getU32(this.$o + 12); }
  set nextXid(v: TransactionId) { this.$m.setU32(this.$o + 12, v); }
  /** *not* oldestXmin */
  get oldestRunningXid(): TransactionId { return this.$m.getU32(this.$o + 16); }
  set oldestRunningXid(v: TransactionId) { this.$m.setU32(this.$o + 16, v); }
  /** so we can set xmax */
  get latestCompletedXid(): TransactionId { return this.$m.getU32(this.$o + 20); }
  set latestCompletedXid(v: TransactionId) { this.$m.setU32(this.$o + 20, v); }
  xids$at(i: number): TransactionId { return this.$m.getU32(this.$o + 24 + i * 4); }
  xids$put(i: number, v: TransactionId): TransactionId { this.$m.setU32(this.$o + 24 + i * 4, v); return v; }
  get xids(): Arr<TransactionId> { return arrIn(this.$m, this.$o + 24, "u32", -1) as any; }
  set xids(v: Arr<TransactionId>) { setArr(this.xids, v, -1); }
  static of(p: any): xl_running_xacts { return p === null || p.constructor === xl_running_xacts ? p : p.$m !== undefined ? new xl_running_xacts(p.$m, p.$o) : asView(xl_running_xacts, p); }
  static at(p: Ptr, i: number): xl_running_xacts { return new xl_running_xacts(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): xl_running_xacts { return new xl_running_xacts(p.$m, p.$o + n); }
  static alloc(n: number = 24): xl_running_xacts { const o = reserve(n); return new xl_running_xacts(reserved, o); }
  static palloc(n: number = 24): xl_running_xacts { const o = allocator.take(allocator.current(), n); return new xl_running_xacts(reserved, o); }
  static $size = 24;
}

/**
 * Invalidations for standby, currently only when transactions without an
 * assigned xid commit.
 */
export class xl_invalidations extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** MyDatabaseId */
  get dbId(): Oid { return this.$m.getU32(this.$o); }
  set dbId(v: Oid) { this.$m.setU32(this.$o, v); }
  /** MyDatabaseTableSpace */
  get tsId(): Oid { return this.$m.getU32(this.$o + 4); }
  set tsId(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** invalidate relcache init files */
  get relcacheInitFileInval(): boolean { return this.$m.getBool(this.$o + 8); }
  set relcacheInitFileInval(v: boolean) { this.$m.setBool(this.$o + 8, v); }
  /** number of shared inval msgs */
  get nmsgs(): number { return this.$m.getI32(this.$o + 12); }
  set nmsgs(v: number) { this.$m.setI32(this.$o + 12, v); }
  get msgs(): SharedInvalidationMessage { return new SharedInvalidationMessage(this.$m, this.$o + 16); }
  set msgs(v: SharedInvalidationMessage) { setArr(this.msgs, v, -1); }
  static of(p: any): xl_invalidations { return p === null || p.constructor === xl_invalidations ? p : p.$m !== undefined ? new xl_invalidations(p.$m, p.$o) : asView(xl_invalidations, p); }
  static at(p: Ptr, i: number): xl_invalidations { return new xl_invalidations(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): xl_invalidations { return new xl_invalidations(p.$m, p.$o + n); }
  static alloc(n: number = 16): xl_invalidations { const o = reserve(n); return new xl_invalidations(reserved, o); }
  static palloc(n: number = 16): xl_invalidations { const o = allocator.take(allocator.current(), n); return new xl_invalidations(reserved, o); }
  static $size = 16;
}

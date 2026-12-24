import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { TransactionId } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export const AccessShareLock = 1;
export const ShareUpdateExclusiveLock = 4;
export const ShareLock = 5;
export const AccessExclusiveLock = 8;
export const RowExclusiveLock = 3;
export const ExclusiveLock = 7;
export const NoLock = 0;
export const RowShareLock = 2;
export const InplaceUpdateTupleLock = 7;
export const ShareRowExclusiveLock = 6;
export const MaxLockMode = 8;
export type LOCKMODE = number;
export type LOCKMASK = number;

/** WAL representation of an AccessExclusiveLock on a table */
export class xl_standby_lock extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** xid of holder of AccessExclusiveLock */
  get xid(): TransactionId { return this.$m.getU32(this.$o); }
  set xid(v: TransactionId) { this.$m.setU32(this.$o, v); }
  /** DB containing table */
  get dbOid(): Oid { return this.$m.getU32(this.$o + 4); }
  set dbOid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** OID of table */
  get relOid(): Oid { return this.$m.getU32(this.$o + 8); }
  set relOid(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  static of(p: any): xl_standby_lock { return p === null || p.constructor === xl_standby_lock ? p : p.$m !== undefined ? new xl_standby_lock(p.$m, p.$o) : asView(xl_standby_lock, p); }
  static at(p: Ptr, i: number): xl_standby_lock { return new xl_standby_lock(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): xl_standby_lock { return new xl_standby_lock(p.$m, p.$o + n); }
  static alloc(n: number = 12): xl_standby_lock { const o = reserve(n); return new xl_standby_lock(reserved, o); }
  static palloc(n: number = 12): xl_standby_lock { const o = allocator.take(allocator.current(), n); return new xl_standby_lock(reserved, o); }
  static $size = 12;
}

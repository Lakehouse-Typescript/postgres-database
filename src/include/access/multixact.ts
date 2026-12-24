import { Mem, Ptr, View, allocator, asView, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { MultiXactId, MultiXactOffset, TransactionId } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export const InvalidMultiXactId = 0;
export const XLOG_MULTIXACT_ZERO_OFF_PAGE = 0;
export const XLOG_MULTIXACT_ZERO_MEM_PAGE = 16;
export const XLOG_MULTIXACT_CREATE_ID = 32;
export const XLOG_MULTIXACT_TRUNCATE_ID = 48;
export const MaxMultiXactId = 4294967295;
export const FirstMultiXactId = 1;
export const SizeOfMultiXactCreate = 20;
export const SizeOfMultiXactTruncate = 16;

/**
 * Possible multixact lock modes ("status").  The first four modes are for
 * tuple locks (FOR KEY SHARE, FOR SHARE, FOR NO KEY UPDATE, FOR UPDATE); the
 * next two are used for update and delete modes.
 */

export const MultiXactStatusForKeyShare: number = 0;
export const MultiXactStatusForShare: number = 1;
export const MultiXactStatusForNoKeyUpdate: number = 2;
export const MultiXactStatusForUpdate: number = 3;
export const MultiXactStatusNoKeyUpdate: number = 4;
export const MultiXactStatusUpdate: number = 5;
export type MultiXactStatus = number;

export class MultiXactMember extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get xid(): TransactionId { return this.$m.getU32(this.$o); }
  set xid(v: TransactionId) { this.$m.setU32(this.$o, v); }
  get status(): MultiXactStatus { return this.$m.getI32(this.$o + 4); }
  set status(v: MultiXactStatus) { this.$m.setI32(this.$o + 4, v); }
  static of(p: any): MultiXactMember { return p === null || p.constructor === MultiXactMember ? p : p.$m !== undefined ? new MultiXactMember(p.$m, p.$o) : asView(MultiXactMember, p); }
  static at(p: Ptr, i: number): MultiXactMember { return new MultiXactMember(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): MultiXactMember { return new MultiXactMember(p.$m, p.$o + n); }
  static alloc(n: number = 8): MultiXactMember { const o = reserve(n); return new MultiXactMember(reserved, o); }
  static palloc(n: number = 8): MultiXactMember { const o = allocator.take(allocator.current(), n); return new MultiXactMember(reserved, o); }
  static $size = 8;
}

export class xl_multixact_create extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** new MultiXact's ID */
  get mid(): MultiXactId { return this.$m.getU32(this.$o); }
  set mid(v: MultiXactId) { this.$m.setU32(this.$o, v); }
  /** its starting offset in members file */
  get moff(): MultiXactOffset { return this.$m.getUn64(this.$o + 8); }
  set moff(v: MultiXactOffset) { this.$m.setUn64(this.$o + 8, v); }
  /** number of member XIDs */
  get nmembers(): number { return this.$m.getI32(this.$o + 16); }
  set nmembers(v: number) { this.$m.setI32(this.$o + 16, v); }
  get members(): MultiXactMember { return new MultiXactMember(this.$m, this.$o + 20); }
  set members(v: MultiXactMember) { setArr(this.members, v, -1); }
  static of(p: any): xl_multixact_create { return p === null || p.constructor === xl_multixact_create ? p : p.$m !== undefined ? new xl_multixact_create(p.$m, p.$o) : asView(xl_multixact_create, p); }
  static at(p: Ptr, i: number): xl_multixact_create { return new xl_multixact_create(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): xl_multixact_create { return new xl_multixact_create(p.$m, p.$o + n); }
  static alloc(n: number = 24): xl_multixact_create { const o = reserve(n); return new xl_multixact_create(reserved, o); }
  static palloc(n: number = 24): xl_multixact_create { const o = allocator.take(allocator.current(), n); return new xl_multixact_create(reserved, o); }
  static $size = 24;
}

export class xl_multixact_truncate extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get oldestMultiDB(): Oid { return this.$m.getU32(this.$o); }
  set oldestMultiDB(v: Oid) { this.$m.setU32(this.$o, v); }
  get oldestMulti(): MultiXactId { return this.$m.getU32(this.$o + 4); }
  set oldestMulti(v: MultiXactId) { this.$m.setU32(this.$o + 4, v); }
  get oldestOffset(): MultiXactOffset { return this.$m.getUn64(this.$o + 8); }
  set oldestOffset(v: MultiXactOffset) { this.$m.setUn64(this.$o + 8, v); }
  static of(p: any): xl_multixact_truncate { return p === null || p.constructor === xl_multixact_truncate ? p : p.$m !== undefined ? new xl_multixact_truncate(p.$m, p.$o) : asView(xl_multixact_truncate, p); }
  static at(p: Ptr, i: number): xl_multixact_truncate { return new xl_multixact_truncate(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): xl_multixact_truncate { return new xl_multixact_truncate(p.$m, p.$o + n); }
  static alloc(n: number = 16): xl_multixact_truncate { const o = reserve(n); return new xl_multixact_truncate(reserved, o); }
  static palloc(n: number = 16): xl_multixact_truncate { const o = allocator.take(allocator.current(), n); return new xl_multixact_truncate(reserved, o); }
  static $size = 16;
}

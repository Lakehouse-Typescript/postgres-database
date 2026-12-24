import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { TransactionId } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export const CLOG_ZEROPAGE = 0;
export const CLOG_TRUNCATE = 16;
export const TRANSACTION_STATUS_COMMITTED = 1;
export const TRANSACTION_STATUS_SUB_COMMITTED = 3;
export const TRANSACTION_STATUS_ABORTED = 2;
export const TRANSACTION_STATUS_IN_PROGRESS = 0;
export type XidStatus = number;

export class xl_clog_truncate extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get pageno(): bigint { return this.$m.getI64(this.$o); }
  set pageno(v: bigint) { this.$m.setI64(this.$o, v); }
  get oldestXact(): TransactionId { return this.$m.getU32(this.$o + 8); }
  set oldestXact(v: TransactionId) { this.$m.setU32(this.$o + 8, v); }
  get oldestXactDb(): Oid { return this.$m.getU32(this.$o + 12); }
  set oldestXactDb(v: Oid) { this.$m.setU32(this.$o + 12, v); }
  static of(p: any): xl_clog_truncate { return p === null || p.constructor === xl_clog_truncate ? p : p.$m !== undefined ? new xl_clog_truncate(p.$m, p.$o) : asView(xl_clog_truncate, p); }
  static at(p: Ptr, i: number): xl_clog_truncate { return new xl_clog_truncate(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): xl_clog_truncate { return new xl_clog_truncate(p.$m, p.$o + n); }
  static alloc(n: number = 16): xl_clog_truncate { const o = reserve(n); return new xl_clog_truncate(reserved, o); }
  static palloc(n: number = 16): xl_clog_truncate { const o = allocator.take(allocator.current(), n); return new xl_clog_truncate(reserved, o); }
  static $size = 16;
}

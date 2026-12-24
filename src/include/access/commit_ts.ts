import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { TransactionId } from '../c.ts';

export const COMMIT_TS_ZEROPAGE = 0;
export const COMMIT_TS_TRUNCATE = 16;
export const SizeOfCommitTsTruncate = 12;

export class xl_commit_ts_truncate extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get pageno(): bigint { return this.$m.getI64(this.$o); }
  set pageno(v: bigint) { this.$m.setI64(this.$o, v); }
  get oldestXid(): TransactionId { return this.$m.getU32(this.$o + 8); }
  set oldestXid(v: TransactionId) { this.$m.setU32(this.$o + 8, v); }
  static of(p: any): xl_commit_ts_truncate { return p === null || p.constructor === xl_commit_ts_truncate ? p : p.$m !== undefined ? new xl_commit_ts_truncate(p.$m, p.$o) : asView(xl_commit_ts_truncate, p); }
  static at(p: Ptr, i: number): xl_commit_ts_truncate { return new xl_commit_ts_truncate(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): xl_commit_ts_truncate { return new xl_commit_ts_truncate(p.$m, p.$o + n); }
  static alloc(n: number = 16): xl_commit_ts_truncate { const o = reserve(n); return new xl_commit_ts_truncate(reserved, o); }
  static palloc(n: number = 16): xl_commit_ts_truncate { const o = allocator.take(allocator.current(), n); return new xl_commit_ts_truncate(reserved, o); }
  static $size = 16;
}

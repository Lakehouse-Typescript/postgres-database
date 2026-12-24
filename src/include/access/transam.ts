import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { TransactionId } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export const InvalidTransactionId = 0;
export const FirstNormalTransactionId = 3;
export const FrozenTransactionId = 2;
export const MaxTransactionId = 4294967295;
export const BootstrapTransactionId = 1;
export const FirstNormalObjectId = 16384;
export const FirstGenbkiObjectId = 10000;
export const FirstUnpinnedObjectId = 12000;

/**
 * A 64 bit value that contains an epoch and a TransactionId.  This is
 * wrapped in a struct to prevent implicit conversion to/from TransactionId.
 * Not all values represent valid normal XIDs.
 */
export class FullTransactionId extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get value(): bigint { return this.$m.getU64(this.$o); }
  set value(v: bigint) { this.$m.setU64(this.$o, v); }
  static of(p: any): FullTransactionId { return p === null || p.constructor === FullTransactionId ? p : p.$m !== undefined ? new FullTransactionId(p.$m, p.$o) : asView(FullTransactionId, p); }
  static at(p: Ptr, i: number): FullTransactionId { return new FullTransactionId(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): FullTransactionId { return new FullTransactionId(p.$m, p.$o + n); }
  static alloc(n: number = 8): FullTransactionId { const o = reserve(n); return new FullTransactionId(reserved, o); }
  static palloc(n: number = 8): FullTransactionId { const o = allocator.take(allocator.current(), n); return new FullTransactionId(reserved, o); }
  static $size = 8;
}

/**
 * TransamVariables is a data structure in shared memory that is used to track
 * OID and XID assignment state.  For largely historical reasons, there is
 * just one struct with different fields that are protected by different
 * LWLocks.
 *
 * Note: xidWrapLimit and oldestXidDB are not "active" values, but are
 * used just to generate useful messages when xidWarnLimit or xidStopLimit
 * are exceeded.
 */
export class TransamVariablesData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** next OID to assign */
  get nextOid(): Oid { return this.$m.getU32(this.$o); }
  set nextOid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** OIDs available before must do XLOG work */
  get oidCount(): number { return this.$m.getU32(this.$o + 4); }
  set oidCount(v: number) { this.$m.setU32(this.$o + 4, v); }
  /** next XID to assign */
  get nextXid(): FullTransactionId { return new FullTransactionId(this.$m, this.$o + 8); }
  set nextXid(v: FullTransactionId) { this.nextXid.$set(v); }
  /** cluster-wide minimum datfrozenxid */
  get oldestXid(): TransactionId { return this.$m.getU32(this.$o + 16); }
  set oldestXid(v: TransactionId) { this.$m.setU32(this.$o + 16, v); }
  /** start forcing autovacuums here */
  get xidVacLimit(): TransactionId { return this.$m.getU32(this.$o + 20); }
  set xidVacLimit(v: TransactionId) { this.$m.setU32(this.$o + 20, v); }
  /** start complaining here */
  get xidWarnLimit(): TransactionId { return this.$m.getU32(this.$o + 24); }
  set xidWarnLimit(v: TransactionId) { this.$m.setU32(this.$o + 24, v); }
  /** refuse to advance nextXid beyond here */
  get xidStopLimit(): TransactionId { return this.$m.getU32(this.$o + 28); }
  set xidStopLimit(v: TransactionId) { this.$m.setU32(this.$o + 28, v); }
  /** where the world ends */
  get xidWrapLimit(): TransactionId { return this.$m.getU32(this.$o + 32); }
  set xidWrapLimit(v: TransactionId) { this.$m.setU32(this.$o + 32, v); }
  /** database with minimum datfrozenxid */
  get oldestXidDB(): Oid { return this.$m.getU32(this.$o + 36); }
  set oldestXidDB(v: Oid) { this.$m.setU32(this.$o + 36, v); }
  get oldestCommitTsXid(): TransactionId { return this.$m.getU32(this.$o + 40); }
  set oldestCommitTsXid(v: TransactionId) { this.$m.setU32(this.$o + 40, v); }
  get newestCommitTsXid(): TransactionId { return this.$m.getU32(this.$o + 44); }
  set newestCommitTsXid(v: TransactionId) { this.$m.setU32(this.$o + 44, v); }
  get latestCompletedXid(): FullTransactionId { return new FullTransactionId(this.$m, this.$o + 48); }
  set latestCompletedXid(v: FullTransactionId) { this.latestCompletedXid.$set(v); }
  get xactCompletionCount(): bigint { return this.$m.getU64(this.$o + 56); }
  set xactCompletionCount(v: bigint) { this.$m.setU64(this.$o + 56, v); }
  /** oldest it's safe to look up in clog */
  get oldestClogXid(): TransactionId { return this.$m.getU32(this.$o + 64); }
  set oldestClogXid(v: TransactionId) { this.$m.setU32(this.$o + 64, v); }
  static of(p: any): TransamVariablesData { return p === null || p.constructor === TransamVariablesData ? p : p.$m !== undefined ? new TransamVariablesData(p.$m, p.$o) : asView(TransamVariablesData, p); }
  static at(p: Ptr, i: number): TransamVariablesData { return new TransamVariablesData(p.$m, p.$o + i * 72); }
  static from(p: Ptr, n: number): TransamVariablesData { return new TransamVariablesData(p.$m, p.$o + n); }
  static alloc(n: number = 72): TransamVariablesData { const o = reserve(n); return new TransamVariablesData(reserved, o); }
  static palloc(n: number = 72): TransamVariablesData { const o = allocator.take(allocator.current(), n); return new TransamVariablesData(reserved, o); }
  static $size = 72;
}

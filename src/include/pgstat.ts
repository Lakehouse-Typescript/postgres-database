import { instr_time, instr_time$V } from './portability/instr_time.ts';
import { Arr, Layout, Mem, Ptr, Struct, View, allocArray, allocator, arrIn, arrOfArr, asView, bare, copyNested, elemAt, memset, newArray, newArrays, reserve, reserved, setArr, zeroArr } from '../runtime/c.ts';
import type { TimestampTz } from './datatype/timestamp.ts';
import type { Oid } from './postgres_ext.ts';
import type { RelationData } from './utils/rel.ts';

export const PGSTAT_FILE_FORMAT_ID = 27638972;
export const IOOBJECT_NUM_TYPES = 3;
export const IOCONTEXT_NUM_TYPES = 5;
export const IOOP_NUM_TYPES = 8;

/** Types related to counting IO operations */

export const IOOBJECT_RELATION: number = 0;
export const IOOBJECT_TEMP_RELATION: number = 1;
export const IOOBJECT_WAL: number = 2;
export const IOCONTEXT_BULKREAD: number = 0;
export const IOCONTEXT_BULKWRITE: number = 1;
export const IOCONTEXT_INIT: number = 2;
export const IOCONTEXT_NORMAL: number = 3;
export const IOCONTEXT_VACUUM: number = 4;

/**
 * Enumeration of IO operations.
 *
 * This enum categorizes IO operations into two groups, depending on if
 * byte operations are supported.
 *
 * Ensure IOOP_EXTEND is the first and IOOP_WRITE is the last ones in the
 * tracked in bytes group and that the groups stay in that order.
 */

export const IOOP_EVICT: number = 0;
export const IOOP_FSYNC: number = 1;
export const IOOP_HIT: number = 2;
export const IOOP_REUSE: number = 3;
export const IOOP_WRITEBACK: number = 4;
export const IOOP_EXTEND: number = 5;
export const IOOP_READ: number = 6;
export const IOOP_WRITE: number = 7;

/** Values to track the cause of session termination */

export const DISCONNECT_NOT_YET: number = 0;
export const DISCONNECT_NORMAL: number = 1;
export const DISCONNECT_CLIENT_EOF: number = 2;
export const DISCONNECT_FATAL: number = 3;
export const DISCONNECT_KILLED: number = 4;
export const PGSTAT_FETCH_CONSISTENCY_NONE: number = 0;
export const PGSTAT_FETCH_CONSISTENCY_CACHE: number = 1;
export const PGSTAT_FETCH_CONSISTENCY_SNAPSHOT: number = 2;

/** Values for track_functions GUC variable --- order is significant! */

export type TrackFunctionsLevel = number;
export const TRACK_FUNC_OFF: number = 0;
export const TRACK_FUNC_PL: number = 1;
export const TRACK_FUNC_ALL: number = 2;
export type PgStat_Counter = number;
export type IOObject = number;
export type IOContext = number;
export type IOOp = number;
export type SessionEndType = number;
export type PgStat_FetchConsistency = number;

/**
 * PgStat_FunctionCounts  The actual per-function counts kept by a backend
 *
 * Note that the time counters are in instr_time format here.  We convert to
 * microseconds in PgStat_Counter format when flushing out pending statistics.
 */
export class PgStat_FunctionCounts extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get numcalls(): PgStat_Counter { return this.$m.getN64(this.$o); }
  set numcalls(v: PgStat_Counter) { this.$m.setN64(this.$o, v); }
  get total_time(): instr_time { return new instr_time$V(this.$m, this.$o + 8) as any as instr_time; }
  set total_time(v: instr_time) { this.total_time.$set(v); }
  get self_time(): instr_time { return new instr_time$V(this.$m, this.$o + 16) as any as instr_time; }
  set self_time(v: instr_time) { this.self_time.$set(v); }
  static of(p: any): PgStat_FunctionCounts { return p === null || p.constructor === PgStat_FunctionCounts ? p : p.$m !== undefined ? new PgStat_FunctionCounts(p.$m, p.$o) : asView(PgStat_FunctionCounts, p); }
  static at(p: Ptr, i: number): PgStat_FunctionCounts { return new PgStat_FunctionCounts(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): PgStat_FunctionCounts { return new PgStat_FunctionCounts(p.$m, p.$o + n); }
  static alloc(n: number = 24): PgStat_FunctionCounts { const o = reserve(n); return new PgStat_FunctionCounts(reserved, o); }
  static palloc(n: number = 24): PgStat_FunctionCounts { const o = allocator.take(allocator.current(), n); return new PgStat_FunctionCounts(reserved, o); }
  static $size = 24;
}

/** Working state needed to accumulate per-function-call timing statistics. */
export class PgStat_FunctionCallUsage extends Struct {
  fs: PgStat_FunctionCounts = null;
  save_f_total_time: instr_time = new instr_time();
  save_total: instr_time = new instr_time();
  start: instr_time = new instr_time();
  $copy(s: any): void { this.fs = s.fs; this.save_f_total_time.$set(s.save_f_total_time); this.save_total.$set(s.save_total); this.start.$set(s.start); }
  $clear(): void { this.fs = null; this.save_f_total_time.$zero(); this.save_total.$zero(); this.start.$zero(); }
  static at(p: PgStat_FunctionCallUsage, i: number): PgStat_FunctionCallUsage { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["fs", 0, "ptr", 0], ["save_f_total_time", 8, "obj", 0, () => instr_time], ["save_total", 16, "obj", 0, () => instr_time], ["start", 24, "obj", 0, () => instr_time]];
}

/** PgStat_BackendSubEntry  Non-flushed subscription stats. */
export class PgStat_BackendSubEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get apply_error_count(): PgStat_Counter { return this.$m.getN64(this.$o); }
  set apply_error_count(v: PgStat_Counter) { this.$m.setN64(this.$o, v); }
  get sync_seq_error_count(): PgStat_Counter { return this.$m.getN64(this.$o + 8); }
  set sync_seq_error_count(v: PgStat_Counter) { this.$m.setN64(this.$o + 8, v); }
  get sync_table_error_count(): PgStat_Counter { return this.$m.getN64(this.$o + 16); }
  set sync_table_error_count(v: PgStat_Counter) { this.$m.setN64(this.$o + 16, v); }
  conflict_count$at(i: number): PgStat_Counter { return this.$m.getN64(this.$o + 24 + i * 8); }
  conflict_count$put(i: number, v: PgStat_Counter): PgStat_Counter { this.$m.setN64(this.$o + 24 + i * 8, v); return v; }
  get conflict_count(): Arr<PgStat_Counter> { return arrIn(this.$m, this.$o + 24, "n64", 8) as any; }
  set conflict_count(v: Arr<PgStat_Counter>) { setArr(this.conflict_count, v, 8); }
  static of(p: any): PgStat_BackendSubEntry { return p === null || p.constructor === PgStat_BackendSubEntry ? p : p.$m !== undefined ? new PgStat_BackendSubEntry(p.$m, p.$o) : asView(PgStat_BackendSubEntry, p); }
  static at(p: Ptr, i: number): PgStat_BackendSubEntry { return new PgStat_BackendSubEntry(p.$m, p.$o + i * 88); }
  static from(p: Ptr, n: number): PgStat_BackendSubEntry { return new PgStat_BackendSubEntry(p.$m, p.$o + n); }
  static alloc(n: number = 88): PgStat_BackendSubEntry { const o = reserve(n); return new PgStat_BackendSubEntry(reserved, o); }
  static palloc(n: number = 88): PgStat_BackendSubEntry { const o = allocator.take(allocator.current(), n); return new PgStat_BackendSubEntry(reserved, o); }
  static $size = 88;
}

/**
 * PgStat_TableCounts      The actual per-table counts kept by a backend
 *
 * This struct should contain only actual event counters, because we make use
 * of pg_memory_is_all_zeros() to detect whether there are any stats updates
 * to apply.
 *
 * It is a component of PgStat_TableStatus (within-backend state).
 *
 * Note: for a table, tuples_returned is the number of tuples successfully
 * fetched by heap_getnext, while tuples_fetched is the number of tuples
 * successfully fetched by heap_fetch under the control of bitmap indexscans.
 * For an index, tuples_returned is the number of index entries returned by
 * the index AM, while tuples_fetched is the number of tuples successfully
 * fetched by heap_fetch under the control of simple indexscans for this index.
 *
 * tuples_inserted/updated/deleted/hot_updated/newpage_updated count attempted
 * actions, regardless of whether the transaction committed.  delta_live_tuples,
 * delta_dead_tuples, and changed_tuples are set depending on commit or abort.
 * Note that delta_live_tuples and delta_dead_tuples can be negative!
 */
export class PgStat_TableCounts extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get numscans(): PgStat_Counter { return this.$m.getN64(this.$o); }
  set numscans(v: PgStat_Counter) { this.$m.setN64(this.$o, v); }
  get tuples_returned(): PgStat_Counter { return this.$m.getN64(this.$o + 8); }
  set tuples_returned(v: PgStat_Counter) { this.$m.setN64(this.$o + 8, v); }
  get tuples_fetched(): PgStat_Counter { return this.$m.getN64(this.$o + 16); }
  set tuples_fetched(v: PgStat_Counter) { this.$m.setN64(this.$o + 16, v); }
  get tuples_inserted(): PgStat_Counter { return this.$m.getN64(this.$o + 24); }
  set tuples_inserted(v: PgStat_Counter) { this.$m.setN64(this.$o + 24, v); }
  get tuples_updated(): PgStat_Counter { return this.$m.getN64(this.$o + 32); }
  set tuples_updated(v: PgStat_Counter) { this.$m.setN64(this.$o + 32, v); }
  get tuples_deleted(): PgStat_Counter { return this.$m.getN64(this.$o + 40); }
  set tuples_deleted(v: PgStat_Counter) { this.$m.setN64(this.$o + 40, v); }
  get tuples_hot_updated(): PgStat_Counter { return this.$m.getN64(this.$o + 48); }
  set tuples_hot_updated(v: PgStat_Counter) { this.$m.setN64(this.$o + 48, v); }
  get tuples_newpage_updated(): PgStat_Counter { return this.$m.getN64(this.$o + 56); }
  set tuples_newpage_updated(v: PgStat_Counter) { this.$m.setN64(this.$o + 56, v); }
  get truncdropped(): boolean { return this.$m.getBool(this.$o + 64); }
  set truncdropped(v: boolean) { this.$m.setBool(this.$o + 64, v); }
  get delta_live_tuples(): PgStat_Counter { return this.$m.getN64(this.$o + 72); }
  set delta_live_tuples(v: PgStat_Counter) { this.$m.setN64(this.$o + 72, v); }
  get delta_dead_tuples(): PgStat_Counter { return this.$m.getN64(this.$o + 80); }
  set delta_dead_tuples(v: PgStat_Counter) { this.$m.setN64(this.$o + 80, v); }
  get changed_tuples(): PgStat_Counter { return this.$m.getN64(this.$o + 88); }
  set changed_tuples(v: PgStat_Counter) { this.$m.setN64(this.$o + 88, v); }
  get blocks_fetched(): PgStat_Counter { return this.$m.getN64(this.$o + 96); }
  set blocks_fetched(v: PgStat_Counter) { this.$m.setN64(this.$o + 96, v); }
  get blocks_hit(): PgStat_Counter { return this.$m.getN64(this.$o + 104); }
  set blocks_hit(v: PgStat_Counter) { this.$m.setN64(this.$o + 104, v); }
  static of(p: any): PgStat_TableCounts { return p === null || p.constructor === PgStat_TableCounts ? p : p.$m !== undefined ? new PgStat_TableCounts(p.$m, p.$o) : asView(PgStat_TableCounts, p); }
  static at(p: Ptr, i: number): PgStat_TableCounts { return new PgStat_TableCounts(p.$m, p.$o + i * 112); }
  static from(p: Ptr, n: number): PgStat_TableCounts { return new PgStat_TableCounts(p.$m, p.$o + n); }
  static alloc(n: number = 112): PgStat_TableCounts { const o = reserve(n); return new PgStat_TableCounts(reserved, o); }
  static palloc(n: number = 112): PgStat_TableCounts { const o = allocator.take(allocator.current(), n); return new PgStat_TableCounts(reserved, o); }
  static $size = 112;
}

/**
 * PgStat_TableStatus      Per-table status within a backend
 *
 * Many of the event counters are nontransactional, ie, we count events
 * in committed and aborted transactions alike.  For these, we just count
 * directly in the PgStat_TableStatus.  However, delta_live_tuples,
 * delta_dead_tuples, and changed_tuples must be derived from event counts
 * with awareness of whether the transaction or subtransaction committed or
 * aborted.  Hence, we also keep a stack of per-(sub)transaction status
 * records for every table modified in the current transaction.  At commit
 * or abort, we propagate tuples_inserted/updated/deleted up to the
 * parent subtransaction level, or out to the parent PgStat_TableStatus,
 * as appropriate.
 */
export class PgStat_TableStatus extends Struct {
  /** table's OID */
  id: Oid = 0;
  /** is it a shared catalog? */
  shared: boolean = false;
  /** lowest subxact's counts */
  trans: PgStat_TableXactStatus = null;
  /** event counts to be sent */
  counts: PgStat_TableCounts = PgStat_TableCounts.alloc();
  /** rel that is using this entry */
  relation: RelationData = null;
  $copy(s: any): void { this.id = s.id; this.shared = s.shared; this.trans = s.trans; this.counts.$set(s.counts); this.relation = s.relation; }
  $clear(): void { this.id = 0; this.shared = false; this.trans = null; memset(this.counts, 0, PgStat_TableCounts.$size); this.relation = null; }
  static at(p: PgStat_TableStatus, i: number): PgStat_TableStatus { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["id", 0, "u32", 0], ["shared", 4, "bool", 0], ["trans", 8, "ptr", 0], ["counts", 16, "mem", 0, () => PgStat_TableCounts], ["relation", 128, "ptr", 0]];
}

/** PgStat_TableXactStatus    Per-table, per-subtransaction status */
export class PgStat_TableXactStatus extends Struct {
  /** tuples inserted in (sub)xact */
  tuples_inserted: PgStat_Counter = 0;
  /** tuples updated in (sub)xact */
  tuples_updated: PgStat_Counter = 0;
  /** tuples deleted in (sub)xact */
  tuples_deleted: PgStat_Counter = 0;
  truncdropped: boolean = false;
  inserted_pre_truncdrop: PgStat_Counter = 0;
  updated_pre_truncdrop: PgStat_Counter = 0;
  deleted_pre_truncdrop: PgStat_Counter = 0;
  /** subtransaction nest level */
  nest_level: number = 0;
  /** next higher subxact if any */
  upper: PgStat_TableXactStatus = null;
  /** per-table status */
  parent: PgStat_TableStatus = null;
  /** next of same subxact */
  next: PgStat_TableXactStatus = null;
  $copy(s: any): void { this.tuples_inserted = s.tuples_inserted; this.tuples_updated = s.tuples_updated; this.tuples_deleted = s.tuples_deleted; this.truncdropped = s.truncdropped; this.inserted_pre_truncdrop = s.inserted_pre_truncdrop; this.updated_pre_truncdrop = s.updated_pre_truncdrop; this.deleted_pre_truncdrop = s.deleted_pre_truncdrop; this.nest_level = s.nest_level; this.upper = s.upper; this.parent = s.parent; this.next = s.next; }
  $clear(): void { this.tuples_inserted = 0; this.tuples_updated = 0; this.tuples_deleted = 0; this.truncdropped = false; this.inserted_pre_truncdrop = 0; this.updated_pre_truncdrop = 0; this.deleted_pre_truncdrop = 0; this.nest_level = 0; this.upper = null; this.parent = null; this.next = null; }
  static at(p: PgStat_TableXactStatus, i: number): PgStat_TableXactStatus { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["tuples_inserted", 0, "n64", 0], ["tuples_updated", 8, "n64", 0], ["tuples_deleted", 16, "n64", 0], ["truncdropped", 24, "bool", 0], ["inserted_pre_truncdrop", 32, "n64", 0], ["updated_pre_truncdrop", 40, "n64", 0], ["deleted_pre_truncdrop", 48, "n64", 0], ["nest_level", 56, "i32", 0], ["upper", 64, "ptr", 0], ["parent", 72, "ptr", 0], ["next", 80, "ptr", 0]];
}

export class PgStat_ArchiverStats extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** archival successes */
  get archived_count(): PgStat_Counter { return this.$m.getN64(this.$o); }
  set archived_count(v: PgStat_Counter) { this.$m.setN64(this.$o, v); }
  last_archived_wal$at(i: number): number { return this.$m.getI8(this.$o + 8 + i); }
  last_archived_wal$put(i: number, v: number): number { this.$m.setI8(this.$o + 8 + i, v); return v; }
  get last_archived_wal(): Ptr { return new Ptr(this.$m, this.$o + 8); }
  set last_archived_wal(v: Ptr) { setArr(this.last_archived_wal, v, 41); }
  /** last archival success time */
  get last_archived_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 56); }
  set last_archived_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 56, v); }
  /** failed archival attempts */
  get failed_count(): PgStat_Counter { return this.$m.getN64(this.$o + 64); }
  set failed_count(v: PgStat_Counter) { this.$m.setN64(this.$o + 64, v); }
  last_failed_wal$at(i: number): number { return this.$m.getI8(this.$o + 72 + i); }
  last_failed_wal$put(i: number, v: number): number { this.$m.setI8(this.$o + 72 + i, v); return v; }
  get last_failed_wal(): Ptr { return new Ptr(this.$m, this.$o + 72); }
  set last_failed_wal(v: Ptr) { setArr(this.last_failed_wal, v, 41); }
  /** last archival failure time */
  get last_failed_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 120); }
  set last_failed_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 120, v); }
  get stat_reset_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 128); }
  set stat_reset_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 128, v); }
  static of(p: any): PgStat_ArchiverStats { return p === null || p.constructor === PgStat_ArchiverStats ? p : p.$m !== undefined ? new PgStat_ArchiverStats(p.$m, p.$o) : asView(PgStat_ArchiverStats, p); }
  static at(p: Ptr, i: number): PgStat_ArchiverStats { return new PgStat_ArchiverStats(p.$m, p.$o + i * 136); }
  static from(p: Ptr, n: number): PgStat_ArchiverStats { return new PgStat_ArchiverStats(p.$m, p.$o + n); }
  static alloc(n: number = 136): PgStat_ArchiverStats { const o = reserve(n); return new PgStat_ArchiverStats(reserved, o); }
  static palloc(n: number = 136): PgStat_ArchiverStats { const o = allocator.take(allocator.current(), n); return new PgStat_ArchiverStats(reserved, o); }
  static $size = 136;
}

/**
 * PgStat_BgWriterStats      Background Writer statistics
 *
 * This struct should contain only actual event counters, because we make use
 * of pg_memory_is_all_zeros() to detect whether there are any stats updates
 * to apply.
 */
export class PgStat_BgWriterStats extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get buf_written_clean(): PgStat_Counter { return this.$m.getN64(this.$o); }
  set buf_written_clean(v: PgStat_Counter) { this.$m.setN64(this.$o, v); }
  get maxwritten_clean(): PgStat_Counter { return this.$m.getN64(this.$o + 8); }
  set maxwritten_clean(v: PgStat_Counter) { this.$m.setN64(this.$o + 8, v); }
  get buf_alloc(): PgStat_Counter { return this.$m.getN64(this.$o + 16); }
  set buf_alloc(v: PgStat_Counter) { this.$m.setN64(this.$o + 16, v); }
  get stat_reset_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 24); }
  set stat_reset_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 24, v); }
  static of(p: any): PgStat_BgWriterStats { return p === null || p.constructor === PgStat_BgWriterStats ? p : p.$m !== undefined ? new PgStat_BgWriterStats(p.$m, p.$o) : asView(PgStat_BgWriterStats, p); }
  static at(p: Ptr, i: number): PgStat_BgWriterStats { return new PgStat_BgWriterStats(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): PgStat_BgWriterStats { return new PgStat_BgWriterStats(p.$m, p.$o + n); }
  static alloc(n: number = 32): PgStat_BgWriterStats { const o = reserve(n); return new PgStat_BgWriterStats(reserved, o); }
  static palloc(n: number = 32): PgStat_BgWriterStats { const o = allocator.take(allocator.current(), n); return new PgStat_BgWriterStats(reserved, o); }
  static $size = 32;
}

/**
 * PgStat_CheckpointerStats    Checkpoint statistics
 *
 * This struct should contain only actual event counters, because we make use
 * of pg_memory_is_all_zeros() to detect whether there are any stats updates to
 * apply.
 */
export class PgStat_CheckpointerStats extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get num_timed(): PgStat_Counter { return this.$m.getN64(this.$o); }
  set num_timed(v: PgStat_Counter) { this.$m.setN64(this.$o, v); }
  get num_requested(): PgStat_Counter { return this.$m.getN64(this.$o + 8); }
  set num_requested(v: PgStat_Counter) { this.$m.setN64(this.$o + 8, v); }
  get num_performed(): PgStat_Counter { return this.$m.getN64(this.$o + 16); }
  set num_performed(v: PgStat_Counter) { this.$m.setN64(this.$o + 16, v); }
  get restartpoints_timed(): PgStat_Counter { return this.$m.getN64(this.$o + 24); }
  set restartpoints_timed(v: PgStat_Counter) { this.$m.setN64(this.$o + 24, v); }
  get restartpoints_requested(): PgStat_Counter { return this.$m.getN64(this.$o + 32); }
  set restartpoints_requested(v: PgStat_Counter) { this.$m.setN64(this.$o + 32, v); }
  get restartpoints_performed(): PgStat_Counter { return this.$m.getN64(this.$o + 40); }
  set restartpoints_performed(v: PgStat_Counter) { this.$m.setN64(this.$o + 40, v); }
  /** times in milliseconds */
  get write_time(): PgStat_Counter { return this.$m.getN64(this.$o + 48); }
  set write_time(v: PgStat_Counter) { this.$m.setN64(this.$o + 48, v); }
  get sync_time(): PgStat_Counter { return this.$m.getN64(this.$o + 56); }
  set sync_time(v: PgStat_Counter) { this.$m.setN64(this.$o + 56, v); }
  get buffers_written(): PgStat_Counter { return this.$m.getN64(this.$o + 64); }
  set buffers_written(v: PgStat_Counter) { this.$m.setN64(this.$o + 64, v); }
  get slru_written(): PgStat_Counter { return this.$m.getN64(this.$o + 72); }
  set slru_written(v: PgStat_Counter) { this.$m.setN64(this.$o + 72, v); }
  get stat_reset_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 80); }
  set stat_reset_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 80, v); }
  static of(p: any): PgStat_CheckpointerStats { return p === null || p.constructor === PgStat_CheckpointerStats ? p : p.$m !== undefined ? new PgStat_CheckpointerStats(p.$m, p.$o) : asView(PgStat_CheckpointerStats, p); }
  static at(p: Ptr, i: number): PgStat_CheckpointerStats { return new PgStat_CheckpointerStats(p.$m, p.$o + i * 88); }
  static from(p: Ptr, n: number): PgStat_CheckpointerStats { return new PgStat_CheckpointerStats(p.$m, p.$o + n); }
  static alloc(n: number = 88): PgStat_CheckpointerStats { const o = reserve(n); return new PgStat_CheckpointerStats(reserved, o); }
  static palloc(n: number = 88): PgStat_CheckpointerStats { const o = allocator.take(allocator.current(), n); return new PgStat_CheckpointerStats(reserved, o); }
  static $size = 88;
}

export class PgStat_BktypeIO extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  bytes$at(i: number, j: number, k: number): PgStat_Counter { return this.$m.getN64(this.$o + ((i * 5 + j) * 8 + k) * 8); }
  bytes$put(i: number, j: number, k: number, v: PgStat_Counter): PgStat_Counter { this.$m.setN64(this.$o + ((i * 5 + j) * 8 + k) * 8, v); return v; }
  get bytes(): Arr<Arr<Arr<PgStat_Counter>>> { return arrOfArr(this, 0, [3,5,8], "n64") as any; }
  set bytes(v: Arr<Arr<Arr<PgStat_Counter>>>) { setArr(this.bytes, v, 3); }
  counts$at(i: number, j: number, k: number): PgStat_Counter { return this.$m.getN64(this.$o + 960 + ((i * 5 + j) * 8 + k) * 8); }
  counts$put(i: number, j: number, k: number, v: PgStat_Counter): PgStat_Counter { this.$m.setN64(this.$o + 960 + ((i * 5 + j) * 8 + k) * 8, v); return v; }
  get counts(): Arr<Arr<Arr<PgStat_Counter>>> { return arrOfArr(this, 960, [3,5,8], "n64") as any; }
  set counts(v: Arr<Arr<Arr<PgStat_Counter>>>) { setArr(this.counts, v, 3); }
  times$at(i: number, j: number, k: number): PgStat_Counter { return this.$m.getN64(this.$o + 1920 + ((i * 5 + j) * 8 + k) * 8); }
  times$put(i: number, j: number, k: number, v: PgStat_Counter): PgStat_Counter { this.$m.setN64(this.$o + 1920 + ((i * 5 + j) * 8 + k) * 8, v); return v; }
  get times(): Arr<Arr<Arr<PgStat_Counter>>> { return arrOfArr(this, 1920, [3,5,8], "n64") as any; }
  set times(v: Arr<Arr<Arr<PgStat_Counter>>>) { setArr(this.times, v, 3); }
  static of(p: any): PgStat_BktypeIO { return p === null || p.constructor === PgStat_BktypeIO ? p : p.$m !== undefined ? new PgStat_BktypeIO(p.$m, p.$o) : asView(PgStat_BktypeIO, p); }
  static at(p: Ptr, i: number): PgStat_BktypeIO { return new PgStat_BktypeIO(p.$m, p.$o + i * 2880); }
  static from(p: Ptr, n: number): PgStat_BktypeIO { return new PgStat_BktypeIO(p.$m, p.$o + n); }
  static alloc(n: number = 2880): PgStat_BktypeIO { const o = reserve(n); return new PgStat_BktypeIO(reserved, o); }
  static palloc(n: number = 2880): PgStat_BktypeIO { const o = allocator.take(allocator.current(), n); return new PgStat_BktypeIO(reserved, o); }
  static $size = 2880;
}

export class PgStat_PendingIO extends Struct {
  bytes: Arr<Arr<Arr<PgStat_Counter>>> = newArrays(3, () => newArrays(5, () => newArray(8, 0)));
  counts: Arr<Arr<Arr<PgStat_Counter>>> = newArrays(3, () => newArrays(5, () => newArray(8, 0)));
  pending_times: Arr<Arr<instr_time[]>> = newArrays(3, () => newArrays(5, () => allocArray(instr_time, 8)));
  $copy(s: any): void { copyNested(this.bytes, s.bytes); copyNested(this.counts, s.counts); copyNested(this.pending_times, s.pending_times); }
  $clear(): void { zeroArr(this.bytes, "arr", 3, null); zeroArr(this.counts, "arr", 3, null); zeroArr(this.pending_times, "arr", 3, null); }
  static at(p: PgStat_PendingIO, i: number): PgStat_PendingIO { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 2880;
  static $layout: Layout = [["bytes", 0, "arr[]", 3, () => [[3,5,8], "n64"]], ["counts", 960, "arr[]", 3, () => [[3,5,8], "n64"]], ["pending_times", 1920, "arr[]", 3, () => [[3,5,8], instr_time]]];
}

export class PgStat_IO extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get stat_reset_timestamp(): TimestampTz { return this.$m.getI64(this.$o); }
  set stat_reset_timestamp(v: TimestampTz) { this.$m.setI64(this.$o, v); }
  get stats(): PgStat_BktypeIO { return new PgStat_BktypeIO(this.$m, this.$o + 8); }
  set stats(v: PgStat_BktypeIO) { setArr(this.stats, v, 18); }
  static of(p: any): PgStat_IO { return p === null || p.constructor === PgStat_IO ? p : p.$m !== undefined ? new PgStat_IO(p.$m, p.$o) : asView(PgStat_IO, p); }
  static at(p: Ptr, i: number): PgStat_IO { return new PgStat_IO(p.$m, p.$o + i * 51848); }
  static from(p: Ptr, n: number): PgStat_IO { return new PgStat_IO(p.$m, p.$o + n); }
  static alloc(n: number = 51848): PgStat_IO { const o = reserve(n); return new PgStat_IO(reserved, o); }
  static palloc(n: number = 51848): PgStat_IO { const o = allocator.take(allocator.current(), n); return new PgStat_IO(reserved, o); }
  static $size = 51848;
}

export class PgStat_LockEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get waits(): PgStat_Counter { return this.$m.getN64(this.$o); }
  set waits(v: PgStat_Counter) { this.$m.setN64(this.$o, v); }
  /** time in microseconds */
  get wait_time(): PgStat_Counter { return this.$m.getN64(this.$o + 8); }
  set wait_time(v: PgStat_Counter) { this.$m.setN64(this.$o + 8, v); }
  get fastpath_exceeded(): PgStat_Counter { return this.$m.getN64(this.$o + 16); }
  set fastpath_exceeded(v: PgStat_Counter) { this.$m.setN64(this.$o + 16, v); }
  static of(p: any): PgStat_LockEntry { return p === null || p.constructor === PgStat_LockEntry ? p : p.$m !== undefined ? new PgStat_LockEntry(p.$m, p.$o) : asView(PgStat_LockEntry, p); }
  static at(p: Ptr, i: number): PgStat_LockEntry { return new PgStat_LockEntry(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): PgStat_LockEntry { return new PgStat_LockEntry(p.$m, p.$o + n); }
  static alloc(n: number = 24): PgStat_LockEntry { const o = reserve(n); return new PgStat_LockEntry(reserved, o); }
  static palloc(n: number = 24): PgStat_LockEntry { const o = allocator.take(allocator.current(), n); return new PgStat_LockEntry(reserved, o); }
  static $size = 24;
}

export class PgStat_PendingLock extends Struct {
  stats: PgStat_LockEntry = PgStat_LockEntry.array(12);
  $copy(s: any): void { setArr(this.stats, s.stats, 12); }
  $clear(): void { zeroArr(this.stats, "mem", 12, null); }
  static at(p: PgStat_PendingLock, i: number): PgStat_PendingLock { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 288;
  static $layout: Layout = [["stats", 0, "mem[]", 12, () => PgStat_LockEntry]];
}

export class PgStat_Lock extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get stat_reset_timestamp(): TimestampTz { return this.$m.getI64(this.$o); }
  set stat_reset_timestamp(v: TimestampTz) { this.$m.setI64(this.$o, v); }
  get stats(): PgStat_LockEntry { return new PgStat_LockEntry(this.$m, this.$o + 8); }
  set stats(v: PgStat_LockEntry) { setArr(this.stats, v, 12); }
  static of(p: any): PgStat_Lock { return p === null || p.constructor === PgStat_Lock ? p : p.$m !== undefined ? new PgStat_Lock(p.$m, p.$o) : asView(PgStat_Lock, p); }
  static at(p: Ptr, i: number): PgStat_Lock { return new PgStat_Lock(p.$m, p.$o + i * 296); }
  static from(p: Ptr, n: number): PgStat_Lock { return new PgStat_Lock(p.$m, p.$o + n); }
  static alloc(n: number = 296): PgStat_Lock { const o = reserve(n); return new PgStat_Lock(reserved, o); }
  static palloc(n: number = 296): PgStat_Lock { const o = allocator.take(allocator.current(), n); return new PgStat_Lock(reserved, o); }
  static $size = 296;
}

export class PgStat_StatDBEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get xact_commit(): PgStat_Counter { return this.$m.getN64(this.$o); }
  set xact_commit(v: PgStat_Counter) { this.$m.setN64(this.$o, v); }
  get xact_rollback(): PgStat_Counter { return this.$m.getN64(this.$o + 8); }
  set xact_rollback(v: PgStat_Counter) { this.$m.setN64(this.$o + 8, v); }
  get blocks_fetched(): PgStat_Counter { return this.$m.getN64(this.$o + 16); }
  set blocks_fetched(v: PgStat_Counter) { this.$m.setN64(this.$o + 16, v); }
  get blocks_hit(): PgStat_Counter { return this.$m.getN64(this.$o + 24); }
  set blocks_hit(v: PgStat_Counter) { this.$m.setN64(this.$o + 24, v); }
  get tuples_returned(): PgStat_Counter { return this.$m.getN64(this.$o + 32); }
  set tuples_returned(v: PgStat_Counter) { this.$m.setN64(this.$o + 32, v); }
  get tuples_fetched(): PgStat_Counter { return this.$m.getN64(this.$o + 40); }
  set tuples_fetched(v: PgStat_Counter) { this.$m.setN64(this.$o + 40, v); }
  get tuples_inserted(): PgStat_Counter { return this.$m.getN64(this.$o + 48); }
  set tuples_inserted(v: PgStat_Counter) { this.$m.setN64(this.$o + 48, v); }
  get tuples_updated(): PgStat_Counter { return this.$m.getN64(this.$o + 56); }
  set tuples_updated(v: PgStat_Counter) { this.$m.setN64(this.$o + 56, v); }
  get tuples_deleted(): PgStat_Counter { return this.$m.getN64(this.$o + 64); }
  set tuples_deleted(v: PgStat_Counter) { this.$m.setN64(this.$o + 64, v); }
  get last_autovac_time(): TimestampTz { return this.$m.getI64(this.$o + 72); }
  set last_autovac_time(v: TimestampTz) { this.$m.setI64(this.$o + 72, v); }
  get conflict_tablespace(): PgStat_Counter { return this.$m.getN64(this.$o + 80); }
  set conflict_tablespace(v: PgStat_Counter) { this.$m.setN64(this.$o + 80, v); }
  get conflict_lock(): PgStat_Counter { return this.$m.getN64(this.$o + 88); }
  set conflict_lock(v: PgStat_Counter) { this.$m.setN64(this.$o + 88, v); }
  get conflict_snapshot(): PgStat_Counter { return this.$m.getN64(this.$o + 96); }
  set conflict_snapshot(v: PgStat_Counter) { this.$m.setN64(this.$o + 96, v); }
  get conflict_logicalslot(): PgStat_Counter { return this.$m.getN64(this.$o + 104); }
  set conflict_logicalslot(v: PgStat_Counter) { this.$m.setN64(this.$o + 104, v); }
  get conflict_bufferpin(): PgStat_Counter { return this.$m.getN64(this.$o + 112); }
  set conflict_bufferpin(v: PgStat_Counter) { this.$m.setN64(this.$o + 112, v); }
  get conflict_startup_deadlock(): PgStat_Counter { return this.$m.getN64(this.$o + 120); }
  set conflict_startup_deadlock(v: PgStat_Counter) { this.$m.setN64(this.$o + 120, v); }
  get temp_files(): PgStat_Counter { return this.$m.getN64(this.$o + 128); }
  set temp_files(v: PgStat_Counter) { this.$m.setN64(this.$o + 128, v); }
  get temp_bytes(): PgStat_Counter { return this.$m.getN64(this.$o + 136); }
  set temp_bytes(v: PgStat_Counter) { this.$m.setN64(this.$o + 136, v); }
  get deadlocks(): PgStat_Counter { return this.$m.getN64(this.$o + 144); }
  set deadlocks(v: PgStat_Counter) { this.$m.setN64(this.$o + 144, v); }
  get checksum_failures(): PgStat_Counter { return this.$m.getN64(this.$o + 152); }
  set checksum_failures(v: PgStat_Counter) { this.$m.setN64(this.$o + 152, v); }
  get last_checksum_failure(): TimestampTz { return this.$m.getI64(this.$o + 160); }
  set last_checksum_failure(v: TimestampTz) { this.$m.setI64(this.$o + 160, v); }
  /** times in microseconds */
  get blk_read_time(): PgStat_Counter { return this.$m.getN64(this.$o + 168); }
  set blk_read_time(v: PgStat_Counter) { this.$m.setN64(this.$o + 168, v); }
  get blk_write_time(): PgStat_Counter { return this.$m.getN64(this.$o + 176); }
  set blk_write_time(v: PgStat_Counter) { this.$m.setN64(this.$o + 176, v); }
  get sessions(): PgStat_Counter { return this.$m.getN64(this.$o + 184); }
  set sessions(v: PgStat_Counter) { this.$m.setN64(this.$o + 184, v); }
  get session_time(): PgStat_Counter { return this.$m.getN64(this.$o + 192); }
  set session_time(v: PgStat_Counter) { this.$m.setN64(this.$o + 192, v); }
  get active_time(): PgStat_Counter { return this.$m.getN64(this.$o + 200); }
  set active_time(v: PgStat_Counter) { this.$m.setN64(this.$o + 200, v); }
  get idle_in_transaction_time(): PgStat_Counter { return this.$m.getN64(this.$o + 208); }
  set idle_in_transaction_time(v: PgStat_Counter) { this.$m.setN64(this.$o + 208, v); }
  get sessions_abandoned(): PgStat_Counter { return this.$m.getN64(this.$o + 216); }
  set sessions_abandoned(v: PgStat_Counter) { this.$m.setN64(this.$o + 216, v); }
  get sessions_fatal(): PgStat_Counter { return this.$m.getN64(this.$o + 224); }
  set sessions_fatal(v: PgStat_Counter) { this.$m.setN64(this.$o + 224, v); }
  get sessions_killed(): PgStat_Counter { return this.$m.getN64(this.$o + 232); }
  set sessions_killed(v: PgStat_Counter) { this.$m.setN64(this.$o + 232, v); }
  get parallel_workers_to_launch(): PgStat_Counter { return this.$m.getN64(this.$o + 240); }
  set parallel_workers_to_launch(v: PgStat_Counter) { this.$m.setN64(this.$o + 240, v); }
  get parallel_workers_launched(): PgStat_Counter { return this.$m.getN64(this.$o + 248); }
  set parallel_workers_launched(v: PgStat_Counter) { this.$m.setN64(this.$o + 248, v); }
  get stat_reset_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 256); }
  set stat_reset_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 256, v); }
  static of(p: any): PgStat_StatDBEntry { return p === null || p.constructor === PgStat_StatDBEntry ? p : p.$m !== undefined ? new PgStat_StatDBEntry(p.$m, p.$o) : asView(PgStat_StatDBEntry, p); }
  static at(p: Ptr, i: number): PgStat_StatDBEntry { return new PgStat_StatDBEntry(p.$m, p.$o + i * 264); }
  static from(p: Ptr, n: number): PgStat_StatDBEntry { return new PgStat_StatDBEntry(p.$m, p.$o + n); }
  static alloc(n: number = 264): PgStat_StatDBEntry { const o = reserve(n); return new PgStat_StatDBEntry(reserved, o); }
  static palloc(n: number = 264): PgStat_StatDBEntry { const o = allocator.take(allocator.current(), n); return new PgStat_StatDBEntry(reserved, o); }
  static $size = 264;
}

export class PgStat_StatFuncEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get numcalls(): PgStat_Counter { return this.$m.getN64(this.$o); }
  set numcalls(v: PgStat_Counter) { this.$m.setN64(this.$o, v); }
  /** times in microseconds */
  get total_time(): PgStat_Counter { return this.$m.getN64(this.$o + 8); }
  set total_time(v: PgStat_Counter) { this.$m.setN64(this.$o + 8, v); }
  get self_time(): PgStat_Counter { return this.$m.getN64(this.$o + 16); }
  set self_time(v: PgStat_Counter) { this.$m.setN64(this.$o + 16, v); }
  get stat_reset_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 24); }
  set stat_reset_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 24, v); }
  static of(p: any): PgStat_StatFuncEntry { return p === null || p.constructor === PgStat_StatFuncEntry ? p : p.$m !== undefined ? new PgStat_StatFuncEntry(p.$m, p.$o) : asView(PgStat_StatFuncEntry, p); }
  static at(p: Ptr, i: number): PgStat_StatFuncEntry { return new PgStat_StatFuncEntry(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): PgStat_StatFuncEntry { return new PgStat_StatFuncEntry(p.$m, p.$o + n); }
  static alloc(n: number = 32): PgStat_StatFuncEntry { const o = reserve(n); return new PgStat_StatFuncEntry(reserved, o); }
  static palloc(n: number = 32): PgStat_StatFuncEntry { const o = allocator.take(allocator.current(), n); return new PgStat_StatFuncEntry(reserved, o); }
  static $size = 32;
}

export class PgStat_StatReplSlotEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get spill_txns(): PgStat_Counter { return this.$m.getN64(this.$o); }
  set spill_txns(v: PgStat_Counter) { this.$m.setN64(this.$o, v); }
  get spill_count(): PgStat_Counter { return this.$m.getN64(this.$o + 8); }
  set spill_count(v: PgStat_Counter) { this.$m.setN64(this.$o + 8, v); }
  get spill_bytes(): PgStat_Counter { return this.$m.getN64(this.$o + 16); }
  set spill_bytes(v: PgStat_Counter) { this.$m.setN64(this.$o + 16, v); }
  get stream_txns(): PgStat_Counter { return this.$m.getN64(this.$o + 24); }
  set stream_txns(v: PgStat_Counter) { this.$m.setN64(this.$o + 24, v); }
  get stream_count(): PgStat_Counter { return this.$m.getN64(this.$o + 32); }
  set stream_count(v: PgStat_Counter) { this.$m.setN64(this.$o + 32, v); }
  get stream_bytes(): PgStat_Counter { return this.$m.getN64(this.$o + 40); }
  set stream_bytes(v: PgStat_Counter) { this.$m.setN64(this.$o + 40, v); }
  get mem_exceeded_count(): PgStat_Counter { return this.$m.getN64(this.$o + 48); }
  set mem_exceeded_count(v: PgStat_Counter) { this.$m.setN64(this.$o + 48, v); }
  get total_txns(): PgStat_Counter { return this.$m.getN64(this.$o + 56); }
  set total_txns(v: PgStat_Counter) { this.$m.setN64(this.$o + 56, v); }
  get total_bytes(): PgStat_Counter { return this.$m.getN64(this.$o + 64); }
  set total_bytes(v: PgStat_Counter) { this.$m.setN64(this.$o + 64, v); }
  get slotsync_skip_count(): PgStat_Counter { return this.$m.getN64(this.$o + 72); }
  set slotsync_skip_count(v: PgStat_Counter) { this.$m.setN64(this.$o + 72, v); }
  get slotsync_last_skip(): TimestampTz { return this.$m.getI64(this.$o + 80); }
  set slotsync_last_skip(v: TimestampTz) { this.$m.setI64(this.$o + 80, v); }
  get stat_reset_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 88); }
  set stat_reset_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 88, v); }
  static of(p: any): PgStat_StatReplSlotEntry { return p === null || p.constructor === PgStat_StatReplSlotEntry ? p : p.$m !== undefined ? new PgStat_StatReplSlotEntry(p.$m, p.$o) : asView(PgStat_StatReplSlotEntry, p); }
  static at(p: Ptr, i: number): PgStat_StatReplSlotEntry { return new PgStat_StatReplSlotEntry(p.$m, p.$o + i * 96); }
  static from(p: Ptr, n: number): PgStat_StatReplSlotEntry { return new PgStat_StatReplSlotEntry(p.$m, p.$o + n); }
  static alloc(n: number = 96): PgStat_StatReplSlotEntry { const o = reserve(n); return new PgStat_StatReplSlotEntry(reserved, o); }
  static palloc(n: number = 96): PgStat_StatReplSlotEntry { const o = allocator.take(allocator.current(), n); return new PgStat_StatReplSlotEntry(reserved, o); }
  static $size = 96;
}

export class PgStat_SLRUStats extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get blocks_zeroed(): PgStat_Counter { return this.$m.getN64(this.$o); }
  set blocks_zeroed(v: PgStat_Counter) { this.$m.setN64(this.$o, v); }
  get blocks_hit(): PgStat_Counter { return this.$m.getN64(this.$o + 8); }
  set blocks_hit(v: PgStat_Counter) { this.$m.setN64(this.$o + 8, v); }
  get blocks_read(): PgStat_Counter { return this.$m.getN64(this.$o + 16); }
  set blocks_read(v: PgStat_Counter) { this.$m.setN64(this.$o + 16, v); }
  get blocks_written(): PgStat_Counter { return this.$m.getN64(this.$o + 24); }
  set blocks_written(v: PgStat_Counter) { this.$m.setN64(this.$o + 24, v); }
  get blocks_exists(): PgStat_Counter { return this.$m.getN64(this.$o + 32); }
  set blocks_exists(v: PgStat_Counter) { this.$m.setN64(this.$o + 32, v); }
  get flush(): PgStat_Counter { return this.$m.getN64(this.$o + 40); }
  set flush(v: PgStat_Counter) { this.$m.setN64(this.$o + 40, v); }
  get truncate(): PgStat_Counter { return this.$m.getN64(this.$o + 48); }
  set truncate(v: PgStat_Counter) { this.$m.setN64(this.$o + 48, v); }
  get stat_reset_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 56); }
  set stat_reset_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 56, v); }
  static of(p: any): PgStat_SLRUStats { return p === null || p.constructor === PgStat_SLRUStats ? p : p.$m !== undefined ? new PgStat_SLRUStats(p.$m, p.$o) : asView(PgStat_SLRUStats, p); }
  static at(p: Ptr, i: number): PgStat_SLRUStats { return new PgStat_SLRUStats(p.$m, p.$o + i * 64); }
  static from(p: Ptr, n: number): PgStat_SLRUStats { return new PgStat_SLRUStats(p.$m, p.$o + n); }
  static alloc(n: number = 64): PgStat_SLRUStats { const o = reserve(n); return new PgStat_SLRUStats(reserved, o); }
  static palloc(n: number = 64): PgStat_SLRUStats { const o = allocator.take(allocator.current(), n); return new PgStat_SLRUStats(reserved, o); }
  static $size = 64;
}

export class PgStat_StatSubEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get apply_error_count(): PgStat_Counter { return this.$m.getN64(this.$o); }
  set apply_error_count(v: PgStat_Counter) { this.$m.setN64(this.$o, v); }
  get sync_seq_error_count(): PgStat_Counter { return this.$m.getN64(this.$o + 8); }
  set sync_seq_error_count(v: PgStat_Counter) { this.$m.setN64(this.$o + 8, v); }
  get sync_table_error_count(): PgStat_Counter { return this.$m.getN64(this.$o + 16); }
  set sync_table_error_count(v: PgStat_Counter) { this.$m.setN64(this.$o + 16, v); }
  conflict_count$at(i: number): PgStat_Counter { return this.$m.getN64(this.$o + 24 + i * 8); }
  conflict_count$put(i: number, v: PgStat_Counter): PgStat_Counter { this.$m.setN64(this.$o + 24 + i * 8, v); return v; }
  get conflict_count(): Arr<PgStat_Counter> { return arrIn(this.$m, this.$o + 24, "n64", 8) as any; }
  set conflict_count(v: Arr<PgStat_Counter>) { setArr(this.conflict_count, v, 8); }
  get stat_reset_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 88); }
  set stat_reset_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 88, v); }
  static of(p: any): PgStat_StatSubEntry { return p === null || p.constructor === PgStat_StatSubEntry ? p : p.$m !== undefined ? new PgStat_StatSubEntry(p.$m, p.$o) : asView(PgStat_StatSubEntry, p); }
  static at(p: Ptr, i: number): PgStat_StatSubEntry { return new PgStat_StatSubEntry(p.$m, p.$o + i * 96); }
  static from(p: Ptr, n: number): PgStat_StatSubEntry { return new PgStat_StatSubEntry(p.$m, p.$o + n); }
  static alloc(n: number = 96): PgStat_StatSubEntry { const o = reserve(n); return new PgStat_StatSubEntry(reserved, o); }
  static palloc(n: number = 96): PgStat_StatSubEntry { const o = allocator.take(allocator.current(), n); return new PgStat_StatSubEntry(reserved, o); }
  static $size = 96;
}

export class PgStat_StatTabEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get numscans(): PgStat_Counter { return this.$m.getN64(this.$o); }
  set numscans(v: PgStat_Counter) { this.$m.setN64(this.$o, v); }
  get lastscan(): TimestampTz { return this.$m.getI64(this.$o + 8); }
  set lastscan(v: TimestampTz) { this.$m.setI64(this.$o + 8, v); }
  get tuples_returned(): PgStat_Counter { return this.$m.getN64(this.$o + 16); }
  set tuples_returned(v: PgStat_Counter) { this.$m.setN64(this.$o + 16, v); }
  get tuples_fetched(): PgStat_Counter { return this.$m.getN64(this.$o + 24); }
  set tuples_fetched(v: PgStat_Counter) { this.$m.setN64(this.$o + 24, v); }
  get tuples_inserted(): PgStat_Counter { return this.$m.getN64(this.$o + 32); }
  set tuples_inserted(v: PgStat_Counter) { this.$m.setN64(this.$o + 32, v); }
  get tuples_updated(): PgStat_Counter { return this.$m.getN64(this.$o + 40); }
  set tuples_updated(v: PgStat_Counter) { this.$m.setN64(this.$o + 40, v); }
  get tuples_deleted(): PgStat_Counter { return this.$m.getN64(this.$o + 48); }
  set tuples_deleted(v: PgStat_Counter) { this.$m.setN64(this.$o + 48, v); }
  get tuples_hot_updated(): PgStat_Counter { return this.$m.getN64(this.$o + 56); }
  set tuples_hot_updated(v: PgStat_Counter) { this.$m.setN64(this.$o + 56, v); }
  get tuples_newpage_updated(): PgStat_Counter { return this.$m.getN64(this.$o + 64); }
  set tuples_newpage_updated(v: PgStat_Counter) { this.$m.setN64(this.$o + 64, v); }
  get live_tuples(): PgStat_Counter { return this.$m.getN64(this.$o + 72); }
  set live_tuples(v: PgStat_Counter) { this.$m.setN64(this.$o + 72, v); }
  get dead_tuples(): PgStat_Counter { return this.$m.getN64(this.$o + 80); }
  set dead_tuples(v: PgStat_Counter) { this.$m.setN64(this.$o + 80, v); }
  get mod_since_analyze(): PgStat_Counter { return this.$m.getN64(this.$o + 88); }
  set mod_since_analyze(v: PgStat_Counter) { this.$m.setN64(this.$o + 88, v); }
  get ins_since_vacuum(): PgStat_Counter { return this.$m.getN64(this.$o + 96); }
  set ins_since_vacuum(v: PgStat_Counter) { this.$m.setN64(this.$o + 96, v); }
  get blocks_fetched(): PgStat_Counter { return this.$m.getN64(this.$o + 104); }
  set blocks_fetched(v: PgStat_Counter) { this.$m.setN64(this.$o + 104, v); }
  get blocks_hit(): PgStat_Counter { return this.$m.getN64(this.$o + 112); }
  set blocks_hit(v: PgStat_Counter) { this.$m.setN64(this.$o + 112, v); }
  /** user initiated vacuum */
  get last_vacuum_time(): TimestampTz { return this.$m.getI64(this.$o + 120); }
  set last_vacuum_time(v: TimestampTz) { this.$m.setI64(this.$o + 120, v); }
  get vacuum_count(): PgStat_Counter { return this.$m.getN64(this.$o + 128); }
  set vacuum_count(v: PgStat_Counter) { this.$m.setN64(this.$o + 128, v); }
  /** autovacuum initiated */
  get last_autovacuum_time(): TimestampTz { return this.$m.getI64(this.$o + 136); }
  set last_autovacuum_time(v: TimestampTz) { this.$m.setI64(this.$o + 136, v); }
  get autovacuum_count(): PgStat_Counter { return this.$m.getN64(this.$o + 144); }
  set autovacuum_count(v: PgStat_Counter) { this.$m.setN64(this.$o + 144, v); }
  /** user initiated */
  get last_analyze_time(): TimestampTz { return this.$m.getI64(this.$o + 152); }
  set last_analyze_time(v: TimestampTz) { this.$m.setI64(this.$o + 152, v); }
  get analyze_count(): PgStat_Counter { return this.$m.getN64(this.$o + 160); }
  set analyze_count(v: PgStat_Counter) { this.$m.setN64(this.$o + 160, v); }
  /** autovacuum initiated */
  get last_autoanalyze_time(): TimestampTz { return this.$m.getI64(this.$o + 168); }
  set last_autoanalyze_time(v: TimestampTz) { this.$m.setI64(this.$o + 168, v); }
  get autoanalyze_count(): PgStat_Counter { return this.$m.getN64(this.$o + 176); }
  set autoanalyze_count(v: PgStat_Counter) { this.$m.setN64(this.$o + 176, v); }
  /** times in milliseconds */
  get total_vacuum_time(): PgStat_Counter { return this.$m.getN64(this.$o + 184); }
  set total_vacuum_time(v: PgStat_Counter) { this.$m.setN64(this.$o + 184, v); }
  get total_autovacuum_time(): PgStat_Counter { return this.$m.getN64(this.$o + 192); }
  set total_autovacuum_time(v: PgStat_Counter) { this.$m.setN64(this.$o + 192, v); }
  get total_analyze_time(): PgStat_Counter { return this.$m.getN64(this.$o + 200); }
  set total_analyze_time(v: PgStat_Counter) { this.$m.setN64(this.$o + 200, v); }
  get total_autoanalyze_time(): PgStat_Counter { return this.$m.getN64(this.$o + 208); }
  set total_autoanalyze_time(v: PgStat_Counter) { this.$m.setN64(this.$o + 208, v); }
  get stat_reset_time(): TimestampTz { return this.$m.getI64(this.$o + 216); }
  set stat_reset_time(v: TimestampTz) { this.$m.setI64(this.$o + 216, v); }
  static of(p: any): PgStat_StatTabEntry { return p === null || p.constructor === PgStat_StatTabEntry ? p : p.$m !== undefined ? new PgStat_StatTabEntry(p.$m, p.$o) : asView(PgStat_StatTabEntry, p); }
  static at(p: Ptr, i: number): PgStat_StatTabEntry { return new PgStat_StatTabEntry(p.$m, p.$o + i * 224); }
  static from(p: Ptr, n: number): PgStat_StatTabEntry { return new PgStat_StatTabEntry(p.$m, p.$o + n); }
  static alloc(n: number = 224): PgStat_StatTabEntry { const o = reserve(n); return new PgStat_StatTabEntry(reserved, o); }
  static palloc(n: number = 224): PgStat_StatTabEntry { const o = allocator.take(allocator.current(), n); return new PgStat_StatTabEntry(reserved, o); }
  static $size = 224;
}

/**
 * PgStat_WalCounters  WAL activity data gathered from WalUsage
 *
 * This stores all the counters and data gathered from WalUsage for WAL
 * activity statistics, separated into its own structure so as this can be
 * shared across multiple Stats structures.
 */
export class PgStat_WalCounters extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get wal_records(): PgStat_Counter { return this.$m.getN64(this.$o); }
  set wal_records(v: PgStat_Counter) { this.$m.setN64(this.$o, v); }
  get wal_fpi(): PgStat_Counter { return this.$m.getN64(this.$o + 8); }
  set wal_fpi(v: PgStat_Counter) { this.$m.setN64(this.$o + 8, v); }
  get wal_bytes(): bigint { return this.$m.getU64(this.$o + 16); }
  set wal_bytes(v: bigint) { this.$m.setU64(this.$o + 16, v); }
  get wal_fpi_bytes(): bigint { return this.$m.getU64(this.$o + 24); }
  set wal_fpi_bytes(v: bigint) { this.$m.setU64(this.$o + 24, v); }
  get wal_buffers_full(): PgStat_Counter { return this.$m.getN64(this.$o + 32); }
  set wal_buffers_full(v: PgStat_Counter) { this.$m.setN64(this.$o + 32, v); }
  static of(p: any): PgStat_WalCounters { return p === null || p.constructor === PgStat_WalCounters ? p : p.$m !== undefined ? new PgStat_WalCounters(p.$m, p.$o) : asView(PgStat_WalCounters, p); }
  static at(p: Ptr, i: number): PgStat_WalCounters { return new PgStat_WalCounters(p.$m, p.$o + i * 40); }
  static from(p: Ptr, n: number): PgStat_WalCounters { return new PgStat_WalCounters(p.$m, p.$o + n); }
  static alloc(n: number = 40): PgStat_WalCounters { const o = reserve(n); return new PgStat_WalCounters(reserved, o); }
  static palloc(n: number = 40): PgStat_WalCounters { const o = allocator.take(allocator.current(), n); return new PgStat_WalCounters(reserved, o); }
  static $size = 40;
}

/** PgStat_WalStats    WAL statistics */
export class PgStat_WalStats extends bare(PgStat_WalCounters) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get stat_reset_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 40); }
  set stat_reset_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 40, v); }
  static of(p: any): PgStat_WalStats { return p === null || p.constructor === PgStat_WalStats ? p : p.$m !== undefined ? new PgStat_WalStats(p.$m, p.$o) : asView(PgStat_WalStats, p); }
  static at(p: Ptr, i: number): PgStat_WalStats { return new PgStat_WalStats(p.$m, p.$o + i * 48); }
  static from(p: Ptr, n: number): PgStat_WalStats { return new PgStat_WalStats(p.$m, p.$o + n); }
  static alloc(n: number = 48): PgStat_WalStats { const o = reserve(n); return new PgStat_WalStats(reserved, o); }
  static palloc(n: number = 48): PgStat_WalStats { const o = allocator.take(allocator.current(), n); return new PgStat_WalStats(reserved, o); }
  static $size = 48;
}

/** PgStat_Backend    Backend statistics */
export class PgStat_Backend extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get stat_reset_timestamp(): TimestampTz { return this.$m.getI64(this.$o); }
  set stat_reset_timestamp(v: TimestampTz) { this.$m.setI64(this.$o, v); }
  get io_stats(): PgStat_BktypeIO { return new PgStat_BktypeIO(this.$m, this.$o + 8); }
  set io_stats(v: PgStat_BktypeIO) { this.io_stats.$set(v); }
  get wal_counters(): PgStat_WalCounters { return new PgStat_WalCounters(this.$m, this.$o + 2888); }
  set wal_counters(v: PgStat_WalCounters) { this.wal_counters.$set(v); }
  static of(p: any): PgStat_Backend { return p === null || p.constructor === PgStat_Backend ? p : p.$m !== undefined ? new PgStat_Backend(p.$m, p.$o) : asView(PgStat_Backend, p); }
  static at(p: Ptr, i: number): PgStat_Backend { return new PgStat_Backend(p.$m, p.$o + i * 2928); }
  static from(p: Ptr, n: number): PgStat_Backend { return new PgStat_Backend(p.$m, p.$o + n); }
  static alloc(n: number = 2928): PgStat_Backend { const o = reserve(n); return new PgStat_Backend(reserved, o); }
  static palloc(n: number = 2928): PgStat_Backend { const o = allocator.take(allocator.current(), n); return new PgStat_Backend(reserved, o); }
  static $size = 2928;
}

/** PgStat_BackendPending  Non-flushed backend stats. */
export class PgStat_BackendPending extends bare(PgStat_PendingIO) {
  constructor() { super(); this.bytes = newArrays(3, () => newArrays(5, () => newArray(8, 0))); this.counts = newArrays(3, () => newArrays(5, () => newArray(8, 0))); this.pending_times = newArrays(3, () => newArrays(5, () => allocArray(instr_time, 8))); }
  $copy(s: any): void { super.$copy(s);  }
  $clear(): void { super.$clear();  }
  static at(p: PgStat_BackendPending, i: number): PgStat_BackendPending { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 2880;
  static $layout: Layout = [];
}

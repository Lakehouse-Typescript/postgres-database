import { pg_atomic_uint32 } from '../port/atomics.ts';
import { FileSet } from '../storage/fileset.ts';
import { PGPROC } from '../storage/proc.ts';
import { Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, getPtr, reserve, reserved, setPtr } from '../../runtime/c.ts';
import type { dsm_segment } from '../../backend/storage/ipc/dsm.ts';
import type { shm_mq_handle } from '../../backend/storage/ipc/shm_mq.ts';
import type { XLogRecPtr } from '../access/xlogdefs.ts';
import type { TransactionId } from '../c.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';
import type { Oid } from '../postgres_ext.ts';
import type { slock_t } from '../storage/s_lock.ts';

/** Different types of worker */

export const WORKERTYPE_UNKNOWN: number = 0;
export const WORKERTYPE_TABLESYNC: number = 1;
export const WORKERTYPE_SEQUENCESYNC: number = 2;
export const WORKERTYPE_APPLY: number = 3;
export const WORKERTYPE_PARALLEL_APPLY: number = 4;

/**
 * State of the transaction in parallel apply worker.
 *
 * The enum values must have the same order as the transaction state
 * transitions.
 */

export const PARALLEL_TRANS_UNKNOWN: number = 0;
export const PARALLEL_TRANS_STARTED: number = 1;
export const PARALLEL_TRANS_FINISHED: number = 2;

/**
 * State of fileset used to communicate changes from leader to parallel
 * apply worker.
 *
 * FS_EMPTY indicates an initial state where the leader doesn't need to use
 * the file to communicate with the parallel apply worker.
 *
 * FS_SERIALIZE_IN_PROGRESS indicates that the leader is serializing changes
 * to the file.
 *
 * FS_SERIALIZE_DONE indicates that the leader has serialized all changes to
 * the file.
 *
 * FS_READY indicates that it is now ok for a parallel apply worker to
 * read the file.
 */

export const FS_EMPTY: number = 0;
export const FS_SERIALIZE_IN_PROGRESS: number = 1;
export const FS_SERIALIZE_DONE: number = 2;
export const FS_READY: number = 3;
export type LogicalRepWorkerType = number;
export type ParallelTransState = number;
export type PartialFileSetState = number;

export class LogicalRepWorker extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get type(): LogicalRepWorkerType { return this.$m.getI32(this.$o); }
  set type(v: LogicalRepWorkerType) { this.$m.setI32(this.$o, v); }
  get launch_time(): TimestampTz { return this.$m.getI64(this.$o + 8); }
  set launch_time(v: TimestampTz) { this.$m.setI64(this.$o + 8, v); }
  get in_use(): boolean { return this.$m.getBool(this.$o + 16); }
  set in_use(v: boolean) { this.$m.setBool(this.$o + 16, v); }
  get generation(): number { return this.$m.getU16(this.$o + 18); }
  set generation(v: number) { this.$m.setU16(this.$o + 18, v); }
  get proc(): PGPROC { return getPtr(this.$m, this.$o + 24, PGPROC) as any; }
  set proc(v: PGPROC) { setPtr(this.$m, this.$o + 24, v); }
  get dbid(): Oid { return this.$m.getU32(this.$o + 32); }
  set dbid(v: Oid) { this.$m.setU32(this.$o + 32, v); }
  get userid(): Oid { return this.$m.getU32(this.$o + 36); }
  set userid(v: Oid) { this.$m.setU32(this.$o + 36, v); }
  get subid(): Oid { return this.$m.getU32(this.$o + 40); }
  set subid(v: Oid) { this.$m.setU32(this.$o + 40, v); }
  get relid(): Oid { return this.$m.getU32(this.$o + 44); }
  set relid(v: Oid) { this.$m.setU32(this.$o + 44, v); }
  get relstate(): number { return this.$m.getI8(this.$o + 48); }
  set relstate(v: number) { this.$m.setI8(this.$o + 48, v); }
  get relstate_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 56); }
  set relstate_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 56, v); }
  get relmutex(): slock_t { return this.$m.getI32(this.$o + 64); }
  set relmutex(v: slock_t) { this.$m.setI32(this.$o + 64, v); }
  get stream_fileset(): FileSet { return getPtr(this.$m, this.$o + 72, FileSet) as any; }
  set stream_fileset(v: FileSet) { setPtr(this.$m, this.$o + 72, v); }
  get leader_pid(): number { return this.$m.getI32(this.$o + 80); }
  set leader_pid(v: number) { this.$m.setI32(this.$o + 80, v); }
  get parallel_apply(): boolean { return this.$m.getBool(this.$o + 84); }
  set parallel_apply(v: boolean) { this.$m.setBool(this.$o + 84, v); }
  get oldest_nonremovable_xid(): TransactionId { return this.$m.getU32(this.$o + 88); }
  set oldest_nonremovable_xid(v: TransactionId) { this.$m.setU32(this.$o + 88, v); }
  get last_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 96); }
  set last_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 96, v); }
  get last_send_time(): TimestampTz { return this.$m.getI64(this.$o + 104); }
  set last_send_time(v: TimestampTz) { this.$m.setI64(this.$o + 104, v); }
  get last_recv_time(): TimestampTz { return this.$m.getI64(this.$o + 112); }
  set last_recv_time(v: TimestampTz) { this.$m.setI64(this.$o + 112, v); }
  get reply_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 120); }
  set reply_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 120, v); }
  get reply_time(): TimestampTz { return this.$m.getI64(this.$o + 128); }
  set reply_time(v: TimestampTz) { this.$m.setI64(this.$o + 128, v); }
  get last_seqsync_start_time(): TimestampTz { return this.$m.getI64(this.$o + 136); }
  set last_seqsync_start_time(v: TimestampTz) { this.$m.setI64(this.$o + 136, v); }
  static of(p: any): LogicalRepWorker { return p === null || p.constructor === LogicalRepWorker ? p : p.$m !== undefined ? new LogicalRepWorker(p.$m, p.$o) : asView(LogicalRepWorker, p); }
  static at(p: Ptr, i: number): LogicalRepWorker { return new LogicalRepWorker(p.$m, p.$o + i * 144); }
  static from(p: Ptr, n: number): LogicalRepWorker { return new LogicalRepWorker(p.$m, p.$o + n); }
  static alloc(n: number = 144): LogicalRepWorker { const o = reserve(n); return new LogicalRepWorker(reserved, o); }
  static palloc(n: number = 144): LogicalRepWorker { const o = allocator.take(allocator.current(), n); return new LogicalRepWorker(reserved, o); }
  static $size = 144;
}

/**
 * Struct for sharing information between leader apply worker and parallel
 * apply workers.
 */
export class ParallelApplyWorkerShared extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get mutex(): slock_t { return this.$m.getI32(this.$o); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o, v); }
  get xid(): TransactionId { return this.$m.getU32(this.$o + 4); }
  set xid(v: TransactionId) { this.$m.setU32(this.$o + 4, v); }
  get xact_state(): ParallelTransState { return this.$m.getI32(this.$o + 8); }
  set xact_state(v: ParallelTransState) { this.$m.setI32(this.$o + 8, v); }
  get logicalrep_worker_generation(): number { return this.$m.getU16(this.$o + 12); }
  set logicalrep_worker_generation(v: number) { this.$m.setU16(this.$o + 12, v); }
  get logicalrep_worker_slot_no(): number { return this.$m.getI32(this.$o + 16); }
  set logicalrep_worker_slot_no(v: number) { this.$m.setI32(this.$o + 16, v); }
  get pending_stream_count(): pg_atomic_uint32 { return new pg_atomic_uint32(this.$m, this.$o + 20); }
  set pending_stream_count(v: pg_atomic_uint32) { this.pending_stream_count.$set(v); }
  get last_commit_end(): XLogRecPtr { return this.$m.getUn64(this.$o + 24); }
  set last_commit_end(v: XLogRecPtr) { this.$m.setUn64(this.$o + 24, v); }
  get fileset_state(): PartialFileSetState { return this.$m.getI32(this.$o + 32); }
  set fileset_state(v: PartialFileSetState) { this.$m.setI32(this.$o + 32, v); }
  get fileset(): FileSet { return new FileSet(this.$m, this.$o + 36); }
  set fileset(v: FileSet) { this.fileset.$set(v); }
  static of(p: any): ParallelApplyWorkerShared { return p === null || p.constructor === ParallelApplyWorkerShared ? p : p.$m !== undefined ? new ParallelApplyWorkerShared(p.$m, p.$o) : asView(ParallelApplyWorkerShared, p); }
  static at(p: Ptr, i: number): ParallelApplyWorkerShared { return new ParallelApplyWorkerShared(p.$m, p.$o + i * 80); }
  static from(p: Ptr, n: number): ParallelApplyWorkerShared { return new ParallelApplyWorkerShared(p.$m, p.$o + n); }
  static alloc(n: number = 80): ParallelApplyWorkerShared { const o = reserve(n); return new ParallelApplyWorkerShared(reserved, o); }
  static palloc(n: number = 80): ParallelApplyWorkerShared { const o = allocator.take(allocator.current(), n); return new ParallelApplyWorkerShared(reserved, o); }
  static $size = 80;
}

/** Information which is used to manage the parallel apply worker. */
export class ParallelApplyWorkerInfo extends Struct {
  mq_handle: shm_mq_handle = null;
  error_mq_handle: shm_mq_handle = null;
  dsm_seg: dsm_segment = null;
  serialize_changes: boolean = false;
  in_use: boolean = false;
  shared: ParallelApplyWorkerShared = null;
  $copy(s: any): void { this.mq_handle = s.mq_handle; this.error_mq_handle = s.error_mq_handle; this.dsm_seg = s.dsm_seg; this.serialize_changes = s.serialize_changes; this.in_use = s.in_use; this.shared = s.shared; }
  $clear(): void { this.mq_handle = null; this.error_mq_handle = null; this.dsm_seg = null; this.serialize_changes = false; this.in_use = false; this.shared = null; }
  static at(p: ParallelApplyWorkerInfo, i: number): ParallelApplyWorkerInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["mq_handle", 0, "ptr", 0], ["error_mq_handle", 8, "ptr", 0], ["dsm_seg", 16, "ptr", 0], ["serialize_changes", 24, "bool", 0], ["in_use", 25, "bool", 0], ["shared", 32, "ptr", 0]];
}

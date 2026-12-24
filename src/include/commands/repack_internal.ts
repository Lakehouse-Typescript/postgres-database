import { ConditionVariable } from '../storage/condition_variable.ts';
import { SharedFileSet } from '../storage/sharedfileset.ts';
import { Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { BufFile } from '../../backend/storage/file/buffile.ts';
import type { XLogRecPtr } from '../access/xlogdefs.ts';
import type { TupleTableSlot } from '../executor/tuptable.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { Oid } from '../postgres_ext.ts';
import type { ProcNumber } from '../storage/procnumber.ts';
import type { slock_t } from '../storage/s_lock.ts';
import type { ResourceOwnerData } from '../utils/resowner.ts';

export const CHANGE_UPDATE_OLD = 117;
export const CHANGE_UPDATE_NEW = 85;
export const CHANGE_DELETE = 100;
export const CHANGE_INSERT = 105;
export const REPACK_ERROR_QUEUE_SIZE = 16384;
export type ConcurrentChangeKind = number;

/**
 * Logical decoding state.
 *
 * The output plugin uses it to store the data changes that it decodes from
 * WAL while the table contents is being copied to a new storage.
 */
export class RepackDecodingState extends Struct {
  relid: Oid = 0;
  change_cxt: MemoryContextData = null;
  slot: TupleTableSlot = null;
  worker_cxt: MemoryContextData = null;
  worker_resowner: ResourceOwnerData = null;
  file: BufFile = null;
  $copy(s: any): void { this.relid = s.relid; this.change_cxt = s.change_cxt; this.slot = s.slot; this.worker_cxt = s.worker_cxt; this.worker_resowner = s.worker_resowner; this.file = s.file; }
  $clear(): void { this.relid = 0; this.change_cxt = null; this.slot = null; this.worker_cxt = null; this.worker_resowner = null; this.file = null; }
  static at(p: RepackDecodingState, i: number): RepackDecodingState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["relid", 0, "u32", 0], ["change_cxt", 8, "ptr", 0], ["slot", 16, "ptr", 0], ["worker_cxt", 24, "ptr", 0], ["worker_resowner", 32, "ptr", 0], ["file", 40, "ptr", 0]];
}

/**
 * Shared memory used for communication between the backend running REPACK and
 * the worker that performs logical decoding of data changes.
 */
export class DecodingWorkerShared extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get initialized(): boolean { return this.$m.getBool(this.$o); }
  set initialized(v: boolean) { this.$m.setBool(this.$o, v); }
  get lsn_upto(): XLogRecPtr { return this.$m.getUn64(this.$o + 8); }
  set lsn_upto(v: XLogRecPtr) { this.$m.setUn64(this.$o + 8, v); }
  get done(): boolean { return this.$m.getBool(this.$o + 16); }
  set done(v: boolean) { this.$m.setBool(this.$o + 16, v); }
  get sfs(): SharedFileSet { return new SharedFileSet(this.$m, this.$o + 20); }
  set sfs(v: SharedFileSet) { this.sfs.$set(v); }
  get last_exported(): number { return this.$m.getI32(this.$o + 72); }
  set last_exported(v: number) { this.$m.setI32(this.$o + 72, v); }
  get mutex(): slock_t { return this.$m.getI32(this.$o + 76); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o + 76, v); }
  get dbid(): Oid { return this.$m.getU32(this.$o + 80); }
  set dbid(v: Oid) { this.$m.setU32(this.$o + 80, v); }
  get roleid(): Oid { return this.$m.getU32(this.$o + 84); }
  set roleid(v: Oid) { this.$m.setU32(this.$o + 84, v); }
  get lock_timeout(): number { return this.$m.getI32(this.$o + 88); }
  set lock_timeout(v: number) { this.$m.setI32(this.$o + 88, v); }
  get transaction_timeout(): number { return this.$m.getI32(this.$o + 92); }
  set transaction_timeout(v: number) { this.$m.setI32(this.$o + 92, v); }
  get temp_file_limit(): number { return this.$m.getI32(this.$o + 96); }
  set temp_file_limit(v: number) { this.$m.setI32(this.$o + 96, v); }
  get relid(): Oid { return this.$m.getU32(this.$o + 100); }
  set relid(v: Oid) { this.$m.setU32(this.$o + 100, v); }
  get cv(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 104); }
  set cv(v: ConditionVariable) { this.cv.$set(v); }
  get backend_pid(): number { return this.$m.getI32(this.$o + 116); }
  set backend_pid(v: number) { this.$m.setI32(this.$o + 116, v); }
  get backend_proc_number(): ProcNumber { return this.$m.getI32(this.$o + 120); }
  set backend_proc_number(v: ProcNumber) { this.$m.setI32(this.$o + 120, v); }
  error_queue$at(i: number): number { return this.$m.getI8(this.$o + 124 + i); }
  error_queue$put(i: number, v: number): number { this.$m.setI8(this.$o + 124 + i, v); return v; }
  get error_queue(): Ptr { return new Ptr(this.$m, this.$o + 124); }
  set error_queue(v: Ptr) { setArr(this.error_queue, v, -1); }
  static of(p: any): DecodingWorkerShared { return p === null || p.constructor === DecodingWorkerShared ? p : p.$m !== undefined ? new DecodingWorkerShared(p.$m, p.$o) : asView(DecodingWorkerShared, p); }
  static at(p: Ptr, i: number): DecodingWorkerShared { return new DecodingWorkerShared(p.$m, p.$o + i * 128); }
  static from(p: Ptr, n: number): DecodingWorkerShared { return new DecodingWorkerShared(p.$m, p.$o + n); }
  static alloc(n: number = 128): DecodingWorkerShared { const o = reserve(n); return new DecodingWorkerShared(reserved, o); }
  static palloc(n: number = 128): DecodingWorkerShared { const o = allocator.take(allocator.current(), n); return new DecodingWorkerShared(reserved, o); }
  static $size = 128;
}

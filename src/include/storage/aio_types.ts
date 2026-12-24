import { RelFileLocator } from './relfilelocator.ts';
import { Layout, Mem, Ptr, Struct, View, allocator, asView, bare, elemAt, memset, reserve, reserved } from '../../runtime/c.ts';
import type { ForkNumber } from '../common/relpath.ts';
import type { BlockNumber } from './block.ts';

/** The status of an AIO operation. */

export const PGAIO_RS_UNKNOWN: number = 0;
export const PGAIO_RS_OK: number = 1;
export const PGAIO_RS_PARTIAL: number = 2;
export const PGAIO_RS_WARNING: number = 3;
export const PGAIO_RS_ERROR: number = 4;
export type PgAioResultStatus = number;

/**
 * A reference to an IO that can be used to wait for the IO (using
 * pgaio_wref_wait()) to complete.
 *
 * These can be passed across process boundaries.
 */
export class PgAioWaitRef extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get aio_index(): number { return this.$m.getU32(this.$o); }
  set aio_index(v: number) { this.$m.setU32(this.$o, v); }
  get generation_upper(): number { return this.$m.getU32(this.$o + 4); }
  set generation_upper(v: number) { this.$m.setU32(this.$o + 4, v); }
  get generation_lower(): number { return this.$m.getU32(this.$o + 8); }
  set generation_lower(v: number) { this.$m.setU32(this.$o + 8, v); }
  static of(p: any): PgAioWaitRef { return p === null || p.constructor === PgAioWaitRef ? p : p.$m !== undefined ? new PgAioWaitRef(p.$m, p.$o) : asView(PgAioWaitRef, p); }
  static at(p: Ptr, i: number): PgAioWaitRef { return new PgAioWaitRef(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): PgAioWaitRef { return new PgAioWaitRef(p.$m, p.$o + n); }
  static alloc(n: number = 12): PgAioWaitRef { const o = reserve(n); return new PgAioWaitRef(reserved, o); }
  static palloc(n: number = 12): PgAioWaitRef { const o = allocator.take(allocator.current(), n); return new PgAioWaitRef(reserved, o); }
  static $size = 12;
}

/**
 * Information identifying what the IO is being performed on.
 *
 * This needs sufficient information to
 *
 * a) Reopen the file for the IO if the IO is executed in a context that
 *    cannot use the FD provided initially (e.g. because the IO is executed in
 *    a worker process).
 *
 * b) Describe the object the IO is performed on in log / error messages.
 */
export class PgAioTargetData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get smgr(): PgAioTargetData_smgr { return new PgAioTargetData_smgr(this.$m, this.$o); }
  set smgr(v: PgAioTargetData_smgr) { this.smgr.$set(v); }
  static of(p: any): PgAioTargetData { return p === null || p.constructor === PgAioTargetData ? p : p.$m !== undefined ? new PgAioTargetData(p.$m, p.$o) : asView(PgAioTargetData, p); }
  static at(p: Ptr, i: number): PgAioTargetData { return new PgAioTargetData(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): PgAioTargetData { return new PgAioTargetData(p.$m, p.$o + n); }
  static alloc(n: number = 24): PgAioTargetData { const o = reserve(n); return new PgAioTargetData(reserved, o); }
  static palloc(n: number = 24): PgAioTargetData { const o = allocator.take(allocator.current(), n); return new PgAioTargetData(reserved, o); }
  static $size = 24;
}

/**
 * Information identifying what the IO is being performed on.
 *
 * This needs sufficient information to
 *
 * a) Reopen the file for the IO if the IO is executed in a context that
 *    cannot use the FD provided initially (e.g. because the IO is executed in
 *    a worker process).
 *
 * b) Describe the object the IO is performed on in log / error messages.
 */
export class PgAioTargetData_smgr extends bare(RelFileLocator) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** blknum relative to begin of reln */
  get blockNum(): BlockNumber { return this.$m.getU32(this.$o + 12); }
  set blockNum(v: BlockNumber) { this.$m.setU32(this.$o + 12, v); }
  get nblocks(): BlockNumber { return this.$m.getU32(this.$o + 16); }
  set nblocks(v: BlockNumber) { this.$m.setU32(this.$o + 16, v); }
  /** don't waste 4 byte for four values */
  get forkNum(): ForkNumber { return (this.$m.getU32(this.$o + 20) >>> 0) & 255; }
  set forkNum(v: ForkNumber) { this.$m.setU32(this.$o + 20, (this.$m.getU32(this.$o + 20) & 4294967040) | ((v & 255) << 0)); }
  /** proc can be inferred by owning AIO */
  get is_temp(): boolean { return ((this.$m.getU32(this.$o + 20) >>> 8) & 1) !== 0; }
  set is_temp(v: boolean) { this.$m.setU32(this.$o + 20, (this.$m.getU32(this.$o + 20) & 4294967039) | ((+v & 1) << 8)); }
  get skip_fsync(): boolean { return ((this.$m.getU32(this.$o + 20) >>> 9) & 1) !== 0; }
  set skip_fsync(v: boolean) { this.$m.setU32(this.$o + 20, (this.$m.getU32(this.$o + 20) & 4294966783) | ((+v & 1) << 9)); }
  static of(p: any): PgAioTargetData_smgr { return p === null || p.constructor === PgAioTargetData_smgr ? p : p.$m !== undefined ? new PgAioTargetData_smgr(p.$m, p.$o) : asView(PgAioTargetData_smgr, p); }
  static at(p: Ptr, i: number): PgAioTargetData_smgr { return new PgAioTargetData_smgr(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): PgAioTargetData_smgr { return new PgAioTargetData_smgr(p.$m, p.$o + n); }
  static alloc(n: number = 24): PgAioTargetData_smgr { const o = reserve(n); return new PgAioTargetData_smgr(reserved, o); }
  static palloc(n: number = 24): PgAioTargetData_smgr { const o = allocator.take(allocator.current(), n); return new PgAioTargetData_smgr(reserved, o); }
  static $size = 24;
}

export class PgAioResult extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get id(): number { return (this.$m.getU32(this.$o) >>> 0) & 63; }
  set id(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 4294967232) | ((v & 63) << 0)); }
  get status(): number { return (this.$m.getU32(this.$o) >>> 6) & 7; }
  set status(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 4294966847) | ((v & 7) << 6)); }
  get error_data(): number { return (this.$m.getU32(this.$o) >>> 9) & 8388607; }
  set error_data(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 511) | ((v & 8388607) << 9)); }
  get result(): number { return this.$m.getI32(this.$o + 4); }
  set result(v: number) { this.$m.setI32(this.$o + 4, v); }
  static of(p: any): PgAioResult { return p === null || p.constructor === PgAioResult ? p : p.$m !== undefined ? new PgAioResult(p.$m, p.$o) : asView(PgAioResult, p); }
  static at(p: Ptr, i: number): PgAioResult { return new PgAioResult(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): PgAioResult { return new PgAioResult(p.$m, p.$o + n); }
  static alloc(n: number = 8): PgAioResult { const o = reserve(n); return new PgAioResult(reserved, o); }
  static palloc(n: number = 8): PgAioResult { const o = allocator.take(allocator.current(), n); return new PgAioResult(reserved, o); }
  static $size = 8;
}

/**
 * Combination of PgAioResult with minimal metadata about the IO.
 *
 * Contains sufficient information to be able, in case the IO [partially]
 * fails, to log/raise an error under control of the IO issuing code.
 */
export class PgAioReturn extends Struct {
  result: PgAioResult = PgAioResult.alloc();
  target_data: PgAioTargetData = PgAioTargetData.alloc();
  $copy(s: any): void { this.result.$set(s.result); this.target_data.$set(s.target_data); }
  $clear(): void { memset(this.result, 0, PgAioResult.$size); memset(this.target_data, 0, PgAioTargetData.$size); }
  static at(p: PgAioReturn, i: number): PgAioReturn { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["result", 0, "mem", 0, () => PgAioResult], ["target_data", 8, "mem", 0, () => PgAioTargetData]];
}

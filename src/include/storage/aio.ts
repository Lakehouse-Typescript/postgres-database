import { Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, reserve, reserved } from '../../runtime/c.ts';
import type { PgAioHandle } from './aio_internal.ts';
import type { PgAioResult, PgAioTargetData } from './aio_types.ts';

export const DEFAULT_IO_METHOD = 0;
export const PGAIO_HANDLE_MAX_CALLBACKS = 4;

/** Enum for io_method GUC. */

export type IoMethod = number;
export const IOMETHOD_SYNC: number = 0;
export const IOMETHOD_WORKER: number = 1;

/** Flags for an IO that can be set with pgaio_io_set_flag(). */

export const PGAIO_HF_REFERENCES_LOCAL: number = 2;
export const PGAIO_HF_SYNCHRONOUS: number = 1;
export const PGAIO_HF_BUFFERED: number = 4;

/**
 * The IO operations supported by the AIO subsystem.
 *
 * This could be in aio_internal.h, as it is not publicly referenced, but
 * PgAioOpData currently *does* need to be public, therefore keeping this
 * public seems to make sense.
 */

export const PGAIO_OP_INVALID: number = 0;
export const PGAIO_OP_READV: number = 1;
export const PGAIO_OP_WRITEV: number = 2;

/**
 * On what is IO being performed?
 *
 * PgAioTargetID specific behaviour should be implemented in
 * aio_target.c.
 */

export const PGAIO_TID_INVALID: number = 0;
export const PGAIO_TID_SMGR: number = 1;

/**
 * IDs for callbacks that can be registered on an IO.
 *
 * Callbacks are identified by an ID rather than a function pointer. There are
 * two main reasons:
 *
 * 1) Memory within PgAioHandle is precious, due to the number of PgAioHandle
 *    structs in pre-allocated shared memory.
 *
 * 2) Due to EXEC_BACKEND function pointers are not necessarily stable between
 *    different backends, therefore function pointers cannot directly be in
 *    shared memory.
 *
 * Without 2), we could fairly easily allow to add new callbacks, by filling a
 * ID->pointer mapping table on demand. In the presence of 2 that's still
 * doable, but harder, because every process has to re-register the pointers
 * so that a local ID->"backend local pointer" mapping can be maintained.
 */

export const PGAIO_HCB_INVALID: number = 0;
export const PGAIO_HCB_MD_READV: number = 1;
export const PGAIO_HCB_SHARED_BUFFER_READV: number = 2;
export const PGAIO_HCB_LOCAL_BUFFER_READV: number = 3;
export type PgAioHandleFlags = number;
export type PgAioOp = number;
export type PgAioHandleCallbackStage = (a0: PgAioHandle, a1: number) => void;
export type PgAioHandleCallbackComplete = (a0: PgAioHandle, a1: PgAioResult, a2: number) => PgAioResult;
export type PgAioHandleCallbackReport = (a0: PgAioResult, a1: PgAioTargetData, a2: number) => void;
export type PgAioHandleCallbackID = number;
export type PgAioTargetID = number;

/**
 * Data necessary for support IO operations (see PgAioOp).
 *
 * NB: Note that the FDs in here may *not* be relied upon for re-issuing
 * requests (e.g. for partial reads/writes or in an IO worker) - the FD might
 * be from another process, or closed since. That's not a problem for staged
 * IOs, as all staged IOs are submitted when closing an FD.
 */
export class PgAioOpData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get read(): PgAioOpData_read { return new PgAioOpData_read(this.$m, this.$o); }
  set read(v: PgAioOpData_read) { this.read.$set(v); }
  get write(): PgAioOpData_write { return new PgAioOpData_write(this.$m, this.$o); }
  set write(v: PgAioOpData_write) { this.write.$set(v); }
  static of(p: any): PgAioOpData { return p === null || p.constructor === PgAioOpData ? p : p.$m !== undefined ? new PgAioOpData(p.$m, p.$o) : asView(PgAioOpData, p); }
  static at(p: Ptr, i: number): PgAioOpData { return new PgAioOpData(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): PgAioOpData { return new PgAioOpData(p.$m, p.$o + n); }
  static alloc(n: number = 16): PgAioOpData { const o = reserve(n); return new PgAioOpData(reserved, o); }
  static palloc(n: number = 16): PgAioOpData { const o = allocator.take(allocator.current(), n); return new PgAioOpData(reserved, o); }
  static $size = 16;
}

/**
 * Data necessary for support IO operations (see PgAioOp).
 *
 * NB: Note that the FDs in here may *not* be relied upon for re-issuing
 * requests (e.g. for partial reads/writes or in an IO worker) - the FD might
 * be from another process, or closed since. That's not a problem for staged
 * IOs, as all staged IOs are submitted when closing an FD.
 */
export class PgAioOpData_read extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get fd(): number { return this.$m.getI32(this.$o); }
  set fd(v: number) { this.$m.setI32(this.$o, v); }
  get iov_length(): number { return this.$m.getU16(this.$o + 4); }
  set iov_length(v: number) { this.$m.setU16(this.$o + 4, v); }
  get offset(): bigint { return this.$m.getU64(this.$o + 8); }
  set offset(v: bigint) { this.$m.setU64(this.$o + 8, v); }
  static of(p: any): PgAioOpData_read { return p === null || p.constructor === PgAioOpData_read ? p : p.$m !== undefined ? new PgAioOpData_read(p.$m, p.$o) : asView(PgAioOpData_read, p); }
  static at(p: Ptr, i: number): PgAioOpData_read { return new PgAioOpData_read(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): PgAioOpData_read { return new PgAioOpData_read(p.$m, p.$o + n); }
  static alloc(n: number = 16): PgAioOpData_read { const o = reserve(n); return new PgAioOpData_read(reserved, o); }
  static palloc(n: number = 16): PgAioOpData_read { const o = allocator.take(allocator.current(), n); return new PgAioOpData_read(reserved, o); }
  static $size = 16;
}

export class PgAioOpData_write extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get fd(): number { return this.$m.getI32(this.$o); }
  set fd(v: number) { this.$m.setI32(this.$o, v); }
  get iov_length(): number { return this.$m.getU16(this.$o + 4); }
  set iov_length(v: number) { this.$m.setU16(this.$o + 4, v); }
  get offset(): bigint { return this.$m.getU64(this.$o + 8); }
  set offset(v: bigint) { this.$m.setU64(this.$o + 8, v); }
  static of(p: any): PgAioOpData_write { return p === null || p.constructor === PgAioOpData_write ? p : p.$m !== undefined ? new PgAioOpData_write(p.$m, p.$o) : asView(PgAioOpData_write, p); }
  static at(p: Ptr, i: number): PgAioOpData_write { return new PgAioOpData_write(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): PgAioOpData_write { return new PgAioOpData_write(p.$m, p.$o + n); }
  static alloc(n: number = 16): PgAioOpData_write { const o = reserve(n); return new PgAioOpData_write(reserved, o); }
  static palloc(n: number = 16): PgAioOpData_write { const o = allocator.take(allocator.current(), n); return new PgAioOpData_write(reserved, o); }
  static $size = 16;
}

/**
 * Information the object that IO is executed on. Mostly callbacks that
 * operate on PgAioTargetData.
 *
 * typedef is in aio_types.h
 */
export class PgAioTargetInfo extends Struct {
  reopen: (a0: PgAioHandle) => void = null;
  describe_identity: (a0: PgAioTargetData) => Ptr = null;
  name: Ptr = null;
  $copy(s: any): void { this.reopen = s.reopen; this.describe_identity = s.describe_identity; this.name = s.name; }
  $clear(): void { this.reopen = null; this.describe_identity = null; this.name = null; }
  static at(p: PgAioTargetInfo, i: number): PgAioTargetInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["reopen", 0, "ptr", 0], ["describe_identity", 8, "ptr", 0], ["name", 16, "ptr", 0]];
}

/** typedef is in aio_types.h */
export class PgAioHandleCallbacks extends Struct {
  stage: PgAioHandleCallbackStage = null;
  complete_shared: PgAioHandleCallbackComplete = null;
  complete_local: PgAioHandleCallbackComplete = null;
  report: PgAioHandleCallbackReport = null;
  $copy(s: any): void { this.stage = s.stage; this.complete_shared = s.complete_shared; this.complete_local = s.complete_local; this.report = s.report; }
  $clear(): void { this.stage = null; this.complete_shared = null; this.complete_local = null; this.report = null; }
  static at(p: PgAioHandleCallbacks, i: number): PgAioHandleCallbacks { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["stage", 0, "ptr", 0], ["complete_shared", 8, "ptr", 0], ["complete_local", 16, "ptr", 0], ["report", 24, "ptr", 0]];
}

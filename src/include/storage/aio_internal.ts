import { dclist_head, dclist_head$V, dlist_node, dlist_node$V } from '../lib/ilist.ts';
import { PgAioOpData } from './aio.ts';
import { PgAioResult, PgAioReturn, PgAioTargetData } from './aio_types.ts';
import { ConditionVariable } from './condition_variable.ts';
import { ShmemCallbacks } from './shmem.ts';
import { iovec } from '../system.ts';
import { ResourceOwnerData } from '../utils/resowner.ts';
import { Arr, Layout, Mem, Ptr, Struct, View, allocator, arrIn, asView, elemAt, getPtr, reserve, reserved, setArr, setPtr } from '../../runtime/c.ts';

export const PGAIO_SUBMIT_BATCH_SIZE = 32;

/**
 * State machine for handles. With some exceptions, noted below, handles move
 * linearly through all states.
 *
 * State changes should all go through pgaio_io_update_state().
 *
 * Note that the externally visible functions to start IO
 * (e.g. FileStartReadV(), via pgaio_io_start_readv()) move an IO from
 * PGAIO_HS_HANDED_OUT to at least PGAIO_HS_STAGED and at most
 * PGAIO_HS_COMPLETED_LOCAL (at which point the handle will be reused).
 */

export const PGAIO_HS_IDLE: number = 0;
export const PGAIO_HS_HANDED_OUT: number = 1;
export const PGAIO_HS_DEFINED: number = 2;
export const PGAIO_HS_STAGED: number = 3;
export const PGAIO_HS_SUBMITTED: number = 4;
export const PGAIO_HS_COMPLETED_IO: number = 5;
export const PGAIO_HS_COMPLETED_SHARED: number = 6;
export const PGAIO_HS_COMPLETED_LOCAL: number = 7;
export type PgAioHandleState = number;

/**
 * Typedef is in aio_types.h
 *
 * We don't use the underlying enums for state, target and op to avoid wasting
 * space. We tried using bitfields, but several compilers generate rather
 * horrid code for that.
 */
export class PgAioHandle extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get state(): number { return this.$m.getU8(this.$o); }
  set state(v: number) { this.$m.setU8(this.$o, v); }
  get target(): number { return this.$m.getU8(this.$o + 1); }
  set target(v: number) { this.$m.setU8(this.$o + 1, v); }
  get op(): number { return this.$m.getU8(this.$o + 2); }
  set op(v: number) { this.$m.setU8(this.$o + 2, v); }
  get flags(): number { return this.$m.getU8(this.$o + 3); }
  set flags(v: number) { this.$m.setU8(this.$o + 3, v); }
  get num_callbacks(): number { return this.$m.getU8(this.$o + 4); }
  set num_callbacks(v: number) { this.$m.setU8(this.$o + 4, v); }
  callbacks$at(i: number): number { return this.$m.getU8(this.$o + 5 + i); }
  callbacks$put(i: number, v: number): number { this.$m.setU8(this.$o + 5 + i, v); return v; }
  get callbacks(): Ptr { return new Ptr(this.$m, this.$o + 5); }
  set callbacks(v: Ptr) { setArr(this.callbacks, v, 4); }
  callbacks_data$at(i: number): number { return this.$m.getU8(this.$o + 9 + i); }
  callbacks_data$put(i: number, v: number): number { this.$m.setU8(this.$o + 9 + i, v); return v; }
  get callbacks_data(): Ptr { return new Ptr(this.$m, this.$o + 9); }
  set callbacks_data(v: Ptr) { setArr(this.callbacks_data, v, 4); }
  get handle_data_len(): number { return this.$m.getU8(this.$o + 13); }
  set handle_data_len(v: number) { this.$m.setU8(this.$o + 13, v); }
  get owner_procno(): number { return this.$m.getI32(this.$o + 16); }
  set owner_procno(v: number) { this.$m.setI32(this.$o + 16, v); }
  get result(): number { return this.$m.getI32(this.$o + 20); }
  set result(v: number) { this.$m.setI32(this.$o + 20, v); }
  get node(): dlist_node { return new dlist_node$V(this.$m, this.$o + 24) as any as dlist_node; }
  set node(v: dlist_node) { this.node.$set(v); }
  get resowner(): ResourceOwnerData { return getPtr(this.$m, this.$o + 40, ResourceOwnerData) as any; }
  set resowner(v: ResourceOwnerData) { setPtr(this.$m, this.$o + 40, v); }
  get resowner_node(): dlist_node { return new dlist_node$V(this.$m, this.$o + 48) as any as dlist_node; }
  set resowner_node(v: dlist_node) { this.resowner_node.$set(v); }
  get generation(): bigint { return this.$m.getU64(this.$o + 64); }
  set generation(v: bigint) { this.$m.setU64(this.$o + 64, v); }
  get cv(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 72); }
  set cv(v: ConditionVariable) { this.cv.$set(v); }
  get distilled_result(): PgAioResult { return new PgAioResult(this.$m, this.$o + 84); }
  set distilled_result(v: PgAioResult) { this.distilled_result.$set(v); }
  get iovec_off(): number { return this.$m.getU32(this.$o + 92); }
  set iovec_off(v: number) { this.$m.setU32(this.$o + 92, v); }
  get report_return(): PgAioReturn { return getPtr(this.$m, this.$o + 96, PgAioReturn) as any; }
  set report_return(v: PgAioReturn) { setPtr(this.$m, this.$o + 96, v); }
  get op_data(): PgAioOpData { return new PgAioOpData(this.$m, this.$o + 104); }
  set op_data(v: PgAioOpData) { this.op_data.$set(v); }
  get target_data(): PgAioTargetData { return new PgAioTargetData(this.$m, this.$o + 120); }
  set target_data(v: PgAioTargetData) { this.target_data.$set(v); }
  static of(p: any): PgAioHandle { return p === null || p.constructor === PgAioHandle ? p : p.$m !== undefined ? new PgAioHandle(p.$m, p.$o) : asView(PgAioHandle, p); }
  static at(p: Ptr, i: number): PgAioHandle { return new PgAioHandle(p.$m, p.$o + i * 144); }
  static from(p: Ptr, n: number): PgAioHandle { return new PgAioHandle(p.$m, p.$o + n); }
  static alloc(n: number = 144): PgAioHandle { const o = reserve(n); return new PgAioHandle(reserved, o); }
  static palloc(n: number = 144): PgAioHandle { const o = allocator.take(allocator.current(), n); return new PgAioHandle(reserved, o); }
  static $size = 144;
}

export class PgAioBackend extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get io_handle_off(): number { return this.$m.getU32(this.$o); }
  set io_handle_off(v: number) { this.$m.setU32(this.$o, v); }
  get idle_ios(): dclist_head { return new dclist_head$V(this.$m, this.$o + 8) as any as dclist_head; }
  set idle_ios(v: dclist_head) { this.idle_ios.$set(v); }
  get handed_out_io(): PgAioHandle { return getPtr(this.$m, this.$o + 32, PgAioHandle) as any; }
  set handed_out_io(v: PgAioHandle) { setPtr(this.$m, this.$o + 32, v); }
  get in_batchmode(): boolean { return this.$m.getBool(this.$o + 40); }
  set in_batchmode(v: boolean) { this.$m.setBool(this.$o + 40, v); }
  get num_staged_ios(): number { return this.$m.getU16(this.$o + 42); }
  set num_staged_ios(v: number) { this.$m.setU16(this.$o + 42, v); }
  get staged_ios(): Arr<PgAioHandle> { return arrIn(this.$m, this.$o + 48, "ptr", 32, PgAioHandle) as any; }
  set staged_ios(v: Arr<PgAioHandle>) { setArr(this.staged_ios, v, 32); }
  get in_flight_ios(): dclist_head { return new dclist_head$V(this.$m, this.$o + 304) as any as dclist_head; }
  set in_flight_ios(v: dclist_head) { this.in_flight_ios.$set(v); }
  static of(p: any): PgAioBackend { return p === null || p.constructor === PgAioBackend ? p : p.$m !== undefined ? new PgAioBackend(p.$m, p.$o) : asView(PgAioBackend, p); }
  static at(p: Ptr, i: number): PgAioBackend { return new PgAioBackend(p.$m, p.$o + i * 328); }
  static from(p: Ptr, n: number): PgAioBackend { return new PgAioBackend(p.$m, p.$o + n); }
  static alloc(n: number = 328): PgAioBackend { const o = reserve(n); return new PgAioBackend(reserved, o); }
  static palloc(n: number = 328): PgAioBackend { const o = allocator.take(allocator.current(), n); return new PgAioBackend(reserved, o); }
  static $size = 328;
}

export class PgAioCtl extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get backend_state_count(): number { return this.$m.getI32(this.$o); }
  set backend_state_count(v: number) { this.$m.setI32(this.$o, v); }
  get backend_state(): PgAioBackend { return getPtr(this.$m, this.$o + 8, PgAioBackend) as any; }
  set backend_state(v: PgAioBackend) { setPtr(this.$m, this.$o + 8, v); }
  get iovec_count(): number { return this.$m.getU32(this.$o + 16); }
  set iovec_count(v: number) { this.$m.setU32(this.$o + 16, v); }
  get iovecs(): iovec { return getPtr(this.$m, this.$o + 24, iovec) as any; }
  set iovecs(v: iovec) { setPtr(this.$m, this.$o + 24, v); }
  get handle_data(): Arr<bigint> { return getPtr(this.$m, this.$o + 32, "u64") as any; }
  set handle_data(v: Arr<bigint>) { setPtr(this.$m, this.$o + 32, v); }
  get io_handle_count(): number { return this.$m.getU32(this.$o + 40); }
  set io_handle_count(v: number) { this.$m.setU32(this.$o + 40, v); }
  get io_handles(): PgAioHandle { return getPtr(this.$m, this.$o + 48, PgAioHandle) as any; }
  set io_handles(v: PgAioHandle) { setPtr(this.$m, this.$o + 48, v); }
  static of(p: any): PgAioCtl { return p === null || p.constructor === PgAioCtl ? p : p.$m !== undefined ? new PgAioCtl(p.$m, p.$o) : asView(PgAioCtl, p); }
  static at(p: Ptr, i: number): PgAioCtl { return new PgAioCtl(p.$m, p.$o + i * 56); }
  static from(p: Ptr, n: number): PgAioCtl { return new PgAioCtl(p.$m, p.$o + n); }
  static alloc(n: number = 56): PgAioCtl { const o = reserve(n); return new PgAioCtl(reserved, o); }
  static palloc(n: number = 56): PgAioCtl { const o = allocator.take(allocator.current(), n); return new PgAioCtl(reserved, o); }
  static $size = 56;
}

/** Callbacks used to implement an IO method. */
export class IoMethodOps extends Struct {
  wait_on_fd_before_close: boolean = false;
  shmem_callbacks: ShmemCallbacks = new ShmemCallbacks();
  init_backend: () => void = null;
  needs_synchronous_execution: (a0: PgAioHandle) => boolean = null;
  submit: (a0: number, a1: Arr<PgAioHandle>) => number = null;
  wait_one: (a0: PgAioHandle, a1: bigint) => void = null;
  check_one: (a0: PgAioHandle, a1: bigint) => void = null;
  $copy(s: any): void { this.wait_on_fd_before_close = s.wait_on_fd_before_close; this.shmem_callbacks.$set(s.shmem_callbacks); this.init_backend = s.init_backend; this.needs_synchronous_execution = s.needs_synchronous_execution; this.submit = s.submit; this.wait_one = s.wait_one; this.check_one = s.check_one; }
  $clear(): void { this.wait_on_fd_before_close = false; this.shmem_callbacks.$zero(); this.init_backend = null; this.needs_synchronous_execution = null; this.submit = null; this.wait_one = null; this.check_one = null; }
  static at(p: IoMethodOps, i: number): IoMethodOps { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["wait_on_fd_before_close", 0, "bool", 0], ["shmem_callbacks", 8, "obj", 0, () => ShmemCallbacks], ["init_backend", 48, "ptr", 0], ["needs_synchronous_execution", 56, "ptr", 0], ["submit", 64, "ptr", 0], ["wait_one", 72, "ptr", 0], ["check_one", 80, "ptr", 0]];
}

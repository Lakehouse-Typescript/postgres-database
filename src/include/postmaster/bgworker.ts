import { Datum, Mem, Ptr, View, allocator, asView, reserve, reserved, setArr } from '../../runtime/c.ts';

export const BGW_MAXLEN = 96;
export const BGWORKER_SHMEM_ACCESS = 1;
export const BGWORKER_BACKEND_DATABASE_CONNECTION = 2;
export const BGWORKER_CLASS_PARALLEL = 16;
export const BGW_NEVER_RESTART = -1;
export const BGWORKER_BYPASS_ALLOWCONN = 1;
export const BGWORKER_BYPASS_ROLELOGINCHECK = 2;
export const BGW_EXTRALEN = 128;
export const BGWORKER_INTERRUPTIBLE = 4;

/** Points in time at which a bgworker can request to be started */

export const BgWorkerStart_PostmasterStart: number = 0;
export const BgWorkerStart_ConsistentState: number = 1;
export const BgWorkerStart_RecoveryFinished: number = 2;
export const BGWH_STARTED: number = 0;
export const BGWH_NOT_YET_STARTED: number = 1;
export const BGWH_STOPPED: number = 2;
export const BGWH_POSTMASTER_DIED: number = 3;
export type BgWorkerStartTime = number;
export type BgwHandleStatus = number;
export type bgworker_main_type = (a0: Datum) => void;

export class BackgroundWorker extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  bgw_name$at(i: number): number { return this.$m.getI8(this.$o + i); }
  bgw_name$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get bgw_name(): Ptr { return new Ptr(this.$m, this.$o); }
  set bgw_name(v: Ptr) { setArr(this.bgw_name, v, 96); }
  bgw_type$at(i: number): number { return this.$m.getI8(this.$o + 96 + i); }
  bgw_type$put(i: number, v: number): number { this.$m.setI8(this.$o + 96 + i, v); return v; }
  get bgw_type(): Ptr { return new Ptr(this.$m, this.$o + 96); }
  set bgw_type(v: Ptr) { setArr(this.bgw_type, v, 96); }
  get bgw_flags(): number { return this.$m.getI32(this.$o + 192); }
  set bgw_flags(v: number) { this.$m.setI32(this.$o + 192, v); }
  get bgw_start_time(): BgWorkerStartTime { return this.$m.getI32(this.$o + 196); }
  set bgw_start_time(v: BgWorkerStartTime) { this.$m.setI32(this.$o + 196, v); }
  /** in seconds, or BGW_NEVER_RESTART */
  get bgw_restart_time(): number { return this.$m.getI32(this.$o + 200); }
  set bgw_restart_time(v: number) { this.$m.setI32(this.$o + 200, v); }
  bgw_library_name$at(i: number): number { return this.$m.getI8(this.$o + 204 + i); }
  bgw_library_name$put(i: number, v: number): number { this.$m.setI8(this.$o + 204 + i, v); return v; }
  get bgw_library_name(): Ptr { return new Ptr(this.$m, this.$o + 204); }
  set bgw_library_name(v: Ptr) { setArr(this.bgw_library_name, v, 1024); }
  bgw_function_name$at(i: number): number { return this.$m.getI8(this.$o + 1228 + i); }
  bgw_function_name$put(i: number, v: number): number { this.$m.setI8(this.$o + 1228 + i, v); return v; }
  get bgw_function_name(): Ptr { return new Ptr(this.$m, this.$o + 1228); }
  set bgw_function_name(v: Ptr) { setArr(this.bgw_function_name, v, 96); }
  get bgw_main_arg(): Datum { return this.$m.getI64(this.$o + 1328); }
  set bgw_main_arg(v: Datum) { this.$m.setI64(this.$o + 1328, BigInt(v)); }
  bgw_extra$at(i: number): number { return this.$m.getI8(this.$o + 1336 + i); }
  bgw_extra$put(i: number, v: number): number { this.$m.setI8(this.$o + 1336 + i, v); return v; }
  get bgw_extra(): Ptr { return new Ptr(this.$m, this.$o + 1336); }
  set bgw_extra(v: Ptr) { setArr(this.bgw_extra, v, 128); }
  /** SIGUSR1 this backend on start/stop */
  get bgw_notify_pid(): number { return this.$m.getI32(this.$o + 1464); }
  set bgw_notify_pid(v: number) { this.$m.setI32(this.$o + 1464, v); }
  static of(p: any): BackgroundWorker { return p === null || p.constructor === BackgroundWorker ? p : p.$m !== undefined ? new BackgroundWorker(p.$m, p.$o) : asView(BackgroundWorker, p); }
  static at(p: Ptr, i: number): BackgroundWorker { return new BackgroundWorker(p.$m, p.$o + i * 1472); }
  static from(p: Ptr, n: number): BackgroundWorker { return new BackgroundWorker(p.$m, p.$o + n); }
  static alloc(n: number = 1472): BackgroundWorker { const o = reserve(n); return new BackgroundWorker(reserved, o); }
  static palloc(n: number = 1472): BackgroundWorker { const o = allocator.take(allocator.current(), n); return new BackgroundWorker(reserved, o); }
  static $size = 1472;
}

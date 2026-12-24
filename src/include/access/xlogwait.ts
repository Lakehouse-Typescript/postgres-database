import { pairingheap, pairingheap$V, pairingheap_node, pairingheap_node$V } from '../lib/pairingheap.ts';
import { pg_atomic_uint64 } from '../port/atomics.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved, setArr, viewArray } from '../../runtime/c.ts';
import type { XLogRecPtr } from './xlogdefs.ts';
import type { ProcNumber } from '../storage/procnumber.ts';

export const WAIT_LSN_TYPE_COUNT = 4;

/** LSN type for waiting facility. */

export const WAIT_LSN_TYPE_STANDBY_REPLAY: number = 0;
export const WAIT_LSN_TYPE_STANDBY_WRITE: number = 1;
export const WAIT_LSN_TYPE_STANDBY_FLUSH: number = 2;
export const WAIT_LSN_TYPE_PRIMARY_FLUSH: number = 3;

/** Result statuses for WaitForLSN(). */

export const WAIT_LSN_RESULT_SUCCESS: number = 0;
export const WAIT_LSN_RESULT_NOT_IN_RECOVERY: number = 1;
export const WAIT_LSN_RESULT_TIMEOUT: number = 2;
export type WaitLSNType = number;
export type WaitLSNResult = number;

/**
 * WaitLSNProcInfo - the shared memory structure representing information
 * about the single process, which may wait for LSN operations.  An item of
 * waitLSNState->procInfos array.
 */
export class WaitLSNProcInfo extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get waitLSN(): XLogRecPtr { return this.$m.getUn64(this.$o); }
  set waitLSN(v: XLogRecPtr) { this.$m.setUn64(this.$o, v); }
  get lsnType(): WaitLSNType { return this.$m.getI32(this.$o + 8); }
  set lsnType(v: WaitLSNType) { this.$m.setI32(this.$o + 8, v); }
  get procno(): ProcNumber { return this.$m.getI32(this.$o + 12); }
  set procno(v: ProcNumber) { this.$m.setI32(this.$o + 12, v); }
  get inHeap(): boolean { return this.$m.getBool(this.$o + 16); }
  set inHeap(v: boolean) { this.$m.setBool(this.$o + 16, v); }
  get heapNode(): pairingheap_node { return new pairingheap_node$V(this.$m, this.$o + 24) as any as pairingheap_node; }
  set heapNode(v: pairingheap_node) { this.heapNode.$set(v); }
  static of(p: any): WaitLSNProcInfo { return p === null || p.constructor === WaitLSNProcInfo ? p : p.$m !== undefined ? new WaitLSNProcInfo(p.$m, p.$o) : asView(WaitLSNProcInfo, p); }
  static at(p: Ptr, i: number): WaitLSNProcInfo { return new WaitLSNProcInfo(p.$m, p.$o + i * 48); }
  static from(p: Ptr, n: number): WaitLSNProcInfo { return new WaitLSNProcInfo(p.$m, p.$o + n); }
  static alloc(n: number = 48): WaitLSNProcInfo { const o = reserve(n); return new WaitLSNProcInfo(reserved, o); }
  static palloc(n: number = 48): WaitLSNProcInfo { const o = allocator.take(allocator.current(), n); return new WaitLSNProcInfo(reserved, o); }
  static $size = 48;
}

/** WaitLSNState - the shared memory state for the LSN waiting facility. */
export class WaitLSNState extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get minWaitedLSN(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o); }
  set minWaitedLSN(v: pg_atomic_uint64) { setArr(this.minWaitedLSN, v, 4); }
  get waitersHeap(): pairingheap[] { return viewArray(pairingheap$V, this.$m, this.$o + 32, 4) as any; }
  /** One of them. */
  waitersHeap$at(i: number): pairingheap { return new pairingheap$V(this.$m, this.$o + 32 + i * pairingheap$V.$size) as any; }
  set waitersHeap(v: pairingheap[]) { setArr(this.waitersHeap, v, 4); }
  get procInfos(): WaitLSNProcInfo { return new WaitLSNProcInfo(this.$m, this.$o + 128); }
  set procInfos(v: WaitLSNProcInfo) { setArr(this.procInfos, v, -1); }
  static of(p: any): WaitLSNState { return p === null || p.constructor === WaitLSNState ? p : p.$m !== undefined ? new WaitLSNState(p.$m, p.$o) : asView(WaitLSNState, p); }
  static at(p: Ptr, i: number): WaitLSNState { return new WaitLSNState(p.$m, p.$o + i * 128); }
  static from(p: Ptr, n: number): WaitLSNState { return new WaitLSNState(p.$m, p.$o + n); }
  static alloc(n: number = 128): WaitLSNState { const o = reserve(n); return new WaitLSNState(reserved, o); }
  static palloc(n: number = 128): WaitLSNState { const o = allocator.take(allocator.current(), n); return new WaitLSNState(reserved, o); }
  static $size = 128;
}

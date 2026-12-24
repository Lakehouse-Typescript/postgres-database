import { Layout, Struct, elemAt } from '../../runtime/c.ts';

export const MCXT_ALLOC_NO_OOM = 2;
export const MCXT_ALLOC_ZERO = 4;
export const MCXT_ALLOC_HUGE = 1;
export type MemoryContextCallbackFunction = (a0: any) => void;

export class MemoryContextCallback extends Struct {
  /** function to call */
  func: MemoryContextCallbackFunction = null;
  /** argument to pass it */
  arg: any = null;
  /** next in list of callbacks */
  next: MemoryContextCallback = null;
  $copy(s: any): void { this.func = s.func; this.arg = s.arg; this.next = s.next; }
  $clear(): void { this.func = null; this.arg = null; this.next = null; }
  static at(p: MemoryContextCallback, i: number): MemoryContextCallback { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["func", 0, "ptr", 0], ["arg", 8, "ptr", 0], ["next", 16, "ptr", 0]];
}

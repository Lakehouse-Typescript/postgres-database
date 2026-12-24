import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';

export const DEFAULT_SPINS_PER_DELAY = 100;
export type slock_t = number;

export class SpinDelayStatus extends Struct {
  spins: number = 0;
  delays: number = 0;
  cur_delay: number = 0;
  file: Ptr = null;
  line: number = 0;
  func: Ptr = null;
  $copy(s: any): void { this.spins = s.spins; this.delays = s.delays; this.cur_delay = s.cur_delay; this.file = s.file; this.line = s.line; this.func = s.func; }
  $clear(): void { this.spins = 0; this.delays = 0; this.cur_delay = 0; this.file = null; this.line = 0; this.func = null; }
  static at(p: SpinDelayStatus, i: number): SpinDelayStatus { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["spins", 0, "i32", 0], ["delays", 4, "i32", 0], ["cur_delay", 8, "i32", 0], ["file", 16, "ptr", 0], ["line", 24, "i32", 0], ["func", 32, "ptr", 0]];
}

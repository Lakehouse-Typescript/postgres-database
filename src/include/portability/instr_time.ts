import { Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, reserve, reserved } from '../../runtime/c.ts';

export const TICKS_TO_NS_SHIFT = 14;
export const PG_INSTR_SYSTEM_CLOCK = 1;
export const NS_PER_S = 1000000000;
export const TIMING_CLOCK_SOURCE_AUTO: number = 0;
export const TIMING_CLOCK_SOURCE_SYSTEM: number = 1;
export const TIMING_CLOCK_SOURCE_TSC: number = 2;
export type TimingClockSourceType = number;

/**
 * We store interval times as an int64 integer on all platforms, as int64 is
 * cheap to add/subtract, the most common operation for instr_time. The
 * acquisition of time and converting to specific units of time is platform
 * specific.
 *
 * To avoid users of the API relying on the integer representation, we wrap
 * the 64bit integer in a struct.
 */
export class instr_time extends Struct {
  /** in platforms specific unit */
  ticks: bigint = 0n;
  $copy(s: any): void { this.ticks = s.ticks; }
  $clear(): void { this.ticks = 0n; }
  static at(p: instr_time, i: number): instr_time { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["ticks", 0, "i64", 0]];
}
export class instr_time$V extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** in platforms specific unit */
  get ticks(): bigint { return this.$m.getI64(this.$o); }
  set ticks(v: bigint) { this.$m.setI64(this.$o, v); }
  static of(p: any): instr_time$V { return p === null || p.constructor === instr_time$V ? p : p.$m !== undefined ? new instr_time$V(p.$m, p.$o) : asView(instr_time$V, p); }
  static at(p: Ptr, i: number): instr_time$V { return new instr_time$V(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): instr_time$V { return new instr_time$V(p.$m, p.$o + n); }
  static alloc(n: number = 8): instr_time$V { const o = reserve(n); return new instr_time$V(reserved, o); }
  static palloc(n: number = 8): instr_time$V { const o = allocator.take(allocator.current(), n); return new instr_time$V(reserved, o); }
  static $size = 8;
}

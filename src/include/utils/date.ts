import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';

export const MAX_TIME_PRECISION = 6;
export const DATEVAL_NOBEGIN = -2147483648;
export const DATEVAL_NOEND = 2147483647;
export const TIMETZ_TYPLEN = 12;
export type DateADT = number;
export type TimeADT = bigint;

export class TimeTzADT extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** all time units other than months and years */
  get time(): TimeADT { return this.$m.getI64(this.$o); }
  set time(v: TimeADT) { this.$m.setI64(this.$o, v); }
  /** numeric time zone, in seconds */
  get zone(): number { return this.$m.getI32(this.$o + 8); }
  set zone(v: number) { this.$m.setI32(this.$o + 8, v); }
  static of(p: any): TimeTzADT { return p === null || p.constructor === TimeTzADT ? p : p.$m !== undefined ? new TimeTzADT(p.$m, p.$o) : asView(TimeTzADT, p); }
  static at(p: Ptr, i: number): TimeTzADT { return new TimeTzADT(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): TimeTzADT { return new TimeTzADT(p.$m, p.$o + n); }
  static alloc(n: number = 16): TimeTzADT { const o = reserve(n); return new TimeTzADT(reserved, o); }
  static palloc(n: number = 16): TimeTzADT { const o = allocator.take(allocator.current(), n); return new TimeTzADT(reserved, o); }
  static $size = 16;
}

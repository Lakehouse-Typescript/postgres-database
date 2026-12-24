import { Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, fieldBox, reserve, reserved } from '../../runtime/c.ts';
import type { Arr } from '../../runtime/c.ts';

export const USECS_PER_SEC = 1000000;
export const USECS_PER_DAY = 86400000000;
export const SECS_PER_HOUR = 3600;
export const USECS_PER_HOUR = 3600000000;
export const USECS_PER_MINUTE = 60000000;
export const SECS_PER_MINUTE = 60;
export const TIMESTAMP_MINUS_INFINITY = -9223372036854775808n;
export const HOURS_PER_DAY = 24;
export const MINS_PER_HOUR = 60;
export const TIMESTAMP_INFINITY = 9223372036854775807n;
export const POSTGRES_EPOCH_JDATE = 2451545;
export const TIMESTAMP_END_JULIAN = 109203528;
export const MIN_TIMESTAMP = -211813488000000000n;
export const UNIX_EPOCH_JDATE = 2440588;
export const SECS_PER_DAY = 86400;
export const TZDISP_LIMIT = 57600;
export const MONTHS_PER_YEAR = 12;
export const MAX_TIMESTAMP_PRECISION = 6;
export const MAX_TZDISP_HOUR = 15;
export const DAYS_PER_MONTH = 30;
export const MAX_INTERVAL_PRECISION = 6;
export const DAYS_PER_YEAR = 365.25;
export const DATETIME_MIN_JULIAN = 0;
export const DAYS_PER_WEEK = 7;
export type Timestamp = bigint;
export type TimeOffset = bigint;
export type TimestampTz = bigint;
export type fsec_t = number;

/** Storage format for type interval. */
export class Interval extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get time(): TimeOffset { return this.$m.getI64(this.$o); }
  set time(v: TimeOffset) { this.$m.setI64(this.$o, v); }
  /** days, after time for alignment */
  get day(): number { return this.$m.getI32(this.$o + 8); }
  set day(v: number) { this.$m.setI32(this.$o + 8, v); }
  /** months and years, after time for alignment */
  get month(): number { return this.$m.getI32(this.$o + 12); }
  set month(v: number) { this.$m.setI32(this.$o + 12, v); }
  static of(p: any): Interval { return p === null || p.constructor === Interval ? p : p.$m !== undefined ? new Interval(p.$m, p.$o) : asView(Interval, p); }
  static at(p: Ptr, i: number): Interval { return new Interval(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): Interval { return new Interval(p.$m, p.$o + n); }
  static alloc(n: number = 16): Interval { const o = reserve(n); return new Interval(reserved, o); }
  static palloc(n: number = 16): Interval { const o = allocator.take(allocator.current(), n); return new Interval(reserved, o); }
  static $size = 16;
}

/**
 * Data structure representing a broken-down interval.
 *
 * For historical reasons, this is modeled on struct pg_tm for timestamps.
 * Unlike the situation for timestamps, there's no magic interpretation
 * needed for months or years: they're just zero or not.  Note that fields
 * can be negative; however, because of the divisions done while converting
 * from struct Interval, only tm_mday could be INT_MIN.  This is important
 * because we may need to negate the values in some code paths.
 */
export class pg_itm extends Struct {
  tm_usec: number = 0;
  tm_sec: number = 0;
  tm_min: number = 0;
  /** needs to be wide */
  tm_hour: bigint = 0n;
  tm_mday: number = 0;
  tm_mon: number = 0;
  tm_year: number = 0;
  $copy(s: any): void { this.tm_usec = s.tm_usec; this.tm_sec = s.tm_sec; this.tm_min = s.tm_min; this.tm_hour = s.tm_hour; this.tm_mday = s.tm_mday; this.tm_mon = s.tm_mon; this.tm_year = s.tm_year; }
  $clear(): void { this.tm_usec = 0; this.tm_sec = 0; this.tm_min = 0; this.tm_hour = 0n; this.tm_mday = 0; this.tm_mon = 0; this.tm_year = 0; }
  static at(p: pg_itm, i: number): pg_itm { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["tm_usec", 0, "i32", 0], ["tm_sec", 4, "i32", 0], ["tm_min", 8, "i32", 0], ["tm_hour", 16, "i64", 0], ["tm_mday", 24, "i32", 0], ["tm_mon", 28, "i32", 0], ["tm_year", 32, "i32", 0]];
}

/**
 * Data structure for decoding intervals.  We could just use struct pg_itm,
 * but then the requirement for tm_usec to be 64 bits would propagate to
 * places where it's not really needed.  Also, omitting the fields that
 * aren't used during decoding seems like a good error-prevention measure.
 */
export class pg_itm_in extends Struct {
  /** needs to be wide */
  tm_usec$v: bigint = 0n;
  tm_usec$p: Arr<bigint> = null;
  get tm_usec(): bigint { const p = this.tm_usec$p; return p === null ? this.tm_usec$v : p[0]; }
  set tm_usec(v: bigint) { const p = this.tm_usec$p; if (p === null) this.tm_usec$v = v; else p[0] = v; }
  get tm_usec$(): Arr<bigint> { return (this.tm_usec$p ??= fieldBox(this.tm_usec$v, "i64")); }
  tm_mday: number = 0;
  tm_mon: number = 0;
  tm_year: number = 0;
  $copy(s: any): void { this.tm_usec = s.tm_usec; this.tm_mday = s.tm_mday; this.tm_mon = s.tm_mon; this.tm_year = s.tm_year; }
  $clear(): void { this.tm_usec = 0n; this.tm_mday = 0; this.tm_mon = 0; this.tm_year = 0; }
  static at(p: pg_itm_in, i: number): pg_itm_in { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["tm_usec", 0, "i64", 0], ["tm_mday", 8, "i32", 0], ["tm_mon", 12, "i32", 0], ["tm_year", 16, "i32", 0]];
}

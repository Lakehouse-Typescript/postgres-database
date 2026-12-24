import { Layout, Ptr, Struct, elemAt, fieldBox } from '../runtime/c.ts';
import type { Arr } from '../runtime/c.ts';

export const TZ_STRLEN_MAX = 255;
export type pg_time_t = number;

/**
 * Data structure representing a broken-down timestamp.
 *
 * CAUTION: the IANA timezone library (src/timezone/) follows the POSIX
 * convention that tm_mon counts from 0 and tm_year is relative to 1900.
 * However, Postgres' datetime functions generally treat tm_mon as counting
 * from 1 and tm_year as relative to 1 BC.  Be sure to make the appropriate
 * adjustments when moving from one code domain to the other.
 */
export class pg_tm extends Struct {
  tm_sec$v: number = 0;
  tm_sec$p: Arr<number> = null;
  get tm_sec(): number { const p = this.tm_sec$p; return p === null ? this.tm_sec$v : p[0]; }
  set tm_sec(v: number) { const p = this.tm_sec$p; if (p === null) this.tm_sec$v = v; else p[0] = v; }
  get tm_sec$(): Arr<number> { return (this.tm_sec$p ??= fieldBox(this.tm_sec$v, "i32")); }
  tm_min$v: number = 0;
  tm_min$p: Arr<number> = null;
  get tm_min(): number { const p = this.tm_min$p; return p === null ? this.tm_min$v : p[0]; }
  set tm_min(v: number) { const p = this.tm_min$p; if (p === null) this.tm_min$v = v; else p[0] = v; }
  get tm_min$(): Arr<number> { return (this.tm_min$p ??= fieldBox(this.tm_min$v, "i32")); }
  tm_hour$v: number = 0;
  tm_hour$p: Arr<number> = null;
  get tm_hour(): number { const p = this.tm_hour$p; return p === null ? this.tm_hour$v : p[0]; }
  set tm_hour(v: number) { const p = this.tm_hour$p; if (p === null) this.tm_hour$v = v; else p[0] = v; }
  get tm_hour$(): Arr<number> { return (this.tm_hour$p ??= fieldBox(this.tm_hour$v, "i32")); }
  tm_mday$v: number = 0;
  tm_mday$p: Arr<number> = null;
  get tm_mday(): number { const p = this.tm_mday$p; return p === null ? this.tm_mday$v : p[0]; }
  set tm_mday(v: number) { const p = this.tm_mday$p; if (p === null) this.tm_mday$v = v; else p[0] = v; }
  get tm_mday$(): Arr<number> { return (this.tm_mday$p ??= fieldBox(this.tm_mday$v, "i32")); }
  /** see above */
  tm_mon$v: number = 0;
  tm_mon$p: Arr<number> = null;
  get tm_mon(): number { const p = this.tm_mon$p; return p === null ? this.tm_mon$v : p[0]; }
  set tm_mon(v: number) { const p = this.tm_mon$p; if (p === null) this.tm_mon$v = v; else p[0] = v; }
  get tm_mon$(): Arr<number> { return (this.tm_mon$p ??= fieldBox(this.tm_mon$v, "i32")); }
  /** see above */
  tm_year$v: number = 0;
  tm_year$p: Arr<number> = null;
  get tm_year(): number { const p = this.tm_year$p; return p === null ? this.tm_year$v : p[0]; }
  set tm_year(v: number) { const p = this.tm_year$p; if (p === null) this.tm_year$v = v; else p[0] = v; }
  get tm_year$(): Arr<number> { return (this.tm_year$p ??= fieldBox(this.tm_year$v, "i32")); }
  tm_wday: number = 0;
  tm_yday: number = 0;
  tm_isdst: number = 0;
  tm_gmtoff: number = 0;
  tm_zone: Ptr = null;
  $copy(s: any): void { this.tm_sec = s.tm_sec; this.tm_min = s.tm_min; this.tm_hour = s.tm_hour; this.tm_mday = s.tm_mday; this.tm_mon = s.tm_mon; this.tm_year = s.tm_year; this.tm_wday = s.tm_wday; this.tm_yday = s.tm_yday; this.tm_isdst = s.tm_isdst; this.tm_gmtoff = s.tm_gmtoff; this.tm_zone = s.tm_zone; }
  $clear(): void { this.tm_sec = 0; this.tm_min = 0; this.tm_hour = 0; this.tm_mday = 0; this.tm_mon = 0; this.tm_year = 0; this.tm_wday = 0; this.tm_yday = 0; this.tm_isdst = 0; this.tm_gmtoff = 0; this.tm_zone = null; }
  static at(p: pg_tm, i: number): pg_tm { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["tm_sec", 0, "i32", 0], ["tm_min", 4, "i32", 0], ["tm_hour", 8, "i32", 0], ["tm_mday", 12, "i32", 0], ["tm_mon", 16, "i32", 0], ["tm_year", 20, "i32", 0], ["tm_wday", 24, "i32", 0], ["tm_yday", 28, "i32", 0], ["tm_isdst", 32, "i32", 0], ["tm_gmtoff", 40, "n64", 0], ["tm_zone", 48, "ptr", 0]];
}

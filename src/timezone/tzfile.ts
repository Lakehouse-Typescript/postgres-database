import { Mem, Ptr, View, allocator, asView, reserve, reserved, setArr } from '../runtime/c.ts';

export const TZ_MAX_LEAPS = 50;
export const TZ_MAX_TYPES = 256;
export const TZ_MAX_TIMES = 2000;
export const TZ_MAX_CHARS = 50;

export class tzhead extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** TZ_MAGIC */
  tzh_magic$at(i: number): number { return this.$m.getI8(this.$o + i); }
  tzh_magic$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get tzh_magic(): Ptr { return new Ptr(this.$m, this.$o); }
  set tzh_magic(v: Ptr) { setArr(this.tzh_magic, v, 4); }
  /** '\0' or '2' or '3' as of 2013 */
  tzh_version$at(i: number): number { return this.$m.getI8(this.$o + 4 + i); }
  tzh_version$put(i: number, v: number): number { this.$m.setI8(this.$o + 4 + i, v); return v; }
  get tzh_version(): Ptr { return new Ptr(this.$m, this.$o + 4); }
  set tzh_version(v: Ptr) { setArr(this.tzh_version, v, 1); }
  /** reserved; must be zero */
  tzh_reserved$at(i: number): number { return this.$m.getI8(this.$o + 5 + i); }
  tzh_reserved$put(i: number, v: number): number { this.$m.setI8(this.$o + 5 + i, v); return v; }
  get tzh_reserved(): Ptr { return new Ptr(this.$m, this.$o + 5); }
  set tzh_reserved(v: Ptr) { setArr(this.tzh_reserved, v, 15); }
  /** coded number of trans. time flags */
  tzh_ttisutcnt$at(i: number): number { return this.$m.getI8(this.$o + 20 + i); }
  tzh_ttisutcnt$put(i: number, v: number): number { this.$m.setI8(this.$o + 20 + i, v); return v; }
  get tzh_ttisutcnt(): Ptr { return new Ptr(this.$m, this.$o + 20); }
  set tzh_ttisutcnt(v: Ptr) { setArr(this.tzh_ttisutcnt, v, 4); }
  /** coded number of trans. time flags */
  tzh_ttisstdcnt$at(i: number): number { return this.$m.getI8(this.$o + 24 + i); }
  tzh_ttisstdcnt$put(i: number, v: number): number { this.$m.setI8(this.$o + 24 + i, v); return v; }
  get tzh_ttisstdcnt(): Ptr { return new Ptr(this.$m, this.$o + 24); }
  set tzh_ttisstdcnt(v: Ptr) { setArr(this.tzh_ttisstdcnt, v, 4); }
  /** coded number of leap seconds */
  tzh_leapcnt$at(i: number): number { return this.$m.getI8(this.$o + 28 + i); }
  tzh_leapcnt$put(i: number, v: number): number { this.$m.setI8(this.$o + 28 + i, v); return v; }
  get tzh_leapcnt(): Ptr { return new Ptr(this.$m, this.$o + 28); }
  set tzh_leapcnt(v: Ptr) { setArr(this.tzh_leapcnt, v, 4); }
  /** coded number of transition times */
  tzh_timecnt$at(i: number): number { return this.$m.getI8(this.$o + 32 + i); }
  tzh_timecnt$put(i: number, v: number): number { this.$m.setI8(this.$o + 32 + i, v); return v; }
  get tzh_timecnt(): Ptr { return new Ptr(this.$m, this.$o + 32); }
  set tzh_timecnt(v: Ptr) { setArr(this.tzh_timecnt, v, 4); }
  /** coded number of local time types */
  tzh_typecnt$at(i: number): number { return this.$m.getI8(this.$o + 36 + i); }
  tzh_typecnt$put(i: number, v: number): number { this.$m.setI8(this.$o + 36 + i, v); return v; }
  get tzh_typecnt(): Ptr { return new Ptr(this.$m, this.$o + 36); }
  set tzh_typecnt(v: Ptr) { setArr(this.tzh_typecnt, v, 4); }
  /** coded number of abbr. chars */
  tzh_charcnt$at(i: number): number { return this.$m.getI8(this.$o + 40 + i); }
  tzh_charcnt$put(i: number, v: number): number { this.$m.setI8(this.$o + 40 + i, v); return v; }
  get tzh_charcnt(): Ptr { return new Ptr(this.$m, this.$o + 40); }
  set tzh_charcnt(v: Ptr) { setArr(this.tzh_charcnt, v, 4); }
  static of(p: any): tzhead { return p === null || p.constructor === tzhead ? p : p.$m !== undefined ? new tzhead(p.$m, p.$o) : asView(tzhead, p); }
  static at(p: Ptr, i: number): tzhead { return new tzhead(p.$m, p.$o + i * 44); }
  static from(p: Ptr, n: number): tzhead { return new tzhead(p.$m, p.$o + n); }
  static alloc(n: number = 44): tzhead { const o = reserve(n); return new tzhead(reserved, o); }
  static palloc(n: number = 44): tzhead { const o = allocator.take(allocator.current(), n); return new tzhead(reserved, o); }
  static $size = 44;
}

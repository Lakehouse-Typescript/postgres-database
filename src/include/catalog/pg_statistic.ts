import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export const STATISTIC_NUM_SLOTS = 5;

export class FormData_pg_statistic extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get starelid(): Oid { return this.$m.getU32(this.$o); }
  set starelid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** attribute (column) stats are for */
  get staattnum(): number { return this.$m.getI16(this.$o + 4); }
  set staattnum(v: number) { this.$m.setI16(this.$o + 4, v); }
  /** true if inheritance children are included */
  get stainherit(): boolean { return this.$m.getBool(this.$o + 6); }
  set stainherit(v: boolean) { this.$m.setBool(this.$o + 6, v); }
  get stanullfrac(): number { return this.$m.getF32(this.$o + 8); }
  set stanullfrac(v: number) { this.$m.setF32(this.$o + 8, v); }
  get stawidth(): number { return this.$m.getI32(this.$o + 12); }
  set stawidth(v: number) { this.$m.setI32(this.$o + 12, v); }
  get stadistinct(): number { return this.$m.getF32(this.$o + 16); }
  set stadistinct(v: number) { this.$m.setF32(this.$o + 16, v); }
  get stakind1(): number { return this.$m.getI16(this.$o + 20); }
  set stakind1(v: number) { this.$m.setI16(this.$o + 20, v); }
  get stakind2(): number { return this.$m.getI16(this.$o + 22); }
  set stakind2(v: number) { this.$m.setI16(this.$o + 22, v); }
  get stakind3(): number { return this.$m.getI16(this.$o + 24); }
  set stakind3(v: number) { this.$m.setI16(this.$o + 24, v); }
  get stakind4(): number { return this.$m.getI16(this.$o + 26); }
  set stakind4(v: number) { this.$m.setI16(this.$o + 26, v); }
  get stakind5(): number { return this.$m.getI16(this.$o + 28); }
  set stakind5(v: number) { this.$m.setI16(this.$o + 28, v); }
  get staop1(): Oid { return this.$m.getU32(this.$o + 32); }
  set staop1(v: Oid) { this.$m.setU32(this.$o + 32, v); }
  get staop2(): Oid { return this.$m.getU32(this.$o + 36); }
  set staop2(v: Oid) { this.$m.setU32(this.$o + 36, v); }
  get staop3(): Oid { return this.$m.getU32(this.$o + 40); }
  set staop3(v: Oid) { this.$m.setU32(this.$o + 40, v); }
  get staop4(): Oid { return this.$m.getU32(this.$o + 44); }
  set staop4(v: Oid) { this.$m.setU32(this.$o + 44, v); }
  get staop5(): Oid { return this.$m.getU32(this.$o + 48); }
  set staop5(v: Oid) { this.$m.setU32(this.$o + 48, v); }
  get stacoll1(): Oid { return this.$m.getU32(this.$o + 52); }
  set stacoll1(v: Oid) { this.$m.setU32(this.$o + 52, v); }
  get stacoll2(): Oid { return this.$m.getU32(this.$o + 56); }
  set stacoll2(v: Oid) { this.$m.setU32(this.$o + 56, v); }
  get stacoll3(): Oid { return this.$m.getU32(this.$o + 60); }
  set stacoll3(v: Oid) { this.$m.setU32(this.$o + 60, v); }
  get stacoll4(): Oid { return this.$m.getU32(this.$o + 64); }
  set stacoll4(v: Oid) { this.$m.setU32(this.$o + 64, v); }
  get stacoll5(): Oid { return this.$m.getU32(this.$o + 68); }
  set stacoll5(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  static of(p: any): FormData_pg_statistic { return p === null || p.constructor === FormData_pg_statistic ? p : p.$m !== undefined ? new FormData_pg_statistic(p.$m, p.$o) : asView(FormData_pg_statistic, p); }
  static at(p: Ptr, i: number): FormData_pg_statistic { return new FormData_pg_statistic(p.$m, p.$o + i * 72); }
  static from(p: Ptr, n: number): FormData_pg_statistic { return new FormData_pg_statistic(p.$m, p.$o + n); }
  static alloc(n: number = 72): FormData_pg_statistic { const o = reserve(n); return new FormData_pg_statistic(reserved, o); }
  static palloc(n: number = 72): FormData_pg_statistic { const o = allocator.take(allocator.current(), n); return new FormData_pg_statistic(reserved, o); }
  static $size = 72;
}

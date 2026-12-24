import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_statistic_ext_data extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get stxoid(): Oid { return this.$m.getU32(this.$o); }
  set stxoid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** true if inheritance children are included */
  get stxdinherit(): boolean { return this.$m.getBool(this.$o + 4); }
  set stxdinherit(v: boolean) { this.$m.setBool(this.$o + 4, v); }
  static of(p: any): FormData_pg_statistic_ext_data { return p === null || p.constructor === FormData_pg_statistic_ext_data ? p : p.$m !== undefined ? new FormData_pg_statistic_ext_data(p.$m, p.$o) : asView(FormData_pg_statistic_ext_data, p); }
  static at(p: Ptr, i: number): FormData_pg_statistic_ext_data { return new FormData_pg_statistic_ext_data(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): FormData_pg_statistic_ext_data { return new FormData_pg_statistic_ext_data(p.$m, p.$o + n); }
  static alloc(n: number = 8): FormData_pg_statistic_ext_data { const o = reserve(n); return new FormData_pg_statistic_ext_data(reserved, o); }
  static palloc(n: number = 8): FormData_pg_statistic_ext_data { const o = allocator.take(allocator.current(), n); return new FormData_pg_statistic_ext_data(reserved, o); }
  static $size = 8;
}

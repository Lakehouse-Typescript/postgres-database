import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_ts_config extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get cfgname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set cfgname(v: NameData) { this.cfgname.$set(v); }
  get cfgnamespace(): Oid { return this.$m.getU32(this.$o + 68); }
  set cfgnamespace(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  get cfgowner(): Oid { return this.$m.getU32(this.$o + 72); }
  set cfgowner(v: Oid) { this.$m.setU32(this.$o + 72, v); }
  get cfgparser(): Oid { return this.$m.getU32(this.$o + 76); }
  set cfgparser(v: Oid) { this.$m.setU32(this.$o + 76, v); }
  static of(p: any): FormData_pg_ts_config { return p === null || p.constructor === FormData_pg_ts_config ? p : p.$m !== undefined ? new FormData_pg_ts_config(p.$m, p.$o) : asView(FormData_pg_ts_config, p); }
  static at(p: Ptr, i: number): FormData_pg_ts_config { return new FormData_pg_ts_config(p.$m, p.$o + i * 80); }
  static from(p: Ptr, n: number): FormData_pg_ts_config { return new FormData_pg_ts_config(p.$m, p.$o + n); }
  static alloc(n: number = 80): FormData_pg_ts_config { const o = reserve(n); return new FormData_pg_ts_config(reserved, o); }
  static palloc(n: number = 80): FormData_pg_ts_config { const o = allocator.take(allocator.current(), n); return new FormData_pg_ts_config(reserved, o); }
  static $size = 80;
}

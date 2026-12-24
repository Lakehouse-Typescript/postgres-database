import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { regproc } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_ts_template extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get tmplname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set tmplname(v: NameData) { this.tmplname.$set(v); }
  get tmplnamespace(): Oid { return this.$m.getU32(this.$o + 68); }
  set tmplnamespace(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  get tmplinit(): regproc { return this.$m.getU32(this.$o + 72); }
  set tmplinit(v: regproc) { this.$m.setU32(this.$o + 72, v); }
  get tmpllexize(): regproc { return this.$m.getU32(this.$o + 76); }
  set tmpllexize(v: regproc) { this.$m.setU32(this.$o + 76, v); }
  static of(p: any): FormData_pg_ts_template { return p === null || p.constructor === FormData_pg_ts_template ? p : p.$m !== undefined ? new FormData_pg_ts_template(p.$m, p.$o) : asView(FormData_pg_ts_template, p); }
  static at(p: Ptr, i: number): FormData_pg_ts_template { return new FormData_pg_ts_template(p.$m, p.$o + i * 80); }
  static from(p: Ptr, n: number): FormData_pg_ts_template { return new FormData_pg_ts_template(p.$m, p.$o + n); }
  static alloc(n: number = 80): FormData_pg_ts_template { const o = reserve(n); return new FormData_pg_ts_template(reserved, o); }
  static palloc(n: number = 80): FormData_pg_ts_template { const o = allocator.take(allocator.current(), n); return new FormData_pg_ts_template(reserved, o); }
  static $size = 80;
}

import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_rewrite extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get rulename(): NameData { return new NameData(this.$m, this.$o + 4); }
  set rulename(v: NameData) { this.rulename.$set(v); }
  get ev_class(): Oid { return this.$m.getU32(this.$o + 68); }
  set ev_class(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  get ev_type(): number { return this.$m.getI8(this.$o + 72); }
  set ev_type(v: number) { this.$m.setI8(this.$o + 72, v); }
  get ev_enabled(): number { return this.$m.getI8(this.$o + 73); }
  set ev_enabled(v: number) { this.$m.setI8(this.$o + 73, v); }
  get is_instead(): boolean { return this.$m.getBool(this.$o + 74); }
  set is_instead(v: boolean) { this.$m.setBool(this.$o + 74, v); }
  static of(p: any): FormData_pg_rewrite { return p === null || p.constructor === FormData_pg_rewrite ? p : p.$m !== undefined ? new FormData_pg_rewrite(p.$m, p.$o) : asView(FormData_pg_rewrite, p); }
  static at(p: Ptr, i: number): FormData_pg_rewrite { return new FormData_pg_rewrite(p.$m, p.$o + i * 76); }
  static from(p: Ptr, n: number): FormData_pg_rewrite { return new FormData_pg_rewrite(p.$m, p.$o + n); }
  static alloc(n: number = 76): FormData_pg_rewrite { const o = reserve(n); return new FormData_pg_rewrite(reserved, o); }
  static palloc(n: number = 76): FormData_pg_rewrite { const o = allocator.take(allocator.current(), n); return new FormData_pg_rewrite(reserved, o); }
  static $size = 76;
}

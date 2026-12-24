import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_foreign_table extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** OID of foreign table */
  get ftrelid(): Oid { return this.$m.getU32(this.$o); }
  set ftrelid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** OID of foreign server */
  get ftserver(): Oid { return this.$m.getU32(this.$o + 4); }
  set ftserver(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  static of(p: any): FormData_pg_foreign_table { return p === null || p.constructor === FormData_pg_foreign_table ? p : p.$m !== undefined ? new FormData_pg_foreign_table(p.$m, p.$o) : asView(FormData_pg_foreign_table, p); }
  static at(p: Ptr, i: number): FormData_pg_foreign_table { return new FormData_pg_foreign_table(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): FormData_pg_foreign_table { return new FormData_pg_foreign_table(p.$m, p.$o + n); }
  static alloc(n: number = 8): FormData_pg_foreign_table { const o = reserve(n); return new FormData_pg_foreign_table(reserved, o); }
  static palloc(n: number = 8): FormData_pg_foreign_table { const o = allocator.take(allocator.current(), n); return new FormData_pg_foreign_table(reserved, o); }
  static $size = 8;
}

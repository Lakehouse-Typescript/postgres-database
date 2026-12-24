import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_foreign_data_wrapper extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** foreign-data wrapper name */
  get fdwname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set fdwname(v: NameData) { this.fdwname.$set(v); }
  /** FDW owner */
  get fdwowner(): Oid { return this.$m.getU32(this.$o + 68); }
  set fdwowner(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  get fdwhandler(): Oid { return this.$m.getU32(this.$o + 72); }
  set fdwhandler(v: Oid) { this.$m.setU32(this.$o + 72, v); }
  get fdwvalidator(): Oid { return this.$m.getU32(this.$o + 76); }
  set fdwvalidator(v: Oid) { this.$m.setU32(this.$o + 76, v); }
  get fdwconnection(): Oid { return this.$m.getU32(this.$o + 80); }
  set fdwconnection(v: Oid) { this.$m.setU32(this.$o + 80, v); }
  static of(p: any): FormData_pg_foreign_data_wrapper { return p === null || p.constructor === FormData_pg_foreign_data_wrapper ? p : p.$m !== undefined ? new FormData_pg_foreign_data_wrapper(p.$m, p.$o) : asView(FormData_pg_foreign_data_wrapper, p); }
  static at(p: Ptr, i: number): FormData_pg_foreign_data_wrapper { return new FormData_pg_foreign_data_wrapper(p.$m, p.$o + i * 84); }
  static from(p: Ptr, n: number): FormData_pg_foreign_data_wrapper { return new FormData_pg_foreign_data_wrapper(p.$m, p.$o + n); }
  static alloc(n: number = 84): FormData_pg_foreign_data_wrapper { const o = reserve(n); return new FormData_pg_foreign_data_wrapper(reserved, o); }
  static palloc(n: number = 84): FormData_pg_foreign_data_wrapper { const o = allocator.take(allocator.current(), n); return new FormData_pg_foreign_data_wrapper(reserved, o); }
  static $size = 84;
}

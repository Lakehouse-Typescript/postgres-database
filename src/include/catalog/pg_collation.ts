import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_collation extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** collation name */
  get collname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set collname(v: NameData) { this.collname.$set(v); }
  get collnamespace(): Oid { return this.$m.getU32(this.$o + 68); }
  set collnamespace(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  get collowner(): Oid { return this.$m.getU32(this.$o + 72); }
  set collowner(v: Oid) { this.$m.setU32(this.$o + 72, v); }
  /** see constants below */
  get collprovider(): number { return this.$m.getI8(this.$o + 76); }
  set collprovider(v: number) { this.$m.setI8(this.$o + 76, v); }
  get collisdeterministic(): boolean { return this.$m.getBool(this.$o + 77); }
  set collisdeterministic(v: boolean) { this.$m.setBool(this.$o + 77, v); }
  /** encoding for this collation; -1 = "all" */
  get collencoding(): number { return this.$m.getI32(this.$o + 80); }
  set collencoding(v: number) { this.$m.setI32(this.$o + 80, v); }
  static of(p: any): FormData_pg_collation { return p === null || p.constructor === FormData_pg_collation ? p : p.$m !== undefined ? new FormData_pg_collation(p.$m, p.$o) : asView(FormData_pg_collation, p); }
  static at(p: Ptr, i: number): FormData_pg_collation { return new FormData_pg_collation(p.$m, p.$o + i * 84); }
  static from(p: Ptr, n: number): FormData_pg_collation { return new FormData_pg_collation(p.$m, p.$o + n); }
  static alloc(n: number = 84): FormData_pg_collation { const o = reserve(n); return new FormData_pg_collation(reserved, o); }
  static palloc(n: number = 84): FormData_pg_collation { const o = allocator.take(allocator.current(), n); return new FormData_pg_collation(reserved, o); }
  static $size = 84;
}

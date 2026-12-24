import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_extension extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** extension name */
  get extname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set extname(v: NameData) { this.extname.$set(v); }
  /** extension owner */
  get extowner(): Oid { return this.$m.getU32(this.$o + 68); }
  set extowner(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  get extnamespace(): Oid { return this.$m.getU32(this.$o + 72); }
  set extnamespace(v: Oid) { this.$m.setU32(this.$o + 72, v); }
  /** if true, allow ALTER EXTENSION SET SCHEMA */
  get extrelocatable(): boolean { return this.$m.getBool(this.$o + 76); }
  set extrelocatable(v: boolean) { this.$m.setBool(this.$o + 76, v); }
  static of(p: any): FormData_pg_extension { return p === null || p.constructor === FormData_pg_extension ? p : p.$m !== undefined ? new FormData_pg_extension(p.$m, p.$o) : asView(FormData_pg_extension, p); }
  static at(p: Ptr, i: number): FormData_pg_extension { return new FormData_pg_extension(p.$m, p.$o + i * 80); }
  static from(p: Ptr, n: number): FormData_pg_extension { return new FormData_pg_extension(p.$m, p.$o + n); }
  static alloc(n: number = 80): FormData_pg_extension { const o = reserve(n); return new FormData_pg_extension(reserved, o); }
  static palloc(n: number = 80): FormData_pg_extension { const o = allocator.take(allocator.current(), n); return new FormData_pg_extension(reserved, o); }
  static $size = 80;
}

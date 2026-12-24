import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_enum extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** OID of owning enum type */
  get enumtypid(): Oid { return this.$m.getU32(this.$o + 4); }
  set enumtypid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** sort position of this enum value */
  get enumsortorder(): number { return this.$m.getF32(this.$o + 8); }
  set enumsortorder(v: number) { this.$m.setF32(this.$o + 8, v); }
  /** text representation of enum value */
  get enumlabel(): NameData { return new NameData(this.$m, this.$o + 12); }
  set enumlabel(v: NameData) { this.enumlabel.$set(v); }
  static of(p: any): FormData_pg_enum { return p === null || p.constructor === FormData_pg_enum ? p : p.$m !== undefined ? new FormData_pg_enum(p.$m, p.$o) : asView(FormData_pg_enum, p); }
  static at(p: Ptr, i: number): FormData_pg_enum { return new FormData_pg_enum(p.$m, p.$o + i * 76); }
  static from(p: Ptr, n: number): FormData_pg_enum { return new FormData_pg_enum(p.$m, p.$o + n); }
  static alloc(n: number = 76): FormData_pg_enum { const o = reserve(n); return new FormData_pg_enum(reserved, o); }
  static palloc(n: number = 76): FormData_pg_enum { const o = allocator.take(allocator.current(), n); return new FormData_pg_enum(reserved, o); }
  static $size = 76;
}

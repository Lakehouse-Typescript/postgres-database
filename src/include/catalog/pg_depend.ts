import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_depend extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get classid(): Oid { return this.$m.getU32(this.$o); }
  set classid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** OID of object itself */
  get objid(): Oid { return this.$m.getU32(this.$o + 4); }
  set objid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** column number, or 0 if not used */
  get objsubid(): number { return this.$m.getI32(this.$o + 8); }
  set objsubid(v: number) { this.$m.setI32(this.$o + 8, v); }
  get refclassid(): Oid { return this.$m.getU32(this.$o + 12); }
  set refclassid(v: Oid) { this.$m.setU32(this.$o + 12, v); }
  /** OID of object itself */
  get refobjid(): Oid { return this.$m.getU32(this.$o + 16); }
  set refobjid(v: Oid) { this.$m.setU32(this.$o + 16, v); }
  /** column number, or 0 if not used */
  get refobjsubid(): number { return this.$m.getI32(this.$o + 20); }
  set refobjsubid(v: number) { this.$m.setI32(this.$o + 20, v); }
  /** see codes in dependency.h */
  get deptype(): number { return this.$m.getI8(this.$o + 24); }
  set deptype(v: number) { this.$m.setI8(this.$o + 24, v); }
  static of(p: any): FormData_pg_depend { return p === null || p.constructor === FormData_pg_depend ? p : p.$m !== undefined ? new FormData_pg_depend(p.$m, p.$o) : asView(FormData_pg_depend, p); }
  static at(p: Ptr, i: number): FormData_pg_depend { return new FormData_pg_depend(p.$m, p.$o + i * 28); }
  static from(p: Ptr, n: number): FormData_pg_depend { return new FormData_pg_depend(p.$m, p.$o + n); }
  static alloc(n: number = 28): FormData_pg_depend { const o = reserve(n); return new FormData_pg_depend(reserved, o); }
  static palloc(n: number = 28): FormData_pg_depend { const o = allocator.take(allocator.current(), n); return new FormData_pg_depend(reserved, o); }
  static $size = 28;
}

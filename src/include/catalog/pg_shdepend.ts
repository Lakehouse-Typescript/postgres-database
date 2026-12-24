import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_shdepend extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get dbid(): Oid { return this.$m.getU32(this.$o); }
  set dbid(v: Oid) { this.$m.setU32(this.$o, v); }
  get classid(): Oid { return this.$m.getU32(this.$o + 4); }
  set classid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** OID of object itself */
  get objid(): Oid { return this.$m.getU32(this.$o + 8); }
  set objid(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  /** column number, or 0 if not used */
  get objsubid(): number { return this.$m.getI32(this.$o + 12); }
  set objsubid(v: number) { this.$m.setI32(this.$o + 12, v); }
  get refclassid(): Oid { return this.$m.getU32(this.$o + 16); }
  set refclassid(v: Oid) { this.$m.setU32(this.$o + 16, v); }
  /** OID of object itself */
  get refobjid(): Oid { return this.$m.getU32(this.$o + 20); }
  set refobjid(v: Oid) { this.$m.setU32(this.$o + 20, v); }
  /** see codes in dependency.h */
  get deptype(): number { return this.$m.getI8(this.$o + 24); }
  set deptype(v: number) { this.$m.setI8(this.$o + 24, v); }
  static of(p: any): FormData_pg_shdepend { return p === null || p.constructor === FormData_pg_shdepend ? p : p.$m !== undefined ? new FormData_pg_shdepend(p.$m, p.$o) : asView(FormData_pg_shdepend, p); }
  static at(p: Ptr, i: number): FormData_pg_shdepend { return new FormData_pg_shdepend(p.$m, p.$o + i * 28); }
  static from(p: Ptr, n: number): FormData_pg_shdepend { return new FormData_pg_shdepend(p.$m, p.$o + n); }
  static alloc(n: number = 28): FormData_pg_shdepend { const o = reserve(n); return new FormData_pg_shdepend(reserved, o); }
  static palloc(n: number = 28): FormData_pg_shdepend { const o = allocator.take(allocator.current(), n); return new FormData_pg_shdepend(reserved, o); }
  static $size = 28;
}

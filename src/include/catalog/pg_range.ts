import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { regproc } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_range extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get rngtypid(): Oid { return this.$m.getU32(this.$o); }
  set rngtypid(v: Oid) { this.$m.setU32(this.$o, v); }
  get rngsubtype(): Oid { return this.$m.getU32(this.$o + 4); }
  set rngsubtype(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get rngmultitypid(): Oid { return this.$m.getU32(this.$o + 8); }
  set rngmultitypid(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  get rngcollation(): Oid { return this.$m.getU32(this.$o + 12); }
  set rngcollation(v: Oid) { this.$m.setU32(this.$o + 12, v); }
  get rngsubopc(): Oid { return this.$m.getU32(this.$o + 16); }
  set rngsubopc(v: Oid) { this.$m.setU32(this.$o + 16, v); }
  get rngconstruct2(): regproc { return this.$m.getU32(this.$o + 20); }
  set rngconstruct2(v: regproc) { this.$m.setU32(this.$o + 20, v); }
  get rngconstruct3(): regproc { return this.$m.getU32(this.$o + 24); }
  set rngconstruct3(v: regproc) { this.$m.setU32(this.$o + 24, v); }
  get rngmltconstruct0(): regproc { return this.$m.getU32(this.$o + 28); }
  set rngmltconstruct0(v: regproc) { this.$m.setU32(this.$o + 28, v); }
  get rngmltconstruct1(): regproc { return this.$m.getU32(this.$o + 32); }
  set rngmltconstruct1(v: regproc) { this.$m.setU32(this.$o + 32, v); }
  get rngmltconstruct2(): regproc { return this.$m.getU32(this.$o + 36); }
  set rngmltconstruct2(v: regproc) { this.$m.setU32(this.$o + 36, v); }
  get rngcanonical(): regproc { return this.$m.getU32(this.$o + 40); }
  set rngcanonical(v: regproc) { this.$m.setU32(this.$o + 40, v); }
  get rngsubdiff(): regproc { return this.$m.getU32(this.$o + 44); }
  set rngsubdiff(v: regproc) { this.$m.setU32(this.$o + 44, v); }
  static of(p: any): FormData_pg_range { return p === null || p.constructor === FormData_pg_range ? p : p.$m !== undefined ? new FormData_pg_range(p.$m, p.$o) : asView(FormData_pg_range, p); }
  static at(p: Ptr, i: number): FormData_pg_range { return new FormData_pg_range(p.$m, p.$o + i * 48); }
  static from(p: Ptr, n: number): FormData_pg_range { return new FormData_pg_range(p.$m, p.$o + n); }
  static alloc(n: number = 48): FormData_pg_range { const o = reserve(n); return new FormData_pg_range(reserved, o); }
  static palloc(n: number = 48): FormData_pg_range { const o = allocator.take(allocator.current(), n); return new FormData_pg_range(reserved, o); }
  static $size = 48;
}

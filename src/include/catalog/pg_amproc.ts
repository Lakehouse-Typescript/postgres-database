import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { regproc } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_amproc extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get amprocfamily(): Oid { return this.$m.getU32(this.$o + 4); }
  set amprocfamily(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get amproclefttype(): Oid { return this.$m.getU32(this.$o + 8); }
  set amproclefttype(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  get amprocrighttype(): Oid { return this.$m.getU32(this.$o + 12); }
  set amprocrighttype(v: Oid) { this.$m.setU32(this.$o + 12, v); }
  get amprocnum(): number { return this.$m.getI16(this.$o + 16); }
  set amprocnum(v: number) { this.$m.setI16(this.$o + 16, v); }
  get amproc(): regproc { return this.$m.getU32(this.$o + 20); }
  set amproc(v: regproc) { this.$m.setU32(this.$o + 20, v); }
  static of(p: any): FormData_pg_amproc { return p === null || p.constructor === FormData_pg_amproc ? p : p.$m !== undefined ? new FormData_pg_amproc(p.$m, p.$o) : asView(FormData_pg_amproc, p); }
  static at(p: Ptr, i: number): FormData_pg_amproc { return new FormData_pg_amproc(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): FormData_pg_amproc { return new FormData_pg_amproc(p.$m, p.$o + n); }
  static alloc(n: number = 24): FormData_pg_amproc { const o = reserve(n); return new FormData_pg_amproc(reserved, o); }
  static palloc(n: number = 24): FormData_pg_amproc { const o = allocator.take(allocator.current(), n); return new FormData_pg_amproc(reserved, o); }
  static $size = 24;
}

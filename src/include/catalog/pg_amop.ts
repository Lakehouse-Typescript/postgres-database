import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_amop extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get amopfamily(): Oid { return this.$m.getU32(this.$o + 4); }
  set amopfamily(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get amoplefttype(): Oid { return this.$m.getU32(this.$o + 8); }
  set amoplefttype(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  get amoprighttype(): Oid { return this.$m.getU32(this.$o + 12); }
  set amoprighttype(v: Oid) { this.$m.setU32(this.$o + 12, v); }
  get amopstrategy(): number { return this.$m.getI16(this.$o + 16); }
  set amopstrategy(v: number) { this.$m.setI16(this.$o + 16, v); }
  get amoppurpose(): number { return this.$m.getI8(this.$o + 18); }
  set amoppurpose(v: number) { this.$m.setI8(this.$o + 18, v); }
  get amopopr(): Oid { return this.$m.getU32(this.$o + 20); }
  set amopopr(v: Oid) { this.$m.setU32(this.$o + 20, v); }
  get amopmethod(): Oid { return this.$m.getU32(this.$o + 24); }
  set amopmethod(v: Oid) { this.$m.setU32(this.$o + 24, v); }
  get amopsortfamily(): Oid { return this.$m.getU32(this.$o + 28); }
  set amopsortfamily(v: Oid) { this.$m.setU32(this.$o + 28, v); }
  static of(p: any): FormData_pg_amop { return p === null || p.constructor === FormData_pg_amop ? p : p.$m !== undefined ? new FormData_pg_amop(p.$m, p.$o) : asView(FormData_pg_amop, p); }
  static at(p: Ptr, i: number): FormData_pg_amop { return new FormData_pg_amop(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): FormData_pg_amop { return new FormData_pg_amop(p.$m, p.$o + n); }
  static alloc(n: number = 32): FormData_pg_amop { const o = reserve(n); return new FormData_pg_amop(reserved, o); }
  static palloc(n: number = 32): FormData_pg_amop { const o = allocator.take(allocator.current(), n); return new FormData_pg_amop(reserved, o); }
  static $size = 32;
}

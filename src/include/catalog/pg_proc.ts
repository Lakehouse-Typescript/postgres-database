import { NameData, oidvector } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { regproc } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_proc extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get proname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set proname(v: NameData) { this.proname.$set(v); }
  get pronamespace(): Oid { return this.$m.getU32(this.$o + 68); }
  set pronamespace(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  get proowner(): Oid { return this.$m.getU32(this.$o + 72); }
  set proowner(v: Oid) { this.$m.setU32(this.$o + 72, v); }
  get prolang(): Oid { return this.$m.getU32(this.$o + 76); }
  set prolang(v: Oid) { this.$m.setU32(this.$o + 76, v); }
  get procost(): number { return this.$m.getF32(this.$o + 80); }
  set procost(v: number) { this.$m.setF32(this.$o + 80, v); }
  get prorows(): number { return this.$m.getF32(this.$o + 84); }
  set prorows(v: number) { this.$m.setF32(this.$o + 84, v); }
  get provariadic(): Oid { return this.$m.getU32(this.$o + 88); }
  set provariadic(v: Oid) { this.$m.setU32(this.$o + 88, v); }
  get prosupport(): regproc { return this.$m.getU32(this.$o + 92); }
  set prosupport(v: regproc) { this.$m.setU32(this.$o + 92, v); }
  get prokind(): number { return this.$m.getI8(this.$o + 96); }
  set prokind(v: number) { this.$m.setI8(this.$o + 96, v); }
  get prosecdef(): boolean { return this.$m.getBool(this.$o + 97); }
  set prosecdef(v: boolean) { this.$m.setBool(this.$o + 97, v); }
  get proleakproof(): boolean { return this.$m.getBool(this.$o + 98); }
  set proleakproof(v: boolean) { this.$m.setBool(this.$o + 98, v); }
  get proisstrict(): boolean { return this.$m.getBool(this.$o + 99); }
  set proisstrict(v: boolean) { this.$m.setBool(this.$o + 99, v); }
  get proretset(): boolean { return this.$m.getBool(this.$o + 100); }
  set proretset(v: boolean) { this.$m.setBool(this.$o + 100, v); }
  get provolatile(): number { return this.$m.getI8(this.$o + 101); }
  set provolatile(v: number) { this.$m.setI8(this.$o + 101, v); }
  get proparallel(): number { return this.$m.getI8(this.$o + 102); }
  set proparallel(v: number) { this.$m.setI8(this.$o + 102, v); }
  get pronargs(): number { return this.$m.getI16(this.$o + 104); }
  set pronargs(v: number) { this.$m.setI16(this.$o + 104, v); }
  get pronargdefaults(): number { return this.$m.getI16(this.$o + 106); }
  set pronargdefaults(v: number) { this.$m.setI16(this.$o + 106, v); }
  get prorettype(): Oid { return this.$m.getU32(this.$o + 108); }
  set prorettype(v: Oid) { this.$m.setU32(this.$o + 108, v); }
  get proargtypes(): oidvector { return new oidvector(this.$m, this.$o + 112); }
  set proargtypes(v: oidvector) { this.proargtypes.$set(v); }
  static of(p: any): FormData_pg_proc { return p === null || p.constructor === FormData_pg_proc ? p : p.$m !== undefined ? new FormData_pg_proc(p.$m, p.$o) : asView(FormData_pg_proc, p); }
  static at(p: Ptr, i: number): FormData_pg_proc { return new FormData_pg_proc(p.$m, p.$o + i * 136); }
  static from(p: Ptr, n: number): FormData_pg_proc { return new FormData_pg_proc(p.$m, p.$o + n); }
  static alloc(n: number = 136): FormData_pg_proc { const o = reserve(n); return new FormData_pg_proc(reserved, o); }
  static palloc(n: number = 136): FormData_pg_proc { const o = allocator.take(allocator.current(), n); return new FormData_pg_proc(reserved, o); }
  static $size = 136;
}

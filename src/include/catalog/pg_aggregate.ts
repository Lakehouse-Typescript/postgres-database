import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { regproc } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_aggregate extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get aggfnoid(): regproc { return this.$m.getU32(this.$o); }
  set aggfnoid(v: regproc) { this.$m.setU32(this.$o, v); }
  get aggkind(): number { return this.$m.getI8(this.$o + 4); }
  set aggkind(v: number) { this.$m.setI8(this.$o + 4, v); }
  get aggnumdirectargs(): number { return this.$m.getI16(this.$o + 6); }
  set aggnumdirectargs(v: number) { this.$m.setI16(this.$o + 6, v); }
  get aggtransfn(): regproc { return this.$m.getU32(this.$o + 8); }
  set aggtransfn(v: regproc) { this.$m.setU32(this.$o + 8, v); }
  get aggfinalfn(): regproc { return this.$m.getU32(this.$o + 12); }
  set aggfinalfn(v: regproc) { this.$m.setU32(this.$o + 12, v); }
  get aggcombinefn(): regproc { return this.$m.getU32(this.$o + 16); }
  set aggcombinefn(v: regproc) { this.$m.setU32(this.$o + 16, v); }
  get aggserialfn(): regproc { return this.$m.getU32(this.$o + 20); }
  set aggserialfn(v: regproc) { this.$m.setU32(this.$o + 20, v); }
  get aggdeserialfn(): regproc { return this.$m.getU32(this.$o + 24); }
  set aggdeserialfn(v: regproc) { this.$m.setU32(this.$o + 24, v); }
  get aggmtransfn(): regproc { return this.$m.getU32(this.$o + 28); }
  set aggmtransfn(v: regproc) { this.$m.setU32(this.$o + 28, v); }
  get aggminvtransfn(): regproc { return this.$m.getU32(this.$o + 32); }
  set aggminvtransfn(v: regproc) { this.$m.setU32(this.$o + 32, v); }
  get aggmfinalfn(): regproc { return this.$m.getU32(this.$o + 36); }
  set aggmfinalfn(v: regproc) { this.$m.setU32(this.$o + 36, v); }
  get aggfinalextra(): boolean { return this.$m.getBool(this.$o + 40); }
  set aggfinalextra(v: boolean) { this.$m.setBool(this.$o + 40, v); }
  get aggmfinalextra(): boolean { return this.$m.getBool(this.$o + 41); }
  set aggmfinalextra(v: boolean) { this.$m.setBool(this.$o + 41, v); }
  get aggfinalmodify(): number { return this.$m.getI8(this.$o + 42); }
  set aggfinalmodify(v: number) { this.$m.setI8(this.$o + 42, v); }
  get aggmfinalmodify(): number { return this.$m.getI8(this.$o + 43); }
  set aggmfinalmodify(v: number) { this.$m.setI8(this.$o + 43, v); }
  get aggsortop(): Oid { return this.$m.getU32(this.$o + 44); }
  set aggsortop(v: Oid) { this.$m.setU32(this.$o + 44, v); }
  get aggtranstype(): Oid { return this.$m.getU32(this.$o + 48); }
  set aggtranstype(v: Oid) { this.$m.setU32(this.$o + 48, v); }
  get aggtransspace(): number { return this.$m.getI32(this.$o + 52); }
  set aggtransspace(v: number) { this.$m.setI32(this.$o + 52, v); }
  get aggmtranstype(): Oid { return this.$m.getU32(this.$o + 56); }
  set aggmtranstype(v: Oid) { this.$m.setU32(this.$o + 56, v); }
  get aggmtransspace(): number { return this.$m.getI32(this.$o + 60); }
  set aggmtransspace(v: number) { this.$m.setI32(this.$o + 60, v); }
  static of(p: any): FormData_pg_aggregate { return p === null || p.constructor === FormData_pg_aggregate ? p : p.$m !== undefined ? new FormData_pg_aggregate(p.$m, p.$o) : asView(FormData_pg_aggregate, p); }
  static at(p: Ptr, i: number): FormData_pg_aggregate { return new FormData_pg_aggregate(p.$m, p.$o + i * 64); }
  static from(p: Ptr, n: number): FormData_pg_aggregate { return new FormData_pg_aggregate(p.$m, p.$o + n); }
  static alloc(n: number = 64): FormData_pg_aggregate { const o = reserve(n); return new FormData_pg_aggregate(reserved, o); }
  static palloc(n: number = 64): FormData_pg_aggregate { const o = allocator.take(allocator.current(), n); return new FormData_pg_aggregate(reserved, o); }
  static $size = 64;
}

import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

/** Identify constraint type for lookup purposes */

export const CONSTRAINT_RELATION: number = 0;
export const CONSTRAINT_DOMAIN: number = 1;
export const CONSTRAINT_ASSERTION: number = 2;
export type ConstraintCategory = number;

export class FormData_pg_constraint extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** name of this constraint */
  get conname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set conname(v: NameData) { this.conname.$set(v); }
  get connamespace(): Oid { return this.$m.getU32(this.$o + 68); }
  set connamespace(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  /** constraint type; see codes below */
  get contype(): number { return this.$m.getI8(this.$o + 72); }
  set contype(v: number) { this.$m.setI8(this.$o + 72, v); }
  /** deferrable constraint? */
  get condeferrable(): boolean { return this.$m.getBool(this.$o + 73); }
  set condeferrable(v: boolean) { this.$m.setBool(this.$o + 73, v); }
  /** deferred by default? */
  get condeferred(): boolean { return this.$m.getBool(this.$o + 74); }
  set condeferred(v: boolean) { this.$m.setBool(this.$o + 74, v); }
  /** enforced constraint? */
  get conenforced(): boolean { return this.$m.getBool(this.$o + 75); }
  set conenforced(v: boolean) { this.$m.setBool(this.$o + 75, v); }
  /** constraint has been validated? */
  get convalidated(): boolean { return this.$m.getBool(this.$o + 76); }
  set convalidated(v: boolean) { this.$m.setBool(this.$o + 76, v); }
  get conrelid(): Oid { return this.$m.getU32(this.$o + 80); }
  set conrelid(v: Oid) { this.$m.setU32(this.$o + 80, v); }
  get contypid(): Oid { return this.$m.getU32(this.$o + 84); }
  set contypid(v: Oid) { this.$m.setU32(this.$o + 84, v); }
  get conindid(): Oid { return this.$m.getU32(this.$o + 88); }
  set conindid(v: Oid) { this.$m.setU32(this.$o + 88, v); }
  get conparentid(): Oid { return this.$m.getU32(this.$o + 92); }
  set conparentid(v: Oid) { this.$m.setU32(this.$o + 92, v); }
  get confrelid(): Oid { return this.$m.getU32(this.$o + 96); }
  set confrelid(v: Oid) { this.$m.setU32(this.$o + 96, v); }
  /** foreign key's ON UPDATE action */
  get confupdtype(): number { return this.$m.getI8(this.$o + 100); }
  set confupdtype(v: number) { this.$m.setI8(this.$o + 100, v); }
  /** foreign key's ON DELETE action */
  get confdeltype(): number { return this.$m.getI8(this.$o + 101); }
  set confdeltype(v: number) { this.$m.setI8(this.$o + 101, v); }
  /** foreign key's match type */
  get confmatchtype(): number { return this.$m.getI8(this.$o + 102); }
  set confmatchtype(v: number) { this.$m.setI8(this.$o + 102, v); }
  get conislocal(): boolean { return this.$m.getBool(this.$o + 103); }
  set conislocal(v: boolean) { this.$m.setBool(this.$o + 103, v); }
  get coninhcount(): number { return this.$m.getI16(this.$o + 104); }
  set coninhcount(v: number) { this.$m.setI16(this.$o + 104, v); }
  get connoinherit(): boolean { return this.$m.getBool(this.$o + 106); }
  set connoinherit(v: boolean) { this.$m.setBool(this.$o + 106, v); }
  get conperiod(): boolean { return this.$m.getBool(this.$o + 107); }
  set conperiod(v: boolean) { this.$m.setBool(this.$o + 107, v); }
  static of(p: any): FormData_pg_constraint { return p === null || p.constructor === FormData_pg_constraint ? p : p.$m !== undefined ? new FormData_pg_constraint(p.$m, p.$o) : asView(FormData_pg_constraint, p); }
  static at(p: Ptr, i: number): FormData_pg_constraint { return new FormData_pg_constraint(p.$m, p.$o + i * 108); }
  static from(p: Ptr, n: number): FormData_pg_constraint { return new FormData_pg_constraint(p.$m, p.$o + n); }
  static alloc(n: number = 108): FormData_pg_constraint { const o = reserve(n); return new FormData_pg_constraint(reserved, o); }
  static palloc(n: number = 108): FormData_pg_constraint { const o = allocator.take(allocator.current(), n); return new FormData_pg_constraint(reserved, o); }
  static $size = 108;
}

import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { TransactionId } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export const DATCONNLIMIT_UNLIMITED = -1;
export const DATCONNLIMIT_INVALID_DB = -2;

export class FormData_pg_database extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get datname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set datname(v: NameData) { this.datname.$set(v); }
  get datdba(): Oid { return this.$m.getU32(this.$o + 68); }
  set datdba(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  get encoding(): number { return this.$m.getI32(this.$o + 72); }
  set encoding(v: number) { this.$m.setI32(this.$o + 72, v); }
  get datlocprovider(): number { return this.$m.getI8(this.$o + 76); }
  set datlocprovider(v: number) { this.$m.setI8(this.$o + 76, v); }
  get datistemplate(): boolean { return this.$m.getBool(this.$o + 77); }
  set datistemplate(v: boolean) { this.$m.setBool(this.$o + 77, v); }
  get datallowconn(): boolean { return this.$m.getBool(this.$o + 78); }
  set datallowconn(v: boolean) { this.$m.setBool(this.$o + 78, v); }
  get dathasloginevt(): boolean { return this.$m.getBool(this.$o + 79); }
  set dathasloginevt(v: boolean) { this.$m.setBool(this.$o + 79, v); }
  get datconnlimit(): number { return this.$m.getI32(this.$o + 80); }
  set datconnlimit(v: number) { this.$m.setI32(this.$o + 80, v); }
  get datfrozenxid(): TransactionId { return this.$m.getU32(this.$o + 84); }
  set datfrozenxid(v: TransactionId) { this.$m.setU32(this.$o + 84, v); }
  get datminmxid(): TransactionId { return this.$m.getU32(this.$o + 88); }
  set datminmxid(v: TransactionId) { this.$m.setU32(this.$o + 88, v); }
  get dattablespace(): Oid { return this.$m.getU32(this.$o + 92); }
  set dattablespace(v: Oid) { this.$m.setU32(this.$o + 92, v); }
  static of(p: any): FormData_pg_database { return p === null || p.constructor === FormData_pg_database ? p : p.$m !== undefined ? new FormData_pg_database(p.$m, p.$o) : asView(FormData_pg_database, p); }
  static at(p: Ptr, i: number): FormData_pg_database { return new FormData_pg_database(p.$m, p.$o + i * 96); }
  static from(p: Ptr, n: number): FormData_pg_database { return new FormData_pg_database(p.$m, p.$o + n); }
  static alloc(n: number = 96): FormData_pg_database { const o = reserve(n); return new FormData_pg_database(reserved, o); }
  static palloc(n: number = 96): FormData_pg_database { const o = allocator.take(allocator.current(), n); return new FormData_pg_database(reserved, o); }
  static $size = 96;
}

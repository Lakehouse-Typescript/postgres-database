import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { TransactionId } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export const CLASS_TUPLE_SIZE = 144;

export class FormData_pg_class extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get relname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set relname(v: NameData) { this.relname.$set(v); }
  get relnamespace(): Oid { return this.$m.getU32(this.$o + 68); }
  set relnamespace(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  get reltype(): Oid { return this.$m.getU32(this.$o + 72); }
  set reltype(v: Oid) { this.$m.setU32(this.$o + 72, v); }
  get reloftype(): Oid { return this.$m.getU32(this.$o + 76); }
  set reloftype(v: Oid) { this.$m.setU32(this.$o + 76, v); }
  get relowner(): Oid { return this.$m.getU32(this.$o + 80); }
  set relowner(v: Oid) { this.$m.setU32(this.$o + 80, v); }
  get relam(): Oid { return this.$m.getU32(this.$o + 84); }
  set relam(v: Oid) { this.$m.setU32(this.$o + 84, v); }
  get relfilenode(): Oid { return this.$m.getU32(this.$o + 88); }
  set relfilenode(v: Oid) { this.$m.setU32(this.$o + 88, v); }
  get reltablespace(): Oid { return this.$m.getU32(this.$o + 92); }
  set reltablespace(v: Oid) { this.$m.setU32(this.$o + 92, v); }
  get relpages(): number { return this.$m.getI32(this.$o + 96); }
  set relpages(v: number) { this.$m.setI32(this.$o + 96, v); }
  get reltuples(): number { return this.$m.getF32(this.$o + 100); }
  set reltuples(v: number) { this.$m.setF32(this.$o + 100, v); }
  get relallvisible(): number { return this.$m.getI32(this.$o + 104); }
  set relallvisible(v: number) { this.$m.setI32(this.$o + 104, v); }
  get relallfrozen(): number { return this.$m.getI32(this.$o + 108); }
  set relallfrozen(v: number) { this.$m.setI32(this.$o + 108, v); }
  get reltoastrelid(): Oid { return this.$m.getU32(this.$o + 112); }
  set reltoastrelid(v: Oid) { this.$m.setU32(this.$o + 112, v); }
  get relhasindex(): boolean { return this.$m.getBool(this.$o + 116); }
  set relhasindex(v: boolean) { this.$m.setBool(this.$o + 116, v); }
  get relisshared(): boolean { return this.$m.getBool(this.$o + 117); }
  set relisshared(v: boolean) { this.$m.setBool(this.$o + 117, v); }
  get relpersistence(): number { return this.$m.getI8(this.$o + 118); }
  set relpersistence(v: number) { this.$m.setI8(this.$o + 118, v); }
  get relkind(): number { return this.$m.getI8(this.$o + 119); }
  set relkind(v: number) { this.$m.setI8(this.$o + 119, v); }
  /** genbki.pl will fill this in */
  get relnatts(): number { return this.$m.getI16(this.$o + 120); }
  set relnatts(v: number) { this.$m.setI16(this.$o + 120, v); }
  get relchecks(): number { return this.$m.getI16(this.$o + 122); }
  set relchecks(v: number) { this.$m.setI16(this.$o + 122, v); }
  get relhasrules(): boolean { return this.$m.getBool(this.$o + 124); }
  set relhasrules(v: boolean) { this.$m.setBool(this.$o + 124, v); }
  get relhastriggers(): boolean { return this.$m.getBool(this.$o + 125); }
  set relhastriggers(v: boolean) { this.$m.setBool(this.$o + 125, v); }
  get relhassubclass(): boolean { return this.$m.getBool(this.$o + 126); }
  set relhassubclass(v: boolean) { this.$m.setBool(this.$o + 126, v); }
  get relrowsecurity(): boolean { return this.$m.getBool(this.$o + 127); }
  set relrowsecurity(v: boolean) { this.$m.setBool(this.$o + 127, v); }
  get relforcerowsecurity(): boolean { return this.$m.getBool(this.$o + 128); }
  set relforcerowsecurity(v: boolean) { this.$m.setBool(this.$o + 128, v); }
  get relispopulated(): boolean { return this.$m.getBool(this.$o + 129); }
  set relispopulated(v: boolean) { this.$m.setBool(this.$o + 129, v); }
  get relreplident(): number { return this.$m.getI8(this.$o + 130); }
  set relreplident(v: number) { this.$m.setI8(this.$o + 130, v); }
  get relispartition(): boolean { return this.$m.getBool(this.$o + 131); }
  set relispartition(v: boolean) { this.$m.setBool(this.$o + 131, v); }
  get relrewrite(): Oid { return this.$m.getU32(this.$o + 132); }
  set relrewrite(v: Oid) { this.$m.setU32(this.$o + 132, v); }
  /** FirstNormalTransactionId */
  get relfrozenxid(): TransactionId { return this.$m.getU32(this.$o + 136); }
  set relfrozenxid(v: TransactionId) { this.$m.setU32(this.$o + 136, v); }
  /** FirstMultiXactId */
  get relminmxid(): TransactionId { return this.$m.getU32(this.$o + 140); }
  set relminmxid(v: TransactionId) { this.$m.setU32(this.$o + 140, v); }
  static of(p: any): FormData_pg_class { return p === null || p.constructor === FormData_pg_class ? p : p.$m !== undefined ? new FormData_pg_class(p.$m, p.$o) : asView(FormData_pg_class, p); }
  static at(p: Ptr, i: number): FormData_pg_class { return new FormData_pg_class(p.$m, p.$o + i * 144); }
  static from(p: Ptr, n: number): FormData_pg_class { return new FormData_pg_class(p.$m, p.$o + n); }
  static alloc(n: number = 144): FormData_pg_class { const o = reserve(n); return new FormData_pg_class(reserved, o); }
  static palloc(n: number = 144): FormData_pg_class { const o = allocator.take(allocator.current(), n); return new FormData_pg_class(reserved, o); }
  static $size = 144;
}

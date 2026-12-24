import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_authid extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** name of role */
  get rolname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set rolname(v: NameData) { this.rolname.$set(v); }
  /** read this field via superuser() only! */
  get rolsuper(): boolean { return this.$m.getBool(this.$o + 68); }
  set rolsuper(v: boolean) { this.$m.setBool(this.$o + 68, v); }
  /** inherit privileges from other roles? */
  get rolinherit(): boolean { return this.$m.getBool(this.$o + 69); }
  set rolinherit(v: boolean) { this.$m.setBool(this.$o + 69, v); }
  /** allowed to create more roles? */
  get rolcreaterole(): boolean { return this.$m.getBool(this.$o + 70); }
  set rolcreaterole(v: boolean) { this.$m.setBool(this.$o + 70, v); }
  /** allowed to create databases? */
  get rolcreatedb(): boolean { return this.$m.getBool(this.$o + 71); }
  set rolcreatedb(v: boolean) { this.$m.setBool(this.$o + 71, v); }
  /** allowed to log in as session user? */
  get rolcanlogin(): boolean { return this.$m.getBool(this.$o + 72); }
  set rolcanlogin(v: boolean) { this.$m.setBool(this.$o + 72, v); }
  /** role used for streaming replication */
  get rolreplication(): boolean { return this.$m.getBool(this.$o + 73); }
  set rolreplication(v: boolean) { this.$m.setBool(this.$o + 73, v); }
  /** bypasses row-level security? */
  get rolbypassrls(): boolean { return this.$m.getBool(this.$o + 74); }
  set rolbypassrls(v: boolean) { this.$m.setBool(this.$o + 74, v); }
  /** max connections allowed (-1=no limit) */
  get rolconnlimit(): number { return this.$m.getI32(this.$o + 76); }
  set rolconnlimit(v: number) { this.$m.setI32(this.$o + 76, v); }
  static of(p: any): FormData_pg_authid { return p === null || p.constructor === FormData_pg_authid ? p : p.$m !== undefined ? new FormData_pg_authid(p.$m, p.$o) : asView(FormData_pg_authid, p); }
  static at(p: Ptr, i: number): FormData_pg_authid { return new FormData_pg_authid(p.$m, p.$o + i * 80); }
  static from(p: Ptr, n: number): FormData_pg_authid { return new FormData_pg_authid(p.$m, p.$o + n); }
  static alloc(n: number = 80): FormData_pg_authid { const o = reserve(n); return new FormData_pg_authid(reserved, o); }
  static palloc(n: number = 80): FormData_pg_authid { const o = allocator.take(allocator.current(), n); return new FormData_pg_authid(reserved, o); }
  static $size = 80;
}

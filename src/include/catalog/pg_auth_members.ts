import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_auth_members extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get roleid(): Oid { return this.$m.getU32(this.$o + 4); }
  set roleid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get member(): Oid { return this.$m.getU32(this.$o + 8); }
  set member(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  get grantor(): Oid { return this.$m.getU32(this.$o + 12); }
  set grantor(v: Oid) { this.$m.setU32(this.$o + 12, v); }
  get admin_option(): boolean { return this.$m.getBool(this.$o + 16); }
  set admin_option(v: boolean) { this.$m.setBool(this.$o + 16, v); }
  get inherit_option(): boolean { return this.$m.getBool(this.$o + 17); }
  set inherit_option(v: boolean) { this.$m.setBool(this.$o + 17, v); }
  get set_option(): boolean { return this.$m.getBool(this.$o + 18); }
  set set_option(v: boolean) { this.$m.setBool(this.$o + 18, v); }
  static of(p: any): FormData_pg_auth_members { return p === null || p.constructor === FormData_pg_auth_members ? p : p.$m !== undefined ? new FormData_pg_auth_members(p.$m, p.$o) : asView(FormData_pg_auth_members, p); }
  static at(p: Ptr, i: number): FormData_pg_auth_members { return new FormData_pg_auth_members(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): FormData_pg_auth_members { return new FormData_pg_auth_members(p.$m, p.$o + n); }
  static alloc(n: number = 20): FormData_pg_auth_members { const o = reserve(n); return new FormData_pg_auth_members(reserved, o); }
  static palloc(n: number = 20): FormData_pg_auth_members { const o = allocator.take(allocator.current(), n); return new FormData_pg_auth_members(reserved, o); }
  static $size = 20;
}

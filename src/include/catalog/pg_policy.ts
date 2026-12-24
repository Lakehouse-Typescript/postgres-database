import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_policy extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** Policy name. */
  get polname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set polname(v: NameData) { this.polname.$set(v); }
  get polrelid(): Oid { return this.$m.getU32(this.$o + 68); }
  set polrelid(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  /** One of ACL_*_CHR, or '*' for all */
  get polcmd(): number { return this.$m.getI8(this.$o + 72); }
  set polcmd(v: number) { this.$m.setI8(this.$o + 72, v); }
  /** restrictive or permissive policy */
  get polpermissive(): boolean { return this.$m.getBool(this.$o + 73); }
  set polpermissive(v: boolean) { this.$m.setBool(this.$o + 73, v); }
  static of(p: any): FormData_pg_policy { return p === null || p.constructor === FormData_pg_policy ? p : p.$m !== undefined ? new FormData_pg_policy(p.$m, p.$o) : asView(FormData_pg_policy, p); }
  static at(p: Ptr, i: number): FormData_pg_policy { return new FormData_pg_policy(p.$m, p.$o + i * 76); }
  static from(p: Ptr, n: number): FormData_pg_policy { return new FormData_pg_policy(p.$m, p.$o + n); }
  static alloc(n: number = 76): FormData_pg_policy { const o = reserve(n); return new FormData_pg_policy(reserved, o); }
  static palloc(n: number = 76): FormData_pg_policy { const o = allocator.take(allocator.current(), n); return new FormData_pg_policy(reserved, o); }
  static $size = 76;
}

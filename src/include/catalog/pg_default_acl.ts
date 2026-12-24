import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_default_acl extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get defaclrole(): Oid { return this.$m.getU32(this.$o + 4); }
  set defaclrole(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get defaclnamespace(): Oid { return this.$m.getU32(this.$o + 8); }
  set defaclnamespace(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  /** see DEFACLOBJ_xxx constants below */
  get defaclobjtype(): number { return this.$m.getI8(this.$o + 12); }
  set defaclobjtype(v: number) { this.$m.setI8(this.$o + 12, v); }
  static of(p: any): FormData_pg_default_acl { return p === null || p.constructor === FormData_pg_default_acl ? p : p.$m !== undefined ? new FormData_pg_default_acl(p.$m, p.$o) : asView(FormData_pg_default_acl, p); }
  static at(p: Ptr, i: number): FormData_pg_default_acl { return new FormData_pg_default_acl(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): FormData_pg_default_acl { return new FormData_pg_default_acl(p.$m, p.$o + n); }
  static alloc(n: number = 16): FormData_pg_default_acl { const o = reserve(n); return new FormData_pg_default_acl(reserved, o); }
  static palloc(n: number = 16): FormData_pg_default_acl { const o = allocator.take(allocator.current(), n); return new FormData_pg_default_acl(reserved, o); }
  static $size = 16;
}

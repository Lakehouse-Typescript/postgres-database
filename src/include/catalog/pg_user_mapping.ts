import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_user_mapping extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get umuser(): Oid { return this.$m.getU32(this.$o + 4); }
  set umuser(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get umserver(): Oid { return this.$m.getU32(this.$o + 8); }
  set umserver(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  static of(p: any): FormData_pg_user_mapping { return p === null || p.constructor === FormData_pg_user_mapping ? p : p.$m !== undefined ? new FormData_pg_user_mapping(p.$m, p.$o) : asView(FormData_pg_user_mapping, p); }
  static at(p: Ptr, i: number): FormData_pg_user_mapping { return new FormData_pg_user_mapping(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): FormData_pg_user_mapping { return new FormData_pg_user_mapping(p.$m, p.$o + n); }
  static alloc(n: number = 12): FormData_pg_user_mapping { const o = reserve(n); return new FormData_pg_user_mapping(reserved, o); }
  static palloc(n: number = 12): FormData_pg_user_mapping { const o = allocator.take(allocator.current(), n); return new FormData_pg_user_mapping(reserved, o); }
  static $size = 12;
}

import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { regproc } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_transform extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get trftype(): Oid { return this.$m.getU32(this.$o + 4); }
  set trftype(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get trflang(): Oid { return this.$m.getU32(this.$o + 8); }
  set trflang(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  get trffromsql(): regproc { return this.$m.getU32(this.$o + 12); }
  set trffromsql(v: regproc) { this.$m.setU32(this.$o + 12, v); }
  get trftosql(): regproc { return this.$m.getU32(this.$o + 16); }
  set trftosql(v: regproc) { this.$m.setU32(this.$o + 16, v); }
  static of(p: any): FormData_pg_transform { return p === null || p.constructor === FormData_pg_transform ? p : p.$m !== undefined ? new FormData_pg_transform(p.$m, p.$o) : asView(FormData_pg_transform, p); }
  static at(p: Ptr, i: number): FormData_pg_transform { return new FormData_pg_transform(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): FormData_pg_transform { return new FormData_pg_transform(p.$m, p.$o + n); }
  static alloc(n: number = 20): FormData_pg_transform { const o = reserve(n); return new FormData_pg_transform(reserved, o); }
  static palloc(n: number = 20): FormData_pg_transform { const o = allocator.take(allocator.current(), n); return new FormData_pg_transform(reserved, o); }
  static $size = 20;
}

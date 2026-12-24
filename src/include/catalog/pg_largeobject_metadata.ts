import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_largeobject_metadata extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get lomowner(): Oid { return this.$m.getU32(this.$o + 4); }
  set lomowner(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  static of(p: any): FormData_pg_largeobject_metadata { return p === null || p.constructor === FormData_pg_largeobject_metadata ? p : p.$m !== undefined ? new FormData_pg_largeobject_metadata(p.$m, p.$o) : asView(FormData_pg_largeobject_metadata, p); }
  static at(p: Ptr, i: number): FormData_pg_largeobject_metadata { return new FormData_pg_largeobject_metadata(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): FormData_pg_largeobject_metadata { return new FormData_pg_largeobject_metadata(p.$m, p.$o + n); }
  static alloc(n: number = 8): FormData_pg_largeobject_metadata { const o = reserve(n); return new FormData_pg_largeobject_metadata(reserved, o); }
  static palloc(n: number = 8): FormData_pg_largeobject_metadata { const o = allocator.take(allocator.current(), n); return new FormData_pg_largeobject_metadata(reserved, o); }
  static $size = 8;
}

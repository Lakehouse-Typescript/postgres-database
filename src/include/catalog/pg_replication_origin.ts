import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_replication_origin extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get roident(): Oid { return this.$m.getU32(this.$o); }
  set roident(v: Oid) { this.$m.setU32(this.$o, v); }
  get roname(): Ptr { return new Ptr(this.$m, this.$o + 4); }
  static of(p: any): FormData_pg_replication_origin { return p === null || p.constructor === FormData_pg_replication_origin ? p : p.$m !== undefined ? new FormData_pg_replication_origin(p.$m, p.$o) : asView(FormData_pg_replication_origin, p); }
  static at(p: Ptr, i: number): FormData_pg_replication_origin { return new FormData_pg_replication_origin(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): FormData_pg_replication_origin { return new FormData_pg_replication_origin(p.$m, p.$o + n); }
  static alloc(n: number = 8): FormData_pg_replication_origin { const o = reserve(n); return new FormData_pg_replication_origin(reserved, o); }
  static palloc(n: number = 8): FormData_pg_replication_origin { const o = allocator.take(allocator.current(), n); return new FormData_pg_replication_origin(reserved, o); }
  static $size = 8;
}

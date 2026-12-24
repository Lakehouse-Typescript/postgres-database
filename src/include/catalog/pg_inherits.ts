import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_inherits extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get inhrelid(): Oid { return this.$m.getU32(this.$o); }
  set inhrelid(v: Oid) { this.$m.setU32(this.$o, v); }
  get inhparent(): Oid { return this.$m.getU32(this.$o + 4); }
  set inhparent(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get inhseqno(): number { return this.$m.getI32(this.$o + 8); }
  set inhseqno(v: number) { this.$m.setI32(this.$o + 8, v); }
  get inhdetachpending(): boolean { return this.$m.getBool(this.$o + 12); }
  set inhdetachpending(v: boolean) { this.$m.setBool(this.$o + 12, v); }
  static of(p: any): FormData_pg_inherits { return p === null || p.constructor === FormData_pg_inherits ? p : p.$m !== undefined ? new FormData_pg_inherits(p.$m, p.$o) : asView(FormData_pg_inherits, p); }
  static at(p: Ptr, i: number): FormData_pg_inherits { return new FormData_pg_inherits(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): FormData_pg_inherits { return new FormData_pg_inherits(p.$m, p.$o + n); }
  static alloc(n: number = 16): FormData_pg_inherits { const o = reserve(n); return new FormData_pg_inherits(reserved, o); }
  static palloc(n: number = 16): FormData_pg_inherits { const o = allocator.take(allocator.current(), n); return new FormData_pg_inherits(reserved, o); }
  static $size = 16;
}

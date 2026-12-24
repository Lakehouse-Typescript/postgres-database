import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_largeobject extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get loid(): Oid { return this.$m.getU32(this.$o); }
  set loid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** Page number (starting from 0) */
  get pageno(): number { return this.$m.getI32(this.$o + 4); }
  set pageno(v: number) { this.$m.setI32(this.$o + 4, v); }
  get data(): Ptr { return new Ptr(this.$m, this.$o + 8); }
  static of(p: any): FormData_pg_largeobject { return p === null || p.constructor === FormData_pg_largeobject ? p : p.$m !== undefined ? new FormData_pg_largeobject(p.$m, p.$o) : asView(FormData_pg_largeobject, p); }
  static at(p: Ptr, i: number): FormData_pg_largeobject { return new FormData_pg_largeobject(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): FormData_pg_largeobject { return new FormData_pg_largeobject(p.$m, p.$o + n); }
  static alloc(n: number = 12): FormData_pg_largeobject { const o = reserve(n); return new FormData_pg_largeobject(reserved, o); }
  static palloc(n: number = 12): FormData_pg_largeobject { const o = allocator.take(allocator.current(), n); return new FormData_pg_largeobject(reserved, o); }
  static $size = 12;
}

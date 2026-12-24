import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_cast extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get castsource(): Oid { return this.$m.getU32(this.$o + 4); }
  set castsource(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get casttarget(): Oid { return this.$m.getU32(this.$o + 8); }
  set casttarget(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  get castfunc(): Oid { return this.$m.getU32(this.$o + 12); }
  set castfunc(v: Oid) { this.$m.setU32(this.$o + 12, v); }
  get castcontext(): number { return this.$m.getI8(this.$o + 16); }
  set castcontext(v: number) { this.$m.setI8(this.$o + 16, v); }
  get castmethod(): number { return this.$m.getI8(this.$o + 17); }
  set castmethod(v: number) { this.$m.setI8(this.$o + 17, v); }
  static of(p: any): FormData_pg_cast { return p === null || p.constructor === FormData_pg_cast ? p : p.$m !== undefined ? new FormData_pg_cast(p.$m, p.$o) : asView(FormData_pg_cast, p); }
  static at(p: Ptr, i: number): FormData_pg_cast { return new FormData_pg_cast(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): FormData_pg_cast { return new FormData_pg_cast(p.$m, p.$o + n); }
  static alloc(n: number = 20): FormData_pg_cast { const o = reserve(n); return new FormData_pg_cast(reserved, o); }
  static palloc(n: number = 20): FormData_pg_cast { const o = allocator.take(allocator.current(), n); return new FormData_pg_cast(reserved, o); }
  static $size = 20;
}

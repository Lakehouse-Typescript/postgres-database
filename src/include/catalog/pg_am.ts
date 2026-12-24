import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { regproc } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_am extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get amname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set amname(v: NameData) { this.amname.$set(v); }
  get amhandler(): regproc { return this.$m.getU32(this.$o + 68); }
  set amhandler(v: regproc) { this.$m.setU32(this.$o + 68, v); }
  get amtype(): number { return this.$m.getI8(this.$o + 72); }
  set amtype(v: number) { this.$m.setI8(this.$o + 72, v); }
  static of(p: any): FormData_pg_am { return p === null || p.constructor === FormData_pg_am ? p : p.$m !== undefined ? new FormData_pg_am(p.$m, p.$o) : asView(FormData_pg_am, p); }
  static at(p: Ptr, i: number): FormData_pg_am { return new FormData_pg_am(p.$m, p.$o + i * 76); }
  static from(p: Ptr, n: number): FormData_pg_am { return new FormData_pg_am(p.$m, p.$o + n); }
  static alloc(n: number = 76): FormData_pg_am { const o = reserve(n); return new FormData_pg_am(reserved, o); }
  static palloc(n: number = 76): FormData_pg_am { const o = allocator.take(allocator.current(), n); return new FormData_pg_am(reserved, o); }
  static $size = 76;
}

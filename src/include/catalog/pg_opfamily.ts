import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_opfamily extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get opfmethod(): Oid { return this.$m.getU32(this.$o + 4); }
  set opfmethod(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get opfname(): NameData { return new NameData(this.$m, this.$o + 8); }
  set opfname(v: NameData) { this.opfname.$set(v); }
  get opfnamespace(): Oid { return this.$m.getU32(this.$o + 72); }
  set opfnamespace(v: Oid) { this.$m.setU32(this.$o + 72, v); }
  get opfowner(): Oid { return this.$m.getU32(this.$o + 76); }
  set opfowner(v: Oid) { this.$m.setU32(this.$o + 76, v); }
  static of(p: any): FormData_pg_opfamily { return p === null || p.constructor === FormData_pg_opfamily ? p : p.$m !== undefined ? new FormData_pg_opfamily(p.$m, p.$o) : asView(FormData_pg_opfamily, p); }
  static at(p: Ptr, i: number): FormData_pg_opfamily { return new FormData_pg_opfamily(p.$m, p.$o + i * 80); }
  static from(p: Ptr, n: number): FormData_pg_opfamily { return new FormData_pg_opfamily(p.$m, p.$o + n); }
  static alloc(n: number = 80): FormData_pg_opfamily { const o = reserve(n); return new FormData_pg_opfamily(reserved, o); }
  static palloc(n: number = 80): FormData_pg_opfamily { const o = allocator.take(allocator.current(), n); return new FormData_pg_opfamily(reserved, o); }
  static $size = 80;
}

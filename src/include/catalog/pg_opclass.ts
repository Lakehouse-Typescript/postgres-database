import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_opclass extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get opcmethod(): Oid { return this.$m.getU32(this.$o + 4); }
  set opcmethod(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get opcname(): NameData { return new NameData(this.$m, this.$o + 8); }
  set opcname(v: NameData) { this.opcname.$set(v); }
  get opcnamespace(): Oid { return this.$m.getU32(this.$o + 72); }
  set opcnamespace(v: Oid) { this.$m.setU32(this.$o + 72, v); }
  get opcowner(): Oid { return this.$m.getU32(this.$o + 76); }
  set opcowner(v: Oid) { this.$m.setU32(this.$o + 76, v); }
  get opcfamily(): Oid { return this.$m.getU32(this.$o + 80); }
  set opcfamily(v: Oid) { this.$m.setU32(this.$o + 80, v); }
  get opcintype(): Oid { return this.$m.getU32(this.$o + 84); }
  set opcintype(v: Oid) { this.$m.setU32(this.$o + 84, v); }
  get opcdefault(): boolean { return this.$m.getBool(this.$o + 88); }
  set opcdefault(v: boolean) { this.$m.setBool(this.$o + 88, v); }
  get opckeytype(): Oid { return this.$m.getU32(this.$o + 92); }
  set opckeytype(v: Oid) { this.$m.setU32(this.$o + 92, v); }
  static of(p: any): FormData_pg_opclass { return p === null || p.constructor === FormData_pg_opclass ? p : p.$m !== undefined ? new FormData_pg_opclass(p.$m, p.$o) : asView(FormData_pg_opclass, p); }
  static at(p: Ptr, i: number): FormData_pg_opclass { return new FormData_pg_opclass(p.$m, p.$o + i * 96); }
  static from(p: Ptr, n: number): FormData_pg_opclass { return new FormData_pg_opclass(p.$m, p.$o + n); }
  static alloc(n: number = 96): FormData_pg_opclass { const o = reserve(n); return new FormData_pg_opclass(reserved, o); }
  static palloc(n: number = 96): FormData_pg_opclass { const o = allocator.take(allocator.current(), n); return new FormData_pg_opclass(reserved, o); }
  static $size = 96;
}

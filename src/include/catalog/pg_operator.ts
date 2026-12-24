import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { regproc } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_operator extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get oprname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set oprname(v: NameData) { this.oprname.$set(v); }
  get oprnamespace(): Oid { return this.$m.getU32(this.$o + 68); }
  set oprnamespace(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  get oprowner(): Oid { return this.$m.getU32(this.$o + 72); }
  set oprowner(v: Oid) { this.$m.setU32(this.$o + 72, v); }
  get oprkind(): number { return this.$m.getI8(this.$o + 76); }
  set oprkind(v: number) { this.$m.setI8(this.$o + 76, v); }
  get oprcanmerge(): boolean { return this.$m.getBool(this.$o + 77); }
  set oprcanmerge(v: boolean) { this.$m.setBool(this.$o + 77, v); }
  get oprcanhash(): boolean { return this.$m.getBool(this.$o + 78); }
  set oprcanhash(v: boolean) { this.$m.setBool(this.$o + 78, v); }
  get oprleft(): Oid { return this.$m.getU32(this.$o + 80); }
  set oprleft(v: Oid) { this.$m.setU32(this.$o + 80, v); }
  get oprright(): Oid { return this.$m.getU32(this.$o + 84); }
  set oprright(v: Oid) { this.$m.setU32(this.$o + 84, v); }
  get oprresult(): Oid { return this.$m.getU32(this.$o + 88); }
  set oprresult(v: Oid) { this.$m.setU32(this.$o + 88, v); }
  get oprcom(): Oid { return this.$m.getU32(this.$o + 92); }
  set oprcom(v: Oid) { this.$m.setU32(this.$o + 92, v); }
  get oprnegate(): Oid { return this.$m.getU32(this.$o + 96); }
  set oprnegate(v: Oid) { this.$m.setU32(this.$o + 96, v); }
  get oprcode(): regproc { return this.$m.getU32(this.$o + 100); }
  set oprcode(v: regproc) { this.$m.setU32(this.$o + 100, v); }
  get oprrest(): regproc { return this.$m.getU32(this.$o + 104); }
  set oprrest(v: regproc) { this.$m.setU32(this.$o + 104, v); }
  get oprjoin(): regproc { return this.$m.getU32(this.$o + 108); }
  set oprjoin(v: regproc) { this.$m.setU32(this.$o + 108, v); }
  static of(p: any): FormData_pg_operator { return p === null || p.constructor === FormData_pg_operator ? p : p.$m !== undefined ? new FormData_pg_operator(p.$m, p.$o) : asView(FormData_pg_operator, p); }
  static at(p: Ptr, i: number): FormData_pg_operator { return new FormData_pg_operator(p.$m, p.$o + i * 112); }
  static from(p: Ptr, n: number): FormData_pg_operator { return new FormData_pg_operator(p.$m, p.$o + n); }
  static alloc(n: number = 112): FormData_pg_operator { const o = reserve(n); return new FormData_pg_operator(reserved, o); }
  static palloc(n: number = 112): FormData_pg_operator { const o = allocator.take(allocator.current(), n); return new FormData_pg_operator(reserved, o); }
  static $size = 112;
}

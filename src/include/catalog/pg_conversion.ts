import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { regproc } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_conversion extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get conname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set conname(v: NameData) { this.conname.$set(v); }
  get connamespace(): Oid { return this.$m.getU32(this.$o + 68); }
  set connamespace(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  get conowner(): Oid { return this.$m.getU32(this.$o + 72); }
  set conowner(v: Oid) { this.$m.setU32(this.$o + 72, v); }
  get conforencoding(): number { return this.$m.getI32(this.$o + 76); }
  set conforencoding(v: number) { this.$m.setI32(this.$o + 76, v); }
  get contoencoding(): number { return this.$m.getI32(this.$o + 80); }
  set contoencoding(v: number) { this.$m.setI32(this.$o + 80, v); }
  get conproc(): regproc { return this.$m.getU32(this.$o + 84); }
  set conproc(v: regproc) { this.$m.setU32(this.$o + 84, v); }
  get condefault(): boolean { return this.$m.getBool(this.$o + 88); }
  set condefault(v: boolean) { this.$m.setBool(this.$o + 88, v); }
  static of(p: any): FormData_pg_conversion { return p === null || p.constructor === FormData_pg_conversion ? p : p.$m !== undefined ? new FormData_pg_conversion(p.$m, p.$o) : asView(FormData_pg_conversion, p); }
  static at(p: Ptr, i: number): FormData_pg_conversion { return new FormData_pg_conversion(p.$m, p.$o + i * 92); }
  static from(p: Ptr, n: number): FormData_pg_conversion { return new FormData_pg_conversion(p.$m, p.$o + n); }
  static alloc(n: number = 92): FormData_pg_conversion { const o = reserve(n); return new FormData_pg_conversion(reserved, o); }
  static palloc(n: number = 92): FormData_pg_conversion { const o = allocator.take(allocator.current(), n); return new FormData_pg_conversion(reserved, o); }
  static $size = 92;
}

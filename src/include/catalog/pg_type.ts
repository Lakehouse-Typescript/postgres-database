import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { regproc } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_type extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get typname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set typname(v: NameData) { this.typname.$set(v); }
  get typnamespace(): Oid { return this.$m.getU32(this.$o + 68); }
  set typnamespace(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  get typowner(): Oid { return this.$m.getU32(this.$o + 72); }
  set typowner(v: Oid) { this.$m.setU32(this.$o + 72, v); }
  get typlen(): number { return this.$m.getI16(this.$o + 76); }
  set typlen(v: number) { this.$m.setI16(this.$o + 76, v); }
  get typbyval(): boolean { return this.$m.getBool(this.$o + 78); }
  set typbyval(v: boolean) { this.$m.setBool(this.$o + 78, v); }
  get typtype(): number { return this.$m.getI8(this.$o + 79); }
  set typtype(v: number) { this.$m.setI8(this.$o + 79, v); }
  get typcategory(): number { return this.$m.getI8(this.$o + 80); }
  set typcategory(v: number) { this.$m.setI8(this.$o + 80, v); }
  get typispreferred(): boolean { return this.$m.getBool(this.$o + 81); }
  set typispreferred(v: boolean) { this.$m.setBool(this.$o + 81, v); }
  get typisdefined(): boolean { return this.$m.getBool(this.$o + 82); }
  set typisdefined(v: boolean) { this.$m.setBool(this.$o + 82, v); }
  get typdelim(): number { return this.$m.getI8(this.$o + 83); }
  set typdelim(v: number) { this.$m.setI8(this.$o + 83, v); }
  get typrelid(): Oid { return this.$m.getU32(this.$o + 84); }
  set typrelid(v: Oid) { this.$m.setU32(this.$o + 84, v); }
  get typsubscript(): regproc { return this.$m.getU32(this.$o + 88); }
  set typsubscript(v: regproc) { this.$m.setU32(this.$o + 88, v); }
  get typelem(): Oid { return this.$m.getU32(this.$o + 92); }
  set typelem(v: Oid) { this.$m.setU32(this.$o + 92, v); }
  get typarray(): Oid { return this.$m.getU32(this.$o + 96); }
  set typarray(v: Oid) { this.$m.setU32(this.$o + 96, v); }
  get typinput(): regproc { return this.$m.getU32(this.$o + 100); }
  set typinput(v: regproc) { this.$m.setU32(this.$o + 100, v); }
  get typoutput(): regproc { return this.$m.getU32(this.$o + 104); }
  set typoutput(v: regproc) { this.$m.setU32(this.$o + 104, v); }
  get typreceive(): regproc { return this.$m.getU32(this.$o + 108); }
  set typreceive(v: regproc) { this.$m.setU32(this.$o + 108, v); }
  get typsend(): regproc { return this.$m.getU32(this.$o + 112); }
  set typsend(v: regproc) { this.$m.setU32(this.$o + 112, v); }
  get typmodin(): regproc { return this.$m.getU32(this.$o + 116); }
  set typmodin(v: regproc) { this.$m.setU32(this.$o + 116, v); }
  get typmodout(): regproc { return this.$m.getU32(this.$o + 120); }
  set typmodout(v: regproc) { this.$m.setU32(this.$o + 120, v); }
  get typanalyze(): regproc { return this.$m.getU32(this.$o + 124); }
  set typanalyze(v: regproc) { this.$m.setU32(this.$o + 124, v); }
  get typalign(): number { return this.$m.getI8(this.$o + 128); }
  set typalign(v: number) { this.$m.setI8(this.$o + 128, v); }
  get typstorage(): number { return this.$m.getI8(this.$o + 129); }
  set typstorage(v: number) { this.$m.setI8(this.$o + 129, v); }
  get typnotnull(): boolean { return this.$m.getBool(this.$o + 130); }
  set typnotnull(v: boolean) { this.$m.setBool(this.$o + 130, v); }
  get typbasetype(): Oid { return this.$m.getU32(this.$o + 132); }
  set typbasetype(v: Oid) { this.$m.setU32(this.$o + 132, v); }
  get typtypmod(): number { return this.$m.getI32(this.$o + 136); }
  set typtypmod(v: number) { this.$m.setI32(this.$o + 136, v); }
  get typndims(): number { return this.$m.getI32(this.$o + 140); }
  set typndims(v: number) { this.$m.setI32(this.$o + 140, v); }
  get typcollation(): Oid { return this.$m.getU32(this.$o + 144); }
  set typcollation(v: Oid) { this.$m.setU32(this.$o + 144, v); }
  static of(p: any): FormData_pg_type { return p === null || p.constructor === FormData_pg_type ? p : p.$m !== undefined ? new FormData_pg_type(p.$m, p.$o) : asView(FormData_pg_type, p); }
  static at(p: Ptr, i: number): FormData_pg_type { return new FormData_pg_type(p.$m, p.$o + i * 148); }
  static from(p: Ptr, n: number): FormData_pg_type { return new FormData_pg_type(p.$m, p.$o + n); }
  static alloc(n: number = 148): FormData_pg_type { const o = reserve(n); return new FormData_pg_type(reserved, o); }
  static palloc(n: number = 148): FormData_pg_type { const o = allocator.take(allocator.current(), n); return new FormData_pg_type(reserved, o); }
  static $size = 148;
}

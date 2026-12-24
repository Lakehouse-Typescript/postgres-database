import { NameData } from '../c.ts';
import { NullableDatum } from '../postgres.ts';
import { Layout, Mem, Ptr, View, allocator, asView, bare, elemAt, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export const ATTRIBUTE_FIXED_PART_SIZE = 100;

export class FormData_pg_attribute extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get attrelid(): Oid { return this.$m.getU32(this.$o); }
  set attrelid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** name of attribute */
  get attname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set attname(v: NameData) { this.attname.$set(v); }
  get atttypid(): Oid { return this.$m.getU32(this.$o + 68); }
  set atttypid(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  get attlen(): number { return this.$m.getI16(this.$o + 72); }
  set attlen(v: number) { this.$m.setI16(this.$o + 72, v); }
  get attnum(): number { return this.$m.getI16(this.$o + 74); }
  set attnum(v: number) { this.$m.setI16(this.$o + 74, v); }
  get atttypmod(): number { return this.$m.getI32(this.$o + 76); }
  set atttypmod(v: number) { this.$m.setI32(this.$o + 76, v); }
  get attndims(): number { return this.$m.getI16(this.$o + 80); }
  set attndims(v: number) { this.$m.setI16(this.$o + 80, v); }
  get attbyval(): boolean { return this.$m.getBool(this.$o + 82); }
  set attbyval(v: boolean) { this.$m.setBool(this.$o + 82, v); }
  get attalign(): number { return this.$m.getI8(this.$o + 83); }
  set attalign(v: number) { this.$m.setI8(this.$o + 83, v); }
  get attstorage(): number { return this.$m.getI8(this.$o + 84); }
  set attstorage(v: number) { this.$m.setI8(this.$o + 84, v); }
  get attcompression(): number { return this.$m.getI8(this.$o + 85); }
  set attcompression(v: number) { this.$m.setI8(this.$o + 85, v); }
  get attnotnull(): boolean { return this.$m.getBool(this.$o + 86); }
  set attnotnull(v: boolean) { this.$m.setBool(this.$o + 86, v); }
  get atthasdef(): boolean { return this.$m.getBool(this.$o + 87); }
  set atthasdef(v: boolean) { this.$m.setBool(this.$o + 87, v); }
  get atthasmissing(): boolean { return this.$m.getBool(this.$o + 88); }
  set atthasmissing(v: boolean) { this.$m.setBool(this.$o + 88, v); }
  get attidentity(): number { return this.$m.getI8(this.$o + 89); }
  set attidentity(v: number) { this.$m.setI8(this.$o + 89, v); }
  get attgenerated(): number { return this.$m.getI8(this.$o + 90); }
  set attgenerated(v: number) { this.$m.setI8(this.$o + 90, v); }
  get attisdropped(): boolean { return this.$m.getBool(this.$o + 91); }
  set attisdropped(v: boolean) { this.$m.setBool(this.$o + 91, v); }
  get attislocal(): boolean { return this.$m.getBool(this.$o + 92); }
  set attislocal(v: boolean) { this.$m.setBool(this.$o + 92, v); }
  get attinhcount(): number { return this.$m.getI16(this.$o + 94); }
  set attinhcount(v: number) { this.$m.setI16(this.$o + 94, v); }
  get attcollation(): Oid { return this.$m.getU32(this.$o + 96); }
  set attcollation(v: Oid) { this.$m.setU32(this.$o + 96, v); }
  static of(p: any): FormData_pg_attribute { return p === null || p.constructor === FormData_pg_attribute ? p : p.$m !== undefined ? new FormData_pg_attribute(p.$m, p.$o) : asView(FormData_pg_attribute, p); }
  static at(p: Ptr, i: number): FormData_pg_attribute { return new FormData_pg_attribute(p.$m, p.$o + i * 100); }
  static from(p: Ptr, n: number): FormData_pg_attribute { return new FormData_pg_attribute(p.$m, p.$o + n); }
  static alloc(n: number = 100): FormData_pg_attribute { const o = reserve(n); return new FormData_pg_attribute(reserved, o); }
  static palloc(n: number = 100): FormData_pg_attribute { const o = allocator.take(allocator.current(), n); return new FormData_pg_attribute(reserved, o); }
  static $size = 100;
}

/**
 * FormExtraData_pg_attribute contains (some of) the fields that are not in
 * FormData_pg_attribute because they are excluded by CATALOG_VARLEN.  It is
 * meant to be used by DDL code so that the combination of
 * FormData_pg_attribute (often via tuple descriptor) and
 * FormExtraData_pg_attribute can be used to pass around all the information
 * about an attribute.  Fields can be included here as needed.
 */
export class FormExtraData_pg_attribute extends bare(NullableDatum) {
  attoptions: NullableDatum = new NullableDatum();
  constructor() { super(); this.value$v = 0; this.value$p = null; this.isnull$v = false; this.isnull$p = null; }
  $copy(s: any): void { super.$copy(s); this.attoptions.$set(s.attoptions); }
  $clear(): void { super.$clear(); this.attoptions.$zero(); }
  static at(p: FormExtraData_pg_attribute, i: number): FormExtraData_pg_attribute { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["attoptions", 16, "obj", 0, () => NullableDatum]];
}

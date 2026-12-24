import { NameData, int2vector } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_trigger extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get tgrelid(): Oid { return this.$m.getU32(this.$o + 4); }
  set tgrelid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get tgparentid(): Oid { return this.$m.getU32(this.$o + 8); }
  set tgparentid(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  /** trigger's name */
  get tgname(): NameData { return new NameData(this.$m, this.$o + 12); }
  set tgname(v: NameData) { this.tgname.$set(v); }
  /** OID of function to be called */
  get tgfoid(): Oid { return this.$m.getU32(this.$o + 76); }
  set tgfoid(v: Oid) { this.$m.setU32(this.$o + 76, v); }
  get tgtype(): number { return this.$m.getI16(this.$o + 80); }
  set tgtype(v: number) { this.$m.setI16(this.$o + 80, v); }
  get tgenabled(): number { return this.$m.getI8(this.$o + 82); }
  set tgenabled(v: number) { this.$m.setI8(this.$o + 82, v); }
  /** trigger is system-generated */
  get tgisinternal(): boolean { return this.$m.getBool(this.$o + 83); }
  set tgisinternal(v: boolean) { this.$m.setBool(this.$o + 83, v); }
  get tgconstrrelid(): Oid { return this.$m.getU32(this.$o + 84); }
  set tgconstrrelid(v: Oid) { this.$m.setU32(this.$o + 84, v); }
  get tgconstrindid(): Oid { return this.$m.getU32(this.$o + 88); }
  set tgconstrindid(v: Oid) { this.$m.setU32(this.$o + 88, v); }
  get tgconstraint(): Oid { return this.$m.getU32(this.$o + 92); }
  set tgconstraint(v: Oid) { this.$m.setU32(this.$o + 92, v); }
  /** constraint trigger is deferrable */
  get tgdeferrable(): boolean { return this.$m.getBool(this.$o + 96); }
  set tgdeferrable(v: boolean) { this.$m.setBool(this.$o + 96, v); }
  /** constraint trigger is deferred initially */
  get tginitdeferred(): boolean { return this.$m.getBool(this.$o + 97); }
  set tginitdeferred(v: boolean) { this.$m.setBool(this.$o + 97, v); }
  /** # of extra arguments in tgargs */
  get tgnargs(): number { return this.$m.getI16(this.$o + 98); }
  set tgnargs(v: number) { this.$m.setI16(this.$o + 98, v); }
  get tgattr(): int2vector { return new int2vector(this.$m, this.$o + 100); }
  set tgattr(v: int2vector) { this.tgattr.$set(v); }
  static of(p: any): FormData_pg_trigger { return p === null || p.constructor === FormData_pg_trigger ? p : p.$m !== undefined ? new FormData_pg_trigger(p.$m, p.$o) : asView(FormData_pg_trigger, p); }
  static at(p: Ptr, i: number): FormData_pg_trigger { return new FormData_pg_trigger(p.$m, p.$o + i * 124); }
  static from(p: Ptr, n: number): FormData_pg_trigger { return new FormData_pg_trigger(p.$m, p.$o + n); }
  static alloc(n: number = 124): FormData_pg_trigger { const o = reserve(n); return new FormData_pg_trigger(reserved, o); }
  static palloc(n: number = 124): FormData_pg_trigger { const o = allocator.take(allocator.current(), n); return new FormData_pg_trigger(reserved, o); }
  static $size = 124;
}

import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_event_trigger extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** trigger's name */
  get evtname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set evtname(v: NameData) { this.evtname.$set(v); }
  /** trigger's event */
  get evtevent(): NameData { return new NameData(this.$m, this.$o + 68); }
  set evtevent(v: NameData) { this.evtevent.$set(v); }
  /** trigger's owner */
  get evtowner(): Oid { return this.$m.getU32(this.$o + 132); }
  set evtowner(v: Oid) { this.$m.setU32(this.$o + 132, v); }
  get evtfoid(): Oid { return this.$m.getU32(this.$o + 136); }
  set evtfoid(v: Oid) { this.$m.setU32(this.$o + 136, v); }
  get evtenabled(): number { return this.$m.getI8(this.$o + 140); }
  set evtenabled(v: number) { this.$m.setI8(this.$o + 140, v); }
  static of(p: any): FormData_pg_event_trigger { return p === null || p.constructor === FormData_pg_event_trigger ? p : p.$m !== undefined ? new FormData_pg_event_trigger(p.$m, p.$o) : asView(FormData_pg_event_trigger, p); }
  static at(p: Ptr, i: number): FormData_pg_event_trigger { return new FormData_pg_event_trigger(p.$m, p.$o + i * 144); }
  static from(p: Ptr, n: number): FormData_pg_event_trigger { return new FormData_pg_event_trigger(p.$m, p.$o + n); }
  static alloc(n: number = 144): FormData_pg_event_trigger { const o = reserve(n); return new FormData_pg_event_trigger(reserved, o); }
  static palloc(n: number = 144): FormData_pg_event_trigger { const o = allocator.take(allocator.current(), n); return new FormData_pg_event_trigger(reserved, o); }
  static $size = 144;
}

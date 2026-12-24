import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_language extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get lanname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set lanname(v: NameData) { this.lanname.$set(v); }
  get lanowner(): Oid { return this.$m.getU32(this.$o + 68); }
  set lanowner(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  get lanispl(): boolean { return this.$m.getBool(this.$o + 72); }
  set lanispl(v: boolean) { this.$m.setBool(this.$o + 72, v); }
  get lanpltrusted(): boolean { return this.$m.getBool(this.$o + 73); }
  set lanpltrusted(v: boolean) { this.$m.setBool(this.$o + 73, v); }
  get lanplcallfoid(): Oid { return this.$m.getU32(this.$o + 76); }
  set lanplcallfoid(v: Oid) { this.$m.setU32(this.$o + 76, v); }
  get laninline(): Oid { return this.$m.getU32(this.$o + 80); }
  set laninline(v: Oid) { this.$m.setU32(this.$o + 80, v); }
  get lanvalidator(): Oid { return this.$m.getU32(this.$o + 84); }
  set lanvalidator(v: Oid) { this.$m.setU32(this.$o + 84, v); }
  static of(p: any): FormData_pg_language { return p === null || p.constructor === FormData_pg_language ? p : p.$m !== undefined ? new FormData_pg_language(p.$m, p.$o) : asView(FormData_pg_language, p); }
  static at(p: Ptr, i: number): FormData_pg_language { return new FormData_pg_language(p.$m, p.$o + i * 88); }
  static from(p: Ptr, n: number): FormData_pg_language { return new FormData_pg_language(p.$m, p.$o + n); }
  static alloc(n: number = 88): FormData_pg_language { const o = reserve(n); return new FormData_pg_language(reserved, o); }
  static palloc(n: number = 88): FormData_pg_language { const o = allocator.take(allocator.current(), n); return new FormData_pg_language(reserved, o); }
  static $size = 88;
}

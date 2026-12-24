import { NameData, int2vector } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_statistic_ext extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get stxrelid(): Oid { return this.$m.getU32(this.$o + 4); }
  set stxrelid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** statistics object name */
  get stxname(): NameData { return new NameData(this.$m, this.$o + 8); }
  set stxname(v: NameData) { this.stxname.$set(v); }
  get stxnamespace(): Oid { return this.$m.getU32(this.$o + 72); }
  set stxnamespace(v: Oid) { this.$m.setU32(this.$o + 72, v); }
  /** statistics object's owner */
  get stxowner(): Oid { return this.$m.getU32(this.$o + 76); }
  set stxowner(v: Oid) { this.$m.setU32(this.$o + 76, v); }
  /** array of column keys */
  get stxkeys(): int2vector { return new int2vector(this.$m, this.$o + 80); }
  set stxkeys(v: int2vector) { this.stxkeys.$set(v); }
  static of(p: any): FormData_pg_statistic_ext { return p === null || p.constructor === FormData_pg_statistic_ext ? p : p.$m !== undefined ? new FormData_pg_statistic_ext(p.$m, p.$o) : asView(FormData_pg_statistic_ext, p); }
  static at(p: Ptr, i: number): FormData_pg_statistic_ext { return new FormData_pg_statistic_ext(p.$m, p.$o + i * 104); }
  static from(p: Ptr, n: number): FormData_pg_statistic_ext { return new FormData_pg_statistic_ext(p.$m, p.$o + n); }
  static alloc(n: number = 104): FormData_pg_statistic_ext { const o = reserve(n); return new FormData_pg_statistic_ext(reserved, o); }
  static palloc(n: number = 104): FormData_pg_statistic_ext { const o = allocator.take(allocator.current(), n); return new FormData_pg_statistic_ext(reserved, o); }
  static $size = 104;
}

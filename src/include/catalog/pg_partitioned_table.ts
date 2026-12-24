import { int2vector } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_partitioned_table extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** partitioned table oid */
  get partrelid(): Oid { return this.$m.getU32(this.$o); }
  set partrelid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** partitioning strategy */
  get partstrat(): number { return this.$m.getI8(this.$o + 4); }
  set partstrat(v: number) { this.$m.setI8(this.$o + 4, v); }
  /** number of partition key columns */
  get partnatts(): number { return this.$m.getI16(this.$o + 6); }
  set partnatts(v: number) { this.$m.setI16(this.$o + 6, v); }
  get partdefid(): Oid { return this.$m.getU32(this.$o + 8); }
  set partdefid(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  get partattrs(): int2vector { return new int2vector(this.$m, this.$o + 12); }
  set partattrs(v: int2vector) { this.partattrs.$set(v); }
  static of(p: any): FormData_pg_partitioned_table { return p === null || p.constructor === FormData_pg_partitioned_table ? p : p.$m !== undefined ? new FormData_pg_partitioned_table(p.$m, p.$o) : asView(FormData_pg_partitioned_table, p); }
  static at(p: Ptr, i: number): FormData_pg_partitioned_table { return new FormData_pg_partitioned_table(p.$m, p.$o + i * 36); }
  static from(p: Ptr, n: number): FormData_pg_partitioned_table { return new FormData_pg_partitioned_table(p.$m, p.$o + n); }
  static alloc(n: number = 36): FormData_pg_partitioned_table { const o = reserve(n); return new FormData_pg_partitioned_table(reserved, o); }
  static palloc(n: number = 36): FormData_pg_partitioned_table { const o = allocator.take(allocator.current(), n); return new FormData_pg_partitioned_table(reserved, o); }
  static $size = 36;
}

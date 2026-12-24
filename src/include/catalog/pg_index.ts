import { int2vector } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_index extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** OID of the index */
  get indexrelid(): Oid { return this.$m.getU32(this.$o); }
  set indexrelid(v: Oid) { this.$m.setU32(this.$o, v); }
  get indrelid(): Oid { return this.$m.getU32(this.$o + 4); }
  set indrelid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** total number of columns in index */
  get indnatts(): number { return this.$m.getI16(this.$o + 8); }
  set indnatts(v: number) { this.$m.setI16(this.$o + 8, v); }
  /** number of key columns in index */
  get indnkeyatts(): number { return this.$m.getI16(this.$o + 10); }
  set indnkeyatts(v: number) { this.$m.setI16(this.$o + 10, v); }
  /** is this a unique index? */
  get indisunique(): boolean { return this.$m.getBool(this.$o + 12); }
  set indisunique(v: boolean) { this.$m.setBool(this.$o + 12, v); }
  /** null treatment in unique index */
  get indnullsnotdistinct(): boolean { return this.$m.getBool(this.$o + 13); }
  set indnullsnotdistinct(v: boolean) { this.$m.setBool(this.$o + 13, v); }
  /** is this index for primary key? */
  get indisprimary(): boolean { return this.$m.getBool(this.$o + 14); }
  set indisprimary(v: boolean) { this.$m.setBool(this.$o + 14, v); }
  /** is this index for exclusion constraint? */
  get indisexclusion(): boolean { return this.$m.getBool(this.$o + 15); }
  set indisexclusion(v: boolean) { this.$m.setBool(this.$o + 15, v); }
  /** is uniqueness enforced immediately? */
  get indimmediate(): boolean { return this.$m.getBool(this.$o + 16); }
  set indimmediate(v: boolean) { this.$m.setBool(this.$o + 16, v); }
  /** is this the index last clustered by? */
  get indisclustered(): boolean { return this.$m.getBool(this.$o + 17); }
  set indisclustered(v: boolean) { this.$m.setBool(this.$o + 17, v); }
  /** is this index valid for use by queries? */
  get indisvalid(): boolean { return this.$m.getBool(this.$o + 18); }
  set indisvalid(v: boolean) { this.$m.setBool(this.$o + 18, v); }
  /** must we wait for xmin to be old? */
  get indcheckxmin(): boolean { return this.$m.getBool(this.$o + 19); }
  set indcheckxmin(v: boolean) { this.$m.setBool(this.$o + 19, v); }
  /** is this index ready for inserts? */
  get indisready(): boolean { return this.$m.getBool(this.$o + 20); }
  set indisready(v: boolean) { this.$m.setBool(this.$o + 20, v); }
  /** is this index alive at all? */
  get indislive(): boolean { return this.$m.getBool(this.$o + 21); }
  set indislive(v: boolean) { this.$m.setBool(this.$o + 21, v); }
  /** is this index the identity for replication? */
  get indisreplident(): boolean { return this.$m.getBool(this.$o + 22); }
  set indisreplident(v: boolean) { this.$m.setBool(this.$o + 22, v); }
  get indkey(): int2vector { return new int2vector(this.$m, this.$o + 24); }
  set indkey(v: int2vector) { this.indkey.$set(v); }
  static of(p: any): FormData_pg_index { return p === null || p.constructor === FormData_pg_index ? p : p.$m !== undefined ? new FormData_pg_index(p.$m, p.$o) : asView(FormData_pg_index, p); }
  static at(p: Ptr, i: number): FormData_pg_index { return new FormData_pg_index(p.$m, p.$o + i * 48); }
  static from(p: Ptr, n: number): FormData_pg_index { return new FormData_pg_index(p.$m, p.$o + n); }
  static alloc(n: number = 48): FormData_pg_index { const o = reserve(n); return new FormData_pg_index(reserved, o); }
  static palloc(n: number = 48): FormData_pg_index { const o = allocator.take(allocator.current(), n); return new FormData_pg_index(reserved, o); }
  static $size = 48;
}

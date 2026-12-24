import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_sequence extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get seqrelid(): Oid { return this.$m.getU32(this.$o); }
  set seqrelid(v: Oid) { this.$m.setU32(this.$o, v); }
  get seqtypid(): Oid { return this.$m.getU32(this.$o + 4); }
  set seqtypid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get seqstart(): bigint { return this.$m.getI64(this.$o + 8); }
  set seqstart(v: bigint) { this.$m.setI64(this.$o + 8, v); }
  get seqincrement(): bigint { return this.$m.getI64(this.$o + 16); }
  set seqincrement(v: bigint) { this.$m.setI64(this.$o + 16, v); }
  get seqmax(): bigint { return this.$m.getI64(this.$o + 24); }
  set seqmax(v: bigint) { this.$m.setI64(this.$o + 24, v); }
  get seqmin(): bigint { return this.$m.getI64(this.$o + 32); }
  set seqmin(v: bigint) { this.$m.setI64(this.$o + 32, v); }
  get seqcache(): bigint { return this.$m.getI64(this.$o + 40); }
  set seqcache(v: bigint) { this.$m.setI64(this.$o + 40, v); }
  get seqcycle(): boolean { return this.$m.getBool(this.$o + 48); }
  set seqcycle(v: boolean) { this.$m.setBool(this.$o + 48, v); }
  static of(p: any): FormData_pg_sequence { return p === null || p.constructor === FormData_pg_sequence ? p : p.$m !== undefined ? new FormData_pg_sequence(p.$m, p.$o) : asView(FormData_pg_sequence, p); }
  static at(p: Ptr, i: number): FormData_pg_sequence { return new FormData_pg_sequence(p.$m, p.$o + i * 56); }
  static from(p: Ptr, n: number): FormData_pg_sequence { return new FormData_pg_sequence(p.$m, p.$o + n); }
  static alloc(n: number = 56): FormData_pg_sequence { const o = reserve(n); return new FormData_pg_sequence(reserved, o); }
  static palloc(n: number = 56): FormData_pg_sequence { const o = allocator.take(allocator.current(), n); return new FormData_pg_sequence(reserved, o); }
  static $size = 56;
}

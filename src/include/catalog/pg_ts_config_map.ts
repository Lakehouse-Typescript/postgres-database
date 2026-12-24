import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_ts_config_map extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get mapcfg(): Oid { return this.$m.getU32(this.$o); }
  set mapcfg(v: Oid) { this.$m.setU32(this.$o, v); }
  get maptokentype(): number { return this.$m.getI32(this.$o + 4); }
  set maptokentype(v: number) { this.$m.setI32(this.$o + 4, v); }
  get mapseqno(): number { return this.$m.getI32(this.$o + 8); }
  set mapseqno(v: number) { this.$m.setI32(this.$o + 8, v); }
  get mapdict(): Oid { return this.$m.getU32(this.$o + 12); }
  set mapdict(v: Oid) { this.$m.setU32(this.$o + 12, v); }
  static of(p: any): FormData_pg_ts_config_map { return p === null || p.constructor === FormData_pg_ts_config_map ? p : p.$m !== undefined ? new FormData_pg_ts_config_map(p.$m, p.$o) : asView(FormData_pg_ts_config_map, p); }
  static at(p: Ptr, i: number): FormData_pg_ts_config_map { return new FormData_pg_ts_config_map(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): FormData_pg_ts_config_map { return new FormData_pg_ts_config_map(p.$m, p.$o + n); }
  static alloc(n: number = 16): FormData_pg_ts_config_map { const o = reserve(n); return new FormData_pg_ts_config_map(reserved, o); }
  static palloc(n: number = 16): FormData_pg_ts_config_map { const o = allocator.take(allocator.current(), n); return new FormData_pg_ts_config_map(reserved, o); }
  static $size = 16;
}

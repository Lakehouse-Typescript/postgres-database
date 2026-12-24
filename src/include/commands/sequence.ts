import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';

export const SEQ_COL_FIRSTCOL = 1;
export const SEQ_COL_LASTCOL = 3;
export const SEQ_COL_LASTVAL = 1;
export const SEQ_COL_LOG = 2;
export const SEQ_COL_CALLED = 3;

export class FormData_pg_sequence_data extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get last_value(): bigint { return this.$m.getI64(this.$o); }
  set last_value(v: bigint) { this.$m.setI64(this.$o, v); }
  get log_cnt(): bigint { return this.$m.getI64(this.$o + 8); }
  set log_cnt(v: bigint) { this.$m.setI64(this.$o + 8, v); }
  get is_called(): boolean { return this.$m.getBool(this.$o + 16); }
  set is_called(v: boolean) { this.$m.setBool(this.$o + 16, v); }
  static of(p: any): FormData_pg_sequence_data { return p === null || p.constructor === FormData_pg_sequence_data ? p : p.$m !== undefined ? new FormData_pg_sequence_data(p.$m, p.$o) : asView(FormData_pg_sequence_data, p); }
  static at(p: Ptr, i: number): FormData_pg_sequence_data { return new FormData_pg_sequence_data(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): FormData_pg_sequence_data { return new FormData_pg_sequence_data(p.$m, p.$o + n); }
  static alloc(n: number = 24): FormData_pg_sequence_data { const o = reserve(n); return new FormData_pg_sequence_data(reserved, o); }
  static palloc(n: number = 24): FormData_pg_sequence_data { const o = allocator.take(allocator.current(), n); return new FormData_pg_sequence_data(reserved, o); }
  static $size = 24;
}

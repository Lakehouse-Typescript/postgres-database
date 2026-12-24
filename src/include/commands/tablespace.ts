import { Mem, Ptr, View, allocator, asView, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export const XLOG_TBLSPC_CREATE = 0;
export const XLOG_TBLSPC_DROP = 16;

export class xl_tblspc_create_rec extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get ts_id(): Oid { return this.$m.getU32(this.$o); }
  set ts_id(v: Oid) { this.$m.setU32(this.$o, v); }
  /** null-terminated string */
  ts_path$at(i: number): number { return this.$m.getI8(this.$o + 4 + i); }
  ts_path$put(i: number, v: number): number { this.$m.setI8(this.$o + 4 + i, v); return v; }
  get ts_path(): Ptr { return new Ptr(this.$m, this.$o + 4); }
  set ts_path(v: Ptr) { setArr(this.ts_path, v, -1); }
  static of(p: any): xl_tblspc_create_rec { return p === null || p.constructor === xl_tblspc_create_rec ? p : p.$m !== undefined ? new xl_tblspc_create_rec(p.$m, p.$o) : asView(xl_tblspc_create_rec, p); }
  static at(p: Ptr, i: number): xl_tblspc_create_rec { return new xl_tblspc_create_rec(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): xl_tblspc_create_rec { return new xl_tblspc_create_rec(p.$m, p.$o + n); }
  static alloc(n: number = 4): xl_tblspc_create_rec { const o = reserve(n); return new xl_tblspc_create_rec(reserved, o); }
  static palloc(n: number = 4): xl_tblspc_create_rec { const o = allocator.take(allocator.current(), n); return new xl_tblspc_create_rec(reserved, o); }
  static $size = 4;
}

export class xl_tblspc_drop_rec extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get ts_id(): Oid { return this.$m.getU32(this.$o); }
  set ts_id(v: Oid) { this.$m.setU32(this.$o, v); }
  static of(p: any): xl_tblspc_drop_rec { return p === null || p.constructor === xl_tblspc_drop_rec ? p : p.$m !== undefined ? new xl_tblspc_drop_rec(p.$m, p.$o) : asView(xl_tblspc_drop_rec, p); }
  static at(p: Ptr, i: number): xl_tblspc_drop_rec { return new xl_tblspc_drop_rec(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): xl_tblspc_drop_rec { return new xl_tblspc_drop_rec(p.$m, p.$o + n); }
  static alloc(n: number = 4): xl_tblspc_drop_rec { const o = reserve(n); return new xl_tblspc_drop_rec(reserved, o); }
  static palloc(n: number = 4): xl_tblspc_drop_rec { const o = allocator.take(allocator.current(), n); return new xl_tblspc_drop_rec(reserved, o); }
  static $size = 4;
}

export class TableSpaceOpts extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  get random_page_cost(): number { return this.$m.getF64(this.$o + 8); }
  set random_page_cost(v: number) { this.$m.setF64(this.$o + 8, v); }
  get seq_page_cost(): number { return this.$m.getF64(this.$o + 16); }
  set seq_page_cost(v: number) { this.$m.setF64(this.$o + 16, v); }
  get effective_io_concurrency(): number { return this.$m.getI32(this.$o + 24); }
  set effective_io_concurrency(v: number) { this.$m.setI32(this.$o + 24, v); }
  get maintenance_io_concurrency(): number { return this.$m.getI32(this.$o + 28); }
  set maintenance_io_concurrency(v: number) { this.$m.setI32(this.$o + 28, v); }
  static of(p: any): TableSpaceOpts { return p === null || p.constructor === TableSpaceOpts ? p : p.$m !== undefined ? new TableSpaceOpts(p.$m, p.$o) : asView(TableSpaceOpts, p); }
  static at(p: Ptr, i: number): TableSpaceOpts { return new TableSpaceOpts(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): TableSpaceOpts { return new TableSpaceOpts(p.$m, p.$o + n); }
  static alloc(n: number = 32): TableSpaceOpts { const o = reserve(n); return new TableSpaceOpts(reserved, o); }
  static palloc(n: number = 32): TableSpaceOpts { const o = allocator.take(allocator.current(), n); return new TableSpaceOpts(reserved, o); }
  static $size = 32;
}

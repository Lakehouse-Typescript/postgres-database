import { Arr, Mem, Ptr, View, allocator, arrIn, asView, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export const XLOG_DBASE_CREATE_FILE_COPY = 0;
export const XLOG_DBASE_CREATE_WAL_LOG = 16;
export const XLOG_DBASE_DROP = 32;
export const MinSizeOfDbaseDropRec = 8;

/**
 * Single WAL record for an entire CREATE DATABASE operation. This is used
 * by the FILE_COPY strategy.
 */
export class xl_dbase_create_file_copy_rec extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get db_id(): Oid { return this.$m.getU32(this.$o); }
  set db_id(v: Oid) { this.$m.setU32(this.$o, v); }
  get tablespace_id(): Oid { return this.$m.getU32(this.$o + 4); }
  set tablespace_id(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get src_db_id(): Oid { return this.$m.getU32(this.$o + 8); }
  set src_db_id(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  get src_tablespace_id(): Oid { return this.$m.getU32(this.$o + 12); }
  set src_tablespace_id(v: Oid) { this.$m.setU32(this.$o + 12, v); }
  static of(p: any): xl_dbase_create_file_copy_rec { return p === null || p.constructor === xl_dbase_create_file_copy_rec ? p : p.$m !== undefined ? new xl_dbase_create_file_copy_rec(p.$m, p.$o) : asView(xl_dbase_create_file_copy_rec, p); }
  static at(p: Ptr, i: number): xl_dbase_create_file_copy_rec { return new xl_dbase_create_file_copy_rec(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): xl_dbase_create_file_copy_rec { return new xl_dbase_create_file_copy_rec(p.$m, p.$o + n); }
  static alloc(n: number = 16): xl_dbase_create_file_copy_rec { const o = reserve(n); return new xl_dbase_create_file_copy_rec(reserved, o); }
  static palloc(n: number = 16): xl_dbase_create_file_copy_rec { const o = allocator.take(allocator.current(), n); return new xl_dbase_create_file_copy_rec(reserved, o); }
  static $size = 16;
}

/**
 * WAL record for the beginning of a CREATE DATABASE operation, when the
 * WAL_LOG strategy is used. Each individual block will be logged separately
 * afterward.
 */
export class xl_dbase_create_wal_log_rec extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get db_id(): Oid { return this.$m.getU32(this.$o); }
  set db_id(v: Oid) { this.$m.setU32(this.$o, v); }
  get tablespace_id(): Oid { return this.$m.getU32(this.$o + 4); }
  set tablespace_id(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  static of(p: any): xl_dbase_create_wal_log_rec { return p === null || p.constructor === xl_dbase_create_wal_log_rec ? p : p.$m !== undefined ? new xl_dbase_create_wal_log_rec(p.$m, p.$o) : asView(xl_dbase_create_wal_log_rec, p); }
  static at(p: Ptr, i: number): xl_dbase_create_wal_log_rec { return new xl_dbase_create_wal_log_rec(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): xl_dbase_create_wal_log_rec { return new xl_dbase_create_wal_log_rec(p.$m, p.$o + n); }
  static alloc(n: number = 8): xl_dbase_create_wal_log_rec { const o = reserve(n); return new xl_dbase_create_wal_log_rec(reserved, o); }
  static palloc(n: number = 8): xl_dbase_create_wal_log_rec { const o = allocator.take(allocator.current(), n); return new xl_dbase_create_wal_log_rec(reserved, o); }
  static $size = 8;
}

export class xl_dbase_drop_rec extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get db_id(): Oid { return this.$m.getU32(this.$o); }
  set db_id(v: Oid) { this.$m.setU32(this.$o, v); }
  /** number of tablespace IDs */
  get ntablespaces(): number { return this.$m.getI32(this.$o + 4); }
  set ntablespaces(v: number) { this.$m.setI32(this.$o + 4, v); }
  tablespace_ids$at(i: number): Oid { return this.$m.getU32(this.$o + 8 + i * 4); }
  tablespace_ids$put(i: number, v: Oid): Oid { this.$m.setU32(this.$o + 8 + i * 4, v); return v; }
  get tablespace_ids(): Arr<Oid> { return arrIn(this.$m, this.$o + 8, "u32", -1) as any; }
  set tablespace_ids(v: Arr<Oid>) { setArr(this.tablespace_ids, v, -1); }
  static of(p: any): xl_dbase_drop_rec { return p === null || p.constructor === xl_dbase_drop_rec ? p : p.$m !== undefined ? new xl_dbase_drop_rec(p.$m, p.$o) : asView(xl_dbase_drop_rec, p); }
  static at(p: Ptr, i: number): xl_dbase_drop_rec { return new xl_dbase_drop_rec(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): xl_dbase_drop_rec { return new xl_dbase_drop_rec(p.$m, p.$o + n); }
  static alloc(n: number = 8): xl_dbase_drop_rec { const o = reserve(n); return new xl_dbase_drop_rec(reserved, o); }
  static palloc(n: number = 8): xl_dbase_drop_rec { const o = allocator.take(allocator.current(), n); return new xl_dbase_drop_rec(reserved, o); }
  static $size = 8;
}

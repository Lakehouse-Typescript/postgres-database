import { Layout, Mem, Ptr, Struct, View, allocator, asView, bare, elemAt, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { TimeLineID, XLogRecPtr } from './xlogdefs.ts';
import type { XLogReaderState } from './xlogreader.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';
import type { StringInfoData } from '../lib/stringinfo.ts';
import type { XLogRecordBuffer } from '../replication/decode.ts';
import type { LogicalDecodingContext } from '../replication/logical.ts';
import type { BlockNumber } from '../storage/block.ts';

export const MAXFNAMELEN = 64;
export const SizeOfXLogLongPHD = 40;
export const SizeOfXLogShortPHD = 24;
export const XLP_FIRST_IS_CONTRECORD = 1;
export const XLOG_PAGE_MAGIC = 53538;
export const XLP_LONG_HEADER = 2;
export const XLP_FIRST_IS_OVERWRITE_CONTRECORD = 4;
export const XLOG_FNAME_LEN = 24;
export const XLP_ALL_FLAGS = 7;
export const DEFAULT_MAX_WAL_SEGS = 64;
export const DEFAULT_MIN_WAL_SEGS = 5;
export const WalSegMinSize = 1048576;
export const WalSegMaxSize = 1073741824;

export class XLogPageHeaderData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** magic value for correctness checks */
  get xlp_magic(): number { return this.$m.getU16(this.$o); }
  set xlp_magic(v: number) { this.$m.setU16(this.$o, v); }
  /** flag bits, see below */
  get xlp_info(): number { return this.$m.getU16(this.$o + 2); }
  set xlp_info(v: number) { this.$m.setU16(this.$o + 2, v); }
  /** TimeLineID of first record on page */
  get xlp_tli(): TimeLineID { return this.$m.getU32(this.$o + 4); }
  set xlp_tli(v: TimeLineID) { this.$m.setU32(this.$o + 4, v); }
  /** XLOG address of this page */
  get xlp_pageaddr(): XLogRecPtr { return this.$m.getUn64(this.$o + 8); }
  set xlp_pageaddr(v: XLogRecPtr) { this.$m.setUn64(this.$o + 8, v); }
  /** total len of remaining data for record */
  get xlp_rem_len(): number { return this.$m.getU32(this.$o + 16); }
  set xlp_rem_len(v: number) { this.$m.setU32(this.$o + 16, v); }
  static of(p: any): XLogPageHeaderData { return p === null || p.constructor === XLogPageHeaderData ? p : p.$m !== undefined ? new XLogPageHeaderData(p.$m, p.$o) : asView(XLogPageHeaderData, p); }
  static at(p: Ptr, i: number): XLogPageHeaderData { return new XLogPageHeaderData(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): XLogPageHeaderData { return new XLogPageHeaderData(p.$m, p.$o + n); }
  static alloc(n: number = 24): XLogPageHeaderData { const o = reserve(n); return new XLogPageHeaderData(reserved, o); }
  static palloc(n: number = 24): XLogPageHeaderData { const o = allocator.take(allocator.current(), n); return new XLogPageHeaderData(reserved, o); }
  static $size = 24;
}

/**
 * When the XLP_LONG_HEADER flag is set, we store additional fields in the
 * page header.  (This is ordinarily done just in the first page of an
 * XLOG file.)  The additional fields serve to identify the file accurately.
 */
export class XLogLongPageHeaderData extends bare(XLogPageHeaderData) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** system identifier from pg_control */
  get xlp_sysid(): bigint { return this.$m.getU64(this.$o + 24); }
  set xlp_sysid(v: bigint) { this.$m.setU64(this.$o + 24, v); }
  /** just as a cross-check */
  get xlp_seg_size(): number { return this.$m.getU32(this.$o + 32); }
  set xlp_seg_size(v: number) { this.$m.setU32(this.$o + 32, v); }
  /** just as a cross-check */
  get xlp_xlog_blcksz(): number { return this.$m.getU32(this.$o + 36); }
  set xlp_xlog_blcksz(v: number) { this.$m.setU32(this.$o + 36, v); }
  static of(p: any): XLogLongPageHeaderData { return p === null || p.constructor === XLogLongPageHeaderData ? p : p.$m !== undefined ? new XLogLongPageHeaderData(p.$m, p.$o) : asView(XLogLongPageHeaderData, p); }
  static at(p: Ptr, i: number): XLogLongPageHeaderData { return new XLogLongPageHeaderData(p.$m, p.$o + i * 40); }
  static from(p: Ptr, n: number): XLogLongPageHeaderData { return new XLogLongPageHeaderData(p.$m, p.$o + n); }
  static alloc(n: number = 40): XLogLongPageHeaderData { const o = reserve(n); return new XLogLongPageHeaderData(reserved, o); }
  static palloc(n: number = 40): XLogLongPageHeaderData { const o = allocator.take(allocator.current(), n); return new XLogLongPageHeaderData(reserved, o); }
  static $size = 40;
}

/**
 * Information logged when we detect a change in one of the parameters
 * important for Hot Standby.
 */
export class xl_parameter_change extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get MaxConnections(): number { return this.$m.getI32(this.$o); }
  set MaxConnections(v: number) { this.$m.setI32(this.$o, v); }
  get max_worker_processes(): number { return this.$m.getI32(this.$o + 4); }
  set max_worker_processes(v: number) { this.$m.setI32(this.$o + 4, v); }
  get max_wal_senders(): number { return this.$m.getI32(this.$o + 8); }
  set max_wal_senders(v: number) { this.$m.setI32(this.$o + 8, v); }
  get max_prepared_xacts(): number { return this.$m.getI32(this.$o + 12); }
  set max_prepared_xacts(v: number) { this.$m.setI32(this.$o + 12, v); }
  get max_locks_per_xact(): number { return this.$m.getI32(this.$o + 16); }
  set max_locks_per_xact(v: number) { this.$m.setI32(this.$o + 16, v); }
  get wal_level(): number { return this.$m.getI32(this.$o + 20); }
  set wal_level(v: number) { this.$m.setI32(this.$o + 20, v); }
  get wal_log_hints(): boolean { return this.$m.getBool(this.$o + 24); }
  set wal_log_hints(v: boolean) { this.$m.setBool(this.$o + 24, v); }
  get track_commit_timestamp(): boolean { return this.$m.getBool(this.$o + 25); }
  set track_commit_timestamp(v: boolean) { this.$m.setBool(this.$o + 25, v); }
  static of(p: any): xl_parameter_change { return p === null || p.constructor === xl_parameter_change ? p : p.$m !== undefined ? new xl_parameter_change(p.$m, p.$o) : asView(xl_parameter_change, p); }
  static at(p: Ptr, i: number): xl_parameter_change { return new xl_parameter_change(p.$m, p.$o + i * 28); }
  static from(p: Ptr, n: number): xl_parameter_change { return new xl_parameter_change(p.$m, p.$o + n); }
  static alloc(n: number = 28): xl_parameter_change { const o = reserve(n); return new xl_parameter_change(reserved, o); }
  static palloc(n: number = 28): xl_parameter_change { const o = allocator.take(allocator.current(), n); return new xl_parameter_change(reserved, o); }
  static $size = 28;
}

/** logs restore point */
export class xl_restore_point extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get rp_time(): TimestampTz { return this.$m.getI64(this.$o); }
  set rp_time(v: TimestampTz) { this.$m.setI64(this.$o, v); }
  rp_name$at(i: number): number { return this.$m.getI8(this.$o + 8 + i); }
  rp_name$put(i: number, v: number): number { this.$m.setI8(this.$o + 8 + i, v); return v; }
  get rp_name(): Ptr { return new Ptr(this.$m, this.$o + 8); }
  set rp_name(v: Ptr) { setArr(this.rp_name, v, 64); }
  static of(p: any): xl_restore_point { return p === null || p.constructor === xl_restore_point ? p : p.$m !== undefined ? new xl_restore_point(p.$m, p.$o) : asView(xl_restore_point, p); }
  static at(p: Ptr, i: number): xl_restore_point { return new xl_restore_point(p.$m, p.$o + i * 72); }
  static from(p: Ptr, n: number): xl_restore_point { return new xl_restore_point(p.$m, p.$o + n); }
  static alloc(n: number = 72): xl_restore_point { const o = reserve(n); return new xl_restore_point(reserved, o); }
  static palloc(n: number = 72): xl_restore_point { const o = allocator.take(allocator.current(), n); return new xl_restore_point(reserved, o); }
  static $size = 72;
}

/** Overwrite of prior contrecord */
export class xl_overwrite_contrecord extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get overwritten_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o); }
  set overwritten_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o, v); }
  get overwrite_time(): TimestampTz { return this.$m.getI64(this.$o + 8); }
  set overwrite_time(v: TimestampTz) { this.$m.setI64(this.$o + 8, v); }
  static of(p: any): xl_overwrite_contrecord { return p === null || p.constructor === xl_overwrite_contrecord ? p : p.$m !== undefined ? new xl_overwrite_contrecord(p.$m, p.$o) : asView(xl_overwrite_contrecord, p); }
  static at(p: Ptr, i: number): xl_overwrite_contrecord { return new xl_overwrite_contrecord(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): xl_overwrite_contrecord { return new xl_overwrite_contrecord(p.$m, p.$o + n); }
  static alloc(n: number = 16): xl_overwrite_contrecord { const o = reserve(n); return new xl_overwrite_contrecord(reserved, o); }
  static palloc(n: number = 16): xl_overwrite_contrecord { const o = allocator.take(allocator.current(), n); return new xl_overwrite_contrecord(reserved, o); }
  static $size = 16;
}

/** End of recovery mark, when we don't do an END_OF_RECOVERY checkpoint */
export class xl_end_of_recovery extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get end_time(): TimestampTz { return this.$m.getI64(this.$o); }
  set end_time(v: TimestampTz) { this.$m.setI64(this.$o, v); }
  /** new TLI */
  get ThisTimeLineID(): TimeLineID { return this.$m.getU32(this.$o + 8); }
  set ThisTimeLineID(v: TimeLineID) { this.$m.setU32(this.$o + 8, v); }
  /** previous TLI we forked off from */
  get PrevTimeLineID(): TimeLineID { return this.$m.getU32(this.$o + 12); }
  set PrevTimeLineID(v: TimeLineID) { this.$m.setU32(this.$o + 12, v); }
  get wal_level(): number { return this.$m.getI32(this.$o + 16); }
  set wal_level(v: number) { this.$m.setI32(this.$o + 16, v); }
  static of(p: any): xl_end_of_recovery { return p === null || p.constructor === xl_end_of_recovery ? p : p.$m !== undefined ? new xl_end_of_recovery(p.$m, p.$o) : asView(xl_end_of_recovery, p); }
  static at(p: Ptr, i: number): xl_end_of_recovery { return new xl_end_of_recovery(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): xl_end_of_recovery { return new xl_end_of_recovery(p.$m, p.$o + n); }
  static alloc(n: number = 24): xl_end_of_recovery { const o = reserve(n); return new xl_end_of_recovery(reserved, o); }
  static palloc(n: number = 24): xl_end_of_recovery { const o = allocator.take(allocator.current(), n); return new xl_end_of_recovery(reserved, o); }
  static $size = 24;
}

/** checkpoint redo */
export class xl_checkpoint_redo extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get wal_level(): number { return this.$m.getI32(this.$o); }
  set wal_level(v: number) { this.$m.setI32(this.$o, v); }
  static of(p: any): xl_checkpoint_redo { return p === null || p.constructor === xl_checkpoint_redo ? p : p.$m !== undefined ? new xl_checkpoint_redo(p.$m, p.$o) : asView(xl_checkpoint_redo, p); }
  static at(p: Ptr, i: number): xl_checkpoint_redo { return new xl_checkpoint_redo(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): xl_checkpoint_redo { return new xl_checkpoint_redo(p.$m, p.$o + n); }
  static alloc(n: number = 4): xl_checkpoint_redo { const o = reserve(n); return new xl_checkpoint_redo(reserved, o); }
  static palloc(n: number = 4): xl_checkpoint_redo { const o = allocator.take(allocator.current(), n); return new xl_checkpoint_redo(reserved, o); }
  static $size = 4;
}

/**
 * The functions in xloginsert.c construct a chain of XLogRecData structs
 * to represent the final WAL record.
 */
export class XLogRecData extends Struct {
  /** next struct in chain, or NULL */
  next: XLogRecData = null;
  /** start of rmgr data to include */
  data: any = null;
  /** length of rmgr data to include */
  len: number = 0;
  $copy(s: any): void { this.next = s.next; this.data = s.data; this.len = s.len; }
  $clear(): void { this.next = null; this.data = null; this.len = 0; }
  static at(p: XLogRecData, i: number): XLogRecData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["next", 0, "ptr", 0], ["data", 8, "ptr", 0], ["len", 16, "u32", 0]];
}

/**
 * Method table for resource managers.
 *
 * This struct must be kept in sync with the PG_RMGR definition in
 * rmgr.c.
 *
 * rm_identify must return a name for the record based on xl_info (without
 * reference to the rmid). For example, XLOG_BTREE_VACUUM would be named
 * "VACUUM". rm_desc can then be called to obtain additional detail for the
 * record, if available (e.g. the last block).
 *
 * rm_mask takes as input a page modified by the resource manager and masks
 * out bits that shouldn't be flagged by wal_consistency_checking.
 *
 * RmgrTable[] is indexed by RmgrId values (see rmgrlist.h). If rm_name is
 * NULL, the corresponding RmgrTable entry is considered invalid.
 */
export class RmgrData extends Struct {
  rm_name: Ptr = null;
  rm_redo: (a0: XLogReaderState) => void = null;
  rm_desc: (a0: StringInfoData, a1: XLogReaderState) => void = null;
  rm_identify: (a0: number) => Ptr = null;
  rm_startup: () => void = null;
  rm_cleanup: () => void = null;
  rm_mask: (a0: Ptr, a1: BlockNumber) => void = null;
  rm_decode: (a0: LogicalDecodingContext, a1: XLogRecordBuffer) => void = null;
  $copy(s: any): void { this.rm_name = s.rm_name; this.rm_redo = s.rm_redo; this.rm_desc = s.rm_desc; this.rm_identify = s.rm_identify; this.rm_startup = s.rm_startup; this.rm_cleanup = s.rm_cleanup; this.rm_mask = s.rm_mask; this.rm_decode = s.rm_decode; }
  $clear(): void { this.rm_name = null; this.rm_redo = null; this.rm_desc = null; this.rm_identify = null; this.rm_startup = null; this.rm_cleanup = null; this.rm_mask = null; this.rm_decode = null; }
  static at(p: RmgrData, i: number): RmgrData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["rm_name", 0, "ptr", 0], ["rm_redo", 8, "ptr", 0], ["rm_desc", 16, "ptr", 0], ["rm_identify", 24, "ptr", 0], ["rm_startup", 32, "ptr", 0], ["rm_cleanup", 40, "ptr", 0], ["rm_mask", 48, "ptr", 0], ["rm_decode", 56, "ptr", 0]];
}

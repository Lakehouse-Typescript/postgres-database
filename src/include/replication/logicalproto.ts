import { Arr, Layout, Ptr, Struct, elemAt, fieldBox, newBytes, setArr, zeroArr } from '../../runtime/c.ts';
import type { XLogRecPtr } from '../access/xlogdefs.ts';
import type { TransactionId } from '../c.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';
import type { StringInfoData } from '../lib/stringinfo.ts';
import type { Bitmapset } from '../nodes/bitmapset.ts';
import type { Oid } from '../postgres_ext.ts';

export const LOGICALREP_COLUMN_NULL = 110;
export const LOGICALREP_COLUMN_UNCHANGED = 117;
export const LOGICALREP_COLUMN_BINARY = 98;
export const LOGICALREP_COLUMN_TEXT = 116;
export const LOGICALREP_PROTO_STREAM_PARALLEL_VERSION_NUM = 4;
export const LOGICALREP_PROTO_TWOPHASE_VERSION_NUM = 3;
export const LOGICALREP_PROTO_STREAM_VERSION_NUM = 2;
export const LOGICALREP_PROTO_VERSION_NUM = 1;
export const LOGICALREP_PROTO_MAX_VERSION_NUM = 4;
export const LOGICALREP_PROTO_MIN_VERSION_NUM = 1;

/**
 * Logical message types
 *
 * Used by logical replication wire protocol.
 *
 * Note: though this is an enum, the values are used to identify message types
 * in logical replication protocol, which uses a single byte to identify a
 * message type. Hence the values should be single-byte wide and preferably
 * human-readable characters.
 */

export const LOGICAL_REP_MSG_BEGIN: number = 66;
export const LOGICAL_REP_MSG_COMMIT: number = 67;
export const LOGICAL_REP_MSG_ORIGIN: number = 79;
export const LOGICAL_REP_MSG_INSERT: number = 73;
export const LOGICAL_REP_MSG_UPDATE: number = 85;
export const LOGICAL_REP_MSG_DELETE: number = 68;
export const LOGICAL_REP_MSG_TRUNCATE: number = 84;
export const LOGICAL_REP_MSG_RELATION: number = 82;
export const LOGICAL_REP_MSG_TYPE: number = 89;
export const LOGICAL_REP_MSG_MESSAGE: number = 77;
export const LOGICAL_REP_MSG_BEGIN_PREPARE: number = 98;
export const LOGICAL_REP_MSG_PREPARE: number = 80;
export const LOGICAL_REP_MSG_COMMIT_PREPARED: number = 75;
export const LOGICAL_REP_MSG_ROLLBACK_PREPARED: number = 114;
export const LOGICAL_REP_MSG_STREAM_START: number = 83;
export const LOGICAL_REP_MSG_STREAM_STOP: number = 69;
export const LOGICAL_REP_MSG_STREAM_COMMIT: number = 99;
export const LOGICAL_REP_MSG_STREAM_ABORT: number = 65;
export const LOGICAL_REP_MSG_STREAM_PREPARE: number = 112;
export type LogicalRepMsgType = number;
export type LogicalRepRelId = number;

/**
 * This struct stores a tuple received via logical replication.
 * Keep in mind that the columns correspond to the *remote* table.
 */
export class LogicalRepTupleData extends Struct {
  colvalues: StringInfoData = null;
  colstatus: Ptr = null;
  ncols: number = 0;
  $copy(s: any): void { this.colvalues = s.colvalues; this.colstatus = s.colstatus; this.ncols = s.ncols; }
  $clear(): void { this.colvalues = null; this.colstatus = null; this.ncols = 0; }
  static at(p: LogicalRepTupleData, i: number): LogicalRepTupleData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["colvalues", 0, "ptr", 0], ["colstatus", 8, "ptr", 0], ["ncols", 16, "i32", 0]];
}

/** Relation information */
export class LogicalRepRelation extends Struct {
  /** unique id of the relation */
  remoteid$v: LogicalRepRelId = 0;
  remoteid$p: Arr<LogicalRepRelId> = null;
  get remoteid(): LogicalRepRelId { const p = this.remoteid$p; return p === null ? this.remoteid$v : p[0]; }
  set remoteid(v: LogicalRepRelId) { const p = this.remoteid$p; if (p === null) this.remoteid$v = v; else p[0] = v; }
  get remoteid$(): Arr<LogicalRepRelId> { return (this.remoteid$p ??= fieldBox(this.remoteid$v, "u32")); }
  /** schema name */
  nspname: Ptr = null;
  /** relation name */
  relname: Ptr = null;
  /** number of columns */
  natts: number = 0;
  /** column names */
  attnames: Arr<Ptr> = null;
  /** column types */
  atttyps: Arr<Oid> = null;
  /** replica identity */
  replident: number = 0;
  /** remote relation kind */
  relkind: number = 0;
  /** Bitmap of key columns */
  attkeys: Bitmapset = null;
  $copy(s: any): void { this.remoteid = s.remoteid; this.nspname = s.nspname; this.relname = s.relname; this.natts = s.natts; this.attnames = s.attnames; this.atttyps = s.atttyps; this.replident = s.replident; this.relkind = s.relkind; this.attkeys = s.attkeys; }
  $clear(): void { this.remoteid = 0; this.nspname = null; this.relname = null; this.natts = 0; this.attnames = null; this.atttyps = null; this.replident = 0; this.relkind = 0; this.attkeys = null; }
  static at(p: LogicalRepRelation, i: number): LogicalRepRelation { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["remoteid", 0, "u32", 0], ["nspname", 8, "ptr", 0], ["relname", 16, "ptr", 0], ["natts", 24, "i32", 0], ["attnames", 32, "ptr", 0], ["atttyps", 40, "ptr", 0], ["replident", 48, "i8", 0], ["relkind", 49, "i8", 0], ["attkeys", 56, "ptr", 0]];
}

/** Type mapping info */
export class LogicalRepTyp extends Struct {
  /** unique id of the remote type */
  remoteid: Oid = 0;
  /** schema name of remote type */
  nspname: Ptr = null;
  /** name of the remote type */
  typname: Ptr = null;
  $copy(s: any): void { this.remoteid = s.remoteid; this.nspname = s.nspname; this.typname = s.typname; }
  $clear(): void { this.remoteid = 0; this.nspname = null; this.typname = null; }
  static at(p: LogicalRepTyp, i: number): LogicalRepTyp { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["remoteid", 0, "u32", 0], ["nspname", 8, "ptr", 0], ["typname", 16, "ptr", 0]];
}

/** Transaction info */
export class LogicalRepBeginData extends Struct {
  final_lsn: XLogRecPtr = 0;
  committime: TimestampTz = 0n;
  xid: TransactionId = 0;
  $copy(s: any): void { this.final_lsn = s.final_lsn; this.committime = s.committime; this.xid = s.xid; }
  $clear(): void { this.final_lsn = 0; this.committime = 0n; this.xid = 0; }
  static at(p: LogicalRepBeginData, i: number): LogicalRepBeginData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["final_lsn", 0, "un64", 0], ["committime", 8, "i64", 0], ["xid", 16, "u32", 0]];
}

export class LogicalRepCommitData extends Struct {
  commit_lsn: XLogRecPtr = 0;
  end_lsn: XLogRecPtr = 0;
  committime: TimestampTz = 0n;
  $copy(s: any): void { this.commit_lsn = s.commit_lsn; this.end_lsn = s.end_lsn; this.committime = s.committime; }
  $clear(): void { this.commit_lsn = 0; this.end_lsn = 0; this.committime = 0n; }
  static at(p: LogicalRepCommitData, i: number): LogicalRepCommitData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["commit_lsn", 0, "un64", 0], ["end_lsn", 8, "un64", 0], ["committime", 16, "i64", 0]];
}

/** Prepared transaction protocol information for begin_prepare, and prepare. */
export class LogicalRepPreparedTxnData extends Struct {
  prepare_lsn: XLogRecPtr = 0;
  end_lsn: XLogRecPtr = 0;
  prepare_time: TimestampTz = 0n;
  xid: TransactionId = 0;
  gid: Ptr = newBytes(200);
  $copy(s: any): void { this.prepare_lsn = s.prepare_lsn; this.end_lsn = s.end_lsn; this.prepare_time = s.prepare_time; this.xid = s.xid; setArr(this.gid, s.gid, 200); }
  $clear(): void { this.prepare_lsn = 0; this.end_lsn = 0; this.prepare_time = 0n; this.xid = 0; zeroArr(this.gid, "mem", 200, null); }
  static at(p: LogicalRepPreparedTxnData, i: number): LogicalRepPreparedTxnData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 232;
  static $layout: Layout = [["prepare_lsn", 0, "un64", 0], ["end_lsn", 8, "un64", 0], ["prepare_time", 16, "i64", 0], ["xid", 24, "u32", 0], ["gid", 28, "mem[]", 200]];
}

/** Prepared transaction protocol information for commit prepared. */
export class LogicalRepCommitPreparedTxnData extends Struct {
  commit_lsn: XLogRecPtr = 0;
  end_lsn: XLogRecPtr = 0;
  commit_time: TimestampTz = 0n;
  xid: TransactionId = 0;
  gid: Ptr = newBytes(200);
  $copy(s: any): void { this.commit_lsn = s.commit_lsn; this.end_lsn = s.end_lsn; this.commit_time = s.commit_time; this.xid = s.xid; setArr(this.gid, s.gid, 200); }
  $clear(): void { this.commit_lsn = 0; this.end_lsn = 0; this.commit_time = 0n; this.xid = 0; zeroArr(this.gid, "mem", 200, null); }
  static at(p: LogicalRepCommitPreparedTxnData, i: number): LogicalRepCommitPreparedTxnData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 232;
  static $layout: Layout = [["commit_lsn", 0, "un64", 0], ["end_lsn", 8, "un64", 0], ["commit_time", 16, "i64", 0], ["xid", 24, "u32", 0], ["gid", 28, "mem[]", 200]];
}

/**
 * Rollback Prepared transaction protocol information. The prepare information
 * prepare_end_lsn and prepare_time are used to check if the downstream has
 * received this prepared transaction in which case it can apply the rollback,
 * otherwise, it can skip the rollback operation. The gid alone is not
 * sufficient because the downstream node can have a prepared transaction with
 * same identifier.
 */
export class LogicalRepRollbackPreparedTxnData extends Struct {
  prepare_end_lsn: XLogRecPtr = 0;
  rollback_end_lsn: XLogRecPtr = 0;
  prepare_time: TimestampTz = 0n;
  rollback_time: TimestampTz = 0n;
  xid: TransactionId = 0;
  gid: Ptr = newBytes(200);
  $copy(s: any): void { this.prepare_end_lsn = s.prepare_end_lsn; this.rollback_end_lsn = s.rollback_end_lsn; this.prepare_time = s.prepare_time; this.rollback_time = s.rollback_time; this.xid = s.xid; setArr(this.gid, s.gid, 200); }
  $clear(): void { this.prepare_end_lsn = 0; this.rollback_end_lsn = 0; this.prepare_time = 0n; this.rollback_time = 0n; this.xid = 0; zeroArr(this.gid, "mem", 200, null); }
  static at(p: LogicalRepRollbackPreparedTxnData, i: number): LogicalRepRollbackPreparedTxnData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 240;
  static $layout: Layout = [["prepare_end_lsn", 0, "un64", 0], ["rollback_end_lsn", 8, "un64", 0], ["prepare_time", 16, "i64", 0], ["rollback_time", 24, "i64", 0], ["xid", 32, "u32", 0], ["gid", 36, "mem[]", 200]];
}

/** Transaction protocol information for stream abort. */
export class LogicalRepStreamAbortData extends Struct {
  xid: TransactionId = 0;
  subxid: TransactionId = 0;
  abort_lsn: XLogRecPtr = 0;
  abort_time: TimestampTz = 0n;
  $copy(s: any): void { this.xid = s.xid; this.subxid = s.subxid; this.abort_lsn = s.abort_lsn; this.abort_time = s.abort_time; }
  $clear(): void { this.xid = 0; this.subxid = 0; this.abort_lsn = 0; this.abort_time = 0n; }
  static at(p: LogicalRepStreamAbortData, i: number): LogicalRepStreamAbortData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["xid", 0, "u32", 0], ["subxid", 4, "u32", 0], ["abort_lsn", 8, "un64", 0], ["abort_time", 16, "i64", 0]];
}

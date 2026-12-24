// proto.c
//   logical replication protocol functions
//
// Copyright (c) 2015-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/replication/logical/proto.c
import { pq_copymsgbytes, pq_getmsgbyte, pq_getmsgint, pq_getmsgint64, pq_getmsgstring, pq_sendbytes, pq_sendcountedtext, pq_sendstring } from '../../libpq/pqformat.ts';
import { bms_add_member, bms_free, bms_is_member } from '../../nodes/bitmapset.ts';
import { lappend_oid } from '../../nodes/list.ts';
import { getBaseType, get_namespace_name } from '../../utils/cache/lsyscache.ts';
import { RelationGetIdentityKeyBitmap } from '../../utils/cache/relcache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../../utils/cache/syscache.ts';
import { OidOutputFunctionCall, OidSendFunctionCall } from '../../utils/fmgr/fmgr.ts';
import { pstrdup } from '../../utils/mmgr/mcxt.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../../include/access/sysattr.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { ATTRIBUTE_GENERATED_STORED } from '../../../include/catalog/pg_attribute_d.ts';
import { REPLICA_IDENTITY_FULL } from '../../../include/catalog/pg_class_d.ts';
import { PG_CATALOG_NAMESPACE } from '../../../include/catalog/pg_namespace_d.ts';
import { PUBLISH_GENCOLS_STORED } from '../../../include/catalog/pg_publication_d.ts';
import { FormData_pg_type } from '../../../include/catalog/pg_type.ts';
import { TYPEOID } from '../../../include/catalog/syscache_ids.ts';
import { slot_getallattrs } from '../../../include/executor/tuptable.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { initStringInfoFromString } from '../../../include/lib/stringinfo.inline.ts';
import { pq_sendbyte, pq_sendint, pq_sendint16, pq_sendint32, pq_sendint64, pq_sendint8 } from '../../../include/libpq/pqformat.inline.ts';
import { LOGICALREP_COLUMN_BINARY, LOGICALREP_COLUMN_NULL, LOGICALREP_COLUMN_TEXT, LOGICALREP_COLUMN_UNCHANGED, LOGICAL_REP_MSG_BEGIN, LOGICAL_REP_MSG_BEGIN_PREPARE, LOGICAL_REP_MSG_COMMIT, LOGICAL_REP_MSG_COMMIT_PREPARED, LOGICAL_REP_MSG_DELETE, LOGICAL_REP_MSG_INSERT, LOGICAL_REP_MSG_MESSAGE, LOGICAL_REP_MSG_ORIGIN, LOGICAL_REP_MSG_PREPARE, LOGICAL_REP_MSG_RELATION, LOGICAL_REP_MSG_ROLLBACK_PREPARED, LOGICAL_REP_MSG_STREAM_ABORT, LOGICAL_REP_MSG_STREAM_COMMIT, LOGICAL_REP_MSG_STREAM_PREPARE, LOGICAL_REP_MSG_STREAM_START, LOGICAL_REP_MSG_STREAM_STOP, LOGICAL_REP_MSG_TRUNCATE, LOGICAL_REP_MSG_TYPE, LOGICAL_REP_MSG_UPDATE, LogicalRepRelation } from '../../../include/replication/logicalproto.ts';
import { $, Arr, Datum, Ptr, allocObjs, newArray, newBytes, numbers, toInt8 } from '../../../runtime/c.ts';
import { DatumGetPointer, ObjectIdGetDatum, VARATT_IS_EXTERNAL_ONDISK, VARDATA, VARSIZE } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { strlcpy, strlen } from '../../../runtime/libc.ts';
import { palloc, palloc_mul, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { PublishGencolsType } from '../../../include/catalog/pg_publication_d.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { LogicalRepBeginData, LogicalRepCommitData, LogicalRepCommitPreparedTxnData, LogicalRepMsgType, LogicalRepPreparedTxnData, LogicalRepRelId, LogicalRepRollbackPreparedTxnData, LogicalRepStreamAbortData, LogicalRepTupleData, LogicalRepTyp } from '../../../include/replication/logicalproto.ts';
import type { ReorderBufferTXN } from '../../../include/replication/reorderbuffer.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const TRUNCATE_CASCADE = 1;
export const TRUNCATE_RESTART_SEQS = 2;
export const MESSAGE_TRANSACTIONAL = 1;
export const LOGICALREP_IS_REPLICA_IDENTITY = 1;

/** For error reports. */
const $c = 'proto.c';

// Protocol message flags.

/** Write BEGIN to the output stream. */
export function logicalrep_write_begin(out: StringInfoData, txn: ReorderBufferTXN): void {
  pq_sendbyte(out, LOGICAL_REP_MSG_BEGIN);
  // fixed fields
  pq_sendint64(out, BigInt(txn.final_lsn));
  pq_sendint64(out, BigInt.asUintN(64, txn.commit_time));
  pq_sendint32(out, txn.xid);
}

/** Read transaction BEGIN from the stream. */
export function logicalrep_read_begin(in_: StringInfoData, begin_data: LogicalRepBeginData): void {
  // read fields
  begin_data.final_lsn = Number(BigInt.asUintN(64, pq_getmsgint64(in_)));
  if (begin_data.final_lsn === 0) {
    throw elog(21, $c, 68, 'logicalrep_read_begin')("final_lsn not set in begin message");
  }
  begin_data.committime = pq_getmsgint64(in_);
  begin_data.xid = pq_getmsgint(in_, 4);
}

/** Write COMMIT to the output stream. */
export function logicalrep_write_commit(out: StringInfoData, txn: ReorderBufferTXN, commit_lsn: XLogRecPtr): void {
  const flags: number = 0;
  pq_sendbyte(out, LOGICAL_REP_MSG_COMMIT);
  // send the flags field (unused for now)
  pq_sendbyte(out, flags);
  // send fields
  pq_sendint64(out, BigInt(commit_lsn));
  pq_sendint64(out, BigInt(txn.end_lsn));
  pq_sendint64(out, BigInt.asUintN(64, txn.commit_time));
}

/** Read transaction COMMIT from the stream. */
export function logicalrep_read_commit(in_: StringInfoData, commit_data: LogicalRepCommitData): void {
  // read flags (unused for now)
  const flags: number = pq_getmsgbyte(in_) & 0xff;
  if (flags !== 0) {
    throw elog(21, $c, 104, 'logicalrep_read_commit')("unrecognized flags %u in commit message", flags);
  }
  // read fields
  commit_data.commit_lsn = Number(BigInt.asUintN(64, pq_getmsgint64(in_)));
  commit_data.end_lsn = Number(BigInt.asUintN(64, pq_getmsgint64(in_)));
  commit_data.committime = pq_getmsgint64(in_);
}

/** Write BEGIN PREPARE to the output stream. */
export function logicalrep_write_begin_prepare(out: StringInfoData, txn: ReorderBufferTXN): void {
  pq_sendbyte(out, LOGICAL_REP_MSG_BEGIN_PREPARE);
  // fixed fields
  pq_sendint64(out, BigInt(txn.final_lsn));
  pq_sendint64(out, BigInt(txn.end_lsn));
  pq_sendint64(out, BigInt.asUintN(64, txn.prepare_time));
  pq_sendint32(out, txn.xid);
  // send gid
  pq_sendstring(out, txn.gid);
}

/** Read transaction BEGIN PREPARE from the stream. */
export function logicalrep_read_begin_prepare(in_: StringInfoData, begin_data: LogicalRepPreparedTxnData): void {
  // read fields
  begin_data.prepare_lsn = Number(BigInt.asUintN(64, pq_getmsgint64(in_)));
  if (begin_data.prepare_lsn === 0) {
    throw elog(21, $c, 139, 'logicalrep_read_begin_prepare')("prepare_lsn not set in begin prepare message");
  }
  begin_data.end_lsn = Number(BigInt.asUintN(64, pq_getmsgint64(in_)));
  if (begin_data.end_lsn === 0) {
    throw elog(21, $c, 142, 'logicalrep_read_begin_prepare')("end_lsn not set in begin prepare message");
  }
  begin_data.prepare_time = pq_getmsgint64(in_);
  begin_data.xid = pq_getmsgint(in_, 4);
  // read gid (copy it into a pre-allocated buffer)
  strlcpy(begin_data.gid, pq_getmsgstring(in_), 200);
}

/**
 * The core functionality for logicalrep_write_prepare and
 * logicalrep_write_stream_prepare.
 */
export function logicalrep_write_prepare_common(out: StringInfoData, type: LogicalRepMsgType, txn: ReorderBufferTXN, prepare_lsn: XLogRecPtr): void {
  const flags: number = 0;
  pq_sendbyte(out, type & 0xff);
  // This should only ever happen for two-phase commit transactions, in
  // which case we expect to have a valid GID.
  // send the flags field
  pq_sendbyte(out, flags);
  // send fields
  pq_sendint64(out, BigInt(prepare_lsn));
  pq_sendint64(out, BigInt(txn.end_lsn));
  pq_sendint64(out, BigInt.asUintN(64, txn.prepare_time));
  pq_sendint32(out, txn.xid);
  // send gid
  pq_sendstring(out, txn.gid);
}

/** Write PREPARE to the output stream. */
export function logicalrep_write_prepare(out: StringInfoData, txn: ReorderBufferTXN, prepare_lsn: XLogRecPtr): void {
  logicalrep_write_prepare_common(out, LOGICAL_REP_MSG_PREPARE, txn, prepare_lsn);
}

/**
 * The core functionality for logicalrep_read_prepare and
 * logicalrep_read_stream_prepare.
 */
export function logicalrep_read_prepare_common(in_: StringInfoData, msgtype: Ptr, prepare_data: LogicalRepPreparedTxnData): void {
  // read flags
  const flags: number = pq_getmsgbyte(in_) & 0xff;
  if (flags !== 0) {
    throw elog(21, $c, 206, 'logicalrep_read_prepare_common')("unrecognized flags %u in %s message", flags, msgtype);
  }
  // read fields
  prepare_data.prepare_lsn = Number(BigInt.asUintN(64, pq_getmsgint64(in_)));
  if (prepare_data.prepare_lsn === 0) {
    throw elog(21, $c, 211, 'logicalrep_read_prepare_common')("prepare_lsn is not set in %s message", msgtype);
  }
  prepare_data.end_lsn = Number(BigInt.asUintN(64, pq_getmsgint64(in_)));
  if (prepare_data.end_lsn === 0) {
    throw elog(21, $c, 214, 'logicalrep_read_prepare_common')("end_lsn is not set in %s message", msgtype);
  }
  prepare_data.prepare_time = pq_getmsgint64(in_);
  prepare_data.xid = pq_getmsgint(in_, 4);
  if (prepare_data.xid === InvalidTransactionId) {
    throw elog(21, $c, 218, 'logicalrep_read_prepare_common')("invalid two-phase transaction ID in %s message", msgtype);
  }
  // read gid (copy it into a pre-allocated buffer)
  strlcpy(prepare_data.gid, pq_getmsgstring(in_), 200);
}

/** Read transaction PREPARE from the stream. */
export function logicalrep_read_prepare(in_: StringInfoData, prepare_data: LogicalRepPreparedTxnData): void {
  logicalrep_read_prepare_common(in_, $("prepare"), prepare_data);
}

/** Write COMMIT PREPARED to the output stream. */
export function logicalrep_write_commit_prepared(out: StringInfoData, txn: ReorderBufferTXN, commit_lsn: XLogRecPtr): void {
  const flags: number = 0;
  pq_sendbyte(out, LOGICAL_REP_MSG_COMMIT_PREPARED);
  // This should only ever happen for two-phase commit transactions, in
  // which case we expect to have a valid GID.
  // send the flags field
  pq_sendbyte(out, flags);
  // send fields
  pq_sendint64(out, BigInt(commit_lsn));
  pq_sendint64(out, BigInt(txn.end_lsn));
  pq_sendint64(out, BigInt.asUintN(64, txn.commit_time));
  pq_sendint32(out, txn.xid);
  // send gid
  pq_sendstring(out, txn.gid);
}

/** Read transaction COMMIT PREPARED from the stream. */
export function logicalrep_read_commit_prepared(in_: StringInfoData, prepare_data: LogicalRepCommitPreparedTxnData): void {
  // read flags
  const flags: number = pq_getmsgbyte(in_) & 0xff;
  if (flags !== 0) {
    throw elog(21, $c, 273, 'logicalrep_read_commit_prepared')("unrecognized flags %u in commit prepared message", flags);
  }
  // read fields
  prepare_data.commit_lsn = Number(BigInt.asUintN(64, pq_getmsgint64(in_)));
  if (prepare_data.commit_lsn === 0) {
    throw elog(21, $c, 278, 'logicalrep_read_commit_prepared')("commit_lsn is not set in commit prepared message");
  }
  prepare_data.end_lsn = Number(BigInt.asUintN(64, pq_getmsgint64(in_)));
  if (prepare_data.end_lsn === 0) {
    throw elog(21, $c, 281, 'logicalrep_read_commit_prepared')("end_lsn is not set in commit prepared message");
  }
  prepare_data.commit_time = pq_getmsgint64(in_);
  prepare_data.xid = pq_getmsgint(in_, 4);
  // read gid (copy it into a pre-allocated buffer)
  strlcpy(prepare_data.gid, pq_getmsgstring(in_), 200);
}

/** Write ROLLBACK PREPARED to the output stream. */
export function logicalrep_write_rollback_prepared(out: StringInfoData, txn: ReorderBufferTXN, prepare_end_lsn: XLogRecPtr, prepare_time: TimestampTz): void {
  const flags: number = 0;
  pq_sendbyte(out, LOGICAL_REP_MSG_ROLLBACK_PREPARED);
  // This should only ever happen for two-phase commit transactions, in
  // which case we expect to have a valid GID.
  // send the flags field
  pq_sendbyte(out, flags);
  // send fields
  pq_sendint64(out, BigInt(prepare_end_lsn));
  pq_sendint64(out, BigInt(txn.end_lsn));
  pq_sendint64(out, BigInt.asUintN(64, prepare_time));
  pq_sendint64(out, BigInt.asUintN(64, txn.commit_time));
  pq_sendint32(out, txn.xid);
  // send gid
  pq_sendstring(out, txn.gid);
}

/** Read transaction ROLLBACK PREPARED from the stream. */
export function logicalrep_read_rollback_prepared(in_: StringInfoData, rollback_data: LogicalRepRollbackPreparedTxnData): void {
  // read flags
  const flags: number = pq_getmsgbyte(in_) & 0xff;
  if (flags !== 0) {
    throw elog(21, $c, 332, 'logicalrep_read_rollback_prepared')("unrecognized flags %u in rollback prepared message", flags);
  }
  // read fields
  rollback_data.prepare_end_lsn = Number(BigInt.asUintN(64, pq_getmsgint64(in_)));
  if (rollback_data.prepare_end_lsn === 0) {
    throw elog(21, $c, 337, 'logicalrep_read_rollback_prepared')("prepare_end_lsn is not set in rollback prepared message");
  }
  rollback_data.rollback_end_lsn = Number(BigInt.asUintN(64, pq_getmsgint64(in_)));
  if (rollback_data.rollback_end_lsn === 0) {
    throw elog(21, $c, 340, 'logicalrep_read_rollback_prepared')("rollback_end_lsn is not set in rollback prepared message");
  }
  rollback_data.prepare_time = pq_getmsgint64(in_);
  rollback_data.rollback_time = pq_getmsgint64(in_);
  rollback_data.xid = pq_getmsgint(in_, 4);
  // read gid (copy it into a pre-allocated buffer)
  strlcpy(rollback_data.gid, pq_getmsgstring(in_), 200);
}

/** Write STREAM PREPARE to the output stream. */
export function logicalrep_write_stream_prepare(out: StringInfoData, txn: ReorderBufferTXN, prepare_lsn: XLogRecPtr): void {
  logicalrep_write_prepare_common(out, LOGICAL_REP_MSG_STREAM_PREPARE, txn, prepare_lsn);
}

/** Read STREAM PREPARE from the stream. */
export function logicalrep_read_stream_prepare(in_: StringInfoData, prepare_data: LogicalRepPreparedTxnData): void {
  logicalrep_read_prepare_common(in_, $("stream prepare"), prepare_data);
}

/** Write ORIGIN to the output stream. */
export function logicalrep_write_origin(out: StringInfoData, origin: Ptr, origin_lsn: XLogRecPtr): void {
  pq_sendbyte(out, LOGICAL_REP_MSG_ORIGIN);
  // fixed fields
  pq_sendint64(out, BigInt(origin_lsn));
  // origin string
  pq_sendstring(out, origin);
}

/** Read ORIGIN from the output stream. */
export function logicalrep_read_origin(in_: StringInfoData, origin_lsn: Arr<XLogRecPtr>): Ptr {
  // fixed fields
  origin_lsn[0] = Number(BigInt.asUintN(64, pq_getmsgint64(in_)));
  // return origin
  return pstrdup(pq_getmsgstring(in_));
}

/** Write INSERT to the output stream. */
export function logicalrep_write_insert(out: StringInfoData, xid: TransactionId, rel: RelationData, newslot: TupleTableSlot, binary: boolean, columns: Bitmapset, include_gencols_type: PublishGencolsType): void {
  pq_sendbyte(out, LOGICAL_REP_MSG_INSERT);
  // transaction ID (if not valid, we're not streaming)
  if (xid !== 0) {
    pq_sendint32(out, xid);
  }
  // use Oid as relation identifier
  pq_sendint32(out, rel.rd_id);
  pq_sendbyte(out, 78 /* 'N' */); // new tuple follows
  logicalrep_write_tuple(out, rel, newslot, binary, columns, include_gencols_type);
}

/**
 * Read INSERT from stream.
 *
 * Fills the new tuple.
 */
export function logicalrep_read_insert(in_: StringInfoData, newtup: LogicalRepTupleData): LogicalRepRelId {
  let action: number = 0;
  let relid: LogicalRepRelId = 0;
  // read the relation id
  relid = pq_getmsgint(in_, 4);
  action = toInt8(pq_getmsgbyte(in_));
  if (action !== 78 /* 'N' */) {
    throw elog(21, $c, 438, 'logicalrep_read_insert')("expected new tuple but got %d", action);
  }
  logicalrep_read_tuple(in_, newtup);
  return relid;
}

/** Write UPDATE to the output stream. */
export function logicalrep_write_update(out: StringInfoData, xid: TransactionId, rel: RelationData, oldslot: TupleTableSlot, newslot: TupleTableSlot, binary: boolean, columns: Bitmapset, include_gencols_type: PublishGencolsType): void {
  pq_sendbyte(out, LOGICAL_REP_MSG_UPDATE);
  // transaction ID (if not valid, we're not streaming)
  if (xid !== 0) {
    pq_sendint32(out, xid);
  }
  // use Oid as relation identifier
  pq_sendint32(out, rel.rd_id);
  if (oldslot !== null) {
    if (rel.rd_rel.relreplident === REPLICA_IDENTITY_FULL) {
      pq_sendbyte(out, 79 /* 'O' */); // old tuple follows
    } else {
      pq_sendbyte(out, 75 /* 'K' */); // old key follows
    }
    logicalrep_write_tuple(out, rel, oldslot, binary, columns, include_gencols_type);
  }
  pq_sendbyte(out, 78 /* 'N' */); // new tuple follows
  logicalrep_write_tuple(out, rel, newslot, binary, columns, include_gencols_type);
}

/** Read UPDATE from stream. */
export function logicalrep_read_update(in_: StringInfoData, has_oldtuple: Arr<boolean>, oldtup: LogicalRepTupleData, newtup: LogicalRepTupleData): LogicalRepRelId {
  let action: number = 0;
  let relid: LogicalRepRelId = 0;
  // read the relation id
  relid = pq_getmsgint(in_, 4);
  // read and verify action
  action = toInt8(pq_getmsgbyte(in_));
  if (action !== 75 /* 'K' */ && action !== 79 /* 'O' */ && action !== 78 /* 'N' */) {
    throw elog(21, $c, 500, 'logicalrep_read_update')("expected action 'N', 'O' or 'K', got %c", action);
  }
  // check for old tuple
  if (action === 75 /* 'K' */ || action === 79 /* 'O' */) {
    logicalrep_read_tuple(in_, oldtup);
    has_oldtuple[0] = true;
    action = toInt8(pq_getmsgbyte(in_));
  } else {
    has_oldtuple[0] = false;
  }
  // check for new  tuple
  if (action !== 78 /* 'N' */) {
    throw elog(21, $c, 516, 'logicalrep_read_update')("expected action 'N', got %c", action);
  }
  logicalrep_read_tuple(in_, newtup);
  return relid;
}

/** Write DELETE to the output stream. */
export function logicalrep_write_delete(out: StringInfoData, xid: TransactionId, rel: RelationData, oldslot: TupleTableSlot, binary: boolean, columns: Bitmapset, include_gencols_type: PublishGencolsType): void {
  pq_sendbyte(out, LOGICAL_REP_MSG_DELETE);
  // transaction ID (if not valid, we're not streaming)
  if (xid !== 0) {
    pq_sendint32(out, xid);
  }
  // use Oid as relation identifier
  pq_sendint32(out, rel.rd_id);
  if (rel.rd_rel.relreplident === REPLICA_IDENTITY_FULL) {
    pq_sendbyte(out, 79 /* 'O' */); // old tuple follows
  } else {
    pq_sendbyte(out, 75 /* 'K' */); // old key follows
  }
  logicalrep_write_tuple(out, rel, oldslot, binary, columns, include_gencols_type);
}

/**
 * Read DELETE from stream.
 *
 * Fills the old tuple.
 */
export function logicalrep_read_delete(in_: StringInfoData, oldtup: LogicalRepTupleData): LogicalRepRelId {
  let action: number = 0;
  let relid: LogicalRepRelId = 0;
  // read the relation id
  relid = pq_getmsgint(in_, 4);
  // read and verify action
  action = toInt8(pq_getmsgbyte(in_));
  if (action !== 75 /* 'K' */ && action !== 79 /* 'O' */) {
    throw elog(21, $c, 572, 'logicalrep_read_delete')("expected action 'O' or 'K', got %c", action);
  }
  logicalrep_read_tuple(in_, oldtup);
  return relid;
}

/** Write TRUNCATE to the output stream. */
export function logicalrep_write_truncate(out: StringInfoData, xid: TransactionId, nrelids: number, relids: Arr<Oid>, cascade: boolean, restart_seqs: boolean): void {
  let i: number = 0;
  let flags: number = 0;
  pq_sendbyte(out, LOGICAL_REP_MSG_TRUNCATE);
  // transaction ID (if not valid, we're not streaming)
  if (xid !== 0) {
    pq_sendint32(out, xid);
  }
  pq_sendint32(out, nrelids >>> 0);
  // encode and send truncate flags
  if (cascade) {
    flags |= TRUNCATE_CASCADE;
  }
  if (restart_seqs) {
    flags |= TRUNCATE_RESTART_SEQS;
  }
  pq_sendint8(out, flags);
  for (i = 0; i < nrelids; i++) {
    pq_sendint32(out, relids[i]);
  }
}

/** Read TRUNCATE from stream. */
export function logicalrep_read_truncate(in_: StringInfoData, cascade: Arr<boolean>, restart_seqs: Arr<boolean>): List {
  let i: number = 0;
  let nrelids: number = 0;
  let relids: List = null;
  let flags: number = 0;
  nrelids = pq_getmsgint(in_, 4) | 0;
  // read and decode truncate flags
  flags = pq_getmsgint(in_, 1) & 0xff;
  cascade[0] = (flags & TRUNCATE_CASCADE) > 0;
  restart_seqs[0] = (flags & TRUNCATE_RESTART_SEQS) > 0;
  for (i = 0; i < nrelids; i++) {
    relids = lappend_oid(relids, pq_getmsgint(in_, 4));
  }
  return relids;
}

/** Write MESSAGE to stream */
export function logicalrep_write_message(out: StringInfoData, xid: TransactionId, lsn: XLogRecPtr, transactional: boolean, prefix: Ptr, sz: number, message: Ptr): void {
  let flags: number = 0;
  pq_sendbyte(out, LOGICAL_REP_MSG_MESSAGE);
  // encode and send message flags
  if (transactional) {
    flags |= MESSAGE_TRANSACTIONAL;
  }
  // transaction ID (if not valid, we're not streaming)
  if (xid !== 0) {
    pq_sendint32(out, xid);
  }
  pq_sendint8(out, flags);
  pq_sendint64(out, BigInt(lsn));
  pq_sendstring(out, prefix);
  pq_sendint32(out, sz >>> 0);
  pq_sendbytes(out, message, sz | 0);
}

/** Write relation description to the output stream. */
export function logicalrep_write_rel(out: StringInfoData, xid: TransactionId, rel: RelationData, columns: Bitmapset, include_gencols_type: PublishGencolsType): void {
  let relname: Ptr = null;
  pq_sendbyte(out, LOGICAL_REP_MSG_RELATION);
  // transaction ID (if not valid, we're not streaming)
  if (xid !== 0) {
    pq_sendint32(out, xid);
  }
  // use Oid as relation identifier
  pq_sendint32(out, rel.rd_id);
  // send qualified relation name
  logicalrep_write_namespace(out, rel.rd_rel.relnamespace);
  relname = rel.rd_rel.relname.data;
  pq_sendstring(out, relname);
  // send replica identity
  pq_sendbyte(out, rel.rd_rel.relreplident & 0xff);
  // send the attribute info
  logicalrep_write_attrs(out, rel, columns, include_gencols_type);
}

/** Read the relation info from stream and return as LogicalRepRelation. */
export function logicalrep_read_rel(in_: StringInfoData): LogicalRepRelation {
  const rel: LogicalRepRelation = new LogicalRepRelation();
  rel.remoteid = pq_getmsgint(in_, 4);
  // Read relation name from stream
  rel.nspname = pstrdup(logicalrep_read_namespace(in_));
  rel.relname = pstrdup(pq_getmsgstring(in_));
  // Read the replica identity.
  rel.replident = toInt8(pq_getmsgbyte(in_));
  // relkind is not sent
  rel.relkind = 0;
  // Get attribute description
  logicalrep_read_attrs(in_, rel);
  return rel;
}

/**
 * Write type info to the output stream.
 *
 * This function will always write base type info.
 */
export function logicalrep_write_typ(out: StringInfoData, xid: TransactionId, typoid: Oid): void {
  const basetypoid: Oid = getBaseType(typoid);
  let tup: HeapTupleData = null;
  let typtup: FormData_pg_type = null;
  pq_sendbyte(out, LOGICAL_REP_MSG_TYPE);
  // transaction ID (if not valid, we're not streaming)
  if (xid !== 0) {
    pq_sendint32(out, xid);
  }
  tup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(basetypoid));
  if (tup === null) {
    throw elog(21, $c, 740, 'logicalrep_write_typ')("cache lookup failed for type %u", basetypoid);
  }
  typtup = FormData_pg_type.of(GETSTRUCT(tup));
  // use Oid as type identifier
  pq_sendint32(out, typoid);
  // send qualified type name
  logicalrep_write_namespace(out, typtup.typnamespace);
  pq_sendstring(out, typtup.typname.data);
  ReleaseSysCache(tup);
}

/** Read type info from the output stream. */
export function logicalrep_read_typ(in_: StringInfoData, ltyp: LogicalRepTyp): void {
  ltyp.remoteid = pq_getmsgint(in_, 4);
  // Read type name from stream
  ltyp.nspname = pstrdup(logicalrep_read_namespace(in_));
  ltyp.typname = pstrdup(pq_getmsgstring(in_));
}

/** Write a tuple to the outputstream, in the most efficient format possible. */
export function logicalrep_write_tuple(out: StringInfoData, rel: RelationData, slot: TupleTableSlot, binary: boolean, columns: Bitmapset, include_gencols_type: PublishGencolsType): void {
  let desc: TupleDescData = null;
  let values: Arr<Datum> = null;
  let isnull: Arr<boolean> = null;
  let i: number = 0;
  let nliveatts: number = 0;
  desc = rel.rd_att;
  for (i = 0; i < desc.natts; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(desc, i);
    if (!logicalrep_should_publish_column(att, columns, include_gencols_type)) {
      continue;
    }
    nliveatts = nliveatts + 1;
  }
  pq_sendint16(out, nliveatts);
  slot_getallattrs(slot);
  values = slot.tts_values;
  isnull = slot.tts_isnull;
  // Write the values
  for (i = 0; i < desc.natts; i++) {
    let typtup: HeapTupleData = null;
    let typclass: FormData_pg_type = null;
    const att: FormData_pg_attribute = TupleDescAttr(desc, i);
    if (!logicalrep_should_publish_column(att, columns, include_gencols_type)) {
      continue;
    }
    if (isnull[i]) {
      pq_sendbyte(out, LOGICALREP_COLUMN_NULL);
      continue;
    }
    if (att.attlen === -1 && VARATT_IS_EXTERNAL_ONDISK(DatumGetPointer(values[i]))) {
      // Unchanged toasted datum.  (Note that we don't promise to detect
      // unchanged data in general; this is just a cheap check to avoid
      // sending large values unnecessarily.)
      pq_sendbyte(out, LOGICALREP_COLUMN_UNCHANGED);
      continue;
    }
    typtup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(att.atttypid));
    if (typtup === null) {
      throw elog(21, $c, 828, 'logicalrep_write_tuple')("cache lookup failed for type %u", att.atttypid);
    }
    typclass = FormData_pg_type.of(GETSTRUCT(typtup));
    // Send in binary if requested and type has suitable send function.
    if (binary && typclass.typsend !== 0) {
      let outputbytes: Ptr = null;
      let len: number = 0;
      pq_sendbyte(out, LOGICALREP_COLUMN_BINARY);
      outputbytes = OidSendFunctionCall(typclass.typsend, values[i]);
      len = VARSIZE(outputbytes) - VARHDRSZ | 0;
      pq_sendint(out, len >>> 0, 4); // length
      pq_sendbytes(out, VARDATA(outputbytes), len); // data
      pfree(outputbytes);
    } else {
      let outputstr: Ptr = null;
      pq_sendbyte(out, LOGICALREP_COLUMN_TEXT);
      outputstr = OidOutputFunctionCall(typclass.typoutput, values[i]);
      pq_sendcountedtext(out, outputstr, strlen(outputstr) | 0);
      pfree(outputstr);
    }
    ReleaseSysCache(typtup);
  }
}

/** Read tuple in logical replication format from stream. */
export function logicalrep_read_tuple(in_: StringInfoData, tuple: LogicalRepTupleData): void {
  let i: number = 0;
  let natts: number = 0;
  // Get number of attributes
  natts = pq_getmsgint(in_, 2) | 0;
  // Allocate space for per-column values; zero out unused StringInfoDatas
  tuple.colvalues = allocObjs(StringInfoData, natts);
  tuple.colstatus = palloc_mul(1, natts);
  tuple.ncols = natts;
  // Read the data
  for (i = 0; i < natts; i++) {
    let buff: Ptr = null;
    let kind: number = 0;
    let len: number = 0;
    const value: StringInfoData = StringInfoData.at(tuple.colvalues, i);
    kind = toInt8(pq_getmsgbyte(in_));
    tuple.colstatus.$put(i, kind);
    switch (kind) {
      case LOGICALREP_COLUMN_NULL:
        // nothing more to do
        break;
      case LOGICALREP_COLUMN_UNCHANGED:
        // we don't receive the value of an unchanged column
        break;
      case LOGICALREP_COLUMN_TEXT:
      case LOGICALREP_COLUMN_BINARY:
        len = pq_getmsgint(in_, 4) | 0; // read length
        // and data
        buff = palloc(len + 1);
        pq_copymsgbytes(in_, buff, len);
        // NUL termination is required for LOGICALREP_COLUMN_TEXT mode
        // as input functions require that.  For
        // LOGICALREP_COLUMN_BINARY it's not technically required, but
        // it's harmless.
        buff.$m.i8[buff.$o + len] = 0 /* \x0 */;
        initStringInfoFromString(value, buff, len);
        break;
      default:
        throw elog(21, $c, 915, 'logicalrep_read_tuple')("unrecognized data representation type '%c'", kind);
    }
  }
}

/** Write relation attribute metadata to the stream. */
export function logicalrep_write_attrs(out: StringInfoData, rel: RelationData, columns: Bitmapset, include_gencols_type: PublishGencolsType): void {
  let desc: TupleDescData = null;
  let i: number = 0;
  let nliveatts: number = 0;
  let idattrs: Bitmapset = null;
  let replidentfull: boolean = false;
  desc = rel.rd_att;
  // send number of live attributes
  for (i = 0; i < desc.natts; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(desc, i);
    if (!logicalrep_should_publish_column(att, columns, include_gencols_type)) {
      continue;
    }
    nliveatts = nliveatts + 1;
  }
  pq_sendint16(out, nliveatts);
  // fetch bitmap of REPLICATION IDENTITY attributes
  replidentfull = rel.rd_rel.relreplident === REPLICA_IDENTITY_FULL;
  if (!replidentfull) {
    idattrs = RelationGetIdentityKeyBitmap(rel);
  }
  // send the attributes
  for (i = 0; i < desc.natts; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(desc, i);
    let flags: number = 0;
    if (!logicalrep_should_publish_column(att, columns, include_gencols_type)) {
      continue;
    }
    // REPLICA IDENTITY FULL means all columns are sent as part of key.
    if (replidentfull || bms_is_member(att.attnum - FirstLowInvalidHeapAttributeNumber, idattrs)) {
      flags |= LOGICALREP_IS_REPLICA_IDENTITY;
    }
    pq_sendbyte(out, flags);
    // attribute name
    pq_sendstring(out, att.attname.data);
    // attribute type id
    pq_sendint32(out, (att.atttypid | 0) >>> 0);
    // attribute mode
    pq_sendint32(out, att.atttypmod >>> 0);
  }
  bms_free(idattrs);
}

/** Read relation attribute metadata from the stream. */
export function logicalrep_read_attrs(in_: StringInfoData, rel: LogicalRepRelation): void {
  let i: number = 0;
  let natts: number = 0;
  let attnames: Arr<Ptr> = null;
  let atttyps: Arr<Oid> = null;
  let attkeys: Bitmapset = null;
  natts = pq_getmsgint(in_, 2) | 0;
  attnames = newArray(natts, null);
  atttyps = numbers(Uint32Array, natts);
  // read the attributes
  for (i = 0; i < natts; i++) {
    let flags: number = 0;
    // Check for replica identity column
    flags = pq_getmsgbyte(in_) & 0xff;
    if (flags & LOGICALREP_IS_REPLICA_IDENTITY) {
      attkeys = bms_add_member(attkeys, i);
    }
    // attribute name
    attnames[i] = pstrdup(pq_getmsgstring(in_));
    // attribute type id
    atttyps[i] = pq_getmsgint(in_, 4);
    // we ignore attribute mode for now
    pq_getmsgint(in_, 4);
  }
  rel.attnames = attnames;
  rel.atttyps = atttyps;
  rel.attkeys = attkeys;
  rel.natts = natts;
}

/** Write the namespace name or empty string for pg_catalog (to save space). */
export function logicalrep_write_namespace(out: StringInfoData, nspid: Oid): void {
  if (nspid === PG_CATALOG_NAMESPACE) {
    pq_sendbyte(out, 0 /* \x0 */);
  } else {
    const nspname: Ptr = get_namespace_name(nspid);
    if (nspname === null) {
      throw elog(21, $c, 1039, 'logicalrep_write_namespace')("cache lookup failed for namespace %u", nspid);
    }
    pq_sendstring(out, nspname);
  }
}

/** Read the namespace name while treating empty string as pg_catalog. */
export function logicalrep_read_namespace(in_: StringInfoData): Ptr {
  let nspname: Ptr = pq_getmsgstring(in_);
  if (nspname.$m.i8[nspname.$o] === 0 /* \x0 */) {
    nspname = $("pg_catalog");
  }
  return nspname;
}

/** Write the information for the start stream message to the output stream. */
export function logicalrep_write_stream_start(out: StringInfoData, xid: TransactionId, first_segment: boolean): void {
  pq_sendbyte(out, LOGICAL_REP_MSG_STREAM_START);
  // transaction ID (we're starting to stream, so must be valid)
  pq_sendint32(out, xid);
  // 1 if this is the first streaming segment for this xid
  pq_sendbyte(out, (first_segment ? 1 : 0) & 0xff);
}

/** Read the information about the start stream message from output stream. */
export function logicalrep_read_stream_start(in_: StringInfoData, first_segment: Arr<boolean>): TransactionId {
  let xid: TransactionId = 0;
  xid = pq_getmsgint(in_, 4);
  first_segment[0] = pq_getmsgbyte(in_) === 1;
  return xid;
}

/** Write the stop stream message to the output stream. */
export function logicalrep_write_stream_stop(out: StringInfoData): void {
  pq_sendbyte(out, LOGICAL_REP_MSG_STREAM_STOP);
}

/** Write STREAM COMMIT to the output stream. */
export function logicalrep_write_stream_commit(out: StringInfoData, txn: ReorderBufferTXN, commit_lsn: XLogRecPtr): void {
  const flags: number = 0;
  pq_sendbyte(out, LOGICAL_REP_MSG_STREAM_COMMIT);
  // transaction ID
  pq_sendint32(out, txn.xid);
  // send the flags field (unused for now)
  pq_sendbyte(out, flags);
  // send fields
  pq_sendint64(out, BigInt(commit_lsn));
  pq_sendint64(out, BigInt(txn.end_lsn));
  pq_sendint64(out, BigInt.asUintN(64, txn.commit_time));
}

/** Read STREAM COMMIT from the output stream. */
export function logicalrep_read_stream_commit(in_: StringInfoData, commit_data: LogicalRepCommitData): TransactionId {
  let xid: TransactionId = 0;
  let flags: number = 0;
  xid = pq_getmsgint(in_, 4);
  // read flags (unused for now)
  flags = pq_getmsgbyte(in_) & 0xff;
  if (flags !== 0) {
    throw elog(21, $c, 1143, 'logicalrep_read_stream_commit')("unrecognized flags %u in commit message", flags);
  }
  // read fields
  commit_data.commit_lsn = Number(BigInt.asUintN(64, pq_getmsgint64(in_)));
  commit_data.end_lsn = Number(BigInt.asUintN(64, pq_getmsgint64(in_)));
  commit_data.committime = pq_getmsgint64(in_);
  return xid;
}

/**
 * Write STREAM ABORT to the output stream. Note that xid and subxid will be
 * same for the top-level transaction abort.
 *
 * If write_abort_info is true, send the abort_lsn and abort_time fields,
 * otherwise don't.
 */
export function logicalrep_write_stream_abort(out: StringInfoData, xid: TransactionId, subxid: TransactionId, abort_lsn: XLogRecPtr, abort_time: TimestampTz, write_abort_info: boolean): void {
  pq_sendbyte(out, LOGICAL_REP_MSG_STREAM_ABORT);
  // transaction ID
  pq_sendint32(out, xid);
  pq_sendint32(out, subxid);
  if (write_abort_info) {
    pq_sendint64(out, BigInt(abort_lsn));
    pq_sendint64(out, BigInt.asUintN(64, abort_time));
  }
}

/**
 * Read STREAM ABORT from the output stream.
 *
 * If read_abort_info is true, read the abort_lsn and abort_time fields,
 * otherwise don't.
 */
export function logicalrep_read_stream_abort(in_: StringInfoData, abort_data: LogicalRepStreamAbortData, read_abort_info: boolean): void {
  abort_data.xid = pq_getmsgint(in_, 4);
  abort_data.subxid = pq_getmsgint(in_, 4);
  if (read_abort_info) {
    abort_data.abort_lsn = Number(BigInt.asUintN(64, pq_getmsgint64(in_)));
    abort_data.abort_time = pq_getmsgint64(in_);
  } else {
    abort_data.abort_lsn = InvalidXLogRecPtr;
    abort_data.abort_time = 0n;
  }
}

/** Get string representing LogicalRepMsgType. */
let logicalrep_message_type$err_unknown: Ptr = newBytes(20);

export function logicalrep_message_type(action: LogicalRepMsgType): Ptr {
  switch (action) {
    case LOGICAL_REP_MSG_BEGIN:
      return $("BEGIN");
    case LOGICAL_REP_MSG_COMMIT:
      return $("COMMIT");
    case LOGICAL_REP_MSG_ORIGIN:
      return $("ORIGIN");
    case LOGICAL_REP_MSG_INSERT:
      return $("INSERT");
    case LOGICAL_REP_MSG_UPDATE:
      return $("UPDATE");
    case LOGICAL_REP_MSG_DELETE:
      return $("DELETE");
    case LOGICAL_REP_MSG_TRUNCATE:
      return $("TRUNCATE");
    case LOGICAL_REP_MSG_RELATION:
      return $("RELATION");
    case LOGICAL_REP_MSG_TYPE:
      return $("TYPE");
    case LOGICAL_REP_MSG_MESSAGE:
      return $("MESSAGE");
    case LOGICAL_REP_MSG_BEGIN_PREPARE:
      return $("BEGIN PREPARE");
    case LOGICAL_REP_MSG_PREPARE:
      return $("PREPARE");
    case LOGICAL_REP_MSG_COMMIT_PREPARED:
      return $("COMMIT PREPARED");
    case LOGICAL_REP_MSG_ROLLBACK_PREPARED:
      return $("ROLLBACK PREPARED");
    case LOGICAL_REP_MSG_STREAM_START:
      return $("STREAM START");
    case LOGICAL_REP_MSG_STREAM_STOP:
      return $("STREAM STOP");
    case LOGICAL_REP_MSG_STREAM_COMMIT:
      return $("STREAM COMMIT");
    case LOGICAL_REP_MSG_STREAM_ABORT:
      return $("STREAM ABORT");
    case LOGICAL_REP_MSG_STREAM_PREPARE:
      return $("STREAM PREPARE");
  }
  // This message provides context in the error raised when applying a
  // logical message. So we can't throw an error here. Return an unknown
  // indicator value so that the original error is still reported.
  pg_snprintf(logicalrep_message_type$err_unknown, 20, "??? (%d)", action);
  return logicalrep_message_type$err_unknown;
}

/**
 * Check if the column 'att' of a table should be published.
 *
 * 'columns' represents the publication column list (if any) for that table.
 *
 * 'include_gencols_type' value indicates whether generated columns should be
 * published when there is no column list. Typically, this will have the same
 * value as the 'publish_generated_columns' publication parameter.
 *
 * Note that generated columns can be published only when present in a
 * publication column list, or when include_gencols_type is
 * PUBLISH_GENCOLS_STORED.
 */
export function logicalrep_should_publish_column(att: FormData_pg_attribute, columns: Bitmapset, include_gencols_type: PublishGencolsType): boolean {
  if (att.attisdropped) {
    return false;
  }
  // If a column list is provided, publish only the cols in that list.
  if (columns) {
    return bms_is_member(att.attnum, columns);
  }
  // All non-generated columns are always published.
  if (att.attgenerated === 0) {
    return true;
  }
  // Stored generated columns are only published when the user sets
  // publish_generated_columns as stored.
  if (att.attgenerated === ATTRIBUTE_GENERATED_STORED) {
    return include_gencols_type === PUBLISH_GENCOLS_STORED;
  }
  return false;
}

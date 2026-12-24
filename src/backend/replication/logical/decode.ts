// decode.c
//   This module decodes WAL records read using xlogreader.h's APIs for the
//   purpose of logical decoding by passing information to the
//   reorderbuffer module (containing the actual changes) and to the
//   snapbuild module to build a fitting catalog snapshot (to be able to
//   properly decode the changes in the reorderbuffer).
//
// NOTE:
//   This basically tries to handle all low level xlog stuff for
//   reorderbuffer.c and snapbuild.c. There's some minor leakage where a
//   specific record's struct is used to pass data along, but those just
//   happen to contain the right amount of data in a convenient
//   format. There isn't and shouldn't be much intelligence about the
//   contents of records in here except turning them into a more usable
//   format.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/replication/logical/decode.c
import { ParseAbortRecord, ParseCommitRecord, ParsePrepareRecord } from '../../access/rmgrdesc/xactdesc.ts';
import { XLogRecGetBlockData, XLogRecGetBlockTag } from '../../access/transam/xlogreader.ts';
import { change_useless_for_repack } from '../../commands/repack_worker.ts';
import { UpdateDecodingStats, filter_by_origin_cb_wrapper, filter_prepare_cb_wrapper } from './logical.ts';
import { ReorderBufferAbort, ReorderBufferAbortOld, ReorderBufferAddInvalidations, ReorderBufferAllocChange, ReorderBufferAllocRelids, ReorderBufferAllocTupleBuf, ReorderBufferAssignChild, ReorderBufferCleanupAbortedTupleCids, ReorderBufferCommit, ReorderBufferCommitChild, ReorderBufferFinishPrepared, ReorderBufferForget, ReorderBufferImmediateInvalidation, ReorderBufferInvalidate, ReorderBufferPrepare, ReorderBufferProcessXid, ReorderBufferQueueChange, ReorderBufferQueueMessage, ReorderBufferRememberPrepareInfo, ReorderBufferSkipPrepare, ReorderBufferXidSetCatalogChanges } from './reorderbuffer.ts';
import { SnapBuildCommitTxn, SnapBuildCurrentState, SnapBuildGetOrBuildSnapshot, SnapBuildGetTwoPhaseAt, SnapBuildProcessChange, SnapBuildProcessNewCid, SnapBuildProcessRunningXacts, SnapBuildSerializationPoint, SnapBuildXactNeedsSkip } from './snapbuild.ts';
import { SizeOfHeapDelete, SizeOfHeapHeader, SizeOfHeapUpdate, SizeOfMultiInsertTuple, XLH_DELETE_CONTAINS_OLD, XLH_DELETE_IS_SUPER, XLH_DELETE_NO_LOGICAL, XLH_INSERT_CONTAINS_NEW_TUPLE, XLH_INSERT_IS_SPECULATIVE, XLH_INSERT_LAST_IN_MULTI, XLH_INSERT_ON_TOAST_RELATION, XLH_TRUNCATE_CASCADE, XLH_TRUNCATE_RESTART_SEQS, XLH_UPDATE_CONTAINS_NEW_TUPLE, XLH_UPDATE_CONTAINS_OLD, XLOG_HEAP2_LOCK_UPDATED, XLOG_HEAP2_MULTI_INSERT, XLOG_HEAP2_NEW_CID, XLOG_HEAP2_PRUNE_ON_ACCESS, XLOG_HEAP2_PRUNE_VACUUM_CLEANUP, XLOG_HEAP2_PRUNE_VACUUM_SCAN, XLOG_HEAP2_REWRITE, XLOG_HEAP_CONFIRM, XLOG_HEAP_DELETE, XLOG_HEAP_HOT_UPDATE, XLOG_HEAP_INPLACE, XLOG_HEAP_INSERT, XLOG_HEAP_LOCK, XLOG_HEAP_OPMASK, XLOG_HEAP_TRUNCATE, XLOG_HEAP_UPDATE, xl_heap_delete, xl_heap_header, xl_heap_insert, xl_heap_multi_insert, xl_heap_new_cid, xl_heap_truncate, xl_heap_update, xl_multi_insert_tuple } from '../../../include/access/heapam_xlog.ts';
import { SizeofHeapTupleHeader } from '../../../include/access/htup_details.ts';
import { XACT_XINFO_HAS_ORIGIN, XLOG_XACT_ABORT, XLOG_XACT_ABORT_PREPARED, XLOG_XACT_ASSIGNMENT, XLOG_XACT_COMMIT, XLOG_XACT_COMMIT_PREPARED, XLOG_XACT_INVALIDATIONS, XLOG_XACT_OPMASK, XLOG_XACT_PREPARE, xl_xact_abort, xl_xact_commit, xl_xact_invals, xl_xact_parsed_abort, xl_xact_parsed_commit, xl_xact_prepare } from '../../../include/access/xact.ts';
import { RmgrData } from '../../../include/access/xlog_internal.ts';
import { GetRmgr } from '../../../include/access/xlog_internal.inline.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { XLOG_BACKUP_END, XLOG_CHECKPOINT_ONLINE, XLOG_CHECKPOINT_REDO, XLOG_CHECKPOINT_SHUTDOWN, XLOG_END_OF_RECOVERY, XLOG_FPI, XLOG_FPI_FOR_HINT, XLOG_FPW_CHANGE, XLOG_LOGICAL_DECODING_STATUS_CHANGE, XLOG_NEXTOID, XLOG_NOOP, XLOG_OVERWRITE_CONTRECORD, XLOG_PARAMETER_CHANGE, XLOG_RESTORE_POINT, XLOG_SWITCH } from '../../../include/catalog/pg_control.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { XLogRecordBuffer } from '../../../include/replication/decode.ts';
import { XLOG_LOGICAL_MESSAGE, xl_logical_message } from '../../../include/replication/message.ts';
import { REORDER_BUFFER_CHANGE_DELETE, REORDER_BUFFER_CHANGE_INSERT, REORDER_BUFFER_CHANGE_INTERNAL_SPEC_ABORT, REORDER_BUFFER_CHANGE_INTERNAL_SPEC_CONFIRM, REORDER_BUFFER_CHANGE_INTERNAL_SPEC_INSERT, REORDER_BUFFER_CHANGE_TRUNCATE, REORDER_BUFFER_CHANGE_UPDATE } from '../../../include/replication/reorderbuffer.ts';
import { SNAPBUILD_CONSISTENT, SNAPBUILD_FULL_SNAPSHOT } from '../../../include/replication/snapbuild.ts';
import { ItemPointerSetInvalid } from '../../../include/storage/itemptr.inline.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { XLOG_INVALIDATIONS, XLOG_RUNNING_XACTS, XLOG_STANDBY_LOCK, xl_running_xacts } from '../../../include/storage/standbydefs.ts';
import { Mem, Ptr, addrOf, alignDown, alignPtr, copyAs, copyNumbers, memOf, memcpy, memset, offOf, ptrTo } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { HeapTupleHeaderData } from '../../../include/access/htup_details.ts';
import type { ReplOriginId, XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { LogicalDecodingContext } from '../../../include/replication/logical.ts';
import type { ReorderBuffer, ReorderBufferChange } from '../../../include/replication/reorderbuffer.ts';
import type { SnapBuild } from '../../../include/replication/snapbuild_internal.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';

/** For error reports. */
const $c = 'decode.c';

// individual record(group)'s handlers

// common function to decode tuples

// helper functions for decoding transactions

/**
 * Take every XLogReadRecord()ed record and perform the actions required to
 * decode it using the output plugin already setup in the logical decoding
 * context.
 *
 * NB: Note that every record's xid needs to be processed by reorderbuffer
 * (xids contained in the content of records are not relevant for this rule).
 * That means that for records which'd otherwise not go through the
 * reorderbuffer ReorderBufferProcessXid() has to be called. We don't want to
 * call ReorderBufferProcessXid for each record type by default, because
 * e.g. empty xacts can be handled more efficiently if there's no previous
 * state for them.
 *
 * We also support the ability to fast forward thru records, skipping some
 * record types completely - see individual record types for details.
 */
export function LogicalDecodingProcessRecord(ctx: LogicalDecodingContext, record: XLogReaderState): void {
  let txid: TransactionId = 0;
  const buf = new XLogRecordBuffer();
  buf.origptr = ctx.reader.ReadRecPtr;
  buf.endptr = ctx.reader.EndRecPtr;
  buf.record = record;
  txid = record.record.toplevel_xid;
  // If the top-level xid is valid, we need to assign the subxact to the
  // top-level xact. We need to do this for all records, hence we do it
  // before the switch.
  if (txid !== 0) {
    ReorderBufferAssignChild(ctx.reorder, txid, record.record.header.xl_xid, buf.origptr);
  }
  let rmgr = new RmgrData();
  rmgr.$set(GetRmgr(record.record.header.xl_rmid));
  if (rmgr.rm_decode !== null) {
    rmgr.rm_decode(ctx, buf);
  } else {
    // just deal with xid, and done
    ReorderBufferProcessXid(ctx.reorder, record.record.header.xl_xid, buf.origptr);
  }
}

/** Handle rmgr XLOG_ID records for LogicalDecodingProcessRecord(). */
export function xlog_decode(ctx: LogicalDecodingContext, buf: XLogRecordBuffer): void {
  const builder: SnapBuild = ctx.snapshot_builder;
  const info: number = (buf.record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  ReorderBufferProcessXid(ctx.reorder, buf.record.record.header.xl_xid, buf.origptr);
  switch (info) {
    // this is also used in END_OF_RECOVERY checkpoints
    case XLOG_CHECKPOINT_SHUTDOWN:
    case XLOG_END_OF_RECOVERY:
      SnapBuildSerializationPoint(builder, buf.origptr);
      break;
    case XLOG_CHECKPOINT_ONLINE:
      // a RUNNING_XACTS record will have been logged near to this, we
      // can restart from there.
      break;
    case XLOG_LOGICAL_DECODING_STATUS_CHANGE:
      {
        const logical_decoding = [false];
        copyAs(logical_decoding, "bool", buf.record.record.main_data, "mem", 1);
        // Error out as we should not decode this WAL record.
        //
        // Logical decoding is disabled, and existing logical slots on
        // the standby are invalidated when this WAL record is
        // replayed. No logical decoder can process this WAL record
        // until replay completes, and by then the slots are already
        // invalidated. Furthermore, no new logical slots can be
        // created while logical decoding is disabled. This cannot
        // occur even on primary either, since it will not restart
        // with wal_level < replica if any logical slots exist.
        throw elog(21, $c, 171, 'xlog_decode')("unexpected logical decoding status change %d", logical_decoding[0]);
        break;
      }
    case XLOG_NOOP:
    case XLOG_NEXTOID:
    case XLOG_SWITCH:
    case XLOG_BACKUP_END:
    case XLOG_PARAMETER_CHANGE:
    case XLOG_RESTORE_POINT:
    case XLOG_FPW_CHANGE:
    case XLOG_FPI_FOR_HINT:
    case XLOG_FPI:
    case XLOG_OVERWRITE_CONTRECORD:
    case XLOG_CHECKPOINT_REDO:
      break;
    default:
      throw elog(21, $c, 189, 'xlog_decode')("unexpected RM_XLOG_ID record type: %u", info);
  }
}

/** Handle rmgr XACT_ID records for LogicalDecodingProcessRecord(). */
export function xact_decode(ctx: LogicalDecodingContext, buf: XLogRecordBuffer): void {
  const builder: SnapBuild = ctx.snapshot_builder;
  const reorder_: ReorderBuffer = ctx.reorder;
  const r: XLogReaderState = buf.record;
  const info: number = (r.record.header.xl_info & XLOG_XACT_OPMASK) & 0xff;
  // If the snapshot isn't yet fully built, we cannot decode anything, so
  // bail out.
  if ((SnapBuildCurrentState(builder) | 0) < SNAPBUILD_FULL_SNAPSHOT) {
    return;
  }
  switch (info) {
    case XLOG_XACT_COMMIT:
    case XLOG_XACT_COMMIT_PREPARED:
      {
        let xlrec: xl_xact_commit = null;
        let xid: TransactionId = 0;
        let two_phase: boolean = false;
        xlrec = xl_xact_commit.of(r.record.main_data);
        const parsed = xl_xact_parsed_commit.alloc();
        ParseCommitRecord(buf.record.record.header.xl_info, xlrec, parsed);
        if (parsed.twophase_xid === 0) {
          xid = r.record.header.xl_xid;
        } else {
          xid = parsed.twophase_xid;
        }
        // We would like to process the transaction in a two-phase
        // manner iff output plugin supports two-phase commits and
        // doesn't filter the transaction at prepare time.
        if (info === XLOG_XACT_COMMIT_PREPARED) {
          two_phase = !FilterPrepare(ctx, xid, parsed.twophase_gid);
        }
        DecodeCommit(ctx, buf, parsed, xid, two_phase);
        break;
      }
    case XLOG_XACT_ABORT:
    case XLOG_XACT_ABORT_PREPARED:
      {
        let xlrec: xl_xact_abort = null;
        let xid: TransactionId = 0;
        let two_phase: boolean = false;
        xlrec = xl_xact_abort.of(r.record.main_data);
        const parsed = xl_xact_parsed_abort.alloc();
        ParseAbortRecord(buf.record.record.header.xl_info, xlrec, parsed);
        if (parsed.twophase_xid === 0) {
          xid = r.record.header.xl_xid;
        } else {
          xid = parsed.twophase_xid;
        }
        // We would like to process the transaction in a two-phase
        // manner iff output plugin supports two-phase commits and
        // doesn't filter the transaction at prepare time.
        if (info === XLOG_XACT_ABORT_PREPARED) {
          two_phase = !FilterPrepare(ctx, xid, parsed.twophase_gid);
        }
        DecodeAbort(ctx, buf, parsed, xid, two_phase);
        break;
      }
    case XLOG_XACT_ASSIGNMENT:
      // We assign subxact to the toplevel xact while processing each
      // record if required.  So, we don't need to do anything here. See
      // LogicalDecodingProcessRecord.
      break;
    case XLOG_XACT_INVALIDATIONS:
      {
        let xid: TransactionId = 0;
        let invals: xl_xact_invals = null;
        xid = r.record.header.xl_xid;
        invals = xl_xact_invals.of(r.record.main_data);
        // Execute the invalidations for xid-less transactions,
        // otherwise, accumulate them so that they can be processed at
        // the commit time.
        if (xid !== 0) {
          if (!ctx.fast_forward) {
            ReorderBufferAddInvalidations(reorder_, xid, buf.origptr, invals.nmsgs, invals.msgs);
          }
          ReorderBufferXidSetCatalogChanges(ctx.reorder, xid, buf.origptr);
        } else if (!ctx.fast_forward) {
          ReorderBufferImmediateInvalidation(ctx.reorder, invals.nmsgs >>> 0, invals.msgs);
        }
        break;
      }
    case XLOG_XACT_PREPARE:
      {
        let xlrec: xl_xact_prepare = null;
        // ok, parse it
        xlrec = xl_xact_prepare.of(r.record.main_data);
        const parsed = xl_xact_parsed_commit.alloc();
        ParsePrepareRecord(buf.record.record.header.xl_info, xlrec, parsed);
        // We would like to process the transaction in a two-phase
        // manner iff output plugin supports two-phase commits and
        // doesn't filter the transaction at prepare time.
        if (FilterPrepare(ctx, parsed.twophase_xid, parsed.twophase_gid)) {
          ReorderBufferProcessXid(reorder_, parsed.twophase_xid, buf.origptr);
          break;
        }
        // Note that if the prepared transaction has locked [user]
        // catalog tables exclusively then decoding prepare can block
        // till the main transaction is committed because it needs to
        // lock the catalog tables.
        //
        // XXX Now, this can even lead to a deadlock if the prepare
        // transaction is waiting to get it logically replicated for
        // distributed 2PC. This can be avoided by disallowing
        // preparing transactions that have locked [user] catalog
        // tables exclusively but as of now, we ask users not to do
        // such an operation.
        DecodePrepare(ctx, buf, parsed);
        break;
      }
    default:
      throw elog(21, $c, 347, 'xact_decode')("unexpected RM_XACT_ID record type: %u", info);
  }
}

/** Handle rmgr STANDBY_ID records for LogicalDecodingProcessRecord(). */
export function standby_decode(ctx: LogicalDecodingContext, buf: XLogRecordBuffer): void {
  const builder: SnapBuild = ctx.snapshot_builder;
  const r: XLogReaderState = buf.record;
  const info: number = (r.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  ReorderBufferProcessXid(ctx.reorder, r.record.header.xl_xid, buf.origptr);
  switch (info) {
    case XLOG_RUNNING_XACTS:
      {
        const running: xl_running_xacts = xl_running_xacts.of(r.record.main_data);
        // Update this decoder's idea of transactions currently
        // running.  In doing so we will determine whether we have
        // reached consistent status.
        SnapBuildProcessRunningXacts(builder, buf.origptr, running);
        // Abort all transactions that we keep track of, that are
        // older than the record's oldestRunningXid. This is the most
        // convenient spot for doing so since, in contrast to shutdown
        // or end-of-recovery checkpoints, we have information about
        // all running transactions which includes prepared ones,
        // while shutdown checkpoints just know that no non-prepared
        // transactions are in progress.
        ReorderBufferAbortOld(ctx.reorder, running.oldestRunningXid);
      }
      break;
    case XLOG_STANDBY_LOCK:
      break;
    case XLOG_INVALIDATIONS:
      // We are processing the invalidations at the command level via
      // XLOG_XACT_INVALIDATIONS.  So we don't need to do anything here.
      break;
    default:
      throw elog(21, $c, 398, 'standby_decode')("unexpected RM_STANDBY_ID record type: %u", info);
  }
}

/** Handle rmgr HEAP2_ID records for LogicalDecodingProcessRecord(). */
export function heap2_decode(ctx: LogicalDecodingContext, buf: XLogRecordBuffer): void {
  const info: number = (buf.record.record.header.xl_info & XLOG_HEAP_OPMASK) & 0xff;
  const xid: TransactionId = buf.record.record.header.xl_xid;
  const builder: SnapBuild = ctx.snapshot_builder;
  ReorderBufferProcessXid(ctx.reorder, xid, buf.origptr);
  // If we don't have snapshot or we are just fast-forwarding, there is no
  // point in decoding data changes. However, it's crucial to build the base
  // snapshot during fast-forward mode (as is done in
  // SnapBuildProcessChange()) because we require the snapshot's xmin when
  // determining the candidate catalog_xmin for the replication slot. See
  // SnapBuildProcessRunningXacts().
  if ((SnapBuildCurrentState(builder) | 0) < SNAPBUILD_FULL_SNAPSHOT) {
    return;
  }
  switch (info) {
    case XLOG_HEAP2_MULTI_INSERT:
      if (SnapBuildProcessChange(builder, xid, buf.origptr) && !ctx.fast_forward && !change_useless_for_repack(buf)) {
        DecodeMultiInsert(ctx, buf);
      }
      break;
    case XLOG_HEAP2_NEW_CID:
      if (!ctx.fast_forward) {
        let xlrec: xl_heap_new_cid = null;
        xlrec = xl_heap_new_cid.of(buf.record.record.main_data);
        SnapBuildProcessNewCid(builder, xid, buf.origptr, xlrec);
      }
      break;
    case XLOG_HEAP2_REWRITE:
      // Although these records only exist to serve the needs of logical
      // decoding, all the work happens as part of crash or archive
      // recovery, so we don't need to do anything here.
      break;
    // Everything else here is just low level physical stuff we're not
    // interested in.
    case XLOG_HEAP2_PRUNE_ON_ACCESS:
    case XLOG_HEAP2_PRUNE_VACUUM_SCAN:
    case XLOG_HEAP2_PRUNE_VACUUM_CLEANUP:
    case XLOG_HEAP2_LOCK_UPDATED:
      break;
    default:
      throw elog(21, $c, 461, 'heap2_decode')("unexpected RM_HEAP2_ID record type: %u", info);
  }
}

/** Handle rmgr HEAP_ID records for LogicalDecodingProcessRecord(). */
export function heap_decode(ctx: LogicalDecodingContext, buf: XLogRecordBuffer): void {
  const info: number = (buf.record.record.header.xl_info & XLOG_HEAP_OPMASK) & 0xff;
  const xid: TransactionId = buf.record.record.header.xl_xid;
  const builder: SnapBuild = ctx.snapshot_builder;
  ReorderBufferProcessXid(ctx.reorder, xid, buf.origptr);
  // If we don't have snapshot or we are just fast-forwarding, there is no
  // point in decoding data changes. However, it's crucial to build the base
  // snapshot during fast-forward mode (as is done in
  // SnapBuildProcessChange()) because we require the snapshot's xmin when
  // determining the candidate catalog_xmin for the replication slot. See
  // SnapBuildProcessRunningXacts().
  if ((SnapBuildCurrentState(builder) | 0) < SNAPBUILD_FULL_SNAPSHOT) {
    return;
  }
  switch (info) {
    case XLOG_HEAP_INSERT:
      if (SnapBuildProcessChange(builder, xid, buf.origptr) && !ctx.fast_forward && !change_useless_for_repack(buf)) {
        DecodeInsert(ctx, buf);
      }
      break;
    // Treat HOT update as normal updates. There is no useful
    // information in the fact that we could make it a HOT update
    // locally and the WAL layout is compatible.
    case XLOG_HEAP_HOT_UPDATE:
    case XLOG_HEAP_UPDATE:
      if (SnapBuildProcessChange(builder, xid, buf.origptr) && !ctx.fast_forward && !change_useless_for_repack(buf)) {
        DecodeUpdate(ctx, buf);
      }
      break;
    case XLOG_HEAP_DELETE:
      if (SnapBuildProcessChange(builder, xid, buf.origptr) && !ctx.fast_forward && !change_useless_for_repack(buf)) {
        DecodeDelete(ctx, buf);
      }
      break;
    case XLOG_HEAP_TRUNCATE:
      if (SnapBuildProcessChange(builder, xid, buf.origptr) && !ctx.fast_forward && !change_useless_for_repack(buf)) {
        DecodeTruncate(ctx, buf);
      }
      break;
    case XLOG_HEAP_INPLACE:
      // Inplace updates are only ever performed on catalog tuples and
      // can, per definition, not change tuple visibility.  Since we
      // also don't decode catalog tuples, we're not interested in the
      // record's contents.
      break;
    case XLOG_HEAP_CONFIRM:
      if (SnapBuildProcessChange(builder, xid, buf.origptr) && !ctx.fast_forward && !change_useless_for_repack(buf)) {
        DecodeSpecConfirm(ctx, buf);
      }
      break;
    case XLOG_HEAP_LOCK:
      // we don't care about row level locks for now
      break;
    default:
      throw elog(21, $c, 546, 'heap_decode')("unexpected RM_HEAP_ID record type: %u", info);
      break;
  }
}

/**
 * Ask output plugin whether we want to skip this PREPARE and send
 * this transaction as a regular commit later.
 */
export function FilterPrepare(ctx: LogicalDecodingContext, xid: TransactionId, gid: Ptr): boolean {
  // Skip if decoding of two-phase transactions at PREPARE time is not
  // enabled. In that case, all two-phase transactions are considered
  // filtered out and will be applied as regular transactions at COMMIT
  // PREPARED.
  if (!ctx.twophase) {
    return true;
  }
  // The filter_prepare callback is optional. When not supplied, all
  // prepared transactions should go through.
  if (ctx.callbacks.filter_prepare_cb === null) {
    return false;
  }
  return filter_prepare_cb_wrapper(ctx, xid, gid);
}

export function FilterByOrigin(ctx: LogicalDecodingContext, origin_id: ReplOriginId): boolean {
  if (ctx.callbacks.filter_by_origin_cb === null) {
    return false;
  }
  return filter_by_origin_cb_wrapper(ctx, origin_id);
}

/** Handle rmgr LOGICALMSG_ID records for LogicalDecodingProcessRecord(). */
export function logicalmsg_decode(ctx: LogicalDecodingContext, buf: XLogRecordBuffer): void {
  const builder: SnapBuild = ctx.snapshot_builder;
  const r: XLogReaderState = buf.record;
  const xid: TransactionId = r.record.header.xl_xid;
  const info: number = (r.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  const origin_id: ReplOriginId = r.record.record_origin;
  let snapshot: SnapshotData = null;
  let message: xl_logical_message = null;
  if (info !== XLOG_LOGICAL_MESSAGE) {
    throw elog(21, $c, 602, 'logicalmsg_decode')("unexpected RM_LOGICALMSG_ID record type: %u", info);
  }
  ReorderBufferProcessXid(ctx.reorder, r.record.header.xl_xid, buf.origptr);
  // If we don't have snapshot, there is no point in decoding messages
  if ((SnapBuildCurrentState(builder) | 0) < SNAPBUILD_FULL_SNAPSHOT) {
    return;
  }
  message = xl_logical_message.of(r.record.main_data);
  if (message.dbId !== ctx.slot.data.database || FilterByOrigin(ctx, origin_id)) {
    return;
  }
  if (message.transactional && !SnapBuildProcessChange(builder, xid, buf.origptr)) {
    return;
  } else if (!message.transactional && ((SnapBuildCurrentState(builder) | 0) !== SNAPBUILD_CONSISTENT || SnapBuildXactNeedsSkip(builder, buf.origptr))) {
    return;
  }
  // We also skip decoding in fast_forward mode. This check must be last
  // because we don't want to set the processing_required flag unless we
  // have a decodable message.
  if (ctx.fast_forward) {
    // We need to set processing_required flag to notify the message's
    // existence to the caller. Usually, the flag is set when either the
    // COMMIT or ABORT records are decoded, but this must be turned on
    // here because the non-transactional logical message is decoded
    // without waiting for these records.
    if (!message.transactional) {
      ctx.processing_required = true;
    }
    return;
  }
  // If this is a non-transactional change, get the snapshot we're expected
  // to use. We only get here when the snapshot is consistent, and the
  // change is not meant to be skipped.
  //
  // For transactional changes we don't need a snapshot, we'll use the
  // regular snapshot maintained by ReorderBuffer. We just leave it NULL.
  if (!message.transactional) {
    snapshot = SnapBuildGetOrBuildSnapshot(builder);
  }
  ReorderBufferQueueMessage(ctx.reorder, xid, snapshot, buf.endptr, message.transactional, message.message, message.message_size, message.message.$add(message.prefix_size));
  // first part of message is
  // prefix
}

/**
 * Consolidated commit record handling between the different form of commit
 * records.
 *
 * 'two_phase' indicates that caller wants to process the transaction in two
 * phases, first process prepare if not already done and then process
 * commit_prepared.
 */
export function DecodeCommit(ctx: LogicalDecodingContext, buf: XLogRecordBuffer, parsed: xl_xact_parsed_commit, xid: TransactionId, two_phase: boolean): void {
  let origin_lsn: XLogRecPtr = InvalidXLogRecPtr;
  let commit_time: TimestampTz = parsed.xact_time;
  const origin_id: ReplOriginId = buf.record.record.record_origin;
  let i: number = 0;
  if (parsed.xinfo & XACT_XINFO_HAS_ORIGIN) {
    origin_lsn = parsed.origin_lsn;
    commit_time = parsed.origin_timestamp;
  }
  SnapBuildCommitTxn(ctx.snapshot_builder, buf.origptr, xid, parsed.nsubxacts, parsed.subxacts, parsed.xinfo);
  // Check whether we are interested in this specific transaction, and tell
  // the reorderbuffer to forget the content of the (sub-)transactions
  // if not.
  //
  // We can't just use ReorderBufferAbort() here, because we need to execute
  // the transaction's invalidations.  This currently won't be needed if
  // we're just skipping over the transaction because currently we only do
  // so during startup, to get to the first transaction the client needs. As
  // we have reset the catalog caches before starting to read WAL, and we
  // haven't yet touched any catalogs, there can't be anything to invalidate.
  // But if we're "forgetting" this commit because it happened in another
  // database, the invalidations might be important, because they could be
  // for shared catalogs and we might have loaded data into the relevant
  // syscaches.
  // ---
  if (DecodeTXNNeedSkip(ctx, buf, parsed.dbId, origin_id)) {
    for (i = 0; i < parsed.nsubxacts; i++) {
      ReorderBufferForget(ctx.reorder, parsed.subxacts[i], buf.origptr);
    }
    ReorderBufferForget(ctx.reorder, xid, buf.origptr);
    return;
  }
  // tell the reorderbuffer about the surviving subtransactions
  for (i = 0; i < parsed.nsubxacts; i++) {
    ReorderBufferCommitChild(ctx.reorder, xid, parsed.subxacts[i], buf.origptr, buf.endptr);
  }
  // Send the final commit record if the transaction data is already
  // decoded, otherwise, process the entire transaction.
  if (two_phase) {
    ReorderBufferFinishPrepared(ctx.reorder, xid, buf.origptr, buf.endptr, SnapBuildGetTwoPhaseAt(ctx.snapshot_builder), commit_time, origin_id, origin_lsn, parsed.twophase_gid, true);
  } else {
    ReorderBufferCommit(ctx.reorder, xid, buf.origptr, buf.endptr, commit_time, origin_id, origin_lsn);
  }
  // Update the decoding stats at transaction prepare/commit/abort.
  // Additionally we send the stats when we spill or stream the changes to
  // avoid losing them in case the decoding is interrupted. It is not clear
  // that sending more or less frequently than this would be better.
  UpdateDecodingStats(ctx);
}

/**
 * Decode PREPARE record. Similar logic as in DecodeCommit.
 *
 * Note that we don't skip prepare even if have detected concurrent abort
 * because it is quite possible that we had already sent some changes before we
 * detect abort in which case we need to abort those changes in the subscriber.
 * To abort such changes, we do send the prepare and then the rollback prepared
 * which is what happened on the publisher-side as well. Now, we can invent a
 * new abort API wherein in such cases we send abort and skip sending prepared
 * and rollback prepared but then it is not that straightforward because we
 * might have streamed this transaction by that time in which case it is
 * handled when the rollback is encountered. It is not impossible to optimize
 * the concurrent abort case but it can introduce design complexity w.r.t
 * handling different cases so leaving it for now as it doesn't seem worth it.
 */
export function DecodePrepare(ctx: LogicalDecodingContext, buf: XLogRecordBuffer, parsed: xl_xact_parsed_commit): void {
  const builder: SnapBuild = ctx.snapshot_builder;
  const origin_lsn: XLogRecPtr = parsed.origin_lsn;
  let prepare_time: TimestampTz = parsed.xact_time;
  const origin_id: ReplOriginId = buf.record.record.record_origin;
  let i: number = 0;
  const xid: TransactionId = parsed.twophase_xid;
  if (parsed.origin_timestamp !== 0n) {
    prepare_time = parsed.origin_timestamp;
  }
  // Remember the prepare info for a txn so that it can be used later in
  // commit prepared if required. See ReorderBufferFinishPrepared.
  if (!ReorderBufferRememberPrepareInfo(ctx.reorder, xid, buf.origptr, buf.endptr, prepare_time, origin_id, origin_lsn)) {
    return;
  }
  // We can't start streaming unless a consistent state is reached.
  if ((SnapBuildCurrentState(builder) | 0) < SNAPBUILD_CONSISTENT) {
    ReorderBufferSkipPrepare(ctx.reorder, xid);
    return;
  }
  // Check whether we need to process this transaction. See
  // DecodeTXNNeedSkip for the reasons why we sometimes want to skip the
  // transaction.
  //
  // We can't call ReorderBufferForget as we did in DecodeCommit as the txn
  // hasn't yet been committed, removing this txn before a commit might
  // result in the computation of an incorrect restart_lsn. See
  // SnapBuildProcessRunningXacts. But we need to process cache
  // invalidations if there are any for the reasons mentioned in
  // DecodeCommit.
  if (DecodeTXNNeedSkip(ctx, buf, parsed.dbId, origin_id)) {
    ReorderBufferSkipPrepare(ctx.reorder, xid);
    ReorderBufferInvalidate(ctx.reorder, xid, buf.origptr);
    return;
  }
  // Tell the reorderbuffer about the surviving subtransactions.
  for (i = 0; i < parsed.nsubxacts; i++) {
    ReorderBufferCommitChild(ctx.reorder, xid, parsed.subxacts[i], buf.origptr, buf.endptr);
  }
  // replay actions of all transaction + subtransactions in order
  ReorderBufferPrepare(ctx.reorder, xid, parsed.twophase_gid);
  // Update the decoding stats at transaction prepare/commit/abort.
  // Additionally we send the stats when we spill or stream the changes to
  // avoid losing them in case the decoding is interrupted. It is not clear
  // that sending more or less frequently than this would be better.
  UpdateDecodingStats(ctx);
}

/**
 * Get the data from the various forms of abort records and pass it on to
 * snapbuild.c and reorderbuffer.c.
 *
 * 'two_phase' indicates to finish prepared transaction.
 */
export function DecodeAbort(ctx: LogicalDecodingContext, buf: XLogRecordBuffer, parsed: xl_xact_parsed_abort, xid: TransactionId, two_phase: boolean): void {
  let origin_lsn: XLogRecPtr = InvalidXLogRecPtr;
  let abort_time: TimestampTz = parsed.xact_time;
  const origin_id: ReplOriginId = buf.record.record.record_origin;
  let skip_xact: boolean = false;
  if (parsed.xinfo & XACT_XINFO_HAS_ORIGIN) {
    origin_lsn = parsed.origin_lsn;
    abort_time = parsed.origin_timestamp;
  }
  // Check whether we need to process this transaction. See
  // DecodeTXNNeedSkip for the reasons why we sometimes want to skip the
  // transaction.
  skip_xact = DecodeTXNNeedSkip(ctx, buf, parsed.dbId, origin_id);
  // Send the final rollback record for a prepared transaction unless we
  // need to skip it. For non-two-phase xacts, simply forget the xact.
  if (two_phase && !skip_xact) {
    ReorderBufferFinishPrepared(ctx.reorder, xid, buf.origptr, buf.endptr, InvalidXLogRecPtr, abort_time, origin_id, origin_lsn, parsed.twophase_gid, false);
  } else {
    // Remove tuplecid changes queued by the aborted subtransactions from
    // the toplevel's list.
    ReorderBufferCleanupAbortedTupleCids(ctx.reorder, xid, parsed.nsubxacts, parsed.subxacts);
    for (let i: number = 0; i < parsed.nsubxacts; i++) {
      ReorderBufferAbort(ctx.reorder, parsed.subxacts[i], buf.record.EndRecPtr, abort_time);
    }
    ReorderBufferAbort(ctx.reorder, xid, buf.record.EndRecPtr, abort_time);
  }
  // update the decoding stats
  UpdateDecodingStats(ctx);
}

/**
 * Parse XLOG_HEAP_INSERT (not MULTI_INSERT!) records into tuplebufs.
 *
 * Inserts can contain the new tuple.
 */
export function DecodeInsert(ctx: LogicalDecodingContext, buf: XLogRecordBuffer): void {
  const datalen = [0];
  let tupledata: Ptr = null;
  let tuplelen: number = 0;
  const r: XLogReaderState = buf.record;
  let xlrec: xl_heap_insert = null;
  let change: ReorderBufferChange = null;
  xlrec = xl_heap_insert.of(r.record.main_data);
  // Ignore insert records without new tuples (this does happen when
  // raw_heap_insert marks the TOAST record as HEAP_INSERT_NO_LOGICAL).
  if ((xlrec.flags & XLH_INSERT_CONTAINS_NEW_TUPLE) === 0) {
    return;
  }
  const target_locator = RelFileLocator.alloc();
  // only interested in our database
  XLogRecGetBlockTag(r, 0, target_locator, null, null);
  if (target_locator.dbOid !== ctx.slot.data.database) {
    return;
  }
  // output plugin doesn't look for this origin, no need to queue
  if (FilterByOrigin(ctx, r.record.record_origin)) {
    return;
  }
  change = ReorderBufferAllocChange(ctx.reorder);
  if ((xlrec.flags & XLH_INSERT_IS_SPECULATIVE) === 0) {
    change.action = REORDER_BUFFER_CHANGE_INSERT;
  } else {
    change.action = REORDER_BUFFER_CHANGE_INTERNAL_SPEC_INSERT;
  }
  change.origin_id = r.record.record_origin;
  memcpy(change.data.tp.rlocator, target_locator, RelFileLocator.$size);
  tupledata = XLogRecGetBlockData(r, 0, datalen);
  tuplelen = datalen[0] - SizeOfHeapHeader;
  change.data.tp.newtuple = ReorderBufferAllocTupleBuf(ctx.reorder, tuplelen);
  DecodeXLogTuple(tupledata, datalen[0], change.data.tp.newtuple);
  change.data.tp.clear_toast_afterwards = true;
  ReorderBufferQueueChange(ctx.reorder, r.record.header.xl_xid, buf.origptr, change, (xlrec.flags & XLH_INSERT_ON_TOAST_RELATION) !== 0);
}

/**
 * Parse XLOG_HEAP_UPDATE and XLOG_HEAP_HOT_UPDATE, which have the same layout
 * in the record, from wal into proper tuplebufs.
 *
 * Updates can possibly contain a new tuple and the old primary key.
 */
export function DecodeUpdate(ctx: LogicalDecodingContext, buf: XLogRecordBuffer): void {
  const r: XLogReaderState = buf.record;
  let xlrec: xl_heap_update = null;
  let change: ReorderBufferChange = null;
  let data: Ptr = null;
  xlrec = xl_heap_update.of(r.record.main_data);
  // Ignore update records without a new tuple. This happens when the update
  // is done on a catalog relation, or when the caller of heap_update()
  // asked for the change not to be decoded, as REPACK (CONCURRENTLY) does
  // for the transient heap.
  if ((xlrec.flags & XLH_UPDATE_CONTAINS_NEW_TUPLE) === 0) {
    return;
  }
  const target_locator = RelFileLocator.alloc();
  // only interested in our database
  XLogRecGetBlockTag(r, 0, target_locator, null, null);
  if (target_locator.dbOid !== ctx.slot.data.database) {
    return;
  }
  // output plugin doesn't look for this origin, no need to queue
  if (FilterByOrigin(ctx, r.record.record_origin)) {
    return;
  }
  change = ReorderBufferAllocChange(ctx.reorder);
  change.action = REORDER_BUFFER_CHANGE_UPDATE;
  change.origin_id = r.record.record_origin;
  memcpy(change.data.tp.rlocator, target_locator, RelFileLocator.$size);
  if (xlrec.flags & XLH_UPDATE_CONTAINS_NEW_TUPLE) {
    const datalen = [0];
    let tuplelen: number = 0;
    data = XLogRecGetBlockData(r, 0, datalen);
    tuplelen = datalen[0] - SizeOfHeapHeader;
    change.data.tp.newtuple = ReorderBufferAllocTupleBuf(ctx.reorder, tuplelen);
    DecodeXLogTuple(data, datalen[0], change.data.tp.newtuple);
  }
  if (xlrec.flags & XLH_UPDATE_CONTAINS_OLD) {
    let datalen: number = 0;
    let tuplelen: number = 0;
    // caution, remaining data in record is not aligned
    data = r.record.main_data.$add(SizeOfHeapUpdate);
    datalen = r.record.main_data_len - SizeOfHeapUpdate;
    tuplelen = datalen - SizeOfHeapHeader;
    change.data.tp.oldtuple = ReorderBufferAllocTupleBuf(ctx.reorder, tuplelen);
    DecodeXLogTuple(data, datalen, change.data.tp.oldtuple);
  }
  change.data.tp.clear_toast_afterwards = true;
  ReorderBufferQueueChange(ctx.reorder, r.record.header.xl_xid, buf.origptr, change, false);
}

/**
 * Parse XLOG_HEAP_DELETE from wal into proper tuplebufs.
 *
 * Deletes can possibly contain the old primary key.
 */
export function DecodeDelete(ctx: LogicalDecodingContext, buf: XLogRecordBuffer): void {
  const r: XLogReaderState = buf.record;
  let xlrec: xl_heap_delete = null;
  let change: ReorderBufferChange = null;
  xlrec = xl_heap_delete.of(r.record.main_data);
  // Skip changes that were marked as ignorable at origin.
  //
  // (This is used for changes that affect relations not visible to other
  // transactions, such as the transient table during concurrent repack.)
  if (xlrec.flags & XLH_DELETE_NO_LOGICAL) {
    return;
  }
  const target_locator = RelFileLocator.alloc();
  // only interested in our database
  XLogRecGetBlockTag(r, 0, target_locator, null, null);
  if (target_locator.dbOid !== ctx.slot.data.database) {
    return;
  }
  // output plugin doesn't look for this origin, no need to queue
  if (FilterByOrigin(ctx, r.record.record_origin)) {
    return;
  }
  change = ReorderBufferAllocChange(ctx.reorder);
  if (xlrec.flags & XLH_DELETE_IS_SUPER) {
    change.action = REORDER_BUFFER_CHANGE_INTERNAL_SPEC_ABORT;
  } else {
    change.action = REORDER_BUFFER_CHANGE_DELETE;
  }
  change.origin_id = r.record.record_origin;
  memcpy(change.data.tp.rlocator, target_locator, RelFileLocator.$size);
  // old primary key stored
  if (xlrec.flags & XLH_DELETE_CONTAINS_OLD) {
    const datalen: number = r.record.main_data_len - SizeOfHeapDelete;
    const tuplelen: number = datalen - SizeOfHeapHeader;
    change.data.tp.oldtuple = ReorderBufferAllocTupleBuf(ctx.reorder, tuplelen);
    DecodeXLogTuple(xlrec.$add(SizeOfHeapDelete), datalen, change.data.tp.oldtuple);
  }
  change.data.tp.clear_toast_afterwards = true;
  ReorderBufferQueueChange(ctx.reorder, r.record.header.xl_xid, buf.origptr, change, false);
}

/** Parse XLOG_HEAP_TRUNCATE from wal */
export function DecodeTruncate(ctx: LogicalDecodingContext, buf: XLogRecordBuffer): void {
  const r: XLogReaderState = buf.record;
  let xlrec: xl_heap_truncate = null;
  let change: ReorderBufferChange = null;
  xlrec = xl_heap_truncate.of(r.record.main_data);
  // only interested in our database
  if (xlrec.dbId !== ctx.slot.data.database) {
    return;
  }
  // output plugin doesn't look for this origin, no need to queue
  if (FilterByOrigin(ctx, r.record.record_origin)) {
    return;
  }
  change = ReorderBufferAllocChange(ctx.reorder);
  change.action = REORDER_BUFFER_CHANGE_TRUNCATE;
  change.origin_id = r.record.record_origin;
  if (xlrec.flags & XLH_TRUNCATE_CASCADE) {
    change.data.truncate.cascade = true;
  }
  if (xlrec.flags & XLH_TRUNCATE_RESTART_SEQS) {
    change.data.truncate.restart_seqs = true;
  }
  change.data.truncate.nrelids = xlrec.nrelids;
  change.data.truncate.relids = ReorderBufferAllocRelids(ctx.reorder, xlrec.nrelids | 0);
  copyNumbers(change.data.truncate.relids, 0, xlrec.relids, 0, "u32", xlrec.nrelids * 4);
  ReorderBufferQueueChange(ctx.reorder, r.record.header.xl_xid, buf.origptr, change, false);
}

/**
 * Decode XLOG_HEAP2_MULTI_INSERT record into multiple tuplebufs.
 *
 * Currently MULTI_INSERT will always contain the full tuples.
 */
export function DecodeMultiInsert(ctx: LogicalDecodingContext, buf: XLogRecordBuffer): void {
  let $tmp: Ptr;
  const r: XLogReaderState = buf.record;
  let xlrec: xl_heap_multi_insert = null;
  let i: number = 0;
  let data$: Mem = null, data = 0;
  let tupledata: Ptr = null;
  const tuplelen = [0];
  xlrec = xl_heap_multi_insert.of(r.record.main_data);
  // Ignore insert records without new tuples.  This happens when a
  // multi_insert is done on a catalog or on a non-persistent relation.
  if ((xlrec.flags & XLH_INSERT_CONTAINS_NEW_TUPLE) === 0) {
    return;
  }
  const rlocator = RelFileLocator.alloc();
  // only interested in our database
  XLogRecGetBlockTag(r, 0, rlocator, null, null);
  if (rlocator.dbOid !== ctx.slot.data.database) {
    return;
  }
  // output plugin doesn't look for this origin, no need to queue
  if (FilterByOrigin(ctx, r.record.record_origin)) {
    return;
  }
  // We know that this multi_insert isn't for a catalog, so the block should
  // always have data even if a full-page write of it is taken.
  tupledata = XLogRecGetBlockData(r, 0, tuplelen);
  data$ = memOf(tupledata), data = offOf(tupledata);
  for (i = 0; i < xlrec.ntuples; i++) {
    let change: ReorderBufferChange = null;
    let xlhdr: xl_multi_insert_tuple = null;
    let datalen: number = 0;
    let tuple: HeapTupleData = null;
    let header: HeapTupleHeaderData = null;
    change = ReorderBufferAllocChange(ctx.reorder);
    change.action = REORDER_BUFFER_CHANGE_INSERT;
    change.origin_id = r.record.record_origin;
    memcpy(change.data.tp.rlocator, rlocator, RelFileLocator.$size);
    xlhdr = xl_multi_insert_tuple.of(alignPtr(ptrTo(data$, data), 2));
    data$ = memOf($tmp = xlhdr.$add(SizeOfMultiInsertTuple)), data = offOf($tmp);
    datalen = xlhdr.datalen;
    change.data.tp.newtuple = ReorderBufferAllocTupleBuf(ctx.reorder, datalen);
    tuple = change.data.tp.newtuple;
    header = tuple.t_data;
    // not a disk based tuple
    ItemPointerSetInvalid(tuple.t_self);
    // We can only figure this out after reassembling the transactions.
    tuple.t_tableOid = InvalidOid;
    tuple.t_len = datalen + SizeofHeapTupleHeader >>> 0;
    memset(header, 0, SizeofHeapTupleHeader);
    memcpy(tuple.t_data.$add(SizeofHeapTupleHeader), ptrTo(data$, data), datalen);
    header.t_infomask = xlhdr.t_infomask;
    header.t_infomask2 = xlhdr.t_infomask2;
    header.t_hoff = xlhdr.t_hoff;
    // Reset toast reassembly state only after the last row in the last
    // xl_multi_insert_tuple record emitted by one heap_multi_insert()
    // call.
    if ((xlrec.flags & XLH_INSERT_LAST_IN_MULTI) !== 0 && i + 1 === xlrec.ntuples) {
      change.data.tp.clear_toast_afterwards = true;
    } else {
      change.data.tp.clear_toast_afterwards = false;
    }
    ReorderBufferQueueChange(ctx.reorder, r.record.header.xl_xid, buf.origptr, change, false);
    // move to the next xl_multi_insert_tuple entry
    data += datalen;
  }
}

/**
 * Parse XLOG_HEAP_CONFIRM from wal into a confirmation change.
 *
 * This is pretty trivial, all the state essentially already setup by the
 * speculative insertion.
 */
export function DecodeSpecConfirm(ctx: LogicalDecodingContext, buf: XLogRecordBuffer): void {
  const r: XLogReaderState = buf.record;
  let change: ReorderBufferChange = null;
  const target_locator = RelFileLocator.alloc();
  // only interested in our database
  XLogRecGetBlockTag(r, 0, target_locator, null, null);
  if (target_locator.dbOid !== ctx.slot.data.database) {
    return;
  }
  // output plugin doesn't look for this origin, no need to queue
  if (FilterByOrigin(ctx, r.record.record_origin)) {
    return;
  }
  change = ReorderBufferAllocChange(ctx.reorder);
  change.action = REORDER_BUFFER_CHANGE_INTERNAL_SPEC_CONFIRM;
  change.origin_id = r.record.record_origin;
  memcpy(change.data.tp.rlocator, target_locator, RelFileLocator.$size);
  change.data.tp.clear_toast_afterwards = true;
  ReorderBufferQueueChange(ctx.reorder, r.record.header.xl_xid, buf.origptr, change, false);
}

/**
 * Read a HeapTuple as WAL logged by heap_insert, heap_update and heap_delete
 * (but not by heap_multi_insert) into a tuplebuf.
 *
 * The size 'len' and the pointer 'data' in the record need to be
 * computed outside as they are record specific.
 */
export function DecodeXLogTuple(data: Ptr, len: number, tuple: HeapTupleData): void {
  const datalen: number = len - SizeOfHeapHeader | 0;
  let header: HeapTupleHeaderData = null;
  tuple.t_len = datalen + SizeofHeapTupleHeader >>> 0;
  header = tuple.t_data;
  // not a disk based tuple
  ItemPointerSetInvalid(tuple.t_self);
  // we can only figure this out after reassembling the transactions
  tuple.t_tableOid = InvalidOid;
  const xlhdr = xl_heap_header.alloc();
  // data is not stored aligned, copy to aligned storage
  memcpy(xlhdr, data, SizeOfHeapHeader);
  memset(header, 0, SizeofHeapTupleHeader);
  memcpy(tuple.t_data.$add(SizeofHeapTupleHeader), data.$add(SizeOfHeapHeader), datalen);
  header.t_infomask = xlhdr.t_infomask;
  header.t_infomask2 = xlhdr.t_infomask2;
  header.t_hoff = xlhdr.t_hoff;
}

/**
 * Check whether we are interested in this specific transaction.
 *
 * There can be several reasons we might not be interested in this
 * transaction:
 * 1) We might not be interested in decoding transactions up to this
 *   LSN. This can happen because we previously decoded it and now just
 *   are restarting or if we haven't assembled a consistent snapshot yet.
 * 2) The transaction happened in another database.
 * 3) The output plugin is not interested in the origin.
 * 4) We are doing fast-forwarding
 */
export function DecodeTXNNeedSkip(ctx: LogicalDecodingContext, buf: XLogRecordBuffer, txn_dbid: Oid, origin_id: ReplOriginId): boolean {
  if (SnapBuildXactNeedsSkip(ctx.snapshot_builder, buf.origptr) || txn_dbid !== InvalidOid && txn_dbid !== ctx.slot.data.database || FilterByOrigin(ctx, origin_id)) {
    return true;
  }
  // We also skip decoding in fast_forward mode. In passing set the
  // processing_required flag to indicate that if it were not for
  // fast_forward mode, processing would have been required.
  if (ctx.fast_forward) {
    ctx.processing_required = true;
    return true;
  }
  return false;
}

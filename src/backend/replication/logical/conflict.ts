// conflict.c
//    Support routines for logging conflicts.
//
// Copyright (c) 2024-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/replication/logical/conflict.c
//
// This file contains the code for logging conflicts on the subscriber during
// logical replication.
import { BuildIndexValueDescription } from '../../access/index/genam.ts';
import { index_close, index_open } from '../../access/index/indexam.ts';
import { table_slot_create } from '../../access/table/tableam.ts';
import { TransactionIdGetCommitTsData, track_commit_timestamp } from '../../access/transam/commit_ts.ts';
import { BuildIndexInfo, FormIndexDatum } from '../../catalog/index.ts';
import { ExecBuildSlotValueDescription } from '../../executor/execMain.ts';
import { TTSOpsVirtual } from '../../executor/execTuples.ts';
import { ExecGetInsertedCols, ExecGetUpdatedCols, MakePerTupleExprContext } from '../../executor/execUtils.ts';
import { bms_union } from '../../nodes/bitmapset.ts';
import { lappend_oid, list_make1_impl, list_make2_impl, list_make3_impl } from '../../nodes/list.ts';
import { replorigin_by_oid } from './origin.ts';
import { GetRelationIdentityOrPK } from './relation.ts';
import { MySubscription } from './worker.ts';
import { pgstat_report_subscription_conflict } from '../../utils/activity/pgstat_subscription.ts';
import { timestamptz_to_str } from '../../utils/adt/timestamp.ts';
import { get_namespace_name, get_rel_name } from '../../utils/cache/lsyscache.ts';
import { errcode, errdetail_internal, errmsg } from '../../utils/error/elog.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo, resetStringInfo } from '../../../common/stringinfo.ts';
import { MinTransactionIdAttributeNumber } from '../../../include/access/sysattr.ts';
import { ExecCopySlot, slot_getsysattr } from '../../../include/executor/tuptable.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { T_List } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_make_ptr_cell } from '../../../include/nodes/pg_list.inline.ts';
import { CT_DELETE_MISSING, CT_DELETE_ORIGIN_DIFFERS, CT_INSERT_EXISTS, CT_MULTIPLE_UNIQUE_CONFLICTS, CT_UPDATE_DELETED, CT_UPDATE_EXISTS, CT_UPDATE_MISSING, CT_UPDATE_ORIGIN_DIFFERS } from '../../../include/replication/conflict.ts';
import { InvalidReplOriginId } from '../../../include/replication/origin.ts';
import { NoLock } from '../../../include/storage/lockdefs.ts';
import { ERRCODE_T_R_SERIALIZATION_FAILURE, ERRCODE_UNIQUE_VIOLATION } from '../../../include/utils/errcodes.ts';
import { $, Arr, Datum, Ptr, intPtr, newArray } from '../../../runtime/c.ts';
import { DatumGetTransactionId } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { ReplOriginId } from '../../../include/access/xlogdefs.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { EState, ResultRelInfo } from '../../../include/nodes/execnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ConflictTupleInfo, ConflictType } from '../../../include/replication/conflict.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'conflict.c';
export const ConflictTypeNames: Arr<Ptr> = [$("insert_exists"), $("update_origin_differs"), $("update_exists"), $("update_deleted"), $("update_missing"), $("delete_origin_differs"), $("delete_missing"), $("multiple_unique_conflicts")];

/**
 * Get the xmin and commit timestamp data (origin and timestamp) associated
 * with the provided local row.
 *
 * Return true if the commit timestamp data was found, false otherwise.
 */
export function GetTupleTransactionInfo(localslot: TupleTableSlot, xmin: Arr<TransactionId>, localorigin: Arr<ReplOriginId>, localts: Arr<TimestampTz>): boolean {
  let xminDatum: Datum = 0;
  const isnull = [false];
  xminDatum = slot_getsysattr(localslot, MinTransactionIdAttributeNumber, isnull);
  xmin[0] = DatumGetTransactionId(xminDatum);
  // The commit timestamp data is not available if track_commit_timestamp is
  // disabled.
  if (!track_commit_timestamp) {
    localorigin[0] = InvalidReplOriginId;
    localts[0] = 0n;
    return false;
  }
  return TransactionIdGetCommitTsData(xmin[0], localts, localorigin);
}

/**
 * This function is used to report a conflict while applying replication
 * changes.
 *
 * 'searchslot' should contain the tuple used to search the local row to be
 * updated or deleted.
 *
 * 'remoteslot' should contain the remote new tuple, if any.
 *
 * conflicttuples is a list of local rows that caused the conflict and the
 * conflict related information. See ConflictTupleInfo.
 *
 * The caller must ensure that all the indexes passed in ConflictTupleInfo are
 * locked so that we can fetch and display the conflicting key values.
 */
export function ReportApplyConflict(estate: EState, relinfo: ResultRelInfo, elevel: number, type: ConflictType, searchslot: TupleTableSlot, remoteslot: TupleTableSlot, conflicttuples: List): void {
  const localrel: RelationData = relinfo.ri_RelationDesc;
  const err_detail = new StringInfoData();
  initStringInfo(err_detail);
  // Form errdetail message by combining conflicting tuples information.
  {
    let conflicttuple: ConflictTupleInfo = null;
    let conflicttuple__outerloop: ConflictTupleInfo = intPtr(1);
    for (; conflicttuple__outerloop; conflicttuple__outerloop = null) {
      for (let conflicttuple__state = { l: conflicttuples, i: 0 } as ForEachState; conflicttuple__state.l !== null && conflicttuple__state.i < conflicttuple__state.l.length && (conflicttuple = ListCell.at(conflicttuple__state.l.elements, conflicttuple__state.i).ptr_value, true); conflicttuple__state.i++) {
        errdetail_apply_conflict(estate, relinfo, type, searchslot, conflicttuple.slot, remoteslot, conflicttuple.indexoid, conflicttuple.xmin, conflicttuple.origin, conflicttuple.ts, err_detail);
      }
    }
  }
  pgstat_report_subscription_conflict(MySubscription.oid, type);
  ereport(elevel, $c, 126, 'ReportApplyConflict')?.(errcode_apply_conflict(type), errmsg("conflict detected on relation \"%s.%s\": conflict=%s", get_namespace_name(localrel.rd_rel.relnamespace), localrel.rd_rel.relname.data, ConflictTypeNames[type]), errdetail_internal("%s", err_detail.data));
}

/**
 * Find all unique indexes to check for a conflict and store them into
 * ResultRelInfo.
 */
export function InitConflictIndexes(relInfo: ResultRelInfo): void {
  let uniqueIndexes: List = null;
  for (let i: number = 0; i < relInfo.ri_NumIndices; i++) {
    const indexRelation: RelationData = relInfo.ri_IndexRelationDescs[i];
    if (indexRelation === null) {
      continue;
    }
    // Detect conflict only for unique indexes
    if (!relInfo.ri_IndexRelationInfo[i].ii_Unique) {
      continue;
    }
    // Don't support conflict detection for deferrable index
    if (!indexRelation.rd_index.indimmediate) {
      continue;
    }
    uniqueIndexes = lappend_oid(uniqueIndexes, indexRelation.rd_id);
  }
  relInfo.ri_onConflictArbiterIndexes = uniqueIndexes;
}

/** Add SQLSTATE error code to the current conflict report. */
export function errcode_apply_conflict(type: ConflictType): number {
  switch (type) {
    case CT_INSERT_EXISTS:
    case CT_UPDATE_EXISTS:
    case CT_MULTIPLE_UNIQUE_CONFLICTS:
      return errcode(ERRCODE_UNIQUE_VIOLATION);
    case CT_UPDATE_ORIGIN_DIFFERS:
    case CT_UPDATE_MISSING:
    case CT_DELETE_ORIGIN_DIFFERS:
    case CT_UPDATE_DELETED:
    case CT_DELETE_MISSING:
      return errcode(ERRCODE_T_R_SERIALIZATION_FAILURE);
  }
  return 0; // silence compiler warning
}

/**
 * Helper function to build the additional details for conflicting key,
 * local row, remote row, and replica identity columns.
 */
export function append_tuple_value_detail(buf: StringInfoData, tuple_values: List): void {
  let first: boolean = true;
  {
    let tuple_value: Ptr = null;
    let tuple_value__outerloop: Ptr = intPtr(1);
    for (; tuple_value__outerloop; tuple_value__outerloop = null) {
      for (let tuple_value__state = { l: tuple_values, i: 0 } as ForEachState; tuple_value__state.l !== null && tuple_value__state.i < tuple_value__state.l.length && (tuple_value = ListCell.at(tuple_value__state.l.elements, tuple_value__state.i).ptr_value, true); tuple_value__state.i++) {
        // Skip if the value is NULL. This means the current user does not
        // have enough permissions to see all columns in the table. See
        // get_tuple_desc().
        if (tuple_value === null) {
          continue;
        }
        // standard SQL punctuation, not translated
        if (!first) {
          appendStringInfoString(buf, $(", "));
        }
        appendStringInfoString(buf, tuple_value);
        first = false;
      }
    }
  }
}

/**
 * Add an errdetail() line showing conflict detail.
 *
 * The DETAIL line comprises of two parts:
 * 1. Explanation of the conflict type, including the origin and commit
 *    timestamp of the local row.
 * 2. Display of conflicting key, local row, remote new row, and replica
 *    identity columns, if any. The remote old row is excluded as its
 *    information is covered in the replica identity columns.
 */
export function errdetail_apply_conflict(estate: EState, relinfo: ResultRelInfo, type: ConflictType, searchslot: TupleTableSlot, localslot: TupleTableSlot, remoteslot: TupleTableSlot, indexoid: Oid, localxmin: TransactionId, localorigin: ReplOriginId, localts: TimestampTz, err_msg: StringInfoData): void {
  const origin_name = [null] as Arr<Ptr>;
  const key_desc = [null] as Arr<Ptr>;
  const local_desc = [null] as Arr<Ptr>;
  const remote_desc = [null] as Arr<Ptr>;
  const search_desc = [null] as Arr<Ptr>;
  // Get key, replica identity, remote, and local value data
  get_tuple_desc(estate, relinfo, type, key_desc, localslot, local_desc, remoteslot, remote_desc, searchslot, search_desc, indexoid);
  const err_detail = new StringInfoData();
  initStringInfo(err_detail);
  const tuple_buf = new StringInfoData();
  initStringInfo(tuple_buf);
  // Construct a detailed message describing the type of conflict
  switch (type) {
    case CT_INSERT_EXISTS:
    case CT_UPDATE_EXISTS:
    case CT_MULTIPLE_UNIQUE_CONFLICTS:
      if (err_msg.len === 0) {
        append_tuple_value_detail(tuple_buf, list_make2_impl(T_List, list_make_ptr_cell(remote_desc[0]), list_make_ptr_cell(search_desc[0])));
        if (tuple_buf.len) {
          appendStringInfo(err_detail, "Could not apply remote change: %s.\n", tuple_buf.data);
        } else {
          appendStringInfo(err_detail, "Could not apply remote change.\n");
        }
        resetStringInfo(tuple_buf);
      }
      append_tuple_value_detail(tuple_buf, list_make2_impl(T_List, list_make_ptr_cell(key_desc[0]), list_make_ptr_cell(local_desc[0])));
      if (localts) {
        if (localorigin === InvalidReplOriginId) {
          if (tuple_buf.len) {
            appendStringInfo(err_detail, "Key already exists in unique index \"%s\", modified locally in transaction %u at %s: %s.", get_rel_name(indexoid), localxmin, timestamptz_to_str(localts), tuple_buf.data);
          } else {
            appendStringInfo(err_detail, "Key already exists in unique index \"%s\", modified locally in transaction %u at %s.", get_rel_name(indexoid), localxmin, timestamptz_to_str(localts));
          }
        } else if (replorigin_by_oid(localorigin, true, origin_name)) {
          if (tuple_buf.len) {
            appendStringInfo(err_detail, "Key already exists in unique index \"%s\", modified by origin \"%s\" in transaction %u at %s: %s.", get_rel_name(indexoid), origin_name[0], localxmin, timestamptz_to_str(localts), tuple_buf.data);
          } else {
            appendStringInfo(err_detail, "Key already exists in unique index \"%s\", modified by origin \"%s\" in transaction %u at %s.", get_rel_name(indexoid), origin_name[0], localxmin, timestamptz_to_str(localts));
          }
        } else {
          // The origin that modified this row has been removed. This
          // can happen if the origin was created by a different apply
          // worker and its associated subscription and origin were
          // dropped after updating the row, or if the origin was
          // manually dropped by the user.
          if (tuple_buf.len) {
            appendStringInfo(err_detail, "Key already exists in unique index \"%s\", modified by a non-existent origin in transaction %u at %s: %s.", get_rel_name(indexoid), localxmin, timestamptz_to_str(localts), tuple_buf.data);
          } else {
            appendStringInfo(err_detail, "Key already exists in unique index \"%s\", modified by a non-existent origin in transaction %u at %s.", get_rel_name(indexoid), localxmin, timestamptz_to_str(localts));
          }
        }
      } else {
        if (tuple_buf.len) {
          appendStringInfo(err_detail, "Key already exists in unique index \"%s\", modified in transaction %u: %s.", get_rel_name(indexoid), localxmin, tuple_buf.data);
        } else {
          appendStringInfo(err_detail, "Key already exists in unique index \"%s\", modified in transaction %u.", get_rel_name(indexoid), localxmin);
        }
      }
      break;
    case CT_UPDATE_ORIGIN_DIFFERS:
      append_tuple_value_detail(tuple_buf, list_make3_impl(T_List, list_make_ptr_cell(local_desc[0]), list_make_ptr_cell(remote_desc[0]), list_make_ptr_cell(search_desc[0])));
      if (localorigin === InvalidReplOriginId) {
        if (tuple_buf.len) {
          appendStringInfo(err_detail, "Updating the row that was modified locally in transaction %u at %s: %s.", localxmin, timestamptz_to_str(localts), tuple_buf.data);
        } else {
          appendStringInfo(err_detail, "Updating the row that was modified locally in transaction %u at %s.", localxmin, timestamptz_to_str(localts));
        }
      } else if (replorigin_by_oid(localorigin, true, origin_name)) {
        if (tuple_buf.len) {
          appendStringInfo(err_detail, "Updating the row that was modified by a different origin \"%s\" in transaction %u at %s: %s.", origin_name[0], localxmin, timestamptz_to_str(localts), tuple_buf.data);
        } else {
          appendStringInfo(err_detail, "Updating the row that was modified by a different origin \"%s\" in transaction %u at %s.", origin_name[0], localxmin, timestamptz_to_str(localts));
        }
      } else {
        // The origin that modified this row has been removed.
        if (tuple_buf.len) {
          appendStringInfo(err_detail, "Updating the row that was modified by a non-existent origin in transaction %u at %s: %s.", localxmin, timestamptz_to_str(localts), tuple_buf.data);
        } else {
          appendStringInfo(err_detail, "Updating the row that was modified by a non-existent origin in transaction %u at %s.", localxmin, timestamptz_to_str(localts));
        }
      }
      break;
    case CT_UPDATE_DELETED:
      append_tuple_value_detail(tuple_buf, list_make2_impl(T_List, list_make_ptr_cell(remote_desc[0]), list_make_ptr_cell(search_desc[0])));
      if (tuple_buf.len) {
        appendStringInfo(err_detail, "Could not find the row to be updated: %s.\n", tuple_buf.data);
      } else {
        appendStringInfo(err_detail, "Could not find the row to be updated.\n");
      }
      if (localts) {
        if (localorigin === InvalidReplOriginId) {
          appendStringInfo(err_detail, "The row to be updated was deleted locally in transaction %u at %s.", localxmin, timestamptz_to_str(localts));
        } else if (replorigin_by_oid(localorigin, true, origin_name)) {
          appendStringInfo(err_detail, "The row to be updated was deleted by a different origin \"%s\" in transaction %u at %s.", origin_name[0], localxmin, timestamptz_to_str(localts));
        } else {
          // The origin that modified this row has been removed.
          appendStringInfo(err_detail, "The row to be updated was deleted by a non-existent origin in transaction %u at %s.", localxmin, timestamptz_to_str(localts));
        }
      } else {
        appendStringInfoString(err_detail, $("The row to be updated was deleted."));
      }
      break;
    case CT_UPDATE_MISSING:
      append_tuple_value_detail(tuple_buf, list_make2_impl(T_List, list_make_ptr_cell(remote_desc[0]), list_make_ptr_cell(search_desc[0])));
      if (tuple_buf.len) {
        appendStringInfo(err_detail, "Could not find the row to be updated: %s.", tuple_buf.data);
      } else {
        appendStringInfo(err_detail, "Could not find the row to be updated.");
      }
      break;
    case CT_DELETE_ORIGIN_DIFFERS:
      append_tuple_value_detail(tuple_buf, list_make3_impl(T_List, list_make_ptr_cell(local_desc[0]), list_make_ptr_cell(remote_desc[0]), list_make_ptr_cell(search_desc[0])));
      if (localorigin === InvalidReplOriginId) {
        if (tuple_buf.len) {
          appendStringInfo(err_detail, "Deleting the row that was modified locally in transaction %u at %s: %s.", localxmin, timestamptz_to_str(localts), tuple_buf.data);
        } else {
          appendStringInfo(err_detail, "Deleting the row that was modified locally in transaction %u at %s.", localxmin, timestamptz_to_str(localts));
        }
      } else if (replorigin_by_oid(localorigin, true, origin_name)) {
        if (tuple_buf.len) {
          appendStringInfo(err_detail, "Deleting the row that was modified by a different origin \"%s\" in transaction %u at %s: %s.", origin_name[0], localxmin, timestamptz_to_str(localts), tuple_buf.data);
        } else {
          appendStringInfo(err_detail, "Deleting the row that was modified by a different origin \"%s\" in transaction %u at %s.", origin_name[0], localxmin, timestamptz_to_str(localts));
        }
      } else {
        // The origin that modified this row has been removed.
        if (tuple_buf.len) {
          appendStringInfo(err_detail, "Deleting the row that was modified by a non-existent origin in transaction %u at %s: %s.", localxmin, timestamptz_to_str(localts), tuple_buf.data);
        } else {
          appendStringInfo(err_detail, "Deleting the row that was modified by a non-existent origin in transaction %u at %s.", localxmin, timestamptz_to_str(localts));
        }
      }
      break;
    case CT_DELETE_MISSING:
      append_tuple_value_detail(tuple_buf, list_make1_impl(T_List, list_make_ptr_cell(search_desc[0])));
      if (tuple_buf.len) {
        appendStringInfo(err_detail, "Could not find the row to be deleted: %s.", tuple_buf.data);
      } else {
        appendStringInfo(err_detail, "Could not find the row to be deleted.");
      }
      break;
  }
  // Insert a blank line to visually separate the new detail line from the
  // existing ones.
  if (err_msg.len > 0) {
    appendStringInfoChar(err_msg, 10 /* \xa */);
  }
  appendStringInfoString(err_msg, err_detail.data);
}

/**
 * Extract conflicting key, local row, remote row, and replica identity
 * columns. Results are set at xxx_desc.
 *
 * If the output is NULL, it indicates that the current user lacks permissions
 * to view the columns involved.
 */
export function get_tuple_desc(estate: EState, relinfo: ResultRelInfo, type: ConflictType, key_desc: Arr<Ptr>, localslot: TupleTableSlot, local_desc: Arr<Ptr>, remoteslot: TupleTableSlot, remote_desc: Arr<Ptr>, searchslot: TupleTableSlot, search_desc: Arr<Ptr>, indexoid: Oid): void {
  const localrel: RelationData = relinfo.ri_RelationDesc;
  const relid: Oid = localrel.rd_id;
  const tupdesc: TupleDescData = localrel.rd_att;
  let desc: Ptr = null;
  // Report the conflicting key values in the case of a unique constraint
  // violation.
  if (type === CT_INSERT_EXISTS || type === CT_UPDATE_EXISTS || type === CT_MULTIPLE_UNIQUE_CONFLICTS) {
    desc = build_index_value_desc(estate, localrel, localslot, indexoid);
    if (desc) {
      key_desc[0] = psprintf("key %s", desc);
    }
  }
  if (localslot) {
    // The 'modifiedCols' only applies to the new tuple, hence we pass
    // NULL for the local row.
    desc = ExecBuildSlotValueDescription(relid, localslot, tupdesc, null, 64);
    if (desc) {
      local_desc[0] = psprintf("local row %s", desc);
    }
  }
  if (remoteslot) {
    let modifiedCols: Bitmapset = null;
    // Although logical replication doesn't maintain the bitmap for the
    // columns being inserted, we still use it to create 'modifiedCols'
    // for consistency with other calls to ExecBuildSlotValueDescription.
    //
    // Note that generated columns are formed locally on the subscriber.
    modifiedCols = bms_union(ExecGetInsertedCols(relinfo, estate), ExecGetUpdatedCols(relinfo, estate));
    desc = ExecBuildSlotValueDescription(relid, remoteslot, tupdesc, modifiedCols, 64);
    if (desc) {
      remote_desc[0] = psprintf("remote row %s", desc);
    }
  }
  if (searchslot) {
    // Note that while index other than replica identity may be used (see
    // IsIndexUsableForReplicaIdentityFull for details) to find the tuple
    // when applying update or delete, such an index scan may not result
    // in a unique tuple and we still compare the complete tuple in such
    // cases, thus such indexes are not used here.
    //
    // XXX This can disagree with the index the apply worker searched by,
    // see FindReplTupleInLocalRel(). It may not even be one that
    // ExecOpenIndices() locked.
    const replica_index: Oid = GetRelationIdentityOrPK(localrel);
    // If the table has a valid replica identity index, build the index
    // key value string. Otherwise, construct the full tuple value for
    // REPLICA IDENTITY FULL cases.
    if (replica_index !== 0) {
      desc = build_index_value_desc(estate, localrel, searchslot, replica_index);
    } else {
      desc = ExecBuildSlotValueDescription(relid, searchslot, tupdesc, null, 64);
    }
    if (desc) {
      if (replica_index !== 0) {
        search_desc[0] = psprintf("replica identity %s", desc);
      } else {
        search_desc[0] = psprintf("replica identity full %s", desc);
      }
    }
  }
}

/**
 * Helper functions to construct a string describing the contents of an index
 * entry. See BuildIndexValueDescription for details.
 *
 * The caller must ensure that the index with the OID 'indexoid' is locked so
 * that we can fetch and display the conflicting key value.
 */
export function build_index_value_desc(estate: EState, localrel: RelationData, slot: TupleTableSlot, indexoid: Oid): Ptr {
  let index_value: Ptr = null;
  let indexDesc: RelationData = null;
  let tableslot: TupleTableSlot = slot;
  if (tableslot === null) {
    return null;
  }
  indexDesc = index_open(indexoid, NoLock);
  // If the slot is a virtual slot, copy it into a heap tuple slot as
  // FormIndexDatum only works with heap tuple slots.
  if (slot.tts_ops === TTSOpsVirtual) {
    tableslot = table_slot_create(localrel, estate.es_tupleTable$);
    tableslot = ExecCopySlot(tableslot, slot);
  }
  // Initialize ecxt_scantuple for potential use in FormIndexDatum when
  // index expressions are present.
  (estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_scantuple = tableslot;
  const isnull = newArray(32, false);
  const values = newArray<Datum>(32, 0);
  // The values/nulls arrays passed to BuildIndexValueDescription should be
  // the results of FormIndexDatum, which are the "raw" input to the index
  // AM.
  FormIndexDatum(BuildIndexInfo(indexDesc), tableslot, estate, values, isnull);
  index_value = BuildIndexValueDescription(indexDesc, values, isnull);
  index_close(indexDesc, NoLock);
  return index_value;
}

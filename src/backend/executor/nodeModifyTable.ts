// nodeModifyTable.c
//   routines to handle ModifyTable nodes.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeModifyTable.c
import { build_attrmap_by_name } from '../access/common/attmap.ts';
import { DatumGetHeapTupleHeader } from '../access/common/heaptuple.ts';
import { execute_attr_map_slot } from '../access/common/tupconvert.ts';
import { CreateTupleDescCopy } from '../access/common/tupdesc.ts';
import { table_slot_create } from '../access/table/tableam.ts';
import { GetCurrentTransactionId, TransactionIdIsCurrentTransactionId, XactIsoLevel } from '../access/transam/xact.ts';
import { ExecARDeleteTriggers, ExecARInsertTriggers, ExecARUpdateTriggers, ExecASDeleteTriggers, ExecASInsertTriggers, ExecASUpdateTriggers, ExecBRDeleteTriggers, ExecBRInsertTriggers, ExecBRUpdateTriggers, ExecBSDeleteTriggers, ExecBSInsertTriggers, ExecBSUpdateTriggers, ExecIRDeleteTriggers, ExecIRInsertTriggers, ExecIRUpdateTriggers, MakeTransitionCaptureState } from '../commands/trigger.ts';
import { ExecBuildProjectionInfo, ExecBuildUpdateProjection, ExecInitQual, ExecPrepareExpr } from './execExpr.ts';
import { ExecCheckIndexConstraints, ExecInsertIndexTuples, ExecOpenIndices } from './execIndexing.ts';
import { ExecFindJunkAttributeInTlist } from './execJunk.ts';
import { CheckValidResultRel, EvalPlanQual, EvalPlanQualBegin, EvalPlanQualEnd, EvalPlanQualInit, EvalPlanQualSetPlan, EvalPlanQualSlot, ExecBuildAuxRowMark, ExecConstraints, ExecFindRowMark, ExecGetAncestorResultRels, ExecPartitionCheck, ExecPartitionCheckEmitError, ExecUpdateLockMode, ExecWithCheckOptions } from './execMain.ts';
import { ExecCleanupTupleRouting, ExecFindPartition, ExecSetupPartitionTupleRouting } from './execPartition.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecDropSingleTupleTableSlot, ExecForceStoreHeapTuple, ExecInitResultTupleSlotTL, ExecInitResultTypeTL, ExecStoreAllNullTuple, ExecStoreVirtualTuple, MakeSingleTupleTableSlot, TTSOpsVirtual } from './execTuples.ts';
import { ExecAssignExprContext, ExecGetAllNullSlot, ExecGetChildToRootMap, ExecGetReturningSlot, ExecGetRootToChildMap, ExecGetUpdatedCols, ExecInitResultRelation, MakePerTupleExprContext } from './execUtils.ts';
import { InstrUpdateTupleCount } from './instrument.ts';
import { bms_add_member, bms_is_member, bms_overlap } from '../nodes/bitmapset.ts';
import { lappend, lappend_int, lcons, list_free } from '../nodes/list.ts';
import { exprType } from '../nodes/nodeFuncs.ts';
import { pull_varattnos } from '../optimizer/util/var.ts';
import { build_column_default } from '../rewrite/rewriteHandler.ts';
import { map_variable_attnos } from '../rewrite/rewriteManip.ts';
import { LockTuple, SpeculativeInsertionLockAcquire, SpeculativeInsertionLockRelease, UnlockTuple } from '../storage/lmgr/lmgr.ts';
import { datumCopy } from '../utils/adt/datum.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { RI_FKey_trigger_type } from '../utils/adt/ri_triggers.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { Mode } from '../utils/init/miscinit.ts';
import { InjectionPointRun } from '../utils/misc/injection_point.ts';
import { CurrentMemoryContext, MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { SnapshotAnyData } from '../utils/time/snapmgr.ts';
import { HeapTupleData } from '../../include/access/htup.ts';
import { HeapTupleHeaderGetDatumLength } from '../../include/access/htup_details.inline.ts';
import { FirstLowInvalidHeapAttributeNumber, MinTransactionIdAttributeNumber } from '../../include/access/sysattr.ts';
import { TABLE_DELETE_CHANGING_PARTITION, TM_BeingModified, TM_Deleted, TM_FailureData, TM_Invisible, TM_Ok, TM_SelfModified, TM_Updated, TM_WouldBlock, TUPLE_LOCK_FLAG_FIND_LAST_VERSION, TU_None, TU_Summarizing } from '../../include/access/tableam.ts';
import { table_tuple_complete_speculative, table_tuple_delete, table_tuple_fetch_row_version, table_tuple_insert, table_tuple_insert_speculative, table_tuple_lock, table_tuple_satisfies_snapshot, table_tuple_update } from '../../include/access/tableam.inline.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../include/access/tupdesc.inline.ts';
import { ATTRIBUTE_GENERATED_STORED } from '../../include/catalog/pg_attribute_d.ts';
import { RELKIND_FOREIGN_TABLE, RELKIND_MATVIEW, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_VIEW } from '../../include/catalog/pg_class_d.ts';
import { RI_TRIGGER_PK } from '../../include/commands/trigger.ts';
import { EIIT_IS_UPDATE, EIIT_NO_DUPE_ERROR, EIIT_ONLY_SUMMARIZING, EXEC_FLAG_EXPLAIN_ONLY } from '../../include/executor/executor.ts';
import { ExecEvalExpr, ExecGetJunkAttribute, ExecProcNode, ExecProject, ExecQual, exec_rt_fetch } from '../../include/executor/executor.inline.ts';
import { ExecClearTuple, ExecCopySlot, ExecMaterializeSlot, slot_getallattrs, slot_getsysattr } from '../../include/executor/tuptable.inline.ts';
import { BootstrapProcessing } from '../../include/miscadmin.ts';
import { EEO_FLAG_HAS_NEW, EEO_FLAG_HAS_OLD, EEO_FLAG_NEW_IS_NULL, EEO_FLAG_OLD_IS_NULL, MERGE_DELETE, MERGE_INSERT, MERGE_UPDATE, MergeActionState, ModifyTableState, OnConflictActionState, ResultRelInfo } from '../../include/nodes/execnodes.ts';
import { LCS_FORKEYSHARE, LCS_FORNOKEYUPDATE, LCS_FORSHARE, LCS_FORUPDATE, LCS_NONE, LockTupleExclusive, LockTupleKeyShare, LockTupleNoKeyExclusive, LockTupleShare, LockWaitBlock } from '../../include/nodes/lockoptions.ts';
import { CMD_DELETE, CMD_INSERT, CMD_MERGE, CMD_NOTHING, CMD_UPDATE, ONCONFLICT_NONE, ONCONFLICT_SELECT, ONCONFLICT_UPDATE, T_Const, T_MergeActionState, T_ModifyTableState, T_OnConflictActionState, T_ResultRelInfo } from '../../include/nodes/nodes.ts';
import { RTE_RELATION, WCO_RLS_CONFLICT_CHECK, WCO_RLS_INSERT_CHECK, WCO_RLS_MERGE_DELETE_CHECK, WCO_RLS_MERGE_UPDATE_CHECK, WCO_RLS_UPDATE_CHECK, WCO_VIEW_CHECK, WCO_VIEW_CONFLICT_CHECK } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { MERGE_WHEN_MATCHED, MERGE_WHEN_NOT_MATCHED_BY_SOURCE, MERGE_WHEN_NOT_MATCHED_BY_TARGET } from '../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { ItemPointerCopy, ItemPointerIndicatesMovedPartitions, ItemPointerIsValid, ItemPointerSetInvalid } from '../../include/storage/itemptr.inline.ts';
import { InplaceUpdateTupleLock } from '../../include/storage/lockdefs.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND } from '../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { Trigger } from '../../include/utils/reltrigger.ts';
import { $, Arr, Datum, Layout, Struct, allocObjs, copyAs, elemAt, fieldBox, indexOf, makeNode, newArray, scalarBox, setPlain, toInt16, typed } from '../../runtime/c.ts';
import { DatumGetObjectId, DatumGetPointer, DatumGetTransactionId } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { hash_create, hash_search } from '../../runtime/hash.ts';
import { pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { testing } from '../../runtime/testing.ts';
import type { PartitionTupleRouting } from './execPartition.ts';
import type { AttrMap } from '../../include/access/attmap.ts';
import type { TM_Result, TU_UpdateIndexes } from '../../include/access/tableam.ts';
import type { TupleConversionMap } from '../../include/access/tupconvert.ts';
import type { CompactAttribute, TupleDescData } from '../../include/access/tupdesc.ts';
import type { Index, TransactionId } from '../../include/c.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { TransitionCaptureState } from '../../include/commands/trigger.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { EPQState, EState, ExecAuxRowMark, ExecRowMark, ExprContext, ExprState, PlanState, ProjectionInfo } from '../../include/nodes/execnodes.ts';
import type { LockClauseStrength, LockTupleMode } from '../../include/nodes/lockoptions.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { CmdType, Node, OnConflictAction } from '../../include/nodes/nodes.ts';
import type { RangeTblEntry, WCOKind, WithCheckOption } from '../../include/nodes/parsenodes.ts';
import type { ForBothState, ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { ModifyTable, Plan, PlanRowMark } from '../../include/nodes/plannodes.ts';
import type { Const, Expr, MergeAction, TargetEntry } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { TriggerDesc } from '../../include/utils/reltrigger.ts';

export const MT_NRELS_HASH = 64;

export class MTTargetRelLookup extends Struct {
  /** hash key, must be first */
  relationOid: Oid = 0;
  /** rel's index in resultRelInfo[] array */
  relationIndex: number = 0;
  $copy(s: any): void { this.relationOid = s.relationOid; this.relationIndex = s.relationIndex; }
  $clear(): void { this.relationOid = 0; this.relationIndex = 0; }
  static at(p: MTTargetRelLookup, i: number): MTTargetRelLookup { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["relationOid", 0, "u32", 0], ["relationIndex", 4, "i32", 0]];
}

/**
 * Context struct for a ModifyTable operation, containing basic execution
 * state and some output variables populated by ExecUpdateAct() and
 * ExecDeleteAct() to report the result of their actions to callers.
 */
export class ModifyTableContext extends Struct {
  mtstate: ModifyTableState = null;
  epqstate: EPQState = null;
  estate: EState = null;
  planSlot: TupleTableSlot = null;
  tmfd: TM_FailureData = new TM_FailureData();
  cpDeletedSlot: TupleTableSlot = null;
  cpUpdateReturningSlot: TupleTableSlot = null;
  $copy(s: any): void { this.mtstate = s.mtstate; this.epqstate = s.epqstate; this.estate = s.estate; this.planSlot = s.planSlot; this.tmfd.$set(s.tmfd); this.cpDeletedSlot = s.cpDeletedSlot; this.cpUpdateReturningSlot = s.cpUpdateReturningSlot; }
  $clear(): void { this.mtstate = null; this.epqstate = null; this.estate = null; this.planSlot = null; this.tmfd.$zero(); this.cpDeletedSlot = null; this.cpUpdateReturningSlot = null; }
  static at(p: ModifyTableContext, i: number): ModifyTableContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["mtstate", 0, "ptr", 0], ["epqstate", 8, "ptr", 0], ["estate", 16, "ptr", 0], ["planSlot", 24, "ptr", 0], ["tmfd", 32, "obj", 0, () => TM_FailureData], ["cpDeletedSlot", 56, "ptr", 0], ["cpUpdateReturningSlot", 64, "ptr", 0]];
}

/** Context struct containing output data specific to UPDATE operations. */
export class UpdateContext extends Struct {
  /** was it a cross-partition update? */
  crossPartUpdate: boolean = false;
  /** Which index updates are required? */
  updateIndexes$v: TU_UpdateIndexes = 0;
  updateIndexes$p: Arr<TU_UpdateIndexes> = null;
  get updateIndexes(): TU_UpdateIndexes { const p = this.updateIndexes$p; return p === null ? this.updateIndexes$v : p[0]; }
  set updateIndexes(v: TU_UpdateIndexes) { const p = this.updateIndexes$p; if (p === null) this.updateIndexes$v = v; else p[0] = v; }
  get updateIndexes$(): Arr<TU_UpdateIndexes> { return (this.updateIndexes$p ??= fieldBox(this.updateIndexes$v, "e32")); }
  lockmode$v: LockTupleMode = 0;
  lockmode$p: Arr<LockTupleMode> = null;
  get lockmode(): LockTupleMode { const p = this.lockmode$p; return p === null ? this.lockmode$v : p[0]; }
  set lockmode(v: LockTupleMode) { const p = this.lockmode$p; if (p === null) this.lockmode$v = v; else p[0] = v; }
  get lockmode$(): Arr<LockTupleMode> { return (this.lockmode$p ??= fieldBox(this.lockmode$v, "e32")); }
  $copy(s: any): void { this.crossPartUpdate = s.crossPartUpdate; this.updateIndexes = s.updateIndexes; this.lockmode = s.lockmode; }
  $clear(): void { this.crossPartUpdate = false; this.updateIndexes = 0; this.lockmode = 0; }
  static at(p: UpdateContext, i: number): UpdateContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["crossPartUpdate", 0, "bool", 0], ["updateIndexes", 4, "e32", 0], ["lockmode", 8, "e32", 0]];
}

/** For error reports. */
const $c = 'nodeModifyTable.c';

// INTERFACE ROUTINES
//   ExecInitModifyTable - initialize the ModifyTable node
//   ExecModifyTable    - retrieve the next tuple from the node
//   ExecEndModifyTable  - shut down the ModifyTable node
//   ExecReScanModifyTable - rescan the ModifyTable node
//
//  NOTES
//   The ModifyTable node receives input from its outerPlan, which is
//   the data to insert for INSERT cases, the changed columns' new
//   values plus row-locating info for UPDATE and MERGE cases, or just the
//   row-locating info for DELETE cases.
//
//   The relation to modify can be an ordinary table, a foreign table, or a
//   view.  If it's a view, either it has sufficient INSTEAD OF triggers or
//   this node executes only MERGE ... DO NOTHING.  If the original MERGE
//   targeted a view not in one of those two categories, earlier processing
//   already pointed the ModifyTable result relation to an underlying
//   relation of that other view.  This node does process
//   ri_WithCheckOptions, which may have expressions from those other,
//   automatically updatable views.
//
//   MERGE runs a join between the source relation and the target table.
//   If any WHEN NOT MATCHED [BY TARGET] clauses are present, then the join
//   is an outer join that might output tuples without a matching target
//   tuple.  In this case, any unmatched target tuples will have NULL
//   row-locating info, and only INSERT can be run.  But for matched target
//   tuples, the row-locating info is used to determine the tuple to UPDATE
//   or DELETE.  When all clauses are WHEN MATCHED or WHEN NOT MATCHED BY
//   SOURCE, all tuples produced by the join will include a matching target
//   tuple, so all tuples contain row-locating info.
//
//   If the query specifies RETURNING, then the ModifyTable returns a
//   RETURNING tuple after completing each row insert, update, or delete.
//   It must be called again to continue the operation.  Without RETURNING,
//   we just loop within the node until all the work is done, then
//   return NULL.  This avoids useless call/return overhead.

// hash key, must be first

// rel's index in resultRelInfo[] array

// Context struct for a ModifyTable operation, containing basic execution
// state and some output variables populated by ExecUpdateAct() and
// ExecDeleteAct() to report the result of their actions to callers.

// Operation state

// Slot containing tuple obtained from ModifyTable's subplan.  Used to
// access "junk" columns that are not going to be stored.

// Information about the changes that were made concurrently to a tuple
// being updated or deleted

// The tuple deleted when doing a cross-partition UPDATE with a RETURNING
// clause that refers to OLD columns (converted to the root's tuple
// descriptor).

// The tuple projected by the INSERT's RETURNING clause, when doing a
// cross-partition UPDATE

// Context struct containing output data specific to UPDATE operations.

// was it a cross-partition update?

// Which index updates are required?

// Lock mode to acquire on the latest tuple version before performing
// EvalPlanQual on it

/**
 * Verify that the tuples to be produced by INSERT match the
 * target relation's rowtype
 *
 * We do this to guard against stale plans.  If plan invalidation is
 * functioning properly then we should never get a failure here, but better
 * safe than sorry.  Note that this is called after we have obtained lock
 * on the target rel, so the rowtype can't change underneath us.
 *
 * The plan output is represented by its targetlist, because that makes
 * handling the dropped-column case easier.
 *
 * We used to use this for UPDATE as well, but now the equivalent checks
 * are done in ExecBuildUpdateProjection.
 */
export function ExecCheckPlanOutput(resultRel: RelationData, targetList: List): void {
  const resultDesc: TupleDescData = resultRel.rd_att;
  let attno: number = 0;
  let lc: ListCell = null;
  for (let lc__state = { l: targetList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tle: TargetEntry = lc.ptr_value;
    let attr: FormData_pg_attribute = null; // caller removed junk items already
    if (attno >= resultDesc.natts) {
      throw ereport(21, $c, 227, 'ExecCheckPlanOutput')(errcode(67141764), errmsg("table row type and query-specified row type do not match"), errdetail("Query has too many columns."));
    }
    attr = TupleDescAttr(resultDesc, attno);
    attno++;
    // Special cases here should match planner's expand_insert_targetlist.
    if (attr.attisdropped) {
      // For a dropped column, we can't check atttypid (it's likely 0).
      // In any case the planner has most likely inserted an INT4 null.
      // What we insist on is just *some* NULL constant.
      if ((tle.expr as any as Node).type !== T_Const || !(tle.expr as any as Const).constisnull) {
        throw ereport(21, $c, 246, 'ExecCheckPlanOutput')(errcode(67141764), errmsg("table row type and query-specified row type do not match"), errdetail("Query provides a value for a dropped column at ordinal position %d.", attno));
      }
    } else if (attr.attgenerated) {
      // For a generated column, the planner will have inserted a null
      // of the column's base type (to avoid possibly failing on domain
      // not-null constraints).  It doesn't seem worth insisting on that
      // exact type though, since a null value is type-independent.  As
      // above, just insist on *some* NULL constant.
      if ((tle.expr as any as Node).type !== T_Const || !(tle.expr as any as Const).constisnull) {
        throw ereport(21, $c, 263, 'ExecCheckPlanOutput')(errcode(67141764), errmsg("table row type and query-specified row type do not match"), errdetail("Query provides a value for a generated column at ordinal position %d.", attno));
      }
    } else {
      // Normal case: demand type match
      if (exprType(tle.expr as any as Node) !== attr.atttypid) {
        throw ereport(21, $c, 273, 'ExecCheckPlanOutput')(errcode(67141764), errmsg("table row type and query-specified row type do not match"), errdetail("Table has type %s at ordinal position %d, but query expects %s.", format_type_be(attr.atttypid), attno, format_type_be(exprType(tle.expr as any as Node))));
      }
    }
  }
  if (attno !== resultDesc.natts) {
    throw ereport(21, $c, 283, 'ExecCheckPlanOutput')(errcode(67141764), errmsg("table row type and query-specified row type do not match"), errdetail("Query has too few columns."));
  }
}

/**
 * ExecProcessReturning --- evaluate a RETURNING list
 *
 * context: context for the ModifyTable operation
 * resultRelInfo: current result rel
 * isDelete: true if the operation/merge action is a DELETE
 * oldSlot: slot holding old tuple deleted or updated
 * newSlot: slot holding new tuple inserted or updated
 * planSlot: slot holding tuple returned by top subplan node
 *
 * Note: If oldSlot and newSlot are NULL, the FDW should have already provided
 * econtext's scan tuple and its old & new tuples are not needed (FDW direct-
 * modify is disabled if the RETURNING list refers to any OLD/NEW values).
 *
 * Note: For the SELECT path of INSERT ... ON CONFLICT DO SELECT, oldSlot and
 * newSlot are both the existing tuple, since it's not changed.
 *
 * Returns a slot holding the result tuple
 */
export function ExecProcessReturning(context: ModifyTableContext, resultRelInfo: ResultRelInfo, isDelete: boolean, oldSlot: TupleTableSlot, newSlot: TupleTableSlot, planSlot: TupleTableSlot): TupleTableSlot {
  const estate: EState = context.estate;
  const projectReturning: ProjectionInfo = resultRelInfo.ri_projectReturning;
  const econtext: ExprContext = projectReturning.pi_exprContext;
  // Make tuple and any needed join variables available to ExecProject
  if (isDelete) {
    // return old tuple by default
    if (oldSlot) {
      econtext.ecxt_scantuple = oldSlot;
    }
  } else {
    // return new tuple by default
    if (newSlot) {
      econtext.ecxt_scantuple = newSlot;
    }
  }
  econtext.ecxt_outertuple = planSlot;
  // Make old/new tuples available to ExecProject, if required
  if (oldSlot) {
    econtext.ecxt_oldtuple = oldSlot;
  } else if (projectReturning.pi_state.flags & EEO_FLAG_HAS_OLD) {
    econtext.ecxt_oldtuple = ExecGetAllNullSlot(estate, resultRelInfo);
  } else {
    econtext.ecxt_oldtuple = null; // No references to OLD columns
  }
  if (newSlot) {
    econtext.ecxt_newtuple = newSlot;
  } else if (projectReturning.pi_state.flags & EEO_FLAG_HAS_NEW) {
    econtext.ecxt_newtuple = ExecGetAllNullSlot(estate, resultRelInfo);
  } else {
    econtext.ecxt_newtuple = null; // No references to NEW columns
  }
  // Tell ExecProject whether or not the OLD/NEW rows actually exist.  This
  // information is required to evaluate ReturningExpr nodes and also in
  // ExecEvalSysVar() and ExecEvalWholeRowVar().
  if (oldSlot === null) {
    projectReturning.pi_state.flags |= EEO_FLAG_OLD_IS_NULL;
  } else {
    projectReturning.pi_state.flags &= ~EEO_FLAG_OLD_IS_NULL;
  }
  if (newSlot === null) {
    projectReturning.pi_state.flags |= EEO_FLAG_NEW_IS_NULL;
  } else {
    projectReturning.pi_state.flags &= ~EEO_FLAG_NEW_IS_NULL;
  }
  // Compute the RETURNING expressions
  return ExecProject(projectReturning);
}

/**
 * ExecCheckTupleVisible -- verify tuple is visible
 *
 * It would not be consistent with guarantees of the higher isolation levels to
 * proceed with avoiding insertion (taking speculative insertion's alternative
 * path) on the basis of another tuple that is not visible to MVCC snapshot.
 * Check for the need to raise a serialization failure, and do so as necessary.
 */
export function ExecCheckTupleVisible(estate: EState, rel: RelationData, slot: TupleTableSlot): void {
  if (!(XactIsoLevel >= 2)) {
    return;
  }
  if (!table_tuple_satisfies_snapshot(rel, slot, estate.es_snapshot)) {
    let xminDatum: Datum = 0;
    let xmin: TransactionId = 0;
    const isnull = [false];
    xminDatum = slot_getsysattr(slot, MinTransactionIdAttributeNumber, isnull);
    xmin = DatumGetTransactionId(xminDatum);
    // We should not raise a serialization failure if the conflict is
    // against a tuple inserted by our own transaction, even if it's not
    // visible to our snapshot.  (This would happen, for example, if
    // conflicting keys are proposed for insertion in a single command.)
    if (!TransactionIdIsCurrentTransactionId(xmin)) {
      throw ereport(21, $c, 402, 'ExecCheckTupleVisible')(errcode(16777220), errmsg("could not serialize access due to concurrent update"));
    }
  }
}

/** ExecCheckTIDVisible -- convenience variant of ExecCheckTupleVisible() */
export function ExecCheckTIDVisible(estate: EState, relinfo: ResultRelInfo, tid: ItemPointerData, tempSlot: TupleTableSlot): void {
  const rel: RelationData = relinfo.ri_RelationDesc;
  // Redundantly check isolation level
  if (!(XactIsoLevel >= 2)) {
    return;
  }
  if (!table_tuple_fetch_row_version(rel, tid, SnapshotAnyData, tempSlot)) {
    throw elog(21, $c, 424, 'ExecCheckTIDVisible')("failed to fetch conflicting tuple for ON CONFLICT");
  }
  ExecCheckTupleVisible(estate, rel, tempSlot);
  ExecClearTuple(tempSlot);
}

/**
 * Initialize generated columns handling for a tuple
 *
 * This fills the resultRelInfo's ri_GeneratedExprsI/ri_NumGeneratedNeededI or
 * ri_GeneratedExprsU/ri_NumGeneratedNeededU fields, depending on cmdtype.
 * This is used only for stored generated columns.
 *
 * If cmdType == CMD_UPDATE, the ri_extraUpdatedCols field is filled too.
 * This is used by both stored and virtual generated columns.
 *
 * Note: usually, a given query would need only one of ri_GeneratedExprsI and
 * ri_GeneratedExprsU per result rel; but MERGE can need both, and so can
 * cross-partition UPDATEs, since a partition might be the target of both
 * UPDATE and INSERT actions.
 */
export function ExecInitGenerated(resultRelInfo: ResultRelInfo, estate: EState, cmdtype: CmdType): void {
  const rel: RelationData = resultRelInfo.ri_RelationDesc;
  const tupdesc: TupleDescData = rel.rd_att;
  const natts: number = tupdesc.natts;
  let ri_GeneratedExprs: Arr<ExprState> = null;
  let ri_NumGeneratedNeeded: number = 0;
  let updatedCols: Bitmapset = null;
  let oldContext: MemoryContextData = null;
  // Nothing to do if no generated columns
  if (!(tupdesc.constr !== null && (tupdesc.constr.has_generated_stored || tupdesc.constr.has_generated_virtual))) {
    return;
  }
  // In an UPDATE, we can skip computing any generated columns that do not
  // depend on any UPDATE target column.  But if there is a BEFORE ROW
  // UPDATE trigger, we cannot skip because the trigger might change more
  // columns.
  if (cmdtype === CMD_UPDATE && !(rel.trigdesc !== null && rel.trigdesc.trig_update_before_row)) {
    updatedCols = ExecGetUpdatedCols(resultRelInfo, estate);
  } else {
    updatedCols = null;
  }
  // Make sure these data structures are built in the per-query memory
  // context so they'll survive throughout the query.
  oldContext = MemoryContextSwitchTo(estate.es_query_cxt);
  ri_GeneratedExprs = newArray(natts, null);
  ri_NumGeneratedNeeded = 0;
  for (let i: number = 0; i < natts; i++) {
    const attgenerated: number = TupleDescAttr(tupdesc, i).attgenerated;
    if (attgenerated) {
      let expr: Expr = null;
      // Fetch the GENERATED AS expression tree
      expr = build_column_default(rel, i + 1) as any as Expr;
      if (expr === null) {
        throw elog(21, $c, 493, 'ExecInitGenerated')("no generation expression found for column number %d of table \"%s\"", i + 1, rel.rd_rel.relname.data);
      }
      // If it's an update with a known set of update target columns,
      // see if we can skip the computation.
      if (updatedCols) {
        const attrs_used = [null] as Arr<Bitmapset>;
        pull_varattnos(expr as any as Node, 1, attrs_used);
        if (!bms_overlap(updatedCols, attrs_used[0])) {
          continue;
        }
        // need not update this column
      }
      // No luck, so prepare the expression for execution
      if (attgenerated === ATTRIBUTE_GENERATED_STORED) {
        ri_GeneratedExprs[i] = ExecPrepareExpr(expr, estate);
        ri_NumGeneratedNeeded++;
      }
      // If UPDATE, mark column in resultRelInfo->ri_extraUpdatedCols
      if (cmdtype === CMD_UPDATE) {
        resultRelInfo.ri_extraUpdatedCols = bms_add_member(resultRelInfo.ri_extraUpdatedCols, i + 1 - FirstLowInvalidHeapAttributeNumber);
      }
    }
  }
  if (ri_NumGeneratedNeeded === 0) {
    // didn't need it after all
    pfree(ri_GeneratedExprs);
    ri_GeneratedExprs = null;
  }
  // Save in appropriate set of fields
  if (cmdtype === CMD_UPDATE) {
    // Don't call twice
    resultRelInfo.ri_GeneratedExprsU = ri_GeneratedExprs;
    resultRelInfo.ri_NumGeneratedNeededU = ri_NumGeneratedNeeded;
    resultRelInfo.ri_extraUpdatedCols_valid = true;
  } else {
    // Don't call twice
    resultRelInfo.ri_GeneratedExprsI = ri_GeneratedExprs;
    resultRelInfo.ri_NumGeneratedNeededI = ri_NumGeneratedNeeded;
  }
  MemoryContextSwitchTo(oldContext);
}

/** Compute stored generated columns for a tuple */
export function ExecComputeStoredGenerated(resultRelInfo: ResultRelInfo, estate: EState, slot: TupleTableSlot, cmdtype: CmdType): void {
  const rel: RelationData = resultRelInfo.ri_RelationDesc;
  const tupdesc: TupleDescData = rel.rd_att;
  const natts: number = tupdesc.natts;
  const econtext: ExprContext = estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate);
  let ri_GeneratedExprs: Arr<ExprState> = null;
  let oldContext: MemoryContextData = null;
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  // We should not be called unless this is true
  // Initialize the expressions if we didn't already, and check whether we
  // can exit early because nothing needs to be computed.
  if (cmdtype === CMD_UPDATE) {
    if (resultRelInfo.ri_GeneratedExprsU === null) {
      ExecInitGenerated(resultRelInfo, estate, cmdtype);
    }
    if (resultRelInfo.ri_NumGeneratedNeededU === 0) {
      return;
    }
    ri_GeneratedExprs = resultRelInfo.ri_GeneratedExprsU;
  } else {
    if (resultRelInfo.ri_GeneratedExprsI === null) {
      ExecInitGenerated(resultRelInfo, estate, cmdtype);
    }
    // Early exit is impossible given the prior Assert
    ri_GeneratedExprs = resultRelInfo.ri_GeneratedExprsI;
  }
  oldContext = MemoryContextSwitchTo((estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
  values = newArray<Datum>(natts, 0);
  nulls = newArray(natts, false);
  slot_getallattrs(slot);
  copyAs(nulls, "bool", slot.tts_isnull, "bool", 1 * natts);
  for (let i: number = 0; i < natts; i++) {
    const attr: CompactAttribute = TupleDescCompactAttr(tupdesc, i);
    if (ri_GeneratedExprs[i]) {
      let val: Datum = 0;
      const isnull = [false];
      econtext.ecxt_scantuple = slot;
      val = ExecEvalExpr(ri_GeneratedExprs[i], econtext, isnull);
      // We must make a copy of val as we have no guarantees about where
      // memory for a pass-by-reference Datum is located.
      if (!isnull[0]) {
        val = datumCopy(val, attr.attbyval, attr.attlen);
      }
      values[i] = val;
      nulls[i] = isnull[0];
    } else {
      if (!nulls[i]) {
        values[i] = datumCopy(slot.tts_values[i], attr.attbyval, attr.attlen);
      }
    }
  }
  ExecClearTuple(slot);
  copyAs(slot.tts_values, "datum", values, "datum", 8 * natts);
  copyAs(slot.tts_isnull, "bool", nulls, "bool", 1 * natts);
  ExecStoreVirtualTuple(slot);
  ExecMaterializeSlot(slot);
  MemoryContextSwitchTo(oldContext);
}

/**
 * ExecInitInsertProjection
 *   Do one-time initialization of projection data for INSERT tuples.
 *
 * INSERT queries may need a projection to filter out junk attrs in the tlist.
 *
 * This is also a convenient place to verify that the
 * output of an INSERT matches the target table.
 */
export function ExecInitInsertProjection(mtstate: ModifyTableState, resultRelInfo: ResultRelInfo): void {
  const node: ModifyTable = mtstate.plan as any as ModifyTable;
  const subplan: Plan = node.lefttree;
  const estate: EState = mtstate.state;
  let insertTargetList: List = null;
  let need_projection: boolean = false;
  let l: ListCell = null;
  // Extract non-junk columns of the subplan's result tlist.
  for (let l__state = { l: subplan.targetlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tle: TargetEntry = l.ptr_value;
    if (!tle.resjunk) {
      insertTargetList = lappend(insertTargetList, tle);
    } else {
      need_projection = true;
    }
  }
  // The junk-free list must produce a tuple suitable for the result
  // relation.
  ExecCheckPlanOutput(resultRelInfo.ri_RelationDesc, insertTargetList);
  // We'll need a slot matching the table's format.
  resultRelInfo.ri_newTupleSlot = table_slot_create(resultRelInfo.ri_RelationDesc, estate.es_tupleTable$);
  // Build ProjectionInfo if needed (it probably isn't).
  if (need_projection) {
    const relDesc: TupleDescData = resultRelInfo.ri_RelationDesc.rd_att;
    // need an expression context to do the projection
    if (mtstate.ps_ExprContext === null) {
      ExecAssignExprContext(estate, mtstate);
    }
    resultRelInfo.ri_projectNew = ExecBuildProjectionInfo(insertTargetList, mtstate.ps_ExprContext, resultRelInfo.ri_newTupleSlot, mtstate, relDesc);
  }
  resultRelInfo.ri_projectNewInfoValid = true;
}

/**
 * ExecInitUpdateProjection
 *   Do one-time initialization of projection data for UPDATE tuples.
 *
 * UPDATE always needs a projection, because (1) there's always some junk
 * attrs, and (2) we may need to merge values of not-updated columns from
 * the old tuple into the final tuple.  In UPDATE, the tuple arriving from
 * the subplan contains only new values for the changed columns, plus row
 * identity info in the junk attrs.
 *
 * This is "one-time" for any given result rel, but we might touch more than
 * one result rel in the course of an inherited UPDATE, and each one needs
 * its own projection due to possible column order variation.
 *
 * This is also a convenient place to verify that the output of an UPDATE
 * matches the target table (ExecBuildUpdateProjection does that).
 */
export function ExecInitUpdateProjection(mtstate: ModifyTableState, resultRelInfo: ResultRelInfo): void {
  const node: ModifyTable = mtstate.plan as any as ModifyTable;
  const subplan: Plan = node.lefttree;
  const estate: EState = mtstate.state;
  const relDesc: TupleDescData = resultRelInfo.ri_RelationDesc.rd_att;
  let whichrel: number = 0;
  let updateColnos: List = null;
  // Usually, mt_lastResultIndex matches the target rel.  If it happens not
  // to, we can get the index the hard way with an integer division.
  whichrel = mtstate.mt_lastResultIndex;
  if (resultRelInfo !== ResultRelInfo.at(mtstate.resultRelInfo, whichrel)) {
    whichrel = indexOf(resultRelInfo) - indexOf(mtstate.resultRelInfo) | 0;
  }
  updateColnos = list_nth(mtstate.mt_updateColnosLists, whichrel);
  // For UPDATE, we use the old tuple to fill up missing values in the tuple
  // produced by the subplan to get the new tuple.  We need two slots, both
  // matching the table's desired format.
  resultRelInfo.ri_oldTupleSlot = table_slot_create(resultRelInfo.ri_RelationDesc, estate.es_tupleTable$);
  resultRelInfo.ri_newTupleSlot = table_slot_create(resultRelInfo.ri_RelationDesc, estate.es_tupleTable$);
  // need an expression context to do the projection
  if (mtstate.ps_ExprContext === null) {
    ExecAssignExprContext(estate, mtstate);
  }
  resultRelInfo.ri_projectNew = ExecBuildUpdateProjection(subplan.targetlist, false, updateColnos, relDesc, mtstate.ps_ExprContext, resultRelInfo.ri_newTupleSlot, mtstate);
  // subplan did the evaluation
  resultRelInfo.ri_projectNewInfoValid = true;
}

/**
 * ExecGetInsertNewTuple
 *   This prepares a "new" tuple ready to be inserted into given result
 *   relation, by removing any junk columns of the plan's output tuple
 *   and (if necessary) coercing the tuple to the right tuple format.
 */
export function ExecGetInsertNewTuple(relinfo: ResultRelInfo, planSlot: TupleTableSlot): TupleTableSlot {
  const newProj: ProjectionInfo = relinfo.ri_projectNew;
  let econtext: ExprContext = null;
  // If there's no projection to be done, just make sure the slot is of the
  // right type for the target rel.  If the planSlot is the right type we
  // can use it as-is, else copy the data into ri_newTupleSlot.
  if (newProj === null) {
    if (relinfo.ri_newTupleSlot.tts_ops !== planSlot.tts_ops) {
      ExecCopySlot(relinfo.ri_newTupleSlot, planSlot);
      return relinfo.ri_newTupleSlot;
    } else {
      return planSlot;
    }
  }
  // Else project; since the projection output slot is ri_newTupleSlot, this
  // will also fix any slot-type problem.
  //
  // Note: currently, this is dead code, because INSERT cases don't receive
  // any junk columns so there's never a projection to be done.
  econtext = newProj.pi_exprContext;
  econtext.ecxt_outertuple = planSlot;
  return ExecProject(newProj);
}

/**
 * ExecGetUpdateNewTuple
 *   This prepares a "new" tuple by combining an UPDATE subplan's output
 *   tuple (which contains values of changed columns) with unchanged
 *   columns taken from the old tuple.
 *
 * The subplan tuple might also contain junk columns, which are ignored.
 * Note that the projection also ensures we have a slot of the right type.
 */
export function ExecGetUpdateNewTuple(relinfo: ResultRelInfo, planSlot: TupleTableSlot, oldSlot: TupleTableSlot): TupleTableSlot {
  const newProj: ProjectionInfo = relinfo.ri_projectNew;
  let econtext: ExprContext = null;
  // Use a few extra Asserts to protect against outside callers
  econtext = newProj.pi_exprContext;
  econtext.ecxt_outertuple = planSlot;
  econtext.ecxt_scantuple = oldSlot;
  return ExecProject(newProj);
}

/**
 *   ExecInsert
 *
 *   For INSERT, we have to insert the tuple into the target relation
 *   (or partition thereof) and insert appropriate tuples into the index
 *   relations.
 *
 *   slot contains the new tuple value to be stored.
 *
 *   Returns RETURNING result if any, otherwise NULL.
 *   *inserted_tuple is the tuple that's effectively inserted;
 *   *insert_destrel is the relation where it was inserted.
 *   These are only set on success.
 */
export function ExecInsert(context: ModifyTableContext, resultRelInfo: ResultRelInfo, slot: TupleTableSlot, canSetTag: boolean, inserted_tuple: Arr<TupleTableSlot>, insert_destrel: Arr<ResultRelInfo>): TupleTableSlot {
  let specToken: number = 0;
  let conflictTid: ItemPointerData;
  let invalidItemPtr: ItemPointerData;
  let specConflict = [false];
  let arbiterIndexes: List = null;
  const mtstate: ModifyTableState = context.mtstate;
  const estate: EState = context.estate;
  let resultRelationDesc: RelationData = null;
  let recheckIndexes: List = null;
  const planSlot: TupleTableSlot = context.planSlot;
  let result: TupleTableSlot = null;
  let ar_insert_trig_tcs: TransitionCaptureState = null;
  const tcs_original_insert_tuple = [null] as Arr<TupleTableSlot>;
  const node: ModifyTable = mtstate.plan as any as ModifyTable;
  const onconflict: OnConflictAction = node.onConflictAction;
  const proute: PartitionTupleRouting = mtstate.mt_partition_tuple_routing;
  let oldContext: MemoryContextData = null;
  // If the input result relation is a partitioned table, find the leaf
  // partition to insert the tuple into.
  if (proute) {
    const partRelInfo = [null] as Arr<ResultRelInfo>;
    slot = ExecPrepareTupleRouting(mtstate, estate, proute, resultRelInfo, slot, partRelInfo, tcs_original_insert_tuple);
    resultRelInfo = partRelInfo[0];
  }
  ExecMaterializeSlot(slot);
  resultRelationDesc = resultRelInfo.ri_RelationDesc;
  // Open the table's indexes, if we have not done so already, so that we
  // can add new index entries for the inserted tuple.
  if (resultRelationDesc.rd_rel.relhasindex && resultRelInfo.ri_IndexRelationDescs === null) {
    ExecOpenIndices(resultRelInfo, onconflict !== ONCONFLICT_NONE);
  }
  // BEFORE ROW INSERT Triggers.
  //
  // Note: We fire BEFORE ROW TRIGGERS for every attempted insertion in an
  // INSERT ... ON CONFLICT statement.  We cannot check for constraint
  // violations before firing these triggers, because they can change the
  // values to insert.  Also, they can run arbitrary user-defined code with
  // side-effects that we can't cancel by just not inserting the tuple.
  if (resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_insert_before_row) {
    // Flush any pending inserts, so rows are visible to the triggers
    if (estate.es_insert_pending_result_relations !== null) {
      ExecPendingInserts(estate);
    }
    if (!ExecBRInsertTriggers(estate, resultRelInfo, slot)) {
      return null; // "do nothing"
    }
  }
  // INSTEAD OF ROW INSERT Triggers
  if (resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_insert_instead_row) {
    if (!ExecIRInsertTriggers(estate, resultRelInfo, slot)) {
      return null; // "do nothing"
    }
  } else if (resultRelInfo.ri_FdwRoutine) {
    // GENERATED expressions might reference the tableoid column, so
    // (re-)initialize tts_tableOid before evaluating them.
    slot.tts_tableOid = resultRelInfo.ri_RelationDesc.rd_id;
    // Compute stored generated columns
    if (resultRelationDesc.rd_att.constr !== null && resultRelationDesc.rd_att.constr.has_generated_stored) {
      ExecComputeStoredGenerated(resultRelInfo, estate, slot, CMD_INSERT);
    }
    // If the FDW supports batching, and batching is requested, accumulate
    // rows and insert them in batches. Otherwise use the per-row inserts.
    if (resultRelInfo.ri_BatchSize > 1) {
      let flushed: boolean = false;
      // When we've reached the desired batch size, perform the
      // insertion.
      if (resultRelInfo.ri_NumSlots === resultRelInfo.ri_BatchSize) {
        ExecBatchInsert(mtstate, resultRelInfo, resultRelInfo.ri_Slots, resultRelInfo.ri_PlanSlots, resultRelInfo.ri_NumSlots, estate, canSetTag);
        flushed = true;
      }
      oldContext = MemoryContextSwitchTo(estate.es_query_cxt);
      if (resultRelInfo.ri_Slots === null) {
        resultRelInfo.ri_Slots = newArray(resultRelInfo.ri_BatchSize, null);
        resultRelInfo.ri_PlanSlots = newArray(resultRelInfo.ri_BatchSize, null);
      }
      // Initialize the batch slots. We don't know how many slots will
      // be needed, so we initialize them as the batch grows, and we
      // keep them across batches. To mitigate an inefficiency in how
      // resource owner handles objects with many references (as with
      // many slots all referencing the same tuple descriptor) we copy
      // the appropriate tuple descriptor for each slot.
      if (resultRelInfo.ri_NumSlots >= resultRelInfo.ri_NumSlotsInitialized) {
        const tdesc: TupleDescData = CreateTupleDescCopy(slot.tts_tupleDescriptor);
        const plan_tdesc: TupleDescData = CreateTupleDescCopy(planSlot.tts_tupleDescriptor);
        resultRelInfo.ri_Slots[resultRelInfo.ri_NumSlots] = MakeSingleTupleTableSlot(tdesc, slot.tts_ops);
        resultRelInfo.ri_PlanSlots[resultRelInfo.ri_NumSlots] = MakeSingleTupleTableSlot(plan_tdesc, planSlot.tts_ops);
        // remember how many batch slots we initialized
        resultRelInfo.ri_NumSlotsInitialized++;
      }
      ExecCopySlot(resultRelInfo.ri_Slots[resultRelInfo.ri_NumSlots], slot);
      ExecCopySlot(resultRelInfo.ri_PlanSlots[resultRelInfo.ri_NumSlots], planSlot);
      // If these are the first tuples stored in the buffers, add the
      // target rel and the mtstate to the
      // es_insert_pending_result_relations and
      // es_insert_pending_modifytables lists respectively, except in
      // the case where flushing was done above, in which case they
      // would already have been added to the lists, so no need to do
      // this.
      if (resultRelInfo.ri_NumSlots === 0 && !flushed) {
        estate.es_insert_pending_result_relations = lappend(estate.es_insert_pending_result_relations, resultRelInfo);
        estate.es_insert_pending_modifytables = lappend(estate.es_insert_pending_modifytables, mtstate);
      }
      resultRelInfo.ri_NumSlots++;
      MemoryContextSwitchTo(oldContext);
      return null;
    }
    // insert into foreign table: let the FDW do it
    slot = resultRelInfo.ri_FdwRoutine.ExecForeignInsert(estate, resultRelInfo, slot, planSlot);
    if (slot === null) {
      // "do nothing"
      return null;
    }
    // AFTER ROW Triggers or RETURNING expressions might reference the
    // tableoid column, so (re-)initialize tts_tableOid before evaluating
    // them.  (This covers the case where the FDW replaced the slot.)
    slot.tts_tableOid = resultRelInfo.ri_RelationDesc.rd_id;
  } else {
    let wco_kind: WCOKind = 0;
    // Constraints and GENERATED expressions might reference the tableoid
    // column, so (re-)initialize tts_tableOid before evaluating them.
    slot.tts_tableOid = resultRelationDesc.rd_id;
    // Compute stored generated columns
    if (resultRelationDesc.rd_att.constr !== null && resultRelationDesc.rd_att.constr.has_generated_stored) {
      ExecComputeStoredGenerated(resultRelInfo, estate, slot, CMD_INSERT);
    }
    // Check any RLS WITH CHECK policies.
    //
    // Normally we should check INSERT policies. But if the insert is the
    // result of a partition key update that moved the tuple to a new
    // partition, we should instead check UPDATE policies, because we are
    // executing policies defined on the target table, and not those
    // defined on the child partitions.
    //
    // If we're running MERGE, we refer to the action that we're executing
    // to know if we're doing an INSERT or UPDATE to a partition table.
    if (mtstate.operation === CMD_UPDATE) {
      wco_kind = WCO_RLS_UPDATE_CHECK;
    } else if (mtstate.operation === CMD_MERGE) {
      wco_kind = (mtstate.mt_merge_action.mas_action.commandType === CMD_UPDATE ? WCO_RLS_UPDATE_CHECK : WCO_RLS_INSERT_CHECK) >>> 0;
    } else {
      wco_kind = WCO_RLS_INSERT_CHECK;
    }
    // ExecWithCheckOptions() will skip any WCOs which are not of the kind
    // we are looking for at this point.
    if (resultRelInfo.ri_WithCheckOptions !== null) {
      ExecWithCheckOptions(wco_kind, resultRelInfo, slot, estate);
    }
    // Check the constraints of the tuple.
    if (resultRelationDesc.rd_att.constr) {
      ExecConstraints(resultRelInfo, slot, estate);
    }
    // Also check the tuple against the partition constraint, if there is
    // one; except that if we got here via tuple-routing, we don't need to
    // if there's no BR trigger defined on the partition.
    if (resultRelationDesc.rd_rel.relispartition && (resultRelInfo.ri_RootResultRelInfo === null || resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_insert_before_row)) {
      ExecPartitionCheck(resultRelInfo, slot, estate, true);
    }
    if (onconflict !== ONCONFLICT_NONE && resultRelInfo.ri_NumIndices > 0) {
      // Perform a speculative insertion.
      conflictTid = ItemPointerData.alloc();
      invalidItemPtr = ItemPointerData.alloc();
      ItemPointerSetInvalid(invalidItemPtr);
      arbiterIndexes = resultRelInfo.ri_onConflictArbiterIndexes;
      vlock$again: for (;;) {
        // Do a non-conclusive check for conflicts first.
        //
        // We're not holding any locks yet, so this doesn't guarantee that
        // the later insert won't conflict.  But it avoids leaving behind
        // a lot of canceled speculative insertions, if you run a lot of
        // INSERT ON CONFLICT statements that do conflict.
        //
        // We loop back here if we find a conflict below, either during
        // the pre-check, or when we re-check after inserting the tuple
        // speculatively.  Better allow interrupts in case some bug makes
        // this an infinite loop.
        CHECK_FOR_INTERRUPTS();
        specConflict[0] = false;
        if (!ExecCheckIndexConstraints(resultRelInfo, slot, estate, conflictTid, invalidItemPtr, arbiterIndexes)) {
          // committed conflict tuple found
          if (onconflict === ONCONFLICT_UPDATE) {
            // In case of ON CONFLICT DO UPDATE, execute the UPDATE
            // part.  Be prepared to retry if the UPDATE fails because
            // of another concurrent UPDATE/DELETE to the conflict
            // tuple.
            const returning = [null] as Arr<TupleTableSlot>;
            if (ExecOnConflictUpdate(context, resultRelInfo, conflictTid, slot, canSetTag, returning)) {
              if (mtstate.instrument) {
                mtstate.instrument.ntuples2 += 1;
              }
              return returning[0];
            } else {
              continue vlock$again;
            }
          } else if (onconflict === ONCONFLICT_SELECT) {
            // In case of ON CONFLICT DO SELECT, optionally lock the
            // conflicting tuple, fetch it and project RETURNING on
            // it. Be prepared to retry if locking fails because of a
            // concurrent UPDATE/DELETE to the conflict tuple.
            const returning = [null] as Arr<TupleTableSlot>;
            if (ExecOnConflictSelect(context, resultRelInfo, conflictTid, slot, canSetTag, returning)) {
              if (mtstate.instrument) {
                mtstate.instrument.ntuples2 += 1;
              }
              return returning[0];
            } else {
              continue vlock$again;
            }
          } else {
            // In case of ON CONFLICT DO NOTHING, do nothing. However,
            // verify that the tuple is visible to the executor's MVCC
            // snapshot at higher isolation levels.
            //
            // Using ExecGetReturningSlot() to store the tuple for the
            // recheck isn't that pretty, but we can't trivially use
            // the input slot, because it might not be of a compatible
            // type. As there's no conflicting usage of
            // ExecGetReturningSlot() in the DO NOTHING case...
            ExecCheckTIDVisible(estate, resultRelInfo, conflictTid, ExecGetReturningSlot(estate, resultRelInfo));
            if (mtstate.instrument) {
              mtstate.instrument.ntuples2 += 1;
            }
            return null;
          }
        }
        // Before we start insertion proper, acquire our "speculative
        // insertion lock".  Others can use that to wait for us to decide
        // if we're going to go ahead with the insertion, instead of
        // waiting for the whole transaction to complete.
        if (testing) {
          InjectionPointRun($("exec-insert-before-insert-speculative"), null);
        }
        specToken = SpeculativeInsertionLockAcquire(GetCurrentTransactionId());
        // insert the tuple, with the speculative token
        table_tuple_insert_speculative(resultRelationDesc, slot, estate.es_output_cid, 0, null, specToken);
        // insert index entries for tuple
        recheckIndexes = ExecInsertIndexTuples(resultRelInfo, estate, EIIT_NO_DUPE_ERROR, slot, arbiterIndexes, specConflict);
        // adjust the tuple's state accordingly
        table_tuple_complete_speculative(resultRelationDesc, slot, specToken, !specConflict[0]);
        // Wake up anyone waiting for our decision.  They will re-check
        // the tuple, see that it's no longer speculative, and wait on our
        // XID as if this was a regularly inserted tuple all along.  Or if
        // we killed the tuple, they will see it's dead, and proceed as if
        // the tuple never existed.
        SpeculativeInsertionLockRelease(GetCurrentTransactionId());
        // If there was a conflict, start from the beginning.  We'll do
        // the pre-check again, which will now find the conflicting tuple
        // (unless it aborts before we get there).
        if (specConflict[0]) {
          list_free(recheckIndexes);
          continue vlock$again;
        }
        break;
      }
      // Since there was no insertion conflict, we're done
    } else {
      // insert the tuple normally
      table_tuple_insert(resultRelationDesc, slot, estate.es_output_cid, 0, null);
      // insert index entries for tuple
      if (resultRelInfo.ri_NumIndices > 0) {
        recheckIndexes = ExecInsertIndexTuples(resultRelInfo, estate, 0, slot, null, null);
      }
    }
  }
  if (canSetTag) {
    estate.es_processed++;
  }
  // If this insert is the result of a partition key update that moved the
  // tuple to a new partition, put this row into the transition NEW TABLE,
  // if there is one. We need to do this separately for DELETE and INSERT
  // because they happen on different tables.
  //
  // Pass the original unconverted tuple in 'tcs_original_insert_tuple', if
  // any, to allow the ExecAR* functions to save some work.
  if (mtstate.mt_transition_capture) {
    mtstate.mt_transition_capture.tcs_original_insert_tuple = tcs_original_insert_tuple[0];
  }
  ar_insert_trig_tcs = mtstate.mt_transition_capture;
  if (mtstate.operation === CMD_UPDATE && mtstate.mt_transition_capture !== null && mtstate.mt_transition_capture.tcs_update_new_table) {
    ExecARUpdateTriggers(estate, resultRelInfo, null, null, null, null, slot, null, mtstate.mt_transition_capture, false);
    // We've already captured the NEW TABLE row, so make sure any AR
    // INSERT trigger fired below doesn't capture it again.
    ar_insert_trig_tcs = null;
  }
  // AFTER ROW INSERT Triggers
  ExecARInsertTriggers(estate, resultRelInfo, slot, recheckIndexes, ar_insert_trig_tcs);
  if (mtstate.mt_transition_capture) {
    mtstate.mt_transition_capture.tcs_original_insert_tuple = null;
  }
  list_free(recheckIndexes);
  // Check any WITH CHECK OPTION constraints from parent views.  We are
  // required to do this after testing all constraints and uniqueness
  // violations per the SQL spec, so we do it after actually inserting the
  // record into the heap and all indexes.
  //
  // ExecWithCheckOptions will elog(ERROR) if a violation is found, so the
  // tuple will never be seen, if it violates the WITH CHECK OPTION.
  //
  // ExecWithCheckOptions() will skip any WCOs which are not of the kind we
  // are looking for at this point.
  if (resultRelInfo.ri_WithCheckOptions !== null) {
    ExecWithCheckOptions(WCO_VIEW_CHECK, resultRelInfo, slot, estate);
  }
  // Process RETURNING if present
  if (resultRelInfo.ri_projectReturning) {
    let oldSlot: TupleTableSlot = null;
    // If this is part of a cross-partition UPDATE, and the RETURNING list
    // refers to any OLD columns, ExecDelete() will have saved the tuple
    // deleted from the original partition, which we must use here to
    // compute the OLD column values.  Otherwise, all OLD column values
    // will be NULL.
    if (context.cpDeletedSlot) {
      let tupconv_map: TupleConversionMap = null;
      // Convert the OLD tuple to the new partition's format/slot, if
      // needed.  Note that ExecDelete() already converted it to the
      // root's partition's format/slot.
      oldSlot = context.cpDeletedSlot;
      tupconv_map = ExecGetRootToChildMap(resultRelInfo, estate);
      if (tupconv_map !== null) {
        oldSlot = execute_attr_map_slot(tupconv_map.attrMap, oldSlot, ExecGetReturningSlot(estate, resultRelInfo));
        oldSlot.tts_tableOid = context.cpDeletedSlot.tts_tableOid;
        ItemPointerCopy(context.cpDeletedSlot.tts_tid, oldSlot.tts_tid);
      }
    }
    result = ExecProcessReturning(context, resultRelInfo, false, oldSlot, slot, planSlot);
    // For a cross-partition UPDATE, release the old tuple, first making
    // sure that the result slot has a local copy of any pass-by-reference
    // values.
    if (context.cpDeletedSlot) {
      ExecMaterializeSlot(result);
      ExecClearTuple(oldSlot);
      if (context.cpDeletedSlot !== oldSlot) {
        ExecClearTuple(context.cpDeletedSlot);
      }
      context.cpDeletedSlot = null;
    }
  }
  if (inserted_tuple) {
    inserted_tuple[0] = slot;
  }
  if (insert_destrel) {
    insert_destrel[0] = resultRelInfo;
  }
  return result;
}

/**
 *   ExecBatchInsert
 *
 *   Insert multiple tuples in an efficient way.
 *   Currently, this handles inserting into a foreign table without
 *   RETURNING clause.
 */
export function ExecBatchInsert(mtstate: ModifyTableState, resultRelInfo: ResultRelInfo, slots: Arr<TupleTableSlot>, planSlots: Arr<TupleTableSlot>, numSlots: number, estate: EState, canSetTag: boolean): void {
  let i: number = 0;
  const numInserted = [numSlots];
  let slot: TupleTableSlot = null;
  let rslots: Arr<TupleTableSlot> = null;
  // insert into foreign table: let the FDW do it
  rslots = resultRelInfo.ri_FdwRoutine.ExecForeignBatchInsert(estate, resultRelInfo, slots, planSlots, numInserted);
  // XXX An FDW may report more rows than we gave it, which would lead to
  // buffer overruns in the loop below.  We clamp the count so that
  // statements that happen to work today keep working, at the cost of
  // misreporting the number of rows.  This is a stopgap; a proper fix means
  // reworking the batch insert API.
  numInserted[0] = numInserted[0] < numSlots ? numInserted[0] : numSlots;
  for (i = 0; i < numInserted[0]; i++) {
    slot = rslots[i];
    // AFTER ROW Triggers might reference the tableoid column, so
    // (re-)initialize tts_tableOid before evaluating them.
    slot.tts_tableOid = resultRelInfo.ri_RelationDesc.rd_id;
    // AFTER ROW INSERT Triggers
    ExecARInsertTriggers(estate, resultRelInfo, slot, null, mtstate.mt_transition_capture);
    // Check any WITH CHECK OPTION constraints from parent views.  See the
    // comment in ExecInsert.
    if (resultRelInfo.ri_WithCheckOptions !== null) {
      ExecWithCheckOptions(WCO_VIEW_CHECK, resultRelInfo, slot, estate);
    }
  }
  if (canSetTag && numInserted[0] > 0) {
    estate.es_processed = BigInt.asUintN(64, estate.es_processed + BigInt.asUintN(64, BigInt(numInserted[0])));
  }
  // Clean up all the slots, ready for the next batch
  for (i = 0; i < numSlots; i++) {
    ExecClearTuple(slots[i]);
    ExecClearTuple(planSlots[i]);
  }
  resultRelInfo.ri_NumSlots = 0;
}

/** ExecPendingInserts -- flushes all pending inserts to the foreign tables */
export function ExecPendingInserts(estate: EState): void {
  let l1: ListCell = null;
  let l2: ListCell = null;
  for (let l1__state = { l1: estate.es_insert_pending_result_relations, l2: estate.es_insert_pending_modifytables, i: 0 } as ForBothState; (l1 = l1__state.l1 !== null && l1__state.i < l1__state.l1.length ? ListCell.at(l1__state.l1.elements, l1__state.i) : null, l2 = l1__state.l2 !== null && l1__state.i < l1__state.l2.length ? ListCell.at(l1__state.l2.elements, l1__state.i) : null, l1 !== null && l2 !== null); l1__state.i++) {
    const resultRelInfo: ResultRelInfo = l1.ptr_value;
    const mtstate: ModifyTableState = l2.ptr_value;
    ExecBatchInsert(mtstate, resultRelInfo, resultRelInfo.ri_Slots, resultRelInfo.ri_PlanSlots, resultRelInfo.ri_NumSlots, estate, mtstate.canSetTag);
  }
  list_free(estate.es_insert_pending_result_relations);
  list_free(estate.es_insert_pending_modifytables);
  estate.es_insert_pending_result_relations = null;
  estate.es_insert_pending_modifytables = null;
}

/**
 * ExecDeletePrologue -- subroutine for ExecDelete
 *
 * Prepare executor state for DELETE.  Actually, the only thing we have to do
 * here is execute BEFORE ROW triggers.  We return false if one of them makes
 * the delete a no-op; otherwise, return true.
 */
export function ExecDeletePrologue(context: ModifyTableContext, resultRelInfo: ResultRelInfo, tupleid: ItemPointerData, oldtuple: HeapTupleData, epqreturnslot: Arr<TupleTableSlot>, result: Arr<TM_Result>): boolean {
  if (result) {
    result[0] = TM_Ok;
  }
  // BEFORE ROW DELETE triggers
  if (resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_delete_before_row) {
    // Flush any pending inserts, so rows are visible to the triggers
    if (context.estate.es_insert_pending_result_relations !== null) {
      ExecPendingInserts(context.estate);
    }
    return ExecBRDeleteTriggers(context.estate, context.epqstate, resultRelInfo, tupleid, oldtuple, epqreturnslot, result, context.tmfd, context.mtstate.operation === CMD_MERGE);
  }
  return true;
}

/**
 * ExecDeleteAct -- subroutine for ExecDelete
 *
 * Actually delete the tuple from a plain table.
 *
 * Caller is in charge of doing EvalPlanQual as necessary
 */
export function ExecDeleteAct(context: ModifyTableContext, resultRelInfo: ResultRelInfo, tupleid: ItemPointerData, changingPart: boolean): TM_Result {
  const estate: EState = context.estate;
  let options: number = 0;
  if (changingPart) {
    options = (options | TABLE_DELETE_CHANGING_PARTITION) >>> 0;
  }
  return table_tuple_delete(resultRelInfo.ri_RelationDesc, tupleid, estate.es_output_cid, options, estate.es_snapshot, estate.es_crosscheck_snapshot, true, context.tmfd);
  // wait for commit
}

/**
 * ExecDeleteEpilogue -- subroutine for ExecDelete
 *
 * Closing steps of tuple deletion; this invokes AFTER FOR EACH ROW triggers,
 * including the UPDATE triggers if the deletion is being done as part of a
 * cross-partition tuple move.
 */
export function ExecDeleteEpilogue(context: ModifyTableContext, resultRelInfo: ResultRelInfo, tupleid: ItemPointerData, oldtuple: HeapTupleData, changingPart: boolean): void {
  const mtstate: ModifyTableState = context.mtstate;
  const estate: EState = context.estate;
  let ar_delete_trig_tcs: TransitionCaptureState = null;
  // If this delete is the result of a partition key update that moved the
  // tuple to a new partition, put this row into the transition OLD TABLE,
  // if there is one. We need to do this separately for DELETE and INSERT
  // because they happen on different tables.
  ar_delete_trig_tcs = mtstate.mt_transition_capture;
  if (mtstate.operation === CMD_UPDATE && mtstate.mt_transition_capture !== null && mtstate.mt_transition_capture.tcs_update_old_table) {
    ExecARUpdateTriggers(estate, resultRelInfo, null, null, tupleid, oldtuple, null, null, mtstate.mt_transition_capture, false);
    // We've already captured the OLD TABLE row, so make sure any AR
    // DELETE trigger fired below doesn't capture it again.
    ar_delete_trig_tcs = null;
  }
  // AFTER ROW DELETE Triggers
  ExecARDeleteTriggers(estate, resultRelInfo, tupleid, oldtuple, ar_delete_trig_tcs, changingPart);
}

/**
 *   ExecDelete
 *
 *   DELETE is like UPDATE, except that we delete the tuple and no
 *   index modifications are needed.
 *
 *   When deleting from a table, tupleid identifies the tuple to delete and
 *   oldtuple is NULL.  When deleting through a view INSTEAD OF trigger,
 *   oldtuple is passed to the triggers and identifies what to delete, and
 *   tupleid is invalid.  When deleting from a foreign table, tupleid is
 *   invalid; the FDW has to figure out which row to delete using data from
 *   the planSlot.  oldtuple is passed to foreign table triggers; it is
 *   NULL when the foreign table has no relevant triggers.  We use
 *   tupleDeleted to indicate whether the tuple is actually deleted,
 *   callers can use it to decide whether to continue the operation.  When
 *   this DELETE is a part of an UPDATE of partition-key, then the slot
 *   returned by EvalPlanQual() is passed back using output parameter
 *   epqreturnslot.
 *
 *   Returns RETURNING result if any, otherwise NULL.
 */
export function ExecDelete(context: ModifyTableContext, resultRelInfo: ResultRelInfo, tupleid: ItemPointerData, oldtuple: HeapTupleData, processReturning: boolean, changingPart: boolean, canSetTag: boolean, tmresult: Arr<TM_Result>, tupleDeleted: Arr<boolean>, epqreturnslot: Arr<TupleTableSlot>): TupleTableSlot {
  const estate: EState = context.estate;
  const resultRelationDesc: RelationData = resultRelInfo.ri_RelationDesc;
  let slot: TupleTableSlot = null;
  let result: TM_Result = 0;
  let saveOld: boolean = false;
  if (tupleDeleted) {
    tupleDeleted[0] = false;
  }
  // Prepare for the delete.  This includes BEFORE ROW triggers, so we're
  // done if it says we are.
  if (!ExecDeletePrologue(context, resultRelInfo, tupleid, oldtuple, epqreturnslot, tmresult)) {
    return null;
  }
  // INSTEAD OF ROW DELETE Triggers
  if (resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_delete_instead_row) {
    let dodelete: boolean = false;
    dodelete = ExecIRDeleteTriggers(estate, resultRelInfo, oldtuple);
    if (!dodelete) { // "do nothing"
      return null;
    }
  } else if (resultRelInfo.ri_FdwRoutine) {
    // delete from foreign table: let the FDW do it
    //
    // We offer the returning slot as a place to store RETURNING data,
    // although the FDW can return some other slot if it wants.
    slot = ExecGetReturningSlot(estate, resultRelInfo);
    slot = resultRelInfo.ri_FdwRoutine.ExecForeignDelete(estate, resultRelInfo, slot, context.planSlot);
    if (slot === null) {
      // "do nothing"
      return null;
    }
    // RETURNING expressions might reference the tableoid column, so
    // (re)initialize tts_tableOid before evaluating them.
    if ((slot.tts_flags & 2) !== 0) {
      ExecStoreAllNullTuple(slot);
    }
    slot.tts_tableOid = resultRelationDesc.rd_id;
  } else {
    ldelete$again: for (;;) {
      // delete the tuple
      //
      // Note: if context->estate->es_crosscheck_snapshot isn't
      // InvalidSnapshot, we check that the row to be deleted is visible to
      // that snapshot, and throw a can't-serialize error if not. This is a
      // special-case behavior needed for referential integrity updates in
      // transaction-snapshot mode transactions.
      result = ExecDeleteAct(context, resultRelInfo, tupleid, changingPart);
      if (tmresult) {
        tmresult[0] = result;
      }
      switch (result) {
        case TM_SelfModified:
          // The target tuple was already updated or deleted by the
          // current command, or by a later command in the current
          // transaction.  The former case is possible in a join DELETE
          // where multiple tuples join to the same target tuple. This
          // is somewhat questionable, but Postgres has always allowed
          // it: we just ignore additional deletion attempts.
          //
          // The latter case arises if the tuple is modified by a
          // command in a BEFORE trigger, or perhaps by a command in a
          // volatile function used in the query.  In such situations we
          // should not ignore the deletion, but it is equally unsafe to
          // proceed.  We don't want to discard the original DELETE
          // while keeping the triggered actions based on its deletion;
          // and it would be no better to allow the original DELETE
          // while discarding updates that it triggered.  The row update
          // carries some information that might be important according
          // to business rules; so throwing an error is the only safe
          // course.
          //
          // If a trigger actually intends this type of interaction, it
          // can re-execute the DELETE and then return NULL to cancel
          // the outer delete.
          if (context.tmfd.cmax !== estate.es_output_cid) {
            throw ereport(21, $c, 1734, 'ExecDelete')(errcode(450), errmsg("tuple to be deleted was already modified by an operation triggered by the current command"), errhint("Consider using an AFTER trigger instead of a BEFORE trigger to propagate changes to other rows."));
          }
          // Else, already deleted by self; nothing to do
          return null;
        case TM_Ok:
          break;
        case TM_Updated:
          {
            let inputslot: TupleTableSlot = null;
            let epqslot: TupleTableSlot = null;
            if (XactIsoLevel >= 2) {
              throw ereport(21, $c, 1751, 'ExecDelete')(errcode(16777220), errmsg("could not serialize access due to concurrent update"));
            }
            // Already know that we're going to need to do EPQ, so
            // fetch tuple directly into the right slot.
            EvalPlanQualBegin(context.epqstate);
            inputslot = EvalPlanQualSlot(context.epqstate, resultRelationDesc, resultRelInfo.ri_RangeTableIndex);
            result = table_tuple_lock(resultRelationDesc, tupleid, estate.es_snapshot, inputslot, estate.es_output_cid, LockTupleExclusive, LockWaitBlock, TUPLE_LOCK_FLAG_FIND_LAST_VERSION, context.tmfd);
            switch (result) {
              case TM_Ok:
                epqslot = EvalPlanQual(context.epqstate, resultRelationDesc, resultRelInfo.ri_RangeTableIndex, inputslot);
                if (epqslot === null || (epqslot.tts_flags & 2) !== 0) {
                  // Tuple not passing quals anymore, exiting...
                  return null;
                }
                // If requested, skip delete and pass back the
                // updated row.
                if (epqreturnslot) {
                  epqreturnslot[0] = epqslot;
                  return null;
                } else {
                  continue ldelete$again;
                }
              case TM_SelfModified:
                // This can be reached when following an update
                // chain from a tuple updated by another session,
                // reaching a tuple that was already updated in
                // this transaction. If previously updated by this
                // command, ignore the delete, otherwise error
                // out.
                //
                // See also TM_SelfModified response to
                // table_tuple_delete() above.
                if (context.tmfd.cmax !== estate.es_output_cid) {
                  throw ereport(21, $c, 1808, 'ExecDelete')(errcode(450), errmsg("tuple to be deleted was already modified by an operation triggered by the current command"), errhint("Consider using an AFTER trigger instead of a BEFORE trigger to propagate changes to other rows."));
                }
                return null;
              case TM_Deleted:
                // tuple already deleted; nothing to do
                return null;
              default:
                // TM_Invisible should be impossible because we're
                // waiting for updated row versions, and would
                // already have errored out if the first version
                // is invisible.
                //
                // TM_Updated should be impossible, because we're
                // locking the latest version via
                // TUPLE_LOCK_FLAG_FIND_LAST_VERSION.
                throw elog(21, $c, 1830, 'ExecDelete')("unexpected table_tuple_lock status: %u", result);
                return null;
            }
            break;
          }
        case TM_Deleted:
          if (XactIsoLevel >= 2) {
            throw ereport(21, $c, 1841, 'ExecDelete')(errcode(16777220), errmsg("could not serialize access due to concurrent delete"));
          }
          // tuple already deleted; nothing to do
          return null;
        default:
          throw elog(21, $c, 1848, 'ExecDelete')("unrecognized table_tuple_delete status: %u", result);
          return null;
      }
      break;
    }
    // Note: Normally one would think that we have to delete index tuples
    // associated with the heap tuple now...
    //
    // ... but in POSTGRES, we have no need to do this because VACUUM will
    // take care of it later.  We can't delete index tuples immediately
    // anyway, since the tuple is still visible to other transactions.
  }
  if (canSetTag) {
    estate.es_processed++;
  }
  // Tell caller that the delete actually happened.
  if (tupleDeleted) {
    tupleDeleted[0] = true;
  }
  ExecDeleteEpilogue(context, resultRelInfo, tupleid, oldtuple, changingPart);
  // Process RETURNING if present and if requested.
  //
  // If this is part of a cross-partition UPDATE, and the RETURNING list
  // refers to any OLD column values, save the old tuple here for later
  // processing of the RETURNING list by ExecInsert().
  saveOld = changingPart && resultRelInfo.ri_projectReturning !== null && (resultRelInfo.ri_projectReturning.pi_state.flags & EEO_FLAG_HAS_OLD) !== 0;
  if (resultRelInfo.ri_projectReturning !== null && (processReturning || saveOld)) {
    // We have to put the target tuple into a slot, which means first we
    // gotta fetch it.  We can use the trigger tuple slot.
    let rslot: TupleTableSlot = null;
    if (resultRelInfo.ri_FdwRoutine) {
      // FDW must have provided a slot containing the deleted row
    } else {
      slot = ExecGetReturningSlot(estate, resultRelInfo);
      if (oldtuple !== null) {
        ExecForceStoreHeapTuple(oldtuple, slot, false);
      } else {
        if (!table_tuple_fetch_row_version(resultRelationDesc, tupleid, SnapshotAnyData, slot)) {
          throw elog(21, $c, 1906, 'ExecDelete')("failed to fetch deleted tuple for DELETE RETURNING");
        }
      }
    }
    // If required, save the old tuple for later processing of the
    // RETURNING list by ExecInsert().
    if (saveOld) {
      let tupconv_map: TupleConversionMap = null;
      // Convert the tuple into the root partition's format/slot, if
      // needed.  ExecInsert() will then convert it to the new
      // partition's format/slot, if necessary.
      tupconv_map = ExecGetChildToRootMap(resultRelInfo);
      if (tupconv_map !== null) {
        const rootRelInfo: ResultRelInfo = context.mtstate.rootResultRelInfo;
        const oldSlot: TupleTableSlot = slot;
        slot = execute_attr_map_slot(tupconv_map.attrMap, slot, ExecGetReturningSlot(estate, rootRelInfo));
        slot.tts_tableOid = oldSlot.tts_tableOid;
        ItemPointerCopy(oldSlot.tts_tid, slot.tts_tid);
      }
      context.cpDeletedSlot = slot;
      return null;
    }
    rslot = ExecProcessReturning(context, resultRelInfo, true, slot, null, context.planSlot);
    // Before releasing the target tuple again, make sure rslot has a
    // local copy of any pass-by-reference values.
    ExecMaterializeSlot(rslot);
    ExecClearTuple(slot);
    return rslot;
  }
  return null;
}

/**
 * ExecCrossPartitionUpdate --- Move an updated tuple to another partition.
 *
 * This works by first deleting the old tuple from the current partition,
 * followed by inserting the new tuple into the root parent table, that is,
 * mtstate->rootResultRelInfo.  It will be re-routed from there to the
 * correct partition.
 *
 * Returns true if the tuple has been successfully moved, or if it's found
 * that the tuple was concurrently deleted so there's nothing more to do
 * for the caller.
 *
 * False is returned if the tuple we're trying to move is found to have been
 * concurrently updated.  In that case, the caller must check if the updated
 * tuple that's returned in *retry_slot still needs to be re-routed, and call
 * this function again or perform a regular update accordingly.  For MERGE,
 * the updated tuple is not returned in *retry_slot; it has its own retry
 * logic.
 */
export function ExecCrossPartitionUpdate(context: ModifyTableContext, resultRelInfo: ResultRelInfo, tupleid: ItemPointerData, oldtuple: HeapTupleData, slot: TupleTableSlot, canSetTag: boolean, updateCxt: UpdateContext, tmresult: Arr<TM_Result>, retry_slot: Arr<TupleTableSlot>, inserted_tuple: Arr<TupleTableSlot>, insert_destrel: Arr<ResultRelInfo>): boolean {
  const mtstate: ModifyTableState = context.mtstate;
  const estate: EState = mtstate.state;
  let tupconv_map: TupleConversionMap = null;
  const tuple_deleted = [false];
  const epqslot = [null] as Arr<TupleTableSlot>;
  context.cpDeletedSlot = null;
  context.cpUpdateReturningSlot = null;
  retry_slot[0] = null;
  // Disallow an INSERT ON CONFLICT DO UPDATE that causes the original row
  // to migrate to a different partition.  Maybe this can be implemented
  // some day, but it seems a fringe feature with little redeeming value.
  if ((mtstate.plan as any as ModifyTable).onConflictAction === ONCONFLICT_UPDATE) {
    throw ereport(21, $c, 2007, 'ExecCrossPartitionUpdate')(errcode(1088), errmsg("invalid ON UPDATE specification"), errdetail("The result tuple would appear in a different partition than the original tuple."));
  }
  // When an UPDATE is run directly on a leaf partition, simply fail with a
  // partition constraint violation error.
  if (resultRelInfo === mtstate.rootResultRelInfo) {
    ExecPartitionCheckEmitError(resultRelInfo, slot, estate);
  }
  // Initialize tuple routing info if not already done.
  if (mtstate.mt_partition_tuple_routing === null) {
    const rootRel: RelationData = mtstate.rootResultRelInfo.ri_RelationDesc;
    let oldcxt: MemoryContextData = null;
    // Things built here have to last for the query duration.
    oldcxt = MemoryContextSwitchTo(estate.es_query_cxt);
    mtstate.mt_partition_tuple_routing = ExecSetupPartitionTupleRouting(estate, rootRel);
    // Before a partition's tuple can be re-routed, it must first be
    // converted to the root's format, so we'll need a slot for storing
    // such tuples.
    mtstate.mt_root_tuple_slot = table_slot_create(rootRel, null);
    MemoryContextSwitchTo(oldcxt);
  }
  // Row movement, part 1.  Delete the tuple, but skip RETURNING processing.
  // We want to return rows from INSERT.
  ExecDelete(context, resultRelInfo, tupleid, oldtuple, false, true, false, tmresult, tuple_deleted, epqslot);
  // processReturning
  // changingPart
  // canSetTag
  // For some reason if DELETE didn't happen (e.g. trigger prevented it, or
  // it was already deleted by self, or it was concurrently deleted by
  // another transaction), then we should skip the insert as well;
  // otherwise, an UPDATE could cause an increase in the total number of
  // rows across all partitions, which is clearly wrong.
  //
  // For a normal UPDATE, the case where the tuple has been the subject of a
  // concurrent UPDATE or DELETE would be handled by the EvalPlanQual
  // machinery, but for an UPDATE that we've translated into a DELETE from
  // this partition and an INSERT into some other partition, that's not
  // available, because CTID chains can't span relation boundaries.  We
  // mimic the semantics to a limited extent by skipping the INSERT if the
  // DELETE fails to find a tuple.  This ensures that two concurrent
  // attempts to UPDATE the same tuple at the same time can't turn one tuple
  // into two, and that an UPDATE of a just-deleted tuple can't resurrect
  // it.
  if (!tuple_deleted[0]) {
    // epqslot will be typically NULL.  But when ExecDelete() finds that
    // another transaction has concurrently updated the same row, it
    // re-fetches the row, skips the delete, and epqslot is set to the
    // re-fetched tuple slot.  In that case, we need to do all the checks
    // again.  For MERGE, we leave everything to the caller (it must do
    // additional rechecking, and might end up executing a different
    // action entirely).
    if (mtstate.operation === CMD_MERGE) {
      return tmresult[0] === TM_Ok;
    } else if (epqslot[0] === null || (epqslot[0].tts_flags & 2) !== 0) {
      return true;
    } else {
      // Fetch the most recent version of old tuple.
      let oldSlot: TupleTableSlot = null;
      // ... but first, make sure ri_oldTupleSlot is initialized.
      if (!resultRelInfo.ri_projectNewInfoValid) {
        ExecInitUpdateProjection(mtstate, resultRelInfo);
      }
      oldSlot = resultRelInfo.ri_oldTupleSlot;
      if (!table_tuple_fetch_row_version(resultRelInfo.ri_RelationDesc, tupleid, SnapshotAnyData, oldSlot)) {
        throw elog(21, $c, 2099, 'ExecCrossPartitionUpdate')("failed to fetch tuple being updated");
      }
      // and project the new tuple to retry the UPDATE with
      retry_slot[0] = ExecGetUpdateNewTuple(resultRelInfo, epqslot[0], oldSlot);
      return false;
    }
  }
  // resultRelInfo is one of the per-relation resultRelInfos.  So we should
  // convert the tuple into root's tuple descriptor if needed, since
  // ExecInsert() starts the search from root.
  tupconv_map = ExecGetChildToRootMap(resultRelInfo);
  if (tupconv_map !== null) {
    slot = execute_attr_map_slot(tupconv_map.attrMap, slot, mtstate.mt_root_tuple_slot);
  }
  // Tuple routing starts from the root table.
  context.cpUpdateReturningSlot = ExecInsert(context, mtstate.rootResultRelInfo, slot, canSetTag, inserted_tuple, insert_destrel);
  // We're done moving.
  return true;
}

/**
 * ExecUpdatePrologue -- subroutine for ExecUpdate
 *
 * Prepare executor state for UPDATE.  This includes running BEFORE ROW
 * triggers.  We return false if one of them makes the update a no-op;
 * otherwise, return true.
 */
export function ExecUpdatePrologue(context: ModifyTableContext, resultRelInfo: ResultRelInfo, tupleid: ItemPointerData, oldtuple: HeapTupleData, slot: TupleTableSlot, result: Arr<TM_Result>): boolean {
  const resultRelationDesc: RelationData = resultRelInfo.ri_RelationDesc;
  if (result) {
    result[0] = TM_Ok;
  }
  ExecMaterializeSlot(slot);
  // Open the table's indexes, if we have not done so already, so that we
  // can add new index entries for the updated tuple.
  if (resultRelationDesc.rd_rel.relhasindex && resultRelInfo.ri_IndexRelationDescs === null) {
    ExecOpenIndices(resultRelInfo, false);
  }
  // BEFORE ROW UPDATE triggers
  if (resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_update_before_row) {
    // Flush any pending inserts, so rows are visible to the triggers
    if (context.estate.es_insert_pending_result_relations !== null) {
      ExecPendingInserts(context.estate);
    }
    return ExecBRUpdateTriggers(context.estate, context.epqstate, resultRelInfo, tupleid, oldtuple, slot, result, context.tmfd, context.mtstate.operation === CMD_MERGE);
  }
  return true;
}

/**
 * ExecUpdatePrepareSlot -- subroutine for ExecUpdateAct
 *
 * Apply the final modifications to the tuple slot before the update.
 * (This is split out because we also need it in the foreign-table code path.)
 */
export function ExecUpdatePrepareSlot(resultRelInfo: ResultRelInfo, slot: TupleTableSlot, estate: EState): void {
  const resultRelationDesc: RelationData = resultRelInfo.ri_RelationDesc;
  // Constraints and GENERATED expressions might reference the tableoid
  // column, so (re-)initialize tts_tableOid before evaluating them.
  slot.tts_tableOid = resultRelationDesc.rd_id;
  // Compute stored generated columns
  if (resultRelationDesc.rd_att.constr !== null && resultRelationDesc.rd_att.constr.has_generated_stored) {
    ExecComputeStoredGenerated(resultRelInfo, estate, slot, CMD_UPDATE);
  }
}

/**
 * ExecUpdateAct -- subroutine for ExecUpdate
 *
 * Actually update the tuple, when operating on a plain table.  If the
 * table is a partition, and the command was called referencing an ancestor
 * partitioned table, this routine migrates the resulting tuple to another
 * partition.
 *
 * The caller is in charge of keeping indexes current as necessary.  The
 * caller is also in charge of doing EvalPlanQual if the tuple is found to
 * be concurrently updated.  However, in case of a cross-partition update,
 * this routine does it.
 */
export function ExecUpdateAct(context: ModifyTableContext, resultRelInfo: ResultRelInfo, tupleid: ItemPointerData, oldtuple: HeapTupleData, slot: TupleTableSlot, canSetTag: boolean, updateCxt: UpdateContext): TM_Result {
  let estate: EState = null;
  let resultRelationDesc: RelationData = null;
  let partition_constraint_failed: boolean = false;
  let result = [0];
  estate = context.estate;
  resultRelationDesc = resultRelInfo.ri_RelationDesc;
  updateCxt.crossPartUpdate = false;
  lreplace$again: for (;;) {
    // If we move the tuple to a new partition, we loop back here to recompute
    // GENERATED values (which are allowed to be different across partitions)
    // and recheck any RLS policies and constraints.  We do not fire any
    // BEFORE triggers of the new partition, however.
    // Fill in GENERATEd columns
    ExecUpdatePrepareSlot(resultRelInfo, slot, estate);
    // ensure slot is independent, consider e.g. EPQ
    ExecMaterializeSlot(slot);
    // If partition constraint fails, this row might get moved to another
    // partition, in which case we should check the RLS CHECK policy just
    // before inserting into the new partition, rather than doing it here.
    // This is because a trigger on that partition might again change the row.
    // So skip the WCO checks if the partition constraint fails.
    partition_constraint_failed = resultRelationDesc.rd_rel.relispartition && !ExecPartitionCheck(resultRelInfo, slot, estate, false);
    // Check any RLS UPDATE WITH CHECK policies
    if (!partition_constraint_failed && resultRelInfo.ri_WithCheckOptions !== null) {
      // ExecWithCheckOptions() will skip any WCOs which are not of the kind
      // we are looking for at this point.
      ExecWithCheckOptions(WCO_RLS_UPDATE_CHECK, resultRelInfo, slot, estate);
    }
    // If a partition check failed, try to move the row into the right
    // partition.
    if (partition_constraint_failed) {
      const inserted_tuple = [null] as Arr<TupleTableSlot>;
      const retry_slot = [null] as Arr<TupleTableSlot>;
      const insert_destrel = [null] as Arr<ResultRelInfo>;
      // ExecCrossPartitionUpdate will first DELETE the row from the
      // partition it's currently in and then insert it back into the root
      // table, which will re-route it to the correct partition.  However,
      // if the tuple has been concurrently updated, a retry is needed.
      if (ExecCrossPartitionUpdate(context, resultRelInfo, tupleid, oldtuple, slot, canSetTag, updateCxt, result, retry_slot, inserted_tuple, insert_destrel)) {
        // success!
        updateCxt.crossPartUpdate = true;
        // If the partitioned table being updated is referenced in foreign
        // keys, queue up trigger events to check that none of them were
        // violated.  No special treatment is needed in
        // non-cross-partition update situations, because the leaf
        // partition's AR update triggers will take care of that.  During
        // cross-partition updates implemented as delete on the source
        // partition followed by insert on the destination partition,
        // AR-UPDATE triggers of the root table (that is, the table
        // mentioned in the query) must be fired.
        //
        // NULL insert_destrel means that the move failed to occur, that
        // is, the update failed, so no need to anything in that case.
        if (insert_destrel[0] !== null && resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_update_after_row) {
          ExecCrossPartitionUpdateForeignKey(context, resultRelInfo, insert_destrel[0], tupleid, slot, inserted_tuple[0]);
        }
        return TM_Ok;
      }
      // No luck, a retry is needed.  If running MERGE, we do not do so
      // here; instead let it handle that on its own rules.
      if (context.mtstate.operation === CMD_MERGE) {
        return result[0];
      }
      // ExecCrossPartitionUpdate installed an updated version of the new
      // tuple in the retry slot; start over.
      slot = retry_slot[0];
      continue lreplace$again;
    }
    // Check the constraints of the tuple.  We've already checked the
    // partition constraint above; however, we must still ensure the tuple
    // passes all other constraints, so we will call ExecConstraints() and
    // have it validate all remaining checks.
    if (resultRelationDesc.rd_att.constr) {
      ExecConstraints(resultRelInfo, slot, estate);
    }
    // replace the heap tuple
    //
    // Note: if es_crosscheck_snapshot isn't InvalidSnapshot, we check that
    // the row to be updated is visible to that snapshot, and throw a
    // can't-serialize error if not. This is a special-case behavior needed
    // for referential integrity updates in transaction-snapshot mode
    // transactions.
    result[0] = table_tuple_update(resultRelationDesc, tupleid, slot, estate.es_output_cid, 0, estate.es_snapshot, estate.es_crosscheck_snapshot, true, context.tmfd, updateCxt.lockmode$, updateCxt.updateIndexes$);
    // wait for commit
    return result[0];
  }
}

/**
 * ExecUpdateEpilogue -- subroutine for ExecUpdate
 *
 * Closing steps of updating a tuple.  Must be called if ExecUpdateAct
 * returns indicating that the tuple was updated.
 */
export function ExecUpdateEpilogue(context: ModifyTableContext, updateCxt: UpdateContext, resultRelInfo: ResultRelInfo, tupleid: ItemPointerData, oldtuple: HeapTupleData, slot: TupleTableSlot): void {
  const mtstate: ModifyTableState = context.mtstate;
  let recheckIndexes: List = null;
  // insert index entries for tuple if necessary
  if (resultRelInfo.ri_NumIndices > 0 && updateCxt.updateIndexes !== TU_None) {
    let flags: number = EIIT_IS_UPDATE;
    if (updateCxt.updateIndexes === TU_Summarizing) {
      flags = (flags | EIIT_ONLY_SUMMARIZING) >>> 0;
    }
    recheckIndexes = ExecInsertIndexTuples(resultRelInfo, context.estate, flags, slot, null, null);
  }
  // AFTER ROW UPDATE Triggers
  ExecARUpdateTriggers(context.estate, resultRelInfo, null, null, tupleid, oldtuple, slot, recheckIndexes, mtstate.operation === CMD_INSERT ? mtstate.mt_oc_transition_capture : mtstate.mt_transition_capture, false);
  list_free(recheckIndexes);
  // Check any WITH CHECK OPTION constraints from parent views.  We are
  // required to do this after testing all constraints and uniqueness
  // violations per the SQL spec, so we do it after actually updating the
  // record in the heap and all indexes.
  //
  // ExecWithCheckOptions() will skip any WCOs which are not of the kind we
  // are looking for at this point.
  if (resultRelInfo.ri_WithCheckOptions !== null) {
    ExecWithCheckOptions(WCO_VIEW_CHECK, resultRelInfo, slot, context.estate);
  }
}

/**
 * Queues up an update event using the target root partitioned table's
 * trigger to check that a cross-partition update hasn't broken any foreign
 * keys pointing into it.
 */
export function ExecCrossPartitionUpdateForeignKey(context: ModifyTableContext, sourcePartInfo: ResultRelInfo, destPartInfo: ResultRelInfo, tupleid: ItemPointerData, oldslot: TupleTableSlot, newslot: TupleTableSlot): void {
  let lc: ListCell = null;
  let rootRelInfo: ResultRelInfo = null;
  let ancestorRels: List = null;
  rootRelInfo = sourcePartInfo.ri_RootResultRelInfo;
  ancestorRels = ExecGetAncestorResultRels(context.estate, sourcePartInfo);
  // For any foreign keys that point directly into a non-root ancestors of
  // the source partition, we can in theory fire an update event to enforce
  // those constraints using their triggers, if we could tell that both the
  // source and the destination partitions are under the same ancestor. But
  // for now, we simply report an error that those cannot be enforced.
  for (let lc__state = { l: ancestorRels, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rInfo: ResultRelInfo = lc.ptr_value;
    const trigdesc: TriggerDesc = rInfo.ri_TrigDesc;
    let has_noncloned_fkey: boolean = false;
    // Root ancestor's triggers will be processed.
    if (rInfo === rootRelInfo) {
      continue;
    }
    if (trigdesc !== null && trigdesc.trig_update_after_row) {
      for (let i: number = 0; i < trigdesc.numtriggers; i++) {
        const trig: Trigger = Trigger.at(trigdesc.triggers, i);
        if (!trig.tgisclone && RI_FKey_trigger_type(trig.tgfoid) === RI_TRIGGER_PK) {
          has_noncloned_fkey = true;
          break;
        }
      }
    }
    if (has_noncloned_fkey) {
      throw ereport(21, $c, 2463, 'ExecCrossPartitionUpdateForeignKey')(errcode(1088), errmsg("cannot move tuple across partitions when a non-root ancestor of the source partition is directly referenced in a foreign key"), errdetail("A foreign key points to ancestor \"%s\" but not the root ancestor \"%s\".", rInfo.ri_RelationDesc.rd_rel.relname.data, rootRelInfo.ri_RelationDesc.rd_rel.relname.data), errhint("Consider defining the foreign key on table \"%s\".", rootRelInfo.ri_RelationDesc.rd_rel.relname.data));
    }
  }
  // Perform the root table's triggers.
  ExecARUpdateTriggers(context.estate, rootRelInfo, sourcePartInfo, destPartInfo, tupleid, null, newslot, null, null, true);
}

/**
 *   ExecUpdate
 *
 *   note: we can't run UPDATE queries with transactions
 *   off because UPDATEs are actually INSERTs and our
 *   scan will mistakenly loop forever, updating the tuple
 *   it just inserted..  This should be fixed but until it
 *   is, we don't want to get stuck in an infinite loop
 *   which corrupts your database..
 *
 *   When updating a table, tupleid identifies the tuple to update and
 *   oldtuple is NULL.  When updating through a view INSTEAD OF trigger,
 *   oldtuple is passed to the triggers and identifies what to update, and
 *   tupleid is invalid.  When updating a foreign table, tupleid is
 *   invalid; the FDW has to figure out which row to update using data from
 *   the planSlot.  oldtuple is passed to foreign table triggers; it is
 *   NULL when the foreign table has no relevant triggers.
 *
 *   oldSlot contains the old tuple value.
 *   slot contains the new tuple value to be stored.
 *   planSlot is the output of the ModifyTable's subplan; we use it
 *   to access values from other input tables (for RETURNING),
 *   row-ID junk columns, etc.
 *
 *   Returns RETURNING result if any, otherwise NULL.  On exit, if tupleid
 *   had identified the tuple to update, it will identify the tuple
 *   actually updated after EvalPlanQual.
 */
export function ExecUpdate(context: ModifyTableContext, resultRelInfo: ResultRelInfo, tupleid: ItemPointerData, oldtuple: HeapTupleData, oldSlot: TupleTableSlot, slot: TupleTableSlot, canSetTag: boolean): TupleTableSlot {
  let lockedtid: ItemPointerData;
  const estate: EState = context.estate;
  const resultRelationDesc: RelationData = resultRelInfo.ri_RelationDesc;
  let result: TM_Result = 0;
  // abort the operation if not running transactions
  if (Mode === BootstrapProcessing) {
    throw elog(21, $c, 2522, 'ExecUpdate')("cannot UPDATE during bootstrap");
  }
  // Prepare for the update.  This includes BEFORE ROW triggers, so we're
  // done if it says we are.
  context.tmfd.traversed = false;
  if (!ExecUpdatePrologue(context, resultRelInfo, tupleid, oldtuple, slot, null)) {
    return null;
  }
  // If the target tuple was concurrently updated, the trigger code will
  // have done EPQ and updated tupleid, following the update chain.  In this
  // case, we must fetch the most recent version of old tuple for the
  // benefit of RETURNING.  Technically, we could get away with not doing
  // this, if there is no RETURNING clause, or it doesn't refer to OLD, but
  // it seems preferable to always ensure that the contents of oldSlot are
  // correct.
  if (context.tmfd.traversed) {
    if (!table_tuple_fetch_row_version(resultRelInfo.ri_RelationDesc, tupleid, SnapshotAnyData, oldSlot)) {
      throw elog(21, $c, 2547, 'ExecUpdate')("failed to re-fetch tuple updated during trigger execution");
    }
  }
  const updateCxt = new UpdateContext();
  // INSTEAD OF ROW UPDATE Triggers
  if (resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_update_instead_row) {
    if (!ExecIRUpdateTriggers(estate, resultRelInfo, oldtuple, slot)) {
      return null; // "do nothing"
    }
  } else if (resultRelInfo.ri_FdwRoutine) {
    // Fill in GENERATEd columns
    ExecUpdatePrepareSlot(resultRelInfo, slot, estate);
    // update in foreign table: let the FDW do it
    slot = resultRelInfo.ri_FdwRoutine.ExecForeignUpdate(estate, resultRelInfo, slot, context.planSlot);
    if (slot === null) {
      // "do nothing"
      return null;
    }
    // AFTER ROW Triggers or RETURNING expressions might reference the
    // tableoid column, so (re-)initialize tts_tableOid before evaluating
    // them.  (This covers the case where the FDW replaced the slot.)
    slot.tts_tableOid = resultRelationDesc.rd_id;
  } else {
    lockedtid = ItemPointerData.alloc();
    redo_act$again: for (;;) {
      // If we generate a new candidate tuple after EvalPlanQual testing, we
      // must loop back here to try again.  (We don't need to redo triggers,
      // however.  If there are any BEFORE triggers then trigger.c will have
      // done table_tuple_lock to lock the correct tuple, so there's no need
      // to do them again.)
      setPlain(lockedtid, tupleid, 6);
      result = ExecUpdateAct(context, resultRelInfo, tupleid, oldtuple, slot, canSetTag, updateCxt);
      // If ExecUpdateAct reports that a cross-partition update was done,
      // then the RETURNING tuple (if any) has been projected and there's
      // nothing else for us to do.
      if (updateCxt.crossPartUpdate) {
        return context.cpUpdateReturningSlot;
      }
      switch (result) {
        case TM_SelfModified:
          // The target tuple was already updated or deleted by the
          // current command, or by a later command in the current
          // transaction.  The former case is possible in a join UPDATE
          // where multiple tuples join to the same target tuple. This
          // is pretty questionable, but Postgres has always allowed it:
          // we just execute the first update action and ignore
          // additional update attempts.
          //
          // The latter case arises if the tuple is modified by a
          // command in a BEFORE trigger, or perhaps by a command in a
          // volatile function used in the query.  In such situations we
          // should not ignore the update, but it is equally unsafe to
          // proceed.  We don't want to discard the original UPDATE
          // while keeping the triggered actions based on it; and we
          // have no principled way to merge this update with the
          // previous ones.  So throwing an error is the only safe
          // course.
          //
          // If a trigger actually intends this type of interaction, it
          // can re-execute the UPDATE (assuming it can figure out how)
          // and then return NULL to cancel the outer update.
          if (context.tmfd.cmax !== estate.es_output_cid) {
            throw ereport(21, $c, 2633, 'ExecUpdate')(errcode(450), errmsg("tuple to be updated was already modified by an operation triggered by the current command"), errhint("Consider using an AFTER trigger instead of a BEFORE trigger to propagate changes to other rows."));
          }
          // Else, already updated by self; nothing to do
          return null;
        case TM_Ok:
          break;
        case TM_Updated:
          {
            let inputslot: TupleTableSlot = null;
            let epqslot: TupleTableSlot = null;
            if (XactIsoLevel >= 2) {
              throw ereport(21, $c, 2650, 'ExecUpdate')(errcode(16777220), errmsg("could not serialize access due to concurrent update"));
            }
            // Already know that we're going to need to do EPQ, so
            // fetch tuple directly into the right slot.
            inputslot = EvalPlanQualSlot(context.epqstate, resultRelationDesc, resultRelInfo.ri_RangeTableIndex);
            result = table_tuple_lock(resultRelationDesc, tupleid, estate.es_snapshot, inputslot, estate.es_output_cid, updateCxt.lockmode, LockWaitBlock, TUPLE_LOCK_FLAG_FIND_LAST_VERSION, context.tmfd);
            switch (result) {
              case TM_Ok:
                epqslot = EvalPlanQual(context.epqstate, resultRelationDesc, resultRelInfo.ri_RangeTableIndex, inputslot);
                if (epqslot === null || (epqslot.tts_flags & 2) !== 0) {
                  // Tuple not passing quals anymore, exiting...
                  return null;
                }
                // Make sure ri_oldTupleSlot is initialized.
                if (!resultRelInfo.ri_projectNewInfoValid) {
                  ExecInitUpdateProjection(context.mtstate, resultRelInfo);
                }
                if (resultRelInfo.ri_needLockTagTuple) {
                  UnlockTuple(resultRelationDesc, lockedtid, InplaceUpdateTupleLock);
                  LockTuple(resultRelationDesc, tupleid, InplaceUpdateTupleLock);
                }
                // Fetch the most recent version of old tuple.
                oldSlot = resultRelInfo.ri_oldTupleSlot;
                if (!table_tuple_fetch_row_version(resultRelationDesc, tupleid, SnapshotAnyData, oldSlot)) {
                  throw elog(21, $c, 2700, 'ExecUpdate')("failed to fetch tuple being updated");
                }
                slot = ExecGetUpdateNewTuple(resultRelInfo, epqslot, oldSlot);
                continue redo_act$again;
              case TM_Deleted:
                // tuple already deleted; nothing to do
                return null;
              case TM_SelfModified:
                // This can be reached when following an update
                // chain from a tuple updated by another session,
                // reaching a tuple that was already updated in
                // this transaction. If previously modified by
                // this command, ignore the redundant update,
                // otherwise error out.
                //
                // See also TM_SelfModified response to
                // table_tuple_update() above.
                if (context.tmfd.cmax !== estate.es_output_cid) {
                  throw ereport(21, $c, 2723, 'ExecUpdate')(errcode(450), errmsg("tuple to be updated was already modified by an operation triggered by the current command"), errhint("Consider using an AFTER trigger instead of a BEFORE trigger to propagate changes to other rows."));
                }
                return null;
              default:
                // see table_tuple_lock call in ExecDelete()
                throw elog(21, $c, 2731, 'ExecUpdate')("unexpected table_tuple_lock status: %u", result);
                return null;
            }
          }
          break;
        case TM_Deleted:
          if (XactIsoLevel >= 2) {
            throw ereport(21, $c, 2741, 'ExecUpdate')(errcode(16777220), errmsg("could not serialize access due to concurrent delete"));
          }
          // tuple already deleted; nothing to do
          return null;
        default:
          throw elog(21, $c, 2748, 'ExecUpdate')("unrecognized table_tuple_update status: %u", result);
          return null;
      }
      break;
    }
  }
  if (canSetTag) {
    estate.es_processed++;
  }
  ExecUpdateEpilogue(context, updateCxt, resultRelInfo, tupleid, oldtuple, slot);
  // Process RETURNING if present
  if (resultRelInfo.ri_projectReturning) {
    return ExecProcessReturning(context, resultRelInfo, false, oldSlot, slot, context.planSlot);
  }
  return null;
}

/**
 * ExecOnConflictLockRow --- lock the row for ON CONFLICT DO SELECT/UPDATE
 *
 * Try to lock tuple for update as part of speculative insertion for ON
 * CONFLICT DO UPDATE or ON CONFLICT DO SELECT FOR UPDATE/SHARE.
 *
 * Returns true if the row is successfully locked, or false if the caller must
 * retry the INSERT from scratch.
 */
export function ExecOnConflictLockRow(context: ModifyTableContext, existing: TupleTableSlot, conflictTid: ItemPointerData, relation: RelationData, lockmode: LockTupleMode, isUpdate: boolean): boolean {
  let test: TM_Result = 0;
  let xminDatum: Datum = 0;
  let xmin: TransactionId = 0;
  const isnull = [false];
  const tmfd = new TM_FailureData();
  // Lock tuple with lockmode.  Don't follow updates when tuple cannot be
  // locked without doing so.  A row locking conflict here means our
  // previous conclusion that the tuple is conclusively committed is not
  // true anymore.
  test = table_tuple_lock(relation, conflictTid, context.estate.es_snapshot, existing, context.estate.es_output_cid, lockmode, LockWaitBlock, 0, tmfd);
  switch (test) {
    case TM_Ok:
      // success!
      break;
    case TM_Invisible:
      // This can occur when a just inserted tuple is updated again in
      // the same command. E.g. because multiple rows with the same
      // conflicting key values are inserted.
      //
      // This is somewhat similar to the ExecUpdate() TM_SelfModified
      // case.  We do not want to proceed because it would lead to the
      // same row being updated a second time in some unspecified order,
      // and in contrast to plain UPDATEs there's no historical behavior
      // to break.
      //
      // It is the user's responsibility to prevent this situation from
      // occurring.  These problems are why the SQL standard similarly
      // specifies that for SQL MERGE, an exception must be raised in
      // the event of an attempt to update the same row twice.
      xminDatum = slot_getsysattr(existing, MinTransactionIdAttributeNumber, isnull);
      xmin = DatumGetTransactionId(xminDatum);
      if (TransactionIdIsCurrentTransactionId(xmin)) {
        throw ereport(21, $c, 2833, 'ExecOnConflictLockRow')(errcode(66), errmsg("%s command cannot affect row a second time", isUpdate ? $("ON CONFLICT DO UPDATE") : $("ON CONFLICT DO SELECT")), errhint("Ensure that no rows proposed for insertion within the same command have duplicate constrained values."));
      }
      // translator: %s is a SQL command name
      // This shouldn't happen
      throw elog(21, $c, 2841, 'ExecOnConflictLockRow')("attempted to lock invisible tuple");
      break;
    case TM_SelfModified:
      // This state should never be reached. As a dirty snapshot is used
      // to find conflicting tuples, speculative insertion wouldn't have
      // seen this row to conflict with.
      throw elog(21, $c, 2851, 'ExecOnConflictLockRow')("unexpected self-updated tuple");
      break;
    case TM_Updated:
      if (XactIsoLevel >= 2) {
        throw ereport(21, $c, 2856, 'ExecOnConflictLockRow')(errcode(16777220), errmsg("could not serialize access due to concurrent update"));
      }
      // Tell caller to try again from the very start.
      //
      // It does not make sense to use the usual EvalPlanQual() style
      // loop here, as the new version of the row might not conflict
      // anymore, or the conflicting tuple has actually been deleted.
      ExecClearTuple(existing);
      return false;
    case TM_Deleted:
      if (XactIsoLevel >= 2) {
        throw ereport(21, $c, 2872, 'ExecOnConflictLockRow')(errcode(16777220), errmsg("could not serialize access due to concurrent delete"));
      }
      // see TM_Updated case
      ExecClearTuple(existing);
      return false;
    default:
      throw elog(21, $c, 2881, 'ExecOnConflictLockRow')("unrecognized table_tuple_lock status: %u", test);
  }
  // Success, the tuple is locked.
  return true;
}

/**
 * ExecOnConflictUpdate --- execute UPDATE of INSERT ON CONFLICT DO UPDATE
 *
 * Try to lock tuple for update as part of speculative insertion.  If
 * a qual originating from ON CONFLICT DO UPDATE is satisfied, update
 * (but still lock row, even though it may not satisfy estate's
 * snapshot).
 *
 * Returns true if we're done (with or without an update), or false if
 * the caller must retry the INSERT from scratch.
 */
export function ExecOnConflictUpdate(context: ModifyTableContext, resultRelInfo: ResultRelInfo, conflictTid: ItemPointerData, excludedSlot: TupleTableSlot, canSetTag: boolean, returning: Arr<TupleTableSlot>): boolean {
  const mtstate: ModifyTableState = context.mtstate;
  const econtext: ExprContext = mtstate.ps_ExprContext;
  const relation: RelationData = resultRelInfo.ri_RelationDesc;
  const onConflictSetWhere: ExprState = resultRelInfo.ri_onConflict.oc_WhereClause;
  const existing: TupleTableSlot = resultRelInfo.ri_onConflict.oc_Existing;
  let lockmode: LockTupleMode = 0;
  // Parse analysis should have blocked ON CONFLICT for all system
  // relations, which includes these.  There's no fundamental obstacle to
  // supporting this; we'd just need to handle LOCKTAG_TUPLE like the other
  // ExecUpdate() caller.
  // Determine lock mode to use
  lockmode = ExecUpdateLockMode(context.estate, resultRelInfo);
  // Lock tuple for update
  if (!ExecOnConflictLockRow(context, existing, conflictTid, resultRelInfo.ri_RelationDesc, lockmode, true)) {
    return false;
  }
  // Verify that the tuple is visible to our MVCC snapshot if the current
  // isolation level mandates that.
  //
  // It's not sufficient to rely on the check within ExecUpdate() as e.g.
  // CONFLICT ... WHERE clause may prevent us from reaching that.
  //
  // This means we only ever continue when a new command in the current
  // transaction could see the row, even though in READ COMMITTED mode the
  // tuple will not be visible according to the current statement's
  // snapshot.  This is in line with the way UPDATE deals with newer tuple
  // versions.
  ExecCheckTupleVisible(context.estate, relation, existing);
  if (resultRelInfo.ri_WithCheckOptions !== null) {
    // Check target's existing tuple against the security quals that
    // determine whether the user is allowed to see and update it.  This
    // must happen before the ON CONFLICT WHERE clause is evaluated below,
    // since that clause is supplied by the user and could otherwise be
    // used to read a row that the user has no right to see.
    //
    // The rewriter creates UPDATE RLS checks/WCOs for UPDATE security
    // quals, and stores them as WCOs of "kind" WCO_RLS_CONFLICT_CHECK.
    // Since SELECT permission on the target table is always required for
    // INSERT ... ON CONFLICT DO UPDATE, the rewriter also adds SELECT RLS
    // checks/WCOs for SELECT security quals, using WCOs of the same kind,
    // and this check enforces them too.
    //
    // The rewriter also creates WCOs of "kind" WCO_VIEW_CONFLICT_CHECK
    // from the quals of any auto-updatable view the target relation was
    // reached through, so that the existing tuple must be visible through
    // each such view.  The checks run from the inside out: RLS first,
    // then each view's quals, innermost first (the rewriter lists them in
    // that order), and then finally the ON CONFLICT WHERE clause.  That
    // way a view's quals never see a row that the base relation or an
    // inner view hides, and the WHERE clause won't either.
    //
    // The rewriter will also have associated UPDATE-applicable straight
    // RLS checks/WCOs for the benefit of the ExecUpdate() call that
    // follows.  INSERTs and UPDATEs naturally have mutually exclusive WCO
    // kinds, so there is no danger of spurious over-enforcement in the
    // INSERT or UPDATE path.
    ExecWithCheckOptions(WCO_RLS_CONFLICT_CHECK, resultRelInfo, existing, mtstate.state);
    ExecWithCheckOptions(WCO_VIEW_CONFLICT_CHECK, resultRelInfo, existing, mtstate.state);
  }
  // Make tuple and any needed join variables available to ExecQual and
  // ExecProject.  The EXCLUDED tuple is installed in ecxt_innertuple, while
  // the target's existing tuple is installed in the scantuple.  EXCLUDED
  // has been made to reference INNER_VAR in setrefs.c, but there is no
  // other redirection.
  econtext.ecxt_scantuple = existing;
  econtext.ecxt_innertuple = excludedSlot;
  econtext.ecxt_outertuple = null;
  if (!ExecQual(onConflictSetWhere, econtext)) {
    ExecClearTuple(existing); // see return below
    if (mtstate.instrument) {
      mtstate.instrument.nfiltered1 += 1;
    }
    return true; // done with the tuple
  }
  // Project the new tuple version
  ExecProject(resultRelInfo.ri_onConflict.oc_ProjInfo);
  // Note that it is possible that the target tuple has been modified in
  // this session, after the above table_tuple_lock. We choose to not error
  // out in that case, in line with ExecUpdate's treatment of similar cases.
  // This can happen if an UPDATE is triggered from within ExecQual(),
  // ExecWithCheckOptions() or ExecProject() above, e.g. by selecting from a
  // wCTE in the ON CONFLICT's SET.
  // Execute UPDATE with projection
  returning[0] = ExecUpdate(context, resultRelInfo, conflictTid, null, existing, resultRelInfo.ri_onConflict.oc_ProjSlot, canSetTag);
  // Clear out existing tuple, as there might not be another conflict among
  // the next input rows. Don't want to hold resources till the end of the
  // query.  First though, make sure that the returning slot, if any, has a
  // local copy of any OLD pass-by-reference values, if it refers to any OLD
  // columns.
  if (returning[0] !== null && (resultRelInfo.ri_projectReturning.pi_state.flags & EEO_FLAG_HAS_OLD) !== 0) {
    ExecMaterializeSlot(returning[0]);
  }
  ExecClearTuple(existing);
  return true;
}

/**
 * ExecOnConflictSelect --- execute SELECT of INSERT ON CONFLICT DO SELECT
 *
 * If SELECT FOR UPDATE/SHARE is specified, try to lock tuple as part of
 * speculative insertion.  If a qual originating from ON CONFLICT DO SELECT is
 * satisfied, select (but still lock row, even though it may not satisfy
 * estate's snapshot).
 *
 * Returns true if we're done (with or without a select), or false if the
 * caller must retry the INSERT from scratch.
 */
export function ExecOnConflictSelect(context: ModifyTableContext, resultRelInfo: ResultRelInfo, conflictTid: ItemPointerData, excludedSlot: TupleTableSlot, canSetTag: boolean, returning: Arr<TupleTableSlot>): boolean {
  const mtstate: ModifyTableState = context.mtstate;
  const econtext: ExprContext = mtstate.ps_ExprContext;
  const relation: RelationData = resultRelInfo.ri_RelationDesc;
  const onConflictSelectWhere: ExprState = resultRelInfo.ri_onConflict.oc_WhereClause;
  const existing: TupleTableSlot = resultRelInfo.ri_onConflict.oc_Existing;
  const lockStrength: LockClauseStrength = resultRelInfo.ri_onConflict.oc_LockStrength;
  // Parse analysis should have blocked ON CONFLICT for all system
  // relations, which includes these.  There's no fundamental obstacle to
  // supporting this; we'd just need to handle LOCKTAG_TUPLE appropriately.
  // Fetch/lock existing tuple, according to the requested lock strength
  if (lockStrength === LCS_NONE) {
    if (!table_tuple_fetch_row_version(relation, conflictTid, SnapshotAnyData, existing)) {
      throw elog(21, $c, 3076, 'ExecOnConflictSelect')("failed to fetch conflicting tuple for ON CONFLICT");
    }
  } else {
    let lockmode: LockTupleMode = 0;
    switch (lockStrength) {
      case LCS_FORKEYSHARE:
        lockmode = LockTupleKeyShare;
        break;
      case LCS_FORSHARE:
        lockmode = LockTupleShare;
        break;
      case LCS_FORNOKEYUPDATE:
        lockmode = LockTupleNoKeyExclusive;
        break;
      case LCS_FORUPDATE:
        lockmode = LockTupleExclusive;
        break;
      default:
        throw elog(21, $c, 3097, 'ExecOnConflictSelect')("Unexpected lock strength %d", lockStrength | 0);
    }
    if (!ExecOnConflictLockRow(context, existing, conflictTid, resultRelInfo.ri_RelationDesc, lockmode, false)) {
      return false;
    }
  }
  // Verify that the tuple is visible to our MVCC snapshot if the current
  // isolation level mandates that.  See comments in ExecOnConflictUpdate().
  ExecCheckTupleVisible(context.estate, relation, existing);
  if (resultRelInfo.ri_WithCheckOptions !== null) {
    // Check target's existing tuple against the security quals that
    // determine whether the user is allowed to see it.  This must happen
    // before the ON CONFLICT WHERE clause is evaluated below; see
    // comments in ExecOnConflictUpdate().
    //
    // The rewriter creates WCOs from the USING quals of SELECT policies,
    // and stores them as WCOs of "kind" WCO_RLS_CONFLICT_CHECK.  If FOR
    // UPDATE/SHARE was specified, UPDATE permissions are required on the
    // target table, and the rewriter also adds WCOs built from the USING
    // quals of UPDATE policies, using WCOs of the same kind, and this
    // check enforces them too.
    //
    // The WCOs of "kind" WCO_VIEW_CONFLICT_CHECK, from the quals of any
    // auto-updatable view the target relation was reached through, come
    // after those, innermost view first, for the reasons given in
    // ExecOnConflictUpdate().
    ExecWithCheckOptions(WCO_RLS_CONFLICT_CHECK, resultRelInfo, existing, mtstate.state);
    ExecWithCheckOptions(WCO_VIEW_CONFLICT_CHECK, resultRelInfo, existing, mtstate.state);
  }
  // Make tuple and any needed join variables available to ExecQual.  The
  // EXCLUDED tuple is installed in ecxt_innertuple, while the target's
  // existing tuple is installed in the scantuple.  EXCLUDED has been made
  // to reference INNER_VAR in setrefs.c, but there is no other redirection.
  econtext.ecxt_scantuple = existing;
  econtext.ecxt_innertuple = excludedSlot;
  econtext.ecxt_outertuple = null;
  if (!ExecQual(onConflictSelectWhere, econtext)) {
    ExecClearTuple(existing); // see return below
    if (mtstate.instrument) {
      mtstate.instrument.nfiltered1 += 1;
    }
    return true; // done with the tuple
  }
  // RETURNING is required for DO SELECT
  returning[0] = ExecProcessReturning(context, resultRelInfo, false, existing, existing, context.planSlot);
  if (canSetTag) {
    context.estate.es_processed++;
  }
  // Before releasing the existing tuple, make sure that the returning slot
  // has a local copy of any pass-by-reference values.
  ExecMaterializeSlot(returning[0]);
  // Clear out existing tuple, as there might not be another conflict among
  // the next input rows. Don't want to hold resources till the end of the
  // query.
  ExecClearTuple(existing);
  return true;
}

/** Perform MERGE. */
export function ExecMerge(context: ModifyTableContext, resultRelInfo: ResultRelInfo, tupleid: ItemPointerData, oldtuple: HeapTupleData, canSetTag: boolean): TupleTableSlot {
  let rslot: TupleTableSlot = null;
  const matched = [false];
  // If we are dealing with a WHEN MATCHED case, tupleid or oldtuple is
  // valid, depending on whether the result relation is a table or a view.
  // We execute the first action for which the additional WHEN MATCHED AND
  // quals pass.  If an action without quals is found, that action is
  // executed.
  //
  // Similarly, in the WHEN NOT MATCHED BY SOURCE case, tupleid or oldtuple
  // is valid, and we look at the given WHEN NOT MATCHED BY SOURCE actions
  // in sequence until one passes.  This is almost identical to the WHEN
  // MATCHED case, and both cases are handled by ExecMergeMatched().
  //
  // Finally, in the WHEN NOT MATCHED [BY TARGET] case, both tupleid and
  // oldtuple are invalid, and we look at the given WHEN NOT MATCHED [BY
  // TARGET] actions in sequence until one passes.
  //
  // Things get interesting in case of concurrent update/delete of the
  // target tuple. Such concurrent update/delete is detected while we are
  // executing a WHEN MATCHED or WHEN NOT MATCHED BY SOURCE action.
  //
  // A concurrent update can:
  //
  // 1. modify the target tuple so that the results from checking any
  //    additional quals attached to WHEN MATCHED or WHEN NOT MATCHED BY
  //    SOURCE actions potentially change, but the result from the join
  //    quals does not change.
  //
  //    In this case, we are still dealing with the same kind of match
  //    (MATCHED or NOT MATCHED BY SOURCE).  We recheck the same list of
  //    actions from the start and choose the first one that satisfies the
  //    new target tuple.
  //
  // 2. modify the target tuple in the WHEN MATCHED case so that the join
  //    quals no longer pass and hence the source and target tuples no
  //    longer match.
  //
  //    In this case, we are now dealing with a NOT MATCHED case, and we
  //    process both WHEN NOT MATCHED BY SOURCE and WHEN NOT MATCHED [BY
  //    TARGET] actions.  First ExecMergeMatched() processes the list of
  //    WHEN NOT MATCHED BY SOURCE actions in sequence until one passes,
  //    then ExecMergeNotMatched() processes any WHEN NOT MATCHED [BY
  //    TARGET] actions in sequence until one passes.  Thus we may execute
  //    two actions; one of each kind.
  //
  // Thus we support concurrent updates that turn MATCHED candidate rows
  // into NOT MATCHED rows.  However, we do not attempt to support cases
  // that would turn NOT MATCHED rows into MATCHED rows, or which would
  // cause a target row to match a different source row.
  //
  // A concurrent delete changes a WHEN MATCHED case to WHEN NOT MATCHED
  // [BY TARGET].
  //
  // ExecMergeMatched() takes care of following the update chain and
  // re-finding the qualifying WHEN MATCHED or WHEN NOT MATCHED BY SOURCE
  // action, as long as the target tuple still exists. If the target tuple
  // gets deleted or a concurrent update causes the join quals to fail, it
  // returns a matched status of false and we call ExecMergeNotMatched().
  // Given that ExecMergeMatched() always makes progress by following the
  // update chain and we never switch from ExecMergeNotMatched() to
  // ExecMergeMatched(), there is no risk of a livelock.
  matched[0] = tupleid !== null || oldtuple !== null;
  if (matched[0]) {
    rslot = ExecMergeMatched(context, resultRelInfo, tupleid, oldtuple, canSetTag, matched);
  }
  // Deal with the NOT MATCHED case (either a NOT MATCHED tuple from the
  // join, or a previously MATCHED tuple for which ExecMergeMatched() set
  // "matched" to false, indicating that it no longer matches).
  if (!matched[0]) {
    // If a concurrent update turned a MATCHED case into a NOT MATCHED
    // case, and we have both WHEN NOT MATCHED BY SOURCE and WHEN NOT
    // MATCHED [BY TARGET] actions, and there is a RETURNING clause,
    // ExecMergeMatched() may have already executed a WHEN NOT MATCHED BY
    // SOURCE action, and computed the row to return.  If so, we cannot
    // execute a WHEN NOT MATCHED [BY TARGET] action now, so mark it as
    // pending (to be processed on the next call to ExecModifyTable()).
    // Otherwise, just process the action now.
    if (rslot === null) {
      rslot = ExecMergeNotMatched(context, resultRelInfo, canSetTag);
    } else {
      context.mtstate.mt_merge_pending_not_matched = context.planSlot;
    }
  }
  return rslot;
}

/**
 * Check and execute the first qualifying MATCHED or NOT MATCHED BY SOURCE
 * action, depending on whether the join quals are satisfied.  If the target
 * relation is a table, the current target tuple is identified by tupleid.
 * Otherwise, if the target relation is a view, oldtuple is the current target
 * tuple from the view.
 *
 * We start from the first WHEN MATCHED or WHEN NOT MATCHED BY SOURCE action
 * and check if the WHEN quals pass, if any. If the WHEN quals for the first
 * action do not pass, we check the second, then the third and so on. If we
 * reach the end without finding a qualifying action, we return NULL.
 * Otherwise, we execute the qualifying action and return its RETURNING
 * result, if any, or NULL.
 *
 * On entry, "*matched" is assumed to be true.  If the join quals originally
 * passed (MATCHED case) and a concurrent update or delete is detected that
 * causes the join quals to no longer pass, we set "*matched" to false,
 * indicating that the caller should process any NOT MATCHED [BY TARGET]
 * actions.
 *
 * After a concurrent update, we restart from the first action to look for a
 * new qualifying action to execute. If the join quals originally passed, and
 * the concurrent update caused them to no longer pass, then we switch from
 * the MATCHED to the NOT MATCHED BY SOURCE list of actions before restarting
 * (and setting "*matched" to false).  As a result we may execute a WHEN NOT
 * MATCHED BY SOURCE action, and set "*matched" to false, causing the caller
 * to also execute a WHEN NOT MATCHED [BY TARGET] action.
 */
export function ExecMergeMatched(context: ModifyTableContext, resultRelInfo: ResultRelInfo, tupleid: ItemPointerData, oldtuple: HeapTupleData, canSetTag: boolean, matched: Arr<boolean>): TupleTableSlot {
  let mtstate: ModifyTableState = null;
  let mergeActions: Arr<List> = null;
  let lockedtid: ItemPointerData;
  let actionStates: List = null;
  let newslot: TupleTableSlot = null;
  let rslot: TupleTableSlot = null;
  let estate: EState = null;
  let econtext: ExprContext = null;
  let isNull = [false];
  let epqstate: EPQState = null;
  let l: ListCell = null;
  mtstate = context.mtstate;
  mergeActions = resultRelInfo.ri_MergeActions;
  lockedtid = ItemPointerData.alloc();
  newslot = null;
  rslot = null;
  estate = context.estate;
  econtext = mtstate.ps_ExprContext;
  epqstate = mtstate.mt_epqstate;
  // Expect matched to be true on entry
  // If there are no WHEN MATCHED or WHEN NOT MATCHED BY SOURCE actions, we
  // are done.
  if (mergeActions[MERGE_WHEN_MATCHED] === null && mergeActions[MERGE_WHEN_NOT_MATCHED_BY_SOURCE] === null) {
    return null;
  }
  // Make tuple and any needed join variables available to ExecQual and
  // ExecProject. The target's existing tuple is installed in the scantuple.
  // This target relation's slot is required only in the case of a MATCHED
  // or NOT MATCHED BY SOURCE tuple and UPDATE/DELETE actions.
  econtext.ecxt_scantuple = resultRelInfo.ri_oldTupleSlot;
  econtext.ecxt_innertuple = context.planSlot;
  econtext.ecxt_outertuple = null;
  // This routine is only invoked for matched target rows, so we should
  // either have the tupleid of the target row, or an old tuple from the
  // target wholerow junk attr.
  ItemPointerSetInvalid(lockedtid);
  if (oldtuple !== null) {
    ExecForceStoreHeapTuple(oldtuple, resultRelInfo.ri_oldTupleSlot, false);
  } else {
    if (resultRelInfo.ri_needLockTagTuple) {
      // This locks even for CMD_DELETE, for CMD_NOTHING, and for tuples
      // that don't match mas_whenqual.  MERGE on system catalogs is a
      // minor use case, so don't bother optimizing those.
      LockTuple(resultRelInfo.ri_RelationDesc, tupleid, InplaceUpdateTupleLock);
      setPlain(lockedtid, tupleid, 6);
    }
    if (!table_tuple_fetch_row_version(resultRelInfo.ri_RelationDesc, tupleid, SnapshotAnyData, resultRelInfo.ri_oldTupleSlot)) {
      throw elog(21, $c, 3379, 'ExecMergeMatched')("failed to fetch the target tuple");
    }
  }
  // Test the join condition.  If it's satisfied, perform a MATCHED action.
  // Otherwise, perform a NOT MATCHED BY SOURCE action.
  //
  // Note that this join condition will be NULL if there are no NOT MATCHED
  // BY SOURCE actions --- see transform_MERGE_to_join().  In that case, we
  // need only consider MATCHED actions here.
  if (ExecQual(resultRelInfo.ri_MergeJoinCondition, econtext)) {
    actionStates = mergeActions[MERGE_WHEN_MATCHED];
  } else {
    actionStates = mergeActions[MERGE_WHEN_NOT_MATCHED_BY_SOURCE];
  }
  lmerge_matched$again: for (;;) {
    out: {
      for (let l__state = { l: actionStates, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        const relaction: MergeActionState = l.ptr_value;
        const commandType: CmdType = relaction.mas_action.commandType;
        const result = [0];
        // Test condition, if any.
        //
        // In the absence of any condition, we perform the action
        // unconditionally (no need to check separately since ExecQual() will
        // return true if there are no conditions to evaluate).
        if (!ExecQual(relaction.mas_whenqual, econtext)) {
          continue;
        }
        // Check if the existing target tuple meets the USING checks of
        // UPDATE/DELETE RLS policies. If those checks fail, we throw an
        // error.
        //
        // The WITH CHECK quals for UPDATE RLS policies are applied in
        // ExecUpdateAct() and hence we need not do anything special to handle
        // them.
        //
        // NOTE: We must do this after WHEN quals are evaluated, so that we
        // check policies only when they matter.
        if (resultRelInfo.ri_WithCheckOptions !== null && commandType !== CMD_NOTHING) {
          ExecWithCheckOptions((commandType === CMD_UPDATE ? WCO_RLS_MERGE_UPDATE_CHECK : WCO_RLS_MERGE_DELETE_CHECK) >>> 0, resultRelInfo, resultRelInfo.ri_oldTupleSlot, context.mtstate.state);
        }
        const updateCxt = new UpdateContext();
        // Perform stated action
        switch (commandType) {
          case CMD_UPDATE:
            // Project the output tuple, and use that to update the table.
            // We don't need to filter out junk attributes, because the
            // UPDATE action's targetlist doesn't have any.
            newslot = ExecProject(relaction.mas_proj);
            mtstate.mt_merge_action = relaction;
            if (!ExecUpdatePrologue(context, resultRelInfo, tupleid, null, newslot, result)) {
              if (result[0] === TM_Ok) {
                break out;
              }
              // "do nothing"
              break;
              // concurrent update/delete
            }
            // INSTEAD OF ROW UPDATE Triggers
            if (resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_update_instead_row) {
              if (!ExecIRUpdateTriggers(estate, resultRelInfo, oldtuple, newslot)) {
                break out;
              }
              // "do nothing"
            } else {
              // checked ri_needLockTagTuple above
              result[0] = ExecUpdateAct(context, resultRelInfo, tupleid, null, newslot, canSetTag, updateCxt);
              // As in ExecUpdate(), if ExecUpdateAct() reports that a
              // cross-partition update was done, then there's nothing
              // else for us to do --- the UPDATE has been turned into a
              // DELETE and an INSERT, and we must not perform any of
              // the usual post-update tasks.  Also, the RETURNING tuple
              // (if any) has been projected, so we can just return
              // that.
              if (updateCxt.crossPartUpdate) {
                mtstate.mt_merge_updated += 1;
                rslot = context.cpUpdateReturningSlot;
                break out;
              }
            }
            if (result[0] === TM_Ok) {
              ExecUpdateEpilogue(context, updateCxt, resultRelInfo, tupleid, null, newslot);
              mtstate.mt_merge_updated += 1;
            }
            break;
          case CMD_DELETE:
            mtstate.mt_merge_action = relaction;
            if (!ExecDeletePrologue(context, resultRelInfo, tupleid, null, null, result)) {
              if (result[0] === TM_Ok) {
                break out;
              }
              // "do nothing"
              break;
              // concurrent update/delete
            }
            // INSTEAD OF ROW DELETE Triggers
            if (resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_delete_instead_row) {
              if (!ExecIRDeleteTriggers(estate, resultRelInfo, oldtuple)) {
                break out;
              }
              // "do nothing"
            } else {
              // checked ri_needLockTagTuple above
              result[0] = ExecDeleteAct(context, resultRelInfo, tupleid, false);
            }
            if (result[0] === TM_Ok) {
              ExecDeleteEpilogue(context, resultRelInfo, tupleid, null, false);
              mtstate.mt_merge_deleted += 1;
            }
            break;
          case CMD_NOTHING:
            // Doing nothing is always OK
            result[0] = TM_Ok;
            break;
          default:
            throw elog(21, $c, 3541, 'ExecMergeMatched')("unknown action in MERGE WHEN clause");
        }
        switch (result[0]) {
          case TM_Ok:
            // all good; perform final actions
            if (canSetTag && commandType !== CMD_NOTHING) {
              estate.es_processed++;
            }
            break;
          case TM_SelfModified:
            // The target tuple was already updated or deleted by the
            // current command, or by a later command in the current
            // transaction.  The former case is explicitly disallowed by
            // the SQL standard for MERGE, which insists that the MERGE
            // join condition should not join a target row to more than
            // one source row.
            //
            // The latter case arises if the tuple is modified by a
            // command in a BEFORE trigger, or perhaps by a command in a
            // volatile function used in the query.  In such situations we
            // should not ignore the MERGE action, but it is equally
            // unsafe to proceed.  We don't want to discard the original
            // MERGE action while keeping the triggered actions based on
            // it; and it would be no better to allow the original MERGE
            // action while discarding the updates that it triggered.  So
            // throwing an error is the only safe course.
            if (context.tmfd.cmax !== estate.es_output_cid) {
              throw ereport(21, $c, 3574, 'ExecMergeMatched')(errcode(450), errmsg("tuple to be updated or deleted was already modified by an operation triggered by the current command"), errhint("Consider using an AFTER trigger instead of a BEFORE trigger to propagate changes to other rows."));
            }
            if (TransactionIdIsCurrentTransactionId(context.tmfd.xmax)) {
              throw ereport(21, $c, 3580, 'ExecMergeMatched')(errcode(66), errmsg("%s command cannot affect row a second time", "MERGE"), errhint("Ensure that not more than one source row matches any one target row."));
            }
            // translator: %s is a SQL command name
            // This shouldn't happen
            throw elog(21, $c, 3588, 'ExecMergeMatched')("attempted to update or delete invisible tuple");
            break;
          case TM_Deleted:
            if (XactIsoLevel >= 2) {
              throw ereport(21, $c, 3593, 'ExecMergeMatched')(errcode(16777220), errmsg("could not serialize access due to concurrent delete"));
            }
            // The target tuple was concurrently deleted by some other
            // transaction.  If this was a MATCHED action, the source row
            // still exists, so set *matched to false, to let the caller
            // handle it using any NOT MATCHED [BY TARGET] actions.
            // Otherwise, for a NOT MATCHED BY SOURCE action, neither the
            // source row nor the target row now exists, so there is no
            // futher action to execute.
            if (relaction.mas_action.matchKind === MERGE_WHEN_MATCHED) {
              matched[0] = false;
            }
            break out;
          case TM_Updated:
            {
              let was_matched: boolean = false;
              let resultRelationDesc: RelationData = null;
              let epqslot: TupleTableSlot = null;
              let inputslot: TupleTableSlot = null;
              let lockmode: LockTupleMode = 0;
              if (XactIsoLevel >= 2) {
                throw ereport(21, $c, 3619, 'ExecMergeMatched')(errcode(16777220), errmsg("could not serialize access due to concurrent update"));
              }
              // The target tuple was concurrently updated by some other
              // transaction.  If we are currently processing a MATCHED
              // action, use EvalPlanQual() with the new version of the
              // tuple and recheck the join qual, to detect a change
              // from the MATCHED to the NOT MATCHED cases.  If we are
              // already processing a NOT MATCHED BY SOURCE action, we
              // skip this (cannot switch from NOT MATCHED BY SOURCE to
              // MATCHED).
              was_matched = relaction.mas_action.matchKind === MERGE_WHEN_MATCHED;
              resultRelationDesc = resultRelInfo.ri_RelationDesc;
              lockmode = ExecUpdateLockMode(estate, resultRelInfo);
              if (was_matched) {
                inputslot = EvalPlanQualSlot(epqstate, resultRelationDesc, resultRelInfo.ri_RangeTableIndex);
              } else {
                inputslot = resultRelInfo.ri_oldTupleSlot;
              }
              result[0] = table_tuple_lock(resultRelationDesc, tupleid, estate.es_snapshot, inputslot, estate.es_output_cid, lockmode, LockWaitBlock, TUPLE_LOCK_FLAG_FIND_LAST_VERSION, context.tmfd);
              switch (result[0]) {
                case TM_Ok:
                  // If the tuple was updated and migrated to
                  // another partition concurrently, the current
                  // MERGE implementation can't follow.  There's
                  // probably a better way to handle this case, but
                  // it'd require recognizing the relation to which
                  // the tuple moved, and setting our current
                  // resultRelInfo to that.
                  if (ItemPointerIndicatesMovedPartitions(tupleid)) {
                    throw ereport(21, $c, 3663, 'ExecMergeMatched')(errcode(16777220), errmsg("tuple to be merged was already moved to another partition due to concurrent update"));
                  }
                  // If this was a MATCHED case, use EvalPlanQual()
                  // to recheck the join condition.
                  if (was_matched) {
                    epqslot = EvalPlanQual(epqstate, resultRelationDesc, resultRelInfo.ri_RangeTableIndex, inputslot);
                    // If the subplan didn't return a tuple, then
                    // we must be dealing with an inner join for
                    // which the join condition no longer matches.
                    // This can only happen if there are no NOT
                    // MATCHED actions, and so there is nothing
                    // more to do.
                    if (epqslot === null || (epqslot.tts_flags & 2) !== 0) {
                      break out;
                    }
                    // If we got a NULL ctid from the subplan, the
                    // join quals no longer pass and we switch to
                    // the NOT MATCHED BY SOURCE case.
                    ExecGetJunkAttribute(epqslot, resultRelInfo.ri_RowIdAttNo, isNull);
                    if (isNull[0]) {
                      matched[0] = false;
                    }
                    // Otherwise, recheck the join quals to see if
                    // we need to switch to the NOT MATCHED BY
                    // SOURCE case.
                    if (resultRelInfo.ri_needLockTagTuple) {
                      if (ItemPointerIsValid(lockedtid)) {
                        UnlockTuple(resultRelInfo.ri_RelationDesc, lockedtid, InplaceUpdateTupleLock);
                      }
                      LockTuple(resultRelInfo.ri_RelationDesc, tupleid, InplaceUpdateTupleLock);
                      setPlain(lockedtid, tupleid, 6);
                    }
                    if (!table_tuple_fetch_row_version(resultRelationDesc, tupleid, SnapshotAnyData, resultRelInfo.ri_oldTupleSlot)) {
                      throw elog(21, $c, 3719, 'ExecMergeMatched')("failed to fetch the target tuple");
                    }
                    if (matched[0]) {
                      matched[0] = ExecQual(resultRelInfo.ri_MergeJoinCondition, econtext);
                    }
                    // Switch lists, if necessary
                    if (!matched[0]) {
                      actionStates = mergeActions[MERGE_WHEN_NOT_MATCHED_BY_SOURCE];
                      // If we have both NOT MATCHED BY SOURCE
                      // and NOT MATCHED BY TARGET actions (a
                      // full join between the source and target
                      // relations), the single previously
                      // matched tuple from the outer plan node
                      // is treated as two not matched tuples,
                      // in the same way as if they had not
                      // matched to start with.  Therefore, we
                      // must adjust the outer plan node's tuple
                      // count, if we're instrumenting the
                      // query, to get the correct "skipped" row
                      // count --- see show_modifytable_info().
                      if (mtstate.lefttree.instrument !== null && mergeActions[MERGE_WHEN_NOT_MATCHED_BY_SOURCE] !== null && mergeActions[MERGE_WHEN_NOT_MATCHED_BY_TARGET] !== null) {
                        InstrUpdateTupleCount(mtstate.lefttree.instrument, 1);
                      }
                    }
                  }
                  // Loop back and process the MATCHED or NOT
                  // MATCHED BY SOURCE actions from the start.
                  continue lmerge_matched$again;
                case TM_Deleted:
                  // The target tuple was concurrently deleted by
                  // some other transaction.  If this was a MATCHED
                  // action, the source row still exists, so set
                  // *matched to false, to let the caller handle it
                  // using any NOT MATCHED [BY TARGET] actions.
                  // Otherwise, for a NOT MATCHED BY SOURCE action,
                  // neither the source row nor the target row now
                  // exists, so there is no futher action to
                  // execute.
                  if (was_matched) {
                    matched[0] = false;
                  }
                  break out;
                case TM_SelfModified:
                  // This can be reached when following an update
                  // chain from a tuple updated by another session,
                  // reaching a tuple that was already updated or
                  // deleted by the current command, or by a later
                  // command in the current transaction. As above,
                  // this should always be treated as an error.
                  if (context.tmfd.cmax !== estate.es_output_cid) {
                    throw ereport(21, $c, 3785, 'ExecMergeMatched')(errcode(450), errmsg("tuple to be updated or deleted was already modified by an operation triggered by the current command"), errhint("Consider using an AFTER trigger instead of a BEFORE trigger to propagate changes to other rows."));
                  }
                  if (TransactionIdIsCurrentTransactionId(context.tmfd.xmax)) {
                    throw ereport(21, $c, 3791, 'ExecMergeMatched')(errcode(66), errmsg("%s command cannot affect row a second time", "MERGE"), errhint("Ensure that not more than one source row matches any one target row."));
                  }
                  // translator: %s is a SQL command name
                  // This shouldn't happen
                  throw elog(21, $c, 3799, 'ExecMergeMatched')("attempted to update or delete invisible tuple");
                  break out;
                default:
                  // see table_tuple_lock call in ExecDelete()
                  throw elog(21, $c, 3804, 'ExecMergeMatched')("unexpected table_tuple_lock status: %u", result[0]);
                  break out;
              }
            }
          case TM_Invisible:
          case TM_WouldBlock:
          case TM_BeingModified:
            // these should not occur
            throw elog(21, $c, 3814, 'ExecMergeMatched')("unexpected tuple operation result: %d", result[0]);
            break;
        }
        // Process RETURNING if present
        if (resultRelInfo.ri_projectReturning) {
          switch (commandType) {
            case CMD_UPDATE:
              rslot = ExecProcessReturning(context, resultRelInfo, false, resultRelInfo.ri_oldTupleSlot, newslot, context.planSlot);
              break;
            case CMD_DELETE:
              rslot = ExecProcessReturning(context, resultRelInfo, true, resultRelInfo.ri_oldTupleSlot, null, context.planSlot);
              break;
            case CMD_NOTHING:
              break;
            default:
              throw elog(21, $c, 3845, 'ExecMergeMatched')("unrecognized commandType: %d", commandType | 0);
          }
        }
        // We've activated one of the WHEN clauses, so we don't search
        // further. This is required behaviour, not an optimization.
        break;
      }
    }
    break;
  }
  // Successfully executed an action or no qualifying action was found.
  if (ItemPointerIsValid(lockedtid)) {
    UnlockTuple(resultRelInfo.ri_RelationDesc, lockedtid, InplaceUpdateTupleLock);
  }
  return rslot;
}

/** Execute the first qualifying NOT MATCHED [BY TARGET] action. */
export function ExecMergeNotMatched(context: ModifyTableContext, resultRelInfo: ResultRelInfo, canSetTag: boolean): TupleTableSlot {
  const mtstate: ModifyTableState = context.mtstate;
  const econtext: ExprContext = mtstate.ps_ExprContext;
  let actionStates: List = null;
  let rslot: TupleTableSlot = null;
  let l: ListCell = null;
  // For INSERT actions, the root relation's merge action is OK since the
  // INSERT's targetlist and the WHEN conditions can only refer to the
  // source relation and hence it does not matter which result relation we
  // work with.
  //
  // XXX does this mean that we can avoid creating copies of actionStates on
  // partitioned tables, for not-matched actions?
  actionStates = resultRelInfo.ri_MergeActions[MERGE_WHEN_NOT_MATCHED_BY_TARGET];
  // Make source tuple available to ExecQual and ExecProject. We don't need
  // the target tuple, since the WHEN quals and targetlist can't refer to
  // the target columns.
  econtext.ecxt_scantuple = null;
  econtext.ecxt_innertuple = context.planSlot;
  econtext.ecxt_outertuple = null;
  for (let l__state = { l: actionStates, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const action: MergeActionState = l.ptr_value;
    const commandType: CmdType = action.mas_action.commandType;
    let newslot: TupleTableSlot = null;
    // Test condition, if any.
    //
    // In the absence of any condition, we perform the action
    // unconditionally (no need to check separately since ExecQual() will
    // return true if there are no conditions to evaluate).
    if (!ExecQual(action.mas_whenqual, econtext)) {
      continue;
    }
    // Perform stated action
    switch (commandType) {
      case CMD_INSERT:
        // Project the tuple.  In case of a partitioned table, the
        // projection was already built to use the root's descriptor,
        // so we don't need to map the tuple here.
        newslot = ExecProject(action.mas_proj);
        mtstate.mt_merge_action = action;
        rslot = ExecInsert(context, mtstate.rootResultRelInfo, newslot, canSetTag, null, null);
        mtstate.mt_merge_inserted += 1;
        break;
      case CMD_NOTHING:
        // Do nothing
        break;
      default:
        throw elog(21, $c, 3937, 'ExecMergeNotMatched')("unknown action in MERGE WHEN NOT MATCHED clause");
    }
    // We've activated one of the WHEN clauses, so we don't search
    // further. This is required behaviour, not an optimization.
    break;
  }
  return rslot;
}

/** Initialize state for execution of MERGE. */
export function ExecInitMerge(mtstate: ModifyTableState, estate: EState): void {
  const mergeActionLists: List = mtstate.mt_mergeActionLists;
  const mergeJoinConditions: List = mtstate.mt_mergeJoinConditions;
  const rootRelInfo: ResultRelInfo = mtstate.rootResultRelInfo;
  let resultRelInfo: ResultRelInfo = null;
  let econtext: ExprContext = null;
  let lc: ListCell = null;
  let i: number = 0;
  if (mergeActionLists === null) {
    return;
  }
  mtstate.mt_merge_subcommands = 0;
  if (mtstate.ps_ExprContext === null) {
    ExecAssignExprContext(estate, mtstate);
  }
  econtext = mtstate.ps_ExprContext;
  // Create a MergeActionState for each action on the mergeActionList and
  // add it to either a list of matched actions or not-matched actions.
  //
  // Similar logic appears in ExecInitPartitionInfo(), so if changing
  // anything here, do so there too.
  i = 0;
  for (let lc__state = { l: mergeActionLists, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const mergeActionList: List = lc.ptr_value;
    let joinCondition: Node = null;
    let relationDesc: TupleDescData = null;
    let l: ListCell = null;
    joinCondition = list_nth(mergeJoinConditions, i);
    resultRelInfo = ResultRelInfo.at(mtstate.resultRelInfo, i);
    i++;
    relationDesc = resultRelInfo.ri_RelationDesc.rd_att;
    // initialize slots for MERGE fetches from this rel
    if (!resultRelInfo.ri_projectNewInfoValid) {
      ExecInitMergeTupleSlots(mtstate, resultRelInfo);
    }
    // initialize state for join condition checking
    resultRelInfo.ri_MergeJoinCondition = ExecInitQual(joinCondition as any as List, mtstate);
    for (let l__state = { l: mergeActionList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const action: MergeAction = l.ptr_value;
      let action_state: MergeActionState = null;
      let tgtslot: TupleTableSlot = null;
      let tgtdesc: TupleDescData = null;
      // Build action merge state for this rel.  (For partitions,
      // equivalent code exists in ExecInitPartitionInfo.)
      action_state = makeNode(MergeActionState, T_MergeActionState);
      action_state.mas_action = action;
      action_state.mas_whenqual = ExecInitQual(action.qual as any as List, mtstate);
      // We create three lists - one for each MergeMatchKind - and stick
      // the MergeActionState into the appropriate list.
      resultRelInfo.ri_MergeActions[action.matchKind] = lappend(resultRelInfo.ri_MergeActions[action.matchKind], action_state);
      switch (action.commandType) {
        case CMD_INSERT:
          // INSERT actions always use rootRelInfo
          ExecCheckPlanOutput(rootRelInfo.ri_RelationDesc, action.targetList);
          // If the MERGE targets a partitioned table, any INSERT
          // actions must be routed through it, not the child
          // relations. Initialize the routing struct and the root
          // table's "new" tuple slot for that, if not already done.
          // The projection we prepare, for all relations, uses the
          // root relation descriptor, and targets the plan's root
          // slot.  (This is consistent with the fact that we
          // checked the plan output to match the root relation,
          // above.)
          if (rootRelInfo.ri_RelationDesc.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
            if (mtstate.mt_partition_tuple_routing === null) {
              // Initialize planstate for routing if not already
              // done.
              //
              // Note that the slot is managed as a standalone
              // slot belonging to ModifyTableState, so we pass
              // NULL for the 2nd argument.
              mtstate.mt_root_tuple_slot = table_slot_create(rootRelInfo.ri_RelationDesc, null);
              mtstate.mt_partition_tuple_routing = ExecSetupPartitionTupleRouting(estate, rootRelInfo.ri_RelationDesc);
            }
            tgtslot = mtstate.mt_root_tuple_slot;
            tgtdesc = rootRelInfo.ri_RelationDesc.rd_att;
          } else {
            // If the MERGE targets an inherited table, we insert
            // into the root table, so we must initialize its
            // "new" tuple slot, if not already done, and use its
            // relation descriptor for the projection.
            //
            // For non-inherited tables, rootRelInfo and
            // resultRelInfo are the same, and the "new" tuple
            // slot will already have been initialized.
            if (rootRelInfo.ri_newTupleSlot === null) {
              rootRelInfo.ri_newTupleSlot = table_slot_create(rootRelInfo.ri_RelationDesc, estate.es_tupleTable$);
            }
            tgtslot = rootRelInfo.ri_newTupleSlot;
            tgtdesc = rootRelInfo.ri_RelationDesc.rd_att;
          }
          action_state.mas_proj = ExecBuildProjectionInfo(action.targetList, econtext, tgtslot, mtstate, tgtdesc);
          mtstate.mt_merge_subcommands |= MERGE_INSERT;
          break;
        case CMD_UPDATE:
          action_state.mas_proj = ExecBuildUpdateProjection(action.targetList, true, action.updateColnos, relationDesc, econtext, resultRelInfo.ri_newTupleSlot, mtstate);
          mtstate.mt_merge_subcommands |= MERGE_UPDATE;
          break;
        case CMD_DELETE:
          mtstate.mt_merge_subcommands |= MERGE_DELETE;
          break;
        case CMD_NOTHING:
          break;
        default:
          throw elog(21, $c, 4112, 'ExecInitMerge')("unknown action in MERGE WHEN clause");
          break;
      }
    }
  }
  // If the MERGE targets an inherited table, any INSERT actions will use
  // rootRelInfo, and rootRelInfo will not be in the resultRelInfo array.
  // Therefore we must initialize its WITH CHECK OPTION constraints and
  // RETURNING projection, as ExecInitModifyTable did for the resultRelInfo
  // entries.
  //
  // Note that the planner does not build a withCheckOptionList or
  // returningList for the root relation, but as in ExecInitPartitionInfo,
  // we can use the first resultRelInfo entry as a reference to calculate
  // the attno's for the root table.  Since the resultRelInfo entry is an
  // inheritance child, not a partition, it may have columns that are not
  // present in the root relation.  We can safely ignore such columns when
  // building the attribute map, since they cannot be referenced by a query
  // that targets the root relation.
  if (rootRelInfo !== mtstate.resultRelInfo && rootRelInfo.ri_RelationDesc.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE && (mtstate.mt_merge_subcommands & MERGE_INSERT) !== 0) {
    const node: ModifyTable = mtstate.plan as any as ModifyTable;
    const rootRelation: RelationData = rootRelInfo.ri_RelationDesc;
    const firstResultRel: RelationData = mtstate.resultRelInfo.ri_RelationDesc;
    const firstVarno: number = mtstate.resultRelInfo.ri_RangeTableIndex | 0;
    let part_attmap: AttrMap = null;
    const found_whole_row = [false];
    if (node.withCheckOptionLists !== null) {
      let wcoList: List = null;
      let wcoExprs: List = null;
      // There should be as many WCO lists as result rels
      // Use the first WCO list as a reference. In the most common case,
      // this will be for the same relation as rootRelInfo, and so there
      // will be no need to adjust its attno's.
      wcoList = list_nth_cell(node.withCheckOptionLists, 0).ptr_value;
      if (rootRelation !== firstResultRel) {
        // Convert any Vars in it to contain the root's attno's
        part_attmap = build_attrmap_by_name(rootRelation.rd_att, firstResultRel.rd_att, true);
        // ignore extra child
        // columns
        wcoList = map_variable_attnos(wcoList as any as Node, firstVarno, 0, part_attmap, rootRelation.rd_rel.reltype, found_whole_row) as any as List;
      }
      for (let lc__state = { l: wcoList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const wco: WithCheckOption = lc.ptr_value;
        const wcoExpr: ExprState = ExecInitQual(wco.qual as any as List, mtstate);
        wcoExprs = lappend(wcoExprs, wcoExpr);
      }
      rootRelInfo.ri_WithCheckOptions = wcoList;
      rootRelInfo.ri_WithCheckOptionExprs = wcoExprs;
    }
    if (node.returningLists !== null) {
      let returningList: List = null;
      // There should be as many returning lists as result rels
      // Use the first returning list as a reference. In the most common
      // case, this will be for the same relation as rootRelInfo, and so
      // there will be no need to adjust its attno's.
      returningList = list_nth_cell(node.returningLists, 0).ptr_value;
      if (rootRelation !== firstResultRel) {
        // Convert any Vars in it to contain the root's attno's
        if (part_attmap === null) {
          part_attmap = build_attrmap_by_name(rootRelation.rd_att, firstResultRel.rd_att, true);
        }
        // ignore extra child
        // columns
        returningList = map_variable_attnos(returningList as any as Node, firstVarno, 0, part_attmap, rootRelation.rd_rel.reltype, found_whole_row) as any as List;
      }
      rootRelInfo.ri_returningList = returningList;
      // Initialize the RETURNING projection
      rootRelInfo.ri_projectReturning = ExecBuildProjectionInfo(returningList, econtext, mtstate.ps_ResultTupleSlot, mtstate, rootRelation.rd_att);
    }
  }
}

/**
 * Initializes the tuple slots in a ResultRelInfo for any MERGE action.
 *
 * We mark 'projectNewInfoValid' even though the projections themselves
 * are not initialized here.
 */
export function ExecInitMergeTupleSlots(mtstate: ModifyTableState, resultRelInfo: ResultRelInfo): void {
  const estate: EState = mtstate.state;
  resultRelInfo.ri_oldTupleSlot = table_slot_create(resultRelInfo.ri_RelationDesc, estate.es_tupleTable$);
  resultRelInfo.ri_newTupleSlot = table_slot_create(resultRelInfo.ri_RelationDesc, estate.es_tupleTable$);
  resultRelInfo.ri_projectNewInfoValid = true;
}

/** Process BEFORE EACH STATEMENT triggers */
export function fireBSTriggers(node: ModifyTableState): void {
  const plan: ModifyTable = node.plan as any as ModifyTable;
  const resultRelInfo: ResultRelInfo = node.rootResultRelInfo;
  switch (node.operation) {
    case CMD_INSERT:
      ExecBSInsertTriggers(node.state, resultRelInfo);
      if (plan.onConflictAction === ONCONFLICT_UPDATE) {
        ExecBSUpdateTriggers(node.state, resultRelInfo);
      }
      break;
    case CMD_UPDATE:
      ExecBSUpdateTriggers(node.state, resultRelInfo);
      break;
    case CMD_DELETE:
      ExecBSDeleteTriggers(node.state, resultRelInfo);
      break;
    case CMD_MERGE:
      if (node.mt_merge_subcommands & MERGE_INSERT) {
        ExecBSInsertTriggers(node.state, resultRelInfo);
      }
      if (node.mt_merge_subcommands & MERGE_UPDATE) {
        ExecBSUpdateTriggers(node.state, resultRelInfo);
      }
      if (node.mt_merge_subcommands & MERGE_DELETE) {
        ExecBSDeleteTriggers(node.state, resultRelInfo);
      }
      break;
    default:
      throw elog(21, $c, 4288, 'fireBSTriggers')("unknown operation");
      break;
  }
}

/** Process AFTER EACH STATEMENT triggers */
export function fireASTriggers(node: ModifyTableState): void {
  const plan: ModifyTable = node.plan as any as ModifyTable;
  const resultRelInfo: ResultRelInfo = node.rootResultRelInfo;
  switch (node.operation) {
    case CMD_INSERT:
      if (plan.onConflictAction === ONCONFLICT_UPDATE) {
        ExecASUpdateTriggers(node.state, resultRelInfo, node.mt_oc_transition_capture);
      }
      ExecASInsertTriggers(node.state, resultRelInfo, node.mt_transition_capture);
      break;
    case CMD_UPDATE:
      ExecASUpdateTriggers(node.state, resultRelInfo, node.mt_transition_capture);
      break;
    case CMD_DELETE:
      ExecASDeleteTriggers(node.state, resultRelInfo, node.mt_transition_capture);
      break;
    case CMD_MERGE:
      if (node.mt_merge_subcommands & MERGE_DELETE) {
        ExecASDeleteTriggers(node.state, resultRelInfo, node.mt_transition_capture);
      }
      if (node.mt_merge_subcommands & MERGE_UPDATE) {
        ExecASUpdateTriggers(node.state, resultRelInfo, node.mt_transition_capture);
      }
      if (node.mt_merge_subcommands & MERGE_INSERT) {
        ExecASInsertTriggers(node.state, resultRelInfo, node.mt_transition_capture);
      }
      break;
    default:
      throw elog(21, $c, 4332, 'fireASTriggers')("unknown operation");
      break;
  }
}

/**
 * Set up the state needed for collecting transition tuples for AFTER
 * triggers.
 */
export function ExecSetupTransitionCaptureState(mtstate: ModifyTableState, estate: EState): void {
  const plan: ModifyTable = mtstate.plan as any as ModifyTable;
  const targetRelInfo: ResultRelInfo = mtstate.rootResultRelInfo;
  // Check for transition tables on the directly targeted relation.
  mtstate.mt_transition_capture = MakeTransitionCaptureState(targetRelInfo.ri_TrigDesc, targetRelInfo.ri_RelationDesc.rd_id, mtstate.operation);
  if (plan.operation === CMD_INSERT && plan.onConflictAction === ONCONFLICT_UPDATE) {
    mtstate.mt_oc_transition_capture = MakeTransitionCaptureState(targetRelInfo.ri_TrigDesc, targetRelInfo.ri_RelationDesc.rd_id, CMD_UPDATE);
  }
}

/**
 * ExecPrepareTupleRouting --- prepare for routing one tuple
 *
 * Determine the partition in which the tuple in slot is to be inserted,
 * and return its ResultRelInfo in *partRelInfo.  The return value is
 * a slot holding the tuple of the partition rowtype.
 *
 * This also sets the transition table information in mtstate based on the
 * selected partition.
 */
export function ExecPrepareTupleRouting(mtstate: ModifyTableState, estate: EState, proute: PartitionTupleRouting, targetRelInfo: ResultRelInfo, slot: TupleTableSlot, partRelInfo: Arr<ResultRelInfo>, tcs_original_insert_tuple: Arr<TupleTableSlot>): TupleTableSlot {
  let partrel: ResultRelInfo = null;
  let map: TupleConversionMap = null;
  // Lookup the target partition's ResultRelInfo.  If ExecFindPartition does
  // not find a valid partition for the tuple in 'slot' then an error is
  // raised.  An error may also be raised if the found partition is not a
  // valid target for INSERTs.  This is required since a partitioned table
  // UPDATE to another partition becomes a DELETE+INSERT.
  partrel = ExecFindPartition(mtstate, targetRelInfo, proute, slot, estate);
  // If we're capturing transition tuples, we might need to convert from the
  // partition rowtype to root partitioned table's rowtype.  But if there
  // are no BEFORE triggers on the partition that could change the tuple, we
  // can just remember the original unconverted tuple to avoid a needless
  // round trip conversion.
  if (mtstate.mt_transition_capture !== null) {
    let has_before_insert_row_trig: boolean = false;
    has_before_insert_row_trig = partrel.ri_TrigDesc !== null && partrel.ri_TrigDesc.trig_insert_before_row;
    tcs_original_insert_tuple[0] = !has_before_insert_row_trig ? slot : null;
  }
  // Convert the tuple, if necessary.
  map = ExecGetRootToChildMap(partrel, estate);
  if (map !== null) {
    const new_slot: TupleTableSlot = partrel.ri_PartitionTupleSlot;
    slot = execute_attr_map_slot(map.attrMap, slot, new_slot);
  }
  partRelInfo[0] = partrel;
  return slot;
}

/**
 *    ExecModifyTable
 *
 *   Perform table modifications as required, and return RETURNING results
 *   if needed.
 */
export function ExecModifyTable(pstate: PlanState): TupleTableSlot {
  const node: ModifyTableState = pstate as any as ModifyTableState;
  const estate: EState = node.state;
  const operation: CmdType = node.operation;
  let resultRelInfo: ResultRelInfo = null;
  let subplanstate: PlanState = null;
  let slot: TupleTableSlot = null;
  let oldSlot: TupleTableSlot = null;
  let oldtuple: HeapTupleData = null;
  let tupleid: ItemPointerData = null;
  let tuplock: boolean = false;
  CHECK_FOR_INTERRUPTS();
  // This should NOT get called during EvalPlanQual; we should have passed a
  // subplan tree to EvalPlanQual, instead.  Use a runtime test not just
  // Assert because this condition is easy to miss in testing.  (Note:
  // although ModifyTable should not get executed within an EvalPlanQual
  // operation, we do have to allow it to be initialized and shut down in
  // case it is within a CTE subplan.  Hence this test must be here, not in
  // ExecInitModifyTable.)
  if (estate.es_epq_active !== null) {
    throw elog(21, $c, 4460, 'ExecModifyTable')("ModifyTable should not be called during EvalPlanQual");
  }
  // If we've already completed processing, don't try to do more.  We need
  // this test because ExecPostprocessPlan might call us an extra time, and
  // our subplan's nodes aren't necessarily robust against being called
  // extra times.
  if (node.mt_done) {
    return null;
  }
  // On first call, fire BEFORE STATEMENT triggers before proceeding.
  if (node.fireBSTriggers) {
    fireBSTriggers(node);
    node.fireBSTriggers = false;
  }
  // Preload local variables
  resultRelInfo = ResultRelInfo.at(node.resultRelInfo, node.mt_lastResultIndex);
  subplanstate = node.lefttree;
  const context = new ModifyTableContext();
  // Set global context
  context.mtstate = node;
  context.epqstate = node.mt_epqstate;
  context.estate = estate;
  const oldtupdata = new HeapTupleData();
  let tuple_ctid = ItemPointerData.alloc();
  // Fetch rows from subplan, and execute the required table modification
  // for each row.
  for (;;) {
    // Reset the per-output-tuple exprcontext.  This is needed because
    // triggers expect to use that context as workspace.  It's a bit ugly
    // to do this below the top level of the plan, however.  We might need
    // to rethink this later.
    if (estate.es_per_tuple_exprcontext) {
      MemoryContextReset(estate.es_per_tuple_exprcontext.ecxt_per_tuple_memory);
    }
    // Reset per-tuple memory context used for processing on conflict and
    // returning clauses, to free any expression evaluation storage
    // allocated in the previous cycle.
    if (pstate.ps_ExprContext) {
      MemoryContextReset(pstate.ps_ExprContext.ecxt_per_tuple_memory);
    }
    // If there is a pending MERGE ... WHEN NOT MATCHED [BY TARGET] action
    // to execute, do so now --- see the comments in ExecMerge().
    if (node.mt_merge_pending_not_matched !== null) {
      context.planSlot = node.mt_merge_pending_not_matched;
      context.cpDeletedSlot = null;
      slot = ExecMergeNotMatched(context, node.resultRelInfo, node.canSetTag);
      // Clear the pending action
      node.mt_merge_pending_not_matched = null;
      // If we got a RETURNING result, return it to the caller.  We'll
      // continue the work on next call.
      if (slot) {
        return slot;
      }
      continue;
      // continue with the next tuple
    }
    // Fetch the next row from subplan
    context.planSlot = ExecProcNode(subplanstate);
    context.cpDeletedSlot = null;
    // No more tuples to process?
    if (context.planSlot === null || (context.planSlot.tts_flags & 2) !== 0) {
      break;
    }
    // When there are multiple result relations, each tuple contains a
    // junk column that gives the OID of the rel from which it came.
    // Extract it and select the correct result relation.
    if (node.mt_resultOidAttno !== 0) {
      let datum: Datum = 0;
      const isNull = [false];
      let resultoid: Oid = 0;
      datum = ExecGetJunkAttribute(context.planSlot, toInt16(node.mt_resultOidAttno), isNull);
      if (isNull[0]) {
        // For commands other than MERGE, any tuples having InvalidOid
        // for tableoid are errors.  For MERGE, we may need to handle
        // them as WHEN NOT MATCHED clauses if any, so do that.
        //
        // Note that we use the node's toplevel resultRelInfo, not any
        // specific partition's.
        if (operation === CMD_MERGE) {
          node.mt_epqstate.origslot = context.planSlot;
          slot = ExecMerge(context, node.resultRelInfo, null, null, node.canSetTag);
          // If we got a RETURNING result, return it to the caller.
          // We'll continue the work on next call.
          if (slot) {
            return slot;
          }
          continue;
          // continue with the next tuple
        }
        throw elog(21, $c, 4584, 'ExecModifyTable')("tableoid is NULL");
      }
      resultoid = DatumGetObjectId(datum);
      // If it's not the same as last time, we need to locate the rel
      if (resultoid !== node.mt_lastResultOid) {
        resultRelInfo = ExecLookupResultRelByOid(node, resultoid, false, true);
      }
    }
    // If resultRelInfo->ri_usesFdwDirectModify is true, all we need to do
    // here is compute the RETURNING expressions.
    if (resultRelInfo.ri_usesFdwDirectModify) {
      // A scan slot containing the data that was actually inserted,
      // updated or deleted has already been made available to
      // ExecProcessReturning by IterateDirectModify, so no need to
      // provide it here.  The individual old and new slots are not
      // needed, since direct-modify is disabled if the RETURNING list
      // refers to OLD/NEW values.
      slot = ExecProcessReturning(context, resultRelInfo, operation === CMD_DELETE, null, null, context.planSlot);
      return slot;
    }
    node.mt_epqstate.origslot = context.planSlot;
    slot = context.planSlot;
    tupleid = null;
    oldtuple = null;
    // For UPDATE/DELETE/MERGE, fetch the row identity info for the tuple
    // to be updated/deleted/merged.  For a heap relation, that's a TID;
    // otherwise we may have a wholerow junk attr that carries the old
    // tuple in toto.  Keep this in step with the part of
    // ExecInitModifyTable that sets up ri_RowIdAttNo.
    if (operation === CMD_UPDATE || operation === CMD_DELETE || operation === CMD_MERGE) {
      let relkind: number = 0;
      let datum: Datum = 0;
      const isNull = [false];
      relkind = resultRelInfo.ri_RelationDesc.rd_rel.relkind;
      if (relkind === RELKIND_RELATION || relkind === RELKIND_MATVIEW || relkind === RELKIND_PARTITIONED_TABLE) {
        // ri_RowIdAttNo refers to a ctid attribute.  See the comment
        // in ExecInitModifyTable().
        datum = ExecGetJunkAttribute(slot, resultRelInfo.ri_RowIdAttNo, isNull);
        // For commands other than MERGE, any tuples having a null row
        // identifier are errors.  For MERGE, we may need to handle
        // them as WHEN NOT MATCHED clauses if any, so do that.
        //
        // Note that we use the node's toplevel resultRelInfo, not any
        // specific partition's.
        if (isNull[0]) {
          if (operation === CMD_MERGE) {
            node.mt_epqstate.origslot = context.planSlot;
            slot = ExecMerge(context, node.resultRelInfo, null, null, node.canSetTag);
            // If we got a RETURNING result, return it to the
            // caller.  We'll continue the work on next call.
            if (slot) {
              return slot;
            }
            continue;
            // continue with the next tuple
          }
          throw elog(21, $c, 4682, 'ExecModifyTable')("ctid is NULL");
        }
        tupleid = ItemPointerData.of(DatumGetPointer(datum));
        setPlain(tuple_ctid, tupleid, 6); // be sure we don't free ctid!!
        tupleid = tuple_ctid;
      // Use the wholerow attribute, when available, to reconstruct the
      // old relation tuple.  The old tuple serves one or both of two
      // purposes: 1) it serves as the OLD tuple for row triggers, 2) it
      // provides values for any unchanged columns for the NEW tuple of
      // an UPDATE, because the subplan does not produce all the columns
      // of the target table.
      //
      // Note that the wholerow attribute does not carry system columns,
      // so foreign table triggers miss seeing those, except that we
      // know enough here to set t_tableOid.  Quite separately from
      // this, the FDW may fetch its own junk attrs to identify the row.
      //
      // Other relevant relkinds, currently limited to views, always
      // have a wholerow attribute.
      } else if (resultRelInfo.ri_RowIdAttNo !== 0) {
        datum = ExecGetJunkAttribute(slot, resultRelInfo.ri_RowIdAttNo, isNull);
        // For commands other than MERGE, any tuples having a null row
        // identifier are errors.  For MERGE, we may need to handle
        // them as WHEN NOT MATCHED clauses if any, so do that.
        //
        // Note that we use the node's toplevel resultRelInfo, not any
        // specific partition's.
        if (isNull[0]) {
          if (operation === CMD_MERGE) {
            node.mt_epqstate.origslot = context.planSlot;
            slot = ExecMerge(context, node.resultRelInfo, null, null, node.canSetTag);
            // If we got a RETURNING result, return it to the
            // caller.  We'll continue the work on next call.
            if (slot) {
              return slot;
            }
            continue;
            // continue with the next tuple
          }
          throw elog(21, $c, 4739, 'ExecModifyTable')("wholerow is NULL");
        }
        oldtupdata.t_data = DatumGetHeapTupleHeader(datum);
        oldtupdata.t_len = HeapTupleHeaderGetDatumLength(oldtupdata.t_data);
        ItemPointerSetInvalid(oldtupdata.t_self);
        // Historically, view triggers see invalid t_tableOid.
        oldtupdata.t_tableOid = relkind === RELKIND_VIEW ? InvalidOid : resultRelInfo.ri_RelationDesc.rd_id;
        oldtuple = oldtupdata;
      } else {
        // Only foreign tables are allowed to omit a row-ID attr
      }
    }
    switch (operation) {
      case CMD_INSERT:
        // Initialize projection info if first time for this table
        if (!resultRelInfo.ri_projectNewInfoValid) {
          ExecInitInsertProjection(node, resultRelInfo);
        }
        slot = ExecGetInsertNewTuple(resultRelInfo, context.planSlot);
        slot = ExecInsert(context, resultRelInfo, slot, node.canSetTag, null, null);
        break;
      case CMD_UPDATE:
        tuplock = false;
        // Initialize projection info if first time for this table
        if (!resultRelInfo.ri_projectNewInfoValid) {
          ExecInitUpdateProjection(node, resultRelInfo);
        }
        // Make the new tuple by combining plan's output tuple with
        // the old tuple being updated.
        oldSlot = resultRelInfo.ri_oldTupleSlot;
        if (oldtuple !== null) {
          // Use the wholerow junk attr as the old tuple.
          ExecForceStoreHeapTuple(oldtuple, oldSlot, false);
        } else {
          // Fetch the most recent version of old tuple.
          const relation: RelationData = resultRelInfo.ri_RelationDesc;
          if (resultRelInfo.ri_needLockTagTuple) {
            LockTuple(relation, tupleid, InplaceUpdateTupleLock);
            tuplock = true;
          }
          if (!table_tuple_fetch_row_version(relation, tupleid, SnapshotAnyData, oldSlot)) {
            throw elog(21, $c, 4802, 'ExecModifyTable')("failed to fetch tuple being updated");
          }
        }
        slot = ExecGetUpdateNewTuple(resultRelInfo, context.planSlot, oldSlot);
        // Now apply the update.
        slot = ExecUpdate(context, resultRelInfo, tupleid, oldtuple, oldSlot, slot, node.canSetTag);
        if (tuplock) {
          UnlockTuple(resultRelInfo.ri_RelationDesc, tupleid, InplaceUpdateTupleLock);
        }
        break;
      case CMD_DELETE:
        slot = ExecDelete(context, resultRelInfo, tupleid, oldtuple, true, false, node.canSetTag, null, null, null);
        break;
      case CMD_MERGE:
        slot = ExecMerge(context, resultRelInfo, tupleid, oldtuple, node.canSetTag);
        break;
      default:
        throw elog(21, $c, 4826, 'ExecModifyTable')("unknown operation");
        break;
    }
    // If we got a RETURNING result, return it to caller.  We'll continue
    // the work on next call.
    if (slot) {
      return slot;
    }
  }
  // Insert remaining tuples for batch insert.
  if (estate.es_insert_pending_result_relations !== null) {
    ExecPendingInserts(estate);
  }
  // We're done, but fire AFTER STATEMENT triggers before exiting.
  fireASTriggers(node);
  node.mt_done = true;
  return null;
}

/**
 * ExecLookupResultRelByOid
 *     If the table with given OID is among the result relations to be
 *     updated by the given ModifyTable node, return its ResultRelInfo.
 *
 * If not found, return NULL if missing_ok, else raise error.
 *
 * If update_cache is true, then upon successful lookup, update the node's
 * one-element cache.  ONLY ExecModifyTable may pass true for this.
 */
export function ExecLookupResultRelByOid(node: ModifyTableState, resultoid_in: Oid, missing_ok: boolean, update_cache: boolean): ResultRelInfo {
  const resultoid = scalarBox("u32", resultoid_in);
  if (node.mt_resultOidHash) {
    // Use the pre-built hash table to locate the rel
    let mtlookup: MTTargetRelLookup = null;
    mtlookup = hash_search(node.mt_resultOidHash, typed(resultoid, "u32"), HASH_FIND, null);
    if (mtlookup) {
      if (update_cache) {
        node.mt_lastResultOid = resultoid[0];
        node.mt_lastResultIndex = mtlookup.relationIndex;
      }
      return ResultRelInfo.at(node.resultRelInfo, mtlookup.relationIndex);
    }
  } else {
    // With few target rels, just search the ResultRelInfo array
    for (let ndx: number = 0; ndx < node.mt_nrels; ndx++) {
      const rInfo: ResultRelInfo = ResultRelInfo.at(node.resultRelInfo, ndx);
      if (rInfo.ri_RelationDesc.rd_id === resultoid[0]) {
        if (update_cache) {
          node.mt_lastResultOid = resultoid[0];
          node.mt_lastResultIndex = ndx;
        }
        return rInfo;
      }
    }
  }
  if (!missing_ok) {
    throw elog(21, $c, 4905, 'ExecLookupResultRelByOid')("incorrect result relation OID %u", resultoid[0]);
  }
  return null;
}

/** ExecInitModifyTable */
export function ExecInitModifyTable(node: ModifyTable, estate: EState, eflags: number): ModifyTableState {
  let mtstate: ModifyTableState = null;
  const subplan: Plan = node.lefttree;
  const operation: CmdType = node.operation;
  const total_nrels: number = list_length(node.resultRelations);
  let nrels: number = 0;
  let resultRelations: List = null;
  let withCheckOptionLists: List = null;
  let returningLists: List = null;
  let updateColnosLists: List = null;
  let mergeActionLists: List = null;
  let mergeJoinConditions: List = null;
  let fdwPrivLists: List = null;
  let fdwDirectModifyPlans: Bitmapset = null;
  let resultRelInfo: ResultRelInfo = null;
  let arowmarks: List = null;
  let l: ListCell = null;
  let i: number = 0;
  let rel: RelationData = null;
  // check for unsupported flags
  // Only consider unpruned relations for initializing their ResultRelInfo
  // struct and other fields such as withCheckOptions, etc.
  //
  // Note: We must avoid pruning every result relation.  This is important
  // for MERGE, since even if every result relation is pruned from the
  // subplan, there might still be NOT MATCHED rows, for which there may be
  // INSERT actions to perform.  To allow these actions to be found, at
  // least one result relation must be kept.  Also, when inserting into a
  // partitioned table, ExecInitPartitionInfo() needs a ResultRelInfo struct
  // as a reference for building the ResultRelInfo of the target partition.
  // In either case, it doesn't matter which result relation is kept, so we
  // just keep the first one, if all others have been pruned.  See also,
  // ExecDoInitialPruning(), which ensures that this first result relation
  // has been locked.
  i = 0;
  for (let l__state = { l: node.resultRelations, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    let rti: Index = l.int_value >>> 0;
    let keep_rel: boolean = false;
    keep_rel = bms_is_member(rti | 0, estate.es_unpruned_relids);
    if (!keep_rel && i === total_nrels - 1 && resultRelations === null) {
      // all result relations pruned; keep the first one
      keep_rel = true;
      rti = list_nth_cell(node.resultRelations, 0).int_value >>> 0;
      i = 0;
    }
    if (keep_rel) {
      const fdwPrivList: List = list_nth(node.fdwPrivLists, i);
      resultRelations = lappend_int(resultRelations, rti | 0);
      if (node.withCheckOptionLists) {
        const withCheckOptions: List = list_nth(node.withCheckOptionLists, i);
        withCheckOptionLists = lappend(withCheckOptionLists, withCheckOptions);
      }
      if (node.returningLists) {
        const returningList: List = list_nth(node.returningLists, i);
        returningLists = lappend(returningLists, returningList);
      }
      if (node.updateColnosLists) {
        const updateColnosList: List = list_nth(node.updateColnosLists, i);
        updateColnosLists = lappend(updateColnosLists, updateColnosList);
      }
      if (node.mergeActionLists) {
        const mergeActionList: List = list_nth(node.mergeActionLists, i);
        mergeActionLists = lappend(mergeActionLists, mergeActionList);
      }
      if (node.mergeJoinConditions) {
        const mergeJoinCondition: List = list_nth(node.mergeJoinConditions, i);
        mergeJoinConditions = lappend(mergeJoinConditions, mergeJoinCondition);
      }
      // fdwPrivLists/fdwDirectModifyPlans are re-indexed to match
      // resultRelations
      fdwPrivLists = lappend(fdwPrivLists, fdwPrivList);
      if (bms_is_member(i, node.fdwDirectModifyPlans)) {
        const new_index: number = list_length(resultRelations) - 1;
        fdwDirectModifyPlans = bms_add_member(fdwDirectModifyPlans, new_index);
      }
    }
    i++;
  }
  nrels = list_length(resultRelations);
  // create state structure
  mtstate = makeNode(ModifyTableState, T_ModifyTableState);
  mtstate.plan = node;
  mtstate.state = estate;
  mtstate.ExecProcNode = ExecModifyTable;
  mtstate.operation = operation;
  mtstate.canSetTag = node.canSetTag;
  mtstate.mt_done = false;
  mtstate.mt_nrels = nrels;
  mtstate.resultRelInfo = allocObjs(ResultRelInfo, nrels);
  mtstate.mt_merge_pending_not_matched = null;
  mtstate.mt_merge_inserted = 0;
  mtstate.mt_merge_updated = 0;
  mtstate.mt_merge_deleted = 0;
  mtstate.mt_updateColnosLists = updateColnosLists;
  mtstate.mt_mergeActionLists = mergeActionLists;
  mtstate.mt_mergeJoinConditions = mergeJoinConditions;
  mtstate.mt_fdwPrivLists = fdwPrivLists;
  // Resolve the target relation. This is the same as:
  //
  // - the relation for which we will fire FOR STATEMENT triggers,
  // - the relation into whose tuple format all captured transition tuples
  //   must be converted, and
  // - the root partitioned table used for tuple routing.
  //
  // If it's a partitioned or inherited table, the root partition or
  // appendrel RTE doesn't appear elsewhere in the plan and its RT index is
  // given explicitly in node->rootRelation.  Otherwise, the target relation
  // is the sole relation in the node->resultRelations list and, since it can
  // never be pruned, also in the resultRelations list constructed above.
  if (node.rootRelation > 0) {
    mtstate.rootResultRelInfo = makeNode(ResultRelInfo, T_ResultRelInfo);
    ExecInitResultRelation(estate, mtstate.rootResultRelInfo, node.rootRelation);
  } else {
    mtstate.rootResultRelInfo = mtstate.resultRelInfo;
    ExecInitResultRelation(estate, mtstate.resultRelInfo, list_nth_cell(resultRelations, 0).int_value >>> 0);
  }
  // set up epqstate with dummy subplan data for the moment
  EvalPlanQualInit(mtstate.mt_epqstate, estate, null, null, node.epqParam, resultRelations);
  mtstate.fireBSTriggers = true;
  // Build state for collecting transition tuples.  This requires having a
  // valid trigger query context, so skip it in explain-only mode.
  if ((eflags & EXEC_FLAG_EXPLAIN_ONLY) === 0) {
    ExecSetupTransitionCaptureState(mtstate, estate);
  }
  // Open all the result relations and initialize the ResultRelInfo structs.
  // (But root relation was initialized above, if it's part of the array.)
  // We must do this before initializing the subplan, because direct-modify
  // FDWs expect their ResultRelInfos to be available.
  resultRelInfo = mtstate.resultRelInfo;
  i = 0;
  for (let l__state = { l: resultRelations, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const resultRelation: Index = l.int_value >>> 0;
    let mergeActions: List = null;
    if (mergeActionLists) {
      mergeActions = list_nth(mergeActionLists, i);
    }
    if (resultRelInfo !== mtstate.rootResultRelInfo) {
      ExecInitResultRelation(estate, resultRelInfo, resultRelation);
      // For child result relations, store the root result relation
      // pointer.  We do so for the convenience of places that want to
      // look at the query's original target relation but don't have the
      // mtstate handy.
      resultRelInfo.ri_RootResultRelInfo = mtstate.rootResultRelInfo;
    }
    // Initialize the usesFdwDirectModify flag
    resultRelInfo.ri_usesFdwDirectModify = bms_is_member(i, fdwDirectModifyPlans);
    // Verify result relation is a valid target for the current operation
    CheckValidResultRel(resultRelInfo, operation, node.onConflictAction, mergeActions);
    resultRelInfo = ResultRelInfo.at(resultRelInfo, 1);
    i++;
  }
  // Now we may initialize the subplan.
  mtstate.lefttree = ExecInitNode(subplan, estate, eflags);
  // Do additional per-result-relation initialization.
  for (i = 0; i < nrels; i++) {
    resultRelInfo = ResultRelInfo.at(mtstate.resultRelInfo, i);
    // Let FDWs init themselves for foreign-table result rels
    if (!resultRelInfo.ri_usesFdwDirectModify && resultRelInfo.ri_FdwRoutine !== null && resultRelInfo.ri_FdwRoutine.BeginForeignModify !== null) {
      const fdw_private: List = list_nth(fdwPrivLists, i);
      resultRelInfo.ri_FdwRoutine.BeginForeignModify(mtstate, resultRelInfo, fdw_private, i, eflags);
    }
    // For UPDATE/DELETE/MERGE, find the appropriate junk attr now, either
    // a 'ctid' or 'wholerow' attribute depending on relkind.  For foreign
    // tables, the FDW might have created additional junk attr(s), but
    // those are no concern of ours.
    if (operation === CMD_UPDATE || operation === CMD_DELETE || operation === CMD_MERGE) {
      let relkind: number = 0;
      relkind = resultRelInfo.ri_RelationDesc.rd_rel.relkind;
      if (relkind === RELKIND_RELATION || relkind === RELKIND_MATVIEW || relkind === RELKIND_PARTITIONED_TABLE) {
        resultRelInfo.ri_RowIdAttNo = ExecFindJunkAttributeInTlist(subplan.targetlist, $("ctid"));
        // For heap relations, a ctid junk attribute must be present.
        // Partitioned tables should only appear here when all leaf
        // partitions were pruned, in which case no rows can be
        // produced and ctid is not needed.
        if (relkind === RELKIND_PARTITIONED_TABLE) {
        } else if (resultRelInfo.ri_RowIdAttNo === 0) {
          throw elog(21, $c, 5191, 'ExecInitModifyTable')("could not find junk ctid column");
        }
      } else if (relkind === RELKIND_FOREIGN_TABLE) {
        // We don't support MERGE with foreign tables for now.  (It's
        // problematic because the implementation uses CTID.)
        // When there is a row-level trigger, there should be a
        // wholerow attribute.  We also require it to be present in
        // UPDATE and MERGE, so we can get the values of unchanged
        // columns.
        resultRelInfo.ri_RowIdAttNo = ExecFindJunkAttributeInTlist(subplan.targetlist, $("wholerow"));
        if ((mtstate.operation === CMD_UPDATE || mtstate.operation === CMD_MERGE) && resultRelInfo.ri_RowIdAttNo === 0) {
          throw elog(21, $c, 5212, 'ExecInitModifyTable')("could not find junk wholerow column");
        }
      } else {
        // Other valid target relkinds must provide wholerow
        resultRelInfo.ri_RowIdAttNo = ExecFindJunkAttributeInTlist(subplan.targetlist, $("wholerow"));
        if (resultRelInfo.ri_RowIdAttNo === 0) {
          throw elog(21, $c, 5221, 'ExecInitModifyTable')("could not find junk wholerow column");
        }
      }
    }
  }
  // If this is an inherited update/delete/merge, there will be a junk
  // attribute named "tableoid" present in the subplan's targetlist.  It
  // will be used to identify the result relation for a given tuple to be
  // updated/deleted/merged.
  mtstate.mt_resultOidAttno = ExecFindJunkAttributeInTlist(subplan.targetlist, $("tableoid"));
  mtstate.mt_lastResultOid = InvalidOid; // force lookup at first tuple
  mtstate.mt_lastResultIndex = 0; // must be zero if no such attr
  // Get the root target relation
  rel = mtstate.rootResultRelInfo.ri_RelationDesc;
  // Build state for tuple routing if it's a partitioned INSERT.  An UPDATE
  // or MERGE might need this too, but only if it actually moves tuples
  // between partitions; in that case setup is done by
  // ExecCrossPartitionUpdate.
  if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE && operation === CMD_INSERT) {
    mtstate.mt_partition_tuple_routing = ExecSetupPartitionTupleRouting(estate, rel);
  }
  // Initialize any WITH CHECK OPTION constraints if needed.
  resultRelInfo = mtstate.resultRelInfo;
  for (let l__state = { l: withCheckOptionLists, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const wcoList: List = l.ptr_value;
    let wcoExprs: List = null;
    let ll: ListCell = null;
    for (let ll__state = { l: wcoList, i: 0 } as ForEachState; ll__state.l !== null && ll__state.i < ll__state.l.length ? (ll = ListCell.at(ll__state.l.elements, ll__state.i), 1) : (ll = null, 0); ll__state.i++) {
      const wco: WithCheckOption = ll.ptr_value;
      const wcoExpr: ExprState = ExecInitQual(wco.qual as any as List, mtstate);
      wcoExprs = lappend(wcoExprs, wcoExpr);
    }
    resultRelInfo.ri_WithCheckOptions = wcoList;
    resultRelInfo.ri_WithCheckOptionExprs = wcoExprs;
    resultRelInfo = ResultRelInfo.at(resultRelInfo, 1);
  }
  // Initialize RETURNING projections if needed.
  if (returningLists) {
    let slot: TupleTableSlot = null;
    let econtext: ExprContext = null;
    // Initialize result tuple slot and assign its rowtype using the plan
    // node's declared targetlist, which the planner set up to be the same
    // as the first (before runtime pruning) RETURNING list.  We assume
    // all the result rels will produce compatible output.
    ExecInitResultTupleSlotTL(mtstate, TTSOpsVirtual);
    slot = mtstate.ps_ResultTupleSlot;
    // Need an econtext too
    if (mtstate.ps_ExprContext === null) {
      ExecAssignExprContext(estate, mtstate);
    }
    econtext = mtstate.ps_ExprContext;
    // Build a projection for each result rel.
    resultRelInfo = mtstate.resultRelInfo;
    for (let l__state = { l: returningLists, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const rlist: List = l.ptr_value;
      resultRelInfo.ri_returningList = rlist;
      resultRelInfo.ri_projectReturning = ExecBuildProjectionInfo(rlist, econtext, slot, mtstate, resultRelInfo.ri_RelationDesc.rd_att);
      resultRelInfo = ResultRelInfo.at(resultRelInfo, 1);
    }
  } else {
    // We still must construct a dummy result tuple type, because InitPlan
    // expects one (maybe should change that?).
    ExecInitResultTypeTL(mtstate);
    mtstate.ps_ExprContext = null;
  }
  // Set the list of arbiter indexes if needed for ON CONFLICT
  resultRelInfo = mtstate.resultRelInfo;
  if (node.onConflictAction !== ONCONFLICT_NONE) {
    // insert may only have one relation, inheritance is not expanded
    resultRelInfo.ri_onConflictArbiterIndexes = node.arbiterIndexes;
  }
  // For ON CONFLICT DO SELECT/UPDATE, initialize the ON CONFLICT action
  // state.
  if (node.onConflictAction === ONCONFLICT_UPDATE || node.onConflictAction === ONCONFLICT_SELECT) {
    const onconfl: OnConflictActionState = makeNode(OnConflictActionState, T_OnConflictActionState);
    // already exists if created by RETURNING processing above
    if (mtstate.ps_ExprContext === null) {
      ExecAssignExprContext(estate, mtstate);
    }
    // action state for DO SELECT/UPDATE
    resultRelInfo.ri_onConflict = onconfl;
    // lock strength for DO SELECT [FOR UPDATE/SHARE]
    onconfl.oc_LockStrength = node.onConflictLockStrength;
    // initialize slot for the existing tuple
    onconfl.oc_Existing = table_slot_create(resultRelInfo.ri_RelationDesc, mtstate.state.es_tupleTable$);
    // For ON CONFLICT DO UPDATE, initialize target list and projection.
    if (node.onConflictAction === ONCONFLICT_UPDATE) {
      let econtext: ExprContext = null;
      let relationDesc: TupleDescData = null;
      econtext = mtstate.ps_ExprContext;
      relationDesc = resultRelInfo.ri_RelationDesc.rd_att;
      // Create the tuple slot for the UPDATE SET projection. We want a
      // slot of the table's type here, because the slot will be used to
      // insert into the table, and for RETURNING processing - which may
      // access system attributes.
      onconfl.oc_ProjSlot = table_slot_create(resultRelInfo.ri_RelationDesc, mtstate.state.es_tupleTable$);
      // build UPDATE SET projection state
      onconfl.oc_ProjInfo = ExecBuildUpdateProjection(node.onConflictSet, true, node.onConflictCols, relationDesc, econtext, onconfl.oc_ProjSlot, mtstate);
    }
    // initialize state to evaluate the WHERE clause, if any
    if (node.onConflictWhere) {
      let qualexpr: ExprState = null;
      qualexpr = ExecInitQual(node.onConflictWhere as any as List, mtstate);
      onconfl.oc_WhereClause = qualexpr;
    }
  }
  // If we have any secondary relations in an UPDATE or DELETE, they need to
  // be treated like non-locked relations in SELECT FOR UPDATE, i.e., the
  // EvalPlanQual mechanism needs to be told about them.  This also goes for
  // the source relations in a MERGE.  Locate the relevant ExecRowMarks.
  arowmarks = null;
  for (let l__state = { l: node.rowMarks, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rc: PlanRowMark = l.ptr_value;
    const rte: RangeTblEntry = exec_rt_fetch(rc.rti, estate);
    let erm: ExecRowMark = null;
    let aerm: ExecAuxRowMark = null;
    // ignore "parent" rowmarks; they are irrelevant at runtime
    if (rc.isParent) {
      continue;
    }
    // Also ignore rowmarks belonging to child tables that have been
    // pruned in ExecDoInitialPruning().
    if (rte.rtekind === RTE_RELATION && !bms_is_member(rc.rti | 0, estate.es_unpruned_relids)) {
      continue;
    }
    // Find ExecRowMark and build ExecAuxRowMark
    erm = ExecFindRowMark(estate, rc.rti, false);
    aerm = ExecBuildAuxRowMark(erm, subplan.targetlist);
    arowmarks = lappend(arowmarks, aerm);
  }
  // For a MERGE command, initialize its state
  if (mtstate.operation === CMD_MERGE) {
    ExecInitMerge(mtstate, estate);
  }
  EvalPlanQualSetPlan(mtstate.mt_epqstate, subplan, arowmarks);
  // If there are a lot of result relations, use a hash table to speed the
  // lookups.  If there are not a lot, a simple linear search is faster.
  //
  // It's not clear where the threshold is, but try 64 for starters.  In a
  // debugging build, use a small threshold so that we get some test
  // coverage of both code paths.
  if (nrels >= MT_NRELS_HASH) {
    const hash_ctl = new HASHCTL();
    hash_ctl.keysize = 4;
    hash_ctl.entrysize = MTTargetRelLookup.$size, hash_ctl.$entry = MTTargetRelLookup;
    hash_ctl.hcxt = CurrentMemoryContext;
    mtstate.mt_resultOidHash = hash_create($("ModifyTable target hash"), BigInt(nrels), hash_ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
    for (i = 0; i < nrels; i++) {
      const hashkey = scalarBox("u32", 0);
      let mtlookup: MTTargetRelLookup = null;
      const found = [false];
      resultRelInfo = ResultRelInfo.at(mtstate.resultRelInfo, i);
      hashkey[0] = resultRelInfo.ri_RelationDesc.rd_id;
      mtlookup = hash_search(mtstate.mt_resultOidHash, typed(hashkey, "u32"), HASH_ENTER, found);
      mtlookup.relationIndex = i;
    }
  } else {
    mtstate.mt_resultOidHash = null;
  }
  // Determine if the FDW supports batch insert and determine the batch size
  // (a FDW may support batching, but it may be disabled for the
  // server/table).
  //
  // We only do this for INSERT, so that for UPDATE/DELETE the batch size
  // remains set to 0.
  if (operation === CMD_INSERT) {
    // insert may only have one relation, inheritance is not expanded
    resultRelInfo = mtstate.resultRelInfo;
    if (!resultRelInfo.ri_usesFdwDirectModify && resultRelInfo.ri_FdwRoutine !== null && resultRelInfo.ri_FdwRoutine.GetForeignModifyBatchSize !== null && resultRelInfo.ri_FdwRoutine.ExecForeignBatchInsert !== null) {
      resultRelInfo.ri_BatchSize = resultRelInfo.ri_FdwRoutine.GetForeignModifyBatchSize(resultRelInfo);
    } else {
      resultRelInfo.ri_BatchSize = 1;
    }
  }
  // Lastly, if this is not the primary (canSetTag) ModifyTable node, add it
  // to estate->es_auxmodifytables so that it will be run to completion by
  // ExecPostprocessPlan.  (It'd actually work fine to add the primary
  // ModifyTable node too, but there's no need.)  Note the use of lcons not
  // lappend: we need later-initialized ModifyTable nodes to be shut down
  // before earlier ones.  This ensures that we don't throw away RETURNING
  // rows that need to be seen by a later CTE subplan.
  if (!mtstate.canSetTag) {
    estate.es_auxmodifytables = lcons(mtstate, estate.es_auxmodifytables);
  }
  return mtstate;
}

/**
 *   ExecEndModifyTable
 *
 *   Shuts down the plan.
 *
 *   Returns nothing of interest.
 */
export function ExecEndModifyTable(node: ModifyTableState): void {
  let i: number = 0;
  // Allow any FDWs to shut down
  for (i = 0; i < node.mt_nrels; i++) {
    let j: number = 0;
    const resultRelInfo: ResultRelInfo = ResultRelInfo.at(node.resultRelInfo, i);
    if (!resultRelInfo.ri_usesFdwDirectModify && resultRelInfo.ri_FdwRoutine !== null && resultRelInfo.ri_FdwRoutine.EndForeignModify !== null) {
      resultRelInfo.ri_FdwRoutine.EndForeignModify(node.state, resultRelInfo);
    }
    // Cleanup the initialized batch slots. This only matters for FDWs
    // with batching, but the other cases will have ri_NumSlotsInitialized
    // == 0.
    for (j = 0; j < resultRelInfo.ri_NumSlotsInitialized; j++) {
      ExecDropSingleTupleTableSlot(resultRelInfo.ri_Slots[j]);
      ExecDropSingleTupleTableSlot(resultRelInfo.ri_PlanSlots[j]);
    }
  }
  // Close all the partitioned tables, leaf partitions, and their indices
  // and release the slot used for tuple routing, if set.
  if (node.mt_partition_tuple_routing) {
    ExecCleanupTupleRouting(node, node.mt_partition_tuple_routing);
    if (node.mt_root_tuple_slot) {
      ExecDropSingleTupleTableSlot(node.mt_root_tuple_slot);
    }
  }
  // Terminate EPQ execution if active
  EvalPlanQualEnd(node.mt_epqstate);
  // shut down subplan
  ExecEndNode(node.lefttree);
}

export function ExecReScanModifyTable(node: ModifyTableState): void {
  // Currently, we don't need to support rescan on ModifyTable nodes. The
  // semantics of that would be a bit debatable anyway.
  throw elog(21, $c, 5591, 'ExecReScanModifyTable')("ExecReScanModifyTable is not implemented");
}

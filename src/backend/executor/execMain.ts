// execMain.c
//   top level executor interface routines
//
// INTERFACE ROUTINES
// ExecutorStart()
// ExecutorRun()
// ExecutorFinish()
// ExecutorEnd()
//
// These four procedures are the external interface to the executor.
// In each case, the query descriptor is required as an argument.
//
// ExecutorStart must be called at the beginning of execution of any
// query plan and ExecutorEnd must always be called at the end of
// execution of a plan (unless it is aborted due to error).
//
// ExecutorRun accepts direction and count arguments that specify whether
// the plan is to be executed forwards, backwards, and for how many tuples.
// In some cases ExecutorRun may be called multiple times to process all
// the tuples for a plan.  It is also acceptable to stop short of executing
// the whole plan (but only if it is a SELECT).
//
// ExecutorFinish must be called after the final ExecutorRun call and
// before ExecutorEnd.  This can be omitted only in case of EXPLAIN,
// which should also omit ExecutorRun.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/execMain.c
import { build_attrmap_by_name_if_req } from '../access/common/attmap.ts';
import { execute_attr_map_slot } from '../access/common/tupconvert.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { table_slot_create } from '../access/table/tableam.ts';
import { EnterParallelMode, ExitParallelMode, GetCurrentCommandId, IsInParallelMode, XactReadOnly } from '../access/transam/xact.ts';
import { aclcheck_error, pg_attribute_aclcheck, pg_attribute_aclcheck_all, pg_class_aclcheck, pg_class_aclmask } from '../catalog/aclchk.ts';
import { IsInplaceUpdateRelation } from '../catalog/catalog.ts';
import { isTempNamespace } from '../catalog/namespace.ts';
import { get_relkind_objtype } from '../catalog/objectaddress.ts';
import { get_partition_ancestors } from '../catalog/partition.ts';
import { MatViewIncrementalMaintenanceIsEnabled } from '../commands/matview.ts';
import { AfterTriggerBeginQuery, AfterTriggerEndQuery, CopyTriggerDesc } from '../commands/trigger.ts';
import { ExecReScan } from './execAmi.ts';
import { ExecCheck, ExecPrepareCheck, ExecPrepareExpr } from './execExpr.ts';
import { ExecCloseIndices } from './execIndexing.ts';
import { ExecFilterJunk, ExecFindJunkAttributeInTlist, ExecInitJunkFilter } from './execJunk.ts';
import { ExecCreatePartitionPruneStates, ExecDoInitialPruning } from './execPartition.ts';
import { ExecEndNode, ExecInitNode, ExecShutdownNode } from './execProcnode.ts';
import { CheckCmdReplicaIdentity } from './execReplication.ts';
import { ExecInitExtraTupleSlot, ExecResetTupleTable, ExecStoreHeapTupleDatum, MakeTupleTableSlot, TTSOpsVirtual } from './execTuples.ts';
import { CreateExecutorState, ExecGetAllUpdatedCols, ExecGetInsertedCols, ExecGetRangeTableRelation, ExecGetResultType, ExecGetUpdatedCols, ExecInitRangeTable, FreeExecutorState, MakePerTupleExprContext } from './execUtils.ts';
import { InstrAlloc, InstrAllocTrigger, InstrStart, InstrStop } from './instrument.ts';
import { ExecSetParamPlanMulti } from './nodeSubplan.ts';
import { GetFdwRoutineForRelation } from '../foreign/foreign.ts';
import { bms_add_member, bms_copy, bms_is_member, bms_next_member, bms_overlap, bms_union } from '../nodes/bitmapset.ts';
import { lappend, lappend_int } from '../nodes/list.ts';
import { stringToNode } from '../nodes/read.ts';
import { build_generation_expression, error_view_not_updatable, expand_generated_columns_in_expr, view_has_instead_trigger } from '../rewrite/rewriteHandler.ts';
import { PreventCommandIfParallelMode, PreventCommandIfReadOnly } from '../tcop/utility.ts';
import { pgstat_report_query_id } from '../utils/activity/backend_status.ts';
import { pgstat_update_parallel_workers_stats } from '../utils/activity/pgstat_database.ts';
import { getTypeOutputInfo, get_rel_name, get_rel_namespace, get_rel_relkind } from '../utils/cache/lsyscache.ts';
import { RelationGetPartitionQual } from '../utils/cache/partcache.ts';
import { RelationGetIndexAttrBitmap, errtable, errtablecol, errtableconstraint } from '../utils/cache/relcache.ts';
import { errcode, errdetail, errmsg } from '../utils/error/elog.ts';
import { OidOutputFunctionCall } from '../utils/fmgr/fmgr.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { pg_mbcliplen } from '../utils/mb/mbutils.ts';
import { check_enable_rls } from '../utils/misc/rls.ts';
import { MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { RegisterSnapshot, SnapshotAnyData, UnregisterSnapshot } from '../utils/time/snapmgr.ts';
import { appendBinaryStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { ForwardScanDirection, NoMovementScanDirection } from '../../include/access/sdir.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../include/access/sysattr.ts';
import { table_tuple_fetch_row_version } from '../../include/access/tableam.inline.ts';
import { ConstrCheck } from '../../include/access/tupdesc.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { ATTRIBUTE_GENERATED_VIRTUAL } from '../../include/catalog/pg_attribute_d.ts';
import { RELKIND_FOREIGN_TABLE, RELKIND_MATVIEW, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_SEQUENCE, RELKIND_TOASTVALUE, RELKIND_VIEW } from '../../include/catalog/pg_class_d.ts';
import { EXEC_FLAG_BACKWARD, EXEC_FLAG_EXPLAIN_ONLY, EXEC_FLAG_MARK, EXEC_FLAG_REWIND, EXEC_FLAG_SKIP_TRIGGERS } from '../../include/executor/executor.ts';
import { ExecGetJunkAttribute, ExecProcNode, ExecQual, exec_rt_fetch } from '../../include/executor/executor.inline.ts';
import { ExecClearTuple, ExecCopySlot, ExecMaterializeSlot, slot_attisnull, slot_getallattrs } from '../../include/executor/tuptable.inline.ts';
import { FmgrInfo } from '../../include/fmgr.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { ExecAuxRowMark, ExecRowMark, ResultRelInfo } from '../../include/nodes/execnodes.ts';
import { LockTupleExclusive, LockTupleNoKeyExclusive } from '../../include/nodes/lockoptions.ts';
import { CMD_DELETE, CMD_INSERT, CMD_MERGE, CMD_SELECT, CMD_UPDATE, ONCONFLICT_UPDATE, T_NullTest, T_ResultRelInfo } from '../../include/nodes/nodes.ts';
import { ParamExecData } from '../../include/nodes/params.ts';
import { ACL_INSERT, ACL_SELECT, ACL_UPDATE, RTE_RELATION, WCO_RLS_CONFLICT_CHECK, WCO_RLS_INSERT_CHECK, WCO_RLS_MERGE_DELETE_CHECK, WCO_RLS_MERGE_UPDATE_CHECK, WCO_RLS_UPDATE_CHECK, WCO_VIEW_CHECK, WCO_VIEW_CONFLICT_CHECK } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { ROW_MARK_COPY, ROW_MARK_EXCLUSIVE, ROW_MARK_KEYSHARE, ROW_MARK_NOKEYEXCLUSIVE, ROW_MARK_REFERENCE, ROW_MARK_SHARE } from '../../include/nodes/plannodes.ts';
import { IS_NOT_NULL, MERGE_WHEN_MATCHED, MERGE_WHEN_NOT_MATCHED_BY_SOURCE, MERGE_WHEN_NOT_MATCHED_BY_TARGET, NullTest } from '../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { ItemPointerSetInvalid } from '../../include/storage/itemptr.inline.ts';
import { NoLock } from '../../include/storage/lockdefs.ts';
import { CreateCommandName } from '../../include/tcop/utility.inline.ts';
import { ACLCHECK_NO_PRIV, ACLCHECK_OK, ACLMASK_ALL, ACLMASK_ANY } from '../../include/utils/acl.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { INDEX_ATTR_BITMAP_KEY } from '../../include/utils/relcache.ts';
import { RLS_ENABLED } from '../../include/utils/rls.ts';
import { $, Arr, Datum, Ptr, allocObjs, copyAs, fillAs, intPtr, makeNode, newArray, newBytes, subArr, toInt16 } from '../../runtime/c.ts';
import { DatumGetObjectId, DatumGetPointer } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import type { AttrMap } from '../../include/access/attmap.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { ScanDirection } from '../../include/access/sdir.ts';
import type { TupleConstr, TupleDescData } from '../../include/access/tupdesc.ts';
import type { Index } from '../../include/c.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { QueryDesc } from '../../include/executor/execdesc.ts';
import type { ExecutorCheckPerms_hook_type, ExecutorEnd_hook_type, ExecutorFinish_hook_type, ExecutorRun_hook_type, ExecutorStart_hook_type } from '../../include/executor/executor.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { FdwRoutine } from '../../include/foreign/fdwapi.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { EPQState, EState, ExprContext, ExprState, JunkFilter, PlanState } from '../../include/nodes/execnodes.ts';
import type { LockTupleMode } from '../../include/nodes/lockoptions.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { CmdType, Node, OnConflictAction } from '../../include/nodes/nodes.ts';
import type { AclMode, RTEPermissionInfo, RangeTblEntry, WCOKind, WithCheckOption } from '../../include/nodes/parsenodes.ts';
import type { ForBothState, ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Plan, PlanRowMark, PlannedStmt, RowMarkType } from '../../include/nodes/plannodes.ts';
import type { Expr, MergeAction, TargetEntry } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { DestReceiver } from '../../include/tcop/dest.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'execMain.c';

// Hooks for plugins to get control in ExecutorStart/Run/Finish/End
export let ExecutorStart_hook: ExecutorStart_hook_type = null;
export function set_ExecutorStart_hook(v: ExecutorStart_hook_type): ExecutorStart_hook_type { return (ExecutorStart_hook = v); }

export let ExecutorRun_hook: ExecutorRun_hook_type = null;
export function set_ExecutorRun_hook(v: ExecutorRun_hook_type): ExecutorRun_hook_type { return (ExecutorRun_hook = v); }

export let ExecutorFinish_hook: ExecutorFinish_hook_type = null;
export function set_ExecutorFinish_hook(v: ExecutorFinish_hook_type): ExecutorFinish_hook_type { return (ExecutorFinish_hook = v); }

export let ExecutorEnd_hook: ExecutorEnd_hook_type = null;
export function set_ExecutorEnd_hook(v: ExecutorEnd_hook_type): ExecutorEnd_hook_type { return (ExecutorEnd_hook = v); }

// Hook for plugin to get control in ExecCheckPermissions()
export let ExecutorCheckPerms_hook: ExecutorCheckPerms_hook_type = null;
export function set_ExecutorCheckPerms_hook(v: ExecutorCheckPerms_hook_type): ExecutorCheckPerms_hook_type { return (ExecutorCheckPerms_hook = v); }

// decls for local routines only used within this module

// end of local decls

/**
 *   ExecutorStart
 *
 *   This routine must be called at the beginning of any execution of any
 *   query plan
 *
 * Takes a QueryDesc previously created by CreateQueryDesc (which is separate
 * only because some places use QueryDescs for utility commands).  The tupDesc
 * field of the QueryDesc is filled in to describe the tuples that will be
 * returned, and the internal fields (estate and planstate) are set up.
 *
 * eflags contains flag bits as described in executor.h.
 *
 * NB: the CurrentMemoryContext when this is called will become the parent
 * of the per-query context used for this Executor invocation.
 *
 * We provide a function hook variable that lets loadable plugins
 * get control when ExecutorStart is called.  Such a plugin would
 * normally call standard_ExecutorStart().
 */
export function ExecutorStart(queryDesc: QueryDesc, eflags: number): void {
  // In some cases (e.g. an EXECUTE statement or an execute message with the
  // extended query protocol) the query_id won't be reported, so do it now.
  //
  // Note that it's harmless to report the query_id multiple times, as the
  // call will be ignored if the top level query_id has already been
  // reported.
  pgstat_report_query_id(queryDesc.plannedstmt.queryId, false);
  if (ExecutorStart_hook) {
    ExecutorStart_hook(queryDesc, eflags);
  } else {
    standard_ExecutorStart(queryDesc, eflags);
  }
}

export function standard_ExecutorStart(queryDesc: QueryDesc, eflags: number): void {
  let estate: EState = null;
  let oldcontext: MemoryContextData = null;
  // sanity checks: queryDesc must not be started already
  // caller must ensure the query's snapshot is active
  // If the transaction is read-only, we need to check if any writes are
  // planned to non-temporary tables.  EXPLAIN is considered read-only.
  //
  // Don't allow writes in parallel mode.  Supporting UPDATE and DELETE
  // would require (a) storing the combo CID hash in shared memory, rather
  // than synchronizing it just once at the start of parallelism, and (b) an
  // alternative to heap_update()'s reliance on xmax for mutual exclusion.
  // INSERT may have no such troubles, but we forbid it to simplify the
  // checks.
  //
  // We have lower-level defenses in CommandCounterIncrement and elsewhere
  // against performing unsafe operations in parallel mode, but this gives a
  // more user-friendly error message.
  if ((XactReadOnly || IsInParallelMode()) && (eflags & EXEC_FLAG_EXPLAIN_ONLY) === 0) {
    ExecCheckXactReadOnly(queryDesc.plannedstmt);
  }
  // Build EState, switch into per-query memory context for startup.
  estate = CreateExecutorState();
  queryDesc.estate = estate;
  oldcontext = MemoryContextSwitchTo(estate.es_query_cxt);
  // Fill in external parameters, if any, from queryDesc; and allocate
  // workspace for internal parameters
  estate.es_param_list_info = queryDesc.params;
  if (queryDesc.plannedstmt.paramExecTypes !== null) {
    let nParamExec: number = 0;
    nParamExec = list_length(queryDesc.plannedstmt.paramExecTypes);
    estate.es_param_exec_vals = allocObjs(ParamExecData, nParamExec);
  }
  // We now require all callers to provide sourceText
  estate.es_sourceText = queryDesc.sourceText;
  // Fill in the query environment, if any, from queryDesc.
  estate.es_queryEnv = queryDesc.queryEnv;
  // If non-read-only query, set the command ID to mark output tuples with
  switch (queryDesc.operation) {
    case CMD_SELECT:
      // SELECT FOR [KEY] UPDATE/SHARE and modifying CTEs need to mark
      // tuples
      if (queryDesc.plannedstmt.rowMarks !== null || queryDesc.plannedstmt.hasModifyingCTE) {
        estate.es_output_cid = GetCurrentCommandId(true);
      }
      // A SELECT without modifying CTEs can't possibly queue triggers,
      // so force skip-triggers mode. This is just a marginal efficiency
      // hack, since AfterTriggerBeginQuery/AfterTriggerEndQuery aren't
      // all that expensive, but we might as well do it.
      if (!queryDesc.plannedstmt.hasModifyingCTE) {
        eflags |= EXEC_FLAG_SKIP_TRIGGERS;
      }
      break;
    case CMD_INSERT:
    case CMD_DELETE:
    case CMD_UPDATE:
    case CMD_MERGE:
      estate.es_output_cid = GetCurrentCommandId(true);
      break;
    default:
      throw elog(21, $c, 239, 'standard_ExecutorStart')("unrecognized operation code: %d", queryDesc.operation | 0);
      break;
  }
  // Copy other important information into the EState
  estate.es_snapshot = RegisterSnapshot(queryDesc.snapshot);
  estate.es_crosscheck_snapshot = RegisterSnapshot(queryDesc.crosscheck_snapshot);
  estate.es_top_eflags = eflags;
  estate.es_instrument = queryDesc.instrument_options;
  estate.es_jit_flags = queryDesc.plannedstmt.jitFlags;
  // Set up query-level instrumentation if extensions have requested it via
  // query_instr_options. Ensure an extension has not allocated query_instr
  // itself.
  if (queryDesc.query_instr_options) {
    queryDesc.query_instr = InstrAlloc(queryDesc.query_instr_options);
  }
  // Set up an AFTER-trigger statement context, unless told not to, or
  // unless it's EXPLAIN-only mode (when ExecutorFinish won't be called).
  if ((eflags & (EXEC_FLAG_SKIP_TRIGGERS | EXEC_FLAG_EXPLAIN_ONLY)) === 0) {
    AfterTriggerBeginQuery();
  }
  // Initialize the plan state tree
  InitPlan(queryDesc, eflags);
  MemoryContextSwitchTo(oldcontext);
}

/**
 *   ExecutorRun
 *
 *   This is the main routine of the executor module. It accepts
 *   the query descriptor from the traffic cop and executes the
 *   query plan.
 *
 *   ExecutorStart must have been called already.
 *
 *   If direction is NoMovementScanDirection then nothing is done
 *   except to start up/shut down the destination.  Otherwise,
 *   we retrieve up to 'count' tuples in the specified direction.
 *
 *   Note: count = 0 is interpreted as no portal limit, i.e., run to
 *   completion.  Also note that the count limit is only applied to
 *   retrieved tuples, not for instance to those inserted/updated/deleted
 *   by a ModifyTable plan node.
 *
 *   There is no return value, but output tuples (if any) are sent to
 *   the destination receiver specified in the QueryDesc; and the number
 *   of tuples processed at the top level can be found in
 *   estate->es_processed.  The total number of tuples processed in all
 *   the ExecutorRun calls can be found in estate->es_total_processed.
 *
 *   We provide a function hook variable that lets loadable plugins
 *   get control when ExecutorRun is called.  Such a plugin would
 *   normally call standard_ExecutorRun().
 */
export function ExecutorRun(queryDesc: QueryDesc, direction: ScanDirection, count: bigint): void {
  if (ExecutorRun_hook) {
    ExecutorRun_hook(queryDesc, direction, count);
  } else {
    standard_ExecutorRun(queryDesc, direction, count);
  }
}

export function standard_ExecutorRun(queryDesc: QueryDesc, direction: ScanDirection, count: bigint): void {
  let estate: EState = null;
  let operation: CmdType = 0;
  let dest: DestReceiver = null;
  let sendTuples: boolean = false;
  let oldcontext: MemoryContextData = null;
  // sanity checks
  estate = queryDesc.estate;
  // caller must ensure the query's snapshot is active
  // Switch into per-query memory context
  oldcontext = MemoryContextSwitchTo(estate.es_query_cxt);
  // Allow instrumentation of Executor overall runtime
  if (queryDesc.query_instr) {
    InstrStart(queryDesc.query_instr);
  }
  // extract information from the query descriptor and the query feature.
  operation = queryDesc.operation;
  dest = queryDesc.dest;
  // startup tuple receiver, if we will be emitting tuples
  estate.es_processed = 0n;
  sendTuples = operation === CMD_SELECT || queryDesc.plannedstmt.hasReturning;
  if (sendTuples) {
    dest.rStartup(dest, operation | 0, queryDesc.tupDesc);
  }
  // Run plan, unless direction is NoMovement.
  //
  // Note: pquery.c selects NoMovement if a prior call already reached
  // end-of-data in the user-specified fetch direction.  This is important
  // because various parts of the executor can misbehave if called again
  // after reporting EOF.  For example, heapam.c would actually restart a
  // heapscan and return all its data afresh.  There is also some doubt
  // about whether a parallel plan would operate properly if an additional,
  // necessarily non-parallel execution request occurs after completing a
  // parallel execution.  (That case should work, but it's untested.)
  if (!((direction | 0) === NoMovementScanDirection)) {
    ExecutePlan(queryDesc, operation, sendTuples, count, direction, dest);
  }
  // Update es_total_processed to keep track of the number of tuples
  // processed across multiple ExecutorRun() calls.
  estate.es_total_processed = BigInt.asUintN(64, estate.es_total_processed + estate.es_processed);
  // shutdown tuple receiver, if we started it
  if (sendTuples) {
    dest.rShutdown(dest);
  }
  if (queryDesc.query_instr) {
    InstrStop(queryDesc.query_instr);
  }
  MemoryContextSwitchTo(oldcontext);
}

/**
 *   ExecutorFinish
 *
 *   This routine must be called after the last ExecutorRun call.
 *   It performs cleanup such as firing AFTER triggers.  It is
 *   separate from ExecutorEnd because EXPLAIN ANALYZE needs to
 *   include these actions in the total runtime.
 *
 *   We provide a function hook variable that lets loadable plugins
 *   get control when ExecutorFinish is called.  Such a plugin would
 *   normally call standard_ExecutorFinish().
 */
export function ExecutorFinish(queryDesc: QueryDesc): void {
  if (ExecutorFinish_hook) {
    ExecutorFinish_hook(queryDesc);
  } else {
    standard_ExecutorFinish(queryDesc);
  }
}

export function standard_ExecutorFinish(queryDesc: QueryDesc): void {
  let estate: EState = null;
  let oldcontext: MemoryContextData = null;
  // sanity checks
  estate = queryDesc.estate;
  // This should be run once and only once per Executor instance
  // Switch into per-query memory context
  oldcontext = MemoryContextSwitchTo(estate.es_query_cxt);
  // Allow instrumentation of Executor overall runtime
  if (queryDesc.query_instr) {
    InstrStart(queryDesc.query_instr);
  }
  // Run ModifyTable nodes to completion
  ExecPostprocessPlan(estate);
  // Execute queued AFTER triggers, unless told not to
  if ((estate.es_top_eflags & EXEC_FLAG_SKIP_TRIGGERS) === 0) {
    AfterTriggerEndQuery(estate);
  }
  if (queryDesc.query_instr) {
    InstrStop(queryDesc.query_instr);
  }
  MemoryContextSwitchTo(oldcontext);
  estate.es_finished = true;
}

/**
 *   ExecutorEnd
 *
 *   This routine must be called at the end of execution of any
 *   query plan
 *
 *   We provide a function hook variable that lets loadable plugins
 *   get control when ExecutorEnd is called.  Such a plugin would
 *   normally call standard_ExecutorEnd().
 */
export function ExecutorEnd(queryDesc: QueryDesc): void {
  if (ExecutorEnd_hook) {
    ExecutorEnd_hook(queryDesc);
  } else {
    standard_ExecutorEnd(queryDesc);
  }
}

export function standard_ExecutorEnd(queryDesc: QueryDesc): void {
  let estate: EState = null;
  let oldcontext: MemoryContextData = null;
  // sanity checks
  estate = queryDesc.estate;
  if (estate.es_parallel_workers_to_launch > 0) {
    pgstat_update_parallel_workers_stats(estate.es_parallel_workers_to_launch, estate.es_parallel_workers_launched);
  }
  // Check that ExecutorFinish was called, unless in EXPLAIN-only mode. This
  // Assert is needed because ExecutorFinish is new as of 9.1, and callers
  // might forget to call it.
  // Switch into per-query memory context to run ExecEndPlan
  oldcontext = MemoryContextSwitchTo(estate.es_query_cxt);
  ExecEndPlan(queryDesc.planstate, estate);
  // do away with our snapshots
  UnregisterSnapshot(estate.es_snapshot);
  UnregisterSnapshot(estate.es_crosscheck_snapshot);
  // Must switch out of context before destroying it
  MemoryContextSwitchTo(oldcontext);
  // Release EState and per-query memory context.  This should release
  // everything the executor has allocated.
  FreeExecutorState(estate);
  // Reset queryDesc fields that no longer point to anything
  queryDesc.tupDesc = null;
  queryDesc.estate = null;
  queryDesc.planstate = null;
  queryDesc.query_instr = null;
}

/**
 *   ExecutorRewind
 *
 *   This routine may be called on an open queryDesc to rewind it
 *   to the start.
 */
export function ExecutorRewind(queryDesc: QueryDesc): void {
  let estate: EState = null;
  let oldcontext: MemoryContextData = null;
  // sanity checks
  estate = queryDesc.estate;
  // It's probably not sensible to rescan updating queries
  // Switch into per-query memory context
  oldcontext = MemoryContextSwitchTo(estate.es_query_cxt);
  // rescan plan
  ExecReScan(queryDesc.planstate);
  MemoryContextSwitchTo(oldcontext);
}

/**
 * ExecCheckPermissions
 *   Check access permissions of relations mentioned in a query
 *
 * Returns true if permissions are adequate.  Otherwise, throws an appropriate
 * error if ereport_on_violation is true, or simply returns false otherwise.
 *
 * Note that this does NOT address row-level security policies (aka: RLS).  If
 * rows will be returned to the user as a result of this permission check
 * passing, then RLS also needs to be consulted (and check_enable_rls()).
 *
 * See rewrite/rowsecurity.c.
 *
 * NB: rangeTable is no longer used by us, but kept around for the hooks that
 * might still want to look at the RTEs.
 */
export function ExecCheckPermissions(rangeTable: List, rteperminfos: List, ereport_on_violation: boolean): boolean {
  let l: ListCell = null;
  let result: boolean = true;
  for (let l__state = { l: rteperminfos, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const perminfo: RTEPermissionInfo = l.ptr_value;
    result = ExecCheckOneRelPerms(perminfo);
    if (!result) {
      if (ereport_on_violation) {
        aclcheck_error(ACLCHECK_NO_PRIV, get_relkind_objtype(get_rel_relkind(perminfo.relid)), get_rel_name(perminfo.relid));
      }
      return false;
    }
  }
  if (ExecutorCheckPerms_hook) {
    result = ExecutorCheckPerms_hook(rangeTable, rteperminfos, ereport_on_violation);
  }
  return result;
}

/**
 * ExecCheckOneRelPerms
 *   Check access permissions for a single relation.
 */
export function ExecCheckOneRelPerms(perminfo: RTEPermissionInfo): boolean {
  let requiredPerms: AclMode = 0n;
  let relPerms: AclMode = 0n;
  let remainingPerms: AclMode = 0n;
  let userid: Oid = 0;
  const relOid: Oid = perminfo.relid;
  requiredPerms = perminfo.requiredPerms;
  // userid to check as: current user unless we have a setuid indication.
  //
  // Note: GetUserId() is presently fast enough that there's no harm in
  // calling it separately for each relation.  If that stops being true, we
  // could call it once in ExecCheckPermissions and pass the userid down
  // from there.  But for now, no need for the extra clutter.
  userid = perminfo.checkAsUser !== 0 ? perminfo.checkAsUser : GetUserId();
  // We must have *all* the requiredPerms bits, but some of the bits can be
  // satisfied from column-level rather than relation-level permissions.
  // First, remove any bits that are satisfied by relation permissions.
  relPerms = pg_class_aclmask(relOid, userid, requiredPerms, ACLMASK_ALL);
  remainingPerms = requiredPerms & BigInt.asUintN(64, ~relPerms);
  if (remainingPerms !== 0n) {
    let col: number = -1;
    // If we lack any permissions that exist only as relation permissions,
    // we can fail straight away.
    if (remainingPerms & 18446744073709551608n) {
      return false;
    }
    // Check to see if we have the needed privileges at column level.
    //
    // Note: failures just report a table-level error; it would be nicer
    // to report a column-level error if we have some but not all of the
    // column privileges.
    if (remainingPerms & 2n) {
      // When the query doesn't explicitly reference any columns (for
      // example, SELECT COUNT(*) FROM table), allow the query if we
      // have SELECT on any column of the rel, as per SQL spec.
      if (perminfo.selectedCols === null) {
        if (pg_attribute_aclcheck_all(relOid, userid, 2n, ACLMASK_ANY) !== ACLCHECK_OK) {
          return false;
        }
      }
      while ((col = bms_next_member(perminfo.selectedCols, col)) >= 0) {
        // bit #s are offset by FirstLowInvalidHeapAttributeNumber
        const attno: AttrNumber = toInt16(col + FirstLowInvalidHeapAttributeNumber);
        if (attno === InvalidAttrNumber) {
          // Whole-row reference, must have priv on all cols
          if (pg_attribute_aclcheck_all(relOid, userid, 2n, ACLMASK_ALL) !== ACLCHECK_OK) {
            return false;
          }
        } else {
          if (pg_attribute_aclcheck(relOid, attno, userid, 2n) !== ACLCHECK_OK) {
            return false;
          }
        }
      }
    }
    // Basically the same for the mod columns, for both INSERT and UPDATE
    // privilege as specified by remainingPerms.
    if ((remainingPerms & 1n) !== 0n && !ExecCheckPermissionsModified(relOid, userid, perminfo.insertedCols, 1n)) {
      return false;
    }
    if ((remainingPerms & 4n) !== 0n && !ExecCheckPermissionsModified(relOid, userid, perminfo.updatedCols, 4n)) {
      return false;
    }
  }
  return true;
}

/**
 * ExecCheckPermissionsModified
 *   Check INSERT or UPDATE access permissions for a single relation (these
 *   are processed uniformly).
 */
export function ExecCheckPermissionsModified(relOid: Oid, userid: Oid, modifiedCols: Bitmapset, requiredPerms: AclMode): boolean {
  let col: number = -1;
  // When the query doesn't explicitly update any columns, allow the query
  // if we have permission on any column of the rel.  This is to handle
  // SELECT FOR UPDATE as well as possible corner cases in UPDATE.
  if (modifiedCols === null) {
    if (pg_attribute_aclcheck_all(relOid, userid, requiredPerms, ACLMASK_ANY) !== ACLCHECK_OK) {
      return false;
    }
  }
  while ((col = bms_next_member(modifiedCols, col)) >= 0) {
    // bit #s are offset by FirstLowInvalidHeapAttributeNumber
    const attno: AttrNumber = toInt16(col + FirstLowInvalidHeapAttributeNumber);
    if (attno === InvalidAttrNumber) {
      // whole-row reference can't happen here
      throw elog(21, $c, 791, 'ExecCheckPermissionsModified')("whole-row update is not implemented");
    } else {
      if (pg_attribute_aclcheck(relOid, attno, userid, requiredPerms) !== ACLCHECK_OK) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Check that the query does not imply any writes to non-temp tables;
 * unless we're in parallel mode, in which case don't even allow writes
 * to temp tables.
 *
 * Note: in a Hot Standby this would need to reject writes to temp
 * tables just as we do in parallel mode; but an HS standby can't have created
 * any temp tables in the first place, so no need to check that.
 */
export function ExecCheckXactReadOnly(plannedstmt: PlannedStmt): void {
  let l: ListCell = null;
  // Fail if write permissions are requested in parallel mode for table
  // (temp or non-temp), otherwise fail for any non-temp table.
  for (let l__state = { l: plannedstmt.permInfos, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const perminfo: RTEPermissionInfo = l.ptr_value;
    if ((perminfo.requiredPerms & 18446744073709551613n) === 0n) {
      continue;
    }
    if (isTempNamespace(get_rel_namespace(perminfo.relid))) {
      continue;
    }
    PreventCommandIfReadOnly(CreateCommandName(plannedstmt as any as Node));
  }
  if (plannedstmt.commandType !== CMD_SELECT || plannedstmt.hasModifyingCTE) {
    PreventCommandIfParallelMode(CreateCommandName(plannedstmt as any as Node));
  }
}

/**
 *   InitPlan
 *
 *   Initializes the query plan: open files, allocate storage
 *   and start up the rule manager
 */
export function InitPlan(queryDesc: QueryDesc, eflags: number): void {
  const operation: CmdType = queryDesc.operation;
  const plannedstmt: PlannedStmt = queryDesc.plannedstmt;
  const plan: Plan = plannedstmt.planTree;
  const rangeTable: List = plannedstmt.rtable;
  const estate: EState = queryDesc.estate;
  let planstate: PlanState = null;
  let tupType: TupleDescData = null;
  let l: ListCell = null;
  let i: number = 0;
  // Do permissions checks
  ExecCheckPermissions(rangeTable, plannedstmt.permInfos, true);
  // initialize the node's execution state
  ExecInitRangeTable(estate, rangeTable, plannedstmt.permInfos, bms_copy(plannedstmt.unprunableRelids));
  estate.es_plannedstmt = plannedstmt;
  estate.es_part_prune_infos = plannedstmt.partPruneInfos;
  // Perform runtime "initial" pruning to identify which child subplans,
  // corresponding to the children of plan nodes that contain
  // PartitionPruneInfo such as Append, will not be executed. The results,
  // which are bitmapsets of indexes of the child subplans that will be
  // executed, are saved in es_part_prune_results.  These results correspond
  // to each PartitionPruneInfo entry, and the es_part_prune_results list is
  // parallel to es_part_prune_infos.
  ExecDoInitialPruning(estate);
  // Next, build the ExecRowMark array from the PlanRowMark(s), if any.
  if (plannedstmt.rowMarks) {
    estate.es_rowmarks = newArray(estate.es_range_table_size, null);
    for (let l__state = { l: plannedstmt.rowMarks, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const rc: PlanRowMark = l.ptr_value;
      const rte: RangeTblEntry = exec_rt_fetch(rc.rti, estate);
      let relid: Oid = 0;
      let relation: RelationData = null;
      let erm: ExecRowMark = null;
      // ignore "parent" rowmarks; they are irrelevant at runtime
      if (rc.isParent) {
        continue;
      }
      // Also ignore rowmarks belonging to child tables that have been
      // pruned in ExecDoInitialPruning().
      if (rte.rtekind === RTE_RELATION && !bms_is_member(rc.rti | 0, estate.es_unpruned_relids)) {
        continue;
      }
      // get relation's OID (will produce InvalidOid if subquery)
      relid = rte.relid;
      // open relation, if we need to access it for this mark type
      switch (rc.markType) {
        case ROW_MARK_EXCLUSIVE:
        case ROW_MARK_NOKEYEXCLUSIVE:
        case ROW_MARK_SHARE:
        case ROW_MARK_KEYSHARE:
        case ROW_MARK_REFERENCE:
          relation = ExecGetRangeTableRelation(estate, rc.rti, false);
          break;
        case ROW_MARK_COPY:
          // no physical table access is required
          relation = null;
          break;
        default:
          throw elog(21, $c, 929, 'InitPlan')("unrecognized markType: %d", rc.markType);
          relation = null; // keep compiler quiet
          break;
      }
      // Check that relation is a legal target for marking
      if (relation) {
        CheckValidRowMarkRel(relation, rc.markType);
      }
      erm = new ExecRowMark();
      erm.relation = relation;
      erm.relid = relid;
      erm.rti = rc.rti;
      erm.prti = rc.prti;
      erm.rowmarkId = rc.rowmarkId;
      erm.markType = rc.markType;
      erm.strength = rc.strength;
      erm.waitPolicy = rc.waitPolicy;
      erm.ermActive = false;
      ItemPointerSetInvalid(erm.curCtid);
      erm.ermExtra = null;
      estate.es_rowmarks[(erm.rti - 1) >>> 0] = erm;
    }
  }
  // Initialize the executor's tuple table to empty.
  estate.es_tupleTable = null;
  // signal that this EState is not used for EPQ
  estate.es_epq_active = null;
  // Initialize private state information for each SubPlan.  We must do this
  // before running ExecInitNode on the main query tree, since
  // ExecInitSubPlan expects to be able to find these entries.
  i = 1; // subplan indices count from 1
  for (let l__state = { l: plannedstmt.subplans, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const subplan: Plan = l.ptr_value;
    let subplanstate: PlanState = null;
    let sp_eflags: number = 0;
    // A subplan will never need to do BACKWARD scan nor MARK/RESTORE. If
    // it is a parameterless subplan (not initplan), we suggest that it be
    // prepared to handle REWIND efficiently; otherwise there is no need.
    sp_eflags = eflags & -29;
    if (bms_is_member(i, plannedstmt.rewindPlanIDs)) {
      sp_eflags |= EXEC_FLAG_REWIND;
    }
    subplanstate = ExecInitNode(subplan, estate, sp_eflags);
    estate.es_subplanstates = lappend(estate.es_subplanstates, subplanstate);
    i++;
  }
  // Initialize the private state information for all the nodes in the query
  // tree.  This opens files, allocates storage and leaves us ready to start
  // processing tuples.
  planstate = ExecInitNode(plan, estate, eflags);
  // Get the tuple descriptor describing the type of tuples to return.
  tupType = ExecGetResultType(planstate);
  // Initialize the junk filter if needed.  SELECT queries need a filter if
  // there are any junk attrs in the top-level tlist.
  if (operation === CMD_SELECT) {
    let junk_filter_needed: boolean = false;
    let tlist: ListCell = null;
    for (let tlist__state = { l: plan.targetlist, i: 0 } as ForEachState; tlist__state.l !== null && tlist__state.i < tlist__state.l.length ? (tlist = ListCell.at(tlist__state.l.elements, tlist__state.i), 1) : (tlist = null, 0); tlist__state.i++) {
      const tle: TargetEntry = tlist.ptr_value;
      if (tle.resjunk) {
        junk_filter_needed = true;
        break;
      }
    }
    if (junk_filter_needed) {
      let j: JunkFilter = null;
      let slot: TupleTableSlot = null;
      slot = ExecInitExtraTupleSlot(estate, null, TTSOpsVirtual);
      j = ExecInitJunkFilter(planstate.plan.targetlist, slot);
      estate.es_junkFilter = j;
      // Want to return the cleaned tuple type
      tupType = j.jf_cleanTupType;
    }
  }
  queryDesc.tupDesc = tupType;
  queryDesc.planstate = planstate;
}

/**
 * Check that a proposed result relation is a legal target for the operation
 *
 * Generally the parser and/or planner should have noticed any such mistake
 * already, but let's make sure.
 *
 * For INSERT ON CONFLICT, the result relation is required to support the
 * onConflictAction, regardless of whether a conflict actually occurs.
 *
 * For MERGE, mergeActions is the list of actions that may be performed.  The
 * result relation is required to support every action, regardless of whether
 * or not they are all executed.
 *
 * Note: when changing this function, you probably also need to look at
 * CheckValidRowMarkRel.
 */
export function CheckValidResultRel(resultRelInfo: ResultRelInfo, operation: CmdType, onConflictAction: OnConflictAction, mergeActions: List): void {
  const resultRel: RelationData = resultRelInfo.ri_RelationDesc;
  let fdwroutine: FdwRoutine = null;
  // Expect a fully-formed ResultRelInfo from InitResultRelInfo().
  switch (resultRel.rd_rel.relkind) {
    case RELKIND_RELATION:
    case RELKIND_PARTITIONED_TABLE:
      // For MERGE, check that the target relation supports each action.
      // For other operations, just check the operation itself.
      if (operation === CMD_MERGE) {
        {
          let action: MergeAction = null;
          let action__outerloop: MergeAction = intPtr(1);
          for (; action__outerloop; action__outerloop = null) {
            for (let action__state = { l: mergeActions, i: 0 } as ForEachState; action__state.l !== null && action__state.i < action__state.l.length && (action = ListCell.at(action__state.l.elements, action__state.i).ptr_value, true); action__state.i++) {
              CheckCmdReplicaIdentity(resultRel, action.commandType);
            }
          }
        }
      } else {
        CheckCmdReplicaIdentity(resultRel, operation);
      }
      // For INSERT ON CONFLICT DO UPDATE, additionally check that the
      // target relation supports UPDATE.
      if (onConflictAction === ONCONFLICT_UPDATE) {
        CheckCmdReplicaIdentity(resultRel, CMD_UPDATE);
      }
      break;
    case RELKIND_SEQUENCE:
      throw ereport(21, $c, 1098, 'CheckValidResultRel')(errcode(151027844), errmsg("cannot change sequence \"%s\"", resultRel.rd_rel.relname.data));
      break;
    case RELKIND_TOASTVALUE:
      throw ereport(21, $c, 1104, 'CheckValidResultRel')(errcode(151027844), errmsg("cannot change TOAST relation \"%s\"", resultRel.rd_rel.relname.data));
      break;
    case RELKIND_VIEW:
      // Okay only if there's a suitable INSTEAD OF trigger.  Otherwise,
      // complain, but omit errdetail because we haven't got the
      // information handy (and given that it really shouldn't happen,
      // it's not worth great exertion to get).
      if (!view_has_instead_trigger(resultRel, operation, mergeActions)) {
        error_view_not_updatable(resultRel, operation, mergeActions, null);
      }
      break;
    case RELKIND_MATVIEW:
      if (!MatViewIncrementalMaintenanceIsEnabled()) {
        throw ereport(21, $c, 1123, 'CheckValidResultRel')(errcode(151027844), errmsg("cannot change materialized view \"%s\"", resultRel.rd_rel.relname.data));
      }
      break;
    case RELKIND_FOREIGN_TABLE:
      // Okay only if the FDW supports it
      fdwroutine = resultRelInfo.ri_FdwRoutine;
      switch (operation) {
        case CMD_INSERT:
          if (fdwroutine.ExecForeignInsert === null) {
            throw ereport(21, $c, 1135, 'CheckValidResultRel')(errcode(1088), errmsg("cannot insert into foreign table \"%s\"", resultRel.rd_rel.relname.data));
          }
          if (fdwroutine.IsForeignRelUpdatable !== null && (fdwroutine.IsForeignRelUpdatable(resultRel) & 1 << CMD_INSERT) === 0) {
            throw ereport(21, $c, 1141, 'CheckValidResultRel')(errcode(325), errmsg("foreign table \"%s\" does not allow inserts", resultRel.rd_rel.relname.data));
          }
          break;
        case CMD_UPDATE:
          if (fdwroutine.ExecForeignUpdate === null) {
            throw ereport(21, $c, 1148, 'CheckValidResultRel')(errcode(1088), errmsg("cannot update foreign table \"%s\"", resultRel.rd_rel.relname.data));
          }
          if (fdwroutine.IsForeignRelUpdatable !== null && (fdwroutine.IsForeignRelUpdatable(resultRel) & 1 << CMD_UPDATE) === 0) {
            throw ereport(21, $c, 1154, 'CheckValidResultRel')(errcode(325), errmsg("foreign table \"%s\" does not allow updates", resultRel.rd_rel.relname.data));
          }
          break;
        case CMD_DELETE:
          if (fdwroutine.ExecForeignDelete === null) {
            throw ereport(21, $c, 1161, 'CheckValidResultRel')(errcode(1088), errmsg("cannot delete from foreign table \"%s\"", resultRel.rd_rel.relname.data));
          }
          if (fdwroutine.IsForeignRelUpdatable !== null && (fdwroutine.IsForeignRelUpdatable(resultRel) & 1 << CMD_DELETE) === 0) {
            throw ereport(21, $c, 1167, 'CheckValidResultRel')(errcode(325), errmsg("foreign table \"%s\" does not allow deletes", resultRel.rd_rel.relname.data));
          }
          break;
        default:
          throw elog(21, $c, 1173, 'CheckValidResultRel')("unrecognized CmdType: %d", operation | 0);
          break;
      }
      break;
    default:
      throw ereport(21, $c, 1178, 'CheckValidResultRel')(errcode(151027844), errmsg("cannot change relation \"%s\"", resultRel.rd_rel.relname.data));
      break;
  }
}

/**
 * Check that a proposed rowmark target relation is a legal target
 *
 * In most cases parser and/or planner should have noticed this already, but
 * they don't cover all cases.
 */
export function CheckValidRowMarkRel(rel: RelationData, markType: RowMarkType): void {
  let fdwroutine: FdwRoutine = null;
  switch (rel.rd_rel.relkind) {
    case RELKIND_RELATION:
    case RELKIND_PARTITIONED_TABLE:
      // OK
      break;
    case RELKIND_SEQUENCE:
      // Must disallow this because we don't vacuum sequences
      throw ereport(21, $c, 1205, 'CheckValidRowMarkRel')(errcode(151027844), errmsg("cannot lock rows in sequence \"%s\"", rel.rd_rel.relname.data));
      break;
    case RELKIND_TOASTVALUE:
      // We could allow this, but there seems no good reason to
      throw ereport(21, $c, 1212, 'CheckValidRowMarkRel')(errcode(151027844), errmsg("cannot lock rows in TOAST relation \"%s\"", rel.rd_rel.relname.data));
      break;
    case RELKIND_VIEW:
      // Should not get here; planner should have expanded the view
      throw ereport(21, $c, 1219, 'CheckValidRowMarkRel')(errcode(151027844), errmsg("cannot lock rows in view \"%s\"", rel.rd_rel.relname.data));
      break;
    case RELKIND_MATVIEW:
      // Allow referencing a matview, but not actual locking clauses
      if (markType !== ROW_MARK_REFERENCE) {
        throw ereport(21, $c, 1227, 'CheckValidRowMarkRel')(errcode(151027844), errmsg("cannot lock rows in materialized view \"%s\"", rel.rd_rel.relname.data));
      }
      break;
    case RELKIND_FOREIGN_TABLE:
      // Okay only if the FDW supports it
      fdwroutine = GetFdwRoutineForRelation(rel, false);
      if (fdwroutine.RefetchForeignRow === null) {
        throw ereport(21, $c, 1236, 'CheckValidRowMarkRel')(errcode(1088), errmsg("cannot lock rows in foreign table \"%s\"", rel.rd_rel.relname.data));
      }
      break;
    default:
      throw ereport(21, $c, 1242, 'CheckValidRowMarkRel')(errcode(151027844), errmsg("cannot lock rows in relation \"%s\"", rel.rd_rel.relname.data));
      break;
  }
}

/**
 * Initialize ResultRelInfo data for one result relation
 *
 * Caution: before Postgres 9.1, this function included the relkind checking
 * that's now in CheckValidResultRel, and it also did ExecOpenIndices if
 * appropriate.  Be sure callers cover those needs.
 */
export function InitResultRelInfo(resultRelInfo: ResultRelInfo, resultRelationDesc: RelationData, resultRelationIndex: Index, partition_root_rri: ResultRelInfo, instrument_options: number): void {
  resultRelInfo.$zero();
  resultRelInfo.type = T_ResultRelInfo;
  resultRelInfo.ri_RangeTableIndex = resultRelationIndex;
  resultRelInfo.ri_RelationDesc = resultRelationDesc;
  resultRelInfo.ri_NumIndices = 0;
  resultRelInfo.ri_IndexRelationDescs = null;
  resultRelInfo.ri_IndexRelationInfo = null;
  resultRelInfo.ri_needLockTagTuple = IsInplaceUpdateRelation(resultRelationDesc);
  // make a copy so as not to depend on relcache info not changing...
  resultRelInfo.ri_TrigDesc = CopyTriggerDesc(resultRelationDesc.trigdesc);
  if (resultRelInfo.ri_TrigDesc) {
    const n: number = resultRelInfo.ri_TrigDesc.numtriggers;
    resultRelInfo.ri_TrigFunctions = allocObjs(FmgrInfo, n);
    resultRelInfo.ri_TrigWhenExprs = newArray(n, null);
    if (instrument_options) {
      resultRelInfo.ri_TrigInstrument = InstrAllocTrigger(n, instrument_options);
    }
  } else {
    resultRelInfo.ri_TrigFunctions = null;
    resultRelInfo.ri_TrigWhenExprs = null;
    resultRelInfo.ri_TrigInstrument = null;
  }
  if (resultRelationDesc.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
    resultRelInfo.ri_FdwRoutine = GetFdwRoutineForRelation(resultRelationDesc, true);
  } else {
    resultRelInfo.ri_FdwRoutine = null;
  }
  // The following fields are set later if needed
  resultRelInfo.ri_RowIdAttNo = 0;
  resultRelInfo.ri_extraUpdatedCols = null;
  resultRelInfo.ri_projectNew = null;
  resultRelInfo.ri_newTupleSlot = null;
  resultRelInfo.ri_oldTupleSlot = null;
  resultRelInfo.ri_projectNewInfoValid = false;
  resultRelInfo.ri_FdwState = null;
  resultRelInfo.ri_usesFdwDirectModify = false;
  resultRelInfo.ri_CheckConstraintExprs = null;
  resultRelInfo.ri_GenVirtualNotNullConstraintExprs = null;
  resultRelInfo.ri_GeneratedExprsI = null;
  resultRelInfo.ri_GeneratedExprsU = null;
  resultRelInfo.ri_projectReturning = null;
  resultRelInfo.ri_onConflictArbiterIndexes = null;
  resultRelInfo.ri_onConflict = null;
  resultRelInfo.ri_ReturningSlot = null;
  resultRelInfo.ri_TrigOldSlot = null;
  resultRelInfo.ri_TrigNewSlot = null;
  resultRelInfo.ri_AllNullSlot = null;
  resultRelInfo.ri_MergeActions[MERGE_WHEN_MATCHED] = null;
  resultRelInfo.ri_MergeActions[MERGE_WHEN_NOT_MATCHED_BY_SOURCE] = null;
  resultRelInfo.ri_MergeActions[MERGE_WHEN_NOT_MATCHED_BY_TARGET] = null;
  resultRelInfo.ri_MergeJoinCondition = null;
  // Only ExecInitPartitionInfo() and ExecInitPartitionDispatchInfo() pass
  // non-NULL partition_root_rri.  For child relations that are part of the
  // initial query rather than being dynamically added by tuple routing,
  // this field is filled in ExecInitModifyTable().
  resultRelInfo.ri_RootResultRelInfo = partition_root_rri;
  // Set by ExecGetRootToChildMap
  resultRelInfo.ri_RootToChildMap = null;
  resultRelInfo.ri_RootToChildMapValid = false;
  // Set by ExecInitRoutingInfo
  resultRelInfo.ri_PartitionTupleSlot = null;
  resultRelInfo.ri_ChildToRootMap = null;
  resultRelInfo.ri_ChildToRootMapValid = false;
  resultRelInfo.ri_CopyMultiInsertBuffer = null;
}

/**
 * ExecGetTriggerResultRel
 *   Get a ResultRelInfo for a trigger target relation.
 *
 * Most of the time, triggers are fired on one of the result relations of the
 * query, and so we can just return a suitable one we already made and stored
 * in the es_opened_result_relations or es_tuple_routing_result_relations
 * Lists.
 *
 * However, it is sometimes necessary to fire triggers on other relations;
 * this happens mainly when an RI update trigger queues additional triggers
 * on other relations, which will be processed in the context of the outer
 * query.  For efficiency's sake, we want to have a ResultRelInfo for those
 * triggers too; that can avoid repeated re-opening of the relation.  (It
 * also provides a way for EXPLAIN ANALYZE to report the runtimes of such
 * triggers.)  So we make additional ResultRelInfo's as needed, and save them
 * in es_trig_target_relations.
 */
export function ExecGetTriggerResultRel(estate: EState, relid: Oid, rootRelInfo: ResultRelInfo): ResultRelInfo {
  let rInfo: ResultRelInfo = null;
  let l: ListCell = null;
  let rel: RelationData = null;
  let oldcontext: MemoryContextData = null;
  // Before creating a new ResultRelInfo, check if we've already made and
  // cached one for this relation.  We must ensure that the given
  // 'rootRelInfo' matches the one stored in the cached ResultRelInfo as
  // trigger handling for partitions can result in mixed requirements for
  // what ri_RootResultRelInfo is set to.
  // Search through the query result relations
  for (let l__state = { l: estate.es_opened_result_relations, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    rInfo = l.ptr_value;
    if (rInfo.ri_RelationDesc.rd_id === relid && rInfo.ri_RootResultRelInfo === rootRelInfo) {
      return rInfo;
    }
  }
  // Search through the result relations that were created during tuple
  // routing, if any.
  for (let l__state = { l: estate.es_tuple_routing_result_relations, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    rInfo = l.ptr_value;
    if (rInfo.ri_RelationDesc.rd_id === relid && rInfo.ri_RootResultRelInfo === rootRelInfo) {
      return rInfo;
    }
  }
  // Nope, but maybe we already made an extra ResultRelInfo for it
  for (let l__state = { l: estate.es_trig_target_relations, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    rInfo = l.ptr_value;
    if (rInfo.ri_RelationDesc.rd_id === relid && rInfo.ri_RootResultRelInfo === rootRelInfo) {
      return rInfo;
    }
  }
  // Nope, so we need a new one
  // Open the target relation's relcache entry.  We assume that an
  // appropriate lock is still held by the backend from whenever the trigger
  // event got queued, so we need take no new lock here.  Also, we need not
  // recheck the relkind, so no need for CheckValidResultRel.
  rel = table_open(relid, NoLock);
  // Make the new entry in the right context.
  oldcontext = MemoryContextSwitchTo(estate.es_query_cxt);
  rInfo = makeNode(ResultRelInfo, T_ResultRelInfo);
  InitResultRelInfo(rInfo, rel, 0, rootRelInfo, estate.es_instrument);
  // dummy rangetable index
  estate.es_trig_target_relations = lappend(estate.es_trig_target_relations, rInfo);
  MemoryContextSwitchTo(oldcontext);
  // Currently, we don't need any index information in ResultRelInfos used
  // only for triggers, so no need to call ExecOpenIndices.
  return rInfo;
}

/**
 * Return the ancestor relations of a given leaf partition result relation
 * up to and including the query's root target relation.
 *
 * These work much like the ones opened by ExecGetTriggerResultRel, except
 * that we need to keep them in a separate list.
 *
 * These are closed by ExecCloseResultRelations.
 */
export function ExecGetAncestorResultRels(estate: EState, resultRelInfo: ResultRelInfo): List {
  const rootRelInfo: ResultRelInfo = resultRelInfo.ri_RootResultRelInfo;
  const partRel: RelationData = resultRelInfo.ri_RelationDesc;
  let rootRelOid: Oid = 0;
  if (!partRel.rd_rel.relispartition) {
    throw elog(21, $c, 1452, 'ExecGetAncestorResultRels')("cannot find ancestors of a non-partition result relation");
  }
  rootRelOid = rootRelInfo.ri_RelationDesc.rd_id;
  if (resultRelInfo.ri_ancestorResultRels === null) {
    let lc: ListCell = null;
    const oids: List = get_partition_ancestors(partRel.rd_id);
    let ancResultRels: List = null;
    for (let lc__state = { l: oids, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const ancOid: Oid = lc.oid_value;
      let ancRel: RelationData = null;
      let rInfo: ResultRelInfo = null;
      // Ignore the root ancestor here, and use ri_RootResultRelInfo
      // (below) for it instead.  Also, we stop climbing up the
      // hierarchy when we find the table that was mentioned in the
      // query.
      if (ancOid === rootRelOid) {
        break;
      }
      // All ancestors up to the root target relation must have been
      // locked by the planner or AcquireExecutorLocks().
      ancRel = table_open(ancOid, NoLock);
      rInfo = makeNode(ResultRelInfo, T_ResultRelInfo);
      // dummy rangetable index
      InitResultRelInfo(rInfo, ancRel, 0, null, estate.es_instrument);
      ancResultRels = lappend(ancResultRels, rInfo);
    }
    ancResultRels = lappend(ancResultRels, rootRelInfo);
    resultRelInfo.ri_ancestorResultRels = ancResultRels;
  }
  // We must have found some ancestor
  return resultRelInfo.ri_ancestorResultRels;
}

/**
 *   ExecPostprocessPlan
 *
 *   Give plan nodes a final chance to execute before shutdown
 */
export function ExecPostprocessPlan(estate: EState): void {
  let lc: ListCell = null;
  // Make sure nodes run forward.
  estate.es_direction = ForwardScanDirection;
  // Run any secondary ModifyTable nodes to completion, in case the main
  // query did not fetch all rows from them.  (We do this to ensure that
  // such nodes have predictable results.)
  for (let lc__state = { l: estate.es_auxmodifytables, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ps: PlanState = lc.ptr_value;
    for (;;) {
      let slot: TupleTableSlot = null;
      // Reset the per-output-tuple exprcontext each time
      if (estate.es_per_tuple_exprcontext) {
        MemoryContextReset(estate.es_per_tuple_exprcontext.ecxt_per_tuple_memory);
      }
      slot = ExecProcNode(ps);
      if (slot === null || (slot.tts_flags & 2) !== 0) {
        break;
      }
    }
  }
}

/**
 *   ExecEndPlan
 *
 *   Cleans up the query plan -- closes files and frees up storage
 *
 * NOTE: we are no longer very worried about freeing storage per se
 * in this code; FreeExecutorState should be guaranteed to release all
 * memory that needs to be released.  What we are worried about doing
 * is closing relations and dropping buffer pins.  Thus, for example,
 * tuple tables must be cleared or dropped to ensure pins are released.
 */
export function ExecEndPlan(planstate: PlanState, estate: EState): void {
  let l: ListCell = null;
  // shut down the node-type-specific query processing
  ExecEndNode(planstate);
  // for subplans too
  for (let l__state = { l: estate.es_subplanstates, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const subplanstate: PlanState = l.ptr_value;
    ExecEndNode(subplanstate);
  }
  // destroy the executor's tuple table.  Actually we only care about
  // releasing buffer pins and tupdesc refcounts; there's no need to pfree
  // the TupleTableSlots, since the containing memory context is about to go
  // away anyway.
  ExecResetTupleTable(estate.es_tupleTable, false);
  // Close any Relations that have been opened for range table entries or
  // result relations.
  ExecCloseResultRelations(estate);
  ExecCloseRangeTableRelations(estate);
}

/** Close any relations that have been opened for ResultRelInfos. */
export function ExecCloseResultRelations(estate: EState): void {
  let l: ListCell = null;
  // close indexes of result relation(s) if any.  (Rels themselves are
  // closed in ExecCloseRangeTableRelations())
  //
  // In addition, close the stub RTs that may be in each resultrel's
  // ri_ancestorResultRels.
  for (let l__state = { l: estate.es_opened_result_relations, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const resultRelInfo: ResultRelInfo = l.ptr_value;
    let lc: ListCell = null;
    ExecCloseIndices(resultRelInfo);
    for (let lc__state = { l: resultRelInfo.ri_ancestorResultRels, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const rInfo: ResultRelInfo = lc.ptr_value;
      // Ancestors with RTI > 0 (should only be the root ancestor) are
      // closed by ExecCloseRangeTableRelations.
      if (rInfo.ri_RangeTableIndex > 0) {
        continue;
      }
      table_close(rInfo.ri_RelationDesc, NoLock);
    }
  }
  // Now close any relations that we opened for trigger target
  // ResultRelInfos.
  ExecCloseTrigTargetRelations(estate);
}

/**
 * Close any relations that have been opened for ResultRelInfos opened
 * specifically for trigger target relations.
 */
export function ExecCloseTrigTargetRelations(estate: EState): void {
  let l: ListCell = null;
  // Close any relations that have been opened by ExecGetTriggerResultRel().
  for (let l__state = { l: estate.es_trig_target_relations, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const resultRelInfo: ResultRelInfo = l.ptr_value;
    // Assert this is a "dummy" ResultRelInfo, see above.  Otherwise we
    // might be issuing a duplicate close against a Relation opened by
    // ExecGetRangeTableRelation.
    // Since ExecGetTriggerResultRel doesn't call ExecOpenIndices for
    // these rels, we needn't call ExecCloseIndices either.
    table_close(resultRelInfo.ri_RelationDesc, NoLock);
  }
}

/**
 * Close all relations opened by ExecGetRangeTableRelation().
 *
 * We do not release any locks we might hold on those rels.
 */
export function ExecCloseRangeTableRelations(estate: EState): void {
  let i: number = 0;
  for (i = 0; i >>> 0 < estate.es_range_table_size; i++) {
    if (estate.es_relations[i]) {
      table_close(estate.es_relations[i], NoLock);
    }
  }
}

/**
 *   ExecutePlan
 *
 *   Processes the query plan until we have retrieved 'numberTuples' tuples,
 *   moving in the specified direction.
 *
 *   Runs to completion if numberTuples is 0
 */
export function ExecutePlan(queryDesc: QueryDesc, operation: CmdType, sendTuples: boolean, numberTuples: bigint, direction: ScanDirection, dest: DestReceiver): void {
  const estate: EState = queryDesc.estate;
  const planstate: PlanState = queryDesc.planstate;
  let use_parallel_mode: boolean = false;
  let slot: TupleTableSlot = null;
  let current_tuple_count: bigint = 0n;
  // initialize local variables
  current_tuple_count = 0n;
  // Set the direction.
  estate.es_direction = direction;
  // Set up parallel mode if appropriate.
  //
  // Parallel mode only supports complete execution of a plan.  If we've
  // already partially executed it, or if the caller asks us to exit early,
  // we must force the plan to run without parallelism.
  if (queryDesc.already_executed || numberTuples !== 0n) {
    use_parallel_mode = false;
  } else {
    use_parallel_mode = queryDesc.plannedstmt.parallelModeNeeded;
  }
  queryDesc.already_executed = true;
  estate.es_use_parallel_mode = use_parallel_mode;
  if (use_parallel_mode) {
    EnterParallelMode();
  }
  // Loop until we've processed the proper number of tuples from the plan.
  for (;;) {
    // Reset the per-output-tuple exprcontext
    if (estate.es_per_tuple_exprcontext) {
      MemoryContextReset(estate.es_per_tuple_exprcontext.ecxt_per_tuple_memory);
    }
    // Execute the plan and obtain a tuple
    slot = ExecProcNode(planstate);
    // if the tuple is null, then we assume there is nothing more to
    // process so we just end the loop...
    if (slot === null || (slot.tts_flags & 2) !== 0) {
      break;
    }
    // If we have a junk filter, then project a new tuple with the junk
    // removed.
    //
    // Store this new "clean" tuple in the junkfilter's resultSlot.
    // (Formerly, we stored it back over the "dirty" tuple, which is WRONG
    // because that tuple slot has the wrong descriptor.)
    if (estate.es_junkFilter !== null) {
      slot = ExecFilterJunk(estate.es_junkFilter, slot);
    }
    // If we are supposed to send the tuple somewhere, do so. (In
    // practice, this is probably always the case at this point.)
    if (sendTuples) {
      // If we are not able to send the tuple, we assume the destination
      // has closed and no more tuples can be sent. If that's the case,
      // end the loop.
      if (!dest.receiveSlot(slot, dest)) {
        break;
      }
    }
    // Count tuples processed, if this is a SELECT.  (For other operation
    // types, the ModifyTable plan node must count the appropriate
    // events.)
    if (operation === CMD_SELECT) {
      estate.es_processed++;
    }
    // check our tuple count.. if we've processed the proper number then
    // quit, else loop again and process more tuples.  Zero numberTuples
    // means no limit.
    current_tuple_count++;
    if (numberTuples !== 0n && numberTuples === current_tuple_count) {
      break;
    }
  }
  // If we know we won't need to back up, we can release resources at this
  // point.
  if ((estate.es_top_eflags & EXEC_FLAG_BACKWARD) === 0) {
    ExecShutdownNode(planstate);
  }
  if (use_parallel_mode) {
    ExitParallelMode();
  }
}

/**
 * ExecRelCheck --- check that tuple meets check constraints for result relation
 *
 * Returns NULL if OK, else name of failed check constraint
 */
export function ExecRelCheck(resultRelInfo: ResultRelInfo, slot: TupleTableSlot, estate: EState): Ptr {
  const rel: RelationData = resultRelInfo.ri_RelationDesc;
  const ncheck: number = rel.rd_att.constr.num_check;
  const check: ConstrCheck = rel.rd_att.constr.check;
  let econtext: ExprContext = null;
  let oldContext: MemoryContextData = null;
  // CheckNNConstraintFetch let this pass with only a warning, but now we
  // should fail rather than possibly failing to enforce an important
  // constraint.
  if (ncheck !== rel.rd_rel.relchecks) {
    throw elog(21, $c, 1824, 'ExecRelCheck')("%d pg_constraint record(s) missing for relation \"%s\"", rel.rd_rel.relchecks - ncheck, rel.rd_rel.relname.data);
  }
  // If first time through for this result relation, build expression
  // nodetrees for rel's constraint expressions.  Keep them in the per-query
  // memory context so they'll survive throughout the query.
  if (resultRelInfo.ri_CheckConstraintExprs === null) {
    oldContext = MemoryContextSwitchTo(estate.es_query_cxt);
    resultRelInfo.ri_CheckConstraintExprs = newArray(ncheck, null);
    for (let i: number = 0; i < ncheck; i++) {
      let checkconstr: Expr = null;
      // Skip not enforced constraint
      if (!ConstrCheck.at(check, i).ccenforced) {
        continue;
      }
      checkconstr = stringToNode(ConstrCheck.at(check, i).ccbin);
      checkconstr = expand_generated_columns_in_expr(checkconstr as any as Node, rel, 1) as any as Expr;
      resultRelInfo.ri_CheckConstraintExprs[i] = ExecPrepareExpr(checkconstr, estate);
    }
    MemoryContextSwitchTo(oldContext);
  }
  // We will use the EState's per-tuple context for evaluating constraint
  // expressions (creating it if it's not already there).
  econtext = estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate);
  // Arrange for econtext's scan tuple to be the tuple under test
  econtext.ecxt_scantuple = slot;
  // And evaluate the constraints
  for (let i: number = 0; i < ncheck; i++) {
    const checkconstr: ExprState = resultRelInfo.ri_CheckConstraintExprs[i];
    // NOTE: SQL specifies that a NULL result from a constraint expression
    // is not to be treated as a failure.  Therefore, use ExecCheck not
    // ExecQual.
    if (checkconstr !== null && !ExecCheck(checkconstr, econtext)) {
      return ConstrCheck.at(check, i).ccname;
    }
  }
  // NULL result means no error
  return null;
}

/**
 * ExecPartitionCheck --- check that tuple meets the partition constraint.
 *
 * Returns true if it meets the partition constraint.  If the constraint
 * fails and we're asked to emit an error, do so and don't return; otherwise
 * return false.
 */
export function ExecPartitionCheck(resultRelInfo: ResultRelInfo, slot: TupleTableSlot, estate: EState, emitError: boolean): boolean {
  let econtext: ExprContext = null;
  let success: boolean = false;
  // If first time through, build expression state tree for the partition
  // check expression.  (In the corner case where the partition check
  // expression is empty, ie there's a default partition and nothing else,
  // we'll be fooled into executing this code each time through.  But it's
  // pretty darn cheap in that case, so we don't worry about it.)
  if (resultRelInfo.ri_PartitionCheckExpr === null) {
    // Ensure that the qual tree and prepared expression are in the
    // query-lifespan context.
    const oldcxt: MemoryContextData = MemoryContextSwitchTo(estate.es_query_cxt);
    const qual: List = RelationGetPartitionQual(resultRelInfo.ri_RelationDesc);
    resultRelInfo.ri_PartitionCheckExpr = ExecPrepareCheck(qual, estate);
    MemoryContextSwitchTo(oldcxt);
  }
  // We will use the EState's per-tuple context for evaluating constraint
  // expressions (creating it if it's not already there).
  econtext = estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate);
  // Arrange for econtext's scan tuple to be the tuple under test
  econtext.ecxt_scantuple = slot;
  // As in case of the cataloged constraints, we treat a NULL result as
  // success here, not a failure.
  success = ExecCheck(resultRelInfo.ri_PartitionCheckExpr, econtext);
  // if asked to emit error, don't actually return on failure
  if (!success && emitError) {
    ExecPartitionCheckEmitError(resultRelInfo, slot, estate);
  }
  return success;
}

/**
 * ExecPartitionCheckEmitError - Form and emit an error message after a failed
 * partition constraint check.
 */
export function ExecPartitionCheckEmitError(resultRelInfo: ResultRelInfo, slot: TupleTableSlot, estate: EState): void {
  let root_relid: Oid = 0;
  let tupdesc: TupleDescData = null;
  let val_desc: Ptr = null;
  let modifiedCols: Bitmapset = null;
  // If the tuple has been routed, it's been converted to the partition's
  // rowtype, which might differ from the root table's.  We must convert it
  // back to the root table's rowtype so that val_desc in the error message
  // matches the input tuple.
  if (resultRelInfo.ri_RootResultRelInfo) {
    const rootrel: ResultRelInfo = resultRelInfo.ri_RootResultRelInfo;
    let old_tupdesc: TupleDescData = null;
    let map: AttrMap = null;
    root_relid = rootrel.ri_RelationDesc.rd_id;
    tupdesc = rootrel.ri_RelationDesc.rd_att;
    old_tupdesc = resultRelInfo.ri_RelationDesc.rd_att;
    // a reverse map
    map = build_attrmap_by_name_if_req(old_tupdesc, tupdesc, false);
    // Partition-specific slot's tupdesc can't be changed, so allocate a
    // new one.
    if (map !== null) {
      slot = execute_attr_map_slot(map, slot, MakeTupleTableSlot(tupdesc, TTSOpsVirtual, 0));
    }
    modifiedCols = bms_union(ExecGetInsertedCols(rootrel, estate), ExecGetUpdatedCols(rootrel, estate));
  } else {
    root_relid = resultRelInfo.ri_RelationDesc.rd_id;
    tupdesc = resultRelInfo.ri_RelationDesc.rd_att;
    modifiedCols = bms_union(ExecGetInsertedCols(resultRelInfo, estate), ExecGetUpdatedCols(resultRelInfo, estate));
  }
  val_desc = ExecBuildSlotValueDescription(root_relid, slot, tupdesc, modifiedCols, 64);
  throw ereport(21, $c, 1991, 'ExecPartitionCheckEmitError')(errcode(67391682), errmsg("new row for relation \"%s\" violates partition constraint", resultRelInfo.ri_RelationDesc.rd_rel.relname.data), val_desc ? errdetail("Failing row contains %s.", val_desc) : 0, errtable(resultRelInfo.ri_RelationDesc));
}

/**
 * ExecConstraints - check constraints of the tuple in 'slot'
 *
 * This checks the traditional NOT NULL and check constraints.
 *
 * The partition constraint is *NOT* checked.
 *
 * Note: 'slot' contains the tuple to check the constraints of, which may
 * have been converted from the original input tuple after tuple routing.
 * 'resultRelInfo' is the final result relation, after tuple routing.
 */
export function ExecConstraints(resultRelInfo: ResultRelInfo, slot: TupleTableSlot, estate: EState): void {
  let rel: RelationData = resultRelInfo.ri_RelationDesc;
  let tupdesc: TupleDescData = rel.rd_att;
  const constr: TupleConstr = tupdesc.constr;
  let modifiedCols: Bitmapset = null;
  let notnull_virtual_attrs: List = null; // we should not be called otherwise
  // Verify not-null constraints.
  //
  // Not-null constraints on virtual generated columns are collected and
  // checked separately below.
  if (constr.has_not_null) {
    for (let attnum: AttrNumber = 1; attnum <= tupdesc.natts; attnum++) {
      const att: FormData_pg_attribute = TupleDescAttr(tupdesc, attnum - 1);
      if (att.attnotnull && att.attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
        notnull_virtual_attrs = lappend_int(notnull_virtual_attrs, attnum);
      } else if (att.attnotnull && slot_attisnull(slot, attnum)) {
        ReportNotNullViolationError(resultRelInfo, slot, estate, attnum);
      }
    }
  }
  // Verify not-null constraints on virtual generated column, if any.
  if (notnull_virtual_attrs) {
    let attnum: AttrNumber = 0;
    attnum = ExecRelGenVirtualNotNull(resultRelInfo, slot, estate, notnull_virtual_attrs);
    if (attnum !== InvalidAttrNumber) {
      ReportNotNullViolationError(resultRelInfo, slot, estate, attnum);
    }
  }
  // Verify check constraints.
  if (rel.rd_rel.relchecks > 0) {
    let failed: Ptr = null;
    if ((failed = ExecRelCheck(resultRelInfo, slot, estate)) !== null) {
      let val_desc: Ptr = null;
      const orig_rel: RelationData = rel;
      // If the tuple has been routed, it's been converted to the
      // partition's rowtype, which might differ from the root table's.
      // We must convert it back to the root table's rowtype so that
      // val_desc shown error message matches the input tuple.
      if (resultRelInfo.ri_RootResultRelInfo) {
        const rootrel: ResultRelInfo = resultRelInfo.ri_RootResultRelInfo;
        const old_tupdesc: TupleDescData = rel.rd_att;
        let map: AttrMap = null;
        tupdesc = rootrel.ri_RelationDesc.rd_att;
        // a reverse map
        map = build_attrmap_by_name_if_req(old_tupdesc, tupdesc, false);
        // Partition-specific slot's tupdesc can't be changed, so
        // allocate a new one.
        if (map !== null) {
          slot = execute_attr_map_slot(map, slot, MakeTupleTableSlot(tupdesc, TTSOpsVirtual, 0));
        }
        modifiedCols = bms_union(ExecGetInsertedCols(rootrel, estate), ExecGetUpdatedCols(rootrel, estate));
        rel = rootrel.ri_RelationDesc;
      } else {
        modifiedCols = bms_union(ExecGetInsertedCols(resultRelInfo, estate), ExecGetUpdatedCols(resultRelInfo, estate));
      }
      val_desc = ExecBuildSlotValueDescription(rel.rd_id, slot, tupdesc, modifiedCols, 64);
      throw ereport(21, $c, 2103, 'ExecConstraints')(errcode(67391682), errmsg("new row for relation \"%s\" violates check constraint \"%s\"", orig_rel.rd_rel.relname.data, failed), val_desc ? errdetail("Failing row contains %s.", val_desc) : 0, errtableconstraint(orig_rel, failed));
    }
  }
}

/**
 * Verify not-null constraints on virtual generated columns of the given
 * tuple slot.
 *
 * Return value of InvalidAttrNumber means all not-null constraints on virtual
 * generated columns are satisfied.  A return value > 0 means a not-null
 * violation happened for that attribute.
 *
 * notnull_virtual_attrs is the list of the attnums of virtual generated column with
 * not-null constraints.
 */
export function ExecRelGenVirtualNotNull(resultRelInfo: ResultRelInfo, slot: TupleTableSlot, estate: EState, notnull_virtual_attrs: List): AttrNumber {
  const rel: RelationData = resultRelInfo.ri_RelationDesc;
  let econtext: ExprContext = null;
  let oldContext: MemoryContextData = null;
  // We implement this by building a NullTest node for each virtual
  // generated column, which we cache in resultRelInfo, and running those
  // through ExecCheck().
  if (resultRelInfo.ri_GenVirtualNotNullConstraintExprs === null) {
    oldContext = MemoryContextSwitchTo(estate.es_query_cxt);
    resultRelInfo.ri_GenVirtualNotNullConstraintExprs = newArray(list_length(notnull_virtual_attrs), null);
    {
      let attnum: number = 0;
      let attnum__outerloop: number = 1;
      for (; attnum__outerloop; attnum__outerloop = 0) {
        for (let attnum__state = { l: notnull_virtual_attrs, i: 0 } as ForEachState; attnum__state.l !== null && attnum__state.i < attnum__state.l.length && (attnum = ListCell.at(attnum__state.l.elements, attnum__state.i).int_value, true); attnum__state.i++) {
          const i: number = attnum__state.i;
          let nnulltest: NullTest = null;
          // "generated_expression IS NOT NULL" check.
          nnulltest = makeNode(NullTest, T_NullTest);
          nnulltest.arg = build_generation_expression(rel, attnum) as any as Expr;
          nnulltest.nulltesttype = IS_NOT_NULL;
          nnulltest.argisrow = false;
          nnulltest.location = -1;
          resultRelInfo.ri_GenVirtualNotNullConstraintExprs[i] = ExecPrepareExpr(nnulltest, estate);
        }
      }
    }
    MemoryContextSwitchTo(oldContext);
  }
  // We will use the EState's per-tuple context for evaluating virtual
  // generated column not null constraint expressions (creating it if it's
  // not already there).
  econtext = estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate);
  // Arrange for econtext's scan tuple to be the tuple under test
  econtext.ecxt_scantuple = slot;
  // And evaluate the check constraints for virtual generated column
  {
    let attnum: number = 0;
    let attnum__outerloop: number = 1;
    for (; attnum__outerloop; attnum__outerloop = 0) {
      for (let attnum__state = { l: notnull_virtual_attrs, i: 0 } as ForEachState; attnum__state.l !== null && attnum__state.i < attnum__state.l.length && (attnum = ListCell.at(attnum__state.l.elements, attnum__state.i).int_value, true); attnum__state.i++) {
        const i: number = attnum__state.i;
        const exprstate: ExprState = resultRelInfo.ri_GenVirtualNotNullConstraintExprs[i];
        if (!ExecCheck(exprstate, econtext)) {
          return toInt16(attnum);
        }
      }
    }
  }
  // InvalidAttrNumber result means no error
  return InvalidAttrNumber;
}

/** Report a violation of a not-null constraint that was already detected. */
export function ReportNotNullViolationError(resultRelInfo: ResultRelInfo, slot: TupleTableSlot, estate: EState, attnum: number): void {
  let modifiedCols: Bitmapset = null;
  let val_desc: Ptr = null;
  let rel: RelationData = resultRelInfo.ri_RelationDesc;
  const orig_rel: RelationData = rel;
  let tupdesc: TupleDescData = rel.rd_att;
  const orig_tupdesc: TupleDescData = rel.rd_att;
  const att: FormData_pg_attribute = TupleDescAttr(tupdesc, attnum - 1);
  // If the tuple has been routed, it's been converted to the partition's
  // rowtype, which might differ from the root table's.  We must convert it
  // back to the root table's rowtype so that val_desc shown error message
  // matches the input tuple.
  if (resultRelInfo.ri_RootResultRelInfo) {
    const rootrel: ResultRelInfo = resultRelInfo.ri_RootResultRelInfo;
    let map: AttrMap = null;
    tupdesc = rootrel.ri_RelationDesc.rd_att;
    // a reverse map
    map = build_attrmap_by_name_if_req(orig_tupdesc, tupdesc, false);
    // Partition-specific slot's tupdesc can't be changed, so allocate a
    // new one.
    if (map !== null) {
      slot = execute_attr_map_slot(map, slot, MakeTupleTableSlot(tupdesc, TTSOpsVirtual, 0));
    }
    modifiedCols = bms_union(ExecGetInsertedCols(rootrel, estate), ExecGetUpdatedCols(rootrel, estate));
    rel = rootrel.ri_RelationDesc;
  } else {
    modifiedCols = bms_union(ExecGetInsertedCols(resultRelInfo, estate), ExecGetUpdatedCols(resultRelInfo, estate));
  }
  val_desc = ExecBuildSlotValueDescription(rel.rd_id, slot, tupdesc, modifiedCols, 64);
  throw ereport(21, $c, 2240, 'ReportNotNullViolationError')(errcode(33575106), errmsg("null value in column \"%s\" of relation \"%s\" violates not-null constraint", att.attname.data, orig_rel.rd_rel.relname.data), val_desc ? errdetail("Failing row contains %s.", val_desc) : 0, errtablecol(orig_rel, attnum));
}

/**
 * ExecWithCheckOptions -- check that tuple satisfies any WITH CHECK OPTIONs
 * of the specified kind.
 *
 * Note that this needs to be called multiple times to ensure that all kinds of
 * WITH CHECK OPTIONs are handled (both those from views which have the WITH
 * CHECK OPTION set and from row-level security policies).  See ExecInsert()
 * and ExecUpdate().
 */
export function ExecWithCheckOptions(kind: WCOKind, resultRelInfo: ResultRelInfo, slot: TupleTableSlot, estate: EState): void {
  let rel: RelationData = resultRelInfo.ri_RelationDesc;
  let tupdesc: TupleDescData = rel.rd_att;
  let econtext: ExprContext = null;
  let l1: ListCell = null;
  let l2: ListCell = null;
  // We will use the EState's per-tuple context for evaluating constraint
  // expressions (creating it if it's not already there).
  econtext = estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate);
  // Arrange for econtext's scan tuple to be the tuple under test
  econtext.ecxt_scantuple = slot;
  // Check each of the constraints
  for (let l1__state = { l1: resultRelInfo.ri_WithCheckOptions, l2: resultRelInfo.ri_WithCheckOptionExprs, i: 0 } as ForBothState; (l1 = l1__state.l1 !== null && l1__state.i < l1__state.l1.length ? ListCell.at(l1__state.l1.elements, l1__state.i) : null, l2 = l1__state.l2 !== null && l1__state.i < l1__state.l2.length ? ListCell.at(l1__state.l2.elements, l1__state.i) : null, l1 !== null && l2 !== null); l1__state.i++) {
    const wco: WithCheckOption = l1.ptr_value;
    const wcoExpr: ExprState = l2.ptr_value;
    // Skip any WCOs which are not the kind we are looking for at this
    // time.
    if (wco.kind !== kind) {
      continue;
    }
    // WITH CHECK OPTION checks are intended to ensure that the new tuple
    // is visible (in the case of a view) or that it passes the
    // 'with-check' policy (in the case of row security). If the qual
    // evaluates to NULL or FALSE, then the new tuple won't be included in
    // the view or doesn't pass the 'with-check' policy for the table.
    if (!ExecQual(wcoExpr, econtext)) {
      let val_desc: Ptr = null;
      let modifiedCols: Bitmapset = null;
      switch (wco.kind) {
        // For WITH CHECK OPTIONs coming from views, we might be
        // able to provide the details on the row, depending on
        // the permissions on the relation (that is, if the user
        // could view it directly anyway).  For RLS violations, we
        // don't include the data since we don't know if the user
        // should be able to view the tuple as that depends on the
        // USING policy.
        case WCO_VIEW_CHECK:
          // See the comment in ExecConstraints().
          if (resultRelInfo.ri_RootResultRelInfo) {
            const rootrel: ResultRelInfo = resultRelInfo.ri_RootResultRelInfo;
            const old_tupdesc: TupleDescData = rel.rd_att;
            let map: AttrMap = null;
            tupdesc = rootrel.ri_RelationDesc.rd_att;
            // a reverse map
            map = build_attrmap_by_name_if_req(old_tupdesc, tupdesc, false);
            // Partition-specific slot's tupdesc can't be changed,
            // so allocate a new one.
            if (map !== null) {
              slot = execute_attr_map_slot(map, slot, MakeTupleTableSlot(tupdesc, TTSOpsVirtual, 0));
            }
            modifiedCols = bms_union(ExecGetInsertedCols(rootrel, estate), ExecGetUpdatedCols(rootrel, estate));
            rel = rootrel.ri_RelationDesc;
          } else {
            modifiedCols = bms_union(ExecGetInsertedCols(resultRelInfo, estate), ExecGetUpdatedCols(resultRelInfo, estate));
          }
          val_desc = ExecBuildSlotValueDescription(rel.rd_id, slot, tupdesc, modifiedCols, 64);
          throw ereport(21, $c, 2349, 'ExecWithCheckOptions')(errcode(260), errmsg("new row violates check option for view \"%s\"", wco.relname), val_desc ? errdetail("Failing row contains %s.", val_desc) : 0);
          break;
        case WCO_VIEW_CONFLICT_CHECK:
          throw ereport(21, $c, 2357, 'ExecWithCheckOptions')(errcode(325), errmsg("conflicting row is not visible through view \"%s\"", wco.relname));
          break;
        case WCO_RLS_INSERT_CHECK:
        case WCO_RLS_UPDATE_CHECK:
          if (wco.polname !== null) {
            throw ereport(21, $c, 2365, 'ExecWithCheckOptions')(errcode(16797828), errmsg("new row violates row-level security policy \"%s\" for table \"%s\"", wco.polname, wco.relname));
          } else {
            throw ereport(21, $c, 2370, 'ExecWithCheckOptions')(errcode(16797828), errmsg("new row violates row-level security policy for table \"%s\"", wco.relname));
          }
          break;
        case WCO_RLS_MERGE_UPDATE_CHECK:
        case WCO_RLS_MERGE_DELETE_CHECK:
          if (wco.polname !== null) {
            throw ereport(21, $c, 2378, 'ExecWithCheckOptions')(errcode(16797828), errmsg("target row violates row-level security policy \"%s\" (USING expression) for table \"%s\"", wco.polname, wco.relname));
          } else {
            throw ereport(21, $c, 2383, 'ExecWithCheckOptions')(errcode(16797828), errmsg("target row violates row-level security policy (USING expression) for table \"%s\"", wco.relname));
          }
          break;
        case WCO_RLS_CONFLICT_CHECK:
          if (wco.polname !== null) {
            throw ereport(21, $c, 2390, 'ExecWithCheckOptions')(errcode(16797828), errmsg("new row violates row-level security policy \"%s\" (USING expression) for table \"%s\"", wco.polname, wco.relname));
          } else {
            throw ereport(21, $c, 2395, 'ExecWithCheckOptions')(errcode(16797828), errmsg("new row violates row-level security policy (USING expression) for table \"%s\"", wco.relname));
          }
          break;
        default:
          throw elog(21, $c, 2401, 'ExecWithCheckOptions')("unrecognized WCO kind: %u", wco.kind);
          break;
      }
    }
  }
}

/**
 * ExecBuildSlotValueDescription -- construct a string representing a tuple
 *
 * This is intentionally very similar to BuildIndexValueDescription, but
 * unlike that function, we truncate long field values (to at most maxfieldlen
 * bytes).  That seems necessary here since heap field values could be very
 * long, whereas index entries typically aren't so wide.
 *
 * Also, unlike the case with index entries, we need to be prepared to ignore
 * dropped columns.  We used to use the slot's tuple descriptor to decode the
 * data, but the slot's descriptor doesn't identify dropped columns, so we
 * now need to be passed the relation's descriptor.
 *
 * Note that, like BuildIndexValueDescription, if the user does not have
 * permission to view any of the columns involved, a NULL is returned.  Unlike
 * BuildIndexValueDescription, if the user has access to view a subset of the
 * column involved, that subset will be returned with a key identifying which
 * columns they are.
 */
export function ExecBuildSlotValueDescription(reloid: Oid, slot: TupleTableSlot, tupdesc: TupleDescData, modifiedCols: Bitmapset, maxfieldlen: number): Ptr {
  let write_comma: boolean = false;
  let write_comma_collist: boolean = false;
  let i: number = 0;
  let aclresult: AclResult = 0;
  let table_perm: boolean = false;
  let any_perm: boolean = false;
  // Check if RLS is enabled and should be active for the relation; if so,
  // then don't return anything.  Otherwise, go through normal permission
  // checks.
  if (check_enable_rls(reloid, InvalidOid, true) === RLS_ENABLED) {
    return null;
  }
  const buf = new StringInfoData();
  initStringInfo(buf);
  appendStringInfoChar(buf, 40 /* '(' */);
  // Check if the user has permissions to see the row.  Table-level SELECT
  // allows access to all columns.  If the user does not have table-level
  // SELECT then we check each column and include those the user has SELECT
  // rights on.  Additionally, we always include columns the user provided
  // data for.
  aclresult = pg_class_aclcheck(reloid, GetUserId(), 2n);
  const collist = new StringInfoData();
  if (aclresult !== ACLCHECK_OK) {
    // Set up the buffer for the column list
    initStringInfo(collist);
    appendStringInfoChar(collist, 40 /* '(' */);
  } else {
    table_perm = any_perm = true;
  }
  // Make sure the tuple is fully deconstructed
  slot_getallattrs(slot);
  for (i = 0; i < tupdesc.natts; i++) {
    let column_perm: boolean = false;
    let val: Ptr = null;
    let vallen: number = 0;
    const att: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    // ignore dropped columns
    if (att.attisdropped) {
      continue;
    }
    if (!table_perm) {
      // No table-level SELECT, so need to make sure they either have
      // SELECT rights on the column or that they have provided the data
      // for the column.  If not, omit this column from the error
      // message.
      aclresult = pg_attribute_aclcheck(reloid, att.attnum, GetUserId(), 2n);
      if (bms_is_member(att.attnum - FirstLowInvalidHeapAttributeNumber, modifiedCols) || aclresult === ACLCHECK_OK) {
        column_perm = any_perm = true;
        if (write_comma_collist) {
          appendStringInfoString(collist, $(", "));
        } else {
          write_comma_collist = true;
        }
        appendStringInfoString(collist, att.attname.data);
      }
    }
    if (table_perm || column_perm) {
      if (att.attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
        val = $("virtual");
      } else if (slot.tts_isnull[i]) {
        val = $("null");
      } else {
        const foutoid = [0];
        const typisvarlena = [false];
        getTypeOutputInfo(att.atttypid, foutoid, typisvarlena);
        val = OidOutputFunctionCall(foutoid[0], slot.tts_values[i]);
      }
      if (write_comma) {
        appendStringInfoString(buf, $(", "));
      } else {
        write_comma = true;
      }
      // truncate if needed
      vallen = strlen(val) | 0;
      if (vallen <= maxfieldlen) {
        appendBinaryStringInfo(buf, val, vallen);
      } else {
        vallen = pg_mbcliplen(val, vallen, maxfieldlen);
        appendBinaryStringInfo(buf, val, vallen);
        appendStringInfoString(buf, $("..."));
      }
    }
  }
  // If we end up with zero columns being returned, then return NULL.
  if (!any_perm) {
    return null;
  }
  appendStringInfoChar(buf, 41 /* ')' */);
  if (!table_perm) {
    appendStringInfoString(collist, $(") = "));
    appendBinaryStringInfo(collist, buf.data, buf.len);
    return collist.data;
  }
  return buf.data;
}

/**
 * ExecUpdateLockMode -- find the appropriate UPDATE tuple lock mode for a
 * given ResultRelInfo
 */
export function ExecUpdateLockMode(estate: EState, relinfo: ResultRelInfo): LockTupleMode {
  let keyCols: Bitmapset = null;
  let updatedCols: Bitmapset = null;
  // Compute lock mode to use.  If columns that are part of the key have not
  // been modified, then we can use a weaker lock, allowing for better
  // concurrency.
  updatedCols = ExecGetAllUpdatedCols(relinfo, estate);
  keyCols = RelationGetIndexAttrBitmap(relinfo.ri_RelationDesc, INDEX_ATTR_BITMAP_KEY);
  if (bms_overlap(keyCols, updatedCols)) {
    return LockTupleExclusive;
  }
  return LockTupleNoKeyExclusive;
}

/**
 * ExecFindRowMark -- find the ExecRowMark struct for given rangetable index
 *
 * If no such struct, either return NULL or throw error depending on missing_ok
 */
export function ExecFindRowMark(estate: EState, rti: Index, missing_ok: boolean): ExecRowMark {
  if (rti > 0 && rti <= estate.es_range_table_size && estate.es_rowmarks !== null) {
    const erm: ExecRowMark = estate.es_rowmarks[(rti - 1) >>> 0];
    if (erm) {
      return erm;
    }
  }
  if (!missing_ok) {
    throw elog(21, $c, 2604, 'ExecFindRowMark')("failed to find ExecRowMark for rangetable index %u", rti);
  }
  return null;
}

/**
 * ExecBuildAuxRowMark -- create an ExecAuxRowMark struct
 *
 * Inputs are the underlying ExecRowMark struct and the targetlist of the
 * input plan node (not planstate node!).  We need the latter to find out
 * the column numbers of the resjunk columns.
 */
export function ExecBuildAuxRowMark(erm: ExecRowMark, targetlist: List): ExecAuxRowMark {
  const aerm: ExecAuxRowMark = new ExecAuxRowMark();
  aerm.rowmark = erm;
  const resname = newBytes(32);
  // Look up the resjunk columns associated with this rowmark
  if (erm.markType !== ROW_MARK_COPY) {
    // need ctid for all methods other than COPY
    pg_snprintf(resname, 32, "ctid%u", erm.rowmarkId);
    aerm.ctidAttNo = ExecFindJunkAttributeInTlist(targetlist, resname);
    if (aerm.ctidAttNo === 0) {
      throw elog(21, $c, 2631, 'ExecBuildAuxRowMark')("could not find junk %s column", resname);
    }
  } else {
    // need wholerow if COPY
    pg_snprintf(resname, 32, "wholerow%u", erm.rowmarkId);
    aerm.wholeAttNo = ExecFindJunkAttributeInTlist(targetlist, resname);
    if (aerm.wholeAttNo === 0) {
      throw elog(21, $c, 2640, 'ExecBuildAuxRowMark')("could not find junk %s column", resname);
    }
  }
  // if child rel, need tableoid
  if (erm.rti !== erm.prti) {
    pg_snprintf(resname, 32, "tableoid%u", erm.rowmarkId);
    aerm.toidAttNo = ExecFindJunkAttributeInTlist(targetlist, resname);
    if (aerm.toidAttNo === 0) {
      throw elog(21, $c, 2650, 'ExecBuildAuxRowMark')("could not find junk %s column", resname);
    }
  }
  return aerm;
}

// EvalPlanQual logic --- recheck modified tuple(s) to see if we want to
// process the updated version under READ COMMITTED rules.
//
// See backend/executor/README for some info about how this works.

/**
 * Check the updated version of a tuple to see if we want to process it under
 * READ COMMITTED rules.
 *
 * epqstate - state for EvalPlanQual rechecking
 * relation - table containing tuple
 * rti - rangetable index of table containing tuple
 * inputslot - tuple for processing - this can be the slot from
 *   EvalPlanQualSlot() for this rel, for increased efficiency.
 *
 * This tests whether the tuple in inputslot still matches the relevant
 * quals. For that result to be useful, typically the input tuple has to be
 * last row version (otherwise the result isn't particularly useful) and
 * locked (otherwise the result might be out of date). That's typically
 * achieved by using table_tuple_lock() with the
 * TUPLE_LOCK_FLAG_FIND_LAST_VERSION flag.
 *
 * Returns a slot containing the new candidate update/delete tuple, or
 * NULL if we determine we shouldn't process the row.
 */
export function EvalPlanQual(epqstate: EPQState, relation: RelationData, rti: Index, inputslot: TupleTableSlot): TupleTableSlot {
  let slot: TupleTableSlot = null;
  let testslot: TupleTableSlot = null;
  // Need to run a recheck subquery.  Initialize or reinitialize EPQ state.
  EvalPlanQualBegin(epqstate);
  // Callers will often use the EvalPlanQualSlot to store the tuple to avoid
  // an unnecessary copy.
  testslot = EvalPlanQualSlot(epqstate, relation, rti);
  if (testslot !== inputslot) {
    ExecCopySlot(testslot, inputslot);
  }
  // Mark that an EPQ tuple is available for this relation.  (If there is
  // more than one result relation, the others remain marked as having no
  // tuple available.)
  epqstate.relsubs_done[(rti - 1) >>> 0] = false;
  epqstate.relsubs_blocked[(rti - 1) >>> 0] = false;
  // Run the EPQ query.  We assume it will return at most one tuple.
  slot = EvalPlanQualNext(epqstate);
  // If we got a tuple, force the slot to materialize the tuple so that it
  // is not dependent on any local state in the EPQ query (in particular,
  // it's highly likely that the slot contains references to any pass-by-ref
  // datums that may be present in copyTuple).  As with the next step, this
  // is to guard against early re-use of the EPQ query.
  if (!(slot === null || (slot.tts_flags & 2) !== 0)) {
    ExecMaterializeSlot(slot);
  }
  // Clear out the test tuple, and mark that no tuple is available here.
  // This is needed in case the EPQ state is re-used to test a tuple for a
  // different target relation.
  ExecClearTuple(testslot);
  epqstate.relsubs_blocked[(rti - 1) >>> 0] = true;
  return slot;
}

/**
 * EvalPlanQualInit -- initialize during creation of a plan state node
 * that might need to invoke EPQ processing.
 *
 * If the caller intends to use EvalPlanQual(), resultRelations should be
 * a list of RT indexes of potential target relations for EvalPlanQual(),
 * and we will arrange that the other listed relations don't return any
 * tuple during an EvalPlanQual() call.  Otherwise resultRelations
 * should be NIL.
 *
 * Note: subplan/auxrowmarks can be NULL/NIL if they will be set later
 * with EvalPlanQualSetPlan.
 */
export function EvalPlanQualInit(epqstate: EPQState, parentestate: EState, subplan: Plan, auxrowmarks: List, epqParam: number, resultRelations: List): void {
  const rtsize: Index = parentestate.es_range_table_size;
  // initialize data not changing over EPQState's lifetime
  epqstate.parentestate = parentestate;
  epqstate.epqParam = epqParam;
  epqstate.resultRelations = resultRelations;
  // Allocate space to reference a slot for each potential rti - do so now
  // rather than in EvalPlanQualBegin(), as done for other dynamically
  // allocated resources, so EvalPlanQualSlot() can be used to hold tuples
  // that *may* need EPQ later, without forcing the overhead of
  // EvalPlanQualBegin().
  epqstate.tuple_table = null;
  epqstate.relsubs_slot = newArray(rtsize, null);
  // ... and remember data that EvalPlanQualBegin will need
  epqstate.plan = subplan;
  epqstate.arowMarks = auxrowmarks;
  // ... and mark the EPQ state inactive
  epqstate.origslot = null;
  epqstate.recheckestate = null;
  epqstate.recheckplanstate = null;
  epqstate.relsubs_rowmark = null;
  epqstate.relsubs_done = null;
  epqstate.relsubs_blocked = null;
}

/**
 * EvalPlanQualSetPlan -- set or change subplan of an EPQState.
 *
 * We used to need this so that ModifyTable could deal with multiple subplans.
 * It could now be refactored out of existence.
 */
export function EvalPlanQualSetPlan(epqstate: EPQState, subplan: Plan, auxrowmarks: List): void {
  // If we have a live EPQ query, shut it down
  EvalPlanQualEnd(epqstate);
  // And set/change the plan pointer
  epqstate.plan = subplan;
  // The rowmarks depend on the plan, too
  epqstate.arowMarks = auxrowmarks;
}

/**
 * Return, and create if necessary, a slot for an EPQ test tuple.
 *
 * Note this only requires EvalPlanQualInit() to have been called,
 * EvalPlanQualBegin() is not necessary.
 */
export function EvalPlanQualSlot(epqstate: EPQState, relation: RelationData, rti: Index): TupleTableSlot {
  let slot: Arr<TupleTableSlot> = null;
  slot = subArr(epqstate.relsubs_slot, (rti - 1) >>> 0);
  if (slot[0] === null) {
    let oldcontext: MemoryContextData = null;
    oldcontext = MemoryContextSwitchTo(epqstate.parentestate.es_query_cxt);
    slot[0] = table_slot_create(relation, epqstate.tuple_table$);
    MemoryContextSwitchTo(oldcontext);
  }
  return slot[0];
}

/**
 * Fetch the current row value for a non-locked relation, identified by rti,
 * that needs to be scanned by an EvalPlanQual operation.  origslot must have
 * been set to contain the current result row (top-level row) that we need to
 * recheck.  Returns true if a substitution tuple was found, false if not.
 */
export function EvalPlanQualFetchRowMark(epqstate: EPQState, rti: Index, slot: TupleTableSlot): boolean {
  const earm: ExecAuxRowMark = epqstate.relsubs_rowmark[(rti - 1) >>> 0];
  let erm: ExecRowMark = null;
  let datum: Datum = 0;
  const isNull = [false];
  erm = earm.rowmark;
  if (erm.markType <= ROW_MARK_KEYSHARE) {
    throw elog(21, $c, 2854, 'EvalPlanQualFetchRowMark')("EvalPlanQual doesn't support locking rowmarks");
  }
  // if child rel, must check whether it produced this row
  if (erm.rti !== erm.prti) {
    let tableoid: Oid = 0;
    datum = ExecGetJunkAttribute(epqstate.origslot, earm.toidAttNo, isNull);
    // non-locked rels could be on the inside of outer joins
    if (isNull[0]) {
      return false;
    }
    tableoid = DatumGetObjectId(datum);
    if (tableoid !== erm.relid) {
      // this child is inactive right now
      return false;
    }
  }
  if (erm.markType === ROW_MARK_REFERENCE) {
    // fetch the tuple's ctid
    datum = ExecGetJunkAttribute(epqstate.origslot, earm.ctidAttNo, isNull);
    // non-locked rels could be on the inside of outer joins
    if (isNull[0]) {
      return false;
    }
    // fetch requests on foreign tables must be passed to their FDW
    if (erm.relation.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
      let fdwroutine: FdwRoutine = null;
      const updated = [false];
      fdwroutine = GetFdwRoutineForRelation(erm.relation, false);
      // this should have been checked already, but let's be safe
      if (fdwroutine.RefetchForeignRow === null) {
        throw ereport(21, $c, 2899, 'EvalPlanQualFetchRowMark')(errcode(1088), errmsg("cannot lock rows in foreign table \"%s\"", erm.relation.rd_rel.relname.data));
      }
      fdwroutine.RefetchForeignRow(epqstate.recheckestate, erm, datum, slot, updated);
      if (slot === null || (slot.tts_flags & 2) !== 0) {
        throw elog(21, $c, 2910, 'EvalPlanQualFetchRowMark')("failed to fetch tuple for EvalPlanQual recheck");
      }
      // Ideally we'd insist on updated == false here, but that assumes
      // that FDWs can track that exactly, which they might not be able
      // to.  So just ignore the flag.
      return true;
    } else {
      // ordinary table, fetch the tuple
      if (!table_tuple_fetch_row_version(erm.relation, ItemPointerData.of(DatumGetPointer(datum)), SnapshotAnyData, slot)) {
        throw elog(21, $c, 2925, 'EvalPlanQualFetchRowMark')("failed to fetch tuple for EvalPlanQual recheck");
      }
      return true;
    }
  } else {
    // fetch the whole-row Var for the relation
    datum = ExecGetJunkAttribute(epqstate.origslot, earm.wholeAttNo, isNull);
    // non-locked rels could be on the inside of outer joins
    if (isNull[0]) {
      return false;
    }
    ExecStoreHeapTupleDatum(datum, slot);
    return true;
  }
}

/**
 * Fetch the next row (if any) from EvalPlanQual testing
 *
 * (In practice, there should never be more than one row...)
 */
export function EvalPlanQualNext(epqstate: EPQState): TupleTableSlot {
  let oldcontext: MemoryContextData = null;
  let slot: TupleTableSlot = null;
  oldcontext = MemoryContextSwitchTo(epqstate.recheckestate.es_query_cxt);
  slot = ExecProcNode(epqstate.recheckplanstate);
  MemoryContextSwitchTo(oldcontext);
  return slot;
}

/** Initialize or reset an EvalPlanQual state tree */
export function EvalPlanQualBegin(epqstate: EPQState): void {
  const parentestate: EState = epqstate.parentestate;
  const recheckestate: EState = epqstate.recheckestate;
  if (recheckestate === null) {
    // First time through, so create a child EState
    EvalPlanQualStart(epqstate, epqstate.plan);
  } else {
    // We already have a suitable child EPQ tree, so just reset it.
    const rtsize: Index = parentestate.es_range_table_size;
    const rcplanstate: PlanState = epqstate.recheckplanstate;
    // Reset the relsubs_done[] flags to equal relsubs_blocked[], so that
    // the EPQ run will never attempt to fetch tuples from blocked target
    // relations.
    copyAs(epqstate.relsubs_done, "bool", epqstate.relsubs_blocked, "bool", rtsize * 1);
    // Recopy current values of parent parameters
    if (parentestate.es_plannedstmt.paramExecTypes !== null) {
      let i: number = 0;
      // Force evaluation of any InitPlan outputs that could be needed
      // by the subplan, just in case they got reset since
      // EvalPlanQualStart (see comments therein).
      ExecSetParamPlanMulti(rcplanstate.plan.extParam, parentestate.es_per_tuple_exprcontext ? parentestate.es_per_tuple_exprcontext : MakePerTupleExprContext(parentestate));
      i = list_length(parentestate.es_plannedstmt.paramExecTypes);
      while (--i >= 0) {
        // copy value if any, but not execPlan link
        ParamExecData.at(recheckestate.es_param_exec_vals, i).value = ParamExecData.at(parentestate.es_param_exec_vals, i).value;
        ParamExecData.at(recheckestate.es_param_exec_vals, i).isnull = ParamExecData.at(parentestate.es_param_exec_vals, i).isnull;
      }
    }
    // Mark child plan tree as needing rescan at all scan nodes.  The
    // first ExecProcNode will take care of actually doing the rescan.
    rcplanstate.chgParam = bms_add_member(rcplanstate.chgParam, epqstate.epqParam);
  }
}

/**
 * Start execution of an EvalPlanQual plan tree.
 *
 * This is a cut-down version of ExecutorStart(): we copy some state from
 * the top-level estate rather than initializing it fresh.
 */
export function EvalPlanQualStart(epqstate: EPQState, planTree: Plan): void {
  const parentestate: EState = epqstate.parentestate;
  const rtsize: Index = parentestate.es_range_table_size;
  let rcestate: EState = null;
  let oldcontext: MemoryContextData = null;
  let l: ListCell = null;
  epqstate.recheckestate = rcestate = CreateExecutorState();
  oldcontext = MemoryContextSwitchTo(rcestate.es_query_cxt);
  // signal that this is an EState for executing EPQ
  rcestate.es_epq_active = epqstate;
  // Child EPQ EStates share the parent's copy of unchanging state such as
  // the snapshot, rangetable, and external Param info.  They need their own
  // copies of local state, including a tuple table, es_param_exec_vals,
  // result-rel info, etc.
  rcestate.es_direction = ForwardScanDirection;
  rcestate.es_snapshot = parentestate.es_snapshot;
  rcestate.es_crosscheck_snapshot = parentestate.es_crosscheck_snapshot;
  rcestate.es_range_table = parentestate.es_range_table;
  rcestate.es_range_table_size = parentestate.es_range_table_size;
  rcestate.es_relations = parentestate.es_relations;
  rcestate.es_rowmarks = parentestate.es_rowmarks;
  rcestate.es_rteperminfos = parentestate.es_rteperminfos;
  rcestate.es_plannedstmt = parentestate.es_plannedstmt;
  rcestate.es_junkFilter = parentestate.es_junkFilter;
  rcestate.es_output_cid = parentestate.es_output_cid;
  rcestate.es_queryEnv = parentestate.es_queryEnv;
  // ResultRelInfos needed by subplans are initialized from scratch when the
  // subplans themselves are initialized.
  rcestate.es_result_relations = null;
  // es_trig_target_relations must NOT be copied
  rcestate.es_top_eflags = parentestate.es_top_eflags;
  rcestate.es_instrument = parentestate.es_instrument;
  // es_auxmodifytables must NOT be copied
  // The external param list is simply shared from parent.  The internal
  // param workspace has to be local state, but we copy the initial values
  // from the parent, so as to have access to any param values that were
  // already set from other parts of the parent's plan tree.
  rcestate.es_param_list_info = parentestate.es_param_list_info;
  if (parentestate.es_plannedstmt.paramExecTypes !== null) {
    let i: number = 0;
    // Force evaluation of any InitPlan outputs that could be needed by
    // the subplan.  (With more complexity, maybe we could postpone this
    // till the subplan actually demands them, but it doesn't seem worth
    // the trouble; this is a corner case already, since usually the
    // InitPlans would have been evaluated before reaching EvalPlanQual.)
    //
    // This will not touch output params of InitPlans that occur somewhere
    // within the subplan tree, only those that are attached to the
    // ModifyTable node or above it and are referenced within the subplan.
    // That's OK though, because the planner would only attach such
    // InitPlans to a lower-level SubqueryScan node, and EPQ execution
    // will not descend into a SubqueryScan.
    //
    // The EState's per-output-tuple econtext is sufficiently short-lived
    // for this, since it should get reset before there is any chance of
    // doing EvalPlanQual again.
    ExecSetParamPlanMulti(planTree.extParam, parentestate.es_per_tuple_exprcontext ? parentestate.es_per_tuple_exprcontext : MakePerTupleExprContext(parentestate));
    // now make the internal param workspace ...
    i = list_length(parentestate.es_plannedstmt.paramExecTypes);
    rcestate.es_param_exec_vals = allocObjs(ParamExecData, i);
    // ... and copy down all values, whether really needed or not
    while (--i >= 0) {
      // copy value if any, but not execPlan link
      ParamExecData.at(rcestate.es_param_exec_vals, i).value = ParamExecData.at(parentestate.es_param_exec_vals, i).value;
      ParamExecData.at(rcestate.es_param_exec_vals, i).isnull = ParamExecData.at(parentestate.es_param_exec_vals, i).isnull;
    }
  }
  // Copy es_unpruned_relids so that pruned relations are ignored by
  // ExecInitLockRows() and ExecInitModifyTable() when initializing the plan
  // trees below.
  rcestate.es_unpruned_relids = parentestate.es_unpruned_relids;
  // Also make the PartitionPruneInfo and the results of pruning available.
  // These need to match exactly so that we initialize all the same Append
  // and MergeAppend subplans as the parent did.
  rcestate.es_part_prune_infos = parentestate.es_part_prune_infos;
  rcestate.es_part_prune_results = parentestate.es_part_prune_results;
  // We'll also borrow the es_partition_directory from the parent state
  rcestate.es_partition_directory = parentestate.es_partition_directory;
  // The PartitionPruneStates can't be borrowed, though, since exec pruning
  // must see our own es_param_exec_vals.
  ExecCreatePartitionPruneStates(rcestate);
  // Initialize private state information for each SubPlan.  We must do this
  // before running ExecInitNode on the main query tree, since
  // ExecInitSubPlan expects to be able to find these entries. Some of the
  // SubPlans might not be used in the part of the plan tree we intend to
  // run, but since it's not easy to tell which, we just initialize them
  // all.
  for (let l__state = { l: parentestate.es_plannedstmt.subplans, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const subplan: Plan = l.ptr_value;
    let subplanstate: PlanState = null;
    subplanstate = ExecInitNode(subplan, rcestate, 0);
    rcestate.es_subplanstates = lappend(rcestate.es_subplanstates, subplanstate);
  }
  // Build an RTI indexed array of rowmarks, so that
  // EvalPlanQualFetchRowMark() can efficiently access the to be fetched
  // rowmark.
  epqstate.relsubs_rowmark = newArray(rtsize, null);
  for (let l__state = { l: epqstate.arowMarks, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const earm: ExecAuxRowMark = l.ptr_value;
    epqstate.relsubs_rowmark[(earm.rowmark.rti - 1) >>> 0] = earm;
  }
  // Initialize per-relation EPQ tuple states.  Result relations, if any,
  // get marked as blocked; others as not-fetched.
  epqstate.relsubs_done = newArray(rtsize, false);
  epqstate.relsubs_blocked = newArray(rtsize, false);
  for (let l__state = { l: epqstate.resultRelations, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rtindex: number = l.int_value;
    epqstate.relsubs_blocked[rtindex - 1] = true;
  }
  copyAs(epqstate.relsubs_done, "bool", epqstate.relsubs_blocked, "bool", rtsize * 1);
  // Initialize the private state information for all the nodes in the part
  // of the plan tree we need to run.  This opens files, allocates storage
  // and leaves us ready to start processing tuples.
  epqstate.recheckplanstate = ExecInitNode(planTree, rcestate, 0);
  MemoryContextSwitchTo(oldcontext);
}

/**
 * EvalPlanQualEnd -- shut down at termination of parent plan state node,
 * or if we are done with the current EPQ child.
 *
 * This is a cut-down version of ExecutorEnd(); basically we want to do most
 * of the normal cleanup, but *not* close result relations (which we are
 * just sharing from the outer query).  We do, however, have to close any
 * result and trigger target relations that got opened, since those are not
 * shared.  (There probably shouldn't be any of the latter, but just in
 * case...)
 */
export function EvalPlanQualEnd(epqstate: EPQState): void {
  const estate: EState = epqstate.recheckestate;
  let rtsize: Index = 0;
  let oldcontext: MemoryContextData = null;
  let l: ListCell = null;
  rtsize = epqstate.parentestate.es_range_table_size;
  // We may have a tuple table, even if EPQ wasn't started, because we allow
  // use of EvalPlanQualSlot() without calling EvalPlanQualBegin().
  if (epqstate.tuple_table !== null) {
    fillAs(epqstate.relsubs_slot, "ptr", 0, rtsize * 8);
    ExecResetTupleTable(epqstate.tuple_table, true);
    epqstate.tuple_table = null;
  }
  // EPQ wasn't started, nothing further to do
  if (estate === null) {
    return;
  }
  oldcontext = MemoryContextSwitchTo(estate.es_query_cxt);
  ExecEndNode(epqstate.recheckplanstate);
  for (let l__state = { l: estate.es_subplanstates, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const subplanstate: PlanState = l.ptr_value;
    ExecEndNode(subplanstate);
  }
  // throw away the per-estate tuple table, some node may have used it
  ExecResetTupleTable(estate.es_tupleTable, false);
  // Close any result and trigger target relations attached to this EState
  ExecCloseResultRelations(estate);
  MemoryContextSwitchTo(oldcontext);
  // NULLify the partition directory before freeing the executor state.
  // Since EvalPlanQualStart() just borrowed the parent EState's directory,
  // we'd better leave it up to the parent to delete it.
  estate.es_partition_directory = null;
  FreeExecutorState(estate);
  // Mark EPQState idle
  epqstate.origslot = null;
  epqstate.recheckestate = null;
  epqstate.recheckplanstate = null;
  epqstate.relsubs_rowmark = null;
  epqstate.relsubs_done = null;
  epqstate.relsubs_blocked = null;
}

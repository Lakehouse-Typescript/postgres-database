// execUtils.c
//   miscellaneous executor utility routines
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/execUtils.c
import { build_attrmap_by_name_if_req } from '../access/common/attmap.ts';
import { convert_tuples_by_name, convert_tuples_by_name_attrmap, execute_attr_map_cols } from '../access/common/tupconvert.ts';
import { DecrTupleDescRefCount } from '../access/common/tupdesc.ts';
import { table_open } from '../access/table/table.ts';
import { table_slot_callbacks } from '../access/table/tableam.ts';
import { ParallelWorkerNumber } from '../access/transam/parallel.ts';
import { ExecBuildProjectionInfo } from './execExpr.ts';
import { InitResultRelInfo } from './execMain.ts';
import { ExecInitExtraTupleSlot, ExecInitResultSlot, ExecInitScanTupleSlot, ExecSetSlotDescriptor, ExecStoreAllNullTuple, TTSOpsVirtual } from './execTuples.ts';
import { ExecInitGenerated } from './nodeModifyTable.ts';
import { bms_intersect, bms_is_member, bms_join, bms_union } from '../nodes/bitmapset.ts';
import { lappend, lcons, list_delete_ptr } from '../nodes/list.ts';
import { getRTEPermissionInfo } from '../parser/parse_relation.ts';
import { DestroyPartitionDirectory } from '../partitioning/partdesc.ts';
import { namestrcmp } from '../utils/adt/name.ts';
import { lookup_rowtype_tupdesc } from '../utils/cache/typcache.ts';
import { errcode, errhint, errmsg, errposition } from '../utils/error/elog.ts';
import { work_mem } from '../utils/init/globals.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { pg_mbstrlen_with_len } from '../utils/mb/mbutils.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { HeapTupleData } from '../../include/access/htup.ts';
import { HeapTupleHeaderGetDatumLength, HeapTupleHeaderGetTypMod, HeapTupleHeaderGetTypeId, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { EXEC_FLAG_EXPLAIN_ONLY, EXEC_FLAG_WITH_NO_DATA } from '../../include/executor/executor.ts';
import { exec_rt_fetch } from '../../include/executor/executor.inline.ts';
import { EState, ExprContext, ExprContext_CB } from '../../include/nodes/execnodes.ts';
import { CMD_UPDATE, T_EState, T_ExprContext, T_Var } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_head, list_length, list_nth_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { pg_prevpower2_64 } from '../../include/port/pg_bitutils.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ItemPointerSetInvalid } from '../../include/storage/itemptr.inline.ts';
import { NoLock } from '../../include/storage/lockdefs.ts';
import { ALLOCSET_DEFAULT_INITSIZE, ALLOCSET_DEFAULT_MINSIZE } from '../../include/utils/memutils.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Ptr, makeNode, newArray } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import { jit_release_context } from '../../runtime/sys.ts';
import type { AttrMap } from '../../include/access/attmap.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleHeaderData } from '../../include/access/htup_details.ts';
import type { TupleConversionMap } from '../../include/access/tupconvert.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { Index } from '../../include/c.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { TupleTableSlot, TupleTableSlotOps } from '../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { ExprContextCallbackFunction, PlanState, ResultRelInfo, ScanState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { RTEPermissionInfo, RangeTblEntry } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { PlannedStmt, Scan } from '../../include/nodes/plannodes.ts';
import type { TargetEntry, Var } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'execUtils.c';

// INTERFACE ROUTINES
//   CreateExecutorState    Create/delete executor working state
//   FreeExecutorState
//   CreateExprContext
//   CreateStandaloneExprContext
//   FreeExprContext
//   ReScanExprContext
//
//   ExecAssignExprContext  Common code for plan node init routines.
//   etc
//
//   ExecOpenScanRelation  Common code for scan node init routines.
//
//   ExecInitRangeTable    Set up executor's range-table-related data.
//
//   ExecGetRangeTableRelation    Fetch Relation for a rangetable entry.
//
//   executor_errposition  Report syntactic position of an error.
//
//   RegisterExprContextCallback    Register function shutdown callback
//   UnregisterExprContextCallback  Deregister function shutdown callback
//
//   GetAttributeByName    Runtime extraction of columns from tuples.
//   GetAttributeByNum
//
//  NOTES
//   This file has traditionally been the place to stick misc.
//   executor support stuff that doesn't really go anyplace else.

// Executor state and memory management functions

/**
 *   CreateExecutorState
 *
 *   Create and initialize an EState node, which is the root of
 *   working storage for an entire Executor invocation.
 *
 * Principally, this creates the per-query memory context that will be
 * used to hold all working data that lives till the end of the query.
 * Note that the per-query context will become a child of the caller's
 * CurrentMemoryContext.
 */
export function CreateExecutorState(): EState {
  let estate: EState = null;
  let qcontext: MemoryContextData = null;
  let oldcontext: MemoryContextData = null;
  // Create the per-query context for this Executor run.
  qcontext = AllocSetContextCreateInternal(CurrentMemoryContext, $("ExecutorState"), 0, 8192, 8388608);
  // Make the EState node within the per-query context.  This way, we don't
  // need a separate pfree() operation for it at shutdown.
  oldcontext = MemoryContextSwitchTo(qcontext);
  estate = makeNode(EState, T_EState);
  // Initialize all fields of the Executor State structure
  estate.es_direction = ForwardScanDirection;
  estate.es_snapshot = null; // caller must initialize this
  estate.es_crosscheck_snapshot = null; // no crosscheck
  estate.es_range_table = null;
  estate.es_range_table_size = 0;
  estate.es_relations = null;
  estate.es_rowmarks = null;
  estate.es_rteperminfos = null;
  estate.es_plannedstmt = null;
  estate.es_part_prune_infos = null;
  estate.es_part_prune_states = null;
  estate.es_part_prune_results = null;
  estate.es_unpruned_relids = null;
  estate.es_junkFilter = null;
  estate.es_output_cid = 0;
  estate.es_result_relations = null;
  estate.es_opened_result_relations = null;
  estate.es_tuple_routing_result_relations = null;
  estate.es_trig_target_relations = null;
  estate.es_insert_pending_result_relations = null;
  estate.es_insert_pending_modifytables = null;
  estate.es_param_list_info = null;
  estate.es_param_exec_vals = null;
  estate.es_queryEnv = null;
  estate.es_query_cxt = qcontext;
  estate.es_tupleTable = null;
  estate.es_processed = 0n;
  estate.es_total_processed = 0n;
  estate.es_top_eflags = 0;
  estate.es_instrument = 0;
  estate.es_finished = false;
  estate.es_exprcontexts = null;
  estate.es_subplanstates = null;
  estate.es_auxmodifytables = null;
  estate.es_per_tuple_exprcontext = null;
  estate.es_sourceText = null;
  estate.es_use_parallel_mode = false;
  estate.es_parallel_workers_to_launch = 0;
  estate.es_parallel_workers_launched = 0;
  estate.es_jit_flags = 0;
  estate.es_jit = null;
  // Return the executor state structure
  MemoryContextSwitchTo(oldcontext);
  return estate;
}

/**
 *   FreeExecutorState
 *
 *   Release an EState along with all remaining working storage.
 *
 * Note: this is not responsible for releasing non-memory resources, such as
 * open relations or buffer pins.  But it will shut down any still-active
 * ExprContexts within the EState and deallocate associated JITed expressions.
 * That is sufficient cleanup for situations where the EState has only been
 * used for expression evaluation, and not to run a complete Plan.
 *
 * This can be called in any memory context ... so long as it's not one
 * of the ones to be freed.
 */
export function FreeExecutorState(estate: EState): void {
  // Shut down and free any remaining ExprContexts.  We do this explicitly
  // to ensure that any remaining shutdown callbacks get called (since they
  // might need to release resources that aren't simply memory within the
  // per-query memory context).
  while (estate.es_exprcontexts) {
    // XXX: seems there ought to be a faster way to implement this than
    // repeated list_delete(), no?
    FreeExprContext(list_nth_cell(estate.es_exprcontexts, 0).ptr_value, true);
    // FreeExprContext removed the list link for us
  }
  // release JIT context, if allocated
  if (estate.es_jit) {
    jit_release_context(estate.es_jit);
    estate.es_jit = null;
  }
  // release partition directory, if allocated
  if (estate.es_partition_directory) {
    DestroyPartitionDirectory(estate.es_partition_directory);
    estate.es_partition_directory = null;
  }
  // Free the per-query memory context, thereby releasing all working
  // memory, including the EState node itself.
  MemoryContextDelete(estate.es_query_cxt);
}

/**
 * Internal implementation for CreateExprContext() and CreateWorkExprContext()
 * that allows control over the AllocSet parameters.
 */
export function CreateExprContextInternal(estate: EState, minContextSize: number, initBlockSize: number, maxBlockSize: number): ExprContext {
  let econtext: ExprContext = null;
  let oldcontext: MemoryContextData = null;
  // Create the ExprContext node within the per-query memory context
  oldcontext = MemoryContextSwitchTo(estate.es_query_cxt);
  econtext = makeNode(ExprContext, T_ExprContext);
  // Initialize fields of ExprContext
  econtext.ecxt_scantuple = null;
  econtext.ecxt_innertuple = null;
  econtext.ecxt_outertuple = null;
  econtext.ecxt_per_query_memory = estate.es_query_cxt;
  // Create working memory for expression evaluation in this context.
  econtext.ecxt_per_tuple_memory = AllocSetContextCreateInternal(estate.es_query_cxt, $("ExprContext"), minContextSize, initBlockSize, maxBlockSize);
  econtext.ecxt_param_exec_vals = estate.es_param_exec_vals;
  econtext.ecxt_param_list_info = estate.es_param_list_info;
  econtext.ecxt_aggvalues = null;
  econtext.ecxt_aggnulls = null;
  econtext.caseValue_datum = 0;
  econtext.caseValue_isNull = true;
  econtext.domainValue_datum = 0;
  econtext.domainValue_isNull = true;
  econtext.ecxt_estate = estate;
  econtext.ecxt_callbacks = null;
  // Link the ExprContext into the EState to ensure it is shut down when the
  // EState is freed.  Because we use lcons(), shutdowns will occur in
  // reverse order of creation, which may not be essential but can't hurt.
  estate.es_exprcontexts = lcons(econtext, estate.es_exprcontexts);
  MemoryContextSwitchTo(oldcontext);
  return econtext;
}

/**
 *   CreateExprContext
 *
 *   Create a context for expression evaluation within an EState.
 *
 * An executor run may require multiple ExprContexts (we usually make one
 * for each Plan node, and a separate one for per-output-tuple processing
 * such as constraint checking).  Each ExprContext has its own "per-tuple"
 * memory context.
 *
 * Note we make no assumption about the caller's memory context.
 */
export function CreateExprContext(estate: EState): ExprContext {
  return CreateExprContextInternal(estate, 0, 8192, 8388608);
}

/**
 *   CreateWorkExprContext
 *
 * Like CreateExprContext, but specifies the AllocSet sizes to be reasonable
 * in proportion to work_mem. If the maximum block allocation size is too
 * large, it's easy to skip right past work_mem with a single allocation.
 */
export function CreateWorkExprContext(estate: EState): ExprContext {
  let maxBlockSize: number = 0;
  maxBlockSize = Number(pg_prevpower2_64(BigInt(Math.trunc(work_mem * 1024 / 16))));
  // But no bigger than ALLOCSET_DEFAULT_MAXSIZE
  maxBlockSize = maxBlockSize < 8388608 ? maxBlockSize : 8388608;
  // and no smaller than ALLOCSET_DEFAULT_INITSIZE
  maxBlockSize = maxBlockSize > 8192 ? maxBlockSize : 8192;
  return CreateExprContextInternal(estate, ALLOCSET_DEFAULT_MINSIZE, ALLOCSET_DEFAULT_INITSIZE, maxBlockSize);
}

/**
 *   CreateStandaloneExprContext
 *
 *   Create a context for standalone expression evaluation.
 *
 * An ExprContext made this way can be used for evaluation of expressions
 * that contain no Params, subplans, or Var references (it might work to
 * put tuple references into the scantuple field, but it seems unwise).
 *
 * The ExprContext struct is allocated in the caller's current memory
 * context, which also becomes its "per query" context.
 *
 * It is caller's responsibility to free the ExprContext when done,
 * or at least ensure that any shutdown callbacks have been called
 * (ReScanExprContext() is suitable).  Otherwise, non-memory resources
 * might be leaked.
 */
export function CreateStandaloneExprContext(): ExprContext {
  let econtext: ExprContext = null;
  // Create the ExprContext node within the caller's memory context
  econtext = makeNode(ExprContext, T_ExprContext);
  // Initialize fields of ExprContext
  econtext.ecxt_scantuple = null;
  econtext.ecxt_innertuple = null;
  econtext.ecxt_outertuple = null;
  econtext.ecxt_per_query_memory = CurrentMemoryContext;
  // Create working memory for expression evaluation in this context.
  econtext.ecxt_per_tuple_memory = AllocSetContextCreateInternal(CurrentMemoryContext, $("ExprContext"), 0, 8192, 8388608);
  econtext.ecxt_param_exec_vals = null;
  econtext.ecxt_param_list_info = null;
  econtext.ecxt_aggvalues = null;
  econtext.ecxt_aggnulls = null;
  econtext.caseValue_datum = 0;
  econtext.caseValue_isNull = true;
  econtext.domainValue_datum = 0;
  econtext.domainValue_isNull = true;
  econtext.ecxt_estate = null;
  econtext.ecxt_callbacks = null;
  return econtext;
}

/**
 *   FreeExprContext
 *
 *   Free an expression context, including calling any remaining
 *   shutdown callbacks.
 *
 * Since we free the temporary context used for expression evaluation,
 * any previously computed pass-by-reference expression result will go away!
 *
 * If isCommit is false, we are being called in error cleanup, and should
 * not call callbacks but only release memory.  (It might be better to call
 * the callbacks and pass the isCommit flag to them, but that would require
 * more invasive code changes than currently seems justified.)
 *
 * Note we make no assumption about the caller's memory context.
 */
export function FreeExprContext(econtext: ExprContext, isCommit: boolean): void {
  let estate: EState = null;
  // Call any registered callbacks
  ShutdownExprContext(econtext, isCommit);
  // And clean up the memory used
  MemoryContextDelete(econtext.ecxt_per_tuple_memory);
  // Unlink self from owning EState, if any
  estate = econtext.ecxt_estate;
  if (estate) {
    estate.es_exprcontexts = list_delete_ptr(estate.es_exprcontexts, econtext);
  }
  // And delete the ExprContext node
  pfree(econtext);
}

/**
 * ReScanExprContext
 *
 *   Reset an expression context in preparation for a rescan of its
 *   plan node.  This requires calling any registered shutdown callbacks,
 *   since any partially complete set-returning-functions must be canceled.
 *
 * Note we make no assumption about the caller's memory context.
 */
export function ReScanExprContext(econtext: ExprContext): void {
  // Call any registered callbacks
  ShutdownExprContext(econtext, true);
  // And clean up the memory used
  MemoryContextReset(econtext.ecxt_per_tuple_memory);
}

/**
 * Build a per-output-tuple ExprContext for an EState.
 *
 * This is normally invoked via GetPerTupleExprContext() macro,
 * not directly.
 */
export function MakePerTupleExprContext(estate: EState): ExprContext {
  if (estate.es_per_tuple_exprcontext === null) {
    estate.es_per_tuple_exprcontext = CreateExprContext(estate);
  }
  return estate.es_per_tuple_exprcontext;
}

//        miscellaneous node-init support functions
//
// Note: all of these are expected to be called with CurrentMemoryContext
// equal to the per-query memory context.

/**
 *   ExecAssignExprContext
 *
 *   This initializes the ps_ExprContext field.  It is only necessary
 *   to do this for nodes which use ExecQual or ExecProject
 *   because those routines require an econtext. Other nodes that
 *   don't have to evaluate expressions don't need to do this.
 */
export function ExecAssignExprContext(estate: EState, planstate: PlanState): void {
  planstate.ps_ExprContext = CreateExprContext(estate);
}

/** ExecGetResultType */
export function ExecGetResultType(planstate: PlanState): TupleDescData {
  return planstate.ps_ResultTupleDesc;
}

/** ExecGetResultSlotOps - information about node's type of result slot */
export function ExecGetResultSlotOps(planstate: PlanState, isfixed: Arr<boolean>): TupleTableSlotOps {
  if (planstate.resultopsset && planstate.resultops !== null) {
    if (isfixed) {
      isfixed[0] = planstate.resultopsfixed;
    }
    return planstate.resultops;
  }
  if (isfixed) {
    if (planstate.resultopsset) {
      isfixed[0] = planstate.resultopsfixed;
    } else if (planstate.ps_ResultTupleSlot) {
      isfixed[0] = (planstate.ps_ResultTupleSlot.tts_flags & 16) !== 0;
    } else {
      isfixed[0] = false;
    }
  }
  if (planstate.ps_ResultTupleSlot === null) {
    return TTSOpsVirtual;
  }
  return planstate.ps_ResultTupleSlot.tts_ops;
}

/**
 * ExecGetCommonSlotOps - identify common result slot type, if any
 *
 * If all the given PlanState nodes return the same fixed tuple slot type,
 * return the slot ops struct for that slot type.  Else, return NULL.
 */
export function ExecGetCommonSlotOps(planstates: Arr<PlanState>, nplans: number): TupleTableSlotOps {
  let result: TupleTableSlotOps = null;
  const isfixed = [false];
  if (nplans <= 0) {
    return null;
  }
  result = ExecGetResultSlotOps(planstates[0], isfixed);
  if (!isfixed[0]) {
    return null;
  }
  for (let i: number = 1; i < nplans; i++) {
    let thisops: TupleTableSlotOps = null;
    thisops = ExecGetResultSlotOps(planstates[i], isfixed);
    if (!isfixed[0]) {
      return null;
    }
    if (result !== thisops) {
      return null;
    }
  }
  return result;
}

/** ExecGetCommonChildSlotOps - as above, for the PlanState's standard children */
export function ExecGetCommonChildSlotOps(ps: PlanState): TupleTableSlotOps {
  const planstates: Arr<PlanState> = newArray(2, null);
  planstates[0] = ps.lefttree;
  planstates[1] = ps.righttree;
  return ExecGetCommonSlotOps(planstates, 2);
}

/**
 *   ExecAssignProjectionInfo
 *
 * forms the projection information from the node's targetlist
 *
 * Notes for inputDesc are same as for ExecBuildProjectionInfo: supply it
 * for a relation-scan node, can pass NULL for upper-level nodes
 */
export function ExecAssignProjectionInfo(planstate: PlanState, inputDesc: TupleDescData): void {
  planstate.ps_ProjInfo = ExecBuildProjectionInfo(planstate.plan.targetlist, planstate.ps_ExprContext, planstate.ps_ResultTupleSlot, planstate, inputDesc);
}

/**
 *   ExecConditionalAssignProjectionInfo
 *
 * as ExecAssignProjectionInfo, but store NULL rather than building projection
 * info if no projection is required
 */
export function ExecConditionalAssignProjectionInfo(planstate: PlanState, inputDesc: TupleDescData, varno: number): void {
  if (tlist_matches_tupdesc(planstate, planstate.plan.targetlist, varno, inputDesc)) {
    planstate.ps_ProjInfo = null;
    planstate.resultopsset = planstate.scanopsset;
    planstate.resultopsfixed = planstate.scanopsfixed;
    planstate.resultops = planstate.scanops;
  } else {
    if (planstate.ps_ResultTupleSlot === null) {
      ExecInitResultSlot(planstate, TTSOpsVirtual);
      planstate.resultops = TTSOpsVirtual;
      planstate.resultopsfixed = true;
      planstate.resultopsset = true;
    }
    ExecAssignProjectionInfo(planstate, inputDesc);
  }
}

export function tlist_matches_tupdesc(ps: PlanState, tlist: List, varno: number, tupdesc: TupleDescData): boolean {
  const numattrs: number = tupdesc.natts;
  let attrno: number = 0;
  let tlist_item: ListCell = list_head(tlist);
  // Check the tlist attributes
  for (attrno = 1; attrno <= numattrs; attrno++) {
    const att_tup: FormData_pg_attribute = TupleDescAttr(tupdesc, attrno - 1);
    let var_: Var = null;
    if (tlist_item === null) {
      return false; // tlist too short
    }
    var_ = tlist_item.ptr_value.expr as any as Var;
    if (var_ === null || (var_ as any as Node).type !== T_Var) {
      return false; // tlist item not a Var
    }
    // if these Asserts fail, planner messed up
    if (var_.varattno !== attrno) {
      return false; // out of order
    }
    if (att_tup.attisdropped) {
      return false; // table contains dropped columns
    }
    if (att_tup.atthasmissing) {
      return false; // table contains cols with missing values
    }
    // Note: usually the Var's type should match the tupdesc exactly, but
    // in situations involving unions of columns that have different
    // typmods, the Var may have come from above the union and hence have
    // typmod -1.  This is a legitimate situation since the Var still
    // describes the column, just not as exactly as the tupdesc does. We
    // could change the planner to prevent it, but it'd then insert
    // projection steps just to convert from specific typmod to typmod -1,
    // which is pretty silly.
    if (var_.vartype !== att_tup.atttypid || var_.vartypmod !== att_tup.atttypmod && var_.vartypmod !== -1) {
      return false; // type mismatch
    }
    tlist_item = lnext(tlist, tlist_item);
  }
  if (tlist_item) {
    return false; // tlist too long
  }
  return true;
}

// Scan node support

/** ExecAssignScanType */
export function ExecAssignScanType(scanstate: ScanState, tupDesc: TupleDescData): void {
  const slot: TupleTableSlot = scanstate.ss_ScanTupleSlot;
  ExecSetSlotDescriptor(slot, tupDesc);
}

/** ExecCreateScanSlotFromOuterPlan */
export function ExecCreateScanSlotFromOuterPlan(estate: EState, scanstate: ScanState, tts_ops: TupleTableSlotOps): void {
  let outerPlan: PlanState = null;
  let tupDesc: TupleDescData = null;
  outerPlan = scanstate.lefttree;
  tupDesc = ExecGetResultType(outerPlan);
  ExecInitScanTupleSlot(estate, scanstate, tupDesc, tts_ops, 0);
}

/**
 *   ExecRelationIsTargetRelation
 *
 *   Detect whether a relation (identified by rangetable index)
 *   is one of the target relations of the query.
 *
 * Note: This is currently no longer used in core.  We keep it around
 * because FDWs may wish to use it to determine if their foreign table
 * is a target relation.
 */
export function ExecRelationIsTargetRelation(estate: EState, scanrelid: Index): boolean {
  return bms_is_member(scanrelid | 0, estate.es_plannedstmt.resultRelationRelids);
}

/**
 * Return true if the scan node's relation is not modified by the query.
 *
 * This is not perfectly accurate. INSERT ... SELECT from the same table does
 * not add the scan relation to resultRelationRelids, so it will be reported
 * as read-only even though the query modifies it.
 *
 * Conversely, when any relation in the query has a modifying row mark, all
 * other relations get a ROW_MARK_REFERENCE, causing them to be reported as
 * not read-only even though they may be.
 */
export function ScanRelIsReadOnly(ss: ScanState): boolean {
  const scanrelid: Index = (ss.plan as any as Scan).scanrelid;
  const pstmt: PlannedStmt = ss.state.es_plannedstmt;
  return !bms_is_member(scanrelid | 0, pstmt.resultRelationRelids) && !bms_is_member(scanrelid | 0, pstmt.rowMarkRelids);
}

/**
 *   ExecOpenScanRelation
 *
 *   Open the heap relation to be scanned by a base-level scan plan node.
 *   This should be called during the node's ExecInit routine.
 */
export function ExecOpenScanRelation(estate: EState, scanrelid: Index, eflags: number): RelationData {
  let rel: RelationData = null;
  // Open the relation.
  rel = ExecGetRangeTableRelation(estate, scanrelid, false);
  // Complain if we're attempting a scan of an unscannable relation, except
  // when the query won't actually be run.  This is a slightly klugy place
  // to do this, perhaps, but there is no better place.
  if ((eflags & (EXEC_FLAG_EXPLAIN_ONLY | EXEC_FLAG_WITH_NO_DATA)) === 0 && !rel.rd_rel.relispopulated) {
    throw ereport(21, $c, 782, 'ExecOpenScanRelation')(errcode(325), errmsg("materialized view \"%s\" has not been populated", rel.rd_rel.relname.data), errhint("Use the REFRESH MATERIALIZED VIEW command."));
  }
  return rel;
}

/**
 * ExecInitRangeTable
 *   Set up executor's range-table-related data
 *
 * In addition to the range table proper, initialize arrays that are
 * indexed by rangetable index.
 */
export function ExecInitRangeTable(estate: EState, rangeTable: List, permInfos: List, unpruned_relids: Bitmapset): void {
  // Remember the range table List as-is
  estate.es_range_table = rangeTable;
  // ... and the RTEPermissionInfo List too
  estate.es_rteperminfos = permInfos;
  // Set size of associated arrays
  estate.es_range_table_size = list_length(rangeTable) >>> 0;
  // Initialize the bitmapset of RT indexes (es_unpruned_relids)
  // representing relations that will be scanned during execution. This set
  // is initially populated by the caller and may be extended later by
  // ExecDoInitialPruning() to include RT indexes of unpruned leaf
  // partitions.
  estate.es_unpruned_relids = unpruned_relids;
  // Allocate an array to store an open Relation corresponding to each
  // rangetable entry, and initialize entries to NULL.  Relations are opened
  // and stored here as needed.
  estate.es_relations = newArray(estate.es_range_table_size, null);
  // es_result_relations and es_rowmarks are also parallel to
  // es_range_table, but are allocated only if needed.
  estate.es_result_relations = null;
  estate.es_rowmarks = null;
}

/**
 * ExecGetRangeTableRelation
 *   Open the Relation for a range table entry, if not already done
 *
 * The Relations will be closed in ExecEndPlan().
 *
 * If isResultRel is true, the relation is being used as a result relation.
 * Such a relation might have been pruned, which is OK for result relations,
 * but not for scan relations; see the details in ExecInitModifyTable(). If
 * isResultRel is false, the caller must ensure that 'rti' refers to an
 * unpruned relation (i.e., it is a member of estate->es_unpruned_relids)
 * before calling this function. Attempting to open a pruned relation for
 * scanning will result in an error.
 */
export function ExecGetRangeTableRelation(estate: EState, rti: Index, isResultRel: boolean): RelationData {
  let rel: RelationData = null;
  if (!isResultRel && !bms_is_member(rti | 0, estate.es_unpruned_relids)) {
    throw elog(21, $c, 858, 'ExecGetRangeTableRelation')("trying to open a pruned relation");
  }
  rel = estate.es_relations[(rti - 1) >>> 0];
  if (rel === null) {
    // First time through, so open the relation
    const rte: RangeTblEntry = exec_rt_fetch(rti, estate);
    if (!(ParallelWorkerNumber >= 0)) {
      // In a normal query, we should already have the appropriate lock,
      // but verify that through an Assert.  Since there's already an
      // Assert inside table_open that insists on holding some lock, it
      // seems sufficient to check this only when rellockmode is higher
      // than the minimum.
      rel = table_open(rte.relid, NoLock);
    } else {
      // If we are a parallel worker, we need to obtain our own local
      // lock on the relation.  This ensures sane behavior in case the
      // parent process exits before we do.
      rel = table_open(rte.relid, rte.rellockmode);
    }
    estate.es_relations[(rti - 1) >>> 0] = rel;
  }
  return rel;
}

/**
 * ExecInitResultRelation
 *   Open relation given by the passed-in RT index and fill its
 *   ResultRelInfo node
 *
 * Here, we also save the ResultRelInfo in estate->es_result_relations array
 * such that it can be accessed later using the RT index.
 */
export function ExecInitResultRelation(estate: EState, resultRelInfo: ResultRelInfo, rti: Index): void {
  let resultRelationDesc: RelationData = null;
  resultRelationDesc = ExecGetRangeTableRelation(estate, rti, true);
  InitResultRelInfo(resultRelInfo, resultRelationDesc, rti, null, estate.es_instrument);
  if (estate.es_result_relations === null) {
    estate.es_result_relations = newArray(estate.es_range_table_size, null);
  }
  estate.es_result_relations[(rti - 1) >>> 0] = resultRelInfo;
  // Saving in the list allows to avoid needlessly traversing the whole
  // array when only a few of its entries are possibly non-NULL.
  estate.es_opened_result_relations = lappend(estate.es_opened_result_relations, resultRelInfo);
}

/**
 * UpdateChangedParamSet
 *   Add changed parameters to a plan node's chgParam set
 */
export function UpdateChangedParamSet(node: PlanState, newchg: Bitmapset): void {
  let parmset: Bitmapset = null;
  // The plan node only depends on params listed in its allParam set. Don't
  // include anything else into its chgParam set.
  parmset = bms_intersect(node.plan.allParam, newchg);
  node.chgParam = bms_join(node.chgParam, parmset);
}

/**
 * executor_errposition
 *   Report an execution-time cursor position, if possible.
 *
 * This is expected to be used within an ereport() call.  The return value
 * is a dummy (always 0, in fact).
 *
 * The locations stored in parsetrees are byte offsets into the source string.
 * We have to convert them to 1-based character indexes for reporting to
 * clients.  (We do things this way to avoid unnecessary overhead in the
 * normal non-error case: computing character indexes would be much more
 * expensive than storing token offsets.)
 */
export function executor_errposition(estate: EState, location: number): number {
  let pos: number = 0;
  // No-op if location was not provided
  if (location < 0) {
    return 0;
  }
  // Can't do anything if source text is not available
  if (estate === null || estate.es_sourceText === null) {
    return 0;
  }
  // Convert offset to character number
  pos = pg_mbstrlen_with_len(estate.es_sourceText, location) + 1;
  // And pass it to the ereport mechanism
  return errposition(pos);
}

/**
 * Register a shutdown callback in an ExprContext.
 *
 * Shutdown callbacks will be called (in reverse order of registration)
 * when the ExprContext is deleted or rescanned.  This provides a hook
 * for functions called in the context to do any cleanup needed --- it's
 * particularly useful for functions returning sets.  Note that the
 * callback will *not* be called in the event that execution is aborted
 * by an error.
 */
export function RegisterExprContextCallback(econtext: ExprContext, function_: ExprContextCallbackFunction, arg: Datum): void {
  let ecxt_callback: ExprContext_CB = null;
  // Save the info in appropriate memory context
  ecxt_callback = new ExprContext_CB();
  ecxt_callback.function = function_;
  ecxt_callback.arg = arg;
  // link to front of list for appropriate execution order
  ecxt_callback.next = econtext.ecxt_callbacks;
  econtext.ecxt_callbacks = ecxt_callback;
}

/**
 * Deregister a shutdown callback in an ExprContext.
 *
 * Any list entries matching the function and arg will be removed.
 * This can be used if it's no longer necessary to call the callback.
 */
export function UnregisterExprContextCallback(econtext: ExprContext, function_: ExprContextCallbackFunction, arg: Datum): void {
  let prev_callback: Arr<ExprContext_CB> = null;
  let ecxt_callback: ExprContext_CB = null;
  prev_callback = econtext.ecxt_callbacks$;
  while ((ecxt_callback = prev_callback[0]) !== null) {
    if (ecxt_callback.function === function_ && ecxt_callback.arg === arg) {
      prev_callback[0] = ecxt_callback.next;
      pfree(ecxt_callback);
    } else {
      prev_callback = ecxt_callback.next$;
    }
  }
}

/**
 * Call all the shutdown callbacks registered in an ExprContext.
 *
 * The callback list is emptied (important in case this is only a rescan
 * reset, and not deletion of the ExprContext).
 *
 * If isCommit is false, just clean the callback list but don't call 'em.
 * (See comment for FreeExprContext.)
 */
export function ShutdownExprContext(econtext: ExprContext, isCommit: boolean): void {
  let ecxt_callback: ExprContext_CB = null;
  let oldcontext: MemoryContextData = null;
  // Fast path in normal case where there's nothing to do.
  if (econtext.ecxt_callbacks === null) {
    return;
  }
  // Call the callbacks in econtext's per-tuple context.  This ensures that
  // any memory they might leak will get cleaned up.
  oldcontext = MemoryContextSwitchTo(econtext.ecxt_per_tuple_memory);
  // Call each callback function in reverse registration order.
  while ((ecxt_callback = econtext.ecxt_callbacks) !== null) {
    econtext.ecxt_callbacks = ecxt_callback.next;
    if (isCommit) {
      ecxt_callback.function(ecxt_callback.arg);
    }
    pfree(ecxt_callback);
  }
  MemoryContextSwitchTo(oldcontext);
}

/**
 *   GetAttributeByName
 *   GetAttributeByNum
 *
 *   These functions return the value of the requested attribute
 *   out of the given tuple Datum.
 *   C functions which take a tuple as an argument are expected
 *   to use these.  Ex: overpaid(EMP) might call GetAttributeByNum().
 *   Note: these are actually rather slow because they do a typcache
 *   lookup on each call.
 */
export function GetAttributeByName(tuple: HeapTupleHeaderData, attname: Ptr, isNull: Arr<boolean>): Datum {
  let attrno: AttrNumber = 0;
  let result: Datum = 0;
  let tupType: Oid = 0;
  let tupTypmod: number = 0;
  let tupDesc: TupleDescData = null;
  let i: number = 0;
  if (attname === null) {
    throw elog(21, $c, 1098, 'GetAttributeByName')("invalid attribute name");
  }
  if (isNull === null) {
    throw elog(21, $c, 1101, 'GetAttributeByName')("a NULL isNull pointer was passed");
  }
  if (tuple === null) {
    // Kinda bogus but compatible with old behavior...
    isNull[0] = true;
    return 0;
  }
  tupType = HeapTupleHeaderGetTypeId(tuple);
  tupTypmod = HeapTupleHeaderGetTypMod(tuple);
  tupDesc = lookup_rowtype_tupdesc(tupType, tupTypmod);
  attrno = InvalidAttrNumber;
  for (i = 0; i < tupDesc.natts; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(tupDesc, i);
    if (namestrcmp(att.attname, attname) === 0) {
      attrno = att.attnum;
      break;
    }
  }
  if (attrno === InvalidAttrNumber) {
    throw elog(21, $c, 1127, 'GetAttributeByName')("attribute \"%s\" does not exist", attname);
  }
  const tmptup = new HeapTupleData();
  // heap_getattr needs a HeapTuple not a bare HeapTupleHeader.  We set all
  // the fields in the struct just in case user tries to inspect system
  // columns.
  tmptup.t_len = HeapTupleHeaderGetDatumLength(tuple);
  ItemPointerSetInvalid(tmptup.t_self);
  tmptup.t_tableOid = InvalidOid;
  tmptup.t_data = tuple;
  result = heap_getattr(tmptup, attrno, tupDesc, isNull);
  if (tupDesc.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupDesc);
  }
  return result;
}

export function GetAttributeByNum(tuple: HeapTupleHeaderData, attrno: AttrNumber, isNull: Arr<boolean>): Datum {
  let result: Datum = 0;
  let tupType: Oid = 0;
  let tupTypmod: number = 0;
  let tupDesc: TupleDescData = null;
  if (attrno === 0) {
    throw elog(21, $c, 1161, 'GetAttributeByNum')("invalid attribute number %d", attrno);
  }
  if (isNull === null) {
    throw elog(21, $c, 1164, 'GetAttributeByNum')("a NULL isNull pointer was passed");
  }
  if (tuple === null) {
    // Kinda bogus but compatible with old behavior...
    isNull[0] = true;
    return 0;
  }
  tupType = HeapTupleHeaderGetTypeId(tuple);
  tupTypmod = HeapTupleHeaderGetTypMod(tuple);
  tupDesc = lookup_rowtype_tupdesc(tupType, tupTypmod);
  const tmptup = new HeapTupleData();
  // heap_getattr needs a HeapTuple not a bare HeapTupleHeader.  We set all
  // the fields in the struct just in case user tries to inspect system
  // columns.
  tmptup.t_len = HeapTupleHeaderGetDatumLength(tuple);
  ItemPointerSetInvalid(tmptup.t_self);
  tmptup.t_tableOid = InvalidOid;
  tmptup.t_data = tuple;
  result = heap_getattr(tmptup, attrno, tupDesc, isNull);
  if (tupDesc.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupDesc);
  }
  return result;
}

/** Number of items in a tlist (including any resjunk items!) */
export function ExecTargetListLength(targetlist: List): number {
  // This used to be more complex, but fjoins are dead
  return list_length(targetlist);
}

/** Number of items in a tlist, not including any resjunk items */
export function ExecCleanTargetListLength(targetlist: List): number {
  let len: number = 0;
  let tl: ListCell = null;
  for (let tl__state = { l: targetlist, i: 0 } as ForEachState; tl__state.l !== null && tl__state.i < tl__state.l.length ? (tl = ListCell.at(tl__state.l.elements, tl__state.i), 1) : (tl = null, 0); tl__state.i++) {
    const curTle: TargetEntry = tl.ptr_value;
    if (!curTle.resjunk) {
      len++;
    }
  }
  return len;
}

/** Return a relInfo's tuple slot for a trigger's OLD tuples. */
export function ExecGetTriggerOldSlot(estate: EState, relInfo: ResultRelInfo): TupleTableSlot {
  if (relInfo.ri_TrigOldSlot === null) {
    const rel: RelationData = relInfo.ri_RelationDesc;
    const oldcontext: MemoryContextData = MemoryContextSwitchTo(estate.es_query_cxt);
    relInfo.ri_TrigOldSlot = ExecInitExtraTupleSlot(estate, rel.rd_att, table_slot_callbacks(rel));
    MemoryContextSwitchTo(oldcontext);
  }
  return relInfo.ri_TrigOldSlot;
}

/** Return a relInfo's tuple slot for a trigger's NEW tuples. */
export function ExecGetTriggerNewSlot(estate: EState, relInfo: ResultRelInfo): TupleTableSlot {
  if (relInfo.ri_TrigNewSlot === null) {
    const rel: RelationData = relInfo.ri_RelationDesc;
    const oldcontext: MemoryContextData = MemoryContextSwitchTo(estate.es_query_cxt);
    relInfo.ri_TrigNewSlot = ExecInitExtraTupleSlot(estate, rel.rd_att, table_slot_callbacks(rel));
    MemoryContextSwitchTo(oldcontext);
  }
  return relInfo.ri_TrigNewSlot;
}

/** Return a relInfo's tuple slot for processing returning tuples. */
export function ExecGetReturningSlot(estate: EState, relInfo: ResultRelInfo): TupleTableSlot {
  if (relInfo.ri_ReturningSlot === null) {
    const rel: RelationData = relInfo.ri_RelationDesc;
    const oldcontext: MemoryContextData = MemoryContextSwitchTo(estate.es_query_cxt);
    relInfo.ri_ReturningSlot = ExecInitExtraTupleSlot(estate, rel.rd_att, table_slot_callbacks(rel));
    MemoryContextSwitchTo(oldcontext);
  }
  return relInfo.ri_ReturningSlot;
}

/**
 * Return a relInfo's all-NULL tuple slot for processing returning tuples.
 *
 * Note: this slot is intentionally filled with NULLs in every column, and
 * should be considered read-only --- the caller must not update it.
 */
export function ExecGetAllNullSlot(estate: EState, relInfo: ResultRelInfo): TupleTableSlot {
  if (relInfo.ri_AllNullSlot === null) {
    const rel: RelationData = relInfo.ri_RelationDesc;
    const oldcontext: MemoryContextData = MemoryContextSwitchTo(estate.es_query_cxt);
    let slot: TupleTableSlot = null;
    slot = ExecInitExtraTupleSlot(estate, rel.rd_att, table_slot_callbacks(rel));
    ExecStoreAllNullTuple(slot);
    relInfo.ri_AllNullSlot = slot;
    MemoryContextSwitchTo(oldcontext);
  }
  return relInfo.ri_AllNullSlot;
}

/**
 * Return the map needed to convert given child result relation's tuples to
 * the rowtype of the query's main target ("root") relation.  Note that a
 * NULL result is valid and means that no conversion is needed.
 */
export function ExecGetChildToRootMap(resultRelInfo: ResultRelInfo): TupleConversionMap {
  // If we didn't already do so, compute the map for this child.
  if (!resultRelInfo.ri_ChildToRootMapValid) {
    const rootRelInfo: ResultRelInfo = resultRelInfo.ri_RootResultRelInfo;
    if (rootRelInfo) {
      resultRelInfo.ri_ChildToRootMap = convert_tuples_by_name(resultRelInfo.ri_RelationDesc.rd_att, rootRelInfo.ri_RelationDesc.rd_att);
    } else {
      // this isn't a child result rel
      resultRelInfo.ri_ChildToRootMap = null;
    }
    resultRelInfo.ri_ChildToRootMapValid = true;
  }
  return resultRelInfo.ri_ChildToRootMap;
}

/**
 * Returns the map needed to convert given root result relation's tuples to
 * the rowtype of the given child relation.  Note that a NULL result is valid
 * and means that no conversion is needed.
 */
export function ExecGetRootToChildMap(resultRelInfo: ResultRelInfo, estate: EState): TupleConversionMap {
  // Mustn't get called for a non-child result relation.
  // If we didn't already do so, compute the map for this child.
  if (!resultRelInfo.ri_RootToChildMapValid) {
    const rootRelInfo: ResultRelInfo = resultRelInfo.ri_RootResultRelInfo;
    const indesc: TupleDescData = rootRelInfo.ri_RelationDesc.rd_att;
    const outdesc: TupleDescData = resultRelInfo.ri_RelationDesc.rd_att;
    const childrel: RelationData = resultRelInfo.ri_RelationDesc;
    let attrMap: AttrMap = null;
    let oldcontext: MemoryContextData = null;
    // When this child table is not a partition (!relispartition), it may
    // have columns that are not present in the root table, which we ask
    // to ignore by passing true for missing_ok.
    oldcontext = MemoryContextSwitchTo(estate.es_query_cxt);
    attrMap = build_attrmap_by_name_if_req(indesc, outdesc, !childrel.rd_rel.relispartition);
    if (attrMap) {
      resultRelInfo.ri_RootToChildMap = convert_tuples_by_name_attrmap(indesc, outdesc, attrMap);
    }
    MemoryContextSwitchTo(oldcontext);
    resultRelInfo.ri_RootToChildMapValid = true;
  }
  return resultRelInfo.ri_RootToChildMap;
}

/** Return a bitmap representing columns being inserted */
export function ExecGetInsertedCols(relinfo: ResultRelInfo, estate: EState): Bitmapset {
  const perminfo: RTEPermissionInfo = GetResultRTEPermissionInfo(relinfo, estate);
  if (perminfo === null) {
    return null;
  }
  // Map the columns to child's attribute numbers if needed.
  if (relinfo.ri_RootResultRelInfo) {
    const map: TupleConversionMap = ExecGetRootToChildMap(relinfo, estate);
    if (map) {
      return execute_attr_map_cols(map.attrMap, perminfo.insertedCols);
    }
  }
  return perminfo.insertedCols;
}

/** Return a bitmap representing columns being updated */
export function ExecGetUpdatedCols(relinfo: ResultRelInfo, estate: EState): Bitmapset {
  const perminfo: RTEPermissionInfo = GetResultRTEPermissionInfo(relinfo, estate);
  if (perminfo === null) {
    return null;
  }
  // Map the columns to child's attribute numbers if needed.
  if (relinfo.ri_RootResultRelInfo) {
    const map: TupleConversionMap = ExecGetRootToChildMap(relinfo, estate);
    if (map) {
      return execute_attr_map_cols(map.attrMap, perminfo.updatedCols);
    }
  }
  return perminfo.updatedCols;
}

/** Return a bitmap representing generated columns being updated */
export function ExecGetExtraUpdatedCols(relinfo: ResultRelInfo, estate: EState): Bitmapset {
  // Compute the info if we didn't already
  if (!relinfo.ri_extraUpdatedCols_valid) {
    ExecInitGenerated(relinfo, estate, CMD_UPDATE);
  }
  return relinfo.ri_extraUpdatedCols;
}

/**
 * Return columns being updated, including generated columns
 *
 * The bitmap is allocated in per-tuple memory context. It's up to the caller to
 * copy it into a different context with the appropriate lifespan, if needed.
 */
export function ExecGetAllUpdatedCols(relinfo: ResultRelInfo, estate: EState): Bitmapset {
  let ret: Bitmapset = null;
  let oldcxt: MemoryContextData = null;
  oldcxt = MemoryContextSwitchTo((estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
  ret = bms_union(ExecGetUpdatedCols(relinfo, estate), ExecGetExtraUpdatedCols(relinfo, estate));
  MemoryContextSwitchTo(oldcxt);
  return ret;
}

/**
 * GetResultRTEPermissionInfo
 *   Looks up RTEPermissionInfo for ExecGet*Cols() routines
 */
export function GetResultRTEPermissionInfo(relinfo: ResultRelInfo, estate: EState): RTEPermissionInfo {
  let rti: Index = 0;
  let rte: RangeTblEntry = null;
  let perminfo: RTEPermissionInfo = null;
  if (relinfo.ri_RootResultRelInfo) {
    // For inheritance child result relations (a partition routing target
    // of an INSERT or a child UPDATE target), this returns the root
    // parent's RTE to fetch the RTEPermissionInfo because that's the only
    // one that has one assigned.
    rti = relinfo.ri_RootResultRelInfo.ri_RangeTableIndex;
  } else if (relinfo.ri_RangeTableIndex !== 0) {
    // Non-child result relation should have their own RTEPermissionInfo.
    rti = relinfo.ri_RangeTableIndex;
  } else {
    // The relation isn't in the range table and it isn't a partition
    // routing target.  This ResultRelInfo must've been created only for
    // firing triggers and the relation is not being inserted into.  (See
    // ExecGetTriggerResultRel.)
    rti = 0;
  }
  if (rti > 0) {
    rte = exec_rt_fetch(rti, estate);
    perminfo = getRTEPermissionInfo(estate.es_rteperminfos, rte);
  }
  return perminfo;
}

/**
 * ExecGetResultRelCheckAsUser
 *   Returns the user to modify passed-in result relation as
 *
 * The user is chosen by looking up the relation's or, if a child table, its
 * root parent's RTEPermissionInfo.
 */
export function ExecGetResultRelCheckAsUser(relInfo: ResultRelInfo, estate: EState): Oid {
  const perminfo: RTEPermissionInfo = GetResultRTEPermissionInfo(relInfo, estate);
  // XXX - maybe ok to return GetUserId() in this case?
  if (perminfo === null) {
    throw elog(21, $c, 1521, 'ExecGetResultRelCheckAsUser')("no RTEPermissionInfo found for result relation with OID %u", relInfo.ri_RelationDesc.rd_id);
  }
  return perminfo.checkAsUser ? perminfo.checkAsUser : GetUserId();
}

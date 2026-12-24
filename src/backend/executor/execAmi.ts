// execAmi.c
//   miscellaneous executor access method routines
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/executor/execAmi.c
import { GetIndexAmRoutineByAmId } from '../access/index/amapi.ts';
import { ReScanExprContext, UpdateChangedParamSet } from './execUtils.ts';
import { InstrEndLoop } from './instrument.ts';
import { ExecReScanAgg } from './nodeAgg.ts';
import { ExecReScanAppend } from './nodeAppend.ts';
import { ExecReScanBitmapAnd } from './nodeBitmapAnd.ts';
import { ExecReScanBitmapHeapScan } from './nodeBitmapHeapscan.ts';
import { ExecReScanBitmapIndexScan } from './nodeBitmapIndexscan.ts';
import { ExecReScanBitmapOr } from './nodeBitmapOr.ts';
import { ExecReScanCteScan } from './nodeCtescan.ts';
import { ExecCustomMarkPos, ExecCustomRestrPos, ExecReScanCustomScan } from './nodeCustom.ts';
import { ExecReScanForeignScan } from './nodeForeignscan.ts';
import { ExecReScanFunctionScan } from './nodeFunctionscan.ts';
import { ExecReScanGather } from './nodeGather.ts';
import { ExecReScanGatherMerge } from './nodeGatherMerge.ts';
import { ExecReScanGroup } from './nodeGroup.ts';
import { ExecReScanHash } from './nodeHash.ts';
import { ExecReScanHashJoin } from './nodeHashjoin.ts';
import { ExecReScanIncrementalSort } from './nodeIncrementalSort.ts';
import { ExecIndexOnlyMarkPos, ExecIndexOnlyRestrPos, ExecReScanIndexOnlyScan } from './nodeIndexonlyscan.ts';
import { ExecIndexMarkPos, ExecIndexRestrPos, ExecReScanIndexScan } from './nodeIndexscan.ts';
import { ExecReScanLimit } from './nodeLimit.ts';
import { ExecReScanLockRows } from './nodeLockRows.ts';
import { ExecMaterialMarkPos, ExecMaterialRestrPos, ExecReScanMaterial } from './nodeMaterial.ts';
import { ExecReScanMemoize } from './nodeMemoize.ts';
import { ExecReScanMergeAppend } from './nodeMergeAppend.ts';
import { ExecReScanMergeJoin } from './nodeMergejoin.ts';
import { ExecReScanModifyTable } from './nodeModifyTable.ts';
import { ExecReScanNamedTuplestoreScan } from './nodeNamedtuplestorescan.ts';
import { ExecReScanNestLoop } from './nodeNestloop.ts';
import { ExecReScanProjectSet } from './nodeProjectSet.ts';
import { ExecReScanRecursiveUnion } from './nodeRecursiveunion.ts';
import { ExecReScanResult, ExecResultMarkPos, ExecResultRestrPos } from './nodeResult.ts';
import { ExecReScanSampleScan } from './nodeSamplescan.ts';
import { ExecReScanSeqScan } from './nodeSeqscan.ts';
import { ExecReScanSetOp } from './nodeSetOp.ts';
import { ExecReScanSort, ExecSortMarkPos, ExecSortRestrPos } from './nodeSort.ts';
import { ExecReScanSetParamPlan } from './nodeSubplan.ts';
import { ExecReScanSubqueryScan } from './nodeSubqueryscan.ts';
import { ExecReScanTableFuncScan } from './nodeTableFuncscan.ts';
import { ExecReScanTidRangeScan } from './nodeTidrangescan.ts';
import { ExecReScanTidScan } from './nodeTidscan.ts';
import { ExecReScanUnique } from './nodeUnique.ts';
import { ExecReScanValuesScan } from './nodeValuesscan.ts';
import { ExecReScanWindowAgg } from './nodeWindowAgg.ts';
import { ExecReScanWorkTableScan } from './nodeWorktablescan.ts';
import { bms_free } from '../nodes/bitmapset.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../utils/cache/syscache.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { RELOID } from '../../include/catalog/syscache_ids.ts';
import { CUSTOMPATH_SUPPORT_BACKWARD_SCAN, CUSTOMPATH_SUPPORT_MARK_RESTORE } from '../../include/nodes/extensible.ts';
import { T_AggState, T_Append, T_AppendState, T_BitmapAndState, T_BitmapHeapScanState, T_BitmapIndexScanState, T_BitmapOrState, T_CteScan, T_CteScanState, T_CustomScan, T_CustomScanState, T_ForeignScanState, T_FunctionScan, T_FunctionScanState, T_Gather, T_GatherMergeState, T_GatherState, T_GroupResultPath, T_GroupState, T_HashJoinState, T_HashState, T_IncrementalSort, T_IncrementalSortState, T_IndexOnlyScan, T_IndexOnlyScanState, T_IndexScan, T_IndexScanState, T_Limit, T_LimitState, T_LockRows, T_LockRowsState, T_Material, T_MaterialState, T_MemoizeState, T_MergeAppend, T_MergeAppendState, T_MergeJoinState, T_MinMaxAggPath, T_ModifyTableState, T_NamedTuplestoreScan, T_NamedTuplestoreScanState, T_NestLoopState, T_ProjectSetState, T_ProjectionPath, T_RecursiveUnionState, T_Result, T_ResultState, T_SampleScan, T_SampleScanState, T_SeqScan, T_SeqScanState, T_SetOpState, T_Sort, T_SortState, T_SubqueryScan, T_SubqueryScanState, T_TableFuncScan, T_TableFuncScanState, T_TidRangeScan, T_TidRangeScanState, T_TidScan, T_TidScanState, T_UniqueState, T_ValuesScan, T_ValuesScanState, T_WindowAggState, T_WorkTableScan, T_WorkTableScanState } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import type { IndexAmRoutine } from '../../include/access/amapi.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { AggState, AppendState, BitmapAndState, BitmapHeapScanState, BitmapIndexScanState, BitmapOrState, CteScanState, CustomScanState, ForeignScanState, FunctionScanState, GatherMergeState, GatherState, GroupState, HashJoinState, HashState, IncrementalSortState, IndexOnlyScanState, IndexScanState, LimitState, LockRowsState, MaterialState, MemoizeState, MergeAppendState, MergeJoinState, ModifyTableState, NamedTuplestoreScanState, NestLoopState, PlanState, ProjectSetState, RecursiveUnionState, ResultState, SampleScanState, SeqScanState, SetOpState, SortState, SubPlanState, SubqueryScanState, TableFuncScanState, TidRangeScanState, TidScanState, UniqueState, ValuesScanState, WindowAggState, WorkTableScanState } from '../../include/nodes/execnodes.ts';
import type { Node, NodeTag } from '../../include/nodes/nodes.ts';
import type { AppendPath, CustomPath, IndexPath, MergeAppendPath, Path, ProjectionPath } from '../../include/nodes/pathnodes.ts';
import type { ForEachState } from '../../include/nodes/pg_list.ts';
import type { Append, CustomScan, IndexOnlyScan, IndexScan, Plan, SubqueryScan } from '../../include/nodes/plannodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'execAmi.c';

/**
 * ExecReScan
 *   Reset a plan node so that its output can be re-scanned.
 *
 * Note that if the plan node has parameters that have changed value,
 * the output might be different from last time.
 */
export function ExecReScan(node: PlanState): void {
  // If collecting timing stats, update them
  if (node.instrument) {
    InstrEndLoop(node.instrument);
  }
  // If we have changed parameters, propagate that info.
  //
  // Note: ExecReScanSetParamPlan() can add bits to node->chgParam,
  // corresponding to the output param(s) that the InitPlan will update.
  // Since we make only one pass over the list, that means that an InitPlan
  // can depend on the output param(s) of a sibling InitPlan only if that
  // sibling appears earlier in the list.  This is workable for now given
  // the limited ways in which one InitPlan could depend on another, but
  // eventually we might need to work harder (or else make the planner
  // enlarge the extParam/allParam sets to include the params of depended-on
  // InitPlans).
  if (node.chgParam !== null) {
    let l: ListCell = null;
    for (let l__state = { l: node.initPlan, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const sstate: SubPlanState = l.ptr_value;
      const splan: PlanState = sstate.planstate;
      if (splan.plan.extParam !== null) {
        // don't care about child
        // local Params
        UpdateChangedParamSet(splan, node.chgParam);
      }
      if (splan.chgParam !== null) {
        ExecReScanSetParamPlan(sstate, node);
      }
    }
    for (let l__state = { l: node.subPlan, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const sstate: SubPlanState = l.ptr_value;
      const splan: PlanState = sstate.planstate;
      if (splan.plan.extParam !== null) {
        UpdateChangedParamSet(splan, node.chgParam);
      }
      // Mark the hash table stale.  This is tracked per SubPlanState,
      // since several of them can share one subplan PlanState.
      if (splan.chgParam !== null) {
        sstate.hashtablestale = true;
      }
    }
    // Well. Now set chgParam for child trees.
    if (node.lefttree !== null) {
      UpdateChangedParamSet(node.lefttree, node.chgParam);
    }
    if (node.righttree !== null) {
      UpdateChangedParamSet(node.righttree, node.chgParam);
    }
  }
  // Call expression callbacks
  if (node.ps_ExprContext) {
    ReScanExprContext(node.ps_ExprContext);
  }
  // And do node-type-specific processing
  switch ((node as any as Node).type) {
    case T_ResultState:
      ExecReScanResult(node as any as ResultState);
      break;
    case T_ProjectSetState:
      ExecReScanProjectSet(node as any as ProjectSetState);
      break;
    case T_ModifyTableState:
      ExecReScanModifyTable(node as any as ModifyTableState);
      break;
    case T_AppendState:
      ExecReScanAppend(node as any as AppendState);
      break;
    case T_MergeAppendState:
      ExecReScanMergeAppend(node as any as MergeAppendState);
      break;
    case T_RecursiveUnionState:
      ExecReScanRecursiveUnion(node as any as RecursiveUnionState);
      break;
    case T_BitmapAndState:
      ExecReScanBitmapAnd(node as any as BitmapAndState);
      break;
    case T_BitmapOrState:
      ExecReScanBitmapOr(node as any as BitmapOrState);
      break;
    case T_SeqScanState:
      ExecReScanSeqScan(node as any as SeqScanState);
      break;
    case T_SampleScanState:
      ExecReScanSampleScan(node as any as SampleScanState);
      break;
    case T_GatherState:
      ExecReScanGather(node as any as GatherState);
      break;
    case T_GatherMergeState:
      ExecReScanGatherMerge(node as any as GatherMergeState);
      break;
    case T_IndexScanState:
      ExecReScanIndexScan(node as any as IndexScanState);
      break;
    case T_IndexOnlyScanState:
      ExecReScanIndexOnlyScan(node as any as IndexOnlyScanState);
      break;
    case T_BitmapIndexScanState:
      ExecReScanBitmapIndexScan(node as any as BitmapIndexScanState);
      break;
    case T_BitmapHeapScanState:
      ExecReScanBitmapHeapScan(node as any as BitmapHeapScanState);
      break;
    case T_TidScanState:
      ExecReScanTidScan(node as any as TidScanState);
      break;
    case T_TidRangeScanState:
      ExecReScanTidRangeScan(node as any as TidRangeScanState);
      break;
    case T_SubqueryScanState:
      ExecReScanSubqueryScan(node as any as SubqueryScanState);
      break;
    case T_FunctionScanState:
      ExecReScanFunctionScan(node as any as FunctionScanState);
      break;
    case T_TableFuncScanState:
      ExecReScanTableFuncScan(node as any as TableFuncScanState);
      break;
    case T_ValuesScanState:
      ExecReScanValuesScan(node as any as ValuesScanState);
      break;
    case T_CteScanState:
      ExecReScanCteScan(node as any as CteScanState);
      break;
    case T_NamedTuplestoreScanState:
      ExecReScanNamedTuplestoreScan(node as any as NamedTuplestoreScanState);
      break;
    case T_WorkTableScanState:
      ExecReScanWorkTableScan(node as any as WorkTableScanState);
      break;
    case T_ForeignScanState:
      ExecReScanForeignScan(node as any as ForeignScanState);
      break;
    case T_CustomScanState:
      ExecReScanCustomScan(node as any as CustomScanState);
      break;
    case T_NestLoopState:
      ExecReScanNestLoop(node as any as NestLoopState);
      break;
    case T_MergeJoinState:
      ExecReScanMergeJoin(node as any as MergeJoinState);
      break;
    case T_HashJoinState:
      ExecReScanHashJoin(node as any as HashJoinState);
      break;
    case T_MaterialState:
      ExecReScanMaterial(node as any as MaterialState);
      break;
    case T_MemoizeState:
      ExecReScanMemoize(node as any as MemoizeState);
      break;
    case T_SortState:
      ExecReScanSort(node as any as SortState);
      break;
    case T_IncrementalSortState:
      ExecReScanIncrementalSort(node as any as IncrementalSortState);
      break;
    case T_GroupState:
      ExecReScanGroup(node as any as GroupState);
      break;
    case T_AggState:
      ExecReScanAgg(node as any as AggState);
      break;
    case T_WindowAggState:
      ExecReScanWindowAgg(node as any as WindowAggState);
      break;
    case T_UniqueState:
      ExecReScanUnique(node as any as UniqueState);
      break;
    case T_HashState:
      ExecReScanHash(node as any as HashState);
      break;
    case T_SetOpState:
      ExecReScanSetOp(node as any as SetOpState);
      break;
    case T_LockRowsState:
      ExecReScanLockRows(node as any as LockRowsState);
      break;
    case T_LimitState:
      ExecReScanLimit(node as any as LimitState);
      break;
    default:
      throw elog(21, $c, 310, 'ExecReScan')("unrecognized node type: %d", (node as any as Node).type | 0);
      break;
  }
  if (node.chgParam !== null) {
    bms_free(node.chgParam);
    node.chgParam = null;
  }
}

/**
 * ExecMarkPos
 *
 * Marks the current scan position.
 *
 * NOTE: mark/restore capability is currently needed only for plan nodes
 * that are the immediate inner child of a MergeJoin node.  Since MergeJoin
 * requires sorted input, there is never any need to support mark/restore in
 * node types that cannot produce sorted output.  There are some cases in
 * which a node can pass through sorted data from its child; if we don't
 * implement mark/restore for such a node type, the planner compensates by
 * inserting a Material node above that node.
 */
export function ExecMarkPos(node: PlanState): void {
  switch ((node as any as Node).type) {
    case T_IndexScanState:
      ExecIndexMarkPos(node as any as IndexScanState);
      break;
    case T_IndexOnlyScanState:
      ExecIndexOnlyMarkPos(node as any as IndexOnlyScanState);
      break;
    case T_CustomScanState:
      ExecCustomMarkPos(node as any as CustomScanState);
      break;
    case T_MaterialState:
      ExecMaterialMarkPos(node as any as MaterialState);
      break;
    case T_SortState:
      ExecSortMarkPos(node as any as SortState);
      break;
    case T_ResultState:
      ExecResultMarkPos(node as any as ResultState);
      break;
    default:
      // don't make hard error unless caller asks to restore...
      elog(13, $c, 365, 'ExecMarkPos')?.("unrecognized node type: %d", (node as any as Node).type | 0);
      break;
  }
}

/**
 * ExecRestrPos
 *
 * restores the scan position previously saved with ExecMarkPos()
 *
 * NOTE: the semantics of this are that the first ExecProcNode following
 * the restore operation will yield the same tuple as the first one following
 * the mark operation.  It is unspecified what happens to the plan node's
 * result TupleTableSlot.  (In most cases the result slot is unchanged by
 * a restore, but the node may choose to clear it or to load it with the
 * restored-to tuple.)  Hence the caller should discard any previously
 * returned TupleTableSlot after doing a restore.
 */
export function ExecRestrPos(node: PlanState): void {
  switch ((node as any as Node).type) {
    case T_IndexScanState:
      ExecIndexRestrPos(node as any as IndexScanState);
      break;
    case T_IndexOnlyScanState:
      ExecIndexOnlyRestrPos(node as any as IndexOnlyScanState);
      break;
    case T_CustomScanState:
      ExecCustomRestrPos(node as any as CustomScanState);
      break;
    case T_MaterialState:
      ExecMaterialRestrPos(node as any as MaterialState);
      break;
    case T_SortState:
      ExecSortRestrPos(node as any as SortState);
      break;
    case T_ResultState:
      ExecResultRestrPos(node as any as ResultState);
      break;
    default:
      throw elog(21, $c, 413, 'ExecRestrPos')("unrecognized node type: %d", (node as any as Node).type | 0);
      break;
  }
}

/**
 * ExecSupportsMarkRestore - does a Path support mark/restore?
 *
 * This is used during planning and so must accept a Path, not a Plan.
 * We keep it here to be adjacent to the routines above, which also must
 * know which plan types support mark/restore.
 */
export function ExecSupportsMarkRestore(pathnode: Path): boolean {
  // For consistency with the routines above, we do not examine the nodeTag
  // but rather the pathtype, which is the Plan node type the Path would
  // produce.
  switch (pathnode.pathtype) {
    case T_IndexScan:
    case T_IndexOnlyScan:
      // Not all index types support mark/restore.
      return (pathnode as any as IndexPath).indexinfo.amcanmarkpos;
    case T_Material:
    case T_Sort:
      return true;
    case T_CustomScan:
      if ((pathnode as any as CustomPath).flags & CUSTOMPATH_SUPPORT_MARK_RESTORE) {
        return true;
      }
      return false;
    case T_Result:
      // Result supports mark/restore iff it has a child plan that does.
      //
      // We have to be careful here because there is more than one Path
      // type that can produce a Result plan node.
      if ((pathnode as any as Node).type === T_ProjectionPath) {
        return ExecSupportsMarkRestore((pathnode as any as ProjectionPath).subpath);
      } else if ((pathnode as any as Node).type === T_MinMaxAggPath) {
        return false; // childless Result
      } else if ((pathnode as any as Node).type === T_GroupResultPath) {
        return false; // childless Result
      } else {
        // Simple RTE_RESULT base relation
        return false; // childless Result
      }
    case T_Append:
      {
        const appendPath: AppendPath = pathnode as any as AppendPath;
        // If there's exactly one child, then there will be no Append
        // in the final plan, so we can handle mark/restore if the
        // child plan node can.
        if (list_length(appendPath.subpaths) === 1) {
          return ExecSupportsMarkRestore(list_nth_cell(appendPath.subpaths, 0).ptr_value);
        }
        // Otherwise, Append can't handle it
        return false;
      }
    case T_MergeAppend:
      {
        const mapath: MergeAppendPath = pathnode as any as MergeAppendPath;
        // Like the Append case above, single-subpath MergeAppends
        // won't be in the final plan, so just return the child's
        // mark/restore ability.
        if (list_length(mapath.subpaths) === 1) {
          return ExecSupportsMarkRestore(list_nth_cell(mapath.subpaths, 0).ptr_value);
        }
        // Otherwise, MergeAppend can't handle it
        return false;
      }
    default:
      break;
  }
  return false;
}

/**
 * ExecSupportsBackwardScan - does a plan type support backwards scanning?
 *
 * Ideally, all plan types would support backwards scan, but that seems
 * unlikely to happen soon.  In some cases, a plan node passes the backwards
 * scan down to its children, and so supports backwards scan only if its
 * children do.  Therefore, this routine must be passed a complete plan tree.
 */
export function ExecSupportsBackwardScan(node: Plan): boolean {
  if (node === null) {
    return false;
  }
  // Parallel-aware nodes return a subset of the tuples in each worker, and
  // in general we can't expect to have enough bookkeeping state to know
  // which ones we returned in this worker as opposed to some other worker.
  if (node.parallel_aware) {
    return false;
  }
  switch ((node as any as Node).type) {
    case T_Result:
      if (node.lefttree !== null) {
        return ExecSupportsBackwardScan(node.lefttree);
      } else {
        return false;
      }
    case T_Append:
      {
        let l: ListCell = null;
        // With async, tuples may be interleaved, so can't back up.
        if ((node as any as Append).nasyncplans > 0) {
          return false;
        }
        for (let l__state = { l: (node as any as Append).appendplans, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          if (!ExecSupportsBackwardScan(l.ptr_value)) {
            return false;
          }
        }
        // need not check tlist because Append doesn't evaluate it
        return true;
      }
    case T_SampleScan:
      // Simplify life for tablesample methods by disallowing this
      return false;
    case T_Gather:
      return false;
    case T_IndexScan:
      return IndexSupportsBackwardScan((node as any as IndexScan).indexid);
    case T_IndexOnlyScan:
      return IndexSupportsBackwardScan((node as any as IndexOnlyScan).indexid);
    case T_SubqueryScan:
      return ExecSupportsBackwardScan((node as any as SubqueryScan).subplan);
    case T_CustomScan:
      if ((node as any as CustomScan).flags & CUSTOMPATH_SUPPORT_BACKWARD_SCAN) {
        return true;
      }
      return false;
    case T_SeqScan:
    case T_TidScan:
    case T_TidRangeScan:
    case T_FunctionScan:
    case T_ValuesScan:
    case T_CteScan:
    case T_Material:
    case T_Sort:
      // these don't evaluate tlist
      return true;
    case T_IncrementalSort:
      // Unlike full sort, incremental sort keeps only a single group of
      // tuples in memory, so it can't scan backwards.
      return false;
    case T_LockRows:
    case T_Limit:
      return ExecSupportsBackwardScan(node.lefttree);
    default:
      return false;
  }
}

/**
 * An IndexScan or IndexOnlyScan node supports backward scan only if the
 * index's AM does.
 */
export function IndexSupportsBackwardScan(indexid: Oid): boolean {
  let result: boolean = false;
  let ht_idxrel: HeapTupleData = null;
  let idxrelrec: FormData_pg_class = null;
  let amroutine: IndexAmRoutine = null;
  // Fetch the pg_class tuple of the index relation
  ht_idxrel = SearchSysCache1(RELOID, ObjectIdGetDatum(indexid));
  if (ht_idxrel === null) {
    throw elog(21, $c, 621, 'IndexSupportsBackwardScan')("cache lookup failed for relation %u", indexid);
  }
  idxrelrec = FormData_pg_class.of(GETSTRUCT(ht_idxrel));
  // Fetch the index AM's API struct
  amroutine = GetIndexAmRoutineByAmId(idxrelrec.relam, false);
  result = amroutine.amcanbackward;
  ReleaseSysCache(ht_idxrel);
  return result;
}

/**
 * ExecMaterializesOutput - does a plan type materialize its output?
 *
 * Returns true if the plan node type is one that automatically materializes
 * its output (typically by keeping it in a tuplestore).  For such plans,
 * a rescan without any parameter change will have zero startup cost and
 * very low per-tuple cost.
 */
export function ExecMaterializesOutput(plantype: NodeTag): boolean {
  switch (plantype) {
    case T_Material:
    case T_FunctionScan:
    case T_TableFuncScan:
    case T_CteScan:
    case T_NamedTuplestoreScan:
    case T_WorkTableScan:
    case T_Sort:
      return true;
    default:
      break;
  }
  return false;
}

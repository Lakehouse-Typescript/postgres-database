// execProcnode.c
//  contains dispatch functions which call the appropriate "initialize",
//  "get a tuple", and "cleanup" routines for the given node type.
//  If the node has children, then it will presumably call ExecInitNode,
//  ExecProcNode, or ExecEndNode on its subnodes and do the appropriate
//  processing.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/execProcnode.c
import { ExecReScan } from './execAmi.ts';
import { ExecProcNodeInstr, InstrAllocNode, InstrStartNode, InstrStopNode } from './instrument.ts';
import { ExecEndAgg, ExecInitAgg } from './nodeAgg.ts';
import { ExecEndAppend, ExecInitAppend } from './nodeAppend.ts';
import { ExecEndBitmapAnd, ExecInitBitmapAnd, MultiExecBitmapAnd } from './nodeBitmapAnd.ts';
import { ExecEndBitmapHeapScan, ExecInitBitmapHeapScan } from './nodeBitmapHeapscan.ts';
import { ExecEndBitmapIndexScan, ExecInitBitmapIndexScan, MultiExecBitmapIndexScan } from './nodeBitmapIndexscan.ts';
import { ExecEndBitmapOr, ExecInitBitmapOr, MultiExecBitmapOr } from './nodeBitmapOr.ts';
import { ExecEndCteScan, ExecInitCteScan } from './nodeCtescan.ts';
import { ExecEndCustomScan, ExecInitCustomScan, ExecShutdownCustomScan } from './nodeCustom.ts';
import { ExecEndForeignScan, ExecInitForeignScan, ExecShutdownForeignScan } from './nodeForeignscan.ts';
import { ExecEndFunctionScan, ExecInitFunctionScan } from './nodeFunctionscan.ts';
import { ExecEndGather, ExecInitGather, ExecShutdownGather } from './nodeGather.ts';
import { ExecEndGatherMerge, ExecInitGatherMerge, ExecShutdownGatherMerge } from './nodeGatherMerge.ts';
import { ExecEndGroup, ExecInitGroup } from './nodeGroup.ts';
import { ExecEndHash, ExecInitHash, ExecShutdownHash, MultiExecHash } from './nodeHash.ts';
import { ExecEndHashJoin, ExecInitHashJoin, ExecShutdownHashJoin } from './nodeHashjoin.ts';
import { ExecEndIncrementalSort, ExecInitIncrementalSort } from './nodeIncrementalSort.ts';
import { ExecEndIndexOnlyScan, ExecInitIndexOnlyScan } from './nodeIndexonlyscan.ts';
import { ExecEndIndexScan, ExecInitIndexScan } from './nodeIndexscan.ts';
import { ExecEndLimit, ExecInitLimit } from './nodeLimit.ts';
import { ExecEndLockRows, ExecInitLockRows } from './nodeLockRows.ts';
import { ExecEndMaterial, ExecInitMaterial } from './nodeMaterial.ts';
import { ExecEndMemoize, ExecInitMemoize } from './nodeMemoize.ts';
import { ExecEndMergeAppend, ExecInitMergeAppend } from './nodeMergeAppend.ts';
import { ExecEndMergeJoin, ExecInitMergeJoin } from './nodeMergejoin.ts';
import { ExecEndModifyTable, ExecInitModifyTable } from './nodeModifyTable.ts';
import { ExecInitNamedTuplestoreScan } from './nodeNamedtuplestorescan.ts';
import { ExecEndNestLoop, ExecInitNestLoop } from './nodeNestloop.ts';
import { ExecEndProjectSet, ExecInitProjectSet } from './nodeProjectSet.ts';
import { ExecEndRecursiveUnion, ExecInitRecursiveUnion } from './nodeRecursiveunion.ts';
import { ExecEndResult, ExecInitResult } from './nodeResult.ts';
import { ExecEndSampleScan, ExecInitSampleScan } from './nodeSamplescan.ts';
import { ExecEndSeqScan, ExecInitSeqScan } from './nodeSeqscan.ts';
import { ExecEndSetOp, ExecInitSetOp } from './nodeSetOp.ts';
import { ExecEndSort, ExecInitSort } from './nodeSort.ts';
import { ExecInitSubPlan } from './nodeSubplan.ts';
import { ExecEndSubqueryScan, ExecInitSubqueryScan } from './nodeSubqueryscan.ts';
import { ExecEndTableFuncScan, ExecInitTableFuncScan } from './nodeTableFuncscan.ts';
import { ExecEndTidRangeScan, ExecInitTidRangeScan } from './nodeTidrangescan.ts';
import { ExecEndTidScan, ExecInitTidScan } from './nodeTidscan.ts';
import { ExecEndUnique, ExecInitUnique } from './nodeUnique.ts';
import { ExecInitValuesScan } from './nodeValuesscan.ts';
import { ExecEndWindowAgg, ExecInitWindowAgg } from './nodeWindowAgg.ts';
import { ExecInitWorkTableScan } from './nodeWorktablescan.ts';
import { bms_free } from '../nodes/bitmapset.ts';
import { lappend } from '../nodes/list.ts';
import { planstate_tree_walker_impl } from '../nodes/nodeFuncs.ts';
import { T_Agg, T_AggState, T_Append, T_AppendState, T_BitmapAnd, T_BitmapAndState, T_BitmapHeapScan, T_BitmapHeapScanState, T_BitmapIndexScan, T_BitmapIndexScanState, T_BitmapOr, T_BitmapOrState, T_CteScan, T_CteScanState, T_CustomScan, T_CustomScanState, T_ForeignScan, T_ForeignScanState, T_FunctionScan, T_FunctionScanState, T_Gather, T_GatherMerge, T_GatherMergeState, T_GatherState, T_Group, T_GroupState, T_Hash, T_HashJoin, T_HashJoinState, T_HashState, T_IncrementalSort, T_IncrementalSortState, T_IndexOnlyScan, T_IndexOnlyScanState, T_IndexScan, T_IndexScanState, T_Limit, T_LimitState, T_LockRows, T_LockRowsState, T_Material, T_MaterialState, T_Memoize, T_MemoizeState, T_MergeAppend, T_MergeAppendState, T_MergeJoin, T_MergeJoinState, T_ModifyTable, T_ModifyTableState, T_NamedTuplestoreScan, T_NamedTuplestoreScanState, T_NestLoop, T_NestLoopState, T_ProjectSet, T_ProjectSetState, T_RecursiveUnion, T_RecursiveUnionState, T_Result, T_ResultState, T_SampleScan, T_SampleScanState, T_SeqScan, T_SeqScanState, T_SetOp, T_SetOpState, T_Sort, T_SortState, T_SubqueryScan, T_SubqueryScanState, T_TableFuncScan, T_TableFuncScanState, T_TidRangeScan, T_TidRangeScanState, T_TidScan, T_TidScanState, T_Unique, T_UniqueState, T_ValuesScan, T_ValuesScanState, T_WindowAgg, T_WindowAggState, T_WorkTableScan, T_WorkTableScanState } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { elog } from '../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { AggState, AppendState, BitmapAndState, BitmapHeapScanState, BitmapIndexScanState, BitmapOrState, CteScanState, CustomScanState, EState, ExecProcNodeMtd, ForeignScanState, FunctionScanState, GatherMergeState, GatherState, GroupState, HashJoinState, HashState, IncrementalSortState, IndexOnlyScanState, IndexScanState, LimitState, LockRowsState, MaterialState, MemoizeState, MergeAppendState, MergeJoinState, ModifyTableState, NestLoopState, PlanState, ProjectSetState, RecursiveUnionState, ResultState, SampleScanState, SeqScanState, SetOpState, SortState, SubPlanState, SubqueryScanState, TableFuncScanState, TidRangeScanState, TidScanState, UniqueState, WindowAggState } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Agg, Append, BitmapAnd, BitmapHeapScan, BitmapIndexScan, BitmapOr, CteScan, CustomScan, ForeignScan, FunctionScan, Gather, GatherMerge, Group, Hash, HashJoin, IncrementalSort, IndexOnlyScan, IndexScan, Limit, LockRows, Material, Memoize, MergeAppend, MergeJoin, ModifyTable, NamedTuplestoreScan, NestLoop, Plan, ProjectSet, RecursiveUnion, Result, SampleScan, SeqScan, SetOp, Sort, SubqueryScan, TableFuncScan, TidRangeScan, TidScan, Unique, ValuesScan, WindowAgg, WorkTableScan } from '../../include/nodes/plannodes.ts';
import type { SubPlan } from '../../include/nodes/primnodes.ts';

/** For error reports. */
const $c = 'execProcnode.c';

//  NOTES
//   This used to be three files.  It is now all combined into
//   one file so that it is easier to keep the dispatch routines
//   in sync when new nodes are added.
//
//  EXAMPLE
//   Suppose we want the age of the manager of the shoe department and
//   the number of employees in that department.  So we have the query:
//
//       select DEPT.no_emps, EMP.age
//       from DEPT, EMP
//       where EMP.name = DEPT.mgr and
//           DEPT.name = "shoe"
//
//   Suppose the planner gives us the following plan:
//
//           Nest Loop (DEPT.mgr = EMP.name)
//           /    \
//            /     \
//          Seq Scan    Seq Scan
//         DEPT      EMP
//       (name = "shoe")
//
//   ExecutorStart() is called first.
//   It calls InitPlan() which calls ExecInitNode() on
//   the root of the plan -- the nest loop node.
//
//   * ExecInitNode() notices that it is looking at a nest loop and
//   as the code below demonstrates, it calls ExecInitNestLoop().
//   Eventually this calls ExecInitNode() on the right and left subplans
//   and so forth until the entire plan is initialized.  The result
//   of ExecInitNode() is a plan state tree built with the same structure
//   as the underlying plan tree.
//
//   * Then when ExecutorRun() is called, it calls ExecutePlan() which calls
//   ExecProcNode() repeatedly on the top node of the plan state tree.
//   Each time this happens, ExecProcNode() will end up calling
//   ExecNestLoop(), which calls ExecProcNode() on its subplans.
//   Each of these subplans is a sequential scan so ExecSeqScan() is
//   called.  The slots returned by ExecSeqScan() may contain
//   tuples which contain the attributes ExecNestLoop() uses to
//   form the tuples it returns.
//
//   * Eventually ExecSeqScan() stops returning tuples and the nest
//   loop join ends.  Lastly, ExecutorEnd() calls ExecEndNode() which
//   calls ExecEndNestLoop() which in turn calls ExecEndNode() on
//   its subplans which result in ExecEndSeqScan().
//
//   This should show how the executor works by having
//   ExecInitNode(), ExecProcNode() and ExecEndNode() dispatch
//   their work to the appropriate node support routines which may
//   in turn call these routines themselves on their subplans.

/**
 *   ExecInitNode
 *
 *   Recursively initializes all the nodes in the plan tree rooted
 *   at 'node'.
 *
 *   Inputs:
 *     'node' is the current node of the plan produced by the query planner
 *     'estate' is the shared execution state for the plan tree
 *     'eflags' is a bitwise OR of flag bits described in executor.h
 *
 *   Returns a PlanState node corresponding to the given Plan node.
 */
export function ExecInitNode(node: Plan, estate: EState, eflags: number): PlanState {
  let result: PlanState = null;
  let subps: List = null;
  let l: ListCell = null;
  // do nothing when we get to the end of a leaf on tree.
  if (node === null) {
    return null;
  }
  // Make sure there's enough stack available. Need to check here, in
  // addition to ExecProcNode() (via ExecProcNodeFirst()), to ensure the
  // stack isn't overrun while initializing the node tree.
  check_stack_depth();
  switch ((node as any as Node).type) {
    // control nodes
    case T_Result:
      result = ExecInitResult(node as any as Result, estate, eflags);
      break;
    case T_ProjectSet:
      result = ExecInitProjectSet(node as any as ProjectSet, estate, eflags);
      break;
    case T_ModifyTable:
      result = ExecInitModifyTable(node as any as ModifyTable, estate, eflags);
      break;
    case T_Append:
      result = ExecInitAppend(node as any as Append, estate, eflags);
      break;
    case T_MergeAppend:
      result = ExecInitMergeAppend(node as any as MergeAppend, estate, eflags);
      break;
    case T_RecursiveUnion:
      result = ExecInitRecursiveUnion(node as any as RecursiveUnion, estate, eflags);
      break;
    case T_BitmapAnd:
      result = ExecInitBitmapAnd(node as any as BitmapAnd, estate, eflags);
      break;
    case T_BitmapOr:
      result = ExecInitBitmapOr(node as any as BitmapOr, estate, eflags);
      break;
    // scan nodes
    case T_SeqScan:
      result = ExecInitSeqScan(node as any as SeqScan, estate, eflags);
      break;
    case T_SampleScan:
      result = ExecInitSampleScan(node as any as SampleScan, estate, eflags);
      break;
    case T_IndexScan:
      result = ExecInitIndexScan(node as any as IndexScan, estate, eflags);
      break;
    case T_IndexOnlyScan:
      result = ExecInitIndexOnlyScan(node as any as IndexOnlyScan, estate, eflags);
      break;
    case T_BitmapIndexScan:
      result = ExecInitBitmapIndexScan(node as any as BitmapIndexScan, estate, eflags);
      break;
    case T_BitmapHeapScan:
      result = ExecInitBitmapHeapScan(node as any as BitmapHeapScan, estate, eflags);
      break;
    case T_TidScan:
      result = ExecInitTidScan(node as any as TidScan, estate, eflags);
      break;
    case T_TidRangeScan:
      result = ExecInitTidRangeScan(node as any as TidRangeScan, estate, eflags);
      break;
    case T_SubqueryScan:
      result = ExecInitSubqueryScan(node as any as SubqueryScan, estate, eflags);
      break;
    case T_FunctionScan:
      result = ExecInitFunctionScan(node as any as FunctionScan, estate, eflags);
      break;
    case T_TableFuncScan:
      result = ExecInitTableFuncScan(node as any as TableFuncScan, estate, eflags);
      break;
    case T_ValuesScan:
      result = ExecInitValuesScan(node as any as ValuesScan, estate, eflags);
      break;
    case T_CteScan:
      result = ExecInitCteScan(node as any as CteScan, estate, eflags);
      break;
    case T_NamedTuplestoreScan:
      result = ExecInitNamedTuplestoreScan(node as any as NamedTuplestoreScan, estate, eflags);
      break;
    case T_WorkTableScan:
      result = ExecInitWorkTableScan(node as any as WorkTableScan, estate, eflags);
      break;
    case T_ForeignScan:
      result = ExecInitForeignScan(node as any as ForeignScan, estate, eflags);
      break;
    case T_CustomScan:
      result = ExecInitCustomScan(node as any as CustomScan, estate, eflags);
      break;
    // join nodes
    case T_NestLoop:
      result = ExecInitNestLoop(node as any as NestLoop, estate, eflags);
      break;
    case T_MergeJoin:
      result = ExecInitMergeJoin(node as any as MergeJoin, estate, eflags);
      break;
    case T_HashJoin:
      result = ExecInitHashJoin(node as any as HashJoin, estate, eflags);
      break;
    // materialization nodes
    case T_Material:
      result = ExecInitMaterial(node as any as Material, estate, eflags);
      break;
    case T_Sort:
      result = ExecInitSort(node as any as Sort, estate, eflags);
      break;
    case T_IncrementalSort:
      result = ExecInitIncrementalSort(node as any as IncrementalSort, estate, eflags);
      break;
    case T_Memoize:
      result = ExecInitMemoize(node as any as Memoize, estate, eflags);
      break;
    case T_Group:
      result = ExecInitGroup(node as any as Group, estate, eflags);
      break;
    case T_Agg:
      result = ExecInitAgg(node as any as Agg, estate, eflags);
      break;
    case T_WindowAgg:
      result = ExecInitWindowAgg(node as any as WindowAgg, estate, eflags);
      break;
    case T_Unique:
      result = ExecInitUnique(node as any as Unique, estate, eflags);
      break;
    case T_Gather:
      result = ExecInitGather(node as any as Gather, estate, eflags);
      break;
    case T_GatherMerge:
      result = ExecInitGatherMerge(node as any as GatherMerge, estate, eflags);
      break;
    case T_Hash:
      result = ExecInitHash(node as any as Hash, estate, eflags);
      break;
    case T_SetOp:
      result = ExecInitSetOp(node as any as SetOp, estate, eflags);
      break;
    case T_LockRows:
      result = ExecInitLockRows(node as any as LockRows, estate, eflags);
      break;
    case T_Limit:
      result = ExecInitLimit(node as any as Limit, estate, eflags);
      break;
    default:
      throw elog(21, $c, 386, 'ExecInitNode')("unrecognized node type: %d", (node as any as Node).type | 0);
      result = null; // keep compiler quiet
      break;
  }
  ExecSetExecProcNode(result, result.ExecProcNode);
  // Initialize any initPlans present in this node.  The planner put them in
  // a separate list for us.
  //
  // The defining characteristic of initplans is that they don't have
  // arguments, so we don't need to evaluate them (in contrast to
  // ExecInitSubPlanExpr()).
  subps = null;
  for (let l__state = { l: node.initPlan, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const subplan: SubPlan = l.ptr_value;
    let sstate: SubPlanState = null;
    sstate = ExecInitSubPlan(subplan, result);
    subps = lappend(subps, sstate);
  }
  result.initPlan = subps;
  // Set up instrumentation for this node if requested
  if (estate.es_instrument) {
    result.instrument = InstrAllocNode(estate.es_instrument, result.async_capable);
  }
  return result;
}

/**
 * If a node wants to change its ExecProcNode function after ExecInitNode()
 * has finished, it should do so with this function.  That way any wrapper
 * functions can be reinstalled, without the node having to know how that
 * works.
 */
export function ExecSetExecProcNode(node: PlanState, function_: ExecProcNodeMtd): void {
  // Add a wrapper around the ExecProcNode callback that checks stack depth
  // during the first execution and maybe adds an instrumentation wrapper.
  // When the callback is changed after execution has already begun that
  // means we'll superfluously execute ExecProcNodeFirst, but that seems ok.
  node.ExecProcNodeReal = function_;
  node.ExecProcNode = ExecProcNodeFirst;
}

/**
 * ExecProcNode wrapper that performs some one-time checks, before calling
 * the relevant node method (possibly via an instrumentation wrapper).
 */
export function ExecProcNodeFirst(node: PlanState): TupleTableSlot {
  // Perform stack depth check during the first execution of the node.  We
  // only do so the first time round because it turns out to not be cheap on
  // some common architectures (eg. x86).  This relies on the assumption
  // that ExecProcNode calls for a given plan node will always be made at
  // roughly the same stack depth.
  check_stack_depth();
  // If instrumentation is required, change the wrapper to one that just
  // does instrumentation.  Otherwise we can dispense with all wrappers and
  // have ExecProcNode() directly call the relevant function from now on.
  if (node.instrument) {
    node.ExecProcNode = ExecProcNodeInstr;
  } else {
    node.ExecProcNode = node.ExecProcNodeReal;
  }
  return node.ExecProcNode(node);
}

/**
 *   MultiExecProcNode
 *
 *   Execute a node that doesn't return individual tuples
 *   (it might return a hashtable, bitmap, etc).  Caller should
 *   check it got back the expected kind of Node.
 *
 * This has essentially the same responsibilities as ExecProcNode,
 * but it does not do InstrStartNode/InstrStopNode (mainly because
 * it can't tell how many returned tuples to count).  Each per-node
 * function must provide its own instrumentation support.
 */
export function MultiExecProcNode(node: PlanState): Node {
  let result: Node = null;
  check_stack_depth();
  CHECK_FOR_INTERRUPTS();
  if (node.chgParam !== null) {
    // something changed
    ExecReScan(node); // let ReScan handle this
  }
  switch ((node as any as Node).type) {
    // Only node types that actually support multiexec will be listed
    case T_HashState:
      result = MultiExecHash(node as any as HashState);
      break;
    case T_BitmapIndexScanState:
      result = MultiExecBitmapIndexScan(node as any as BitmapIndexScanState);
      break;
    case T_BitmapAndState:
      result = MultiExecBitmapAnd(node as any as BitmapAndState);
      break;
    case T_BitmapOrState:
      result = MultiExecBitmapOr(node as any as BitmapOrState);
      break;
    default:
      throw elog(21, $c, 522, 'MultiExecProcNode')("unrecognized node type: %d", (node as any as Node).type | 0);
      result = null;
      break;
  }
  return result;
}

/**
 *   ExecEndNode
 *
 *   Recursively cleans up all the nodes in the plan rooted
 *   at 'node'.
 *
 *   After this operation, the query plan will not be able to be
 *   processed any further.  This should be called only after
 *   the query plan has been fully executed.
 */
export function ExecEndNode(node: PlanState): void {
  // do nothing when we get to the end of a leaf on tree.
  if (node === null) {
    return;
  }
  // Make sure there's enough stack available. Need to check here, in
  // addition to ExecProcNode() (via ExecProcNodeFirst()), because it's not
  // guaranteed that ExecProcNode() is reached for all nodes.
  check_stack_depth();
  if (node.chgParam !== null) {
    bms_free(node.chgParam);
    node.chgParam = null;
  }
  switch ((node as any as Node).type) {
    // control nodes
    case T_ResultState:
      ExecEndResult(node as any as ResultState);
      break;
    case T_ProjectSetState:
      ExecEndProjectSet(node as any as ProjectSetState);
      break;
    case T_ModifyTableState:
      ExecEndModifyTable(node as any as ModifyTableState);
      break;
    case T_AppendState:
      ExecEndAppend(node as any as AppendState);
      break;
    case T_MergeAppendState:
      ExecEndMergeAppend(node as any as MergeAppendState);
      break;
    case T_RecursiveUnionState:
      ExecEndRecursiveUnion(node as any as RecursiveUnionState);
      break;
    case T_BitmapAndState:
      ExecEndBitmapAnd(node as any as BitmapAndState);
      break;
    case T_BitmapOrState:
      ExecEndBitmapOr(node as any as BitmapOrState);
      break;
    // scan nodes
    case T_SeqScanState:
      ExecEndSeqScan(node as any as SeqScanState);
      break;
    case T_SampleScanState:
      ExecEndSampleScan(node as any as SampleScanState);
      break;
    case T_GatherState:
      ExecEndGather(node as any as GatherState);
      break;
    case T_GatherMergeState:
      ExecEndGatherMerge(node as any as GatherMergeState);
      break;
    case T_IndexScanState:
      ExecEndIndexScan(node as any as IndexScanState);
      break;
    case T_IndexOnlyScanState:
      ExecEndIndexOnlyScan(node as any as IndexOnlyScanState);
      break;
    case T_BitmapIndexScanState:
      ExecEndBitmapIndexScan(node as any as BitmapIndexScanState);
      break;
    case T_BitmapHeapScanState:
      ExecEndBitmapHeapScan(node as any as BitmapHeapScanState);
      break;
    case T_TidScanState:
      ExecEndTidScan(node as any as TidScanState);
      break;
    case T_TidRangeScanState:
      ExecEndTidRangeScan(node as any as TidRangeScanState);
      break;
    case T_SubqueryScanState:
      ExecEndSubqueryScan(node as any as SubqueryScanState);
      break;
    case T_FunctionScanState:
      ExecEndFunctionScan(node as any as FunctionScanState);
      break;
    case T_TableFuncScanState:
      ExecEndTableFuncScan(node as any as TableFuncScanState);
      break;
    case T_CteScanState:
      ExecEndCteScan(node as any as CteScanState);
      break;
    case T_ForeignScanState:
      ExecEndForeignScan(node as any as ForeignScanState);
      break;
    case T_CustomScanState:
      ExecEndCustomScan(node as any as CustomScanState);
      break;
    // join nodes
    case T_NestLoopState:
      ExecEndNestLoop(node as any as NestLoopState);
      break;
    case T_MergeJoinState:
      ExecEndMergeJoin(node as any as MergeJoinState);
      break;
    case T_HashJoinState:
      ExecEndHashJoin(node as any as HashJoinState);
      break;
    // materialization nodes
    case T_MaterialState:
      ExecEndMaterial(node as any as MaterialState);
      break;
    case T_SortState:
      ExecEndSort(node as any as SortState);
      break;
    case T_IncrementalSortState:
      ExecEndIncrementalSort(node as any as IncrementalSortState);
      break;
    case T_MemoizeState:
      ExecEndMemoize(node as any as MemoizeState);
      break;
    case T_GroupState:
      ExecEndGroup(node as any as GroupState);
      break;
    case T_AggState:
      ExecEndAgg(node as any as AggState);
      break;
    case T_WindowAggState:
      ExecEndWindowAgg(node as any as WindowAggState);
      break;
    case T_UniqueState:
      ExecEndUnique(node as any as UniqueState);
      break;
    case T_HashState:
      ExecEndHash(node as any as HashState);
      break;
    case T_SetOpState:
      ExecEndSetOp(node as any as SetOpState);
      break;
    case T_LockRowsState:
      ExecEndLockRows(node as any as LockRowsState);
      break;
    case T_LimitState:
      ExecEndLimit(node as any as LimitState);
      break;
    // No clean up actions for these nodes.
    case T_ValuesScanState:
    case T_NamedTuplestoreScanState:
    case T_WorkTableScanState:
      break;
    default:
      throw elog(21, $c, 741, 'ExecEndNode')("unrecognized node type: %d", (node as any as Node).type | 0);
      break;
  }
}

/**
 * ExecShutdownNode
 *
 * Give execution nodes a chance to stop asynchronous resource consumption
 * and release any resources still held.
 */
export function ExecShutdownNode(node: PlanState): void {
  ExecShutdownNode_walker(node, null);
}

export function ExecShutdownNode_walker(node: PlanState, context: any): boolean {
  if (node === null) {
    return false;
  }
  check_stack_depth();
  // Treat the node as running while we shut it down, but only if it's run
  // at least once already.  We don't expect much CPU consumption during
  // node shutdown, but in the case of Gather or Gather Merge, we may shut
  // down workers at this stage.  If so, their buffer usage will get
  // propagated into pgBufferUsage at this point, and we want to make sure
  // that it gets associated with the Gather node.  We skip this if the node
  // has never been executed, so as to avoid incorrectly making it appear
  // that it has.
  if (node.instrument !== null && node.instrument.running) {
    InstrStartNode(node.instrument);
  }
  planstate_tree_walker_impl(node, ExecShutdownNode_walker, context);
  switch ((node as any as Node).type) {
    case T_GatherState:
      ExecShutdownGather(node as any as GatherState);
      break;
    case T_ForeignScanState:
      ExecShutdownForeignScan(node as any as ForeignScanState);
      break;
    case T_CustomScanState:
      ExecShutdownCustomScan(node as any as CustomScanState);
      break;
    case T_GatherMergeState:
      ExecShutdownGatherMerge(node as any as GatherMergeState);
      break;
    case T_HashState:
      ExecShutdownHash(node as any as HashState);
      break;
    case T_HashJoinState:
      ExecShutdownHashJoin(node as any as HashJoinState);
      break;
    default:
      break;
  }
  // Stop the node if we started it above, reporting 0 tuples.
  if (node.instrument !== null && node.instrument.running) {
    InstrStopNode(node.instrument, 0);
  }
  return false;
}

/**
 * ExecSetTupleBound
 *
 * Set a tuple bound for a planstate node.  This lets child plan nodes
 * optimize based on the knowledge that the maximum number of tuples that
 * their parent will demand is limited.  The tuple bound for a node may
 * only be changed between scans (i.e., after node initialization or just
 * before an ExecReScan call).
 *
 * Any negative tuples_needed value means "no limit", which should be the
 * default assumption when this is not called at all for a particular node.
 *
 * Note: if this is called repeatedly on a plan tree, the exact same set
 * of nodes must be updated with the new limit each time; be careful that
 * only unchanging conditions are tested here.
 */
export function ExecSetTupleBound(tuples_needed: bigint, child_node: PlanState): void {
  // Since this function recurses, in principle we should check stack depth
  // here.  In practice, it's probably pointless since the earlier node
  // initialization tree traversal would surely have consumed more stack.
  if ((child_node as any as Node).type === T_SortState) {
    // If it is a Sort node, notify it that it can use bounded sort.
    //
    // Note: it is the responsibility of nodeSort.c to react properly to
    // changes of these parameters.  If we ever redesign this, it'd be a
    // good idea to integrate this signaling with the parameter-change
    // mechanism.
    const sortState: SortState = child_node as any as SortState;
    if (tuples_needed < 0n) {
      // make sure flag gets reset if needed upon rescan
      sortState.bounded = false;
    } else {
      sortState.bounded = true;
      sortState.bound = tuples_needed;
    }
  } else if ((child_node as any as Node).type === T_IncrementalSortState) {
    // If it is an IncrementalSort node, notify it that it can use bounded
    // sort.
    //
    // Note: it is the responsibility of nodeIncrementalSort.c to react
    // properly to changes of these parameters.  If we ever redesign this,
    // it'd be a good idea to integrate this signaling with the
    // parameter-change mechanism.
    const sortState: IncrementalSortState = child_node as any as IncrementalSortState;
    if (tuples_needed < 0n) {
      // make sure flag gets reset if needed upon rescan
      sortState.bounded = false;
    } else {
      sortState.bounded = true;
      sortState.bound = tuples_needed;
    }
  } else if ((child_node as any as Node).type === T_AppendState) {
    // If it is an Append, we can apply the bound to any nodes that are
    // children of the Append, since the Append surely need read no more
    // than that many tuples from any one input.
    const aState: AppendState = child_node as any as AppendState;
    let i: number = 0;
    for (i = 0; i < aState.as_nplans; i++) {
      ExecSetTupleBound(tuples_needed, aState.appendplans[i]);
    }
  } else if ((child_node as any as Node).type === T_MergeAppendState) {
    // If it is a MergeAppend, we can apply the bound to any nodes that
    // are children of the MergeAppend, since the MergeAppend surely need
    // read no more than that many tuples from any one input.
    const maState: MergeAppendState = child_node as any as MergeAppendState;
    let i: number = 0;
    for (i = 0; i < maState.ms_nplans; i++) {
      ExecSetTupleBound(tuples_needed, maState.mergeplans[i]);
    }
  } else if ((child_node as any as Node).type === T_ResultState) {
    // Similarly, for a projecting Result, we can apply the bound to its
    // child node.
    //
    // If Result supported qual checking, we'd have to punt on seeing a
    // qual.  Note that having a resconstantqual is not a showstopper: if
    // that condition succeeds it affects nothing, while if it fails, no
    // rows will be demanded from the Result child anyway.
    if (child_node.lefttree) {
      ExecSetTupleBound(tuples_needed, child_node.lefttree);
    }
  } else if ((child_node as any as Node).type === T_SubqueryScanState) {
    // We can also descend through SubqueryScan, but only if it has no
    // qual (otherwise it might discard rows).
    const subqueryState: SubqueryScanState = child_node as any as SubqueryScanState;
    if (subqueryState.qual === null) {
      ExecSetTupleBound(tuples_needed, subqueryState.subplan);
    }
  } else if ((child_node as any as Node).type === T_GatherState) {
    // A Gather node can propagate the bound to its workers.  As with
    // MergeAppend, no one worker could possibly need to return more
    // tuples than the Gather itself needs to.
    //
    // Note: As with Sort, the Gather node is responsible for reacting
    // properly to changes to this parameter.
    const gstate: GatherState = child_node as any as GatherState;
    gstate.tuples_needed = tuples_needed;
    // Also pass down the bound to our own copy of the child plan
    ExecSetTupleBound(tuples_needed, child_node.lefttree);
  } else if ((child_node as any as Node).type === T_GatherMergeState) {
    // Same comments as for Gather
    const gstate: GatherMergeState = child_node as any as GatherMergeState;
    gstate.tuples_needed = tuples_needed;
    ExecSetTupleBound(tuples_needed, child_node.lefttree);
  }
  // In principle we could descend through any plan node type that is
  // certain not to discard or combine input rows; but on seeing a node that
  // can do that, we can't propagate the bound any further.  For the moment
  // it's unclear that any other cases are worth checking here.
}

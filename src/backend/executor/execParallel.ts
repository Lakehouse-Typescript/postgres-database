// execParallel.c
//   Support routines for parallel execution.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// This file contains routines that are intended to support setting up,
// using, and tearing down a ParallelContext from within the PostgreSQL
// executor.  The ParallelContext machinery will handle starting the
// workers and ensuring that their state generally matches that of the
// leader; see src/backend/access/transam/README.parallel for details.
// However, we must save and restore relevant executor state, such as
// any ParamListInfo associated with the query, buffer/WAL usage info, and
// the actual plan to be passed down to the worker.
//
// IDENTIFICATION
//   src/backend/executor/execParallel.c
import { CreateParallelContext, DestroyParallelContext, InitializeParallelDSM, ParallelWorkerNumber, ReinitializeParallelDSM, WaitForParallelWorkersToFinish } from '../access/transam/parallel.ts';
import { ExecutorEnd, ExecutorFinish, ExecutorRun, ExecutorStart } from './execMain.ts';
import { ExecSetTupleBound } from './execProcnode.ts';
import { MakePerTupleExprContext } from './execUtils.ts';
import { InstrAccumParallelQuery, InstrAggNode, InstrEndLoop, InstrEndParallelQuery, InstrInitNode, InstrStartParallelQuery } from './instrument.ts';
import { ExecAggEstimate, ExecAggInitializeDSM, ExecAggInitializeWorker, ExecAggRetrieveInstrumentation } from './nodeAgg.ts';
import { ExecAppendEstimate, ExecAppendInitializeDSM, ExecAppendInitializeWorker, ExecAppendReInitializeDSM } from './nodeAppend.ts';
import { ExecBitmapHeapEstimate, ExecBitmapHeapInitializeDSM, ExecBitmapHeapInitializeWorker, ExecBitmapHeapInstrumentEstimate, ExecBitmapHeapInstrumentInitDSM, ExecBitmapHeapInstrumentInitWorker, ExecBitmapHeapReInitializeDSM, ExecBitmapHeapRetrieveInstrumentation } from './nodeBitmapHeapscan.ts';
import { ExecBitmapIndexScanEstimate, ExecBitmapIndexScanInitializeDSM, ExecBitmapIndexScanInitializeWorker, ExecBitmapIndexScanRetrieveInstrumentation } from './nodeBitmapIndexscan.ts';
import { ExecCustomScanEstimate, ExecCustomScanInitializeDSM, ExecCustomScanInitializeWorker, ExecCustomScanReInitializeDSM } from './nodeCustom.ts';
import { ExecForeignScanEstimate, ExecForeignScanInitializeDSM, ExecForeignScanInitializeWorker, ExecForeignScanReInitializeDSM } from './nodeForeignscan.ts';
import { ExecHashEstimate, ExecHashInitializeDSM, ExecHashInitializeWorker, ExecHashRetrieveInstrumentation } from './nodeHash.ts';
import { ExecHashJoinEstimate, ExecHashJoinInitializeDSM, ExecHashJoinInitializeWorker, ExecHashJoinReInitializeDSM } from './nodeHashjoin.ts';
import { ExecIncrementalSortEstimate, ExecIncrementalSortInitializeDSM, ExecIncrementalSortInitializeWorker, ExecIncrementalSortRetrieveInstrumentation } from './nodeIncrementalSort.ts';
import { ExecIndexOnlyScanEstimate, ExecIndexOnlyScanInitializeDSM, ExecIndexOnlyScanInitializeWorker, ExecIndexOnlyScanInstrumentEstimate, ExecIndexOnlyScanInstrumentInitDSM, ExecIndexOnlyScanInstrumentInitWorker, ExecIndexOnlyScanReInitializeDSM, ExecIndexOnlyScanRetrieveInstrumentation } from './nodeIndexonlyscan.ts';
import { ExecIndexScanEstimate, ExecIndexScanInitializeDSM, ExecIndexScanInitializeWorker, ExecIndexScanInstrumentEstimate, ExecIndexScanInstrumentInitDSM, ExecIndexScanInstrumentInitWorker, ExecIndexScanReInitializeDSM, ExecIndexScanRetrieveInstrumentation } from './nodeIndexscan.ts';
import { ExecMemoizeEstimate, ExecMemoizeInitializeDSM, ExecMemoizeInitializeWorker, ExecMemoizeRetrieveInstrumentation } from './nodeMemoize.ts';
import { ExecSeqScanEstimate, ExecSeqScanInitializeDSM, ExecSeqScanInitializeWorker, ExecSeqScanInstrumentEstimate, ExecSeqScanInstrumentInitDSM, ExecSeqScanInstrumentInitWorker, ExecSeqScanReInitializeDSM, ExecSeqScanRetrieveInstrumentation } from './nodeSeqscan.ts';
import { ExecSortEstimate, ExecSortInitializeDSM, ExecSortInitializeWorker, ExecSortRetrieveInstrumentation } from './nodeSort.ts';
import { ExecSetParamPlanMulti } from './nodeSubplan.ts';
import { ExecTidRangeScanEstimate, ExecTidRangeScanInitializeDSM, ExecTidRangeScanInitializeWorker, ExecTidRangeScanInstrumentEstimate, ExecTidRangeScanInstrumentInitDSM, ExecTidRangeScanInstrumentInitWorker, ExecTidRangeScanReInitializeDSM, ExecTidRangeScanRetrieveInstrumentation } from './nodeTidrangescan.ts';
import { CreateTupleQueueDestReceiver, CreateTupleQueueReader, DestroyTupleQueueReader } from './tqueue.ts';
import { bms_next_member, bms_num_members } from '../nodes/bitmapset.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend } from '../nodes/list.ts';
import { planstate_tree_walker_impl } from '../nodes/nodeFuncs.ts';
import { nodeToString } from '../nodes/outfuncs.ts';
import { EstimateParamListSpace, RestoreParamList, SerializeParamList } from '../nodes/params.ts';
import { stringToNode } from '../nodes/read.ts';
import { shm_mq, shm_mq_attach, shm_mq_create, shm_mq_detach, shm_mq_set_handle, shm_mq_set_receiver, shm_mq_set_sender } from '../storage/ipc/shm_mq.ts';
import { shm_toc_allocate, shm_toc_insert, shm_toc_lookup } from '../storage/ipc/shm_toc.ts';
import { MyProc } from '../storage/lmgr/proc.ts';
import { debug_query_string, set_debug_query_string } from '../tcop/postgres.ts';
import { CreateQueryDesc, FreeQueryDesc } from '../tcop/pquery.ts';
import { pgstat_get_my_plan_id, pgstat_get_my_query_id, pgstat_report_activity } from '../utils/activity/backend_status.ts';
import { datumEstimateSpace, datumRestore, datumSerialize } from '../utils/adt/datum.ts';
import { get_typlenbyval } from '../utils/cache/lsyscache.ts';
import { dsa_allocate_extended, dsa_attach_in_place, dsa_create_in_place_ext, dsa_detach, dsa_free, dsa_get_address, dsa_minimum_size } from '../utils/mmgr/dsa.ts';
import { add_size, mul_size } from '../utils/mmgr/mcxt.ts';
import { GetActiveSnapshot } from '../utils/time/snapmgr.ts';
import { ParallelWorkerContext, ParallelWorkerInfo } from '../../include/access/parallel.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { ParallelExecutorInfo } from '../../include/executor/execParallel.ts';
import { BufferUsage, NodeInstrumentation, WalUsage, WorkerNodeInstrumentation } from '../../include/executor/instrument.ts';
import { JitInstrumentation, PGJIT_NONE, SharedJitInstrumentation } from '../../include/jit/jit.ts';
import { CMD_SELECT, T_AggState, T_AppendState, T_BitmapHeapScanState, T_BitmapIndexScanState, T_CustomScanState, T_ForeignScanState, T_HashJoinState, T_HashState, T_IncrementalSortState, T_IndexOnlyScanState, T_IndexScanState, T_MemoizeState, T_PlannedStmt, T_SeqScanState, T_SortState, T_TidRangeScanState } from '../../include/nodes/nodes.ts';
import { ParamExecData } from '../../include/nodes/params.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_nth_oid } from '../../include/nodes/pg_list.inline.ts';
import { PLAN_STMT_INTERNAL, PlannedStmt } from '../../include/nodes/plannodes.ts';
import { LWTRANCHE_PARALLEL_QUERY_DSA } from '../../include/storage/lwlock.ts';
import { STATE_RUNNING } from '../../include/utils/backend_status.ts';
import { InvalidDsaPointer } from '../../include/utils/dsa.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, View, alignDown, allocOf, allocator, arrIn, asView, elemAt, makeNode, memOf, memcpy, memset, newArray, offOf, peek, poke, ptrTo, reserve, reserved, scalarBox, setArr, sizeof } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { InstrJitAgg } from '../../runtime/sys.ts';
import type { dsm_segment } from '../storage/ipc/dsm.ts';
import type { shm_mq_handle } from '../storage/ipc/shm_mq.ts';
import type { shm_toc } from '../storage/ipc/shm_toc.ts';
import type { dsa_area } from '../utils/mmgr/dsa.ts';
import type { ParallelContext } from '../../include/access/parallel.ts';
import type { QueryDesc } from '../../include/executor/execdesc.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { AggState, AppendState, BitmapHeapScanState, BitmapIndexScanState, CustomScanState, EState, ForeignScanState, HashJoinState, HashState, IncrementalSortState, IndexOnlyScanState, IndexScanState, MemoizeState, PlanState, SeqScanState, SortState, TidRangeScanState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ParamListInfoData } from '../../include/nodes/params.ts';
import type { ForEachState } from '../../include/nodes/pg_list.ts';
import type { Plan } from '../../include/nodes/plannodes.ts';
import type { TargetEntry } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { DestReceiver } from '../../include/tcop/dest.ts';
import type { dsa_pointer } from '../../include/utils/dsa.ts';

export const PARALLEL_TUPLE_QUEUE_SIZE = 65536;
export const PARALLEL_KEY_TUPLE_QUEUE = 16140901064495857669n;
export const PARALLEL_KEY_EXECUTOR_FIXED = 16140901064495857665n;
export const PARALLEL_KEY_QUERY_TEXT = 16140901064495857672n;
export const PARALLEL_KEY_PLANNEDSTMT = 16140901064495857666n;
export const PARALLEL_KEY_PARAMLISTINFO = 16140901064495857667n;
export const PARALLEL_KEY_BUFFER_USAGE = 16140901064495857668n;
export const PARALLEL_KEY_WAL_USAGE = 16140901064495857674n;
export const PARALLEL_KEY_INSTRUMENTATION = 16140901064495857670n;
export const PARALLEL_KEY_JIT_INSTRUMENTATION = 16140901064495857673n;
export const PARALLEL_KEY_DSA = 16140901064495857671n;

/** Fixed-size random stuff that we need to pass to parallel workers. */
export class FixedParallelExecutorState extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** tuple bound, see ExecSetTupleBound */
  get tuples_needed(): bigint { return this.$m.getI64(this.$o); }
  set tuples_needed(v: bigint) { this.$m.setI64(this.$o, v); }
  get param_exec(): dsa_pointer { return this.$m.getU32(this.$o + 8); }
  set param_exec(v: dsa_pointer) { this.$m.setU32(this.$o + 8, v); }
  get eflags(): number { return this.$m.getI32(this.$o + 12); }
  set eflags(v: number) { this.$m.setI32(this.$o + 12, v); }
  get jit_flags(): number { return this.$m.getI32(this.$o + 16); }
  set jit_flags(v: number) { this.$m.setI32(this.$o + 16, v); }
  static of(p: any): FixedParallelExecutorState { return p === null || p.constructor === FixedParallelExecutorState ? p : p.$m !== undefined ? new FixedParallelExecutorState(p.$m, p.$o) : asView(FixedParallelExecutorState, p); }
  static at(p: Ptr, i: number): FixedParallelExecutorState { return new FixedParallelExecutorState(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): FixedParallelExecutorState { return new FixedParallelExecutorState(p.$m, p.$o + n); }
  static alloc(n: number = 24): FixedParallelExecutorState { const o = reserve(n); return new FixedParallelExecutorState(reserved, o); }
  static palloc(n: number = 24): FixedParallelExecutorState { const o = allocator.take(allocator.current(), n); return new FixedParallelExecutorState(reserved, o); }
  static $size = 24;
}

/**
 * DSM structure for accumulating per-PlanState instrumentation.
 *
 * instrument_options: Same meaning here as in instrument.c.
 *
 * instrument_offset: Offset, relative to the start of this structure,
 * of the first NodeInstrumentation object.  This will depend on the length of
 * the plan_node_id array.
 *
 * num_workers: Number of workers.
 *
 * num_plan_nodes: Number of plan nodes.
 *
 * plan_node_id: Array of plan nodes for which we are gathering instrumentation
 * from parallel workers.  The length of this array is given by num_plan_nodes.
 */
export class SharedExecutorInstrumentation extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get instrument_options(): number { return this.$m.getI32(this.$o); }
  set instrument_options(v: number) { this.$m.setI32(this.$o, v); }
  get instrument_offset(): number { return this.$m.getI32(this.$o + 4); }
  set instrument_offset(v: number) { this.$m.setI32(this.$o + 4, v); }
  get num_workers(): number { return this.$m.getI32(this.$o + 8); }
  set num_workers(v: number) { this.$m.setI32(this.$o + 8, v); }
  get num_plan_nodes(): number { return this.$m.getI32(this.$o + 12); }
  set num_plan_nodes(v: number) { this.$m.setI32(this.$o + 12, v); }
  plan_node_id$at(i: number): number { return this.$m.getI32(this.$o + 16 + i * 4); }
  plan_node_id$put(i: number, v: number): number { this.$m.setI32(this.$o + 16 + i * 4, v); return v; }
  get plan_node_id(): Arr<number> { return arrIn(this.$m, this.$o + 16, "i32", -1) as any; }
  set plan_node_id(v: Arr<number>) { setArr(this.plan_node_id, v, -1); }
  static of(p: any): SharedExecutorInstrumentation { return p === null || p.constructor === SharedExecutorInstrumentation ? p : p.$m !== undefined ? new SharedExecutorInstrumentation(p.$m, p.$o) : asView(SharedExecutorInstrumentation, p); }
  static at(p: Ptr, i: number): SharedExecutorInstrumentation { return new SharedExecutorInstrumentation(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): SharedExecutorInstrumentation { return new SharedExecutorInstrumentation(p.$m, p.$o + n); }
  static alloc(n: number = 16): SharedExecutorInstrumentation { const o = reserve(n); return new SharedExecutorInstrumentation(reserved, o); }
  static palloc(n: number = 16): SharedExecutorInstrumentation { const o = allocator.take(allocator.current(), n); return new SharedExecutorInstrumentation(reserved, o); }
  static $size = 16;
}

/** Context object for ExecParallelEstimate. */
export class ExecParallelEstimateContext extends Struct {
  pcxt: ParallelContext = null;
  nnodes: number = 0;
  $copy(s: any): void { this.pcxt = s.pcxt; this.nnodes = s.nnodes; }
  $clear(): void { this.pcxt = null; this.nnodes = 0; }
  static at(p: ExecParallelEstimateContext, i: number): ExecParallelEstimateContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["pcxt", 0, "ptr", 0], ["nnodes", 8, "i32", 0]];
}

/** Context object for ExecParallelInitializeDSM. */
export class ExecParallelInitializeDSMContext extends Struct {
  pcxt: ParallelContext = null;
  instrumentation: SharedExecutorInstrumentation = null;
  nnodes: number = 0;
  $copy(s: any): void { this.pcxt = s.pcxt; this.instrumentation = s.instrumentation; this.nnodes = s.nnodes; }
  $clear(): void { this.pcxt = null; this.instrumentation = null; this.nnodes = 0; }
  static at(p: ExecParallelInitializeDSMContext, i: number): ExecParallelInitializeDSMContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["pcxt", 0, "ptr", 0], ["instrumentation", 8, "ptr", 0], ["nnodes", 16, "i32", 0]];
}

/** For error reports. */
const $c = 'execParallel.c';

// Magic numbers for parallel executor communication.  We use constants
// greater than any 32-bit integer here so that values < 2^32 can be used
// by individual parallel nodes to store their own state.

// Fixed-size random stuff that we need to pass to parallel workers.

// tuple bound, see ExecSetTupleBound

// DSM structure for accumulating per-PlanState instrumentation.
//
// instrument_options: Same meaning here as in instrument.c.
//
// instrument_offset: Offset, relative to the start of this structure,
// of the first NodeInstrumentation object.  This will depend on the length of
// the plan_node_id array.
//
// num_workers: Number of workers.
//
// num_plan_nodes: Number of plan nodes.
//
// plan_node_id: Array of plan nodes for which we are gathering instrumentation
// from parallel workers.  The length of this array is given by num_plan_nodes.

// Array of num_plan_nodes * num_workers NodeInstrumentation objects
// follows.

// Context object for ExecParallelEstimate.

// Context object for ExecParallelInitializeDSM.

// Helper functions that run in the parallel leader.

// Helper function that runs in the parallel worker.

/** Create a serialized representation of the plan to be sent to each worker. */
export function ExecSerializePlan(plan: Plan, estate: EState): Ptr {
  let pstmt: PlannedStmt = null;
  let lc: ListCell = null;
  // We can't scribble on the original plan, so make a copy.
  plan = copyObjectImpl(plan);
  // The worker will start its own copy of the executor, and that copy will
  // insert a junk filter if the toplevel node has any resjunk entries. We
  // don't want that to happen, because while resjunk columns shouldn't be
  // sent back to the user, here the tuples are coming back to another
  // backend which may very well need them.  So mutate the target list
  // accordingly.  This is sort of a hack; there might be better ways to do
  // this...
  for (let lc__state = { l: plan.targetlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tle: TargetEntry = lc.ptr_value;
    tle.resjunk = false;
  }
  // Create a dummy PlannedStmt.  Most of the fields don't need to be valid
  // for our purposes, but the worker will need at least a minimal
  // PlannedStmt to start the executor.
  pstmt = makeNode(PlannedStmt, T_PlannedStmt);
  pstmt.commandType = CMD_SELECT;
  pstmt.queryId = pgstat_get_my_query_id();
  pstmt.planId = pgstat_get_my_plan_id();
  pstmt.hasReturning = false;
  pstmt.hasModifyingCTE = false;
  pstmt.canSetTag = true;
  pstmt.transientPlan = false;
  pstmt.dependsOnRole = false;
  pstmt.parallelModeNeeded = false;
  pstmt.planTree = plan;
  pstmt.partPruneInfos = estate.es_part_prune_infos;
  pstmt.rtable = estate.es_range_table;
  pstmt.unprunableRelids = estate.es_unpruned_relids;
  pstmt.permInfos = estate.es_rteperminfos;
  pstmt.appendRelations = null;
  pstmt.planOrigin = PLAN_STMT_INTERNAL;
  // Transfer only parallel-safe subplans, leaving a NULL "hole" in the list
  // for unsafe ones (so that the list indexes of the safe ones are
  // preserved).  This positively ensures that the worker won't try to run,
  // or even do ExecInitNode on, an unsafe subplan.  That's important to
  // protect, eg, non-parallel-aware FDWs from getting into trouble.
  pstmt.subplans = null;
  for (let lc__state = { l: estate.es_plannedstmt.subplans, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let subplan: Plan = lc.ptr_value;
    if (subplan !== null && !subplan.parallel_safe) {
      subplan = null;
    }
    pstmt.subplans = lappend(pstmt.subplans, subplan);
  }
  pstmt.rewindPlanIDs = null;
  pstmt.rowMarks = null;
  // Pass the row mark and result relation relids to parallel workers. They
  // may need to check them to inform heuristics.
  pstmt.rowMarkRelids = estate.es_plannedstmt.rowMarkRelids;
  pstmt.resultRelationRelids = estate.es_plannedstmt.resultRelationRelids;
  pstmt.relationOids = null;
  pstmt.invalItems = null; // workers can't replan anyway...
  pstmt.paramExecTypes = estate.es_plannedstmt.paramExecTypes;
  pstmt.utilityStmt = null;
  pstmt.stmt_location = -1;
  pstmt.stmt_len = -1;
  // Return serialized copy of our dummy PlannedStmt.
  return nodeToString(pstmt);
}

/**
 * Parallel-aware plan nodes (and occasionally others) may need some state
 * which is shared across all parallel workers.  Before we size the DSM, give
 * them a chance to call shm_toc_estimate_chunk or shm_toc_estimate_keys on
 * &pcxt->estimator.
 *
 * While we're at it, count the number of PlanState nodes in the tree, so
 * we know how many Instrumentation structures we need.
 */
export function ExecParallelEstimate(planstate: PlanState, e: ExecParallelEstimateContext): boolean {
  if (planstate === null) {
    return false;
  }
  // Count this node.
  e.nnodes++;
  switch ((planstate as any as Node).type) {
    case T_SeqScanState:
      if (planstate.plan.parallel_aware) {
        ExecSeqScanEstimate(planstate as any as SeqScanState, e.pcxt);
      }
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecSeqScanInstrumentEstimate(planstate as any as SeqScanState, e.pcxt);
      break;
    case T_IndexScanState:
      if (planstate.plan.parallel_aware) {
        ExecIndexScanEstimate(planstate as any as IndexScanState, e.pcxt);
      }
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecIndexScanInstrumentEstimate(planstate as any as IndexScanState, e.pcxt);
      break;
    case T_IndexOnlyScanState:
      if (planstate.plan.parallel_aware) {
        ExecIndexOnlyScanEstimate(planstate as any as IndexOnlyScanState, e.pcxt);
      }
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecIndexOnlyScanInstrumentEstimate(planstate as any as IndexOnlyScanState, e.pcxt);
      break;
    case T_BitmapIndexScanState:
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecBitmapIndexScanEstimate(planstate as any as BitmapIndexScanState, e.pcxt);
      break;
    case T_ForeignScanState:
      if (planstate.plan.parallel_aware) {
        ExecForeignScanEstimate(planstate as any as ForeignScanState, e.pcxt);
      }
      break;
    case T_TidRangeScanState:
      if (planstate.plan.parallel_aware) {
        ExecTidRangeScanEstimate(planstate as any as TidRangeScanState, e.pcxt);
      }
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecTidRangeScanInstrumentEstimate(planstate as any as TidRangeScanState, e.pcxt);
      break;
    case T_AppendState:
      if (planstate.plan.parallel_aware) {
        ExecAppendEstimate(planstate as any as AppendState, e.pcxt);
      }
      break;
    case T_CustomScanState:
      if (planstate.plan.parallel_aware) {
        ExecCustomScanEstimate(planstate as any as CustomScanState, e.pcxt);
      }
      break;
    case T_BitmapHeapScanState:
      if (planstate.plan.parallel_aware) {
        ExecBitmapHeapEstimate(planstate as any as BitmapHeapScanState, e.pcxt);
      }
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecBitmapHeapInstrumentEstimate(planstate as any as BitmapHeapScanState, e.pcxt);
      break;
    case T_HashJoinState:
      if (planstate.plan.parallel_aware) {
        ExecHashJoinEstimate(planstate as any as HashJoinState, e.pcxt);
      }
      break;
    case T_HashState:
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecHashEstimate(planstate as any as HashState, e.pcxt);
      break;
    case T_SortState:
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecSortEstimate(planstate as any as SortState, e.pcxt);
      break;
    case T_IncrementalSortState:
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecIncrementalSortEstimate(planstate as any as IncrementalSortState, e.pcxt);
      break;
    case T_AggState:
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecAggEstimate(planstate as any as AggState, e.pcxt);
      break;
    case T_MemoizeState:
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecMemoizeEstimate(planstate as any as MemoizeState, e.pcxt);
      break;
    default:
      break;
  }
  return planstate_tree_walker_impl(planstate, ExecParallelEstimate as any, e);
}

/** Estimate the amount of space required to serialize the indicated parameters. */
export function EstimateParamExecSpace(estate: EState, params: Bitmapset): number {
  let paramid: number = 0;
  let sz: number = 4;
  paramid = -1;
  while ((paramid = bms_next_member(params, paramid)) >= 0) {
    let typeOid: Oid = 0;
    const typLen = [0];
    const typByVal = [false];
    let prm: ParamExecData = null;
    prm = ParamExecData.at(estate.es_param_exec_vals, paramid);
    typeOid = list_nth_oid(estate.es_plannedstmt.paramExecTypes, paramid);
    sz = add_size(sz, 4); // space for paramid
    // space for datum/isnull
    if (typeOid !== 0) {
      get_typlenbyval(typeOid, typLen, typByVal);
    } else {
      // If no type OID, assume by-value, like copyParamList does.
      typLen[0] = 8;
      typByVal[0] = true;
    }
    sz = add_size(sz, datumEstimateSpace(prm.value, prm.isnull, typByVal[0], typLen[0]));
  }
  return sz;
}

/**
 * Serialize specified PARAM_EXEC parameters.
 *
 * We write the number of parameters first, as a 4-byte integer, and then
 * write details for each parameter in turn.  The details for each parameter
 * consist of a 4-byte paramid (location of param in execution time internal
 * parameter array) and then the datum as serialized by datumSerialize().
 */
export function SerializeParamExecParams(estate: EState, params: Bitmapset, area: dsa_area): dsa_pointer {
  let size: number = 0;
  const nparams = scalarBox("i32", 0);
  const paramid = scalarBox("i32", 0);
  let prm: ParamExecData = null;
  let handle: dsa_pointer = 0;
  const start_address = [null] as Arr<Ptr>;
  // Allocate enough space for the current parameter values.
  size = EstimateParamExecSpace(estate, params);
  handle = dsa_allocate_extended(area, size, 0);
  start_address[0] = dsa_get_address(area, handle);
  // First write the number of parameters as a 4-byte integer.
  nparams[0] = bms_num_members(params);
  poke(start_address[0], "i32", nparams[0]);
  start_address[0] = start_address[0].$add(4);
  // Write details for each parameter in turn.
  paramid[0] = -1;
  while ((paramid[0] = bms_next_member(params, paramid[0])) >= 0) {
    let typeOid: Oid = 0;
    const typLen = [0];
    const typByVal = [false];
    prm = ParamExecData.at(estate.es_param_exec_vals, paramid[0]);
    typeOid = list_nth_oid(estate.es_plannedstmt.paramExecTypes, paramid[0]);
    // Write paramid.
    poke(start_address[0], "i32", paramid[0]);
    start_address[0] = start_address[0].$add(4);
    // Write datum/isnull
    if (typeOid !== 0) {
      get_typlenbyval(typeOid, typLen, typByVal);
    } else {
      // If no type OID, assume by-value, like copyParamList does.
      typLen[0] = 8;
      typByVal[0] = true;
    }
    datumSerialize(prm.value, prm.isnull, typByVal[0], typLen[0], start_address);
  }
  return handle;
}

/** Restore specified PARAM_EXEC parameters. */
export function RestoreParamExecParams(start_address_in: Ptr, estate: EState): void {
  const start_address = [start_address_in];
  const nparams = scalarBox("i32", 0);
  let i: number = 0;
  const paramid = scalarBox("i32", 0);
  nparams[0] = peek(start_address[0], "i32");
  start_address[0] = start_address[0].$add(4);
  for (i = 0; i < nparams[0]; i++) {
    let prm: ParamExecData = null;
    // Read paramid
    paramid[0] = peek(start_address[0], "i32");
    start_address[0] = start_address[0].$add(4);
    prm = ParamExecData.at(estate.es_param_exec_vals, paramid[0]);
    // Read datum/isnull.
    prm.value = datumRestore(start_address, prm.isnull$);
    prm.execPlan = null;
  }
}

/**
 * Initialize the dynamic shared memory segment that will be used to control
 * parallel execution.
 */
export function ExecParallelInitializeDSM(planstate: PlanState, d: ExecParallelInitializeDSMContext): boolean {
  if (planstate === null) {
    return false;
  }
  // If instrumentation is enabled, initialize slot for this node.
  if (d.instrumentation !== null) {
    d.instrumentation.plan_node_id$put(d.nnodes, planstate.plan.plan_node_id);
  }
  // Count this node.
  d.nnodes++;
  // Call initializers for DSM-using plan nodes.
  //
  // Most plan nodes won't do anything here, but plan nodes that allocated
  // DSM may need to initialize shared state in the DSM before parallel
  // workers are launched.  They can allocate the space they previously
  // estimated using shm_toc_allocate, and add the keys they previously
  // estimated using shm_toc_insert, in each case targeting pcxt->toc.
  switch ((planstate as any as Node).type) {
    case T_SeqScanState:
      if (planstate.plan.parallel_aware) {
        ExecSeqScanInitializeDSM(planstate as any as SeqScanState, d.pcxt);
      }
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecSeqScanInstrumentInitDSM(planstate as any as SeqScanState, d.pcxt);
      break;
    case T_IndexScanState:
      if (planstate.plan.parallel_aware) {
        ExecIndexScanInitializeDSM(planstate as any as IndexScanState, d.pcxt);
      }
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecIndexScanInstrumentInitDSM(planstate as any as IndexScanState, d.pcxt);
      break;
    case T_IndexOnlyScanState:
      if (planstate.plan.parallel_aware) {
        ExecIndexOnlyScanInitializeDSM(planstate as any as IndexOnlyScanState, d.pcxt);
      }
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecIndexOnlyScanInstrumentInitDSM(planstate as any as IndexOnlyScanState, d.pcxt);
      break;
    case T_BitmapIndexScanState:
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecBitmapIndexScanInitializeDSM(planstate as any as BitmapIndexScanState, d.pcxt);
      break;
    case T_ForeignScanState:
      if (planstate.plan.parallel_aware) {
        ExecForeignScanInitializeDSM(planstate as any as ForeignScanState, d.pcxt);
      }
      break;
    case T_TidRangeScanState:
      if (planstate.plan.parallel_aware) {
        ExecTidRangeScanInitializeDSM(planstate as any as TidRangeScanState, d.pcxt);
      }
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecTidRangeScanInstrumentInitDSM(planstate as any as TidRangeScanState, d.pcxt);
      break;
    case T_AppendState:
      if (planstate.plan.parallel_aware) {
        ExecAppendInitializeDSM(planstate as any as AppendState, d.pcxt);
      }
      break;
    case T_CustomScanState:
      if (planstate.plan.parallel_aware) {
        ExecCustomScanInitializeDSM(planstate as any as CustomScanState, d.pcxt);
      }
      break;
    case T_BitmapHeapScanState:
      if (planstate.plan.parallel_aware) {
        ExecBitmapHeapInitializeDSM(planstate as any as BitmapHeapScanState, d.pcxt);
      }
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecBitmapHeapInstrumentInitDSM(planstate as any as BitmapHeapScanState, d.pcxt);
      break;
    case T_HashJoinState:
      if (planstate.plan.parallel_aware) {
        ExecHashJoinInitializeDSM(planstate as any as HashJoinState, d.pcxt);
      }
      break;
    case T_HashState:
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecHashInitializeDSM(planstate as any as HashState, d.pcxt);
      break;
    case T_SortState:
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecSortInitializeDSM(planstate as any as SortState, d.pcxt);
      break;
    case T_IncrementalSortState:
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecIncrementalSortInitializeDSM(planstate as any as IncrementalSortState, d.pcxt);
      break;
    case T_AggState:
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecAggInitializeDSM(planstate as any as AggState, d.pcxt);
      break;
    case T_MemoizeState:
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecMemoizeInitializeDSM(planstate as any as MemoizeState, d.pcxt);
      break;
    default:
      break;
  }
  return planstate_tree_walker_impl(planstate, ExecParallelInitializeDSM as any, d);
}

/**
 * It sets up the response queues for backend workers to return tuples
 * to the main backend and start the workers.
 */
export function ExecParallelSetupTupleQueues(pcxt: ParallelContext, reinitialize: boolean): Arr<shm_mq_handle> {
  let responseq: Arr<shm_mq_handle> = null;
  let tqueuespace: Ptr = null;
  let i: number = 0;
  // Skip this if no workers.
  if (pcxt.nworkers === 0) {
    return null;
  }
  // Allocate memory for shared memory queue handles.
  responseq = newArray(pcxt.nworkers, null);
  // If not reinitializing, allocate space from the DSM for the queues;
  // otherwise, find the already allocated space.
  if (!reinitialize) {
    tqueuespace = shm_toc_allocate(pcxt.toc, mul_size(PARALLEL_TUPLE_QUEUE_SIZE, pcxt.nworkers));
  } else {
    tqueuespace = shm_toc_lookup(pcxt.toc, PARALLEL_KEY_TUPLE_QUEUE, false);
  }
  // Create the queues, and become the receiver for each.
  for (i = 0; i < pcxt.nworkers; ++i) {
    let mq: shm_mq = null;
    mq = shm_mq_create(tqueuespace.$add(i * PARALLEL_TUPLE_QUEUE_SIZE), PARALLEL_TUPLE_QUEUE_SIZE);
    shm_mq_set_receiver(mq, MyProc);
    responseq[i] = shm_mq_attach(mq, pcxt.seg, null);
  }
  // Add array of queues to shm_toc, so others can find it.
  if (!reinitialize) {
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_TUPLE_QUEUE, tqueuespace);
  }
  // Return array of handles.
  return responseq;
}

/**
 * Sets up the required infrastructure for backend workers to perform
 * execution and return results to the main backend.
 */
export function ExecInitParallelPlan(planstate: PlanState, estate: EState, sendParams: Bitmapset, nworkers: number, tuples_needed: bigint): ParallelExecutorInfo {
  let pei: ParallelExecutorInfo = null;
  let pcxt: ParallelContext = null;
  let fpes: FixedParallelExecutorState = null;
  let pstmt_data: Ptr = null;
  let pstmt_space: Ptr = null;
  const paramlistinfo_space = [null] as Arr<Ptr>;
  let bufusage_space: BufferUsage = null;
  let walusage_space: WalUsage = null;
  let instrumentation: SharedExecutorInstrumentation = null;
  let jit_instrumentation: SharedJitInstrumentation = null;
  let pstmt_len: number = 0;
  let paramlistinfo_len: number = 0;
  let instrumentation_len: number = 0;
  let jit_instrumentation_len: number = 0;
  let instrument_offset: number = 0;
  const dsa_minsize: number = dsa_minimum_size();
  let query_string: Ptr = null;
  let query_len: number = 0;
  // Force any initplan outputs that we're going to pass to workers to be
  // evaluated, if they weren't already.
  //
  // For simplicity, we use the EState's per-output-tuple ExprContext here.
  // That risks intra-query memory leakage, since we might pass through here
  // many times before that ExprContext gets reset; but ExecSetParamPlan
  // doesn't normally leak any memory in the context (see its comments), so
  // it doesn't seem worth complicating this function's API to pass it a
  // shorter-lived ExprContext.  This might need to change someday.
  ExecSetParamPlanMulti(sendParams, estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate));
  // Allocate object for return value.
  pei = new ParallelExecutorInfo();
  pei.finished = false;
  pei.planstate = planstate;
  // Fix up and serialize plan to be sent to workers.
  pstmt_data = ExecSerializePlan(planstate.plan, estate);
  // Create a parallel context.
  pcxt = CreateParallelContext($("postgres"), $("ParallelQueryMain"), nworkers);
  pei.pcxt = pcxt;
  // Before telling the parallel context to create a dynamic shared memory
  // segment, we need to figure out how big it should be.  Estimate space
  // for the various things we need to store.
  // Estimate space for fixed-size state.
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, 32);
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  // Estimate space for query text.
  query_len = strlen(estate.es_sourceText) | 0;
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(query_len + 1 + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  // Estimate space for serialized PlannedStmt.
  pstmt_len = strlen(pstmt_data) + 1 | 0;
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(pstmt_len + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  // Estimate space for serialized ParamListInfo.
  paramlistinfo_len = EstimateParamListSpace(estate.es_param_list_info) | 0;
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(paramlistinfo_len + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  // Estimate space for BufferUsage.
  //
  // If EXPLAIN is not in use and there are no extensions loaded that care,
  // we could skip this.  But we have no way of knowing whether anyone's
  // looking at pgBufferUsage, so do it unconditionally.
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(mul_size(BufferUsage.$size, pcxt.nworkers) + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  // Same thing for WalUsage.
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(mul_size(WalUsage.$size, pcxt.nworkers) + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  // Estimate space for tuple queues.
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(mul_size(65536, pcxt.nworkers) + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  const e = new ExecParallelEstimateContext();
  // Give parallel-aware nodes a chance to add to the estimates, and get a
  // count of how many PlanState nodes there are.
  e.pcxt = pcxt;
  e.nnodes = 0;
  ExecParallelEstimate(planstate, e);
  // Estimate space for instrumentation, if required.
  if (estate.es_instrument) {
    instrumentation_len = 16 /* plan_node_id */ + 4 * e.nnodes | 0;
    instrumentation_len = alignDown(instrumentation_len + 7, 8) | 0;
    instrument_offset = instrumentation_len;
    instrumentation_len = instrumentation_len + mul_size(sizeof(NodeInstrumentation), mul_size(e.nnodes, nworkers)) | 0;
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(instrumentation_len + 31, 32));
    pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
    // Estimate space for JIT instrumentation, if required.
    if (estate.es_jit_flags !== PGJIT_NONE) {
      jit_instrumentation_len = 8 /* jit_instr */ + JitInstrumentation.$size * nworkers | 0;
      pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(jit_instrumentation_len + 31, 32));
      pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
    }
  }
  // Estimate space for DSA area.
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(dsa_minsize + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  // InitializeParallelDSM() passes the active snapshot to the parallel
  // worker, which uses it to set es_snapshot.  Make sure we don't set
  // es_snapshot differently in the child.
  // Everyone's had a chance to ask for space, so now create the DSM.
  InitializeParallelDSM(pcxt);
  // OK, now we have a dynamic shared memory segment, and it should be big
  // enough to store all of the data we estimated we would want to put into
  // it, plus whatever general stuff (not specifically executor-related) the
  // ParallelContext itself needs to store there.  None of the space we
  // asked for has been allocated or initialized yet, though, so do that.
  // Store fixed-size state.
  fpes = FixedParallelExecutorState.of(shm_toc_allocate(pcxt.toc, FixedParallelExecutorState.$size));
  fpes.tuples_needed = tuples_needed;
  fpes.param_exec = InvalidDsaPointer;
  fpes.eflags = estate.es_top_eflags;
  fpes.jit_flags = estate.es_jit_flags;
  shm_toc_insert(pcxt.toc, PARALLEL_KEY_EXECUTOR_FIXED, fpes);
  // Store query string
  query_string = shm_toc_allocate(pcxt.toc, query_len + 1);
  memcpy(query_string, estate.es_sourceText, query_len + 1);
  shm_toc_insert(pcxt.toc, PARALLEL_KEY_QUERY_TEXT, query_string);
  // Store serialized PlannedStmt.
  pstmt_space = shm_toc_allocate(pcxt.toc, pstmt_len);
  memcpy(pstmt_space, pstmt_data, pstmt_len);
  shm_toc_insert(pcxt.toc, PARALLEL_KEY_PLANNEDSTMT, pstmt_space);
  // Store serialized ParamListInfo.
  paramlistinfo_space[0] = shm_toc_allocate(pcxt.toc, paramlistinfo_len);
  shm_toc_insert(pcxt.toc, PARALLEL_KEY_PARAMLISTINFO, paramlistinfo_space[0]);
  SerializeParamList(estate.es_param_list_info, paramlistinfo_space);
  // Allocate space for each worker's BufferUsage; no need to initialize.
  bufusage_space = BufferUsage.of(shm_toc_allocate(pcxt.toc, mul_size(BufferUsage.$size, pcxt.nworkers)));
  shm_toc_insert(pcxt.toc, PARALLEL_KEY_BUFFER_USAGE, bufusage_space);
  pei.buffer_usage = bufusage_space;
  // Same for WalUsage.
  walusage_space = WalUsage.of(shm_toc_allocate(pcxt.toc, mul_size(WalUsage.$size, pcxt.nworkers)));
  shm_toc_insert(pcxt.toc, PARALLEL_KEY_WAL_USAGE, walusage_space);
  pei.wal_usage = walusage_space;
  // Set up the tuple queues that the workers will write into.
  pei.tqueue = ExecParallelSetupTupleQueues(pcxt, false);
  // We don't need the TupleQueueReaders yet, though.
  pei.reader = null;
  // If instrumentation options were supplied, allocate space for the data.
  // It only gets partially initialized here; the rest happens during
  // ExecParallelInitializeDSM.
  if (estate.es_instrument) {
    let instrument: NodeInstrumentation = null;
    let i: number = 0;
    instrumentation = SharedExecutorInstrumentation.of(shm_toc_allocate(pcxt.toc, instrumentation_len));
    instrumentation.instrument_options = estate.es_instrument;
    instrumentation.instrument_offset = instrument_offset;
    instrumentation.num_workers = nworkers;
    instrumentation.num_plan_nodes = e.nnodes;
    instrument = NodeInstrumentation.from(instrumentation, instrumentation.instrument_offset);
    for (i = 0; i < nworkers * e.nnodes; ++i) {
      InstrInitNode(NodeInstrumentation.at(instrument, i), estate.es_instrument, false);
    }
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_INSTRUMENTATION, instrumentation);
    pei.instrumentation = instrumentation;
    if (estate.es_jit_flags !== PGJIT_NONE) {
      jit_instrumentation = SharedJitInstrumentation.of(shm_toc_allocate(pcxt.toc, jit_instrumentation_len));
      jit_instrumentation.num_workers = nworkers;
      memset(jit_instrumentation.jit_instr, 0, JitInstrumentation.$size * nworkers);
      shm_toc_insert(pcxt.toc, PARALLEL_KEY_JIT_INSTRUMENTATION, jit_instrumentation);
      pei.jit_instrumentation = jit_instrumentation;
    }
  }
  // Create a DSA area that can be used by the leader and all workers.
  // (However, if we failed to create a DSM and are using private memory
  // instead, then skip this.)
  if (pcxt.seg !== null) {
    let area_space: Ptr = null;
    area_space = shm_toc_allocate(pcxt.toc, dsa_minsize);
    shm_toc_insert(pcxt.toc, PARALLEL_KEY_DSA, area_space);
    pei.area = dsa_create_in_place_ext(area_space, dsa_minsize, LWTRANCHE_PARALLEL_QUERY_DSA, pcxt.seg, 1048576, 134217728);
    // Serialize parameters, if any, using DSA storage.  We don't dare use
    // the main parallel query DSM for this because we might relaunch
    // workers after the values have changed (and thus the amount of
    // storage required has changed).
    if (sendParams !== null) {
      pei.param_exec = SerializeParamExecParams(estate, sendParams, pei.area);
      fpes.param_exec = pei.param_exec;
    }
  }
  const d = new ExecParallelInitializeDSMContext();
  // Give parallel-aware nodes a chance to initialize their shared data.
  // This also initializes the elements of instrumentation->ps_instrument,
  // if it exists.
  d.pcxt = pcxt;
  d.instrumentation = instrumentation;
  d.nnodes = 0;
  // Install our DSA area while initializing the plan.
  estate.es_query_dsa = pei.area;
  ExecParallelInitializeDSM(planstate, d);
  estate.es_query_dsa = null;
  // Make sure that the world hasn't shifted under our feet.  This could
  // probably just be an Assert(), but let's be conservative for now.
  if (e.nnodes !== d.nnodes) {
    throw elog(21, $c, 931, 'ExecInitParallelPlan')("inconsistent count of PlanState nodes");
  }
  // OK, we're ready to rock and roll.
  return pei;
}

/**
 * Set up tuple queue readers to read the results of a parallel subplan.
 *
 * This is separate from ExecInitParallelPlan() because we can launch the
 * worker processes and let them start doing something before we do this.
 */
export function ExecParallelCreateReaders(pei: ParallelExecutorInfo): void {
  const nworkers: number = pei.pcxt.nworkers_launched;
  let i: number = 0;
  if (nworkers > 0) {
    pei.reader = newArray(nworkers, null);
    for (i = 0; i < nworkers; i++) {
      shm_mq_set_handle(pei.tqueue[i], ParallelWorkerInfo.at(pei.pcxt.worker, i).bgwhandle);
      pei.reader[i] = CreateTupleQueueReader(pei.tqueue[i]);
    }
  }
}

/**
 * Re-initialize the parallel executor shared memory state before launching
 * a fresh batch of workers.
 */
export function ExecParallelReinitialize(planstate: PlanState, pei: ParallelExecutorInfo, sendParams: Bitmapset): void {
  const estate: EState = planstate.state;
  let fpes: FixedParallelExecutorState = null;
  // Old workers must already be shut down
  // Force any initplan outputs that we're going to pass to workers to be
  // evaluated, if they weren't already (see comments in
  // ExecInitParallelPlan).
  ExecSetParamPlanMulti(sendParams, estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate));
  ReinitializeParallelDSM(pei.pcxt);
  pei.tqueue = ExecParallelSetupTupleQueues(pei.pcxt, true);
  pei.reader = null;
  pei.finished = false;
  fpes = FixedParallelExecutorState.of(shm_toc_lookup(pei.pcxt.toc, PARALLEL_KEY_EXECUTOR_FIXED, false));
  // Free any serialized parameters from the last round.
  if (fpes.param_exec !== 0) {
    dsa_free(pei.area, fpes.param_exec);
    fpes.param_exec = InvalidDsaPointer;
  }
  // Serialize current parameter values if required.
  if (sendParams !== null) {
    pei.param_exec = SerializeParamExecParams(estate, sendParams, pei.area);
    fpes.param_exec = pei.param_exec;
  }
  // Traverse plan tree and let each child node reset associated state.
  estate.es_query_dsa = pei.area;
  ExecParallelReInitializeDSM(planstate, pei.pcxt);
  estate.es_query_dsa = null;
}

/** Traverse plan tree to reinitialize per-node dynamic shared memory state */
export function ExecParallelReInitializeDSM(planstate: PlanState, pcxt: ParallelContext): boolean {
  if (planstate === null) {
    return false;
  }
  // Call reinitializers for DSM-using plan nodes.
  switch ((planstate as any as Node).type) {
    case T_SeqScanState:
      if (planstate.plan.parallel_aware) {
        ExecSeqScanReInitializeDSM(planstate as any as SeqScanState, pcxt);
      }
      break;
    case T_IndexScanState:
      if (planstate.plan.parallel_aware) {
        ExecIndexScanReInitializeDSM(planstate as any as IndexScanState, pcxt);
      }
      break;
    case T_IndexOnlyScanState:
      if (planstate.plan.parallel_aware) {
        ExecIndexOnlyScanReInitializeDSM(planstate as any as IndexOnlyScanState, pcxt);
      }
      break;
    case T_ForeignScanState:
      if (planstate.plan.parallel_aware) {
        ExecForeignScanReInitializeDSM(planstate as any as ForeignScanState, pcxt);
      }
      break;
    case T_TidRangeScanState:
      if (planstate.plan.parallel_aware) {
        ExecTidRangeScanReInitializeDSM(planstate as any as TidRangeScanState, pcxt);
      }
      break;
    case T_AppendState:
      if (planstate.plan.parallel_aware) {
        ExecAppendReInitializeDSM(planstate as any as AppendState, pcxt);
      }
      break;
    case T_CustomScanState:
      if (planstate.plan.parallel_aware) {
        ExecCustomScanReInitializeDSM(planstate as any as CustomScanState, pcxt);
      }
      break;
    case T_BitmapHeapScanState:
      if (planstate.plan.parallel_aware) {
        ExecBitmapHeapReInitializeDSM(planstate as any as BitmapHeapScanState, pcxt);
      }
      break;
    case T_HashJoinState:
      if (planstate.plan.parallel_aware) {
        ExecHashJoinReInitializeDSM(planstate as any as HashJoinState, pcxt);
      }
      break;
    case T_BitmapIndexScanState:
    case T_HashState:
    case T_SortState:
    case T_IncrementalSortState:
    case T_MemoizeState:
      // these nodes have DSM state, but no reinitialization is required
      break;
    default:
      break;
  }
  return planstate_tree_walker_impl(planstate, ExecParallelReInitializeDSM as any, pcxt);
}

/**
 * Copy instrumentation information about this node and its descendants from
 * dynamic shared memory.
 */
export function ExecParallelRetrieveInstrumentation(planstate: PlanState, instrumentation: SharedExecutorInstrumentation): boolean {
  let instrument: NodeInstrumentation = null;
  let i: number = 0;
  let n: number = 0;
  let ibytes: number = 0;
  const plan_node_id: number = planstate.plan.plan_node_id;
  let oldcontext: MemoryContextData = null;
  // Find the instrumentation for this node.
  for (i = 0; i < instrumentation.num_plan_nodes; ++i) {
    if (instrumentation.plan_node_id$at(i) === plan_node_id) {
      break;
    }
  }
  if (i >= instrumentation.num_plan_nodes) {
    throw elog(21, $c, 1109, 'ExecParallelRetrieveInstrumentation')("plan node %d not found", plan_node_id);
  }
  // Accumulate the statistics from all workers.
  instrument = NodeInstrumentation.from(instrumentation, instrumentation.instrument_offset);
  instrument = NodeInstrumentation.at(instrument, i * instrumentation.num_workers);
  for (n = 0; n < instrumentation.num_workers; ++n) {
    InstrAggNode(planstate.instrument, NodeInstrumentation.at(instrument, n));
  }
  // Also store the per-worker detail.
  //
  // Worker instrumentation should be allocated in the same context as the
  // regular instrumentation information, which is the per-query context.
  // Switch into per-query memory context.
  oldcontext = MemoryContextSwitchTo(planstate.state.es_query_cxt);
  ibytes = mul_size(instrumentation.num_workers, sizeof(NodeInstrumentation)) | 0;
  planstate.worker_instrument = allocOf(WorkerNodeInstrumentation, ibytes + 8 /* instrument */);
  MemoryContextSwitchTo(oldcontext);
  planstate.worker_instrument.num_workers = instrumentation.num_workers;
  memcpy(planstate.worker_instrument.instrument, instrument, ibytes);
  // Perform any node-type-specific work that needs to be done.
  switch ((planstate as any as Node).type) {
    case T_IndexScanState:
      ExecIndexScanRetrieveInstrumentation(planstate as any as IndexScanState);
      break;
    case T_IndexOnlyScanState:
      ExecIndexOnlyScanRetrieveInstrumentation(planstate as any as IndexOnlyScanState);
      break;
    case T_BitmapIndexScanState:
      ExecBitmapIndexScanRetrieveInstrumentation(planstate as any as BitmapIndexScanState);
      break;
    case T_SortState:
      ExecSortRetrieveInstrumentation(planstate as any as SortState);
      break;
    case T_IncrementalSortState:
      ExecIncrementalSortRetrieveInstrumentation(planstate as any as IncrementalSortState);
      break;
    case T_HashState:
      ExecHashRetrieveInstrumentation(planstate as any as HashState);
      break;
    case T_AggState:
      ExecAggRetrieveInstrumentation(planstate as any as AggState);
      break;
    case T_MemoizeState:
      ExecMemoizeRetrieveInstrumentation(planstate as any as MemoizeState);
      break;
    case T_BitmapHeapScanState:
      ExecBitmapHeapRetrieveInstrumentation(planstate as any as BitmapHeapScanState);
      break;
    case T_SeqScanState:
      ExecSeqScanRetrieveInstrumentation(planstate as any as SeqScanState);
      break;
    case T_TidRangeScanState:
      ExecTidRangeScanRetrieveInstrumentation(planstate as any as TidRangeScanState);
      break;
    default:
      break;
  }
  return planstate_tree_walker_impl(planstate, ExecParallelRetrieveInstrumentation as any, instrumentation);
}

/** Add up the workers' JIT instrumentation from dynamic shared memory. */
export function ExecParallelRetrieveJitInstrumentation(planstate: PlanState, shared_jit: SharedJitInstrumentation): void {
  let combined: JitInstrumentation = null;
  let ibytes: number = 0;
  let n: number = 0;
  // Accumulate worker JIT instrumentation into the combined JIT
  // instrumentation, allocating it if required.
  if (planstate.state.es_jit_worker_instr === null) {
    planstate.state.es_jit_worker_instr = JitInstrumentation.allocIn(planstate.state.es_query_cxt);
  }
  combined = planstate.state.es_jit_worker_instr;
  // Accumulate all the workers' instrumentations.
  for (n = 0; n < shared_jit.num_workers; ++n) {
    InstrJitAgg(combined, JitInstrumentation.at(shared_jit.jit_instr, n));
  }
  // Store the per-worker detail.
  //
  // Similar to ExecParallelRetrieveInstrumentation(), allocate the
  // instrumentation in per-query context.
  ibytes = 8 /* jit_instr */ + mul_size(shared_jit.num_workers, JitInstrumentation.$size) | 0;
  planstate.worker_jit_instrument = SharedJitInstrumentation.allocIn(planstate.state.es_query_cxt, ibytes);
  memcpy(planstate.worker_jit_instrument, shared_jit, ibytes);
}

/**
 * Finish parallel execution.  We wait for parallel workers to finish, and
 * accumulate their buffer/WAL usage.
 */
export function ExecParallelFinish(pei: ParallelExecutorInfo): void {
  const nworkers: number = pei.pcxt.nworkers_launched;
  let i: number = 0;
  // Make this be a no-op if called twice in a row.
  if (pei.finished) {
    return;
  }
  // Detach from tuple queues ASAP, so that any still-active workers will
  // notice that no further results are wanted.
  if (pei.tqueue !== null) {
    for (i = 0; i < nworkers; i++) {
      shm_mq_detach(pei.tqueue[i]);
    }
    pfree(pei.tqueue);
    pei.tqueue = null;
  }
  // While we're waiting for the workers to finish, let's get rid of the
  // tuple queue readers.  (Any other local cleanup could be done here too.)
  if (pei.reader !== null) {
    for (i = 0; i < nworkers; i++) {
      DestroyTupleQueueReader(pei.reader[i]);
    }
    pfree(pei.reader);
    pei.reader = null;
  }
  // Now wait for the workers to finish.
  WaitForParallelWorkersToFinish(pei.pcxt);
  // Next, accumulate buffer/WAL usage.  (This must wait for the workers to
  // finish, or we might get incomplete data.)
  for (i = 0; i < nworkers; i++) {
    InstrAccumParallelQuery(BufferUsage.at(pei.buffer_usage, i), WalUsage.at(pei.wal_usage, i));
  }
  pei.finished = true;
}

/**
 * Accumulate instrumentation, and then clean up whatever ParallelExecutorInfo
 * resources still exist after ExecParallelFinish.  We separate these
 * routines because someone might want to examine the contents of the DSM
 * after ExecParallelFinish and before calling this routine.
 */
export function ExecParallelCleanup(pei: ParallelExecutorInfo): void {
  // Accumulate instrumentation, if any.
  if (pei.instrumentation) {
    ExecParallelRetrieveInstrumentation(pei.planstate, pei.instrumentation);
  }
  // Accumulate JIT instrumentation, if any.
  if (pei.jit_instrumentation) {
    ExecParallelRetrieveJitInstrumentation(pei.planstate, pei.jit_instrumentation);
  }
  // Free any serialized parameters.
  if (pei.param_exec !== 0) {
    dsa_free(pei.area, pei.param_exec);
    pei.param_exec = InvalidDsaPointer;
  }
  if (pei.area !== null) {
    dsa_detach(pei.area);
    pei.area = null;
  }
  if (pei.pcxt !== null) {
    DestroyParallelContext(pei.pcxt);
    pei.pcxt = null;
  }
  pfree(pei);
}

/**
 * Create a DestReceiver to write tuples we produce to the shm_mq designated
 * for that purpose.
 */
export function ExecParallelGetReceiver(seg: dsm_segment, toc: shm_toc): DestReceiver {
  let $tmp: Ptr;
  let mqspace$: Mem = null, mqspace = 0;
  let mq: shm_mq = null;
  mqspace$ = memOf($tmp = shm_toc_lookup(toc, PARALLEL_KEY_TUPLE_QUEUE, false)), mqspace = offOf($tmp);
  mqspace += ParallelWorkerNumber * PARALLEL_TUPLE_QUEUE_SIZE;
  mq = shm_mq.of(ptrTo(mqspace$, mqspace));
  shm_mq_set_sender(mq, MyProc);
  return CreateTupleQueueDestReceiver(shm_mq_attach(mq, seg, null));
}

/** Create a QueryDesc for the PlannedStmt we are to execute, and return it. */
export function ExecParallelGetQueryDesc(toc: shm_toc, receiver: DestReceiver, instrument_options: number): QueryDesc {
  let pstmtspace: Ptr = null;
  const paramspace = [null] as Arr<Ptr>;
  let pstmt: PlannedStmt = null;
  let paramLI: ParamListInfoData = null;
  let queryString: Ptr = null;
  // Get the query string from shared memory
  queryString = shm_toc_lookup(toc, PARALLEL_KEY_QUERY_TEXT, false);
  // Reconstruct leader-supplied PlannedStmt.
  pstmtspace = shm_toc_lookup(toc, PARALLEL_KEY_PLANNEDSTMT, false);
  pstmt = stringToNode(pstmtspace);
  // Reconstruct ParamListInfo.
  paramspace[0] = shm_toc_lookup(toc, PARALLEL_KEY_PARAMLISTINFO, false);
  paramLI = RestoreParamList(paramspace);
  // Create a QueryDesc for the query.
  return CreateQueryDesc(pstmt, queryString, GetActiveSnapshot(), null, receiver, paramLI, null, instrument_options);
}

/**
 * Copy instrumentation information from this node and its descendants into
 * dynamic shared memory, so that the parallel leader can retrieve it.
 */
export function ExecParallelReportInstrumentation(planstate: PlanState, instrumentation: SharedExecutorInstrumentation): boolean {
  let i: number = 0;
  const plan_node_id: number = planstate.plan.plan_node_id;
  let instrument: NodeInstrumentation = null;
  InstrEndLoop(planstate.instrument);
  // If we shuffled the plan_node_id values in ps_instrument into sorted
  // order, we could use binary search here.  This might matter someday if
  // we're pushing down sufficiently large plan trees.  For now, do it the
  // slow, dumb way.
  for (i = 0; i < instrumentation.num_plan_nodes; ++i) {
    if (instrumentation.plan_node_id$at(i) === plan_node_id) {
      break;
    }
  }
  if (i >= instrumentation.num_plan_nodes) {
    throw elog(21, $c, 1377, 'ExecParallelReportInstrumentation')("plan node %d not found", plan_node_id);
  }
  // Add our statistics to the per-node, per-worker totals.  It's possible
  // that this could happen more than once if we relaunched workers.
  instrument = NodeInstrumentation.from(instrumentation, instrumentation.instrument_offset);
  instrument = NodeInstrumentation.at(instrument, i * instrumentation.num_workers);
  InstrAggNode(NodeInstrumentation.at(instrument, ParallelWorkerNumber), planstate.instrument);
  return planstate_tree_walker_impl(planstate, ExecParallelReportInstrumentation as any, instrumentation);
}

/**
 * Initialize the PlanState and its descendants with the information
 * retrieved from shared memory.  This has to be done once the PlanState
 * is allocated and initialized by executor; that is, after ExecutorStart().
 */
export function ExecParallelInitializeWorker(planstate: PlanState, pwcxt: ParallelWorkerContext): boolean {
  if (planstate === null) {
    return false;
  }
  switch ((planstate as any as Node).type) {
    case T_SeqScanState:
      if (planstate.plan.parallel_aware) {
        ExecSeqScanInitializeWorker(planstate as any as SeqScanState, pwcxt);
      }
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecSeqScanInstrumentInitWorker(planstate as any as SeqScanState, pwcxt);
      break;
    case T_IndexScanState:
      if (planstate.plan.parallel_aware) {
        ExecIndexScanInitializeWorker(planstate as any as IndexScanState, pwcxt);
      }
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecIndexScanInstrumentInitWorker(planstate as any as IndexScanState, pwcxt);
      break;
    case T_IndexOnlyScanState:
      if (planstate.plan.parallel_aware) {
        ExecIndexOnlyScanInitializeWorker(planstate as any as IndexOnlyScanState, pwcxt);
      }
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecIndexOnlyScanInstrumentInitWorker(planstate as any as IndexOnlyScanState, pwcxt);
      break;
    case T_BitmapIndexScanState:
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecBitmapIndexScanInitializeWorker(planstate as any as BitmapIndexScanState, pwcxt);
      break;
    case T_ForeignScanState:
      if (planstate.plan.parallel_aware) {
        ExecForeignScanInitializeWorker(planstate as any as ForeignScanState, pwcxt);
      }
      break;
    case T_TidRangeScanState:
      if (planstate.plan.parallel_aware) {
        ExecTidRangeScanInitializeWorker(planstate as any as TidRangeScanState, pwcxt);
      }
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecTidRangeScanInstrumentInitWorker(planstate as any as TidRangeScanState, pwcxt);
      break;
    case T_AppendState:
      if (planstate.plan.parallel_aware) {
        ExecAppendInitializeWorker(planstate as any as AppendState, pwcxt);
      }
      break;
    case T_CustomScanState:
      if (planstate.plan.parallel_aware) {
        ExecCustomScanInitializeWorker(planstate as any as CustomScanState, pwcxt);
      }
      break;
    case T_BitmapHeapScanState:
      if (planstate.plan.parallel_aware) {
        ExecBitmapHeapInitializeWorker(planstate as any as BitmapHeapScanState, pwcxt);
      }
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecBitmapHeapInstrumentInitWorker(planstate as any as BitmapHeapScanState, pwcxt);
      break;
    case T_HashJoinState:
      if (planstate.plan.parallel_aware) {
        ExecHashJoinInitializeWorker(planstate as any as HashJoinState, pwcxt);
      }
      break;
    case T_HashState:
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecHashInitializeWorker(planstate as any as HashState, pwcxt);
      break;
    case T_SortState:
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecSortInitializeWorker(planstate as any as SortState, pwcxt);
      break;
    case T_IncrementalSortState:
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecIncrementalSortInitializeWorker(planstate as any as IncrementalSortState, pwcxt);
      break;
    case T_AggState:
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecAggInitializeWorker(planstate as any as AggState, pwcxt);
      break;
    case T_MemoizeState:
      // even when not parallel-aware, for EXPLAIN ANALYZE
      ExecMemoizeInitializeWorker(planstate as any as MemoizeState, pwcxt);
      break;
    default:
      break;
  }
  return planstate_tree_walker_impl(planstate, ExecParallelInitializeWorker as any, pwcxt);
}

/**
 * Main entrypoint for parallel query worker processes.
 *
 * We reach this function from ParallelWorkerMain, so the setup necessary to
 * create a sensible parallel environment has already been done;
 * ParallelWorkerMain worries about stuff like the transaction state, combo
 * CID mappings, and GUC values, so we don't need to deal with any of that
 * here.
 *
 * Our job is to deal with concerns specific to the executor.  The parallel
 * group leader will have stored a serialized PlannedStmt, and it's our job
 * to execute that plan and write the resulting tuples to the appropriate
 * tuple queue.  Various bits of supporting information that we need in order
 * to do this are also stored in the dsm_segment and can be accessed through
 * the shm_toc.
 */
export function ParallelQueryMain(seg: dsm_segment, toc: shm_toc): void {
  let fpes: FixedParallelExecutorState = null;
  let buffer_usage: BufferUsage = null;
  let wal_usage: WalUsage = null;
  let receiver: DestReceiver = null;
  let queryDesc: QueryDesc = null;
  let instrumentation: SharedExecutorInstrumentation = null;
  let jit_instrumentation: SharedJitInstrumentation = null;
  let instrument_options: number = 0;
  let area_space: any = null;
  let area: dsa_area = null;
  // Get fixed-size state.
  fpes = FixedParallelExecutorState.of(shm_toc_lookup(toc, PARALLEL_KEY_EXECUTOR_FIXED, false));
  // Set up DestReceiver, SharedExecutorInstrumentation, and QueryDesc.
  receiver = ExecParallelGetReceiver(seg, toc);
  instrumentation = SharedExecutorInstrumentation.of(shm_toc_lookup(toc, PARALLEL_KEY_INSTRUMENTATION, true));
  if (instrumentation !== null) {
    instrument_options = instrumentation.instrument_options;
  }
  jit_instrumentation = SharedJitInstrumentation.of(shm_toc_lookup(toc, PARALLEL_KEY_JIT_INSTRUMENTATION, true));
  queryDesc = ExecParallelGetQueryDesc(toc, receiver, instrument_options);
  // Setting debug_query_string for individual workers
  set_debug_query_string(queryDesc.sourceText);
  // Report workers' query for monitoring purposes
  pgstat_report_activity(STATE_RUNNING, debug_query_string);
  // Attach to the dynamic shared memory area.
  area_space = shm_toc_lookup(toc, PARALLEL_KEY_DSA, false);
  area = dsa_attach_in_place(area_space, seg);
  // Start up the executor
  queryDesc.plannedstmt.jitFlags = fpes.jit_flags;
  ExecutorStart(queryDesc, fpes.eflags);
  // Special executor initialization steps for parallel workers
  queryDesc.planstate.state.es_query_dsa = area;
  if (fpes.param_exec !== 0) {
    let paramexec_space: Ptr = null;
    paramexec_space = dsa_get_address(area, fpes.param_exec);
    RestoreParamExecParams(paramexec_space, queryDesc.estate);
  }
  const pwcxt = new ParallelWorkerContext();
  pwcxt.toc = toc;
  pwcxt.seg = seg;
  ExecParallelInitializeWorker(queryDesc.planstate, pwcxt);
  // Pass down any tuple bound
  ExecSetTupleBound(fpes.tuples_needed, queryDesc.planstate);
  // Prepare to track buffer/WAL usage during query execution.
  //
  // We do this after starting up the executor to match what happens in the
  // leader, which also doesn't count buffer accesses and WAL activity that
  // occur during executor startup.
  InstrStartParallelQuery();
  // Run the plan.  If we specified a tuple bound, be careful not to demand
  // more tuples than that.
  ExecutorRun(queryDesc, ForwardScanDirection, BigInt.asUintN(64, fpes.tuples_needed < 0n ? 0n : fpes.tuples_needed));
  // Shut down the executor
  ExecutorFinish(queryDesc);
  // Report buffer/WAL usage during parallel execution.
  buffer_usage = BufferUsage.of(shm_toc_lookup(toc, PARALLEL_KEY_BUFFER_USAGE, false));
  wal_usage = WalUsage.of(shm_toc_lookup(toc, PARALLEL_KEY_WAL_USAGE, false));
  InstrEndParallelQuery(BufferUsage.at(buffer_usage, ParallelWorkerNumber), WalUsage.at(wal_usage, ParallelWorkerNumber));
  // Report instrumentation data if any instrumentation options are set.
  if (instrumentation !== null) {
    ExecParallelReportInstrumentation(queryDesc.planstate, instrumentation);
  }
  // Report JIT instrumentation data if any
  if (queryDesc.estate.es_jit !== null && jit_instrumentation !== null) {
    JitInstrumentation.at(jit_instrumentation.jit_instr, ParallelWorkerNumber).$set(queryDesc.estate.es_jit.instr);
  }
  // Must do this after capturing instrumentation.
  ExecutorEnd(queryDesc);
  // Cleanup.
  dsa_detach(area);
  FreeQueryDesc(queryDesc);
  receiver.rDestroy(receiver);
}

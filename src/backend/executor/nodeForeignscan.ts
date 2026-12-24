// nodeForeignscan.c
//   Routines to support scans of foreign tables
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeForeignscan.c
import { CreateTupleDescCopy } from '../access/common/tupdesc.ts';
import { ExecReScan } from './execAmi.ts';
import { ExecInitQual } from './execExpr.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecAssignScanProjectionInfoWithVarno, ExecScan, ExecScanReScan } from './execScan.ts';
import { ExecInitResultTypeTL, ExecInitScanTupleSlot, ExecTypeFromTL, TTSOpsHeapTuple } from './execTuples.ts';
import { ExecAssignExprContext, ExecOpenScanRelation } from './execUtils.ts';
import { GetFdwRoutineByServerId, GetFdwRoutineForRelation } from '../foreign/foreign.ts';
import { shm_toc_allocate, shm_toc_insert, shm_toc_lookup } from '../storage/ipc/shm_toc.ts';
import { MemoryContextReset, add_size } from '../utils/mmgr/mcxt.ts';
import { ExecQual } from '../../include/executor/executor.inline.ts';
import { ForeignScanState } from '../../include/nodes/execnodes.ts';
import { CMD_SELECT, T_ForeignScanState } from '../../include/nodes/nodes.ts';
import { INDEX_VAR } from '../../include/nodes/primnodes.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { alignDown, makeNode } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import type { ParallelContext, ParallelWorkerContext } from '../../include/access/parallel.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { Index } from '../../include/c.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { FdwRoutine } from '../../include/foreign/fdwapi.ts';
import type { AsyncRequest, EState, ExprContext, PlanState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { ForeignScan } from '../../include/nodes/plannodes.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'nodeForeignscan.c';

// INTERFACE ROUTINES
//
//   ExecForeignScan      scans a foreign table.
//   ExecInitForeignScan    creates and initializes state info.
//   ExecReScanForeignScan  rescans the foreign relation.
//   ExecEndForeignScan    releases any resources allocated.

/**
 *   ForeignNext
 *
 *   This is a workhorse for ExecForeignScan
 */
export function ForeignNext(node: ForeignScanState): TupleTableSlot {
  let slot: TupleTableSlot = null;
  const plan: ForeignScan = node.plan as any as ForeignScan;
  const econtext: ExprContext = node.ps_ExprContext;
  let oldcontext: MemoryContextData = null;
  // Call the Iterate function in short-lived context
  oldcontext = MemoryContextSwitchTo(econtext.ecxt_per_tuple_memory);
  if (plan.operation !== CMD_SELECT) {
    // direct modifications cannot be re-evaluated, so shouldn't get here
    // during EvalPlanQual processing
    slot = node.fdwroutine.IterateDirectModify(node);
  } else {
    slot = node.fdwroutine.IterateForeignScan(node);
  }
  MemoryContextSwitchTo(oldcontext);
  // Insert valid value into tableoid, the only actually-useful system
  // column.
  if (plan.fsSystemCol && !(slot === null || (slot.tts_flags & 2) !== 0)) {
    slot.tts_tableOid = node.ss_currentRelation.rd_id;
  }
  return slot;
}

/** ForeignRecheck -- access method routine to recheck a tuple in EvalPlanQual */
export function ForeignRecheck(node: ForeignScanState, slot: TupleTableSlot): boolean {
  const fdwroutine: FdwRoutine = node.fdwroutine;
  let econtext: ExprContext = null;
  // extract necessary information from foreign scan node
  econtext = node.ps_ExprContext;
  // Does the tuple meet the remote qual condition?
  econtext.ecxt_scantuple = slot;
  MemoryContextReset(econtext.ecxt_per_tuple_memory);
  // If an outer join is pushed down, RecheckForeignScan may need to store a
  // different tuple in the slot, because a different set of columns may go
  // to NULL upon recheck.  Otherwise, it shouldn't need to change the slot
  // contents, just return true or false to indicate whether the quals still
  // pass.  For simple cases, setting fdw_recheck_quals may be easier than
  // providing this callback.
  if (fdwroutine.RecheckForeignScan !== null && !fdwroutine.RecheckForeignScan(node, slot)) {
    return false;
  }
  return ExecQual(node.fdw_recheck_quals, econtext);
}

/**
 *   ExecForeignScan(node)
 *
 *   Fetches the next tuple from the FDW, checks local quals, and
 *   returns it.
 *   We call the ExecScan() routine and pass it the appropriate
 *   access method functions.
 */
export function ExecForeignScan(pstate: PlanState): TupleTableSlot {
  const node: ForeignScanState = pstate as any as ForeignScanState;
  const plan: ForeignScan = node.plan as any as ForeignScan;
  const estate: EState = node.state;
  // Ignore direct modifications when EvalPlanQual is active --- they are
  // irrelevant for EvalPlanQual rechecking
  if (estate.es_epq_active !== null && plan.operation !== CMD_SELECT) {
    return null;
  }
  return ExecScan(node, ForeignNext as any, ForeignRecheck as any);
}

/** ExecInitForeignScan */
export function ExecInitForeignScan(node: ForeignScan, estate: EState, eflags: number): ForeignScanState {
  let scanstate: ForeignScanState = null;
  let currentRelation: RelationData = null;
  const scanrelid: Index = node.scanrelid;
  let tlistvarno: number = 0;
  let fdwroutine: FdwRoutine = null;
  // check for unsupported flags
  // create state structure
  scanstate = makeNode(ForeignScanState, T_ForeignScanState);
  scanstate.plan = node;
  scanstate.state = estate;
  scanstate.ExecProcNode = ExecForeignScan;
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, scanstate);
  // open the scan relation, if any; also acquire function pointers from the
  // FDW's handler
  if (scanrelid > 0) {
    currentRelation = ExecOpenScanRelation(estate, scanrelid, eflags);
    scanstate.ss_currentRelation = currentRelation;
    fdwroutine = GetFdwRoutineForRelation(currentRelation, true);
  } else {
    // We can't use the relcache, so get fdwroutine the hard way
    fdwroutine = GetFdwRoutineByServerId(node.fs_server);
  }
  // Determine the scan tuple type.  If the FDW provided a targetlist
  // describing the scan tuples, use that; else use base relation's rowtype.
  if (node.fdw_scan_tlist !== null || currentRelation === null) {
    let scan_tupdesc: TupleDescData = null;
    scan_tupdesc = ExecTypeFromTL(node.fdw_scan_tlist);
    ExecInitScanTupleSlot(estate, scanstate, scan_tupdesc, TTSOpsHeapTuple, 0);
    // Node's targetlist will contain Vars with varno = INDEX_VAR
    tlistvarno = INDEX_VAR;
  } else {
    let scan_tupdesc: TupleDescData = null;
    // don't trust FDWs to return tuples fulfilling NOT NULL constraints
    scan_tupdesc = CreateTupleDescCopy(currentRelation.rd_att);
    ExecInitScanTupleSlot(estate, scanstate, scan_tupdesc, TTSOpsHeapTuple, 0);
    // Node's targetlist will contain Vars with varno = scanrelid
    tlistvarno = scanrelid | 0;
  }
  // Don't know what an FDW might return
  scanstate.scanopsfixed = false;
  scanstate.scanopsset = true;
  // Initialize result slot, type and projection.
  ExecInitResultTypeTL(scanstate);
  ExecAssignScanProjectionInfoWithVarno(scanstate, tlistvarno);
  // initialize child expressions
  scanstate.qual = ExecInitQual(node.qual, scanstate);
  scanstate.fdw_recheck_quals = ExecInitQual(node.fdw_recheck_quals, scanstate);
  // Determine whether to scan the foreign relation asynchronously or not;
  // this has to be kept in sync with the code in ExecInitAppend().
  scanstate.async_capable = node.async_capable && estate.es_epq_active === null;
  // Initialize FDW-related state.
  scanstate.fdwroutine = fdwroutine;
  scanstate.fdw_state = null;
  // For the FDW's convenience, look up the modification target relation's
  // ResultRelInfo.  The ModifyTable node should have initialized it for us,
  // see ExecInitModifyTable.
  //
  // Don't try to look up the ResultRelInfo when EvalPlanQual is active,
  // though.  Direct modifications cannot be re-evaluated as part of
  // EvalPlanQual.  The lookup wouldn't work anyway because during
  // EvalPlanQual processing, EvalPlanQual only initializes the subtree
  // under the ModifyTable, and doesn't run ExecInitModifyTable.
  if (node.resultRelation > 0 && estate.es_epq_active === null) {
    if (estate.es_result_relations === null || estate.es_result_relations[(node.resultRelation - 1) >>> 0] === null) {
      throw elog(21, $c, 257, 'ExecInitForeignScan')("result relation not initialized");
    }
    scanstate.resultRelInfo = estate.es_result_relations[(node.resultRelation - 1) >>> 0];
  }
  // Initialize any outer plan.
  if (node.lefttree) {
    scanstate.lefttree = ExecInitNode(node.lefttree, estate, eflags);
  }
  // Tell the FDW to initialize the scan.
  if (node.operation !== CMD_SELECT) {
    // Direct modifications cannot be re-evaluated by EvalPlanQual, so
    // don't bother preparing the FDW.
    //
    // In case of an inherited UPDATE/DELETE with foreign targets there
    // can be direct-modify ForeignScan nodes in the EvalPlanQual subtree,
    // so we need to ignore such ForeignScan nodes during EvalPlanQual
    // processing.  See also ExecForeignScan/ExecReScanForeignScan.
    if (estate.es_epq_active === null) {
      fdwroutine.BeginDirectModify(scanstate, eflags);
    }
  } else {
    fdwroutine.BeginForeignScan(scanstate, eflags);
  }
  return scanstate;
}

/**
 *   ExecEndForeignScan
 *
 *   frees any storage allocated through C routines.
 */
export function ExecEndForeignScan(node: ForeignScanState): void {
  const plan: ForeignScan = node.plan as any as ForeignScan;
  const estate: EState = node.state;
  // Let the FDW shut down
  if (plan.operation !== CMD_SELECT) {
    if (estate.es_epq_active === null) {
      node.fdwroutine.EndDirectModify(node);
    }
  } else {
    node.fdwroutine.EndForeignScan(node);
  }
  // Shut down any outer plan.
  if (node.lefttree) {
    ExecEndNode(node.lefttree);
  }
}

/**
 *   ExecReScanForeignScan
 *
 *   Rescans the relation.
 */
export function ExecReScanForeignScan(node: ForeignScanState): void {
  const plan: ForeignScan = node.plan as any as ForeignScan;
  const estate: EState = node.state;
  const outerPlan: PlanState = node.lefttree;
  // Ignore direct modifications when EvalPlanQual is active --- they are
  // irrelevant for EvalPlanQual rechecking
  if (estate.es_epq_active !== null && plan.operation !== CMD_SELECT) {
    return;
  }
  node.fdwroutine.ReScanForeignScan(node);
  // If chgParam of subnode is not null then plan will be re-scanned by
  // first ExecProcNode.  outerPlan may also be NULL, in which case there is
  // nothing to rescan at all.
  if (outerPlan !== null && outerPlan.chgParam === null) {
    ExecReScan(outerPlan);
  }
  ExecScanReScan(node);
}

/**
 *   ExecForeignScanEstimate
 *
 *   Informs size of the parallel coordination information, if any
 */
export function ExecForeignScanEstimate(node: ForeignScanState, pcxt: ParallelContext): void {
  const fdwroutine: FdwRoutine = node.fdwroutine;
  if (fdwroutine.EstimateDSMForeignScan) {
    node.pscan_len = fdwroutine.EstimateDSMForeignScan(node, pcxt);
    pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(node.pscan_len + 31, 32));
    pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
  }
}

/**
 *   ExecForeignScanInitializeDSM
 *
 *   Initialize the parallel coordination information
 */
export function ExecForeignScanInitializeDSM(node: ForeignScanState, pcxt: ParallelContext): void {
  const fdwroutine: FdwRoutine = node.fdwroutine;
  if (fdwroutine.InitializeDSMForeignScan) {
    const plan_node_id: number = node.plan.plan_node_id;
    let coordinate: any = null;
    coordinate = shm_toc_allocate(pcxt.toc, node.pscan_len);
    fdwroutine.InitializeDSMForeignScan(node, pcxt, coordinate);
    shm_toc_insert(pcxt.toc, BigInt.asUintN(64, BigInt(plan_node_id)), coordinate);
  }
}

/**
 *   ExecForeignScanReInitializeDSM
 *
 *   Reset shared state before beginning a fresh scan.
 */
export function ExecForeignScanReInitializeDSM(node: ForeignScanState, pcxt: ParallelContext): void {
  const fdwroutine: FdwRoutine = node.fdwroutine;
  if (fdwroutine.ReInitializeDSMForeignScan) {
    const plan_node_id: number = node.plan.plan_node_id;
    let coordinate: any = null;
    coordinate = shm_toc_lookup(pcxt.toc, BigInt.asUintN(64, BigInt(plan_node_id)), false);
    fdwroutine.ReInitializeDSMForeignScan(node, pcxt, coordinate);
  }
}

/**
 *   ExecForeignScanInitializeWorker
 *
 *   Initialization according to the parallel coordination information
 */
export function ExecForeignScanInitializeWorker(node: ForeignScanState, pwcxt: ParallelWorkerContext): void {
  const fdwroutine: FdwRoutine = node.fdwroutine;
  if (fdwroutine.InitializeWorkerForeignScan) {
    const plan_node_id: number = node.plan.plan_node_id;
    let coordinate: any = null;
    coordinate = shm_toc_lookup(pwcxt.toc, BigInt.asUintN(64, BigInt(plan_node_id)), false);
    fdwroutine.InitializeWorkerForeignScan(node, pwcxt.toc, coordinate);
  }
}

/**
 *   ExecShutdownForeignScan
 *
 *   Gives FDW chance to stop asynchronous resource consumption
 *   and release any resources still held.
 */
export function ExecShutdownForeignScan(node: ForeignScanState): void {
  const fdwroutine: FdwRoutine = node.fdwroutine;
  if (fdwroutine.ShutdownForeignScan) {
    fdwroutine.ShutdownForeignScan(node);
  }
}

/**
 *   ExecAsyncForeignScanRequest
 *
 *   Asynchronously request a tuple from a designed async-capable node
 */
export function ExecAsyncForeignScanRequest(areq: AsyncRequest): void {
  const node: ForeignScanState = areq.requestee as any as ForeignScanState;
  const fdwroutine: FdwRoutine = node.fdwroutine;
  fdwroutine.ForeignAsyncRequest(areq);
}

/**
 *   ExecAsyncForeignScanConfigureWait
 *
 *   In async mode, configure for a wait
 */
export function ExecAsyncForeignScanConfigureWait(areq: AsyncRequest): void {
  const node: ForeignScanState = areq.requestee as any as ForeignScanState;
  const fdwroutine: FdwRoutine = node.fdwroutine;
  fdwroutine.ForeignAsyncConfigureWait(areq);
}

/**
 *   ExecAsyncForeignScanNotify
 *
 *   Callback invoked when a relevant event has occurred
 */
export function ExecAsyncForeignScanNotify(areq: AsyncRequest): void {
  const node: ForeignScanState = areq.requestee as any as ForeignScanState;
  const fdwroutine: FdwRoutine = node.fdwroutine;
  fdwroutine.ForeignAsyncNotify(areq);
}

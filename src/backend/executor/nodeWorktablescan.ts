// nodeWorktablescan.c
//   routines to handle WorkTableScan nodes.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeWorktablescan.c
import { ExecInitQual } from './execExpr.ts';
import { ExecAssignScanProjectionInfo, ExecScan, ExecScanReScan } from './execScan.ts';
import { ExecInitResultTypeTL, ExecInitScanTupleSlot, TTSOpsMinimalTuple } from './execTuples.ts';
import { ExecAssignExprContext, ExecAssignScanType, ExecGetResultType } from './execUtils.ts';
import { tuplestore_gettupleslot, tuplestore_rescan } from '../utils/sort/tuplestore.ts';
import { ExecClearTuple } from '../../include/executor/tuptable.inline.ts';
import { WorkTableScanState } from '../../include/nodes/execnodes.ts';
import { T_WorkTableScanState } from '../../include/nodes/nodes.ts';
import { ParamExecData } from '../../include/nodes/params.ts';
import { makeNode } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';
import type { Tuplestorestate } from '../utils/sort/tuplestore.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, PlanState } from '../../include/nodes/execnodes.ts';
import type { WorkTableScan } from '../../include/nodes/plannodes.ts';

/**
 *   WorkTableScanNext
 *
 *   This is a workhorse for ExecWorkTableScan
 */
export function WorkTableScanNext(node: WorkTableScanState): TupleTableSlot {
  let slot: TupleTableSlot = null;
  let tuplestorestate: Tuplestorestate = null;
  // get information from the estate and scan state
  //
  // Note: we intentionally do not support backward scan.  Although it would
  // take only a couple more lines here, it would force nodeRecursiveunion.c
  // to create the tuplestore with backward scan enabled, which has a
  // performance cost.  In practice backward scan is never useful for a
  // worktable plan node, since it cannot appear high enough in the plan
  // tree of a scrollable cursor to be exposed to a backward-scan
  // requirement.  So it's not worth expending effort to support it.
  //
  // Note: we are also assuming that this node is the only reader of the
  // worktable.  Therefore, we don't need a private read pointer for the
  // tuplestore, nor do we need to tell tuplestore_gettupleslot to copy.
  tuplestorestate = node.rustate.working_table;
  // Get the next tuple from tuplestore. Return NULL if no more tuples.
  slot = node.ss_ScanTupleSlot;
  tuplestore_gettupleslot(tuplestorestate, true, false, slot);
  return slot;
}

/** WorkTableScanRecheck -- access method routine to recheck a tuple in EvalPlanQual */
export function WorkTableScanRecheck(node: WorkTableScanState, slot: TupleTableSlot): boolean {
  // nothing to check
  return true;
}

/**
 *   ExecWorkTableScan(node)
 *
 *   Scans the worktable sequentially and returns the next qualifying tuple.
 *   We call the ExecScan() routine and pass it the appropriate
 *   access method functions.
 */
export function ExecWorkTableScan(pstate: PlanState): TupleTableSlot {
  const node: WorkTableScanState = pstate as any as WorkTableScanState;
  // On the first call, find the ancestor RecursiveUnion's state via the
  // Param slot reserved for it.  (We can't do this during node init because
  // there are corner cases where we'll get the init call before the
  // RecursiveUnion does.)
  if (node.rustate === null) {
    const plan: WorkTableScan = node.plan as any as WorkTableScan;
    const estate: EState = node.state;
    let param: ParamExecData = null;
    param = ParamExecData.at(estate.es_param_exec_vals, plan.wtParam);
    node.rustate = DatumGetPointer(param.value);
    // The scan tuple type (ie, the rowtype we expect to find in the work
    // table) is the same as the result rowtype of the ancestor
    // RecursiveUnion node.  Note this depends on the assumption that
    // RecursiveUnion doesn't allow projection.
    ExecAssignScanType(node, ExecGetResultType(node.rustate));
    // Now we can initialize the projection info.  This must be completed
    // before we can call ExecScan().
    ExecAssignScanProjectionInfo(node);
  }
  return ExecScan(node, WorkTableScanNext as any, WorkTableScanRecheck as any);
}

/** ExecInitWorkTableScan */
export function ExecInitWorkTableScan(node: WorkTableScan, estate: EState, eflags: number): WorkTableScanState {
  let scanstate: WorkTableScanState = null;
  // check for unsupported flags
  // WorkTableScan should not have any children.
  // create new WorkTableScanState for node
  scanstate = makeNode(WorkTableScanState, T_WorkTableScanState);
  scanstate.plan = node;
  scanstate.state = estate;
  scanstate.ExecProcNode = ExecWorkTableScan;
  scanstate.rustate = null; // we'll set this later
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, scanstate);
  // tuple table initialization
  ExecInitResultTypeTL(scanstate);
  // signal that return type is not yet known
  scanstate.resultopsset = true;
  scanstate.resultopsfixed = false;
  ExecInitScanTupleSlot(estate, scanstate, null, TTSOpsMinimalTuple, 0);
  // initialize child expressions
  scanstate.qual = ExecInitQual(node.qual, scanstate);
  // Do not yet initialize projection info, see ExecWorkTableScan() for
  // details.
  return scanstate;
}

/**
 *   ExecReScanWorkTableScan
 *
 *   Rescans the relation.
 */
export function ExecReScanWorkTableScan(node: WorkTableScanState): void {
  if (node.ps_ResultTupleSlot) {
    ExecClearTuple(node.ps_ResultTupleSlot);
  }
  ExecScanReScan(node);
  // No need (or way) to rescan if ExecWorkTableScan not called yet
  if (node.rustate) {
    tuplestore_rescan(node.rustate.working_table);
  }
}

// nodeSubqueryscan.c
//   Support routines for scanning subqueries (subselects in rangetable).
//
// This is just enough different from sublinks (nodeSubplan.c) to mean that
// we need two sets of code.  Ought to look at trying to unify the cases.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeSubqueryscan.c
import { ExecReScan } from './execAmi.ts';
import { ExecInitQual } from './execExpr.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecAssignScanProjectionInfo, ExecScan, ExecScanReScan } from './execScan.ts';
import { ExecInitResultTypeTL, ExecInitScanTupleSlot } from './execTuples.ts';
import { ExecAssignExprContext, ExecGetResultSlotOps, ExecGetResultType, UpdateChangedParamSet } from './execUtils.ts';
import { ExecProcNode } from '../../include/executor/executor.inline.ts';
import { SubqueryScanState } from '../../include/nodes/execnodes.ts';
import { T_SubqueryScanState } from '../../include/nodes/nodes.ts';
import { makeNode } from '../../runtime/c.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, PlanState } from '../../include/nodes/execnodes.ts';
import type { SubqueryScan } from '../../include/nodes/plannodes.ts';

// INTERFACE ROUTINES
//   ExecSubqueryScan      scans a subquery.
//   ExecSubqueryNext      retrieve next tuple in sequential order.
//   ExecInitSubqueryScan    creates and initializes a subqueryscan node.
//   ExecEndSubqueryScan      releases any storage allocated.
//   ExecReScanSubqueryScan    rescans the relation

// Scan Support

/**
 *   SubqueryNext
 *
 *   This is a workhorse for ExecSubqueryScan
 */
export function SubqueryNext(node: SubqueryScanState): TupleTableSlot {
  let slot: TupleTableSlot = null;
  // Get the next tuple from the sub-query.
  slot = ExecProcNode(node.subplan);
  // We just return the subplan's result slot, rather than expending extra
  // cycles for ExecCopySlot().  (Our own ScanTupleSlot is used only for
  // EvalPlanQual rechecks.)
  return slot;
}

/** SubqueryRecheck -- access method routine to recheck a tuple in EvalPlanQual */
export function SubqueryRecheck(node: SubqueryScanState, slot: TupleTableSlot): boolean {
  // nothing to check
  return true;
}

/**
 *   ExecSubqueryScan(node)
 *
 *   Scans the subquery sequentially and returns the next qualifying
 *   tuple.
 *   We call the ExecScan() routine and pass it the appropriate
 *   access method functions.
 */
export function ExecSubqueryScan(pstate: PlanState): TupleTableSlot {
  const node: SubqueryScanState = pstate as any as SubqueryScanState;
  return ExecScan(node, SubqueryNext as any, SubqueryRecheck as any);
}

/** ExecInitSubqueryScan */
export function ExecInitSubqueryScan(node: SubqueryScan, estate: EState, eflags: number): SubqueryScanState {
  let subquerystate: SubqueryScanState = null;
  // check for unsupported flags
  // SubqueryScan should not have any "normal" children
  // create state structure
  subquerystate = makeNode(SubqueryScanState, T_SubqueryScanState);
  subquerystate.plan = node;
  subquerystate.state = estate;
  subquerystate.ExecProcNode = ExecSubqueryScan;
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, subquerystate);
  // initialize subquery
  subquerystate.subplan = ExecInitNode(node.subplan, estate, eflags);
  // Initialize scan slot and type (needed by ExecAssignScanProjectionInfo)
  ExecInitScanTupleSlot(estate, subquerystate, ExecGetResultType(subquerystate.subplan), ExecGetResultSlotOps(subquerystate.subplan, null), 0);
  // The slot used as the scantuple isn't the slot above (outside of EPQ),
  // but the one from the node below.
  subquerystate.scanopsset = true;
  subquerystate.scanops = ExecGetResultSlotOps(subquerystate.subplan, subquerystate.scanopsfixed$);
  subquerystate.resultopsset = true;
  subquerystate.resultops = subquerystate.scanops;
  subquerystate.resultopsfixed = subquerystate.scanopsfixed;
  // Initialize result type and projection.
  ExecInitResultTypeTL(subquerystate);
  ExecAssignScanProjectionInfo(subquerystate);
  // initialize child expressions
  subquerystate.qual = ExecInitQual(node.qual, subquerystate);
  return subquerystate;
}

/**
 *   ExecEndSubqueryScan
 *
 *   frees any storage allocated through C routines.
 */
export function ExecEndSubqueryScan(node: SubqueryScanState): void {
  // close down subquery
  ExecEndNode(node.subplan);
}

/**
 *   ExecReScanSubqueryScan
 *
 *   Rescans the relation.
 */
export function ExecReScanSubqueryScan(node: SubqueryScanState): void {
  ExecScanReScan(node);
  // ExecReScan doesn't know about my subplan, so I have to do
  // changed-parameter signaling myself.  This is just as well, because the
  // subplan has its own memory context in which its chgParam state lives.
  if (node.chgParam !== null) {
    UpdateChangedParamSet(node.subplan, node.chgParam);
  }
  // if chgParam of subnode is not null then plan will be re-scanned by
  // first ExecProcNode.
  if (node.subplan.chgParam === null) {
    ExecReScan(node.subplan);
  }
}

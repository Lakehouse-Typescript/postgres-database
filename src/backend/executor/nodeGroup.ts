// nodeGroup.c
//   Routines to handle group nodes (used for queries with GROUP BY clause).
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// DESCRIPTION
//   The Group node is designed for handling queries with a GROUP BY clause.
//   Its outer plan must deliver tuples that are sorted in the order
//   specified by the grouping columns (ie. tuples from the same group are
//   consecutive).  That way, we just have to compare adjacent tuples to
//   locate group boundaries.
//
// IDENTIFICATION
//   src/backend/executor/nodeGroup.c
import { ExecReScan } from './execAmi.ts';
import { ExecInitQual } from './execExpr.ts';
import { execTuplesMatchPrepare } from './execGrouping.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecInitResultTupleSlotTL, TTSOpsVirtual } from './execTuples.ts';
import { ExecAssignExprContext, ExecAssignProjectionInfo, ExecCreateScanSlotFromOuterPlan, ExecGetResultSlotOps, ExecGetResultType } from './execUtils.ts';
import { ExecProcNode, ExecProject, ExecQual, ExecQualAndReset } from '../../include/executor/executor.inline.ts';
import { ExecClearTuple, ExecCopySlot } from '../../include/executor/tuptable.inline.ts';
import { GroupState } from '../../include/nodes/execnodes.ts';
import { T_GroupState } from '../../include/nodes/nodes.ts';
import { makeNode } from '../../runtime/c.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { TupleTableSlot, TupleTableSlotOps } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, PlanState } from '../../include/nodes/execnodes.ts';
import type { Group } from '../../include/nodes/plannodes.ts';

/**
 *  ExecGroup -
 *
 *   Return one tuple for each group of matching input tuples.
 */
export function ExecGroup(pstate: PlanState): TupleTableSlot {
  const node: GroupState = pstate as any as GroupState;
  let econtext: ExprContext = null;
  let firsttupleslot: TupleTableSlot = null;
  let outerslot: TupleTableSlot = null;
  CHECK_FOR_INTERRUPTS();
  // get state info from node
  if (node.grp_done) {
    return null;
  }
  econtext = node.ps_ExprContext;
  // The ScanTupleSlot holds the (copied) first tuple of each group.
  firsttupleslot = node.ss_ScanTupleSlot;
  // We need not call ResetExprContext here because ExecQualAndReset() will
  // reset the per-tuple memory context once per input tuple.
  // If first time through, acquire first input tuple and determine whether
  // to return it or not.
  if (firsttupleslot === null || (firsttupleslot.tts_flags & 2) !== 0) {
    outerslot = ExecProcNode(node.lefttree);
    if (outerslot === null || (outerslot.tts_flags & 2) !== 0) {
      // empty input, so return nothing
      node.grp_done = true;
      return null;
    }
    // Copy tuple into firsttupleslot
    ExecCopySlot(firsttupleslot, outerslot);
    // Set it up as input for qual test and projection.  The expressions
    // will access the input tuple as varno OUTER.
    econtext.ecxt_outertuple = firsttupleslot;
    // Check the qual (HAVING clause); if the group does not match, ignore
    // it and fall into scan loop.
    if (ExecQual(node.qual, econtext)) {
      // Form and return a projection tuple using the first input tuple.
      return ExecProject(node.ps_ProjInfo);
    } else {
      if (node.instrument) {
        node.instrument.nfiltered1 += 1;
      }
    }
  }
  // This loop iterates once per input tuple group.  At the head of the
  // loop, we have finished processing the first tuple of the group and now
  // need to scan over all the other group members.
  for (;;) {
    // Scan over all remaining tuples that belong to this group
    for (;;) {
      outerslot = ExecProcNode(node.lefttree);
      if (outerslot === null || (outerslot.tts_flags & 2) !== 0) {
        // no more groups, so we're done
        node.grp_done = true;
        return null;
      }
      // Compare with first tuple and see if this tuple is of the same
      // group.  If so, ignore it and keep scanning.
      econtext.ecxt_innertuple = firsttupleslot;
      econtext.ecxt_outertuple = outerslot;
      if (!ExecQualAndReset(node.eqfunction, econtext)) {
        break;
      }
    }
    // We have the first tuple of the next input group.  See if we want to
    // return it.
    // Copy tuple, set up as input for qual test and projection
    ExecCopySlot(firsttupleslot, outerslot);
    econtext.ecxt_outertuple = firsttupleslot;
    // Check the qual (HAVING clause); if the group does not match, ignore
    // it and loop back to scan the rest of the group.
    if (ExecQual(node.qual, econtext)) {
      // Form and return a projection tuple using the first input tuple.
      return ExecProject(node.ps_ProjInfo);
    } else {
      if (node.instrument) {
        node.instrument.nfiltered1 += 1;
      }
    }
  }
}

/**
 * ExecInitGroup
 *
 * Creates the run-time information for the group node produced by the
 * planner and initializes its outer subtree
 */
export function ExecInitGroup(node: Group, estate: EState, eflags: number): GroupState {
  let grpstate: GroupState = null;
  let tts_ops: TupleTableSlotOps = null;
  // check for unsupported flags
  // create state structure
  grpstate = makeNode(GroupState, T_GroupState);
  grpstate.plan = node;
  grpstate.state = estate;
  grpstate.ExecProcNode = ExecGroup;
  grpstate.grp_done = false;
  // create expression context
  ExecAssignExprContext(estate, grpstate);
  // initialize child nodes
  grpstate.lefttree = ExecInitNode(node.lefttree, estate, eflags);
  // Initialize scan slot and type.
  tts_ops = ExecGetResultSlotOps(grpstate.lefttree, null);
  ExecCreateScanSlotFromOuterPlan(estate, grpstate, tts_ops);
  // Initialize result slot, type and projection.
  ExecInitResultTupleSlotTL(grpstate, TTSOpsVirtual);
  ExecAssignProjectionInfo(grpstate, null);
  // initialize child expressions
  grpstate.qual = ExecInitQual(node.qual, grpstate);
  // Precompute fmgr lookup data for inner loop
  grpstate.eqfunction = execTuplesMatchPrepare(ExecGetResultType(grpstate.lefttree), node.numCols, node.grpColIdx, node.grpOperators, node.grpCollations, grpstate);
  return grpstate;
}

/** ExecEndGroup(node) */
export function ExecEndGroup(node: GroupState): void {
  let outerPlan: PlanState = null;
  outerPlan = node.lefttree;
  ExecEndNode(outerPlan);
}

export function ExecReScanGroup(node: GroupState): void {
  const outerPlan: PlanState = node.lefttree;
  node.grp_done = false;
  // must clear first tuple
  ExecClearTuple(node.ss_ScanTupleSlot);
  // if chgParam of subnode is not null then plan will be re-scanned by
  // first ExecProcNode.
  if (outerPlan.chgParam === null) {
    ExecReScan(outerPlan);
  }
}

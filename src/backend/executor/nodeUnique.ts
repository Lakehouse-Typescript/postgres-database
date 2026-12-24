// nodeUnique.c
//   Routines to handle unique'ing of queries where appropriate
//
// Unique is a very simple node type that just filters out duplicate
// tuples from a stream of sorted tuples from its subplan.  It's essentially
// a dumbed-down form of Group: the duplicate-removal functionality is
// identical.  However, Unique doesn't do projection nor qual checking,
// so it's marginally more efficient for cases where neither is needed.
// (It's debatable whether the savings justifies carrying two plan node
// types, though.)
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeUnique.c
import { ExecReScan } from './execAmi.ts';
import { execTuplesMatchPrepare } from './execGrouping.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecInitResultTupleSlotTL, TTSOpsMinimalTuple } from './execTuples.ts';
import { ExecAssignExprContext, ExecGetResultType } from './execUtils.ts';
import { ExecProcNode, ExecQualAndReset } from '../../include/executor/executor.inline.ts';
import { ExecClearTuple, ExecCopySlot } from '../../include/executor/tuptable.inline.ts';
import { UniqueState } from '../../include/nodes/execnodes.ts';
import { T_UniqueState } from '../../include/nodes/nodes.ts';
import { makeNode } from '../../runtime/c.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, PlanState } from '../../include/nodes/execnodes.ts';
import type { Unique } from '../../include/nodes/plannodes.ts';

// INTERFACE ROUTINES
//   ExecUnique    - generate a unique'd temporary relation
//   ExecInitUnique  - initialize node and subnodes
//   ExecEndUnique  - shutdown node and subnodes
//
// NOTES
//   Assumes tuples returned from subplan arrive in
//   sorted order.

/** ExecUnique */
export function ExecUnique(pstate: PlanState): TupleTableSlot {
  const node: UniqueState = pstate as any as UniqueState;
  const econtext: ExprContext = node.ps_ExprContext;
  let resultTupleSlot: TupleTableSlot = null;
  let slot: TupleTableSlot = null;
  let outerPlan: PlanState = null;
  CHECK_FOR_INTERRUPTS();
  // get information from the node
  outerPlan = node.lefttree;
  resultTupleSlot = node.ps_ResultTupleSlot;
  // now loop, returning only non-duplicate tuples. We assume that the
  // tuples arrive in sorted order so we can detect duplicates easily. The
  // first tuple of each group is returned.
  for (;;) {
    // fetch a tuple from the outer subplan
    slot = ExecProcNode(outerPlan);
    if (slot === null || (slot.tts_flags & 2) !== 0) {
      // end of subplan, so we're done
      ExecClearTuple(resultTupleSlot);
      return null;
    }
    // Always return the first tuple from the subplan.
    if (resultTupleSlot === null || (resultTupleSlot.tts_flags & 2) !== 0) {
      break;
    }
    // Else test if the new tuple and the previously returned tuple match.
    // If so then we loop back and fetch another new tuple from the
    // subplan.
    econtext.ecxt_innertuple = slot;
    econtext.ecxt_outertuple = resultTupleSlot;
    if (!ExecQualAndReset(node.eqfunction, econtext)) {
      break;
    }
  }
  // We have a new tuple different from the previous saved tuple (if any).
  // Save it and return it.  We must copy it because the source subplan
  // won't guarantee that this source tuple is still accessible after
  // fetching the next source tuple.
  return ExecCopySlot(resultTupleSlot, slot);
}

/**
 *   ExecInitUnique
 *
 *   This initializes the unique node state structures and
 *   the node's subplan.
 */
export function ExecInitUnique(node: Unique, estate: EState, eflags: number): UniqueState {
  let uniquestate: UniqueState = null;
  // check for unsupported flags
  // create state structure
  uniquestate = makeNode(UniqueState, T_UniqueState);
  uniquestate.plan = node;
  uniquestate.state = estate;
  uniquestate.ExecProcNode = ExecUnique;
  // create expression context
  ExecAssignExprContext(estate, uniquestate);
  // then initialize outer plan
  uniquestate.lefttree = ExecInitNode(node.lefttree, estate, eflags);
  // Initialize result slot and type. Unique nodes do no projections, so
  // initialize projection info for this node appropriately.
  ExecInitResultTupleSlotTL(uniquestate, TTSOpsMinimalTuple);
  uniquestate.ps_ProjInfo = null;
  // Precompute fmgr lookup data for inner loop
  uniquestate.eqfunction = execTuplesMatchPrepare(ExecGetResultType(uniquestate.lefttree), node.numCols, node.uniqColIdx, node.uniqOperators, node.uniqCollations, uniquestate);
  return uniquestate;
}

/**
 *   ExecEndUnique
 *
 *   This shuts down the subplan and frees resources allocated
 *   to this node.
 */
export function ExecEndUnique(node: UniqueState): void {
  ExecEndNode(node.lefttree);
}

export function ExecReScanUnique(node: UniqueState): void {
  const outerPlan: PlanState = node.lefttree;
  // must clear result tuple so first input tuple is returned
  ExecClearTuple(node.ps_ResultTupleSlot);
  // if chgParam of subnode is not null then plan will be re-scanned by
  // first ExecProcNode.
  if (outerPlan.chgParam === null) {
    ExecReScan(outerPlan);
  }
}

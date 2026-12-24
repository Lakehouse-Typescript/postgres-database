// nodeResult.c
//   support for constant nodes needing special code.
//
// DESCRIPTION
//
//   Result nodes are used in queries where no relations are scanned.
//   Examples of such queries are:
//
//       select 1 * 2
//
//       insert into emp values ('mike', 15000)
//
//   (Remember that in an INSERT or UPDATE, we need a plan tree that
//   generates the new rows.)
//
//   Result nodes are also used to optimise queries with constant
//   qualifications (ie, quals that do not depend on the scanned data),
//   such as:
//
//       select * from emp where 2 > 1
//
//   In this case, the plan generated is
//
//           Result  (with 2 > 1 qual)
//           /
//          SeqScan (emp.*)
//
//   At runtime, the Result node evaluates the constant qual once,
//   which is shown by EXPLAIN as a One-Time Filter.  If it's
//   false, we can return an empty result set without running the
//   controlled plan at all.  If it's true, we run the controlled
//   plan normally and pass back the results.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/executor/nodeResult.c
import { ExecMarkPos, ExecReScan, ExecRestrPos } from './execAmi.ts';
import { ExecInitQual } from './execExpr.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecInitResultTupleSlotTL, TTSOpsVirtual } from './execTuples.ts';
import { ExecAssignExprContext, ExecAssignProjectionInfo } from './execUtils.ts';
import { MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { ExecProcNode, ExecProject, ExecQual } from '../../include/executor/executor.inline.ts';
import { ResultState } from '../../include/nodes/execnodes.ts';
import { T_ResultState } from '../../include/nodes/nodes.ts';
import { makeNode } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, PlanState } from '../../include/nodes/execnodes.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { Result } from '../../include/nodes/plannodes.ts';

/** For error reports. */
const $c = 'nodeResult.c';

/**
 *   ExecResult(node)
 *
 *   returns the tuples from the outer plan which satisfy the
 *   qualification clause.  Since result nodes with right
 *   subtrees are never planned, we ignore the right subtree
 *   entirely (for now).. -cim 10/7/89
 *
 *   The qualification containing only constant clauses are
 *   checked first before any processing is done. It always returns
 *   'nil' if the constant qualification is not satisfied.
 */
export function ExecResult(pstate: PlanState): TupleTableSlot {
  const node: ResultState = pstate as any as ResultState;
  let outerTupleSlot: TupleTableSlot = null;
  let outerPlan: PlanState = null;
  let econtext: ExprContext = null;
  CHECK_FOR_INTERRUPTS();
  econtext = node.ps_ExprContext;
  // check constant qualifications like (2 > 1), if not already done
  if (node.rs_checkqual) {
    const qualResult: boolean = ExecQual(node.resconstantqual, econtext);
    node.rs_checkqual = false;
    if (!qualResult) {
      node.rs_done = true;
      return null;
    }
  }
  // Reset per-tuple memory context to free any expression evaluation
  // storage allocated in the previous tuple cycle.
  MemoryContextReset(econtext.ecxt_per_tuple_memory);
  // if rs_done is true then it means that we were asked to return a
  // constant tuple and we already did the last time ExecResult() was
  // called, OR that we failed the constant qual check. Either way, now we
  // are through.
  if (!node.rs_done) {
    outerPlan = node.lefttree;
    if (outerPlan !== null) {
      // retrieve tuples from the outer plan until there are no more.
      outerTupleSlot = ExecProcNode(outerPlan);
      if (outerTupleSlot === null || (outerTupleSlot.tts_flags & 2) !== 0) {
        return null;
      }
      // prepare to compute projection expressions, which will expect to
      // access the input tuples as varno OUTER.
      econtext.ecxt_outertuple = outerTupleSlot;
    } else {
      // if we don't have an outer plan, then we are just generating the
      // results from a constant target list.  Do it only once.
      node.rs_done = true;
    }
    // form the result tuple using ExecProject(), and return it
    return ExecProject(node.ps_ProjInfo);
  }
  return null;
}

/** ExecResultMarkPos */
export function ExecResultMarkPos(node: ResultState): void {
  const outerPlan: PlanState = node.lefttree;
  if (outerPlan !== null) {
    ExecMarkPos(outerPlan);
  } else {
    elog(13, $c, 153, 'ExecResultMarkPos')?.("Result nodes do not support mark/restore");
  }
}

/** ExecResultRestrPos */
export function ExecResultRestrPos(node: ResultState): void {
  const outerPlan: PlanState = node.lefttree;
  if (outerPlan !== null) {
    ExecRestrPos(outerPlan);
  } else {
    throw elog(21, $c, 168, 'ExecResultRestrPos')("Result nodes do not support mark/restore");
  }
}

/**
 *   ExecInitResult
 *
 *   Creates the run-time state information for the result node
 *   produced by the planner and initializes outer relations
 *   (child nodes).
 */
export function ExecInitResult(node: Result, estate: EState, eflags: number): ResultState {
  let resstate: ResultState = null;
  // check for unsupported flags
  // create state structure
  resstate = makeNode(ResultState, T_ResultState);
  resstate.plan = node;
  resstate.state = estate;
  resstate.ExecProcNode = ExecResult;
  resstate.rs_done = false;
  resstate.rs_checkqual = node.resconstantqual !== null;
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, resstate);
  // initialize child nodes
  resstate.lefttree = ExecInitNode(node.lefttree, estate, eflags);
  // we don't use inner plan
  // Initialize result slot, type and projection.
  ExecInitResultTupleSlotTL(resstate, TTSOpsVirtual);
  ExecAssignProjectionInfo(resstate, null);
  // initialize child expressions
  resstate.qual = ExecInitQual(node.qual, resstate);
  resstate.resconstantqual = ExecInitQual(node.resconstantqual as any as List, resstate);
  return resstate;
}

/**
 *   ExecEndResult
 *
 *   frees up storage allocated through C routines
 */
export function ExecEndResult(node: ResultState): void {
  // shut down subplans
  ExecEndNode(node.lefttree);
}

export function ExecReScanResult(node: ResultState): void {
  const outerPlan: PlanState = node.lefttree;
  node.rs_done = false;
  node.rs_checkqual = node.resconstantqual !== null;
  // If chgParam of subnode is not null then plan will be re-scanned by
  // first ExecProcNode.
  if (outerPlan !== null && outerPlan.chgParam === null) {
    ExecReScan(outerPlan);
  }
}

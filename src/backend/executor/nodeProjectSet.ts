// nodeProjectSet.c
//   support for evaluating targetlists containing set-returning functions
//
// DESCRIPTION
//
//   ProjectSet nodes are inserted by the planner to evaluate set-returning
//   functions in the targetlist.  It's guaranteed that all set-returning
//   functions are directly at the top level of the targetlist, i.e. they
//   can't be inside more-complex expressions.  If that'd otherwise be
//   the case, the planner adds additional ProjectSet nodes.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/executor/nodeProjectSet.c
import { ExecReScan } from './execAmi.ts';
import { ExecInitExpr } from './execExpr.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecInitFunctionResultSet, ExecMakeFunctionResultSet } from './execSRF.ts';
import { ExecInitResultTupleSlotTL, ExecStoreVirtualTuple, TTSOpsVirtual } from './execTuples.ts';
import { ExecAssignExprContext } from './execUtils.ts';
import { CurrentMemoryContext, MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { ExecEvalExpr, ExecProcNode } from '../../include/executor/executor.inline.ts';
import { ExecClearTuple } from '../../include/executor/tuptable.inline.ts';
import { ExprEndResult, ExprMultipleResult, ExprSingleResult, ProjectSetState } from '../../include/nodes/execnodes.ts';
import { T_FuncExpr, T_OpExpr, T_ProjectSetState, T_SetExprState } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, makeNode, newArray, numbers, subArr } from '../../runtime/c.ts';
import { AllocSetContextCreateInternal } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, ExprDoneCond, ExprState, PlanState, SetExprState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ForEachState } from '../../include/nodes/pg_list.ts';
import type { ProjectSet } from '../../include/nodes/plannodes.ts';
import type { Expr, FuncExpr, OpExpr, TargetEntry } from '../../include/nodes/primnodes.ts';

/**
 *   ExecProjectSet(node)
 *
 *   Return tuples after evaluating the targetlist (which contains set
 *   returning functions).
 */
export function ExecProjectSet(pstate: PlanState): TupleTableSlot {
  const node: ProjectSetState = pstate as any as ProjectSetState;
  let outerTupleSlot: TupleTableSlot = null;
  let resultSlot: TupleTableSlot = null;
  let outerPlan: PlanState = null;
  let econtext: ExprContext = null;
  CHECK_FOR_INTERRUPTS();
  econtext = node.ps_ExprContext;
  // Reset per-tuple context to free expression-evaluation storage allocated
  // for a potentially previously returned tuple. Note that the SRF argument
  // context has a different lifetime and is reset below.
  MemoryContextReset(econtext.ecxt_per_tuple_memory);
  // Check to see if we're still projecting out tuples from a previous scan
  // tuple (because there is a function-returning-set in the projection
  // expressions).  If so, try to project another one.
  if (node.pending_srf_tuples) {
    resultSlot = ExecProjectSRF(node, true);
    if (resultSlot !== null) {
      return resultSlot;
    }
  }
  // Get another input tuple and project SRFs from it.
  for (;;) {
    // Reset argument context to free any expression evaluation storage
    // allocated in the previous tuple cycle.  Note this can't happen
    // until we're done projecting out tuples from a scan tuple, as
    // ValuePerCall functions are allowed to reference the arguments for
    // each returned tuple.  However, if we loop around after finding that
    // no rows are produced from a scan tuple, we should reset, to avoid
    // leaking memory when many successive scan tuples produce no rows.
    MemoryContextReset(node.argcontext);
    // Retrieve tuples from the outer plan until there are no more.
    outerPlan = node.lefttree;
    outerTupleSlot = ExecProcNode(outerPlan);
    if (outerTupleSlot === null || (outerTupleSlot.tts_flags & 2) !== 0) {
      return null;
    }
    // Prepare to compute projection expressions, which will expect to
    // access the input tuples as varno OUTER.
    econtext.ecxt_outertuple = outerTupleSlot;
    // Evaluate the expressions
    resultSlot = ExecProjectSRF(node, false);
    // Return the tuple unless the projection produced no rows (due to an
    // empty set), in which case we must loop back to see if there are
    // more outerPlan tuples.
    if (resultSlot) {
      return resultSlot;
    }
    // When we do loop back, we'd better reset the econtext again, just in
    // case the SRF leaked some memory there.
    MemoryContextReset(econtext.ecxt_per_tuple_memory);
  }
  return null;
}

/**
 *   ExecProjectSRF
 *
 *   Project a targetlist containing one or more set-returning functions.
 *
 *   'continuing' indicates whether to continue projecting rows for the
 *   same input tuple; or whether a new input tuple is being projected.
 *
 *   Returns NULL if no output tuple has been produced.
 */
export function ExecProjectSRF(node: ProjectSetState, continuing: boolean): TupleTableSlot {
  const resultSlot: TupleTableSlot = node.ps_ResultTupleSlot;
  const econtext: ExprContext = node.ps_ExprContext;
  let oldcontext: MemoryContextData = null;
  let hassrf: boolean = false;
  let hasresult: boolean = false;
  let argno: number = 0;
  ExecClearTuple(resultSlot);
  // Call SRFs, as well as plain expressions, in per-tuple context
  oldcontext = MemoryContextSwitchTo(econtext.ecxt_per_tuple_memory);
  // Assume no further tuples are produced unless an ExprMultipleResult is
  // encountered from a set returning function.
  node.pending_srf_tuples = false;
  hassrf = hasresult = false;
  for (argno = 0; argno < node.nelems; argno++) {
    const elem: Node = node.elems[argno];
    const isdone: Arr<ExprDoneCond> = subArr(node.elemdone, argno);
    const result: Arr<Datum> = subArr(resultSlot.tts_values, argno);
    const isnull: Arr<boolean> = subArr(resultSlot.tts_isnull, argno);
    if (continuing && isdone[0] === ExprEndResult) {
      // If we're continuing to project output rows from a source tuple,
      // return NULLs once the SRF has been exhausted.
      result[0] = 0;
      isnull[0] = true;
      hassrf = true;
    } else if (elem.type === T_SetExprState) {
      // Evaluate SRF - possibly continuing previously started output.
      result[0] = ExecMakeFunctionResultSet(elem as any as SetExprState, econtext, node.argcontext, isnull, isdone);
      if (isdone[0] !== ExprEndResult) {
        hasresult = true;
      }
      if (isdone[0] === ExprMultipleResult) {
        node.pending_srf_tuples = true;
      }
      hassrf = true;
    } else {
      // Non-SRF tlist expression, just evaluate normally.
      result[0] = ExecEvalExpr(elem as any as ExprState, econtext, isnull);
      isdone[0] = ExprSingleResult;
    }
  }
  MemoryContextSwitchTo(oldcontext);
  // ProjectSet should not be used if there's no SRFs
  // If all the SRFs returned ExprEndResult, we consider that as no row
  // being produced.
  if (hasresult) {
    ExecStoreVirtualTuple(resultSlot);
    return resultSlot;
  }
  return null;
}

/**
 *   ExecInitProjectSet
 *
 *   Creates the run-time state information for the ProjectSet node
 *   produced by the planner and initializes outer relations
 *   (child nodes).
 */
export function ExecInitProjectSet(node: ProjectSet, estate: EState, eflags: number): ProjectSetState {
  let state_: ProjectSetState = null;
  let lc: ListCell = null;
  let off: number = 0;
  // check for unsupported flags
  // create state structure
  state_ = makeNode(ProjectSetState, T_ProjectSetState);
  state_.plan = node;
  state_.state = estate;
  state_.ExecProcNode = ExecProjectSet;
  state_.pending_srf_tuples = false;
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, state_);
  // initialize child nodes
  state_.lefttree = ExecInitNode(node.lefttree, estate, eflags);
  // we don't use inner plan
  // tuple table and result type initialization
  ExecInitResultTupleSlotTL(state_, TTSOpsVirtual);
  // Create workspace for per-tlist-entry expr state & SRF-is-done state
  state_.nelems = list_length(node.targetlist);
  state_.elems = newArray(state_.nelems, null);
  state_.elemdone = numbers(Int32Array, state_.nelems);
  // Build expressions to evaluate targetlist.  We can't use
  // ExecBuildProjectionInfo here, since that doesn't deal with SRFs.
  // Instead compile each expression separately, using
  // ExecInitFunctionResultSet where applicable.
  off = 0;
  for (let lc__state = { l: node.targetlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const te: TargetEntry = lc.ptr_value;
    const expr: Expr = te.expr;
    if ((expr as any as Node).type === T_FuncExpr && (expr as any as FuncExpr).funcretset || (expr as any as Node).type === T_OpExpr && (expr as any as OpExpr).opretset) {
      state_.elems[off] = ExecInitFunctionResultSet(expr, state_.ps_ExprContext, state_) as any as Node;
    } else {
      state_.elems[off] = ExecInitExpr(expr, state_) as any as Node;
    }
    off++;
  }
  // We don't support any qual on ProjectSet nodes
  // Create a memory context that ExecMakeFunctionResultSet can use to
  // evaluate function arguments in.  We can't use the per-tuple context for
  // this because it gets reset too often; but we don't want to leak
  // evaluation results into the query-lifespan context either.  We use one
  // context for the arguments of all tSRFs, as they have roughly equivalent
  // lifetimes.
  state_.argcontext = AllocSetContextCreateInternal(CurrentMemoryContext, $("tSRF function arguments"), 0, 8192, 8388608);
  return state_;
}

/**
 *   ExecEndProjectSet
 *
 *   frees up storage allocated through C routines
 */
export function ExecEndProjectSet(node: ProjectSetState): void {
  // shut down subplans
  ExecEndNode(node.lefttree);
}

export function ExecReScanProjectSet(node: ProjectSetState): void {
  const outerPlan: PlanState = node.lefttree;
  // Forget any incompletely-evaluated SRFs
  node.pending_srf_tuples = false;
  // If chgParam of subnode is not null then plan will be re-scanned by
  // first ExecProcNode.
  if (outerPlan.chgParam === null) {
    ExecReScan(outerPlan);
  }
}

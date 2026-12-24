// nodeValuesscan.c
//   Support routines for scanning Values lists
//   ("VALUES (...), (...), ..." in rangetable).
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeValuesscan.c
import { ExecInitExprList, ExecInitQual } from './execExpr.ts';
import { ExecAssignScanProjectionInfo, ExecScan, ExecScanReScan } from './execScan.ts';
import { ExecInitResultTypeTL, ExecInitScanTupleSlot, ExecStoreVirtualTuple, ExecTypeFromExprList, TTSOpsVirtual } from './execTuples.ts';
import { ExecAssignExprContext, ReScanExprContext } from './execUtils.ts';
import { contain_subplans } from '../optimizer/util/clauses.ts';
import { MakeExpandedObjectReadOnlyInternal } from '../utils/adt/expandeddatum.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { TupleDescCompactAttr } from '../../include/access/tupdesc.inline.ts';
import { ExecEvalExpr } from '../../include/executor/executor.inline.ts';
import { ExecClearTuple } from '../../include/executor/tuptable.inline.ts';
import { PGJIT_NONE } from '../../include/jit/jit.ts';
import { ValuesScanState } from '../../include/nodes/execnodes.ts';
import { T_ValuesScanState } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { Arr, Datum, makeNode, newArray, subArr } from '../../runtime/c.ts';
import type { ScanDirection } from '../../include/access/sdir.ts';
import type { CompactAttribute, TupleDescData } from '../../include/access/tupdesc.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, ExprState, PlanState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { ValuesScan } from '../../include/nodes/plannodes.ts';

// INTERFACE ROUTINES
//   ExecValuesScan      scans a values list.
//   ExecValuesNext      retrieve next tuple in sequential order.
//   ExecInitValuesScan    creates and initializes a valuesscan node.
//   ExecReScanValuesScan  rescans the values list

// Scan Support

/**
 *   ValuesNext
 *
 *   This is a workhorse for ExecValuesScan
 */
export function ValuesNext(node: ValuesScanState): TupleTableSlot {
  let slot: TupleTableSlot = null;
  let estate: EState = null;
  let econtext: ExprContext = null;
  let direction: ScanDirection = 0;
  let curr_idx: number = 0;
  // get information from the estate and scan state
  estate = node.state;
  direction = estate.es_direction;
  slot = node.ss_ScanTupleSlot;
  econtext = node.rowcontext;
  // Get the next tuple. Return NULL if no more tuples.
  if ((direction | 0) === ForwardScanDirection) {
    if (node.curr_idx < node.array_len) {
      node.curr_idx++;
    }
  } else {
    if (node.curr_idx >= 0) {
      node.curr_idx--;
    }
  }
  // Always clear the result slot; this is appropriate if we are at the end
  // of the data, and if we're not, we still need it as the first step of
  // the store-virtual-tuple protocol.  It seems wise to clear the slot
  // before we reset the context it might have pointers into.
  ExecClearTuple(slot);
  curr_idx = node.curr_idx;
  if (curr_idx >= 0 && curr_idx < node.array_len) {
    const exprlist: List = node.exprlists[curr_idx];
    let exprstatelist: List = node.exprstatelists[curr_idx];
    let oldContext: MemoryContextData = null;
    let values: Arr<Datum> = null;
    let isnull: Arr<boolean> = null;
    let lc: ListCell = null;
    let resind: number = 0;
    // Get rid of any prior cycle's leftovers.  We use ReScanExprContext
    // not just ResetExprContext because we want any registered shutdown
    // callbacks to be called.
    ReScanExprContext(econtext);
    // Do per-VALUES-row work in the per-tuple context.
    oldContext = MemoryContextSwitchTo(econtext.ecxt_per_tuple_memory);
    // Unless we already made the expression eval state for this row,
    // build it in the econtext's per-tuple memory.  This is a tad
    // unusual, but we want to delete the eval state again when we move to
    // the next row, to avoid growth of memory requirements over a long
    // values list.  For rows in which that won't work, we already built
    // the eval state at plan startup.
    if (exprstatelist === null) {
      // Pass parent as NULL, not my plan node, because we don't want
      // anything in this transient state linking into permanent state.
      // The only expression type that might wish to do so is a SubPlan,
      // and we already checked that there aren't any.
      //
      // Note that passing parent = NULL also disables JIT compilation
      // of the expressions, which is a win, because they're only going
      // to be used once under normal circumstances.
      exprstatelist = ExecInitExprList(exprlist, null);
    }
    // parser should have checked all sublists are the same length
    // Compute the expressions and build a virtual result tuple. We
    // already did ExecClearTuple(slot).
    values = slot.tts_values;
    isnull = slot.tts_isnull;
    resind = 0;
    for (let lc__state = { l: exprstatelist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const estate: ExprState = lc.ptr_value;
      const attr: CompactAttribute = TupleDescCompactAttr(slot.tts_tupleDescriptor, resind);
      values[resind] = ExecEvalExpr(estate, econtext, subArr(isnull, resind));
      // We must force any R/W expanded datums to read-only state, in
      // case they are multiply referenced in the plan node's output
      // expressions, or in case we skip the output projection and the
      // output column is multiply referenced in higher plan nodes.
      values[resind] = isnull[resind] || attr.attlen !== -1 ? values[resind] : MakeExpandedObjectReadOnlyInternal(values[resind]);
      resind++;
    }
    MemoryContextSwitchTo(oldContext);
    // And return the virtual tuple.
    ExecStoreVirtualTuple(slot);
  }
  return slot;
}

/** ValuesRecheck -- access method routine to recheck a tuple in EvalPlanQual */
export function ValuesRecheck(node: ValuesScanState, slot: TupleTableSlot): boolean {
  // nothing to check
  return true;
}

/**
 *   ExecValuesScan(node)
 *
 *   Scans the values lists sequentially and returns the next qualifying
 *   tuple.
 *   We call the ExecScan() routine and pass it the appropriate
 *   access method functions.
 */
export function ExecValuesScan(pstate: PlanState): TupleTableSlot {
  const node: ValuesScanState = pstate as any as ValuesScanState;
  return ExecScan(node, ValuesNext as any, ValuesRecheck as any);
}

/** ExecInitValuesScan */
export function ExecInitValuesScan(node: ValuesScan, estate: EState, eflags: number): ValuesScanState {
  let scanstate: ValuesScanState = null;
  let tupdesc: TupleDescData = null;
  let vtl: ListCell = null;
  let i: number = 0;
  let planstate: PlanState = null;
  // ValuesScan should not have any children.
  // create new ScanState for node
  scanstate = makeNode(ValuesScanState, T_ValuesScanState);
  scanstate.plan = node;
  scanstate.state = estate;
  scanstate.ExecProcNode = ExecValuesScan;
  // Miscellaneous initialization
  planstate = scanstate;
  // Create expression contexts.  We need two, one for per-sublist
  // processing and one for execScan.c to use for quals and projections. We
  // cheat a little by using ExecAssignExprContext() to build both.
  ExecAssignExprContext(estate, planstate);
  scanstate.rowcontext = planstate.ps_ExprContext;
  ExecAssignExprContext(estate, planstate);
  // Get info about values list, initialize scan slot with it.
  tupdesc = ExecTypeFromExprList(list_nth_cell(node.values_lists, 0).ptr_value);
  ExecInitScanTupleSlot(estate, scanstate, tupdesc, TTSOpsVirtual, 0);
  // Initialize result type and projection.
  ExecInitResultTypeTL(scanstate);
  ExecAssignScanProjectionInfo(scanstate);
  // initialize child expressions
  scanstate.qual = ExecInitQual(node.qual, scanstate);
  // Other node-specific setup
  scanstate.curr_idx = -1;
  scanstate.array_len = list_length(node.values_lists);
  // Convert the list of expression sublists into an array for easier
  // addressing at runtime.  Also, detect whether any sublists contain
  // SubPlans; for just those sublists, go ahead and do expression
  // initialization.  (This avoids problems with SubPlans wanting to connect
  // themselves up to the outer plan tree.  Notably, EXPLAIN won't see the
  // subplans otherwise; also we will have troubles with dangling pointers
  // and/or leaked resources if we try to handle SubPlans the same as
  // simpler expressions.)
  scanstate.exprlists = newArray(scanstate.array_len, null);
  scanstate.exprstatelists = newArray(scanstate.array_len, null);
  i = 0;
  for (let vtl__state = { l: node.values_lists, i: 0 } as ForEachState; vtl__state.l !== null && vtl__state.i < vtl__state.l.length ? (vtl = ListCell.at(vtl__state.l.elements, vtl__state.i), 1) : (vtl = null, 0); vtl__state.i++) {
    const exprs: List = vtl.ptr_value;
    scanstate.exprlists[i] = exprs;
    // We can avoid the cost of a contain_subplans() scan in the simple
    // case where there are no SubPlans anywhere.
    if (estate.es_subplanstates !== null && contain_subplans(exprs as any as Node)) {
      let saved_jit_flags: number = 0;
      // As these expressions are only used once, disable JIT for them.
      // This is worthwhile because it's common to insert significant
      // amounts of data via VALUES().  Note that this doesn't prevent
      // use of JIT *within* a subplan, since that's initialized
      // separately; this just affects the upper-level subexpressions.
      saved_jit_flags = estate.es_jit_flags;
      estate.es_jit_flags = PGJIT_NONE;
      scanstate.exprstatelists[i] = ExecInitExprList(exprs, scanstate);
      estate.es_jit_flags = saved_jit_flags;
    }
    i++;
  }
  return scanstate;
}

/**
 *   ExecReScanValuesScan
 *
 *   Rescans the relation.
 */
export function ExecReScanValuesScan(node: ValuesScanState): void {
  if (node.ps_ResultTupleSlot) {
    ExecClearTuple(node.ps_ResultTupleSlot);
  }
  ExecScanReScan(node);
  node.curr_idx = -1;
}

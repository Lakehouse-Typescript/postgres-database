// nodeSubplan.c
//   routines to support sub-selects appearing in expressions
//
// This module is concerned with executing SubPlan expression nodes, which
// should not be confused with sub-SELECTs appearing in FROM.  SubPlans are
// divided into "initplans", which are those that need only one evaluation per
// query (among other restrictions, this requires that they don't use any
// direct correlation variables from the parent plan level), and "regular"
// subplans, which are re-evaluated every time their result is required.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/executor/nodeSubplan.c
import { heap_freetuple } from '../access/common/heaptuple.ts';
import { ExecReScan } from './execAmi.ts';
import { ExecBuildGroupingEqual, ExecBuildHash32FromAttrs, ExecBuildProjectionInfo, ExecInitExpr } from './execExpr.ts';
import { BuildTupleHashTable, EstimateTupleHashTableSpace, FindTupleHashEntry, LookupTupleHashEntry, ResetTupleHashTable, tuplehash_iterate, tuplehash_start_iterate } from './execGrouping.ts';
import { ExecInitExtraTupleSlot, ExecStoreMinimalTuple, ExecTypeFromTL, TTSOpsMinimalTuple, TTSOpsVirtual } from './execTuples.ts';
import { CreateExprContext } from './execUtils.ts';
import { bms_add_member, bms_next_member } from '../nodes/bitmapset.ts';
import { lappend, list_make1_impl } from '../nodes/list.ts';
import { makeTargetEntry } from '../nodes/makefuncs.ts';
import { accumArrayResultAny, initArrayResultAny, makeArrayResultAny } from '../utils/adt/arrayfuncs.ts';
import { get_compatible_hash_operators, get_op_hash_functions, get_opcode } from '../utils/cache/lsyscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { FunctionCall2Coll, fmgr_info } from '../utils/fmgr/fmgr.ts';
import { CurrentMemoryContext, MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { heap_getattr } from '../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { ExecEvalExprSwitchContext, ExecProcNode, ExecProject, TupleHashEntryGetTuple } from '../../include/executor/executor.inline.ts';
import { ExecClearTuple, ExecCopySlotHeapTuple, slot_attisnull, slot_getattr } from '../../include/executor/tuptable.inline.ts';
import { FmgrInfo } from '../../include/fmgr.ts';
import { tuplehash_iterator } from '../../include/lib/generated_types.ts';
import { SubPlanState } from '../../include/nodes/execnodes.ts';
import { is_andclause } from '../../include/nodes/nodeFuncs.inline.ts';
import { T_List, T_OpExpr, T_SubPlanState } from '../../include/nodes/nodes.ts';
import { ParamExecData } from '../../include/nodes/params.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell, list_nth, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { ALL_SUBLINK, ANY_SUBLINK, ARRAY_SUBLINK, CTE_SUBLINK, EXISTS_SUBLINK, EXPR_SUBLINK, MULTIEXPR_SUBLINK, ROWCOMPARE_SUBLINK } from '../../include/nodes/primnodes.ts';
import { SIZE_MAX } from '../../include/system.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, allocObjs, makeNode, numbers, toInt16 } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetPointer } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { BumpContextCreate, pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { ScanDirection } from '../../include/access/sdir.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { EState, ExprContext, PlanState, TupleHashEntryData, TupleHashTableData } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { BoolExpr, Expr, OpExpr, SubLinkType, SubPlan, TargetEntry } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { ArrayBuildStateAny } from '../../include/utils/array.ts';

/** For error reports. */
const $c = 'nodeSubplan.c';

//  INTERFACE ROUTINES
//   ExecSubPlan  - process a subselect
//   ExecInitSubPlan - initialize a subselect

/**
 *   ExecSubPlan
 *
 * This is the main entry point for execution of a regular SubPlan.
 */
export function ExecSubPlan(node: SubPlanState, econtext: ExprContext, isNull: Arr<boolean>): Datum {
  const subplan: SubPlan = node.subplan;
  const estate: EState = node.planstate.state;
  const dir: ScanDirection = estate.es_direction;
  let retval: Datum = 0;
  CHECK_FOR_INTERRUPTS();
  // Set non-null as default
  isNull[0] = false;
  // Sanity checks
  if (subplan.subLinkType === CTE_SUBLINK) {
    throw elog(21, $c, 75, 'ExecSubPlan')("CTE subplans should not be executed via ExecSubPlan");
  }
  if (subplan.setParam !== null && subplan.subLinkType !== MULTIEXPR_SUBLINK) {
    throw elog(21, $c, 77, 'ExecSubPlan')("cannot set parent params from subquery");
  }
  // Force forward-scan mode for evaluation
  estate.es_direction = ForwardScanDirection;
  // Select appropriate evaluation strategy
  if (subplan.useHashTable) {
    retval = ExecHashSubPlan(node, econtext, isNull);
  } else {
    retval = ExecScanSubPlan(node, econtext, isNull);
  }
  // restore scan direction
  estate.es_direction = dir;
  return retval;
}

/** ExecHashSubPlan: store subselect result in an in-memory hash table */
export function ExecHashSubPlan(node: SubPlanState, econtext: ExprContext, isNull: Arr<boolean>): Datum {
  let result: boolean = false;
  const subplan: SubPlan = node.subplan;
  let slot: TupleTableSlot = null;
  // Shouldn't have any direct correlation Vars
  if (subplan.parParam !== null || subplan.args !== null) {
    throw elog(21, $c, 108, 'ExecHashSubPlan')("hashed subplan with direct correlation not supported");
  }
  // If first time through or we need to rescan the subplan, build the hash
  // table.
  if (node.hashtable === null || node.hashtablestale) {
    buildSubPlanHash(node, econtext);
  }
  // The result for an empty subplan is always FALSE; no need to evaluate
  // lefthand side.
  isNull[0] = false;
  if (!node.havehashrows && !node.havenullrows) {
    return BoolGetDatum(false);
  }
  // Evaluate lefthand expressions and form a projection tuple. First we
  // have to set the econtext to use (hack alert!).
  node.projLeft.pi_exprContext = econtext;
  slot = ExecProject(node.projLeft);
  // If the LHS is all non-null, probe for an exact match in the main hash
  // table.  If we find one, the result is TRUE. Otherwise, scan the
  // partly-null table to see if there are any rows that aren't provably
  // unequal to the LHS; if so, the result is UNKNOWN.  (We skip that part
  // if we don't care about UNKNOWN.) Otherwise, the result is FALSE.
  //
  // Note: the reason we can avoid a full scan of the main hash table is
  // that the combining operators are assumed never to yield NULL when both
  // inputs are non-null.  If they were to do so, we might need to produce
  // UNKNOWN instead of FALSE because of an UNKNOWN result in comparing the
  // LHS to some main-table entry --- which is a comparison we will not even
  // make, unless there's a chance match of hash keys.
  if (slotNoNulls(slot)) {
    if (node.havehashrows && FindTupleHashEntry(node.hashtable, slot, node.cur_eq_comp, node.lhs_hash_expr) !== null) {
      result = true;
    } else if (node.havenullrows && findPartialMatch(node.hashnulls, slot, node.cur_eq_funcs)) {
      isNull[0] = true;
    }
  // When the LHS is partly or wholly NULL, we can never return TRUE. If we
  // don't care about UNKNOWN, just return FALSE.  Otherwise, if the LHS is
  // wholly NULL, immediately return UNKNOWN.  (Since the combining
  // operators are strict, the result could only be FALSE if the sub-select
  // were empty, but we already handled that case.) Otherwise, we must scan
  // both the main and partly-null tables to see if there are any rows that
  // aren't provably unequal to the LHS; if so, the result is UNKNOWN.
  // Otherwise, the result is FALSE.
  } else if (node.hashnulls === null) {
  // just return FALSE
  } else if (slotAllNulls(slot)) {
    isNull[0] = true;
  // Scan partly-null table first, since more likely to get a match
  } else if (node.havenullrows && findPartialMatch(node.hashnulls, slot, node.cur_eq_funcs)) {
    isNull[0] = true;
  } else if (node.havehashrows && findPartialMatch(node.hashtable, slot, node.cur_eq_funcs)) {
    isNull[0] = true;
  }
  // Note: because we are typically called in a per-tuple context, we have
  // to explicitly clear the projected tuple before returning. Otherwise,
  // we'll have a double-free situation: the per-tuple context will probably
  // be reset before we're called again, and then the tuple slot will think
  // it still needs to free the tuple.
  ExecClearTuple(slot);
  // Also must reset the innerecontext after each hashtable lookup.
  MemoryContextReset(node.innerecontext.ecxt_per_tuple_memory);
  return BoolGetDatum(result);
}

/** ExecScanSubPlan: default case where we have to rescan subplan each time */
export function ExecScanSubPlan(node: SubPlanState, econtext: ExprContext, isNull: Arr<boolean>): Datum {
  const subplan: SubPlan = node.subplan;
  const planstate: PlanState = node.planstate;
  const subLinkType: SubLinkType = subplan.subLinkType;
  let oldcontext: MemoryContextData = null;
  let slot: TupleTableSlot = null;
  let result: Datum = 0;
  let found: boolean = false; // true if got at least one subplan tuple
  let l: ListCell = null;
  let astate: ArrayBuildStateAny = null;
  // Initialize ArrayBuildStateAny in caller's context, if needed
  if (subLinkType === ARRAY_SUBLINK) {
    astate = initArrayResultAny(subplan.firstColType, CurrentMemoryContext, true);
  }
  // We are probably in a short-lived expression-evaluation context. Switch
  // to the per-query context for manipulating the child plan's chgParam,
  // calling ExecProcNode on it, etc.
  oldcontext = MemoryContextSwitchTo(econtext.ecxt_per_query_memory);
  // We rely on the caller to evaluate plan correlation values, if
  // necessary. However we still need to record the fact that the values
  // (might have) changed, otherwise the ExecReScan() below won't know that
  // nodes need to be rescanned.
  for (let l__state = { l: subplan.parParam, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const paramid: number = l.int_value;
    planstate.chgParam = bms_add_member(planstate.chgParam, paramid);
  }
  // with that done, we can reset the subplan
  ExecReScan(planstate);
  // For all sublink types except EXPR_SUBLINK and ARRAY_SUBLINK, the result
  // is boolean as are the results of the combining operators. We combine
  // results across tuples (if the subplan produces more than one) using OR
  // semantics for ANY_SUBLINK or AND semantics for ALL_SUBLINK.
  // (ROWCOMPARE_SUBLINK doesn't allow multiple tuples from the subplan.)
  // NULL results from the combining operators are handled according to the
  // usual SQL semantics for OR and AND.  The result for no input tuples is
  // FALSE for ANY_SUBLINK, TRUE for ALL_SUBLINK, NULL for
  // ROWCOMPARE_SUBLINK.
  //
  // For EXPR_SUBLINK we require the subplan to produce no more than one
  // tuple, else an error is raised.  If zero tuples are produced, we return
  // NULL.  Assuming we get a tuple, we just use its first column (there can
  // be only one non-junk column in this case).
  //
  // For MULTIEXPR_SUBLINK, we push the per-column subplan outputs out to
  // the setParams and then return a dummy false value.  There must not be
  // multiple tuples returned from the subplan; if zero tuples are produced,
  // set the setParams to NULL.
  //
  // For ARRAY_SUBLINK we allow the subplan to produce any number of tuples,
  // and form an array of the first column's values.  Note in particular
  // that we produce a zero-element array if no tuples are produced (this is
  // a change from pre-8.3 behavior of returning NULL).
  result = BoolGetDatum(subLinkType === ALL_SUBLINK);
  isNull[0] = false;
  for (slot = ExecProcNode(planstate); !(slot === null || (slot.tts_flags & 2) !== 0); slot = ExecProcNode(planstate)) {
    const tdesc: TupleDescData = slot.tts_tupleDescriptor;
    let rowresult: Datum = 0;
    const rownull = [false];
    let col: number = 0;
    let plst: ListCell = null;
    if (subLinkType === EXISTS_SUBLINK) {
      found = true;
      result = BoolGetDatum(true);
      break;
    }
    if (subLinkType === EXPR_SUBLINK) {
      // cannot allow multiple input tuples for EXPR sublink
      if (found) {
        throw ereport(21, $c, 292, 'ExecScanSubPlan')(errcode(66), errmsg("more than one row returned by a subquery used as an expression"));
      }
      found = true;
      // We need to copy the subplan's tuple in case the result is of
      // pass-by-ref type --- our return value will point into this
      // copied tuple!  Can't use the subplan's instance of the tuple
      // since it won't still be valid after next ExecProcNode() call.
      // node->curTuple keeps track of the copied tuple for eventual
      // freeing.
      if (node.curTuple) {
        heap_freetuple(node.curTuple);
      }
      node.curTuple = ExecCopySlotHeapTuple(slot);
      result = heap_getattr(node.curTuple, 1, tdesc, isNull);
      // keep scanning subplan to make sure there's only one tuple
      continue;
    }
    if (subLinkType === MULTIEXPR_SUBLINK) {
      // cannot allow multiple input tuples for MULTIEXPR sublink
      if (found) {
        throw ereport(21, $c, 318, 'ExecScanSubPlan')(errcode(66), errmsg("more than one row returned by a subquery used as an expression"));
      }
      found = true;
      // We need to copy the subplan's tuple in case any result is of
      // pass-by-ref type --- our output values will point into this
      // copied tuple!  Can't use the subplan's instance of the tuple
      // since it won't still be valid after next ExecProcNode() call.
      // node->curTuple keeps track of the copied tuple for eventual
      // freeing.
      if (node.curTuple) {
        heap_freetuple(node.curTuple);
      }
      node.curTuple = ExecCopySlotHeapTuple(slot);
      // Now set all the setParam params from the columns of the tuple
      col = 1;
      for (let plst__state = { l: subplan.setParam, i: 0 } as ForEachState; plst__state.l !== null && plst__state.i < plst__state.l.length ? (plst = ListCell.at(plst__state.l.elements, plst__state.i), 1) : (plst = null, 0); plst__state.i++) {
        const paramid: number = plst.int_value;
        let prmdata: ParamExecData = null;
        prmdata = ParamExecData.at(econtext.ecxt_param_exec_vals, paramid);
        prmdata.value = heap_getattr(node.curTuple, col, tdesc, prmdata.isnull$);
        col++;
      }
      // keep scanning subplan to make sure there's only one tuple
      continue;
    }
    if (subLinkType === ARRAY_SUBLINK) {
      let dvalue: Datum = 0;
      const disnull = [false];
      found = true;
      // stash away current value
      dvalue = slot_getattr(slot, 1, disnull);
      astate = accumArrayResultAny(astate, dvalue, disnull[0], subplan.firstColType, oldcontext);
      // keep scanning subplan to collect all values
      continue;
    }
    // cannot allow multiple input tuples for ROWCOMPARE sublink either
    if (subLinkType === ROWCOMPARE_SUBLINK && found) {
      throw ereport(21, $c, 372, 'ExecScanSubPlan')(errcode(66), errmsg("more than one row returned by a subquery used as an expression"));
    }
    found = true;
    // For ALL, ANY, and ROWCOMPARE sublinks, load up the Params
    // representing the columns of the sub-select, and then evaluate the
    // combining expression.
    col = 1;
    for (let plst__state = { l: subplan.paramIds, i: 0 } as ForEachState; plst__state.l !== null && plst__state.i < plst__state.l.length ? (plst = ListCell.at(plst__state.l.elements, plst__state.i), 1) : (plst = null, 0); plst__state.i++) {
      const paramid: number = plst.int_value;
      let prmdata: ParamExecData = null;
      prmdata = ParamExecData.at(econtext.ecxt_param_exec_vals, paramid);
      prmdata.value = slot_getattr(slot, col, prmdata.isnull$);
      col++;
    }
    rowresult = ExecEvalExprSwitchContext(node.testexpr, econtext, rownull);
    if (subLinkType === ANY_SUBLINK) {
      // combine across rows per OR semantics
      if (rownull[0]) {
        isNull[0] = true;
      } else if (DatumGetBool(rowresult)) {
        result = BoolGetDatum(true);
        isNull[0] = false;
        break;
        // needn't look at any more rows
      }
    } else if (subLinkType === ALL_SUBLINK) {
      // combine across rows per AND semantics
      if (rownull[0]) {
        isNull[0] = true;
      } else if (!DatumGetBool(rowresult)) {
        result = BoolGetDatum(false);
        isNull[0] = false;
        break;
        // needn't look at any more rows
      }
    } else {
      // must be ROWCOMPARE_SUBLINK
      result = rowresult;
      isNull[0] = rownull[0];
    }
  }
  MemoryContextSwitchTo(oldcontext);
  if (subLinkType === ARRAY_SUBLINK) {
    // We return the result in the caller's context
    result = makeArrayResultAny(astate, oldcontext, true);
  } else if (!found) {
    // deal with empty subplan result.  result/isNull were previously
    // initialized correctly for all sublink types except EXPR and
    // ROWCOMPARE; for those, return NULL.
    if (subLinkType === EXPR_SUBLINK || subLinkType === ROWCOMPARE_SUBLINK) {
      result = 0;
      isNull[0] = true;
    } else if (subLinkType === MULTIEXPR_SUBLINK) {
      // We don't care about function result, but set the setParams
      for (let l__state = { l: subplan.setParam, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        const paramid: number = l.int_value;
        let prmdata: ParamExecData = null;
        prmdata = ParamExecData.at(econtext.ecxt_param_exec_vals, paramid);
        prmdata.value = 0;
        prmdata.isnull = true;
      }
    }
  }
  return result;
}

/** buildSubPlanHash: load hash table by scanning subplan output. */
export function buildSubPlanHash(node: SubPlanState, econtext: ExprContext): void {
  const subplan: SubPlan = node.subplan;
  const planstate: PlanState = node.planstate;
  const ncols: number = node.numCols;
  const innerecontext: ExprContext = node.innerecontext;
  let oldcontext: MemoryContextData = null;
  let nentries: number = 0;
  let slot: TupleTableSlot = null;
  // If we already had any hash tables, reset 'em; otherwise create empty
  // hash table(s).
  //
  // If we need to distinguish accurately between FALSE and UNKNOWN (i.e.,
  // NULL) results of the IN operation, then we have to store subplan output
  // rows that are partly or wholly NULL.  We store such rows in a separate
  // hash table that we expect will be much smaller than the main table. (We
  // can use hashing to eliminate partly-null rows that are not distinct. We
  // keep them separate to minimize the cost of the inevitable full-table
  // searches; see findPartialMatch.)
  //
  // If it's not necessary to distinguish FALSE and UNKNOWN, then we don't
  // need to store subplan output rows that contain NULL.
  //
  // Because the input slot for each hash table is always the slot resulting
  // from an ExecProject(), we can use TTSOpsVirtual for the input ops. This
  // saves a needless fetch inner op step for the hashing ExprState created
  // in BuildTupleHashTable().
  node.havehashrows = false;
  node.havenullrows = false;
  node.hashtablestale = false;
  nentries = planstate.plan.plan_rows;
  if (node.hashtable) {
    ResetTupleHashTable(node.hashtable);
  } else {
    node.hashtable = BuildTupleHashTable(node.parent, node.descRight, TTSOpsVirtual, ncols, node.keyColIdx, node.tab_eq_funcoids, node.tab_hash_funcs, node.tab_collations, nentries, 0, node.planstate.state.es_query_cxt, node.tuplesContext, innerecontext.ecxt_per_tuple_memory, false);
  }
  // no additional data
  if (!subplan.unknownEqFalse) {
    if (ncols === 1) {
      nentries = 1; // there can only be one entry
    } else {
      nentries /= 16;
      if (nentries < 1) {
        nentries = 1;
      }
    }
    if (node.hashnulls) {
      ResetTupleHashTable(node.hashnulls);
    } else {
      node.hashnulls = BuildTupleHashTable(node.parent, node.descRight, TTSOpsVirtual, ncols, node.keyColIdx, node.tab_eq_funcoids, node.tab_hash_funcs, node.tab_collations, nentries, 0, node.planstate.state.es_query_cxt, node.tuplesContext, innerecontext.ecxt_per_tuple_memory, false);
    }
    // no additional data
  } else {
    node.hashnulls = null;
  }
  // We are probably in a short-lived expression-evaluation context. Switch
  // to the per-query context for manipulating the child plan.
  oldcontext = MemoryContextSwitchTo(econtext.ecxt_per_query_memory);
  // Reset subplan to start.
  ExecReScan(planstate);
  // Scan the subplan and load the hash table(s).  Note that when there are
  // duplicate rows coming out of the sub-select, only one copy is stored.
  for (slot = ExecProcNode(planstate); !(slot === null || (slot.tts_flags & 2) !== 0); slot = ExecProcNode(planstate)) {
    let col: number = 1;
    let plst: ListCell = null;
    const isnew = [false];
    // Load up the Params representing the raw sub-select outputs, then
    // form the projection tuple to store in the hashtable.
    for (let plst__state = { l: subplan.paramIds, i: 0 } as ForEachState; plst__state.l !== null && plst__state.i < plst__state.l.length ? (plst = ListCell.at(plst__state.l.elements, plst__state.i), 1) : (plst = null, 0); plst__state.i++) {
      const paramid: number = plst.int_value;
      let prmdata: ParamExecData = null;
      prmdata = ParamExecData.at(innerecontext.ecxt_param_exec_vals, paramid);
      prmdata.value = slot_getattr(slot, col, prmdata.isnull$);
      col++;
    }
    slot = ExecProject(node.projRight);
    // If result contains any nulls, store separately or not at all.
    if (slotNoNulls(slot)) {
      LookupTupleHashEntry(node.hashtable, slot, isnew, null);
      node.havehashrows = true;
    } else if (node.hashnulls) {
      LookupTupleHashEntry(node.hashnulls, slot, isnew, null);
      node.havenullrows = true;
    }
    // Reset innerecontext after each inner tuple to free any memory used
    // during ExecProject and hashtable lookup.
    MemoryContextReset(innerecontext.ecxt_per_tuple_memory);
  }
  // Since the projected tuples are in the sub-query's context and not the
  // main context, we'd better clear the tuple slot before there's any
  // chance of a reset of the sub-query's context.  Else we will have the
  // potential for a double free attempt.  (XXX possibly no longer needed,
  // but can't hurt.)
  ExecClearTuple(node.projRight.pi_state.resultslot);
  MemoryContextSwitchTo(oldcontext);
}

/** Planner support routine to estimate space needed for hash table(s) */
export function EstimateSubplanHashTableSpace(nentries: number, tupleWidth: number, unknownEqFalse: boolean): number {
  let tab1space: number = 0;
  let tab2space: number = 0;
  // Estimate size of main hashtable
  tab1space = EstimateTupleHashTableSpace(nentries, tupleWidth, 0); // no additional data
  // Give up if that's already too big
  if (tab1space >= SIZE_MAX) {
    return tab1space;
  }
  // Done if we don't need a hashnulls table
  if (unknownEqFalse) {
    return tab1space;
  }
  // Adjust the rowcount estimate in the same way that buildSubPlanHash
  // will, except that we don't bother with the special case for a single
  // hash column.  (We skip that detail because it'd be notationally painful
  // for our caller to provide the column count, and this table has
  // relatively little impact on the total estimate anyway.)
  nentries /= 16;
  if (nentries < 1) {
    nentries = 1;
  }
  // It might be sane to also reduce the tupleWidth, but on the other hand
  // we are not accounting for the space taken by the tuples' null bitmaps.
  // Leave it alone for now.
  tab2space = EstimateTupleHashTableSpace(nentries, tupleWidth, 0); // no additional data
  // Guard against overflow
  if (tab2space >= SIZE_MAX - tab1space) {
    return SIZE_MAX;
  }
  return tab1space + tab2space;
}

/**
 * execTuplesUnequal
 *   Return true if two tuples are definitely unequal in the indicated
 *   fields.
 *
 * Nulls are neither equal nor unequal to anything else.  A true result
 * is obtained only if there are non-null fields that compare not-equal.
 *
 * slot1, slot2: the tuples to compare (must have same columns!)
 * numCols: the number of attributes to be examined
 * matchColIdx: array of attribute column numbers
 * eqFunctions: array of fmgr lookup info for the equality functions to use
 * evalContext: short-term memory context for executing the functions
 */
export function execTuplesUnequal(slot1: TupleTableSlot, slot2: TupleTableSlot, numCols: number, matchColIdx: Arr<AttrNumber>, eqfunctions: FmgrInfo, collations: Arr<Oid>, evalContext: MemoryContextData): boolean {
  let oldContext: MemoryContextData = null;
  let result: boolean = false;
  let i: number = 0;
  // Reset and switch into the temp context.
  MemoryContextReset(evalContext);
  oldContext = MemoryContextSwitchTo(evalContext);
  // We cannot report a match without checking all the fields, but we can
  // report a non-match as soon as we find unequal fields.  So, start
  // comparing at the last field (least significant sort key). That's the
  // most likely to be different if we are dealing with sorted input.
  result = false;
  for (i = numCols; --i >= 0; ) {
    const att: AttrNumber = matchColIdx[i];
    let attr1: Datum = 0;
    let attr2: Datum = 0;
    const isNull1 = [false];
    const isNull2 = [false];
    attr1 = slot_getattr(slot1, att, isNull1);
    if (isNull1[0]) {
      continue;
    }
    // can't prove anything here
    attr2 = slot_getattr(slot2, att, isNull2);
    if (isNull2[0]) {
      continue;
    }
    // can't prove anything here
    // Apply the type-specific equality function
    if (!DatumGetBool(FunctionCall2Coll(FmgrInfo.at(eqfunctions, i), collations[i], attr1, attr2))) {
      result = true; // they are unequal
      break;
    }
  }
  MemoryContextSwitchTo(oldContext);
  return result;
}

/**
 * findPartialMatch: does the hashtable contain an entry that is not
 * provably distinct from the tuple?
 *
 * We have to scan the whole hashtable; we can't usefully use hashkeys
 * to guide probing, since we might get partial matches on tuples with
 * hashkeys quite unrelated to what we'd get from the given tuple.
 *
 * Caller must provide the equality functions to use, since in cross-type
 * cases these are different from the hashtable's internal functions.
 */
export function findPartialMatch(hashtable: TupleHashTableData, slot: TupleTableSlot, eqfunctions: FmgrInfo): boolean {
  const numCols: number = hashtable.numCols;
  const keyColIdx: Arr<AttrNumber> = hashtable.keyColIdx;
  let entry: TupleHashEntryData = null;
  const hashiter = new tuplehash_iterator();
  tuplehash_start_iterate(hashtable.hashtab, hashiter);
  while ((entry = tuplehash_iterate(hashtable.hashtab, hashiter)) !== null) {
    CHECK_FOR_INTERRUPTS();
    ExecStoreMinimalTuple(TupleHashEntryGetTuple(entry), hashtable.tableslot, false);
    if (!execTuplesUnequal(slot, hashtable.tableslot, numCols, keyColIdx, eqfunctions, hashtable.tab_collations, hashtable.tempcxt)) {
      return true;
    }
  }
  // No TermTupleHashIterator call needed here
  return false;
}

/**
 * slotAllNulls: is the slot completely NULL?
 *
 * This does not test for dropped columns, which is OK because we only
 * use it on projected tuples.
 */
export function slotAllNulls(slot: TupleTableSlot): boolean {
  const ncols: number = slot.tts_tupleDescriptor.natts;
  let i: number = 0;
  for (i = 1; i <= ncols; i++) {
    if (!slot_attisnull(slot, i)) {
      return false;
    }
  }
  return true;
}

/**
 * slotNoNulls: is the slot entirely not NULL?
 *
 * This does not test for dropped columns, which is OK because we only
 * use it on projected tuples.
 */
export function slotNoNulls(slot: TupleTableSlot): boolean {
  const ncols: number = slot.tts_tupleDescriptor.natts;
  let i: number = 0;
  for (i = 1; i <= ncols; i++) {
    if (slot_attisnull(slot, i)) {
      return false;
    }
  }
  return true;
}

/**
 *   ExecInitSubPlan
 *
 * Create a SubPlanState for a SubPlan; this is the SubPlan-specific part
 * of ExecInitExpr().  We split it out so that it can be used for InitPlans
 * as well as regular SubPlans.  Note that we don't link the SubPlan into
 * the parent's subPlan list, because that shouldn't happen for InitPlans.
 * Instead, ExecInitExpr() does that one part.
 *
 * We also rely on ExecInitExpr(), more precisely ExecInitSubPlanExpr(), to
 * evaluate input parameters, as that allows them to be evaluated as part of
 * the expression referencing the SubPlan.
 */
export function ExecInitSubPlan(subplan: SubPlan, parent: PlanState): SubPlanState {
  const sstate: SubPlanState = makeNode(SubPlanState, T_SubPlanState);
  const estate: EState = parent.state;
  sstate.subplan = subplan;
  // Link the SubPlanState to already-initialized subplan
  sstate.planstate = list_nth(estate.es_subplanstates, subplan.plan_id - 1);
  // This check can fail if the planner mistakenly puts a parallel-unsafe
  // subplan into a parallelized subquery; see ExecSerializePlan.
  if (sstate.planstate === null) {
    throw elog(21, $c, 866, 'ExecInitSubPlan')("subplan \"%s\" was not initialized", subplan.plan_name);
  }
  // Link to parent's state, too
  sstate.parent = parent;
  // Initialize subexpressions
  sstate.testexpr = ExecInitExpr(subplan.testexpr as any as Expr, parent);
  // initialize my state
  sstate.curTuple = null;
  sstate.curArray = 0;
  sstate.projLeft = null;
  sstate.projRight = null;
  sstate.hashtable = null;
  sstate.hashnulls = null;
  sstate.hashtablestale = false;
  sstate.tuplesContext = null;
  sstate.innerecontext = null;
  sstate.keyColIdx = null;
  sstate.tab_eq_funcoids = null;
  sstate.tab_hash_funcs = null;
  sstate.tab_collations = null;
  sstate.cur_eq_funcs = null;
  // If this is an initplan, it has output parameters that the parent plan
  // will use, so mark those parameters as needing evaluation.  We don't
  // actually run the subplan until we first need one of its outputs.
  //
  // A CTE subplan's output parameter is never to be evaluated in the normal
  // way, so skip this in that case.
  //
  // Note that we don't set parent->chgParam here: the parent plan hasn't
  // been run yet, so no need to force it to re-run.
  if (subplan.setParam !== null && subplan.parParam === null && subplan.subLinkType !== CTE_SUBLINK) {
    let lst: ListCell = null;
    for (let lst__state = { l: subplan.setParam, i: 0 } as ForEachState; lst__state.l !== null && lst__state.i < lst__state.l.length ? (lst = ListCell.at(lst__state.l.elements, lst__state.i), 1) : (lst = null, 0); lst__state.i++) {
      const paramid: number = lst.int_value;
      const prm: ParamExecData = ParamExecData.at(estate.es_param_exec_vals, paramid);
      prm.execPlan = sstate;
    }
  }
  // If we are going to hash the subquery output, initialize relevant stuff.
  // (We don't create the hashtable until needed, though.)
  if (subplan.useHashTable) {
    let ncols: number = 0;
    let i: number = 0;
    let tupDescLeft: TupleDescData = null;
    let tupDescRight: TupleDescData = null;
    let cross_eq_funcoids: Arr<Oid> = null;
    let slot: TupleTableSlot = null;
    let lhs_hash_funcs: FmgrInfo = null;
    let oplist: List = null;
    let lefttlist: List = null;
    let righttlist: List = null;
    let l: ListCell = null;
    // We need a memory context to hold the hash table(s)' tuples
    sstate.tuplesContext = BumpContextCreate(CurrentMemoryContext, $("SubPlan hashed tuples"), 0, 8192, 8388608);
    // and a short-lived exprcontext for function evaluation
    sstate.innerecontext = CreateExprContext(estate);
    // We use ExecProject to evaluate the lefthand and righthand
    // expression lists and form tuples.  (You might think that we could
    // use the sub-select's output tuples directly, but that is not the
    // case if we had to insert any run-time coercions of the sub-select's
    // output datatypes; anyway this avoids storing any resjunk columns
    // that might be in the sub-select's output.)  Run through the
    // combining expressions to build tlists for the lefthand and
    // righthand sides.
    //
    // We also extract the combining operators themselves to initialize
    // the equality and hashing functions for the hash tables.
    if (subplan.testexpr.type === T_OpExpr) {
      // single combining operator
      oplist = list_make1_impl(T_List, list_make_ptr_cell(subplan.testexpr));
    } else if (is_andclause(subplan.testexpr)) {
      // multiple combining operators
      oplist = (subplan.testexpr as any as BoolExpr).args;
    } else {
      // shouldn't see anything else in a hashable subplan
      throw elog(21, $c, 970, 'ExecInitSubPlan')("unrecognized testexpr type: %d", subplan.testexpr.type | 0);
      oplist = null; // keep compiler quiet
    }
    ncols = list_length(oplist);
    lefttlist = righttlist = null;
    sstate.numCols = ncols;
    sstate.keyColIdx = numbers(Int16Array, ncols);
    sstate.tab_eq_funcoids = numbers(Uint32Array, ncols);
    sstate.tab_collations = numbers(Uint32Array, ncols);
    sstate.tab_hash_funcs = allocObjs(FmgrInfo, ncols);
    lhs_hash_funcs = allocObjs(FmgrInfo, ncols);
    sstate.cur_eq_funcs = allocObjs(FmgrInfo, ncols);
    // we'll need the cross-type equality fns below, but not in sstate
    cross_eq_funcoids = numbers(Uint32Array, ncols);
    i = 1;
    for (let l__state = { l: oplist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const opexpr: OpExpr = l.ptr_value;
      let expr: Expr = null;
      let tle: TargetEntry = null;
      const rhs_eq_oper = [0];
      const left_hashfn = [0];
      const right_hashfn = [0];
      // Process lefthand argument
      expr = list_nth_cell(opexpr.args, 0).ptr_value;
      tle = makeTargetEntry(expr, toInt16(i), null, false);
      lefttlist = lappend(lefttlist, tle);
      // Process righthand argument
      expr = list_nth_cell(opexpr.args, 1).ptr_value;
      tle = makeTargetEntry(expr, toInt16(i), null, false);
      righttlist = lappend(righttlist, tle);
      // Lookup the equality function (potentially cross-type)
      cross_eq_funcoids[i - 1] = opexpr.opfuncid;
      fmgr_info(opexpr.opfuncid, FmgrInfo.at(sstate.cur_eq_funcs, i - 1));
      FmgrInfo.at(sstate.cur_eq_funcs, i - 1).fn_expr = opexpr as any as Node;
      // Look up the equality function for the RHS type
      if (!get_compatible_hash_operators(opexpr.opno, null, rhs_eq_oper)) {
        throw elog(21, $c, 1023, 'ExecInitSubPlan')("could not find compatible hash operator for operator %u", opexpr.opno);
      }
      sstate.tab_eq_funcoids[i - 1] = get_opcode(rhs_eq_oper[0]);
      // Lookup the associated hash functions
      if (!get_op_hash_functions(opexpr.opno, left_hashfn, right_hashfn)) {
        throw elog(21, $c, 1030, 'ExecInitSubPlan')("could not find hash function for hash operator %u", opexpr.opno);
      }
      fmgr_info(left_hashfn[0], FmgrInfo.at(lhs_hash_funcs, i - 1));
      fmgr_info(right_hashfn[0], FmgrInfo.at(sstate.tab_hash_funcs, i - 1));
      // Set collation
      sstate.tab_collations[i - 1] = opexpr.inputcollid;
      // keyColIdx is just column numbers 1..n
      sstate.keyColIdx[i - 1] = toInt16(i);
      i++;
    }
    // Construct tupdescs, slots and projection nodes for left and right
    // sides.  The lefthand expressions will be evaluated in the parent
    // plan node's exprcontext, which we don't have access to here.
    // Fortunately we can just pass NULL for now and fill it in later
    // (hack alert!).  The righthand expressions will be evaluated in our
    // own innerecontext.
    tupDescLeft = ExecTypeFromTL(lefttlist);
    slot = ExecInitExtraTupleSlot(estate, tupDescLeft, TTSOpsVirtual);
    sstate.projLeft = ExecBuildProjectionInfo(lefttlist, null, slot, parent, null);
    sstate.descRight = tupDescRight = ExecTypeFromTL(righttlist);
    slot = ExecInitExtraTupleSlot(estate, tupDescRight, TTSOpsVirtual);
    sstate.projRight = ExecBuildProjectionInfo(righttlist, sstate.innerecontext, slot, sstate.planstate, null);
    // Build the ExprState for generating hash values
    sstate.lhs_hash_expr = ExecBuildHash32FromAttrs(tupDescLeft, TTSOpsVirtual, lhs_hash_funcs, sstate.tab_collations, sstate.numCols, sstate.keyColIdx, parent, 0);
    // Create comparator for lookups of rows in the table (potentially
    // cross-type comparisons).
    sstate.cur_eq_comp = ExecBuildGroupingEqual(tupDescLeft, tupDescRight, TTSOpsVirtual, TTSOpsMinimalTuple, ncols, sstate.keyColIdx, cross_eq_funcoids, sstate.tab_collations, parent);
  }
  return sstate;
}

/**
 *   ExecSetParamPlan
 *
 *   Executes a subplan and sets its output parameters.
 *
 * This is called from ExecEvalParamExec() when the value of a PARAM_EXEC
 * parameter is requested and the param's execPlan field is set (indicating
 * that the param has not yet been evaluated).  This allows lazy evaluation
 * of initplans: we don't run the subplan until/unless we need its output.
 * Note that this routine MUST clear the execPlan fields of the plan's
 * output parameters after evaluating them!
 *
 * The results of this function are stored in the EState associated with the
 * ExprContext (particularly, its ecxt_param_exec_vals); any pass-by-ref
 * result Datums are allocated in the EState's per-query memory.  The passed
 * econtext can be any ExprContext belonging to that EState; which one is
 * important only to the extent that the ExprContext's per-tuple memory
 * context is used to evaluate any parameters passed down to the subplan.
 * (Thus in principle, the shorter-lived the ExprContext the better, since
 * that data isn't needed after we return.  In practice, because initplan
 * parameters are never more complex than Vars, Aggrefs, etc, evaluating them
 * currently never leaks any memory anyway.)
 */
export function ExecSetParamPlan(node: SubPlanState, econtext: ExprContext): void {
  const subplan: SubPlan = node.subplan;
  const planstate: PlanState = node.planstate;
  const subLinkType: SubLinkType = subplan.subLinkType;
  const estate: EState = planstate.state;
  const dir: ScanDirection = estate.es_direction;
  let oldcontext: MemoryContextData = null;
  let slot: TupleTableSlot = null;
  let l: ListCell = null;
  let found: boolean = false;
  let astate: ArrayBuildStateAny = null;
  if (subLinkType === ANY_SUBLINK || subLinkType === ALL_SUBLINK) {
    throw elog(21, $c, 1134, 'ExecSetParamPlan')("ANY/ALL subselect unsupported as initplan");
  }
  if (subLinkType === CTE_SUBLINK) {
    throw elog(21, $c, 1136, 'ExecSetParamPlan')("CTE subplans should not be executed via ExecSetParamPlan");
  }
  if (subplan.parParam !== null || subplan.args !== null) {
    throw elog(21, $c, 1138, 'ExecSetParamPlan')("correlated subplans should not be executed via ExecSetParamPlan");
  }
  // Enforce forward scan direction regardless of caller. It's hard but not
  // impossible to get here in backward scan, so make it work anyway.
  estate.es_direction = ForwardScanDirection;
  // Initialize ArrayBuildStateAny in caller's context, if needed
  if (subLinkType === ARRAY_SUBLINK) {
    astate = initArrayResultAny(subplan.firstColType, CurrentMemoryContext, true);
  }
  // Must switch to per-query memory context.
  oldcontext = MemoryContextSwitchTo(econtext.ecxt_per_query_memory);
  // Run the plan.  (If it needs to be rescanned, the first ExecProcNode
  // call will take care of that.)
  for (slot = ExecProcNode(planstate); !(slot === null || (slot.tts_flags & 2) !== 0); slot = ExecProcNode(planstate)) {
    const tdesc: TupleDescData = slot.tts_tupleDescriptor;
    let i: number = 1;
    if (subLinkType === EXISTS_SUBLINK) {
      // There can be only one setParam...
      const paramid: number = list_nth_cell(subplan.setParam, 0).int_value;
      const prm: ParamExecData = ParamExecData.at(econtext.ecxt_param_exec_vals, paramid);
      prm.execPlan = null;
      prm.value = BoolGetDatum(true);
      prm.isnull = false;
      found = true;
      break;
    }
    if (subLinkType === ARRAY_SUBLINK) {
      let dvalue: Datum = 0;
      const disnull = [false];
      found = true;
      // stash away current value
      dvalue = slot_getattr(slot, 1, disnull);
      astate = accumArrayResultAny(astate, dvalue, disnull[0], subplan.firstColType, oldcontext);
      // keep scanning subplan to collect all values
      continue;
    }
    if (found && (subLinkType === EXPR_SUBLINK || subLinkType === MULTIEXPR_SUBLINK || subLinkType === ROWCOMPARE_SUBLINK)) {
      throw ereport(21, $c, 1199, 'ExecSetParamPlan')(errcode(66), errmsg("more than one row returned by a subquery used as an expression"));
    }
    found = true;
    // We need to copy the subplan's tuple into our own context, in case
    // any of the params are pass-by-ref type --- the pointers stored in
    // the param structs will point at this copied tuple! node->curTuple
    // keeps track of the copied tuple for eventual freeing.
    if (node.curTuple) {
      heap_freetuple(node.curTuple);
    }
    node.curTuple = ExecCopySlotHeapTuple(slot);
    // Now set all the setParam params from the columns of the tuple
    for (let l__state = { l: subplan.setParam, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const paramid: number = l.int_value;
      const prm: ParamExecData = ParamExecData.at(econtext.ecxt_param_exec_vals, paramid);
      prm.execPlan = null;
      prm.value = heap_getattr(node.curTuple, i, tdesc, prm.isnull$);
      i++;
    }
  }
  if (subLinkType === ARRAY_SUBLINK) {
    // There can be only one setParam...
    const paramid: number = list_nth_cell(subplan.setParam, 0).int_value;
    const prm: ParamExecData = ParamExecData.at(econtext.ecxt_param_exec_vals, paramid);
    // We build the result array in query context so it won't disappear;
    // to avoid leaking memory across repeated calls, we have to remember
    // the latest value, much as for curTuple above.
    if (node.curArray !== 0) {
      pfree(DatumGetPointer(node.curArray));
    }
    node.curArray = makeArrayResultAny(astate, econtext.ecxt_per_query_memory, true);
    prm.execPlan = null;
    prm.value = node.curArray;
    prm.isnull = false;
  } else if (!found) {
    if (subLinkType === EXISTS_SUBLINK) {
      // There can be only one setParam...
      const paramid: number = list_nth_cell(subplan.setParam, 0).int_value;
      const prm: ParamExecData = ParamExecData.at(econtext.ecxt_param_exec_vals, paramid);
      prm.execPlan = null;
      prm.value = BoolGetDatum(false);
      prm.isnull = false;
    } else {
      // For other sublink types, set all the output params to NULL
      for (let l__state = { l: subplan.setParam, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        const paramid: number = l.int_value;
        const prm: ParamExecData = ParamExecData.at(econtext.ecxt_param_exec_vals, paramid);
        prm.execPlan = null;
        prm.value = 0;
        prm.isnull = true;
      }
    }
  }
  MemoryContextSwitchTo(oldcontext);
  // restore scan direction
  estate.es_direction = dir;
}

/**
 * ExecSetParamPlanMulti
 *
 * Apply ExecSetParamPlan to evaluate any not-yet-evaluated initplan output
 * parameters whose ParamIDs are listed in "params".  Any listed params that
 * are not initplan outputs are ignored.
 *
 * As with ExecSetParamPlan, any ExprContext belonging to the current EState
 * can be used, but in principle a shorter-lived ExprContext is better than a
 * longer-lived one.
 */
export function ExecSetParamPlanMulti(params: Bitmapset, econtext: ExprContext): void {
  let paramid: number = 0;
  paramid = -1;
  while ((paramid = bms_next_member(params, paramid)) >= 0) {
    const prm: ParamExecData = ParamExecData.at(econtext.ecxt_param_exec_vals, paramid);
    if (prm.execPlan !== null) {
      // Parameter not evaluated yet, so go do it
      ExecSetParamPlan(prm.execPlan, econtext);
      // ExecSetParamPlan should have processed this param...
    }
  }
}

/** Mark an initplan as needing recalculation */
export function ExecReScanSetParamPlan(node: SubPlanState, parent: PlanState): void {
  const planstate: PlanState = node.planstate;
  const subplan: SubPlan = node.subplan;
  const estate: EState = parent.state;
  let l: ListCell = null;
  // sanity checks
  if (subplan.parParam !== null) {
    throw elog(21, $c, 1327, 'ExecReScanSetParamPlan')("direct correlated subquery unsupported as initplan");
  }
  if (subplan.setParam === null) {
    throw elog(21, $c, 1329, 'ExecReScanSetParamPlan')("setParam list of initplan is empty");
  }
  if (planstate.plan.extParam === null) {
    throw elog(21, $c, 1331, 'ExecReScanSetParamPlan')("extParam set of initplan is empty");
  }
  // Don't actually re-scan: it'll happen inside ExecSetParamPlan if needed.
  // Mark this subplan's output parameters as needing recalculation.
  //
  // CTE subplans are never executed via parameter recalculation; instead
  // they get run when called by nodeCtescan.c.  So don't mark the output
  // parameter of a CTE subplan as dirty, but do set the chgParam bit for it
  // so that dependent plan nodes will get told to rescan.
  for (let l__state = { l: subplan.setParam, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const paramid: number = l.int_value;
    const prm: ParamExecData = ParamExecData.at(estate.es_param_exec_vals, paramid);
    if (subplan.subLinkType !== CTE_SUBLINK) {
      prm.execPlan = node;
    }
    parent.chgParam = bms_add_member(parent.chgParam, paramid);
  }
}

// nodeMergejoin.c
//   routines supporting merge joins
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeMergejoin.c
import { IndexAmTranslateStrategy } from '../access/index/amapi.ts';
import { ExecMarkPos, ExecReScan, ExecRestrPos } from './execAmi.ts';
import { ExecInitExpr, ExecInitQual } from './execExpr.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecInitExtraTupleSlot, ExecInitNullTupleSlot, ExecInitResultTupleSlotTL, TTSOpsVirtual } from './execTuples.ts';
import { CreateExprContext, ExecAssignExprContext, ExecAssignProjectionInfo, ExecGetResultSlotOps, ExecGetResultType } from './execUtils.ts';
import { get_op_opfamily_properties, get_opfamily_method, get_opfamily_proc } from '../utils/cache/lsyscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { OidFunctionCall1Coll } from '../utils/fmgr/fmgr.ts';
import { CurrentMemoryContext, MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { PrepareSortSupportComparisonShim } from '../utils/sort/sortsupport.ts';
import { COMPARE_EQ } from '../../include/access/cmptype.ts';
import { BTORDER_PROC, BTSORTSUPPORT_PROC } from '../../include/access/nbtree.ts';
import { EXEC_FLAG_MARK, EXEC_FLAG_REWIND } from '../../include/executor/executor.ts';
import { ExecEvalExpr, ExecProcNode, ExecProject, ExecQual } from '../../include/executor/executor.inline.ts';
import { ExecClearTuple, ExecCopySlot } from '../../include/executor/tuptable.inline.ts';
import { MergeJoinState } from '../../include/nodes/execnodes.ts';
import { JOIN_ANTI, JOIN_FULL, JOIN_INNER, JOIN_LEFT, JOIN_RIGHT, JOIN_RIGHT_ANTI, JOIN_SEMI, T_Const, T_Material, T_MergeJoinState, T_OpExpr } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { SortSupportData } from '../../include/utils/sortsupport.ts';
import { ApplySortComparator } from '../../include/utils/sortsupport.inline.ts';
import { Arr, Datum, Layout, Struct, allocObjs, elemAt, fieldBox, makeNode } from '../../runtime/c.ts';
import { DatumGetBool } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { TupleTableSlot, TupleTableSlotOps } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, ExprState, PlanState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { MergeJoin } from '../../include/nodes/plannodes.ts';
import type { Const, OpExpr } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';

export const EXEC_MJ_INITIALIZE_OUTER = 1;
export const EXEC_MJ_INITIALIZE_INNER = 2;
export const EXEC_MJ_ENDOUTER = 10;
export const EXEC_MJ_SKIP_TEST = 7;
export const EXEC_MJ_ENDINNER = 11;
export const EXEC_MJ_JOINTUPLES = 3;
export const EXEC_MJ_NEXTINNER = 6;
export const EXEC_MJ_NEXTOUTER = 4;
export const EXEC_MJ_TESTOUTER = 5;
export const EXEC_MJ_SKIPINNER_ADVANCE = 9;
export const EXEC_MJ_SKIPOUTER_ADVANCE = 8;

/** Result type for MJEvalOuterValues and MJEvalInnerValues */

export const MJEVAL_MATCHABLE: number = 0;
export const MJEVAL_NONMATCHABLE: number = 1;
export const MJEVAL_ENDOFJOIN: number = 2;

export type MJEvalResult = number;

/** Runtime data for each mergejoin clause */
export class MergeJoinClauseData extends Struct {
  /** left-hand (outer) input expression */
  lexpr: ExprState = null;
  /** right-hand (inner) input expression */
  rexpr: ExprState = null;
  /** current left-hand value */
  ldatum: Datum = 0;
  /** current right-hand value */
  rdatum: Datum = 0;
  /** and their isnull flags */
  lisnull$v: boolean = false;
  lisnull$p: Arr<boolean> = null;
  get lisnull(): boolean { const p = this.lisnull$p; return p === null ? this.lisnull$v : p[0]; }
  set lisnull(v: boolean) { const p = this.lisnull$p; if (p === null) this.lisnull$v = v; else p[0] = v; }
  get lisnull$(): Arr<boolean> { return (this.lisnull$p ??= fieldBox(this.lisnull$v, "bool")); }
  risnull$v: boolean = false;
  risnull$p: Arr<boolean> = null;
  get risnull(): boolean { const p = this.risnull$p; return p === null ? this.risnull$v : p[0]; }
  set risnull(v: boolean) { const p = this.risnull$p; if (p === null) this.risnull$v = v; else p[0] = v; }
  get risnull$(): Arr<boolean> { return (this.risnull$p ??= fieldBox(this.risnull$v, "bool")); }
  ssup: SortSupportData = new SortSupportData();
  $copy(s: any): void { this.lexpr = s.lexpr; this.rexpr = s.rexpr; this.ldatum = s.ldatum; this.rdatum = s.rdatum; this.lisnull = s.lisnull; this.risnull = s.risnull; this.ssup.$set(s.ssup); }
  $clear(): void { this.lexpr = null; this.rexpr = null; this.ldatum = 0; this.rdatum = 0; this.lisnull = false; this.risnull = false; this.ssup.$zero(); }
  static at(p: MergeJoinClauseData, i: number): MergeJoinClauseData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["lexpr", 0, "ptr", 0], ["rexpr", 8, "ptr", 0], ["ldatum", 16, "datum", 0], ["rdatum", 24, "datum", 0], ["lisnull", 32, "bool", 0], ["risnull", 33, "bool", 0], ["ssup", 40, "obj", 0, () => SortSupportData]];
}

/** For error reports. */
const $c = 'nodeMergejoin.c';

// INTERFACE ROUTINES
//   ExecMergeJoin      mergejoin outer and inner relations.
//   ExecInitMergeJoin    creates and initializes run time states
//   ExecEndMergeJoin    cleans up the node.
//
// NOTES
//
//   Merge-join is done by joining the inner and outer tuples satisfying
//   join clauses of the form ((= outerKey innerKey) ...).
//   The join clause list is provided by the query planner and may contain
//   more than one (= outerKey innerKey) clause (for composite sort key).
//
//   However, the query executor needs to know whether an outer
//   tuple is "greater/smaller" than an inner tuple so that it can
//   "synchronize" the two relations. For example, consider the following
//   relations:
//
//       outer: (0 ^1 1 2 5 5 5 6 6 7)  current tuple: 1
//       inner: (1 ^3 5 5 5 5 6)      current tuple: 3
//
//   To continue the merge-join, the executor needs to scan both inner
//   and outer relations till the matching tuples 5. It needs to know
//   that currently inner tuple 3 is "greater" than outer tuple 1 and
//   therefore it should scan the outer relation first to find a
//   matching tuple and so on.
//
//   Therefore, rather than directly executing the merge join clauses,
//   we evaluate the left and right key expressions separately and then
//   compare the columns one at a time (see MJCompare).  The planner
//   passes us enough information about the sort ordering of the inputs
//   to allow us to determine how to make the comparison.  We may use the
//   appropriate btree comparison function, since Postgres' only notion
//   of ordering is specified by btree opfamilies.
//
//
//   Consider the above relations and suppose that the executor has
//   just joined the first outer "5" with the last inner "5". The
//   next step is of course to join the second outer "5" with all
//   the inner "5's". This requires repositioning the inner "cursor"
//   to point at the first inner "5". This is done by "marking" the
//   first inner 5 so we can restore the "cursor" to it before joining
//   with the second outer 5. The access method interface provides
//   routines to mark and restore to a tuple.
//
//
//   Essential operation of the merge join algorithm is as follows:
//
//   Join {
//     get initial outer and inner tuples        INITIALIZE
//     do forever {
//       while (outer != inner) {          SKIP_TEST
//         if (outer < inner)
//           advance outer            SKIPOUTER_ADVANCE
//         else
//           advance inner            SKIPINNER_ADVANCE
//       }
//       mark inner position              SKIP_TEST
//       do forever {
//         while (outer == inner) {
//           join tuples              JOINTUPLES
//           advance inner position        NEXTINNER
//         }
//         advance outer position          NEXTOUTER
//         if (outer == mark)            TESTOUTER
//           restore inner position to mark    TESTOUTER
//         else
//           break  // return to top of outer loop
//       }
//     }
//   }
//
//   The merge join operation is coded in the fashion
//   of a state machine.  At each state, we do something and then
//   proceed to another state.  This state is stored in the node's
//   execution state information and is preserved across calls to
//   ExecMergeJoin. -cim 10/31/89

// States of the ExecMergeJoin state machine

// Runtime data for each mergejoin clause

// Executable expression trees

// left-hand (outer) input expression

// right-hand (inner) input expression

// If we have a current left or right input tuple, the values of the
// expressions are loaded into these fields:

// current left-hand value

// current right-hand value

// and their isnull flags

// Everything we need to know to compare the left and right values is
// stored here.

// Result type for MJEvalOuterValues and MJEvalInnerValues

// normal, potentially matchable tuple

// tuple cannot join because it has a null

// end of input (physical or effective)

/**
 * MJExamineQuals
 *
 * This deconstructs the list of mergejoinable expressions, which is given
 * to us by the planner in the form of a list of "leftexpr = rightexpr"
 * expression trees in the order matching the sort columns of the inputs.
 * We build an array of MergeJoinClause structs containing the information
 * we will need at runtime.  Each struct essentially tells us how to compare
 * the two expressions from the original clause.
 *
 * In addition to the expressions themselves, the planner passes the btree
 * opfamily OID, collation OID, btree strategy number (BTLessStrategyNumber or
 * BTGreaterStrategyNumber), and nulls-first flag that identify the intended
 * sort ordering for each merge key.  The mergejoinable operator is an
 * equality operator in the opfamily, and the two inputs are guaranteed to be
 * ordered in either increasing or decreasing (respectively) order according
 * to the opfamily and collation, with nulls at the indicated end of the range.
 * This allows us to obtain the needed comparison function from the opfamily.
 */
export function MJExamineQuals(mergeclauses: List, mergefamilies: Arr<Oid>, mergecollations: Arr<Oid>, mergereversals: Arr<boolean>, mergenullsfirst: Arr<boolean>, parent: PlanState): MergeJoinClauseData {
  let clauses: MergeJoinClauseData = null;
  const nClauses: number = list_length(mergeclauses);
  let iClause: number = 0;
  let cl: ListCell = null;
  clauses = allocObjs(MergeJoinClauseData, nClauses);
  iClause = 0;
  for (let cl__state = { l: mergeclauses, i: 0 } as ForEachState; cl__state.l !== null && cl__state.i < cl__state.l.length ? (cl = ListCell.at(cl__state.l.elements, cl__state.i), 1) : (cl = null, 0); cl__state.i++) {
    const qual: OpExpr = cl.ptr_value;
    const clause: MergeJoinClauseData = MergeJoinClauseData.at(clauses, iClause);
    const opfamily: Oid = mergefamilies[iClause];
    const collation: Oid = mergecollations[iClause];
    const reversed: boolean = mergereversals[iClause];
    const nulls_first: boolean = mergenullsfirst[iClause];
    const op_strategy = [0];
    const op_lefttype = [0];
    const op_righttype = [0];
    let sortfunc: Oid = 0;
    if ((qual as any as Node).type !== T_OpExpr) {
      throw elog(21, $c, 206, 'MJExamineQuals')("mergejoin clause is not an OpExpr");
    }
    // Prepare the input expressions for execution.
    clause.lexpr = ExecInitExpr(list_nth_cell(qual.args, 0).ptr_value, parent);
    clause.rexpr = ExecInitExpr(list_nth_cell(qual.args, 1).ptr_value, parent);
    // Set up sort support data
    clause.ssup.ssup_cxt = CurrentMemoryContext;
    clause.ssup.ssup_collation = collation;
    clause.ssup.ssup_reverse = reversed;
    clause.ssup.ssup_nulls_first = nulls_first;
    // Extract the operator's declared left/right datatypes
    get_op_opfamily_properties(qual.opno, opfamily, false, op_strategy, op_lefttype, op_righttype);
    if (IndexAmTranslateStrategy(op_strategy[0] & 0xffff, get_opfamily_method(opfamily), opfamily, true) !== COMPARE_EQ) {
      // should not happen
      throw elog(21, $c, 226, 'MJExamineQuals')("cannot merge using non-equality operator %u", qual.opno);
    }
    // sortsupport routine must know if abbreviation optimization is
    // applicable in principle.  It is never applicable for merge joins
    // because there is no convenient opportunity to convert to
    // alternative representation.
    clause.ssup.abbreviate = false;
    // And get the matching support or comparison function
    sortfunc = get_opfamily_proc(opfamily, op_lefttype[0], op_righttype[0], BTSORTSUPPORT_PROC);
    if (sortfunc !== 0) {
      // The sort support function can provide a comparator
      OidFunctionCall1Coll(sortfunc, 0, clause.ssup ?? 0);
    }
    if (clause.ssup.comparator === null) {
      // support not available, get comparison func
      sortfunc = get_opfamily_proc(opfamily, op_lefttype[0], op_righttype[0], BTORDER_PROC);
      if (sortfunc === 0) { // should not happen
        throw elog(21, $c, 256, 'MJExamineQuals')("missing support function %d(%u,%u) in opfamily %u", 1, op_lefttype[0], op_righttype[0], opfamily);
      }
      // We'll use a shim to call the old-style btree comparator
      PrepareSortSupportComparisonShim(sortfunc, clause.ssup);
    }
    iClause++;
  }
  return clauses;
}

/**
 * MJEvalOuterValues
 *
 * Compute the values of the mergejoined expressions for the current
 * outer tuple.  We also detect whether it's impossible for the current
 * outer tuple to match anything --- this is true if it yields a NULL
 * input, since we assume mergejoin operators are strict.  If the NULL
 * is in the first join column, and that column sorts nulls last, then
 * we can further conclude that no following tuple can match anything
 * either, since they must all have nulls in the first column.  However,
 * that case is only interesting if we're not in FillOuter mode, else
 * we have to visit all the tuples anyway.
 *
 * For the convenience of callers, we also make this routine responsible
 * for testing for end-of-input (null outer tuple), and returning
 * MJEVAL_ENDOFJOIN when that's seen.  This allows the same code to be used
 * for both real end-of-input and the effective end-of-input represented by
 * a first-column NULL.
 *
 * We evaluate the values in OuterEContext, which can be reset each
 * time we move to a new tuple.
 */
export function MJEvalOuterValues(mergestate: MergeJoinState): number {
  const econtext: ExprContext = mergestate.mj_OuterEContext;
  let result: number = MJEVAL_MATCHABLE;
  let i: number = 0;
  let oldContext: MemoryContextData = null;
  // Check for end of outer subplan
  if (mergestate.mj_OuterTupleSlot === null || (mergestate.mj_OuterTupleSlot.tts_flags & 2) !== 0) {
    return MJEVAL_ENDOFJOIN;
  }
  MemoryContextReset(econtext.ecxt_per_tuple_memory);
  oldContext = MemoryContextSwitchTo(econtext.ecxt_per_tuple_memory);
  econtext.ecxt_outertuple = mergestate.mj_OuterTupleSlot;
  for (i = 0; i < mergestate.mj_NumClauses; i++) {
    const clause: MergeJoinClauseData = MergeJoinClauseData.at(mergestate.mj_Clauses, i);
    clause.ldatum = ExecEvalExpr(clause.lexpr, econtext, clause.lisnull$);
    if (clause.lisnull) {
      // match is impossible; can we end the join early?
      if (i === 0 && !clause.ssup.ssup_nulls_first && !mergestate.mj_FillOuter) {
        result = MJEVAL_ENDOFJOIN;
      } else if (result === MJEVAL_MATCHABLE) {
        result = MJEVAL_NONMATCHABLE;
      }
    }
  }
  MemoryContextSwitchTo(oldContext);
  return result;
}

/**
 * MJEvalInnerValues
 *
 * Same as above, but for the inner tuple.  Here, we have to be prepared
 * to load data from either the true current inner, or the marked inner,
 * so caller must tell us which slot to load from.
 */
export function MJEvalInnerValues(mergestate: MergeJoinState, innerslot: TupleTableSlot): number {
  const econtext: ExprContext = mergestate.mj_InnerEContext;
  let result: number = MJEVAL_MATCHABLE;
  let i: number = 0;
  let oldContext: MemoryContextData = null;
  // Check for end of inner subplan
  if (innerslot === null || (innerslot.tts_flags & 2) !== 0) {
    return MJEVAL_ENDOFJOIN;
  }
  MemoryContextReset(econtext.ecxt_per_tuple_memory);
  oldContext = MemoryContextSwitchTo(econtext.ecxt_per_tuple_memory);
  econtext.ecxt_innertuple = innerslot;
  for (i = 0; i < mergestate.mj_NumClauses; i++) {
    const clause: MergeJoinClauseData = MergeJoinClauseData.at(mergestate.mj_Clauses, i);
    clause.rdatum = ExecEvalExpr(clause.rexpr, econtext, clause.risnull$);
    if (clause.risnull) {
      // match is impossible; can we end the join early?
      if (i === 0 && !clause.ssup.ssup_nulls_first && !mergestate.mj_FillInner) {
        result = MJEVAL_ENDOFJOIN;
      } else if (result === MJEVAL_MATCHABLE) {
        result = MJEVAL_NONMATCHABLE;
      }
    }
  }
  MemoryContextSwitchTo(oldContext);
  return result;
}

/**
 * MJCompare
 *
 * Compare the mergejoinable values of the current two input tuples
 * and return 0 if they are equal (ie, the mergejoin equalities all
 * succeed), >0 if outer > inner, <0 if outer < inner.
 *
 * MJEvalOuterValues and MJEvalInnerValues must already have been called
 * for the current outer and inner tuples, respectively.
 */
export function MJCompare(mergestate: MergeJoinState): number {
  let result: number = 0;
  let nulleqnull: boolean = false;
  const econtext: ExprContext = mergestate.ps_ExprContext;
  let i: number = 0;
  let oldContext: MemoryContextData = null;
  // Call the comparison functions in short-lived context, in case they leak
  // memory.
  MemoryContextReset(econtext.ecxt_per_tuple_memory);
  oldContext = MemoryContextSwitchTo(econtext.ecxt_per_tuple_memory);
  for (i = 0; i < mergestate.mj_NumClauses; i++) {
    const clause: MergeJoinClauseData = MergeJoinClauseData.at(mergestate.mj_Clauses, i);
    // Special case for NULL-vs-NULL, else use standard comparison.
    if (clause.lisnull && clause.risnull) {
      nulleqnull = true; // NULL "=" NULL
      continue;
    }
    result = ApplySortComparator(clause.ldatum, clause.lisnull, clause.rdatum, clause.risnull, clause.ssup);
    if (result !== 0) {
      break;
    }
  }
  // If we had any NULL-vs-NULL inputs, we do not want to report that the
  // tuples are equal.  Instead, if result is still 0, change it to +1. This
  // will result in advancing the inner side of the join.
  //
  // Likewise, if there was a constant-false joinqual, do not report
  // equality.  We have to check this as part of the mergequals, else the
  // rescan logic will do the wrong thing.
  if (result === 0 && (nulleqnull || mergestate.mj_ConstFalseJoin)) {
    result = 1;
  }
  MemoryContextSwitchTo(oldContext);
  return result;
}

/**
 * Generate a fake join tuple with nulls for the inner tuple,
 * and return it if it passes the non-join quals.
 */
export function MJFillOuter(node: MergeJoinState): TupleTableSlot {
  const econtext: ExprContext = node.ps_ExprContext;
  const otherqual: ExprState = node.qual;
  MemoryContextReset(econtext.ecxt_per_tuple_memory);
  econtext.ecxt_outertuple = node.mj_OuterTupleSlot;
  econtext.ecxt_innertuple = node.mj_NullInnerTupleSlot;
  if (ExecQual(otherqual, econtext)) {
    // qualification succeeded.  now form the desired projection tuple and
    // return the slot containing it.
    return ExecProject(node.ps_ProjInfo);
  } else {
    if (node.instrument) {
      node.instrument.nfiltered2 += 1;
    }
  }
  return null;
}

/**
 * Generate a fake join tuple with nulls for the outer tuple,
 * and return it if it passes the non-join quals.
 */
export function MJFillInner(node: MergeJoinState): TupleTableSlot {
  const econtext: ExprContext = node.ps_ExprContext;
  const otherqual: ExprState = node.qual;
  MemoryContextReset(econtext.ecxt_per_tuple_memory);
  econtext.ecxt_outertuple = node.mj_NullOuterTupleSlot;
  econtext.ecxt_innertuple = node.mj_InnerTupleSlot;
  if (ExecQual(otherqual, econtext)) {
    // qualification succeeded.  now form the desired projection tuple and
    // return the slot containing it.
    return ExecProject(node.ps_ProjInfo);
  } else {
    if (node.instrument) {
      node.instrument.nfiltered2 += 1;
    }
  }
  return null;
}

/**
 * Check that a qual condition is constant true or constant false.
 * If it is constant false (or null), set *is_const_false to true.
 *
 * Constant true would normally be represented by a NIL list, but we allow an
 * actual bool Const as well.  We do expect that the planner will have thrown
 * away any non-constant terms that have been ANDed with a constant false.
 */
export function check_constant_qual(qual: List, is_const_false: Arr<boolean>): boolean {
  let lc: ListCell = null;
  for (let lc__state = { l: qual, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const con: Const = lc.ptr_value;
    if (con === null || (con as any as Node).type !== T_Const) {
      return false;
    }
    if (con.constisnull || !DatumGetBool(con.constvalue)) {
      is_const_false[0] = true;
    }
  }
  return true;
}

//   ExecMergeTupleDump
//
//   This function is called through the MJ_dump() macro
//   when EXEC_MERGEJOINDEBUG is defined

/** ExecMergeJoin */
export function ExecMergeJoin(pstate: PlanState): TupleTableSlot {
  const node: MergeJoinState = pstate as any as MergeJoinState;
  let joinqual: ExprState = null;
  let otherqual: ExprState = null;
  let qualResult: boolean = false;
  let compareResult: number = 0;
  let innerPlan: PlanState = null;
  let innerTupleSlot: TupleTableSlot = null;
  let outerPlan: PlanState = null;
  let outerTupleSlot: TupleTableSlot = null;
  let econtext: ExprContext = null;
  let doFillOuter: boolean = false;
  let doFillInner: boolean = false;
  CHECK_FOR_INTERRUPTS();
  // get information from node
  innerPlan = node.righttree;
  outerPlan = node.lefttree;
  econtext = node.ps_ExprContext;
  joinqual = node.joinqual;
  otherqual = node.qual;
  doFillOuter = node.mj_FillOuter;
  doFillInner = node.mj_FillInner;
  // Reset per-tuple memory context to free any expression evaluation
  // storage allocated in the previous tuple cycle.
  MemoryContextReset(econtext.ecxt_per_tuple_memory);
  // ok, everything is setup.. let's go to work
  for (;;) {
    // get the current state of the join and do things accordingly.
    switch (node.mj_JoinState) {
      // EXEC_MJ_INITIALIZE_OUTER means that this is the first time
      // ExecMergeJoin() has been called and so we have to fetch the
      // first matchable tuple for both outer and inner subplans. We
      // do the outer side in INITIALIZE_OUTER state, then advance
      // to INITIALIZE_INNER state for the inner subplan.
      case EXEC_MJ_INITIALIZE_OUTER:
        outerTupleSlot = ExecProcNode(outerPlan);
        node.mj_OuterTupleSlot = outerTupleSlot;
        // Compute join values and check for unmatchability
        switch (MJEvalOuterValues(node)) {
          case MJEVAL_MATCHABLE:
            // OK to go get the first inner tuple
            node.mj_JoinState = EXEC_MJ_INITIALIZE_INNER;
            break;
          case MJEVAL_NONMATCHABLE:
            // Stay in same state to fetch next outer tuple
            if (doFillOuter) {
              // Generate a fake join tuple with nulls for the
              // inner tuple, and return it if it passes the
              // non-join quals.
              let result: TupleTableSlot = null;
              result = MJFillOuter(node);
              if (result) {
                return result;
              }
            }
            break;
          case MJEVAL_ENDOFJOIN:
            // No more outer tuples
            if (doFillInner) {
              // Need to emit right-join tuples for remaining
              // inner tuples. We set MatchedInner = true to
              // force the ENDOUTER state to advance inner.
              node.mj_JoinState = EXEC_MJ_ENDOUTER;
              node.mj_MatchedInner = true;
              break;
            }
            // Otherwise we're done.
            return null;
        }
        break;
      case EXEC_MJ_INITIALIZE_INNER:
        innerTupleSlot = ExecProcNode(innerPlan);
        node.mj_InnerTupleSlot = innerTupleSlot;
        // Compute join values and check for unmatchability
        switch (MJEvalInnerValues(node, innerTupleSlot)) {
          case MJEVAL_MATCHABLE:
            // OK, we have the initial tuples.  Begin by skipping
            // non-matching tuples.
            node.mj_JoinState = EXEC_MJ_SKIP_TEST;
            break;
          case MJEVAL_NONMATCHABLE:
            // Mark before advancing, if wanted
            if (node.mj_ExtraMarks) {
              ExecMarkPos(innerPlan);
            }
            // Stay in same state to fetch next inner tuple
            if (doFillInner) {
              // Generate a fake join tuple with nulls for the
              // outer tuple, and return it if it passes the
              // non-join quals.
              let result: TupleTableSlot = null;
              result = MJFillInner(node);
              if (result) {
                return result;
              }
            }
            break;
          case MJEVAL_ENDOFJOIN:
            // No more inner tuples
            if (doFillOuter) {
              // Need to emit left-join tuples for all outer
              // tuples, including the one we just fetched.  We
              // set MatchedOuter = false to force the ENDINNER
              // state to emit first tuple before advancing
              // outer.
              node.mj_JoinState = EXEC_MJ_ENDINNER;
              node.mj_MatchedOuter = false;
              break;
            }
            // Otherwise we're done.
            return null;
        }
        break;
      // EXEC_MJ_JOINTUPLES means we have two tuples which satisfied
      // the merge clause so we join them and then proceed to get
      // the next inner tuple (EXEC_MJ_NEXTINNER).
      case EXEC_MJ_JOINTUPLES:
        // Set the next state machine state.  The right things will
        // happen whether we return this join tuple or just fall
        // through to continue the state machine execution.
        node.mj_JoinState = EXEC_MJ_NEXTINNER;
        // Check the extra qual conditions to see if we actually want
        // to return this join tuple.  If not, can proceed with merge.
        // We must distinguish the additional joinquals (which must
        // pass to consider the tuples "matched" for outer-join logic)
        // from the otherquals (which must pass before we actually
        // return the tuple).
        //
        // We don't bother with a ResetExprContext here, on the
        // assumption that we just did one while checking the merge
        // qual.  One per tuple should be sufficient.  We do have to
        // set up the econtext links to the tuples for ExecQual to
        // use.
        outerTupleSlot = node.mj_OuterTupleSlot;
        econtext.ecxt_outertuple = outerTupleSlot;
        innerTupleSlot = node.mj_InnerTupleSlot;
        econtext.ecxt_innertuple = innerTupleSlot;
        qualResult = joinqual === null || ExecQual(joinqual, econtext);
        if (qualResult) {
          node.mj_MatchedOuter = true;
          node.mj_MatchedInner = true;
          // In an antijoin, we never return a matched tuple
          if (node.jointype === JOIN_ANTI) {
            node.mj_JoinState = EXEC_MJ_NEXTOUTER;
            break;
          }
          // If we only need to consider the first matching inner
          // tuple, then advance to next outer tuple after we've
          // processed this one.
          if (node.single_match) {
            node.mj_JoinState = EXEC_MJ_NEXTOUTER;
          }
          // In a right-antijoin, we never return a matched tuple.
          // If it's not an inner_unique join, we need to stay on
          // the current outer tuple to continue scanning the inner
          // side for matches.
          if (node.jointype === JOIN_RIGHT_ANTI) {
            break;
          }
          qualResult = otherqual === null || ExecQual(otherqual, econtext);
          if (qualResult) {
            // qualification succeeded.  now form the desired
            // projection tuple and return the slot containing it.
            return ExecProject(node.ps_ProjInfo);
          } else {
            if (node.instrument) {
              node.instrument.nfiltered2 += 1;
            }
          }
        } else {
          if (node.instrument) {
            node.instrument.nfiltered1 += 1;
          }
        }
        break;
      // EXEC_MJ_NEXTINNER means advance the inner scan to the next
      // tuple. If the tuple is not nil, we then proceed to test it
      // against the join qualification.
      //
      // Before advancing, we check to see if we must emit an
      // outer-join fill tuple for this inner tuple.
      case EXEC_MJ_NEXTINNER:
        if (doFillInner && !node.mj_MatchedInner) {
          // Generate a fake join tuple with nulls for the outer
          // tuple, and return it if it passes the non-join quals.
          let result: TupleTableSlot = null;
          node.mj_MatchedInner = true; // do it only once
          result = MJFillInner(node);
          if (result) {
            return result;
          }
        }
        // now we get the next inner tuple, if any.  If there's none,
        // advance to next outer tuple (which may be able to join to
        // previously marked tuples).
        //
        // NB: must NOT do "extraMarks" here, since we may need to
        // return to previously marked tuples.
        innerTupleSlot = ExecProcNode(innerPlan);
        node.mj_InnerTupleSlot = innerTupleSlot;
        node.mj_MatchedInner = false;
        // Compute join values and check for unmatchability
        switch (MJEvalInnerValues(node, innerTupleSlot)) {
          case MJEVAL_MATCHABLE:
            // Test the new inner tuple to see if it matches
            // outer.
            //
            // If they do match, then we join them and move on to
            // the next inner tuple (EXEC_MJ_JOINTUPLES).
            //
            // If they do not match then advance to next outer
            // tuple.
            compareResult = MJCompare(node);
            if (compareResult === 0) {
              node.mj_JoinState = EXEC_MJ_JOINTUPLES;
            } else if (compareResult < 0) {
              node.mj_JoinState = EXEC_MJ_NEXTOUTER;
            } else {
              // compareResult > 0 should not happen
              throw elog(21, $c, 904, 'ExecMergeJoin')("mergejoin input data is out of order");
            }
            break;
          case MJEVAL_NONMATCHABLE:
            // It contains a NULL and hence can't match any outer
            // tuple, so we can skip the comparison and assume the
            // new tuple is greater than current outer.
            node.mj_JoinState = EXEC_MJ_NEXTOUTER;
            break;
          case MJEVAL_ENDOFJOIN:
            // No more inner tuples.  However, this might be only
            // effective and not physical end of inner plan, so
            // force mj_InnerTupleSlot to null to make sure we
            // don't fetch more inner tuples.  (We need this hack
            // because we are not transiting to a state where the
            // inner plan is assumed to be exhausted.)
            node.mj_InnerTupleSlot = null;
            node.mj_JoinState = EXEC_MJ_NEXTOUTER;
            break;
        }
        break;
      // EXEC_MJ_NEXTOUTER means
      //
      //       outer inner
      // outer tuple -  5    5  - marked tuple
      //         5    5
      //         6    6  - inner tuple
      //         7    7
      //
      // we know we just bumped into the
      // first inner tuple > current outer tuple (or possibly
      // the end of the inner stream)
      // so get a new outer tuple and then
      // proceed to test it against the marked tuple
      // (EXEC_MJ_TESTOUTER)
      //
      // Before advancing, we check to see if we must emit an
      // outer-join fill tuple for this outer tuple.
      case EXEC_MJ_NEXTOUTER:
        if (doFillOuter && !node.mj_MatchedOuter) {
          // Generate a fake join tuple with nulls for the inner
          // tuple, and return it if it passes the non-join quals.
          let result: TupleTableSlot = null;
          node.mj_MatchedOuter = true; // do it only once
          result = MJFillOuter(node);
          if (result) {
            return result;
          }
        }
        // now we get the next outer tuple, if any
        outerTupleSlot = ExecProcNode(outerPlan);
        node.mj_OuterTupleSlot = outerTupleSlot;
        node.mj_MatchedOuter = false;
        // Compute join values and check for unmatchability
        switch (MJEvalOuterValues(node)) {
          case MJEVAL_MATCHABLE:
            // Go test the new tuple against the marked tuple
            node.mj_JoinState = EXEC_MJ_TESTOUTER;
            break;
          case MJEVAL_NONMATCHABLE:
            // Can't match, so fetch next outer tuple
            node.mj_JoinState = EXEC_MJ_NEXTOUTER;
            break;
          case MJEVAL_ENDOFJOIN:
            // No more outer tuples
            innerTupleSlot = node.mj_InnerTupleSlot;
            if (doFillInner && !(innerTupleSlot === null || (innerTupleSlot.tts_flags & 2) !== 0)) {
              // Need to emit right-join tuples for remaining
              // inner tuples.
              node.mj_JoinState = EXEC_MJ_ENDOUTER;
              break;
            }
            // Otherwise we're done.
            return null;
        }
        break;
      // EXEC_MJ_TESTOUTER If the new outer tuple and the marked
      // tuple satisfy the merge clause then we know we have
      // duplicates in the outer scan so we have to restore the
      // inner scan to the marked tuple and proceed to join the
      // new outer tuple with the inner tuples.
      //
      // This is the case when
      //             outer inner
      //             4    5  - marked tuple
      //      outer tuple -  5    5
      //    new outer tuple -  5    5
      //             6    8  - inner tuple
      //             7   12
      //
      //       new outer tuple == marked tuple
      //
      // If the outer tuple fails the test, then we are done
      // with the marked tuples, and we have to look for a
      // match to the current inner tuple.  So we will
      // proceed to skip outer tuples until outer >= inner
      // (EXEC_MJ_SKIP_TEST).
      //
      //   This is the case when
      //
      //             outer inner
      //             5    5  - marked tuple
      //      outer tuple -  5    5
      //    new outer tuple -  6    8  - inner tuple
      //             7   12
      //
      //       new outer tuple > marked tuple
      case EXEC_MJ_TESTOUTER:
        // Here we must compare the outer tuple with the marked inner
        // tuple.  (We can ignore the result of MJEvalInnerValues,
        // since the marked inner tuple is certainly matchable.)
        innerTupleSlot = node.mj_MarkedTupleSlot;
        MJEvalInnerValues(node, innerTupleSlot);
        compareResult = MJCompare(node);
        if (compareResult === 0) {
          // the merge clause matched so now we restore the inner
          // scan position to the first mark, and go join that tuple
          // (and any following ones) to the new outer.
          //
          // If we were able to determine mark and restore are not
          // needed, then we don't have to back up; the current
          // inner is already the first possible match.
          //
          // NOTE: we do not need to worry about the MatchedInner
          // state for the rescanned inner tuples.  We know all of
          // them will match this new outer tuple and therefore
          // won't be emitted as fill tuples.  This works *only*
          // because we require the extra joinquals to be constant
          // when doing a right, right-anti or full join ---
          // otherwise some of the rescanned tuples might fail the
          // extra joinquals.  This obviously won't happen for a
          // constant-true extra joinqual, while the constant-false
          // case is handled by forcing the merge clause to never
          // match, so we never get here.
          if (!node.mj_SkipMarkRestore) {
            ExecRestrPos(innerPlan);
            // ExecRestrPos probably should give us back a new
            // Slot, but since it doesn't, use the marked slot.
            // (The previously returned mj_InnerTupleSlot cannot
            // be assumed to hold the required tuple.)
            node.mj_InnerTupleSlot = innerTupleSlot;
            // we need not do MJEvalInnerValues again
          }
          node.mj_JoinState = EXEC_MJ_JOINTUPLES;
        } else if (compareResult > 0) {
          // if the new outer tuple didn't match the marked inner
          // tuple then we have a case like:
          //
          //      outer inner
          //        4   4  - marked tuple
          // new outer - 5   4
          //        6   5  - inner tuple
          //        7
          //
          // which means that all subsequent outer tuples will be
          // larger than our marked inner tuples.  So we need not
          // revisit any of the marked tuples but can proceed to
          // look for a match to the current inner.  If there's
          // no more inners, no more matches are possible.
          innerTupleSlot = node.mj_InnerTupleSlot;
          // reload comparison data for current inner
          switch (MJEvalInnerValues(node, innerTupleSlot)) {
            case MJEVAL_MATCHABLE:
              // proceed to compare it to the current outer
              node.mj_JoinState = EXEC_MJ_SKIP_TEST;
              break;
            case MJEVAL_NONMATCHABLE:
              // current inner can't possibly match any outer;
              // better to advance the inner scan than the
              // outer.
              node.mj_JoinState = EXEC_MJ_SKIPINNER_ADVANCE;
              break;
            case MJEVAL_ENDOFJOIN:
              // No more inner tuples
              if (doFillOuter) {
                // Need to emit left-join tuples for remaining
                // outer tuples.
                node.mj_JoinState = EXEC_MJ_ENDINNER;
                break;
              }
              // Otherwise we're done.
              return null;
          }
        } else {
          // compareResult < 0 should not happen
          throw elog(21, $c, 1147, 'ExecMergeJoin')("mergejoin input data is out of order");
        }
        break;
      // EXEC_MJ_SKIP_TEST means compare tuples and if they do not
      // match, skip whichever is lesser.
      //
      // For example:
      //
      //       outer inner
      //         5    5
      //         5    5
      // outer tuple -  6    8  - inner tuple
      //         7    12
      //         8    14
      //
      // we have to advance the outer scan
      // until we find the outer 8.
      //
      // On the other hand:
      //
      //       outer inner
      //         5    5
      //         5    5
      // outer tuple - 12    8  - inner tuple
      //        14    10
      //        17    12
      //
      // we have to advance the inner scan
      // until we find the inner 12.
      case EXEC_MJ_SKIP_TEST:
        // before we advance, make sure the current tuples do not
        // satisfy the mergeclauses.  If they do, then we update the
        // marked tuple position and go join them.
        compareResult = MJCompare(node);
        if (compareResult === 0) {
          if (!node.mj_SkipMarkRestore) {
            ExecMarkPos(innerPlan);
          }
          ExecCopySlot(node.mj_MarkedTupleSlot, node.mj_InnerTupleSlot);
          node.mj_JoinState = EXEC_MJ_JOINTUPLES;
        } else if (compareResult < 0) {
          node.mj_JoinState = EXEC_MJ_SKIPOUTER_ADVANCE;
        } else {
          // compareResult > 0
          node.mj_JoinState = EXEC_MJ_SKIPINNER_ADVANCE;
        }
        break;
      // EXEC_MJ_SKIPOUTER_ADVANCE: advance over an outer tuple that
      // is known not to join to any inner tuple.
      //
      // Before advancing, we check to see if we must emit an
      // outer-join fill tuple for this outer tuple.
      case EXEC_MJ_SKIPOUTER_ADVANCE:
        if (doFillOuter && !node.mj_MatchedOuter) {
          // Generate a fake join tuple with nulls for the inner
          // tuple, and return it if it passes the non-join quals.
          let result: TupleTableSlot = null;
          node.mj_MatchedOuter = true; // do it only once
          result = MJFillOuter(node);
          if (result) {
            return result;
          }
        }
        // now we get the next outer tuple, if any
        outerTupleSlot = ExecProcNode(outerPlan);
        node.mj_OuterTupleSlot = outerTupleSlot;
        node.mj_MatchedOuter = false;
        // Compute join values and check for unmatchability
        switch (MJEvalOuterValues(node)) {
          case MJEVAL_MATCHABLE:
            // Go test the new tuple against the current inner
            node.mj_JoinState = EXEC_MJ_SKIP_TEST;
            break;
          case MJEVAL_NONMATCHABLE:
            // Can't match, so fetch next outer tuple
            node.mj_JoinState = EXEC_MJ_SKIPOUTER_ADVANCE;
            break;
          case MJEVAL_ENDOFJOIN:
            // No more outer tuples
            innerTupleSlot = node.mj_InnerTupleSlot;
            if (doFillInner && !(innerTupleSlot === null || (innerTupleSlot.tts_flags & 2) !== 0)) {
              // Need to emit right-join tuples for remaining
              // inner tuples.
              node.mj_JoinState = EXEC_MJ_ENDOUTER;
              break;
            }
            // Otherwise we're done.
            return null;
        }
        break;
      // EXEC_MJ_SKIPINNER_ADVANCE: advance over an inner tuple that
      // is known not to join to any outer tuple.
      //
      // Before advancing, we check to see if we must emit an
      // outer-join fill tuple for this inner tuple.
      case EXEC_MJ_SKIPINNER_ADVANCE:
        if (doFillInner && !node.mj_MatchedInner) {
          // Generate a fake join tuple with nulls for the outer
          // tuple, and return it if it passes the non-join quals.
          let result: TupleTableSlot = null;
          node.mj_MatchedInner = true; // do it only once
          result = MJFillInner(node);
          if (result) {
            return result;
          }
        }
        // Mark before advancing, if wanted
        if (node.mj_ExtraMarks) {
          ExecMarkPos(innerPlan);
        }
        // now we get the next inner tuple, if any
        innerTupleSlot = ExecProcNode(innerPlan);
        node.mj_InnerTupleSlot = innerTupleSlot;
        node.mj_MatchedInner = false;
        // Compute join values and check for unmatchability
        switch (MJEvalInnerValues(node, innerTupleSlot)) {
          case MJEVAL_MATCHABLE:
            // proceed to compare it to the current outer
            node.mj_JoinState = EXEC_MJ_SKIP_TEST;
            break;
          case MJEVAL_NONMATCHABLE:
            // current inner can't possibly match any outer;
            // better to advance the inner scan than the outer.
            node.mj_JoinState = EXEC_MJ_SKIPINNER_ADVANCE;
            break;
          case MJEVAL_ENDOFJOIN:
            // No more inner tuples
            outerTupleSlot = node.mj_OuterTupleSlot;
            if (doFillOuter && !(outerTupleSlot === null || (outerTupleSlot.tts_flags & 2) !== 0)) {
              // Need to emit left-join tuples for remaining
              // outer tuples.
              node.mj_JoinState = EXEC_MJ_ENDINNER;
              break;
            }
            // Otherwise we're done.
            return null;
        }
        break;
      // EXEC_MJ_ENDOUTER means we have run out of outer tuples, but
      // are doing a right/right-anti/full join and therefore must
      // null-fill any remaining unmatched inner tuples.
      case EXEC_MJ_ENDOUTER:
        if (!node.mj_MatchedInner) {
          // Generate a fake join tuple with nulls for the outer
          // tuple, and return it if it passes the non-join quals.
          let result: TupleTableSlot = null;
          node.mj_MatchedInner = true; // do it only once
          result = MJFillInner(node);
          if (result) {
            return result;
          }
        }
        // Mark before advancing, if wanted
        if (node.mj_ExtraMarks) {
          ExecMarkPos(innerPlan);
        }
        // now we get the next inner tuple, if any
        innerTupleSlot = ExecProcNode(innerPlan);
        node.mj_InnerTupleSlot = innerTupleSlot;
        node.mj_MatchedInner = false;
        if (innerTupleSlot === null || (innerTupleSlot.tts_flags & 2) !== 0) {
          return null;
        }
        // Else remain in ENDOUTER state and process next tuple.
        break;
      // EXEC_MJ_ENDINNER means we have run out of inner tuples, but
      // are doing a left/full join and therefore must null- fill
      // any remaining unmatched outer tuples.
      case EXEC_MJ_ENDINNER:
        if (!node.mj_MatchedOuter) {
          // Generate a fake join tuple with nulls for the inner
          // tuple, and return it if it passes the non-join quals.
          let result: TupleTableSlot = null;
          node.mj_MatchedOuter = true; // do it only once
          result = MJFillOuter(node);
          if (result) {
            return result;
          }
        }
        // now we get the next outer tuple, if any
        outerTupleSlot = ExecProcNode(outerPlan);
        node.mj_OuterTupleSlot = outerTupleSlot;
        node.mj_MatchedOuter = false;
        if (outerTupleSlot === null || (outerTupleSlot.tts_flags & 2) !== 0) {
          return null;
        }
        // Else remain in ENDINNER state and process next tuple.
        break;
      // broken state value?
      default:
        throw elog(21, $c, 1430, 'ExecMergeJoin')("unrecognized mergejoin state: %d", node.mj_JoinState);
    }
  }
}

/** ExecInitMergeJoin */
export function ExecInitMergeJoin(node: MergeJoin, estate: EState, eflags: number): MergeJoinState {
  let mergestate: MergeJoinState = null;
  let outerDesc: TupleDescData = null;
  let innerDesc: TupleDescData = null;
  let innerOps: TupleTableSlotOps = null;
  // check for unsupported flags
  // create state structure
  mergestate = makeNode(MergeJoinState, T_MergeJoinState);
  mergestate.plan = node;
  mergestate.state = estate;
  mergestate.ExecProcNode = ExecMergeJoin;
  mergestate.jointype = node.jointype;
  mergestate.mj_ConstFalseJoin = false;
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, mergestate);
  // we need two additional econtexts in which we can compute the join
  // expressions from the left and right input tuples.  The node's regular
  // econtext won't do because it gets reset too often.
  mergestate.mj_OuterEContext = CreateExprContext(estate);
  mergestate.mj_InnerEContext = CreateExprContext(estate);
  // initialize child nodes
  //
  // inner child must support MARK/RESTORE, unless we have detected that we
  // don't need that.  Note that skip_mark_restore must never be set if
  // there are non-mergeclause joinquals, since the logic wouldn't work.
  mergestate.mj_SkipMarkRestore = node.skip_mark_restore;
  mergestate.lefttree = ExecInitNode(node.lefttree, estate, eflags);
  outerDesc = ExecGetResultType(mergestate.lefttree);
  mergestate.righttree = ExecInitNode(node.righttree, estate, mergestate.mj_SkipMarkRestore ? eflags : eflags | EXEC_FLAG_MARK);
  innerDesc = ExecGetResultType(mergestate.righttree);
  // For certain types of inner child nodes, it is advantageous to issue
  // MARK every time we advance past an inner tuple we will never return to.
  // For other types, MARK on a tuple we cannot return to is a waste of
  // cycles.  Detect which case applies and set mj_ExtraMarks if we want to
  // issue "unnecessary" MARK calls.
  //
  // Currently, only Material wants the extra MARKs, and it will be helpful
  // only if eflags doesn't specify REWIND.
  //
  // Note that for IndexScan and IndexOnlyScan, it is *necessary* that we
  // not set mj_ExtraMarks; otherwise we might attempt to set a mark before
  // the first inner tuple, which they do not support.
  if ((node.righttree as any as Node).type === T_Material && (eflags & EXEC_FLAG_REWIND) === 0 && !mergestate.mj_SkipMarkRestore) {
    mergestate.mj_ExtraMarks = true;
  } else {
    mergestate.mj_ExtraMarks = false;
  }
  // Initialize result slot, type and projection.
  ExecInitResultTupleSlotTL(mergestate, TTSOpsVirtual);
  ExecAssignProjectionInfo(mergestate, null);
  // tuple table initialization
  innerOps = ExecGetResultSlotOps(mergestate.righttree, null);
  mergestate.mj_MarkedTupleSlot = ExecInitExtraTupleSlot(estate, innerDesc, innerOps);
  // initialize child expressions
  mergestate.qual = ExecInitQual(node.qual, mergestate);
  mergestate.joinqual = ExecInitQual(node.joinqual, mergestate);
  // mergeclauses are handled below
  // detect whether we need only consider the first matching inner tuple
  mergestate.single_match = node.inner_unique || node.jointype === JOIN_SEMI;
  // set up null tuples for outer joins, if needed
  switch (node.jointype) {
    case JOIN_INNER:
    case JOIN_SEMI:
      mergestate.mj_FillOuter = false;
      mergestate.mj_FillInner = false;
      break;
    case JOIN_LEFT:
    case JOIN_ANTI:
      mergestate.mj_FillOuter = true;
      mergestate.mj_FillInner = false;
      mergestate.mj_NullInnerTupleSlot = ExecInitNullTupleSlot(estate, innerDesc, TTSOpsVirtual);
      break;
    case JOIN_RIGHT:
    case JOIN_RIGHT_ANTI:
      mergestate.mj_FillOuter = false;
      mergestate.mj_FillInner = true;
      mergestate.mj_NullOuterTupleSlot = ExecInitNullTupleSlot(estate, outerDesc, TTSOpsVirtual);
      // Can't handle right, right-anti or full join with non-constant
      // extra joinclauses.  This should have been caught by planner.
      if (!check_constant_qual(node.joinqual, mergestate.mj_ConstFalseJoin$)) {
        throw ereport(21, $c, 1574, 'ExecInitMergeJoin')(errcode(1088), errmsg("RIGHT JOIN is only supported with merge-joinable join conditions"));
      }
      break;
    case JOIN_FULL:
      mergestate.mj_FillOuter = true;
      mergestate.mj_FillInner = true;
      mergestate.mj_NullOuterTupleSlot = ExecInitNullTupleSlot(estate, outerDesc, TTSOpsVirtual);
      mergestate.mj_NullInnerTupleSlot = ExecInitNullTupleSlot(estate, innerDesc, TTSOpsVirtual);
      // Can't handle right, right-anti or full join with non-constant
      // extra joinclauses.  This should have been caught by planner.
      if (!check_constant_qual(node.joinqual, mergestate.mj_ConstFalseJoin$)) {
        throw ereport(21, $c, 1592, 'ExecInitMergeJoin')(errcode(1088), errmsg("FULL JOIN is only supported with merge-joinable join conditions"));
      }
      break;
    default:
      throw elog(21, $c, 1597, 'ExecInitMergeJoin')("unrecognized join type: %d", node.jointype | 0);
  }
  // preprocess the merge clauses
  mergestate.mj_NumClauses = list_length(node.mergeclauses);
  mergestate.mj_Clauses = MJExamineQuals(node.mergeclauses, node.mergeFamilies, node.mergeCollations, node.mergeReversals, node.mergeNullsFirst, mergestate);
  // initialize join state
  mergestate.mj_JoinState = EXEC_MJ_INITIALIZE_OUTER;
  mergestate.mj_MatchedOuter = false;
  mergestate.mj_MatchedInner = false;
  mergestate.mj_OuterTupleSlot = null;
  mergestate.mj_InnerTupleSlot = null;
  // initialization successful
  return mergestate;
}

/**
 *   ExecEndMergeJoin
 *
 * old comments
 *   frees storage allocated through C routines.
 */
export function ExecEndMergeJoin(node: MergeJoinState): void {
  // shut down the subplans
  ExecEndNode(node.righttree);
  ExecEndNode(node.lefttree);
}

export function ExecReScanMergeJoin(node: MergeJoinState): void {
  const outerPlan: PlanState = node.lefttree;
  const innerPlan: PlanState = node.righttree;
  ExecClearTuple(node.mj_MarkedTupleSlot);
  node.mj_JoinState = EXEC_MJ_INITIALIZE_OUTER;
  node.mj_MatchedOuter = false;
  node.mj_MatchedInner = false;
  node.mj_OuterTupleSlot = null;
  node.mj_InnerTupleSlot = null;
  // if chgParam of subnodes is not null then plans will be re-scanned by
  // first ExecProcNode.
  if (outerPlan.chgParam === null) {
    ExecReScan(outerPlan);
  }
  if (innerPlan.chgParam === null) {
    ExecReScan(innerPlan);
  }
}

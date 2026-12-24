// execExpr.c
//   Expression evaluation infrastructure.
//
// During executor startup, we compile each expression tree (which has
// previously been processed by the parser and planner) into an ExprState,
// using ExecInitExpr() et al.  This converts the tree into a flat array
// of ExprEvalSteps, which may be thought of as instructions in a program.
// At runtime, we'll execute steps, starting with the first, until we reach
// an EEOP_DONE_{RETURN|NO_RETURN} opcode.
//
// This file contains the "compilation" logic.  It is independent of the
// specific execution technology we use (switch statement, computed goto,
// JIT compilation, etc).
//
// See src/backend/executor/README for some background, specifically the
// "Expression Trees and ExprState nodes", "Expression Initialization",
// and "Expression Evaluation" sections.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/execExpr.c
import { aclcheck_error, object_aclcheck } from '../catalog/aclchk.ts';
import { RunFunctionExecuteHook, object_access_hook } from '../catalog/objectaccess.ts';
import { ExecReadyInterpretedExpr } from './execExprInterp.ts';
import { ExecInitJunkFilter } from './execJunk.ts';
import { BlessTupleDesc, ExecInitExtraTupleSlot, ExecTypeFromExprList, ExecTypeSetColNames, TTSOpsVirtual } from './execTuples.ts';
import { ExecGetResultSlotOps, ExecGetResultType, executor_errposition } from './execUtils.ts';
import { ExecInitSubPlan } from './nodeSubplan.ts';
import { bms_add_member, bms_is_member } from '../nodes/bitmapset.ts';
import { lappend, lappend_int } from '../nodes/list.ts';
import { makeNullConst, make_ands_explicit } from '../nodes/makefuncs.ts';
import { exprLocation, exprType, exprTypmod, expression_tree_walker_impl } from '../nodes/nodeFuncs.ts';
import { expression_planner } from '../optimizer/plan/planner.ts';
import { pgstat_track_functions } from '../utils/activity/pgstat_function.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { json_categorize_type } from '../utils/adt/jsonfuncs.ts';
import { getBaseType, getSubscriptingRoutines, getTypeInputInfo, getTypeOutputInfo, get_element_type, get_func_name, get_op_opfamily_properties, get_opfamily_proc, get_typlen, get_typlenbyvalalign, get_typtype } from '../utils/cache/lsyscache.ts';
import { DomainHasConstraints, InitDomainConstraintRef, lookup_rowtype_tupdesc_copy, lookup_type_cache } from '../utils/cache/typcache.ts';
import { errcode, errdetail, errmsg, errmsg_plural } from '../utils/error/elog.ts';
import { fmgr_info } from '../utils/fmgr/fmgr.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { CurrentMemoryContext } from '../utils/mmgr/mcxt.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { BTORDER_PROC } from '../../include/access/nbtree.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../include/access/tupdesc.inline.ts';
import { ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { INT4OID, RECORDOID, TYPTYPE_DOMAIN } from '../../include/catalog/pg_type_d.ts';
import { EEOP_AGGREF, EEOP_AGG_DESERIALIZE, EEOP_AGG_ORDERED_TRANS_DATUM, EEOP_AGG_ORDERED_TRANS_TUPLE, EEOP_AGG_PLAIN_PERGROUP_NULLCHECK, EEOP_AGG_PLAIN_TRANS_BYREF, EEOP_AGG_PLAIN_TRANS_BYVAL, EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYREF, EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYVAL, EEOP_AGG_PLAIN_TRANS_STRICT_BYREF, EEOP_AGG_PLAIN_TRANS_STRICT_BYVAL, EEOP_AGG_PRESORTED_DISTINCT_MULTI, EEOP_AGG_PRESORTED_DISTINCT_SINGLE, EEOP_AGG_STRICT_DESERIALIZE, EEOP_AGG_STRICT_INPUT_CHECK_ARGS, EEOP_AGG_STRICT_INPUT_CHECK_ARGS_1, EEOP_AGG_STRICT_INPUT_CHECK_NULLS, EEOP_ARRAYCOERCE, EEOP_ARRAYEXPR, EEOP_ASSIGN_INNER_VAR, EEOP_ASSIGN_NEW_VAR, EEOP_ASSIGN_OLD_VAR, EEOP_ASSIGN_OUTER_VAR, EEOP_ASSIGN_SCAN_VAR, EEOP_ASSIGN_TMP, EEOP_ASSIGN_TMP_MAKE_RO, EEOP_BOOLTEST_IS_FALSE, EEOP_BOOLTEST_IS_NOT_FALSE, EEOP_BOOLTEST_IS_NOT_TRUE, EEOP_BOOLTEST_IS_TRUE, EEOP_BOOL_AND_STEP, EEOP_BOOL_AND_STEP_FIRST, EEOP_BOOL_AND_STEP_LAST, EEOP_BOOL_NOT_STEP, EEOP_BOOL_OR_STEP, EEOP_BOOL_OR_STEP_FIRST, EEOP_BOOL_OR_STEP_LAST, EEOP_CASE_TESTVAL, EEOP_CASE_TESTVAL_EXT, EEOP_CONST, EEOP_CONVERT_ROWTYPE, EEOP_CURRENTOFEXPR, EEOP_DISTINCT, EEOP_DOMAIN_CHECK, EEOP_DOMAIN_NOTNULL, EEOP_DOMAIN_TESTVAL, EEOP_DOMAIN_TESTVAL_EXT, EEOP_DONE_NO_RETURN, EEOP_DONE_RETURN, EEOP_FIELDSELECT, EEOP_FIELDSTORE_DEFORM, EEOP_FIELDSTORE_FORM, EEOP_FUNCEXPR, EEOP_FUNCEXPR_FUSAGE, EEOP_FUNCEXPR_STRICT, EEOP_FUNCEXPR_STRICT_1, EEOP_FUNCEXPR_STRICT_2, EEOP_FUNCEXPR_STRICT_FUSAGE, EEOP_GROUPING_FUNC, EEOP_HASHDATUM_FIRST, EEOP_HASHDATUM_FIRST_STRICT, EEOP_HASHDATUM_NEXT32, EEOP_HASHDATUM_NEXT32_STRICT, EEOP_HASHDATUM_SET_INITVAL, EEOP_HASHED_SCALARARRAYOP, EEOP_INNER_FETCHSOME, EEOP_INNER_SYSVAR, EEOP_INNER_VAR, EEOP_IOCOERCE, EEOP_IOCOERCE_SAFE, EEOP_IS_JSON, EEOP_JSONEXPR_COERCION, EEOP_JSONEXPR_COERCION_FINISH, EEOP_JSONEXPR_PATH, EEOP_JSON_CONSTRUCTOR, EEOP_JUMP, EEOP_JUMP_IF_NOT_NULL, EEOP_JUMP_IF_NOT_TRUE, EEOP_JUMP_IF_NULL, EEOP_MAKE_READONLY, EEOP_MERGE_SUPPORT_FUNC, EEOP_MINMAX, EEOP_NEW_FETCHSOME, EEOP_NEW_SYSVAR, EEOP_NEW_VAR, EEOP_NEXTVALUEEXPR, EEOP_NOT_DISTINCT, EEOP_NULLIF, EEOP_NULLTEST_ISNOTNULL, EEOP_NULLTEST_ISNULL, EEOP_NULLTEST_ROWISNOTNULL, EEOP_NULLTEST_ROWISNULL, EEOP_OLD_FETCHSOME, EEOP_OLD_SYSVAR, EEOP_OLD_VAR, EEOP_OUTER_FETCHSOME, EEOP_OUTER_SYSVAR, EEOP_OUTER_VAR, EEOP_PARAM_EXEC, EEOP_PARAM_EXTERN, EEOP_PARAM_SET, EEOP_QUAL, EEOP_RETURNINGEXPR, EEOP_ROW, EEOP_ROWCOMPARE_FINAL, EEOP_ROWCOMPARE_STEP, EEOP_SBSREF_ASSIGN, EEOP_SBSREF_FETCH, EEOP_SBSREF_OLD, EEOP_SBSREF_SUBSCRIPTS, EEOP_SCALARARRAYOP, EEOP_SCAN_FETCHSOME, EEOP_SCAN_SYSVAR, EEOP_SCAN_VAR, EEOP_SQLVALUEFUNCTION, EEOP_SUBPLAN, EEOP_WHOLEROW, EEOP_WINDOW_FUNC, EEOP_XMLEXPR, ExprEvalRowtypeCache, ExprEvalStep, JsonConstructorExprState, JsonConstructorExprState_, SubscriptExecSteps, SubscriptingRefState } from '../../include/executor/execExpr.ts';
import { ExecEvalExprSwitchContext } from '../../include/executor/executor.inline.ts';
import { AggStatePerTransData } from '../../include/executor/nodeAgg.ts';
import { FmgrInfo, FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import { DOM_CONSTRAINT_CHECK, DOM_CONSTRAINT_NOTNULL, EEO_FLAG_HAS_NEW, EEO_FLAG_HAS_OLD, EEO_FLAG_IS_QUAL, EEO_FLAG_NEW_IS_NULL, EEO_FLAG_OLD_IS_NULL, ExprState, JsonExprState, ProjectionInfo, WindowFuncExprState } from '../../include/nodes/execnodes.ts';
import { AGG_HASHED, CMD_MERGE, T_Agg, T_AggState, T_Aggref, T_ArrayCoerceExpr, T_ArrayExpr, T_BoolExpr, T_BooleanTest, T_CaseExpr, T_CaseTestExpr, T_CoalesceExpr, T_CoerceToDomain, T_CoerceToDomainValue, T_CoerceViaIO, T_Const, T_ConvertRowtypeExpr, T_CteScanState, T_CurrentOfExpr, T_DistinctExpr, T_ErrorSaveContext, T_ExprState, T_FieldSelect, T_FieldStore, T_FuncExpr, T_GroupingFunc, T_JsonConstructorExpr, T_JsonExpr, T_JsonIsPredicate, T_JsonValueExpr, T_MergeSupportFunc, T_MinMaxExpr, T_ModifyTableState, T_NextValueExpr, T_NullIfExpr, T_NullTest, T_OpExpr, T_Param, T_ProjectionInfo, T_RelabelType, T_ReturningExpr, T_RowCompareExpr, T_RowExpr, T_SQLValueFunction, T_ScalarArrayOpExpr, T_SubPlan, T_SubqueryScanState, T_SubscriptingRef, T_Var, T_WindowAggState, T_WindowFunc, T_WindowFuncExprState, T_XmlExpr } from '../../include/nodes/nodes.ts';
import { ACL_EXECUTE, OBJECT_FUNCTION } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { AND_EXPR, INNER_VAR, IS_FALSE, IS_NOT_FALSE, IS_NOT_NULL, IS_NOT_TRUE, IS_NOT_UNKNOWN, IS_NULL, IS_TRUE, IS_UNKNOWN, JSCTOR_JSON_PARSE, JSCTOR_JSON_SCALAR, JSCTOR_JSON_SERIALIZE, JSON_BEHAVIOR_ERROR, JSON_EXISTS_OP, JSON_TABLE_OP, JS_FORMAT_JSONB, MULTIEXPR_SUBLINK, NOT_EXPR, OR_EXPR, OUTER_VAR, PARAM_EXEC, PARAM_EXTERN, VAR_RETURNING_DEFAULT, VAR_RETURNING_NEW, VAR_RETURNING_OLD } from '../../include/nodes/primnodes.ts';
import { FUNC_MAX_ARGS } from '../../include/pg_config_manual.ts';
import { NullableDatum } from '../../include/postgres.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ACLCHECK_OK } from '../../include/utils/acl.ts';
import { ArrayMapState } from '../../include/utils/array.ts';
import { JsonPathVariable } from '../../include/utils/jsonpath.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { DomainConstraintRef, TYPECACHE_CMP_PROC } from '../../include/utils/typcache.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocObjs, allocOf, arrAt, elemAt, fieldRef, fillAs, firstOf, intPtr, makeNode, memOf, newArray, numbers, offOf, ptrTo, rawOf, reallocOf, sizeof, subArr, toInt16 } from '../../runtime/c.ts';
import { DatumGetBool, Int32GetDatum, ObjectIdGetDatum, UInt32GetDatum, callInfo } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { check_stack_depth, jit_compile_expr } from '../../runtime/sys.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { CompactAttribute, TupleDescData } from '../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { ExprEvalOp } from '../../include/executor/execExpr.ts';
import type { AggStatePerPhaseData } from '../../include/executor/nodeAgg.ts';
import type { TupleTableSlot, TupleTableSlotOps } from '../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { AggState, CteScanState, DomainConstraintState, EState, ExprContext, ModifyTableState, PlanState, SubPlanState, SubqueryScanState, WindowAggState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { ErrorSaveContext } from '../../include/nodes/miscnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ParamListInfoData } from '../../include/nodes/params.ts';
import type { ForBothState, ForEachState, ForFiveState, List } from '../../include/nodes/pg_list.ts';
import type { Agg } from '../../include/nodes/plannodes.ts';
import type { Aggref, ArrayCoerceExpr, ArrayExpr, BoolExpr, BooleanTest, CaseExpr, CaseWhen, CoalesceExpr, CoerceToDomain, CoerceViaIO, Const, ConvertRowtypeExpr, Expr, FieldSelect, FieldStore, FuncExpr, GroupingFunc, JsonConstructorExpr, JsonExpr, JsonIsPredicate, JsonReturning, JsonValueExpr, MinMaxExpr, NextValueExpr, NullTest, OpExpr, Param, RelabelType, ReturningExpr, RowCompareExpr, RowExpr, SQLValueFunction, ScalarArrayOpExpr, SubPlan, SubscriptingRef, TargetEntry, Var, WindowFunc, XmlExpr } from '../../include/nodes/primnodes.ts';
import type { SubscriptRoutines } from '../../include/nodes/subscripting.ts';
import type { String } from '../../include/nodes/value.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { JsonTypeCategory } from '../../include/utils/jsonfuncs.ts';
import type { TypeCacheEntry } from '../../include/utils/typcache.ts';

export class ExprSetupInfo extends Struct {
  last_inner: AttrNumber = 0;
  last_outer: AttrNumber = 0;
  last_scan: AttrNumber = 0;
  last_old: AttrNumber = 0;
  last_new: AttrNumber = 0;
  multiexpr_subplans: List = null;
  $copy(s: any): void { this.last_inner = s.last_inner; this.last_outer = s.last_outer; this.last_scan = s.last_scan; this.last_old = s.last_old; this.last_new = s.last_new; this.multiexpr_subplans = s.multiexpr_subplans; }
  $clear(): void { this.last_inner = 0; this.last_outer = 0; this.last_scan = 0; this.last_old = 0; this.last_new = 0; this.multiexpr_subplans = null; }
  static at(p: ExprSetupInfo, i: number): ExprSetupInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["last_inner", 0, "i16", 0], ["last_outer", 2, "i16", 0], ["last_scan", 4, "i16", 0], ["last_old", 6, "i16", 0], ["last_new", 8, "i16", 0], ["multiexpr_subplans", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'execExpr.c';

// Highest attribute numbers fetched from inner/outer/scan/old/new tuple
// slots:

// MULTIEXPR SubPlan nodes appearing in the expression:

/**
 * ExecInitExpr: prepare an expression tree for execution
 *
 * This function builds and returns an ExprState implementing the given
 * Expr node tree.  The return ExprState can then be handed to ExecEvalExpr
 * for execution.  Because the Expr tree itself is read-only as far as
 * ExecInitExpr and ExecEvalExpr are concerned, several different executions
 * of the same plan tree can occur concurrently.  (But note that an ExprState
 * does mutate at runtime, so it can't be re-used concurrently.)
 *
 * This must be called in a memory context that will last as long as repeated
 * executions of the expression are needed.  Typically the context will be
 * the same as the per-query context of the associated ExprContext.
 *
 * Any Aggref, WindowFunc, or SubPlan nodes found in the tree are added to
 * the lists of such nodes held by the parent PlanState.
 *
 * Note: there is no ExecEndExpr function; we assume that any resource
 * cleanup needed will be handled by just releasing the memory context
 * in which the state tree is built.  Functions that require additional
 * cleanup work can register a shutdown callback in the ExprContext.
 *
 * 'node' is the root of the expression tree to compile.
 * 'parent' is the PlanState node that owns the expression.
 *
 * 'parent' may be NULL if we are preparing an expression that is not
 * associated with a plan tree.  (If so, it can't have aggs or subplans.)
 * Such cases should usually come through ExecPrepareExpr, not directly here.
 *
 * Also, if 'node' is NULL, we just return NULL.  This is convenient for some
 * callers that may or may not have an expression that needs to be compiled.
 * Note that a NULL ExprState pointer *cannot* be handed to ExecEvalExpr,
 * although ExecQual and ExecCheck will accept one (and treat it as "true").
 */
export function ExecInitExpr(node: Expr, parent: PlanState): ExprState {
  let state_: ExprState = null;
  // Special case: NULL expression produces a NULL ExprState pointer
  if (node === null) {
    return null;
  }
  // Initialize ExprState with empty step list
  state_ = makeNode(ExprState, T_ExprState);
  state_.expr = node;
  state_.parent = parent;
  state_.ext_params = null;
  // Insert setup steps as needed
  ExecCreateExprSetupSteps(state_, node as any as Node);
  // Compile the expression proper
  ExecInitExprRec(node, state_, state_.resvalue$, state_.resnull$);
  const scratch = new ExprEvalStep();
  // Finally, append a DONE step
  scratch.opcode = EEOP_DONE_RETURN;
  ExprEvalPushStep(state_, scratch);
  ExecReadyExpr(state_);
  return state_;
}

/**
 * ExecInitExprWithParams: prepare a standalone expression tree for execution
 *
 * This is the same as ExecInitExpr, except that there is no parent PlanState,
 * and instead we may have a ParamListInfo describing PARAM_EXTERN Params.
 */
export function ExecInitExprWithParams(node: Expr, ext_params: ParamListInfoData): ExprState {
  let state_: ExprState = null;
  // Special case: NULL expression produces a NULL ExprState pointer
  if (node === null) {
    return null;
  }
  // Initialize ExprState with empty step list
  state_ = makeNode(ExprState, T_ExprState);
  state_.expr = node;
  state_.parent = null;
  state_.ext_params = ext_params;
  // Insert setup steps as needed
  ExecCreateExprSetupSteps(state_, node as any as Node);
  // Compile the expression proper
  ExecInitExprRec(node, state_, state_.resvalue$, state_.resnull$);
  const scratch = new ExprEvalStep();
  // Finally, append a DONE step
  scratch.opcode = EEOP_DONE_RETURN;
  ExprEvalPushStep(state_, scratch);
  ExecReadyExpr(state_);
  return state_;
}

/**
 * ExecInitQual: prepare a qual for execution by ExecQual
 *
 * Prepares for the evaluation of a conjunctive boolean expression (qual list
 * with implicit AND semantics) that returns true if none of the
 * subexpressions are false.
 *
 * We must return true if the list is empty.  Since that's a very common case,
 * we optimize it a bit further by translating to a NULL ExprState pointer
 * rather than setting up an ExprState that computes constant TRUE.  (Some
 * especially hot-spot callers of ExecQual detect this and avoid calling
 * ExecQual at all.)
 *
 * If any of the subexpressions yield NULL, then the result of the conjunction
 * is false.  This makes ExecQual primarily useful for evaluating WHERE
 * clauses, since SQL specifies that tuples with null WHERE results do not
 * get selected.
 */
export function ExecInitQual(qual: List, parent: PlanState): ExprState {
  let state_: ExprState = null;
  let adjust_jumps: List = null;
  // short-circuit (here and in ExecQual) for empty restriction list
  if (qual === null) {
    return null;
  }
  state_ = makeNode(ExprState, T_ExprState);
  state_.expr = qual as any as Expr;
  state_.parent = parent;
  state_.ext_params = null;
  // mark expression as to be used with ExecQual()
  state_.flags = EEO_FLAG_IS_QUAL;
  // Insert setup steps as needed
  ExecCreateExprSetupSteps(state_, qual as any as Node);
  const scratch = new ExprEvalStep();
  // ExecQual() needs to return false for an expression returning NULL. That
  // allows us to short-circuit the evaluation the first time a NULL is
  // encountered.  As qual evaluation is a hot-path this warrants using a
  // special opcode for qual evaluation that's simpler than BOOL_AND (which
  // has more complex NULL handling).
  scratch.opcode = EEOP_QUAL;
  // We can use ExprState's resvalue/resnull as target for each qual expr.
  scratch.resvalue = state_.resvalue$;
  scratch.resnull = state_.resnull$;
  {
    let node: Expr = null;
    let node__outerloop: Expr = intPtr(1);
    for (; node__outerloop; node__outerloop = null) {
      for (let node__state = { l: qual, i: 0 } as ForEachState; node__state.l !== null && node__state.i < node__state.l.length && (node = ListCell.at(node__state.l.elements, node__state.i).ptr_value, true); node__state.i++) {
        // first evaluate expression
        ExecInitExprRec(node, state_, state_.resvalue$, state_.resnull$);
        // then emit EEOP_QUAL to detect if it's false (or null)
        scratch.d.qualexpr.jumpdone = -1;
        ExprEvalPushStep(state_, scratch);
        adjust_jumps = lappend_int(adjust_jumps, state_.steps_len - 1);
      }
    }
  }
  // adjust jump targets
  {
    let jump: number = 0;
    let jump__outerloop: number = 1;
    for (; jump__outerloop; jump__outerloop = 0) {
      for (let jump__state = { l: adjust_jumps, i: 0 } as ForEachState; jump__state.l !== null && jump__state.i < jump__state.l.length && (jump = ListCell.at(jump__state.l.elements, jump__state.i).int_value, true); jump__state.i++) {
        const as: ExprEvalStep = ExprEvalStep.at(state_.steps, jump);
        as.d.qualexpr.jumpdone = state_.steps_len;
      }
    }
  }
  // At the end, we don't need to do anything more.  The last qual expr must
  // have yielded TRUE, and since its result is stored in the desired output
  // location, we're done.
  scratch.opcode = EEOP_DONE_RETURN;
  ExprEvalPushStep(state_, scratch);
  ExecReadyExpr(state_);
  return state_;
}

/**
 * ExecInitCheck: prepare a check constraint for execution by ExecCheck
 *
 * This is much like ExecInitQual/ExecQual, except that a null result from
 * the conjunction is treated as TRUE.  This behavior is appropriate for
 * evaluating CHECK constraints, since SQL specifies that NULL constraint
 * conditions are not failures.
 *
 * Note that like ExecInitQual, this expects input in implicit-AND format.
 * Users of ExecCheck that have expressions in normal explicit-AND format
 * can just apply ExecInitExpr to produce suitable input for ExecCheck.
 */
export function ExecInitCheck(qual: List, parent: PlanState): ExprState {
  // short-circuit (here and in ExecCheck) for empty restriction list
  if (qual === null) {
    return null;
  }
  // Just convert the implicit-AND list to an explicit AND (if there's more
  // than one entry), and compile normally.  Unlike ExecQual, we can't
  // short-circuit on NULL results, so the regular AND behavior is needed.
  return ExecInitExpr(make_ands_explicit(qual), parent);
}

/** Call ExecInitExpr() on a list of expressions, return a list of ExprStates. */
export function ExecInitExprList(nodes: List, parent: PlanState): List {
  let result: List = null;
  let lc: ListCell = null;
  for (let lc__state = { l: nodes, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const e: Expr = lc.ptr_value;
    result = lappend(result, ExecInitExpr(e, parent));
  }
  return result;
}

/**
 *   ExecBuildProjectionInfo
 *
 * Build a ProjectionInfo node for evaluating the given tlist in the given
 * econtext, and storing the result into the tuple slot.  (Caller must have
 * ensured that tuple slot has a descriptor matching the tlist!)
 *
 * inputDesc can be NULL, but if it is not, we check to see whether simple
 * Vars in the tlist match the descriptor.  It is important to provide
 * inputDesc for relation-scan plan nodes, as a cross check that the relation
 * hasn't been changed since the plan was made.  At higher levels of a plan,
 * there is no need to recheck.
 *
 * This is implemented by internally building an ExprState that performs the
 * whole projection in one go.
 *
 * Caution: before PG v10, the targetList was a list of ExprStates; now it
 * should be the planner-created targetlist, since we do the compilation here.
 */
export function ExecBuildProjectionInfo(targetList: List, econtext: ExprContext, slot: TupleTableSlot, parent: PlanState, inputDesc: TupleDescData): ProjectionInfo {
  const projInfo: ProjectionInfo = makeNode(ProjectionInfo, T_ProjectionInfo);
  let state_: ExprState = null;
  let lc: ListCell = null;
  projInfo.pi_exprContext = econtext;
  // We embed ExprState into ProjectionInfo instead of doing extra palloc
  projInfo.pi_state.type = T_ExprState;
  state_ = projInfo.pi_state;
  state_.expr = targetList as any as Expr;
  state_.parent = parent;
  state_.ext_params = null;
  state_.resultslot = slot;
  // Insert setup steps as needed
  ExecCreateExprSetupSteps(state_, targetList as any as Node);
  const scratch = new ExprEvalStep();
  // Now compile each tlist column
  for (let lc__state = { l: targetList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tle: TargetEntry = lc.ptr_value;
    let variable: Var = null;
    let attnum: AttrNumber = 0;
    let isSafeVar: boolean = false;
    // If tlist expression is a safe non-system Var, use the fast-path
    // ASSIGN_*_VAR opcodes.  "Safe" means that we don't need to apply
    // CheckVarSlotCompatibility() during plan startup.  If a source slot
    // was provided, we make the equivalent tests here; if a slot was not
    // provided, we assume that no check is needed because we're dealing
    // with a non-relation-scan-level expression.
    if (tle.expr !== null && (tle.expr as any as Node).type === T_Var && (tle.expr as any as Var).varattno > 0) {
      // Non-system Var, but how safe is it?
      variable = tle.expr as any as Var;
      attnum = variable.varattno;
      if (inputDesc === null) {
        isSafeVar = true; // can't check, just assume OK
      } else if (attnum <= inputDesc.natts) {
        const attr: FormData_pg_attribute = TupleDescAttr(inputDesc, attnum - 1);
        // If user attribute is dropped or has a type mismatch, don't
        // use ASSIGN_*_VAR.  Instead let the normal expression
        // machinery handle it (which'll possibly error out).
        if (!attr.attisdropped && variable.vartype === attr.atttypid) {
          isSafeVar = true;
        }
      }
    }
    if (isSafeVar) {
      // Fast-path: just generate an EEOP_ASSIGN_*_VAR step
      switch (variable.varno) {
        case INNER_VAR:
          // get the tuple from the inner node
          scratch.opcode = EEOP_ASSIGN_INNER_VAR;
          break;
        case OUTER_VAR:
          // get the tuple from the outer node
          scratch.opcode = EEOP_ASSIGN_OUTER_VAR;
          break;
        // INDEX_VAR is handled by default case
        default:
          // Get the tuple from the relation being scanned, or the
          // old/new tuple slot, if old/new values were requested.
          switch (variable.varreturningtype) {
            case VAR_RETURNING_DEFAULT:
              scratch.opcode = EEOP_ASSIGN_SCAN_VAR;
              break;
            case VAR_RETURNING_OLD:
              scratch.opcode = EEOP_ASSIGN_OLD_VAR;
              state_.flags |= EEO_FLAG_HAS_OLD;
              break;
            case VAR_RETURNING_NEW:
              scratch.opcode = EEOP_ASSIGN_NEW_VAR;
              state_.flags |= EEO_FLAG_HAS_NEW;
              break;
          }
          break;
      }
      scratch.d.assign_var.attnum = attnum - 1;
      scratch.d.assign_var.resultnum = tle.resno - 1;
      ExprEvalPushStep(state_, scratch);
    } else {
      // Otherwise, compile the column expression normally.
      //
      // We can't tell the expression to evaluate directly into the
      // result slot, as the result slot (and the exprstate for that
      // matter) can change between executions.  We instead evaluate
      // into the ExprState's resvalue/resnull and then move.
      ExecInitExprRec(tle.expr, state_, state_.resvalue$, state_.resnull$);
      // Column might be referenced multiple times in upper nodes, so
      // force value to R/O - but only if it could be an expanded datum.
      if (get_typlen(exprType(tle.expr as any as Node)) === -1) {
        scratch.opcode = EEOP_ASSIGN_TMP_MAKE_RO;
      } else {
        scratch.opcode = EEOP_ASSIGN_TMP;
      }
      scratch.d.assign_tmp.resultnum = tle.resno - 1;
      ExprEvalPushStep(state_, scratch);
    }
  }
  scratch.opcode = EEOP_DONE_NO_RETURN;
  ExprEvalPushStep(state_, scratch);
  ExecReadyExpr(state_);
  return projInfo;
}

/**
 *   ExecBuildUpdateProjection
 *
 * Build a ProjectionInfo node for constructing a new tuple during UPDATE.
 * The projection will be executed in the given econtext and the result will
 * be stored into the given tuple slot.  (Caller must have ensured that tuple
 * slot has a descriptor matching the target rel!)
 *
 * When evalTargetList is false, targetList contains the UPDATE ... SET
 * expressions that have already been computed by a subplan node; the values
 * from this tlist are assumed to be available in the "outer" tuple slot.
 * When evalTargetList is true, targetList contains the UPDATE ... SET
 * expressions that must be computed (which could contain references to
 * the outer, inner, or scan tuple slots).
 *
 * In either case, targetColnos contains a list of the target column numbers
 * corresponding to the non-resjunk entries of targetList.  The tlist values
 * are assigned into these columns of the result tuple slot.  Target columns
 * not listed in targetColnos are filled from the UPDATE's old tuple, which
 * is assumed to be available in the "scan" tuple slot.
 *
 * targetList can also contain resjunk columns.  These must be evaluated
 * if evalTargetList is true, but their values are discarded.
 *
 * relDesc must describe the relation we intend to update.
 *
 * This is basically a specialized variant of ExecBuildProjectionInfo.
 * However, it also performs sanity checks equivalent to ExecCheckPlanOutput.
 * Since we never make a normal tlist equivalent to the whole
 * tuple-to-be-assigned, there is no convenient way to apply
 * ExecCheckPlanOutput, so we must do our safety checks here.
 */
export function ExecBuildUpdateProjection(targetList: List, evalTargetList: boolean, targetColnos: List, relDesc: TupleDescData, econtext: ExprContext, slot: TupleTableSlot, parent: PlanState): ProjectionInfo {
  const projInfo: ProjectionInfo = makeNode(ProjectionInfo, T_ProjectionInfo);
  let state_: ExprState = null;
  let nAssignableCols: number = 0;
  let sawJunk: boolean = false;
  let assignedCols: Bitmapset = null;
  let outerattnum: number = 0;
  let lc: ListCell = null;
  let lc2: ListCell = null;
  projInfo.pi_exprContext = econtext;
  // We embed ExprState into ProjectionInfo instead of doing extra palloc
  projInfo.pi_state.type = T_ExprState;
  state_ = projInfo.pi_state;
  if (evalTargetList) {
    state_.expr = targetList as any as Expr;
  } else {
    state_.expr = null; // not used
  }
  state_.parent = parent;
  state_.ext_params = null;
  state_.resultslot = slot;
  // Examine the targetList to see how many non-junk columns there are, and
  // to verify that the non-junk columns come before the junk ones.
  nAssignableCols = 0;
  sawJunk = false;
  for (let lc__state = { l: targetList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tle: TargetEntry = lc.ptr_value;
    if (tle.resjunk) {
      sawJunk = true;
    } else {
      if (sawJunk) {
        throw elog(21, $c, 594, 'ExecBuildUpdateProjection')("subplan target list is out of order");
      }
      nAssignableCols++;
    }
  }
  // We should have one targetColnos entry per non-junk column
  if (nAssignableCols !== list_length(targetColnos)) {
    throw elog(21, $c, 601, 'ExecBuildUpdateProjection')("targetColnos does not match subplan target list");
  }
  // Build a bitmapset of the columns in targetColnos.  (We could just use
  // list_member_int() tests, but that risks O(N^2) behavior with many
  // columns.)
  assignedCols = null;
  for (let lc__state = { l: targetColnos, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const targetattnum: AttrNumber = toInt16(lc.int_value);
    assignedCols = bms_add_member(assignedCols, targetattnum);
  }
  const deform = new ExprSetupInfo();
  // We need to insert EEOP_*_FETCHSOME steps to ensure the input tuples are
  // sufficiently deconstructed.  The scan tuple must be deconstructed at
  // least as far as the last old column we need.
  for (let attnum: number = relDesc.natts; attnum > 0; attnum--) {
    const attr: CompactAttribute = TupleDescCompactAttr(relDesc, attnum - 1);
    if (attr.attisdropped) {
      continue;
    }
    if (bms_is_member(attnum, assignedCols)) {
      continue;
    }
    deform.last_scan = toInt16(attnum);
    break;
  }
  // If we're actually evaluating the tlist, incorporate its input
  // requirements too; otherwise, we'll just need to fetch the appropriate
  // number of columns of the "outer" tuple.
  if (evalTargetList) {
    expr_setup_walker(targetList as any as Node, deform);
  } else {
    deform.last_outer = toInt16(nAssignableCols);
  }
  ExecPushExprSetupSteps(state_, deform);
  // Now generate code to evaluate the tlist's assignable expressions or
  // fetch them from the outer tuple, incidentally validating that they'll
  // be of the right data type.  The checks above ensure that the forboth()
  // will iterate over exactly the non-junk columns.  Note that we don't
  // bother evaluating any remaining resjunk columns.
  outerattnum = 0;
  const scratch = new ExprEvalStep();
  for (let lc__state = { l1: targetList, l2: targetColnos, i: 0 } as ForBothState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, lc2 = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, lc !== null && lc2 !== null); lc__state.i++) {
    const tle: TargetEntry = lc.ptr_value;
    const targetattnum: AttrNumber = toInt16(lc2.int_value);
    let attr: FormData_pg_attribute = null;
    // Apply sanity checks comparable to ExecCheckPlanOutput().
    if (targetattnum <= 0 || targetattnum > relDesc.natts) {
      throw ereport(21, $c, 665, 'ExecBuildUpdateProjection')(errcode(67141764), errmsg("table row type and query-specified row type do not match"), errdetail("Query has too many columns."));
    }
    attr = TupleDescAttr(relDesc, targetattnum - 1);
    if (attr.attisdropped) {
      throw ereport(21, $c, 672, 'ExecBuildUpdateProjection')(errcode(67141764), errmsg("table row type and query-specified row type do not match"), errdetail("Query provides a value for a dropped column at ordinal position %d.", targetattnum));
    }
    if (exprType(tle.expr as any as Node) !== attr.atttypid) {
      throw ereport(21, $c, 678, 'ExecBuildUpdateProjection')(errcode(67141764), errmsg("table row type and query-specified row type do not match"), errdetail("Table has type %s at ordinal position %d, but query expects %s.", format_type_be(attr.atttypid), targetattnum, format_type_be(exprType(tle.expr as any as Node))));
    }
    // OK, generate code to perform the assignment.
    if (evalTargetList) {
      // We must evaluate the TLE's expression and assign it.  We do not
      // bother jumping through hoops for "safe" Vars like
      // ExecBuildProjectionInfo does; this is a relatively less-used
      // path and it doesn't seem worth expending code for that.
      ExecInitExprRec(tle.expr, state_, state_.resvalue$, state_.resnull$);
      // Needn't worry about read-only-ness here, either.
      scratch.opcode = EEOP_ASSIGN_TMP;
      scratch.d.assign_tmp.resultnum = targetattnum - 1;
      ExprEvalPushStep(state_, scratch);
    } else {
      // Just assign from the outer tuple.
      scratch.opcode = EEOP_ASSIGN_OUTER_VAR;
      scratch.d.assign_var.attnum = outerattnum;
      scratch.d.assign_var.resultnum = targetattnum - 1;
      ExprEvalPushStep(state_, scratch);
    }
    outerattnum++;
  }
  // Now generate code to copy over any old columns that were not assigned
  // to, and to ensure that dropped columns are set to NULL.
  for (let attnum: number = 1; attnum <= relDesc.natts; attnum++) {
    const attr: CompactAttribute = TupleDescCompactAttr(relDesc, attnum - 1);
    if (attr.attisdropped) {
      // Put a null into the ExprState's resvalue/resnull ...
      scratch.opcode = EEOP_CONST;
      scratch.resvalue = state_.resvalue$;
      scratch.resnull = state_.resnull$;
      scratch.d.constval.value = 0;
      scratch.d.constval.isnull = true;
      ExprEvalPushStep(state_, scratch);
      // ... then assign it to the result slot
      scratch.opcode = EEOP_ASSIGN_TMP;
      scratch.d.assign_tmp.resultnum = attnum - 1;
      ExprEvalPushStep(state_, scratch);
    } else if (!bms_is_member(attnum, assignedCols)) {
      // Certainly the right type, so needn't check
      scratch.opcode = EEOP_ASSIGN_SCAN_VAR;
      scratch.d.assign_var.attnum = attnum - 1;
      scratch.d.assign_var.resultnum = attnum - 1;
      ExprEvalPushStep(state_, scratch);
    }
  }
  scratch.opcode = EEOP_DONE_NO_RETURN;
  ExprEvalPushStep(state_, scratch);
  ExecReadyExpr(state_);
  return projInfo;
}

/**
 * ExecPrepareExpr --- initialize for expression execution outside a normal
 * Plan tree context.
 *
 * This differs from ExecInitExpr in that we don't assume the caller is
 * already running in the EState's per-query context.  Also, we run the
 * passed expression tree through expression_planner() to prepare it for
 * execution.  (In ordinary Plan trees the regular planning process will have
 * made the appropriate transformations on expressions, but for standalone
 * expressions this won't have happened.)
 */
export function ExecPrepareExpr(node: Expr, estate: EState): ExprState {
  let result: ExprState = null;
  let oldcontext: MemoryContextData = null;
  oldcontext = MemoryContextSwitchTo(estate.es_query_cxt);
  node = expression_planner(node);
  result = ExecInitExpr(node, null);
  MemoryContextSwitchTo(oldcontext);
  return result;
}

/**
 * ExecPrepareQual --- initialize for qual execution outside a normal
 * Plan tree context.
 *
 * This differs from ExecInitQual in that we don't assume the caller is
 * already running in the EState's per-query context.  Also, we run the
 * passed expression tree through expression_planner() to prepare it for
 * execution.  (In ordinary Plan trees the regular planning process will have
 * made the appropriate transformations on expressions, but for standalone
 * expressions this won't have happened.)
 */
export function ExecPrepareQual(qual: List, estate: EState): ExprState {
  let result: ExprState = null;
  let oldcontext: MemoryContextData = null;
  oldcontext = MemoryContextSwitchTo(estate.es_query_cxt);
  qual = expression_planner(qual as any as Expr) as any as List;
  result = ExecInitQual(qual, null);
  MemoryContextSwitchTo(oldcontext);
  return result;
}

/**
 * ExecPrepareCheck -- initialize check constraint for execution outside a
 * normal Plan tree context.
 *
 * See ExecPrepareExpr() and ExecInitCheck() for details.
 */
export function ExecPrepareCheck(qual: List, estate: EState): ExprState {
  let result: ExprState = null;
  let oldcontext: MemoryContextData = null;
  oldcontext = MemoryContextSwitchTo(estate.es_query_cxt);
  qual = expression_planner(qual as any as Expr) as any as List;
  result = ExecInitCheck(qual, null);
  MemoryContextSwitchTo(oldcontext);
  return result;
}

/**
 * Call ExecPrepareExpr() on each member of a list of Exprs, and return
 * a list of ExprStates.
 *
 * See ExecPrepareExpr() for details.
 */
export function ExecPrepareExprList(nodes: List, estate: EState): List {
  let result: List = null;
  let oldcontext: MemoryContextData = null;
  let lc: ListCell = null;
  // Ensure that the list cell nodes are in the right context too
  oldcontext = MemoryContextSwitchTo(estate.es_query_cxt);
  for (let lc__state = { l: nodes, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const e: Expr = lc.ptr_value;
    result = lappend(result, ExecPrepareExpr(e, estate));
  }
  MemoryContextSwitchTo(oldcontext);
  return result;
}

/**
 * ExecCheck - evaluate a check constraint
 *
 * For check constraints, a null result is taken as TRUE, ie the constraint
 * passes.
 *
 * The check constraint may have been prepared with ExecInitCheck
 * (possibly via ExecPrepareCheck) if the caller had it in implicit-AND
 * format, but a regular boolean expression prepared with ExecInitExpr or
 * ExecPrepareExpr works too.
 */
export function ExecCheck(state_: ExprState, econtext: ExprContext): boolean {
  let ret: Datum = 0;
  const isnull = [false];
  // short-circuit (here and in ExecInitCheck) for empty restriction list
  if (state_ === null) {
    return true;
  }
  // verify that expression was not compiled using ExecInitQual
  ret = ExecEvalExprSwitchContext(state_, econtext, isnull);
  if (isnull[0]) {
    return true;
  }
  return DatumGetBool(ret);
}

/**
 * Prepare a compiled expression for execution.  This has to be called for
 * every ExprState before it can be executed.
 *
 * NB: While this currently only calls ExecReadyInterpretedExpr(),
 * this will likely get extended to further expression evaluation methods.
 * Therefore this should be used instead of directly calling
 * ExecReadyInterpretedExpr().
 */
export function ExecReadyExpr(state_: ExprState): void {
  if (jit_compile_expr(state_)) {
    return;
  }
  ExecReadyInterpretedExpr(state_);
}

/**
 * Append the steps necessary for the evaluation of node to ExprState->steps,
 * possibly recursing into sub-expressions of node.
 *
 * node - expression to evaluate
 * state - ExprState to whose ->steps to append the necessary operations
 * resv / resnull - where to store the result of the node into
 */
export function ExecInitExprRec(node: Expr, state_: ExprState, resv: Arr<Datum>, resnull: Arr<boolean>): void {
  // Guard against stack overflow due to overly complex expressions
  check_stack_depth();
  // Step's output location is always what the caller gave us
  const scratch = new ExprEvalStep();
  scratch.resvalue = resv;
  scratch.resnull = resnull;
  // cases should be ordered as they are in enum NodeTag
  switch ((node as any as Node).type) {
    case T_Var:
      {
        const variable: Var = node as any as Var;
        if (variable.varattno === InvalidAttrNumber) {
          // whole-row Var
          ExecInitWholeRowVar(scratch, variable, state_);
        } else if (variable.varattno <= 0) {
          // system column
          scratch.d.var.attnum = variable.varattno;
          scratch.d.var.vartype = variable.vartype;
          scratch.d.var.varreturningtype = variable.varreturningtype;
          switch (variable.varno) {
            case INNER_VAR:
              scratch.opcode = EEOP_INNER_SYSVAR;
              break;
            case OUTER_VAR:
              scratch.opcode = EEOP_OUTER_SYSVAR;
              break;
            // INDEX_VAR is handled by default case
            default:
              switch (variable.varreturningtype) {
                case VAR_RETURNING_DEFAULT:
                  scratch.opcode = EEOP_SCAN_SYSVAR;
                  break;
                case VAR_RETURNING_OLD:
                  scratch.opcode = EEOP_OLD_SYSVAR;
                  state_.flags |= EEO_FLAG_HAS_OLD;
                  break;
                case VAR_RETURNING_NEW:
                  scratch.opcode = EEOP_NEW_SYSVAR;
                  state_.flags |= EEO_FLAG_HAS_NEW;
                  break;
              }
              break;
          }
        } else {
          // regular user column
          scratch.d.var.attnum = variable.varattno - 1;
          scratch.d.var.vartype = variable.vartype;
          scratch.d.var.varreturningtype = variable.varreturningtype;
          switch (variable.varno) {
            case INNER_VAR:
              scratch.opcode = EEOP_INNER_VAR;
              break;
            case OUTER_VAR:
              scratch.opcode = EEOP_OUTER_VAR;
              break;
            // INDEX_VAR is handled by default case
            default:
              switch (variable.varreturningtype) {
                case VAR_RETURNING_DEFAULT:
                  scratch.opcode = EEOP_SCAN_VAR;
                  break;
                case VAR_RETURNING_OLD:
                  scratch.opcode = EEOP_OLD_VAR;
                  state_.flags |= EEO_FLAG_HAS_OLD;
                  break;
                case VAR_RETURNING_NEW:
                  scratch.opcode = EEOP_NEW_VAR;
                  state_.flags |= EEO_FLAG_HAS_NEW;
                  break;
              }
              break;
          }
        }
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_Const:
      {
        const con: Const = node as any as Const;
        scratch.opcode = EEOP_CONST;
        scratch.d.constval.value = con.constvalue;
        scratch.d.constval.isnull = con.constisnull;
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_Param:
      {
        const param: Param = node as any as Param;
        let params: ParamListInfoData = null;
        switch (param.paramkind) {
          case PARAM_EXEC:
            scratch.opcode = EEOP_PARAM_EXEC;
            scratch.d.param.paramid = param.paramid;
            scratch.d.param.paramtype = param.paramtype;
            ExprEvalPushStep(state_, scratch);
            break;
          case PARAM_EXTERN:
            // If we have a relevant ParamCompileHook, use it;
            // otherwise compile a standard EEOP_PARAM_EXTERN
            // step.  ext_params, if supplied, takes precedence
            // over info from the parent node's EState (if any).
            if (state_.ext_params) {
              params = state_.ext_params;
            } else if (state_.parent !== null && state_.parent.state !== null) {
              params = state_.parent.state.es_param_list_info;
            } else {
              params = null;
            }
            if (params !== null && params.paramCompile !== null) {
              params.paramCompile(params, param, state_, resv, resnull);
            } else {
              scratch.opcode = EEOP_PARAM_EXTERN;
              scratch.d.param.paramid = param.paramid;
              scratch.d.param.paramtype = param.paramtype;
              ExprEvalPushStep(state_, scratch);
            }
            break;
          default:
            throw elog(21, $c, 1073, 'ExecInitExprRec')("unrecognized paramkind: %d", param.paramkind | 0);
            break;
        }
        break;
      }
    case T_Aggref:
      {
        const aggref: Aggref = node as any as Aggref;
        scratch.opcode = EEOP_AGGREF;
        scratch.d.aggref.aggno = aggref.aggno;
        if (state_.parent !== null && (state_.parent as any as Node).type === T_AggState) {
          const aggstate: AggState = state_.parent as any as AggState;
          aggstate.aggs = lappend(aggstate.aggs, aggref);
        } else {
          // planner messed up
          throw elog(21, $c, 1096, 'ExecInitExprRec')("Aggref found in non-Agg plan node");
        }
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_GroupingFunc:
      {
        const grp_node: GroupingFunc = node as any as GroupingFunc;
        let agg: Agg = null;
        if (state_.parent === null || (state_.parent as any as Node).type !== T_AggState || (state_.parent.plan as any as Node).type !== T_Agg) {
          throw elog(21, $c, 1110, 'ExecInitExprRec')("GroupingFunc found in non-Agg plan node");
        }
        scratch.opcode = EEOP_GROUPING_FUNC;
        agg = state_.parent.plan as any as Agg;
        if (agg.groupingSets) {
          scratch.d.grouping_func.clauses = grp_node.cols;
        } else {
          scratch.d.grouping_func.clauses = null;
        }
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_WindowFunc:
      {
        const wfunc: WindowFunc = node as any as WindowFunc;
        const wfstate: WindowFuncExprState = makeNode(WindowFuncExprState, T_WindowFuncExprState);
        wfstate.wfunc = wfunc;
        if (state_.parent !== null && (state_.parent as any as Node).type === T_WindowAggState) {
          const winstate: WindowAggState = state_.parent as any as WindowAggState;
          let nfuncs: number = 0;
          winstate.funcs = lappend(winstate.funcs, wfstate);
          nfuncs = ++winstate.numfuncs;
          if (wfunc.winagg) {
            winstate.numaggs++;
          }
          // for now initialize agg using old style expressions
          wfstate.args = ExecInitExprList(wfunc.args, state_.parent);
          wfstate.aggfilter = ExecInitExpr(wfunc.aggfilter, state_.parent);
          // Complain if the windowfunc's arguments contain any
          // windowfuncs; nested window functions are semantically
          // nonsensical.  (This should have been caught earlier,
          // but we defend against it here anyway.)
          if (nfuncs !== winstate.numfuncs) {
            throw ereport(21, $c, 1155, 'ExecInitExprRec')(errcode(655492), errmsg("window function calls cannot be nested"));
          }
        } else {
          // planner messed up
          throw elog(21, $c, 1162, 'ExecInitExprRec')("WindowFunc found in non-WindowAgg plan node");
        }
        scratch.opcode = EEOP_WINDOW_FUNC;
        scratch.d.window_func.wfstate = wfstate;
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_MergeSupportFunc:
      {
        // must be in a MERGE, else something messed up
        if (state_.parent === null || (state_.parent as any as Node).type !== T_ModifyTableState || (state_.parent as any as ModifyTableState).operation !== CMD_MERGE) {
          throw elog(21, $c, 1177, 'ExecInitExprRec')("MergeSupportFunc found in non-merge plan node");
        }
        scratch.opcode = EEOP_MERGE_SUPPORT_FUNC;
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_SubscriptingRef:
      {
        const sbsref: SubscriptingRef = node as any as SubscriptingRef;
        ExecInitSubscriptingRef(scratch, sbsref, state_, resv, resnull);
        break;
      }
    case T_FuncExpr:
      {
        const func: FuncExpr = node as any as FuncExpr;
        ExecInitFunc(scratch, node, func.args, func.funcid, func.inputcollid, state_);
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_OpExpr:
      {
        const op: OpExpr = node as any as OpExpr;
        ExecInitFunc(scratch, node, op.args, op.opfuncid, op.inputcollid, state_);
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_DistinctExpr:
      {
        const op: OpExpr = node as any as OpExpr;
        ExecInitFunc(scratch, node, op.args, op.opfuncid, op.inputcollid, state_);
        // Change opcode of call instruction to EEOP_DISTINCT.
        //
        // XXX: historically we've not called the function usage
        // pgstat infrastructure - that seems inconsistent given that
        // we do so for normal function *and* operator evaluation.  If
        // we decided to do that here, we'd probably want separate
        // opcodes for FUSAGE or not.
        scratch.opcode = EEOP_DISTINCT;
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_NullIfExpr:
      {
        const op: OpExpr = node as any as OpExpr;
        ExecInitFunc(scratch, node, op.args, op.opfuncid, op.inputcollid, state_);
        // If first argument is of varlena type, we'll need to ensure
        // that the value passed to the comparison function is a
        // read-only pointer.
        scratch.d.func.make_ro = get_typlen(exprType(list_nth_cell(op.args, 0).ptr_value)) === -1;
        // Change opcode of call instruction to EEOP_NULLIF.
        //
        // XXX: historically we've not called the function usage
        // pgstat infrastructure - that seems inconsistent given that
        // we do so for normal function *and* operator evaluation.  If
        // we decided to do that here, we'd probably want separate
        // opcodes for FUSAGE or not.
        scratch.opcode = EEOP_NULLIF;
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_ScalarArrayOpExpr:
      {
        const opexpr: ScalarArrayOpExpr = node as any as ScalarArrayOpExpr;
        let scalararg: Expr = null;
        let arrayarg: Expr = null;
        let finfo: FmgrInfo = null;
        let fcinfo: FunctionCallInfoBaseData = null;
        let aclresult: AclResult = 0;
        let cmpfuncid: Oid = 0;
        // Select the correct comparison function.  When we do hashed
        // NOT IN clauses, the opfuncid will be the inequality
        // comparison function and negfuncid will be set to equality.
        // We need to use the equality function for hash probes.
        if (opexpr.negfuncid !== 0) {
          cmpfuncid = opexpr.negfuncid;
        } else {
          cmpfuncid = opexpr.opfuncid;
        }
        scalararg = list_nth_cell(opexpr.args, 0).ptr_value;
        arrayarg = list_nth_cell(opexpr.args, 1).ptr_value;
        // Check permission to call function
        aclresult = object_aclcheck(ProcedureRelationId, cmpfuncid, GetUserId(), 128n);
        if (aclresult !== ACLCHECK_OK) {
          aclcheck_error(aclresult, OBJECT_FUNCTION, get_func_name(cmpfuncid));
        }
        if (object_access_hook) {
          RunFunctionExecuteHook(cmpfuncid);
        }
        if (opexpr.hashfuncid !== 0) {
          aclresult = object_aclcheck(ProcedureRelationId, opexpr.hashfuncid, GetUserId(), 128n);
          if (aclresult !== ACLCHECK_OK) {
            aclcheck_error(aclresult, OBJECT_FUNCTION, get_func_name(opexpr.hashfuncid));
          }
          if (object_access_hook) {
            RunFunctionExecuteHook(opexpr.hashfuncid);
          }
        }
        // Set up the primary fmgr lookup information
        finfo = new FmgrInfo();
        fcinfo = callInfo(2);
        fmgr_info(cmpfuncid, finfo);
        finfo.fn_expr = node as any as Node;
        fcinfo.flinfo = finfo;
        fcinfo.context = null;
        fcinfo.resultinfo = null;
        fcinfo.fncollation = opexpr.inputcollid;
        fcinfo.isnull = false;
        fcinfo.nargs = 2;
        // If hashfuncid is set, we create a EEOP_HASHED_SCALARARRAYOP
        // step instead of a EEOP_SCALARARRAYOP.  This provides much
        // faster lookup performance than the normal linear search
        // when the number of items in the array is anything but very
        // small.
        if (opexpr.hashfuncid !== 0) {
          // Evaluate scalar directly into left function argument
          ExecInitExprRec(scalararg, state_, fcinfo.args[0].value$, fcinfo.args[0].isnull$);
          // Evaluate array argument into our return value.  There's
          // no danger in that, because the return value is
          // guaranteed to be overwritten by
          // EEOP_HASHED_SCALARARRAYOP, and will not be passed to
          // any other expression.
          ExecInitExprRec(arrayarg, state_, resv, resnull);
          // And perform the operation
          scratch.opcode = EEOP_HASHED_SCALARARRAYOP;
          scratch.d.hashedscalararrayop.inclause = opexpr.useOr;
          scratch.d.hashedscalararrayop.finfo = finfo;
          scratch.d.hashedscalararrayop.fcinfo_data = fcinfo;
          scratch.d.hashedscalararrayop.saop = opexpr;
          ExprEvalPushStep(state_, scratch);
        } else {
          // Evaluate scalar directly into left function argument
          ExecInitExprRec(scalararg, state_, fcinfo.args[0].value$, fcinfo.args[0].isnull$);
          // Evaluate array argument into our return value.  There's
          // no danger in that, because the return value is
          // guaranteed to be overwritten by EEOP_SCALARARRAYOP, and
          // will not be passed to any other expression.
          ExecInitExprRec(arrayarg, state_, resv, resnull);
          // And perform the operation
          scratch.opcode = EEOP_SCALARARRAYOP;
          scratch.d.scalararrayop.element_type = InvalidOid;
          scratch.d.scalararrayop.useOr = opexpr.useOr;
          scratch.d.scalararrayop.finfo = finfo;
          scratch.d.scalararrayop.fcinfo_data = fcinfo;
          scratch.d.scalararrayop.fn_addr = finfo.fn_addr;
          ExprEvalPushStep(state_, scratch);
        }
        break;
      }
    case T_BoolExpr:
      {
        const boolexpr: BoolExpr = node as any as BoolExpr;
        const nargs: number = list_length(boolexpr.args);
        let adjust_jumps: List = null;
        let off: number = 0;
        let lc: ListCell = null;
        // allocate scratch memory used by all steps of AND/OR
        if (boolexpr.boolop !== NOT_EXPR) {
          scratch.d.boolexpr.anynull = newArray(1, false);
        }
        // For each argument evaluate the argument itself, then
        // perform the bool operation's appropriate handling.
        //
        // We can evaluate each argument into our result area, since
        // the short-circuiting logic means we only need to remember
        // previous NULL values.
        //
        // AND/OR is split into separate STEP_FIRST (one) / STEP (zero
        // or more) / STEP_LAST (one) steps, as each of those has to
        // perform different work.  The FIRST/LAST split is valid
        // because AND/OR have at least two arguments.
        off = 0;
        for (let lc__state = { l: boolexpr.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const arg: Expr = lc.ptr_value;
          // Evaluate argument into our output variable
          ExecInitExprRec(arg, state_, resv, resnull);
          // Perform the appropriate step type
          switch (boolexpr.boolop) {
            case AND_EXPR:
              if (off === 0) {
                scratch.opcode = EEOP_BOOL_AND_STEP_FIRST;
              } else if (off + 1 === nargs) {
                scratch.opcode = EEOP_BOOL_AND_STEP_LAST;
              } else {
                scratch.opcode = EEOP_BOOL_AND_STEP;
              }
              break;
            case OR_EXPR:
              if (off === 0) {
                scratch.opcode = EEOP_BOOL_OR_STEP_FIRST;
              } else if (off + 1 === nargs) {
                scratch.opcode = EEOP_BOOL_OR_STEP_LAST;
              } else {
                scratch.opcode = EEOP_BOOL_OR_STEP;
              }
              break;
            case NOT_EXPR:
              scratch.opcode = EEOP_BOOL_NOT_STEP;
              break;
            default:
              throw elog(21, $c, 1443, 'ExecInitExprRec')("unrecognized boolop: %d", boolexpr.boolop | 0);
              break;
          }
          scratch.d.boolexpr.jumpdone = -1;
          ExprEvalPushStep(state_, scratch);
          adjust_jumps = lappend_int(adjust_jumps, state_.steps_len - 1);
          off++;
        }
        // adjust jump targets
        for (let lc__state = { l: adjust_jumps, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const as: ExprEvalStep = ExprEvalStep.at(state_.steps, lc.int_value);
          as.d.boolexpr.jumpdone = state_.steps_len;
        }
        break;
      }
    case T_SubPlan:
      {
        const subplan: SubPlan = node as any as SubPlan;
        // Real execution of a MULTIEXPR SubPlan has already been
        // done. What we have to do here is return a dummy NULL record
        // value in case this targetlist element is assigned
        // someplace.
        if (subplan.subLinkType === MULTIEXPR_SUBLINK) {
          scratch.opcode = EEOP_CONST;
          scratch.d.constval.value = 0;
          scratch.d.constval.isnull = true;
          ExprEvalPushStep(state_, scratch);
          break;
        }
        ExecInitSubPlanExpr(subplan, state_, resv, resnull);
        break;
      }
    case T_FieldSelect:
      {
        const fselect: FieldSelect = node as any as FieldSelect;
        // evaluate row/record argument into result area
        ExecInitExprRec(fselect.arg, state_, resv, resnull);
        // and extract field
        scratch.opcode = EEOP_FIELDSELECT;
        scratch.d.fieldselect.fieldnum = fselect.fieldnum;
        scratch.d.fieldselect.resulttype = fselect.resulttype;
        scratch.d.fieldselect.rowcache.cacheptr = null;
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_FieldStore:
      {
        const fstore: FieldStore = node as any as FieldStore;
        let tupDesc: TupleDescData = null;
        let values: Arr<Datum> = null;
        let nulls: Arr<boolean> = null;
        let ncolumns: number = 0;
        let l1: ListCell = null;
        let l2: ListCell = null;
        // Copy the tupdesc to describe result tuples
        tupDesc = lookup_rowtype_tupdesc_copy(fstore.resulttype, -1);
        ncolumns = tupDesc.natts;
        // create workspace for column values
        values = newArray<Datum>(ncolumns, 0);
        nulls = newArray(ncolumns, false);
        // emit code to evaluate the composite input value
        ExecInitExprRec(fstore.arg, state_, resv, resnull);
        // next, deform the input tuple into our workspace
        scratch.opcode = EEOP_FIELDSTORE_DEFORM;
        scratch.d.fieldstore.fstore = fstore;
        scratch.d.fieldstore.tupdesc = tupDesc;
        scratch.d.fieldstore.values = values;
        scratch.d.fieldstore.nulls = nulls;
        ExprEvalPushStep(state_, scratch);
        // evaluate new field values, store in workspace columns
        for (let l1__state = { l1: fstore.newvals, l2: fstore.fieldnums, i: 0 } as ForBothState; (l1 = l1__state.l1 !== null && l1__state.i < l1__state.l1.length ? ListCell.at(l1__state.l1.elements, l1__state.i) : null, l2 = l1__state.l2 !== null && l1__state.i < l1__state.l2.length ? ListCell.at(l1__state.l2.elements, l1__state.i) : null, l1 !== null && l2 !== null); l1__state.i++) {
          const e: Expr = l1.ptr_value;
          const etype: Oid = exprType(e as any as Node);
          const fieldnum: AttrNumber = toInt16(l2.int_value);
          const atttype: Oid = TupleDescAttr(tupDesc, fieldnum - 1).atttypid;
          let save_innermost_caseval: Arr<Datum> = null;
          let save_innermost_casenull: Arr<boolean> = null;
          if (fieldnum <= 0 || fieldnum > ncolumns) {
            throw elog(21, $c, 1547, 'ExecInitExprRec')("field number %d is out of range in FieldStore", fieldnum);
          }
          // Be paranoid about the plan and the current type
          // definition having gotten out of sync.
          if (etype !== atttype) {
            throw ereport(21, $c, 1555, 'ExecInitExprRec')(errcode(67141764), errmsg("attribute %d of type %s has wrong type", fieldnum, format_type_be(fstore.resulttype)), errdetail("Attribute has type %s, but query expects %s.", format_type_be(atttype), format_type_be(etype)));
          }
          // Use the CaseTestExpr mechanism to pass down the old
          // value of the field being replaced; this is needed in
          // case the newval is itself a FieldStore or
          // SubscriptingRef that has to obtain and modify the old
          // value.  It's safe to reuse the CASE mechanism because
          // there cannot be a CASE between here and where the value
          // would be needed, and a field assignment can't be within
          // a CASE either.  (So saving and restoring
          // innermost_caseval is just paranoia, but let's do it
          // anyway.)
          //
          // Another non-obvious point is that it's safe to use the
          // field's values[]/nulls[] entries as both the caseval
          // source and the result address for this subexpression.
          // That's okay only because (1) both FieldStore and
          // SubscriptingRef evaluate their arg or refexpr inputs
          // first, and (2) any such CaseTestExpr is directly the
          // arg or refexpr input.  So any read of the caseval will
          // occur before there's a chance to overwrite it.  Also,
          // if multiple entries in the newvals/fieldnums lists
          // target the same field, they'll effectively be applied
          // left-to-right which is what we want.
          save_innermost_caseval = state_.innermost_caseval;
          save_innermost_casenull = state_.innermost_casenull;
          state_.innermost_caseval = subArr(values, fieldnum - 1);
          state_.innermost_casenull = subArr(nulls, fieldnum - 1);
          ExecInitExprRec(e, state_, subArr(values, fieldnum - 1), subArr(nulls, fieldnum - 1));
          state_.innermost_caseval = save_innermost_caseval;
          state_.innermost_casenull = save_innermost_casenull;
        }
        // finally, form result tuple
        scratch.opcode = EEOP_FIELDSTORE_FORM;
        scratch.d.fieldstore.fstore = fstore;
        scratch.d.fieldstore.tupdesc = tupDesc;
        scratch.d.fieldstore.values = values;
        scratch.d.fieldstore.nulls = nulls;
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_RelabelType:
      {
        // relabel doesn't need to do anything at runtime
        const relabel: RelabelType = node as any as RelabelType;
        ExecInitExprRec(relabel.arg, state_, resv, resnull);
        break;
      }
    case T_CoerceViaIO:
      {
        const iocoerce: CoerceViaIO = node as any as CoerceViaIO;
        const iofunc = [0];
        const typisvarlena = [false];
        const typioparam = [0];
        let fcinfo_in: FunctionCallInfoBaseData = null;
        // evaluate argument into step's result area
        ExecInitExprRec(iocoerce.arg, state_, resv, resnull);
        // Prepare both output and input function calls, to be
        // evaluated inside a single evaluation step for speed - this
        // can be a very common operation.
        //
        // We don't check permissions here as a type's input/output
        // function are assumed to be executable by everyone.
        if (state_.escontext === null) {
          scratch.opcode = EEOP_IOCOERCE;
        } else {
          scratch.opcode = EEOP_IOCOERCE_SAFE;
        }
        // lookup the source type's output function
        scratch.d.iocoerce.finfo_out = new FmgrInfo();
        scratch.d.iocoerce.fcinfo_data_out = callInfo(1);
        getTypeOutputInfo(exprType(iocoerce.arg as any as Node), iofunc, typisvarlena);
        fmgr_info(iofunc[0], scratch.d.iocoerce.finfo_out);
        scratch.d.iocoerce.finfo_out.fn_expr = node as any as Node;
        scratch.d.iocoerce.fcinfo_data_out.flinfo = scratch.d.iocoerce.finfo_out;
        scratch.d.iocoerce.fcinfo_data_out.context = null;
        scratch.d.iocoerce.fcinfo_data_out.resultinfo = null;
        scratch.d.iocoerce.fcinfo_data_out.fncollation = 0;
        scratch.d.iocoerce.fcinfo_data_out.isnull = false;
        scratch.d.iocoerce.fcinfo_data_out.nargs = 1;
        // lookup the result type's input function
        scratch.d.iocoerce.finfo_in = new FmgrInfo();
        scratch.d.iocoerce.fcinfo_data_in = callInfo(3);
        getTypeInputInfo(iocoerce.resulttype, iofunc, typioparam);
        fmgr_info(iofunc[0], scratch.d.iocoerce.finfo_in);
        scratch.d.iocoerce.finfo_in.fn_expr = node as any as Node;
        scratch.d.iocoerce.fcinfo_data_in.flinfo = scratch.d.iocoerce.finfo_in;
        scratch.d.iocoerce.fcinfo_data_in.context = null;
        scratch.d.iocoerce.fcinfo_data_in.resultinfo = null;
        scratch.d.iocoerce.fcinfo_data_in.fncollation = 0;
        scratch.d.iocoerce.fcinfo_data_in.isnull = false;
        scratch.d.iocoerce.fcinfo_data_in.nargs = 3;
        // We can preload the second and third arguments for the input
        // function, since they're constants.
        fcinfo_in = scratch.d.iocoerce.fcinfo_data_in;
        fcinfo_in.args[1].value = ObjectIdGetDatum(typioparam[0]);
        fcinfo_in.args[1].isnull = false;
        fcinfo_in.args[2].value = Int32GetDatum(-1);
        fcinfo_in.args[2].isnull = false;
        fcinfo_in.context = state_.escontext as any as Node;
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_ArrayCoerceExpr:
      {
        const acoerce: ArrayCoerceExpr = node as any as ArrayCoerceExpr;
        let resultelemtype: Oid = 0;
        let elemstate: ExprState = null;
        // evaluate argument into step's result area
        ExecInitExprRec(acoerce.arg, state_, resv, resnull);
        resultelemtype = get_element_type(acoerce.resulttype);
        if (resultelemtype === 0) {
          throw ereport(21, $c, 1694, 'ExecInitExprRec')(errcode(50856066), errmsg("target type is not an array"));
        }
        // Construct a sub-expression for the per-element expression;
        // but don't ready it until after we check it for triviality.
        // We assume it hasn't any Var references, but does have a
        // CaseTestExpr representing the source array element values.
        elemstate = makeNode(ExprState, T_ExprState);
        elemstate.expr = acoerce.elemexpr;
        elemstate.parent = state_.parent;
        elemstate.ext_params = state_.ext_params;
        elemstate.innermost_caseval = newArray<Datum>(1, 0);
        elemstate.innermost_casenull = newArray(1, false);
        ExecInitExprRec(acoerce.elemexpr, elemstate, elemstate.resvalue$, elemstate.resnull$);
        if (elemstate.steps_len === 1 && elemstate.steps.opcode === EEOP_CASE_TESTVAL) {
          // Trivial, so we need no per-element work at runtime
          elemstate = null;
        } else {
          // Not trivial, so append a DONE step
          scratch.opcode = EEOP_DONE_RETURN;
          ExprEvalPushStep(elemstate, scratch);
          // and ready the subexpression
          ExecReadyExpr(elemstate);
        }
        scratch.opcode = EEOP_ARRAYCOERCE;
        scratch.d.arraycoerce.elemexprstate = elemstate;
        scratch.d.arraycoerce.resultelemtype = resultelemtype;
        if (elemstate) {
          // Set up workspace for array_map
          scratch.d.arraycoerce.amstate = new ArrayMapState();
        } else {
          // Don't need workspace if there's no subexpression
          scratch.d.arraycoerce.amstate = null;
        }
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_ConvertRowtypeExpr:
      {
        const convert: ConvertRowtypeExpr = node as any as ConvertRowtypeExpr;
        let rowcachep: ExprEvalRowtypeCache = null;
        // cache structs must be out-of-line for space reasons
        rowcachep = allocObjs(ExprEvalRowtypeCache, 2);
        rowcachep.cacheptr = null;
        ExprEvalRowtypeCache.at(rowcachep, 1).cacheptr = null;
        // evaluate argument into step's result area
        ExecInitExprRec(convert.arg, state_, resv, resnull);
        // and push conversion step
        scratch.opcode = EEOP_CONVERT_ROWTYPE;
        scratch.d.convert_rowtype.inputtype = exprType(convert.arg as any as Node);
        scratch.d.convert_rowtype.outputtype = convert.resulttype;
        scratch.d.convert_rowtype.incache = rowcachep;
        scratch.d.convert_rowtype.outcache = ExprEvalRowtypeCache.at(rowcachep, 1);
        scratch.d.convert_rowtype.map = null;
        ExprEvalPushStep(state_, scratch);
        break;
      }
    // note that CaseWhen expressions are handled within this block
    case T_CaseExpr:
      {
        const caseExpr: CaseExpr = node as any as CaseExpr;
        let adjust_jumps: List = null;
        let caseval: Arr<Datum> = null;
        let casenull: Arr<boolean> = null;
        let lc: ListCell = null;
        // If there's a test expression, we have to evaluate it and
        // save the value where the CaseTestExpr placeholders can find
        // it.
        if (caseExpr.arg !== null) {
          // Evaluate testexpr into caseval/casenull workspace
          caseval = newArray<Datum>(1, 0);
          casenull = newArray(1, false);
          ExecInitExprRec(caseExpr.arg, state_, caseval, casenull);
          // Since value might be read multiple times, force to R/O
          // - but only if it could be an expanded datum.
          if (get_typlen(exprType(caseExpr.arg as any as Node)) === -1) {
            // change caseval in-place
            scratch.opcode = EEOP_MAKE_READONLY;
            scratch.resvalue = caseval;
            scratch.resnull = casenull;
            scratch.d.make_readonly.value = caseval;
            scratch.d.make_readonly.isnull = casenull;
            ExprEvalPushStep(state_, scratch);
            // restore normal settings of scratch fields
            scratch.resvalue = resv;
            scratch.resnull = resnull;
          }
        }
        // Prepare to evaluate each of the WHEN clauses in turn; as
        // soon as one is true we return the value of the
        // corresponding THEN clause.  If none are true then we return
        // the value of the ELSE clause, or NULL if there is none.
        for (let lc__state = { l: caseExpr.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const when: CaseWhen = lc.ptr_value;
          let save_innermost_caseval: Arr<Datum> = null;
          let save_innermost_casenull: Arr<boolean> = null;
          let whenstep: number = 0;
          // Make testexpr result available to CaseTestExpr nodes
          // within the condition.  We must save and restore prior
          // setting of innermost_caseval fields, in case this node
          // is itself within a larger CASE.
          //
          // If there's no test expression, we don't actually need
          // to save and restore these fields; but it's less code to
          // just do so unconditionally.
          save_innermost_caseval = state_.innermost_caseval;
          save_innermost_casenull = state_.innermost_casenull;
          state_.innermost_caseval = caseval;
          state_.innermost_casenull = casenull;
          // evaluate condition into CASE's result variables
          ExecInitExprRec(when.expr, state_, resv, resnull);
          state_.innermost_caseval = save_innermost_caseval;
          state_.innermost_casenull = save_innermost_casenull;
          // If WHEN result isn't true, jump to next CASE arm
          scratch.opcode = EEOP_JUMP_IF_NOT_TRUE;
          scratch.d.jump.jumpdone = -1; // computed later
          ExprEvalPushStep(state_, scratch);
          whenstep = state_.steps_len - 1;
          // If WHEN result is true, evaluate THEN result, storing
          // it into the CASE's result variables.
          ExecInitExprRec(when.result, state_, resv, resnull);
          // Emit JUMP step to jump to end of CASE's code
          scratch.opcode = EEOP_JUMP;
          scratch.d.jump.jumpdone = -1; // computed later
          ExprEvalPushStep(state_, scratch);
          // Don't know address for that jump yet, compute once the
          // whole CASE expression is built.
          adjust_jumps = lappend_int(adjust_jumps, state_.steps_len - 1);
          // But we can set WHEN test's jump target now, to make it
          // jump to the next WHEN subexpression or the ELSE.
          ExprEvalStep.at(state_.steps, whenstep).d.jump.jumpdone = state_.steps_len;
        }
        // transformCaseExpr always adds a default
        // evaluate ELSE expr into CASE's result variables
        ExecInitExprRec(caseExpr.defresult, state_, resv, resnull);
        // adjust jump targets
        for (let lc__state = { l: adjust_jumps, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const as: ExprEvalStep = ExprEvalStep.at(state_.steps, lc.int_value);
          as.d.jump.jumpdone = state_.steps_len;
        }
        break;
      }
    case T_CaseTestExpr:
      {
        // Read from location identified by innermost_caseval.  Note
        // that innermost_caseval could be NULL, if this node isn't
        // actually within a CaseExpr, ArrayCoerceExpr, etc structure.
        // That can happen because some parts of the system abuse
        // CaseTestExpr to cause a read of a value externally supplied
        // in econtext->caseValue_datum.  We'll take care of that by
        // generating a specialized operation.
        if (state_.innermost_caseval === null) {
          scratch.opcode = EEOP_CASE_TESTVAL_EXT;
        } else {
          scratch.opcode = EEOP_CASE_TESTVAL;
          scratch.d.casetest.value = state_.innermost_caseval;
          scratch.d.casetest.isnull = state_.innermost_casenull;
        }
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_ArrayExpr:
      {
        const arrayexpr: ArrayExpr = node as any as ArrayExpr;
        const nelems: number = list_length(arrayexpr.elements);
        let lc: ListCell = null;
        let elemoff: number = 0;
        // Evaluate by computing each element, and then forming the
        // array.  Elements are computed into scratch arrays
        // associated with the ARRAYEXPR step.
        scratch.opcode = EEOP_ARRAYEXPR;
        scratch.d.arrayexpr.elemvalues = newArray<Datum>(nelems, 0);
        scratch.d.arrayexpr.elemnulls = newArray(nelems, false);
        scratch.d.arrayexpr.nelems = nelems;
        // fill remaining fields of step
        scratch.d.arrayexpr.multidims = arrayexpr.multidims;
        scratch.d.arrayexpr.elemtype = arrayexpr.element_typeid;
        // do one-time catalog lookup for type info
        get_typlenbyvalalign(arrayexpr.element_typeid, scratch.d.arrayexpr.elemlength$, scratch.d.arrayexpr.elembyval$, fieldRef(scratch.d.arrayexpr, "elemalign", "i8"));
        // prepare to evaluate all arguments
        elemoff = 0;
        for (let lc__state = { l: arrayexpr.elements, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const e: Expr = lc.ptr_value;
          ExecInitExprRec(e, state_, subArr(scratch.d.arrayexpr.elemvalues, elemoff), subArr(scratch.d.arrayexpr.elemnulls, elemoff));
          elemoff++;
        }
        // and then collect all into an array
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_RowExpr:
      {
        const rowexpr: RowExpr = node as any as RowExpr;
        let nelems: number = list_length(rowexpr.args);
        let tupdesc: TupleDescData = null;
        let i: number = 0;
        let l: ListCell = null;
        // Build tupdesc to describe result tuples
        if (rowexpr.row_typeid === RECORDOID) {
          // generic record, use types of given expressions
          tupdesc = ExecTypeFromExprList(rowexpr.args);
          // ... but adopt RowExpr's column aliases
          ExecTypeSetColNames(tupdesc, rowexpr.colnames);
          // Bless the tupdesc so it can be looked up later
          BlessTupleDesc(tupdesc);
        } else {
          // it's been cast to a named type, use that
          tupdesc = lookup_rowtype_tupdesc_copy(rowexpr.row_typeid, -1);
        }
        // In the named-type case, the tupdesc could have more columns
        // than are in the args list, since the type might have had
        // columns added since the ROW() was parsed.  We want those
        // extra columns to go to nulls, so we make sure that the
        // workspace arrays are large enough and then initialize any
        // extra columns to read as NULLs.
        nelems = nelems > tupdesc.natts ? nelems : tupdesc.natts;
        // Evaluate by first building datums for each field, and then
        // a final step forming the composite datum.
        scratch.opcode = EEOP_ROW;
        scratch.d.row.tupdesc = tupdesc;
        // space for the individual field datums
        scratch.d.row.elemvalues = newArray<Datum>(nelems, 0);
        scratch.d.row.elemnulls = newArray(nelems, false);
        // as explained above, make sure any extra columns are null
        fillAs(scratch.d.row.elemnulls, "bool", 1, 1 * nelems);
        // Set up evaluation, skipping any deleted columns
        i = 0;
        for (let l__state = { l: rowexpr.args, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          const att: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
          let e: Expr = l.ptr_value;
          if (!att.attisdropped) {
            // Guard against ALTER COLUMN TYPE on rowtype since
            // the RowExpr was created.  XXX should we check
            // typmod too?  Not sure we can be sure it'll be the
            // same.
            if (exprType(e as any as Node) !== att.atttypid) {
              throw ereport(21, $c, 2037, 'ExecInitExprRec')(errcode(67141764), errmsg("ROW() column has type %s instead of type %s", format_type_be(exprType(e as any as Node)), format_type_be(att.atttypid)));
            }
          } else {
            // Ignore original expression and insert a NULL. We
            // don't really care what type of NULL it is, so
            // always make an int4 NULL.
            e = makeNullConst(INT4OID, -1, InvalidOid);
          }
          // Evaluate column expr into appropriate workspace slot
          ExecInitExprRec(e, state_, subArr(scratch.d.row.elemvalues, i), subArr(scratch.d.row.elemnulls, i));
          i++;
        }
        // And finally build the row value
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_RowCompareExpr:
      {
        const rcexpr: RowCompareExpr = node as any as RowCompareExpr;
        const nopers: number = list_length(rcexpr.opnos);
        let adjust_jumps: List = null;
        let l_left_expr: ListCell = null;
        let l_right_expr: ListCell = null;
        let l_opno: ListCell = null;
        let l_opfamily: ListCell = null;
        let l_inputcollid: ListCell = null;
        let lc: ListCell = null;
        // Iterate over each field, prepare comparisons.  To handle
        // NULL results, prepare jumps to after the expression.  If a
        // comparison yields a != 0 result, jump to the final step.
        for (let l_left_expr__state = { l1: rcexpr.largs, l2: rcexpr.rargs, l3: rcexpr.opnos, l4: rcexpr.opfamilies, l5: rcexpr.inputcollids, i: 0 } as ForFiveState; (l_left_expr = l_left_expr__state.l1 !== null && l_left_expr__state.i < l_left_expr__state.l1.length ? ListCell.at(l_left_expr__state.l1.elements, l_left_expr__state.i) : null, l_right_expr = l_left_expr__state.l2 !== null && l_left_expr__state.i < l_left_expr__state.l2.length ? ListCell.at(l_left_expr__state.l2.elements, l_left_expr__state.i) : null, l_opno = l_left_expr__state.l3 !== null && l_left_expr__state.i < l_left_expr__state.l3.length ? ListCell.at(l_left_expr__state.l3.elements, l_left_expr__state.i) : null, l_opfamily = l_left_expr__state.l4 !== null && l_left_expr__state.i < l_left_expr__state.l4.length ? ListCell.at(l_left_expr__state.l4.elements, l_left_expr__state.i) : null, l_inputcollid = l_left_expr__state.l5 !== null && l_left_expr__state.i < l_left_expr__state.l5.length ? ListCell.at(l_left_expr__state.l5.elements, l_left_expr__state.i) : null, l_left_expr !== null && l_right_expr !== null && l_opno !== null && l_opfamily !== null && l_inputcollid !== null); l_left_expr__state.i++) {
          const left_expr: Expr = l_left_expr.ptr_value;
          const right_expr: Expr = l_right_expr.ptr_value;
          const opno: Oid = l_opno.oid_value;
          const opfamily: Oid = l_opfamily.oid_value;
          const inputcollid: Oid = l_inputcollid.oid_value;
          const strategy = [0];
          const lefttype = [0];
          const righttype = [0];
          let proc: Oid = 0;
          let finfo: FmgrInfo = null;
          let fcinfo: FunctionCallInfoBaseData = null;
          get_op_opfamily_properties(opno, opfamily, false, strategy, lefttype, righttype);
          proc = get_opfamily_proc(opfamily, lefttype[0], righttype[0], BTORDER_PROC);
          if (proc === 0) {
            throw elog(21, $c, 2114, 'ExecInitExprRec')("missing support function %d(%u,%u) in opfamily %u", 1, lefttype[0], righttype[0], opfamily);
          }
          // Set up the primary fmgr lookup information
          finfo = new FmgrInfo();
          fcinfo = callInfo(2);
          fmgr_info(proc, finfo);
          finfo.fn_expr = node as any as Node;
          fcinfo.flinfo = finfo;
          fcinfo.context = null;
          fcinfo.resultinfo = null;
          fcinfo.fncollation = inputcollid;
          fcinfo.isnull = false;
          fcinfo.nargs = 2;
          // If we enforced permissions checks on index support
          // functions, we'd need to make a check here.  But the
          // index support machinery doesn't do that, and thus
          // neither does this code.
          // evaluate left and right args directly into fcinfo
          ExecInitExprRec(left_expr, state_, fcinfo.args[0].value$, fcinfo.args[0].isnull$);
          ExecInitExprRec(right_expr, state_, fcinfo.args[1].value$, fcinfo.args[1].isnull$);
          scratch.opcode = EEOP_ROWCOMPARE_STEP;
          scratch.d.rowcompare_step.finfo = finfo;
          scratch.d.rowcompare_step.fcinfo_data = fcinfo;
          scratch.d.rowcompare_step.fn_addr = finfo.fn_addr;
          // jump targets filled below
          scratch.d.rowcompare_step.jumpnull = -1;
          scratch.d.rowcompare_step.jumpdone = -1;
          ExprEvalPushStep(state_, scratch);
          adjust_jumps = lappend_int(adjust_jumps, state_.steps_len - 1);
        }
        // We could have a zero-column rowtype, in which case the rows
        // necessarily compare equal.
        if (nopers === 0) {
          scratch.opcode = EEOP_CONST;
          scratch.d.constval.value = Int32GetDatum(0);
          scratch.d.constval.isnull = false;
          ExprEvalPushStep(state_, scratch);
        }
        // Finally, examine the last comparison result
        scratch.opcode = EEOP_ROWCOMPARE_FINAL;
        scratch.d.rowcompare_final.cmptype = rcexpr.cmptype;
        ExprEvalPushStep(state_, scratch);
        // adjust jump targets
        for (let lc__state = { l: adjust_jumps, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const as: ExprEvalStep = ExprEvalStep.at(state_.steps, lc.int_value);
          // jump to comparison evaluation
          as.d.rowcompare_step.jumpdone = state_.steps_len - 1;
          // jump to the following expression
          as.d.rowcompare_step.jumpnull = state_.steps_len;
        }
        break;
      }
    case T_CoalesceExpr:
      {
        const coalesce: CoalesceExpr = node as any as CoalesceExpr;
        let adjust_jumps: List = null;
        let lc: ListCell = null;
        // We assume there's at least one arg
        // Prepare evaluation of all coalesced arguments, after each
        // one push a step that short-circuits if not null.
        for (let lc__state = { l: coalesce.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const e: Expr = lc.ptr_value;
          // evaluate argument, directly into result datum
          ExecInitExprRec(e, state_, resv, resnull);
          // if it's not null, skip to end of COALESCE expr
          scratch.opcode = EEOP_JUMP_IF_NOT_NULL;
          scratch.d.jump.jumpdone = -1; // adjust later
          ExprEvalPushStep(state_, scratch);
          adjust_jumps = lappend_int(adjust_jumps, state_.steps_len - 1);
        }
        // No need to add a constant NULL return - we only can get to
        // the end of the expression if a NULL already is being
        // returned.
        // adjust jump targets
        for (let lc__state = { l: adjust_jumps, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const as: ExprEvalStep = ExprEvalStep.at(state_.steps, lc.int_value);
          as.d.jump.jumpdone = state_.steps_len;
        }
        break;
      }
    case T_MinMaxExpr:
      {
        const minmaxexpr: MinMaxExpr = node as any as MinMaxExpr;
        const nelems: number = list_length(minmaxexpr.args);
        let typentry: TypeCacheEntry = null;
        let finfo: FmgrInfo = null;
        let fcinfo: FunctionCallInfoBaseData = null;
        let lc: ListCell = null;
        let off: number = 0;
        // Look up the btree comparison function for the datatype
        typentry = lookup_type_cache(minmaxexpr.minmaxtype, TYPECACHE_CMP_PROC);
        if (typentry.cmp_proc === 0) {
          throw ereport(21, $c, 2248, 'ExecInitExprRec')(errcode(52461700), errmsg("could not identify a comparison function for type %s", format_type_be(minmaxexpr.minmaxtype)));
        }
        // If we enforced permissions checks on index support
        // functions, we'd need to make a check here.  But the index
        // support machinery doesn't do that, and thus neither does
        // this code.
        // Perform function lookup
        finfo = new FmgrInfo();
        fcinfo = callInfo(2);
        fmgr_info(typentry.cmp_proc, finfo);
        finfo.fn_expr = node as any as Node;
        fcinfo.flinfo = finfo;
        fcinfo.context = null;
        fcinfo.resultinfo = null;
        fcinfo.fncollation = minmaxexpr.inputcollid;
        fcinfo.isnull = false;
        fcinfo.nargs = 2;
        scratch.opcode = EEOP_MINMAX;
        // allocate space to store arguments
        scratch.d.minmax.values = newArray<Datum>(nelems, 0);
        scratch.d.minmax.nulls = newArray(nelems, false);
        scratch.d.minmax.nelems = nelems;
        scratch.d.minmax.op = minmaxexpr.op;
        scratch.d.minmax.finfo = finfo;
        scratch.d.minmax.fcinfo_data = fcinfo;
        // evaluate expressions into minmax->values/nulls
        off = 0;
        for (let lc__state = { l: minmaxexpr.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const e: Expr = lc.ptr_value;
          ExecInitExprRec(e, state_, subArr(scratch.d.minmax.values, off), subArr(scratch.d.minmax.nulls, off));
          off++;
        }
        // and push the final comparison
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_SQLValueFunction:
      {
        const svf: SQLValueFunction = node as any as SQLValueFunction;
        scratch.opcode = EEOP_SQLVALUEFUNCTION;
        scratch.d.sqlvaluefunction.svf = svf;
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_XmlExpr:
      {
        const xexpr: XmlExpr = node as any as XmlExpr;
        const nnamed: number = list_length(xexpr.named_args);
        const nargs: number = list_length(xexpr.args);
        let off: number = 0;
        let arg: ListCell = null;
        scratch.opcode = EEOP_XMLEXPR;
        scratch.d.xmlexpr.xexpr = xexpr;
        // allocate space for storing all the arguments
        if (nnamed) {
          scratch.d.xmlexpr.named_argvalue = newArray<Datum>(nnamed, 0);
          scratch.d.xmlexpr.named_argnull = newArray(nnamed, false);
        } else {
          scratch.d.xmlexpr.named_argvalue = null;
          scratch.d.xmlexpr.named_argnull = null;
        }
        if (nargs) {
          scratch.d.xmlexpr.argvalue = newArray<Datum>(nargs, 0);
          scratch.d.xmlexpr.argnull = newArray(nargs, false);
        } else {
          scratch.d.xmlexpr.argvalue = null;
          scratch.d.xmlexpr.argnull = null;
        }
        // prepare argument execution
        off = 0;
        for (let arg__state = { l: xexpr.named_args, i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
          const e: Expr = arg.ptr_value;
          ExecInitExprRec(e, state_, subArr(scratch.d.xmlexpr.named_argvalue, off), subArr(scratch.d.xmlexpr.named_argnull, off));
          off++;
        }
        off = 0;
        for (let arg__state = { l: xexpr.args, i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
          const e: Expr = arg.ptr_value;
          ExecInitExprRec(e, state_, subArr(scratch.d.xmlexpr.argvalue, off), subArr(scratch.d.xmlexpr.argnull, off));
          off++;
        }
        // and evaluate the actual XML expression
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_JsonValueExpr:
      {
        const jve: JsonValueExpr = node as any as JsonValueExpr;
        ExecInitExprRec(jve.raw_expr, state_, resv, resnull);
        ExecInitExprRec(jve.formatted_expr, state_, resv, resnull);
        break;
      }
    case T_JsonConstructorExpr:
      {
        const ctor: JsonConstructorExpr = node as any as JsonConstructorExpr;
        const args: List = ctor.args;
        let lc: ListCell = null;
        const nargs: number = list_length(args);
        let argno: number = 0;
        if (ctor.func) {
          ExecInitExprRec(ctor.func, state_, resv, resnull);
        } else if (ctor.type_ === JSCTOR_JSON_PARSE && !ctor.unique || ctor.type_ === JSCTOR_JSON_SERIALIZE) {
          // Use the value of the first argument as result
          ExecInitExprRec(list_nth_cell(args, 0).ptr_value, state_, resv, resnull);
        } else {
          let jcstate: JsonConstructorExprState = null;
          jcstate = new JsonConstructorExprState();
          scratch.opcode = EEOP_JSON_CONSTRUCTOR;
          scratch.d.json_constructor.jcstate = jcstate;
          jcstate.constructor_ = ctor;
          jcstate.arg_values = newArray<Datum>(nargs, 0);
          jcstate.arg_nulls = newArray(nargs, false);
          jcstate.arg_types = numbers(Uint32Array, nargs);
          jcstate.nargs = nargs;
          for (let lc__state = { l: args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
            const arg: Expr = lc.ptr_value;
            jcstate.arg_types[argno] = exprType(arg as any as Node);
            if ((arg as any as Node).type === T_Const) {
              // Don't evaluate const arguments every round
              const con: Const = arg as any as Const;
              jcstate.arg_values[argno] = con.constvalue;
              jcstate.arg_nulls[argno] = con.constisnull;
            } else {
              ExecInitExprRec(arg, state_, subArr(jcstate.arg_values, argno), subArr(jcstate.arg_nulls, argno));
            }
            argno++;
          }
          // prepare type cache for datum_to_json[b]()
          if (ctor.type_ === JSCTOR_JSON_SCALAR) {
            const is_jsonb: boolean = ctor.returning.format.format_type === JS_FORMAT_JSONB;
            jcstate.arg_type_cache = allocObjs(JsonConstructorExprState_, nargs);
            for (let i: number = 0; i < nargs; i++) {
              const category = [0];
              const outfuncid = [0];
              const typid: Oid = jcstate.arg_types[i];
              json_categorize_type(typid, is_jsonb, category, outfuncid);
              JsonConstructorExprState_.at(jcstate.arg_type_cache, i).outfuncid = outfuncid[0];
              JsonConstructorExprState_.at(jcstate.arg_type_cache, i).category = category[0] | 0;
            }
          }
          ExprEvalPushStep(state_, scratch);
        }
        if (ctor.coercion) {
          const innermost_caseval: Arr<Datum> = state_.innermost_caseval;
          const innermost_isnull: Arr<boolean> = state_.innermost_casenull;
          state_.innermost_caseval = resv;
          state_.innermost_casenull = resnull;
          ExecInitExprRec(ctor.coercion, state_, resv, resnull);
          state_.innermost_caseval = innermost_caseval;
          state_.innermost_casenull = innermost_isnull;
        }
      }
      break;
    case T_JsonIsPredicate:
      {
        const pred: JsonIsPredicate = node as any as JsonIsPredicate;
        ExecInitExprRec(pred.expr as any as Expr, state_, resv, resnull);
        scratch.opcode = EEOP_IS_JSON;
        scratch.d.is_json.pred = pred;
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_JsonExpr:
      {
        const jsexpr: JsonExpr = node as any as JsonExpr;
        // No need to initialize a full JsonExprState For
        // JSON_TABLE(), because the upstream caller tfuncFetchRows()
        // is only interested in the value of formatted_expr.
        if (jsexpr.op === JSON_TABLE_OP) {
          ExecInitExprRec(jsexpr.formatted_expr as any as Expr, state_, resv, resnull);
        } else {
          ExecInitJsonExpr(jsexpr, state_, resv, resnull, scratch);
        }
        break;
      }
    case T_NullTest:
      {
        const ntest: NullTest = node as any as NullTest;
        if (ntest.nulltesttype === IS_NULL) {
          if (ntest.argisrow) {
            scratch.opcode = EEOP_NULLTEST_ROWISNULL;
          } else {
            scratch.opcode = EEOP_NULLTEST_ISNULL;
          }
        } else if (ntest.nulltesttype === IS_NOT_NULL) {
          if (ntest.argisrow) {
            scratch.opcode = EEOP_NULLTEST_ROWISNOTNULL;
          } else {
            scratch.opcode = EEOP_NULLTEST_ISNOTNULL;
          }
        } else {
          throw elog(21, $c, 2527, 'ExecInitExprRec')("unrecognized nulltesttype: %d", ntest.nulltesttype | 0);
        }
        // initialize cache in case it's a row test
        scratch.d.nulltest_row.cacheptr = null;
        // first evaluate argument into result variable
        ExecInitExprRec(ntest.arg, state_, resv, resnull);
        // then push the test of that argument
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_BooleanTest:
      {
        const btest: BooleanTest = node as any as BooleanTest;
        // Evaluate argument, directly into result datum.  That's ok,
        // because resv/resnull is definitely not used anywhere else,
        // and will get overwritten by the below EEOP_BOOLTEST_IS_*
        // step.
        ExecInitExprRec(btest.arg, state_, resv, resnull);
        switch (btest.booltesttype) {
          case IS_TRUE:
            scratch.opcode = EEOP_BOOLTEST_IS_TRUE;
            break;
          case IS_NOT_TRUE:
            scratch.opcode = EEOP_BOOLTEST_IS_NOT_TRUE;
            break;
          case IS_FALSE:
            scratch.opcode = EEOP_BOOLTEST_IS_FALSE;
            break;
          case IS_NOT_FALSE:
            scratch.opcode = EEOP_BOOLTEST_IS_NOT_FALSE;
            break;
          case IS_UNKNOWN:
            // Same as scalar IS NULL test
            scratch.opcode = EEOP_NULLTEST_ISNULL;
            break;
          case IS_NOT_UNKNOWN:
            // Same as scalar IS NOT NULL test
            scratch.opcode = EEOP_NULLTEST_ISNOTNULL;
            break;
          default:
            throw elog(21, $c, 2577, 'ExecInitExprRec')("unrecognized booltesttype: %d", btest.booltesttype | 0);
        }
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_CoerceToDomain:
      {
        const ctest: CoerceToDomain = node as any as CoerceToDomain;
        ExecInitCoerceToDomain(scratch, ctest, state_, resv, resnull);
        break;
      }
    case T_CoerceToDomainValue:
      {
        // Read from location identified by innermost_domainval.  Note
        // that innermost_domainval could be NULL, if we're compiling
        // a standalone domain check rather than one embedded in a
        // larger expression.  In that case we must read from
        // econtext->domainValue_datum.  We'll take care of that by
        // generating a specialized operation.
        if (state_.innermost_domainval === null) {
          scratch.opcode = EEOP_DOMAIN_TESTVAL_EXT;
        } else {
          scratch.opcode = EEOP_DOMAIN_TESTVAL;
          // we share instruction union variant with case testval
          scratch.d.casetest.value = state_.innermost_domainval;
          scratch.d.casetest.isnull = state_.innermost_domainnull;
        }
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_CurrentOfExpr:
      {
        scratch.opcode = EEOP_CURRENTOFEXPR;
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_NextValueExpr:
      {
        const nve: NextValueExpr = node as any as NextValueExpr;
        scratch.opcode = EEOP_NEXTVALUEEXPR;
        scratch.d.nextvalueexpr.seqid = nve.seqid;
        scratch.d.nextvalueexpr.seqtypid = nve.typeId;
        ExprEvalPushStep(state_, scratch);
        break;
      }
    case T_ReturningExpr:
      {
        const rexpr: ReturningExpr = node as any as ReturningExpr;
        let retstep: number = 0;
        // Skip expression evaluation if OLD/NEW row doesn't exist
        scratch.opcode = EEOP_RETURNINGEXPR;
        scratch.d.returningexpr.nullflag = (rexpr.retold ? EEO_FLAG_OLD_IS_NULL : EEO_FLAG_NEW_IS_NULL) & 0xff;
        scratch.d.returningexpr.jumpdone = -1; // set below
        ExprEvalPushStep(state_, scratch);
        retstep = state_.steps_len - 1;
        // Steps to evaluate expression to return
        ExecInitExprRec(rexpr.retexpr, state_, resv, resnull);
        // Jump target used if OLD/NEW row doesn't exist
        ExprEvalStep.at(state_.steps, retstep).d.returningexpr.jumpdone = state_.steps_len;
        // Update ExprState flags
        if (rexpr.retold) {
          state_.flags |= EEO_FLAG_HAS_OLD;
        } else {
          state_.flags |= EEO_FLAG_HAS_NEW;
        }
        break;
      }
    default:
      throw elog(21, $c, 2665, 'ExecInitExprRec')("unrecognized node type: %d", (node as any as Node).type | 0);
      break;
  }
}

/**
 * Add another expression evaluation step to ExprState->steps.
 *
 * Note that this potentially re-allocates es->steps, therefore no pointer
 * into that array may be used while the expression is still being built.
 */
export function ExprEvalPushStep(es: ExprState, s: ExprEvalStep): void {
  const step = new ExprEvalStep(), n = es.steps_len++; step.$set(s);
  if (n === 0) { step.$arr = [step]; step.$idx = 0; es.steps = step; return; }
  const all = es.steps.$arr; step.$arr = all; step.$idx = n; all.push(step);
}

/**
 * Perform setup necessary for the evaluation of a function-like expression,
 * appending argument evaluation steps to the steps list in *state, and
 * setting up *scratch so it is ready to be pushed.
 *
 * *scratch is not pushed here, so that callers may override the opcode,
 * which is useful for function-like cases like DISTINCT.
 */
export function ExecInitFunc(scratch: ExprEvalStep, node: Expr, args: List, funcid: Oid, inputcollid: Oid, state_: ExprState): void {
  const nargs: number = list_length(args);
  let aclresult: AclResult = 0;
  let flinfo: FmgrInfo = null;
  let fcinfo: FunctionCallInfoBaseData = null;
  let argno: number = 0;
  let lc: ListCell = null;
  // Check permission to call function
  aclresult = object_aclcheck(ProcedureRelationId, funcid, GetUserId(), 128n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_FUNCTION, get_func_name(funcid));
  }
  if (object_access_hook) {
    RunFunctionExecuteHook(funcid);
  }
  // Safety check on nargs.  Under normal circumstances this should never
  // fail, as parser should check sooner.  But possibly it might fail if
  // server has been compiled with FUNC_MAX_ARGS smaller than some functions
  // declared in pg_proc?
  if (nargs > FUNC_MAX_ARGS) {
    throw ereport(21, $c, 2727, 'ExecInitFunc')(errcode(50856197), errmsg_plural($("cannot pass more than %d argument to a function"), $("cannot pass more than %d arguments to a function"), 100, 100));
  }
  // Allocate function lookup data and parameter workspace for this call
  scratch.d.func.finfo = new FmgrInfo();
  scratch.d.func.fcinfo_data = allocOf(FunctionCallInfoBaseData, 32 /* args */ + NullableDatum.$size * nargs);
  flinfo = scratch.d.func.finfo;
  fcinfo = scratch.d.func.fcinfo_data;
  // Set up the primary fmgr lookup information
  fmgr_info(funcid, flinfo);
  flinfo.fn_expr = node as any as Node;
  // Initialize function call parameter structure too
  fcinfo.flinfo = flinfo;
  fcinfo.context = null;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = inputcollid;
  fcinfo.isnull = false;
  fcinfo.nargs = toInt16(nargs);
  // Keep extra copies of this info to save an indirection at runtime
  scratch.d.func.fn_addr = flinfo.fn_addr;
  scratch.d.func.nargs = nargs;
  // We only support non-set functions here
  if (flinfo.fn_retset) {
    throw ereport(21, $c, 2754, 'ExecInitFunc')(errcode(1088), errmsg("set-valued function called in context that cannot accept a set"), state_.parent ? executor_errposition(state_.parent.state, exprLocation(node as any as Node)) : 0);
  }
  // Build code to evaluate arguments directly into the fcinfo struct
  argno = 0;
  for (let lc__state = { l: args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const arg: Expr = lc.ptr_value;
    if ((arg as any as Node).type === T_Const) {
      // Don't evaluate const arguments every round; especially
      // interesting for constants in comparisons.
      const con: Const = arg as any as Const;
      fcinfo.args[argno].value = con.constvalue;
      fcinfo.args[argno].isnull = con.constisnull;
    } else {
      ExecInitExprRec(arg, state_, fcinfo.args[argno].value$, fcinfo.args[argno].isnull$);
    }
    argno++;
  }
  // Insert appropriate opcode depending on strictness and stats level
  if (pgstat_track_functions <= flinfo.fn_stats) {
    if (flinfo.fn_strict && nargs > 0) {
      // Choose nargs optimized implementation if available.
      if (nargs === 1) {
        scratch.opcode = EEOP_FUNCEXPR_STRICT_1;
      } else if (nargs === 2) {
        scratch.opcode = EEOP_FUNCEXPR_STRICT_2;
      } else {
        scratch.opcode = EEOP_FUNCEXPR_STRICT;
      }
    } else {
      scratch.opcode = EEOP_FUNCEXPR;
    }
  } else {
    if (flinfo.fn_strict && nargs > 0) {
      scratch.opcode = EEOP_FUNCEXPR_STRICT_FUSAGE;
    } else {
      scratch.opcode = EEOP_FUNCEXPR_FUSAGE;
    }
  }
}

/**
 * Append the steps necessary for the evaluation of a SubPlan node to
 * ExprState->steps.
 *
 * subplan - SubPlan expression to evaluate
 * state - ExprState to whose ->steps to append the necessary operations
 * resv / resnull - where to store the result of the node into
 */
export function ExecInitSubPlanExpr(subplan: SubPlan, state_: ExprState, resv: Arr<Datum>, resnull: Arr<boolean>): void {
  let sstate: SubPlanState = null;
  let pvar: ListCell = null;
  let l: ListCell = null;
  if (state_.parent === null) {
    throw elog(21, $c, 2831, 'ExecInitSubPlanExpr')("SubPlan found with no parent plan");
  }
  // Generate steps to evaluate input arguments for the subplan.
  //
  // We evaluate the argument expressions into resv/resnull, and then use
  // PARAM_SET to update the parameter. We do that, instead of evaluating
  // directly into the param, to avoid depending on the pointer value
  // remaining stable / being included in the generated expression. It's ok
  // to use resv/resnull for multiple params, as each parameter evaluation
  // is immediately followed by an EEOP_PARAM_SET (and thus are saved before
  // they could be overwritten again).
  //
  // Any calculation we have to do can be done in the parent econtext, since
  // the Param values don't need to have per-query lifetime.
  const scratch = new ExprEvalStep();
  for (let l__state = { l1: subplan.parParam, l2: subplan.args, i: 0 } as ForBothState; (l = l__state.l1 !== null && l__state.i < l__state.l1.length ? ListCell.at(l__state.l1.elements, l__state.i) : null, pvar = l__state.l2 !== null && l__state.i < l__state.l2.length ? ListCell.at(l__state.l2.elements, l__state.i) : null, l !== null && pvar !== null); l__state.i++) {
    const paramid: number = l.int_value;
    const arg: Expr = pvar.ptr_value;
    ExecInitExprRec(arg, state_, resv, resnull);
    scratch.opcode = EEOP_PARAM_SET;
    scratch.resvalue = resv;
    scratch.resnull = resnull;
    scratch.d.param.paramid = paramid;
    // paramtype's not actually used, but we might as well fill it
    scratch.d.param.paramtype = exprType(arg as any as Node);
    ExprEvalPushStep(state_, scratch);
  }
  sstate = ExecInitSubPlan(subplan, state_.parent);
  // add SubPlanState nodes to state->parent->subPlan
  state_.parent.subPlan = lappend(state_.parent.subPlan, sstate);
  scratch.opcode = EEOP_SUBPLAN;
  scratch.resvalue = resv;
  scratch.resnull = resnull;
  scratch.d.subplan.sstate = sstate;
  ExprEvalPushStep(state_, scratch);
}

/**
 * Add expression steps performing setup that's needed before any of the
 * main execution of the expression.
 */
export function ExecCreateExprSetupSteps(state_: ExprState, node: Node): void {
  const info = new ExprSetupInfo();
  // Prescan to find out what we need.
  expr_setup_walker(node, info);
  // And generate those steps.
  ExecPushExprSetupSteps(state_, info);
}

/**
 * Add steps performing expression setup as indicated by "info".
 * This is useful when building an ExprState covering more than one expression.
 */
export function ExecPushExprSetupSteps(state_: ExprState, info: ExprSetupInfo): void {
  let lc: ListCell = null;
  const scratch = new ExprEvalStep();
  scratch.resvalue = null;
  scratch.resnull = null;
  // Add steps deforming the ExprState's inner/outer/scan/old/new slots as
  // much as required by any Vars appearing in the expression.
  if (info.last_inner > 0) {
    scratch.opcode = EEOP_INNER_FETCHSOME;
    scratch.d.fetch.last_var = info.last_inner;
    scratch.d.fetch.fixed = false;
    scratch.d.fetch.kind = null;
    scratch.d.fetch.known_desc = null;
    if (ExecComputeSlotInfo(state_, scratch)) {
      ExprEvalPushStep(state_, scratch);
    }
  }
  if (info.last_outer > 0) {
    scratch.opcode = EEOP_OUTER_FETCHSOME;
    scratch.d.fetch.last_var = info.last_outer;
    scratch.d.fetch.fixed = false;
    scratch.d.fetch.kind = null;
    scratch.d.fetch.known_desc = null;
    if (ExecComputeSlotInfo(state_, scratch)) {
      ExprEvalPushStep(state_, scratch);
    }
  }
  if (info.last_scan > 0) {
    scratch.opcode = EEOP_SCAN_FETCHSOME;
    scratch.d.fetch.last_var = info.last_scan;
    scratch.d.fetch.fixed = false;
    scratch.d.fetch.kind = null;
    scratch.d.fetch.known_desc = null;
    if (ExecComputeSlotInfo(state_, scratch)) {
      ExprEvalPushStep(state_, scratch);
    }
  }
  if (info.last_old > 0) {
    scratch.opcode = EEOP_OLD_FETCHSOME;
    scratch.d.fetch.last_var = info.last_old;
    scratch.d.fetch.fixed = false;
    scratch.d.fetch.kind = null;
    scratch.d.fetch.known_desc = null;
    if (ExecComputeSlotInfo(state_, scratch)) {
      ExprEvalPushStep(state_, scratch);
    }
  }
  if (info.last_new > 0) {
    scratch.opcode = EEOP_NEW_FETCHSOME;
    scratch.d.fetch.last_var = info.last_new;
    scratch.d.fetch.fixed = false;
    scratch.d.fetch.kind = null;
    scratch.d.fetch.known_desc = null;
    if (ExecComputeSlotInfo(state_, scratch)) {
      ExprEvalPushStep(state_, scratch);
    }
  }
  // Add steps to execute any MULTIEXPR SubPlans appearing in the
  // expression.  We need to evaluate these before any of the Params
  // referencing their outputs are used, but after we've prepared for any
  // Var references they may contain.  (There cannot be cross-references
  // between MULTIEXPR SubPlans, so we needn't worry about their order.)
  for (let lc__state = { l: info.multiexpr_subplans, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const subplan: SubPlan = lc.ptr_value;
    // The result can be ignored, but we better put it somewhere
    ExecInitSubPlanExpr(subplan, state_, state_.resvalue$, state_.resnull$);
  }
}

/** expr_setup_walker: expression walker for ExecCreateExprSetupSteps */
export function expr_setup_walker(node: Node, info: ExprSetupInfo): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    const variable: Var = node as any as Var;
    const attnum: AttrNumber = variable.varattno;
    switch (variable.varno) {
      case INNER_VAR:
        info.last_inner = toInt16(info.last_inner > attnum ? info.last_inner : attnum);
        break;
      case OUTER_VAR:
        info.last_outer = toInt16(info.last_outer > attnum ? info.last_outer : attnum);
        break;
      // INDEX_VAR is handled by default case
      default:
        switch (variable.varreturningtype) {
          case VAR_RETURNING_DEFAULT:
            info.last_scan = toInt16(info.last_scan > attnum ? info.last_scan : attnum);
            break;
          case VAR_RETURNING_OLD:
            info.last_old = toInt16(info.last_old > attnum ? info.last_old : attnum);
            break;
          case VAR_RETURNING_NEW:
            info.last_new = toInt16(info.last_new > attnum ? info.last_new : attnum);
            break;
        }
        break;
    }
    return false;
  }
  // Collect all MULTIEXPR SubPlans, too
  if (node.type === T_SubPlan) {
    const subplan: SubPlan = node as any as SubPlan;
    if (subplan.subLinkType === MULTIEXPR_SUBLINK) {
      info.multiexpr_subplans = lappend(info.multiexpr_subplans, subplan);
    }
  }
  // Don't examine the arguments or filters of Aggrefs or WindowFuncs,
  // because those do not represent expressions to be evaluated within the
  // calling expression's econtext.  GroupingFunc arguments are never
  // evaluated at all.
  if (node.type === T_Aggref) {
    return false;
  }
  if (node.type === T_WindowFunc) {
    return false;
  }
  if (node.type === T_GroupingFunc) {
    return false;
  }
  return expression_tree_walker_impl(node, expr_setup_walker as any, info);
}

/**
 * Compute additional information for EEOP_*_FETCHSOME ops.
 *
 * The goal is to determine whether a slot is 'fixed', that is, every
 * evaluation of the expression will have the same type of slot, with an
 * equivalent descriptor.
 *
 * EEOP_OLD_FETCHSOME and EEOP_NEW_FETCHSOME are used to process RETURNING, if
 * OLD/NEW columns are referred to explicitly.  In both cases, the tuple
 * descriptor comes from the parent scan node, so we treat them the same as
 * EEOP_SCAN_FETCHSOME.
 *
 * Returns true if the deforming step is required, false otherwise.
 */
export function ExecComputeSlotInfo(state_: ExprState, op: ExprEvalStep): boolean {
  const parent: PlanState = state_.parent;
  let desc: TupleDescData = null;
  let tts_ops: TupleTableSlotOps = null;
  const isfixed = [false];
  const opcode: ExprEvalOp = op.opcode >>> 0;
  if (op.d.fetch.known_desc !== null) {
    desc = op.d.fetch.known_desc;
    tts_ops = op.d.fetch.kind;
    isfixed[0] = op.d.fetch.kind !== null;
  } else if (parent === null) {
    isfixed[0] = false;
  } else if (opcode === EEOP_INNER_FETCHSOME) {
    const is: PlanState = parent.righttree;
    if (parent.inneropsset && !parent.inneropsfixed) {
      isfixed[0] = false;
    } else if (parent.inneropsset && parent.innerops !== null) {
      isfixed[0] = true;
      tts_ops = parent.innerops;
      desc = ExecGetResultType(is);
    } else if (is) {
      tts_ops = ExecGetResultSlotOps(is, isfixed);
      desc = ExecGetResultType(is);
    }
  } else if (opcode === EEOP_OUTER_FETCHSOME) {
    const os: PlanState = parent.lefttree;
    if (parent.outeropsset && !parent.outeropsfixed) {
      isfixed[0] = false;
    } else if (parent.outeropsset && parent.outerops !== null) {
      isfixed[0] = true;
      tts_ops = parent.outerops;
      desc = ExecGetResultType(os);
    } else if (os) {
      tts_ops = ExecGetResultSlotOps(os, isfixed);
      desc = ExecGetResultType(os);
    }
  } else if (opcode === EEOP_SCAN_FETCHSOME || opcode === EEOP_OLD_FETCHSOME || opcode === EEOP_NEW_FETCHSOME) {
    desc = parent.scandesc;
    if (parent.scanops) {
      tts_ops = parent.scanops;
    }
    if (parent.scanopsset) {
      isfixed[0] = parent.scanopsfixed;
    }
  }
  if (isfixed[0] && desc !== null && tts_ops !== null) {
    op.d.fetch.fixed = true;
    op.d.fetch.kind = tts_ops;
    op.d.fetch.known_desc = desc;
  } else {
    op.d.fetch.fixed = false;
    op.d.fetch.kind = null;
    op.d.fetch.known_desc = null;
  }
  // if the slot is known to always virtual we never need to deform
  if (op.d.fetch.fixed && op.d.fetch.kind === TTSOpsVirtual) {
    return false;
  }
  return true;
}

/**
 * Prepare step for the evaluation of a whole-row variable.
 * The caller still has to push the step.
 */
export function ExecInitWholeRowVar(scratch: ExprEvalStep, variable: Var, state_: ExprState): void {
  const parent: PlanState = state_.parent;
  // fill in all but the target
  scratch.opcode = EEOP_WHOLEROW;
  scratch.d.wholerow.var = variable;
  scratch.d.wholerow.first = true;
  scratch.d.wholerow.slow = false;
  scratch.d.wholerow.tupdesc = null; // filled at runtime
  scratch.d.wholerow.junkFilter = null;
  // update ExprState flags if Var refers to OLD/NEW
  if (variable.varreturningtype === VAR_RETURNING_OLD) {
    state_.flags |= EEO_FLAG_HAS_OLD;
  } else if (variable.varreturningtype === VAR_RETURNING_NEW) {
    state_.flags |= EEO_FLAG_HAS_NEW;
  }
  // If the input tuple came from a subquery, it might contain "resjunk"
  // columns (such as GROUP BY or ORDER BY columns), which we don't want to
  // keep in the whole-row result.  We can get rid of such columns by
  // passing the tuple through a JunkFilter --- but to make one, we have to
  // lay our hands on the subquery's targetlist.  Fortunately, there are not
  // very many cases where this can happen, and we can identify all of them
  // by examining our parent PlanState.  We assume this is not an issue in
  // standalone expressions that don't have parent plans.  (Whole-row Vars
  // can occur in such expressions, but they will always be referencing
  // table rows.)
  if (parent) {
    let subplan: PlanState = null;
    switch ((parent as any as Node).type) {
      case T_SubqueryScanState:
        subplan = (parent as any as SubqueryScanState).subplan;
        break;
      case T_CteScanState:
        subplan = (parent as any as CteScanState).cteplanstate;
        break;
      default:
        break;
    }
    if (subplan) {
      let junk_filter_needed: boolean = false;
      let tlist: ListCell = null;
      // Detect whether subplan tlist actually has any junk columns
      for (let tlist__state = { l: subplan.plan.targetlist, i: 0 } as ForEachState; tlist__state.l !== null && tlist__state.i < tlist__state.l.length ? (tlist = ListCell.at(tlist__state.l.elements, tlist__state.i), 1) : (tlist = null, 0); tlist__state.i++) {
        const tle: TargetEntry = tlist.ptr_value;
        if (tle.resjunk) {
          junk_filter_needed = true;
          break;
        }
      }
      // If so, build the junkfilter now
      if (junk_filter_needed) {
        scratch.d.wholerow.junkFilter = ExecInitJunkFilter(subplan.plan.targetlist, ExecInitExtraTupleSlot(parent.state, null, TTSOpsVirtual));
      }
    }
  }
}

/** Prepare evaluation of a SubscriptingRef expression. */
export function ExecInitSubscriptingRef(scratch: ExprEvalStep, sbsref: SubscriptingRef, state_: ExprState, resv: Arr<Datum>, resnull: Arr<boolean>): void {
  let $tmp: Ptr;
  const isAssignment: boolean = sbsref.refassgnexpr !== null;
  const nupper: number = list_length(sbsref.refupperindexpr);
  const nlower: number = list_length(sbsref.reflowerindexpr);
  let sbsroutines: SubscriptRoutines = null;
  let sbsrefstate: SubscriptingRefState = null;
  let ptr$: Mem = null, ptr = 0;
  let adjust_jumps: List = null;
  let lc: ListCell = null;
  let i: number = 0;
  // Look up the subscripting support methods
  sbsroutines = getSubscriptingRoutines(sbsref.refcontainertype, null);
  if (sbsroutines === null) {
    throw ereport(21, $c, 3262, 'ExecInitSubscriptingRef')(errcode(67141764), errmsg("cannot subscript type %s because it does not support subscripting", format_type_be(sbsref.refcontainertype)), state_.parent ? executor_errposition(state_.parent.state, exprLocation(sbsref as any as Node)) : 0);
  }
  // Allocate sbsrefstate, with enough space for per-subscript arrays too
  sbsrefstate = allocOf(SubscriptingRefState, 112 + (nupper + nlower) * 10);
  // Fill constant fields of SubscriptingRefState
  sbsrefstate.isassignment = isAssignment;
  sbsrefstate.numupper = nupper;
  sbsrefstate.numlower = nlower;
  // Set up per-subscript arrays
  ptr$ = memOf($tmp = rawOf(sbsrefstate).$add(112)), ptr = offOf($tmp);
  sbsrefstate.upperindex = arrAt(ptrTo(ptr$, ptr), "datum");
  ptr += nupper * 8;
  sbsrefstate.lowerindex = arrAt(ptrTo(ptr$, ptr), "datum");
  ptr += nlower * 8;
  sbsrefstate.upperprovided = arrAt(ptrTo(ptr$, ptr), "bool");
  ptr += nupper * 1;
  sbsrefstate.lowerprovided = arrAt(ptrTo(ptr$, ptr), "bool");
  ptr += nlower * 1;
  sbsrefstate.upperindexnull = arrAt(ptrTo(ptr$, ptr), "bool");
  ptr += nupper * 1;
  sbsrefstate.lowerindexnull = arrAt(ptrTo(ptr$, ptr), "bool");
  const methods = new SubscriptExecSteps();
  // ptr += nlower * sizeof(bool);
  // Let the container-type-specific code have a chance.  It must fill the
  // "methods" struct with function pointers for us to possibly use in
  // execution steps below; and it can optionally set up some data pointed
  // to by the workspace field.
  sbsroutines.exec_setup(sbsref, sbsrefstate, methods);
  // Evaluate array input.  It's safe to do so into resv/resnull, because we
  // won't use that as target for any of the other subexpressions, and it'll
  // be overwritten by the final EEOP_SBSREF_FETCH/ASSIGN step, which is
  // pushed last.
  ExecInitExprRec(sbsref.refexpr, state_, resv, resnull);
  // If refexpr yields NULL, and the operation should be strict, then result
  // is NULL.  We can implement this with just JUMP_IF_NULL, since we
  // evaluated the array into the desired target location.
  if (!isAssignment && sbsroutines.fetch_strict) {
    scratch.opcode = EEOP_JUMP_IF_NULL;
    scratch.d.jump.jumpdone = -1; // adjust later
    ExprEvalPushStep(state_, scratch);
    adjust_jumps = lappend_int(adjust_jumps, state_.steps_len - 1);
  }
  // Evaluate upper subscripts
  i = 0;
  for (let lc__state = { l: sbsref.refupperindexpr, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const e: Expr = lc.ptr_value;
    // When slicing, individual subscript bounds can be omitted
    if (e === null) {
      sbsrefstate.upperprovided[i] = false;
      sbsrefstate.upperindexnull[i] = true;
    } else {
      sbsrefstate.upperprovided[i] = true;
      // Each subscript is evaluated into appropriate array entry
      ExecInitExprRec(e, state_, subArr(sbsrefstate.upperindex, i), subArr(sbsrefstate.upperindexnull, i));
    }
    i++;
  }
  // Evaluate lower subscripts similarly
  i = 0;
  for (let lc__state = { l: sbsref.reflowerindexpr, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const e: Expr = lc.ptr_value;
    // When slicing, individual subscript bounds can be omitted
    if (e === null) {
      sbsrefstate.lowerprovided[i] = false;
      sbsrefstate.lowerindexnull[i] = true;
    } else {
      sbsrefstate.lowerprovided[i] = true;
      // Each subscript is evaluated into appropriate array entry
      ExecInitExprRec(e, state_, subArr(sbsrefstate.lowerindex, i), subArr(sbsrefstate.lowerindexnull, i));
    }
    i++;
  }
  // SBSREF_SUBSCRIPTS checks and converts all the subscripts at once
  if (methods.sbs_check_subscripts) {
    scratch.opcode = EEOP_SBSREF_SUBSCRIPTS;
    scratch.d.sbsref_subscript.subscriptfunc = methods.sbs_check_subscripts;
    scratch.d.sbsref_subscript.state = sbsrefstate;
    scratch.d.sbsref_subscript.jumpdone = -1; // adjust later
    ExprEvalPushStep(state_, scratch);
    adjust_jumps = lappend_int(adjust_jumps, state_.steps_len - 1);
  }
  if (isAssignment) {
    let save_innermost_caseval: Arr<Datum> = null;
    let save_innermost_casenull: Arr<boolean> = null;
    // Check for unimplemented methods
    if (methods.sbs_assign === null) {
      throw ereport(21, $c, 3390, 'ExecInitSubscriptingRef')(errcode(1088), errmsg("type %s does not support subscripted assignment", format_type_be(sbsref.refcontainertype)));
    }
    // We might have a nested-assignment situation, in which the
    // refassgnexpr is itself a FieldStore or SubscriptingRef that needs
    // to obtain and modify the previous value of the array element or
    // slice being replaced.  If so, we have to extract that value from
    // the array and pass it down via the CaseTestExpr mechanism.  It's
    // safe to reuse the CASE mechanism because there cannot be a CASE
    // between here and where the value would be needed, and an array
    // assignment can't be within a CASE either.  (So saving and restoring
    // innermost_caseval is just paranoia, but let's do it anyway.)
    //
    // Since fetching the old element might be a nontrivial expense, do it
    // only if the argument actually needs it.
    if (isAssignmentIndirectionExpr(sbsref.refassgnexpr)) {
      if (methods.sbs_fetch_old === null) {
        throw ereport(21, $c, 3412, 'ExecInitSubscriptingRef')(errcode(1088), errmsg("type %s does not support subscripted assignment", format_type_be(sbsref.refcontainertype)));
      }
      scratch.opcode = EEOP_SBSREF_OLD;
      scratch.d.sbsref.subscriptfunc = methods.sbs_fetch_old;
      scratch.d.sbsref.state = sbsrefstate;
      ExprEvalPushStep(state_, scratch);
    }
    // SBSREF_OLD puts extracted value into prevvalue/prevnull
    save_innermost_caseval = state_.innermost_caseval;
    save_innermost_casenull = state_.innermost_casenull;
    state_.innermost_caseval = sbsrefstate.prevvalue$;
    state_.innermost_casenull = sbsrefstate.prevnull$;
    // evaluate replacement value into replacevalue/replacenull
    ExecInitExprRec(sbsref.refassgnexpr, state_, sbsrefstate.replacevalue$, sbsrefstate.replacenull$);
    state_.innermost_caseval = save_innermost_caseval;
    state_.innermost_casenull = save_innermost_casenull;
    // and perform the assignment
    scratch.opcode = EEOP_SBSREF_ASSIGN;
    scratch.d.sbsref.subscriptfunc = methods.sbs_assign;
    scratch.d.sbsref.state = sbsrefstate;
    ExprEvalPushStep(state_, scratch);
  } else {
    // array fetch is much simpler
    scratch.opcode = EEOP_SBSREF_FETCH;
    scratch.d.sbsref.subscriptfunc = methods.sbs_fetch;
    scratch.d.sbsref.state = sbsrefstate;
    ExprEvalPushStep(state_, scratch);
  }
  // adjust jump targets
  for (let lc__state = { l: adjust_jumps, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const as: ExprEvalStep = ExprEvalStep.at(state_.steps, lc.int_value);
    if (as.opcode === EEOP_SBSREF_SUBSCRIPTS) {
      as.d.sbsref_subscript.jumpdone = state_.steps_len;
    } else {
      as.d.jump.jumpdone = state_.steps_len;
    }
  }
}

/**
 * Helper for preparing SubscriptingRef expressions for evaluation: is expr
 * a nested FieldStore or SubscriptingRef that needs the old element value
 * passed down?
 *
 * (We could use this in FieldStore too, but in that case passing the old
 * value is so cheap there's no need.)
 *
 * Note: it might seem that this needs to recurse, but in most cases it does
 * not; the CaseTestExpr, if any, will be directly the arg or refexpr of the
 * top-level node.  Nested-assignment situations give rise to expression
 * trees in which each level of assignment has its own CaseTestExpr, and the
 * recursive structure appears within the newvals or refassgnexpr field.
 * There is an exception, though: if the array is an array-of-domain, we will
 * have a CoerceToDomain or RelabelType as the refassgnexpr, and we need to
 * be able to look through that.
 */
export function isAssignmentIndirectionExpr(expr: Expr): boolean {
  if (expr === null) {
    return false; // just paranoia
  }
  if ((expr as any as Node).type === T_FieldStore) {
    const fstore: FieldStore = expr as any as FieldStore;
    if (fstore.arg !== null && (fstore.arg as any as Node).type === T_CaseTestExpr) {
      return true;
    }
  } else if ((expr as any as Node).type === T_SubscriptingRef) {
    const sbsRef: SubscriptingRef = expr as any as SubscriptingRef;
    if (sbsRef.refexpr !== null && (sbsRef.refexpr as any as Node).type === T_CaseTestExpr) {
      return true;
    }
  } else if ((expr as any as Node).type === T_CoerceToDomain) {
    const cd: CoerceToDomain = expr as any as CoerceToDomain;
    return isAssignmentIndirectionExpr(cd.arg);
  } else if ((expr as any as Node).type === T_RelabelType) {
    const r: RelabelType = expr as any as RelabelType;
    return isAssignmentIndirectionExpr(r.arg);
  }
  return false;
}

/** Prepare evaluation of a CoerceToDomain expression. */
export function ExecInitCoerceToDomain(scratch: ExprEvalStep, ctest: CoerceToDomain, state_: ExprState, resv: Arr<Datum>, resnull: Arr<boolean>): void {
  let constraint_ref: DomainConstraintRef = null;
  let domainval: Arr<Datum> = null;
  let domainnull: Arr<boolean> = null;
  let l: ListCell = null;
  let skipjumps: List = null;
  scratch.d.domaincheck.resulttype = ctest.resulttype;
  // we'll allocate workspace only if needed
  scratch.d.domaincheck.checkvalue = null;
  scratch.d.domaincheck.checknull = null;
  scratch.d.domaincheck.escontext = state_.escontext;
  // Evaluate argument - it's fine to directly store it into resv/resnull,
  // if there's constraint failures there'll be errors, otherwise it's what
  // needs to be returned.
  ExecInitExprRec(ctest.arg, state_, resv, resnull);
  // Note: if the argument is of varlena type, it could be a R/W expanded
  // object.  We want to return the R/W pointer as the final result, but we
  // have to pass a R/O pointer as the value to be tested by any functions
  // in check expressions.  We don't bother to emit a MAKE_READONLY step
  // unless there's actually at least one check expression, though.  Until
  // we've tested that, domainval/domainnull are NULL.
  // Collect the constraints associated with the domain.
  //
  // Note: before PG v10 we'd recheck the set of constraints during each
  // evaluation of the expression.  Now we bake them into the ExprState
  // during executor initialization.  That means we don't need typcache.c to
  // provide compiled exprs.
  constraint_ref = new DomainConstraintRef();
  InitDomainConstraintRef(ctest.resulttype, constraint_ref, CurrentMemoryContext, false);
  // Compile code to check each domain constraint.  NOTNULL constraints can
  // just be applied on the resv/resnull value, but for CHECK constraints we
  // need more pushups.
  for (let l__state = { l: constraint_ref.constraints, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const con: DomainConstraintState = l.ptr_value;
    let save_innermost_domainval: Arr<Datum> = null;
    let save_innermost_domainnull: Arr<boolean> = null;
    scratch.d.domaincheck.constraintname = con.name;
    // If this CoerceToDomain is being evaluated softly and its argument,
    // or a constraint checked before this one, has already failed, the
    // result is going to be discarded, so don't check the remaining
    // constraints against it; doing so might throw a hard error or
    // overwrite the saved error.
    if (state_.escontext !== null) {
      const jump = new ExprEvalStep();
      jump.opcode = EEOP_JUMP_IF_NULL;
      jump.resnull = state_.escontext.error_occurred$;
      jump.d.jump.jumpdone = -1; // set below
      skipjumps = lappend_int(skipjumps, state_.steps_len);
      ExprEvalPushStep(state_, jump);
    }
    switch (con.constrainttype) {
      case DOM_CONSTRAINT_NOTNULL:
        scratch.opcode = EEOP_DOMAIN_NOTNULL;
        ExprEvalPushStep(state_, scratch);
        break;
      case DOM_CONSTRAINT_CHECK:
        // Allocate workspace for CHECK output if we didn't yet
        if (scratch.d.domaincheck.checkvalue === null) {
          scratch.d.domaincheck.checkvalue = newArray<Datum>(1, 0);
          scratch.d.domaincheck.checknull = newArray(1, false);
        }
        // If first time through, determine where CoerceToDomainValue
        // nodes should read from.
        if (domainval === null) {
          // Since value might be read multiple times, force to R/O
          // - but only if it could be an expanded datum.
          if (get_typlen(ctest.resulttype) === -1) {
            // Yes, so make output workspace for MAKE_READONLY
            domainval = newArray<Datum>(1, 0);
            domainnull = newArray(1, false);
            const scratch2 = new ExprEvalStep();
            // Emit MAKE_READONLY
            scratch2.opcode = EEOP_MAKE_READONLY;
            scratch2.resvalue = domainval;
            scratch2.resnull = domainnull;
            scratch2.d.make_readonly.value = resv;
            scratch2.d.make_readonly.isnull = resnull;
            ExprEvalPushStep(state_, scratch2);
          } else {
            // No, so it's fine to read from resv/resnull
            domainval = resv;
            domainnull = resnull;
          }
        }
        // Set up value to be returned by CoerceToDomainValue nodes.
        // We must save and restore innermost_domainval/null fields,
        // in case this node is itself within a check expression for
        // another domain.
        save_innermost_domainval = state_.innermost_domainval;
        save_innermost_domainnull = state_.innermost_domainnull;
        state_.innermost_domainval = domainval;
        state_.innermost_domainnull = domainnull;
        // evaluate check expression value
        ExecInitExprRec(con.check_expr, state_, scratch.d.domaincheck.checkvalue, scratch.d.domaincheck.checknull);
        state_.innermost_domainval = save_innermost_domainval;
        state_.innermost_domainnull = save_innermost_domainnull;
        // now test result
        scratch.opcode = EEOP_DOMAIN_CHECK;
        ExprEvalPushStep(state_, scratch);
        break;
      default:
        throw elog(21, $c, 3675, 'ExecInitCoerceToDomain')("unrecognized constraint type: %d", con.constrainttype | 0);
        break;
    }
  }
  // Now that we know where the constraint steps end, fix up the jumps.
  {
    let jumpno: number = 0;
    let jumpno__outerloop: number = 1;
    for (; jumpno__outerloop; jumpno__outerloop = 0) {
      for (let jumpno__state = { l: skipjumps, i: 0 } as ForEachState; jumpno__state.l !== null && jumpno__state.i < jumpno__state.l.length && (jumpno = ListCell.at(jumpno__state.l.elements, jumpno__state.i).int_value, true); jumpno__state.i++) {
        ExprEvalStep.at(state_.steps, jumpno).d.jump.jumpdone = state_.steps_len;
      }
    }
  }
}

/**
 * Build transition/combine function invocations for all aggregate transition
 * / combination function invocations in a grouping sets phase. This has to
 * invoke all sort based transitions in a phase (if doSort is true), all hash
 * based transitions (if doHash is true), or both (both true).
 *
 * The resulting expression will, for each set of transition values, first
 * check for filters, evaluate aggregate input, check that that input is not
 * NULL for a strict transition function, and then finally invoke the
 * transition for each of the concurrently computed grouping sets.
 *
 * If nullcheck is true, the generated code will check for a NULL pointer to
 * the array of AggStatePerGroup, and skip evaluation if so.
 */
export function ExecBuildAggTrans(aggstate: AggState, phase: AggStatePerPhaseData, doSort: boolean, doHash: boolean, nullcheck: boolean): ExprState {
  const state_: ExprState = makeNode(ExprState, T_ExprState);
  const parent: PlanState = aggstate;
  const isCombine: boolean = (aggstate.aggsplit & 0x1) !== 0;
  state_.expr = aggstate as any as Expr;
  state_.parent = parent;
  const scratch = new ExprEvalStep();
  scratch.resvalue = state_.resvalue$;
  scratch.resnull = state_.resnull$;
  const deform = new ExprSetupInfo();
  // First figure out which slots, and how many columns from each, we're
  // going to need.
  for (let transno: number = 0; transno < aggstate.numtrans; transno++) {
    const pertrans: AggStatePerTransData = AggStatePerTransData.at(aggstate.pertrans, transno);
    expr_setup_walker(pertrans.aggref.aggdirectargs as any as Node, deform);
    expr_setup_walker(pertrans.aggref.args as any as Node, deform);
    expr_setup_walker(pertrans.aggref.aggorder as any as Node, deform);
    expr_setup_walker(pertrans.aggref.aggdistinct as any as Node, deform);
    expr_setup_walker(pertrans.aggref.aggfilter as any as Node, deform);
  }
  ExecPushExprSetupSteps(state_, deform);
  // Emit instructions for each transition value / grouping set combination.
  for (let transno: number = 0; transno < aggstate.numtrans; transno++) {
    const pertrans: AggStatePerTransData = AggStatePerTransData.at(aggstate.pertrans, transno);
    const trans_fcinfo: FunctionCallInfoBaseData = pertrans.transfn_fcinfo;
    let adjust_bailout: List = null;
    let strictargs: NullableDatum = null;
    let strictnulls: Arr<boolean> = null;
    let argno: number = 0;
    let bail: ListCell = null;
    // If filter present, emit. Do so before evaluating the input, to
    // avoid potentially unneeded computations, or even worse, unintended
    // side-effects.  When combining, all the necessary filtering has
    // already been done.
    if (pertrans.aggref.aggfilter !== null && !isCombine) {
      // evaluate filter expression
      ExecInitExprRec(pertrans.aggref.aggfilter, state_, state_.resvalue$, state_.resnull$);
      // and jump out if false
      scratch.opcode = EEOP_JUMP_IF_NOT_TRUE;
      scratch.d.jump.jumpdone = -1; // adjust later
      ExprEvalPushStep(state_, scratch);
      adjust_bailout = lappend_int(adjust_bailout, state_.steps_len - 1);
    }
    // Evaluate arguments to aggregate/combine function.
    argno = 0;
    if (isCombine) {
      // Combining two aggregate transition values. Instead of directly
      // coming from a tuple the input is a, potentially deserialized,
      // transition value.
      let source_tle: TargetEntry = null;
      strictargs = NullableDatum.at(firstOf(trans_fcinfo.args), 1);
      source_tle = list_nth_cell(pertrans.aggref.args, 0).ptr_value;
      // deserialfn_oid will be set if we must deserialize the input
      // state before calling the combine function.
      if (pertrans.deserialfn_oid === 0) {
        // Start from 1, since the 0th arg will be the transition
        // value
        ExecInitExprRec(source_tle.expr, state_, trans_fcinfo.args[argno + 1].value$, trans_fcinfo.args[argno + 1].isnull$);
      } else {
        const ds_fcinfo: FunctionCallInfoBaseData = pertrans.deserialfn_fcinfo;
        // evaluate argument
        ExecInitExprRec(source_tle.expr, state_, ds_fcinfo.args[0].value$, ds_fcinfo.args[0].isnull$);
        // Dummy second argument for type-safety reasons
        ds_fcinfo.args[1].value = 0;
        ds_fcinfo.args[1].isnull = false;
        // Don't call a strict deserialization function with NULL
        // input
        if (pertrans.deserialfn.fn_strict) {
          scratch.opcode = EEOP_AGG_STRICT_DESERIALIZE;
        } else {
          scratch.opcode = EEOP_AGG_DESERIALIZE;
        }
        scratch.d.agg_deserialize.fcinfo_data = ds_fcinfo;
        scratch.d.agg_deserialize.jumpnull = -1; // adjust later
        scratch.resvalue = trans_fcinfo.args[argno + 1].value$;
        scratch.resnull = trans_fcinfo.args[argno + 1].isnull$;
        ExprEvalPushStep(state_, scratch);
        // don't add an adjustment unless the function is strict
        if (pertrans.deserialfn.fn_strict) {
          adjust_bailout = lappend_int(adjust_bailout, state_.steps_len - 1);
        }
        // restore normal settings of scratch fields
        scratch.resvalue = state_.resvalue$;
        scratch.resnull = state_.resnull$;
      }
      argno++;
    } else if (!pertrans.aggsortrequired) {
      let arg: ListCell = null;
      // Normal transition function without ORDER BY / DISTINCT or with
      // ORDER BY / DISTINCT but the planner has given us pre-sorted
      // input.
      strictargs = NullableDatum.at(firstOf(trans_fcinfo.args), 1);
      for (let arg__state = { l: pertrans.aggref.args, i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
        const source_tle: TargetEntry = arg.ptr_value;
        // Don't initialize args for any ORDER BY clause that might
        // exist in a presorted aggregate.
        if (argno === pertrans.numTransInputs) {
          break;
        }
        // Start from 1, since the 0th arg will be the transition
        // value
        ExecInitExprRec(source_tle.expr, state_, trans_fcinfo.args[argno + 1].value$, trans_fcinfo.args[argno + 1].isnull$);
        argno++;
      }
    } else if (pertrans.numInputs === 1 && pertrans.numSortCols === 1) {
      // Non-presorted DISTINCT and/or ORDER BY case, with a single
      // input column sorted on a single key.
      const source_tle: TargetEntry = list_nth_cell(pertrans.aggref.args, 0).ptr_value;
      ExecInitExprRec(source_tle.expr, state_, state_.resvalue$, state_.resnull$);
      strictnulls = state_.resnull$;
      argno++;
    } else {
      // Non-presorted DISTINCT and/or ORDER BY case, with multiple
      // input columns or sort keys.
      const values: Arr<Datum> = pertrans.sortslot.tts_values;
      const nulls: Arr<boolean> = pertrans.sortslot.tts_isnull;
      let arg: ListCell = null;
      strictnulls = nulls;
      for (let arg__state = { l: pertrans.aggref.args, i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
        const source_tle: TargetEntry = arg.ptr_value;
        ExecInitExprRec(source_tle.expr, state_, subArr(values, argno), subArr(nulls, argno));
        argno++;
      }
    }
    // For a strict transfn, nothing happens when there's a NULL input; we
    // just keep the prior transValue. This is true for both plain and
    // sorted/distinct aggregates.
    if (trans_fcinfo.flinfo.fn_strict && pertrans.numTransInputs > 0) {
      if (strictnulls) {
        scratch.opcode = EEOP_AGG_STRICT_INPUT_CHECK_NULLS;
      } else if (strictargs !== null && pertrans.numTransInputs === 1) {
        scratch.opcode = EEOP_AGG_STRICT_INPUT_CHECK_ARGS_1;
      } else {
        scratch.opcode = EEOP_AGG_STRICT_INPUT_CHECK_ARGS;
      }
      scratch.d.agg_strict_input_check.nulls = strictnulls;
      scratch.d.agg_strict_input_check.args = strictargs;
      scratch.d.agg_strict_input_check.jumpnull = -1; // adjust later
      scratch.d.agg_strict_input_check.nargs = pertrans.numTransInputs;
      ExprEvalPushStep(state_, scratch);
      adjust_bailout = lappend_int(adjust_bailout, state_.steps_len - 1);
    }
    // Handle DISTINCT aggregates which have pre-sorted input
    if (pertrans.numDistinctCols > 0 && !pertrans.aggsortrequired) {
      if (pertrans.numDistinctCols > 1) {
        scratch.opcode = EEOP_AGG_PRESORTED_DISTINCT_MULTI;
      } else {
        scratch.opcode = EEOP_AGG_PRESORTED_DISTINCT_SINGLE;
      }
      scratch.d.agg_presorted_distinctcheck.pertrans = pertrans;
      scratch.d.agg_presorted_distinctcheck.jumpdistinct = -1; // adjust later
      ExprEvalPushStep(state_, scratch);
      adjust_bailout = lappend_int(adjust_bailout, state_.steps_len - 1);
    }
    // Call transition function (once for each concurrently evaluated
    // grouping set). Do so for both sort and hash based computations, as
    // applicable.
    if (doSort) {
      const processGroupingSets: number = phase.numsets > 1 ? phase.numsets : 1;
      let setoff: number = 0;
      for (let setno: number = 0; setno < processGroupingSets; setno++) {
        ExecBuildAggTransCall(state_, aggstate, scratch, trans_fcinfo, pertrans, transno, setno, setoff, false, nullcheck);
        setoff++;
      }
    }
    if (doHash) {
      const numHashes: number = aggstate.num_hashes;
      let setoff: number = 0;
      // in MIXED mode, there'll be preceding transition values
      if (aggstate.aggstrategy !== AGG_HASHED) {
        setoff = aggstate.maxsets;
      } else {
        setoff = 0;
      }
      for (let setno: number = 0; setno < numHashes; setno++) {
        ExecBuildAggTransCall(state_, aggstate, scratch, trans_fcinfo, pertrans, transno, setno, setoff, true, nullcheck);
        setoff++;
      }
    }
    // adjust early bail out jump target(s)
    for (let bail__state = { l: adjust_bailout, i: 0 } as ForEachState; bail__state.l !== null && bail__state.i < bail__state.l.length ? (bail = ListCell.at(bail__state.l.elements, bail__state.i), 1) : (bail = null, 0); bail__state.i++) {
      const as: ExprEvalStep = ExprEvalStep.at(state_.steps, bail.int_value);
      if (as.opcode === EEOP_JUMP_IF_NOT_TRUE) {
        as.d.jump.jumpdone = state_.steps_len;
      } else if (as.opcode === EEOP_AGG_STRICT_INPUT_CHECK_ARGS || as.opcode === EEOP_AGG_STRICT_INPUT_CHECK_ARGS_1 || as.opcode === EEOP_AGG_STRICT_INPUT_CHECK_NULLS) {
        as.d.agg_strict_input_check.jumpnull = state_.steps_len;
      } else if (as.opcode === EEOP_AGG_STRICT_DESERIALIZE) {
        as.d.agg_deserialize.jumpnull = state_.steps_len;
      } else if (as.opcode === EEOP_AGG_PRESORTED_DISTINCT_SINGLE || as.opcode === EEOP_AGG_PRESORTED_DISTINCT_MULTI) {
        as.d.agg_presorted_distinctcheck.jumpdistinct = state_.steps_len;
      } else {
      }
    }
  }
  scratch.resvalue = null;
  scratch.resnull = null;
  scratch.opcode = EEOP_DONE_NO_RETURN;
  ExprEvalPushStep(state_, scratch);
  ExecReadyExpr(state_);
  return state_;
}

/**
 * Build transition/combine function invocation for a single transition
 * value. This is separated from ExecBuildAggTrans() because there are
 * multiple callsites (hash and sort in some grouping set cases).
 */
export function ExecBuildAggTransCall(state_: ExprState, aggstate: AggState, scratch: ExprEvalStep, fcinfo: FunctionCallInfoBaseData, pertrans: AggStatePerTransData, transno: number, setno: number, setoff: number, ishash: boolean, nullcheck: boolean): void {
  let aggcontext: ExprContext = null;
  let adjust_jumpnull: number = -1;
  if (ishash) {
    aggcontext = aggstate.hashcontext;
  } else {
    aggcontext = aggstate.aggcontexts[setno];
  }
  // add check for NULL pointer?
  if (nullcheck) {
    scratch.opcode = EEOP_AGG_PLAIN_PERGROUP_NULLCHECK;
    scratch.d.agg_plain_pergroup_nullcheck.setoff = setoff;
    // adjust later
    scratch.d.agg_plain_pergroup_nullcheck.jumpnull = -1;
    ExprEvalPushStep(state_, scratch);
    adjust_jumpnull = state_.steps_len - 1;
  }
  // Determine appropriate transition implementation.
  //
  // For non-ordered aggregates and ORDER BY / DISTINCT aggregates with
  // presorted input:
  //
  // If the initial value for the transition state doesn't exist in the
  // pg_aggregate table then we will let the first non-NULL value returned
  // from the outer procNode become the initial value. (This is useful for
  // aggregates like max() and min().) The noTransValue flag signals that we
  // need to do so. If true, generate a
  // EEOP_AGG_INIT_STRICT_PLAIN_TRANS{,_BYVAL} step. This step also needs to
  // do the work described next:
  //
  // If the function is strict, but does have an initial value, choose
  // EEOP_AGG_STRICT_PLAIN_TRANS{,_BYVAL}, which skips the transition
  // function if the transition value has become NULL (because a previous
  // transition function returned NULL). This step also needs to do the work
  // described next:
  //
  // Otherwise we call EEOP_AGG_PLAIN_TRANS{,_BYVAL}, which does not have to
  // perform either of the above checks.
  //
  // Having steps with overlapping responsibilities is not nice, but
  // aggregations are very performance sensitive, making this worthwhile.
  //
  // For ordered aggregates:
  //
  // Only need to choose between the faster path for a single ordered
  // column, and the one between multiple columns. Checking strictness etc
  // is done when finalizing the aggregate. See
  // process_ordered_aggregate_{single, multi} and
  // advance_transition_function.
  if (!pertrans.aggsortrequired) {
    if (pertrans.transtypeByVal) {
      if (fcinfo.flinfo.fn_strict && pertrans.initValueIsNull) {
        scratch.opcode = EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYVAL;
      } else if (fcinfo.flinfo.fn_strict) {
        scratch.opcode = EEOP_AGG_PLAIN_TRANS_STRICT_BYVAL;
      } else {
        scratch.opcode = EEOP_AGG_PLAIN_TRANS_BYVAL;
      }
    } else {
      if (fcinfo.flinfo.fn_strict && pertrans.initValueIsNull) {
        scratch.opcode = EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYREF;
      } else if (fcinfo.flinfo.fn_strict) {
        scratch.opcode = EEOP_AGG_PLAIN_TRANS_STRICT_BYREF;
      } else {
        scratch.opcode = EEOP_AGG_PLAIN_TRANS_BYREF;
      }
    }
  } else if (pertrans.numInputs === 1 && pertrans.numSortCols === 1) {
    scratch.opcode = EEOP_AGG_ORDERED_TRANS_DATUM;
  } else {
    scratch.opcode = EEOP_AGG_ORDERED_TRANS_TUPLE;
  }
  scratch.d.agg_trans.pertrans = pertrans;
  scratch.d.agg_trans.setno = setno;
  scratch.d.agg_trans.setoff = setoff;
  scratch.d.agg_trans.transno = transno;
  scratch.d.agg_trans.aggcontext = aggcontext;
  ExprEvalPushStep(state_, scratch);
  // fix up jumpnull
  if (adjust_jumpnull !== -1) {
    const as: ExprEvalStep = ExprEvalStep.at(state_.steps, adjust_jumpnull);
    as.d.agg_plain_pergroup_nullcheck.jumpnull = state_.steps_len;
  }
}

/**
 * Build an ExprState that calls the given hash function(s) on the attnums
 * given by 'keyColIdx' .  When numCols > 1, the hash values returned by each
 * hash function are combined to produce a single hash value.
 *
 * desc: tuple descriptor for the to-be-hashed columns
 * ops: TupleTableSlotOps to use for the give TupleDesc
 * hashfunctions: FmgrInfos for each hash function to call, one per numCols.
 * These are used directly in the returned ExprState so must remain allocated.
 * collations: collation to use when calling the hash function.
 * numCols: array length of hashfunctions, collations and keyColIdx.
 * parent: PlanState node that the resulting ExprState will be evaluated at
 * init_value: Normally 0, but can be set to other values to seed the hash
 * with.  Non-zero is marginally slower, so best to only use if it's provably
 * worthwhile.
 */
export function ExecBuildHash32FromAttrs(desc: TupleDescData, ops: TupleTableSlotOps, hashfunctions: FmgrInfo, collations: Arr<Oid>, numCols: number, keyColIdx: Arr<AttrNumber>, parent: PlanState, init_value: number): ExprState {
  const state_: ExprState = makeNode(ExprState, T_ExprState);
  let iresult: NullableDatum = null;
  let opcode: number = 0;
  let last_attnum: AttrNumber = 0;
  state_.parent = parent;
  // Make a place to store intermediate hash values between subsequent
  // hashing of individual columns.  We only need this if there is more than
  // one column to hash or an initial value plus one column.
  if (BigInt.asIntN(64, BigInt(numCols) + BigInt(init_value !== 0)) > 1n) {
    iresult = new NullableDatum();
  }
  // find the highest attnum so we deform the tuple to that point
  for (let i: number = 0; i < numCols; i++) {
    last_attnum = toInt16(last_attnum > keyColIdx[i] ? last_attnum : keyColIdx[i]);
  }
  const scratch = new ExprEvalStep();
  scratch.opcode = EEOP_INNER_FETCHSOME;
  scratch.d.fetch.last_var = last_attnum;
  scratch.d.fetch.fixed = false;
  scratch.d.fetch.kind = ops;
  scratch.d.fetch.known_desc = desc;
  if (ExecComputeSlotInfo(state_, scratch)) {
    ExprEvalPushStep(state_, scratch);
  }
  if (init_value === 0) {
    // No initial value, so we can assign the result of the hash function
    // for the first attribute without having to concern ourselves with
    // combining the result with any initial value.
    opcode = EEOP_HASHDATUM_FIRST;
  } else {
    // Set up operation to set the initial value.  Normally we store this
    // in the intermediate hash value location, but if there are no
    // columns to hash, store it in the ExprState's result field.
    scratch.opcode = EEOP_HASHDATUM_SET_INITVAL;
    scratch.d.hashdatum_initvalue.init_value = UInt32GetDatum(init_value);
    scratch.resvalue = numCols > 0 ? iresult.value$ : state_.resvalue$;
    scratch.resnull = numCols > 0 ? iresult.isnull$ : state_.resnull$;
    ExprEvalPushStep(state_, scratch);
    // When using an initial value use the NEXT32 ops as the FIRST ops
    // would overwrite the stored initial value.
    opcode = EEOP_HASHDATUM_NEXT32;
  }
  for (let i: number = 0; i < numCols; i++) {
    let finfo: FmgrInfo = null;
    let fcinfo: FunctionCallInfoBaseData = null;
    const inputcollid: Oid = collations[i];
    const attnum: AttrNumber = toInt16(keyColIdx[i] - 1);
    finfo = FmgrInfo.at(hashfunctions, i);
    fcinfo = callInfo(1);
    // Initialize function call parameter structure too
    fcinfo.flinfo = finfo;
    fcinfo.context = null;
    fcinfo.resultinfo = null;
    fcinfo.fncollation = inputcollid;
    fcinfo.isnull = false;
    fcinfo.nargs = 1;
    // Fetch inner Var for this attnum and store it in the 1st arg of the
    // hash func.
    scratch.opcode = EEOP_INNER_VAR;
    scratch.resvalue = fcinfo.args[0].value$;
    scratch.resnull = fcinfo.args[0].isnull$;
    scratch.d.var.attnum = attnum;
    scratch.d.var.vartype = TupleDescAttr(desc, attnum).atttypid;
    scratch.d.var.varreturningtype = VAR_RETURNING_DEFAULT;
    ExprEvalPushStep(state_, scratch);
    // Call the hash function
    scratch.opcode = opcode;
    if (i === numCols - 1) {
      // The result for hashing the final column is stored in the
      // ExprState.
      scratch.resvalue = state_.resvalue$;
      scratch.resnull = state_.resnull$;
    } else {
      // intermediate values are stored in an intermediate result
      scratch.resvalue = iresult.value$;
      scratch.resnull = iresult.isnull$;
    }
    // NEXT32 opcodes need to look at the intermediate result.  We might
    // as well just set this for all ops.  FIRSTs won't look at it.
    scratch.d.hashdatum.iresult = iresult;
    scratch.d.hashdatum.finfo = finfo;
    scratch.d.hashdatum.fcinfo_data = fcinfo;
    scratch.d.hashdatum.fn_addr = finfo.fn_addr;
    scratch.d.hashdatum.jumpdone = -1;
    ExprEvalPushStep(state_, scratch);
    // subsequent attnums must be combined with the previous
    opcode = EEOP_HASHDATUM_NEXT32;
  }
  scratch.resvalue = null;
  scratch.resnull = null;
  scratch.opcode = EEOP_DONE_RETURN;
  ExprEvalPushStep(state_, scratch);
  ExecReadyExpr(state_);
  return state_;
}

/**
 * Build an ExprState that calls the given hash function(s) on the given
 * 'hash_exprs'.  When multiple expressions are present, the hash values
 * returned by each hash function are combined to produce a single hash value.
 *
 * If any hash_expr yields NULL and the corresponding hash operator is strict,
 * the created ExprState will return NULL.  (If the operator is not strict,
 * we treat NULL values as having a hash value of zero.  The hash functions
 * themselves are always treated as strict.)
 *
 * desc: tuple descriptor for the to-be-hashed expressions
 * ops: TupleTableSlotOps for the TupleDesc
 * hashfunc_oids: Oid for each hash function to call, one for each 'hash_expr'
 * collations: collation to use when calling the hash function
 * hash_exprs: list of expressions to hash the value of
 * opstrict: strictness flag for each hash function's comparison operator
 * parent: PlanState node that the 'hash_exprs' will be evaluated at
 * init_value: Normally 0, but can be set to other values to seed the hash
 * with some other value.  Using non-zero is slightly less efficient but can
 * be useful.
 */
export function ExecBuildHash32Expr(desc: TupleDescData, ops: TupleTableSlotOps, hashfunc_oids: Arr<Oid>, collations: List, hash_exprs: List, opstrict: Arr<boolean>, parent: PlanState, init_value: number): ExprState {
  const state_: ExprState = makeNode(ExprState, T_ExprState);
  let iresult: NullableDatum = null;
  let adjust_jumps: List = null;
  let lc: ListCell = null;
  let lc2: ListCell = null;
  let strict_opcode: number = 0;
  let opcode: number = 0;
  const num_exprs: number = list_length(hash_exprs);
  state_.parent = parent;
  // Insert setup steps as needed.
  ExecCreateExprSetupSteps(state_, hash_exprs as any as Node);
  // Make a place to store intermediate hash values between subsequent
  // hashing of individual expressions.  We only need this if there is more
  // than one expression to hash or an initial value plus one expression.
  if (BigInt.asIntN(64, BigInt(num_exprs) + BigInt(init_value !== 0)) > 1n) {
    iresult = new NullableDatum();
  }
  const scratch = new ExprEvalStep();
  if (init_value === 0) {
    // No initial value, so we can assign the result of the hash function
    // for the first hash_expr without having to concern ourselves with
    // combining the result with any initial value.
    strict_opcode = EEOP_HASHDATUM_FIRST_STRICT;
    opcode = EEOP_HASHDATUM_FIRST;
  } else {
    // Set up operation to set the initial value.  Normally we store this
    // in the intermediate hash value location, but if there are no exprs
    // to hash, store it in the ExprState's result field.
    scratch.opcode = EEOP_HASHDATUM_SET_INITVAL;
    scratch.d.hashdatum_initvalue.init_value = UInt32GetDatum(init_value);
    scratch.resvalue = num_exprs > 0 ? iresult.value$ : state_.resvalue$;
    scratch.resnull = num_exprs > 0 ? iresult.isnull$ : state_.resnull$;
    ExprEvalPushStep(state_, scratch);
    // When using an initial value use the NEXT32/NEXT32_STRICT ops as the
    // FIRST/FIRST_STRICT ops would overwrite the stored initial value.
    strict_opcode = EEOP_HASHDATUM_NEXT32_STRICT;
    opcode = EEOP_HASHDATUM_NEXT32;
  }
  for (let lc__state = { l1: hash_exprs, l2: collations, i: 0 } as ForBothState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, lc2 = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, lc !== null && lc2 !== null); lc__state.i++) {
    const expr: Expr = lc.ptr_value;
    let finfo: FmgrInfo = null;
    let fcinfo: FunctionCallInfoBaseData = null;
    const i: number = lc__state.i;
    let funcid: Oid = 0;
    const inputcollid: Oid = lc2.oid_value;
    funcid = hashfunc_oids[i];
    // Allocate hash function lookup data.
    finfo = new FmgrInfo();
    fcinfo = callInfo(1);
    fmgr_info(funcid, finfo);
    // Build the steps to evaluate the hash function's argument, placing
    // the value in the 0th argument of the hash func.
    ExecInitExprRec(expr, state_, fcinfo.args[0].value$, fcinfo.args[0].isnull$);
    if (i === num_exprs - 1) {
      // the result for hashing the final expr is stored in the state
      scratch.resvalue = state_.resvalue$;
      scratch.resnull = state_.resnull$;
    } else {
      // intermediate values are stored in an intermediate result
      scratch.resvalue = iresult.value$;
      scratch.resnull = iresult.isnull$;
    }
    // NEXT32 opcodes need to look at the intermediate result.  We might
    // as well just set this for all ops.  FIRSTs won't look at it.
    scratch.d.hashdatum.iresult = iresult;
    // Initialize function call parameter structure too
    fcinfo.flinfo = finfo;
    fcinfo.context = null;
    fcinfo.resultinfo = null;
    fcinfo.fncollation = inputcollid;
    fcinfo.isnull = false;
    fcinfo.nargs = 1;
    scratch.d.hashdatum.finfo = finfo;
    scratch.d.hashdatum.fcinfo_data = fcinfo;
    scratch.d.hashdatum.fn_addr = finfo.fn_addr;
    scratch.opcode = opstrict[i] ? strict_opcode : opcode;
    scratch.d.hashdatum.jumpdone = -1;
    ExprEvalPushStep(state_, scratch);
    adjust_jumps = lappend_int(adjust_jumps, state_.steps_len - 1);
    // For subsequent keys we must combine the hash value with the
    // previous hashes.
    strict_opcode = EEOP_HASHDATUM_NEXT32_STRICT;
    opcode = EEOP_HASHDATUM_NEXT32;
  }
  // adjust jump targets
  for (let lc__state = { l: adjust_jumps, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const as: ExprEvalStep = ExprEvalStep.at(state_.steps, lc.int_value);
    as.d.hashdatum.jumpdone = state_.steps_len;
  }
  scratch.resvalue = null;
  scratch.resnull = null;
  scratch.opcode = EEOP_DONE_RETURN;
  ExprEvalPushStep(state_, scratch);
  ExecReadyExpr(state_);
  return state_;
}

/**
 * Build equality expression that can be evaluated using ExecQual(), returning
 * true if the expression context's inner/outer tuple are NOT DISTINCT. I.e
 * two nulls match, a null and a not-null don't match.
 *
 * desc: tuple descriptor of the to-be-compared tuples
 * numCols: the number of attributes to be examined
 * keyColIdx: array of attribute column numbers
 * eqFunctions: array of function oids of the equality functions to use
 * parent: parent executor node
 */
export function ExecBuildGroupingEqual(ldesc: TupleDescData, rdesc: TupleDescData, lops: TupleTableSlotOps, rops: TupleTableSlotOps, numCols: number, keyColIdx: Arr<AttrNumber>, eqfunctions: Arr<Oid>, collations: Arr<Oid>, parent: PlanState): ExprState {
  const state_: ExprState = makeNode(ExprState, T_ExprState);
  let maxatt: number = -1;
  let adjust_jumps: List = null;
  let lc: ListCell = null;
  // When no columns are actually compared, the result's always true. See
  // special case in ExecQual().
  if (numCols === 0) {
    return null;
  }
  state_.expr = null;
  state_.flags = EEO_FLAG_IS_QUAL;
  state_.parent = parent;
  const scratch = new ExprEvalStep();
  scratch.resvalue = state_.resvalue$;
  scratch.resnull = state_.resnull$;
  // compute max needed attribute
  for (let natt: number = 0; natt < numCols; natt++) {
    const attno: number = keyColIdx[natt];
    if (attno > maxatt) {
      maxatt = attno;
    }
  }
  // push deform steps
  scratch.opcode = EEOP_INNER_FETCHSOME;
  scratch.d.fetch.last_var = maxatt;
  scratch.d.fetch.fixed = false;
  scratch.d.fetch.known_desc = ldesc;
  scratch.d.fetch.kind = lops;
  if (ExecComputeSlotInfo(state_, scratch)) {
    ExprEvalPushStep(state_, scratch);
  }
  scratch.opcode = EEOP_OUTER_FETCHSOME;
  scratch.d.fetch.last_var = maxatt;
  scratch.d.fetch.fixed = false;
  scratch.d.fetch.known_desc = rdesc;
  scratch.d.fetch.kind = rops;
  if (ExecComputeSlotInfo(state_, scratch)) {
    ExprEvalPushStep(state_, scratch);
  }
  // Start comparing at the last field (least significant sort key). That's
  // the most likely to be different if we are dealing with sorted input.
  for (let natt: number = numCols; --natt >= 0; ) {
    const attno: number = keyColIdx[natt];
    const latt: FormData_pg_attribute = TupleDescAttr(ldesc, attno - 1);
    const ratt: FormData_pg_attribute = TupleDescAttr(rdesc, attno - 1);
    const foid: Oid = eqfunctions[natt];
    const collid: Oid = collations[natt];
    let finfo: FmgrInfo = null;
    let fcinfo: FunctionCallInfoBaseData = null;
    let aclresult: AclResult = 0;
    // Check permission to call function
    aclresult = object_aclcheck(ProcedureRelationId, foid, GetUserId(), 128n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_FUNCTION, get_func_name(foid));
    }
    if (object_access_hook) {
      RunFunctionExecuteHook(foid);
    }
    // Set up the primary fmgr lookup information
    finfo = new FmgrInfo();
    fcinfo = callInfo(2);
    fmgr_info(foid, finfo);
    finfo.fn_expr = null;
    fcinfo.flinfo = finfo;
    fcinfo.context = null;
    fcinfo.resultinfo = null;
    fcinfo.fncollation = collid;
    fcinfo.isnull = false;
    fcinfo.nargs = 2;
    // left arg
    scratch.opcode = EEOP_INNER_VAR;
    scratch.d.var.attnum = attno - 1;
    scratch.d.var.vartype = latt.atttypid;
    scratch.d.var.varreturningtype = VAR_RETURNING_DEFAULT;
    scratch.resvalue = fcinfo.args[0].value$;
    scratch.resnull = fcinfo.args[0].isnull$;
    ExprEvalPushStep(state_, scratch);
    // right arg
    scratch.opcode = EEOP_OUTER_VAR;
    scratch.d.var.attnum = attno - 1;
    scratch.d.var.vartype = ratt.atttypid;
    scratch.d.var.varreturningtype = VAR_RETURNING_DEFAULT;
    scratch.resvalue = fcinfo.args[1].value$;
    scratch.resnull = fcinfo.args[1].isnull$;
    ExprEvalPushStep(state_, scratch);
    // evaluate distinctness
    scratch.opcode = EEOP_NOT_DISTINCT;
    scratch.d.func.finfo = finfo;
    scratch.d.func.fcinfo_data = fcinfo;
    scratch.d.func.fn_addr = finfo.fn_addr;
    scratch.d.func.nargs = 2;
    scratch.resvalue = state_.resvalue$;
    scratch.resnull = state_.resnull$;
    ExprEvalPushStep(state_, scratch);
    // then emit EEOP_QUAL to detect if result is false (or null)
    scratch.opcode = EEOP_QUAL;
    scratch.d.qualexpr.jumpdone = -1;
    scratch.resvalue = state_.resvalue$;
    scratch.resnull = state_.resnull$;
    ExprEvalPushStep(state_, scratch);
    adjust_jumps = lappend_int(adjust_jumps, state_.steps_len - 1);
  }
  // adjust jump targets
  for (let lc__state = { l: adjust_jumps, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const as: ExprEvalStep = ExprEvalStep.at(state_.steps, lc.int_value);
    as.d.qualexpr.jumpdone = state_.steps_len;
  }
  scratch.resvalue = null;
  scratch.resnull = null;
  scratch.opcode = EEOP_DONE_RETURN;
  ExprEvalPushStep(state_, scratch);
  ExecReadyExpr(state_);
  return state_;
}

/**
 * Build equality expression that can be evaluated using ExecQual(), returning
 * true if the expression context's inner/outer tuples are equal.  Datums in
 * the inner/outer slots are assumed to be in the same order and quantity as
 * the 'eqfunctions' parameter.  NULLs are treated as equal.
 *
 * desc: tuple descriptor of the to-be-compared tuples
 * lops: the slot ops for the inner tuple slots
 * rops: the slot ops for the outer tuple slots
 * eqFunctions: array of function oids of the equality functions to use
 * this must be the same length as the 'param_exprs' list.
 * collations: collation Oids to use for equality comparison. Must be the
 * same length as the 'param_exprs' list.
 * parent: parent executor node
 */
export function ExecBuildParamSetEqual(desc: TupleDescData, lops: TupleTableSlotOps, rops: TupleTableSlotOps, eqfunctions: Arr<Oid>, collations: Arr<Oid>, param_exprs: List, parent: PlanState): ExprState {
  const state_: ExprState = makeNode(ExprState, T_ExprState);
  const maxatt: number = list_length(param_exprs);
  let adjust_jumps: List = null;
  let lc: ListCell = null;
  state_.expr = null;
  state_.flags = EEO_FLAG_IS_QUAL;
  state_.parent = parent;
  const scratch = new ExprEvalStep();
  scratch.resvalue = state_.resvalue$;
  scratch.resnull = state_.resnull$;
  // push deform steps
  scratch.opcode = EEOP_INNER_FETCHSOME;
  scratch.d.fetch.last_var = maxatt;
  scratch.d.fetch.fixed = false;
  scratch.d.fetch.known_desc = desc;
  scratch.d.fetch.kind = lops;
  if (ExecComputeSlotInfo(state_, scratch)) {
    ExprEvalPushStep(state_, scratch);
  }
  scratch.opcode = EEOP_OUTER_FETCHSOME;
  scratch.d.fetch.last_var = maxatt;
  scratch.d.fetch.fixed = false;
  scratch.d.fetch.known_desc = desc;
  scratch.d.fetch.kind = rops;
  if (ExecComputeSlotInfo(state_, scratch)) {
    ExprEvalPushStep(state_, scratch);
  }
  for (let attno: number = 0; attno < maxatt; attno++) {
    const att: FormData_pg_attribute = TupleDescAttr(desc, attno);
    const foid: Oid = eqfunctions[attno];
    const collid: Oid = collations[attno];
    let finfo: FmgrInfo = null;
    let fcinfo: FunctionCallInfoBaseData = null;
    let aclresult: AclResult = 0;
    // Check permission to call function
    aclresult = object_aclcheck(ProcedureRelationId, foid, GetUserId(), 128n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_FUNCTION, get_func_name(foid));
    }
    if (object_access_hook) {
      RunFunctionExecuteHook(foid);
    }
    // Set up the primary fmgr lookup information
    finfo = new FmgrInfo();
    fcinfo = callInfo(2);
    fmgr_info(foid, finfo);
    finfo.fn_expr = null;
    fcinfo.flinfo = finfo;
    fcinfo.context = null;
    fcinfo.resultinfo = null;
    fcinfo.fncollation = collid;
    fcinfo.isnull = false;
    fcinfo.nargs = 2;
    // left arg
    scratch.opcode = EEOP_INNER_VAR;
    scratch.d.var.attnum = attno;
    scratch.d.var.vartype = att.atttypid;
    scratch.d.var.varreturningtype = VAR_RETURNING_DEFAULT;
    scratch.resvalue = fcinfo.args[0].value$;
    scratch.resnull = fcinfo.args[0].isnull$;
    ExprEvalPushStep(state_, scratch);
    // right arg
    scratch.opcode = EEOP_OUTER_VAR;
    scratch.d.var.attnum = attno;
    scratch.d.var.vartype = att.atttypid;
    scratch.d.var.varreturningtype = VAR_RETURNING_DEFAULT;
    scratch.resvalue = fcinfo.args[1].value$;
    scratch.resnull = fcinfo.args[1].isnull$;
    ExprEvalPushStep(state_, scratch);
    // evaluate distinctness
    scratch.opcode = EEOP_NOT_DISTINCT;
    scratch.d.func.finfo = finfo;
    scratch.d.func.fcinfo_data = fcinfo;
    scratch.d.func.fn_addr = finfo.fn_addr;
    scratch.d.func.nargs = 2;
    scratch.resvalue = state_.resvalue$;
    scratch.resnull = state_.resnull$;
    ExprEvalPushStep(state_, scratch);
    // then emit EEOP_QUAL to detect if result is false (or null)
    scratch.opcode = EEOP_QUAL;
    scratch.d.qualexpr.jumpdone = -1;
    scratch.resvalue = state_.resvalue$;
    scratch.resnull = state_.resnull$;
    ExprEvalPushStep(state_, scratch);
    adjust_jumps = lappend_int(adjust_jumps, state_.steps_len - 1);
  }
  // adjust jump targets
  for (let lc__state = { l: adjust_jumps, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const as: ExprEvalStep = ExprEvalStep.at(state_.steps, lc.int_value);
    as.d.qualexpr.jumpdone = state_.steps_len;
  }
  scratch.resvalue = null;
  scratch.resnull = null;
  scratch.opcode = EEOP_DONE_RETURN;
  ExprEvalPushStep(state_, scratch);
  ExecReadyExpr(state_);
  return state_;
}

/** Push steps to evaluate a JsonExpr and its various subsidiary expressions. */
export function ExecInitJsonExpr(jsexpr: JsonExpr, state_: ExprState, resv: Arr<Datum>, resnull: Arr<boolean>, scratch: ExprEvalStep): void {
  const jsestate: JsonExprState = new JsonExprState();
  let argexprlc: ListCell = null;
  let argnamelc: ListCell = null;
  let jumps_return_null: List = null;
  let jumps_to_end: List = null;
  let lc: ListCell = null;
  let escontext: ErrorSaveContext = null;
  const returning_domain: boolean = get_typtype(jsexpr.returning.typid) === TYPTYPE_DOMAIN;
  jsestate.jsexpr = jsexpr;
  // Evaluate formatted_expr storing the result into
  // jsestate->formatted_expr.
  ExecInitExprRec(jsexpr.formatted_expr as any as Expr, state_, jsestate.formatted_expr.value$, jsestate.formatted_expr.isnull$);
  // JUMP to return NULL if formatted_expr evaluates to NULL
  jumps_return_null = lappend_int(jumps_return_null, state_.steps_len);
  scratch.opcode = EEOP_JUMP_IF_NULL;
  scratch.resnull = jsestate.formatted_expr.isnull$;
  scratch.d.jump.jumpdone = -1; // set below
  ExprEvalPushStep(state_, scratch);
  // Evaluate pathspec expression storing the result into
  // jsestate->pathspec.
  ExecInitExprRec(jsexpr.path_spec as any as Expr, state_, jsestate.pathspec.value$, jsestate.pathspec.isnull$);
  // JUMP to return NULL if path_spec evaluates to NULL
  jumps_return_null = lappend_int(jumps_return_null, state_.steps_len);
  scratch.opcode = EEOP_JUMP_IF_NULL;
  scratch.resnull = jsestate.pathspec.isnull$;
  scratch.d.jump.jumpdone = -1; // set below
  ExprEvalPushStep(state_, scratch);
  // Steps to compute PASSING args.
  jsestate.args = null;
  for (let argexprlc__state = { l1: jsexpr.passing_values, l2: jsexpr.passing_names, i: 0 } as ForBothState; (argexprlc = argexprlc__state.l1 !== null && argexprlc__state.i < argexprlc__state.l1.length ? ListCell.at(argexprlc__state.l1.elements, argexprlc__state.i) : null, argnamelc = argexprlc__state.l2 !== null && argexprlc__state.i < argexprlc__state.l2.length ? ListCell.at(argexprlc__state.l2.elements, argexprlc__state.i) : null, argexprlc !== null && argnamelc !== null); argexprlc__state.i++) {
    const argexpr: Expr = argexprlc.ptr_value;
    const argname: String = argnamelc.ptr_value;
    const var_: JsonPathVariable = new JsonPathVariable();
    var_.name = argname.sval;
    var_.namelen = strlen(var_.name) | 0;
    var_.typid = exprType(argexpr as any as Node);
    var_.typmod = exprTypmod(argexpr as any as Node);
    ExecInitExprRec(argexpr, state_, var_.value$, var_.isnull$);
    jsestate.args = lappend(jsestate.args, var_);
  }
  // Adjust jump target addresses of JUMPs that we added above to point to
  // the EEOP_JSONEXPR_PATH step.  That step itself handles the case where
  // either formatted_expr or pathspec is NULL by returning NULL, which
  // ensures that JsonExprState's empty/error flags are reset for every row
  // before the ON EMPTY / ON ERROR steps below look at them.
  for (let lc__state = { l: jumps_return_null, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const as: ExprEvalStep = ExprEvalStep.at(state_.steps, lc.int_value);
    as.d.jump.jumpdone = state_.steps_len;
  }
  // Step for jsonpath evaluation; see ExecEvalJsonExprPath().
  scratch.opcode = EEOP_JSONEXPR_PATH;
  scratch.resvalue = resv;
  scratch.resnull = resnull;
  scratch.d.jsonexpr.jsestate = jsestate;
  ExprEvalPushStep(state_, scratch);
  escontext = jsexpr.on_error.btype !== JSON_BEHAVIOR_ERROR ? jsestate.escontext : null;
  // To handle coercion errors softly, use the following ErrorSaveContext to
  // pass to ExecInitExprRec() when initializing the coercion expressions
  // and in the EEOP_JSONEXPR_COERCION step.
  jsestate.escontext.type = T_ErrorSaveContext;
  // Steps to coerce the result value computed by EEOP_JSONEXPR_PATH or the
  // NULL that it returns on NULL input.
  jsestate.jump_eval_coercion = -1;
  if (jsexpr.use_json_coercion) {
    jsestate.jump_eval_coercion = state_.steps_len;
    ExecInitJsonCoercion(state_, jsexpr.returning, escontext, jsexpr.omit_quotes, jsexpr.op === JSON_EXISTS_OP, resv, resnull);
  } else if (jsexpr.use_io_coercion) {
    // Here we only need to initialize the FunctionCallInfo for the target
    // type's input function, which is called by ExecEvalJsonExprPath()
    // itself, so no additional step is necessary.
    const typinput = [0];
    const typioparam = [0];
    let finfo: FmgrInfo = null;
    let fcinfo: FunctionCallInfoBaseData = null;
    getTypeInputInfo(jsexpr.returning.typid, typinput, typioparam);
    finfo = new FmgrInfo();
    fcinfo = callInfo(3);
    fmgr_info(typinput[0], finfo);
    finfo.fn_expr = jsexpr.returning as any as Node;
    fcinfo.flinfo = finfo;
    fcinfo.context = null;
    fcinfo.resultinfo = null;
    fcinfo.fncollation = 0;
    fcinfo.isnull = false;
    fcinfo.nargs = 3;
    // We can preload the second and third arguments for the input
    // function, since they're constants.
    fcinfo.args[1].value = ObjectIdGetDatum(typioparam[0]);
    fcinfo.args[1].isnull = false;
    fcinfo.args[2].value = Int32GetDatum(jsexpr.returning.typmod);
    fcinfo.args[2].isnull = false;
    fcinfo.context = escontext as any as Node;
    jsestate.input_fcinfo = fcinfo;
  }
  // Add a special step, if needed, to check if the coercion evaluation ran
  // into an error but was not thrown because the ON ERROR behavior is not
  // ERROR.  It will set jsestate->error if an error did occur.
  if (jsestate.jump_eval_coercion >= 0 && escontext !== null) {
    scratch.opcode = EEOP_JSONEXPR_COERCION_FINISH;
    scratch.d.jsonexpr.jsestate = jsestate;
    ExprEvalPushStep(state_, scratch);
  }
  jsestate.jump_empty = jsestate.jump_error = -1;
  // Step to check jsestate->error and return the ON ERROR expression if
  // there is one.  This handles both the errors that occur during jsonpath
  // evaluation in EEOP_JSONEXPR_PATH and subsequent coercion evaluation.
  //
  // Speed up common cases by avoiding extra steps for a NULL-valued ON
  // ERROR expression unless RETURNING a domain type, where constraints must
  // be checked. ExecEvalJsonExprPath() already returns NULL on error,
  // making additional steps unnecessary in typical scenarios. Note that the
  // default ON ERROR behavior for JSON_VALUE() and JSON_QUERY() is to
  // return NULL.
  if (jsexpr.on_error.btype !== JSON_BEHAVIOR_ERROR && (!(jsexpr.on_error.expr.type === T_Const && (jsexpr.on_error.expr as any as Const).constisnull) || returning_domain)) {
    let saved_escontext: ErrorSaveContext = null;
    jsestate.jump_error = state_.steps_len;
    // JUMP to end if false, that is, skip the ON ERROR expression.
    jumps_to_end = lappend_int(jumps_to_end, state_.steps_len);
    scratch.opcode = EEOP_JUMP_IF_NOT_TRUE;
    scratch.resvalue = jsestate.error.value$;
    scratch.resnull = jsestate.error.isnull$;
    scratch.d.jump.jumpdone = -1; // set below
    ExprEvalPushStep(state_, scratch);
    // Steps to evaluate the ON ERROR expression; handle errors softly to
    // rethrow them in COERCION_FINISH step that will be added later.
    saved_escontext = state_.escontext;
    state_.escontext = escontext;
    ExecInitExprRec(jsexpr.on_error.expr as any as Expr, state_, resv, resnull);
    state_.escontext = saved_escontext;
    // Step to coerce the ON ERROR expression if needed
    if (jsexpr.on_error.coerce) {
      ExecInitJsonCoercion(state_, jsexpr.returning, escontext, jsexpr.omit_quotes, false, resv, resnull);
    }
    // Add a COERCION_FINISH step to throw any error saved while
    // evaluating the ON ERROR expression or coercing its result.
    scratch.opcode = EEOP_JSONEXPR_COERCION_FINISH;
    scratch.resvalue = resv;
    scratch.resnull = resnull;
    scratch.d.jsonexpr.jsestate = jsestate;
    ExprEvalPushStep(state_, scratch);
    // JUMP to end to skip the ON EMPTY steps added below.
    jumps_to_end = lappend_int(jumps_to_end, state_.steps_len);
    scratch.opcode = EEOP_JUMP;
    scratch.d.jump.jumpdone = -1;
    ExprEvalPushStep(state_, scratch);
  }
  // Step to check jsestate->empty and return the ON EMPTY expression if
  // there is one.
  //
  // See the comment above for details on the optimization for NULL-valued
  // expressions.
  if (jsexpr.on_empty !== null && jsexpr.on_empty.btype !== JSON_BEHAVIOR_ERROR && (!(jsexpr.on_empty.expr.type === T_Const && (jsexpr.on_empty.expr as any as Const).constisnull) || returning_domain)) {
    let saved_escontext: ErrorSaveContext = null;
    jsestate.jump_empty = state_.steps_len;
    // JUMP to end if false, that is, skip the ON EMPTY expression.
    jumps_to_end = lappend_int(jumps_to_end, state_.steps_len);
    scratch.opcode = EEOP_JUMP_IF_NOT_TRUE;
    scratch.resvalue = jsestate.empty.value$;
    scratch.resnull = jsestate.empty.isnull$;
    scratch.d.jump.jumpdone = -1; // set below
    ExprEvalPushStep(state_, scratch);
    // Steps to evaluate the ON EMPTY expression.  Unless ON ERROR is
    // ERROR, errors are handled softly, to be rethrown by the
    // COERCION_FINISH step added below; otherwise they are thrown
    // directly.
    saved_escontext = state_.escontext;
    state_.escontext = escontext;
    ExecInitExprRec(jsexpr.on_empty.expr as any as Expr, state_, resv, resnull);
    state_.escontext = saved_escontext;
    // Step to coerce the ON EMPTY expression if needed
    if (jsexpr.on_empty.coerce) {
      ExecInitJsonCoercion(state_, jsexpr.returning, escontext, jsexpr.omit_quotes, false, resv, resnull);
    }
    // If the ON EMPTY expression was evaluated softly, add a
    // COERCION_FINISH step to throw any error saved while evaluating it
    // or coercing its result.
    if (escontext) {
      scratch.opcode = EEOP_JSONEXPR_COERCION_FINISH;
      scratch.resvalue = resv;
      scratch.resnull = resnull;
      scratch.d.jsonexpr.jsestate = jsestate;
      ExprEvalPushStep(state_, scratch);
    }
  }
  for (let lc__state = { l: jumps_to_end, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const as: ExprEvalStep = ExprEvalStep.at(state_.steps, lc.int_value);
    as.d.jump.jumpdone = state_.steps_len;
  }
  jsestate.jump_end = state_.steps_len;
}

/**
 * Initialize a EEOP_JSONEXPR_COERCION step to coerce the value given in resv
 * to the given RETURNING type.
 */
export function ExecInitJsonCoercion(state_: ExprState, returning: JsonReturning, escontext: ErrorSaveContext, omit_quotes: boolean, exists_coerce: boolean, resv: Arr<Datum>, resnull: Arr<boolean>): void {
  const scratch = new ExprEvalStep();
  // For json_populate_type()
  scratch.opcode = EEOP_JSONEXPR_COERCION;
  scratch.resvalue = resv;
  scratch.resnull = resnull;
  scratch.d.jsonexpr_coercion.targettype = returning.typid;
  scratch.d.jsonexpr_coercion.targettypmod = returning.typmod;
  scratch.d.jsonexpr_coercion.json_coercion_cache = null;
  scratch.d.jsonexpr_coercion.escontext = escontext;
  scratch.d.jsonexpr_coercion.omit_quotes = omit_quotes;
  scratch.d.jsonexpr_coercion.exists_coerce = exists_coerce;
  scratch.d.jsonexpr_coercion.exists_cast_to_int = exists_coerce && getBaseType(returning.typid) === INT4OID;
  scratch.d.jsonexpr_coercion.exists_check_domain = exists_coerce && DomainHasConstraints(returning.typid, null);
  ExprEvalPushStep(state_, scratch);
}

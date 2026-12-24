// clauses.c
//   routines to manipulate qualification clauses
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/util/clauses.c
//
// HISTORY
//   AUTHOR      DATE      MAJOR EVENT
//   Andrew Yu      Nov 3, 1994    clause.c and clauses.c combined
import { heap_attisnull } from '../../access/common/heaptuple.ts';
import { BuildDescFromLists, DecrTupleDescRefCount } from '../../access/common/tupdesc.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { object_aclcheck } from '../../catalog/aclchk.ts';
import { has_subclass } from '../../catalog/pg_inherits.ts';
import { ExecInitExpr } from '../../executor/execExpr.ts';
import { CreateExecutorState, FreeExecutorState, MakePerTupleExprContext } from '../../executor/execUtils.ts';
import { check_sql_fn_retval, prepare_sql_fn_parse_info, sql_fn_parser_setup } from '../../executor/functions.ts';
import { bms_add_member, bms_add_members, bms_del_members, bms_free, bms_int_members, bms_is_member, bms_join, bms_make_singleton, bms_membership, bms_num_members } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { lappend, lappend_oid, list_concat, list_concat_copy, list_copy, list_delete_first, list_delete_first_n, list_delete_last, list_free, list_make1_impl, list_make2_impl, list_make3_impl, list_member_int, list_member_oid } from '../../nodes/list.ts';
import { makeBoolConst, makeConst, makeJsonValueExpr, makeNullConst, makeVar, make_andclause, make_notclause, make_orclause } from '../../nodes/makefuncs.ts';
import { mbms_add_member, mbms_add_members, mbms_int_members, mbms_is_member } from '../../nodes/multibitmapset.ts';
import { applyRelabelType, check_functions_in_node, exprCollation, exprType, exprTypmod, expression_tree_mutator_impl, expression_tree_walker_impl, fix_opfuncids, query_tree_mutator_impl, query_tree_walker_impl, set_opfuncid, set_sa_opfuncid } from '../../nodes/nodeFuncs.ts';
import { stringToNode } from '../../nodes/read.ts';
import { clamp_row_est, cost_qual_eval, cpu_operator_cost } from '../path/costsize.ts';
import { expression_planner } from '../plan/planner.ts';
import { record_plan_function_dependency, record_plan_type_dependency } from '../plan/setrefs.ts';
import { negate_clause } from '../prep/prepqual.ts';
import { find_relation_notnullatts, get_function_rows } from './plancat.ts';
import { find_base_rel } from './relnode.ts';
import { contain_var_clause, contain_var_or_representative, flatten_group_exprs, flatten_join_alias_vars, pull_varnos } from './var.ts';
import { transformTopLevelStmt } from '../../parser/analyze.ts';
import { enforce_generic_type_consistency } from '../../parser/parse_coerce.ts';
import { make_fn_arguments } from '../../parser/parse_func.ts';
import { free_parsestate, make_parsestate } from '../../parser/parse_node.ts';
import { AcquireRewriteLocks } from '../../rewrite/rewriteHandler.ts';
import { IncrementVarSublevelsUp, contain_windowfuncs } from '../../rewrite/rewriteManip.ts';
import { pg_analyze_and_rewrite_withcb, pg_parse_query, pg_rewrite_query } from '../../tcop/postgres.ts';
import { construct_md_array } from '../../utils/adt/arrayfuncs.ts';
import { ArrayGetNItems } from '../../utils/adt/arrayutils.ts';
import { datumCopy } from '../../utils/adt/datum.ts';
import { to_json_is_immutable } from '../../utils/adt/json.ts';
import { to_jsonb_is_immutable } from '../../utils/adt/jsonb.ts';
import { jspIsMutable } from '../../utils/adt/jsonpath.ts';
import { text_to_cstring } from '../../utils/adt/varlena.ts';
import { equality_ops_are_compatible, func_parallel, func_strict, func_volatile, getSubscriptingRoutines, getTypeInputInfo, getTypeOutputInfo, get_array_type, get_collation_isdeterministic, get_commutator, get_func_leakproof, get_func_support, get_negator, get_op_hash_functions_ext, get_opcode, get_typlenbyval, get_typlenbyvalalign, op_is_safe_index_member } from '../../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../../utils/cache/syscache.ts';
import { DomainHasConstraints, lookup_rowtype_tupdesc_domain, lookup_type_cache } from '../../utils/cache/typcache.ts';
import { errcontext_msg, error_context_stack, errposition, geterrposition, internalerrposition, internalerrquery, set_error_context_stack } from '../../utils/error/elog.ts';
import { OidFunctionCall1Coll, needs_fmgr_hook, pg_detoast_datum, pg_detoast_datum_copy } from '../../utils/fmgr/fmgr.ts';
import { get_expr_result_type } from '../../utils/fmgr/funcapi.ts';
import { GetUserId } from '../../utils/init/miscinit.ts';
import { CurrentMemoryContext, MemoryContextDelete } from '../../utils/mmgr/mcxt.ts';
import { InvalidAttrNumber } from '../../../include/access/attnum.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../../include/access/sysattr.ts';
import { ATTNULLABLE_VALID } from '../../../include/access/tupdesc.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { ATTRIBUTE_GENERATED_VIRTUAL } from '../../../include/catalog/pg_attribute_d.ts';
import { RELKIND_PARTITIONED_TABLE } from '../../../include/catalog/pg_class_d.ts';
import { SQLlanguageId } from '../../../include/catalog/pg_language_d.ts';
import { BooleanEqualOperator, BooleanNotEqualOperator } from '../../../include/catalog/pg_operator_d.ts';
import { FormData_pg_proc } from '../../../include/catalog/pg_proc.ts';
import { Anum_pg_proc_proallargtypes, Anum_pg_proc_proargdefaults, Anum_pg_proc_proconfig, Anum_pg_proc_prosqlbody, Anum_pg_proc_prosrc, PROKIND_FUNCTION, PROPARALLEL_RESTRICTED, PROPARALLEL_SAFE, PROPARALLEL_UNSAFE, PROVOLATILE_IMMUTABLE, PROVOLATILE_STABLE, PROVOLATILE_VOLATILE, ProcedureRelationId } from '../../../include/catalog/pg_proc_d.ts';
import { BOOLOID, CSTRINGOID, OIDOID, RECORDOID, VOIDOID } from '../../../include/catalog/pg_type_d.ts';
import { PROCOID } from '../../../include/catalog/syscache_ids.ts';
import { ExecEvalExprSwitchContext } from '../../../include/executor/executor.inline.ts';
import { TYPEFUNC_COMPOSITE, TYPEFUNC_COMPOSITE_DOMAIN, TYPEFUNC_RECORD } from '../../../include/funcapi.ts';
import { BMS_SINGLETON } from '../../../include/nodes/bitmapset.ts';
import { is_andclause, is_opclause, is_orclause } from '../../../include/nodes/nodeFuncs.inline.ts';
import { CMD_SELECT, JOIN_ANTI, JOIN_FULL, JOIN_INNER, JOIN_LEFT, JOIN_RIGHT, JOIN_SEMI, T_Aggref, T_AlternativeSubPlan, T_ArrayCoerceExpr, T_ArrayExpr, T_BoolExpr, T_BooleanTest, T_CaseExpr, T_CaseTestExpr, T_CaseWhen, T_CoalesceExpr, T_CoerceToDomain, T_CoerceViaIO, T_CollateExpr, T_Const, T_ConvertRowtypeExpr, T_CurrentOfExpr, T_DistinctExpr, T_FieldSelect, T_FieldStore, T_FromExpr, T_FuncExpr, T_GroupingFunc, T_JoinExpr, T_JsonConstructorExpr, T_JsonExpr, T_JsonValueExpr, T_List, T_MinMaxExpr, T_NamedArgExpr, T_NextValueExpr, T_NullIfExpr, T_NullTest, T_OpExpr, T_Param, T_PathTarget, T_PlaceHolderVar, T_Query, T_RangeTblRef, T_RelabelType, T_RestrictInfo, T_ReturningExpr, T_RowCompareExpr, T_RowExpr, T_SQLValueFunction, T_ScalarArrayOpExpr, T_SubLink, T_SubPlan, T_SubscriptingRef, T_SupportRequestInlineInFrom, T_SupportRequestSimplify, T_SupportRequestSimplifyAggref, T_Var, T_WindowFunc, T_XmlExpr } from '../../../include/nodes/nodes.ts';
import { PARAM_FLAG_CONST, ParamExternData } from '../../../include/nodes/params.ts';
import { ACL_EXECUTE, RTE_RELATION } from '../../../include/nodes/parsenodes.ts';
import { PlannerInfo, QualCost, VOLATILITY_NOVOLATILE, VOLATILITY_VOLATILE } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell, list_nth, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { AND_EXPR, ANY_SUBLINK, ArrayCoerceExpr, ArrayExpr, BooleanTest, COERCE_EXPLICIT_CALL, COERCE_IMPLICIT_CAST, CaseExpr, CaseWhen, CoalesceExpr, CoerceToDomain, CoerceViaIO, CollateExpr, ConvertRowtypeExpr, FieldSelect, FuncExpr, IS_DOCUMENT, IS_FALSE, IS_NOT_FALSE, IS_NOT_NULL, IS_NOT_TRUE, IS_NOT_UNKNOWN, IS_NULL, IS_TRUE, IS_UNKNOWN, IS_XMLCONCAT, IS_XMLELEMENT, IS_XMLFOREST, IS_XMLPARSE, IS_XMLPI, IS_XMLROOT, IS_XMLSERIALIZE, JSCTOR_JSON_ARRAY_QUERY, JS_FORMAT_JSONB, JsonConstructorExpr, NOT_EXPR, NullTest, OR_EXPR, OpExpr, PARAM_EXEC, PARAM_EXTERN, ROWCOMPARE_SUBLINK, ScalarArrayOpExpr, VAR_RETURNING_DEFAULT, WindowFunc } from '../../../include/nodes/primnodes.ts';
import { SupportRequestInlineInFrom, SupportRequestSimplify, SupportRequestSimplifyAggref } from '../../../include/nodes/supportnodes.ts';
import { WindowFuncLists } from '../../../include/optimizer/clauses.ts';
import { NOTNULL_SOURCE_CATALOG, NOTNULL_SOURCE_HASHTABLE, NOTNULL_SOURCE_RELOPT } from '../../../include/optimizer/optimizer.ts';
import { FUNC_MAX_ARGS } from '../../../include/pg_config_manual.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { NoLock } from '../../../include/storage/lockdefs.ts';
import { ACLCHECK_OK } from '../../../include/utils/acl.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { ErrorContextCallback } from '../../../include/utils/elog.ts';
import { F_NEXTVAL } from '../../../include/utils/fmgroids.ts';
import { DatumGetJsonPathP } from '../../../include/utils/jsonpath.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { TYPECACHE_CMP_PROC } from '../../../include/utils/typcache.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, arrAt, byteBox, copyAs, copyNumbers, elemAt, fillAs, intPtr, makeNode, newArray, numbers, padArray, readI32, sizeof, typed } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetPointer, Int32GetDatum, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { CompactAttribute, TupleDescData } from '../../../include/access/tupdesc.ts';
import type { Index } from '../../../include/c.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { SQLFunctionParseInfo } from '../../../include/executor/functions.ts';
import type { TypeFuncClass } from '../../../include/funcapi.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { EState, ExprState } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ParamListInfoData } from '../../../include/nodes/params.ts';
import type { Query, RangeTblEntry, RangeTblFunction } from '../../../include/nodes/parsenodes.ts';
import type { PathTarget, PlaceHolderVar, RelOptInfo, RestrictInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, ForFourState, ForThreeState, List } from '../../../include/nodes/pg_list.ts';
import type { Aggref, BoolExpr, Const, Expr, FromExpr, JoinExpr, JsonExpr, JsonValueExpr, MinMaxExpr, NamedArgExpr, Param, RelabelType, RowCompareExpr, RowExpr, SQLValueFunction, SubPlan, SubscriptingRef, TargetEntry, Var, XmlExpr } from '../../../include/nodes/primnodes.ts';
import type { SubscriptRoutines } from '../../../include/nodes/subscripting.ts';
import type { grouping_eqop_callback } from '../../../include/optimizer/clauses.ts';
import type { NotNullSource } from '../../../include/optimizer/optimizer.ts';
import type { ParseState } from '../../../include/parser/parse_node.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';

export const CCDN_CASETESTEXPR_OK = 1;
export const MIN_ARRAY_SIZE_FOR_HASHED_SAOP = 9;

export class eval_const_expressions_context extends Struct {
  boundParams: ParamListInfoData = null;
  root: PlannerInfo = null;
  active_fns: List = null;
  case_val: Node = null;
  estimate: boolean = false;
  $copy(s: any): void { this.boundParams = s.boundParams; this.root = s.root; this.active_fns = s.active_fns; this.case_val = s.case_val; this.estimate = s.estimate; }
  $clear(): void { this.boundParams = null; this.root = null; this.active_fns = null; this.case_val = null; this.estimate = false; }
  static at(p: eval_const_expressions_context, i: number): eval_const_expressions_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["boundParams", 0, "ptr", 0], ["root", 8, "ptr", 0], ["active_fns", 16, "ptr", 0], ["case_val", 24, "ptr", 0], ["estimate", 32, "bool", 0]];
}

export class substitute_actual_parameters_context extends Struct {
  nargs: number = 0;
  args: List = null;
  usecounts: Arr<number> = null;
  $copy(s: any): void { this.nargs = s.nargs; this.args = s.args; this.usecounts = s.usecounts; }
  $clear(): void { this.nargs = 0; this.args = null; this.usecounts = null; }
  static at(p: substitute_actual_parameters_context, i: number): substitute_actual_parameters_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["nargs", 0, "i32", 0], ["args", 8, "ptr", 0], ["usecounts", 16, "ptr", 0]];
}

export class substitute_actual_parameters_in_from_context extends Struct {
  nargs: number = 0;
  args: List = null;
  sublevels_up: number = 0;
  $copy(s: any): void { this.nargs = s.nargs; this.args = s.args; this.sublevels_up = s.sublevels_up; }
  $clear(): void { this.nargs = 0; this.args = null; this.sublevels_up = 0; }
  static at(p: substitute_actual_parameters_in_from_context, i: number): substitute_actual_parameters_in_from_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["nargs", 0, "i32", 0], ["args", 8, "ptr", 0], ["sublevels_up", 16, "i32", 0]];
}

export class inline_error_callback_arg extends Struct {
  proname: Ptr = null;
  prosrc: Ptr = null;
  $copy(s: any): void { this.proname = s.proname; this.prosrc = s.prosrc; }
  $clear(): void { this.proname = null; this.prosrc = null; }
  static at(p: inline_error_callback_arg, i: number): inline_error_callback_arg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["proname", 0, "ptr", 0], ["prosrc", 8, "ptr", 0]];
}

export class max_parallel_hazard_context extends Struct {
  /** worst proparallel hazard found so far */
  max_hazard: number = 0;
  /** worst proparallel hazard of interest */
  max_interesting: number = 0;
  /** PARAM_EXEC Param IDs to treat as safe */
  safe_param_ids: List = null;
  $copy(s: any): void { this.max_hazard = s.max_hazard; this.max_interesting = s.max_interesting; this.safe_param_ids = s.safe_param_ids; }
  $clear(): void { this.max_hazard = 0; this.max_interesting = 0; this.safe_param_ids = null; }
  static at(p: max_parallel_hazard_context, i: number): max_parallel_hazard_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["max_hazard", 0, "i8", 0], ["max_interesting", 1, "i8", 0], ["safe_param_ids", 8, "ptr", 0]];
}

/**
 * Walker context for expression_has_grouping_conflict.  get_eqop is a callback
 * that returns the equality operator used for grouping.  cb_context is opaque
 * to the walker and is forwarded to get_eqop unchanged.  case_var is the Var
 * that the CaseTestExprs of the simple CASE being walked stand for, or NULL if
 * there is none.
 */
export class grouping_walker_ctx extends Struct {
  get_eqop: grouping_eqop_callback = null;
  cb_context: any = null;
  case_var: Var = null;
  $copy(s: any): void { this.get_eqop = s.get_eqop; this.cb_context = s.cb_context; this.case_var = s.case_var; }
  $clear(): void { this.get_eqop = null; this.cb_context = null; this.case_var = null; }
  static at(p: grouping_walker_ctx, i: number): grouping_walker_ctx { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["get_eqop", 0, "ptr", 0], ["cb_context", 8, "ptr", 0], ["case_var", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'clauses.c';

// worst proparallel hazard found so far

// worst proparallel hazard of interest

// PARAM_EXEC Param IDs to treat as safe

// Walker context for expression_has_grouping_conflict.  get_eqop is a callback
// that returns the equality operator used for grouping.  cb_context is opaque
// to the walker and is forwarded to get_eqop unchanged.  case_var is the Var
// that the CaseTestExprs of the simple CASE being walked stand for, or NULL if
// there is none.

// Aggregate-function clause manipulation

/**
 * contain_agg_clause
 *   Recursively search for Aggref/GroupingFunc nodes within a clause.
 *
 *   Returns true if any aggregate found.
 *
 * This does not descend into subqueries, and so should be used only after
 * reduction of sublinks to subplans, or in contexts where it's known there
 * are no subqueries.  There mustn't be outer-aggregate references either.
 *
 * (If you want something like this but able to deal with subqueries,
 * see rewriteManip.c's contain_aggs_of_level().)
 */
export function contain_agg_clause(clause: Node): boolean {
  return contain_agg_clause_walker(clause, null);
}

export function contain_agg_clause_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Aggref) {
    return true; // abort the tree traversal and return true
  }
  if (node.type === T_GroupingFunc) {
    return true; // abort the tree traversal and return true
  }
  return expression_tree_walker_impl(node, contain_agg_clause_walker, context);
}

// Window-function clause manipulation

/**
 * contain_window_function
 *   Recursively search for WindowFunc nodes within a clause.
 *
 * Since window functions don't have level fields, but are hard-wired to
 * be associated with the current query level, this is just the same as
 * rewriteManip.c's function.
 */
export function contain_window_function(clause: Node): boolean {
  return contain_windowfuncs(clause);
}

/**
 * find_window_functions
 *   Locate all the WindowFunc nodes in an expression tree, and organize
 *   them by winref ID number.
 *
 * Caller must provide an upper bound on the winref IDs expected in the tree.
 */
export function find_window_functions(clause: Node, maxWinRef: Index): WindowFuncLists {
  const lists: WindowFuncLists = new WindowFuncLists();
  lists.numWindowFuncs = 0;
  lists.maxWinRef = maxWinRef;
  lists.windowFuncs = newArray((maxWinRef + 1) >>> 0, null);
  find_window_functions_walker(clause, lists);
  return lists;
}

export function find_window_functions_walker(node: Node, lists: WindowFuncLists): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_WindowFunc) {
    const wfunc: WindowFunc = node as any as WindowFunc;
    // winref is unsigned, so one-sided test is OK
    if (wfunc.winref > lists.maxWinRef) {
      throw elog(21, $c, 286, 'find_window_functions_walker')("WindowFunc contains out-of-range winref %u", wfunc.winref);
    }
    lists.windowFuncs[wfunc.winref] = lappend(lists.windowFuncs[wfunc.winref], wfunc);
    lists.numWindowFuncs++;
    // We assume that the parser checked that there are no window
    // functions in the arguments or filter clause.  Hence, we need not
    // recurse into them.  (If either the parser or the planner screws up
    // on this point, the executor will still catch it; see ExecInitExpr.)
    return false;
  }
  return expression_tree_walker_impl(node, find_window_functions_walker as any, lists);
}

// Support for expressions returning sets

/**
 * expression_returns_set_rows
 *   Estimate the number of rows returned by a set-returning expression.
 *   The result is 1 if it's not a set-returning expression.
 *
 * We should only examine the top-level function or operator; it used to be
 * appropriate to recurse, but not anymore.  (Even if there are more SRFs in
 * the function's inputs, their multipliers are accounted for separately.)
 *
 * Note: keep this in sync with expression_returns_set() in nodes/nodeFuncs.c.
 */
export function expression_returns_set_rows(root: PlannerInfo, clause: Node): number {
  if (clause === null) {
    return 1;
  }
  if (clause.type === T_FuncExpr) {
    const expr: FuncExpr = clause as any as FuncExpr;
    if (expr.funcretset) {
      return clamp_row_est(get_function_rows(root, expr.funcid, clause));
    }
  }
  if (clause.type === T_OpExpr) {
    const expr: OpExpr = clause as any as OpExpr;
    if (expr.opretset) {
      set_opfuncid(expr);
      return clamp_row_est(get_function_rows(root, expr.opfuncid, clause));
    }
  }
  return 1;
}

// Subplan clause manipulation

/**
 * contain_subplans
 *   Recursively search for subplan nodes within a clause.
 *
 * If we see a SubLink node, we will return true.  This is only possible if
 * the expression tree hasn't yet been transformed by subselect.c.  We do not
 * know whether the node will produce a true subplan or just an initplan,
 * but we make the conservative assumption that it will be a subplan.
 *
 * Returns true if any subplan found.
 */
export function contain_subplans(clause: Node): boolean {
  return contain_subplans_walker(clause, null);
}

export function contain_subplans_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_SubPlan || node.type === T_AlternativeSubPlan || node.type === T_SubLink) {
    return true; // abort the tree traversal and return true
  }
  return expression_tree_walker_impl(node, contain_subplans_walker, context);
}

// Check clauses for mutable functions

/**
 * contain_mutable_functions
 *   Recursively search for mutable functions within a clause.
 *
 * Returns true if any mutable function (or operator implemented by a
 * mutable function) is found.  This test is needed so that we don't
 * mistakenly think that something like "WHERE random() < 0.5" can be treated
 * as a constant qualification.
 *
 * This will give the right answer only for clauses that have been put
 * through expression preprocessing.  Callers outside the planner typically
 * should use contain_mutable_functions_after_planning() instead, for the
 * reasons given there.
 *
 * We will recursively look into Query nodes (i.e., SubLink sub-selects)
 * but not into SubPlans.  See comments for contain_volatile_functions().
 */
export function contain_mutable_functions(clause: Node): boolean {
  return contain_mutable_functions_walker(clause, null);
}

export function contain_mutable_functions_checker(func_id: Oid, context: any): boolean {
  return func_volatile(func_id) !== PROVOLATILE_IMMUTABLE;
}

export function contain_mutable_functions_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  // Check for mutable functions in node itself
  if (check_functions_in_node(node, contain_mutable_functions_checker, context)) {
    return true;
  }
  if (node.type === T_JsonConstructorExpr) {
    const ctor: JsonConstructorExpr = node as any as JsonConstructorExpr;
    let lc: ListCell = null;
    let is_jsonb: boolean = false;
    is_jsonb = ctor.returning.format.format_type === JS_FORMAT_JSONB;
    // Check argument_type => json[b] conversions specifically.  We still
    // recurse to check 'args' below, but here we want to specifically
    // check whether or not the emitted clause would fail to be immutable
    // because of TimeZone, for example.
    for (let lc__state = { l: ctor.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const typid: Oid = exprType(lc.ptr_value);
      if (is_jsonb ? !to_jsonb_is_immutable(typid) : !to_json_is_immutable(typid)) {
        return true;
      }
    }
    // Fall through to check subnodes
  }
  if (node.type === T_JsonExpr) {
    const jexpr: JsonExpr = node as any as JsonExpr;
    let cnst: Const = null;
    // If non-constant path_spec, must treat as mutable
    if (jexpr.path_spec.type !== T_Const) {
      return true;
    }
    cnst = jexpr.path_spec as any as Const;
    if (!cnst.constisnull && jspIsMutable(DatumGetJsonPathP(cnst.constvalue), jexpr.passing_names, jexpr.passing_values)) {
      return true;
    }
    // Fall through to check subnodes
  }
  if (node.type === T_SQLValueFunction) {
    // all variants of SQLValueFunction are stable
    return true;
  }
  if (node.type === T_XmlExpr) {
    // some variants of XmlExpr are only stable
    if (!xmlexpr_is_immutable(node as any as XmlExpr)) {
      return true;
    }
  }
  if (node.type === T_NextValueExpr) {
    // NextValueExpr is volatile
    return true;
  }
  // It should be safe to treat MinMaxExpr as immutable, because it will
  // depend on a non-cross-type btree comparison function, and those should
  // always be immutable.  Treating CoerceToDomain as immutable is outright
  // dangerous, but we have done so historically, and changing this would
  // probably cause more problems than it would fix.  In practice, if you
  // have a non-immutable domain constraint you are in for pain anyhow.
  // Recurse to check arguments
  if (node.type === T_Query) {
    // Recurse into subselects
    return query_tree_walker_impl(node as any as Query, contain_mutable_functions_walker, context, 0);
  }
  return expression_tree_walker_impl(node, contain_mutable_functions_walker, context);
}

/**
 * xmlexpr_is_immutable
 *   True if this XmlExpr node represents immutable processing
 *   (considering just the node itself, not its arguments)
 */
export function xmlexpr_is_immutable(xexpr: XmlExpr): boolean {
  switch (xexpr.op) {
    case IS_XMLCONCAT:
    case IS_XMLPARSE:
    case IS_XMLPI:
    case IS_XMLROOT:
    case IS_XMLSERIALIZE:
    case IS_DOCUMENT:
      // These variants manipulate XML text in a self-contained way
      return true;
    case IS_XMLELEMENT:
    case IS_XMLFOREST:
      // These variants invoke I/O conversion functions for a wide range
      // of data types, and have various special rules too, so in some
      // cases they are only stable.  In principle we could analyze
      // their behavior precisely, but keeping such code in sync with
      // the actual implementation seems like more maintenance risk than
      // it's worth.
      return false;
  }
  // There is intentionally no default: case here
  // We shouldn't get here, but if we do, say "not immutable"
  return false;
}

/**
 * contain_mutable_functions_after_planning
 *   Test whether given expression contains mutable functions.
 *
 * This is a wrapper for contain_mutable_functions() that is safe to use from
 * outside the planner.  The difference is that it first runs the expression
 * through expression_planner().  There are two key reasons why we need that:
 *
 * First, function default arguments will get inserted, which may affect
 * volatility (consider "default now()").
 *
 * Second, inline-able functions will get inlined, which may allow us to
 * conclude that the function is really less volatile than it's marked.
 * As an example, polymorphic functions must be marked with the most volatile
 * behavior that they have for any input type, but once we inline the
 * function we may be able to conclude that it's not so volatile for the
 * particular input type we're dealing with.
 */
export function contain_mutable_functions_after_planning(expr: Expr): boolean {
  // We assume here that expression_planner() won't scribble on its input
  expr = expression_planner(expr);
  // Now we can search for non-immutable functions
  return contain_mutable_functions(expr as any as Node);
}

// Check clauses for volatile functions

/**
 * contain_volatile_functions
 *   Recursively search for volatile functions within a clause.
 *
 * Returns true if any volatile function (or operator implemented by a
 * volatile function) is found. This test prevents, for example,
 * invalid conversions of volatile expressions into indexscan quals.
 *
 * This will give the right answer only for clauses that have been put
 * through expression preprocessing.  Callers outside the planner typically
 * should use contain_volatile_functions_after_planning() instead, for the
 * reasons given there.
 *
 * We will recursively look into Query nodes (i.e., SubLink sub-selects)
 * but not into SubPlans.  This is a bit odd, but intentional.  If we are
 * looking at a SubLink, we are probably deciding whether a query tree
 * transformation is safe, and a contained sub-select should affect that;
 * for example, duplicating a sub-select containing a volatile function
 * would be bad.  However, once we've got to the stage of having SubPlans,
 * subsequent planning need not consider volatility within those, since
 * the executor won't change its evaluation rules for a SubPlan based on
 * volatility.
 *
 * For some node types, for example, RestrictInfo and PathTarget, we cache
 * whether we found any volatile functions or not and reuse that value in any
 * future checks for that node.  All of the logic for determining if the
 * cached value should be set to VOLATILITY_NOVOLATILE or VOLATILITY_VOLATILE
 * belongs in this function.  Any code which makes changes to these nodes
 * which could change the outcome this function must set the cached value back
 * to VOLATILITY_UNKNOWN.  That allows this function to redetermine the
 * correct value during the next call, should we need to redetermine if the
 * node contains any volatile functions again in the future.
 */
export function contain_volatile_functions(clause: Node): boolean {
  return contain_volatile_functions_walker(clause, null);
}

export function contain_volatile_functions_checker(func_id: Oid, context: any): boolean {
  return func_volatile(func_id) === PROVOLATILE_VOLATILE;
}

export function contain_volatile_functions_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  // Check for volatile functions in node itself
  if (check_functions_in_node(node, contain_volatile_functions_checker, context)) {
    return true;
  }
  if (node.type === T_NextValueExpr) {
    // NextValueExpr is volatile
    return true;
  }
  if (node.type === T_RestrictInfo) {
    const rinfo: RestrictInfo = node as any as RestrictInfo;
    // For RestrictInfo, check if we've checked the volatility of it
    // before.  If so, we can just use the cached value and not bother
    // checking it again.  Otherwise, check it and cache if whether we
    // found any volatile functions.
    if (rinfo.has_volatile === VOLATILITY_NOVOLATILE) {
      return false;
    } else if (rinfo.has_volatile === VOLATILITY_VOLATILE) {
      return true;
    } else {
      let hasvolatile: boolean = false;
      hasvolatile = contain_volatile_functions_walker(rinfo.clause as any as Node, context);
      if (hasvolatile) {
        rinfo.has_volatile = VOLATILITY_VOLATILE;
      } else {
        rinfo.has_volatile = VOLATILITY_NOVOLATILE;
      }
      return hasvolatile;
    }
  }
  if (node.type === T_PathTarget) {
    const target: PathTarget = node as any as PathTarget;
    // We also do caching for PathTarget the same as we do above for
    // RestrictInfos.
    if (target.has_volatile_expr === VOLATILITY_NOVOLATILE) {
      return false;
    } else if (target.has_volatile_expr === VOLATILITY_VOLATILE) {
      return true;
    } else {
      let hasvolatile: boolean = false;
      hasvolatile = contain_volatile_functions_walker(target.exprs as any as Node, context);
      if (hasvolatile) {
        target.has_volatile_expr = VOLATILITY_VOLATILE;
      } else {
        target.has_volatile_expr = VOLATILITY_NOVOLATILE;
      }
      return hasvolatile;
    }
  }
  // See notes in contain_mutable_functions_walker about why we treat
  // MinMaxExpr and CoerceToDomain as immutable.  SQLValueFunction is
  // stable, and XmlExpr might be immutable or stable, but it should never
  // be volatile.  Hence, none of them are of interest here.
  // Recurse to check arguments
  if (node.type === T_Query) {
    // Recurse into subselects
    return query_tree_walker_impl(node as any as Query, contain_volatile_functions_walker, context, 0);
  }
  return expression_tree_walker_impl(node, contain_volatile_functions_walker, context);
}

/**
 * contain_volatile_functions_after_planning
 *   Test whether given expression contains volatile functions.
 *
 * This is a wrapper for contain_volatile_functions() that is safe to use from
 * outside the planner.  The difference is that it first runs the expression
 * through expression_planner().  There are two key reasons why we need that:
 *
 * First, function default arguments will get inserted, which may affect
 * volatility (consider "default random()").
 *
 * Second, inline-able functions will get inlined, which may allow us to
 * conclude that the function is really less volatile than it's marked.
 * As an example, polymorphic functions must be marked with the most volatile
 * behavior that they have for any input type, but once we inline the
 * function we may be able to conclude that it's not so volatile for the
 * particular input type we're dealing with.
 */
export function contain_volatile_functions_after_planning(expr: Expr): boolean {
  // We assume here that expression_planner() won't scribble on its input
  expr = expression_planner(expr);
  // Now we can search for volatile functions
  return contain_volatile_functions(expr as any as Node);
}

/**
 * Special purpose version of contain_volatile_functions() for use in COPY:
 * ignore nextval(), but treat all other functions normally.
 */
export function contain_volatile_functions_not_nextval(clause: Node): boolean {
  return contain_volatile_functions_not_nextval_walker(clause, null);
}

export function contain_volatile_functions_not_nextval_checker(func_id: Oid, context: any): boolean {
  return func_id !== F_NEXTVAL && func_volatile(func_id) === PROVOLATILE_VOLATILE;
}

export function contain_volatile_functions_not_nextval_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  // Check for volatile functions in node itself
  if (check_functions_in_node(node, contain_volatile_functions_not_nextval_checker, context)) {
    return true;
  }
  // See notes in contain_mutable_functions_walker about why we treat
  // MinMaxExpr and CoerceToDomain as immutable.  SQLValueFunction is
  // stable, and XmlExpr might be immutable or stable, but it should never
  // be volatile.  Hence, none of them are of interest here.  Also, since
  // we're intentionally ignoring nextval(), presumably we should ignore
  // NextValueExpr.
  // Recurse to check arguments
  if (node.type === T_Query) {
    // Recurse into subselects
    return query_tree_walker_impl(node as any as Query, contain_volatile_functions_not_nextval_walker, context, 0);
  }
  return expression_tree_walker_impl(node, contain_volatile_functions_not_nextval_walker, context);
}

// Check queries for parallel unsafe and/or restricted constructs

/**
 * max_parallel_hazard
 *   Find the worst parallel-hazard level in the given query
 *
 * Returns the worst function hazard property (the earliest in this list:
 * PROPARALLEL_UNSAFE, PROPARALLEL_RESTRICTED, PROPARALLEL_SAFE) that can
 * be found in the given parsetree.  We use this to find out whether the query
 * can be parallelized at all.  The caller will also save the result in
 * PlannerGlobal so as to short-circuit checks of portions of the querytree
 * later, in the common case where everything is SAFE.
 */
export function max_parallel_hazard(parse: Query): number {
  const context = new max_parallel_hazard_context();
  context.max_hazard = PROPARALLEL_SAFE;
  context.max_interesting = PROPARALLEL_UNSAFE;
  context.safe_param_ids = null;
  max_parallel_hazard_walker(parse as any as Node, context);
  return context.max_hazard;
}

/**
 * is_parallel_safe
 *   Detect whether the given expr contains only parallel-safe functions
 *
 * root->glob->maxParallelHazard must previously have been set to the
 * result of max_parallel_hazard() on the whole query.
 */
export function is_parallel_safe(root: PlannerInfo, node: Node): boolean {
  let proot: PlannerInfo = null;
  let l: ListCell = null;
  // Even if the original querytree contained nothing unsafe, we need to
  // search the expression if we have generated any PARAM_EXEC Params while
  // planning, because those are parallel-restricted and there might be one
  // in this expression.  But otherwise we don't need to look.
  if (root.glob.maxParallelHazard === PROPARALLEL_SAFE && root.glob.paramExecTypes === null) {
    return true;
  }
  const context = new max_parallel_hazard_context();
  // Else use max_parallel_hazard's search logic, but stop on RESTRICTED
  context.max_hazard = PROPARALLEL_SAFE;
  context.max_interesting = PROPARALLEL_RESTRICTED;
  context.safe_param_ids = null;
  // The params that refer to the same or parent query level are considered
  // parallel-safe.  The idea is that we compute such params at Gather or
  // Gather Merge node and pass their value to workers.
  for (proot = root; proot !== null; proot = proot.parent_root) {
    for (let l__state = { l: proot.init_plans, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const initsubplan: SubPlan = l.ptr_value;
      context.safe_param_ids = list_concat(context.safe_param_ids, initsubplan.setParam);
    }
  }
  return !max_parallel_hazard_walker(node, context);
}

/** core logic for all parallel-hazard checks */
export function max_parallel_hazard_test(proparallel: number, context: max_parallel_hazard_context): boolean {
  switch (proparallel) {
    case PROPARALLEL_SAFE:
      // nothing to see here, move along
      break;
    case PROPARALLEL_RESTRICTED:
      // increase max_hazard to RESTRICTED
      context.max_hazard = proparallel;
      // done if we are not expecting any unsafe functions
      if (context.max_interesting === proparallel) {
        return true;
      }
      break;
    case PROPARALLEL_UNSAFE:
      context.max_hazard = proparallel;
      // we're always done at the first unsafe construct
      return true;
    default:
      throw elog(21, $c, 893, 'max_parallel_hazard_test')("unrecognized proparallel value \"%c\"", proparallel);
      break;
  }
  return false;
}

/** check_functions_in_node callback */
export function max_parallel_hazard_checker(func_id: Oid, context: any): boolean {
  return max_parallel_hazard_test(func_parallel(func_id), context);
}

export function max_parallel_hazard_walker(node: Node, context: max_parallel_hazard_context): boolean {
  if (node === null) {
    return false;
  }
  // Check for hazardous functions in node itself
  if (check_functions_in_node(node, max_parallel_hazard_checker, context)) {
    return true;
  }
  // It should be OK to treat MinMaxExpr as parallel-safe, since btree
  // opclass support functions are generally parallel-safe.  XmlExpr is a
  // bit more dubious but we can probably get away with it.  We err on the
  // side of caution by treating CoerceToDomain as parallel-restricted.
  // (Note: in principle that's wrong because a domain constraint could
  // contain a parallel-unsafe function; but useful constraints probably
  // never would have such, and assuming they do would cripple use of
  // parallel query in the presence of domain types.)  SQLValueFunction
  // should be safe in all cases.  NextValueExpr is parallel-unsafe.
  if (node.type === T_CoerceToDomain) {
    if (max_parallel_hazard_test(PROPARALLEL_RESTRICTED, context)) {
      return true;
    }
  } else if (node.type === T_NextValueExpr) {
    if (max_parallel_hazard_test(PROPARALLEL_UNSAFE, context)) {
      return true;
    }
  // Treat window functions as parallel-restricted because we aren't sure
  // whether the input row ordering is fully deterministic, and the output
  // of window functions might vary across workers if not.  (In some cases,
  // like where the window frame orders by a primary key, we could relax
  // this restriction.  But it doesn't currently seem worth expending extra
  // effort to do so.)
  } else if (node.type === T_WindowFunc) {
    if (max_parallel_hazard_test(PROPARALLEL_RESTRICTED, context)) {
      return true;
    }
  // As a notational convenience for callers, look through RestrictInfo.
  } else if (node.type === T_RestrictInfo) {
    const rinfo: RestrictInfo = node as any as RestrictInfo;
    return max_parallel_hazard_walker(rinfo.clause as any as Node, context);
  // Really we should not see SubLink during a max_interesting == restricted
  // scan, but if we do, return true.
  } else if (node.type === T_SubLink) {
    if (max_parallel_hazard_test(PROPARALLEL_RESTRICTED, context)) {
      return true;
    }
  // Only parallel-safe SubPlans can be sent to workers.  Within the
  // testexpr of the SubPlan, Params representing the output columns of the
  // subplan can be treated as parallel-safe, so temporarily add their IDs
  // to the safe_param_ids list while examining the testexpr.
  } else if (node.type === T_SubPlan) {
    const subplan: SubPlan = node as any as SubPlan;
    let save_safe_param_ids: List = null;
    if (!subplan.parallel_safe && max_parallel_hazard_test(PROPARALLEL_RESTRICTED, context)) {
      return true;
    }
    save_safe_param_ids = context.safe_param_ids;
    context.safe_param_ids = list_concat_copy(context.safe_param_ids, subplan.paramIds);
    if (max_parallel_hazard_walker(subplan.testexpr, context)) {
      return true; // no need to restore safe_param_ids
    }
    list_free(context.safe_param_ids);
    context.safe_param_ids = save_safe_param_ids;
    // we must also check args, but no special Param treatment there
    if (max_parallel_hazard_walker(subplan.args as any as Node, context)) {
      return true;
    }
    // don't want to recurse normally, so we're done
    return false;
  // We can't pass Params to workers at the moment either, so they are also
  // parallel-restricted, unless they are PARAM_EXTERN Params or are
  // PARAM_EXEC Params listed in safe_param_ids, meaning they could be
  // either generated within workers or can be computed by the leader and
  // then their value can be passed to workers.
  } else if (node.type === T_Param) {
    const param: Param = node as any as Param;
    if (param.paramkind === PARAM_EXTERN) {
      return false;
    }
    if (param.paramkind !== PARAM_EXEC || !list_member_int(context.safe_param_ids, param.paramid)) {
      if (max_parallel_hazard_test(PROPARALLEL_RESTRICTED, context)) {
        return true;
      }
    }
    return false; // nothing to recurse to
  // When we're first invoked on a completely unplanned tree, we must
  // recurse into subqueries so to as to locate parallel-unsafe constructs
  // anywhere in the tree.
  } else if (node.type === T_Query) {
    const query: Query = node as any as Query;
    // SELECT FOR UPDATE/SHARE must be treated as unsafe
    if (query.rowMarks !== null) {
      context.max_hazard = PROPARALLEL_UNSAFE;
      return true;
    }
    // Recurse into subselects
    return query_tree_walker_impl(query, max_parallel_hazard_walker as any, context, 0);
  }
  // Recurse to check arguments
  return expression_tree_walker_impl(node, max_parallel_hazard_walker as any, context);
}

// Check clauses for nonstrict functions

/**
 * contain_nonstrict_functions
 *   Recursively search for nonstrict functions within a clause.
 *
 * Returns true if any nonstrict construct is found --- ie, anything that
 * could produce non-NULL output with a NULL input.
 *
 * The idea here is that the caller has verified that the expression contains
 * one or more Var or Param nodes (as appropriate for the caller's need), and
 * now wishes to prove that the expression result will be NULL if any of these
 * inputs is NULL.  If we return false, then the proof succeeded.
 */
export function contain_nonstrict_functions(clause: Node): boolean {
  return contain_nonstrict_functions_walker(clause, null);
}

export function contain_nonstrict_functions_checker(func_id: Oid, context: any): boolean {
  return !func_strict(func_id);
}

export function contain_nonstrict_functions_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Aggref) {
    // an aggregate could return non-null with null input
    return true;
  } else if (node.type === T_GroupingFunc) {
    // A GroupingFunc doesn't evaluate its arguments, and therefore must
    // be treated as nonstrict.
    return true;
  } else if (node.type === T_WindowFunc) {
    // a window function could return non-null with null input
    return true;
  } else if (node.type === T_SubscriptingRef) {
    const sbsref: SubscriptingRef = node as any as SubscriptingRef;
    let sbsroutines: SubscriptRoutines = null;
    // Subscripting assignment is always presumed nonstrict
    if (sbsref.refassgnexpr !== null) {
      return true;
    }
    // Otherwise we must look up the subscripting support methods
    sbsroutines = getSubscriptingRoutines(sbsref.refcontainertype, null);
    if (!(sbsroutines !== null && sbsroutines.fetch_strict)) {
      return true;
    }
    // else fall through to check args
  } else if (node.type === T_DistinctExpr) {
    // IS DISTINCT FROM is inherently non-strict
    return true;
  } else if (node.type === T_NullIfExpr) {
    // NULLIF is inherently non-strict
    return true;
  } else if (node.type === T_ScalarArrayOpExpr) {
    const expr: ScalarArrayOpExpr = node as any as ScalarArrayOpExpr;
    if (!is_strict_saop(expr, false)) {
      return true;
    }
    // else fall through to check args
  } else if (node.type === T_BoolExpr) {
    const expr: BoolExpr = node as any as BoolExpr;
    switch (expr.boolop) {
      case AND_EXPR:
      case OR_EXPR:
        // AND, OR are inherently non-strict
        return true;
      default:
        break;
    }
  } else if (node.type === T_SubLink) {
    // In some cases a sublink might be strict, but in general not
    return true;
  } else if (node.type === T_SubPlan) {
    return true;
  } else if (node.type === T_AlternativeSubPlan) {
    return true;
  } else if (node.type === T_FieldStore) {
    return true;
  } else if (node.type === T_CoerceViaIO) {
    // CoerceViaIO is strict regardless of whether the I/O functions are,
    // so we should skip check_functions_in_node() and just fall through
    // to check the arguments.
  } else if (node.type === T_ArrayCoerceExpr) {
    // ArrayCoerceExpr is strict at the array level, regardless of what
    // the per-element expression is; so we should ignore elemexpr and
    // recurse only into the arg.
    return contain_nonstrict_functions_walker((node as any as ArrayCoerceExpr).arg as any as Node, context);
  } else if (node.type === T_CaseExpr) {
    return true;
  } else if (node.type === T_ArrayExpr) {
    return true;
  } else if (node.type === T_RowExpr) {
    return true;
  } else if (node.type === T_RowCompareExpr) {
    return true;
  } else if (node.type === T_CoalesceExpr) {
    return true;
  } else if (node.type === T_MinMaxExpr) {
    return true;
  } else if (node.type === T_XmlExpr) {
    return true;
  } else if (node.type === T_NullTest) {
    return true;
  } else if (node.type === T_BooleanTest) {
    return true;
  } else if (node.type === T_JsonConstructorExpr) {
    return true;
  } else {
    // Check other function-containing nodes
    if (check_functions_in_node(node, contain_nonstrict_functions_checker, context)) {
      return true;
    }
  }
  return expression_tree_walker_impl(node, contain_nonstrict_functions_walker, context);
}

// Check clauses for Params

/**
 * contain_exec_param
 *   Recursively search for PARAM_EXEC Params within a clause.
 *
 * Returns true if the clause contains any PARAM_EXEC Param with a paramid
 * appearing in the given list of Param IDs.  Does not descend into
 * subqueries!
 */
export function contain_exec_param(clause: Node, param_ids: List): boolean {
  return contain_exec_param_walker(clause, param_ids);
}

export function contain_exec_param_walker(node: Node, param_ids: List): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Param) {
    const p: Param = node as any as Param;
    if (p.paramkind === PARAM_EXEC && list_member_int(param_ids, p.paramid)) {
      return true;
    }
  }
  return expression_tree_walker_impl(node, contain_exec_param_walker as any, param_ids);
}

// Check clauses for context-dependent nodes

/**
 * contain_context_dependent_node
 *   Recursively search for context-dependent nodes within a clause.
 *
 * CaseTestExpr nodes must appear directly within the corresponding CaseExpr,
 * not nested within another one, or they'll see the wrong test value.  If one
 * appears "bare" in the arguments of a SQL function, then we can't inline the
 * SQL function for fear of creating such a situation.  The same applies for
 * CaseTestExpr used within the elemexpr of an ArrayCoerceExpr or the coercion
 * of a JsonConstructorExpr.
 *
 * CoerceToDomainValue would have the same issue if domain CHECK expressions
 * could get inlined into larger expressions, but presently that's impossible.
 * Still, it might be allowed in future, or other node types with similar
 * issues might get invented.  So give this function a generic name, and set
 * up the recursion state to allow multiple flag bits.
 */
export function contain_context_dependent_node(clause: Node): boolean {
  const flags = [0];
  return contain_context_dependent_node_walker(clause, flags);
}

/** CaseTestExpr okay here? */
export function contain_context_dependent_node_walker(node: Node, flags: Arr<number>): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_CaseTestExpr) {
    return (flags[0] & CCDN_CASETESTEXPR_OK) === 0;
  } else if (node.type === T_CaseExpr) {
    const caseexpr: CaseExpr = node as any as CaseExpr;
    // If this CASE doesn't have a test expression, then it doesn't create
    // a context in which CaseTestExprs should appear, so just fall
    // through and treat it as a generic expression node.
    if (caseexpr.arg) {
      const save_flags: number = flags[0];
      let res: boolean = false;
      // Note: in principle, we could distinguish the various sub-parts
      // of a CASE construct and set the flag bit only for some of them,
      // since we are only expecting CaseTestExprs to appear in the
      // "expr" subtree of the CaseWhen nodes.  But it doesn't really
      // seem worth any extra code.  If there are any bare CaseTestExprs
      // elsewhere in the CASE, something's wrong already.
      flags[0] |= CCDN_CASETESTEXPR_OK;
      res = expression_tree_walker_impl(node, contain_context_dependent_node_walker as any, typed(flags, "i32"));
      flags[0] = save_flags;
      return res;
    }
  } else if (node.type === T_ArrayCoerceExpr) {
    const ac: ArrayCoerceExpr = node as any as ArrayCoerceExpr;
    let save_flags: number = 0;
    let res: boolean = false;
    // Check the array expression
    if (contain_context_dependent_node_walker(ac.arg as any as Node, flags)) {
      return true;
    }
    // Check the elemexpr, which is allowed to contain CaseTestExpr
    save_flags = flags[0];
    flags[0] |= CCDN_CASETESTEXPR_OK;
    res = contain_context_dependent_node_walker(ac.elemexpr as any as Node, flags);
    flags[0] = save_flags;
    return res;
  } else if (node.type === T_JsonConstructorExpr) {
    const jce: JsonConstructorExpr = node as any as JsonConstructorExpr;
    let save_flags: number = 0;
    let res: boolean = false;
    // Check the args and func expressions
    if (contain_context_dependent_node_walker(jce.args as any as Node, flags)) {
      return true;
    }
    if (contain_context_dependent_node_walker(jce.func as any as Node, flags)) {
      return true;
    }
    // Check the coercion, which is allowed to contain CaseTestExpr
    save_flags = flags[0];
    flags[0] |= CCDN_CASETESTEXPR_OK;
    res = contain_context_dependent_node_walker(jce.coercion as any as Node, flags);
    flags[0] = save_flags;
    return res;
  }
  return expression_tree_walker_impl(node, contain_context_dependent_node_walker as any, typed(flags, "i32"));
}

// Check clauses for Vars passed to non-leakproof functions

/**
 * contain_leaked_vars
 *   Recursively scan a clause to discover whether it contains any Var
 *   nodes (of the current query level) that are passed as arguments to
 *   leaky functions.
 *
 * Returns true if the clause contains any non-leakproof functions that are
 * passed Var nodes of the current query level, and which might therefore leak
 * data.  Such clauses must be applied after any lower-level security barrier
 * clauses.
 *
 * We might find a leaky function that is passed a CaseTestExpr or internal
 * Param.  Those cases are dangerous since the CaseTestExpr or Param might
 * represent the value of a Var.  We do not go to the trouble of figuring
 * out whether it actually does; we just deem the clause leaky.
 */
export function contain_leaked_vars(clause: Node): boolean {
  return contain_leaked_vars_walker(clause, null);
}

export function contain_leaked_vars_checker(func_id: Oid, context: any): boolean {
  return !get_func_leakproof(func_id);
}

export function contain_leaked_vars_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  switch (node.type) {
    case T_Var:
    case T_Const:
    case T_Param:
    case T_ArrayExpr:
    case T_FieldSelect:
    case T_FieldStore:
    case T_NamedArgExpr:
    case T_BoolExpr:
    case T_RelabelType:
    case T_CollateExpr:
    case T_CaseExpr:
    case T_CaseTestExpr:
    case T_RowExpr:
    case T_SQLValueFunction:
    case T_NullTest:
    case T_BooleanTest:
    case T_NextValueExpr:
    case T_ReturningExpr:
    case T_List:
      // We know these node types don't contain function calls; but
      // something further down in the node tree might.
      break;
    case T_FuncExpr:
    case T_OpExpr:
    case T_DistinctExpr:
    case T_NullIfExpr:
    case T_ScalarArrayOpExpr:
    case T_CoerceViaIO:
    case T_ArrayCoerceExpr:
      // If node contains a leaky function call, and there's any Var or
      // Var-representative node underneath it, reject.
      if (check_functions_in_node(node, contain_leaked_vars_checker, context) && contain_var_or_representative(node)) {
        return true;
      }
      break;
    case T_SubscriptingRef:
      {
        const sbsref: SubscriptingRef = node as any as SubscriptingRef;
        let sbsroutines: SubscriptRoutines = null;
        // Consult the subscripting support method info
        sbsroutines = getSubscriptingRoutines(sbsref.refcontainertype, null);
        if (sbsroutines === null || !(sbsref.refassgnexpr !== null ? sbsroutines.store_leakproof : sbsroutines.fetch_leakproof)) {
          // Node is leaky, so reject if it contains Vars
          if (contain_var_or_representative(node)) {
            return true;
          }
        }
      }
      break;
    case T_RowCompareExpr:
      {
        // It's worth special-casing this because a leaky comparison
        // function only compromises one pair of row elements, which
        // might not contain Vars while others do.
        const rcexpr: RowCompareExpr = node as any as RowCompareExpr;
        let opid: ListCell = null;
        let larg: ListCell = null;
        let rarg: ListCell = null;
        for (let opid__state = { l1: rcexpr.opnos, l2: rcexpr.largs, l3: rcexpr.rargs, i: 0 } as ForThreeState; (opid = opid__state.l1 !== null && opid__state.i < opid__state.l1.length ? ListCell.at(opid__state.l1.elements, opid__state.i) : null, larg = opid__state.l2 !== null && opid__state.i < opid__state.l2.length ? ListCell.at(opid__state.l2.elements, opid__state.i) : null, rarg = opid__state.l3 !== null && opid__state.i < opid__state.l3.length ? ListCell.at(opid__state.l3.elements, opid__state.i) : null, opid !== null && larg !== null && rarg !== null); opid__state.i++) {
          const funcid: Oid = get_opcode(opid.oid_value);
          if (!get_func_leakproof(funcid) && (contain_var_or_representative(larg.ptr_value) || contain_var_or_representative(rarg.ptr_value))) {
            return true;
          }
        }
      }
      break;
    case T_MinMaxExpr:
      {
        // MinMaxExpr is leakproof if the comparison function it calls
        // is leakproof.
        const minmaxexpr: MinMaxExpr = node as any as MinMaxExpr;
        let typentry: TypeCacheEntry = null;
        let leakproof: boolean = false;
        // Look up the btree comparison function for the datatype
        typentry = lookup_type_cache(minmaxexpr.minmaxtype, TYPECACHE_CMP_PROC);
        if (typentry.cmp_proc !== 0) {
          leakproof = get_func_leakproof(typentry.cmp_proc);
        } else {
          // The executor will throw an error, but here we just
          // treat the missing function as leaky.
          leakproof = false;
        }
        if (!leakproof && contain_var_or_representative(minmaxexpr.args as any as Node)) {
          return true;
        }
      }
      break;
    case T_CurrentOfExpr:
      // WHERE CURRENT OF doesn't contain leaky function calls.
      // Moreover, it is essential that this is considered non-leaky,
      // since the planner must always generate a TID scan when CURRENT
      // OF is present -- cf. cost_tidscan.
      return false;
    default:
      // If we don't recognize the node tag, assume it might be leaky.
      // This prevents an unexpected security hole if someone adds a new
      // node type that can call a function.
      return true;
  }
  return expression_tree_walker_impl(node, contain_leaked_vars_walker, context);
}

// Nullability analysis

/**
 * find_nonnullable_rels
 *   Determine which base rels are forced nonnullable by given clause.
 *
 * Returns the set of all Relids that are referenced in the clause in such
 * a way that the clause cannot possibly return TRUE if any of these Relids
 * is an all-NULL row.  (It is OK to err on the side of conservatism; hence
 * the analysis here is simplistic.)
 *
 * The semantics here are subtly different from contain_nonstrict_functions:
 * that function is concerned with NULL results from arbitrary expressions,
 * but here we assume that the input is a Boolean expression, and wish to
 * see if NULL inputs will provably cause a FALSE-or-NULL result.  We expect
 * the expression to have been AND/OR flattened and converted to implicit-AND
 * format.
 *
 * Note: this function is largely duplicative of find_nonnullable_vars().
 * The reason not to simplify this function into a thin wrapper around
 * find_nonnullable_vars() is that the tested conditions really are different:
 * a clause like "t1.v1 IS NOT NULL OR t1.v2 IS NOT NULL" does not prove
 * that either v1 or v2 can't be NULL, but it does prove that the t1 row
 * as a whole can't be all-NULL.  Also, the behavior for PHVs is different.
 *
 * top_level is true while scanning top-level AND/OR structure; here, showing
 * the result is either FALSE or NULL is good enough.  top_level is false when
 * we have descended below a NOT or a strict function: now we must be able to
 * prove that the subexpression goes to NULL.
 *
 * We don't use expression_tree_walker here because we don't want to descend
 * through very many kinds of nodes; only the ones we can be sure are strict.
 */
export function find_nonnullable_rels(clause: Node): Bitmapset {
  return find_nonnullable_rels_walker(clause, true);
}

export function find_nonnullable_rels_walker(node: Node, top_level: boolean): Bitmapset {
  let result: Bitmapset = null;
  let l: ListCell = null;
  if (node === null) {
    return null;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    if (var_.varlevelsup === 0) {
      result = bms_make_singleton(var_.varno);
    }
  } else if (node.type === T_List) {
    // At top level, we are examining an implicit-AND list: if any of the
    // arms produces FALSE-or-NULL then the result is FALSE-or-NULL. If
    // not at top level, we are examining the arguments of a strict
    // function: if any of them produce NULL then the result of the
    // function must be NULL.  So in both cases, the set of nonnullable
    // rels is the union of those found in the arms, and we pass down the
    // top_level flag unmodified.
    for (let l__state = { l: node as any as List, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      result = bms_join(result, find_nonnullable_rels_walker(l.ptr_value, top_level));
    }
  } else if (node.type === T_FuncExpr) {
    const expr: FuncExpr = node as any as FuncExpr;
    if (func_strict(expr.funcid)) {
      result = find_nonnullable_rels_walker(expr.args as any as Node, false);
    }
  } else if (node.type === T_OpExpr) {
    const expr: OpExpr = node as any as OpExpr;
    set_opfuncid(expr);
    if (func_strict(expr.opfuncid)) {
      result = find_nonnullable_rels_walker(expr.args as any as Node, false);
    }
  } else if (node.type === T_ScalarArrayOpExpr) {
    const expr: ScalarArrayOpExpr = node as any as ScalarArrayOpExpr;
    if (is_strict_saop(expr, top_level)) {
      result = find_nonnullable_rels_walker(expr.args as any as Node, false);
    }
  } else if (node.type === T_BoolExpr) {
    const expr: BoolExpr = node as any as BoolExpr;
    switch (expr.boolop) {
      case AND_EXPR:
        // At top level we can just recurse (to the List case)
        if (top_level) {
          result = find_nonnullable_rels_walker(expr.args as any as Node, top_level);
          break;
        }
        // Below top level, even if one arm produces NULL, the result
        // could be FALSE (hence not NULL).  However, if *all* the
        // arms produce NULL then the result is NULL, so we can take
        // the intersection of the sets of nonnullable rels, just as
        // for OR.  Fall through to share code.
      case OR_EXPR:
        // OR is strict if all of its arms are, so we can take the
        // intersection of the sets of nonnullable rels for each arm.
        // This works for both values of top_level.
        for (let l__state = { l: expr.args, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          let subresult: Bitmapset = null;
          subresult = find_nonnullable_rels_walker(l.ptr_value, top_level);
          if (result === null) {
            // first subresult?
            result = subresult;
          } else {
            result = bms_int_members(result, subresult);
          }
          // If the intersection is empty, we can stop looking. This
          // also justifies the test for first-subresult above.
          if (result === null) {
            break;
          }
        }
        break;
      case NOT_EXPR:
        // NOT will return null if its arg is null
        result = find_nonnullable_rels_walker(expr.args as any as Node, false);
        break;
      default:
        throw elog(21, $c, 1691, 'find_nonnullable_rels_walker')("unrecognized boolop: %d", expr.boolop | 0);
        break;
    }
  } else if (node.type === T_RelabelType) {
    const expr: RelabelType = node as any as RelabelType;
    result = find_nonnullable_rels_walker(expr.arg as any as Node, top_level);
  } else if (node.type === T_CoerceViaIO) {
    // not clear this is useful, but it can't hurt
    const expr: CoerceViaIO = node as any as CoerceViaIO;
    result = find_nonnullable_rels_walker(expr.arg as any as Node, top_level);
  } else if (node.type === T_ArrayCoerceExpr) {
    // ArrayCoerceExpr is strict at the array level; ignore elemexpr
    const expr: ArrayCoerceExpr = node as any as ArrayCoerceExpr;
    result = find_nonnullable_rels_walker(expr.arg as any as Node, top_level);
  } else if (node.type === T_ConvertRowtypeExpr) {
    // not clear this is useful, but it can't hurt
    const expr: ConvertRowtypeExpr = node as any as ConvertRowtypeExpr;
    result = find_nonnullable_rels_walker(expr.arg as any as Node, top_level);
  } else if (node.type === T_CollateExpr) {
    const expr: CollateExpr = node as any as CollateExpr;
    result = find_nonnullable_rels_walker(expr.arg as any as Node, top_level);
  } else if (node.type === T_NullTest) {
    // IS NOT NULL can be considered strict, but only at top level
    const expr: NullTest = node as any as NullTest;
    if (top_level && expr.nulltesttype === IS_NOT_NULL && !expr.argisrow) {
      result = find_nonnullable_rels_walker(expr.arg as any as Node, false);
    }
  } else if (node.type === T_BooleanTest) {
    // Boolean tests that reject NULL are strict at top level
    const expr: BooleanTest = node as any as BooleanTest;
    if (top_level && (expr.booltesttype === IS_TRUE || expr.booltesttype === IS_FALSE || expr.booltesttype === IS_NOT_UNKNOWN)) {
      result = find_nonnullable_rels_walker(expr.arg as any as Node, false);
    }
  } else if (node.type === T_SubPlan) {
    const splan: SubPlan = node as any as SubPlan;
    // For some types of SubPlan, we can infer strictness from Vars in the
    // testexpr (the LHS of the original SubLink).
    //
    // For ANY_SUBLINK, if the subquery produces zero rows, the result is
    // always FALSE.  If the subquery produces more than one row, the
    // per-row results of the testexpr are combined using OR semantics.
    // Hence ANY_SUBLINK can be strict only at top level, but there it's
    // as strict as the testexpr is.
    //
    // For ROWCOMPARE_SUBLINK, if the subquery produces zero rows, the
    // result is always NULL.  Otherwise, the result is as strict as the
    // testexpr is.  So we can check regardless of top_level.
    //
    // We can't prove anything for other sublink types (in particular,
    // note that ALL_SUBLINK will return TRUE if the subquery is empty).
    if (top_level && splan.subLinkType === ANY_SUBLINK || splan.subLinkType === ROWCOMPARE_SUBLINK) {
      result = find_nonnullable_rels_walker(splan.testexpr, top_level);
    }
  } else if (node.type === T_PlaceHolderVar) {
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    // If the contained expression forces any rels non-nullable, so does
    // the PHV.
    result = find_nonnullable_rels_walker(phv.phexpr as any as Node, top_level);
    // If the PHV's syntactic scope is exactly one rel, it will be forced
    // to be evaluated at that rel, and so it will behave like a Var of
    // that rel: if the rel's entire output goes to null, so will the PHV.
    // (If the syntactic scope is a join, we know that the PHV will go to
    // null if the whole join does; but that is AND semantics while we
    // need OR semantics for find_nonnullable_rels' result, so we can't do
    // anything with the knowledge.)
    if (phv.phlevelsup === 0 && bms_membership(phv.phrels) === BMS_SINGLETON) {
      result = bms_add_members(result, phv.phrels);
    }
  }
  return result;
}

/**
 * find_nonnullable_vars
 *   Determine which Vars are forced nonnullable by given clause.
 *
 * Returns the set of all level-zero Vars that are referenced in the clause in
 * such a way that the clause cannot possibly return TRUE if any of these Vars
 * is NULL.  (It is OK to err on the side of conservatism; hence the analysis
 * here is simplistic.)
 *
 * The semantics here are subtly different from contain_nonstrict_functions:
 * that function is concerned with NULL results from arbitrary expressions,
 * but here we assume that the input is a Boolean expression, and wish to
 * see if NULL inputs will provably cause a FALSE-or-NULL result.  We expect
 * the expression to have been AND/OR flattened and converted to implicit-AND
 * format (but the results are still good if it wasn't AND/OR flattened).
 *
 * Attnos of the identified Vars are returned in a multibitmapset (a List of
 * Bitmapsets).  List indexes correspond to relids (varnos), while the per-rel
 * Bitmapsets hold varattnos offset by FirstLowInvalidHeapAttributeNumber.
 *
 * top_level is true while scanning top-level AND/OR structure; here, showing
 * the result is either FALSE or NULL is good enough.  top_level is false when
 * we have descended below a NOT or a strict function: now we must be able to
 * prove that the subexpression goes to NULL.
 *
 * We don't use expression_tree_walker here because we don't want to descend
 * through very many kinds of nodes; only the ones we can be sure are strict.
 */
export function find_nonnullable_vars(clause: Node): List {
  return find_nonnullable_vars_walker(clause, true);
}

export function find_nonnullable_vars_walker(node: Node, top_level: boolean): List {
  let result: List = null;
  let l: ListCell = null;
  if (node === null) {
    return null;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    if (var_.varlevelsup === 0) {
      result = mbms_add_member(result, var_.varno, var_.varattno - FirstLowInvalidHeapAttributeNumber);
    }
  } else if (node.type === T_List) {
    // At top level, we are examining an implicit-AND list: if any of the
    // arms produces FALSE-or-NULL then the result is FALSE-or-NULL. If
    // not at top level, we are examining the arguments of a strict
    // function: if any of them produce NULL then the result of the
    // function must be NULL.  So in both cases, the set of nonnullable
    // vars is the union of those found in the arms, and we pass down the
    // top_level flag unmodified.
    for (let l__state = { l: node as any as List, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      result = mbms_add_members(result, find_nonnullable_vars_walker(l.ptr_value, top_level));
    }
  } else if (node.type === T_FuncExpr) {
    const expr: FuncExpr = node as any as FuncExpr;
    if (func_strict(expr.funcid)) {
      result = find_nonnullable_vars_walker(expr.args as any as Node, false);
    }
  } else if (node.type === T_OpExpr) {
    const expr: OpExpr = node as any as OpExpr;
    set_opfuncid(expr);
    if (func_strict(expr.opfuncid)) {
      result = find_nonnullable_vars_walker(expr.args as any as Node, false);
    }
  } else if (node.type === T_ScalarArrayOpExpr) {
    const expr: ScalarArrayOpExpr = node as any as ScalarArrayOpExpr;
    if (is_strict_saop(expr, top_level)) {
      result = find_nonnullable_vars_walker(expr.args as any as Node, false);
    }
  } else if (node.type === T_BoolExpr) {
    const expr: BoolExpr = node as any as BoolExpr;
    switch (expr.boolop) {
      case AND_EXPR:
        // At top level we can just recurse (to the List case), since
        // the result should be the union of what we can prove in each
        // arm.
        if (top_level) {
          result = find_nonnullable_vars_walker(expr.args as any as Node, top_level);
          break;
        }
        // Below top level, even if one arm produces NULL, the result
        // could be FALSE (hence not NULL).  However, if *all* the
        // arms produce NULL then the result is NULL, so we can take
        // the intersection of the sets of nonnullable vars, just as
        // for OR.  Fall through to share code.
      case OR_EXPR:
        // OR is strict if all of its arms are, so we can take the
        // intersection of the sets of nonnullable vars for each arm.
        // This works for both values of top_level.
        for (let l__state = { l: expr.args, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          let subresult: List = null;
          subresult = find_nonnullable_vars_walker(l.ptr_value, top_level);
          if (result === null) {
            // first subresult?
            result = subresult;
          } else {
            result = mbms_int_members(result, subresult);
          }
          // If the intersection is empty, we can stop looking. This
          // also justifies the test for first-subresult above.
          if (result === null) {
            break;
          }
        }
        break;
      case NOT_EXPR:
        // NOT will return null if its arg is null
        result = find_nonnullable_vars_walker(expr.args as any as Node, false);
        break;
      default:
        throw elog(21, $c, 1949, 'find_nonnullable_vars_walker')("unrecognized boolop: %d", expr.boolop | 0);
        break;
    }
  } else if (node.type === T_RelabelType) {
    const expr: RelabelType = node as any as RelabelType;
    result = find_nonnullable_vars_walker(expr.arg as any as Node, top_level);
  } else if (node.type === T_CoerceViaIO) {
    // not clear this is useful, but it can't hurt
    const expr: CoerceViaIO = node as any as CoerceViaIO;
    result = find_nonnullable_vars_walker(expr.arg as any as Node, false);
  } else if (node.type === T_ArrayCoerceExpr) {
    // ArrayCoerceExpr is strict at the array level; ignore elemexpr
    const expr: ArrayCoerceExpr = node as any as ArrayCoerceExpr;
    result = find_nonnullable_vars_walker(expr.arg as any as Node, top_level);
  } else if (node.type === T_ConvertRowtypeExpr) {
    // not clear this is useful, but it can't hurt
    const expr: ConvertRowtypeExpr = node as any as ConvertRowtypeExpr;
    result = find_nonnullable_vars_walker(expr.arg as any as Node, top_level);
  } else if (node.type === T_CollateExpr) {
    const expr: CollateExpr = node as any as CollateExpr;
    result = find_nonnullable_vars_walker(expr.arg as any as Node, top_level);
  } else if (node.type === T_NullTest) {
    // IS NOT NULL can be considered strict, but only at top level
    const expr: NullTest = node as any as NullTest;
    if (top_level && expr.nulltesttype === IS_NOT_NULL && !expr.argisrow) {
      result = find_nonnullable_vars_walker(expr.arg as any as Node, false);
    }
  } else if (node.type === T_BooleanTest) {
    // Boolean tests that reject NULL are strict at top level
    const expr: BooleanTest = node as any as BooleanTest;
    if (top_level && (expr.booltesttype === IS_TRUE || expr.booltesttype === IS_FALSE || expr.booltesttype === IS_NOT_UNKNOWN)) {
      result = find_nonnullable_vars_walker(expr.arg as any as Node, false);
    }
  } else if (node.type === T_SubPlan) {
    const splan: SubPlan = node as any as SubPlan;
    // See analysis in find_nonnullable_rels_walker
    if (top_level && splan.subLinkType === ANY_SUBLINK || splan.subLinkType === ROWCOMPARE_SUBLINK) {
      result = find_nonnullable_vars_walker(splan.testexpr, top_level);
    }
  } else if (node.type === T_PlaceHolderVar) {
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    result = find_nonnullable_vars_walker(phv.phexpr as any as Node, top_level);
  }
  return result;
}

/**
 * find_forced_null_vars
 *   Determine which Vars must be NULL for the given clause to return TRUE.
 *
 * This is the complement of find_nonnullable_vars: find the level-zero Vars
 * that must be NULL for the clause to return TRUE.  (It is OK to err on the
 * side of conservatism; hence the analysis here is simplistic.  In fact,
 * we only detect simple "var IS NULL" tests at the top level.)
 *
 * As with find_nonnullable_vars, we return the varattnos of the identified
 * Vars in a multibitmapset.
 */
export function find_forced_null_vars(node: Node): List {
  let result: List = null;
  let var_: Var = null;
  let l: ListCell = null;
  if (node === null) {
    return null;
  }
  // Check single-clause cases using subroutine
  var_ = find_forced_null_var(node);
  if (var_) {
    result = mbms_add_member(result, var_.varno, var_.varattno - FirstLowInvalidHeapAttributeNumber);
  // Otherwise, handle AND-conditions
  } else if (node.type === T_List) {
    // At top level, we are examining an implicit-AND list: if any of the
    // arms produces FALSE-or-NULL then the result is FALSE-or-NULL.
    for (let l__state = { l: node as any as List, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      result = mbms_add_members(result, find_forced_null_vars(l.ptr_value));
    }
  } else if (node.type === T_BoolExpr) {
    const expr: BoolExpr = node as any as BoolExpr;
    // We don't bother considering the OR case, because it's fairly
    // unlikely anyone would write "v1 IS NULL OR v1 IS NULL". Likewise,
    // the NOT case isn't worth expending code on.
    if (expr.boolop === AND_EXPR) {
      // At top level we can just recurse (to the List case)
      result = find_forced_null_vars(expr.args as any as Node);
    }
  }
  return result;
}

/**
 * find_forced_null_var
 *   Return the Var forced null by the given clause, or NULL if it's
 *   not an IS NULL-type clause.  For success, the clause must enforce
 *   *only* nullness of the particular Var, not any other conditions.
 *
 * This is just the single-clause case of find_forced_null_vars(), without
 * any allowance for AND conditions.  It's used by prepjointree.c on
 * individual qual clauses.  The reason for not just applying
 * find_forced_null_vars() is that if an AND of an IS NULL clause with
 * something else were to somehow survive AND/OR flattening, prepjointree.c
 * might get fooled into discarding the whole clause when only the IS NULL
 * part of it had been proved redundant.
 */
export function find_forced_null_var(node: Node): Var {
  if (node === null) {
    return null;
  }
  if (node.type === T_NullTest) {
    // check for var IS NULL
    const expr: NullTest = node as any as NullTest;
    if (expr.nulltesttype === IS_NULL && !expr.argisrow) {
      const var_: Var = expr.arg as any as Var;
      if (var_ !== null && (var_ as any as Node).type === T_Var && var_.varlevelsup === 0) {
        return var_;
      }
    }
  } else if (node.type === T_BooleanTest) {
    // var IS UNKNOWN is equivalent to var IS NULL
    const expr: BooleanTest = node as any as BooleanTest;
    if (expr.booltesttype === IS_UNKNOWN) {
      const var_: Var = expr.arg as any as Var;
      if (var_ !== null && (var_ as any as Node).type === T_Var && var_.varlevelsup === 0) {
        return var_;
      }
    }
  }
  return null;
}

/**
 * query_outputs_are_not_nullable
 *   Returns TRUE if the output values of the Query are certainly not NULL.
 *   All output columns must return non-NULL to answer TRUE.
 *
 * The reason this takes a Query, and not just an individual tlist expression,
 * is so that we can make use of the query's WHERE/ON clauses to prove it does
 * not return nulls.
 *
 * In current usage, the passed sub-Query hasn't yet been through any planner
 * processing.  This means that applying find_nonnullable_vars() to its WHERE
 * clauses isn't really ideal: for lack of const-simplification, we might be
 * unable to prove not-nullness in some cases where we could have proved it
 * afterwards.  However, we should not get any false positive results.
 *
 * Like the other forms of nullability analysis above, we can err on the
 * side of conservatism: if we're not sure, it's okay to return FALSE.
 */
export function query_outputs_are_not_nullable(query: Query): boolean {
  const safe_quals = [null] as Arr<List>;
  let nonnullable_vars: List = null;
  let computed_nonnullable_vars: boolean = false;
  // If the query contains set operations, punt.  The set ops themselves
  // couldn't introduce nulls that weren't in their inputs, but the tlist
  // present in the top-level query is just dummy and won't give us useful
  // info.  We could get an answer by recursing to examine each leaf query,
  // but for the moment it doesn't seem worth the extra complication.
  if (query.setOperations) {
    return false;
  }
  // If the query contains grouping sets, punt.  Grouping sets can introduce
  // NULL values, and we currently lack the PlannerInfo needed to flatten
  // grouping Vars in the query's outputs.
  if (query.groupingSets) {
    return false;
  }
  const subroot = new PlannerInfo();
  // We need a PlannerInfo to pass to expr_is_nonnullable.  Fortunately, we
  // can cons up an entirely dummy one, because only the "parse" link in the
  // struct is used by expr_is_nonnullable.
  subroot.parse = query;
  // Examine each targetlist entry to prove that it can't produce NULL.
  {
    let tle: TargetEntry = null;
    let tle__outerloop: TargetEntry = intPtr(1);
    for (; tle__outerloop; tle__outerloop = null) {
      for (let tle__state = { l: query.targetList, i: 0 } as ForEachState; tle__state.l !== null && tle__state.i < tle__state.l.length && (tle = ListCell.at(tle__state.l.elements, tle__state.i).ptr_value, true); tle__state.i++) {
        let expr: Expr = tle.expr;
        // Resjunk columns can be ignored: they don't produce output values
        if (tle.resjunk) {
          continue;
        }
        // Look through binary relabelings, since we know those don't
        // introduce nulls.
        while (expr !== null && (expr as any as Node).type === T_RelabelType) {
          expr = (expr as any as RelabelType).arg;
        }
        if (expr === null) {
          // paranoia
          return false;
        }
        // Since the subquery hasn't yet been through expression
        // preprocessing, we must explicitly flatten grouping Vars and join
        // alias Vars in the given expression.  Note that flatten_group_exprs
        // must be applied before flatten_join_alias_vars, as grouping Vars
        // can wrap join alias Vars.
        //
        // We must also apply flatten_join_alias_vars to the quals extracted
        // by find_subquery_safe_quals.  We do not need to apply
        // flatten_group_exprs to these quals, though, because grouping Vars
        // cannot appear in jointree quals.
        // We have verified that the query does not contain grouping sets,
        // meaning the grouping Vars will not have varnullingrels that need
        // preserving, so it's safe to use NULL as the root here.
        if (query.hasGroupRTE) {
          expr = flatten_group_exprs(null, query, expr as any as Node) as any as Expr;
        }
        // We won't be dealing with arbitrary expressions, so it's safe to use
        // NULL as the root, so long as adjust_standard_join_alias_expression
        // can handle everything the parser would make as a join alias
        // expression.
        expr = flatten_join_alias_vars(null, query, expr as any as Node) as any as Expr;
        // Check to see if the expr cannot be NULL.  Since we're on a raw
        // parse tree, we need to look up the not-null constraints from the
        // system catalogs.
        if (expr_is_nonnullable(subroot, expr, NOTNULL_SOURCE_CATALOG)) {
          continue;
        }
        // Note we can only prove things about this query's own Vars
        if ((expr as any as Node).type === T_Var && (expr as any as Var).varlevelsup === 0) {
          const var_: Var = expr as any as Var;
          // For a plain Var, even if that didn't work, we can conclude that
          // the Var is not nullable if find_nonnullable_vars can find a
          // "var IS NOT NULL" or similarly strict condition among the quals
          // on non-outerjoined-rels.  Compute the list of Vars having such
          // quals if we didn't already.
          if (!computed_nonnullable_vars) {
            find_subquery_safe_quals(query.jointree as any as Node, safe_quals);
            safe_quals[0] = flatten_join_alias_vars(null, query, safe_quals[0] as any as Node) as any as List;
            nonnullable_vars = find_nonnullable_vars(safe_quals[0] as any as Node);
            computed_nonnullable_vars = true;
          }
          if (!mbms_is_member(var_.varno, var_.varattno - FirstLowInvalidHeapAttributeNumber, nonnullable_vars)) {
            return false; // we failed to prove the Var non-null
          }
        } else {
          // Punt otherwise
          return false;
        }
      }
    }
  }
  return true;
}

/**
 * find_subquery_safe_quals
 *   Traverse jointree to locate quals on non-outerjoined-rels.
 *
 * We locate all WHERE and JOIN/ON quals that constrain the rels that are not
 * below the nullable side of any outer join, and add them to the *safe_quals
 * list (forming a list with implicit-AND semantics).  These quals can be used
 * to prove non-nullability of the subquery's outputs.
 *
 * Top-level caller must initialize *safe_quals to NIL.
 */
export function find_subquery_safe_quals(jtnode: Node, safe_quals: Arr<List>): void {
  if (jtnode === null) {
    return;
  }
  if (jtnode.type === T_RangeTblRef) {
    // Leaf node: nothing to do
    return;
  } else if (jtnode.type === T_FromExpr) {
    const f: FromExpr = jtnode as any as FromExpr;
    // All elements of the FROM list are allowable
    {
      let child_node: Node = null;
      let child_node__outerloop: Node = intPtr(1);
      for (; child_node__outerloop; child_node__outerloop = null) {
        for (let child_node__state = { l: f.fromlist, i: 0 } as ForEachState; child_node__state.l !== null && child_node__state.i < child_node__state.l.length && (child_node = ListCell.at(child_node__state.l.elements, child_node__state.i).ptr_value, true); child_node__state.i++) {
          find_subquery_safe_quals(child_node, safe_quals);
        }
      }
    }
    // ... and its WHERE quals are too
    if (f.quals) {
      safe_quals[0] = lappend(safe_quals[0], f.quals);
    }
  } else if (jtnode.type === T_JoinExpr) {
    const j: JoinExpr = jtnode as any as JoinExpr;
    switch (j.jointype) {
      case JOIN_INNER:
        // visit both children
        find_subquery_safe_quals(j.larg, safe_quals);
        find_subquery_safe_quals(j.rarg, safe_quals);
        // and grab the ON quals too
        if (j.quals) {
          safe_quals[0] = lappend(safe_quals[0], j.quals);
        }
        break;
      case JOIN_LEFT:
      case JOIN_SEMI:
      case JOIN_ANTI:
        // Only the left input is possibly non-nullable; furthermore,
        // the quals of this join don't constrain the left input.
        // Note: we probably can't see SEMI or ANTI joins at this
        // point, but if we do, we can treat them like LEFT joins.
        find_subquery_safe_quals(j.larg, safe_quals);
        break;
      case JOIN_RIGHT:
        // Reverse of the above case
        find_subquery_safe_quals(j.rarg, safe_quals);
        break;
      case JOIN_FULL:
        // Neither side is non-nullable, so stop descending
        break;
      default:
        throw elog(21, $c, 2349, 'find_subquery_safe_quals')("unrecognized join type: %d", j.jointype | 0);
        break;
    }
  } else {
    throw elog(21, $c, 2355, 'find_subquery_safe_quals')("unrecognized node type: %d", jtnode.type | 0);
  }
}

/**
 * Can we treat a ScalarArrayOpExpr as strict?
 *
 * If "falseOK" is true, then a "false" result can be considered strict,
 * else we need to guarantee an actual NULL result for NULL input.
 *
 * "foo op ALL array" is strict if the op is strict *and* we can prove
 * that the array input isn't an empty array.  We can check that
 * for the cases of an array constant and an ARRAY[] construct.
 *
 * "foo op ANY array" is strict in the falseOK sense if the op is strict.
 * If not falseOK, the test is the same as for "foo op ALL array".
 */
export function is_strict_saop(expr: ScalarArrayOpExpr, falseOK: boolean): boolean {
  let rightop: Node = null;
  // The contained operator must be strict.
  set_sa_opfuncid(expr);
  if (!func_strict(expr.opfuncid)) {
    return false;
  }
  // If ANY and falseOK, that's all we need to check.
  if (expr.useOr && falseOK) {
    return true;
  }
  // Else, we have to see if the array is provably non-empty.
  rightop = list_nth_cell(expr.args, 1).ptr_value;
  if (rightop !== null && rightop.type === T_Const) {
    const arraydatum: Datum = (rightop as any as Const).constvalue;
    const arrayisnull: boolean = (rightop as any as Const).constisnull;
    let arrayval: ArrayType = null;
    let nitems: number = 0;
    if (arrayisnull) {
      return false;
    }
    arrayval = ArrayType.of(pg_detoast_datum(DatumGetPointer(arraydatum)));
    nitems = ArrayGetNItems(arrayval.ndim, arrAt(arrayval.$add(ArrayType.$size), "i32"));
    if (nitems > 0) {
      return true;
    }
  } else if (rightop !== null && rightop.type === T_ArrayExpr) {
    const arrayexpr: ArrayExpr = rightop as any as ArrayExpr;
    if (arrayexpr.elements !== null && !arrayexpr.multidims) {
      return true;
    }
  }
  return false;
}

// Check for "pseudo-constant" clauses

/**
 * is_pseudo_constant_clause
 *   Detect whether an expression is "pseudo constant", ie, it contains no
 *   variables of the current query level and no uses of volatile functions.
 *   Such an expr is not necessarily a true constant: it can still contain
 *   Params and outer-level Vars, not to mention functions whose results
 *   may vary from one statement to the next.  However, the expr's value
 *   will be constant over any one scan of the current query, so it can be
 *   used as, eg, an indexscan key.  (Actually, the condition for indexscan
 *   keys is weaker than this; see is_pseudo_constant_for_index().)
 *
 * CAUTION: this function omits to test for one very important class of
 * not-constant expressions, namely aggregates (Aggrefs).  In current usage
 * this is only applied to WHERE clauses and so a check for Aggrefs would be
 * a waste of cycles; but be sure to also check contain_agg_clause() if you
 * want to know about pseudo-constness in other contexts.  The same goes
 * for window functions (WindowFuncs).
 */
export function is_pseudo_constant_clause(clause: Node): boolean {
  // We could implement this check in one recursive scan.  But since the
  // check for volatile functions is both moderately expensive and unlikely
  // to fail, it seems better to look for Vars first and only check for
  // volatile functions if we find no Vars.
  if (!contain_var_clause(clause) && !contain_volatile_functions(clause)) {
    return true;
  }
  return false;
}

/**
 * is_pseudo_constant_clause_relids
 *   Same as above, except caller already has available the var membership
 *   of the expression; this lets us avoid the contain_var_clause() scan.
 */
export function is_pseudo_constant_clause_relids(clause: Node, relids: Bitmapset): boolean {
  if (relids === null && !contain_volatile_functions(clause)) {
    return true;
  }
  return false;
}

//                                      *
//   General clause-manipulating routines                 *
//                                      *

/**
 * NumRelids
 *   (formerly clause_relids)
 *
 * Returns the number of different base relations referenced in 'clause'.
 */
export function NumRelids(root: PlannerInfo, clause: Node): number {
  let result: number = 0;
  let varnos: Bitmapset = pull_varnos(root, clause);
  varnos = bms_del_members(varnos, root.outer_join_rels);
  result = bms_num_members(varnos);
  bms_free(varnos);
  return result;
}

/**
 * CommuteOpExpr: commute a binary operator clause
 *
 * XXX the clause is destructively modified!
 */
export function CommuteOpExpr(clause: OpExpr): void {
  let opoid: Oid = 0;
  let temp: Node = null;
  // Sanity checks: caller is at fault if these fail
  if (!is_opclause(clause) || list_length(clause.args) !== 2) {
    throw elog(21, $c, 2502, 'CommuteOpExpr')("cannot commute non-binary-operator clause");
  }
  opoid = get_commutator(clause.opno);
  if (opoid === 0) {
    throw elog(21, $c, 2507, 'CommuteOpExpr')("could not find commutator for operator %u", clause.opno);
  }
  // modify the clause in-place!
  clause.opno = opoid;
  clause.opfuncid = InvalidOid;
  // opresulttype, opretset, opcollid, inputcollid need not change
  temp = list_nth_cell(clause.args, 0).ptr_value;
  list_nth_cell(clause.args, 0).ptr_value = list_nth_cell(clause.args, 1).ptr_value;
  list_nth_cell(clause.args, 1).ptr_value = temp;
}

/**
 * Helper for eval_const_expressions: check that datatype of an attribute
 * is still what it was when the expression was parsed.  This is needed to
 * guard against improper simplification after ALTER COLUMN TYPE.  (XXX we
 * may well need to make similar checks elsewhere?)
 *
 * rowtypeid may come from a whole-row Var, and therefore it can be a domain
 * over composite, but for this purpose we only care about checking the type
 * of a contained field.
 */
export function rowtype_field_matches(rowtypeid: Oid, fieldnum: number, expectedtype: Oid, expectedtypmod: number, expectedcollation: Oid): boolean {
  let tupdesc: TupleDescData = null;
  let attr: FormData_pg_attribute = null;
  // No issue for RECORD, since there is no way to ALTER such a type
  if (rowtypeid === RECORDOID) {
    return true;
  }
  tupdesc = lookup_rowtype_tupdesc_domain(rowtypeid, -1, false);
  if (fieldnum <= 0 || fieldnum > tupdesc.natts) {
    if (tupdesc.tdrefcount >= 0) {
      DecrTupleDescRefCount(tupdesc);
    }
    return false;
  }
  attr = TupleDescAttr(tupdesc, fieldnum - 1);
  if (attr.attisdropped || attr.atttypid !== expectedtype || attr.atttypmod !== expectedtypmod || attr.attcollation !== expectedcollation) {
    if (tupdesc.tdrefcount >= 0) {
      DecrTupleDescRefCount(tupdesc);
    }
    return false;
  }
  if (tupdesc.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc);
  }
  return true;
}

/**
 * eval_const_expressions
 *
 * Reduce any recognizably constant subexpressions of the given
 * expression tree, for example "2 + 2" => "4".  More interestingly,
 * we can reduce certain boolean expressions even when they contain
 * non-constant subexpressions: "x OR true" => "true" no matter what
 * the subexpression x is.  (XXX We assume that no such subexpression
 * will have important side-effects, which is not necessarily a good
 * assumption in the presence of user-defined functions; do we need a
 * pg_proc flag that prevents discarding the execution of a function?)
 *
 * We do understand that certain functions may deliver non-constant
 * results even with constant inputs, "nextval()" being the classic
 * example.  Functions that are not marked "immutable" in pg_proc
 * will not be pre-evaluated here, although we will reduce their
 * arguments as far as possible.
 *
 * Whenever a function is eliminated from the expression by means of
 * constant-expression evaluation or inlining, we add the function to
 * root->glob->invalItems.  This ensures the plan is known to depend on
 * such functions, even though they aren't referenced anymore.
 *
 * We assume that the tree has already been type-checked and contains
 * only operators and functions that are reasonable to try to execute.
 *
 * NOTE: "root" can be passed as NULL if the caller never wants to do any
 * Param substitutions nor receive info about inlined functions nor reduce
 * NullTest for Vars to constant true or constant false.
 *
 * NOTE: the planner assumes that this will always flatten nested AND and
 * OR clauses into N-argument form.  See comments in prepqual.c.
 *
 * NOTE: another critical effect is that any function calls that require
 * default arguments will be expanded, and named-argument calls will be
 * converted to positional notation.  The executor won't handle either.
 */
export function eval_const_expressions(root: PlannerInfo, node: Node): Node {
  const context = new eval_const_expressions_context();
  if (root) {
    context.boundParams = root.glob.boundParams; // bound Params
  } else {
    context.boundParams = null;
  }
  context.root = root; // for inlined-function dependencies
  context.active_fns = null; // nothing being recursively simplified
  context.case_val = null; // no CASE being examined
  context.estimate = false; // safe transformations only
  return eval_const_expressions_mutator(node, context);
}

/**
 * convert_saop_to_hashed_saop
 *
 * Recursively search 'node' for ScalarArrayOpExprs and fill in the hash
 * function for any ScalarArrayOpExpr that looks like it would be useful to
 * evaluate using a hash table rather than a linear search.
 *
 * We'll use a hash table if all of the following conditions are met:
 * 1. The 2nd argument of the array contain only Consts.
 * 2. useOr is true or there is a valid negator operator for the
 *   ScalarArrayOpExpr's opno.
 * 3. There's valid hash function for both left and righthand operands and
 *   these hash functions are the same.
 * 4. If the array contains enough elements for us to consider it to be
 *   worthwhile using a hash table rather than a linear search.
 */
export function convert_saop_to_hashed_saop(node: Node): void {
  convert_saop_to_hashed_saop_walker(node, null);
}

export function convert_saop_to_hashed_saop_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_ScalarArrayOpExpr) {
    const saop: ScalarArrayOpExpr = node as any as ScalarArrayOpExpr;
    const leftarg: Node = list_nth_cell(saop.args, 0).ptr_value;
    const arrayarg: Node = list_nth_cell(saop.args, 1).ptr_value;
    const lefthashfunc = [0];
    const righthashfunc = [0];
    if (arrayarg !== null && arrayarg.type === T_Const && !(arrayarg as any as Const).constisnull) {
      if (saop.useOr) {
        if (get_op_hash_functions_ext(saop.opno, exprType(leftarg), lefthashfunc, righthashfunc) && lefthashfunc[0] === righthashfunc[0]) {
          const arrdatum: Datum = (arrayarg as any as Const).constvalue;
          const arr: ArrayType = ArrayType.of(DatumGetPointer(arrdatum));
          let nitems: number = 0;
          // Only fill in the hash functions if the array looks
          // large enough for it to be worth hashing instead of
          // doing a linear search.
          nitems = ArrayGetNItems(arr.ndim, arrAt(arr.$add(ArrayType.$size), "i32"));
          if (nitems >= MIN_ARRAY_SIZE_FOR_HASHED_SAOP) {
            // Looks good. Fill in the hash functions
            saop.hashfuncid = lefthashfunc[0];
          }
          return false;
        }
      } else {
        // !saop->useOr
        const negator: Oid = get_negator(saop.opno);
        // Check if this is a NOT IN using an operator whose negator
        // is hashable.  If so we can still build a hash table and
        // just ensure the lookup items are not in the hash table.
        if (negator !== 0 && get_op_hash_functions_ext(negator, exprType(leftarg), lefthashfunc, righthashfunc) && lefthashfunc[0] === righthashfunc[0]) {
          const arrdatum: Datum = (arrayarg as any as Const).constvalue;
          const arr: ArrayType = ArrayType.of(DatumGetPointer(arrdatum));
          let nitems: number = 0;
          // Only fill in the hash functions if the array looks
          // large enough for it to be worth hashing instead of
          // doing a linear search.
          nitems = ArrayGetNItems(arr.ndim, arrAt(arr.$add(ArrayType.$size), "i32"));
          if (nitems >= MIN_ARRAY_SIZE_FOR_HASHED_SAOP) {
            // Looks good. Fill in the hash functions
            saop.hashfuncid = lefthashfunc[0];
            // Also set the negfuncid.  The executor will need
            // that to perform hashtable lookups.
            saop.negfuncid = get_opcode(negator);
          }
          return false;
        }
      }
    }
  }
  return expression_tree_walker_impl(node, convert_saop_to_hashed_saop_walker, null);
}

/**
 * estimate_expression_value
 *
 * This function attempts to estimate the value of an expression for
 * planning purposes.  It is in essence a more aggressive version of
 * eval_const_expressions(): we will perform constant reductions that are
 * not necessarily 100% safe, but are reasonable for estimation purposes.
 *
 * Currently the extra steps that are taken in this mode are:
 * 1. Substitute values for Params, where a bound Param value has been made
 *   available by the caller of planner(), even if the Param isn't marked
 *   constant.  This effectively means that we plan using the first supplied
 *   value of the Param.
 * 2. Fold stable, as well as immutable, functions to constants.
 * 3. Reduce PlaceHolderVar nodes to their contained expressions.
 */
export function estimate_expression_value(root: PlannerInfo, node: Node): Node {
  const context = new eval_const_expressions_context();
  context.boundParams = root.glob.boundParams; // bound Params
  // we do not need to mark the plan as depending on inlined functions
  context.root = null;
  context.active_fns = null; // nothing being recursively simplified
  context.case_val = null; // no CASE being examined
  context.estimate = true; // unsafe transformations OK
  return eval_const_expressions_mutator(node, context);
}

// The generic case in eval_const_expressions_mutator is to recurse using
// expression_tree_mutator, which will copy the given node unchanged but
// const-simplify its arguments (if any) as far as possible.  If the node
// itself does immutable processing, and each of its arguments were reduced
// to a Const, we can then reduce it to a Const using evaluate_expr.  (Some
// node types need more complicated logic; for example, a CASE expression
// might be reducible to a constant even if not all its subtrees are.)

// Check whether all arguments of the given node were reduced to Consts.
// By going directly to expression_tree_walker, contain_non_const_walker
// is not applied to the node itself, only to its children.

// Generic macro for applying evaluate_expr

/** Recursive guts of eval_const_expressions/estimate_expression_value */
export function eval_const_expressions_mutator(node: Node, context: eval_const_expressions_context): Node {
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  if (node === null) {
    return null;
  }
  switch (node.type) {
    case T_Param:
      {
        const param: Param = node as any as Param;
        const paramLI: ParamListInfoData = context.boundParams;
        // Look to see if we've been given a value for this Param
        if (param.paramkind === PARAM_EXTERN && paramLI !== null && param.paramid > 0 && param.paramid <= paramLI.numParams) {
          let prm: ParamExternData = null;
          // Give hook a chance in case parameter is dynamic.  Tell
          // it that this fetch is speculative, so it should avoid
          // erroring out if parameter is unavailable.
          if (paramLI.paramFetch !== null) {
            const prmdata = new ParamExternData();
            prm = paramLI.paramFetch(paramLI, param.paramid, true, prmdata);
          } else {
            prm = paramLI.params[param.paramid - 1];
          }
          // We don't just check OidIsValid, but insist that the
          // fetched type match the Param, just in case the hook did
          // something unexpected.  No need to throw an error here
          // though; leave that for runtime.
          if (prm.ptype !== 0 && prm.ptype === param.paramtype) {
            // OK to substitute parameter value?
            if (context.estimate || (prm.pflags & PARAM_FLAG_CONST) !== 0) {
              // Return a Const representing the param value.
              // Must copy pass-by-ref datatypes, since the
              // Param might be in a memory context
              // shorter-lived than our output plan should be.
              const typLen = [0];
              const typByVal = [false];
              let pval: Datum = 0;
              let con: Const = null;
              get_typlenbyval(param.paramtype, typLen, typByVal);
              if (prm.isnull || typByVal[0]) {
                pval = prm.value;
              } else {
                pval = datumCopy(prm.value, typByVal[0], typLen[0]);
              }
              con = makeConst(param.paramtype, param.paramtypmod, param.paramcollid, typLen[0], pval, prm.isnull, typByVal[0]);
              con.location = param.location;
              return con as any as Node;
            }
          }
        }
        // Not replaceable, so just copy the Param (no need to
        // recurse)
        return copyObjectImpl(param);
      }
    case T_WindowFunc:
      {
        const expr: WindowFunc = node as any as WindowFunc;
        const funcid: Oid = expr.winfnoid;
        let args: List = null;
        let aggfilter: Expr = null;
        let func_tuple: HeapTupleData = null;
        let newexpr: WindowFunc = null;
        // We can't really simplify a WindowFunc node, but we mustn't
        // just fall through to the default processing, because we
        // have to apply expand_function_arguments to its argument
        // list.  That takes care of inserting default arguments and
        // expanding named-argument notation.
        func_tuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
        if (func_tuple === null) {
          throw elog(21, $c, 2894, 'eval_const_expressions_mutator')("cache lookup failed for function %u", funcid);
        }
        args = expand_function_arguments(expr.args, false, expr.wintype, func_tuple);
        ReleaseSysCache(func_tuple);
        // Now, recursively simplify the args (which are a List)
        args = expression_tree_mutator_impl(args as any as Node, eval_const_expressions_mutator as any, context) as any as List;
        // ... and the filter expression, which isn't
        aggfilter = eval_const_expressions_mutator(expr.aggfilter as any as Node, context) as any as Expr;
        // And build the replacement WindowFunc node
        newexpr = makeNode(WindowFunc, T_WindowFunc);
        newexpr.winfnoid = expr.winfnoid;
        newexpr.wintype = expr.wintype;
        newexpr.wincollid = expr.wincollid;
        newexpr.inputcollid = expr.inputcollid;
        newexpr.args = args;
        newexpr.aggfilter = aggfilter;
        newexpr.runCondition = expr.runCondition;
        newexpr.winref = expr.winref;
        newexpr.winstar = expr.winstar;
        newexpr.winagg = expr.winagg;
        newexpr.ignore_nulls = expr.ignore_nulls;
        newexpr.location = expr.location;
        return newexpr as any as Node;
      }
    case T_FuncExpr:
      {
        const expr: FuncExpr = node as any as FuncExpr;
        const args = [expr.args];
        let simple: Expr = null;
        let newexpr: FuncExpr = null;
        // Code for op/func reduction is pretty bulky, so split it out
        // as a separate function.  Note: exprTypmod normally returns
        // -1 for a FuncExpr, but not when the node is recognizably a
        // length coercion; we want to preserve the typmod in the
        // eventual Const if so.
        simple = simplify_function(expr.funcid, expr.funcresulttype, exprTypmod(node), expr.funccollid, expr.inputcollid, args, expr.funcvariadic, true, true, context);
        if (simple) { // successfully simplified it
          return simple as any as Node;
        }
        // The expression cannot be simplified any further, so build
        // and return a replacement FuncExpr node using the
        // possibly-simplified arguments.  Note that we have also
        // converted the argument list to positional notation.
        newexpr = makeNode(FuncExpr, T_FuncExpr);
        newexpr.funcid = expr.funcid;
        newexpr.funcresulttype = expr.funcresulttype;
        newexpr.funcretset = expr.funcretset;
        newexpr.funcvariadic = expr.funcvariadic;
        newexpr.funcformat = expr.funcformat;
        newexpr.funccollid = expr.funccollid;
        newexpr.inputcollid = expr.inputcollid;
        newexpr.args = args[0];
        newexpr.location = expr.location;
        return newexpr as any as Node;
      }
    case T_Aggref:
      node = expression_tree_mutator_impl(node, eval_const_expressions_mutator as any, context);
      if (context.root !== null) {
        return simplify_aggref(node as any as Aggref, context);
      }
      return node;
    case T_OpExpr:
      {
        const expr: OpExpr = node as any as OpExpr;
        const args = [expr.args];
        let simple: Expr = null;
        let newexpr: OpExpr = null;
        // Need to get OID of underlying function.  Okay to scribble
        // on input to this extent.
        set_opfuncid(expr);
        // Code for op/func reduction is pretty bulky, so split it out
        // as a separate function.
        simple = simplify_function(expr.opfuncid, expr.opresulttype, -1, expr.opcollid, expr.inputcollid, args, false, true, true, context);
        if (simple) { // successfully simplified it
          return simple as any as Node;
        }
        // If the operator is boolean equality or inequality, we know
        // how to simplify cases involving one constant and one
        // non-constant argument.
        if (expr.opno === BooleanEqualOperator || expr.opno === BooleanNotEqualOperator) {
          simple = simplify_boolean_equality(expr.opno, args[0]) as any as Expr;
          if (simple) { // successfully simplified it
            return simple as any as Node;
          }
        }
        // The expression cannot be simplified any further, so build
        // and return a replacement OpExpr node using the
        // possibly-simplified arguments.
        newexpr = makeNode(OpExpr, T_OpExpr);
        newexpr.opno = expr.opno;
        newexpr.opfuncid = expr.opfuncid;
        newexpr.opresulttype = expr.opresulttype;
        newexpr.opretset = expr.opretset;
        newexpr.opcollid = expr.opcollid;
        newexpr.inputcollid = expr.inputcollid;
        newexpr.args = args[0];
        newexpr.location = expr.location;
        return newexpr as any as Node;
      }
    case T_DistinctExpr:
      {
        const expr: OpExpr = node as any as OpExpr;
        const args = [null] as Arr<List>;
        let arg: ListCell = null;
        let has_null_input: boolean = false;
        let all_null_input: boolean = true;
        let has_nonconst_input: boolean = false;
        let has_nullable_nonconst: boolean = false;
        let simple: Expr = null;
        let newexpr: OpExpr = null;
        // Reduce constants in the DistinctExpr's arguments.  We know
        // args is either NIL or a List node, so we can call
        // expression_tree_mutator directly rather than recursing to
        // self.
        args[0] = expression_tree_mutator_impl(expr.args as any as Node, eval_const_expressions_mutator as any, context) as any as List;
        // We must do our own check for NULLs because DistinctExpr has
        // different results for NULL input than the underlying
        // operator does.  We also check if any non-constant input is
        // potentially nullable.
        for (let arg__state = { l: args[0], i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
          if (arg.ptr_value.type === T_Const) {
            has_null_input = (+has_null_input | +arg.ptr_value.constisnull) !== 0;
            all_null_input = (+all_null_input & +arg.ptr_value.constisnull) !== 0;
          } else {
            has_nonconst_input = true;
            all_null_input = false;
            if (!has_nullable_nonconst && !expr_is_nonnullable(context.root, arg.ptr_value, NOTNULL_SOURCE_HASHTABLE)) {
              has_nullable_nonconst = true;
            }
          }
        }
        if (!has_nonconst_input) {
          // All inputs are constants.  We can optimize this out
          // completely.
          // all nulls? then not distinct
          if (all_null_input) {
            return makeBoolConst(false, false);
          }
          // one null? then distinct
          if (has_null_input) {
            return makeBoolConst(true, false);
          }
          // otherwise try to evaluate the '=' operator
          // (NOT okay to try to inline it, though!)
          // Need to get OID of underlying function.  Okay to
          // scribble on input to this extent.
          set_opfuncid(expr);
          // rely on struct
          // equivalence
          // Code for op/func reduction is pretty bulky, so split it
          // out as a separate function.
          simple = simplify_function(expr.opfuncid, expr.opresulttype, -1, expr.opcollid, expr.inputcollid, args, false, false, false, context);
          if (simple) { // successfully simplified it
            // Since the underlying operator is "=", must negate
            // its result
            const csimple: Const = simple as any as Const;
            csimple.constvalue = BoolGetDatum(!DatumGetBool(csimple.constvalue));
            return csimple as any as Node;
          }
        } else if (!has_nullable_nonconst) {
          // There are non-constant inputs, but since all of them
          // are proven non-nullable, "IS DISTINCT FROM" semantics
          // are much simpler.
          let eqexpr: OpExpr = null;
          // If one input is an explicit NULL constant, and the
          // other is a non-nullable expression, the result is
          // always TRUE.
          if (has_null_input) {
            return makeBoolConst(true, false);
          }
          // Otherwise, both inputs are known non-nullable.  In this
          // case, "IS DISTINCT FROM" is equivalent to the standard
          // inequality operator (usually "<>").  We convert this to
          // an OpExpr, which is a more efficient representation for
          // the planner.  It can enable the use of partial indexes
          // and constraint exclusion.  Furthermore, if the clause
          // is negated (ie, "IS NOT DISTINCT FROM"), the resulting
          // "=" operator can allow the planner to use index scans,
          // merge joins, hash joins, and EC-based qual deductions.
          eqexpr = makeNode(OpExpr, T_OpExpr);
          eqexpr.opno = expr.opno;
          eqexpr.opfuncid = expr.opfuncid;
          eqexpr.opresulttype = BOOLOID;
          eqexpr.opretset = expr.opretset;
          eqexpr.opcollid = expr.opcollid;
          eqexpr.inputcollid = expr.inputcollid;
          eqexpr.args = args[0];
          eqexpr.location = expr.location;
          return eval_const_expressions_mutator(negate_clause(eqexpr as any as Node), context);
        } else if (has_null_input) {
          // One input is a nullable non-constant expression, and
          // the other is an explicit NULL constant.  We can
          // transform this to a NullTest with !argisrow, which is
          // much more amenable to optimization.
          const nt: NullTest = makeNode(NullTest, T_NullTest);
          nt.arg = list_nth_cell(args[0], 0).ptr_value.type === T_Const ? list_nth_cell(args[0], 1).ptr_value : list_nth_cell(args[0], 0).ptr_value;
          nt.nulltesttype = IS_NOT_NULL;
          // argisrow = false is correct whether or not arg is
          // composite
          nt.argisrow = false;
          nt.location = expr.location;
          return eval_const_expressions_mutator(nt as any as Node, context);
        }
        // The expression cannot be simplified any further, so build
        // and return a replacement DistinctExpr node using the
        // possibly-simplified arguments.
        newexpr = makeNode(OpExpr, T_DistinctExpr);
        newexpr.opno = expr.opno;
        newexpr.opfuncid = expr.opfuncid;
        newexpr.opresulttype = expr.opresulttype;
        newexpr.opretset = expr.opretset;
        newexpr.opcollid = expr.opcollid;
        newexpr.inputcollid = expr.inputcollid;
        newexpr.args = args[0];
        newexpr.location = expr.location;
        return newexpr as any as Node;
      }
    case T_NullIfExpr:
      {
        let expr: OpExpr = null;
        let arg: ListCell = null;
        let has_nonconst_input: boolean = false;
        // Copy the node and const-simplify its arguments
        expr = expression_tree_mutator_impl(node, eval_const_expressions_mutator as any, context) as any as OpExpr;
        // If either argument is NULL they can't be equal, so the
        // result is the first argument, relabeled if needed to expose
        // the NULLIF's typmod and collation
        for (let arg__state = { l: expr.args, i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
          if (arg.ptr_value.type !== T_Const) {
            has_nonconst_input = true;
          } else if (arg.ptr_value.constisnull) {
            return applyRelabelType(list_nth_cell(expr.args, 0).ptr_value, expr.opresulttype, exprTypmod(node), expr.opcollid, COERCE_IMPLICIT_CAST, -1, false);
          }
        }
        // Need to get OID of underlying function before checking if
        // the function is OK to evaluate.
        set_opfuncid(expr);
        if (!has_nonconst_input && ece_function_is_safe(expr.opfuncid, context)) {
          return evaluate_expr(expr, exprType(expr as any as Node), exprTypmod(expr as any as Node), exprCollation(expr as any as Node)) as any as Node;
        }
        return expr as any as Node;
      }
    case T_ScalarArrayOpExpr:
      {
        let saop: ScalarArrayOpExpr = null;
        // Copy the node and const-simplify its arguments
        saop = expression_tree_mutator_impl(node, eval_const_expressions_mutator as any, context) as any as ScalarArrayOpExpr;
        // Make sure we know underlying function
        set_sa_opfuncid(saop);
        // If all arguments are Consts, and it's a safe function, we
        // can fold to a constant
        if (!expression_tree_walker_impl(saop as any as Node, contain_non_const_walker, null) && ece_function_is_safe(saop.opfuncid, context)) {
          return evaluate_expr(saop, exprType(saop as any as Node), exprTypmod(saop as any as Node), exprCollation(saop as any as Node)) as any as Node;
        }
        return saop as any as Node;
      }
    case T_BoolExpr:
      {
        const expr: BoolExpr = node as any as BoolExpr;
        switch (expr.boolop) {
          case OR_EXPR:
            {
              let newargs: List = null;
              const haveNull = [false];
              const forceTrue = [false];
              newargs = simplify_or_arguments(expr.args, context, haveNull, forceTrue);
              if (forceTrue[0]) {
                return makeBoolConst(true, false);
              }
              if (haveNull[0]) {
                newargs = lappend(newargs, makeBoolConst(false, true));
              }
              // If all the inputs are FALSE, result is FALSE
              if (newargs === null) {
                return makeBoolConst(false, false);
              }
              // If only one nonconst-or-NULL input, it's the
              // result
              if (list_length(newargs) === 1) {
                return list_nth_cell(newargs, 0).ptr_value;
              }
              // Else we still need an OR node
              return make_orclause(newargs) as any as Node;
            }
          case AND_EXPR:
            {
              let newargs: List = null;
              const haveNull = [false];
              const forceFalse = [false];
              newargs = simplify_and_arguments(expr.args, context, haveNull, forceFalse);
              if (forceFalse[0]) {
                return makeBoolConst(false, false);
              }
              if (haveNull[0]) {
                newargs = lappend(newargs, makeBoolConst(false, true));
              }
              // If all the inputs are TRUE, result is TRUE
              if (newargs === null) {
                return makeBoolConst(true, false);
              }
              // If only one nonconst-or-NULL input, it's the
              // result
              if (list_length(newargs) === 1) {
                return list_nth_cell(newargs, 0).ptr_value;
              }
              // Else we still need an AND node
              return make_andclause(newargs) as any as Node;
            }
          case NOT_EXPR:
            {
              let arg: Node = null;
              arg = eval_const_expressions_mutator(list_nth_cell(expr.args, 0).ptr_value, context);
              // Use negate_clause() to see if we can simplify
              // away the NOT.
              return negate_clause(arg);
            }
          default:
            throw elog(21, $c, 3356, 'eval_const_expressions_mutator')("unrecognized boolop: %d", expr.boolop | 0);
            break;
        }
        break;
      }
    case T_JsonValueExpr:
      {
        const jve: JsonValueExpr = node as any as JsonValueExpr;
        let raw_expr: Node = jve.raw_expr as any as Node;
        let formatted_expr: Node = jve.formatted_expr as any as Node;
        // If we can fold formatted_expr to a constant, we can elide
        // the JsonValueExpr altogether.  Otherwise we must process
        // raw_expr too.  But JsonFormat is a flat node and requires
        // no simplification, only copying.
        formatted_expr = eval_const_expressions_mutator(formatted_expr, context);
        if (formatted_expr !== null && formatted_expr.type === T_Const) {
          return formatted_expr;
        }
        raw_expr = eval_const_expressions_mutator(raw_expr, context);
        return makeJsonValueExpr(raw_expr as any as Expr, formatted_expr as any as Expr, copyObjectImpl(jve.format)) as any as Node;
      }
    case T_JsonConstructorExpr:
      {
        const jce: JsonConstructorExpr = node as any as JsonConstructorExpr;
        let newjce: JsonConstructorExpr = null;
        let save_case_val: Node = null;
        // JSCTOR_JSON_ARRAY_QUERY carries a pre-built executable form
        // in its func field (a COALESCE-wrapped JSON_ARRAYAGG
        // subquery, constructed during parse analysis).  Replace the
        // node with that expression and continue simplifying.
        if (jce.type_ === JSCTOR_JSON_ARRAY_QUERY) {
          return eval_const_expressions_mutator(jce.func as any as Node, context);
        }
        // Copy the node and const-simplify its arguments.  We can't
        // use ece_generic_processing() here because we need to mess
        // with case_val only while processing the coercion.
        newjce = makeNode(JsonConstructorExpr, T_JsonConstructorExpr);
        newjce.$set(jce);
        newjce.args = eval_const_expressions_mutator(jce.args as any as Node, context) as any as List;
        newjce.func = eval_const_expressions_mutator(jce.func as any as Node, context) as any as Expr;
        // Set up for the CaseTestExpr node contained in the coercion.
        // We must prevent it from absorbing any outer CASE value.
        save_case_val = context.case_val;
        context.case_val = null;
        newjce.coercion = eval_const_expressions_mutator(jce.coercion as any as Node, context) as any as Expr;
        context.case_val = save_case_val;
        return newjce as any as Node;
      }
    case T_SubPlan:
    case T_AlternativeSubPlan:
      // Return a SubPlan unchanged --- too late to do anything with it.
      // This can happen in estimation mode, which runs after SubPlans
      // have been created.
      return node;
    case T_RelabelType:
      {
        const relabel: RelabelType = node as any as RelabelType;
        let arg: Node = null;
        // Simplify the input ...
        arg = eval_const_expressions_mutator(relabel.arg as any as Node, context);
        // ... and attach a new RelabelType node, if needed
        return applyRelabelType(arg, relabel.resulttype, relabel.resulttypmod, relabel.resultcollid, relabel.relabelformat, relabel.location, true);
      }
    case T_CoerceViaIO:
      {
        const expr: CoerceViaIO = node as any as CoerceViaIO;
        const args = [null] as Arr<List>;
        const outfunc = [0];
        const outtypisvarlena = [false];
        const infunc = [0];
        const intypioparam = [0];
        let simple: Expr = null;
        let newexpr: CoerceViaIO = null;
        // Make a List so we can use simplify_function
        args[0] = list_make1_impl(T_List, list_make_ptr_cell(expr.arg));
        // CoerceViaIO represents calling the source type's output
        // function then the result type's input function.  So, try to
        // simplify it as though it were a stack of two such function
        // calls.  First we need to know what the functions are.
        //
        // Note that the coercion functions are assumed not to care
        // about input collation, so we just pass InvalidOid for that.
        getTypeOutputInfo(exprType(expr.arg as any as Node), outfunc, outtypisvarlena);
        getTypeInputInfo(expr.resulttype, infunc, intypioparam);
        simple = simplify_function(outfunc[0], CSTRINGOID, -1, InvalidOid, InvalidOid, args, false, true, true, context);
        if (simple) { // successfully simplified output fn
          // Input functions may want 1 to 3 arguments.  We always
          // supply all three, trusting that nothing downstream will
          // complain.
          args[0] = list_make3_impl(T_List, list_make_ptr_cell(simple), list_make_ptr_cell(makeConst(26, -1, 0, 4, ObjectIdGetDatum(intypioparam[0]), false, true)), list_make_ptr_cell(makeConst(23, -1, 0, 4, Int32GetDatum(-1), false, true)));
          simple = simplify_function(infunc[0], expr.resulttype, -1, expr.resultcollid, InvalidOid, args, false, false, true, context);
          if (simple) { // successfully simplified input fn
            return simple as any as Node;
          }
        }
        // The expression cannot be simplified any further, so build
        // and return a replacement CoerceViaIO node using the
        // possibly-simplified argument.
        newexpr = makeNode(CoerceViaIO, T_CoerceViaIO);
        newexpr.arg = list_nth_cell(args[0], 0).ptr_value;
        newexpr.resulttype = expr.resulttype;
        newexpr.resultcollid = expr.resultcollid;
        newexpr.coerceformat = expr.coerceformat;
        newexpr.location = expr.location;
        return newexpr as any as Node;
      }
    case T_ArrayCoerceExpr:
      {
        const ac: ArrayCoerceExpr = makeNode(ArrayCoerceExpr, T_ArrayCoerceExpr);
        let save_case_val: Node = null;
        // Copy the node and const-simplify its arguments.  We can't
        // use ece_generic_processing() here because we need to mess
        // with case_val only while processing the elemexpr.
        copyAs(ac, "obj", node, "obj", sizeof(ArrayCoerceExpr));
        ac.arg = eval_const_expressions_mutator(ac.arg as any as Node, context) as any as Expr;
        // Set up for the CaseTestExpr node contained in the elemexpr.
        // We must prevent it from absorbing any outer CASE value.
        save_case_val = context.case_val;
        context.case_val = null;
        ac.elemexpr = eval_const_expressions_mutator(ac.elemexpr as any as Node, context) as any as Expr;
        context.case_val = save_case_val;
        // If constant argument and the per-element expression is
        // immutable, we can simplify the whole thing to a constant.
        // Exception: although contain_mutable_functions considers
        // CoerceToDomain immutable for historical reasons, let's not
        // do so here; this ensures coercion to an array-over-domain
        // does not apply the domain's constraints until runtime.
        if (ac.arg !== null && (ac.arg as any as Node).type === T_Const && ac.elemexpr !== null && (ac.elemexpr as any as Node).type !== T_CoerceToDomain && !contain_mutable_functions(ac.elemexpr as any as Node)) {
          return evaluate_expr(ac, exprType(ac as any as Node), exprTypmod(ac as any as Node), exprCollation(ac as any as Node)) as any as Node;
        }
        return ac as any as Node;
      }
    case T_CollateExpr:
      {
        // We replace CollateExpr with RelabelType, so as to improve
        // uniformity of expression representation and thus simplify
        // comparison of expressions.  Hence this looks very nearly
        // the same as the RelabelType case, and we can apply the same
        // optimizations to avoid unnecessary RelabelTypes.
        const collate: CollateExpr = node as any as CollateExpr;
        let arg: Node = null;
        // Simplify the input ...
        arg = eval_const_expressions_mutator(collate.arg as any as Node, context);
        // ... and attach a new RelabelType node, if needed
        return applyRelabelType(arg, exprType(arg), exprTypmod(arg), collate.collOid, COERCE_IMPLICIT_CAST, collate.location, true);
      }
    case T_CaseExpr:
      {
        // CASE expressions can be simplified if there are constant
        // condition clauses:
        //   FALSE (or NULL): drop the alternative
        //   TRUE: drop all remaining alternatives
        // If the first non-FALSE alternative is a constant TRUE,
        // we can simplify the entire CASE to that alternative's
        // expression.  If there are no non-FALSE alternatives,
        // we simplify the entire CASE to the default result (ELSE).
        //
        // If we have a simple-form CASE with constant test
        // expression, we substitute the constant value for contained
        // CaseTestExpr placeholder nodes, so that we have the
        // opportunity to reduce constant test conditions.  For
        // example this allows
        //   CASE 0 WHEN 0 THEN 1 ELSE 1/0 END
        // to reduce to 1 rather than drawing a divide-by-0 error.
        // Note that when the test expression is constant, we don't
        // have to include it in the resulting CASE; for example
        //   CASE 0 WHEN x THEN y ELSE z END
        // is transformed by the parser to
        //   CASE 0 WHEN CaseTestExpr = x THEN y ELSE z END
        // which we can simplify to
        //   CASE WHEN 0 = x THEN y ELSE z END
        // It is not necessary for the executor to evaluate the "arg"
        // expression when executing the CASE, since any contained
        // CaseTestExprs that might have referred to it will have been
        // replaced by the constant.
        const caseexpr: CaseExpr = node as any as CaseExpr;
        let newcase: CaseExpr = null;
        let save_case_val: Node = null;
        let newarg: Node = null;
        let newargs: List = null;
        let const_true_cond: boolean = false;
        let defresult: Node = null;
        let arg: ListCell = null;
        // Simplify the test expression, if any
        newarg = eval_const_expressions_mutator(caseexpr.arg as any as Node, context);
        // Set up for contained CaseTestExpr nodes
        save_case_val = context.case_val;
        if (newarg !== null && newarg.type === T_Const) {
          context.case_val = newarg;
          newarg = null; // not needed anymore, see above
        } else {
          context.case_val = null;
        }
        // Simplify the WHEN clauses
        newargs = null;
        const_true_cond = false;
        for (let arg__state = { l: caseexpr.args, i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
          const oldcasewhen: CaseWhen = arg.ptr_value;
          let casecond: Node = null;
          let caseresult: Node = null;
          // Simplify this alternative's test condition
          casecond = eval_const_expressions_mutator(oldcasewhen.expr as any as Node, context);
          // If the test condition is constant FALSE (or NULL), then
          // drop this WHEN clause completely, without processing
          // the result.
          if (casecond !== null && casecond.type === T_Const) {
            const const_input: Const = casecond as any as Const;
            if (const_input.constisnull || !DatumGetBool(const_input.constvalue)) {
              continue;
            }
            // drop alternative with FALSE cond
            // Else it's constant TRUE
            const_true_cond = true;
          }
          // Simplify this alternative's result value
          caseresult = eval_const_expressions_mutator(oldcasewhen.result as any as Node, context);
          // If non-constant test condition, emit a new WHEN node
          if (!const_true_cond) {
            const newcasewhen: CaseWhen = makeNode(CaseWhen, T_CaseWhen);
            newcasewhen.expr = casecond as any as Expr;
            newcasewhen.result = caseresult as any as Expr;
            newcasewhen.location = oldcasewhen.location;
            newargs = lappend(newargs, newcasewhen);
            continue;
          }
          // Found a TRUE condition, so none of the remaining
          // alternatives can be reached.  We treat the result as
          // the default result.
          defresult = caseresult;
          break;
        }
        // Simplify the default result, unless we replaced it above
        if (!const_true_cond) {
          defresult = eval_const_expressions_mutator(caseexpr.defresult as any as Node, context);
        }
        context.case_val = save_case_val;
        // If no non-FALSE alternatives, CASE reduces to the default
        // result, relabeled if needed to expose the CASE's typmod and
        // collation
        if (newargs === null) {
          return applyRelabelType(defresult, caseexpr.casetype, exprTypmod(node), caseexpr.casecollid, COERCE_IMPLICIT_CAST, -1, false);
        }
        // Otherwise we need a new CASE node
        newcase = makeNode(CaseExpr, T_CaseExpr);
        newcase.casetype = caseexpr.casetype;
        newcase.casecollid = caseexpr.casecollid;
        newcase.arg = newarg as any as Expr;
        newcase.args = newargs;
        newcase.defresult = defresult as any as Expr;
        newcase.location = caseexpr.location;
        return newcase as any as Node;
      }
    case T_CaseTestExpr:
      {
        // If we know a constant test value for the current CASE
        // construct, substitute it for the placeholder.  Else just
        // return the placeholder as-is.
        if (context.case_val) {
          return copyObjectImpl(context.case_val);
        } else {
          return copyObjectImpl(node);
        }
      }
    case T_SubscriptingRef:
    case T_ArrayExpr:
    case T_RowExpr:
    case T_MinMaxExpr:
      {
        // Generic handling for node types whose own processing is
        // known to be immutable, and for which we need no smarts
        // beyond "simplify if all inputs are constants".
        //
        // Treating SubscriptingRef this way assumes that subscripting
        // fetch and assignment are both immutable.  This constrains
        // type-specific subscripting implementations; maybe we should
        // relax it someday.
        //
        // Treating MinMaxExpr this way amounts to assuming that the
        // btree comparison function it calls is immutable; see the
        // reasoning in contain_mutable_functions_walker.
        // Copy the node and const-simplify its arguments
        node = expression_tree_mutator_impl(node, eval_const_expressions_mutator as any, context);
        // If all arguments are Consts, we can fold to a constant
        if (!expression_tree_walker_impl(node, contain_non_const_walker, null)) {
          return evaluate_expr(node as any as Expr, exprType(node), exprTypmod(node), exprCollation(node)) as any as Node;
        }
        return node;
      }
    case T_CoalesceExpr:
      {
        const coalesceexpr: CoalesceExpr = node as any as CoalesceExpr;
        let newcoalesce: CoalesceExpr = null;
        let newargs: List = null;
        let arg: ListCell = null;
        newargs = null;
        for (let arg__state = { l: coalesceexpr.args, i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
          let e: Node = null;
          e = eval_const_expressions_mutator(arg.ptr_value, context);
          // We can remove null constants from the list.  For a
          // nonnullable expression, we can drop following arguments
          // since they will never be reached.
          if (e.type === T_Const) {
            if ((e as any as Const).constisnull) {
              continue;
            }
            // drop null constant
            newargs = lappend(newargs, e);
            break;
          }
          if (expr_is_nonnullable(context.root, e as any as Expr, NOTNULL_SOURCE_HASHTABLE)) {
            newargs = lappend(newargs, e);
            break;
          }
          newargs = lappend(newargs, e);
        }
        // If all the arguments were constant null, the result is just
        // null
        if (newargs === null) {
          return makeNullConst(coalesceexpr.coalescetype, -1, coalesceexpr.coalescecollid) as any as Node;
        }
        // If there's exactly one surviving argument, we no longer
        // need COALESCE at all: the result is that argument,
        // relabeled if needed to expose the COALESCE's typmod and
        // collation
        if (list_length(newargs) === 1) {
          return applyRelabelType(list_nth_cell(newargs, 0).ptr_value, coalesceexpr.coalescetype, exprTypmod(node), coalesceexpr.coalescecollid, COERCE_IMPLICIT_CAST, -1, false);
        }
        newcoalesce = makeNode(CoalesceExpr, T_CoalesceExpr);
        newcoalesce.coalescetype = coalesceexpr.coalescetype;
        newcoalesce.coalescecollid = coalesceexpr.coalescecollid;
        newcoalesce.args = newargs;
        newcoalesce.location = coalesceexpr.location;
        return newcoalesce as any as Node;
      }
    case T_SQLValueFunction:
      {
        // All variants of SQLValueFunction are stable, so if we are
        // estimating the expression's value, we should evaluate the
        // current function value.  Otherwise just copy.
        const svf: SQLValueFunction = node as any as SQLValueFunction;
        if (context.estimate) {
          return evaluate_expr(svf, svf.type_, svf.typmod, InvalidOid) as any as Node;
        } else {
          return copyObjectImpl(svf as any as Node);
        }
      }
    case T_XmlExpr:
      {
        // Some variants of XmlExpr are immutable.  Others are only
        // stable, but in estimation mode those are still fair game to
        // simplify.
        node = expression_tree_mutator_impl(node, eval_const_expressions_mutator as any, context);
        if ((context.estimate || xmlexpr_is_immutable(node as any as XmlExpr)) && !expression_tree_walker_impl(node, contain_non_const_walker, null)) {
          return evaluate_expr(node as any as Expr, exprType(node), exprTypmod(node), exprCollation(node)) as any as Node;
        }
        return node;
      }
    case T_FieldSelect:
      {
        // We can optimize field selection from a whole-row Var into a
        // simple Var.  (This case won't be generated directly by the
        // parser, because ParseComplexProjection short-circuits it.
        // But it can arise while simplifying functions.)  Also, we
        // can optimize field selection from a RowExpr construct, or
        // of course from a constant.
        //
        // However, replacing a whole-row Var in this way has a
        // pitfall: if we've already built the rel targetlist for the
        // source relation, then the whole-row Var is scheduled to be
        // produced by the relation scan, but the simple Var probably
        // isn't, which will lead to a failure in setrefs.c.  This is
        // not a problem when handling simple single-level queries, in
        // which expression simplification always happens first.  It
        // is a risk for lateral references from subqueries, though.
        // To avoid such failures, don't optimize uplevel references.
        //
        // We must also check that the declared type of the field is
        // still the same as when the FieldSelect was created --- this
        // can change if someone did ALTER COLUMN TYPE on the rowtype.
        // If it isn't, we skip the optimization; the case will
        // probably fail at runtime, but that's not our problem here.
        const fselect: FieldSelect = node as any as FieldSelect;
        let newfselect: FieldSelect = null;
        let arg: Node = null;
        arg = eval_const_expressions_mutator(fselect.arg as any as Node, context);
        if (arg !== null && arg.type === T_Var && (arg as any as Var).varattno === InvalidAttrNumber && (arg as any as Var).varlevelsup === 0) {
          if (rowtype_field_matches((arg as any as Var).vartype, fselect.fieldnum, fselect.resulttype, fselect.resulttypmod, fselect.resultcollid)) {
            let newvar: Var = null;
            newvar = makeVar((arg as any as Var).varno, fselect.fieldnum, fselect.resulttype, fselect.resulttypmod, fselect.resultcollid, (arg as any as Var).varlevelsup);
            // New Var has same OLD/NEW returning as old one
            newvar.varreturningtype = (arg as any as Var).varreturningtype;
            // New Var is nullable by same rels as the old one
            newvar.varnullingrels = (arg as any as Var).varnullingrels;
            return newvar as any as Node;
          }
        }
        if (arg !== null && arg.type === T_RowExpr) {
          const rowexpr: RowExpr = arg as any as RowExpr;
          if (fselect.fieldnum > 0 && fselect.fieldnum <= list_length(rowexpr.args)) {
            const fld: Node = list_nth(rowexpr.args, fselect.fieldnum - 1);
            if (rowtype_field_matches(rowexpr.row_typeid, fselect.fieldnum, fselect.resulttype, fselect.resulttypmod, fselect.resultcollid) && fselect.resulttype === exprType(fld) && fselect.resulttypmod === exprTypmod(fld) && fselect.resultcollid === exprCollation(fld)) {
              return fld;
            }
          }
        }
        newfselect = makeNode(FieldSelect, T_FieldSelect);
        newfselect.arg = arg as any as Expr;
        newfselect.fieldnum = fselect.fieldnum;
        newfselect.resulttype = fselect.resulttype;
        newfselect.resulttypmod = fselect.resulttypmod;
        newfselect.resultcollid = fselect.resultcollid;
        if (arg !== null && arg.type === T_Const) {
          const con: Const = arg as any as Const;
          if (rowtype_field_matches(con.consttype, newfselect.fieldnum, newfselect.resulttype, newfselect.resulttypmod, newfselect.resultcollid)) {
            return evaluate_expr(newfselect, exprType(newfselect as any as Node), exprTypmod(newfselect as any as Node), exprCollation(newfselect as any as Node)) as any as Node;
          }
        }
        return newfselect as any as Node;
      }
    case T_NullTest:
      {
        const ntest: NullTest = node as any as NullTest;
        let newntest: NullTest = null;
        let arg: Node = null;
        arg = eval_const_expressions_mutator(ntest.arg as any as Node, context);
        if (ntest.argisrow && arg !== null && arg.type === T_RowExpr) {
          // We break ROW(...) IS [NOT] NULL into separate tests on
          // its component fields.  This form is usually more
          // efficient to evaluate, as well as being more amenable
          // to optimization.
          const rarg: RowExpr = arg as any as RowExpr;
          let newargs: List = null;
          let l: ListCell = null;
          for (let l__state = { l: rarg.args, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
            const relem: Node = l.ptr_value;
            // A constant field refutes the whole NullTest if it's
            // of the wrong nullness; else we can discard it.
            if (relem !== null && relem.type === T_Const) {
              const carg: Const = relem as any as Const;
              if (carg.constisnull ? ntest.nulltesttype === IS_NOT_NULL : ntest.nulltesttype === IS_NULL) {
                return makeBoolConst(false, false);
              }
              continue;
            }
            // A proven non-nullable field refutes the whole
            // NullTest if the test is IS NULL; else we can
            // discard it.
            if (relem !== null && expr_is_nonnullable(context.root, relem as any as Expr, NOTNULL_SOURCE_HASHTABLE)) {
              if (ntest.nulltesttype === IS_NULL) {
                return makeBoolConst(false, false);
              }
              continue;
            }
            // Else, make a scalar (argisrow == false) NullTest
            // for this field.  Scalar semantics are required
            // because IS [NOT] NULL doesn't recurse; see comments
            // in ExecEvalRowNullInt().
            newntest = makeNode(NullTest, T_NullTest);
            newntest.arg = relem as any as Expr;
            newntest.nulltesttype = ntest.nulltesttype;
            newntest.argisrow = false;
            newntest.location = ntest.location;
            newargs = lappend(newargs, newntest);
          }
          // If all the inputs were constants, result is TRUE
          if (newargs === null) {
            return makeBoolConst(true, false);
          }
          // If only one nonconst input, it's the result
          if (list_length(newargs) === 1) {
            return list_nth_cell(newargs, 0).ptr_value;
          }
          // Else we need an AND node
          return make_andclause(newargs) as any as Node;
        }
        if (!ntest.argisrow && arg !== null && arg.type === T_Const) {
          const carg: Const = arg as any as Const;
          let result: boolean = false;
          switch (ntest.nulltesttype) {
            case IS_NULL:
              result = carg.constisnull;
              break;
            case IS_NOT_NULL:
              result = !carg.constisnull;
              break;
            default:
              throw elog(21, $c, 4072, 'eval_const_expressions_mutator')("unrecognized nulltesttype: %d", ntest.nulltesttype | 0);
              result = false; // keep compiler quiet
              break;
          }
          return makeBoolConst(result, false);
        }
        if (!ntest.argisrow && arg !== null && expr_is_nonnullable(context.root, arg as any as Expr, NOTNULL_SOURCE_HASHTABLE)) {
          let result: boolean = false;
          switch (ntest.nulltesttype) {
            case IS_NULL:
              result = false;
              break;
            case IS_NOT_NULL:
              result = true;
              break;
            default:
              throw elog(21, $c, 4095, 'eval_const_expressions_mutator')("unrecognized nulltesttype: %d", ntest.nulltesttype | 0);
              result = false; // keep compiler quiet
              break;
          }
          return makeBoolConst(result, false);
        }
        newntest = makeNode(NullTest, T_NullTest);
        newntest.arg = arg as any as Expr;
        newntest.nulltesttype = ntest.nulltesttype;
        newntest.argisrow = ntest.argisrow;
        newntest.location = ntest.location;
        return newntest as any as Node;
      }
    case T_BooleanTest:
      {
        // This case could be folded into the generic handling used
        // for ArrayExpr etc.  But because the simplification logic is
        // so trivial, applying evaluate_expr() to perform it would be
        // a heavy overhead.  BooleanTest is probably common enough to
        // justify keeping this bespoke implementation.
        const btest: BooleanTest = node as any as BooleanTest;
        let newbtest: BooleanTest = null;
        let arg: Node = null;
        arg = eval_const_expressions_mutator(btest.arg as any as Node, context);
        if (arg !== null && arg.type === T_Const) {
          // If arg is Const, simplify to constant.
          const carg: Const = arg as any as Const;
          let result: boolean = false;
          switch (btest.booltesttype) {
            case IS_TRUE:
              result = !carg.constisnull && DatumGetBool(carg.constvalue);
              break;
            case IS_NOT_TRUE:
              result = carg.constisnull || !DatumGetBool(carg.constvalue);
              break;
            case IS_FALSE:
              result = !carg.constisnull && !DatumGetBool(carg.constvalue);
              break;
            case IS_NOT_FALSE:
              result = carg.constisnull || DatumGetBool(carg.constvalue);
              break;
            case IS_UNKNOWN:
              result = carg.constisnull;
              break;
            case IS_NOT_UNKNOWN:
              result = !carg.constisnull;
              break;
            default:
              throw elog(21, $c, 4159, 'eval_const_expressions_mutator')("unrecognized booltesttype: %d", btest.booltesttype | 0);
              result = false; // keep compiler quiet
              break;
          }
          return makeBoolConst(result, false);
        }
        if (arg !== null && expr_is_nonnullable(context.root, arg as any as Expr, NOTNULL_SOURCE_HASHTABLE)) {
          // If arg is proven non-nullable, simplify to boolean
          // expression or constant.
          switch (btest.booltesttype) {
            case IS_TRUE:
            case IS_NOT_FALSE:
              return arg;
            case IS_FALSE:
            case IS_NOT_TRUE:
              return make_notclause(arg as any as Expr) as any as Node;
            case IS_UNKNOWN:
              return makeBoolConst(false, false);
            case IS_NOT_UNKNOWN:
              return makeBoolConst(true, false);
            default:
              throw elog(21, $c, 4192, 'eval_const_expressions_mutator')("unrecognized booltesttype: %d", btest.booltesttype | 0);
              break;
          }
        }
        newbtest = makeNode(BooleanTest, T_BooleanTest);
        newbtest.arg = arg as any as Expr;
        newbtest.booltesttype = btest.booltesttype;
        newbtest.location = btest.location;
        return newbtest as any as Node;
      }
    case T_CoerceToDomain:
      {
        // If the domain currently has no constraints, we replace the
        // CoerceToDomain node with a simple RelabelType, which is
        // both far faster to execute and more amenable to later
        // optimization.  We must then mark the plan as needing to be
        // rebuilt if the domain's constraints change.
        //
        // Also, in estimation mode, always replace CoerceToDomain
        // nodes, effectively assuming that the coercion will succeed.
        const cdomain: CoerceToDomain = node as any as CoerceToDomain;
        let newcdomain: CoerceToDomain = null;
        let arg: Node = null;
        arg = eval_const_expressions_mutator(cdomain.arg as any as Node, context);
        if (context.estimate || !DomainHasConstraints(cdomain.resulttype, null)) {
          // Record dependency, if this isn't estimation mode
          if (context.root !== null && !context.estimate) {
            record_plan_type_dependency(context.root, cdomain.resulttype);
          }
          // Generate RelabelType to substitute for CoerceToDomain
          return applyRelabelType(arg, cdomain.resulttype, cdomain.resulttypmod, cdomain.resultcollid, cdomain.coercionformat, cdomain.location, true);
        }
        newcdomain = makeNode(CoerceToDomain, T_CoerceToDomain);
        newcdomain.arg = arg as any as Expr;
        newcdomain.resulttype = cdomain.resulttype;
        newcdomain.resulttypmod = cdomain.resulttypmod;
        newcdomain.resultcollid = cdomain.resultcollid;
        newcdomain.coercionformat = cdomain.coercionformat;
        newcdomain.location = cdomain.location;
        return newcdomain as any as Node;
      }
    case T_PlaceHolderVar:
      {
        const phv: PlaceHolderVar = node as any as PlaceHolderVar;
        // Leave a PHV of an upper query level alone: its expression
        // belongs to that level, which has already preprocessed it.
        // But we do copy the subtree, just to conform to this
        // function's API spec.
        if (phv.phlevelsup > 0) {
          return copyObjectImpl(node);
        }
        // In estimation mode, just strip the PlaceHolderVar node
        // altogether; this amounts to estimating that the contained
        // value won't be forced to null by an outer join.  In regular
        // mode we just use the default behavior (ie, simplify the
        // expression but leave the PlaceHolderVar node intact).
        if (context.estimate) {
          return eval_const_expressions_mutator(phv.phexpr as any as Node, context);
        }
      }
      break;
    case T_ConvertRowtypeExpr:
      {
        const cre: ConvertRowtypeExpr = node as any as ConvertRowtypeExpr;
        let arg: Node = null;
        let newcre: ConvertRowtypeExpr = null;
        arg = eval_const_expressions_mutator(cre.arg as any as Node, context);
        newcre = makeNode(ConvertRowtypeExpr, T_ConvertRowtypeExpr);
        newcre.resulttype = cre.resulttype;
        newcre.convertformat = cre.convertformat;
        newcre.location = cre.location;
        // In case of a nested ConvertRowtypeExpr, we can convert the
        // leaf row directly to the topmost row format without any
        // intermediate conversions. (This works because
        // ConvertRowtypeExpr is used only for child->parent
        // conversion in inheritance trees, which works by exact match
        // of column name, and a column absent in an intermediate
        // result can't be present in the final result.)
        //
        // No need to check more than one level deep, because the
        // above recursion will have flattened anything else.
        if (arg !== null && arg.type === T_ConvertRowtypeExpr) {
          const argcre: ConvertRowtypeExpr = arg as any as ConvertRowtypeExpr;
          arg = argcre.arg as any as Node;
          // Make sure an outer implicit conversion can't hide an
          // inner explicit one.
          if (newcre.convertformat === COERCE_IMPLICIT_CAST) {
            newcre.convertformat = argcre.convertformat;
          }
        }
        newcre.arg = arg as any as Expr;
        if (arg !== null && arg.type === T_Const) {
          return evaluate_expr(newcre as any as Node as any as Expr, exprType(newcre as any as Node), exprTypmod(newcre as any as Node), exprCollation(newcre as any as Node)) as any as Node;
        }
        return newcre as any as Node;
      }
    default:
      break;
  }
  // For any node type not handled above, copy the node unchanged but
  // const-simplify its subexpressions.  This is the correct thing for node
  // types whose behavior might change between planning and execution, such
  // as CurrentOfExpr.  It's also a safe default for new node types not
  // known to this routine.
  return expression_tree_mutator_impl(node, eval_const_expressions_mutator as any, context);
}

/**
 * Subroutine for eval_const_expressions: check for non-Const nodes.
 *
 * We can abort recursion immediately on finding a non-Const node.  This is
 * critical for performance, else eval_const_expressions_mutator would take
 * O(N^2) time on non-simplifiable trees.  However, we do need to descend
 * into List nodes since expression_tree_walker sometimes invokes the walker
 * function directly on List subtrees.
 */
export function contain_non_const_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Const) {
    return false;
  }
  if (node.type === T_List) {
    return expression_tree_walker_impl(node, contain_non_const_walker, context);
  }
  // Otherwise, abort the tree traversal and return true
  return true;
}

/** Subroutine for eval_const_expressions: check if a function is OK to evaluate */
export function ece_function_is_safe(funcid: Oid, context: eval_const_expressions_context): boolean {
  const provolatile: number = func_volatile(funcid);
  // Ordinarily we are only allowed to simplify immutable functions. But for
  // purposes of estimation, we consider it okay to simplify functions that
  // are merely stable; the risk that the result might change from planning
  // time to execution time is worth taking in preference to not being able
  // to estimate the value at all.
  if (provolatile === PROVOLATILE_IMMUTABLE) {
    return true;
  }
  if (context.estimate && provolatile === PROVOLATILE_STABLE) {
    return true;
  }
  return false;
}

/**
 * Subroutine for eval_const_expressions: process arguments of an OR clause
 *
 * This includes flattening of nested ORs as well as recursion to
 * eval_const_expressions to simplify the OR arguments.
 *
 * After simplification, OR arguments are handled as follows:
 *   non constant: keep
 *   FALSE: drop (does not affect result)
 *   TRUE: force result to TRUE
 *   NULL: keep only one
 * We must keep one NULL input because OR expressions evaluate to NULL when no
 * input is TRUE and at least one is NULL.  We don't actually include the NULL
 * here, that's supposed to be done by the caller.
 *
 * The output arguments *haveNull and *forceTrue must be initialized false
 * by the caller.  They will be set true if a NULL constant or TRUE constant,
 * respectively, is detected anywhere in the argument list.
 */
export function simplify_or_arguments(args: List, context: eval_const_expressions_context, haveNull: Arr<boolean>, forceTrue: Arr<boolean>): List {
  let newargs: List = null;
  let unprocessed_args: List = null;
  // We want to ensure that any OR immediately beneath another OR gets
  // flattened into a single OR-list, so as to simplify later reasoning.
  //
  // To avoid stack overflow from recursion of eval_const_expressions, we
  // resort to some tenseness here: we keep a list of not-yet-processed
  // inputs, and handle flattening of nested ORs by prepending to the to-do
  // list instead of recursing.  Now that the parser generates N-argument
  // ORs from simple lists, this complexity is probably less necessary than
  // it once was, but we might as well keep the logic.
  unprocessed_args = list_copy(args);
  while (unprocessed_args) {
    let arg: Node = list_nth_cell(unprocessed_args, 0).ptr_value;
    unprocessed_args = list_delete_first(unprocessed_args);
    // flatten nested ORs as per above comment
    if (is_orclause(arg)) {
      const subargs: List = (arg as any as BoolExpr).args;
      const oldlist: List = unprocessed_args;
      unprocessed_args = list_concat_copy(subargs, unprocessed_args);
      // perhaps-overly-tense code to avoid leaking old lists
      list_free(oldlist);
      continue;
    }
    // If it's not an OR, simplify it
    arg = eval_const_expressions_mutator(arg, context);
    // It is unlikely but not impossible for simplification of a non-OR
    // clause to produce an OR.  Recheck, but don't be too tense about it
    // since it's not a mainstream case.  In particular we don't worry
    // about const-simplifying the input twice, nor about list leakage.
    if (is_orclause(arg)) {
      const subargs: List = (arg as any as BoolExpr).args;
      unprocessed_args = list_concat_copy(subargs, unprocessed_args);
      continue;
    }
    // OK, we have a const-simplified non-OR argument.  Process it per
    // comments above.
    if (arg.type === T_Const) {
      const const_input: Const = arg as any as Const;
      if (const_input.constisnull) {
        haveNull[0] = true;
      } else if (DatumGetBool(const_input.constvalue)) {
        forceTrue[0] = true;
        // Once we detect a TRUE result we can just exit the loop
        // immediately.  However, if we ever add a notion of
        // non-removable functions, we'd need to keep scanning.
        return null;
      }
      // otherwise, we can drop the constant-false input
      continue;
    }
    // else emit the simplified arg into the result list
    newargs = lappend(newargs, arg);
  }
  return newargs;
}

/**
 * Subroutine for eval_const_expressions: process arguments of an AND clause
 *
 * This includes flattening of nested ANDs as well as recursion to
 * eval_const_expressions to simplify the AND arguments.
 *
 * After simplification, AND arguments are handled as follows:
 *   non constant: keep
 *   TRUE: drop (does not affect result)
 *   FALSE: force result to FALSE
 *   NULL: keep only one
 * We must keep one NULL input because AND expressions evaluate to NULL when
 * no input is FALSE and at least one is NULL.  We don't actually include the
 * NULL here, that's supposed to be done by the caller.
 *
 * The output arguments *haveNull and *forceFalse must be initialized false
 * by the caller.  They will be set true if a null constant or false constant,
 * respectively, is detected anywhere in the argument list.
 */
export function simplify_and_arguments(args: List, context: eval_const_expressions_context, haveNull: Arr<boolean>, forceFalse: Arr<boolean>): List {
  let newargs: List = null;
  let unprocessed_args: List = null;
  // See comments in simplify_or_arguments
  unprocessed_args = list_copy(args);
  while (unprocessed_args) {
    let arg: Node = list_nth_cell(unprocessed_args, 0).ptr_value;
    unprocessed_args = list_delete_first(unprocessed_args);
    // flatten nested ANDs as per above comment
    if (is_andclause(arg)) {
      const subargs: List = (arg as any as BoolExpr).args;
      const oldlist: List = unprocessed_args;
      unprocessed_args = list_concat_copy(subargs, unprocessed_args);
      // perhaps-overly-tense code to avoid leaking old lists
      list_free(oldlist);
      continue;
    }
    // If it's not an AND, simplify it
    arg = eval_const_expressions_mutator(arg, context);
    // It is unlikely but not impossible for simplification of a non-AND
    // clause to produce an AND.  Recheck, but don't be too tense about it
    // since it's not a mainstream case.  In particular we don't worry
    // about const-simplifying the input twice, nor about list leakage.
    if (is_andclause(arg)) {
      const subargs: List = (arg as any as BoolExpr).args;
      unprocessed_args = list_concat_copy(subargs, unprocessed_args);
      continue;
    }
    // OK, we have a const-simplified non-AND argument.  Process it per
    // comments above.
    if (arg.type === T_Const) {
      const const_input: Const = arg as any as Const;
      if (const_input.constisnull) {
        haveNull[0] = true;
      } else if (!DatumGetBool(const_input.constvalue)) {
        forceFalse[0] = true;
        // Once we detect a FALSE result we can just exit the loop
        // immediately.  However, if we ever add a notion of
        // non-removable functions, we'd need to keep scanning.
        return null;
      }
      // otherwise, we can drop the constant-true input
      continue;
    }
    // else emit the simplified arg into the result list
    newargs = lappend(newargs, arg);
  }
  return newargs;
}

/**
 * Subroutine for eval_const_expressions: try to simplify boolean equality
 * or inequality condition
 *
 * Inputs are the operator OID and the simplified arguments to the operator.
 * Returns a simplified expression if successful, or NULL if cannot
 * simplify the expression.
 *
 * The idea here is to reduce "x = true" to "x" and "x = false" to "NOT x",
 * or similarly "x <> true" to "NOT x" and "x <> false" to "x".
 * This is only marginally useful in itself, but doing it in constant folding
 * ensures that we will recognize these forms as being equivalent in, for
 * example, partial index matching.
 *
 * We come here only if simplify_function has failed; therefore we cannot
 * see two constant inputs, nor a constant-NULL input.
 */
export function simplify_boolean_equality(opno: Oid, args: List): Node {
  let leftop: Node = null;
  let rightop: Node = null;
  leftop = list_nth_cell(args, 0).ptr_value;
  rightop = list_nth_cell(args, 1).ptr_value;
  if (leftop !== null && leftop.type === T_Const) {
    if (opno === BooleanEqualOperator) {
      if (DatumGetBool((leftop as any as Const).constvalue)) {
        return rightop; // true = foo
      } else {
        return negate_clause(rightop); // false = foo
      }
    } else {
      if (DatumGetBool((leftop as any as Const).constvalue)) {
        return negate_clause(rightop); // true <> foo
      } else {
        return rightop; // false <> foo
      }
    }
  }
  if (rightop !== null && rightop.type === T_Const) {
    if (opno === BooleanEqualOperator) {
      if (DatumGetBool((rightop as any as Const).constvalue)) {
        return leftop; // foo = true
      } else {
        return negate_clause(leftop); // foo = false
      }
    } else {
      if (DatumGetBool((rightop as any as Const).constvalue)) {
        return negate_clause(leftop); // foo <> true
      } else {
        return leftop; // foo <> false
      }
    }
  }
  return null;
}

/**
 * Subroutine for eval_const_expressions: try to simplify a function call
 * (which might originally have been an operator; we don't care)
 *
 * Inputs are the function OID, actual result type OID (which is needed for
 * polymorphic functions), result typmod, result collation, the input
 * collation to use for the function, the original argument list (not
 * const-simplified yet, unless process_args is false), and some flags;
 * also the context data for eval_const_expressions.
 *
 * Returns a simplified expression if successful, or NULL if cannot
 * simplify the function call.
 *
 * This function is also responsible for converting named-notation argument
 * lists into positional notation and/or adding any needed default argument
 * expressions; which is a bit grotty, but it avoids extra fetches of the
 * function's pg_proc tuple.  For this reason, the args list is
 * pass-by-reference.  Conversion and const-simplification of the args list
 * will be done even if simplification of the function call itself is not
 * possible.
 */
export function simplify_function(funcid: Oid, result_type: Oid, result_typmod: number, result_collid: Oid, input_collid: Oid, args_p: Arr<List>, funcvariadic: boolean, process_args: boolean, allow_non_const: boolean, context: eval_const_expressions_context): Expr {
  let args: List = args_p[0];
  let func_tuple: HeapTupleData = null;
  let func_form: FormData_pg_proc = null;
  let newexpr: Expr = null;
  // We have three strategies for simplification: execute the function to
  // deliver a constant result, use a transform function to generate a
  // substitute node tree, or expand in-line the body of the function
  // definition (which only works for simple SQL-language functions, but
  // that is a common case).  Each case needs access to the function's
  // pg_proc tuple, so fetch it just once.
  //
  // Note: the allow_non_const flag suppresses both the second and third
  // strategies; so if !allow_non_const, simplify_function can only return a
  // Const or NULL.  Argument-list rewriting happens anyway, though.
  func_tuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (func_tuple === null) {
    throw elog(21, $c, 4691, 'simplify_function')("cache lookup failed for function %u", funcid);
  }
  func_form = FormData_pg_proc.of(GETSTRUCT(func_tuple));
  // Process the function arguments, unless the caller did it already.
  //
  // Here we must deal with named or defaulted arguments, and then
  // recursively apply eval_const_expressions to the whole argument list.
  if (process_args) {
    args = expand_function_arguments(args, false, result_type, func_tuple);
    args = expression_tree_mutator_impl(args as any as Node, eval_const_expressions_mutator as any, context) as any as List;
    // Argument processing done, give it back to the caller
    args_p[0] = args;
  }
  // Now attempt simplification of the function call proper.
  newexpr = evaluate_function(funcid, result_type, result_typmod, result_collid, input_collid, args, funcvariadic, func_tuple, context);
  if (newexpr === null && allow_non_const && func_form.prosupport !== 0) {
    // Build a SupportRequestSimplify node to pass to the support
    // function, pointing to a dummy FuncExpr node containing the
    // simplified arg list.  We use this approach to present a uniform
    // interface to the support function regardless of how the target
    // function is actually being invoked.
    const fexpr = new FuncExpr();
    fexpr.type = T_FuncExpr;
    fexpr.funcid = funcid;
    fexpr.funcresulttype = result_type;
    fexpr.funcretset = func_form.proretset;
    fexpr.funcvariadic = funcvariadic;
    fexpr.funcformat = COERCE_EXPLICIT_CALL;
    fexpr.funccollid = result_collid;
    fexpr.inputcollid = input_collid;
    fexpr.args = args;
    fexpr.location = -1;
    const req = new SupportRequestSimplify();
    req.type = T_SupportRequestSimplify;
    req.root = context.root;
    req.fcall = fexpr;
    newexpr = DatumGetPointer(OidFunctionCall1Coll(func_form.prosupport, 0, req ?? 0));
    // catch a possible API misunderstanding
  }
  if (newexpr === null && allow_non_const) {
    newexpr = inline_function(funcid, result_type, result_collid, input_collid, args, funcvariadic, func_tuple, context);
  }
  ReleaseSysCache(func_tuple);
  return newexpr;
}

/**
 * simplify_aggref
 *   Call the Aggref.aggfnoid's prosupport function to allow it to
 *   determine if simplification of the Aggref is possible.  Returns the
 *   newly simplified node if conversion took place; otherwise, returns the
 *   original Aggref.
 *
 * See SupportRequestSimplifyAggref comments in supportnodes.h for further
 * details.
 */
export function simplify_aggref(aggref: Aggref, context: eval_const_expressions_context): Node {
  const prosupport: Oid = get_func_support(aggref.aggfnoid);
  if (prosupport !== 0) {
    let newnode: Node = null;
    const req = new SupportRequestSimplifyAggref();
    // Build a SupportRequestSimplifyAggref node to pass to the support
    // function.
    req.type = T_SupportRequestSimplifyAggref;
    req.root = context.root;
    req.aggref = aggref;
    newnode = DatumGetPointer(OidFunctionCall1Coll(prosupport, 0, req ?? 0));
    // We expect the support function to return either a new Node or NULL
    // (when simplification isn't possible).
    if (newnode !== null) {
      return newnode;
    }
  }
  return aggref as any as Node;
}

/**
 * var_is_nonnullable: check to see if the Var cannot be NULL
 *
 * If the Var is defined NOT NULL and meanwhile is not nulled by any outer
 * joins or grouping sets, then we can know that it cannot be NULL.
 *
 * "source" specifies where we should look for NOT NULL proofs.
 */
export function var_is_nonnullable(root: PlannerInfo, var_: Var, source: NotNullSource): boolean {
  // skip upper-level Vars
  if (var_.varlevelsup !== 0) {
    return false;
  }
  // could the Var be nulled by any outer joins or grouping sets?
  if (var_.varnullingrels !== null) {
    return false;
  }
  // If the Var has a non-default returning type, it could be NULL
  // regardless of any NOT NULL constraint.  For example, OLD.col is NULL
  // for INSERT, and NEW.col is NULL for DELETE.
  if (var_.varreturningtype !== VAR_RETURNING_DEFAULT) {
    return false;
  }
  // system columns cannot be NULL
  if (var_.varattno < 0) {
    return true;
  }
  // we don't trust whole-row Vars
  if (var_.varattno === 0) {
    return false;
  }
  // Check if the Var is defined as NOT NULL.
  switch (source) {
    case NOTNULL_SOURCE_RELOPT:
      {
        // We retrieve the column NOT NULL constraint information from
        // the corresponding RelOptInfo.
        let rel: RelOptInfo = null;
        let notnullattnums: Bitmapset = null;
        rel = find_base_rel(root, var_.varno);
        notnullattnums = rel.notnullattnums;
        return bms_is_member(var_.varattno, notnullattnums);
      }
    case NOTNULL_SOURCE_HASHTABLE:
      {
        // We retrieve the column NOT NULL constraint information from
        // the hash table.
        let rte: RangeTblEntry = null;
        let notnullattnums: Bitmapset = null;
        rte = root.simple_rte_array ? root.simple_rte_array[var_.varno] : list_nth(root.parse.rtable, var_.varno - 1);
        // We can only reason about ordinary relations
        if (rte.rtekind !== RTE_RELATION) {
          return false;
        }
        // We must skip inheritance parent tables, as some child
        // tables may have a NOT NULL constraint for a column while
        // others may not.  This cannot happen with partitioned
        // tables, though.
        if (rte.inh && rte.relkind !== RELKIND_PARTITIONED_TABLE) {
          return false;
        }
        notnullattnums = find_relation_notnullatts(root, rte.relid);
        return bms_is_member(var_.varattno, notnullattnums);
      }
    case NOTNULL_SOURCE_CATALOG:
      {
        // We check the attnullability field in the tuple descriptor.
        // This is necessary rather than checking the attnotnull field
        // from the attribute relation, because attnotnull is also set
        // for invalid (NOT VALID) NOT NULL constraints, which do not
        // guarantee the absence of NULLs.
        let rte: RangeTblEntry = null;
        let rel: RelationData = null;
        let attr: CompactAttribute = null;
        let result: boolean = false;
        rte = root.simple_rte_array ? root.simple_rte_array[var_.varno] : list_nth(root.parse.rtable, var_.varno - 1);
        // We can only reason about ordinary relations
        if (rte.rtekind !== RTE_RELATION) {
          return false;
        }
        // We must skip inheritance parent tables, as some child
        // tables may have a NOT NULL constraint for a column while
        // others may not.  This cannot happen with partitioned
        // tables, though.
        //
        // Note that we need to check if the relation actually has any
        // children, as we might not have done that yet.
        if (rte.relkind !== RELKIND_PARTITIONED_TABLE && rte.inh && has_subclass(rte.relid)) {
          return false;
        }
        // We need not lock the relation since it was already locked
        rel = table_open(rte.relid, NoLock);
        attr = TupleDescCompactAttr(rel.rd_att, var_.varattno - 1);
        result = attr.attnullability === ATTNULLABLE_VALID;
        // We cannot trust a NOT NULL constraint on a virtual
        // generated column of a partitioned table.  Each partition
        // enforces it against its own generation expression, which
        // can differ from the parent's expression used by the query.
        if (result && rte.relkind === RELKIND_PARTITIONED_TABLE && TupleDescAttr(rel.rd_att, var_.varattno - 1).attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
          result = false;
        }
        table_close(rel, NoLock);
        return result;
      }
    default:
      throw elog(21, $c, 4943, 'var_is_nonnullable')("unrecognized NotNullSource: %d", source | 0);
      break;
  }
  return false;
}

/**
 * expr_is_nonnullable: check to see if the Expr cannot be NULL
 *
 * Returns true iff the given 'expr' cannot produce SQL NULLs.
 *
 * source: specifies where we should look for NOT NULL proofs for Vars.
 * - NOTNULL_SOURCE_RELOPT: Used when RelOptInfos have been generated.  We
 * retrieve nullability information directly from the RelOptInfo corresponding
 * to the Var.
 * - NOTNULL_SOURCE_HASHTABLE: Used when RelOptInfos are not yet available,
 * but we have already collected relation-level not-null constraints into the
 * global hash table.
 * - NOTNULL_SOURCE_CATALOG: Used for raw parse trees where neither
 * RelOptInfos nor the hash table are available.  In this case, we check the
 * column's attnullability in the tuple descriptor.
 *
 * For now, we support only a limited set of expression types.  Support for
 * additional node types can be added in the future.
 */
export function expr_is_nonnullable(root: PlannerInfo, expr: Expr, source: NotNullSource): boolean {
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  switch ((expr as any as Node).type) {
    case T_Var:
      {
        if (root) {
          return var_is_nonnullable(root, expr as any as Var, source);
        }
      }
      break;
    case T_Const:
      return !(expr as any as Const).constisnull;
    case T_CoalesceExpr:
      {
        // A CoalesceExpr returns NULL if and only if all its
        // arguments are NULL.  Therefore, we can determine that a
        // CoalesceExpr cannot be NULL if at least one of its
        // arguments can be proven non-nullable.
        const coalesceexpr: CoalesceExpr = expr as any as CoalesceExpr;
        {
          let arg: Expr = null;
          let arg__outerloop: Expr = intPtr(1);
          for (; arg__outerloop; arg__outerloop = null) {
            for (let arg__state = { l: coalesceexpr.args, i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length && (arg = ListCell.at(arg__state.l.elements, arg__state.i).ptr_value, true); arg__state.i++) {
              if (expr_is_nonnullable(root, arg, source)) {
                return true;
              }
            }
          }
        }
      }
      break;
    case T_MinMaxExpr:
      {
        // Like CoalesceExpr, a MinMaxExpr returns NULL only if all
        // its arguments evaluate to NULL.
        const minmaxexpr: MinMaxExpr = expr as any as MinMaxExpr;
        {
          let arg: Expr = null;
          let arg__outerloop: Expr = intPtr(1);
          for (; arg__outerloop; arg__outerloop = null) {
            for (let arg__state = { l: minmaxexpr.args, i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length && (arg = ListCell.at(arg__state.l.elements, arg__state.i).ptr_value, true); arg__state.i++) {
              if (expr_is_nonnullable(root, arg, source)) {
                return true;
              }
            }
          }
        }
      }
      break;
    case T_CaseExpr:
      {
        // A CASE expression is non-nullable if all branch results are
        // non-nullable.  We must also verify that the default result
        // (ELSE) exists and is non-nullable.
        const caseexpr: CaseExpr = expr as any as CaseExpr;
        // The default result must be present and non-nullable
        if (caseexpr.defresult === null || !expr_is_nonnullable(root, caseexpr.defresult, source)) {
          return false;
        }
        // All branch results must be non-nullable
        {
          let casewhen: CaseWhen = null;
          let casewhen__outerloop: CaseWhen = intPtr(1);
          for (; casewhen__outerloop; casewhen__outerloop = null) {
            for (let casewhen__state = { l: caseexpr.args, i: 0 } as ForEachState; casewhen__state.l !== null && casewhen__state.i < casewhen__state.l.length && (casewhen = ListCell.at(casewhen__state.l.elements, casewhen__state.i).ptr_value, true); casewhen__state.i++) {
              if (!expr_is_nonnullable(root, casewhen.result, source)) {
                return false;
              }
            }
          }
        }
        return true;
      }
      break;
    case T_ArrayExpr:
      {
        // An ARRAY[] expression always returns a valid Array object,
        // even if it is empty (ARRAY[]) or contains NULLs
        // (ARRAY[NULL]).  It never evaluates to a SQL NULL.
        return true;
      }
    case T_NullTest:
      {
        // An IS NULL / IS NOT NULL expression always returns a
        // boolean value.  It never returns SQL NULL.
        return true;
      }
    case T_BooleanTest:
      {
        // A BooleanTest expression always evaluates to a boolean
        // value.  It never returns SQL NULL.
        return true;
      }
    case T_RelabelType:
      {
        // RelabelType does not change the nullability of the data.
        // The result is non-nullable if and only if the argument is
        // non-nullable.
        return expr_is_nonnullable(root, (expr as any as RelabelType).arg, source);
      }
    default:
      break;
  }
  return false;
}

/**
 * expand_function_arguments: convert named-notation args to positional args
 * and/or insert default args, as needed
 *
 * Returns a possibly-transformed version of the args list.
 *
 * If include_out_arguments is true, then the args list and the result
 * include OUT arguments.
 *
 * The expected result type of the call must be given, for sanity-checking
 * purposes.  Also, we ask the caller to provide the function's actual
 * pg_proc tuple, not just its OID.
 *
 * If we need to change anything, the input argument list is copied, not
 * modified.
 *
 * Note: this gets applied to operator argument lists too, even though the
 * cases it handles should never occur there.  This should be OK since it
 * will fall through very quickly if there's nothing to do.
 */
export function expand_function_arguments(args: List, include_out_arguments: boolean, result_type: Oid, func_tuple: HeapTupleData): List {
  const funcform: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(func_tuple));
  let proargtypes: Arr<Oid> = funcform.proargtypes.values;
  let pronargs: number = funcform.pronargs;
  let has_named_args: boolean = false;
  let lc: ListCell = null;
  // If we are asked to match to OUT arguments, then use the proallargtypes
  // array (which includes those); otherwise use proargtypes (which
  // doesn't).  Of course, if proallargtypes is null, we always use
  // proargtypes.  (Fetching proallargtypes is annoyingly expensive
  // considering that we may have nothing to do here, but fortunately the
  // common case is include_out_arguments == false.)
  if (include_out_arguments) {
    let proallargtypes: Datum = 0;
    const isNull = [false];
    proallargtypes = SysCacheGetAttr(PROCOID, func_tuple, Anum_pg_proc_proallargtypes, isNull);
    if (!isNull[0]) {
      const arr: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(proallargtypes)));
      pronargs = readI32(arr.$add(ArrayType.$size));
      if (arr.ndim !== 1 || pronargs < 0 || arr.dataoffset !== 0 || arr.elemtype !== OIDOID) {
        throw elog(21, $c, 5139, 'expand_function_arguments')("proallargtypes is not a 1-D Oid array or it contains nulls");
      }
      proargtypes = arrAt(arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)), "u32");
    }
  }
  // Do we have any named arguments?
  for (let lc__state = { l: args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const arg: Node = lc.ptr_value;
    if (arg.type === T_NamedArgExpr) {
      has_named_args = true;
      break;
    }
  }
  // If so, we must apply reorder_function_arguments
  if (has_named_args) {
    args = reorder_function_arguments(args, pronargs, func_tuple);
    // Recheck argument types and add casts if needed
    recheck_cast_function_args(args, result_type, proargtypes, pronargs, func_tuple);
  } else if (list_length(args) < pronargs) {
    // No named args, but we seem to be short some defaults
    args = add_function_defaults(args, pronargs, func_tuple);
    // Recheck argument types and add casts if needed
    recheck_cast_function_args(args, result_type, proargtypes, pronargs, func_tuple);
  }
  return args;
}

/**
 * reorder_function_arguments: convert named-notation args to positional args
 *
 * This function also inserts default argument values as needed, since it's
 * impossible to form a truly valid positional call without that.
 */
export function reorder_function_arguments(args: List, pronargs: number, func_tuple: HeapTupleData): List {
  const funcform: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(func_tuple));
  const nargsprovided: number = list_length(args);
  let lc: ListCell = null;
  let i: number = 0;
  if (pronargs < 0 || pronargs > FUNC_MAX_ARGS) {
    throw elog(21, $c, 5196, 'reorder_function_arguments')("too many function arguments");
  }
  const argarray: Arr<Node> = newArray(100, null);
  fillAs(argarray, "ptr", 0, pronargs * 8);
  // Deconstruct the argument list into an array indexed by argnumber
  i = 0;
  for (let lc__state = { l: args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const arg: Node = lc.ptr_value;
    if (arg.type !== T_NamedArgExpr) {
      // positional argument, assumed to precede all named args
      argarray[i++] = arg;
    } else {
      const na: NamedArgExpr = arg as any as NamedArgExpr;
      argarray[na.argnumber] = na.arg as any as Node;
    }
  }
  // Fetch default expressions, if needed, and insert into array at proper
  // locations (they aren't necessarily consecutive or all used)
  if (nargsprovided < pronargs) {
    const defaults: List = fetch_function_defaults(func_tuple);
    i = pronargs - funcform.pronargdefaults;
    for (let lc__state = { l: defaults, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      if (argarray[i] === null) {
        argarray[i] = lc.ptr_value;
      }
      i++;
    }
  }
  // Now reconstruct the args list in proper order
  args = null;
  for (i = 0; i < pronargs; i++) {
    args = lappend(args, argarray[i]);
  }
  return args;
}

/**
 * add_function_defaults: add missing function arguments from its defaults
 *
 * This is used only when the argument list was positional to begin with,
 * and so we know we just need to add defaults at the end.
 */
export function add_function_defaults(args: List, pronargs: number, func_tuple: HeapTupleData): List {
  const nargsprovided: number = list_length(args);
  let defaults: List = null;
  let ndelete: number = 0;
  // Get all the default expressions from the pg_proc tuple
  defaults = fetch_function_defaults(func_tuple);
  // Delete any unused defaults from the list
  ndelete = nargsprovided + list_length(defaults) - pronargs;
  if (ndelete < 0) {
    throw elog(21, $c, 5268, 'add_function_defaults')("not enough default arguments");
  }
  if (ndelete > 0) {
    defaults = list_delete_first_n(defaults, ndelete);
  }
  // And form the combined argument list, not modifying the input list
  return list_concat_copy(args, defaults);
}

/** fetch_function_defaults: get function's default arguments as expression list */
export function fetch_function_defaults(func_tuple: HeapTupleData): List {
  let defaults: List = null;
  let proargdefaults: Datum = 0;
  let str: Ptr = null;
  proargdefaults = SysCacheGetAttrNotNull(PROCOID, func_tuple, Anum_pg_proc_proargdefaults);
  str = text_to_cstring(DatumGetPointer(proargdefaults));
  defaults = stringToNode(str);
  pfree(str);
  return defaults;
}

/**
 * recheck_cast_function_args: recheck function args and typecast as needed
 * after adding defaults.
 *
 * It is possible for some of the defaulted arguments to be polymorphic;
 * therefore we can't assume that the default expressions have the correct
 * data types already.  We have to re-resolve polymorphics and do coercion
 * just like the parser did.
 *
 * This should be a no-op if there are no polymorphic arguments,
 * but we do it anyway to be sure.
 *
 * Note: if any casts are needed, the args list is modified in-place;
 * caller should have already copied the list structure.
 */
export function recheck_cast_function_args(args: List, result_type: Oid, proargtypes: Arr<Oid>, pronargs: number, func_tuple: HeapTupleData): void {
  const funcform: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(func_tuple));
  let nargs: number = 0;
  let rettype: Oid = 0;
  let lc: ListCell = null;
  if (list_length(args) > FUNC_MAX_ARGS) {
    throw elog(21, $c, 5322, 'recheck_cast_function_args')("too many function arguments");
  }
  nargs = 0;
  const actual_arg_types = padArray(new Uint32Array(100), [0]);
  for (let lc__state = { l: args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    actual_arg_types[nargs++] = exprType(lc.ptr_value);
  }
  const declared_arg_types = numbers(Uint32Array, 100);
  copyNumbers(declared_arg_types, 0, proargtypes, 0, "u32", pronargs * 4);
  rettype = enforce_generic_type_consistency(actual_arg_types, declared_arg_types, nargs, funcform.prorettype, false);
  // let's just check we got the same answer as the parser did ...
  if (rettype !== result_type) {
    throw elog(21, $c, 5337, 'recheck_cast_function_args')("function's resolved result type changed during planning");
  }
  // perform any necessary typecasting of arguments
  make_fn_arguments(null, args, actual_arg_types, declared_arg_types);
}

/**
 * evaluate_function: try to pre-evaluate a function call
 *
 * We can do this if the function is strict and has any constant-null inputs
 * (just return a null constant), or if the function is immutable and has all
 * constant inputs (call it and return the result as a Const node).  In
 * estimation mode we are willing to pre-evaluate stable functions too.
 *
 * Returns a simplified expression if successful, or NULL if cannot
 * simplify the function.
 */
export function evaluate_function(funcid: Oid, result_type: Oid, result_typmod: number, result_collid: Oid, input_collid: Oid, args: List, funcvariadic: boolean, func_tuple: HeapTupleData, context: eval_const_expressions_context): Expr {
  const funcform: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(func_tuple));
  let has_nonconst_input: boolean = false;
  let has_null_input: boolean = false;
  let arg: ListCell = null;
  let newexpr: FuncExpr = null;
  // Can't simplify if it returns a set.
  if (funcform.proretset) {
    return null;
  }
  // Can't simplify if it returns RECORD.  The immediate problem is that it
  // will be needing an expected tupdesc which we can't supply here.
  //
  // In the case where it has OUT parameters, we could build an expected
  // tupdesc from those, but there may be other gotchas lurking.  In
  // particular, if the function were to return NULL, we would produce a
  // null constant with no remaining indication of which concrete record
  // type it is.  For now, seems best to leave the function call unreduced.
  if (funcform.prorettype === RECORDOID) {
    return null;
  }
  // Check for constant inputs and especially constant-NULL inputs.
  for (let arg__state = { l: args, i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
    if (arg.ptr_value.type === T_Const) {
      has_null_input = (+has_null_input | +arg.ptr_value.constisnull) !== 0;
    } else {
      has_nonconst_input = true;
    }
  }
  // If the function is strict and has a constant-NULL input, it will never
  // be called at all, so we can replace the call by a NULL constant, even
  // if there are other inputs that aren't constant, and even if the
  // function is not otherwise immutable.
  if (funcform.proisstrict && has_null_input) {
    return makeNullConst(result_type, result_typmod, result_collid);
  }
  // Otherwise, can simplify only if all inputs are constants. (For a
  // non-strict function, constant NULL inputs are treated the same as
  // constant non-NULL inputs.)
  if (has_nonconst_input) {
    return null;
  }
  // Ordinarily we are only allowed to simplify immutable functions. But for
  // purposes of estimation, we consider it okay to simplify functions that
  // are merely stable; the risk that the result might change from planning
  // time to execution time is worth taking in preference to not being able
  // to estimate the value at all.
  if (funcform.provolatile === PROVOLATILE_IMMUTABLE) {
  // okay
  } else if (context.estimate && funcform.provolatile === PROVOLATILE_STABLE) {
  } else {
    // okay
    return null;
  }
  // OK, looks like we can simplify this operator/function.
  //
  // Build a new FuncExpr node containing the already-simplified arguments.
  newexpr = makeNode(FuncExpr, T_FuncExpr);
  newexpr.funcid = funcid;
  newexpr.funcresulttype = result_type;
  newexpr.funcretset = false;
  newexpr.funcvariadic = funcvariadic;
  newexpr.funcformat = COERCE_EXPLICIT_CALL; // doesn't matter
  newexpr.funccollid = result_collid; // doesn't matter
  newexpr.inputcollid = input_collid;
  newexpr.args = args;
  newexpr.location = -1;
  return evaluate_expr(newexpr, result_type, result_typmod, result_collid);
}

/**
 * inline_function: try to expand a function call inline
 *
 * If the function is a sufficiently simple SQL-language function
 * (just "SELECT expression"), then we can inline it and avoid the rather
 * high per-call overhead of SQL functions.  Furthermore, this can expose
 * opportunities for constant-folding within the function expression.
 *
 * We have to beware of some special cases however.  A directly or
 * indirectly recursive function would cause us to recurse forever,
 * so we keep track of which functions we are already expanding and
 * do not re-expand them.  Also, if a parameter is used more than once
 * in the SQL-function body, we require it not to contain any volatile
 * functions (volatiles might deliver inconsistent answers) nor to be
 * unreasonably expensive to evaluate.  The expensiveness check not only
 * prevents us from doing multiple evaluations of an expensive parameter
 * at runtime, but is a safety value to limit growth of an expression due
 * to repeated inlining.
 *
 * We must also beware of changing the volatility or strictness status of
 * functions by inlining them.
 *
 * Also, at the moment we can't inline functions returning RECORD.  This
 * doesn't work in the general case because it discards information such
 * as OUT-parameter declarations.
 *
 * Also, context-dependent expression nodes in the argument list are trouble.
 *
 * Returns a simplified expression if successful, or NULL if cannot
 * simplify the function.
 */
export function inline_function(funcid: Oid, result_type: Oid, result_collid: Oid, input_collid: Oid, args: List, funcvariadic: boolean, func_tuple: HeapTupleData, context: eval_const_expressions_context): Expr {
  let funcform: FormData_pg_proc = null;
  let src: Ptr = null;
  let tmp: Datum = 0;
  let isNull = [false];
  let oldcxt: MemoryContextData = null;
  let mycxt: MemoryContextData = null;
  let callback_arg: inline_error_callback_arg;
  let sqlerrcontext: ErrorContextCallback;
  let fexpr: FuncExpr = null;
  let pinfo: SQLFunctionParseInfo = null;
  let rettupdesc = [null] as Arr<TupleDescData>;
  let pstate: ParseState = null;
  let raw_parsetree_list: List = null;
  let querytree_list: List = null;
  let querytree: Query = null;
  let newexpr: Node = null;
  let usecounts: Arr<number> = null;
  let arg: ListCell = null;
  let i: number = 0;
  fail: {
    funcform = FormData_pg_proc.of(GETSTRUCT(func_tuple));
    callback_arg = new inline_error_callback_arg();
    sqlerrcontext = new ErrorContextCallback();
    // Forget it if the function is not SQL-language or has other showstopper
    // properties.  (The prokind and nargs checks are just paranoia.)
    if (funcform.prolang !== SQLlanguageId || funcform.prokind !== PROKIND_FUNCTION || funcform.prosecdef || funcform.proretset || funcform.prorettype === RECORDOID || !heap_attisnull(func_tuple, Anum_pg_proc_proconfig, null) || funcform.pronargs !== list_length(args)) {
      return null;
    }
    // Check for recursive function, and give up trying to expand if so
    if (list_member_oid(context.active_fns, funcid)) {
      return null;
    }
    // Check permission to call function (fail later, if not)
    if (object_aclcheck(ProcedureRelationId, funcid, GetUserId(), 128n) !== ACLCHECK_OK) {
      return null;
    }
    // Check whether a plugin wants to hook function entry/exit
    if (needs_fmgr_hook === null ? 0 : +needs_fmgr_hook(funcid)) {
      return null;
    }
    // Make a temporary memory context, so that we don't leak all the stuff
    // that parsing might create.
    mycxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("inline_function"), 0, 8192, 8388608);
    oldcxt = MemoryContextSwitchTo(mycxt);
    // We need a dummy FuncExpr node containing the already-simplified
    // arguments.  (In some cases we don't really need it, but building it is
    // cheap enough that it's not worth contortions to avoid.)
    fexpr = makeNode(FuncExpr, T_FuncExpr);
    fexpr.funcid = funcid;
    fexpr.funcresulttype = result_type;
    fexpr.funcretset = false;
    fexpr.funcvariadic = funcvariadic;
    fexpr.funcformat = COERCE_EXPLICIT_CALL; // doesn't matter
    fexpr.funccollid = result_collid; // doesn't matter
    fexpr.inputcollid = input_collid;
    fexpr.args = args;
    fexpr.location = -1;
    // Fetch the function body
    tmp = SysCacheGetAttrNotNull(PROCOID, func_tuple, Anum_pg_proc_prosrc);
    src = text_to_cstring(DatumGetPointer(tmp));
    // Setup error traceback support for ereport().  This is so that we can
    // finger the function that bad information came from.
    callback_arg.proname = funcform.proname.data;
    callback_arg.prosrc = src;
    sqlerrcontext.callback = sql_inline_error_callback;
    sqlerrcontext.arg = callback_arg;
    sqlerrcontext.previous = error_context_stack;
    set_error_context_stack(sqlerrcontext);
    // If we have prosqlbody, pay attention to that not prosrc
    tmp = SysCacheGetAttr(PROCOID, func_tuple, Anum_pg_proc_prosqlbody, isNull);
    if (!isNull[0]) {
      let n: Node = null;
      let query_list: List = null;
      n = stringToNode(text_to_cstring(DatumGetPointer(tmp)));
      if (n.type === T_List) {
        query_list = list_nth_cell(n as any as List, 0).ptr_value;
      } else {
        query_list = list_make1_impl(T_List, list_make_ptr_cell(n));
      }
      if (list_length(query_list) !== 1) {
        break fail;
      }
      querytree = list_nth_cell(query_list, 0).ptr_value;
      // Because we'll insist below that the querytree have an empty rtable
      // and no sublinks, it cannot have any relation references that need
      // to be locked or rewritten.  So we can omit those steps.
    } else {
      // Set up to handle parameters while parsing the function body.
      pinfo = prepare_sql_fn_parse_info(func_tuple, fexpr as any as Node, input_collid);
      // We just do parsing and parse analysis, not rewriting, because
      // rewriting will not affect table-free-SELECT-only queries, which is
      // all that we care about.  Also, we can punt as soon as we detect
      // more than one command in the function body.
      raw_parsetree_list = pg_parse_query(src);
      if (list_length(raw_parsetree_list) !== 1) {
        break fail;
      }
      pstate = make_parsestate(null);
      pstate.p_sourcetext = src;
      sql_fn_parser_setup(pstate, pinfo);
      querytree = transformTopLevelStmt(pstate, list_nth_cell(raw_parsetree_list, 0).ptr_value);
      free_parsestate(pstate);
    }
    // The single command must be a simple "SELECT expression".
    //
    // Note: if you change the tests involved in this, see also plpgsql's
    // exec_simple_check_plan().  That generally needs to have the same idea
    // of what's a "simple expression", so that inlining a function that
    // previously wasn't inlined won't change plpgsql's conclusion.
    if ((querytree as any as Node).type !== T_Query || querytree.commandType !== CMD_SELECT || querytree.hasAggs || querytree.hasWindowFuncs || querytree.hasTargetSRFs || querytree.hasSubLinks || querytree.cteList !== null || querytree.rtable !== null || querytree.jointree.fromlist !== null || querytree.jointree.quals !== null || querytree.groupClause !== null || querytree.groupingSets !== null || querytree.havingQual !== null || querytree.windowClause !== null || querytree.distinctClause !== null || querytree.sortClause !== null || querytree.limitOffset !== null || querytree.limitCount !== null || querytree.setOperations !== null || list_length(querytree.targetList) !== 1) {
      break fail;
    }
    // If the function result is composite, resolve it
    get_expr_result_type(fexpr as any as Node, null, rettupdesc);
    // Make sure the function (still) returns what it's declared to.  This
    // will raise an error if wrong, but that's okay since the function would
    // fail at runtime anyway.  Note that check_sql_fn_retval will also insert
    // a coercion if needed to make the tlist expression match the declared
    // type of the function.
    //
    // Note: we do not try this until we have verified that no rewriting was
    // needed; that's probably not important, but let's be careful.
    querytree_list = list_make1_impl(T_List, list_make_ptr_cell(querytree));
    if (check_sql_fn_retval(list_make1_impl(T_List, list_make_ptr_cell(querytree_list)), result_type, rettupdesc[0], funcform.prokind, false)) {
      break fail;
    }
    // reject whole-tuple-result cases
    // Given the tests above, check_sql_fn_retval shouldn't have decided to
    // inject a projection step, but let's just make sure.
    if (querytree !== list_nth_cell(querytree_list, 0).ptr_value) {
      break fail;
    }
    // Now we can grab the tlist expression
    newexpr = list_nth_cell(querytree.targetList, 0).ptr_value.expr as any as Node;
    // If the SQL function returns VOID, we can only inline it if it is a
    // SELECT of an expression returning VOID (ie, it's just a redirection to
    // another VOID-returning function).  In all non-VOID-returning cases,
    // check_sql_fn_retval should ensure that newexpr returns the function's
    // declared result type, so this test shouldn't fail otherwise; but we may
    // as well cope gracefully if it does.
    if (exprType(newexpr) !== result_type) {
      break fail;
    }
    // Additional validity checks on the expression.  It mustn't be more
    // volatile than the surrounding function (this is to avoid breaking hacks
    // that involve pretending a function is immutable when it really ain't).
    // If the surrounding function is declared strict, then the expression
    // must contain only strict constructs and must use all of the function
    // parameters (this is overkill, but an exact analysis is hard).
    if (funcform.provolatile === PROVOLATILE_IMMUTABLE && contain_mutable_functions(newexpr)) {
      break fail;
    } else if (funcform.provolatile === PROVOLATILE_STABLE && contain_volatile_functions(newexpr)) {
      break fail;
    }
    if (funcform.proisstrict && contain_nonstrict_functions(newexpr)) {
      break fail;
    }
    // If any parameter expression contains a context-dependent node, we can't
    // inline, for fear of putting such a node into the wrong context.
    if (contain_context_dependent_node(args as any as Node)) {
      break fail;
    }
    // We may be able to do it; there are still checks on parameter usage to
    // make, but those are most easily done in combination with the actual
    // substitution of the inputs.  So start building expression with inputs
    // substituted.
    usecounts = numbers(Int32Array, funcform.pronargs);
    newexpr = substitute_actual_parameters(newexpr, funcform.pronargs, args, usecounts);
    // Now check for parameter usage
    i = 0;
    for (let arg__state = { l: args, i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
      const param: Node = arg.ptr_value;
      if (usecounts[i] === 0) {
        // Param not used at all: uncool if func is strict
        if (funcform.proisstrict) {
          break fail;
        }
      } else if (usecounts[i] !== 1) {
        // Param used multiple times: uncool if expensive or volatile
        // We define "expensive" as "contains any subplan or more than 10
        // operators".  Note that the subplan search has to be done
        // explicitly, since cost_qual_eval() will barf on unplanned
        // subselects.
        if (contain_subplans(param)) {
          break fail;
        }
        const eval_cost = new QualCost();
        cost_qual_eval(eval_cost, list_make1_impl(T_List, list_make_ptr_cell(param)), null);
        if (eval_cost.startup + eval_cost.per_tuple > 10 * cpu_operator_cost) {
          break fail;
        }
        // Check volatility last since this is more expensive than the
        // above tests
        if (contain_volatile_functions(param)) {
          break fail;
        }
      }
      i++;
    }
    // Whew --- we can make the substitution.  Copy the modified expression
    // out of the temporary memory context, and clean up.
    MemoryContextSwitchTo(oldcxt);
    newexpr = copyObjectImpl(newexpr);
    MemoryContextDelete(mycxt);
    // If the result is of a collatable type, force the result to expose the
    // correct collation.  In most cases this does not matter, but it's
    // possible that the function result is used directly as a sort key or in
    // other places where we expect exprCollation() to tell the truth.
    if (result_collid !== 0) {
      const exprcoll: Oid = exprCollation(newexpr);
      if (exprcoll !== 0 && exprcoll !== result_collid) {
        const newnode: CollateExpr = makeNode(CollateExpr, T_CollateExpr);
        newnode.arg = newexpr as any as Expr;
        newnode.collOid = result_collid;
        newnode.location = -1;
        newexpr = newnode as any as Node;
      }
    }
    // Since there is now no trace of the function in the plan tree, we must
    // explicitly record the plan's dependency on the function.
    if (context.root) {
      record_plan_function_dependency(context.root, funcid);
    }
    // Recursively try to simplify the modified expression.  Here we must add
    // the current function to the context list of active functions.
    context.active_fns = lappend_oid(context.active_fns, funcid);
    newexpr = eval_const_expressions_mutator(newexpr, context);
    context.active_fns = list_delete_last(context.active_fns);
    set_error_context_stack(sqlerrcontext.previous);
    return newexpr as any as Expr;
  }
  // Here if func is not inlinable: release temp memory and return NULL
  MemoryContextSwitchTo(oldcxt);
  MemoryContextDelete(mycxt);
  set_error_context_stack(sqlerrcontext.previous);
  return null;
}

/** Replace Param nodes by appropriate actual parameters */
export function substitute_actual_parameters(expr: Node, nargs: number, args: List, usecounts: Arr<number>): Node {
  const context = new substitute_actual_parameters_context();
  context.nargs = nargs;
  context.args = args;
  context.usecounts = usecounts;
  return substitute_actual_parameters_mutator(expr, context);
}

export function substitute_actual_parameters_mutator(node: Node, context: substitute_actual_parameters_context): Node {
  if (node === null) {
    return null;
  }
  if (node.type === T_Param) {
    const param: Param = node as any as Param;
    if (param.paramkind !== PARAM_EXTERN) {
      throw elog(21, $c, 5860, 'substitute_actual_parameters_mutator')("unexpected paramkind: %d", param.paramkind | 0);
    }
    if (param.paramid <= 0 || param.paramid > context.nargs) {
      throw elog(21, $c, 5862, 'substitute_actual_parameters_mutator')("invalid paramid: %d", param.paramid);
    }
    // Count usage of parameter
    context.usecounts[param.paramid - 1]++;
    // Select the appropriate actual arg and replace the Param with it
    // We don't need to copy at this time (it'll get done later)
    return list_nth(context.args, param.paramid - 1);
  }
  return expression_tree_mutator_impl(node, substitute_actual_parameters_mutator as any, context);
}

/** error context callback to let us supply a call-stack traceback */
export function sql_inline_error_callback(arg: any): void {
  const callback_arg: inline_error_callback_arg = arg;
  let syntaxerrposition: number = 0;
  // If it's a syntax error, convert to internal syntax error report
  syntaxerrposition = geterrposition();
  if (syntaxerrposition > 0) {
    errposition(0);
    internalerrposition(syntaxerrposition);
    internalerrquery(callback_arg.prosrc);
  }
  errcontext_msg("SQL function \"%s\" during inlining", callback_arg.proname);
}

/**
 * evaluate_expr: pre-evaluate a constant expression
 *
 * We use the executor's routine ExecEvalExpr() to avoid duplication of
 * code and ensure we get the same result as the executor would get.
 */
export function evaluate_expr(expr: Expr, result_type: Oid, result_typmod: number, result_collation: Oid): Expr {
  let estate: EState = null;
  let exprstate: ExprState = null;
  let oldcontext: MemoryContextData = null;
  let const_val: Datum = 0;
  const const_is_null = [false];
  const resultTypLen = [0];
  const resultTypByVal = [false];
  // To use the executor, we need an EState.
  estate = CreateExecutorState();
  // We can use the estate's working context to avoid memory leaks.
  oldcontext = MemoryContextSwitchTo(estate.es_query_cxt);
  // Make sure any opfuncids are filled in.
  fix_opfuncids(expr as any as Node);
  // Prepare expr for execution.  (Note: we can't use ExecPrepareExpr
  // because it'd result in recursively invoking eval_const_expressions.)
  exprstate = ExecInitExpr(expr, null);
  // And evaluate it.
  //
  // It is OK to use a default econtext because none of the ExecEvalExpr()
  // code used in this situation will use econtext.  That might seem
  // fortuitous, but it's not so unreasonable --- a constant expression does
  // not depend on context, by definition, n'est ce pas?
  const_val = ExecEvalExprSwitchContext(exprstate, estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate), const_is_null);
  // Get info needed about result datatype
  get_typlenbyval(result_type, resultTypLen, resultTypByVal);
  // Get back to outer memory context
  MemoryContextSwitchTo(oldcontext);
  // Must copy result out of sub-context used by expression eval.
  //
  // Also, if it's varlena, forcibly detoast it.  This protects us against
  // storing TOAST pointers into plans that might outlive the referenced
  // data.  (makeConst would handle detoasting anyway, but it's worth a few
  // extra lines here so that we can do the copy and detoast in one step.)
  if (!const_is_null[0]) {
    if (resultTypLen[0] === -1) {
      const_val = pg_detoast_datum_copy(DatumGetPointer(const_val)) ?? 0;
    } else {
      const_val = datumCopy(const_val, resultTypByVal[0], resultTypLen[0]);
    }
  }
  // Release all the junk we just created
  FreeExecutorState(estate);
  // Make the constant result node.
  return makeConst(result_type, result_typmod, result_collation, resultTypLen[0], const_val, const_is_null[0], resultTypByVal[0]);
}

/**
 * inline_function_in_from
 *   Attempt to "inline" a function in the FROM clause.
 *
 * "rte" is an RTE_FUNCTION rangetable entry.  If it represents a call of a
 * function that can be inlined, expand the function and return the
 * substitute Query structure.  Otherwise, return NULL.
 *
 * We assume that the RTE's expression has already been put through
 * eval_const_expressions(), which among other things will take care of
 * default arguments and named-argument notation.
 *
 * This has a good deal of similarity to inline_function(), but that's
 * for the general-expression case, and there are enough differences to
 * justify separate functions.
 */
export function inline_function_in_from(root: PlannerInfo, rte: RangeTblEntry): Query {
  let rtfunc: RangeTblFunction = null;
  let fexpr: FuncExpr = null;
  let func_oid: Oid = 0;
  let func_tuple: HeapTupleData = null;
  let funcform: FormData_pg_proc = null;
  let oldcxt: MemoryContextData = null;
  let mycxt: MemoryContextData = null;
  let tmp: Datum = 0;
  let src: Ptr = null;
  let callback_arg: inline_error_callback_arg;
  let sqlerrcontext: ErrorContextCallback;
  let querytree: Query = null;
  fail: {
    callback_arg = new inline_error_callback_arg();
    sqlerrcontext = new ErrorContextCallback();
    querytree = null;
    // Guard against infinite recursion during expansion by checking for stack
    // overflow.  (There's no need to do more.)
    check_stack_depth();
    // Fail if the RTE has ORDINALITY - we don't implement that here.
    if (rte.funcordinality) {
      return null;
    }
    // Fail if RTE isn't a single, simple FuncExpr
    if (list_length(rte.functions) !== 1) {
      return null;
    }
    rtfunc = list_nth_cell(rte.functions, 0).ptr_value;
    if (rtfunc.funcexpr.type !== T_FuncExpr) {
      return null;
    }
    fexpr = rtfunc.funcexpr as any as FuncExpr;
    func_oid = fexpr.funcid;
    // Refuse to inline if the arguments contain any volatile functions or
    // sub-selects.  Volatile functions are rejected because inlining may
    // result in the arguments being evaluated multiple times, risking a
    // change in behavior.  Sub-selects are rejected partly for implementation
    // reasons (pushing them down another level might change their behavior)
    // and partly because they're likely to be expensive and so multiple
    // evaluation would be bad.
    if (contain_volatile_functions(fexpr.args as any as Node) || contain_subplans(fexpr.args as any as Node)) {
      return null;
    }
    // Check permission to call function (fail later, if not)
    if (object_aclcheck(ProcedureRelationId, func_oid, GetUserId(), 128n) !== ACLCHECK_OK) {
      return null;
    }
    // Check whether a plugin wants to hook function entry/exit
    if (needs_fmgr_hook === null ? 0 : +needs_fmgr_hook(func_oid)) {
      return null;
    }
    // OK, let's take a look at the function's pg_proc entry.
    func_tuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(func_oid));
    if (func_tuple === null) {
      throw elog(21, $c, 6058, 'inline_function_in_from')("cache lookup failed for function %u", func_oid);
    }
    funcform = FormData_pg_proc.of(GETSTRUCT(func_tuple));
    // If the function SETs any configuration parameters, inlining would cause
    // us to miss making those changes.
    if (!heap_attisnull(func_tuple, Anum_pg_proc_proconfig, null)) {
      ReleaseSysCache(func_tuple);
      return null;
    }
    // Make a temporary memory context, so that we don't leak all the stuff
    // that parsing and rewriting might create.  If we succeed, we'll copy
    // just the finished query tree back up to the caller's context.
    mycxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("inline_function_in_from"), 0, 8192, 8388608);
    oldcxt = MemoryContextSwitchTo(mycxt);
    // Fetch the function body
    tmp = SysCacheGetAttrNotNull(PROCOID, func_tuple, Anum_pg_proc_prosrc);
    src = text_to_cstring(DatumGetPointer(tmp));
    // If the function has an attached support function that can handle
    // SupportRequestInlineInFrom, then attempt to inline with that.
    if (funcform.prosupport) {
      const req = new SupportRequestInlineInFrom();
      req.type = T_SupportRequestInlineInFrom;
      req.root = root;
      req.rtfunc = rtfunc;
      req.proc = func_tuple;
      querytree = DatumGetPointer(OidFunctionCall1Coll(funcform.prosupport, 0, req ?? 0));
    }
    // Setup error traceback support for ereport().  This is so that we can
    // finger the function that bad information came from.  We don't install
    // this while running the support function, since it'd be likely to do the
    // wrong thing: any parse errors reported during that are very likely not
    // against the raw function source text.
    callback_arg.proname = funcform.proname.data;
    callback_arg.prosrc = src;
    sqlerrcontext.callback = sql_inline_error_callback;
    sqlerrcontext.arg = callback_arg;
    sqlerrcontext.previous = error_context_stack;
    set_error_context_stack(sqlerrcontext);
    // If SupportRequestInlineInFrom didn't work, try our built-in inlining
    // mechanism.
    if (querytree === null) {
      querytree = inline_sql_function_in_from(root, rtfunc, fexpr, func_tuple, funcform, src);
    }
    if (querytree === null) {
      break fail;
    }
    // no luck there either, fail
    // The result had better be a SELECT Query.
    // Looks good --- substitute parameters into the query.
    querytree = substitute_actual_parameters_in_from(querytree, funcform.pronargs, fexpr.args);
    // Copy the modified query out of the temporary memory context, and clean
    // up.
    MemoryContextSwitchTo(oldcxt);
    querytree = copyObjectImpl(querytree);
    MemoryContextDelete(mycxt);
    set_error_context_stack(sqlerrcontext.previous);
    ReleaseSysCache(func_tuple);
    // We don't have to fix collations here because the upper query is already
    // parsed, ie, the collations in the RTE are what count.
    // Since there is now no trace of the function in the plan tree, we must
    // explicitly record the plan's dependency on the function.
    record_plan_function_dependency(root, func_oid);
    // We must also notice if the inserted query adds a dependency on the
    // calling role due to RLS quals.
    if (querytree.hasRowSecurity) {
      root.glob.dependsOnRole = true;
    }
    return querytree;
  }
  // Here if func is not inlinable: release temp memory and return NULL
  MemoryContextSwitchTo(oldcxt);
  MemoryContextDelete(mycxt);
  set_error_context_stack(sqlerrcontext.previous);
  ReleaseSysCache(func_tuple);
  return null;
}

/**
 * inline_sql_function_in_from
 *
 * This implements inline_function_in_from for SQL-language functions.
 * Returns NULL if the function couldn't be inlined.
 *
 * The division of labor between here and inline_function_in_from is based
 * on the rule that inline_function_in_from should make all checks that are
 * certain to be required in both this case and the support-function case.
 * Support functions might also want to make checks analogous to the ones
 * made here, but then again they might not, or they might just assume that
 * the function they are attached to can validly be inlined.
 */
export function inline_sql_function_in_from(root: PlannerInfo, rtfunc: RangeTblFunction, fexpr: FuncExpr, func_tuple: HeapTupleData, funcform: FormData_pg_proc, src: Ptr): Query {
  let sqlbody: Datum = 0;
  const isNull = [false];
  let querytree_list: List = null;
  let querytree: Query = null;
  let functypclass: TypeFuncClass = 0;
  const rettupdesc = [null] as Arr<TupleDescData>;
  // The function must be declared to return a set, else inlining would
  // change the results if the contained SELECT didn't return exactly one
  // row.
  if (!fexpr.funcretset) {
    return null;
  }
  // Forget it if the function is not SQL-language or has other showstopper
  // properties.  In particular it mustn't be declared STRICT, since we
  // couldn't enforce that.  It also mustn't be VOLATILE, because that is
  // supposed to cause it to be executed with its own snapshot, rather than
  // sharing the snapshot of the calling query.  We also disallow returning
  // SETOF VOID, because inlining would result in exposing the actual result
  // of the function's last SELECT, which should not happen in that case.
  // (Rechecking prokind, proretset, and pronargs is just paranoia.)
  if (funcform.prolang !== SQLlanguageId || funcform.prokind !== PROKIND_FUNCTION || funcform.proisstrict || funcform.provolatile === PROVOLATILE_VOLATILE || funcform.prorettype === VOIDOID || funcform.prosecdef || !funcform.proretset || list_length(fexpr.args) !== funcform.pronargs) {
    return null;
  }
  // If we have prosqlbody, pay attention to that not prosrc
  sqlbody = SysCacheGetAttr(PROCOID, func_tuple, Anum_pg_proc_prosqlbody, isNull);
  if (!isNull[0]) {
    let n: Node = null;
    n = stringToNode(text_to_cstring(DatumGetPointer(sqlbody)));
    if (n.type === T_List) {
      querytree_list = list_nth_cell(n as any as List, 0).ptr_value;
    } else {
      querytree_list = list_make1_impl(T_List, list_make_ptr_cell(n));
    }
    if (list_length(querytree_list) !== 1) {
      return null;
    }
    querytree = list_nth_cell(querytree_list, 0).ptr_value;
    // Acquire necessary locks, then apply rewriter.
    AcquireRewriteLocks(querytree, true, false);
    querytree_list = pg_rewrite_query(querytree);
    if (list_length(querytree_list) !== 1) {
      return null;
    }
    querytree = list_nth_cell(querytree_list, 0).ptr_value;
  } else {
    let pinfo: SQLFunctionParseInfo = null;
    let raw_parsetree_list: List = null;
    // Set up to handle parameters while parsing the function body.  We
    // can use the FuncExpr just created as the input for
    // prepare_sql_fn_parse_info.
    pinfo = prepare_sql_fn_parse_info(func_tuple, fexpr as any as Node, fexpr.inputcollid);
    // Parse, analyze, and rewrite (unlike inline_function(), we can't
    // skip rewriting here).  We can fail as soon as we find more than one
    // query, though.
    raw_parsetree_list = pg_parse_query(src);
    if (list_length(raw_parsetree_list) !== 1) {
      return null;
    }
    querytree_list = pg_analyze_and_rewrite_withcb(list_nth_cell(raw_parsetree_list, 0).ptr_value, src, sql_fn_parser_setup as any, pinfo, null);
    if (list_length(querytree_list) !== 1) {
      return null;
    }
    querytree = list_nth_cell(querytree_list, 0).ptr_value;
  }
  // Also resolve the actual function result tupdesc, if composite.  If we
  // have a coldeflist, believe that; otherwise use get_expr_result_type.
  // (This logic should match ExecInitFunctionScan.)
  if (rtfunc.funccolnames !== null) {
    functypclass = TYPEFUNC_RECORD;
    rettupdesc[0] = BuildDescFromLists(rtfunc.funccolnames, rtfunc.funccoltypes, rtfunc.funccoltypmods, rtfunc.funccolcollations);
  } else {
    functypclass = get_expr_result_type(fexpr as any as Node, null, rettupdesc);
  }
  // The single command must be a plain SELECT.
  if ((querytree as any as Node).type !== T_Query || querytree.commandType !== CMD_SELECT) {
    return null;
  }
  // Make sure the function (still) returns what it's declared to.  This
  // will raise an error if wrong, but that's okay since the function would
  // fail at runtime anyway.  Note that check_sql_fn_retval will also insert
  // coercions if needed to make the tlist expression(s) match the declared
  // type of the function.  We also ask it to insert dummy NULL columns for
  // any dropped columns in rettupdesc, so that the elements of the modified
  // tlist match up to the attribute numbers.
  //
  // If the function returns a composite type, don't inline unless the check
  // shows it's returning a whole tuple result; otherwise what it's
  // returning is a single composite column which is not what we need.
  if (!check_sql_fn_retval(list_make1_impl(T_List, list_make_ptr_cell(querytree_list)), fexpr.funcresulttype, rettupdesc[0], funcform.prokind, true) && (functypclass === TYPEFUNC_COMPOSITE || functypclass === TYPEFUNC_COMPOSITE_DOMAIN || functypclass === TYPEFUNC_RECORD)) {
    return null; // reject not-whole-tuple-result cases
  }
  // check_sql_fn_retval might've inserted a projection step, but that's
  // fine; just make sure we use the upper Query.
  querytree = list_nth_cell(querytree_list, 0).ptr_value;
  return querytree;
}

/**
 * Replace Param nodes by appropriate actual parameters
 *
 * This is just enough different from substitute_actual_parameters()
 * that it needs its own code.
 */
export function substitute_actual_parameters_in_from(expr: Query, nargs: number, args: List): Query {
  const context = new substitute_actual_parameters_in_from_context();
  context.nargs = nargs;
  context.args = args;
  context.sublevels_up = 1;
  return query_tree_mutator_impl(expr, substitute_actual_parameters_in_from_mutator as any, context, 0);
}

export function substitute_actual_parameters_in_from_mutator(node: Node, context: substitute_actual_parameters_in_from_context): Node {
  let result: Node = null;
  if (node === null) {
    return null;
  }
  if (node.type === T_Query) {
    context.sublevels_up++;
    result = query_tree_mutator_impl(node as any as Query, substitute_actual_parameters_in_from_mutator as any, context, 0) as any as Node;
    context.sublevels_up--;
    return result;
  }
  if (node.type === T_Param) {
    const param: Param = node as any as Param;
    if (param.paramkind === PARAM_EXTERN) {
      if (param.paramid <= 0 || param.paramid > context.nargs) {
        throw elog(21, $c, 6397, 'substitute_actual_parameters_in_from_mutator')("invalid paramid: %d", param.paramid);
      }
      // Since the parameter is being inserted into a subquery, we must
      // adjust levels.
      result = copyObjectImpl(list_nth(context.args, param.paramid - 1));
      IncrementVarSublevelsUp(result, context.sublevels_up, 0);
      return result;
    }
  }
  return expression_tree_mutator_impl(node, substitute_actual_parameters_in_from_mutator as any, context);
}

/**
 * pull_paramids
 *   Returns a Bitmapset containing the paramids of all PARAM_EXEC Params
 *   in 'expr'.
 */
export function pull_paramids(expr: Expr): Bitmapset {
  const result = [null] as Arr<Bitmapset>;
  pull_paramids_walker(expr as any as Node, result);
  return result[0];
}

export function pull_paramids_walker(node: Node, context: Arr<Bitmapset>): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Param) {
    const param: Param = node as any as Param;
    if (param.paramkind === PARAM_EXEC) {
      context[0] = bms_add_member(context[0], param.paramid);
    }
    return false;
  }
  return expression_tree_walker_impl(node, pull_paramids_walker as any, context);
}

/**
 * expression_has_grouping_conflict
 *   Detect whether 'expr' would distinguish rows that a grouping mechanism
 *   (GROUP BY, DISTINCT, DISTINCT ON, window PARTITION BY, or set operation)
 *   considers equal.
 *
 * The caller supplies a get_eqop callback (see clauses.h) so the same walker
 * serves every grouping context.  The callback identifies a grouping column by
 * returning a valid eqop for its Var.  A grouping column is safe to reference
 * only if the reference yields the same result for every value the grouping
 * treats as equal.  Otherwise, pushing the clause past the grouping could
 * discard rows that the grouping would have combined into a single group.
 *
 * The reference is provably safe only when the grouping column is a direct
 * operand of a comparison that tests the grouping's own equality.  Such an
 * operand is rejected when the comparison's operator does not have equality
 * semantics compatible with the grouping eqop, or, for a nondeterministic
 * collation, when the comparison applies a collation other than the column's.
 *
 * For a nondeterministic collation, every other reference is rejected: a
 * comparison under a different collation, and any function or operator over
 * the column, because we cannot tell whether the function yields the same
 * result for values the grouping treats as equal, and many do not.  A column
 * with a deterministic collation is not restricted this way.
 *
 * This leaves one case uncaught: with a deterministic collation, a function
 * over the column can still feed a finer comparison than the direct-operand
 * check sees, for example record_image_ops over a rebuilt record, or scale()
 * over numeric where two equal values differ in scale.  Catching it would
 * require knowing that a type's equality is bitwise, which we do not test
 * here.
 *
 * Returns true if any such conflict exists.
 */
export function expression_has_grouping_conflict(expr: Node, get_eqop: grouping_eqop_callback, context: any): boolean {
  if (expr === null) {
    return false;
  }
  const ctx = new grouping_walker_ctx();
  ctx.get_eqop = get_eqop;
  ctx.cb_context = context;
  ctx.case_var = null;
  return grouping_conflict_walker(expr, ctx);
}

/**
 * Walker function for expression_has_grouping_conflict.
 *
 * A comparison node checks its direct operands with grouping_check_operand,
 * which does not recurse into a grouping-column operand.  A grouping column
 * therefore reaches the Var branch only when it is referenced in some other
 * way: wrapped in a function or other expression, used as the whole qual (a
 * bare boolean column), or used as an operand of an operator that is not a
 * btree/hash member and so is not treated as a comparison here.
 *
 * Comparison nodes are OpExpr/ScalarArrayOpExpr whose operator is a btree/hash
 * member, and RowCompareExpr (one operator and collation per column).  A
 * simple CASE (CaseExpr with a non-NULL arg) is a comparison in disguise:
 * parse analysis builds each WHEN as "OpExpr(CaseTestExpr op val)", with the
 * CaseTestExpr standing in for the arg.  If the arg is a Var (after looking
 * through RelabelType), it is bound in ctx->case_var while the WHEN
 * conditions are walked and each CaseTestExpr is resolved to it, so the Var
 * is checked exactly as each WHEN uses it.  Any other arg is walked once as
 * a non-operand and its CaseTestExprs are ignored, as are those in an
 * ArrayCoerceExpr's elemexpr and a JsonConstructorExpr's coercion, which
 * stand for something else.
 */
export function grouping_conflict_walker(node: Node, ctx: grouping_walker_ctx): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    // A grouping column reaches here when it was not handled as a direct
    // operand by a comparison node above (see the function header).  That
    // is safe for a deterministic collation, but not for a
    // nondeterministic one, where the reference may distinguish values
    // the grouping considers equal.  A bare boolean qual is safe too:
    // boolean is not collatable, so it takes the deterministic path here.
    if (ctx.get_eqop(var_, ctx.cb_context) !== 0 && var_.varcollid !== 0 && !get_collation_isdeterministic(var_.varcollid)) {
      return true;
    }
    return false;
  } else if (node.type === T_OpExpr) {
    const opexpr: OpExpr = node as any as OpExpr;
    if (op_is_safe_index_member(opexpr.opno)) {
      return grouping_check_operands(opexpr.opno, opexpr.inputcollid, opexpr.args, ctx);
    }
    // fall through
  } else if (node.type === T_ScalarArrayOpExpr) {
    const saop: ScalarArrayOpExpr = node as any as ScalarArrayOpExpr;
    if (op_is_safe_index_member(saop.opno)) {
      return grouping_check_operands(saop.opno, saop.inputcollid, saop.args, ctx);
    }
    // fall through
  } else if (node.type === T_RowCompareExpr) {
    const rcexpr: RowCompareExpr = node as any as RowCompareExpr;
    let lc_l: ListCell = null;
    let lc_r: ListCell = null;
    let lc_o: ListCell = null;
    let lc_c: ListCell = null;
    // Each column is compared under its own operator and inputcollid.
    for (let lc_l__state = { l1: rcexpr.largs, l2: rcexpr.rargs, l3: rcexpr.opnos, l4: rcexpr.inputcollids, i: 0 } as ForFourState; (lc_l = lc_l__state.l1 !== null && lc_l__state.i < lc_l__state.l1.length ? ListCell.at(lc_l__state.l1.elements, lc_l__state.i) : null, lc_r = lc_l__state.l2 !== null && lc_l__state.i < lc_l__state.l2.length ? ListCell.at(lc_l__state.l2.elements, lc_l__state.i) : null, lc_o = lc_l__state.l3 !== null && lc_l__state.i < lc_l__state.l3.length ? ListCell.at(lc_l__state.l3.elements, lc_l__state.i) : null, lc_c = lc_l__state.l4 !== null && lc_l__state.i < lc_l__state.l4.length ? ListCell.at(lc_l__state.l4.elements, lc_l__state.i) : null, lc_l !== null && lc_r !== null && lc_o !== null && lc_c !== null); lc_l__state.i++) {
      const opno: Oid = lc_o.oid_value;
      const collid: Oid = lc_c.oid_value;
      if (grouping_check_operand(lc_l.ptr_value, opno, collid, ctx) || grouping_check_operand(lc_r.ptr_value, opno, collid, ctx)) {
        return true;
      }
    }
    return false;
  } else if (node.type === T_CaseTestExpr) {
    // A direct operand of a comparison is handled by
    // grouping_check_operand; any other use is a non-operand reference to
    // the Var it stands for, if any.
    return grouping_conflict_walker(ctx.case_var as any as Node, ctx);
  } else if (node.type === T_ArrayCoerceExpr) {
    const acexpr: ArrayCoerceExpr = node as any as ArrayCoerceExpr;
    const save_case_var: Var = ctx.case_var;
    let result: boolean = false;
    if (grouping_conflict_walker(acexpr.arg as any as Node, ctx)) {
      return true;
    }
    // The CaseTestExpr in elemexpr is an array element, not case_var.
    ctx.case_var = null;
    result = grouping_conflict_walker(acexpr.elemexpr as any as Node, ctx);
    ctx.case_var = save_case_var;
    return result;
  } else if (node.type === T_JsonConstructorExpr) {
    const ctor: JsonConstructorExpr = node as any as JsonConstructorExpr;
    const save_case_var: Var = ctx.case_var;
    let result: boolean = false;
    if (grouping_conflict_walker(ctor.args as any as Node, ctx)) {
      return true;
    }
    if (grouping_conflict_walker(ctor.func as any as Node, ctx)) {
      return true;
    }
    // The CaseTestExpr in coercion is the JSON result, not case_var.
    ctx.case_var = null;
    result = grouping_conflict_walker(ctor.coercion as any as Node, ctx);
    ctx.case_var = save_case_var;
    return result;
  } else if (node.type === T_CaseExpr && (node as any as CaseExpr).arg !== null) {
    const cexpr: CaseExpr = node as any as CaseExpr;
    let arg: Node = cexpr.arg as any as Node;
    const save_case_var: Var = ctx.case_var;
    let result: boolean = false;
    // Look through RelabelType to find a direct Var arg.
    while (arg !== null && arg.type === T_RelabelType) {
      arg = (arg as any as RelabelType).arg as any as Node;
    }
    // A Var arg needs no walk of its own: each WHEN condition refers to
    // it through a CaseTestExpr, which is resolved to the Var and checked
    // as the WHEN uses it.  Any other arg is a non-operand reference in
    // its own right: walk it once here and ignore its CaseTestExprs.
    if (arg !== null && arg.type === T_Var) {
      ctx.case_var = arg as any as Var;
    } else {
      if (grouping_conflict_walker(arg, ctx)) {
        return true;
      }
      ctx.case_var = null;
    }
    {
      let cw: CaseWhen = null;
      let cw__outerloop: CaseWhen = intPtr(1);
      for (; cw__outerloop; cw__outerloop = null) {
        for (let cw__state = { l: cexpr.args, i: 0 } as ForEachState; cw__state.l !== null && cw__state.i < cw__state.l.length && (cw = ListCell.at(cw__state.l.elements, cw__state.i).ptr_value, true); cw__state.i++) {
          if (grouping_conflict_walker(cw.expr as any as Node, ctx)) {
            result = true;
            break;
          }
        }
      }
    }
    ctx.case_var = save_case_var;
    if (result) {
      return true;
    }
    // The results and the default result contain no CaseTestExpr.
    {
      let cw: CaseWhen = null;
      let cw__outerloop: CaseWhen = intPtr(1);
      for (; cw__outerloop; cw__outerloop = null) {
        for (let cw__state = { l: cexpr.args, i: 0 } as ForEachState; cw__state.l !== null && cw__state.i < cw__state.l.length && (cw = ListCell.at(cw__state.l.elements, cw__state.i).ptr_value, true); cw__state.i++) {
          if (grouping_conflict_walker(cw.result as any as Node, ctx)) {
            return true;
          }
        }
      }
    }
    return grouping_conflict_walker(cexpr.defresult as any as Node, ctx);
  }
  return expression_tree_walker_impl(node, grouping_conflict_walker as any, ctx);
}

/**
 * grouping_check_operands
 *   Check every argument of a comparison node as a direct operand of the
 *   comparison's operator 'opno' and collation 'inputcollid'.
 */
export function grouping_check_operands(opno: Oid, inputcollid: Oid, args: List, ctx: grouping_walker_ctx): boolean {
  let lc: ListCell = null;
  for (let lc__state = { l: args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    if (grouping_check_operand(lc.ptr_value, opno, inputcollid, ctx)) {
      return true;
    }
  }
  return false;
}

/**
 * grouping_check_operand
 *   Handle one operand 'arg' of a comparison with operator 'opno' and
 *   collation 'inputcollid'.
 *
 * If 'arg' is a grouping column (after looking through RelabelType, or through
 * a CaseTestExpr to the Var it stands for), verify that comparison's operator
 * has equality semantics compatible with the grouping eqop and, for a
 * nondeterministic collation, that it uses the same collation; such a direct
 * operand is then fully handled and is not recursed into.  Any other operand
 * is walked normally, so a grouping column buried inside it is seen as a
 * non-operand reference.
 */
export function grouping_check_operand(arg: Node, opno: Oid, inputcollid: Oid, ctx: grouping_walker_ctx): boolean {
  let node: Node = arg;
  while (node !== null && node.type === T_RelabelType) {
    node = (node as any as RelabelType).arg as any as Node;
  }
  if (node !== null && node.type === T_CaseTestExpr) {
    node = ctx.case_var as any as Node;
  }
  if (node !== null && node.type === T_Var) {
    const var_: Var = node as any as Var;
    const grouping_eqop: Oid = ctx.get_eqop(var_, ctx.cb_context);
    if (grouping_eqop !== 0) {
      // incompatible equality semantics
      if (!equality_ops_are_compatible(opno, grouping_eqop)) {
        return true;
      }
      // nondeterministic collation compared under a different collation
      if (var_.varcollid !== 0 && !get_collation_isdeterministic(var_.varcollid) && inputcollid !== var_.varcollid) {
        return true;
      }
    }
    return false; // direct operand handled; do not recurse
  }
  return grouping_conflict_walker(arg, ctx);
}

/**
 * Build ScalarArrayOpExpr on top of 'exprs.' 'haveNonConst' indicates
 * whether at least one of the expressions is not Const.  When it's false,
 * the array constant is built directly; otherwise, we have to build a child
 * ArrayExpr. The 'exprs' list gets freed if not directly used in the output
 * expression tree.
 */
export function make_SAOP_expr(oper: Oid, leftexpr: Node, coltype: Oid, arraycollid: Oid, inputcollid: Oid, exprs: List, haveNonConst: boolean): ScalarArrayOpExpr {
  let arrayNode: Node = null;
  let saopexpr: ScalarArrayOpExpr = null;
  const arraytype: Oid = get_array_type(coltype);
  if (arraytype === 0) {
    return null;
  }
  // Assemble an array from the list of constants.  It seems more profitable
  // to build a const array.  But in the presence of other nodes, we don't
  // have a specific value here and must employ an ArrayExpr instead.
  if (haveNonConst) {
    const arrayExpr: ArrayExpr = makeNode(ArrayExpr, T_ArrayExpr);
    // array_collid will be set by parse_collate.c
    arrayExpr.element_typeid = coltype;
    arrayExpr.array_typeid = arraytype;
    arrayExpr.multidims = false;
    arrayExpr.elements = exprs;
    arrayExpr.location = -1;
    arrayNode = arrayExpr as any as Node;
  } else {
    const typlen = [0];
    const typbyval = [false];
    const typalign = byteBox(0);
    let elems: Arr<Datum> = null;
    let nulls: Arr<boolean> = null;
    let i: number = 0;
    let arrayConst: ArrayType = null;
    const dims = new Int32Array([list_length(exprs)]);
    get_typlenbyvalalign(coltype, typlen, typbyval, typalign);
    elems = newArray<Datum>(list_length(exprs), 0);
    nulls = newArray(list_length(exprs), false);
    {
      let value: Const = null;
      let value__outerloop: Const = intPtr(1);
      for (; value__outerloop; value__outerloop = null) {
        for (let value__state = { l: exprs, i: 0 } as ForEachState; value__state.l !== null && value__state.i < value__state.l.length && (value = ListCell.at(value__state.l.elements, value__state.i).ptr_value, true); value__state.i++) {
          elems[i] = value.constvalue;
          nulls[i++] = value.constisnull;
        }
      }
    }
    const lbs = new Int32Array([1]);
    arrayConst = construct_md_array(elems, nulls, 1, dims, lbs, coltype, typlen[0], typbyval[0], typalign.$m.i8[typalign.$o]);
    arrayNode = makeConst(arraytype, -1, arraycollid, -1, arrayConst ?? 0, false, false) as any as Node;
    pfree(elems);
    pfree(typed(nulls, "bool"));
    list_free(exprs);
  }
  // Build the SAOP expression node
  saopexpr = makeNode(ScalarArrayOpExpr, T_ScalarArrayOpExpr);
  saopexpr.opno = oper;
  saopexpr.opfuncid = get_opcode(oper);
  saopexpr.hashfuncid = InvalidOid;
  saopexpr.negfuncid = InvalidOid;
  saopexpr.useOr = true;
  saopexpr.inputcollid = inputcollid;
  saopexpr.args = list_make2_impl(T_List, list_make_ptr_cell(leftexpr), list_make_ptr_cell(arrayNode));
  saopexpr.location = -1;
  return saopexpr;
}

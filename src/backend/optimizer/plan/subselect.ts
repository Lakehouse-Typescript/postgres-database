// subselect.c
//   Planning routines for subselects.
//
// This module deals with SubLinks and CTEs, but not subquery RTEs (i.e.,
// not sub-SELECT-in-FROM cases).
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/optimizer/plan/subselect.c
import { ExecMaterializesOutput } from '../../executor/execAmi.ts';
import { get_hash_memory_limit } from '../../executor/nodeHash.ts';
import { EstimateSubplanHashTableSpace } from '../../executor/nodeSubplan.ts';
import { bms_add_member, bms_add_members, bms_copy, bms_del_member, bms_del_members, bms_difference, bms_free, bms_is_subset, bms_join, bms_next_member, bms_union } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { lappend, lappend_int, lappend_oid, list_concat, list_copy, list_make1_impl, list_make2_impl } from '../../nodes/list.ts';
import { makeAlias, makeNullConst, makeTargetEntry, makeVarFromTargetEntry, make_andclause, make_ands_explicit, make_ands_implicit, make_opclause, make_orclause } from '../../nodes/makefuncs.ts';
import { exprCollation, exprType, exprTypmod, expression_tree_mutator_impl, expression_tree_walker_impl, query_tree_walker_impl } from '../../nodes/nodeFuncs.ts';
import { cost_subplan, enable_material } from '../path/costsize.ts';
import { create_plan, materialize_finished_plan } from './createplan.ts';
import { choose_plan_name, get_cheapest_fractional_path, subquery_planner } from './planner.ts';
import { find_minmax_agg_replacement_param } from './setrefs.ts';
import { preprocess_relation_rtes, replace_empty_jointree } from '../prep/prepjointree.ts';
import { canonicalize_qual } from '../prep/prepqual.ts';
import { contain_exec_param, contain_subplans, contain_volatile_functions, eval_const_expressions, expr_is_nonnullable, make_SAOP_expr, query_outputs_are_not_nullable } from '../util/clauses.ts';
import { assign_special_exec_param, generate_new_exec_param, replace_outer_agg, replace_outer_grouping, replace_outer_merge_support, replace_outer_placeholdervar, replace_outer_returning, replace_outer_var } from '../util/paramassign.ts';
import { fetch_upper_rel, find_base_rel } from '../util/relnode.ts';
import { contain_var_clause, contain_vars_of_level, flatten_join_alias_vars, pull_varnos, pull_varnos_of_level } from '../util/var.ts';
import { make_parsestate } from '../../parser/parse_node.ts';
import { addRangeTableEntryForSubquery } from '../../parser/parse_relation.ts';
import { CombineRangeTables, IncrementVarSublevelsUp, OffsetVarNodes, contain_aggs_of_level } from '../../rewrite/rewriteManip.ts';
import { format_type_be } from '../../utils/adt/format_type.ts';
import { func_strict, get_commutator, get_promoted_array_type, op_hashjoinable, op_is_safe_index_member } from '../../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../../utils/cache/syscache.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { FormData_pg_operator } from '../../../include/catalog/pg_operator.ts';
import { ARRAY_EQ_OP, MULTIRANGE_EQ_OP, RANGE_EQ_OP, RECORD_EQ_OP } from '../../../include/catalog/pg_operator_d.ts';
import { BOOLOID, RECORDOID, VOIDOID } from '../../../include/catalog/pg_type_d.ts';
import { OPEROID } from '../../../include/catalog/syscache_ids.ts';
import { is_andclause, is_orclause } from '../../../include/nodes/nodeFuncs.inline.ts';
import { AGG_HASHED, CMD_MERGE, CMD_SELECT, JOIN_ANTI, JOIN_SEMI, T_Agg, T_Aggref, T_AlternativeSubPlan, T_Append, T_BitmapAnd, T_BitmapHeapScan, T_BitmapIndexScan, T_BitmapOr, T_Const, T_CteScan, T_CustomScan, T_ForeignScan, T_FunctionScan, T_Gather, T_GatherMerge, T_Group, T_GroupingFunc, T_Hash, T_HashJoin, T_IncrementalSort, T_IndexOnlyScan, T_IndexScan, T_IntList, T_JoinExpr, T_Limit, T_List, T_LockRows, T_Material, T_Memoize, T_MergeAppend, T_MergeJoin, T_MergeSupportFunc, T_ModifyTable, T_NamedTuplestoreScan, T_NestLoop, T_OpExpr, T_Param, T_PlaceHolderVar, T_PlannerInfo, T_ProjectSet, T_Query, T_RangeTblEntry, T_RangeTblRef, T_RecursiveUnion, T_RelabelType, T_Result, T_ReturningExpr, T_RowCompareExpr, T_SampleScan, T_SeqScan, T_SetOp, T_Sort, T_SubLink, T_SubPlan, T_SubqueryScan, T_TableFuncScan, T_TidRangeScan, T_TidScan, T_Unique, T_ValuesScan, T_Var, T_WindowAgg, T_WorkTableScan } from '../../../include/nodes/nodes.ts';
import { CTEMaterializeDefault, CTEMaterializeNever, RTE_CTE, RTE_GROUP, RTE_JOIN, RTE_RESULT, RTE_SUBQUERY, RTE_VALUES, RangeTblEntry } from '../../../include/nodes/parsenodes.ts';
import { PlannerInfo, UPPERREL_FINAL } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_make_int_cell, list_make_ptr_cell, list_nth, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { ALL_SUBLINK, ANY_SUBLINK, ARRAY_SUBLINK, AlternativeSubPlan, CTE_SUBLINK, EXISTS_SUBLINK, EXPR_SUBLINK, JoinExpr, MULTIEXPR_SUBLINK, PARAM_EXEC, PARAM_SUBLINK, ROWCOMPARE_SUBLINK, RangeTblRef, SubPlan } from '../../../include/nodes/primnodes.ts';
import { NOTNULL_SOURCE_HASHTABLE } from '../../../include/optimizer/optimizer.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { $, Arr, Layout, Ptr, Struct, elemAt, intPtr, makeNode, typed } from '../../../runtime/c.ts';
import { DatumGetInt64, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { strcmp } from '../../../runtime/libc.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { Index } from '../../../include/c.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { CmdType, Cost, Node } from '../../../include/nodes/nodes.ts';
import type { CommonTableExpr, Query, RangeTblFunction } from '../../../include/nodes/parsenodes.ts';
import type { Path, PlaceHolderVar, PlannerParamItem, RelOptInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, ForFourState, List } from '../../../include/nodes/pg_list.ts';
import type { Agg, Append, BitmapAnd, BitmapHeapScan, BitmapIndexScan, BitmapOr, CteScan, CustomScan, ForeignScan, FunctionScan, Gather, GatherMerge, Hash, HashJoin, IndexOnlyScan, IndexScan, Join, Limit, LockRows, Memoize, MergeAppend, MergeJoin, ModifyTable, NestLoop, NestLoopParam, Plan, RecursiveUnion, Result, SampleScan, SubqueryScan, TableFuncScan, TidRangeScan, TidScan, ValuesScan, WindowAgg, WorkTableScan } from '../../../include/nodes/plannodes.ts';
import type { Aggref, BoolExpr, Const, Expr, GroupingFunc, MergeSupportFunc, OpExpr, Param, RelabelType, ReturningExpr, RowCompareExpr, ScalarArrayOpExpr, SubLink, SubLinkType, TargetEntry, Var } from '../../../include/nodes/primnodes.ts';
import type { ParseNamespaceItem, ParseState } from '../../../include/parser/parse_node.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

export class convert_testexpr_context extends Struct {
  root: PlannerInfo = null;
  /** Nodes to substitute for Params */
  subst_nodes: List = null;
  $copy(s: any): void { this.root = s.root; this.subst_nodes = s.subst_nodes; }
  $clear(): void { this.root = null; this.subst_nodes = null; }
  static at(p: convert_testexpr_context, i: number): convert_testexpr_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["root", 0, "ptr", 0], ["subst_nodes", 8, "ptr", 0]];
}

export class process_sublinks_context extends Struct {
  root: PlannerInfo = null;
  isTopQual: boolean = false;
  /** don't descend into PlaceHolderVars? */
  skipPHVs: boolean = false;
  $copy(s: any): void { this.root = s.root; this.isTopQual = s.isTopQual; this.skipPHVs = s.skipPHVs; }
  $clear(): void { this.root = null; this.isTopQual = false; this.skipPHVs = false; }
  static at(p: process_sublinks_context, i: number): process_sublinks_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["root", 0, "ptr", 0], ["isTopQual", 8, "bool", 0], ["skipPHVs", 9, "bool", 0]];
}

export class finalize_primnode_context extends Struct {
  root: PlannerInfo = null;
  /** Non-local PARAM_EXEC paramids found */
  paramids: Bitmapset = null;
  $copy(s: any): void { this.root = s.root; this.paramids = s.paramids; }
  $clear(): void { this.root = null; this.paramids = null; }
  static at(p: finalize_primnode_context, i: number): finalize_primnode_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["root", 0, "ptr", 0], ["paramids", 8, "ptr", 0]];
}

export class inline_cte_walker_context extends Struct {
  /** name and relative level of target CTE */
  ctename: Ptr = null;
  levelsup: number = 0;
  /** query to substitute */
  ctequery: Query = null;
  $copy(s: any): void { this.ctename = s.ctename; this.levelsup = s.levelsup; this.ctequery = s.ctequery; }
  $clear(): void { this.ctename = null; this.levelsup = 0; this.ctequery = null; }
  static at(p: inline_cte_walker_context, i: number): inline_cte_walker_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["ctename", 0, "ptr", 0], ["levelsup", 8, "i32", 0], ["ctequery", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'subselect.c';

// Nodes to substitute for Params

// don't descend into PlaceHolderVars?

// Non-local PARAM_EXEC paramids found

// name and relative level of target CTE

// query to substitute

/**
 * Get the datatype/typmod/collation of the first column of the plan's output.
 *
 * This information is stored for ARRAY_SUBLINK execution and for
 * exprType()/exprTypmod()/exprCollation(), which have no way to get at the
 * plan associated with a SubPlan node.  We really only need the info for
 * EXPR_SUBLINK and ARRAY_SUBLINK subplans, but for consistency we save it
 * always.
 */
export function get_first_col_type(plan: Plan, coltype: Arr<Oid>, coltypmod: Arr<number>, colcollation: Arr<Oid>): void {
  // In cases such as EXISTS, tlist might be empty; arbitrarily use VOID
  if (plan.targetlist) {
    const tent: TargetEntry = list_nth_cell(plan.targetlist, 0).ptr_value;
    if (!tent.resjunk) {
      coltype[0] = exprType(tent.expr as any as Node);
      coltypmod[0] = exprTypmod(tent.expr as any as Node);
      colcollation[0] = exprCollation(tent.expr as any as Node);
      return;
    }
  }
  coltype[0] = VOIDOID;
  coltypmod[0] = -1;
  colcollation[0] = InvalidOid;
}

/**
 * Convert a SubLink (as created by the parser) into a SubPlan.
 *
 * We are given the SubLink's contained query, type, ID, and testexpr.  We are
 * also told if this expression appears at top level of a WHERE/HAVING qual.
 *
 * Note: we assume that the testexpr has been AND/OR flattened (actually,
 * it's been through eval_const_expressions), but not converted to
 * implicit-AND form; and any SubLinks in it should already have been
 * converted to SubPlans.  The subquery is as yet untouched, however.
 *
 * The result is whatever we need to substitute in place of the SubLink node
 * in the executable expression.  If we're going to do the subplan as a
 * regular subplan, this will be the constructed SubPlan node.  If we're going
 * to do the subplan as an InitPlan, the SubPlan node instead goes into
 * root->init_plans, and what we return here is an expression tree
 * representing the InitPlan's result: usually just a Param node representing
 * a single scalar result, but possibly a row comparison tree containing
 * multiple Param nodes, or for a MULTIEXPR subquery a simple NULL constant
 * (since the real output Params are elsewhere in the tree, and the MULTIEXPR
 * subquery itself is in a resjunk tlist entry whose value is uninteresting).
 */
export function make_subplan(root: PlannerInfo, orig_subquery: Query, subLinkType: SubLinkType, subLinkId: number, testexpr: Node, isTopQual: boolean): Node {
  let subquery: Query = null;
  let simple_exists: boolean = false;
  let tuple_fraction: number = 0;
  let subroot: PlannerInfo = null;
  let final_rel: RelOptInfo = null;
  let best_path: Path = null;
  let plan: Plan = null;
  let plan_params: List = null;
  let result: Node = null;
  const sublinkstr: Ptr = sublinktype_to_string(subLinkType);
  // Copy the source Query node.  This is a quick and dirty kluge to resolve
  // the fact that the parser can generate trees with multiple links to the
  // same sub-Query node, but the planner wants to scribble on the Query.
  // Try to clean this up when we do querytree redesign...
  subquery = copyObjectImpl(orig_subquery);
  // If it's an EXISTS subplan, we might be able to simplify it.
  if (subLinkType === EXISTS_SUBLINK) {
    simple_exists = simplify_EXISTS_query(root, subquery);
  }
  // For an EXISTS subplan, tell lower-level planner to expect that only the
  // first tuple will be retrieved.  For ALL and ANY subplans, we will be
  // able to stop evaluating if the test condition fails or matches, so very
  // often not all the tuples will be retrieved; for lack of a better idea,
  // specify 50% retrieval.  For EXPR, MULTIEXPR, and ROWCOMPARE subplans,
  // use default behavior (we're only expecting one row out, anyway).
  //
  // NOTE: if you change these numbers, also change cost_subplan() in
  // path/costsize.c.
  //
  // XXX If an ANY subplan is uncorrelated, build_subplan may decide to hash
  // its output.  In that case it would've been better to specify full
  // retrieval.  At present, however, we can only check hashability after
  // we've made the subplan :-(.  (Determining whether it'll fit in hash_mem
  // is the really hard part.)  Therefore, we don't want to be too
  // optimistic about the percentage of tuples retrieved, for fear of
  // selecting a plan that's bad for the materialization case.
  if (subLinkType === EXISTS_SUBLINK) {
    tuple_fraction = 1; // just like a LIMIT 1
  } else if (subLinkType === ALL_SUBLINK || subLinkType === ANY_SUBLINK) {
    tuple_fraction = 0.5; // 50%
  } else {
    tuple_fraction = 0; // default behavior
  }
  // plan_params should not be in use in current query level
  // Generate Paths for the subquery
  subroot = subquery_planner(root.glob, subquery, choose_plan_name(root.glob, sublinkstr, true), root, null, false, tuple_fraction, null);
  // Isolate the params needed by this specific subplan
  plan_params = root.plan_params;
  root.plan_params = null;
  // Select best Path and turn it into a Plan.  At least for now, there
  // seems no reason to postpone doing that.
  final_rel = fetch_upper_rel(subroot, UPPERREL_FINAL, null);
  best_path = get_cheapest_fractional_path(final_rel, tuple_fraction);
  plan = create_plan(subroot, best_path);
  // And convert to SubPlan or InitPlan format.
  result = build_subplan(root, plan, best_path, subroot, plan_params, subLinkType, subLinkId, testexpr, null, isTopQual);
  // If it's a correlated EXISTS with an unimportant targetlist, we might be
  // able to transform it to the equivalent of an IN and then implement it
  // by hashing.  We don't have enough information yet to tell which way is
  // likely to be better (it depends on the expected number of executions of
  // the EXISTS qual, and we are much too early in planning the outer query
  // to be able to guess that).  So we generate both plans, if possible, and
  // leave it to setrefs.c to decide which to use.
  if (simple_exists && result.type === T_SubPlan) {
    const newtestexpr = [null] as Arr<Node>;
    const paramIds = [null] as Arr<List>;
    // Make a second copy of the original subquery
    subquery = copyObjectImpl(orig_subquery);
    // and re-simplify
    simple_exists = simplify_EXISTS_query(root, subquery);
    // See if it can be converted to an ANY query
    subquery = convert_EXISTS_to_ANY(root, subquery, newtestexpr, paramIds);
    if (subquery) {
      let plan_name: Ptr = null;
      // Generate Paths for the ANY subquery; we'll need all rows. Use a
      // distinct prefix for this user-visible name, since this is an
      // ANY implementation of the original EXISTS subplan.
      plan_name = choose_plan_name(root.glob, $("exists_to_any"), true);
      subroot = subquery_planner(root.glob, subquery, plan_name, root, subroot, false, 0, null);
      // Isolate the params needed by this specific subplan
      plan_params = root.plan_params;
      root.plan_params = null;
      // Select best Path
      final_rel = fetch_upper_rel(subroot, UPPERREL_FINAL, null);
      best_path = final_rel.cheapest_total_path;
      // Now we can check if it'll fit in hash_mem
      if (subpath_is_hashable(best_path, true)) {
        let hashplan: SubPlan = null;
        let asplan: AlternativeSubPlan = null;
        // OK, finish planning the ANY subquery
        plan = create_plan(subroot, best_path);
        // ... and convert to SubPlan format
        hashplan = build_subplan(root, plan, best_path, subroot, plan_params, ANY_SUBLINK, 0, newtestexpr[0], paramIds[0], true) as any as SubPlan;
        // Check we got what we expected
        // Leave it to setrefs.c to decide which plan to use
        asplan = makeNode(AlternativeSubPlan, T_AlternativeSubPlan);
        asplan.subplans = list_make2_impl(T_List, list_make_ptr_cell(result), list_make_ptr_cell(hashplan));
        result = asplan as any as Node;
        root.hasAlternativeSubPlans = true;
      }
    }
  }
  return result;
}

/**
 * Build a SubPlan node given the raw inputs --- subroutine for make_subplan
 *
 * Returns either the SubPlan, or a replacement expression if we decide to
 * make it an InitPlan, as explained in the comments for make_subplan.
 */
export function build_subplan(root: PlannerInfo, plan: Plan, path: Path, subroot: PlannerInfo, plan_params: List, subLinkType: SubLinkType, subLinkId: number, testexpr: Node, testexpr_paramids: List, unknownEqFalse: boolean): Node {
  let result: Node = null;
  let splan: SubPlan = null;
  let lc: ListCell = null;
  // Initialize the SubPlan node.
  //
  // Note: plan_id and cost fields are set further down.
  splan = makeNode(SubPlan, T_SubPlan);
  splan.subLinkType = subLinkType;
  splan.plan_name = subroot.plan_name;
  splan.testexpr = null;
  splan.paramIds = null;
  get_first_col_type(plan, splan.firstColType$, splan.firstColTypmod$, splan.firstColCollation$);
  splan.useHashTable = false;
  splan.unknownEqFalse = unknownEqFalse;
  splan.parallel_safe = plan.parallel_safe;
  splan.setParam = null;
  splan.parParam = null;
  splan.args = null;
  // Make parParam and args lists of param IDs and expressions that current
  // query level will pass to this child plan.
  for (let lc__state = { l: plan_params, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const pitem: PlannerParamItem = lc.ptr_value;
    let arg: Node = pitem.item;
    // The Var, PlaceHolderVar, Aggref, GroupingFunc, or ReturningExpr has
    // already been adjusted to have the correct varlevelsup, phlevelsup,
    // agglevelsup, or retlevelsup.
    //
    // If it's an Aggref, GroupingFunc, or ReturningExpr, its arguments
    // might contain SubLinks, which have not yet been processed (see the
    // comments for SS_replace_correlation_vars).  Do that now.  A
    // PlaceHolderVar needs no such treatment: subquery_planner already
    // preprocessed the PHVs of its owning level, so its expression is
    // fully processed and may already contain SubPlans.  The same goes
    // for any PlaceHolderVars within the arguments, so skip those.
    if (arg.type === T_Aggref || arg.type === T_GroupingFunc || arg.type === T_ReturningExpr) {
      const context = new process_sublinks_context();
      context.root = root;
      context.isTopQual = false;
      context.skipPHVs = true;
      arg = process_sublinks_mutator(arg, context);
    }
    splan.parParam = lappend_int(splan.parParam, pitem.paramId);
    splan.args = lappend(splan.args, arg);
  }
  // Un-correlated or undirect correlated plans of EXISTS, EXPR, ARRAY,
  // ROWCOMPARE, or MULTIEXPR types can be used as initPlans.  For EXISTS,
  // EXPR, or ARRAY, we return a Param referring to the result of evaluating
  // the initPlan.  For ROWCOMPARE, we must modify the testexpr tree to
  // contain PARAM_EXEC Params instead of the PARAM_SUBLINK Params emitted
  // by the parser, and then return that tree.  For MULTIEXPR, we return a
  // null constant: the resjunk targetlist item containing the SubLink does
  // not need to return anything useful, since the referencing Params are
  // elsewhere.
  if (splan.parParam === null && subLinkType === EXISTS_SUBLINK) {
    let prm: Param = null;
    prm = generate_new_exec_param(root, BOOLOID, -1, InvalidOid);
    splan.setParam = list_make1_impl(T_IntList, list_make_int_cell(prm.paramid));
    splan.isInitPlan = true;
    result = prm as any as Node;
  } else if (splan.parParam === null && subLinkType === EXPR_SUBLINK) {
    const te: TargetEntry = list_nth_cell(plan.targetlist, 0).ptr_value;
    let prm: Param = null;
    prm = generate_new_exec_param(root, exprType(te.expr as any as Node), exprTypmod(te.expr as any as Node), exprCollation(te.expr as any as Node));
    splan.setParam = list_make1_impl(T_IntList, list_make_int_cell(prm.paramid));
    splan.isInitPlan = true;
    result = prm as any as Node;
  } else if (splan.parParam === null && subLinkType === ARRAY_SUBLINK) {
    const te: TargetEntry = list_nth_cell(plan.targetlist, 0).ptr_value;
    let arraytype: Oid = 0;
    let prm: Param = null;
    arraytype = get_promoted_array_type(exprType(te.expr as any as Node));
    if (arraytype === 0) {
      throw elog(21, $c, 446, 'build_subplan')("could not find array type for datatype %s", format_type_be(exprType(te.expr as any as Node)));
    }
    prm = generate_new_exec_param(root, arraytype, exprTypmod(te.expr as any as Node), exprCollation(te.expr as any as Node));
    splan.setParam = list_make1_impl(T_IntList, list_make_int_cell(prm.paramid));
    splan.isInitPlan = true;
    result = prm as any as Node;
  } else if (splan.parParam === null && subLinkType === ROWCOMPARE_SUBLINK) {
    // Adjust the Params
    let params: List = null;
    params = generate_subquery_params(root, plan.targetlist, splan.paramIds$);
    result = convert_testexpr(root, testexpr, params);
    splan.setParam = list_copy(splan.paramIds);
    splan.isInitPlan = true;
    // The executable expression is returned to become part of the outer
    // plan's expression tree; it is not kept in the initplan node.
  } else if (subLinkType === MULTIEXPR_SUBLINK) {
    // Whether it's an initplan or not, it needs to set a PARAM_EXEC Param
    // for each output column.
    let params: List = null;
    params = generate_subquery_params(root, plan.targetlist, splan.setParam$);
    // Save the list of replacement Params in the n'th cell of
    // root->multiexpr_params; setrefs.c will use it to replace
    // PARAM_MULTIEXPR Params.
    while (list_length(root.multiexpr_params) < subLinkId) {
      root.multiexpr_params = lappend(root.multiexpr_params, null);
    }
    lc = list_nth_cell(root.multiexpr_params, subLinkId - 1);
    lc.ptr_value = params;
    // It can be an initplan if there are no parParams.
    if (splan.parParam === null) {
      splan.isInitPlan = true;
      result = makeNullConst(RECORDOID, -1, InvalidOid) as any as Node;
    } else {
      splan.isInitPlan = false;
      result = splan as any as Node;
    }
  } else {
    // Adjust the Params in the testexpr, unless caller already took care
    // of it (as indicated by passing a list of Param IDs).
    if (testexpr !== null && testexpr_paramids === null) {
      let params: List = null;
      params = generate_subquery_params(root, plan.targetlist, splan.paramIds$);
      splan.testexpr = convert_testexpr(root, testexpr, params);
    } else {
      splan.testexpr = testexpr;
      splan.paramIds = testexpr_paramids;
    }
    // We can't convert subplans of ALL_SUBLINK or ANY_SUBLINK types to
    // initPlans, even when they are uncorrelated or undirect correlated,
    // because we need to scan the output of the subplan for each outer
    // tuple.  But if it's a not-direct-correlated IN (= ANY) test, we
    // might be able to use a hashtable to avoid comparing all the tuples.
    if (subLinkType === ANY_SUBLINK && splan.parParam === null && subplan_is_hashable(plan, unknownEqFalse) && testexpr_is_hashable(splan.testexpr, splan.paramIds)) {
      splan.useHashTable = true;
    // Otherwise, we have the option to tack a Material node onto the top
    // of the subplan, to reduce the cost of reading it repeatedly.  This
    // is pointless for a direct-correlated subplan, since we'd have to
    // recompute its results each time anyway.  For uncorrelated/undirect
    // correlated subplans, we add Material unless the subplan's top plan
    // node would materialize its output anyway.  Also, if enable_material
    // is false, then the user does not want us to materialize anything
    // unnecessarily, so we don't.
    } else if (splan.parParam === null && enable_material && !ExecMaterializesOutput((plan as any as Node).type)) {
      plan = materialize_finished_plan(plan);
    }
    result = splan as any as Node;
    splan.isInitPlan = false;
  }
  // Add the subplan, its path, and its PlannerInfo to the global lists.
  root.glob.subplans = lappend(root.glob.subplans, plan);
  root.glob.subpaths = lappend(root.glob.subpaths, path);
  root.glob.subroots = lappend(root.glob.subroots, subroot);
  splan.plan_id = list_length(root.glob.subplans);
  if (splan.isInitPlan) {
    root.init_plans = lappend(root.init_plans, splan);
  }
  // A parameterless subplan (not initplan) should be prepared to handle
  // REWIND efficiently.  If it has direct parameters then there's no point
  // since it'll be reset on each scan anyway; and if it's an initplan then
  // there's no point since it won't get re-run without parameter changes
  // anyway.  The input of a hashed subplan doesn't need REWIND either.
  if (splan.parParam === null && !splan.isInitPlan && !splan.useHashTable) {
    root.glob.rewindPlanIDs = bms_add_member(root.glob.rewindPlanIDs, splan.plan_id);
  }
  // Lastly, fill in the cost estimates for use later
  cost_subplan(root, splan, plan);
  return result;
}

/**
 * generate_subquery_params: build a list of Params representing the output
 * columns of a sublink's sub-select, given the sub-select's targetlist.
 *
 * We also return an integer list of the paramids of the Params.
 */
export function generate_subquery_params(root: PlannerInfo, tlist: List, paramIds: Arr<List>): List {
  let result: List = null;
  let ids: List = null;
  let lc: ListCell = null;
  result = ids = null;
  for (let lc__state = { l: tlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tent: TargetEntry = lc.ptr_value;
    let param: Param = null;
    if (tent.resjunk) {
      continue;
    }
    param = generate_new_exec_param(root, exprType(tent.expr as any as Node), exprTypmod(tent.expr as any as Node), exprCollation(tent.expr as any as Node));
    result = lappend(result, param);
    ids = lappend_int(ids, param.paramid);
  }
  paramIds[0] = ids;
  return result;
}

/**
 * generate_subquery_vars: build a list of Vars representing the output
 * columns of a sublink's sub-select, given the sub-select's targetlist.
 * The Vars have the specified varno (RTE index).
 */
export function generate_subquery_vars(root: PlannerInfo, tlist: List, varno: Index): List {
  let result: List = null;
  let lc: ListCell = null;
  result = null;
  for (let lc__state = { l: tlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tent: TargetEntry = lc.ptr_value;
    let var_: Var = null;
    if (tent.resjunk) {
      continue;
    }
    var_ = makeVarFromTargetEntry(varno | 0, tent);
    result = lappend(result, var_);
  }
  return result;
}

/**
 * convert_testexpr: convert the testexpr given by the parser into
 * actually executable form.  This entails replacing PARAM_SUBLINK Params
 * with Params or Vars representing the results of the sub-select.  The
 * nodes to be substituted are passed in as the List result from
 * generate_subquery_params or generate_subquery_vars.
 */
export function convert_testexpr(root: PlannerInfo, testexpr: Node, subst_nodes: List): Node {
  const context = new convert_testexpr_context();
  context.root = root;
  context.subst_nodes = subst_nodes;
  return convert_testexpr_mutator(testexpr, context);
}

export function convert_testexpr_mutator(node: Node, context: convert_testexpr_context): Node {
  if (node === null) {
    return null;
  }
  if (node.type === T_Param) {
    const param: Param = node as any as Param;
    if (param.paramkind === PARAM_SUBLINK) {
      if (param.paramid <= 0 || param.paramid > list_length(context.subst_nodes)) {
        throw elog(21, $c, 688, 'convert_testexpr_mutator')("unexpected PARAM_SUBLINK ID: %d", param.paramid);
      }
      // We copy the list item to avoid having doubly-linked
      // substructure in the modified parse tree.  This is probably
      // unnecessary when it's a Param, but be safe.
      return copyObjectImpl(list_nth(context.subst_nodes, param.paramid - 1));
    }
  }
  if (node.type === T_SubLink) {
    // If we come across a nested SubLink, it is neither necessary nor
    // correct to recurse into it: any PARAM_SUBLINKs we might find inside
    // belong to the inner SubLink not the outer. So just return it as-is.
    //
    // This reasoning depends on the assumption that nothing will pull
    // subexpressions into or out of the testexpr field of a SubLink, at
    // least not without replacing PARAM_SUBLINKs first.  If we did want
    // to do that we'd need to rethink the parser-output representation
    // altogether, since currently PARAM_SUBLINKs are only unique per
    // SubLink not globally across the query.  The whole point of
    // replacing them with Vars or PARAM_EXEC nodes is to make them
    // globally unique before they escape from the SubLink's testexpr.
    //
    // Note: this can't happen when called during SS_process_sublinks,
    // because that recursively processes inner SubLinks first.  It can
    // happen when called from convert_ANY_sublink_to_join, though.
    return node;
  }
  return expression_tree_mutator_impl(node, convert_testexpr_mutator as any, context);
}

/**
 * subplan_is_hashable: can we implement an ANY subplan by hashing?
 *
 * This is not responsible for checking whether the combining testexpr
 * is suitable for hashing.  We only look at the subquery itself.
 */
export function subplan_is_hashable(plan: Plan, unknownEqFalse: boolean): boolean {
  let hashtablesize: number = 0;
  // The estimated size of the hashtable holding the subquery result must
  // fit in hash_mem.  (Note: reject on equality, to ensure that an estimate
  // of SIZE_MAX disables hashing regardless of the hash_mem limit.)
  hashtablesize = EstimateSubplanHashTableSpace(plan.plan_rows, plan.plan_width, unknownEqFalse);
  if (hashtablesize >= get_hash_memory_limit()) {
    return false;
  }
  return true;
}

/**
 * subpath_is_hashable: can we implement an ANY subplan by hashing?
 *
 * Identical to subplan_is_hashable, but work from a Path for the subplan.
 */
export function subpath_is_hashable(path: Path, unknownEqFalse: boolean): boolean {
  let hashtablesize: number = 0;
  // The estimated size of the hashtable holding the subquery result must
  // fit in hash_mem.  (Note: reject on equality, to ensure that an estimate
  // of SIZE_MAX disables hashing regardless of the hash_mem limit.)
  hashtablesize = EstimateSubplanHashTableSpace(path.rows, path.pathtarget.width, unknownEqFalse);
  if (hashtablesize >= get_hash_memory_limit()) {
    return false;
  }
  return true;
}

/**
 * testexpr_is_hashable: is an ANY SubLink's test expression hashable?
 *
 * To identify LHS vs RHS of the hash expression, we must be given the
 * list of output Param IDs of the SubLink's subquery.
 */
export function testexpr_is_hashable(testexpr: Node, param_ids: List): boolean {
  // The testexpr must be a single OpExpr, or an AND-clause containing only
  // OpExprs, each of which satisfy test_opexpr_is_hashable().
  if (testexpr !== null && testexpr.type === T_OpExpr) {
    if (test_opexpr_is_hashable(testexpr as any as OpExpr, param_ids)) {
      return true;
    }
  } else if (is_andclause(testexpr)) {
    let l: ListCell = null;
    for (let l__state = { l: (testexpr as any as BoolExpr).args, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const andarg: Node = l.ptr_value;
      if (andarg.type !== T_OpExpr) {
        return false;
      }
      if (!test_opexpr_is_hashable(andarg as any as OpExpr, param_ids)) {
        return false;
      }
    }
    return true;
  }
  return false;
}

export function test_opexpr_is_hashable(testexpr: OpExpr, param_ids: List): boolean {
  // The combining operator must be hashable and strict.  The need for
  // hashability is obvious, since we want to use hashing.  Without
  // strictness, behavior in the presence of nulls is too unpredictable.  We
  // actually must assume even more than plain strictness: it can't yield
  // NULL for non-null inputs, either (see nodeSubplan.c).  However, hash
  // indexes and hash joins assume that too.
  if (!hash_ok_operator(testexpr)) {
    return false;
  }
  // The left and right inputs must belong to the outer and inner queries
  // respectively; hence Params that will be supplied by the subquery must
  // not appear in the LHS, and Vars of the outer query must not appear in
  // the RHS.  (Ordinarily, this must be true because of the way that the
  // parser builds an ANY SubLink's testexpr ... but inlining of functions
  // could have changed the expression's structure, so we have to check.
  // Such cases do not occur often enough to be worth trying to optimize, so
  // we don't worry about trying to commute the clause or anything like
  // that; we just need to be sure not to build an invalid plan.)
  if (list_length(testexpr.args) !== 2) {
    return false;
  }
  if (contain_exec_param(list_nth_cell(testexpr.args, 0).ptr_value, param_ids)) {
    return false;
  }
  if (contain_var_clause(list_nth_cell(testexpr.args, 1).ptr_value)) {
    return false;
  }
  return true;
}

/**
 * Check expression is hashable + strict
 *
 * We could use op_hashjoinable() and op_strict(), but do it like this to
 * avoid a redundant cache lookup.
 */
export function hash_ok_operator(expr: OpExpr): boolean {
  const opid: Oid = expr.opno;
  // quick out if not a binary operator
  if (list_length(expr.args) !== 2) {
    return false;
  }
  if (opid === ARRAY_EQ_OP || opid === RECORD_EQ_OP || opid === RANGE_EQ_OP || opid === MULTIRANGE_EQ_OP) {
    // these are strict, but must check input type to ensure hashable
    const leftarg: Node = list_nth_cell(expr.args, 0).ptr_value;
    return op_hashjoinable(opid, exprType(leftarg));
  } else {
    // else must look up the operator properties
    let tup: HeapTupleData = null;
    let optup: FormData_pg_operator = null;
    tup = SearchSysCache1(OPEROID, ObjectIdGetDatum(opid));
    if (tup === null) {
      throw elog(21, $c, 876, 'hash_ok_operator')("cache lookup failed for operator %u", opid);
    }
    optup = FormData_pg_operator.of(GETSTRUCT(tup));
    if (!optup.oprcanhash || !func_strict(optup.oprcode)) {
      ReleaseSysCache(tup);
      return false;
    }
    ReleaseSysCache(tup);
    return true;
  }
}

/**
 * SS_process_ctes: process a query's WITH list
 *
 * Consider each CTE in the WITH list and either ignore it (if it's an
 * unreferenced SELECT), "inline" it to create a regular sub-SELECT-in-FROM,
 * or convert it to an initplan.
 *
 * A side effect is to fill in root->cte_plan_ids with a list that
 * parallels root->parse->cteList and provides the subplan ID for
 * each CTE's initplan, or a dummy ID (-1) if we didn't make an initplan.
 */
export function SS_process_ctes(root: PlannerInfo): void {
  let lc: ListCell = null;
  for (let lc__state = { l: root.parse.cteList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const cte: CommonTableExpr = lc.ptr_value;
    const cmdType: CmdType = (cte.ctequery as any as Query).commandType;
    let subquery: Query = null;
    let subroot: PlannerInfo = null;
    let final_rel: RelOptInfo = null;
    let best_path: Path = null;
    let plan: Plan = null;
    let splan: SubPlan = null;
    let paramid: number = 0;
    // Ignore SELECT CTEs that are not actually referenced anywhere.
    if (cte.cterefcount === 0 && cmdType === CMD_SELECT) {
      // Make a dummy entry in cte_plan_ids
      root.cte_plan_ids = lappend_int(root.cte_plan_ids, -1);
      continue;
    }
    // Consider inlining the CTE (creating RTE_SUBQUERY RTE(s)) instead of
    // implementing it as a separately-planned CTE.
    //
    // We cannot inline if any of these conditions hold:
    //
    // 1. The user said not to (the CTEMaterializeAlways option).
    //
    // 2. The CTE is recursive.
    //
    // 3. The CTE has side-effects; this includes either not being a plain
    // SELECT, or containing volatile functions.  Inlining might change
    // the side-effects, which would be bad.
    //
    // 4. The CTE is multiply-referenced and contains a self-reference to
    // a recursive CTE outside itself.  Inlining would result in multiple
    // recursive self-references, which we don't support.
    //
    // Otherwise, we have an option whether to inline or not.  That should
    // always be a win if there's just a single reference, but if the CTE
    // is multiply-referenced then it's unclear: inlining adds duplicate
    // computations, but the ability to absorb restrictions from the outer
    // query level could outweigh that.  We do not have nearly enough
    // information at this point to tell whether that's true, so we let
    // the user express a preference.  Our default behavior is to inline
    // only singly-referenced CTEs, but a CTE marked CTEMaterializeNever
    // will be inlined even if multiply referenced.
    //
    // Note: we check for volatile functions last, because that's more
    // expensive than the other tests needed.
    if ((cte.ctematerialized === CTEMaterializeNever || cte.ctematerialized === CTEMaterializeDefault && cte.cterefcount === 1) && !cte.cterecursive && cmdType === CMD_SELECT && !contain_dml(cte.ctequery) && (cte.cterefcount <= 1 || !contain_outer_selfref(cte.ctequery)) && !contain_volatile_functions(cte.ctequery)) {
      inline_cte(root, cte);
      // Make a dummy entry in cte_plan_ids
      root.cte_plan_ids = lappend_int(root.cte_plan_ids, -1);
      continue;
    }
    // Copy the source Query node.  Probably not necessary, but let's keep
    // this similar to make_subplan.
    subquery = copyObjectImpl(cte.ctequery);
    // plan_params should not be in use in current query level
    // Generate Paths for the CTE query.  Always plan for full retrieval
    // --- we don't have enough info to predict otherwise.
    subroot = subquery_planner(root.glob, subquery, choose_plan_name(root.glob, cte.ctename, false), root, null, cte.cterecursive, 0, null);
    // Since the current query level doesn't yet contain any RTEs, it
    // should not be possible for the CTE to have requested parameters of
    // this level.
    if (root.plan_params) {
      throw elog(21, $c, 999, 'SS_process_ctes')("unexpected outer reference in CTE query");
    }
    // Select best Path and turn it into a Plan.  At least for now, there
    // seems no reason to postpone doing that.
    final_rel = fetch_upper_rel(subroot, UPPERREL_FINAL, null);
    best_path = final_rel.cheapest_total_path;
    plan = create_plan(subroot, best_path);
    // Make a SubPlan node for it.  This is just enough unlike
    // build_subplan that we can't share code.
    //
    // Note: plan_id and cost fields are set further down.
    splan = makeNode(SubPlan, T_SubPlan);
    splan.subLinkType = CTE_SUBLINK;
    splan.plan_name = subroot.plan_name;
    splan.testexpr = null;
    splan.paramIds = null;
    get_first_col_type(plan, splan.firstColType$, splan.firstColTypmod$, splan.firstColCollation$);
    splan.useHashTable = false;
    splan.unknownEqFalse = false;
    // CTE scans are not considered for parallelism (cf
    // set_rel_consider_parallel).
    splan.parallel_safe = false;
    splan.setParam = null;
    splan.parParam = null;
    splan.args = null;
    // The node can't have any inputs (since it's an initplan), so the
    // parParam and args lists remain empty.  (It could contain references
    // to earlier CTEs' output param IDs, but CTE outputs are not
    // propagated via the args list.)
    // Assign a param ID to represent the CTE's output.  No ordinary
    // "evaluation" of this param slot ever happens, but we use the param
    // ID for setParam/chgParam signaling just as if the CTE plan were
    // returning a simple scalar output.  (Also, the executor abuses the
    // ParamExecData slot for this param ID for communication among
    // multiple CteScan nodes that might be scanning this CTE.)
    paramid = assign_special_exec_param(root);
    splan.setParam = list_make1_impl(T_IntList, list_make_int_cell(paramid));
    // Add the subplan, its path, and its PlannerInfo to the global lists.
    root.glob.subplans = lappend(root.glob.subplans, plan);
    root.glob.subpaths = lappend(root.glob.subpaths, best_path);
    root.glob.subroots = lappend(root.glob.subroots, subroot);
    splan.plan_id = list_length(root.glob.subplans);
    root.init_plans = lappend(root.init_plans, splan);
    root.cte_plan_ids = lappend_int(root.cte_plan_ids, splan.plan_id);
    // Lastly, fill in the cost estimates for use later
    cost_subplan(root, splan, plan);
  }
}

/**
 * contain_dml: is any subquery not a plain SELECT?
 *
 * We reject SELECT FOR UPDATE/SHARE as well as INSERT etc.
 */
export function contain_dml(node: Node): boolean {
  return contain_dml_walker(node, null);
}

export function contain_dml_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Query) {
    const query: Query = node as any as Query;
    if (query.commandType !== CMD_SELECT || query.rowMarks !== null) {
      return true;
    }
    return query_tree_walker_impl(query, contain_dml_walker, context, 0);
  }
  return expression_tree_walker_impl(node, contain_dml_walker, context);
}

/** contain_outer_selfref: is there an external recursive self-reference? */
export function contain_outer_selfref(node: Node): boolean {
  const depth = [0];
  // We should be starting with a Query, so that depth will be 1 while
  // examining its immediate contents.
  return contain_outer_selfref_walker(node, depth);
}

export function contain_outer_selfref_walker(node: Node, depth: Arr<Index>): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_RangeTblEntry) {
    const rte: RangeTblEntry = node as any as RangeTblEntry;
    // Check for a self-reference to a CTE that's above the Query that our
    // search started at.
    if (rte.rtekind === RTE_CTE && rte.self_reference && rte.ctelevelsup >= depth[0]) {
      return true;
    }
    return false; // allow range_table_walker to continue
  }
  if (node.type === T_Query) {
    // Recurse into subquery, tracking nesting depth properly
    const query: Query = node as any as Query;
    let result: boolean = false;
    depth[0] = (depth[0] + 1) >>> 0;
    result = query_tree_walker_impl(query, contain_outer_selfref_walker as any, typed(depth, "u32"), 0x10);
    depth[0] = (depth[0] - 1) >>> 0;
    return result;
  }
  return expression_tree_walker_impl(node, contain_outer_selfref_walker as any, typed(depth, "u32"));
}

/** inline_cte: convert RTE_CTE references to given CTE into RTE_SUBQUERYs */
export function inline_cte(root: PlannerInfo, cte: CommonTableExpr): void {
  const context = new inline_cte_walker_context();
  context.ctename = cte.ctename;
  // Start at levelsup = -1 because we'll immediately increment it
  context.levelsup = -1;
  context.ctequery = cte.ctequery as any as Query;
  inline_cte_walker(root.parse as any as Node, context);
}

export function inline_cte_walker(node: Node, context: inline_cte_walker_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Query) {
    const query: Query = node as any as Query;
    context.levelsup++;
    // Visit the query's RTE nodes after their contents; otherwise
    // query_tree_walker would descend into the newly inlined CTE query,
    // which we don't want.
    query_tree_walker_impl(query, inline_cte_walker as any, context, 0x20);
    context.levelsup--;
    return false;
  } else if (node.type === T_RangeTblEntry) {
    const rte: RangeTblEntry = node as any as RangeTblEntry;
    if (rte.rtekind === RTE_CTE && strcmp(rte.ctename, context.ctename) === 0 && rte.ctelevelsup === context.levelsup >>> 0) {
      // Found a reference to replace.  Generate a copy of the CTE query
      // with appropriate level adjustment for outer references (e.g.,
      // to other CTEs).
      const newquery: Query = copyObjectImpl(context.ctequery);
      if (context.levelsup > 0) {
        IncrementVarSublevelsUp(newquery as any as Node, context.levelsup, 1);
      }
      // Convert the RTE_CTE RTE into a RTE_SUBQUERY.
      //
      // Historically, a FOR UPDATE clause has been treated as extending
      // into views and subqueries, but not into CTEs.  We preserve this
      // distinction by not trying to push rowmarks into the new
      // subquery.
      rte.rtekind = RTE_SUBQUERY;
      rte.subquery = newquery;
      rte.security_barrier = false;
      // Zero out CTE-specific fields
      rte.ctename = null;
      rte.ctelevelsup = 0;
      rte.self_reference = false;
      rte.coltypes = null;
      rte.coltypmods = null;
      rte.colcollations = null;
    }
    return false;
  }
  return expression_tree_walker_impl(node, inline_cte_walker as any, context);
}

/**
 * Attempt to transform 'testexpr' over the VALUES subquery into
 * a ScalarArrayOpExpr.  We currently support the transformation only when
 * it ends up with a constant array.  Otherwise, the evaluation of non-hashed
 * SAOP might be slower than the corresponding Hash Join with VALUES.
 *
 * Return transformed ScalarArrayOpExpr or NULL if transformation isn't
 * allowed.
 */
export function convert_VALUES_to_ANY(root: PlannerInfo, testexpr: Node, values: Query): ScalarArrayOpExpr {
  let rte: RangeTblEntry = null;
  let leftop: Node = null;
  let rightop: Node = null;
  let opno: Oid = 0;
  let lc: ListCell = null;
  let inputcollid: Oid = 0;
  let exprs: List = null;
  // Check we have a binary operator over a single-column subquery with no
  // joins and no LIMIT/OFFSET/ORDER BY clauses.
  if (testexpr.type !== T_OpExpr || list_length((testexpr as any as OpExpr).args) !== 2 || list_length(values.targetList) > 1 || values.limitCount !== null || values.limitOffset !== null || values.sortClause !== null || list_length(values.rtable) !== 1) {
    return null;
  }
  rte = list_nth_cell(values.rtable, 0).ptr_value;
  leftop = list_nth_cell((testexpr as any as OpExpr).args, 0).ptr_value;
  rightop = list_nth_cell((testexpr as any as OpExpr).args, 1).ptr_value;
  opno = (testexpr as any as OpExpr).opno;
  inputcollid = (testexpr as any as OpExpr).inputcollid;
  // Also, check that only RTE corresponds to VALUES; the list of values has
  // at least two items and no volatile functions.
  if (rte.rtekind !== RTE_VALUES || list_length(rte.values_lists) < 2 || contain_volatile_functions(rte.values_lists as any as Node)) {
    return null;
  }
  for (let lc__state = { l: rte.values_lists, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const elem: List = lc.ptr_value;
    let value: Node = list_nth_cell(elem, 0).ptr_value;
    // Prepare an evaluation of the right side of the operator with
    // substitution of the given value.
    value = convert_testexpr(root, rightop, list_make1_impl(T_List, list_make_ptr_cell(value)));
    // Try to evaluate constant expressions.  We could get Const as a
    // result.
    value = eval_const_expressions(root, value);
    // As we only support constant output arrays, all the items must also
    // be constant.
    if (value.type !== T_Const) {
      return null;
    }
    exprs = lappend(exprs, value);
  }
  // Finally, build ScalarArrayOpExpr at the top of the 'exprs' list.
  return make_SAOP_expr(opno, leftop, exprType(rightop), list_nth_cell(rte.colcollations, 0).oid_value, inputcollid, exprs, false);
}

/**
 * convert_ANY_sublink_to_join: try to convert an ANY SubLink to a join
 *
 * The caller has found an ANY SubLink at the top level of one of the query's
 * qual clauses, but has not checked the properties of the SubLink further.
 * Decide whether it is appropriate to process this SubLink in join style.
 * If so, form a JoinExpr and return it.  Return NULL if the SubLink cannot
 * be converted to a join.
 *
 * If under_not is true, the caller actually found NOT (ANY SubLink), so
 * that what we must try to build is an ANTI not SEMI join.
 *
 * available_rels is the set of query rels that can safely be referenced
 * in the sublink expression.  (We must restrict this to avoid changing
 * the semantics when a sublink is present in an outer join's ON qual.)
 * The conversion must fail if the converted qual would reference any but
 * these parent-query relids.
 *
 * On success, the returned JoinExpr has larg = NULL and rarg = the jointree
 * item representing the pulled-up subquery.  The caller must set larg to
 * represent the relation(s) on the lefthand side of the new join, and insert
 * the JoinExpr into the upper query's jointree at an appropriate place
 * (typically, where the lefthand relation(s) had been).  Note that the
 * passed-in SubLink must also be removed from its original position in the
 * query quals, since the quals of the returned JoinExpr replace it.
 * (Notionally, we replace the SubLink with a constant TRUE, then elide the
 * redundant constant from the qual.)
 *
 * On success, the caller is also responsible for recursively applying
 * pull_up_sublinks processing to the rarg and quals of the returned JoinExpr.
 * (On failure, there is no need to do anything, since pull_up_sublinks will
 * be applied when we recursively plan the sub-select.)
 *
 * Side effects of a successful conversion include adding the SubLink's
 * subselect to the query's rangetable, so that it can be referenced in
 * the JoinExpr's rarg.
 */
export function convert_ANY_sublink_to_join(root: PlannerInfo, sublink: SubLink, under_not: boolean, available_rels: Bitmapset): JoinExpr {
  let result: JoinExpr = null;
  const parse: Query = root.parse;
  const subselect: Query = sublink.subselect as any as Query;
  let upper_varnos: Bitmapset = null;
  let rtindex: number = 0;
  let nsitem: ParseNamespaceItem = null;
  let rte: RangeTblEntry = null;
  let rtr: RangeTblRef = null;
  let subquery_vars: List = null;
  let quals: Node = null;
  let pstate: ParseState = null;
  let sub_ref_outer_relids: Bitmapset = null;
  let use_lateral: boolean = false;
  // Per SQL spec, NOT IN is not ordinarily equivalent to an anti-join, so
  // that by default we have to fail when under_not.  However, if we can
  // prove that neither the outer query's expressions nor the sub-select's
  // output columns can be NULL, and further that the operator itself cannot
  // return NULL for non-null inputs, then the logic is identical and it's
  // safe to convert NOT IN to an anti-join.
  if (under_not && (!sublink_testexpr_is_not_nullable(root, sublink) || !query_outputs_are_not_nullable(subselect))) {
    return null;
  }
  // If the sub-select contains any Vars of the parent query, we treat it as
  // LATERAL.  (Vars from higher levels don't matter here.)
  sub_ref_outer_relids = pull_varnos_of_level(null, subselect as any as Node, 1);
  use_lateral = sub_ref_outer_relids !== null;
  // Can't convert if the sub-select contains parent-level Vars of relations
  // not in available_rels.
  if (!bms_is_subset(sub_ref_outer_relids, available_rels)) {
    return null;
  }
  // The test expression must contain some Vars of the parent query, else
  // it's not gonna be a join.  (Note that it won't have Vars referring to
  // the subquery, rather Params.)
  upper_varnos = pull_varnos(root, sublink.testexpr);
  if (upper_varnos === null) {
    return null;
  }
  // However, it can't refer to anything outside available_rels.
  if (!bms_is_subset(upper_varnos, available_rels)) {
    return null;
  }
  // The combining operators and left-hand expressions mustn't be volatile.
  if (contain_volatile_functions(sublink.testexpr)) {
    return null;
  }
  // Create a dummy ParseState for addRangeTableEntryForSubquery
  pstate = make_parsestate(null);
  // Okay, pull up the sub-select into upper range table.
  //
  // We rely here on the assumption that the outer query has no references
  // to the inner (necessarily true, other than the Vars that we build
  // below). Therefore this is a lot easier than what pull_up_subqueries has
  // to go through.
  nsitem = addRangeTableEntryForSubquery(pstate, subselect, null, use_lateral, false);
  rte = nsitem.p_rte;
  parse.rtable = lappend(parse.rtable, rte);
  rtindex = list_length(parse.rtable);
  // Form a RangeTblRef for the pulled-up sub-select.
  rtr = makeNode(RangeTblRef, T_RangeTblRef);
  rtr.rtindex = rtindex;
  // Build a list of Vars representing the subselect outputs.
  subquery_vars = generate_subquery_vars(root, subselect.targetList, rtindex >>> 0);
  // Build the new join's qual expression, replacing Params with these Vars.
  quals = convert_testexpr(root, sublink.testexpr, subquery_vars);
  // And finally, build the JoinExpr node.
  result = makeNode(JoinExpr, T_JoinExpr);
  result.jointype = (under_not ? JOIN_ANTI : JOIN_SEMI) >>> 0;
  result.isNatural = false;
  result.larg = null; // caller must fill this in
  result.rarg = rtr as any as Node;
  result.usingClause = null;
  result.join_using_alias = null;
  result.quals = quals;
  result.alias = null;
  // a semijoin doesn't need an RTE, but see add_antijoin_rte()
  result.rtindex = under_not ? add_antijoin_rte(parse) : 0;
  return result;
}

/**
 * sublink_testexpr_is_not_nullable: verify that testexpr of an ANY_SUBLINK
 * guarantees a non-null result, assuming the sub-select's outputs are also
 * non-null.
 *
 * To ensure the expression never returns NULL, we require both that the outer
 * expressions are provably non-nullable and that the operator itself is safe.
 * We validate operator safety by checking for membership in a standard index
 * operator family (B-tree or Hash); this acts as a proxy for standard boolean
 * behavior, ensuring the operator does not produce NULL results from non-null
 * inputs.
 *
 * We handle the three standard parser representations for ANY sublinks: a
 * single OpExpr for single-column comparisons, a BoolExpr containing a list of
 * OpExprs for multi-column equality or inequality checks (where equality
 * becomes an AND and inequality becomes an OR), and a RowCompareExpr for
 * multi-column ordering checks.  In all cases, we validate the operators and
 * the outer expressions.
 *
 * We also require each inner operand to be a bare (or relabeled) sublink
 * Param, since a cast function on it could return NULL for a non-null input.
 *
 * It is acceptable for this check not to be exhaustive.  We can err on the
 * side of conservatism: if we're not sure, it's okay to return FALSE.
 */
export function sublink_testexpr_is_not_nullable(root: PlannerInfo, sublink: SubLink): boolean {
  const testexpr: Node = sublink.testexpr;
  let outer_exprs: List = null;
  let inner_exprs: List = null;
  // Punt if sublink is not in the expected format
  if (sublink.subLinkType !== ANY_SUBLINK || testexpr === null) {
    return false;
  }
  if (testexpr.type === T_OpExpr) {
    // single-column comparison
    const opexpr: OpExpr = testexpr as any as OpExpr;
    // standard ANY structure should be op(outer_var, param)
    if (list_length(opexpr.args) !== 2) {
      return false;
    }
    // We rely on membership in a B-tree or Hash operator family as a
    // guarantee that the operator acts as a proper boolean comparison and
    // does not yield NULL for valid non-null inputs.
    if (!op_is_safe_index_member(opexpr.opno)) {
      return false;
    }
    outer_exprs = lappend(outer_exprs, list_nth_cell(opexpr.args, 0).ptr_value);
    inner_exprs = lappend(inner_exprs, list_nth_cell(opexpr.args, 1).ptr_value);
  } else if (is_andclause(testexpr) || is_orclause(testexpr)) {
    // multi-column equality or inequality checks
    const bexpr: BoolExpr = testexpr as any as BoolExpr;
    {
      let opexpr: OpExpr = null;
      let opexpr__outerloop: OpExpr = intPtr(1);
      for (; opexpr__outerloop; opexpr__outerloop = null) {
        for (let opexpr__state = { l: bexpr.args, i: 0 } as ForEachState; opexpr__state.l !== null && opexpr__state.i < opexpr__state.l.length && (opexpr = ListCell.at(opexpr__state.l.elements, opexpr__state.i).ptr_value, true); opexpr__state.i++) {
          if ((opexpr as any as Node).type !== T_OpExpr) {
            return false;
          }
          // standard ANY structure should be op(outer_var, param)
          if (list_length(opexpr.args) !== 2) {
            return false;
          }
          // verify operator safety; see comment above
          if (!op_is_safe_index_member(opexpr.opno)) {
            return false;
          }
          outer_exprs = lappend(outer_exprs, list_nth_cell(opexpr.args, 0).ptr_value);
          inner_exprs = lappend(inner_exprs, list_nth_cell(opexpr.args, 1).ptr_value);
        }
      }
    }
  } else if (testexpr.type === T_RowCompareExpr) {
    // multi-column ordering checks
    const rcexpr: RowCompareExpr = testexpr as any as RowCompareExpr;
    {
      let opno: Oid = 0;
      let opno__outerloop: Oid = 1;
      for (; opno__outerloop; opno__outerloop = 0) {
        for (let opno__state = { l: rcexpr.opnos, i: 0 } as ForEachState; opno__state.l !== null && opno__state.i < opno__state.l.length && (opno = ListCell.at(opno__state.l.elements, opno__state.i).oid_value, true); opno__state.i++) {
          // verify operator safety; see comment above
          if (!op_is_safe_index_member(opno)) {
            return false;
          }
        }
      }
    }
    outer_exprs = list_concat(outer_exprs, rcexpr.largs);
    inner_exprs = list_concat(inner_exprs, rcexpr.rargs);
  } else {
    // Punt if other node types
    return false;
  }
  // Check that every inner operand is a possibly-relabeled sublink Param
  {
    let expr: Expr = null;
    let expr__outerloop: Expr = intPtr(1);
    for (; expr__outerloop; expr__outerloop = null) {
      for (let expr__state = { l: inner_exprs, i: 0 } as ForEachState; expr__state.l !== null && expr__state.i < expr__state.l.length && (expr = ListCell.at(expr__state.l.elements, expr__state.i).ptr_value, true); expr__state.i++) {
        while ((expr as any as Node).type === T_RelabelType) {
          expr = (expr as any as RelabelType).arg;
        }
        if ((expr as any as Node).type !== T_Param || (expr as any as Param).paramkind !== PARAM_SUBLINK) {
          return false;
        }
      }
    }
  }
  // Since the query hasn't yet been through expression preprocessing, we
  // must apply flatten_join_alias_vars to the outer expressions to avoid
  // being fooled by join aliases.
  //
  // We do not need to apply flatten_group_exprs though, since grouping Vars
  // cannot appear in jointree quals.
  outer_exprs = flatten_join_alias_vars(root, root.parse, outer_exprs as any as Node) as any as List;
  // Check that every outer expression is non-nullable
  {
    let expr: Expr = null;
    let expr__outerloop: Expr = intPtr(1);
    for (; expr__outerloop; expr__outerloop = null) {
      for (let expr__state = { l: outer_exprs, i: 0 } as ForEachState; expr__state.l !== null && expr__state.i < expr__state.l.length && (expr = ListCell.at(expr__state.l.elements, expr__state.i).ptr_value, true); expr__state.i++) {
        // We have already collected relation-level not-null constraints for
        // the outer query, so we can consult the global hash table for
        // nullability information.
        if (!expr_is_nonnullable(root, expr, NOTNULL_SOURCE_HASHTABLE)) {
          return false;
        }
        // Note: It is possible to further prove non-nullability by examining
        // the qual clauses available at or below the jointree node where this
        // NOT IN clause is evaluated, but for the moment it doesn't seem
        // worth the extra complication.
      }
    }
  }
  return true;
}

/**
 * convert_EXISTS_sublink_to_join: try to convert an EXISTS SubLink to a join
 *
 * The API of this function is identical to convert_ANY_sublink_to_join's.
 */
export function convert_EXISTS_sublink_to_join(root: PlannerInfo, sublink: SubLink, under_not: boolean, available_rels: Bitmapset): JoinExpr {
  let result: JoinExpr = null;
  const parse: Query = root.parse;
  let subselect: Query = sublink.subselect as any as Query;
  let whereClause: Node = null;
  let rtoffset: number = 0;
  let varno: number = 0;
  let clause_varnos: Bitmapset = null;
  let upper_varnos: Bitmapset = null;
  // Can't flatten if it contains WITH.  (We could arrange to pull up the
  // WITH into the parent query's cteList, but that risks changing the
  // semantics, since a WITH ought to be executed once per associated query
  // call.)  Note that convert_ANY_sublink_to_join doesn't have to reject
  // this case, since it just produces a subquery RTE that doesn't have to
  // get flattened into the parent query.
  if (subselect.cteList) {
    return null;
  }
  // Copy the subquery so we can modify it safely (see comments in
  // make_subplan).
  subselect = copyObjectImpl(subselect);
  // See if the subquery can be simplified based on the knowledge that it's
  // being used in EXISTS().  If we aren't able to get rid of its
  // targetlist, we have to fail, because the pullup operation leaves us
  // with noplace to evaluate the targetlist.
  if (!simplify_EXISTS_query(root, subselect)) {
    return null;
  }
  // Separate out the WHERE clause.  (We could theoretically also remove
  // top-level plain JOIN/ON clauses, but it's probably not worth the
  // trouble.)
  whereClause = subselect.jointree.quals;
  subselect.jointree.quals = null;
  // The rest of the sub-select must not refer to any Vars of the parent
  // query.  (Vars of higher levels should be okay, though.)
  if (contain_vars_of_level(subselect as any as Node, 1)) {
    return null;
  }
  // On the other hand, the WHERE clause must contain some Vars of the
  // parent query, else it's not gonna be a join.
  if (!contain_vars_of_level(whereClause, 1)) {
    return null;
  }
  // We don't risk optimizing if the WHERE clause is volatile, either.
  if (contain_volatile_functions(whereClause)) {
    return null;
  }
  const subroot = new PlannerInfo();
  // Scan the rangetable for relation RTEs and retrieve the necessary
  // catalog information for each relation.  Using this information, clear
  // the inh flag for any relation that has no children, collect not-null
  // attribute numbers for any relation that has column not-null
  // constraints, and expand virtual generated columns for any relation that
  // contains them.
  //
  // Note: we construct up an entirely dummy PlannerInfo for use here.  This
  // is fine because only the "glob" and "parse" links will be used in this
  // case.
  //
  // Note: we temporarily assign back the WHERE clause so that any virtual
  // generated column references within it can be expanded.  It should be
  // separated out again afterward.
  subroot.type = T_PlannerInfo;
  subroot.glob = root.glob;
  subroot.parse = subselect;
  subselect.jointree.quals = whereClause;
  subselect = preprocess_relation_rtes(subroot);
  // Now separate out the WHERE clause again.
  whereClause = subselect.jointree.quals;
  subselect.jointree.quals = null;
  // The subquery must have a nonempty jointree, but we can make it so.
  replace_empty_jointree(subselect);
  // Prepare to pull up the sub-select into top range table.
  //
  // We rely here on the assumption that the outer query has no references
  // to the inner (necessarily true). Therefore this is a lot easier than
  // what pull_up_subqueries has to go through.
  //
  // In fact, it's even easier than what convert_ANY_sublink_to_join has to
  // do.  The machinations of simplify_EXISTS_query ensured that there is
  // nothing interesting in the subquery except an rtable and jointree, and
  // even the jointree FromExpr no longer has quals.  So we can just append
  // the rtable to our own and use the FromExpr in our jointree. But first,
  // adjust all level-zero varnos in the subquery to account for the rtable
  // merger.
  rtoffset = list_length(parse.rtable);
  OffsetVarNodes(subselect as any as Node, rtoffset, 0);
  OffsetVarNodes(whereClause, rtoffset, 0);
  // Upper-level vars in subquery will now be one level closer to their
  // parent than before; in particular, anything that had been level 1
  // becomes level zero.
  IncrementVarSublevelsUp(subselect as any as Node, -1, 1);
  IncrementVarSublevelsUp(whereClause, -1, 1);
  // Now that the WHERE clause is adjusted to match the parent query
  // environment, we can easily identify all the level-zero rels it uses.
  // The ones <= rtoffset belong to the upper query; the ones > rtoffset do
  // not.
  clause_varnos = pull_varnos(root, whereClause);
  upper_varnos = null;
  varno = -1;
  while ((varno = bms_next_member(clause_varnos, varno)) >= 0) {
    if (varno <= rtoffset) {
      upper_varnos = bms_add_member(upper_varnos, varno);
    }
  }
  bms_free(clause_varnos);
  // Now that we've got the set of upper-level varnos, we can make the last
  // check: only available_rels can be referenced.
  if (!bms_is_subset(upper_varnos, available_rels)) {
    return null;
  }
  // Now we can attach the modified subquery rtable to the parent. This also
  // adds subquery's RTEPermissionInfos into the upper query.
  CombineRangeTables(parse.rtable$, parse.rteperminfos$, subselect.rtable, subselect.rteperminfos);
  // And finally, build the JoinExpr node.
  result = makeNode(JoinExpr, T_JoinExpr);
  result.jointype = (under_not ? JOIN_ANTI : JOIN_SEMI) >>> 0;
  result.isNatural = false;
  result.larg = null; // caller must fill this in
  // flatten out the FromExpr node if it's useless
  if (list_length(subselect.jointree.fromlist) === 1) {
    result.rarg = list_nth_cell(subselect.jointree.fromlist, 0).ptr_value;
  } else {
    result.rarg = subselect.jointree as any as Node;
  }
  result.usingClause = null;
  result.join_using_alias = null;
  result.quals = whereClause;
  result.alias = null;
  // a semijoin doesn't need an RTE, but see add_antijoin_rte()
  result.rtindex = under_not ? add_antijoin_rte(parse) : 0;
  return result;
}

/**
 * add_antijoin_rte: make a join RTE for an antijoin built from a sublink
 *
 * Giving the antijoin a relid, like an antijoin made by reducing a left join
 * has, is what tells the rest of the planner that anything coming from above
 * the join must not be evaluated within its RHS.  Normally nothing above can
 * reference the RHS at all, but a PlaceHolderVar whose phrels cover the whole
 * join can make a qual appear to; the join's relid in phrels then keeps such
 * a qual from being pushed down into the RHS, where it would have the
 * opposite of the intended effect.  (For a semijoin that would be harmless,
 * so those are left without a relid.)
 *
 * Returns the new RTE's index.
 */
export function add_antijoin_rte(parse: Query): number {
  let rte: RangeTblEntry = null;
  // Manufacture a join RTE to use.
  rte = makeNode(RangeTblEntry, T_RangeTblEntry);
  rte.rtekind = RTE_JOIN;
  rte.jointype = JOIN_ANTI;
  rte.joinmergedcols = 0;
  rte.joinaliasvars = null; // nothing can reference the join's output
  rte.joinleftcols = null; // so it has no columns
  rte.joinrightcols = null; // ditto
  rte.join_using_alias = null;
  rte.alias = null;
  rte.eref = makeAlias($("*ANTI*"), null);
  rte.lateral = false;
  rte.inh = false;
  rte.inFromCl = false; // not something the user wrote in FROM
  // Add completed RTE to the query's range table list, so that we know its
  // index.
  parse.rtable = lappend(parse.rtable, rte);
  return list_length(parse.rtable);
}

/**
 * simplify_EXISTS_query: remove any useless stuff in an EXISTS's subquery
 *
 * The only thing that matters about an EXISTS query is whether it returns
 * zero or more than zero rows.  Therefore, we can remove certain SQL features
 * that won't affect that.  The only part that is really likely to matter in
 * typical usage is simplifying the targetlist: it's a common habit to write
 * "SELECT * FROM" even though there is no need to evaluate any columns.
 *
 * Note: by suppressing the targetlist we could cause an observable behavioral
 * change, namely that any errors that might occur in evaluating the tlist
 * won't occur, nor will other side-effects of volatile functions.  This seems
 * unlikely to bother anyone in practice.  Note that any column privileges are
 * still checked even if the reference is removed here.
 *
 * The SQL standard specifies that a SELECT * immediately inside EXISTS
 * expands to not all columns but an arbitrary literal.  That is kind of the
 * same idea, but our optimization goes further in that it throws away the
 * entire targetlist, and not only if it was written as *.
 *
 * Returns true if was able to discard the targetlist, else false.
 */
export function simplify_EXISTS_query(root: PlannerInfo, query: Query): boolean {
  // We don't try to simplify at all if the query uses set operations,
  // aggregates, grouping sets, SRFs, modifying CTEs, HAVING, OFFSET, or FOR
  // UPDATE/SHARE; none of these seem likely in normal usage and their
  // possible effects are complex.  (Note: we could ignore an "OFFSET 0"
  // clause, but that traditionally is used as an optimization fence, so we
  // don't.)
  if (query.commandType !== CMD_SELECT || query.setOperations !== null || query.hasAggs || query.groupingSets !== null || query.hasWindowFuncs || query.hasTargetSRFs || query.hasModifyingCTE || query.havingQual !== null || query.limitOffset !== null || query.rowMarks !== null) {
    return false;
  }
  // LIMIT with a constant positive (or NULL) value doesn't affect the
  // semantics of EXISTS, so let's ignore such clauses.  This is worth doing
  // because people accustomed to certain other DBMSes may be in the habit
  // of writing EXISTS(SELECT ... LIMIT 1) as an optimization.  If there's a
  // LIMIT with anything else as argument, though, we can't simplify.
  if (query.limitCount) {
    // The LIMIT clause has not yet been through eval_const_expressions,
    // so we have to apply that here.  It might seem like this is a waste
    // of cycles, since the only case plausibly worth worrying about is
    // "LIMIT 1" ... but what we'll actually see is "LIMIT int8(1::int4)",
    // so we have to fold constants or we're not going to recognize it.
    const node: Node = eval_const_expressions(root, query.limitCount);
    let limit: Const = null;
    // Might as well update the query if we simplified the clause.
    query.limitCount = node;
    if (node.type !== T_Const) {
      return false;
    }
    limit = node as any as Const;
    if (!limit.constisnull && DatumGetInt64(limit.constvalue) <= 0n) {
      return false;
    }
    // Whether or not the targetlist is safe, we can drop the LIMIT.
    query.limitCount = null;
  }
  // Otherwise, we can throw away the targetlist, as well as any GROUP,
  // WINDOW, DISTINCT, and ORDER BY clauses; none of those clauses will
  // change a nonzero-rows result to zero rows or vice versa.  (Furthermore,
  // since our parsetree representation of these clauses depends on the
  // targetlist, we'd better throw them away if we drop the targetlist.)
  query.targetList = null;
  query.groupClause = null;
  query.windowClause = null;
  query.distinctClause = null;
  query.sortClause = null;
  query.hasDistinctOn = false;
  // Since we have thrown away the GROUP BY clauses, we'd better get rid of
  // the RTE_GROUP RTE and clear the hasGroupRTE flag.  To safely get rid of
  // the RTE_GROUP RTE without shifting the index of any subsequent RTE in
  // the rtable, we convert the RTE to be RTE_RESULT type in-place, and zero
  // out RTE_GROUP-specific fields.
  if (query.hasGroupRTE) {
    {
      let rte: RangeTblEntry = null;
      let rte__outerloop: RangeTblEntry = intPtr(1);
      for (; rte__outerloop; rte__outerloop = null) {
        for (let rte__state = { l: query.rtable, i: 0 } as ForEachState; rte__state.l !== null && rte__state.i < rte__state.l.length && (rte = ListCell.at(rte__state.l.elements, rte__state.i).ptr_value, true); rte__state.i++) {
          if (rte.rtekind === RTE_GROUP) {
            rte.rtekind = RTE_RESULT;
            rte.groupexprs = null;
            // A query should only have one RTE_GROUP, so we can stop.
            break;
          }
        }
      }
    }
    query.hasGroupRTE = false;
  }
  return true;
}

/**
 * convert_EXISTS_to_ANY: try to convert EXISTS to a hashable ANY sublink
 *
 * The subselect is expected to be a fresh copy that we can munge up,
 * and to have been successfully passed through simplify_EXISTS_query.
 *
 * On success, the modified subselect is returned, and we store a suitable
 * upper-level test expression at *testexpr, plus a list of the subselect's
 * output Params at *paramIds.  (The test expression is already Param-ified
 * and hence need not go through convert_testexpr, which is why we have to
 * deal with the Param IDs specially.)
 *
 * On failure, returns NULL.
 */
export function convert_EXISTS_to_ANY(root: PlannerInfo, subselect: Query, testexpr: Arr<Node>, paramIds: Arr<List>): Query {
  let whereClause: Node = null;
  let leftargs: List = null;
  let rightargs: List = null;
  let opids: List = null;
  let opcollations: List = null;
  let newWhere: List = null;
  let tlist: List = null;
  let testlist: List = null;
  let paramids: List = null;
  let lc: ListCell = null;
  let rc: ListCell = null;
  let oc: ListCell = null;
  let cc: ListCell = null;
  let resno: AttrNumber = 0;
  // Query must not require a targetlist, since we have to insert a new one.
  // Caller should have dealt with the case already.
  // Separate out the WHERE clause.  (We could theoretically also remove
  // top-level plain JOIN/ON clauses, but it's probably not worth the
  // trouble.)
  whereClause = subselect.jointree.quals;
  subselect.jointree.quals = null;
  // The rest of the sub-select must not refer to any Vars of the parent
  // query.  (Vars of higher levels should be okay, though.)
  //
  // Note: we need not check for Aggrefs separately because we know the
  // sub-select is as yet unoptimized; any uplevel Aggref must therefore
  // contain an uplevel Var reference.  This is not the case below ...
  if (contain_vars_of_level(subselect as any as Node, 1)) {
    return null;
  }
  // We don't risk optimizing if the WHERE clause is volatile, either.
  if (contain_volatile_functions(whereClause)) {
    return null;
  }
  const subroot = new PlannerInfo();
  // Clean up the WHERE clause by doing const-simplification etc on it.
  // Aside from simplifying the processing we're about to do, this is
  // important for being able to pull chunks of the WHERE clause up into the
  // parent query.  Since we are invoked partway through the parent's
  // preprocess_expression() work, earlier steps of preprocess_expression()
  // wouldn't get applied to the pulled-up stuff unless we do them here. For
  // the parts of the WHERE clause that get put back into the child query,
  // this work is partially duplicative, but it shouldn't hurt.
  //
  // Note: we do not run flatten_join_alias_vars.  This is OK because any
  // parent aliases were flattened already, and we're not going to pull any
  // child Vars (of any description) into the parent.
  //
  // Note: we construct up an entirely dummy PlannerInfo to pass to
  // eval_const_expressions.  This is fine because only the "glob" and
  // "parse" links are used by eval_const_expressions.
  subroot.type = T_PlannerInfo;
  subroot.glob = root.glob;
  subroot.parse = subselect;
  whereClause = eval_const_expressions(subroot, whereClause);
  whereClause = canonicalize_qual(whereClause as any as Expr, false) as any as Node;
  whereClause = make_ands_implicit(whereClause as any as Expr) as any as Node;
  // We now have a flattened implicit-AND list of clauses, which we try to
  // break apart into "outervar = innervar" hash clauses. Anything that
  // can't be broken apart just goes back into the newWhere list.  Note that
  // we aren't trying hard yet to ensure that we have only outer or only
  // inner on each side; we'll check that if we get to the end.
  leftargs = rightargs = opids = opcollations = newWhere = null;
  for (let lc__state = { l: whereClause as any as List, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: OpExpr = lc.ptr_value;
    if ((expr as any as Node).type === T_OpExpr && hash_ok_operator(expr)) {
      const leftarg: Node = list_nth_cell(expr.args, 0).ptr_value;
      const rightarg: Node = list_nth_cell(expr.args, 1).ptr_value;
      if (contain_vars_of_level(leftarg, 1)) {
        leftargs = lappend(leftargs, leftarg);
        rightargs = lappend(rightargs, rightarg);
        opids = lappend_oid(opids, expr.opno);
        opcollations = lappend_oid(opcollations, expr.inputcollid);
        continue;
      }
      if (contain_vars_of_level(rightarg, 1)) {
        // We must commute the clause to put the outer var on the
        // left, because the hashing code in nodeSubplan.c expects
        // that.  This probably shouldn't ever fail, since hashable
        // operators ought to have commutators, but be paranoid.
        expr.opno = get_commutator(expr.opno);
        if (expr.opno !== 0 && hash_ok_operator(expr)) {
          leftargs = lappend(leftargs, rightarg);
          rightargs = lappend(rightargs, leftarg);
          opids = lappend_oid(opids, expr.opno);
          opcollations = lappend_oid(opcollations, expr.inputcollid);
          continue;
        }
        // If no commutator, no chance to optimize the WHERE clause
        return null;
      }
    }
    // Couldn't handle it as a hash clause
    newWhere = lappend(newWhere, expr);
  }
  // If we didn't find anything we could convert, fail.
  if (leftargs === null) {
    return null;
  }
  // There mustn't be any parent Vars or Aggs in the stuff that we intend to
  // put back into the child query.  Note: you might think we don't need to
  // check for Aggs separately, because an uplevel Agg must contain an
  // uplevel Var in its argument.  But it is possible that the uplevel Var
  // got optimized away by eval_const_expressions.  Consider
  //
  // SUM(CASE WHEN false THEN uplevelvar ELSE 0 END)
  if (contain_vars_of_level(newWhere as any as Node, 1) || contain_vars_of_level(rightargs as any as Node, 1)) {
    return null;
  }
  if (root.parse.hasAggs && (contain_aggs_of_level(newWhere as any as Node, 1) || contain_aggs_of_level(rightargs as any as Node, 1))) {
    return null;
  }
  // And there can't be any child Vars in the stuff we intend to pull up.
  // (Note: we'd need to check for child Aggs too, except we know the child
  // has no aggs at all because of simplify_EXISTS_query's check. The same
  // goes for window functions.)
  if (contain_vars_of_level(leftargs as any as Node, 0)) {
    return null;
  }
  // Also reject sublinks in the stuff we intend to pull up.  (It might be
  // possible to support this, but doesn't seem worth the complication.)
  if (contain_subplans(leftargs as any as Node)) {
    return null;
  }
  // Okay, adjust the sublevelsup in the stuff we're pulling up.
  IncrementVarSublevelsUp(leftargs as any as Node, -1, 1);
  // Put back any child-level-only WHERE clauses.
  if (newWhere) {
    subselect.jointree.quals = make_ands_explicit(newWhere) as any as Node;
  }
  // Build a new targetlist for the child that emits the expressions we
  // need.  Concurrently, build a testexpr for the parent using Params to
  // reference the child outputs.  (Since we generate Params directly here,
  // there will be no need to convert the testexpr in build_subplan.)
  tlist = testlist = paramids = null;
  resno = 1;
  for (let lc__state = { l1: leftargs, l2: rightargs, l3: opids, l4: opcollations, i: 0 } as ForFourState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, rc = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, oc = lc__state.l3 !== null && lc__state.i < lc__state.l3.length ? ListCell.at(lc__state.l3.elements, lc__state.i) : null, cc = lc__state.l4 !== null && lc__state.i < lc__state.l4.length ? ListCell.at(lc__state.l4.elements, lc__state.i) : null, lc !== null && rc !== null && oc !== null && cc !== null); lc__state.i++) {
    const leftarg: Node = lc.ptr_value;
    const rightarg: Node = rc.ptr_value;
    const opid: Oid = oc.oid_value;
    const opcollation: Oid = cc.oid_value;
    let param: Param = null;
    param = generate_new_exec_param(root, exprType(rightarg), exprTypmod(rightarg), exprCollation(rightarg));
    tlist = lappend(tlist, makeTargetEntry(rightarg as any as Expr, resno++, null, false));
    testlist = lappend(testlist, make_opclause(opid, BOOLOID, false, leftarg as any as Expr, param, InvalidOid, opcollation));
    paramids = lappend_int(paramids, param.paramid);
  }
  // Put everything where it should go, and we're done
  subselect.targetList = tlist;
  testexpr[0] = make_ands_explicit(testlist) as any as Node;
  paramIds[0] = paramids;
  return subselect;
}

/**
 * Replace correlation vars (uplevel vars) with Params.
 *
 * Uplevel PlaceHolderVars, aggregates, GROUPING() expressions,
 * MergeSupportFuncs, and ReturningExprs are replaced, too.
 *
 * Note: it is critical that this runs immediately after SS_process_sublinks.
 * Since we do not recurse into the arguments of uplevel PHVs and aggregates,
 * they will get copied to the appropriate subplan args list in the parent
 * query with uplevel vars not replaced by Params, but only adjusted in level
 * (see replace_outer_placeholdervar and replace_outer_agg).  That's exactly
 * what we want for the vars of the parent level --- but if a PHV's or
 * aggregate's argument contains any further-up variables, they have to be
 * replaced with Params in their turn. That will happen when the parent level
 * runs SS_replace_correlation_vars.  Therefore it must do so after expanding
 * its sublinks to subplans.  And we don't want any steps in between, else
 * those steps would never get applied to the argument expressions, either in
 * the parent or the child level.
 *
 * Another fairly tricky thing going on here is the handling of SubLinks in
 * the arguments of uplevel PHVs/aggregates.  Those are not touched inside the
 * intermediate query level, either.  Instead, SS_process_sublinks recurses on
 * them after copying the PHV or Aggref expression into the parent plan level
 * (this is actually taken care of in build_subplan).
 */
export function SS_replace_correlation_vars(root: PlannerInfo, expr: Node): Node {
  // No setup needed for tree walk, so away we go
  return replace_correlation_vars_mutator(expr, root);
}

export function replace_correlation_vars_mutator(node: Node, root: PlannerInfo): Node {
  if (node === null) {
    return null;
  }
  if (node.type === T_Var) {
    if ((node as any as Var).varlevelsup > 0) {
      return replace_outer_var(root, node as any as Var) as any as Node;
    }
  }
  if (node.type === T_PlaceHolderVar) {
    if ((node as any as PlaceHolderVar).phlevelsup > 0) {
      return replace_outer_placeholdervar(root, node as any as PlaceHolderVar) as any as Node;
    }
  }
  if (node.type === T_Aggref) {
    if ((node as any as Aggref).agglevelsup > 0) {
      return replace_outer_agg(root, node as any as Aggref) as any as Node;
    }
  }
  if (node.type === T_GroupingFunc) {
    if ((node as any as GroupingFunc).agglevelsup > 0) {
      return replace_outer_grouping(root, node as any as GroupingFunc) as any as Node;
    }
  }
  if (node.type === T_MergeSupportFunc) {
    if (root.parse.commandType !== CMD_MERGE) {
      return replace_outer_merge_support(root, node as any as MergeSupportFunc) as any as Node;
    }
  }
  if (node.type === T_ReturningExpr) {
    if ((node as any as ReturningExpr).retlevelsup > 0) {
      return replace_outer_returning(root, node as any as ReturningExpr) as any as Node;
    }
  }
  return expression_tree_mutator_impl(node, replace_correlation_vars_mutator as any, root);
}

/**
 * Expand SubLinks to SubPlans in the given expression.
 *
 * The isQual argument tells whether or not this expression is a WHERE/HAVING
 * qualifier expression.  If it is, any sublinks appearing at top level need
 * not distinguish FALSE from UNKNOWN return values.
 */
export function SS_process_sublinks(root: PlannerInfo, expr: Node, isQual: boolean): Node {
  const context = new process_sublinks_context();
  context.root = root;
  context.isTopQual = isQual;
  context.skipPHVs = false;
  return process_sublinks_mutator(expr, context);
}

export function process_sublinks_mutator(node: Node, context: process_sublinks_context): Node {
  const locContext = new process_sublinks_context();
  locContext.root = context.root;
  locContext.skipPHVs = context.skipPHVs;
  if (node === null) {
    return null;
  }
  if (node.type === T_SubLink) {
    const sublink: SubLink = node as any as SubLink;
    let testexpr: Node = null;
    // First, recursively process the lefthand-side expressions, if any.
    // They're not top-level anymore.
    locContext.isTopQual = false;
    testexpr = process_sublinks_mutator(sublink.testexpr, locContext);
    // Now build the SubPlan node and make the expr to return.
    return make_subplan(context.root, sublink.subselect as any as Query, sublink.subLinkType, sublink.subLinkId, testexpr, context.isTopQual);
  }
  // Don't recurse into the arguments of an outer PHV, Aggref, GroupingFunc,
  // or ReturningExpr here.  Any SubLinks in the arguments have to be dealt
  // with at the outer query level; for an Aggref, GroupingFunc, or
  // ReturningExpr they'll be handled when build_subplan collects it into
  // the arguments to be passed down to the current subplan, while an outer
  // PHV's expression has already been preprocessed by its owning level.
  // That also holds for a PHV within such an argument (skipPHVs).
  if (node.type === T_PlaceHolderVar) {
    if ((node as any as PlaceHolderVar).phlevelsup > 0 || context.skipPHVs) {
      return node;
    }
  } else if (node.type === T_Aggref) {
    if ((node as any as Aggref).agglevelsup > 0) {
      return node;
    }
  } else if (node.type === T_GroupingFunc) {
    if ((node as any as GroupingFunc).agglevelsup > 0) {
      return node;
    }
  } else if (node.type === T_ReturningExpr) {
    if ((node as any as ReturningExpr).retlevelsup > 0) {
      return node;
    }
  }
  // We should never see a SubPlan expression in the input (since this is
  // the very routine that creates 'em to begin with).  We shouldn't find
  // ourselves invoked directly on a Query, either.
  // Because make_subplan() could return an AND or OR clause, we have to
  // take steps to preserve AND/OR flatness of a qual.  We assume the input
  // has been AND/OR flattened and so we need no recursion here.
  //
  // (Due to the coding here, we will not get called on the List subnodes of
  // an AND; and the input is *not* yet in implicit-AND format.  So no check
  // is needed for a bare List.)
  //
  // Anywhere within the top-level AND/OR clause structure, we can tell
  // make_subplan() that NULL and FALSE are interchangeable.  So isTopQual
  // propagates down in both cases.  (Note that this is unlike the meaning
  // of "top level qual" used in most other places in Postgres.)
  if (is_andclause(node)) {
    let newargs: List = null;
    let l: ListCell = null;
    // Still at qual top-level
    locContext.isTopQual = context.isTopQual;
    for (let l__state = { l: (node as any as BoolExpr).args, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      let newarg: Node = null;
      newarg = process_sublinks_mutator(l.ptr_value, locContext);
      if (is_andclause(newarg)) {
        newargs = list_concat(newargs, (newarg as any as BoolExpr).args);
      } else {
        newargs = lappend(newargs, newarg);
      }
    }
    return make_andclause(newargs) as any as Node;
  }
  if (is_orclause(node)) {
    let newargs: List = null;
    let l: ListCell = null;
    // Still at qual top-level
    locContext.isTopQual = context.isTopQual;
    for (let l__state = { l: (node as any as BoolExpr).args, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      let newarg: Node = null;
      newarg = process_sublinks_mutator(l.ptr_value, locContext);
      if (is_orclause(newarg)) {
        newargs = list_concat(newargs, (newarg as any as BoolExpr).args);
      } else {
        newargs = lappend(newargs, newarg);
      }
    }
    return make_orclause(newargs) as any as Node;
  }
  // If we recurse down through anything other than an AND or OR node, we
  // are definitely not at top qual level anymore.
  locContext.isTopQual = false;
  return expression_tree_mutator_impl(node, process_sublinks_mutator as any, locContext);
}

/**
 * SS_identify_outer_params - identify the Params available from outer levels
 *
 * This must be run after SS_replace_correlation_vars and SS_process_sublinks
 * processing is complete in a given query level as well as all of its
 * descendant levels (which means it's most practical to do it at the end of
 * processing the query level).  We compute the set of paramIds that outer
 * levels will make available to this level+descendants, and record it in
 * root->outer_params for use while computing extParam/allParam sets in final
 * plan cleanup.  (We can't just compute it then, because the upper levels'
 * plan_params lists are transient and will be gone by then.)
 */
export function SS_identify_outer_params(root: PlannerInfo): void {
  let outer_params: Bitmapset = null;
  let proot: PlannerInfo = null;
  let l: ListCell = null;
  // If no parameters have been assigned anywhere in the tree, we certainly
  // don't need to do anything here.
  if (root.glob.paramExecTypes === null) {
    return;
  }
  // Scan all query levels above this one to see which parameters are due to
  // be available from them, either because lower query levels have
  // requested them (via plan_params) or because they will be available from
  // initPlans of those levels.
  outer_params = null;
  for (proot = root.parent_root; proot !== null; proot = proot.parent_root) {
    // Include ordinary Var/PHV/Aggref/GroupingFunc/ReturningExpr params.
    for (let l__state = { l: proot.plan_params, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const pitem: PlannerParamItem = l.ptr_value;
      outer_params = bms_add_member(outer_params, pitem.paramId);
    }
    // Include any outputs of outer-level initPlans
    for (let l__state = { l: proot.init_plans, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const initsubplan: SubPlan = l.ptr_value;
      let l2: ListCell = null;
      for (let l2__state = { l: initsubplan.setParam, i: 0 } as ForEachState; l2__state.l !== null && l2__state.i < l2__state.l.length ? (l2 = ListCell.at(l2__state.l.elements, l2__state.i), 1) : (l2 = null, 0); l2__state.i++) {
        outer_params = bms_add_member(outer_params, l2.int_value);
      }
    }
    // Include worktable ID, if a recursive query is being planned
    if (proot.wt_param_id >= 0) {
      outer_params = bms_add_member(outer_params, proot.wt_param_id);
    }
  }
  root.outer_params = outer_params;
}

/**
 * SS_charge_for_initplans - account for initplans in Path costs & parallelism
 *
 * If any initPlans have been created in the current query level, they will
 * get attached to the Plan tree created from whichever Path we select from
 * the given rel.  Increment all that rel's Paths' costs to account for them,
 * and if any of the initPlans are parallel-unsafe, mark all the rel's Paths
 * parallel-unsafe as well.
 *
 * This is separate from SS_attach_initplans because we might conditionally
 * create more initPlans during create_plan(), depending on which Path we
 * select.  However, Paths that would generate such initPlans are expected
 * to have included their cost and parallel-safety effects already.
 */
export function SS_charge_for_initplans(root: PlannerInfo, final_rel: RelOptInfo): void {
  const initplan_cost = [0];
  const unsafe_initplans = [false];
  let lc: ListCell = null;
  // Nothing to do if no initPlans
  if (root.init_plans === null) {
    return;
  }
  // Compute the cost increment just once, since it will be the same for all
  // Paths.  Also check for parallel-unsafe initPlans.
  SS_compute_initplan_cost(root.init_plans, initplan_cost, unsafe_initplans);
  // Now adjust the costs and parallel_safe flags.
  for (let lc__state = { l: final_rel.pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const path: Path = lc.ptr_value;
    path.startup_cost += initplan_cost[0];
    path.total_cost += initplan_cost[0];
    if (unsafe_initplans[0]) {
      path.parallel_safe = false;
    }
  }
  // Adjust partial paths' costs too, or forget them entirely if we must
  // consider the rel parallel-unsafe.
  if (unsafe_initplans[0]) {
    final_rel.partial_pathlist = null;
    final_rel.consider_parallel = false;
  } else {
    for (let lc__state = { l: final_rel.partial_pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const path: Path = lc.ptr_value;
      path.startup_cost += initplan_cost[0];
      path.total_cost += initplan_cost[0];
    }
  }
  // We needn't do set_cheapest() here, caller will do it
}

/**
 * SS_compute_initplan_cost - count up the cost delta for some initplans
 *
 * The total cost returned in *initplan_cost_p should be added to both the
 * startup and total costs of the plan node the initplans get attached to.
 * We also report whether any of the initplans are not parallel-safe.
 *
 * The primary user of this is SS_charge_for_initplans, but it's also
 * used in adjusting costs when we move initplans to another plan node.
 */
export function SS_compute_initplan_cost(init_plans: List, initplan_cost_p: Arr<Cost>, unsafe_initplans_p: Arr<boolean>): void {
  let initplan_cost: Cost = 0;
  let unsafe_initplans: boolean = false;
  let lc: ListCell = null;
  // We assume each initPlan gets run once during top plan startup.  This is
  // a conservative overestimate, since in fact an initPlan might be
  // executed later than plan startup, or even not at all.
  initplan_cost = 0;
  unsafe_initplans = false;
  for (let lc__state = { l: init_plans, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const initsubplan: SubPlan = lc.ptr_value;
    initplan_cost += initsubplan.startup_cost + initsubplan.per_call_cost;
    if (!initsubplan.parallel_safe) {
      unsafe_initplans = true;
    }
  }
  initplan_cost_p[0] = initplan_cost;
  unsafe_initplans_p[0] = unsafe_initplans;
}

/**
 * SS_attach_initplans - attach initplans to topmost plan node
 *
 * Attach any initplans created in the current query level to the specified
 * plan node, which should normally be the topmost node for the query level.
 * (In principle the initPlans could go in any node at or above where they're
 * referenced; but there seems no reason to put them any lower than the
 * topmost node, so we don't bother to track exactly where they came from.)
 *
 * We do not touch the plan node's cost or parallel_safe flag.  The initplans
 * must have been accounted for in SS_charge_for_initplans, or by any later
 * code that adds initplans via SS_make_initplan_from_plan.
 */
export function SS_attach_initplans(root: PlannerInfo, plan: Plan): void {
  plan.initPlan = root.init_plans;
}

/**
 * SS_finalize_plan - do final parameter processing for a completed Plan.
 *
 * This recursively computes the extParam and allParam sets for every Plan
 * node in the given plan tree.  (Oh, and RangeTblFunction.funcparams too.)
 *
 * We assume that SS_finalize_plan has already been run on any initplans or
 * subplans the plan tree could reference.
 */
export function SS_finalize_plan(root: PlannerInfo, plan: Plan): void {
  // No setup needed, just recurse through plan tree.
  finalize_plan(root, plan, -1, root.outer_params, null);
}

/**
 * Recursive processing of all nodes in the plan tree
 *
 * gather_param is the rescan_param of an ancestral Gather/GatherMerge,
 * or -1 if there is none.
 *
 * valid_params is the set of param IDs supplied by outer plan levels
 * that are valid to reference in this plan node or its children.
 *
 * scan_params is a set of param IDs to force scan plan nodes to reference.
 * This is for EvalPlanQual support, and is always NULL at the top of the
 * recursion.
 *
 * The return value is the computed allParam set for the given Plan node.
 * This is just an internal notational convenience: we can add a child
 * plan's allParams to the set of param IDs of interest to this level
 * in the same statement that recurses to that child.
 *
 * Do not scribble on caller's values of valid_params or scan_params!
 *
 * Note: although we attempt to deal with initPlans anywhere in the tree, the
 * logic is not really right.  The problem is that a plan node might return an
 * output Param of its initPlan as a targetlist item, in which case it's valid
 * for the parent plan level to reference that same Param; the parent's usage
 * will be converted into a Var referencing the child plan node by setrefs.c.
 * But this function would see the parent's reference as out of scope and
 * complain about it.  For now, this does not matter because the planner only
 * attaches initPlans to the topmost plan node in a query level, so the case
 * doesn't arise.  If we ever merge this processing into setrefs.c, maybe it
 * can be handled more cleanly.
 */
export function finalize_plan(root: PlannerInfo, plan: Plan, gather_param: number, valid_params: Bitmapset, scan_params: Bitmapset): Bitmapset {
  let locally_added_param: number = 0;
  let nestloop_params: Bitmapset = null;
  let initExtParam: Bitmapset = null;
  let initSetParam: Bitmapset = null;
  let child_params: Bitmapset = null;
  let l: ListCell = null;
  if (plan === null) {
    return null;
  }
  const context = new finalize_primnode_context();
  context.root = root;
  context.paramids = null; // initialize set to empty
  locally_added_param = -1; // there isn't one
  nestloop_params = null; // there aren't any
  // Examine any initPlans to determine the set of external params they
  // reference and the set of output params they supply.  (We assume
  // SS_finalize_plan was run on them already.)
  initExtParam = initSetParam = null;
  for (let l__state = { l: plan.initPlan, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const initsubplan: SubPlan = l.ptr_value;
    const initplan: Plan = list_nth(root.glob.subplans, initsubplan.plan_id - 1);
    let l2: ListCell = null;
    initExtParam = bms_add_members(initExtParam, initplan.extParam);
    for (let l2__state = { l: initsubplan.setParam, i: 0 } as ForEachState; l2__state.l !== null && l2__state.i < l2__state.l.length ? (l2 = ListCell.at(l2__state.l.elements, l2__state.i), 1) : (l2 = null, 0); l2__state.i++) {
      initSetParam = bms_add_member(initSetParam, l2.int_value);
    }
  }
  // Any setParams are validly referenceable in this node and children
  if (initSetParam) {
    valid_params = bms_union(valid_params, initSetParam);
  }
  // When we call finalize_primnode, context.paramids sets are automatically
  // merged together.  But when recursing to self, we have to do it the hard
  // way.  We want the paramids set to include params in subplans as well as
  // at this level.
  // Find params in targetlist and qual
  finalize_primnode(plan.targetlist as any as Node, context);
  finalize_primnode(plan.qual as any as Node, context);
  // If it's a parallel-aware scan node, mark it as dependent on the parent
  // Gather/GatherMerge's rescan Param.
  if (plan.parallel_aware) {
    if (gather_param < 0) {
      throw elog(21, $c, 2735, 'finalize_plan')("parallel-aware plan node is not below a Gather");
    }
    context.paramids = bms_add_member(context.paramids, gather_param);
  }
  // Check additional node-type-specific fields
  switch ((plan as any as Node).type) {
    case T_Result:
      finalize_primnode((plan as any as Result).resconstantqual, context);
      break;
    case T_SeqScan:
      context.paramids = bms_add_members(context.paramids, scan_params);
      break;
    case T_SampleScan:
      finalize_primnode((plan as any as SampleScan).tablesample as any as Node, context);
      context.paramids = bms_add_members(context.paramids, scan_params);
      break;
    case T_IndexScan:
      finalize_primnode((plan as any as IndexScan).indexqual as any as Node, context);
      finalize_primnode((plan as any as IndexScan).indexorderby as any as Node, context);
      // we need not look at indexqualorig, since it will have the same
      // param references as indexqual.  Likewise, we can ignore
      // indexorderbyorig.
      context.paramids = bms_add_members(context.paramids, scan_params);
      break;
    case T_IndexOnlyScan:
      finalize_primnode((plan as any as IndexOnlyScan).indexqual as any as Node, context);
      finalize_primnode((plan as any as IndexOnlyScan).recheckqual as any as Node, context);
      finalize_primnode((plan as any as IndexOnlyScan).indexorderby as any as Node, context);
      // we need not look at indextlist, since it cannot contain Params.
      context.paramids = bms_add_members(context.paramids, scan_params);
      break;
    case T_BitmapIndexScan:
      finalize_primnode((plan as any as BitmapIndexScan).indexqual as any as Node, context);
      // we need not look at indexqualorig, since it will have the same
      // param references as indexqual.
      break;
    case T_BitmapHeapScan:
      finalize_primnode((plan as any as BitmapHeapScan).bitmapqualorig as any as Node, context);
      context.paramids = bms_add_members(context.paramids, scan_params);
      break;
    case T_TidScan:
      finalize_primnode((plan as any as TidScan).tidquals as any as Node, context);
      context.paramids = bms_add_members(context.paramids, scan_params);
      break;
    case T_TidRangeScan:
      finalize_primnode((plan as any as TidRangeScan).tidrangequals as any as Node, context);
      context.paramids = bms_add_members(context.paramids, scan_params);
      break;
    case T_SubqueryScan:
      {
        const sscan: SubqueryScan = plan as any as SubqueryScan;
        let rel: RelOptInfo = null;
        let subquery_params: Bitmapset = null;
        // We must run finalize_plan on the subquery
        rel = find_base_rel(root, sscan.scanrelid | 0);
        subquery_params = rel.subroot.outer_params;
        if (gather_param >= 0) {
          subquery_params = bms_add_member(bms_copy(subquery_params), gather_param);
        }
        finalize_plan(rel.subroot, sscan.subplan, gather_param, subquery_params, null);
        // Now we can add its extParams to the parent's params
        context.paramids = bms_add_members(context.paramids, sscan.subplan.extParam);
        // We need scan_params too, though
        context.paramids = bms_add_members(context.paramids, scan_params);
      }
      break;
    case T_FunctionScan:
      {
        const fscan: FunctionScan = plan as any as FunctionScan;
        let lc: ListCell = null;
        // Call finalize_primnode independently on each function
        // expression, so that we can record which params are
        // referenced in each, in order to decide which need
        // re-evaluating during rescan.
        for (let lc__state = { l: fscan.functions, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const rtfunc: RangeTblFunction = lc.ptr_value;
          let funccontext = new finalize_primnode_context();
          funccontext.$set(context);
          funccontext.paramids = null;
          finalize_primnode(rtfunc.funcexpr, funccontext);
          // remember results for execution
          rtfunc.funcparams = funccontext.paramids;
          // add the function's params to the overall set
          context.paramids = bms_add_members(context.paramids, funccontext.paramids);
        }
        context.paramids = bms_add_members(context.paramids, scan_params);
      }
      break;
    case T_TableFuncScan:
      finalize_primnode((plan as any as TableFuncScan).tablefunc as any as Node, context);
      context.paramids = bms_add_members(context.paramids, scan_params);
      break;
    case T_ValuesScan:
      finalize_primnode((plan as any as ValuesScan).values_lists as any as Node, context);
      context.paramids = bms_add_members(context.paramids, scan_params);
      break;
    case T_CteScan:
      {
        // You might think we should add the node's cteParam to
        // paramids, but we shouldn't because that param is just a
        // linkage mechanism for multiple CteScan nodes for the same
        // CTE; it is never used for changed-param signaling.  What we
        // have to do instead is to find the referenced CTE plan and
        // incorporate its external paramids, so that the correct
        // things will happen if the CTE references outer-level
        // variables.  See test cases for bug #4902.  (We assume
        // SS_finalize_plan was run on the CTE plan already.)
        const plan_id: number = (plan as any as CteScan).ctePlanId;
        let cteplan: Plan = null;
        // so, do this ...
        if (plan_id < 1 || plan_id > list_length(root.glob.subplans)) {
          throw elog(21, $c, 2902, 'finalize_plan')("could not find plan for CteScan referencing plan ID %d", plan_id);
        }
        cteplan = list_nth(root.glob.subplans, plan_id - 1);
        context.paramids = bms_add_members(context.paramids, cteplan.extParam);
        context.paramids = bms_add_members(context.paramids, scan_params);
      }
      break;
    case T_WorkTableScan:
      context.paramids = bms_add_member(context.paramids, (plan as any as WorkTableScan).wtParam);
      context.paramids = bms_add_members(context.paramids, scan_params);
      break;
    case T_NamedTuplestoreScan:
      context.paramids = bms_add_members(context.paramids, scan_params);
      break;
    case T_ForeignScan:
      {
        const fscan: ForeignScan = plan as any as ForeignScan;
        finalize_primnode(fscan.fdw_exprs as any as Node, context);
        finalize_primnode(fscan.fdw_recheck_quals as any as Node, context);
        // We assume fdw_scan_tlist cannot contain Params
        context.paramids = bms_add_members(context.paramids, scan_params);
      }
      break;
    case T_CustomScan:
      {
        const cscan: CustomScan = plan as any as CustomScan;
        let lc: ListCell = null;
        finalize_primnode(cscan.custom_exprs as any as Node, context);
        // We assume custom_scan_tlist cannot contain Params
        context.paramids = bms_add_members(context.paramids, scan_params);
        // child nodes if any
        for (let lc__state = { l: cscan.custom_plans, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          context.paramids = bms_add_members(context.paramids, finalize_plan(root, lc.ptr_value, gather_param, valid_params, scan_params));
        }
      }
      break;
    case T_ModifyTable:
      {
        const mtplan: ModifyTable = plan as any as ModifyTable;
        // Force descendant scan nodes to reference epqParam
        locally_added_param = mtplan.epqParam;
        valid_params = bms_add_member(bms_copy(valid_params), locally_added_param);
        scan_params = bms_add_member(bms_copy(scan_params), locally_added_param);
        finalize_primnode(mtplan.returningLists as any as Node, context);
        finalize_primnode(mtplan.onConflictSet as any as Node, context);
        finalize_primnode(mtplan.onConflictWhere, context);
        // exclRelTlist contains only Vars, doesn't need examination
      }
      break;
    case T_Append:
      {
        for (let l__state = { l: (plan as any as Append).appendplans, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          context.paramids = bms_add_members(context.paramids, finalize_plan(root, l.ptr_value, gather_param, valid_params, scan_params));
        }
      }
      break;
    case T_MergeAppend:
      {
        for (let l__state = { l: (plan as any as MergeAppend).mergeplans, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          context.paramids = bms_add_members(context.paramids, finalize_plan(root, l.ptr_value, gather_param, valid_params, scan_params));
        }
      }
      break;
    case T_BitmapAnd:
      {
        for (let l__state = { l: (plan as any as BitmapAnd).bitmapplans, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          context.paramids = bms_add_members(context.paramids, finalize_plan(root, l.ptr_value, gather_param, valid_params, scan_params));
        }
      }
      break;
    case T_BitmapOr:
      {
        for (let l__state = { l: (plan as any as BitmapOr).bitmapplans, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          context.paramids = bms_add_members(context.paramids, finalize_plan(root, l.ptr_value, gather_param, valid_params, scan_params));
        }
      }
      break;
    case T_NestLoop:
      {
        finalize_primnode((plan as any as Join).joinqual as any as Node, context);
        // collect set of params that will be passed to right child
        for (let l__state = { l: (plan as any as NestLoop).nestParams, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          const nlp: NestLoopParam = l.ptr_value;
          nestloop_params = bms_add_member(nestloop_params, nlp.paramno);
        }
      }
      break;
    case T_MergeJoin:
      finalize_primnode((plan as any as Join).joinqual as any as Node, context);
      finalize_primnode((plan as any as MergeJoin).mergeclauses as any as Node, context);
      break;
    case T_HashJoin:
      finalize_primnode((plan as any as Join).joinqual as any as Node, context);
      finalize_primnode((plan as any as HashJoin).hashclauses as any as Node, context);
      break;
    case T_Hash:
      finalize_primnode((plan as any as Hash).hashkeys as any as Node, context);
      break;
    case T_Limit:
      finalize_primnode((plan as any as Limit).limitOffset, context);
      finalize_primnode((plan as any as Limit).limitCount, context);
      break;
    case T_RecursiveUnion:
      // child nodes are allowed to reference wtParam
      locally_added_param = (plan as any as RecursiveUnion).wtParam;
      valid_params = bms_add_member(bms_copy(valid_params), locally_added_param);
      // wtParam does *not* get added to scan_params
      break;
    case T_LockRows:
      // Force descendant scan nodes to reference epqParam
      locally_added_param = (plan as any as LockRows).epqParam;
      valid_params = bms_add_member(bms_copy(valid_params), locally_added_param);
      scan_params = bms_add_member(bms_copy(scan_params), locally_added_param);
      break;
    case T_Agg:
      {
        const agg: Agg = plan as any as Agg;
        // AGG_HASHED plans need to know which Params are referenced
        // in aggregate calls.  Do a separate scan to identify them.
        if (agg.aggstrategy === AGG_HASHED) {
          const aggcontext = new finalize_primnode_context();
          aggcontext.root = root;
          aggcontext.paramids = null;
          finalize_agg_primnode(agg.targetlist as any as Node, aggcontext);
          finalize_agg_primnode(agg.qual as any as Node, aggcontext);
          agg.aggParams = aggcontext.paramids;
        }
      }
      break;
    case T_WindowAgg:
      finalize_primnode((plan as any as WindowAgg).startOffset, context);
      finalize_primnode((plan as any as WindowAgg).endOffset, context);
      break;
    case T_Gather:
      // child nodes are allowed to reference rescan_param, if any
      locally_added_param = (plan as any as Gather).rescan_param;
      if (locally_added_param >= 0) {
        valid_params = bms_add_member(bms_copy(valid_params), locally_added_param);
        // We currently don't support nested Gathers.  The issue so
        // far as this function is concerned would be how to identify
        // which child nodes depend on which Gather.
        // Pass down rescan_param to child parallel-aware nodes
        gather_param = locally_added_param;
      }
      // rescan_param does *not* get added to scan_params
      break;
    case T_GatherMerge:
      // child nodes are allowed to reference rescan_param, if any
      locally_added_param = (plan as any as GatherMerge).rescan_param;
      if (locally_added_param >= 0) {
        valid_params = bms_add_member(bms_copy(valid_params), locally_added_param);
        // We currently don't support nested Gathers.  The issue so
        // far as this function is concerned would be how to identify
        // which child nodes depend on which Gather.
        // Pass down rescan_param to child parallel-aware nodes
        gather_param = locally_added_param;
      }
      // rescan_param does *not* get added to scan_params
      break;
    case T_Memoize:
      finalize_primnode((plan as any as Memoize).param_exprs as any as Node, context);
      break;
    case T_ProjectSet:
    case T_Material:
    case T_Sort:
    case T_IncrementalSort:
    case T_Unique:
    case T_SetOp:
    case T_Group:
      // no node-type-specific fields need fixing
      break;
    default:
      throw elog(21, $c, 3195, 'finalize_plan')("unrecognized node type: %d", (plan as any as Node).type | 0);
  }
  // Process left and right child plans, if any
  child_params = finalize_plan(root, plan.lefttree, gather_param, valid_params, scan_params);
  context.paramids = bms_add_members(context.paramids, child_params);
  if (nestloop_params) {
    // right child can reference nestloop_params as well as valid_params
    child_params = finalize_plan(root, plan.righttree, gather_param, bms_union(nestloop_params, valid_params), scan_params);
    // ... and they don't count as parameters used at my level
    child_params = bms_difference(child_params, nestloop_params);
    bms_free(nestloop_params);
  } else {
    // easy case
    child_params = finalize_plan(root, plan.righttree, gather_param, valid_params, scan_params);
  }
  context.paramids = bms_add_members(context.paramids, child_params);
  // Any locally generated parameter doesn't count towards its generating
  // plan node's external dependencies.  (Note: if we changed valid_params
  // and/or scan_params, we leak those bitmapsets; not worth the notational
  // trouble to clean them up.)
  if (locally_added_param >= 0) {
    context.paramids = bms_del_member(context.paramids, locally_added_param);
  }
  // Now we have all the paramids referenced in this node and children
  if (!bms_is_subset(context.paramids, valid_params)) {
    throw elog(21, $c, 3245, 'finalize_plan')("plan should not reference subplan's variable");
  }
  // The plan node's allParam and extParam fields should include all its
  // referenced paramids, plus contributions from any child initPlans.
  // However, any setParams of the initPlans should not be present in the
  // parent node's extParams, only in its allParams.  (It's possible that
  // some initPlans have extParams that are setParams of other initPlans.)
  // allParam must include initplans' extParams and setParams
  plan.allParam = bms_union(context.paramids, initExtParam);
  plan.allParam = bms_add_members(plan.allParam, initSetParam);
  // extParam must include any initplan extParams
  plan.extParam = bms_union(context.paramids, initExtParam);
  // but not any initplan setParams
  plan.extParam = bms_del_members(plan.extParam, initSetParam);
  return plan.allParam;
}

/**
 * finalize_primnode: add IDs of all PARAM_EXEC params that appear (or will
 * appear) in the given expression tree to the result set.
 */
export function finalize_primnode(node: Node, context: finalize_primnode_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Param) {
    if ((node as any as Param).paramkind === PARAM_EXEC) {
      const paramid: number = (node as any as Param).paramid;
      context.paramids = bms_add_member(context.paramids, paramid);
    }
    return false; // no more to do here
  } else if (node.type === T_Aggref) {
    // Check to see if the aggregate will be replaced by a Param
    // referencing a subquery output during setrefs.c.  If so, we must
    // account for that Param here.  (For various reasons, it's not
    // convenient to perform that substitution earlier than setrefs.c, nor
    // to perform this processing after setrefs.c.  Thus we need a wart
    // here.)
    const aggref: Aggref = node as any as Aggref;
    let aggparam: Param = null;
    aggparam = find_minmax_agg_replacement_param(context.root, aggref);
    if (aggparam !== null) {
      context.paramids = bms_add_member(context.paramids, aggparam.paramid);
    }
    // Fall through to examine the agg's arguments
  } else if (node.type === T_SubPlan) {
    const subplan: SubPlan = node as any as SubPlan;
    const plan: Plan = list_nth(context.root.glob.subplans, subplan.plan_id - 1);
    let lc: ListCell = null;
    let subparamids: Bitmapset = null;
    // Recurse into the testexpr, but not into the Plan
    finalize_primnode(subplan.testexpr, context);
    // Remove any param IDs of output parameters of the subplan that were
    // referenced in the testexpr.  These are not interesting for
    // parameter change signaling since we always re-evaluate the subplan.
    // Note that this wouldn't work too well if there might be uses of the
    // same param IDs elsewhere in the plan, but that can't happen because
    // generate_new_exec_param never tries to merge params.
    for (let lc__state = { l: subplan.paramIds, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      context.paramids = bms_del_member(context.paramids, lc.int_value);
    }
    // Also examine args list
    finalize_primnode(subplan.args as any as Node, context);
    // Add params needed by the subplan to paramids, but excluding those
    // we will pass down to it.  (We assume SS_finalize_plan was run on
    // the subplan already.)
    subparamids = bms_copy(plan.extParam);
    for (let lc__state = { l: subplan.parParam, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      subparamids = bms_del_member(subparamids, lc.int_value);
    }
    context.paramids = bms_join(context.paramids, subparamids);
    return false; // no more to do here
  }
  return expression_tree_walker_impl(node, finalize_primnode as any, context);
}

/**
 * finalize_agg_primnode: find all Aggref nodes in the given expression tree,
 * and add IDs of all PARAM_EXEC params appearing within their aggregated
 * arguments to the result set.
 */
export function finalize_agg_primnode(node: Node, context: finalize_primnode_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Aggref) {
    const agg: Aggref = node as any as Aggref;
    // we should not consider the direct arguments, if any
    finalize_primnode(agg.args as any as Node, context);
    finalize_primnode(agg.aggfilter as any as Node, context);
    return false; // there can't be any Aggrefs below here
  }
  return expression_tree_walker_impl(node, finalize_agg_primnode as any, context);
}

/**
 * SS_make_initplan_output_param - make a Param for an initPlan's output
 *
 * The plan is expected to return a scalar value of the given type/collation.
 *
 * Note that in some cases the initplan may not ever appear in the finished
 * plan tree.  If that happens, we'll have wasted a PARAM_EXEC slot, which
 * is no big deal.
 */
export function SS_make_initplan_output_param(root: PlannerInfo, resulttype: Oid, resulttypmod: number, resultcollation: Oid): Param {
  return generate_new_exec_param(root, resulttype, resulttypmod, resultcollation);
}

/**
 * SS_make_initplan_from_plan - given a plan tree, make it an InitPlan
 *
 * We build an EXPR_SUBLINK SubPlan node and put it into the initplan
 * list for the outer query level.  A Param that represents the initplan's
 * output has already been assigned using SS_make_initplan_output_param.
 */
export function SS_make_initplan_from_plan(root: PlannerInfo, subroot: PlannerInfo, plan: Plan, prm: Param): void {
  let node: SubPlan = null;
  // Add the subplan and its PlannerInfo, as well as a dummy path entry, to
  // the global lists.  Ideally we'd save a real path, but right now our
  // sole caller doesn't build a path that exactly matches the plan.  Since
  // we're not currently going to need the path for an initplan, it's not
  // worth requiring construction of such a path.
  root.glob.subplans = lappend(root.glob.subplans, plan);
  root.glob.subpaths = lappend(root.glob.subpaths, null);
  root.glob.subroots = lappend(root.glob.subroots, subroot);
  // Create a SubPlan node and add it to the outer list of InitPlans. Note
  // it has to appear after any other InitPlans it might depend on (see
  // comments in ExecReScan).
  node = makeNode(SubPlan, T_SubPlan);
  node.subLinkType = EXPR_SUBLINK;
  node.plan_id = list_length(root.glob.subplans);
  node.plan_name = subroot.plan_name;
  node.isInitPlan = true;
  get_first_col_type(plan, node.firstColType$, node.firstColTypmod$, node.firstColCollation$);
  node.parallel_safe = plan.parallel_safe;
  node.setParam = list_make1_impl(T_IntList, list_make_int_cell(prm.paramid));
  root.init_plans = lappend(root.init_plans, node);
  // The node can't have any inputs (since it's an initplan), so the
  // parParam and args lists remain empty.
  // Set costs of SubPlan using info from the plan tree
  cost_subplan(subroot, node, plan);
}

/** Get a string equivalent of a given subLinkType. */
export function sublinktype_to_string(subLinkType: SubLinkType): Ptr {
  switch (subLinkType) {
    case EXISTS_SUBLINK:
      return $("exists");
    case ALL_SUBLINK:
      return $("all");
    case ANY_SUBLINK:
      return $("any");
    case ROWCOMPARE_SUBLINK:
      return $("rowcompare");
    case EXPR_SUBLINK:
      return $("expr");
    case MULTIEXPR_SUBLINK:
      return $("multiexpr");
    case ARRAY_SUBLINK:
      return $("array");
    case CTE_SUBLINK:
      return $("cte");
  }
  return $("???");
}

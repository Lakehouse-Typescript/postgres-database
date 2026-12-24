// createplan.c
//   Routines to create the desired plan for processing a query.
//   Planning is complete, we just need to convert the selected
//   Path into a Plan.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/plan/createplan.c
import { errdetail_relkind_not_supported } from '../../catalog/pg_class.ts';
import { GetFdwRoutineByRelId } from '../../foreign/foreign.ts';
import { bms_add_member, bms_del_members, bms_difference, bms_free, bms_intersect, bms_is_member, bms_is_subset, bms_next_member, bms_nonempty_difference, bms_union } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { equal } from '../../nodes/equalfuncs.ts';
import { lappend, lappend_oid, list_concat, list_concat_copy, list_concat_unique, list_copy, list_copy_head, list_difference, list_difference_ptr, list_make1_impl, list_member, list_member_ptr } from '../../nodes/list.ts';
import { makeBoolConst, makeTargetEntry, makeVar, make_ands_explicit, make_orclause } from '../../nodes/makefuncs.ts';
import { exprCollation, exprType, expression_tree_mutator_impl } from '../../nodes/nodeFuncs.ts';
import { clamp_row_est, cost_incremental_sort, cost_material, cost_qual_eval_node, cost_sort, cpu_operator_cost, enable_async_append, enable_incremental_sort, enable_material, enable_partition_pruning, enable_sort } from '../path/costsize.ts';
import { find_computable_ec_member, find_ec_member_matching_expr, is_redundant_derived_clause, is_redundant_with_indexclauses } from '../path/equivclass.ts';
import { pathkeys_count_contained_in } from '../path/pathkeys.ts';
import { trivial_subqueryscan } from './setrefs.ts';
import { SS_attach_initplans, SS_compute_initplan_cost, SS_make_initplan_from_plan } from './subselect.ts';
import { extract_update_targetlist_colnos } from '../prep/preptlist.ts';
import { CommuteOpExpr, contain_mutable_functions, is_parallel_safe, pull_paramids } from '../util/clauses.ts';
import { assign_special_exec_param, identify_current_nestloop_params, process_subquery_nestloop_params, replace_nestloop_param_placeholdervar, replace_nestloop_param_var } from '../util/paramassign.ts';
import { reparameterize_path_by_child } from '../util/pathnode.ts';
import { find_placeholder_info, strip_noop_phvs } from '../util/placeholder.ts';
import { build_physical_tlist, has_row_triggers, has_stored_generated_columns, has_transition_tables, infer_arbiter_indexes } from '../util/plancat.ts';
import { predicate_implied_by } from '../util/predtest.ts';
import { find_base_rel_ignore_join } from '../util/relnode.ts';
import { extract_actual_clauses, extract_actual_join_clauses, get_actual_clauses } from '../util/restrictinfo.ts';
import { apply_pathtarget_labeling_to_tlist, apply_tlist_labeling, extract_grouping_collations, extract_grouping_cols, extract_grouping_ops, get_sortgroupclause_tle, get_sortgroupref_tle, tlist_member, tlist_same_exprs } from '../util/tlist.ts';
import { contain_vars_returning_old_or_new, pull_varattnos } from '../util/var.ts';
import { get_tle_by_resno } from '../../parser/parse_relation.ts';
import { make_partition_pruneinfo } from '../../partitioning/partprune.ts';
import { restrict_nonsystem_relation_kind } from '../../tcop/postgres.ts';
import { get_opfamily_member_for_cmptype, get_rel_name } from '../../utils/cache/lsyscache.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { work_mem } from '../../utils/init/globals.ts';
import { InvalidAttrNumber } from '../../../include/access/attnum.ts';
import { COMPARE_EQ, COMPARE_GT } from '../../../include/access/cmptype.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../../include/access/sysattr.ts';
import { RELKIND_FOREIGN_TABLE } from '../../../include/catalog/pg_class_d.ts';
import { CUSTOMPATH_SUPPORT_PROJECTION } from '../../../include/nodes/extensible.ts';
import { LCS_NONE } from '../../../include/nodes/lockoptions.ts';
import { AGGSPLIT_SIMPLE, AGG_HASHED, AGG_PLAIN, AGG_SORTED, CMD_MERGE, CMD_SELECT, JOIN_ANTI, JOIN_FULL, JOIN_LEFT, JOIN_RIGHT, JOIN_RIGHT_ANTI, LIMIT_OPTION_WITH_TIES, ONCONFLICT_NONE, SETOP_HASHED, T_Agg, T_Append, T_AppendPath, T_BitmapAnd, T_BitmapAndPath, T_BitmapHeapPath, T_BitmapHeapScan, T_BitmapIndexScan, T_BitmapOr, T_BitmapOrPath, T_CteScan, T_CustomPath, T_CustomScan, T_ForeignPath, T_ForeignScan, T_FunctionScan, T_Gather, T_GatherMerge, T_Group, T_GroupResultPath, T_GroupingSetsPath, T_Hash, T_HashJoin, T_IncrementalSort, T_IndexOnlyScan, T_IndexPath, T_IndexScan, T_Limit, T_List, T_LockRows, T_Material, T_Memoize, T_MergeAppend, T_MergeJoin, T_MinMaxAggPath, T_ModifyTable, T_NamedTuplestoreScan, T_NestLoop, T_NullTest, T_OpExpr, T_Param, T_PlaceHolderVar, T_ProjectSet, T_ProjectionPath, T_RecursiveUnion, T_RelabelType, T_RestrictInfo, T_Result, T_RowCompareExpr, T_SampleScan, T_ScalarArrayOpExpr, T_SeqScan, T_SetOp, T_Sort, T_SubqueryScan, T_SubqueryScanPath, T_TableFuncScan, T_TidRangeScan, T_TidScan, T_Unique, T_ValuesScan, T_Var, T_WindowAgg, T_WorkTableScan } from '../../../include/nodes/nodes.ts';
import { RTE_CTE, RTE_FUNCTION, RTE_RELATION, RTE_SUBQUERY, RTE_TABLEFUNC, RTE_VALUES } from '../../../include/nodes/parsenodes.ts';
import { Path, PlaceHolderVar, QualCost, RELOPT_BASEREL, RELOPT_JOINREL, RELOPT_OTHER_JOINREL, RELOPT_OTHER_MEMBER_REL, RELOPT_OTHER_UPPER_REL, RELOPT_UPPER_REL } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { for_each_from_setup, list_head, list_length, list_make_ptr_cell, list_nth, list_nth_cell, list_nth_int, lnext } from '../../../include/nodes/pg_list.inline.ts';
import { Agg, Append, BitmapAnd, BitmapHeapScan, BitmapIndexScan, BitmapOr, CteScan, ForeignScan, FunctionScan, Gather, GatherMerge, Group, Hash, HashJoin, IncrementalSort, IndexOnlyScan, IndexScan, Limit, LockRows, Material, Memoize, MergeAppend, MergeJoin, ModifyTable, NamedTuplestoreScan, NestLoop, ProjectSet, RESULT_TYPE_GATING, RESULT_TYPE_JOIN, RESULT_TYPE_MINMAX, RESULT_TYPE_SCAN, RESULT_TYPE_UPPER, RecursiveUnion, Result, SUBQUERY_SCAN_UNKNOWN, SampleScan, SeqScan, SetOp, Sort, SubqueryScan, TableFuncScan, TidRangeScan, TidScan, Unique, ValuesScan, WindowAgg, WorkTableScan } from '../../../include/nodes/plannodes.ts';
import { INDEX_VAR, OpExpr, PARAM_EXEC } from '../../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { Arr, Layout, Ptr, Struct, allocObjs, compareAs, elemAt, makeNode, newArray, numbers, sizeof, toInt16 } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strcmp } from '../../../runtime/libc.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { ScanDirection } from '../../../include/access/sdir.ts';
import type { Index } from '../../../include/c.ts';
import type { FdwRoutine } from '../../../include/foreign/fdwapi.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { AggSplit, AggStrategy, Cardinality, CmdType, Cost, JoinType, LimitOption, Node, SetOpCmd, SetOpStrategy } from '../../../include/nodes/nodes.ts';
import type { CommonTableExpr, Query, RangeTblEntry, SortGroupClause, TableSampleClause, WindowClause } from '../../../include/nodes/parsenodes.ts';
import type { AggPath, AppendPath, BitmapAndPath, BitmapHeapPath, BitmapOrPath, CustomPath, EquivalenceClass, EquivalenceMember, ForeignPath, GatherMergePath, GatherPath, GroupPath, GroupResultPath, GroupingSetsPath, HashPath, IncrementalSortPath, IndexClause, IndexOptInfo, IndexPath, JoinPath, LimitPath, LockRowsPath, MaterialPath, MemoizePath, MergeAppendPath, MergePath, MinMaxAggInfo, MinMaxAggPath, ModifyTablePath, NestPath, PathKey, PlaceHolderInfo, PlannerInfo, ProjectSetPath, ProjectionPath, RecursiveUnionPath, RelOptInfo, RestrictInfo, RollupData, SetOpPath, SortPath, SubqueryScanPath, TidPath, TidRangePath, UniquePath, WindowAggPath } from '../../../include/nodes/pathnodes.ts';
import type { ForBothState, ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { CustomScan, NestLoopParam, Plan, Scan } from '../../../include/nodes/plannodes.ts';
import type { Expr, NullTest, OnConflictExpr, Param, RelabelType, RowCompareExpr, ScalarArrayOpExpr, SubPlan, TableFunc, TargetEntry, Var } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

export const CP_EXACT_TLIST = 1;
export const CP_IGNORE_TLIST = 8;
export const CP_LABEL_TLIST = 4;
export const CP_SMALL_TLIST = 2;

export class QualItem extends Struct {
  clause: Node = null;
  cost: Cost = 0;
  security_level: Index = 0;
  $copy(s: any): void { this.clause = s.clause; this.cost = s.cost; this.security_level = s.security_level; }
  $clear(): void { this.clause = null; this.cost = 0; this.security_level = 0; }
  static at(p: QualItem, i: number): QualItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["clause", 0, "ptr", 0], ["cost", 8, "f64", 0], ["security_level", 16, "u32", 0]];
}

/** For error reports. */
const $c = 'createplan.c';

// Flag bits that can appear in the flags argument of create_plan_recurse().
// These can be OR-ed together.
//
// CP_EXACT_TLIST specifies that the generated plan node must return exactly
// the tlist specified by the path's pathtarget (this overrides both
// CP_SMALL_TLIST and CP_LABEL_TLIST, if those are set).  Otherwise, the
// plan node is allowed to return just the Vars and PlaceHolderVars needed
// to evaluate the pathtarget.
//
// CP_SMALL_TLIST specifies that a narrower tlist is preferred.  This is
// passed down by parent nodes such as Sort and Hash, which will have to
// store the returned tuples.
//
// CP_LABEL_TLIST specifies that the plan node must return columns matching
// any sortgrouprefs specified in its pathtarget, with appropriate
// ressortgroupref labels.  This is passed down by parent nodes such as Sort
// and Group, which need these values to be available in their inputs.
//
// CP_IGNORE_TLIST specifies that the caller plans to replace the targetlist,
// and therefore it doesn't matter a bit what target list gets generated.

// Plan must return specified tlist

// Prefer narrower tlists

// tlist must contain sortgrouprefs

// caller will replace tlist

/**
 * create_plan
 *   Creates the access plan for a query by recursively processing the
 *   desired tree of pathnodes, starting at the node 'best_path'.  For
 *   every pathnode found, we create a corresponding plan node containing
 *   appropriate id, target list, and qualification information.
 *
 *   The tlists and quals in the plan tree are still in planner format,
 *   ie, Vars still correspond to the parser's numbering.  This will be
 *   fixed later by setrefs.c.
 *
 *   best_path is the best access path
 *
 *   Returns a Plan tree.
 */
export function create_plan(root: PlannerInfo, best_path: Path): Plan {
  let plan: Plan = null;
  // plan_params should not be in use in current query level
  // Initialize this module's workspace in PlannerInfo
  root.curOuterRels = null;
  root.curOuterParams = null;
  // Recursively process the path tree, demanding the correct tlist result
  plan = create_plan_recurse(root, best_path, CP_EXACT_TLIST);
  // Make sure the topmost plan node's targetlist exposes the original
  // column names and other decorative info.  Targetlists generated within
  // the planner don't bother with that stuff, but we must have it on the
  // top-level tlist seen at execution time.  However, ModifyTable plan
  // nodes don't have a tlist matching the querytree targetlist.
  if ((plan as any as Node).type !== T_ModifyTable) {
    apply_tlist_labeling(plan.targetlist, root.processed_tlist);
  }
  // Attach any initPlans created in this query level to the topmost plan
  // node.  (In principle the initplans could go in any plan node at or
  // above where they're referenced, but there seems no reason to put them
  // any lower than the topmost node for the query level.  Also, see
  // comments for SS_finalize_plan before you try to change this.)
  SS_attach_initplans(root, plan);
  // Check we successfully assigned all NestLoopParams to plan nodes
  if (root.curOuterParams !== null) {
    throw elog(21, $c, 378, 'create_plan')("failed to assign all NestLoopParams to plan nodes");
  }
  // Reset plan_params to ensure param IDs used for nestloop params are not
  // re-used later
  root.plan_params = null;
  return plan;
}

/**
 * create_plan_recurse
 *   Recursive guts of create_plan().
 */
export function create_plan_recurse(root: PlannerInfo, best_path: Path, flags: number): Plan {
  let plan: Plan = null;
  // Guard against stack overflow due to overly complex plans
  check_stack_depth();
  switch (best_path.pathtype) {
    case T_SeqScan:
    case T_SampleScan:
    case T_IndexScan:
    case T_IndexOnlyScan:
    case T_BitmapHeapScan:
    case T_TidScan:
    case T_TidRangeScan:
    case T_SubqueryScan:
    case T_FunctionScan:
    case T_TableFuncScan:
    case T_ValuesScan:
    case T_CteScan:
    case T_WorkTableScan:
    case T_NamedTuplestoreScan:
    case T_ForeignScan:
    case T_CustomScan:
      plan = create_scan_plan(root, best_path, flags);
      break;
    case T_HashJoin:
    case T_MergeJoin:
    case T_NestLoop:
      plan = create_join_plan(root, best_path as any as JoinPath);
      break;
    case T_Append:
      plan = create_append_plan(root, best_path as any as AppendPath, flags);
      break;
    case T_MergeAppend:
      plan = create_merge_append_plan(root, best_path as any as MergeAppendPath, flags);
      break;
    case T_Result:
      if ((best_path as any as Node).type === T_ProjectionPath) {
        plan = create_projection_plan(root, best_path as any as ProjectionPath, flags);
      } else if ((best_path as any as Node).type === T_MinMaxAggPath) {
        plan = create_minmaxagg_plan(root, best_path as any as MinMaxAggPath);
      } else if ((best_path as any as Node).type === T_GroupResultPath) {
        plan = create_group_result_plan(root, best_path as any as GroupResultPath);
      } else {
        // Simple RTE_RESULT base relation
        plan = create_scan_plan(root, best_path, flags);
      }
      break;
    case T_ProjectSet:
      plan = create_project_set_plan(root, best_path as any as ProjectSetPath);
      break;
    case T_Material:
      plan = create_material_plan(root, best_path as any as MaterialPath, flags);
      break;
    case T_Memoize:
      plan = create_memoize_plan(root, best_path as any as MemoizePath, flags);
      break;
    case T_Unique:
      plan = create_unique_plan(root, best_path as any as UniquePath, flags);
      break;
    case T_Gather:
      plan = create_gather_plan(root, best_path as any as GatherPath);
      break;
    case T_Sort:
      plan = create_sort_plan(root, best_path as any as SortPath, flags);
      break;
    case T_IncrementalSort:
      plan = create_incrementalsort_plan(root, best_path as any as IncrementalSortPath, flags);
      break;
    case T_Group:
      plan = create_group_plan(root, best_path as any as GroupPath);
      break;
    case T_Agg:
      if ((best_path as any as Node).type === T_GroupingSetsPath) {
        plan = create_groupingsets_plan(root, best_path as any as GroupingSetsPath);
      } else {
        plan = create_agg_plan(root, best_path as any as AggPath);
      }
      break;
    case T_WindowAgg:
      plan = create_windowagg_plan(root, best_path as any as WindowAggPath);
      break;
    case T_SetOp:
      plan = create_setop_plan(root, best_path as any as SetOpPath, flags);
      break;
    case T_RecursiveUnion:
      plan = create_recursiveunion_plan(root, best_path as any as RecursiveUnionPath);
      break;
    case T_LockRows:
      plan = create_lockrows_plan(root, best_path as any as LockRowsPath, flags);
      break;
    case T_ModifyTable:
      plan = create_modifytable_plan(root, best_path as any as ModifyTablePath);
      break;
    case T_Limit:
      plan = create_limit_plan(root, best_path as any as LimitPath, flags);
      break;
    case T_GatherMerge:
      plan = create_gather_merge_plan(root, best_path as any as GatherMergePath);
      break;
    default:
      throw elog(21, $c, 541, 'create_plan_recurse')("unrecognized node type: %d", best_path.pathtype | 0);
      plan = null; // keep compiler quiet
      break;
  }
  return plan;
}

/**
 * create_scan_plan
 *  Create a scan plan for the parent relation of 'best_path'.
 */
export function create_scan_plan(root: PlannerInfo, best_path: Path, flags: number): Plan {
  const rel: RelOptInfo = best_path.parent;
  let scan_clauses: List = null;
  let gating_clauses: List = null;
  let tlist: List = null;
  let plan: Plan = null;
  // Extract the relevant restriction clauses from the parent relation. The
  // executor must apply all these restrictions during the scan, except for
  // pseudoconstants which we'll take care of below.
  //
  // If this is a plain indexscan or index-only scan, we need not consider
  // restriction clauses that are implied by the index's predicate, so use
  // indrestrictinfo not baserestrictinfo.  Note that we can't do that for
  // bitmap indexscans, since there's not necessarily a single index
  // involved; but it doesn't matter since create_bitmap_scan_plan() will be
  // able to get rid of such clauses anyway via predicate proof.
  switch (best_path.pathtype) {
    case T_IndexScan:
    case T_IndexOnlyScan:
      scan_clauses = (best_path as any as IndexPath).indexinfo.indrestrictinfo;
      break;
    default:
      scan_clauses = rel.baserestrictinfo;
      break;
  }
  // If this is a parameterized scan, we also need to enforce all the join
  // clauses available from the outer relation(s).
  //
  // For paranoia's sake, don't modify the stored baserestrictinfo list.
  if (best_path.param_info) {
    scan_clauses = list_concat_copy(scan_clauses, best_path.param_info.ppi_clauses);
  }
  // Detect whether we have any pseudoconstant quals to deal with.  Then, if
  // we'll need a gating Result node, it will be able to project, so there
  // are no requirements on the child's tlist.
  //
  // If this replaces a join, it must be a foreign scan or a custom scan,
  // and the FDW or the custom scan provider would have stored in the best
  // path the list of RestrictInfo nodes to apply to the join; check against
  // that list in that case.
  if (rel.reloptkind === RELOPT_JOINREL || rel.reloptkind === RELOPT_OTHER_JOINREL) {
    let join_clauses: List = null;
    if (best_path.pathtype === T_ForeignScan) {
      join_clauses = (best_path as any as ForeignPath).fdw_restrictinfo;
    } else {
      join_clauses = (best_path as any as CustomPath).custom_restrictinfo;
    }
    gating_clauses = get_gating_quals(root, join_clauses);
  } else {
    gating_clauses = get_gating_quals(root, scan_clauses);
  }
  if (gating_clauses) {
    flags = 0;
  }
  // For table scans, rather than using the relation targetlist (which is
  // only those Vars actually needed by the query), we prefer to generate a
  // tlist containing all Vars in order.  This will allow the executor to
  // optimize away projection of the table tuples, if possible.
  //
  // But if the caller is going to ignore our tlist anyway, then don't
  // bother generating one at all.  We use an exact equality test here, so
  // that this only applies when CP_IGNORE_TLIST is the only flag set.
  if (flags === CP_IGNORE_TLIST) {
    tlist = null;
  } else if (use_physical_tlist(root, best_path, flags)) {
    if (best_path.pathtype === T_IndexOnlyScan) {
      // For index-only scan, the preferred tlist is the index's
      tlist = copyObjectImpl((best_path as any as IndexPath).indexinfo.indextlist);
      // Transfer sortgroupref data to the replacement tlist, if
      // requested (use_physical_tlist checked that this will work).
      if (flags & CP_LABEL_TLIST) {
        apply_pathtarget_labeling_to_tlist(tlist, best_path.pathtarget);
      }
    } else {
      tlist = build_physical_tlist(root, rel);
      if (tlist === null) {
        // Failed because of dropped cols, so use regular method
        tlist = build_path_tlist(root, best_path);
      } else {
        // As above, transfer sortgroupref data to replacement tlist
        if (flags & CP_LABEL_TLIST) {
          apply_pathtarget_labeling_to_tlist(tlist, best_path.pathtarget);
        }
      }
    }
  } else {
    tlist = build_path_tlist(root, best_path);
  }
  switch (best_path.pathtype) {
    case T_SeqScan:
      plan = create_seqscan_plan(root, best_path, tlist, scan_clauses);
      break;
    case T_SampleScan:
      plan = create_samplescan_plan(root, best_path, tlist, scan_clauses);
      break;
    case T_IndexScan:
      plan = create_indexscan_plan(root, best_path as any as IndexPath, tlist, scan_clauses, false);
      break;
    case T_IndexOnlyScan:
      plan = create_indexscan_plan(root, best_path as any as IndexPath, tlist, scan_clauses, true);
      break;
    case T_BitmapHeapScan:
      plan = create_bitmap_scan_plan(root, best_path as any as BitmapHeapPath, tlist, scan_clauses);
      break;
    case T_TidScan:
      plan = create_tidscan_plan(root, best_path as any as TidPath, tlist, scan_clauses);
      break;
    case T_TidRangeScan:
      plan = create_tidrangescan_plan(root, best_path as any as TidRangePath, tlist, scan_clauses);
      break;
    case T_SubqueryScan:
      plan = create_subqueryscan_plan(root, best_path as any as SubqueryScanPath, tlist, scan_clauses);
      break;
    case T_FunctionScan:
      plan = create_functionscan_plan(root, best_path, tlist, scan_clauses);
      break;
    case T_TableFuncScan:
      plan = create_tablefuncscan_plan(root, best_path, tlist, scan_clauses);
      break;
    case T_ValuesScan:
      plan = create_valuesscan_plan(root, best_path, tlist, scan_clauses);
      break;
    case T_CteScan:
      plan = create_ctescan_plan(root, best_path, tlist, scan_clauses);
      break;
    case T_NamedTuplestoreScan:
      plan = create_namedtuplestorescan_plan(root, best_path, tlist, scan_clauses);
      break;
    case T_Result:
      plan = create_resultscan_plan(root, best_path, tlist, scan_clauses);
      break;
    case T_WorkTableScan:
      plan = create_worktablescan_plan(root, best_path, tlist, scan_clauses);
      break;
    case T_ForeignScan:
      plan = create_foreignscan_plan(root, best_path as any as ForeignPath, tlist, scan_clauses);
      break;
    case T_CustomScan:
      plan = create_customscan_plan(root, best_path as any as CustomPath, tlist, scan_clauses);
      break;
    default:
      throw elog(21, $c, 797, 'create_scan_plan')("unrecognized node type: %d", best_path.pathtype | 0);
      plan = null; // keep compiler quiet
      break;
  }
  // If there are any pseudoconstant clauses attached to this node, insert a
  // gating Result node that evaluates the pseudoconstants as one-time
  // quals.
  if (gating_clauses) {
    plan = create_gating_plan(root, best_path, plan, gating_clauses);
  }
  return plan;
}

/**
 * Build a target list (ie, a list of TargetEntry) for the Path's output.
 *
 * This is almost just make_tlist_from_pathtarget(), but we also have to
 * deal with replacing nestloop params.
 */
export function build_path_tlist(root: PlannerInfo, path: Path): List {
  let tlist: List = null;
  const sortgrouprefs: Arr<Index> = path.pathtarget.sortgrouprefs;
  let resno: number = 1;
  let v: ListCell = null;
  for (let v__state = { l: path.pathtarget.exprs, i: 0 } as ForEachState; v__state.l !== null && v__state.i < v__state.l.length ? (v = ListCell.at(v__state.l.elements, v__state.i), 1) : (v = null, 0); v__state.i++) {
    let node: Node = v.ptr_value;
    let tle: TargetEntry = null;
    // If it's a parameterized path, there might be lateral references in
    // the tlist, which need to be replaced with Params.  There's no need
    // to remake the TargetEntry nodes, so apply this to each list item
    // separately.
    if (path.param_info) {
      node = replace_nestloop_params(root, node);
    }
    tle = makeTargetEntry(node as any as Expr, toInt16(resno), null, false);
    if (sortgrouprefs) {
      tle.ressortgroupref = sortgrouprefs[resno - 1];
    }
    tlist = lappend(tlist, tle);
    resno++;
  }
  return tlist;
}

/**
 * use_physical_tlist
 *   Decide whether to use a tlist matching relation structure,
 *   rather than only those Vars actually referenced.
 */
export function use_physical_tlist(root: PlannerInfo, path: Path, flags: number): boolean {
  const rel: RelOptInfo = path.parent;
  let i: number = 0;
  let lc: ListCell = null;
  // Forget it if either exact tlist or small tlist is demanded.
  if (flags & (CP_EXACT_TLIST | CP_SMALL_TLIST)) {
    return false;
  }
  // We can do this for real relation scans, subquery scans, function scans,
  // tablefunc scans, values scans, and CTE scans (but not for, eg, joins).
  if (rel.rtekind !== RTE_RELATION && rel.rtekind !== RTE_SUBQUERY && rel.rtekind !== RTE_FUNCTION && rel.rtekind !== RTE_TABLEFUNC && rel.rtekind !== RTE_VALUES && rel.rtekind !== RTE_CTE) {
    return false;
  }
  // Can't do it with inheritance cases either (mainly because Append
  // doesn't project; this test may be unnecessary now that
  // create_append_plan instructs its children to return an exact tlist).
  if (rel.reloptkind !== RELOPT_BASEREL) {
    return false;
  }
  // Also, don't do it to a CustomPath; the premise that we're extracting
  // columns from a simple physical tuple is unlikely to hold for those.
  // (When it does make sense, the custom path creator can set up the path's
  // pathtarget that way.)
  if ((path as any as Node).type === T_CustomPath) {
    return false;
  }
  // If a bitmap scan's tlist is empty, keep it as-is.  This may allow the
  // executor to skip heap page fetches, and in any case, the benefit of
  // using a physical tlist instead would be minimal.
  if ((path as any as Node).type === T_BitmapHeapPath && path.pathtarget.exprs === null) {
    return false;
  }
  // Can't do it if any system columns or whole-row Vars are requested.
  // (This could possibly be fixed but would take some fragile assumptions
  // in setrefs.c, I think.)
  for (i = rel.min_attr; i <= 0; i++) {
    if (rel.attr_needed[i - rel.min_attr] !== null) {
      return false;
    }
  }
  // Can't do it if the rel is required to emit any placeholder expressions,
  // either.
  for (let lc__state = { l: root.placeholder_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const phinfo: PlaceHolderInfo = lc.ptr_value;
    if (bms_nonempty_difference(phinfo.ph_needed, rel.relids) && bms_is_subset(phinfo.ph_eval_at, rel.relids)) {
      return false;
    }
  }
  // For an index-only scan, the "physical tlist" is the index's indextlist.
  // We can only return that without a projection if all the index's columns
  // are returnable.
  if (path.pathtype === T_IndexOnlyScan) {
    const indexinfo: IndexOptInfo = (path as any as IndexPath).indexinfo;
    for (i = 0; i < indexinfo.ncolumns; i++) {
      if (!indexinfo.canreturn[i]) {
        return false;
      }
    }
  }
  // Also, can't do it if CP_LABEL_TLIST is specified and path is requested
  // to emit any sort/group columns that are not simple Vars.  (If they are
  // simple Vars, they should appear in the physical tlist, and
  // apply_pathtarget_labeling_to_tlist will take care of getting them
  // labeled again.)  We also have to check that no two sort/group columns
  // are the same Var, else that element of the physical tlist would need
  // conflicting ressortgroupref labels.
  if ((flags & CP_LABEL_TLIST) !== 0 && path.pathtarget.sortgrouprefs !== null) {
    let sortgroupatts: Bitmapset = null;
    i = 0;
    for (let lc__state = { l: path.pathtarget.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const expr: Expr = lc.ptr_value;
      if (path.pathtarget.sortgrouprefs[i]) {
        if (expr !== null && (expr as any as Node).type === T_Var) {
          let attno: number = (expr as any as Var).varattno;
          attno -= FirstLowInvalidHeapAttributeNumber;
          if (bms_is_member(attno, sortgroupatts)) {
            return false;
          }
          sortgroupatts = bms_add_member(sortgroupatts, attno);
        } else {
          return false;
        }
      }
      i++;
    }
  }
  return true;
}

/**
 * get_gating_quals
 *   See if there are pseudoconstant quals in a node's quals list
 *
 * If the node's quals list includes any pseudoconstant quals,
 * return just those quals.
 */
export function get_gating_quals(root: PlannerInfo, quals: List): List {
  // No need to look if we know there are no pseudoconstants
  if (!root.hasPseudoConstantQuals) {
    return null;
  }
  // Sort into desirable execution order while still in RestrictInfo form
  quals = order_qual_clauses(root, quals);
  // Pull out any pseudoconstant quals from the RestrictInfo list
  return extract_actual_clauses(quals, true);
}

/**
 * create_gating_plan
 *   Deal with pseudoconstant qual clauses
 *
 * Add a gating Result node atop the already-built plan.
 */
export function create_gating_plan(root: PlannerInfo, path: Path, plan: Plan, gating_quals: List): Plan {
  let gplan: Result = null;
  // Since we need a Result node anyway, always return the path's requested
  // tlist; that's never a wrong choice, even if the parent node didn't ask
  // for CP_EXACT_TLIST.
  gplan = make_gating_result(build_path_tlist(root, path), gating_quals as any as Node, plan);
  // See if we can reduce down stacked Result nodes to a single node.  This
  // is only possible when the nested Result has no subplan and no gating
  // qual.  If we do remove the nested Result, we maintain the relids and
  // result_type for EXPLAIN.
  if ((plan as any as Node).type === T_Result) {
    const rplan: Result = plan as any as Result;
    if (rplan.lefttree === null && rplan.resconstantqual === null) {
      gplan.lefttree = null;
      gplan.relids = rplan.relids;
      gplan.result_type = rplan.result_type;
    }
  }
  // Notice that we don't change cost or size estimates when doing gating.
  // The costs of qual eval were already included in the subplan's cost.
  // Leaving the size alone amounts to assuming that the gating qual will
  // succeed, which is the conservative estimate for planning upper queries.
  // We certainly don't want to assume the output size is zero (unless the
  // gating qual is actually constant FALSE, and that case is dealt with in
  // clausesel.c).  Interpolating between the two cases is silly, because it
  // doesn't reflect what will really happen at runtime, and besides which
  // in most cases we have only a very bad idea of the probability of the
  // gating qual being true.
  copy_plan_costsize(gplan, plan);
  // Gating quals could be unsafe, so better use the Path's safety flag
  gplan.parallel_safe = path.parallel_safe;
  return gplan;
}

/**
 * create_join_plan
 *   Create a join plan for 'best_path' and (recursively) plans for its
 *   inner and outer paths.
 */
export function create_join_plan(root: PlannerInfo, best_path: JoinPath): Plan {
  let plan: Plan = null;
  let gating_clauses: List = null;
  switch (best_path.pathtype) {
    case T_MergeJoin:
      plan = create_mergejoin_plan(root, best_path as any as MergePath);
      break;
    case T_HashJoin:
      plan = create_hashjoin_plan(root, best_path as any as HashPath);
      break;
    case T_NestLoop:
      plan = create_nestloop_plan(root, best_path as any as NestPath);
      break;
    default:
      throw elog(21, $c, 1098, 'create_join_plan')("unrecognized node type: %d", best_path.pathtype | 0);
      plan = null; // keep compiler quiet
      break;
  }
  // If there are any pseudoconstant clauses attached to this node, insert a
  // gating Result node that evaluates the pseudoconstants as one-time
  // quals.
  gating_clauses = get_gating_quals(root, best_path.joinrestrictinfo);
  if (gating_clauses) {
    plan = create_gating_plan(root, best_path, plan, gating_clauses);
  }
  return plan;
}

/**
 * mark_async_capable_plan
 *   Check whether the Plan node created from a Path node is async-capable,
 *   and if so, mark the Plan node as such and return true, otherwise
 *   return false.
 */
export function mark_async_capable_plan(plan: Plan, path: Path): boolean {
  switch ((path as any as Node).type) {
    case T_SubqueryScanPath:
      {
        const scan_plan: SubqueryScan = plan as any as SubqueryScan;
        // If the generated plan node includes a gating Result node,
        // we can't execute it asynchronously.
        if ((plan as any as Node).type === T_Result) {
          return false;
        }
        // If a SubqueryScan node atop of an async-capable plan node
        // is deletable, consider it as async-capable.
        if (trivial_subqueryscan(scan_plan) && mark_async_capable_plan(scan_plan.subplan, (path as any as SubqueryScanPath).subpath)) {
          break;
        }
        return false;
      }
    case T_ForeignPath:
      {
        const fdwroutine: FdwRoutine = path.parent.fdwroutine;
        // If the generated plan node includes a gating Result node,
        // we can't execute it asynchronously.
        if ((plan as any as Node).type === T_Result) {
          return false;
        }
        if (fdwroutine.IsForeignPathAsyncCapable !== null && fdwroutine.IsForeignPathAsyncCapable(path as any as ForeignPath)) {
          break;
        }
        return false;
      }
    case T_ProjectionPath:
      // If the generated plan node includes a Result node for the
      // projection, we can't execute it asynchronously.
      if ((plan as any as Node).type === T_Result) {
        return false;
      }
      // create_projection_plan() would have pulled up the subplan, so
      // check the capability using the subpath.
      if (mark_async_capable_plan(plan, (path as any as ProjectionPath).subpath)) {
        return true;
      }
      return false;
    default:
      return false;
  }
  plan.async_capable = true;
  return true;
}

/**
 * create_append_plan
 *   Create an Append plan for 'best_path' and (recursively) plans
 *   for its subpaths.
 *
 *   Returns a Plan node.
 */
export function create_append_plan(root: PlannerInfo, best_path: AppendPath, flags: number): Plan {
  let plan: Append = null;
  let tlist: List = build_path_tlist(root, best_path);
  const orig_tlist_length: number = list_length(tlist);
  let tlist_was_changed: boolean = false;
  const pathkeys: List = best_path.pathkeys;
  let subplans: List = null;
  let subpaths: ListCell = null;
  let nasyncplans: number = 0;
  const rel: RelOptInfo = best_path.parent;
  const nodenumsortkeys = [0];
  const nodeSortColIdx = [null] as Arr<Arr<AttrNumber>>;
  const nodeSortOperators = [null] as Arr<Arr<Oid>>;
  const nodeCollations = [null] as Arr<Arr<Oid>>;
  const nodeNullsFirst = [null] as Arr<Arr<boolean>>;
  let consider_async: boolean = false;
  // The subpaths list could be empty, if every child was proven empty by
  // constraint exclusion.  In that case generate a dummy plan that returns
  // no rows.
  //
  // Note that an AppendPath with no members is also generated in certain
  // cases where there was no appending construct at all, but we know the
  // relation is empty (see set_dummy_rel_pathlist and mark_dummy_rel).
  if (best_path.subpaths === null) {
    // Generate a Result plan with constant-FALSE gating qual
    let plan: Plan = null;
    plan = make_one_row_result(tlist, list_make1_impl(T_List, list_make_ptr_cell(makeBoolConst(false, false))) as any as Node, best_path.parent);
    copy_generic_path_info(plan, best_path);
    return plan;
  }
  // Otherwise build an Append plan.  Note that if there's just one child,
  // the Append is pretty useless; but we wait till setrefs.c to get rid of
  // it.  Doing so here doesn't work because the varno of the child scan
  // plan won't match the parent-rel Vars it'll be asked to emit.
  //
  // We don't have the actual creation of the Append node split out into a
  // separate make_xxx function.  This is because we want to run
  // prepare_sort_from_pathkeys on it before we do so on the individual
  // child plans, to make cross-checking the sort info easier.
  plan = makeNode(Append, T_Append);
  plan.targetlist = tlist;
  plan.qual = null;
  plan.lefttree = null;
  plan.righttree = null;
  plan.apprelids = rel.relids;
  plan.child_append_relid_sets = best_path.child_append_relid_sets;
  if (pathkeys !== null) {
    // Compute sort column info, and adjust the Append's tlist as needed.
    // Because we pass adjust_tlist_in_place = true, we may ignore the
    // function result; it must be the same plan node.  However, we then
    // need to detect whether any tlist entries were added.
    prepare_sort_from_pathkeys(root, plan, pathkeys, best_path.parent.relids, null, true, nodenumsortkeys, nodeSortColIdx, nodeSortOperators, nodeCollations, nodeNullsFirst);
    tlist_was_changed = orig_tlist_length !== list_length(plan.targetlist);
  }
  // If appropriate, consider async append
  consider_async = enable_async_append && pathkeys === null && !best_path.parallel_safe && list_length(best_path.subpaths) > 1;
  // Build the plan for each child
  for (let subpaths__state = { l: best_path.subpaths, i: 0 } as ForEachState; subpaths__state.l !== null && subpaths__state.i < subpaths__state.l.length ? (subpaths = ListCell.at(subpaths__state.l.elements, subpaths__state.i), 1) : (subpaths = null, 0); subpaths__state.i++) {
    const subpath: Path = subpaths.ptr_value;
    let subplan: Plan = null;
    // Must insist that all children return the same tlist
    subplan = create_plan_recurse(root, subpath, CP_EXACT_TLIST);
    // For ordered Appends, we must insert a Sort node if subplan isn't
    // sufficiently ordered.
    if (pathkeys !== null) {
      const numsortkeys = [0];
      const sortColIdx = [null] as Arr<Arr<AttrNumber>>;
      const sortOperators = [null] as Arr<Arr<Oid>>;
      const collations = [null] as Arr<Arr<Oid>>;
      const nullsFirst = [null] as Arr<Arr<boolean>>;
      const presorted_keys = [0];
      // Compute sort column info, and adjust subplan's tlist as needed.
      // We must apply prepare_sort_from_pathkeys even to subplans that
      // don't need an explicit sort, to make sure they are returning
      // the same sort key columns the Append expects.
      subplan = prepare_sort_from_pathkeys(root, subplan, pathkeys, subpath.parent.relids, nodeSortColIdx[0], false, numsortkeys, sortColIdx, sortOperators, collations, nullsFirst);
      // Check that we got the same sort key information.  We just
      // Assert that the sortops match, since those depend only on the
      // pathkeys; but it seems like a good idea to check the sort
      // column numbers explicitly, to ensure the tlists match up.
      if (compareAs(sortColIdx[0], "i16", nodeSortColIdx[0], "i16", numsortkeys[0] * 2) !== 0) {
        throw elog(21, $c, 1346, 'create_append_plan')("Append child's targetlist doesn't match Append");
      }
      // Now, insert a Sort node if subplan isn't sufficiently ordered
      if (!pathkeys_count_contained_in(pathkeys, subpath.pathkeys, presorted_keys)) {
        let sort_plan: Plan = null;
        // We choose to use incremental sort if it is enabled and
        // there are presorted keys; otherwise we use full sort.
        if (enable_incremental_sort && presorted_keys[0] > 0) {
          sort_plan = make_incrementalsort(subplan, numsortkeys[0], presorted_keys[0], sortColIdx[0], sortOperators[0], collations[0], nullsFirst[0]);
          label_incrementalsort_with_costsize(root, sort_plan as any as IncrementalSort, pathkeys, best_path.limit_tuples);
        } else {
          sort_plan = make_sort(subplan, numsortkeys[0], sortColIdx[0], sortOperators[0], collations[0], nullsFirst[0]);
          label_sort_with_costsize(root, sort_plan as any as Sort, best_path.limit_tuples);
        }
        subplan = sort_plan;
      }
    }
    // If needed, check to see if subplan can be executed asynchronously
    if (consider_async && mark_async_capable_plan(subplan, subpath)) {
      ++nasyncplans;
    }
    subplans = lappend(subplans, subplan);
  }
  // Set below if we find quals that we can use to run-time prune
  plan.part_prune_index = -1;
  // If any quals exist, they may be useful to perform further partition
  // pruning during execution.  Gather information needed by the executor to
  // do partition pruning.
  if (enable_partition_pruning) {
    let prunequal: List = null;
    prunequal = extract_actual_clauses(rel.baserestrictinfo, false);
    if (best_path.param_info) {
      let prmquals: List = best_path.param_info.ppi_clauses;
      prmquals = extract_actual_clauses(prmquals, false);
      prmquals = replace_nestloop_params(root, prmquals as any as Node) as any as List;
      prunequal = list_concat(prunequal, prmquals);
    }
    if (prunequal !== null) {
      plan.part_prune_index = make_partition_pruneinfo(root, rel, best_path.subpaths, prunequal);
    }
  }
  plan.appendplans = subplans;
  plan.nasyncplans = nasyncplans;
  plan.first_partial_plan = best_path.first_partial_path;
  copy_generic_path_info(plan, best_path);
  // If prepare_sort_from_pathkeys added sort columns, but we were told to
  // produce either the exact tlist or a narrow tlist, we should get rid of
  // the sort columns again.  We must inject a projection node to do so.
  if (tlist_was_changed && (flags & (CP_EXACT_TLIST | CP_SMALL_TLIST)) !== 0) {
    tlist = list_copy_head(plan.targetlist, orig_tlist_length);
    return inject_projection_plan(plan, tlist, plan.parallel_safe);
  } else {
    return plan;
  }
}

/**
 * create_merge_append_plan
 *   Create a MergeAppend plan for 'best_path' and (recursively) plans
 *   for its subpaths.
 *
 *   Returns a Plan node.
 */
export function create_merge_append_plan(root: PlannerInfo, best_path: MergeAppendPath, flags: number): Plan {
  const node: MergeAppend = makeNode(MergeAppend, T_MergeAppend);
  const plan: Plan = node;
  let tlist: List = build_path_tlist(root, best_path);
  const orig_tlist_length: number = list_length(tlist);
  let tlist_was_changed: boolean = false;
  const pathkeys: List = best_path.pathkeys;
  let subplans: List = null;
  let subpaths: ListCell = null;
  const rel: RelOptInfo = best_path.parent;
  // We don't have the actual creation of the MergeAppend node split out
  // into a separate make_xxx function.  This is because we want to run
  // prepare_sort_from_pathkeys on it before we do so on the individual
  // child plans, to make cross-checking the sort info easier.
  copy_generic_path_info(plan, best_path);
  plan.targetlist = tlist;
  plan.qual = null;
  plan.lefttree = null;
  plan.righttree = null;
  node.apprelids = rel.relids;
  node.child_append_relid_sets = best_path.child_append_relid_sets;
  // Compute sort column info, and adjust MergeAppend's tlist as needed.
  // Because we pass adjust_tlist_in_place = true, we may ignore the
  // function result; it must be the same plan node.  However, we then need
  // to detect whether any tlist entries were added.
  prepare_sort_from_pathkeys(root, plan, pathkeys, best_path.parent.relids, null, true, node.numCols$, node.sortColIdx$, node.sortOperators$, node.collations$, node.nullsFirst$);
  tlist_was_changed = orig_tlist_length !== list_length(plan.targetlist);
  // Now prepare the child plans.  We must apply prepare_sort_from_pathkeys
  // even to subplans that don't need an explicit sort, to make sure they
  // are returning the same sort key columns the MergeAppend expects.
  for (let subpaths__state = { l: best_path.subpaths, i: 0 } as ForEachState; subpaths__state.l !== null && subpaths__state.i < subpaths__state.l.length ? (subpaths = ListCell.at(subpaths__state.l.elements, subpaths__state.i), 1) : (subpaths = null, 0); subpaths__state.i++) {
    const subpath: Path = subpaths.ptr_value;
    let subplan: Plan = null;
    const numsortkeys = [0];
    const sortColIdx = [null] as Arr<Arr<AttrNumber>>;
    const sortOperators = [null] as Arr<Arr<Oid>>;
    const collations = [null] as Arr<Arr<Oid>>;
    const nullsFirst = [null] as Arr<Arr<boolean>>;
    const presorted_keys = [0];
    // Build the child plan
    // Must insist that all children return the same tlist
    subplan = create_plan_recurse(root, subpath, CP_EXACT_TLIST);
    // Compute sort column info, and adjust subplan's tlist as needed
    subplan = prepare_sort_from_pathkeys(root, subplan, pathkeys, subpath.parent.relids, node.sortColIdx, false, numsortkeys, sortColIdx, sortOperators, collations, nullsFirst);
    // Check that we got the same sort key information.  We just Assert
    // that the sortops match, since those depend only on the pathkeys;
    // but it seems like a good idea to check the sort column numbers
    // explicitly, to ensure the tlists really do match up.
    if (compareAs(sortColIdx[0], "i16", node.sortColIdx, "i16", numsortkeys[0] * 2) !== 0) {
      throw elog(21, $c, 1544, 'create_merge_append_plan')("MergeAppend child's targetlist doesn't match MergeAppend");
    }
    // Now, insert a Sort node if subplan isn't sufficiently ordered
    if (!pathkeys_count_contained_in(pathkeys, subpath.pathkeys, presorted_keys)) {
      let sort_plan: Plan = null;
      // We choose to use incremental sort if it is enabled and there
      // are presorted keys; otherwise we use full sort.
      if (enable_incremental_sort && presorted_keys[0] > 0) {
        sort_plan = make_incrementalsort(subplan, numsortkeys[0], presorted_keys[0], sortColIdx[0], sortOperators[0], collations[0], nullsFirst[0]);
        label_incrementalsort_with_costsize(root, sort_plan as any as IncrementalSort, pathkeys, best_path.limit_tuples);
      } else {
        sort_plan = make_sort(subplan, numsortkeys[0], sortColIdx[0], sortOperators[0], collations[0], nullsFirst[0]);
        label_sort_with_costsize(root, sort_plan as any as Sort, best_path.limit_tuples);
      }
      subplan = sort_plan;
    }
    subplans = lappend(subplans, subplan);
  }
  // Set below if we find quals that we can use to run-time prune
  node.part_prune_index = -1;
  // If any quals exist, they may be useful to perform further partition
  // pruning during execution.  Gather information needed by the executor to
  // do partition pruning.
  if (enable_partition_pruning) {
    let prunequal: List = null;
    prunequal = extract_actual_clauses(rel.baserestrictinfo, false);
    // We don't currently generate any parameterized MergeAppend paths
    if (prunequal !== null) {
      node.part_prune_index = make_partition_pruneinfo(root, rel, best_path.subpaths, prunequal);
    }
  }
  node.mergeplans = subplans;
  // If prepare_sort_from_pathkeys added sort columns, but we were told to
  // produce either the exact tlist or a narrow tlist, we should get rid of
  // the sort columns again.  We must inject a projection node to do so.
  if (tlist_was_changed && (flags & (CP_EXACT_TLIST | CP_SMALL_TLIST)) !== 0) {
    tlist = list_copy_head(plan.targetlist, orig_tlist_length);
    return inject_projection_plan(plan, tlist, plan.parallel_safe);
  } else {
    return plan;
  }
}

/**
 * create_group_result_plan
 *   Create a Result plan for 'best_path'.
 *   This is only used for degenerate grouping cases.
 *
 *   Returns a Plan node.
 */
export function create_group_result_plan(root: PlannerInfo, best_path: GroupResultPath): Result {
  let plan: Result = null;
  let tlist: List = null;
  let quals: List = null;
  tlist = build_path_tlist(root, best_path);
  // best_path->quals is just bare clauses
  quals = order_qual_clauses(root, best_path.quals);
  plan = make_one_row_result(tlist, quals as any as Node, best_path.parent);
  copy_generic_path_info(plan, best_path);
  return plan;
}

/**
 * create_project_set_plan
 *   Create a ProjectSet plan for 'best_path'.
 *
 *   Returns a Plan node.
 */
export function create_project_set_plan(root: PlannerInfo, best_path: ProjectSetPath): ProjectSet {
  let plan: ProjectSet = null;
  let subplan: Plan = null;
  let tlist: List = null;
  // Since we intend to project, we don't need to constrain child tlist
  subplan = create_plan_recurse(root, best_path.subpath, 0);
  tlist = build_path_tlist(root, best_path);
  plan = make_project_set(tlist, subplan);
  copy_generic_path_info(plan, best_path);
  return plan;
}

/**
 * create_material_plan
 *   Create a Material plan for 'best_path' and (recursively) plans
 *   for its subpaths.
 *
 *   Returns a Plan node.
 */
export function create_material_plan(root: PlannerInfo, best_path: MaterialPath, flags: number): Material {
  let plan: Material = null;
  let subplan: Plan = null;
  // We don't want any excess columns in the materialized tuples, so request
  // a smaller tlist.  Otherwise, since Material doesn't project, tlist
  // requirements pass through.
  subplan = create_plan_recurse(root, best_path.subpath, flags | CP_SMALL_TLIST);
  plan = make_material(subplan);
  copy_generic_path_info(plan, best_path);
  return plan;
}

/**
 * create_memoize_plan
 *   Create a Memoize plan for 'best_path' and (recursively) plans for its
 *   subpaths.
 *
 *   Returns a Plan node.
 */
export function create_memoize_plan(root: PlannerInfo, best_path: MemoizePath, flags: number): Memoize {
  let plan: Memoize = null;
  let keyparamids: Bitmapset = null;
  let subplan: Plan = null;
  let operators: Arr<Oid> = null;
  let collations: Arr<Oid> = null;
  let param_exprs: List = null;
  let lc: ListCell = null;
  let lc2: ListCell = null;
  let nkeys: number = 0;
  let i: number = 0;
  subplan = create_plan_recurse(root, best_path.subpath, flags | CP_SMALL_TLIST);
  param_exprs = replace_nestloop_params(root, best_path.param_exprs as any as Node) as any as List;
  nkeys = list_length(param_exprs);
  operators = numbers(Uint32Array, nkeys);
  collations = numbers(Uint32Array, nkeys);
  i = 0;
  for (let lc__state = { l1: param_exprs, l2: best_path.hash_operators, i: 0 } as ForBothState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, lc2 = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, lc !== null && lc2 !== null); lc__state.i++) {
    const param_expr: Expr = lc.ptr_value;
    const opno: Oid = lc2.oid_value;
    operators[i] = opno;
    collations[i] = exprCollation(param_expr as any as Node);
    i++;
  }
  // A Param may be left out of the cache purge on rescan only if its value
  // is determined by the cache keys.  That holds for the nestloop Params
  // just introduced, as the inner scan's every reference to the outer rels
  // is a cache key.  It doesn't hold for an upper-level Param buried inside
  // a larger key expression, as two Param values can produce the same key
  // value while affecting the results elsewhere, say in a base qual.
  keyparamids = bms_del_members(pull_paramids(param_exprs as any as Expr), pull_paramids(best_path.param_exprs as any as Expr));
  // A Param which is a cache key by itself is determined by the keys too,
  // but only in binary mode, as in logical mode the hash equality operator
  // may not distinguish values that affect the results differently.
  if (best_path.binary_mode) {
    for (let lc__state = { l: best_path.param_exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const param: Param = lc.ptr_value;
      if ((param as any as Node).type === T_Param && param.paramkind === PARAM_EXEC) {
        keyparamids = bms_add_member(keyparamids, param.paramid);
      }
    }
  }
  plan = make_memoize(subplan, operators, collations, param_exprs, best_path.singlerow, best_path.binary_mode, best_path.est_entries, keyparamids, best_path.est_calls, best_path.est_unique_keys, best_path.est_hit_ratio);
  copy_generic_path_info(plan, best_path);
  return plan;
}

/**
 * create_gather_plan
 *
 *   Create a Gather plan for 'best_path' and (recursively) plans
 *   for its subpaths.
 */
export function create_gather_plan(root: PlannerInfo, best_path: GatherPath): Gather {
  let gather_plan: Gather = null;
  let subplan: Plan = null;
  let tlist: List = null;
  // Push projection down to the child node.  That way, the projection work
  // is parallelized, and there can be no system columns in the result (they
  // can't travel through a tuple queue because it uses MinimalTuple
  // representation).
  subplan = create_plan_recurse(root, best_path.subpath, CP_EXACT_TLIST);
  tlist = build_path_tlist(root, best_path);
  gather_plan = make_gather(tlist, null, best_path.num_workers, assign_special_exec_param(root), best_path.single_copy, subplan);
  copy_generic_path_info(gather_plan, best_path);
  // use parallel mode for parallel plans.
  root.glob.parallelModeNeeded = true;
  return gather_plan;
}

/**
 * create_gather_merge_plan
 *
 *   Create a Gather Merge plan for 'best_path' and (recursively)
 *   plans for its subpaths.
 */
export function create_gather_merge_plan(root: PlannerInfo, best_path: GatherMergePath): GatherMerge {
  let gm_plan: GatherMerge = null;
  let subplan: Plan = null;
  const pathkeys: List = best_path.pathkeys;
  const tlist: List = build_path_tlist(root, best_path);
  // As with Gather, project away columns in the workers.
  subplan = create_plan_recurse(root, best_path.subpath, CP_EXACT_TLIST);
  // Create a shell for a GatherMerge plan.
  gm_plan = makeNode(GatherMerge, T_GatherMerge);
  gm_plan.targetlist = tlist;
  gm_plan.num_workers = best_path.num_workers;
  copy_generic_path_info(gm_plan, best_path);
  // Assign the rescan Param.
  gm_plan.rescan_param = assign_special_exec_param(root);
  // Gather Merge is pointless with no pathkeys; use Gather instead.
  // Compute sort column info, and adjust subplan's tlist as needed
  subplan = prepare_sort_from_pathkeys(root, subplan, pathkeys, best_path.subpath.parent.relids, gm_plan.sortColIdx, false, gm_plan.numCols$, gm_plan.sortColIdx$, gm_plan.sortOperators$, gm_plan.collations$, gm_plan.nullsFirst$);
  // All gather merge paths should have already guaranteed the necessary
  // sort order.  See create_gather_merge_path.
  // Now insert the subplan under GatherMerge.
  gm_plan.lefttree = subplan;
  // use parallel mode for parallel plans.
  root.glob.parallelModeNeeded = true;
  return gm_plan;
}

/**
 * create_projection_plan
 *
 *   Create a plan tree to do a projection step and (recursively) plans
 *   for its subpaths.  We may need a Result node for the projection,
 *   but sometimes we can just let the subplan do the work.
 */
export function create_projection_plan(root: PlannerInfo, best_path: ProjectionPath, flags: number): Plan {
  let plan: Plan = null;
  let subplan: Plan = null;
  let tlist: List = null;
  let needs_result_node: boolean = false;
  // Convert our subpath to a Plan and determine whether we need a Result
  // node.
  //
  // In most cases where we don't need to project, create_projection_path
  // will have set dummypp, but not always.  First, some createplan.c
  // routines change the tlists of their nodes.  (An example is that
  // create_merge_append_plan might add resjunk sort columns to a
  // MergeAppend.)  Second, create_projection_path has no way of knowing
  // what path node will be placed on top of the projection path and
  // therefore can't predict whether it will require an exact tlist. For
  // both of these reasons, we have to recheck here.
  if (use_physical_tlist(root, best_path, flags)) {
    // Our caller doesn't really care what tlist we return, so we don't
    // actually need to project.  However, we may still need to ensure
    // proper sortgroupref labels, if the caller cares about those.
    subplan = create_plan_recurse(root, best_path.subpath, 0);
    tlist = subplan.targetlist;
    if (flags & CP_LABEL_TLIST) {
      apply_pathtarget_labeling_to_tlist(tlist, best_path.pathtarget);
    }
  } else if (is_projection_capable_path(best_path.subpath)) {
    // Our caller requires that we return the exact tlist, but no separate
    // result node is needed because the subpath is projection-capable.
    // Tell create_plan_recurse that we're going to ignore the tlist it
    // produces.
    subplan = create_plan_recurse(root, best_path.subpath, CP_IGNORE_TLIST);
    tlist = build_path_tlist(root, best_path);
  } else {
    // It looks like we need a result node, unless by good fortune the
    // requested tlist is exactly the one the child wants to produce.
    subplan = create_plan_recurse(root, best_path.subpath, 0);
    tlist = build_path_tlist(root, best_path);
    needs_result_node = !tlist_same_exprs(tlist, subplan.targetlist);
  }
  // If we make a different decision about whether to include a Result node
  // than create_projection_path did, we'll have made slightly wrong cost
  // estimates; but label the plan with the cost estimates we actually used,
  // not "corrected" ones.  (XXX this could be cleaned up if we moved more
  // of the sortcolumn setup logic into Path creation, but that would add
  // expense to creating Paths we might end up not using.)
  if (!needs_result_node) {
    // Don't need a separate Result, just assign tlist to subplan
    plan = subplan;
    plan.targetlist = tlist;
    // Label plan with the estimated costs we actually used
    plan.startup_cost = best_path.startup_cost;
    plan.total_cost = best_path.total_cost;
    plan.plan_rows = best_path.rows;
    plan.plan_width = best_path.pathtarget.width;
    plan.parallel_safe = best_path.parallel_safe;
    // ... but don't change subplan's parallel_aware flag
  } else {
    plan = make_gating_result(tlist, null, subplan);
    copy_generic_path_info(plan, best_path);
  }
  return plan;
}

/**
 * inject_projection_plan
 *   Insert a Result node to do a projection step.
 *
 * This is used in a few places where we decide on-the-fly that we need a
 * projection step as part of the tree generated for some Path node.
 * We should try to get rid of this in favor of doing it more honestly.
 *
 * One reason it's ugly is we have to be told the right parallel_safe marking
 * to apply (since the tlist might be unsafe even if the child plan is safe).
 */
export function inject_projection_plan(subplan: Plan, tlist: List, parallel_safe: boolean): Plan {
  let plan: Plan = null;
  plan = make_gating_result(tlist, null, subplan);
  // In principle, we should charge tlist eval cost plus cpu_per_tuple per
  // row for the Result node.  But the former has probably been factored in
  // already and the latter was not accounted for during Path construction,
  // so being formally correct might just make the EXPLAIN output look less
  // consistent not more so.  Hence, just copy the subplan's cost.
  copy_plan_costsize(plan, subplan);
  plan.parallel_safe = parallel_safe;
  return plan;
}

/**
 * change_plan_targetlist
 *   Externally available wrapper for inject_projection_plan.
 *
 * This is meant for use by FDW plan-generation functions, which might
 * want to adjust the tlist computed by some subplan tree.  In general,
 * a Result node is needed to compute the new tlist, but we can optimize
 * some cases.
 *
 * In most cases, tlist_parallel_safe can just be passed as the parallel_safe
 * flag of the FDW's own Path node.
 */
export function change_plan_targetlist(subplan: Plan, tlist: List, tlist_parallel_safe: boolean): Plan {
  // If the top plan node can't do projections and its existing target list
  // isn't already what we need, we need to add a Result node to help it
  // along.
  if (!is_projection_capable_plan(subplan) && !tlist_same_exprs(tlist, subplan.targetlist)) {
    subplan = inject_projection_plan(subplan, tlist, subplan.parallel_safe && tlist_parallel_safe);
  } else {
    // Else we can just replace the plan node's tlist
    subplan.targetlist = tlist;
    subplan.parallel_safe = (+subplan.parallel_safe & +tlist_parallel_safe) !== 0;
  }
  return subplan;
}

/**
 * create_sort_plan
 *
 *   Create a Sort plan for 'best_path' and (recursively) plans
 *   for its subpaths.
 */
export function create_sort_plan(root: PlannerInfo, best_path: SortPath, flags: number): Sort {
  let plan: Sort = null;
  let subplan: Plan = null;
  // We don't want any excess columns in the sorted tuples, so request a
  // smaller tlist.  Otherwise, since Sort doesn't project, tlist
  // requirements pass through.
  subplan = create_plan_recurse(root, best_path.subpath, flags | CP_SMALL_TLIST);
  // make_sort_from_pathkeys indirectly calls find_ec_member_matching_expr,
  // which will ignore any child EC members that don't belong to the given
  // relids. Thus, if this sort path is based on a child relation, we must
  // pass its relids.
  plan = make_sort_from_pathkeys(root, subplan, best_path.pathkeys, best_path.subpath.parent.reloptkind === RELOPT_OTHER_MEMBER_REL || best_path.subpath.parent.reloptkind === RELOPT_OTHER_JOINREL || best_path.subpath.parent.reloptkind === RELOPT_OTHER_UPPER_REL ? best_path.parent.relids : null);
  copy_generic_path_info(plan, best_path);
  return plan;
}

/**
 * create_incrementalsort_plan
 *
 *   Do the same as create_sort_plan, but create IncrementalSort plan.
 */
export function create_incrementalsort_plan(root: PlannerInfo, best_path: IncrementalSortPath, flags: number): IncrementalSort {
  let plan: IncrementalSort = null;
  let subplan: Plan = null;
  // See comments in create_sort_plan() above
  subplan = create_plan_recurse(root, best_path.subpath, flags | CP_SMALL_TLIST);
  plan = make_incrementalsort_from_pathkeys(root, subplan, best_path.pathkeys, best_path.subpath.parent.reloptkind === RELOPT_OTHER_MEMBER_REL || best_path.subpath.parent.reloptkind === RELOPT_OTHER_JOINREL || best_path.subpath.parent.reloptkind === RELOPT_OTHER_UPPER_REL ? best_path.parent.relids : null, best_path.nPresortedCols);
  copy_generic_path_info(plan, best_path);
  return plan;
}

/**
 * create_group_plan
 *
 *   Create a Group plan for 'best_path' and (recursively) plans
 *   for its subpaths.
 */
export function create_group_plan(root: PlannerInfo, best_path: GroupPath): Group {
  let plan: Group = null;
  let subplan: Plan = null;
  let tlist: List = null;
  let quals: List = null;
  // Group can project, so no need to be terribly picky about child tlist,
  // but we do need grouping columns to be available
  subplan = create_plan_recurse(root, best_path.subpath, CP_LABEL_TLIST);
  tlist = build_path_tlist(root, best_path);
  quals = order_qual_clauses(root, best_path.qual);
  plan = make_group(tlist, quals, list_length(best_path.groupClause), extract_grouping_cols(best_path.groupClause, subplan.targetlist), extract_grouping_ops(best_path.groupClause), extract_grouping_collations(best_path.groupClause, subplan.targetlist), subplan);
  copy_generic_path_info(plan, best_path);
  return plan;
}

/**
 * create_unique_plan
 *
 *   Create a Unique plan for 'best_path' and (recursively) plans
 *   for its subpaths.
 */
export function create_unique_plan(root: PlannerInfo, best_path: UniquePath, flags: number): Unique {
  let plan: Unique = null;
  let subplan: Plan = null;
  // Unique doesn't project, so tlist requirements pass through; moreover we
  // need grouping columns to be labeled.
  subplan = create_plan_recurse(root, best_path.subpath, flags | CP_LABEL_TLIST);
  // make_unique_from_pathkeys calls find_ec_member_matching_expr, which
  // will ignore any child EC members that don't belong to the given relids.
  // Thus, if this unique path is based on a child relation, we must pass
  // its relids.
  plan = make_unique_from_pathkeys(subplan, best_path.pathkeys, best_path.numkeys, best_path.parent.reloptkind === RELOPT_OTHER_MEMBER_REL || best_path.parent.reloptkind === RELOPT_OTHER_JOINREL || best_path.parent.reloptkind === RELOPT_OTHER_UPPER_REL ? best_path.parent.relids : null);
  copy_generic_path_info(plan, best_path);
  return plan;
}

/**
 * create_agg_plan
 *
 *   Create an Agg plan for 'best_path' and (recursively) plans
 *   for its subpaths.
 */
export function create_agg_plan(root: PlannerInfo, best_path: AggPath): Agg {
  let plan: Agg = null;
  let subplan: Plan = null;
  let tlist: List = null;
  let quals: List = null;
  // Agg can project, so no need to be terribly picky about child tlist, but
  // we do need grouping columns to be available
  subplan = create_plan_recurse(root, best_path.subpath, CP_LABEL_TLIST);
  tlist = build_path_tlist(root, best_path);
  quals = order_qual_clauses(root, best_path.qual);
  plan = make_agg(tlist, quals, best_path.aggstrategy, best_path.aggsplit, list_length(best_path.groupClause), extract_grouping_cols(best_path.groupClause, subplan.targetlist), extract_grouping_ops(best_path.groupClause), extract_grouping_collations(best_path.groupClause, subplan.targetlist), null, null, best_path.numGroups, Number(best_path.transitionSpace), subplan);
  copy_generic_path_info(plan, best_path);
  return plan;
}

/**
 * Given a groupclause for a collection of grouping sets, produce the
 * corresponding groupColIdx.
 *
 * root->grouping_map maps the tleSortGroupRef to the actual column position in
 * the input tuple. So we get the ref from the entries in the groupclause and
 * look them up there.
 */
export function remap_groupColIdx(root: PlannerInfo, groupClause: List): Arr<AttrNumber> {
  const grouping_map: Arr<AttrNumber> = root.grouping_map;
  let new_grpColIdx: Arr<AttrNumber> = null;
  let lc: ListCell = null;
  let i: number = 0;
  new_grpColIdx = numbers(Int16Array, list_length(groupClause));
  i = 0;
  for (let lc__state = { l: groupClause, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const clause: SortGroupClause = lc.ptr_value;
    new_grpColIdx[i++] = grouping_map[clause.tleSortGroupRef];
  }
  return new_grpColIdx;
}

/**
 * create_groupingsets_plan
 *   Create a plan for 'best_path' and (recursively) plans
 *   for its subpaths.
 *
 *   What we emit is an Agg plan with some vestigial Agg and Sort nodes
 *   hanging off the side.  The top Agg implements the last grouping set
 *   specified in the GroupingSetsPath, and any additional grouping sets
 *   each give rise to a subsidiary Agg and Sort node in the top Agg's
 *   "chain" list.  These nodes don't participate in the plan directly,
 *   but they are a convenient way to represent the required data for
 *   the extra steps.
 *
 *   Returns a Plan node.
 */
export function create_groupingsets_plan(root: PlannerInfo, best_path: GroupingSetsPath): Plan {
  let plan: Agg = null;
  let subplan: Plan = null;
  const rollups: List = best_path.rollups;
  let grouping_map: Arr<AttrNumber> = null;
  let maxref: number = 0;
  let chain: List = null;
  let lc: ListCell = null;
  // Shouldn't get here without grouping sets
  // Agg can project, so no need to be terribly picky about child tlist, but
  // we do need grouping columns to be available
  subplan = create_plan_recurse(root, best_path.subpath, CP_LABEL_TLIST);
  // Compute the mapping from tleSortGroupRef to column index in the child's
  // tlist.  First, identify max SortGroupRef in groupClause, for array
  // sizing.
  maxref = 0;
  for (let lc__state = { l: root.processed_groupClause, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const gc: SortGroupClause = lc.ptr_value;
    if (gc.tleSortGroupRef > maxref >>> 0) {
      maxref = gc.tleSortGroupRef | 0;
    }
  }
  grouping_map = numbers(Int16Array, maxref + 1);
  // Now look up the column numbers in the child's tlist
  for (let lc__state = { l: root.processed_groupClause, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const gc: SortGroupClause = lc.ptr_value;
    const tle: TargetEntry = get_sortgroupclause_tle(gc, subplan.targetlist);
    grouping_map[gc.tleSortGroupRef] = tle.resno;
  }
  // During setrefs.c, we'll need the grouping_map to fix up the cols lists
  // in GroupingFunc nodes.  Save it for setrefs.c to use.
  root.grouping_map = grouping_map;
  // Generate the side nodes that describe the other sort and group
  // operations besides the top one.  Note that we don't worry about putting
  // accurate cost estimates in the side nodes; only the topmost Agg node's
  // costs will be shown by EXPLAIN.
  chain = null;
  if (list_length(rollups) > 1) {
    let is_first_sort: boolean = list_nth_cell(rollups, 0).ptr_value.is_hashed;
    for (let lc__state = for_each_from_setup(rollups, 1); lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const rollup: RollupData = lc.ptr_value;
      let new_grpColIdx: Arr<AttrNumber> = null;
      let sort_plan: Plan = null;
      let agg_plan: Plan = null;
      let strat: AggStrategy = 0;
      new_grpColIdx = remap_groupColIdx(root, rollup.groupClause);
      if (!rollup.is_hashed && !is_first_sort) {
        sort_plan = make_sort_from_groupcols(rollup.groupClause, new_grpColIdx, subplan);
      }
      if (!rollup.is_hashed) {
        is_first_sort = false;
      }
      if (rollup.is_hashed) {
        strat = AGG_HASHED;
      } else if (list_nth_cell(rollup.gsets, 0).ptr_value === null) {
        strat = AGG_PLAIN;
      } else {
        strat = AGG_SORTED;
      }
      agg_plan = make_agg(null, null, strat, AGGSPLIT_SIMPLE, list_length(list_nth_cell(rollup.gsets, 0).ptr_value), new_grpColIdx, extract_grouping_ops(rollup.groupClause), extract_grouping_collations(rollup.groupClause, subplan.targetlist), rollup.gsets, null, rollup.numGroups, Number(best_path.transitionSpace), sort_plan);
      // Remove stuff we don't need to avoid bloating debug output.
      if (sort_plan) {
        sort_plan.targetlist = null;
        sort_plan.lefttree = null;
      }
      chain = lappend(chain, agg_plan);
    }
  }
  {
    // Now make the real Agg node
    const rollup: RollupData = list_nth_cell(rollups, 0).ptr_value;
    let top_grpColIdx: Arr<AttrNumber> = null;
    let numGroupCols: number = 0;
    top_grpColIdx = remap_groupColIdx(root, rollup.groupClause);
    numGroupCols = list_length(list_nth_cell(rollup.gsets, 0).ptr_value);
    plan = make_agg(build_path_tlist(root, best_path), best_path.qual, best_path.aggstrategy, AGGSPLIT_SIMPLE, numGroupCols, top_grpColIdx, extract_grouping_ops(rollup.groupClause), extract_grouping_collations(rollup.groupClause, subplan.targetlist), rollup.gsets, chain, rollup.numGroups, Number(best_path.transitionSpace), subplan);
    // Copy cost data from Path to Plan
    copy_generic_path_info(plan, best_path);
  }
  return plan;
}

/**
 * create_minmaxagg_plan
 *
 *   Create a Result plan for 'best_path' and (recursively) plans
 *   for its subpaths.
 */
export function create_minmaxagg_plan(root: PlannerInfo, best_path: MinMaxAggPath): Result {
  let plan: Result = null;
  let tlist: List = null;
  let lc: ListCell = null;
  // Prepare an InitPlan for each aggregate's subquery.
  for (let lc__state = { l: best_path.mmaggregates, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const mminfo: MinMaxAggInfo = lc.ptr_value;
    const subroot: PlannerInfo = mminfo.subroot;
    const subparse: Query = subroot.parse;
    let plan: Plan = null;
    // Generate the plan for the subquery. We already have a Path, but we
    // have to convert it to a Plan and attach a LIMIT node above it.
    // Since we are entering a different planner context (subroot),
    // recurse to create_plan not create_plan_recurse.
    plan = create_plan(subroot, mminfo.path);
    plan = make_limit(plan, subparse.limitOffset, subparse.limitCount, subparse.limitOption, 0, null, null, null);
    // Must apply correct cost/width data to Limit node
    plan.disabled_nodes = mminfo.path.disabled_nodes;
    plan.startup_cost = mminfo.path.startup_cost;
    plan.total_cost = mminfo.pathcost;
    plan.plan_rows = 1;
    plan.plan_width = mminfo.path.pathtarget.width;
    plan.parallel_aware = false;
    plan.parallel_safe = mminfo.path.parallel_safe;
    // Convert the plan into an InitPlan in the outer query.
    SS_make_initplan_from_plan(root, subroot, plan, mminfo.param);
  }
  // Generate the output plan --- basically just a Result
  tlist = build_path_tlist(root, best_path);
  plan = make_one_row_result(tlist, best_path.quals as any as Node, best_path.parent);
  plan.result_type = RESULT_TYPE_MINMAX;
  copy_generic_path_info(plan, best_path);
  // During setrefs.c, we'll need to replace references to the Agg nodes
  // with InitPlan output params.  (We can't just do that locally in the
  // MinMaxAgg node, because path nodes above here may have Agg references
  // as well.)  Save the mmaggregates list to tell setrefs.c to do that.
  root.minmax_aggs = best_path.mmaggregates;
  return plan;
}

/**
 * create_windowagg_plan
 *
 *   Create a WindowAgg plan for 'best_path' and (recursively) plans
 *   for its subpaths.
 */
export function create_windowagg_plan(root: PlannerInfo, best_path: WindowAggPath): WindowAgg {
  let plan: WindowAgg = null;
  const wc: WindowClause = best_path.winclause;
  const numPart: number = list_length(wc.partitionClause);
  const numOrder: number = list_length(wc.orderClause);
  let subplan: Plan = null;
  let tlist: List = null;
  let partNumCols: number = 0;
  let partColIdx: Arr<AttrNumber> = null;
  let partOperators: Arr<Oid> = null;
  let partCollations: Arr<Oid> = null;
  let ordNumCols: number = 0;
  let ordColIdx: Arr<AttrNumber> = null;
  let ordOperators: Arr<Oid> = null;
  let ordCollations: Arr<Oid> = null;
  let lc: ListCell = null;
  // Choice of tlist here is motivated by the fact that WindowAgg will be
  // storing the input rows of window frames in a tuplestore; it therefore
  // behooves us to request a small tlist to avoid wasting space. We do of
  // course need grouping columns to be available.
  subplan = create_plan_recurse(root, best_path.subpath, CP_LABEL_TLIST | CP_SMALL_TLIST);
  tlist = build_path_tlist(root, best_path);
  // Convert SortGroupClause lists into arrays of attr indexes and equality
  // operators, as wanted by executor.
  partColIdx = numbers(Int16Array, numPart);
  partOperators = numbers(Uint32Array, numPart);
  partCollations = numbers(Uint32Array, numPart);
  partNumCols = 0;
  for (let lc__state = { l: wc.partitionClause, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const sgc: SortGroupClause = lc.ptr_value;
    const tle: TargetEntry = get_sortgroupclause_tle(sgc, subplan.targetlist);
    partColIdx[partNumCols] = tle.resno;
    partOperators[partNumCols] = sgc.eqop;
    partCollations[partNumCols] = exprCollation(tle.expr as any as Node);
    partNumCols++;
  }
  ordColIdx = numbers(Int16Array, numOrder);
  ordOperators = numbers(Uint32Array, numOrder);
  ordCollations = numbers(Uint32Array, numOrder);
  ordNumCols = 0;
  for (let lc__state = { l: wc.orderClause, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const sgc: SortGroupClause = lc.ptr_value;
    const tle: TargetEntry = get_sortgroupclause_tle(sgc, subplan.targetlist);
    ordColIdx[ordNumCols] = tle.resno;
    ordOperators[ordNumCols] = sgc.eqop;
    ordCollations[ordNumCols] = exprCollation(tle.expr as any as Node);
    ordNumCols++;
  }
  // And finally we can make the WindowAgg node
  plan = make_windowagg(tlist, wc, partNumCols, partColIdx, partOperators, partCollations, ordNumCols, ordColIdx, ordOperators, ordCollations, best_path.runCondition, best_path.qual, best_path.topwindow, subplan);
  copy_generic_path_info(plan, best_path);
  return plan;
}

/**
 * create_setop_plan
 *
 *   Create a SetOp plan for 'best_path' and (recursively) plans
 *   for its subpaths.
 */
export function create_setop_plan(root: PlannerInfo, best_path: SetOpPath, flags: number): SetOp {
  let plan: SetOp = null;
  const tlist: List = build_path_tlist(root, best_path);
  let leftplan: Plan = null;
  let rightplan: Plan = null;
  // SetOp doesn't project, so tlist requirements pass through; moreover we
  // need grouping columns to be labeled.
  leftplan = create_plan_recurse(root, best_path.leftpath, flags | CP_LABEL_TLIST);
  rightplan = create_plan_recurse(root, best_path.rightpath, flags | CP_LABEL_TLIST);
  plan = make_setop(best_path.cmd, best_path.strategy, tlist, leftplan, rightplan, best_path.groupList, best_path.numGroups);
  copy_generic_path_info(plan, best_path);
  return plan;
}

/**
 * create_recursiveunion_plan
 *
 *   Create a RecursiveUnion plan for 'best_path' and (recursively) plans
 *   for its subpaths.
 */
export function create_recursiveunion_plan(root: PlannerInfo, best_path: RecursiveUnionPath): RecursiveUnion {
  let plan: RecursiveUnion = null;
  let leftplan: Plan = null;
  let rightplan: Plan = null;
  let tlist: List = null;
  // Need both children to produce same tlist, so force it
  leftplan = create_plan_recurse(root, best_path.leftpath, CP_EXACT_TLIST);
  rightplan = create_plan_recurse(root, best_path.rightpath, CP_EXACT_TLIST);
  tlist = build_path_tlist(root, best_path);
  plan = make_recursive_union(tlist, leftplan, rightplan, best_path.wtParam, best_path.distinctList, best_path.numGroups);
  copy_generic_path_info(plan, best_path);
  return plan;
}

/**
 * create_lockrows_plan
 *
 *   Create a LockRows plan for 'best_path' and (recursively) plans
 *   for its subpaths.
 */
export function create_lockrows_plan(root: PlannerInfo, best_path: LockRowsPath, flags: number): LockRows {
  let plan: LockRows = null;
  let subplan: Plan = null;
  // LockRows doesn't project, so tlist requirements pass through
  subplan = create_plan_recurse(root, best_path.subpath, flags);
  plan = make_lockrows(subplan, best_path.rowMarks, best_path.epqParam);
  copy_generic_path_info(plan, best_path);
  return plan;
}

/**
 * create_modifytable_plan
 *   Create a ModifyTable plan for 'best_path'.
 *
 *   Returns a Plan node.
 */
export function create_modifytable_plan(root: PlannerInfo, best_path: ModifyTablePath): ModifyTable {
  let plan: ModifyTable = null;
  const subpath: Path = best_path.subpath;
  let subplan: Plan = null;
  // Subplan must produce exactly the specified tlist
  subplan = create_plan_recurse(root, subpath, CP_EXACT_TLIST);
  // Transfer resname/resjunk labeling, too, to keep executor happy
  apply_tlist_labeling(subplan.targetlist, root.processed_tlist);
  plan = make_modifytable(root, subplan, best_path.operation, best_path.canSetTag, best_path.nominalRelation, best_path.rootRelation, best_path.resultRelations, best_path.updateColnosLists, best_path.withCheckOptionLists, best_path.returningLists, best_path.rowMarks, best_path.onconflict, best_path.mergeActionLists, best_path.mergeJoinConditions, best_path.epqParam);
  copy_generic_path_info(plan, best_path);
  return plan;
}

/**
 * create_limit_plan
 *
 *   Create a Limit plan for 'best_path' and (recursively) plans
 *   for its subpaths.
 */
export function create_limit_plan(root: PlannerInfo, best_path: LimitPath, flags: number): Limit {
  let plan: Limit = null;
  let subplan: Plan = null;
  let numUniqkeys: number = 0;
  let uniqColIdx: Arr<AttrNumber> = null;
  let uniqOperators: Arr<Oid> = null;
  let uniqCollations: Arr<Oid> = null;
  // Limit doesn't project, so tlist requirements pass through
  subplan = create_plan_recurse(root, best_path.subpath, flags);
  // Extract information necessary for comparing rows for WITH TIES.
  if (best_path.limitOption === LIMIT_OPTION_WITH_TIES) {
    const parse: Query = root.parse;
    let l: ListCell = null;
    numUniqkeys = list_length(parse.sortClause);
    uniqColIdx = numbers(Int16Array, numUniqkeys);
    uniqOperators = numbers(Uint32Array, numUniqkeys);
    uniqCollations = numbers(Uint32Array, numUniqkeys);
    numUniqkeys = 0;
    for (let l__state = { l: parse.sortClause, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const sortcl: SortGroupClause = l.ptr_value;
      const tle: TargetEntry = get_sortgroupclause_tle(sortcl, parse.targetList);
      uniqColIdx[numUniqkeys] = tle.resno;
      uniqOperators[numUniqkeys] = sortcl.eqop;
      uniqCollations[numUniqkeys] = exprCollation(tle.expr as any as Node);
      numUniqkeys++;
    }
  }
  plan = make_limit(subplan, best_path.limitOffset, best_path.limitCount, best_path.limitOption, numUniqkeys, uniqColIdx, uniqOperators, uniqCollations);
  copy_generic_path_info(plan, best_path);
  return plan;
}

// BASE-RELATION SCAN METHODS

/**
 * create_seqscan_plan
 *  Returns a seqscan plan for the base relation scanned by 'best_path'
 *  with restriction clauses 'scan_clauses' and targetlist 'tlist'.
 */
export function create_seqscan_plan(root: PlannerInfo, best_path: Path, tlist: List, scan_clauses: List): SeqScan {
  let scan_plan: SeqScan = null;
  const scan_relid: Index = best_path.parent.relid;
  // it should be a base rel...
  // Sort clauses into best execution order
  scan_clauses = order_qual_clauses(root, scan_clauses);
  // Reduce RestrictInfo list to bare expressions; ignore pseudoconstants
  scan_clauses = extract_actual_clauses(scan_clauses, false);
  // Replace any outer-relation variables with nestloop params
  if (best_path.param_info) {
    scan_clauses = replace_nestloop_params(root, scan_clauses as any as Node) as any as List;
  }
  scan_plan = make_seqscan(tlist, scan_clauses, scan_relid);
  copy_generic_path_info(scan_plan, best_path);
  return scan_plan;
}

/**
 * create_samplescan_plan
 *  Returns a samplescan plan for the base relation scanned by 'best_path'
 *  with restriction clauses 'scan_clauses' and targetlist 'tlist'.
 */
export function create_samplescan_plan(root: PlannerInfo, best_path: Path, tlist: List, scan_clauses: List): SampleScan {
  let scan_plan: SampleScan = null;
  const scan_relid: Index = best_path.parent.relid;
  let rte: RangeTblEntry = null;
  let tsc: TableSampleClause = null;
  // it should be a base rel with a tablesample clause...
  rte = root.simple_rte_array ? root.simple_rte_array[scan_relid] : list_nth(root.parse.rtable, (scan_relid - 1) >>> 0 | 0);
  tsc = rte.tablesample;
  // Sort clauses into best execution order
  scan_clauses = order_qual_clauses(root, scan_clauses);
  // Reduce RestrictInfo list to bare expressions; ignore pseudoconstants
  scan_clauses = extract_actual_clauses(scan_clauses, false);
  // Replace any outer-relation variables with nestloop params
  if (best_path.param_info) {
    scan_clauses = replace_nestloop_params(root, scan_clauses as any as Node) as any as List;
    tsc = replace_nestloop_params(root, tsc as any as Node) as any as TableSampleClause;
  }
  scan_plan = make_samplescan(tlist, scan_clauses, scan_relid, tsc);
  copy_generic_path_info(scan_plan, best_path);
  return scan_plan;
}

/**
 * create_indexscan_plan
 *   Returns an indexscan plan for the base relation scanned by 'best_path'
 *   with restriction clauses 'scan_clauses' and targetlist 'tlist'.
 *
 * We use this for both plain IndexScans and IndexOnlyScans, because the
 * qual preprocessing work is the same for both.  Note that the caller tells
 * us which to build --- we don't look at best_path->path.pathtype, because
 * create_bitmap_subplan needs to be able to override the prior decision.
 */
export function create_indexscan_plan(root: PlannerInfo, best_path: IndexPath, tlist: List, scan_clauses: List, indexonly: boolean): Scan {
  let scan_plan: Scan = null;
  const indexclauses: List = best_path.indexclauses;
  let indexorderbys: List = best_path.indexorderbys;
  const baserelid: Index = best_path.parent.relid;
  const indexinfo: IndexOptInfo = best_path.indexinfo;
  const indexoid: Oid = indexinfo.indexoid;
  let qpqual: List = null;
  const stripped_indexquals = [null] as Arr<List>;
  const fixed_indexquals = [null] as Arr<List>;
  let fixed_indexorderbys: List = null;
  let indexorderbyops: List = null;
  let l: ListCell = null;
  // it should be a base rel...
  // check the scan direction is valid
  // Extract the index qual expressions (stripped of RestrictInfos) from the
  // IndexClauses list, and prepare a copy with index Vars substituted for
  // table Vars.  (This step also does replace_nestloop_params on the
  // fixed_indexquals.)
  fix_indexqual_references(root, best_path, stripped_indexquals, fixed_indexquals);
  // Likewise fix up index attr references in the ORDER BY expressions.
  fixed_indexorderbys = fix_indexorderby_references(root, best_path);
  // The qpqual list must contain all restrictions not automatically handled
  // by the index, other than pseudoconstant clauses which will be handled
  // by a separate gating plan node.  All the predicates in the indexquals
  // will be checked (either by the index itself, or by nodeIndexscan.c),
  // but if there are any "special" operators involved then they must be
  // included in qpqual.  The upshot is that qpqual must contain
  // scan_clauses minus whatever appears in indexquals.
  //
  // is_redundant_with_indexclauses() detects cases where a scan clause is
  // present in the indexclauses list or is generated from the same
  // EquivalenceClass as some indexclause, and is therefore redundant with
  // it, though not equal.  (The latter happens when indxpath.c prefers a
  // different derived equality than what generate_join_implied_equalities
  // picked for a parameterized scan's ppi_clauses.)  Note that it will not
  // match to lossy index clauses, which is critical because we have to
  // include the original clause in qpqual in that case.
  //
  // In some situations (particularly with OR'd index conditions) we may
  // have scan_clauses that are not equal to, but are logically implied by,
  // the index quals; so we also try a predicate_implied_by() check to see
  // if we can discard quals that way.  (predicate_implied_by assumes its
  // first input contains only immutable functions, so we have to check
  // that.)
  //
  // Note: if you change this bit of code you should also look at
  // extract_nonindex_conditions() in costsize.c.
  qpqual = null;
  for (let l__state = { l: scan_clauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rinfo: RestrictInfo = l.ptr_value;
    if (rinfo.pseudoconstant) {
      continue;
    }
    // we may drop pseudoconstants here
    if (is_redundant_with_indexclauses(rinfo, indexclauses)) {
      continue;
    }
    // dup or derived from same EquivalenceClass
    if (!contain_mutable_functions(rinfo.clause as any as Node) && predicate_implied_by(list_make1_impl(T_List, list_make_ptr_cell(rinfo.clause)), stripped_indexquals[0], false)) {
      continue;
    }
    // provably implied by indexquals
    qpqual = lappend(qpqual, rinfo);
  }
  // Sort clauses into best execution order
  qpqual = order_qual_clauses(root, qpqual);
  // Reduce RestrictInfo list to bare expressions; ignore pseudoconstants
  qpqual = extract_actual_clauses(qpqual, false);
  // We have to replace any outer-relation variables with nestloop params in
  // the indexqualorig, qpqual, and indexorderbyorig expressions.  A bit
  // annoying to have to do this separately from the processing in
  // fix_indexqual_references --- rethink this when generalizing the inner
  // indexscan support.  But note we can't really do this earlier because
  // it'd break the comparisons to predicates above ... (or would it?  Those
  // wouldn't have outer refs)
  if (best_path.param_info) {
    stripped_indexquals[0] = replace_nestloop_params(root, stripped_indexquals[0] as any as Node) as any as List;
    qpqual = replace_nestloop_params(root, qpqual as any as Node) as any as List;
    indexorderbys = replace_nestloop_params(root, indexorderbys as any as Node) as any as List;
  }
  // If there are ORDER BY expressions, look up the sort operators for their
  // result datatypes.
  if (indexorderbys) {
    let pathkeyCell: ListCell = null;
    let exprCell: ListCell = null;
    // PathKey contains OID of the btree opfamily we're sorting by, but
    // that's not quite enough because we need the expression's datatype
    // to look up the sort operator in the operator family.
    for (let pathkeyCell__state = { l1: best_path.pathkeys, l2: indexorderbys, i: 0 } as ForBothState; (pathkeyCell = pathkeyCell__state.l1 !== null && pathkeyCell__state.i < pathkeyCell__state.l1.length ? ListCell.at(pathkeyCell__state.l1.elements, pathkeyCell__state.i) : null, exprCell = pathkeyCell__state.l2 !== null && pathkeyCell__state.i < pathkeyCell__state.l2.length ? ListCell.at(pathkeyCell__state.l2.elements, pathkeyCell__state.i) : null, pathkeyCell !== null && exprCell !== null); pathkeyCell__state.i++) {
      const pathkey: PathKey = pathkeyCell.ptr_value;
      const expr: Node = exprCell.ptr_value;
      const exprtype: Oid = exprType(expr);
      let sortop: Oid = 0;
      // Get sort operator from opfamily
      sortop = get_opfamily_member_for_cmptype(pathkey.pk_opfamily, exprtype, exprtype, pathkey.pk_cmptype);
      if (sortop === 0) {
        throw elog(21, $c, 3011, 'create_indexscan_plan')("missing operator %d(%u,%u) in opfamily %u", pathkey.pk_cmptype, exprtype, exprtype, pathkey.pk_opfamily);
      }
      indexorderbyops = lappend_oid(indexorderbyops, sortop);
    }
  }
  // For an index-only scan, we must mark indextlist entries as resjunk if
  // they are columns that the index AM can't return; this cues setrefs.c to
  // not generate references to those columns.
  if (indexonly) {
    let i: number = 0;
    for (let l__state = { l: indexinfo.indextlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const indextle: TargetEntry = l.ptr_value;
      indextle.resjunk = !indexinfo.canreturn[i];
      i++;
    }
  }
  // Finally ready to build the plan node
  if (indexonly) {
    scan_plan = make_indexonlyscan(tlist, qpqual, baserelid, indexoid, fixed_indexquals[0], stripped_indexquals[0], fixed_indexorderbys, indexinfo.indextlist, best_path.indexscandir);
  } else {
    scan_plan = make_indexscan(tlist, qpqual, baserelid, indexoid, fixed_indexquals[0], stripped_indexquals[0], fixed_indexorderbys, indexorderbys, indexorderbyops, best_path.indexscandir);
  }
  copy_generic_path_info(scan_plan, best_path);
  return scan_plan;
}

/**
 * create_bitmap_scan_plan
 *   Returns a bitmap scan plan for the base relation scanned by 'best_path'
 *   with restriction clauses 'scan_clauses' and targetlist 'tlist'.
 */
export function create_bitmap_scan_plan(root: PlannerInfo, best_path: BitmapHeapPath, tlist: List, scan_clauses: List): BitmapHeapScan {
  const baserelid: Index = best_path.parent.relid;
  let bitmapqualplan: Plan = null;
  const bitmapqualorig = [null] as Arr<List>;
  const indexquals = [null] as Arr<List>;
  const indexECs = [null] as Arr<List>;
  let qpqual: List = null;
  let l: ListCell = null;
  let scan_plan: BitmapHeapScan = null;
  // it should be a base rel...
  // Process the bitmapqual tree into a Plan tree and qual lists
  bitmapqualplan = create_bitmap_subplan(root, best_path.bitmapqual, bitmapqualorig, indexquals, indexECs);
  if (best_path.parallel_aware) {
    bitmap_subplan_mark_shared(bitmapqualplan);
  }
  // The qpqual list must contain all restrictions not automatically handled
  // by the index, other than pseudoconstant clauses which will be handled
  // by a separate gating plan node.  All the predicates in the indexquals
  // will be checked (either by the index itself, or by
  // nodeBitmapHeapscan.c), but if there are any "special" operators
  // involved then they must be added to qpqual.  The upshot is that qpqual
  // must contain scan_clauses minus whatever appears in indexquals.
  //
  // This loop is similar to the comparable code in create_indexscan_plan(),
  // but with some differences because it has to compare the scan clauses to
  // stripped (no RestrictInfos) indexquals.  See comments there for more
  // info.
  //
  // In normal cases simple equal() checks will be enough to spot duplicate
  // clauses, so we try that first.  We next see if the scan clause is
  // redundant with any top-level indexqual by virtue of being generated
  // from the same EC.  After that, try predicate_implied_by().
  //
  // Unlike create_indexscan_plan(), the predicate_implied_by() test here is
  // useful for getting rid of qpquals that are implied by index predicates,
  // because the predicate conditions are included in the "indexquals"
  // returned by create_bitmap_subplan().  Bitmap scans have to do it that
  // way because predicate conditions need to be rechecked if the scan
  // becomes lossy, so they have to be included in bitmapqualorig.
  qpqual = null;
  for (let l__state = { l: scan_clauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rinfo: RestrictInfo = l.ptr_value;
    const clause: Node = rinfo.clause as any as Node;
    if (rinfo.pseudoconstant) {
      continue;
    }
    // we may drop pseudoconstants here
    if (list_member(indexquals[0], clause)) {
      continue;
    }
    // simple duplicate
    if (rinfo.parent_ec !== null && list_member_ptr(indexECs[0], rinfo.parent_ec)) {
      continue;
    }
    // derived from same EquivalenceClass
    if (!contain_mutable_functions(clause) && predicate_implied_by(list_make1_impl(T_List, list_make_ptr_cell(clause)), indexquals[0], false)) {
      continue;
    }
    // provably implied by indexquals
    qpqual = lappend(qpqual, rinfo);
  }
  // Sort clauses into best execution order
  qpqual = order_qual_clauses(root, qpqual);
  // Reduce RestrictInfo list to bare expressions; ignore pseudoconstants
  qpqual = extract_actual_clauses(qpqual, false);
  // When dealing with special operators, we will at this point have
  // duplicate clauses in qpqual and bitmapqualorig.  We may as well drop
  // 'em from bitmapqualorig, since there's no point in making the tests
  // twice.
  bitmapqualorig[0] = list_difference_ptr(bitmapqualorig[0], qpqual);
  // We have to replace any outer-relation variables with nestloop params in
  // the qpqual and bitmapqualorig expressions.  (This was already done for
  // expressions attached to plan nodes in the bitmapqualplan tree.)
  if (best_path.param_info) {
    qpqual = replace_nestloop_params(root, qpqual as any as Node) as any as List;
    bitmapqualorig[0] = replace_nestloop_params(root, bitmapqualorig[0] as any as Node) as any as List;
  }
  // Finally ready to build the plan node
  scan_plan = make_bitmap_heapscan(tlist, qpqual, bitmapqualplan, bitmapqualorig[0], baserelid);
  copy_generic_path_info(scan_plan, best_path);
  return scan_plan;
}

/**
 * Given a bitmapqual tree, generate the Plan tree that implements it
 *
 * As byproducts, we also return in *qual and *indexqual the qual lists
 * (in implicit-AND form, without RestrictInfos) describing the original index
 * conditions and the generated indexqual conditions.  (These are the same in
 * simple cases, but when special index operators are involved, the former
 * list includes the special conditions while the latter includes the actual
 * indexable conditions derived from them.)  Both lists include partial-index
 * predicates, because we have to recheck predicates as well as index
 * conditions if the bitmap scan becomes lossy.
 *
 * In addition, we return a list of EquivalenceClass pointers for all the
 * top-level indexquals that were possibly-redundantly derived from ECs.
 * This allows removal of scan_clauses that are redundant with such quals.
 * (We do not attempt to detect such redundancies for quals that are within
 * OR subtrees.  This could be done in a less hacky way if we returned the
 * indexquals in RestrictInfo form, but that would be slower and still pretty
 * messy, since we'd have to build new RestrictInfos in many cases.)
 */
export function create_bitmap_subplan(root: PlannerInfo, bitmapqual: Path, qual: Arr<List>, indexqual: Arr<List>, indexECs: Arr<List>): Plan {
  let plan: Plan = null;
  if ((bitmapqual as any as Node).type === T_BitmapAndPath) {
    const apath: BitmapAndPath = bitmapqual as any as BitmapAndPath;
    let subplans: List = null;
    let subquals: List = null;
    let subindexquals: List = null;
    let subindexECs: List = null;
    let l: ListCell = null;
    // There may well be redundant quals among the subplans, since a
    // top-level WHERE qual might have gotten used to form several
    // different index quals.  We don't try exceedingly hard to eliminate
    // redundancies, but we do eliminate obvious duplicates by using
    // list_concat_unique.
    for (let l__state = { l: apath.bitmapquals, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      let subplan: Plan = null;
      const subqual = [null] as Arr<List>;
      const subindexqual = [null] as Arr<List>;
      const subindexEC = [null] as Arr<List>;
      subplan = create_bitmap_subplan(root, l.ptr_value, subqual, subindexqual, subindexEC);
      subplans = lappend(subplans, subplan);
      subquals = list_concat_unique(subquals, subqual[0]);
      subindexquals = list_concat_unique(subindexquals, subindexqual[0]);
      // Duplicates in indexECs aren't worth getting rid of
      subindexECs = list_concat(subindexECs, subindexEC[0]);
    }
    plan = make_bitmap_and(subplans);
    plan.startup_cost = apath.startup_cost;
    plan.total_cost = apath.total_cost;
    plan.plan_rows = clamp_row_est(apath.bitmapselectivity * apath.parent.tuples);
    plan.plan_width = 0; // meaningless
    plan.parallel_aware = false;
    plan.parallel_safe = apath.parallel_safe;
    qual[0] = subquals;
    indexqual[0] = subindexquals;
    indexECs[0] = subindexECs;
  } else if ((bitmapqual as any as Node).type === T_BitmapOrPath) {
    const opath: BitmapOrPath = bitmapqual as any as BitmapOrPath;
    let subplans: List = null;
    let subquals: List = null;
    let subindexquals: List = null;
    let const_true_subqual: boolean = false;
    let const_true_subindexqual: boolean = false;
    let l: ListCell = null;
    // Here, we only detect qual-free subplans.  A qual-free subplan would
    // cause us to generate "... OR true ..."  which we may as well reduce
    // to just "true".  We do not try to eliminate redundant subclauses
    // because (a) it's not as likely as in the AND case, and (b) we might
    // well be working with hundreds or even thousands of OR conditions,
    // perhaps from a long IN list.  The performance of list_append_unique
    // would be unacceptable.
    for (let l__state = { l: opath.bitmapquals, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      let subplan: Plan = null;
      const subqual = [null] as Arr<List>;
      const subindexqual = [null] as Arr<List>;
      const subindexEC = [null] as Arr<List>;
      subplan = create_bitmap_subplan(root, l.ptr_value, subqual, subindexqual, subindexEC);
      subplans = lappend(subplans, subplan);
      if (subqual[0] === null) {
        const_true_subqual = true;
      } else if (!const_true_subqual) {
        subquals = lappend(subquals, make_ands_explicit(subqual[0]));
      }
      if (subindexqual[0] === null) {
        const_true_subindexqual = true;
      } else if (!const_true_subindexqual) {
        subindexquals = lappend(subindexquals, make_ands_explicit(subindexqual[0]));
      }
    }
    // In the presence of ScalarArrayOpExpr quals, we might have built
    // BitmapOrPaths with just one subpath; don't add an OR step.
    if (list_length(subplans) === 1) {
      plan = list_nth_cell(subplans, 0).ptr_value;
    } else {
      plan = make_bitmap_or(subplans);
      plan.startup_cost = opath.startup_cost;
      plan.total_cost = opath.total_cost;
      plan.plan_rows = clamp_row_est(opath.bitmapselectivity * opath.parent.tuples);
      plan.plan_width = 0; // meaningless
      plan.parallel_aware = false;
      plan.parallel_safe = opath.parallel_safe;
    }
    // If there were constant-TRUE subquals, the OR reduces to constant
    // TRUE.  Also, avoid generating one-element ORs, which could happen
    // due to redundancy elimination or ScalarArrayOpExpr quals.
    if (const_true_subqual) {
      qual[0] = null;
    } else if (list_length(subquals) <= 1) {
      qual[0] = subquals;
    } else {
      qual[0] = list_make1_impl(T_List, list_make_ptr_cell(make_orclause(subquals)));
    }
    if (const_true_subindexqual) {
      indexqual[0] = null;
    } else if (list_length(subindexquals) <= 1) {
      indexqual[0] = subindexquals;
    } else {
      indexqual[0] = list_make1_impl(T_List, list_make_ptr_cell(make_orclause(subindexquals)));
    }
    indexECs[0] = null;
  } else if ((bitmapqual as any as Node).type === T_IndexPath) {
    const ipath: IndexPath = bitmapqual as any as IndexPath;
    let iscan: IndexScan = null;
    let subquals: List = null;
    let subindexquals: List = null;
    let subindexECs: List = null;
    let l: ListCell = null;
    // Use the regular indexscan plan build machinery...
    iscan = create_indexscan_plan(root, ipath, null, null, false) as any as IndexScan;
    // then convert to a bitmap indexscan
    plan = make_bitmap_indexscan(iscan.scanrelid, iscan.indexid, iscan.indexqual, iscan.indexqualorig);
    // and set its cost/width fields appropriately
    plan.startup_cost = 0;
    plan.total_cost = ipath.indextotalcost;
    plan.plan_rows = clamp_row_est(ipath.indexselectivity * ipath.parent.tuples);
    plan.plan_width = 0; // meaningless
    plan.parallel_aware = false;
    plan.parallel_safe = ipath.parallel_safe;
    // Extract original index clauses, actual index quals, relevant ECs
    subquals = null;
    subindexquals = null;
    subindexECs = null;
    for (let l__state = { l: ipath.indexclauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const iclause: IndexClause = l.ptr_value;
      const rinfo: RestrictInfo = iclause.rinfo;
      subquals = lappend(subquals, rinfo.clause);
      subindexquals = list_concat(subindexquals, get_actual_clauses(iclause.indexquals));
      if (rinfo.parent_ec) {
        subindexECs = lappend(subindexECs, rinfo.parent_ec);
      }
    }
    // We can add any index predicate conditions, too
    for (let l__state = { l: ipath.indexinfo.indpred, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const pred: Expr = l.ptr_value;
      // We know that the index predicate must have been implied by the
      // query condition as a whole, but it may or may not be implied by
      // the conditions that got pushed into the bitmapqual.  Avoid
      // generating redundant conditions.
      if (!predicate_implied_by(list_make1_impl(T_List, list_make_ptr_cell(pred)), subquals, false)) {
        subquals = lappend(subquals, pred);
        subindexquals = lappend(subindexquals, pred);
      }
    }
    qual[0] = subquals;
    indexqual[0] = subindexquals;
    indexECs[0] = subindexECs;
  } else {
    throw elog(21, $c, 3394, 'create_bitmap_subplan')("unrecognized node type: %d", (bitmapqual as any as Node).type);
    plan = null; // keep compiler quiet
  }
  return plan;
}

/**
 * create_tidscan_plan
 *  Returns a tidscan plan for the base relation scanned by 'best_path'
 *  with restriction clauses 'scan_clauses' and targetlist 'tlist'.
 */
export function create_tidscan_plan(root: PlannerInfo, best_path: TidPath, tlist: List, scan_clauses: List): TidScan {
  let scan_plan: TidScan = null;
  const scan_relid: Index = best_path.parent.relid;
  let tidquals: List = best_path.tidquals;
  // it should be a base rel...
  // The qpqual list must contain all restrictions not enforced by the
  // tidquals list.  Since tidquals has OR semantics, we have to be careful
  // about matching it up to scan_clauses.  It's convenient to handle the
  // single-tidqual case separately from the multiple-tidqual case.  In the
  // single-tidqual case, we look through the scan_clauses while they are
  // still in RestrictInfo form, and drop any that are redundant with the
  // tidqual.
  //
  // In normal cases simple pointer equality checks will be enough to spot
  // duplicate RestrictInfos, so we try that first.
  //
  // Another common case is that a scan_clauses entry is generated from the
  // same EquivalenceClass as some tidqual, and is therefore redundant with
  // it, though not equal.
  //
  // Unlike indexpaths, we don't bother with predicate_implied_by(); the
  // number of cases where it could win are pretty small.
  if (list_length(tidquals) === 1) {
    let qpqual: List = null;
    let l: ListCell = null;
    for (let l__state = { l: scan_clauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const rinfo: RestrictInfo = l.ptr_value;
      if (rinfo.pseudoconstant) {
        continue;
      }
      // we may drop pseudoconstants here
      if (list_member_ptr(tidquals, rinfo)) {
        continue;
      }
      // simple duplicate
      if (is_redundant_derived_clause(rinfo, tidquals)) {
        continue;
      }
      // derived from same EquivalenceClass
      qpqual = lappend(qpqual, rinfo);
    }
    scan_clauses = qpqual;
  }
  // Sort clauses into best execution order
  scan_clauses = order_qual_clauses(root, scan_clauses);
  // Reduce RestrictInfo lists to bare expressions; ignore pseudoconstants
  tidquals = extract_actual_clauses(tidquals, false);
  scan_clauses = extract_actual_clauses(scan_clauses, false);
  // If we have multiple tidquals, it's more convenient to remove duplicate
  // scan_clauses after stripping the RestrictInfos.  In this situation,
  // because the tidquals represent OR sub-clauses, they could not have come
  // from EquivalenceClasses so we don't have to worry about matching up
  // non-identical clauses.  On the other hand, because tidpath.c will have
  // extracted those sub-clauses from some OR clause and built its own list,
  // we will certainly not have pointer equality to any scan clause.  So
  // convert the tidquals list to an explicit OR clause and see if we can
  // match it via equal() to any scan clause.
  if (list_length(tidquals) > 1) {
    scan_clauses = list_difference(scan_clauses, list_make1_impl(T_List, list_make_ptr_cell(make_orclause(tidquals))));
  }
  // Replace any outer-relation variables with nestloop params
  if (best_path.param_info) {
    tidquals = replace_nestloop_params(root, tidquals as any as Node) as any as List;
    scan_clauses = replace_nestloop_params(root, scan_clauses as any as Node) as any as List;
  }
  scan_plan = make_tidscan(tlist, scan_clauses, scan_relid, tidquals);
  copy_generic_path_info(scan_plan, best_path);
  return scan_plan;
}

/**
 * create_tidrangescan_plan
 *  Returns a tidrangescan plan for the base relation scanned by 'best_path'
 *  with restriction clauses 'scan_clauses' and targetlist 'tlist'.
 */
export function create_tidrangescan_plan(root: PlannerInfo, best_path: TidRangePath, tlist: List, scan_clauses: List): TidRangeScan {
  let scan_plan: TidRangeScan = null;
  const scan_relid: Index = best_path.parent.relid;
  let tidrangequals: List = best_path.tidrangequals;
  // it should be a base rel...
  {
    // The qpqual list must contain all restrictions not enforced by the
    // tidrangequals list.  tidrangequals has AND semantics, so we can simply
    // remove any qual that appears in it.
    let qpqual: List = null;
    let l: ListCell = null;
    for (let l__state = { l: scan_clauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const rinfo: RestrictInfo = l.ptr_value;
      if (rinfo.pseudoconstant) {
        continue;
      }
      // we may drop pseudoconstants here
      if (list_member_ptr(tidrangequals, rinfo)) {
        continue;
      }
      // simple duplicate
      qpqual = lappend(qpqual, rinfo);
    }
    scan_clauses = qpqual;
  }
  // Sort clauses into best execution order
  scan_clauses = order_qual_clauses(root, scan_clauses);
  // Reduce RestrictInfo lists to bare expressions; ignore pseudoconstants
  tidrangequals = extract_actual_clauses(tidrangequals, false);
  scan_clauses = extract_actual_clauses(scan_clauses, false);
  // Replace any outer-relation variables with nestloop params
  if (best_path.param_info) {
    tidrangequals = replace_nestloop_params(root, tidrangequals as any as Node) as any as List;
    scan_clauses = replace_nestloop_params(root, scan_clauses as any as Node) as any as List;
  }
  scan_plan = make_tidrangescan(tlist, scan_clauses, scan_relid, tidrangequals);
  copy_generic_path_info(scan_plan, best_path);
  return scan_plan;
}

/**
 * create_subqueryscan_plan
 *  Returns a subqueryscan plan for the base relation scanned by 'best_path'
 *  with restriction clauses 'scan_clauses' and targetlist 'tlist'.
 */
export function create_subqueryscan_plan(root: PlannerInfo, best_path: SubqueryScanPath, tlist: List, scan_clauses: List): SubqueryScan {
  let scan_plan: SubqueryScan = null;
  const rel: RelOptInfo = best_path.parent;
  const scan_relid: Index = rel.relid;
  let subplan: Plan = null;
  // it should be a subquery base rel...
  // Recursively create Plan from Path for subquery.  Since we are entering
  // a different planner context (subroot), recurse to create_plan not
  // create_plan_recurse.
  subplan = create_plan(rel.subroot, best_path.subpath);
  // Sort clauses into best execution order
  scan_clauses = order_qual_clauses(root, scan_clauses);
  // Reduce RestrictInfo list to bare expressions; ignore pseudoconstants
  scan_clauses = extract_actual_clauses(scan_clauses, false);
  // Replace any outer-relation variables with nestloop params.
  //
  // We must provide nestloop params for both lateral references of the
  // subquery and outer vars in the scan_clauses.  It's better to assign the
  // former first, because that code path requires specific param IDs, while
  // replace_nestloop_params can adapt to the IDs assigned by
  // process_subquery_nestloop_params.  This avoids possibly duplicating
  // nestloop params when the same Var is needed for both reasons.
  if (best_path.param_info) {
    process_subquery_nestloop_params(root, rel.subplan_params);
    scan_clauses = replace_nestloop_params(root, scan_clauses as any as Node) as any as List;
  }
  scan_plan = make_subqueryscan(tlist, scan_clauses, scan_relid, subplan);
  copy_generic_path_info(scan_plan, best_path);
  return scan_plan;
}

/**
 * create_functionscan_plan
 *  Returns a functionscan plan for the base relation scanned by 'best_path'
 *  with restriction clauses 'scan_clauses' and targetlist 'tlist'.
 */
export function create_functionscan_plan(root: PlannerInfo, best_path: Path, tlist: List, scan_clauses: List): FunctionScan {
  let scan_plan: FunctionScan = null;
  const scan_relid: Index = best_path.parent.relid;
  let rte: RangeTblEntry = null;
  let functions: List = null;
  // it should be a function base rel...
  rte = root.simple_rte_array ? root.simple_rte_array[scan_relid] : list_nth(root.parse.rtable, (scan_relid - 1) >>> 0 | 0);
  functions = rte.functions;
  // Sort clauses into best execution order
  scan_clauses = order_qual_clauses(root, scan_clauses);
  // Reduce RestrictInfo list to bare expressions; ignore pseudoconstants
  scan_clauses = extract_actual_clauses(scan_clauses, false);
  // Replace any outer-relation variables with nestloop params
  if (best_path.param_info) {
    scan_clauses = replace_nestloop_params(root, scan_clauses as any as Node) as any as List;
    // The function expressions could contain nestloop params, too
    functions = replace_nestloop_params(root, functions as any as Node) as any as List;
  }
  scan_plan = make_functionscan(tlist, scan_clauses, scan_relid, functions, rte.funcordinality);
  copy_generic_path_info(scan_plan, best_path);
  return scan_plan;
}

/**
 * create_tablefuncscan_plan
 *  Returns a tablefuncscan plan for the base relation scanned by 'best_path'
 *  with restriction clauses 'scan_clauses' and targetlist 'tlist'.
 */
export function create_tablefuncscan_plan(root: PlannerInfo, best_path: Path, tlist: List, scan_clauses: List): TableFuncScan {
  let scan_plan: TableFuncScan = null;
  const scan_relid: Index = best_path.parent.relid;
  let rte: RangeTblEntry = null;
  let tablefunc: TableFunc = null;
  // it should be a function base rel...
  rte = root.simple_rte_array ? root.simple_rte_array[scan_relid] : list_nth(root.parse.rtable, (scan_relid - 1) >>> 0 | 0);
  tablefunc = rte.tablefunc;
  // Sort clauses into best execution order
  scan_clauses = order_qual_clauses(root, scan_clauses);
  // Reduce RestrictInfo list to bare expressions; ignore pseudoconstants
  scan_clauses = extract_actual_clauses(scan_clauses, false);
  // Replace any outer-relation variables with nestloop params
  if (best_path.param_info) {
    scan_clauses = replace_nestloop_params(root, scan_clauses as any as Node) as any as List;
    // The function expressions could contain nestloop params, too
    tablefunc = replace_nestloop_params(root, tablefunc as any as Node) as any as TableFunc;
  }
  scan_plan = make_tablefuncscan(tlist, scan_clauses, scan_relid, tablefunc);
  copy_generic_path_info(scan_plan, best_path);
  return scan_plan;
}

/**
 * create_valuesscan_plan
 *  Returns a valuesscan plan for the base relation scanned by 'best_path'
 *  with restriction clauses 'scan_clauses' and targetlist 'tlist'.
 */
export function create_valuesscan_plan(root: PlannerInfo, best_path: Path, tlist: List, scan_clauses: List): ValuesScan {
  let scan_plan: ValuesScan = null;
  const scan_relid: Index = best_path.parent.relid;
  let rte: RangeTblEntry = null;
  let values_lists: List = null;
  // it should be a values base rel...
  rte = root.simple_rte_array ? root.simple_rte_array[scan_relid] : list_nth(root.parse.rtable, (scan_relid - 1) >>> 0 | 0);
  values_lists = rte.values_lists;
  // Sort clauses into best execution order
  scan_clauses = order_qual_clauses(root, scan_clauses);
  // Reduce RestrictInfo list to bare expressions; ignore pseudoconstants
  scan_clauses = extract_actual_clauses(scan_clauses, false);
  // Replace any outer-relation variables with nestloop params
  if (best_path.param_info) {
    scan_clauses = replace_nestloop_params(root, scan_clauses as any as Node) as any as List;
    // The values lists could contain nestloop params, too
    values_lists = replace_nestloop_params(root, values_lists as any as Node) as any as List;
  }
  scan_plan = make_valuesscan(tlist, scan_clauses, scan_relid, values_lists);
  copy_generic_path_info(scan_plan, best_path);
  return scan_plan;
}

/**
 * create_ctescan_plan
 *  Returns a ctescan plan for the base relation scanned by 'best_path'
 *  with restriction clauses 'scan_clauses' and targetlist 'tlist'.
 */
export function create_ctescan_plan(root: PlannerInfo, best_path: Path, tlist: List, scan_clauses: List): CteScan {
  let scan_plan: CteScan = null;
  const scan_relid: Index = best_path.parent.relid;
  let rte: RangeTblEntry = null;
  let ctesplan: SubPlan = null;
  let plan_id: number = 0;
  let cte_param_id: number = 0;
  let cteroot: PlannerInfo = null;
  let levelsup: Index = 0;
  let ndx: number = 0;
  let lc: ListCell = null;
  rte = root.simple_rte_array ? root.simple_rte_array[scan_relid] : list_nth(root.parse.rtable, (scan_relid - 1) >>> 0 | 0);
  // Find the referenced CTE, and locate the SubPlan previously made for it.
  levelsup = rte.ctelevelsup;
  cteroot = root;
  while (levelsup-- > 0) {
    cteroot = cteroot.parent_root;
    if (cteroot === null) { // shouldn't happen
      throw elog(21, $c, 3786, 'create_ctescan_plan')("bad levelsup for CTE \"%s\"", rte.ctename);
    }
  }
  // Note: cte_plan_ids can be shorter than cteList, if we are still working
  // on planning the CTEs (ie, this is a side-reference from another CTE).
  // So we mustn't use forboth here.
  ndx = 0;
  for (let lc__state = { l: cteroot.parse.cteList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const cte: CommonTableExpr = lc.ptr_value;
    if (strcmp(cte.ctename, rte.ctename) === 0) {
      break;
    }
    ndx++;
  }
  if (lc === null) {
    // shouldn't happen
    throw elog(21, $c, 3804, 'create_ctescan_plan')("could not find CTE \"%s\"", rte.ctename);
  }
  if (ndx >= list_length(cteroot.cte_plan_ids)) {
    throw elog(21, $c, 3806, 'create_ctescan_plan')("could not find plan for CTE \"%s\"", rte.ctename);
  }
  plan_id = list_nth_int(cteroot.cte_plan_ids, ndx);
  if (plan_id <= 0) {
    throw elog(21, $c, 3809, 'create_ctescan_plan')("no plan was made for CTE \"%s\"", rte.ctename);
  }
  for (let lc__state = { l: cteroot.init_plans, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    ctesplan = lc.ptr_value;
    if (ctesplan.plan_id === plan_id) {
      break;
    }
  }
  if (lc === null) {
    // shouldn't happen
    throw elog(21, $c, 3817, 'create_ctescan_plan')("could not find plan for CTE \"%s\"", rte.ctename);
  }
  // We need the CTE param ID, which is the sole member of the SubPlan's
  // setParam list.
  cte_param_id = list_nth_cell(ctesplan.setParam, 0).int_value;
  // Sort clauses into best execution order
  scan_clauses = order_qual_clauses(root, scan_clauses);
  // Reduce RestrictInfo list to bare expressions; ignore pseudoconstants
  scan_clauses = extract_actual_clauses(scan_clauses, false);
  // Replace any outer-relation variables with nestloop params
  if (best_path.param_info) {
    scan_clauses = replace_nestloop_params(root, scan_clauses as any as Node) as any as List;
  }
  scan_plan = make_ctescan(tlist, scan_clauses, scan_relid, plan_id, cte_param_id);
  copy_generic_path_info(scan_plan, best_path);
  return scan_plan;
}

/**
 * create_namedtuplestorescan_plan
 *  Returns a tuplestorescan plan for the base relation scanned by
 * 'best_path' with restriction clauses 'scan_clauses' and targetlist
 * 'tlist'.
 */
export function create_namedtuplestorescan_plan(root: PlannerInfo, best_path: Path, tlist: List, scan_clauses: List): NamedTuplestoreScan {
  let scan_plan: NamedTuplestoreScan = null;
  const scan_relid: Index = best_path.parent.relid;
  let rte: RangeTblEntry = null;
  rte = root.simple_rte_array ? root.simple_rte_array[scan_relid] : list_nth(root.parse.rtable, (scan_relid - 1) >>> 0 | 0);
  // Sort clauses into best execution order
  scan_clauses = order_qual_clauses(root, scan_clauses);
  // Reduce RestrictInfo list to bare expressions; ignore pseudoconstants
  scan_clauses = extract_actual_clauses(scan_clauses, false);
  // Replace any outer-relation variables with nestloop params
  if (best_path.param_info) {
    scan_clauses = replace_nestloop_params(root, scan_clauses as any as Node) as any as List;
  }
  scan_plan = make_namedtuplestorescan(tlist, scan_clauses, scan_relid, rte.enrname);
  copy_generic_path_info(scan_plan, best_path);
  return scan_plan;
}

/**
 * create_resultscan_plan
 *  Returns a Result plan for the RTE_RESULT base relation scanned by
 * 'best_path' with restriction clauses 'scan_clauses' and targetlist
 * 'tlist'.
 */
export function create_resultscan_plan(root: PlannerInfo, best_path: Path, tlist: List, scan_clauses: List): Result {
  let scan_plan: Result = null;
  const scan_relid: Index = best_path.parent.relid;
  let rte: RangeTblEntry = null;
  rte = root.simple_rte_array ? root.simple_rte_array[scan_relid] : list_nth(root.parse.rtable, (scan_relid - 1) >>> 0 | 0);
  // Sort clauses into best execution order
  scan_clauses = order_qual_clauses(root, scan_clauses);
  // Reduce RestrictInfo list to bare expressions; ignore pseudoconstants
  scan_clauses = extract_actual_clauses(scan_clauses, false);
  // Replace any outer-relation variables with nestloop params
  if (best_path.param_info) {
    scan_clauses = replace_nestloop_params(root, scan_clauses as any as Node) as any as List;
  }
  scan_plan = make_one_row_result(tlist, scan_clauses as any as Node, best_path.parent);
  copy_generic_path_info(scan_plan, best_path);
  return scan_plan;
}

/**
 * create_worktablescan_plan
 *  Returns a worktablescan plan for the base relation scanned by 'best_path'
 *  with restriction clauses 'scan_clauses' and targetlist 'tlist'.
 */
export function create_worktablescan_plan(root: PlannerInfo, best_path: Path, tlist: List, scan_clauses: List): WorkTableScan {
  let scan_plan: WorkTableScan = null;
  const scan_relid: Index = best_path.parent.relid;
  let rte: RangeTblEntry = null;
  let levelsup: Index = 0;
  let cteroot: PlannerInfo = null;
  rte = root.simple_rte_array ? root.simple_rte_array[scan_relid] : list_nth(root.parse.rtable, (scan_relid - 1) >>> 0 | 0);
  // We need to find the worktable param ID, which is in the plan level
  // that's processing the recursive UNION, which is one level *below* where
  // the CTE comes from.
  levelsup = rte.ctelevelsup;
  if (levelsup === 0) {
    // shouldn't happen
    throw elog(21, $c, 3951, 'create_worktablescan_plan')("bad levelsup for CTE \"%s\"", rte.ctename);
  }
  levelsup = (levelsup - 1) >>> 0;
  cteroot = root;
  while (levelsup-- > 0) {
    cteroot = cteroot.parent_root;
    if (cteroot === null) { // shouldn't happen
      throw elog(21, $c, 3958, 'create_worktablescan_plan')("bad levelsup for CTE \"%s\"", rte.ctename);
    }
  }
  if (cteroot.wt_param_id < 0) {
    // shouldn't happen
    throw elog(21, $c, 3961, 'create_worktablescan_plan')("could not find param ID for CTE \"%s\"", rte.ctename);
  }
  // Sort clauses into best execution order
  scan_clauses = order_qual_clauses(root, scan_clauses);
  // Reduce RestrictInfo list to bare expressions; ignore pseudoconstants
  scan_clauses = extract_actual_clauses(scan_clauses, false);
  // Replace any outer-relation variables with nestloop params
  if (best_path.param_info) {
    scan_clauses = replace_nestloop_params(root, scan_clauses as any as Node) as any as List;
  }
  scan_plan = make_worktablescan(tlist, scan_clauses, scan_relid, cteroot.wt_param_id);
  copy_generic_path_info(scan_plan, best_path);
  return scan_plan;
}

/**
 * create_foreignscan_plan
 *  Returns a foreignscan plan for the relation scanned by 'best_path'
 *  with restriction clauses 'scan_clauses' and targetlist 'tlist'.
 */
export function create_foreignscan_plan(root: PlannerInfo, best_path: ForeignPath, tlist: List, scan_clauses: List): ForeignScan {
  let scan_plan: ForeignScan = null;
  const rel: RelOptInfo = best_path.parent;
  const scan_relid: Index = rel.relid;
  let rel_oid: Oid = InvalidOid;
  let outer_plan: Plan = null;
  // transform the child path if any
  if (best_path.fdw_outerpath) {
    outer_plan = create_plan_recurse(root, best_path.fdw_outerpath, CP_EXACT_TLIST);
  }
  // If we're scanning a base relation, fetch its OID.  (Irrelevant if
  // scanning a join relation.)
  if (scan_relid > 0) {
    let rte: RangeTblEntry = null;
    rte = root.simple_rte_array ? root.simple_rte_array[scan_relid] : list_nth(root.parse.rtable, (scan_relid - 1) >>> 0 | 0);
    rel_oid = rte.relid;
  }
  // Sort clauses into best execution order.  We do this first since the FDW
  // might have more info than we do and wish to adjust the ordering.
  scan_clauses = order_qual_clauses(root, scan_clauses);
  // Let the FDW perform its processing on the restriction clauses and
  // generate the plan node.  Note that the FDW might remove restriction
  // clauses that it intends to execute remotely, or even add more (if it
  // has selected some join clauses for remote use but also wants them
  // rechecked locally).
  scan_plan = rel.fdwroutine.GetForeignPlan(root, rel, rel_oid, best_path, tlist, scan_clauses, outer_plan);
  // Copy cost data from Path to Plan; no need to make FDW do this
  copy_generic_path_info(scan_plan, best_path);
  // Copy user OID to access as; likewise no need to make FDW do this
  scan_plan.checkAsUser = rel.userid;
  // Copy foreign server OID; likewise, no need to make FDW do this
  scan_plan.fs_server = rel.serverid;
  // Likewise, copy the relids that are represented by this foreign scan. An
  // upper rel doesn't have relids set, but it covers all the relations
  // participating in the underlying scan/join, so use root->all_query_rels.
  if (rel.reloptkind === RELOPT_UPPER_REL) {
    scan_plan.fs_relids = root.all_query_rels;
  } else {
    scan_plan.fs_relids = best_path.parent.relids;
  }
  // Join relid sets include relevant outer joins, but FDWs may need to know
  // which are the included base rels.  That's a bit tedious to get without
  // access to the plan-time data structures, so compute it here.
  scan_plan.fs_base_relids = bms_difference(scan_plan.fs_relids, root.outer_join_rels);
  // If this is a foreign join, and to make it valid to push down we had to
  // assume that the current user is the same as some user explicitly named
  // in the query, mark the finished plan as depending on the current user.
  if (rel.useridiscurrent) {
    root.glob.dependsOnRole = true;
  }
  // Replace any outer-relation variables with nestloop params in the qual,
  // fdw_exprs and fdw_recheck_quals expressions.  We do this last so that
  // the FDW doesn't have to be involved.  (Note that parts of fdw_exprs or
  // fdw_recheck_quals could have come from join clauses, so doing this
  // beforehand on the scan_clauses wouldn't work.)  We assume
  // fdw_scan_tlist contains no such variables.
  if (best_path.param_info) {
    scan_plan.qual = replace_nestloop_params(root, scan_plan.qual as any as Node) as any as List;
    scan_plan.fdw_exprs = replace_nestloop_params(root, scan_plan.fdw_exprs as any as Node) as any as List;
    scan_plan.fdw_recheck_quals = replace_nestloop_params(root, scan_plan.fdw_recheck_quals as any as Node) as any as List;
  }
  // If rel is a base relation, detect whether any system columns are
  // requested from the rel.  (If rel is a join relation, rel->relid will be
  // 0, but there can be no Var with relid 0 in the rel's targetlist or the
  // restriction clauses, so we skip this in that case.  Note that any such
  // columns in base relations that were joined are assumed to be contained
  // in fdw_scan_tlist.)  This is a bit of a kluge and might go away
  // someday, so we intentionally leave it out of the API presented to FDWs.
  scan_plan.fsSystemCol = false;
  if (scan_relid > 0) {
    const attrs_used = [null] as Arr<Bitmapset>;
    let lc: ListCell = null;
    let i: number = 0;
    // First, examine all the attributes needed for joins or final output.
    // Note: we must look at rel's targetlist, not the attr_needed data,
    // because attr_needed isn't computed for inheritance child rels.
    pull_varattnos(rel.reltarget.exprs as any as Node, scan_relid, attrs_used);
    // Add all the attributes used by restriction clauses.
    for (let lc__state = { l: rel.baserestrictinfo, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const rinfo: RestrictInfo = lc.ptr_value;
      pull_varattnos(rinfo.clause as any as Node, scan_relid, attrs_used);
    }
    // Now, are any system columns requested from rel?
    for (i = FirstLowInvalidHeapAttributeNumber + 1; i < 0; i++) {
      if (bms_is_member(i - FirstLowInvalidHeapAttributeNumber, attrs_used[0])) {
        scan_plan.fsSystemCol = true;
        break;
      }
    }
    bms_free(attrs_used[0]);
  }
  return scan_plan;
}

/**
 * create_customscan_plan
 *
 * Transform a CustomPath into a Plan.
 */
export function create_customscan_plan(root: PlannerInfo, best_path: CustomPath, tlist: List, scan_clauses: List): CustomScan {
  let cplan: CustomScan = null;
  const rel: RelOptInfo = best_path.parent;
  let custom_plans: List = null;
  let lc: ListCell = null;
  // Recursively transform child paths.
  for (let lc__state = { l: best_path.custom_paths, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const plan: Plan = create_plan_recurse(root, lc.ptr_value, CP_EXACT_TLIST);
    custom_plans = lappend(custom_plans, plan);
  }
  // Sort clauses into the best execution order, although custom-scan
  // provider can reorder them again.
  scan_clauses = order_qual_clauses(root, scan_clauses);
  // Invoke custom plan provider to create the Plan node represented by the
  // CustomPath.
  cplan = best_path.methods.PlanCustomPath(root, rel, best_path, tlist, scan_clauses, custom_plans) as any as CustomScan;
  // Copy cost data from Path to Plan; no need to make custom-plan providers
  // do this
  copy_generic_path_info(cplan, best_path);
  // Likewise, copy the relids that are represented by this custom scan
  cplan.custom_relids = best_path.parent.relids;
  // Replace any outer-relation variables with nestloop params in the qual
  // and custom_exprs expressions.  We do this last so that the custom-plan
  // provider doesn't have to be involved.  (Note that parts of custom_exprs
  // could have come from join clauses, so doing this beforehand on the
  // scan_clauses wouldn't work.)  We assume custom_scan_tlist contains no
  // such variables.
  if (best_path.param_info) {
    cplan.qual = replace_nestloop_params(root, cplan.qual as any as Node) as any as List;
    cplan.custom_exprs = replace_nestloop_params(root, cplan.custom_exprs as any as Node) as any as List;
  }
  return cplan;
}

/** JOIN METHODS */
export function create_nestloop_plan(root: PlannerInfo, best_path: NestPath): NestLoop {
  let join_plan: NestLoop = null;
  let outer_plan: Plan = null;
  let inner_plan: Plan = null;
  let outerrelids: Bitmapset = null;
  let req_outer: Bitmapset = null;
  const tlist: List = build_path_tlist(root, best_path);
  let joinrestrictclauses: List = best_path.joinrestrictinfo;
  const joinclauses = [null] as Arr<List>;
  const otherclauses = [null] as Arr<List>;
  let nestParams: List = null;
  let outer_tlist: List = null;
  let outer_parallel_safe: boolean = false;
  const saveOuterRels: Bitmapset = root.curOuterRels;
  let lc: ListCell = null;
  // If the inner path is parameterized by the topmost parent of the outer
  // rel rather than the outer rel itself, fix that.  (Nothing happens here
  // if it is not so parameterized.)
  best_path.innerjoinpath = reparameterize_path_by_child(root, best_path.innerjoinpath, best_path.outerjoinpath.parent);
  // Failure here probably means that reparameterize_path_by_child() is not
  // in sync with path_is_reparameterizable_by_child().
  // NestLoop can project, so no need to be picky about child tlists
  outer_plan = create_plan_recurse(root, best_path.outerjoinpath, 0);
  // Include the outer relids in curOuterRels while building the inner side.
  // If the outer rel is a child rel, also include its top parent's relids.
  // We need both forms, since Vars in the inner side refer to the child rel
  // while PlaceHolderInfo.ph_eval_at is expressed in terms of top parent
  // rels.
  outerrelids = best_path.outerjoinpath.parent.relids;
  if (best_path.outerjoinpath.parent.top_parent_relids) {
    outerrelids = bms_union(outerrelids, best_path.outerjoinpath.parent.top_parent_relids);
  }
  root.curOuterRels = bms_union(root.curOuterRels, outerrelids);
  inner_plan = create_plan_recurse(root, best_path.innerjoinpath, 0);
  // Restore curOuterRels
  bms_free(root.curOuterRels);
  root.curOuterRels = saveOuterRels;
  // Sort join qual clauses into best execution order
  joinrestrictclauses = order_qual_clauses(root, joinrestrictclauses);
  // Get the join qual clauses (in plain expression form)
  // Any pseudoconstant clauses are ignored here
  if ((1 << best_path.jointype & 174) !== 0) {
    extract_actual_join_clauses(joinrestrictclauses, best_path.parent.relids, joinclauses, otherclauses);
  } else {
    // We can treat all clauses alike for an inner join
    joinclauses[0] = extract_actual_clauses(joinrestrictclauses, false);
    otherclauses[0] = null;
  }
  // Replace any outer-relation variables with nestloop params
  if (best_path.param_info) {
    joinclauses[0] = replace_nestloop_params(root, joinclauses[0] as any as Node) as any as List;
    otherclauses[0] = replace_nestloop_params(root, otherclauses[0] as any as Node) as any as List;
  }
  // The required-outer set may contain child rels if this path has been
  // reparameterized by an upper child join.  Include their top parents'
  // relids too, so that we can match both Vars referring to the child rels
  // and PlaceHolderVars whose PlaceHolderInfo.ph_eval_at is expressed in
  // terms of top parent rels.
  req_outer = best_path.param_info ? best_path.param_info.ppi_req_outer : null;
  if (req_outer) {
    let rti: number = -1;
    while ((rti = bms_next_member(req_outer, rti)) >= 0) {
      const rel: RelOptInfo = find_base_rel_ignore_join(root, rti);
      if (rel !== null && rel.top_parent_relids !== null) {
        req_outer = bms_union(req_outer, rel.top_parent_relids);
      }
    }
  }
  // Required-outer sets can lack outer-join relids that appear in
  // ph_eval_at (see create_lateral_join_info), so add the outer joins
  // already computed in the rels supplying our parameters.
  req_outer = bms_union(req_outer, bms_intersect(root.curOuterRels, root.outer_join_rels));
  // Identify any nestloop parameters that should be supplied by this join
  // node, and remove them from root->curOuterParams.
  nestParams = identify_current_nestloop_params(root, outerrelids, req_outer);
  // While nestloop parameters that are Vars had better be available from
  // the outer_plan already, there are edge cases where nestloop parameters
  // that are PHVs won't be.  In such cases we must add them to the
  // outer_plan's tlist, since the executor's NestLoopParam machinery
  // requires the params to be simple outer-Var references to that tlist.
  // (This is cheating a little bit, because the outer path's required-outer
  // relids might not be enough to allow evaluating such a PHV.  But in
  // practice, if we could have evaluated the PHV at the nestloop node, we
  // can do so in the outer plan too.)
  outer_tlist = outer_plan.targetlist;
  outer_parallel_safe = outer_plan.parallel_safe;
  for (let lc__state = { l: nestParams, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const nlp: NestLoopParam = lc.ptr_value;
    let phv: PlaceHolderVar = null;
    let tle: TargetEntry = null;
    if ((nlp.paramval as any as Node).type === T_Var) {
      continue;
    }
    // nothing to do for simple Vars
    // Otherwise it must be a PHV
    phv = nlp.paramval as any as PlaceHolderVar;
    if (tlist_member(phv, outer_tlist)) {
      continue;
    }
    // already available
    // It's possible that nestloop parameter PHVs selected to evaluate
    // here contain references to surviving root->curOuterParams items
    // (that is, they reference values that will be supplied by some
    // higher-level nestloop).  Those need to be converted to Params now.
    // Note: it's safe to do this after the tlist_member() check, because
    // equal() won't pay attention to phv->phexpr.
    phv.phexpr = replace_nestloop_params(root, phv.phexpr as any as Node) as any as Expr;
    // Make a shallow copy of outer_tlist, if we didn't already
    if (outer_tlist === outer_plan.targetlist) {
      outer_tlist = list_copy(outer_tlist);
    }
    // ... and add the needed expression
    tle = makeTargetEntry(copyObjectImpl(phv), toInt16(list_length(outer_tlist) + 1), null, true);
    outer_tlist = lappend(outer_tlist, tle);
    // ... and track whether tlist is (still) parallel-safe
    if (outer_parallel_safe) {
      outer_parallel_safe = is_parallel_safe(root, phv as any as Node);
    }
  }
  if (outer_tlist !== outer_plan.targetlist) {
    outer_plan = change_plan_targetlist(outer_plan, outer_tlist, outer_parallel_safe);
  }
  // And finally, we can build the join plan node
  join_plan = make_nestloop(tlist, joinclauses[0], otherclauses[0], nestParams, outer_plan, inner_plan, best_path.jointype, best_path.inner_unique);
  copy_generic_path_info(join_plan, best_path);
  return join_plan;
}

export function create_mergejoin_plan(root: PlannerInfo, best_path: MergePath): MergeJoin {
  let join_plan: MergeJoin = null;
  let outer_plan: Plan = null;
  let inner_plan: Plan = null;
  const tlist: List = build_path_tlist(root, best_path);
  const joinclauses = [null] as Arr<List>;
  const otherclauses = [null] as Arr<List>;
  let mergeclauses: List = null;
  let outerpathkeys: List = null;
  let innerpathkeys: List = null;
  let nClauses: number = 0;
  let mergefamilies: Arr<Oid> = null;
  let mergecollations: Arr<Oid> = null;
  let mergereversals: Arr<boolean> = null;
  let mergenullsfirst: Arr<boolean> = null;
  let opathkey: PathKey = null;
  let opeclass: EquivalenceClass = null;
  let i: number = 0;
  let lc: ListCell = null;
  let lop: ListCell = null;
  let lip: ListCell = null;
  const outer_path: Path = best_path.outerjoinpath;
  const inner_path: Path = best_path.innerjoinpath;
  // MergeJoin can project, so we don't have to demand exact tlists from the
  // inputs.  However, if we're intending to sort an input's result, it's
  // best to request a small tlist so we aren't sorting more data than
  // necessary.
  outer_plan = create_plan_recurse(root, best_path.outerjoinpath, best_path.outersortkeys !== null ? CP_SMALL_TLIST : 0);
  inner_plan = create_plan_recurse(root, best_path.innerjoinpath, best_path.innersortkeys !== null ? CP_SMALL_TLIST : 0);
  // Sort join qual clauses into best execution order
  // NB: do NOT reorder the mergeclauses
  joinclauses[0] = order_qual_clauses(root, best_path.joinrestrictinfo);
  // Get the join qual clauses (in plain expression form)
  // Any pseudoconstant clauses are ignored here
  if ((1 << best_path.jointype & 174) !== 0) {
    extract_actual_join_clauses(joinclauses[0], best_path.parent.relids, joinclauses, otherclauses);
  } else {
    // We can treat all clauses alike for an inner join
    joinclauses[0] = extract_actual_clauses(joinclauses[0], false);
    otherclauses[0] = null;
  }
  // Remove the mergeclauses from the list of join qual clauses, leaving the
  // list of quals that must be checked as qpquals.
  mergeclauses = get_actual_clauses(best_path.path_mergeclauses);
  joinclauses[0] = list_difference(joinclauses[0], mergeclauses);
  // Replace any outer-relation variables with nestloop params.  There
  // should not be any in the mergeclauses.
  if (best_path.param_info) {
    joinclauses[0] = replace_nestloop_params(root, joinclauses[0] as any as Node) as any as List;
    otherclauses[0] = replace_nestloop_params(root, otherclauses[0] as any as Node) as any as List;
  }
  // Rearrange mergeclauses, if needed, so that the outer variable is always
  // on the left; mark the mergeclause restrictinfos with correct
  // outer_is_left status.
  mergeclauses = get_switched_clauses(best_path.path_mergeclauses, best_path.outerjoinpath.parent.relids);
  // Create explicit sort nodes for the outer and inner paths if necessary.
  if (best_path.outersortkeys) {
    const outer_relids: Bitmapset = outer_path.parent.relids;
    let sort_plan: Plan = null;
    // We can assert that the outer path is not already ordered
    // appropriately for the mergejoin; otherwise, outersortkeys would
    // have been set to NIL.
    // We choose to use incremental sort if it is enabled and there are
    // presorted keys; otherwise we use full sort.
    if (enable_incremental_sort && best_path.outer_presorted_keys > 0) {
      sort_plan = make_incrementalsort_from_pathkeys(root, outer_plan, best_path.outersortkeys, outer_relids, best_path.outer_presorted_keys);
      label_incrementalsort_with_costsize(root, sort_plan as any as IncrementalSort, best_path.outersortkeys, -1);
    } else {
      sort_plan = make_sort_from_pathkeys(root, outer_plan, best_path.outersortkeys, outer_relids);
      label_sort_with_costsize(root, sort_plan as any as Sort, -1);
    }
    outer_plan = sort_plan;
    outerpathkeys = best_path.outersortkeys;
  } else {
    outerpathkeys = best_path.outerjoinpath.pathkeys;
  }
  if (best_path.innersortkeys) {
    // We do not consider incremental sort for inner path, because
    // incremental sort does not support mark/restore.
    const inner_relids: Bitmapset = inner_path.parent.relids;
    let sort: Sort = null;
    // We can assert that the inner path is not already ordered
    // appropriately for the mergejoin; otherwise, innersortkeys would
    // have been set to NIL.
    sort = make_sort_from_pathkeys(root, inner_plan, best_path.innersortkeys, inner_relids);
    label_sort_with_costsize(root, sort, -1);
    inner_plan = sort;
    innerpathkeys = best_path.innersortkeys;
  } else {
    innerpathkeys = best_path.innerjoinpath.pathkeys;
  }
  // If specified, add a materialize node to shield the inner plan from the
  // need to handle mark/restore.
  if (best_path.materialize_inner) {
    const matplan: Plan = make_material(inner_plan);
    // We assume the materialize will not spill to disk, and therefore
    // charge just cpu_operator_cost per tuple.  (Keep this estimate in
    // sync with final_cost_mergejoin.)
    copy_plan_costsize(matplan, inner_plan);
    matplan.total_cost += cpu_operator_cost * matplan.plan_rows;
    inner_plan = matplan;
  }
  // Compute the opfamily/collation/strategy/nullsfirst arrays needed by the
  // executor.  The information is in the pathkeys for the two inputs, but
  // we need to be careful about the possibility of mergeclauses sharing a
  // pathkey, as well as the possibility that the inner pathkeys are not in
  // an order matching the mergeclauses.
  nClauses = list_length(mergeclauses);
  mergefamilies = numbers(Uint32Array, nClauses);
  mergecollations = numbers(Uint32Array, nClauses);
  mergereversals = newArray(nClauses, false);
  mergenullsfirst = newArray(nClauses, false);
  opathkey = null;
  opeclass = null;
  lop = list_head(outerpathkeys);
  lip = list_head(innerpathkeys);
  i = 0;
  for (let lc__state = { l: best_path.path_mergeclauses, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rinfo: RestrictInfo = lc.ptr_value;
    let oeclass: EquivalenceClass = null;
    let ieclass: EquivalenceClass = null;
    let ipathkey: PathKey = null;
    let ipeclass: EquivalenceClass = null;
    let first_inner_match: boolean = false;
    // fetch outer/inner eclass from mergeclause
    if (rinfo.outer_is_left) {
      oeclass = rinfo.left_ec;
      ieclass = rinfo.right_ec;
    } else {
      oeclass = rinfo.right_ec;
      ieclass = rinfo.left_ec;
    }
    // We must identify the pathkey elements associated with this clause
    // by matching the eclasses (which should give a unique match, since
    // the pathkey lists should be canonical).  In typical cases the merge
    // clauses are one-to-one with the pathkeys, but when dealing with
    // partially redundant query conditions, things are more complicated.
    //
    // lop and lip reference the first as-yet-unmatched pathkey elements.
    // If they're NULL then all pathkey elements have been matched.
    //
    // The ordering of the outer pathkeys should match the mergeclauses,
    // by construction (see find_mergeclauses_for_outer_pathkeys()). There
    // could be more than one mergeclause for the same outer pathkey, but
    // no pathkey may be entirely skipped over.
    if (oeclass !== opeclass) {
      // multiple matches are not interesting
      // doesn't match the current opathkey, so must match the next
      if (lop === null) {
        throw elog(21, $c, 4648, 'create_mergejoin_plan')("outer pathkeys do not match mergeclauses");
      }
      opathkey = lop.ptr_value;
      opeclass = opathkey.pk_eclass;
      lop = lnext(outerpathkeys, lop);
      if (oeclass !== opeclass) {
        throw elog(21, $c, 4653, 'create_mergejoin_plan')("outer pathkeys do not match mergeclauses");
      }
    }
    // The inner pathkeys likewise should not have skipped-over keys, but
    // it's possible for a mergeclause to reference some earlier inner
    // pathkey if we had redundant pathkeys.  For example we might have
    // mergeclauses like "o.a = i.x AND o.b = i.y AND o.c = i.x".  The
    // implied inner ordering is then "ORDER BY x, y, x", but the pathkey
    // mechanism drops the second sort by x as redundant, and this code
    // must cope.
    //
    // It's also possible for the implied inner-rel ordering to be like
    // "ORDER BY x, y, x DESC".  We still drop the second instance of x as
    // redundant; but this means that the sort ordering of a redundant
    // inner pathkey should not be considered significant.  So we must
    // detect whether this is the first clause matching an inner pathkey.
    if (lip) {
      ipathkey = lip.ptr_value;
      ipeclass = ipathkey.pk_eclass;
      if (ieclass === ipeclass) {
        // successful first match to this inner pathkey
        lip = lnext(innerpathkeys, lip);
        first_inner_match = true;
      }
    }
    if (!first_inner_match) {
      // redundant clause ... must match something before lip
      let l2: ListCell = null;
      for (let l2__state = { l: innerpathkeys, i: 0 } as ForEachState; l2__state.l !== null && l2__state.i < l2__state.l.length ? (l2 = ListCell.at(l2__state.l.elements, l2__state.i), 1) : (l2 = null, 0); l2__state.i++) {
        if (l2 === lip) {
          break;
        }
        ipathkey = l2.ptr_value;
        ipeclass = ipathkey.pk_eclass;
        if (ieclass === ipeclass) {
          break;
        }
      }
      if (ieclass !== ipeclass) {
        throw elog(21, $c, 4697, 'create_mergejoin_plan')("inner pathkeys do not match mergeclauses");
      }
    }
    // The pathkeys should always match each other as to opfamily and
    // collation (which affect equality), but if we're considering a
    // redundant inner pathkey, its sort ordering might not match.  In
    // such cases we may ignore the inner pathkey's sort ordering and use
    // the outer's.  (In effect, we're lying to the executor about the
    // sort direction of this inner column, but it does not matter since
    // the run-time row comparisons would only reach this column when
    // there's equality for the earlier column containing the same eclass.
    // There could be only one value in this column for the range of inner
    // rows having a given value in the earlier column, so it does not
    // matter which way we imagine this column to be ordered.)  But a
    // non-redundant inner pathkey had better match outer's ordering too.
    if (opathkey.pk_opfamily !== ipathkey.pk_opfamily || opathkey.pk_eclass.ec_collation !== ipathkey.pk_eclass.ec_collation) {
      throw elog(21, $c, 4716, 'create_mergejoin_plan')("left and right pathkeys do not match in mergejoin");
    }
    if (first_inner_match && (opathkey.pk_cmptype !== ipathkey.pk_cmptype || opathkey.pk_nulls_first !== ipathkey.pk_nulls_first)) {
      throw elog(21, $c, 4720, 'create_mergejoin_plan')("left and right pathkeys do not match in mergejoin");
    }
    // OK, save info for executor
    mergefamilies[i] = opathkey.pk_opfamily;
    mergecollations[i] = opathkey.pk_eclass.ec_collation;
    mergereversals[i] = opathkey.pk_cmptype === COMPARE_GT ? true : false;
    mergenullsfirst[i] = opathkey.pk_nulls_first;
    i++;
  }
  // Note: it is not an error if we have additional pathkey elements (i.e.,
  // lop or lip isn't NULL here).  The input paths might be better-sorted
  // than we need for the current mergejoin.
  // Now we can build the mergejoin node.
  join_plan = make_mergejoin(tlist, joinclauses[0], otherclauses[0], mergeclauses, mergefamilies, mergecollations, mergereversals, mergenullsfirst, outer_plan, inner_plan, best_path.jointype, best_path.inner_unique, best_path.skip_mark_restore);
  // Costs of sort and material steps are included in path cost already
  copy_generic_path_info(join_plan, best_path);
  return join_plan;
}

export function create_hashjoin_plan(root: PlannerInfo, best_path: HashPath): HashJoin {
  let join_plan: HashJoin = null;
  let hash_plan: Hash = null;
  let outer_plan: Plan = null;
  let inner_plan: Plan = null;
  const tlist: List = build_path_tlist(root, best_path);
  const joinclauses = [null] as Arr<List>;
  const otherclauses = [null] as Arr<List>;
  let hashclauses: List = null;
  let hashoperators: List = null;
  let hashcollations: List = null;
  let inner_hashkeys: List = null;
  let outer_hashkeys: List = null;
  let skewTable: Oid = InvalidOid;
  let skewColumn: AttrNumber = InvalidAttrNumber;
  let skewInherit: boolean = false;
  let lc: ListCell = null;
  // HashJoin can project, so we don't have to demand exact tlists from the
  // inputs.  However, it's best to request a small tlist from the inner
  // side, so that we aren't storing more data than necessary.  Likewise, if
  // we anticipate batching, request a small tlist from the outer side so
  // that we don't put extra data in the outer batch files.
  outer_plan = create_plan_recurse(root, best_path.outerjoinpath, best_path.num_batches > 1 ? CP_SMALL_TLIST : 0);
  inner_plan = create_plan_recurse(root, best_path.innerjoinpath, CP_SMALL_TLIST);
  // Sort join qual clauses into best execution order
  joinclauses[0] = order_qual_clauses(root, best_path.joinrestrictinfo);
  // There's no point in sorting the hash clauses ...
  // Get the join qual clauses (in plain expression form)
  // Any pseudoconstant clauses are ignored here
  if ((1 << best_path.jointype & 174) !== 0) {
    extract_actual_join_clauses(joinclauses[0], best_path.parent.relids, joinclauses, otherclauses);
  } else {
    // We can treat all clauses alike for an inner join
    joinclauses[0] = extract_actual_clauses(joinclauses[0], false);
    otherclauses[0] = null;
  }
  // Remove the hashclauses from the list of join qual clauses, leaving the
  // list of quals that must be checked as qpquals.
  hashclauses = get_actual_clauses(best_path.path_hashclauses);
  joinclauses[0] = list_difference(joinclauses[0], hashclauses);
  // Replace any outer-relation variables with nestloop params.  There
  // should not be any in the hashclauses.
  if (best_path.param_info) {
    joinclauses[0] = replace_nestloop_params(root, joinclauses[0] as any as Node) as any as List;
    otherclauses[0] = replace_nestloop_params(root, otherclauses[0] as any as Node) as any as List;
  }
  // Rearrange hashclauses, if needed, so that the outer variable is always
  // on the left.
  hashclauses = get_switched_clauses(best_path.path_hashclauses, best_path.outerjoinpath.parent.relids);
  // If there is a single join clause and we can identify the outer variable
  // as a simple column reference, supply its identity for possible use in
  // skew optimization.  (Note: in principle we could do skew optimization
  // with multiple join clauses, but we'd have to be able to determine the
  // most common combinations of outer values, which we don't currently have
  // enough stats for.)
  if (list_length(hashclauses) === 1) {
    const clause: OpExpr = list_nth_cell(hashclauses, 0).ptr_value;
    let node: Node = null;
    node = list_nth_cell(clause.args, 0).ptr_value;
    if (node.type === T_RelabelType) {
      node = (node as any as RelabelType).arg as any as Node;
    }
    if (node.type === T_Var) {
      const var_: Var = node as any as Var;
      let rte: RangeTblEntry = null;
      rte = root.simple_rte_array[var_.varno];
      if (rte.rtekind === RTE_RELATION) {
        skewTable = rte.relid;
        skewColumn = var_.varattno;
        skewInherit = rte.inh;
      }
    }
  }
  // Collect hash related information. The hashed expressions are
  // deconstructed into outer/inner expressions, so they can be computed
  // separately (inner expressions are used to build the hashtable via Hash,
  // outer expressions to perform lookups of tuples from HashJoin's outer
  // plan in the hashtable). Also collect operator information necessary to
  // build the hashtable.
  for (let lc__state = { l: hashclauses, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const hclause: OpExpr = lc.ptr_value;
    hashoperators = lappend_oid(hashoperators, hclause.opno);
    hashcollations = lappend_oid(hashcollations, hclause.inputcollid);
    outer_hashkeys = lappend(outer_hashkeys, list_nth_cell(hclause.args, 0).ptr_value);
    inner_hashkeys = lappend(inner_hashkeys, list_nth_cell(hclause.args, 1).ptr_value);
  }
  // Build the hash node and hash join node.
  hash_plan = make_hash(inner_plan, inner_hashkeys, skewTable, skewColumn, skewInherit);
  // Set Hash node's startup & total costs equal to total cost of input
  // plan; this only affects EXPLAIN display not decisions.
  copy_plan_costsize(hash_plan, inner_plan);
  hash_plan.startup_cost = hash_plan.total_cost;
  // If parallel-aware, the executor will also need an estimate of the total
  // number of rows expected from all participants so that it can size the
  // shared hash table.
  if (best_path.parallel_aware) {
    hash_plan.parallel_aware = true;
    hash_plan.rows_total = best_path.inner_rows_total;
  }
  join_plan = make_hashjoin(tlist, joinclauses[0], otherclauses[0], hashclauses, hashoperators, hashcollations, outer_hashkeys, outer_plan, hash_plan, best_path.jointype, best_path.inner_unique);
  copy_generic_path_info(join_plan, best_path);
  return join_plan;
}

// SUPPORTING ROUTINES

/**
 * replace_nestloop_params
 *   Replace outer-relation Vars and PlaceHolderVars in the given expression
 *   with nestloop Params
 *
 * All Vars and PlaceHolderVars belonging to the relation(s) identified by
 * root->curOuterRels are replaced by Params, and entries are added to
 * root->curOuterParams if not already present.
 */
export function replace_nestloop_params(root: PlannerInfo, expr: Node): Node {
  // No setup needed for tree walk, so away we go
  return replace_nestloop_params_mutator(expr, root);
}

export function replace_nestloop_params_mutator(node: Node, root: PlannerInfo): Node {
  if (node === null) {
    return null;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    // Upper-level Vars should be long gone at this point
    // If not to be replaced, we can just return the Var unmodified
    if (var_.varno < 0 || !bms_is_member(var_.varno, root.curOuterRels)) {
      return node;
    }
    // Replace the Var with a nestloop Param
    return replace_nestloop_param_var(root, var_) as any as Node;
  }
  if (node.type === T_PlaceHolderVar) {
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    // Upper-level PlaceHolderVars should be long gone at this point
    // Check whether we need to replace the PHV
    if (!bms_is_subset(find_placeholder_info(root, phv).ph_eval_at, root.curOuterRels)) {
      // We can't replace the whole PHV, but we might still need to
      // replace Vars or PHVs within its expression, in case it ends up
      // actually getting evaluated here.  (It might get evaluated in
      // this plan node, or some child node; in the latter case we don't
      // really need to process the expression here, but we haven't got
      // enough info to tell if that's the case.)  Flat-copy the PHV
      // node and then recurse on its expression.
      //
      // Note that after doing this, we might have different
      // representations of the contents of the same PHV in different
      // parts of the plan tree.  This is OK because equal() will just
      // match on phid/phlevelsup, so setrefs.c will still recognize an
      // upper-level reference to a lower-level copy of the same PHV.
      const newphv: PlaceHolderVar = makeNode(PlaceHolderVar, T_PlaceHolderVar);
      newphv.$set(phv);
      newphv.phexpr = replace_nestloop_params_mutator(phv.phexpr as any as Node, root) as any as Expr;
      return newphv as any as Node;
    }
    // Replace the PlaceHolderVar with a nestloop Param
    return replace_nestloop_param_placeholdervar(root, phv) as any as Node;
  }
  return expression_tree_mutator_impl(node, replace_nestloop_params_mutator as any, root);
}

/**
 * fix_indexqual_references
 *   Adjust indexqual clauses to the form the executor's indexqual
 *   machinery needs.
 *
 * We have three tasks here:
 * * Select the actual qual clauses out of the input IndexClause list,
 *   and remove RestrictInfo nodes from the qual clauses.
 * * Replace any outer-relation Var or PHV nodes with nestloop Params.
 *   (XXX eventually, that responsibility should go elsewhere?)
 * * Index keys must be represented by Var nodes with varattno set to the
 *   index's attribute number, not the attribute number in the original rel.
 *
 * *stripped_indexquals_p receives a list of the actual qual clauses.
 *
 * *fixed_indexquals_p receives a list of the adjusted quals.  This is a copy
 * that shares no substructure with the original; this is needed in case there
 * are subplans in it (we need two separate copies of the subplan tree, or
 * things will go awry).
 */
export function fix_indexqual_references(root: PlannerInfo, index_path: IndexPath, stripped_indexquals_p: Arr<List>, fixed_indexquals_p: Arr<List>): void {
  const index: IndexOptInfo = index_path.indexinfo;
  let stripped_indexquals: List = null;
  let fixed_indexquals: List = null;
  let lc: ListCell = null;
  stripped_indexquals = fixed_indexquals = null;
  for (let lc__state = { l: index_path.indexclauses, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const iclause: IndexClause = lc.ptr_value;
    const indexcol: number = iclause.indexcol;
    let lc2: ListCell = null;
    for (let lc2__state = { l: iclause.indexquals, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const rinfo: RestrictInfo = lc2.ptr_value;
      let clause: Node = rinfo.clause as any as Node;
      stripped_indexquals = lappend(stripped_indexquals, clause);
      clause = fix_indexqual_clause(root, index, indexcol, clause, iclause.indexcols);
      fixed_indexquals = lappend(fixed_indexquals, clause);
    }
  }
  stripped_indexquals_p[0] = stripped_indexquals;
  fixed_indexquals_p[0] = fixed_indexquals;
}

/**
 * fix_indexorderby_references
 *   Adjust indexorderby clauses to the form the executor's index
 *   machinery needs.
 *
 * This is a simplified version of fix_indexqual_references.  The input is
 * bare clauses and a separate indexcol list, instead of IndexClauses.
 */
export function fix_indexorderby_references(root: PlannerInfo, index_path: IndexPath): List {
  const index: IndexOptInfo = index_path.indexinfo;
  let fixed_indexorderbys: List = null;
  let lcc: ListCell = null;
  let lci: ListCell = null;
  fixed_indexorderbys = null;
  for (let lcc__state = { l1: index_path.indexorderbys, l2: index_path.indexorderbycols, i: 0 } as ForBothState; (lcc = lcc__state.l1 !== null && lcc__state.i < lcc__state.l1.length ? ListCell.at(lcc__state.l1.elements, lcc__state.i) : null, lci = lcc__state.l2 !== null && lcc__state.i < lcc__state.l2.length ? ListCell.at(lcc__state.l2.elements, lcc__state.i) : null, lcc !== null && lci !== null); lcc__state.i++) {
    let clause: Node = lcc.ptr_value;
    const indexcol: number = lci.int_value;
    clause = fix_indexqual_clause(root, index, indexcol, clause, null);
    fixed_indexorderbys = lappend(fixed_indexorderbys, clause);
  }
  return fixed_indexorderbys;
}

/**
 * fix_indexqual_clause
 *   Convert a single indexqual clause to the form needed by the executor.
 *
 * We replace nestloop params here, and replace the index key variables
 * or expressions by index Var nodes.
 */
export function fix_indexqual_clause(root: PlannerInfo, index: IndexOptInfo, indexcol: number, clause: Node, indexcolnos: List): Node {
  // Replace any outer-relation variables with nestloop params.
  //
  // This also makes a copy of the clause, so it's safe to modify it
  // in-place below.
  clause = replace_nestloop_params(root, clause);
  if (clause.type === T_OpExpr) {
    const op: OpExpr = clause as any as OpExpr;
    // Replace the indexkey expression with an index Var.
    list_nth_cell(op.args, 0).ptr_value = fix_indexqual_operand(list_nth_cell(op.args, 0).ptr_value, index, indexcol);
  } else if (clause.type === T_RowCompareExpr) {
    const rc: RowCompareExpr = clause as any as RowCompareExpr;
    let lca: ListCell = null;
    let lcai: ListCell = null;
    // Replace the indexkey expressions with index Vars.
    for (let lca__state = { l1: rc.largs, l2: indexcolnos, i: 0 } as ForBothState; (lca = lca__state.l1 !== null && lca__state.i < lca__state.l1.length ? ListCell.at(lca__state.l1.elements, lca__state.i) : null, lcai = lca__state.l2 !== null && lca__state.i < lca__state.l2.length ? ListCell.at(lca__state.l2.elements, lca__state.i) : null, lca !== null && lcai !== null); lca__state.i++) {
      lca.ptr_value = fix_indexqual_operand(lca.ptr_value, index, lcai.int_value);
    }
  } else if (clause.type === T_ScalarArrayOpExpr) {
    const saop: ScalarArrayOpExpr = clause as any as ScalarArrayOpExpr;
    // Replace the indexkey expression with an index Var.
    list_nth_cell(saop.args, 0).ptr_value = fix_indexqual_operand(list_nth_cell(saop.args, 0).ptr_value, index, indexcol);
  } else if (clause.type === T_NullTest) {
    const nt: NullTest = clause as any as NullTest;
    // Replace the indexkey expression with an index Var.
    nt.arg = fix_indexqual_operand(nt.arg as any as Node, index, indexcol) as any as Expr;
  } else {
    throw elog(21, $c, 5158, 'fix_indexqual_clause')("unsupported indexqual type: %d", clause.type | 0);
  }
  return clause;
}

/**
 * fix_indexqual_operand
 *   Convert an indexqual expression to a Var referencing the index column.
 *
 * We represent index keys by Var nodes having varno == INDEX_VAR and varattno
 * equal to the index's attribute number (index column position).
 *
 * Most of the code here is just for sanity cross-checking that the given
 * expression actually matches the index column it's claimed to.  It should
 * match the logic in match_index_to_operand().
 */
export function fix_indexqual_operand(node: Node, index: IndexOptInfo, indexcol: number): Node {
  let result: Var = null;
  let pos: number = 0;
  let indexpr_item: ListCell = null;
  // Remove any PlaceHolderVar wrapping of the indexkey
  node = strip_noop_phvs(node);
  // Remove any binary-compatible relabeling of the indexkey
  while (node.type === T_RelabelType) {
    node = (node as any as RelabelType).arg as any as Node;
  }
  if (index.indexkeys[indexcol] !== 0) {
    // It's a simple index column
    if (node.type === T_Var && (node as any as Var).varno >>> 0 === index.rel.relid && (node as any as Var).varattno === index.indexkeys[indexcol]) {
      result = copyObjectImpl(node);
      result.varno = INDEX_VAR;
      result.varattno = toInt16(indexcol + 1);
      return result as any as Node;
    } else {
      throw elog(21, $c, 5208, 'fix_indexqual_operand')("index key does not match expected index column");
    }
  }
  // It's an index expression, so find and cross-check the expression
  indexpr_item = list_head(index.indexprs);
  for (pos = 0; pos < index.ncolumns; pos++) {
    if (index.indexkeys[pos] === 0) {
      if (indexpr_item === null) {
        throw elog(21, $c, 5218, 'fix_indexqual_operand')("too few entries in indexprs list");
      }
      if (pos === indexcol) {
        let indexkey: Node = null;
        indexkey = indexpr_item.ptr_value;
        if (indexkey !== null && indexkey.type === T_RelabelType) {
          indexkey = (indexkey as any as RelabelType).arg as any as Node;
        }
        if (equal(node, indexkey)) {
          result = makeVar(INDEX_VAR, toInt16(indexcol + 1), exprType(indexpr_item.ptr_value), -1, exprCollation(indexpr_item.ptr_value), 0);
          return result as any as Node;
        } else {
          throw elog(21, $c, 5235, 'fix_indexqual_operand')("index key does not match expected index column");
        }
      }
      indexpr_item = lnext(index.indexprs, indexpr_item);
    }
  }
  // Oops...
  throw elog(21, $c, 5242, 'fix_indexqual_operand')("index key does not match expected index column");
  return null; // keep compiler quiet
}

/**
 * get_switched_clauses
 *   Given a list of merge or hash joinclauses (as RestrictInfo nodes),
 *   extract the bare clauses, and rearrange the elements within the
 *   clauses, if needed, so the outer join variable is on the left and
 *   the inner is on the right.  The original clause data structure is not
 *   touched; a modified list is returned.  We do, however, set the transient
 *   outer_is_left field in each RestrictInfo to show which side was which.
 */
export function get_switched_clauses(clauses: List, outerrelids: Bitmapset): List {
  let t_list: List = null;
  let l: ListCell = null;
  for (let l__state = { l: clauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const restrictinfo: RestrictInfo = l.ptr_value;
    const clause: OpExpr = restrictinfo.clause as any as OpExpr;
    if (bms_is_subset(restrictinfo.right_relids, outerrelids)) {
      // Duplicate just enough of the structure to allow commuting the
      // clause without changing the original list.  Could use
      // copyObject, but a complete deep copy is overkill.
      const temp: OpExpr = makeNode(OpExpr, T_OpExpr);
      temp.opno = clause.opno;
      temp.opfuncid = InvalidOid;
      temp.opresulttype = clause.opresulttype;
      temp.opretset = clause.opretset;
      temp.opcollid = clause.opcollid;
      temp.inputcollid = clause.inputcollid;
      temp.args = list_copy(clause.args);
      temp.location = clause.location;
      // Commute it --- note this modifies the temp node in-place.
      CommuteOpExpr(temp);
      t_list = lappend(t_list, temp);
      restrictinfo.outer_is_left = false;
    } else {
      t_list = lappend(t_list, clause);
      restrictinfo.outer_is_left = true;
    }
  }
  return t_list;
}

/**
 * order_qual_clauses
 *   Given a list of qual clauses that will all be evaluated at the same
 *   plan node, sort the list into the order we want to check the quals
 *   in at runtime.
 *
 * When security barrier quals are used in the query, we may have quals with
 * different security levels in the list.  Quals of lower security_level
 * must go before quals of higher security_level, except that we can grant
 * exceptions to move up quals that are leakproof.  When security level
 * doesn't force the decision, we prefer to order clauses by estimated
 * execution cost, cheapest first.
 *
 * Ideally the order should be driven by a combination of execution cost and
 * selectivity, but it's not immediately clear how to account for both,
 * and given the uncertainty of the estimates the reliability of the decisions
 * would be doubtful anyway.  So we just order by security level then
 * estimated per-tuple cost, being careful not to change the order when
 * (as is often the case) the estimates are identical.
 *
 * Although this will work on either bare clauses or RestrictInfos, it's
 * much faster to apply it to RestrictInfos, since it can re-use cost
 * information that is cached in RestrictInfos.  XXX in the bare-clause
 * case, we are also not able to apply security considerations.  That is
 * all right for the moment, because the bare-clause case doesn't occur
 * anywhere that barrier quals could be present, but it would be better to
 * get rid of it.
 *
 * Note: some callers pass lists that contain entries that will later be
 * removed; this is the easiest way to let this routine see RestrictInfos
 * instead of bare clauses.  This is another reason why trying to consider
 * selectivity in the ordering would likely do the wrong thing.
 */
export function order_qual_clauses(root: PlannerInfo, clauses: List): List {
  const nitems: number = list_length(clauses);
  let items: QualItem = null;
  let lc: ListCell = null;
  let i: number = 0;
  let result: List = null;
  // No need to work hard for 0 or 1 clause
  if (nitems <= 1) {
    return clauses;
  }
  // Collect the items and costs into an array.  This is to avoid repeated
  // cost_qual_eval work if the inputs aren't RestrictInfos.
  items = allocObjs(QualItem, nitems);
  i = 0;
  for (let lc__state = { l: clauses, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const clause: Node = lc.ptr_value;
    const qcost = new QualCost();
    cost_qual_eval_node(qcost, clause, root);
    QualItem.at(items, i).clause = clause;
    QualItem.at(items, i).cost = qcost.per_tuple;
    if (clause.type === T_RestrictInfo) {
      const rinfo: RestrictInfo = clause as any as RestrictInfo;
      // If a clause is leakproof, it doesn't have to be constrained by
      // its nominal security level.  If it's also reasonably cheap
      // (here defined as 10X cpu_operator_cost), pretend it has
      // security_level 0, which will allow it to go in front of
      // more-expensive quals of lower security levels.  Of course, that
      // will also force it to go in front of cheaper quals of its own
      // security level, which is not so great, but we can alleviate
      // that risk by applying the cost limit cutoff.
      if (rinfo.leakproof && QualItem.at(items, i).cost < 10 * cpu_operator_cost) {
        QualItem.at(items, i).security_level = 0;
      } else {
        QualItem.at(items, i).security_level = rinfo.security_level;
      }
    } else {
      QualItem.at(items, i).security_level = 0;
    }
    i++;
  }
  // Sort.  We don't use qsort() because it's not guaranteed stable for
  // equal keys.  The expected number of entries is small enough that a
  // simple insertion sort should be good enough.
  for (i = 1; i < nitems; i++) {
    const newitem = QualItem.at(items, i).$clone();
    let j: number = 0;
    // insert newitem into the already-sorted subarray
    for (j = i; j > 0; j--) {
      const olditem: QualItem = QualItem.at(items, j - 1);
      if (newitem.security_level > olditem.security_level || newitem.security_level === olditem.security_level && newitem.cost >= olditem.cost) {
        break;
      }
      QualItem.at(items, j).$set(olditem);
    }
    QualItem.at(items, j).$set(newitem);
  }
  // Convert back to a list
  result = null;
  for (i = 0; i < nitems; i++) {
    result = lappend(result, QualItem.at(items, i).clause);
  }
  return result;
}

/**
 * Copy cost and size info from a Path node to the Plan node created from it.
 * The executor usually won't use this info, but it's needed by EXPLAIN.
 * Also copy the parallel-related flags, which the executor *will* use.
 */
export function copy_generic_path_info(dest: Plan, src: Path): void {
  dest.disabled_nodes = src.disabled_nodes;
  dest.startup_cost = src.startup_cost;
  dest.total_cost = src.total_cost;
  dest.plan_rows = src.rows;
  dest.plan_width = src.pathtarget.width;
  dest.parallel_aware = src.parallel_aware;
  dest.parallel_safe = src.parallel_safe;
}

/**
 * Copy cost and size info from a lower plan node to an inserted node.
 * (Most callers alter the info after copying it.)
 */
export function copy_plan_costsize(dest: Plan, src: Plan): void {
  dest.disabled_nodes = src.disabled_nodes;
  dest.startup_cost = src.startup_cost;
  dest.total_cost = src.total_cost;
  dest.plan_rows = src.plan_rows;
  dest.plan_width = src.plan_width;
  // Assume the inserted node is not parallel-aware.
  dest.parallel_aware = false;
  // Assume the inserted node is parallel-safe, if child plan is.
  dest.parallel_safe = src.parallel_safe;
}

/**
 * Some places in this file build Sort nodes that don't have a directly
 * corresponding Path node.  The cost of the sort is, or should have been,
 * included in the cost of the Path node we're working from, but since it's
 * not split out, we have to re-figure it using cost_sort().  This is just
 * to label the Sort node nicely for EXPLAIN.
 *
 * limit_tuples is as for cost_sort (in particular, pass -1 if no limit)
 */
export function label_sort_with_costsize(root: PlannerInfo, plan: Sort, limit_tuples: number): void {
  const lefttree: Plan = plan.lefttree;
  // dummy for result of cost_sort
  const sort_path = new Path();
  cost_sort(sort_path, root, null, plan.disabled_nodes, lefttree.total_cost, lefttree.plan_rows, lefttree.plan_width, 0, work_mem, limit_tuples);
  plan.startup_cost = sort_path.startup_cost;
  plan.total_cost = sort_path.total_cost;
  plan.plan_rows = lefttree.plan_rows;
  plan.plan_width = lefttree.plan_width;
  plan.parallel_aware = false;
  plan.parallel_safe = lefttree.parallel_safe;
}

/**
 * Same as label_sort_with_costsize, but labels the IncrementalSort node
 * instead.
 */
export function label_incrementalsort_with_costsize(root: PlannerInfo, plan: IncrementalSort, pathkeys: List, limit_tuples: number): void {
  const lefttree: Plan = plan.lefttree;
  // dummy for result of cost_incremental_sort
  const sort_path = new Path();
  cost_incremental_sort(sort_path, root, pathkeys, plan.nPresortedCols, plan.disabled_nodes, lefttree.startup_cost, lefttree.total_cost, lefttree.plan_rows, lefttree.plan_width, 0, work_mem, limit_tuples);
  plan.startup_cost = sort_path.startup_cost;
  plan.total_cost = sort_path.total_cost;
  plan.plan_rows = lefttree.plan_rows;
  plan.plan_width = lefttree.plan_width;
  plan.parallel_aware = false;
  plan.parallel_safe = lefttree.parallel_safe;
}

/**
 * bitmap_subplan_mark_shared
 *  Set isshared flag in bitmap subplan so that it will be created in
 *  shared memory.
 */
export function bitmap_subplan_mark_shared(plan: Plan): void {
  if ((plan as any as Node).type === T_BitmapAnd) {
    bitmap_subplan_mark_shared(list_nth_cell((plan as any as BitmapAnd).bitmapplans, 0).ptr_value);
  } else if ((plan as any as Node).type === T_BitmapOr) {
    (plan as any as BitmapOr).isshared = true;
    bitmap_subplan_mark_shared(list_nth_cell((plan as any as BitmapOr).bitmapplans, 0).ptr_value);
  } else if ((plan as any as Node).type === T_BitmapIndexScan) {
    (plan as any as BitmapIndexScan).isshared = true;
  } else {
    throw elog(21, $c, 5538, 'bitmap_subplan_mark_shared')("unrecognized node type: %d", (plan as any as Node).type);
  }
}

/**
 * PLAN NODE BUILDING ROUTINES
 *
 * In general, these functions are not passed the original Path and therefore
 * leave it to the caller to fill in the cost/width fields from the Path,
 * typically by calling copy_generic_path_info().  This convention is
 * somewhat historical, but it does support a few places above where we build
 * a plan node without having an exactly corresponding Path node.  Under no
 * circumstances should one of these functions do its own cost calculations,
 * as that would be redundant with calculations done while building Paths.
 */
export function make_seqscan(qptlist: List, qpqual: List, scanrelid: Index): SeqScan {
  const node: SeqScan = makeNode(SeqScan, T_SeqScan);
  const plan: Plan = node;
  plan.targetlist = qptlist;
  plan.qual = qpqual;
  plan.lefttree = null;
  plan.righttree = null;
  node.scanrelid = scanrelid;
  return node;
}

export function make_samplescan(qptlist: List, qpqual: List, scanrelid: Index, tsc: TableSampleClause): SampleScan {
  const node: SampleScan = makeNode(SampleScan, T_SampleScan);
  const plan: Plan = node;
  plan.targetlist = qptlist;
  plan.qual = qpqual;
  plan.lefttree = null;
  plan.righttree = null;
  node.scanrelid = scanrelid;
  node.tablesample = tsc;
  return node;
}

export function make_indexscan(qptlist: List, qpqual: List, scanrelid: Index, indexid: Oid, indexqual: List, indexqualorig: List, indexorderby: List, indexorderbyorig: List, indexorderbyops: List, indexscandir: ScanDirection): IndexScan {
  const node: IndexScan = makeNode(IndexScan, T_IndexScan);
  const plan: Plan = node;
  plan.targetlist = qptlist;
  plan.qual = qpqual;
  plan.lefttree = null;
  plan.righttree = null;
  node.scanrelid = scanrelid;
  node.indexid = indexid;
  node.indexqual = indexqual;
  node.indexqualorig = indexqualorig;
  node.indexorderby = indexorderby;
  node.indexorderbyorig = indexorderbyorig;
  node.indexorderbyops = indexorderbyops;
  node.indexorderdir = indexscandir;
  return node;
}

export function make_indexonlyscan(qptlist: List, qpqual: List, scanrelid: Index, indexid: Oid, indexqual: List, recheckqual: List, indexorderby: List, indextlist: List, indexscandir: ScanDirection): IndexOnlyScan {
  const node: IndexOnlyScan = makeNode(IndexOnlyScan, T_IndexOnlyScan);
  const plan: Plan = node;
  plan.targetlist = qptlist;
  plan.qual = qpqual;
  plan.lefttree = null;
  plan.righttree = null;
  node.scanrelid = scanrelid;
  node.indexid = indexid;
  node.indexqual = indexqual;
  node.recheckqual = recheckqual;
  node.indexorderby = indexorderby;
  node.indextlist = indextlist;
  node.indexorderdir = indexscandir;
  return node;
}

export function make_bitmap_indexscan(scanrelid: Index, indexid: Oid, indexqual: List, indexqualorig: List): BitmapIndexScan {
  const node: BitmapIndexScan = makeNode(BitmapIndexScan, T_BitmapIndexScan);
  const plan: Plan = node;
  plan.targetlist = null; // not used
  plan.qual = null; // not used
  plan.lefttree = null;
  plan.righttree = null;
  node.scanrelid = scanrelid;
  node.indexid = indexid;
  node.indexqual = indexqual;
  node.indexqualorig = indexqualorig;
  return node;
}

export function make_bitmap_heapscan(qptlist: List, qpqual: List, lefttree: Plan, bitmapqualorig: List, scanrelid: Index): BitmapHeapScan {
  const node: BitmapHeapScan = makeNode(BitmapHeapScan, T_BitmapHeapScan);
  const plan: Plan = node;
  plan.targetlist = qptlist;
  plan.qual = qpqual;
  plan.lefttree = lefttree;
  plan.righttree = null;
  node.scanrelid = scanrelid;
  node.bitmapqualorig = bitmapqualorig;
  return node;
}

export function make_tidscan(qptlist: List, qpqual: List, scanrelid: Index, tidquals: List): TidScan {
  const node: TidScan = makeNode(TidScan, T_TidScan);
  const plan: Plan = node;
  plan.targetlist = qptlist;
  plan.qual = qpqual;
  plan.lefttree = null;
  plan.righttree = null;
  node.scanrelid = scanrelid;
  node.tidquals = tidquals;
  return node;
}

export function make_tidrangescan(qptlist: List, qpqual: List, scanrelid: Index, tidrangequals: List): TidRangeScan {
  const node: TidRangeScan = makeNode(TidRangeScan, T_TidRangeScan);
  const plan: Plan = node;
  plan.targetlist = qptlist;
  plan.qual = qpqual;
  plan.lefttree = null;
  plan.righttree = null;
  node.scanrelid = scanrelid;
  node.tidrangequals = tidrangequals;
  return node;
}

export function make_subqueryscan(qptlist: List, qpqual: List, scanrelid: Index, subplan: Plan): SubqueryScan {
  const node: SubqueryScan = makeNode(SubqueryScan, T_SubqueryScan);
  const plan: Plan = node;
  plan.targetlist = qptlist;
  plan.qual = qpqual;
  plan.lefttree = null;
  plan.righttree = null;
  node.scanrelid = scanrelid;
  node.subplan = subplan;
  node.scanstatus = SUBQUERY_SCAN_UNKNOWN;
  return node;
}

export function make_functionscan(qptlist: List, qpqual: List, scanrelid: Index, functions: List, funcordinality: boolean): FunctionScan {
  const node: FunctionScan = makeNode(FunctionScan, T_FunctionScan);
  const plan: Plan = node;
  plan.targetlist = qptlist;
  plan.qual = qpqual;
  plan.lefttree = null;
  plan.righttree = null;
  node.scanrelid = scanrelid;
  node.functions = functions;
  node.funcordinality = funcordinality;
  return node;
}

export function make_tablefuncscan(qptlist: List, qpqual: List, scanrelid: Index, tablefunc: TableFunc): TableFuncScan {
  const node: TableFuncScan = makeNode(TableFuncScan, T_TableFuncScan);
  const plan: Plan = node;
  plan.targetlist = qptlist;
  plan.qual = qpqual;
  plan.lefttree = null;
  plan.righttree = null;
  node.scanrelid = scanrelid;
  node.tablefunc = tablefunc;
  return node;
}

export function make_valuesscan(qptlist: List, qpqual: List, scanrelid: Index, values_lists: List): ValuesScan {
  const node: ValuesScan = makeNode(ValuesScan, T_ValuesScan);
  const plan: Plan = node;
  plan.targetlist = qptlist;
  plan.qual = qpqual;
  plan.lefttree = null;
  plan.righttree = null;
  node.scanrelid = scanrelid;
  node.values_lists = values_lists;
  return node;
}

export function make_ctescan(qptlist: List, qpqual: List, scanrelid: Index, ctePlanId: number, cteParam: number): CteScan {
  const node: CteScan = makeNode(CteScan, T_CteScan);
  const plan: Plan = node;
  plan.targetlist = qptlist;
  plan.qual = qpqual;
  plan.lefttree = null;
  plan.righttree = null;
  node.scanrelid = scanrelid;
  node.ctePlanId = ctePlanId;
  node.cteParam = cteParam;
  return node;
}

export function make_namedtuplestorescan(qptlist: List, qpqual: List, scanrelid: Index, enrname: Ptr): NamedTuplestoreScan {
  const node: NamedTuplestoreScan = makeNode(NamedTuplestoreScan, T_NamedTuplestoreScan);
  const plan: Plan = node;
  // cost should be inserted by caller
  plan.targetlist = qptlist;
  plan.qual = qpqual;
  plan.lefttree = null;
  plan.righttree = null;
  node.scanrelid = scanrelid;
  node.enrname = enrname;
  return node;
}

export function make_worktablescan(qptlist: List, qpqual: List, scanrelid: Index, wtParam: number): WorkTableScan {
  const node: WorkTableScan = makeNode(WorkTableScan, T_WorkTableScan);
  const plan: Plan = node;
  plan.targetlist = qptlist;
  plan.qual = qpqual;
  plan.lefttree = null;
  plan.righttree = null;
  node.scanrelid = scanrelid;
  node.wtParam = wtParam;
  return node;
}

export function make_foreignscan(qptlist: List, qpqual: List, scanrelid: Index, fdw_exprs: List, fdw_private: List, fdw_scan_tlist: List, fdw_recheck_quals: List, outer_plan: Plan): ForeignScan {
  const node: ForeignScan = makeNode(ForeignScan, T_ForeignScan);
  const plan: Plan = node;
  // cost will be filled in by create_foreignscan_plan
  plan.targetlist = qptlist;
  plan.qual = qpqual;
  plan.lefttree = outer_plan;
  plan.righttree = null;
  node.scanrelid = scanrelid;
  // these may be overridden by the FDW's PlanDirectModify callback.
  node.operation = CMD_SELECT;
  node.resultRelation = 0;
  // checkAsUser, fs_server will be filled in by create_foreignscan_plan
  node.checkAsUser = InvalidOid;
  node.fs_server = InvalidOid;
  node.fdw_exprs = fdw_exprs;
  node.fdw_private = fdw_private;
  node.fdw_scan_tlist = fdw_scan_tlist;
  node.fdw_recheck_quals = fdw_recheck_quals;
  // fs_relids, fs_base_relids will be filled by create_foreignscan_plan
  node.fs_relids = null;
  node.fs_base_relids = null;
  // fsSystemCol will be filled in by create_foreignscan_plan
  node.fsSystemCol = false;
  return node;
}

export function make_recursive_union(tlist: List, lefttree: Plan, righttree: Plan, wtParam: number, distinctList: List, numGroups: Cardinality): RecursiveUnion {
  const node: RecursiveUnion = makeNode(RecursiveUnion, T_RecursiveUnion);
  const plan: Plan = node;
  const numCols: number = list_length(distinctList);
  plan.targetlist = tlist;
  plan.qual = null;
  plan.lefttree = lefttree;
  plan.righttree = righttree;
  node.wtParam = wtParam;
  // convert SortGroupClause list into arrays of attr indexes and equality
  // operators, as wanted by executor
  node.numCols = numCols;
  if (numCols > 0) {
    let keyno: number = 0;
    let dupColIdx: Arr<AttrNumber> = null;
    let dupOperators: Arr<Oid> = null;
    let dupCollations: Arr<Oid> = null;
    let slitem: ListCell = null;
    dupColIdx = numbers(Int16Array, numCols);
    dupOperators = numbers(Uint32Array, numCols);
    dupCollations = numbers(Uint32Array, numCols);
    for (let slitem__state = { l: distinctList, i: 0 } as ForEachState; slitem__state.l !== null && slitem__state.i < slitem__state.l.length ? (slitem = ListCell.at(slitem__state.l.elements, slitem__state.i), 1) : (slitem = null, 0); slitem__state.i++) {
      const sortcl: SortGroupClause = slitem.ptr_value;
      const tle: TargetEntry = get_sortgroupclause_tle(sortcl, plan.targetlist);
      dupColIdx[keyno] = tle.resno;
      dupOperators[keyno] = sortcl.eqop;
      dupCollations[keyno] = exprCollation(tle.expr as any as Node);
      keyno++;
    }
    node.dupColIdx = dupColIdx;
    node.dupOperators = dupOperators;
    node.dupCollations = dupCollations;
  }
  node.numGroups = numGroups;
  return node;
}

export function make_bitmap_and(bitmapplans: List): BitmapAnd {
  const node: BitmapAnd = makeNode(BitmapAnd, T_BitmapAnd);
  const plan: Plan = node;
  plan.targetlist = null;
  plan.qual = null;
  plan.lefttree = null;
  plan.righttree = null;
  node.bitmapplans = bitmapplans;
  return node;
}

export function make_bitmap_or(bitmapplans: List): BitmapOr {
  const node: BitmapOr = makeNode(BitmapOr, T_BitmapOr);
  const plan: Plan = node;
  plan.targetlist = null;
  plan.qual = null;
  plan.lefttree = null;
  plan.righttree = null;
  node.bitmapplans = bitmapplans;
  return node;
}

export function make_nestloop(tlist: List, joinclauses: List, otherclauses: List, nestParams: List, lefttree: Plan, righttree: Plan, jointype: JoinType, inner_unique: boolean): NestLoop {
  const node: NestLoop = makeNode(NestLoop, T_NestLoop);
  const plan: Plan = node;
  plan.targetlist = tlist;
  plan.qual = otherclauses;
  plan.lefttree = lefttree;
  plan.righttree = righttree;
  node.jointype = jointype;
  node.inner_unique = inner_unique;
  node.joinqual = joinclauses;
  node.nestParams = nestParams;
  return node;
}

export function make_hashjoin(tlist: List, joinclauses: List, otherclauses: List, hashclauses: List, hashoperators: List, hashcollations: List, hashkeys: List, lefttree: Plan, righttree: Plan, jointype: JoinType, inner_unique: boolean): HashJoin {
  const node: HashJoin = makeNode(HashJoin, T_HashJoin);
  const plan: Plan = node;
  plan.targetlist = tlist;
  plan.qual = otherclauses;
  plan.lefttree = lefttree;
  plan.righttree = righttree;
  node.hashclauses = hashclauses;
  node.hashoperators = hashoperators;
  node.hashcollations = hashcollations;
  node.hashkeys = hashkeys;
  node.jointype = jointype;
  node.inner_unique = inner_unique;
  node.joinqual = joinclauses;
  return node;
}

export function make_hash(lefttree: Plan, hashkeys: List, skewTable: Oid, skewColumn: AttrNumber, skewInherit: boolean): Hash {
  const node: Hash = makeNode(Hash, T_Hash);
  const plan: Plan = node;
  plan.targetlist = lefttree.targetlist;
  plan.qual = null;
  plan.lefttree = lefttree;
  plan.righttree = null;
  node.hashkeys = hashkeys;
  node.skewTable = skewTable;
  node.skewColumn = skewColumn;
  node.skewInherit = skewInherit;
  return node;
}

export function make_mergejoin(tlist: List, joinclauses: List, otherclauses: List, mergeclauses: List, mergefamilies: Arr<Oid>, mergecollations: Arr<Oid>, mergereversals: Arr<boolean>, mergenullsfirst: Arr<boolean>, lefttree: Plan, righttree: Plan, jointype: JoinType, inner_unique: boolean, skip_mark_restore: boolean): MergeJoin {
  const node: MergeJoin = makeNode(MergeJoin, T_MergeJoin);
  const plan: Plan = node;
  plan.targetlist = tlist;
  plan.qual = otherclauses;
  plan.lefttree = lefttree;
  plan.righttree = righttree;
  node.skip_mark_restore = skip_mark_restore;
  node.mergeclauses = mergeclauses;
  node.mergeFamilies = mergefamilies;
  node.mergeCollations = mergecollations;
  node.mergeReversals = mergereversals;
  node.mergeNullsFirst = mergenullsfirst;
  node.jointype = jointype;
  node.inner_unique = inner_unique;
  node.joinqual = joinclauses;
  return node;
}

/**
 * make_sort --- basic routine to build a Sort plan node
 *
 * Caller must have built the sortColIdx, sortOperators, collations, and
 * nullsFirst arrays already.
 */
export function make_sort(lefttree: Plan, numCols: number, sortColIdx: Arr<AttrNumber>, sortOperators: Arr<Oid>, collations: Arr<Oid>, nullsFirst: Arr<boolean>): Sort {
  let node: Sort = null;
  let plan: Plan = null;
  node = makeNode(Sort, T_Sort);
  plan = node;
  plan.targetlist = lefttree.targetlist;
  plan.disabled_nodes = lefttree.disabled_nodes + +(enable_sort === false);
  plan.qual = null;
  plan.lefttree = lefttree;
  plan.righttree = null;
  node.numCols = numCols;
  node.sortColIdx = sortColIdx;
  node.sortOperators = sortOperators;
  node.collations = collations;
  node.nullsFirst = nullsFirst;
  return node;
}

/**
 * make_incrementalsort --- basic routine to build an IncrementalSort plan node
 *
 * Caller must have built the sortColIdx, sortOperators, collations, and
 * nullsFirst arrays already.
 */
export function make_incrementalsort(lefttree: Plan, numCols: number, nPresortedCols: number, sortColIdx: Arr<AttrNumber>, sortOperators: Arr<Oid>, collations: Arr<Oid>, nullsFirst: Arr<boolean>): IncrementalSort {
  let node: IncrementalSort = null;
  let plan: Plan = null;
  node = makeNode(IncrementalSort, T_IncrementalSort);
  plan = node;
  plan.targetlist = lefttree.targetlist;
  plan.qual = null;
  plan.lefttree = lefttree;
  plan.righttree = null;
  node.nPresortedCols = nPresortedCols;
  node.numCols = numCols;
  node.sortColIdx = sortColIdx;
  node.sortOperators = sortOperators;
  node.collations = collations;
  node.nullsFirst = nullsFirst;
  return node;
}

/**
 * prepare_sort_from_pathkeys
 *   Prepare to sort according to given pathkeys
 *
 * This is used to set up for Sort, MergeAppend, and Gather Merge nodes.  It
 * calculates the executor's representation of the sort key information, and
 * adjusts the plan targetlist if needed to add resjunk sort columns.
 *
 * Input parameters:
 *   'root' is the PlannerInfo, needed to replace lateral references
 *   'lefttree' is the plan node which yields input tuples
 *   'pathkeys' is the list of pathkeys by which the result is to be sorted
 *   'relids' identifies the relation being sorted, or is NULL
 *   'reqColIdx' is NULL or an array of required sort key column numbers
 *   'adjust_tlist_in_place' is true if lefttree must be modified in-place
 *
 * We must convert the pathkey information into arrays of sort key column
 * numbers, sort operator OIDs, collation OIDs, and nulls-first flags,
 * which is the representation the executor wants.  These are returned into
 * the output parameters *p_numsortkeys etc.
 *
 * When looking for matches to an EquivalenceClass's members, we will only
 * consider child EC members if they belong to given 'relids'.  This protects
 * against possible incorrect matches to child expressions that contain no
 * Vars.  When computing a sort expression for a child relation, we will not
 * use parent EC members either, since their PlaceHolderVars could falsely
 * match the translated ones in the child's tlist.
 *
 * If reqColIdx isn't NULL then it contains sort key column numbers that
 * we should match.  This is used when making child plans for a MergeAppend;
 * it's an error if we can't match the columns.
 *
 * If the pathkeys include expressions that aren't simple Vars, we will
 * usually need to add resjunk items to the input plan's targetlist to
 * compute these expressions, since a Sort or MergeAppend node itself won't
 * do any such calculations.  If the input plan type isn't one that can do
 * projections, this means adding a Result node just to do the projection.
 * However, the caller can pass adjust_tlist_in_place = true to force the
 * lefttree tlist to be modified in-place regardless of whether the node type
 * can project --- we use this for fixing the tlist of MergeAppend itself.
 *
 * Returns the node which is to be the input to the Sort (either lefttree,
 * or a Result stacked atop lefttree).
 */
export function prepare_sort_from_pathkeys(root: PlannerInfo, lefttree: Plan, pathkeys: List, relids: Bitmapset, reqColIdx: Arr<AttrNumber>, adjust_tlist_in_place: boolean, p_numsortkeys: Arr<number>, p_sortColIdx: Arr<Arr<AttrNumber>>, p_sortOperators: Arr<Arr<Oid>>, p_collations: Arr<Arr<Oid>>, p_nullsFirst: Arr<Arr<boolean>>): Plan {
  let tlist: List = lefttree.targetlist;
  let i: ListCell = null;
  let numsortkeys: number = 0;
  let sortColIdx: Arr<AttrNumber> = null;
  let sortOperators: Arr<Oid> = null;
  let collations: Arr<Oid> = null;
  let nullsFirst: Arr<boolean> = null;
  // We will need at most list_length(pathkeys) sort columns; possibly less
  numsortkeys = list_length(pathkeys);
  sortColIdx = numbers(Int16Array, numsortkeys);
  sortOperators = numbers(Uint32Array, numsortkeys);
  collations = numbers(Uint32Array, numsortkeys);
  nullsFirst = newArray(numsortkeys, false);
  numsortkeys = 0;
  for (let i__state = { l: pathkeys, i: 0 } as ForEachState; i__state.l !== null && i__state.i < i__state.l.length ? (i = ListCell.at(i__state.l.elements, i__state.i), 1) : (i = null, 0); i__state.i++) {
    const pathkey: PathKey = i.ptr_value;
    const ec: EquivalenceClass = pathkey.pk_eclass;
    let em: EquivalenceMember = null;
    let tle: TargetEntry = null;
    let sortexpr: Node = null;
    let pk_datatype: Oid = InvalidOid;
    let sortop: Oid = 0;
    let j: ListCell = null;
    if (ec.ec_has_volatile) {
      // If the pathkey's EquivalenceClass is volatile, then it must
      // have come from an ORDER BY clause, and we have to match it to
      // that same targetlist entry.
      if (ec.ec_sortref === 0) {
        // can't happen
        throw elog(21, $c, 6264, 'prepare_sort_from_pathkeys')("volatile EquivalenceClass has no sortref");
      }
      tle = get_sortgroupref_tle(ec.ec_sortref, tlist);
      pk_datatype = list_nth_cell(ec.ec_members, 0).ptr_value.em_datatype;
    } else if (reqColIdx !== null) {
      // If we are given a sort column number to match, only consider
      // the single TLE at that position.  It's possible that there is
      // no such TLE, in which case fall through and generate a resjunk
      // targetentry (we assume this must have happened in the parent
      // plan as well).  If there is a TLE but it doesn't match the
      // pathkey's EC, we do the same, which is probably the wrong thing
      // but we'll leave it to caller to complain about the mismatch.
      tle = get_tle_by_resno(tlist, reqColIdx[numsortkeys]);
      if (tle) {
        em = find_ec_member_matching_expr(ec, tle.expr, relids);
        if (em) {
          // found expr at right place in tlist
          pk_datatype = em.em_datatype;
        } else {
          tle = null;
        }
      }
    } else {
      // Otherwise, we can sort by any non-constant expression listed in
      // the pathkey's EquivalenceClass.  For now, we take the first
      // tlist item found in the EC. If there's no match, we'll generate
      // a resjunk entry using the first EC member that is an expression
      // in the input's vars.
      //
      // XXX if we have a choice, is there any way of figuring out which
      // might be cheapest to execute?  (For example, int4lt is likely
      // much cheaper to execute than numericlt, but both might appear
      // in the same equivalence class...)  Not clear that we ever will
      // have an interesting choice in practice, so it may not matter.
      for (let j__state = { l: tlist, i: 0 } as ForEachState; j__state.l !== null && j__state.i < j__state.l.length ? (j = ListCell.at(j__state.l.elements, j__state.i), 1) : (j = null, 0); j__state.i++) {
        tle = j.ptr_value;
        em = find_ec_member_matching_expr(ec, tle.expr, relids);
        if (em) {
          // found expr already in tlist
          pk_datatype = em.em_datatype;
          break;
        }
        tle = null;
      }
    }
    if (tle === null) {
      // No matching tlist item; look for a computable expression.
      em = find_computable_ec_member(null, ec, tlist, relids, false);
      if (em === null) {
        throw elog(21, $c, 6330, 'prepare_sort_from_pathkeys')("could not find pathkey item to sort");
      }
      pk_datatype = em.em_datatype;
      // Do we need to insert a Result node?
      if (!adjust_tlist_in_place && !is_projection_capable_plan(lefttree)) {
        // copy needed so we don't modify input's tlist below
        tlist = copyObjectImpl(tlist);
        lefttree = inject_projection_plan(lefttree, tlist, lefttree.parallel_safe);
      }
      // Don't bother testing is_projection_capable_plan again
      adjust_tlist_in_place = true;
      // Add resjunk entry to input's tlist, replacing lateral
      // references.
      sortexpr = replace_nestloop_params(root, em.em_expr as any as Node);
      tle = makeTargetEntry(copyObjectImpl(sortexpr as any as Expr), toInt16(list_length(tlist) + 1), null, true);
      tlist = lappend(tlist, tle);
      lefttree.targetlist = tlist; // just in case NIL before
    }
    // Look up the correct sort operator from the PathKey's slightly
    // abstracted representation.
    sortop = get_opfamily_member_for_cmptype(pathkey.pk_opfamily, pk_datatype, pk_datatype, pathkey.pk_cmptype);
    if (sortop === 0) { // should not happen
      throw elog(21, $c, 6370, 'prepare_sort_from_pathkeys')("missing operator %d(%u,%u) in opfamily %u", pathkey.pk_cmptype, pk_datatype, pk_datatype, pathkey.pk_opfamily);
    }
    // Add the column to the sort arrays
    sortColIdx[numsortkeys] = tle.resno;
    sortOperators[numsortkeys] = sortop;
    collations[numsortkeys] = ec.ec_collation;
    nullsFirst[numsortkeys] = pathkey.pk_nulls_first;
    numsortkeys++;
  }
  // Return results
  p_numsortkeys[0] = numsortkeys;
  p_sortColIdx[0] = sortColIdx;
  p_sortOperators[0] = sortOperators;
  p_collations[0] = collations;
  p_nullsFirst[0] = nullsFirst;
  return lefttree;
}

/**
 * make_sort_from_pathkeys
 *   Create sort plan to sort according to given pathkeys
 *
 *   'root' is the PlannerInfo required by prepare_sort_from_pathkeys()
 *   'lefttree' is the node which yields input tuples
 *   'pathkeys' is the list of pathkeys by which the result is to be sorted
 *   'relids' is the set of relations required by prepare_sort_from_pathkeys()
 */
export function make_sort_from_pathkeys(root: PlannerInfo, lefttree: Plan, pathkeys: List, relids: Bitmapset): Sort {
  const numsortkeys = [0];
  const sortColIdx = [null] as Arr<Arr<AttrNumber>>;
  const sortOperators = [null] as Arr<Arr<Oid>>;
  const collations = [null] as Arr<Arr<Oid>>;
  const nullsFirst = [null] as Arr<Arr<boolean>>;
  // Compute sort column info, and adjust lefttree as needed
  lefttree = prepare_sort_from_pathkeys(root, lefttree, pathkeys, relids, null, false, numsortkeys, sortColIdx, sortOperators, collations, nullsFirst);
  // Now build the Sort node
  return make_sort(lefttree, numsortkeys[0], sortColIdx[0], sortOperators[0], collations[0], nullsFirst[0]);
}

/**
 * make_incrementalsort_from_pathkeys
 *   Create sort plan to sort according to given pathkeys
 *
 *   'root' is the PlannerInfo required by prepare_sort_from_pathkeys()
 *   'lefttree' is the node which yields input tuples
 *   'pathkeys' is the list of pathkeys by which the result is to be sorted
 *   'relids' is the set of relations required by prepare_sort_from_pathkeys()
 *   'nPresortedCols' is the number of presorted columns in input tuples
 */
export function make_incrementalsort_from_pathkeys(root: PlannerInfo, lefttree: Plan, pathkeys: List, relids: Bitmapset, nPresortedCols: number): IncrementalSort {
  const numsortkeys = [0];
  const sortColIdx = [null] as Arr<Arr<AttrNumber>>;
  const sortOperators = [null] as Arr<Arr<Oid>>;
  const collations = [null] as Arr<Arr<Oid>>;
  const nullsFirst = [null] as Arr<Arr<boolean>>;
  // Compute sort column info, and adjust lefttree as needed
  lefttree = prepare_sort_from_pathkeys(root, lefttree, pathkeys, relids, null, false, numsortkeys, sortColIdx, sortOperators, collations, nullsFirst);
  // Now build the Sort node
  return make_incrementalsort(lefttree, numsortkeys[0], nPresortedCols, sortColIdx[0], sortOperators[0], collations[0], nullsFirst[0]);
}

/**
 * make_sort_from_sortclauses
 *   Create sort plan to sort according to given sortclauses
 *
 *   'sortcls' is a list of SortGroupClauses
 *   'lefttree' is the node which yields input tuples
 */
export function make_sort_from_sortclauses(sortcls: List, lefttree: Plan): Sort {
  const sub_tlist: List = lefttree.targetlist;
  let l: ListCell = null;
  let numsortkeys: number = 0;
  let sortColIdx: Arr<AttrNumber> = null;
  let sortOperators: Arr<Oid> = null;
  let collations: Arr<Oid> = null;
  let nullsFirst: Arr<boolean> = null;
  // Convert list-ish representation to arrays wanted by executor
  numsortkeys = list_length(sortcls);
  sortColIdx = numbers(Int16Array, numsortkeys);
  sortOperators = numbers(Uint32Array, numsortkeys);
  collations = numbers(Uint32Array, numsortkeys);
  nullsFirst = newArray(numsortkeys, false);
  numsortkeys = 0;
  for (let l__state = { l: sortcls, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const sortcl: SortGroupClause = l.ptr_value;
    const tle: TargetEntry = get_sortgroupclause_tle(sortcl, sub_tlist);
    sortColIdx[numsortkeys] = tle.resno;
    sortOperators[numsortkeys] = sortcl.sortop;
    collations[numsortkeys] = exprCollation(tle.expr as any as Node);
    nullsFirst[numsortkeys] = sortcl.nulls_first;
    numsortkeys++;
  }
  return make_sort(lefttree, numsortkeys, sortColIdx, sortOperators, collations, nullsFirst);
}

/**
 * make_sort_from_groupcols
 *   Create sort plan to sort based on grouping columns
 *
 * 'groupcls' is the list of SortGroupClauses
 * 'grpColIdx' gives the column numbers to use
 *
 * This might look like it could be merged with make_sort_from_sortclauses,
 * but presently we *must* use the grpColIdx[] array to locate sort columns,
 * because the child plan's tlist is not marked with ressortgroupref info
 * appropriate to the grouping node.  So, only the sort ordering info
 * is used from the SortGroupClause entries.
 */
export function make_sort_from_groupcols(groupcls: List, grpColIdx: Arr<AttrNumber>, lefttree: Plan): Sort {
  const sub_tlist: List = lefttree.targetlist;
  let l: ListCell = null;
  let numsortkeys: number = 0;
  let sortColIdx: Arr<AttrNumber> = null;
  let sortOperators: Arr<Oid> = null;
  let collations: Arr<Oid> = null;
  let nullsFirst: Arr<boolean> = null;
  // Convert list-ish representation to arrays wanted by executor
  numsortkeys = list_length(groupcls);
  sortColIdx = numbers(Int16Array, numsortkeys);
  sortOperators = numbers(Uint32Array, numsortkeys);
  collations = numbers(Uint32Array, numsortkeys);
  nullsFirst = newArray(numsortkeys, false);
  numsortkeys = 0;
  for (let l__state = { l: groupcls, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const grpcl: SortGroupClause = l.ptr_value;
    const tle: TargetEntry = get_tle_by_resno(sub_tlist, grpColIdx[numsortkeys]);
    if (tle === null) {
      throw elog(21, $c, 6549, 'make_sort_from_groupcols')("could not retrieve tle for sort-from-groupcols");
    }
    sortColIdx[numsortkeys] = tle.resno;
    sortOperators[numsortkeys] = grpcl.sortop;
    collations[numsortkeys] = exprCollation(tle.expr as any as Node);
    nullsFirst[numsortkeys] = grpcl.nulls_first;
    numsortkeys++;
  }
  return make_sort(lefttree, numsortkeys, sortColIdx, sortOperators, collations, nullsFirst);
}

export function make_material(lefttree: Plan): Material {
  const node: Material = makeNode(Material, T_Material);
  const plan: Plan = node;
  plan.targetlist = lefttree.targetlist;
  plan.qual = null;
  plan.lefttree = lefttree;
  plan.righttree = null;
  return node;
}

/**
 * materialize_finished_plan: stick a Material node atop a completed plan
 *
 * There are a couple of places where we want to attach a Material node
 * after completion of create_plan(), without any MaterialPath path.
 * Those places should probably be refactored someday to do this on the
 * Path representation, but it's not worth the trouble yet.
 */
export function materialize_finished_plan(subplan: Plan): Plan {
  let matplan: Plan = null;
  // dummy for cost_material
  const initplan_cost = [0];
  const unsafe_initplans = [false];
  matplan = make_material(subplan);
  // XXX horrid kluge: if there are any initPlans attached to the subplan,
  // move them up to the Material node, which is now effectively the top
  // plan node in its query level.  This prevents failure in
  // SS_finalize_plan(), which see for comments.
  matplan.initPlan = subplan.initPlan;
  subplan.initPlan = null;
  // Move the initplans' cost delta, as well
  SS_compute_initplan_cost(matplan.initPlan, initplan_cost, unsafe_initplans);
  subplan.startup_cost -= initplan_cost[0];
  subplan.total_cost -= initplan_cost[0];
  const matpath = new Path();
  // Set cost data
  cost_material(matpath, enable_material, subplan.disabled_nodes, subplan.startup_cost, subplan.total_cost, subplan.plan_rows, subplan.plan_width);
  matplan.disabled_nodes = subplan.disabled_nodes;
  matplan.startup_cost = matpath.startup_cost + initplan_cost[0];
  matplan.total_cost = matpath.total_cost + initplan_cost[0];
  matplan.plan_rows = subplan.plan_rows;
  matplan.plan_width = subplan.plan_width;
  matplan.parallel_aware = false;
  matplan.parallel_safe = subplan.parallel_safe;
  return matplan;
}

export function make_memoize(lefttree: Plan, hashoperators: Arr<Oid>, collations: Arr<Oid>, param_exprs: List, singlerow: boolean, binary_mode: boolean, est_entries: number, keyparamids: Bitmapset, est_calls: Cardinality, est_unique_keys: Cardinality, est_hit_ratio: number): Memoize {
  const node: Memoize = makeNode(Memoize, T_Memoize);
  const plan: Plan = node;
  plan.targetlist = lefttree.targetlist;
  plan.qual = null;
  plan.lefttree = lefttree;
  plan.righttree = null;
  node.numKeys = list_length(param_exprs);
  node.hashOperators = hashoperators;
  node.collations = collations;
  node.param_exprs = param_exprs;
  node.singlerow = singlerow;
  node.binary_mode = binary_mode;
  node.est_entries = est_entries;
  node.keyparamids = keyparamids;
  node.est_calls = est_calls;
  node.est_unique_keys = est_unique_keys;
  node.est_hit_ratio = est_hit_ratio;
  return node;
}

export function make_agg(tlist: List, qual: List, aggstrategy: AggStrategy, aggsplit: AggSplit, numGroupCols: number, grpColIdx: Arr<AttrNumber>, grpOperators: Arr<Oid>, grpCollations: Arr<Oid>, groupingSets: List, chain: List, numGroups: Cardinality, transitionSpace: number, lefttree: Plan): Agg {
  const node: Agg = makeNode(Agg, T_Agg);
  const plan: Plan = node;
  node.aggstrategy = aggstrategy;
  node.aggsplit = aggsplit;
  node.numCols = numGroupCols;
  node.grpColIdx = grpColIdx;
  node.grpOperators = grpOperators;
  node.grpCollations = grpCollations;
  node.numGroups = numGroups;
  node.transitionSpace = BigInt(transitionSpace);
  node.aggParams = null; // SS_finalize_plan() will fill this
  node.groupingSets = groupingSets;
  node.chain = chain;
  plan.qual = qual;
  plan.targetlist = tlist;
  plan.lefttree = lefttree;
  plan.righttree = null;
  return node;
}

export function make_windowagg(tlist: List, wc: WindowClause, partNumCols: number, partColIdx: Arr<AttrNumber>, partOperators: Arr<Oid>, partCollations: Arr<Oid>, ordNumCols: number, ordColIdx: Arr<AttrNumber>, ordOperators: Arr<Oid>, ordCollations: Arr<Oid>, runCondition: List, qual: List, topWindow: boolean, lefttree: Plan): WindowAgg {
  const node: WindowAgg = makeNode(WindowAgg, T_WindowAgg);
  const plan: Plan = node;
  node.winname = wc.name;
  node.winref = wc.winref;
  node.partNumCols = partNumCols;
  node.partColIdx = partColIdx;
  node.partOperators = partOperators;
  node.partCollations = partCollations;
  node.ordNumCols = ordNumCols;
  node.ordColIdx = ordColIdx;
  node.ordOperators = ordOperators;
  node.ordCollations = ordCollations;
  node.frameOptions = wc.frameOptions;
  node.startOffset = wc.startOffset;
  node.endOffset = wc.endOffset;
  node.runCondition = runCondition;
  // a duplicate of the above for EXPLAIN
  node.runConditionOrig = runCondition;
  node.startInRangeFunc = wc.startInRangeFunc;
  node.endInRangeFunc = wc.endInRangeFunc;
  node.inRangeColl = wc.inRangeColl;
  node.inRangeAsc = wc.inRangeAsc;
  node.inRangeNullsFirst = wc.inRangeNullsFirst;
  node.topWindow = topWindow;
  plan.targetlist = tlist;
  plan.lefttree = lefttree;
  plan.righttree = null;
  plan.qual = qual;
  return node;
}

export function make_group(tlist: List, qual: List, numGroupCols: number, grpColIdx: Arr<AttrNumber>, grpOperators: Arr<Oid>, grpCollations: Arr<Oid>, lefttree: Plan): Group {
  const node: Group = makeNode(Group, T_Group);
  const plan: Plan = node;
  node.numCols = numGroupCols;
  node.grpColIdx = grpColIdx;
  node.grpOperators = grpOperators;
  node.grpCollations = grpCollations;
  plan.qual = qual;
  plan.targetlist = tlist;
  plan.lefttree = lefttree;
  plan.righttree = null;
  return node;
}

/**
 * pathkeys is a list of PathKeys, identifying the sort columns and semantics.
 * The input plan must already be sorted accordingly.
 *
 * relids identifies the child relation being unique-ified, if any.
 */
export function make_unique_from_pathkeys(lefttree: Plan, pathkeys: List, numCols: number, relids: Bitmapset): Unique {
  const node: Unique = makeNode(Unique, T_Unique);
  const plan: Plan = node;
  let keyno: number = 0;
  let uniqColIdx: Arr<AttrNumber> = null;
  let uniqOperators: Arr<Oid> = null;
  let uniqCollations: Arr<Oid> = null;
  let lc: ListCell = null;
  plan.targetlist = lefttree.targetlist;
  plan.qual = null;
  plan.lefttree = lefttree;
  plan.righttree = null;
  // Convert pathkeys list into arrays of attr indexes and equality
  // operators, as wanted by executor.  This has a lot in common with
  // prepare_sort_from_pathkeys ... maybe unify sometime?
  uniqColIdx = numbers(Int16Array, numCols);
  uniqOperators = numbers(Uint32Array, numCols);
  uniqCollations = numbers(Uint32Array, numCols);
  for (let lc__state = { l: pathkeys, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const pathkey: PathKey = lc.ptr_value;
    const ec: EquivalenceClass = pathkey.pk_eclass;
    let em: EquivalenceMember = null;
    let tle: TargetEntry = null;
    let pk_datatype: Oid = InvalidOid;
    let eqop: Oid = 0;
    let j: ListCell = null;
    // Ignore pathkeys beyond the specified number of columns
    if (keyno >= numCols) {
      break;
    }
    if (ec.ec_has_volatile) {
      // If the pathkey's EquivalenceClass is volatile, then it must
      // have come from an ORDER BY clause, and we have to match it to
      // that same targetlist entry.
      if (ec.ec_sortref === 0) {
        // can't happen
        throw elog(21, $c, 6809, 'make_unique_from_pathkeys')("volatile EquivalenceClass has no sortref");
      }
      tle = get_sortgroupref_tle(ec.ec_sortref, plan.targetlist);
      pk_datatype = list_nth_cell(ec.ec_members, 0).ptr_value.em_datatype;
    } else {
      // Otherwise, we can use any non-constant expression listed in the
      // pathkey's EquivalenceClass.  For now, we take the first tlist
      // item found in the EC.
      for (let j__state = { l: plan.targetlist, i: 0 } as ForEachState; j__state.l !== null && j__state.i < j__state.l.length ? (j = ListCell.at(j__state.l.elements, j__state.i), 1) : (j = null, 0); j__state.i++) {
        tle = j.ptr_value;
        em = find_ec_member_matching_expr(ec, tle.expr, relids);
        if (em) {
          // found expr already in tlist
          pk_datatype = em.em_datatype;
          break;
        }
        tle = null;
      }
    }
    if (tle === null) {
      throw elog(21, $c, 6837, 'make_unique_from_pathkeys')("could not find pathkey item to sort");
    }
    // Look up the correct equality operator from the PathKey's slightly
    // abstracted representation.
    eqop = get_opfamily_member_for_cmptype(pathkey.pk_opfamily, pk_datatype, pk_datatype, COMPARE_EQ);
    if (eqop === 0) { // should not happen
      throw elog(21, $c, 6848, 'make_unique_from_pathkeys')("missing operator %d(%u,%u) in opfamily %u", COMPARE_EQ, pk_datatype, pk_datatype, pathkey.pk_opfamily);
    }
    uniqColIdx[keyno] = tle.resno;
    uniqOperators[keyno] = eqop;
    uniqCollations[keyno] = ec.ec_collation;
    keyno++;
  }
  node.numCols = numCols;
  node.uniqColIdx = uniqColIdx;
  node.uniqOperators = uniqOperators;
  node.uniqCollations = uniqCollations;
  return node;
}

export function make_gather(qptlist: List, qpqual: List, nworkers: number, rescan_param: number, single_copy: boolean, subplan: Plan): Gather {
  const node: Gather = makeNode(Gather, T_Gather);
  const plan: Plan = node;
  plan.targetlist = qptlist;
  plan.qual = qpqual;
  plan.lefttree = subplan;
  plan.righttree = null;
  node.num_workers = nworkers;
  node.rescan_param = rescan_param;
  node.single_copy = single_copy;
  node.invisible = false;
  node.initParam = null;
  return node;
}

/**
 * groupList is a list of SortGroupClauses, identifying the targetlist
 * items that should be considered by the SetOp filter.  The input plans must
 * already be sorted accordingly, if we're doing SETOP_SORTED mode.
 */
export function make_setop(cmd: SetOpCmd, strategy: SetOpStrategy, tlist: List, lefttree: Plan, righttree: Plan, groupList: List, numGroups: Cardinality): SetOp {
  const node: SetOp = makeNode(SetOp, T_SetOp);
  const plan: Plan = node;
  const numCols: number = list_length(groupList);
  let keyno: number = 0;
  let cmpColIdx: Arr<AttrNumber> = null;
  let cmpOperators: Arr<Oid> = null;
  let cmpCollations: Arr<Oid> = null;
  let cmpNullsFirst: Arr<boolean> = null;
  let slitem: ListCell = null;
  plan.targetlist = tlist;
  plan.qual = null;
  plan.lefttree = lefttree;
  plan.righttree = righttree;
  // convert SortGroupClause list into arrays of attr indexes and comparison
  // operators, as wanted by executor
  cmpColIdx = numbers(Int16Array, numCols);
  cmpOperators = numbers(Uint32Array, numCols);
  cmpCollations = numbers(Uint32Array, numCols);
  cmpNullsFirst = newArray(numCols, false);
  for (let slitem__state = { l: groupList, i: 0 } as ForEachState; slitem__state.l !== null && slitem__state.i < slitem__state.l.length ? (slitem = ListCell.at(slitem__state.l.elements, slitem__state.i), 1) : (slitem = null, 0); slitem__state.i++) {
    const sortcl: SortGroupClause = slitem.ptr_value;
    const tle: TargetEntry = get_sortgroupclause_tle(sortcl, plan.targetlist);
    cmpColIdx[keyno] = tle.resno;
    if (strategy === SETOP_HASHED) {
      cmpOperators[keyno] = sortcl.eqop;
    } else {
      cmpOperators[keyno] = sortcl.sortop;
    }
    cmpCollations[keyno] = exprCollation(tle.expr as any as Node);
    cmpNullsFirst[keyno] = sortcl.nulls_first;
    keyno++;
  }
  node.cmd = cmd;
  node.strategy = strategy;
  node.numCols = numCols;
  node.cmpColIdx = cmpColIdx;
  node.cmpOperators = cmpOperators;
  node.cmpCollations = cmpCollations;
  node.cmpNullsFirst = cmpNullsFirst;
  node.numGroups = numGroups;
  return node;
}

/**
 * make_lockrows
 *   Build a LockRows plan node
 */
export function make_lockrows(lefttree: Plan, rowMarks: List, epqParam: number): LockRows {
  const node: LockRows = makeNode(LockRows, T_LockRows);
  const plan: Plan = node;
  plan.targetlist = lefttree.targetlist;
  plan.qual = null;
  plan.lefttree = lefttree;
  plan.righttree = null;
  node.rowMarks = rowMarks;
  node.epqParam = epqParam;
  return node;
}

/**
 * make_limit
 *   Build a Limit plan node
 */
export function make_limit(lefttree: Plan, limitOffset: Node, limitCount: Node, limitOption: LimitOption, uniqNumCols: number, uniqColIdx: Arr<AttrNumber>, uniqOperators: Arr<Oid>, uniqCollations: Arr<Oid>): Limit {
  const node: Limit = makeNode(Limit, T_Limit);
  const plan: Plan = node;
  plan.targetlist = lefttree.targetlist;
  plan.qual = null;
  plan.lefttree = lefttree;
  plan.righttree = null;
  node.limitOffset = limitOffset;
  node.limitCount = limitCount;
  node.limitOption = limitOption;
  node.uniqNumCols = uniqNumCols;
  node.uniqColIdx = uniqColIdx;
  node.uniqOperators = uniqOperators;
  node.uniqCollations = uniqCollations;
  return node;
}

/**
 * make_gating_result
 *   Build a Result plan node that performs projection of a subplan, and/or
 *   applies a one time filter (resconstantqual)
 */
export function make_gating_result(tlist: List, resconstantqual: Node, subplan: Plan): Result {
  const node: Result = makeNode(Result, T_Result);
  const plan: Plan = node;
  plan.targetlist = tlist;
  plan.qual = null;
  plan.lefttree = subplan;
  plan.righttree = null;
  node.result_type = RESULT_TYPE_GATING;
  node.resconstantqual = resconstantqual;
  node.relids = null;
  return node;
}

/**
 * make_one_row_result
 *   Build a Result plan node that returns a single row (or possibly no rows,
 *   if the one-time filtered defined by resconstantqual returns false)
 *
 * 'rel' should be this path's RelOptInfo. In essence, we're saying that this
 * Result node generates all the tuples for that RelOptInfo. Note that the same
 * consideration can never arise in make_gating_result(), because in that case
 * the tuples are always coming from some subordinate node.
 */
export function make_one_row_result(tlist: List, resconstantqual: Node, rel: RelOptInfo): Result {
  const node: Result = makeNode(Result, T_Result);
  const plan: Plan = node;
  plan.targetlist = tlist;
  plan.qual = null;
  plan.lefttree = null;
  plan.righttree = null;
  node.result_type = (rel.reloptkind === RELOPT_UPPER_REL || rel.reloptkind === RELOPT_OTHER_UPPER_REL ? RESULT_TYPE_UPPER : rel.reloptkind === RELOPT_JOINREL || rel.reloptkind === RELOPT_OTHER_JOINREL ? RESULT_TYPE_JOIN : RESULT_TYPE_SCAN) >>> 0;
  node.resconstantqual = resconstantqual;
  node.relids = rel.relids;
  return node;
}

/**
 * make_project_set
 *   Build a ProjectSet plan node
 */
export function make_project_set(tlist: List, subplan: Plan): ProjectSet {
  const node: ProjectSet = makeNode(ProjectSet, T_ProjectSet);
  const plan: Plan = node;
  plan.targetlist = tlist;
  plan.qual = null;
  plan.lefttree = subplan;
  plan.righttree = null;
  return node;
}

/**
 * make_modifytable
 *   Build a ModifyTable plan node
 */
export function make_modifytable(root: PlannerInfo, subplan: Plan, operation: CmdType, canSetTag: boolean, nominalRelation: Index, rootRelation: Index, resultRelations: List, updateColnosLists: List, withCheckOptionLists: List, returningLists: List, rowMarks: List, onconflict: OnConflictExpr, mergeActionLists: List, mergeJoinConditions: List, epqParam: number): ModifyTable {
  const node: ModifyTable = makeNode(ModifyTable, T_ModifyTable);
  let returning_old_or_new: boolean = false;
  let returning_old_or_new_valid: boolean = false;
  let transition_tables: boolean = false;
  let transition_tables_valid: boolean = false;
  let fdw_private_list: List = null;
  let direct_modify_plans: Bitmapset = null;
  let lc: ListCell = null;
  let i: number = 0;
  node.lefttree = subplan;
  node.righttree = null;
  node.qual = null;
  // setrefs.c will fill in the targetlist, if needed
  node.targetlist = null;
  node.operation = operation;
  node.canSetTag = canSetTag;
  node.nominalRelation = nominalRelation;
  node.rootRelation = rootRelation;
  node.resultRelations = resultRelations;
  if (onconflict === null) {
    node.onConflictAction = ONCONFLICT_NONE;
    node.onConflictLockStrength = LCS_NONE;
    node.onConflictSet = null;
    node.onConflictCols = null;
    node.onConflictWhere = null;
    node.arbiterIndexes = null;
    node.exclRelRTI = 0;
    node.exclRelTlist = null;
  } else {
    node.onConflictAction = onconflict.action;
    // Lock strength for ON CONFLICT DO SELECT [FOR UPDATE/SHARE]
    node.onConflictLockStrength = onconflict.lockStrength;
    // Here we convert the ON CONFLICT UPDATE tlist, if any, to the
    // executor's convention of having consecutive resno's.  The actual
    // target column numbers are saved in node->onConflictCols.  (This
    // could be done earlier, but there seems no need to.)
    node.onConflictSet = onconflict.onConflictSet;
    node.onConflictCols = extract_update_targetlist_colnos(node.onConflictSet);
    node.onConflictWhere = onconflict.onConflictWhere;
    // If a set of unique index inference elements was provided (an
    // INSERT...ON CONFLICT "inference specification"), then infer
    // appropriate unique indexes (or throw an error if none are
    // available).
    node.arbiterIndexes = infer_arbiter_indexes(root);
    node.exclRelRTI = onconflict.exclRelIndex >>> 0;
    node.exclRelTlist = onconflict.exclRelTlist;
  }
  node.updateColnosLists = updateColnosLists;
  node.withCheckOptionLists = withCheckOptionLists;
  node.returningOldAlias = root.parse.returningOldAlias;
  node.returningNewAlias = root.parse.returningNewAlias;
  node.returningLists = returningLists;
  node.rowMarks = rowMarks;
  node.mergeActionLists = mergeActionLists;
  node.mergeJoinConditions = mergeJoinConditions;
  node.epqParam = epqParam;
  // For each result relation that is a foreign table, allow the FDW to
  // construct private plan data, and accumulate it all into a list.
  fdw_private_list = null;
  direct_modify_plans = null;
  i = 0;
  for (let lc__state = { l: resultRelations, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rti: Index = lc.int_value >>> 0;
    let fdwroutine: FdwRoutine = null;
    let fdw_private: List = null;
    let direct_modify: boolean = false;
    // If possible, we want to get the FdwRoutine from our RelOptInfo for
    // the table.  But sometimes we don't have a RelOptInfo and must get
    // it the hard way.  (In INSERT, the target relation is not scanned,
    // so it's not a baserel; and there are also corner cases for
    // updatable views where the target rel isn't a baserel.)
    if (rti < root.simple_rel_array_size >>> 0 && root.simple_rel_array[rti] !== null) {
      const resultRel: RelOptInfo = root.simple_rel_array[rti];
      fdwroutine = resultRel.fdwroutine;
    } else {
      const rte: RangeTblEntry = root.simple_rte_array ? root.simple_rte_array[rti] : list_nth(root.parse.rtable, (rti - 1) >>> 0 | 0);
      if (rte.rtekind === RTE_RELATION && rte.relkind === RELKIND_FOREIGN_TABLE) {
        // Check if the access to foreign tables is restricted
        if ((restrict_nonsystem_relation_kind & 0x2) !== 0) {
          // there must not be built-in foreign tables
          throw ereport(21, $c, 7212, 'make_modifytable')(errcode(325), errmsg("access to non-system foreign table is restricted"));
        }
        fdwroutine = GetFdwRoutineByRelId(rte.relid);
      } else {
        fdwroutine = null;
      }
    }
    // MERGE is not currently supported for foreign tables.  We already
    // checked that when the table mentioned in the query is foreign; but
    // we can still get here if a partitioned table has a foreign table as
    // partition.  Disallow that now, to avoid an uglier error message
    // later.
    if (operation === CMD_MERGE && fdwroutine !== null) {
      const rte: RangeTblEntry = root.simple_rte_array ? root.simple_rte_array[rti] : list_nth(root.parse.rtable, (rti - 1) >>> 0 | 0);
      throw ereport(21, $c, 7234, 'make_modifytable')(errcode(1088), errmsg("cannot execute MERGE on relation \"%s\"", get_rel_name(rte.relid)), errdetail_relkind_not_supported(rte.relkind));
    }
    // Try to modify the foreign table directly if (1) the FDW provides
    // callback functions needed for that and (2) there are no local
    // structures that need to be run for each modified row: row-level
    // triggers on the foreign table, stored generated columns, WITH CHECK
    // OPTIONs from parent views, Vars returning OLD/NEW in the RETURNING
    // list, or transition tables on the named relation.
    direct_modify = false;
    if (fdwroutine !== null && fdwroutine.PlanDirectModify !== null && fdwroutine.BeginDirectModify !== null && fdwroutine.IterateDirectModify !== null && fdwroutine.EndDirectModify !== null && withCheckOptionLists === null && !has_row_triggers(root, rti, operation) && !has_stored_generated_columns(root, rti)) {
      // returning_old_or_new and transition_tables are the same for all
      // result relations, respectively
      if (!returning_old_or_new_valid) {
        returning_old_or_new = contain_vars_returning_old_or_new(root.parse.returningList as any as Node);
        returning_old_or_new_valid = true;
      }
      if (!returning_old_or_new) {
        if (!transition_tables_valid) {
          transition_tables = has_transition_tables(root, nominalRelation, operation);
          transition_tables_valid = true;
        }
        if (!transition_tables) {
          direct_modify = fdwroutine.PlanDirectModify(root, node, rti, i);
        }
      }
    }
    if (direct_modify) {
      direct_modify_plans = bms_add_member(direct_modify_plans, i);
    }
    if (!direct_modify && fdwroutine !== null && fdwroutine.PlanForeignModify !== null) {
      fdw_private = fdwroutine.PlanForeignModify(root, node, rti, i);
    } else {
      fdw_private = null;
    }
    fdw_private_list = lappend(fdw_private_list, fdw_private);
    i++;
  }
  node.fdwPrivLists = fdw_private_list;
  node.fdwDirectModifyPlans = direct_modify_plans;
  return node;
}

/**
 * is_projection_capable_path
 *   Check whether a given Path node is able to do projection.
 */
export function is_projection_capable_path(path: Path): boolean {
  // Most plan types can project, so just list the ones that can't
  switch (path.pathtype) {
    case T_Hash:
    case T_Material:
    case T_Memoize:
    case T_Sort:
    case T_IncrementalSort:
    case T_Unique:
    case T_SetOp:
    case T_LockRows:
    case T_Limit:
    case T_ModifyTable:
    case T_MergeAppend:
    case T_RecursiveUnion:
      return false;
    case T_CustomScan:
      if ((path as any as CustomPath).flags & CUSTOMPATH_SUPPORT_PROJECTION) {
        return true;
      }
      return false;
    case T_Append:
      // Append can't project, but if an AppendPath is being used to
      // represent a dummy path, what will actually be generated is a
      // Result which can project.
      return (path as any as Node).type === T_AppendPath && (path as any as AppendPath).subpaths === null;
    case T_ProjectSet:
      // Although ProjectSet certainly projects, say "no" because we
      // don't want the planner to randomly replace its tlist with
      // something else; the SRFs have to stay at top level.  This might
      // get relaxed later.
      return false;
    default:
      break;
  }
  return true;
}

/**
 * is_projection_capable_plan
 *   Check whether a given Plan node is able to do projection.
 */
export function is_projection_capable_plan(plan: Plan): boolean {
  // Most plan types can project, so just list the ones that can't
  switch ((plan as any as Node).type) {
    case T_Hash:
    case T_Material:
    case T_Memoize:
    case T_Sort:
    case T_Unique:
    case T_SetOp:
    case T_LockRows:
    case T_Limit:
    case T_ModifyTable:
    case T_Append:
    case T_MergeAppend:
    case T_RecursiveUnion:
      return false;
    case T_CustomScan:
      if ((plan as any as CustomScan).flags & CUSTOMPATH_SUPPORT_PROJECTION) {
        return true;
      }
      return false;
    case T_ProjectSet:
      // Although ProjectSet certainly projects, say "no" because we
      // don't want the planner to randomly replace its tlist with
      // something else; the SRFs have to stay at top level.  This might
      // get relaxed later.
      return false;
    default:
      break;
  }
  return true;
}

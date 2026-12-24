// planner.c
//   The query optimizer external interface.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/plan/planner.c
import { index_close, index_open } from '../../access/index/indexam.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { ParallelWorkerNumber } from '../../access/transam/parallel.ts';
import { aclcheck_error } from '../../catalog/aclchk.ts';
import { ExecSupportsBackwardScan } from '../../executor/execAmi.ts';
import { ExecCheckOneRelPerms } from '../../executor/execMain.ts';
import { get_hash_memory_limit } from '../../executor/nodeHash.ts';
import { GetFdwRoutineByRelId } from '../../foreign/foreign.ts';
import { BipartiteMatch, BipartiteMatchFree } from '../../lib/bipartite_match.ts';
import { DiscreteKnapsack } from '../../lib/knapsack.ts';
import { bms_add_member, bms_del_member, bms_del_members, bms_difference, bms_equal, bms_free, bms_is_member, bms_is_subset, bms_make_singleton, bms_membership, bms_next_member, bms_num_members, bms_overlap_list } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { equal } from '../../nodes/equalfuncs.ts';
import { lappend, lappend_int, lcons, list_concat, list_concat_unique, list_concat_unique_ptr, list_copy, list_copy_head, list_delete_int, list_delete_last, list_difference_int, list_free, list_make1_impl, list_member_int, list_member_ptr } from '../../nodes/list.ts';
import { makeConst, makeTargetEntry, make_ands_implicit, make_opclause } from '../../nodes/makefuncs.ts';
import { exprCollation, exprType, expression_returns_set, expression_tree_walker_impl, fix_opfuncids, query_tree_walker_impl } from '../../nodes/nodeFuncs.ts';
import { add_paths_to_append_rel, compute_parallel_worker, generate_useful_gather_paths } from '../path/allpaths.ts';
import { clamp_width_est, compute_gather_rows, cost_qual_eval, cost_qual_eval_node, cost_sort, cpu_operator_cost, enable_bitmapscan, enable_gathermerge, enable_hashagg, enable_hashjoin, enable_incremental_sort, enable_indexonlyscan, enable_indexscan, enable_material, enable_memoize, enable_mergejoin, enable_nestloop, enable_partitionwise_aggregate, enable_partitionwise_join, enable_presorted_aggregate, enable_seqscan, enable_tidscan, max_parallel_workers_per_gather, parallel_setup_cost, parallel_tuple_cost, set_pathtarget_cost_width } from '../path/costsize.ts';
import { is_dummy_rel } from '../path/joinrels.ts';
import { append_pathkeys, compare_pathkeys, get_useful_group_keys_orderings, make_pathkeys_for_sortclauses, make_pathkeys_for_sortclauses_extended, pathkeys_contained_in, pathkeys_count_contained_in } from '../path/pathkeys.ts';
import { create_plan, materialize_finished_plan } from './createplan.ts';
import { preprocess_minmax_aggregates } from './planagg.ts';
import { query_planner } from './planmain.ts';
import { extract_query_dependencies_walker, set_plan_references } from './setrefs.ts';
import { SS_charge_for_initplans, SS_compute_initplan_cost, SS_finalize_plan, SS_identify_outer_params, SS_process_ctes, SS_process_sublinks, SS_replace_correlation_vars } from './subselect.ts';
import { get_agg_clause_costs, preprocess_aggrefs } from '../prep/prepagg.ts';
import { flatten_simple_union_all, get_relids_in_jointree, preprocess_function_rtes, preprocess_relation_rtes, pull_up_sublinks, pull_up_subqueries, reduce_outer_joins, remove_useless_result_rtes, replace_empty_jointree, transform_MERGE_to_join } from '../prep/prepjointree.ts';
import { canonicalize_qual } from '../prep/prepqual.ts';
import { preprocess_targetlist } from '../prep/preptlist.ts';
import { plan_set_operations } from '../prep/prepunion.ts';
import { adjust_appendrel_attrs, adjust_appendrel_attrs_multilevel, adjust_inherited_attnums_multilevel, find_appinfos_by_relids } from '../util/appendinfo.ts';
import { contain_agg_clause, contain_subplans, contain_volatile_functions, convert_saop_to_hashed_saop, estimate_expression_value, eval_const_expressions, expression_has_grouping_conflict, find_window_functions, is_parallel_safe, max_parallel_hazard } from '../util/clauses.ts';
import { assign_special_exec_param } from '../util/paramassign.ts';
import { add_partial_path, add_path, apply_projection_to_path, compare_fractional_path_costs, create_agg_path, create_append_path, create_gather_merge_path, create_group_path, create_group_result_path, create_groupingsets_path, create_incremental_sort_path, create_index_path, create_limit_path, create_lockrows_path, create_modifytable_path, create_projection_path, create_seqscan_path, create_set_projection_path, create_sort_path, create_unique_path, create_windowagg_path, set_cheapest } from '../util/pathnode.ts';
import { estimate_rel_size, get_relation_data_width } from '../util/plancat.ts';
import { build_simple_rel, fetch_upper_rel, find_base_rel, setup_simple_rel_arrays } from '../util/relnode.ts';
import { add_column_to_pathtarget, add_new_columns_to_pathtarget, copy_pathtarget, create_empty_pathtarget, get_sortgroupclause_tle, get_sortgrouplist_exprs, get_sortgroupref_clause, get_sortgroupref_clause_noerr, grouping_is_hashable, grouping_is_sortable, make_pathtarget_from_tlist, make_tlist_from_pathtarget, split_pathtarget_at_srfs, split_pathtarget_at_srfs_grouping, tlist_member } from '../util/tlist.ts';
import { flatten_group_exprs, flatten_join_alias_vars, pull_var_clause, pull_varnos } from '../util/var.ts';
import { CheckSelectLocking, LCS_asString } from '../../parser/analyze.ts';
import { expand_grouping_sets } from '../../parser/parse_agg.ts';
import { assignSortGroupRef } from '../../parser/parse_clause.ts';
import { addRTEPermissionInfo, getRTEPermissionInfo } from '../../parser/parse_relation.ts';
import { DestroyPartitionDirectory } from '../../partitioning/partdesc.ts';
import { IncrementVarSublevelsUp, remove_nulling_relids } from '../../rewrite/rewriteManip.ts';
import { pgstat_report_plan_id } from '../../utils/activity/backend_status.ts';
import { estimate_hashagg_tablesize, estimate_num_groups } from '../../utils/adt/selfuncs.ts';
import { get_compatible_hash_operators, get_equality_op_for_ordering_op, get_func_support, get_ordering_op_for_equality_op, get_rel_name, get_typavgwidth } from '../../utils/cache/lsyscache.ts';
import { RelationGetIndexExpressions, RelationGetIndexPredicate } from '../../utils/cache/relcache.ts';
import { errcode, errdetail, errmsg } from '../../utils/error/elog.ts';
import { OidFunctionCall1Coll } from '../../utils/fmgr/fmgr.ts';
import { IsUnderPostmaster, maintenance_work_mem, max_parallel_maintenance_workers } from '../../utils/init/globals.ts';
import { CurrentMemoryContext, pstrdup } from '../../utils/mmgr/mcxt.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { ForwardScanDirection } from '../../../include/access/sdir.ts';
import { RELKIND_FOREIGN_TABLE, RELKIND_RELATION, RELKIND_VIEW, RELPERSISTENCE_TEMP } from '../../../include/catalog/pg_class_d.ts';
import { PROPARALLEL_UNSAFE } from '../../../include/catalog/pg_proc_d.ts';
import { BOOLOID, BYTEAOID, INT8OID, INTERNALOID } from '../../../include/catalog/pg_type_d.ts';
import { PGJIT_DEFORM, PGJIT_EXPR, PGJIT_INLINE, PGJIT_NONE, PGJIT_OPT3, PGJIT_PERFORM } from '../../../include/jit/jit.ts';
import { BMS_MULTIPLE } from '../../../include/nodes/bitmapset.ts';
import { LCS_FORKEYSHARE, LCS_FORNOKEYUPDATE, LCS_FORSHARE, LCS_FORUPDATE, LCS_NONE, LockWaitBlock } from '../../../include/nodes/lockoptions.ts';
import { AGGSPLIT_FINAL_DESERIAL, AGGSPLIT_INITIAL_SERIAL, AGGSPLIT_SIMPLE, AGG_HASHED, AGG_MIXED, AGG_PLAIN, AGG_SORTED, CMD_DELETE, CMD_MERGE, CMD_SELECT, CMD_UPDATE, JOIN_ANTI, JOIN_FULL, JOIN_LEFT, JOIN_RIGHT, JOIN_RIGHT_ANTI, LIMIT_OPTION_COUNT, T_Aggref, T_Const, T_FromExpr, T_Gather, T_GroupingSetData, T_IntList, T_JoinDomain, T_JoinExpr, T_List, T_PlaceHolderVar, T_PlanRowMark, T_PlannedStmt, T_PlannerGlobal, T_PlannerInfo, T_Query, T_RangeTblEntry, T_RangeTblRef, T_RelOptInfo, T_RelabelType, T_RollupData, T_SortGroupClause, T_SupportRequestOptimizeWindowClause, T_Var } from '../../../include/nodes/nodes.ts';
import { CURSOR_OPT_FAST_PLAN, CURSOR_OPT_PARALLEL_OK, CURSOR_OPT_SCROLL, OBJECT_VIEW, Query, RTE_FUNCTION, RTE_GROUP, RTE_JOIN, RTE_RELATION, RTE_RESULT, RTE_SUBQUERY, RTE_TABLEFUNC, RTE_VALUES, RangeTblEntry, SortGroupClause } from '../../../include/nodes/parsenodes.ts';
import { AggClauseCosts, FinalPathExtraData, GROUPING_CAN_PARTIAL_AGG, GROUPING_CAN_USE_HASH, GROUPING_CAN_USE_SORT, GroupPathExtraData, GroupingSetData, JoinDomain, PARTITIONWISE_AGGREGATE_FULL, PARTITIONWISE_AGGREGATE_NONE, PARTITIONWISE_AGGREGATE_PARTIAL, PGS_APPEND, PGS_BITMAPSCAN, PGS_CONSIDER_INDEXONLY, PGS_CONSIDER_NONPARTIAL, PGS_CONSIDER_PARTITIONWISE, PGS_FOREIGNJOIN, PGS_GATHER, PGS_GATHER_MERGE, PGS_HASHJOIN, PGS_INDEXONLYSCAN, PGS_INDEXSCAN, PGS_MERGEJOIN_MATERIALIZE, PGS_MERGEJOIN_PLAIN, PGS_MERGE_APPEND, PGS_NESTLOOP_MATERIALIZE, PGS_NESTLOOP_MEMOIZE, PGS_NESTLOOP_PLAIN, PGS_SEQSCAN, PGS_TIDSCAN, Path, PlannerGlobal, PlannerInfo, QualCost, RELOPT_BASEREL, RELOPT_OTHER_JOINREL, RELOPT_OTHER_MEMBER_REL, RELOPT_OTHER_UPPER_REL, RelOptInfo, RollupData, UPPERREL_DISTINCT, UPPERREL_FINAL, UPPERREL_GROUP_AGG, UPPERREL_ORDERED, UPPERREL_PARTIAL_DISTINCT, UPPERREL_PARTIAL_GROUP_AGG, UPPERREL_WINDOW } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { for_each_cell_setup, for_each_from_setup, list_cell_number, list_head, list_last_cell, list_length, list_make_int_cell, list_make_ptr_cell, list_nth, list_nth_cell, lnext } from '../../../include/nodes/pg_list.inline.ts';
import { Gather, PLAN_STMT_STANDARD, PlanRowMark, PlannedStmt, ROW_MARK_COPY, ROW_MARK_EXCLUSIVE, ROW_MARK_KEYSHARE, ROW_MARK_NOKEYEXCLUSIVE, ROW_MARK_REFERENCE, ROW_MARK_SHARE } from '../../../include/nodes/plannodes.ts';
import { Aggref } from '../../../include/nodes/primnodes.ts';
import { SupportRequestOptimizeWindowClause } from '../../../include/nodes/supportnodes.ts';
import { DEBUG_PARALLEL_OFF, DEBUG_PARALLEL_REGRESS, PVC_INCLUDE_AGGREGATES, PVC_INCLUDE_PLACEHOLDERS, PVC_INCLUDE_WINDOWFUNCS, PVC_RECURSE_AGGREGATES, PVC_RECURSE_WINDOWFUNCS } from '../../../include/optimizer/optimizer.ts';
import { AppendPathInput } from '../../../include/optimizer/pathnode.ts';
import { PATHKEYS_BETTER1, PATHKEYS_BETTER2, PATHKEYS_DIFFERENT, PATHKEYS_EQUAL } from '../../../include/optimizer/paths.ts';
import { DEFAULT_CURSOR_TUPLE_FRACTION } from '../../../include/optimizer/planmain.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { AccessShareLock, NoLock } from '../../../include/storage/lockdefs.ts';
import { ACLCHECK_NO_PRIV } from '../../../include/utils/acl.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { Arr, Layout, Ptr, Struct, allocObjs, copyNumbers, elemAt, fillAs, intPtr, makeNode, newArray, newBytes, numbers, sizeof, toInt16, typed } from '../../../runtime/c.ts';
import { DatumGetInt64, DatumGetPointer, Int64GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { floor, strcmp } from '../../../runtime/libc.ts';
import { GetMemoryChunkContext, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import { check_stack_depth, jit_above_cost, jit_enabled, jit_expressions, jit_inline_above_cost, jit_optimize_above_cost, jit_tuple_deforming } from '../../../runtime/sys.ts';
import type { Index } from '../../../include/c.ts';
import type { ExplainState } from '../../../include/commands/explain_state.ts';
import type { FdwRoutine } from '../../../include/foreign/fdwapi.ts';
import type { BipartiteMatchState } from '../../../include/lib/bipartite_match.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { LockClauseStrength } from '../../../include/nodes/lockoptions.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { AggSplit, AggStrategy, Cost, Node } from '../../../include/nodes/nodes.ts';
import type { ParamListInfoData } from '../../../include/nodes/params.ts';
import type { RTEPermissionInfo, RowMarkClause, SetOperationStmt, TableSampleClause, WindowClause, WithCheckOption } from '../../../include/nodes/parsenodes.ts';
import type { AggInfo, AppendRelInfo, GroupByOrdering, IndexOptInfo, IndexPath, PartitionwiseAggregateType, PathKey, PathTarget, PlaceHolderVar, SpecialJoinInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForBothState, ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Plan, RowMarkType } from '../../../include/nodes/plannodes.ts';
import type { Const, Expr, FromExpr, JoinExpr, MergeAction, RelabelType, TableFunc, TargetEntry, Var, WindowFunc, WindowFuncRunCondition } from '../../../include/nodes/primnodes.ts';
import type { WindowFuncLists } from '../../../include/optimizer/clauses.ts';
import type { create_upper_paths_hook_type, planner_hook_type, planner_setup_hook_type, planner_shutdown_hook_type } from '../../../include/optimizer/planner.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const EXPRKIND_TARGET = 1;
export const EXPRKIND_QUAL = 0;
export const EXPRKIND_LIMIT = 6;
export const EXPRKIND_ARBITER_ELEM = 11;
export const EXPRKIND_APPINFO = 7;
export const EXPRKIND_TABLESAMPLE_LATERAL = 10;
export const EXPRKIND_TABLESAMPLE = 9;
export const EXPRKIND_RTFUNC_LATERAL = 3;
export const EXPRKIND_RTFUNC = 2;
export const EXPRKIND_TABLEFUNC_LATERAL = 13;
export const EXPRKIND_TABLEFUNC = 12;
export const EXPRKIND_VALUES_LATERAL = 5;
export const EXPRKIND_VALUES = 4;
export const EXPRKIND_GROUPEXPR = 14;
export const EXPRKIND_PHV = 8;

/** Data specific to grouping sets */
export class grouping_sets_data extends Struct {
  rollups: List = null;
  hash_sets_idx: List = null;
  dNumHashGroups: number = 0;
  any_hashable: boolean = false;
  unsortable_refs: Bitmapset = null;
  unhashable_refs: Bitmapset = null;
  unsortable_sets: List = null;
  tleref_to_colnum_map: Arr<number> = null;
  $copy(s: any): void { this.rollups = s.rollups; this.hash_sets_idx = s.hash_sets_idx; this.dNumHashGroups = s.dNumHashGroups; this.any_hashable = s.any_hashable; this.unsortable_refs = s.unsortable_refs; this.unhashable_refs = s.unhashable_refs; this.unsortable_sets = s.unsortable_sets; this.tleref_to_colnum_map = s.tleref_to_colnum_map; }
  $clear(): void { this.rollups = null; this.hash_sets_idx = null; this.dNumHashGroups = 0; this.any_hashable = false; this.unsortable_refs = null; this.unhashable_refs = null; this.unsortable_sets = null; this.tleref_to_colnum_map = null; }
  static at(p: grouping_sets_data, i: number): grouping_sets_data { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["rollups", 0, "ptr", 0], ["hash_sets_idx", 8, "ptr", 0], ["dNumHashGroups", 16, "f64", 0], ["any_hashable", 24, "bool", 0], ["unsortable_refs", 32, "ptr", 0], ["unhashable_refs", 40, "ptr", 0], ["unsortable_sets", 48, "ptr", 0], ["tleref_to_colnum_map", 56, "ptr", 0]];
}

/**
 * Temporary structure for use during WindowClause reordering in order to be
 * able to sort WindowClauses on partitioning/ordering prefix.
 */
export class WindowClauseSortData extends Struct {
  wc: WindowClause = null;
  uniqueOrder: List = null;
  $copy(s: any): void { this.wc = s.wc; this.uniqueOrder = s.uniqueOrder; }
  $clear(): void { this.wc = null; this.uniqueOrder = null; }
  static at(p: WindowClauseSortData, i: number): WindowClauseSortData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["wc", 0, "ptr", 0], ["uniqueOrder", 8, "ptr", 0]];
}

/** Passthrough data for standard_qp_callback */
export class standard_qp_extra extends Struct {
  /** active windows, if any */
  activeWindows: List = null;
  /** grouping sets data, if any */
  gset_data: grouping_sets_data = null;
  setop: SetOperationStmt = null;
  $copy(s: any): void { this.activeWindows = s.activeWindows; this.gset_data = s.gset_data; this.setop = s.setop; }
  $clear(): void { this.activeWindows = null; this.gset_data = null; this.setop = null; }
  static at(p: standard_qp_extra, i: number): standard_qp_extra { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["activeWindows", 0, "ptr", 0], ["gset_data", 8, "ptr", 0], ["setop", 16, "ptr", 0]];
}

/**
 * Context for find_having_conflicts.  This is the callback context passed to
 * expression_has_grouping_conflict in clauses.c.
 */
export class having_grouping_ctx extends Struct {
  parse: Query = null;
  group_rtindex: Index = 0;
  $copy(s: any): void { this.parse = s.parse; this.group_rtindex = s.group_rtindex; }
  $clear(): void { this.parse = null; this.group_rtindex = 0; }
  static at(p: having_grouping_ctx, i: number): having_grouping_ctx { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["parse", 0, "ptr", 0], ["group_rtindex", 8, "u32", 0]];
}

/** Context for preprocess_subquery_phvs_walker */
export class preprocess_subquery_phvs_context extends Struct {
  root: PlannerInfo = null;
  sublevels_up: number = 0;
  $copy(s: any): void { this.root = s.root; this.sublevels_up = s.sublevels_up; }
  $clear(): void { this.root = null; this.sublevels_up = 0; }
  static at(p: preprocess_subquery_phvs_context, i: number): preprocess_subquery_phvs_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["root", 0, "ptr", 0], ["sublevels_up", 8, "i32", 0]];
}

/** For error reports. */
const $c = 'planner.c';

// GUC parameters
export let cursor_tuple_fraction: number = DEFAULT_CURSOR_TUPLE_FRACTION;
export function set_cursor_tuple_fraction(v: number): number { return (cursor_tuple_fraction = v); }

export let debug_parallel_query: number = DEBUG_PARALLEL_OFF;
export function set_debug_parallel_query(v: number): number { return (debug_parallel_query = v); }

export let parallel_leader_participation: boolean = true;
export function set_parallel_leader_participation(v: boolean): boolean { return (parallel_leader_participation = v); }

export let enable_distinct_reordering: boolean = true;
export function set_enable_distinct_reordering(v: boolean): boolean { return (enable_distinct_reordering = v); }

// Hook for plugins to get control in planner()
export let planner_hook: planner_hook_type = null;
export function set_planner_hook(v: planner_hook_type): planner_hook_type { return (planner_hook = v); }

// Hook for plugins to get control after PlannerGlobal is initialized
export let planner_setup_hook: planner_setup_hook_type = null;
export function set_planner_setup_hook(v: planner_setup_hook_type): planner_setup_hook_type { return (planner_setup_hook = v); }

// Hook for plugins to get control before PlannerGlobal is discarded
export let planner_shutdown_hook: planner_shutdown_hook_type = null;
export function set_planner_shutdown_hook(v: planner_shutdown_hook_type): planner_shutdown_hook_type { return (planner_shutdown_hook = v); }

// Hook for plugins to get control when grouping_planner() plans upper rels
export let create_upper_paths_hook: create_upper_paths_hook_type = null;
export function set_create_upper_paths_hook(v: create_upper_paths_hook_type): create_upper_paths_hook_type { return (create_upper_paths_hook = v); }

// Expression kind codes for preprocess_expression

// Data specific to grouping sets

// Temporary structure for use during WindowClause reordering in order to be
// able to sort WindowClauses on partitioning/ordering prefix.

// A List of unique ordering/partitioning
// clauses per Window

// Passthrough data for standard_qp_callback

// active windows, if any

// grouping sets data, if any

// parent set operation or NULL if not a
// subquery belonging to a set operation

// Context for find_having_conflicts.  This is the callback context passed to
// expression_has_grouping_conflict in clauses.c.

// Context for preprocess_subquery_phvs_walker

// Local functions

/**
 *    Query optimizer entry point
 *
 * Inputs:
 * parse: an analyzed-and-rewritten query tree for an optimizable statement
 * query_string: source text for the query tree (used for error reports)
 * cursorOptions: bitmask of CURSOR_OPT_XXX flags, see parsenodes.h
 * boundParams: passed-in parameter values, or NULL if none
 * es: ExplainState if being called from EXPLAIN, else NULL
 *
 * The result is a PlannedStmt tree.
 *
 * PARAM_EXTERN Param nodes within the parse tree can be replaced by Consts
 * using values from boundParams, if those values are marked PARAM_FLAG_CONST.
 * Parameter values not so marked are still relied on for estimation purposes.
 *
 * The ExplainState pointer is not currently used by the core planner, but it
 * is passed through to some planner hooks so that they can report information
 * back to EXPLAIN extension hooks.
 *
 * To support loadable plugins that monitor or modify planner behavior,
 * we provide a hook variable that lets a plugin get control before and
 * after the standard planning process.  The plugin would normally call
 * standard_planner().
 *
 * Note to plugin authors: standard_planner() scribbles on its Query input,
 * so you'd better copy that data structure if you want to plan more than once.
 */
export function planner(parse: Query, query_string: Ptr, cursorOptions: number, boundParams: ParamListInfoData, es: ExplainState): PlannedStmt {
  let result: PlannedStmt = null;
  if (planner_hook) {
    result = planner_hook(parse, query_string, cursorOptions, boundParams, es);
  } else {
    result = standard_planner(parse, query_string, cursorOptions, boundParams, es);
  }
  pgstat_report_plan_id(result.planId, false);
  return result;
}

export function standard_planner(parse: Query, query_string: Ptr, cursorOptions: number, boundParams: ParamListInfoData, es: ExplainState): PlannedStmt {
  let result: PlannedStmt = null;
  let glob: PlannerGlobal = null;
  const tuple_fraction = [0];
  let root: PlannerInfo = null;
  let final_rel: RelOptInfo = null;
  let best_path: Path = null;
  let top_plan: Plan = null;
  let lp: ListCell = null;
  let lr: ListCell = null;
  let lc: ListCell = null;
  // Set up global state for this planner invocation.  This data is needed
  // across all levels of sub-Query that might exist in the given command,
  // so we keep it in a separate struct that's linked to by each per-Query
  // PlannerInfo.
  glob = makeNode(PlannerGlobal, T_PlannerGlobal);
  glob.boundParams = boundParams;
  glob.subplans = null;
  glob.subpaths = null;
  glob.subroots = null;
  glob.rewindPlanIDs = null;
  glob.finalrtable = null;
  glob.allRelids = null;
  glob.prunableRelids = null;
  glob.finalrteperminfos = null;
  glob.finalrowmarks = null;
  glob.resultRelations = null;
  glob.appendRelations = null;
  glob.partPruneInfos = null;
  glob.relationOids = null;
  glob.invalItems = null;
  glob.paramExecTypes = null;
  glob.lastPHId = 0;
  glob.lastRowMarkId = 0;
  glob.lastPlanNodeId = 0;
  glob.transientPlan = false;
  glob.dependsOnRole = false;
  glob.partition_directory = null;
  glob.rel_notnullatts_hash = null;
  // Assess whether it's feasible to use parallel mode for this query. We
  // can't do this in a standalone backend, or if the command will try to
  // modify any data, or if this is a cursor operation, or if GUCs are set
  // to values that don't permit parallelism, or if parallel-unsafe
  // functions are present in the query tree.
  //
  // (Note that we do allow CREATE TABLE AS, SELECT INTO, and CREATE
  // MATERIALIZED VIEW to use parallel plans, but this is safe only because
  // the command is writing into a completely new table which workers won't
  // be able to see.  If the workers could see the table, the fact that
  // group locking would cause them to ignore the leader's heavyweight GIN
  // page locks would make this unsafe.  We'll have to fix that somehow if
  // we want to allow parallel inserts in general; updates and deletes have
  // additional problems especially around combo CIDs.)
  //
  // For now, we don't try to use parallel mode if we're running inside a
  // parallel worker.  We might eventually be able to relax this
  // restriction, but for now it seems best not to have parallel workers
  // trying to create their own parallel workers.
  if ((cursorOptions & CURSOR_OPT_PARALLEL_OK) !== 0 && IsUnderPostmaster && parse.commandType === CMD_SELECT && !parse.hasModifyingCTE && max_parallel_workers_per_gather > 0 && !(ParallelWorkerNumber >= 0)) {
    // all the cheap tests pass, so scan the query tree
    glob.maxParallelHazard = max_parallel_hazard(parse);
    glob.parallelModeOK = glob.maxParallelHazard !== PROPARALLEL_UNSAFE;
  } else {
    // skip the query tree scan, just assume it's unsafe
    glob.maxParallelHazard = PROPARALLEL_UNSAFE;
    glob.parallelModeOK = false;
  }
  // glob->parallelModeNeeded is normally set to false here and changed to
  // true during plan creation if a Gather or Gather Merge plan is actually
  // created (cf. create_gather_plan, create_gather_merge_plan).
  //
  // However, if debug_parallel_query = on or debug_parallel_query =
  // regress, then we impose parallel mode whenever it's safe to do so, even
  // if the final plan doesn't use parallelism.  It's not safe to do so if
  // the query contains anything parallel-unsafe; parallelModeOK will be
  // false in that case.  Note that parallelModeOK can't change after this
  // point. Otherwise, everything in the query is either parallel-safe or
  // parallel-restricted, and in either case it should be OK to impose
  // parallel-mode restrictions.  If that ends up breaking something, then
  // either some function the user included in the query is incorrectly
  // labeled as parallel-safe or parallel-restricted when in reality it's
  // parallel-unsafe, or else the query planner itself has a bug.
  glob.parallelModeNeeded = glob.parallelModeOK && debug_parallel_query !== DEBUG_PARALLEL_OFF;
  // Determine what fraction of the plan is likely to be scanned
  if (cursorOptions & CURSOR_OPT_FAST_PLAN) {
    // We have no real idea how many tuples the user will ultimately FETCH
    // from a cursor, but it is often the case that he doesn't want 'em
    // all, or would prefer a fast-start plan anyway so that he can
    // process some of the tuples sooner.  Use a GUC parameter to decide
    // what fraction to optimize for.
    tuple_fraction[0] = cursor_tuple_fraction;
    // We document cursor_tuple_fraction as simply being a fraction, which
    // means the edge cases 0 and 1 have to be treated specially here.  We
    // convert 1 to 0 ("all the tuples") and 0 to a very small fraction.
    if (tuple_fraction[0] >= 1) {
      tuple_fraction[0] = 0;
    } else if (tuple_fraction[0] <= 0) {
      tuple_fraction[0] = 1e-10;
    }
  } else {
    // Default assumption is we need all the tuples
    tuple_fraction[0] = 0;
  }
  // Compute the initial path generation strategy mask.
  //
  // Some strategies, such as PGS_FOREIGNJOIN, have no corresponding enable_*
  // GUC, and so the corresponding bits are always set in the default
  // strategy mask.
  //
  // It may seem surprising that enable_indexscan sets both PGS_INDEXSCAN
  // and PGS_INDEXONLYSCAN. However, the historical behavior of this GUC
  // corresponds to this exactly: enable_indexscan=off disables both
  // index-scan and index-only scan paths, whereas enable_indexonlyscan=off
  // converts the index-only scan paths that we would have considered into
  // index scan paths.
  glob.default_pgs_mask = 290848n;
  if (enable_tidscan) {
    glob.default_pgs_mask = glob.default_pgs_mask | 16n;
  }
  if (enable_seqscan) {
    glob.default_pgs_mask = glob.default_pgs_mask | 1n;
  }
  if (enable_indexscan) {
    glob.default_pgs_mask = glob.default_pgs_mask | 6n;
  }
  if (enable_indexonlyscan) {
    glob.default_pgs_mask = glob.default_pgs_mask | 65536n;
  }
  if (enable_bitmapscan) {
    glob.default_pgs_mask = glob.default_pgs_mask | 8n;
  }
  if (enable_mergejoin) {
    glob.default_pgs_mask = glob.default_pgs_mask | 64n;
    if (enable_material) {
      glob.default_pgs_mask = glob.default_pgs_mask | 128n;
    }
  }
  if (enable_nestloop) {
    glob.default_pgs_mask = glob.default_pgs_mask | 256n;
    if (enable_material) {
      glob.default_pgs_mask = glob.default_pgs_mask | 512n;
    }
    if (enable_memoize) {
      glob.default_pgs_mask = glob.default_pgs_mask | 1024n;
    }
  }
  if (enable_hashjoin) {
    glob.default_pgs_mask = glob.default_pgs_mask | 2048n;
  }
  if (enable_gathermerge) {
    glob.default_pgs_mask = glob.default_pgs_mask | 32768n;
  }
  if (enable_partitionwise_join) {
    glob.default_pgs_mask = glob.default_pgs_mask | 131072n;
  }
  // Allow plugins to take control after we've initialized "glob"
  if (planner_setup_hook) {
    planner_setup_hook(glob, parse, query_string, cursorOptions, tuple_fraction, es);
  }
  // primary planning entry point (may recurse for subqueries)
  root = subquery_planner(glob, parse, null, null, null, false, tuple_fraction[0], null);
  // Select best Path and turn it into a Plan
  final_rel = fetch_upper_rel(root, UPPERREL_FINAL, null);
  best_path = get_cheapest_fractional_path(final_rel, tuple_fraction[0]);
  top_plan = create_plan(root, best_path);
  // If creating a plan for a scrollable cursor, make sure it can run
  // backwards on demand.  Add a Material node at the top at need.
  if (cursorOptions & CURSOR_OPT_SCROLL) {
    if (!ExecSupportsBackwardScan(top_plan)) {
      top_plan = materialize_finished_plan(top_plan);
    }
  }
  // Optionally add a Gather node for testing purposes, provided this is
  // actually a safe thing to do.
  //
  // We can add Gather even when top_plan has parallel-safe initPlans, but
  // then we have to move the initPlans to the Gather node because of
  // SS_finalize_plan's limitations.  That would cause cosmetic breakage of
  // regression tests when debug_parallel_query = regress, because initPlans
  // that would normally appear on the top_plan move to the Gather, causing
  // them to disappear from EXPLAIN output.  That doesn't seem worth kluging
  // EXPLAIN to hide, so skip it when debug_parallel_query = regress.
  if (debug_parallel_query !== DEBUG_PARALLEL_OFF && top_plan.parallel_safe && (top_plan.initPlan === null || debug_parallel_query !== DEBUG_PARALLEL_REGRESS)) {
    const gather: Gather = makeNode(Gather, T_Gather);
    const initplan_cost = [0];
    const unsafe_initplans = [false];
    gather.targetlist = top_plan.targetlist;
    gather.qual = null;
    gather.lefttree = top_plan;
    gather.righttree = null;
    gather.num_workers = 1;
    gather.single_copy = true;
    gather.invisible = debug_parallel_query === DEBUG_PARALLEL_REGRESS;
    // Transfer any initPlans to the new top node
    gather.initPlan = top_plan.initPlan;
    top_plan.initPlan = null;
    // Since this Gather has no parallel-aware descendants to signal to,
    // we don't need a rescan Param.
    gather.rescan_param = -1;
    // Ideally we'd use cost_gather here, but setting up dummy path data
    // to satisfy it doesn't seem much cleaner than knowing what it does.
    gather.startup_cost = top_plan.startup_cost + parallel_setup_cost;
    gather.total_cost = top_plan.total_cost + parallel_setup_cost + parallel_tuple_cost * top_plan.plan_rows;
    gather.plan_rows = top_plan.plan_rows;
    gather.plan_width = top_plan.plan_width;
    gather.parallel_aware = false;
    gather.parallel_safe = false;
    // Delete the initplans' cost from top_plan.  We needn't add it to the
    // Gather node, since the above coding already included it there.
    SS_compute_initplan_cost(gather.initPlan, initplan_cost, unsafe_initplans);
    top_plan.startup_cost -= initplan_cost[0];
    top_plan.total_cost -= initplan_cost[0];
    // use parallel mode for parallel plans.
    root.glob.parallelModeNeeded = true;
    top_plan = gather;
  }
  // If any Params were generated, run through the plan tree and compute
  // each plan node's extParam/allParam sets.  Ideally we'd merge this into
  // set_plan_references' tree traversal, but for now it has to be separate
  // because we need to visit subplans before not after main plan.
  if (glob.paramExecTypes !== null) {
    for (let lp__state = { l1: glob.subplans, l2: glob.subroots, i: 0 } as ForBothState; (lp = lp__state.l1 !== null && lp__state.i < lp__state.l1.length ? ListCell.at(lp__state.l1.elements, lp__state.i) : null, lr = lp__state.l2 !== null && lp__state.i < lp__state.l2.length ? ListCell.at(lp__state.l2.elements, lp__state.i) : null, lp !== null && lr !== null); lp__state.i++) {
      const subplan: Plan = lp.ptr_value;
      const subroot: PlannerInfo = lr.ptr_value;
      SS_finalize_plan(subroot, subplan);
    }
    SS_finalize_plan(root, top_plan);
  }
  // final cleanup of the plan
  top_plan = set_plan_references(root, top_plan);
  // ... and the subplans (both regular subplans and initplans)
  for (let lp__state = { l1: glob.subplans, l2: glob.subroots, i: 0 } as ForBothState; (lp = lp__state.l1 !== null && lp__state.i < lp__state.l1.length ? ListCell.at(lp__state.l1.elements, lp__state.i) : null, lr = lp__state.l2 !== null && lp__state.i < lp__state.l2.length ? ListCell.at(lp__state.l2.elements, lp__state.i) : null, lp !== null && lr !== null); lp__state.i++) {
    const subplan: Plan = lp.ptr_value;
    const subroot: PlannerInfo = lr.ptr_value;
    lp.ptr_value = set_plan_references(subroot, subplan);
  }
  // build the PlannedStmt result
  result = makeNode(PlannedStmt, T_PlannedStmt);
  result.commandType = parse.commandType;
  result.queryId = parse.queryId;
  result.planOrigin = PLAN_STMT_STANDARD;
  result.hasReturning = parse.returningList !== null;
  result.hasModifyingCTE = parse.hasModifyingCTE;
  result.canSetTag = parse.canSetTag;
  result.transientPlan = glob.transientPlan;
  result.dependsOnRole = glob.dependsOnRole;
  result.parallelModeNeeded = glob.parallelModeNeeded;
  result.planTree = top_plan;
  result.partPruneInfos = glob.partPruneInfos;
  result.rtable = glob.finalrtable;
  result.unprunableRelids = bms_difference(glob.allRelids, glob.prunableRelids);
  result.permInfos = glob.finalrteperminfos;
  result.subrtinfos = glob.subrtinfos;
  result.appendRelations = glob.appendRelations;
  result.subplans = glob.subplans;
  result.rewindPlanIDs = glob.rewindPlanIDs;
  result.rowMarks = glob.finalrowmarks;
  // Compute resultRelationRelids and rowMarkRelids from resultRelations and
  // rowMarks. These can be used for cheap membership checks.
  for (let lc__state = { l: glob.resultRelations, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    result.resultRelationRelids = bms_add_member(result.resultRelationRelids, lc.int_value);
  }
  for (let lc__state = { l: glob.finalrowmarks, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    result.rowMarkRelids = bms_add_member(result.rowMarkRelids, lc.ptr_value.rti | 0);
  }
  result.relationOids = glob.relationOids;
  result.invalItems = glob.invalItems;
  result.paramExecTypes = glob.paramExecTypes;
  // utilityStmt should be null, but we might as well copy it
  result.utilityStmt = parse.utilityStmt;
  result.elidedNodes = glob.elidedNodes;
  result.stmt_location = parse.stmt_location;
  result.stmt_len = parse.stmt_len;
  result.jitFlags = PGJIT_NONE;
  if (jit_enabled && jit_above_cost >= 0 && top_plan.total_cost > jit_above_cost) {
    result.jitFlags |= PGJIT_PERFORM;
    // Decide how much effort should be put into generating better code.
    if (jit_optimize_above_cost >= 0 && top_plan.total_cost > jit_optimize_above_cost) {
      result.jitFlags |= PGJIT_OPT3;
    }
    if (jit_inline_above_cost >= 0 && top_plan.total_cost > jit_inline_above_cost) {
      result.jitFlags |= PGJIT_INLINE;
    }
    // Decide which operations should be JITed.
    if (jit_expressions) {
      result.jitFlags |= PGJIT_EXPR;
    }
    if (jit_tuple_deforming) {
      result.jitFlags |= PGJIT_DEFORM;
    }
  }
  // Allow plugins to take control before we discard "glob"
  if (planner_shutdown_hook) {
    planner_shutdown_hook(glob, parse, query_string, result);
  }
  if (glob.partition_directory !== null) {
    DestroyPartitionDirectory(glob.partition_directory);
  }
  return result;
}

/**
 * subquery_planner
 *   Invokes the planner on a subquery.  We recurse to here for each
 *   sub-SELECT found in the query tree.
 *
 * glob is the global state for the current planner run.
 * parse is the querytree produced by the parser & rewriter.
 * plan_name is the name to assign to this subplan (NULL at the top level).
 * parent_root is the immediate parent Query's info (NULL at the top level).
 * alternative_root is a previously created PlannerInfo for which this query
 * level is an alternative implementation, or else NULL.
 * hasRecursion is true if this is a recursive WITH query.
 * tuple_fraction is the fraction of tuples we expect will be retrieved.
 * tuple_fraction is interpreted as explained for grouping_planner, below.
 * setops is used for set operation subqueries to provide the subquery with
 * the context in which it's being used so that Paths correctly sorted for the
 * set operation can be generated.  NULL when not planning a set operation
 * child, or when a child of a set op that isn't interested in sorted input.
 *
 * Basically, this routine does the stuff that should only be done once
 * per Query object.  It then calls grouping_planner.  At one time,
 * grouping_planner could be invoked recursively on the same Query object;
 * that's not currently true, but we keep the separation between the two
 * routines anyway, in case we need it again someday.
 *
 * subquery_planner will be called recursively to handle sub-Query nodes
 * found within the query's expressions and rangetable.
 *
 * Returns the PlannerInfo struct ("root") that contains all data generated
 * while planning the subquery.  In particular, the Path(s) attached to
 * the (UPPERREL_FINAL, NULL) upperrel represent our conclusions about the
 * cheapest way(s) to implement the query.  The top level will select the
 * best Path and pass it through createplan.c to produce a finished Plan.
 */
export function subquery_planner(glob: PlannerGlobal, parse: Query, plan_name: Ptr, parent_root: PlannerInfo, alternative_root: PlannerInfo, hasRecursion: boolean, tuple_fraction: number, setops: SetOperationStmt): PlannerInfo {
  let root: PlannerInfo = null;
  let newWithCheckOptions: List = null;
  let newHaving: List = null;
  let havingPushdownConflicts: Bitmapset = null;
  let havingIdx: number = 0;
  let hasOuterJoins: boolean = false;
  let hasResultRTEs: boolean = false;
  let final_rel: RelOptInfo = null;
  let l: ListCell = null;
  // Create a PlannerInfo data structure for this subquery
  root = makeNode(PlannerInfo, T_PlannerInfo);
  root.parse = parse;
  root.glob = glob;
  root.query_level = parent_root ? (parent_root.query_level + 1) >>> 0 : 1;
  root.plan_name = plan_name;
  if (alternative_root !== null) {
    root.alternative_plan_name = alternative_root.plan_name;
  } else {
    root.alternative_plan_name = plan_name;
  }
  root.parent_root = parent_root;
  root.plan_params = null;
  root.outer_params = null;
  root.planner_cxt = CurrentMemoryContext;
  root.init_plans = null;
  root.cte_plan_ids = null;
  root.multiexpr_params = null;
  root.join_domains = null;
  root.eq_classes = null;
  root.ec_merging_done = false;
  root.last_rinfo_serial = 0;
  root.all_result_relids = null;
  root.leaf_result_relids = null;
  root.append_rel_list = null;
  root.row_identity_vars = null;
  root.rowMarks = null;
  root.join_alias_phvs = null;
  fillAs(root.upper_rels, "ptr", 0, 64);
  fillAs(root.upper_targets, "ptr", 0, 64);
  root.processed_groupClause = null;
  root.processed_distinctClause = null;
  root.processed_tlist = null;
  root.update_colnos = null;
  root.grouping_map = null;
  root.minmax_aggs = null;
  root.qual_security_level = 0;
  root.hasPseudoConstantQuals = false;
  root.hasAlternativeSubPlans = false;
  root.placeholdersFrozen = false;
  root.hasRecursion = hasRecursion;
  root.assumeReplanning = false;
  if (hasRecursion) {
    root.wt_param_id = assign_special_exec_param(root);
  } else {
    root.wt_param_id = -1;
  }
  root.non_recursive_path = null;
  // Create the top-level join domain.  This won't have valid contents until
  // deconstruct_jointree fills it in, but the node needs to exist before
  // that so we can build EquivalenceClasses referencing it.
  root.join_domains = list_make1_impl(T_List, list_make_ptr_cell(makeNode(JoinDomain, T_JoinDomain)));
  // If there is a WITH list, process each WITH query and either convert it
  // to RTE_SUBQUERY RTE(s) or build an initplan SubPlan structure for it.
  if (parse.cteList) {
    SS_process_ctes(root);
  }
  // If it's a MERGE command, transform the joinlist as appropriate.
  transform_MERGE_to_join(parse);
  // Scan the rangetable for relation RTEs and retrieve the necessary
  // catalog information for each relation.  Using this information, clear
  // the inh flag for any relation that has no children, collect not-null
  // attribute numbers for any relation that has column not-null
  // constraints, and expand virtual generated columns for any relation that
  // contains them.  Note that this step does not descend into sublinks and
  // subqueries; if we pull up any sublinks or subqueries below, their
  // relation RTEs are processed just before pulling them up.
  parse = root.parse = preprocess_relation_rtes(root);
  // If the FROM clause is empty, replace it with a dummy RTE_RESULT RTE, so
  // that we don't need so many special cases to deal with that situation.
  replace_empty_jointree(parse);
  // Look for ANY and EXISTS SubLinks in WHERE and JOIN/ON clauses, and try
  // to transform them into joins.  Note that this step does not descend
  // into subqueries; if we pull up any subqueries below, their SubLinks are
  // processed just before pulling them up.
  if (parse.hasSubLinks) {
    pull_up_sublinks(root);
  }
  // Scan the rangetable for function RTEs, do const-simplification on them,
  // and then inline them if possible (producing subqueries that might get
  // pulled up next).  Recursion issues here are handled in the same way as
  // for SubLinks.
  preprocess_function_rtes(root);
  // Check to see if any subqueries in the jointree can be merged into this
  // query.
  pull_up_subqueries(root);
  // If this is a simple UNION ALL query, flatten it into an appendrel. We
  // do this now because it requires applying pull_up_subqueries to the leaf
  // queries of the UNION ALL, which weren't touched above because they
  // weren't referenced by the jointree (they will be after we do this).
  if (parse.setOperations) {
    flatten_simple_union_all(root);
  }
  // Survey the rangetable to see what kinds of entries are present.  We can
  // skip some later processing if relevant SQL features are not used; for
  // example if there are no JOIN RTEs we can avoid the expense of doing
  // flatten_join_alias_vars().  This must be done after we have finished
  // adding rangetable entries, of course.  (Note: actually, processing of
  // inherited or partitioned rels can cause RTEs for their child tables to
  // get added later; but those must all be RTE_RELATION entries, so they
  // don't invalidate the conclusions drawn here.)
  root.hasJoinRTEs = false;
  root.hasLateralRTEs = false;
  root.group_rtindex = 0;
  hasOuterJoins = false;
  hasResultRTEs = false;
  for (let l__state = { l: parse.rtable, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rte: RangeTblEntry = l.ptr_value;
    switch (rte.rtekind) {
      case RTE_JOIN:
        root.hasJoinRTEs = true;
        if ((1 << rte.jointype & 174) !== 0) {
          hasOuterJoins = true;
        }
        break;
      case RTE_RESULT:
        hasResultRTEs = true;
        break;
      case RTE_GROUP:
        root.group_rtindex = list_cell_number(parse.rtable, l) + 1;
        break;
      default:
        // No work here for other RTE types
        break;
    }
    if (rte.lateral) {
      root.hasLateralRTEs = true;
    }
    // We can also determine the maximum security level required for any
    // securityQuals now.  Addition of inheritance-child RTEs won't affect
    // this, because child tables don't have their own securityQuals; see
    // expand_single_inheritance_child().
    if (rte.securityQuals) {
      root.qual_security_level = root.qual_security_level > list_length(rte.securityQuals) >>> 0 ? root.qual_security_level : list_length(rte.securityQuals) >>> 0;
    }
  }
  // This would be a convenient time to check access permissions for all
  // relations mentioned in the query, since it would be better to fail now,
  // before doing any detailed planning.  However, for historical reasons,
  // we leave this to be done at executor startup.
  //
  // Note, however, that we do need to check access permissions for any view
  // relations mentioned in the query, in order to prevent information being
  // leaked by selectivity estimation functions, which only check view owner
  // permissions on underlying tables (see all_rows_selectable() and its
  // callers).  This is a little ugly, because it means that access
  // permissions for views will be checked twice, which is another reason
  // why it would be better to do all the ACL checks here.
  for (let l__state = { l: parse.rtable, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rte: RangeTblEntry = l.ptr_value;
    if (rte.perminfoindex !== 0 && rte.relkind === RELKIND_VIEW) {
      let perminfo: RTEPermissionInfo = null;
      let result: boolean = false;
      perminfo = getRTEPermissionInfo(parse.rteperminfos, rte);
      result = ExecCheckOneRelPerms(perminfo);
      if (!result) {
        aclcheck_error(ACLCHECK_NO_PRIV, OBJECT_VIEW, get_rel_name(perminfo.relid));
      }
    }
  }
  // Preprocess RowMark information.  We need to do this after subquery
  // pullup, so that all base relations are present.
  preprocess_rowmarks(root);
  // Set hasHavingQual to remember if HAVING clause is present.  Needed
  // because preprocess_expression will reduce a constant-true condition to
  // an empty qual list ... but "HAVING TRUE" is not a semantic no-op.
  root.hasHavingQual = parse.havingQual !== null;
  // Do expression preprocessing on targetlist and quals, as well as other
  // random expressions in the querytree.  Note that we do not need to
  // handle sort/group expressions explicitly, because they are actually
  // part of the targetlist.
  parse.targetList = preprocess_expression(root, parse.targetList as any as Node, EXPRKIND_TARGET) as any as List;
  newWithCheckOptions = null;
  for (let l__state = { l: parse.withCheckOptions, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const wco: WithCheckOption = l.ptr_value;
    wco.qual = preprocess_expression(root, wco.qual, EXPRKIND_QUAL);
    if (wco.qual !== null) {
      newWithCheckOptions = lappend(newWithCheckOptions, wco);
    }
  }
  parse.withCheckOptions = newWithCheckOptions;
  parse.returningList = preprocess_expression(root, parse.returningList as any as Node, EXPRKIND_TARGET) as any as List;
  preprocess_qual_conditions(root, parse.jointree as any as Node);
  parse.havingQual = preprocess_expression(root, parse.havingQual, EXPRKIND_QUAL);
  for (let l__state = { l: parse.windowClause, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const wc: WindowClause = l.ptr_value;
    // partitionClause/orderClause are sort/group expressions
    wc.startOffset = preprocess_expression(root, wc.startOffset, EXPRKIND_LIMIT);
    wc.endOffset = preprocess_expression(root, wc.endOffset, EXPRKIND_LIMIT);
  }
  parse.limitOffset = preprocess_expression(root, parse.limitOffset, EXPRKIND_LIMIT);
  parse.limitCount = preprocess_expression(root, parse.limitCount, EXPRKIND_LIMIT);
  if (parse.onConflict) {
    parse.onConflict.arbiterElems = preprocess_expression(root, parse.onConflict.arbiterElems as any as Node, EXPRKIND_ARBITER_ELEM) as any as List;
    parse.onConflict.arbiterWhere = preprocess_expression(root, parse.onConflict.arbiterWhere, EXPRKIND_QUAL);
    parse.onConflict.onConflictSet = preprocess_expression(root, parse.onConflict.onConflictSet as any as Node, EXPRKIND_TARGET) as any as List;
    parse.onConflict.onConflictWhere = preprocess_expression(root, parse.onConflict.onConflictWhere, EXPRKIND_QUAL);
    // exclRelTlist contains only Vars, so no preprocessing needed
  }
  for (let l__state = { l: parse.mergeActionList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const action: MergeAction = l.ptr_value;
    action.targetList = preprocess_expression(root, action.targetList as any as Node, EXPRKIND_TARGET) as any as List;
    action.qual = preprocess_expression(root, action.qual, EXPRKIND_QUAL);
  }
  parse.mergeJoinCondition = preprocess_expression(root, parse.mergeJoinCondition, EXPRKIND_QUAL);
  root.append_rel_list = preprocess_expression(root, root.append_rel_list as any as Node, EXPRKIND_APPINFO) as any as List;
  // Also need to preprocess expressions within RTEs
  for (let l__state = { l: parse.rtable, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rte: RangeTblEntry = l.ptr_value;
    let kind: number = 0;
    let lcsq: ListCell = null;
    if (rte.rtekind === RTE_RELATION) {
      if (rte.tablesample) {
        // Preprocess the tablesample expression(s) fully
        kind = rte.lateral ? EXPRKIND_TABLESAMPLE_LATERAL : EXPRKIND_TABLESAMPLE;
        rte.tablesample = preprocess_expression(root, rte.tablesample as any as Node, kind) as any as TableSampleClause;
      }
    } else if (rte.rtekind === RTE_SUBQUERY) {
      // We don't want to do all preprocessing yet on the subquery's
      // expressions, since that will happen when we plan it.  But if it
      // contains any join aliases of our level, those have to get
      // expanded now, because planning of the subquery won't do it.
      // That's only possible if the subquery is LATERAL.
      if (rte.lateral && root.hasJoinRTEs) {
        rte.subquery = flatten_join_alias_vars(root, root.parse, rte.subquery as any as Node) as any as Query;
      }
      // Likewise for copies of our PlaceHolderVars in the subquery.
      // This must be done after the alias expansion above, which can
      // insert such copies.
      if (rte.lateral && root.glob.lastPHId !== 0) {
        preprocess_subquery_phvs(root, rte.subquery as any as Node);
      }
    } else if (rte.rtekind === RTE_FUNCTION) {
      // Preprocess the function expression(s) fully
      kind = rte.lateral ? EXPRKIND_RTFUNC_LATERAL : EXPRKIND_RTFUNC;
      rte.functions = preprocess_expression(root, rte.functions as any as Node, kind) as any as List;
    } else if (rte.rtekind === RTE_TABLEFUNC) {
      // Preprocess the function expression(s) fully
      kind = rte.lateral ? EXPRKIND_TABLEFUNC_LATERAL : EXPRKIND_TABLEFUNC;
      rte.tablefunc = preprocess_expression(root, rte.tablefunc as any as Node, kind) as any as TableFunc;
    } else if (rte.rtekind === RTE_VALUES) {
      // Preprocess the values lists fully
      kind = rte.lateral ? EXPRKIND_VALUES_LATERAL : EXPRKIND_VALUES;
      rte.values_lists = preprocess_expression(root, rte.values_lists as any as Node, kind) as any as List;
    } else if (rte.rtekind === RTE_GROUP) {
      // Preprocess the groupexprs list fully
      rte.groupexprs = preprocess_expression(root, rte.groupexprs as any as Node, EXPRKIND_GROUPEXPR) as any as List;
    }
    // Process each element of the securityQuals list as if it were a
    // separate qual expression (as indeed it is).  We need to do it this
    // way to get proper canonicalization of AND/OR structure.  Note that
    // this converts each element into an implicit-AND sublist.
    for (let lcsq__state = { l: rte.securityQuals, i: 0 } as ForEachState; lcsq__state.l !== null && lcsq__state.i < lcsq__state.l.length ? (lcsq = ListCell.at(lcsq__state.l.elements, lcsq__state.i), 1) : (lcsq = null, 0); lcsq__state.i++) {
      lcsq.ptr_value = preprocess_expression(root, lcsq.ptr_value, EXPRKIND_QUAL);
    }
  }
  // Now that we are done preprocessing expressions, and in particular done
  // flattening join alias variables, get rid of the joinaliasvars lists.
  // They no longer match what expressions in the rest of the tree look
  // like, because we have not preprocessed expressions in those lists (and
  // do not want to; for example, expanding a SubLink there would result in
  // a useless unreferenced subplan).  Leaving them in place simply creates
  // a hazard for later scans of the tree.  We could try to prevent that by
  // using QTW_IGNORE_JOINALIASES in every tree scan done after this point,
  // but that doesn't sound very reliable.
  if (root.hasJoinRTEs) {
    for (let l__state = { l: parse.rtable, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const rte: RangeTblEntry = l.ptr_value;
      rte.joinaliasvars = null;
    }
  }
  // Before we flatten GROUP Vars, identify HAVING clauses whose equality
  // semantics disagree with the GROUP BY's.  See find_having_conflicts.
  if (parse.hasGroupRTE) {
    havingPushdownConflicts = find_having_conflicts(parse, root.group_rtindex >>> 0);
  } else {
    havingPushdownConflicts = null;
  }
  // Replace any Vars in the subquery's targetlist and havingQual that
  // reference GROUP outputs with the underlying grouping expressions.
  //
  // Note that we need to perform this replacement after we've preprocessed
  // the grouping expressions.  This is to ensure that there is only one
  // instance of SubPlan for each SubLink contained within the grouping
  // expressions.
  if (parse.hasGroupRTE) {
    parse.targetList = flatten_group_exprs(root, root.parse, parse.targetList as any as Node) as any as List;
    parse.havingQual = flatten_group_exprs(root, root.parse, parse.havingQual);
  }
  // Constant-folding might have removed all set-returning functions
  if (parse.hasTargetSRFs) {
    parse.hasTargetSRFs = expression_returns_set(parse.targetList as any as Node);
  }
  // If we have grouping sets, expand the groupingSets tree of this query to
  // a flat list of grouping sets.  We need to do this before optimizing
  // HAVING, since we can't easily tell if there's an empty grouping set
  // until we have this representation.
  if (parse.groupingSets) {
    parse.groupingSets = expand_grouping_sets(parse.groupingSets, parse.groupDistinct, -1);
  }
  // In some cases we may want to transfer a HAVING clause into WHERE. We
  // cannot do so if the HAVING clause contains aggregates (obviously) or
  // volatile functions (since a HAVING clause is supposed to be executed
  // only once per group).  We also can't do this if there are any grouping
  // sets and the clause references any columns that are nullable by the
  // grouping sets; the nulled values of those columns are not available
  // before the grouping step.  (The test on groupClause might seem wrong,
  // but it's okay: it's just an optimization to avoid running pull_varnos
  // when there cannot be any Vars in the HAVING clause.)
  //
  // We also cannot do this for HAVING clauses that conflict with GROUP BY
  // on collation or operator family.  Both kinds of conflict are detected
  // before flatten_group_exprs (see find_having_conflicts above) and
  // recorded in the havingPushdownConflicts bitmapset.  The bitmapset
  // indexes remain valid here because flatten_group_exprs uses
  // expression_tree_mutator, which preserves the list length and ordering
  // of havingQual.
  //
  // Also, it may be that the clause is so expensive to execute that we're
  // better off doing it only once per group, despite the loss of
  // selectivity.  This is hard to estimate short of doing the entire
  // planning process twice, so we use a heuristic: clauses containing
  // subplans are left in HAVING.  Otherwise, we move or copy the HAVING
  // clause into WHERE, in hopes of eliminating tuples before aggregation
  // instead of after.
  //
  // If the query has no empty grouping set then we can simply move such a
  // clause into WHERE; any group that fails the clause will not be in the
  // output because none of its tuples will reach the grouping or
  // aggregation stage.  Otherwise we have to keep the clause in HAVING to
  // ensure that we don't emit a bogus aggregated row.  But then the HAVING
  // clause must be degenerate (variable-free), so we can copy it into WHERE
  // so that query_planner() can use it in a gating Result node. (This could
  // be done better, but it seems not worth optimizing.)
  //
  // Note that a HAVING clause may contain expressions that are not fully
  // preprocessed.  This can happen if these expressions are part of
  // grouping items.  In such cases, they are replaced with GROUP Vars in
  // the parser and then replaced back after we're done with expression
  // preprocessing on havingQual.  This is not an issue if the clause
  // remains in HAVING, because these expressions will be matched to lower
  // target items in setrefs.c.  However, if the clause is moved or copied
  // into WHERE, we need to ensure that these expressions are fully
  // preprocessed.
  //
  // Note that both havingQual and parse->jointree->quals are in
  // implicitly-ANDed-list form at this point, even though they are declared
  // as Node *.
  newHaving = null;
  havingIdx = 0;
  for (let l__state = { l: parse.havingQual as any as List, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const havingclause: Node = l.ptr_value;
    if (contain_agg_clause(havingclause) || contain_volatile_functions(havingclause) || contain_subplans(havingclause) || bms_is_member(havingIdx, havingPushdownConflicts) || parse.groupClause !== null && parse.groupingSets !== null && bms_is_member(root.group_rtindex, pull_varnos(root, havingclause))) {
      // keep it in HAVING
      newHaving = lappend(newHaving, havingclause);
    } else if (parse.groupClause !== null && (parse.groupingSets === null || list_nth_cell(parse.groupingSets, 0).ptr_value !== null)) {
      // There is GROUP BY, but no empty grouping set
      let whereclause: Node = null;
      // Preprocess the HAVING clause fully
      whereclause = preprocess_expression(root, havingclause, EXPRKIND_QUAL);
      // ... and move it to WHERE
      parse.jointree.quals = list_concat(parse.jointree.quals as any as List, whereclause as any as List) as any as Node;
    } else {
      // There is an empty grouping set (perhaps implicitly)
      let whereclause: Node = null;
      // Preprocess the HAVING clause fully
      whereclause = preprocess_expression(root, copyObjectImpl(havingclause), EXPRKIND_QUAL);
      // ... and put a copy in WHERE
      parse.jointree.quals = list_concat(parse.jointree.quals as any as List, whereclause as any as List) as any as Node;
      // ... and also keep it in HAVING
      newHaving = lappend(newHaving, havingclause);
    }
    havingIdx++;
  }
  parse.havingQual = newHaving as any as Node;
  // If we have any outer joins, try to reduce them to plain inner joins.
  // This step is most easily done after we've done expression
  // preprocessing.
  if (hasOuterJoins) {
    reduce_outer_joins(root);
  }
  // If we have any RTE_RESULT relations, see if they can be deleted from
  // the jointree.  We also rely on this processing to flatten single-child
  // FromExprs underneath outer joins.  This step is most effectively done
  // after we've done expression preprocessing and outer join reduction.
  if (hasResultRTEs || hasOuterJoins) {
    remove_useless_result_rtes(root);
  }
  // Do the main planning.
  grouping_planner(root, tuple_fraction, setops);
  // Capture the set of outer-level param IDs we have access to, for use in
  // extParam/allParam calculations later.
  SS_identify_outer_params(root);
  // If any initPlans were created in this query level, adjust the surviving
  // Paths' costs and parallel-safety flags to account for them.  The
  // initPlans won't actually get attached to the plan tree till
  // create_plan() runs, but we must include their effects now.
  final_rel = fetch_upper_rel(root, UPPERREL_FINAL, null);
  SS_charge_for_initplans(root, final_rel);
  // Make sure we've identified the cheapest Path for the final rel.  (By
  // doing this here not in grouping_planner, we include initPlan costs in
  // the decision, though it's unlikely that will change anything.)
  set_cheapest(final_rel);
  return root;
}

/**
 * preprocess_expression
 *   Do subquery_planner's preprocessing work for an expression,
 *   which can be a targetlist, a WHERE clause (including JOIN/ON
 *   conditions), a HAVING clause, or a few other things.
 */
export function preprocess_expression(root: PlannerInfo, expr: Node, kind: number): Node {
  // Fall out quickly if expression is empty.  This occurs often enough to
  // be worth checking.  Note that null->null is the correct conversion for
  // implicit-AND result format, too.
  if (expr === null) {
    return null;
  }
  // If the query has any join RTEs, replace join alias variables with
  // base-relation variables.  We must do this first, since any expressions
  // we may extract from the joinaliasvars lists have not been preprocessed.
  // For example, if we did this after sublink processing, sublinks expanded
  // out from join aliases would not get processed.  But we can skip this in
  // non-lateral RTE functions, VALUES lists, and TABLESAMPLE clauses, since
  // they can't contain any Vars of the current query level.
  if (root.hasJoinRTEs && !(kind === EXPRKIND_RTFUNC || kind === EXPRKIND_VALUES || kind === EXPRKIND_TABLESAMPLE || kind === EXPRKIND_TABLEFUNC)) {
    expr = flatten_join_alias_vars(root, root.parse, expr);
  }
  // Simplify constant expressions.  For function RTEs, this was already
  // done by preprocess_function_rtes.  (But note we must do it again for
  // EXPRKIND_RTFUNC_LATERAL, because those might by now contain
  // un-simplified subexpressions inserted by flattening of subqueries or
  // join alias variables.)
  //
  // Note: an essential effect of this is to convert named-argument function
  // calls to positional notation and insert the current actual values of
  // any default arguments for functions.  To ensure that happens, we *must*
  // process all expressions here.  Previous PG versions sometimes skipped
  // const-simplification if it didn't seem worth the trouble, but we can't
  // do that anymore.
  //
  // Note: this also flattens nested AND and OR expressions into N-argument
  // form.  All processing of a qual expression after this point must be
  // careful to maintain AND/OR flatness --- that is, do not generate a tree
  // with AND directly under AND, nor OR directly under OR.
  if (kind !== EXPRKIND_RTFUNC) {
    expr = eval_const_expressions(root, expr);
  }
  // If it's a qual or havingQual, canonicalize it.
  if (kind === EXPRKIND_QUAL) {
    expr = canonicalize_qual(expr as any as Expr, false) as any as Node;
  }
  // Check for ANY ScalarArrayOpExpr with Const arrays and set the
  // hashfuncid of any that might execute more quickly by using hash lookups
  // instead of a linear search.
  if (kind === EXPRKIND_QUAL || kind === EXPRKIND_TARGET) {
    convert_saop_to_hashed_saop(expr);
  }
  // Preprocess any copies of our PlaceHolderVars within SubLink subselects.
  // This must be done after join alias expansion, which can insert such
  // copies, and before the SubLinks are turned into SubPlans, which collect
  // those copies as SubPlan arguments.
  if (root.parse.hasSubLinks && root.glob.lastPHId !== 0) {
    preprocess_subquery_phvs(root, expr);
  }
  // Expand SubLinks to SubPlans
  if (root.parse.hasSubLinks) {
    expr = SS_process_sublinks(root, expr, kind === EXPRKIND_QUAL);
  }
  // XXX do not insert anything here unless you have grokked the comments in
  // SS_replace_correlation_vars ...
  // Replace uplevel vars with Param nodes (this IS possible in VALUES)
  if (root.query_level > 1) {
    expr = SS_replace_correlation_vars(root, expr);
  }
  // If it's a qual or havingQual, convert it to implicit-AND format. (We
  // don't want to do this before eval_const_expressions, since the latter
  // would be unable to simplify a top-level AND correctly. Also,
  // SS_process_sublinks expects explicit-AND format.)
  if (kind === EXPRKIND_QUAL) {
    expr = make_ands_implicit(expr as any as Expr) as any as Node;
  }
  return expr;
}

/**
 * preprocess_qual_conditions
 *   Recursively scan the query's jointree and do subquery_planner's
 *   preprocessing work on each qual condition found therein.
 */
export function preprocess_qual_conditions(root: PlannerInfo, jtnode: Node): void {
  if (jtnode === null) {
    return;
  }
  if (jtnode.type === T_RangeTblRef) {
    // nothing to do here
  } else if (jtnode.type === T_FromExpr) {
    const f: FromExpr = jtnode as any as FromExpr;
    let l: ListCell = null;
    for (let l__state = { l: f.fromlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      preprocess_qual_conditions(root, l.ptr_value);
    }
    f.quals = preprocess_expression(root, f.quals, EXPRKIND_QUAL);
  } else if (jtnode.type === T_JoinExpr) {
    const j: JoinExpr = jtnode as any as JoinExpr;
    preprocess_qual_conditions(root, j.larg);
    preprocess_qual_conditions(root, j.rarg);
    j.quals = preprocess_expression(root, j.quals, EXPRKIND_QUAL);
  } else {
    throw elog(21, $c, 1541, 'preprocess_qual_conditions')("unrecognized node type: %d", jtnode.type | 0);
  }
}

/**
 * find_having_conflicts
 *   Identify HAVING clauses that must not be moved to WHERE because they
 *   apply a different equivalence relation than GROUP BY.  Pushing such a
 *   clause to WHERE would filter individual rows before grouping happens,
 *   eliminating rows that GROUP BY would have merged into a single group
 *   and thereby changing aggregate results.
 *
 * The actual walking is done by expression_has_grouping_conflict; see that
 * function for the kinds of conflict it looks for.  We just iterate over
 * havingQual and supply a HAVING-specific callback that identifies GROUP
 * Vars.
 *
 * This must be called before flatten_group_exprs, while the HAVING clause
 * still contains GROUP Vars (Vars referencing RTE_GROUP).  These GROUP Vars
 * carry the GROUP BY collation as their varcollid and let us recover the
 * grouping eqop via varattno.  After flattening, those Vars are replaced by
 * the underlying expressions, and matching back to grouping expressions is
 * much harder.
 *
 * Returns a Bitmapset of zero-based indexes into the havingQual list for
 * clauses that conflict and must stay in HAVING.
 */
export function find_having_conflicts(parse: Query, group_rtindex: Index): Bitmapset {
  let result: Bitmapset = null;
  let idx: number = 0;
  if (parse.havingQual === null) {
    return null;
  }
  const ctx = new having_grouping_ctx();
  ctx.parse = parse;
  ctx.group_rtindex = group_rtindex;
  idx = 0;
  {
    let clause: Node = null;
    let clause__outerloop: Node = intPtr(1);
    for (; clause__outerloop; clause__outerloop = null) {
      for (let clause__state = { l: parse.havingQual as any as List, i: 0 } as ForEachState; clause__state.l !== null && clause__state.i < clause__state.l.length && (clause = ListCell.at(clause__state.l.elements, clause__state.i).ptr_value, true); clause__state.i++) {
        if (expression_has_grouping_conflict(clause, having_var_grouping_eqop, ctx)) {
          result = bms_add_member(result, idx);
        }
        idx++;
      }
    }
  }
  return result;
}

/**
 * having_var_grouping_eqop
 *   grouping_eqop_callback for find_having_conflicts.
 *
 * Returns the GROUP BY equality operator for 'var' if it references the
 * query's RTE_GROUP, or InvalidOid otherwise.
 */
export function having_var_grouping_eqop(var_: Var, context: any): Oid {
  const ctx: having_grouping_ctx = context;
  if (var_.varno >>> 0 !== ctx.group_rtindex || var_.varlevelsup !== 0) {
    return InvalidOid;
  }
  return group_var_eqop(ctx.parse, var_);
}

/**
 * group_var_eqop
 *   Return the equality operator that GROUP BY uses for the given GROUP Var.
 *
 * A GROUP Var's varattno is its 1-based position in the RTE_GROUP's groupexprs
 * list, which addRangeTableEntryForGroup built by iterating parse->groupClause
 * and including every SortGroupClause whose TLE was present in the targetlist.
 * Replay that traversal here to recover the SortGroupClause for the given
 * varattno.
 */
export function group_var_eqop(parse: Query, var_: Var): Oid {
  let counter: number = 0;
  {
    let sgc: SortGroupClause = null;
    let sgc__outerloop: SortGroupClause = intPtr(1);
    for (; sgc__outerloop; sgc__outerloop = null) {
      for (let sgc__state = { l: parse.groupClause, i: 0 } as ForEachState; sgc__state.l !== null && sgc__state.i < sgc__state.l.length && (sgc = ListCell.at(sgc__state.l.elements, sgc__state.i).ptr_value, true); sgc__state.i++) {
        if (get_sortgroupclause_tle(sgc, parse.targetList) === null) {
          continue;
        }
        if (++counter === var_.varattno) {
          return sgc.eqop;
        }
      }
    }
  }
  throw elog(21, $c, 1636, 'group_var_eqop')("could not find GROUP clause for GROUP Var attno %d", var_.varattno);
  return InvalidOid; // keep compiler quiet
}

/**
 * preprocess_subquery_phvs
 *   Preprocess copies of this level's PlaceHolderVars that were pushed
 *   down into subqueries within the given tree.
 *
 * When a subquery (a LATERAL RTE or a SubLink's subselect) references a
 * pulled-up output that must be wrapped in a PlaceHolderVar, the PHV
 * expression is pushed down into the subquery.  The subquery's own planning
 * leaves that copy alone, since it belongs to our level, so we need to
 * preprocess it.  We modify the PHVs in place, temporarily adjusting each to
 * our level.  Preprocessing a copy's expression takes care of everything
 * within it, including any further copies nested inside SubLinks there, so
 * we don't look inside a copy ourselves.
 */
export function preprocess_subquery_phvs(root: PlannerInfo, node: Node): void {
  const context = new preprocess_subquery_phvs_context();
  context.root = root;
  context.sublevels_up = 0;
  preprocess_subquery_phvs_walker(node, context);
}

export function preprocess_subquery_phvs_walker(node: Node, context: preprocess_subquery_phvs_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Query) {
    let result: boolean = false;
    context.sublevels_up++;
    result = query_tree_walker_impl(node as any as Query, preprocess_subquery_phvs_walker as any, context, 0);
    context.sublevels_up--;
    return result;
  }
  if (node.type === T_PlaceHolderVar) {
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    // A PHV of an upper level can't contain anything of our level
    if (phv.phlevelsup > context.sublevels_up >>> 0) {
      return false;
    }
    // Is this a copy of one of our PHVs that is pushed down into a
    // subquery?
    if (context.sublevels_up > 0 && phv.phlevelsup === context.sublevels_up >>> 0) {
      const levelsup: number = phv.phlevelsup | 0;
      let expr: Node = null;
      // Adjust the expression to our level, preprocess, adjust back
      expr = copyObjectImpl(phv.phexpr as any as Node);
      IncrementVarSublevelsUp(expr, -levelsup, 0);
      expr = preprocess_expression(context.root, expr, EXPRKIND_PHV);
      IncrementVarSublevelsUp(expr, levelsup, 0);
      phv.phexpr = expr as any as Expr;
      return false;
    }
    // Otherwise, it's ours or a lower level's; look inside it
  }
  return expression_tree_walker_impl(node, preprocess_subquery_phvs_walker as any, context);
}

/**
 * grouping_planner
 *   Perform planning steps related to grouping, aggregation, etc.
 *
 * This function adds all required top-level processing to the scan/join
 * Path(s) produced by query_planner.
 *
 * tuple_fraction is the fraction of tuples we expect will be retrieved.
 * tuple_fraction is interpreted as follows:
 *   0: expect all tuples to be retrieved (normal case)
 *   0 < tuple_fraction < 1: expect the given fraction of tuples available
 *   from the plan to be retrieved
 *   tuple_fraction >= 1: tuple_fraction is the absolute number of tuples
 *   expected to be retrieved (ie, a LIMIT specification).
 * setops is used for set operation subqueries to provide the subquery with
 * the context in which it's being used so that Paths correctly sorted for the
 * set operation can be generated.  NULL when not planning a set operation
 * child, or when a child of a set op that isn't interested in sorted input.
 *
 * Returns nothing; the useful output is in the Paths we attach to the
 * (UPPERREL_FINAL, NULL) upperrel in *root.  In addition,
 * root->processed_tlist contains the final processed targetlist.
 *
 * Note that we have not done set_cheapest() on the final rel; it's convenient
 * to leave this to the caller.
 */
export function grouping_planner(root: PlannerInfo, tuple_fraction: number, setops: SetOperationStmt): void {
  const parse: Query = root.parse;
  const offset_est = [0n];
  const count_est = [0n];
  let limit_tuples: number = -1;
  const have_postponed_srfs = [false];
  let final_target: PathTarget = null;
  const final_targets = [null] as Arr<List>;
  const final_targets_contain_srfs = [null] as Arr<List>;
  let final_target_parallel_safe: boolean = false;
  let current_rel: RelOptInfo = null;
  let final_rel: RelOptInfo = null;
  let lc: ListCell = null;
  // Tweak caller-supplied tuple_fraction if have LIMIT/OFFSET
  if (parse.limitCount !== null || parse.limitOffset !== null) {
    tuple_fraction = preprocess_limit(root, tuple_fraction, offset_est, count_est);
    // If we have a known LIMIT, and don't have an unknown OFFSET, we can
    // estimate the effects of using a bounded sort.
    if (count_est[0] > 0n && offset_est[0] >= 0n) {
      limit_tuples = Number(count_est[0]) + Number(offset_est[0]);
    }
  }
  // Make tuple_fraction accessible to lower-level routines
  root.tuple_fraction = tuple_fraction;
  if (parse.setOperations) {
    // Construct Paths for set operations.  The results will not need any
    // work except perhaps a top-level sort and/or LIMIT.  Note that any
    // special work for recursive unions is the responsibility of
    // plan_set_operations.
    current_rel = plan_set_operations(root);
    // We should not need to call preprocess_targetlist, since we must be
    // in a SELECT query node.  Instead, use the processed_tlist returned
    // by plan_set_operations (since this tells whether it returned any
    // resjunk columns!), and transfer any sort key information from the
    // original tlist.
    // for safety, copy processed_tlist instead of modifying in-place
    root.processed_tlist = postprocess_setop_tlist(copyObjectImpl(root.processed_tlist), parse.targetList);
    // Also extract the PathTarget form of the setop result tlist
    final_target = current_rel.cheapest_total_path.pathtarget;
    // And check whether it's parallel safe
    final_target_parallel_safe = is_parallel_safe(root, final_target.exprs as any as Node);
    // The setop result tlist couldn't contain any SRFs
    final_targets[0] = final_targets_contain_srfs[0] = null;
    // Can't handle FOR [KEY] UPDATE/SHARE here (parser should have
    // checked already, but let's make sure).
    if (parse.rowMarks) {
      throw ereport(21, $c, 1817, 'grouping_planner')(errcode(1088), errmsg("%s is not allowed with UNION/INTERSECT/EXCEPT", LCS_asString(list_nth_cell(parse.rowMarks, 0).ptr_value.strength)));
    }
    // translator: %s is a SQL row locking clause such as FOR UPDATE
    // Calculate pathkeys that represent result ordering requirements
    root.sort_pathkeys = make_pathkeys_for_sortclauses(root, parse.sortClause, root.processed_tlist);
  } else {
    // No set operations, do regular planning
    let sort_input_target: PathTarget = null;
    const sort_input_targets = [null] as Arr<List>;
    const sort_input_targets_contain_srfs = [null] as Arr<List>;
    let sort_input_target_parallel_safe: boolean = false;
    let grouping_target: PathTarget = null;
    const grouping_targets = [null] as Arr<List>;
    const grouping_targets_contain_srfs = [null] as Arr<List>;
    let grouping_target_parallel_safe: boolean = false;
    let scanjoin_target: PathTarget = null;
    const scanjoin_targets = [null] as Arr<List>;
    const scanjoin_targets_contain_srfs = [null] as Arr<List>;
    let scanjoin_target_parallel_safe: boolean = false;
    let scanjoin_target_same_exprs: boolean = false;
    let have_grouping: boolean = false;
    let wflists: WindowFuncLists = null;
    let activeWindows: List = null;
    let gset_data: grouping_sets_data = null;
    // A recursive query should always have setOperations
    // Preprocess grouping sets and GROUP BY clause, if any
    if (parse.groupingSets) {
      gset_data = preprocess_grouping_sets(root);
    } else if (parse.groupClause) {
      // Preprocess regular GROUP BY clause, if any
      root.processed_groupClause = preprocess_groupclause(root, null);
    }
    // Preprocess targetlist.  Note that much of the remaining planning
    // work will be done with the PathTarget representation of tlists, but
    // we must also maintain the full representation of the final tlist so
    // that we can transfer its decoration (resnames etc) to the topmost
    // tlist of the finished Plan.  This is kept in processed_tlist.
    preprocess_targetlist(root);
    // Mark all the aggregates with resolved aggtranstypes, and detect
    // aggregates that are duplicates or can share transition state.  We
    // must do this before slicing and dicing the tlist into various
    // pathtargets, else some copies of the Aggref nodes might escape
    // being marked.
    if (parse.hasAggs) {
      preprocess_aggrefs(root, root.processed_tlist as any as Node);
      preprocess_aggrefs(root, parse.havingQual);
    }
    // Locate any window functions in the tlist.  (We don't need to look
    // anywhere else, since expressions used in ORDER BY will be in there
    // too.)  Note that they could all have been eliminated by constant
    // folding, in which case we don't need to do any more work.
    if (parse.hasWindowFuncs) {
      wflists = find_window_functions(root.processed_tlist as any as Node, list_length(parse.windowClause) >>> 0);
      if (wflists.numWindowFuncs > 0) {
        // See if any modifications can be made to each WindowClause
        // to allow the executor to execute the WindowFuncs more
        // quickly.
        optimize_window_clauses(root, wflists);
        // Extract the list of windows actually in use.
        activeWindows = select_active_windows(root, wflists);
        // Make sure they all have names, for EXPLAIN's use.
        name_active_windows(activeWindows);
      } else {
        parse.hasWindowFuncs = false;
      }
    }
    // Preprocess MIN/MAX aggregates, if any.  Note: be careful about
    // adding logic between here and the query_planner() call.  Anything
    // that is needed in MIN/MAX-optimizable cases will have to be
    // duplicated in planagg.c.
    if (parse.hasAggs) {
      preprocess_minmax_aggregates(root);
    }
    // Figure out whether there's a hard limit on the number of rows that
    // query_planner's result subplan needs to return.  Even if we know a
    // hard limit overall, it doesn't apply if the query has any
    // grouping/aggregation operations, or SRFs in the tlist.
    if (parse.groupClause !== null || parse.groupingSets !== null || parse.distinctClause !== null || parse.hasAggs || parse.hasWindowFuncs || parse.hasTargetSRFs || root.hasHavingQual) {
      root.limit_tuples = -1;
    } else {
      root.limit_tuples = limit_tuples;
    }
    const qp_extra = new standard_qp_extra();
    // Set up data needed by standard_qp_callback
    qp_extra.activeWindows = activeWindows;
    qp_extra.gset_data = gset_data;
    // If we're a subquery for a set operation, store the SetOperationStmt
    // in qp_extra.
    qp_extra.setop = setops;
    // Generate the best unsorted and presorted paths for the scan/join
    // portion of this Query, ie the processing represented by the
    // FROM/WHERE clauses.  (Note there may not be any presorted paths.)
    // We also generate (in standard_qp_callback) pathkey representations
    // of the query's sort clause, distinct clause, etc.
    current_rel = query_planner(root, standard_qp_callback, qp_extra);
    // Convert the query's result tlist into PathTarget format.
    //
    // Note: this cannot be done before query_planner() has performed
    // appendrel expansion, because that might add resjunk entries to
    // root->processed_tlist.  Waiting till afterwards is also helpful
    // because the target width estimates can use per-Var width numbers
    // that were obtained within query_planner().
    final_target = set_pathtarget_cost_width(root, make_pathtarget_from_tlist(root.processed_tlist));
    final_target_parallel_safe = is_parallel_safe(root, final_target.exprs as any as Node);
    // If ORDER BY was given, consider whether we should use a post-sort
    // projection, and compute the adjusted target for preceding steps if
    // so.
    if (parse.sortClause) {
      sort_input_target = make_sort_input_target(root, final_target, have_postponed_srfs);
      sort_input_target_parallel_safe = is_parallel_safe(root, sort_input_target.exprs as any as Node);
    } else {
      sort_input_target = final_target;
      sort_input_target_parallel_safe = final_target_parallel_safe;
    }
    // If we have window functions to deal with, the output from any
    // grouping step needs to be what the window functions want;
    // otherwise, it should be sort_input_target.
    if (activeWindows) {
      grouping_target = make_window_input_target(root, final_target, activeWindows);
      grouping_target_parallel_safe = is_parallel_safe(root, grouping_target.exprs as any as Node);
    } else {
      grouping_target = sort_input_target;
      grouping_target_parallel_safe = sort_input_target_parallel_safe;
    }
    // If we have grouping or aggregation to do, the topmost scan/join
    // plan node must emit what the grouping step wants; otherwise, it
    // should emit grouping_target.
    have_grouping = parse.groupClause !== null || parse.groupingSets !== null || parse.hasAggs || root.hasHavingQual;
    if (have_grouping) {
      scanjoin_target = make_group_input_target(root, final_target);
      scanjoin_target_parallel_safe = is_parallel_safe(root, scanjoin_target.exprs as any as Node);
    } else {
      scanjoin_target = grouping_target;
      scanjoin_target_parallel_safe = grouping_target_parallel_safe;
    }
    // If there are any SRFs in the targetlist, we must separate each of
    // these PathTargets into SRF-computing and SRF-free targets.  Replace
    // each of the named targets with a SRF-free version, and remember the
    // list of additional projection steps we need to add afterwards.
    if (parse.hasTargetSRFs) {
      // final_target doesn't recompute any SRFs in sort_input_target
      split_pathtarget_at_srfs(root, final_target, sort_input_target, final_targets, final_targets_contain_srfs);
      final_target = list_nth_cell(final_targets[0], 0).ptr_value;
      // likewise for sort_input_target vs. grouping_target
      split_pathtarget_at_srfs(root, sort_input_target, grouping_target, sort_input_targets, sort_input_targets_contain_srfs);
      sort_input_target = list_nth_cell(sort_input_targets[0], 0).ptr_value;
      // likewise for grouping_target vs. scanjoin_target
      split_pathtarget_at_srfs_grouping(root, grouping_target, scanjoin_target, grouping_targets, grouping_targets_contain_srfs);
      grouping_target = list_nth_cell(grouping_targets[0], 0).ptr_value;
      // scanjoin_target will not have any SRFs precomputed for it
      split_pathtarget_at_srfs(root, scanjoin_target, null, scanjoin_targets, scanjoin_targets_contain_srfs);
      scanjoin_target = list_nth_cell(scanjoin_targets[0], 0).ptr_value;
    } else {
      // initialize lists; for most of these, dummy values are OK
      final_targets[0] = final_targets_contain_srfs[0] = null;
      sort_input_targets[0] = sort_input_targets_contain_srfs[0] = null;
      grouping_targets[0] = grouping_targets_contain_srfs[0] = null;
      scanjoin_targets[0] = list_make1_impl(T_List, list_make_ptr_cell(scanjoin_target));
      scanjoin_targets_contain_srfs[0] = null;
    }
    // Apply scan/join target.
    scanjoin_target_same_exprs = list_length(scanjoin_targets[0]) === 1 && equal(scanjoin_target.exprs, current_rel.reltarget.exprs);
    apply_scanjoin_target_to_paths(root, current_rel, scanjoin_targets[0], scanjoin_targets_contain_srfs[0], scanjoin_target_parallel_safe, scanjoin_target_same_exprs);
    // Save the various upper-rel PathTargets we just computed into
    // root->upper_targets[].  The core code doesn't use this, but it
    // provides a convenient place for extensions to get at the info.  For
    // consistency, we save all the intermediate targets, even though some
    // of the corresponding upperrels might not be needed for this query.
    root.upper_targets[UPPERREL_FINAL] = final_target;
    root.upper_targets[UPPERREL_ORDERED] = final_target;
    root.upper_targets[UPPERREL_DISTINCT] = sort_input_target;
    root.upper_targets[UPPERREL_PARTIAL_DISTINCT] = sort_input_target;
    root.upper_targets[UPPERREL_WINDOW] = sort_input_target;
    root.upper_targets[UPPERREL_GROUP_AGG] = grouping_target;
    // If we have grouping and/or aggregation, consider ways to implement
    // that.  We build a new upperrel representing the output of this
    // phase.
    if (have_grouping) {
      current_rel = create_grouping_paths(root, current_rel, grouping_target, grouping_target_parallel_safe, gset_data);
      // Fix things up if grouping_target contains SRFs
      if (parse.hasTargetSRFs) {
        adjust_paths_for_srfs(root, current_rel, grouping_targets[0], grouping_targets_contain_srfs[0]);
      }
    }
    // If we have window functions, consider ways to implement those.  We
    // build a new upperrel representing the output of this phase.
    if (activeWindows) {
      current_rel = create_window_paths(root, current_rel, grouping_target, sort_input_target, sort_input_target_parallel_safe, wflists, activeWindows);
      // Fix things up if sort_input_target contains SRFs
      if (parse.hasTargetSRFs) {
        adjust_paths_for_srfs(root, current_rel, sort_input_targets[0], sort_input_targets_contain_srfs[0]);
      }
    }
    // If there is a DISTINCT clause, consider ways to implement that. We
    // build a new upperrel representing the output of this phase.
    if (parse.distinctClause) {
      current_rel = create_distinct_paths(root, current_rel, sort_input_target);
    }
  }
  // end of if (setOperations)
  // If ORDER BY was given, consider ways to implement that, and generate a
  // new upperrel containing only paths that emit the correct ordering and
  // project the correct final_target.  We can apply the original
  // limit_tuples limit in sort costing here, but only if there are no
  // postponed SRFs.
  if (parse.sortClause) {
    current_rel = create_ordered_paths(root, current_rel, final_target, final_target_parallel_safe, have_postponed_srfs[0] ? -1 : limit_tuples);
    // Fix things up if final_target contains SRFs
    if (parse.hasTargetSRFs) {
      adjust_paths_for_srfs(root, current_rel, final_targets[0], final_targets_contain_srfs[0]);
    }
  }
  // Now we are prepared to build the final-output upperrel.
  final_rel = fetch_upper_rel(root, UPPERREL_FINAL, null);
  // If the input rel is marked consider_parallel and there's nothing that's
  // not parallel-safe in the LIMIT clause, then the final_rel can be marked
  // consider_parallel as well.  Note that if the query has rowMarks or is
  // not a SELECT, consider_parallel will be false for every relation in the
  // query.
  if (current_rel.consider_parallel && is_parallel_safe(root, parse.limitOffset) && is_parallel_safe(root, parse.limitCount)) {
    final_rel.consider_parallel = true;
  }
  // If the current_rel belongs to a single FDW, so does the final_rel.
  final_rel.serverid = current_rel.serverid;
  final_rel.userid = current_rel.userid;
  final_rel.useridiscurrent = current_rel.useridiscurrent;
  final_rel.fdwroutine = current_rel.fdwroutine;
  // Generate paths for the final_rel.  Insert all surviving paths, with
  // LockRows, Limit, and/or ModifyTable steps added if needed.
  for (let lc__state = { l: current_rel.pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let path: Path = lc.ptr_value;
    // If there is a FOR [KEY] UPDATE/SHARE clause, add the LockRows node.
    // (Note: we intentionally test parse->rowMarks not root->rowMarks
    // here.  If there are only non-locking rowmarks, they should be
    // handled by the ModifyTable node instead.  However, root->rowMarks
    // is what goes into the LockRows node.)
    if (parse.rowMarks) {
      path = create_lockrows_path(root, final_rel, path, root.rowMarks, assign_special_exec_param(root));
    }
    // If there is a LIMIT/OFFSET clause, add the LIMIT node.
    if (limit_needed(parse)) {
      path = create_limit_path(root, final_rel, path, parse.limitOffset, parse.limitCount, parse.limitOption, offset_est[0], count_est[0]);
    }
    // If this is an INSERT/UPDATE/DELETE/MERGE, add the ModifyTable node.
    if (parse.commandType !== CMD_SELECT) {
      let rootRelation: Index = 0;
      let resultRelations: List = null;
      let updateColnosLists: List = null;
      let withCheckOptionLists: List = null;
      let returningLists: List = null;
      let mergeActionLists: List = null;
      let mergeJoinConditions: List = null;
      let rowMarks: List = null;
      if (bms_membership(root.all_result_relids) === BMS_MULTIPLE) {
        // Inherited UPDATE/DELETE/MERGE
        const top_result_rel: RelOptInfo = find_base_rel(root, parse.resultRelation);
        let resultRelation: number = -1;
        // Pass the root result rel forward to the executor.
        rootRelation = parse.resultRelation >>> 0;
        // Add only leaf children to ModifyTable.
        while ((resultRelation = bms_next_member(root.leaf_result_relids, resultRelation)) >= 0) {
          const this_result_rel: RelOptInfo = find_base_rel(root, resultRelation);
          // Also exclude any leaf rels that have turned dummy since
          // being added to the list, for example, by being excluded
          // by constraint exclusion.
          if (is_dummy_rel(this_result_rel)) {
            continue;
          }
          // Build per-target-rel lists needed by ModifyTable
          resultRelations = lappend_int(resultRelations, resultRelation);
          if (parse.commandType === CMD_UPDATE) {
            let update_colnos: List = root.update_colnos;
            if (this_result_rel !== top_result_rel) {
              update_colnos = adjust_inherited_attnums_multilevel(root, update_colnos, this_result_rel.relid, top_result_rel.relid);
            }
            updateColnosLists = lappend(updateColnosLists, update_colnos);
          }
          if (parse.withCheckOptions) {
            let withCheckOptions: List = parse.withCheckOptions;
            if (this_result_rel !== top_result_rel) {
              withCheckOptions = adjust_appendrel_attrs_multilevel(root, withCheckOptions as any as Node, this_result_rel, top_result_rel) as any as List;
            }
            withCheckOptionLists = lappend(withCheckOptionLists, withCheckOptions);
          }
          if (parse.returningList) {
            let returningList: List = parse.returningList;
            if (this_result_rel !== top_result_rel) {
              returningList = adjust_appendrel_attrs_multilevel(root, returningList as any as Node, this_result_rel, top_result_rel) as any as List;
            }
            returningLists = lappend(returningLists, returningList);
          }
          if (parse.mergeActionList) {
            let l: ListCell = null;
            let mergeActionList: List = null;
            // Copy MergeActions and translate stuff that
            // references attribute numbers.
            for (let l__state = { l: parse.mergeActionList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
              const action: MergeAction = l.ptr_value;
              const leaf_action: MergeAction = copyObjectImpl(action);
              leaf_action.qual = adjust_appendrel_attrs_multilevel(root, action.qual, this_result_rel, top_result_rel);
              leaf_action.targetList = adjust_appendrel_attrs_multilevel(root, action.targetList as any as Node, this_result_rel, top_result_rel) as any as List;
              if (leaf_action.commandType === CMD_UPDATE) {
                leaf_action.updateColnos = adjust_inherited_attnums_multilevel(root, action.updateColnos, this_result_rel.relid, top_result_rel.relid);
              }
              mergeActionList = lappend(mergeActionList, leaf_action);
            }
            mergeActionLists = lappend(mergeActionLists, mergeActionList);
          }
          if (parse.commandType === CMD_MERGE) {
            let mergeJoinCondition: Node = parse.mergeJoinCondition;
            if (this_result_rel !== top_result_rel) {
              mergeJoinCondition = adjust_appendrel_attrs_multilevel(root, mergeJoinCondition, this_result_rel, top_result_rel);
            }
            mergeJoinConditions = lappend(mergeJoinConditions, mergeJoinCondition);
          }
        }
        if (resultRelations === null) {
          // We managed to exclude every child rel, so generate a
          // dummy one-relation plan using info for the top target
          // rel (even though that may not be a leaf target).
          // Although it's clear that no data will be updated or
          // deleted, we still need to have a ModifyTable node so
          // that any statement triggers will be executed.  (This
          // could be cleaner if we fixed nodeModifyTable.c to allow
          // zero target relations, but that probably wouldn't be a
          // net win.)
          resultRelations = list_make1_impl(T_IntList, list_make_int_cell(parse.resultRelation));
          if (parse.commandType === CMD_UPDATE) {
            updateColnosLists = list_make1_impl(T_List, list_make_ptr_cell(root.update_colnos));
          }
          if (parse.withCheckOptions) {
            withCheckOptionLists = list_make1_impl(T_List, list_make_ptr_cell(parse.withCheckOptions));
          }
          if (parse.returningList) {
            returningLists = list_make1_impl(T_List, list_make_ptr_cell(parse.returningList));
          }
          if (parse.mergeActionList) {
            mergeActionLists = list_make1_impl(T_List, list_make_ptr_cell(parse.mergeActionList));
          }
          if (parse.commandType === CMD_MERGE) {
            mergeJoinConditions = list_make1_impl(T_List, list_make_ptr_cell(parse.mergeJoinCondition));
          }
        }
      } else {
        // Single-relation INSERT/UPDATE/DELETE/MERGE.
        rootRelation = 0; // there's no separate root rel
        resultRelations = list_make1_impl(T_IntList, list_make_int_cell(parse.resultRelation));
        if (parse.commandType === CMD_UPDATE) {
          updateColnosLists = list_make1_impl(T_List, list_make_ptr_cell(root.update_colnos));
        }
        if (parse.withCheckOptions) {
          withCheckOptionLists = list_make1_impl(T_List, list_make_ptr_cell(parse.withCheckOptions));
        }
        if (parse.returningList) {
          returningLists = list_make1_impl(T_List, list_make_ptr_cell(parse.returningList));
        }
        if (parse.mergeActionList) {
          mergeActionLists = list_make1_impl(T_List, list_make_ptr_cell(parse.mergeActionList));
        }
        if (parse.commandType === CMD_MERGE) {
          mergeJoinConditions = list_make1_impl(T_List, list_make_ptr_cell(parse.mergeJoinCondition));
        }
      }
      // If there was a FOR [KEY] UPDATE/SHARE clause, the LockRows node
      // will have dealt with fetching non-locked marked rows, else we
      // need to have ModifyTable do that.
      if (parse.rowMarks) {
        rowMarks = null;
      } else {
        rowMarks = root.rowMarks;
      }
      path = create_modifytable_path(root, final_rel, path, parse.commandType, parse.canSetTag, parse.resultRelation >>> 0, rootRelation, resultRelations, updateColnosLists, withCheckOptionLists, returningLists, rowMarks, parse.onConflict, mergeActionLists, mergeJoinConditions, assign_special_exec_param(root));
    }
    // And shove it into final_rel
    add_path(final_rel, path);
  }
  // Generate partial paths for final_rel, too, if outer query levels might
  // be able to make use of them.
  if (final_rel.consider_parallel && root.query_level > 1 && !limit_needed(parse)) {
    for (let lc__state = { l: current_rel.partial_pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const partial_path: Path = lc.ptr_value;
      add_partial_path(final_rel, partial_path);
    }
  }
  const extra = new FinalPathExtraData();
  extra.limit_needed = limit_needed(parse);
  extra.limit_tuples = limit_tuples;
  extra.count_est = count_est[0];
  extra.offset_est = offset_est[0];
  // If there is an FDW that's responsible for all baserels of the query,
  // let it consider adding ForeignPaths.
  if (final_rel.fdwroutine !== null && final_rel.fdwroutine.GetForeignUpperPaths !== null) {
    final_rel.fdwroutine.GetForeignUpperPaths(root, UPPERREL_FINAL, current_rel, final_rel, extra);
  }
  // Let extensions possibly add some more paths
  if (create_upper_paths_hook) {
    create_upper_paths_hook(root, UPPERREL_FINAL, current_rel, final_rel, extra);
  }
  // Note: currently, we leave it to callers to do set_cheapest()
}

/**
 * Do preprocessing for groupingSets clause and related data.
 *
 * We expect that parse->groupingSets has already been expanded into a flat
 * list of grouping sets (that is, just integer Lists of ressortgroupref
 * numbers) by expand_grouping_sets().  This function handles the preliminary
 * steps of organizing the grouping sets into lists of rollups, and preparing
 * annotations which will later be filled in with size estimates.
 */
export function preprocess_grouping_sets(root: PlannerInfo): grouping_sets_data {
  const parse: Query = root.parse;
  let sets: List = null;
  let maxref: number = 0;
  let lc_set: ListCell = null;
  const gd: grouping_sets_data = new grouping_sets_data();
  // We don't currently make any attempt to optimize the groupClause when
  // there are grouping sets, so just duplicate it in processed_groupClause.
  root.processed_groupClause = parse.groupClause;
  // Detect unhashable and unsortable grouping expressions
  gd.any_hashable = false;
  gd.unhashable_refs = null;
  gd.unsortable_refs = null;
  gd.unsortable_sets = null;
  if (parse.groupClause) {
    let lc: ListCell = null;
    for (let lc__state = { l: parse.groupClause, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const gc: SortGroupClause = lc.ptr_value;
      const ref: Index = gc.tleSortGroupRef;
      if (ref > maxref >>> 0) {
        maxref = ref | 0;
      }
      if (!gc.hashable) {
        gd.unhashable_refs = bms_add_member(gd.unhashable_refs, ref | 0);
      }
      if (gc.sortop === 0) {
        gd.unsortable_refs = bms_add_member(gd.unsortable_refs, ref | 0);
      }
    }
  }
  // Allocate workspace array for remapping
  gd.tleref_to_colnum_map = numbers(Int32Array, maxref + 1);
  // If we have any unsortable sets, we must extract them before trying to
  // prepare rollups. Unsortable sets don't go through
  // reorder_grouping_sets, so we must apply the GroupingSetData annotation
  // here.
  if (gd.unsortable_refs !== null) {
    let sortable_sets: List = null;
    let lc: ListCell = null;
    for (let lc__state = { l: parse.groupingSets, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const gset: List = lc.ptr_value;
      if (bms_overlap_list(gd.unsortable_refs, gset)) {
        const gs: GroupingSetData = makeNode(GroupingSetData, T_GroupingSetData);
        gs.set = gset;
        gd.unsortable_sets = lappend(gd.unsortable_sets, gs);
        // We must enforce here that an unsortable set is hashable;
        // later code assumes this.  Parse analysis only checks that
        // every individual column is either hashable or sortable.
        //
        // Note that passing this test doesn't guarantee we can
        // generate a plan; there might be other showstoppers.
        if (bms_overlap_list(gd.unhashable_refs, gset)) {
          throw ereport(21, $c, 2564, 'preprocess_grouping_sets')(errcode(1088), errmsg("could not implement GROUP BY"), errdetail("Some of the datatypes only support hashing, while others only support sorting."));
        }
      } else {
        sortable_sets = lappend(sortable_sets, gset);
      }
    }
    if (sortable_sets) {
      sets = extract_rollup_sets(sortable_sets);
    } else {
      sets = null;
    }
  } else {
    sets = extract_rollup_sets(parse.groupingSets);
  }
  for (let lc_set__state = { l: sets, i: 0 } as ForEachState; lc_set__state.l !== null && lc_set__state.i < lc_set__state.l.length ? (lc_set = ListCell.at(lc_set__state.l.elements, lc_set__state.i), 1) : (lc_set = null, 0); lc_set__state.i++) {
    let current_sets: List = lc_set.ptr_value;
    const rollup: RollupData = makeNode(RollupData, T_RollupData);
    let gs: GroupingSetData = null;
    // Reorder the current list of grouping sets into correct prefix
    // order.  If only one aggregation pass is needed, try to make the
    // list match the ORDER BY clause; if more than one pass is needed, we
    // don't bother with that.
    //
    // Note that this reorders the sets from smallest-member-first to
    // largest-member-first, and applies the GroupingSetData annotations,
    // though the data will be filled in later.
    current_sets = reorder_grouping_sets(current_sets, list_length(sets) === 1 ? parse.sortClause : null);
    // Get the initial (and therefore largest) grouping set.
    gs = list_nth_cell(current_sets, 0).ptr_value;
    // Order the groupClause appropriately.  If the first grouping set is
    // empty, then the groupClause must also be empty; otherwise we have
    // to force the groupClause to match that grouping set's order.
    //
    // (The first grouping set can be empty even though parse->groupClause
    // is not empty only if all non-empty grouping sets are unsortable.
    // The groupClauses for hashed grouping sets are built later on.)
    if (gs.set) {
      rollup.groupClause = preprocess_groupclause(root, gs.set);
    } else {
      rollup.groupClause = null;
    }
    // Is it hashable? We pretend empty sets are hashable even though we
    // actually force them not to be hashed later. But don't bother if
    // there's nothing but empty sets (since in that case we can't hash
    // anything).
    if (gs.set !== null && !bms_overlap_list(gd.unhashable_refs, gs.set)) {
      rollup.hashable = true;
      gd.any_hashable = true;
    }
    // Now that we've pinned down an order for the groupClause for this
    // list of grouping sets, we need to remap the entries in the grouping
    // sets from sortgrouprefs to plain indices (0-based) into the
    // groupClause for this collection of grouping sets. We keep the
    // original form for later use, though.
    rollup.gsets = remap_to_groupclause_idx(rollup.groupClause, current_sets, gd.tleref_to_colnum_map);
    rollup.gsets_data = current_sets;
    gd.rollups = lappend(gd.rollups, rollup);
  }
  if (gd.unsortable_sets) {
    // We have not yet pinned down a groupclause for this, but we will
    // need index-based lists for estimation purposes. Construct
    // hash_sets_idx based on the entire original groupclause for now.
    gd.hash_sets_idx = remap_to_groupclause_idx(parse.groupClause, gd.unsortable_sets, gd.tleref_to_colnum_map);
    gd.any_hashable = true;
  }
  return gd;
}

/**
 * Given a groupclause and a list of GroupingSetData, return equivalent sets
 * (without annotation) mapped to indexes into the given groupclause.
 */
export function remap_to_groupclause_idx(groupClause: List, gsets: List, tleref_to_colnum_map: Arr<number>): List {
  let ref: number = 0;
  let result: List = null;
  let lc: ListCell = null;
  for (let lc__state = { l: groupClause, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const gc: SortGroupClause = lc.ptr_value;
    tleref_to_colnum_map[gc.tleSortGroupRef] = ref++;
  }
  for (let lc__state = { l: gsets, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let set: List = null;
    let lc2: ListCell = null;
    const gs: GroupingSetData = lc.ptr_value;
    for (let lc2__state = { l: gs.set, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      set = lappend_int(set, tleref_to_colnum_map[lc2.int_value]);
    }
    result = lappend(result, set);
  }
  return result;
}

/** preprocess_rowmarks - set up PlanRowMarks if needed */
export function preprocess_rowmarks(root: PlannerInfo): void {
  const parse: Query = root.parse;
  let rels: Bitmapset = null;
  let prowmarks: List = null;
  let l: ListCell = null;
  let i: number = 0;
  if (parse.rowMarks) {
    // We've got trouble if FOR [KEY] UPDATE/SHARE appears inside
    // grouping, since grouping renders a reference to individual tuple
    // CTIDs invalid.  This is also checked at parse time, but that's
    // insufficient because of rule substitution, query pullup, etc.
    CheckSelectLocking(parse, list_nth_cell(parse.rowMarks, 0).ptr_value.strength);
  } else {
    // We only need rowmarks for UPDATE, DELETE, MERGE, or FOR [KEY]
    // UPDATE/SHARE.
    if (parse.commandType !== CMD_UPDATE && parse.commandType !== CMD_DELETE && parse.commandType !== CMD_MERGE) {
      return;
    }
  }
  // We need to have rowmarks for all base relations except the target. We
  // make a bitmapset of all base rels and then remove the items we don't
  // need or have FOR [KEY] UPDATE/SHARE marks for.
  rels = get_relids_in_jointree(parse.jointree as any as Node, false, false);
  if (parse.resultRelation) {
    rels = bms_del_member(rels, parse.resultRelation);
  }
  // Convert RowMarkClauses to PlanRowMark representation.
  prowmarks = null;
  for (let l__state = { l: parse.rowMarks, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rc: RowMarkClause = l.ptr_value;
    const rte: RangeTblEntry = list_nth(parse.rtable, (rc.rti - 1) >>> 0 | 0);
    let newrc: PlanRowMark = null;
    // Currently, it is syntactically impossible to have FOR UPDATE et al
    // applied to an update/delete target rel.  If that ever becomes
    // possible, we should drop the target from the PlanRowMark list.
    // Ignore RowMarkClauses for subqueries; they aren't real tables and
    // can't support true locking.  Subqueries that got flattened into the
    // main query should be ignored completely.  Any that didn't will get
    // ROW_MARK_COPY items in the next loop.
    if (rte.rtekind !== RTE_RELATION) {
      continue;
    }
    rels = bms_del_member(rels, rc.rti | 0);
    newrc = makeNode(PlanRowMark, T_PlanRowMark);
    newrc.rti = newrc.prti = rc.rti;
    newrc.rowmarkId = ++root.glob.lastRowMarkId;
    newrc.markType = select_rowmark_type(rte, rc.strength);
    newrc.allMarkTypes = 1 << newrc.markType;
    newrc.strength = rc.strength;
    newrc.waitPolicy = rc.waitPolicy;
    newrc.isParent = false;
    prowmarks = lappend(prowmarks, newrc);
  }
  // Now, add rowmarks for any non-target, non-locked base relations.
  i = 0;
  for (let l__state = { l: parse.rtable, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rte: RangeTblEntry = l.ptr_value;
    let newrc: PlanRowMark = null;
    i++;
    if (!bms_is_member(i, rels)) {
      continue;
    }
    newrc = makeNode(PlanRowMark, T_PlanRowMark);
    newrc.rti = newrc.prti = i >>> 0;
    newrc.rowmarkId = ++root.glob.lastRowMarkId;
    newrc.markType = select_rowmark_type(rte, LCS_NONE);
    newrc.allMarkTypes = 1 << newrc.markType;
    newrc.strength = LCS_NONE;
    newrc.waitPolicy = LockWaitBlock; // doesn't matter
    newrc.isParent = false;
    prowmarks = lappend(prowmarks, newrc);
  }
  root.rowMarks = prowmarks;
}

/** Select RowMarkType to use for a given table */
export function select_rowmark_type(rte: RangeTblEntry, strength: LockClauseStrength): RowMarkType {
  if (rte.rtekind !== RTE_RELATION) {
    // If it's not a table at all, use ROW_MARK_COPY
    return ROW_MARK_COPY;
  } else if (rte.relkind === RELKIND_FOREIGN_TABLE) {
    // Let the FDW select the rowmark type, if it wants to
    const fdwroutine: FdwRoutine = GetFdwRoutineByRelId(rte.relid);
    if (fdwroutine.GetForeignRowMarkType !== null) {
      return fdwroutine.GetForeignRowMarkType(rte, strength);
    }
    // Otherwise, use ROW_MARK_COPY by default
    return ROW_MARK_COPY;
  } else {
    // Regular table, apply the appropriate lock type
    switch (strength) {
      case LCS_NONE:
        // We don't need a tuple lock, only the ability to re-fetch
        // the row.
        return ROW_MARK_REFERENCE;
        break;
      case LCS_FORKEYSHARE:
        return ROW_MARK_KEYSHARE;
        break;
      case LCS_FORSHARE:
        return ROW_MARK_SHARE;
        break;
      case LCS_FORNOKEYUPDATE:
        return ROW_MARK_NOKEYEXCLUSIVE;
        break;
      case LCS_FORUPDATE:
        return ROW_MARK_EXCLUSIVE;
        break;
    }
    throw elog(21, $c, 2862, 'select_rowmark_type')("unrecognized LockClauseStrength %d", strength | 0);
    return ROW_MARK_EXCLUSIVE; // keep compiler quiet
  }
}

/**
 * preprocess_limit - do pre-estimation for LIMIT and/or OFFSET clauses
 *
 * We try to estimate the values of the LIMIT/OFFSET clauses, and pass the
 * results back in *count_est and *offset_est.  These variables are set to
 * 0 if the corresponding clause is not present, and -1 if it's present
 * but we couldn't estimate the value for it.  (The "0" convention is OK
 * for OFFSET but a little bit bogus for LIMIT: effectively we estimate
 * LIMIT 0 as though it were LIMIT 1.  But this is in line with the planner's
 * usual practice of never estimating less than one row.)  These values will
 * be passed to create_limit_path, which see if you change this code.
 *
 * The return value is the suitably adjusted tuple_fraction to use for
 * planning the query.  This adjustment is not overridable, since it reflects
 * plan actions that grouping_planner() will certainly take, not assumptions
 * about context.
 */
export function preprocess_limit(root: PlannerInfo, tuple_fraction: number, offset_est: Arr<bigint>, count_est: Arr<bigint>): number {
  const parse: Query = root.parse;
  let est: Node = null;
  let limit_fraction: number = 0;
  // Should not be called unless LIMIT or OFFSET
  // Try to obtain the clause values.  We use estimate_expression_value
  // primarily because it can sometimes do something useful with Params.
  if (parse.limitCount) {
    est = estimate_expression_value(root, parse.limitCount);
    if (est !== null && est.type === T_Const) {
      if ((est as any as Const).constisnull) {
        // NULL indicates LIMIT ALL, ie, no limit
        count_est[0] = 0n; // treat as not present
      } else {
        count_est[0] = DatumGetInt64((est as any as Const).constvalue);
        if (count_est[0] <= 0n) {
          count_est[0] = 1n; // force to at least 1
        }
      }
    } else {
      count_est[0] = -1n; // can't estimate
    }
  } else {
    count_est[0] = 0n; // not present
  }
  if (parse.limitOffset) {
    est = estimate_expression_value(root, parse.limitOffset);
    if (est !== null && est.type === T_Const) {
      if ((est as any as Const).constisnull) {
        // Treat NULL as no offset; the executor will too
        offset_est[0] = 0n; // treat as not present
      } else {
        offset_est[0] = DatumGetInt64((est as any as Const).constvalue);
        if (offset_est[0] < 0n) {
          offset_est[0] = 0n; // treat as not present
        }
      }
    } else {
      offset_est[0] = -1n; // can't estimate
    }
  } else {
    offset_est[0] = 0n; // not present
  }
  if (count_est[0] !== 0n) {
    // A LIMIT clause limits the absolute number of tuples returned.
    // However, if it's not a constant LIMIT then we have to guess; for
    // lack of a better idea, assume 10% of the plan's result is wanted.
    if (count_est[0] < 0n || offset_est[0] < 0n) {
      // LIMIT or OFFSET is an expression ... punt ...
      limit_fraction = 0.1;
    } else {
      // LIMIT (plus OFFSET, if any) is max number of tuples needed
      limit_fraction = Number(count_est[0]) + Number(offset_est[0]);
    }
    // If we have absolute limits from both caller and LIMIT, use the
    // smaller value; likewise if they are both fractional.  If one is
    // fractional and the other absolute, we can't easily determine which
    // is smaller, but we use the heuristic that the absolute will usually
    // be smaller.
    if (tuple_fraction >= 1) {
      if (limit_fraction >= 1) {
        // both absolute
        tuple_fraction = tuple_fraction < limit_fraction ? tuple_fraction : limit_fraction;
      }
      // caller absolute, limit fractional; use caller's value
    } else if (tuple_fraction > 0) {
      if (limit_fraction >= 1) {
        // caller fractional, limit absolute; use limit
        tuple_fraction = limit_fraction;
      } else {
        // both fractional
        tuple_fraction = tuple_fraction < limit_fraction ? tuple_fraction : limit_fraction;
      }
    } else {
      // no info from caller, just use limit
      tuple_fraction = limit_fraction;
    }
  } else if (offset_est[0] !== 0n && tuple_fraction > 0) {
    // We have an OFFSET but no LIMIT.  This acts entirely differently
    // from the LIMIT case: here, we need to increase rather than decrease
    // the caller's tuple_fraction, because the OFFSET acts to cause more
    // tuples to be fetched instead of fewer.  This only matters if we got
    // a tuple_fraction > 0, however.
    //
    // As above, use 10% if OFFSET is present but unestimatable.
    if (offset_est[0] < 0n) {
      limit_fraction = 0.1;
    } else {
      limit_fraction = Number(offset_est[0]);
    }
    // If we have absolute counts from both caller and OFFSET, add them
    // together; likewise if they are both fractional.  If one is
    // fractional and the other absolute, we want to take the larger, and
    // we heuristically assume that's the fractional one.
    if (tuple_fraction >= 1) {
      if (limit_fraction >= 1) {
        // both absolute, so add them together
        tuple_fraction += limit_fraction;
      } else {
        // caller absolute, limit fractional; use limit
        tuple_fraction = limit_fraction;
      }
    } else {
      if (limit_fraction >= 1) {
        // caller fractional, limit absolute; use caller's value
      } else {
        // both fractional, so add them together
        tuple_fraction += limit_fraction;
        if (tuple_fraction >= 1) {
          tuple_fraction = 0; // assume fetch all
        }
      }
    }
  }
  return tuple_fraction;
}

/**
 * limit_needed - do we actually need a Limit plan node?
 *
 * If we have constant-zero OFFSET and constant-null LIMIT, we can skip adding
 * a Limit node.  This is worth checking for because "OFFSET 0" is a common
 * locution for an optimization fence.  (Because other places in the planner
 * merely check whether parse->limitOffset isn't NULL, it will still work as
 * an optimization fence --- we're just suppressing unnecessary run-time
 * overhead.)
 *
 * This might look like it could be merged into preprocess_limit, but there's
 * a key distinction: here we need hard constants in OFFSET/LIMIT, whereas
 * in preprocess_limit it's good enough to consider estimated values.
 */
export function limit_needed(parse: Query): boolean {
  let node: Node = null;
  node = parse.limitCount;
  if (node) {
    if (node.type === T_Const) {
      // NULL indicates LIMIT ALL, ie, no limit
      if (!(node as any as Const).constisnull) {
        return true; // LIMIT with a constant value
      }
    } else {
      return true; // non-constant LIMIT
    }
  }
  node = parse.limitOffset;
  if (node) {
    if (node.type === T_Const) {
      // Treat NULL as no offset; the executor would too
      if (!(node as any as Const).constisnull) {
        const offset: bigint = DatumGetInt64((node as any as Const).constvalue);
        if (offset !== 0n) {
          return true; // OFFSET with a nonzero value
        }
      }
    } else {
      return true; // non-constant OFFSET
    }
  }
  return false; // don't need a Limit plan node
}

/**
 * preprocess_groupclause - do preparatory work on GROUP BY clause
 *
 * The idea here is to adjust the ordering of the GROUP BY elements
 * (which in itself is semantically insignificant) to match ORDER BY,
 * thereby allowing a single sort operation to both implement the ORDER BY
 * requirement and set up for a Unique step that implements GROUP BY.
 * We also consider partial match between GROUP BY and ORDER BY elements,
 * which could allow to implement ORDER BY using the incremental sort.
 *
 * We also consider other orderings of the GROUP BY elements, which could
 * match the sort ordering of other possible plans (eg an indexscan) and
 * thereby reduce cost.  This is implemented during the generation of grouping
 * paths.  See get_useful_group_keys_orderings() for details.
 *
 * Note: we need no comparable processing of the distinctClause because
 * the parser already enforced that that matches ORDER BY.
 *
 * Note: we return a fresh List, but its elements are the same
 * SortGroupClauses appearing in parse->groupClause.  This is important
 * because later processing may modify the processed_groupClause list.
 *
 * For grouping sets, the order of items is instead forced to agree with that
 * of the grouping set (and items not in the grouping set are skipped). The
 * work of sorting the order of grouping set elements to match the ORDER BY if
 * possible is done elsewhere.
 */
export function preprocess_groupclause(root: PlannerInfo, force: List): List {
  const parse: Query = root.parse;
  let new_groupclause: List = null;
  let sl: ListCell = null;
  let gl: ListCell = null;
  // For grouping sets, we need to force the ordering
  if (force) {
    for (let sl__state = { l: force, i: 0 } as ForEachState; sl__state.l !== null && sl__state.i < sl__state.l.length ? (sl = ListCell.at(sl__state.l.elements, sl__state.i), 1) : (sl = null, 0); sl__state.i++) {
      const ref: Index = sl.int_value >>> 0;
      const cl: SortGroupClause = get_sortgroupref_clause(ref, parse.groupClause);
      new_groupclause = lappend(new_groupclause, cl);
    }
    return new_groupclause;
  }
  // If no ORDER BY, nothing useful to do here
  if (parse.sortClause === null) {
    return list_copy(parse.groupClause);
  }
  // Scan the ORDER BY clause and construct a list of matching GROUP BY
  // items, but only as far as we can make a matching prefix.
  //
  // This code assumes that the sortClause contains no duplicate items.
  for (let sl__state = { l: parse.sortClause, i: 0 } as ForEachState; sl__state.l !== null && sl__state.i < sl__state.l.length ? (sl = ListCell.at(sl__state.l.elements, sl__state.i), 1) : (sl = null, 0); sl__state.i++) {
    const sc: SortGroupClause = sl.ptr_value;
    for (let gl__state = { l: parse.groupClause, i: 0 } as ForEachState; gl__state.l !== null && gl__state.i < gl__state.l.length ? (gl = ListCell.at(gl__state.l.elements, gl__state.i), 1) : (gl = null, 0); gl__state.i++) {
      const gc: SortGroupClause = gl.ptr_value;
      if (equal(gc, sc)) {
        new_groupclause = lappend(new_groupclause, gc);
        break;
      }
    }
    if (gl === null) {
      break;
    }
    // no match, so stop scanning
  }
  // If no match at all, no point in reordering GROUP BY
  if (new_groupclause === null) {
    return list_copy(parse.groupClause);
  }
  // Add any remaining GROUP BY items to the new list.  We don't require a
  // complete match, because even partial match allows ORDER BY to be
  // implemented using incremental sort.  Also, give up if there are any
  // non-sortable GROUP BY items, since then there's no hope anyway.
  for (let gl__state = { l: parse.groupClause, i: 0 } as ForEachState; gl__state.l !== null && gl__state.i < gl__state.l.length ? (gl = ListCell.at(gl__state.l.elements, gl__state.i), 1) : (gl = null, 0); gl__state.i++) {
    const gc: SortGroupClause = gl.ptr_value;
    if (list_member_ptr(new_groupclause, gc)) {
      continue;
    }
    // it matched an ORDER BY item
    if (gc.sortop === 0) { // give up, GROUP BY can't be sorted
      return list_copy(parse.groupClause);
    }
    new_groupclause = lappend(new_groupclause, gc);
  }
  // Success --- install the rearranged GROUP BY list
  return new_groupclause;
}

/**
 * Extract lists of grouping sets that can be implemented using a single
 * rollup-type aggregate pass each. Returns a list of lists of grouping sets.
 *
 * Input must be sorted with smallest sets first. Result has each sublist
 * sorted with smallest sets first.
 *
 * We want to produce the absolute minimum possible number of lists here to
 * avoid excess sorts. Fortunately, there is an algorithm for this; the problem
 * of finding the minimal partition of a partially-ordered set into chains
 * (which is what we need, taking the list of grouping sets as a poset ordered
 * by set inclusion) can be mapped to the problem of finding the maximum
 * cardinality matching on a bipartite graph, which is solvable in polynomial
 * time with a worst case of no worse than O(n^2.5) and usually much
 * better. Since our N is at most 4096, we don't need to consider fallbacks to
 * heuristic or approximate methods.  (Planning time for a 12-d cube is under
 * half a second on my modest system even with optimization off and assertions
 * on.)
 */
export function extract_rollup_sets(groupingSets: List): List {
  const num_sets_raw: number = list_length(groupingSets);
  let num_empty: number = 0;
  let num_sets: number = 0; // distinct sets
  let num_chains: number = 0;
  let result: List = null;
  let results: Arr<List> = null;
  let orig_sets: Arr<List> = null;
  let set_masks: Arr<Bitmapset> = null;
  let chains: Arr<number> = null;
  let adjacency: Arr<Arr<number>> = null;
  let adjacency_buf: Arr<number> = null;
  let state_: BipartiteMatchState = null;
  let i: number = 0;
  let j: number = 0;
  let j_size: number = 0;
  let lc1: ListCell = list_head(groupingSets);
  let lc: ListCell = null;
  // Start by stripping out empty sets.  The algorithm doesn't require this,
  // but the planner currently needs all empty sets to be returned in the
  // first list, so we strip them here and add them back after.
  while (lc1 !== null && lc1.ptr_value === null) {
    ++num_empty;
    lc1 = lnext(groupingSets, lc1);
  }
  // bail out now if it turns out that all we had were empty sets.
  if (lc1 === null) {
    return list_make1_impl(T_List, list_make_ptr_cell(groupingSets));
  }
  // We don't strictly need to remove duplicate sets here, but if we don't,
  // they tend to become scattered through the result, which is a bit
  // confusing (and irritating if we ever decide to optimize them out).
  // So we remove them here and add them back after.
  //
  // For each non-duplicate set, we fill in the following:
  //
  // orig_sets[i] = list of the original set lists
  // set_masks[i] = bitmapset for testing inclusion
  // adjacency[i] = array [n, v1, v2, ... vn] of adjacency indices
  //
  // chains[i] will be the result group this set is assigned to.
  //
  // We index all of these from 1 rather than 0 because it is convenient
  // to leave 0 free for the NIL node in the graph algorithm.
  orig_sets = newArray(num_sets_raw + 1, null);
  set_masks = newArray(num_sets_raw + 1, null);
  adjacency = newArray(num_sets_raw + 1, null);
  adjacency_buf = numbers(Int16Array, num_sets_raw + 1);
  j_size = 0;
  j = 0;
  i = 1;
  for (let lc__state = for_each_cell_setup(groupingSets, lc1); lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const candidate: List = lc.ptr_value;
    let candidate_set: Bitmapset = null;
    let lc2: ListCell = null;
    let dup_of: number = 0;
    for (let lc2__state = { l: candidate, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      candidate_set = bms_add_member(candidate_set, lc2.int_value);
    }
    // we can only be a dup if we're the same length as a previous set
    if (j_size === list_length(candidate)) {
      let k: number = 0;
      for (k = j; k < i; ++k) {
        if (bms_equal(set_masks[k], candidate_set)) {
          dup_of = k;
          break;
        }
      }
    } else if (j_size < list_length(candidate)) {
      j_size = list_length(candidate);
      j = i;
    }
    if (dup_of > 0) {
      orig_sets[dup_of] = lappend(orig_sets[dup_of], candidate);
      bms_free(candidate_set);
    } else {
      let k: number = 0;
      let n_adj: number = 0;
      orig_sets[i] = list_make1_impl(T_List, list_make_ptr_cell(candidate));
      set_masks[i] = candidate_set;
      // fill in adjacency list; no need to compare equal-size sets
      for (k = j - 1; k > 0; --k) {
        if (bms_is_subset(set_masks[k], candidate_set)) {
          adjacency_buf[++n_adj] = toInt16(k);
        }
      }
      if (n_adj > 0) {
        adjacency_buf[0] = toInt16(n_adj);
        adjacency[i] = numbers(Int16Array, n_adj + 1);
        copyNumbers(adjacency[i], 0, adjacency_buf, 0, "i16", (n_adj + 1) * 2);
      } else {
        adjacency[i] = null;
      }
      ++i;
    }
  }
  num_sets = i - 1;
  // Apply the graph matching algorithm to do the work.
  state_ = BipartiteMatch(num_sets, num_sets, adjacency);
  // Now, the state->pair* fields have the info we need to assign sets to
  // chains. Two sets (u,v) belong to the same chain if pair_uv[u] = v or
  // pair_vu[v] = u (both will be true, but we check both so that we can do
  // it in one pass)
  chains = numbers(Int32Array, num_sets + 1);
  for (i = 1; i <= num_sets; ++i) {
    const u: number = state_.pair_vu[i];
    const v: number = state_.pair_uv[i];
    if (u > 0 && u < i) {
      chains[i] = chains[u];
    } else if (v > 0 && v < i) {
      chains[i] = chains[v];
    } else {
      chains[i] = ++num_chains;
    }
  }
  // build result lists.
  results = newArray(num_chains + 1, null);
  for (i = 1; i <= num_sets; ++i) {
    const c: number = chains[i];
    results[c] = list_concat(results[c], orig_sets[i]);
  }
  // push any empty sets back on the first list.
  while (num_empty-- > 0) {
    results[1] = lcons(null, results[1]);
  }
  // make result list
  for (i = 1; i <= num_chains; ++i) {
    result = lappend(result, results[i]);
  }
  // Free all the things.
  //
  // (This is over-fussy for small sets but for large sets we could have
  // tied up a nontrivial amount of memory.)
  BipartiteMatchFree(state_);
  pfree(results);
  pfree(typed(chains, "i32"));
  for (i = 1; i <= num_sets; ++i) {
    if (adjacency[i]) {
      pfree(adjacency[i]);
    }
  }
  pfree(adjacency);
  pfree(typed(adjacency_buf, "i16"));
  pfree(orig_sets);
  for (i = 1; i <= num_sets; ++i) {
    bms_free(set_masks[i]);
  }
  pfree(set_masks);
  return result;
}

/**
 * Reorder the elements of a list of grouping sets such that they have correct
 * prefix relationships. Also inserts the GroupingSetData annotations.
 *
 * The input must be ordered with smallest sets first; the result is returned
 * with largest sets first.  Note that the result shares no list substructure
 * with the input, so it's safe for the caller to modify it later.
 *
 * If we're passed in a sortclause, we follow its order of columns to the
 * extent possible, to minimize the chance that we add unnecessary sorts.
 * (We're trying here to ensure that GROUPING SETS ((a,b,c),(c)) ORDER BY c,b,a
 * gets implemented in one pass.)
 */
export function reorder_grouping_sets(groupingSets: List, sortclause: List): List {
  let lc: ListCell = null;
  let previous: List = null;
  let result: List = null;
  for (let lc__state = { l: groupingSets, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const candidate: List = lc.ptr_value;
    let new_elems: List = list_difference_int(candidate, previous);
    const gs: GroupingSetData = makeNode(GroupingSetData, T_GroupingSetData);
    while (list_length(sortclause) > list_length(previous) && new_elems !== null) {
      const sc: SortGroupClause = list_nth(sortclause, list_length(previous));
      const ref: number = sc.tleSortGroupRef | 0;
      if (list_member_int(new_elems, ref)) {
        previous = lappend_int(previous, ref);
        new_elems = list_delete_int(new_elems, ref);
      } else {
        // diverged from the sortclause; give up on it
        sortclause = null;
        break;
      }
    }
    previous = list_concat(previous, new_elems);
    gs.set = list_copy(previous);
    result = lcons(gs, result);
  }
  list_free(previous);
  return result;
}

/**
 * has_volatile_pathkey
 *   Returns true if any PathKey in 'keys' has an EquivalenceClass
 *   containing a volatile function.  Otherwise returns false.
 */
export function has_volatile_pathkey(keys: List): boolean {
  let lc: ListCell = null;
  for (let lc__state = { l: keys, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const pathkey: PathKey = lc.ptr_value;
    if (pathkey.pk_eclass.ec_has_volatile) {
      return true;
    }
  }
  return false;
}

/**
 * adjust_group_pathkeys_for_groupagg
 *   Add pathkeys to root->group_pathkeys to reflect the best set of
 *   pre-ordered input for ordered aggregates.
 *
 * We define "best" as the pathkeys that suit the largest number of
 * aggregate functions.  We find these by looking at the first ORDER BY /
 * DISTINCT aggregate and take the pathkeys for that before searching for
 * other aggregates that require the same or a more strict variation of the
 * same pathkeys.  We then repeat that process for any remaining aggregates
 * with different pathkeys and if we find another set of pathkeys that suits a
 * larger number of aggregates then we select those pathkeys instead.
 *
 * When the best pathkeys are found we also mark each Aggref that can use
 * those pathkeys as aggpresorted = true.
 *
 * Note: When an aggregate function's ORDER BY / DISTINCT clause contains any
 * volatile functions, we never make use of these pathkeys.  We want to ensure
 * that sorts using volatile functions are done independently in each Aggref
 * rather than once at the query level.  If we were to allow this then Aggrefs
 * with compatible sort orders would all transition their rows in the same
 * order if those pathkeys were deemed to be the best pathkeys to sort on.
 * Whereas, if some other set of Aggref's pathkeys happened to be deemed
 * better pathkeys to sort on, then the volatile function Aggrefs would be
 * left to perform their sorts individually.  To avoid this inconsistent
 * behavior which could make Aggref results depend on what other Aggrefs the
 * query contains, we always force Aggrefs with volatile functions to perform
 * their own sorts.
 */
export function adjust_group_pathkeys_for_groupagg(root: PlannerInfo): void {
  const grouppathkeys: List = root.group_pathkeys;
  let bestpathkeys: List = null;
  let bestaggs: Bitmapset = null;
  let unprocessed_aggs: Bitmapset = null;
  let lc: ListCell = null;
  let i: number = 0;
  // Shouldn't be here if there are grouping sets
  // Shouldn't be here unless there are some ordered aggregates
  // Do nothing if disabled
  if (!enable_presorted_aggregate) {
    return;
  }
  // Make a first pass over all AggInfos to collect a Bitmapset containing
  // the indexes of all AggInfos to be processed below.
  unprocessed_aggs = null;
  for (let lc__state = { l: root.agginfos, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const agginfo: AggInfo = lc.ptr_value;
    const aggref: Aggref = list_nth_cell(agginfo.aggrefs, 0).ptr_value;
    if (aggref.aggkind !== 110 /* 'n' */) {
      continue;
    }
    // Skip unless there's a DISTINCT or ORDER BY clause
    if (aggref.aggdistinct === null && aggref.aggorder === null) {
      continue;
    }
    // Additional safety checks are needed if there's a FILTER clause
    if (aggref.aggfilter !== null) {
      let lc2: ListCell = null;
      let allow_presort: boolean = true;
      // When the Aggref has a FILTER clause, it's possible that the
      // filter removes rows that cannot be sorted because the
      // expression to sort by results in an error during its
      // evaluation.  This is a problem for presorting as that happens
      // before the FILTER, whereas without presorting, the Aggregate
      // node will apply the FILTER *before* sorting.  So that we never
      // try to sort anything that might error, here we aim to skip over
      // any Aggrefs with arguments with expressions which, when
      // evaluated, could cause an ERROR.  Vars and Consts are ok. There
      // may be more cases that should be allowed, but more thought
      // needs to be given.  Err on the side of caution.
      for (let lc2__state = { l: aggref.args, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        const tle: TargetEntry = lc2.ptr_value;
        let expr: Expr = tle.expr;
        while ((expr as any as Node).type === T_RelabelType) {
          expr = (expr as any as RelabelType).arg;
        }
        // Common case, Vars and Consts are ok
        if ((expr as any as Node).type === T_Var || (expr as any as Node).type === T_Const) {
          continue;
        }
        // Unsupported.  Don't try to presort for this Aggref
        allow_presort = false;
        break;
      }
      // Skip unsupported Aggrefs
      if (!allow_presort) {
        continue;
      }
    }
    unprocessed_aggs = bms_add_member(unprocessed_aggs, lc__state.i);
  }
  // Now process all the unprocessed_aggs to find the best set of pathkeys
  // for the given set of aggregates.
  //
  // On the first outer loop here 'bestaggs' will be empty.   We'll populate
  // this during the first loop using the pathkeys for the very first
  // AggInfo then taking any stronger pathkeys from any other AggInfos with
  // a more strict set of compatible pathkeys.  Once the outer loop is
  // complete, we mark off all the aggregates with compatible pathkeys then
  // remove those from the unprocessed_aggs and repeat the process to try to
  // find another set of pathkeys that are suitable for a larger number of
  // aggregates.  The outer loop will stop when there are not enough
  // unprocessed aggregates for it to be possible to find a set of pathkeys
  // to suit a larger number of aggregates.
  bestpathkeys = null;
  bestaggs = null;
  while (bms_num_members(unprocessed_aggs) > bms_num_members(bestaggs)) {
    let aggindexes: Bitmapset = null;
    let currpathkeys: List = null;
    i = -1;
    while ((i = bms_next_member(unprocessed_aggs, i)) >= 0) {
      const agginfo: AggInfo = list_nth(root.agginfos, i);
      const aggref: Aggref = list_nth_cell(agginfo.aggrefs, 0).ptr_value;
      let sortlist: List = null;
      let pathkeys: List = null;
      if (aggref.aggdistinct !== null) {
        sortlist = aggref.aggdistinct;
      } else {
        sortlist = aggref.aggorder;
      }
      pathkeys = make_pathkeys_for_sortclauses(root, sortlist, aggref.args);
      // Ignore Aggrefs which have volatile functions in their ORDER BY
      // or DISTINCT clause.
      if (has_volatile_pathkey(pathkeys)) {
        unprocessed_aggs = bms_del_member(unprocessed_aggs, i);
        continue;
      }
      // When not set yet, take the pathkeys from the first unprocessed
      // aggregate.
      if (currpathkeys === null) {
        currpathkeys = pathkeys;
        // include the GROUP BY pathkeys, if they exist
        if (grouppathkeys !== null) {
          currpathkeys = append_pathkeys(list_copy(grouppathkeys), currpathkeys);
        }
        // record that we found pathkeys for this aggregate
        aggindexes = bms_add_member(aggindexes, i);
      } else {
        // now look for a stronger set of matching pathkeys
        // include the GROUP BY pathkeys, if they exist
        if (grouppathkeys !== null) {
          pathkeys = append_pathkeys(list_copy(grouppathkeys), pathkeys);
        }
        // are 'pathkeys' compatible or better than 'currpathkeys'?
        switch (compare_pathkeys(currpathkeys, pathkeys)) {
          case PATHKEYS_BETTER2:
            // 'pathkeys' are stronger, use these ones instead
            currpathkeys = pathkeys;
          case PATHKEYS_BETTER1:
            // 'pathkeys' are less strict
          case PATHKEYS_EQUAL:
            // mark this aggregate as covered by 'currpathkeys'
            aggindexes = bms_add_member(aggindexes, i);
            break;
          case PATHKEYS_DIFFERENT:
            break;
        }
      }
    }
    // remove the aggregates that we've just processed
    unprocessed_aggs = bms_del_members(unprocessed_aggs, aggindexes);
    // If this pass included more aggregates than the previous best then
    // use these ones as the best set.
    if (bms_num_members(aggindexes) > bms_num_members(bestaggs)) {
      bestaggs = aggindexes;
      bestpathkeys = currpathkeys;
    }
  }
  // If we found any ordered aggregates, update root->group_pathkeys to add
  // the best set of aggregate pathkeys.  Note that bestpathkeys includes
  // the original GROUP BY pathkeys already.
  if (bestpathkeys !== null) {
    root.group_pathkeys = bestpathkeys;
  }
  // Now that we've found the best set of aggregates we can set the
  // presorted flag to indicate to the executor that it needn't bother
  // performing a sort for these Aggrefs.  We're able to do this now as
  // there's no chance of a Hash Aggregate plan as create_grouping_paths
  // will not mark the GROUP BY as GROUPING_CAN_USE_HASH due to the presence
  // of ordered aggregates.
  i = -1;
  while ((i = bms_next_member(bestaggs, i)) >= 0) {
    const agginfo: AggInfo = list_nth(root.agginfos, i);
    for (let lc__state = { l: agginfo.aggrefs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const aggref: Aggref = lc.ptr_value;
      aggref.aggpresorted = true;
    }
  }
}

/** Compute query_pathkeys and other pathkeys during plan generation */
export function standard_qp_callback(root: PlannerInfo, extra: any): void {
  const parse: Query = root.parse;
  const qp_extra: standard_qp_extra = extra;
  const tlist: List = root.processed_tlist;
  const activeWindows: List = qp_extra.activeWindows;
  // Calculate pathkeys that represent grouping/ordering and/or ordered
  // aggregate requirements.
  if (qp_extra.gset_data) {
    // With grouping sets, just use the first RollupData's groupClause. We
    // don't make any effort to optimize grouping clauses when there are
    // grouping sets, nor can we combine aggregate ordering keys with
    // grouping.
    const rollups: List = qp_extra.gset_data.rollups;
    const groupClause = [rollups ? list_nth_cell(rollups, 0).ptr_value.groupClause : null];
    if (grouping_is_sortable(groupClause[0])) {
      const sortable = [false];
      // The groupClause is logically below the grouping step.  So if
      // there is an RTE entry for the grouping step, we need to remove
      // its RT index from the sort expressions before we make PathKeys
      // for them.
      root.group_pathkeys = make_pathkeys_for_sortclauses_extended(root, groupClause, tlist, false, parse.hasGroupRTE, sortable, false);
      root.num_groupby_pathkeys = list_length(root.group_pathkeys);
    } else {
      root.group_pathkeys = null;
      root.num_groupby_pathkeys = 0;
    }
  } else if (parse.groupClause !== null || root.numOrderedAggs > 0) {
    // With a plain GROUP BY list, we can remove any grouping items that
    // are proven redundant by EquivalenceClass processing.  For example,
    // we can remove y given "WHERE x = y GROUP BY x, y".  These aren't
    // especially common cases, but they're nearly free to detect.  Note
    // that we remove redundant items from processed_groupClause but not
    // the original parse->groupClause.
    const sortable = [false];
    // Convert group clauses into pathkeys.  Set the ec_sortref field of
    // EquivalenceClass'es if it's not set yet.
    root.group_pathkeys = make_pathkeys_for_sortclauses_extended(root, root.processed_groupClause$, tlist, true, false, sortable, true);
    if (!sortable[0]) {
      // Can't sort; no point in considering aggregate ordering either
      root.group_pathkeys = null;
      root.num_groupby_pathkeys = 0;
    } else {
      root.num_groupby_pathkeys = list_length(root.group_pathkeys);
      // If we have ordered aggs, consider adding onto group_pathkeys
      if (root.numOrderedAggs > 0) {
        adjust_group_pathkeys_for_groupagg(root);
      }
    }
  } else {
    root.group_pathkeys = null;
    root.num_groupby_pathkeys = 0;
  }
  // We consider only the first (bottom) window in pathkeys logic
  if (activeWindows !== null) {
    const wc: WindowClause = list_nth_cell(activeWindows, 0).ptr_value;
    root.window_pathkeys = make_pathkeys_for_window(root, wc, tlist);
  } else {
    root.window_pathkeys = null;
  }
  // As with GROUP BY, we can discard any DISTINCT items that are proven
  // redundant by EquivalenceClass processing.  The non-redundant list is
  // kept in root->processed_distinctClause, leaving the original
  // parse->distinctClause alone.
  if (parse.distinctClause) {
    const sortable = [false];
    // Make a copy since pathkey processing can modify the list
    root.processed_distinctClause = list_copy(parse.distinctClause);
    root.distinct_pathkeys = make_pathkeys_for_sortclauses_extended(root, root.processed_distinctClause$, tlist, true, false, sortable, false);
    if (!sortable[0]) {
      root.distinct_pathkeys = null;
    }
  } else {
    root.distinct_pathkeys = null;
  }
  root.sort_pathkeys = make_pathkeys_for_sortclauses(root, parse.sortClause, tlist);
  // setting setop_pathkeys might be useful to the union planner
  if (qp_extra.setop !== null) {
    const groupClauses = [null] as Arr<List>;
    const sortable = [false];
    groupClauses[0] = generate_setop_child_grouplist(qp_extra.setop, tlist);
    root.setop_pathkeys = make_pathkeys_for_sortclauses_extended(root, groupClauses, tlist, false, false, sortable, false);
    if (!sortable[0]) {
      root.setop_pathkeys = null;
    }
  } else {
    root.setop_pathkeys = null;
  }
  // Figure out whether we want a sorted result from query_planner.
  //
  // If we have a sortable GROUP BY clause, then we want a result sorted
  // properly for grouping.  Otherwise, if we have window functions to
  // evaluate, we try to sort for the first window.  Otherwise, if there's a
  // sortable DISTINCT clause that's more rigorous than the ORDER BY clause,
  // we try to produce output that's sufficiently well sorted for the
  // DISTINCT.  Otherwise, if there is an ORDER BY clause, we want to sort
  // by the ORDER BY clause.  Otherwise, if we're a subquery being planned
  // for a set operation which can benefit from presorted results and have a
  // sortable targetlist, we want to sort by the target list.
  //
  // Note: if we have both ORDER BY and GROUP BY, and ORDER BY is a superset
  // of GROUP BY, it would be tempting to request sort by ORDER BY --- but
  // that might just leave us failing to exploit an available sort order at
  // all.  Needs more thought.  The choice for DISTINCT versus ORDER BY is
  // much easier, since we know that the parser ensured that one is a
  // superset of the other.
  if (root.group_pathkeys) {
    root.query_pathkeys = root.group_pathkeys;
  } else if (root.window_pathkeys) {
    root.query_pathkeys = root.window_pathkeys;
  } else if (list_length(root.distinct_pathkeys) > list_length(root.sort_pathkeys)) {
    root.query_pathkeys = root.distinct_pathkeys;
  } else if (root.sort_pathkeys) {
    root.query_pathkeys = root.sort_pathkeys;
  } else if (root.setop_pathkeys !== null) {
    root.query_pathkeys = root.setop_pathkeys;
  } else {
    root.query_pathkeys = null;
  }
}

/**
 * Estimate number of groups produced by grouping clauses (1 if not grouping)
 *
 * path_rows: number of output rows from scan/join step
 * gd: grouping sets data including list of grouping sets and their clauses
 * target_list: target list containing group clause references
 *
 * If doing grouping sets, we also annotate the gsets data with the estimates
 * for each set and each individual rollup list, with a view to later
 * determining whether some combination of them could be hashed instead.
 */
export function get_number_of_groups(root: PlannerInfo, path_rows: number, gd: grouping_sets_data, target_list: List): number {
  const parse: Query = root.parse;
  let dNumGroups: number = 0;
  if (parse.groupClause) {
    let groupExprs: List = null;
    if (parse.groupingSets) {
      // Add up the estimates for each grouping set
      let lc: ListCell = null; // keep Coverity happy
      dNumGroups = 0;
      for (let lc__state = { l: gd.rollups, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const rollup: RollupData = lc.ptr_value;
        let lc2: ListCell = null;
        let lc3: ListCell = null;
        groupExprs = get_sortgrouplist_exprs(rollup.groupClause, target_list);
        rollup.numGroups = 0;
        for (let lc2__state = { l1: rollup.gsets, l2: rollup.gsets_data, i: 0 } as ForBothState; (lc2 = lc2__state.l1 !== null && lc2__state.i < lc2__state.l1.length ? ListCell.at(lc2__state.l1.elements, lc2__state.i) : null, lc3 = lc2__state.l2 !== null && lc2__state.i < lc2__state.l2.length ? ListCell.at(lc2__state.l2.elements, lc2__state.i) : null, lc2 !== null && lc3 !== null); lc2__state.i++) {
          const gset = [lc2.ptr_value];
          const gs: GroupingSetData = lc3.ptr_value;
          const numGroups: number = estimate_num_groups(root, groupExprs, path_rows, gset, null);
          gs.numGroups = numGroups;
          rollup.numGroups += numGroups;
        }
        dNumGroups += rollup.numGroups;
      }
      if (gd.hash_sets_idx) {
        let lc2: ListCell = null;
        gd.dNumHashGroups = 0;
        groupExprs = get_sortgrouplist_exprs(parse.groupClause, target_list);
        for (let lc__state = { l1: gd.hash_sets_idx, l2: gd.unsortable_sets, i: 0 } as ForBothState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, lc2 = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, lc !== null && lc2 !== null); lc__state.i++) {
          const gset = [lc.ptr_value];
          const gs: GroupingSetData = lc2.ptr_value;
          const numGroups: number = estimate_num_groups(root, groupExprs, path_rows, gset, null);
          gs.numGroups = numGroups;
          gd.dNumHashGroups += numGroups;
        }
        dNumGroups += gd.dNumHashGroups;
      }
    } else {
      // Plain GROUP BY -- estimate based on optimized groupClause
      groupExprs = get_sortgrouplist_exprs(root.processed_groupClause, target_list);
      dNumGroups = estimate_num_groups(root, groupExprs, path_rows, null, null);
    }
  } else if (parse.groupingSets) {
    // Empty grouping sets ... one result row for each one
    dNumGroups = list_length(parse.groupingSets);
  } else if (parse.hasAggs || root.hasHavingQual) {
    // Plain aggregation, one result row
    dNumGroups = 1;
  } else {
    // Not grouping
    dNumGroups = 1;
  }
  return dNumGroups;
}

/**
 * create_grouping_paths
 *
 * Build a new upperrel containing Paths for grouping and/or aggregation.
 * Along the way, we also build an upperrel for Paths which are partially
 * grouped and/or aggregated.  A partially grouped and/or aggregated path
 * needs a FinalizeAggregate node to complete the aggregation.  Currently,
 * the only partially grouped paths we build are also partial paths; that
 * is, they need a Gather and then a FinalizeAggregate.
 *
 * input_rel: contains the source-data Paths
 * target: the pathtarget for the result Paths to compute
 * gd: grouping sets data including list of grouping sets and their clauses
 *
 * Note: all Paths in input_rel are expected to return the target computed
 * by make_group_input_target.
 */
export function create_grouping_paths(root: PlannerInfo, input_rel: RelOptInfo, target: PathTarget, target_parallel_safe: boolean, gd: grouping_sets_data): RelOptInfo {
  const parse: Query = root.parse;
  let grouped_rel: RelOptInfo = null;
  const partially_grouped_rel = [null] as Arr<RelOptInfo>;
  const agg_costs = new AggClauseCosts();
  get_agg_clause_costs(root, AGGSPLIT_SIMPLE, agg_costs);
  // Create grouping relation to hold fully aggregated grouping and/or
  // aggregation paths.
  grouped_rel = make_grouping_rel(root, input_rel, target, target_parallel_safe, parse.havingQual);
  // Create either paths for a degenerate grouping or paths for ordinary
  // grouping, as appropriate.
  if (is_degenerate_grouping(root)) {
    create_degenerate_grouping_paths(root, input_rel, grouped_rel);
  } else {
    let flags: number = 0;
    // Determine whether it's possible to perform sort-based
    // implementations of grouping.  (Note that if processed_groupClause
    // is empty, grouping_is_sortable() is trivially true, and all the
    // pathkeys_contained_in() tests will succeed too, so that we'll
    // consider every surviving input path.)
    //
    // If we have grouping sets, we might be able to sort some but not all
    // of them; in this case, we need can_sort to be true as long as we
    // must consider any sorted-input plan.
    if (gd !== null && gd.rollups !== null || grouping_is_sortable(root.processed_groupClause)) {
      flags |= GROUPING_CAN_USE_SORT;
    }
    // Determine whether we should consider hash-based implementations of
    // grouping.
    //
    // Hashed aggregation only applies if we're grouping. If we have
    // grouping sets, some groups might be hashable but others not; in
    // this case we set can_hash true as long as there is nothing globally
    // preventing us from hashing (and we should therefore consider plans
    // with hashes).
    //
    // Executor doesn't support hashed aggregation with DISTINCT or ORDER
    // BY aggregates.  (Doing so would imply storing *all* the input
    // values in the hash table, and/or running many sorts in parallel,
    // either of which seems like a certain loser.)  We similarly don't
    // support ordered-set aggregates in hashed aggregation, but that case
    // is also included in the numOrderedAggs count.
    //
    // Note: grouping_is_hashable() is much more expensive to check than
    // the other gating conditions, so we want to do it last.
    if (parse.groupClause !== null && root.numOrderedAggs === 0 && (gd ? gd.any_hashable : grouping_is_hashable(root.processed_groupClause))) {
      flags |= GROUPING_CAN_USE_HASH;
    }
    // Determine whether partial aggregation is possible.
    if (can_partial_agg(root)) {
      flags |= GROUPING_CAN_PARTIAL_AGG;
    }
    const extra = new GroupPathExtraData();
    extra.flags = flags;
    extra.target_parallel_safe = target_parallel_safe;
    extra.havingQual = parse.havingQual;
    extra.targetList = parse.targetList;
    extra.partial_costs_set = false;
    // Determine whether partitionwise aggregation is in theory possible.
    // It can be disabled by the user, and for now, we don't try to
    // support grouping sets.  create_ordinary_grouping_paths() will check
    // additional conditions, such as whether input_rel is partitioned.
    if (enable_partitionwise_aggregate && parse.groupingSets === null) {
      extra.patype = PARTITIONWISE_AGGREGATE_FULL;
    } else {
      extra.patype = PARTITIONWISE_AGGREGATE_NONE;
    }
    create_ordinary_grouping_paths(root, input_rel, grouped_rel, agg_costs, gd, extra, partially_grouped_rel);
  }
  set_cheapest(grouped_rel);
  return grouped_rel;
}

/**
 * make_grouping_rel
 *
 * Create a new grouping rel and set basic properties.
 *
 * input_rel represents the underlying scan/join relation.
 * target is the output expected from the grouping relation.
 */
export function make_grouping_rel(root: PlannerInfo, input_rel: RelOptInfo, target: PathTarget, target_parallel_safe: boolean, havingQual: Node): RelOptInfo {
  let grouped_rel: RelOptInfo = null;
  if (input_rel.reloptkind === RELOPT_OTHER_MEMBER_REL || input_rel.reloptkind === RELOPT_OTHER_JOINREL || input_rel.reloptkind === RELOPT_OTHER_UPPER_REL) {
    grouped_rel = fetch_upper_rel(root, UPPERREL_GROUP_AGG, input_rel.relids);
    grouped_rel.reloptkind = RELOPT_OTHER_UPPER_REL;
  } else {
    // By tradition, the relids set for the main grouping relation is
    // NULL.  (This could be changed, but might require adjustments
    // elsewhere.)
    grouped_rel = fetch_upper_rel(root, UPPERREL_GROUP_AGG, null);
  }
  // Set target.
  grouped_rel.reltarget = target;
  // If the input relation is not parallel-safe, then the grouped relation
  // can't be parallel-safe, either.  Otherwise, it's parallel-safe if the
  // target list and HAVING quals are parallel-safe.
  if (input_rel.consider_parallel && target_parallel_safe && is_parallel_safe(root, havingQual)) {
    grouped_rel.consider_parallel = true;
  }
  // Assume that the same path generation strategies are allowed
  grouped_rel.pgs_mask = input_rel.pgs_mask;
  // If the input rel belongs to a single FDW, so does the grouped rel.
  grouped_rel.serverid = input_rel.serverid;
  grouped_rel.userid = input_rel.userid;
  grouped_rel.useridiscurrent = input_rel.useridiscurrent;
  grouped_rel.fdwroutine = input_rel.fdwroutine;
  return grouped_rel;
}

/**
 * is_degenerate_grouping
 *
 * A degenerate grouping is one in which the query has a HAVING qual and/or
 * grouping sets, but no aggregates and no GROUP BY (which implies that the
 * grouping sets are all empty).
 */
export function is_degenerate_grouping(root: PlannerInfo): boolean {
  const parse: Query = root.parse;
  return (root.hasHavingQual || parse.groupingSets !== null) && !parse.hasAggs && parse.groupClause === null;
}

/**
 * create_degenerate_grouping_paths
 *
 * When the grouping is degenerate (see is_degenerate_grouping), we are
 * supposed to emit either zero or one row for each grouping set depending on
 * whether HAVING succeeds.  Furthermore, there cannot be any variables in
 * either HAVING or the targetlist, so we actually do not need the FROM table
 * at all! We can just throw away the plan-so-far and generate a Result node.
 * This is a sufficiently unusual corner case that it's not worth contorting
 * the structure of this module to avoid having to generate the earlier paths
 * in the first place.
 */
export function create_degenerate_grouping_paths(root: PlannerInfo, input_rel: RelOptInfo, grouped_rel: RelOptInfo): void {
  const parse: Query = root.parse;
  let nrows: number = 0;
  let path: Path = null;
  nrows = list_length(parse.groupingSets);
  if (nrows > 1) {
    // Doesn't seem worthwhile writing code to cons up a generate_series
    // or a values scan to emit multiple rows. Instead just make N clones
    // and append them.  (With a volatile HAVING clause, this means you
    // might get between 0 and N output rows. Offhand I think that's
    // desired.)
    const append = new AppendPathInput();
    while (--nrows >= 0) {
      path = create_group_result_path(root, grouped_rel, grouped_rel.reltarget, parse.havingQual as any as List);
      append.subpaths = lappend(append.subpaths, path);
    }
    path = create_append_path(root, grouped_rel, append.$clone(), null, null, 0, false, -1);
  } else {
    // No grouping sets, or just one, so one output row
    path = create_group_result_path(root, grouped_rel, grouped_rel.reltarget, parse.havingQual as any as List);
  }
  add_path(grouped_rel, path);
}

/**
 * create_ordinary_grouping_paths
 *
 * Create grouping paths for the ordinary (that is, non-degenerate) case.
 *
 * We need to consider sorted and hashed aggregation in the same function,
 * because otherwise (1) it would be harder to throw an appropriate error
 * message if neither way works, and (2) we should not allow hashtable size
 * considerations to dissuade us from using hashing if sorting is not possible.
 *
 * *partially_grouped_rel_p will be set to the partially grouped rel which this
 * function creates, or to NULL if it doesn't create one.
 */
export function create_ordinary_grouping_paths(root: PlannerInfo, input_rel: RelOptInfo, grouped_rel: RelOptInfo, agg_costs: AggClauseCosts, gd: grouping_sets_data, extra: GroupPathExtraData, partially_grouped_rel_p: Arr<RelOptInfo>): void {
  let partially_grouped_rel: RelOptInfo = null;
  let patype: PartitionwiseAggregateType = PARTITIONWISE_AGGREGATE_NONE;
  // If this is the topmost grouping relation or if the parent relation is
  // doing some form of partitionwise aggregation, then we may be able to do
  // it at this level also.  However, if the input relation is not
  // partitioned, partitionwise aggregate is impossible.
  if (extra.patype !== PARTITIONWISE_AGGREGATE_NONE && (input_rel.part_scheme !== null && input_rel.boundinfo !== null && input_rel.nparts > 0 && input_rel.part_rels !== null && !is_dummy_rel(input_rel))) {
    // If this is the topmost relation or if the parent relation is doing
    // full partitionwise aggregation, then we can do full partitionwise
    // aggregation provided that the GROUP BY clause contains all of the
    // partitioning columns at this level and the collation used by GROUP
    // BY matches the partitioning collation.  Otherwise, we can do at
    // most partial partitionwise aggregation.  But if partial aggregation
    // is not supported in general then we can't use it for partitionwise
    // aggregation either.
    //
    // Check parse->groupClause not processed_groupClause, because it's
    // okay if some of the partitioning columns were proved redundant.
    if (extra.patype === PARTITIONWISE_AGGREGATE_FULL && group_by_has_partkey(input_rel, extra.targetList, root.parse.groupClause)) {
      patype = PARTITIONWISE_AGGREGATE_FULL;
    } else if ((extra.flags & GROUPING_CAN_PARTIAL_AGG) !== 0) {
      patype = PARTITIONWISE_AGGREGATE_PARTIAL;
    } else {
      patype = PARTITIONWISE_AGGREGATE_NONE;
    }
  }
  // Before generating paths for grouped_rel, we first generate any possible
  // partially grouped paths; that way, later code can easily consider both
  // parallel and non-parallel approaches to grouping.
  if ((extra.flags & GROUPING_CAN_PARTIAL_AGG) !== 0) {
    let force_rel_creation: boolean = false;
    // If we're doing partitionwise aggregation at this level, force
    // creation of a partially_grouped_rel so we can add partitionwise
    // paths to it.
    force_rel_creation = patype === PARTITIONWISE_AGGREGATE_PARTIAL;
    partially_grouped_rel = create_partial_grouping_paths(root, grouped_rel, input_rel, gd, extra, force_rel_creation);
  }
  // Set out parameter.
  partially_grouped_rel_p[0] = partially_grouped_rel;
  // Apply partitionwise aggregation technique, if possible.
  if (patype !== PARTITIONWISE_AGGREGATE_NONE) {
    create_partitionwise_grouping_paths(root, input_rel, grouped_rel, partially_grouped_rel, agg_costs, gd, patype, extra);
  }
  // If we are doing partial aggregation only, return.
  if (extra.patype === PARTITIONWISE_AGGREGATE_PARTIAL) {
    if (partially_grouped_rel.pathlist) {
      set_cheapest(partially_grouped_rel);
    }
    return;
  }
  // Gather any partially grouped partial paths.
  if (partially_grouped_rel !== null && partially_grouped_rel.partial_pathlist !== null) {
    gather_grouping_paths(root, partially_grouped_rel);
  }
  // Now choose the best path(s) for partially_grouped_rel.
  if (partially_grouped_rel !== null && partially_grouped_rel.pathlist !== null) {
    set_cheapest(partially_grouped_rel);
  }
  // Build final grouping paths
  add_paths_to_grouping_rel(root, input_rel, grouped_rel, partially_grouped_rel, agg_costs, gd, extra);
  // Give a helpful error if we failed to find any implementation
  if (grouped_rel.pathlist === null) {
    throw ereport(21, $c, 4443, 'create_ordinary_grouping_paths')(errcode(1088), errmsg("could not implement GROUP BY"), errdetail("Some of the datatypes only support hashing, while others only support sorting."));
  }
  // If there is an FDW that's responsible for all baserels of the query,
  // let it consider adding ForeignPaths.
  if (grouped_rel.fdwroutine !== null && grouped_rel.fdwroutine.GetForeignUpperPaths !== null) {
    grouped_rel.fdwroutine.GetForeignUpperPaths(root, UPPERREL_GROUP_AGG, input_rel, grouped_rel, extra);
  }
  // Let extensions possibly add some more paths
  if (create_upper_paths_hook) {
    create_upper_paths_hook(root, UPPERREL_GROUP_AGG, input_rel, grouped_rel, extra);
  }
}

/**
 * For a given input path, consider the possible ways of doing grouping sets on
 * it, by combinations of hashing and sorting.  This can be called multiple
 * times, so it's important that it not scribble on input.  No result is
 * returned, but any generated paths are added to grouped_rel.
 */
export function consider_groupingsets_paths(root: PlannerInfo, grouped_rel: RelOptInfo, path: Path, is_sorted: boolean, can_hash: boolean, gd: grouping_sets_data, agg_costs: AggClauseCosts, dNumGroups: number): void {
  const parse: Query = root.parse;
  const hash_mem_limit: number = get_hash_memory_limit();
  // If we're not being offered sorted input, then only consider plans that
  // can be done entirely by hashing.
  //
  // We can hash everything if it looks like it'll fit in hash_mem. But if
  // the input is actually sorted despite not being advertised as such, we
  // prefer to make use of that in order to use less memory.
  //
  // If none of the grouping sets are sortable, then ignore the hash_mem
  // limit and generate a path anyway, since otherwise we'll just fail.
  if (!is_sorted) {
    let new_rollups: List = null;
    let unhashed_rollup: RollupData = null;
    let sets_data: List = null;
    let empty_sets_data: List = null;
    let empty_sets: List = null;
    let lc: ListCell = null;
    let l_start: ListCell = list_head(gd.rollups);
    let strat: AggStrategy = AGG_HASHED;
    let hashsize: number = 0;
    let exclude_groups: number = 0;
    // If the input is coincidentally sorted usefully (which can happen
    // even if is_sorted is false, since that only means that our caller
    // has set up the sorting for us), then save some hashtable space by
    // making use of that. But we need to watch out for degenerate cases:
    //
    // 1) If there are any empty grouping sets, then group_pathkeys might
    // be NIL if all non-empty grouping sets are unsortable. In this case,
    // there will be a rollup containing only empty groups, and the
    // pathkeys_contained_in test is vacuously true; this is ok.
    //
    // XXX: the above relies on the fact that group_pathkeys is generated
    // from the first rollup. If we add the ability to consider multiple
    // sort orders for grouping input, this assumption might fail.
    //
    // 2) If there are no empty sets and only unsortable sets, then the
    // rollups list will be empty (and thus l_start == NULL), and
    // group_pathkeys will be NIL; we must ensure that the vacuously-true
    // pathkeys_contained_in test doesn't cause us to crash.
    if (l_start !== null && pathkeys_contained_in(root.group_pathkeys, path.pathkeys)) {
      unhashed_rollup = l_start.ptr_value;
      exclude_groups = unhashed_rollup.numGroups;
      l_start = lnext(gd.rollups, l_start);
    }
    hashsize = estimate_hashagg_tablesize(root, path, agg_costs, dNumGroups - exclude_groups);
    // gd->rollups is empty if we have only unsortable columns to work
    // with.  Override hash_mem in that case; otherwise, we'll rely on the
    // sorted-input case to generate usable mixed paths.
    if (hashsize > hash_mem_limit && gd.rollups !== null) {
      return; // nope, won't fit
    }
    // We need to burst the existing rollups list into individual grouping
    // sets and recompute a groupClause for each set.
    sets_data = list_copy(gd.unsortable_sets);
    for (let lc__state = for_each_cell_setup(gd.rollups, l_start); lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const rollup: RollupData = lc.ptr_value;
      // If we find an unhashable rollup that's not been skipped by the
      // "actually sorted" check above, we can't cope; we'd need sorted
      // input (with a different sort order) but we can't get that here.
      // So bail out; we'll get a valid path from the is_sorted case
      // instead.
      //
      // The mere presence of empty grouping sets doesn't make a rollup
      // unhashable (see preprocess_grouping_sets), we handle those
      // specially below.
      if (!rollup.hashable) {
        return;
      }
      sets_data = list_concat(sets_data, rollup.gsets_data);
    }
    for (let lc__state = { l: sets_data, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const gs: GroupingSetData = lc.ptr_value;
      const gset: List = gs.set;
      let rollup: RollupData = null;
      if (gset === null) {
        // Empty grouping sets can't be hashed.
        empty_sets_data = lappend(empty_sets_data, gs);
        empty_sets = lappend(empty_sets, null);
      } else {
        rollup = makeNode(RollupData, T_RollupData);
        rollup.groupClause = preprocess_groupclause(root, gset);
        rollup.gsets_data = list_make1_impl(T_List, list_make_ptr_cell(gs));
        rollup.gsets = remap_to_groupclause_idx(rollup.groupClause, rollup.gsets_data, gd.tleref_to_colnum_map);
        rollup.numGroups = gs.numGroups;
        rollup.hashable = true;
        rollup.is_hashed = true;
        new_rollups = lappend(new_rollups, rollup);
      }
    }
    // If we didn't find anything nonempty to hash, then bail.  We'll
    // generate a path from the is_sorted case.
    if (new_rollups === null) {
      return;
    }
    // If there were empty grouping sets they should have been in the
    // first rollup.
    if (unhashed_rollup) {
      new_rollups = lappend(new_rollups, unhashed_rollup);
      strat = AGG_MIXED;
    } else if (empty_sets) {
      const rollup: RollupData = makeNode(RollupData, T_RollupData);
      rollup.groupClause = null;
      rollup.gsets_data = empty_sets_data;
      rollup.gsets = empty_sets;
      rollup.numGroups = list_length(empty_sets);
      rollup.hashable = false;
      rollup.is_hashed = false;
      new_rollups = lappend(new_rollups, rollup);
      strat = AGG_MIXED;
    }
    add_path(grouped_rel, create_groupingsets_path(root, grouped_rel, path, parse.havingQual as any as List, strat, new_rollups, agg_costs));
    return;
  }
  // If we have sorted input but nothing we can do with it, bail.
  if (gd.rollups === null) {
    return;
  }
  // Given sorted input, we try and make two paths: one sorted and one mixed
  // sort/hash. (We need to try both because hashagg might be disabled, or
  // some columns might not be sortable.)
  //
  // can_hash is passed in as false if some obstacle elsewhere (such as
  // ordered aggs) means that we shouldn't consider hashing at all.
  if (can_hash && gd.any_hashable) {
    let rollups: List = null;
    let hash_sets: List = list_copy(gd.unsortable_sets);
    let availspace: number = hash_mem_limit;
    let lc: ListCell = null;
    // Account first for space needed for groups we can't sort at all.
    availspace -= estimate_hashagg_tablesize(root, path, agg_costs, gd.dNumHashGroups);
    if (availspace > 0 && list_length(gd.rollups) > 1) {
      let scale: number = 0;
      const num_rollups: number = list_length(gd.rollups);
      let k_capacity: number = 0;
      const k_weights: Arr<number> = numbers(Int32Array, num_rollups);
      let hash_items: Bitmapset = null;
      let i: number = 0;
      // We treat this as a knapsack problem: the knapsack capacity
      // represents hash_mem, the item weights are the estimated memory
      // usage of the hashtables needed to implement a single rollup,
      // and we really ought to use the cost saving as the item value;
      // however, currently the costs assigned to sort nodes don't
      // reflect the comparison costs well, and so we treat all items as
      // of equal value (each rollup we hash instead saves us one sort).
      //
      // To use the discrete knapsack, we need to scale the values to a
      // reasonably small bounded range.  We choose to allow a 5% error
      // margin; we have no more than 4096 rollups in the worst possible
      // case, which with a 5% error margin will require a bit over 42MB
      // of workspace. (Anyone wanting to plan queries that complex had
      // better have the memory for it.  In more reasonable cases, with
      // no more than a couple of dozen rollups, the memory usage will
      // be negligible.)
      //
      // k_capacity is naturally bounded, but we clamp the values for
      // scale and weight (below) to avoid overflows or underflows (or
      // uselessly trying to use a scale factor less than 1 byte).
      scale = availspace / (20 * num_rollups) > 1 ? availspace / (20 * num_rollups) : 1;
      k_capacity = Math.trunc(floor(availspace / scale));
      // We leave the first rollup out of consideration since it's the
      // one that matches the input sort order.  We assign indexes "i"
      // to only those entries considered for hashing; the second loop,
      // below, must use the same condition.
      i = 0;
      for (let lc__state = for_each_from_setup(gd.rollups, 1); lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const rollup: RollupData = lc.ptr_value;
        if (rollup.hashable) {
          const sz: number = estimate_hashagg_tablesize(root, path, agg_costs, rollup.numGroups);
          // If sz is enormous, but hash_mem (and hence scale) is
          // small, avoid integer overflow here.
          k_weights[i] = Math.trunc(floor(sz / scale) < k_capacity + 1 ? floor(sz / scale) : k_capacity + 1);
          ++i;
        }
      }
      // Apply knapsack algorithm; compute the set of items which
      // maximizes the value stored (in this case the number of sorts
      // saved) while keeping the total size (approximately) within
      // capacity.
      if (i > 0) {
        hash_items = DiscreteKnapsack(k_capacity, i, k_weights, null);
      }
      if (hash_items !== null) {
        rollups = list_make1_impl(T_List, list_make_ptr_cell(list_nth_cell(gd.rollups, 0).ptr_value));
        i = 0;
        for (let lc__state = for_each_from_setup(gd.rollups, 1); lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const rollup: RollupData = lc.ptr_value;
          if (rollup.hashable) {
            if (bms_is_member(i, hash_items)) {
              hash_sets = list_concat(hash_sets, rollup.gsets_data);
            } else {
              rollups = lappend(rollups, rollup);
            }
            ++i;
          } else {
            rollups = lappend(rollups, rollup);
          }
        }
      }
    }
    if (rollups === null && hash_sets !== null) {
      rollups = list_copy(gd.rollups);
    }
    for (let lc__state = { l: hash_sets, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const gs: GroupingSetData = lc.ptr_value;
      const rollup: RollupData = makeNode(RollupData, T_RollupData);
      rollup.groupClause = preprocess_groupclause(root, gs.set);
      rollup.gsets_data = list_make1_impl(T_List, list_make_ptr_cell(gs));
      rollup.gsets = remap_to_groupclause_idx(rollup.groupClause, rollup.gsets_data, gd.tleref_to_colnum_map);
      rollup.numGroups = gs.numGroups;
      rollup.hashable = true;
      rollup.is_hashed = true;
      rollups = lcons(rollup, rollups);
    }
    if (rollups) {
      add_path(grouped_rel, create_groupingsets_path(root, grouped_rel, path, parse.havingQual as any as List, AGG_MIXED, rollups, agg_costs));
    }
  }
  // Now try the simple sorted case.
  if (gd.unsortable_sets === null) {
    add_path(grouped_rel, create_groupingsets_path(root, grouped_rel, path, parse.havingQual as any as List, AGG_SORTED, gd.rollups, agg_costs));
  }
}

/**
 * create_window_paths
 *
 * Build a new upperrel containing Paths for window-function evaluation.
 *
 * input_rel: contains the source-data Paths
 * input_target: result of make_window_input_target
 * output_target: what the topmost WindowAggPath should return
 * wflists: result of find_window_functions
 * activeWindows: result of select_active_windows
 *
 * Note: all Paths in input_rel are expected to return input_target.
 */
export function create_window_paths(root: PlannerInfo, input_rel: RelOptInfo, input_target: PathTarget, output_target: PathTarget, output_target_parallel_safe: boolean, wflists: WindowFuncLists, activeWindows: List): RelOptInfo {
  let window_rel: RelOptInfo = null;
  let lc: ListCell = null;
  // For now, do all work in the (WINDOW, NULL) upperrel
  window_rel = fetch_upper_rel(root, UPPERREL_WINDOW, null);
  // If the input relation is not parallel-safe, then the window relation
  // can't be parallel-safe, either.  Otherwise, we need to examine the
  // target list and active windows for non-parallel-safe constructs.
  if (input_rel.consider_parallel && output_target_parallel_safe && is_parallel_safe(root, activeWindows as any as Node)) {
    window_rel.consider_parallel = true;
  }
  // If the input rel belongs to a single FDW, so does the window rel.
  window_rel.serverid = input_rel.serverid;
  window_rel.userid = input_rel.userid;
  window_rel.useridiscurrent = input_rel.useridiscurrent;
  window_rel.fdwroutine = input_rel.fdwroutine;
  // Consider computing window functions starting from the existing
  // cheapest-total path (which will likely require a sort) as well as any
  // existing paths that satisfy or partially satisfy root->window_pathkeys.
  for (let lc__state = { l: input_rel.pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const path: Path = lc.ptr_value;
    const presorted_keys = [0];
    if (path === input_rel.cheapest_total_path || pathkeys_count_contained_in(root.window_pathkeys, path.pathkeys, presorted_keys) || presorted_keys[0] > 0) {
      create_one_window_path(root, window_rel, path, input_target, output_target, wflists, activeWindows);
    }
  }
  // If there is an FDW that's responsible for all baserels of the query,
  // let it consider adding ForeignPaths.
  if (window_rel.fdwroutine !== null && window_rel.fdwroutine.GetForeignUpperPaths !== null) {
    window_rel.fdwroutine.GetForeignUpperPaths(root, UPPERREL_WINDOW, input_rel, window_rel, null);
  }
  // Let extensions possibly add some more paths
  if (create_upper_paths_hook) {
    create_upper_paths_hook(root, UPPERREL_WINDOW, input_rel, window_rel, null);
  }
  // Now choose the best path(s)
  set_cheapest(window_rel);
  return window_rel;
}

/**
 * Stack window-function implementation steps atop the given Path, and
 * add the result to window_rel.
 *
 * window_rel: upperrel to contain result
 * path: input Path to use (must return input_target)
 * input_target: result of make_window_input_target
 * output_target: what the topmost WindowAggPath should return
 * wflists: result of find_window_functions
 * activeWindows: result of select_active_windows
 */
export function create_one_window_path(root: PlannerInfo, window_rel: RelOptInfo, path: Path, input_target: PathTarget, output_target: PathTarget, wflists: WindowFuncLists, activeWindows: List): void {
  let window_target: PathTarget = null;
  let l: ListCell = null;
  let topqual: List = null;
  // Since each window clause could require a different sort order, we stack
  // up a WindowAgg node for each clause, with sort steps between them as
  // needed.  (We assume that select_active_windows chose a good order for
  // executing the clauses in.)
  //
  // input_target should contain all Vars and Aggs needed for the result.
  // (In some cases we wouldn't need to propagate all of these all the way
  // to the top, since they might only be needed as inputs to WindowFuncs.
  // It's probably not worth trying to optimize that though.)  It must also
  // contain all window partitioning and sorting expressions, to ensure
  // they're computed only once at the bottom of the stack (that's critical
  // for volatile functions).  As we climb up the stack, we'll add outputs
  // for the WindowFuncs computed at each level.
  window_target = input_target;
  for (let l__state = { l: activeWindows, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const wc: WindowClause = l.ptr_value;
    let window_pathkeys: List = null;
    let runcondition: List = null;
    const presorted_keys = [0];
    let is_sorted: boolean = false;
    let topwindow: boolean = false;
    let lc2: ListCell = null;
    window_pathkeys = make_pathkeys_for_window(root, wc, root.processed_tlist);
    is_sorted = pathkeys_count_contained_in(window_pathkeys, path.pathkeys, presorted_keys);
    // Sort if necessary
    if (!is_sorted) {
      // No presorted keys or incremental sort disabled, just perform a
      // complete sort.
      if (presorted_keys[0] === 0 || !enable_incremental_sort) {
        path = create_sort_path(root, window_rel, path, window_pathkeys, -1);
      } else {
        // Since we have presorted keys and incremental sort is
        // enabled, just use incremental sort.
        path = create_incremental_sort_path(root, window_rel, path, window_pathkeys, presorted_keys[0], -1);
      }
    }
    if (lnext(activeWindows, l)) {
      // Add the current WindowFuncs to the output target for this
      // intermediate WindowAggPath.  We must copy window_target to
      // avoid changing the previous path's target.
      //
      // Note: a WindowFunc adds nothing to the target's eval costs; but
      // we do need to account for the increase in tlist width.
      let tuple_width: bigint = BigInt(window_target.width);
      window_target = copy_pathtarget(window_target);
      for (let lc2__state = { l: wflists.windowFuncs[wc.winref], i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        const wfunc: WindowFunc = lc2.ptr_value;
        add_column_to_pathtarget(window_target, wfunc, 0);
        tuple_width = BigInt.asIntN(64, tuple_width + BigInt(get_typavgwidth(wfunc.wintype, -1)));
      }
      window_target.width = clamp_width_est(tuple_width);
    } else {
      // Install the goal target in the topmost WindowAgg
      window_target = output_target;
    }
    // mark the final item in the list as the top-level window
    topwindow = l__state.i === list_length(activeWindows) - 1;
    // Collect the WindowFuncRunConditions from each WindowFunc and
    // convert them into OpExprs
    for (let lc2__state = { l: wflists.windowFuncs[wc.winref], i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      let lc3: ListCell = null;
      const wfunc: WindowFunc = lc2.ptr_value;
      for (let lc3__state = { l: wfunc.runCondition, i: 0 } as ForEachState; lc3__state.l !== null && lc3__state.i < lc3__state.l.length ? (lc3 = ListCell.at(lc3__state.l.elements, lc3__state.i), 1) : (lc3 = null, 0); lc3__state.i++) {
        const wfuncrc: WindowFuncRunCondition = lc3.ptr_value;
        let opexpr: Expr = null;
        let leftop: Expr = null;
        let rightop: Expr = null;
        if (wfuncrc.wfunc_left) {
          leftop = copyObjectImpl(wfunc);
          rightop = copyObjectImpl(wfuncrc.arg);
        } else {
          leftop = copyObjectImpl(wfuncrc.arg);
          rightop = copyObjectImpl(wfunc);
        }
        opexpr = make_opclause(wfuncrc.opno, BOOLOID, false, leftop, rightop, InvalidOid, wfuncrc.inputcollid);
        runcondition = lappend(runcondition, opexpr);
        if (!topwindow) {
          topqual = lappend(topqual, opexpr);
        }
      }
    }
    path = create_windowagg_path(root, window_rel, path, window_target, wflists.windowFuncs[wc.winref], runcondition, wc, topwindow ? topqual : null, topwindow);
  }
  add_path(window_rel, path);
}

/**
 * create_distinct_paths
 *
 * Build a new upperrel containing Paths for SELECT DISTINCT evaluation.
 *
 * input_rel: contains the source-data Paths
 * target: the pathtarget for the result Paths to compute
 *
 * Note: input paths should already compute the desired pathtarget, since
 * Sort/Unique won't project anything.
 */
export function create_distinct_paths(root: PlannerInfo, input_rel: RelOptInfo, target: PathTarget): RelOptInfo {
  let distinct_rel: RelOptInfo = null;
  // For now, do all work in the (DISTINCT, NULL) upperrel
  distinct_rel = fetch_upper_rel(root, UPPERREL_DISTINCT, null);
  // We don't compute anything at this level, so distinct_rel will be
  // parallel-safe if the input rel is parallel-safe.  In particular, if
  // there is a DISTINCT ON (...) clause, any path for the input_rel will
  // output those expressions, and will not be parallel-safe unless those
  // expressions are parallel-safe.
  distinct_rel.consider_parallel = input_rel.consider_parallel;
  // If the input rel belongs to a single FDW, so does the distinct_rel.
  distinct_rel.serverid = input_rel.serverid;
  distinct_rel.userid = input_rel.userid;
  distinct_rel.useridiscurrent = input_rel.useridiscurrent;
  distinct_rel.fdwroutine = input_rel.fdwroutine;
  // build distinct paths based on input_rel's pathlist
  create_final_distinct_paths(root, input_rel, distinct_rel);
  // now build distinct paths based on input_rel's partial_pathlist
  create_partial_distinct_paths(root, input_rel, distinct_rel, target);
  // Give a helpful error if we failed to create any paths
  if (distinct_rel.pathlist === null) {
    throw ereport(21, $c, 5124, 'create_distinct_paths')(errcode(1088), errmsg("could not implement DISTINCT"), errdetail("Some of the datatypes only support hashing, while others only support sorting."));
  }
  // If there is an FDW that's responsible for all baserels of the query,
  // let it consider adding ForeignPaths.
  if (distinct_rel.fdwroutine !== null && distinct_rel.fdwroutine.GetForeignUpperPaths !== null) {
    distinct_rel.fdwroutine.GetForeignUpperPaths(root, UPPERREL_DISTINCT, input_rel, distinct_rel, null);
  }
  // Let extensions possibly add some more paths
  if (create_upper_paths_hook) {
    create_upper_paths_hook(root, UPPERREL_DISTINCT, input_rel, distinct_rel, null);
  }
  // Now choose the best path(s)
  set_cheapest(distinct_rel);
  return distinct_rel;
}

/**
 * create_partial_distinct_paths
 *
 * Process 'input_rel' partial paths and add unique/aggregate paths to the
 * UPPERREL_PARTIAL_DISTINCT rel.  For paths created, add Gather/GatherMerge
 * paths on top and add a final unique/aggregate path to remove any duplicate
 * produced from combining rows from parallel workers.
 */
export function create_partial_distinct_paths(root: PlannerInfo, input_rel: RelOptInfo, final_distinct_rel: RelOptInfo, target: PathTarget): void {
  let partial_distinct_rel: RelOptInfo = null;
  let parse: Query = null;
  let distinctExprs: List = null;
  let numDistinctRows: number = 0;
  let cheapest_partial_path: Path = null;
  let lc: ListCell = null;
  // nothing to do when there are no partial paths in the input rel
  if (!input_rel.consider_parallel || input_rel.partial_pathlist === null) {
    return;
  }
  parse = root.parse;
  // can't do parallel DISTINCT ON
  if (parse.hasDistinctOn) {
    return;
  }
  partial_distinct_rel = fetch_upper_rel(root, UPPERREL_PARTIAL_DISTINCT, null);
  partial_distinct_rel.reltarget = target;
  partial_distinct_rel.consider_parallel = input_rel.consider_parallel;
  // If input_rel belongs to a single FDW, so does the partial_distinct_rel.
  partial_distinct_rel.serverid = input_rel.serverid;
  partial_distinct_rel.userid = input_rel.userid;
  partial_distinct_rel.useridiscurrent = input_rel.useridiscurrent;
  partial_distinct_rel.fdwroutine = input_rel.fdwroutine;
  cheapest_partial_path = list_nth_cell(input_rel.partial_pathlist, 0).ptr_value;
  distinctExprs = get_sortgrouplist_exprs(root.processed_distinctClause, parse.targetList);
  // estimate how many distinct rows we'll get from each worker
  numDistinctRows = estimate_num_groups(root, distinctExprs, cheapest_partial_path.rows, null, null);
  // Try sorting the cheapest path and incrementally sorting any paths with
  // presorted keys and put a unique paths atop of those.  We'll also
  // attempt to reorder the required pathkeys to match the input path's
  // pathkeys as much as possible, in hopes of avoiding a possible need to
  // re-sort.
  if (grouping_is_sortable(root.processed_distinctClause)) {
    for (let lc__state = { l: input_rel.partial_pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const input_path: Path = lc.ptr_value;
      let sorted_path: Path = null;
      let useful_pathkeys_list: List = null;
      useful_pathkeys_list = get_useful_pathkeys_for_distinct(root, root.distinct_pathkeys, input_path.pathkeys);
      {
        let useful_pathkeys: List = null;
        let useful_pathkeys__outerloop: List = intPtr(1);
        for (; useful_pathkeys__outerloop; useful_pathkeys__outerloop = null) {
          for (let useful_pathkeys__state = { l: useful_pathkeys_list, i: 0 } as ForEachState; useful_pathkeys__state.l !== null && useful_pathkeys__state.i < useful_pathkeys__state.l.length && (useful_pathkeys = ListCell.at(useful_pathkeys__state.l.elements, useful_pathkeys__state.i).ptr_value, true); useful_pathkeys__state.i++) {
            sorted_path = make_ordered_path(root, partial_distinct_rel, input_path, cheapest_partial_path, useful_pathkeys, -1);
            if (sorted_path === null) {
              continue;
            }
            // An empty distinct_pathkeys means all tuples have the same
            // value for the DISTINCT clause.  See
            // create_final_distinct_paths()
            if (root.distinct_pathkeys === null) {
              let limitCount: Node = null;
              limitCount = makeConst(INT8OID, -1, InvalidOid, 8, Int64GetDatum(1n), false, true) as any as Node;
              // Apply a LimitPath onto the partial path to restrict the
              // tuples from each worker to 1.
              // create_final_distinct_paths will need to apply an
              // additional LimitPath to restrict this to a single row
              // after the Gather node.  If the query already has a
              // LIMIT clause, then we could end up with three Limit
              // nodes in the final plan.  Consolidating the top two of
              // these could be done, but does not seem worth troubling
              // over.
              add_partial_path(partial_distinct_rel, create_limit_path(root, partial_distinct_rel, sorted_path, null, limitCount, LIMIT_OPTION_COUNT, 0n, 1n));
            } else {
              add_partial_path(partial_distinct_rel, create_unique_path(root, partial_distinct_rel, sorted_path, list_length(root.distinct_pathkeys), numDistinctRows));
            }
          }
        }
      }
    }
  }
  // Now try hash aggregate paths, if enabled and hashing is possible. Since
  // we're not on the hook to ensure we do our best to create at least one
  // path here, we treat enable_hashagg as a hard off-switch rather than the
  // slightly softer variant in create_final_distinct_paths.
  if (enable_hashagg && grouping_is_hashable(root.processed_distinctClause)) {
    add_partial_path(partial_distinct_rel, create_agg_path(root, partial_distinct_rel, cheapest_partial_path, cheapest_partial_path.pathtarget, AGG_HASHED, AGGSPLIT_SIMPLE, root.processed_distinctClause, null, null, numDistinctRows));
  }
  // If there is an FDW that's responsible for all baserels of the query,
  // let it consider adding ForeignPaths.
  if (partial_distinct_rel.fdwroutine !== null && partial_distinct_rel.fdwroutine.GetForeignUpperPaths !== null) {
    partial_distinct_rel.fdwroutine.GetForeignUpperPaths(root, UPPERREL_PARTIAL_DISTINCT, input_rel, partial_distinct_rel, null);
  }
  // Let extensions possibly add some more partial paths
  if (create_upper_paths_hook) {
    create_upper_paths_hook(root, UPPERREL_PARTIAL_DISTINCT, input_rel, partial_distinct_rel, null);
  }
  if (partial_distinct_rel.partial_pathlist !== null) {
    generate_useful_gather_paths(root, partial_distinct_rel, true);
    set_cheapest(partial_distinct_rel);
    // Finally, create paths to distinctify the final result.  This step
    // is needed to remove any duplicates due to combining rows from
    // parallel workers.
    create_final_distinct_paths(root, partial_distinct_rel, final_distinct_rel);
  }
}

/**
 * create_final_distinct_paths
 *   Create distinct paths in 'distinct_rel' based on 'input_rel' pathlist
 *
 * input_rel: contains the source-data paths
 * distinct_rel: destination relation for storing created paths
 */
export function create_final_distinct_paths(root: PlannerInfo, input_rel: RelOptInfo, distinct_rel: RelOptInfo): RelOptInfo {
  const parse: Query = root.parse;
  const cheapest_input_path: Path = input_rel.cheapest_total_path;
  let numDistinctRows: number = 0;
  let allow_hash: boolean = false;
  // Estimate number of distinct rows there will be
  if (parse.groupClause !== null || parse.groupingSets !== null || parse.hasAggs || root.hasHavingQual) {
    // If there was grouping or aggregation, use the number of input rows
    // as the estimated number of DISTINCT rows (ie, assume the input is
    // already mostly unique).
    numDistinctRows = cheapest_input_path.rows;
  } else {
    // Otherwise, the UNIQUE filter has effects comparable to GROUP BY.
    let distinctExprs: List = null;
    distinctExprs = get_sortgrouplist_exprs(root.processed_distinctClause, parse.targetList);
    numDistinctRows = estimate_num_groups(root, distinctExprs, cheapest_input_path.rows, null, null);
  }
  // Consider sort-based implementations of DISTINCT, if possible.
  if (grouping_is_sortable(root.processed_distinctClause)) {
    // Firstly, if we have any adequately-presorted paths, just stick a
    // Unique node on those.  We also, consider doing an explicit sort of
    // the cheapest input path and Unique'ing that.  If any paths have
    // presorted keys then we'll create an incremental sort atop of those
    // before adding a unique node on the top.  We'll also attempt to
    // reorder the required pathkeys to match the input path's pathkeys as
    // much as possible, in hopes of avoiding a possible need to re-sort.
    //
    // When we have DISTINCT ON, we must sort by the more rigorous of
    // DISTINCT and ORDER BY, else it won't have the desired behavior.
    // Also, if we do have to do an explicit sort, we might as well use
    // the more rigorous ordering to avoid a second sort later.  (Note
    // that the parser will have ensured that one clause is a prefix of
    // the other.)
    let needed_pathkeys: List = null;
    let lc: ListCell = null;
    const limittuples: number = root.distinct_pathkeys === null ? 1 : -1;
    if (parse.hasDistinctOn && list_length(root.distinct_pathkeys) < list_length(root.sort_pathkeys)) {
      needed_pathkeys = root.sort_pathkeys;
    } else {
      needed_pathkeys = root.distinct_pathkeys;
    }
    for (let lc__state = { l: input_rel.pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const input_path: Path = lc.ptr_value;
      let sorted_path: Path = null;
      let useful_pathkeys_list: List = null;
      useful_pathkeys_list = get_useful_pathkeys_for_distinct(root, needed_pathkeys, input_path.pathkeys);
      {
        let useful_pathkeys: List = null;
        let useful_pathkeys__outerloop: List = intPtr(1);
        for (; useful_pathkeys__outerloop; useful_pathkeys__outerloop = null) {
          for (let useful_pathkeys__state = { l: useful_pathkeys_list, i: 0 } as ForEachState; useful_pathkeys__state.l !== null && useful_pathkeys__state.i < useful_pathkeys__state.l.length && (useful_pathkeys = ListCell.at(useful_pathkeys__state.l.elements, useful_pathkeys__state.i).ptr_value, true); useful_pathkeys__state.i++) {
            sorted_path = make_ordered_path(root, distinct_rel, input_path, cheapest_input_path, useful_pathkeys, limittuples);
            if (sorted_path === null) {
              continue;
            }
            // distinct_pathkeys may have become empty if all of the
            // pathkeys were determined to be redundant.  If all of the
            // pathkeys are redundant then each DISTINCT target must only
            // allow a single value, therefore all resulting tuples must
            // be identical (or at least indistinguishable by an equality
            // check).  We can uniquify these tuples simply by just taking
            // the first tuple.  All we do here is add a path to do "LIMIT
            // 1" atop of 'sorted_path'.  When doing a DISTINCT ON we may
            // still have a non-NIL sort_pathkeys list, so we must still
            // only do this with paths which are correctly sorted by
            // sort_pathkeys.
            if (root.distinct_pathkeys === null) {
              let limitCount: Node = null;
              limitCount = makeConst(INT8OID, -1, InvalidOid, 8, Int64GetDatum(1n), false, true) as any as Node;
              // If the query already has a LIMIT clause, then we could
              // end up with a duplicate LimitPath in the final plan.
              // That does not seem worth troubling over too much.
              add_path(distinct_rel, create_limit_path(root, distinct_rel, sorted_path, null, limitCount, LIMIT_OPTION_COUNT, 0n, 1n));
            } else {
              add_path(distinct_rel, create_unique_path(root, distinct_rel, sorted_path, list_length(root.distinct_pathkeys), numDistinctRows));
            }
          }
        }
      }
    }
  }
  // Consider hash-based implementations of DISTINCT, if possible.
  //
  // If we were not able to make any other types of path, we *must* hash or
  // die trying.  If we do have other choices, there are two things that
  // should prevent selection of hashing: if the query uses DISTINCT ON
  // (because it won't really have the expected behavior if we hash), or if
  // enable_hashagg is off.
  //
  // Note: grouping_is_hashable() is much more expensive to check than the
  // other gating conditions, so we want to do it last.
  if (distinct_rel.pathlist === null) {
    allow_hash = true; // we have no alternatives
  } else if (parse.hasDistinctOn || !enable_hashagg) {
    allow_hash = false; // policy-based decision not to hash
  } else {
    allow_hash = true; // default
  }
  if (allow_hash && grouping_is_hashable(root.processed_distinctClause)) {
    // Generate hashed aggregate path --- no sort needed
    add_path(distinct_rel, create_agg_path(root, distinct_rel, cheapest_input_path, cheapest_input_path.pathtarget, AGG_HASHED, AGGSPLIT_SIMPLE, root.processed_distinctClause, null, null, numDistinctRows));
  }
  return distinct_rel;
}

/**
 * get_useful_pathkeys_for_distinct
 *     Get useful orderings of pathkeys for distinctClause by reordering
 *     'needed_pathkeys' to match the given 'path_pathkeys' as much as possible.
 *
 * This returns a list of pathkeys that can be useful for DISTINCT or DISTINCT
 * ON clause.  For convenience, it always includes the given 'needed_pathkeys'.
 */
export function get_useful_pathkeys_for_distinct(root: PlannerInfo, needed_pathkeys: List, path_pathkeys: List): List {
  let useful_pathkeys_list: List = null;
  let useful_pathkeys: List = null;
  // always include the given 'needed_pathkeys'
  useful_pathkeys_list = lappend(useful_pathkeys_list, needed_pathkeys);
  if (!enable_distinct_reordering) {
    return useful_pathkeys_list;
  }
  // Scan the given 'path_pathkeys' and construct a list of PathKey nodes
  // that match 'needed_pathkeys', but only up to the longest matching
  // prefix.
  //
  // When we have DISTINCT ON, we must ensure that the resulting pathkey
  // list matches initial distinctClause pathkeys; otherwise, it won't have
  // the desired behavior.
  {
    let pathkey: PathKey = null;
    let pathkey__outerloop: PathKey = intPtr(1);
    for (; pathkey__outerloop; pathkey__outerloop = null) {
      for (let pathkey__state = { l: path_pathkeys, i: 0 } as ForEachState; pathkey__state.l !== null && pathkey__state.i < pathkey__state.l.length && (pathkey = ListCell.at(pathkey__state.l.elements, pathkey__state.i).ptr_value, true); pathkey__state.i++) {
        // The PathKey nodes are canonical, so they can be checked for
        // equality by simple pointer comparison.
        if (!list_member_ptr(needed_pathkeys, pathkey)) {
          break;
        }
        if (root.parse.hasDistinctOn && !list_member_ptr(root.distinct_pathkeys, pathkey)) {
          break;
        }
        useful_pathkeys = lappend(useful_pathkeys, pathkey);
      }
    }
  }
  // If no match at all, no point in reordering needed_pathkeys
  if (useful_pathkeys === null) {
    return useful_pathkeys_list;
  }
  // If not full match, the resulting pathkey list is not useful without
  // incremental sort.
  if (list_length(useful_pathkeys) < list_length(needed_pathkeys) && !enable_incremental_sort) {
    return useful_pathkeys_list;
  }
  // Append the remaining PathKey nodes in needed_pathkeys
  useful_pathkeys = list_concat_unique_ptr(useful_pathkeys, needed_pathkeys);
  // If the resulting pathkey list is the same as the 'needed_pathkeys',
  // just drop it.
  if (compare_pathkeys(needed_pathkeys, useful_pathkeys) === PATHKEYS_EQUAL) {
    return useful_pathkeys_list;
  }
  useful_pathkeys_list = lappend(useful_pathkeys_list, useful_pathkeys);
  return useful_pathkeys_list;
}

/**
 * create_ordered_paths
 *
 * Build a new upperrel containing Paths for ORDER BY evaluation.
 *
 * All paths in the result must satisfy the ORDER BY ordering.
 * The only new paths we need consider are an explicit full sort
 * and incremental sort on the cheapest-total existing path.
 *
 * input_rel: contains the source-data Paths
 * target: the output tlist the result Paths must emit
 * limit_tuples: estimated bound on the number of output tuples,
 *   or -1 if no LIMIT or couldn't estimate
 *
 * XXX This only looks at sort_pathkeys. I wonder if it needs to look at the
 * other pathkeys (grouping, ...) like generate_useful_gather_paths.
 */
export function create_ordered_paths(root: PlannerInfo, input_rel: RelOptInfo, target: PathTarget, target_parallel_safe: boolean, limit_tuples: number): RelOptInfo {
  const cheapest_input_path: Path = input_rel.cheapest_total_path;
  let ordered_rel: RelOptInfo = null;
  let lc: ListCell = null;
  // For now, do all work in the (ORDERED, NULL) upperrel
  ordered_rel = fetch_upper_rel(root, UPPERREL_ORDERED, null);
  // If the input relation is not parallel-safe, then the ordered relation
  // can't be parallel-safe, either.  Otherwise, it's parallel-safe if the
  // target list is parallel-safe.
  if (input_rel.consider_parallel && target_parallel_safe) {
    ordered_rel.consider_parallel = true;
  }
  // Assume that the same path generation strategies are allowed.
  ordered_rel.pgs_mask = input_rel.pgs_mask;
  // If the input rel belongs to a single FDW, so does the ordered_rel.
  ordered_rel.serverid = input_rel.serverid;
  ordered_rel.userid = input_rel.userid;
  ordered_rel.useridiscurrent = input_rel.useridiscurrent;
  ordered_rel.fdwroutine = input_rel.fdwroutine;
  for (let lc__state = { l: input_rel.pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const input_path: Path = lc.ptr_value;
    let sorted_path: Path = null;
    let is_sorted: boolean = false;
    const presorted_keys = [0];
    is_sorted = pathkeys_count_contained_in(root.sort_pathkeys, input_path.pathkeys, presorted_keys);
    if (is_sorted) {
      sorted_path = input_path;
    } else {
      // Try at least sorting the cheapest path and also try
      // incrementally sorting any path which is partially sorted
      // already (no need to deal with paths which have presorted keys
      // when incremental sort is disabled unless it's the cheapest
      // input path).
      if (input_path !== cheapest_input_path && (presorted_keys[0] === 0 || !enable_incremental_sort)) {
        continue;
      }
      // We've no need to consider both a sort and incremental sort.
      // We'll just do a sort if there are no presorted keys and an
      // incremental sort when there are presorted keys.
      if (presorted_keys[0] === 0 || !enable_incremental_sort) {
        sorted_path = create_sort_path(root, ordered_rel, input_path, root.sort_pathkeys, limit_tuples);
      } else {
        sorted_path = create_incremental_sort_path(root, ordered_rel, input_path, root.sort_pathkeys, presorted_keys[0], limit_tuples);
      }
    }
    // If the pathtarget of the result path has different expressions from
    // the target to be applied, a projection step is needed.
    if (!equal(sorted_path.pathtarget.exprs, target.exprs)) {
      sorted_path = apply_projection_to_path(root, ordered_rel, sorted_path, target);
    }
    add_path(ordered_rel, sorted_path);
  }
  // generate_gather_paths() will have already generated a simple Gather
  // path for the best parallel path, if any, and the loop above will have
  // considered sorting it.  Similarly, generate_gather_paths() will also
  // have generated order-preserving Gather Merge plans which can be used
  // without sorting if they happen to match the sort_pathkeys, and the loop
  // above will have handled those as well.  However, there's one more
  // possibility: it may make sense to sort the cheapest partial path or
  // incrementally sort any partial path that is partially sorted according
  // to the required output order and then use Gather Merge.
  if (ordered_rel.consider_parallel && root.sort_pathkeys !== null && input_rel.partial_pathlist !== null) {
    let cheapest_partial_path: Path = null;
    cheapest_partial_path = list_nth_cell(input_rel.partial_pathlist, 0).ptr_value;
    for (let lc__state = { l: input_rel.partial_pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const input_path: Path = lc.ptr_value;
      let sorted_path: Path = null;
      let is_sorted: boolean = false;
      const presorted_keys = [0];
      const total_groups = [0];
      is_sorted = pathkeys_count_contained_in(root.sort_pathkeys, input_path.pathkeys, presorted_keys);
      if (is_sorted) {
        continue;
      }
      // Try at least sorting the cheapest path and also try
      // incrementally sorting any path which is partially sorted
      // already (no need to deal with paths which have presorted keys
      // when incremental sort is disabled unless it's the cheapest
      // partial path).
      if (input_path !== cheapest_partial_path && (presorted_keys[0] === 0 || !enable_incremental_sort)) {
        continue;
      }
      // We've no need to consider both a sort and incremental sort.
      // We'll just do a sort if there are no presorted keys and an
      // incremental sort when there are presorted keys.
      if (presorted_keys[0] === 0 || !enable_incremental_sort) {
        sorted_path = create_sort_path(root, ordered_rel, input_path, root.sort_pathkeys, limit_tuples);
      } else {
        sorted_path = create_incremental_sort_path(root, ordered_rel, input_path, root.sort_pathkeys, presorted_keys[0], limit_tuples);
      }
      total_groups[0] = compute_gather_rows(sorted_path);
      sorted_path = create_gather_merge_path(root, ordered_rel, sorted_path, sorted_path.pathtarget, root.sort_pathkeys, null, total_groups);
      // If the pathtarget of the result path has different expressions
      // from the target to be applied, a projection step is needed.
      if (!equal(sorted_path.pathtarget.exprs, target.exprs)) {
        sorted_path = apply_projection_to_path(root, ordered_rel, sorted_path, target);
      }
      add_path(ordered_rel, sorted_path);
    }
  }
  // If there is an FDW that's responsible for all baserels of the query,
  // let it consider adding ForeignPaths.
  if (ordered_rel.fdwroutine !== null && ordered_rel.fdwroutine.GetForeignUpperPaths !== null) {
    ordered_rel.fdwroutine.GetForeignUpperPaths(root, UPPERREL_ORDERED, input_rel, ordered_rel, null);
  }
  // Let extensions possibly add some more paths
  if (create_upper_paths_hook) {
    create_upper_paths_hook(root, UPPERREL_ORDERED, input_rel, ordered_rel, null);
  }
  // No need to bother with set_cheapest here; grouping_planner does not
  // need us to do it.
  return ordered_rel;
}

/**
 * make_group_input_target
 *   Generate appropriate PathTarget for initial input to grouping nodes.
 *
 * If there is grouping or aggregation, the scan/join subplan cannot emit
 * the query's final targetlist; for example, it certainly can't emit any
 * aggregate function calls.  This routine generates the correct target
 * for the scan/join subplan.
 *
 * The query target list passed from the parser already contains entries
 * for all ORDER BY and GROUP BY expressions, but it will not have entries
 * for variables used only in HAVING clauses; so we need to add those
 * variables to the subplan target list.  Also, we flatten all expressions
 * except GROUP BY items into their component variables; other expressions
 * will be computed by the upper plan nodes rather than by the subplan.
 * For example, given a query like
 *   SELECT a+b,SUM(c+d) FROM table GROUP BY a+b;
 * we want to pass this targetlist to the subplan:
 *   a+b,c,d
 * where the a+b target will be used by the Sort/Group steps, and the
 * other targets will be used for computing the final results.
 *
 * 'final_target' is the query's final target list (in PathTarget form)
 *
 * The result is the PathTarget to be computed by the Paths returned from
 * query_planner().
 */
export function make_group_input_target(root: PlannerInfo, final_target: PathTarget): PathTarget {
  const parse: Query = root.parse;
  let input_target: PathTarget = null;
  let non_group_cols: List = null;
  let non_group_vars: List = null;
  let i: number = 0;
  let lc: ListCell = null;
  // We must build a target containing all grouping columns, plus any other
  // Vars mentioned in the query's targetlist and HAVING qual.
  input_target = create_empty_pathtarget();
  non_group_cols = null;
  i = 0;
  for (let lc__state = { l: final_target.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let expr: Expr = lc.ptr_value;
    const sgref: Index = final_target.sortgrouprefs ? final_target.sortgrouprefs[i] : 0;
    if (sgref !== 0 && root.processed_groupClause !== null && get_sortgroupref_clause_noerr(sgref, root.processed_groupClause) !== null) {
      // It's a grouping column, so add it to the input target as-is.
      //
      // Note that the target is logically below the grouping step.  So
      // with grouping sets we need to remove the RT index of the
      // grouping step if there is any from the target expression.
      if (parse.hasGroupRTE && parse.groupingSets !== null) {
        expr = remove_nulling_relids(expr as any as Node, bms_make_singleton(root.group_rtindex), null) as any as Expr;
      }
      add_column_to_pathtarget(input_target, expr, sgref);
    } else {
      // Non-grouping column, so just remember the expression for later
      // call to pull_var_clause.
      non_group_cols = lappend(non_group_cols, expr);
    }
    i++;
  }
  // If there's a HAVING clause, we'll need the Vars it uses, too.
  if (parse.havingQual) {
    non_group_cols = lappend(non_group_cols, parse.havingQual);
  }
  // Pull out all the Vars mentioned in non-group cols (plus HAVING), and
  // add them to the input target if not already present.  (A Var used
  // directly as a GROUP BY item will be present already.)  Note this
  // includes Vars used in resjunk items, so we are covering the needs of
  // ORDER BY and window specifications.  Vars used within Aggrefs and
  // WindowFuncs will be pulled out here, too.
  //
  // Note that the target is logically below the grouping step.  So with
  // grouping sets we need to remove the RT index of the grouping step if
  // there is any from the non-group Vars.
  non_group_vars = pull_var_clause(non_group_cols as any as Node, PVC_RECURSE_AGGREGATES | PVC_RECURSE_WINDOWFUNCS | PVC_INCLUDE_PLACEHOLDERS);
  if (parse.hasGroupRTE && parse.groupingSets !== null) {
    non_group_vars = remove_nulling_relids(non_group_vars as any as Node, bms_make_singleton(root.group_rtindex), null) as any as List;
  }
  add_new_columns_to_pathtarget(input_target, non_group_vars);
  // clean up cruft
  list_free(non_group_vars);
  list_free(non_group_cols);
  // XXX this causes some redundant cost calculation ...
  return set_pathtarget_cost_width(root, input_target);
}

/**
 * make_partial_grouping_target
 *   Generate appropriate PathTarget for output of partial aggregate
 *   (or partial grouping, if there are no aggregates) nodes.
 *
 * A partial aggregation node needs to emit all the same aggregates that
 * a regular aggregation node would, plus any aggregates used in HAVING;
 * except that the Aggref nodes should be marked as partial aggregates.
 *
 * In addition, we'd better emit any Vars and PlaceHolderVars that are
 * used outside of Aggrefs in the aggregation tlist and HAVING.  (Presumably,
 * these would be Vars that are grouped by or used in grouping expressions.)
 *
 * grouping_target is the tlist to be emitted by the topmost aggregation step.
 * havingQual represents the HAVING clause.
 */
export function make_partial_grouping_target(root: PlannerInfo, grouping_target: PathTarget, havingQual: Node): PathTarget {
  let partial_target: PathTarget = null;
  let non_group_cols: List = null;
  let non_group_exprs: List = null;
  let i: number = 0;
  let lc: ListCell = null;
  partial_target = create_empty_pathtarget();
  non_group_cols = null;
  i = 0;
  for (let lc__state = { l: grouping_target.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Expr = lc.ptr_value;
    const sgref: Index = grouping_target.sortgrouprefs ? grouping_target.sortgrouprefs[i] : 0;
    if (sgref !== 0 && root.processed_groupClause !== null && get_sortgroupref_clause_noerr(sgref, root.processed_groupClause) !== null) {
      // It's a grouping column, so add it to the partial_target as-is.
      // (This allows the upper agg step to repeat the grouping calcs.)
      add_column_to_pathtarget(partial_target, expr, sgref);
    } else {
      // Non-grouping column, so just remember the expression for later
      // call to pull_var_clause.
      non_group_cols = lappend(non_group_cols, expr);
    }
    i++;
  }
  // If there's a HAVING clause, we'll need the Vars/Aggrefs it uses, too.
  if (havingQual) {
    non_group_cols = lappend(non_group_cols, havingQual);
  }
  // Pull out all the Vars, PlaceHolderVars, and Aggrefs mentioned in
  // non-group cols (plus HAVING), and add them to the partial_target if not
  // already present.  (An expression used directly as a GROUP BY item will
  // be present already.)  Note this includes Vars used in resjunk items, so
  // we are covering the needs of ORDER BY and window specifications.
  non_group_exprs = pull_var_clause(non_group_cols as any as Node, PVC_INCLUDE_AGGREGATES | PVC_RECURSE_WINDOWFUNCS | PVC_INCLUDE_PLACEHOLDERS);
  add_new_columns_to_pathtarget(partial_target, non_group_exprs);
  // Adjust Aggrefs to put them in partial mode.  At this point all Aggrefs
  // are at the top level of the target list, so we can just scan the list
  // rather than recursing through the expression trees.
  for (let lc__state = { l: partial_target.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const aggref: Aggref = lc.ptr_value;
    if ((aggref as any as Node).type === T_Aggref) {
      let newaggref: Aggref = null;
      // We shouldn't need to copy the substructure of the Aggref node,
      // but flat-copy the node itself to avoid damaging other trees.
      newaggref = makeNode(Aggref, T_Aggref);
      newaggref.$set(aggref);
      // For now, assume serialization is required
      mark_partial_aggref(newaggref, AGGSPLIT_INITIAL_SERIAL);
      lc.ptr_value = newaggref;
    }
  }
  // clean up cruft
  list_free(non_group_exprs);
  list_free(non_group_cols);
  // XXX this causes some redundant cost calculation ...
  return set_pathtarget_cost_width(root, partial_target);
}

/**
 * mark_partial_aggref
 *   Adjust an Aggref to make it represent a partial-aggregation step.
 *
 * The Aggref node is modified in-place; caller must do any copying required.
 */
export function mark_partial_aggref(agg: Aggref, aggsplit: AggSplit): void {
  // aggtranstype should be computed by this point
  // ... but aggsplit should still be as the parser left it
  // Mark the Aggref with the intended partial-aggregation mode
  agg.aggsplit = aggsplit;
  // Adjust result type if needed.  Normally, a partial aggregate returns
  // the aggregate's transition type; but if that's INTERNAL and we're
  // serializing, it returns BYTEA instead.
  if ((aggsplit & 0x2) !== 0) {
    if (agg.aggtranstype === INTERNALOID && (aggsplit & 0x4) !== 0) {
      agg.aggtype = BYTEAOID;
    } else {
      agg.aggtype = agg.aggtranstype;
    }
  }
}

/**
 * postprocess_setop_tlist
 *   Fix up targetlist returned by plan_set_operations().
 *
 * We need to transpose sort key info from the orig_tlist into new_tlist.
 * NOTE: this would not be good enough if we supported resjunk sort keys
 * for results of set operations --- then, we'd need to project a whole
 * new tlist to evaluate the resjunk columns.  For now, just ereport if we
 * find any resjunk columns in orig_tlist.
 */
export function postprocess_setop_tlist(new_tlist: List, orig_tlist: List): List {
  let l: ListCell = null;
  let orig_tlist_item: ListCell = list_head(orig_tlist);
  for (let l__state = { l: new_tlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const new_tle: TargetEntry = l.ptr_value;
    let orig_tle: TargetEntry = null;
    // ignore resjunk columns in setop result
    if (new_tle.resjunk) {
      continue;
    }
    orig_tle = orig_tlist_item.ptr_value;
    orig_tlist_item = lnext(orig_tlist, orig_tlist_item);
    if (orig_tle.resjunk) { // should not happen
      throw elog(21, $c, 6100, 'postprocess_setop_tlist')("resjunk output columns are not implemented");
    }
    new_tle.ressortgroupref = orig_tle.ressortgroupref;
  }
  if (orig_tlist_item !== null) {
    throw elog(21, $c, 6105, 'postprocess_setop_tlist')("resjunk output columns are not implemented");
  }
  return new_tlist;
}

/**
 * optimize_window_clauses
 *   Call each WindowFunc's prosupport function to see if we're able to
 *   make any adjustments to any of the WindowClause's so that the executor
 *   can execute the window functions in a more optimal way.
 *
 * Currently we only allow adjustments to the WindowClause's frameOptions.  We
 * may allow more things to be done here in the future.
 */
export function optimize_window_clauses(root: PlannerInfo, wflists: WindowFuncLists): void {
  const windowClause: List = root.parse.windowClause;
  let lc: ListCell = null;
  for (let lc__state = { l: windowClause, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const wc: WindowClause = lc.ptr_value;
    let lc2: ListCell = null;
    let optimizedFrameOptions: number = 0;
    // skip any WindowClauses that have no WindowFuncs
    if (wflists.windowFuncs[wc.winref] === null) {
      continue;
    }
    for (let lc2__state = { l: wflists.windowFuncs[wc.winref], i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      let res: SupportRequestOptimizeWindowClause = null;
      const wfunc: WindowFunc = lc2.ptr_value;
      let prosupport: Oid = 0;
      prosupport = get_func_support(wfunc.winfnoid);
      // Check if there's a support function for 'wfunc'
      if (prosupport === 0) {
        break;
      }
      const req = new SupportRequestOptimizeWindowClause();
      // can't optimize this WindowClause
      req.type = T_SupportRequestOptimizeWindowClause;
      req.window_clause = wc;
      req.window_func = wfunc;
      req.frameOptions = wc.frameOptions;
      // call the support function
      res = DatumGetPointer(OidFunctionCall1Coll(prosupport, 0, req ?? 0));
      // Skip to next WindowClause if the support function does not
      // support this request type.
      if (res === null) {
        break;
      }
      // Save these frameOptions for the first WindowFunc for this
      // WindowClause.
      if (lc2__state.i === 0) {
        optimizedFrameOptions = res.frameOptions;
      // On subsequent WindowFuncs, if the frameOptions are not the same
      // then we're unable to optimize the frameOptions for this
      // WindowClause.
      } else if (optimizedFrameOptions !== res.frameOptions) {
        break;
      }
      // skip to the next WindowClause, if any
    }
    // adjust the frameOptions if all WindowFunc's agree that it's ok
    if (lc2 === null && wc.frameOptions !== optimizedFrameOptions) {
      let lc3: ListCell = null;
      // apply the new frame options
      wc.frameOptions = optimizedFrameOptions;
      // We now check to see if changing the frameOptions has caused
      // this WindowClause to be a duplicate of some other WindowClause.
      // This can only happen if we have multiple WindowClauses, so
      // don't bother if there's only 1.
      if (list_length(windowClause) === 1) {
        continue;
      }
      // Do the duplicate check and reuse the existing WindowClause if
      // we find a duplicate.
      for (let lc3__state = { l: windowClause, i: 0 } as ForEachState; lc3__state.l !== null && lc3__state.i < lc3__state.l.length ? (lc3 = ListCell.at(lc3__state.l.elements, lc3__state.i), 1) : (lc3 = null, 0); lc3__state.i++) {
        const existing_wc: WindowClause = lc3.ptr_value;
        // skip over the WindowClause we're currently editing
        if (existing_wc === wc) {
          continue;
        }
        // Perform the same duplicate check that is done in
        // transformWindowFuncCall.
        if (equal(wc.partitionClause, existing_wc.partitionClause) && equal(wc.orderClause, existing_wc.orderClause) && wc.frameOptions === existing_wc.frameOptions && equal(wc.startOffset, existing_wc.startOffset) && equal(wc.endOffset, existing_wc.endOffset)) {
          let lc4: ListCell = null;
          // Now move each WindowFunc in 'wc' into 'existing_wc'.
          // This required adjusting each WindowFunc's winref and
          // moving the WindowFuncs in 'wc' to the list of
          // WindowFuncs in 'existing_wc'.
          for (let lc4__state = { l: wflists.windowFuncs[wc.winref], i: 0 } as ForEachState; lc4__state.l !== null && lc4__state.i < lc4__state.l.length ? (lc4 = ListCell.at(lc4__state.l.elements, lc4__state.i), 1) : (lc4 = null, 0); lc4__state.i++) {
            const wfunc: WindowFunc = lc4.ptr_value;
            wfunc.winref = existing_wc.winref;
          }
          // move list items
          wflists.windowFuncs[existing_wc.winref] = list_concat(wflists.windowFuncs[existing_wc.winref], wflists.windowFuncs[wc.winref]);
          wflists.windowFuncs[wc.winref] = null;
          // transformWindowFuncCall() should have made sure there
          // are no other duplicates, so we needn't bother looking
          // any further.
          break;
        }
      }
    }
  }
}

/**
 * select_active_windows
 *   Create a list of the "active" window clauses (ie, those referenced
 *   by non-deleted WindowFuncs) in the order they are to be executed.
 */
export function select_active_windows(root: PlannerInfo, wflists: WindowFuncLists): List {
  const windowClause: List = root.parse.windowClause;
  let result: List = null;
  let lc: ListCell = null;
  let nActive: number = 0;
  const actives: WindowClauseSortData = allocObjs(WindowClauseSortData, list_length(windowClause));
  // First, construct an array of the active windows
  for (let lc__state = { l: windowClause, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const wc: WindowClause = lc.ptr_value;
    // It's only active if wflists shows some related WindowFuncs
    if (wflists.windowFuncs[wc.winref] === null) {
      continue;
    }
    WindowClauseSortData.at(actives, nActive).wc = wc; // original clause
    // For sorting, we want the list of partition keys followed by the
    // list of sort keys. But pathkeys construction will remove duplicates
    // between the two, so we can as well (even though we can't detect all
    // of the duplicates, since some may come from ECs - that might mean
    // we miss optimization chances here). We must, however, ensure that
    // the order of entries is preserved with respect to the ones we do
    // keep.
    //
    // partitionClause and orderClause had their own duplicates removed in
    // parse analysis, so we're only concerned here with removing
    // orderClause entries that also appear in partitionClause.
    WindowClauseSortData.at(actives, nActive).uniqueOrder = list_concat_unique(list_copy(wc.partitionClause), wc.orderClause);
    nActive++;
  }
  // Sort active windows by their partitioning/ordering clauses, ignoring
  // any framing clauses, so that the windows that need the same sorting are
  // adjacent in the list. When we come to generate paths, this will avoid
  // inserting additional Sort nodes.
  //
  // This is how we implement a specific requirement from the SQL standard,
  // which says that when two or more windows are order-equivalent (i.e.
  // have matching partition and order clauses, even if their names or
  // framing clauses differ), then all peer rows must be presented in the
  // same order in all of them. If we allowed multiple sort nodes for such
  // cases, we'd risk having the peer rows end up in different orders in
  // equivalent windows due to sort instability. (See General Rule 4 of
  // <window clause> in SQL2008 - SQL2016.)
  //
  // Additionally, if the entire list of clauses of one window is a prefix
  // of another, put first the window with stronger sorting requirements.
  // This way we will first sort for stronger window, and won't have to sort
  // again for the weaker one.
  pg_qsort(actives, nActive, WindowClauseSortData.$size, common_prefix_cmp);
  // build ordered list of the original WindowClause nodes
  for (let i: number = 0; i < nActive; i++) {
    result = lappend(result, WindowClauseSortData.at(actives, i).wc);
  }
  pfree(actives);
  return result;
}

/**
 * name_active_windows
 *   Ensure all active windows have unique names.
 *
 * The parser will have checked that user-assigned window names are unique
 * within the Query.  Here we assign made-up names to any unnamed
 * WindowClauses for the benefit of EXPLAIN.  (We don't want to do this
 * at parse time, because it'd mess up decompilation of views.)
 *
 * activeWindows: result of select_active_windows
 */
export function name_active_windows(activeWindows: List): void {
  let next_n: number = 1;
  let lc: ListCell = null;
  const newname = newBytes(16);
  for (let lc__state = { l: activeWindows, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const wc: WindowClause = lc.ptr_value;
    // Nothing to do if it has a name already.
    if (wc.name) {
      continue;
    }
    // Select a name not currently present in the list.
    for (;;) {
      let lc2: ListCell = null;
      pg_snprintf(newname, 16, "w%d", next_n++);
      for (let lc2__state = { l: activeWindows, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        const wc2: WindowClause = lc2.ptr_value;
        if (wc2.name !== null && strcmp(wc2.name, newname) === 0) {
          break;
        }
        // matched
      }
      if (lc2 === null) {
        break;
      }
      // reached the end with no match
    }
    wc.name = pstrdup(newname);
  }
}

/**
 * common_prefix_cmp
 *   QSort comparison function for WindowClauseSortData
 *
 * Sort the windows by the required sorting clauses. First, compare the sort
 * clauses themselves. Second, if one window's clauses are a prefix of another
 * one's clauses, put the window with more sort clauses first.
 *
 * We purposefully sort by the highest tleSortGroupRef first.  Since
 * tleSortGroupRefs are assigned for the query's DISTINCT and ORDER BY first
 * and because here we sort the lowest tleSortGroupRefs last, if a
 * WindowClause is sharing a tleSortGroupRef with the query's DISTINCT or
 * ORDER BY clause, this makes it more likely that the final WindowAgg will
 * provide presorted input for the query's DISTINCT or ORDER BY clause, thus
 * reducing the total number of sorts required for the query.
 */
export function common_prefix_cmp(a: any, b: any): number {
  const wcsa: WindowClauseSortData = a;
  const wcsb: WindowClauseSortData = b;
  let item_a: ListCell = null;
  let item_b: ListCell = null;
  for (let item_a__state = { l1: wcsa.uniqueOrder, l2: wcsb.uniqueOrder, i: 0 } as ForBothState; (item_a = item_a__state.l1 !== null && item_a__state.i < item_a__state.l1.length ? ListCell.at(item_a__state.l1.elements, item_a__state.i) : null, item_b = item_a__state.l2 !== null && item_a__state.i < item_a__state.l2.length ? ListCell.at(item_a__state.l2.elements, item_a__state.i) : null, item_a !== null && item_b !== null); item_a__state.i++) {
    const sca: SortGroupClause = item_a.ptr_value;
    const scb: SortGroupClause = item_b.ptr_value;
    if (sca.tleSortGroupRef > scb.tleSortGroupRef) {
      return -1;
    } else if (sca.tleSortGroupRef < scb.tleSortGroupRef) {
      return 1;
    } else if (sca.sortop > scb.sortop) {
      return -1;
    } else if (sca.sortop < scb.sortop) {
      return 1;
    } else if (sca.nulls_first && !scb.nulls_first) {
      return -1;
    } else if (!sca.nulls_first && scb.nulls_first) {
      return 1;
    }
    // no need to compare eqop, since it is fully determined by sortop
  }
  if (list_length(wcsa.uniqueOrder) > list_length(wcsb.uniqueOrder)) {
    return -1;
  } else if (list_length(wcsa.uniqueOrder) < list_length(wcsb.uniqueOrder)) {
    return 1;
  }
  return 0;
}

/**
 * make_window_input_target
 *   Generate appropriate PathTarget for initial input to WindowAgg nodes.
 *
 * When the query has window functions, this function computes the desired
 * target to be computed by the node just below the first WindowAgg.
 * This tlist must contain all values needed to evaluate the window functions,
 * compute the final target list, and perform any required final sort step.
 * If multiple WindowAggs are needed, each intermediate one adds its window
 * function results onto this base tlist; only the topmost WindowAgg computes
 * the actual desired target list.
 *
 * This function is much like make_group_input_target, though not quite enough
 * like it to share code.  As in that function, we flatten most expressions
 * into their component variables.  But we do not want to flatten window
 * PARTITION BY/ORDER BY clauses, since that might result in multiple
 * evaluations of them, which would be bad (possibly even resulting in
 * inconsistent answers, if they contain volatile functions).
 * Also, we must not flatten GROUP BY clauses that were left unflattened by
 * make_group_input_target, because we may no longer have access to the
 * individual Vars in them.
 *
 * Another key difference from make_group_input_target is that we don't
 * flatten Aggref expressions, since those are to be computed below the
 * window functions and just referenced like Vars above that.
 *
 * 'final_target' is the query's final target list (in PathTarget form)
 * 'activeWindows' is the list of active windows previously identified by
 *     select_active_windows.
 *
 * The result is the PathTarget to be computed by the plan node immediately
 * below the first WindowAgg node.
 */
export function make_window_input_target(root: PlannerInfo, final_target: PathTarget, activeWindows: List): PathTarget {
  let input_target: PathTarget = null;
  let sgrefs: Bitmapset = null;
  let flattenable_cols: List = null;
  let flattenable_vars: List = null;
  let i: number = 0;
  let lc: ListCell = null;
  // Collect the sortgroupref numbers of window PARTITION/ORDER BY clauses
  // into a bitmapset for convenient reference below.
  sgrefs = null;
  for (let lc__state = { l: activeWindows, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const wc: WindowClause = lc.ptr_value;
    let lc2: ListCell = null;
    for (let lc2__state = { l: wc.partitionClause, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const sortcl: SortGroupClause = lc2.ptr_value;
      sgrefs = bms_add_member(sgrefs, sortcl.tleSortGroupRef | 0);
    }
    for (let lc2__state = { l: wc.orderClause, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const sortcl: SortGroupClause = lc2.ptr_value;
      sgrefs = bms_add_member(sgrefs, sortcl.tleSortGroupRef | 0);
    }
  }
  // Add in sortgroupref numbers of GROUP BY clauses, too
  for (let lc__state = { l: root.processed_groupClause, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const grpcl: SortGroupClause = lc.ptr_value;
    sgrefs = bms_add_member(sgrefs, grpcl.tleSortGroupRef | 0);
  }
  // Construct a target containing all the non-flattenable targetlist items,
  // and save aside the others for a moment.
  input_target = create_empty_pathtarget();
  flattenable_cols = null;
  i = 0;
  for (let lc__state = { l: final_target.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Expr = lc.ptr_value;
    const sgref: Index = final_target.sortgrouprefs ? final_target.sortgrouprefs[i] : 0;
    // Don't want to deconstruct window clauses or GROUP BY items.  (Note
    // that such items can't contain window functions, so it's okay to
    // compute them below the WindowAgg nodes.)
    if (sgref !== 0 && bms_is_member(sgref | 0, sgrefs)) {
      // Don't want to deconstruct this value, so add it to the input
      // target as-is.
      add_column_to_pathtarget(input_target, expr, sgref);
    } else {
      // Column is to be flattened, so just remember the expression for
      // later call to pull_var_clause.
      flattenable_cols = lappend(flattenable_cols, expr);
    }
    i++;
  }
  // Pull out all the Vars and Aggrefs mentioned in flattenable columns, and
  // add them to the input target if not already present.  (Some might be
  // there already because they're used directly as window/group clauses.)
  //
  // Note: it's essential to use PVC_INCLUDE_AGGREGATES here, so that any
  // Aggrefs are placed in the Agg node's tlist and not left to be computed
  // at higher levels.  On the other hand, we should recurse into
  // WindowFuncs to make sure their input expressions are available.
  flattenable_vars = pull_var_clause(flattenable_cols as any as Node, PVC_INCLUDE_AGGREGATES | PVC_RECURSE_WINDOWFUNCS | PVC_INCLUDE_PLACEHOLDERS);
  add_new_columns_to_pathtarget(input_target, flattenable_vars);
  // clean up cruft
  list_free(flattenable_vars);
  list_free(flattenable_cols);
  // XXX this causes some redundant cost calculation ...
  return set_pathtarget_cost_width(root, input_target);
}

/**
 * make_pathkeys_for_window
 *   Create a pathkeys list describing the required input ordering
 *   for the given WindowClause.
 *
 * Modifies wc's partitionClause to remove any clauses which are deemed
 * redundant by the pathkey logic.
 *
 * The required ordering is first the PARTITION keys, then the ORDER keys.
 * In the future we might try to implement windowing using hashing, in which
 * case the ordering could be relaxed, but for now we always sort.
 */
export function make_pathkeys_for_window(root: PlannerInfo, wc: WindowClause, tlist: List): List {
  let window_pathkeys: List = null;
  // Throw error if can't sort
  if (!grouping_is_sortable(wc.partitionClause)) {
    throw ereport(21, $c, 6589, 'make_pathkeys_for_window')(errcode(1088), errmsg("could not implement window PARTITION BY"), errdetail("Window partitioning columns must be of sortable datatypes."));
  }
  if (!grouping_is_sortable(wc.orderClause)) {
    throw ereport(21, $c, 6594, 'make_pathkeys_for_window')(errcode(1088), errmsg("could not implement window ORDER BY"), errdetail("Window ordering columns must be of sortable datatypes."));
  }
  // First fetch the pathkeys for the PARTITION BY clause.  We can safely
  // remove any clauses from the wc->partitionClause for redundant pathkeys.
  if (wc.partitionClause !== null) {
    const sortable = [false];
    window_pathkeys = make_pathkeys_for_sortclauses_extended(root, wc.partitionClause$, tlist, true, false, sortable, false);
  }
  // In principle, we could also consider removing redundant ORDER BY items
  // too as doing so does not alter the result of peer row checks done by
  // the executor.  However, we must *not* remove the ordering column for
  // RANGE OFFSET cases, as the executor needs that for in_range tests even
  // if it's known to be equal to some partitioning column.
  if (wc.orderClause !== null) {
    let orderby_pathkeys: List = null;
    orderby_pathkeys = make_pathkeys_for_sortclauses(root, wc.orderClause, tlist);
    // Okay, make the combined pathkeys
    if (window_pathkeys !== null) {
      window_pathkeys = append_pathkeys(window_pathkeys, orderby_pathkeys);
    } else {
      window_pathkeys = orderby_pathkeys;
    }
  }
  return window_pathkeys;
}

/**
 * make_sort_input_target
 *   Generate appropriate PathTarget for initial input to Sort step.
 *
 * If the query has ORDER BY, this function chooses the target to be computed
 * by the node just below the Sort (and DISTINCT, if any, since Unique can't
 * project) steps.  This might or might not be identical to the query's final
 * output target.
 *
 * The main argument for keeping the sort-input tlist the same as the final
 * is that we avoid a separate projection node (which will be needed if
 * they're different, because Sort can't project).  However, there are also
 * advantages to postponing tlist evaluation till after the Sort: it ensures
 * a consistent order of evaluation for any volatile functions in the tlist,
 * and if there's also a LIMIT, we can stop the query without ever computing
 * tlist functions for later rows, which is beneficial for both volatile and
 * expensive functions.
 *
 * Our current policy is to postpone volatile expressions till after the sort
 * unconditionally (assuming that that's possible, ie they are in plain tlist
 * columns and not ORDER BY/GROUP BY/DISTINCT columns).  We also prefer to
 * postpone set-returning expressions, because running them beforehand would
 * bloat the sort dataset, and because it might cause unexpected output order
 * if the sort isn't stable.  However there's a constraint on that: all SRFs
 * in the tlist should be evaluated at the same plan step, so that they can
 * run in sync in nodeProjectSet.  So if any SRFs are in sort columns, we
 * mustn't postpone any SRFs.  (Note that in principle that policy should
 * probably get applied to the group/window input targetlists too, but we
 * have not done that historically.)  Lastly, expensive expressions are
 * postponed if there is a LIMIT, or if root->tuple_fraction shows that
 * partial evaluation of the query is possible (if neither is true, we expect
 * to have to evaluate the expressions for every row anyway), or if there are
 * any volatile or set-returning expressions (since once we've put in a
 * projection at all, it won't cost any more to postpone more stuff).
 *
 * Another issue that could potentially be considered here is that
 * evaluating tlist expressions could result in data that's either wider
 * or narrower than the input Vars, thus changing the volume of data that
 * has to go through the Sort.  However, we usually have only a very bad
 * idea of the output width of any expression more complex than a Var,
 * so for now it seems too risky to try to optimize on that basis.
 *
 * Note that if we do produce a modified sort-input target, and then the
 * query ends up not using an explicit Sort, no particular harm is done:
 * we'll initially use the modified target for the preceding path nodes,
 * but then change them to the final target with apply_projection_to_path.
 * Moreover, in such a case the guarantees about evaluation order of
 * volatile functions still hold, since the rows are sorted already.
 *
 * This function has some things in common with make_group_input_target and
 * make_window_input_target, though the detailed rules for what to do are
 * different.  We never flatten/postpone any grouping or ordering columns;
 * those are needed before the sort.  If we do flatten a particular
 * expression, we leave Aggref and WindowFunc nodes alone, since those were
 * computed earlier.
 *
 * 'final_target' is the query's final target list (in PathTarget form)
 * 'have_postponed_srfs' is an output argument, see below
 *
 * The result is the PathTarget to be computed by the plan node immediately
 * below the Sort step (and the Distinct step, if any).  This will be
 * exactly final_target if we decide a projection step wouldn't be helpful.
 *
 * In addition, *have_postponed_srfs is set to true if we choose to postpone
 * any set-returning functions to after the Sort.
 */
export function make_sort_input_target(root: PlannerInfo, final_target: PathTarget, have_postponed_srfs: Arr<boolean>): PathTarget {
  const parse: Query = root.parse;
  let input_target: PathTarget = null;
  let ncols: number = 0;
  let col_is_srf: Arr<boolean> = null;
  let postpone_col: Arr<boolean> = null;
  let have_srf: boolean = false;
  let have_volatile: boolean = false;
  let have_expensive: boolean = false;
  let have_srf_sortcols: boolean = false;
  let postpone_srfs: boolean = false;
  let postponable_cols: List = null;
  let postponable_vars: List = null;
  let i: number = 0;
  let lc: ListCell = null;
  // Shouldn't get here unless query has ORDER BY
  have_postponed_srfs[0] = false; // default result
  // Inspect tlist and collect per-column information
  ncols = list_length(final_target.exprs);
  col_is_srf = newArray(ncols, false);
  postpone_col = newArray(ncols, false);
  have_srf = have_volatile = have_expensive = have_srf_sortcols = false;
  i = 0;
  for (let lc__state = { l: final_target.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Expr = lc.ptr_value;
    // If the column has a sortgroupref, assume it has to be evaluated
    // before sorting.  Generally such columns would be ORDER BY, GROUP
    // BY, etc targets.  One exception is columns that were removed from
    // GROUP BY by remove_useless_groupby_columns() ... but those would
    // only be Vars anyway.  There don't seem to be any cases where it
    // would be worth the trouble to double-check.
    if ((final_target.sortgrouprefs ? final_target.sortgrouprefs[i] : 0) === 0) {
      // Check for SRF or volatile functions.  Check the SRF case first
      // because we must know whether we have any postponed SRFs.
      if (parse.hasTargetSRFs && expression_returns_set(expr as any as Node)) {
        // We'll decide below whether these are postponable
        col_is_srf[i] = true;
        have_srf = true;
      } else if (contain_volatile_functions(expr as any as Node)) {
        // Unconditionally postpone
        postpone_col[i] = true;
        have_volatile = true;
      } else {
        // Else check the cost.  XXX it's annoying to have to do this
        // when set_pathtarget_cost_width() just did it.  Refactor to
        // allow sharing the work?
        const cost = new QualCost();
        cost_qual_eval_node(cost, expr as any as Node, root);
        // We arbitrarily define "expensive" as "more than 10X
        // cpu_operator_cost".  Note this will take in any PL function
        // with default cost.
        if (cost.per_tuple > 10 * cpu_operator_cost) {
          postpone_col[i] = true;
          have_expensive = true;
        }
      }
    } else {
      // For sortgroupref cols, just check if any contain SRFs
      if (!have_srf_sortcols && parse.hasTargetSRFs && expression_returns_set(expr as any as Node)) {
        have_srf_sortcols = true;
      }
    }
    i++;
  }
  // We can postpone SRFs if we have some but none are in sortgroupref cols.
  postpone_srfs = have_srf && !have_srf_sortcols;
  // If we don't need a post-sort projection, just return final_target.
  if (!(postpone_srfs || have_volatile || have_expensive && (parse.limitCount !== null || root.tuple_fraction > 0))) {
    return final_target;
  }
  // Report whether the post-sort projection will contain set-returning
  // functions.  This is important because it affects whether the Sort can
  // rely on the query's LIMIT (if any) to bound the number of rows it needs
  // to return.
  have_postponed_srfs[0] = postpone_srfs;
  // Construct the sort-input target, taking all non-postponable columns and
  // then adding Vars, PlaceHolderVars, Aggrefs, and WindowFuncs found in
  // the postponable ones.
  input_target = create_empty_pathtarget();
  postponable_cols = null;
  i = 0;
  for (let lc__state = { l: final_target.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Expr = lc.ptr_value;
    if (postpone_col[i] || postpone_srfs && col_is_srf[i]) {
      postponable_cols = lappend(postponable_cols, expr);
    } else {
      add_column_to_pathtarget(input_target, expr, final_target.sortgrouprefs ? final_target.sortgrouprefs[i] : 0);
    }
    i++;
  }
  // Pull out all the Vars, Aggrefs, and WindowFuncs mentioned in
  // postponable columns, and add them to the sort-input target if not
  // already present.  (Some might be there already.)  We mustn't
  // deconstruct Aggrefs or WindowFuncs here, since the projection node
  // would be unable to recompute them.
  postponable_vars = pull_var_clause(postponable_cols as any as Node, PVC_INCLUDE_AGGREGATES | PVC_INCLUDE_WINDOWFUNCS | PVC_INCLUDE_PLACEHOLDERS);
  add_new_columns_to_pathtarget(input_target, postponable_vars);
  // clean up cruft
  list_free(postponable_vars);
  list_free(postponable_cols);
  // XXX this represents even more redundant cost calculation ...
  return set_pathtarget_cost_width(root, input_target);
}

/**
 * get_cheapest_fractional_path
 *   Find the cheapest path for retrieving a specified fraction of all
 *   the tuples expected to be returned by the given relation.
 *
 * Do not consider parameterized paths.  If the caller needs a path for upper
 * rel, it can't have parameterized paths.  If the caller needs an append
 * subpath, it could become limited by the treatment of similar
 * parameterization of all the subpaths.
 *
 * We interpret tuple_fraction the same way as grouping_planner.
 *
 * We assume set_cheapest() has been run on the given rel.
 */
export function get_cheapest_fractional_path(rel: RelOptInfo, tuple_fraction: number): Path {
  let best_path: Path = rel.cheapest_total_path;
  let l: ListCell = null;
  // If all tuples will be retrieved, just return the cheapest-total path
  if (tuple_fraction <= 0) {
    return best_path;
  }
  // Convert absolute # of tuples to a fraction; no need to clamp to 0..1
  if (tuple_fraction >= 1 && best_path.rows > 0) {
    tuple_fraction /= best_path.rows;
  }
  for (let l__state = { l: rel.pathlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const path: Path = l.ptr_value;
    if (path.param_info) {
      continue;
    }
    if (path === rel.cheapest_total_path || compare_fractional_path_costs(best_path, path, tuple_fraction) <= 0) {
      continue;
    }
    best_path = path;
  }
  return best_path;
}

/**
 * adjust_paths_for_srfs
 *   Fix up the Paths of the given upperrel to handle tSRFs properly.
 *
 * The executor can only handle set-returning functions that appear at the
 * top level of the targetlist of a ProjectSet plan node.  If we have any SRFs
 * that are not at top level, we need to split up the evaluation into multiple
 * plan levels in which each level satisfies this constraint.  This function
 * modifies each Path of an upperrel that (might) compute any SRFs in its
 * output tlist to insert appropriate projection steps.
 *
 * The given targets and targets_contain_srfs lists are from
 * split_pathtarget_at_srfs().  We assume the existing Paths emit the first
 * target in targets.
 */
export function adjust_paths_for_srfs(root: PlannerInfo, rel: RelOptInfo, targets: List, targets_contain_srfs: List): void {
  let lc: ListCell = null;
  // If no SRFs appear at this plan level, nothing to do
  if (list_length(targets) === 1) {
    return;
  }
  // Stack SRF-evaluation nodes atop each path for the rel.
  //
  // In principle we should re-run set_cheapest() here to identify the
  // cheapest path, but it seems unlikely that adding the same tlist eval
  // costs to all the paths would change that, so we don't bother. Instead,
  // just assume that the cheapest-startup and cheapest-total paths remain
  // so.  (There should be no parameterized paths anymore, so we needn't
  // worry about updating cheapest_parameterized_paths.)
  for (let lc__state = { l: rel.pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const subpath: Path = lc.ptr_value;
    let newpath: Path = subpath;
    let lc1: ListCell = null;
    let lc2: ListCell = null;
    for (let lc1__state = { l1: targets, l2: targets_contain_srfs, i: 0 } as ForBothState; (lc1 = lc1__state.l1 !== null && lc1__state.i < lc1__state.l1.length ? ListCell.at(lc1__state.l1.elements, lc1__state.i) : null, lc2 = lc1__state.l2 !== null && lc1__state.i < lc1__state.l2.length ? ListCell.at(lc1__state.l2.elements, lc1__state.i) : null, lc1 !== null && lc2 !== null); lc1__state.i++) {
      const thistarget: PathTarget = lc1.ptr_value;
      const contains_srfs: boolean = lc2.int_value !== 0;
      // If this level doesn't contain SRFs, do regular projection
      if (contains_srfs) {
        newpath = create_set_projection_path(root, rel, newpath, thistarget);
      } else {
        newpath = apply_projection_to_path(root, rel, newpath, thistarget);
      }
    }
    lc.ptr_value = newpath;
    if (subpath === rel.cheapest_startup_path) {
      rel.cheapest_startup_path = newpath;
    }
    if (subpath === rel.cheapest_total_path) {
      rel.cheapest_total_path = newpath;
    }
  }
  // Likewise for partial paths, if any
  for (let lc__state = { l: rel.partial_pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const subpath: Path = lc.ptr_value;
    let newpath: Path = subpath;
    let lc1: ListCell = null;
    let lc2: ListCell = null;
    for (let lc1__state = { l1: targets, l2: targets_contain_srfs, i: 0 } as ForBothState; (lc1 = lc1__state.l1 !== null && lc1__state.i < lc1__state.l1.length ? ListCell.at(lc1__state.l1.elements, lc1__state.i) : null, lc2 = lc1__state.l2 !== null && lc1__state.i < lc1__state.l2.length ? ListCell.at(lc1__state.l2.elements, lc1__state.i) : null, lc1 !== null && lc2 !== null); lc1__state.i++) {
      const thistarget: PathTarget = lc1.ptr_value;
      const contains_srfs: boolean = lc2.int_value !== 0;
      // If this level doesn't contain SRFs, do regular projection
      if (contains_srfs) {
        newpath = create_set_projection_path(root, rel, newpath, thistarget);
      } else {
        // avoid apply_projection_to_path, in case of multiple refs
        newpath = create_projection_path(root, rel, newpath, thistarget);
      }
    }
    lc.ptr_value = newpath;
  }
}

/**
 * expression_planner
 *   Perform planner's transformations on a standalone expression.
 *
 * Various utility commands need to evaluate expressions that are not part
 * of a plannable query.  They can do so using the executor's regular
 * expression-execution machinery, but first the expression has to be fed
 * through here to transform it from parser output to something executable.
 *
 * Currently, we disallow sublinks in standalone expressions, so there's no
 * real "planning" involved here.  (That might not always be true though.)
 * What we must do is run eval_const_expressions to ensure that any function
 * calls are converted to positional notation and function default arguments
 * get inserted.  The fact that constant subexpressions get simplified is a
 * side-effect that is useful when the expression will get evaluated more than
 * once.  Also, we must fix operator function IDs.
 *
 * This does not return any information about dependencies of the expression.
 * Hence callers should use the results only for the duration of the current
 * query.  Callers that would like to cache the results for longer should use
 * expression_planner_with_deps, probably via the plancache.
 *
 * Note: this must not make any damaging changes to the passed-in expression
 * tree.  (It would actually be okay to apply fix_opfuncids to it, but since
 * we first do an expression_tree_mutator-based walk, what is returned will
 * be a new node tree.)  The result is constructed in the current memory
 * context; beware that this can leak a lot of additional stuff there, too.
 */
export function expression_planner(expr: Expr): Expr {
  let result: Node = null;
  // Convert named-argument function calls, insert default arguments and
  // simplify constant subexprs
  result = eval_const_expressions(null, expr as any as Node);
  // Fill in opfuncid values if missing
  fix_opfuncids(result);
  return result as any as Expr;
}

/**
 * expression_planner_with_deps
 *   Perform planner's transformations on a standalone expression,
 *   returning expression dependency information along with the result.
 *
 * This is identical to expression_planner() except that it also returns
 * information about possible dependencies of the expression, ie identities of
 * objects whose definitions affect the result.  As in a PlannedStmt, these
 * are expressed as a list of relation Oids and a list of PlanInvalItems.
 */
export function expression_planner_with_deps(expr: Expr, relationOids: Arr<List>, invalItems: Arr<List>): Expr {
  let result: Node = null;
  const glob = new PlannerGlobal();
  // Make up dummy planner state so we can use setrefs machinery
  glob.type = T_PlannerGlobal;
  glob.relationOids = null;
  glob.invalItems = null;
  const root = new PlannerInfo();
  root.type = T_PlannerInfo;
  root.glob = glob;
  // Convert named-argument function calls, insert default arguments and
  // simplify constant subexprs.  Collect identities of inlined functions
  // and elided domains, too.
  result = eval_const_expressions(root, expr as any as Node);
  // Fill in opfuncid values if missing
  fix_opfuncids(result);
  // Now walk the finished expression to find anything else we ought to
  // record as an expression dependency.
  extract_query_dependencies_walker(result, root);
  relationOids[0] = glob.relationOids;
  invalItems[0] = glob.invalItems;
  return result as any as Expr;
}

/**
 * plan_cluster_use_sort
 *   Use the planner to decide how CLUSTER should implement sorting
 *
 * tableOid is the OID of a table to be clustered on its index indexOid
 * (which is already known to be a btree index).  Decide whether it's
 * cheaper to do an indexscan or a seqscan-plus-sort to execute the CLUSTER.
 * Return true to use sorting, false to use an indexscan.
 *
 * Note: caller had better already hold some type of lock on the table.
 */
export function plan_cluster_use_sort(tableOid: Oid, indexOid: Oid): boolean {
  let root: PlannerInfo = null;
  let query: Query = null;
  let glob: PlannerGlobal = null;
  let rte: RangeTblEntry = null;
  let rel: RelOptInfo = null;
  let indexInfo: IndexOptInfo = null;
  let comparisonCost: Cost = 0;
  let seqScanPath: Path = null;
  let indexScanPath: IndexPath = null;
  let lc: ListCell = null;
  // We can short-circuit the cost comparison if indexscans are disabled
  if (!enable_indexscan) {
    return true; // use sort
  }
  // Set up mostly-dummy planner state
  query = makeNode(Query, T_Query);
  query.commandType = CMD_SELECT;
  glob = makeNode(PlannerGlobal, T_PlannerGlobal);
  root = makeNode(PlannerInfo, T_PlannerInfo);
  root.parse = query;
  root.glob = glob;
  root.query_level = 1;
  root.planner_cxt = CurrentMemoryContext;
  root.wt_param_id = -1;
  root.join_domains = list_make1_impl(T_List, list_make_ptr_cell(makeNode(JoinDomain, T_JoinDomain)));
  // Build a minimal RTE for the rel
  rte = makeNode(RangeTblEntry, T_RangeTblEntry);
  rte.rtekind = RTE_RELATION;
  rte.relid = tableOid;
  rte.relkind = RELKIND_RELATION; // Don't be too picky.
  rte.rellockmode = AccessShareLock;
  rte.lateral = false;
  rte.inh = false;
  rte.inFromCl = true;
  query.rtable = list_make1_impl(T_List, list_make_ptr_cell(rte));
  addRTEPermissionInfo(query.rteperminfos$, rte);
  // Set up RTE/RelOptInfo arrays
  setup_simple_rel_arrays(root);
  // Build RelOptInfo
  rel = build_simple_rel(root, 1, null);
  // Locate IndexOptInfo for the target index
  indexInfo = null;
  for (let lc__state = { l: rel.indexlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    indexInfo = lc.ptr_value;
    if (indexInfo.indexoid === indexOid) {
      break;
    }
  }
  // It's possible that get_relation_info did not generate an IndexOptInfo
  // for the desired index; this could happen if it's not yet reached its
  // indcheckxmin usability horizon, or if it's a system index and we're
  // ignoring system indexes.  In such cases we should tell CLUSTER to not
  // trust the index contents but use seqscan-and-sort.
  if (lc === null) {
    // not in the list?
    return true; // use sort
  }
  // Rather than doing all the pushups that would be needed to use
  // set_baserel_size_estimates, just do a quick hack for rows and width.
  rel.rows = rel.tuples;
  rel.reltarget.width = get_relation_data_width(tableOid, null);
  root.total_table_pages = rel.pages;
  const indexExprCost = new QualCost();
  // Determine eval cost of the index expressions, if any.  We need to
  // charge twice that amount for each tuple comparison that happens during
  // the sort, since tuplesort.c will have to re-evaluate the index
  // expressions each time.  (XXX that's pretty inefficient...)
  cost_qual_eval(indexExprCost, indexInfo.indexprs, root);
  comparisonCost = 2 * (indexExprCost.startup + indexExprCost.per_tuple);
  // Estimate the cost of seq scan + sort
  seqScanPath = create_seqscan_path(root, rel, null, 0);
  const seqScanAndSortPath = new Path();
  cost_sort(seqScanAndSortPath, root, null, seqScanPath.disabled_nodes, seqScanPath.total_cost, rel.tuples, rel.reltarget.width, comparisonCost, maintenance_work_mem, -1);
  // Estimate the cost of index scan
  indexScanPath = create_index_path(root, indexInfo, null, null, null, null, ForwardScanDirection, false, null, 1, false);
  return seqScanAndSortPath.total_cost < indexScanPath.total_cost;
}

/**
 * plan_create_index_workers
 *   Use the planner to decide how many parallel worker processes
 *   CREATE INDEX should request for use
 *
 * tableOid is the table on which the index is to be built.  indexOid is the
 * OID of an index to be created or reindexed (which must be an index with
 * support for parallel builds - currently btree, GIN, or BRIN).
 *
 * Return value is the number of parallel worker processes to request.  It
 * may be unsafe to proceed if this is 0.  Note that this does not include the
 * leader participating as a worker (value is always a number of parallel
 * worker processes).
 *
 * Note: caller had better already hold some type of lock on the table and
 * index.
 */
export function plan_create_index_workers(tableOid: Oid, indexOid: Oid): number {
  let root: PlannerInfo = null;
  let query: Query = null;
  let glob: PlannerGlobal = null;
  let rte: RangeTblEntry = null;
  let heap: RelationData = null;
  let index: RelationData = null;
  let rel: RelOptInfo = null;
  let parallel_workers: number = 0;
  let heap_blocks = [0];
  let reltuples = [0];
  let allvisfrac = [0];
  done: {
    // We don't allow performing parallel operation in standalone backend or
    // when parallelism is disabled.
    if (!IsUnderPostmaster || max_parallel_maintenance_workers === 0) {
      return 0;
    }
    // Set up largely-dummy planner state
    query = makeNode(Query, T_Query);
    query.commandType = CMD_SELECT;
    glob = makeNode(PlannerGlobal, T_PlannerGlobal);
    root = makeNode(PlannerInfo, T_PlannerInfo);
    root.parse = query;
    root.glob = glob;
    root.query_level = 1;
    root.planner_cxt = CurrentMemoryContext;
    root.wt_param_id = -1;
    root.join_domains = list_make1_impl(T_List, list_make_ptr_cell(makeNode(JoinDomain, T_JoinDomain)));
    // Build a minimal RTE.
    //
    // Mark the RTE with inh = true.  This is a kludge to prevent
    // get_relation_info() from fetching index info, which is necessary
    // because it does not expect that any IndexOptInfo is currently
    // undergoing REINDEX.
    rte = makeNode(RangeTblEntry, T_RangeTblEntry);
    rte.rtekind = RTE_RELATION;
    rte.relid = tableOid;
    rte.relkind = RELKIND_RELATION; // Don't be too picky.
    rte.rellockmode = AccessShareLock;
    rte.lateral = false;
    rte.inh = true;
    rte.inFromCl = true;
    query.rtable = list_make1_impl(T_List, list_make_ptr_cell(rte));
    addRTEPermissionInfo(query.rteperminfos$, rte);
    // Set up RTE/RelOptInfo arrays
    setup_simple_rel_arrays(root);
    // Build RelOptInfo
    rel = build_simple_rel(root, 1, null);
    // Rels are assumed already locked by the caller
    heap = table_open(tableOid, NoLock);
    index = index_open(indexOid, NoLock);
    // Determine if it's safe to proceed.
    //
    // Currently, parallel workers can't access the leader's temporary tables.
    // Furthermore, any index predicate or index expressions must be parallel
    // safe.
    if (heap.rd_rel.relpersistence === RELPERSISTENCE_TEMP || !is_parallel_safe(root, RelationGetIndexExpressions(index) as any as Node) || !is_parallel_safe(root, RelationGetIndexPredicate(index) as any as Node)) {
      parallel_workers = 0;
      break done;
    }
    // If parallel_workers storage parameter is set for the table, accept that
    // as the number of parallel worker processes to launch (though still cap
    // at max_parallel_maintenance_workers).  Note that we deliberately do not
    // consider any other factor when parallel_workers is set. (e.g., memory
    // use by workers.)
    if (rel.rel_parallel_workers !== -1) {
      parallel_workers = rel.rel_parallel_workers < max_parallel_maintenance_workers ? rel.rel_parallel_workers : max_parallel_maintenance_workers;
      break done;
    }
    // Estimate heap relation size ourselves, since rel->pages cannot be
    // trusted (heap RTE was marked as inheritance parent)
    estimate_rel_size(heap, null, heap_blocks, reltuples, allvisfrac);
    // Determine number of workers to scan the heap relation using generic
    // model
    parallel_workers = compute_parallel_worker(rel, heap_blocks[0], -1, max_parallel_maintenance_workers);
    // Cap workers based on available maintenance_work_mem as needed.
    //
    // Note that each tuplesort participant receives an even share of the
    // total maintenance_work_mem budget.  Aim to leave participants
    // (including the leader as a participant) with no less than 32MB of
    // memory.  This leaves cases where maintenance_work_mem is set to 64MB
    // immediately past the threshold of being capable of launching a single
    // parallel worker to sort.
    while (parallel_workers > 0 && Math.trunc(maintenance_work_mem / (parallel_workers + 1)) < 32768) {
      parallel_workers--;
    }
  }
  index_close(index, NoLock);
  table_close(heap, NoLock);
  return parallel_workers;
}

/**
 * add_paths_to_grouping_rel
 *
 * Add non-partial paths to grouping relation.
 */
export function add_paths_to_grouping_rel(root: PlannerInfo, input_rel: RelOptInfo, grouped_rel: RelOptInfo, partially_grouped_rel: RelOptInfo, agg_costs: AggClauseCosts, gd: grouping_sets_data, extra: GroupPathExtraData): void {
  const parse: Query = root.parse;
  const cheapest_path: Path = input_rel.cheapest_total_path;
  let cheapest_partially_grouped_path: Path = null;
  let lc: ListCell = null;
  const can_hash: boolean = (extra.flags & GROUPING_CAN_USE_HASH) !== 0;
  const can_sort: boolean = (extra.flags & GROUPING_CAN_USE_SORT) !== 0;
  const havingQual: List = extra.havingQual as any as List;
  const agg_final_costs: AggClauseCosts = extra.agg_final_costs;
  let dNumGroups: number = 0;
  let dNumFinalGroups: number = 0;
  // Estimate number of groups for non-split aggregation.
  dNumGroups = get_number_of_groups(root, cheapest_path.rows, gd, extra.targetList);
  if (partially_grouped_rel !== null && partially_grouped_rel.pathlist !== null) {
    cheapest_partially_grouped_path = partially_grouped_rel.cheapest_total_path;
    // Estimate number of groups for final phase of partial aggregation.
    dNumFinalGroups = get_number_of_groups(root, cheapest_partially_grouped_path.rows, gd, extra.targetList);
  }
  if (can_sort) {
    // Use any available suitably-sorted path as input, and also consider
    // sorting the cheapest-total path and incremental sort on any paths
    // with presorted keys.
    for (let lc__state = { l: input_rel.pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      let lc2: ListCell = null;
      let path: Path = lc.ptr_value;
      const path_save: Path = path;
      let pathkey_orderings: List = null;
      // generate alternative group orderings that might be useful
      pathkey_orderings = get_useful_group_keys_orderings(root, path);
      for (let lc2__state = { l: pathkey_orderings, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        const info: GroupByOrdering = lc2.ptr_value;
        // restore the path (we replace it in the loop)
        path = path_save;
        path = make_ordered_path(root, grouped_rel, path, cheapest_path, info.pathkeys, -1);
        if (path === null) {
          continue;
        }
        // Now decide what to stick atop it
        if (parse.groupingSets) {
          consider_groupingsets_paths(root, grouped_rel, path, true, can_hash, gd, agg_costs, dNumGroups);
        } else if (parse.hasAggs) {
          // We have aggregation, possibly with plain GROUP BY. Make
          // an AggPath.
          add_path(grouped_rel, create_agg_path(root, grouped_rel, path, grouped_rel.reltarget, (parse.groupClause ? AGG_SORTED : AGG_PLAIN) >>> 0, AGGSPLIT_SIMPLE, info.clauses, havingQual, agg_costs, dNumGroups));
        } else if (parse.groupClause) {
          // We have GROUP BY without aggregation or grouping sets.
          // Make a GroupPath.
          add_path(grouped_rel, create_group_path(root, grouped_rel, path, info.clauses, havingQual, dNumGroups));
        } else {
          // Other cases should have been handled above
        }
      }
    }
    // Instead of operating directly on the input relation, we can
    // consider finalizing a partially aggregated path.
    if (partially_grouped_rel !== null) {
      for (let lc__state = { l: partially_grouped_rel.pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        let lc2: ListCell = null;
        let path: Path = lc.ptr_value;
        const path_save: Path = path;
        let pathkey_orderings: List = null;
        // generate alternative group orderings that might be useful
        pathkey_orderings = get_useful_group_keys_orderings(root, path);
        // process all potentially interesting grouping reorderings
        for (let lc2__state = { l: pathkey_orderings, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
          const info: GroupByOrdering = lc2.ptr_value;
          // restore the path (we replace it in the loop)
          path = path_save;
          path = make_ordered_path(root, grouped_rel, path, cheapest_partially_grouped_path, info.pathkeys, -1);
          if (path === null) {
            continue;
          }
          if (parse.hasAggs) {
            add_path(grouped_rel, create_agg_path(root, grouped_rel, path, grouped_rel.reltarget, (parse.groupClause ? AGG_SORTED : AGG_PLAIN) >>> 0, AGGSPLIT_FINAL_DESERIAL, info.clauses, havingQual, agg_final_costs, dNumFinalGroups));
          } else {
            add_path(grouped_rel, create_group_path(root, grouped_rel, path, info.clauses, havingQual, dNumFinalGroups));
          }
        }
      }
    }
  }
  if (can_hash) {
    if (parse.groupingSets) {
      // Try for a hash-only groupingsets path over unsorted input.
      consider_groupingsets_paths(root, grouped_rel, cheapest_path, false, true, gd, agg_costs, dNumGroups);
    } else {
      // Generate a HashAgg Path.  We just need an Agg over the
      // cheapest-total input path, since input order won't matter.
      add_path(grouped_rel, create_agg_path(root, grouped_rel, cheapest_path, grouped_rel.reltarget, AGG_HASHED, AGGSPLIT_SIMPLE, root.processed_groupClause, havingQual, agg_costs, dNumGroups));
    }
    // Generate a Finalize HashAgg Path atop of the cheapest partially
    // grouped path, assuming there is one
    if (partially_grouped_rel !== null && partially_grouped_rel.pathlist !== null) {
      add_path(grouped_rel, create_agg_path(root, grouped_rel, cheapest_partially_grouped_path, grouped_rel.reltarget, AGG_HASHED, AGGSPLIT_FINAL_DESERIAL, root.processed_groupClause, havingQual, agg_final_costs, dNumFinalGroups));
    }
  }
  // When partitionwise aggregate is used, we might have fully aggregated
  // paths in the partial pathlist, because add_paths_to_append_rel() will
  // consider a path for grouped_rel consisting of a Parallel Append of
  // non-partial paths from each child.
  if (grouped_rel.partial_pathlist !== null) {
    gather_grouping_paths(root, grouped_rel);
  }
}

/**
 * create_partial_grouping_paths
 *
 * Create a new upper relation representing the result of partial aggregation
 * and populate it with appropriate paths.  Note that we don't finalize the
 * lists of paths here, so the caller can add additional partial or non-partial
 * paths and must afterward call gather_grouping_paths and set_cheapest on
 * the returned upper relation.
 *
 * All paths for this new upper relation -- both partial and non-partial --
 * have been partially aggregated but require a subsequent FinalizeAggregate
 * step.
 *
 * NB: This function is allowed to return NULL if it determines that there is
 * no real need to create a new RelOptInfo.
 */
export function create_partial_grouping_paths(root: PlannerInfo, grouped_rel: RelOptInfo, input_rel: RelOptInfo, gd: grouping_sets_data, extra: GroupPathExtraData, force_rel_creation: boolean): RelOptInfo {
  const parse: Query = root.parse;
  let partially_grouped_rel: RelOptInfo = null;
  let eager_agg_rel: RelOptInfo = null;
  const agg_partial_costs: AggClauseCosts = extra.agg_partial_costs;
  const agg_final_costs: AggClauseCosts = extra.agg_final_costs;
  let cheapest_partial_path: Path = null;
  let cheapest_total_path: Path = null;
  let dNumPartialGroups: number = 0;
  let dNumPartialPartialGroups: number = 0;
  let lc: ListCell = null;
  const can_hash: boolean = (extra.flags & GROUPING_CAN_USE_HASH) !== 0;
  const can_sort: boolean = (extra.flags & GROUPING_CAN_USE_SORT) !== 0;
  // Check whether any partially aggregated paths have been generated
  // through eager aggregation.
  if (input_rel.grouped_rel !== null && !is_dummy_rel(input_rel.grouped_rel) && input_rel.grouped_rel.pathlist !== null) {
    eager_agg_rel = input_rel.grouped_rel;
  }
  // Consider whether we should generate partially aggregated non-partial
  // paths.  We can only do this if we have a non-partial path, and only if
  // the parent of the input rel is performing partial partitionwise
  // aggregation.  (Note that extra->patype is the type of partitionwise
  // aggregation being used at the parent level, not this level.)
  if (input_rel.pathlist !== null && extra.patype === PARTITIONWISE_AGGREGATE_PARTIAL) {
    cheapest_total_path = input_rel.cheapest_total_path;
  }
  // If parallelism is possible for grouped_rel, then we should consider
  // generating partially-grouped partial paths.  However, if the input rel
  // has no partial paths, then we can't.
  if (grouped_rel.consider_parallel && input_rel.partial_pathlist !== null) {
    cheapest_partial_path = list_nth_cell(input_rel.partial_pathlist, 0).ptr_value;
  }
  // If we can't partially aggregate partial paths, and we can't partially
  // aggregate non-partial paths, and no partially aggregated paths were
  // generated by eager aggregation, then don't bother creating the new
  // RelOptInfo at all, unless the caller specified force_rel_creation.
  if (cheapest_total_path === null && cheapest_partial_path === null && eager_agg_rel === null && !force_rel_creation) {
    return null;
  }
  // Build a new upper relation to represent the result of partially
  // aggregating the rows from the input relation.
  partially_grouped_rel = fetch_upper_rel(root, UPPERREL_PARTIAL_GROUP_AGG, grouped_rel.relids);
  partially_grouped_rel.consider_parallel = grouped_rel.consider_parallel;
  partially_grouped_rel.pgs_mask = grouped_rel.pgs_mask;
  partially_grouped_rel.reloptkind = grouped_rel.reloptkind;
  partially_grouped_rel.serverid = grouped_rel.serverid;
  partially_grouped_rel.userid = grouped_rel.userid;
  partially_grouped_rel.useridiscurrent = grouped_rel.useridiscurrent;
  partially_grouped_rel.fdwroutine = grouped_rel.fdwroutine;
  // Build target list for partial aggregate paths.  These paths cannot just
  // emit the same tlist as regular aggregate paths, because (1) we must
  // include Vars and Aggrefs needed in HAVING, which might not appear in
  // the result tlist, and (2) the Aggrefs must be set in partial mode.
  partially_grouped_rel.reltarget = make_partial_grouping_target(root, grouped_rel.reltarget, extra.havingQual);
  if (!extra.partial_costs_set) {
    // Collect statistics about aggregates for estimating costs of
    // performing aggregation in parallel.
    agg_partial_costs.$zero();
    agg_final_costs.$zero();
    if (parse.hasAggs) {
      // partial phase
      get_agg_clause_costs(root, AGGSPLIT_INITIAL_SERIAL, agg_partial_costs);
      // final phase
      get_agg_clause_costs(root, AGGSPLIT_FINAL_DESERIAL, agg_final_costs);
    }
    extra.partial_costs_set = true;
  }
  // Estimate number of partial groups.
  if (cheapest_total_path !== null) {
    dNumPartialGroups = get_number_of_groups(root, cheapest_total_path.rows, gd, extra.targetList);
  }
  if (cheapest_partial_path !== null) {
    dNumPartialPartialGroups = get_number_of_groups(root, cheapest_partial_path.rows, gd, extra.targetList);
  }
  if (can_sort && cheapest_total_path !== null) {
    // This should have been checked previously
    // Use any available suitably-sorted path as input, and also consider
    // sorting the cheapest partial path.
    for (let lc__state = { l: input_rel.pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      let lc2: ListCell = null;
      let path: Path = lc.ptr_value;
      const path_save: Path = path;
      let pathkey_orderings: List = null;
      // generate alternative group orderings that might be useful
      pathkey_orderings = get_useful_group_keys_orderings(root, path);
      // process all potentially interesting grouping reorderings
      for (let lc2__state = { l: pathkey_orderings, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        const info: GroupByOrdering = lc2.ptr_value;
        // restore the path (we replace it in the loop)
        path = path_save;
        path = make_ordered_path(root, partially_grouped_rel, path, cheapest_total_path, info.pathkeys, -1);
        if (path === null) {
          continue;
        }
        if (parse.hasAggs) {
          add_path(partially_grouped_rel, create_agg_path(root, partially_grouped_rel, path, partially_grouped_rel.reltarget, (parse.groupClause ? AGG_SORTED : AGG_PLAIN) >>> 0, AGGSPLIT_INITIAL_SERIAL, info.clauses, null, agg_partial_costs, dNumPartialGroups));
        } else {
          add_path(partially_grouped_rel, create_group_path(root, partially_grouped_rel, path, info.clauses, null, dNumPartialGroups));
        }
      }
    }
  }
  if (can_sort && cheapest_partial_path !== null) {
    // Similar to above logic, but for partial paths.
    for (let lc__state = { l: input_rel.partial_pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      let lc2: ListCell = null;
      let path: Path = lc.ptr_value;
      const path_save: Path = path;
      let pathkey_orderings: List = null;
      // generate alternative group orderings that might be useful
      pathkey_orderings = get_useful_group_keys_orderings(root, path);
      // process all potentially interesting grouping reorderings
      for (let lc2__state = { l: pathkey_orderings, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        const info: GroupByOrdering = lc2.ptr_value;
        // restore the path (we replace it in the loop)
        path = path_save;
        path = make_ordered_path(root, partially_grouped_rel, path, cheapest_partial_path, info.pathkeys, -1);
        if (path === null) {
          continue;
        }
        if (parse.hasAggs) {
          add_partial_path(partially_grouped_rel, create_agg_path(root, partially_grouped_rel, path, partially_grouped_rel.reltarget, (parse.groupClause ? AGG_SORTED : AGG_PLAIN) >>> 0, AGGSPLIT_INITIAL_SERIAL, info.clauses, null, agg_partial_costs, dNumPartialPartialGroups));
        } else {
          add_partial_path(partially_grouped_rel, create_group_path(root, partially_grouped_rel, path, info.clauses, null, dNumPartialPartialGroups));
        }
      }
    }
  }
  // Add a partially-grouped HashAgg Path where possible
  if (can_hash && cheapest_total_path !== null) {
    // Checked above
    add_path(partially_grouped_rel, create_agg_path(root, partially_grouped_rel, cheapest_total_path, partially_grouped_rel.reltarget, AGG_HASHED, AGGSPLIT_INITIAL_SERIAL, root.processed_groupClause, null, agg_partial_costs, dNumPartialGroups));
  }
  // Now add a partially-grouped HashAgg partial Path where possible
  if (can_hash && cheapest_partial_path !== null) {
    add_partial_path(partially_grouped_rel, create_agg_path(root, partially_grouped_rel, cheapest_partial_path, partially_grouped_rel.reltarget, AGG_HASHED, AGGSPLIT_INITIAL_SERIAL, root.processed_groupClause, null, agg_partial_costs, dNumPartialPartialGroups));
  }
  // Add any partially aggregated paths generated by eager aggregation to
  // the new upper relation after applying projection steps as needed.
  if (eager_agg_rel) {
    // Add the paths
    for (let lc__state = { l: eager_agg_rel.pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      let path: Path = lc.ptr_value;
      // Shouldn't have any parameterized paths anymore
      path = create_projection_path(root, partially_grouped_rel, path, partially_grouped_rel.reltarget);
      add_path(partially_grouped_rel, path);
    }
    // Likewise add the partial paths, but only if parallelism is possible
    // for partially_grouped_rel.
    if (partially_grouped_rel.consider_parallel) {
      for (let lc__state = { l: eager_agg_rel.partial_pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        let path: Path = lc.ptr_value;
        // Shouldn't have any parameterized paths anymore
        path = create_projection_path(root, partially_grouped_rel, path, partially_grouped_rel.reltarget);
        add_partial_path(partially_grouped_rel, path);
      }
    }
  }
  // If there is an FDW that's responsible for all baserels of the query,
  // let it consider adding partially grouped ForeignPaths.
  if (partially_grouped_rel.fdwroutine !== null && partially_grouped_rel.fdwroutine.GetForeignUpperPaths !== null) {
    const fdwroutine: FdwRoutine = partially_grouped_rel.fdwroutine;
    fdwroutine.GetForeignUpperPaths(root, UPPERREL_PARTIAL_GROUP_AGG, input_rel, partially_grouped_rel, extra);
  }
  return partially_grouped_rel;
}

/**
 * make_ordered_path
 *   Return a path ordered by 'pathkeys' based on the given 'path'.  May
 *   return NULL if it doesn't make sense to generate an ordered path in
 *   this case.
 */
export function make_ordered_path(root: PlannerInfo, rel: RelOptInfo, path: Path, cheapest_path: Path, pathkeys: List, limit_tuples: number): Path {
  let is_sorted: boolean = false;
  const presorted_keys = [0];
  is_sorted = pathkeys_count_contained_in(pathkeys, path.pathkeys, presorted_keys);
  if (!is_sorted) {
    // Try at least sorting the cheapest path and also try incrementally
    // sorting any path which is partially sorted already (no need to deal
    // with paths which have presorted keys when incremental sort is
    // disabled unless it's the cheapest input path).
    if (path !== cheapest_path && (presorted_keys[0] === 0 || !enable_incremental_sort)) {
      return null;
    }
    // We've no need to consider both a sort and incremental sort. We'll
    // just do a sort if there are no presorted keys and an incremental
    // sort when there are presorted keys.
    if (presorted_keys[0] === 0 || !enable_incremental_sort) {
      path = create_sort_path(root, rel, path, pathkeys, limit_tuples);
    } else {
      path = create_incremental_sort_path(root, rel, path, pathkeys, presorted_keys[0], limit_tuples);
    }
  }
  return path;
}

/**
 * Generate Gather and Gather Merge paths for a grouping relation or partial
 * grouping relation.
 *
 * generate_useful_gather_paths does most of the work, but we also consider a
 * special case: we could try sorting the data by the group_pathkeys and then
 * applying Gather Merge.
 *
 * NB: This function shouldn't be used for anything other than a grouped or
 * partially grouped relation not only because of the fact that it explicitly
 * references group_pathkeys but we pass "true" as the third argument to
 * generate_useful_gather_paths().
 */
export function gather_grouping_paths(root: PlannerInfo, rel: RelOptInfo): void {
  let lc: ListCell = null;
  let cheapest_partial_path: Path = null;
  let groupby_pathkeys: List = null;
  // This occurs after any partial aggregation has taken place, so trim off
  // any pathkeys added for ORDER BY / DISTINCT aggregates.
  if (list_length(root.group_pathkeys) > root.num_groupby_pathkeys) {
    groupby_pathkeys = list_copy_head(root.group_pathkeys, root.num_groupby_pathkeys);
  } else {
    groupby_pathkeys = root.group_pathkeys;
  }
  // Try Gather for unordered paths and Gather Merge for ordered ones.
  generate_useful_gather_paths(root, rel, true);
  cheapest_partial_path = list_nth_cell(rel.partial_pathlist, 0).ptr_value;
  // XXX Shouldn't this also consider the group-key-reordering?
  for (let lc__state = { l: rel.partial_pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let path: Path = lc.ptr_value;
    let is_sorted: boolean = false;
    const presorted_keys = [0];
    const total_groups = [0];
    is_sorted = pathkeys_count_contained_in(groupby_pathkeys, path.pathkeys, presorted_keys);
    if (is_sorted) {
      continue;
    }
    // Try at least sorting the cheapest path and also try incrementally
    // sorting any path which is partially sorted already (no need to deal
    // with paths which have presorted keys when incremental sort is
    // disabled unless it's the cheapest input path).
    if (path !== cheapest_partial_path && (presorted_keys[0] === 0 || !enable_incremental_sort)) {
      continue;
    }
    // We've no need to consider both a sort and incremental sort. We'll
    // just do a sort if there are no presorted keys and an incremental
    // sort when there are presorted keys.
    if (presorted_keys[0] === 0 || !enable_incremental_sort) {
      path = create_sort_path(root, rel, path, groupby_pathkeys, -1);
    } else {
      path = create_incremental_sort_path(root, rel, path, groupby_pathkeys, presorted_keys[0], -1);
    }
    total_groups[0] = compute_gather_rows(path);
    path = create_gather_merge_path(root, rel, path, rel.reltarget, groupby_pathkeys, null, total_groups);
    add_path(rel, path);
  }
}

/**
 * can_partial_agg
 *
 * Determines whether or not partial grouping and/or aggregation is possible.
 * Returns true when possible, false otherwise.
 */
export function can_partial_agg(root: PlannerInfo): boolean {
  const parse: Query = root.parse;
  if (!parse.hasAggs && parse.groupClause === null) {
    // We don't know how to do parallel aggregation unless we have either
    // some aggregates or a grouping clause.
    return false;
  } else if (parse.groupingSets) {
    // We don't know how to do grouping sets in parallel.
    return false;
  } else if (root.hasNonPartialAggs || root.hasNonSerialAggs) {
    // Insufficient support for partial mode.
    return false;
  }
  // Everything looks good.
  return true;
}

/**
 * apply_scanjoin_target_to_paths
 *
 * Adjust the final scan/join relation, and recursively all of its children,
 * to generate the final scan/join target.  It would be more correct to model
 * this as a separate planning step with a new RelOptInfo at the toplevel and
 * for each child relation, but doing it this way is noticeably cheaper.
 * Maybe that problem can be solved at some point, but for now we do this.
 *
 * If tlist_same_exprs is true, then the scan/join target to be applied has
 * the same expressions as the existing reltarget, so we need only insert the
 * appropriate sortgroupref information.  By avoiding the creation of
 * projection paths we save effort both immediately and at plan creation time.
 */
export function apply_scanjoin_target_to_paths(root: PlannerInfo, rel: RelOptInfo, scanjoin_targets: List, scanjoin_targets_contain_srfs: List, scanjoin_target_parallel_safe: boolean, tlist_same_exprs: boolean): void {
  const rel_is_partitioned: boolean = rel.part_scheme !== null && rel.boundinfo !== null && rel.nparts > 0 && rel.part_rels !== null && !is_dummy_rel(rel);
  let scanjoin_target: PathTarget = null;
  let lc: ListCell = null;
  // This recurses, so be paranoid.
  check_stack_depth();
  // If the rel only has Append and MergeAppend paths, we want to drop its
  // existing paths and generate new ones.  This function would still be
  // correct if we kept the existing paths: we'd modify them to generate the
  // correct target above the partitioning Append, and then they'd compete
  // on cost with paths generating the target below the Append.  However, in
  // our current cost model the latter way is always the same or cheaper
  // cost, so modifying the existing paths would just be useless work.
  // Moreover, when the cost is the same, varying roundoff errors might
  // sometimes allow an existing path to be picked, resulting in undesirable
  // cross-platform plan variations.  So we drop old paths and thereby force
  // the work to be done below the Append.
  //
  // However, there are several cases when this optimization is not safe. If
  // the rel isn't partitioned, then none of the paths will be Append or
  // MergeAppend paths, so we should definitely not do this. If it is
  // partitioned but is a joinrel, it may have Append and MergeAppend paths,
  // but it can also have join paths that we can't afford to discard.
  //
  // Some care is needed, because we have to allow
  // generate_useful_gather_paths to see the old partial paths in the next
  // stanza.  Hence, zap the main pathlist here, then allow
  // generate_useful_gather_paths to add path(s) to the main list, and
  // finally zap the partial pathlist.
  if (rel_is_partitioned && (rel.reloptkind === RELOPT_BASEREL || rel.reloptkind === RELOPT_OTHER_MEMBER_REL)) {
    rel.pathlist = null;
  }
  // If the scan/join target is not parallel-safe, partial paths cannot
  // generate it.
  if (!scanjoin_target_parallel_safe) {
    // Since we can't generate the final scan/join target in parallel
    // workers, this is our last opportunity to use any partial paths that
    // exist; so build Gather path(s) that use them and emit whatever the
    // current reltarget is.  We don't do this in the case where the
    // target is parallel-safe, since we will be able to generate superior
    // paths by doing it after the final scan/join target has been
    // applied.
    generate_useful_gather_paths(root, rel, false);
    // Can't use parallel query above this level.
    rel.partial_pathlist = null;
    rel.consider_parallel = false;
  }
  // Finish dropping old paths for a partitioned rel, per comment above
  if (rel_is_partitioned && (rel.reloptkind === RELOPT_BASEREL || rel.reloptkind === RELOPT_OTHER_MEMBER_REL)) {
    rel.partial_pathlist = null;
  }
  // Extract SRF-free scan/join target.
  scanjoin_target = list_nth_cell(scanjoin_targets, 0).ptr_value;
  // Apply the SRF-free scan/join target to each existing path.
  //
  // If the tlist exprs are the same, we can just inject the sortgroupref
  // information into the existing pathtargets.  Otherwise, replace each
  // path with a projection path that generates the SRF-free scan/join
  // target.  This can't change the ordering of paths within rel->pathlist,
  // so we just modify the list in place.
  for (let lc__state = { l: rel.pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const subpath: Path = lc.ptr_value;
    // Shouldn't have any parameterized paths anymore
    if (tlist_same_exprs) {
      subpath.pathtarget.sortgrouprefs = scanjoin_target.sortgrouprefs;
    } else {
      let newpath: Path = null;
      newpath = create_projection_path(root, rel, subpath, scanjoin_target);
      lc.ptr_value = newpath;
    }
  }
  // Likewise adjust the targets for any partial paths.
  for (let lc__state = { l: rel.partial_pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const subpath: Path = lc.ptr_value;
    // Shouldn't have any parameterized paths anymore
    if (tlist_same_exprs) {
      subpath.pathtarget.sortgrouprefs = scanjoin_target.sortgrouprefs;
    } else {
      let newpath: Path = null;
      newpath = create_projection_path(root, rel, subpath, scanjoin_target);
      lc.ptr_value = newpath;
    }
  }
  // Now, if final scan/join target contains SRFs, insert ProjectSetPath(s)
  // atop each existing path.  (Note that this function doesn't look at the
  // cheapest-path fields, which is a good thing because they're bogus right
  // now.)
  if (root.parse.hasTargetSRFs) {
    adjust_paths_for_srfs(root, rel, scanjoin_targets, scanjoin_targets_contain_srfs);
  }
  // Update the rel's target to be the final (with SRFs) scan/join target.
  // This now matches the actual output of all the paths, and we might get
  // confused in createplan.c if they don't agree.  We must do this now so
  // that any append paths made in the next part will use the correct
  // pathtarget (cf. create_append_path).
  //
  // Note that this is also necessary if GetForeignUpperPaths() gets called
  // on the final scan/join relation or on any of its children, since the
  // FDW might look at the rel's target to create ForeignPaths.
  rel.reltarget = list_last_cell(scanjoin_targets).ptr_value;
  // If the relation is partitioned, recursively apply the scan/join target
  // to all partitions, and generate brand-new Append paths in which the
  // scan/join target is computed below the Append rather than above it.
  // Since Append is not projection-capable, that might save a separate
  // Result node, and it also is important for partitionwise aggregate.
  if (rel_is_partitioned) {
    let live_children: List = null;
    let i: number = 0;
    // Adjust each partition.
    i = -1;
    while ((i = bms_next_member(rel.live_parts, i)) >= 0) {
      const child_rel: RelOptInfo = rel.part_rels[i];
      let appinfos: Arr<AppendRelInfo> = null;
      const nappinfos = [0];
      let child_scanjoin_targets: List = null;
      // Dummy children can be ignored.
      if (is_dummy_rel(child_rel)) {
        continue;
      }
      // Translate scan/join targets for this child.
      appinfos = find_appinfos_by_relids(root, child_rel.relids, nappinfos);
      for (let lc__state = { l: scanjoin_targets, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        let target: PathTarget = lc.ptr_value;
        target = copy_pathtarget(target);
        target.exprs = adjust_appendrel_attrs(root, target.exprs as any as Node, nappinfos[0], appinfos) as any as List;
        child_scanjoin_targets = lappend(child_scanjoin_targets, target);
      }
      pfree(appinfos);
      // Recursion does the real work.
      apply_scanjoin_target_to_paths(root, child_rel, child_scanjoin_targets, scanjoin_targets_contain_srfs, scanjoin_target_parallel_safe, tlist_same_exprs);
      // Save non-dummy children for Append paths.
      if (!is_dummy_rel(child_rel)) {
        live_children = lappend(live_children, child_rel);
      }
    }
    // Build new paths for this relation by appending child paths.
    add_paths_to_append_rel(root, rel, live_children);
  }
  // Consider generating Gather or Gather Merge paths.  We must only do this
  // if the relation is parallel safe, and we don't do it for child rels to
  // avoid creating multiple Gather nodes within the same plan. We must do
  // this after all paths have been generated and before set_cheapest, since
  // one of the generated paths may turn out to be the cheapest one.
  if (rel.consider_parallel && !(rel.reloptkind === RELOPT_OTHER_MEMBER_REL || rel.reloptkind === RELOPT_OTHER_JOINREL || rel.reloptkind === RELOPT_OTHER_UPPER_REL)) {
    generate_useful_gather_paths(root, rel, false);
  }
  // Reassess which paths are the cheapest, now that we've potentially added
  // new Gather (or Gather Merge) and/or Append (or MergeAppend) paths to
  // this relation.
  set_cheapest(rel);
}

/**
 * create_partitionwise_grouping_paths
 *
 * If the partition keys of input relation are part of the GROUP BY clause, all
 * the rows belonging to a given group come from a single partition.  This
 * allows aggregation/grouping over a partitioned relation to be broken down
 * into aggregation/grouping on each partition.  This should be no worse, and
 * often better, than the normal approach.
 *
 * However, if the GROUP BY clause does not contain all the partition keys,
 * rows from a given group may be spread across multiple partitions. In that
 * case, we perform partial aggregation for each group, append the results,
 * and then finalize aggregation.  This is less certain to win than the
 * previous case.  It may win if the PartialAggregate stage greatly reduces
 * the number of groups, because fewer rows will pass through the Append node.
 * It may lose if we have lots of small groups.
 */
export function create_partitionwise_grouping_paths(root: PlannerInfo, input_rel: RelOptInfo, grouped_rel: RelOptInfo, partially_grouped_rel: RelOptInfo, agg_costs: AggClauseCosts, gd: grouping_sets_data, patype: PartitionwiseAggregateType, extra: GroupPathExtraData): void {
  let grouped_live_children: List = null;
  let partially_grouped_live_children: List = null;
  const target: PathTarget = grouped_rel.reltarget;
  let partial_grouping_valid: boolean = true;
  let i: number = 0;
  // Add paths for partitionwise aggregation/grouping.
  i = -1;
  while ((i = bms_next_member(input_rel.live_parts, i)) >= 0) {
    const child_input_rel: RelOptInfo = input_rel.part_rels[i];
    let child_target: PathTarget = null;
    let appinfos: Arr<AppendRelInfo> = null;
    const nappinfos = [0];
    let child_grouped_rel: RelOptInfo = null;
    const child_partially_grouped_rel = [null] as Arr<RelOptInfo>;
    // Dummy children can be ignored.
    if (is_dummy_rel(child_input_rel)) {
      continue;
    }
    child_target = copy_pathtarget(target);
    const child_extra = new GroupPathExtraData();
    // Copy the given "extra" structure as is and then override the
    // members specific to this child.
    child_extra.$set(extra);
    appinfos = find_appinfos_by_relids(root, child_input_rel.relids, nappinfos);
    child_target.exprs = adjust_appendrel_attrs(root, target.exprs as any as Node, nappinfos[0], appinfos) as any as List;
    // Translate havingQual and targetList.
    child_extra.havingQual = adjust_appendrel_attrs(root, extra.havingQual, nappinfos[0], appinfos);
    child_extra.targetList = adjust_appendrel_attrs(root, extra.targetList as any as Node, nappinfos[0], appinfos) as any as List;
    // extra->patype was the value computed for our parent rel; patype is
    // the value for this relation.  For the child, our value is its
    // parent rel's value.
    child_extra.patype = patype;
    // Create grouping relation to hold fully aggregated grouping and/or
    // aggregation paths for the child.
    child_grouped_rel = make_grouping_rel(root, child_input_rel, child_target, extra.target_parallel_safe, child_extra.havingQual);
    // Create grouping paths for this child relation.
    create_ordinary_grouping_paths(root, child_input_rel, child_grouped_rel, agg_costs, gd, child_extra, child_partially_grouped_rel);
    if (child_partially_grouped_rel[0]) {
      partially_grouped_live_children = lappend(partially_grouped_live_children, child_partially_grouped_rel[0]);
    } else {
      partial_grouping_valid = false;
    }
    if (patype === PARTITIONWISE_AGGREGATE_FULL) {
      set_cheapest(child_grouped_rel);
      grouped_live_children = lappend(grouped_live_children, child_grouped_rel);
    }
    pfree(appinfos);
  }
  // Try to create append paths for partially grouped children. For full
  // partitionwise aggregation, we might have paths in the partial_pathlist
  // if parallel aggregation is possible.  For partial partitionwise
  // aggregation, we may have paths in both pathlist and partial_pathlist.
  //
  // NB: We must have a partially grouped path for every child in order to
  // generate a partially grouped path for this relation.
  if (partially_grouped_rel !== null && partial_grouping_valid) {
    add_paths_to_append_rel(root, partially_grouped_rel, partially_grouped_live_children);
  }
  // If possible, create append paths for fully grouped children.
  if (patype === PARTITIONWISE_AGGREGATE_FULL) {
    add_paths_to_append_rel(root, grouped_rel, grouped_live_children);
  }
}

/**
 * group_by_has_partkey
 *
 * Returns true if all the partition keys of the given relation are part of
 * the GROUP BY clauses, including having matching collation, false otherwise.
 */
export function group_by_has_partkey(input_rel: RelOptInfo, targetList: List, groupClause: List): boolean {
  const groupexprs: List = get_sortgrouplist_exprs(groupClause, targetList);
  let cnt: number = 0;
  let partnatts: number = 0;
  // Input relation should be partitioned.
  // Rule out early, if there are no partition keys present.
  if (input_rel.partexprs === null) {
    return false;
  }
  partnatts = input_rel.part_scheme.partnatts;
  for (cnt = 0; cnt < partnatts; cnt++) {
    const partexprs: List = input_rel.partexprs[cnt];
    let lc: ListCell = null;
    let found: boolean = false;
    for (let lc__state = { l: partexprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      let lg: ListCell = null;
      const partexpr: Expr = lc.ptr_value;
      const partcoll: Oid = input_rel.part_scheme.partcollation[cnt];
      for (let lg__state = { l: groupexprs, i: 0 } as ForEachState; lg__state.l !== null && lg__state.i < lg__state.l.length ? (lg = ListCell.at(lg__state.l.elements, lg__state.i), 1) : (lg = null, 0); lg__state.i++) {
        let groupexpr: Expr = lg.ptr_value;
        const groupcoll: Oid = exprCollation(groupexpr as any as Node);
        // Note: we can assume there is at most one RelabelType node;
        // eval_const_expressions() will have simplified if more than
        // one.
        if ((groupexpr as any as Node).type === T_RelabelType) {
          groupexpr = (groupexpr as any as RelabelType).arg;
        }
        if (equal(groupexpr, partexpr)) {
          // Reject a match if the grouping collation does not match
          // the partitioning collation.
          if (partcoll !== 0 && groupcoll !== 0 && partcoll !== groupcoll) {
            return false;
          }
          found = true;
          break;
        }
      }
      if (found) {
        break;
      }
    }
    // If none of the partition key expressions match with any of the
    // GROUP BY expression, return false.
    if (!found) {
      return false;
    }
  }
  return true;
}

/**
 * generate_setop_child_grouplist
 *   Build a SortGroupClause list defining the sort/grouping properties
 *   of the child of a set operation.
 *
 * This is similar to generate_setop_grouplist() but differs as the setop
 * child query's targetlist entries may already have a tleSortGroupRef
 * assigned for other purposes, such as GROUP BYs.  Here we keep the
 * SortGroupClause list in the same order as 'op' groupClauses and just adjust
 * the tleSortGroupRef to reference the TargetEntry's 'ressortgroupref'.  If
 * any of the columns in the targetlist don't match to the setop's colTypes
 * then we return an empty list.  This may leave some TLEs with unreferenced
 * ressortgroupref markings, but that's harmless.
 */
export function generate_setop_child_grouplist(op: SetOperationStmt, targetlist: List): List {
  const grouplist: List = copyObjectImpl(op.groupClauses);
  let lg: ListCell = null;
  let lt: ListCell = null;
  let ct: ListCell = null;
  lg = list_head(grouplist);
  ct = list_head(op.colTypes);
  for (let lt__state = { l: targetlist, i: 0 } as ForEachState; lt__state.l !== null && lt__state.i < lt__state.l.length ? (lt = ListCell.at(lt__state.l.elements, lt__state.i), 1) : (lt = null, 0); lt__state.i++) {
    const tle: TargetEntry = lt.ptr_value;
    let sgc: SortGroupClause = null;
    let coltype: Oid = 0;
    // resjunk columns could have sortgrouprefs.  Leave these alone
    if (tle.resjunk) {
      continue;
    }
    // We expect every non-resjunk target to have a SortGroupClause and
    // colTypes.
    sgc = lg.ptr_value;
    coltype = ct.oid_value;
    // reject if target type isn't the same as the setop target type
    if (coltype !== exprType(tle.expr as any as Node)) {
      return null;
    }
    lg = lnext(grouplist, lg);
    ct = lnext(op.colTypes, ct);
    // assign a tleSortGroupRef, or reuse the existing one
    sgc.tleSortGroupRef = assignSortGroupRef(tle, targetlist);
  }
  return grouplist;
}

/**
 * create_unique_paths
 *    Build a new RelOptInfo containing Paths that represent elimination of
 *    distinct rows from the input data.  Distinct-ness is defined according to
 *    the needs of the semijoin represented by sjinfo.  If it is not possible
 *    to identify how to make the data unique, NULL is returned.
 *
 * If used at all, this is likely to be called repeatedly on the same rel,
 * so we cache the result.
 */
export function create_unique_paths(root: PlannerInfo, rel: RelOptInfo, sjinfo: SpecialJoinInfo): RelOptInfo {
  let unique_rel: RelOptInfo = null;
  let sortPathkeys: List = null;
  let groupClause: List = null;
  let oldcontext: MemoryContextData = null;
  // Caller made a mistake if SpecialJoinInfo is the wrong one
  // If result already cached, return it
  if (rel.unique_rel) {
    return rel.unique_rel;
  }
  // If it's not possible to unique-ify, return NULL
  if (!(sjinfo.semi_can_btree || sjinfo.semi_can_hash)) {
    return null;
  }
  // Punt if this is a child relation and we failed to build a unique-ified
  // relation for its parent.  This can happen if all the RHS columns were
  // found to be equated to constants when unique-ifying the parent table,
  // leaving no columns to unique-ify.
  if ((rel.reloptkind === RELOPT_OTHER_MEMBER_REL || rel.reloptkind === RELOPT_OTHER_JOINREL || rel.reloptkind === RELOPT_OTHER_UPPER_REL) && rel.top_parent.unique_rel === null) {
    return null;
  }
  // When called during GEQO join planning, we are in a short-lived memory
  // context.  We must make sure that the unique rel and any subsidiary data
  // structures created for a baserel survive the GEQO cycle, else the
  // baserel is trashed for future GEQO cycles.  On the other hand, when we
  // are creating those for a joinrel during GEQO, we don't want them to
  // clutter the main planning context.  Upshot is that the best solution is
  // to explicitly allocate memory in the same context the given RelOptInfo
  // is in.
  oldcontext = MemoryContextSwitchTo(GetMemoryChunkContext(rel));
  unique_rel = makeNode(RelOptInfo, T_RelOptInfo);
  unique_rel.$set(rel);
  // clear path info
  unique_rel.pathlist = null;
  unique_rel.ppilist = null;
  unique_rel.partial_pathlist = null;
  unique_rel.cheapest_startup_path = null;
  unique_rel.cheapest_total_path = null;
  unique_rel.cheapest_parameterized_paths = null;
  // Build the target list for the unique rel.  We also build the pathkeys
  // that represent the ordering requirements for the sort-based
  // implementation, and the list of SortGroupClause nodes that represent
  // the columns to be grouped on for the hash-based implementation.
  //
  // For a child rel, we can construct these fields from those of its
  // parent.
  if (rel.reloptkind === RELOPT_OTHER_MEMBER_REL || rel.reloptkind === RELOPT_OTHER_JOINREL || rel.reloptkind === RELOPT_OTHER_UPPER_REL) {
    let child_unique_target: PathTarget = null;
    let parent_unique_target: PathTarget = null;
    parent_unique_target = rel.top_parent.unique_rel.reltarget;
    child_unique_target = copy_pathtarget(parent_unique_target);
    // Translate the target expressions
    child_unique_target.exprs = adjust_appendrel_attrs_multilevel(root, parent_unique_target.exprs as any as Node, rel, rel.top_parent) as any as List;
    unique_rel.reltarget = child_unique_target;
    sortPathkeys = rel.top_parent.unique_pathkeys;
    groupClause = rel.top_parent.unique_groupclause;
  } else {
    let newtlist: List = null;
    let nextresno: number = 0;
    let sortList: List = null;
    let lc1: ListCell = null;
    let lc2: ListCell = null;
    // The values we are supposed to unique-ify may be expressions in the
    // variables of the input rel's targetlist.  We have to add any such
    // expressions to the unique rel's targetlist.
    //
    // To complicate matters, some of the values to be unique-ified may be
    // known redundant by the EquivalenceClass machinery (e.g., because
    // they have been equated to constants).  There is no need to compare
    // such values during unique-ification, and indeed we had better not
    // try because the Vars involved may not have propagated as high as
    // the semijoin's level.  We use make_pathkeys_for_sortclauses to
    // detect such cases, which is a tad inefficient but it doesn't seem
    // worth building specialized infrastructure for this.
    newtlist = make_tlist_from_pathtarget(rel.reltarget);
    nextresno = list_length(newtlist) + 1;
    for (let lc1__state = { l1: sjinfo.semi_rhs_exprs, l2: sjinfo.semi_operators, i: 0 } as ForBothState; (lc1 = lc1__state.l1 !== null && lc1__state.i < lc1__state.l1.length ? ListCell.at(lc1__state.l1.elements, lc1__state.i) : null, lc2 = lc1__state.l2 !== null && lc1__state.i < lc1__state.l2.length ? ListCell.at(lc1__state.l2.elements, lc1__state.i) : null, lc1 !== null && lc2 !== null); lc1__state.i++) {
      const uniqexpr: Expr = lc1.ptr_value;
      const in_oper: Oid = lc2.oid_value;
      let sortop: Oid = 0;
      let tle: TargetEntry = null;
      let made_tle: boolean = false;
      tle = tlist_member(uniqexpr, newtlist);
      if (tle === null) {
        tle = makeTargetEntry(uniqexpr, toInt16(nextresno), null, false);
        newtlist = lappend(newtlist, tle);
        nextresno++;
        made_tle = true;
      }
      // Try to build an ORDER BY list to sort the input compatibly.  We
      // do this for each sortable clause even when the clauses are not
      // all sortable, so that we can detect clauses that are redundant
      // according to the pathkey machinery.
      sortop = get_ordering_op_for_equality_op(in_oper, false);
      if (sortop !== 0) {
        let eqop: Oid = 0;
        let sortcl: SortGroupClause = null;
        // The Unique node will need equality operators.  Normally
        // these are the same as the IN clause operators, but if those
        // are cross-type operators then the equality operators are
        // the ones for the IN clause operators' RHS datatype.
        eqop = get_equality_op_for_ordering_op(sortop, null);
        if (eqop === 0) { // shouldn't happen
          throw elog(21, $c, 8849, 'create_unique_paths')("could not find equality operator for ordering operator %u", sortop);
        }
        sortcl = makeNode(SortGroupClause, T_SortGroupClause);
        sortcl.tleSortGroupRef = assignSortGroupRef(tle, newtlist);
        sortcl.eqop = eqop;
        sortcl.sortop = sortop;
        sortcl.reverse_sort = false;
        sortcl.nulls_first = false;
        sortcl.hashable = false; // no need to make this accurate
        sortList = lappend(sortList, sortcl);
        // At each step, convert the SortGroupClause list to pathkey
        // form.  If the just-added SortGroupClause is redundant, the
        // result will be shorter than the SortGroupClause list.
        sortPathkeys = make_pathkeys_for_sortclauses(root, sortList, newtlist);
        if (list_length(sortPathkeys) !== list_length(sortList)) {
          // Drop the redundant SortGroupClause
          sortList = list_delete_last(sortList);
          // Undo tlist addition, if we made one
          if (made_tle) {
            newtlist = list_delete_last(newtlist);
            nextresno--;
          }
          // We need not consider this clause for hashing, either
          continue;
        }
      } else if (sjinfo.semi_can_btree) {
        // shouldn't happen
        throw elog(21, $c, 8884, 'create_unique_paths')("could not find ordering operator for equality operator %u", in_oper);
      }
      if (sjinfo.semi_can_hash) {
        // Create a GROUP BY list for the Agg node to use
        const eq_oper = [0];
        let groupcl: SortGroupClause = null;
        // Get the hashable equality operators for the Agg node to
        // use. Normally these are the same as the IN clause
        // operators, but if those are cross-type operators then the
        // equality operators are the ones for the IN clause
        // operators' RHS datatype.
        if (!get_compatible_hash_operators(in_oper, null, eq_oper)) {
          throw elog(21, $c, 8901, 'create_unique_paths')("could not find compatible hash operator for operator %u", in_oper);
        }
        groupcl = makeNode(SortGroupClause, T_SortGroupClause);
        groupcl.tleSortGroupRef = assignSortGroupRef(tle, newtlist);
        groupcl.eqop = eq_oper[0];
        groupcl.sortop = sortop;
        groupcl.reverse_sort = false;
        groupcl.nulls_first = false;
        groupcl.hashable = true;
        groupClause = lappend(groupClause, groupcl);
      }
    }
    // Done building the sortPathkeys and groupClause.  But the
    // sortPathkeys are bogus if not all the clauses were sortable.
    if (!sjinfo.semi_can_btree) {
      sortPathkeys = null;
    }
    // It can happen that all the RHS columns are equated to constants.
    // We'd have to do something special to unique-ify in that case, and
    // it's such an unlikely-in-the-real-world case that it's not worth
    // the effort.  So just punt if we found no columns to unique-ify.
    if (sortPathkeys === null && groupClause === null) {
      MemoryContextSwitchTo(oldcontext);
      return null;
    }
    // Convert the required targetlist back to PathTarget form
    unique_rel.reltarget = set_pathtarget_cost_width(root, make_pathtarget_from_tlist(newtlist));
  }
  // build unique paths based on input rel's pathlist
  create_final_unique_paths(root, rel, sortPathkeys, groupClause, sjinfo, unique_rel);
  // build unique paths based on input rel's partial_pathlist
  create_partial_unique_paths(root, rel, sortPathkeys, groupClause, sjinfo, unique_rel);
  // Now choose the best path(s)
  set_cheapest(unique_rel);
  // There shouldn't be any partial paths for the unique relation;
  // otherwise, we won't be able to properly guarantee uniqueness.
  // Cache the result
  rel.unique_rel = unique_rel;
  rel.unique_pathkeys = sortPathkeys;
  rel.unique_groupclause = groupClause;
  MemoryContextSwitchTo(oldcontext);
  return unique_rel;
}

/**
 * create_final_unique_paths
 *    Create unique paths in 'unique_rel' based on 'input_rel' pathlist
 */
export function create_final_unique_paths(root: PlannerInfo, input_rel: RelOptInfo, sortPathkeys: List, groupClause: List, sjinfo: SpecialJoinInfo, unique_rel: RelOptInfo): void {
  const cheapest_input_path: Path = input_rel.cheapest_total_path;
  // Estimate number of output rows
  unique_rel.rows = estimate_num_groups(root, sjinfo.semi_rhs_exprs, cheapest_input_path.rows, null, null);
  // Consider sort-based implementations, if possible.
  if (sjinfo.semi_can_btree) {
    let lc: ListCell = null;
    // Use any available suitably-sorted path as input, and also consider
    // sorting the cheapest-total path and incremental sort on any paths
    // with presorted keys.
    //
    // To save planning time, we ignore parameterized input paths unless
    // they are the cheapest-total path.
    for (let lc__state = { l: input_rel.pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const input_path: Path = lc.ptr_value;
      let path: Path = null;
      let is_sorted: boolean = false;
      const presorted_keys = [0];
      // Ignore parameterized paths that are not the cheapest-total
      // path.
      if (input_path.param_info !== null && input_path !== cheapest_input_path) {
        continue;
      }
      is_sorted = pathkeys_count_contained_in(sortPathkeys, input_path.pathkeys, presorted_keys);
      // Ignore paths that are not suitably or partially sorted, unless
      // they are the cheapest total path (no need to deal with paths
      // which have presorted keys when incremental sort is disabled).
      if (!is_sorted && input_path !== cheapest_input_path && (presorted_keys[0] === 0 || !enable_incremental_sort)) {
        continue;
      }
      // Make a separate ProjectionPath in case we need a Result node.
      path = create_projection_path(root, unique_rel, input_path, unique_rel.reltarget);
      if (!is_sorted) {
        // We've no need to consider both a sort and incremental sort.
        // We'll just do a sort if there are no presorted keys and an
        // incremental sort when there are presorted keys.
        if (presorted_keys[0] === 0 || !enable_incremental_sort) {
          path = create_sort_path(root, unique_rel, path, sortPathkeys, -1);
        } else {
          path = create_incremental_sort_path(root, unique_rel, path, sortPathkeys, presorted_keys[0], -1);
        }
      }
      path = create_unique_path(root, unique_rel, path, list_length(sortPathkeys), unique_rel.rows);
      add_path(unique_rel, path);
    }
  }
  // Consider hash-based implementation, if possible.
  if (sjinfo.semi_can_hash) {
    let path: Path = null;
    // Make a separate ProjectionPath in case we need a Result node.
    path = create_projection_path(root, unique_rel, cheapest_input_path, unique_rel.reltarget);
    path = create_agg_path(root, unique_rel, path, cheapest_input_path.pathtarget, AGG_HASHED, AGGSPLIT_SIMPLE, groupClause, null, null, unique_rel.rows);
    add_path(unique_rel, path);
  }
}

/**
 * create_partial_unique_paths
 *    Create unique paths in 'unique_rel' based on 'input_rel' partial_pathlist
 */
export function create_partial_unique_paths(root: PlannerInfo, input_rel: RelOptInfo, sortPathkeys: List, groupClause: List, sjinfo: SpecialJoinInfo, unique_rel: RelOptInfo): void {
  let partial_unique_rel: RelOptInfo = null;
  let cheapest_partial_path: Path = null;
  // nothing to do when there are no partial paths in the input rel
  if (!input_rel.consider_parallel || input_rel.partial_pathlist === null) {
    return;
  }
  // nothing to do if there's anything in the targetlist that's
  // parallel-restricted.
  if (!is_parallel_safe(root, unique_rel.reltarget.exprs as any as Node)) {
    return;
  }
  cheapest_partial_path = list_nth_cell(input_rel.partial_pathlist, 0).ptr_value;
  partial_unique_rel = makeNode(RelOptInfo, T_RelOptInfo);
  partial_unique_rel.$set(input_rel);
  // clear path info
  partial_unique_rel.pathlist = null;
  partial_unique_rel.ppilist = null;
  partial_unique_rel.partial_pathlist = null;
  partial_unique_rel.cheapest_startup_path = null;
  partial_unique_rel.cheapest_total_path = null;
  partial_unique_rel.cheapest_parameterized_paths = null;
  // Estimate number of output rows
  partial_unique_rel.rows = estimate_num_groups(root, sjinfo.semi_rhs_exprs, cheapest_partial_path.rows, null, null);
  partial_unique_rel.reltarget = unique_rel.reltarget;
  // Consider sort-based implementations, if possible.
  if (sjinfo.semi_can_btree) {
    let lc: ListCell = null;
    // Use any available suitably-sorted path as input, and also consider
    // sorting the cheapest partial path and incremental sort on any paths
    // with presorted keys.
    for (let lc__state = { l: input_rel.partial_pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const input_path: Path = lc.ptr_value;
      let path: Path = null;
      let is_sorted: boolean = false;
      const presorted_keys = [0];
      is_sorted = pathkeys_count_contained_in(sortPathkeys, input_path.pathkeys, presorted_keys);
      // Ignore paths that are not suitably or partially sorted, unless
      // they are the cheapest partial path (no need to deal with paths
      // which have presorted keys when incremental sort is disabled).
      if (!is_sorted && input_path !== cheapest_partial_path && (presorted_keys[0] === 0 || !enable_incremental_sort)) {
        continue;
      }
      // Make a separate ProjectionPath in case we need a Result node.
      path = create_projection_path(root, partial_unique_rel, input_path, partial_unique_rel.reltarget);
      if (!is_sorted) {
        // We've no need to consider both a sort and incremental sort.
        // We'll just do a sort if there are no presorted keys and an
        // incremental sort when there are presorted keys.
        if (presorted_keys[0] === 0 || !enable_incremental_sort) {
          path = create_sort_path(root, partial_unique_rel, path, sortPathkeys, -1);
        } else {
          path = create_incremental_sort_path(root, partial_unique_rel, path, sortPathkeys, presorted_keys[0], -1);
        }
      }
      path = create_unique_path(root, partial_unique_rel, path, list_length(sortPathkeys), partial_unique_rel.rows);
      add_partial_path(partial_unique_rel, path);
    }
  }
  // Consider hash-based implementation, if possible.
  if (sjinfo.semi_can_hash) {
    let path: Path = null;
    // Make a separate ProjectionPath in case we need a Result node.
    path = create_projection_path(root, partial_unique_rel, cheapest_partial_path, partial_unique_rel.reltarget);
    path = create_agg_path(root, partial_unique_rel, path, cheapest_partial_path.pathtarget, AGG_HASHED, AGGSPLIT_SIMPLE, groupClause, null, null, partial_unique_rel.rows);
    add_partial_path(partial_unique_rel, path);
  }
  if (partial_unique_rel.partial_pathlist !== null) {
    generate_useful_gather_paths(root, partial_unique_rel, true);
    set_cheapest(partial_unique_rel);
    // Finally, create paths to unique-ify the final result.  This step is
    // needed to remove any duplicates due to combining rows from parallel
    // workers.
    create_final_unique_paths(root, partial_unique_rel, sortPathkeys, groupClause, sjinfo, unique_rel);
  }
}

/**
 * Choose a unique name for some subroot.
 *
 * Modifies glob->subplanNames to track names already used.
 */
export function choose_plan_name(glob: PlannerGlobal, name: Ptr, always_number: boolean): Ptr {
  let n: number = 0;
  // If a numeric suffix is not required, then search the list of
  // previously-assigned names for a match. If none is found, then we can
  // use the provided name without modification.
  if (!always_number) {
    let found: boolean = false;
    {
      let subplan_name: Ptr = null;
      let subplan_name__outerloop: Ptr = intPtr(1);
      for (; subplan_name__outerloop; subplan_name__outerloop = null) {
        for (let subplan_name__state = { l: glob.subplanNames, i: 0 } as ForEachState; subplan_name__state.l !== null && subplan_name__state.i < subplan_name__state.l.length && (subplan_name = ListCell.at(subplan_name__state.l.elements, subplan_name__state.i).ptr_value, true); subplan_name__state.i++) {
          if (strcmp(subplan_name, name) === 0) {
            found = true;
            break;
          }
        }
      }
    }
    if (!found) {
      // pstrdup here is just to avoid cast-away-const
      const chosen_name: Ptr = pstrdup(name);
      glob.subplanNames = lappend(glob.subplanNames, chosen_name);
      return chosen_name;
    }
  }
  // If a numeric suffix is required or if the un-suffixed name is already
  // in use, then loop until we find a positive integer that produces a
  // novel name.
  for (n = 1; true; ++n) {
    const proposed_name: Ptr = psprintf("%s_%u", name, n);
    let found: boolean = false;
    {
      let subplan_name: Ptr = null;
      let subplan_name__outerloop: Ptr = intPtr(1);
      for (; subplan_name__outerloop; subplan_name__outerloop = null) {
        for (let subplan_name__state = { l: glob.subplanNames, i: 0 } as ForEachState; subplan_name__state.l !== null && subplan_name__state.i < subplan_name__state.l.length && (subplan_name = ListCell.at(subplan_name__state.l.elements, subplan_name__state.i).ptr_value, true); subplan_name__state.i++) {
          if (strcmp(subplan_name, proposed_name) === 0) {
            found = true;
            break;
          }
        }
      }
    }
    if (!found) {
      glob.subplanNames = lappend(glob.subplanNames, proposed_name);
      return proposed_name;
    }
    pfree(proposed_name);
  }
}

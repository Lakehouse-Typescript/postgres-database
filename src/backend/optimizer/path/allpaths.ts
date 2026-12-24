// allpaths.c
//   Routines to find possible search paths for processing a query
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/path/allpaths.c
import { GetTsmRoutine } from '../../access/tablesample/tablesample.ts';
import { bms_add_member, bms_equal, bms_get_singleton_member, bms_is_member, bms_is_subset, bms_membership, bms_overlap } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { lappend, list_concat, list_copy_head, list_copy_tail, list_free, list_make1_impl } from '../../nodes/list.ts';
import { makeNullConst, make_and_qual } from '../../nodes/makefuncs.ts';
import { exprCollation, exprType, exprTypmod, expression_returns_set, set_opfuncid } from '../../nodes/nodeFuncs.ts';
import { geqo } from '../geqo/geqo_main.ts';
import { clamp_row_est, compute_bitmap_pages, compute_gather_rows, enable_incremental_sort, enable_parallel_append, enable_partitionwise_join, max_parallel_workers_per_gather, set_baserel_size_estimates, set_cte_size_estimates, set_foreign_size_estimates, set_function_size_estimates, set_namedtuplestore_size_estimates, set_result_size_estimates, set_subquery_size_estimates, set_tablefunc_size_estimates, set_values_size_estimates } from './costsize.ts';
import { add_child_rel_equivalences, add_child_rel_pathkey_equivalences, relation_can_be_sorted_early } from './equivclass.ts';
import { check_index_predicates, create_index_paths } from './indxpath.ts';
import { is_dummy_rel, join_search_one_level, mark_dummy_rel } from './joinrels.ts';
import { build_expression_pathkey, build_partition_pathkeys, compare_pathkeys, convert_subquery_pathkeys, get_cheapest_fractional_path_for_pathkeys, get_cheapest_parallel_safe_total_inner, get_cheapest_path_for_pathkeys, has_useful_pathkeys, make_pathkeys_for_sortclauses, pathkeys_contained_in, pathkeys_count_contained_in } from './pathkeys.ts';
import { create_tidscan_paths } from './tidpath.ts';
import { choose_plan_name, get_cheapest_fractional_path, limit_needed, subquery_planner } from '../plan/planner.ts';
import { get_agg_clause_costs } from '../prep/prepagg.ts';
import { adjust_appendrel_attrs } from '../util/appendinfo.ts';
import { contain_leaked_vars, contain_subplans, contain_volatile_functions, expression_has_grouping_conflict, is_parallel_safe, is_pseudo_constant_clause } from '../util/clauses.ts';
import { add_partial_path, add_path, compare_path_costs, create_agg_path, create_append_path, create_bitmap_heap_path, create_ctescan_path, create_functionscan_path, create_gather_merge_path, create_gather_path, create_incremental_sort_path, create_material_path, create_merge_append_path, create_namedtuplestorescan_path, create_projection_path, create_resultscan_path, create_samplescan_path, create_seqscan_path, create_sort_path, create_subqueryscan_path, create_tablefuncscan_path, create_valuesscan_path, create_worktablescan_path, reparameterize_path, set_cheapest } from '../util/pathnode.ts';
import { relation_excluded_by_constraints } from '../util/plancat.ts';
import { build_simple_grouped_rel, fetch_upper_rel, find_base_rel } from '../util/relnode.ts';
import { grouping_is_hashable, grouping_is_sortable, make_tlist_from_pathtarget } from '../util/tlist.ts';
import { flatten_group_exprs, pull_var_clause, pull_varattnos } from '../util/var.ts';
import { targetIsInSortList } from '../../parser/parse_clause.ts';
import { partitions_are_ordered } from '../../partitioning/partbounds.ts';
import { ReplaceVarsFromTargetList } from '../../rewrite/rewriteManip.ts';
import { estimate_num_groups } from '../../utils/adt/selfuncs.ts';
import { func_parallel, func_strict, get_func_support, get_op_index_interpretation, get_opfamily_member_for_cmptype, get_rel_persistence, get_typavgwidth } from '../../utils/cache/lsyscache.ts';
import { OidFunctionCall1Coll } from '../../utils/fmgr/fmgr.ts';
import { COMPARE_EQ, COMPARE_GE, COMPARE_GT, COMPARE_LE, COMPARE_LT } from '../../../include/access/cmptype.ts';
import { BackwardScanDirection, ForwardScanDirection } from '../../../include/access/sdir.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../../include/access/sysattr.ts';
import { RELKIND_FOREIGN_TABLE, RELKIND_PARTITIONED_TABLE, RELPERSISTENCE_TEMP } from '../../../include/catalog/pg_class_d.ts';
import { Int8LessOperator } from '../../../include/catalog/pg_operator_d.ts';
import { PROPARALLEL_SAFE } from '../../../include/catalog/pg_proc_d.ts';
import { BMS_MULTIPLE, BMS_SINGLETON } from '../../../include/nodes/bitmapset.ts';
import { AGGSPLIT_INITIAL_SERIAL, AGG_HASHED, AGG_SORTED, JOIN_ANTI, JOIN_SEMI, T_AppendPath, T_List, T_MergeAppendPath, T_OpExpr, T_RangeTblRef, T_RelabelType, T_SetOperationStmt, T_SupportRequestWFuncMonotonic, T_Var, T_WindowFunc, T_WindowFuncRunCondition } from '../../../include/nodes/nodes.ts';
import { RTE_CTE, RTE_FUNCTION, RTE_GROUP, RTE_JOIN, RTE_NAMEDTUPLESTORE, RTE_RELATION, RTE_RESULT, RTE_SUBQUERY, RTE_TABLEFUNC, RTE_VALUES, SETOP_EXCEPT } from '../../../include/nodes/parsenodes.ts';
import { AggClauseCosts, RELOPT_BASEREL, RELOPT_JOINREL, RELOPT_OTHER_JOINREL, RELOPT_OTHER_MEMBER_REL, RELOPT_OTHER_UPPER_REL, STARTUP_COST, TOTAL_COST, UPPERREL_FINAL } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { for_each_from_setup, list_head, list_length, list_make_ptr_cell, list_nth, list_nth_cell, list_nth_int, lnext } from '../../../include/nodes/pg_list.inline.ts';
import { MONOTONICFUNC_BOTH, MONOTONICFUNC_DECREASING, MONOTONICFUNC_INCREASING, MONOTONICFUNC_NONE } from '../../../include/nodes/plannodes.ts';
import { WindowFuncRunCondition } from '../../../include/nodes/primnodes.ts';
import { SupportRequestWFuncMonotonic } from '../../../include/nodes/supportnodes.ts';
import { PVC_INCLUDE_PLACEHOLDERS } from '../../../include/optimizer/optimizer.ts';
import { AppendPathInput } from '../../../include/optimizer/pathnode.ts';
import { PATHKEYS_EQUAL } from '../../../include/optimizer/paths.ts';
import { pg_leftmost_one_pos32 } from '../../../include/port/pg_bitutils.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { REPLACEVARS_REPORT_ERROR } from '../../../include/rewrite/rewriteManip.ts';
import { INT_MAX } from '../../../include/system.ts';
import { Arr, Layout, Ptr, Struct, elemAt, makeNode, newArray, numbers, sizeof, typed } from '../../../runtime/c.ts';
import { DatumGetPointer } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { rint, strcmp } from '../../../runtime/libc.ts';
import { palloc0, pfree } from '../../../runtime/memory.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { CompareType } from '../../../include/access/cmptype.ts';
import type { TsmRoutine } from '../../../include/access/tsmapi.ts';
import type { Index } from '../../../include/c.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { CommonTableExpr, Query, RangeTblEntry, SetOperationStmt, SortGroupClause, TableSampleClause, WindowClause } from '../../../include/nodes/parsenodes.ts';
import type { AppendPath, AppendRelInfo, EquivalenceClass, GatherMergePath, MergeAppendPath, Path, PathKey, PlannerInfo, RelAggInfo, RelOptInfo, RestrictInfo, SpecialJoinInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForBothState, ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Plan } from '../../../include/nodes/plannodes.ts';
import type { Expr, OpExpr, RangeTblRef, RelabelType, TargetEntry, Var, WindowFunc } from '../../../include/nodes/primnodes.ts';
import type { join_search_hook_type, set_rel_pathlist_hook_type } from '../../../include/optimizer/paths.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { OpIndexInterpretation } from '../../../include/utils/lsyscache.ts';

export const UNSAFE_HAS_SET_FUNC = 2;
export const UNSAFE_HAS_VOLATILE_FUNC = 1;
export const UNSAFE_NOTIN_DISTINCTON_CLAUSE = 4;
export const UNSAFE_NOTIN_PARTITIONBY_CLAUSE = 8;
export const UNSAFE_TYPE_MISMATCH = 16;

/** Return type for qual_is_pushdown_safe */

export const PUSHDOWN_UNSAFE: number = 0;
export const PUSHDOWN_SAFE: number = 1;
export const PUSHDOWN_WINDOWCLAUSE_RUNCOND: number = 2;

export type pushdown_safe_type = number;

/** results of subquery_is_pushdown_safe */
export class pushdown_safety_info extends Struct {
  unsafeFlags: Ptr = null;
  /** don't push down volatile quals */
  unsafeVolatile: boolean = false;
  /** don't push down leaky quals */
  unsafeLeaky: boolean = false;
  $copy(s: any): void { this.unsafeFlags = s.unsafeFlags; this.unsafeVolatile = s.unsafeVolatile; this.unsafeLeaky = s.unsafeLeaky; }
  $clear(): void { this.unsafeFlags = null; this.unsafeVolatile = false; this.unsafeLeaky = false; }
  static at(p: pushdown_safety_info, i: number): pushdown_safety_info { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["unsafeFlags", 0, "ptr", 0], ["unsafeVolatile", 8, "bool", 0], ["unsafeLeaky", 9, "bool", 0]];
}

/** For error reports. */
const $c = 'allpaths.c';

// Bitmask flags for pushdown_safety_info.unsafeFlags
// results of subquery_is_pushdown_safe
// bitmask of reasons why this target list
// column is unsafe for qual pushdown, or 0 if
// no reason.
// don't push down volatile quals
// don't push down leaky quals
// Return type for qual_is_pushdown_safe
// unsafe to push qual into subquery
// safe to push qual into subquery
// unsafe, but may work as WindowClause
// run condition
// These parameters are set by GUC
export let enable_geqo: boolean = false; // just in case GUC doesn't set it
export function set_enable_geqo(v: boolean): boolean { return (enable_geqo = v); }

export let enable_eager_aggregate: boolean = true;
export function set_enable_eager_aggregate(v: boolean): boolean { return (enable_eager_aggregate = v); }

export let geqo_threshold: number = 0;
export function set_geqo_threshold(v: number): number { return (geqo_threshold = v); }

export let min_eager_agg_group_size: number = 0;
export function set_min_eager_agg_group_size(v: number): number { return (min_eager_agg_group_size = v); }

export let min_parallel_table_scan_size: number = 0;
export function set_min_parallel_table_scan_size(v: number): number { return (min_parallel_table_scan_size = v); }

export let min_parallel_index_scan_size: number = 0;
export function set_min_parallel_index_scan_size(v: number): number { return (min_parallel_index_scan_size = v); }

// Hook for plugins to get control in set_rel_pathlist()
export let set_rel_pathlist_hook: set_rel_pathlist_hook_type = null;
export function set_set_rel_pathlist_hook(v: set_rel_pathlist_hook_type): set_rel_pathlist_hook_type { return (set_rel_pathlist_hook = v); }

// Hook for plugins to replace standard_join_search()
export let join_search_hook: join_search_hook_type = null;
export function set_join_search_hook(v: join_search_hook_type): join_search_hook_type { return (join_search_hook = v); }

/**
 * make_one_rel
 *   Finds all possible access paths for executing a query, returning a
 *   single rel that represents the join of all base rels in the query.
 */
export function make_one_rel(root: PlannerInfo, joinlist: List): RelOptInfo {
  let rel: RelOptInfo = null;
  let rti: Index = 0;
  let total_pages: number = 0;
  // Mark base rels as to whether we care about fast-start plans
  set_base_rel_consider_startup(root);
  // Compute size estimates and consider_parallel flags for each base rel.
  set_base_rel_sizes(root);
  // Build grouped relations for simple rels (i.e., base or "other" member
  // relations) where possible.
  setup_simple_grouped_rels(root);
  // We should now have size estimates for every actual table involved in
  // the query, and we also know which if any have been deleted from the
  // query by join removal, pruned by partition pruning, or eliminated by
  // constraint exclusion.  So we can now compute total_table_pages.
  //
  // Note that appendrels are not double-counted here, even though we don't
  // bother to distinguish RelOptInfos for appendrel parents, because the
  // parents will have pages = 0.
  //
  // XXX if a table is self-joined, we will count it once per appearance,
  // which perhaps is the wrong thing ... but that's not completely clear,
  // and detecting self-joins here is difficult, so ignore it for now.
  total_pages = 0;
  for (rti = 1; rti < root.simple_rel_array_size >>> 0; rti++) {
    const brel: RelOptInfo = root.simple_rel_array[rti];
    // there may be empty slots corresponding to non-baserel RTEs
    if (brel === null) {
      continue;
    } // sanity check on array
    if (is_dummy_rel(brel)) {
      continue;
    }
    if (brel.reloptkind === RELOPT_BASEREL || brel.reloptkind === RELOPT_OTHER_MEMBER_REL) {
      total_pages += brel.pages;
    }
  }
  root.total_table_pages = total_pages;
  // Generate access paths for each base rel.
  set_base_rel_pathlists(root);
  // Generate access paths for the entire join tree.
  rel = make_rel_from_joinlist(root, joinlist);
  // The result should join all and only the query's base + outer-join rels.
  return rel;
}

/**
 * set_base_rel_consider_startup
 *   Set the consider_[param_]startup flags for each base-relation entry.
 *
 * For the moment, we only deal with consider_param_startup here; because the
 * logic for consider_startup is pretty trivial and is the same for every base
 * relation, we just let build_simple_rel() initialize that flag correctly to
 * start with.  If that logic ever gets more complicated it would probably
 * be better to move it here.
 */
export function set_base_rel_consider_startup(root: PlannerInfo): void {
  // Since parameterized paths can only be used on the inside of a nestloop
  // join plan, there is usually little value in considering fast-start
  // plans for them.  However, for relations that are on the RHS of a SEMI
  // or ANTI join, a fast-start plan can be useful because we're only going
  // to care about fetching one tuple anyway.
  //
  // To minimize growth of planning time, we currently restrict this to
  // cases where the RHS is a single base relation, not a join; there is no
  // provision for consider_param_startup to get set at all on joinrels.
  // Also we don't worry about appendrels.  costsize.c's costing rules for
  // nestloop semi/antijoins don't consider such cases either.
  let lc: ListCell = null;
  for (let lc__state = { l: root.join_info_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const sjinfo: SpecialJoinInfo = lc.ptr_value;
    const varno = [0];
    if ((sjinfo.jointype === JOIN_SEMI || sjinfo.jointype === JOIN_ANTI) && bms_get_singleton_member(sjinfo.syn_righthand, varno)) {
      const rel: RelOptInfo = find_base_rel(root, varno[0]);
      rel.consider_param_startup = true;
    }
  }
}

/**
 * set_base_rel_sizes
 *   Set the size estimates (rows and widths) for each base-relation entry.
 *   Also determine whether to consider parallel paths for base relations.
 *
 * We do this in a separate pass over the base rels so that rowcount
 * estimates are available for parameterized path generation, and also so
 * that each rel's consider_parallel flag is set correctly before we begin to
 * generate paths.
 */
export function set_base_rel_sizes(root: PlannerInfo): void {
  let rti: Index = 0;
  for (rti = 1; rti < root.simple_rel_array_size >>> 0; rti++) {
    const rel: RelOptInfo = root.simple_rel_array[rti];
    let rte: RangeTblEntry = null;
    // there may be empty slots corresponding to non-baserel RTEs
    if (rel === null) {
      continue;
    } // sanity check on array
    // ignore RTEs that are "other rels"
    if (rel.reloptkind !== RELOPT_BASEREL) {
      continue;
    }
    rte = root.simple_rte_array[rti];
    // If parallelism is allowable for this query in general, see whether
    // it's allowable for this rel in particular.  We have to do this
    // before set_rel_size(), because (a) if this rel is an inheritance
    // parent, set_append_rel_size() will use and perhaps change the rel's
    // consider_parallel flag, and (b) for some RTE types, set_rel_size()
    // goes ahead and makes paths immediately.
    if (root.glob.parallelModeOK) {
      set_rel_consider_parallel(root, rel, rte);
    }
    set_rel_size(root, rel, rti, rte);
  }
}

/**
 * setup_simple_grouped_rels
 *   For each simple relation, build a grouped simple relation if eager
 *   aggregation is possible and if this relation can produce grouped paths.
 */
export function setup_simple_grouped_rels(root: PlannerInfo): void {
  let rti: Index = 0;
  // If there are no aggregate expressions or grouping expressions, eager
  // aggregation is not possible.
  if (root.agg_clause_list === null || root.group_expr_list === null) {
    return;
  }
  for (rti = 1; rti < root.simple_rel_array_size >>> 0; rti++) {
    const rel: RelOptInfo = root.simple_rel_array[rti];
    // there may be empty slots corresponding to non-baserel RTEs
    if (rel === null) {
      continue;
    } // sanity check on array // sanity check on rel
    build_simple_grouped_rel(root, rel);
  }
}

/**
 * set_base_rel_pathlists
 *   Finds all paths available for scanning each base-relation entry.
 *   Sequential scan and any available indices are considered.
 *   Each useful path is attached to its relation's 'pathlist' field.
 */
export function set_base_rel_pathlists(root: PlannerInfo): void {
  let rti: Index = 0;
  for (rti = 1; rti < root.simple_rel_array_size >>> 0; rti++) {
    const rel: RelOptInfo = root.simple_rel_array[rti];
    // there may be empty slots corresponding to non-baserel RTEs
    if (rel === null) {
      continue;
    } // sanity check on array
    // ignore RTEs that are "other rels"
    if (rel.reloptkind !== RELOPT_BASEREL) {
      continue;
    }
    set_rel_pathlist(root, rel, rti, root.simple_rte_array[rti]);
  }
}

/**
 * set_rel_size
 *   Set size estimates for a base relation
 */
export function set_rel_size(root: PlannerInfo, rel: RelOptInfo, rti: Index, rte: RangeTblEntry): void {
  if (rel.reloptkind === RELOPT_BASEREL && relation_excluded_by_constraints(root, rel, rte)) {
    // We proved we don't need to scan the rel via constraint exclusion,
    // so set up a single dummy path for it.  Here we only check this for
    // regular baserels; if it's an otherrel, CE was already checked in
    // set_append_rel_size().
    //
    // In this case, we go ahead and set up the relation's path right away
    // instead of leaving it for set_rel_pathlist to do.  This is because
    // we don't have a convention for marking a rel as dummy except by
    // assigning a dummy path to it.
    set_dummy_rel_pathlist(rel);
  } else if (rte.inh) {
    // It's an "append relation", process accordingly
    set_append_rel_size(root, rel, rti, rte);
  } else {
    switch (rel.rtekind) {
      case RTE_RELATION:
        if (rte.relkind === RELKIND_FOREIGN_TABLE) {
          // Foreign table
          set_foreign_size(root, rel, rte);
        } else if (rte.relkind === RELKIND_PARTITIONED_TABLE) {
          // We could get here if asked to scan a partitioned table
          // with ONLY.  In that case we shouldn't scan any of the
          // partitions, so mark it as a dummy rel.
          set_dummy_rel_pathlist(rel);
        } else if (rte.tablesample !== null) {
          // Sampled relation
          set_tablesample_rel_size(root, rel, rte);
        } else {
          // Plain relation
          set_plain_rel_size(root, rel, rte);
        }
        break;
      case RTE_SUBQUERY:
        // Subqueries don't support making a choice between
        // parameterized and unparameterized paths, so just go ahead
        // and build their paths immediately.
        set_subquery_pathlist(root, rel, rti, rte);
        break;
      case RTE_FUNCTION:
        set_function_size_estimates(root, rel);
        break;
      case RTE_TABLEFUNC:
        set_tablefunc_size_estimates(root, rel);
        break;
      case RTE_VALUES:
        set_values_size_estimates(root, rel);
        break;
      case RTE_CTE:
        // CTEs don't support making a choice between parameterized
        // and unparameterized paths, so just go ahead and build their
        // paths immediately.
        if (rte.self_reference) {
          set_worktable_pathlist(root, rel, rte);
        } else {
          set_cte_pathlist(root, rel, rte);
        }
        break;
      case RTE_NAMEDTUPLESTORE:
        // Might as well just build the path immediately
        set_namedtuplestore_pathlist(root, rel, rte);
        break;
      case RTE_RESULT:
        // Might as well just build the path immediately
        set_result_pathlist(root, rel, rte);
        break;
      default:
        throw elog(21, $c, 504, 'set_rel_size')("unexpected rtekind: %d", rel.rtekind | 0);
        break;
    }
  }
  // We insist that all non-dummy rels have a nonzero rowcount estimate.
}

/**
 * set_rel_pathlist
 *   Build access paths for a base relation
 */
export function set_rel_pathlist(root: PlannerInfo, rel: RelOptInfo, rti: Index, rte: RangeTblEntry): void {
  if (is_dummy_rel(rel)) {
    // We already proved the relation empty, so nothing more to do
  } else if (rte.inh) {
    // It's an "append relation", process accordingly
    set_append_rel_pathlist(root, rel, rti, rte);
  } else {
    switch (rel.rtekind) {
      case RTE_RELATION:
        if (rte.relkind === RELKIND_FOREIGN_TABLE) {
          // Foreign table
          set_foreign_pathlist(root, rel, rte);
        } else if (rte.tablesample !== null) {
          // Sampled relation
          set_tablesample_rel_pathlist(root, rel, rte);
        } else {
          // Plain relation
          set_plain_rel_pathlist(root, rel, rte);
        }
        break;
      case RTE_SUBQUERY:
        // Subquery --- fully handled during set_rel_size
        break;
      case RTE_FUNCTION:
        // RangeFunction
        set_function_pathlist(root, rel, rte);
        break;
      case RTE_TABLEFUNC:
        // Table Function
        set_tablefunc_pathlist(root, rel, rte);
        break;
      case RTE_VALUES:
        // Values list
        set_values_pathlist(root, rel, rte);
        break;
      case RTE_CTE:
        // CTE reference --- fully handled during set_rel_size
        break;
      case RTE_NAMEDTUPLESTORE:
        // tuplestore reference --- fully handled during set_rel_size
        break;
      case RTE_RESULT:
        // simple Result --- fully handled during set_rel_size
        break;
      default:
        throw elog(21, $c, 578, 'set_rel_pathlist')("unexpected rtekind: %d", rel.rtekind | 0);
        break;
    }
  }
  // Allow a plugin to editorialize on the set of Paths for this base
  // relation.  It could add new paths (such as CustomPaths) by calling
  // add_path(), or add_partial_path() if parallel aware.  It could also
  // delete or modify paths added by the core code.
  if (set_rel_pathlist_hook) {
    set_rel_pathlist_hook(root, rel, rti, rte);
  }
  // If this is a baserel, we should normally consider gathering any partial
  // paths we may have created for it.  We have to do this after calling the
  // set_rel_pathlist_hook, else it cannot add partial paths to be included
  // here.
  //
  // However, if this is an inheritance child, skip it.  Otherwise, we could
  // end up with a very large number of gather nodes, each trying to grab
  // its own pool of workers.  Instead, we'll consider gathering partial
  // paths for the parent appendrel.
  //
  // Also, if this is the topmost scan/join rel, we postpone gathering until
  // the final scan/join targetlist is available (see grouping_planner).
  if (rel.reloptkind === RELOPT_BASEREL && !bms_equal(rel.relids, root.all_query_rels)) {
    generate_useful_gather_paths(root, rel, false);
  }
  // Now find the cheapest of the paths for this rel
  set_cheapest(rel);
  // If a grouped relation for this rel exists, build partial aggregation
  // paths for it.
  //
  // Note that this can only happen after we've called set_cheapest() for
  // this base rel, because we need its cheapest paths.
  set_grouped_rel_pathlist(root, rel);
}

/**
 * set_plain_rel_size
 *   Set size estimates for a plain relation (no subquery, no inheritance)
 */
export function set_plain_rel_size(root: PlannerInfo, rel: RelOptInfo, rte: RangeTblEntry): void {
  // Test any partial indexes of rel for applicability.  We must do this
  // first since partial unique indexes can affect size estimates.
  check_index_predicates(root, rel);
  // Mark rel with estimated output rows, width, etc
  set_baserel_size_estimates(root, rel);
}

/**
 * If this relation could possibly be scanned from within a worker, then set
 * its consider_parallel flag.
 */
export function set_rel_consider_parallel(root: PlannerInfo, rel: RelOptInfo, rte: RangeTblEntry): void {
  // The flag has previously been initialized to false, so we can just
  // return if it becomes clear that we can't safely set it.
  // Don't call this if parallelism is disallowed for the entire query.
  // This should only be called for baserels and appendrel children.
  // Assorted checks based on rtekind.
  switch (rte.rtekind) {
    case RTE_RELATION:
      // Currently, parallel workers can't access the leader's temporary
      // tables.  We could possibly relax this if we wrote all of its
      // local buffers at the start of the query and made no changes
      // thereafter (maybe we could allow hint bit changes), and if we
      // taught the workers to read them.  Writing a large number of
      // temporary buffers could be expensive, though, and we don't have
      // the rest of the necessary infrastructure right now anyway.  So
      // for now, bail out if we see a temporary table.
      if (get_rel_persistence(rte.relid) === RELPERSISTENCE_TEMP) {
        return;
      }
      // Table sampling can be pushed down to workers if the sample
      // function and its arguments are safe.
      if (rte.tablesample !== null) {
        const proparallel: number = func_parallel(rte.tablesample.tsmhandler);
        if (proparallel !== PROPARALLEL_SAFE) {
          return;
        }
        if (!is_parallel_safe(root, rte.tablesample.args as any as Node)) {
          return;
        }
      }
      // Ask FDWs whether they can support performing a ForeignScan
      // within a worker.  Most often, the answer will be no.  For
      // example, if the nature of the FDW is such that it opens a TCP
      // connection with a remote server, each parallel worker would end
      // up with a separate connection, and these connections might not
      // be appropriately coordinated between workers and the leader.
      if (rte.relkind === RELKIND_FOREIGN_TABLE) {
        if (rel.fdwroutine.IsForeignScanParallelSafe === null) {
          return;
        }
        if (!rel.fdwroutine.IsForeignScanParallelSafe(root, rel, rte)) {
          return;
        }
      }
      // There are additional considerations for appendrels, which we'll
      // deal with in set_append_rel_size and set_append_rel_pathlist.
      // For now, just set consider_parallel based on the rel's own
      // quals and targetlist.
      break;
    case RTE_SUBQUERY:
      {
        // There's no intrinsic problem with scanning a subquery-in-FROM
        // (as distinct from a SubPlan or InitPlan) in a parallel worker.
        // If the subquery doesn't happen to have any parallel-safe paths,
        // then flagging it as consider_parallel won't change anything,
        // but that's true for plain tables, too.  We must set
        // consider_parallel based on the rel's own quals and targetlist,
        // so that if a subquery path is parallel-safe but the quals and
        // projection we're sticking onto it are not, we correctly mark
        // the SubqueryScanPath as not parallel-safe.  (Note that
        // set_subquery_pathlist() might push some of these quals down
        // into the subquery itself, but that doesn't change anything.)
        //
        // We can't push sub-select containing LIMIT/OFFSET to workers as
        // there is no guarantee that the row order will be fully
        // deterministic, and applying LIMIT/OFFSET will lead to
        // inconsistent results at the top-level.  (In some cases, where
        // the result is ordered, we could relax this restriction.  But it
        // doesn't currently seem worth expending extra effort to do so.)
        const subquery: Query = rte.subquery;
        if (limit_needed(subquery)) {
          return;
        }
      }
      break;
    case RTE_JOIN:
      // Shouldn't happen; we're only considering baserels here.
      return;
    case RTE_FUNCTION:
      // Check for parallel-restricted functions.
      if (!is_parallel_safe(root, rte.functions as any as Node)) {
        return;
      }
      break;
    case RTE_TABLEFUNC:
      // not parallel safe
      return;
    case RTE_VALUES:
      // Check for parallel-restricted functions.
      if (!is_parallel_safe(root, rte.values_lists as any as Node)) {
        return;
      }
      break;
    case RTE_CTE:
      // CTE tuplestores aren't shared among parallel workers, so we
      // force all CTE scans to happen in the leader.  Also, populating
      // the CTE would require executing a subplan that's not available
      // in the worker, might be parallel-restricted, and must get
      // executed only once.
      return;
    case RTE_NAMEDTUPLESTORE:
      // tuplestore cannot be shared, at least without more
      // infrastructure to support that.
      return;
    case RTE_RESULT:
      // RESULT RTEs, in themselves, are no problem.
      break;
    case RTE_GROUP:
      // Shouldn't happen; we're only considering baserels here.
      return;
  }
  // If there's anything in baserestrictinfo that's parallel-restricted, we
  // give up on parallelizing access to this relation.  We could consider
  // instead postponing application of the restricted quals until we're
  // above all the parallelism in the plan tree, but it's not clear that
  // that would be a win in very many cases, and it might be tricky to make
  // outer join clauses work correctly.  It would likely break equivalence
  // classes, too.
  if (!is_parallel_safe(root, rel.baserestrictinfo as any as Node)) {
    return;
  }
  // Likewise, if the relation's outputs are not parallel-safe, give up.
  // (Usually, they're just Vars, but sometimes they're not.)
  if (!is_parallel_safe(root, rel.reltarget.exprs as any as Node)) {
    return;
  }
  // We have a winner.
  rel.consider_parallel = true;
}

/**
 * set_plain_rel_pathlist
 *   Build access paths for a plain relation (no subquery, no inheritance)
 */
export function set_plain_rel_pathlist(root: PlannerInfo, rel: RelOptInfo, rte: RangeTblEntry): void {
  let required_outer: Bitmapset = null;
  // We don't support pushing join clauses into the quals of a seqscan, but
  // it could still have required parameterization due to LATERAL refs in
  // its tlist.
  required_outer = rel.lateral_relids;
  // Consider TID scans.
  //
  // If create_tidscan_paths returns true, then a TID scan path is forced.
  // This happens when rel->baserestrictinfo contains CurrentOfExpr, because
  // the executor can't handle any other type of path for such queries.
  // Hence, we return without adding any other paths.
  if (create_tidscan_paths(root, rel)) {
    return;
  }
  // Consider sequential scan
  add_path(rel, create_seqscan_path(root, rel, required_outer, 0));
  // If appropriate, consider parallel sequential scan
  if (rel.consider_parallel && required_outer === null) {
    create_plain_partial_paths(root, rel);
  }
  // Consider index scans
  create_index_paths(root, rel);
}

/**
 * create_plain_partial_paths
 *   Build partial access paths for parallel scan of a plain relation
 */
export function create_plain_partial_paths(root: PlannerInfo, rel: RelOptInfo): void {
  let parallel_workers: number = 0;
  parallel_workers = compute_parallel_worker(rel, rel.pages, -1, max_parallel_workers_per_gather);
  // If any limit was set to zero, the user doesn't want a parallel scan.
  if (parallel_workers <= 0) {
    return;
  }
  // Add an unordered partial path based on a parallel sequential scan.
  add_partial_path(rel, create_seqscan_path(root, rel, null, parallel_workers));
}

/**
 * set_tablesample_rel_size
 *   Set size estimates for a sampled relation
 */
export function set_tablesample_rel_size(root: PlannerInfo, rel: RelOptInfo, rte: RangeTblEntry): void {
  const tsc: TableSampleClause = rte.tablesample;
  let tsm: TsmRoutine = null;
  const pages = [0];
  const tuples = [0];
  // Test any partial indexes of rel for applicability.  We must do this
  // first since partial unique indexes can affect size estimates.
  check_index_predicates(root, rel);
  // Call the sampling method's estimation function to estimate the number
  // of pages it will read and the number of tuples it will return.  (Note:
  // we assume the function returns sane values.)
  tsm = GetTsmRoutine(tsc.tsmhandler);
  tsm.SampleScanGetSampleSize(root, rel, tsc.args, pages, tuples);
  // For the moment, because we will only consider a SampleScan path for the
  // rel, it's okay to just overwrite the pages and tuples estimates for the
  // whole relation.  If we ever consider multiple path types for sampled
  // rels, we'll need more complication.
  rel.pages = pages[0];
  rel.tuples = tuples[0];
  // Mark rel with estimated output rows, width, etc
  set_baserel_size_estimates(root, rel);
}

/**
 * set_tablesample_rel_pathlist
 *   Build access paths for a sampled relation
 */
export function set_tablesample_rel_pathlist(root: PlannerInfo, rel: RelOptInfo, rte: RangeTblEntry): void {
  let required_outer: Bitmapset = null;
  let path: Path = null;
  // We don't support pushing join clauses into the quals of a samplescan,
  // but it could still have required parameterization due to LATERAL refs
  // in its tlist or TABLESAMPLE arguments.
  required_outer = rel.lateral_relids;
  // Consider sampled scan
  path = create_samplescan_path(root, rel, required_outer);
  // If the sampling method does not support repeatable scans, we must avoid
  // plans that would scan the rel multiple times.  Ideally, we'd simply
  // avoid putting the rel on the inside of a nestloop join; but adding such
  // a consideration to the planner seems like a great deal of complication
  // to support an uncommon usage of second-rate sampling methods.  Instead,
  // if there is a risk that the query might perform an unsafe join, just
  // wrap the SampleScan in a Materialize node.  We can check for joins by
  // counting the membership of all_query_rels (note that this correctly
  // counts inheritance trees as single rels).  If we're inside a subquery,
  // we can't easily check whether a join might occur in the outer query, so
  // just assume one is possible.
  //
  // GetTsmRoutine is relatively expensive compared to the other tests here,
  // so check repeatable_across_scans last, even though that's a bit odd.
  if ((root.query_level > 1 || bms_membership(root.all_query_rels) !== BMS_SINGLETON) && !GetTsmRoutine(rte.tablesample.tsmhandler).repeatable_across_scans) {
    path = create_material_path(rel, path, true);
  }
  add_path(rel, path);
  // For the moment, at least, there are no other paths to consider
}

/**
 * set_foreign_size
 *   Set size estimates for a foreign table RTE
 */
export function set_foreign_size(root: PlannerInfo, rel: RelOptInfo, rte: RangeTblEntry): void {
  // Mark rel with estimated output rows, width, etc
  set_foreign_size_estimates(root, rel);
  // Let FDW adjust the size estimates, if it can
  rel.fdwroutine.GetForeignRelSize(root, rel, rte.relid);
  // ... but do not let it set the rows estimate to zero
  rel.rows = clamp_row_est(rel.rows);
  // Also, make sure rel->tuples is not insane relative to rel->rows.
  // Notably, this ensures sanity if pg_class.reltuples contains -1 and the
  // FDW doesn't do anything to replace that.
  rel.tuples = rel.tuples > rel.rows ? rel.tuples : rel.rows;
}

/**
 * set_foreign_pathlist
 *   Build access paths for a foreign table RTE
 */
export function set_foreign_pathlist(root: PlannerInfo, rel: RelOptInfo, rte: RangeTblEntry): void {
  // Call the FDW's GetForeignPaths function to generate path(s)
  rel.fdwroutine.GetForeignPaths(root, rel, rte.relid);
}

/**
 * set_append_rel_size
 *   Set size estimates for a simple "append relation"
 *
 * The passed-in rel and RTE represent the entire append relation.  The
 * relation's contents are computed by appending together the output of the
 * individual member relations.  Note that in the non-partitioned inheritance
 * case, the first member relation is actually the same table as is mentioned
 * in the parent RTE ... but it has a different RTE and RelOptInfo.  This is
 * a good thing because their outputs are not the same size.
 */
export function set_append_rel_size(root: PlannerInfo, rel: RelOptInfo, rti: Index, rte: RangeTblEntry): void {
  const parentRTindex: number = rti | 0;
  let has_live_children: boolean = false;
  let parent_tuples: number = 0;
  let parent_rows: number = 0;
  let parent_size: number = 0;
  let parent_attrsizes: Arr<number> = null;
  let nattrs: number = 0;
  let l: ListCell = null;
  // Guard against stack overflow due to overly deep inheritance tree.
  check_stack_depth();
  // If this is a partitioned baserel, set the consider_partitionwise_join
  // flag; currently, we only consider partitionwise joins with the baserel
  // if its targetlist doesn't contain a whole-row Var.
  if (enable_partitionwise_join && rel.reloptkind === RELOPT_BASEREL && rte.relkind === RELKIND_PARTITIONED_TABLE && rel.attr_needed[0 - rel.min_attr] === null) {
    rel.consider_partitionwise_join = true;
  }
  // Initialize to compute size estimates for whole append relation.
  //
  // We handle tuples estimates by setting "tuples" to the total number of
  // tuples accumulated from each live child, rather than using "rows".
  // Although an appendrel itself doesn't directly enforce any quals, its
  // child relations may.  Therefore, setting "tuples" equal to "rows" for
  // an appendrel isn't always appropriate, and can lead to inaccurate cost
  // estimates.  For example, when estimating the number of distinct values
  // from an appendrel, we would be unable to adjust the estimate based on
  // the restriction selectivity (see estimate_num_groups).
  //
  // We handle width estimates by weighting the widths of different child
  // rels proportionally to their number of rows.  This is sensible because
  // the use of width estimates is mainly to compute the total relation
  // "footprint" if we have to sort or hash it.  To do this, we sum the
  // total equivalent size (in "double" arithmetic) and then divide by the
  // total rowcount estimate.  This is done separately for the total rel
  // width and each attribute.
  //
  // Note: if you consider changing this logic, beware that child rels could
  // have zero rows and/or width, if they were excluded by constraints.
  has_live_children = false;
  parent_tuples = 0;
  parent_rows = 0;
  parent_size = 0;
  nattrs = rel.max_attr - rel.min_attr + 1;
  parent_attrsizes = numbers(Float64Array, nattrs);
  for (let l__state = { l: root.append_rel_list, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const appinfo = [l.ptr_value];
    let childRTindex: number = 0;
    let childRTE: RangeTblEntry = null;
    let childrel: RelOptInfo = null;
    let childrinfos: List = null;
    let parentvars: ListCell = null;
    let childvars: ListCell = null;
    let lc: ListCell = null;
    // append_rel_list contains all append rels; ignore others
    if (appinfo[0].parent_relid !== parentRTindex >>> 0) {
      continue;
    }
    childRTindex = appinfo[0].child_relid | 0;
    childRTE = root.simple_rte_array[childRTindex];
    // The child rel's RelOptInfo was already created during
    // add_other_rels_to_query.
    childrel = find_base_rel(root, childRTindex);
    // We may have already proven the child to be dummy.
    if (is_dummy_rel(childrel)) {
      continue;
    }
    // We have to copy the parent's targetlist and quals to the child,
    // with appropriate substitution of variables.  However, the
    // baserestrictinfo quals were already copied/substituted when the
    // child RelOptInfo was built.  So we don't need any additional setup
    // before applying constraint exclusion.
    if (relation_excluded_by_constraints(root, childrel, childRTE)) {
      // This child need not be scanned, so we can omit it from the
      // appendrel.
      set_dummy_rel_pathlist(childrel);
      continue;
    }
    // Constraint exclusion failed, so copy the parent's join quals and
    // targetlist to the child, with appropriate variable substitutions.
    //
    // We skip join quals that came from above outer joins that can null
    // this rel, since they would be of no value while generating paths
    // for the child.  This saves some effort while processing the child
    // rel, and it also avoids an implementation restriction in
    // adjust_appendrel_attrs (it can't apply nullingrels to a non-Var).
    //
    // clause_relids does not reflect references to this rel that appear
    // within PlaceHolderVars, but those are lateral references, so we
    // also skip quals that use any rel laterally referencing this rel.
    // This is safe since such quals are useless for the child: enforcing
    // one at a scan of this rel would require the scan to be
    // parameterized by a rel that laterally references this rel, which is
    // impossible since that rel needs this rel's output first.
    childrinfos = null;
    for (let lc__state = { l: rel.joininfo, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const rinfo: RestrictInfo = lc.ptr_value;
      if (!bms_overlap(rinfo.clause_relids, rel.nulling_relids) && !bms_overlap(rinfo.clause_relids, rel.lateral_referencers)) {
        childrinfos = lappend(childrinfos, adjust_appendrel_attrs(root, rinfo as any as Node, 1, appinfo));
      }
    }
    childrel.joininfo = childrinfos;
    // Now for the child's targetlist.
    //
    // NB: the resulting childrel->reltarget->exprs may contain arbitrary
    // expressions, which otherwise would not occur in a rel's targetlist.
    // Code that might be looking at an appendrel child must cope with
    // such.  (Normally, a rel's targetlist would only include Vars and
    // PlaceHolderVars.)  XXX we do not bother to update the cost or width
    // fields of childrel->reltarget; not clear if that would be useful.
    childrel.reltarget.exprs = adjust_appendrel_attrs(root, rel.reltarget.exprs as any as Node, 1, appinfo) as any as List;
    // We have to make child entries in the EquivalenceClass data
    // structures as well.  This is needed either if the parent
    // participates in some eclass joins (because we will want to consider
    // inner-indexscan joins on the individual children) or if the parent
    // has useful pathkeys (because we should try to build MergeAppend
    // paths that produce those sort orderings).
    if (rel.has_eclass_joins || has_useful_pathkeys(root, rel)) {
      add_child_rel_equivalences(root, appinfo[0], rel, childrel);
    }
    childrel.has_eclass_joins = rel.has_eclass_joins;
    // Note: we could compute appropriate attr_needed data for the child's
    // variables, by transforming the parent's attr_needed through the
    // translated_vars mapping.  However, currently there's no need
    // because attr_needed is only examined for base relations not
    // otherrels.  So we just leave the child's attr_needed empty.
    // If we consider partitionwise joins with the parent rel, do the same
    // for partitioned child rels.
    //
    // Note: here we abuse the consider_partitionwise_join flag by setting
    // it for child rels that are not themselves partitioned.  We do so to
    // tell try_partitionwise_join() that the child rel is sufficiently
    // valid to be used as a per-partition input, even if it later gets
    // proven to be dummy.  (It's not usable until we've set up the
    // reltarget and EC entries, which we just did.)
    if (rel.consider_partitionwise_join) {
      childrel.consider_partitionwise_join = true;
    }
    // If parallelism is allowable for this query in general, see whether
    // it's allowable for this childrel in particular.  But if we've
    // already decided the appendrel is not parallel-safe as a whole,
    // there's no point in considering parallelism for this child.  For
    // consistency, do this before calling set_rel_size() for the child.
    if (root.glob.parallelModeOK && rel.consider_parallel) {
      set_rel_consider_parallel(root, childrel, childRTE);
    }
    // Compute the child's size.
    set_rel_size(root, childrel, childRTindex >>> 0, childRTE);
    // It is possible that constraint exclusion detected a contradiction
    // within a child subquery, even though we didn't prove one above. If
    // so, we can skip this child.
    if (is_dummy_rel(childrel)) {
      continue;
    }
    // We have at least one live child.
    has_live_children = true;
    // If any live child is not parallel-safe, treat the whole appendrel
    // as not parallel-safe.  In future we might be able to generate plans
    // in which some children are farmed out to workers while others are
    // not; but we don't have that today, so it's a waste to consider
    // partial paths anywhere in the appendrel unless it's all safe.
    // (Child rels visited before this one will be unmarked in
    // set_append_rel_pathlist().)
    if (!childrel.consider_parallel) {
      rel.consider_parallel = false;
    }
    // Accumulate size information from each live child.
    parent_tuples += childrel.tuples;
    parent_rows += childrel.rows;
    parent_size += childrel.reltarget.width * childrel.rows;
    // Accumulate per-column estimates too.  We need not do anything for
    // PlaceHolderVars in the parent list.  If child expression isn't a
    // Var, or we didn't record a width estimate for it, we have to fall
    // back on a datatype-based estimate.
    //
    // By construction, child's targetlist is 1-to-1 with parent's.
    for (let parentvars__state = { l1: rel.reltarget.exprs, l2: childrel.reltarget.exprs, i: 0 } as ForBothState; (parentvars = parentvars__state.l1 !== null && parentvars__state.i < parentvars__state.l1.length ? ListCell.at(parentvars__state.l1.elements, parentvars__state.i) : null, childvars = parentvars__state.l2 !== null && parentvars__state.i < parentvars__state.l2.length ? ListCell.at(parentvars__state.l2.elements, parentvars__state.i) : null, parentvars !== null && childvars !== null); parentvars__state.i++) {
      const parentvar: Var = parentvars.ptr_value;
      const childvar: Node = childvars.ptr_value;
      if ((parentvar as any as Node).type === T_Var && parentvar.varno === parentRTindex) {
        const pndx: number = parentvar.varattno - rel.min_attr;
        let child_width: number = 0;
        if (childvar.type === T_Var && (childvar as any as Var).varno >>> 0 === childrel.relid) {
          const cndx: number = (childvar as any as Var).varattno - childrel.min_attr;
          child_width = childrel.attr_widths[cndx];
        }
        if (child_width <= 0) {
          child_width = get_typavgwidth(exprType(childvar), exprTypmod(childvar));
        }
        parent_attrsizes[pndx] += child_width * childrel.rows;
      }
    }
  }
  if (has_live_children) {
    // Save the finished size estimates.
    let i: number = 0;
    rel.tuples = parent_tuples;
    rel.rows = parent_rows;
    rel.reltarget.width = Math.trunc(rint(parent_size / parent_rows));
    for (i = 0; i < nattrs; i++) {
      rel.attr_widths[i] = Math.trunc(rint(parent_attrsizes[i] / parent_rows));
    }
    // Note that we leave rel->pages as zero; this is important to avoid
    // double-counting the appendrel tree in total_table_pages.
  } else {
    // All children were excluded by constraints, so mark the whole
    // appendrel dummy.  We must do this in this phase so that the rel's
    // dummy-ness is visible when we generate paths for other rels.
    set_dummy_rel_pathlist(rel);
  }
  pfree(typed(parent_attrsizes, "f64"));
}

/**
 * set_append_rel_pathlist
 *   Build access paths for an "append relation"
 */
export function set_append_rel_pathlist(root: PlannerInfo, rel: RelOptInfo, rti: Index, rte: RangeTblEntry): void {
  const parentRTindex: number = rti | 0;
  let live_childrels: List = null;
  let l: ListCell = null;
  // Generate access paths for each member relation, and remember the
  // non-dummy children.
  for (let l__state = { l: root.append_rel_list, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const appinfo: AppendRelInfo = l.ptr_value;
    let childRTindex: number = 0;
    let childRTE: RangeTblEntry = null;
    let childrel: RelOptInfo = null;
    // append_rel_list contains all append rels; ignore others
    if (appinfo.parent_relid !== parentRTindex >>> 0) {
      continue;
    }
    // Re-locate the child RTE and RelOptInfo
    childRTindex = appinfo.child_relid | 0;
    childRTE = root.simple_rte_array[childRTindex];
    childrel = root.simple_rel_array[childRTindex];
    // If set_append_rel_size() decided the parent appendrel was
    // parallel-unsafe at some point after visiting this child rel, we
    // need to propagate the unsafety marking down to the child, so that
    // we don't generate useless partial paths for it.  Also, zap any
    // partial paths that already exist from places such as
    // set_subquery_pathlist().
    if (!rel.consider_parallel) {
      childrel.partial_pathlist = null;
      childrel.consider_parallel = false;
    }
    // Compute the child's access paths.
    set_rel_pathlist(root, childrel, childRTindex >>> 0, childRTE);
    // If child is dummy, ignore it.
    if (is_dummy_rel(childrel)) {
      continue;
    }
    // Child is live, so add it to the live_childrels list for use below.
    live_childrels = lappend(live_childrels, childrel);
  }
  // Add paths to the append relation.
  add_paths_to_append_rel(root, rel, live_childrels);
}

/**
 * set_grouped_rel_pathlist
 *   If a grouped relation for the given 'rel' exists, build partial
 *   aggregation paths for it.
 */
export function set_grouped_rel_pathlist(root: PlannerInfo, rel: RelOptInfo): void {
  let grouped_rel: RelOptInfo = null;
  // If there are no aggregate expressions or grouping expressions, eager
  // aggregation is not possible.
  if (root.agg_clause_list === null || root.group_expr_list === null) {
    return;
  }
  // Add paths to the grouped base relation if one exists.
  grouped_rel = rel.grouped_rel;
  if (grouped_rel) {
    generate_grouped_paths(root, grouped_rel, rel);
    set_cheapest(grouped_rel);
  }
}

/**
 * add_paths_to_append_rel
 *   Generate paths for the given append relation given the set of non-dummy
 *   child rels.
 *
 * The function collects all parameterizations and orderings supported by the
 * non-dummy children. For every such parameterization or ordering, it creates
 * an append path collecting one path from each non-dummy child with given
 * parameterization or ordering. Similarly it collects partial paths from
 * non-dummy children to create partial append paths.
 */
export function add_paths_to_append_rel(root: PlannerInfo, rel: RelOptInfo, live_childrels: List): void {
  let unparameterized_valid: boolean = true;
  let startup_valid: boolean = true;
  let partial_only_valid: boolean = true;
  let parallel_append_valid: boolean = true;
  let all_child_pathkeys: List = null;
  let all_child_outers: List = null;
  let l: ListCell = null;
  let partial_rows: number = -1;
  // If appropriate, consider parallel append
  parallel_append_valid = enable_parallel_append && rel.consider_parallel;
  const parallel_append = new AppendPathInput();
  const partial_only = new AppendPathInput();
  const startup = new AppendPathInput();
  const unparameterized = new AppendPathInput();
  // For every non-dummy child, remember the cheapest path.  Also, identify
  // all pathkeys (orderings) and parameterizations (required_outer sets)
  // available for the non-dummy member relations.
  for (let l__state = { l: live_childrels, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const childrel: RelOptInfo = l.ptr_value;
    let lcp: ListCell = null;
    let cheapest_partial_path: Path = null;
    // If child has an unparameterized cheapest-total path, add that to
    // the unparameterized Append path we are constructing for the parent.
    // If not, there's no workable unparameterized path.
    //
    // With partitionwise aggregates, the child rel's pathlist may be
    // empty, so don't assume that a path exists here.
    if (childrel.pathlist !== null && childrel.cheapest_total_path.param_info === null) {
      accumulate_append_subpath(childrel.cheapest_total_path, unparameterized.subpaths$, null, unparameterized.child_append_relid_sets$);
    } else {
      unparameterized_valid = false;
    }
    // When the planner is considering cheap startup plans, we'll also
    // collect all the cheapest_startup_paths (if set) and build an
    // AppendPath containing those as subpaths.
    if (rel.consider_startup && childrel.cheapest_startup_path !== null) {
      let cheapest_path: Path = null;
      // With an indication of how many tuples the query should provide,
      // the optimizer tries to choose the path optimal for that
      // specific number of tuples.
      if (root.tuple_fraction > 0) {
        cheapest_path = get_cheapest_fractional_path(childrel, root.tuple_fraction);
      } else {
        cheapest_path = childrel.cheapest_startup_path;
      }
      // cheapest_startup_path must not be a parameterized path.
      accumulate_append_subpath(cheapest_path, startup.subpaths$, null, startup.child_append_relid_sets$);
    } else {
      startup_valid = false;
    }
    // Same idea, but for a partial plan.
    if (childrel.partial_pathlist !== null) {
      cheapest_partial_path = list_nth_cell(childrel.partial_pathlist, 0).ptr_value;
      accumulate_append_subpath(cheapest_partial_path, partial_only.partial_subpaths$, null, partial_only.child_append_relid_sets$);
    } else {
      partial_only_valid = false;
    }
    // Same idea, but for a parallel append mixing partial and non-partial
    // paths.
    if (parallel_append_valid) {
      let nppath: Path = null;
      nppath = get_cheapest_parallel_safe_total_inner(childrel.pathlist);
      if (cheapest_partial_path === null && nppath === null) {
        // Neither a partial nor a parallel-safe path?  Forget it.
        parallel_append_valid = false;
      } else if (nppath === null || cheapest_partial_path !== null && cheapest_partial_path.total_cost < nppath.total_cost) {
        // Partial path is cheaper or the only option.
        accumulate_append_subpath(cheapest_partial_path, parallel_append.partial_subpaths$, parallel_append.subpaths$, parallel_append.child_append_relid_sets$);
      } else {
        // Either we've got only a non-partial path, or we think that
        // a single backend can execute the best non-partial path
        // faster than all the parallel backends working together can
        // execute the best partial path.
        //
        // It might make sense to be more aggressive here.  Even if
        // the best non-partial path is more expensive than the best
        // partial path, it could still be better to choose the
        // non-partial path if there are several such paths that can
        // be given to different workers.  For now, we don't try to
        // figure that out.
        accumulate_append_subpath(nppath, parallel_append.subpaths$, null, parallel_append.child_append_relid_sets$);
      }
    }
    // Collect lists of all the available path orderings and
    // parameterizations for all the children.  We use these as a
    // heuristic to indicate which sort orderings and parameterizations we
    // should build Append and MergeAppend paths for.
    for (let lcp__state = { l: childrel.pathlist, i: 0 } as ForEachState; lcp__state.l !== null && lcp__state.i < lcp__state.l.length ? (lcp = ListCell.at(lcp__state.l.elements, lcp__state.i), 1) : (lcp = null, 0); lcp__state.i++) {
      const childpath: Path = lcp.ptr_value;
      const childkeys: List = childpath.pathkeys;
      const childouter: Bitmapset = childpath.param_info ? childpath.param_info.ppi_req_outer : null;
      // Unsorted paths don't contribute to pathkey list
      if (childkeys !== null) {
        let lpk: ListCell = null;
        let found: boolean = false;
        // Have we already seen this ordering?
        for (let lpk__state = { l: all_child_pathkeys, i: 0 } as ForEachState; lpk__state.l !== null && lpk__state.i < lpk__state.l.length ? (lpk = ListCell.at(lpk__state.l.elements, lpk__state.i), 1) : (lpk = null, 0); lpk__state.i++) {
          const existing_pathkeys: List = lpk.ptr_value;
          if (compare_pathkeys(existing_pathkeys, childkeys) === PATHKEYS_EQUAL) {
            found = true;
            break;
          }
        }
        if (!found) {
          // No, so add it to all_child_pathkeys
          all_child_pathkeys = lappend(all_child_pathkeys, childkeys);
        }
      }
      // Unparameterized paths don't contribute to param-set list
      if (childouter) {
        let lco: ListCell = null;
        let found: boolean = false;
        // Have we already seen this param set?
        for (let lco__state = { l: all_child_outers, i: 0 } as ForEachState; lco__state.l !== null && lco__state.i < lco__state.l.length ? (lco = ListCell.at(lco__state.l.elements, lco__state.i), 1) : (lco = null, 0); lco__state.i++) {
          const existing_outers: Bitmapset = lco.ptr_value;
          if (bms_equal(existing_outers, childouter)) {
            found = true;
            break;
          }
        }
        if (!found) {
          // No, so add it to all_child_outers
          all_child_outers = lappend(all_child_outers, childouter);
        }
      }
    }
  }
  // If we found unparameterized paths for all children, build an unordered,
  // unparameterized Append path for the rel.  (Note: this is correct even
  // if we have zero or one live subpath due to constraint exclusion.)
  if (unparameterized_valid) {
    add_path(rel, create_append_path(root, rel, unparameterized.$clone(), null, null, 0, false, -1));
  }
  // build an AppendPath for the cheap startup paths, if valid
  if (startup_valid) {
    add_path(rel, create_append_path(root, rel, startup.$clone(), null, null, 0, false, -1));
  }
  // Consider an append of unordered, unparameterized partial paths.  Make
  // it parallel-aware if possible.
  if (partial_only_valid && partial_only.partial_subpaths !== null) {
    let appendpath: AppendPath = null;
    let lc: ListCell = null;
    let parallel_workers: number = 0;
    // Find the highest number of workers requested for any subpath.
    for (let lc__state = { l: partial_only.partial_subpaths, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const path: Path = lc.ptr_value;
      parallel_workers = parallel_workers > path.parallel_workers ? parallel_workers : path.parallel_workers;
    }
    // If the use of parallel append is permitted, always request at least
    // log2(# of children) workers.  We assume it can be useful to have
    // extra workers in this case because they will be spread out across
    // the children.  The precise formula is just a guess, but we don't
    // want to end up with a radically different answer for a table with N
    // partitions vs. an unpartitioned table with the same data, so the
    // use of some kind of log-scaling here seems to make some sense.
    if (enable_parallel_append) {
      parallel_workers = parallel_workers > pg_leftmost_one_pos32(list_length(live_childrels) >>> 0) + 1 ? parallel_workers : pg_leftmost_one_pos32(list_length(live_childrels) >>> 0) + 1;
      parallel_workers = parallel_workers < max_parallel_workers_per_gather ? parallel_workers : max_parallel_workers_per_gather;
    }
    // Generate a partial append path.
    appendpath = create_append_path(root, rel, partial_only.$clone(), null, null, parallel_workers, enable_parallel_append, -1);
    // Make sure any subsequent partial paths use the same row count
    // estimate.
    partial_rows = appendpath.rows;
    // Add the path.
    add_partial_path(rel, appendpath);
  }
  // Consider a parallel-aware append using a mix of partial and non-partial
  // paths.  (This only makes sense if there's at least one child which has
  // a non-partial path that is substantially cheaper than any partial path;
  // otherwise, we should use the append path added in the previous step.)
  if (parallel_append_valid && parallel_append.subpaths !== null) {
    let appendpath: AppendPath = null;
    let lc: ListCell = null;
    let parallel_workers: number = 0;
    // Find the highest number of workers requested for any partial
    // subpath.
    for (let lc__state = { l: parallel_append.partial_subpaths, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const path: Path = lc.ptr_value;
      parallel_workers = parallel_workers > path.parallel_workers ? parallel_workers : path.parallel_workers;
    }
    // Same formula here as above.  It's even more important in this
    // instance because the non-partial paths won't contribute anything to
    // the planned number of parallel workers.
    parallel_workers = parallel_workers > pg_leftmost_one_pos32(list_length(live_childrels) >>> 0) + 1 ? parallel_workers : pg_leftmost_one_pos32(list_length(live_childrels) >>> 0) + 1;
    parallel_workers = parallel_workers < max_parallel_workers_per_gather ? parallel_workers : max_parallel_workers_per_gather;
    appendpath = create_append_path(root, rel, parallel_append.$clone(), null, null, parallel_workers, true, partial_rows);
    add_partial_path(rel, appendpath);
  }
  // Also build unparameterized ordered append paths based on the collected
  // list of child pathkeys.
  if (unparameterized_valid) {
    generate_orderedappend_paths(root, rel, live_childrels, all_child_pathkeys);
  }
  // Build Append paths for each parameterization seen among the child rels.
  // (This may look pretty expensive, but in most cases of practical
  // interest, the child rels will expose mostly the same parameterizations,
  // so that not that many cases actually get considered here.)
  //
  // The Append node itself cannot enforce quals, so all qual checking must
  // be done in the child paths.  This means that to have a parameterized
  // Append path, we must have the exact same parameterization for each
  // child path; otherwise some children might be failing to check the
  // moved-down quals.  To make them match up, we can try to increase the
  // parameterization of lesser-parameterized paths.
  for (let l__state = { l: all_child_outers, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const required_outer: Bitmapset = l.ptr_value;
    let lcr: ListCell = null;
    let parameterized_valid: boolean = true;
    const parameterized = new AppendPathInput();
    // Select the child paths for an Append with this parameterization
    for (let lcr__state = { l: live_childrels, i: 0 } as ForEachState; lcr__state.l !== null && lcr__state.i < lcr__state.l.length ? (lcr = ListCell.at(lcr__state.l.elements, lcr__state.i), 1) : (lcr = null, 0); lcr__state.i++) {
      const childrel: RelOptInfo = lcr.ptr_value;
      let subpath: Path = null;
      if (childrel.pathlist === null) {
        // failed to make a suitable path for this child
        parameterized_valid = false;
        break;
      }
      subpath = get_cheapest_parameterized_child_path(root, childrel, required_outer);
      if (subpath === null) {
        // failed to make a suitable path for this child
        parameterized_valid = false;
        break;
      }
      accumulate_append_subpath(subpath, parameterized.subpaths$, null, parameterized.child_append_relid_sets$);
    }
    if (parameterized_valid) {
      add_path(rel, create_append_path(root, rel, parameterized.$clone(), null, required_outer, 0, false, -1));
    }
  }
  // When there is only a single child relation, the Append path can inherit
  // any ordering available for the child rel's path, so that it's useful to
  // consider ordered partial paths.  Above we only considered the cheapest
  // partial path for each child, but let's also make paths using any
  // partial paths that have pathkeys.
  if (list_length(live_childrels) === 1) {
    const childrel: RelOptInfo = list_nth_cell(live_childrels, 0).ptr_value;
    // skip the cheapest partial path, since we already used that above
    for (let l__state = for_each_from_setup(childrel.partial_pathlist, 1); l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const path: Path = l.ptr_value;
      let appendpath: AppendPath = null;
      // skip paths with no pathkeys.
      if (path.pathkeys === null) {
        continue;
      }
      const append = new AppendPathInput();
      append.partial_subpaths = list_make1_impl(T_List, list_make_ptr_cell(path));
      appendpath = create_append_path(root, rel, append.$clone(), null, null, path.parallel_workers, true, partial_rows);
      add_partial_path(rel, appendpath);
    }
  }
}

/**
 * generate_orderedappend_paths
 *   Generate ordered append paths for an append relation
 *
 * Usually we generate MergeAppend paths here, but there are some special
 * cases where we can generate simple Append paths, because the subpaths
 * can provide tuples in the required order already.
 *
 * We generate a path for each ordering (pathkey list) appearing in
 * all_child_pathkeys.
 *
 * We consider the cheapest-startup and cheapest-total cases, and also the
 * cheapest-fractional case when not all tuples need to be retrieved.  For each
 * interesting ordering, we collect all the cheapest startup subpaths, all the
 * cheapest total paths, and, if applicable, all the cheapest fractional paths,
 * and build a suitable path for each case.
 *
 * We don't currently generate any parameterized ordered paths here.  While
 * it would not take much more code here to do so, it's very unclear that it
 * is worth the planning cycles to investigate such paths: there's little
 * use for an ordered path on the inside of a nestloop.  In fact, it's likely
 * that the current coding of add_path would reject such paths out of hand,
 * because add_path gives no credit for sort ordering of parameterized paths,
 * and a parameterized MergeAppend is going to be more expensive than the
 * corresponding parameterized Append path.  If we ever try harder to support
 * parameterized mergejoin plans, it might be worth adding support for
 * parameterized paths here to feed such joins.  (See notes in
 * optimizer/README for why that might not ever happen, though.)
 */
export function generate_orderedappend_paths(root: PlannerInfo, rel: RelOptInfo, live_childrels: List, all_child_pathkeys: List): void {
  let lcp: ListCell = null;
  let partition_pathkeys: List = null;
  let partition_pathkeys_desc: List = null;
  const partition_pathkeys_partial = [true];
  const partition_pathkeys_desc_partial = [true];
  // Some partitioned table setups may allow us to use an Append node
  // instead of a MergeAppend.  This is possible in cases such as RANGE
  // partitioned tables where it's guaranteed that an earlier partition must
  // contain rows which come earlier in the sort order.  To detect whether
  // this is relevant, build pathkey descriptions of the partition ordering,
  // for both forward and reverse scans.
  if (rel.part_scheme !== null && (rel.reloptkind === RELOPT_BASEREL || rel.reloptkind === RELOPT_OTHER_MEMBER_REL) && partitions_are_ordered(rel.boundinfo, rel.live_parts)) {
    partition_pathkeys = build_partition_pathkeys(root, rel, ForwardScanDirection, partition_pathkeys_partial);
    partition_pathkeys_desc = build_partition_pathkeys(root, rel, 4294967295, partition_pathkeys_desc_partial);
    // You might think we should truncate_useless_pathkeys here, but
    // allowing partition keys which are a subset of the query's pathkeys
    // can often be useful.  For example, consider a table partitioned by
    // RANGE (a, b), and a query with ORDER BY a, b, c.  If we have child
    // paths that can produce the a, b, c ordering (perhaps via indexes on
    // (a, b, c)) then it works to consider the appendrel output as
    // ordered by a, b, c.
  }
  // Now consider each interesting sort ordering
  for (let lcp__state = { l: all_child_pathkeys, i: 0 } as ForEachState; lcp__state.l !== null && lcp__state.i < lcp__state.l.length ? (lcp = ListCell.at(lcp__state.l.elements, lcp__state.i), 1) : (lcp = null, 0); lcp__state.i++) {
    const pathkeys: List = lcp.ptr_value;
    let startup_neq_total: boolean = false;
    let fraction_neq_total: boolean = false;
    let match_partition_order: boolean = false;
    let match_partition_order_desc: boolean = false;
    let end_index: number = 0;
    let first_index: number = 0;
    let direction: number = 0;
    // Determine if this sort ordering matches any partition pathkeys we
    // have, for both ascending and descending partition order.  If the
    // partition pathkeys happen to be contained in pathkeys then it still
    // works, as described above, providing that the partition pathkeys
    // are complete and not just a prefix of the partition keys.  (In such
    // cases we'll be relying on the child paths to have sorted the
    // lower-order columns of the required pathkeys.)
    match_partition_order = pathkeys_contained_in(pathkeys, partition_pathkeys) || !partition_pathkeys_partial[0] && pathkeys_contained_in(partition_pathkeys, pathkeys);
    match_partition_order_desc = !match_partition_order && (pathkeys_contained_in(pathkeys, partition_pathkeys_desc) || !partition_pathkeys_desc_partial[0] && pathkeys_contained_in(partition_pathkeys_desc, pathkeys));
    // When the required pathkeys match the reverse of the partition
    // order, we must build the list of paths in reverse starting with the
    // last matching partition first.  We can get away without making any
    // special cases for this in the loop below by just looping backward
    // over the child relations in this case.
    if (match_partition_order_desc) {
      // loop backward
      first_index = list_length(live_childrels) - 1;
      end_index = -1;
      direction = -1;
      // Set this to true to save us having to check for
      // match_partition_order_desc in the loop below.
      match_partition_order = true;
    } else {
      // for all other case, loop forward
      first_index = 0;
      end_index = list_length(live_childrels);
      direction = 1;
    }
    const fractional = new AppendPathInput();
    const total = new AppendPathInput();
    const startup = new AppendPathInput();
    // Select the child paths for this ordering...
    for (let i: number = first_index; i !== end_index; i += direction) {
      const childrel: RelOptInfo = list_nth(live_childrels, i);
      let cheapest_startup: Path = null;
      let cheapest_total: Path = null;
      let cheapest_fractional: Path = null;
      // Locate the right paths, if they are available.
      cheapest_startup = get_cheapest_path_for_pathkeys(childrel.pathlist, pathkeys, null, STARTUP_COST, false);
      cheapest_total = get_cheapest_path_for_pathkeys(childrel.pathlist, pathkeys, null, TOTAL_COST, false);
      // If we can't find any paths with the right order just use the
      // cheapest-total path; we'll have to sort it later.
      if (cheapest_startup === null || cheapest_total === null) {
        cheapest_startup = cheapest_total = childrel.cheapest_total_path;
        // Assert we do have an unparameterized path for this child
      }
      // When building a fractional path, determine a cheapest
      // fractional path for each child relation too. Looking at startup
      // and total costs is not enough, because the cheapest fractional
      // path may be dominated by two separate paths (one for startup,
      // one for total).
      //
      // When needed (building fractional path), determine the cheapest
      // fractional path too.
      if (root.tuple_fraction > 0) {
        let path_fraction: number = root.tuple_fraction;
        // We should not have a dummy child relation here.  However,
        // we cannot use childrel->rows to compute the tuple fraction,
        // as childrel can be an upper relation with an unset row
        // estimate.  Instead, we use the row estimate from the
        // cheapest_total path, which should already have been forced
        // to a sane value.
        // Convert absolute limit to a path fraction
        if (path_fraction >= 1) {
          path_fraction /= cheapest_total.rows;
        }
        cheapest_fractional = get_cheapest_fractional_path_for_pathkeys(childrel.pathlist, pathkeys, null, path_fraction);
        // If we found no path with matching pathkeys, use the
        // cheapest total path instead.
        //
        // XXX We might consider partially sorted paths too (with an
        // incremental sort on top). But we'd have to build all the
        // incremental paths, do the costing etc.
        //
        // Also, notice whether we actually have different paths for
        // the "fractional" and "total" cases.  This helps avoid
        // generating two identical ordered append paths.
        if (cheapest_fractional === null) {
          cheapest_fractional = cheapest_total;
        } else if (cheapest_fractional !== cheapest_total) {
          fraction_neq_total = true;
        }
      }
      // Notice whether we actually have different paths for the
      // "cheapest" and "total" cases.  This helps avoid generating two
      // identical ordered append paths.
      if (cheapest_startup !== cheapest_total) {
        startup_neq_total = true;
      }
      // Collect the appropriate child paths.  The required logic varies
      // for the Append and MergeAppend cases.
      if (match_partition_order) {
        // We're going to make a plain Append path.  We don't need
        // most of what accumulate_append_subpath would do, but we do
        // want to cut out child Appends or MergeAppends if they have
        // just a single subpath (and hence aren't doing anything
        // useful).
        cheapest_startup = get_singleton_append_subpath(cheapest_startup, startup.child_append_relid_sets$);
        cheapest_total = get_singleton_append_subpath(cheapest_total, total.child_append_relid_sets$);
        startup.subpaths = lappend(startup.subpaths, cheapest_startup);
        total.subpaths = lappend(total.subpaths, cheapest_total);
        if (cheapest_fractional) {
          cheapest_fractional = get_singleton_append_subpath(cheapest_fractional, fractional.child_append_relid_sets$);
          fractional.subpaths = lappend(fractional.subpaths, cheapest_fractional);
        }
      } else {
        // Otherwise, rely on accumulate_append_subpath to collect the
        // child paths for the MergeAppend.
        accumulate_append_subpath(cheapest_startup, startup.subpaths$, null, startup.child_append_relid_sets$);
        accumulate_append_subpath(cheapest_total, total.subpaths$, null, total.child_append_relid_sets$);
        if (cheapest_fractional) {
          accumulate_append_subpath(cheapest_fractional, fractional.subpaths$, null, fractional.child_append_relid_sets$);
        }
      }
    }
    // ... and build the Append or MergeAppend paths
    if (match_partition_order) {
      // We only need Append
      add_path(rel, create_append_path(root, rel, startup.$clone(), pathkeys, null, 0, false, -1));
      if (startup_neq_total) {
        add_path(rel, create_append_path(root, rel, total.$clone(), pathkeys, null, 0, false, -1));
      }
      if (fractional.subpaths !== null && fraction_neq_total) {
        add_path(rel, create_append_path(root, rel, fractional.$clone(), pathkeys, null, 0, false, -1));
      }
    } else {
      // We need MergeAppend
      add_path(rel, create_merge_append_path(root, rel, startup.subpaths, startup.child_append_relid_sets, pathkeys, null));
      if (startup_neq_total) {
        add_path(rel, create_merge_append_path(root, rel, total.subpaths, total.child_append_relid_sets, pathkeys, null));
      }
      if (fractional.subpaths !== null && fraction_neq_total) {
        add_path(rel, create_merge_append_path(root, rel, fractional.subpaths, fractional.child_append_relid_sets, pathkeys, null));
      }
    }
  }
}

/**
 * get_cheapest_parameterized_child_path
 *   Get cheapest path for this relation that has exactly the requested
 *   parameterization.
 *
 * Returns NULL if unable to create such a path.
 */
export function get_cheapest_parameterized_child_path(root: PlannerInfo, rel: RelOptInfo, required_outer: Bitmapset): Path {
  let cheapest: Path = null;
  let lc: ListCell = null;
  // Look up the cheapest existing path with no more than the needed
  // parameterization.  If it has exactly the needed parameterization, we're
  // done.
  cheapest = get_cheapest_path_for_pathkeys(rel.pathlist, null, required_outer, TOTAL_COST, false);
  if (bms_equal(cheapest.param_info ? cheapest.param_info.ppi_req_outer : null, required_outer)) {
    return cheapest;
  }
  // Otherwise, we can "reparameterize" an existing path to match the given
  // parameterization, which effectively means pushing down additional
  // joinquals to be checked within the path's scan.  However, some existing
  // paths might check the available joinquals already while others don't;
  // therefore, it's not clear which existing path will be cheapest after
  // reparameterization.  We have to go through them all and find out.
  cheapest = null;
  for (let lc__state = { l: rel.pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let path: Path = lc.ptr_value;
    // Can't use it if it needs more than requested parameterization
    if (!bms_is_subset(path.param_info ? path.param_info.ppi_req_outer : null, required_outer)) {
      continue;
    }
    // Reparameterization can only increase the path's cost, so if it's
    // already more expensive than the current cheapest, forget it.
    if (cheapest !== null && compare_path_costs(cheapest, path, TOTAL_COST) <= 0) {
      continue;
    }
    // Reparameterize if needed, then recheck cost
    if (!bms_equal(path.param_info ? path.param_info.ppi_req_outer : null, required_outer)) {
      path = reparameterize_path(root, path, required_outer, 1);
      if (path === null) {
        continue;
      }
      // failed to reparameterize this one
      if (cheapest !== null && compare_path_costs(cheapest, path, TOTAL_COST) <= 0) {
        continue;
      }
    }
    // We have a new best path
    cheapest = path;
  }
  // Return the best path, or NULL if we found no suitable candidate
  return cheapest;
}

/**
 * accumulate_append_subpath
 *   Add a subpath to the list being built for an Append or MergeAppend.
 *
 * It's possible that the child is itself an Append or MergeAppend path, in
 * which case we can "cut out the middleman" and just add its child paths to
 * our own list.  (We don't try to do this earlier because we need to apply
 * both levels of transformation to the quals.)
 *
 * Note that if we omit a child MergeAppend in this way, we are effectively
 * omitting a sort step, which seems fine: if the parent is to be an Append,
 * its result would be unsorted anyway, while if the parent is to be a
 * MergeAppend, there's no point in a separate sort on a child.
 *
 * Normally, either path is a partial path and subpaths is a list of partial
 * paths, or else path is a non-partial plan and subpaths is a list of those.
 * However, if path is a parallel-aware Append, then we add its partial path
 * children to subpaths and the rest to special_subpaths.  If the latter is
 * NULL, we don't flatten the path at all (unless it contains only partial
 * paths).
 */
export function accumulate_append_subpath(path: Path, subpaths: Arr<List>, special_subpaths: Arr<List>, child_append_relid_sets: Arr<List>): void {
  if ((path as any as Node).type === T_AppendPath) {
    const apath: AppendPath = path as any as AppendPath;
    if (!apath.parallel_aware || apath.first_partial_path === 0) {
      subpaths[0] = list_concat(subpaths[0], apath.subpaths);
      child_append_relid_sets[0] = lappend(child_append_relid_sets[0], path.parent.relids);
      child_append_relid_sets[0] = list_concat(child_append_relid_sets[0], apath.child_append_relid_sets);
      return;
    } else if (special_subpaths !== null) {
      let new_special_subpaths: List = null;
      // Split Parallel Append into partial and non-partial subpaths
      subpaths[0] = list_concat(subpaths[0], list_copy_tail(apath.subpaths, apath.first_partial_path));
      new_special_subpaths = list_copy_head(apath.subpaths, apath.first_partial_path);
      special_subpaths[0] = list_concat(special_subpaths[0], new_special_subpaths);
      child_append_relid_sets[0] = lappend(child_append_relid_sets[0], path.parent.relids);
      child_append_relid_sets[0] = list_concat(child_append_relid_sets[0], apath.child_append_relid_sets);
      return;
    }
  } else if ((path as any as Node).type === T_MergeAppendPath) {
    const mpath: MergeAppendPath = path as any as MergeAppendPath;
    subpaths[0] = list_concat(subpaths[0], mpath.subpaths);
    child_append_relid_sets[0] = lappend(child_append_relid_sets[0], path.parent.relids);
    child_append_relid_sets[0] = list_concat(child_append_relid_sets[0], mpath.child_append_relid_sets);
    return;
  }
  subpaths[0] = lappend(subpaths[0], path);
}

/**
 * get_singleton_append_subpath
 *   Returns the single subpath of an Append/MergeAppend, or just
 *   return 'path' if it's not a single sub-path Append/MergeAppend.
 *
 * As a side effect, whenever we return a single subpath rather than the
 * original path, add the relid sets for the original path to
 * child_append_relid_sets, so that those relids don't entirely disappear
 * from the final plan.
 *
 * Note: 'path' must not be a parallel-aware path.
 */
export function get_singleton_append_subpath(path: Path, child_append_relid_sets: Arr<List>): Path {
  if ((path as any as Node).type === T_AppendPath) {
    const apath: AppendPath = path as any as AppendPath;
    if (list_length(apath.subpaths) === 1) {
      child_append_relid_sets[0] = lappend(child_append_relid_sets[0], path.parent.relids);
      child_append_relid_sets[0] = list_concat(child_append_relid_sets[0], apath.child_append_relid_sets);
      return list_nth_cell(apath.subpaths, 0).ptr_value;
    }
  } else if ((path as any as Node).type === T_MergeAppendPath) {
    const mpath: MergeAppendPath = path as any as MergeAppendPath;
    if (list_length(mpath.subpaths) === 1) {
      child_append_relid_sets[0] = lappend(child_append_relid_sets[0], path.parent.relids);
      child_append_relid_sets[0] = list_concat(child_append_relid_sets[0], mpath.child_append_relid_sets);
      return list_nth_cell(mpath.subpaths, 0).ptr_value;
    }
  }
  return path;
}

/**
 * set_dummy_rel_pathlist
 *   Build a dummy path for a relation that's been excluded by constraints
 *
 * Rather than inventing a special "dummy" path type, we represent this as an
 * AppendPath with no members (see also IS_DUMMY_APPEND/IS_DUMMY_REL macros).
 *
 * (See also mark_dummy_rel, which does basically the same thing, but is
 * typically used to change a rel into dummy state after we already made
 * paths for it.)
 */
export function set_dummy_rel_pathlist(rel: RelOptInfo): void {
  // Set dummy size estimates --- we leave attr_widths[] as zeroes
  rel.rows = 0;
  rel.reltarget.width = 0;
  // Discard any pre-existing paths; no further need for them
  rel.pathlist = null;
  rel.partial_pathlist = null;
  const in_ = new AppendPathInput();
  // Set up the dummy path
  add_path(rel, create_append_path(null, rel, in_.$clone(), null, rel.lateral_relids, 0, false, -1));
  // We set the cheapest-path fields immediately, just in case they were
  // pointing at some discarded path.  This is redundant in current usage
  // because set_rel_pathlist will do it later, but it's cheap so we keep it
  // for safety and consistency with mark_dummy_rel.
  set_cheapest(rel);
}

/**
 * find_window_run_conditions
 *   Determine if 'wfunc' is really a WindowFunc and call its prosupport
 *   function to determine the function's monotonic properties.  We then
 *   see if 'opexpr' can be used to short-circuit execution.
 *
 * For example row_number() over (order by ...) always produces a value one
 * higher than the previous.  If someone has a window function in a subquery
 * and has a WHERE clause in the outer query to filter rows <= 10, then we may
 * as well stop processing the windowagg once the row number reaches 11.  Here
 * we check if 'opexpr' might help us to stop doing needless extra processing
 * in WindowAgg nodes.
 *
 * '*keep_original' is set to true if the caller should also use 'opexpr' for
 * its original purpose.  This is set to false if the caller can assume that
 * the run condition will handle all of the required filtering.
 *
 * Returns true if 'opexpr' was found to be useful and was added to the
 * WindowFunc's runCondition.  We also set *keep_original accordingly and add
 * 'attno' to *run_cond_attrs offset by FirstLowInvalidHeapAttributeNumber.
 * If the 'opexpr' cannot be used then we set *keep_original to true and
 * return false.
 */
export function find_window_run_conditions(subquery: Query, attno: AttrNumber, wfunc: WindowFunc, opexpr: OpExpr, wfunc_left: boolean, keep_original: Arr<boolean>, run_cond_attrs: Arr<Bitmapset>): boolean {
  let prosupport: Oid = 0;
  let otherexpr: Expr = null;
  let res: SupportRequestWFuncMonotonic = null;
  let wclause: WindowClause = null;
  let opinfos: List = null;
  let runopexpr: OpExpr = null;
  let runoperator: Oid = 0;
  let lc: ListCell = null;
  keep_original[0] = true;
  while ((wfunc as any as Node).type === T_RelabelType) {
    wfunc = (wfunc as any as RelabelType).arg as any as WindowFunc;
  }
  // we can only work with window functions
  if ((wfunc as any as Node).type !== T_WindowFunc) {
    return false;
  }
  // can't use it if there are subplans in the WindowFunc
  if (contain_subplans(wfunc as any as Node)) {
    return false;
  }
  prosupport = get_func_support(wfunc.winfnoid);
  // Check if there's a support function for 'wfunc'
  if (prosupport === 0) {
    return false;
  }
  // get the Expr from the other side of the OpExpr
  if (wfunc_left) {
    otherexpr = list_nth_cell(opexpr.args, 1).ptr_value;
  } else {
    otherexpr = list_nth_cell(opexpr.args, 0).ptr_value;
  }
  // The value being compared must not change during the evaluation of the
  // window partition.
  if (!is_pseudo_constant_clause(otherexpr as any as Node)) {
    return false;
  }
  // find the window clause belonging to the window function
  wclause = list_nth(subquery.windowClause, (wfunc.winref - 1) >>> 0 | 0);
  const req = new SupportRequestWFuncMonotonic();
  req.type = T_SupportRequestWFuncMonotonic;
  req.window_func = wfunc;
  req.window_clause = wclause;
  // call the support function
  res = DatumGetPointer(OidFunctionCall1Coll(prosupport, 0, req ?? 0));
  // Nothing to do if the function is neither monotonically increasing nor
  // monotonically decreasing.
  if (res === null || res.monotonic === MONOTONICFUNC_NONE) {
    return false;
  }
  runopexpr = null;
  runoperator = InvalidOid;
  opinfos = get_op_index_interpretation(opexpr.opno);
  for (let lc__state = { l: opinfos, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const opinfo: OpIndexInterpretation = lc.ptr_value;
    const cmptype: CompareType = opinfo.cmptype;
    // handle < / <=
    if (cmptype === COMPARE_LT || cmptype === COMPARE_LE) {
      // < / <= is supported for monotonically increasing functions in
      // the form <wfunc> op <pseudoconst> and <pseudoconst> op <wfunc>
      // for monotonically decreasing functions.
      if (wfunc_left && (res.monotonic & MONOTONICFUNC_INCREASING) !== 0 || !wfunc_left && (res.monotonic & MONOTONICFUNC_DECREASING) !== 0) {
        keep_original[0] = false;
        runopexpr = opexpr;
        runoperator = opexpr.opno;
      }
      break;
    // handle > / >=
    } else if (cmptype === COMPARE_GT || cmptype === COMPARE_GE) {
      // > / >= is supported for monotonically decreasing functions in
      // the form <wfunc> op <pseudoconst> and <pseudoconst> op <wfunc>
      // for monotonically increasing functions.
      if (wfunc_left && (res.monotonic & MONOTONICFUNC_DECREASING) !== 0 || !wfunc_left && (res.monotonic & MONOTONICFUNC_INCREASING) !== 0) {
        keep_original[0] = false;
        runopexpr = opexpr;
        runoperator = opexpr.opno;
      }
      break;
    // handle =
    } else if (cmptype === COMPARE_EQ) {
      let newcmptype: CompareType = 0;
      // When both monotonically increasing and decreasing then the
      // return value of the window function will be the same each time.
      // We can simply use 'opexpr' as the run condition without
      // modifying it.
      if ((res.monotonic & MONOTONICFUNC_BOTH) === MONOTONICFUNC_BOTH) {
        keep_original[0] = false;
        runopexpr = opexpr;
        runoperator = opexpr.opno;
        break;
      }
      // When monotonically increasing we make a qual with <wfunc> <=
      // <value> or <value> >= <wfunc> in order to filter out values
      // which are above the value in the equality condition.  For
      // monotonically decreasing functions we want to filter values
      // below the value in the equality condition.
      if (res.monotonic & MONOTONICFUNC_INCREASING) {
        newcmptype = (wfunc_left ? COMPARE_LE : COMPARE_GE) >>> 0;
      } else {
        newcmptype = (wfunc_left ? COMPARE_GE : COMPARE_LE) >>> 0;
      }
      // We must keep the original equality qual
      keep_original[0] = true;
      runopexpr = opexpr;
      // determine the operator to use for the WindowFuncRunCondition
      runoperator = get_opfamily_member_for_cmptype(opinfo.opfamily_id, opinfo.oplefttype, opinfo.oprighttype, newcmptype);
      break;
    }
  }
  if (runopexpr !== null) {
    let wfuncrc: WindowFuncRunCondition = null;
    wfuncrc = makeNode(WindowFuncRunCondition, T_WindowFuncRunCondition);
    wfuncrc.opno = runoperator;
    wfuncrc.inputcollid = runopexpr.inputcollid;
    wfuncrc.wfunc_left = wfunc_left;
    wfuncrc.arg = copyObjectImpl(otherexpr);
    wfunc.runCondition = lappend(wfunc.runCondition, wfuncrc);
    // record that this attno was used in a run condition
    run_cond_attrs[0] = bms_add_member(run_cond_attrs[0], attno - FirstLowInvalidHeapAttributeNumber);
    return true;
  }
  // unsupported OpExpr
  return false;
}

/**
 * check_and_push_window_quals
 *   Check if 'clause' is a qual that can be pushed into a WindowFunc
 *   as a 'runCondition' qual.  These, when present, allow some unnecessary
 *   work to be skipped during execution.
 *
 * 'run_cond_attrs' will be populated with all targetlist resnos of subquery
 * targets (offset by FirstLowInvalidHeapAttributeNumber) that we pushed
 * window quals for.
 *
 * Returns true if the caller still must keep the original qual or false if
 * the caller can safely ignore the original qual because the WindowAgg node
 * will use the runCondition to stop returning tuples.
 */
export function check_and_push_window_quals(subquery: Query, clause: Node, run_cond_attrs: Arr<Bitmapset>): boolean {
  const opexpr: OpExpr = clause as any as OpExpr;
  const keep_original = [true];
  let var1: Var = null;
  let var2: Var = null;
  // We're only able to use OpExprs with 2 operands
  if ((opexpr as any as Node).type !== T_OpExpr) {
    return true;
  }
  if (list_length(opexpr.args) !== 2) {
    return true;
  }
  // Currently, we restrict this optimization to strict OpExprs.  The reason
  // for this is that during execution, once the runcondition becomes false,
  // we stop evaluating WindowFuncs.  To avoid leaving around stale window
  // function result values, we set them to NULL.  Having only strict
  // OpExprs here ensures that we properly filter out the tuples with NULLs
  // in the top-level WindowAgg.
  set_opfuncid(opexpr);
  if (!func_strict(opexpr.opfuncid)) {
    return true;
  }
  // Check for plain Vars that reference window functions in the subquery.
  // If we find any, we'll ask find_window_run_conditions() if 'opexpr' can
  // be used as part of the run condition.
  // Check the left side of the OpExpr
  var1 = list_nth_cell(opexpr.args, 0).ptr_value;
  if ((var1 as any as Node).type === T_Var && var1.varattno > 0) {
    const tle: TargetEntry = list_nth(subquery.targetList, var1.varattno - 1);
    const wfunc: WindowFunc = tle.expr as any as WindowFunc;
    if (find_window_run_conditions(subquery, tle.resno, wfunc, opexpr, true, keep_original, run_cond_attrs)) {
      return keep_original[0];
    }
  }
  // and check the right side
  var2 = list_nth_cell(opexpr.args, 1).ptr_value;
  if ((var2 as any as Node).type === T_Var && var2.varattno > 0) {
    const tle: TargetEntry = list_nth(subquery.targetList, var2.varattno - 1);
    const wfunc: WindowFunc = tle.expr as any as WindowFunc;
    if (find_window_run_conditions(subquery, tle.resno, wfunc, opexpr, false, keep_original, run_cond_attrs)) {
      return keep_original[0];
    }
  }
  return true;
}

/**
 * set_subquery_pathlist
 *   Generate SubqueryScan access paths for a subquery RTE
 *
 * We don't currently support generating parameterized paths for subqueries
 * by pushing join clauses down into them; it seems too expensive to re-plan
 * the subquery multiple times to consider different alternatives.
 * (XXX that could stand to be reconsidered, now that we use Paths.)
 * So the paths made here will be parameterized if the subquery contains
 * LATERAL references, otherwise not.  As long as that's true, there's no need
 * for a separate set_subquery_size phase: just make the paths right away.
 */
export function set_subquery_pathlist(root: PlannerInfo, rel: RelOptInfo, rti: Index, rte: RangeTblEntry): void {
  const parse: Query = root.parse;
  let subquery: Query = rte.subquery;
  let trivial_pathtarget: boolean = false;
  let required_outer: Bitmapset = null;
  let tuple_fraction: number = 0;
  let sub_final_rel: RelOptInfo = null;
  const run_cond_attrs = [null] as Arr<Bitmapset>;
  let lc: ListCell = null;
  let plan_name: Ptr = null;
  // Must copy the Query so that planning doesn't mess up the RTE contents
  // (really really need to fix the planner to not scribble on its input,
  // someday ... but see remove_unused_subquery_outputs to start with).
  subquery = copyObjectImpl(subquery);
  // If it's a LATERAL subquery, it might contain some Vars of the current
  // query level, requiring it to be treated as parameterized, even though
  // we don't support pushing down join quals into subqueries.
  required_outer = rel.lateral_relids;
  const safetyInfo = new pushdown_safety_info();
  // Zero out result area for subquery_is_pushdown_safe, so that it can set
  // flags as needed while recursing.  In particular, we need a workspace
  // for keeping track of the reasons why columns are unsafe to reference.
  // These reasons are stored in the bits inside unsafeFlags[i] when we
  // discover reasons that column i of the subquery is unsafe to be used in
  // a pushed-down qual.
  safetyInfo.unsafeFlags = palloc0((list_length(subquery.targetList) + 1) * 1);
  // If the subquery has the "security_barrier" flag, it means the subquery
  // originated from a view that must enforce row-level security.  Then we
  // must not push down quals that contain leaky functions.  (Ideally this
  // would be checked inside subquery_is_pushdown_safe, but since we don't
  // currently pass the RTE to that function, we must do it here.)
  safetyInfo.unsafeLeaky = rte.security_barrier;
  // If there are any restriction clauses that have been attached to the
  // subquery relation, consider pushing them down to become WHERE or HAVING
  // quals of the subquery itself.  This transformation is useful because it
  // may allow us to generate a better plan for the subquery than evaluating
  // all the subquery output rows and then filtering them.
  //
  // There are several cases where we cannot push down clauses. Restrictions
  // involving the subquery are checked by subquery_is_pushdown_safe().
  // Restrictions on individual clauses are checked by
  // qual_is_pushdown_safe().  Also, we don't want to push down
  // pseudoconstant clauses; better to have the gating node above the
  // subquery.
  //
  // Non-pushed-down clauses will get evaluated as qpquals of the
  // SubqueryScan node.
  //
  // XXX Are there any cases where we want to make a policy decision not to
  // push down a pushable qual, because it'd result in a worse plan?
  if (rel.baserestrictinfo !== null && subquery_is_pushdown_safe(subquery, subquery, safetyInfo)) {
    // OK to consider pushing down individual quals
    let upperrestrictlist: List = null;
    let l: ListCell = null;
    for (let l__state = { l: rel.baserestrictinfo, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const rinfo: RestrictInfo = l.ptr_value;
      const clause: Node = rinfo.clause as any as Node;
      if (rinfo.pseudoconstant) {
        upperrestrictlist = lappend(upperrestrictlist, rinfo);
        continue;
      }
      switch (qual_is_pushdown_safe(subquery, rti, rinfo, safetyInfo)) {
        case PUSHDOWN_SAFE:
          // Push it down
          subquery_push_qual(subquery, rte, rti, clause);
          break;
        case PUSHDOWN_WINDOWCLAUSE_RUNCOND:
          // Since we can't push the qual down into the subquery,
          // check if it happens to reference a window function.  If
          // so then it might be useful to use for the WindowAgg's
          // runCondition.
          if (!subquery.hasWindowFuncs || check_and_push_window_quals(subquery, clause, run_cond_attrs)) {
            // subquery has no window funcs or the clause is not a
            // suitable window run condition qual or it is, but
            // the original must also be kept in the upper query.
            upperrestrictlist = lappend(upperrestrictlist, rinfo);
          }
          break;
        case PUSHDOWN_UNSAFE:
          upperrestrictlist = lappend(upperrestrictlist, rinfo);
          break;
      }
    }
    rel.baserestrictinfo = upperrestrictlist;
    // We don't bother recomputing baserestrict_min_security
  }
  pfree(safetyInfo.unsafeFlags);
  // The upper query might not use all the subquery's output columns; if
  // not, we can simplify.  Pass the attributes that were pushed down into
  // WindowAgg run conditions to ensure we don't accidentally think those
  // are unused.
  remove_unused_subquery_outputs(subquery, rel, run_cond_attrs[0]);
  // We can safely pass the outer tuple_fraction down to the subquery if the
  // outer level has no joining, aggregation, or sorting to do. Otherwise
  // we'd better tell the subquery to plan for full retrieval. (XXX This
  // could probably be made more intelligent ...)
  if (parse.hasAggs || parse.groupClause !== null || parse.groupingSets !== null || root.hasHavingQual || parse.distinctClause !== null || parse.sortClause !== null || bms_membership(root.all_baserels) === BMS_MULTIPLE) {
    tuple_fraction = 0; // default case
  } else {
    tuple_fraction = root.tuple_fraction;
  }
  // plan_params should not be in use in current query level
  // Generate a subroot and Paths for the subquery
  plan_name = choose_plan_name(root.glob, rte.eref.aliasname, false);
  rel.subroot = subquery_planner(root.glob, subquery, plan_name, root, null, false, tuple_fraction, null);
  // Isolate the params needed by this specific subplan
  rel.subplan_params = root.plan_params;
  root.plan_params = null;
  // It's possible that constraint exclusion proved the subquery empty. If
  // so, it's desirable to produce an unadorned dummy path so that we will
  // recognize appropriate optimizations at this query level.
  sub_final_rel = fetch_upper_rel(rel.subroot, UPPERREL_FINAL, null);
  if (is_dummy_rel(sub_final_rel)) {
    set_dummy_rel_pathlist(rel);
    return;
  }
  // Mark rel with estimated output rows, width, etc.  Note that we have to
  // do this before generating outer-query paths, else cost_subqueryscan is
  // not happy.
  set_subquery_size_estimates(root, rel);
  // Also detect whether the reltarget is trivial, so that we can pass that
  // info to cost_subqueryscan (rather than re-deriving it multiple times).
  // It's trivial if it fetches all the subplan output columns in order.
  if (list_length(rel.reltarget.exprs) !== list_length(subquery.targetList)) {
    trivial_pathtarget = false;
  } else {
    trivial_pathtarget = true;
    for (let lc__state = { l: rel.reltarget.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const node: Node = lc.ptr_value;
      let var_: Var = null;
      if (node.type !== T_Var) {
        trivial_pathtarget = false;
        break;
      }
      var_ = node as any as Var;
      if (var_.varno >>> 0 !== rti || var_.varattno !== lc__state.i + 1) {
        trivial_pathtarget = false;
        break;
      }
    }
  }
  // For each Path that subquery_planner produced, make a SubqueryScanPath
  // in the outer query.
  for (let lc__state = { l: sub_final_rel.pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const subpath: Path = lc.ptr_value;
    let pathkeys: List = null;
    // Convert subpath's pathkeys to outer representation
    pathkeys = convert_subquery_pathkeys(root, rel, subpath.pathkeys, make_tlist_from_pathtarget(subpath.pathtarget));
    // Generate outer path using this subpath
    add_path(rel, create_subqueryscan_path(root, rel, subpath, trivial_pathtarget, pathkeys, required_outer));
  }
  // If outer rel allows parallelism, do same for partial paths.
  if (rel.consider_parallel && required_outer === null) {
    // If consider_parallel is false, there should be no partial paths.
    // Same for partial paths.
    for (let lc__state = { l: sub_final_rel.partial_pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const subpath: Path = lc.ptr_value;
      let pathkeys: List = null;
      // Convert subpath's pathkeys to outer representation
      pathkeys = convert_subquery_pathkeys(root, rel, subpath.pathkeys, make_tlist_from_pathtarget(subpath.pathtarget));
      // Generate outer path using this subpath
      add_partial_path(rel, create_subqueryscan_path(root, rel, subpath, trivial_pathtarget, pathkeys, required_outer));
    }
  }
}

/**
 * set_function_pathlist
 *   Build the (single) access path for a function RTE
 */
export function set_function_pathlist(root: PlannerInfo, rel: RelOptInfo, rte: RangeTblEntry): void {
  let required_outer: Bitmapset = null;
  let pathkeys: List = null;
  // We don't support pushing join clauses into the quals of a function
  // scan, but it could still have required parameterization due to LATERAL
  // refs in the function expression.
  required_outer = rel.lateral_relids;
  // The result is considered unordered unless ORDINALITY was used, in which
  // case it is ordered by the ordinal column (the last one).  See if we
  // care, by checking for uses of that Var in equivalence classes.
  if (rte.funcordinality) {
    const ordattno: AttrNumber = rel.max_attr;
    let var_: Var = null;
    let lc: ListCell = null;
    // Is there a Var for it in rel's targetlist?  If not, the query did
    // not reference the ordinality column, or at least not in any way
    // that would be interesting for sorting.
    for (let lc__state = { l: rel.reltarget.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const node: Var = lc.ptr_value;
      // checking varno/varlevelsup is just paranoia
      if ((node as any as Node).type === T_Var && node.varattno === ordattno && node.varno >>> 0 === rel.relid && node.varlevelsup === 0) {
        var_ = node;
        break;
      }
    }
    // Try to build pathkeys for this Var with int8 sorting.  We tell
    // build_expression_pathkey not to build any new equivalence class; if
    // the Var isn't already mentioned in some EC, it means that nothing
    // cares about the ordering.
    if (var_) {
      pathkeys = build_expression_pathkey(root, var_, Int8LessOperator, rel.relids, false);
    }
  }
  // Generate appropriate path
  add_path(rel, create_functionscan_path(root, rel, pathkeys, required_outer));
}

/**
 * set_values_pathlist
 *   Build the (single) access path for a VALUES RTE
 */
export function set_values_pathlist(root: PlannerInfo, rel: RelOptInfo, rte: RangeTblEntry): void {
  let required_outer: Bitmapset = null;
  // We don't support pushing join clauses into the quals of a values scan,
  // but it could still have required parameterization due to LATERAL refs
  // in the values expressions.
  required_outer = rel.lateral_relids;
  // Generate appropriate path
  add_path(rel, create_valuesscan_path(root, rel, required_outer));
}

/**
 * set_tablefunc_pathlist
 *   Build the (single) access path for a table func RTE
 */
export function set_tablefunc_pathlist(root: PlannerInfo, rel: RelOptInfo, rte: RangeTblEntry): void {
  let required_outer: Bitmapset = null;
  // We don't support pushing join clauses into the quals of a tablefunc
  // scan, but it could still have required parameterization due to LATERAL
  // refs in the function expression.
  required_outer = rel.lateral_relids;
  // Generate appropriate path
  add_path(rel, create_tablefuncscan_path(root, rel, required_outer));
}

/**
 * set_cte_pathlist
 *   Build the (single) access path for a non-self-reference CTE RTE
 *
 * There's no need for a separate set_cte_size phase, since we don't
 * support join-qual-parameterized paths for CTEs.
 */
export function set_cte_pathlist(root: PlannerInfo, rel: RelOptInfo, rte: RangeTblEntry): void {
  let ctepath: Path = null;
  let cteplan: Plan = null;
  let cteroot: PlannerInfo = null;
  let levelsup: Index = 0;
  let pathkeys: List = null;
  let ndx: number = 0;
  let lc: ListCell = null;
  let plan_id: number = 0;
  let required_outer: Bitmapset = null;
  // Find the referenced CTE, and locate the path and plan previously made
  // for it.
  levelsup = rte.ctelevelsup;
  cteroot = root;
  while (levelsup-- > 0) {
    cteroot = cteroot.parent_root;
    if (cteroot === null) { // shouldn't happen
      throw elog(21, $c, 3089, 'set_cte_pathlist')("bad levelsup for CTE \"%s\"", rte.ctename);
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
    throw elog(21, $c, 3107, 'set_cte_pathlist')("could not find CTE \"%s\"", rte.ctename);
  }
  if (ndx >= list_length(cteroot.cte_plan_ids)) {
    throw elog(21, $c, 3109, 'set_cte_pathlist')("could not find plan for CTE \"%s\"", rte.ctename);
  }
  plan_id = list_nth_int(cteroot.cte_plan_ids, ndx);
  if (plan_id <= 0) {
    throw elog(21, $c, 3112, 'set_cte_pathlist')("no plan was made for CTE \"%s\"", rte.ctename);
  }
  ctepath = list_nth(root.glob.subpaths, plan_id - 1);
  cteplan = list_nth(root.glob.subplans, plan_id - 1);
  // Mark rel with estimated output rows, width, etc
  set_cte_size_estimates(root, rel, cteplan.plan_rows);
  // Convert the ctepath's pathkeys to outer query's representation
  pathkeys = convert_subquery_pathkeys(root, rel, ctepath.pathkeys, cteplan.targetlist);
  // We don't support pushing join clauses into the quals of a CTE scan, but
  // it could still have required parameterization due to LATERAL refs in
  // its tlist.
  required_outer = rel.lateral_relids;
  // Generate appropriate path
  add_path(rel, create_ctescan_path(root, rel, pathkeys, required_outer));
}

/**
 * set_namedtuplestore_pathlist
 *   Build the (single) access path for a named tuplestore RTE
 *
 * There's no need for a separate set_namedtuplestore_size phase, since we
 * don't support join-qual-parameterized paths for tuplestores.
 */
export function set_namedtuplestore_pathlist(root: PlannerInfo, rel: RelOptInfo, rte: RangeTblEntry): void {
  let required_outer: Bitmapset = null;
  // Mark rel with estimated output rows, width, etc
  set_namedtuplestore_size_estimates(root, rel);
  // We don't support pushing join clauses into the quals of a tuplestore
  // scan, but it could still have required parameterization due to LATERAL
  // refs in its tlist.
  required_outer = rel.lateral_relids;
  // Generate appropriate path
  add_path(rel, create_namedtuplestorescan_path(root, rel, required_outer));
}

/**
 * set_result_pathlist
 *   Build the (single) access path for an RTE_RESULT RTE
 *
 * There's no need for a separate set_result_size phase, since we
 * don't support join-qual-parameterized paths for these RTEs.
 */
export function set_result_pathlist(root: PlannerInfo, rel: RelOptInfo, rte: RangeTblEntry): void {
  let required_outer: Bitmapset = null;
  // Mark rel with estimated output rows, width, etc
  set_result_size_estimates(root, rel);
  // We don't support pushing join clauses into the quals of a Result scan,
  // but it could still have required parameterization due to LATERAL refs
  // in its tlist.
  required_outer = rel.lateral_relids;
  // Generate appropriate path
  add_path(rel, create_resultscan_path(root, rel, required_outer));
}

/**
 * set_worktable_pathlist
 *   Build the (single) access path for a self-reference CTE RTE
 *
 * There's no need for a separate set_worktable_size phase, since we don't
 * support join-qual-parameterized paths for CTEs.
 */
export function set_worktable_pathlist(root: PlannerInfo, rel: RelOptInfo, rte: RangeTblEntry): void {
  let ctepath: Path = null;
  let cteroot: PlannerInfo = null;
  let levelsup: Index = 0;
  let required_outer: Bitmapset = null;
  // We need to find the non-recursive term's path, which is in the plan
  // level that's processing the recursive UNION, which is one level *below*
  // where the CTE comes from.
  levelsup = rte.ctelevelsup;
  if (levelsup === 0) {
    // shouldn't happen
    throw elog(21, $c, 3214, 'set_worktable_pathlist')("bad levelsup for CTE \"%s\"", rte.ctename);
  }
  levelsup = (levelsup - 1) >>> 0;
  cteroot = root;
  while (levelsup-- > 0) {
    cteroot = cteroot.parent_root;
    if (cteroot === null) { // shouldn't happen
      throw elog(21, $c, 3221, 'set_worktable_pathlist')("bad levelsup for CTE \"%s\"", rte.ctename);
    }
  }
  ctepath = cteroot.non_recursive_path;
  if (ctepath === null) { // shouldn't happen
    throw elog(21, $c, 3225, 'set_worktable_pathlist')("could not find path for CTE \"%s\"", rte.ctename);
  }
  // Mark rel with estimated output rows, width, etc
  set_cte_size_estimates(root, rel, ctepath.rows);
  // We don't support pushing join clauses into the quals of a worktable
  // scan, but it could still have required parameterization due to LATERAL
  // refs in its tlist.  (I'm not sure this is actually possible given the
  // restrictions on recursive references, but it's easy enough to support.)
  required_outer = rel.lateral_relids;
  // Generate appropriate path
  add_path(rel, create_worktablescan_path(root, rel, required_outer));
}

/**
 * generate_gather_paths
 *   Generate parallel access paths for a relation by pushing a Gather or
 *   Gather Merge on top of a partial path.
 *
 * This must not be called until after we're done creating all partial paths
 * for the specified relation.  (Otherwise, add_partial_path might delete a
 * path that some GatherPath or GatherMergePath has a reference to.)
 *
 * If we're generating paths for a scan or join relation, override_rows will
 * be false, and we'll just use the relation's size estimate.  When we're
 * being called for a partially-grouped or partially-distinct path, though, we
 * need to override the rowcount estimate.  (It's not clear that the
 * particular value we're using here is actually best, but the underlying rel
 * has no estimate so we must do something.)
 */
export function generate_gather_paths(root: PlannerInfo, rel: RelOptInfo, override_rows: boolean): void {
  let cheapest_partial_path: Path = null;
  let simple_gather_path: Path = null;
  let lc: ListCell = null;
  const rows = [0];
  let rowsp: Arr<number> = null;
  // If there are no partial paths, there's nothing to do here.
  if (rel.partial_pathlist === null) {
    return;
  }
  // Should we override the rel's rowcount estimate?
  if (override_rows) {
    rowsp = rows;
  }
  // The output of Gather is always unsorted, so there's only one partial
  // path of interest: the cheapest one.  That will be the one at the front
  // of partial_pathlist because of the way add_partial_path works.
  cheapest_partial_path = list_nth_cell(rel.partial_pathlist, 0).ptr_value;
  rows[0] = compute_gather_rows(cheapest_partial_path);
  simple_gather_path = create_gather_path(root, rel, cheapest_partial_path, rel.reltarget, null, rowsp);
  add_path(rel, simple_gather_path);
  // For each useful ordering, we can consider an order-preserving Gather
  // Merge.
  for (let lc__state = { l: rel.partial_pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const subpath: Path = lc.ptr_value;
    let path: GatherMergePath = null;
    if (subpath.pathkeys === null) {
      continue;
    }
    rows[0] = compute_gather_rows(subpath);
    path = create_gather_merge_path(root, rel, subpath, rel.reltarget, subpath.pathkeys, null, rowsp);
    add_path(rel, path);
  }
}

/**
 * get_useful_pathkeys_for_relation
 *   Determine which orderings of a relation might be useful.
 *
 * Getting data in sorted order can be useful either because the requested
 * order matches the final output ordering for the overall query we're
 * planning, or because it enables an efficient merge join.  Here, we try
 * to figure out which pathkeys to consider.
 *
 * This allows us to do incremental sort on top of an index scan under a gather
 * merge node, i.e. parallelized.
 *
 * If the require_parallel_safe is true, we also require the expressions to
 * be parallel safe (which allows pushing the sort below Gather Merge).
 *
 * XXX At the moment this can only ever return a list with a single element,
 * because it looks at query_pathkeys only. So we might return the pathkeys
 * directly, but it seems plausible we'll want to consider other orderings
 * in the future. For example, we might want to consider pathkeys useful for
 * merge joins.
 */
export function get_useful_pathkeys_for_relation(root: PlannerInfo, rel: RelOptInfo, require_parallel_safe: boolean): List {
  let useful_pathkeys_list: List = null;
  // Considering query_pathkeys is always worth it, because it might allow
  // us to avoid a total sort when we have a partially presorted path
  // available or to push the total sort into the parallel portion of the
  // query.
  if (root.query_pathkeys) {
    let lc: ListCell = null;
    let npathkeys: number = 0; // useful pathkeys
    for (let lc__state = { l: root.query_pathkeys, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const pathkey: PathKey = lc.ptr_value;
      const pathkey_ec: EquivalenceClass = pathkey.pk_eclass;
      // We can only build a sort for pathkeys that contain a
      // safe-to-compute-early EC member computable from the current
      // relation's reltarget, so ignore the remainder of the list as
      // soon as we find a pathkey without such a member.
      //
      // It's still worthwhile to return any prefix of the pathkeys list
      // that meets this requirement, as we may be able to do an
      // incremental sort.
      //
      // If requested, ensure the sort expression is parallel-safe too.
      if (!relation_can_be_sorted_early(root, rel, pathkey_ec, require_parallel_safe)) {
        break;
      }
      npathkeys++;
    }
    // The whole query_pathkeys list matches, so append it directly, to
    // allow comparing pathkeys easily by comparing list pointer. If we
    // have to truncate the pathkeys, we gotta do a copy though.
    if (npathkeys === list_length(root.query_pathkeys)) {
      useful_pathkeys_list = lappend(useful_pathkeys_list, root.query_pathkeys);
    } else if (npathkeys > 0) {
      useful_pathkeys_list = lappend(useful_pathkeys_list, list_copy_head(root.query_pathkeys, npathkeys));
    }
  }
  return useful_pathkeys_list;
}

/**
 * generate_useful_gather_paths
 *   Generate parallel access paths for a relation by pushing a Gather or
 *   Gather Merge on top of a partial path.
 *
 * Unlike plain generate_gather_paths, this looks both at pathkeys of input
 * paths (aiming to preserve the ordering), but also considers ordering that
 * might be useful for nodes above the gather merge node, and tries to add
 * a sort (regular or incremental) to provide that.
 */
export function generate_useful_gather_paths(root: PlannerInfo, rel: RelOptInfo, override_rows: boolean): void {
  let lc: ListCell = null;
  const rows = [0];
  let rowsp: Arr<number> = null;
  let useful_pathkeys_list: List = null;
  let cheapest_partial_path: Path = null;
  // If there are no partial paths, there's nothing to do here.
  if (rel.partial_pathlist === null) {
    return;
  }
  // Should we override the rel's rowcount estimate?
  if (override_rows) {
    rowsp = rows;
  }
  // generate the regular gather (merge) paths
  generate_gather_paths(root, rel, override_rows);
  // consider incremental sort for interesting orderings
  useful_pathkeys_list = get_useful_pathkeys_for_relation(root, rel, true);
  // used for explicit (full) sort paths
  cheapest_partial_path = list_nth_cell(rel.partial_pathlist, 0).ptr_value;
  // Consider sorted paths for each interesting ordering. We generate both
  // incremental and full sort.
  for (let lc__state = { l: useful_pathkeys_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const useful_pathkeys: List = lc.ptr_value;
    let lc2: ListCell = null;
    let is_sorted: boolean = false;
    const presorted_keys = [0];
    for (let lc2__state = { l: rel.partial_pathlist, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      let subpath: Path = lc2.ptr_value;
      let path: GatherMergePath = null;
      is_sorted = pathkeys_count_contained_in(useful_pathkeys, subpath.pathkeys, presorted_keys);
      // We don't need to consider the case where a subpath is already
      // fully sorted because generate_gather_paths already creates a
      // gather merge path for every subpath that has pathkeys present.
      //
      // But since the subpath is already sorted, we know we don't need
      // to consider adding a sort (full or incremental) on top of it,
      // so we can continue here.
      if (is_sorted) {
        continue;
      }
      // Try at least sorting the cheapest path and also try
      // incrementally sorting any path which is partially sorted
      // already (no need to deal with paths which have presorted keys
      // when incremental sort is disabled unless it's the cheapest
      // input path).
      if (subpath !== cheapest_partial_path && (presorted_keys[0] === 0 || !enable_incremental_sort)) {
        continue;
      }
      // Consider regular sort for any path that's not presorted or if
      // incremental sort is disabled.  We've no need to consider both
      // sort and incremental sort on the same path.  We assume that
      // incremental sort is always faster when there are presorted
      // keys.
      //
      // This is not redundant with the gather paths created in
      // generate_gather_paths, because that doesn't generate ordered
      // output. Here we add an explicit sort to match the useful
      // ordering.
      if (presorted_keys[0] === 0 || !enable_incremental_sort) {
        subpath = create_sort_path(root, rel, subpath, useful_pathkeys, -1);
      } else {
        subpath = create_incremental_sort_path(root, rel, subpath, useful_pathkeys, presorted_keys[0], -1);
      }
      rows[0] = compute_gather_rows(subpath);
      path = create_gather_merge_path(root, rel, subpath, rel.reltarget, subpath.pathkeys, null, rowsp);
      add_path(rel, path);
    }
  }
}

/**
 * generate_grouped_paths
 *   Generate paths for a grouped relation by adding sorted and hashed
 *   partial aggregation paths on top of paths of the ungrouped relation.
 *
 * The information needed is provided by the RelAggInfo structure stored in
 * "grouped_rel".
 */
export function generate_grouped_paths(root: PlannerInfo, grouped_rel: RelOptInfo, rel: RelOptInfo): void {
  const agg_info: RelAggInfo = grouped_rel.agg_info;
  let can_hash: boolean = false;
  let can_sort: boolean = false;
  let cheapest_total_path: Path = null;
  let cheapest_partial_path: Path = null;
  let dNumGroups: number = 0;
  let dNumPartialGroups: number = 0;
  let group_pathkeys: List = null;
  if (is_dummy_rel(rel)) {
    mark_dummy_rel(grouped_rel);
    return;
  }
  // We push partial aggregation only to the lowest possible level in the
  // join tree that is deemed useful.
  if (!bms_equal(agg_info.apply_agg_at, rel.relids) || !agg_info.agg_useful) {
    return;
  }
  const agg_costs = new AggClauseCosts();
  get_agg_clause_costs(root, AGGSPLIT_INITIAL_SERIAL, agg_costs);
  // Determine whether it's possible to perform sort-based implementations
  // of grouping, and generate the pathkeys that represent the grouping
  // requirements in that case.
  can_sort = grouping_is_sortable(agg_info.group_clauses);
  if (can_sort) {
    let top_grouped_rel: RelOptInfo = null;
    let top_group_tlist: List = null;
    top_grouped_rel = rel.reloptkind === RELOPT_OTHER_MEMBER_REL || rel.reloptkind === RELOPT_OTHER_JOINREL || rel.reloptkind === RELOPT_OTHER_UPPER_REL ? rel.top_parent.grouped_rel : grouped_rel;
    top_group_tlist = make_tlist_from_pathtarget(top_grouped_rel.agg_info.target);
    group_pathkeys = make_pathkeys_for_sortclauses(root, agg_info.group_clauses, top_group_tlist);
    // The ECs just made for extra grouping keys lack child members
    if (rel.reloptkind === RELOPT_OTHER_MEMBER_REL || rel.reloptkind === RELOPT_OTHER_JOINREL || rel.reloptkind === RELOPT_OTHER_UPPER_REL) {
      add_child_rel_pathkey_equivalences(root, rel, group_pathkeys);
    }
  }
  // Determine whether we should consider hash-based implementations of
  // grouping.
  can_hash = agg_info.group_clauses !== null && grouping_is_hashable(agg_info.group_clauses);
  // Consider whether we should generate partially aggregated non-partial
  // paths.  We can only do this if we have a non-partial path.
  if (rel.pathlist !== null) {
    cheapest_total_path = rel.cheapest_total_path;
  }
  // If parallelism is possible for grouped_rel, then we should consider
  // generating partially-grouped partial paths.  However, if the ungrouped
  // rel has no partial paths, then we can't.
  if (grouped_rel.consider_parallel && rel.partial_pathlist !== null) {
    cheapest_partial_path = list_nth_cell(rel.partial_pathlist, 0).ptr_value;
  }
  // Estimate number of partial groups.
  if (cheapest_total_path !== null) {
    dNumGroups = estimate_num_groups(root, agg_info.group_exprs, cheapest_total_path.rows, null, null);
  }
  if (cheapest_partial_path !== null) {
    dNumPartialGroups = estimate_num_groups(root, agg_info.group_exprs, cheapest_partial_path.rows, null, null);
  }
  if (can_sort && cheapest_total_path !== null) {
    let lc: ListCell = null;
    // Use any available suitably-sorted path as input, and also consider
    // sorting the cheapest-total path and incremental sort on any paths
    // with presorted keys.
    //
    // To save planning time, we ignore parameterized input paths unless
    // they are the cheapest-total path.
    for (let lc__state = { l: rel.pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const input_path: Path = lc.ptr_value;
      let path: Path = null;
      let is_sorted: boolean = false;
      const presorted_keys = [0];
      // Ignore parameterized paths that are not the cheapest-total
      // path.
      if (input_path.param_info !== null && input_path !== cheapest_total_path) {
        continue;
      }
      is_sorted = pathkeys_count_contained_in(group_pathkeys, input_path.pathkeys, presorted_keys);
      // Ignore paths that are not suitably or partially sorted, unless
      // they are the cheapest total path (no need to deal with paths
      // which have presorted keys when incremental sort is disabled).
      if (!is_sorted && input_path !== cheapest_total_path && (presorted_keys[0] === 0 || !enable_incremental_sort)) {
        continue;
      }
      // Since the path originates from a non-grouped relation that is
      // not aware of eager aggregation, we must ensure that it provides
      // the correct input for partial aggregation.
      path = create_projection_path(root, grouped_rel, input_path, agg_info.agg_input);
      if (!is_sorted) {
        // We've no need to consider both a sort and incremental sort.
        // We'll just do a sort if there are no presorted keys and an
        // incremental sort when there are presorted keys.
        if (presorted_keys[0] === 0 || !enable_incremental_sort) {
          path = create_sort_path(root, grouped_rel, path, group_pathkeys, -1);
        } else {
          path = create_incremental_sort_path(root, grouped_rel, path, group_pathkeys, presorted_keys[0], -1);
        }
      }
      // qual is NIL because the HAVING clause cannot be evaluated until
      // the final value of the aggregate is known.
      path = create_agg_path(root, grouped_rel, path, agg_info.target, AGG_SORTED, AGGSPLIT_INITIAL_SERIAL, agg_info.group_clauses, null, agg_costs, dNumGroups);
      add_path(grouped_rel, path);
    }
  }
  if (can_sort && cheapest_partial_path !== null) {
    let lc: ListCell = null;
    // Similar to above logic, but for partial paths.
    for (let lc__state = { l: rel.partial_pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const input_path: Path = lc.ptr_value;
      let path: Path = null;
      let is_sorted: boolean = false;
      const presorted_keys = [0];
      is_sorted = pathkeys_count_contained_in(group_pathkeys, input_path.pathkeys, presorted_keys);
      // Ignore paths that are not suitably or partially sorted, unless
      // they are the cheapest partial path (no need to deal with paths
      // which have presorted keys when incremental sort is disabled).
      if (!is_sorted && input_path !== cheapest_partial_path && (presorted_keys[0] === 0 || !enable_incremental_sort)) {
        continue;
      }
      // Since the path originates from a non-grouped relation that is
      // not aware of eager aggregation, we must ensure that it provides
      // the correct input for partial aggregation.
      path = create_projection_path(root, grouped_rel, input_path, agg_info.agg_input);
      if (!is_sorted) {
        // We've no need to consider both a sort and incremental sort.
        // We'll just do a sort if there are no presorted keys and an
        // incremental sort when there are presorted keys.
        if (presorted_keys[0] === 0 || !enable_incremental_sort) {
          path = create_sort_path(root, grouped_rel, path, group_pathkeys, -1);
        } else {
          path = create_incremental_sort_path(root, grouped_rel, path, group_pathkeys, presorted_keys[0], -1);
        }
      }
      // qual is NIL because the HAVING clause cannot be evaluated until
      // the final value of the aggregate is known.
      path = create_agg_path(root, grouped_rel, path, agg_info.target, AGG_SORTED, AGGSPLIT_INITIAL_SERIAL, agg_info.group_clauses, null, agg_costs, dNumPartialGroups);
      add_partial_path(grouped_rel, path);
    }
  }
  // Add a partially-grouped HashAgg Path where possible
  if (can_hash && cheapest_total_path !== null) {
    let path: Path = null;
    // Since the path originates from a non-grouped relation that is not
    // aware of eager aggregation, we must ensure that it provides the
    // correct input for partial aggregation.
    path = create_projection_path(root, grouped_rel, cheapest_total_path, agg_info.agg_input);
    // qual is NIL because the HAVING clause cannot be evaluated until the
    // final value of the aggregate is known.
    path = create_agg_path(root, grouped_rel, path, agg_info.target, AGG_HASHED, AGGSPLIT_INITIAL_SERIAL, agg_info.group_clauses, null, agg_costs, dNumGroups);
    add_path(grouped_rel, path);
  }
  // Now add a partially-grouped HashAgg partial Path where possible
  if (can_hash && cheapest_partial_path !== null) {
    let path: Path = null;
    // Since the path originates from a non-grouped relation that is not
    // aware of eager aggregation, we must ensure that it provides the
    // correct input for partial aggregation.
    path = create_projection_path(root, grouped_rel, cheapest_partial_path, agg_info.agg_input);
    // qual is NIL because the HAVING clause cannot be evaluated until the
    // final value of the aggregate is known.
    path = create_agg_path(root, grouped_rel, path, agg_info.target, AGG_HASHED, AGGSPLIT_INITIAL_SERIAL, agg_info.group_clauses, null, agg_costs, dNumPartialGroups);
    add_partial_path(grouped_rel, path);
  }
}

/**
 * make_rel_from_joinlist
 *   Build access paths using a "joinlist" to guide the join path search.
 *
 * See comments for deconstruct_jointree() for definition of the joinlist
 * data structure.
 */
export function make_rel_from_joinlist(root: PlannerInfo, joinlist: List): RelOptInfo {
  let levels_needed: number = 0;
  let initial_rels: List = null;
  let jl: ListCell = null;
  // Count the number of child joinlist nodes.  This is the depth of the
  // dynamic-programming algorithm we must employ to consider all ways of
  // joining the child nodes.
  levels_needed = list_length(joinlist);
  if (levels_needed <= 0) {
    return null; // nothing to do?
  }
  // Construct a list of rels corresponding to the child joinlist nodes.
  // This may contain both base rels and rels constructed according to
  // sub-joinlists.
  initial_rels = null;
  for (let jl__state = { l: joinlist, i: 0 } as ForEachState; jl__state.l !== null && jl__state.i < jl__state.l.length ? (jl = ListCell.at(jl__state.l.elements, jl__state.i), 1) : (jl = null, 0); jl__state.i++) {
    const jlnode: Node = jl.ptr_value;
    let thisrel: RelOptInfo = null;
    if (jlnode.type === T_RangeTblRef) {
      const varno: number = (jlnode as any as RangeTblRef).rtindex;
      thisrel = find_base_rel(root, varno);
    } else if (jlnode.type === T_List) {
      // Recurse to handle subproblem
      thisrel = make_rel_from_joinlist(root, jlnode as any as List);
    } else {
      throw elog(21, $c, 3895, 'make_rel_from_joinlist')("unrecognized joinlist node type: %d", jlnode.type | 0);
      thisrel = null; // keep compiler quiet
    }
    initial_rels = lappend(initial_rels, thisrel);
  }
  if (levels_needed === 1) {
    // Single joinlist node, so we're done.
    return list_nth_cell(initial_rels, 0).ptr_value;
  } else {
    // Consider the different orders in which we could join the rels,
    // using a plugin, GEQO, or the regular join search code.
    //
    // We put the initial_rels list into a PlannerInfo field because
    // has_legal_joinclause() and join_is_legal() need to look at it (ugly
    // :-().
    root.initial_rels = initial_rels;
    if (join_search_hook) {
      return join_search_hook(root, levels_needed, initial_rels);
    } else if (enable_geqo && levels_needed >= geqo_threshold) {
      return geqo(root, levels_needed, initial_rels);
    } else {
      return standard_join_search(root, levels_needed, initial_rels);
    }
  }
}

/**
 * standard_join_search
 *   Find possible joinpaths for a query by successively finding ways
 *   to join component relations into join relations.
 *
 * 'levels_needed' is the number of iterations needed, ie, the number of
 *   independent jointree items in the query.  This is > 1.
 *
 * 'initial_rels' is a list of RelOptInfo nodes for each independent
 *   jointree item.  These are the components to be joined together.
 *   Note that levels_needed == list_length(initial_rels).
 *
 * Returns the final level of join relations, i.e., the relation that is
 * the result of joining all the original relations together.
 * At least one implementation path must be provided for this relation and
 * all required sub-relations.
 *
 * To support loadable plugins that modify planner behavior by changing the
 * join searching algorithm, we provide a hook variable that lets a plugin
 * replace or supplement this function.  Any such hook must return the same
 * final join relation as the standard code would, but it might have a
 * different set of implementation paths attached, and only the sub-joinrels
 * needed for these paths need have been instantiated.
 *
 * Note to plugin authors: the functions invoked during standard_join_search()
 * modify root->join_rel_list and root->join_rel_hash.  If you want to do more
 * than one join-order search, you'll probably need to save and restore the
 * original states of those data structures.  See geqo_eval() for an example.
 */
export function standard_join_search(root: PlannerInfo, levels_needed: number, initial_rels: List): RelOptInfo {
  let lev: number = 0;
  let rel: RelOptInfo = null;
  // This function cannot be invoked recursively within any one planning
  // problem, so join_rel_level[] can't be in use already.
  // We employ a simple "dynamic programming" algorithm: we first find all
  // ways to build joins of two jointree items, then all ways to build joins
  // of three items (from two-item joins and single items), then four-item
  // joins, and so on until we have considered all ways to join all the
  // items into one rel.
  //
  // root->join_rel_level[j] is a list of all the j-item rels.  Initially we
  // set root->join_rel_level[1] to represent all the single-jointree-item
  // relations.
  root.join_rel_level = newArray(levels_needed + 1, null);
  root.join_rel_level[1] = initial_rels;
  for (lev = 2; lev <= levels_needed; lev++) {
    let lc: ListCell = null;
    // Determine all possible pairs of relations to be joined at this
    // level, and build paths for making each one from every available
    // pair of lower-level relations.
    join_search_one_level(root, lev);
    // Run generate_partitionwise_join_paths() and
    // generate_useful_gather_paths() for each just-processed joinrel.  We
    // could not do this earlier because both regular and partial paths
    // can get added to a particular joinrel at multiple times within
    // join_search_one_level.
    //
    // After that, we're done creating paths for the joinrel, so run
    // set_cheapest().
    //
    // In addition, we also run generate_grouped_paths() for the grouped
    // relation of each just-processed joinrel, and run set_cheapest() for
    // the grouped relation afterwards.
    for (let lc__state = { l: root.join_rel_level[lev], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      let is_top_rel: boolean = false;
      rel = lc.ptr_value;
      is_top_rel = bms_equal(rel.relids, root.all_query_rels);
      // Create paths for partitionwise joins.
      generate_partitionwise_join_paths(root, rel);
      // Except for the topmost scan/join rel, consider gathering
      // partial paths.  We'll do the same for the topmost scan/join rel
      // once we know the final targetlist (see grouping_planner's and
      // its call to apply_scanjoin_target_to_paths).
      if (!is_top_rel) {
        generate_useful_gather_paths(root, rel, false);
      }
      // Find and save the cheapest paths for this rel
      set_cheapest(rel);
      // Except for the topmost scan/join rel, consider generating
      // partial aggregation paths for the grouped relation on top of
      // the paths of this rel.  After that, we're done creating paths
      // for the grouped relation, so run set_cheapest().
      if (rel.grouped_rel !== null && !is_top_rel) {
        const grouped_rel: RelOptInfo = rel.grouped_rel;
        generate_grouped_paths(root, grouped_rel, rel);
        set_cheapest(grouped_rel);
      }
    }
  }
  // We should have a single rel at the final level.
  if (root.join_rel_level[levels_needed] === null) {
    throw elog(21, $c, 4061, 'standard_join_search')("failed to build any %d-way joins", levels_needed);
  }
  rel = list_nth_cell(root.join_rel_level[levels_needed], 0).ptr_value;
  root.join_rel_level = null;
  return rel;
}

// PUSHING QUALS DOWN INTO SUBQUERIES

/**
 * subquery_is_pushdown_safe - is a subquery safe for pushing down quals?
 *
 * subquery is the particular component query being checked.  topquery
 * is the top component of a set-operations tree (the same Query if no
 * set-op is involved).
 *
 * Conditions checked here:
 *
 * 1. If the subquery has a LIMIT clause, we must not push down any quals,
 * since that could change the set of rows returned.
 *
 * 2. If the subquery contains EXCEPT or EXCEPT ALL set ops we cannot push
 * quals into it, because that could change the results.
 *
 * 3. If the subquery uses DISTINCT, we cannot push volatile quals into it.
 * This is because upper-level quals should semantically be evaluated only
 * once per distinct row, not once per original row, and if the qual is
 * volatile then extra evaluations could change the results.  (This issue
 * does not apply to other forms of aggregation such as GROUP BY, because
 * when those are present we push into HAVING not WHERE, so that the quals
 * are still applied after aggregation.)
 *
 * 4. If the subquery contains window functions, we cannot push volatile quals
 * into it.  The issue here is a bit different from DISTINCT: a volatile qual
 * might succeed for some rows of a window partition and fail for others,
 * thereby changing the partition contents and thus the window functions'
 * results for rows that remain.
 *
 * 5. If the subquery contains any set-returning functions in its targetlist,
 * we cannot push volatile quals into it.  That would push them below the SRFs
 * and thereby change the number of times they are evaluated.  Also, a
 * volatile qual could succeed for some SRF output rows and fail for others,
 * a behavior that cannot occur if it's evaluated before SRF expansion.
 *
 * 6. If the subquery has nonempty grouping sets, we cannot push down any
 * quals.  The concern here is that a qual referencing a "constant" grouping
 * column could get constant-folded, which would be improper because the value
 * is potentially nullable by grouping-set expansion.  This restriction could
 * be removed if we had a parsetree representation that shows that such
 * grouping columns are not really constant.  (There are other ideas that
 * could be used to relax this restriction, but that's the approach most
 * likely to get taken in the future.  Note that there's not much to be gained
 * so long as subquery_planner can't move HAVING clauses to WHERE within such
 * a subquery.)
 *
 * In addition, we make several checks on the subquery's output columns to see
 * if it is safe to reference them in pushed-down quals.  If output column k
 * is found to be unsafe to reference, we set the reason for that inside
 * safetyInfo->unsafeFlags[k], but we don't reject the subquery overall since
 * column k might not be referenced by some/all quals.  The unsafeFlags[]
 * array will be consulted later by qual_is_pushdown_safe().  It's better to
 * do it this way than to make the checks directly in qual_is_pushdown_safe(),
 * because when the subquery involves set operations we have to check the
 * output expressions in each arm of the set op.
 *
 * Note: pushing quals into a DISTINCT subquery is theoretically dubious:
 * we're effectively assuming that the quals cannot distinguish values that
 * the DISTINCT's equality operator sees as equal, yet there are many
 * counterexamples to that assumption.  However use of such a qual with a
 * DISTINCT subquery would be unsafe anyway, since there's no guarantee which
 * "equal" value will be chosen as the output value by the DISTINCT operation.
 * So we don't worry too much about that.  Another objection is that if the
 * qual is expensive to evaluate, running it for each original row might cost
 * more than we save by eliminating rows before the DISTINCT step.  But it
 * would be very hard to estimate that at this stage, and in practice pushdown
 * seldom seems to make things worse, so we ignore that problem too.
 *
 * Note: likewise, pushing quals into a subquery with window functions is a
 * bit dubious: the quals might remove some rows of a window partition while
 * leaving others, causing changes in the window functions' results for the
 * surviving rows.  We insist that such a qual reference only partitioning
 * columns, but again that only protects us if the qual does not distinguish
 * values that the partitioning equality operator sees as equal.  The risks
 * here are perhaps larger than for DISTINCT, since no de-duplication of rows
 * occurs and thus there is no theoretical problem with such a qual.  But
 * we'll do this anyway because the potential performance benefits are very
 * large, and we've seen no field complaints about the longstanding comparable
 * behavior with DISTINCT.
 */
export function subquery_is_pushdown_safe(subquery: Query, topquery: Query, safetyInfo: pushdown_safety_info): boolean {
  let topop: SetOperationStmt = null;
  // Check point 1
  if (subquery.limitOffset !== null || subquery.limitCount !== null) {
    return false;
  }
  // Check point 6
  if (subquery.groupClause !== null && subquery.groupingSets !== null) {
    return false;
  }
  // Check points 3, 4, and 5
  if (subquery.distinctClause !== null || subquery.hasWindowFuncs || subquery.hasTargetSRFs) {
    safetyInfo.unsafeVolatile = true;
  }
  // If we're at a leaf query, check for unsafe expressions in its target
  // list, and mark any reasons why they're unsafe in unsafeFlags[].
  // (Non-leaf nodes in setop trees have only simple Vars in their tlists,
  // so no need to check them.)
  if (subquery.setOperations === null) {
    check_output_expressions(subquery, safetyInfo);
  }
  // Are we at top level, or looking at a setop component?
  if (subquery === topquery) {
    // Top level, so check any component queries
    if (subquery.setOperations !== null) {
      if (!recurse_pushdown_safe(subquery.setOperations, topquery, safetyInfo)) {
        return false;
      }
    }
  } else {
    // Setop component must not have more components (too weird)
    if (subquery.setOperations !== null) {
      return false;
    }
    // Check whether setop component output types match top level
    topop = topquery.setOperations as any as SetOperationStmt;
    compare_tlist_datatypes(subquery.targetList, topop.colTypes, safetyInfo);
  }
  return true;
}

/** Helper routine to recurse through setOperations tree */
export function recurse_pushdown_safe(setOp: Node, topquery: Query, safetyInfo: pushdown_safety_info): boolean {
  if (setOp.type === T_RangeTblRef) {
    const rtr: RangeTblRef = setOp as any as RangeTblRef;
    const rte: RangeTblEntry = list_nth(topquery.rtable, rtr.rtindex - 1);
    const subquery: Query = rte.subquery;
    return subquery_is_pushdown_safe(subquery, topquery, safetyInfo);
  } else if (setOp.type === T_SetOperationStmt) {
    const op: SetOperationStmt = setOp as any as SetOperationStmt;
    // EXCEPT is no good (point 2 for subquery_is_pushdown_safe)
    if (op.op === SETOP_EXCEPT) {
      return false;
    }
    // Else recurse
    if (!recurse_pushdown_safe(op.larg, topquery, safetyInfo)) {
      return false;
    }
    if (!recurse_pushdown_safe(op.rarg, topquery, safetyInfo)) {
      return false;
    }
  } else {
    throw elog(21, $c, 4239, 'recurse_pushdown_safe')("unrecognized node type: %d", setOp.type | 0);
  }
  return true;
}

/**
 * check_output_expressions - check subquery's output expressions for safety
 *
 * There are several cases in which it's unsafe to push down an upper-level
 * qual if it references a particular output column of a subquery.  We check
 * each output column of the subquery and set flags in unsafeFlags[k] when we
 * see that column is unsafe for a pushed-down qual to reference.  The
 * conditions checked here are:
 *
 * 1. We must not push down any quals that refer to subselect outputs that
 * return sets, else we'd introduce functions-returning-sets into the
 * subquery's WHERE/HAVING quals.
 *
 * 2. We must not push down any quals that refer to subselect outputs that
 * contain volatile functions, for fear of introducing strange results due
 * to multiple evaluation of a volatile function.
 *
 * 3. If the subquery uses DISTINCT ON, we must not push down any quals that
 * refer to non-DISTINCT output columns, because that could change the set
 * of rows returned.  (This condition is vacuous for DISTINCT, because then
 * there are no non-DISTINCT output columns, so we needn't check.  Note that
 * subquery_is_pushdown_safe already reported that we can't use volatile
 * quals if there's DISTINCT or DISTINCT ON.)
 *
 * 4. If the subquery has any window functions, we must not push down quals
 * that reference any output columns that are not listed in all the subquery's
 * window PARTITION BY clauses.  We can push down quals that use only
 * partitioning columns because they should succeed or fail identically for
 * every row of any one window partition, and totally excluding some
 * partitions will not change a window function's results for remaining
 * partitions.  (Again, this also requires nonvolatile quals, but
 * subquery_is_pushdown_safe handles that.).  Subquery columns marked as
 * unsafe for this reason can still have WindowClause run conditions pushed
 * down.
 */
export function check_output_expressions(subquery: Query, safetyInfo: pushdown_safety_info): void {
  let flattened_targetList: List = subquery.targetList;
  let lc: ListCell = null;
  // We must be careful with grouping Vars and join alias Vars in the
  // subquery's outputs, as they hide the underlying expressions.
  //
  // We need to expand grouping Vars to their underlying expressions (the
  // grouping clauses) because the grouping expressions themselves might be
  // volatile or set-returning.  However, we do not need to expand join
  // alias Vars, as their underlying structure does not introduce volatile
  // or set-returning functions at the current level.
  //
  // In neither case do we need to recursively examine the Vars contained in
  // these underlying expressions.  Even if they reference outputs from
  // lower-level subqueries (at any depth), those references are guaranteed
  // not to expand to volatile or set-returning functions, because
  // subqueries containing such functions in their targetlists are never
  // pulled up.
  if (subquery.hasGroupRTE) {
    // We can safely pass NULL for the root here.  This function uses the
    // expanded expressions solely to check for volatile or set-returning
    // functions, which is independent of the Vars' nullingrels.
    flattened_targetList = flatten_group_exprs(null, subquery, subquery.targetList as any as Node) as any as List;
  }
  for (let lc__state = { l: flattened_targetList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tle: TargetEntry = lc.ptr_value;
    if (tle.resjunk) {
      continue;
    }
    // ignore resjunk columns
    // Functions returning sets are unsafe (point 1)
    if (subquery.hasTargetSRFs && (safetyInfo.unsafeFlags.$u8(tle.resno) & UNSAFE_HAS_SET_FUNC) === 0 && expression_returns_set(tle.expr as any as Node)) {
      safetyInfo.unsafeFlags.$put(tle.resno, (safetyInfo.unsafeFlags.$u8(tle.resno) | UNSAFE_HAS_SET_FUNC) & 0xff);
      continue;
    }
    // Volatile functions are unsafe (point 2)
    if ((safetyInfo.unsafeFlags.$u8(tle.resno) & UNSAFE_HAS_VOLATILE_FUNC) === 0 && contain_volatile_functions(tle.expr as any as Node)) {
      safetyInfo.unsafeFlags.$put(tle.resno, (safetyInfo.unsafeFlags.$u8(tle.resno) | UNSAFE_HAS_VOLATILE_FUNC) & 0xff);
      continue;
    }
    // If subquery uses DISTINCT ON, check point 3
    if (subquery.hasDistinctOn && (safetyInfo.unsafeFlags.$u8(tle.resno) & UNSAFE_NOTIN_DISTINCTON_CLAUSE) === 0 && !targetIsInSortList(tle, InvalidOid, subquery.distinctClause)) {
      // non-DISTINCT column, so mark it unsafe
      safetyInfo.unsafeFlags.$put(tle.resno, (safetyInfo.unsafeFlags.$u8(tle.resno) | UNSAFE_NOTIN_DISTINCTON_CLAUSE) & 0xff);
      continue;
    }
    // If subquery uses window functions, check point 4
    if (subquery.hasWindowFuncs && (safetyInfo.unsafeFlags.$u8(tle.resno) & UNSAFE_NOTIN_PARTITIONBY_CLAUSE) === 0 && !targetIsInAllPartitionLists(tle, subquery)) {
      // not present in all PARTITION BY clauses, so mark it unsafe
      safetyInfo.unsafeFlags.$put(tle.resno, (safetyInfo.unsafeFlags.$u8(tle.resno) | UNSAFE_NOTIN_PARTITIONBY_CLAUSE) & 0xff);
      continue;
    }
  }
}

/**
 * For subqueries using UNION/UNION ALL/INTERSECT/INTERSECT ALL, we can
 * push quals into each component query, but the quals can only reference
 * subquery columns that suffer no type coercions in the set operation.
 * Otherwise there are possible semantic gotchas.  So, we check the
 * component queries to see if any of them have output types different from
 * the top-level setop outputs.  We set the UNSAFE_TYPE_MISMATCH bit in
 * unsafeFlags[k] if column k has different type in any component.
 *
 * We don't have to care about typmods here: the only allowed difference
 * between set-op input and output typmods is input is a specific typmod
 * and output is -1, and that does not require a coercion.
 *
 * tlist is a subquery tlist.
 * colTypes is an OID list of the top-level setop's output column types.
 * safetyInfo is the pushdown_safety_info to set unsafeFlags[] for.
 */
export function compare_tlist_datatypes(tlist: List, colTypes: List, safetyInfo: pushdown_safety_info): void {
  let l: ListCell = null;
  let colType: ListCell = list_head(colTypes);
  for (let l__state = { l: tlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tle: TargetEntry = l.ptr_value;
    if (tle.resjunk) {
      continue;
    }
    // ignore resjunk columns
    if (colType === null) {
      throw elog(21, $c, 4395, 'compare_tlist_datatypes')("wrong number of tlist entries");
    }
    if (exprType(tle.expr as any as Node) !== colType.oid_value) {
      safetyInfo.unsafeFlags.$put(tle.resno, (safetyInfo.unsafeFlags.$u8(tle.resno) | UNSAFE_TYPE_MISMATCH) & 0xff);
    }
    colType = lnext(colTypes, colType);
  }
  if (colType !== null) {
    throw elog(21, $c, 4401, 'compare_tlist_datatypes')("wrong number of tlist entries");
  }
}

/**
 * targetIsInAllPartitionLists
 *   True if the TargetEntry is listed in the PARTITION BY clause
 *   of every window defined in the query.
 *
 * It would be safe to ignore windows not actually used by any window
 * function, but it's not easy to get that info at this stage; and it's
 * unlikely to be useful to spend any extra cycles getting it, since
 * unreferenced window definitions are probably infrequent in practice.
 */
export function targetIsInAllPartitionLists(tle: TargetEntry, query: Query): boolean {
  let lc: ListCell = null;
  for (let lc__state = { l: query.windowClause, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const wc: WindowClause = lc.ptr_value;
    if (!targetIsInSortList(tle, InvalidOid, wc.partitionClause)) {
      return false;
    }
  }
  return true;
}

/**
 * qual_is_pushdown_safe - is a particular rinfo safe to push down?
 *
 * rinfo is a restriction clause applying to the given subquery (whose RTE
 * has index rti in the parent query).
 *
 * Conditions checked here:
 *
 * 1. rinfo's clause must not contain any SubPlans (mainly because it's
 * unclear that it will work correctly: SubLinks will already have been
 * transformed into SubPlans in the qual, but not in the subquery).  Note that
 * SubLinks that transform to initplans are safe, and will be accepted here
 * because what we'll see in the qual is just a Param referencing the initplan
 * output.
 *
 * 2. If unsafeVolatile is set, rinfo's clause must not contain any volatile
 * functions.
 *
 * 3. If unsafeLeaky is set, rinfo's clause must not contain any leaky
 * functions that are passed Var nodes, and therefore might reveal values from
 * the subquery as side effects.
 *
 * 4. rinfo's clause must not refer to the whole-row output of the subquery
 * (since there is no easy way to name that within the subquery itself).
 *
 * 5. rinfo's clause must not refer to any subquery output columns that were
 * found to be unsafe to reference by subquery_is_pushdown_safe().
 *
 * 6. If the subquery has a grouping layer (DISTINCT, DISTINCT ON, window
 * PARTITION BY, or a set operation that groups rows by equality), rinfo's
 * clause must not apply a different equivalence relation to a grouping column
 * than the grouping uses; otherwise it would distinguish rows the grouping
 * considers equal, and pushing such a clause past the grouping would drop
 * members of a group and change which row becomes the group's representative
 * (or, for window functions, change per-partition values such as ranks and
 * counts).  See expression_has_grouping_conflict for the kinds of conflict
 * detected.
 */
export function qual_is_pushdown_safe(subquery: Query, rti: Index, rinfo: RestrictInfo, safetyInfo: pushdown_safety_info): number {
  let safe: number = PUSHDOWN_SAFE;
  const qual: Node = rinfo.clause as any as Node;
  let vars_: List = null;
  let vl: ListCell = null;
  // Refuse subselects (point 1)
  if (contain_subplans(qual)) {
    return PUSHDOWN_UNSAFE;
  }
  // Refuse volatile quals if we found they'd be unsafe (point 2)
  if (safetyInfo.unsafeVolatile && contain_volatile_functions(rinfo as any as Node)) {
    return PUSHDOWN_UNSAFE;
  }
  // Refuse leaky quals if told to (point 3)
  if (safetyInfo.unsafeLeaky && contain_leaked_vars(qual)) {
    return PUSHDOWN_UNSAFE;
  }
  // Examine all Vars used in clause.  Since it's a restriction clause, all
  // such Vars must refer to subselect output columns ... unless this is
  // part of a LATERAL subquery, in which case there could be lateral
  // references.
  //
  // By omitting the relevant flags, this also gives us a cheap sanity check
  // that no aggregates or window functions appear in the qual.  Those would
  // be unsafe to push down, but at least for the moment we could never see
  // any in a qual anyhow.
  vars_ = pull_var_clause(qual, PVC_INCLUDE_PLACEHOLDERS);
  for (let vl__state = { l: vars_, i: 0 } as ForEachState; vl__state.l !== null && vl__state.i < vl__state.l.length ? (vl = ListCell.at(vl__state.l.elements, vl__state.i), 1) : (vl = null, 0); vl__state.i++) {
    const var_: Var = vl.ptr_value;
    // XXX Punt if we find any PlaceHolderVars in the restriction clause.
    // It's not clear whether a PHV could safely be pushed down, and even
    // less clear whether such a situation could arise in any cases of
    // practical interest anyway.  So for the moment, just refuse to push
    // down.
    if ((var_ as any as Node).type !== T_Var) {
      safe = PUSHDOWN_UNSAFE;
      break;
    }
    // Punt if we find any lateral references.  It would be safe to push
    // these down, but we'd have to convert them into outer references,
    // which subquery_push_qual lacks the infrastructure to do.  The case
    // arises so seldom that it doesn't seem worth working hard on.
    if (var_.varno >>> 0 !== rti) {
      safe = PUSHDOWN_UNSAFE;
      break;
    }
    // Subqueries have no system columns
    // Check point 4
    if (var_.varattno === 0) {
      safe = PUSHDOWN_UNSAFE;
      break;
    }
    // Check point 5
    if (safetyInfo.unsafeFlags.$u8(var_.varattno) !== 0) {
      if (safetyInfo.unsafeFlags.$u8(var_.varattno) & (UNSAFE_HAS_VOLATILE_FUNC | UNSAFE_HAS_SET_FUNC | UNSAFE_NOTIN_DISTINCTON_CLAUSE | UNSAFE_TYPE_MISMATCH)) {
        safe = PUSHDOWN_UNSAFE;
        break;
      } else {
        // UNSAFE_NOTIN_PARTITIONBY_CLAUSE is ok for run conditions
        safe = PUSHDOWN_WINDOWCLAUSE_RUNCOND;
        // don't break, we might find another Var that's unsafe
      }
    }
  }
  list_free(vars_);
  // Check point 6
  if (safe === PUSHDOWN_SAFE && (subquery.hasWindowFuncs || subquery.distinctClause !== null || subquery.setOperations !== null && setop_has_grouping(subquery.setOperations))) {
    if (expression_has_grouping_conflict(qual, pushdown_var_grouping_eqop, subquery)) {
      safe = PUSHDOWN_UNSAFE;
    }
  }
  return safe;
}

/**
 * pushdown_var_grouping_eqop
 *   grouping_eqop_callback for qual_is_pushdown_safe.
 *
 * Returns the grouping equality operator for 'var' if it references a subquery
 * output column that participates in the subquery's grouping layer; InvalidOid
 * otherwise.
 *
 * 'context' is the subquery Query whose pushdown safety we're checking.
 */
export function pushdown_var_grouping_eqop(var_: Var, context: any): Oid {
  const subquery: Query = context;
  let eqop: Oid = 0;
  if (var_.varlevelsup !== 0) {
    return InvalidOid;
  }
  eqop = subquery_column_grouping_eqop(subquery, var_.varattno);
  // qual_is_pushdown_safe ensures any level-0 subquery Var that reaches us
  // references a grouping column.
  return eqop;
}

/**
 * subquery_column_grouping_eqop
 *   Return the equality operator that the subquery uses to group rows on
 *   the given output column, or InvalidOid if the column doesn't
 *   participate in any grouping mechanism.
 *
 * A subquery output column is grouping-relevant if it appears in
 * subquery->distinctClause (covering both DISTINCT and DISTINCT ON), in every
 * window's PARTITION BY clause, or is grouped by some node in a set-operation
 * tree.  In all of these cases the parser builds the SortGroupClause with the
 * column's type-default equality operator via get_sort_group_operators, so any
 * matching SortGroupClause carries the correct eqop.
 */
export function subquery_column_grouping_eqop(subquery: Query, attno: AttrNumber): Oid {
  let tle: TargetEntry = null;
  let lc: ListCell = null;
  if (attno <= 0 || attno > list_length(subquery.targetList)) {
    return InvalidOid;
  }
  tle = list_nth(subquery.targetList, attno - 1);
  // DISTINCT or DISTINCT ON
  for (let lc__state = { l: subquery.distinctClause, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const sgc: SortGroupClause = lc.ptr_value;
    if (sgc.tleSortGroupRef === tle.ressortgroupref) {
      return sgc.eqop;
    }
  }
  // Window function PARTITION BY: must appear in every window's list.
  if (subquery.hasWindowFuncs && subquery.windowClause !== null) {
    let eqop: Oid = InvalidOid;
    for (let lc__state = { l: subquery.windowClause, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const wc: WindowClause = lc.ptr_value;
      let lc2: ListCell = null;
      for (let lc2__state = { l: wc.partitionClause, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        const sgc: SortGroupClause = lc2.ptr_value;
        if (sgc.tleSortGroupRef === tle.ressortgroupref) {
          break;
        }
      }
      if (lc2 === null) {
        break;
      }
      // not present in this window's list
      eqop = lc2.ptr_value.eqop;
    }
    if (lc === null) {
      return eqop; // matched in every window
    }
  }
  // Set operation
  if (subquery.setOperations !== null) {
    return setop_column_grouping_eqop(subquery.setOperations, attno);
  }
  return InvalidOid;
}

/**
 * setop_column_grouping_eqop
 *   Recursively search a SetOperationStmt tree for any node that groups
 *   rows by equality, and return the equality operator used for the given
 *   output column.  Returns InvalidOid if no node in the tree groups (i.e.,
 *   an entirely-UNION-ALL tree).
 *
 * For any set operation other than UNION ALL, groupClauses is a positional
 * list of SortGroupClauses, with element N-1 corresponding to output column N
 * (see makeSortGroupClauseForSetOp).
 */
export function setop_column_grouping_eqop(setop: Node, attno: AttrNumber): Oid {
  let op: SetOperationStmt = null;
  let eqop: Oid = 0;
  if (setop === null || setop.type !== T_SetOperationStmt) {
    return InvalidOid;
  }
  op = setop as any as SetOperationStmt;
  if (op.groupClauses !== null && attno >= 1 && attno <= list_length(op.groupClauses)) {
    const sgc: SortGroupClause = list_nth(op.groupClauses, attno - 1);
    return sgc.eqop;
  }
  // Recurse into children to find any inner grouping
  eqop = setop_column_grouping_eqop(op.larg, attno);
  if (eqop !== 0) {
    return eqop;
  }
  return setop_column_grouping_eqop(op.rarg, attno);
}

/**
 * setop_has_grouping
 *   Return true if any node in the SetOperationStmt tree groups rows by
 *   equality (i.e., has non-NIL groupClauses).
 */
export function setop_has_grouping(setop: Node): boolean {
  let op: SetOperationStmt = null;
  if (setop === null || setop.type !== T_SetOperationStmt) {
    return false;
  }
  op = setop as any as SetOperationStmt;
  if (op.groupClauses !== null) {
    return true;
  }
  return setop_has_grouping(op.larg) || setop_has_grouping(op.rarg);
}

/** subquery_push_qual - push down a qual that we have determined is safe */
export function subquery_push_qual(subquery: Query, rte: RangeTblEntry, rti: Index, qual: Node): void {
  if (subquery.setOperations !== null) {
    // Recurse to push it separately to each component query
    recurse_push_qual(subquery.setOperations, subquery, rte, rti, qual);
  } else {
    // We need to replace Vars in the qual (which must refer to outputs of
    // the subquery) with copies of the subquery's targetlist expressions.
    // Note that at this point, any uplevel Vars in the qual should have
    // been replaced with Params, so they need no work.
    //
    // This step also ensures that when we are pushing into a setop tree,
    // each component query gets its own copy of the qual.
    qual = ReplaceVarsFromTargetList(qual, rti | 0, 0, rte, subquery.targetList, subquery.resultRelation, REPLACEVARS_REPORT_ERROR, 0, subquery.hasSubLinks$);
    // Now attach the qual to the proper place: normally WHERE, but if the
    // subquery uses grouping or aggregation, put it in HAVING (since the
    // qual really refers to the group-result rows).
    if (subquery.hasAggs || subquery.groupClause !== null || subquery.groupingSets !== null || subquery.havingQual !== null) {
      subquery.havingQual = make_and_qual(subquery.havingQual, qual);
    } else {
      subquery.jointree.quals = make_and_qual(subquery.jointree.quals, qual);
    }
    // We need not change the subquery's hasAggs or hasSubLinks flags,
    // since we can't be pushing down any aggregates that weren't there
    // before, and we don't push down subselects at all.
  }
}

/** Helper routine to recurse through setOperations tree */
export function recurse_push_qual(setOp: Node, topquery: Query, rte: RangeTblEntry, rti: Index, qual: Node): void {
  if (setOp.type === T_RangeTblRef) {
    const rtr: RangeTblRef = setOp as any as RangeTblRef;
    const subrte: RangeTblEntry = list_nth(topquery.rtable, rtr.rtindex - 1);
    const subquery: Query = subrte.subquery;
    subquery_push_qual(subquery, rte, rti, qual);
  } else if (setOp.type === T_SetOperationStmt) {
    const op: SetOperationStmt = setOp as any as SetOperationStmt;
    recurse_push_qual(op.larg, topquery, rte, rti, qual);
    recurse_push_qual(op.rarg, topquery, rte, rti, qual);
  } else {
    throw elog(21, $c, 4803, 'recurse_push_qual')("unrecognized node type: %d", setOp.type | 0);
  }
}

// SIMPLIFYING SUBQUERY TARGETLISTS

/**
 * remove_unused_subquery_outputs
 *   Remove subquery targetlist items we don't need
 *
 * It's possible, even likely, that the upper query does not read all the
 * output columns of the subquery.  We can remove any such outputs that are
 * not needed by the subquery itself (e.g., as sort/group columns) and do not
 * affect semantics otherwise (e.g., volatile functions can't be removed).
 * This is useful not only because we might be able to remove expensive-to-
 * compute expressions, but because deletion of output columns might allow
 * optimizations such as join removal to occur within the subquery.
 *
 * extra_used_attrs can be passed as non-NULL to mark any columns (offset by
 * FirstLowInvalidHeapAttributeNumber) that we should not remove.  This
 * parameter is modified by the function, so callers must make a copy if they
 * need to use the passed in Bitmapset after calling this function.
 *
 * To avoid affecting column numbering in the targetlist, we don't physically
 * remove unused tlist entries, but rather replace their expressions with NULL
 * constants.  This is implemented by modifying subquery->targetList.
 */
export function remove_unused_subquery_outputs(subquery: Query, rel: RelOptInfo, extra_used_attrs: Bitmapset): void {
  const attrs_used = [null] as Arr<Bitmapset>;
  let lc: ListCell = null;
  // Just point directly to extra_used_attrs. No need to bms_copy as none of
  // the current callers use the Bitmapset after calling this function.
  attrs_used[0] = extra_used_attrs;
  // Do nothing if subquery has UNION/INTERSECT/EXCEPT: in principle we
  // could update all the child SELECTs' tlists, but it seems not worth the
  // trouble presently.
  if (subquery.setOperations) {
    return;
  }
  // If subquery has regular DISTINCT (not DISTINCT ON), we're wasting our
  // time: all its output columns must be used in the distinctClause.
  if (subquery.distinctClause !== null && !subquery.hasDistinctOn) {
    return;
  }
  // Collect a bitmap of all the output column numbers used by the upper
  // query.
  //
  // Add all the attributes needed for joins or final output.  Note: we must
  // look at rel's targetlist, not the attr_needed data, because attr_needed
  // isn't computed for inheritance child rels, cf set_append_rel_size().
  // (XXX might be worth changing that sometime.)
  pull_varattnos(rel.reltarget.exprs as any as Node, rel.relid, attrs_used);
  // Add all the attributes used by un-pushed-down restriction clauses.
  for (let lc__state = { l: rel.baserestrictinfo, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rinfo: RestrictInfo = lc.ptr_value;
    pull_varattnos(rinfo.clause as any as Node, rel.relid, attrs_used);
  }
  // If there's a whole-row reference to the subquery, we can't remove
  // anything.
  if (bms_is_member(0 - FirstLowInvalidHeapAttributeNumber, attrs_used[0])) {
    return;
  }
  // Run through the tlist and zap entries we don't need.  It's okay to
  // modify the tlist items in-place because set_subquery_pathlist made a
  // copy of the subquery.
  for (let lc__state = { l: subquery.targetList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tle: TargetEntry = lc.ptr_value;
    const texpr: Node = tle.expr as any as Node;
    // If it has a sortgroupref number, it's used in some sort/group
    // clause so we'd better not remove it.  Also, don't remove any
    // resjunk columns, since their reason for being has nothing to do
    // with anybody reading the subquery's output.  (It's likely that
    // resjunk columns in a sub-SELECT would always have ressortgroupref
    // set, but even if they don't, it seems imprudent to remove them.)
    if (tle.ressortgroupref !== 0 || tle.resjunk) {
      continue;
    }
    // If it's used by the upper query, we can't remove it.
    if (bms_is_member(tle.resno - FirstLowInvalidHeapAttributeNumber, attrs_used[0])) {
      continue;
    }
    // If it contains a set-returning function, we can't remove it since
    // that could change the number of rows returned by the subquery.
    if (subquery.hasTargetSRFs && expression_returns_set(texpr)) {
      continue;
    }
    // If it contains volatile functions, we daren't remove it for fear
    // that the user is expecting their side-effects to happen.
    if (contain_volatile_functions(texpr)) {
      continue;
    }
    // OK, we don't need it.  Replace the expression with a NULL constant.
    // Preserve the exposed type of the expression, in case something
    // looks at the rowtype of the subquery's result.
    tle.expr = makeNullConst(exprType(texpr), exprTypmod(texpr), exprCollation(texpr));
  }
}

/**
 * create_partial_bitmap_paths
 *   Build partial bitmap heap path for the relation
 */
export function create_partial_bitmap_paths(root: PlannerInfo, rel: RelOptInfo, bitmapqual: Path): void {
  let parallel_workers: number = 0;
  let pages_fetched: number = 0;
  // Compute heap pages for bitmap heap scan
  pages_fetched = compute_bitmap_pages(root, rel, bitmapqual, 1, null, null);
  parallel_workers = compute_parallel_worker(rel, pages_fetched, -1, max_parallel_workers_per_gather);
  if (parallel_workers <= 0) {
    return;
  }
  add_partial_path(rel, create_bitmap_heap_path(root, rel, bitmapqual, rel.lateral_relids, 1, parallel_workers));
}

/**
 * Compute the number of parallel workers that should be used to scan a
 * relation.  We compute the parallel workers based on the size of the heap to
 * be scanned and the size of the index to be scanned, then choose a minimum
 * of those.
 *
 * "heap_pages" is the number of pages from the table that we expect to scan, or
 * -1 if we don't expect to scan any.
 *
 * "index_pages" is the number of pages from the index that we expect to scan, or
 * -1 if we don't expect to scan any.
 *
 * "max_workers" is caller's limit on the number of workers.  This typically
 * comes from a GUC.
 */
export function compute_parallel_worker(rel: RelOptInfo, heap_pages: number, index_pages: number, max_workers: number): number {
  let parallel_workers: number = 0;
  // If the user has set the parallel_workers reloption, use that; otherwise
  // select a default number of workers.
  if (rel.rel_parallel_workers !== -1) {
    parallel_workers = rel.rel_parallel_workers;
  } else {
    // If the number of pages being scanned is insufficient to justify a
    // parallel scan, just return zero ... unless it's an inheritance
    // child. In that case, we want to generate a parallel path here
    // anyway.  It might not be worthwhile just for this relation, but
    // when combined with all of its inheritance siblings it may well pay
    // off.
    if (rel.reloptkind === RELOPT_BASEREL && (heap_pages >= 0 && heap_pages < min_parallel_table_scan_size || index_pages >= 0 && index_pages < min_parallel_index_scan_size)) {
      return 0;
    }
    if (heap_pages >= 0) {
      let heap_parallel_threshold: number = 0;
      let heap_parallel_workers: number = 1;
      // Select the number of workers based on the log of the size of
      // the relation.  This probably needs to be a good deal more
      // sophisticated, but we need something here for now.  Note that
      // the upper limit of the min_parallel_table_scan_size GUC is
      // chosen to prevent overflow here.
      heap_parallel_threshold = min_parallel_table_scan_size > 1 ? min_parallel_table_scan_size : 1;
      while (heap_pages >= heap_parallel_threshold * 3 >>> 0) {
        heap_parallel_workers++;
        heap_parallel_threshold = heap_parallel_threshold * 3;
        if (heap_parallel_threshold > Math.trunc(INT_MAX / 3)) {
          break;
        }
        // avoid overflow
      }
      parallel_workers = heap_parallel_workers;
    }
    if (index_pages >= 0) {
      let index_parallel_workers: number = 1;
      let index_parallel_threshold: number = 0;
      // same calculation as for heap_pages above
      index_parallel_threshold = min_parallel_index_scan_size > 1 ? min_parallel_index_scan_size : 1;
      while (index_pages >= index_parallel_threshold * 3 >>> 0) {
        index_parallel_workers++;
        index_parallel_threshold = index_parallel_threshold * 3;
        if (index_parallel_threshold > Math.trunc(INT_MAX / 3)) {
          break;
        }
        // avoid overflow
      }
      if (parallel_workers > 0) {
        parallel_workers = parallel_workers < index_parallel_workers ? parallel_workers : index_parallel_workers;
      } else {
        parallel_workers = index_parallel_workers;
      }
    }
  }
  // In no case use more than caller supplied maximum number of workers
  parallel_workers = parallel_workers < max_workers ? parallel_workers : max_workers;
  return parallel_workers;
}

/**
 * generate_partitionwise_join_paths
 *     Create paths representing partitionwise join for given partitioned
 *     join relation.
 *
 * This must not be called until after we are done adding paths for all
 * child-joins. Otherwise, add_path might delete a path to which some path
 * generated here has a reference.
 */
export function generate_partitionwise_join_paths(root: PlannerInfo, rel: RelOptInfo): void {
  let live_children: List = null;
  let cnt_parts: number = 0;
  let num_parts: number = 0;
  let part_rels: Arr<RelOptInfo> = null;
  // Handle only join relations here.
  if (!(rel.reloptkind === RELOPT_JOINREL || rel.reloptkind === RELOPT_OTHER_JOINREL)) {
    return;
  }
  // We've nothing to do if the relation is not partitioned.
  if (!(rel.part_scheme !== null && rel.boundinfo !== null && rel.nparts > 0 && rel.part_rels !== null && !is_dummy_rel(rel))) {
    return;
  }
  // The relation should have consider_partitionwise_join set.
  // Guard against stack overflow due to overly deep partition hierarchy.
  check_stack_depth();
  num_parts = rel.nparts;
  part_rels = rel.part_rels;
  // Collect non-dummy child-joins.
  for (cnt_parts = 0; cnt_parts < num_parts; cnt_parts++) {
    const child_rel: RelOptInfo = part_rels[cnt_parts];
    // If it's been pruned entirely, it's certainly dummy.
    if (child_rel === null) {
      continue;
    }
    // Make partitionwise join paths for this partitioned child-join.
    generate_partitionwise_join_paths(root, child_rel);
    // If we failed to make any path for this child, we must give up.
    if (child_rel.pathlist === null) {
      // Mark the parent joinrel as unpartitioned so that later
      // functions treat it correctly.
      rel.nparts = 0;
      return;
    }
    // Else, identify the cheapest path for it.
    set_cheapest(child_rel);
    // Dummy children need not be scanned, so ignore those.
    if (is_dummy_rel(child_rel)) {
      continue;
    }
    // Except for the topmost scan/join rel, consider generating partial
    // aggregation paths for the grouped relation on top of the paths of
    // this partitioned child-join.  After that, we're done creating paths
    // for the grouped relation, so run set_cheapest().
    if (child_rel.grouped_rel !== null && !bms_equal(rel.reloptkind === RELOPT_OTHER_MEMBER_REL || rel.reloptkind === RELOPT_OTHER_JOINREL || rel.reloptkind === RELOPT_OTHER_UPPER_REL ? rel.top_parent_relids : rel.relids, root.all_query_rels)) {
      const grouped_rel: RelOptInfo = child_rel.grouped_rel;
      generate_grouped_paths(root, grouped_rel, child_rel);
      set_cheapest(grouped_rel);
    }
    live_children = lappend(live_children, child_rel);
  }
  // If all child-joins are dummy, parent join is also dummy.
  if (live_children === null) {
    mark_dummy_rel(rel);
    return;
  }
  // Build additional paths for this rel from child-join paths.
  add_paths_to_append_rel(root, rel, live_children);
  list_free(live_children);
}

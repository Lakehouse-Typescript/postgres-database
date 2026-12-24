// pathnode.c
//   Routines to manipulate pathlists and create path nodes
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/util/pathnode.c
import { get_hash_memory_limit } from '../../executor/nodeHash.ts';
import { EstimateSetOpHashTableSpace } from '../../executor/nodeSetOp.ts';
import { bms_add_members, bms_compare, bms_copy, bms_del_members, bms_equal, bms_free, bms_is_member, bms_is_subset, bms_overlap, bms_subset_compare, bms_union } from '../../nodes/bitmapset.ts';
import { equal } from '../../nodes/equalfuncs.ts';
import { lappend, lcons, list_concat, list_copy_head, list_delete_nth_cell, list_free, list_insert_nth, list_sort } from '../../nodes/list.ts';
import { clamp_row_est, cost_agg, cost_append, cost_bitmap_and_node, cost_bitmap_heap_scan, cost_bitmap_or_node, cost_ctescan, cost_functionscan, cost_gather, cost_gather_merge, cost_group, cost_incremental_sort, cost_index, cost_material, cost_merge_append, cost_namedtuplestorescan, cost_qual_eval, cost_recursive_union, cost_resultscan, cost_samplescan, cost_seqscan, cost_sort, cost_subqueryscan, cost_tablefuncscan, cost_tidrangescan, cost_tidscan, cost_valuesscan, cost_windowagg, cpu_operator_cost, cpu_tuple_cost, enable_hashagg, enable_incremental_sort, final_cost_hashjoin, final_cost_mergejoin, final_cost_nestloop } from '../path/costsize.ts';
import { compare_pathkeys, pathkeys_contained_in, pathkeys_count_contained_in } from '../path/pathkeys.ts';
import { is_projection_capable_path } from '../plan/createplan.ts';
import { adjust_appendrel_attrs_multilevel, adjust_child_relids_multilevel } from './appendinfo.ts';
import { expression_returns_set_rows, is_parallel_safe } from './clauses.ts';
import { find_param_path_info, get_appendrel_parampathinfo, get_baserel_parampathinfo, get_joinrel_parampathinfo, get_param_path_clause_serials, get_wrapper_parampathinfo } from './relnode.ts';
import { copy_pathtarget } from './tlist.ts';
import { work_mem } from '../../utils/init/globals.ts';
import { BMS_DIFFERENT, BMS_EQUAL, BMS_SUBSET1, BMS_SUBSET2 } from '../../../include/nodes/bitmapset.ts';
import { AGG_HASHED, AGG_MIXED, AGG_PLAIN, AGG_SORTED, SETOP_SORTED, T_Agg, T_AggPath, T_Append, T_AppendPath, T_BitmapAnd, T_BitmapAndPath, T_BitmapHeapPath, T_BitmapHeapScan, T_BitmapOr, T_BitmapOrPath, T_CteScan, T_CustomPath, T_ForeignPath, T_ForeignScan, T_FunctionScan, T_Gather, T_GatherMerge, T_GatherMergePath, T_GatherPath, T_Group, T_GroupPath, T_GroupResultPath, T_GroupingSetsPath, T_HashJoin, T_HashPath, T_IncrementalSort, T_IncrementalSortPath, T_IndexOnlyScan, T_IndexPath, T_IndexScan, T_Limit, T_LimitPath, T_LockRows, T_LockRowsPath, T_Material, T_MaterialPath, T_Memoize, T_MemoizePath, T_MergeAppend, T_MergeAppendPath, T_MergeJoin, T_MergePath, T_MinMaxAggPath, T_ModifyTable, T_ModifyTablePath, T_NamedTuplestoreScan, T_NestLoop, T_NestPath, T_ParamPathInfo, T_Path, T_ProjectSet, T_ProjectSetPath, T_ProjectionPath, T_RecursiveUnion, T_RecursiveUnionPath, T_Result, T_SampleScan, T_SeqScan, T_SetOp, T_SetOpPath, T_Sort, T_SortPath, T_SubqueryScan, T_SubqueryScanPath, T_TableFuncScan, T_TidPath, T_TidRangePath, T_TidRangeScan, T_TidScan, T_Unique, T_UniquePath, T_ValuesScan, T_WindowAgg, T_WindowAggPath, T_WorkTableScan } from '../../../include/nodes/nodes.ts';
import { AggPath, AppendPath, BitmapAndPath, BitmapHeapPath, BitmapOrPath, ForeignPath, GatherMergePath, GatherPath, GroupPath, GroupResultPath, GroupingSetsPath, HashPath, IncrementalSortPath, IndexPath, LimitPath, LockRowsPath, MaterialPath, MemoizePath, MergeAppendPath, MergePath, MinMaxAggPath, ModifyTablePath, NestPath, ParamPathInfo, Path, ProjectSetPath, ProjectionPath, QualCost, RELOPT_BASEREL, RecursiveUnionPath, STARTUP_COST, SetOpPath, SortPath, SubqueryScanPath, TOTAL_COST, TidPath, TidRangePath, UniquePath, WindowAggPath } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_nth, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { AppendPathInput } from '../../../include/optimizer/pathnode.ts';
import { PATHKEYS_BETTER1, PATHKEYS_BETTER2, PATHKEYS_DIFFERENT, PATHKEYS_EQUAL } from '../../../include/optimizer/paths.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { Arr, assignAs, makeNode, sizeof } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { GetMemoryChunkContext, pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { ScanDirection } from '../../../include/access/sdir.ts';
import type { Index } from '../../../include/c.ts';
import type { ReparameterizeForeignPathByChild_function } from '../../../include/foreign/fdwapi.ts';
import type { BMS_Comparison, Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { AggSplit, AggStrategy, Cardinality, CmdType, Cost, JoinType, LimitOption, Node, SetOpCmd, SetOpStrategy } from '../../../include/nodes/nodes.ts';
import type { RangeTblEntry, TableSampleClause, WindowClause } from '../../../include/nodes/parsenodes.ts';
import type { AggClauseCosts, CostSelector, CustomPath, IndexOptInfo, JoinCostWorkspace, JoinPath, JoinPathExtraData, MinMaxAggInfo, PathTarget, PlannerInfo, RelOptInfo, RestrictInfo, RollupData } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { OnConflictExpr } from '../../../include/nodes/primnodes.ts';
import type { PathKeysComparison } from '../../../include/optimizer/paths.ts';

export const STD_FUZZ_FACTOR = 1.01;
export const COSTS_EQUAL: number = 0;
export const COSTS_BETTER1: number = 1;
export const COSTS_BETTER2: number = 2;
export const COSTS_DIFFERENT: number = 3;

export type PathCostComparison = number;

/** For error reports. */
const $c = 'pathnode.c';

// path costs are fuzzily equal

// first path is cheaper than second

// second path is cheaper than first

// neither path dominates the other on cost

// STD_FUZZ_FACTOR is the normal fuzz factor for compare_path_costs_fuzzily.
// XXX is it worth making this user-controllable?  It provides a tradeoff
// between planner runtime and the accuracy of path cost comparisons.

// MISC. PATH UTILITIES

/**
 * compare_path_costs
 *   Return -1, 0, or +1 according as path1 is cheaper, the same cost,
 *   or more expensive than path2 for the specified criterion.
 */
export function compare_path_costs(path1: Path, path2: Path, criterion: CostSelector): number {
  // Number of disabled nodes, if different, trumps all else.
  if (path1.disabled_nodes !== path2.disabled_nodes) {
    if (path1.disabled_nodes < path2.disabled_nodes) {
      return -1;
    } else {
      return 1;
    }
  }
  if (criterion === STARTUP_COST) {
    if (path1.startup_cost < path2.startup_cost) {
      return -1;
    }
    if (path1.startup_cost > path2.startup_cost) {
      return 1;
    }
    // If paths have the same startup cost (not at all unlikely), order
    // them by total cost.
    if (path1.total_cost < path2.total_cost) {
      return -1;
    }
    if (path1.total_cost > path2.total_cost) {
      return 1;
    }
  } else {
    if (path1.total_cost < path2.total_cost) {
      return -1;
    }
    if (path1.total_cost > path2.total_cost) {
      return 1;
    }
    // If paths have the same total cost, order them by startup cost.
    if (path1.startup_cost < path2.startup_cost) {
      return -1;
    }
    if (path1.startup_cost > path2.startup_cost) {
      return 1;
    }
  }
  return 0;
}

/**
 * compare_fractional_path_costs
 *   Return -1, 0, or +1 according as path1 is cheaper, the same cost,
 *   or more expensive than path2 for fetching the specified fraction
 *   of the total tuples.
 *
 * If fraction is <= 0 or > 1, we interpret it as 1, ie, we select the
 * path with the cheaper total_cost.
 */
export function compare_fractional_path_costs(path1: Path, path2: Path, fraction: number): number {
  let cost1: Cost = 0;
  let cost2: Cost = 0;
  // Number of disabled nodes, if different, trumps all else.
  if (path1.disabled_nodes !== path2.disabled_nodes) {
    if (path1.disabled_nodes < path2.disabled_nodes) {
      return -1;
    } else {
      return 1;
    }
  }
  if (fraction <= 0 || fraction >= 1) {
    return compare_path_costs(path1, path2, TOTAL_COST);
  }
  cost1 = path1.startup_cost + fraction * (path1.total_cost - path1.startup_cost);
  cost2 = path2.startup_cost + fraction * (path2.total_cost - path2.startup_cost);
  if (cost1 < cost2) {
    return -1;
  }
  if (cost1 > cost2) {
    return 1;
  }
  return 0;
}

/**
 * compare_path_costs_fuzzily
 *   Compare the costs of two paths to see if either can be said to
 *   dominate the other.
 *
 * We use fuzzy comparisons so that add_path() can avoid keeping both of
 * a pair of paths that really have insignificantly different cost.
 *
 * The fuzz_factor argument must be 1.0 plus delta, where delta is the
 * fraction of the smaller cost that is considered to be a significant
 * difference.  For example, fuzz_factor = 1.01 makes the fuzziness limit
 * be 1% of the smaller cost.
 *
 * The two paths are said to have "equal" costs if both startup and total
 * costs are fuzzily the same.  Path1 is said to be better than path2 if
 * it has fuzzily better startup cost and fuzzily no worse total cost,
 * or if it has fuzzily better total cost and fuzzily no worse startup cost.
 * Path2 is better than path1 if the reverse holds.  Finally, if one path
 * is fuzzily better than the other on startup cost and fuzzily worse on
 * total cost, we just say that their costs are "different", since neither
 * dominates the other across the whole performance spectrum.
 *
 * This function also enforces a policy rule that paths for which the relevant
 * one of parent->consider_startup and parent->consider_param_startup is false
 * cannot survive comparisons solely on the grounds of good startup cost, so
 * we never return COSTS_DIFFERENT when that is true for the total-cost loser.
 * (But if total costs are fuzzily equal, we compare startup costs anyway,
 * in hopes of eliminating one path or the other.)
 */
export function compare_path_costs_fuzzily(path1: Path, path2: Path, fuzz_factor: number): number {
  // Number of disabled nodes, if different, trumps all else.
  if (path1.disabled_nodes !== path2.disabled_nodes) {
    if (path1.disabled_nodes < path2.disabled_nodes) {
      return COSTS_BETTER1;
    } else {
      return COSTS_BETTER2;
    }
  }
  // Check total cost first since it's more likely to be different; many
  // paths have zero startup cost.
  if (path1.total_cost > path2.total_cost * fuzz_factor) {
    // path1 fuzzily worse on total cost
    if ((path1.param_info === null ? path1.parent.consider_startup : path1.parent.consider_param_startup) && path2.startup_cost > path1.startup_cost * fuzz_factor) {
      // ... but path2 fuzzily worse on startup, so DIFFERENT
      return COSTS_DIFFERENT;
    }
    // else path2 dominates
    return COSTS_BETTER2;
  }
  if (path2.total_cost > path1.total_cost * fuzz_factor) {
    // path2 fuzzily worse on total cost
    if ((path2.param_info === null ? path2.parent.consider_startup : path2.parent.consider_param_startup) && path1.startup_cost > path2.startup_cost * fuzz_factor) {
      // ... but path1 fuzzily worse on startup, so DIFFERENT
      return COSTS_DIFFERENT;
    }
    // else path1 dominates
    return COSTS_BETTER1;
  }
  // fuzzily the same on total cost ...
  if (path1.startup_cost > path2.startup_cost * fuzz_factor) {
    // ... but path1 fuzzily worse on startup, so path2 wins
    return COSTS_BETTER2;
  }
  if (path2.startup_cost > path1.startup_cost * fuzz_factor) {
    // ... but path2 fuzzily worse on startup, so path1 wins
    return COSTS_BETTER1;
  }
  // fuzzily the same on both costs
  return COSTS_EQUAL;
}

/**
 * set_cheapest
 *   Find the minimum-cost paths from among a relation's paths,
 *   and save them in the rel's cheapest-path fields.
 *
 * cheapest_total_path is normally the cheapest-total-cost unparameterized
 * path; but if there are no unparameterized paths, we assign it to be the
 * best (cheapest least-parameterized) parameterized path.  However, only
 * unparameterized paths are considered candidates for cheapest_startup_path,
 * so that will be NULL if there are no unparameterized paths.
 *
 * The cheapest_parameterized_paths list collects all parameterized paths
 * that have survived the add_path() tournament for this relation.  (Since
 * add_path ignores pathkeys for a parameterized path, these will be paths
 * that have best cost or best row count for their parameterization.  We
 * may also have both a parallel-safe and a non-parallel-safe path in some
 * cases for the same parameterization in some cases, but this should be
 * relatively rare since, most typically, all paths for the same relation
 * will be parallel-safe or none of them will.)
 *
 * cheapest_parameterized_paths always includes the cheapest-total
 * unparameterized path, too, if there is one; the users of that list find
 * it more convenient if that's included.
 *
 * This is normally called only after we've finished constructing the path
 * list for the rel node.
 */
export function set_cheapest(parent_rel: RelOptInfo): void {
  let cheapest_startup_path: Path = null;
  let cheapest_total_path: Path = null;
  let best_param_path: Path = null;
  let parameterized_paths: List = null;
  let p: ListCell = null;
  if (parent_rel.pathlist === null) {
    throw elog(21, $c, 279, 'set_cheapest')("could not devise a query plan for the given query");
  }
  cheapest_startup_path = cheapest_total_path = best_param_path = null;
  parameterized_paths = null;
  for (let p__state = { l: parent_rel.pathlist, i: 0 } as ForEachState; p__state.l !== null && p__state.i < p__state.l.length ? (p = ListCell.at(p__state.l.elements, p__state.i), 1) : (p = null, 0); p__state.i++) {
    const path: Path = p.ptr_value;
    let cmp: number = 0;
    if (path.param_info) {
      // Parameterized path, so add it to parameterized_paths
      parameterized_paths = lappend(parameterized_paths, path);
      // If we have an unparameterized cheapest-total, we no longer care
      // about finding the best parameterized path, so move on.
      if (cheapest_total_path) {
        continue;
      }
      // Otherwise, track the best parameterized path, which is the one
      // with least total cost among those of the minimum
      // parameterization.
      if (best_param_path === null) {
        best_param_path = path;
      } else {
        switch (bms_subset_compare(path.param_info ? path.param_info.ppi_req_outer : null, best_param_path.param_info ? best_param_path.param_info.ppi_req_outer : null)) {
          case BMS_EQUAL:
            // keep the cheaper one
            if (compare_path_costs(path, best_param_path, TOTAL_COST) < 0) {
              best_param_path = path;
            }
            break;
          case BMS_SUBSET1:
            // new path is less-parameterized
            best_param_path = path;
            break;
          case BMS_SUBSET2:
            // old path is less-parameterized, keep it
            break;
          case BMS_DIFFERENT:
            // This means that neither path has the least possible
            // parameterization for the rel.  We'll sit on the old
            // path until something better comes along.
            break;
        }
      }
    } else {
      // Unparameterized path, so consider it for cheapest slots
      if (cheapest_total_path === null) {
        cheapest_startup_path = cheapest_total_path = path;
        continue;
      }
      // If we find two paths of identical costs, try to keep the
      // better-sorted one.  The paths might have unrelated sort
      // orderings, in which case we can only guess which might be
      // better to keep, but if one is superior then we definitely
      // should keep that one.
      cmp = compare_path_costs(cheapest_startup_path, path, STARTUP_COST);
      if (cmp > 0 || cmp === 0 && compare_pathkeys(cheapest_startup_path.pathkeys, path.pathkeys) === PATHKEYS_BETTER2) {
        cheapest_startup_path = path;
      }
      cmp = compare_path_costs(cheapest_total_path, path, TOTAL_COST);
      if (cmp > 0 || cmp === 0 && compare_pathkeys(cheapest_total_path.pathkeys, path.pathkeys) === PATHKEYS_BETTER2) {
        cheapest_total_path = path;
      }
    }
  }
  // Add cheapest unparameterized path, if any, to parameterized_paths
  if (cheapest_total_path) {
    parameterized_paths = lcons(cheapest_total_path, parameterized_paths);
  }
  // If there is no unparameterized path, use the best parameterized path as
  // cheapest_total_path (but not as cheapest_startup_path).
  if (cheapest_total_path === null) {
    cheapest_total_path = best_param_path;
  }
  parent_rel.cheapest_startup_path = cheapest_startup_path;
  parent_rel.cheapest_total_path = cheapest_total_path;
  parent_rel.cheapest_parameterized_paths = parameterized_paths;
}

/**
 * add_path
 *   Consider a potential implementation path for the specified parent rel,
 *   and add it to the rel's pathlist if it is worthy of consideration.
 *
 *   A path is worthy if it has a better sort order (better pathkeys) or
 *   cheaper cost (as defined below), or generates fewer rows, than any
 *    existing path that has the same or superset parameterization rels.  We
 *    also consider parallel-safe paths more worthy than others.
 *
 *    Cheaper cost can mean either a cheaper total cost or a cheaper startup
 *    cost; if one path is cheaper in one of these aspects and another is
 *    cheaper in the other, we keep both. However, when some path type is
 *    disabled (e.g. due to enable_seqscan=false), the number of times that
 *    a disabled path type is used is considered to be a higher-order
 *    component of the cost. Hence, if path A uses no disabled path type,
 *    and path B uses 1 or more disabled path types, A is cheaper, no matter
 *    what we estimate for the startup and total costs. The startup and total
 *    cost essentially act as a tiebreak when comparing paths that use equal
 *    numbers of disabled path nodes; but in practice this tiebreak is almost
 *    always used, since normally no path types are disabled.
 *
 *   In addition to possibly adding new_path, we also remove from the rel's
 *    pathlist any old paths that are dominated by new_path --- that is,
 *    new_path is cheaper, at least as well ordered, generates no more rows,
 *    requires no outer rels not required by the old path, and is no less
 *    parallel-safe.
 *
 *   In most cases, a path with a superset parameterization will generate
 *   fewer rows (since it has more join clauses to apply), so that those two
 *   figures of merit move in opposite directions; this means that a path of
 *   one parameterization can seldom dominate a path of another.  But such
 *   cases do arise, so we make the full set of checks anyway.
 *
 *   There are two policy decisions embedded in this function, along with
 *   its sibling add_path_precheck.  First, we treat all parameterized paths
 *   as having NIL pathkeys, so that they cannot win comparisons on the
 *   basis of sort order.  This is to reduce the number of parameterized
 *   paths that are kept; see discussion in src/backend/optimizer/README.
 *
 *   Second, we only consider cheap startup cost to be interesting if
 *   parent_rel->consider_startup is true for an unparameterized path, or
 *   parent_rel->consider_param_startup is true for a parameterized one.
 *   Again, this allows discarding useless paths sooner.
 *
 *   The pathlist is kept sorted by disabled_nodes and then by total_cost,
 *    with cheaper paths at the front.  Within this routine, that's simply a
 *    speed hack: doing it that way makes it more likely that we will reject
 *    an inferior path after a few comparisons, rather than many comparisons.
 *   However, add_path_precheck relies on this ordering to exit early
 *   when possible.
 *
 *   NOTE: discarded Path objects are immediately pfree'd to reduce planner
 *   memory consumption.  We dare not try to free the substructure of a Path,
 *   since much of it may be shared with other Paths or the query tree itself;
 *   but just recycling discarded Path nodes is a very useful savings in
 *   a large join tree.  We can recycle the List nodes of pathlist, too.
 *
 *   As noted in optimizer/README, deleting a previously-accepted Path is
 *   safe because we know that Paths of this rel cannot yet be referenced
 *   from any other rel, such as a higher-level join.  However, in some cases
 *   it is possible that a Path is referenced by another Path for its own
 *   rel; we must not delete such a Path, even if it is dominated by the new
 *   Path.  Currently this occurs only for IndexPath objects, which may be
 *   referenced as children of BitmapHeapPaths as well as being paths in
 *   their own right.  Hence, we don't pfree IndexPaths when rejecting them.
 *
 * 'parent_rel' is the relation entry to which the path corresponds.
 * 'new_path' is a potential path for parent_rel.
 *
 * Returns nothing, but modifies parent_rel->pathlist.
 */
export function add_path(parent_rel: RelOptInfo, new_path: Path): void {
  let accept_new: boolean = true; // unless we find a superior old path
  let insert_at: number = 0; // where to insert new item
  let new_path_pathkeys: List = null;
  let p1: ListCell = null;
  // This is a convenient place to check for query cancel --- no part of the
  // planner goes very long without calling add_path().
  CHECK_FOR_INTERRUPTS();
  // Pretend parameterized paths have no pathkeys, per comment above
  new_path_pathkeys = new_path.param_info ? null : new_path.pathkeys;
  // Loop to check proposed new path against old paths.  Note it is possible
  // for more than one old path to be tossed out because new_path dominates
  // it.
  for (let p1__state = { l: parent_rel.pathlist, i: 0 } as ForEachState; p1__state.l !== null && p1__state.i < p1__state.l.length ? (p1 = ListCell.at(p1__state.l.elements, p1__state.i), 1) : (p1 = null, 0); p1__state.i++) {
    const old_path: Path = p1.ptr_value;
    let remove_old: boolean = false; // unless new proves superior
    let costcmp: number = 0;
    let keyscmp: PathKeysComparison = 0;
    let outercmp: BMS_Comparison = 0;
    // Do a fuzzy cost comparison with standard fuzziness limit.
    costcmp = compare_path_costs_fuzzily(new_path, old_path, STD_FUZZ_FACTOR);
    // If the two paths compare differently for startup and total cost,
    // then we want to keep both, and we can skip comparing pathkeys and
    // required_outer rels.  If they compare the same, proceed with the
    // other comparisons.  Row count is checked last.  (We make the tests
    // in this order because the cost comparison is most likely to turn
    // out "different", and the pathkeys comparison next most likely.  As
    // explained above, row count very seldom makes a difference, so even
    // though it's cheap to compare there's not much point in checking it
    // earlier.)
    if (costcmp !== COSTS_DIFFERENT) {
      // Similarly check to see if either dominates on pathkeys
      let old_path_pathkeys: List = null;
      old_path_pathkeys = old_path.param_info ? null : old_path.pathkeys;
      keyscmp = compare_pathkeys(new_path_pathkeys, old_path_pathkeys);
      if (keyscmp !== PATHKEYS_DIFFERENT) {
        switch (costcmp) {
          case COSTS_EQUAL:
            outercmp = bms_subset_compare(new_path.param_info ? new_path.param_info.ppi_req_outer : null, old_path.param_info ? old_path.param_info.ppi_req_outer : null);
            if (keyscmp === PATHKEYS_BETTER1) {
              if ((outercmp === BMS_EQUAL || outercmp === BMS_SUBSET1) && new_path.rows <= old_path.rows && new_path.parallel_safe >= old_path.parallel_safe) {
                remove_old = true; // new dominates old
              }
            } else if (keyscmp === PATHKEYS_BETTER2) {
              if ((outercmp === BMS_EQUAL || outercmp === BMS_SUBSET2) && new_path.rows >= old_path.rows && new_path.parallel_safe <= old_path.parallel_safe) {
                accept_new = false; // old dominates new
              }
            } else {
              // keyscmp == PATHKEYS_EQUAL
              if (outercmp === BMS_EQUAL) {
                // Same pathkeys and outer rels, and fuzzily
                // the same cost, so keep just one; to decide
                // which, first check parallel-safety, then
                // rows, then do a fuzzy cost comparison with
                // very small fuzz limit.  (We used to do an
                // exact cost comparison, but that results in
                // annoying platform-specific plan variations
                // due to roundoff in the cost estimates.)  If
                // things are still tied, arbitrarily keep
                // only the old path.  Notice that we will
                // keep only the old path even if the
                // less-fuzzy comparison decides the startup
                // and total costs compare differently.
                if (new_path.parallel_safe > old_path.parallel_safe) {
                  remove_old = true; // new dominates old
                } else if (new_path.parallel_safe < old_path.parallel_safe) {
                  accept_new = false; // old dominates new
                } else if (new_path.rows < old_path.rows) {
                  remove_old = true; // new dominates old
                } else if (new_path.rows > old_path.rows) {
                  accept_new = false; // old dominates new
                } else if (compare_path_costs_fuzzily(new_path, old_path, 1.0000000001) === COSTS_BETTER1) {
                  remove_old = true; // new dominates old
                } else {
                  accept_new = false;
                }
                // old equals or
                // dominates new
              } else if (outercmp === BMS_SUBSET1 && new_path.rows <= old_path.rows && new_path.parallel_safe >= old_path.parallel_safe) {
                remove_old = true; // new dominates old
              } else if (outercmp === BMS_SUBSET2 && new_path.rows >= old_path.rows && new_path.parallel_safe <= old_path.parallel_safe) {
                accept_new = false; // old dominates new
              }
              // else different parameterizations, keep both
            }
            break;
          case COSTS_BETTER1:
            if (keyscmp !== PATHKEYS_BETTER2) {
              outercmp = bms_subset_compare(new_path.param_info ? new_path.param_info.ppi_req_outer : null, old_path.param_info ? old_path.param_info.ppi_req_outer : null);
              if ((outercmp === BMS_EQUAL || outercmp === BMS_SUBSET1) && new_path.rows <= old_path.rows && new_path.parallel_safe >= old_path.parallel_safe) {
                remove_old = true; // new dominates old
              }
            }
            break;
          case COSTS_BETTER2:
            if (keyscmp !== PATHKEYS_BETTER1) {
              outercmp = bms_subset_compare(new_path.param_info ? new_path.param_info.ppi_req_outer : null, old_path.param_info ? old_path.param_info.ppi_req_outer : null);
              if ((outercmp === BMS_EQUAL || outercmp === BMS_SUBSET2) && new_path.rows >= old_path.rows && new_path.parallel_safe <= old_path.parallel_safe) {
                accept_new = false; // old dominates new
              }
            }
            break;
          case COSTS_DIFFERENT:
            // can't get here, but keep this case to keep compiler
            // quiet
            break;
        }
      }
    }
    // Remove current element from pathlist if dominated by new.
    if (remove_old) {
      parent_rel.pathlist = p1__state.l = list_delete_nth_cell(parent_rel.pathlist, p1__state.i--);
      // Delete the data pointed-to by the deleted cell, if possible
      if ((old_path as any as Node).type !== T_IndexPath) {
        pfree(old_path);
      }
    } else {
      // new belongs after this old path if it has more disabled nodes
      // or if it has the same number of nodes but a greater total cost
      if (new_path.disabled_nodes > old_path.disabled_nodes || new_path.disabled_nodes === old_path.disabled_nodes && new_path.total_cost >= old_path.total_cost) {
        insert_at = p1__state.i + 1;
      }
    }
    // If we found an old path that dominates new_path, we can quit
    // scanning the pathlist; we will not add new_path, and we assume
    // new_path cannot dominate any other elements of the pathlist.
    if (!accept_new) {
      break;
    }
  }
  if (accept_new) {
    // Accept the new path: insert it at proper place in pathlist
    parent_rel.pathlist = list_insert_nth(parent_rel.pathlist, insert_at, new_path);
  } else {
    // Reject and recycle the new path
    if ((new_path as any as Node).type !== T_IndexPath) {
      pfree(new_path);
    }
  }
}

/**
 * add_path_precheck
 *   Check whether a proposed new path could possibly get accepted.
 *   We assume we know the path's pathkeys and parameterization accurately,
 *   and have lower bounds for its costs.
 *
 * Note that we do not know the path's rowcount, since getting an estimate for
 * that is too expensive to do before prechecking.  We assume here that paths
 * of a superset parameterization will generate fewer rows; if that holds,
 * then paths with different parameterizations cannot dominate each other
 * and so we can simply ignore existing paths of another parameterization.
 * (In the infrequent cases where that rule of thumb fails, add_path will
 * get rid of the inferior path.)
 *
 * At the time this is called, we haven't actually built a Path structure,
 * so the required information has to be passed piecemeal.
 */
export function add_path_precheck(parent_rel: RelOptInfo, disabled_nodes: number, startup_cost: Cost, total_cost: Cost, pathkeys: List, required_outer: Bitmapset): boolean {
  let new_path_pathkeys: List = null;
  let consider_startup: boolean = false;
  let p1: ListCell = null;
  // Pretend parameterized paths have no pathkeys, per add_path policy
  new_path_pathkeys = required_outer ? null : pathkeys;
  // Decide whether new path's startup cost is interesting
  consider_startup = required_outer ? parent_rel.consider_param_startup : parent_rel.consider_startup;
  for (let p1__state = { l: parent_rel.pathlist, i: 0 } as ForEachState; p1__state.l !== null && p1__state.i < p1__state.l.length ? (p1 = ListCell.at(p1__state.l.elements, p1__state.i), 1) : (p1 = null, 0); p1__state.i++) {
    const old_path: Path = p1.ptr_value;
    let keyscmp: PathKeysComparison = 0;
    // Since the pathlist is sorted by disabled_nodes and then by
    // total_cost, we can stop looking once we reach a path with more
    // disabled nodes, or the same number of disabled nodes plus a
    // total_cost larger than the new path's.
    if (old_path.disabled_nodes !== disabled_nodes) {
      if (disabled_nodes < old_path.disabled_nodes) {
        break;
      }
    } else if (total_cost <= old_path.total_cost * STD_FUZZ_FACTOR) {
      break;
    }
    // We are looking for an old_path with the same parameterization (and
    // by assumption the same rowcount) that dominates the new path on
    // pathkeys as well as both cost metrics.  If we find one, we can
    // reject the new path.
    //
    // Cost comparisons here should match compare_path_costs_fuzzily.
    // new path can win on startup cost only if consider_startup
    if (startup_cost > old_path.startup_cost * STD_FUZZ_FACTOR || !consider_startup) {
      // new path loses on cost, so check pathkeys...
      let old_path_pathkeys: List = null;
      old_path_pathkeys = old_path.param_info ? null : old_path.pathkeys;
      keyscmp = compare_pathkeys(new_path_pathkeys, old_path_pathkeys);
      if (keyscmp === PATHKEYS_EQUAL || keyscmp === PATHKEYS_BETTER2) {
        // new path does not win on pathkeys...
        if (bms_equal(required_outer, old_path.param_info ? old_path.param_info.ppi_req_outer : null)) {
          // Found an old path that dominates the new one
          return false;
        }
      }
    }
  }
  return true;
}

/**
 * add_partial_path
 *   Like add_path, our goal here is to consider whether a path is worthy
 *   of being kept around, but the considerations here are a bit different.
 *   A partial path is one which can be executed in any number of workers in
 *   parallel such that each worker will generate a subset of the path's
 *   overall result.
 *
 *   As in add_path, the partial_pathlist is kept sorted first by smallest
 *    number of disabled nodes and then by lowest total cost. This is depended
 *    on by multiple places, which just take the front entry as the cheapest
 *    path without searching.
 *
 *   We don't generate parameterized partial paths for several reasons.  Most
 *   importantly, they're not safe to execute, because there's nothing to
 *   make sure that a parallel scan within the parameterized portion of the
 *   plan is running with the same value in every worker at the same time.
 *   Fortunately, it seems unlikely to be worthwhile anyway, because having
 *   each worker scan the entire outer relation and a subset of the inner
 *   relation will generally be a terrible plan.  The inner (parameterized)
 *   side of the plan will be small anyway.  There could be rare cases where
 *   this wins big - e.g. if join order constraints put a 1-row relation on
 *   the outer side of the topmost join with a parameterized plan on the inner
 *   side - but we'll have to be content not to handle such cases until
 *   somebody builds an executor infrastructure that can cope with them.
 *
 *   Because we don't consider parameterized paths here, we also don't
 *   need to consider the row counts as a measure of quality: every path will
 *   produce the same number of rows.  However, we do need to consider the
 *   startup costs: this partial path could be used beneath a Limit node,
 *   so a fast-start plan could be correct.
 *
 *   As with add_path, we pfree paths that are found to be dominated by
 *   another partial path; this requires that there be no other references to
 *   such paths yet.  Hence, GatherPaths must not be created for a rel until
 *   we're done creating all partial paths for it.  Unlike add_path, we don't
 *   take an exception for IndexPaths as partial index paths won't be
 *   referenced by partial BitmapHeapPaths.
 */
export function add_partial_path(parent_rel: RelOptInfo, new_path: Path): void {
  let accept_new: boolean = true; // unless we find a superior old path
  let insert_at: number = 0; // where to insert new item
  let p1: ListCell = null;
  // Check for query cancel.
  CHECK_FOR_INTERRUPTS();
  // Path to be added must be parallel safe.
  // Relation should be OK for parallelism, too.
  // As in add_path, throw out any paths which are dominated by the new
  // path, but throw out the new path if some existing path dominates it.
  for (let p1__state = { l: parent_rel.partial_pathlist, i: 0 } as ForEachState; p1__state.l !== null && p1__state.i < p1__state.l.length ? (p1 = ListCell.at(p1__state.l.elements, p1__state.i), 1) : (p1 = null, 0); p1__state.i++) {
    const old_path: Path = p1.ptr_value;
    let remove_old: boolean = false; // unless new proves superior
    let keyscmp: PathKeysComparison = 0;
    // Compare pathkeys.
    keyscmp = compare_pathkeys(new_path.pathkeys, old_path.pathkeys);
    // Unless pathkeys are incompatible, see if one of the paths dominates
    // the other (both in startup and total cost). It may happen that one
    // path has lower startup cost, the other has lower total cost.
    if (keyscmp !== PATHKEYS_DIFFERENT) {
      let costcmp: number = 0;
      // Do a fuzzy cost comparison with standard fuzziness limit.
      costcmp = compare_path_costs_fuzzily(new_path, old_path, STD_FUZZ_FACTOR);
      if (costcmp === COSTS_BETTER1) {
        if (keyscmp !== PATHKEYS_BETTER2) {
          remove_old = true;
        }
      } else if (costcmp === COSTS_BETTER2) {
        if (keyscmp !== PATHKEYS_BETTER1) {
          accept_new = false;
        }
      } else if (costcmp === COSTS_EQUAL) {
        if (keyscmp === PATHKEYS_BETTER1) {
          remove_old = true;
        } else if (keyscmp === PATHKEYS_BETTER2) {
          accept_new = false;
        } else if (compare_path_costs_fuzzily(new_path, old_path, 1.0000000001) === COSTS_BETTER1) {
          remove_old = true;
        } else {
          accept_new = false;
        }
      }
    }
    // Remove current element from partial_pathlist if dominated by new.
    if (remove_old) {
      parent_rel.partial_pathlist = p1__state.l = list_delete_nth_cell(parent_rel.partial_pathlist, p1__state.i--);
      pfree(old_path);
    } else {
      // new belongs after this old path if it has more disabled nodes
      // or if it has the same number of nodes but a greater total cost
      if (new_path.disabled_nodes > old_path.disabled_nodes || new_path.disabled_nodes === old_path.disabled_nodes && new_path.total_cost >= old_path.total_cost) {
        insert_at = p1__state.i + 1;
      }
    }
    // If we found an old path that dominates new_path, we can quit
    // scanning the partial_pathlist; we will not add new_path, and we
    // assume new_path cannot dominate any later path.
    if (!accept_new) {
      break;
    }
  }
  if (accept_new) {
    // Accept the new path: insert it at proper place
    parent_rel.partial_pathlist = list_insert_nth(parent_rel.partial_pathlist, insert_at, new_path);
  } else {
    // Reject and recycle the new path
    pfree(new_path);
  }
}

/**
 * add_partial_path_precheck
 *   Check whether a proposed new partial path could possibly get accepted.
 *
 * Unlike add_path_precheck, we can ignore parameterization, since it doesn't
 * matter for partial paths (see add_partial_path).  But we do want to make
 * sure we don't add a partial path if there's already a complete path that
 * dominates it, since in that case the proposed path is surely a loser.
 */
export function add_partial_path_precheck(parent_rel: RelOptInfo, disabled_nodes: number, startup_cost: Cost, total_cost: Cost, pathkeys: List): boolean {
  const consider_startup: boolean = parent_rel.consider_startup;
  let p1: ListCell = null;
  // Our goal here is twofold.  First, we want to find out whether this path
  // is clearly inferior to some existing partial path.  If so, we want to
  // reject it immediately.  Second, we want to find out whether this path
  // is clearly superior to some existing partial path -- at least, modulo
  // final cost computations.  If so, we definitely want to consider it.
  //
  // Unlike add_path(), we never try to exit this loop early. This is
  // because we expect partial_pathlist to be very short, and getting a
  // definitive answer at this stage avoids the need to call
  // add_path_precheck.
  for (let p1__state = { l: parent_rel.partial_pathlist, i: 0 } as ForEachState; p1__state.l !== null && p1__state.i < p1__state.l.length ? (p1 = ListCell.at(p1__state.l.elements, p1__state.i), 1) : (p1 = null, 0); p1__state.i++) {
    const old_path: Path = p1.ptr_value;
    let costcmp: number = 0;
    let keyscmp: PathKeysComparison = 0;
    // First, compare costs and disabled nodes. This logic should be
    // identical to compare_path_costs_fuzzily, except that one of the
    // paths hasn't been created yet, and the fuzz factor is always
    // STD_FUZZ_FACTOR.
    if (old_path.disabled_nodes !== disabled_nodes) {
      if (disabled_nodes < old_path.disabled_nodes) {
        costcmp = COSTS_BETTER1;
      } else {
        costcmp = COSTS_BETTER2;
      }
    } else if (total_cost > old_path.total_cost * STD_FUZZ_FACTOR) {
      if (consider_startup && old_path.startup_cost > startup_cost * STD_FUZZ_FACTOR) {
        costcmp = COSTS_DIFFERENT;
      } else {
        costcmp = COSTS_BETTER2;
      }
    } else if (old_path.total_cost > total_cost * STD_FUZZ_FACTOR) {
      if (consider_startup && startup_cost > old_path.startup_cost * STD_FUZZ_FACTOR) {
        costcmp = COSTS_DIFFERENT;
      } else {
        costcmp = COSTS_BETTER1;
      }
    } else if (startup_cost > old_path.startup_cost * STD_FUZZ_FACTOR) {
      costcmp = COSTS_BETTER2;
    } else if (old_path.startup_cost > startup_cost * STD_FUZZ_FACTOR) {
      costcmp = COSTS_BETTER1;
    } else {
      costcmp = COSTS_EQUAL;
    }
    // If one path wins on startup cost and the other on total cost, we
    // can't say for sure which is better.
    if (costcmp === COSTS_DIFFERENT) {
      continue;
    }
    // If the two paths have different pathkeys, we can't say for sure
    // which is better.
    keyscmp = compare_pathkeys(pathkeys, old_path.pathkeys);
    if (keyscmp === PATHKEYS_DIFFERENT) {
      continue;
    }
    // If the existing path is cheaper and the pathkeys are equal or
    // worse, the new path is not interesting.
    if (costcmp === COSTS_BETTER2 && keyscmp !== PATHKEYS_BETTER1) {
      return false;
    }
    // If the new path is cheaper and the pathkeys are equal or better, it
    // is definitely interesting.
    if (costcmp === COSTS_BETTER1 && keyscmp !== PATHKEYS_BETTER2) {
      return true;
    }
  }
  // This path is neither clearly inferior to an existing partial path nor
  // clearly good enough that it might replace one.  Compare it to
  // non-parallel plans.  If it loses even before accounting for the cost of
  // the Gather node, we should definitely reject it.
  if (!add_path_precheck(parent_rel, disabled_nodes, startup_cost, total_cost, pathkeys, null)) {
    return false;
  }
  return true;
}

// PATH NODE CREATION ROUTINES

/**
 * create_seqscan_path
 *   Creates a path corresponding to a sequential scan, returning the
 *   pathnode.
 */
export function create_seqscan_path(root: PlannerInfo, rel: RelOptInfo, required_outer: Bitmapset, parallel_workers: number): Path {
  const pathnode: Path = makeNode(Path, T_Path);
  pathnode.pathtype = T_SeqScan;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  pathnode.parallel_aware = parallel_workers > 0;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = parallel_workers;
  pathnode.pathkeys = null; // seqscan has unordered result
  cost_seqscan(pathnode, root, rel, pathnode.param_info);
  return pathnode;
}

/**
 * create_samplescan_path
 *   Creates a path node for a sampled table scan.
 */
export function create_samplescan_path(root: PlannerInfo, rel: RelOptInfo, required_outer: Bitmapset): Path {
  const pathnode: Path = makeNode(Path, T_Path);
  pathnode.pathtype = T_SampleScan;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = 0;
  pathnode.pathkeys = null; // samplescan has unordered result
  cost_samplescan(pathnode, root, rel, pathnode.param_info);
  return pathnode;
}

/**
 * create_index_path
 *   Creates a path node for an index scan.
 *
 * 'index' is a usable index.
 * 'indexclauses' is a list of IndexClause nodes representing clauses
 *     to be enforced as qual conditions in the scan.
 * 'indexorderbys' is a list of bare expressions (no RestrictInfos)
 *     to be used as index ordering operators in the scan.
 * 'indexorderbycols' is an integer list of index column numbers (zero based)
 *     the ordering operators can be used with.
 * 'pathkeys' describes the ordering of the path.
 * 'indexscandir' is either ForwardScanDirection or BackwardScanDirection.
 * 'indexonly' is true if an index-only scan is wanted.
 * 'required_outer' is the set of outer relids for a parameterized path.
 * 'loop_count' is the number of repetitions of the indexscan to factor into
 *   estimates of caching behavior.
 * 'partial_path' is true if constructing a parallel index scan path.
 *
 * Returns the new path node.
 */
export function create_index_path(root: PlannerInfo, index: IndexOptInfo, indexclauses: List, indexorderbys: List, indexorderbycols: List, pathkeys: List, indexscandir: ScanDirection, indexonly: boolean, required_outer: Bitmapset, loop_count: number, partial_path: boolean): IndexPath {
  const pathnode: IndexPath = makeNode(IndexPath, T_IndexPath);
  const rel: RelOptInfo = index.rel;
  pathnode.pathtype = (indexonly ? T_IndexOnlyScan : T_IndexScan) >>> 0;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = 0;
  pathnode.pathkeys = pathkeys;
  pathnode.indexinfo = index;
  pathnode.indexclauses = indexclauses;
  pathnode.indexorderbys = indexorderbys;
  pathnode.indexorderbycols = indexorderbycols;
  pathnode.indexscandir = indexscandir;
  cost_index(pathnode, root, loop_count, partial_path);
  // cost_index will set disabled_nodes to 1 if this rel is not allowed to
  // use index scans in general, but it doesn't have the IndexOptInfo to
  // know whether this specific index has been disabled.
  if (index.disabled) {
    pathnode.disabled_nodes = 1;
  }
  return pathnode;
}

/**
 * create_bitmap_heap_path
 *   Creates a path node for a bitmap scan.
 *
 * 'bitmapqual' is a tree of IndexPath, BitmapAndPath, and BitmapOrPath nodes.
 * 'required_outer' is the set of outer relids for a parameterized path.
 * 'loop_count' is the number of repetitions of the indexscan to factor into
 *   estimates of caching behavior.
 *
 * loop_count should match the value used when creating the component
 * IndexPaths.
 */
export function create_bitmap_heap_path(root: PlannerInfo, rel: RelOptInfo, bitmapqual: Path, required_outer: Bitmapset, loop_count: number, parallel_degree: number): BitmapHeapPath {
  const pathnode: BitmapHeapPath = makeNode(BitmapHeapPath, T_BitmapHeapPath);
  pathnode.pathtype = T_BitmapHeapScan;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  pathnode.parallel_aware = parallel_degree > 0;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = parallel_degree;
  pathnode.pathkeys = null; // always unordered
  pathnode.bitmapqual = bitmapqual;
  cost_bitmap_heap_scan(pathnode, root, rel, pathnode.param_info, bitmapqual, loop_count);
  return pathnode;
}

/**
 * create_bitmap_and_path
 *   Creates a path node representing a BitmapAnd.
 */
export function create_bitmap_and_path(root: PlannerInfo, rel: RelOptInfo, bitmapquals: List): BitmapAndPath {
  const pathnode: BitmapAndPath = makeNode(BitmapAndPath, T_BitmapAndPath);
  let required_outer: Bitmapset = null;
  let lc: ListCell = null;
  pathnode.pathtype = T_BitmapAnd;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  // Identify the required outer rels as the union of what the child paths
  // depend on.  (Alternatively, we could insist that the caller pass this
  // in, but it's more convenient and reliable to compute it here.)
  for (let lc__state = { l: bitmapquals, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const bitmapqual: Path = lc.ptr_value;
    required_outer = bms_add_members(required_outer, bitmapqual.param_info ? bitmapqual.param_info.ppi_req_outer : null);
  }
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  // Currently, a BitmapHeapPath, BitmapAndPath, or BitmapOrPath will be
  // parallel-safe if and only if rel->consider_parallel is set.  So, we can
  // set the flag for this path based only on the relation-level flag,
  // without actually iterating over the list of children.
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = 0;
  pathnode.pathkeys = null; // always unordered
  pathnode.bitmapquals = bitmapquals;
  // this sets bitmapselectivity as well as the regular cost fields:
  cost_bitmap_and_node(pathnode, root);
  return pathnode;
}

/**
 * create_bitmap_or_path
 *   Creates a path node representing a BitmapOr.
 */
export function create_bitmap_or_path(root: PlannerInfo, rel: RelOptInfo, bitmapquals: List): BitmapOrPath {
  const pathnode: BitmapOrPath = makeNode(BitmapOrPath, T_BitmapOrPath);
  let required_outer: Bitmapset = null;
  let lc: ListCell = null;
  pathnode.pathtype = T_BitmapOr;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  // Identify the required outer rels as the union of what the child paths
  // depend on.  (Alternatively, we could insist that the caller pass this
  // in, but it's more convenient and reliable to compute it here.)
  for (let lc__state = { l: bitmapquals, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const bitmapqual: Path = lc.ptr_value;
    required_outer = bms_add_members(required_outer, bitmapqual.param_info ? bitmapqual.param_info.ppi_req_outer : null);
  }
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  // Currently, a BitmapHeapPath, BitmapAndPath, or BitmapOrPath will be
  // parallel-safe if and only if rel->consider_parallel is set.  So, we can
  // set the flag for this path based only on the relation-level flag,
  // without actually iterating over the list of children.
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = 0;
  pathnode.pathkeys = null; // always unordered
  pathnode.bitmapquals = bitmapquals;
  // this sets bitmapselectivity as well as the regular cost fields:
  cost_bitmap_or_node(pathnode, root);
  return pathnode;
}

/**
 * create_tidscan_path
 *   Creates a path corresponding to a scan by TID, returning the pathnode.
 */
export function create_tidscan_path(root: PlannerInfo, rel: RelOptInfo, tidquals: List, required_outer: Bitmapset): TidPath {
  const pathnode: TidPath = makeNode(TidPath, T_TidPath);
  pathnode.pathtype = T_TidScan;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = 0;
  pathnode.pathkeys = null; // always unordered
  pathnode.tidquals = tidquals;
  cost_tidscan(pathnode, root, rel, tidquals, pathnode.param_info);
  return pathnode;
}

/**
 * create_tidrangescan_path
 *   Creates a path corresponding to a scan by a range of TIDs, returning
 *   the pathnode.
 */
export function create_tidrangescan_path(root: PlannerInfo, rel: RelOptInfo, tidrangequals: List, required_outer: Bitmapset, parallel_workers: number): TidRangePath {
  const pathnode: TidRangePath = makeNode(TidRangePath, T_TidRangePath);
  pathnode.pathtype = T_TidRangeScan;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  pathnode.parallel_aware = parallel_workers > 0;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = parallel_workers;
  pathnode.pathkeys = null; // always unordered
  pathnode.tidrangequals = tidrangequals;
  cost_tidrangescan(pathnode, root, rel, tidrangequals, pathnode.param_info);
  return pathnode;
}

/**
 * create_append_path
 *   Creates a path corresponding to an Append plan, returning the
 *   pathnode.
 *
 * Note that we must handle subpaths = NIL, representing a dummy access path.
 * Also, there are callers that pass root = NULL.
 *
 * 'rows', when passed as a non-negative number, will be used to overwrite the
 * returned path's row estimate.  Otherwise, the row estimate is calculated
 * by totalling the row estimates from the 'subpaths' list.
 */
export function create_append_path(root: PlannerInfo, rel: RelOptInfo, input: AppendPathInput, pathkeys: List, required_outer: Bitmapset, parallel_workers: number, parallel_aware: boolean, rows: number): AppendPath {
  const pathnode: AppendPath = makeNode(AppendPath, T_AppendPath);
  let l: ListCell = null;
  pathnode.child_append_relid_sets = input.child_append_relid_sets;
  pathnode.pathtype = T_Append;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  // If this is for a baserel (not a join or non-leaf partition), we prefer
  // to apply get_baserel_parampathinfo to construct a full ParamPathInfo
  // for the path.  This supports building a Memoize path atop this path,
  // and if this is a partitioned table the info may be useful for run-time
  // pruning (cf make_partition_pruneinfo()).  Note that its ppi_clauses and
  // ppi_serials may include clauses that the child paths cannot enforce;
  // see comments for ParamPathInfo.
  //
  // However, if we don't have "root" then that won't work and we fall back
  // on the simpler get_appendrel_parampathinfo.  There's no point in doing
  // the more expensive thing for a dummy path, either.
  if (rel.reloptkind === RELOPT_BASEREL && root !== null && input.subpaths !== null) {
    pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  } else {
    pathnode.param_info = get_appendrel_parampathinfo(rel, required_outer);
  }
  pathnode.parallel_aware = parallel_aware;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = parallel_workers;
  pathnode.pathkeys = pathkeys;
  // For parallel append, non-partial paths are sorted by descending total
  // costs. That way, the total time to finish all non-partial paths is
  // minimized.  Also, the partial paths are sorted by descending startup
  // costs.  There may be some paths that require to do startup work by a
  // single worker.  In such case, it's better for workers to choose the
  // expensive ones first, whereas the leader should choose the cheapest
  // startup plan.
  if (pathnode.parallel_aware) {
    // We mustn't fiddle with the order of subpaths when the Append has
    // pathkeys.  The order they're listed in is critical to keeping the
    // pathkeys valid.
    list_sort(input.subpaths, append_total_cost_compare);
    list_sort(input.partial_subpaths, append_startup_cost_compare);
  }
  pathnode.first_partial_path = list_length(input.subpaths);
  pathnode.subpaths = list_concat(input.subpaths, input.partial_subpaths);
  // Apply query-wide LIMIT if known and path is for sole base relation.
  // (Handling this at this low level is a bit klugy.)
  if (root !== null && bms_equal(rel.relids, root.all_query_rels)) {
    pathnode.limit_tuples = root.limit_tuples;
  } else {
    pathnode.limit_tuples = -1;
  }
  for (let l__state = { l: pathnode.subpaths, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const subpath: Path = l.ptr_value;
    pathnode.parallel_safe = pathnode.parallel_safe && subpath.parallel_safe;
    // All child paths must have same parameterization
  }
  // If there's exactly one child path then the output of the Append is
  // necessarily ordered the same as the child's, so we can inherit the
  // child's pathkeys if any, overriding whatever the caller might've said.
  // Furthermore, if the child's parallel awareness matches the Append's,
  // then the Append is a no-op and will be discarded later (in setrefs.c).
  // Then we can inherit the child's size, cost and disabled-node count too,
  // effectively charging zero for the Append.  Otherwise, we must do the
  // normal costsize calculation.
  if (list_length(pathnode.subpaths) === 1) {
    const child: Path = list_nth_cell(pathnode.subpaths, 0).ptr_value;
    if (child.parallel_aware === parallel_aware) {
      pathnode.rows = child.rows;
      pathnode.disabled_nodes = child.disabled_nodes;
      pathnode.startup_cost = child.startup_cost;
      pathnode.total_cost = child.total_cost;
    } else {
      cost_append(pathnode, root);
    }
    // Must do this last, else cost_append complains
    pathnode.pathkeys = child.pathkeys;
  } else {
    cost_append(pathnode, root);
  }
  // If the caller provided a row estimate, override the computed value.
  if (rows >= 0) {
    pathnode.rows = rows;
  }
  return pathnode;
}

/**
 * append_total_cost_compare
 *   list_sort comparator for sorting append child paths
 *   by total_cost descending
 *
 * For equal total costs, we fall back to comparing startup costs; if those
 * are equal too, break ties using bms_compare on the paths' relids.
 * (This is to avoid getting unpredictable results from list_sort.)
 */
export function append_total_cost_compare(a: ListCell, b: ListCell): number {
  const path1: Path = a.ptr_value;
  const path2: Path = b.ptr_value;
  let cmp: number = 0;
  cmp = compare_path_costs(path1, path2, TOTAL_COST);
  if (cmp !== 0) {
    return -cmp;
  }
  return bms_compare(path1.parent.relids, path2.parent.relids);
}

/**
 * append_startup_cost_compare
 *   list_sort comparator for sorting append child paths
 *   by startup_cost descending
 *
 * For equal startup costs, we fall back to comparing total costs; if those
 * are equal too, break ties using bms_compare on the paths' relids.
 * (This is to avoid getting unpredictable results from list_sort.)
 */
export function append_startup_cost_compare(a: ListCell, b: ListCell): number {
  const path1: Path = a.ptr_value;
  const path2: Path = b.ptr_value;
  let cmp: number = 0;
  cmp = compare_path_costs(path1, path2, STARTUP_COST);
  if (cmp !== 0) {
    return -cmp;
  }
  return bms_compare(path1.parent.relids, path2.parent.relids);
}

/**
 * create_merge_append_path
 *   Creates a path corresponding to a MergeAppend plan, returning the
 *   pathnode.
 */
export function create_merge_append_path(root: PlannerInfo, rel: RelOptInfo, subpaths: List, child_append_relid_sets: List, pathkeys: List, required_outer: Bitmapset): MergeAppendPath {
  const pathnode: MergeAppendPath = makeNode(MergeAppendPath, T_MergeAppendPath);
  let input_disabled_nodes: number = 0;
  let input_startup_cost: Cost = 0;
  let input_total_cost: Cost = 0;
  let l: ListCell = null;
  // We don't currently support parameterized MergeAppend paths, as
  // explained in the comments for generate_orderedappend_paths.
  pathnode.child_append_relid_sets = child_append_relid_sets;
  pathnode.pathtype = T_MergeAppend;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  pathnode.param_info = null;
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = 0;
  pathnode.pathkeys = pathkeys;
  pathnode.subpaths = subpaths;
  // Apply query-wide LIMIT if known and path is for sole base relation.
  // (Handling this at this low level is a bit klugy.)
  if (bms_equal(rel.relids, root.all_query_rels)) {
    pathnode.limit_tuples = root.limit_tuples;
  } else {
    pathnode.limit_tuples = -1;
  }
  // Add up the sizes and costs of the input paths.
  pathnode.rows = 0;
  input_disabled_nodes = 0;
  input_startup_cost = 0;
  input_total_cost = 0;
  for (let l__state = { l: subpaths, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    let subpath: Path = l.ptr_value;
    const presorted_keys = [0];
    // dummy for result of
    // cost_sort/cost_incremental_sort
    // All child paths should be unparameterized
    pathnode.rows += subpath.rows;
    pathnode.parallel_safe = pathnode.parallel_safe && subpath.parallel_safe;
    if (!pathkeys_count_contained_in(pathkeys, subpath.pathkeys, presorted_keys)) {
      const sort_path = new Path();
      // We'll need to insert a Sort node, so include costs for that. We
      // choose to use incremental sort if it is enabled and there are
      // presorted keys; otherwise we use full sort.
      //
      // We can use the parent's LIMIT if any, since we certainly won't
      // pull more than that many tuples from any child.
      if (enable_incremental_sort && presorted_keys[0] > 0) {
        cost_incremental_sort(sort_path, root, pathkeys, presorted_keys[0], subpath.disabled_nodes, subpath.startup_cost, subpath.total_cost, subpath.rows, subpath.pathtarget.width, 0, work_mem, pathnode.limit_tuples);
      } else {
        cost_sort(sort_path, root, pathkeys, subpath.disabled_nodes, subpath.total_cost, subpath.rows, subpath.pathtarget.width, 0, work_mem, pathnode.limit_tuples);
      }
      subpath = sort_path;
    }
    input_disabled_nodes += subpath.disabled_nodes;
    input_startup_cost += subpath.startup_cost;
    input_total_cost += subpath.total_cost;
  }
  // Now we can compute total costs of the MergeAppend.  If there's exactly
  // one child path and its parallel awareness matches that of the
  // MergeAppend, then the MergeAppend is a no-op and will be discarded
  // later (in setrefs.c); otherwise we do the normal cost calculation.
  if (list_length(subpaths) === 1 && list_nth_cell(subpaths, 0).ptr_value.parallel_aware === pathnode.parallel_aware) {
    pathnode.disabled_nodes = input_disabled_nodes;
    pathnode.startup_cost = input_startup_cost;
    pathnode.total_cost = input_total_cost;
  } else {
    cost_merge_append(pathnode, root, pathkeys, list_length(subpaths), input_disabled_nodes, input_startup_cost, input_total_cost, pathnode.rows);
  }
  return pathnode;
}

/**
 * create_group_result_path
 *   Creates a path representing a Result-and-nothing-else plan.
 *
 * This is only used for degenerate grouping cases, in which we know we
 * need to produce one result row, possibly filtered by a HAVING qual.
 */
export function create_group_result_path(root: PlannerInfo, rel: RelOptInfo, target: PathTarget, havingqual: List): GroupResultPath {
  const pathnode: GroupResultPath = makeNode(GroupResultPath, T_GroupResultPath);
  pathnode.pathtype = T_Result;
  pathnode.parent = rel;
  pathnode.pathtarget = target;
  pathnode.param_info = null; // there are no other rels...
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = 0;
  pathnode.pathkeys = null;
  pathnode.quals = havingqual;
  // We can't quite use cost_resultscan() because the quals we want to
  // account for are not baserestrict quals of the rel.  Might as well just
  // hack it here.
  pathnode.rows = 1;
  pathnode.startup_cost = target.cost.startup;
  pathnode.total_cost = target.cost.startup + cpu_tuple_cost + target.cost.per_tuple;
  // Add cost of qual, if any --- but we ignore its selectivity, since our
  // rowcount estimate should be 1 no matter what the qual is.
  if (havingqual) {
    const qual_cost = new QualCost();
    cost_qual_eval(qual_cost, havingqual, root);
    // havingqual is evaluated once at startup
    pathnode.startup_cost += qual_cost.startup + qual_cost.per_tuple;
    pathnode.total_cost += qual_cost.startup + qual_cost.per_tuple;
  }
  return pathnode;
}

/**
 * create_material_path
 *   Creates a path corresponding to a Material plan, returning the
 *   pathnode.
 */
export function create_material_path(rel: RelOptInfo, subpath: Path, enabled: boolean): MaterialPath {
  const pathnode: MaterialPath = makeNode(MaterialPath, T_MaterialPath);
  pathnode.pathtype = T_Material;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  pathnode.param_info = get_wrapper_parampathinfo(subpath);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel && subpath.parallel_safe;
  pathnode.parallel_workers = subpath.parallel_workers;
  pathnode.pathkeys = subpath.pathkeys;
  pathnode.subpath = subpath;
  cost_material(pathnode, enabled, subpath.disabled_nodes, subpath.startup_cost, subpath.total_cost, subpath.rows, subpath.pathtarget.width);
  return pathnode;
}

/**
 * create_memoize_path
 *   Creates a path corresponding to a Memoize plan, returning the pathnode.
 */
export function create_memoize_path(root: PlannerInfo, rel: RelOptInfo, subpath: Path, param_exprs: List, hash_operators: List, singlerow: boolean, binary_mode: boolean, est_calls: Cardinality): MemoizePath {
  const pathnode: MemoizePath = makeNode(MemoizePath, T_MemoizePath);
  pathnode.pathtype = T_Memoize;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  pathnode.param_info = get_wrapper_parampathinfo(subpath);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel && subpath.parallel_safe;
  pathnode.parallel_workers = subpath.parallel_workers;
  pathnode.pathkeys = subpath.pathkeys;
  pathnode.subpath = subpath;
  pathnode.hash_operators = hash_operators;
  pathnode.param_exprs = param_exprs;
  pathnode.singlerow = singlerow;
  pathnode.binary_mode = binary_mode;
  // For now we set est_entries to 0.  cost_memoize_rescan() does all the
  // hard work to determine how many cache entries there are likely to be,
  // so it seems best to leave it up to that function to fill this field in.
  // If left at 0, the executor will make a guess at a good value.
  pathnode.est_entries = 0;
  pathnode.est_calls = clamp_row_est(est_calls);
  // These will also be set later in cost_memoize_rescan()
  pathnode.est_unique_keys = 0;
  pathnode.est_hit_ratio = 0;
  // We should not be asked to generate this path type when memoization is
  // disabled, so set our count of disabled nodes equal to the subpath's
  // count.
  //
  // It would be nice to also Assert that memoization is enabled, but the
  // value of enable_memoize is not controlling: what we would need to check
  // is that the JoinPathExtraData's pgs_mask included PGS_NESTLOOP_MEMOIZE.
  pathnode.disabled_nodes = subpath.disabled_nodes;
  // Add a small additional charge for caching the first entry.  All the
  // harder calculations for rescans are performed in cost_memoize_rescan().
  pathnode.startup_cost = subpath.startup_cost + cpu_tuple_cost;
  pathnode.total_cost = subpath.total_cost + cpu_tuple_cost;
  pathnode.rows = subpath.rows;
  return pathnode;
}

/**
 * create_gather_merge_path
 *
 *   Creates a path corresponding to a gather merge scan, returning
 *   the pathnode.
 */
export function create_gather_merge_path(root: PlannerInfo, rel: RelOptInfo, subpath: Path, target: PathTarget, pathkeys: List, required_outer: Bitmapset, rows: Arr<number>): GatherMergePath {
  const pathnode: GatherMergePath = makeNode(GatherMergePath, T_GatherMergePath);
  let input_disabled_nodes: number = 0;
  let input_startup_cost: Cost = 0;
  let input_total_cost: Cost = 0;
  // The subpath should guarantee that it is adequately ordered either by
  // adding an explicit sort node or by using presorted input.  We cannot
  // add an explicit Sort node for the subpath in createplan.c on additional
  // pathkeys, because we can't guarantee the sort would be safe.  For
  // example, expressions may be volatile or otherwise parallel unsafe.
  if (!pathkeys_contained_in(pathkeys, subpath.pathkeys)) {
    throw elog(21, $c, 1836, 'create_gather_merge_path')("gather merge input not sufficiently sorted");
  }
  pathnode.pathtype = T_GatherMerge;
  pathnode.parent = rel;
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  pathnode.parallel_aware = false;
  pathnode.subpath = subpath;
  pathnode.num_workers = subpath.parallel_workers;
  pathnode.pathkeys = pathkeys;
  pathnode.pathtarget = target ? target : rel.reltarget;
  input_disabled_nodes += subpath.disabled_nodes;
  input_startup_cost += subpath.startup_cost;
  input_total_cost += subpath.total_cost;
  cost_gather_merge(pathnode, root, rel, pathnode.param_info, input_disabled_nodes, input_startup_cost, input_total_cost, rows);
  return pathnode;
}

/**
 * create_gather_path
 *   Creates a path corresponding to a gather scan, returning the
 *   pathnode.
 *
 * 'rows' may optionally be set to override row estimates from other sources.
 */
export function create_gather_path(root: PlannerInfo, rel: RelOptInfo, subpath: Path, target: PathTarget, required_outer: Bitmapset, rows: Arr<number>): GatherPath {
  const pathnode: GatherPath = makeNode(GatherPath, T_GatherPath);
  pathnode.pathtype = T_Gather;
  pathnode.parent = rel;
  pathnode.pathtarget = target;
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = false;
  pathnode.parallel_workers = 0;
  pathnode.pathkeys = null; // Gather has unordered result
  pathnode.subpath = subpath;
  pathnode.num_workers = subpath.parallel_workers;
  pathnode.single_copy = false;
  if (pathnode.num_workers === 0) {
    pathnode.pathkeys = subpath.pathkeys;
    pathnode.num_workers = 1;
    pathnode.single_copy = true;
  }
  cost_gather(pathnode, root, rel, pathnode.param_info, rows);
  return pathnode;
}

/**
 * create_subqueryscan_path
 *   Creates a path corresponding to a scan of a subquery,
 *   returning the pathnode.
 *
 * Caller must pass trivial_pathtarget = true if it believes rel->reltarget to
 * be trivial, ie just a fetch of all the subquery output columns in order.
 * While we could determine that here, the caller can usually do it more
 * efficiently (or at least amortize it over multiple calls).
 */
export function create_subqueryscan_path(root: PlannerInfo, rel: RelOptInfo, subpath: Path, trivial_pathtarget: boolean, pathkeys: List, required_outer: Bitmapset): SubqueryScanPath {
  const pathnode: SubqueryScanPath = makeNode(SubqueryScanPath, T_SubqueryScanPath);
  pathnode.pathtype = T_SubqueryScan;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel && subpath.parallel_safe;
  pathnode.parallel_workers = subpath.parallel_workers;
  pathnode.pathkeys = pathkeys;
  pathnode.subpath = subpath;
  cost_subqueryscan(pathnode, root, rel, pathnode.param_info, trivial_pathtarget);
  return pathnode;
}

/**
 * create_functionscan_path
 *   Creates a path corresponding to a sequential scan of a function,
 *   returning the pathnode.
 */
export function create_functionscan_path(root: PlannerInfo, rel: RelOptInfo, pathkeys: List, required_outer: Bitmapset): Path {
  const pathnode: Path = makeNode(Path, T_Path);
  pathnode.pathtype = T_FunctionScan;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = 0;
  pathnode.pathkeys = pathkeys;
  cost_functionscan(pathnode, root, rel, pathnode.param_info);
  return pathnode;
}

/**
 * create_tablefuncscan_path
 *   Creates a path corresponding to a sequential scan of a table function,
 *   returning the pathnode.
 */
export function create_tablefuncscan_path(root: PlannerInfo, rel: RelOptInfo, required_outer: Bitmapset): Path {
  const pathnode: Path = makeNode(Path, T_Path);
  pathnode.pathtype = T_TableFuncScan;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = 0;
  pathnode.pathkeys = null; // result is always unordered
  cost_tablefuncscan(pathnode, root, rel, pathnode.param_info);
  return pathnode;
}

/**
 * create_valuesscan_path
 *   Creates a path corresponding to a scan of a VALUES list,
 *   returning the pathnode.
 */
export function create_valuesscan_path(root: PlannerInfo, rel: RelOptInfo, required_outer: Bitmapset): Path {
  const pathnode: Path = makeNode(Path, T_Path);
  pathnode.pathtype = T_ValuesScan;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = 0;
  pathnode.pathkeys = null; // result is always unordered
  cost_valuesscan(pathnode, root, rel, pathnode.param_info);
  return pathnode;
}

/**
 * create_ctescan_path
 *   Creates a path corresponding to a scan of a non-self-reference CTE,
 *   returning the pathnode.
 */
export function create_ctescan_path(root: PlannerInfo, rel: RelOptInfo, pathkeys: List, required_outer: Bitmapset): Path {
  const pathnode: Path = makeNode(Path, T_Path);
  pathnode.pathtype = T_CteScan;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = 0;
  pathnode.pathkeys = pathkeys;
  cost_ctescan(pathnode, root, rel, pathnode.param_info);
  return pathnode;
}

/**
 * create_namedtuplestorescan_path
 *   Creates a path corresponding to a scan of a named tuplestore, returning
 *   the pathnode.
 */
export function create_namedtuplestorescan_path(root: PlannerInfo, rel: RelOptInfo, required_outer: Bitmapset): Path {
  const pathnode: Path = makeNode(Path, T_Path);
  pathnode.pathtype = T_NamedTuplestoreScan;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = 0;
  pathnode.pathkeys = null; // result is always unordered
  cost_namedtuplestorescan(pathnode, root, rel, pathnode.param_info);
  return pathnode;
}

/**
 * create_resultscan_path
 *   Creates a path corresponding to a scan of an RTE_RESULT relation,
 *   returning the pathnode.
 */
export function create_resultscan_path(root: PlannerInfo, rel: RelOptInfo, required_outer: Bitmapset): Path {
  const pathnode: Path = makeNode(Path, T_Path);
  pathnode.pathtype = T_Result;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = 0;
  pathnode.pathkeys = null; // result is always unordered
  cost_resultscan(pathnode, root, rel, pathnode.param_info);
  return pathnode;
}

/**
 * create_worktablescan_path
 *   Creates a path corresponding to a scan of a self-reference CTE,
 *   returning the pathnode.
 */
export function create_worktablescan_path(root: PlannerInfo, rel: RelOptInfo, required_outer: Bitmapset): Path {
  const pathnode: Path = makeNode(Path, T_Path);
  pathnode.pathtype = T_WorkTableScan;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = 0;
  pathnode.pathkeys = null; // result is always unordered
  // Cost is the same as for a regular CTE scan
  cost_ctescan(pathnode, root, rel, pathnode.param_info);
  return pathnode;
}

/**
 * create_foreignscan_path
 *   Creates a path corresponding to a scan of a foreign base table,
 *   returning the pathnode.
 *
 * This function is never called from core Postgres; rather, it's expected
 * to be called by the GetForeignPaths function of a foreign data wrapper.
 * We make the FDW supply all fields of the path, since we do not have any way
 * to calculate them in core.  However, there is a usually-sane default for
 * the pathtarget (rel->reltarget), so we let a NULL for "target" select that.
 */
export function create_foreignscan_path(root: PlannerInfo, rel: RelOptInfo, target: PathTarget, rows: number, disabled_nodes: number, startup_cost: Cost, total_cost: Cost, pathkeys: List, required_outer: Bitmapset, fdw_outerpath: Path, fdw_restrictinfo: List, fdw_private: List): ForeignPath {
  const pathnode: ForeignPath = makeNode(ForeignPath, T_ForeignPath);
  // Historically some FDWs were confused about when to use this
  pathnode.pathtype = T_ForeignScan;
  pathnode.parent = rel;
  pathnode.pathtarget = target ? target : rel.reltarget;
  pathnode.param_info = get_baserel_parampathinfo(root, rel, required_outer);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = 0;
  pathnode.rows = rows;
  pathnode.disabled_nodes = disabled_nodes;
  pathnode.startup_cost = startup_cost;
  pathnode.total_cost = total_cost;
  pathnode.pathkeys = pathkeys;
  pathnode.fdw_outerpath = fdw_outerpath;
  pathnode.fdw_restrictinfo = fdw_restrictinfo;
  pathnode.fdw_private = fdw_private;
  return pathnode;
}

/**
 * create_foreign_join_path
 *   Creates a path corresponding to a scan of a foreign join,
 *   returning the pathnode.
 *
 * This function is never called from core Postgres; rather, it's expected
 * to be called by the GetForeignJoinPaths function of a foreign data wrapper.
 * We make the FDW supply all fields of the path, since we do not have any way
 * to calculate them in core.  However, there is a usually-sane default for
 * the pathtarget (rel->reltarget), so we let a NULL for "target" select that.
 */
export function create_foreign_join_path(root: PlannerInfo, rel: RelOptInfo, target: PathTarget, rows: number, disabled_nodes: number, startup_cost: Cost, total_cost: Cost, pathkeys: List, required_outer: Bitmapset, fdw_outerpath: Path, fdw_restrictinfo: List, fdw_private: List): ForeignPath {
  const pathnode: ForeignPath = makeNode(ForeignPath, T_ForeignPath);
  // We should use get_joinrel_parampathinfo to handle parameterized paths,
  // but the API of this function doesn't support it, and existing
  // extensions aren't yet trying to build such paths anyway.  For the
  // moment just throw an error if someone tries it; eventually we should
  // revisit this.
  if (required_outer !== null || rel.lateral_relids !== null) {
    throw elog(21, $c, 2199, 'create_foreign_join_path')("parameterized foreign joins are not supported yet");
  }
  pathnode.pathtype = T_ForeignScan;
  pathnode.parent = rel;
  pathnode.pathtarget = target ? target : rel.reltarget;
  pathnode.param_info = null; // XXX see above
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = 0;
  pathnode.rows = rows;
  pathnode.disabled_nodes = disabled_nodes;
  pathnode.startup_cost = startup_cost;
  pathnode.total_cost = total_cost;
  pathnode.pathkeys = pathkeys;
  pathnode.fdw_outerpath = fdw_outerpath;
  pathnode.fdw_restrictinfo = fdw_restrictinfo;
  pathnode.fdw_private = fdw_private;
  return pathnode;
}

/**
 * create_foreign_upper_path
 *   Creates a path corresponding to an upper relation that's computed
 *   directly by an FDW, returning the pathnode.
 *
 * This function is never called from core Postgres; rather, it's expected to
 * be called by the GetForeignUpperPaths function of a foreign data wrapper.
 * We make the FDW supply all fields of the path, since we do not have any way
 * to calculate them in core.  However, there is a usually-sane default for
 * the pathtarget (rel->reltarget), so we let a NULL for "target" select that.
 */
export function create_foreign_upper_path(root: PlannerInfo, rel: RelOptInfo, target: PathTarget, rows: number, disabled_nodes: number, startup_cost: Cost, total_cost: Cost, pathkeys: List, fdw_outerpath: Path, fdw_restrictinfo: List, fdw_private: List): ForeignPath {
  const pathnode: ForeignPath = makeNode(ForeignPath, T_ForeignPath);
  // Upper relations should never have any lateral references, since joining
  // is complete.
  pathnode.pathtype = T_ForeignScan;
  pathnode.parent = rel;
  pathnode.pathtarget = target ? target : rel.reltarget;
  pathnode.param_info = null;
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel;
  pathnode.parallel_workers = 0;
  pathnode.rows = rows;
  pathnode.disabled_nodes = disabled_nodes;
  pathnode.startup_cost = startup_cost;
  pathnode.total_cost = total_cost;
  pathnode.pathkeys = pathkeys;
  pathnode.fdw_outerpath = fdw_outerpath;
  pathnode.fdw_restrictinfo = fdw_restrictinfo;
  pathnode.fdw_private = fdw_private;
  return pathnode;
}

/**
 * calc_nestloop_required_outer
 *   Compute the required_outer set for a nestloop join path
 *
 * Note: when considering a child join, the inputs nonetheless use top-level
 * parent relids
 *
 * Note: result must not share storage with either input
 */
export function calc_nestloop_required_outer(outerrelids: Bitmapset, outer_paramrels: Bitmapset, innerrelids: Bitmapset, inner_paramrels: Bitmapset): Bitmapset {
  let required_outer: Bitmapset = null;
  // inner_path can require rels from outer path, but not vice versa
  // easy case if inner path is not parameterized
  if (inner_paramrels === null) {
    return bms_copy(outer_paramrels);
  }
  // else, form the union ...
  required_outer = bms_union(outer_paramrels, inner_paramrels);
  // ... and remove any mention of now-satisfied outer rels
  required_outer = bms_del_members(required_outer, outerrelids);
  return required_outer;
}

/**
 * calc_non_nestloop_required_outer
 *   Compute the required_outer set for a merge or hash join path
 *
 * Note: result must not share storage with either input
 */
export function calc_non_nestloop_required_outer(outer_path: Path, inner_path: Path): Bitmapset {
  const outer_paramrels: Bitmapset = outer_path.param_info ? outer_path.param_info.ppi_req_outer : null;
  const inner_paramrels: Bitmapset = inner_path.param_info ? inner_path.param_info.ppi_req_outer : null;
  let innerrelids: Bitmapset = null;
  let outerrelids: Bitmapset = null;
  let required_outer: Bitmapset = null;
  // Any parameterization of the input paths refers to topmost parents of
  // the relevant relations, because reparameterize_path_by_child() hasn't
  // been called yet.  So we must consider topmost parents of the relations
  // being joined, too, while checking for disallowed parameterization
  // cases.
  if (inner_path.parent.top_parent_relids) {
    innerrelids = inner_path.parent.top_parent_relids;
  } else {
    innerrelids = inner_path.parent.relids;
  }
  if (outer_path.parent.top_parent_relids) {
    outerrelids = outer_path.parent.top_parent_relids;
  } else {
    outerrelids = outer_path.parent.relids;
  }
  // neither path can require rels from the other
  // form the union ...
  required_outer = bms_union(outer_paramrels, inner_paramrels);
  // we do not need an explicit test for empty; bms_union gets it right
  return required_outer;
}

/**
 * create_nestloop_path
 *   Creates a pathnode corresponding to a nestloop join between two
 *   relations.
 *
 * 'joinrel' is the join relation.
 * 'jointype' is the type of join required
 * 'workspace' is the result from initial_cost_nestloop
 * 'extra' contains various information about the join
 * 'outer_path' is the outer path
 * 'inner_path' is the inner path
 * 'restrict_clauses' are the RestrictInfo nodes to apply at the join
 * 'pathkeys' are the path keys of the new join path
 * 'required_outer' is the set of required outer rels
 *
 * Returns the resulting path node.
 */
export function create_nestloop_path(root: PlannerInfo, joinrel: RelOptInfo, jointype: JoinType, workspace: JoinCostWorkspace, extra: JoinPathExtraData, outer_path: Path, inner_path: Path, restrict_clauses_in: List, pathkeys: List, required_outer: Bitmapset): NestPath {
  const restrict_clauses = [restrict_clauses_in];
  const pathnode: NestPath = makeNode(NestPath, T_NestPath);
  const inner_req_outer: Bitmapset = inner_path.param_info ? inner_path.param_info.ppi_req_outer : null;
  let outerrelids: Bitmapset = null;
  // Paths are parameterized by top-level parents, so run parameterization
  // tests on the parent relids.
  if (outer_path.parent.top_parent_relids) {
    outerrelids = outer_path.parent.top_parent_relids;
  } else {
    outerrelids = outer_path.parent.relids;
  }
  // If the inner path is parameterized by the outer, we must drop any
  // restrict_clauses that are due to be moved into the inner path.  We have
  // to do this now, rather than postpone the work till createplan time,
  // because the restrict_clauses list can affect the size and cost
  // estimates for this path.  We detect such clauses by checking for serial
  // number match to clauses already enforced in the inner path.
  if (bms_overlap(inner_req_outer, outerrelids)) {
    const enforced_serials: Bitmapset = get_param_path_clause_serials(inner_path);
    let jclauses: List = null;
    let lc: ListCell = null;
    for (let lc__state = { l: restrict_clauses[0], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const rinfo: RestrictInfo = lc.ptr_value;
      if (!bms_is_member(rinfo.rinfo_serial, enforced_serials)) {
        jclauses = lappend(jclauses, rinfo);
      }
    }
    restrict_clauses[0] = jclauses;
  }
  pathnode.pathtype = T_NestLoop;
  pathnode.parent = joinrel;
  pathnode.pathtarget = joinrel.reltarget;
  pathnode.param_info = get_joinrel_parampathinfo(root, joinrel, outer_path, inner_path, extra.sjinfo, required_outer, restrict_clauses);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = joinrel.consider_parallel && outer_path.parallel_safe && inner_path.parallel_safe;
  // This is a foolish way to estimate parallel_workers, but for now...
  pathnode.parallel_workers = outer_path.parallel_workers;
  pathnode.pathkeys = pathkeys;
  pathnode.jointype = jointype;
  pathnode.inner_unique = extra.inner_unique;
  pathnode.outerjoinpath = outer_path;
  pathnode.innerjoinpath = inner_path;
  pathnode.joinrestrictinfo = restrict_clauses[0];
  final_cost_nestloop(root, pathnode, workspace, extra);
  return pathnode;
}

/**
 * create_mergejoin_path
 *   Creates a pathnode corresponding to a mergejoin join between
 *   two relations
 *
 * 'joinrel' is the join relation
 * 'jointype' is the type of join required
 * 'workspace' is the result from initial_cost_mergejoin
 * 'extra' contains various information about the join
 * 'outer_path' is the outer path
 * 'inner_path' is the inner path
 * 'restrict_clauses' are the RestrictInfo nodes to apply at the join
 * 'pathkeys' are the path keys of the new join path
 * 'required_outer' is the set of required outer rels
 * 'mergeclauses' are the RestrictInfo nodes to use as merge clauses
 *   (this should be a subset of the restrict_clauses list)
 * 'outersortkeys' are the sort varkeys for the outer relation
 * 'innersortkeys' are the sort varkeys for the inner relation
 * 'outer_presorted_keys' is the number of presorted keys of the outer path
 */
export function create_mergejoin_path(root: PlannerInfo, joinrel: RelOptInfo, jointype: JoinType, workspace: JoinCostWorkspace, extra: JoinPathExtraData, outer_path: Path, inner_path: Path, restrict_clauses_in: List, pathkeys: List, required_outer: Bitmapset, mergeclauses: List, outersortkeys: List, innersortkeys: List, outer_presorted_keys: number): MergePath {
  const restrict_clauses = [restrict_clauses_in];
  const pathnode: MergePath = makeNode(MergePath, T_MergePath);
  pathnode.pathtype = T_MergeJoin;
  pathnode.parent = joinrel;
  pathnode.pathtarget = joinrel.reltarget;
  pathnode.param_info = get_joinrel_parampathinfo(root, joinrel, outer_path, inner_path, extra.sjinfo, required_outer, restrict_clauses);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = joinrel.consider_parallel && outer_path.parallel_safe && inner_path.parallel_safe;
  // This is a foolish way to estimate parallel_workers, but for now...
  pathnode.parallel_workers = outer_path.parallel_workers;
  pathnode.pathkeys = pathkeys;
  pathnode.jointype = jointype;
  pathnode.inner_unique = extra.inner_unique;
  pathnode.outerjoinpath = outer_path;
  pathnode.innerjoinpath = inner_path;
  pathnode.joinrestrictinfo = restrict_clauses[0];
  pathnode.path_mergeclauses = mergeclauses;
  pathnode.outersortkeys = outersortkeys;
  pathnode.innersortkeys = innersortkeys;
  pathnode.outer_presorted_keys = outer_presorted_keys;
  // pathnode->skip_mark_restore will be set by final_cost_mergejoin
  // pathnode->materialize_inner will be set by final_cost_mergejoin
  final_cost_mergejoin(root, pathnode, workspace, extra);
  return pathnode;
}

/**
 * create_hashjoin_path
 *   Creates a pathnode corresponding to a hash join between two relations.
 *
 * 'joinrel' is the join relation
 * 'jointype' is the type of join required
 * 'workspace' is the result from initial_cost_hashjoin
 * 'extra' contains various information about the join
 * 'outer_path' is the cheapest outer path
 * 'inner_path' is the cheapest inner path
 * 'parallel_hash' to select Parallel Hash of inner path (shared hash table)
 * 'restrict_clauses' are the RestrictInfo nodes to apply at the join
 * 'required_outer' is the set of required outer rels
 * 'hashclauses' are the RestrictInfo nodes to use as hash clauses
 *   (this should be a subset of the restrict_clauses list)
 */
export function create_hashjoin_path(root: PlannerInfo, joinrel: RelOptInfo, jointype: JoinType, workspace: JoinCostWorkspace, extra: JoinPathExtraData, outer_path: Path, inner_path: Path, parallel_hash: boolean, restrict_clauses_in: List, required_outer: Bitmapset, hashclauses: List): HashPath {
  const restrict_clauses = [restrict_clauses_in];
  const pathnode: HashPath = makeNode(HashPath, T_HashPath);
  pathnode.pathtype = T_HashJoin;
  pathnode.parent = joinrel;
  pathnode.pathtarget = joinrel.reltarget;
  pathnode.param_info = get_joinrel_parampathinfo(root, joinrel, outer_path, inner_path, extra.sjinfo, required_outer, restrict_clauses);
  pathnode.parallel_aware = joinrel.consider_parallel && parallel_hash;
  pathnode.parallel_safe = joinrel.consider_parallel && outer_path.parallel_safe && inner_path.parallel_safe;
  // This is a foolish way to estimate parallel_workers, but for now...
  pathnode.parallel_workers = outer_path.parallel_workers;
  // A hashjoin never has pathkeys, since its output ordering is
  // unpredictable due to possible batching.  XXX If the inner relation is
  // small enough, we could instruct the executor that it must not batch,
  // and then we could assume that the output inherits the outer relation's
  // ordering, which might save a sort step.  However there is considerable
  // downside if our estimate of the inner relation size is badly off. For
  // the moment we don't risk it.  (Note also that if we wanted to take this
  // seriously, joinpath.c would have to consider many more paths for the
  // outer rel than it does now.)
  pathnode.pathkeys = null;
  pathnode.jointype = jointype;
  pathnode.inner_unique = extra.inner_unique;
  pathnode.outerjoinpath = outer_path;
  pathnode.innerjoinpath = inner_path;
  pathnode.joinrestrictinfo = restrict_clauses[0];
  pathnode.path_hashclauses = hashclauses;
  // final_cost_hashjoin will fill in pathnode->num_batches
  final_cost_hashjoin(root, pathnode, workspace, extra);
  return pathnode;
}

/**
 * create_projection_path
 *   Creates a pathnode that represents performing a projection.
 *
 * 'rel' is the parent relation associated with the result
 * 'subpath' is the path representing the source of data
 * 'target' is the PathTarget to be computed
 */
export function create_projection_path(root: PlannerInfo, rel: RelOptInfo, subpath: Path, target: PathTarget): ProjectionPath {
  const pathnode: ProjectionPath = makeNode(ProjectionPath, T_ProjectionPath);
  let oldtarget: PathTarget = null;
  // We mustn't put a ProjectionPath directly above another; it's useless
  // and will confuse create_projection_plan.  Rather than making sure all
  // callers handle that, let's implement it here, by stripping off any
  // ProjectionPath in what we're given.  Given this rule, there won't be
  // more than one.
  if ((subpath as any as Node).type === T_ProjectionPath) {
    const subpp: ProjectionPath = subpath as any as ProjectionPath;
    subpath = subpp.subpath;
  }
  pathnode.pathtype = T_Result;
  pathnode.parent = rel;
  pathnode.pathtarget = target;
  pathnode.param_info = get_wrapper_parampathinfo(subpath);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel && subpath.parallel_safe && is_parallel_safe(root, target.exprs as any as Node);
  pathnode.parallel_workers = subpath.parallel_workers;
  // Projection does not change the sort order
  pathnode.pathkeys = subpath.pathkeys;
  pathnode.subpath = subpath;
  // We might not need a separate Result node.  If the input plan node type
  // can project, we can just tell it to project something else.  Or, if it
  // can't project but the desired target has the same expression list as
  // what the input will produce anyway, we can still give it the desired
  // tlist (possibly changing its ressortgroupref labels, but nothing else).
  // Note: in the latter case, create_projection_plan has to recheck our
  // conclusion; see comments therein.
  oldtarget = subpath.pathtarget;
  if (is_projection_capable_path(subpath) || equal(oldtarget.exprs, target.exprs)) {
    // No separate Result node needed
    pathnode.dummypp = true;
    // Set cost of plan as subpath's cost, adjusted for tlist replacement.
    pathnode.rows = subpath.rows;
    pathnode.disabled_nodes = subpath.disabled_nodes;
    pathnode.startup_cost = subpath.startup_cost + (target.cost.startup - oldtarget.cost.startup);
    pathnode.total_cost = subpath.total_cost + (target.cost.startup - oldtarget.cost.startup) + (target.cost.per_tuple - oldtarget.cost.per_tuple) * subpath.rows;
  } else {
    // We really do need the Result node
    pathnode.dummypp = false;
    // The Result node's cost is cpu_tuple_cost per row, plus the cost of
    // evaluating the tlist.  There is no qual to worry about.
    pathnode.rows = subpath.rows;
    pathnode.disabled_nodes = subpath.disabled_nodes;
    pathnode.startup_cost = subpath.startup_cost + target.cost.startup;
    pathnode.total_cost = subpath.total_cost + target.cost.startup + (cpu_tuple_cost + target.cost.per_tuple) * subpath.rows;
  }
  return pathnode;
}

/**
 * apply_projection_to_path
 *   Add a projection step, or just apply the target directly to given path.
 *
 * This has the same net effect as create_projection_path(), except that if
 * a separate Result plan node isn't needed, we just replace the given path's
 * pathtarget with the desired one.  This must be used only when the caller
 * knows that the given path isn't referenced elsewhere and so can be modified
 * in-place.
 *
 * If the input path is a GatherPath or GatherMergePath, we try to push the
 * new target down to its input as well; this is a yet more invasive
 * modification of the input path, which create_projection_path() can't do.
 *
 * Note that we mustn't change the source path's parent link; so when it is
 * add_path'd to "rel" things will be a bit inconsistent.  So far that has
 * not caused any trouble.
 *
 * 'rel' is the parent relation associated with the result
 * 'path' is the path representing the source of data
 * 'target' is the PathTarget to be computed
 */
export function apply_projection_to_path(root: PlannerInfo, rel: RelOptInfo, path: Path, target: PathTarget): Path {
  // If given path can't project, we might need a Result node, so make a
  // separate ProjectionPath.
  if (!is_projection_capable_path(path)) {
    return create_projection_path(root, rel, path, target);
  }
  let oldcost = new QualCost();
  // We can just jam the desired tlist into the existing path, being sure to
  // update its cost estimates appropriately.
  assignAs(QualCost, oldcost, path.pathtarget.cost);
  path.pathtarget = target;
  path.startup_cost += target.cost.startup - oldcost.startup;
  path.total_cost += target.cost.startup - oldcost.startup + (target.cost.per_tuple - oldcost.per_tuple) * path.rows;
  // If the path happens to be a Gather or GatherMerge path, we'd like to
  // arrange for the subpath to return the required target list so that
  // workers can help project.  But if there is something that is not
  // parallel-safe in the target expressions, then we can't.
  if (((path as any as Node).type === T_GatherPath || (path as any as Node).type === T_GatherMergePath) && is_parallel_safe(root, target.exprs as any as Node)) {
    // We always use create_projection_path here, even if the subpath is
    // projection-capable, so as to avoid modifying the subpath in place.
    // It seems unlikely at present that there could be any other
    // references to the subpath, but better safe than sorry.
    //
    // Note that we don't change the parallel path's cost estimates; it
    // might be appropriate to do so, to reflect the fact that the bulk of
    // the target evaluation will happen in workers.
    if ((path as any as Node).type === T_GatherPath) {
      const gpath: GatherPath = path as any as GatherPath;
      gpath.subpath = create_projection_path(root, gpath.subpath.parent, gpath.subpath, target);
    } else {
      const gmpath: GatherMergePath = path as any as GatherMergePath;
      gmpath.subpath = create_projection_path(root, gmpath.subpath.parent, gmpath.subpath, target);
    }
  } else if (path.parallel_safe && !is_parallel_safe(root, target.exprs as any as Node)) {
    // We're inserting a parallel-restricted target list into a path
    // currently marked parallel-safe, so we have to mark it as no longer
    // safe.
    path.parallel_safe = false;
  }
  return path;
}

/**
 * create_set_projection_path
 *   Creates a pathnode that represents performing a projection that
 *   includes set-returning functions.
 *
 * 'rel' is the parent relation associated with the result
 * 'subpath' is the path representing the source of data
 * 'target' is the PathTarget to be computed
 */
export function create_set_projection_path(root: PlannerInfo, rel: RelOptInfo, subpath: Path, target: PathTarget): ProjectSetPath {
  const pathnode: ProjectSetPath = makeNode(ProjectSetPath, T_ProjectSetPath);
  let tlist_rows: number = 0;
  let lc: ListCell = null;
  pathnode.pathtype = T_ProjectSet;
  pathnode.parent = rel;
  pathnode.pathtarget = target;
  // For now, assume we are above any joins, so no parameterization
  pathnode.param_info = null;
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel && subpath.parallel_safe && is_parallel_safe(root, target.exprs as any as Node);
  pathnode.parallel_workers = subpath.parallel_workers;
  // Projection does not change the sort order XXX?
  pathnode.pathkeys = subpath.pathkeys;
  pathnode.subpath = subpath;
  // Estimate number of rows produced by SRFs for each row of input; if
  // there's more than one in this node, use the maximum.
  tlist_rows = 1;
  for (let lc__state = { l: target.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const node: Node = lc.ptr_value;
    let itemrows: number = 0;
    itemrows = expression_returns_set_rows(root, node);
    if (tlist_rows < itemrows) {
      tlist_rows = itemrows;
    }
  }
  // In addition to the cost of evaluating the tlist, charge cpu_tuple_cost
  // per input row, and half of cpu_tuple_cost for each added output row.
  // This is slightly bizarre maybe, but it's what 9.6 did; we may revisit
  // this estimate later.
  pathnode.disabled_nodes = subpath.disabled_nodes;
  pathnode.rows = subpath.rows * tlist_rows;
  pathnode.startup_cost = subpath.startup_cost + target.cost.startup;
  pathnode.total_cost = subpath.total_cost + target.cost.startup + (cpu_tuple_cost + target.cost.per_tuple) * subpath.rows + (pathnode.rows - subpath.rows) * cpu_tuple_cost / 2;
  return pathnode;
}

/**
 * create_incremental_sort_path
 *   Creates a pathnode that represents performing an incremental sort.
 *
 * 'rel' is the parent relation associated with the result
 * 'subpath' is the path representing the source of data
 * 'pathkeys' represents the desired sort order
 * 'presorted_keys' is the number of keys by which the input path is
 *   already sorted
 * 'limit_tuples' is the estimated bound on the number of output tuples,
 *   or -1 if no LIMIT or couldn't estimate
 */
export function create_incremental_sort_path(root: PlannerInfo, rel: RelOptInfo, subpath: Path, pathkeys: List, presorted_keys: number, limit_tuples: number): IncrementalSortPath {
  const sort: IncrementalSortPath = makeNode(IncrementalSortPath, T_IncrementalSortPath);
  const pathnode: SortPath = sort;
  pathnode.pathtype = T_IncrementalSort;
  pathnode.parent = rel;
  // Sort doesn't project, so use source path's pathtarget
  pathnode.pathtarget = subpath.pathtarget;
  pathnode.param_info = get_wrapper_parampathinfo(subpath);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel && subpath.parallel_safe;
  pathnode.parallel_workers = subpath.parallel_workers;
  pathnode.pathkeys = pathkeys;
  pathnode.subpath = subpath;
  cost_incremental_sort(pathnode, root, pathkeys, presorted_keys, subpath.disabled_nodes, subpath.startup_cost, subpath.total_cost, subpath.rows, subpath.pathtarget.width, 0, work_mem, limit_tuples);
  // XXX comparison_cost shouldn't be 0?
  sort.nPresortedCols = presorted_keys;
  return sort;
}

/**
 * create_sort_path
 *   Creates a pathnode that represents performing an explicit sort.
 *
 * 'rel' is the parent relation associated with the result
 * 'subpath' is the path representing the source of data
 * 'pathkeys' represents the desired sort order
 * 'limit_tuples' is the estimated bound on the number of output tuples,
 *   or -1 if no LIMIT or couldn't estimate
 */
export function create_sort_path(root: PlannerInfo, rel: RelOptInfo, subpath: Path, pathkeys: List, limit_tuples: number): SortPath {
  const pathnode: SortPath = makeNode(SortPath, T_SortPath);
  pathnode.pathtype = T_Sort;
  pathnode.parent = rel;
  // Sort doesn't project, so use source path's pathtarget
  pathnode.pathtarget = subpath.pathtarget;
  pathnode.param_info = get_wrapper_parampathinfo(subpath);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel && subpath.parallel_safe;
  pathnode.parallel_workers = subpath.parallel_workers;
  pathnode.pathkeys = pathkeys;
  pathnode.subpath = subpath;
  cost_sort(pathnode, root, pathkeys, subpath.disabled_nodes, subpath.total_cost, subpath.rows, subpath.pathtarget.width, 0, work_mem, limit_tuples);
  // XXX comparison_cost shouldn't be 0?
  return pathnode;
}

/**
 * create_group_path
 *   Creates a pathnode that represents performing grouping of presorted input
 *
 * 'rel' is the parent relation associated with the result
 * 'subpath' is the path representing the source of data
 * 'target' is the PathTarget to be computed
 * 'groupClause' is a list of SortGroupClause's representing the grouping
 * 'qual' is the HAVING quals if any
 * 'numGroups' is the estimated number of groups
 */
export function create_group_path(root: PlannerInfo, rel: RelOptInfo, subpath: Path, groupClause: List, qual: List, numGroups: number): GroupPath {
  const pathnode: GroupPath = makeNode(GroupPath, T_GroupPath);
  const target: PathTarget = rel.reltarget;
  pathnode.pathtype = T_Group;
  pathnode.parent = rel;
  pathnode.pathtarget = target;
  // For now, assume we are above any joins, so no parameterization
  pathnode.param_info = null;
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel && subpath.parallel_safe;
  pathnode.parallel_workers = subpath.parallel_workers;
  // Group doesn't change sort ordering
  pathnode.pathkeys = subpath.pathkeys;
  pathnode.subpath = subpath;
  pathnode.groupClause = groupClause;
  pathnode.qual = qual;
  cost_group(pathnode, root, list_length(groupClause), numGroups, qual, subpath.disabled_nodes, subpath.startup_cost, subpath.total_cost, subpath.rows);
  // add tlist eval cost for each output row
  pathnode.startup_cost += target.cost.startup;
  pathnode.total_cost += target.cost.startup + target.cost.per_tuple * pathnode.rows;
  return pathnode;
}

/**
 * create_unique_path
 *   Creates a pathnode that represents performing an explicit Unique step
 *   on presorted input.
 *
 * 'rel' is the parent relation associated with the result
 * 'subpath' is the path representing the source of data
 * 'numCols' is the number of grouping columns
 * 'numGroups' is the estimated number of groups
 *
 * The input path must be sorted on the grouping columns, plus possibly
 * additional columns; so the first numCols pathkeys are the grouping columns
 */
export function create_unique_path(root: PlannerInfo, rel: RelOptInfo, subpath: Path, numCols: number, numGroups: number): UniquePath {
  const pathnode: UniquePath = makeNode(UniquePath, T_UniquePath);
  pathnode.pathtype = T_Unique;
  pathnode.parent = rel;
  // Unique doesn't project, so use source path's pathtarget
  pathnode.pathtarget = subpath.pathtarget;
  pathnode.param_info = get_wrapper_parampathinfo(subpath);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel && subpath.parallel_safe;
  pathnode.parallel_workers = subpath.parallel_workers;
  // Unique doesn't change the input ordering
  pathnode.pathkeys = subpath.pathkeys;
  pathnode.subpath = subpath;
  pathnode.numkeys = numCols;
  // Charge one cpu_operator_cost per comparison per input tuple. We assume
  // all columns get compared at most of the tuples.  (XXX probably this is
  // an overestimate.)
  pathnode.disabled_nodes = subpath.disabled_nodes;
  pathnode.startup_cost = subpath.startup_cost;
  pathnode.total_cost = subpath.total_cost + cpu_operator_cost * subpath.rows * numCols;
  pathnode.rows = numGroups;
  return pathnode;
}

/**
 * create_agg_path
 *   Creates a pathnode that represents performing aggregation/grouping
 *
 * 'rel' is the parent relation associated with the result
 * 'subpath' is the path representing the source of data
 * 'target' is the PathTarget to be computed
 * 'aggstrategy' is the Agg node's basic implementation strategy
 * 'aggsplit' is the Agg node's aggregate-splitting mode
 * 'groupClause' is a list of SortGroupClause's representing the grouping
 * 'qual' is the HAVING quals if any
 * 'aggcosts' contains cost info about the aggregate functions to be computed
 * 'numGroups' is the estimated number of groups (1 if not grouping)
 */
export function create_agg_path(root: PlannerInfo, rel: RelOptInfo, subpath: Path, target: PathTarget, aggstrategy: AggStrategy, aggsplit: AggSplit, groupClause: List, qual: List, aggcosts: AggClauseCosts, numGroups: number): AggPath {
  const pathnode: AggPath = makeNode(AggPath, T_AggPath);
  pathnode.pathtype = T_Agg;
  pathnode.parent = rel;
  pathnode.pathtarget = target;
  pathnode.param_info = get_wrapper_parampathinfo(subpath);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel && subpath.parallel_safe;
  pathnode.parallel_workers = subpath.parallel_workers;
  if (aggstrategy === AGG_SORTED) {
    // Attempt to preserve the order of the subpath.  Additional pathkeys
    // may have been added in adjust_group_pathkeys_for_groupagg() to
    // support ORDER BY / DISTINCT aggregates.  Pathkeys added there
    // belong to columns within the aggregate function, so we must strip
    // these additional pathkeys off as those columns are unavailable
    // above the aggregate node.
    if (list_length(subpath.pathkeys) > root.num_groupby_pathkeys) {
      pathnode.pathkeys = list_copy_head(subpath.pathkeys, root.num_groupby_pathkeys);
    } else {
      pathnode.pathkeys = subpath.pathkeys; // preserves order
    }
  } else {
    pathnode.pathkeys = null; // output is unordered
  }
  pathnode.subpath = subpath;
  pathnode.aggstrategy = aggstrategy;
  pathnode.aggsplit = aggsplit;
  pathnode.numGroups = numGroups;
  pathnode.transitionSpace = BigInt(aggcosts ? aggcosts.transitionSpace : 0);
  pathnode.groupClause = groupClause;
  pathnode.qual = qual;
  cost_agg(pathnode, root, aggstrategy, aggcosts, list_length(groupClause), numGroups, qual, subpath.disabled_nodes, subpath.startup_cost, subpath.total_cost, subpath.rows, subpath.pathtarget.width);
  // add tlist eval cost for each output row
  pathnode.startup_cost += target.cost.startup;
  pathnode.total_cost += target.cost.startup + target.cost.per_tuple * pathnode.rows;
  return pathnode;
}

/**
 * create_groupingsets_path
 *   Creates a pathnode that represents performing GROUPING SETS aggregation
 *
 * GroupingSetsPath represents sorted grouping with one or more grouping sets.
 * The input path's result must be sorted to match the last entry in
 * rollup_groupclauses.
 *
 * 'rel' is the parent relation associated with the result
 * 'subpath' is the path representing the source of data
 * 'target' is the PathTarget to be computed
 * 'having_qual' is the HAVING quals if any
 * 'rollups' is a list of RollupData nodes
 * 'agg_costs' contains cost info about the aggregate functions to be computed
 */
export function create_groupingsets_path(root: PlannerInfo, rel: RelOptInfo, subpath: Path, having_qual: List, aggstrategy: AggStrategy, rollups: List, agg_costs: AggClauseCosts): GroupingSetsPath {
  const pathnode: GroupingSetsPath = makeNode(GroupingSetsPath, T_GroupingSetsPath);
  const target: PathTarget = rel.reltarget;
  let lc: ListCell = null;
  let is_first: boolean = true;
  let is_first_sort: boolean = true;
  // The topmost generated Plan node will be an Agg
  pathnode.pathtype = T_Agg;
  pathnode.parent = rel;
  pathnode.pathtarget = target;
  pathnode.param_info = get_wrapper_parampathinfo(subpath);
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel && subpath.parallel_safe;
  pathnode.parallel_workers = subpath.parallel_workers;
  pathnode.subpath = subpath;
  // Simplify callers by downgrading AGG_SORTED to AGG_PLAIN, and AGG_MIXED
  // to AGG_HASHED, here if possible.
  if (aggstrategy === AGG_SORTED && list_length(rollups) === 1 && list_nth_cell(rollups, 0).ptr_value.groupClause === null) {
    aggstrategy = AGG_PLAIN;
  }
  if (aggstrategy === AGG_MIXED && list_length(rollups) === 1) {
    aggstrategy = AGG_HASHED;
  }
  // Output will be in sorted order by group_pathkeys if, and only if, there
  // is a single rollup operation on a non-empty list of grouping
  // expressions.
  if (aggstrategy === AGG_SORTED && list_length(rollups) === 1) {
    pathnode.pathkeys = root.group_pathkeys;
  } else {
    pathnode.pathkeys = null;
  }
  pathnode.aggstrategy = aggstrategy;
  pathnode.rollups = rollups;
  pathnode.qual = having_qual;
  pathnode.transitionSpace = BigInt(agg_costs ? agg_costs.transitionSpace : 0);
  for (let lc__state = { l: rollups, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rollup: RollupData = lc.ptr_value;
    const gsets: List = rollup.gsets;
    const numGroupCols: number = list_length(list_nth_cell(gsets, 0).ptr_value);
    // In AGG_SORTED or AGG_PLAIN mode, the first rollup takes the
    // (already-sorted) input, and following ones do their own sort.
    //
    // In AGG_HASHED mode, there is one rollup for each grouping set.
    //
    // In AGG_MIXED mode, the first rollups are hashed, the first
    // non-hashed one takes the (already-sorted) input, and following ones
    // do their own sort.
    if (is_first) {
      cost_agg(pathnode, root, aggstrategy, agg_costs, numGroupCols, rollup.numGroups, having_qual, subpath.disabled_nodes, subpath.startup_cost, subpath.total_cost, subpath.rows, subpath.pathtarget.width);
      is_first = false;
      if (!rollup.is_hashed) {
        is_first_sort = false;
      }
    } else {
      // dummy for result of cost_sort
      const agg_path = new Path(); // dummy for result of cost_agg
      if (rollup.is_hashed || is_first_sort) {
        // Account for cost of aggregation, but don't charge input
        // cost again
        cost_agg(agg_path, root, (rollup.is_hashed ? AGG_HASHED : AGG_SORTED) >>> 0, agg_costs, numGroupCols, rollup.numGroups, having_qual, 0, 0, 0, subpath.rows, subpath.pathtarget.width);
        if (!rollup.is_hashed) {
          is_first_sort = false;
        }
      } else {
        const sort_path = new Path();
        // Account for cost of sort, but don't charge input cost again
        cost_sort(sort_path, root, null, 0, 0, subpath.rows, subpath.pathtarget.width, 0, work_mem, -1);
        // Account for cost of aggregation
        cost_agg(agg_path, root, AGG_SORTED, agg_costs, numGroupCols, rollup.numGroups, having_qual, sort_path.disabled_nodes, sort_path.startup_cost, sort_path.total_cost, sort_path.rows, subpath.pathtarget.width);
      }
      pathnode.disabled_nodes += agg_path.disabled_nodes;
      pathnode.total_cost += agg_path.total_cost;
      pathnode.rows += agg_path.rows;
    }
  }
  // add tlist eval cost for each output row
  pathnode.startup_cost += target.cost.startup;
  pathnode.total_cost += target.cost.startup + target.cost.per_tuple * pathnode.rows;
  return pathnode;
}

/**
 * create_minmaxagg_path
 *   Creates a pathnode that represents computation of MIN/MAX aggregates
 *
 * 'rel' is the parent relation associated with the result
 * 'target' is the PathTarget to be computed
 * 'mmaggregates' is a list of MinMaxAggInfo structs
 * 'quals' is the HAVING quals if any
 */
export function create_minmaxagg_path(root: PlannerInfo, rel: RelOptInfo, target: PathTarget, mmaggregates: List, quals: List): MinMaxAggPath {
  const pathnode: MinMaxAggPath = makeNode(MinMaxAggPath, T_MinMaxAggPath);
  let initplan_cost: Cost = 0;
  let initplan_disabled_nodes: number = 0;
  let lc: ListCell = null;
  // The topmost generated Plan node will be a Result
  pathnode.pathtype = T_Result;
  pathnode.parent = rel;
  pathnode.pathtarget = target;
  // For now, assume we are above any joins, so no parameterization
  pathnode.param_info = null;
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = true; // might change below
  pathnode.parallel_workers = 0;
  // Result is one unordered row
  pathnode.rows = 1;
  pathnode.pathkeys = null;
  pathnode.mmaggregates = mmaggregates;
  pathnode.quals = quals;
  // Calculate cost of all the initplans, and check parallel safety
  initplan_cost = 0;
  for (let lc__state = { l: mmaggregates, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const mminfo: MinMaxAggInfo = lc.ptr_value;
    initplan_disabled_nodes += mminfo.path.disabled_nodes;
    initplan_cost += mminfo.pathcost;
    if (!mminfo.path.parallel_safe) {
      pathnode.parallel_safe = false;
    }
  }
  // add tlist eval cost for each output row, plus cpu_tuple_cost
  pathnode.disabled_nodes = initplan_disabled_nodes;
  pathnode.startup_cost = initplan_cost + target.cost.startup;
  pathnode.total_cost = initplan_cost + target.cost.startup + target.cost.per_tuple + cpu_tuple_cost;
  // Add cost of qual, if any --- but we ignore its selectivity, since our
  // rowcount estimate should be 1 no matter what the qual is.
  if (quals) {
    const qual_cost = new QualCost();
    cost_qual_eval(qual_cost, quals, root);
    pathnode.startup_cost += qual_cost.startup;
    pathnode.total_cost += qual_cost.startup + qual_cost.per_tuple;
  }
  // If the initplans were all parallel-safe, also check safety of the
  // target and quals.  (The Result node itself isn't parallelizable, but if
  // we are in a subquery then it can be useful for the outer query to know
  // that this one is parallel-safe.)
  if (pathnode.parallel_safe) {
    pathnode.parallel_safe = is_parallel_safe(root, target.exprs as any as Node) && is_parallel_safe(root, quals as any as Node);
  }
  return pathnode;
}

/**
 * create_windowagg_path
 *   Creates a pathnode that represents computation of window functions
 *
 * 'rel' is the parent relation associated with the result
 * 'subpath' is the path representing the source of data
 * 'target' is the PathTarget to be computed
 * 'windowFuncs' is a list of WindowFunc structs
 * 'runCondition' is a list of OpExprs to short-circuit WindowAgg execution
 * 'winclause' is a WindowClause that is common to all the WindowFuncs
 * 'qual' WindowClause.runconditions from lower-level WindowAggPaths.
 *   Must always be NIL when topwindow == false
 * 'topwindow' pass as true only for the top-level WindowAgg. False for all
 *   intermediate WindowAggs.
 *
 * The input must be sorted according to the WindowClause's PARTITION keys
 * plus ORDER BY keys.
 */
export function create_windowagg_path(root: PlannerInfo, rel: RelOptInfo, subpath: Path, target: PathTarget, windowFuncs: List, runCondition: List, winclause: WindowClause, qual: List, topwindow: boolean): WindowAggPath {
  const pathnode: WindowAggPath = makeNode(WindowAggPath, T_WindowAggPath);
  // qual can only be set for the topwindow
  pathnode.pathtype = T_WindowAgg;
  pathnode.parent = rel;
  pathnode.pathtarget = target;
  // For now, assume we are above any joins, so no parameterization
  pathnode.param_info = null;
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel && subpath.parallel_safe;
  pathnode.parallel_workers = subpath.parallel_workers;
  // WindowAgg preserves the input sort order
  pathnode.pathkeys = subpath.pathkeys;
  pathnode.subpath = subpath;
  pathnode.winclause = winclause;
  pathnode.qual = qual;
  pathnode.runCondition = runCondition;
  pathnode.topwindow = topwindow;
  // For costing purposes, assume that there are no redundant partitioning
  // or ordering columns; it's not worth the trouble to deal with that
  // corner case here.  So we just pass the unmodified list lengths to
  // cost_windowagg.
  cost_windowagg(pathnode, root, windowFuncs, winclause, subpath.disabled_nodes, subpath.startup_cost, subpath.total_cost, subpath.rows);
  // add tlist eval cost for each output row
  pathnode.startup_cost += target.cost.startup;
  pathnode.total_cost += target.cost.startup + target.cost.per_tuple * pathnode.rows;
  return pathnode;
}

/**
 * create_setop_path
 *   Creates a pathnode that represents computation of INTERSECT or EXCEPT
 *
 * 'rel' is the parent relation associated with the result
 * 'leftpath' is the path representing the left-hand source of data
 * 'rightpath' is the path representing the right-hand source of data
 * 'cmd' is the specific semantics (INTERSECT or EXCEPT, with/without ALL)
 * 'strategy' is the implementation strategy (sorted or hashed)
 * 'groupList' is a list of SortGroupClause's representing the grouping
 * 'numGroups' is the estimated number of distinct groups in left-hand input
 * 'outputRows' is the estimated number of output rows
 *
 * leftpath and rightpath must produce the same columns.  Moreover, if
 * strategy is SETOP_SORTED, leftpath and rightpath must both be sorted
 * by all the grouping columns.
 */
export function create_setop_path(root: PlannerInfo, rel: RelOptInfo, leftpath: Path, rightpath: Path, cmd: SetOpCmd, strategy: SetOpStrategy, groupList: List, numGroups: number, outputRows: number): SetOpPath {
  const pathnode: SetOpPath = makeNode(SetOpPath, T_SetOpPath);
  pathnode.pathtype = T_SetOp;
  pathnode.parent = rel;
  pathnode.pathtarget = rel.reltarget;
  // For now, assume we are above any joins, so no parameterization
  pathnode.param_info = null;
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel && leftpath.parallel_safe && rightpath.parallel_safe;
  pathnode.parallel_workers = leftpath.parallel_workers + rightpath.parallel_workers;
  // SetOp preserves the input sort order if in sort mode
  pathnode.pathkeys = strategy === SETOP_SORTED ? leftpath.pathkeys : null;
  pathnode.leftpath = leftpath;
  pathnode.rightpath = rightpath;
  pathnode.cmd = cmd;
  pathnode.strategy = strategy;
  pathnode.groupList = groupList;
  pathnode.numGroups = numGroups;
  // Compute cost estimates.  As things stand, we end up with the same total
  // cost in this node for sort and hash methods, but different startup
  // costs.  This could be refined perhaps, but it'll do for now.
  pathnode.disabled_nodes = leftpath.disabled_nodes + rightpath.disabled_nodes;
  if (strategy === SETOP_SORTED) {
    // In sorted mode, we can emit output incrementally.  Charge one
    // cpu_operator_cost per comparison per input tuple.  Like cost_group,
    // we assume all columns get compared at most of the tuples.
    pathnode.startup_cost = leftpath.startup_cost + rightpath.startup_cost;
    pathnode.total_cost = leftpath.total_cost + rightpath.total_cost + cpu_operator_cost * (leftpath.rows + rightpath.rows) * list_length(groupList);
    // Also charge a small amount per extracted tuple.  Like cost_sort,
    // charge only operator cost not cpu_tuple_cost, since SetOp does no
    // qual-checking or projection.
    pathnode.total_cost += cpu_operator_cost * outputRows;
  } else {
    let hashtablesize: number = 0;
    // In hashed mode, we must read all the input before we can emit
    // anything.  Also charge comparison costs to represent the cost of
    // hash table lookups.
    pathnode.startup_cost = leftpath.total_cost + rightpath.total_cost + cpu_operator_cost * (leftpath.rows + rightpath.rows) * list_length(groupList);
    pathnode.total_cost = pathnode.startup_cost;
    // Also charge a small amount per extracted tuple.  Like cost_sort,
    // charge only operator cost not cpu_tuple_cost, since SetOp does no
    // qual-checking or projection.
    pathnode.total_cost += cpu_operator_cost * outputRows;
    // Mark the path as disabled if enable_hashagg is off.  While this
    // isn't exactly a HashAgg node, it seems close enough to justify
    // letting that switch control it.
    if (!enable_hashagg) {
      pathnode.disabled_nodes++;
    }
    // Also disable if it doesn't look like the hashtable will fit into
    // hash_mem.  (Note: reject on equality, to ensure that an estimate of
    // SIZE_MAX disables hashing regardless of the hash_mem limit.)
    hashtablesize = EstimateSetOpHashTableSpace(numGroups, leftpath.pathtarget.width);
    if (hashtablesize >= get_hash_memory_limit()) {
      pathnode.disabled_nodes++;
    }
  }
  pathnode.rows = outputRows;
  return pathnode;
}

/**
 * create_recursiveunion_path
 *   Creates a pathnode that represents a recursive UNION node
 *
 * 'rel' is the parent relation associated with the result
 * 'leftpath' is the source of data for the non-recursive term
 * 'rightpath' is the source of data for the recursive term
 * 'target' is the PathTarget to be computed
 * 'distinctList' is a list of SortGroupClause's representing the grouping
 * 'wtParam' is the ID of Param representing work table
 * 'numGroups' is the estimated number of groups
 *
 * For recursive UNION ALL, distinctList is empty and numGroups is zero
 */
export function create_recursiveunion_path(root: PlannerInfo, rel: RelOptInfo, leftpath: Path, rightpath: Path, target: PathTarget, distinctList: List, wtParam: number, numGroups: number): RecursiveUnionPath {
  const pathnode: RecursiveUnionPath = makeNode(RecursiveUnionPath, T_RecursiveUnionPath);
  pathnode.pathtype = T_RecursiveUnion;
  pathnode.parent = rel;
  pathnode.pathtarget = target;
  // For now, assume we are above any joins, so no parameterization
  pathnode.param_info = null;
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel && leftpath.parallel_safe && rightpath.parallel_safe;
  // Foolish, but we'll do it like joins for now:
  pathnode.parallel_workers = leftpath.parallel_workers;
  // RecursiveUnion result is always unsorted
  pathnode.pathkeys = null;
  pathnode.leftpath = leftpath;
  pathnode.rightpath = rightpath;
  pathnode.distinctList = distinctList;
  pathnode.wtParam = wtParam;
  pathnode.numGroups = numGroups;
  cost_recursive_union(pathnode, leftpath, rightpath);
  return pathnode;
}

/**
 * create_lockrows_path
 *   Creates a pathnode that represents acquiring row locks
 *
 * 'rel' is the parent relation associated with the result
 * 'subpath' is the path representing the source of data
 * 'rowMarks' is a list of PlanRowMark's
 * 'epqParam' is the ID of Param for EvalPlanQual re-eval
 */
export function create_lockrows_path(root: PlannerInfo, rel: RelOptInfo, subpath: Path, rowMarks: List, epqParam: number): LockRowsPath {
  const pathnode: LockRowsPath = makeNode(LockRowsPath, T_LockRowsPath);
  pathnode.pathtype = T_LockRows;
  pathnode.parent = rel;
  // LockRows doesn't project, so use source path's pathtarget
  pathnode.pathtarget = subpath.pathtarget;
  // For now, assume we are above any joins, so no parameterization
  pathnode.param_info = null;
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = false;
  pathnode.parallel_workers = 0;
  pathnode.rows = subpath.rows;
  // The result cannot be assumed sorted, since locking might cause the sort
  // key columns to be replaced with new values.
  pathnode.pathkeys = null;
  pathnode.subpath = subpath;
  pathnode.rowMarks = rowMarks;
  pathnode.epqParam = epqParam;
  // We should charge something extra for the costs of row locking and
  // possible refetches, but it's hard to say how much.  For now, use
  // cpu_tuple_cost per row.
  pathnode.disabled_nodes = subpath.disabled_nodes;
  pathnode.startup_cost = subpath.startup_cost;
  pathnode.total_cost = subpath.total_cost + cpu_tuple_cost * subpath.rows;
  return pathnode;
}

/**
 * create_modifytable_path
 *   Creates a pathnode that represents performing INSERT/UPDATE/DELETE/MERGE
 *   mods
 *
 * 'rel' is the parent relation associated with the result
 * 'subpath' is a Path producing source data
 * 'operation' is the operation type
 * 'canSetTag' is true if we set the command tag/es_processed
 * 'nominalRelation' is the parent RT index for use of EXPLAIN
 * 'rootRelation' is the partitioned/inherited table root RTI, or 0 if none
 * 'resultRelations' is an integer list of actual RT indexes of target rel(s)
 * 'updateColnosLists' is a list of UPDATE target column number lists
 *   (one sublist per rel); or NIL if not an UPDATE
 * 'withCheckOptionLists' is a list of WCO lists (one per rel)
 * 'returningLists' is a list of RETURNING tlists (one per rel)
 * 'rowMarks' is a list of PlanRowMarks (non-locking only)
 * 'onconflict' is the ON CONFLICT clause, or NULL
 * 'epqParam' is the ID of Param for EvalPlanQual re-eval
 * 'mergeActionLists' is a list of lists of MERGE actions (one per rel)
 * 'mergeJoinConditions' is a list of join conditions for MERGE (one per rel)
 */
export function create_modifytable_path(root: PlannerInfo, rel: RelOptInfo, subpath: Path, operation: CmdType, canSetTag: boolean, nominalRelation: Index, rootRelation: Index, resultRelations: List, updateColnosLists: List, withCheckOptionLists: List, returningLists: List, rowMarks: List, onconflict: OnConflictExpr, mergeActionLists: List, mergeJoinConditions: List, epqParam: number): ModifyTablePath {
  const pathnode: ModifyTablePath = makeNode(ModifyTablePath, T_ModifyTablePath);
  pathnode.pathtype = T_ModifyTable;
  pathnode.parent = rel;
  // pathtarget is not interesting, just make it minimally valid
  pathnode.pathtarget = rel.reltarget;
  // For now, assume we are above any joins, so no parameterization
  pathnode.param_info = null;
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = false;
  pathnode.parallel_workers = 0;
  pathnode.pathkeys = null;
  // Compute cost & rowcount as subpath cost & rowcount (if RETURNING)
  //
  // Currently, we don't charge anything extra for the actual table
  // modification work, nor for the WITH CHECK OPTIONS or RETURNING
  // expressions if any.  It would only be window dressing, since
  // ModifyTable is always a top-level node and there is no way for the
  // costs to change any higher-level planning choices.  But we might want
  // to make it look better sometime.
  pathnode.disabled_nodes = subpath.disabled_nodes;
  pathnode.startup_cost = subpath.startup_cost;
  pathnode.total_cost = subpath.total_cost;
  if (returningLists !== null) {
    pathnode.rows = subpath.rows;
    // Set width to match the subpath output.  XXX this is totally wrong:
    // we should return an average of the RETURNING tlist widths.  But
    // it's what happened historically, and improving it is a task for
    // another day.  (Again, it's mostly window dressing.)
    pathnode.pathtarget.width = subpath.pathtarget.width;
  } else {
    pathnode.rows = 0;
    pathnode.pathtarget.width = 0;
  }
  pathnode.subpath = subpath;
  pathnode.operation = operation;
  pathnode.canSetTag = canSetTag;
  pathnode.nominalRelation = nominalRelation;
  pathnode.rootRelation = rootRelation;
  pathnode.resultRelations = resultRelations;
  pathnode.updateColnosLists = updateColnosLists;
  pathnode.withCheckOptionLists = withCheckOptionLists;
  pathnode.returningLists = returningLists;
  pathnode.rowMarks = rowMarks;
  pathnode.onconflict = onconflict;
  pathnode.epqParam = epqParam;
  pathnode.mergeActionLists = mergeActionLists;
  pathnode.mergeJoinConditions = mergeJoinConditions;
  return pathnode;
}

/**
 * create_limit_path
 *   Creates a pathnode that represents performing LIMIT/OFFSET
 *
 * In addition to providing the actual OFFSET and LIMIT expressions,
 * the caller must provide estimates of their values for costing purposes.
 * The estimates are as computed by preprocess_limit(), ie, 0 represents
 * the clause not being present, and -1 means it's present but we could
 * not estimate its value.
 *
 * 'rel' is the parent relation associated with the result
 * 'subpath' is the path representing the source of data
 * 'limitOffset' is the actual OFFSET expression, or NULL
 * 'limitCount' is the actual LIMIT expression, or NULL
 * 'offset_est' is the estimated value of the OFFSET expression
 * 'count_est' is the estimated value of the LIMIT expression
 */
export function create_limit_path(root: PlannerInfo, rel: RelOptInfo, subpath: Path, limitOffset: Node, limitCount: Node, limitOption: LimitOption, offset_est: bigint, count_est: bigint): LimitPath {
  const pathnode: LimitPath = makeNode(LimitPath, T_LimitPath);
  pathnode.pathtype = T_Limit;
  pathnode.parent = rel;
  // Limit doesn't project, so use source path's pathtarget
  pathnode.pathtarget = subpath.pathtarget;
  // For now, assume we are above any joins, so no parameterization
  pathnode.param_info = null;
  pathnode.parallel_aware = false;
  pathnode.parallel_safe = rel.consider_parallel && subpath.parallel_safe;
  pathnode.parallel_workers = subpath.parallel_workers;
  pathnode.rows = subpath.rows;
  pathnode.disabled_nodes = subpath.disabled_nodes;
  pathnode.startup_cost = subpath.startup_cost;
  pathnode.total_cost = subpath.total_cost;
  pathnode.pathkeys = subpath.pathkeys;
  pathnode.subpath = subpath;
  pathnode.limitOffset = limitOffset;
  pathnode.limitCount = limitCount;
  pathnode.limitOption = limitOption;
  // Adjust the output rows count and costs according to the offset/limit.
  adjust_limit_rows_costs(pathnode.rows$, pathnode.startup_cost$, pathnode.total_cost$, offset_est, count_est);
  return pathnode;
}

/**
 * adjust_limit_rows_costs
 *   Adjust the size and cost estimates for a LimitPath node according to the
 *   offset/limit.
 *
 * This is only a cosmetic issue if we are at top level, but if we are
 * building a subquery then it's important to report correct info to the outer
 * planner.
 *
 * When the offset or count couldn't be estimated, use 10% of the estimated
 * number of rows emitted from the subpath.
 *
 * XXX we don't bother to add eval costs of the offset/limit expressions
 * themselves to the path costs.  In theory we should, but in most cases those
 * expressions are trivial and it's just not worth the trouble.
 */
export function adjust_limit_rows_costs(rows: Arr<number>, startup_cost: Arr<Cost>, total_cost: Arr<Cost>, offset_est: bigint, count_est: bigint): void {
  const input_rows: number = rows[0];
  const input_startup_cost: Cost = startup_cost[0];
  const input_total_cost: Cost = total_cost[0];
  if (offset_est !== 0n) {
    let offset_rows: number = 0;
    if (offset_est > 0n) {
      offset_rows = Number(offset_est);
    } else {
      offset_rows = clamp_row_est(input_rows * 0.1);
    }
    if (offset_rows > rows[0]) {
      offset_rows = rows[0];
    }
    if (input_rows > 0) {
      startup_cost[0] += (input_total_cost - input_startup_cost) * offset_rows / input_rows;
    }
    rows[0] -= offset_rows;
    if (rows[0] < 1) {
      rows[0] = 1;
    }
  }
  if (count_est !== 0n) {
    let count_rows: number = 0;
    if (count_est > 0n) {
      count_rows = Number(count_est);
    } else {
      count_rows = clamp_row_est(input_rows * 0.1);
    }
    if (count_rows > rows[0]) {
      count_rows = rows[0];
    }
    if (input_rows > 0) {
      total_cost[0] = startup_cost[0] + (input_total_cost - input_startup_cost) * count_rows / input_rows;
    }
    rows[0] = count_rows;
    if (rows[0] < 1) {
      rows[0] = 1;
    }
  }
}

/**
 * reparameterize_path
 *   Attempt to modify a Path to have greater parameterization
 *
 * We use this to attempt to bring all child paths of an appendrel to the
 * same parameterization level, ensuring that they all enforce the same set
 * of join quals (and thus that that parameterization can be attributed to
 * an append path built from such paths).  Currently, only a few path types
 * are supported here, though more could be added at need.  We return NULL
 * if we can't reparameterize the given path.
 *
 * Note: we intentionally do not pass created paths to add_path(); it would
 * possibly try to delete them on the grounds of being cost-inferior to the
 * paths they were made from, and we don't want that.  Paths made here are
 * not necessarily of general-purpose usefulness, but they can be useful
 * as members of an append path.
 */
export function reparameterize_path(root: PlannerInfo, path: Path, required_outer: Bitmapset, loop_count: number): Path {
  const rel: RelOptInfo = path.parent;
  // Can only increase, not decrease, path's parameterization
  if (!bms_is_subset(path.param_info ? path.param_info.ppi_req_outer : null, required_outer)) {
    return null;
  }
  switch (path.pathtype) {
    case T_SeqScan:
      return create_seqscan_path(root, rel, required_outer, 0);
    case T_SampleScan:
      return create_samplescan_path(root, rel, required_outer);
    case T_IndexScan:
    case T_IndexOnlyScan:
      {
        const ipath: IndexPath = path as any as IndexPath;
        const newpath: IndexPath = makeNode(IndexPath, T_IndexPath);
        // We can't use create_index_path directly, and would not want
        // to because it would re-compute the indexqual conditions
        // which is wasted effort.  Instead we hack things a bit:
        // flat-copy the path node, revise its param_info, and redo
        // the cost estimate.
        newpath.$set(ipath);
        newpath.param_info = get_baserel_parampathinfo(root, rel, required_outer);
        cost_index(newpath, root, loop_count, false);
        return newpath;
      }
    case T_BitmapHeapScan:
      {
        const bpath: BitmapHeapPath = path as any as BitmapHeapPath;
        return create_bitmap_heap_path(root, rel, bpath.bitmapqual, required_outer, loop_count, 0);
      }
    case T_SubqueryScan:
      {
        const spath: SubqueryScanPath = path as any as SubqueryScanPath;
        const subpath: Path = spath.subpath;
        let trivial_pathtarget: boolean = false;
        // If existing node has zero extra cost, we must have decided
        // its target is trivial.  (The converse is not true, because
        // it might have a trivial target but quals to enforce; but in
        // that case the new node will too, so it doesn't matter
        // whether we get the right answer here.)
        trivial_pathtarget = subpath.total_cost === spath.total_cost;
        return create_subqueryscan_path(root, rel, subpath, trivial_pathtarget, spath.pathkeys, required_outer);
      }
    case T_Result:
      // Supported only for RTE_RESULT scan paths
      if ((path as any as Node).type === T_Path) {
        return create_resultscan_path(root, rel, required_outer);
      }
      break;
    case T_Append:
      {
        const apath: AppendPath = path as any as AppendPath;
        let i: number = 0;
        let lc: ListCell = null;
        const new_append = new AppendPathInput();
        new_append.child_append_relid_sets = apath.child_append_relid_sets;
        // Reparameterize the children
        i = 0;
        for (let lc__state = { l: apath.subpaths, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          let spath: Path = lc.ptr_value;
          spath = reparameterize_path(root, spath, required_outer, loop_count);
          if (spath === null) {
            return null;
          }
          // We have to re-split the regular and partial paths
          if (i < apath.first_partial_path) {
            new_append.subpaths = lappend(new_append.subpaths, spath);
          } else {
            new_append.partial_subpaths = lappend(new_append.partial_subpaths, spath);
          }
          i++;
        }
        return create_append_path(root, rel, new_append.$clone(), apath.pathkeys, required_outer, apath.parallel_workers, apath.parallel_aware, -1);
      }
    case T_Material:
      {
        const mpath: MaterialPath = path as any as MaterialPath;
        let spath: Path = mpath.subpath;
        let enabled: boolean = false;
        spath = reparameterize_path(root, spath, required_outer, loop_count);
        if (spath === null) {
          return null;
        }
        enabled = mpath.disabled_nodes <= spath.disabled_nodes;
        return create_material_path(rel, spath, enabled);
      }
    case T_Memoize:
      {
        const mpath: MemoizePath = path as any as MemoizePath;
        let spath: Path = mpath.subpath;
        spath = reparameterize_path(root, spath, required_outer, loop_count);
        if (spath === null) {
          return null;
        }
        return create_memoize_path(root, rel, spath, mpath.param_exprs, mpath.hash_operators, mpath.singlerow, mpath.binary_mode, mpath.est_calls);
      }
    default:
      break;
  }
  return null;
}

/**
 * reparameterize_path_by_child
 *     Given a path parameterized by the parent of the given child relation,
 *     translate the path to be parameterized by the given child relation.
 *
 * Most fields in the path are not changed, but any expressions must be
 * adjusted to refer to the correct varnos, and any subpaths must be
 * recursively reparameterized.  Other fields that refer to specific relids
 * also need adjustment.
 *
 * The cost, number of rows, width and parallel path properties depend upon
 * path->parent, which does not change during the translation.  So we need
 * not change those.
 *
 * Currently, only a few path types are supported here, though more could be
 * added at need.  We return NULL if we can't reparameterize the given path.
 *
 * Note that this function can change referenced RangeTblEntries, RelOptInfos
 * and IndexOptInfos as well as the Path structures.  Therefore, it's only safe
 * to call during create_plan(), when we have made a final choice of which Path
 * to use for each RangeTblEntry/RelOptInfo/IndexOptInfo.
 *
 * Keep this code in sync with path_is_reparameterizable_by_child()!
 */
export function reparameterize_path_by_child(root: PlannerInfo, path: Path, child_rel: RelOptInfo): Path {
  let new_path: Path = null;
  let new_ppi: ParamPathInfo = null;
  let old_ppi: ParamPathInfo = null;
  let required_outer: Bitmapset = null;
  // If the path is not parameterized by the parent of the given relation,
  // it doesn't need reparameterization.
  if (path.param_info === null || !bms_overlap(path.param_info ? path.param_info.ppi_req_outer : null, child_rel.top_parent_relids)) {
    return path;
  }
  // If possible, reparameterize the given path.
  //
  // This function is currently only applied to the inner side of a nestloop
  // join that is being partitioned by the partitionwise-join code.  Hence,
  // we need only support path types that plausibly arise in that context.
  // (In particular, supporting sorted path types would be a waste of code
  // and cycles: even if we translated them here, they'd just lose in
  // subsequent cost comparisons.)  If we do see an unsupported path type,
  // that just means we won't be able to generate a partitionwise-join plan
  // using that path type.
  switch ((path as any as Node).type) {
    case T_Path:
      new_path = path;
      new_path.parent.baserestrictinfo = adjust_appendrel_attrs_multilevel(root, new_path.parent.baserestrictinfo as any as Node, child_rel, child_rel.top_parent) as any as List;
      if (path.pathtype === T_SampleScan) {
        const scan_relid: Index = path.parent.relid;
        let rte: RangeTblEntry = null;
        // it should be a base rel with a tablesample clause...
        rte = root.simple_rte_array ? root.simple_rte_array[scan_relid] : list_nth(root.parse.rtable, (scan_relid - 1) >>> 0 | 0);
        rte.tablesample = adjust_appendrel_attrs_multilevel(root, rte.tablesample as any as Node, child_rel, child_rel.top_parent) as any as TableSampleClause;
      }
      break;
    case T_IndexPath:
      {
        const ipath: IndexPath = path as any as IndexPath;
        ipath.indexinfo.indrestrictinfo = adjust_appendrel_attrs_multilevel(root, ipath.indexinfo.indrestrictinfo as any as Node, child_rel, child_rel.top_parent) as any as List;
        ipath.indexclauses = adjust_appendrel_attrs_multilevel(root, ipath.indexclauses as any as Node, child_rel, child_rel.top_parent) as any as List;
        new_path = ipath;
      }
      break;
    case T_BitmapHeapPath:
      {
        const bhpath: BitmapHeapPath = path as any as BitmapHeapPath;
        bhpath.parent.baserestrictinfo = adjust_appendrel_attrs_multilevel(root, bhpath.parent.baserestrictinfo as any as Node, child_rel, child_rel.top_parent) as any as List;
        bhpath.bitmapqual = reparameterize_path_by_child(root, bhpath.bitmapqual, child_rel);
        if (bhpath.bitmapqual === null) {
          return null;
        }
        new_path = bhpath;
      }
      break;
    case T_BitmapAndPath:
      {
        const bapath: BitmapAndPath = path as any as BitmapAndPath;
        if (bapath.bitmapquals !== null) {
          bapath.bitmapquals = reparameterize_pathlist_by_child(root, bapath.bitmapquals, child_rel);
          if (bapath.bitmapquals === null) {
            return null;
          }
        }
        new_path = bapath;
      }
      break;
    case T_BitmapOrPath:
      {
        const bopath: BitmapOrPath = path as any as BitmapOrPath;
        if (bopath.bitmapquals !== null) {
          bopath.bitmapquals = reparameterize_pathlist_by_child(root, bopath.bitmapquals, child_rel);
          if (bopath.bitmapquals === null) {
            return null;
          }
        }
        new_path = bopath;
      }
      break;
    case T_ForeignPath:
      {
        const fpath: ForeignPath = path as any as ForeignPath;
        let rfpc_func: ReparameterizeForeignPathByChild_function = null;
        fpath.parent.baserestrictinfo = adjust_appendrel_attrs_multilevel(root, fpath.parent.baserestrictinfo as any as Node, child_rel, child_rel.top_parent) as any as List;
        if (fpath.fdw_outerpath) {
          fpath.fdw_outerpath = reparameterize_path_by_child(root, fpath.fdw_outerpath, child_rel);
          if (fpath.fdw_outerpath === null) {
            return null;
          }
        }
        if (fpath.fdw_restrictinfo) {
          fpath.fdw_restrictinfo = adjust_appendrel_attrs_multilevel(root, fpath.fdw_restrictinfo as any as Node, child_rel, child_rel.top_parent) as any as List;
        }
        // Hand over to FDW if needed.
        rfpc_func = path.parent.fdwroutine.ReparameterizeForeignPathByChild;
        if (rfpc_func) {
          fpath.fdw_private = rfpc_func(root, fpath.fdw_private, child_rel);
        }
        new_path = fpath;
      }
      break;
    case T_CustomPath:
      {
        const cpath: CustomPath = path as any as CustomPath;
        cpath.parent.baserestrictinfo = adjust_appendrel_attrs_multilevel(root, cpath.parent.baserestrictinfo as any as Node, child_rel, child_rel.top_parent) as any as List;
        if (cpath.custom_paths !== null) {
          cpath.custom_paths = reparameterize_pathlist_by_child(root, cpath.custom_paths, child_rel);
          if (cpath.custom_paths === null) {
            return null;
          }
        }
        if (cpath.custom_restrictinfo) {
          cpath.custom_restrictinfo = adjust_appendrel_attrs_multilevel(root, cpath.custom_restrictinfo as any as Node, child_rel, child_rel.top_parent) as any as List;
        }
        if (cpath.methods !== null && cpath.methods.ReparameterizeCustomPathByChild !== null) {
          cpath.custom_private = cpath.methods.ReparameterizeCustomPathByChild(root, cpath.custom_private, child_rel);
        }
        new_path = cpath;
      }
      break;
    case T_NestPath:
      {
        const npath: NestPath = path as any as NestPath;
        const jpath: JoinPath = npath;
        jpath.outerjoinpath = reparameterize_path_by_child(root, jpath.outerjoinpath, child_rel);
        if (jpath.outerjoinpath === null) {
          return null;
        }
        jpath.innerjoinpath = reparameterize_path_by_child(root, jpath.innerjoinpath, child_rel);
        if (jpath.innerjoinpath === null) {
          return null;
        }
        jpath.joinrestrictinfo = adjust_appendrel_attrs_multilevel(root, jpath.joinrestrictinfo as any as Node, child_rel, child_rel.top_parent) as any as List;
        new_path = npath;
      }
      break;
    case T_MergePath:
      {
        const mpath: MergePath = path as any as MergePath;
        const jpath: JoinPath = mpath;
        jpath.outerjoinpath = reparameterize_path_by_child(root, jpath.outerjoinpath, child_rel);
        if (jpath.outerjoinpath === null) {
          return null;
        }
        jpath.innerjoinpath = reparameterize_path_by_child(root, jpath.innerjoinpath, child_rel);
        if (jpath.innerjoinpath === null) {
          return null;
        }
        jpath.joinrestrictinfo = adjust_appendrel_attrs_multilevel(root, jpath.joinrestrictinfo as any as Node, child_rel, child_rel.top_parent) as any as List;
        mpath.path_mergeclauses = adjust_appendrel_attrs_multilevel(root, mpath.path_mergeclauses as any as Node, child_rel, child_rel.top_parent) as any as List;
        new_path = mpath;
      }
      break;
    case T_HashPath:
      {
        const hpath: HashPath = path as any as HashPath;
        const jpath: JoinPath = hpath;
        jpath.outerjoinpath = reparameterize_path_by_child(root, jpath.outerjoinpath, child_rel);
        if (jpath.outerjoinpath === null) {
          return null;
        }
        jpath.innerjoinpath = reparameterize_path_by_child(root, jpath.innerjoinpath, child_rel);
        if (jpath.innerjoinpath === null) {
          return null;
        }
        jpath.joinrestrictinfo = adjust_appendrel_attrs_multilevel(root, jpath.joinrestrictinfo as any as Node, child_rel, child_rel.top_parent) as any as List;
        hpath.path_hashclauses = adjust_appendrel_attrs_multilevel(root, hpath.path_hashclauses as any as Node, child_rel, child_rel.top_parent) as any as List;
        new_path = hpath;
      }
      break;
    case T_AppendPath:
      {
        const apath: AppendPath = path as any as AppendPath;
        if (apath.subpaths !== null) {
          apath.subpaths = reparameterize_pathlist_by_child(root, apath.subpaths, child_rel);
          if (apath.subpaths === null) {
            return null;
          }
        }
        new_path = apath;
      }
      break;
    case T_MaterialPath:
      {
        const mpath: MaterialPath = path as any as MaterialPath;
        mpath.subpath = reparameterize_path_by_child(root, mpath.subpath, child_rel);
        if (mpath.subpath === null) {
          return null;
        }
        new_path = mpath;
      }
      break;
    case T_MemoizePath:
      {
        const mpath: MemoizePath = path as any as MemoizePath;
        mpath.subpath = reparameterize_path_by_child(root, mpath.subpath, child_rel);
        if (mpath.subpath === null) {
          return null;
        }
        mpath.param_exprs = adjust_appendrel_attrs_multilevel(root, mpath.param_exprs as any as Node, child_rel, child_rel.top_parent) as any as List;
        new_path = mpath;
      }
      break;
    case T_GatherPath:
      {
        const gpath: GatherPath = path as any as GatherPath;
        gpath.subpath = reparameterize_path_by_child(root, gpath.subpath, child_rel);
        if (gpath.subpath === null) {
          return null;
        }
        new_path = gpath;
      }
      break;
    default:
      // We don't know how to reparameterize this path.
      return null;
  }
  // Adjust the parameterization information, which refers to the topmost
  // parent. The topmost parent can be multiple levels away from the given
  // child, hence use multi-level expression adjustment routines.
  old_ppi = new_path.param_info;
  required_outer = adjust_child_relids_multilevel(root, old_ppi.ppi_req_outer, child_rel, child_rel.top_parent);
  // If we already have a PPI for this parameterization, just return it
  new_ppi = find_param_path_info(new_path.parent, required_outer);
  // If not, build a new one and link it to the list of PPIs. For the same
  // reason as explained in mark_dummy_rel(), allocate new PPI in the same
  // context the given RelOptInfo is in.
  if (new_ppi === null) {
    let oldcontext: MemoryContextData = null;
    const rel: RelOptInfo = path.parent;
    oldcontext = MemoryContextSwitchTo(GetMemoryChunkContext(rel));
    new_ppi = makeNode(ParamPathInfo, T_ParamPathInfo);
    new_ppi.ppi_req_outer = bms_copy(required_outer);
    new_ppi.ppi_rows = old_ppi.ppi_rows;
    new_ppi.ppi_clauses = old_ppi.ppi_clauses;
    new_ppi.ppi_clauses = adjust_appendrel_attrs_multilevel(root, new_ppi.ppi_clauses as any as Node, child_rel, child_rel.top_parent) as any as List;
    new_ppi.ppi_serials = bms_copy(old_ppi.ppi_serials);
    rel.ppilist = lappend(rel.ppilist, new_ppi);
    MemoryContextSwitchTo(oldcontext);
  }
  bms_free(required_outer);
  new_path.param_info = new_ppi;
  // Adjust the path target if the parent of the outer relation is
  // referenced in the targetlist. This can happen when only the parent of
  // outer relation is laterally referenced in this relation.
  if (bms_overlap(path.parent.lateral_relids, child_rel.top_parent_relids)) {
    new_path.pathtarget = copy_pathtarget(new_path.pathtarget);
    new_path.pathtarget.exprs = adjust_appendrel_attrs_multilevel(root, new_path.pathtarget.exprs as any as Node, child_rel, child_rel.top_parent) as any as List;
  }
  return new_path;
}

/**
 * path_is_reparameterizable_by_child
 *     Given a path parameterized by the parent of the given child relation,
 *     see if it can be translated to be parameterized by the child relation.
 *
 * This must return true if and only if reparameterize_path_by_child()
 * would succeed on this path.  Currently it's sufficient to verify that
 * the path and all of its subpaths (if any) are of the types handled by
 * that function.  However, subpaths that are not parameterized can be
 * disregarded since they won't require translation.
 */
export function path_is_reparameterizable_by_child(path: Path, child_rel: RelOptInfo): boolean {
  // If the path is not parameterized by the parent of the given relation,
  // it doesn't need reparameterization.
  if (path.param_info === null || !bms_overlap(path.param_info ? path.param_info.ppi_req_outer : null, child_rel.top_parent_relids)) {
    return true;
  }
  // Check that the path type is one that reparameterize_path_by_child() can
  // handle, and recursively check subpaths.
  switch ((path as any as Node).type) {
    case T_Path:
    case T_IndexPath:
      break;
    case T_BitmapHeapPath:
      {
        const bhpath: BitmapHeapPath = path as any as BitmapHeapPath;
        if (!path_is_reparameterizable_by_child(bhpath.bitmapqual, child_rel)) {
          return false;
        }
      }
      break;
    case T_BitmapAndPath:
      {
        const bapath: BitmapAndPath = path as any as BitmapAndPath;
        if (!pathlist_is_reparameterizable_by_child(bapath.bitmapquals, child_rel)) {
          return false;
        }
      }
      break;
    case T_BitmapOrPath:
      {
        const bopath: BitmapOrPath = path as any as BitmapOrPath;
        if (!pathlist_is_reparameterizable_by_child(bopath.bitmapquals, child_rel)) {
          return false;
        }
      }
      break;
    case T_ForeignPath:
      {
        const fpath: ForeignPath = path as any as ForeignPath;
        if (fpath.fdw_outerpath) {
          if (!path_is_reparameterizable_by_child(fpath.fdw_outerpath, child_rel)) {
            return false;
          }
        }
      }
      break;
    case T_CustomPath:
      {
        const cpath: CustomPath = path as any as CustomPath;
        if (!pathlist_is_reparameterizable_by_child(cpath.custom_paths, child_rel)) {
          return false;
        }
      }
      break;
    case T_NestPath:
    case T_MergePath:
    case T_HashPath:
      {
        const jpath: JoinPath = path as any as JoinPath;
        if (!path_is_reparameterizable_by_child(jpath.outerjoinpath, child_rel)) {
          return false;
        }
        if (!path_is_reparameterizable_by_child(jpath.innerjoinpath, child_rel)) {
          return false;
        }
      }
      break;
    case T_AppendPath:
      {
        const apath: AppendPath = path as any as AppendPath;
        if (!pathlist_is_reparameterizable_by_child(apath.subpaths, child_rel)) {
          return false;
        }
      }
      break;
    case T_MaterialPath:
      {
        const mpath: MaterialPath = path as any as MaterialPath;
        if (!path_is_reparameterizable_by_child(mpath.subpath, child_rel)) {
          return false;
        }
      }
      break;
    case T_MemoizePath:
      {
        const mpath: MemoizePath = path as any as MemoizePath;
        if (!path_is_reparameterizable_by_child(mpath.subpath, child_rel)) {
          return false;
        }
      }
      break;
    case T_GatherPath:
      {
        const gpath: GatherPath = path as any as GatherPath;
        if (!path_is_reparameterizable_by_child(gpath.subpath, child_rel)) {
          return false;
        }
      }
      break;
    default:
      // We don't know how to reparameterize this path.
      return false;
  }
  return true;
}

/**
 * reparameterize_pathlist_by_child
 *     Helper function to reparameterize a list of paths by given child rel.
 *
 * Returns NIL to indicate failure, so pathlist had better not be NIL.
 */
export function reparameterize_pathlist_by_child(root: PlannerInfo, pathlist: List, child_rel: RelOptInfo): List {
  let lc: ListCell = null;
  let result: List = null;
  for (let lc__state = { l: pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const path: Path = reparameterize_path_by_child(root, lc.ptr_value, child_rel);
    if (path === null) {
      list_free(result);
      return null;
    }
    result = lappend(result, path);
  }
  return result;
}

/**
 * pathlist_is_reparameterizable_by_child
 *   Helper function to check if a list of paths can be reparameterized.
 */
export function pathlist_is_reparameterizable_by_child(pathlist: List, child_rel: RelOptInfo): boolean {
  let lc: ListCell = null;
  for (let lc__state = { l: pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const path: Path = lc.ptr_value;
    if (!path_is_reparameterizable_by_child(path, child_rel)) {
      return false;
    }
  }
  return true;
}

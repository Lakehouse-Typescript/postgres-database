// relnode.c
//   Relation-node lookup/construction routines
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/util/relnode.c
import { check_functional_grouping } from '../../catalog/pg_constraint.ts';
import { bitmap_hash, bitmap_match, bms_add_member, bms_add_members, bms_copy, bms_del_members, bms_equal, bms_int_members, bms_intersect, bms_is_member, bms_is_subset, bms_join, bms_make_singleton, bms_next_member, bms_nonempty_difference, bms_overlap, bms_union } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { equal } from '../../nodes/equalfuncs.ts';
import { lappend, list_append_unique_ptr, list_concat, list_concat_copy, list_copy, list_free, list_make2_impl, list_member, list_member_oid, list_member_ptr } from '../../nodes/list.ts';
import { exprCollation, exprType } from '../../nodes/nodeFuncs.ts';
import { min_eager_agg_group_size } from '../path/allpaths.ts';
import { clamp_width_est, get_parameterized_baserel_size, get_parameterized_joinrel_size, set_joinrel_size_estimates, set_pathtarget_cost_width } from '../path/costsize.ts';
import { add_child_join_rel_equivalences, exprs_known_equal, generate_join_implied_equalities, generate_join_implied_equalities_for_ecs, has_relevant_eclass_joinclause } from '../path/equivclass.ts';
import { is_dummy_rel, mark_dummy_rel } from '../path/joinrels.ts';
import { has_useful_pathkeys } from '../path/pathkeys.ts';
import { mark_partial_aggref } from '../plan/planner.ts';
import { adjust_appendrel_attrs, adjust_appendrel_attrs_multilevel, adjust_child_relids } from './appendinfo.ts';
import { contain_volatile_functions, is_parallel_safe } from './clauses.ts';
import { apply_child_basequals } from './inherit.ts';
import { add_placeholders_to_joinrel, find_placeholder_info } from './placeholder.ts';
import { get_relation_info } from './plancat.ts';
import { join_clause_is_movable_into } from './restrictinfo.ts';
import { add_column_to_pathtarget, add_new_column_to_pathtarget, create_empty_pathtarget, get_sortgroupref_clause } from './tlist.ts';
import { pull_var_clause } from './var.ts';
import { get_sort_group_operators } from '../../parser/parse_oper.ts';
import { getRTEPermissionInfo } from '../../parser/parse_relation.ts';
import { remove_nulling_relids } from '../../rewrite/rewriteManip.ts';
import { estimate_num_groups } from '../../utils/adt/selfuncs.ts';
import { get_mergejoin_opfamilies, get_opfamily_member, get_opfamily_proc, op_in_opfamily, op_strict } from '../../utils/cache/lsyscache.ts';
import { lookup_type_cache } from '../../utils/cache/typcache.ts';
import { OidFunctionCall1Coll } from '../../utils/fmgr/fmgr.ts';
import { GetUserId } from '../../utils/init/miscinit.ts';
import { CurrentMemoryContext, mul_size } from '../../utils/mmgr/mcxt.ts';
import { BTEQUALIMAGE_PROC } from '../../../include/access/nbtree.ts';
import { HTEqualStrategyNumber } from '../../../include/access/stratnum.ts';
import { AGGSPLIT_INITIAL_SERIAL, JOIN_ANTI, JOIN_FULL, JOIN_INNER, JOIN_LEFT, JOIN_RIGHT, JOIN_RIGHT_ANTI, JOIN_SEMI, T_AggPath, T_AppendPath, T_CoalesceExpr, T_GatherMergePath, T_GatherPath, T_GroupingSetsPath, T_HashPath, T_IncrementalSortPath, T_List, T_MaterialPath, T_MemoizePath, T_MergeAppendPath, T_MergePath, T_NestPath, T_ParamPathInfo, T_PlaceHolderVar, T_ProjectionPath, T_RelAggInfo, T_RelOptInfo, T_RelabelType, T_SortGroupClause, T_SortPath, T_UniquePath, T_Var } from '../../../include/nodes/nodes.ts';
import { PARTITION_STRATEGY_HASH, RTE_CTE, RTE_FUNCTION, RTE_JOIN, RTE_NAMEDTUPLESTORE, RTE_RELATION, RTE_RESULT, RTE_SUBQUERY, RTE_TABLEFUNC, RTE_VALUES, SortGroupClause } from '../../../include/nodes/parsenodes.ts';
import { PGS_CONSIDER_PARTITIONWISE, ParamPathInfo, RELOPT_BASEREL, RELOPT_JOINREL, RELOPT_OTHER_JOINREL, RELOPT_OTHER_MEMBER_REL, RELOPT_OTHER_UPPER_REL, RELOPT_UPPER_REL, RelAggInfo, RelOptInfo } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_head, list_length, list_make_ptr_cell, list_nth, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { CoalesceExpr, ROWID_VAR } from '../../../include/nodes/primnodes.ts';
import { PVC_RECURSE_AGGREGATES, PVC_RECURSE_PLACEHOLDERS, PVC_RECURSE_WINDOWFUNCS } from '../../../include/optimizer/optimizer.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { UINT_MAX } from '../../../include/system.ts';
import { HASHCTL, HASH_COMPARE, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_FUNCTION } from '../../../include/utils/hsearch.ts';
import { TYPECACHE_BTREE_OPFAMILY } from '../../../include/utils/typcache.ts';
import { $, Arr, Layout, Struct, elemAt, fillAs, makeNode, newArray, numbers, reallocArr, toInt16 } from '../../../runtime/c.ts';
import { DatumGetBool, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { hash_create, hash_search } from '../../../runtime/hash.ts';
import type { Index } from '../../../include/c.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { JoinType, Node } from '../../../include/nodes/nodes.ts';
import type { RTEPermissionInfo, RangeTblEntry } from '../../../include/nodes/parsenodes.ts';
import type { AggClauseInfo, AggPath, AppendPath, AppendRelInfo, EquivalenceMember, GroupingExprInfo, GroupingSetsPath, IncrementalSortPath, JoinPath, MaterialPath, MemoizePath, PartitionSchemeData, Path, PathTarget, PlaceHolderInfo, PlaceHolderVar, PlannerInfo, ProjectionPath, RestrictInfo, RowIdentityVarInfo, SortPath, SpecialJoinInfo, UniquePath, UpperRelationKind } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Aggref, Expr, OpExpr, RelabelType, Var } from '../../../include/nodes/primnodes.ts';
import type { build_simple_rel_hook_type, joinrel_setup_hook_type } from '../../../include/optimizer/pathnode.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export class JoinHashEntry extends Struct {
  /** hash key --- MUST BE FIRST */
  join_relids: Bitmapset = null;
  join_rel: RelOptInfo = null;
  $copy(s: any): void { this.join_relids = s.join_relids; this.join_rel = s.join_rel; }
  $clear(): void { this.join_relids = null; this.join_rel = null; }
  static at(p: JoinHashEntry, i: number): JoinHashEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["join_relids", 0, "ptr", 0], ["join_rel", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'relnode.c';

// hash key --- MUST BE FIRST
// Hook for plugins to get control in build_simple_rel()
export let build_simple_rel_hook: build_simple_rel_hook_type = null;
export function set_build_simple_rel_hook(v: build_simple_rel_hook_type): build_simple_rel_hook_type { return (build_simple_rel_hook = v); }

// Hook for plugins to get control during joinrel setup
export let joinrel_setup_hook: joinrel_setup_hook_type = null;
export function set_joinrel_setup_hook(v: joinrel_setup_hook_type): joinrel_setup_hook_type { return (joinrel_setup_hook = v); }

/**
 * setup_simple_rel_arrays
 *   Prepare the arrays we use for quickly accessing base relations
 *   and AppendRelInfos.
 */
export function setup_simple_rel_arrays(root: PlannerInfo): void {
  let size: number = 0;
  let rti: Index = 0;
  let lc: ListCell = null;
  // Arrays are accessed using RT indexes (1..N)
  size = list_length(root.parse.rtable) + 1;
  root.simple_rel_array_size = size;
  // simple_rel_array is initialized to all NULLs, since no RelOptInfos
  // exist yet.  It'll be filled by later calls to build_simple_rel().
  root.simple_rel_array = newArray(size, null);
  // simple_rte_array is an array equivalent of the rtable list
  root.simple_rte_array = newArray(size, null);
  rti = 1;
  for (let lc__state = { l: root.parse.rtable, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rte: RangeTblEntry = lc.ptr_value;
    root.simple_rte_array[rti++] = rte;
  }
  // append_rel_array is not needed if there are no AppendRelInfos
  if (root.append_rel_list === null) {
    root.append_rel_array = null;
    return;
  }
  root.append_rel_array = newArray(size, null);
  // append_rel_array is filled with any already-existing AppendRelInfos,
  // which currently could only come from UNION ALL flattening.  We might
  // add more later during inheritance expansion, but it's the
  // responsibility of the expansion code to update the array properly.
  for (let lc__state = { l: root.append_rel_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const appinfo: AppendRelInfo = lc.ptr_value;
    const child_relid: number = appinfo.child_relid | 0;
    // Sanity check
    if (root.append_rel_array[child_relid]) {
      throw elog(21, $c, 167, 'setup_simple_rel_arrays')("child relation already exists");
    }
    root.append_rel_array[child_relid] = appinfo;
  }
}

/**
 * expand_planner_arrays
 *   Expand the PlannerInfo's per-RTE arrays by add_size members
 *   and initialize the newly added entries to NULLs
 *
 * Note: this causes the append_rel_array to become allocated even if
 * it was not before.  This is okay for current uses, because we only call
 * this when adding child relations, which always have AppendRelInfos.
 */
export function expand_planner_arrays(root: PlannerInfo, add_size: number): void {
  let new_size: number = 0;
  new_size = root.simple_rel_array_size + add_size;
  root.simple_rel_array = reallocArr(root.simple_rel_array, "ptr", mul_size(8, new_size));
  root.simple_rte_array = reallocArr(root.simple_rte_array, "ptr", mul_size(8, new_size));
  if (root.append_rel_array) {
    root.append_rel_array = reallocArr(root.append_rel_array, "ptr", mul_size(8, new_size));
  } else {
    root.append_rel_array = newArray(new_size, null);
  }
  root.simple_rel_array_size = new_size;
}

/**
 * build_simple_rel
 *   Construct a new RelOptInfo for a base relation or 'other' relation.
 */
export function build_simple_rel(root: PlannerInfo, relid: number, parent: RelOptInfo): RelOptInfo {
  let rel: RelOptInfo = null;
  let rte: RangeTblEntry = null;
  // Rel should not exist already
  if (root.simple_rel_array[relid] !== null) {
    throw elog(21, $c, 220, 'build_simple_rel')("rel %d already exists", relid);
  }
  // Fetch RTE for relation
  rte = root.simple_rte_array[relid];
  rel = makeNode(RelOptInfo, T_RelOptInfo);
  rel.reloptkind = (parent ? RELOPT_OTHER_MEMBER_REL : RELOPT_BASEREL) >>> 0;
  rel.relids = bms_make_singleton(relid);
  rel.rows = 0;
  // cheap startup cost is interesting iff not all tuples to be retrieved
  rel.consider_startup = root.tuple_fraction > 0;
  rel.consider_param_startup = false; // might get changed later
  rel.consider_parallel = false; // might get changed later
  rel.pgs_mask = root.glob.default_pgs_mask;
  rel.reltarget = create_empty_pathtarget();
  rel.pathlist = null;
  rel.ppilist = null;
  rel.partial_pathlist = null;
  rel.cheapest_startup_path = null;
  rel.cheapest_total_path = null;
  rel.cheapest_parameterized_paths = null;
  rel.relid = relid >>> 0;
  rel.rtekind = rte.rtekind;
  // min_attr, max_attr, attr_needed, attr_widths are set below
  rel.notnullattnums = null;
  rel.lateral_vars = null;
  rel.indexlist = null;
  rel.statlist = null;
  rel.pages = 0;
  rel.tuples = 0;
  rel.allvisfrac = 0;
  rel.eclass_indexes = null;
  rel.subroot = null;
  rel.subplan_params = null;
  rel.rel_parallel_workers = -1; // set up in get_relation_info
  rel.amflags = 0;
  rel.serverid = InvalidOid;
  if (rte.rtekind === RTE_RELATION) {
    // For any RELATION rte, we need a userid with which to check
    // permission access. Baserels simply use their own
    // RTEPermissionInfo's checkAsUser.
    //
    // For otherrels normally there's no RTEPermissionInfo, so we use the
    // parent's, which normally has one. The exceptional case is that the
    // parent is a subquery, in which case the otherrel will have its own.
    if (rel.reloptkind === RELOPT_BASEREL || rel.reloptkind === RELOPT_OTHER_MEMBER_REL && parent.rtekind === RTE_SUBQUERY) {
      let perminfo: RTEPermissionInfo = null;
      perminfo = getRTEPermissionInfo(root.parse.rteperminfos, rte);
      rel.userid = perminfo.checkAsUser;
    } else {
      rel.userid = parent.userid;
    }
  } else {
    rel.userid = InvalidOid;
  }
  rel.useridiscurrent = false;
  rel.fdwroutine = null;
  rel.fdw_private = null;
  rel.unique_for_rels = null;
  rel.non_unique_for_rels = null;
  rel.unique_rel = null;
  rel.unique_pathkeys = null;
  rel.unique_groupclause = null;
  rel.baserestrictinfo = null;
  rel.baserestrictcost.startup = 0;
  rel.baserestrictcost.per_tuple = 0;
  rel.baserestrict_min_security = UINT_MAX;
  rel.joininfo = null;
  rel.has_eclass_joins = false;
  rel.consider_partitionwise_join = false; // might get changed later
  rel.agg_info = null;
  rel.grouped_rel = null;
  rel.part_scheme = null;
  rel.nparts = -1;
  rel.boundinfo = null;
  rel.partbounds_merged = false;
  rel.partition_qual = null;
  rel.part_rels = null;
  rel.live_parts = null;
  rel.all_partrels = null;
  rel.partexprs = null;
  rel.nullable_partexprs = null;
  // Pass assorted information down the inheritance hierarchy.
  if (parent) {
    // We keep back-links to immediate parent and topmost parent.
    rel.parent = parent;
    rel.top_parent = parent.top_parent ? parent.top_parent : parent;
    rel.top_parent_relids = rel.top_parent.relids;
    // A child rel is below the same outer joins as its parent.  (We
    // presume this info was already calculated for the parent.)
    rel.nulling_relids = parent.nulling_relids;
    // Also propagate lateral-reference information from appendrel parent
    // rels to their child rels.  We intentionally give each child rel the
    // same minimum parameterization, even though it's quite possible that
    // some don't reference all the lateral rels.  This is because any
    // append path for the parent will have to have the same
    // parameterization for every child anyway, and there's no value in
    // forcing extra reparameterize_path() calls.  Similarly, a lateral
    // reference to the parent prevents use of otherwise-movable join rels
    // for each child.
    //
    // It's possible for child rels to have their own children, in which
    // case the topmost parent's lateral info propagates all the way down.
    rel.direct_lateral_relids = parent.direct_lateral_relids;
    rel.lateral_relids = parent.lateral_relids;
    rel.lateral_referencers = parent.lateral_referencers;
  } else {
    rel.parent = null;
    rel.top_parent = null;
    rel.top_parent_relids = null;
    rel.nulling_relids = null;
    rel.direct_lateral_relids = null;
    rel.lateral_relids = null;
    rel.lateral_referencers = null;
  }
  // Check type of rtable entry
  switch (rte.rtekind) {
    case RTE_RELATION:
      // Table --- retrieve statistics from the system catalogs
      get_relation_info(root, rte.relid, rte.inh, rel);
      break;
    case RTE_SUBQUERY:
    case RTE_FUNCTION:
    case RTE_TABLEFUNC:
    case RTE_VALUES:
    case RTE_CTE:
    case RTE_NAMEDTUPLESTORE:
      // Subquery, function, tablefunc, values list, CTE, or ENR --- set
      // up attr range and arrays
      //
      // Note: 0 is included in range to support whole-row Vars
      rel.min_attr = 0;
      rel.max_attr = toInt16(list_length(rte.eref.colnames));
      rel.attr_needed = newArray(rel.max_attr - rel.min_attr + 1, null);
      rel.attr_widths = numbers(Int32Array, rel.max_attr - rel.min_attr + 1);
      break;
    case RTE_RESULT:
      // RTE_RESULT has no columns, nor could it have whole-row Var
      rel.min_attr = 0;
      rel.max_attr = -1;
      rel.attr_needed = null;
      rel.attr_widths = null;
      break;
    default:
      throw elog(21, $c, 395, 'build_simple_rel')("unrecognized RTE kind: %d", rte.rtekind | 0);
      break;
  }
  // Allow a plugin to editorialize on the new RelOptInfo. This could
  // involve editorializing on the information which get_relation_info
  // obtained from the catalogs, such as altering the assumed relation size,
  // removing an index, or adding a hypothetical index to the indexlist.
  //
  // An extension can also modify rel->pgs_mask here to control path
  // generation.
  if (build_simple_rel_hook) {
    build_simple_rel_hook(root, rel, rte);
  }
  // Apply the parent's quals to the child, with appropriate substitution of
  // variables.  If any resulting clause is reduced to constant FALSE or
  // NULL, apply_child_basequals returns false to indicate that scanning
  // this relation won't yield any rows.  In this case, we mark the child as
  // dummy right away.  (We must do this immediately so that pruning works
  // correctly when recursing in expand_partitioned_rtentry.)
  if (parent) {
    const appinfo: AppendRelInfo = root.append_rel_array[relid];
    if (!apply_child_basequals(root, parent, rel, rte, appinfo)) {
      // A restriction clause reduced to constant FALSE or NULL after
      // substitution.  Mark the child as dummy so that it need not be
      // scanned.
      mark_dummy_rel(rel);
    }
  }
  // Save the finished struct in the query's simple_rel_array
  root.simple_rel_array[relid] = rel;
  return rel;
}

/**
 * build_simple_grouped_rel
 *   Construct a new RelOptInfo representing a grouped version of the input
 *   simple relation.
 */
export function build_simple_grouped_rel(root: PlannerInfo, rel: RelOptInfo): RelOptInfo {
  let grouped_rel: RelOptInfo = null;
  let agg_info: RelAggInfo = null;
  // We should have available aggregate expressions and grouping
  // expressions, otherwise we cannot reach here.
  // nothing to do for dummy rel
  if (is_dummy_rel(rel)) {
    return null;
  }
  // Prepare the information needed to create grouped paths for this simple
  // relation.
  agg_info = create_rel_agg_info(root, rel, true);
  if (agg_info === null) {
    return null;
  }
  // If grouped paths for the given simple relation are not considered
  // useful, skip building the grouped relation.
  if (!agg_info.agg_useful) {
    return null;
  }
  // Track the set of relids at which partial aggregation is applied
  agg_info.apply_agg_at = bms_copy(rel.relids);
  // build the grouped relation
  grouped_rel = build_grouped_rel(root, rel);
  grouped_rel.reltarget = agg_info.target;
  grouped_rel.rows = agg_info.grouped_rows;
  grouped_rel.agg_info = agg_info;
  rel.grouped_rel = grouped_rel;
  return grouped_rel;
}

/**
 * build_grouped_rel
 *   Build a grouped relation by flat copying the input relation and resetting
 *   the necessary fields.
 */
export function build_grouped_rel(root: PlannerInfo, rel: RelOptInfo): RelOptInfo {
  let grouped_rel: RelOptInfo = null;
  grouped_rel = makeNode(RelOptInfo, T_RelOptInfo);
  grouped_rel.$set(rel);
  // clear path info
  grouped_rel.pathlist = null;
  grouped_rel.ppilist = null;
  grouped_rel.partial_pathlist = null;
  grouped_rel.cheapest_startup_path = null;
  grouped_rel.cheapest_total_path = null;
  grouped_rel.cheapest_parameterized_paths = null;
  // clear partition info
  grouped_rel.part_scheme = null;
  grouped_rel.nparts = -1;
  grouped_rel.boundinfo = null;
  grouped_rel.partbounds_merged = false;
  grouped_rel.partition_qual = null;
  grouped_rel.part_rels = null;
  grouped_rel.live_parts = null;
  grouped_rel.all_partrels = null;
  grouped_rel.partexprs = null;
  grouped_rel.nullable_partexprs = null;
  grouped_rel.consider_partitionwise_join = false;
  // clear FDW info; FDWs don't know how to handle grouped relations
  grouped_rel.serverid = InvalidOid;
  grouped_rel.fdwroutine = null;
  grouped_rel.fdw_private = null;
  // clear size estimates
  grouped_rel.rows = 0;
  return grouped_rel;
}

/**
 * find_base_rel
 *   Find a base or otherrel relation entry, which must already exist.
 */
export function find_base_rel(root: PlannerInfo, relid: number): RelOptInfo {
  let rel: RelOptInfo = null;
  // use an unsigned comparison to prevent negative array element access
  if (relid >>> 0 < root.simple_rel_array_size >>> 0) {
    rel = root.simple_rel_array[relid];
    if (rel) {
      return rel;
    }
  }
  throw elog(21, $c, 563, 'find_base_rel')("no relation entry for relid %d", relid);
  return null; // keep compiler quiet
}

/**
 * find_base_rel_noerr
 *   Find a base or otherrel relation entry, returning NULL if there's none
 */
export function find_base_rel_noerr(root: PlannerInfo, relid: number): RelOptInfo {
  // use an unsigned comparison to prevent negative array element access
  if (relid >>> 0 < root.simple_rel_array_size >>> 0) {
    return root.simple_rel_array[relid];
  }
  return null;
}

/**
 * find_base_rel_ignore_join
 *   Find a base or otherrel relation entry, which must already exist.
 *
 * Unlike find_base_rel, if relid references an outer join then this
 * will return NULL rather than raising an error.  This is convenient
 * for callers that must deal with relid sets including both base and
 * outer joins.
 */
export function find_base_rel_ignore_join(root: PlannerInfo, relid: number): RelOptInfo {
  // use an unsigned comparison to prevent negative array element access
  if (relid >>> 0 < root.simple_rel_array_size >>> 0) {
    let rel: RelOptInfo = null;
    let rte: RangeTblEntry = null;
    rel = root.simple_rel_array[relid];
    if (rel) {
      return rel;
    }
    // We could just return NULL here, but for debugging purposes it seems
    // best to actually verify that the relid is an outer join and not
    // something weird.
    rte = root.simple_rte_array[relid];
    if (rte !== null && rte.rtekind === RTE_JOIN && rte.jointype !== JOIN_INNER) {
      return null;
    }
  }
  throw elog(21, $c, 613, 'find_base_rel_ignore_join')("no relation entry for relid %d", relid);
  return null; // keep compiler quiet
}

/**
 * build_join_rel_hash
 *   Construct the auxiliary hash table for join relations.
 */
export function build_join_rel_hash(root: PlannerInfo): void {
  let hashtab: HTAB = null;
  let l: ListCell = null;
  const hash_ctl = new HASHCTL();
  // Create the hash table
  hash_ctl.keysize = 8;
  hash_ctl.entrysize = JoinHashEntry.$size, hash_ctl.$entry = JoinHashEntry;
  hash_ctl.hash = bitmap_hash;
  hash_ctl.match = bitmap_match;
  hash_ctl.hcxt = CurrentMemoryContext;
  hashtab = hash_create($("JoinRelHashTable"), 256n, hash_ctl, HASH_ELEM | HASH_FUNCTION | HASH_COMPARE | HASH_CONTEXT);
  // Insert all the already-existing joinrels
  for (let l__state = { l: root.join_rel_list, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rel: RelOptInfo = l.ptr_value;
    let hentry: JoinHashEntry = null;
    const found = [false];
    hentry = hash_search(hashtab, rel.relids$, HASH_ENTER, found);
    hentry.join_rel = rel;
  }
  root.join_rel_hash = hashtab;
}

/**
 * find_join_rel
 *   Returns relation entry corresponding to 'relids' (a set of RT indexes),
 *   or NULL if none exists.  This is for join relations.
 */
export function find_join_rel(root: PlannerInfo, relids: Bitmapset): RelOptInfo {
  // Switch to using hash lookup when list grows "too long".  The threshold
  // is arbitrary and is known only here.
  if (root.join_rel_hash === null && list_length(root.join_rel_list) > 32) {
    build_join_rel_hash(root);
  }
  // Use either hashtable lookup or linear search, as appropriate.
  //
  // Note: the seemingly redundant hashkey variable is used to avoid taking
  // the address of relids; unless the compiler is exceedingly smart, doing
  // so would force relids out of a register and thus probably slow down the
  // list-search case.
  if (root.join_rel_hash) {
    const hashkey = [relids];
    let hentry: JoinHashEntry = null;
    hentry = hash_search(root.join_rel_hash, hashkey, HASH_FIND, null);
    if (hentry) {
      return hentry.join_rel;
    }
  } else {
    let l: ListCell = null;
    for (let l__state = { l: root.join_rel_list, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const rel: RelOptInfo = l.ptr_value;
      if (bms_equal(rel.relids, relids)) {
        return rel;
      }
    }
  }
  return null;
}

/**
 * set_foreign_rel_properties
 *   Set up foreign-join fields if outer and inner relation are foreign
 *   tables (or joins) belonging to the same server and assigned to the same
 *   user to check access permissions as.
 *
 * In addition to an exact match of userid, we allow the case where one side
 * has zero userid (implying current user) and the other side has explicit
 * userid that happens to equal the current user; but in that case, pushdown of
 * the join is only valid for the current user.  The useridiscurrent field
 * records whether we had to make such an assumption for this join or any
 * sub-join.
 *
 * Otherwise these fields are left invalid, so GetForeignJoinPaths will not be
 * called for the join relation.
 */
export function set_foreign_rel_properties(joinrel: RelOptInfo, outer_rel: RelOptInfo, inner_rel: RelOptInfo): void {
  if (outer_rel.serverid !== 0 && inner_rel.serverid === outer_rel.serverid) {
    if (inner_rel.userid === outer_rel.userid) {
      joinrel.serverid = outer_rel.serverid;
      joinrel.userid = outer_rel.userid;
      joinrel.useridiscurrent = outer_rel.useridiscurrent || inner_rel.useridiscurrent;
      joinrel.fdwroutine = outer_rel.fdwroutine;
    } else if (inner_rel.userid === 0 && outer_rel.userid === GetUserId()) {
      joinrel.serverid = outer_rel.serverid;
      joinrel.userid = outer_rel.userid;
      joinrel.useridiscurrent = true;
      joinrel.fdwroutine = outer_rel.fdwroutine;
    } else if (outer_rel.userid === 0 && inner_rel.userid === GetUserId()) {
      joinrel.serverid = outer_rel.serverid;
      joinrel.userid = inner_rel.userid;
      joinrel.useridiscurrent = true;
      joinrel.fdwroutine = outer_rel.fdwroutine;
    }
  }
}

/**
 * add_join_rel
 *   Add given join relation to the list of join relations in the given
 *   PlannerInfo. Also add it to the auxiliary hashtable if there is one.
 */
export function add_join_rel(root: PlannerInfo, joinrel: RelOptInfo): void {
  // GEQO requires us to append the new joinrel to the end of the list!
  root.join_rel_list = lappend(root.join_rel_list, joinrel);
  // store it into the auxiliary hashtable if there is one.
  if (root.join_rel_hash) {
    let hentry: JoinHashEntry = null;
    const found = [false];
    hentry = hash_search(root.join_rel_hash, joinrel.relids$, HASH_ENTER, found);
    hentry.join_rel = joinrel;
  }
}

/**
 * build_join_rel
 *   Returns relation entry corresponding to the union of two given rels,
 *   creating a new relation entry if none already exists.
 *
 * 'joinrelids' is the Relids set that uniquely identifies the join
 * 'outer_rel' and 'inner_rel' are relation nodes for the relations to be
 *   joined
 * 'sjinfo': join context info
 * 'pushed_down_joins': any pushed-down outer joins that are now completed
 * 'restrictlist_ptr': result variable.  If not NULL, *restrictlist_ptr
 *   receives the list of RestrictInfo nodes that apply to this
 *   particular pair of joinable relations.
 *
 * restrictlist_ptr makes the routine's API a little grotty, but it saves
 * duplicated calculation of the restrictlist...
 */
export function build_join_rel(root: PlannerInfo, joinrelids: Bitmapset, outer_rel: RelOptInfo, inner_rel: RelOptInfo, sjinfo: SpecialJoinInfo, pushed_down_joins: List, restrictlist_ptr: Arr<List>): RelOptInfo {
  let joinrel: RelOptInfo = null;
  let restrictlist: List = null;
  // This function should be used only for join between parents.
  // See if we already have a joinrel for this set of base rels.
  joinrel = find_join_rel(root, joinrelids);
  if (joinrel) {
    // Yes, so we only need to figure the restrictlist for this particular
    // pair of component relations.
    if (restrictlist_ptr) {
      restrictlist_ptr[0] = build_joinrel_restrictlist(root, joinrel, outer_rel, inner_rel, sjinfo);
    }
    return joinrel;
  }
  // Nope, so make one.
  joinrel = makeNode(RelOptInfo, T_RelOptInfo);
  joinrel.reloptkind = RELOPT_JOINREL;
  joinrel.relids = bms_copy(joinrelids);
  joinrel.rows = 0;
  // cheap startup cost is interesting iff not all tuples to be retrieved
  joinrel.consider_startup = root.tuple_fraction > 0;
  joinrel.consider_param_startup = false;
  joinrel.consider_parallel = false;
  joinrel.pgs_mask = root.glob.default_pgs_mask;
  joinrel.reltarget = create_empty_pathtarget();
  joinrel.pathlist = null;
  joinrel.ppilist = null;
  joinrel.partial_pathlist = null;
  joinrel.cheapest_startup_path = null;
  joinrel.cheapest_total_path = null;
  joinrel.cheapest_parameterized_paths = null;
  // init direct_lateral_relids from children; we'll finish it up below
  joinrel.direct_lateral_relids = bms_union(outer_rel.direct_lateral_relids, inner_rel.direct_lateral_relids);
  joinrel.lateral_relids = min_join_parameterization(root, joinrel.relids, outer_rel, inner_rel);
  joinrel.relid = 0; // indicates not a baserel
  joinrel.rtekind = RTE_JOIN;
  joinrel.min_attr = 0;
  joinrel.max_attr = 0;
  joinrel.attr_needed = null;
  joinrel.attr_widths = null;
  joinrel.notnullattnums = null;
  joinrel.nulling_relids = null;
  joinrel.lateral_vars = null;
  joinrel.lateral_referencers = null;
  joinrel.indexlist = null;
  joinrel.statlist = null;
  joinrel.pages = 0;
  joinrel.tuples = 0;
  joinrel.allvisfrac = 0;
  joinrel.eclass_indexes = null;
  joinrel.subroot = null;
  joinrel.subplan_params = null;
  joinrel.rel_parallel_workers = -1;
  joinrel.amflags = 0;
  joinrel.serverid = InvalidOid;
  joinrel.userid = InvalidOid;
  joinrel.useridiscurrent = false;
  joinrel.fdwroutine = null;
  joinrel.fdw_private = null;
  joinrel.unique_for_rels = null;
  joinrel.non_unique_for_rels = null;
  joinrel.unique_rel = null;
  joinrel.unique_pathkeys = null;
  joinrel.unique_groupclause = null;
  joinrel.baserestrictinfo = null;
  joinrel.baserestrictcost.startup = 0;
  joinrel.baserestrictcost.per_tuple = 0;
  joinrel.baserestrict_min_security = UINT_MAX;
  joinrel.joininfo = null;
  joinrel.has_eclass_joins = false;
  joinrel.consider_partitionwise_join = false; // might get changed later
  joinrel.agg_info = null;
  joinrel.grouped_rel = null;
  joinrel.parent = null;
  joinrel.top_parent = null;
  joinrel.top_parent_relids = null;
  joinrel.part_scheme = null;
  joinrel.nparts = -1;
  joinrel.boundinfo = null;
  joinrel.partbounds_merged = false;
  joinrel.partition_qual = null;
  joinrel.part_rels = null;
  joinrel.live_parts = null;
  joinrel.all_partrels = null;
  joinrel.partexprs = null;
  joinrel.nullable_partexprs = null;
  // Compute information relevant to the foreign relations.
  set_foreign_rel_properties(joinrel, outer_rel, inner_rel);
  // Fill the joinrel's tlist with just the Vars and PHVs that need to be
  // output from this join (ie, are needed for higher joinclauses or final
  // output).
  //
  // NOTE: the tlist order for a join rel will depend on which pair of outer
  // and inner rels we first try to build it from.  But the contents should
  // be the same regardless.
  build_joinrel_tlist(root, joinrel, outer_rel, sjinfo, pushed_down_joins, sjinfo.jointype === JOIN_FULL);
  build_joinrel_tlist(root, joinrel, inner_rel, sjinfo, pushed_down_joins, sjinfo.jointype !== JOIN_INNER);
  add_placeholders_to_joinrel(root, joinrel, outer_rel, inner_rel, sjinfo);
  // add_placeholders_to_joinrel also took care of adding the ph_lateral
  // sets of any PlaceHolderVars computed here to direct_lateral_relids, so
  // now we can finish computing that.  This is much like the computation of
  // the transitively-closed lateral_relids in min_join_parameterization,
  // except that here we *do* have to consider the added PHVs.
  joinrel.direct_lateral_relids = bms_del_members(joinrel.direct_lateral_relids, joinrel.relids);
  // Construct restrict and join clause lists for the new joinrel. (The
  // caller might or might not need the restrictlist, but I need it anyway
  // for set_joinrel_size_estimates().)
  restrictlist = build_joinrel_restrictlist(root, joinrel, outer_rel, inner_rel, sjinfo);
  if (restrictlist_ptr) {
    restrictlist_ptr[0] = restrictlist;
  }
  build_joinrel_joinlist(joinrel, outer_rel, inner_rel);
  // This is also the right place to check whether the joinrel has any
  // pending EquivalenceClass joins.
  joinrel.has_eclass_joins = has_relevant_eclass_joinclause(root, joinrel);
  // Set estimates of the joinrel's size.
  set_joinrel_size_estimates(root, joinrel, outer_rel, inner_rel, sjinfo, restrictlist);
  // Set the consider_parallel flag if this joinrel could potentially be
  // scanned within a parallel worker.  If this flag is false for either
  // inner_rel or outer_rel, then it must be false for the joinrel also.
  // Even if both are true, there might be parallel-restricted expressions
  // in the targetlist or quals.
  //
  // Note that if there are more than two rels in this relation, they could
  // be divided between inner_rel and outer_rel in any arbitrary way.  We
  // assume this doesn't matter, because we should hit all the same baserels
  // and joinclauses while building up to this joinrel no matter which we
  // take; therefore, we should make the same decision here however we get
  // here.
  if (inner_rel.consider_parallel && outer_rel.consider_parallel && is_parallel_safe(root, restrictlist as any as Node) && is_parallel_safe(root, joinrel.reltarget.exprs as any as Node)) {
    joinrel.consider_parallel = true;
  }
  // Allow a plugin to editorialize on the new joinrel's properties. Actions
  // might include altering the size estimate, clearing consider_parallel,
  // or adjusting pgs_mask.
  if (joinrel_setup_hook) {
    joinrel_setup_hook(root, joinrel, outer_rel, inner_rel, sjinfo, restrictlist);
  }
  // Store the partition information.
  build_joinrel_partition_info(root, joinrel, outer_rel, inner_rel, sjinfo, restrictlist);
  // Add the joinrel to the PlannerInfo.
  add_join_rel(root, joinrel);
  // Also, if dynamic-programming join search is active, add the new joinrel
  // to the appropriate sublist.  Note: you might think the Assert on number
  // of members should be for equality, but some of the level 1 rels might
  // have been joinrels already, so we can only assert <=.
  if (root.join_rel_level) {
    root.join_rel_level[root.join_cur_level] = lappend(root.join_rel_level[root.join_cur_level], joinrel);
  }
  return joinrel;
}

/**
 * build_child_join_rel
 *   Builds RelOptInfo representing join between given two child relations.
 *
 * 'outer_rel' and 'inner_rel' are the RelOptInfos of child relations being
 *   joined
 * 'parent_joinrel' is the RelOptInfo representing the join between parent
 *   relations. Some of the members of new RelOptInfo are produced by
 *   translating corresponding members of this RelOptInfo
 * 'restrictlist': list of RestrictInfo nodes that apply to this particular
 *   pair of joinable relations
 * 'sjinfo': child join's join-type details
 * 'nappinfos' and 'appinfos': AppendRelInfo array for child relids
 */
export function build_child_join_rel(root: PlannerInfo, outer_rel: RelOptInfo, inner_rel: RelOptInfo, parent_joinrel: RelOptInfo, restrictlist: List, sjinfo: SpecialJoinInfo, nappinfos: number, appinfos: Arr<AppendRelInfo>): RelOptInfo {
  const joinrel: RelOptInfo = makeNode(RelOptInfo, T_RelOptInfo);
  // Only joins between "other" relations land here.
  // The parent joinrel should have consider_partitionwise_join set.
  joinrel.reloptkind = RELOPT_OTHER_JOINREL;
  joinrel.relids = adjust_child_relids(parent_joinrel.relids, nappinfos, appinfos);
  joinrel.rows = 0;
  // cheap startup cost is interesting iff not all tuples to be retrieved
  joinrel.consider_startup = root.tuple_fraction > 0;
  joinrel.consider_param_startup = false;
  joinrel.consider_parallel = false;
  joinrel.pgs_mask = root.glob.default_pgs_mask;
  joinrel.reltarget = create_empty_pathtarget();
  joinrel.pathlist = null;
  joinrel.ppilist = null;
  joinrel.partial_pathlist = null;
  joinrel.cheapest_startup_path = null;
  joinrel.cheapest_total_path = null;
  joinrel.cheapest_parameterized_paths = null;
  joinrel.direct_lateral_relids = null;
  joinrel.lateral_relids = null;
  joinrel.relid = 0; // indicates not a baserel
  joinrel.rtekind = RTE_JOIN;
  joinrel.min_attr = 0;
  joinrel.max_attr = 0;
  joinrel.attr_needed = null;
  joinrel.attr_widths = null;
  joinrel.notnullattnums = null;
  joinrel.nulling_relids = null;
  joinrel.lateral_vars = null;
  joinrel.lateral_referencers = null;
  joinrel.indexlist = null;
  joinrel.pages = 0;
  joinrel.tuples = 0;
  joinrel.allvisfrac = 0;
  joinrel.eclass_indexes = null;
  joinrel.subroot = null;
  joinrel.subplan_params = null;
  joinrel.amflags = 0;
  joinrel.serverid = InvalidOid;
  joinrel.userid = InvalidOid;
  joinrel.useridiscurrent = false;
  joinrel.fdwroutine = null;
  joinrel.fdw_private = null;
  joinrel.unique_rel = null;
  joinrel.unique_pathkeys = null;
  joinrel.unique_groupclause = null;
  joinrel.baserestrictinfo = null;
  joinrel.baserestrictcost.startup = 0;
  joinrel.baserestrictcost.per_tuple = 0;
  joinrel.joininfo = null;
  joinrel.has_eclass_joins = false;
  joinrel.consider_partitionwise_join = false; // might get changed later
  joinrel.agg_info = null;
  joinrel.grouped_rel = null;
  joinrel.parent = parent_joinrel;
  joinrel.top_parent = parent_joinrel.top_parent ? parent_joinrel.top_parent : parent_joinrel;
  joinrel.top_parent_relids = joinrel.top_parent.relids;
  joinrel.part_scheme = null;
  joinrel.nparts = -1;
  joinrel.boundinfo = null;
  joinrel.partbounds_merged = false;
  joinrel.partition_qual = null;
  joinrel.part_rels = null;
  joinrel.live_parts = null;
  joinrel.all_partrels = null;
  joinrel.partexprs = null;
  joinrel.nullable_partexprs = null;
  // Compute information relevant to foreign relations.
  set_foreign_rel_properties(joinrel, outer_rel, inner_rel);
  // Set up reltarget struct
  build_child_join_reltarget(root, parent_joinrel, joinrel, nappinfos, appinfos);
  // Construct joininfo list.
  joinrel.joininfo = adjust_appendrel_attrs(root, parent_joinrel.joininfo as any as Node, nappinfos, appinfos) as any as List;
  // Lateral relids referred in child join will be same as that referred in
  // the parent relation.
  joinrel.direct_lateral_relids = bms_copy(parent_joinrel.direct_lateral_relids);
  joinrel.lateral_relids = bms_copy(parent_joinrel.lateral_relids);
  // If the parent joinrel has pending equivalence classes, so does the
  // child.
  joinrel.has_eclass_joins = parent_joinrel.has_eclass_joins;
  // Child joinrel is parallel safe if parent is parallel safe.
  joinrel.consider_parallel = parent_joinrel.consider_parallel;
  // Set estimates of the child-joinrel's size.
  set_joinrel_size_estimates(root, joinrel, outer_rel, inner_rel, sjinfo, restrictlist);
  // Allow a plugin to editorialize on the new joinrel's properties. Actions
  // might include altering the size estimate, clearing consider_parallel,
  // or adjusting pgs_mask. (However, note that clearing consider_parallel
  // would be better done in the parent joinrel rather than here.)
  if (joinrel_setup_hook) {
    joinrel_setup_hook(root, joinrel, outer_rel, inner_rel, sjinfo, restrictlist);
  }
  // Is the join between partitions itself partitioned?
  build_joinrel_partition_info(root, joinrel, outer_rel, inner_rel, sjinfo, restrictlist);
  // We build the join only once.
  // Add the relation to the PlannerInfo.
  add_join_rel(root, joinrel);
  // We might need EquivalenceClass members corresponding to the child join,
  // so that we can represent sort pathkeys for it.  As with children of
  // baserels, we shouldn't need this unless there are relevant eclass joins
  // (implying that a merge join might be possible) or pathkeys to sort by.
  if (joinrel.has_eclass_joins || has_useful_pathkeys(root, parent_joinrel)) {
    add_child_join_rel_equivalences(root, nappinfos, appinfos, parent_joinrel, joinrel);
  }
  return joinrel;
}

/**
 * min_join_parameterization
 *
 * Determine the minimum possible parameterization of a joinrel, that is, the
 * set of other rels it contains LATERAL references to.  We save this value in
 * the join's RelOptInfo.  This function is split out of build_join_rel()
 * because join_is_legal() needs the value to check a prospective join.
 */
export function min_join_parameterization(root: PlannerInfo, joinrelids: Bitmapset, outer_rel: RelOptInfo, inner_rel: RelOptInfo): Bitmapset {
  let result: Bitmapset = null;
  // Basically we just need the union of the inputs' lateral_relids, less
  // whatever is already in the join.
  //
  // It's not immediately obvious that this is a valid way to compute the
  // result, because it might seem that we're ignoring possible lateral refs
  // of PlaceHolderVars that are due to be computed at the join but not in
  // either input.  However, because create_lateral_join_info() already
  // charged all such PHV refs to each member baserel of the join, they'll
  // be accounted for already in the inputs' lateral_relids.  Likewise, we
  // do not need to worry about doing transitive closure here, because that
  // was already accounted for in the original baserel lateral_relids.
  result = bms_union(outer_rel.lateral_relids, inner_rel.lateral_relids);
  result = bms_del_members(result, joinrelids);
  return result;
}

/**
 * build_joinrel_tlist
 *   Builds a join relation's target list from an input relation.
 *   (This is invoked twice to handle the two input relations.)
 *
 * The join's targetlist includes all Vars of its member relations that
 * will still be needed above the join.  This subroutine adds all such
 * Vars from the specified input rel's tlist to the join rel's tlist.
 * Likewise for any PlaceHolderVars emitted by the input rel.
 *
 * We also compute the expected width of the join's output, making use
 * of data that was cached at the baserel level by set_rel_width().
 *
 * Pass can_null as true if the join is an outer join that can null Vars
 * from this input relation.  If so, we will (normally) add the join's relid
 * to the nulling bitmaps of Vars and PHVs bubbled up from the input.
 *
 * When forming an outer join's target list, special handling is needed in
 * case the outer join was commuted with another one per outer join identity 3
 * (see optimizer/README).  We must take steps to ensure that the output Vars
 * have the same nulling bitmaps that they would if the two joins had been
 * done in syntactic order; else they won't match Vars appearing higher in
 * the query tree.  An exception to the match-the-syntactic-order rule is
 * that when an outer join is pushed down into another one's RHS per identity
 * 3, we can't mark its Vars as nulled until the now-upper outer join is also
 * completed.  So we need to do three things:
 *
 * First, we add the outer join's relid to the nulling bitmap only if the
 * outer join has been completely performed and the Var or PHV actually
 * comes from within the syntactically nullable side(s) of the outer join.
 * This takes care of the possibility that we have transformed
 *   (A leftjoin B on (Pab)) leftjoin C on (Pbc)
 * to
 *   A leftjoin (B leftjoin C on (Pbc)) on (Pab)
 * Here the pushed-down B/C join cannot mark C columns as nulled yet,
 * while the now-upper A/B join must not mark C columns as nulled by itself.
 *
 * Second, perform the same operation for each SpecialJoinInfo listed in
 * pushed_down_joins (which, in this example, would be the B/C join when
 * we are at the now-upper A/B join).  This allows the now-upper join to
 * complete the marking of "C" Vars that now have fully valid values.
 *
 * Third, any relid in sjinfo->commute_above_r that is already part of
 * the joinrel is added to the nulling bitmaps of nullable Vars and PHVs.
 * This takes care of the reverse case where we implement
 *   A leftjoin (B leftjoin C on (Pbc)) on (Pab)
 * as
 *   (A leftjoin B on (Pab)) leftjoin C on (Pbc)
 * The C columns emitted by the B/C join need to be shown as nulled by both
 * the B/C and A/B joins, even though they've not physically traversed the
 * A/B join.
 */
export function build_joinrel_tlist(root: PlannerInfo, joinrel: RelOptInfo, input_rel: RelOptInfo, sjinfo: SpecialJoinInfo, pushed_down_joins: List, can_null: boolean): void {
  const relids: Bitmapset = joinrel.relids;
  let tuple_width: bigint = BigInt(joinrel.reltarget.width);
  let vars_: ListCell = null;
  let lc: ListCell = null;
  for (let vars__state = { l: input_rel.reltarget.exprs, i: 0 } as ForEachState; vars__state.l !== null && vars__state.i < vars__state.l.length ? (vars_ = ListCell.at(vars__state.l.elements, vars__state.i), 1) : (vars_ = null, 0); vars__state.i++) {
    let var_: Var = vars_.ptr_value;
    // For a PlaceHolderVar, we have to look up the PlaceHolderInfo.
    if ((var_ as any as Node).type === T_PlaceHolderVar) {
      let phv: PlaceHolderVar = var_ as any as PlaceHolderVar;
      const phinfo: PlaceHolderInfo = find_placeholder_info(root, phv);
      // Is it still needed above this joinrel?
      if (bms_nonempty_difference(phinfo.ph_needed, relids)) {
        // Yup, add it to the output.  If this join potentially nulls
        // this input, we have to update the PHV's phnullingrels,
        // which means making a copy.
        if (can_null) {
          phv = copyObjectImpl(phv);
          // See comments above to understand this logic
          if (sjinfo.ojrelid !== 0 && bms_is_member(sjinfo.ojrelid | 0, relids) && (bms_is_subset(phv.phrels, sjinfo.syn_righthand) || sjinfo.jointype === JOIN_FULL && bms_is_subset(phv.phrels, sjinfo.syn_lefthand))) {
            phv.phnullingrels = bms_add_member(phv.phnullingrels, sjinfo.ojrelid | 0);
          }
          for (let lc__state = { l: pushed_down_joins, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
            const othersj: SpecialJoinInfo = lc.ptr_value;
            if (bms_is_subset(phv.phrels, othersj.syn_righthand)) {
              phv.phnullingrels = bms_add_member(phv.phnullingrels, othersj.ojrelid | 0);
            }
          }
          phv.phnullingrels = bms_join(phv.phnullingrels, bms_intersect(sjinfo.commute_above_r, relids));
        }
        joinrel.reltarget.exprs = lappend(joinrel.reltarget.exprs, phv);
        // Bubbling up the precomputed result has cost zero
        tuple_width = BigInt.asIntN(64, tuple_width + BigInt(phinfo.ph_width));
      }
      continue;
    }
    // Otherwise, anything in a baserel or joinrel targetlist ought to be
    // a Var.  (More general cases can only appear in appendrel child
    // rels, which will never be seen here.)
    if ((var_ as any as Node).type !== T_Var) {
      throw elog(21, $c, 1337, 'build_joinrel_tlist')("unexpected node type in rel targetlist: %d", (var_ as any as Node).type | 0);
    }
    if (var_.varno === ROWID_VAR) {
      // UPDATE/DELETE/MERGE row identity vars are always needed
      const ridinfo: RowIdentityVarInfo = list_nth(root.row_identity_vars, var_.varattno - 1);
      // Update reltarget width estimate from RowIdentityVarInfo
      tuple_width = BigInt.asIntN(64, tuple_width + BigInt(ridinfo.rowidwidth));
    } else {
      let baserel: RelOptInfo = null;
      let ndx: number = 0;
      // Get the Var's original base rel
      baserel = find_base_rel(root, var_.varno);
      // Is it still needed above this joinrel?
      ndx = var_.varattno - baserel.min_attr;
      if (!bms_nonempty_difference(baserel.attr_needed[ndx], relids)) {
        continue;
      }
      // nope, skip it
      // Update reltarget width estimate from baserel's attr_widths
      tuple_width = BigInt.asIntN(64, tuple_width + BigInt(baserel.attr_widths[ndx]));
    }
    // Add the Var to the output.  If this join potentially nulls this
    // input, we have to update the Var's varnullingrels, which means
    // making a copy.  But note that we don't ever add nullingrel bits to
    // row identity Vars (cf. comments in setrefs.c).
    if (can_null && var_.varno !== ROWID_VAR) {
      var_ = copyObjectImpl(var_);
      // See comments above to understand this logic
      if (sjinfo.ojrelid !== 0 && bms_is_member(sjinfo.ojrelid | 0, relids) && (bms_is_member(var_.varno, sjinfo.syn_righthand) || sjinfo.jointype === JOIN_FULL && bms_is_member(var_.varno, sjinfo.syn_lefthand))) {
        var_.varnullingrels = bms_add_member(var_.varnullingrels, sjinfo.ojrelid | 0);
      }
      for (let lc__state = { l: pushed_down_joins, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const othersj: SpecialJoinInfo = lc.ptr_value;
        if (bms_is_member(var_.varno, othersj.syn_righthand)) {
          var_.varnullingrels = bms_add_member(var_.varnullingrels, othersj.ojrelid | 0);
        }
      }
      var_.varnullingrels = bms_join(var_.varnullingrels, bms_intersect(sjinfo.commute_above_r, relids));
    }
    joinrel.reltarget.exprs = lappend(joinrel.reltarget.exprs, var_);
    // Vars have cost zero, so no need to adjust reltarget->cost
  }
  joinrel.reltarget.width = clamp_width_est(tuple_width);
}

/**
 * build_joinrel_restrictlist
 * build_joinrel_joinlist
 *   These routines build lists of restriction and join clauses for a
 *   join relation from the joininfo lists of the relations it joins.
 *
 *   These routines are separate because the restriction list must be
 *   built afresh for each pair of input sub-relations we consider, whereas
 *   the join list need only be computed once for any join RelOptInfo.
 *   The join list is fully determined by the set of rels making up the
 *   joinrel, so we should get the same results (up to ordering) from any
 *   candidate pair of sub-relations.  But the restriction list is whatever
 *   is not handled in the sub-relations, so it depends on which
 *   sub-relations are considered.
 *
 *   If a join clause from an input relation refers to base+OJ rels still not
 *   present in the joinrel, then it is still a join clause for the joinrel;
 *   we put it into the joininfo list for the joinrel.  Otherwise,
 *   the clause is now a restrict clause for the joined relation, and we
 *   return it to the caller of build_joinrel_restrictlist() to be stored in
 *   join paths made from this pair of sub-relations.  (It will not need to
 *   be considered further up the join tree.)
 *
 *   In many cases we will find the same RestrictInfos in both input
 *   relations' joinlists, so be careful to eliminate duplicates.
 *   Pointer equality should be a sufficient test for dups, since all
 *   the various joinlist entries ultimately refer to RestrictInfos
 *   pushed into them by distribute_restrictinfo_to_rels().
 *
 * 'joinrel' is a join relation node
 * 'outer_rel' and 'inner_rel' are a pair of relations that can be joined
 *   to form joinrel.
 * 'sjinfo': join context info
 *
 * build_joinrel_restrictlist() returns a list of relevant restrictinfos,
 * whereas build_joinrel_joinlist() stores its results in the joinrel's
 * joininfo list.  One or the other must accept each given clause!
 *
 * NB: Formerly, we made deep(!) copies of each input RestrictInfo to pass
 * up to the join relation.  I believe this is no longer necessary, because
 * RestrictInfo nodes are no longer context-dependent.  Instead, just include
 * the original nodes in the lists made for the join relation.
 */
export function build_joinrel_restrictlist(root: PlannerInfo, joinrel: RelOptInfo, outer_rel: RelOptInfo, inner_rel: RelOptInfo, sjinfo: SpecialJoinInfo): List {
  let result: List = null;
  let both_input_relids: Bitmapset = null;
  both_input_relids = bms_union(outer_rel.relids, inner_rel.relids);
  // Collect all the clauses that syntactically belong at this level,
  // eliminating any duplicates (important since we will see many of the
  // same clauses arriving from both input relations).
  result = subbuild_joinrel_restrictlist(root, joinrel, outer_rel, both_input_relids, null);
  result = subbuild_joinrel_restrictlist(root, joinrel, inner_rel, both_input_relids, result);
  // Add on any clauses derived from EquivalenceClasses.  These cannot be
  // redundant with the clauses in the joininfo lists, so don't bother
  // checking.
  result = list_concat(result, generate_join_implied_equalities(root, joinrel.relids, outer_rel.relids, inner_rel, sjinfo));
  return result;
}

export function build_joinrel_joinlist(joinrel: RelOptInfo, outer_rel: RelOptInfo, inner_rel: RelOptInfo): void {
  let result: List = null;
  // Collect all the clauses that syntactically belong above this level,
  // eliminating any duplicates (important since we will see many of the
  // same clauses arriving from both input relations).
  result = subbuild_joinrel_joinlist(joinrel, outer_rel.joininfo, null);
  result = subbuild_joinrel_joinlist(joinrel, inner_rel.joininfo, result);
  joinrel.joininfo = result;
}

export function subbuild_joinrel_restrictlist(root: PlannerInfo, joinrel: RelOptInfo, input_rel: RelOptInfo, both_input_relids: Bitmapset, new_restrictlist: List): List {
  let l: ListCell = null;
  for (let l__state = { l: input_rel.joininfo, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rinfo: RestrictInfo = l.ptr_value;
    if (bms_is_subset(rinfo.required_relids, joinrel.relids)) {
      // This clause should become a restriction clause for the joinrel,
      // since it refers to no outside rels.  However, if it's a clone
      // clause then it might be too late to evaluate it, so we have to
      // check.  (If it is too late, just ignore the clause, taking it
      // on faith that another clone was or will be selected.)  Clone
      // clauses should always be outer-join clauses, so we compare
      // against both_input_relids.
      if (rinfo.has_clone || rinfo.is_clone) {
        if (!bms_is_subset(rinfo.required_relids, both_input_relids)) {
          continue;
        }
        if (bms_overlap(rinfo.incompatible_relids, both_input_relids)) {
          continue;
        }
      } else {
        // For non-clone clauses, we just Assert it's OK.  These might
        // be either join or filter clauses; if it's a join clause
        // then it should not refer to the current join's output.
        // (There is little point in checking incompatible_relids,
        // because it'll be NULL.)
      }
      // OK, so add it to the list, being careful to eliminate
      // duplicates.  (Since RestrictInfo nodes in different joinlists
      // will have been multiply-linked rather than copied, pointer
      // equality should be a sufficient test.)
      new_restrictlist = list_append_unique_ptr(new_restrictlist, rinfo);
    }
    // This clause is still a join clause at this level, so we ignore
    // it in this routine.
  }
  return new_restrictlist;
}

export function subbuild_joinrel_joinlist(joinrel: RelOptInfo, joininfo_list: List, new_joininfo: List): List {
  let l: ListCell = null;
  // Expected to be called only for join between parent relations.
  for (let l__state = { l: joininfo_list, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rinfo: RestrictInfo = l.ptr_value;
    if (bms_is_subset(rinfo.required_relids, joinrel.relids)) {
      // This clause becomes a restriction clause for the joinrel, since
      // it refers to no outside rels.  So we can ignore it in this
      // routine.
    } else {
      // This clause is still a join clause at this level, so add it to
      // the new joininfo list, being careful to eliminate duplicates.
      // (Since RestrictInfo nodes in different joinlists will have been
      // multiply-linked rather than copied, pointer equality should be
      // a sufficient test.)
      new_joininfo = list_append_unique_ptr(new_joininfo, rinfo);
    }
  }
  return new_joininfo;
}

/**
 * fetch_upper_rel
 *   Build a RelOptInfo describing some post-scan/join query processing,
 *   or return a pre-existing one if somebody already built it.
 *
 * An "upper" relation is identified by an UpperRelationKind and a Relids set.
 * The meaning of the Relids set is not specified here, and very likely will
 * vary for different relation kinds.
 *
 * Most of the fields in an upper-level RelOptInfo are not used and are not
 * set here (though makeNode should ensure they're zeroes).  We basically only
 * care about fields that are of interest to add_path() and set_cheapest().
 */
export function fetch_upper_rel(root: PlannerInfo, kind: UpperRelationKind, relids: Bitmapset): RelOptInfo {
  let upperrel: RelOptInfo = null;
  let lc: ListCell = null;
  // For the moment, our indexing data structure is just a List for each
  // relation kind.  If we ever get so many of one kind that this stops
  // working well, we can improve it.  No code outside this function should
  // assume anything about how to find a particular upperrel.
  // If we already made this upperrel for the query, return it
  for (let lc__state = { l: root.upper_rels[kind], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    upperrel = lc.ptr_value;
    if (bms_equal(upperrel.relids, relids)) {
      return upperrel;
    }
  }
  upperrel = makeNode(RelOptInfo, T_RelOptInfo);
  upperrel.reloptkind = RELOPT_UPPER_REL;
  upperrel.relids = bms_copy(relids);
  upperrel.pgs_mask = root.glob.default_pgs_mask;
  // cheap startup cost is interesting iff not all tuples to be retrieved
  upperrel.consider_startup = root.tuple_fraction > 0;
  upperrel.consider_param_startup = false;
  upperrel.consider_parallel = false; // might get changed later
  upperrel.reltarget = create_empty_pathtarget();
  upperrel.pathlist = null;
  upperrel.cheapest_startup_path = null;
  upperrel.cheapest_total_path = null;
  upperrel.cheapest_parameterized_paths = null;
  root.upper_rels[kind] = lappend(root.upper_rels[kind], upperrel);
  return upperrel;
}

/**
 * find_childrel_parents
 *   Compute the set of parent relids of an appendrel child rel.
 *
 * Since appendrels can be nested, a child could have multiple levels of
 * appendrel ancestors.  This function computes a Relids set of all the
 * parent relation IDs.
 */
export function find_childrel_parents(root: PlannerInfo, rel: RelOptInfo): Bitmapset {
  let result: Bitmapset = null;
  do {
    const appinfo: AppendRelInfo = root.append_rel_array[rel.relid];
    const prelid: Index = appinfo.parent_relid;
    result = bms_add_member(result, prelid | 0);
    // traverse up to the parent rel, loop if it's also a child rel
    rel = find_base_rel(root, prelid | 0);
  } while (rel.reloptkind === RELOPT_OTHER_MEMBER_REL);
  return result;
}

/**
 * get_baserel_parampathinfo
 *   Get the ParamPathInfo for a parameterized path for a base relation,
 *   constructing one if we don't have one already.
 *
 * This centralizes estimating the rowcounts for parameterized paths.
 * We need to cache those to be sure we use the same rowcount for all paths
 * of the same parameterization for a given rel.  This is also a convenient
 * place to determine which movable join clauses the parameterized path will
 * be responsible for evaluating.
 */
export function get_baserel_parampathinfo(root: PlannerInfo, baserel: RelOptInfo, required_outer: Bitmapset): ParamPathInfo {
  let ppi: ParamPathInfo = null;
  let joinrelids: Bitmapset = null;
  let pclauses: List = null;
  let eqclauses: List = null;
  let pserials: Bitmapset = null;
  let rows: number = 0;
  let lc: ListCell = null;
  // If rel has LATERAL refs, every path for it should account for them
  // Unparameterized paths have no ParamPathInfo
  if (required_outer === null) {
    return null;
  }
  // If we already have a PPI for this parameterization, just return it
  if (ppi = find_param_path_info(baserel, required_outer)) {
    return ppi;
  }
  // Identify all joinclauses that are movable to this base rel given this
  // parameterization.
  joinrelids = bms_union(baserel.relids, required_outer);
  pclauses = null;
  pserials = null;
  for (let lc__state = { l: baserel.joininfo, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rinfo: RestrictInfo = lc.ptr_value;
    if (!join_clause_is_movable_into(rinfo, baserel.relids, joinrelids)) {
      continue;
    }
    // If it's a clone clause, drop variants that are incompatible with an
    // outer join already computed below the point of evaluation; some
    // other variant is the right one to apply.
    //
    // Multiple variants can survive that test under one parameterization,
    // but only when they are parse-tree identical, which happens when a
    // commuting outer join nulls no Var actually referenced by the
    // clause.  (Otherwise, a variant's extra nullingrels put that outer
    // join into its clause_relids, so being movable here means the join
    // is part of the parameterization, and the lesser variant is rejected
    // above.)  Identical variants still differ in required_relids and
    // incompatible_relids, and join-level clause selection needs all of
    // them: each is the sole legal choice in some join order.  Here,
    // though, that distinction is not meaningful, since the same
    // ParamPathInfo serves every join order that can use the path, and an
    // identical variant is correct in any of them.  So enforce just the
    // first survivor, identifying later ones by matching rinfo_serial;
    // enforcing them too would waste execution effort and apply the
    // clause's selectivity multiple times.
    if (rinfo.has_clone || rinfo.is_clone) {
      if (bms_overlap(rinfo.incompatible_relids, joinrelids)) {
        continue;
      }
      if (bms_is_member(rinfo.rinfo_serial, pserials)) {
        continue;
      }
    }
    pclauses = lappend(pclauses, rinfo);
    pserials = bms_add_member(pserials, rinfo.rinfo_serial);
  }
  // Add in joinclauses generated by EquivalenceClasses, too, folding their
  // serial numbers into pserials.  (These clauses necessarily satisfy
  // join_clause_is_movable_into; but in assert-enabled builds, let's verify
  // that.)
  eqclauses = generate_join_implied_equalities(root, joinrelids, required_outer, baserel, null);
  for (let lc__state = { l: eqclauses, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rinfo: RestrictInfo = lc.ptr_value;
    pserials = bms_add_member(pserials, rinfo.rinfo_serial);
  }
  pclauses = list_concat(pclauses, eqclauses);
  // Estimate the number of rows returned by the parameterized scan
  rows = get_parameterized_baserel_size(root, baserel, pclauses);
  // And now we can build the ParamPathInfo
  ppi = makeNode(ParamPathInfo, T_ParamPathInfo);
  ppi.ppi_req_outer = required_outer;
  ppi.ppi_rows = rows;
  ppi.ppi_clauses = pclauses;
  ppi.ppi_serials = pserials;
  baserel.ppilist = lappend(baserel.ppilist, ppi);
  return ppi;
}

/**
 * get_joinrel_parampathinfo
 *   Get the ParamPathInfo for a parameterized path for a join relation,
 *   constructing one if we don't have one already.
 *
 * This centralizes estimating the rowcounts for parameterized paths.
 * We need to cache those to be sure we use the same rowcount for all paths
 * of the same parameterization for a given rel.  This is also a convenient
 * place to determine which movable join clauses the parameterized path will
 * be responsible for evaluating.
 *
 * outer_path and inner_path are a pair of input paths that can be used to
 * construct the join, and restrict_clauses is the list of regular join
 * clauses (including clauses derived from EquivalenceClasses) that must be
 * applied at the join node when using these inputs.
 *
 * Unlike the situation for base rels, the set of movable join clauses to be
 * enforced at a join varies with the selected pair of input paths, so we
 * must calculate that and pass it back, even if we already have a matching
 * ParamPathInfo.  We handle this by adding any clauses moved down to this
 * join to *restrict_clauses, which is an in/out parameter.  (The addition
 * is done in such a way as to not modify the passed-in List structure.)
 *
 * Note: when considering a nestloop join, the caller must have removed from
 * restrict_clauses any movable clauses that are themselves scheduled to be
 * pushed into the right-hand path.  We do not do that here since it's
 * unnecessary for other join types.
 */
export function get_joinrel_parampathinfo(root: PlannerInfo, joinrel: RelOptInfo, outer_path: Path, inner_path: Path, sjinfo: SpecialJoinInfo, required_outer: Bitmapset, restrict_clauses: Arr<List>): ParamPathInfo {
  let ppi: ParamPathInfo = null;
  let join_and_req: Bitmapset = null;
  let outer_and_req: Bitmapset = null;
  let inner_and_req: Bitmapset = null;
  let pclauses: List = null;
  let pserials: Bitmapset = null;
  let eclauses: List = null;
  let dropped_ecs: List = null;
  let rows: number = 0;
  let lc: ListCell = null;
  // If rel has LATERAL refs, every path for it should account for them
  // Unparameterized paths have no ParamPathInfo or extra join clauses
  if (required_outer === null) {
    return null;
  }
  // Identify all joinclauses that are movable to this join rel given this
  // parameterization.  These are the clauses that are movable into this
  // join, but not movable into either input path.  Treat an unparameterized
  // input path as not accepting parameterized clauses (because it won't,
  // per the shortcut exit above), even though the joinclause movement rules
  // might allow the same clauses to be moved into a parameterized path for
  // that rel.
  join_and_req = bms_union(joinrel.relids, required_outer);
  if (outer_path.param_info) {
    outer_and_req = bms_union(outer_path.parent.relids, outer_path.param_info ? outer_path.param_info.ppi_req_outer : null);
  } else {
    outer_and_req = null; // outer path does not accept parameters
  }
  if (inner_path.param_info) {
    inner_and_req = bms_union(inner_path.parent.relids, inner_path.param_info ? inner_path.param_info.ppi_req_outer : null);
  } else {
    inner_and_req = null; // inner path does not accept parameters
  }
  pclauses = null;
  pserials = null;
  for (let lc__state = { l: joinrel.joininfo, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rinfo: RestrictInfo = lc.ptr_value;
    if (!join_clause_is_movable_into(rinfo, joinrel.relids, join_and_req) || join_clause_is_movable_into(rinfo, outer_path.parent.relids, outer_and_req) || join_clause_is_movable_into(rinfo, inner_path.parent.relids, inner_and_req)) {
      continue;
    }
    // As above, apply only one variant of a clone clause
    if (rinfo.has_clone || rinfo.is_clone) {
      if (bms_overlap(rinfo.incompatible_relids, join_and_req)) {
        continue;
      }
      if (bms_is_member(rinfo.rinfo_serial, pserials)) {
        continue;
      }
    }
    pclauses = lappend(pclauses, rinfo);
    pserials = bms_add_member(pserials, rinfo.rinfo_serial);
  }
  // Consider joinclauses generated by EquivalenceClasses, too
  eclauses = generate_join_implied_equalities(root, join_and_req, required_outer, joinrel, null);
  // We only want ones that aren't movable to lower levels
  dropped_ecs = null;
  for (let lc__state = { l: eclauses, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rinfo: RestrictInfo = lc.ptr_value;
    if (join_clause_is_movable_into(rinfo, outer_path.parent.relids, outer_and_req)) {
      continue;
    }
    // drop if movable into LHS
    if (join_clause_is_movable_into(rinfo, inner_path.parent.relids, inner_and_req)) {
      // drop if movable into RHS, but remember EC for use below
      dropped_ecs = lappend(dropped_ecs, rinfo.left_ec);
      continue;
    }
    pclauses = lappend(pclauses, rinfo);
  }
  // EquivalenceClasses are harder to deal with than we could wish, because
  // of the fact that a given EC can generate different clauses depending on
  // context.  Suppose we have an EC {X.X, Y.Y, Z.Z} where X and Y are the
  // LHS and RHS of the current join and Z is in required_outer, and further
  // suppose that the inner_path is parameterized by both X and Z.  The code
  // above will have produced either Z.Z = X.X or Z.Z = Y.Y from that EC,
  // and in the latter case will have discarded it as being movable into the
  // RHS.  However, the EC machinery might have produced either Y.Y = X.X or
  // Y.Y = Z.Z as the EC enforcement clause within the inner_path; it will
  // not have produced both, and we can't readily tell from here which one
  // it did pick.  If we add no clause to this join, we'll end up with
  // insufficient enforcement of the EC; either Z.Z or X.X will fail to be
  // constrained to be equal to the other members of the EC.  (When we come
  // to join Z to this X/Y path, we will certainly drop whichever EC clause
  // is generated at that join, so this omission won't get fixed later.)
  //
  // To handle this, for each EC we discarded such a clause from, try to
  // generate a clause connecting the required_outer rels to the join's LHS
  // ("Z.Z = X.X" in the terms of the above example).  If successful, and if
  // the clause can't be moved to the LHS, add it to the current join's
  // restriction clauses.  (If an EC cannot generate such a clause then it
  // has nothing that needs to be enforced here, while if the clause can be
  // moved into the LHS then it should have been enforced within that path.)
  //
  // In cases where an EC needs to constrain EC members that are newly
  // computable at this join, it can emit clauses that it already returned
  // above and we accepted into pclauses.  Hence, do a final list-membership
  // check before accepting more clauses.  (Pointer comparison should be
  // enough to detect duplicates, since ECs cache derived clauses.)
  //
  // Note that we don't need similar processing for ECs whose clause was
  // considered to be movable into the LHS, because the LHS can't refer to
  // the RHS so there is no comparable ambiguity about what it might
  // actually be enforcing internally.
  if (dropped_ecs) {
    let real_outer_and_req: Bitmapset = null;
    real_outer_and_req = bms_union(outer_path.parent.relids, required_outer);
    eclauses = generate_join_implied_equalities_for_ecs(root, dropped_ecs, real_outer_and_req, required_outer, outer_path.parent);
    for (let lc__state = { l: eclauses, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const rinfo: RestrictInfo = lc.ptr_value;
      if (join_clause_is_movable_into(rinfo, outer_path.parent.relids, outer_and_req)) {
        continue;
      }
      // drop if movable into LHS
      if (list_member_ptr(pclauses, rinfo)) {
        continue;
      }
      // drop if already accepted
      pclauses = lappend(pclauses, rinfo);
    }
  }
  // Now, attach the identified moved-down clauses to the caller's
  // restrict_clauses list.  By using list_concat in this order, we leave
  // the original list structure of restrict_clauses undamaged.
  restrict_clauses[0] = list_concat(pclauses, restrict_clauses[0]);
  // If we already have a PPI for this parameterization, just return it
  if (ppi = find_param_path_info(joinrel, required_outer)) {
    return ppi;
  }
  // Estimate the number of rows returned by the parameterized join
  rows = get_parameterized_joinrel_size(root, joinrel, outer_path, inner_path, sjinfo, restrict_clauses[0]);
  // And now we can build the ParamPathInfo.  No point in saving the
  // input-pair-dependent clause list, though.
  //
  // Note: in GEQO mode, we'll be called in a temporary memory context, but
  // the joinrel structure is there too, so no problem.
  ppi = makeNode(ParamPathInfo, T_ParamPathInfo);
  ppi.ppi_req_outer = required_outer;
  ppi.ppi_rows = rows;
  ppi.ppi_clauses = null;
  ppi.ppi_serials = null;
  joinrel.ppilist = lappend(joinrel.ppilist, ppi);
  return ppi;
}

/**
 * get_appendrel_parampathinfo
 *   Get the ParamPathInfo for a parameterized path for an append relation.
 *
 * For an append relation, the rowcount estimate will just be the sum of
 * the estimates for its children.  However, we still need a ParamPathInfo
 * to flag the fact that the path requires parameters.  So this just creates
 * a suitable struct with zero ppi_rows (and no ppi_clauses either, since
 * the Append node isn't responsible for checking quals).
 */
export function get_appendrel_parampathinfo(appendrel: RelOptInfo, required_outer: Bitmapset): ParamPathInfo {
  let ppi: ParamPathInfo = null;
  // If rel has LATERAL refs, every path for it should account for them
  // Unparameterized paths have no ParamPathInfo
  if (required_outer === null) {
    return null;
  }
  // If we already have a PPI for this parameterization, just return it
  if (ppi = find_param_path_info(appendrel, required_outer)) {
    return ppi;
  }
  // Else build the ParamPathInfo
  ppi = makeNode(ParamPathInfo, T_ParamPathInfo);
  ppi.ppi_req_outer = required_outer;
  ppi.ppi_rows = 0;
  ppi.ppi_clauses = null;
  ppi.ppi_serials = null;
  appendrel.ppilist = lappend(appendrel.ppilist, ppi);
  return ppi;
}

/**
 * get_wrapper_parampathinfo
 *   Get the ParamPathInfo for a parameterized wrapper path.
 *
 * If a wrapper-type path, such as a MaterialPath, might be parameterized,
 * use this function to compute its param_info.  This is suitable only when
 * the wrapper path cannot add or remove any parameterization from its
 * subpath, which typically means that it evaluates no quals nor tlist
 * expressions.
 */
export function get_wrapper_parampathinfo(subpath: Path): ParamPathInfo {
  // Currently we just re-use the subpath's ParamPathInfo, if any.  The
  // ppi_req_outer value is correct given the assumption stated above, and
  // none of the other fields are required to be valid for a wrapper path.
  return subpath.param_info;
}

/**
 * Returns a ParamPathInfo for the parameterization given by required_outer, if
 * already available in the given rel. Returns NULL otherwise.
 */
export function find_param_path_info(rel: RelOptInfo, required_outer: Bitmapset): ParamPathInfo {
  let lc: ListCell = null;
  for (let lc__state = { l: rel.ppilist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ppi: ParamPathInfo = lc.ptr_value;
    if (bms_equal(ppi.ppi_req_outer, required_outer)) {
      return ppi;
    }
  }
  return null;
}

/**
 * get_param_path_clause_serials
 *   Given a parameterized Path, return the set of pushed-down clauses
 *   (identified by rinfo_serial numbers) enforced within the Path.
 *
 * Callers should use this in preference to fetching ppi_serials themselves.
 */
export function get_param_path_clause_serials(path: Path): Bitmapset {
  if (path.param_info === null) {
    return null; // not parameterized
  }
  switch ((path as any as Node).type) {
    case T_NestPath:
    case T_MergePath:
    case T_HashPath:
      {
        // For a join path, combine clauses enforced within either
        // input path with those enforced as joinrestrictinfo in this
        // path.  Note that joinrestrictinfo may include some
        // non-pushed-down clauses, but for current purposes it's okay
        // if we include those in the result.  (To be more careful, we
        // could check for clause_relids overlapping the path
        // parameterization, but it's not worth the cycles for now.)
        const jpath: JoinPath = path as any as JoinPath;
        let pserials: Bitmapset = null;
        let lc: ListCell = null;
        pserials = null;
        pserials = bms_add_members(pserials, get_param_path_clause_serials(jpath.outerjoinpath));
        pserials = bms_add_members(pserials, get_param_path_clause_serials(jpath.innerjoinpath));
        for (let lc__state = { l: jpath.joinrestrictinfo, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const rinfo: RestrictInfo = lc.ptr_value;
          pserials = bms_add_member(pserials, rinfo.rinfo_serial);
        }
        return pserials;
      }
    case T_AppendPath:
      {
        // For an appendrel, take the intersection of the sets of
        // clauses enforced in each input path.
        const apath: AppendPath = path as any as AppendPath;
        let pserials: Bitmapset = null;
        let lc: ListCell = null;
        pserials = null;
        for (let lc__state = { l: apath.subpaths, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const subpath: Path = lc.ptr_value;
          let subserials: Bitmapset = null;
          subserials = get_param_path_clause_serials(subpath);
          if (lc === list_head(apath.subpaths)) {
            pserials = bms_copy(subserials);
          } else {
            pserials = bms_int_members(pserials, subserials);
          }
          if (pserials === null) {
            break;
          }
          // no point in continuing
        }
        return pserials;
      }
    case T_MergeAppendPath:
      // We don't currently support parameterized MergeAppend paths, as
      // explained in the comments for generate_orderedappend_paths.
      return null;
    case T_GatherPath:
    case T_GatherMergePath:
      // Gather and GatherMerge paths are never parameterized, since we
      // don't generate parameterized partial paths (see
      // add_partial_path).
      return null;
    // A path that merely wraps another path enforces no clauses of
    // its own, so recurse through such paths.  We can't just use its
    // ppi_serials, as that is the same as the subpath's, and won't be
    // valid for join or append subpaths.  The set of path types
    // listed here should match the set for which pathnode.c uses
    // get_wrapper_parampathinfo().
    case T_MaterialPath:
      return get_param_path_clause_serials((path as any as MaterialPath).subpath);
    case T_MemoizePath:
      return get_param_path_clause_serials((path as any as MemoizePath).subpath);
    case T_ProjectionPath:
      return get_param_path_clause_serials((path as any as ProjectionPath).subpath);
    case T_SortPath:
      return get_param_path_clause_serials((path as any as SortPath).subpath);
    case T_IncrementalSortPath:
      return get_param_path_clause_serials((path as any as IncrementalSortPath).subpath);
    case T_UniquePath:
      return get_param_path_clause_serials((path as any as UniquePath).subpath);
    case T_AggPath:
      return get_param_path_clause_serials((path as any as AggPath).subpath);
    case T_GroupingSetsPath:
      return get_param_path_clause_serials((path as any as GroupingSetsPath).subpath);
    default:
      // Otherwise, it's a baserel path and we can use the
      // previously-computed set of serial numbers.
      return path.param_info.ppi_serials;
  }
}

/**
 * build_joinrel_partition_info
 *   Checks if the two relations being joined can use partitionwise join
 *   and if yes, initialize partitioning information of the resulting
 *   partitioned join relation.
 */
export function build_joinrel_partition_info(root: PlannerInfo, joinrel: RelOptInfo, outer_rel: RelOptInfo, inner_rel: RelOptInfo, sjinfo: SpecialJoinInfo, restrictlist: List): void {
  let part_scheme: PartitionSchemeData = null;
  // Nothing to do if partitionwise join technique is disabled.
  if ((joinrel.pgs_mask & 131072n) === 0n) {
    return;
  }
  // We can only consider this join as an input to further partitionwise
  // joins if (a) the input relations are partitioned and have
  // consider_partitionwise_join=true, (b) the partition schemes match, and
  // (c) we can identify an equi-join between the partition keys.  Note that
  // if it were possible for have_partkey_equi_join to return different
  // answers for the same joinrel depending on which join ordering we try
  // first, this logic would break.  That shouldn't happen, though, because
  // of the way the query planner deduces implied equalities and reorders
  // the joins.  Please see optimizer/README for details.
  if (outer_rel.part_scheme === null || inner_rel.part_scheme === null || !outer_rel.consider_partitionwise_join || !inner_rel.consider_partitionwise_join || outer_rel.part_scheme !== inner_rel.part_scheme || !have_partkey_equi_join(root, joinrel, outer_rel, inner_rel, sjinfo.jointype, restrictlist)) {
    return;
  }
  part_scheme = outer_rel.part_scheme;
  // This function will be called only once for each joinrel, hence it
  // should not have partitioning fields filled yet.
  // If the join relation is partitioned, it uses the same partitioning
  // scheme as the joining relations.
  //
  // Note: we calculate the partition bounds, number of partitions, and
  // child-join relations of the join relation in try_partitionwise_join().
  joinrel.part_scheme = part_scheme;
  set_joinrel_partition_key_exprs(joinrel, outer_rel, inner_rel, sjinfo.jointype);
  // Set the consider_partitionwise_join flag.
  joinrel.consider_partitionwise_join = true;
}

/**
 * have_partkey_equi_join
 *
 * Returns true if there exist equi-join conditions involving pairs
 * of matching partition keys of the relations being joined for all
 * partition keys.
 */
export function have_partkey_equi_join(root: PlannerInfo, joinrel: RelOptInfo, rel1: RelOptInfo, rel2: RelOptInfo, jointype: JoinType, restrictlist: List): boolean {
  const part_scheme: PartitionSchemeData = rel1.part_scheme;
  let num_equal_pks: number = 0;
  let lc: ListCell = null;
  // This function must only be called when the joined relations have same
  // partitioning scheme.
  const pk_known_equal = newArray(32, false);
  // We use a bool array to track which partkey columns are known equal
  fillAs(pk_known_equal, "bool", 0, 32);
  // ... as well as a count of how many are known equal
  num_equal_pks = 0;
  // First, look through the join's restriction clauses
  for (let lc__state = { l: restrictlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rinfo: RestrictInfo = lc.ptr_value;
    let opexpr: OpExpr = null;
    let expr1: Expr = null;
    let expr2: Expr = null;
    let strict_op: boolean = false;
    let ipk1: number = 0;
    let ipk2: number = 0;
    // If processing an outer join, only use its own join clauses.
    if ((1 << jointype & 174) !== 0 && (rinfo.is_pushed_down || !bms_is_subset(rinfo.required_relids, joinrel.relids))) {
      continue;
    }
    // Skip clauses which can not be used for a join.
    if (!rinfo.can_join) {
      continue;
    }
    // Skip clauses which are not equality conditions.
    if (rinfo.mergeopfamilies === null && rinfo.hashjoinoperator === 0) {
      continue;
    }
    // Should be OK to assume it's an OpExpr.
    opexpr = rinfo.clause as any as OpExpr;
    // Match the operands to the relation.
    if (bms_is_subset(rinfo.left_relids, rel1.relids) && bms_is_subset(rinfo.right_relids, rel2.relids)) {
      expr1 = list_nth_cell(opexpr.args, 0).ptr_value;
      expr2 = list_nth_cell(opexpr.args, 1).ptr_value;
    } else if (bms_is_subset(rinfo.left_relids, rel2.relids) && bms_is_subset(rinfo.right_relids, rel1.relids)) {
      expr1 = list_nth_cell(opexpr.args, 1).ptr_value;
      expr2 = list_nth_cell(opexpr.args, 0).ptr_value;
    } else {
      continue;
    }
    // Now we need to know whether the join operator is strict; see
    // comments in pathnodes.h.
    strict_op = op_strict(opexpr.opno);
    // Vars appearing in the relation's partition keys will not have any
    // varnullingrels, but those in expr1 and expr2 will if we're above
    // outer joins that could null the respective rels.  It's okay to
    // match anyway, if the join operator is strict.
    if (strict_op) {
      if (bms_overlap(rel1.relids, root.outer_join_rels)) {
        expr1 = remove_nulling_relids(expr1 as any as Node, root.outer_join_rels, null) as any as Expr;
      }
      if (bms_overlap(rel2.relids, root.outer_join_rels)) {
        expr2 = remove_nulling_relids(expr2 as any as Node, root.outer_join_rels, null) as any as Expr;
      }
    }
    // Only clauses referencing the partition keys are useful for
    // partitionwise join.
    ipk1 = match_expr_to_partition_keys(expr1, rel1, strict_op);
    if (ipk1 < 0) {
      continue;
    }
    ipk2 = match_expr_to_partition_keys(expr2, rel2, strict_op);
    if (ipk2 < 0) {
      continue;
    }
    // If the clause refers to keys at different ordinal positions, it can
    // not be used for partitionwise join.
    if (ipk1 !== ipk2) {
      continue;
    }
    // Ignore clause if we already proved these keys equal.
    if (pk_known_equal[ipk1]) {
      continue;
    }
    // Reject if the partition key collation differs from the clause's.
    if (rel1.part_scheme.partcollation[ipk1] !== opexpr.inputcollid) {
      return false;
    }
    // The clause allows partitionwise join only if it uses the same
    // operator family as that specified by the partition key.
    if (part_scheme.strategy === PARTITION_STRATEGY_HASH) {
      if (rinfo.hashjoinoperator === 0 || !op_in_opfamily(rinfo.hashjoinoperator, part_scheme.partopfamily[ipk1])) {
        continue;
      }
    } else if (!list_member_oid(rinfo.mergeopfamilies, part_scheme.partopfamily[ipk1])) {
      continue;
    }
    // Mark the partition key as having an equi-join clause.
    pk_known_equal[ipk1] = true;
    // We can stop examining clauses once we prove all keys equal.
    if (++num_equal_pks === part_scheme.partnatts) {
      return true;
    }
  }
  // Also check to see if any keys are known equal by equivclass.c.  In most
  // cases there would have been a join restriction clause generated from
  // any EC that had such knowledge, but there might be no such clause, or
  // it might happen to constrain other members of the ECs than the ones we
  // are looking for.
  for (let ipk: number = 0; ipk < part_scheme.partnatts; ipk++) {
    let btree_opfamily: Oid = 0;
    // Ignore if we already proved these keys equal.
    if (pk_known_equal[ipk]) {
      continue;
    }
    // We need a btree opfamily to ask equivclass.c about.  If the
    // partopfamily is a hash opfamily, look up its equality operator, and
    // select some btree opfamily that that operator is part of.  (Any
    // such opfamily should be good enough, since equivclass.c will track
    // multiple opfamilies as appropriate.)
    if (part_scheme.strategy === PARTITION_STRATEGY_HASH) {
      let eq_op: Oid = 0;
      let eq_opfamilies: List = null;
      eq_op = get_opfamily_member(part_scheme.partopfamily[ipk], part_scheme.partopcintype[ipk], part_scheme.partopcintype[ipk], HTEqualStrategyNumber);
      if (eq_op === 0) {
        break;
      }
      // we're not going to succeed
      eq_opfamilies = get_mergejoin_opfamilies(eq_op);
      if (eq_opfamilies === null) {
        break;
      }
      // we're not going to succeed
      btree_opfamily = list_nth_cell(eq_opfamilies, 0).oid_value;
    } else {
      btree_opfamily = part_scheme.partopfamily[ipk];
    }
    // We consider only non-nullable partition keys here; nullable ones
    // would not be treated as part of the same equivalence classes as
    // non-nullable ones.
    for (let lc__state = { l: rel1.partexprs[ipk], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const expr1: Node = lc.ptr_value;
      let lc2: ListCell = null;
      const partcoll1: Oid = rel1.part_scheme.partcollation[ipk];
      const exprcoll1: Oid = exprCollation(expr1);
      for (let lc2__state = { l: rel2.partexprs[ipk], i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        const expr2: Node = lc2.ptr_value;
        if (exprs_known_equal(root, expr1, expr2, btree_opfamily)) {
          // Ensure that the collation of the expression matches
          // that of the partition key. Checking just one collation
          // (partcoll1 and exprcoll1) suffices because partcoll1
          // and partcoll2, as well as exprcoll1 and exprcoll2,
          // should be identical. This holds because both rel1 and
          // rel2 use the same PartitionScheme and expr1 and expr2
          // are equal.
          if (partcoll1 === exprcoll1) {
            const partcoll2: Oid = rel2.part_scheme.partcollation[ipk];
            const exprcoll2: Oid = exprCollation(expr2);
            pk_known_equal[ipk] = true;
            break;
          }
        }
      }
      if (pk_known_equal[ipk]) {
        break;
      }
    }
    if (pk_known_equal[ipk]) {
      // We can stop examining keys once we prove all keys equal.
      if (++num_equal_pks === part_scheme.partnatts) {
        return true;
      }
    } else {
      break;
    }
    // no chance to succeed, give up
  }
  return false;
}

/**
 * match_expr_to_partition_keys
 *
 * Tries to match an expression to one of the nullable or non-nullable
 * partition keys of "rel".  Returns the matched key's ordinal position,
 * or -1 if the expression could not be matched to any of the keys.
 *
 * strict_op must be true if the expression will be compared with the
 * partition key using a strict operator.  This allows us to consider
 * nullable as well as nonnullable partition keys.
 */
export function match_expr_to_partition_keys(expr: Expr, rel: RelOptInfo, strict_op: boolean): number {
  let cnt: number = 0;
  // This function should be called only for partitioned relations.
  // Remove any relabel decorations.
  while ((expr as any as Node).type === T_RelabelType) {
    expr = (expr as any as RelabelType).arg;
  }
  for (cnt = 0; cnt < rel.part_scheme.partnatts; cnt++) {
    let lc: ListCell = null;
    // We can always match to the non-nullable partition keys.
    for (let lc__state = { l: rel.partexprs[cnt], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      if (equal(lc.ptr_value, expr)) {
        return cnt;
      }
    }
    if (!strict_op) {
      continue;
    }
    // If it's a strict join operator then a NULL partition key on one
    // side will not join to any partition key on the other side, and in
    // particular such a row can't join to a row from a different
    // partition on the other side.  So, it's okay to search the nullable
    // partition keys as well.
    for (let lc__state = { l: rel.nullable_partexprs[cnt], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      if (equal(lc.ptr_value, expr)) {
        return cnt;
      }
    }
  }
  return -1;
}

/**
 * set_joinrel_partition_key_exprs
 *   Initialize partition key expressions for a partitioned joinrel.
 */
export function set_joinrel_partition_key_exprs(joinrel: RelOptInfo, outer_rel: RelOptInfo, inner_rel: RelOptInfo, jointype: JoinType): void {
  const part_scheme: PartitionSchemeData = joinrel.part_scheme;
  const partnatts: number = part_scheme.partnatts;
  joinrel.partexprs = newArray(partnatts, null);
  joinrel.nullable_partexprs = newArray(partnatts, null);
  // The joinrel's partition expressions are the same as those of the input
  // rels, but we must properly classify them as nullable or not in the
  // joinrel's output.  (Also, we add some more partition expressions if
  // it's a FULL JOIN.)
  for (let cnt: number = 0; cnt < partnatts; cnt++) {
    // mark these const to enforce that we copy them properly
    const outer_expr: List = outer_rel.partexprs[cnt];
    const outer_null_expr: List = outer_rel.nullable_partexprs[cnt];
    const inner_expr: List = inner_rel.partexprs[cnt];
    const inner_null_expr: List = inner_rel.nullable_partexprs[cnt];
    let partexpr: List = null;
    let nullable_partexpr: List = null;
    let lc: ListCell = null;
    switch (jointype) {
      // A join relation resulting from an INNER join may be
      // regarded as partitioned by either of the inner and outer
      // relation keys.  For example, A INNER JOIN B ON A.a = B.b
      // can be regarded as partitioned on either A.a or B.b.  So we
      // add both keys to the joinrel's partexpr lists.  However,
      // anything that was already nullable still has to be treated
      // as nullable.
      case JOIN_INNER:
        partexpr = list_concat_copy(outer_expr, inner_expr);
        nullable_partexpr = list_concat_copy(outer_null_expr, inner_null_expr);
        break;
      // A join relation resulting from a SEMI or ANTI join may be
      // regarded as partitioned by the outer relation keys.  The
      // inner relation's keys are no longer interesting; since they
      // aren't visible in the join output, nothing could join to
      // them.
      case JOIN_SEMI:
      case JOIN_ANTI:
        partexpr = list_copy(outer_expr);
        nullable_partexpr = list_copy(outer_null_expr);
        break;
      // A join relation resulting from a LEFT OUTER JOIN likewise
      // may be regarded as partitioned on the (non-nullable) outer
      // relation keys.  The inner (nullable) relation keys are okay
      // as partition keys for further joins as long as they involve
      // strict join operators.
      case JOIN_LEFT:
        partexpr = list_copy(outer_expr);
        nullable_partexpr = list_concat_copy(inner_expr, outer_null_expr);
        nullable_partexpr = list_concat(nullable_partexpr, inner_null_expr);
        break;
      // For FULL OUTER JOINs, both relations are nullable, so the
      // resulting join relation may be regarded as partitioned on
      // either of inner and outer relation keys, but only for joins
      // that involve strict join operators.
      case JOIN_FULL:
        nullable_partexpr = list_concat_copy(outer_expr, inner_expr);
        nullable_partexpr = list_concat(nullable_partexpr, outer_null_expr);
        nullable_partexpr = list_concat(nullable_partexpr, inner_null_expr);
        // Also add CoalesceExprs corresponding to each possible
        // full-join output variable (that is, left side coalesced to
        // right side), so that we can match equijoin expressions
        // using those variables.  We really only need these for
        // columns merged by JOIN USING, and only with the pairs of
        // input items that correspond to the data structures that
        // parse analysis would build for such variables.  But it's
        // hard to tell which those are, so just make all the pairs.
        // Extra items in the nullable_partexprs list won't cause big
        // problems.  (It's possible that such items will get matched
        // to user-written COALESCEs, but it should still be valid to
        // partition on those, since they're going to be either the
        // partition column or NULL; it's the same argument as for
        // partitionwise nesting of any outer join.)  We assume no
        // type coercions are needed to make the coalesce expressions,
        // since columns of different types won't have gotten
        // classified as the same PartitionScheme.  Note that we
        // intentionally leave out the varnullingrels decoration that
        // would ordinarily appear on the Vars inside these
        // CoalesceExprs, because have_partkey_equi_join will strip
        // varnullingrels from the expressions it will compare to the
        // partexprs.
        for (let lc__state = { l: list_concat_copy(outer_expr, outer_null_expr), i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const larg: Node = lc.ptr_value;
          let lc2: ListCell = null;
          for (let lc2__state = { l: list_concat_copy(inner_expr, inner_null_expr), i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
            const rarg: Node = lc2.ptr_value;
            const c: CoalesceExpr = makeNode(CoalesceExpr, T_CoalesceExpr);
            c.coalescetype = exprType(larg);
            c.coalescecollid = exprCollation(larg);
            c.args = list_make2_impl(T_List, list_make_ptr_cell(larg), list_make_ptr_cell(rarg));
            c.location = -1;
            nullable_partexpr = lappend(nullable_partexpr, c);
          }
        }
        break;
      default:
        throw elog(21, $c, 2768, 'set_joinrel_partition_key_exprs')("unrecognized join type: %d", jointype | 0);
    }
    joinrel.partexprs[cnt] = partexpr;
    joinrel.nullable_partexprs[cnt] = nullable_partexpr;
  }
}

/**
 * build_child_join_reltarget
 *   Set up a child-join relation's reltarget from a parent-join relation.
 */
export function build_child_join_reltarget(root: PlannerInfo, parentrel: RelOptInfo, childrel: RelOptInfo, nappinfos: number, appinfos: Arr<AppendRelInfo>): void {
  // Build the targetlist
  childrel.reltarget.exprs = adjust_appendrel_attrs(root, parentrel.reltarget.exprs as any as Node, nappinfos, appinfos) as any as List;
  // Set the cost and width fields
  childrel.reltarget.cost.startup = parentrel.reltarget.cost.startup;
  childrel.reltarget.cost.per_tuple = parentrel.reltarget.cost.per_tuple;
  childrel.reltarget.width = parentrel.reltarget.width;
}

/**
 * create_rel_agg_info
 *   Create the RelAggInfo structure for the given relation if it can produce
 *   grouped paths.  The given relation is the non-grouped one which has the
 *   reltarget already constructed.
 *
 * calculate_grouped_rows: if true, calculate the estimated number of grouped
 * rows for the relation.  If false, skip the estimation to avoid unnecessary
 * planning overhead.
 */
export function create_rel_agg_info(root: PlannerInfo, rel: RelOptInfo, calculate_grouped_rows: boolean): RelAggInfo {
  let lc: ListCell = null;
  let result: RelAggInfo = null;
  let agg_input: PathTarget = null;
  let target: PathTarget = null;
  const group_clauses = [null] as Arr<List>;
  const group_exprs = [null] as Arr<List>;
  // The lists of aggregate expressions and grouping expressions should have
  // been constructed.
  // If this is a child rel, the grouped rel for its parent rel must have
  // been created if it can.  So we can just use parent's RelAggInfo if
  // there is one, with appropriate variable substitutions.
  if (rel.reloptkind === RELOPT_OTHER_MEMBER_REL || rel.reloptkind === RELOPT_OTHER_JOINREL || rel.reloptkind === RELOPT_OTHER_UPPER_REL) {
    let grouped_rel: RelOptInfo = null;
    let agg_info: RelAggInfo = null;
    grouped_rel = rel.top_parent.grouped_rel;
    if (grouped_rel === null) {
      return null;
    }
    // Must do multi-level transformation
    agg_info = adjust_appendrel_attrs_multilevel(root, grouped_rel.agg_info as any as Node, rel, rel.top_parent) as any as RelAggInfo;
    agg_info.apply_agg_at = null; // caller will change this later
    if (calculate_grouped_rows) {
      agg_info.grouped_rows = estimate_num_groups(root, agg_info.group_exprs, rel.rows, null, null);
      // The grouped paths for the given relation are considered useful
      // iff the average group size is no less than
      // min_eager_agg_group_size.
      agg_info.agg_useful = rel.rows / agg_info.grouped_rows >= min_eager_agg_group_size;
    }
    return agg_info;
  }
  // Check if it's possible to produce grouped paths for this relation.
  if (!eager_aggregation_possible_for_relation(root, rel)) {
    return null;
  }
  // Create targets for the grouped paths and for the input paths of the
  // grouped paths.
  target = create_empty_pathtarget();
  agg_input = create_empty_pathtarget();
  // ... and initialize these targets
  if (!init_grouping_targets(root, rel, target, agg_input, group_clauses, group_exprs)) {
    return null;
  }
  // Eager aggregation is not applicable if there are no available grouping
  // expressions.
  if (group_clauses[0] === null) {
    return null;
  }
  // Add aggregates to the grouping target
  for (let lc__state = { l: root.agg_clause_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ac_info: AggClauseInfo = lc.ptr_value;
    let aggref: Aggref = null;
    aggref = copyObjectImpl(ac_info.aggref);
    mark_partial_aggref(aggref, AGGSPLIT_INITIAL_SERIAL);
    add_column_to_pathtarget(target, aggref, 0);
  }
  // Set the estimated eval cost and output width for both targets
  set_pathtarget_cost_width(root, target);
  set_pathtarget_cost_width(root, agg_input);
  // build the RelAggInfo result
  result = makeNode(RelAggInfo, T_RelAggInfo);
  result.target = target;
  result.agg_input = agg_input;
  result.group_clauses = group_clauses[0];
  result.group_exprs = group_exprs[0];
  result.apply_agg_at = null; // caller will change this later
  if (calculate_grouped_rows) {
    result.grouped_rows = estimate_num_groups(root, result.group_exprs, rel.rows, null, null);
    // The grouped paths for the given relation are considered useful iff
    // the average group size is no less than min_eager_agg_group_size.
    result.agg_useful = rel.rows / result.grouped_rows >= min_eager_agg_group_size;
  }
  return result;
}

/**
 * eager_aggregation_possible_for_relation
 *     Check if it's possible to produce grouped paths for the given relation.
 */
export function eager_aggregation_possible_for_relation(root: PlannerInfo, rel: RelOptInfo): boolean {
  let lc: ListCell = null;
  let cur_relid: number = 0;
  // Check to see if the given relation is in the nullable side of an outer
  // join.  In this case, we cannot push a partial aggregation down to the
  // relation, because the NULL-extended rows produced by the outer join
  // would not be available when we perform the partial aggregation, while
  // with a non-eager-aggregation plan these rows are available for the
  // top-level aggregation.  Doing so may result in the rows being grouped
  // differently than expected, or produce incorrect values from the
  // aggregate functions.
  cur_relid = -1;
  while ((cur_relid = bms_next_member(rel.relids, cur_relid)) >= 0) {
    const baserel: RelOptInfo = find_base_rel_ignore_join(root, cur_relid);
    if (baserel === null) {
      continue;
    }
    // ignore outer joins in rel->relids
    if (!bms_is_subset(baserel.nulling_relids, rel.relids)) {
      return false;
    }
  }
  // Similarly, we cannot push a partial aggregation down to a relation on
  // the inner (RHS) side of a semi/anti join.  A semi/anti join does not
  // preserve its inner rows in the join output, so a partial aggregate
  // computed on the inner side would not survive the join and could not be
  // combined by the final aggregation.
  //
  // Note that the inner side of an anti join already carries nulling_relids
  // and so is handled by the outer-join check above.  The case this check
  // adds is a semi join, which has no relid.
  for (let lc__state = { l: root.join_info_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const sjinfo: SpecialJoinInfo = lc.ptr_value;
    if (sjinfo.jointype !== JOIN_SEMI && sjinfo.jointype !== JOIN_ANTI) {
      continue;
    }
    // rel includes inner-side rels of this join but not its outer side
    if (bms_overlap(rel.relids, sjinfo.min_righthand) && !bms_is_subset(sjinfo.min_lefthand, rel.relids)) {
      return false;
    }
  }
  // We cannot push a partial aggregation down below a join clause that
  // contains volatile functions, because the clause would then be evaluated
  // once per group rather than once per input row.
  for (let lc__state = { l: rel.joininfo, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rinfo: RestrictInfo = lc.ptr_value;
    if (contain_volatile_functions(rinfo as any as Node)) {
      return false;
    }
  }
  // For now we don't try to support PlaceHolderVars.
  for (let lc__state = { l: rel.reltarget.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Expr = lc.ptr_value;
    if ((expr as any as Node).type === T_PlaceHolderVar) {
      return false;
    }
  }
  // Caller should only pass base relations or joins.
  // Check if all aggregate expressions can be evaluated on this relation
  // level.
  for (let lc__state = { l: root.agg_clause_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ac_info: AggClauseInfo = lc.ptr_value;
    // Give up if any aggregate requires relations other than the current
    // one.  If the aggregate requires the current relation plus
    // additional relations, grouping the current relation could make some
    // input rows unavailable for the higher aggregate and may reduce the
    // number of input rows it receives.  If the aggregate does not
    // require the current relation at all, it should not be grouped, as
    // we do not support joining two grouped relations.
    if (!bms_is_subset(ac_info.agg_eval_at, rel.relids)) {
      return false;
    }
  }
  return true;
}

/**
 * init_grouping_targets
 *   Initialize the target for grouped paths (target) as well as the target
 *   for paths that generate input for the grouped paths (agg_input).
 *
 * We also construct the list of SortGroupClauses and the list of grouping
 * expressions for the partial aggregation, and return them in *group_clause
 * and *group_exprs.
 *
 * Return true if the targets could be initialized, false otherwise.
 */
export function init_grouping_targets(root: PlannerInfo, rel: RelOptInfo, target: PathTarget, agg_input: PathTarget, group_clauses: Arr<List>, group_exprs: Arr<List>): boolean {
  let lc: ListCell = null;
  let possibly_dependent: List = null;
  let maxSortGroupRef: Index = 0;
  // Identify the max sortgroupref
  maxSortGroupRef = 0;
  for (let lc__state = { l: root.processed_tlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ref: Index = lc.ptr_value.ressortgroupref;
    if (ref > maxSortGroupRef) {
      maxSortGroupRef = ref;
    }
  }
  // At this point, all Vars from this relation that are needed by upper
  // joins or are required in the final targetlist should already be present
  // in its reltarget.  Therefore, we can safely iterate over this
  // relation's reltarget->exprs to construct the PathTarget and grouping
  // clauses for the grouped paths.
  for (let lc__state = { l: rel.reltarget.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Expr = lc.ptr_value;
    let sortgroupref: Index = 0;
    // Given that PlaceHolderVar currently prevents us from doing eager
    // aggregation, the source target cannot contain anything more complex
    // than a Var.
    // Get the sortgroupref of the expr if it is found among, or can be
    // deduced from, the original grouping expressions.
    sortgroupref = get_expression_sortgroupref(root, expr);
    if (sortgroupref > 0) {
      let sgc: SortGroupClause = null;
      // Find the matching SortGroupClause
      sgc = get_sortgroupref_clause(sortgroupref, root.processed_groupClause);
      // If the target expression is to be used as a grouping key, it
      // should be emitted by the grouped paths that have been pushed
      // down to this relation level.
      add_column_to_pathtarget(target, expr, sortgroupref);
      // ... and it also should be emitted by the input paths.
      add_column_to_pathtarget(agg_input, expr, sortgroupref);
      // Record this SortGroupClause and grouping expression.  Note that
      // this SortGroupClause might have already been recorded.
      if (!list_member(group_clauses[0], sgc)) {
        group_clauses[0] = lappend(group_clauses[0], sgc);
        group_exprs[0] = lappend(group_exprs[0], expr);
      }
    } else if (is_var_needed_by_join(root, expr as any as Var, rel)) {
      // The expression is needed for an upper join but is neither in
      // the GROUP BY clause nor derivable from it using EC (otherwise,
      // it would have already been included in the targets above).  We
      // need to create a special SortGroupClause for this expression.
      //
      // It is important to include such expressions in the grouping
      // keys.  This is essential to ensure that an aggregated row from
      // the partial aggregation matches the other side of the join if
      // and only if each row in the partial group does.  This ensures
      // that all rows within the same partial group share the same
      // 'destiny', which is crucial for maintaining correctness.
      let sgc: SortGroupClause = null;
      let tce: TypeCacheEntry = null;
      let equalimageproc: Oid = 0;
      // But first, check if equality implies image equality for this
      // expression.  If not, we cannot use it as a grouping key.  See
      // comments in create_grouping_expr_infos().
      tce = lookup_type_cache(exprType(expr as any as Node), TYPECACHE_BTREE_OPFAMILY);
      if (tce.btree_opf === 0 || tce.btree_opintype === 0) {
        return false;
      }
      equalimageproc = get_opfamily_proc(tce.btree_opf, tce.btree_opintype, tce.btree_opintype, BTEQUALIMAGE_PROC);
      // If there is no BTEQUALIMAGE_PROC, eager aggregation is assumed
      // to be unsafe.  Otherwise, we call the procedure to check.  We
      // must be careful to pass the expression's actual collation,
      // rather than the data type's default collation, to ensure that
      // non-deterministic collations are correctly handled.
      if (equalimageproc === 0 || !DatumGetBool(OidFunctionCall1Coll(equalimageproc, exprCollation(expr as any as Node), ObjectIdGetDatum(tce.btree_opintype)))) {
        return false;
      }
      // Create the SortGroupClause.
      sgc = makeNode(SortGroupClause, T_SortGroupClause);
      // Initialize the SortGroupClause.
      sgc.tleSortGroupRef = ++maxSortGroupRef;
      get_sort_group_operators(exprType(expr as any as Node), false, true, false, sgc.sortop$, sgc.eqop$, null, sgc.hashable$);
      // This expression should be emitted by the grouped paths
      add_column_to_pathtarget(target, expr, sgc.tleSortGroupRef);
      // ... and it also should be emitted by the input paths.
      add_column_to_pathtarget(agg_input, expr, sgc.tleSortGroupRef);
      // Record this SortGroupClause and grouping expression
      group_clauses[0] = lappend(group_clauses[0], sgc);
      group_exprs[0] = lappend(group_exprs[0], expr);
    } else if (is_var_in_aggref_only(root, expr as any as Var)) {
      // The expression is referenced by an aggregate function pushed
      // down to this relation and does not appear elsewhere in the
      // targetlist or havingQual.  Add it to 'agg_input' but not to
      // 'target'.
      add_new_column_to_pathtarget(agg_input, expr);
    } else {
      // The expression may be functionally dependent on other
      // expressions in the target, but we cannot verify this until all
      // target expressions have been constructed.
      possibly_dependent = lappend(possibly_dependent, expr);
    }
  }
  // Now we can verify whether an expression is functionally dependent on
  // others.
  for (let lc__state = { l: possibly_dependent, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let tvar: Var = null;
    const deps = [null] as Arr<List>;
    let rte: RangeTblEntry = null;
    tvar = lc.ptr_value;
    rte = root.simple_rte_array[tvar.varno];
    if (check_functional_grouping(rte.relid, tvar.varno >>> 0, tvar.varlevelsup, target.exprs, deps)) {
      // The expression is functionally dependent on other target
      // expressions, so it can be included in the targets.  Since it
      // will not be used as a grouping key, a sortgroupref is not
      // needed for it.
      add_new_column_to_pathtarget(target, tvar);
      add_new_column_to_pathtarget(agg_input, tvar);
    } else {
      // We may arrive here with a grouping expression that is proven
      // redundant by EquivalenceClass processing, such as 't1.a' in the
      // query below.
      //
      // select max(t1.c) from t t1, t t2 where t1.a = 1 group by t1.a,
      // t1.b;
      //
      // For now we just give up in this case.
      return false;
    }
  }
  return true;
}

/**
 * is_var_in_aggref_only
 *   Check whether the given Var appears in aggregate expressions and not
 *   elsewhere in the targetlist or havingQual.
 */
export function is_var_in_aggref_only(root: PlannerInfo, var_: Var): boolean {
  let lc: ListCell = null;
  // Search the list of aggregate expressions for the Var.
  for (let lc__state = { l: root.agg_clause_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ac_info: AggClauseInfo = lc.ptr_value;
    let vars_: List = null;
    if (!bms_is_member(var_.varno, ac_info.agg_eval_at)) {
      continue;
    }
    vars_ = pull_var_clause(ac_info.aggref as any as Node, PVC_RECURSE_AGGREGATES | PVC_RECURSE_WINDOWFUNCS | PVC_RECURSE_PLACEHOLDERS);
    if (list_member(vars_, var_)) {
      list_free(vars_);
      break;
    }
    list_free(vars_);
  }
  return lc !== null && !list_member(root.tlist_vars, var_);
}

/**
 * is_var_needed_by_join
 *   Check if the given Var is needed by joins above the current rel.
 */
export function is_var_needed_by_join(root: PlannerInfo, var_: Var, rel: RelOptInfo): boolean {
  let relids: Bitmapset = null;
  let attno: number = 0;
  let baserel: RelOptInfo = null;
  // Note that when checking if the Var is needed by joins above, we want to
  // exclude cases where the Var is only needed in the final targetlist.  So
  // include "relation 0" in the check.
  relids = bms_copy(rel.relids);
  relids = bms_add_member(relids, 0);
  baserel = find_base_rel(root, var_.varno);
  attno = var_.varattno - baserel.min_attr;
  return bms_nonempty_difference(baserel.attr_needed[attno], relids);
}

/**
 * get_expression_sortgroupref
 *   Return the sortgroupref of the given "expr" if it is found among the
 *   original grouping expressions, or is known equal to any of the original
 *   grouping expressions due to equivalence relationships.  Return 0 if no
 *   match is found.
 */
export function get_expression_sortgroupref(root: PlannerInfo, expr: Expr): Index {
  let lc: ListCell = null;
  for (let lc__state = { l: root.group_expr_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ge_info: GroupingExprInfo = lc.ptr_value;
    let lc1: ListCell = null;
    if (equal(expr, ge_info.expr)) {
      return ge_info.sortgroupref;
    }
    if (ge_info.ec === null || !bms_is_member((expr as any as Var).varno, ge_info.ec.ec_relids)) {
      continue;
    }
    // The grouping operators can't be applied to a cross-type member
    if (exprType(expr as any as Node) !== exprType(ge_info.expr as any as Node)) {
      continue;
    }
    // Scan the EquivalenceClass, looking for a match to the given
    // expression.  We ignore child members here.
    for (let lc1__state = { l: ge_info.ec.ec_members, i: 0 } as ForEachState; lc1__state.l !== null && lc1__state.i < lc1__state.l.length ? (lc1 = ListCell.at(lc1__state.l.elements, lc1__state.i), 1) : (lc1 = null, 0); lc1__state.i++) {
      const em: EquivalenceMember = lc1.ptr_value;
      // Child members should not exist in ec_members
      if (equal(expr, em.em_expr)) {
        return ge_info.sortgroupref;
      }
    }
  }
  // no match is found
  return 0;
}

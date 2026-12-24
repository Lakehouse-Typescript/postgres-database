// joinpath.c
//   Routines to find all possible paths for processing a set of joins
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/path/joinpath.c
import { ExecMaterializesOutput } from '../../executor/execAmi.ts';
import { bms_add_member, bms_add_members, bms_del_members, bms_difference, bms_equal, bms_free, bms_is_member, bms_is_subset, bms_join, bms_membership, bms_nonempty_difference, bms_overlap } from '../../nodes/bitmapset.ts';
import { lappend, lappend_oid, lcons, list_concat, list_copy, list_delete_nth_cell, list_free, list_member, list_truncate } from '../../nodes/list.ts';
import { exprType, expression_tree_walker_impl } from '../../nodes/nodeFuncs.ts';
import { compute_semi_anti_join_factors, enable_parallel_hash, initial_cost_hashjoin, initial_cost_mergejoin, initial_cost_nestloop } from './costsize.ts';
import { canonicalize_ec_expression } from './equivclass.ts';
import { build_join_pathkeys, find_mergeclauses_for_outer_pathkeys, get_cheapest_parallel_safe_total_inner, get_cheapest_path_for_pathkeys, make_inner_pathkeys_for_merge, pathkeys_contained_in, pathkeys_count_contained_in, select_outer_pathkeys_for_merge, trim_mergeclauses_for_inner_pathkeys, update_mergeclause_eclasses } from './pathkeys.ts';
import { innerrel_is_unique } from '../plan/analyzejoins.ts';
import { contain_volatile_functions } from '../util/clauses.ts';
import { add_partial_path, add_partial_path_precheck, add_path, add_path_precheck, calc_nestloop_required_outer, calc_non_nestloop_required_outer, compare_path_costs, create_hashjoin_path, create_material_path, create_memoize_path, create_mergejoin_path, create_nestloop_path, path_is_reparameterizable_by_child } from '../util/pathnode.ts';
import { find_placeholder_info } from '../util/placeholder.ts';
import { get_param_path_clause_serials } from '../util/relnode.ts';
import { pull_varnos, pull_vars_of_level } from '../util/var.ts';
import { get_commutator } from '../../utils/cache/lsyscache.ts';
import { lookup_type_cache } from '../../utils/cache/typcache.ts';
import { BMS_MULTIPLE } from '../../../include/nodes/bitmapset.ts';
import { JOIN_ANTI, JOIN_FULL, JOIN_INNER, JOIN_LEFT, JOIN_RIGHT, JOIN_RIGHT_ANTI, JOIN_RIGHT_SEMI, JOIN_SEMI, JOIN_UNIQUE_INNER, JOIN_UNIQUE_OUTER, T_Const, T_OpExpr, T_Param, T_PlaceHolderVar, T_Var } from '../../../include/nodes/nodes.ts';
import { JoinCostWorkspace, JoinPathExtraData, PGS_CONSIDER_NONPARTIAL, PGS_FOREIGNJOIN, PGS_HASHJOIN, PGS_MERGEJOIN_ANY, PGS_NESTLOOP_MATERIALIZE, PGS_NESTLOOP_MEMOIZE, PGS_NESTLOOP_PLAIN, RELOPT_OTHER_JOINREL, STARTUP_COST, TOTAL_COST } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_head, list_length, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { PARAM_EXEC } from '../../../include/nodes/primnodes.ts';
import { clause_sides_match_join } from '../../../include/optimizer/restrictinfo.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { TYPECACHE_EQ_OPR, TYPECACHE_HASH_PROC } from '../../../include/utils/typcache.ts';
import { Arr, intPtr } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { JoinType, Node } from '../../../include/nodes/nodes.ts';
import type { ParamPathInfo, Path, PathKey, PlaceHolderInfo, PlaceHolderVar, PlannerInfo, PlannerParamItem, RelOptInfo, RestrictInfo, SpecialJoinInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Expr, OpExpr, Param, Var } from '../../../include/nodes/primnodes.ts';
import type { join_path_setup_hook_type, set_join_pathlist_hook_type } from '../../../include/optimizer/paths.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';

/** For error reports. */
const $c = 'joinpath.c';

// Hooks for plugins to get control in add_paths_to_joinrel()
export let set_join_pathlist_hook: set_join_pathlist_hook_type = null;
export function set_set_join_pathlist_hook(v: set_join_pathlist_hook_type): set_join_pathlist_hook_type { return (set_join_pathlist_hook = v); }

export let join_path_setup_hook: join_path_setup_hook_type = null;
export function set_join_path_setup_hook(v: join_path_setup_hook_type): join_path_setup_hook_type { return (join_path_setup_hook = v); }

// Paths parameterized by a parent rel can be considered to be parameterized
// by any of its children, when we are performing partitionwise joins.  These
// macros simplify checking for such cases.  Beware multiple eval of args.

/**
 * add_paths_to_joinrel
 *   Given a join relation and two component rels from which it can be made,
 *   consider all possible paths that use the two component rels as outer
 *   and inner rel respectively.  Add these paths to the join rel's pathlist
 *   if they survive comparison with other paths (and remove any existing
 *   paths that are dominated by these paths).
 *
 * Modifies the pathlist field of the joinrel node to contain the best
 * paths found so far.
 *
 * jointype is not necessarily the same as sjinfo->jointype; it might be
 * "flipped around" if we are considering joining the rels in the opposite
 * direction from what's indicated in sjinfo.
 *
 * Also, this routine accepts the special JoinTypes JOIN_UNIQUE_OUTER and
 * JOIN_UNIQUE_INNER to indicate that the outer or inner relation has been
 * unique-ified and a regular inner join should then be applied.  These values
 * are not allowed to propagate outside this routine, however.  Path cost
 * estimation code, as well as match_unsorted_outer, may need to recognize that
 * it's dealing with such a case --- the combination of nominal jointype INNER
 * with sjinfo->jointype == JOIN_SEMI indicates that.
 */
export function add_paths_to_joinrel(root: PlannerInfo, joinrel: RelOptInfo, outerrel: RelOptInfo, innerrel: RelOptInfo, jointype: JoinType, sjinfo: SpecialJoinInfo, restrictlist: List): void {
  const save_jointype: JoinType = jointype;
  const mergejoin_allowed = [true];
  let lc: ListCell = null;
  let joinrelids: Bitmapset = null;
  // PlannerInfo doesn't contain the SpecialJoinInfos created for joins
  // between child relations, even if there is a SpecialJoinInfo node for
  // the join between the topmost parents. So, while calculating Relids set
  // representing the restriction, consider relids of topmost parent of
  // partitions.
  if (joinrel.reloptkind === RELOPT_OTHER_JOINREL) {
    joinrelids = joinrel.top_parent_relids;
  } else {
    joinrelids = joinrel.relids;
  }
  const extra = new JoinPathExtraData();
  extra.restrictlist = restrictlist;
  extra.mergeclause_list = null;
  extra.sjinfo = sjinfo;
  extra.param_source_rels = null;
  extra.pgs_mask = joinrel.pgs_mask;
  extra.ojrelids = null;
  // Give extensions a chance to take control. In particular, an extension
  // might want to modify extra.pgs_mask. It's possible to override pgs_mask
  // on a query-wide basis using join_search_hook, or for a particular
  // relation using joinrel_setup_hook, but extensions that want to provide
  // different advice for the same joinrel based on the choice of innerrel
  // and outerrel will need to use this hook.
  //
  // A very simple way for an extension to use this hook is to set
  // extra.pgs_mask &= ~PGS_JOIN_ANY, if it simply doesn't want any of the
  // paths generated by this call to add_paths_to_joinrel() to be selected.
  // An extension could use this technique to constrain the join order,
  // since it could thereby arrange to reject all paths from join orders
  // that it does not like. An extension can also selectively clear bits
  // from extra.pgs_mask to rule out specific techniques for specific joins,
  // or could even set additional bits to re-allow methods disabled at some
  // higher level.
  //
  // NB: Below this point, this function should be careful to reference
  // extra.pgs_mask rather than rel->pgs_mask to avoid disregarding any
  // changes made by the hook we're about to call.
  if (join_path_setup_hook) {
    join_path_setup_hook(root, joinrel, outerrel, innerrel, jointype, extra);
  }
  // See if the inner relation is provably unique for this outer rel.
  //
  // We have some special cases: for JOIN_SEMI, it doesn't matter since the
  // executor can make the equivalent optimization anyway.  It also doesn't
  // help enable use of Memoize, since a semijoin with a provably unique
  // inner side should have been reduced to an inner join in that case.
  // Therefore, we need not expend planner cycles on proofs.  (For
  // JOIN_ANTI, although it doesn't help the executor for the same reason,
  // it can benefit Memoize paths.)  For JOIN_UNIQUE_INNER, we must be
  // considering a semijoin whose inner side is not provably unique (else
  // reduce_unique_semijoins would've simplified it), so there's no point in
  // calling innerrel_is_unique.  However, if the LHS covers all of the
  // semijoin's min_lefthand, then it's appropriate to set inner_unique
  // because the unique relation produced by create_unique_paths will be
  // unique relative to the LHS.  (If we have an LHS that's only part of the
  // min_lefthand, that is *not* true.)  For JOIN_UNIQUE_OUTER, pass
  // JOIN_INNER to avoid letting that value escape this module.
  switch (jointype) {
    case JOIN_SEMI:
      extra.inner_unique = false; // well, unproven
      break;
    case JOIN_UNIQUE_INNER:
      extra.inner_unique = bms_is_subset(sjinfo.min_lefthand, outerrel.relids);
      break;
    case JOIN_UNIQUE_OUTER:
      extra.inner_unique = innerrel_is_unique(root, joinrel.relids, outerrel.relids, innerrel, JOIN_INNER, restrictlist, false);
      break;
    default:
      extra.inner_unique = innerrel_is_unique(root, joinrel.relids, outerrel.relids, innerrel, jointype, restrictlist, false);
      break;
  }
  // If the outer or inner relation has been unique-ified, handle as a plain
  // inner join.
  if (jointype === JOIN_UNIQUE_OUTER || jointype === JOIN_UNIQUE_INNER) {
    jointype = JOIN_INNER;
  }
  // Find potential mergejoin clauses.  We can skip this if we are not
  // interested in doing a mergejoin.  However, mergejoin may be our only
  // way of implementing a full outer join, so in that case we don't care
  // whether mergejoins are disabled.
  if ((extra.pgs_mask & 192n) !== 0n || jointype === JOIN_FULL) {
    extra.mergeclause_list = select_mergejoin_clauses(root, joinrel, outerrel, innerrel, restrictlist, jointype, mergejoin_allowed);
  }
  // If it's SEMI, ANTI, or inner_unique join, compute correction factors
  // for cost estimation.  These will be the same for all paths.
  if (jointype === JOIN_SEMI || jointype === JOIN_ANTI || extra.inner_unique) {
    compute_semi_anti_join_factors(root, joinrel, outerrel, innerrel, jointype, sjinfo, restrictlist, extra.semifactors);
  }
  // Decide whether it's sensible to generate parameterized paths for this
  // joinrel, and if so, which relations such paths should require.  There
  // is usually no need to create a parameterized result path unless there
  // is a join order restriction that prevents joining one of our input rels
  // directly to the parameter source rel instead of joining to the other
  // input rel.  (But see allow_star_schema_join().)  This restriction
  // reduces the number of parameterized paths we have to deal with at
  // higher join levels, without compromising the quality of the resulting
  // plan.  We express the restriction as a Relids set that must overlap the
  // parameterization of any proposed join path.  Note: param_source_rels
  // should contain only baserels, not OJ relids, so starting from
  // all_baserels not all_query_rels is correct.
  for (let lc__state = { l: root.join_info_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const sjinfo2: SpecialJoinInfo = lc.ptr_value;
    // SJ is relevant to this join if we have some part of its RHS
    // (possibly not all of it), and haven't yet joined to its LHS.  (This
    // test is pretty simplistic, but should be sufficient considering the
    // join has already been proven legal.)  If the SJ is relevant, it
    // presents constraints for joining to anything not in its RHS.
    if (bms_overlap(joinrelids, sjinfo2.min_righthand) && !bms_overlap(joinrelids, sjinfo2.min_lefthand)) {
      extra.param_source_rels = bms_join(extra.param_source_rels, bms_difference(root.all_baserels, sjinfo2.min_righthand));
    }
    // full joins constrain both sides symmetrically
    if (sjinfo2.jointype === JOIN_FULL && bms_overlap(joinrelids, sjinfo2.min_lefthand) && !bms_overlap(joinrelids, sjinfo2.min_righthand)) {
      extra.param_source_rels = bms_join(extra.param_source_rels, bms_difference(root.all_baserels, sjinfo2.min_lefthand));
    }
  }
  // However, when a LATERAL subquery is involved, there will simply not be
  // any paths for the joinrel that aren't parameterized by whatever the
  // subquery is parameterized by, unless its parameterization is resolved
  // within the joinrel.  So we might as well allow additional dependencies
  // on whatever residual lateral dependencies the joinrel will have.
  extra.param_source_rels = bms_add_members(extra.param_source_rels, joinrel.lateral_relids);
  // Identify the outer joins computed at this join, since it'd be
  // nonsensical to use an input path that is parameterized by any of them
  // (see try_nestloop_path).
  //
  // Besides sjinfo's own OJ, this includes any pushed-down OJs that are
  // completed at this join per outer-join identity 3; those are the members
  // of the joinrel's relids that are in neither input rel. (We add
  // sjinfo->ojrelid explicitly because it won't be in the joinrel's relids
  // if this join has itself been pushed down into the RHS of a lower outer
  // join.)
  //
  // If sjinfo has no ojrelid, then no outer joins can be computed here; see
  // add_outer_joins_to_relids.
  if (sjinfo.ojrelid !== 0) {
    extra.ojrelids = bms_difference(joinrel.relids, outerrel.relids);
    extra.ojrelids = bms_del_members(extra.ojrelids, innerrel.relids);
    extra.ojrelids = bms_add_member(extra.ojrelids, sjinfo.ojrelid | 0);
  }
  // 1. Consider mergejoin paths where both relations must be explicitly
  // sorted.  Skip this if we can't mergejoin.
  if (mergejoin_allowed[0]) {
    sort_inner_and_outer(root, joinrel, outerrel, innerrel, jointype, extra);
  }
  // 2. Consider paths where the outer relation need not be explicitly
  // sorted. This includes both nestloops and mergejoins where the outer
  // path is already ordered.  Again, skip this if we can't mergejoin.
  // (That's okay because we know that nestloop can't handle
  // right/right-anti/right-semi/full joins at all, so it wouldn't work in
  // the prohibited cases either.)
  if (mergejoin_allowed[0]) {
    match_unsorted_outer(root, joinrel, outerrel, innerrel, jointype, extra);
  }
  // 4. Consider paths where both outer and inner relations must be hashed
  // before being joined.  As above, when it's a full join, we must try this
  // even when the path type is disabled, because it may be our only option.
  if ((extra.pgs_mask & 2048n) !== 0n || jointype === JOIN_FULL) {
    hash_inner_and_outer(root, joinrel, outerrel, innerrel, jointype, extra);
  }
  // 5. If inner and outer relations are foreign tables (or joins) belonging
  // to the same server and assigned to the same user to check access
  // permissions as, give the FDW a chance to push down joins.
  if ((extra.pgs_mask & 32n) !== 0n && joinrel.fdwroutine !== null && joinrel.fdwroutine.GetForeignJoinPaths !== null) {
    joinrel.fdwroutine.GetForeignJoinPaths(root, joinrel, outerrel, innerrel, save_jointype, extra);
  }
  // 6. Finally, give extensions a chance to manipulate the path list.  They
  // could add new paths (such as CustomPaths) by calling add_path(), or
  // add_partial_path() if parallel aware.
  //
  // In theory, extensions could also use this hook to delete or modify
  // paths added by the core code, but in practice this is difficult to make
  // work, since it's too late to get back any paths that have already been
  // discarded by add_path() or add_partial_path(). If you're trying to
  // suppress paths, consider using join_path_setup_hook instead.
  if (set_join_pathlist_hook) {
    set_join_pathlist_hook(root, joinrel, outerrel, innerrel, save_jointype, extra);
  }
}

/**
 * We override the param_source_rels heuristic to accept nestloop paths in
 * which the outer rel satisfies some but not all of the inner path's
 * parameterization.  This is necessary to get good plans for star-schema
 * scenarios, in which a parameterized path for a large table may require
 * parameters from multiple small tables that will not get joined directly to
 * each other.  We can handle that by stacking nestloops that have the small
 * tables on the outside; but this breaks the rule the param_source_rels
 * heuristic is based on, namely that parameters should not be passed down
 * across joins unless there's a join-order-constraint-based reason to do so.
 * So we ignore the param_source_rels restriction when this case applies.
 *
 * allow_star_schema_join() returns true if the param_source_rels restriction
 * should be overridden, ie, it's okay to perform this join.
 */
export function allow_star_schema_join(root: PlannerInfo, outerrelids: Bitmapset, inner_paramrels: Bitmapset): boolean {
  // It's a star-schema case if the outer rel provides some but not all of
  // the inner rel's parameterization.
  return bms_overlap(inner_paramrels, outerrelids) && bms_nonempty_difference(inner_paramrels, outerrelids);
}

// If the parameterization is only partly satisfied by the outer rel,
// the unsatisfied part can't include any outer-join relids that could
// null rels of the satisfied part.  That would imply that we're trying
// to use a clause involving a Var with nonempty varnullingrels at
// a join level where that value isn't yet computable.
//
// In practice, this test never finds a problem because earlier join order
// restrictions prevent us from attempting a join that would cause a problem.
// (That's unsurprising, because the code worked before we ever added
// outer-join relids to expression relids.)  It still seems worth checking
// as a backstop, but we only do so in assert-enabled builds.

// USE_ASSERT_CHECKING

/**
 * paraminfo_get_equal_hashops
 *   Determine if the clauses in param_info and innerrel's lateral vars
 *   can be hashed.
 *   Returns true if hashing is possible, otherwise false.
 *
 * Additionally, on success we collect the outer expressions and the
 * appropriate equality operators for each hashable parameter to innerrel.
 * These are returned in parallel lists in *param_exprs and *operators.
 * We also set *binary_mode to indicate whether strict binary matching is
 * required.
 */
export function paraminfo_get_equal_hashops(root: PlannerInfo, param_info: ParamPathInfo, outerrel: RelOptInfo, innerrel: RelOptInfo, ph_lateral_vars: List, param_exprs: Arr<List>, operators: Arr<List>, binary_mode: Arr<boolean>): boolean {
  let lateral_vars: List = null;
  const params = [null] as Arr<List>;
  let outer_paramids: Bitmapset = null;
  let proot: PlannerInfo = null;
  let lc: ListCell = null;
  param_exprs[0] = null;
  operators[0] = null;
  binary_mode[0] = false;
  // Add join clauses from param_info to the hash key
  if (param_info !== null) {
    const clauses: List = param_info.ppi_clauses;
    for (let lc__state = { l: clauses, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const rinfo: RestrictInfo = lc.ptr_value;
      let opexpr: OpExpr = null;
      let expr: Node = null;
      let hasheqoperator: Oid = 0;
      opexpr = rinfo.clause as any as OpExpr;
      // Bail if the rinfo is not compatible.  We need a join OpExpr
      // with 2 args.
      if ((opexpr as any as Node).type !== T_OpExpr || list_length(opexpr.args) !== 2 || !clause_sides_match_join(rinfo, outerrel.relids, innerrel.relids)) {
        list_free(operators[0]);
        list_free(param_exprs[0]);
        return false;
      }
      if (rinfo.outer_is_left) {
        expr = list_nth_cell(opexpr.args, 0).ptr_value;
        hasheqoperator = rinfo.left_hasheqoperator;
      } else {
        expr = list_nth_cell(opexpr.args, 1).ptr_value;
        hasheqoperator = rinfo.right_hasheqoperator;
      }
      // can't do memoize if we can't hash the outer type
      if (hasheqoperator === 0) {
        list_free(operators[0]);
        list_free(param_exprs[0]);
        return false;
      }
      // Ensure we use the clause's input collation so that cache
      // lookups are performed using that collation rather than the
      // expr's collation.  This is not required for binary mode, which
      // compares keys bit-by-bit, but we don't yet know which mode
      // we'll end up in.
      expr = canonicalize_ec_expression(expr as any as Expr, exprType(expr), opexpr.inputcollid) as any as Node;
      // 'expr' may already exist as a parameter from a previous item in
      // ppi_clauses.  No need to include it again, however we'd better
      // ensure we do switch into binary mode if required.  See below.
      if (!list_member(param_exprs[0], expr)) {
        operators[0] = lappend_oid(operators[0], hasheqoperator);
        param_exprs[0] = lappend(param_exprs[0], expr);
      }
      // When the join operator is not hashable then it's possible that
      // the operator will be able to distinguish something that the
      // hash equality operator could not. For example with floating
      // point types -0.0 and +0.0 are classed as equal by the hash
      // function and equality function, but some other operator may be
      // able to tell those values apart.  This means that we must put
      // memoize into binary comparison mode so that it does bit-by-bit
      // comparisons rather than a "logical" comparison as it would
      // using the hash equality operator.
      if (rinfo.hashjoinoperator === 0) {
        binary_mode[0] = true;
      }
    }
  }
  // Now add any lateral vars to the cache key too
  lateral_vars = list_concat(ph_lateral_vars, innerrel.lateral_vars);
  for (let lc__state = { l: lateral_vars, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Node = lc.ptr_value;
    // Reject if there are any volatile functions in lateral vars
    if (contain_volatile_functions(expr)) {
      list_free(operators[0]);
      list_free(param_exprs[0]);
      return false;
    }
    if (!memoize_add_cache_key(expr, param_exprs, operators, binary_mode)) {
      list_free(operators[0]);
      list_free(param_exprs[0]);
      return false;
    }
  }
  // A Param buried inside a larger cache key expression isn't determined by
  // the key's value, so create_memoize_plan() arranges for the cache to be
  // purged whenever it changes, which commonly happens on every rescan of
  // the enclosing plan.  We're better off making a cache key of the Param
  // by itself so that the cached results survive.  This is only an
  // optimization, so we needn't refuse to memoize when one isn't hashable.
  //
  // Only Params supplied by an outer query level are safe to evaluate as
  // cache keys.  Others, such as the output Params of initPlans and
  // SubPlans, may not have a value yet.  Outer query levels list the Params
  // they supply in their plan_params.
  if (root.glob.paramExecTypes === null) {
    return true; // no PARAM_EXEC Params at all
  }
  outer_paramids = null;
  for (proot = root.parent_root; proot !== null; proot = proot.parent_root) {
    for (let lc__state = { l: proot.plan_params, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const pitem: PlannerParamItem = lc.ptr_value;
      outer_paramids = bms_add_member(outer_paramids, pitem.paramId);
    }
  }
  // Nothing to do if no outer level supplies any Params
  if (outer_paramids === null) {
    return true;
  }
  params[0] = null;
  pull_exec_params_walker(param_exprs[0] as any as Node, params);
  for (let lc__state = { l: params[0], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const param: Param = lc.ptr_value;
    if (bms_is_member(param.paramid, outer_paramids)) {
      memoize_add_cache_key(param as any as Node, param_exprs, operators, binary_mode);
    }
  }
  // We're okay to use memoize
  return true;
}

/**
 * memoize_add_cache_key
 *   Add 'expr' to the Memoize cache keys collected in *param_exprs and
 *   *operators, unless it's a cache key already.
 *
 * Returns false if 'expr' has a type which Memoize can't hash.  It's up to the
 * caller to decide whether that's fatal.
 */
export function memoize_add_cache_key(expr: Node, param_exprs: Arr<List>, operators: Arr<List>, binary_mode: Arr<boolean>): boolean {
  // 'expr' may already have been added as a cache key, in which case it has
  // been through the checks below already.
  if (!list_member(param_exprs[0], expr)) {
    let typentry: TypeCacheEntry = null;
    typentry = lookup_type_cache(exprType(expr), TYPECACHE_HASH_PROC | TYPECACHE_EQ_OPR);
    // can't use memoize without a valid hash proc and equals operator
    if (typentry.hash_proc === 0 || typentry.eq_opr === 0) {
      return false;
    }
    operators[0] = lappend_oid(operators[0], typentry.eq_opr);
    param_exprs[0] = lappend(param_exprs[0], expr);
  }
  // We must go into binary mode as we don't have too much of an idea of how
  // 'expr' is being used.  See the comment above where we set *binary_mode
  // for the join clause case.  This could be relaxed a bit if we knew the
  // operators being used, however for cases like Vars that are arguments to
  // functions, or Params appearing in quals we've not examined, we must
  // operate in binary mode as we've no visibility into what's done with the
  // value.
  binary_mode[0] = true;
  return true;
}

/**
 * pull_exec_params_walker
 *   Collect the distinct PARAM_EXEC Params found in 'node' into *params.
 */
export function pull_exec_params_walker(node: Node, params: Arr<List>): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Param) {
    const param: Param = node as any as Param;
    if (param.paramkind === PARAM_EXEC && !list_member(params[0], param)) {
      params[0] = lappend(params[0], param);
    }
    return false;
  }
  return expression_tree_walker_impl(node, pull_exec_params_walker as any, params);
}

/**
 * extract_lateral_vars_from_PHVs
 *   Extract lateral references within PlaceHolderVars that are due to be
 *   evaluated at 'innerrelids'.
 */
export function extract_lateral_vars_from_PHVs(root: PlannerInfo, innerrelids: Bitmapset): List {
  let ph_lateral_vars: List = null;
  let lc: ListCell = null;
  // Nothing would be found if the query contains no LATERAL RTEs
  if (!root.hasLateralRTEs) {
    return null;
  }
  // No need to consider PHVs that are due to be evaluated at joinrels,
  // since we do not add Memoize nodes on top of joinrel paths.
  if (bms_membership(innerrelids) === BMS_MULTIPLE) {
    return null;
  }
  for (let lc__state = { l: root.placeholder_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const phinfo: PlaceHolderInfo = lc.ptr_value;
    let vars_: List = null;
    let cell: ListCell = null;
    // PHV is uninteresting if no lateral refs
    if (phinfo.ph_lateral === null) {
      continue;
    }
    // PHV is uninteresting if not due to be evaluated at innerrelids
    if (!bms_equal(phinfo.ph_eval_at, innerrelids)) {
      continue;
    }
    // If the PHV does not reference any rels in innerrelids, use its
    // contained expression as a cache key rather than extracting the
    // Vars/PHVs from it and using those.  This can be beneficial in cases
    // where the expression results in fewer distinct values to cache
    // tuples for.
    if (!bms_overlap(pull_varnos(root, phinfo.ph_var.phexpr as any as Node), innerrelids)) {
      ph_lateral_vars = lappend(ph_lateral_vars, phinfo.ph_var.phexpr);
      continue;
    }
    // Fetch Vars and PHVs of lateral references within PlaceHolderVars
    vars_ = pull_vars_of_level(phinfo.ph_var.phexpr as any as Node, 0);
    for (let cell__state = { l: vars_, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const node: Node = cell.ptr_value;
      if (node.type === T_Var) {
        const var_: Var = node as any as Var;
        if (bms_is_member(var_.varno, phinfo.ph_lateral)) {
          ph_lateral_vars = lappend(ph_lateral_vars, node);
        }
      } else if (node.type === T_PlaceHolderVar) {
        const phv: PlaceHolderVar = node as any as PlaceHolderVar;
        if (bms_is_subset(find_placeholder_info(root, phv).ph_eval_at, phinfo.ph_lateral)) {
          ph_lateral_vars = lappend(ph_lateral_vars, node);
        }
      } else {
      }
    }
    list_free(vars_);
  }
  return ph_lateral_vars;
}

/**
 * get_memoize_path
 *   If possible, make and return a Memoize path atop of 'inner_path'.
 *   Otherwise return NULL.
 *
 * Note that currently we do not add Memoize nodes on top of join relation
 * paths.  This is because the ParamPathInfos for join relation paths do not
 * maintain ppi_clauses, as the set of relevant clauses varies depending on how
 * the join is formed.  In addition, joinrels do not maintain lateral_vars.  So
 * we do not have a way to extract cache keys from joinrels.
 */
export function get_memoize_path(root: PlannerInfo, innerrel: RelOptInfo, outerrel: RelOptInfo, inner_path: Path, outer_path: Path, jointype: JoinType, extra: JoinPathExtraData): Path {
  const param_exprs = [null] as Arr<List>;
  const hash_operators = [null] as Arr<List>;
  let lc: ListCell = null;
  const binary_mode = [false];
  let ph_lateral_vars: List = null;
  // Obviously not if it's disabled
  if ((extra.pgs_mask & 1024n) === 0n) {
    return null;
  }
  // We can safely not bother with all this unless we expect to perform more
  // than one inner scan.  The first scan is always going to be a cache
  // miss.  This would likely fail later anyway based on costs, so this is
  // really just to save some wasted effort.
  //
  // However, if the "plain nested loop" strategy is disabled, then it is no
  // longer certain that any path we'd construct here would lose on cost.
  // So, in that case, continue and let cost comparison sort things out.
  if (outer_path.parent.rows < 2 && (extra.pgs_mask & 256n) !== 0n) {
    return null;
  }
  // Extract lateral Vars/PHVs within PlaceHolderVars that are due to be
  // evaluated at innerrel.  These lateral Vars/PHVs could be used as
  // memoize cache keys.
  ph_lateral_vars = extract_lateral_vars_from_PHVs(root, innerrel.relids);
  // We can only have a memoize node when there's some kind of cache key,
  // either parameterized path clauses or lateral Vars.  No cache key sounds
  // more like something a Materialize node might be more useful for.
  if ((inner_path.param_info === null || inner_path.param_info.ppi_clauses === null) && innerrel.lateral_vars === null && ph_lateral_vars === null) {
    return null;
  }
  // Currently we don't do this for SEMI and ANTI joins, because nested loop
  // SEMI/ANTI joins don't scan the inner node to completion, which means
  // memoize cannot mark the cache entry as complete.  Nor can we mark the
  // cache entry as complete after fetching the first inner tuple, because
  // if that tuple and the current outer tuple don't satisfy the join
  // clauses, a second inner tuple that satisfies the parameters would find
  // the cache entry already marked as complete.  The only exception is when
  // the inner relation is provably unique, as in that case, there won't be
  // a second matching tuple and we can safely mark the cache entry as
  // complete after fetching the first inner tuple.  Note that in such
  // cases, the SEMI join should have been reduced to an inner join by
  // reduce_unique_semijoins.
  if ((jointype === JOIN_SEMI || jointype === JOIN_ANTI) && !extra.inner_unique) {
    return null;
  }
  // Memoize normally marks cache entries as complete when it runs out of
  // tuples to read from its subplan.  However, with unique joins, Nested
  // Loop will skip to the next outer tuple after finding the first matching
  // inner tuple.  This means that we may not read the inner side of the
  // join to completion which leaves no opportunity to mark the cache entry
  // as complete.  To work around that, when the join is unique we
  // automatically mark cache entries as complete after fetching the first
  // tuple.  This works when the entire join condition is parameterized.
  // Otherwise, when the parameterization is only a subset of the join
  // condition, we can't be sure which part of it causes the join to be
  // unique.  This means there are no guarantees that only 1 tuple will be
  // read.  We cannot mark the cache entry as complete after reading the
  // first tuple without that guarantee.  This means the scope of Memoize
  // node's usefulness is limited to only outer rows that have no join
  // partner as this is the only case where Nested Loop would exhaust the
  // inner scan of a unique join.  Since the scope is limited to that, we
  // just don't bother making a memoize path in this case.
  //
  // Lateral vars needn't be considered here as they're not considered when
  // determining if the join is unique.
  if (extra.inner_unique) {
    let pserials: Bitmapset = null;
    if (inner_path.param_info === null) {
      return null;
    }
    pserials = get_param_path_clause_serials(inner_path);
    {
      let rinfo: RestrictInfo = null;
      let rinfo__outerloop: RestrictInfo = intPtr(1);
      for (; rinfo__outerloop; rinfo__outerloop = null) {
        for (let rinfo__state = { l: extra.restrictlist, i: 0 } as ForEachState; rinfo__state.l !== null && rinfo__state.i < rinfo__state.l.length && (rinfo = ListCell.at(rinfo__state.l.elements, rinfo__state.i).ptr_value, true); rinfo__state.i++) {
          if (!bms_is_member(rinfo.rinfo_serial, pserials)) {
            return null;
          }
        }
      }
    }
  }
  // We can't use a memoize node if there are volatile functions in the
  // inner rel's target list or restrict list.  A cache hit could reduce the
  // number of calls to these functions.
  if (contain_volatile_functions(innerrel.reltarget as any as Node)) {
    return null;
  }
  for (let lc__state = { l: innerrel.baserestrictinfo, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rinfo: RestrictInfo = lc.ptr_value;
    if (contain_volatile_functions(rinfo as any as Node)) {
      return null;
    }
  }
  // Also check the parameterized path restrictinfos for volatile functions.
  // Indexed functions must be immutable so shouldn't have any volatile
  // functions, however, with a lateral join the inner scan may not be an
  // index scan.
  if (inner_path.param_info !== null) {
    for (let lc__state = { l: inner_path.param_info.ppi_clauses, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const rinfo: RestrictInfo = lc.ptr_value;
      if (contain_volatile_functions(rinfo as any as Node)) {
        return null;
      }
    }
  }
  // Check if we have hash ops for each parameter to the path
  if (paraminfo_get_equal_hashops(root, inner_path.param_info, outerrel.top_parent ? outerrel.top_parent : outerrel, innerrel, ph_lateral_vars, param_exprs, hash_operators, binary_mode)) {
    return create_memoize_path(root, innerrel, inner_path, param_exprs[0], hash_operators[0], extra.inner_unique, binary_mode[0], outer_path.rows);
  }
  return null;
}

/**
 * try_nestloop_path
 *   Consider a nestloop join path; if it appears useful, push it into
 *   the joinrel's pathlist via add_path().
 */
export function try_nestloop_path(root: PlannerInfo, joinrel: RelOptInfo, outer_path: Path, inner_path: Path, pathkeys: List, jointype: JoinType, nestloop_subtype: bigint, extra: JoinPathExtraData): void {
  let required_outer: Bitmapset = null;
  const innerrel: RelOptInfo = inner_path.parent;
  const outerrel: RelOptInfo = outer_path.parent;
  let innerrelids: Bitmapset = null;
  let outerrelids: Bitmapset = null;
  const inner_paramrels: Bitmapset = inner_path.param_info ? inner_path.param_info.ppi_req_outer : null;
  const outer_paramrels: Bitmapset = outer_path.param_info ? outer_path.param_info.ppi_req_outer : null;
  // If we are forming an outer join at this join, it's nonsensical to use
  // an input path that uses the outer join as part of its parameterization.
  // (This can happen despite our join order restrictions, since those apply
  // to what is in an input relation not what its parameters are.)  The same
  // goes for any pushed-down outer joins that are completed at this join,
  // so we must check against all of extra->ojrelids, not just
  // sjinfo->ojrelid.
  if (bms_overlap(extra.ojrelids, inner_paramrels) || bms_overlap(extra.ojrelids, outer_paramrels)) {
    return;
  }
  // Any parameterization of the input paths refers to topmost parents of
  // the relevant relations, because reparameterize_path_by_child() hasn't
  // been called yet.  So we must consider topmost parents of the relations
  // being joined, too, while determining parameterization of the result and
  // checking for disallowed parameterization cases.
  if (innerrel.top_parent_relids) {
    innerrelids = innerrel.top_parent_relids;
  } else {
    innerrelids = innerrel.relids;
  }
  if (outerrel.top_parent_relids) {
    outerrelids = outerrel.top_parent_relids;
  } else {
    outerrelids = outerrel.relids;
  }
  // Check to see if proposed path is still parameterized, and reject if the
  // parameterization wouldn't be sensible --- unless allow_star_schema_join
  // says to allow it anyway.
  required_outer = calc_nestloop_required_outer(outerrelids, outer_paramrels, innerrelids, inner_paramrels);
  if (required_outer !== null && !bms_overlap(required_outer, extra.param_source_rels) && !allow_star_schema_join(root, outerrelids, inner_paramrels)) {
    // Waste no memory when we reject a path here
    bms_free(required_outer);
    return;
  }
  // If we got past that, we shouldn't have any unsafe outer-join refs
  // If the inner path is parameterized, it is parameterized by the topmost
  // parent of the outer rel, not the outer rel itself.  We will need to
  // translate the parameterization, if this path is chosen, during
  // create_plan().  Here we just check whether we will be able to perform
  // the translation, and if not avoid creating a nestloop path.
  if (inner_path.param_info !== null && bms_overlap(inner_path.param_info ? inner_path.param_info.ppi_req_outer : null, outer_path.parent.top_parent_relids) && !path_is_reparameterizable_by_child(inner_path, outer_path.parent)) {
    bms_free(required_outer);
    return;
  }
  const workspace = new JoinCostWorkspace();
  // Do a precheck to quickly eliminate obviously-inferior paths.  We
  // calculate a cheap lower bound on the path's cost and then use
  // add_path_precheck() to see if the path is clearly going to be dominated
  // by some existing path for the joinrel.  If not, do the full pushup with
  // creating a fully valid path structure and submitting it to add_path().
  // The latter two steps are expensive enough to make this two-phase
  // methodology worthwhile.
  initial_cost_nestloop(root, workspace, jointype, nestloop_subtype | 262144n, outer_path, inner_path, extra);
  if (add_path_precheck(joinrel, workspace.disabled_nodes, workspace.startup_cost, workspace.total_cost, pathkeys, required_outer)) {
    add_path(joinrel, create_nestloop_path(root, joinrel, jointype, workspace, extra, outer_path, inner_path, extra.restrictlist, pathkeys, required_outer));
  } else {
    // Waste no memory when we reject a path here
    bms_free(required_outer);
  }
}

/**
 * try_partial_nestloop_path
 *   Consider a partial nestloop join path; if it appears useful, push it into
 *   the joinrel's partial_pathlist via add_partial_path().
 */
export function try_partial_nestloop_path(root: PlannerInfo, joinrel: RelOptInfo, outer_path: Path, inner_path: Path, pathkeys: List, jointype: JoinType, nestloop_subtype: bigint, extra: JoinPathExtraData): void {
  // If the inner path is parameterized, the parameterization must be fully
  // satisfied by the proposed outer path.  Parameterized partial paths are
  // not supported.  The caller should already have verified that no lateral
  // rels are required here.
  if (inner_path.param_info !== null) {
    const inner_paramrels: Bitmapset = inner_path.param_info.ppi_req_outer;
    const outerrel: RelOptInfo = outer_path.parent;
    let outerrelids: Bitmapset = null;
    // The inner and outer paths are parameterized, if at all, by the top
    // level parents, not the child relations, so we must use those relids
    // for our parameterization tests.
    if (outerrel.top_parent_relids) {
      outerrelids = outerrel.top_parent_relids;
    } else {
      outerrelids = outerrel.relids;
    }
    if (!bms_is_subset(inner_paramrels, outerrelids)) {
      return;
    }
  }
  // If the inner path is parameterized, it is parameterized by the topmost
  // parent of the outer rel, not the outer rel itself.  We will need to
  // translate the parameterization, if this path is chosen, during
  // create_plan().  Here we just check whether we will be able to perform
  // the translation, and if not avoid creating a nestloop path.
  if (inner_path.param_info !== null && bms_overlap(inner_path.param_info ? inner_path.param_info.ppi_req_outer : null, outer_path.parent.top_parent_relids) && !path_is_reparameterizable_by_child(inner_path, outer_path.parent)) {
    return;
  }
  const workspace = new JoinCostWorkspace();
  // Before creating a path, get a quick lower bound on what it is likely to
  // cost.  Bail out right away if it looks terrible.
  initial_cost_nestloop(root, workspace, jointype, nestloop_subtype, outer_path, inner_path, extra);
  if (!add_partial_path_precheck(joinrel, workspace.disabled_nodes, workspace.startup_cost, workspace.total_cost, pathkeys)) {
    return;
  }
  // Might be good enough to be worth trying, so let's try it.
  add_partial_path(joinrel, create_nestloop_path(root, joinrel, jointype, workspace, extra, outer_path, inner_path, extra.restrictlist, pathkeys, null));
}

/**
 * try_mergejoin_path
 *   Consider a merge join path; if it appears useful, push it into
 *   the joinrel's pathlist via add_path().
 */
export function try_mergejoin_path(root: PlannerInfo, joinrel: RelOptInfo, outer_path: Path, inner_path: Path, pathkeys: List, mergeclauses: List, outersortkeys: List, innersortkeys: List, jointype: JoinType, extra: JoinPathExtraData, is_partial: boolean): void {
  let required_outer: Bitmapset = null;
  const outer_presorted_keys = [0];
  if (is_partial) {
    try_partial_mergejoin_path(root, joinrel, outer_path, inner_path, pathkeys, mergeclauses, outersortkeys, innersortkeys, jointype, extra);
    return;
  }
  // If we are forming an outer join at this join, it's nonsensical to use
  // an input path that uses the outer join as part of its parameterization.
  // (This can happen despite our join order restrictions, since those apply
  // to what is in an input relation not what its parameters are.)  The same
  // goes for any pushed-down outer joins that are completed at this join,
  // so we must check against all of extra->ojrelids, not just
  // sjinfo->ojrelid.
  if (bms_overlap(extra.ojrelids, inner_path.param_info ? inner_path.param_info.ppi_req_outer : null) || bms_overlap(extra.ojrelids, outer_path.param_info ? outer_path.param_info.ppi_req_outer : null)) {
    return;
  }
  // Check to see if proposed path is still parameterized, and reject if the
  // parameterization wouldn't be sensible.
  required_outer = calc_non_nestloop_required_outer(outer_path, inner_path);
  if (required_outer !== null && !bms_overlap(required_outer, extra.param_source_rels)) {
    // Waste no memory when we reject a path here
    bms_free(required_outer);
    return;
  }
  // If the given paths are already well enough ordered, we can skip doing
  // an explicit sort.
  //
  // We need to determine the number of presorted keys of the outer path to
  // decide whether explicit incremental sort can be applied when
  // outersortkeys is not NIL.  We do not need to do the same for the inner
  // path though, as incremental sort currently does not support
  // mark/restore.
  if (outersortkeys !== null && pathkeys_count_contained_in(outersortkeys, outer_path.pathkeys, outer_presorted_keys)) {
    outersortkeys = null;
  }
  if (innersortkeys !== null && pathkeys_contained_in(innersortkeys, inner_path.pathkeys)) {
    innersortkeys = null;
  }
  const workspace = new JoinCostWorkspace();
  // See comments in try_nestloop_path().
  initial_cost_mergejoin(root, workspace, jointype, mergeclauses, outer_path, inner_path, outersortkeys, innersortkeys, outer_presorted_keys[0], extra);
  if (add_path_precheck(joinrel, workspace.disabled_nodes, workspace.startup_cost, workspace.total_cost, pathkeys, required_outer)) {
    add_path(joinrel, create_mergejoin_path(root, joinrel, jointype, workspace, extra, outer_path, inner_path, extra.restrictlist, pathkeys, required_outer, mergeclauses, outersortkeys, innersortkeys, outer_presorted_keys[0]));
  } else {
    // Waste no memory when we reject a path here
    bms_free(required_outer);
  }
}

/**
 * try_partial_mergejoin_path
 *   Consider a partial merge join path; if it appears useful, push it into
 *   the joinrel's pathlist via add_partial_path().
 */
export function try_partial_mergejoin_path(root: PlannerInfo, joinrel: RelOptInfo, outer_path: Path, inner_path: Path, pathkeys: List, mergeclauses: List, outersortkeys: List, innersortkeys: List, jointype: JoinType, extra: JoinPathExtraData): void {
  const outer_presorted_keys = [0];
  // See comments in try_partial_hashjoin_path().
  if (!((inner_path.param_info ? inner_path.param_info.ppi_req_outer : null) === null)) {
    return;
  }
  // If the given paths are already well enough ordered, we can skip doing
  // an explicit sort.
  //
  // We need to determine the number of presorted keys of the outer path to
  // decide whether explicit incremental sort can be applied when
  // outersortkeys is not NIL.  We do not need to do the same for the inner
  // path though, as incremental sort currently does not support
  // mark/restore.
  if (outersortkeys !== null && pathkeys_count_contained_in(outersortkeys, outer_path.pathkeys, outer_presorted_keys)) {
    outersortkeys = null;
  }
  if (innersortkeys !== null && pathkeys_contained_in(innersortkeys, inner_path.pathkeys)) {
    innersortkeys = null;
  }
  const workspace = new JoinCostWorkspace();
  // See comments in try_partial_nestloop_path().
  initial_cost_mergejoin(root, workspace, jointype, mergeclauses, outer_path, inner_path, outersortkeys, innersortkeys, outer_presorted_keys[0], extra);
  if (!add_partial_path_precheck(joinrel, workspace.disabled_nodes, workspace.startup_cost, workspace.total_cost, pathkeys)) {
    return;
  }
  // Might be good enough to be worth trying, so let's try it.
  add_partial_path(joinrel, create_mergejoin_path(root, joinrel, jointype, workspace, extra, outer_path, inner_path, extra.restrictlist, pathkeys, null, mergeclauses, outersortkeys, innersortkeys, outer_presorted_keys[0]));
}

/**
 * try_hashjoin_path
 *   Consider a hash join path; if it appears useful, push it into
 *   the joinrel's pathlist via add_path().
 */
export function try_hashjoin_path(root: PlannerInfo, joinrel: RelOptInfo, outer_path: Path, inner_path: Path, hashclauses: List, jointype: JoinType, extra: JoinPathExtraData): void {
  let required_outer: Bitmapset = null;
  // If we are forming an outer join at this join, it's nonsensical to use
  // an input path that uses the outer join as part of its parameterization.
  // (This can happen despite our join order restrictions, since those apply
  // to what is in an input relation not what its parameters are.)  The same
  // goes for any pushed-down outer joins that are completed at this join,
  // so we must check against all of extra->ojrelids, not just
  // sjinfo->ojrelid.
  if (bms_overlap(extra.ojrelids, inner_path.param_info ? inner_path.param_info.ppi_req_outer : null) || bms_overlap(extra.ojrelids, outer_path.param_info ? outer_path.param_info.ppi_req_outer : null)) {
    return;
  }
  // Check to see if proposed path is still parameterized, and reject if the
  // parameterization wouldn't be sensible.
  required_outer = calc_non_nestloop_required_outer(outer_path, inner_path);
  if (required_outer !== null && !bms_overlap(required_outer, extra.param_source_rels)) {
    // Waste no memory when we reject a path here
    bms_free(required_outer);
    return;
  }
  const workspace = new JoinCostWorkspace();
  // See comments in try_nestloop_path().  Also note that hashjoin paths
  // never have any output pathkeys, per comments in create_hashjoin_path.
  initial_cost_hashjoin(root, workspace, jointype, hashclauses, outer_path, inner_path, extra, false);
  if (add_path_precheck(joinrel, workspace.disabled_nodes, workspace.startup_cost, workspace.total_cost, null, required_outer)) {
    add_path(joinrel, create_hashjoin_path(root, joinrel, jointype, workspace, extra, outer_path, inner_path, false, extra.restrictlist, required_outer, hashclauses));
    // parallel_hash
  } else {
    // Waste no memory when we reject a path here
    bms_free(required_outer);
  }
}

/**
 * try_partial_hashjoin_path
 *   Consider a partial hashjoin join path; if it appears useful, push it into
 *   the joinrel's partial_pathlist via add_partial_path().
 *   The outer side is partial.  If parallel_hash is true, then the inner path
 *   must be partial and will be run in parallel to create one or more shared
 *   hash tables; otherwise the inner path must be complete and a copy of it
 *   is run in every process to create separate identical private hash tables.
 */
export function try_partial_hashjoin_path(root: PlannerInfo, joinrel: RelOptInfo, outer_path: Path, inner_path: Path, hashclauses: List, jointype: JoinType, extra: JoinPathExtraData, parallel_hash: boolean): void {
  // If the inner path is parameterized, we can't use a partial hashjoin.
  // Parameterized partial paths are not supported.  The caller should
  // already have verified that no lateral rels are required here.
  if (!((inner_path.param_info ? inner_path.param_info.ppi_req_outer : null) === null)) {
    return;
  }
  const workspace = new JoinCostWorkspace();
  // Before creating a path, get a quick lower bound on what it is likely to
  // cost.  Bail out right away if it looks terrible.
  initial_cost_hashjoin(root, workspace, jointype, hashclauses, outer_path, inner_path, extra, parallel_hash);
  if (!add_partial_path_precheck(joinrel, workspace.disabled_nodes, workspace.startup_cost, workspace.total_cost, null)) {
    return;
  }
  // Might be good enough to be worth trying, so let's try it.
  add_partial_path(joinrel, create_hashjoin_path(root, joinrel, jointype, workspace, extra, outer_path, inner_path, parallel_hash, extra.restrictlist, null, hashclauses));
}

/**
 * sort_inner_and_outer
 *   Create mergejoin join paths by explicitly sorting both the outer and
 *   inner join relations on each available merge ordering.
 *
 * 'joinrel' is the join relation
 * 'outerrel' is the outer join relation
 * 'innerrel' is the inner join relation
 * 'jointype' is the type of join to do
 * 'extra' contains additional input values
 */
export function sort_inner_and_outer(root: PlannerInfo, joinrel: RelOptInfo, outerrel: RelOptInfo, innerrel: RelOptInfo, jointype: JoinType, extra: JoinPathExtraData): void {
  let outer_path: Path = null;
  let inner_path: Path = null;
  let cheapest_partial_outer: Path = null;
  let cheapest_safe_inner: Path = null;
  let all_pathkeys: List = null;
  let l: ListCell = null;
  // Nothing to do if there are no available mergejoin clauses
  if (extra.mergeclause_list === null) {
    return;
  }
  // We only consider the cheapest-total-cost input paths, since we are
  // assuming here that a sort is required.  We will consider
  // cheapest-startup-cost input paths later, and only if they don't need a
  // sort.
  //
  // This function intentionally does not consider parameterized input
  // paths, except when the cheapest-total is parameterized.  If we did so,
  // we'd have a combinatorial explosion of mergejoin paths of dubious
  // value.  This interacts with decisions elsewhere that also discriminate
  // against mergejoins with parameterized inputs; see comments in
  // src/backend/optimizer/README.
  outer_path = outerrel.cheapest_total_path;
  inner_path = innerrel.cheapest_total_path;
  // If either cheapest-total path is parameterized by the other rel, we
  // can't use a mergejoin.  (There's no use looking for alternative input
  // paths, since these should already be the least-parameterized available
  // paths.)
  if (outer_path.param_info !== null && bms_overlap(outer_path.param_info ? outer_path.param_info.ppi_req_outer : null, innerrel.relids) || outer_path.param_info !== null && bms_overlap(outer_path.param_info ? outer_path.param_info.ppi_req_outer : null, innerrel.top_parent_relids) || (inner_path.param_info !== null && bms_overlap(inner_path.param_info ? inner_path.param_info.ppi_req_outer : null, outerrel.relids) || inner_path.param_info !== null && bms_overlap(inner_path.param_info ? inner_path.param_info.ppi_req_outer : null, outerrel.top_parent_relids))) {
    return;
  }
  // If the joinrel is parallel-safe, we may be able to consider a partial
  // merge join.  However, we can't handle JOIN_FULL, JOIN_RIGHT and
  // JOIN_RIGHT_ANTI, because they can produce false null extended rows.
  // Also, the resulting path must not be parameterized.
  if (joinrel.consider_parallel && jointype !== JOIN_FULL && jointype !== JOIN_RIGHT && jointype !== JOIN_RIGHT_ANTI && outerrel.partial_pathlist !== null && joinrel.lateral_relids === null) {
    cheapest_partial_outer = list_nth_cell(outerrel.partial_pathlist, 0).ptr_value;
    if (inner_path.parallel_safe) {
      cheapest_safe_inner = inner_path;
    } else {
      cheapest_safe_inner = get_cheapest_parallel_safe_total_inner(innerrel.pathlist);
    }
  }
  // Each possible ordering of the available mergejoin clauses will generate
  // a differently-sorted result path at essentially the same cost.  We have
  // no basis for choosing one over another at this level of joining, but
  // some sort orders may be more useful than others for higher-level
  // mergejoins, so it's worth considering multiple orderings.
  //
  // Actually, it's not quite true that every mergeclause ordering will
  // generate a different path order, because some of the clauses may be
  // partially redundant (refer to the same EquivalenceClasses).  Therefore,
  // what we do is convert the mergeclause list to a list of canonical
  // pathkeys, and then consider different orderings of the pathkeys.
  //
  // Generating a path for *every* permutation of the pathkeys doesn't seem
  // like a winning strategy; the cost in planning time is too high. For
  // now, we generate one path for each pathkey, listing that pathkey first
  // and the rest in random order.  This should allow at least a one-clause
  // mergejoin without re-sorting against any other possible mergejoin
  // partner path.  But if we've not guessed the right ordering of secondary
  // keys, we may end up evaluating clauses as qpquals when they could have
  // been done as mergeclauses.  (In practice, it's rare that there's more
  // than two or three mergeclauses, so expending a huge amount of thought
  // on that is probably not worth it.)
  //
  // The pathkey order returned by select_outer_pathkeys_for_merge() has
  // some heuristics behind it (see that function), so be sure to try it
  // exactly as-is as well as making variants.
  all_pathkeys = select_outer_pathkeys_for_merge(root, extra.mergeclause_list, joinrel);
  for (let l__state = { l: all_pathkeys, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const front_pathkey: PathKey = l.ptr_value;
    let cur_mergeclauses: List = null;
    let outerkeys: List = null;
    let innerkeys: List = null;
    let merge_pathkeys: List = null;
    // Make a pathkey list with this guy first
    if (l !== list_head(all_pathkeys)) {
      outerkeys = lcons(front_pathkey, list_delete_nth_cell(list_copy(all_pathkeys), l__state.i));
    } else {
      outerkeys = all_pathkeys; // no work at first one...
    }
    // Sort the mergeclauses into the corresponding ordering
    cur_mergeclauses = find_mergeclauses_for_outer_pathkeys(root, outerkeys, extra.mergeclause_list);
    // Should have used them all...
    // Build sort pathkeys for the inner side
    innerkeys = make_inner_pathkeys_for_merge(root, cur_mergeclauses, outerkeys);
    // Build pathkeys representing output sort order
    merge_pathkeys = build_join_pathkeys(root, joinrel, jointype, outerkeys);
    // And now we can make the path.
    //
    // Note: it's possible that the cheapest paths will already be sorted
    // properly.  try_mergejoin_path will detect that case and suppress an
    // explicit sort step, so we needn't do so here.
    try_mergejoin_path(root, joinrel, outer_path, inner_path, merge_pathkeys, cur_mergeclauses, outerkeys, innerkeys, jointype, extra, false);
    // If we have partial outer and parallel safe inner path then try
    // partial mergejoin path.
    if (cheapest_partial_outer !== null && cheapest_safe_inner !== null) {
      try_partial_mergejoin_path(root, joinrel, cheapest_partial_outer, cheapest_safe_inner, merge_pathkeys, cur_mergeclauses, outerkeys, innerkeys, jointype, extra);
    }
  }
}

/**
 * generate_mergejoin_paths
 * Creates possible mergejoin paths for input outerpath.
 *
 * We generate mergejoins if mergejoin clauses are available.  We have
 * two ways to generate the inner path for a mergejoin: sort the cheapest
 * inner path, or use an inner path that is already suitably ordered for the
 * merge.  If we have several mergeclauses, it could be that there is no inner
 * path (or only a very expensive one) for the full list of mergeclauses, but
 * better paths exist if we truncate the mergeclause list (thereby discarding
 * some sort key requirements).  So, we consider truncations of the
 * mergeclause list as well as the full list.  (Ideally we'd consider all
 * subsets of the mergeclause list, but that seems way too expensive.)
 */
export function generate_mergejoin_paths(root: PlannerInfo, joinrel: RelOptInfo, innerrel: RelOptInfo, outerpath: Path, jointype: JoinType, extra: JoinPathExtraData, useallclauses: boolean, inner_cheapest_total: Path, merge_pathkeys: List, is_partial: boolean): void {
  let mergeclauses: List = null;
  let innersortkeys: List = null;
  let trialsortkeys: List = null;
  let cheapest_startup_inner: Path = null;
  let cheapest_total_inner: Path = null;
  let num_sortkeys: number = 0;
  let sortkeycnt: number = 0;
  // Look for useful mergeclauses (if any)
  mergeclauses = find_mergeclauses_for_outer_pathkeys(root, outerpath.pathkeys, extra.mergeclause_list);
  // Done with this outer path if no chance for a mergejoin.
  //
  // Special corner case: for "x FULL JOIN y ON true", there will be no join
  // clauses at all.  Ordinarily we'd generate a clauseless nestloop path,
  // but since mergejoin is our only join type that supports FULL JOIN
  // without any join clauses, it's necessary to generate a clauseless
  // mergejoin path instead.
  if (mergeclauses === null) {
    if (jointype === JOIN_FULL) {
    } else {
      // okay to try for mergejoin
      return;
    }
  }
  if (useallclauses && list_length(mergeclauses) !== list_length(extra.mergeclause_list)) {
    return;
  }
  // Compute the required ordering of the inner path
  innersortkeys = make_inner_pathkeys_for_merge(root, mergeclauses, outerpath.pathkeys);
  // Generate a mergejoin on the basis of sorting the cheapest inner. Since
  // a sort will be needed, only cheapest total cost matters. (But
  // try_mergejoin_path will do the right thing if inner_cheapest_total is
  // already correctly sorted.)
  try_mergejoin_path(root, joinrel, outerpath, inner_cheapest_total, merge_pathkeys, mergeclauses, null, innersortkeys, jointype, extra, is_partial);
  // Look for presorted inner paths that satisfy the innersortkey list ---
  // or any truncation thereof, if we are allowed to build a mergejoin using
  // a subset of the merge clauses.  Here, we consider both cheap startup
  // cost and cheap total cost.
  //
  // Currently we do not consider parameterized inner paths here. This
  // interacts with decisions elsewhere that also discriminate against
  // mergejoins with parameterized inputs; see comments in
  // src/backend/optimizer/README.
  //
  // As we shorten the sortkey list, we should consider only paths that are
  // strictly cheaper than (in particular, not the same as) any path found
  // in an earlier iteration.  Otherwise we'd be intentionally using fewer
  // merge keys than a given path allows (treating the rest as plain
  // joinquals), which is unlikely to be a good idea.  Also, eliminating
  // paths here on the basis of compare_path_costs is a lot cheaper than
  // building the mergejoin path only to throw it away.
  //
  // If inner_cheapest_total is well enough sorted to have not required a
  // sort in the path made above, we shouldn't make a duplicate path with
  // it, either.  We handle that case with the same logic that handles the
  // previous consideration, by initializing the variables that track
  // cheapest-so-far properly.  Note that we do NOT reject
  // inner_cheapest_total if we find it matches some shorter set of
  // pathkeys.  That case corresponds to using fewer mergekeys to avoid
  // sorting inner_cheapest_total, whereas we did sort it above, so the
  // plans being considered are different.
  if (pathkeys_contained_in(innersortkeys, inner_cheapest_total.pathkeys)) {
    // inner_cheapest_total didn't require a sort
    cheapest_startup_inner = inner_cheapest_total;
    cheapest_total_inner = inner_cheapest_total;
  } else {
    // it did require a sort, at least for the full set of keys
    cheapest_startup_inner = null;
    cheapest_total_inner = null;
  }
  num_sortkeys = list_length(innersortkeys);
  if (num_sortkeys > 1 && !useallclauses) {
    trialsortkeys = list_copy(innersortkeys); // need modifiable copy
  } else {
    trialsortkeys = innersortkeys; // won't really truncate
  }
  for (sortkeycnt = num_sortkeys; sortkeycnt > 0; sortkeycnt--) {
    let innerpath: Path = null;
    let newclauses: List = null;
    // Look for an inner path ordered well enough for the first
    // 'sortkeycnt' innersortkeys.  NB: trialsortkeys list is modified
    // destructively, which is why we made a copy...
    trialsortkeys = list_truncate(trialsortkeys, sortkeycnt);
    innerpath = get_cheapest_path_for_pathkeys(innerrel.pathlist, trialsortkeys, null, TOTAL_COST, is_partial);
    if (innerpath !== null && (cheapest_total_inner === null || compare_path_costs(innerpath, cheapest_total_inner, TOTAL_COST) < 0)) {
      // Found a cheap (or even-cheaper) sorted path
      // Select the right mergeclauses, if we didn't already
      if (sortkeycnt < num_sortkeys) {
        newclauses = trim_mergeclauses_for_inner_pathkeys(root, mergeclauses, trialsortkeys);
      } else {
        newclauses = mergeclauses;
      }
      try_mergejoin_path(root, joinrel, outerpath, innerpath, merge_pathkeys, newclauses, null, null, jointype, extra, is_partial);
      cheapest_total_inner = innerpath;
    }
    // Same on the basis of cheapest startup cost ...
    innerpath = get_cheapest_path_for_pathkeys(innerrel.pathlist, trialsortkeys, null, STARTUP_COST, is_partial);
    if (innerpath !== null && (cheapest_startup_inner === null || compare_path_costs(innerpath, cheapest_startup_inner, STARTUP_COST) < 0)) {
      // Found a cheap (or even-cheaper) sorted path
      if (innerpath !== cheapest_total_inner) {
        // Avoid rebuilding clause list if we already made one; saves
        // memory in big join trees...
        if (newclauses === null) {
          if (sortkeycnt < num_sortkeys) {
            newclauses = trim_mergeclauses_for_inner_pathkeys(root, mergeclauses, trialsortkeys);
          } else {
            newclauses = mergeclauses;
          }
        }
        try_mergejoin_path(root, joinrel, outerpath, innerpath, merge_pathkeys, newclauses, null, null, jointype, extra, is_partial);
      }
      cheapest_startup_inner = innerpath;
    }
    // Don't consider truncated sortkeys if we need all clauses.
    if (useallclauses) {
      break;
    }
  }
}

/**
 * match_unsorted_outer
 *   Creates possible join paths for processing a single join relation
 *   'joinrel' by employing either iterative substitution or
 *   mergejoining on each of its possible outer paths (considering
 *   only outer paths that are already ordered well enough for merging).
 *
 * We always generate a nestloop path for each available outer path.
 * In fact we may generate as many as five: one on the cheapest-total-cost
 * inner path, one on the same with materialization, one on the
 * cheapest-startup-cost inner path (if different), one on the
 * cheapest-total inner-indexscan path (if any), and one on the
 * cheapest-startup inner-indexscan path (if different).
 *
 * We also consider mergejoins if mergejoin clauses are available.  See
 * detailed comments in generate_mergejoin_paths.
 *
 * 'joinrel' is the join relation
 * 'outerrel' is the outer join relation
 * 'innerrel' is the inner join relation
 * 'jointype' is the type of join to do
 * 'extra' contains additional input values
 */
export function match_unsorted_outer(root: PlannerInfo, joinrel: RelOptInfo, outerrel: RelOptInfo, innerrel: RelOptInfo, jointype: JoinType, extra: JoinPathExtraData): void {
  let nestjoinOK: boolean = false;
  let useallclauses: boolean = false;
  let inner_cheapest_total: Path = innerrel.cheapest_total_path;
  let matpath: Path = null;
  let lc1: ListCell = null;
  // For now we do not support RIGHT_SEMI join in mergejoin or nestloop
  // join.
  if (jointype === JOIN_RIGHT_SEMI) {
    return;
  }
  // Nestloop only supports inner, left, semi, and anti joins.  Also, if we
  // are doing a right, right-anti or full mergejoin, we must use *all* the
  // mergeclauses as join clauses, else we will not have a valid plan.
  // (Although these two flags are currently inverses, keep them separate
  // for clarity and possible future changes.)
  switch (jointype) {
    case JOIN_INNER:
    case JOIN_LEFT:
    case JOIN_SEMI:
    case JOIN_ANTI:
      nestjoinOK = true;
      useallclauses = false;
      break;
    case JOIN_RIGHT:
    case JOIN_RIGHT_ANTI:
    case JOIN_FULL:
      nestjoinOK = false;
      useallclauses = true;
      break;
    default:
      throw elog(21, $c, 2005, 'match_unsorted_outer')("unrecognized join type: %d", jointype | 0);
      nestjoinOK = false; // keep compiler quiet
      useallclauses = false;
      break;
  }
  // If inner_cheapest_total is parameterized by the outer rel, ignore it;
  // we will consider it below as a member of cheapest_parameterized_paths,
  // but the other possibilities considered in this routine aren't usable.
  //
  // Furthermore, if the inner side is a unique-ified relation, we cannot
  // generate any valid paths here, because the inner rel's dependency on
  // the outer rel makes unique-ification meaningless.
  if (inner_cheapest_total.param_info !== null && bms_overlap(inner_cheapest_total.param_info ? inner_cheapest_total.param_info.ppi_req_outer : null, outerrel.relids) || inner_cheapest_total.param_info !== null && bms_overlap(inner_cheapest_total.param_info ? inner_cheapest_total.param_info.ppi_req_outer : null, outerrel.top_parent_relids)) {
    inner_cheapest_total = null;
    if (jointype === JOIN_INNER && extra.sjinfo.jointype === JOIN_SEMI && bms_equal(extra.sjinfo.syn_righthand, innerrel.relids)) {
      return;
    }
  }
  if (nestjoinOK) {
    // Consider materializing the cheapest inner path, unless that is
    // disabled or the path in question materializes its output anyway.
    //
    // At present, we only consider materialization for non-partial outer
    // paths, so it's correct to test PGS_CONSIDER_NONPARTIAL here. If we
    // ever want to consider materialization for partial paths, we'll need
    // to create matpath whenever PGS_NESTLOOP_MATERIALIZE is set, use it
    // for partial paths either way, and use it for non-partial paths only
    // when PGS_CONSIDER_NONPARTIAL is also set.
    if ((extra.pgs_mask & 262656n) === 262656n && inner_cheapest_total !== null && !ExecMaterializesOutput(inner_cheapest_total.pathtype)) {
      matpath = create_material_path(innerrel, inner_cheapest_total, true);
    }
  }
  for (let lc1__state = { l: outerrel.pathlist, i: 0 } as ForEachState; lc1__state.l !== null && lc1__state.i < lc1__state.l.length ? (lc1 = ListCell.at(lc1__state.l.elements, lc1__state.i), 1) : (lc1 = null, 0); lc1__state.i++) {
    const outerpath: Path = lc1.ptr_value;
    let merge_pathkeys: List = null;
    // We cannot use an outer path that is parameterized by the inner rel.
    if (outerpath.param_info !== null && bms_overlap(outerpath.param_info ? outerpath.param_info.ppi_req_outer : null, innerrel.relids) || outerpath.param_info !== null && bms_overlap(outerpath.param_info ? outerpath.param_info.ppi_req_outer : null, innerrel.top_parent_relids)) {
      continue;
    }
    // The result will have this sort order (even if it is implemented as
    // a nestloop, and even if some of the mergeclauses are implemented by
    // qpquals rather than as true mergeclauses):
    merge_pathkeys = build_join_pathkeys(root, joinrel, jointype, outerpath.pathkeys);
    if (nestjoinOK) {
      // Consider nestloop joins using this outer path and various
      // available paths for the inner relation.  We consider the
      // cheapest-total paths for each available parameterization of the
      // inner relation, including the unparameterized case.
      let lc2: ListCell = null;
      for (let lc2__state = { l: innerrel.cheapest_parameterized_paths, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        const innerpath: Path = lc2.ptr_value;
        let mpath: Path = null;
        try_nestloop_path(root, joinrel, outerpath, innerpath, merge_pathkeys, jointype, 256n, extra);
        // Try generating a memoize path and see if that makes the
        // nested loop any cheaper.
        mpath = get_memoize_path(root, innerrel, outerrel, innerpath, outerpath, jointype, extra);
        if (mpath !== null) {
          try_nestloop_path(root, joinrel, outerpath, mpath, merge_pathkeys, jointype, 1024n, extra);
        }
      }
      // Also consider materialized form of the cheapest inner path
      if (matpath !== null) {
        try_nestloop_path(root, joinrel, outerpath, matpath, merge_pathkeys, jointype, 512n, extra);
      }
    }
    // Can't do anything else if inner rel is parameterized by outer
    if (inner_cheapest_total === null) {
      continue;
    }
    // Generate merge join paths
    generate_mergejoin_paths(root, joinrel, innerrel, outerpath, jointype, extra, useallclauses, inner_cheapest_total, merge_pathkeys, false);
  }
  // Consider partial nestloop and mergejoin plan if outerrel has any
  // partial path and the joinrel is parallel-safe.  However, we can't
  // handle joins needing lateral rels, since partial paths must not be
  // parameterized.  Similarly, we can't handle JOIN_FULL, JOIN_RIGHT and
  // JOIN_RIGHT_ANTI, because they can produce false null extended rows.
  if (joinrel.consider_parallel && jointype !== JOIN_FULL && jointype !== JOIN_RIGHT && jointype !== JOIN_RIGHT_ANTI && outerrel.partial_pathlist !== null && joinrel.lateral_relids === null) {
    if (nestjoinOK) {
      consider_parallel_nestloop(root, joinrel, outerrel, innerrel, jointype, extra);
    }
    // If inner_cheapest_total is NULL or non parallel-safe then find the
    // cheapest total parallel safe path.
    if (inner_cheapest_total === null || !inner_cheapest_total.parallel_safe) {
      inner_cheapest_total = get_cheapest_parallel_safe_total_inner(innerrel.pathlist);
    }
    if (inner_cheapest_total) {
      consider_parallel_mergejoin(root, joinrel, outerrel, innerrel, jointype, extra, inner_cheapest_total);
    }
  }
}

/**
 * consider_parallel_mergejoin
 *   Try to build partial paths for a joinrel by joining a partial path
 *   for the outer relation to a complete path for the inner relation.
 *
 * 'joinrel' is the join relation
 * 'outerrel' is the outer join relation
 * 'innerrel' is the inner join relation
 * 'jointype' is the type of join to do
 * 'extra' contains additional input values
 * 'inner_cheapest_total' cheapest total path for innerrel
 */
export function consider_parallel_mergejoin(root: PlannerInfo, joinrel: RelOptInfo, outerrel: RelOptInfo, innerrel: RelOptInfo, jointype: JoinType, extra: JoinPathExtraData, inner_cheapest_total: Path): void {
  let lc1: ListCell = null;
  // generate merge join path for each partial outer path
  for (let lc1__state = { l: outerrel.partial_pathlist, i: 0 } as ForEachState; lc1__state.l !== null && lc1__state.i < lc1__state.l.length ? (lc1 = ListCell.at(lc1__state.l.elements, lc1__state.i), 1) : (lc1 = null, 0); lc1__state.i++) {
    const outerpath: Path = lc1.ptr_value;
    let merge_pathkeys: List = null;
    // Figure out what useful ordering any paths we create will have.
    merge_pathkeys = build_join_pathkeys(root, joinrel, jointype, outerpath.pathkeys);
    generate_mergejoin_paths(root, joinrel, innerrel, outerpath, jointype, extra, false, inner_cheapest_total, merge_pathkeys, true);
  }
}

/**
 * consider_parallel_nestloop
 *   Try to build partial paths for a joinrel by joining a partial path for the
 *   outer relation to a complete path for the inner relation.
 *
 * 'joinrel' is the join relation
 * 'outerrel' is the outer join relation
 * 'innerrel' is the inner join relation
 * 'jointype' is the type of join to do
 * 'extra' contains additional input values
 */
export function consider_parallel_nestloop(root: PlannerInfo, joinrel: RelOptInfo, outerrel: RelOptInfo, innerrel: RelOptInfo, jointype: JoinType, extra: JoinPathExtraData): void {
  const inner_cheapest_total: Path = innerrel.cheapest_total_path;
  let matpath: Path = null;
  let lc1: ListCell = null;
  // Consider materializing the cheapest inner path, unless: 1)
  // materialization is disabled here, 2) the cheapest inner path is not
  // parallel-safe, 3) the cheapest inner path is parameterized by the outer
  // rel, or 4) the cheapest inner path materializes its output anyway.
  if ((extra.pgs_mask & 512n) !== 0n && inner_cheapest_total.parallel_safe && !(inner_cheapest_total.param_info !== null && bms_overlap(inner_cheapest_total.param_info ? inner_cheapest_total.param_info.ppi_req_outer : null, outerrel.relids) || inner_cheapest_total.param_info !== null && bms_overlap(inner_cheapest_total.param_info ? inner_cheapest_total.param_info.ppi_req_outer : null, outerrel.top_parent_relids)) && !ExecMaterializesOutput(inner_cheapest_total.pathtype)) {
    matpath = create_material_path(innerrel, inner_cheapest_total, true);
  }
  for (let lc1__state = { l: outerrel.partial_pathlist, i: 0 } as ForEachState; lc1__state.l !== null && lc1__state.i < lc1__state.l.length ? (lc1 = ListCell.at(lc1__state.l.elements, lc1__state.i), 1) : (lc1 = null, 0); lc1__state.i++) {
    const outerpath: Path = lc1.ptr_value;
    let pathkeys: List = null;
    let lc2: ListCell = null;
    // Figure out what useful ordering any paths we create will have.
    pathkeys = build_join_pathkeys(root, joinrel, jointype, outerpath.pathkeys);
    // Try the cheapest parameterized paths; only those which will produce
    // an unparameterized path when joined to this outerrel will survive
    // try_partial_nestloop_path.  The cheapest unparameterized path is
    // also in this list.
    for (let lc2__state = { l: innerrel.cheapest_parameterized_paths, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const innerpath: Path = lc2.ptr_value;
      let mpath: Path = null;
      // Can't join to an inner path that is not parallel-safe
      if (!innerpath.parallel_safe) {
        continue;
      }
      try_partial_nestloop_path(root, joinrel, outerpath, innerpath, pathkeys, jointype, 256n, extra);
      // Try generating a memoize path and see if that makes the nested
      // loop any cheaper.
      mpath = get_memoize_path(root, innerrel, outerrel, innerpath, outerpath, jointype, extra);
      if (mpath !== null) {
        try_partial_nestloop_path(root, joinrel, outerpath, mpath, pathkeys, jointype, 1024n, extra);
      }
    }
    // Also consider materialized form of the cheapest inner path
    if (matpath !== null) {
      try_partial_nestloop_path(root, joinrel, outerpath, matpath, pathkeys, jointype, 512n, extra);
    }
  }
}

/**
 * hash_inner_and_outer
 *   Create hashjoin join paths by explicitly hashing both the outer and
 *   inner keys of each available hash clause.
 *
 * 'joinrel' is the join relation
 * 'outerrel' is the outer join relation
 * 'innerrel' is the inner join relation
 * 'jointype' is the type of join to do
 * 'extra' contains additional input values
 */
export function hash_inner_and_outer(root: PlannerInfo, joinrel: RelOptInfo, outerrel: RelOptInfo, innerrel: RelOptInfo, jointype: JoinType, extra: JoinPathExtraData): void {
  const isouterjoin: boolean = (1 << jointype & 174) !== 0;
  let hashclauses: List = null;
  let l: ListCell = null;
  // We need to build only one hashclauses list for any given pair of outer
  // and inner relations; all of the hashable clauses will be used as keys.
  //
  // Scan the join's restrictinfo list to find hashjoinable clauses that are
  // usable with this pair of sub-relations.
  hashclauses = null;
  for (let l__state = { l: extra.restrictlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const restrictinfo: RestrictInfo = l.ptr_value;
    // If processing an outer join, only use its own join clauses for
    // hashing.  For inner joins we need not be so picky.
    if (isouterjoin && (restrictinfo.is_pushed_down || !bms_is_subset(restrictinfo.required_relids, joinrel.relids))) {
      continue;
    }
    if (!restrictinfo.can_join || restrictinfo.hashjoinoperator === InvalidOid) {
      continue;
    }
    // not hashjoinable
    // Check if clause has the form "outer op inner" or "inner op outer".
    if (!clause_sides_match_join(restrictinfo, outerrel.relids, innerrel.relids)) {
      continue;
    }
    // no good for these input relations
    // If clause has the form "inner op outer", check if its operator has
    // valid commutator.  This is necessary because hashclauses in this
    // form will get commuted in createplan.c to put the outer var on the
    // left (see get_switched_clauses).  This probably shouldn't ever
    // fail, since hashable operators ought to have commutators, but be
    // paranoid.
    //
    // The clause being hashjoinable indicates that it's an OpExpr.
    if (!restrictinfo.outer_is_left && get_commutator((restrictinfo.clause as any as OpExpr).opno) === 0) {
      continue;
    }
    hashclauses = lappend(hashclauses, restrictinfo);
  }
  // If we found any usable hashclauses, make paths
  if (hashclauses) {
    // We consider both the cheapest-total-cost and cheapest-startup-cost
    // outer paths.  There's no need to consider any but the
    // cheapest-total-cost inner path, however.
    const cheapest_startup_outer: Path = outerrel.cheapest_startup_path;
    const cheapest_total_outer: Path = outerrel.cheapest_total_path;
    const cheapest_total_inner: Path = innerrel.cheapest_total_path;
    let lc1: ListCell = null;
    let lc2: ListCell = null;
    // If either cheapest-total path is parameterized by the other rel, we
    // can't use a hashjoin.  (There's no use looking for alternative
    // input paths, since these should already be the least-parameterized
    // available paths.)
    if (cheapest_total_outer.param_info !== null && bms_overlap(cheapest_total_outer.param_info ? cheapest_total_outer.param_info.ppi_req_outer : null, innerrel.relids) || cheapest_total_outer.param_info !== null && bms_overlap(cheapest_total_outer.param_info ? cheapest_total_outer.param_info.ppi_req_outer : null, innerrel.top_parent_relids) || (cheapest_total_inner.param_info !== null && bms_overlap(cheapest_total_inner.param_info ? cheapest_total_inner.param_info.ppi_req_outer : null, outerrel.relids) || cheapest_total_inner.param_info !== null && bms_overlap(cheapest_total_inner.param_info ? cheapest_total_inner.param_info.ppi_req_outer : null, outerrel.top_parent_relids))) {
      return;
    }
    // Consider the cheapest startup outer together with the cheapest
    // total inner, and then consider pairings of cheapest-total paths
    // including parameterized ones.  There is no use in generating
    // parameterized paths on the basis of possibly cheap startup cost, so
    // this is sufficient.
    if (cheapest_startup_outer !== null) {
      try_hashjoin_path(root, joinrel, cheapest_startup_outer, cheapest_total_inner, hashclauses, jointype, extra);
    }
    for (let lc1__state = { l: outerrel.cheapest_parameterized_paths, i: 0 } as ForEachState; lc1__state.l !== null && lc1__state.i < lc1__state.l.length ? (lc1 = ListCell.at(lc1__state.l.elements, lc1__state.i), 1) : (lc1 = null, 0); lc1__state.i++) {
      const outerpath: Path = lc1.ptr_value;
      // We cannot use an outer path that is parameterized by the inner
      // rel.
      if (outerpath.param_info !== null && bms_overlap(outerpath.param_info ? outerpath.param_info.ppi_req_outer : null, innerrel.relids) || outerpath.param_info !== null && bms_overlap(outerpath.param_info ? outerpath.param_info.ppi_req_outer : null, innerrel.top_parent_relids)) {
        continue;
      }
      for (let lc2__state = { l: innerrel.cheapest_parameterized_paths, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        const innerpath: Path = lc2.ptr_value;
        // We cannot use an inner path that is parameterized by the
        // outer rel, either.
        if (innerpath.param_info !== null && bms_overlap(innerpath.param_info ? innerpath.param_info.ppi_req_outer : null, outerrel.relids) || innerpath.param_info !== null && bms_overlap(innerpath.param_info ? innerpath.param_info.ppi_req_outer : null, outerrel.top_parent_relids)) {
          continue;
        }
        if (outerpath === cheapest_startup_outer && innerpath === cheapest_total_inner) {
          continue;
        }
        // already tried it
        try_hashjoin_path(root, joinrel, outerpath, innerpath, hashclauses, jointype, extra);
      }
    }
    // If the joinrel is parallel-safe, we may be able to consider a
    // partial hash join.
    //
    // However, we can't handle JOIN_RIGHT_SEMI, because the hash table is
    // either a shared hash table or a private hash table per backend.  In
    // the shared case, there is no concurrency protection for the match
    // flags, so multiple workers could inspect and set the flags
    // concurrently, potentially producing incorrect results.  In the
    // private case, each worker has its own copy of the hash table, so no
    // single process has all the match flags.
    //
    // Also, the resulting path must not be parameterized.
    if (joinrel.consider_parallel && jointype !== JOIN_RIGHT_SEMI && outerrel.partial_pathlist !== null && joinrel.lateral_relids === null) {
      let cheapest_partial_outer: Path = null;
      let cheapest_partial_inner: Path = null;
      let cheapest_safe_inner: Path = null;
      cheapest_partial_outer = list_nth_cell(outerrel.partial_pathlist, 0).ptr_value;
      // Can we use a partial inner plan too, so that we can build a
      // shared hash table in parallel?
      if (innerrel.partial_pathlist !== null && enable_parallel_hash) {
        cheapest_partial_inner = list_nth_cell(innerrel.partial_pathlist, 0).ptr_value;
        try_partial_hashjoin_path(root, joinrel, cheapest_partial_outer, cheapest_partial_inner, hashclauses, jointype, extra, true); // parallel_hash
      }
      // Normally, given that the joinrel is parallel-safe, the cheapest
      // total inner path will also be parallel-safe, but if not, we'll
      // have to search for the cheapest safe, unparameterized inner
      // path.  If full, right, or right-anti join, we can't use
      // parallelism (building the hash table in each backend) because
      // no one process has all the match bits.
      if (jointype === JOIN_FULL || jointype === JOIN_RIGHT || jointype === JOIN_RIGHT_ANTI) {
        cheapest_safe_inner = null;
      } else if (cheapest_total_inner.parallel_safe) {
        cheapest_safe_inner = cheapest_total_inner;
      } else {
        cheapest_safe_inner = get_cheapest_parallel_safe_total_inner(innerrel.pathlist);
      }
      if (cheapest_safe_inner !== null) {
        try_partial_hashjoin_path(root, joinrel, cheapest_partial_outer, cheapest_safe_inner, hashclauses, jointype, extra, false); // parallel_hash
      }
    }
  }
}

/**
 * select_mergejoin_clauses
 *   Select mergejoin clauses that are usable for a particular join.
 *   Returns a list of RestrictInfo nodes for those clauses.
 *
 * *mergejoin_allowed is normally set to true, but it is set to false if
 * this is a right-semi join, or this is a right/right-anti/full join and
 * there are nonmergejoinable join clauses.  The executor's mergejoin
 * machinery cannot handle such cases, so we have to avoid generating a
 * mergejoin plan.  (Note that this flag does NOT consider whether there are
 * actually any mergejoinable clauses.  This is correct because in some
 * cases we need to build a clauseless mergejoin.  Simply returning NIL is
 * therefore not enough to distinguish safe from unsafe cases.)
 *
 * We also mark each selected RestrictInfo to show which side is currently
 * being considered as outer.  These are transient markings that are only
 * good for the duration of the current add_paths_to_joinrel() call!
 *
 * We examine each restrictinfo clause known for the join to see
 * if it is mergejoinable and involves vars from the two sub-relations
 * currently of interest.
 */
export function select_mergejoin_clauses(root: PlannerInfo, joinrel: RelOptInfo, outerrel: RelOptInfo, innerrel: RelOptInfo, restrictlist: List, jointype: JoinType, mergejoin_allowed: Arr<boolean>): List {
  let result_list: List = null;
  const isouterjoin: boolean = (1 << jointype & 174) !== 0;
  let have_nonmergeable_joinclause: boolean = false;
  let l: ListCell = null;
  // For now we do not support RIGHT_SEMI join in mergejoin: the benefit of
  // swapping inputs tends to be small here.
  if (jointype === JOIN_RIGHT_SEMI) {
    mergejoin_allowed[0] = false;
    return null;
  }
  for (let l__state = { l: restrictlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const restrictinfo: RestrictInfo = l.ptr_value;
    // If processing an outer join, only use its own join clauses in the
    // merge.  For inner joins we can use pushed-down clauses too. (Note:
    // we don't set have_nonmergeable_joinclause here because pushed-down
    // clauses will become otherquals not joinquals.)
    if (isouterjoin && (restrictinfo.is_pushed_down || !bms_is_subset(restrictinfo.required_relids, joinrel.relids))) {
      continue;
    }
    // Check that clause is a mergeable operator clause
    if (!restrictinfo.can_join || restrictinfo.mergeopfamilies === null) {
      // The executor can handle extra joinquals that are constants, but
      // not anything else, when doing right/right-anti/full merge join.
      // (The reason to support constants is so we can do FULL JOIN ON
      // FALSE.)
      if (restrictinfo.clause === null || (restrictinfo.clause as any as Node).type !== T_Const) {
        have_nonmergeable_joinclause = true;
      }
      continue;
      // not mergejoinable
    }
    // Check if clause has the form "outer op inner" or "inner op outer".
    if (!clause_sides_match_join(restrictinfo, outerrel.relids, innerrel.relids)) {
      have_nonmergeable_joinclause = true;
      continue;
      // no good for these input relations
    }
    // If clause has the form "inner op outer", check if its operator has
    // valid commutator.  This is necessary because mergejoin clauses in
    // this form will get commuted in createplan.c to put the outer var on
    // the left (see get_switched_clauses).  This probably shouldn't ever
    // fail, since mergejoinable operators ought to have commutators, but
    // be paranoid.
    //
    // The clause being mergejoinable indicates that it's an OpExpr.
    if (!restrictinfo.outer_is_left && get_commutator((restrictinfo.clause as any as OpExpr).opno) === 0) {
      have_nonmergeable_joinclause = true;
      continue;
    }
    // Insist that each side have a non-redundant eclass.  This
    // restriction is needed because various bits of the planner expect
    // that each clause in a merge be associable with some pathkey in a
    // canonical pathkey list, but redundant eclasses can't appear in
    // canonical sort orderings.  (XXX it might be worth relaxing this,
    // but not enough time to address it for 8.3.)
    update_mergeclause_eclasses(root, restrictinfo);
    if (restrictinfo.left_ec.ec_has_const || restrictinfo.right_ec.ec_has_const) {
      have_nonmergeable_joinclause = true;
      continue;
      // can't handle redundant eclasses
    }
    result_list = lappend(result_list, restrictinfo);
  }
  // Report whether mergejoin is allowed (see comment at top of function).
  switch (jointype) {
    case JOIN_RIGHT:
    case JOIN_RIGHT_ANTI:
    case JOIN_FULL:
      mergejoin_allowed[0] = !have_nonmergeable_joinclause;
      break;
    default:
      mergejoin_allowed[0] = true;
      break;
  }
  return result_list;
}

// planagg.c
//   Special planning for aggregate queries.
//
// This module tries to replace MIN/MAX aggregate functions by subqueries
// of the form
//   (SELECT col FROM tab
//    WHERE col IS NOT NULL AND existing-quals
//    ORDER BY col ASC/DESC
//    LIMIT 1)
// Given a suitable index on tab.col, this can be much faster than the
// generic scan-all-the-rows aggregation plan.  We can handle multiple
// MIN/MAX aggregates by generating multiple subqueries, and their
// orderings can be different.  However, if the query contains any
// non-optimizable aggregates, there's no point since we'll have to
// scan all the rows anyway.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/plan/planagg.c
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { lappend, lcons, list_make1_impl, list_member } from '../../nodes/list.ts';
import { makeConst, makeTargetEntry } from '../../nodes/makefuncs.ts';
import { exprCollation, exprType } from '../../nodes/nodeFuncs.ts';
import { set_pathtarget_cost_width } from '../path/costsize.ts';
import { get_cheapest_fractional_path_for_pathkeys, make_pathkeys_for_sortclauses } from '../path/pathkeys.ts';
import { query_planner } from './planmain.ts';
import { choose_plan_name } from './planner.ts';
import { SS_charge_for_initplans, SS_identify_outer_params, SS_make_initplan_output_param } from './subselect.ts';
import { contain_mutable_functions } from '../util/clauses.ts';
import { add_path, apply_projection_to_path, create_minmaxagg_path } from '../util/pathnode.ts';
import { fetch_upper_rel } from '../util/relnode.ts';
import { make_pathtarget_from_tlist } from '../util/tlist.ts';
import { assignSortGroupRef } from '../../parser/parse_clause.ts';
import { IncrementVarSublevelsUp } from '../../rewrite/rewriteManip.ts';
import { get_equality_op_for_ordering_op, get_func_signature, type_is_rowtype } from '../../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../../utils/cache/syscache.ts';
import { pstrdup } from '../../utils/mmgr/mcxt.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { FormData_pg_aggregate } from '../../../include/catalog/pg_aggregate.ts';
import { INT8OID } from '../../../include/catalog/pg_type_d.ts';
import { AGGFNOID } from '../../../include/catalog/syscache_ids.ts';
import { LIMIT_OPTION_COUNT, T_FromExpr, T_List, T_MinMaxAggInfo, T_NullTest, T_RangeTblRef, T_SortGroupClause } from '../../../include/nodes/nodes.ts';
import { RTE_RELATION, RTE_SUBQUERY, SortGroupClause } from '../../../include/nodes/parsenodes.ts';
import { MinMaxAggInfo, PlannerInfo, UPPERREL_GROUP_AGG } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell, list_nth, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { IS_NOT_NULL, NullTest } from '../../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { $, Arr, makeNode } from '../../../runtime/c.ts';
import { Int64GetDatum, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { Cost, Node } from '../../../include/nodes/nodes.ts';
import type { Query, RangeTblEntry } from '../../../include/nodes/parsenodes.ts';
import type { AggInfo, Path, RelOptInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Aggref, FromExpr, RangeTblRef, TargetEntry } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'planagg.c';

/**
 * preprocess_minmax_aggregates - preprocess MIN/MAX aggregates
 *
 * Check to see whether the query contains MIN/MAX aggregate functions that
 * might be optimizable via indexscans.  If it does, and all the aggregates
 * are potentially optimizable, then create a MinMaxAggPath and add it to
 * the (UPPERREL_GROUP_AGG, NULL) upperrel.
 *
 * This should be called by grouping_planner() just before it's ready to call
 * query_planner(), because we generate indexscan paths by cloning the
 * planner's state and invoking query_planner() on a modified version of
 * the query parsetree.  Thus, all preprocessing needed before query_planner()
 * must already be done.  This relies on the list of aggregates in
 * root->agginfos, so preprocess_aggrefs() must have been called already, too.
 */
export function preprocess_minmax_aggregates(root: PlannerInfo): void {
  const parse: Query = root.parse;
  let jtnode: FromExpr = null;
  let rtr: RangeTblRef = null;
  let rte: RangeTblEntry = null;
  const aggs_list = [null] as Arr<List>;
  let grouped_rel: RelOptInfo = null;
  let lc: ListCell = null;
  // minmax_aggs list should be empty at this point
  // Nothing to do if query has no aggregates
  if (!parse.hasAggs) {
    return;
  } // shouldn't get here if a setop // nor if FOR UPDATE
  // Reject unoptimizable cases.
  //
  // We don't handle GROUP BY or windowing, because our current
  // implementations of grouping require looking at all the rows anyway, and
  // so there's not much point in optimizing MIN/MAX.
  if (parse.groupClause !== null || list_length(parse.groupingSets) > 1 || parse.hasWindowFuncs) {
    return;
  }
  // Reject if query contains any CTEs; there's no way to build an indexscan
  // on one so we couldn't succeed here.  (If the CTEs are unreferenced,
  // that's not true, but it doesn't seem worth expending cycles to check.)
  if (parse.cteList) {
    return;
  }
  // We also restrict the query to reference exactly one table, since join
  // conditions can't be handled reasonably.  (We could perhaps handle a
  // query containing cartesian-product joins, but it hardly seems worth the
  // trouble.)  However, the single table could be buried in several levels
  // of FromExpr due to subqueries.  Note the "single" table could be an
  // inheritance parent, too, including the case of a UNION ALL subquery
  // that's been flattened to an appendrel.
  jtnode = parse.jointree;
  while ((jtnode as any as Node).type === T_FromExpr) {
    if (list_length(jtnode.fromlist) !== 1) {
      return;
    }
    jtnode = list_nth_cell(jtnode.fromlist, 0).ptr_value;
  }
  if ((jtnode as any as Node).type !== T_RangeTblRef) {
    return;
  }
  rtr = jtnode as any as RangeTblRef;
  rte = root.simple_rte_array ? root.simple_rte_array[rtr.rtindex] : list_nth(root.parse.rtable, rtr.rtindex - 1);
  if (rte.rtekind === RTE_RELATION) {
  // ordinary relation, ok
  } else if (rte.rtekind === RTE_SUBQUERY && rte.inh) {
  } else {
    // flattened UNION ALL subquery, ok
    return;
  }
  // Examine all the aggregates and verify all are MIN/MAX aggregates.  Stop
  // as soon as we find one that isn't.
  aggs_list[0] = null;
  if (!can_minmax_aggs(root, aggs_list)) {
    return;
  }
  // OK, there is at least the possibility of performing the optimization.
  // Build an access path for each aggregate.  If any of the aggregates
  // prove to be non-indexable, give up; there is no point in optimizing
  // just some of them.
  for (let lc__state = { l: aggs_list[0], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const mminfo: MinMaxAggInfo = lc.ptr_value;
    let eqop: Oid = 0;
    const reverse = [false];
    // We'll need the equality operator that goes with the aggregate's
    // ordering operator.
    eqop = get_equality_op_for_ordering_op(mminfo.aggsortop, reverse);
    if (eqop === 0) { // shouldn't happen
      throw elog(21, $c, 166, 'preprocess_minmax_aggregates')("could not find equality operator for ordering operator %u", mminfo.aggsortop);
    }
    // We can use either an ordering that gives NULLS FIRST or one that
    // gives NULLS LAST; furthermore there's unlikely to be much
    // performance difference between them, so it doesn't seem worth
    // costing out both ways if we get a hit on the first one.  NULLS
    // FIRST is more likely to be available if the operator is a
    // reverse-sort operator, so try that first if reverse.
    if (build_minmax_path(root, mminfo, eqop, mminfo.aggsortop, reverse[0], reverse[0])) {
      continue;
    }
    if (build_minmax_path(root, mminfo, eqop, mminfo.aggsortop, reverse[0], !reverse[0])) {
      continue;
    }
    // No indexable path for this aggregate, so fail
    return;
  }
  // OK, we can do the query this way.  Prepare to create a MinMaxAggPath
  // node.
  //
  // First, create an output Param node for each agg.  (If we end up not
  // using the MinMaxAggPath, we'll waste a PARAM_EXEC slot for each agg,
  // which is not worth worrying about.  We can't wait till create_plan time
  // to decide whether to make the Param, unfortunately.)
  for (let lc__state = { l: aggs_list[0], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const mminfo: MinMaxAggInfo = lc.ptr_value;
    mminfo.param = SS_make_initplan_output_param(root, exprType(mminfo.target as any as Node), -1, exprCollation(mminfo.target as any as Node));
  }
  // Create a MinMaxAggPath node with the appropriate estimated costs and
  // other needed data, and add it to the UPPERREL_GROUP_AGG upperrel, where
  // it will compete against the standard aggregate implementation.  (It
  // will likely always win, but we need not assume that here.)
  //
  // Note: grouping_planner won't have created this upperrel yet, but it's
  // fine for us to create it first.  We will not have inserted the correct
  // consider_parallel value in it, but MinMaxAggPath paths are currently
  // never parallel-safe anyway, so that doesn't matter.  Likewise, it
  // doesn't matter that we haven't filled FDW-related fields in the rel.
  // Also, because there are no rowmarks, we know that the processed_tlist
  // doesn't need to change anymore, so making the pathtarget now is safe.
  grouped_rel = fetch_upper_rel(root, UPPERREL_GROUP_AGG, null);
  add_path(grouped_rel, create_minmaxagg_path(root, grouped_rel, set_pathtarget_cost_width(root, make_pathtarget_from_tlist(root.processed_tlist)), aggs_list[0], parse.havingQual as any as List));
}

/**
 * can_minmax_aggs
 *   Examine all the aggregates in the query, and check if they are
 *   all MIN/MAX aggregates.  If so, build a list of MinMaxAggInfo
 *   nodes for them.
 *
 * Returns false if a non-MIN/MAX aggregate is found, true otherwise.
 */
export function can_minmax_aggs(root: PlannerInfo, context: Arr<List>): boolean {
  let lc: ListCell = null;
  // This function used to have to scan the query for itself, but now we can
  // just thumb through the AggInfo list made by preprocess_aggrefs.
  for (let lc__state = { l: root.agginfos, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const agginfo: AggInfo = lc.ptr_value;
    const aggref: Aggref = list_nth_cell(agginfo.aggrefs, 0).ptr_value;
    let aggsortop: Oid = 0;
    let curTarget: TargetEntry = null;
    let mminfo: MinMaxAggInfo = null;
    if (list_length(aggref.args) !== 1) {
      return false; // it couldn't be MIN/MAX
    }
    // ORDER BY is usually irrelevant for MIN/MAX, but it can change the
    // outcome if the aggsortop's operator class recognizes non-identical
    // values as equal.  For example, 4.0 and 4.00 are equal according to
    // numeric_ops, yet distinguishable.  If MIN() receives more than one
    // value equal to 4.0 and no value less than 4.0, it is unspecified
    // which of those equal values MIN() returns.  An ORDER BY expression
    // that differs for each of those equal values of the argument
    // expression makes the result predictable once again.  This is a
    // niche requirement, and we do not implement it with subquery paths.
    // In any case, this test lets us reject ordered-set aggregates
    // quickly.
    if (aggref.aggorder !== null) {
      return false;
    }
    // note: we do not care if DISTINCT is mentioned ...
    // We might implement the optimization when a FILTER clause is present
    // by adding the filter to the quals of the generated subquery.  For
    // now, just punt.
    if (aggref.aggfilter !== null) {
      return false;
    }
    aggsortop = fetch_agg_sort_op(aggref.aggfnoid);
    if (aggsortop === 0) {
      return false; // not a MIN/MAX aggregate
    }
    curTarget = list_nth_cell(aggref.args, 0).ptr_value;
    if (contain_mutable_functions(curTarget.expr as any as Node)) {
      return false; // not potentially indexable
    }
    if (type_is_rowtype(exprType(curTarget.expr as any as Node))) {
      return false; // IS NOT NULL would have weird semantics
    }
    mminfo = makeNode(MinMaxAggInfo, T_MinMaxAggInfo);
    mminfo.aggfnoid = aggref.aggfnoid;
    mminfo.aggsortop = aggsortop;
    mminfo.target = curTarget.expr;
    mminfo.subroot = null; // don't compute path yet
    mminfo.path = null;
    mminfo.pathcost = 0;
    mminfo.param = null;
    context[0] = lappend(context[0], mminfo);
  }
  return true;
}

/**
 * build_minmax_path
 *   Given a MIN/MAX aggregate, try to build an indexscan Path it can be
 *   optimized with.
 *
 * If successful, stash the best path in *mminfo and return true.
 * Otherwise, return false.
 */
export function build_minmax_path(root: PlannerInfo, mminfo: MinMaxAggInfo, eqop: Oid, sortop: Oid, reverse_sort: boolean, nulls_first: boolean): boolean {
  let subroot: PlannerInfo = null;
  let parse: Query = null;
  let tle: TargetEntry = null;
  let tlist: List = null;
  let ntest: NullTest = null;
  let sortcl: SortGroupClause = null;
  let final_rel: RelOptInfo = null;
  let sorted_path: Path = null;
  let path_cost: Cost = 0;
  let path_fraction: number = 0;
  // We are going to construct what is effectively a sub-SELECT query, so
  // clone the current query level's state and adjust it to make it look
  // like a subquery.  Any outer references will now be one level higher
  // than before.  (This means that when we are done, there will be no Vars
  // of level 1, which is why the subquery can become an initplan.)
  subroot = new PlannerInfo();
  subroot.$set(root);
  subroot.query_level = (subroot.query_level + 1) >>> 0;
  subroot.parent_root = root;
  subroot.plan_name = choose_plan_name(root.glob, $("minmax"), true);
  subroot.alternative_plan_name = root.plan_name;
  // reset subplan-related stuff
  subroot.plan_params = null;
  subroot.outer_params = null;
  subroot.init_plans = null;
  subroot.agginfos = null;
  subroot.aggtransinfos = null;
  subroot.parse = parse = copyObjectImpl(root.parse);
  IncrementVarSublevelsUp(parse as any as Node, 1, 1);
  // append_rel_list might contain outer Vars?
  subroot.append_rel_list = copyObjectImpl(root.append_rel_list);
  IncrementVarSublevelsUp(subroot.append_rel_list as any as Node, 1, 1);
  // There shouldn't be any OJ info to translate, as yet
  // and we haven't made equivalence classes, either
  // and we haven't created PlaceHolderInfos, either
  // Generate modified query of the form
  //   (SELECT col FROM tab
  //    WHERE col IS NOT NULL AND existing-quals
  //    ORDER BY col ASC/DESC
  //    LIMIT 1)
  // single tlist entry that is the aggregate target
  tle = makeTargetEntry(copyObjectImpl(mminfo.target), 1, pstrdup($("agg_target")), false);
  tlist = list_make1_impl(T_List, list_make_ptr_cell(tle));
  subroot.processed_tlist = parse.targetList = tlist;
  // No HAVING, no DISTINCT, no aggregates anymore
  parse.havingQual = null;
  subroot.hasHavingQual = false;
  parse.distinctClause = null;
  parse.hasDistinctOn = false;
  parse.hasAggs = false;
  // Build "target IS NOT NULL" expression
  ntest = makeNode(NullTest, T_NullTest);
  ntest.nulltesttype = IS_NOT_NULL;
  ntest.arg = copyObjectImpl(mminfo.target);
  // we checked it wasn't a rowtype in can_minmax_aggs
  ntest.argisrow = false;
  ntest.location = -1;
  // User might have had that in WHERE already
  if (!list_member(parse.jointree.quals as any as List, ntest)) {
    parse.jointree.quals = lcons(ntest, parse.jointree.quals as any as List) as any as Node;
  }
  // Build suitable ORDER BY clause
  sortcl = makeNode(SortGroupClause, T_SortGroupClause);
  sortcl.tleSortGroupRef = assignSortGroupRef(tle, subroot.processed_tlist);
  sortcl.eqop = eqop;
  sortcl.sortop = sortop;
  sortcl.reverse_sort = reverse_sort;
  sortcl.nulls_first = nulls_first;
  sortcl.hashable = false; // no need to make this accurate
  parse.sortClause = list_make1_impl(T_List, list_make_ptr_cell(sortcl));
  // set up expressions for LIMIT 1
  parse.limitOffset = null;
  parse.limitCount = makeConst(INT8OID, -1, InvalidOid, 8, Int64GetDatum(1n), false, true) as any as Node;
  parse.limitOption = LIMIT_OPTION_COUNT;
  // Generate the best paths for this query, telling query_planner that we
  // have LIMIT 1.
  subroot.tuple_fraction = 1;
  subroot.limit_tuples = 1;
  final_rel = query_planner(subroot, minmax_qp_callback, null);
  // Since we didn't go through subquery_planner() to handle the subquery,
  // we have to do some of the same cleanup it would do, in particular cope
  // with params and initplans used within this subquery.  (This won't
  // matter if we end up not using the subplan.)
  SS_identify_outer_params(subroot);
  SS_charge_for_initplans(subroot, final_rel);
  // Get the best presorted path, that being the one that's cheapest for
  // fetching just one row.  If there's no such path, fail.
  if (final_rel.rows > 1) {
    path_fraction = 1 / final_rel.rows;
  } else {
    path_fraction = 1;
  }
  sorted_path = get_cheapest_fractional_path_for_pathkeys(final_rel.pathlist, subroot.query_pathkeys, null, path_fraction);
  if (sorted_path === null) {
    return false;
  }
  // The path might not return exactly what we want, so fix that.  (We
  // assume that this won't change any conclusions about which was the
  // cheapest path.)
  sorted_path = apply_projection_to_path(subroot, final_rel, sorted_path, set_pathtarget_cost_width(subroot, make_pathtarget_from_tlist(subroot.processed_tlist)));
  // Determine cost to get just the first row of the presorted path.
  //
  // Note: cost calculation here should match
  // compare_fractional_path_costs().
  path_cost = sorted_path.startup_cost + path_fraction * (sorted_path.total_cost - sorted_path.startup_cost);
  // Save state for further processing
  mminfo.subroot = subroot;
  mminfo.path = sorted_path;
  mminfo.pathcost = path_cost;
  return true;
}

/** Compute query_pathkeys and other pathkeys during query_planner() */
export function minmax_qp_callback(root: PlannerInfo, extra: any): void {
  root.group_pathkeys = null;
  root.window_pathkeys = null;
  root.distinct_pathkeys = null;
  root.sort_pathkeys = make_pathkeys_for_sortclauses(root, root.parse.sortClause, root.parse.targetList);
  root.query_pathkeys = root.sort_pathkeys;
}

/**
 * Get the OID of the sort operator, if any, associated with an aggregate.
 * Returns InvalidOid if there is no such operator.
 */
export function fetch_agg_sort_op(aggfnoid: Oid): Oid {
  let aggTuple: HeapTupleData = null;
  let aggform: FormData_pg_aggregate = null;
  let aggsortop: Oid = 0;
  // fetch aggregate entry from pg_aggregate
  aggTuple = SearchSysCache1(AGGFNOID, ObjectIdGetDatum(aggfnoid));
  if (aggTuple === null) {
    return InvalidOid;
  }
  aggform = FormData_pg_aggregate.of(GETSTRUCT(aggTuple));
  aggsortop = aggform.aggsortop;
  ReleaseSysCache(aggTuple);
  // Check the aggregate's pg_proc entry to verify input type = result type;
  // if not, report that there is no sortop.  This guards against incorrect
  // usage of the SORTOP option.
  if (aggsortop !== 0) {
    let rettype: Oid = 0;
    const argtypes = [null] as Arr<Arr<Oid>>;
    const nargs = [0];
    rettype = get_func_signature(aggfnoid, argtypes, nargs);
    if (nargs[0] !== 1 || rettype !== argtypes[0][0]) {
      aggsortop = InvalidOid;
    }
    pfree(argtypes[0]);
  }
  return aggsortop;
}

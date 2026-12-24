// prepunion.c
//   Routines to plan set-operation queries.  The filename is a leftover
//   from a time when only UNIONs were implemented.
//
// There are two code paths in the planner for set-operation queries.
// If a subquery consists entirely of simple UNION ALL operations, it
// is converted into an "append relation".  Otherwise, it is handled
// by the general code in this module (plan_set_operations and its
// subroutines).  There is some support code here for the append-relation
// case, but most of the heavy lifting for that is done elsewhere,
// notably in prepjointree.c and allpaths.c.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/prep/prepunion.c
import { bms_add_members, bms_union } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { equal } from '../../nodes/equalfuncs.ts';
import { lappend, lappend_int, lcons, list_delete_first, list_make1_impl, list_make2_impl } from '../../nodes/list.ts';
import { makeTargetEntry, makeVar } from '../../nodes/makefuncs.ts';
import { applyRelabelType, exprCollation, exprType, exprTypmod } from '../../nodes/nodeFuncs.ts';
import { enable_incremental_sort, enable_parallel_append, max_parallel_workers_per_gather, set_pathtarget_cost_width, set_subquery_size_estimates } from '../path/costsize.ts';
import { add_setop_child_rel_equivalences } from '../path/equivclass.ts';
import { is_dummy_rel, mark_dummy_rel } from '../path/joinrels.ts';
import { convert_subquery_pathkeys, get_cheapest_path_for_pathkeys, make_pathkeys_for_sortclauses, pathkeys_contained_in, pathkeys_count_contained_in } from '../path/pathkeys.ts';
import { choose_plan_name, create_upper_paths_hook, subquery_planner } from '../plan/planner.ts';
import { add_partial_path, add_path, apply_projection_to_path, create_agg_path, create_append_path, create_gather_path, create_incremental_sort_path, create_merge_append_path, create_projection_path, create_recursiveunion_path, create_setop_path, create_sort_path, create_subqueryscan_path, create_unique_path, set_cheapest } from '../util/pathnode.ts';
import { build_simple_rel, fetch_upper_rel, setup_simple_rel_arrays } from '../util/relnode.ts';
import { get_tlist_exprs, grouping_is_hashable, grouping_is_sortable, make_pathtarget_from_tlist, make_tlist_from_pathtarget, tlist_same_collations, tlist_same_datatypes } from '../util/tlist.ts';
import { coerce_to_common_type } from '../../parser/parse_coerce.ts';
import { estimate_num_groups } from '../../utils/adt/selfuncs.ts';
import { errcode, errdetail, errmsg } from '../../utils/error/elog.ts';
import { pstrdup } from '../../utils/mmgr/mcxt.ts';
import { AGGSPLIT_SIMPLE, AGG_HASHED, SETOPCMD_EXCEPT, SETOPCMD_EXCEPT_ALL, SETOPCMD_INTERSECT, SETOPCMD_INTERSECT_ALL, SETOP_HASHED, SETOP_SORTED, T_Const, T_List, T_RangeTblRef, T_SetOperationStmt } from '../../../include/nodes/nodes.ts';
import { RTE_SUBQUERY, SETOP_EXCEPT, SETOP_INTERSECT, SETOP_UNION } from '../../../include/nodes/parsenodes.ts';
import { RELOPT_UPPER_REL, TOTAL_COST, UPPERREL_FINAL, UPPERREL_SETOP } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_head, list_length, list_make_ptr_cell, list_nth_cell, lnext } from '../../../include/nodes/pg_list.inline.ts';
import { COERCE_IMPLICIT_CAST } from '../../../include/nodes/primnodes.ts';
import { AppendPathInput } from '../../../include/optimizer/pathnode.ts';
import { pg_leftmost_one_pos32 } from '../../../include/port/pg_bitutils.inline.ts';
import { $, Arr, Ptr, numbers, toInt16, typed } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { rint } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { Index } from '../../../include/c.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { Node, SetOpCmd } from '../../../include/nodes/nodes.ts';
import type { Query, RangeTblEntry, SetOperationStmt, SortGroupClause } from '../../../include/nodes/parsenodes.ts';
import type { Path, PathTarget, PlannerInfo, RelOptInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, ForFourState, ForThreeState, List } from '../../../include/nodes/pg_list.ts';
import type { Expr, RangeTblRef, TargetEntry } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'prepunion.c';

/**
 * plan_set_operations
 *
 *   Plans the queries for a tree of set operations (UNION/INTERSECT/EXCEPT)
 *
 * This routine only deals with the setOperations tree of the given query.
 * Any top-level ORDER BY requested in root->parse->sortClause will be handled
 * when we return to grouping_planner; likewise for LIMIT.
 *
 * What we return is an "upperrel" RelOptInfo containing at least one Path
 * that implements the set-operation tree.  In addition, root->processed_tlist
 * receives a targetlist representing the output of the topmost setop node.
 */
export function plan_set_operations(root: PlannerInfo): RelOptInfo {
  const parse: Query = root.parse;
  const topop: SetOperationStmt = parse.setOperations as any as SetOperationStmt;
  let node: Node = null;
  let leftmostRTE: RangeTblEntry = null;
  let leftmostQuery: Query = null;
  let setop_rel: RelOptInfo = null;
  const top_tlist = [null] as Arr<List>;
  // check for unsupported stuff
  // In the outer query level, equivalence classes are limited to classes
  // which define that the top-level target entry is equivalent to the
  // corresponding child target entry.  There won't be any equivalence class
  // merging.  Mark that merging is complete to allow us to make pathkeys.
  root.ec_merging_done = true;
  // We'll need to build RelOptInfos for each of the leaf subqueries, which
  // are RTE_SUBQUERY rangetable entries in this Query.  Prepare the index
  // arrays for those, and for AppendRelInfos in case they're needed.
  setup_simple_rel_arrays(root);
  // Find the leftmost component Query.  We need to use its column names for
  // all generated tlists (else SELECT INTO won't work right).
  node = topop.larg;
  while (node !== null && node.type === T_SetOperationStmt) {
    node = (node as any as SetOperationStmt).larg;
  }
  leftmostRTE = root.simple_rte_array[(node as any as RangeTblRef).rtindex];
  leftmostQuery = leftmostRTE.subquery;
  // If the topmost node is a recursive union, it needs special processing.
  if (root.hasRecursion) {
    setop_rel = generate_recursion_path(topop, root, leftmostQuery.targetList, top_tlist);
  } else {
    const trivial_tlist = [false];
    // Recurse on setOperations tree to generate paths for set ops. The
    // final output paths should have just the column types shown as the
    // output from the top-level node.
    setop_rel = recurse_set_operations(topop as any as Node, root, null, topop.colTypes, topop.colCollations, leftmostQuery.targetList, top_tlist, trivial_tlist);
    // no parent
  }
  // Must return the built tlist into root->processed_tlist.
  root.processed_tlist = top_tlist[0];
  return setop_rel;
}

/**
 * recurse_set_operations
 *   Recursively handle one step in a tree of set operations
 *
 * setOp: current step (could be a SetOperationStmt or a leaf RangeTblRef)
 * parentOp: parent step, or NULL if none (but see below)
 * colTypes: OID list of set-op's result column datatypes
 * colCollations: OID list of set-op's result column collations
 * refnames_tlist: targetlist to take column names from
 *
 * parentOp should be passed as NULL unless that step is interested in
 * getting sorted output from this step.  ("Sorted" means "sorted according
 * to the default btree opclasses of the result column datatypes".)
 *
 * Returns a RelOptInfo for the subtree, as well as these output parameters:
 * *pTargetList: receives the fully-fledged tlist for the subtree's top plan
 * *istrivial_tlist: true if, and only if, datatypes between parent and child
 * match.
 *
 * If setOp is a leaf node, this function plans the sub-query but does
 * not populate the pathlist of the returned RelOptInfo.  The caller will
 * generate SubqueryScan paths using useful path(s) of the subquery (see
 * build_setop_child_paths).  But this function does build the paths for
 * set-operation nodes.
 *
 * The pTargetList output parameter is mostly redundant with the pathtarget
 * of the returned RelOptInfo, but for the moment we need it because much of
 * the logic in this file depends on flag columns being marked resjunk.
 * XXX Now that there are no flag columns and hence no resjunk columns, we
 * could probably refactor this file to deal only in pathtargets.
 *
 * We don't have to care about typmods here: the only allowed difference
 * between set-op input and output typmods is input is a specific typmod
 * and output is -1, and that does not require a coercion.
 */
export function recurse_set_operations(setOp: Node, root: PlannerInfo, parentOp: SetOperationStmt, colTypes: List, colCollations: List, refnames_tlist: List, pTargetList: Arr<List>, istrivial_tlist: Arr<boolean>): RelOptInfo {
  let rel: RelOptInfo = null;
  istrivial_tlist[0] = true; // for now
  // Guard against stack overflow due to overly complex setop nests
  check_stack_depth();
  if (setOp.type === T_RangeTblRef) {
    const rtr: RangeTblRef = setOp as any as RangeTblRef;
    const rte: RangeTblEntry = root.simple_rte_array[rtr.rtindex];
    const subquery: Query = rte.subquery;
    let subroot: PlannerInfo = null;
    let tlist: List = null;
    const trivial_tlist = [false];
    let plan_name: Ptr = null;
    // Build a RelOptInfo for this leaf subquery.
    rel = build_simple_rel(root, rtr.rtindex, null);
    // plan_params should not be in use in current query level
    // Generate a subroot and Paths for the subquery.  If we have a
    // parentOp, pass that down to encourage subquery_planner to consider
    // suitably-sorted Paths.
    plan_name = choose_plan_name(root.glob, $("setop"), true);
    subroot = rel.subroot = subquery_planner(root.glob, subquery, plan_name, root, null, false, root.tuple_fraction, parentOp);
    // It should not be possible for the primitive query to contain any
    // cross-references to other primitive queries in the setop tree.
    if (root.plan_params) {
      throw elog(21, $c, 262, 'recurse_set_operations')("unexpected outer reference in set operation subquery");
    }
    // Figure out the appropriate target list for this subquery.
    tlist = generate_setop_tlist(colTypes, colCollations, rtr.rtindex >>> 0, true, subroot.processed_tlist, refnames_tlist, trivial_tlist);
    rel.reltarget = set_pathtarget_cost_width(root, make_pathtarget_from_tlist(tlist));
    // Return the fully-fledged tlist to caller, too
    pTargetList[0] = tlist;
    istrivial_tlist[0] = trivial_tlist[0];
  } else if (setOp.type === T_SetOperationStmt) {
    const op: SetOperationStmt = setOp as any as SetOperationStmt;
    // UNIONs are much different from INTERSECT/EXCEPT
    if (op.op === SETOP_UNION) {
      rel = generate_union_paths(op, root, refnames_tlist, pTargetList);
    } else {
      rel = generate_nonunion_paths(op, root, refnames_tlist, pTargetList);
    }
    // If necessary, add a Result node to project the caller-requested
    // output columns.
    //
    // XXX you don't really want to know about this: setrefs.c will apply
    // fix_upper_expr() to the Result node's tlist. This would fail if the
    // Vars generated by generate_setop_tlist() were not exactly equal()
    // to the corresponding tlist entries of the subplan. However, since
    // the subplan was generated by generate_union_paths() or
    // generate_nonunion_paths(), and hence its tlist was generated by
    // generate_append_tlist() or generate_setop_tlist(), this will work.
    // We just tell generate_setop_tlist() to use varno 0.
    if (!tlist_same_datatypes(pTargetList[0], colTypes, false) || !tlist_same_collations(pTargetList[0], colCollations, false)) {
      let target: PathTarget = null;
      const trivial_tlist = [false];
      let lc: ListCell = null;
      pTargetList[0] = generate_setop_tlist(colTypes, colCollations, 0, false, pTargetList[0], refnames_tlist, trivial_tlist);
      istrivial_tlist[0] = trivial_tlist[0];
      target = set_pathtarget_cost_width(root, make_pathtarget_from_tlist(pTargetList[0]));
      // Apply projection to each path
      for (let lc__state = { l: rel.pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const subpath: Path = lc.ptr_value;
        let path: Path = null;
        path = apply_projection_to_path(root, subpath.parent, subpath, target);
        // If we had to add a Result, path is different from subpath
        if (path !== subpath) {
          lc.ptr_value = path;
        }
      }
      // Apply projection to each partial path
      for (let lc__state = { l: rel.partial_pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const subpath: Path = lc.ptr_value;
        let path: Path = null;
        // avoid apply_projection_to_path, in case of multiple refs
        path = create_projection_path(root, subpath.parent, subpath, target);
        lc.ptr_value = path;
      }
    }
    postprocess_setop_rel(root, rel);
  } else {
    throw elog(21, $c, 352, 'recurse_set_operations')("unrecognized node type: %d", setOp.type | 0);
    pTargetList[0] = null;
    rel = null; // keep compiler quiet
  }
  return rel;
}

/** Generate paths for a recursive UNION node */
export function generate_recursion_path(setOp: SetOperationStmt, root: PlannerInfo, refnames_tlist: List, pTargetList: Arr<List>): RelOptInfo {
  let result_rel: RelOptInfo = null;
  let path: Path = null;
  let lrel: RelOptInfo = null;
  let rrel: RelOptInfo = null;
  let lpath: Path = null;
  let rpath: Path = null;
  const lpath_tlist = [null] as Arr<List>;
  const lpath_trivial_tlist = [false];
  const rpath_tlist = [null] as Arr<List>;
  const rpath_trivial_tlist = [false];
  let tlist: List = null;
  let groupList: List = null;
  let dNumGroups: number = 0;
  // Parser should have rejected other cases
  if (setOp.op !== SETOP_UNION) {
    throw elog(21, $c, 385, 'generate_recursion_path')("only UNION queries can be recursive");
  }
  // Worktable ID should be assigned
  // Unlike a regular UNION node, process the left and right inputs
  // separately without any intention of combining them into one Append.
  lrel = recurse_set_operations(setOp.larg, root, null, setOp.colTypes, setOp.colCollations, refnames_tlist, lpath_tlist, lpath_trivial_tlist);
  // no value in sorted results
  if (lrel.rtekind === RTE_SUBQUERY) {
    build_setop_child_paths(root, lrel, lpath_trivial_tlist[0], lpath_tlist[0], null, null);
  }
  lpath = lrel.cheapest_total_path;
  // The right path will want to look at the left one ...
  root.non_recursive_path = lpath;
  rrel = recurse_set_operations(setOp.rarg, root, null, setOp.colTypes, setOp.colCollations, refnames_tlist, rpath_tlist, rpath_trivial_tlist);
  // no value in sorted results
  if (rrel.rtekind === RTE_SUBQUERY) {
    build_setop_child_paths(root, rrel, rpath_trivial_tlist[0], rpath_tlist[0], null, null);
  }
  rpath = rrel.cheapest_total_path;
  root.non_recursive_path = null;
  // Generate tlist for RecursiveUnion path node --- same as in Append cases
  tlist = generate_append_tlist(setOp.colTypes, setOp.colCollations, list_make2_impl(T_List, list_make_ptr_cell(lpath_tlist[0]), list_make_ptr_cell(rpath_tlist[0])), refnames_tlist);
  pTargetList[0] = tlist;
  // Build result relation.
  result_rel = fetch_upper_rel(root, UPPERREL_SETOP, bms_union(lrel.relids, rrel.relids));
  result_rel.reltarget = set_pathtarget_cost_width(root, make_pathtarget_from_tlist(tlist));
  // If UNION, identify the grouping operators
  if (setOp.all) {
    groupList = null;
    dNumGroups = 0;
  } else {
    // Identify the grouping semantics
    groupList = generate_setop_grouplist(setOp, tlist);
    // We only support hashing here
    if (!grouping_is_hashable(groupList)) {
      throw ereport(21, $c, 446, 'generate_recursion_path')(errcode(1088), errmsg("could not implement recursive UNION"), errdetail("All column datatypes must be hashable."));
    }
    // For the moment, take the number of distinct groups as equal to the
    // total input size, ie, the worst case.
    dNumGroups = lpath.rows + rpath.rows * 10;
  }
  // And make the path node.
  path = create_recursiveunion_path(root, result_rel, lpath, rpath, result_rel.reltarget, groupList, root.wt_param_id, dNumGroups);
  add_path(result_rel, path);
  postprocess_setop_rel(root, result_rel);
  return result_rel;
}

/**
 * build_setop_child_paths
 *   Build paths for the set op child relation denoted by 'rel'.
 *
 * 'rel' is an RTE_SUBQUERY relation.  We have already generated paths within
 * the subquery's subroot; the task here is to create SubqueryScan paths for
 * 'rel', representing scans of the useful subquery paths.
 *
 * interesting_pathkeys: if not NIL, also include paths that suit these
 * pathkeys, sorting any unsorted paths as required.
 * *pNumGroups: if not NULL, we estimate the number of distinct groups
 * in the result, and store it there.
 */
export function build_setop_child_paths(root: PlannerInfo, rel: RelOptInfo, trivial_tlist: boolean, child_tlist: List, interesting_pathkeys: List, pNumGroups: Arr<number>): void {
  let final_rel: RelOptInfo = null;
  const setop_pathkeys: List = rel.subroot.setop_pathkeys;
  let lc: ListCell = null;
  // it can't be a set op child rel if it's not a subquery
  // when sorting is needed, add child rel equivalences
  if (interesting_pathkeys !== null) {
    add_setop_child_rel_equivalences(root, rel, child_tlist, interesting_pathkeys);
  }
  // Mark rel with estimated output rows, width, etc.  Note that we have to
  // do this before generating outer-query paths, else cost_subqueryscan is
  // not happy.
  set_subquery_size_estimates(root, rel);
  // Since we may want to add a partial path to this relation, we must set
  // its consider_parallel flag correctly.
  final_rel = fetch_upper_rel(rel.subroot, UPPERREL_FINAL, null);
  rel.consider_parallel = final_rel.consider_parallel;
  // Generate subquery scan paths for any interesting path in final_rel
  for (let lc__state = { l: final_rel.pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let subpath: Path = lc.ptr_value;
    let pathkeys: List = null;
    const cheapest_input_path: Path = final_rel.cheapest_total_path;
    let is_sorted: boolean = false;
    const presorted_keys = [0];
    // If the input rel is dummy, propagate that to this query level
    if (is_dummy_rel(final_rel)) {
      mark_dummy_rel(rel);
      continue;
    }
    // Include the cheapest path as-is so that the set operation can be
    // cheaply implemented using a method which does not require the input
    // to be sorted.
    if (subpath === cheapest_input_path) {
      // Convert subpath's pathkeys to outer representation
      pathkeys = convert_subquery_pathkeys(root, rel, subpath.pathkeys, make_tlist_from_pathtarget(subpath.pathtarget));
      // Generate outer path using this subpath
      add_path(rel, create_subqueryscan_path(root, rel, subpath, trivial_tlist, pathkeys, null));
    }
    // skip dealing with sorted paths if the setop doesn't need them
    if (interesting_pathkeys === null) {
      continue;
    }
    // Create paths to suit final sort order required for setop_pathkeys.
    // Here we'll sort the cheapest input path (if not sorted already) and
    // incremental sort any paths which are partially sorted.
    is_sorted = pathkeys_count_contained_in(setop_pathkeys, subpath.pathkeys, presorted_keys);
    if (!is_sorted) {
      const limittuples: number = rel.subroot.limit_tuples;
      // Try at least sorting the cheapest path and also try
      // incrementally sorting any path which is partially sorted
      // already (no need to deal with paths which have presorted keys
      // when incremental sort is disabled unless it's the cheapest
      // input path).
      if (subpath !== cheapest_input_path && (presorted_keys[0] === 0 || !enable_incremental_sort)) {
        continue;
      }
      // We've no need to consider both a sort and incremental sort.
      // We'll just do a sort if there are no presorted keys and an
      // incremental sort when there are presorted keys.
      if (presorted_keys[0] === 0 || !enable_incremental_sort) {
        subpath = create_sort_path(rel.subroot, final_rel, subpath, setop_pathkeys, limittuples);
      } else {
        subpath = create_incremental_sort_path(rel.subroot, final_rel, subpath, setop_pathkeys, presorted_keys[0], limittuples);
      }
    }
    // subpath is now sorted, so add it to the pathlist.  We already added
    // the cheapest_input_path above, so don't add it again unless we just
    // sorted it.
    if (subpath !== cheapest_input_path) {
      // Convert subpath's pathkeys to outer representation
      pathkeys = convert_subquery_pathkeys(root, rel, subpath.pathkeys, make_tlist_from_pathtarget(subpath.pathtarget));
      // Generate outer path using this subpath
      add_path(rel, create_subqueryscan_path(root, rel, subpath, trivial_tlist, pathkeys, null));
    }
  }
  // if consider_parallel is false, there should be no partial paths
  // If we have a partial path for the child relation, we can use that to
  // build a partial path for this relation.  But there's no point in
  // considering any path but the cheapest.
  if (rel.consider_parallel && rel.lateral_relids === null && final_rel.partial_pathlist !== null) {
    let partial_subpath: Path = null;
    let partial_path: Path = null;
    partial_subpath = list_nth_cell(final_rel.partial_pathlist, 0).ptr_value;
    partial_path = create_subqueryscan_path(root, rel, partial_subpath, trivial_tlist, null, null);
    add_partial_path(rel, partial_path);
  }
  postprocess_setop_rel(root, rel);
  // Estimate number of groups if caller wants it.  If the subquery used
  // grouping or aggregation, its output is probably mostly unique anyway;
  // otherwise do statistical estimation.
  //
  // XXX you don't really want to know about this: we do the estimation
  // using the subroot->parse's original targetlist expressions, not the
  // subroot->processed_tlist which might seem more appropriate.  The reason
  // is that if the subquery is itself a setop, it may return a
  // processed_tlist containing "varno 0" Vars generated by
  // generate_append_tlist, and those would confuse estimate_num_groups
  // mightily.  We ought to get rid of the "varno 0" hack, but that requires
  // a redesign of the parsetree representation of setops, so that there can
  // be an RTE corresponding to each setop's output. Note, we use this not
  // subquery's targetlist but subroot->parse's targetlist, because it was
  // revised by self-join removal.  subquery's targetlist might contain the
  // references to the removed relids.
  if (pNumGroups) {
    const subroot: PlannerInfo = rel.subroot;
    const subquery: Query = subroot.parse;
    if (subquery.groupClause !== null || subquery.groupingSets !== null || subquery.distinctClause !== null || subroot.hasHavingQual || subquery.hasAggs) {
      pNumGroups[0] = rel.cheapest_total_path.rows;
    } else {
      pNumGroups[0] = estimate_num_groups(subroot, get_tlist_exprs(subroot.parse.targetList, false), rel.cheapest_total_path.rows, null, null);
    }
  }
}

/** Generate paths for a UNION or UNION ALL node */
export function generate_union_paths(op: SetOperationStmt, root: PlannerInfo, refnames_tlist: List, pTargetList: Arr<List>): RelOptInfo {
  let relids: Bitmapset = null;
  let result_rel: RelOptInfo = null;
  let lc: ListCell = null;
  let lc2: ListCell = null;
  let lc3: ListCell = null;
  let partial_paths_valid: boolean = true;
  let consider_parallel: boolean = true;
  let rellist: List = null;
  const tlist_list = [null] as Arr<List>;
  const trivial_tlist_list = [null] as Arr<List>;
  let tlist: List = null;
  let groupList: List = null;
  let apath: Path = null;
  let gpath: Path = null;
  let try_sorted: boolean = false;
  let union_pathkeys: List = null;
  // If any of my children are identical UNION nodes (same op, all-flag, and
  // colTypes/colCollations) then they can be merged into this node so that
  // we generate only one Append/MergeAppend and unique-ification for the
  // lot.  Recurse to find such nodes.
  rellist = plan_union_children(root, op, refnames_tlist, tlist_list, trivial_tlist_list);
  // Generate tlist for Append/MergeAppend plan node.
  //
  // The tlist for an Append plan isn't important as far as the Append is
  // concerned, but we must make it look real anyway for the benefit of the
  // next plan level up.
  tlist = generate_append_tlist(op.colTypes, op.colCollations, tlist_list[0], refnames_tlist);
  pTargetList[0] = tlist;
  // For UNIONs (not UNION ALL), try sorting, if sorting is possible
  if (!op.all) {
    // Identify the grouping semantics
    groupList = generate_setop_grouplist(op, tlist);
    if (grouping_is_sortable(op.groupClauses)) {
      try_sorted = true;
      // Determine the pathkeys for sorting by the whole target list
      union_pathkeys = make_pathkeys_for_sortclauses(root, groupList, tlist);
      root.query_pathkeys = union_pathkeys;
    }
  }
  // Now that we've got the append target list, we can build the union child
  // paths.
  for (let lc__state = { l1: rellist, l2: trivial_tlist_list[0], l3: tlist_list[0], i: 0 } as ForThreeState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, lc2 = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, lc3 = lc__state.l3 !== null && lc__state.i < lc__state.l3.length ? ListCell.at(lc__state.l3.elements, lc__state.i) : null, lc !== null && lc2 !== null && lc3 !== null); lc__state.i++) {
    const rel: RelOptInfo = lc.ptr_value;
    const trivial_tlist: boolean = lc2.int_value !== 0;
    const child_tlist: List = lc3.ptr_value;
    // only build paths for the union children
    if (rel.rtekind === RTE_SUBQUERY) {
      build_setop_child_paths(root, rel, trivial_tlist, child_tlist, union_pathkeys, null);
    }
  }
  const partial = new AppendPathInput();
  const ordered = new AppendPathInput();
  const cheapest = new AppendPathInput();
  // Build path lists and relid set.
  for (let lc__state = { l: rellist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rel: RelOptInfo = lc.ptr_value;
    let ordered_path: Path = null;
    // Record the relids so that we can identify the correct
    // UPPERREL_SETOP RelOptInfo below.
    relids = bms_add_members(relids, rel.relids);
    // Skip any UNION children that are proven not to yield any rows
    if (is_dummy_rel(rel)) {
      continue;
    }
    cheapest.subpaths = lappend(cheapest.subpaths, rel.cheapest_total_path);
    if (try_sorted) {
      ordered_path = get_cheapest_path_for_pathkeys(rel.pathlist, union_pathkeys, null, TOTAL_COST, false);
      if (ordered_path !== null) {
        ordered.subpaths = lappend(ordered.subpaths, ordered_path);
      } else {
        // If we can't find a sorted path, just give up trying to
        // generate a list of correctly sorted child paths.  This can
        // happen when type coercion was added to the targetlist due
        // to mismatching types from the union children.
        try_sorted = false;
      }
    }
    if (consider_parallel) {
      if (!rel.consider_parallel) {
        consider_parallel = false;
        partial_paths_valid = false;
      } else if (rel.partial_pathlist === null) {
        partial_paths_valid = false;
      } else {
        partial.partial_subpaths = lappend(partial.partial_subpaths, list_nth_cell(rel.partial_pathlist, 0).ptr_value);
      }
    }
  }
  // Build result relation.
  result_rel = fetch_upper_rel(root, UPPERREL_SETOP, relids);
  result_rel.reltarget = create_setop_pathtarget(root, tlist, cheapest.subpaths);
  result_rel.consider_parallel = consider_parallel;
  result_rel.consider_startup = root.tuple_fraction > 0;
  // If all UNION children were dummy rels, make the resulting rel dummy
  if (cheapest.subpaths === null) {
    mark_dummy_rel(result_rel);
    return result_rel;
  }
  // Append the child results together using the cheapest paths from each
  // union child.
  apath = create_append_path(root, result_rel, cheapest.$clone(), null, null, 0, false, -1);
  // Although we told create_append_path to assign NIL pathkeys to the
  // AppendPath, it may have overridden that (if there's just one surviving
  // child path, it will use that path's pathkeys).  However, createplan.c
  // will fail because the append relation's tlist contains "varno 0" Vars
  // (cf. generate_append_tlist), which won't match what is in the pathkeys.
  // We need to fix that someday, but for now, just force the AppendPath's
  // pathkeys back to NIL.
  apath.pathkeys = null;
  // Estimate number of groups.  For now we just assume the output is unique
  // --- this is certainly true for the UNION case, and we want worst-case
  // estimates anyway.
  result_rel.rows = apath.rows;
  // Now consider doing the same thing using the partial paths plus Append
  // plus Gather.
  if (partial_paths_valid) {
    let papath: Path = null;
    let parallel_workers: number = 0;
    // Find the highest number of workers requested for any subpath.
    for (let lc__state = { l: partial.partial_subpaths, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const subpath: Path = lc.ptr_value;
      parallel_workers = parallel_workers > subpath.parallel_workers ? parallel_workers : subpath.parallel_workers;
    }
    // If the use of parallel append is permitted, always request at least
    // log2(# of children) paths.  We assume it can be useful to have
    // extra workers in this case because they will be spread out across
    // the children.  The precise formula is just a guess; see
    // add_paths_to_append_rel.
    if (enable_parallel_append) {
      parallel_workers = parallel_workers > pg_leftmost_one_pos32(list_length(partial.partial_subpaths) >>> 0) + 1 ? parallel_workers : pg_leftmost_one_pos32(list_length(partial.partial_subpaths) >>> 0) + 1;
      parallel_workers = parallel_workers < max_parallel_workers_per_gather ? parallel_workers : max_parallel_workers_per_gather;
    }
    papath = create_append_path(root, result_rel, partial.$clone(), null, null, parallel_workers, enable_parallel_append, -1);
    // See comment above about pathkeys vs. "varno 0" Vars
    papath.pathkeys = null;
    gpath = create_gather_path(root, result_rel, papath, result_rel.reltarget, null, null);
  }
  if (!op.all) {
    let dNumGroups: number = 0;
    const can_sort: boolean = grouping_is_sortable(groupList);
    const can_hash: boolean = grouping_is_hashable(groupList);
    const first_path: Path = list_nth_cell(cheapest.subpaths, 0).ptr_value;
    // Estimate the number of UNION output rows.  In the case when only a
    // single UNION child remains, we can use estimate_num_groups() on
    // that child.  We must be careful not to do this when that child is
    // the result of some other set operation as the targetlist will
    // contain Vars with varno==0, which estimate_num_groups() wouldn't
    // like.
    if (list_length(cheapest.subpaths) === 1 && first_path.parent.reloptkind !== RELOPT_UPPER_REL) {
      dNumGroups = estimate_num_groups(root, first_path.pathtarget.exprs, first_path.rows, null, null);
    } else {
      // Otherwise, for the moment, take the number of distinct groups
      // as equal to the total input size, i.e., the worst case.  This
      // is too conservative, but it's not clear how to get a decent
      // estimate of the true size.  One should note as well the
      // propensity of novices to write UNION rather than UNION ALL even
      // when they don't expect any duplicates...
      dNumGroups = apath.rows;
    }
    if (can_hash) {
      let path: Path = null;
      // Try a hash aggregate plan on 'apath'.  This is the cheapest
      // available path containing each append child.
      path = create_agg_path(root, result_rel, apath, result_rel.reltarget, AGG_HASHED, AGGSPLIT_SIMPLE, groupList, null, null, dNumGroups);
      add_path(result_rel, path);
      // Try hash aggregate on the Gather path, if valid
      if (gpath !== null) {
        // Hashed aggregate plan --- no sort needed
        path = create_agg_path(root, result_rel, gpath, result_rel.reltarget, AGG_HASHED, AGGSPLIT_SIMPLE, groupList, null, null, dNumGroups);
        add_path(result_rel, path);
      }
    }
    if (can_sort) {
      let path: Path = apath;
      // Try Sort -> Unique on the Append path
      if (groupList !== null) {
        path = create_sort_path(root, result_rel, path, make_pathkeys_for_sortclauses(root, groupList, tlist), -1);
      }
      path = create_unique_path(root, result_rel, path, list_length(path.pathkeys), dNumGroups);
      add_path(result_rel, path);
      // Try Sort -> Unique on the Gather path, if set
      if (gpath !== null) {
        path = gpath;
        path = create_sort_path(root, result_rel, path, make_pathkeys_for_sortclauses(root, groupList, tlist), -1);
        path = create_unique_path(root, result_rel, path, list_length(path.pathkeys), dNumGroups);
        add_path(result_rel, path);
      }
    }
    // Try making a MergeAppend path if we managed to find a path with the
    // correct pathkeys in each union child query.
    if (try_sorted && groupList !== null) {
      let path: Path = null;
      path = create_merge_append_path(root, result_rel, ordered.subpaths, null, union_pathkeys, null);
      // and make the MergeAppend unique
      path = create_unique_path(root, result_rel, path, list_length(tlist), dNumGroups);
      add_path(result_rel, path);
    }
  } else {
    // UNION ALL
    add_path(result_rel, apath);
    if (gpath !== null) {
      add_path(result_rel, gpath);
    }
  }
  return result_rel;
}

/** Generate paths for an INTERSECT, INTERSECT ALL, EXCEPT, or EXCEPT ALL node */
export function generate_nonunion_paths(op: SetOperationStmt, root: PlannerInfo, refnames_tlist: List, pTargetList: Arr<List>): RelOptInfo {
  let result_rel: RelOptInfo = null;
  let lrel: RelOptInfo = null;
  let rrel: RelOptInfo = null;
  const save_fraction: number = root.tuple_fraction;
  let lpath: Path = null;
  let rpath: Path = null;
  let path: Path = null;
  const lpath_tlist = [null] as Arr<List>;
  const rpath_tlist = [null] as Arr<List>;
  let tlist: List = null;
  let groupList: List = null;
  const lpath_trivial_tlist = [false];
  const rpath_trivial_tlist = [false];
  const result_trivial_tlist = [false];
  let nonunion_pathkeys: List = null;
  const dLeftGroups = [0];
  const dRightGroups = [0];
  let dNumGroups: number = 0;
  let dNumOutputRows: number = 0;
  let can_sort: boolean = false;
  let can_hash: boolean = false;
  let cmd: SetOpCmd = 0;
  // Tell children to fetch all tuples.
  root.tuple_fraction = 0;
  // Recurse on children
  lrel = recurse_set_operations(op.larg, root, op, op.colTypes, op.colCollations, refnames_tlist, lpath_tlist, lpath_trivial_tlist);
  rrel = recurse_set_operations(op.rarg, root, op, op.colTypes, op.colCollations, refnames_tlist, rpath_tlist, rpath_trivial_tlist);
  // Generate tlist for SetOp plan node.
  //
  // The tlist for a SetOp plan isn't important so far as the SetOp is
  // concerned, but we must make it look real anyway for the benefit of the
  // next plan level up.
  tlist = generate_setop_tlist(op.colTypes, op.colCollations, 0, false, lpath_tlist[0], refnames_tlist, result_trivial_tlist);
  // We should not have needed any type coercions in the tlist
  pTargetList[0] = tlist;
  // Identify the grouping semantics
  groupList = generate_setop_grouplist(op, tlist);
  // Check whether the operators support sorting or hashing
  can_sort = grouping_is_sortable(groupList);
  can_hash = grouping_is_hashable(groupList);
  if (!can_sort && !can_hash) {
    throw ereport(21, $c, 1136, 'generate_nonunion_paths')(errcode(1088), errmsg("could not implement %s", op.op === SETOP_INTERSECT ? $("INTERSECT") : $("EXCEPT")), errdetail("Some of the datatypes only support hashing, while others only support sorting."));
  }
  // translator: %s is INTERSECT or EXCEPT
  if (can_sort) {
    // Determine the pathkeys for sorting by the whole target list
    nonunion_pathkeys = make_pathkeys_for_sortclauses(root, groupList, tlist);
    root.query_pathkeys = nonunion_pathkeys;
  }
  // Now that we've got all that info, we can build the child paths.
  if (lrel.rtekind === RTE_SUBQUERY) {
    build_setop_child_paths(root, lrel, lpath_trivial_tlist[0], lpath_tlist[0], nonunion_pathkeys, dLeftGroups);
  } else {
    dLeftGroups[0] = lrel.rows;
  }
  if (rrel.rtekind === RTE_SUBQUERY) {
    build_setop_child_paths(root, rrel, rpath_trivial_tlist[0], rpath_tlist[0], nonunion_pathkeys, dRightGroups);
  } else {
    dRightGroups[0] = rrel.rows;
  }
  // Undo effects of forcing tuple_fraction to 0
  root.tuple_fraction = save_fraction;
  // For EXCEPT, we must put the left input first.  For INTERSECT, either
  // order should give the same results, and we prefer to put the smaller
  // input first in order to (a) minimize the size of the hash table in the
  // hashing case, and (b) improve our chances of exploiting the executor's
  // fast path for empty left-hand input.  "Smaller" means the one with the
  // fewer groups.
  if (op.op !== SETOP_EXCEPT && dLeftGroups[0] > dRightGroups[0]) {
    // need to swap the two inputs
    let tmprel: RelOptInfo = null;
    let tmplist: List = null;
    let tmpd: number = 0;
    tmprel = lrel;
    lrel = rrel;
    rrel = tmprel;
    tmplist = lpath_tlist[0];
    lpath_tlist[0] = rpath_tlist[0];
    rpath_tlist[0] = tmplist;
    tmpd = dLeftGroups[0];
    dLeftGroups[0] = dRightGroups[0];
    dRightGroups[0] = tmpd;
  }
  lpath = lrel.cheapest_total_path;
  rpath = rrel.cheapest_total_path;
  // Build result relation.
  result_rel = fetch_upper_rel(root, UPPERREL_SETOP, bms_union(lrel.relids, rrel.relids));
  // Create the PathTarget and set the width accordingly.  For EXCEPT, since
  // the set op result won't contain rows from the rpath, we only account
  // for the width of the lpath.  For INTERSECT, use both input paths.
  if (op.op === SETOP_EXCEPT) {
    result_rel.reltarget = create_setop_pathtarget(root, tlist, list_make1_impl(T_List, list_make_ptr_cell(lpath)));
  } else {
    result_rel.reltarget = create_setop_pathtarget(root, tlist, list_make2_impl(T_List, list_make_ptr_cell(lpath), list_make_ptr_cell(rpath)));
  }
  // Check for provably empty setop inputs and add short-circuit paths.
  if (op.op === SETOP_EXCEPT) {
    // For EXCEPTs, if the left side is dummy then there's no need to
    // inspect the right-hand side as scanning the right to find tuples to
    // remove won't make the left-hand input any more empty.
    if (is_dummy_rel(lrel)) {
      mark_dummy_rel(result_rel);
      return result_rel;
    }
    // Handle EXCEPTs with dummy right input
    if (is_dummy_rel(rrel)) {
      if (op.all) {
        let apath: Path = null;
        const append = new AppendPathInput();
        append.subpaths = list_make1_impl(T_List, list_make_ptr_cell(lpath));
        // EXCEPT ALL: If the right-hand input is dummy then we can
        // simply scan the left-hand input.  To keep createplan.c
        // happy, use a single child Append to handle the translation
        // between the set op targetlist and the targetlist of the
        // left input.  The Append will be removed in setrefs.c.
        apath = create_append_path(root, result_rel, append.$clone(), null, null, 0, false, -1);
        // See comment in generate_union_paths about "varno 0" Vars
        apath.pathkeys = null;
        add_path(result_rel, apath);
        return result_rel;
      }
      // To make EXCEPT with a dummy RHS work means having to
      // deduplicate the left input.  That could be done with
      // AggPaths, but it doesn't seem worth the effort.  Let the
      // normal path generation code below handle this one.
    }
  } else {
    // For INTERSECT, if either input is a dummy rel then we can mark the
    // result_rel as dummy since intersecting with an empty relation can
    // never yield any results.  This is true regardless of INTERSECT or
    // INTERSECT ALL.
    if (is_dummy_rel(lrel) || is_dummy_rel(rrel)) {
      mark_dummy_rel(result_rel);
      return result_rel;
    }
  }
  // Estimate number of distinct groups that we'll need hashtable entries
  // for; this is the size of the left-hand input for EXCEPT, or the smaller
  // input for INTERSECT.  Also estimate the number of eventual output rows.
  // In non-ALL cases, we estimate each group produces one output row; in
  // ALL cases use the relevant relation size.  These are worst-case
  // estimates, of course, but we need to be conservative.
  if (op.op === SETOP_EXCEPT) {
    dNumGroups = dLeftGroups[0];
    dNumOutputRows = op.all ? lpath.rows : dNumGroups;
  } else {
    dNumGroups = dLeftGroups[0];
    dNumOutputRows = op.all ? lpath.rows < rpath.rows ? lpath.rows : rpath.rows : dNumGroups;
  }
  result_rel.rows = dNumOutputRows;
  // Select the SetOpCmd type
  switch (op.op) {
    case SETOP_INTERSECT:
      cmd = (op.all ? SETOPCMD_INTERSECT_ALL : SETOPCMD_INTERSECT) >>> 0;
      break;
    case SETOP_EXCEPT:
      cmd = (op.all ? SETOPCMD_EXCEPT_ALL : SETOPCMD_EXCEPT) >>> 0;
      break;
    default:
      throw elog(21, $c, 1313, 'generate_nonunion_paths')("unrecognized set op: %d", op.op | 0);
      cmd = SETOPCMD_INTERSECT; // keep compiler quiet
      break;
  }
  // If we can hash, that just requires a SetOp atop the cheapest inputs.
  if (can_hash) {
    path = create_setop_path(root, result_rel, lpath, rpath, cmd, SETOP_HASHED, groupList, dNumGroups, dNumOutputRows);
    add_path(result_rel, path);
  }
  // If we can sort, generate the cheapest sorted input paths, and add a
  // SetOp atop those.
  if (can_sort) {
    let pathkeys: List = null;
    let slpath: Path = null;
    let srpath: Path = null;
    // First the left input ...
    pathkeys = make_pathkeys_for_sortclauses(root, groupList, lpath_tlist[0]);
    if (pathkeys_contained_in(pathkeys, lpath.pathkeys)) {
      slpath = lpath; // cheapest path is already sorted
    } else {
      slpath = get_cheapest_path_for_pathkeys(lrel.pathlist, nonunion_pathkeys, null, TOTAL_COST, false);
      // Subquery failed to produce any presorted paths?
      if (slpath === null) {
        slpath = create_sort_path(root, lpath.parent, lpath, pathkeys, -1);
      }
    }
    // and now the same for the right.
    pathkeys = make_pathkeys_for_sortclauses(root, groupList, rpath_tlist[0]);
    if (pathkeys_contained_in(pathkeys, rpath.pathkeys)) {
      srpath = rpath; // cheapest path is already sorted
    } else {
      srpath = get_cheapest_path_for_pathkeys(rrel.pathlist, nonunion_pathkeys, null, TOTAL_COST, false);
      // Subquery failed to produce any presorted paths?
      if (srpath === null) {
        srpath = create_sort_path(root, rpath.parent, rpath, pathkeys, -1);
      }
    }
    path = create_setop_path(root, result_rel, slpath, srpath, cmd, SETOP_SORTED, groupList, dNumGroups, dNumOutputRows);
    add_path(result_rel, path);
  }
  return result_rel;
}

/**
 * Pull up children of a UNION node that are identically-propertied UNIONs,
 * and perform planning of the queries underneath the N-way UNION.
 *
 * The result is a list of RelOptInfos containing Paths for sub-nodes, with
 * one entry for each descendant that is a leaf query or non-identical setop.
 * We also return parallel lists of the childrens' targetlists and
 * is-trivial-tlist flags.
 *
 * NOTE: we can also pull a UNION ALL up into a UNION, since the distinct
 * output rows will be lost anyway.
 */
export function plan_union_children(root: PlannerInfo, top_union: SetOperationStmt, refnames_tlist: List, tlist_list: Arr<List>, istrivial_tlist: Arr<List>): List {
  let pending_rels: List = list_make1_impl(T_List, list_make_ptr_cell(top_union));
  let result: List = null;
  const child_tlist = [null] as Arr<List>;
  const trivial_tlist = [false];
  tlist_list[0] = null;
  istrivial_tlist[0] = null;
  while (pending_rels !== null) {
    const setOp: Node = list_nth_cell(pending_rels, 0).ptr_value;
    pending_rels = list_delete_first(pending_rels);
    if (setOp.type === T_SetOperationStmt) {
      const op: SetOperationStmt = setOp as any as SetOperationStmt;
      if (op.op === top_union.op && (op.all === top_union.all || op.all) && equal(op.colTypes, top_union.colTypes) && equal(op.colCollations, top_union.colCollations)) {
        // Same UNION, so fold children into parent
        pending_rels = lcons(op.rarg, pending_rels);
        pending_rels = lcons(op.larg, pending_rels);
        continue;
      }
    }
    // Not same, so plan this child separately.
    //
    // If top_union isn't a UNION ALL, then we are interested in sorted
    // output from the child, so pass top_union as parentOp.  Note that
    // this isn't necessarily the child node's immediate SetOperationStmt
    // parent, but that's fine: it's the effective parent.
    result = lappend(result, recurse_set_operations(setOp, root, top_union.all ? null : top_union, top_union.colTypes, top_union.colCollations, refnames_tlist, child_tlist, trivial_tlist));
    tlist_list[0] = lappend(tlist_list[0], child_tlist[0]);
    istrivial_tlist[0] = lappend_int(istrivial_tlist[0], +trivial_tlist[0]);
  }
  return result;
}

/** postprocess_setop_rel - perform steps required after adding paths */
export function postprocess_setop_rel(root: PlannerInfo, rel: RelOptInfo): void {
  // We don't currently worry about allowing FDWs to contribute paths to
  // this relation, but give extensions a chance.
  if (create_upper_paths_hook) {
    create_upper_paths_hook(root, UPPERREL_SETOP, null, rel, null);
  }
  // Select cheapest path
  set_cheapest(rel);
}

/**
 * Generate targetlist for a set-operation plan node
 *
 * colTypes: OID list of set-op's result column datatypes
 * colCollations: OID list of set-op's result column collations
 * varno: varno to use in generated Vars
 * hack_constants: true to copy up constants (see comments in code)
 * input_tlist: targetlist of this node's input node
 * refnames_tlist: targetlist to take column names from
 * trivial_tlist: output parameter, set to true if targetlist is trivial
 */
export function generate_setop_tlist(colTypes: List, colCollations: List, varno: Index, hack_constants: boolean, input_tlist: List, refnames_tlist: List, trivial_tlist: Arr<boolean>): List {
  let tlist: List = null;
  let resno: number = 1;
  let ctlc: ListCell = null;
  let cclc: ListCell = null;
  let itlc: ListCell = null;
  let rtlc: ListCell = null;
  let tle: TargetEntry = null;
  let expr: Node = null;
  trivial_tlist[0] = true; // until proven differently
  for (let ctlc__state = { l1: colTypes, l2: colCollations, l3: input_tlist, l4: refnames_tlist, i: 0 } as ForFourState; (ctlc = ctlc__state.l1 !== null && ctlc__state.i < ctlc__state.l1.length ? ListCell.at(ctlc__state.l1.elements, ctlc__state.i) : null, cclc = ctlc__state.l2 !== null && ctlc__state.i < ctlc__state.l2.length ? ListCell.at(ctlc__state.l2.elements, ctlc__state.i) : null, itlc = ctlc__state.l3 !== null && ctlc__state.i < ctlc__state.l3.length ? ListCell.at(ctlc__state.l3.elements, ctlc__state.i) : null, rtlc = ctlc__state.l4 !== null && ctlc__state.i < ctlc__state.l4.length ? ListCell.at(ctlc__state.l4.elements, ctlc__state.i) : null, ctlc !== null && cclc !== null && itlc !== null && rtlc !== null); ctlc__state.i++) {
    const colType: Oid = ctlc.oid_value;
    const colColl: Oid = cclc.oid_value;
    const inputtle: TargetEntry = itlc.ptr_value;
    const reftle: TargetEntry = rtlc.ptr_value;
    // Generate columns referencing input columns and having appropriate
    // data types and column names.  Insert datatype coercions where
    // necessary.
    //
    // HACK: constants in the input's targetlist are copied up as-is
    // rather than being referenced as subquery outputs.  This is mainly
    // to ensure that when we try to coerce them to the output column's
    // datatype, the right things happen for UNKNOWN constants.  But do
    // this only at the first level of subquery-scan plans; we don't want
    // phony constants appearing in the output tlists of upper-level
    // nodes!
    //
    // Note that copying a constant doesn't in itself require us to mark
    // the tlist nontrivial; see trivial_subqueryscan() in setrefs.c.
    if (hack_constants && inputtle.expr !== null && (inputtle.expr as any as Node).type === T_Const) {
      expr = inputtle.expr as any as Node;
    } else {
      expr = makeVar(varno | 0, inputtle.resno, exprType(inputtle.expr as any as Node), exprTypmod(inputtle.expr as any as Node), exprCollation(inputtle.expr as any as Node), 0) as any as Node;
    }
    if (exprType(expr) !== colType) {
      // Note: it's not really cool to be applying coerce_to_common_type
      // here; one notable point is that assign_expr_collations never
      // gets run on any generated nodes.  For the moment that's not a
      // problem because we force the correct exposed collation below.
      // It would likely be best to make the parser generate the correct
      // output tlist for every set-op to begin with, though.
      expr = coerce_to_common_type(null, expr, colType, $("UNION/INTERSECT/EXCEPT"));
      // no UNKNOWNs here
      trivial_tlist[0] = false; // the coercion makes it not trivial
    }
    // Ensure the tlist entry's exposed collation matches the set-op. This
    // is necessary because plan_set_operations() reports the result
    // ordering as a list of SortGroupClauses, which don't carry collation
    // themselves but just refer to tlist entries.  If we don't show the
    // right collation then planner.c might do the wrong thing in
    // higher-level queries.
    //
    // Note we use RelabelType, not CollateExpr, since this expression
    // will reach the executor without any further processing.
    if (exprCollation(expr) !== colColl) {
      expr = applyRelabelType(expr, exprType(expr), exprTypmod(expr), colColl, COERCE_IMPLICIT_CAST, -1, false);
      trivial_tlist[0] = false; // the relabel makes it not trivial
    }
    tle = makeTargetEntry(expr as any as Expr, toInt16(resno++), pstrdup(reftle.resname), false);
    // By convention, all output columns in a setop tree have
    // ressortgroupref equal to their resno.  In some cases the ref isn't
    // needed, but this is a cleaner way than modifying the tlist later.
    tle.ressortgroupref = tle.resno >>> 0;
    tlist = lappend(tlist, tle);
  }
  return tlist;
}

/**
 * Generate targetlist for a set-operation Append node
 *
 * colTypes: OID list of set-op's result column datatypes
 * colCollations: OID list of set-op's result column collations
 * input_tlists: list of tlists for sub-plans of the Append
 * refnames_tlist: targetlist to take column names from
 *
 * The entries in the Append's targetlist should always be simple Vars;
 * we just have to make sure they have the right datatypes/typmods/collations.
 * The Vars are always generated with varno 0.
 *
 * XXX a problem with the varno-zero approach is that set_pathtarget_cost_width
 * cannot figure out a realistic width for the tlist we make here.  But we
 * ought to refactor this code to produce a PathTarget directly, anyway.
 */
export function generate_append_tlist(colTypes: List, colCollations: List, input_tlists: List, refnames_tlist: List): List {
  let tlist: List = null;
  let resno: number = 1;
  let curColType: ListCell = null;
  let curColCollation: ListCell = null;
  let ref_tl_item: ListCell = null;
  let colindex: number = 0;
  let tle: TargetEntry = null;
  let expr: Node = null;
  let tlistl: ListCell = null;
  let colTypmods: Arr<number> = null;
  // First extract typmods to use.
  //
  // If the inputs all agree on type and typmod of a particular column, use
  // that typmod; else use -1.
  colTypmods = numbers(Int32Array, list_length(colTypes));
  for (let tlistl__state = { l: input_tlists, i: 0 } as ForEachState; tlistl__state.l !== null && tlistl__state.i < tlistl__state.l.length ? (tlistl = ListCell.at(tlistl__state.l.elements, tlistl__state.i), 1) : (tlistl = null, 0); tlistl__state.i++) {
    const subtlist: List = tlistl.ptr_value;
    let subtlistl: ListCell = null;
    curColType = list_head(colTypes);
    colindex = 0;
    for (let subtlistl__state = { l: subtlist, i: 0 } as ForEachState; subtlistl__state.l !== null && subtlistl__state.i < subtlistl__state.l.length ? (subtlistl = ListCell.at(subtlistl__state.l.elements, subtlistl__state.i), 1) : (subtlistl = null, 0); subtlistl__state.i++) {
      const subtle: TargetEntry = subtlistl.ptr_value;
      if (exprType(subtle.expr as any as Node) === curColType.oid_value) {
        // If first subplan, copy the typmod; else compare
        const subtypmod: number = exprTypmod(subtle.expr as any as Node);
        if (tlistl === list_head(input_tlists)) {
          colTypmods[colindex] = subtypmod;
        } else if (subtypmod !== colTypmods[colindex]) {
          colTypmods[colindex] = -1;
        }
      } else {
        // types disagree, so force typmod to -1
        colTypmods[colindex] = -1;
      }
      curColType = lnext(colTypes, curColType);
      colindex++;
    }
  }
  // Now we can build the tlist for the Append.
  colindex = 0;
  for (let curColType__state = { l1: colTypes, l2: colCollations, l3: refnames_tlist, i: 0 } as ForThreeState; (curColType = curColType__state.l1 !== null && curColType__state.i < curColType__state.l1.length ? ListCell.at(curColType__state.l1.elements, curColType__state.i) : null, curColCollation = curColType__state.l2 !== null && curColType__state.i < curColType__state.l2.length ? ListCell.at(curColType__state.l2.elements, curColType__state.i) : null, ref_tl_item = curColType__state.l3 !== null && curColType__state.i < curColType__state.l3.length ? ListCell.at(curColType__state.l3.elements, curColType__state.i) : null, curColType !== null && curColCollation !== null && ref_tl_item !== null); curColType__state.i++) {
    const colType: Oid = curColType.oid_value;
    const colTypmod: number = colTypmods[colindex++];
    const colColl: Oid = curColCollation.oid_value;
    const reftle: TargetEntry = ref_tl_item.ptr_value;
    expr = makeVar(0, toInt16(resno), colType, colTypmod, colColl, 0) as any as Node;
    tle = makeTargetEntry(expr as any as Expr, toInt16(resno++), pstrdup(reftle.resname), false);
    // By convention, all output columns in a setop tree have
    // ressortgroupref equal to their resno.  In some cases the ref isn't
    // needed, but this is a cleaner way than modifying the tlist later.
    tle.ressortgroupref = tle.resno >>> 0;
    tlist = lappend(tlist, tle);
  }
  pfree(typed(colTypmods, "i32"));
  return tlist;
}

/**
 * generate_setop_grouplist
 *   Build a SortGroupClause list defining the sort/grouping properties
 *   of the setop's output columns.
 *
 * Parse analysis already determined the properties and built a suitable
 * list, except that the entries do not have sortgrouprefs set because
 * the parser output representation doesn't include a tlist for each
 * setop.  So what we need to do here is copy that list and install
 * proper sortgrouprefs into it (copying those from the targetlist).
 */
export function generate_setop_grouplist(op: SetOperationStmt, targetlist: List): List {
  const grouplist: List = copyObjectImpl(op.groupClauses);
  let lg: ListCell = null;
  let lt: ListCell = null;
  lg = list_head(grouplist);
  for (let lt__state = { l: targetlist, i: 0 } as ForEachState; lt__state.l !== null && lt__state.i < lt__state.l.length ? (lt = ListCell.at(lt__state.l.elements, lt__state.i), 1) : (lt = null, 0); lt__state.i++) {
    const tle: TargetEntry = lt.ptr_value;
    let sgc: SortGroupClause = null;
    // non-resjunk columns should have sortgroupref = resno
    // non-resjunk columns should have grouping clauses
    sgc = lg.ptr_value;
    lg = lnext(grouplist, lg);
    sgc.tleSortGroupRef = tle.ressortgroupref;
  }
  return grouplist;
}

/**
 * create_setop_pathtarget
 *   Do the normal create_pathtarget() work, plus set the resulting
 *   PathTarget's width to the average width of the Paths in  child_pathlist
 *   weighted using the estimated row count of each path.
 *
 * Note: This is required because set op target lists use varno==0, which
 * results in a type default width estimate rather than one that's based on
 * statistics of the columns from the set op children.
 */
export function create_setop_pathtarget(root: PlannerInfo, tlist: List, child_pathlist: List): PathTarget {
  let reltarget: PathTarget = null;
  let lc: ListCell = null;
  let parent_rows: number = 0;
  let parent_size: number = 0;
  reltarget = set_pathtarget_cost_width(root, make_pathtarget_from_tlist(tlist));
  // Calculate the total rows and total size.
  for (let lc__state = { l: child_pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const path: Path = lc.ptr_value;
    parent_rows += path.rows;
    parent_size += path.parent.reltarget.width * path.rows;
  }
  if (parent_rows > 0) {
    reltarget.width = Math.trunc(rint(parent_size / parent_rows));
  }
  return reltarget;
}

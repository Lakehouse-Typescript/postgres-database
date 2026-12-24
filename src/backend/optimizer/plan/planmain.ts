// planmain.c
//   Routines to plan a single query
//
// What's in a name, anyway?  The top-level entry point of the planner/
// optimizer is over in planner.c, not here as you might think from the
// file name.  But this is the main code for planning a basic join operation,
// shorn of features like subselects, inheritance, aggregates, grouping,
// and so on.  (Those are the things planner.c deals with.)
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/plan/planmain.c
import { bms_make_singleton } from '../../nodes/bitmapset.ts';
import { list_truncate } from '../../nodes/list.ts';
import { make_one_rel } from '../path/allpaths.ts';
import { generate_base_implied_equalities, reconsider_outer_join_clauses } from '../path/equivclass.ts';
import { reduce_unique_semijoins, remove_useless_outer_joins, remove_useless_self_joins } from './analyzejoins.ts';
import { add_base_rels_to_query, add_other_rels_to_query, build_base_rel_tlists, create_lateral_join_info, deconstruct_jointree, find_lateral_references, match_foreign_keys_to_quals, remove_useless_groupby_columns, setup_eager_aggregation } from './initsplan.ts';
import { debug_parallel_query } from './planner.ts';
import { distribute_row_identity_vars } from '../util/appendinfo.ts';
import { is_parallel_safe } from '../util/clauses.ts';
import { extract_restriction_or_clauses } from '../util/orclauses.ts';
import { add_path, create_group_result_path, set_cheapest } from '../util/pathnode.ts';
import { add_placeholders_to_base_rels, find_placeholders_in_jointree, fix_placeholder_input_needed_levels } from '../util/placeholder.ts';
import { build_simple_rel, setup_simple_rel_arrays } from '../util/relnode.ts';
import { T_RangeTblRef } from '../../../include/nodes/nodes.ts';
import { RTE_RESULT } from '../../../include/nodes/parsenodes.ts';
import { list_length, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { DEBUG_PARALLEL_OFF } from '../../../include/optimizer/optimizer.ts';
import { elog } from '../../../runtime/error.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Query, RangeTblEntry } from '../../../include/nodes/parsenodes.ts';
import type { PlannerInfo, RelOptInfo } from '../../../include/nodes/pathnodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { RangeTblRef } from '../../../include/nodes/primnodes.ts';
import type { query_pathkeys_callback } from '../../../include/optimizer/planmain.ts';

/** For error reports. */
const $c = 'planmain.c';

/**
 * query_planner
 *   Generate a path (that is, a simplified plan) for a basic query,
 *   which may involve joins but not any fancier features.
 *
 * Since query_planner does not handle the toplevel processing (grouping,
 * sorting, etc) it cannot select the best path by itself.  Instead, it
 * returns the RelOptInfo for the top level of joining, and the caller
 * (grouping_planner) can choose among the surviving paths for the rel.
 *
 * root describes the query to plan
 * qp_callback is a function to compute query_pathkeys once it's safe to do so
 * qp_extra is optional extra data to pass to qp_callback
 *
 * Note: the PlannerInfo node also includes a query_pathkeys field, which
 * tells query_planner the sort order that is desired in the final output
 * plan.  This value is *not* available at call time, but is computed by
 * qp_callback once we have completed merging the query's equivalence classes.
 * (We cannot construct canonical pathkeys until that's done.)
 */
export function query_planner(root: PlannerInfo, qp_callback: query_pathkeys_callback, qp_extra: any): RelOptInfo {
  let parse: Query = null;
  let joinlist: List = null;
  let final_rel: RelOptInfo = null;
  // The join simplification steps below work by modifying parse->jointree,
  // and they make no attempt to update the information we derive from it.
  // So whenever one of them succeeds, we must throw away all that derived
  // information and recompute it from scratch, which we do by looping back
  // to "restart".  We cannot loop indefinitely, because each successful
  // simplification either deletes a base relation from the jointree or
  // turns a semijoin into an inner join, and neither of those can be undone
  // by a later pass.
  //
  // These initial Asserts check that the state at entry is not too complex
  // for the code below to restore.  There mustn't be any EquivalenceClasses
  // yet, and we should have only the top-level JoinDomain.
  restart$again: for (;;) {
    parse = root.parse;
    // Initialize information derived from the jointree to empty.
    //
    // It's critical that this reset every field that the steps below will
    // fill in, since we may be going around this loop more than once.
    //
    // NOTE: append_rel_list was created earlier, so do not clear it here;
    // rowMarks ditto.  Join simplification must update those if necessary.
    root.all_baserels = null;
    root.outer_join_rels = null;
    root.all_query_rels = null;
    root.join_rel_list = null;
    root.join_rel_hash = null;
    root.join_rel_level = null;
    root.join_cur_level = 0;
    root.eq_classes = null;
    root.ec_merging_done = false;
    root.canon_pathkeys = null;
    root.left_join_clauses = null;
    root.right_join_clauses = null;
    root.full_join_clauses = null;
    root.join_info_list = null;
    root.last_rinfo_serial = 0;
    root.placeholder_list = null;
    root.placeholder_array = null;
    root.placeholder_array_size = 0;
    root.placeholdersFrozen = false;
    root.agg_clause_list = null;
    root.group_expr_list = null;
    root.tlist_vars = null;
    root.fkey_list = null;
    root.initial_rels = null;
    root.hasPseudoConstantQuals = false;
    // We don't want to delete the top-level join domain, but get rid of other
    // ones so as to reset the list to initial state.  deconstruct_jointree
    // will take care of (re)computing the top level's jd_relids.
    root.join_domains = list_truncate(root.join_domains, 1);
    // Set up arrays for accessing base relations and AppendRelInfos.
    setup_simple_rel_arrays(root);
    // In the trivial case where the jointree is a single RTE_RESULT relation,
    // bypass all the rest of this function and just make a RelOptInfo and its
    // one access path.  This is worth optimizing because it applies for
    // common cases like "SELECT expression" and "INSERT ... VALUES()".
    if (list_length(parse.jointree.fromlist) === 1) {
      const jtnode: Node = list_nth_cell(parse.jointree.fromlist, 0).ptr_value;
      if (jtnode.type === T_RangeTblRef) {
        const varno: number = (jtnode as any as RangeTblRef).rtindex;
        const rte: RangeTblEntry = root.simple_rte_array[varno];
        if (rte.rtekind === RTE_RESULT) {
          // Make the RelOptInfo for it directly
          final_rel = build_simple_rel(root, varno, null);
          // If query allows parallelism in general, check whether the
          // quals are parallel-restricted.  (We need not check
          // final_rel->reltarget because it's empty at this point.
          // Anything parallel-restricted in the query tlist will be
          // dealt with later.)  We should always do this in a subquery,
          // since it might be useful to use the subquery in parallel
          // paths in the parent level.  At top level this is normally
          // not worth the cycles, because a Result-only plan would
          // never be interesting to parallelize.  However, if
          // debug_parallel_query is on, then we want to execute the
          // Result in a parallel worker if possible, so we must check.
          if (root.glob.parallelModeOK && (root.query_level > 1 || debug_parallel_query !== DEBUG_PARALLEL_OFF)) {
            final_rel.consider_parallel = is_parallel_safe(root, parse.jointree.quals);
          }
          // The only path for it is a trivial Result path.  We cheat a
          // bit here by using a GroupResultPath, because that way we
          // can just jam the quals into it without preprocessing them.
          // (But, if you hold your head at the right angle, a FROM-less
          // SELECT is a kind of degenerate-grouping case, so it's not
          // that much of a cheat.)
          add_path(final_rel, create_group_result_path(root, final_rel, final_rel.reltarget, parse.jointree.quals as any as List));
          // Select cheapest path (pretty easy in this case...)
          set_cheapest(final_rel);
          // Fill in all_result_relids and leaf_result_relids, just in
          // case something looks at them (at this writing, the core
          // code won't).  This must match the similar stanza below.
          if (parse.resultRelation) {
            const rti: number = parse.resultRelation;
            const res_rte: RangeTblEntry = root.simple_rte_array[rti];
            root.all_result_relids = bms_make_singleton(rti);
            if (!res_rte.inh) {
              root.leaf_result_relids = bms_make_singleton(rti);
            }
          }
          // We don't need to run generate_base_implied_equalities, but
          // we do need to pretend that EC merging is complete.
          root.ec_merging_done = true;
          // We still are required to call qp_callback, in case it's
          // something like "SELECT 2+2 ORDER BY 1".
          qp_callback(root, qp_extra);
          return final_rel;
        }
      }
    }
    // Construct RelOptInfo nodes for all base relations used in the query.
    // Appendrel member relations ("other rels") will be added later.
    //
    // Note: the reason we find the baserels by searching the jointree, rather
    // than scanning the rangetable, is that the rangetable may contain RTEs
    // for rels not actively part of the query, for example views.  We don't
    // want to make RelOptInfos for them.
    add_base_rels_to_query(root, parse.jointree as any as Node);
    // Remove any redundant GROUP BY columns
    remove_useless_groupby_columns(root);
    // Examine the targetlist and join tree, adding entries to baserel
    // targetlists for all referenced Vars, and generating PlaceHolderInfo
    // entries for all referenced PlaceHolderVars.  Restrict and join clauses
    // are added to appropriate lists belonging to the mentioned relations. We
    // also build EquivalenceClasses for provably equivalent expressions. The
    // SpecialJoinInfo list is also built to hold information about join order
    // restrictions.  Finally, we form a target joinlist for make_one_rel() to
    // work from.
    build_base_rel_tlists(root, root.processed_tlist);
    find_placeholders_in_jointree(root);
    find_lateral_references(root);
    joinlist = deconstruct_jointree(root);
    // Reconsider any postponed outer-join quals now that we have built up
    // equivalence classes.  (This could result in further additions or
    // mergings of classes.)
    reconsider_outer_join_clauses(root);
    // If we formed any equivalence classes, generate additional restriction
    // clauses as appropriate.  (Implied join clauses are formed on-the-fly
    // later.)
    generate_base_implied_equalities(root);
    // Examine any "placeholder" expressions generated during subquery pullup.
    // Make sure that the Vars they need are marked as needed at the relevant
    // join level.  This must be done before join removal because it might
    // cause Vars or placeholders to be needed above a join when they weren't
    // so marked before.
    fix_placeholder_input_needed_levels(root);
    // Remove any useless outer joins.  Ideally this would be done during
    // jointree preprocessing, but the necessary information isn't available
    // until we've built baserel data structures and classified qual clauses.
    // If we remove a join, loop back to the top and redo what we did so far.
    if (remove_useless_outer_joins(root)) {
      continue restart$again;
    }
    // Also, reduce any semijoins with unique inner rels to plain inner joins.
    // Likewise, this can't be done until now for lack of needed info, and we
    // must loop around if we find any simplifications.
    if (reduce_unique_semijoins(root)) {
      continue restart$again;
    }
    // Remove self joins on a unique column.  Again, this couldn't be done any
    // earlier, and we must loop around if we find anything to remove.
    if (remove_useless_self_joins(root, joinlist)) {
      continue restart$again;
    }
    // No more join simplifications apply, so we're done looping.  Code below
    // this point does not need to be able to restart.
    // We have completed merging equivalence sets, so it's now possible to
    // generate pathkeys in canonical form; so compute query_pathkeys and
    // other pathkeys fields in PlannerInfo.
    qp_callback(root, qp_extra);
    // Now distribute "placeholders" to base rels as needed.  This has to be
    // done after join removal because removal could change whether a
    // placeholder is evaluable at a base rel.
    add_placeholders_to_base_rels(root);
    // Construct the lateral reference sets now that we have finalized
    // PlaceHolderVar eval levels.
    create_lateral_join_info(root);
    // Match foreign keys to equivalence classes and join quals.  This must be
    // done after finalizing equivalence classes, and it's useful to wait till
    // after join removal so that we can skip processing foreign keys
    // involving removed relations.
    match_foreign_keys_to_quals(root);
    // Look for join OR clauses that we can extract single-relation
    // restriction OR clauses from.
    extract_restriction_or_clauses(root);
    // Check if eager aggregation is applicable, and if so, set up
    // root->agg_clause_list and root->group_expr_list.
    setup_eager_aggregation(root);
    // If there's a result relation, initialize all_result_relids to include
    // it; and if we've verified that it is non-inheriting, mark it as a leaf
    // target.  add_other_rels_to_query() will expand these sets if the result
    // relation has children.
    if (parse.resultRelation) {
      const rti: number = parse.resultRelation;
      const rte: RangeTblEntry = root.simple_rte_array[rti];
      root.all_result_relids = bms_make_singleton(rti);
      if (!rte.inh) {
        root.leaf_result_relids = bms_make_singleton(rti);
      }
    }
    // Now expand appendrels by adding "otherrels" for their children.  We
    // delay this to the end so that we have as much information as possible
    // available for each baserel, including all restriction clauses.  That
    // let us prune away partitions that don't satisfy a restriction clause.
    // Also note that some information such as lateral_relids is propagated
    // from baserels to otherrels here, so we must have computed it already.
    add_other_rels_to_query(root);
    // Distribute any UPDATE/DELETE/MERGE row identity variables to the target
    // relations.  This can't be done till we've finished expansion of
    // appendrels.
    distribute_row_identity_vars(root);
    // Ready to do the primary planning.
    final_rel = make_one_rel(root, joinlist);
    // Check that we got at least one usable path
    if (final_rel === null || final_rel.cheapest_total_path === null || final_rel.cheapest_total_path.param_info !== null) {
      throw elog(21, $c, 382, 'query_planner')("failed to construct the join relation");
    }
    return final_rel;
  }
}

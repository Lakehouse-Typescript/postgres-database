// placeholder.c
//   PlaceHolderVar and PlaceHolderInfo manipulation routines
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/util/placeholder.c
import { bms_add_members, bms_copy, bms_del_members, bms_difference, bms_get_singleton_member, bms_int_members, bms_is_member, bms_is_subset, bms_next_member, bms_nonempty_difference } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { lappend, list_free } from '../../nodes/list.ts';
import { exprType, exprTypmod, expression_tree_mutator_impl, expression_tree_walker_impl, query_tree_walker_impl } from '../../nodes/nodeFuncs.ts';
import { clamp_width_est, cost_qual_eval_node } from '../path/costsize.ts';
import { add_vars_to_targetlist } from '../plan/initsplan.ts';
import { find_base_rel } from './relnode.ts';
import { pull_var_clause, pull_varnos } from './var.ts';
import { get_typavgwidth } from '../../utils/cache/lsyscache.ts';
import { mul_size } from '../../utils/mmgr/mcxt.ts';
import { T_FromExpr, T_JoinExpr, T_PlaceHolderInfo, T_PlaceHolderVar, T_Query, T_RangeTblRef } from '../../../include/nodes/nodes.ts';
import { PlaceHolderInfo, PlaceHolderVar, QualCost } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { PVC_INCLUDE_PLACEHOLDERS, PVC_RECURSE_AGGREGATES, PVC_RECURSE_WINDOWFUNCS } from '../../../include/optimizer/optimizer.ts';
import { Layout, Struct, elemAt, makeNode, newArray, reallocArr } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Query } from '../../../include/nodes/parsenodes.ts';
import type { PlannerInfo, RelOptInfo, SpecialJoinInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Expr, FromExpr, JoinExpr } from '../../../include/nodes/primnodes.ts';

export class contain_placeholder_references_context extends Struct {
  relid: number = 0;
  sublevels_up: number = 0;
  $copy(s: any): void { this.relid = s.relid; this.sublevels_up = s.sublevels_up; }
  $clear(): void { this.relid = 0; this.sublevels_up = 0; }
  static at(p: contain_placeholder_references_context, i: number): contain_placeholder_references_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["relid", 0, "i32", 0], ["sublevels_up", 4, "i32", 0]];
}

/** For error reports. */
const $c = 'placeholder.c';

// Local functions

/**
 * make_placeholder_expr
 *   Make a PlaceHolderVar for the given expression.
 *
 * phrels is the syntactic location (as a set of relids) to attribute
 * to the expression.
 *
 * The caller is responsible for adjusting phlevelsup and phnullingrels
 * as needed.  Because we do not know here which query level the PHV
 * will be associated with, it's important that this function touches
 * only root->glob; messing with other parts of PlannerInfo would be
 * likely to do the wrong thing.
 */
export function make_placeholder_expr(root: PlannerInfo, expr: Expr, phrels: Bitmapset): PlaceHolderVar {
  const phv: PlaceHolderVar = makeNode(PlaceHolderVar, T_PlaceHolderVar);
  phv.phexpr = expr;
  phv.phrels = phrels;
  phv.phnullingrels = null; // caller may change this later
  phv.phid = ++root.glob.lastPHId;
  phv.phlevelsup = 0; // caller may change this later
  return phv;
}

/**
 * find_placeholder_info
 *   Fetch the PlaceHolderInfo for the given PHV
 *
 * If the PlaceHolderInfo doesn't exist yet, create it if we haven't yet
 * frozen the set of PlaceHolderInfos for the query; else throw an error.
 *
 * This is separate from make_placeholder_expr because subquery pullup has
 * to make PlaceHolderVars for expressions that might not be used at all in
 * the upper query, or might not remain after const-expression simplification.
 * We build PlaceHolderInfos only for PHVs that are still present in the
 * simplified query passed to query_planner().
 *
 * Note: this should only be called after query_planner() has started.
 */
export function find_placeholder_info(root: PlannerInfo, phv: PlaceHolderVar): PlaceHolderInfo {
  let phinfo: PlaceHolderInfo = null;
  let rels_used: Bitmapset = null;
  // if this ever isn't true, we'd need to be able to look in parent lists
  // Use placeholder_array to look up existing PlaceHolderInfo quickly
  if (phv.phid < root.placeholder_array_size >>> 0) {
    phinfo = root.placeholder_array[phv.phid];
  } else {
    phinfo = null;
  }
  if (phinfo !== null) {
    return phinfo;
  }
  // Not found, so create it
  if (root.placeholdersFrozen) {
    throw elog(21, $c, 106, 'find_placeholder_info')("too late to create a new PlaceHolderInfo");
  }
  phinfo = makeNode(PlaceHolderInfo, T_PlaceHolderInfo);
  phinfo.phid = phv.phid;
  phinfo.ph_var = copyObjectImpl(phv);
  // By convention, phinfo->ph_var->phnullingrels is always empty, since the
  // PlaceHolderInfo represents the initially-calculated state of the
  // PlaceHolderVar.  PlaceHolderVars appearing in the query tree might have
  // varying values of phnullingrels, reflecting outer joins applied above
  // the calculation level.
  phinfo.ph_var.phnullingrels = null;
  // Any referenced rels that are outside the PHV's syntactic scope are
  // LATERAL references, which should be included in ph_lateral but not in
  // ph_eval_at.  If no referenced rels are within the syntactic scope,
  // force evaluation at the syntactic location.
  rels_used = pull_varnos(root, phv.phexpr as any as Node);
  phinfo.ph_lateral = bms_difference(rels_used, phv.phrels);
  phinfo.ph_eval_at = bms_int_members(rels_used, phv.phrels);
  // If no contained vars, force evaluation at syntactic location
  if (phinfo.ph_eval_at === null) {
    phinfo.ph_eval_at = bms_copy(phv.phrels);
  }
  phinfo.ph_needed = null; // initially it's unused
  // for the moment, estimate width using just the datatype info
  phinfo.ph_width = get_typavgwidth(exprType(phv.phexpr as any as Node), exprTypmod(phv.phexpr as any as Node));
  // Add to both placeholder_list and placeholder_array.  Note: because we
  // store pointers to the PlaceHolderInfos in two data structures, it'd be
  // unsafe to pass the whole placeholder_list structure through
  // expression_tree_mutator or the like --- or at least, you'd have to
  // rebuild the placeholder_array afterwards.
  root.placeholder_list = lappend(root.placeholder_list, phinfo);
  if (phinfo.phid >= root.placeholder_array_size >>> 0) {
    // Must allocate or enlarge placeholder_array
    let new_size: number = 0;
    new_size = root.placeholder_array_size ? root.placeholder_array_size * 2 : 8;
    while (phinfo.phid >= new_size >>> 0) {
      new_size = new_size * 2;
    }
    if (root.placeholder_array) {
      root.placeholder_array = reallocArr(root.placeholder_array, "ptr", mul_size(8, new_size));
    } else {
      root.placeholder_array = newArray(new_size, null);
    }
    root.placeholder_array_size = new_size;
  }
  root.placeholder_array[phinfo.phid] = phinfo;
  // The PHV's contained expression may contain other, lower-level PHVs.  We
  // now know we need to get those into the PlaceHolderInfo list, too, so we
  // may as well do that immediately.
  find_placeholders_in_expr(root, phinfo.ph_var.phexpr as any as Node);
  return phinfo;
}

/**
 * find_placeholders_in_jointree
 *   Search the jointree for PlaceHolderVars, and build PlaceHolderInfos
 *
 * We don't need to look at the targetlist because build_base_rel_tlists()
 * will already have made entries for any PHVs in the tlist.
 */
export function find_placeholders_in_jointree(root: PlannerInfo): void {
  // This must be done before freezing the set of PHIs
  // We need do nothing if the query contains no PlaceHolderVars
  if (root.glob.lastPHId !== 0) {
    // Start recursion at top of jointree
    find_placeholders_recurse(root, root.parse.jointree as any as Node);
  }
}

/**
 * find_placeholders_recurse
 *   One recursion level of find_placeholders_in_jointree.
 *
 * jtnode is the current jointree node to examine.
 */
export function find_placeholders_recurse(root: PlannerInfo, jtnode: Node): void {
  if (jtnode === null) {
    return;
  }
  if (jtnode.type === T_RangeTblRef) {
    // No quals to deal with here
  } else if (jtnode.type === T_FromExpr) {
    const f: FromExpr = jtnode as any as FromExpr;
    let l: ListCell = null;
    // First, recurse to handle child joins.
    for (let l__state = { l: f.fromlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      find_placeholders_recurse(root, l.ptr_value);
    }
    // Now process the top-level quals.
    find_placeholders_in_expr(root, f.quals);
  } else if (jtnode.type === T_JoinExpr) {
    const j: JoinExpr = jtnode as any as JoinExpr;
    // First, recurse to handle child joins.
    find_placeholders_recurse(root, j.larg);
    find_placeholders_recurse(root, j.rarg);
    // Process the qual clauses
    find_placeholders_in_expr(root, j.quals);
  } else {
    throw elog(21, $c, 249, 'find_placeholders_recurse')("unrecognized node type: %d", jtnode.type | 0);
  }
}

/**
 * find_placeholders_in_expr
 *   Find all PlaceHolderVars in the given expression, and create
 *   PlaceHolderInfo entries for them.
 */
export function find_placeholders_in_expr(root: PlannerInfo, expr: Node): void {
  let vars_: List = null;
  let vl: ListCell = null;
  // pull_var_clause does more than we need here, but it'll do and it's
  // convenient to use.
  vars_ = pull_var_clause(expr, PVC_RECURSE_AGGREGATES | PVC_RECURSE_WINDOWFUNCS | PVC_INCLUDE_PLACEHOLDERS);
  for (let vl__state = { l: vars_, i: 0 } as ForEachState; vl__state.l !== null && vl__state.i < vl__state.l.length ? (vl = ListCell.at(vl__state.l.elements, vl__state.i), 1) : (vl = null, 0); vl__state.i++) {
    const phv: PlaceHolderVar = vl.ptr_value;
    // Ignore any plain Vars
    if ((phv as any as Node).type !== T_PlaceHolderVar) {
      continue;
    }
    // Create a PlaceHolderInfo entry if there's not one already
    find_placeholder_info(root, phv);
  }
  list_free(vars_);
}

/**
 * fix_placeholder_input_needed_levels
 *   Adjust the "needed at" levels for placeholder inputs
 *
 * This is called after we've finished determining the eval_at levels for
 * all placeholders.  We need to make sure that all vars and placeholders
 * needed to evaluate each placeholder will be available at the scan or join
 * level where the evaluation will be done.  (It might seem that scan-level
 * evaluations aren't interesting, but that's not so: a LATERAL reference
 * within a placeholder's expression needs to cause the referenced var or
 * placeholder to be marked as needed in the scan where it's evaluated.)
 * Note that this loop can have side-effects on the ph_needed sets of other
 * PlaceHolderInfos; that's okay because we don't examine ph_needed here, so
 * there are no ordering issues to worry about.
 */
export function fix_placeholder_input_needed_levels(root: PlannerInfo): void {
  let lc: ListCell = null;
  for (let lc__state = { l: root.placeholder_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const phinfo: PlaceHolderInfo = lc.ptr_value;
    const vars_: List = pull_var_clause(phinfo.ph_var.phexpr as any as Node, PVC_RECURSE_AGGREGATES | PVC_RECURSE_WINDOWFUNCS | PVC_INCLUDE_PLACEHOLDERS);
    add_vars_to_targetlist(root, vars_, phinfo.ph_eval_at);
    list_free(vars_);
  }
}

/**
 * add_placeholders_to_base_rels
 *   Add any required PlaceHolderVars to base rels' targetlists.
 *
 * If any placeholder can be computed at a base rel and is needed above it,
 * add it to that rel's targetlist.  This might look like it could be merged
 * with fix_placeholder_input_needed_levels, but it must be separate because
 * join removal happens in between, and can change the ph_eval_at sets.  There
 * is essentially the same logic in add_placeholders_to_joinrel, but we can't
 * do that part until joinrels are formed.
 */
export function add_placeholders_to_base_rels(root: PlannerInfo): void {
  let lc: ListCell = null;
  for (let lc__state = { l: root.placeholder_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const phinfo: PlaceHolderInfo = lc.ptr_value;
    const eval_at: Bitmapset = phinfo.ph_eval_at;
    const varno = [0];
    if (bms_get_singleton_member(eval_at, varno) && bms_nonempty_difference(phinfo.ph_needed, eval_at)) {
      const rel: RelOptInfo = find_base_rel(root, varno[0]);
      // As in add_vars_to_targetlist(), a value computed at scan level
      // has not yet been nulled by any outer join, so its phnullingrels
      // should be empty.
      // Copying the PHV might be unnecessary here, but be safe
      rel.reltarget.exprs = lappend(rel.reltarget.exprs, copyObjectImpl(phinfo.ph_var));
      // reltarget's cost and width fields will be updated later
    }
  }
}

/**
 * add_placeholders_to_joinrel
 *   Add any newly-computable PlaceHolderVars to a join rel's targetlist;
 *   and if computable PHVs contain lateral references, add those
 *   references to the joinrel's direct_lateral_relids.
 *
 * A join rel should emit a PlaceHolderVar if (a) the PHV can be computed
 * at or below this join level and (b) the PHV is needed above this level.
 * Our caller build_join_rel() has already added any PHVs that were computed
 * in either join input rel, so we need add only newly-computable ones to
 * the targetlist.  However, direct_lateral_relids must be updated for every
 * PHV computable at or below this join, as explained below.
 */
export function add_placeholders_to_joinrel(root: PlannerInfo, joinrel: RelOptInfo, outer_rel: RelOptInfo, inner_rel: RelOptInfo, sjinfo: SpecialJoinInfo): void {
  const relids: Bitmapset = joinrel.relids;
  let tuple_width: bigint = BigInt(joinrel.reltarget.width);
  let lc: ListCell = null;
  for (let lc__state = { l: root.placeholder_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const phinfo: PlaceHolderInfo = lc.ptr_value;
    // Is it computable here?
    if (bms_is_subset(phinfo.ph_eval_at, relids)) {
      // Is it still needed above this joinrel?
      if (bms_nonempty_difference(phinfo.ph_needed, relids)) {
        // Yes, but only add to tlist if it wasn't computed in either
        // input; otherwise it should be there already.  Also, we
        // charge the cost of evaluating the contained expression if
        // the PHV can be computed here but not in either input.  This
        // is a bit bogus because we make the decision based on the
        // first pair of possible input relations considered for the
        // joinrel.  With other pairs, it might be possible to compute
        // the PHV in one input or the other, and then we'd be double
        // charging the PHV's cost for some join paths.  For now, live
        // with that; but we might want to improve it later by
        // refiguring the reltarget costs for each pair of inputs.
        if (!bms_is_subset(phinfo.ph_eval_at, outer_rel.relids) && !bms_is_subset(phinfo.ph_eval_at, inner_rel.relids)) {
          // Copying might be unnecessary here, but be safe
          const phv: PlaceHolderVar = copyObjectImpl(phinfo.ph_var);
          // It'll start out not nulled by anything.  Joins above
          // this one might add to its phnullingrels later, in much
          // the same way as for Vars.
          joinrel.reltarget.exprs = lappend(joinrel.reltarget.exprs, phv);
          const cost = new QualCost();
          cost_qual_eval_node(cost, phv.phexpr as any as Node, root);
          joinrel.reltarget.cost.startup += cost.startup;
          joinrel.reltarget.cost.per_tuple += cost.per_tuple;
          tuple_width = BigInt.asIntN(64, tuple_width + BigInt(phinfo.ph_width));
        }
      }
      // Also adjust joinrel's direct_lateral_relids to include the
      // PHV's source rel(s).  We must do this even if we're not
      // actually going to emit the PHV, otherwise join_is_legal() will
      // reject valid join orderings.  (In principle maybe we could
      // instead remove the joinrel's lateral_relids dependency; but
      // that's complicated to get right, and cases where we're not
      // going to emit the PHV are too rare to justify the work.)
      //
      // In principle we should only do this if the join doesn't yet
      // include the PHV's source rel(s).  But our caller
      // build_join_rel() will clean things up by removing the join's
      // own relids from its direct_lateral_relids, so we needn't
      // account for that here.
      joinrel.direct_lateral_relids = bms_add_members(joinrel.direct_lateral_relids, phinfo.ph_lateral);
    }
  }
  joinrel.reltarget.width = clamp_width_est(tuple_width);
}

/**
 * contain_placeholder_references_to
 *   Detect whether any PlaceHolderVars in the given clause contain
 *   references to the given relid (typically an OJ relid).
 *
 * "Contain" means that there's a use of the relid inside the PHV's
 * contained expression, so that changing the nullability status of
 * the rel might change what the PHV computes.
 *
 * The code here to cope with upper-level PHVs is likely dead, but keep it
 * anyway just in case.
 */
export function contain_placeholder_references_to(root: PlannerInfo, clause: Node, relid: number): boolean {
  // We can answer quickly in the common case that there's no PHVs at all
  if (root.glob.lastPHId === 0) {
    return false;
  }
  const context = new contain_placeholder_references_context();
  // Else run the recursive search
  context.relid = relid;
  context.sublevels_up = 0;
  return contain_placeholder_references_walker(clause, context);
}

export function contain_placeholder_references_walker(node: Node, context: contain_placeholder_references_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_PlaceHolderVar) {
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    // We should just look through PHVs of other query levels
    if (phv.phlevelsup === context.sublevels_up >>> 0) {
      // If phrels matches, we found what we came for
      if (bms_is_member(context.relid, phv.phrels)) {
        return true;
      }
      // We should not examine phnullingrels: what we are looking for is
      // references in the contained expression, not OJs that might null
      // the result afterwards.  Also, we don't need to recurse into the
      // contained expression, because phrels should adequately
      // summarize what's in there.  So we're done here.
      return false;
    }
  } else if (node.type === T_Query) {
    // Recurse into RTE subquery or not-yet-planned sublink subquery
    let result: boolean = false;
    context.sublevels_up++;
    result = query_tree_walker_impl(node as any as Query, contain_placeholder_references_walker as any, context, 0);
    context.sublevels_up--;
    return result;
  }
  return expression_tree_walker_impl(node, contain_placeholder_references_walker as any, context);
}

/**
 * Compute the set of outer-join relids that can null a placeholder.
 *
 * This is analogous to RelOptInfo.nulling_relids for Vars, but we compute it
 * on-the-fly rather than saving it somewhere.  Currently the value is needed
 * at most once per query, so there's little value in doing otherwise.  If it
 * ever gains more widespread use, perhaps we should cache the result in
 * PlaceHolderInfo.
 */
export function get_placeholder_nulling_relids(root: PlannerInfo, phinfo: PlaceHolderInfo): Bitmapset {
  let result: Bitmapset = null;
  let relid: number = -1;
  // Form the union of all potential nulling OJs for each baserel included
  // in ph_eval_at.
  while ((relid = bms_next_member(phinfo.ph_eval_at, relid)) > 0) {
    const rel: RelOptInfo = root.simple_rel_array[relid];
    // ignore the RTE_GROUP RTE
    if (relid === root.group_rtindex) {
      continue;
    }
    if (rel === null) {
      // must be an outer join
      continue;
    }
    result = bms_add_members(result, rel.nulling_relids);
  }
  // Now remove any OJs already included in ph_eval_at, and we're done.
  result = bms_del_members(result, phinfo.ph_eval_at);
  return result;
}

/**
 * strip_noop_phvs
 *   Strip no-op PlaceHolderVar nodes from the given expression tree.
 *
 * A PlaceHolderVar that is not marked as nullable (i.e., its phnullingrels
 * is empty) is effectively a no-op when it appears in a relation-scan-level
 * expression.  This function strips such PlaceHolderVars, which is useful
 * for matching expressions to index keys or partition keys in cases where
 * the expression has been wrapped in PlaceHolderVars during subquery pullup.
 *
 * IMPORTANT: the caller must ensure that the expression is a scan-level
 * expression, so that non-nullable PlaceHolderVars in it are indeed no-ops.
 *
 * The removal is performed recursively because PlaceHolderVars can be nested
 * or interleaved with other node types.  We must peel back all layers to
 * expose the base expression.
 *
 * As a performance optimization, we first use a lightweight walker to check
 * for the presence of strippable PlaceHolderVars.  The expensive mutator is
 * invoked only if a candidate is found, avoiding unnecessary memory allocation
 * and tree copying in the common case where no PlaceHolderVars are present.
 */
export function strip_noop_phvs(node: Node): Node {
  // Don't mutate/copy if no target PHVs exist
  if (!contain_noop_phv_walker(node, null)) {
    return node;
  }
  return strip_noop_phvs_mutator(node, null);
}

/**
 * contain_noop_phv_walker
 *   Detect if there are any PlaceHolderVars in the tree that are candidates
 *   for stripping.
 *
 * We identify a PlaceHolderVar as strippable only if its phnullingrels is
 * empty.
 */
export function contain_noop_phv_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_PlaceHolderVar) {
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    if (phv.phnullingrels === null) {
      return true;
    }
  }
  return expression_tree_walker_impl(node, contain_noop_phv_walker, context);
}

/**
 * strip_noop_phvs_mutator
 *   Recursively remove PlaceHolderVars that are not marked nullable.
 *
 * We strip a PlaceHolderVar only if its phnullingrels is empty, replacing it
 * with its contained expression.
 */
export function strip_noop_phvs_mutator(node: Node, context: any): Node {
  if (node === null) {
    return null;
  }
  if (node.type === T_PlaceHolderVar) {
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    if (phv.phnullingrels === null) {
      // Recurse on its contained expression
      return strip_noop_phvs_mutator(phv.phexpr as any as Node, context);
    }
    // Otherwise, keep this PHV but check its contained expression
  }
  return expression_tree_mutator_impl(node, strip_noop_phvs_mutator, context);
}

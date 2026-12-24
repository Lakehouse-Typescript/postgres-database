// orclauses.c
//   Routines to extract restriction OR clauses from join OR clauses
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/util/orclauses.c
import { bms_difference, bms_equal } from '../../nodes/bitmapset.ts';
import { lappend, list_concat } from '../../nodes/list.ts';
import { make_ands_explicit, make_orclause } from '../../nodes/makefuncs.ts';
import { clause_selectivity } from '../path/clausesel.ts';
import { init_dummy_sjinfo } from '../path/joinrels.ts';
import { contain_volatile_functions } from './clauses.ts';
import { join_clause_is_movable_to, make_restrictinfo, restriction_is_or_clause } from './restrictinfo.ts';
import { is_andclause, is_orclause } from '../../../include/nodes/nodeFuncs.inline.ts';
import { JOIN_INNER } from '../../../include/nodes/nodes.ts';
import { RELOPT_BASEREL, SpecialJoinInfo } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import type { Index } from '../../../include/c.ts';
import type { Node, Selectivity } from '../../../include/nodes/nodes.ts';
import type { PlannerInfo, RelOptInfo, RestrictInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { BoolExpr, Expr } from '../../../include/nodes/primnodes.ts';

/**
 * extract_restriction_or_clauses
 *   Examine join OR-of-AND clauses to see if any useful restriction OR
 *   clauses can be extracted.  If so, add them to the query.
 *
 * Although a join clause must reference multiple relations overall,
 * an OR of ANDs clause might contain sub-clauses that reference just one
 * relation and can be used to build a restriction clause for that rel.
 * For example consider
 *   WHERE ((a.x = 42 AND b.y = 43) OR (a.x = 44 AND b.z = 45));
 * We can transform this into
 *   WHERE ((a.x = 42 AND b.y = 43) OR (a.x = 44 AND b.z = 45))
 *     AND (a.x = 42 OR a.x = 44)
 *     AND (b.y = 43 OR b.z = 45);
 * which allows the latter clauses to be applied during the scans of a and b,
 * perhaps as index qualifications, and in any case reducing the number of
 * rows arriving at the join.  In essence this is a partial transformation to
 * CNF (AND of ORs format).  It is not complete, however, because we do not
 * unravel the original OR --- doing so would usually bloat the qualification
 * expression to little gain.
 *
 * The added quals are partially redundant with the original OR, and therefore
 * would cause the size of the joinrel to be underestimated when it is finally
 * formed.  (This would be true of a full transformation to CNF as well; the
 * fault is not really in the transformation, but in clauselist_selectivity's
 * inability to recognize redundant conditions.)  We can compensate for this
 * redundancy by changing the cached selectivity of the original OR clause,
 * canceling out the (valid) reduction in the estimated sizes of the base
 * relations so that the estimated joinrel size remains the same.  This is
 * a MAJOR HACK: it depends on the fact that clause selectivities are cached
 * and on the fact that the same RestrictInfo node will appear in every
 * joininfo list that might be used when the joinrel is formed.
 * And it doesn't work in cases where the size estimation is nonlinear
 * (i.e., outer and IN joins).  But it beats not doing anything.
 *
 * We examine each base relation to see if join clauses associated with it
 * contain extractable restriction conditions.  If so, add those conditions
 * to the rel's baserestrictinfo and update the cached selectivities of the
 * join clauses.  Note that the same join clause will be examined afresh
 * from the point of view of each baserel that participates in it, so its
 * cached selectivity may get updated multiple times.
 */
export function extract_restriction_or_clauses(root: PlannerInfo): void {
  let rti: Index = 0;
  // Examine each baserel for potential join OR clauses
  for (rti = 1; rti < root.simple_rel_array_size >>> 0; rti++) {
    const rel: RelOptInfo = root.simple_rel_array[rti];
    let lc: ListCell = null;
    // there may be empty slots corresponding to non-baserel RTEs
    if (rel === null) {
      continue;
    } // sanity check on array
    // ignore RTEs that are "other rels"
    if (rel.reloptkind !== RELOPT_BASEREL) {
      continue;
    }
    // Find potentially interesting OR joinclauses.  We can use any
    // joinclause that is considered safe to move to this rel by the
    // parameterized-path machinery, even though what we are going to do
    // with it is not exactly a parameterized path.
    for (let lc__state = { l: rel.joininfo, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const rinfo: RestrictInfo = lc.ptr_value;
      if (restriction_is_or_clause(rinfo) && join_clause_is_movable_to(rinfo, rel)) {
        // Try to extract a qual for this rel only
        const orclause: Expr = extract_or_clause(rinfo, rel);
        // If successful, decide whether we want to use the clause,
        // and insert it into the rel's restrictinfo list if so.
        if (orclause) {
          consider_new_or_clause(root, rel, orclause, rinfo);
        }
      }
    }
  }
}

/** Is the given primitive (non-OR) RestrictInfo safe to move to the rel? */
export function is_safe_restriction_clause_for(rinfo: RestrictInfo, rel: RelOptInfo): boolean {
  // We want clauses that mention the rel, and only the rel.  So in
  // particular pseudoconstant clauses can be rejected quickly.  Then check
  // the clause's Var membership.
  if (rinfo.pseudoconstant) {
    return false;
  }
  if (!bms_equal(rinfo.clause_relids, rel.relids)) {
    return false;
  }
  // We don't want extra evaluations of any volatile functions
  if (contain_volatile_functions(rinfo.clause as any as Node)) {
    return false;
  }
  return true;
}

/**
 * Try to extract a restriction clause mentioning only "rel" from the given
 * join OR-clause.
 *
 * We must be able to extract at least one qual for this rel from each of
 * the arms of the OR, else we can't use it.
 *
 * Returns an OR clause (not a RestrictInfo!) pertaining to rel, or NULL
 * if no OR clause could be extracted.
 */
export function extract_or_clause(or_rinfo: RestrictInfo, rel: RelOptInfo): Expr {
  let clauselist: List = null;
  let lc: ListCell = null;
  // Scan each arm of the input OR clause.  Notice we descend into
  // or_rinfo->orclause, which has RestrictInfo nodes embedded below the
  // toplevel OR/AND structure.  This is useful because we can use the info
  // in those nodes to make is_safe_restriction_clause_for()'s checks
  // cheaper.  We'll strip those nodes from the returned tree, though,
  // meaning that fresh ones will be built if the clause is accepted as a
  // restriction clause.  This might seem wasteful --- couldn't we re-use
  // the existing RestrictInfos?  But that'd require assuming that
  // selectivity and other cached data is computed exactly the same way for
  // a restriction clause as for a join clause, which seems undesirable.
  for (let lc__state = { l: (or_rinfo.orclause as any as BoolExpr).args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const orarg: Node = lc.ptr_value;
    let subclauses: List = null;
    let subclause: Node = null;
    // OR arguments should be ANDs or sub-RestrictInfos
    if (is_andclause(orarg)) {
      const andargs: List = (orarg as any as BoolExpr).args;
      let lc2: ListCell = null;
      for (let lc2__state = { l: andargs, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        const rinfo: RestrictInfo = lc2.ptr_value;
        if (restriction_is_or_clause(rinfo)) {
          // Recurse to deal with nested OR.  Note we *must* recurse
          // here, this isn't just overly-tense optimization: we
          // have to descend far enough to find and strip all
          // RestrictInfos in the expression.
          let suborclause: Expr = null;
          suborclause = extract_or_clause(rinfo, rel);
          if (suborclause) {
            subclauses = lappend(subclauses, suborclause);
          }
        } else if (is_safe_restriction_clause_for(rinfo, rel)) {
          subclauses = lappend(subclauses, rinfo.clause);
        }
      }
    } else {
      const rinfo: RestrictInfo = orarg as any as RestrictInfo;
      if (is_safe_restriction_clause_for(rinfo, rel)) {
        subclauses = lappend(subclauses, rinfo.clause);
      }
    }
    // If nothing could be extracted from this arm, we can't do anything
    // with this OR clause.
    if (subclauses === null) {
      return null;
    }
    // OK, add subclause(s) to the result OR.  If we found more than one,
    // we need an AND node.  But if we found only one, and it is itself an
    // OR node, add its subclauses to the result instead; this is needed
    // to preserve AND/OR flatness (ie, no OR directly underneath OR).
    subclause = make_ands_explicit(subclauses) as any as Node;
    if (is_orclause(subclause)) {
      clauselist = list_concat(clauselist, (subclause as any as BoolExpr).args);
    } else {
      clauselist = lappend(clauselist, subclause);
    }
  }
  // If we got a restriction clause from every arm, wrap them up in an OR
  // node.  (In theory the OR node might be unnecessary, if there was only
  // one arm --- but then the input OR node was also redundant.)
  if (clauselist !== null) {
    return make_orclause(clauselist);
  }
  return null;
}

/**
 * Consider whether a successfully-extracted restriction OR clause is
 * actually worth using.  If so, add it to the planner's data structures,
 * and adjust the original join clause (join_or_rinfo) to compensate.
 */
export function consider_new_or_clause(root: PlannerInfo, rel: RelOptInfo, orclause: Expr, join_or_rinfo: RestrictInfo): void {
  let or_rinfo: RestrictInfo = null;
  let or_selec: Selectivity = 0;
  let orig_selec: Selectivity = 0;
  // Build a RestrictInfo from the new OR clause.  We can assume it's valid
  // as a base restriction clause.
  or_rinfo = make_restrictinfo(root, orclause, true, false, false, false, join_or_rinfo.security_level, null, null, null);
  // Estimate its selectivity.  (We could have done this earlier, but doing
  // it on the RestrictInfo representation allows the result to get cached,
  // saving work later.)
  or_selec = clause_selectivity(root, or_rinfo as any as Node, 0, JOIN_INNER, null);
  // The clause is only worth adding to the query if it rejects a useful
  // fraction of the base relation's rows; otherwise, it's just going to
  // cause duplicate computation (since we will still have to check the
  // original OR clause when the join is formed).  Somewhat arbitrarily, we
  // set the selectivity threshold at 0.9.
  if (or_selec > 0.9) {
    return; // forget it
  }
  // OK, add it to the rel's restriction-clause list.
  rel.baserestrictinfo = lappend(rel.baserestrictinfo, or_rinfo);
  rel.baserestrict_min_security = rel.baserestrict_min_security < or_rinfo.security_level ? rel.baserestrict_min_security : or_rinfo.security_level;
  // Adjust the original join OR clause's cached selectivity to compensate
  // for the selectivity of the added (but redundant) lower-level qual. This
  // should result in the join rel getting approximately the same rows
  // estimate as it would have gotten without all these shenanigans.
  //
  // XXX major hack alert: this depends on the assumption that the
  // selectivity will stay cached.
  //
  // XXX another major hack: we adjust only norm_selec, the cached
  // selectivity for JOIN_INNER semantics, even though the join clause
  // might've been an outer-join clause.  This is partly because we can't
  // easily identify the relevant SpecialJoinInfo here, and partly because
  // the linearity assumption we're making would fail anyway.  (If it is an
  // outer-join clause, "rel" must be on the nullable side, else we'd not
  // have gotten here.  So the computation of the join size is going to be
  // quite nonlinear with respect to the size of "rel", so it's not clear
  // how we ought to adjust outer_selec even if we could compute its
  // original value correctly.)
  if (or_selec > 0) {
    const sjinfo = new SpecialJoinInfo();
    // Make up a SpecialJoinInfo for JOIN_INNER semantics.  (Compare
    // approx_tuple_count() in costsize.c.)
    init_dummy_sjinfo(sjinfo, bms_difference(join_or_rinfo.clause_relids, rel.relids), rel.relids);
    // Compute inner-join size
    orig_selec = clause_selectivity(root, join_or_rinfo as any as Node, 0, JOIN_INNER, sjinfo);
    // And hack cached selectivity so join size remains the same
    join_or_rinfo.norm_selec = orig_selec / or_selec;
    // ensure result stays in sane range
    if (join_or_rinfo.norm_selec > 1) {
      join_or_rinfo.norm_selec = 1;
    }
    // as explained above, we don't touch outer_selec
  }
}

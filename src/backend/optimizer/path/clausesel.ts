// clausesel.c
//   Routines to compute clause selectivities
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/path/clausesel.c
import { bms_get_singleton_member, bms_is_member } from '../../nodes/bitmapset.ts';
import { equal } from '../../nodes/equalfuncs.ts';
import { NumRelids, estimate_expression_value, is_pseudo_constant_clause, is_pseudo_constant_clause_relids } from '../util/clauses.ts';
import { function_selectivity, join_selectivity, restriction_selectivity } from '../util/plancat.ts';
import { find_base_rel } from '../util/relnode.ts';
import { statext_clauselist_selectivity } from '../../statistics/extended_stats.ts';
import { booltestsel, boolvarsel, nulltestsel, rowcomparesel, scalararraysel } from '../../utils/adt/selfuncs.ts';
import { get_oprrest } from '../../utils/cache/lsyscache.ts';
import { get_leftop, get_notclausearg, get_rightop, is_andclause, is_funcclause, is_notclause, is_opclause, is_orclause } from '../../../include/nodes/nodeFuncs.inline.ts';
import { JOIN_INNER, T_BooleanTest, T_CoerceToDomain, T_Const, T_CurrentOfExpr, T_DistinctExpr, T_NullTest, T_Param, T_RelabelType, T_RestrictInfo, T_RowCompareExpr, T_ScalarArrayOpExpr, T_Var } from '../../../include/nodes/nodes.ts';
import { RTE_RELATION } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { IS_NULL } from '../../../include/nodes/primnodes.ts';
import { F_SCALARGESEL, F_SCALARGTSEL, F_SCALARLESEL, F_SCALARLTSEL } from '../../../include/utils/fmgroids.ts';
import { DEFAULT_INEQ_SEL, DEFAULT_RANGE_INEQ_SEL } from '../../../include/utils/selfuncs.ts';
import { Arr, Layout, Struct, elemAt } from '../../../runtime/c.ts';
import { DatumGetBool } from '../../../runtime/datum.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { JoinType, Node, Selectivity } from '../../../include/nodes/nodes.ts';
import type { PlannerInfo, RelOptInfo, RestrictInfo, SpecialJoinInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { BoolExpr, BooleanTest, CoerceToDomain, Const, CurrentOfExpr, Expr, FuncExpr, NullTest, OpExpr, RelabelType, RowCompareExpr, ScalarArrayOpExpr, Var } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

/**
 * Data structure for accumulating info about possible range-query
 * clause pairs in clauselist_selectivity.
 */
export class RangeQueryClause extends Struct {
  /** next in linked list */
  next: RangeQueryClause = null;
  /** The common variable of the clauses */
  var: Node = null;
  /** found a low-bound clause yet? */
  have_lobound: boolean = false;
  /** found a high-bound clause yet? */
  have_hibound: boolean = false;
  /** Selectivity of a var > something clause */
  lobound: Selectivity = 0;
  /** Selectivity of a var < something clause */
  hibound: Selectivity = 0;
  $copy(s: any): void { this.next = s.next; this.var = s.var; this.have_lobound = s.have_lobound; this.have_hibound = s.have_hibound; this.lobound = s.lobound; this.hibound = s.hibound; }
  $clear(): void { this.next = null; this.var = null; this.have_lobound = false; this.have_hibound = false; this.lobound = 0; this.hibound = 0; }
  static at(p: RangeQueryClause, i: number): RangeQueryClause { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["next", 0, "ptr", 0], ["var", 8, "ptr", 0], ["have_lobound", 16, "bool", 0], ["have_hibound", 17, "bool", 0], ["lobound", 24, "f64", 0], ["hibound", 32, "f64", 0]];
}

// Data structure for accumulating info about possible range-query
// clause pairs in clauselist_selectivity.

// next in linked list

// The common variable of the clauses

// found a low-bound clause yet?

// found a high-bound clause yet?

// Selectivity of a var > something clause

// Selectivity of a var < something clause

// ROUTINES TO COMPUTE SELECTIVITIES

/**
 * clauselist_selectivity -
 *   Compute the selectivity of an implicitly-ANDed list of boolean
 *   expression clauses.  The list can be empty, in which case 1.0
 *   must be returned.  List elements may be either RestrictInfos
 *   or bare expression clauses --- the former is preferred since
 *   it allows caching of results.
 *
 * See clause_selectivity() for the meaning of the additional parameters.
 *
 * The basic approach is to apply extended statistics first, on as many
 * clauses as possible, in order to capture cross-column dependencies etc.
 * The remaining clauses are then estimated by taking the product of their
 * selectivities, but that's only right if they have independent
 * probabilities, and in reality they are often NOT independent even if they
 * only refer to a single column.  So, we want to be smarter where we can.
 *
 * We also recognize "range queries", such as "x > 34 AND x < 42".  Clauses
 * are recognized as possible range query components if they are restriction
 * opclauses whose operators have scalarltsel or a related function as their
 * restriction selectivity estimator.  We pair up clauses of this form that
 * refer to the same variable.  An unpairable clause of this kind is simply
 * multiplied into the selectivity product in the normal way.  But when we
 * find a pair, we know that the selectivities represent the relative
 * positions of the low and high bounds within the column's range, so instead
 * of figuring the selectivity as hisel * losel, we can figure it as hisel +
 * losel - 1.  (To visualize this, see that hisel is the fraction of the range
 * below the high bound, while losel is the fraction above the low bound; so
 * hisel can be interpreted directly as a 0..1 value but we need to convert
 * losel to 1-losel before interpreting it as a value.  Then the available
 * range is 1-losel to hisel.  However, this calculation double-excludes
 * nulls, so really we need hisel + losel + null_frac - 1.)
 *
 * If either selectivity is exactly DEFAULT_INEQ_SEL, we forget this equation
 * and instead use DEFAULT_RANGE_INEQ_SEL.  The same applies if the equation
 * yields an impossible (negative) result.
 *
 * A free side-effect is that we can recognize redundant inequalities such
 * as "x < 4 AND x < 5"; only the tighter constraint will be counted.
 *
 * Of course this is all very dependent on the behavior of the inequality
 * selectivity functions; perhaps some day we can generalize the approach.
 */
export function clauselist_selectivity(root: PlannerInfo, clauses: List, varRelid: number, jointype: JoinType, sjinfo: SpecialJoinInfo): Selectivity {
  return clauselist_selectivity_ext(root, clauses, varRelid, jointype, sjinfo, true);
}

/**
 * clauselist_selectivity_ext -
 *   Extended version of clauselist_selectivity().  If "use_extended_stats"
 *   is false, all extended statistics will be ignored, and only per-column
 *   statistics will be used.
 */
export function clauselist_selectivity_ext(root: PlannerInfo, clauses: List, varRelid: number, jointype: JoinType, sjinfo: SpecialJoinInfo, use_extended_stats: boolean): Selectivity {
  let s1: Selectivity = 1;
  let rel: RelOptInfo = null;
  const estimatedclauses = [null] as Arr<Bitmapset>;
  const rqlist = [null] as Arr<RangeQueryClause>;
  let l: ListCell = null;
  let listidx: number = 0;
  // If there's exactly one clause, just go directly to
  // clause_selectivity_ext(). None of what we might do below is relevant.
  if (list_length(clauses) === 1) {
    return clause_selectivity_ext(root, list_nth_cell(clauses, 0).ptr_value, varRelid, jointype, sjinfo, use_extended_stats);
  }
  // Determine if these clauses reference a single relation.  If so, and if
  // it has extended statistics, try to apply those.
  rel = find_single_rel_for_clauses(root, clauses);
  if (use_extended_stats && rel !== null && rel.rtekind === RTE_RELATION && rel.statlist !== null) {
    // Estimate as many clauses as possible using extended statistics.
    //
    // 'estimatedclauses' is populated with the 0-based list position
    // index of clauses estimated here, and that should be ignored below.
    s1 = statext_clauselist_selectivity(root, clauses, varRelid, jointype, sjinfo, rel, estimatedclauses, false);
  }
  // Apply normal selectivity estimates for remaining clauses. We'll be
  // careful to skip any clauses which were already estimated above.
  //
  // Anything that doesn't look like a potential rangequery clause gets
  // multiplied into s1 and forgotten. Anything that does gets inserted into
  // an rqlist entry.
  listidx = -1;
  for (let l__state = { l: clauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    let clause: Node = l.ptr_value;
    let rinfo: RestrictInfo = null;
    let s2: Selectivity = 0;
    listidx++;
    // Skip this clause if it's already been estimated by some other
    // statistics above.
    if (bms_is_member(listidx, estimatedclauses[0])) {
      continue;
    }
    // Compute the selectivity of this clause in isolation
    s2 = clause_selectivity_ext(root, clause, varRelid, jointype, sjinfo, use_extended_stats);
    // Check for being passed a RestrictInfo.
    //
    // If it's a pseudoconstant RestrictInfo, then s2 is either 1.0 or
    // 0.0; just use that rather than looking for range pairs.
    if (clause.type === T_RestrictInfo) {
      rinfo = clause as any as RestrictInfo;
      if (rinfo.pseudoconstant) {
        s1 = s1 * s2;
        continue;
      }
      clause = rinfo.clause as any as Node;
    } else {
      rinfo = null;
    }
    // See if it looks like a restriction clause with a pseudoconstant on
    // one side.  (Anything more complicated than that might not behave in
    // the simple way we are expecting.)  Most of the tests here can be
    // done more efficiently with rinfo than without.
    if (is_opclause(clause) && list_length((clause as any as OpExpr).args) === 2) {
      const expr: OpExpr = clause as any as OpExpr;
      let varonleft: boolean = true;
      let ok: boolean = false;
      if (rinfo) {
        ok = rinfo.num_base_rels === 1 && (is_pseudo_constant_clause_relids(list_nth_cell(expr.args, 1).ptr_value, rinfo.right_relids) || (varonleft = false, is_pseudo_constant_clause_relids(list_nth_cell(expr.args, 0).ptr_value, rinfo.left_relids)));
      } else {
        ok = NumRelids(root, clause) === 1 && (is_pseudo_constant_clause(list_nth_cell(expr.args, 1).ptr_value) || (varonleft = false, is_pseudo_constant_clause(list_nth_cell(expr.args, 0).ptr_value)));
      }
      if (ok) {
        // If it's not a "<"/"<="/">"/">=" operator, just merge the
        // selectivity in generically.  But if it's the right oprrest,
        // add the clause to rqlist for later processing.
        switch (get_oprrest(expr.opno)) {
          case F_SCALARLTSEL:
          case F_SCALARLESEL:
            addRangeClause(rqlist, clause, varonleft, true, s2);
            break;
          case F_SCALARGTSEL:
          case F_SCALARGESEL:
            addRangeClause(rqlist, clause, varonleft, false, s2);
            break;
          default:
            // Just merge the selectivity in generically
            s1 = s1 * s2;
            break;
        }
        continue;
        // drop to loop bottom
      }
    }
    // Not the right form, so treat it generically.
    s1 = s1 * s2;
  }
  // Now scan the rangequery pair list.
  while (rqlist[0] !== null) {
    let rqnext: RangeQueryClause = null;
    if (rqlist[0].have_lobound && rqlist[0].have_hibound) {
      // Successfully matched a pair of range clauses
      let s2: Selectivity = 0;
      // Exact equality to the default value probably means the
      // selectivity function punted.  This is not airtight but should
      // be good enough.
      if (rqlist[0].hibound === DEFAULT_INEQ_SEL || rqlist[0].lobound === DEFAULT_INEQ_SEL) {
        s2 = DEFAULT_RANGE_INEQ_SEL;
      } else {
        s2 = rqlist[0].hibound + rqlist[0].lobound - 1;
        // Adjust for double-exclusion of NULLs
        s2 += nulltestsel(root, IS_NULL, rqlist[0].var, varRelid, jointype, sjinfo);
        // A zero or slightly negative s2 should be converted into a
        // small positive value; we probably are dealing with a very
        // tight range and got a bogus result due to roundoff errors.
        // However, if s2 is very negative, then we probably have
        // default selectivity estimates on one or both sides of the
        // range that we failed to recognize above for some reason.
        if (s2 <= 0) {
          if (s2 < -0.01) {
            // No data available --- use a default estimate that
            // is small, but not real small.
            s2 = DEFAULT_RANGE_INEQ_SEL;
          } else {
            // It's just roundoff error; use a small positive
            // value
            s2 = 1e-10;
          }
        }
      }
      // Merge in the selectivity of the pair of clauses
      s1 *= s2;
    } else {
      // Only found one of a pair, merge it in generically
      if (rqlist[0].have_lobound) {
        s1 *= rqlist[0].lobound;
      } else {
        s1 *= rqlist[0].hibound;
      }
    }
    // release storage and advance
    rqnext = rqlist[0].next;
    pfree(rqlist[0]);
    rqlist[0] = rqnext;
  }
  return s1;
}

/**
 * clauselist_selectivity_or -
 *   Compute the selectivity of an implicitly-ORed list of boolean
 *   expression clauses.  The list can be empty, in which case 0.0
 *   must be returned.  List elements may be either RestrictInfos
 *   or bare expression clauses --- the former is preferred since
 *   it allows caching of results.
 *
 * See clause_selectivity() for the meaning of the additional parameters.
 *
 * The basic approach is to apply extended statistics first, on as many
 * clauses as possible, in order to capture cross-column dependencies etc.
 * The remaining clauses are then estimated as if they were independent.
 */
export function clauselist_selectivity_or(root: PlannerInfo, clauses: List, varRelid: number, jointype: JoinType, sjinfo: SpecialJoinInfo, use_extended_stats: boolean): Selectivity {
  let s1: Selectivity = 0;
  let rel: RelOptInfo = null;
  const estimatedclauses = [null] as Arr<Bitmapset>;
  let lc: ListCell = null;
  let listidx: number = 0;
  // Determine if these clauses reference a single relation.  If so, and if
  // it has extended statistics, try to apply those.
  rel = find_single_rel_for_clauses(root, clauses);
  if (use_extended_stats && rel !== null && rel.rtekind === RTE_RELATION && rel.statlist !== null) {
    // Estimate as many clauses as possible using extended statistics.
    //
    // 'estimatedclauses' is populated with the 0-based list position
    // index of clauses estimated here, and that should be ignored below.
    s1 = statext_clauselist_selectivity(root, clauses, varRelid, jointype, sjinfo, rel, estimatedclauses, true);
  }
  // Estimate the remaining clauses as if they were independent.
  //
  // Selectivities for an OR clause are computed as s1+s2 - s1*s2 to account
  // for the probable overlap of selected tuple sets.
  //
  // XXX is this too conservative?
  listidx = -1;
  for (let lc__state = { l: clauses, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let s2: Selectivity = 0;
    listidx++;
    // Skip this clause if it's already been estimated by some other
    // statistics above.
    if (bms_is_member(listidx, estimatedclauses[0])) {
      continue;
    }
    s2 = clause_selectivity_ext(root, lc.ptr_value, varRelid, jointype, sjinfo, use_extended_stats);
    s1 = s1 + s2 - s1 * s2;
  }
  return s1;
}

/**
 * addRangeClause --- add a new range clause for clauselist_selectivity
 *
 * Here is where we try to match up pairs of range-query clauses
 */
export function addRangeClause(rqlist: Arr<RangeQueryClause>, clause: Node, varonleft: boolean, isLTsel: boolean, s2: Selectivity): void {
  let rqelem: RangeQueryClause = null;
  let var_: Node = null;
  let is_lobound: boolean = false;
  if (varonleft) {
    var_ = get_leftop(clause as any as Expr);
    is_lobound = !isLTsel; // x < something is high bound
  } else {
    var_ = get_rightop(clause as any as Expr);
    is_lobound = isLTsel; // something < x is low bound
  }
  for (rqelem = rqlist[0]; rqelem; rqelem = rqelem.next) {
    // We use full equal() here because the "var" might be a function of
    // one or more attributes of the same relation...
    if (!equal(var_, rqelem.var)) {
      continue;
    }
    // Found the right group to put this clause in
    if (is_lobound) {
      if (!rqelem.have_lobound) {
        rqelem.have_lobound = true;
        rqelem.lobound = s2;
      } else {
        // We have found two similar clauses, such as
        // x < y AND x <= z.
        // Keep only the more restrictive one.
        if (rqelem.lobound > s2) {
          rqelem.lobound = s2;
        }
      }
    } else {
      if (!rqelem.have_hibound) {
        rqelem.have_hibound = true;
        rqelem.hibound = s2;
      } else {
        // We have found two similar clauses, such as
        // x > y AND x >= z.
        // Keep only the more restrictive one.
        if (rqelem.hibound > s2) {
          rqelem.hibound = s2;
        }
      }
    }
    return;
  }
  // No matching var found, so make a new clause-pair data structure
  rqelem = new RangeQueryClause();
  rqelem.var = var_;
  if (is_lobound) {
    rqelem.have_lobound = true;
    rqelem.have_hibound = false;
    rqelem.lobound = s2;
  } else {
    rqelem.have_lobound = false;
    rqelem.have_hibound = true;
    rqelem.hibound = s2;
  }
  rqelem.next = rqlist[0];
  rqlist[0] = rqelem;
}

/**
 * find_single_rel_for_clauses
 *   Examine each clause in 'clauses' and determine if all clauses
 *   reference only a single relation.  If so return that relation,
 *   otherwise return NULL.
 */
export function find_single_rel_for_clauses(root: PlannerInfo, clauses: List): RelOptInfo {
  let lastrelid: number = 0;
  let l: ListCell = null;
  for (let l__state = { l: clauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rinfo: RestrictInfo = l.ptr_value;
    const relid = [0];
    // If we have a list of bare clauses rather than RestrictInfos, we
    // could pull out their relids the hard way with pull_varnos().
    // However, currently the extended-stats machinery won't do anything
    // with non-RestrictInfo clauses anyway, so there's no point in
    // spending extra cycles; just fail if that's what we have.
    //
    // An exception to that rule is if we have a bare BoolExpr AND clause.
    // We treat this as a special case because the restrictinfo machinery
    // doesn't build RestrictInfos on top of AND clauses.
    if (is_andclause(rinfo)) {
      let rel: RelOptInfo = null;
      rel = find_single_rel_for_clauses(root, (rinfo as any as BoolExpr).args);
      if (rel === null) {
        return null;
      }
      if (lastrelid === 0) {
        lastrelid = rel.relid | 0;
      } else if (rel.relid !== lastrelid >>> 0) {
        return null;
      }
      continue;
    }
    if ((rinfo as any as Node).type !== T_RestrictInfo) {
      return null;
    }
    if (rinfo.clause_relids === null) {
      continue;
    }
    // we can ignore variable-free clauses
    if (!bms_get_singleton_member(rinfo.clause_relids, relid)) {
      return null; // multiple relations in this clause
    }
    if (lastrelid === 0) {
      lastrelid = relid[0]; // first clause referencing a relation
    } else if (relid[0] !== lastrelid) {
      return null; // relation not same as last one
    }
  }
  if (lastrelid !== 0) {
    return find_base_rel(root, lastrelid);
  }
  return null; // no clauses
}

/**
 * treat_as_join_clause -
 *   Decide whether an operator clause is to be handled by the
 *   restriction or join estimator.  Subroutine for clause_selectivity().
 */
export function treat_as_join_clause(root: PlannerInfo, clause: Node, rinfo: RestrictInfo, varRelid: number, sjinfo: SpecialJoinInfo): boolean {
  if (varRelid !== 0) {
    // Caller is forcing restriction mode (eg, because we are examining an
    // inner indexscan qual).
    return false;
  } else if (sjinfo === null) {
    // It must be a restriction clause, since it's being evaluated at a
    // scan node.
    return false;
  } else {
    // Otherwise, it's a join if there's more than one base relation used.
    // We can optimize this calculation if an rinfo was passed.
    //
    // XXX  Since we know the clause is being evaluated at a join, the
    // only way it could be single-relation is if it was delayed by outer
    // joins.  We intentionally count only baserels here, not OJs that
    // might be present in rinfo->clause_relids, so that we direct such
    // cases to the restriction qual estimators not join estimators.
    // Eventually some notice should be taken of the possibility of
    // injected nulls, but we'll likely want to do that in the restriction
    // estimators rather than starting to treat such cases as join quals.
    if (rinfo) {
      return rinfo.num_base_rels > 1;
    } else {
      return NumRelids(root, clause) > 1;
    }
  }
}

/**
 * clause_selectivity -
 *   Compute the selectivity of a general boolean expression clause.
 *
 * The clause can be either a RestrictInfo or a plain expression.  If it's
 * a RestrictInfo, we try to cache the selectivity for possible re-use,
 * so passing RestrictInfos is preferred.
 *
 * varRelid is either 0 or a rangetable index.
 *
 * When varRelid is not 0, only variables belonging to that relation are
 * considered in computing selectivity; other vars are treated as constants
 * of unknown values.  This is appropriate for estimating the selectivity of
 * a join clause that is being used as a restriction clause in a scan of a
 * nestloop join's inner relation --- varRelid should then be the ID of the
 * inner relation.
 *
 * When varRelid is 0, all variables are treated as variables.  This
 * is appropriate for ordinary join clauses and restriction clauses.
 *
 * jointype is the join type, if the clause is a join clause.  Pass JOIN_INNER
 * if the clause isn't a join clause.
 *
 * sjinfo is NULL for a non-join clause, otherwise it provides additional
 * context information about the join being performed.  There are some
 * special cases:
 * 1. For a special (not INNER) join, sjinfo is always a member of
 *    root->join_info_list.
 * 2. For an INNER join, sjinfo is just a transient struct, and only the
 *    relids and jointype fields in it can be trusted.
 * It is possible for jointype to be different from sjinfo->jointype.
 * This indicates we are considering a variant join: either with
 * the LHS and RHS switched, or with one input unique-ified.
 *
 * Note: when passing nonzero varRelid, it's normally appropriate to set
 * jointype == JOIN_INNER, sjinfo == NULL, even if the clause is really a
 * join clause; because we aren't treating it as a join clause.
 */
export function clause_selectivity(root: PlannerInfo, clause: Node, varRelid: number, jointype: JoinType, sjinfo: SpecialJoinInfo): Selectivity {
  return clause_selectivity_ext(root, clause, varRelid, jointype, sjinfo, true);
}

/**
 * clause_selectivity_ext -
 *   Extended version of clause_selectivity().  If "use_extended_stats" is
 *   false, all extended statistics will be ignored, and only per-column
 *   statistics will be used.
 */
export function clause_selectivity_ext(root: PlannerInfo, clause: Node, varRelid: number, jointype: JoinType, sjinfo: SpecialJoinInfo, use_extended_stats: boolean): Selectivity {
  let s1: Selectivity = 0.5; // default for any unhandled clause type
  let rinfo: RestrictInfo = null;
  let cacheable: boolean = false;
  if (clause === null) {
    // can this still happen?
    return s1;
  }
  if (clause.type === T_RestrictInfo) {
    rinfo = clause as any as RestrictInfo;
    // If the clause is marked pseudoconstant, then it will be used as a
    // gating qual and should not affect selectivity estimates; hence
    // return 1.0.  The only exception is that a constant FALSE may be
    // taken as having selectivity 0.0, since it will surely mean no rows
    // out of the plan.  This case is simple enough that we need not
    // bother caching the result.
    if (rinfo.pseudoconstant) {
      if ((rinfo.clause as any as Node).type !== T_Const) {
        return 1;
      }
    }
    // If the clause is marked redundant, always return 1.0.
    if (rinfo.norm_selec > 1) {
      return 1;
    }
    // If possible, cache the result of the selectivity calculation for
    // the clause.  We can cache if varRelid is zero or the clause
    // contains only vars of that relid --- otherwise varRelid will affect
    // the result, so mustn't cache.  Outer join quals might be examined
    // with either their join's actual jointype or JOIN_INNER, so we need
    // two cache variables to remember both cases.  Note: we assume the
    // result won't change if we are switching the input relations or
    // considering a unique-ified case, so we only need one cache variable
    // for all non-JOIN_INNER cases.
    if (varRelid === 0 || rinfo.num_base_rels === 0 || rinfo.num_base_rels === 1 && bms_is_member(varRelid, rinfo.clause_relids)) {
      // Cacheable --- do we already have the result?
      if (jointype === JOIN_INNER) {
        if (rinfo.norm_selec >= 0) {
          return rinfo.norm_selec;
        }
      } else {
        if (rinfo.outer_selec >= 0) {
          return rinfo.outer_selec;
        }
      }
      cacheable = true;
    }
    // Proceed with examination of contained clause.  If the clause is an
    // OR-clause, we want to look at the variant with sub-RestrictInfos,
    // so that per-subclause selectivities can be cached.
    if (rinfo.orclause) {
      clause = rinfo.orclause as any as Node;
    } else {
      clause = rinfo.clause as any as Node;
    }
  }
  if (clause.type === T_Var) {
    const var_: Var = clause as any as Var;
    // We probably shouldn't ever see an uplevel Var here, but if we do,
    // return the default selectivity...
    if (var_.varlevelsup === 0 && (varRelid === 0 || varRelid === var_.varno)) {
      // Use the restriction selectivity function for a bool Var
      s1 = boolvarsel(root, var_ as any as Node, varRelid);
    }
  } else if (clause.type === T_Const) {
    // bool constant is pretty easy...
    const con: Const = clause as any as Const;
    s1 = con.constisnull ? 0 : DatumGetBool(con.constvalue) ? 1 : 0;
  } else if (clause.type === T_Param) {
    // see if we can replace the Param
    const subst: Node = estimate_expression_value(root, clause);
    if (subst.type === T_Const) {
      // bool constant is pretty easy...
      const con: Const = subst as any as Const;
      s1 = con.constisnull ? 0 : DatumGetBool(con.constvalue) ? 1 : 0;
    }
    // XXX any way to do better than default?
  } else if (is_notclause(clause)) {
    // inverse of the selectivity of the underlying clause
    s1 = 1 - clause_selectivity_ext(root, get_notclausearg(clause as any as Expr) as any as Node, varRelid, jointype, sjinfo, use_extended_stats);
  } else if (is_andclause(clause)) {
    // share code with clauselist_selectivity()
    s1 = clauselist_selectivity_ext(root, (clause as any as BoolExpr).args, varRelid, jointype, sjinfo, use_extended_stats);
  } else if (is_orclause(clause)) {
    // Almost the same thing as clauselist_selectivity, but with the
    // clauses connected by OR.
    s1 = clauselist_selectivity_or(root, (clause as any as BoolExpr).args, varRelid, jointype, sjinfo, use_extended_stats);
  } else if (is_opclause(clause) || clause.type === T_DistinctExpr) {
    const opclause: OpExpr = clause as any as OpExpr;
    const opno: Oid = opclause.opno;
    if (treat_as_join_clause(root, clause, rinfo, varRelid, sjinfo)) {
      // Estimate selectivity for a join clause.
      s1 = join_selectivity(root, opno, opclause.args, opclause.inputcollid, jointype, sjinfo);
    } else {
      // Estimate selectivity for a restriction clause.
      s1 = restriction_selectivity(root, opno, opclause.args, opclause.inputcollid, varRelid);
    }
    // DistinctExpr has the same representation as OpExpr, but the
    // contained operator is "=" not "<>", so we must negate the result.
    // This estimation method doesn't give the right behavior for nulls,
    // but it's better than doing nothing.
    if (clause.type === T_DistinctExpr) {
      s1 = 1 - s1;
    }
  } else if (is_funcclause(clause)) {
    const funcclause: FuncExpr = clause as any as FuncExpr;
    // Try to get an estimate from the support function, if any
    s1 = function_selectivity(root, funcclause.funcid, funcclause.args, funcclause.inputcollid, treat_as_join_clause(root, clause, rinfo, varRelid, sjinfo), varRelid, jointype, sjinfo);
    // If no support, fall back on boolvarsel
    if (s1 < 0) {
      s1 = boolvarsel(root, clause, varRelid);
    }
  } else if (clause.type === T_ScalarArrayOpExpr) {
    // Use node specific selectivity calculation function
    s1 = scalararraysel(root, clause as any as ScalarArrayOpExpr, treat_as_join_clause(root, clause, rinfo, varRelid, sjinfo), varRelid, jointype, sjinfo);
  } else if (clause.type === T_RowCompareExpr) {
    // Use node specific selectivity calculation function
    s1 = rowcomparesel(root, clause as any as RowCompareExpr, varRelid, jointype, sjinfo);
  } else if (clause.type === T_NullTest) {
    // Use node specific selectivity calculation function
    s1 = nulltestsel(root, (clause as any as NullTest).nulltesttype, (clause as any as NullTest).arg as any as Node, varRelid, jointype, sjinfo);
  } else if (clause.type === T_BooleanTest) {
    // Use node specific selectivity calculation function
    s1 = booltestsel(root, (clause as any as BooleanTest).booltesttype, (clause as any as BooleanTest).arg as any as Node, varRelid, jointype, sjinfo);
  } else if (clause.type === T_CurrentOfExpr) {
    // CURRENT OF selects at most one row of its table
    const cexpr: CurrentOfExpr = clause as any as CurrentOfExpr;
    const crel: RelOptInfo = find_base_rel(root, cexpr.cvarno | 0);
    if (crel.tuples > 0) {
      s1 = 1 / crel.tuples;
    }
  } else if (clause.type === T_RelabelType) {
    // Not sure this case is needed, but it can't hurt
    s1 = clause_selectivity_ext(root, (clause as any as RelabelType).arg as any as Node, varRelid, jointype, sjinfo, use_extended_stats);
  } else if (clause.type === T_CoerceToDomain) {
    // Not sure this case is needed, but it can't hurt
    s1 = clause_selectivity_ext(root, (clause as any as CoerceToDomain).arg as any as Node, varRelid, jointype, sjinfo, use_extended_stats);
  } else {
    // For anything else, see if we can consider it as a boolean variable.
    // This only works if it's an immutable expression in Vars of a single
    // relation; but there's no point in us checking that here because
    // boolvarsel() will do it internally, and return a suitable default
    // selectivity if not.
    s1 = boolvarsel(root, clause, varRelid);
  }
  // Cache the result if possible
  if (cacheable) {
    if (jointype === JOIN_INNER) {
      rinfo.norm_selec = s1;
    } else {
      rinfo.outer_selec = s1;
    }
  }
  // SELECTIVITY_DEBUG
  return s1;
}

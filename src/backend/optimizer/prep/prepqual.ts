// prepqual.c
//   Routines for preprocessing qualification expressions
//
//
// While the parser will produce flattened (N-argument) AND/OR trees from
// simple sequences of AND'ed or OR'ed clauses, there might be an AND clause
// directly underneath another AND, or OR underneath OR, if the input was
// oddly parenthesized.  Also, rule expansion and subquery flattening could
// produce such parsetrees.  The planner wants to flatten all such cases
// to ensure consistent optimization behavior.
//
// Formerly, this module was responsible for doing the initial flattening,
// but now we leave it to eval_const_expressions to do that since it has to
// make a complete pass over the expression tree anyway.  Instead, we just
// have to ensure that our manipulations preserve AND/OR flatness.
// pull_ands() and pull_ors() are used to maintain flatness of the AND/OR
// tree after local transformations that might introduce nested AND/ORs.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/prep/prepqual.c
import { equal } from '../../nodes/equalfuncs.ts';
import { lappend, list_concat, list_difference, list_make1_impl, list_member, list_union } from '../../nodes/list.ts';
import { makeBoolConst, make_andclause, make_notclause, make_orclause } from '../../nodes/makefuncs.ts';
import { get_negator } from '../../utils/cache/lsyscache.ts';
import { is_andclause, is_orclause } from '../../../include/nodes/nodeFuncs.inline.ts';
import { T_BoolExpr, T_BooleanTest, T_Const, T_List, T_NullTest, T_OpExpr, T_ScalarArrayOpExpr } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { AND_EXPR, BooleanTest, IS_FALSE, IS_NOT_FALSE, IS_NOT_NULL, IS_NOT_TRUE, IS_NOT_UNKNOWN, IS_NULL, IS_TRUE, IS_UNKNOWN, NOT_EXPR, NullTest, OR_EXPR, OpExpr, ScalarArrayOpExpr } from '../../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { makeNode } from '../../../runtime/c.ts';
import { DatumGetBool } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { BoolExpr, Const, Expr } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'prepqual.c';

/**
 * negate_clause
 *   Negate a Boolean expression.
 *
 * Input is a clause to be negated (e.g., the argument of a NOT clause).
 * Returns a new clause equivalent to the negation of the given clause.
 *
 * Although this can be invoked on its own, it's mainly intended as a helper
 * for eval_const_expressions(), and that context drives several design
 * decisions.  In particular, if the input is already AND/OR flat, we must
 * preserve that property.  We also don't bother to recurse in situations
 * where we can assume that lower-level executions of eval_const_expressions
 * would already have simplified sub-clauses of the input.
 *
 * The difference between this and a simple make_notclause() is that this
 * tries to get rid of the NOT node by logical simplification.  It's clearly
 * always a win if the NOT node can be eliminated altogether.  However, our
 * use of DeMorgan's laws could result in having more NOT nodes rather than
 * fewer.  We do that unconditionally anyway, because in WHERE clauses it's
 * important to expose as much top-level AND/OR structure as possible.
 * Also, eliminating an intermediate NOT may allow us to flatten two levels
 * of AND or OR together that we couldn't have otherwise.  Finally, one of
 * the motivations for doing this is to ensure that logically equivalent
 * expressions will be seen as physically equal(), so we should always apply
 * the same transformations.
 */
export function negate_clause(node: Node): Node {
  if (node === null) {
    // should not happen
    throw elog(21, $c, 76, 'negate_clause')("can't negate an empty subexpression");
  }
  switch (node.type) {
    case T_Const:
      {
        const c: Const = node as any as Const;
        // NOT NULL is still NULL
        if (c.constisnull) {
          return makeBoolConst(false, true);
        }
        // otherwise pretty easy
        return makeBoolConst(!DatumGetBool(c.constvalue), false);
      }
      break;
    case T_OpExpr:
      {
        // Negate operator if possible: (NOT (< A B)) => (>= A B)
        const opexpr: OpExpr = node as any as OpExpr;
        const negator: Oid = get_negator(opexpr.opno);
        if (negator) {
          const newopexpr: OpExpr = makeNode(OpExpr, T_OpExpr);
          newopexpr.opno = negator;
          newopexpr.opfuncid = InvalidOid;
          newopexpr.opresulttype = opexpr.opresulttype;
          newopexpr.opretset = opexpr.opretset;
          newopexpr.opcollid = opexpr.opcollid;
          newopexpr.inputcollid = opexpr.inputcollid;
          newopexpr.args = opexpr.args;
          newopexpr.location = opexpr.location;
          return newopexpr as any as Node;
        }
      }
      break;
    case T_ScalarArrayOpExpr:
      {
        // Negate a ScalarArrayOpExpr if its operator has a negator;
        // for example x = ANY (list) becomes x <> ALL (list)
        const saopexpr: ScalarArrayOpExpr = node as any as ScalarArrayOpExpr;
        const negator: Oid = get_negator(saopexpr.opno);
        if (negator) {
          const newopexpr: ScalarArrayOpExpr = makeNode(ScalarArrayOpExpr, T_ScalarArrayOpExpr);
          newopexpr.opno = negator;
          newopexpr.opfuncid = InvalidOid;
          newopexpr.hashfuncid = InvalidOid;
          newopexpr.negfuncid = InvalidOid;
          newopexpr.useOr = !saopexpr.useOr;
          newopexpr.inputcollid = saopexpr.inputcollid;
          newopexpr.args = saopexpr.args;
          newopexpr.location = saopexpr.location;
          return newopexpr as any as Node;
        }
      }
      break;
    case T_BoolExpr:
      {
        const expr: BoolExpr = node as any as BoolExpr;
        switch (expr.boolop) {
          // Apply DeMorgan's Laws:
          //   (NOT (AND A B)) => (OR (NOT A) (NOT B))
          //   (NOT (OR A B))  => (AND (NOT A) (NOT B))
          // i.e., swap AND for OR and negate each subclause.
          //
          // If the input is already AND/OR flat and has no NOT
          // directly above AND or OR, this transformation preserves
          // those properties.  For example, if no direct child of
          // the given AND clause is an AND or a NOT-above-OR, then
          // the recursive calls of negate_clause() can't return any
          // OR clauses.  So we needn't call pull_ors() before
          // building a new OR clause.  Similarly for the OR case.
          case AND_EXPR:
            {
              let nargs: List = null;
              let lc: ListCell = null;
              for (let lc__state = { l: expr.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
                nargs = lappend(nargs, negate_clause(lc.ptr_value));
              }
              return make_orclause(nargs) as any as Node;
            }
            break;
          case OR_EXPR:
            {
              let nargs: List = null;
              let lc: ListCell = null;
              for (let lc__state = { l: expr.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
                nargs = lappend(nargs, negate_clause(lc.ptr_value));
              }
              return make_andclause(nargs) as any as Node;
            }
            break;
          case NOT_EXPR:
            // NOT underneath NOT: they cancel.  We assume the
            // input is already simplified, so no need to recurse.
            return list_nth_cell(expr.args, 0).ptr_value;
          default:
            throw elog(21, $c, 194, 'negate_clause')("unrecognized boolop: %d", expr.boolop | 0);
            break;
        }
      }
      break;
    case T_NullTest:
      {
        const expr: NullTest = node as any as NullTest;
        // In the rowtype case, the two flavors of NullTest are *not*
        // logical inverses, so we can't simplify.  But it does work
        // for scalar datatypes.
        if (!expr.argisrow) {
          const newexpr: NullTest = makeNode(NullTest, T_NullTest);
          newexpr.arg = expr.arg;
          newexpr.nulltesttype = (expr.nulltesttype === IS_NULL ? IS_NOT_NULL : IS_NULL) >>> 0;
          newexpr.argisrow = expr.argisrow;
          newexpr.location = expr.location;
          return newexpr as any as Node;
        }
      }
      break;
    case T_BooleanTest:
      {
        const expr: BooleanTest = node as any as BooleanTest;
        const newexpr: BooleanTest = makeNode(BooleanTest, T_BooleanTest);
        newexpr.arg = expr.arg;
        switch (expr.booltesttype) {
          case IS_TRUE:
            newexpr.booltesttype = IS_NOT_TRUE;
            break;
          case IS_NOT_TRUE:
            newexpr.booltesttype = IS_TRUE;
            break;
          case IS_FALSE:
            newexpr.booltesttype = IS_NOT_FALSE;
            break;
          case IS_NOT_FALSE:
            newexpr.booltesttype = IS_FALSE;
            break;
          case IS_UNKNOWN:
            newexpr.booltesttype = IS_NOT_UNKNOWN;
            break;
          case IS_NOT_UNKNOWN:
            newexpr.booltesttype = IS_UNKNOWN;
            break;
          default:
            throw elog(21, $c, 249, 'negate_clause')("unrecognized booltesttype: %d", expr.booltesttype | 0);
            break;
        }
        newexpr.location = expr.location;
        return newexpr as any as Node;
      }
      break;
    default:
      // else fall through
      break;
  }
  // Otherwise we don't know how to simplify this, so just tack on an
  // explicit NOT node.
  return make_notclause(node as any as Expr) as any as Node;
}

/**
 * canonicalize_qual
 *   Convert a qualification expression to the most useful form.
 *
 * This is primarily intended to be used on top-level WHERE (or JOIN/ON)
 * clauses.  It can also be used on top-level CHECK constraints, for which
 * pass is_check = true.  DO NOT call it on any expression that is not known
 * to be one or the other, as it might apply inappropriate simplifications.
 *
 * The name of this routine is a holdover from a time when it would try to
 * force the expression into canonical AND-of-ORs or OR-of-ANDs form.
 * Eventually, we recognized that that had more theoretical purity than
 * actual usefulness, and so now the transformation doesn't involve any
 * notion of reaching a canonical form.
 *
 * NOTE: we assume the input has already been through eval_const_expressions
 * and therefore possesses AND/OR flatness.  Formerly this function included
 * its own flattening logic, but that requires a useless extra pass over the
 * tree.
 *
 * Returns the modified qualification.
 */
export function canonicalize_qual(qual: Expr, is_check: boolean): Expr {
  let newqual: Expr = null;
  // Quick exit for empty qual
  if (qual === null) {
    return null;
  }
  // This should not be invoked on quals in implicit-AND format
  // Pull up redundant subclauses in OR-of-AND trees.  We do this only
  // within the top-level AND/OR structure; there's no point in looking
  // deeper.  Also remove any NULL constants in the top-level structure.
  newqual = find_duplicate_ors(qual, is_check);
  return newqual;
}

/**
 * pull_ands
 *   Recursively flatten nested AND clauses into a single and-clause list.
 *
 * Input is the arglist of an AND clause.
 * Returns the rebuilt arglist (note original list structure is not touched).
 */
export function pull_ands(andlist: List): List {
  let out_list: List = null;
  let arg: ListCell = null;
  for (let arg__state = { l: andlist, i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
    const subexpr: Node = arg.ptr_value;
    if (is_andclause(subexpr)) {
      out_list = list_concat(out_list, pull_ands((subexpr as any as BoolExpr).args));
    } else {
      out_list = lappend(out_list, subexpr);
    }
  }
  return out_list;
}

/**
 * pull_ors
 *   Recursively flatten nested OR clauses into a single or-clause list.
 *
 * Input is the arglist of an OR clause.
 * Returns the rebuilt arglist (note original list structure is not touched).
 */
export function pull_ors(orlist: List): List {
  let out_list: List = null;
  let arg: ListCell = null;
  for (let arg__state = { l: orlist, i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
    const subexpr: Node = arg.ptr_value;
    if (is_orclause(subexpr)) {
      out_list = list_concat(out_list, pull_ors((subexpr as any as BoolExpr).args));
    } else {
      out_list = lappend(out_list, subexpr);
    }
  }
  return out_list;
}

// The following code attempts to apply the inverse OR distributive law:
//   ((A AND B) OR (A AND C))  =>  (A AND (B OR C))
// That is, locate OR clauses in which every subclause contains an
// identical term, and pull out the duplicated terms.
//
// This may seem like a fairly useless activity, but it turns out to be
// applicable to many machine-generated queries, and there are also queries
// in some of the TPC benchmarks that need it.  This was in fact almost the
// sole useful side-effect of the old prepqual code that tried to force
// the query into canonical AND-of-ORs form: the canonical equivalent of
//   ((A AND B) OR (A AND C))
// is
//   ((A OR A) AND (A OR C) AND (B OR A) AND (B OR C))
// which the code was able to simplify to
//   (A AND (A OR C) AND (B OR A) AND (B OR C))
// thus successfully extracting the common condition A --- but at the cost
// of cluttering the qual with many redundant clauses.

/**
 * find_duplicate_ors
 *   Given a qualification tree with the NOTs pushed down, search for
 *   OR clauses to which the inverse OR distributive law might apply.
 *   Only the top-level AND/OR structure is searched.
 *
 * While at it, we remove any NULL constants within the top-level AND/OR
 * structure, eg in a WHERE clause, "x OR NULL::boolean" is reduced to "x".
 * In general that would change the result, so eval_const_expressions can't
 * do it; but at top level of WHERE, we don't need to distinguish between
 * FALSE and NULL results, so it's valid to treat NULL::boolean the same
 * as FALSE and then simplify AND/OR accordingly.  Conversely, in a top-level
 * CHECK constraint, we may treat a NULL the same as TRUE.
 *
 * Returns the modified qualification.  AND/OR flatness is preserved.
 */
export function find_duplicate_ors(qual: Expr, is_check: boolean): Expr {
  if (is_orclause(qual)) {
    let orlist: List = null;
    let temp: ListCell = null;
    // Recurse
    for (let temp__state = { l: (qual as any as BoolExpr).args, i: 0 } as ForEachState; temp__state.l !== null && temp__state.i < temp__state.l.length ? (temp = ListCell.at(temp__state.l.elements, temp__state.i), 1) : (temp = null, 0); temp__state.i++) {
      let arg: Expr = temp.ptr_value;
      arg = find_duplicate_ors(arg, is_check);
      // Get rid of any constant inputs
      if (arg !== null && (arg as any as Node).type === T_Const) {
        const carg: Const = arg as any as Const;
        if (is_check) {
          // Within OR in CHECK, drop constant FALSE
          if (!carg.constisnull && !DatumGetBool(carg.constvalue)) {
            continue;
          }
          // Constant TRUE or NULL, so OR reduces to TRUE
          return makeBoolConst(true, false) as any as Expr;
        } else {
          // Within OR in WHERE, drop constant FALSE or NULL
          if (carg.constisnull || !DatumGetBool(carg.constvalue)) {
            continue;
          }
          // Constant TRUE, so OR reduces to TRUE
          return arg;
        }
      }
      orlist = lappend(orlist, arg);
    }
    // Flatten any ORs pulled up to just below here
    orlist = pull_ors(orlist);
    // Now we can look for duplicate ORs
    return process_duplicate_ors(orlist);
  } else if (is_andclause(qual)) {
    let andlist: List = null;
    let temp: ListCell = null;
    // Recurse
    for (let temp__state = { l: (qual as any as BoolExpr).args, i: 0 } as ForEachState; temp__state.l !== null && temp__state.i < temp__state.l.length ? (temp = ListCell.at(temp__state.l.elements, temp__state.i), 1) : (temp = null, 0); temp__state.i++) {
      let arg: Expr = temp.ptr_value;
      arg = find_duplicate_ors(arg, is_check);
      // Get rid of any constant inputs
      if (arg !== null && (arg as any as Node).type === T_Const) {
        const carg: Const = arg as any as Const;
        if (is_check) {
          // Within AND in CHECK, drop constant TRUE or NULL
          if (carg.constisnull || DatumGetBool(carg.constvalue)) {
            continue;
          }
          // Constant FALSE, so AND reduces to FALSE
          return arg;
        } else {
          // Within AND in WHERE, drop constant TRUE
          if (!carg.constisnull && DatumGetBool(carg.constvalue)) {
            continue;
          }
          // Constant FALSE or NULL, so AND reduces to FALSE
          return makeBoolConst(false, false) as any as Expr;
        }
      }
      andlist = lappend(andlist, arg);
    }
    // Flatten any ANDs introduced just below here
    andlist = pull_ands(andlist);
    // AND of no inputs reduces to TRUE
    if (andlist === null) {
      return makeBoolConst(true, false) as any as Expr;
    }
    // Single-expression AND just reduces to that expression
    if (list_length(andlist) === 1) {
      return list_nth_cell(andlist, 0).ptr_value;
    }
    // Else we still need an AND node
    return make_andclause(andlist);
  } else {
    return qual;
  }
}

/**
 * process_duplicate_ors
 *   Given a list of exprs which are ORed together, try to apply
 *   the inverse OR distributive law.
 *
 * Returns the resulting expression (could be an AND clause, an OR
 * clause, or maybe even a single subexpression).
 */
export function process_duplicate_ors(orlist: List): Expr {
  let reference: List = null;
  let num_subclauses: number = 0;
  let winners: List = null;
  let neworlist: List = null;
  let temp: ListCell = null;
  // OR of no inputs reduces to FALSE
  if (orlist === null) {
    return makeBoolConst(false, false) as any as Expr;
  }
  // Single-expression OR just reduces to that expression
  if (list_length(orlist) === 1) {
    return list_nth_cell(orlist, 0).ptr_value;
  }
  // Choose the shortest AND clause as the reference list --- obviously, any
  // subclause not in this clause isn't in all the clauses. If we find a
  // clause that's not an AND, we can treat it as a one-element AND clause,
  // which necessarily wins as shortest.
  for (let temp__state = { l: orlist, i: 0 } as ForEachState; temp__state.l !== null && temp__state.i < temp__state.l.length ? (temp = ListCell.at(temp__state.l.elements, temp__state.i), 1) : (temp = null, 0); temp__state.i++) {
    const clause: Expr = temp.ptr_value;
    if (is_andclause(clause)) {
      const subclauses: List = (clause as any as BoolExpr).args;
      const nclauses: number = list_length(subclauses);
      if (reference === null || nclauses < num_subclauses) {
        reference = subclauses;
        num_subclauses = nclauses;
      }
    } else {
      reference = list_make1_impl(T_List, list_make_ptr_cell(clause));
      break;
    }
  }
  // Just in case, eliminate any duplicates in the reference list.
  reference = list_union(null, reference);
  // Check each element of the reference list to see if it's in all the OR
  // clauses.  Build a new list of winning clauses.
  winners = null;
  for (let temp__state = { l: reference, i: 0 } as ForEachState; temp__state.l !== null && temp__state.i < temp__state.l.length ? (temp = ListCell.at(temp__state.l.elements, temp__state.i), 1) : (temp = null, 0); temp__state.i++) {
    const refclause: Expr = temp.ptr_value;
    let win: boolean = true;
    let temp2: ListCell = null;
    for (let temp2__state = { l: orlist, i: 0 } as ForEachState; temp2__state.l !== null && temp2__state.i < temp2__state.l.length ? (temp2 = ListCell.at(temp2__state.l.elements, temp2__state.i), 1) : (temp2 = null, 0); temp2__state.i++) {
      const clause: Expr = temp2.ptr_value;
      if (is_andclause(clause)) {
        if (!list_member((clause as any as BoolExpr).args, refclause)) {
          win = false;
          break;
        }
      } else {
        if (!equal(refclause, clause)) {
          win = false;
          break;
        }
      }
    }
    if (win) {
      winners = lappend(winners, refclause);
    }
  }
  // If no winners, we can't transform the OR
  if (winners === null) {
    return make_orclause(orlist);
  }
  // Generate new OR list consisting of the remaining sub-clauses.
  //
  // If any clause degenerates to empty, then we have a situation like (A
  // AND B) OR (A), which can be reduced to just A --- that is, the
  // additional conditions in other arms of the OR are irrelevant.
  //
  // Note that because we use list_difference, any multiple occurrences of a
  // winning clause in an AND sub-clause will be removed automatically.
  neworlist = null;
  for (let temp__state = { l: orlist, i: 0 } as ForEachState; temp__state.l !== null && temp__state.i < temp__state.l.length ? (temp = ListCell.at(temp__state.l.elements, temp__state.i), 1) : (temp = null, 0); temp__state.i++) {
    const clause: Expr = temp.ptr_value;
    if (is_andclause(clause)) {
      let subclauses: List = (clause as any as BoolExpr).args;
      subclauses = list_difference(subclauses, winners);
      if (subclauses !== null) {
        if (list_length(subclauses) === 1) {
          neworlist = lappend(neworlist, list_nth_cell(subclauses, 0).ptr_value);
        } else {
          neworlist = lappend(neworlist, make_andclause(subclauses));
        }
      } else {
        neworlist = null; // degenerate case, see above
        break;
      }
    } else {
      if (!list_member(winners, clause)) {
        neworlist = lappend(neworlist, clause);
      } else {
        neworlist = null; // degenerate case, see above
        break;
      }
    }
  }
  // Append reduced OR to the winners list, if it's not degenerate, handling
  // the special case of one element correctly (can that really happen?).
  // Also be careful to maintain AND/OR flatness in case we pulled up a
  // sub-sub-OR-clause.
  if (neworlist !== null) {
    if (list_length(neworlist) === 1) {
      winners = lappend(winners, list_nth_cell(neworlist, 0).ptr_value);
    } else {
      winners = lappend(winners, make_orclause(pull_ors(neworlist)));
    }
  }
  // And return the constructed AND clause, again being wary of a single
  // element and AND/OR flatness.
  if (list_length(winners) === 1) {
    return list_nth_cell(winners, 0).ptr_value;
  } else {
    return make_andclause(pull_ands(winners));
  }
}

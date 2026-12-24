// parse_collate.c
//   Routines for assigning collation information.
//
// We choose to handle collation analysis in a post-pass over the output
// of expression parse analysis.  This is because we need more state to
// perform this processing than is needed in the finished tree.  If we
// did it on-the-fly while building the tree, all that state would have
// to be kept in expression node trees permanently.  This way, the extra
// storage is just local variables in this recursive routine.
//
// The info that is actually saved in the finished tree is:
// 1. The output collation of each expression node, or InvalidOid if it
// returns a noncollatable data type.  This can also be InvalidOid if the
// result type is collatable but the collation is indeterminate.
// 2. The collation to be used in executing each function.  InvalidOid means
// that there are no collatable inputs or their collation is indeterminate.
// This value is only stored in node types that might call collation-using
// functions.
//
// You might think we could get away with storing only one collation per
// node, but the two concepts really need to be kept distinct.  Otherwise
// it's too confusing when a function produces a collatable output type but
// has no collatable inputs or produces noncollatable output from collatable
// inputs.
//
// Cases with indeterminate collation might result in an error being thrown
// at runtime.  If we knew exactly which functions require collation
// information, we could throw those errors at parse time instead.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/parser/parse_collate.c
import { lappend_oid, list_make2_impl } from '../nodes/list.ts';
import { makeRelabelType } from '../nodes/makefuncs.ts';
import { exprCollation, exprLocation, exprSetCollation, exprSetInputCollation, exprType, exprTypmod, expression_tree_walker_impl, query_tree_walker_impl } from '../nodes/nodeFuncs.ts';
import { parser_errposition } from './parse_node.ts';
import { get_collation_name, get_func_variadictype, get_typcollation } from '../utils/cache/lsyscache.ts';
import { errcode, errhint, errmsg } from '../utils/error/elog.ts';
import { AGGKIND_HYPOTHETICAL, AGGKIND_NORMAL, AGGKIND_ORDERED_SET } from '../../include/catalog/pg_aggregate_d.ts';
import { DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { T_Aggref, T_CaseExpr, T_CaseTestExpr, T_CoerceToDomain, T_CoerceToDomainValue, T_CollateExpr, T_Const, T_CurrentOfExpr, T_FieldSelect, T_FromExpr, T_InferenceElem, T_JoinExpr, T_List, T_MergeAction, T_OnConflictExpr, T_Param, T_Query, T_RangeTblRef, T_RowCompareExpr, T_RowExpr, T_SetOperationStmt, T_SetToDefault, T_SortGroupClause, T_SubscriptingRef, T_TargetEntry, T_Var, T_WindowFunc } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_head, list_length, list_make_ptr_cell, list_nth_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { COERCE_IMPLICIT_CAST } from '../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { Query } from '../../include/nodes/parsenodes.ts';
import type { ForBothState, ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Aggref, CaseExpr, CaseWhen, CoerceToDomain, CollateExpr, FieldSelect, RowCompareExpr, RowExpr, SubscriptingRef, TargetEntry, WindowFunc } from '../../include/nodes/primnodes.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/**
 * Collation strength (the SQL standard calls this "derivation").  Order is
 * chosen to allow comparisons to work usefully.  Note: the standard doesn't
 * seem to distinguish between NONE and CONFLICT.
 */

export const COLLATE_NONE: number = 0;
export const COLLATE_IMPLICIT: number = 1;
export const COLLATE_CONFLICT: number = 2;
export const COLLATE_EXPLICIT: number = 3;

export type CollateStrength = number;

export class assign_collations_context extends Struct {
  /** parse state (for error reporting) */
  pstate: ParseState = null;
  /** OID of current collation, if any */
  collation: Oid = 0;
  /** strength of current collation choice */
  strength: number = 0;
  /** location of expr that set collation */
  location: number = 0;
  /** OID of conflicting collation */
  collation2: Oid = 0;
  /** location of expr that set collation2 */
  location2: number = 0;
  $copy(s: any): void { this.pstate = s.pstate; this.collation = s.collation; this.strength = s.strength; this.location = s.location; this.collation2 = s.collation2; this.location2 = s.location2; }
  $clear(): void { this.pstate = null; this.collation = 0; this.strength = 0; this.location = 0; this.collation2 = 0; this.location2 = 0; }
  static at(p: assign_collations_context, i: number): assign_collations_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["pstate", 0, "ptr", 0], ["collation", 8, "u32", 0], ["strength", 12, "e32", 0], ["location", 16, "i32", 0], ["collation2", 20, "u32", 0], ["location2", 24, "i32", 0]];
}

/** For error reports. */
const $c = 'parse_collate.c';

// Collation strength (the SQL standard calls this "derivation").  Order is
// chosen to allow comparisons to work usefully.  Note: the standard doesn't
// seem to distinguish between NONE and CONFLICT.

// expression is of a noncollatable datatype

// collation was derived implicitly

// we had a conflict of implicit collations

// collation was derived explicitly

// parse state (for error reporting)

// OID of current collation, if any

// strength of current collation choice

// location of expr that set collation

// Remaining fields are only valid when strength == COLLATE_CONFLICT

// OID of conflicting collation

// location of expr that set collation2

/**
 * assign_query_collations()
 *   Mark all expressions in the given Query with collation information.
 *
 * This should be applied to each Query after completion of parse analysis
 * for expressions.  Note that we do not recurse into sub-Queries, since
 * those should have been processed when built.
 */
export function assign_query_collations(pstate: ParseState, query: Query): void {
  // We just use query_tree_walker() to visit all the contained expressions.
  // We can skip the rangetable and CTE subqueries, though, since RTEs and
  // subqueries had better have been processed already (else Vars referring
  // to them would not get created with the right collation).
  query_tree_walker_impl(query, assign_query_collations_walker as any, pstate, 10);
}

/**
 * Walker for assign_query_collations
 *
 * Each expression found by query_tree_walker is processed independently.
 * Note that query_tree_walker may pass us a whole List, such as the
 * targetlist, in which case each subexpression must be processed
 * independently --- we don't want to bleat if two different targetentries
 * have different collations.
 */
export function assign_query_collations_walker(node: Node, pstate: ParseState): boolean {
  // Need do nothing for empty subexpressions
  if (node === null) {
    return false;
  }
  // We don't want to recurse into a set-operations tree; it's already been
  // fully processed in transformSetOperationStmt.
  if (node.type === T_SetOperationStmt) {
    return false;
  }
  if (node.type === T_List) {
    assign_list_collations(pstate, node as any as List);
  } else {
    assign_expr_collations(pstate, node);
  }
  return false;
}

/**
 * assign_list_collations()
 *   Mark all nodes in the list of expressions with collation information.
 *
 * The list member expressions are processed independently; they do not have
 * to share a common collation.
 */
export function assign_list_collations(pstate: ParseState, exprs: List): void {
  let lc: ListCell = null;
  for (let lc__state = { l: exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const node: Node = lc.ptr_value;
    assign_expr_collations(pstate, node);
  }
}

/**
 * assign_expr_collations()
 *   Mark all nodes in the given expression tree with collation information.
 *
 * This is exported for the benefit of various utility commands that process
 * expressions without building a complete Query.  It should be applied after
 * calling transformExpr() plus any expression-modifying operations such as
 * coerce_to_boolean().
 */
export function assign_expr_collations(pstate: ParseState, expr: Node): void {
  const context = new assign_collations_context();
  // initialize context for tree walk
  context.pstate = pstate;
  context.collation = InvalidOid;
  context.strength = COLLATE_NONE;
  context.location = -1;
  // and away we go
  assign_collations_walker(expr, context);
}

/**
 * select_common_collation()
 *   Identify a common collation for a list of expressions.
 *
 * The expressions should all return the same datatype, else this is not
 * terribly meaningful.
 *
 * none_ok means that it is permitted to return InvalidOid, indicating that
 * no common collation could be identified, even for collatable datatypes.
 * Otherwise, an error is thrown for conflict of implicit collations.
 *
 * In theory, none_ok = true reflects the rules of SQL standard clause "Result
 * of data type combinations", none_ok = false reflects the rules of clause
 * "Collation determination" (in some cases invoked via "Grouping
 * operations").
 */
export function select_common_collation(pstate: ParseState, exprs: List, none_ok: boolean): Oid {
  const context = new assign_collations_context();
  // initialize context for tree walk
  context.pstate = pstate;
  context.collation = InvalidOid;
  context.strength = COLLATE_NONE;
  context.location = -1;
  // and away we go
  assign_collations_walker(exprs as any as Node, context);
  // deal with collation conflict
  if (context.strength === COLLATE_CONFLICT) {
    if (none_ok) {
      return InvalidOid;
    }
    throw ereport(21, $c, 226, 'select_common_collation')(errcode(17432708), errmsg("collation mismatch between implicit collations \"%s\" and \"%s\"", get_collation_name(context.collation), get_collation_name(context.collation2)), errhint("You can choose the collation by applying the COLLATE clause to one or both expressions."), parser_errposition(context.pstate, context.location2));
  }
  // Note: if strength is still COLLATE_NONE, we'll return InvalidOid, but
  // that's okay because it must mean none of the expressions returned
  // collatable datatypes.
  return context.collation;
}

/**
 * assign_collations_walker()
 *   Recursive guts of collation processing.
 *
 * Nodes with no children (eg, Vars, Consts, Params) must have been marked
 * when built.  All upper-level nodes are marked here.
 *
 * Note: if this is invoked directly on a List, it will attempt to infer a
 * common collation for all the list members.  In particular, it will throw
 * error if there are conflicting explicit collations for different members.
 */
export function assign_collations_walker(node: Node, context: assign_collations_context): boolean {
  let collation: Oid = 0;
  let strength: number = 0;
  let location: number = 0;
  // Need do nothing for empty subexpressions
  if (node === null) {
    return false;
  }
  const loccontext = new assign_collations_context();
  // Prepare for recursion.  For most node types, though not all, the first
  // thing we do is recurse to process all nodes below this one. Each level
  // of the tree has its own local context.
  loccontext.pstate = context.pstate;
  loccontext.collation = InvalidOid;
  loccontext.strength = COLLATE_NONE;
  loccontext.location = -1;
  // Set these fields just to suppress uninitialized-value warnings:
  loccontext.collation2 = InvalidOid;
  loccontext.location2 = -1;
  // Recurse if appropriate, then determine the collation for this node.
  //
  // Note: the general cases are at the bottom of the switch, after various
  // special cases.
  switch (node.type) {
    case T_CollateExpr:
      {
        // COLLATE sets an explicitly derived collation, regardless of
        // what the child state is.  But we must recurse to set up
        // collation info below here.
        const expr: CollateExpr = node as any as CollateExpr;
        expression_tree_walker_impl(node, assign_collations_walker as any, loccontext);
        collation = expr.collOid;
        strength = COLLATE_EXPLICIT;
        location = expr.location;
      }
      break;
    case T_FieldSelect:
      {
        // For FieldSelect, the result has the field's declared
        // collation, independently of what happened in the arguments.
        // (The immediate argument must be composite and thus not
        // collatable, anyhow.)  The field's collation was already
        // looked up and saved in the node.
        const expr: FieldSelect = node as any as FieldSelect;
        // ... but first, recurse
        expression_tree_walker_impl(node, assign_collations_walker as any, loccontext);
        if (expr.resultcollid !== 0) {
          // Node's result type is collatable.
          // Pass up field's collation as an implicit choice.
          collation = expr.resultcollid;
          strength = COLLATE_IMPLICIT;
          location = exprLocation(node);
        } else {
          // Node's result type isn't collatable.
          collation = InvalidOid;
          strength = COLLATE_NONE;
          location = -1; // won't be used
        }
      }
      break;
    case T_RowExpr:
      {
        // RowExpr is a special case because the subexpressions are
        // independent: we don't want to complain if some of them have
        // incompatible explicit collations.
        const expr: RowExpr = node as any as RowExpr;
        assign_list_collations(context.pstate, expr.args);
        // Since the result is always composite and therefore never
        // has a collation, we can just stop here: this node has no
        // impact on the collation of its parent.
        return false; // done
      }
    case T_RowCompareExpr:
      {
        // For RowCompare, we have to find the common collation of
        // each pair of input columns and build a list.  If we can't
        // find a common collation, we just put InvalidOid into the
        // list, which may or may not cause an error at runtime.
        const expr: RowCompareExpr = node as any as RowCompareExpr;
        let colls: List = null;
        let l: ListCell = null;
        let r: ListCell = null;
        for (let l__state = { l1: expr.largs, l2: expr.rargs, i: 0 } as ForBothState; (l = l__state.l1 !== null && l__state.i < l__state.l1.length ? ListCell.at(l__state.l1.elements, l__state.i) : null, r = l__state.l2 !== null && l__state.i < l__state.l2.length ? ListCell.at(l__state.l2.elements, l__state.i) : null, l !== null && r !== null); l__state.i++) {
          const le: Node = l.ptr_value;
          const re: Node = r.ptr_value;
          let coll: Oid = 0;
          coll = select_common_collation(context.pstate, list_make2_impl(T_List, list_make_ptr_cell(le), list_make_ptr_cell(re)), true);
          colls = lappend_oid(colls, coll);
        }
        expr.inputcollids = colls;
        // Since the result is always boolean and therefore never has
        // a collation, we can just stop here: this node has no impact
        // on the collation of its parent.
        return false; // done
      }
    case T_CoerceToDomain:
      {
        // If the domain declaration included a non-default COLLATE
        // spec, then use that collation as the output collation of
        // the coercion.  Otherwise allow the input collation to
        // bubble up.  (The input should be of the domain's base type,
        // therefore we don't need to worry about it not being
        // collatable when the domain is.)
        const expr: CoerceToDomain = node as any as CoerceToDomain;
        const typcollation: Oid = get_typcollation(expr.resulttype);
        // ... but first, recurse
        expression_tree_walker_impl(node, assign_collations_walker as any, loccontext);
        if (typcollation !== 0) {
          // Node's result type is collatable.
          if (typcollation === DEFAULT_COLLATION_OID) {
            // Collation state bubbles up from child.
            collation = loccontext.collation;
            strength = loccontext.strength;
            location = loccontext.location;
          } else {
            // Use domain's collation as an implicit choice.
            collation = typcollation;
            strength = COLLATE_IMPLICIT;
            location = exprLocation(node);
          }
        } else {
          // Node's result type isn't collatable.
          collation = InvalidOid;
          strength = COLLATE_NONE;
          location = -1; // won't be used
        }
        // Save the state into the expression node.  We know it
        // doesn't care about input collation.
        if (strength === COLLATE_CONFLICT) {
          exprSetCollation(node, InvalidOid);
        } else {
          exprSetCollation(node, collation);
        }
      }
      break;
    case T_TargetEntry:
      expression_tree_walker_impl(node, assign_collations_walker as any, loccontext);
      // TargetEntry can have only one child, and should bubble that
      // state up to its parent.  We can't use the general-case code
      // below because exprType and friends don't work on TargetEntry.
      collation = loccontext.collation;
      strength = loccontext.strength;
      location = loccontext.location;
      // Throw error if the collation is indeterminate for a TargetEntry
      // that is a sort/group target.  We prefer to do this now, instead
      // of leaving the comparison functions to fail at runtime, because
      // we can give a syntax error pointer to help locate the problem.
      // There are some cases where there might not be a failure, for
      // example if the planner chooses to use hash aggregation instead
      // of sorting for grouping; but it seems better to predictably
      // throw an error.  (Compare transformSetOperationTree, which will
      // throw error for indeterminate collation of set-op columns, even
      // though the planner might be able to implement the set-op
      // without sorting.)
      if (strength === COLLATE_CONFLICT && (node as any as TargetEntry).ressortgroupref !== 0) {
        throw ereport(21, $c, 473, 'assign_collations_walker')(errcode(17432708), errmsg("collation mismatch between implicit collations \"%s\" and \"%s\"", get_collation_name(loccontext.collation), get_collation_name(loccontext.collation2)), errhint("You can choose the collation by applying the COLLATE clause to one or both expressions."), parser_errposition(context.pstate, loccontext.location2));
      }
      break;
    case T_InferenceElem:
    case T_RangeTblRef:
    case T_JoinExpr:
    case T_FromExpr:
    case T_OnConflictExpr:
    case T_SortGroupClause:
    case T_MergeAction:
      expression_tree_walker_impl(node, assign_collations_walker as any, loccontext);
      // When we're invoked on a query's jointree, we don't need to do
      // anything with join nodes except recurse through them to process
      // WHERE/ON expressions.  So just stop here.  Likewise, we don't
      // need to do anything when invoked on sort/group lists.
      return false;
    case T_Query:
      {
        // We get here when we're invoked on the Query belonging to a
        // SubLink.  Act as though the Query returns its first output
        // column, which indeed is what it does for EXPR_SUBLINK and
        // ARRAY_SUBLINK cases.  In the cases where the SubLink
        // returns boolean, this info will be ignored.  Special case:
        // in EXISTS, the Query might return no columns, in which case
        // we need do nothing.
        //
        // We needn't recurse, since the Query is already processed.
        const qtree: Query = node as any as Query;
        let tent: TargetEntry = null;
        if (qtree.targetList === null) {
          return false;
        }
        tent = list_nth_cell(qtree.targetList, 0).ptr_value;
        if (tent.resjunk) {
          return false;
        }
        collation = exprCollation(tent.expr as any as Node);
        // collation doesn't change if it's converted to array
        strength = COLLATE_IMPLICIT;
        location = exprLocation(tent.expr as any as Node);
      }
      break;
    case T_List:
      expression_tree_walker_impl(node, assign_collations_walker as any, loccontext);
      // When processing a list, collation state just bubbles up from
      // the list elements.
      collation = loccontext.collation;
      strength = loccontext.strength;
      location = loccontext.location;
      break;
    case T_Var:
    case T_Const:
    case T_Param:
    case T_CoerceToDomainValue:
    case T_CaseTestExpr:
    case T_SetToDefault:
    case T_CurrentOfExpr:
      // General case for childless expression nodes.  These should
      // already have a collation assigned; it is not this function's
      // responsibility to look into the catalogs for base-case
      // information.
      collation = exprCollation(node);
      // Note: in most cases, there will be an assigned collation
      // whenever type_is_collatable(exprType(node)); but an exception
      // occurs for a Var referencing a subquery output column for which
      // a unique collation was not determinable.  That may lead to a
      // runtime failure if a collation-sensitive function is applied to
      // the Var.
      if (collation !== 0) {
        strength = COLLATE_IMPLICIT;
      } else {
        strength = COLLATE_NONE;
      }
      location = exprLocation(node);
      break;
    default:
      {
        // General case for most expression nodes with children. First
        // recurse, then figure out what to assign to this node.
        let typcollation: Oid = 0;
        // For most node types, we want to treat all the child
        // expressions alike; but there are a few exceptions, hence
        // this inner switch.
        switch (node.type) {
          case T_Aggref:
            {
              // Aggref is messy enough that we give it its own
              // function, in fact three of them.  The FILTER
              // clause is independent of the rest of the
              // aggregate, however, so it can be processed
              // separately.
              const aggref: Aggref = node as any as Aggref;
              switch (aggref.aggkind) {
                case AGGKIND_NORMAL:
                  assign_aggregate_collations(aggref, loccontext);
                  break;
                case AGGKIND_ORDERED_SET:
                  assign_ordered_set_collations(aggref, loccontext);
                  break;
                case AGGKIND_HYPOTHETICAL:
                  assign_hypothetical_collations(aggref, loccontext);
                  break;
                default:
                  throw elog(21, $c, 615, 'assign_collations_walker')("unrecognized aggkind: %d", aggref.aggkind);
              }
              assign_expr_collations(context.pstate, aggref.aggfilter as any as Node);
            }
            break;
          case T_WindowFunc:
            {
              // WindowFunc requires special processing only for
              // its aggfilter clause, as for aggregates.
              const wfunc: WindowFunc = node as any as WindowFunc;
              assign_collations_walker(wfunc.args as any as Node, loccontext);
              assign_expr_collations(context.pstate, wfunc.aggfilter as any as Node);
            }
            break;
          case T_CaseExpr:
            {
              // CaseExpr is a special case because we do not
              // want to recurse into the test expression (if
              // any).  It was already marked with collations
              // during transformCaseExpr, and furthermore its
              // collation is not relevant to the result of the
              // CASE --- only the output expressions are.
              const expr: CaseExpr = node as any as CaseExpr;
              let lc: ListCell = null;
              for (let lc__state = { l: expr.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
                const when: CaseWhen = lc.ptr_value;
                // The condition expressions mustn't affect
                // the CASE's result collation either; but
                // since they are known to yield boolean, it's
                // safe to recurse directly on them --- they
                // won't change loccontext.
                assign_collations_walker(when.expr as any as Node, loccontext);
                assign_collations_walker(when.result as any as Node, loccontext);
              }
              assign_collations_walker(expr.defresult as any as Node, loccontext);
            }
            break;
          case T_SubscriptingRef:
            {
              // The subscripts are treated as independent
              // expressions not contributing to the node's
              // collation.  Only the container, and the source
              // expression if any, contribute.  (This models
              // the old behavior, in which the subscripts could
              // be counted on to be integers and thus not
              // contribute anything.)
              const sbsref: SubscriptingRef = node as any as SubscriptingRef;
              assign_expr_collations(context.pstate, sbsref.refupperindexpr as any as Node);
              assign_expr_collations(context.pstate, sbsref.reflowerindexpr as any as Node);
              assign_collations_walker(sbsref.refexpr as any as Node, loccontext);
              assign_collations_walker(sbsref.refassgnexpr as any as Node, loccontext);
            }
            break;
          default:
            // Normal case: all child expressions contribute
            // equally to loccontext.
            expression_tree_walker_impl(node, assign_collations_walker as any, loccontext);
            break;
        }
        // Now figure out what collation to assign to this node.
        typcollation = get_typcollation(exprType(node));
        if (typcollation !== 0) {
          // Node's result is collatable; what about its input?
          if (loccontext.strength > COLLATE_NONE) {
            // Collation state bubbles up from children.
            collation = loccontext.collation;
            strength = loccontext.strength;
            location = loccontext.location;
          } else {
            // Collatable output produced without any collatable
            // input.  Use the type's collation (which is usually
            // DEFAULT_COLLATION_OID, but might be different for a
            // domain).
            collation = typcollation;
            strength = COLLATE_IMPLICIT;
            location = exprLocation(node);
          }
        } else {
          // Node's result type isn't collatable.
          collation = InvalidOid;
          strength = COLLATE_NONE;
          location = -1; // won't be used
        }
        // Save the result collation into the expression node. If the
        // state is COLLATE_CONFLICT, we'll set the collation to
        // InvalidOid, which might result in an error at runtime.
        if (strength === COLLATE_CONFLICT) {
          exprSetCollation(node, InvalidOid);
        } else {
          exprSetCollation(node, collation);
        }
        // Likewise save the input collation, which is the one that
        // any function called by this node should use.
        if (loccontext.strength === COLLATE_CONFLICT) {
          exprSetInputCollation(node, InvalidOid);
        } else {
          exprSetInputCollation(node, loccontext.collation);
        }
      }
      break;
  }
  // Now, merge my information into my parent's state.
  merge_collation_state(collation, strength, location, loccontext.collation2, loccontext.location2, context);
  return false;
}

/** Merge collation state of a subexpression into the context for its parent. */
export function merge_collation_state(collation: Oid, strength: number, location: number, collation2: Oid, location2: number, context: assign_collations_context): void {
  // If the collation strength for this node is different from what's
  // already in *context, then this node either dominates or is dominated by
  // earlier siblings.
  if (strength > context.strength) {
    // Override previous parent state
    context.collation = collation;
    context.strength = strength;
    context.location = location;
    // Bubble up error info if applicable
    if (strength === COLLATE_CONFLICT) {
      context.collation2 = collation2;
      context.location2 = location2;
    }
  } else if (strength === context.strength) {
    // Merge, or detect error if there's a collation conflict
    switch (strength) {
      case COLLATE_NONE:
        // Nothing + nothing is still nothing
        break;
      case COLLATE_IMPLICIT:
        if (collation !== context.collation) {
          // Non-default implicit collation always beats default.
          if (context.collation === DEFAULT_COLLATION_OID) {
            // Override previous parent state
            context.collation = collation;
            context.strength = strength;
            context.location = location;
          } else if (collation !== DEFAULT_COLLATION_OID) {
            // Oops, we have a conflict.  We cannot throw error
            // here, since the conflict could be resolved by a
            // later sibling CollateExpr, or the parent might not
            // care about collation anyway.  Return enough info to
            // throw the error later, if needed.
            context.strength = COLLATE_CONFLICT;
            context.collation2 = collation;
            context.location2 = location;
          }
        }
        break;
      case COLLATE_CONFLICT:
        // We're still conflicted ...
        break;
      case COLLATE_EXPLICIT:
        if (collation !== context.collation) {
          // Oops, we have a conflict of explicit COLLATE clauses.
          // Here we choose to throw error immediately; that is what
          // the SQL standard says to do, and there's no good reason
          // to be less strict.
          throw ereport(21, $c, 853, 'merge_collation_state')(errcode(17432708), errmsg("collation mismatch between explicit collations \"%s\" and \"%s\"", get_collation_name(context.collation), get_collation_name(collation)), parser_errposition(context.pstate, location));
        }
        break;
    }
  }
}

/**
 * Aggref is a special case because expressions used only for ordering
 * shouldn't be taken to conflict with each other or with regular args,
 * indeed shouldn't affect the aggregate's result collation at all.
 * We handle this by applying assign_expr_collations() to them rather than
 * passing down our loccontext.
 *
 * Note that we recurse to each TargetEntry, not directly to its contained
 * expression, so that the case above for T_TargetEntry will complain if we
 * can't resolve a collation for an ORDER BY item (whether or not it is also
 * a normal aggregate arg).
 *
 * We need not recurse into the aggorder or aggdistinct lists, because those
 * contain only SortGroupClause nodes which we need not process.
 */
export function assign_aggregate_collations(aggref: Aggref, loccontext: assign_collations_context): void {
  let lc: ListCell = null;
  // Plain aggregates have no direct args
  // Process aggregated args, holding resjunk ones at arm's length
  for (let lc__state = { l: aggref.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tle: TargetEntry = lc.ptr_value;
    if (tle.resjunk) {
      assign_expr_collations(loccontext.pstate, tle as any as Node);
    } else {
      assign_collations_walker(tle as any as Node, loccontext);
    }
  }
}

/**
 * For ordered-set aggregates, it's somewhat unclear how best to proceed.
 * The spec-defined inverse distribution functions have only one sort column
 * and don't return collatable types, but this is clearly too restrictive in
 * the general case.  Our solution is to consider that the aggregate's direct
 * arguments contribute normally to determination of the aggregate's own
 * collation, while aggregated arguments contribute only when the aggregate
 * is designed to have exactly one aggregated argument (i.e., it has a single
 * aggregated argument and is non-variadic).  If it can have more than one
 * aggregated argument, we process the aggregated arguments as independent
 * sort columns.  This avoids throwing error for something like
 *   agg(...) within group (order by x collate "foo", y collate "bar")
 * while also guaranteeing that variadic aggregates don't change in behavior
 * depending on how many sort columns a particular call happens to have.
 *
 * Otherwise this is much like the plain-aggregate case.
 */
export function assign_ordered_set_collations(aggref: Aggref, loccontext: assign_collations_context): void {
  let merge_sort_collations: boolean = false;
  let lc: ListCell = null;
  // Merge sort collations to parent only if there can be only one
  merge_sort_collations = list_length(aggref.args) === 1 && get_func_variadictype(aggref.aggfnoid) === InvalidOid;
  // Direct args, if any, are normal children of the Aggref node
  assign_collations_walker(aggref.aggdirectargs as any as Node, loccontext);
  // Process aggregated args appropriately
  for (let lc__state = { l: aggref.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tle: TargetEntry = lc.ptr_value;
    if (merge_sort_collations) {
      assign_collations_walker(tle as any as Node, loccontext);
    } else {
      assign_expr_collations(loccontext.pstate, tle as any as Node);
    }
  }
}

/**
 * Hypothetical-set aggregates are even more special: per spec, we need to
 * unify the collations of each pair of hypothetical and aggregated args.
 * And we need to force the choice of collation down into the sort column
 * to ensure that the sort happens with the chosen collation.  Other than
 * that, the behavior is like regular ordered-set aggregates.  Note that
 * hypothetical direct arguments contribute to the aggregate collation
 * only when their partner aggregated arguments do.
 */
export function assign_hypothetical_collations(aggref: Aggref, loccontext: assign_collations_context): void {
  let h_cell: ListCell = list_head(aggref.aggdirectargs);
  let s_cell: ListCell = list_head(aggref.args);
  let merge_sort_collations: boolean = false;
  let extra_args: number = 0;
  // Merge sort collations to parent only if there can be only one
  merge_sort_collations = list_length(aggref.args) === 1 && get_func_variadictype(aggref.aggfnoid) === InvalidOid;
  // Process any non-hypothetical direct args
  extra_args = list_length(aggref.aggdirectargs) - list_length(aggref.args);
  while (extra_args-- > 0) {
    assign_collations_walker(h_cell.ptr_value, loccontext);
    h_cell = lnext(aggref.aggdirectargs, h_cell);
  }
  // Scan hypothetical args and aggregated args in parallel
  while (h_cell !== null && s_cell !== null) {
    const h_arg: Node = h_cell.ptr_value;
    const s_tle: TargetEntry = s_cell.ptr_value;
    const paircontext = new assign_collations_context();
    // Assign collations internally in this pair of expressions, then
    // choose a common collation for them.  This should match
    // select_common_collation(), but we can't use that function as-is
    // because we need access to the whole collation state so we can
    // bubble it up to the aggregate function's level.
    paircontext.pstate = loccontext.pstate;
    paircontext.collation = InvalidOid;
    paircontext.strength = COLLATE_NONE;
    paircontext.location = -1;
    // Set these fields just to suppress uninitialized-value warnings:
    paircontext.collation2 = InvalidOid;
    paircontext.location2 = -1;
    assign_collations_walker(h_arg, paircontext);
    assign_collations_walker(s_tle.expr as any as Node, paircontext);
    // deal with collation conflict
    if (paircontext.strength === COLLATE_CONFLICT) {
      throw ereport(21, $c, 1003, 'assign_hypothetical_collations')(errcode(17432708), errmsg("collation mismatch between implicit collations \"%s\" and \"%s\"", get_collation_name(paircontext.collation), get_collation_name(paircontext.collation2)), errhint("You can choose the collation by applying the COLLATE clause to one or both expressions."), parser_errposition(paircontext.pstate, paircontext.location2));
    }
    // At this point paircontext.collation can be InvalidOid only if the
    // type is not collatable; no need to do anything in that case.  If we
    // do have to change the sort column's collation, do it by inserting a
    // RelabelType node into the sort column TLE.
    //
    // XXX This is pretty grotty for a couple of reasons:
    // assign_collations_walker isn't supposed to be changing the
    // expression structure like this, and a parse-time change of
    // collation ought to be signaled by a CollateExpr not a RelabelType
    // (the use of RelabelType for collation marking is supposed to be a
    // planner/executor thing only).  But we have no better alternative.
    // In particular, injecting a CollateExpr could result in the
    // expression being interpreted differently after dump/reload, since
    // we might be effectively promoting an implicit collation to
    // explicit.  This kluge is relying on ruleutils.c not printing a
    // COLLATE clause for a RelabelType, and probably on some other
    // fragile behaviors.
    if (paircontext.collation !== 0 && paircontext.collation !== exprCollation(s_tle.expr as any as Node)) {
      s_tle.expr = makeRelabelType(s_tle.expr, exprType(s_tle.expr as any as Node), exprTypmod(s_tle.expr as any as Node), paircontext.collation, COERCE_IMPLICIT_CAST);
    }
    // If appropriate, merge this column's collation state up to the
    // aggregate function.
    if (merge_sort_collations) {
      merge_collation_state(paircontext.collation, paircontext.strength, paircontext.location, paircontext.collation2, paircontext.location2, loccontext);
    }
    h_cell = lnext(aggref.aggdirectargs, h_cell);
    s_cell = lnext(aggref.args, s_cell);
  }
}

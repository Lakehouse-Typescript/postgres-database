// var.c
//   Var node manipulation routines
//
// Note: for most purposes, PlaceHolderVar is considered a Var too,
// even if its contained expression is variable-free.  Also, CurrentOfExpr
// is treated as a Var for purposes of determining whether an expression
// contains variables.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/util/var.c
import { bms_add_member, bms_add_members, bms_copy, bms_difference, bms_equal, bms_int_members, bms_join, bms_next_member } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { equal } from '../../nodes/equalfuncs.ts';
import { lappend } from '../../nodes/list.ts';
import { expression_returns_set, expression_tree_mutator_impl, expression_tree_walker_impl, query_or_expression_tree_walker_impl, query_tree_mutator_impl, query_tree_walker_impl } from '../../nodes/nodeFuncs.ts';
import { get_relids_for_join, get_relids_in_jointree } from '../prep/prepjointree.ts';
import { contain_volatile_functions } from './clauses.ts';
import { make_placeholder_expr } from './placeholder.ts';
import { IncrementVarSublevelsUp, add_nulling_relids, checkExprHasSubLink } from '../../rewrite/rewriteManip.ts';
import { InvalidAttrNumber } from '../../../include/access/attnum.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../../include/access/sysattr.ts';
import { T_Aggref, T_ArrayCoerceExpr, T_CaseTestExpr, T_CoalesceExpr, T_CoerceViaIO, T_CurrentOfExpr, T_FuncExpr, T_GroupingFunc, T_Param, T_PlaceHolderVar, T_Query, T_RelabelType, T_ReturningExpr, T_RowExpr, T_Var, T_WindowFunc } from '../../../include/nodes/nodes.ts';
import { RTE_GROUP, RTE_JOIN } from '../../../include/nodes/parsenodes.ts';
import { PlaceHolderVar } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_nth, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { COERCE_IMPLICIT_CAST, PARAM_EXTERN, RowExpr, VAR_RETURNING_DEFAULT } from '../../../include/nodes/primnodes.ts';
import { PVC_INCLUDE_AGGREGATES, PVC_INCLUDE_PLACEHOLDERS, PVC_INCLUDE_WINDOWFUNCS, PVC_RECURSE_AGGREGATES, PVC_RECURSE_PLACEHOLDERS, PVC_RECURSE_WINDOWFUNCS } from '../../../include/optimizer/optimizer.ts';
import { Arr, Layout, Struct, elemAt, intPtr, makeNode, scalarBox, sizeof, typed } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import type { Index } from '../../../include/c.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Query, RangeTblEntry } from '../../../include/nodes/parsenodes.ts';
import type { PlaceHolderInfo, PlannerInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForBothState, ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Aggref, ArrayCoerceExpr, CoalesceExpr, CoerceViaIO, CurrentOfExpr, Expr, FuncExpr, GroupingFunc, Param, RelabelType, ReturningExpr, Var } from '../../../include/nodes/primnodes.ts';

export class pull_varnos_context extends Struct {
  varnos: Bitmapset = null;
  root: PlannerInfo = null;
  sublevels_up: number = 0;
  $copy(s: any): void { this.varnos = s.varnos; this.root = s.root; this.sublevels_up = s.sublevels_up; }
  $clear(): void { this.varnos = null; this.root = null; this.sublevels_up = 0; }
  static at(p: pull_varnos_context, i: number): pull_varnos_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["varnos", 0, "ptr", 0], ["root", 8, "ptr", 0], ["sublevels_up", 16, "i32", 0]];
}

export class pull_varattnos_context extends Struct {
  varattnos: Bitmapset = null;
  varno: Index = 0;
  $copy(s: any): void { this.varattnos = s.varattnos; this.varno = s.varno; }
  $clear(): void { this.varattnos = null; this.varno = 0; }
  static at(p: pull_varattnos_context, i: number): pull_varattnos_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["varattnos", 0, "ptr", 0], ["varno", 8, "u32", 0]];
}

export class pull_vars_context extends Struct {
  vars: List = null;
  sublevels_up: number = 0;
  $copy(s: any): void { this.vars = s.vars; this.sublevels_up = s.sublevels_up; }
  $clear(): void { this.vars = null; this.sublevels_up = 0; }
  static at(p: pull_vars_context, i: number): pull_vars_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["vars", 0, "ptr", 0], ["sublevels_up", 8, "i32", 0]];
}

export class locate_var_of_level_context extends Struct {
  var_location: number = 0;
  sublevels_up: number = 0;
  $copy(s: any): void { this.var_location = s.var_location; this.sublevels_up = s.sublevels_up; }
  $clear(): void { this.var_location = 0; this.sublevels_up = 0; }
  static at(p: locate_var_of_level_context, i: number): locate_var_of_level_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["var_location", 0, "i32", 0], ["sublevels_up", 4, "i32", 0]];
}

export class pull_var_clause_context extends Struct {
  varlist: List = null;
  flags: number = 0;
  $copy(s: any): void { this.varlist = s.varlist; this.flags = s.flags; }
  $clear(): void { this.varlist = null; this.flags = 0; }
  static at(p: pull_var_clause_context, i: number): pull_var_clause_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["varlist", 0, "ptr", 0], ["flags", 8, "i32", 0]];
}

export class flatten_join_alias_vars_context extends Struct {
  /** could be NULL! */
  root: PlannerInfo = null;
  /** outer Query */
  query: Query = null;
  sublevels_up: number = 0;
  /** could aliases include a SubLink? */
  possible_sublink: boolean = false;
  /** have we inserted a SubLink? */
  inserted_sublink: boolean = false;
  $copy(s: any): void { this.root = s.root; this.query = s.query; this.sublevels_up = s.sublevels_up; this.possible_sublink = s.possible_sublink; this.inserted_sublink = s.inserted_sublink; }
  $clear(): void { this.root = null; this.query = null; this.sublevels_up = 0; this.possible_sublink = false; this.inserted_sublink = false; }
  static at(p: flatten_join_alias_vars_context, i: number): flatten_join_alias_vars_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["root", 0, "ptr", 0], ["query", 8, "ptr", 0], ["sublevels_up", 16, "i32", 0], ["possible_sublink", 20, "bool", 0], ["inserted_sublink", 21, "bool", 0]];
}

/** For error reports. */
const $c = 'var.c';

// could be NULL!

// outer Query

// could aliases include a SubLink?

// have we inserted a SubLink?

/**
 * pull_varnos
 *   Create a set of all the distinct varnos present in a parsetree.
 *   Only varnos that reference level-zero rtable entries are considered.
 *
 * The result includes outer-join relids mentioned in Var.varnullingrels and
 * PlaceHolderVar.phnullingrels fields in the parsetree.
 *
 * "root" can be passed as NULL if it is not necessary to process
 * PlaceHolderVars.
 *
 * NOTE: this is used on not-yet-planned expressions.  It may therefore find
 * bare SubLinks, and if so it needs to recurse into them to look for uplevel
 * references to the desired rtable level!  But when we find a completed
 * SubPlan, we only need to look at the parameters passed to the subplan.
 */
export function pull_varnos(root: PlannerInfo, node: Node): Bitmapset {
  const context = new pull_varnos_context();
  context.varnos = null;
  context.root = root;
  context.sublevels_up = 0;
  // Must be prepared to start with a Query or a bare expression tree; if
  // it's a Query, we don't want to increment sublevels_up.
  query_or_expression_tree_walker_impl(node, pull_varnos_walker as any, context, 0);
  return context.varnos;
}

/**
 * pull_varnos_of_level
 *   Create a set of all the distinct varnos present in a parsetree.
 *   Only Vars of the specified level are considered.
 */
export function pull_varnos_of_level(root: PlannerInfo, node: Node, levelsup: number): Bitmapset {
  const context = new pull_varnos_context();
  context.varnos = null;
  context.root = root;
  context.sublevels_up = levelsup;
  // Must be prepared to start with a Query or a bare expression tree; if
  // it's a Query, we don't want to increment sublevels_up.
  query_or_expression_tree_walker_impl(node, pull_varnos_walker as any, context, 0);
  return context.varnos;
}

export function pull_varnos_walker(node: Node, context: pull_varnos_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    if (var_.varlevelsup === context.sublevels_up >>> 0) {
      context.varnos = bms_add_member(context.varnos, var_.varno);
      context.varnos = bms_add_members(context.varnos, var_.varnullingrels);
    }
    return false;
  }
  if (node.type === T_CurrentOfExpr) {
    const cexpr: CurrentOfExpr = node as any as CurrentOfExpr;
    if (context.sublevels_up === 0) {
      context.varnos = bms_add_member(context.varnos, cexpr.cvarno | 0);
    }
    return false;
  }
  if (node.type === T_PlaceHolderVar) {
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    // If a PlaceHolderVar is not of the target query level, ignore it,
    // instead recursing into its expression to see if it contains any
    // vars that are of the target level.  We'll also do that when the
    // caller doesn't pass a "root" pointer.  (We probably shouldn't see
    // PlaceHolderVars at all in such cases, but if we do, this is a
    // reasonable behavior.)
    if (phv.phlevelsup === context.sublevels_up >>> 0 && context.root !== null) {
      // Ideally, the PHV's contribution to context->varnos is its
      // ph_eval_at set.  However, this code can be invoked before
      // that's been computed.  If we cannot find a PlaceHolderInfo,
      // fall back to the conservative assumption that the PHV will be
      // evaluated at its syntactic level (phv->phrels).
      //
      // Another problem is that a PlaceHolderVar can appear in quals or
      // tlists that have been translated for use in a child appendrel.
      // Typically such a PHV is a parameter expression sourced by some
      // other relation, so that the translation from parent appendrel
      // to child doesn't change its phrels, and we should still take
      // ph_eval_at at face value.  But in corner cases, the PHV's
      // original phrels can include the parent appendrel itself, in
      // which case the translated PHV will have the child appendrel in
      // phrels, and we must translate ph_eval_at to match.
      let phinfo: PlaceHolderInfo = null;
      if (phv.phlevelsup === 0) {
        if (phv.phid < context.root.placeholder_array_size >>> 0) {
          phinfo = context.root.placeholder_array[phv.phid];
        }
      }
      if (phinfo === null) {
        // No PlaceHolderInfo yet, use phrels
        context.varnos = bms_add_members(context.varnos, phv.phrels);
      } else if (bms_equal(phv.phrels, phinfo.ph_var.phrels)) {
        // Normal case: use ph_eval_at
        context.varnos = bms_add_members(context.varnos, phinfo.ph_eval_at);
      } else {
        // Translated PlaceHolderVar: translate ph_eval_at to match
        let newevalat: Bitmapset = null;
        let delta: Bitmapset = null;
        // remove what was removed from phv->phrels ...
        delta = bms_difference(phinfo.ph_var.phrels, phv.phrels);
        newevalat = bms_difference(phinfo.ph_eval_at, delta);
        // ... then if that was in fact part of ph_eval_at ...
        if (!bms_equal(newevalat, phinfo.ph_eval_at)) {
          // ... add what was added
          delta = bms_difference(phv.phrels, phinfo.ph_var.phrels);
          newevalat = bms_join(newevalat, delta);
        }
        context.varnos = bms_join(context.varnos, newevalat);
      }
      // In all three cases, include phnullingrels in the result.  We
      // don't worry about possibly needing to translate it, because
      // appendrels only translate varnos of baserels, not outer joins.
      context.varnos = bms_add_members(context.varnos, phv.phnullingrels);
      return false; // don't recurse into expression
    }
  } else if (node.type === T_Query) {
    // Recurse into RTE subquery or not-yet-planned sublink subquery
    let result: boolean = false;
    context.sublevels_up++;
    result = query_tree_walker_impl(node as any as Query, pull_varnos_walker as any, context, 0);
    context.sublevels_up--;
    return result;
  }
  return expression_tree_walker_impl(node, pull_varnos_walker as any, context);
}

/**
 * pull_varattnos
 *   Find all the distinct attribute numbers present in an expression tree,
 *   and add them to the initial contents of *varattnos.
 *   Only Vars of the given varno and rtable level zero are considered.
 *
 * Attribute numbers are offset by FirstLowInvalidHeapAttributeNumber so that
 * we can include system attributes (e.g., OID) in the bitmap representation.
 *
 * Currently, this does not support unplanned subqueries; that is not needed
 * for current uses.  It will handle already-planned SubPlan nodes, though,
 * looking into only the "testexpr" and the "args" list.  (The subplan cannot
 * contain any other references to Vars of the current level.)
 */
export function pull_varattnos(node: Node, varno: Index, varattnos: Arr<Bitmapset>): void {
  const context = new pull_varattnos_context();
  context.varattnos = varattnos[0];
  context.varno = varno;
  pull_varattnos_walker(node, context);
  varattnos[0] = context.varattnos;
}

export function pull_varattnos_walker(node: Node, context: pull_varattnos_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    if (var_.varno >>> 0 === context.varno && var_.varlevelsup === 0) {
      context.varattnos = bms_add_member(context.varattnos, var_.varattno - FirstLowInvalidHeapAttributeNumber);
    }
    return false;
  }
  // Should not find an unplanned subquery
  return expression_tree_walker_impl(node, pull_varattnos_walker as any, context);
}

/**
 * pull_vars_of_level
 *   Create a list of all Vars (and PlaceHolderVars) referencing the
 *   specified query level in the given parsetree.
 *
 * Caution: the Vars are not copied, only linked into the list.
 */
export function pull_vars_of_level(node: Node, levelsup: number): List {
  const context = new pull_vars_context();
  context.vars = null;
  context.sublevels_up = levelsup;
  // Must be prepared to start with a Query or a bare expression tree; if
  // it's a Query, we don't want to increment sublevels_up.
  query_or_expression_tree_walker_impl(node, pull_vars_walker as any, context, 0);
  return context.vars;
}

export function pull_vars_walker(node: Node, context: pull_vars_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    if (var_.varlevelsup === context.sublevels_up >>> 0) {
      context.vars = lappend(context.vars, var_);
    }
    return false;
  }
  if (node.type === T_PlaceHolderVar) {
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    if (phv.phlevelsup === context.sublevels_up >>> 0) {
      context.vars = lappend(context.vars, phv);
    }
    // we don't want to look into the contained expression
    return false;
  }
  if (node.type === T_Query) {
    // Recurse into RTE subquery or not-yet-planned sublink subquery
    let result: boolean = false;
    context.sublevels_up++;
    result = query_tree_walker_impl(node as any as Query, pull_vars_walker as any, context, 0);
    context.sublevels_up--;
    return result;
  }
  return expression_tree_walker_impl(node, pull_vars_walker as any, context);
}

/**
 * contain_var_clause
 *   Recursively scan a clause to discover whether it contains any Var nodes
 *   (of the current query level).
 *
 *   Returns true if any varnode found.
 *
 * Does not examine subqueries, therefore must only be used after reduction
 * of sublinks to subplans!
 */
export function contain_var_clause(node: Node): boolean {
  return contain_var_clause_walker(node, null);
}

export function contain_var_clause_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    if ((node as any as Var).varlevelsup === 0) {
      return true; // abort the tree traversal and return true
    }
    return false;
  }
  if (node.type === T_CurrentOfExpr) {
    return true;
  }
  if (node.type === T_PlaceHolderVar) {
    if ((node as any as PlaceHolderVar).phlevelsup === 0) {
      return true; // abort the tree traversal and return true
    }
    // else fall through to check the contained expr
  }
  return expression_tree_walker_impl(node, contain_var_clause_walker, context);
}

/**
 * contain_vars_of_level
 *   Recursively scan a clause to discover whether it contains any Var nodes
 *   of the specified query level.
 *
 *   Returns true if any such Var found.
 *
 * Will recurse into sublinks.  Also, may be invoked directly on a Query.
 */
export function contain_vars_of_level(node: Node, levelsup: number): boolean {
  const sublevels_up = scalarBox("i32", levelsup);
  return query_or_expression_tree_walker_impl(node, contain_vars_of_level_walker as any, typed(sublevels_up, "i32"), 0);
}

export function contain_vars_of_level_walker(node: Node, sublevels_up: Arr<number>): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    if ((node as any as Var).varlevelsup === sublevels_up[0] >>> 0) {
      return true; // abort tree traversal and return true
    }
    return false;
  }
  if (node.type === T_CurrentOfExpr) {
    if (sublevels_up[0] === 0) {
      return true;
    }
    return false;
  }
  if (node.type === T_PlaceHolderVar) {
    if ((node as any as PlaceHolderVar).phlevelsup === sublevels_up[0] >>> 0) {
      return true; // abort the tree traversal and return true
    }
    // else fall through to check the contained expr
  }
  if (node.type === T_Query) {
    // Recurse into subselects
    let result: boolean = false;
    sublevels_up[0]++;
    result = query_tree_walker_impl(node as any as Query, contain_vars_of_level_walker as any, typed(sublevels_up, "i32"), 0);
    sublevels_up[0]--;
    return result;
  }
  return expression_tree_walker_impl(node, contain_vars_of_level_walker as any, typed(sublevels_up, "i32"));
}

/**
 * contain_vars_returning_old_or_new
 *   Recursively scan a clause to discover whether it contains any Var nodes
 *   (of the current query level) whose varreturningtype is VAR_RETURNING_OLD
 *   or VAR_RETURNING_NEW.
 *
 *   Returns true if any found.
 *
 * Any ReturningExprs are also detected --- if an OLD/NEW Var was rewritten,
 * we still regard this as a clause that returns OLD/NEW values.
 *
 * Does not examine subqueries, therefore must only be used after reduction
 * of sublinks to subplans!
 */
export function contain_vars_returning_old_or_new(node: Node): boolean {
  return contain_vars_returning_old_or_new_walker(node, null);
}

export function contain_vars_returning_old_or_new_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    if ((node as any as Var).varlevelsup === 0 && (node as any as Var).varreturningtype !== VAR_RETURNING_DEFAULT) {
      return true; // abort the tree traversal and return true
    }
    return false;
  }
  if (node.type === T_ReturningExpr) {
    if ((node as any as ReturningExpr).retlevelsup === 0) {
      return true; // abort the tree traversal and return true
    }
    return false;
  }
  return expression_tree_walker_impl(node, contain_vars_returning_old_or_new_walker, context);
}

/**
 * contain_var_or_representative
 *   Recursively scan a clause to discover whether it contains any Var nodes
 *   (of the current query level), or CaseTestExpr or Param nodes.
 *
 *   Returns true if any such node found.
 *
 * This is like contain_var_clause, but additionally returns true if we find
 * a node that might represent the value of a Var from elsewhere in the query.
 * We don't inquire into whether it actually does represent one; this is used
 * for leakproofness checks in which it's better to report false positives
 * than false negatives.
 *
 * You might think this needs to return true for upper-level Vars too,
 * but at least in current usage it's better to match contain_var_clause.
 * The caller is considering whether to push the clause below an RLS qual, so
 * we need only restrict access to Vars of the relation with the RLS policy.
 *
 * Does not examine subqueries, therefore must only be used after reduction
 * of sublinks to subplans!
 */
export function contain_var_or_representative(node: Node): boolean {
  return contain_var_or_representative_walker(node, null);
}

export function contain_var_or_representative_walker(node: Node, context: any): boolean {
  // This part must match contain_var_clause ...
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    if ((node as any as Var).varlevelsup === 0) {
      return true; // abort the tree traversal and return true
    }
    return false;
  }
  if (node.type === T_CurrentOfExpr) {
    return true;
  }
  if (node.type === T_PlaceHolderVar) {
    if ((node as any as PlaceHolderVar).phlevelsup === 0) {
      return true; // abort the tree traversal and return true
    }
    // else fall through to check the contained expr
  }
  // ... and here's the additional part
  if (node.type === T_CaseTestExpr) {
    return true;
  }
  if (node.type === T_Param) {
    // We don't consider PARAM_EXTERN Params dangerous for this purpose
    if ((node as any as Param).paramkind === PARAM_EXTERN) {
      return false;
    } else {
      return true;
    }
  }
  return expression_tree_walker_impl(node, contain_var_or_representative_walker, context);
}

/**
 * locate_var_of_level
 *   Find the parse location of any Var of the specified query level.
 *
 * Returns -1 if no such Var is in the querytree, or if they all have
 * unknown parse location.  (The former case is probably caller error,
 * but we don't bother to distinguish it from the latter case.)
 *
 * Will recurse into sublinks.  Also, may be invoked directly on a Query.
 *
 * Note: it might seem appropriate to merge this functionality into
 * contain_vars_of_level, but that would complicate that function's API.
 * Currently, the only uses of this function are for error reporting,
 * and so shaving cycles probably isn't very important.
 */
export function locate_var_of_level(node: Node, levelsup: number): number {
  const context = new locate_var_of_level_context();
  context.var_location = -1; // in case we find nothing
  context.sublevels_up = levelsup;
  query_or_expression_tree_walker_impl(node, locate_var_of_level_walker as any, context, 0);
  return context.var_location;
}

export function locate_var_of_level_walker(node: Node, context: locate_var_of_level_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    if (var_.varlevelsup === context.sublevels_up >>> 0 && var_.location >= 0) {
      context.var_location = var_.location;
      return true; // abort tree traversal and return true
    }
    return false;
  }
  if (node.type === T_CurrentOfExpr) {
    // since CurrentOfExpr doesn't carry location, nothing we can do
    return false;
  }
  // No extra code needed for PlaceHolderVar; just look in contained expr
  if (node.type === T_Query) {
    // Recurse into subselects
    let result: boolean = false;
    context.sublevels_up++;
    result = query_tree_walker_impl(node as any as Query, locate_var_of_level_walker as any, context, 0);
    context.sublevels_up--;
    return result;
  }
  return expression_tree_walker_impl(node, locate_var_of_level_walker as any, context);
}

/**
 * pull_var_clause
 *   Recursively pulls all Var nodes from an expression clause.
 *
 *   Aggrefs are handled according to these bits in 'flags':
 *   PVC_INCLUDE_AGGREGATES    include Aggrefs in output list
 *   PVC_RECURSE_AGGREGATES    recurse into Aggref arguments
 *   neither flag        throw error if Aggref found
 *   Vars within an Aggref's expression are included in the result only
 *   when PVC_RECURSE_AGGREGATES is specified.
 *
 *   WindowFuncs are handled according to these bits in 'flags':
 *   PVC_INCLUDE_WINDOWFUNCS    include WindowFuncs in output list
 *   PVC_RECURSE_WINDOWFUNCS    recurse into WindowFunc arguments
 *   neither flag        throw error if WindowFunc found
 *   Vars within a WindowFunc's expression are included in the result only
 *   when PVC_RECURSE_WINDOWFUNCS is specified.
 *
 *   PlaceHolderVars are handled according to these bits in 'flags':
 *   PVC_INCLUDE_PLACEHOLDERS  include PlaceHolderVars in output list
 *   PVC_RECURSE_PLACEHOLDERS  recurse into PlaceHolderVar arguments
 *   neither flag        throw error if PlaceHolderVar found
 *   Vars within a PHV's expression are included in the result only
 *   when PVC_RECURSE_PLACEHOLDERS is specified.
 *
 *   GroupingFuncs are treated exactly like Aggrefs, and so do not need
 *   their own flag bits.
 *
 *   CurrentOfExpr nodes are ignored in all cases.
 *
 *   Upper-level vars (with varlevelsup > 0) should not be seen here,
 *   likewise for upper-level Aggrefs and PlaceHolderVars.
 *
 *   Returns list of nodes found.  Note the nodes themselves are not
 *   copied, only referenced.
 *
 * Does not examine subqueries, therefore must only be used after reduction
 * of sublinks to subplans!
 */
export function pull_var_clause(node: Node, flags: number): List {
  // Assert that caller has not specified inconsistent flags
  const context = new pull_var_clause_context();
  context.varlist = null;
  context.flags = flags;
  pull_var_clause_walker(node, context);
  return context.varlist;
}

export function pull_var_clause_walker(node: Node, context: pull_var_clause_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    if ((node as any as Var).varlevelsup !== 0) {
      throw elog(21, $c, 744, 'pull_var_clause_walker')("Upper-level Var found where not expected");
    }
    context.varlist = lappend(context.varlist, node);
    return false;
  } else if (node.type === T_Aggref) {
    if ((node as any as Aggref).agglevelsup !== 0) {
      throw elog(21, $c, 751, 'pull_var_clause_walker')("Upper-level Aggref found where not expected");
    }
    if (context.flags & PVC_INCLUDE_AGGREGATES) {
      context.varlist = lappend(context.varlist, node);
      // we do NOT descend into the contained expression
      return false;
    } else if (context.flags & PVC_RECURSE_AGGREGATES) {
      // fall through to recurse into the aggregate's arguments
    } else {
      throw elog(21, $c, 763, 'pull_var_clause_walker')("Aggref found where not expected");
    }
  } else if (node.type === T_GroupingFunc) {
    if ((node as any as GroupingFunc).agglevelsup !== 0) {
      throw elog(21, $c, 768, 'pull_var_clause_walker')("Upper-level GROUPING found where not expected");
    }
    if (context.flags & PVC_INCLUDE_AGGREGATES) {
      context.varlist = lappend(context.varlist, node);
      // we do NOT descend into the contained expression
      return false;
    } else if (context.flags & PVC_RECURSE_AGGREGATES) {
      // fall through to recurse into the GroupingFunc's arguments
    } else {
      throw elog(21, $c, 780, 'pull_var_clause_walker')("GROUPING found where not expected");
    }
  } else if (node.type === T_WindowFunc) {
    // WindowFuncs have no levelsup field to check ...
    if (context.flags & PVC_INCLUDE_WINDOWFUNCS) {
      context.varlist = lappend(context.varlist, node);
      // we do NOT descend into the contained expressions
      return false;
    } else if (context.flags & PVC_RECURSE_WINDOWFUNCS) {
      // fall through to recurse into the windowfunc's arguments
    } else {
      throw elog(21, $c, 796, 'pull_var_clause_walker')("WindowFunc found where not expected");
    }
  } else if (node.type === T_PlaceHolderVar) {
    if ((node as any as PlaceHolderVar).phlevelsup !== 0) {
      throw elog(21, $c, 801, 'pull_var_clause_walker')("Upper-level PlaceHolderVar found where not expected");
    }
    if (context.flags & PVC_INCLUDE_PLACEHOLDERS) {
      context.varlist = lappend(context.varlist, node);
      // we do NOT descend into the contained expression
      return false;
    } else if (context.flags & PVC_RECURSE_PLACEHOLDERS) {
      // fall through to recurse into the placeholder's expression
    } else {
      throw elog(21, $c, 813, 'pull_var_clause_walker')("PlaceHolderVar found where not expected");
    }
  }
  return expression_tree_walker_impl(node, pull_var_clause_walker as any, context);
}

/**
 * flatten_join_alias_vars
 *   Replace Vars that reference JOIN outputs with references to the original
 *   relation variables instead.  This allows quals involving such vars to be
 *   pushed down.  Whole-row Vars that reference JOIN relations are expanded
 *   into RowExpr constructs that name the individual output Vars.  This
 *   is necessary since we will not scan the JOIN as a base relation, which
 *   is the only way that the executor can directly handle whole-row Vars.
 *
 * This also adjusts relid sets found in some expression node types to
 * substitute the contained base+OJ rels for any join relid.
 *
 * If a JOIN contains sub-selects that have been flattened, its join alias
 * entries might now be arbitrary expressions, not just Vars.  This affects
 * this function in two important ways.  First, we might find ourselves
 * inserting SubLink expressions into subqueries, and we must make sure that
 * their Query.hasSubLinks fields get set to true if so.  If there are any
 * SubLinks in the join alias lists, the outer Query should already have
 * hasSubLinks = true, so this is only relevant to un-flattened subqueries.
 * Second, we have to preserve any varnullingrels info attached to the
 * alias Vars we're replacing.  If the replacement expression is a Var or
 * PlaceHolderVar or constructed from those, we can just add the
 * varnullingrels bits to the existing nullingrels field(s); otherwise
 * we have to add a PlaceHolderVar wrapper.
 *
 * If root is NULL, nulled whole-row JOIN Vars are left unexpanded, so the
 * result must be flattened again with a root before it can be executed.
 */
export function flatten_join_alias_vars(root: PlannerInfo, query: Query, node: Node): Node {
  // We do not expect this to be applied to the whole Query, only to
  // expressions or LATERAL subqueries.  Hence, if the top node is a Query,
  // it's okay to immediately increment sublevels_up.
  // add_nullingrels_if_needed relies on this
  const context = new flatten_join_alias_vars_context();
  context.root = root;
  context.query = query;
  context.sublevels_up = 0;
  // flag whether join aliases could possibly contain SubLinks
  context.possible_sublink = query.hasSubLinks;
  // if hasSubLinks is already true, no need to work hard
  context.inserted_sublink = query.hasSubLinks;
  return flatten_join_alias_vars_mutator(node, context);
}

/**
 * flatten_join_alias_for_parser
 *
 * This variant of flatten_join_alias_vars is used by the parser, to expand
 * join alias Vars before checking GROUP BY validity.  In that case we lack
 * a root structure.  Fortunately, we'd only need the root for making
 * PlaceHolderVars.  We can avoid making PlaceHolderVars in the parser's
 * usage because it won't be dealing with arbitrary expressions: so long as
 * adjust_standard_join_alias_expression can handle everything the parser
 * would make as a join alias expression, we're OK.  (Nulled whole-row join
 * Vars are the exception; those are left unexpanded.)
 *
 * The "node" might be part of a sub-query of the Query whose join alias
 * Vars are to be expanded.  "sublevels_up" indicates how far below the
 * given query we are starting.
 */
export function flatten_join_alias_for_parser(query: Query, node: Node, sublevels_up: number): Node {
  // We do not expect this to be applied to the whole Query, only to
  // expressions or LATERAL subqueries.  Hence, if the top node is a Query,
  // it's okay to immediately increment sublevels_up.
  const context = new flatten_join_alias_vars_context();
  context.root = null;
  context.query = query;
  context.sublevels_up = sublevels_up;
  // flag whether join aliases could possibly contain SubLinks
  context.possible_sublink = query.hasSubLinks;
  // if hasSubLinks is already true, no need to work hard
  context.inserted_sublink = query.hasSubLinks;
  return flatten_join_alias_vars_mutator(node, context);
}

export function flatten_join_alias_vars_mutator(node: Node, context: flatten_join_alias_vars_context): Node {
  if (node === null) {
    return null;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    let rte: RangeTblEntry = null;
    let newvar: Node = null;
    // No change unless Var belongs to a JOIN of the target level
    if (var_.varlevelsup !== context.sublevels_up >>> 0) {
      return node; // no need to copy, really
    }
    rte = list_nth(context.query.rtable, var_.varno - 1);
    if (rte.rtekind !== RTE_JOIN) {
      return node;
    }
    if (var_.varattno === InvalidAttrNumber) {
      // Must expand whole-row reference
      let rowexpr: RowExpr = null;
      let fields: List = null;
      let colnames: List = null;
      let lv: ListCell = null;
      let ln: ListCell = null;
      // A nulled whole-row expansion needs a PlaceHolderVar, which we
      // can't make without a root; leave the Var unexpanded.
      if (context.root === null && var_.varnullingrels !== null) {
        return node;
      }
      for (let lv__state = { l1: rte.joinaliasvars, l2: rte.eref.colnames, i: 0 } as ForBothState; (lv = lv__state.l1 !== null && lv__state.i < lv__state.l1.length ? ListCell.at(lv__state.l1.elements, lv__state.i) : null, ln = lv__state.l2 !== null && lv__state.i < lv__state.l2.length ? ListCell.at(lv__state.l2.elements, lv__state.i) : null, lv !== null && ln !== null); lv__state.i++) {
        newvar = lv.ptr_value;
        // Ignore dropped columns
        if (newvar === null) {
          continue;
        }
        newvar = copyObjectImpl(newvar);
        // If we are expanding an alias carried down from an upper
        // query, must adjust its varlevelsup fields.
        if (context.sublevels_up !== 0) {
          IncrementVarSublevelsUp(newvar, context.sublevels_up, 0);
        }
        // Preserve original Var's location, if possible
        if (newvar.type === T_Var) {
          (newvar as any as Var).location = var_.location;
        }
        // Recurse in case join input is itself a join
        newvar = flatten_join_alias_vars_mutator(newvar, context);
        // Detect if we are adding a sublink to query
        if (context.possible_sublink && !context.inserted_sublink) {
          context.inserted_sublink = checkExprHasSubLink(newvar);
        }
        fields = lappend(fields, newvar);
        // We need the names of non-dropped columns, too
        colnames = lappend(colnames, copyObjectImpl(ln.ptr_value));
      }
      rowexpr = makeNode(RowExpr, T_RowExpr);
      rowexpr.args = fields;
      rowexpr.row_typeid = var_.vartype;
      rowexpr.row_format = COERCE_IMPLICIT_CAST;
      // vartype will always be RECORDOID, so we always need colnames
      rowexpr.colnames = colnames;
      rowexpr.location = var_.location;
      // Lastly, add any varnullingrels to the replacement expression
      return add_nullingrels_if_needed(context.root, rowexpr as any as Node, var_);
    }
    // Expand join alias reference
    newvar = list_nth(rte.joinaliasvars, var_.varattno - 1);
    newvar = copyObjectImpl(newvar);
    // If we are expanding an alias carried down from an upper query, must
    // adjust its varlevelsup fields.
    if (context.sublevels_up !== 0) {
      IncrementVarSublevelsUp(newvar, context.sublevels_up, 0);
    }
    // Preserve original Var's location, if possible
    if (newvar.type === T_Var) {
      (newvar as any as Var).location = var_.location;
    }
    // Recurse in case join input is itself a join
    newvar = flatten_join_alias_vars_mutator(newvar, context);
    // Detect if we are adding a sublink to query
    if (context.possible_sublink && !context.inserted_sublink) {
      context.inserted_sublink = checkExprHasSubLink(newvar);
    }
    // Lastly, add any varnullingrels to the replacement expression
    return add_nullingrels_if_needed(context.root, newvar, var_);
  }
  if (node.type === T_PlaceHolderVar) {
    let phv: PlaceHolderVar = node as any as PlaceHolderVar;
    // A PHV above the target level can't contain join aliases of the
    // target level and has no relid sets of ours to fix, so return it
    // unchanged.
    if (phv.phlevelsup > context.sublevels_up >>> 0) {
      return node; // no need to copy, really
    }
    // A pushed-down copy of a target-level PHV is preprocessed by
    // preprocess_subquery_phvs, which handles its target-level aliases
    // and may leave SubPlans in it; so don't recurse into it.  Any other
    // PHV may still hold target-level aliases, so recurse.
    if (phv.phlevelsup === context.sublevels_up >>> 0 && context.sublevels_up > 0) {
      const newphv: PlaceHolderVar = makeNode(PlaceHolderVar, T_PlaceHolderVar);
      newphv.$set(phv);
      phv = newphv;
    } else {
      phv = expression_tree_mutator_impl(node, flatten_join_alias_vars_mutator as any, context) as any as PlaceHolderVar;
    }
    // now fix PlaceHolderVar's relid sets
    if (phv.phlevelsup === context.sublevels_up >>> 0) {
      phv.phrels = alias_relid_set(context.query, phv.phrels);
      // we *don't* change phnullingrels
    }
    return phv as any as Node;
  }
  if (node.type === T_Query) {
    // Recurse into RTE subquery or not-yet-planned sublink subquery
    let newnode: Query = null;
    let save_inserted_sublink: boolean = false;
    context.sublevels_up++;
    save_inserted_sublink = context.inserted_sublink;
    context.inserted_sublink = (node as any as Query).hasSubLinks;
    newnode = query_tree_mutator_impl(node as any as Query, flatten_join_alias_vars_mutator as any, context, 0x4);
    newnode.hasSubLinks = (+newnode.hasSubLinks | +context.inserted_sublink) !== 0;
    context.inserted_sublink = save_inserted_sublink;
    context.sublevels_up--;
    return newnode as any as Node;
  }
  // Already-planned tree not supported
  // Shouldn't need to handle these planner auxiliary nodes here
  return expression_tree_mutator_impl(node, flatten_join_alias_vars_mutator as any, context);
}

/**
 * flatten_group_exprs
 *   Replace Vars that reference GROUP outputs with the underlying grouping
 *   expressions.
 *
 * We have to preserve any varnullingrels info attached to the group Vars we're
 * replacing.  If the replacement expression is a Var or PlaceHolderVar or
 * constructed from those, we can just add the varnullingrels bits to the
 * existing nullingrels field(s); otherwise we have to add a PlaceHolderVar
 * wrapper.
 *
 * NOTE: root may be passed as NULL, which is why we have to pass the Query
 * separately.  We need the root itself only for preserving varnullingrels.
 * Callers can safely pass NULL if preserving varnullingrels is unnecessary for
 * their specific use case (e.g., deparsing source text, or scanning for
 * volatile functions), or if it is already guaranteed that the query cannot
 * contain grouping sets.
 */
export function flatten_group_exprs(root: PlannerInfo, query: Query, node: Node): Node {
  // We do not expect this to be applied to the whole Query, only to
  // expressions or LATERAL subqueries.  Hence, if the top node is a Query,
  // it's okay to immediately increment sublevels_up.
  const context = new flatten_join_alias_vars_context();
  context.root = root;
  context.query = query;
  context.sublevels_up = 0;
  // flag whether grouping expressions could possibly contain SubLinks
  context.possible_sublink = query.hasSubLinks;
  // if hasSubLinks is already true, no need to work hard
  context.inserted_sublink = query.hasSubLinks;
  return flatten_group_exprs_mutator(node, context);
}

export function flatten_group_exprs_mutator(node: Node, context: flatten_join_alias_vars_context): Node {
  if (node === null) {
    return null;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    let rte: RangeTblEntry = null;
    let newvar: Node = null;
    // No change unless Var belongs to the GROUP of the target level
    if (var_.varlevelsup !== context.sublevels_up >>> 0) {
      return node; // no need to copy, really
    }
    rte = list_nth(context.query.rtable, var_.varno - 1);
    if (rte.rtekind !== RTE_GROUP) {
      return node;
    }
    // Expand group exprs reference
    newvar = list_nth(rte.groupexprs, var_.varattno - 1);
    newvar = copyObjectImpl(newvar);
    // If we are expanding an expr carried down from an upper query, must
    // adjust its varlevelsup fields.
    if (context.sublevels_up !== 0) {
      IncrementVarSublevelsUp(newvar, context.sublevels_up, 0);
    }
    // Preserve original Var's location, if possible
    if (newvar.type === T_Var) {
      (newvar as any as Var).location = var_.location;
    }
    // Detect if we are adding a sublink to query
    if (context.possible_sublink && !context.inserted_sublink) {
      context.inserted_sublink = checkExprHasSubLink(newvar);
    }
    // Lastly, add any varnullingrels to the replacement expression
    return mark_nullable_by_grouping(context.root, newvar, var_);
  }
  if (node.type === T_Aggref) {
    let agg: Aggref = node as any as Aggref;
    if ((agg.agglevelsup | 0) === context.sublevels_up) {
      // If we find an aggregate call of the original level, do not
      // recurse into its normal arguments, ORDER BY arguments, or
      // filter; there are no grouped vars there.  But we should check
      // direct arguments as though they weren't in an aggregate.
      agg = copyObjectImpl(agg);
      agg.aggdirectargs = flatten_group_exprs_mutator(agg.aggdirectargs as any as Node, context) as any as List;
      return agg as any as Node;
    }
    // We can skip recursing into aggregates of higher levels altogether,
    // since they could not possibly contain Vars of concern to us (see
    // transformAggregateCall).  We do need to look at aggregates of lower
    // levels, however.
    if ((agg.agglevelsup | 0) > context.sublevels_up) {
      return node;
    }
  }
  if (node.type === T_GroupingFunc) {
    const grp: GroupingFunc = node as any as GroupingFunc;
    // If we find a GroupingFunc node of the original or higher level, do
    // not recurse into its arguments; there are no grouped vars there.
    if ((grp.agglevelsup | 0) >= context.sublevels_up) {
      return node;
    }
  }
  if (node.type === T_Query) {
    // Recurse into RTE subquery or not-yet-planned sublink subquery
    let newnode: Query = null;
    let save_inserted_sublink: boolean = false;
    context.sublevels_up++;
    save_inserted_sublink = context.inserted_sublink;
    context.inserted_sublink = (node as any as Query).hasSubLinks;
    newnode = query_tree_mutator_impl(node as any as Query, flatten_group_exprs_mutator as any, context, 0x100);
    newnode.hasSubLinks = (+newnode.hasSubLinks | +context.inserted_sublink) !== 0;
    context.inserted_sublink = save_inserted_sublink;
    context.sublevels_up--;
    return newnode as any as Node;
  }
  return expression_tree_mutator_impl(node, flatten_group_exprs_mutator as any, context);
}

/**
 * Add oldvar's varnullingrels, if any, to a flattened grouping expression.
 * The newnode has been copied, so we can modify it freely.
 */
export function mark_nullable_by_grouping(root: PlannerInfo, newnode: Node, oldvar: Var): Node {
  let relids: Bitmapset = null;
  if (root === null) {
    return newnode;
  }
  if (oldvar.varnullingrels === null) {
    return newnode; // nothing to do
  }
  relids = pull_varnos_of_level(root, newnode, oldvar.varlevelsup | 0);
  if (relids !== null) {
    // If the newnode is not variable-free, we set the nullingrels of Vars
    // or PHVs that are contained in the expression.  This is not really
    // 'correct' in theory, because it is the whole expression that can be
    // nullable by grouping sets, not its individual vars.  But it works
    // in practice, because what we need is that the expression can be
    // somehow distinguished from the same expression in ECs, and marking
    // its vars is sufficient for this purpose.
    newnode = add_nulling_relids(newnode, relids, oldvar.varnullingrels);
  } else {
    // variable-free?
    // If the newnode is variable-free and does not contain volatile
    // functions or set-returning functions, it can be treated as a member
    // of EC that is redundant.  So wrap it in a new PlaceHolderVar to
    // carry the nullingrels.  Otherwise we do not bother to make any
    // changes.
    //
    // Aggregate functions and window functions are not allowed in
    // grouping expressions.
    if (!contain_volatile_functions(newnode) && !expression_returns_set(newnode)) {
      let newphv: PlaceHolderVar = null;
      let phrels: Bitmapset = null;
      phrels = get_relids_in_jointree(root.parse.jointree as any as Node, true, false);
      newphv = make_placeholder_expr(root, newnode as any as Expr, phrels);
      // newphv has zero phlevelsup and NULL phnullingrels; fix it
      newphv.phlevelsup = oldvar.varlevelsup;
      newphv.phnullingrels = bms_copy(oldvar.varnullingrels);
      newnode = newphv as any as Node;
    }
  }
  return newnode;
}

/**
 * Add oldvar's varnullingrels, if any, to a flattened join alias expression.
 * The newnode has been copied, so we can modify it freely.
 *
 * If we need a PlaceHolderVar, we reuse any PHV already made for the same
 * expression with this root, so that all expansions of the same alias get
 * the same phid, much as pullup_replace_vars_callback does with its rv_cache.
 */
export function add_nullingrels_if_needed(root: PlannerInfo, newnode: Node, oldvar: Var): Node {
  if (oldvar.varnullingrels === null) {
    return newnode; // nothing to do
  }
  // If possible, do it by adding to existing nullingrel fields
  if (is_standard_join_alias_expression(newnode, oldvar)) {
    adjust_standard_join_alias_expression(newnode, oldvar);
  } else if (root) {
    // We can insert a PlaceHolderVar to carry the nullingrels.  However,
    // deciding where to evaluate the PHV is slightly tricky.  We first
    // try to evaluate it at the natural semantic level of the new
    // expression, ignoring any lateral references to rels outside the
    // join; but if that leaves nothing, fall back to evaluating it at the
    // join that the oldvar is an alias Var for.
    let newphv: PlaceHolderVar = null;
    const levelsup: Index = oldvar.varlevelsup;
    let joinrelids: Bitmapset = null;
    let phrels: Bitmapset = null;
    // oldvar belongs to root->parse even when levelsup > 0
    joinrelids = get_relids_for_join(root.parse, oldvar.varno);
    phrels = pull_varnos_of_level(root, newnode, levelsup | 0);
    phrels = bms_int_members(phrels, joinrelids);
    if (phrels === null) {
      // Keep the join's own OJ relid: this set spans both its sides
      phrels = joinrelids;
    }
    // Look for an existing PHV, comparing at level zero
    if (levelsup !== 0) {
      IncrementVarSublevelsUp(newnode, -(levelsup | 0), 0);
    }
    {
      let phv: PlaceHolderVar = null;
      let phv__outerloop: PlaceHolderVar = intPtr(1);
      for (; phv__outerloop; phv__outerloop = null) {
        for (let phv__state = { l: root.join_alias_phvs, i: 0 } as ForEachState; phv__state.l !== null && phv__state.i < phv__state.l.length && (phv = ListCell.at(phv__state.l.elements, phv__state.i).ptr_value, true); phv__state.i++) {
          if (bms_equal(phv.phrels, phrels) && equal(phv.phexpr, newnode)) {
            newphv = copyObjectImpl(phv);
            break;
          }
        }
      }
    }
    if (newphv === null) {
      newphv = make_placeholder_expr(root, newnode as any as Expr, phrels);
      root.join_alias_phvs = lappend(root.join_alias_phvs, copyObjectImpl(newphv));
    }
    // newphv has zero phlevelsup and NULL phnullingrels; fix it
    if (levelsup !== 0) {
      IncrementVarSublevelsUp(newphv as any as Node, levelsup | 0, 0);
    }
    newphv.phnullingrels = bms_copy(oldvar.varnullingrels);
    newnode = newphv as any as Node;
  } else {
    // ooops, we're missing support for something the parser can make
    throw elog(21, $c, 1371, 'add_nullingrels_if_needed')("unsupported join alias expression");
  }
  return newnode;
}

/**
 * Check to see if we can insert nullingrels into this join alias expression
 * without use of a separate PlaceHolderVar.
 *
 * This will handle Vars, PlaceHolderVars, and implicit-coercion and COALESCE
 * expressions built from those.  This coverage needs to handle anything
 * that the parser would put into joinaliasvars.
 */
export function is_standard_join_alias_expression(newnode: Node, oldvar: Var): boolean {
  if (newnode === null) {
    return false;
  }
  if (newnode.type === T_Var && (newnode as any as Var).varlevelsup === oldvar.varlevelsup) {
    return true;
  } else if (newnode.type === T_PlaceHolderVar && (newnode as any as PlaceHolderVar).phlevelsup === oldvar.varlevelsup) {
    return true;
  } else if (newnode.type === T_FuncExpr) {
    const fexpr: FuncExpr = newnode as any as FuncExpr;
    // We need to assume that the function wouldn't produce non-NULL from
    // NULL, which is reasonable for implicit coercions but otherwise not
    // so much.  (Looking at its strictness is likely overkill, and anyway
    // it would cause us to fail if someone forgot to mark an implicit
    // coercion as strict.)
    if (fexpr.funcformat !== COERCE_IMPLICIT_CAST || fexpr.args === null) {
      return false;
    }
    // Examine only the first argument --- coercions might have additional
    // arguments that are constants.
    return is_standard_join_alias_expression(list_nth_cell(fexpr.args, 0).ptr_value, oldvar);
  } else if (newnode.type === T_RelabelType) {
    const relabel: RelabelType = newnode as any as RelabelType;
    // This definitely won't produce non-NULL from NULL
    return is_standard_join_alias_expression(relabel.arg as any as Node, oldvar);
  } else if (newnode.type === T_CoerceViaIO) {
    const iocoerce: CoerceViaIO = newnode as any as CoerceViaIO;
    // This definitely won't produce non-NULL from NULL
    return is_standard_join_alias_expression(iocoerce.arg as any as Node, oldvar);
  } else if (newnode.type === T_ArrayCoerceExpr) {
    const acoerce: ArrayCoerceExpr = newnode as any as ArrayCoerceExpr;
    // This definitely won't produce non-NULL from NULL (at array level)
    return is_standard_join_alias_expression(acoerce.arg as any as Node, oldvar);
  } else if (newnode.type === T_CoalesceExpr) {
    const cexpr: CoalesceExpr = newnode as any as CoalesceExpr;
    let lc: ListCell = null;
    for (let lc__state = { l: cexpr.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      if (!is_standard_join_alias_expression(lc.ptr_value, oldvar)) {
        return false;
      }
    }
    return true;
  } else {
    return false;
  }
}

/**
 * Insert nullingrels into an expression accepted by
 * is_standard_join_alias_expression.
 */
export function adjust_standard_join_alias_expression(newnode: Node, oldvar: Var): void {
  if (newnode.type === T_Var && (newnode as any as Var).varlevelsup === oldvar.varlevelsup) {
    const newvar: Var = newnode as any as Var;
    newvar.varnullingrels = bms_add_members(newvar.varnullingrels, oldvar.varnullingrels);
  } else if (newnode.type === T_PlaceHolderVar && (newnode as any as PlaceHolderVar).phlevelsup === oldvar.varlevelsup) {
    const newphv: PlaceHolderVar = newnode as any as PlaceHolderVar;
    newphv.phnullingrels = bms_add_members(newphv.phnullingrels, oldvar.varnullingrels);
  } else if (newnode.type === T_FuncExpr) {
    const fexpr: FuncExpr = newnode as any as FuncExpr;
    adjust_standard_join_alias_expression(list_nth_cell(fexpr.args, 0).ptr_value, oldvar);
  } else if (newnode.type === T_RelabelType) {
    const relabel: RelabelType = newnode as any as RelabelType;
    adjust_standard_join_alias_expression(relabel.arg as any as Node, oldvar);
  } else if (newnode.type === T_CoerceViaIO) {
    const iocoerce: CoerceViaIO = newnode as any as CoerceViaIO;
    adjust_standard_join_alias_expression(iocoerce.arg as any as Node, oldvar);
  } else if (newnode.type === T_ArrayCoerceExpr) {
    const acoerce: ArrayCoerceExpr = newnode as any as ArrayCoerceExpr;
    adjust_standard_join_alias_expression(acoerce.arg as any as Node, oldvar);
  } else if (newnode.type === T_CoalesceExpr) {
    const cexpr: CoalesceExpr = newnode as any as CoalesceExpr;
    let lc: ListCell = null;
    for (let lc__state = { l: cexpr.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      adjust_standard_join_alias_expression(lc.ptr_value, oldvar);
    }
  } else {
  }
}

/**
 * alias_relid_set: in a set of RT indexes, replace joins by their
 * underlying base+OJ relids
 */
export function alias_relid_set(query: Query, relids: Bitmapset): Bitmapset {
  let result: Bitmapset = null;
  let rtindex: number = 0;
  rtindex = -1;
  while ((rtindex = bms_next_member(relids, rtindex)) >= 0) {
    const rte: RangeTblEntry = list_nth(query.rtable, rtindex - 1);
    if (rte.rtekind === RTE_JOIN) {
      result = bms_join(result, get_relids_for_join(query, rtindex));
    } else {
      result = bms_add_member(result, rtindex);
    }
  }
  return result;
}

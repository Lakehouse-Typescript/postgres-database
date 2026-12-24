// tlist.c
//   Target list manipulation routines
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/util/tlist.c
import { bms_make_singleton } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { equal } from '../../nodes/equalfuncs.ts';
import { lappend, lappend_int, list_concat, list_copy, list_make1_impl, list_member } from '../../nodes/list.ts';
import { makeTargetEntry } from '../../nodes/makefuncs.ts';
import { exprCollation, exprType, expression_tree_walker_impl } from '../../nodes/nodeFuncs.ts';
import { set_pathtarget_cost_width } from '../path/costsize.ts';
import { remove_nulling_relids } from '../../rewrite/rewriteManip.ts';
import { T_Aggref, T_FuncExpr, T_GroupingFunc, T_IntList, T_List, T_OpExpr, T_PathTarget, T_PlaceHolderVar, T_Var, T_WindowFunc } from '../../../include/nodes/nodes.ts';
import { PathTarget, VOLATILITY_NOVOLATILE, VOLATILITY_UNKNOWN } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { for_each_cell_setup, list_head, list_length, list_make_int_cell, list_make_ptr_cell, list_nth_cell, lnext } from '../../../include/nodes/pg_list.inline.ts';
import { Arr, Layout, Struct, allocArr, copyNumbers, elemAt, makeNode, numbers, reallocArr, toInt16 } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { Index } from '../../../include/c.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { SortGroupClause } from '../../../include/nodes/parsenodes.ts';
import type { PlannerInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForBothState, ForEachState, ForThreeState, List } from '../../../include/nodes/pg_list.ts';
import type { Expr, FuncExpr, OpExpr, TargetEntry, Var } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

/**
 * Data structures for split_pathtarget_at_srfs().  To preserve the identity
 * of sortgroupref items even if they are textually equal(), what we track is
 * not just bare expressions but expressions plus their sortgroupref indexes.
 */
export class split_pathtarget_item extends Struct {
  /** some subexpression of a PathTarget */
  expr: Node = null;
  /** its sortgroupref, or 0 if none */
  sortgroupref: Index = 0;
  $copy(s: any): void { this.expr = s.expr; this.sortgroupref = s.sortgroupref; }
  $clear(): void { this.expr = null; this.sortgroupref = 0; }
  static at(p: split_pathtarget_item, i: number): split_pathtarget_item { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["expr", 0, "ptr", 0], ["sortgroupref", 8, "u32", 0]];
}

export class split_pathtarget_context extends Struct {
  root: PlannerInfo = null;
  /** true if processing grouping target */
  is_grouping_target: boolean = false;
  /** exprs available from input */
  input_target_exprs: List = null;
  /** SRF exprs to evaluate at each level */
  level_srfs: List = null;
  /** input vars needed at each level */
  level_input_vars: List = null;
  /** input SRFs needed at each level */
  level_input_srfs: List = null;
  /** vars needed in current subexpr */
  current_input_vars: List = null;
  /** SRFs needed in current subexpr */
  current_input_srfs: List = null;
  /** max SRF depth in current subexpr */
  current_depth: number = 0;
  /** current subexpr's sortgroupref, or 0 */
  current_sgref: Index = 0;
  $copy(s: any): void { this.root = s.root; this.is_grouping_target = s.is_grouping_target; this.input_target_exprs = s.input_target_exprs; this.level_srfs = s.level_srfs; this.level_input_vars = s.level_input_vars; this.level_input_srfs = s.level_input_srfs; this.current_input_vars = s.current_input_vars; this.current_input_srfs = s.current_input_srfs; this.current_depth = s.current_depth; this.current_sgref = s.current_sgref; }
  $clear(): void { this.root = null; this.is_grouping_target = false; this.input_target_exprs = null; this.level_srfs = null; this.level_input_vars = null; this.level_input_srfs = null; this.current_input_vars = null; this.current_input_srfs = null; this.current_depth = 0; this.current_sgref = 0; }
  static at(p: split_pathtarget_context, i: number): split_pathtarget_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["root", 0, "ptr", 0], ["is_grouping_target", 8, "bool", 0], ["input_target_exprs", 16, "ptr", 0], ["level_srfs", 24, "ptr", 0], ["level_input_vars", 32, "ptr", 0], ["level_input_srfs", 40, "ptr", 0], ["current_input_vars", 48, "ptr", 0], ["current_input_srfs", 56, "ptr", 0], ["current_depth", 64, "i32", 0], ["current_sgref", 68, "u32", 0]];
}

/** For error reports. */
const $c = 'tlist.c';

// Test if an expression node represents a SRF call.  Beware multiple eval!
//
// Please note that this is only meant for use in split_pathtarget_at_srfs();
// if you use it anywhere else, your code is almost certainly wrong for SRFs
// nested within expressions.  Use expression_returns_set() instead.

// Data structures for split_pathtarget_at_srfs().  To preserve the identity
// of sortgroupref items even if they are textually equal(), what we track is
// not just bare expressions but expressions plus their sortgroupref indexes.

// some subexpression of a PathTarget

// its sortgroupref, or 0 if none

// true if processing grouping target

// This is a List of bare expressions:

// exprs available from input

// These are Lists of Lists of split_pathtarget_items:

// SRF exprs to evaluate at each level

// input vars needed at each level

// input SRFs needed at each level

// These are Lists of split_pathtarget_items:

// vars needed in current subexpr

// SRFs needed in current subexpr

// Auxiliary data for current split_pathtarget_walker traversal:

// max SRF depth in current subexpr

// current subexpr's sortgroupref, or 0

// Target list creation and searching utilities

/**
 * tlist_member
 *   Finds the (first) member of the given tlist whose expression is
 *   equal() to the given expression.  Result is NULL if no such member.
 */
export function tlist_member(node: Expr, targetlist: List): TargetEntry {
  let temp: ListCell = null;
  for (let temp__state = { l: targetlist, i: 0 } as ForEachState; temp__state.l !== null && temp__state.i < temp__state.l.length ? (temp = ListCell.at(temp__state.l.elements, temp__state.i), 1) : (temp = null, 0); temp__state.i++) {
    const tlentry: TargetEntry = temp.ptr_value;
    if (equal(node, tlentry.expr)) {
      return tlentry;
    }
  }
  return null;
}

/**
 * tlist_member_match_var
 *   Same as above, except that we match the provided Var on the basis
 *   of varno/varattno/varlevelsup/vartype only, rather than full equal().
 *
 * This is needed in some cases where we can't be sure of an exact typmod
 * match.  For safety, though, we insist on vartype match.
 */
export function tlist_member_match_var(var_: Var, targetlist: List): TargetEntry {
  let temp: ListCell = null;
  for (let temp__state = { l: targetlist, i: 0 } as ForEachState; temp__state.l !== null && temp__state.i < temp__state.l.length ? (temp = ListCell.at(temp__state.l.elements, temp__state.i), 1) : (temp = null, 0); temp__state.i++) {
    const tlentry: TargetEntry = temp.ptr_value;
    const tlvar: Var = tlentry.expr as any as Var;
    if (tlvar === null || (tlvar as any as Node).type !== T_Var) {
      continue;
    }
    if (var_.varno === tlvar.varno && var_.varattno === tlvar.varattno && var_.varlevelsup === tlvar.varlevelsup && var_.vartype === tlvar.vartype) {
      return tlentry;
    }
  }
  return null;
}

/**
 * add_to_flat_tlist
 *   Add more items to a flattened tlist (if they're not already in it)
 *
 * 'tlist' is the flattened tlist
 * 'exprs' is a list of expressions (usually, but not necessarily, Vars)
 *
 * Returns the extended tlist.
 */
export function add_to_flat_tlist(tlist: List, exprs: List): List {
  let next_resno: number = list_length(tlist) + 1;
  let lc: ListCell = null;
  for (let lc__state = { l: exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Expr = lc.ptr_value;
    if (tlist_member(expr, tlist) === null) {
      let tle: TargetEntry = null;
      tle = makeTargetEntry(copyObjectImpl(expr), toInt16(next_resno++), null, false);
      // copy needed??
      tlist = lappend(tlist, tle);
    }
  }
  return tlist;
}

/**
 * get_tlist_exprs
 *   Get just the expression subtrees of a tlist
 *
 * Resjunk columns are ignored unless includeJunk is true
 */
export function get_tlist_exprs(tlist: List, includeJunk: boolean): List {
  let result: List = null;
  let l: ListCell = null;
  for (let l__state = { l: tlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tle: TargetEntry = l.ptr_value;
    if (tle.resjunk && !includeJunk) {
      continue;
    }
    result = lappend(result, tle.expr);
  }
  return result;
}

/**
 * count_nonjunk_tlist_entries
 *   What it says ...
 */
export function count_nonjunk_tlist_entries(tlist: List): number {
  let len: number = 0;
  let l: ListCell = null;
  for (let l__state = { l: tlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tle: TargetEntry = l.ptr_value;
    if (!tle.resjunk) {
      len++;
    }
  }
  return len;
}

/**
 * tlist_same_exprs
 *   Check whether two target lists contain the same expressions
 *
 * Note: this function is used to decide whether it's safe to jam a new tlist
 * into a non-projection-capable plan node.  Obviously we can't do that unless
 * the node's tlist shows it already returns the column values we want.
 * However, we can ignore the TargetEntry attributes resname, ressortgroupref,
 * resorigtbl, resorigcol, and resjunk, because those are only labelings that
 * don't affect the row values computed by the node.  (Moreover, if we didn't
 * ignore them, we'd frequently fail to make the desired optimization, since
 * the planner tends to not bother to make resname etc. valid in intermediate
 * plan nodes.)  Note that on success, the caller must still jam the desired
 * tlist into the plan node, else it won't have the desired labeling fields.
 */
export function tlist_same_exprs(tlist1: List, tlist2: List): boolean {
  let lc1: ListCell = null;
  let lc2: ListCell = null;
  if (list_length(tlist1) !== list_length(tlist2)) {
    return false; // not same length, so can't match
  }
  for (let lc1__state = { l1: tlist1, l2: tlist2, i: 0 } as ForBothState; (lc1 = lc1__state.l1 !== null && lc1__state.i < lc1__state.l1.length ? ListCell.at(lc1__state.l1.elements, lc1__state.i) : null, lc2 = lc1__state.l2 !== null && lc1__state.i < lc1__state.l2.length ? ListCell.at(lc1__state.l2.elements, lc1__state.i) : null, lc1 !== null && lc2 !== null); lc1__state.i++) {
    const tle1: TargetEntry = lc1.ptr_value;
    const tle2: TargetEntry = lc2.ptr_value;
    if (!equal(tle1.expr, tle2.expr)) {
      return false;
    }
  }
  return true;
}

/**
 * Does tlist have same output datatypes as listed in colTypes?
 *
 * Resjunk columns are ignored if junkOK is true; otherwise presence of
 * a resjunk column will always cause a 'false' result.
 *
 * Note: currently no callers care about comparing typmods.
 */
export function tlist_same_datatypes(tlist: List, colTypes: List, junkOK: boolean): boolean {
  let l: ListCell = null;
  let curColType: ListCell = list_head(colTypes);
  for (let l__state = { l: tlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tle: TargetEntry = l.ptr_value;
    if (tle.resjunk) {
      if (!junkOK) {
        return false;
      }
    } else {
      if (curColType === null) {
        return false; // tlist longer than colTypes
      }
      if (exprType(tle.expr as any as Node) !== curColType.oid_value) {
        return false;
      }
      curColType = lnext(colTypes, curColType);
    }
  }
  if (curColType !== null) {
    return false; // tlist shorter than colTypes
  }
  return true;
}

/**
 * Does tlist have same exposed collations as listed in colCollations?
 *
 * Identical logic to the above, but for collations.
 */
export function tlist_same_collations(tlist: List, colCollations: List, junkOK: boolean): boolean {
  let l: ListCell = null;
  let curColColl: ListCell = list_head(colCollations);
  for (let l__state = { l: tlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tle: TargetEntry = l.ptr_value;
    if (tle.resjunk) {
      if (!junkOK) {
        return false;
      }
    } else {
      if (curColColl === null) {
        return false; // tlist longer than colCollations
      }
      if (exprCollation(tle.expr as any as Node) !== curColColl.oid_value) {
        return false;
      }
      curColColl = lnext(colCollations, curColColl);
    }
  }
  if (curColColl !== null) {
    return false; // tlist shorter than colCollations
  }
  return true;
}

/**
 * apply_tlist_labeling
 *   Apply the TargetEntry labeling attributes of src_tlist to dest_tlist
 *
 * This is useful for reattaching column names etc to a plan's final output
 * targetlist.
 */
export function apply_tlist_labeling(dest_tlist: List, src_tlist: List): void {
  let ld: ListCell = null;
  let ls: ListCell = null;
  for (let ld__state = { l1: dest_tlist, l2: src_tlist, i: 0 } as ForBothState; (ld = ld__state.l1 !== null && ld__state.i < ld__state.l1.length ? ListCell.at(ld__state.l1.elements, ld__state.i) : null, ls = ld__state.l2 !== null && ld__state.i < ld__state.l2.length ? ListCell.at(ld__state.l2.elements, ld__state.i) : null, ld !== null && ls !== null); ld__state.i++) {
    const dest_tle: TargetEntry = ld.ptr_value;
    const src_tle: TargetEntry = ls.ptr_value;
    dest_tle.resname = src_tle.resname;
    dest_tle.ressortgroupref = src_tle.ressortgroupref;
    dest_tle.resorigtbl = src_tle.resorigtbl;
    dest_tle.resorigcol = src_tle.resorigcol;
    dest_tle.resjunk = src_tle.resjunk;
  }
}

/**
 * get_sortgroupref_tle
 *   Find the targetlist entry matching the given SortGroupRef index,
 *   and return it.
 */
export function get_sortgroupref_tle(sortref: Index, targetList: List): TargetEntry {
  let l: ListCell = null;
  for (let l__state = { l: targetList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tle: TargetEntry = l.ptr_value;
    if (tle.ressortgroupref === sortref) {
      return tle;
    }
  }
  throw elog(21, $c, 366, 'get_sortgroupref_tle')("ORDER/GROUP BY expression not found in targetlist");
  return null; // keep compiler quiet
}

/**
 * get_sortgroupclause_tle
 *   Find the targetlist entry matching the given SortGroupClause
 *   by ressortgroupref, and return it.
 */
export function get_sortgroupclause_tle(sgClause: SortGroupClause, targetList: List): TargetEntry {
  return get_sortgroupref_tle(sgClause.tleSortGroupRef, targetList);
}

/**
 * get_sortgroupclause_expr
 *   Find the targetlist entry matching the given SortGroupClause
 *   by ressortgroupref, and return its expression.
 */
export function get_sortgroupclause_expr(sgClause: SortGroupClause, targetList: List): Node {
  const tle: TargetEntry = get_sortgroupclause_tle(sgClause, targetList);
  return tle.expr as any as Node;
}

/**
 * get_sortgrouplist_exprs
 *   Given a list of SortGroupClauses, build a list
 *   of the referenced targetlist expressions.
 */
export function get_sortgrouplist_exprs(sgClauses: List, targetList: List): List {
  let result: List = null;
  let l: ListCell = null;
  for (let l__state = { l: sgClauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const sortcl: SortGroupClause = l.ptr_value;
    let sortexpr: Node = null;
    sortexpr = get_sortgroupclause_expr(sortcl, targetList);
    result = lappend(result, sortexpr);
  }
  return result;
}

//   Functions to extract data from a list of SortGroupClauses
//
// These don't really belong in tlist.c, but they are sort of related to the
// functions just above, and they don't seem to deserve their own file.

/**
 * get_sortgroupref_clause
 *   Find the SortGroupClause matching the given SortGroupRef index,
 *   and return it.
 */
export function get_sortgroupref_clause(sortref: Index, clauses: List): SortGroupClause {
  let l: ListCell = null;
  for (let l__state = { l: clauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const cl: SortGroupClause = l.ptr_value;
    if (cl.tleSortGroupRef === sortref) {
      return cl;
    }
  }
  throw elog(21, $c, 443, 'get_sortgroupref_clause')("ORDER/GROUP BY expression not found in list");
  return null; // keep compiler quiet
}

/**
 * get_sortgroupref_clause_noerr
 *   As above, but return NULL rather than throwing an error if not found.
 */
export function get_sortgroupref_clause_noerr(sortref: Index, clauses: List): SortGroupClause {
  let l: ListCell = null;
  for (let l__state = { l: clauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const cl: SortGroupClause = l.ptr_value;
    if (cl.tleSortGroupRef === sortref) {
      return cl;
    }
  }
  return null;
}

/**
 * extract_grouping_ops - make an array of the equality operator OIDs
 *   for a SortGroupClause list
 */
export function extract_grouping_ops(groupClause: List): Arr<Oid> {
  const numCols: number = list_length(groupClause);
  let colno: number = 0;
  let groupOperators: Arr<Oid> = null;
  let glitem: ListCell = null;
  groupOperators = numbers(Uint32Array, numCols);
  for (let glitem__state = { l: groupClause, i: 0 } as ForEachState; glitem__state.l !== null && glitem__state.i < glitem__state.l.length ? (glitem = ListCell.at(glitem__state.l.elements, glitem__state.i), 1) : (glitem = null, 0); glitem__state.i++) {
    const groupcl: SortGroupClause = glitem.ptr_value;
    groupOperators[colno] = groupcl.eqop;
    colno++;
  }
  return groupOperators;
}

/**
 * extract_grouping_collations - make an array of the grouping column collations
 *   for a SortGroupClause list
 */
export function extract_grouping_collations(groupClause: List, tlist: List): Arr<Oid> {
  const numCols: number = list_length(groupClause);
  let colno: number = 0;
  let grpCollations: Arr<Oid> = null;
  let glitem: ListCell = null;
  grpCollations = numbers(Uint32Array, numCols);
  for (let glitem__state = { l: groupClause, i: 0 } as ForEachState; glitem__state.l !== null && glitem__state.i < glitem__state.l.length ? (glitem = ListCell.at(glitem__state.l.elements, glitem__state.i), 1) : (glitem = null, 0); glitem__state.i++) {
    const groupcl: SortGroupClause = glitem.ptr_value;
    const tle: TargetEntry = get_sortgroupclause_tle(groupcl, tlist);
    grpCollations[colno++] = exprCollation(tle.expr as any as Node);
  }
  return grpCollations;
}

/**
 * extract_grouping_cols - make an array of the grouping column resnos
 *   for a SortGroupClause list
 */
export function extract_grouping_cols(groupClause: List, tlist: List): Arr<AttrNumber> {
  let grpColIdx: Arr<AttrNumber> = null;
  const numCols: number = list_length(groupClause);
  let colno: number = 0;
  let glitem: ListCell = null;
  grpColIdx = numbers(Int16Array, numCols);
  for (let glitem__state = { l: groupClause, i: 0 } as ForEachState; glitem__state.l !== null && glitem__state.i < glitem__state.l.length ? (glitem = ListCell.at(glitem__state.l.elements, glitem__state.i), 1) : (glitem = null, 0); glitem__state.i++) {
    const groupcl: SortGroupClause = glitem.ptr_value;
    const tle: TargetEntry = get_sortgroupclause_tle(groupcl, tlist);
    grpColIdx[colno++] = tle.resno;
  }
  return grpColIdx;
}

/**
 * grouping_is_sortable - is it possible to implement grouping list by sorting?
 *
 * This is easy since the parser will have included a sortop if one exists.
 */
export function grouping_is_sortable(groupClause: List): boolean {
  let glitem: ListCell = null;
  for (let glitem__state = { l: groupClause, i: 0 } as ForEachState; glitem__state.l !== null && glitem__state.i < glitem__state.l.length ? (glitem = ListCell.at(glitem__state.l.elements, glitem__state.i), 1) : (glitem = null, 0); glitem__state.i++) {
    const groupcl: SortGroupClause = glitem.ptr_value;
    if (groupcl.sortop === 0) {
      return false;
    }
  }
  return true;
}

/**
 * grouping_is_hashable - is it possible to implement grouping list by hashing?
 *
 * We rely on the parser to have set the hashable flag correctly.
 */
export function grouping_is_hashable(groupClause: List): boolean {
  let glitem: ListCell = null;
  for (let glitem__state = { l: groupClause, i: 0 } as ForEachState; glitem__state.l !== null && glitem__state.i < glitem__state.l.length ? (glitem = ListCell.at(glitem__state.l.elements, glitem__state.i), 1) : (glitem = null, 0); glitem__state.i++) {
    const groupcl: SortGroupClause = glitem.ptr_value;
    if (!groupcl.hashable) {
      return false;
    }
  }
  return true;
}

//   PathTarget manipulation functions
//
// PathTarget is a somewhat stripped-down version of a full targetlist; it
// omits all the TargetEntry decoration except (optionally) sortgroupref data,
// and it adds evaluation cost and output data width info.

/**
 * make_pathtarget_from_tlist
 *   Construct a PathTarget equivalent to the given targetlist.
 *
 * This leaves the cost and width fields as zeroes.  Most callers will want
 * to use create_pathtarget(), so as to get those set.
 */
export function make_pathtarget_from_tlist(tlist: List): PathTarget {
  const target: PathTarget = makeNode(PathTarget, T_PathTarget);
  let i: number = 0;
  let lc: ListCell = null;
  target.sortgrouprefs = numbers(Uint32Array, list_length(tlist));
  i = 0;
  for (let lc__state = { l: tlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tle: TargetEntry = lc.ptr_value;
    target.exprs = lappend(target.exprs, tle.expr);
    target.sortgrouprefs[i] = tle.ressortgroupref;
    i++;
  }
  // Mark volatility as unknown.  The contain_volatile_functions function
  // will determine if there are any volatile functions when called for the
  // first time with this PathTarget.
  target.has_volatile_expr = VOLATILITY_UNKNOWN;
  return target;
}

/**
 * make_tlist_from_pathtarget
 *   Construct a targetlist from a PathTarget.
 */
export function make_tlist_from_pathtarget(target: PathTarget): List {
  let tlist: List = null;
  let i: number = 0;
  let lc: ListCell = null;
  i = 0;
  for (let lc__state = { l: target.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Expr = lc.ptr_value;
    let tle: TargetEntry = null;
    tle = makeTargetEntry(expr, toInt16(i + 1), null, false);
    if (target.sortgrouprefs) {
      tle.ressortgroupref = target.sortgrouprefs[i];
    }
    tlist = lappend(tlist, tle);
    i++;
  }
  return tlist;
}

/**
 * copy_pathtarget
 *   Copy a PathTarget.
 *
 * The new PathTarget has its own exprs List, but shares the underlying
 * target expression trees with the old one.
 */
export function copy_pathtarget(src: PathTarget): PathTarget {
  const dst: PathTarget = makeNode(PathTarget, T_PathTarget);
  // Copy scalar fields
  dst.$set(src);
  // Shallow-copy the expression list
  dst.exprs = list_copy(src.exprs);
  // Duplicate sortgrouprefs if any (if not, the memcpy handled this)
  if (src.sortgrouprefs) {
    const nbytes: number = list_length(src.exprs) * 4;
    dst.sortgrouprefs = allocArr("u32", nbytes);
    copyNumbers(dst.sortgrouprefs, 0, src.sortgrouprefs, 0, "u32", nbytes);
  }
  return dst;
}

/**
 * create_empty_pathtarget
 *   Create an empty (zero columns, zero cost) PathTarget.
 */
export function create_empty_pathtarget(): PathTarget {
  // This is easy, but we don't want callers to hard-wire this ...
  return makeNode(PathTarget, T_PathTarget);
}

/**
 * add_column_to_pathtarget
 *   Append a target column to the PathTarget.
 *
 * As with make_pathtarget_from_tlist, we leave it to the caller to update
 * the cost and width fields.
 */
export function add_column_to_pathtarget(target: PathTarget, expr: Expr, sortgroupref: Index): void {
  // Updating the exprs list is easy ...
  target.exprs = lappend(target.exprs, expr);
  // ... the sortgroupref data, a bit less so
  if (target.sortgrouprefs) {
    const nexprs: number = list_length(target.exprs);
    // This might look inefficient, but actually it's usually cheap
    target.sortgrouprefs = reallocArr(target.sortgrouprefs, "u32", nexprs * 4);
    target.sortgrouprefs[nexprs - 1] = sortgroupref;
  } else if (sortgroupref) {
    // Adding sortgroupref labeling to a previously unlabeled target
    const nexprs: number = list_length(target.exprs);
    target.sortgrouprefs = numbers(Uint32Array, nexprs);
    target.sortgrouprefs[nexprs - 1] = sortgroupref;
  }
  // Reset has_volatile_expr to UNKNOWN.  We just leave it up to
  // contain_volatile_functions to set this properly again.  Technically we
  // could save some effort here and just check the new Expr, but it seems
  // better to keep the logic for setting this flag in one location rather
  // than duplicating the logic here.
  if (target.has_volatile_expr === VOLATILITY_NOVOLATILE) {
    target.has_volatile_expr = VOLATILITY_UNKNOWN;
  }
}

/**
 * add_new_column_to_pathtarget
 *   Append a target column to the PathTarget, but only if it's not
 *   equal() to any pre-existing target expression.
 *
 * The caller cannot specify a sortgroupref, since it would be unclear how
 * to merge that with a pre-existing column.
 *
 * As with make_pathtarget_from_tlist, we leave it to the caller to update
 * the cost and width fields.
 */
export function add_new_column_to_pathtarget(target: PathTarget, expr: Expr): void {
  if (!list_member(target.exprs, expr)) {
    add_column_to_pathtarget(target, expr, 0);
  }
}

/**
 * add_new_columns_to_pathtarget
 *   Apply add_new_column_to_pathtarget() for each element of the list.
 */
export function add_new_columns_to_pathtarget(target: PathTarget, exprs: List): void {
  let lc: ListCell = null;
  for (let lc__state = { l: exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Expr = lc.ptr_value;
    add_new_column_to_pathtarget(target, expr);
  }
}

/**
 * apply_pathtarget_labeling_to_tlist
 *   Apply any sortgrouprefs in the PathTarget to matching tlist entries
 *
 * Here, we do not assume that the tlist entries are one-for-one with the
 * PathTarget.  The intended use of this function is to deal with cases
 * where createplan.c has decided to use some other tlist and we have
 * to identify what matches exist.
 */
export function apply_pathtarget_labeling_to_tlist(tlist: List, target: PathTarget): void {
  let i: number = 0;
  let lc: ListCell = null;
  // Nothing to do if PathTarget has no sortgrouprefs data
  if (target.sortgrouprefs === null) {
    return;
  }
  i = 0;
  for (let lc__state = { l: target.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Expr = lc.ptr_value;
    let tle: TargetEntry = null;
    if (target.sortgrouprefs[i]) {
      // For Vars, use tlist_member_match_var's weakened matching rule;
      // this allows us to deal with some cases where a set-returning
      // function has been inlined, so that we now have more knowledge
      // about what it returns than we did when the original Var was
      // created.  Otherwise, use regular equal() to find the matching
      // TLE.  (In current usage, only the Var case is actually needed;
      // but it seems best to have sane behavior here for non-Vars too.)
      if (expr !== null && (expr as any as Node).type === T_Var) {
        tle = tlist_member_match_var(expr as any as Var, tlist);
      } else {
        tle = tlist_member(expr, tlist);
      }
      // Complain if noplace for the sortgrouprefs label, or if we'd
      // have to label a column twice.  (The case where it already has
      // the desired label probably can't happen, but we may as well
      // allow for it.)
      if (tle === null) {
        throw elog(21, $c, 821, 'apply_pathtarget_labeling_to_tlist')("ORDER/GROUP BY expression not found in targetlist");
      }
      if (tle.ressortgroupref !== 0 && tle.ressortgroupref !== target.sortgrouprefs[i]) {
        throw elog(21, $c, 824, 'apply_pathtarget_labeling_to_tlist')("targetlist item has multiple sortgroupref labels");
      }
      tle.ressortgroupref = target.sortgrouprefs[i];
    }
    i++;
  }
}

/**
 * split_pathtarget_at_srfs
 *   Split given PathTarget into multiple levels to position SRFs safely,
 *   performing exact matching against input_target.
 *
 * This is a wrapper for split_pathtarget_at_srfs_extended() that is used when
 * both targets are on the same side of the grouping boundary (i.e., both are
 * pre-grouping or both are post-grouping).  In this case, no special handling
 * for the grouping nulling bit is required.
 *
 * See split_pathtarget_at_srfs_extended() for more details.
 */
export function split_pathtarget_at_srfs(root: PlannerInfo, target: PathTarget, input_target: PathTarget, targets: Arr<List>, targets_contain_srfs: Arr<List>): void {
  split_pathtarget_at_srfs_extended(root, target, input_target, targets, targets_contain_srfs, false);
}

/**
 * split_pathtarget_at_srfs_grouping
 *   Split given PathTarget into multiple levels to position SRFs safely,
 *   ignoring the grouping nulling bit when matching against input_target.
 *
 * This variant is used when the targets cross the grouping boundary (i.e.,
 * target is post-grouping while input_target is pre-grouping).  In this case,
 * we need to ignore the grouping nulling bit when checking for expression
 * availability to avoid incorrectly re-evaluating SRFs that have already been
 * computed in input_target.
 *
 * See split_pathtarget_at_srfs_extended() for more details.
 */
export function split_pathtarget_at_srfs_grouping(root: PlannerInfo, target: PathTarget, input_target: PathTarget, targets: Arr<List>, targets_contain_srfs: Arr<List>): void {
  split_pathtarget_at_srfs_extended(root, target, input_target, targets, targets_contain_srfs, true);
}

/**
 * split_pathtarget_at_srfs_extended
 *   Split given PathTarget into multiple levels to position SRFs safely
 *
 * The executor can only handle set-returning functions that appear at the
 * top level of the targetlist of a ProjectSet plan node.  If we have any SRFs
 * that are not at top level, we need to split up the evaluation into multiple
 * plan levels in which each level satisfies this constraint.  This function
 * creates appropriate PathTarget(s) for each level.
 *
 * As an example, consider the tlist expression
 *   x + srf1(srf2(y + z))
 * This expression should appear as-is in the top PathTarget, but below that
 * we must have a PathTarget containing
 *   x, srf1(srf2(y + z))
 * and below that, another PathTarget containing
 *   x, srf2(y + z)
 * and below that, another PathTarget containing
 *   x, y, z
 * When these tlists are processed by setrefs.c, subexpressions that match
 * output expressions of the next lower tlist will be replaced by Vars,
 * so that what the executor gets are tlists looking like
 *   Var1 + Var2
 *   Var1, srf1(Var2)
 *   Var1, srf2(Var2 + Var3)
 *   x, y, z
 * which satisfy the desired property.
 *
 * Another example is
 *   srf1(x), srf2(srf3(y))
 * That must appear as-is in the top PathTarget, but below that we need
 *   srf1(x), srf3(y)
 * That is, each SRF must be computed at a level corresponding to the nesting
 * depth of SRFs within its arguments.
 *
 * In some cases, a SRF has already been evaluated in some previous plan level
 * and we shouldn't expand it again (that is, what we see in the target is
 * already meant as a reference to a lower subexpression).  So, don't expand
 * any tlist expressions that appear in input_target, if that's not NULL.
 *
 * This check requires extra care when processing the grouping target
 * (indicated by the is_grouping_target flag).  In this case input_target is
 * pre-grouping while target is post-grouping, so the latter may carry
 * nullingrels bits from the grouping step that are absent in the former.  We
 * must ignore those bits to correctly recognize that the tlist expressions are
 * available in input_target.
 *
 * It's also important that we preserve any sortgroupref annotation appearing
 * in the given target, especially on expressions matching input_target items.
 *
 * The outputs of this function are two parallel lists, one a list of
 * PathTargets and the other an integer list of bool flags indicating
 * whether the corresponding PathTarget contains any evaluable SRFs.
 * The lists are given in the order they'd need to be evaluated in, with
 * the "lowest" PathTarget first.  So the last list entry is always the
 * originally given PathTarget, and any entries before it indicate evaluation
 * levels that must be inserted below it.  The first list entry must not
 * contain any SRFs (other than ones duplicating input_target entries), since
 * it will typically be attached to a plan node that cannot evaluate SRFs.
 *
 * Note: using a list for the flags may seem like overkill, since there
 * are only a few possible patterns for which levels contain SRFs.
 * But this representation decouples callers from that knowledge.
 */
export function split_pathtarget_at_srfs_extended(root: PlannerInfo, target: PathTarget, input_target: PathTarget, targets: Arr<List>, targets_contain_srfs: Arr<List>, is_grouping_target: boolean): void {
  let max_depth: number = 0;
  let need_extra_projection: boolean = false;
  let prev_level_tlist: List = null;
  let lci: number = 0;
  let lc: ListCell = null;
  let lc1: ListCell = null;
  let lc2: ListCell = null;
  let lc3: ListCell = null;
  // It's not unusual for planner.c to pass us two physically identical
  // targets, in which case we can conclude without further ado that all
  // expressions are available from the input.  (The logic below would
  // arrive at the same conclusion, but much more tediously.)
  if (target === input_target) {
    targets[0] = list_make1_impl(T_List, list_make_ptr_cell(target));
    targets_contain_srfs[0] = list_make1_impl(T_IntList, list_make_int_cell(0));
    return;
  }
  const context = new split_pathtarget_context();
  // Pass 'root', the is_grouping_target flag, and any input_target exprs
  // down to split_pathtarget_walker().
  context.root = root;
  context.is_grouping_target = is_grouping_target;
  context.input_target_exprs = input_target ? input_target.exprs : null;
  // Initialize with empty level-zero lists, and no levels after that.
  // (Note: we could dispense with representing level zero explicitly, since
  // it will never receive any SRFs, but then we'd have to special-case that
  // level when we get to building result PathTargets.  Level zero describes
  // the SRF-free PathTarget that will be given to the input plan node.)
  context.level_srfs = list_make1_impl(T_List, list_make_ptr_cell(null));
  context.level_input_vars = list_make1_impl(T_List, list_make_ptr_cell(null));
  context.level_input_srfs = list_make1_impl(T_List, list_make_ptr_cell(null));
  // Initialize data we'll accumulate across all the target expressions
  context.current_input_vars = null;
  context.current_input_srfs = null;
  max_depth = 0;
  need_extra_projection = false;
  // Scan each expression in the PathTarget looking for SRFs
  lci = 0;
  for (let lc__state = { l: target.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const node: Node = lc.ptr_value;
    // Tell split_pathtarget_walker about this expr's sortgroupref
    context.current_sgref = target.sortgrouprefs ? target.sortgrouprefs[lci] : 0;
    lci++;
    // Find all SRFs and Vars (and Var-like nodes) in this expression, and
    // enter them into appropriate lists within the context struct.
    context.current_depth = 0;
    split_pathtarget_walker(node, context);
    // An expression containing no SRFs is of no further interest
    if (context.current_depth === 0) {
      continue;
    }
    // Track max SRF nesting depth over the whole PathTarget.  Also, if
    // this expression establishes a new max depth, we no longer care
    // whether previous expressions contained nested SRFs; we can handle
    // any required projection for them in the final ProjectSet node.
    if (max_depth < context.current_depth) {
      max_depth = context.current_depth;
      need_extra_projection = false;
    }
    // If any maximum-depth SRF is not at the top level of its expression,
    // we'll need an extra Result node to compute the top-level scalar
    // expression.
    if (max_depth === context.current_depth && !(node.type === T_FuncExpr && (node as any as FuncExpr).funcretset || node.type === T_OpExpr && (node as any as OpExpr).opretset)) {
      need_extra_projection = true;
    }
  }
  // If we found no SRFs needing evaluation (maybe they were all present in
  // input_target, or maybe they were all removed by const-simplification),
  // then no ProjectSet is needed; fall out.
  if (max_depth === 0) {
    targets[0] = list_make1_impl(T_List, list_make_ptr_cell(target));
    targets_contain_srfs[0] = list_make1_impl(T_IntList, list_make_int_cell(0));
    return;
  }
  // The Vars and SRF outputs needed at top level can be added to the last
  // level_input lists if we don't need an extra projection step.  If we do
  // need one, add a SRF-free level to the lists.
  if (need_extra_projection) {
    context.level_srfs = lappend(context.level_srfs, null);
    context.level_input_vars = lappend(context.level_input_vars, context.current_input_vars);
    context.level_input_srfs = lappend(context.level_input_srfs, context.current_input_srfs);
  } else {
    lc = list_nth_cell(context.level_input_vars, max_depth);
    lc.ptr_value = list_concat(lc.ptr_value, context.current_input_vars);
    lc = list_nth_cell(context.level_input_srfs, max_depth);
    lc.ptr_value = list_concat(lc.ptr_value, context.current_input_srfs);
  }
  // Now construct the output PathTargets.  The original target can be used
  // as-is for the last one, but we need to construct a new SRF-free target
  // representing what the preceding plan node has to emit, as well as a
  // target for each intermediate ProjectSet node.
  targets[0] = targets_contain_srfs[0] = null;
  prev_level_tlist = null;
  for (let lc1__state = { l1: context.level_srfs, l2: context.level_input_vars, l3: context.level_input_srfs, i: 0 } as ForThreeState; (lc1 = lc1__state.l1 !== null && lc1__state.i < lc1__state.l1.length ? ListCell.at(lc1__state.l1.elements, lc1__state.i) : null, lc2 = lc1__state.l2 !== null && lc1__state.i < lc1__state.l2.length ? ListCell.at(lc1__state.l2.elements, lc1__state.i) : null, lc3 = lc1__state.l3 !== null && lc1__state.i < lc1__state.l3.length ? ListCell.at(lc1__state.l3.elements, lc1__state.i) : null, lc1 !== null && lc2 !== null && lc3 !== null); lc1__state.i++) {
    const level_srfs: List = lc1.ptr_value;
    let ntarget: PathTarget = null;
    if (lnext(context.level_srfs, lc1) === null) {
      ntarget = target;
    } else {
      ntarget = create_empty_pathtarget();
      // This target should actually evaluate any SRFs of the current
      // level, and it needs to propagate forward any Vars needed by
      // later levels, as well as SRFs computed earlier and needed by
      // later levels.
      add_sp_items_to_pathtarget(ntarget, level_srfs);
      for (let lc__state = for_each_cell_setup(context.level_input_vars, lnext(context.level_input_vars, lc2)); lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const input_vars: List = lc.ptr_value;
        add_sp_items_to_pathtarget(ntarget, input_vars);
      }
      for (let lc__state = for_each_cell_setup(context.level_input_srfs, lnext(context.level_input_srfs, lc3)); lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const input_srfs: List = lc.ptr_value;
        let lcx: ListCell = null;
        for (let lcx__state = { l: input_srfs, i: 0 } as ForEachState; lcx__state.l !== null && lcx__state.i < lcx__state.l.length ? (lcx = ListCell.at(lcx__state.l.elements, lcx__state.i), 1) : (lcx = null, 0); lcx__state.i++) {
          const item: split_pathtarget_item = lcx.ptr_value;
          if (list_member(prev_level_tlist, item.expr)) {
            add_sp_item_to_pathtarget(ntarget, item);
          }
        }
      }
      set_pathtarget_cost_width(root, ntarget);
    }
    // Add current target and does-it-compute-SRFs flag to output lists.
    targets[0] = lappend(targets[0], ntarget);
    targets_contain_srfs[0] = lappend_int(targets_contain_srfs[0], +(level_srfs !== null));
    // Remember this level's output for next pass
    prev_level_tlist = ntarget.exprs;
  }
}

/**
 * Recursively examine expressions for split_pathtarget_at_srfs.
 *
 * Note we make no effort here to prevent duplicate entries in the output
 * lists.  Duplicates will be gotten rid of later.
 */
export function split_pathtarget_walker(node: Node, context: split_pathtarget_context): boolean {
  let sanitized_node: Node = node;
  if (node === null) {
    return false;
  }
  // If we are crossing the grouping boundary (post-grouping target vs
  // pre-grouping input_target), we must ignore the grouping nulling bit to
  // correctly check if the subexpression is available in input_target. This
  // aligns with the matching logic in set_upper_references().
  if (context.is_grouping_target && context.root.parse.hasGroupRTE && context.root.parse.groupingSets !== null) {
    sanitized_node = remove_nulling_relids(node, bms_make_singleton(context.root.group_rtindex), null);
  }
  // A subexpression that matches an expression already computed in
  // input_target can be treated like a Var (which indeed it will be after
  // setrefs.c gets done with it), even if it's actually a SRF.  Record it
  // as being needed for the current expression, and ignore any
  // substructure.  (Note in particular that this preserves the identity of
  // any expressions that appear as sortgrouprefs in input_target.)
  if (list_member(context.input_target_exprs, sanitized_node)) {
    const item: split_pathtarget_item = new split_pathtarget_item();
    item.expr = node;
    item.sortgroupref = context.current_sgref;
    context.current_input_vars = lappend(context.current_input_vars, item);
    return false;
  }
  // Vars and Var-like constructs are expected to be gotten from the input,
  // too.  We assume that these constructs cannot contain any SRFs (if one
  // does, there will be an executor failure from a misplaced SRF).
  if (node.type === T_Var || node.type === T_PlaceHolderVar || node.type === T_Aggref || node.type === T_GroupingFunc || node.type === T_WindowFunc) {
    const item: split_pathtarget_item = new split_pathtarget_item();
    item.expr = node;
    item.sortgroupref = context.current_sgref;
    context.current_input_vars = lappend(context.current_input_vars, item);
    return false;
  }
  // If it's a SRF, recursively examine its inputs, determine its level, and
  // make appropriate entries in the output lists.
  if (node.type === T_FuncExpr && (node as any as FuncExpr).funcretset || node.type === T_OpExpr && (node as any as OpExpr).opretset) {
    const item: split_pathtarget_item = new split_pathtarget_item();
    const save_input_vars: List = context.current_input_vars;
    const save_input_srfs: List = context.current_input_srfs;
    const save_current_depth: number = context.current_depth;
    let srf_depth: number = 0;
    let lc: ListCell = null;
    item.expr = node;
    item.sortgroupref = context.current_sgref;
    context.current_input_vars = null;
    context.current_input_srfs = null;
    context.current_depth = 0;
    context.current_sgref = 0; // subexpressions are not sortgroup items
    expression_tree_walker_impl(node, split_pathtarget_walker as any, context);
    // Depth is one more than any SRF below it
    srf_depth = context.current_depth + 1;
    // If new record depth, initialize another level of output lists
    if (srf_depth >= list_length(context.level_srfs)) {
      context.level_srfs = lappend(context.level_srfs, null);
      context.level_input_vars = lappend(context.level_input_vars, null);
      context.level_input_srfs = lappend(context.level_input_srfs, null);
    }
    // Record this SRF as needing to be evaluated at appropriate level
    lc = list_nth_cell(context.level_srfs, srf_depth);
    lc.ptr_value = lappend(lc.ptr_value, item);
    // Record its inputs as being needed at the same level
    lc = list_nth_cell(context.level_input_vars, srf_depth);
    lc.ptr_value = list_concat(lc.ptr_value, context.current_input_vars);
    lc = list_nth_cell(context.level_input_srfs, srf_depth);
    lc.ptr_value = list_concat(lc.ptr_value, context.current_input_srfs);
    // Restore caller-level state and update it for presence of this SRF.
    // Notice we report the SRF itself as being needed for evaluation of
    // surrounding expression.
    context.current_input_vars = save_input_vars;
    context.current_input_srfs = lappend(save_input_srfs, item);
    context.current_depth = save_current_depth > srf_depth ? save_current_depth : srf_depth;
    // We're done here
    return false;
  }
  // Otherwise, the node is a scalar (non-set) expression, so recurse to
  // examine its inputs.
  context.current_sgref = 0; // subexpressions are not sortgroup items
  return expression_tree_walker_impl(node, split_pathtarget_walker as any, context);
}

/**
 * Add a split_pathtarget_item to the PathTarget, unless a matching item is
 * already present.  This is like add_new_column_to_pathtarget, but allows
 * for sortgrouprefs to be handled.  An item having zero sortgroupref can
 * be merged with one that has a sortgroupref, acquiring the latter's
 * sortgroupref.
 *
 * Note that we don't worry about possibly adding duplicate sortgrouprefs
 * to the PathTarget.  That would be bad, but it should be impossible unless
 * the target passed to split_pathtarget_at_srfs already had duplicates.
 * As long as it didn't, we can have at most one split_pathtarget_item with
 * any particular nonzero sortgroupref.
 */
export function add_sp_item_to_pathtarget(target: PathTarget, item: split_pathtarget_item): void {
  let lci: number = 0;
  let lc: ListCell = null;
  // Look for a pre-existing entry that is equal() and does not have a
  // conflicting sortgroupref already.
  lci = 0;
  for (let lc__state = { l: target.exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const node: Node = lc.ptr_value;
    const sgref: Index = target.sortgrouprefs ? target.sortgrouprefs[lci] : 0;
    if ((item.sortgroupref === sgref || item.sortgroupref === 0 || sgref === 0) && equal(item.expr, node)) {
      // Found a match.  Assign item's sortgroupref if it has one.
      if (item.sortgroupref) {
        if (target.sortgrouprefs === null) {
          target.sortgrouprefs = numbers(Uint32Array, list_length(target.exprs));
        }
        target.sortgrouprefs[lci] = item.sortgroupref;
      }
      return;
    }
    lci++;
  }
  // No match, so add item to PathTarget.  Copy the expr for safety.
  add_column_to_pathtarget(target, copyObjectImpl(item.expr), item.sortgroupref);
}

/** Apply add_sp_item_to_pathtarget to each element of list. */
export function add_sp_items_to_pathtarget(target: PathTarget, items: List): void {
  let lc: ListCell = null;
  for (let lc__state = { l: items, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const item: split_pathtarget_item = lc.ptr_value;
    add_sp_item_to_pathtarget(target, item);
  }
}

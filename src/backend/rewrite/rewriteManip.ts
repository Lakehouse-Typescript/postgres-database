// rewriteManip.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/rewrite/rewriteManip.c
import { bms_add_member, bms_copy, bms_del_member, bms_difference, bms_is_member, bms_next_member, bms_overlap, bms_union } from '../nodes/bitmapset.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend, list_concat } from '../nodes/list.ts';
import { make_and_qual } from '../nodes/makefuncs.ts';
import { expression_tree_mutator_impl, expression_tree_walker_impl, query_or_expression_tree_mutator_impl, query_or_expression_tree_walker_impl, query_tree_mutator_impl, query_tree_walker_impl, range_table_walker_impl } from '../nodes/nodeFuncs.ts';
import { coerce_null_to_domain } from '../parser/parse_coerce.ts';
import { expandRTE, get_tle_by_resno } from '../parser/parse_relation.ts';
import { get_typlenbyval } from '../utils/cache/lsyscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { RECORDOID } from '../../include/catalog/pg_type_d.ts';
import { CMD_INSERT, CMD_SELECT, CMD_UTILITY, T_Aggref, T_AppendRelInfo, T_BooleanTest, T_ConvertRowtypeExpr, T_CurrentOfExpr, T_GroupingFunc, T_JoinExpr, T_NotifyStmt, T_Param, T_PlaceHolderVar, T_PlanRowMark, T_Query, T_RangeTblEntry, T_RangeTblRef, T_ReturningExpr, T_RowExpr, T_SubLink, T_Var, T_WindowFunc } from '../../include/nodes/nodes.ts';
import { RTE_CTE, RTE_SUBQUERY } from '../../include/nodes/parsenodes.ts';
import { PlaceHolderVar } from '../../include/nodes/pathnodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { BooleanTest, COERCE_IMPLICIT_CAST, ConvertRowtypeExpr, INVALID_VAR, IS_NOT_TRUE, PARAM_MULTIEXPR, ReturningExpr, RowExpr, VAR_RETURNING_DEFAULT, VAR_RETURNING_OLD, Var } from '../../include/nodes/primnodes.ts';
import { REPLACEVARS_CHANGE_VARNO, REPLACEVARS_REPORT_ERROR, REPLACEVARS_SUBSTITUTE_NULL, replace_rte_variables_context } from '../../include/rewrite/rewriteManip.ts';
import { $, Arr, Layout, Struct, copyAs, elemAt, makeNode, sizeof } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import type { AttrMap } from '../../include/access/attmap.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { Query, RangeTblEntry, RowMarkClause } from '../../include/nodes/parsenodes.ts';
import type { AppendRelInfo } from '../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { PlanRowMark } from '../../include/nodes/plannodes.ts';
import type { Aggref, CurrentOfExpr, Expr, GroupingFunc, JoinExpr, Param, RangeTblRef, TargetEntry, VarReturningType, WindowFunc } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { ReplaceVarsNoMatchOption, replace_rte_variables_callback } from '../../include/rewrite/rewriteManip.ts';

export class contain_aggs_of_level_context extends Struct {
  sublevels_up: number = 0;
  $copy(s: any): void { this.sublevels_up = s.sublevels_up; }
  $clear(): void { this.sublevels_up = 0; }
  static at(p: contain_aggs_of_level_context, i: number): contain_aggs_of_level_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["sublevels_up", 0, "i32", 0]];
}

export class locate_agg_of_level_context extends Struct {
  agg_location: number = 0;
  sublevels_up: number = 0;
  $copy(s: any): void { this.agg_location = s.agg_location; this.sublevels_up = s.sublevels_up; }
  $clear(): void { this.agg_location = 0; this.sublevels_up = 0; }
  static at(p: locate_agg_of_level_context, i: number): locate_agg_of_level_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["agg_location", 0, "i32", 0], ["sublevels_up", 4, "i32", 0]];
}

export class locate_windowfunc_context extends Struct {
  win_location: number = 0;
  $copy(s: any): void { this.win_location = s.win_location; }
  $clear(): void { this.win_location = 0; }
  static at(p: locate_windowfunc_context, i: number): locate_windowfunc_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["win_location", 0, "i32", 0]];
}

export class add_nulling_relids_context extends Struct {
  target_relids: Bitmapset = null;
  added_relids: Bitmapset = null;
  sublevels_up: number = 0;
  $copy(s: any): void { this.target_relids = s.target_relids; this.added_relids = s.added_relids; this.sublevels_up = s.sublevels_up; }
  $clear(): void { this.target_relids = null; this.added_relids = null; this.sublevels_up = 0; }
  static at(p: add_nulling_relids_context, i: number): add_nulling_relids_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["target_relids", 0, "ptr", 0], ["added_relids", 8, "ptr", 0], ["sublevels_up", 16, "i32", 0]];
}

export class remove_nulling_relids_context extends Struct {
  removable_relids: Bitmapset = null;
  except_relids: Bitmapset = null;
  sublevels_up: number = 0;
  $copy(s: any): void { this.removable_relids = s.removable_relids; this.except_relids = s.except_relids; this.sublevels_up = s.sublevels_up; }
  $clear(): void { this.removable_relids = null; this.except_relids = null; this.sublevels_up = 0; }
  static at(p: remove_nulling_relids_context, i: number): remove_nulling_relids_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["removable_relids", 0, "ptr", 0], ["except_relids", 8, "ptr", 0], ["sublevels_up", 16, "i32", 0]];
}

export class OffsetVarNodes_context extends Struct {
  offset: number = 0;
  sublevels_up: number = 0;
  $copy(s: any): void { this.offset = s.offset; this.sublevels_up = s.sublevels_up; }
  $clear(): void { this.offset = 0; this.sublevels_up = 0; }
  static at(p: OffsetVarNodes_context, i: number): OffsetVarNodes_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["offset", 0, "i32", 0], ["sublevels_up", 4, "i32", 0]];
}

export class ChangeVarNodes_context extends Struct {
  rt_index: number = 0;
  new_index: number = 0;
  sublevels_up: number = 0;
  $copy(s: any): void { this.rt_index = s.rt_index; this.new_index = s.new_index; this.sublevels_up = s.sublevels_up; }
  $clear(): void { this.rt_index = 0; this.new_index = 0; this.sublevels_up = 0; }
  static at(p: ChangeVarNodes_context, i: number): ChangeVarNodes_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["rt_index", 0, "i32", 0], ["new_index", 4, "i32", 0], ["sublevels_up", 8, "i32", 0]];
}

export class IncrementVarSublevelsUp_context extends Struct {
  delta_sublevels_up: number = 0;
  min_sublevels_up: number = 0;
  $copy(s: any): void { this.delta_sublevels_up = s.delta_sublevels_up; this.min_sublevels_up = s.min_sublevels_up; }
  $clear(): void { this.delta_sublevels_up = 0; this.min_sublevels_up = 0; }
  static at(p: IncrementVarSublevelsUp_context, i: number): IncrementVarSublevelsUp_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["delta_sublevels_up", 0, "i32", 0], ["min_sublevels_up", 4, "i32", 0]];
}

export class SetVarReturningType_context extends Struct {
  result_relation: number = 0;
  sublevels_up: number = 0;
  returning_type: VarReturningType = 0;
  $copy(s: any): void { this.result_relation = s.result_relation; this.sublevels_up = s.sublevels_up; this.returning_type = s.returning_type; }
  $clear(): void { this.result_relation = 0; this.sublevels_up = 0; this.returning_type = 0; }
  static at(p: SetVarReturningType_context, i: number): SetVarReturningType_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["result_relation", 0, "i32", 0], ["sublevels_up", 4, "i32", 0], ["returning_type", 8, "e32", 0]];
}

export class rangeTableEntry_used_context extends Struct {
  rt_index: number = 0;
  sublevels_up: number = 0;
  $copy(s: any): void { this.rt_index = s.rt_index; this.sublevels_up = s.sublevels_up; }
  $clear(): void { this.rt_index = 0; this.sublevels_up = 0; }
  static at(p: rangeTableEntry_used_context, i: number): rangeTableEntry_used_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["rt_index", 0, "i32", 0], ["sublevels_up", 4, "i32", 0]];
}

export class map_variable_attnos_context extends Struct {
  /** RTE index to search for */
  target_varno: number = 0;
  /** (current) nesting depth */
  sublevels_up: number = 0;
  /** map array for user attnos */
  attno_map: AttrMap = null;
  /** change whole-row Vars to this type */
  to_rowtype: Oid = 0;
  /** output flag */
  found_whole_row: Arr<boolean> = null;
  $copy(s: any): void { this.target_varno = s.target_varno; this.sublevels_up = s.sublevels_up; this.attno_map = s.attno_map; this.to_rowtype = s.to_rowtype; this.found_whole_row = s.found_whole_row; }
  $clear(): void { this.target_varno = 0; this.sublevels_up = 0; this.attno_map = null; this.to_rowtype = 0; this.found_whole_row = null; }
  static at(p: map_variable_attnos_context, i: number): map_variable_attnos_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["target_varno", 0, "i32", 0], ["sublevels_up", 4, "i32", 0], ["attno_map", 8, "ptr", 0], ["to_rowtype", 16, "u32", 0], ["found_whole_row", 24, "ptr", 0]];
}

export class ReplaceVarsFromTargetList_context extends Struct {
  target_rte: RangeTblEntry = null;
  targetlist: List = null;
  result_relation: number = 0;
  nomatch_option: ReplaceVarsNoMatchOption = 0;
  nomatch_varno: number = 0;
  $copy(s: any): void { this.target_rte = s.target_rte; this.targetlist = s.targetlist; this.result_relation = s.result_relation; this.nomatch_option = s.nomatch_option; this.nomatch_varno = s.nomatch_varno; }
  $clear(): void { this.target_rte = null; this.targetlist = null; this.result_relation = 0; this.nomatch_option = 0; this.nomatch_varno = 0; }
  static at(p: ReplaceVarsFromTargetList_context, i: number): ReplaceVarsFromTargetList_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["target_rte", 0, "ptr", 0], ["targetlist", 8, "ptr", 0], ["result_relation", 16, "i32", 0], ["nomatch_option", 20, "e32", 0], ["nomatch_varno", 24, "i32", 0]];
}

/** For error reports. */
const $c = 'rewriteManip.c';

/**
 * contain_aggs_of_level -
 * Check if an expression contains an aggregate function call of a
 * specified query level.
 *
 * The objective of this routine is to detect whether there are aggregates
 * belonging to the given query level.  Aggregates belonging to subqueries
 * or outer queries do NOT cause a true result.  We must recurse into
 * subqueries to detect outer-reference aggregates that logically belong to
 * the specified query level.
 */
export function contain_aggs_of_level(node: Node, levelsup: number): boolean {
  const context = new contain_aggs_of_level_context();
  context.sublevels_up = levelsup;
  // Must be prepared to start with a Query or a bare expression tree; if
  // it's a Query, we don't want to increment sublevels_up.
  return query_or_expression_tree_walker_impl(node, contain_aggs_of_level_walker as any, context, 0);
}

export function contain_aggs_of_level_walker(node: Node, context: contain_aggs_of_level_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Aggref) {
    if ((node as any as Aggref).agglevelsup === context.sublevels_up >>> 0) {
      return true; // abort the tree traversal and return true
    }
    // else fall through to examine argument
  }
  if (node.type === T_GroupingFunc) {
    if ((node as any as GroupingFunc).agglevelsup === context.sublevels_up >>> 0) {
      return true;
    }
    // else fall through to examine argument
  }
  if (node.type === T_Query) {
    // Recurse into subselects
    let result: boolean = false;
    context.sublevels_up++;
    result = query_tree_walker_impl(node as any as Query, contain_aggs_of_level_walker as any, context, 0);
    context.sublevels_up--;
    return result;
  }
  return expression_tree_walker_impl(node, contain_aggs_of_level_walker as any, context);
}

/**
 * locate_agg_of_level -
 *   Find the parse location of any aggregate of the specified query level.
 *
 * Returns -1 if no such agg is in the querytree, or if they all have
 * unknown parse location.  (The former case is probably caller error,
 * but we don't bother to distinguish it from the latter case.)
 *
 * Note: it might seem appropriate to merge this functionality into
 * contain_aggs_of_level, but that would complicate that function's API.
 * Currently, the only uses of this function are for error reporting,
 * and so shaving cycles probably isn't very important.
 */
export function locate_agg_of_level(node: Node, levelsup: number): number {
  const context = new locate_agg_of_level_context();
  context.agg_location = -1; // in case we find nothing
  context.sublevels_up = levelsup;
  // Must be prepared to start with a Query or a bare expression tree; if
  // it's a Query, we don't want to increment sublevels_up.
  query_or_expression_tree_walker_impl(node, locate_agg_of_level_walker as any, context, 0);
  return context.agg_location;
}

export function locate_agg_of_level_walker(node: Node, context: locate_agg_of_level_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Aggref) {
    if ((node as any as Aggref).agglevelsup === context.sublevels_up >>> 0 && (node as any as Aggref).location >= 0) {
      context.agg_location = (node as any as Aggref).location;
      return true; // abort the tree traversal and return true
    }
    // else fall through to examine argument
  }
  if (node.type === T_GroupingFunc) {
    if ((node as any as GroupingFunc).agglevelsup === context.sublevels_up >>> 0 && (node as any as GroupingFunc).location >= 0) {
      context.agg_location = (node as any as GroupingFunc).location;
      return true; // abort the tree traversal and return true
    }
  }
  if (node.type === T_Query) {
    // Recurse into subselects
    let result: boolean = false;
    context.sublevels_up++;
    result = query_tree_walker_impl(node as any as Query, locate_agg_of_level_walker as any, context, 0);
    context.sublevels_up--;
    return result;
  }
  return expression_tree_walker_impl(node, locate_agg_of_level_walker as any, context);
}

/**
 * contain_windowfuncs -
 * Check if an expression contains a window function call of the
 * current query level.
 */
export function contain_windowfuncs(node: Node): boolean {
  // Must be prepared to start with a Query or a bare expression tree; if
  // it's a Query, we don't want to increment sublevels_up.
  return query_or_expression_tree_walker_impl(node, contain_windowfuncs_walker, null, 0);
}

export function contain_windowfuncs_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_WindowFunc) {
    return true; // abort the tree traversal and return true
  }
  // Mustn't recurse into subselects
  return expression_tree_walker_impl(node, contain_windowfuncs_walker, context);
}

/**
 * locate_windowfunc -
 *   Find the parse location of any windowfunc of the current query level.
 *
 * Returns -1 if no such windowfunc is in the querytree, or if they all have
 * unknown parse location.  (The former case is probably caller error,
 * but we don't bother to distinguish it from the latter case.)
 *
 * Note: it might seem appropriate to merge this functionality into
 * contain_windowfuncs, but that would complicate that function's API.
 * Currently, the only uses of this function are for error reporting,
 * and so shaving cycles probably isn't very important.
 */
export function locate_windowfunc(node: Node): number {
  const context = new locate_windowfunc_context();
  context.win_location = -1; // in case we find nothing
  // Must be prepared to start with a Query or a bare expression tree; if
  // it's a Query, we don't want to increment sublevels_up.
  query_or_expression_tree_walker_impl(node, locate_windowfunc_walker as any, context, 0);
  return context.win_location;
}

export function locate_windowfunc_walker(node: Node, context: locate_windowfunc_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_WindowFunc) {
    if ((node as any as WindowFunc).location >= 0) {
      context.win_location = (node as any as WindowFunc).location;
      return true; // abort the tree traversal and return true
    }
    // else fall through to examine argument
  }
  // Mustn't recurse into subselects
  return expression_tree_walker_impl(node, locate_windowfunc_walker as any, context);
}

/**
 * checkExprHasSubLink -
 * Check if an expression contains a SubLink.
 */
export function checkExprHasSubLink(node: Node): boolean {
  // If a Query is passed, examine it --- but we should not recurse into
  // sub-Queries that are in its rangetable or CTE list.
  return query_or_expression_tree_walker_impl(node, checkExprHasSubLink_walker, null, 0x3);
}

export function checkExprHasSubLink_walker(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_SubLink) {
    return true; // abort the tree traversal and return true
  }
  return expression_tree_walker_impl(node, checkExprHasSubLink_walker, context);
}

/**
 * Check for MULTIEXPR Param within expression tree
 *
 * We intentionally don't descend into SubLinks: only Params at the current
 * query level are of interest.
 */
export function contains_multiexpr_param(node: Node, context: any): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Param) {
    if ((node as any as Param).paramkind === PARAM_MULTIEXPR) {
      return true; // abort the tree traversal and return true
    }
    return false;
  }
  return expression_tree_walker_impl(node, contains_multiexpr_param, context);
}

/**
 * CombineRangeTables
 *     Adds the RTEs of 'src_rtable' into 'dst_rtable'
 *
 * This also adds the RTEPermissionInfos of 'src_perminfos' (belonging to the
 * RTEs in 'src_rtable') into *dst_perminfos and also updates perminfoindex of
 * the RTEs in 'src_rtable' to now point to the perminfos' indexes in
 * *dst_perminfos.
 *
 * Note that this changes both 'dst_rtable' and 'dst_perminfos' destructively,
 * so the caller should have better passed safe-to-modify copies.
 */
export function CombineRangeTables(dst_rtable: Arr<List>, dst_perminfos: Arr<List>, src_rtable: List, src_perminfos: List): void {
  let l: ListCell = null;
  const offset: number = list_length(dst_perminfos[0]);
  if (offset > 0) {
    for (let l__state = { l: src_rtable, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const rte: RangeTblEntry = l.ptr_value;
      if (rte.perminfoindex > 0) {
        rte.perminfoindex = (rte.perminfoindex + (offset >>> 0)) >>> 0;
      }
    }
  }
  dst_perminfos[0] = list_concat(dst_perminfos[0], src_perminfos);
  dst_rtable[0] = list_concat(dst_rtable[0], src_rtable);
}

/**
 * OffsetVarNodes - adjust Vars when appending one query's RT to another
 *
 * Find all Var nodes in the given tree with varlevelsup == sublevels_up,
 * and increment their varno fields (rangetable indexes) by 'offset'.
 * The varnosyn fields are adjusted similarly.  Also, adjust other nodes
 * that contain rangetable indexes, such as RangeTblRef and JoinExpr.
 *
 * NOTE: although this has the form of a walker, we cheat and modify the
 * nodes in-place.  The given expression tree should have been copied
 * earlier to ensure that no unwanted side-effects occur!
 */
export function OffsetVarNodes_walker(node: Node, context: OffsetVarNodes_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    if (var_.varlevelsup === context.sublevels_up >>> 0) {
      var_.varno += context.offset;
      var_.varnullingrels = offset_relid_set(var_.varnullingrels, context.offset);
      if (var_.varnosyn > 0) {
        var_.varnosyn = (var_.varnosyn + (context.offset >>> 0)) >>> 0;
      }
    }
    return false;
  }
  if (node.type === T_CurrentOfExpr) {
    const cexpr: CurrentOfExpr = node as any as CurrentOfExpr;
    if (context.sublevels_up === 0) {
      cexpr.cvarno = (cexpr.cvarno + (context.offset >>> 0)) >>> 0;
    }
    return false;
  }
  if (node.type === T_RangeTblRef) {
    const rtr: RangeTblRef = node as any as RangeTblRef;
    if (context.sublevels_up === 0) {
      rtr.rtindex += context.offset;
    }
    // the subquery itself is visited separately
    return false;
  }
  if (node.type === T_JoinExpr) {
    const j: JoinExpr = node as any as JoinExpr;
    if (j.rtindex !== 0 && context.sublevels_up === 0) {
      j.rtindex += context.offset;
    }
    // fall through to examine children
  }
  if (node.type === T_PlaceHolderVar) {
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    if (phv.phlevelsup === context.sublevels_up >>> 0) {
      phv.phrels = offset_relid_set(phv.phrels, context.offset);
      phv.phnullingrels = offset_relid_set(phv.phnullingrels, context.offset);
    }
    // fall through to examine children
  }
  if (node.type === T_AppendRelInfo) {
    const appinfo: AppendRelInfo = node as any as AppendRelInfo;
    if (context.sublevels_up === 0) {
      appinfo.parent_relid = (appinfo.parent_relid + (context.offset >>> 0)) >>> 0;
      appinfo.child_relid = (appinfo.child_relid + (context.offset >>> 0)) >>> 0;
    }
    // fall through to examine children
  }
  // Shouldn't need to handle other planner auxiliary nodes here
  if (node.type === T_Query) {
    // Recurse into subselects
    let result: boolean = false;
    context.sublevels_up++;
    result = query_tree_walker_impl(node as any as Query, OffsetVarNodes_walker as any, context, 0);
    context.sublevels_up--;
    return result;
  }
  return expression_tree_walker_impl(node, OffsetVarNodes_walker as any, context);
}

export function OffsetVarNodes(node: Node, offset: number, sublevels_up: number): void {
  const context = new OffsetVarNodes_context();
  context.offset = offset;
  context.sublevels_up = sublevels_up;
  // Must be prepared to start with a Query or a bare expression tree; if
  // it's a Query, go straight to query_tree_walker to make sure that
  // sublevels_up doesn't get incremented prematurely.
  if (node !== null && node.type === T_Query) {
    const qry: Query = node as any as Query;
    // If we are starting at a Query, and sublevels_up is zero, then we
    // must also fix rangetable indexes in the Query itself --- namely
    // resultRelation, mergeTargetRelation, exclRelIndex and rowMarks
    // entries.  sublevels_up cannot be zero when recursing into a
    // subquery, so there's no need to have the same logic inside
    // OffsetVarNodes_walker.
    if (sublevels_up === 0) {
      let l: ListCell = null;
      if (qry.resultRelation) {
        qry.resultRelation += offset;
      }
      if (qry.mergeTargetRelation) {
        qry.mergeTargetRelation += offset;
      }
      if (qry.onConflict !== null && qry.onConflict.exclRelIndex !== 0) {
        qry.onConflict.exclRelIndex += offset;
      }
      for (let l__state = { l: qry.rowMarks, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        const rc: RowMarkClause = l.ptr_value;
        rc.rti = (rc.rti + (offset >>> 0)) >>> 0;
      }
    }
    query_tree_walker_impl(qry, OffsetVarNodes_walker as any, context, 0);
  } else {
    OffsetVarNodes_walker(node, context);
  }
}

export function offset_relid_set(relids: Bitmapset, offset: number): Bitmapset {
  let result: Bitmapset = null;
  let rtindex: number = 0;
  rtindex = -1;
  while ((rtindex = bms_next_member(relids, rtindex)) >= 0) {
    result = bms_add_member(result, rtindex + offset);
  }
  return result;
}

/**
 * ChangeVarNodes - adjust Var nodes for a specific change of RT index
 *
 * Find all Var nodes in the given tree belonging to a specific relation
 * (identified by sublevels_up and rt_index), and change their varno fields
 * to 'new_index', and update varnosyn and varnullingrels fields similarly.
 * Also adjust other nodes that contain rangetable indexes, such as
 * RangeTblRef and JoinExpr.
 *
 * Also, new_index can be INVALID_VAR to indicate that we are deleting the
 * given relid from the tree.  In this case we expect to find rt_index only
 * in Relids fields (varnullingrels, phnullingrels, phrels), never in any
 * field that identifies a single relation.  The exception is varnosyn,
 * which may name an aliased join being removed; the join's RTE remains in
 * the rangetable, so we leave such syntactic references unchanged.
 *
 * NOTE: although this has the form of a walker, we cheat and modify the
 * nodes in-place.  The given expression tree should have been copied
 * earlier to ensure that no unwanted side-effects occur!
 */
export function ChangeVarNodes_walker(node: Node, context: ChangeVarNodes_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    if (var_.varlevelsup === context.sublevels_up >>> 0) {
      if (var_.varno === context.rt_index) {
        var_.varno = context.new_index;
      }
      var_.varnullingrels = adjust_relid_set(var_.varnullingrels, context.rt_index, context.new_index);
      // when deleting, leave syntactic refs to a removed join alone
      if (var_.varnosyn === context.rt_index >>> 0 && context.new_index !== INVALID_VAR) {
        var_.varnosyn = context.new_index >>> 0;
      }
    }
    return false;
  }
  if (node.type === T_CurrentOfExpr) {
    const cexpr: CurrentOfExpr = node as any as CurrentOfExpr;
    if (context.sublevels_up === 0 && cexpr.cvarno === context.rt_index >>> 0) {
      cexpr.cvarno = context.new_index >>> 0;
    }
    return false;
  }
  if (node.type === T_RangeTblRef) {
    const rtr: RangeTblRef = node as any as RangeTblRef;
    if (context.sublevels_up === 0 && rtr.rtindex === context.rt_index) {
      rtr.rtindex = context.new_index;
    }
    // the subquery itself is visited separately
    return false;
  }
  if (node.type === T_JoinExpr) {
    const j: JoinExpr = node as any as JoinExpr;
    if (context.sublevels_up === 0 && j.rtindex === context.rt_index) {
      j.rtindex = context.new_index;
    }
    // fall through to examine children
  }
  if (node.type === T_PlaceHolderVar) {
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    if (phv.phlevelsup === context.sublevels_up >>> 0) {
      phv.phrels = adjust_relid_set(phv.phrels, context.rt_index, context.new_index);
      phv.phnullingrels = adjust_relid_set(phv.phnullingrels, context.rt_index, context.new_index);
    }
    // fall through to examine children
  }
  if (node.type === T_PlanRowMark) {
    const rowmark: PlanRowMark = node as any as PlanRowMark;
    if (context.sublevels_up === 0) {
      if (rowmark.rti === context.rt_index >>> 0) {
        rowmark.rti = context.new_index >>> 0;
      }
      if (rowmark.prti === context.rt_index >>> 0) {
        rowmark.prti = context.new_index >>> 0;
      }
    }
    return false;
  }
  if (node.type === T_AppendRelInfo) {
    const appinfo: AppendRelInfo = node as any as AppendRelInfo;
    if (context.sublevels_up === 0) {
      if (appinfo.parent_relid === context.rt_index >>> 0) {
        appinfo.parent_relid = context.new_index >>> 0;
      }
      if (appinfo.child_relid === context.rt_index >>> 0) {
        appinfo.child_relid = context.new_index >>> 0;
      }
    }
    // fall through to examine children
  }
  // Shouldn't need to handle other planner auxiliary nodes here
  if (node.type === T_Query) {
    // Recurse into subselects
    let result: boolean = false;
    context.sublevels_up++;
    result = query_tree_walker_impl(node as any as Query, ChangeVarNodes_walker as any, context, 0);
    context.sublevels_up--;
    return result;
  }
  return expression_tree_walker_impl(node, ChangeVarNodes_walker as any, context);
}

export function ChangeVarNodes(node: Node, rt_index: number, new_index: number, sublevels_up: number): void {
  const context = new ChangeVarNodes_context();
  context.rt_index = rt_index;
  context.new_index = new_index;
  context.sublevels_up = sublevels_up;
  // Must be prepared to start with a Query or a bare expression tree; if
  // it's a Query, go straight to query_tree_walker to make sure that
  // sublevels_up doesn't get incremented prematurely.
  if (node !== null && node.type === T_Query) {
    const qry: Query = node as any as Query;
    // If we are starting at a Query, and sublevels_up is zero, then we
    // must also fix rangetable indexes in the Query itself --- namely
    // resultRelation, mergeTargetRelation, exclRelIndex  and rowMarks
    // entries.  sublevels_up cannot be zero when recursing into a
    // subquery, so there's no need to have the same logic inside
    // ChangeVarNodes_walker.
    if (sublevels_up === 0) {
      let l: ListCell = null;
      if (qry.resultRelation === rt_index) {
        qry.resultRelation = new_index;
      }
      if (qry.mergeTargetRelation === rt_index) {
        qry.mergeTargetRelation = new_index;
      }
      // this is unlikely to ever be used, but ...
      if (qry.onConflict !== null && qry.onConflict.exclRelIndex === rt_index) {
        qry.onConflict.exclRelIndex = new_index;
      }
      for (let l__state = { l: qry.rowMarks, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        const rc: RowMarkClause = l.ptr_value;
        if (rc.rti === rt_index >>> 0) {
          rc.rti = new_index >>> 0;
        }
      }
    }
    query_tree_walker_impl(qry, ChangeVarNodes_walker as any, context, 0);
  } else {
    ChangeVarNodes_walker(node, context);
  }
}

/**
 * adjust_relid_set - substitute newrelid for oldrelid in a Relid set
 *
 * Attempt to remove oldrelid from a Relid set (as long as it's not a special
 * varno).  If oldrelid was found and removed, insert newrelid into a Relid
 * set (as long as it's not a special varno).  Therefore, when oldrelid is
 * a special varno, this function does nothing.  When newrelid is a special
 * varno, this function behaves as delete.
 */
export function adjust_relid_set(relids: Bitmapset, oldrelid: number, newrelid: number): Bitmapset {
  if (!(oldrelid < 0) && bms_is_member(oldrelid, relids)) {
    // Ensure we have a modifiable copy
    relids = bms_copy(relids);
    // Remove old, add new
    relids = bms_del_member(relids, oldrelid);
    if (!(newrelid < 0)) {
      relids = bms_add_member(relids, newrelid);
    }
  }
  return relids;
}

/**
 * IncrementVarSublevelsUp - adjust Var nodes when pushing them down in tree
 *
 * Find all Var nodes in the given tree having varlevelsup >= min_sublevels_up,
 * and add delta_sublevels_up to their varlevelsup value.  This is needed when
 * an expression that's correct for some nesting level is inserted into a
 * subquery.  Ordinarily the initial call has min_sublevels_up == 0 so that
 * all Vars are affected.  The point of min_sublevels_up is that we can
 * increment it when we recurse into a sublink, so that local variables in
 * that sublink are not affected, only outer references to vars that belong
 * to the expression's original query level or parents thereof.
 *
 * Likewise for other nodes containing levelsup fields, such as Aggref.
 *
 * NOTE: although this has the form of a walker, we cheat and modify the
 * Var nodes in-place.  The given expression tree should have been copied
 * earlier to ensure that no unwanted side-effects occur!
 */
export function IncrementVarSublevelsUp_walker(node: Node, context: IncrementVarSublevelsUp_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    if (var_.varlevelsup >= context.min_sublevels_up >>> 0) {
      var_.varlevelsup = (var_.varlevelsup + (context.delta_sublevels_up >>> 0)) >>> 0;
    }
    return false; // done here
  }
  if (node.type === T_CurrentOfExpr) {
    // this should not happen
    if (context.min_sublevels_up === 0) {
      throw elog(21, $c, 836, 'IncrementVarSublevelsUp_walker')("cannot push down CurrentOfExpr");
    }
    return false;
  }
  if (node.type === T_Aggref) {
    const agg: Aggref = node as any as Aggref;
    if (agg.agglevelsup >= context.min_sublevels_up >>> 0) {
      agg.agglevelsup = (agg.agglevelsup + (context.delta_sublevels_up >>> 0)) >>> 0;
    }
    // fall through to recurse into argument
  }
  if (node.type === T_GroupingFunc) {
    const grp: GroupingFunc = node as any as GroupingFunc;
    if (grp.agglevelsup >= context.min_sublevels_up >>> 0) {
      grp.agglevelsup = (grp.agglevelsup + (context.delta_sublevels_up >>> 0)) >>> 0;
    }
    // fall through to recurse into argument
  }
  if (node.type === T_PlaceHolderVar) {
    const phv: PlaceHolderVar = node as any as PlaceHolderVar;
    if (phv.phlevelsup >= context.min_sublevels_up >>> 0) {
      phv.phlevelsup = (phv.phlevelsup + (context.delta_sublevels_up >>> 0)) >>> 0;
    }
    // fall through to recurse into argument
  }
  if (node.type === T_ReturningExpr) {
    const rexpr: ReturningExpr = node as any as ReturningExpr;
    if (rexpr.retlevelsup >= context.min_sublevels_up) {
      rexpr.retlevelsup += context.delta_sublevels_up;
    }
    // fall through to recurse into argument
  }
  if (node.type === T_RangeTblEntry) {
    const rte: RangeTblEntry = node as any as RangeTblEntry;
    if (rte.rtekind === RTE_CTE) {
      if (rte.ctelevelsup >= context.min_sublevels_up >>> 0) {
        rte.ctelevelsup = (rte.ctelevelsup + (context.delta_sublevels_up >>> 0)) >>> 0;
      }
    }
    return false; // allow range_table_walker to continue
  }
  if (node.type === T_Query) {
    // Recurse into subselects
    let result: boolean = false;
    context.min_sublevels_up++;
    result = query_tree_walker_impl(node as any as Query, IncrementVarSublevelsUp_walker as any, context, 0x10);
    context.min_sublevels_up--;
    return result;
  }
  return expression_tree_walker_impl(node, IncrementVarSublevelsUp_walker as any, context);
}

export function IncrementVarSublevelsUp(node: Node, delta_sublevels_up: number, min_sublevels_up: number): void {
  const context = new IncrementVarSublevelsUp_context();
  context.delta_sublevels_up = delta_sublevels_up;
  context.min_sublevels_up = min_sublevels_up;
  // Must be prepared to start with a Query or a bare expression tree; if
  // it's a Query, we don't want to increment sublevels_up.
  query_or_expression_tree_walker_impl(node, IncrementVarSublevelsUp_walker as any, context, 0x10);
}

/**
 * IncrementVarSublevelsUp_rtable -
 * Same as IncrementVarSublevelsUp, but to be invoked on a range table.
 */
export function IncrementVarSublevelsUp_rtable(rtable: List, delta_sublevels_up: number, min_sublevels_up: number): void {
  const context = new IncrementVarSublevelsUp_context();
  context.delta_sublevels_up = delta_sublevels_up;
  context.min_sublevels_up = min_sublevels_up;
  range_table_walker_impl(rtable, IncrementVarSublevelsUp_walker as any, context, 0x10);
}

/**
 * SetVarReturningType - adjust Var nodes for a specified varreturningtype.
 *
 * Find all Var nodes referring to the specified result relation in the given
 * expression and set their varreturningtype to the specified value.
 *
 * NOTE: although this has the form of a walker, we cheat and modify the
 * Var nodes in-place.  The given expression tree should have been copied
 * earlier to ensure that no unwanted side-effects occur!
 */
export function SetVarReturningType_walker(node: Node, context: SetVarReturningType_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    if (var_.varno === context.result_relation && var_.varlevelsup === context.sublevels_up >>> 0) {
      var_.varreturningtype = context.returning_type;
    }
    return false;
  }
  if (node.type === T_Query) {
    // Recurse into subselects
    let result: boolean = false;
    context.sublevels_up++;
    result = query_tree_walker_impl(node as any as Query, SetVarReturningType_walker as any, context, 0);
    context.sublevels_up--;
    return result;
  }
  return expression_tree_walker_impl(node, SetVarReturningType_walker as any, context);
}

export function SetVarReturningType(node: Node, result_relation: number, sublevels_up: number, returning_type: VarReturningType): void {
  const context = new SetVarReturningType_context();
  context.result_relation = result_relation;
  context.sublevels_up = sublevels_up;
  context.returning_type = returning_type;
  // Expect to start with an expression
  SetVarReturningType_walker(node, context);
}

/**
 * rangeTableEntry_used - detect whether an RTE is referenced somewhere
 * in var nodes or join or setOp trees of a query or expression.
 */
export function rangeTableEntry_used_walker(node: Node, context: rangeTableEntry_used_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    if (var_.varlevelsup === context.sublevels_up >>> 0 && (var_.varno === context.rt_index || bms_is_member(context.rt_index, var_.varnullingrels))) {
      return true;
    }
    return false;
  }
  if (node.type === T_CurrentOfExpr) {
    const cexpr: CurrentOfExpr = node as any as CurrentOfExpr;
    if (context.sublevels_up === 0 && cexpr.cvarno === context.rt_index >>> 0) {
      return true;
    }
    return false;
  }
  if (node.type === T_RangeTblRef) {
    const rtr: RangeTblRef = node as any as RangeTblRef;
    if (rtr.rtindex === context.rt_index && context.sublevels_up === 0) {
      return true;
    }
    // the subquery itself is visited separately
    return false;
  }
  if (node.type === T_JoinExpr) {
    const j: JoinExpr = node as any as JoinExpr;
    if (j.rtindex === context.rt_index && context.sublevels_up === 0) {
      return true;
    }
    // fall through to examine children
  }
  // Shouldn't need to handle planner auxiliary nodes here
  if (node.type === T_Query) {
    // Recurse into subselects
    let result: boolean = false;
    context.sublevels_up++;
    result = query_tree_walker_impl(node as any as Query, rangeTableEntry_used_walker as any, context, 0);
    context.sublevels_up--;
    return result;
  }
  return expression_tree_walker_impl(node, rangeTableEntry_used_walker as any, context);
}

export function rangeTableEntry_used(node: Node, rt_index: number, sublevels_up: number): boolean {
  const context = new rangeTableEntry_used_context();
  context.rt_index = rt_index;
  context.sublevels_up = sublevels_up;
  // Must be prepared to start with a Query or a bare expression tree; if
  // it's a Query, we don't want to increment sublevels_up.
  return query_or_expression_tree_walker_impl(node, rangeTableEntry_used_walker as any, context, 0);
}

/**
 * If the given Query is an INSERT ... SELECT construct, extract and
 * return the sub-Query node that represents the SELECT part.  Otherwise
 * return the given Query.
 *
 * If subquery_ptr is not NULL, then *subquery_ptr is set to the location
 * of the link to the SELECT subquery inside parsetree, or NULL if not an
 * INSERT ... SELECT.
 *
 * This is a hack needed because transformations on INSERT ... SELECTs that
 * appear in rule actions should be applied to the source SELECT, not to the
 * INSERT part.  Perhaps this can be cleaned up with redesigned querytrees.
 */
export function getInsertSelectQuery(parsetree: Query, subquery_ptr: Arr<Arr<Query>>): Query {
  let selectquery: Query = null;
  let selectrte: RangeTblEntry = null;
  let rtr: RangeTblRef = null;
  if (subquery_ptr) {
    subquery_ptr[0] = null;
  }
  if (parsetree === null) {
    return parsetree;
  }
  if (parsetree.commandType !== CMD_INSERT) {
    return parsetree;
  }
  // Currently, this is ONLY applied to rule-action queries, and so we
  // expect to find the OLD and NEW placeholder entries in the given query.
  // If they're not there, it must be an INSERT/SELECT in which they've been
  // pushed down to the SELECT.
  if (list_length(parsetree.rtable) >= 2 && strcmp(list_nth(parsetree.rtable, 0).eref.aliasname, $("old")) === 0 && strcmp(list_nth(parsetree.rtable, 1).eref.aliasname, $("new")) === 0) {
    return parsetree;
  }
  if (list_length(parsetree.jointree.fromlist) !== 1) {
    throw elog(21, $c, 1136, 'getInsertSelectQuery')("expected to find SELECT subquery");
  }
  rtr = list_nth_cell(parsetree.jointree.fromlist, 0).ptr_value;
  if ((rtr as any as Node).type !== T_RangeTblRef) {
    throw elog(21, $c, 1139, 'getInsertSelectQuery')("expected to find SELECT subquery");
  }
  selectrte = list_nth(parsetree.rtable, rtr.rtindex - 1);
  if (!(selectrte.rtekind === RTE_SUBQUERY && selectrte.subquery !== null && (selectrte.subquery as any as Node).type === T_Query && selectrte.subquery.commandType === CMD_SELECT)) {
    throw elog(21, $c, 1145, 'getInsertSelectQuery')("expected to find SELECT subquery");
  }
  selectquery = selectrte.subquery;
  if (list_length(selectquery.rtable) >= 2 && strcmp(list_nth(selectquery.rtable, 0).eref.aliasname, $("old")) === 0 && strcmp(list_nth(selectquery.rtable, 1).eref.aliasname, $("new")) === 0) {
    if (subquery_ptr) {
      subquery_ptr[0] = selectrte.subquery$;
    }
    return selectquery;
  }
  throw elog(21, $c, 1157, 'getInsertSelectQuery')("could not find rule placeholders");
  return null; // not reached
}

/** Add the given qualifier condition to the query's WHERE clause */
export function AddQual(parsetree: Query, qual: Node): void {
  let copy: Node = null;
  if (qual === null) {
    return;
  }
  if (parsetree.commandType === CMD_UTILITY) {
    // There's noplace to put the qual on a utility statement.
    //
    // If it's a NOTIFY, silently ignore the qual; this means that the
    // NOTIFY will execute, whether or not there are any qualifying rows.
    // While clearly wrong, this is much more useful than refusing to
    // execute the rule at all, and extra NOTIFY events are harmless for
    // typical uses of NOTIFY.
    //
    // If it isn't a NOTIFY, error out, since unconditional execution of
    // other utility stmts is unlikely to be wanted.  (This case is not
    // currently allowed anyway, but keep the test for safety.)
    if (parsetree.utilityStmt !== null && parsetree.utilityStmt.type === T_NotifyStmt) {
      return;
    } else {
      throw ereport(21, $c, 1191, 'AddQual')(errcode(1088), errmsg("conditional utility statements are not implemented"));
    }
  }
  if (parsetree.setOperations !== null) {
    // There's noplace to put the qual on a setop statement, either. (This
    // could be fixed, but right now the planner simply ignores any qual
    // condition on a setop query.)
    throw ereport(21, $c, 1203, 'AddQual')(errcode(1088), errmsg("conditional UNION/INTERSECT/EXCEPT statements are not implemented"));
  }
  // INTERSECT wants the original, but we need to copy - Jan
  copy = copyObjectImpl(qual);
  parsetree.jointree.quals = make_and_qual(parsetree.jointree.quals, copy);
  // We had better not have stuck an aggregate into the WHERE clause.
  // Make sure query is marked correctly if added qual has sublinks. Need
  // not search qual when query is already marked.
  if (!parsetree.hasSubLinks) {
    parsetree.hasSubLinks = checkExprHasSubLink(copy);
  }
}

/**
 * Invert the given clause and add it to the WHERE qualifications of the
 * given querytree.  Inversion means "x IS NOT TRUE", not just "NOT x",
 * else we will do the wrong thing when x evaluates to NULL.
 */
export function AddInvertedQual(parsetree: Query, qual: Node): void {
  let invqual: BooleanTest = null;
  if (qual === null) {
    return;
  }
  // Need not copy input qual, because AddQual will...
  invqual = makeNode(BooleanTest, T_BooleanTest);
  invqual.arg = qual as any as Expr;
  invqual.booltesttype = IS_NOT_TRUE;
  invqual.location = -1;
  AddQual(parsetree, invqual as any as Node);
}

/**
 * add_nulling_relids() finds Vars and PlaceHolderVars that belong to any
 * of the target_relids, and adds added_relids to their varnullingrels
 * and phnullingrels fields.  If target_relids is NULL, all level-zero
 * Vars and PHVs are modified.
 */
export function add_nulling_relids(node: Node, target_relids: Bitmapset, added_relids: Bitmapset): Node {
  const context = new add_nulling_relids_context();
  context.target_relids = target_relids;
  context.added_relids = added_relids;
  context.sublevels_up = 0;
  return query_or_expression_tree_mutator_impl(node, add_nulling_relids_mutator as any, context, 0);
}

export function add_nulling_relids_mutator(node: Node, context: add_nulling_relids_context): Node {
  if (node === null) {
    return null;
  }
  if (node.type === T_Var) {
    let var_: Var = node as any as Var;
    if (var_.varlevelsup === context.sublevels_up >>> 0 && (context.target_relids === null || bms_is_member(var_.varno, context.target_relids))) {
      const newnullingrels: Bitmapset = bms_union(var_.varnullingrels, context.added_relids);
      // Copy the Var ...
      var_ = copyObjectImpl(var_);
      // ... and replace the copy's varnullingrels field
      var_.varnullingrels = newnullingrels;
      return var_ as any as Node;
    }
    // Otherwise fall through to copy the Var normally
  } else if (node.type === T_PlaceHolderVar) {
    let phv: PlaceHolderVar = node as any as PlaceHolderVar;
    if (phv.phlevelsup === context.sublevels_up >>> 0 && (context.target_relids === null || bms_overlap(phv.phrels, context.target_relids))) {
      const newnullingrels: Bitmapset = bms_union(phv.phnullingrels, context.added_relids);
      // We don't modify the contents of the PHV's expression, only add
      // to phnullingrels.  This corresponds to assuming that the PHV
      // will be evaluated at the same level as before, then perhaps be
      // nulled as it bubbles up.  Hence, just flat-copy the node ...
      phv = makeNode(PlaceHolderVar, T_PlaceHolderVar);
      copyAs(phv, "obj", node, "obj", sizeof(PlaceHolderVar));
      // ... and replace the copy's phnullingrels field
      phv.phnullingrels = newnullingrels;
      return phv as any as Node;
    }
    // Otherwise fall through to copy the PlaceHolderVar normally
  } else if (node.type === T_Query) {
    // Recurse into RTE or sublink subquery
    let newnode: Query = null;
    context.sublevels_up++;
    newnode = query_tree_mutator_impl(node as any as Query, add_nulling_relids_mutator as any, context, 0);
    context.sublevels_up--;
    return newnode as any as Node;
  }
  return expression_tree_mutator_impl(node, add_nulling_relids_mutator as any, context);
}

/**
 * remove_nulling_relids() removes mentions of the specified RT index(es)
 * in Var.varnullingrels and PlaceHolderVar.phnullingrels fields within
 * the given expression, except in nodes belonging to rels listed in
 * except_relids.
 */
export function remove_nulling_relids(node: Node, removable_relids: Bitmapset, except_relids: Bitmapset): Node {
  const context = new remove_nulling_relids_context();
  context.removable_relids = removable_relids;
  context.except_relids = except_relids;
  context.sublevels_up = 0;
  return query_or_expression_tree_mutator_impl(node, remove_nulling_relids_mutator as any, context, 0);
}

export function remove_nulling_relids_mutator(node: Node, context: remove_nulling_relids_context): Node {
  if (node === null) {
    return null;
  }
  if (node.type === T_Var) {
    let var_: Var = node as any as Var;
    if (var_.varlevelsup === context.sublevels_up >>> 0 && !bms_is_member(var_.varno, context.except_relids) && bms_overlap(var_.varnullingrels, context.removable_relids)) {
      // Copy the Var ...
      var_ = copyObjectImpl(var_);
      // ... and replace the copy's varnullingrels field
      var_.varnullingrels = bms_difference(var_.varnullingrels, context.removable_relids);
      return var_ as any as Node;
    }
    // Otherwise fall through to copy the Var normally
  } else if (node.type === T_PlaceHolderVar) {
    let phv: PlaceHolderVar = node as any as PlaceHolderVar;
    if (phv.phlevelsup === context.sublevels_up >>> 0 && !bms_overlap(phv.phrels, context.except_relids)) {
      // Note: it might seem desirable to remove the PHV altogether if
      // phnullingrels goes to empty.  Currently we dare not do that
      // because we use PHVs in some cases to enforce separate identity
      // of subexpressions; see wrap_option usages in prepjointree.c.
      // Copy the PlaceHolderVar and mutate what's below ...
      phv = expression_tree_mutator_impl(node, remove_nulling_relids_mutator as any, context) as any as PlaceHolderVar;
      // ... and replace the copy's phnullingrels field
      phv.phnullingrels = bms_difference(phv.phnullingrels, context.removable_relids);
      // We must also update phrels, if it contains a removable RTI
      phv.phrels = bms_difference(phv.phrels, context.removable_relids);
      return phv as any as Node;
    }
    // Otherwise fall through to copy the PlaceHolderVar normally
  } else if (node.type === T_Query) {
    // Recurse into RTE or sublink subquery
    let newnode: Query = null;
    context.sublevels_up++;
    newnode = query_tree_mutator_impl(node as any as Query, remove_nulling_relids_mutator as any, context, 0);
    context.sublevels_up--;
    return newnode as any as Node;
  }
  return expression_tree_mutator_impl(node, remove_nulling_relids_mutator as any, context);
}

/**
 * replace_rte_variables() finds all Vars in an expression tree
 * that reference a particular RTE, and replaces them with substitute
 * expressions obtained from a caller-supplied callback function.
 *
 * When invoking replace_rte_variables on a portion of a Query, pass the
 * address of the containing Query's hasSubLinks field as outer_hasSubLinks.
 * Otherwise, pass NULL, but inserting a SubLink into a non-Query expression
 * will then cause an error.
 *
 * Note: the business with inserted_sublink is needed to update hasSubLinks
 * in subqueries when the replacement adds a subquery inside a subquery.
 * Messy, isn't it?  We do not need to do similar pushups for hasAggs,
 * because it isn't possible for this transformation to insert a level-zero
 * aggregate reference into a subquery --- it could only insert outer aggs.
 * Likewise for hasWindowFuncs.
 *
 * Note: usually, we'd not expose the mutator function or context struct
 * for a function like this.  We do so because callbacks often find it
 * convenient to recurse directly to the mutator on sub-expressions of
 * what they will return.
 */
export function replace_rte_variables(node: Node, target_varno: number, sublevels_up: number, callback: replace_rte_variables_callback, callback_arg: any, outer_hasSubLinks: Arr<boolean>): Node {
  let result: Node = null;
  const context = new replace_rte_variables_context();
  context.callback = callback;
  context.callback_arg = callback_arg;
  context.target_varno = target_varno;
  context.sublevels_up = sublevels_up;
  // We try to initialize inserted_sublink to true if there is no need to
  // detect new sublinks because the query already has some.
  if (node !== null && node.type === T_Query) {
    context.inserted_sublink = (node as any as Query).hasSubLinks;
  } else if (outer_hasSubLinks) {
    context.inserted_sublink = outer_hasSubLinks[0];
  } else {
    context.inserted_sublink = false;
  }
  // Must be prepared to start with a Query or a bare expression tree; if
  // it's a Query, we don't want to increment sublevels_up.
  result = query_or_expression_tree_mutator_impl(node, replace_rte_variables_mutator as any, context, 0);
  if (context.inserted_sublink) {
    if (result !== null && result.type === T_Query) {
      (result as any as Query).hasSubLinks = true;
    } else if (outer_hasSubLinks) {
      outer_hasSubLinks[0] = true;
    } else {
      throw elog(21, $c, 1493, 'replace_rte_variables')("replace_rte_variables inserted a SubLink, but has noplace to record it");
    }
  }
  return result;
}

export function replace_rte_variables_mutator(node: Node, context: replace_rte_variables_context): Node {
  if (node === null) {
    return null;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    if (var_.varno === context.target_varno && var_.varlevelsup === context.sublevels_up >>> 0) {
      // Found a matching variable, make the substitution
      let newnode: Node = null;
      newnode = context.callback(var_, context);
      // Detect if we are adding a sublink to query
      if (!context.inserted_sublink) {
        context.inserted_sublink = checkExprHasSubLink(newnode);
      }
      return newnode;
    }
    // otherwise fall through to copy the var normally
  } else if (node.type === T_Query) {
    // Recurse into RTE subquery or not-yet-planned sublink subquery
    let newnode: Query = null;
    let save_inserted_sublink: boolean = false;
    context.sublevels_up++;
    save_inserted_sublink = context.inserted_sublink;
    context.inserted_sublink = (node as any as Query).hasSubLinks;
    newnode = query_tree_mutator_impl(node as any as Query, replace_rte_variables_mutator as any, context, 0);
    newnode.hasSubLinks = (+newnode.hasSubLinks | +context.inserted_sublink) !== 0;
    context.inserted_sublink = save_inserted_sublink;
    context.sublevels_up--;
    return newnode as any as Node;
  }
  return expression_tree_mutator_impl(node, replace_rte_variables_mutator as any, context);
}

// map_variable_attnos() finds all user-column Vars in an expression tree
// that reference a particular RTE, and adjusts their varattnos according
// to the given mapping array (varattno n is replaced by attno_map[n-1]).
// Vars for system columns are not modified.
//
// A zero in the mapping array represents a dropped column, which should not
// appear in the expression.
//
// If the expression tree contains a whole-row Var for the target RTE,
// *found_whole_row is set to true.  In addition, if to_rowtype is
// not InvalidOid, we replace the Var with a Var of that vartype, inserting
// a ConvertRowtypeExpr to map back to the rowtype expected by the expression.
// (Therefore, to_rowtype had better be a child rowtype of the rowtype of the
// RTE we're changing references to.)  Callers that don't provide to_rowtype
// should report an error if *found_whole_row is true; we don't do that here
// because we don't know exactly what wording for the error message would
// be most appropriate.  The caller will be aware of the context.
//
// This could be built using replace_rte_variables and a callback function,
// but since we don't ever need to insert sublinks, replace_rte_variables is
// overly complicated.

// RTE index to search for

// (current) nesting depth

// map array for user attnos

// change whole-row Vars to this type

/** output flag */
export function map_variable_attnos_mutator(node: Node, context: map_variable_attnos_context): Node {
  if (node === null) {
    return null;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    if (var_.varno === context.target_varno && var_.varlevelsup === context.sublevels_up >>> 0) {
      // Found a matching variable, make the substitution
      const newvar: Var = new Var();
      const attno: number = var_.varattno;
      newvar.$set(var_); // initially copy all fields of the Var
      if (attno > 0) {
        // user-defined column, replace attno
        if (attno > context.attno_map.maplen || context.attno_map.attnums[attno - 1] === 0) {
          throw elog(21, $c, 1602, 'map_variable_attnos_mutator')("unexpected varattno %d in expression to be mapped", attno);
        }
        newvar.varattno = context.attno_map.attnums[attno - 1];
        // If the syntactic referent is same RTE, fix it too
        if (newvar.varnosyn === context.target_varno >>> 0) {
          newvar.varattnosyn = newvar.varattno;
        }
      } else if (attno === 0) {
        // whole-row variable, warn caller
        context.found_whole_row[0] = true;
        // If the caller expects us to convert the Var, do so.
        if (context.to_rowtype !== 0 && context.to_rowtype !== var_.vartype) {
          let r: ConvertRowtypeExpr = null;
          // This certainly won't work for a RECORD variable.
          // Var itself is changed to the requested type.
          newvar.vartype = context.to_rowtype;
          // Add a conversion node on top to convert back to the
          // original type expected by the expression.
          r = makeNode(ConvertRowtypeExpr, T_ConvertRowtypeExpr);
          r.arg = newvar;
          r.resulttype = var_.vartype;
          r.convertformat = COERCE_IMPLICIT_CAST;
          r.location = -1;
          return r as any as Node;
        }
      }
      return newvar as any as Node;
    }
    // otherwise fall through to copy the var normally
  } else if (node.type === T_ConvertRowtypeExpr) {
    const r: ConvertRowtypeExpr = node as any as ConvertRowtypeExpr;
    const var_: Var = r.arg as any as Var;
    // If this is coercing a whole-row Var that we need to convert, then
    // just convert the Var without adding an extra ConvertRowtypeExpr.
    // Effectively we're simplifying var::parenttype::grandparenttype into
    // just var::grandparenttype.  This avoids building stacks of CREs if
    // this function is applied repeatedly.
    if ((var_ as any as Node).type === T_Var && var_.varno === context.target_varno && var_.varlevelsup === context.sublevels_up >>> 0 && var_.varattno === 0 && context.to_rowtype !== 0 && context.to_rowtype !== var_.vartype) {
      let newnode: ConvertRowtypeExpr = null;
      const newvar: Var = new Var();
      // whole-row variable, warn caller
      context.found_whole_row[0] = true;
      newvar.$set(var_); // initially copy all fields of the Var
      // This certainly won't work for a RECORD variable.
      // Var itself is changed to the requested type.
      newvar.vartype = context.to_rowtype;
      newnode = new ConvertRowtypeExpr();
      newnode.$set(r); // initially copy all fields of the CRE
      newnode.arg = newvar;
      return newnode as any as Node;
    }
    // otherwise fall through to process the expression normally
  } else if (node.type === T_Query) {
    // Recurse into RTE subquery or not-yet-planned sublink subquery
    let newnode: Query = null;
    context.sublevels_up++;
    newnode = query_tree_mutator_impl(node as any as Query, map_variable_attnos_mutator as any, context, 0);
    context.sublevels_up--;
    return newnode as any as Node;
  }
  return expression_tree_mutator_impl(node, map_variable_attnos_mutator as any, context);
}

export function map_variable_attnos(node: Node, target_varno: number, sublevels_up: number, attno_map: AttrMap, to_rowtype: Oid, found_whole_row: Arr<boolean>): Node {
  const context = new map_variable_attnos_context();
  context.target_varno = target_varno;
  context.sublevels_up = sublevels_up;
  context.attno_map = attno_map;
  context.to_rowtype = to_rowtype;
  context.found_whole_row = found_whole_row;
  found_whole_row[0] = false;
  // Must be prepared to start with a Query or a bare expression tree; if
  // it's a Query, we don't want to increment sublevels_up.
  return query_or_expression_tree_mutator_impl(node, map_variable_attnos_mutator as any, context, 0);
}

/**
 * ReplaceVarsFromTargetList - replace Vars with items from a targetlist
 *
 * Vars matching target_varno and sublevels_up are replaced by the
 * entry with matching resno from targetlist, if there is one.
 *
 * If there is no matching resno for such a Var, the action depends on the
 * nomatch_option:
 * REPLACEVARS_REPORT_ERROR: throw an error
 * REPLACEVARS_CHANGE_VARNO: change Var's varno to nomatch_varno
 * REPLACEVARS_SUBSTITUTE_NULL: replace Var with a NULL Const of same type
 *
 * The caller must also provide target_rte, the RTE describing the target
 * relation.  This is needed to handle whole-row Vars referencing the target.
 * We expand such Vars into RowExpr constructs.
 *
 * In addition, for INSERT/UPDATE/DELETE/MERGE queries, the caller must
 * provide result_relation, the index of the result relation in the rewritten
 * query.  This is needed to handle OLD/NEW RETURNING list Vars referencing
 * target_varno.  When such Vars are expanded, their varreturningtype is
 * copied onto any replacement Vars referencing result_relation.  In addition,
 * if the replacement expression from the targetlist is not simply a Var
 * referencing result_relation, it is wrapped in a ReturningExpr node (causing
 * the executor to return NULL if the OLD/NEW row doesn't exist).
 *
 * Note that ReplaceVarFromTargetList always generates the replacement
 * expression with varlevelsup = 0.  The caller is responsible for adjusting
 * the varlevelsup if needed.  This simplifies the caller's life if it wants to
 * cache the replacement expressions.
 *
 * outer_hasSubLinks works the same as for replace_rte_variables().
 */
export function ReplaceVarsFromTargetList_callback(var_: Var, context: replace_rte_variables_context): Node {
  const rcon: ReplaceVarsFromTargetList_context = context.callback_arg;
  let newnode: Node = null;
  newnode = ReplaceVarFromTargetList(var_, rcon.target_rte, rcon.targetlist, rcon.result_relation, rcon.nomatch_option, rcon.nomatch_varno);
  // Must adjust varlevelsup if replaced Var is within a subquery
  if (var_.varlevelsup > 0) {
    IncrementVarSublevelsUp(newnode, var_.varlevelsup | 0, 0);
  }
  return newnode;
}

export function ReplaceVarFromTargetList(var_: Var, target_rte: RangeTblEntry, targetlist: List, result_relation: number, nomatch_option: ReplaceVarsNoMatchOption, nomatch_varno: number): Node {
  let tle: TargetEntry = null;
  if (var_.varattno === InvalidAttrNumber) {
    // Must expand whole-tuple reference into RowExpr
    let rowexpr: RowExpr = null;
    const colnames = [null] as Arr<List>;
    const fields = [null] as Arr<List>;
    let lc: ListCell = null;
    // If generating an expansion for a var of a named rowtype (ie, this
    // is a plain relation RTE), then we must include dummy items for
    // dropped columns.  If the var is RECORD (ie, this is a JOIN), then
    // omit dropped columns.  In the latter case, attach column names to
    // the RowExpr for use of the executor and ruleutils.c.
    //
    // In order to be able to cache the results, we always generate the
    // expansion with varlevelsup = 0.  The caller is responsible for
    // adjusting it if needed.
    //
    // The varreturningtype is copied onto each individual field Var, so
    // that it is handled correctly when we recurse.
    expandRTE(target_rte, var_.varno, 0, var_.varreturningtype, var_.location, var_.vartype !== RECORDOID, colnames, fields);
    // not varlevelsup
    rowexpr = makeNode(RowExpr, T_RowExpr);
    // the fields will be set below
    rowexpr.args = null;
    rowexpr.row_typeid = var_.vartype;
    rowexpr.row_format = COERCE_IMPLICIT_CAST;
    rowexpr.colnames = var_.vartype === RECORDOID ? colnames[0] : null;
    rowexpr.location = var_.location;
    // Adjust the generated per-field Vars...
    for (let lc__state = { l: fields[0], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      let field: Node = lc.ptr_value;
      if (field !== null && field.type === T_Var) {
        field = ReplaceVarFromTargetList(field as any as Var, target_rte, targetlist, result_relation, nomatch_option, nomatch_varno);
      }
      rowexpr.args = lappend(rowexpr.args, field);
    }
    // Wrap it in a ReturningExpr, if needed, per comments above
    if (var_.varreturningtype !== VAR_RETURNING_DEFAULT) {
      const rexpr: ReturningExpr = makeNode(ReturningExpr, T_ReturningExpr);
      rexpr.retlevelsup = 0;
      rexpr.retold = var_.varreturningtype === VAR_RETURNING_OLD;
      rexpr.retexpr = rowexpr;
      return rexpr as any as Node;
    }
    return rowexpr as any as Node;
  }
  // Normal case referencing one targetlist element
  tle = get_tle_by_resno(targetlist, var_.varattno);
  if (tle === null || tle.resjunk) {
    // Failed to find column in targetlist
    switch (nomatch_option) {
      case REPLACEVARS_REPORT_ERROR:
        // fall through, throw error below
        break;
      case REPLACEVARS_CHANGE_VARNO:
        {
          const newvar: Var = copyObjectImpl(var_);
          newvar.varno = nomatch_varno;
          newvar.varlevelsup = 0;
          // we leave the syntactic referent alone
          return newvar as any as Node;
        }
      case REPLACEVARS_SUBSTITUTE_NULL:
        {
          // If Var is of domain type, we must add a CoerceToDomain
          // node, in case there is a NOT NULL domain constraint.
          const vartyplen = [0];
          const vartypbyval = [false];
          get_typlenbyval(var_.vartype, vartyplen, vartypbyval);
          return coerce_null_to_domain(var_.vartype, var_.vartypmod, var_.varcollid, vartyplen[0], vartypbyval[0]);
        }
    }
    throw elog(21, $c, 1903, 'ReplaceVarFromTargetList')("could not find replacement targetlist entry for attno %d", var_.varattno);
    return null; // keep compiler quiet
  } else {
    // Make a copy of the tlist item to return
    let newnode: Expr = copyObjectImpl(tle.expr);
    // Check to see if the tlist item contains a PARAM_MULTIEXPR Param,
    // and throw error if so.  This case could only happen when expanding
    // an ON UPDATE rule's NEW variable and the referenced tlist item in
    // the original UPDATE command is part of a multiple assignment. There
    // seems no practical way to handle such cases without multiple
    // evaluation of the multiple assignment's sub-select, which would
    // create semantic oddities that users of rules would probably prefer
    // not to cope with.  So treat it as an unimplemented feature.
    if (contains_multiexpr_param(newnode as any as Node, null)) {
      throw ereport(21, $c, 1923, 'ReplaceVarFromTargetList')(errcode(1088), errmsg("NEW variables in ON UPDATE rules cannot reference columns that are part of a multiple assignment in the subject UPDATE command"));
    }
    // Handle any OLD/NEW RETURNING list Vars
    if (var_.varreturningtype !== VAR_RETURNING_DEFAULT) {
      // Copy varreturningtype onto any Vars in the tlist item that
      // refer to result_relation (which had better be non-zero).
      if (result_relation === 0) {
        throw elog(21, $c, 1935, 'ReplaceVarFromTargetList')("variable returning old/new found outside RETURNING list");
      }
      SetVarReturningType(newnode as any as Node, result_relation, 0, var_.varreturningtype);
      // Wrap it in a ReturningExpr, if needed, per comments above
      if ((newnode as any as Node).type !== T_Var || (newnode as any as Var).varno !== result_relation || (newnode as any as Var).varlevelsup !== 0) {
        const rexpr: ReturningExpr = makeNode(ReturningExpr, T_ReturningExpr);
        rexpr.retlevelsup = 0;
        rexpr.retold = var_.varreturningtype === VAR_RETURNING_OLD;
        rexpr.retexpr = newnode;
        newnode = rexpr;
      }
    }
    return newnode as any as Node;
  }
}

export function ReplaceVarsFromTargetList(node: Node, target_varno: number, sublevels_up: number, target_rte: RangeTblEntry, targetlist: List, result_relation: number, nomatch_option: ReplaceVarsNoMatchOption, nomatch_varno: number, outer_hasSubLinks: Arr<boolean>): Node {
  const context = new ReplaceVarsFromTargetList_context();
  context.target_rte = target_rte;
  context.targetlist = targetlist;
  context.result_relation = result_relation;
  context.nomatch_option = nomatch_option;
  context.nomatch_varno = nomatch_varno;
  return replace_rte_variables(node, target_varno, sublevels_up, ReplaceVarsFromTargetList_callback, context, outer_hasSubLinks);
}

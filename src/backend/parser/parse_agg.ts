// parse_agg.c
//   handle aggregates and window functions in parser
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/parser/parse_agg.c
import { check_functional_grouping } from '../catalog/pg_constraint.ts';
import { bms_add_member } from '../nodes/bitmapset.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { equal } from '../nodes/equalfuncs.ts';
import { lappend, lappend_int, lappend_oid, list_concat, list_copy_tail, list_delete_nth_cell, list_int_cmp, list_intersection_int, list_make1_impl, list_make2_impl, list_member_int, list_sort, list_truncate, list_union_int } from '../nodes/list.ts';
import { makeFuncExpr, makeTargetEntry, makeVar } from '../nodes/makefuncs.ts';
import { exprLocation, exprType, expression_tree_mutator_impl, expression_tree_walker_impl, query_tree_mutator_impl, query_tree_walker_impl } from '../nodes/nodeFuncs.ts';
import { get_sortgroupclause_expr, get_sortgroupclause_tle } from '../optimizer/util/tlist.ts';
import { flatten_join_alias_for_parser, locate_var_of_level } from '../optimizer/util/var.ts';
import { addTargetToSortList, transformDistinctClause, transformSortClause } from './parse_clause.ts';
import { enforce_generic_type_consistency } from './parse_coerce.ts';
import { ParseExprKindName, transformExpr } from './parse_expr.ts';
import { parser_errposition } from './parse_node.ts';
import { addRangeTableEntryForGroup, get_rte_attribute_name } from './parse_relation.ts';
import { IncrementVarSublevelsUp, contain_windowfuncs, locate_agg_of_level, locate_windowfunc } from '../rewrite/rewriteManip.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { get_func_signature } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg, errmsg_internal, errmsg_plural } from '../utils/error/elog.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { FormData_pg_type } from '../../include/catalog/pg_type.ts';
import { BYTEAOID, INTERNALOID, RECORDOID } from '../../include/catalog/pg_type_d.ts';
import { TYPEOID } from '../../include/catalog/syscache_ids.ts';
import { pg_cmp_s32 } from '../../include/common/int.inline.ts';
import { T_Aggref, T_Const, T_FuncExpr, T_GroupingFunc, T_List, T_OpExpr, T_Param, T_Query, T_RangeTblEntry, T_Var, T_WindowFunc } from '../../include/nodes/nodes.ts';
import { GROUPING_SET_CUBE, GROUPING_SET_EMPTY, GROUPING_SET_ROLLUP, GROUPING_SET_SETS, GROUPING_SET_SIMPLE, RTE_CTE, RTE_JOIN, RTE_RELATION } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { for_each_from_setup, list_length, list_make_ptr_cell, list_nth, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { COERCE_EXPLICIT_CALL, GroupingFunc, PARAM_EXEC, Param } from '../../include/nodes/primnodes.ts';
import { EXPR_KIND_ALTER_COL_TRANSFORM, EXPR_KIND_CALL_ARGUMENT, EXPR_KIND_CHECK_CONSTRAINT, EXPR_KIND_COLUMN_DEFAULT, EXPR_KIND_COPY_WHERE, EXPR_KIND_CYCLE_MARK, EXPR_KIND_DISTINCT_ON, EXPR_KIND_DOMAIN_CHECK, EXPR_KIND_EXECUTE_PARAMETER, EXPR_KIND_FILTER, EXPR_KIND_FROM_FUNCTION, EXPR_KIND_FROM_SUBSELECT, EXPR_KIND_FUNCTION_DEFAULT, EXPR_KIND_GENERATED_COLUMN, EXPR_KIND_GROUP_BY, EXPR_KIND_HAVING, EXPR_KIND_INDEX_EXPRESSION, EXPR_KIND_INDEX_PREDICATE, EXPR_KIND_INSERT_TARGET, EXPR_KIND_JOIN_ON, EXPR_KIND_JOIN_USING, EXPR_KIND_LIMIT, EXPR_KIND_MERGE_RETURNING, EXPR_KIND_MERGE_WHEN, EXPR_KIND_NONE, EXPR_KIND_OFFSET, EXPR_KIND_ORDER_BY, EXPR_KIND_OTHER, EXPR_KIND_PARTITION_BOUND, EXPR_KIND_PARTITION_EXPRESSION, EXPR_KIND_POLICY, EXPR_KIND_RETURNING, EXPR_KIND_SELECT_TARGET, EXPR_KIND_STATS_EXPRESSION, EXPR_KIND_TRIGGER_WHEN, EXPR_KIND_UPDATE_SOURCE, EXPR_KIND_UPDATE_TARGET, EXPR_KIND_VALUES, EXPR_KIND_VALUES_SINGLE, EXPR_KIND_WHERE, EXPR_KIND_WINDOW_FRAME_GROUPS, EXPR_KIND_WINDOW_FRAME_RANGE, EXPR_KIND_WINDOW_FRAME_ROWS, EXPR_KIND_WINDOW_ORDER, EXPR_KIND_WINDOW_PARTITION, ParseNamespaceColumn } from '../../include/parser/parse_node.ts';
import { FUNC_MAX_ARGS } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { $, Arr, Layout, Ptr, Struct, elemAt, makeNode } from '../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { Index } from '../../include/c.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { GroupingSet, Query, RangeTblEntry, SortBy, SortGroupClause, WindowDef } from '../../include/nodes/parsenodes.ts';
import type { ForBothState, ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Aggref, Expr, FuncExpr, OpExpr, TargetEntry, Var, WindowFunc } from '../../include/nodes/primnodes.ts';
import type { ParseNamespaceItem, ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';

export class check_agg_arguments_context extends Struct {
  pstate: ParseState = null;
  min_varlevel: number = 0;
  min_agglevel: number = 0;
  min_ctelevel: number = 0;
  min_cte: RangeTblEntry = null;
  sublevels_up: number = 0;
  $copy(s: any): void { this.pstate = s.pstate; this.min_varlevel = s.min_varlevel; this.min_agglevel = s.min_agglevel; this.min_ctelevel = s.min_ctelevel; this.min_cte = s.min_cte; this.sublevels_up = s.sublevels_up; }
  $clear(): void { this.pstate = null; this.min_varlevel = 0; this.min_agglevel = 0; this.min_ctelevel = 0; this.min_cte = null; this.sublevels_up = 0; }
  static at(p: check_agg_arguments_context, i: number): check_agg_arguments_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["pstate", 0, "ptr", 0], ["min_varlevel", 8, "i32", 0], ["min_agglevel", 12, "i32", 0], ["min_ctelevel", 16, "i32", 0], ["min_cte", 24, "ptr", 0], ["sublevels_up", 32, "i32", 0]];
}

export class substitute_grouped_columns_context extends Struct {
  pstate: ParseState = null;
  qry: Query = null;
  hasJoinRTEs: boolean = false;
  /** list of TargetEntry */
  groupClauses: List = null;
  /** list of Vars */
  groupClauseCommonVars: List = null;
  /** list of lists of TargetEntry */
  groupClauseSubLevels: List = null;
  /** integer list of sortgrouprefs */
  gset_common: List = null;
  have_non_var_grouping: boolean = false;
  func_grouped_rels: Arr<List> = null;
  sublevels_up: number = 0;
  in_agg_direct_args: boolean = false;
  $copy(s: any): void { this.pstate = s.pstate; this.qry = s.qry; this.hasJoinRTEs = s.hasJoinRTEs; this.groupClauses = s.groupClauses; this.groupClauseCommonVars = s.groupClauseCommonVars; this.groupClauseSubLevels = s.groupClauseSubLevels; this.gset_common = s.gset_common; this.have_non_var_grouping = s.have_non_var_grouping; this.func_grouped_rels = s.func_grouped_rels; this.sublevels_up = s.sublevels_up; this.in_agg_direct_args = s.in_agg_direct_args; }
  $clear(): void { this.pstate = null; this.qry = null; this.hasJoinRTEs = false; this.groupClauses = null; this.groupClauseCommonVars = null; this.groupClauseSubLevels = null; this.gset_common = null; this.have_non_var_grouping = false; this.func_grouped_rels = null; this.sublevels_up = 0; this.in_agg_direct_args = false; }
  static at(p: substitute_grouped_columns_context, i: number): substitute_grouped_columns_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["pstate", 0, "ptr", 0], ["qry", 8, "ptr", 0], ["hasJoinRTEs", 16, "bool", 0], ["groupClauses", 24, "ptr", 0], ["groupClauseCommonVars", 32, "ptr", 0], ["groupClauseSubLevels", 40, "ptr", 0], ["gset_common", 48, "ptr", 0], ["have_non_var_grouping", 56, "bool", 0], ["func_grouped_rels", 64, "ptr", 0], ["sublevels_up", 72, "i32", 0], ["in_agg_direct_args", 76, "bool", 0]];
}

/** For error reports. */
const $c = 'parse_agg.c';

// list of TargetEntry

// list of Vars

// list of lists of TargetEntry

// integer list of sortgrouprefs

/**
 * transformAggregateCall -
 *   Finish initial transformation of an aggregate call
 *
 * parse_func.c has recognized the function as an aggregate, and has set up
 * all the fields of the Aggref except aggargtypes, aggdirectargs, args,
 * aggorder, aggdistinct and agglevelsup.  The passed-in args list has been
 * through standard expression transformation and type coercion to match the
 * agg's declared arg types, while the passed-in aggorder list hasn't been
 * transformed at all.
 *
 * Here we separate the args list into direct and aggregated args, storing the
 * former in agg->aggdirectargs and the latter in agg->args.  The regular
 * args, but not the direct args, are converted into a targetlist by inserting
 * TargetEntry nodes.  We then transform the aggorder and agg_distinct
 * specifications to produce lists of SortGroupClause nodes for agg->aggorder
 * and agg->aggdistinct.  (For a regular aggregate, this might result in
 * adding resjunk expressions to the targetlist; but for ordered-set
 * aggregates the aggorder list will always be one-to-one with the aggregated
 * args.)
 *
 * We must also determine which query level the aggregate actually belongs to,
 * set agglevelsup accordingly, and mark p_hasAggs true in the corresponding
 * pstate level.
 */
export function transformAggregateCall(pstate: ParseState, agg: Aggref, args: List, aggorder: List, agg_distinct: boolean): void {
  let argtypes: List = null;
  const tlist = [null] as Arr<List>;
  let torder: List = null;
  let tdistinct: List = null;
  let attno: AttrNumber = 1;
  let save_next_resno: number = 0;
  let lc: ListCell = null;
  if (agg.aggkind !== 110 /* 'n' */) {
    // For an ordered-set agg, the args list includes direct args and
    // aggregated args; we must split them apart.
    const numDirectArgs: number = list_length(args) - list_length(aggorder);
    let aargs: List = null;
    let lc2: ListCell = null;
    aargs = list_copy_tail(args, numDirectArgs);
    agg.aggdirectargs = list_truncate(args, numDirectArgs);
    // Build a tlist from the aggregated args, and make a sortlist entry
    // for each one.  Note that the expressions in the SortBy nodes are
    // ignored (they are the raw versions of the transformed args); we are
    // just looking at the sort information in the SortBy nodes.
    for (let lc__state = { l1: aargs, l2: aggorder, i: 0 } as ForBothState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, lc2 = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, lc !== null && lc2 !== null); lc__state.i++) {
      const arg: Expr = lc.ptr_value;
      const sortby: SortBy = lc2.ptr_value;
      let tle: TargetEntry = null;
      // We don't bother to assign column names to the entries
      tle = makeTargetEntry(arg, attno++, null, false);
      tlist[0] = lappend(tlist[0], tle);
      torder = addTargetToSortList(pstate, tle, torder, tlist[0], sortby);
    }
    // Never any DISTINCT in an ordered-set agg
  } else {
    // Regular aggregate, so it has no direct args
    agg.aggdirectargs = null;
    // Transform the plain list of Exprs into a targetlist.
    for (let lc__state = { l: args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const arg: Expr = lc.ptr_value;
      let tle: TargetEntry = null;
      // We don't bother to assign column names to the entries
      tle = makeTargetEntry(arg, attno++, null, false);
      tlist[0] = lappend(tlist[0], tle);
    }
    // If we have an ORDER BY, transform it.  This will add columns to the
    // tlist if they appear in ORDER BY but weren't already in the arg
    // list.  They will be marked resjunk = true so we can tell them apart
    // from regular aggregate arguments later.
    //
    // We need to mess with p_next_resno since it will be used to number
    // any new targetlist entries.
    save_next_resno = pstate.p_next_resno;
    pstate.p_next_resno = attno;
    torder = transformSortClause(pstate, aggorder, tlist, EXPR_KIND_ORDER_BY, true); // force SQL99 rules
    // If we have DISTINCT, transform that to produce a distinctList.
    if (agg_distinct) {
      tdistinct = transformDistinctClause(pstate, tlist, torder, true);
      // Remove this check if executor support for hashed distinct for
      // aggregates is ever added.
      for (let lc__state = { l: tdistinct, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const sortcl: SortGroupClause = lc.ptr_value;
        if (sortcl.sortop === 0) {
          const expr: Node = get_sortgroupclause_expr(sortcl, tlist[0]);
          throw ereport(21, $c, 217, 'transformAggregateCall')(errcode(52461700), errmsg("could not identify an ordering operator for type %s", format_type_be(exprType(expr))), errdetail("Aggregates with DISTINCT must be able to sort their inputs."), parser_errposition(pstate, exprLocation(expr)));
        }
      }
    }
    pstate.p_next_resno = save_next_resno;
  }
  // Update the Aggref with the transformation results
  agg.args = tlist[0];
  agg.aggorder = torder;
  agg.aggdistinct = tdistinct;
  // Now build the aggargtypes list with the type OIDs of the direct and
  // aggregated args, ignoring any resjunk entries that might have been
  // added by ORDER BY/DISTINCT processing.  We can't do this earlier
  // because said processing can modify some args' data types, in particular
  // by resolving previously-unresolved "unknown" literals.
  for (let lc__state = { l: agg.aggdirectargs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const arg: Expr = lc.ptr_value;
    argtypes = lappend_oid(argtypes, exprType(arg as any as Node));
  }
  for (let lc__state = { l: tlist[0], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tle: TargetEntry = lc.ptr_value;
    if (tle.resjunk) {
      continue;
    }
    // ignore junk
    argtypes = lappend_oid(argtypes, exprType(tle.expr as any as Node));
  }
  agg.aggargtypes = argtypes;
  check_agglevels_and_constraints(pstate, agg as any as Node);
}

/**
 * transformGroupingFunc
 *   Transform a GROUPING expression
 *
 * GROUPING() behaves very like an aggregate.  Processing of levels and nesting
 * is done as for aggregates.  We set p_hasAggs for these expressions too.
 */
export function transformGroupingFunc(pstate: ParseState, p: GroupingFunc): Node {
  let lc: ListCell = null;
  const args: List = p.args;
  let result_list: List = null;
  const result: GroupingFunc = makeNode(GroupingFunc, T_GroupingFunc);
  if (list_length(args) > 31) {
    throw ereport(21, $c, 277, 'transformGroupingFunc')(errcode(50856197), errmsg("GROUPING must have fewer than 32 arguments"), parser_errposition(pstate, p.location));
  }
  for (let lc__state = { l: args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let current_result: Node = null;
    current_result = transformExpr(pstate, lc.ptr_value, pstate.p_expr_kind);
    // acceptability of expressions is checked later
    result_list = lappend(result_list, current_result);
  }
  result.args = result_list;
  result.location = p.location;
  check_agglevels_and_constraints(pstate, result as any as Node);
  return result as any as Node;
}

/**
 * Aggregate functions and grouping operations (which are combined in the spec
 * as <set function specification>) are very similar with regard to level and
 * nesting restrictions (though we allow a lot more things than the spec does).
 * Centralise those restrictions here.
 */
export function check_agglevels_and_constraints(pstate: ParseState, expr: Node): void {
  let directargs: List = null;
  let args: List = null;
  let filter: Expr = null;
  let min_varlevel: number = 0;
  let location: number = -1;
  let p_levelsup: Arr<Index> = null;
  let err: Ptr = null;
  let errkind: boolean = false;
  const isAgg: boolean = expr.type === T_Aggref;
  if (isAgg) {
    const agg: Aggref = expr as any as Aggref;
    directargs = agg.aggdirectargs;
    args = agg.args;
    filter = agg.aggfilter;
    location = agg.location;
    p_levelsup = agg.agglevelsup$;
  } else {
    const grp: GroupingFunc = expr as any as GroupingFunc;
    args = grp.args;
    location = grp.location;
    p_levelsup = grp.agglevelsup$;
  }
  // Check the arguments to compute the aggregate's level and detect
  // improper nesting.
  min_varlevel = check_agg_arguments(pstate, directargs, args, filter, location);
  p_levelsup[0] = min_varlevel >>> 0;
  // Mark the correct pstate level as having aggregates
  while (min_varlevel-- > 0) {
    pstate = pstate.parentParseState;
  }
  pstate.p_hasAggs = true;
  // Check to see if the aggregate function is in an invalid place within
  // its aggregation query.
  //
  // For brevity we support two schemes for reporting an error here: set
  // "err" to a custom message, or set "errkind" true if the error context
  // is sufficiently identified by what ParseExprKindName will return, *and*
  // what it will return is just a SQL keyword.  (Otherwise, use a custom
  // message to avoid creating translation problems.)
  err = null;
  errkind = false;
  switch (pstate.p_expr_kind) {
    case EXPR_KIND_NONE: // can't happen
      break;
    case EXPR_KIND_OTHER:
      // Accept aggregate/grouping here; caller must throw error if
      // wanted
      break;
    case EXPR_KIND_JOIN_ON:
    case EXPR_KIND_JOIN_USING:
      if (isAgg) {
        err = $("aggregate functions are not allowed in JOIN conditions");
      } else {
        err = $("grouping operations are not allowed in JOIN conditions");
      }
      break;
    case EXPR_KIND_FROM_SUBSELECT:
      // Aggregate/grouping scope rules make it worth being explicit
      // here
      if (isAgg) {
        err = $("aggregate functions are not allowed in FROM clause of their own query level");
      } else {
        err = $("grouping operations are not allowed in FROM clause of their own query level");
      }
      break;
    case EXPR_KIND_FROM_FUNCTION:
      if (isAgg) {
        err = $("aggregate functions are not allowed in functions in FROM");
      } else {
        err = $("grouping operations are not allowed in functions in FROM");
      }
      break;
    case EXPR_KIND_WHERE:
      errkind = true;
      break;
    case EXPR_KIND_POLICY:
      if (isAgg) {
        err = $("aggregate functions are not allowed in policy expressions");
      } else {
        err = $("grouping operations are not allowed in policy expressions");
      }
      break;
    case EXPR_KIND_HAVING:
      // okay
      break;
    case EXPR_KIND_FILTER:
      errkind = true;
      break;
    case EXPR_KIND_WINDOW_PARTITION:
      // okay
      break;
    case EXPR_KIND_WINDOW_ORDER:
      // okay
      break;
    case EXPR_KIND_WINDOW_FRAME_RANGE:
      if (isAgg) {
        err = $("aggregate functions are not allowed in window RANGE");
      } else {
        err = $("grouping operations are not allowed in window RANGE");
      }
      break;
    case EXPR_KIND_WINDOW_FRAME_ROWS:
      if (isAgg) {
        err = $("aggregate functions are not allowed in window ROWS");
      } else {
        err = $("grouping operations are not allowed in window ROWS");
      }
      break;
    case EXPR_KIND_WINDOW_FRAME_GROUPS:
      if (isAgg) {
        err = $("aggregate functions are not allowed in window GROUPS");
      } else {
        err = $("grouping operations are not allowed in window GROUPS");
      }
      break;
    case EXPR_KIND_SELECT_TARGET:
      // okay
      break;
    case EXPR_KIND_INSERT_TARGET:
    case EXPR_KIND_UPDATE_SOURCE:
    case EXPR_KIND_UPDATE_TARGET:
      errkind = true;
      break;
    case EXPR_KIND_MERGE_WHEN:
      if (isAgg) {
        err = $("aggregate functions are not allowed in MERGE WHEN conditions");
      } else {
        err = $("grouping operations are not allowed in MERGE WHEN conditions");
      }
      break;
    case EXPR_KIND_GROUP_BY:
      errkind = true;
      break;
    case EXPR_KIND_ORDER_BY:
      // okay
      break;
    case EXPR_KIND_DISTINCT_ON:
      // okay
      break;
    case EXPR_KIND_LIMIT:
    case EXPR_KIND_OFFSET:
      errkind = true;
      break;
    case EXPR_KIND_RETURNING:
    case EXPR_KIND_MERGE_RETURNING:
      errkind = true;
      break;
    case EXPR_KIND_VALUES:
    case EXPR_KIND_VALUES_SINGLE:
      errkind = true;
      break;
    case EXPR_KIND_CHECK_CONSTRAINT:
    case EXPR_KIND_DOMAIN_CHECK:
      if (isAgg) {
        err = $("aggregate functions are not allowed in check constraints");
      } else {
        err = $("grouping operations are not allowed in check constraints");
      }
      break;
    case EXPR_KIND_COLUMN_DEFAULT:
    case EXPR_KIND_FUNCTION_DEFAULT:
      if (isAgg) {
        err = $("aggregate functions are not allowed in DEFAULT expressions");
      } else {
        err = $("grouping operations are not allowed in DEFAULT expressions");
      }
      break;
    case EXPR_KIND_INDEX_EXPRESSION:
      if (isAgg) {
        err = $("aggregate functions are not allowed in index expressions");
      } else {
        err = $("grouping operations are not allowed in index expressions");
      }
      break;
    case EXPR_KIND_INDEX_PREDICATE:
      if (isAgg) {
        err = $("aggregate functions are not allowed in index predicates");
      } else {
        err = $("grouping operations are not allowed in index predicates");
      }
      break;
    case EXPR_KIND_STATS_EXPRESSION:
      if (isAgg) {
        err = $("aggregate functions are not allowed in statistics expressions");
      } else {
        err = $("grouping operations are not allowed in statistics expressions");
      }
      break;
    case EXPR_KIND_ALTER_COL_TRANSFORM:
      if (isAgg) {
        err = $("aggregate functions are not allowed in transform expressions");
      } else {
        err = $("grouping operations are not allowed in transform expressions");
      }
      break;
    case EXPR_KIND_EXECUTE_PARAMETER:
      if (isAgg) {
        err = $("aggregate functions are not allowed in EXECUTE parameters");
      } else {
        err = $("grouping operations are not allowed in EXECUTE parameters");
      }
      break;
    case EXPR_KIND_TRIGGER_WHEN:
      if (isAgg) {
        err = $("aggregate functions are not allowed in trigger WHEN conditions");
      } else {
        err = $("grouping operations are not allowed in trigger WHEN conditions");
      }
      break;
    case EXPR_KIND_PARTITION_BOUND:
      if (isAgg) {
        err = $("aggregate functions are not allowed in partition bound");
      } else {
        err = $("grouping operations are not allowed in partition bound");
      }
      break;
    case EXPR_KIND_PARTITION_EXPRESSION:
      if (isAgg) {
        err = $("aggregate functions are not allowed in partition key expressions");
      } else {
        err = $("grouping operations are not allowed in partition key expressions");
      }
      break;
    case EXPR_KIND_GENERATED_COLUMN:
      if (isAgg) {
        err = $("aggregate functions are not allowed in column generation expressions");
      } else {
        err = $("grouping operations are not allowed in column generation expressions");
      }
      break;
    case EXPR_KIND_CALL_ARGUMENT:
      if (isAgg) {
        err = $("aggregate functions are not allowed in CALL arguments");
      } else {
        err = $("grouping operations are not allowed in CALL arguments");
      }
      break;
    case EXPR_KIND_COPY_WHERE:
      if (isAgg) {
        err = $("aggregate functions are not allowed in COPY FROM WHERE conditions");
      } else {
        err = $("grouping operations are not allowed in COPY FROM WHERE conditions");
      }
      break;
    case EXPR_KIND_CYCLE_MARK:
      errkind = true;
      break;
  }
  // There is intentionally no default: case here, so that the
  // compiler will warn if we add a new ParseExprKind without
  // extending this switch.  If we do see an unrecognized value at
  // runtime, the behavior will be the same as for EXPR_KIND_OTHER,
  // which is sane anyway.
  if (err) {
    throw ereport(21, $c, 598, 'check_agglevels_and_constraints')(errcode(50364548), errmsg_internal("%s", err), parser_errposition(pstate, location));
  }
  if (errkind) {
    if (isAgg) {
      // translator: %s is name of a SQL construct, eg GROUP BY
      err = $("aggregate functions are not allowed in %s");
    } else {
      // translator: %s is name of a SQL construct, eg GROUP BY
      err = $("grouping operations are not allowed in %s");
    }
    throw ereport(21, $c, 612, 'check_agglevels_and_constraints')(errcode(50364548), errmsg_internal(err, ParseExprKindName(pstate.p_expr_kind)), parser_errposition(pstate, location));
  }
}

/**
 * check_agg_arguments
 *   Scan the arguments of an aggregate function to determine the
 *   aggregate's semantic level (zero is the current select's level,
 *   one is its parent, etc).
 *
 * The aggregate's level is the same as the level of the lowest-level variable
 * or aggregate in its aggregated arguments (including any ORDER BY columns)
 * or filter expression; or if it contains no variables at all, we presume it
 * to be local.
 *
 * Vars/Aggs in direct arguments are *not* counted towards determining the
 * agg's level, as those arguments aren't evaluated per-row but only
 * per-group, and so in some sense aren't really agg arguments.  However,
 * this can mean that we decide an agg is upper-level even when its direct
 * args contain lower-level Vars/Aggs, and that case has to be disallowed.
 * (This is a little strange, but the SQL standard seems pretty definite that
 * direct args are not to be considered when setting the agg's level.)
 *
 * We also take this opportunity to detect any aggregates or window functions
 * nested within the arguments.  We can throw error immediately if we find
 * a window function.  Aggregates are a bit trickier because it's only an
 * error if the inner aggregate is of the same semantic level as the outer,
 * which we can't know until we finish scanning the arguments.
 */
export function check_agg_arguments(pstate: ParseState, directargs: List, args: List, filter: Expr, agglocation: number): number {
  let agglevel: number = 0;
  const context = new check_agg_arguments_context();
  context.pstate = pstate;
  context.min_varlevel = -1; // signifies nothing found yet
  context.min_agglevel = -1;
  context.min_ctelevel = -1;
  context.min_cte = null;
  context.sublevels_up = 0;
  check_agg_arguments_walker(args as any as Node, context);
  check_agg_arguments_walker(filter as any as Node, context);
  // If we found no vars nor aggs at all, it's a level-zero aggregate;
  // otherwise, its level is the minimum of vars or aggs.
  if (context.min_varlevel < 0) {
    if (context.min_agglevel < 0) {
      agglevel = 0;
    } else {
      agglevel = context.min_agglevel;
    }
  } else if (context.min_agglevel < 0) {
    agglevel = context.min_varlevel;
  } else {
    agglevel = context.min_varlevel < context.min_agglevel ? context.min_varlevel : context.min_agglevel;
  }
  // If there's a nested aggregate of the same semantic level, complain.
  if (agglevel === context.min_agglevel) {
    let aggloc: number = 0;
    aggloc = locate_agg_of_level(args as any as Node, agglevel);
    if (aggloc < 0) {
      aggloc = locate_agg_of_level(filter as any as Node, agglevel);
    }
    throw ereport(21, $c, 691, 'check_agg_arguments')(errcode(50364548), errmsg("aggregate function calls cannot be nested"), parser_errposition(pstate, aggloc));
  }
  // If there's a non-local CTE that's below the aggregate's semantic level,
  // complain.  It's not quite clear what we should do to fix up such a case
  // (treating the CTE reference like a Var seems wrong), and it's also
  // unclear whether there is a real-world use for such cases.
  if (context.min_ctelevel >= 0 && context.min_ctelevel < agglevel) {
    throw ereport(21, $c, 704, 'check_agg_arguments')(errcode(1088), errmsg("outer-level aggregate cannot use a nested CTE"), errdetail("CTE \"%s\" is below the aggregate's semantic level.", context.min_cte.eref.aliasname), parser_errposition(pstate, agglocation));
  }
  // Now check for vars/aggs in the direct arguments, and throw error if
  // needed.  Note that we allow a Var of the agg's semantic level, but not
  // an Agg of that level.  In principle such Aggs could probably be
  // supported, but it would create an ordering dependency among the
  // aggregates at execution time.  Since the case appears neither to be
  // required by spec nor particularly useful, we just treat it as a
  // nested-aggregate situation.
  if (directargs) {
    context.min_varlevel = -1;
    context.min_agglevel = -1;
    context.min_ctelevel = -1;
    check_agg_arguments_walker(directargs as any as Node, context);
    if (context.min_varlevel >= 0 && context.min_varlevel < agglevel) {
      throw ereport(21, $c, 727, 'check_agg_arguments')(errcode(50364548), errmsg("outer-level aggregate cannot contain a lower-level variable in its direct arguments"), parser_errposition(pstate, locate_var_of_level(directargs as any as Node, context.min_varlevel)));
    }
    if (context.min_agglevel >= 0 && context.min_agglevel <= agglevel) {
      throw ereport(21, $c, 734, 'check_agg_arguments')(errcode(50364548), errmsg("aggregate function calls cannot be nested"), parser_errposition(pstate, locate_agg_of_level(directargs as any as Node, context.min_agglevel)));
    }
    if (context.min_ctelevel >= 0 && context.min_ctelevel < agglevel) {
      throw ereport(21, $c, 741, 'check_agg_arguments')(errcode(1088), errmsg("outer-level aggregate cannot use a nested CTE"), errdetail("CTE \"%s\" is below the aggregate's semantic level.", context.min_cte.eref.aliasname), parser_errposition(pstate, agglocation));
    }
  }
  return agglevel;
}

export function check_agg_arguments_walker(node: Node, context: check_agg_arguments_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    let varlevelsup: number = (node as any as Var).varlevelsup | 0;
    // convert levelsup to frame of reference of original query
    varlevelsup -= context.sublevels_up;
    // ignore local vars of subqueries
    if (varlevelsup >= 0) {
      if (context.min_varlevel < 0 || context.min_varlevel > varlevelsup) {
        context.min_varlevel = varlevelsup;
      }
    }
    return false;
  }
  if (node.type === T_Aggref) {
    let agglevelsup: number = (node as any as Aggref).agglevelsup | 0;
    // convert levelsup to frame of reference of original query
    agglevelsup -= context.sublevels_up;
    // ignore local aggs of subqueries
    if (agglevelsup >= 0) {
      if (context.min_agglevel < 0 || context.min_agglevel > agglevelsup) {
        context.min_agglevel = agglevelsup;
      }
    }
    // Continue and descend into subtree
  }
  if (node.type === T_GroupingFunc) {
    let agglevelsup: number = (node as any as GroupingFunc).agglevelsup | 0;
    // convert levelsup to frame of reference of original query
    agglevelsup -= context.sublevels_up;
    // ignore local aggs of subqueries
    if (agglevelsup >= 0) {
      if (context.min_agglevel < 0 || context.min_agglevel > agglevelsup) {
        context.min_agglevel = agglevelsup;
      }
    }
    // Continue and descend into subtree
  }
  // SRFs and window functions can be rejected immediately, unless we are
  // within a sub-select within the aggregate's arguments; in that case
  // they're OK.
  if (context.sublevels_up === 0) {
    if (node.type === T_FuncExpr && (node as any as FuncExpr).funcretset || node.type === T_OpExpr && (node as any as OpExpr).opretset) {
      throw ereport(21, $c, 812, 'check_agg_arguments_walker')(errcode(1088), errmsg("aggregate function calls cannot contain set-returning function calls"), errhint("You might be able to move the set-returning function into a LATERAL FROM item."), parser_errposition(context.pstate, exprLocation(node)));
    }
    if (node.type === T_WindowFunc) {
      throw ereport(21, $c, 818, 'check_agg_arguments_walker')(errcode(50364548), errmsg("aggregate function calls cannot contain window function calls"), parser_errposition(context.pstate, (node as any as WindowFunc).location));
    }
  }
  if (node.type === T_RangeTblEntry) {
    const rte: RangeTblEntry = node as any as RangeTblEntry;
    if (rte.rtekind === RTE_CTE) {
      let ctelevelsup: number = rte.ctelevelsup | 0;
      // convert levelsup to frame of reference of original query
      ctelevelsup -= context.sublevels_up;
      // ignore local CTEs of subqueries
      if (ctelevelsup >= 0) {
        if (context.min_ctelevel < 0 || context.min_ctelevel > ctelevelsup) {
          context.min_ctelevel = ctelevelsup;
          context.min_cte = rte;
        }
      }
    }
    return false; // allow range_table_walker to continue
  }
  if (node.type === T_Query) {
    // Recurse into subselects
    let result: boolean = false;
    context.sublevels_up++;
    result = query_tree_walker_impl(node as any as Query, check_agg_arguments_walker as any, context, 0x10);
    context.sublevels_up--;
    return result;
  }
  return expression_tree_walker_impl(node, check_agg_arguments_walker as any, context);
}

/**
 * transformWindowFuncCall -
 *   Finish initial transformation of a window function call
 *
 * parse_func.c has recognized the function as a window function, and has set
 * up all the fields of the WindowFunc except winref.  Here we must (1) add
 * the WindowDef to the pstate (if not a duplicate of one already present) and
 * set winref to link to it; and (2) mark p_hasWindowFuncs true in the pstate.
 * Unlike aggregates, only the most closely nested pstate level need be
 * considered --- there are no "outer window functions" per SQL spec.
 */
export function transformWindowFuncCall(pstate: ParseState, wfunc: WindowFunc, windef: WindowDef): void {
  let err: Ptr = null;
  let errkind: boolean = false;
  // A window function call can't contain another one (but aggs are OK). XXX
  // is this required by spec, or just an unimplemented feature?
  //
  // Note: we don't need to check the filter expression here, because the
  // context checks done below and in transformAggregateCall would have
  // already rejected any window funcs or aggs within the filter.
  if (pstate.p_hasWindowFuncs && contain_windowfuncs(wfunc.args as any as Node)) {
    throw ereport(21, $c, 895, 'transformWindowFuncCall')(errcode(655492), errmsg("window function calls cannot be nested"), parser_errposition(pstate, locate_windowfunc(wfunc.args as any as Node)));
  }
  // Check to see if the window function is in an invalid place within the
  // query.
  //
  // For brevity we support two schemes for reporting an error here: set
  // "err" to a custom message, or set "errkind" true if the error context
  // is sufficiently identified by what ParseExprKindName will return, *and*
  // what it will return is just a SQL keyword.  (Otherwise, use a custom
  // message to avoid creating translation problems.)
  err = null;
  errkind = false;
  switch (pstate.p_expr_kind) {
    case EXPR_KIND_NONE: // can't happen
      break;
    case EXPR_KIND_OTHER:
      // Accept window func here; caller must throw error if wanted
      break;
    case EXPR_KIND_JOIN_ON:
    case EXPR_KIND_JOIN_USING:
      err = $("window functions are not allowed in JOIN conditions");
      break;
    case EXPR_KIND_FROM_SUBSELECT:
      // can't get here, but just in case, throw an error
      errkind = true;
      break;
    case EXPR_KIND_FROM_FUNCTION:
      err = $("window functions are not allowed in functions in FROM");
      break;
    case EXPR_KIND_WHERE:
      errkind = true;
      break;
    case EXPR_KIND_POLICY:
      err = $("window functions are not allowed in policy expressions");
      break;
    case EXPR_KIND_HAVING:
      errkind = true;
      break;
    case EXPR_KIND_FILTER:
      errkind = true;
      break;
    case EXPR_KIND_WINDOW_PARTITION:
    case EXPR_KIND_WINDOW_ORDER:
    case EXPR_KIND_WINDOW_FRAME_RANGE:
    case EXPR_KIND_WINDOW_FRAME_ROWS:
    case EXPR_KIND_WINDOW_FRAME_GROUPS:
      err = $("window functions are not allowed in window definitions");
      break;
    case EXPR_KIND_SELECT_TARGET:
      // okay
      break;
    case EXPR_KIND_INSERT_TARGET:
    case EXPR_KIND_UPDATE_SOURCE:
    case EXPR_KIND_UPDATE_TARGET:
      errkind = true;
      break;
    case EXPR_KIND_MERGE_WHEN:
      err = $("window functions are not allowed in MERGE WHEN conditions");
      break;
    case EXPR_KIND_GROUP_BY:
      errkind = true;
      break;
    case EXPR_KIND_ORDER_BY:
      // okay
      break;
    case EXPR_KIND_DISTINCT_ON:
      // okay
      break;
    case EXPR_KIND_LIMIT:
    case EXPR_KIND_OFFSET:
      errkind = true;
      break;
    case EXPR_KIND_RETURNING:
    case EXPR_KIND_MERGE_RETURNING:
      errkind = true;
      break;
    case EXPR_KIND_VALUES:
    case EXPR_KIND_VALUES_SINGLE:
      errkind = true;
      break;
    case EXPR_KIND_CHECK_CONSTRAINT:
    case EXPR_KIND_DOMAIN_CHECK:
      err = $("window functions are not allowed in check constraints");
      break;
    case EXPR_KIND_COLUMN_DEFAULT:
    case EXPR_KIND_FUNCTION_DEFAULT:
      err = $("window functions are not allowed in DEFAULT expressions");
      break;
    case EXPR_KIND_INDEX_EXPRESSION:
      err = $("window functions are not allowed in index expressions");
      break;
    case EXPR_KIND_STATS_EXPRESSION:
      err = $("window functions are not allowed in statistics expressions");
      break;
    case EXPR_KIND_INDEX_PREDICATE:
      err = $("window functions are not allowed in index predicates");
      break;
    case EXPR_KIND_ALTER_COL_TRANSFORM:
      err = $("window functions are not allowed in transform expressions");
      break;
    case EXPR_KIND_EXECUTE_PARAMETER:
      err = $("window functions are not allowed in EXECUTE parameters");
      break;
    case EXPR_KIND_TRIGGER_WHEN:
      err = $("window functions are not allowed in trigger WHEN conditions");
      break;
    case EXPR_KIND_PARTITION_BOUND:
      err = $("window functions are not allowed in partition bound");
      break;
    case EXPR_KIND_PARTITION_EXPRESSION:
      err = $("window functions are not allowed in partition key expressions");
      break;
    case EXPR_KIND_CALL_ARGUMENT:
      err = $("window functions are not allowed in CALL arguments");
      break;
    case EXPR_KIND_COPY_WHERE:
      err = $("window functions are not allowed in COPY FROM WHERE conditions");
      break;
    case EXPR_KIND_GENERATED_COLUMN:
      err = $("window functions are not allowed in column generation expressions");
      break;
    case EXPR_KIND_CYCLE_MARK:
      errkind = true;
      break;
  }
  // There is intentionally no default: case here, so that the
  // compiler will warn if we add a new ParseExprKind without
  // extending this switch.  If we do see an unrecognized value at
  // runtime, the behavior will be the same as for EXPR_KIND_OTHER,
  // which is sane anyway.
  if (err) {
    throw ereport(21, $c, 1037, 'transformWindowFuncCall')(errcode(655492), errmsg_internal("%s", err), parser_errposition(pstate, wfunc.location));
  }
  if (errkind) {
    throw ereport(21, $c, 1042, 'transformWindowFuncCall')(errcode(655492), errmsg("window functions are not allowed in %s", ParseExprKindName(pstate.p_expr_kind)), parser_errposition(pstate, wfunc.location));
  }
  // translator: %s is name of a SQL construct, eg GROUP BY
  // If the OVER clause just specifies a window name, find that WINDOW
  // clause (which had better be present).  Otherwise, try to match all the
  // properties of the OVER clause, and make a new entry in the p_windowdefs
  // list if no luck.
  if (windef.name) {
    let winref: Index = 0;
    let lc: ListCell = null;
    for (let lc__state = { l: pstate.p_windowdefs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const refwin: WindowDef = lc.ptr_value;
      winref = (winref + 1) >>> 0;
      if (refwin.name !== null && strcmp(refwin.name, windef.name) === 0) {
        wfunc.winref = winref;
        break;
      }
    }
    if (lc === null) {
      // didn't find it?
      throw ereport(21, $c, 1077, 'transformWindowFuncCall')(errcode(67137668), errmsg("window \"%s\" does not exist", windef.name), parser_errposition(pstate, windef.location));
    }
  } else {
    let winref: Index = 0;
    let lc: ListCell = null;
    for (let lc__state = { l: pstate.p_windowdefs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const refwin: WindowDef = lc.ptr_value;
      winref = (winref + 1) >>> 0;
      if (refwin.refname !== null && windef.refname !== null && strcmp(refwin.refname, windef.refname) === 0) {
      // matched on refname
      } else if (refwin.refname === null && windef.refname === null) {
      } else {
        // matched, no refname
        continue;
      }
      // Also see similar de-duplication code in optimize_window_clauses
      if (equal(refwin.partitionClause, windef.partitionClause) && equal(refwin.orderClause, windef.orderClause) && refwin.frameOptions === windef.frameOptions && equal(refwin.startOffset, windef.startOffset) && equal(refwin.endOffset, windef.endOffset)) {
        // found a duplicate window specification
        wfunc.winref = winref;
        break;
      }
    }
    if (lc === null) {
      // didn't find it?
      pstate.p_windowdefs = lappend(pstate.p_windowdefs, windef);
      wfunc.winref = list_length(pstate.p_windowdefs) >>> 0;
    }
  }
  pstate.p_hasWindowFuncs = true;
}

/**
 * parseCheckAggregates
 * Check for aggregates where they shouldn't be and improper grouping, and
 * replace grouped variables in the targetlist and HAVING clause with Vars
 * that reference the RTE_GROUP RTE.
 * This function should be called after the target list and qualifications
 * are finalized.
 *
 * Misplaced aggregates are now mostly detected in transformAggregateCall,
 * but it seems more robust to check for aggregates in recursive queries
 * only after everything is finalized.  In any case it's hard to detect
 * improper grouping on-the-fly, so we have to make another pass over the
 * query for that.
 */
export function parseCheckAggregates(pstate: ParseState, qry: Query): void {
  let gset_common: List = null;
  let groupClauses: List = null;
  let groupClauseCommonVars: List = null;
  let have_non_var_grouping: boolean = false;
  const func_grouped_rels = [null] as Arr<List>;
  let l: ListCell = null;
  let hasJoinRTEs: boolean = false;
  let hasSelfRefRTEs: boolean = false;
  let clause: Node = null;
  // This should only be called if we found aggregates or grouping
  // If we have grouping sets, expand them and find the intersection of all
  // sets.
  if (qry.groupingSets) {
    // The limit of 4096 is arbitrary and exists simply to avoid resource
    // issues from pathological constructs.
    const gsets: List = expand_grouping_sets(qry.groupingSets, qry.groupDistinct, 4096);
    if (gsets === null) {
      throw ereport(21, $c, 1167, 'parseCheckAggregates')(errcode(16777477), errmsg("too many grouping sets present (maximum 4096)"), parser_errposition(pstate, qry.groupClause ? exprLocation(qry.groupClause as any as Node) : exprLocation(qry.groupingSets as any as Node)));
    }
    // The intersection will often be empty, so help things along by
    // seeding the intersect with the smallest set.
    gset_common = list_nth_cell(gsets, 0).ptr_value;
    if (gset_common) {
      for (let l__state = for_each_from_setup(gsets, 1); l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        gset_common = list_intersection_int(gset_common, l.ptr_value);
        if (gset_common === null) {
          break;
        }
      }
    }
    // If there was only one grouping set in the expansion, AND if the
    // groupClause is non-empty (meaning that the grouping set is not
    // empty either), then we can ditch the grouping set and pretend we
    // just had a normal GROUP BY.
    if (list_length(gsets) === 1 && qry.groupClause !== null) {
      qry.groupingSets = null;
    }
  }
  // Scan the range table to see if there are JOIN or self-reference CTE
  // entries.  We'll need this info below.
  hasJoinRTEs = hasSelfRefRTEs = false;
  for (let l__state = { l: pstate.p_rtable, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rte: RangeTblEntry = l.ptr_value;
    if (rte.rtekind === RTE_JOIN) {
      hasJoinRTEs = true;
    } else if (rte.rtekind === RTE_CTE && rte.self_reference) {
      hasSelfRefRTEs = true;
    }
  }
  // Build a list of the acceptable GROUP BY expressions to save in the
  // RTE_GROUP RTE, and for use by substitute_grouped_columns().
  //
  // We get the TLE, not just the expr, because GROUPING wants to know the
  // sortgroupref.
  for (let l__state = { l: qry.groupClause, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const grpcl: SortGroupClause = l.ptr_value;
    let expr: TargetEntry = null;
    expr = get_sortgroupclause_tle(grpcl, qry.targetList);
    if (expr === null) {
      continue;
    }
    // probably cannot happen
    groupClauses = lappend(groupClauses, expr);
  }
  // If there are any acceptable GROUP BY expressions, build an RTE and
  // nsitem for the result of the grouping step.  (It's important to do this
  // before flattening join alias vars in groupClauses, because the RTE
  // should preserve any alias vars that were in the input.)
  if (groupClauses) {
    pstate.p_grouping_nsitem = addRangeTableEntryForGroup(pstate, groupClauses);
    // Set qry->rtable again in case it was previously NIL
    qry.rtable = pstate.p_rtable;
    // Mark the Query as having RTE_GROUP RTE
    qry.hasGroupRTE = true;
  }
  // If there are join alias vars involved, we have to flatten them to the
  // underlying vars, so that aliased and unaliased vars will be correctly
  // taken as equal.  We can skip the expense of doing this if no rangetable
  // entries are RTE_JOIN kind.
  if (hasJoinRTEs) {
    groupClauses = flatten_join_alias_for_parser(qry, groupClauses as any as Node, 0) as any as List;
  }
  // Detect whether any of the grouping expressions aren't simple Vars; if
  // they're all Vars then we don't have to work so hard in the recursive
  // scans.  (Note we have to flatten aliases before this.)
  //
  // Track Vars that are included in all grouping sets separately in
  // groupClauseCommonVars, since these are the only ones we can use to
  // check for functional dependencies.
  have_non_var_grouping = false;
  for (let l__state = { l: groupClauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tle: TargetEntry = l.ptr_value;
    if ((tle.expr as any as Node).type !== T_Var) {
      have_non_var_grouping = true;
    } else if (qry.groupingSets === null || list_member_int(gset_common, tle.ressortgroupref | 0)) {
      groupClauseCommonVars = lappend(groupClauseCommonVars, tle.expr);
    }
  }
  // Replace grouped variables in the targetlist and HAVING clause with Vars
  // that reference the RTE_GROUP RTE.  Emit an error message if we find any
  // ungrouped variables.
  //
  // Note: because we check resjunk tlist elements as well as regular ones,
  // this will also find ungrouped variables that came from ORDER BY and
  // WINDOW clauses.  For that matter, it's also going to examine the
  // grouping expressions themselves --- but they'll all pass the test ...
  //
  // We also finalize GROUPING expressions, but for that we need to traverse
  // the original (unflattened) clause in order to modify nodes.
  clause = qry.targetList as any as Node;
  finalize_grouping_exprs(clause, pstate, qry, groupClauses, hasJoinRTEs, have_non_var_grouping);
  if (hasJoinRTEs) {
    clause = flatten_join_alias_for_parser(qry, clause, 0);
  }
  qry.targetList = substitute_grouped_columns(clause, pstate, qry, groupClauses, groupClauseCommonVars, gset_common, have_non_var_grouping, func_grouped_rels) as any as List;
  clause = qry.havingQual;
  finalize_grouping_exprs(clause, pstate, qry, groupClauses, hasJoinRTEs, have_non_var_grouping);
  if (hasJoinRTEs) {
    clause = flatten_join_alias_for_parser(qry, clause, 0);
  }
  qry.havingQual = substitute_grouped_columns(clause, pstate, qry, groupClauses, groupClauseCommonVars, gset_common, have_non_var_grouping, func_grouped_rels);
  // Per spec, aggregates can't appear in a recursive term.
  if (pstate.p_hasAggs && hasSelfRefRTEs) {
    throw ereport(21, $c, 1330, 'parseCheckAggregates')(errcode(151388292), errmsg("aggregate functions are not allowed in a recursive query's recursive term"), parser_errposition(pstate, locate_agg_of_level(qry as any as Node, 0)));
  }
}

/**
 * substitute_grouped_columns -
 *   Scan the given expression tree for grouped variables (variables that
 *   are listed in the groupClauses list) and replace them with Vars that
 *   reference the RTE_GROUP RTE.  Emit a suitable error message if any
 *   ungrouped variables (variables that are not listed in the groupClauses
 *   list and are not within the arguments of aggregate functions) are
 *   found.
 *
 * NOTE: we assume that the given clause has been transformed suitably for
 * parser output.  This means we can use expression_tree_mutator.
 */
export function substitute_grouped_columns(node: Node, pstate: ParseState, qry: Query, groupClauses: List, groupClauseCommonVars: List, gset_common: List, have_non_var_grouping: boolean, func_grouped_rels: Arr<List>): Node {
  const context = new substitute_grouped_columns_context();
  context.pstate = pstate;
  context.qry = qry;
  context.hasJoinRTEs = false; // assume caller flattened join Vars
  context.groupClauses = groupClauses;
  context.groupClauseCommonVars = groupClauseCommonVars;
  context.groupClauseSubLevels = null;
  context.gset_common = gset_common;
  context.have_non_var_grouping = have_non_var_grouping;
  context.func_grouped_rels = func_grouped_rels;
  context.sublevels_up = 0;
  context.in_agg_direct_args = false;
  return substitute_grouped_columns_mutator(node, context);
}

export function substitute_grouped_columns_mutator(node: Node, context: substitute_grouped_columns_context): Node {
  let gl: ListCell = null;
  if (node === null) {
    return null;
  }
  if (node.type === T_Aggref) {
    let agg: Aggref = node as any as Aggref;
    if ((agg.agglevelsup | 0) === context.sublevels_up) {
      // If we find an aggregate call of the original level, do not
      // recurse into its normal arguments, ORDER BY arguments, or
      // filter; grouped vars there do not need to be replaced and
      // ungrouped vars there are not an error.  But we should check
      // direct arguments as though they weren't in an aggregate.  We
      // set a special flag in the context to help produce a useful
      // error message for ungrouped vars in direct arguments.
      agg = copyObjectImpl(agg);
      context.in_agg_direct_args = true;
      agg.aggdirectargs = substitute_grouped_columns_mutator(agg.aggdirectargs as any as Node, context) as any as List;
      context.in_agg_direct_args = false;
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
    // handled GroupingFunc separately, no need to recheck at this level
    if ((grp.agglevelsup | 0) >= context.sublevels_up) {
      return node;
    }
  }
  // If we have any GROUP BY items that are not simple Vars, check to see if
  // subexpression as a whole matches any GROUP BY item. We need to do this
  // at every recursion level so that we recognize GROUPed-BY expressions
  // before reaching variables within them.  (Since this approach is pretty
  // expensive, we don't do it this way if the items are all simple Vars.)
  if (context.have_non_var_grouping) {
    let groupClauses: List = null;
    let attnum: number = 0;
    // Within a subquery, we need a mutated version of the groupClauses
    if (context.sublevels_up === 0) {
      groupClauses = context.groupClauses;
    } else {
      groupClauses = list_nth(context.groupClauseSubLevels, context.sublevels_up - 1);
    }
    for (let gl__state = { l: groupClauses, i: 0 } as ForEachState; gl__state.l !== null && gl__state.i < gl__state.l.length ? (gl = ListCell.at(gl__state.l.elements, gl__state.i), 1) : (gl = null, 0); gl__state.i++) {
      const tle: TargetEntry = gl.ptr_value;
      attnum++;
      if (equal(node, tle.expr)) {
        // acceptable, replace it with a GROUP Var
        return buildGroupedVar(attnum, tle.ressortgroupref, context) as any as Node;
      }
    }
  }
  // Constants are always acceptable.  We have to do this after we checked
  // the subexpression as a whole for a match, because it is possible that
  // we have GROUP BY items that are constants, and the constants would
  // become not so constant after the grouping step.
  if (node.type === T_Const || node.type === T_Param) {
    return node;
  }
  // If we have an ungrouped Var of the original query level, we have a
  // failure.  Vars below the original query level are not a problem, and
  // neither are Vars from above it.  (If such Vars are ungrouped as far as
  // their own query level is concerned, that's someone else's problem...)
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    let rte: RangeTblEntry = null;
    let attname: Ptr = null;
    if (var_.varlevelsup !== context.sublevels_up >>> 0) {
      return node; // it's not local to my query, ignore
    }
    // Check for a match, if we didn't do it above.
    if (!context.have_non_var_grouping) {
      let attnum: number = 0;
      for (let gl__state = { l: context.groupClauses, i: 0 } as ForEachState; gl__state.l !== null && gl__state.i < gl__state.l.length ? (gl = ListCell.at(gl__state.l.elements, gl__state.i), 1) : (gl = null, 0); gl__state.i++) {
        const tle: TargetEntry = gl.ptr_value;
        const gvar: Var = tle.expr as any as Var;
        attnum++;
        if ((gvar as any as Node).type === T_Var && gvar.varno === var_.varno && gvar.varattno === var_.varattno && gvar.varlevelsup === 0) {
          // acceptable, replace it with a GROUP Var
          return buildGroupedVar(attnum, tle.ressortgroupref, context) as any as Node;
        }
      }
    }
    // Check whether the Var is known functionally dependent on the GROUP
    // BY columns.  If so, we can allow the Var to be used, because the
    // grouping is really a no-op for this table.  However, this deduction
    // depends on one or more constraints of the table, so we have to add
    // those constraints to the query's constraintDeps list, because it's
    // not semantically valid anymore if the constraint(s) get dropped.
    // (Therefore, this check must be the last-ditch effort before raising
    // error: we don't want to add dependencies unnecessarily.)
    //
    // Because this is a pretty expensive check, and will have the same
    // outcome for all columns of a table, we remember which RTEs we've
    // already proven functional dependency for in the func_grouped_rels
    // list.  This test also prevents us from adding duplicate entries to
    // the constraintDeps list.
    if (list_member_int(context.func_grouped_rels[0], var_.varno)) {
      return node; // previously proven acceptable
    }
    rte = list_nth(context.pstate.p_rtable, var_.varno - 1);
    if (rte.rtekind === RTE_RELATION) {
      if (check_functional_grouping(rte.relid, var_.varno >>> 0, 0, context.groupClauseCommonVars, context.qry.constraintDeps$)) {
        context.func_grouped_rels[0] = lappend_int(context.func_grouped_rels[0], var_.varno);
        return node; // acceptable
      }
    }
    // Found an ungrouped local variable; generate error message
    attname = get_rte_attribute_name(rte, var_.varattno);
    if (context.sublevels_up === 0) {
      throw ereport(21, $c, 1551, 'substitute_grouped_columns_mutator')(errcode(50364548), errmsg("column \"%s.%s\" must appear in the GROUP BY clause or be used in an aggregate function", rte.eref.aliasname, attname), context.in_agg_direct_args ? errdetail("Direct arguments of an ordered-set aggregate must use only grouped columns.") : 0, parser_errposition(context.pstate, var_.location));
    } else {
      throw ereport(21, $c, 1559, 'substitute_grouped_columns_mutator')(errcode(50364548), errmsg("subquery uses ungrouped column \"%s.%s\" from outer query", rte.eref.aliasname, attname), parser_errposition(context.pstate, var_.location));
    }
  }
  if (node.type === T_Query) {
    // Recurse into subselects
    let newnode: Query = null;
    context.sublevels_up++;
    // If we have non-Var grouping expressions, we'll need a copy of the
    // groupClauses list that's mutated to match this sublevels_up depth.
    // Build one if we've not yet visited a subquery at this depth.
    if (context.have_non_var_grouping && context.sublevels_up > list_length(context.groupClauseSubLevels)) {
      const subGroupClauses: List = copyObjectImpl(context.groupClauses);
      IncrementVarSublevelsUp(subGroupClauses as any as Node, context.sublevels_up, 0);
      context.groupClauseSubLevels = lappend(context.groupClauseSubLevels, subGroupClauses);
    }
    newnode = query_tree_mutator_impl(node as any as Query, substitute_grouped_columns_mutator as any, context, 0);
    context.sublevels_up--;
    return newnode as any as Node;
  }
  return expression_tree_mutator_impl(node, substitute_grouped_columns_mutator as any, context);
}

/**
 * finalize_grouping_exprs -
 *   Scan the given expression tree for GROUPING() and related calls,
 *   and validate and process their arguments.
 *
 * This is split out from substitute_grouped_columns above because it needs
 * to modify the nodes (which it does in-place, not via a mutator) while
 * substitute_grouped_columns may see only a copy of the original thanks to
 * flattening of join alias vars. So here, we flatten each individual
 * GROUPING argument as we see it before comparing it.
 */
export function finalize_grouping_exprs(node: Node, pstate: ParseState, qry: Query, groupClauses: List, hasJoinRTEs: boolean, have_non_var_grouping: boolean): void {
  const context = new substitute_grouped_columns_context();
  context.pstate = pstate;
  context.qry = qry;
  context.hasJoinRTEs = hasJoinRTEs;
  context.groupClauses = groupClauses;
  context.groupClauseCommonVars = null;
  context.groupClauseSubLevels = null;
  context.gset_common = null;
  context.have_non_var_grouping = have_non_var_grouping;
  context.func_grouped_rels = null;
  context.sublevels_up = 0;
  context.in_agg_direct_args = false;
  finalize_grouping_exprs_walker(node, context);
}

export function finalize_grouping_exprs_walker(node: Node, context: substitute_grouped_columns_context): boolean {
  let gl: ListCell = null;
  if (node === null) {
    return false;
  }
  if (node.type === T_Const || node.type === T_Param) {
    return false; // constants are always acceptable
  }
  if (node.type === T_Aggref) {
    const agg: Aggref = node as any as Aggref;
    if ((agg.agglevelsup | 0) === context.sublevels_up) {
      // If we find an aggregate call of the original level, do not
      // recurse into its normal arguments, ORDER BY arguments, or
      // filter; GROUPING exprs of this level are not allowed there. But
      // check direct arguments as though they weren't in an aggregate.
      let result: boolean = false;
      context.in_agg_direct_args = true;
      result = finalize_grouping_exprs_walker(agg.aggdirectargs as any as Node, context);
      context.in_agg_direct_args = false;
      return result;
    }
    // We can skip recursing into aggregates of higher levels altogether,
    // since they could not possibly contain exprs of concern to us (see
    // transformAggregateCall).  We do need to look at aggregates of lower
    // levels, however.
    if ((agg.agglevelsup | 0) > context.sublevels_up) {
      return false;
    }
  }
  if (node.type === T_GroupingFunc) {
    const grp: GroupingFunc = node as any as GroupingFunc;
    // We only need to check GroupingFunc nodes at the exact level to
    // which they belong, since they cannot mix levels in arguments.
    if ((grp.agglevelsup | 0) === context.sublevels_up) {
      let lc: ListCell = null;
      let ref_list: List = null;
      for (let lc__state = { l: grp.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        let expr: Node = lc.ptr_value;
        let ref: Index = 0;
        if (context.hasJoinRTEs) {
          expr = flatten_join_alias_for_parser(context.qry, expr, context.sublevels_up);
        }
        // Each expression must match a grouping entry at the current
        // query level. Unlike the general expression case, we don't
        // allow functional dependencies or outer references.
        if (expr.type === T_Var) {
          const var_: Var = expr as any as Var;
          if (var_.varlevelsup === context.sublevels_up >>> 0) {
            for (let gl__state = { l: context.groupClauses, i: 0 } as ForEachState; gl__state.l !== null && gl__state.i < gl__state.l.length ? (gl = ListCell.at(gl__state.l.elements, gl__state.i), 1) : (gl = null, 0); gl__state.i++) {
              const tle: TargetEntry = gl.ptr_value;
              const gvar: Var = tle.expr as any as Var;
              if ((gvar as any as Node).type === T_Var && gvar.varno === var_.varno && gvar.varattno === var_.varattno && gvar.varlevelsup === 0) {
                ref = tle.ressortgroupref;
                break;
              }
            }
          }
        } else if (context.have_non_var_grouping) {
          let groupClauses: List = null;
          // Within a subquery, we need a mutated version of the
          // groupClauses
          if (context.sublevels_up === 0) {
            groupClauses = context.groupClauses;
          } else {
            groupClauses = list_nth(context.groupClauseSubLevels, context.sublevels_up - 1);
          }
          for (let gl__state = { l: groupClauses, i: 0 } as ForEachState; gl__state.l !== null && gl__state.i < gl__state.l.length ? (gl = ListCell.at(gl__state.l.elements, gl__state.i), 1) : (gl = null, 0); gl__state.i++) {
            const tle: TargetEntry = gl.ptr_value;
            if (equal(expr, tle.expr)) {
              ref = tle.ressortgroupref;
              break;
            }
          }
        }
        if (ref === 0) {
          throw ereport(21, $c, 1756, 'finalize_grouping_exprs_walker')(errcode(50364548), errmsg("arguments to GROUPING must be grouping expressions of the associated query level"), parser_errposition(context.pstate, exprLocation(expr)));
        }
        ref_list = lappend_int(ref_list, ref | 0);
      }
      grp.refs = ref_list;
    }
    if ((grp.agglevelsup | 0) > context.sublevels_up) {
      return false;
    }
  }
  if (node.type === T_Query) {
    // Recurse into subselects
    let result: boolean = false;
    context.sublevels_up++;
    // If we have non-Var grouping expressions, we'll need a copy of the
    // groupClauses list that's mutated to match this sublevels_up depth.
    // Build one if we've not yet visited a subquery at this depth.
    if (context.have_non_var_grouping && context.sublevels_up > list_length(context.groupClauseSubLevels)) {
      const subGroupClauses: List = copyObjectImpl(context.groupClauses);
      IncrementVarSublevelsUp(subGroupClauses as any as Node, context.sublevels_up, 0);
      context.groupClauseSubLevels = lappend(context.groupClauseSubLevels, subGroupClauses);
    }
    result = query_tree_walker_impl(node as any as Query, finalize_grouping_exprs_walker as any, context, 0);
    context.sublevels_up--;
    return result;
  }
  return expression_tree_walker_impl(node, finalize_grouping_exprs_walker as any, context);
}

/**
 * buildGroupedVar -
 *   build a Var node that references the RTE_GROUP RTE
 */
export function buildGroupedVar(attnum: number, ressortgroupref: Index, context: substitute_grouped_columns_context): Var {
  let var_: Var = null;
  const grouping_nsitem: ParseNamespaceItem = context.pstate.p_grouping_nsitem;
  const nscol: ParseNamespaceColumn = ParseNamespaceColumn.at(ParseNamespaceColumn.at(grouping_nsitem.p_nscolumns, attnum), -1);
  var_ = makeVar(nscol.p_varno | 0, nscol.p_varattno, nscol.p_vartype, nscol.p_vartypmod, nscol.p_varcollid, context.sublevels_up >>> 0);
  // makeVar doesn't offer parameters for these, so set by hand:
  var_.varnosyn = nscol.p_varnosyn;
  var_.varattnosyn = nscol.p_varattnosyn;
  if (context.qry.groupingSets !== null && !list_member_int(context.gset_common, ressortgroupref | 0)) {
    var_.varnullingrels = bms_add_member(var_.varnullingrels, grouping_nsitem.p_rtindex);
  }
  return var_;
}

/**
 * Given a GroupingSet node, expand it and return a list of lists.
 *
 * For EMPTY nodes, return a list of one empty list.
 *
 * For SIMPLE nodes, return a list of one list, which is the node content.
 *
 * For CUBE and ROLLUP nodes, return a list of the expansions.
 *
 * For SET nodes, recursively expand contained CUBE and ROLLUP.
 */
export function expand_groupingset_node(gs: GroupingSet): List {
  let result: List = null;
  switch (gs.kind) {
    case GROUPING_SET_EMPTY:
      result = list_make1_impl(T_List, list_make_ptr_cell(null));
      break;
    case GROUPING_SET_SIMPLE:
      result = list_make1_impl(T_List, list_make_ptr_cell(gs.content));
      break;
    case GROUPING_SET_ROLLUP:
      {
        const rollup_val: List = gs.content;
        let lc: ListCell = null;
        let curgroup_size: number = list_length(gs.content);
        while (curgroup_size > 0) {
          let current_result: List = null;
          let i: number = curgroup_size;
          for (let lc__state = { l: rollup_val, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
            const gs_current: GroupingSet = lc.ptr_value;
            current_result = list_concat(current_result, gs_current.content);
            // If we are done with making the current group, break
            if (--i === 0) {
              break;
            }
          }
          result = lappend(result, current_result);
          --curgroup_size;
        }
        result = lappend(result, null);
      }
      break;
    case GROUPING_SET_CUBE:
      {
        const cube_list: List = gs.content;
        const number_bits: number = list_length(cube_list);
        let num_sets: number = 0;
        let i: number = 0;
        // parser should cap this much lower
        num_sets = (1 << number_bits) >>> 0;
        for (i = 0; i < num_sets; i++) {
          let current_result: List = null;
          let lc: ListCell = null;
          let mask: number = 1;
          for (let lc__state = { l: cube_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
            const gs_current: GroupingSet = lc.ptr_value;
            if ((mask & i) >>> 0) {
              current_result = list_concat(current_result, gs_current.content);
            }
            mask = (mask << 1) >>> 0;
          }
          result = lappend(result, current_result);
        }
      }
      break;
    case GROUPING_SET_SETS:
      {
        let lc: ListCell = null;
        for (let lc__state = { l: gs.content, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const current_result: List = expand_groupingset_node(lc.ptr_value);
          result = list_concat(result, current_result);
        }
      }
      break;
  }
  return result;
}

/** list_sort comparator to sort sub-lists by length */
export function cmp_list_len_asc(a: ListCell, b: ListCell): number {
  const la: number = list_length(a.ptr_value);
  const lb: number = list_length(b.ptr_value);
  return pg_cmp_s32(la, lb);
}

/** list_sort comparator to sort sub-lists by length and contents */
export function cmp_list_len_contents_asc(a: ListCell, b: ListCell): number {
  const res: number = cmp_list_len_asc(a, b);
  if (res === 0) {
    const la: List = a.ptr_value;
    const lb: List = b.ptr_value;
    let lca: ListCell = null;
    let lcb: ListCell = null;
    for (let lca__state = { l1: la, l2: lb, i: 0 } as ForBothState; (lca = lca__state.l1 !== null && lca__state.i < lca__state.l1.length ? ListCell.at(lca__state.l1.elements, lca__state.i) : null, lcb = lca__state.l2 !== null && lca__state.i < lca__state.l2.length ? ListCell.at(lca__state.l2.elements, lca__state.i) : null, lca !== null && lcb !== null); lca__state.i++) {
      const va: number = lca.int_value;
      const vb: number = lcb.int_value;
      if (va > vb) {
        return 1;
      }
      if (va < vb) {
        return -1;
      }
    }
  }
  return res;
}

/**
 * Expand a groupingSets clause to a flat list of grouping sets.
 * The returned list is sorted by length, shortest sets first.
 *
 * This is mainly for the planner, but we use it here too to do
 * some consistency checks.
 */
export function expand_grouping_sets(groupingSets: List, groupDistinct: boolean, limit: number): List {
  let expanded_groups: List = null;
  let result: List = null;
  let numsets: number = 1;
  let lc: ListCell = null;
  if (groupingSets === null) {
    return null;
  }
  for (let lc__state = { l: groupingSets, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let current_result: List = null;
    const gs: GroupingSet = lc.ptr_value;
    current_result = expand_groupingset_node(gs);
    numsets *= list_length(current_result);
    if (limit >= 0 && numsets > limit) {
      return null;
    }
    expanded_groups = lappend(expanded_groups, current_result);
  }
  // Do cartesian product between sublists of expanded_groups. While at it,
  // remove any duplicate elements from individual grouping sets (we must
  // NOT change the number of sets though)
  for (let lc__state = { l: list_nth_cell(expanded_groups, 0).ptr_value, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    result = lappend(result, list_union_int(null, lc.ptr_value));
  }
  for (let lc__state = for_each_from_setup(expanded_groups, 1); lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const p: List = lc.ptr_value;
    let new_result: List = null;
    let lc2: ListCell = null;
    for (let lc2__state = { l: result, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const q: List = lc2.ptr_value;
      let lc3: ListCell = null;
      for (let lc3__state = { l: p, i: 0 } as ForEachState; lc3__state.l !== null && lc3__state.i < lc3__state.l.length ? (lc3 = ListCell.at(lc3__state.l.elements, lc3__state.i), 1) : (lc3 = null, 0); lc3__state.i++) {
        new_result = lappend(new_result, list_union_int(q, lc3.ptr_value));
      }
    }
    result = new_result;
  }
  // Now sort the lists by length and deduplicate if necessary
  if (!groupDistinct || list_length(result) < 2) {
    list_sort(result, cmp_list_len_asc);
  } else {
    let cell: ListCell = null;
    let prev: List = null;
    // Sort each groupset individually
    for (let cell__state = { l: result, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      list_sort(cell.ptr_value, list_int_cmp);
    }
    // Now sort the list of groupsets by length and contents
    list_sort(result, cmp_list_len_contents_asc);
    // Finally, remove duplicates
    prev = list_nth_cell(result, 0).ptr_value;
    for (let cell__state = for_each_from_setup(result, 1); cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      if (equal(cell.ptr_value, prev)) {
        result = cell__state.l = list_delete_nth_cell(result, cell__state.i--);
      } else {
        prev = cell.ptr_value;
      }
    }
  }
  return result;
}

/**
 * get_aggregate_argtypes
 * Identify the specific datatypes passed to an aggregate call.
 *
 * Given an Aggref, extract the actual datatypes of the input arguments.
 * The input datatypes are reported in a way that matches up with the
 * aggregate's declaration, ie, any ORDER BY columns attached to a plain
 * aggregate are ignored, but we report both direct and aggregated args of
 * an ordered-set aggregate.
 *
 * Datatypes are returned into inputTypes[], which must reference an array
 * of length FUNC_MAX_ARGS.
 *
 * The function result is the number of actual arguments.
 */
export function get_aggregate_argtypes(aggref: Aggref, inputTypes: Arr<Oid>): number {
  let numArguments: number = 0;
  let lc: ListCell = null;
  // Check the number of arguments to protect fixed-size arrays in callers.
  //
  // Aggregates can have at most FUNC_MAX_ARGS-1 args (compare
  // AggregateCreate, whose error message we want to match).  Ordinarily
  // this would have been checked while creating the Aggref, but it's
  // possible that we are looking at a parsetree from a stored view that was
  // made by a server executable with a different value of FUNC_MAX_ARGS, or
  // an executable in which parse_func.c didn't enforce the correct limit.
  if (list_length(aggref.aggargtypes) > FUNC_MAX_ARGS - 1) {
    throw ereport(21, $c, 2117, 'get_aggregate_argtypes')(errcode(50856197), errmsg_plural($("aggregates cannot have more than %d argument"), $("aggregates cannot have more than %d arguments"), 99, 99));
  }
  for (let lc__state = { l: aggref.aggargtypes, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    inputTypes[numArguments++] = lc.oid_value;
  }
  return numArguments;
}

/**
 * resolve_aggregate_transtype
 * Identify the transition state value's datatype for an aggregate call.
 *
 * This function resolves a polymorphic aggregate's state datatype.
 * It must be passed the aggtranstype from the aggregate's catalog entry,
 * as well as the actual argument types extracted by get_aggregate_argtypes.
 * (We could fetch pg_aggregate.aggtranstype internally, but all existing
 * callers already have the value at hand, so we make them pass it.)
 */
export function resolve_aggregate_transtype(aggfuncid: Oid, aggtranstype: Oid, inputTypes: Arr<Oid>, numArguments: number): Oid {
  // resolve actual type of transition state, if polymorphic
  if (aggtranstype === 2283 || aggtranstype === 2277 || aggtranstype === 2776 || aggtranstype === 3500 || aggtranstype === 3831 || aggtranstype === 4537 || (aggtranstype === 5077 || aggtranstype === 5078 || aggtranstype === 5079 || aggtranstype === 5080 || aggtranstype === 4538)) {
    // have to fetch the agg's declared input types...
    const declaredArgTypes = [null] as Arr<Arr<Oid>>;
    const agg_nargs = [0];
    get_func_signature(aggfuncid, declaredArgTypes, agg_nargs);
    // VARIADIC ANY aggs could have more actual than declared args, but
    // such extra args can't affect polymorphic type resolution.
    aggtranstype = enforce_generic_type_consistency(inputTypes, declaredArgTypes[0], agg_nargs[0], aggtranstype, false);
    pfree(declaredArgTypes[0]);
  }
  return aggtranstype;
}

/**
 * agg_args_support_sendreceive
 *   Returns true if all non-byval types of aggref's args have send and
 *   receive functions.
 */
export function agg_args_support_sendreceive(aggref: Aggref): boolean {
  let lc: ListCell = null;
  for (let lc__state = { l: aggref.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let typeTuple: HeapTupleData = null;
    let pt: FormData_pg_type = null;
    const tle: TargetEntry = lc.ptr_value;
    const type: Oid = exprType(tle.expr as any as Node);
    // RECORD is a special case: it has typsend/typreceive functions, but
    // record_recv only works if passed the correct typmod to identify the
    // specific anonymous record type.  array_agg_deserialize cannot do
    // that, so we have to disclaim support for the case.
    if (type === RECORDOID) {
      return false;
    }
    typeTuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(type));
    if (typeTuple === null) {
      throw elog(21, $c, 2201, 'agg_args_support_sendreceive')("cache lookup failed for type %u", type);
    }
    pt = FormData_pg_type.of(GETSTRUCT(typeTuple));
    if (!pt.typbyval && (pt.typsend === 0 || pt.typreceive === 0)) {
      ReleaseSysCache(typeTuple);
      return false;
    }
    ReleaseSysCache(typeTuple);
  }
  return true;
}

/**
 * Create an expression tree for the transition function of an aggregate.
 * This is needed so that polymorphic functions can be used within an
 * aggregate --- without the expression tree, such functions would not know
 * the datatypes they are supposed to use.  (The trees will never actually
 * be executed, however, so we can skimp a bit on correctness.)
 *
 * agg_input_types and agg_state_type identifies the input types of the
 * aggregate.  These should be resolved to actual types (ie, none should
 * ever be ANYELEMENT etc).
 * agg_input_collation is the aggregate function's input collation.
 *
 * For an ordered-set aggregate, remember that agg_input_types describes
 * the direct arguments followed by the aggregated arguments.
 *
 * transfn_oid and invtransfn_oid identify the funcs to be called; the
 * latter may be InvalidOid, however if invtransfn_oid is set then
 * transfn_oid must also be set.
 *
 * transfn_oid may also be passed as the aggcombinefn when the *transfnexpr is
 * to be used for a combine aggregate phase.  We expect invtransfn_oid to be
 * InvalidOid in this case since there is no such thing as an inverse
 * combinefn.
 *
 * Pointers to the constructed trees are returned into *transfnexpr,
 * *invtransfnexpr. If there is no invtransfn, the respective pointer is set
 * to NULL.  Since use of the invtransfn is optional, NULL may be passed for
 * invtransfnexpr.
 */
export function build_aggregate_transfn_expr(agg_input_types: Arr<Oid>, agg_num_inputs: number, agg_num_direct_inputs: number, agg_variadic: boolean, agg_state_type: Oid, agg_input_collation: Oid, transfn_oid: Oid, invtransfn_oid: Oid, transfnexpr: Arr<Expr>, invtransfnexpr: Arr<Expr>): void {
  let args: List = null;
  let fexpr: FuncExpr = null;
  let i: number = 0;
  // Build arg list to use in the transfn FuncExpr node.
  args = list_make1_impl(T_List, list_make_ptr_cell(make_agg_arg(agg_state_type, agg_input_collation)));
  for (i = agg_num_direct_inputs; i < agg_num_inputs; i++) {
    args = lappend(args, make_agg_arg(agg_input_types[i], agg_input_collation));
  }
  fexpr = makeFuncExpr(transfn_oid, agg_state_type, args, InvalidOid, agg_input_collation, COERCE_EXPLICIT_CALL);
  fexpr.funcvariadic = agg_variadic;
  transfnexpr[0] = fexpr;
  // Build invtransfn expression if requested, with same args as transfn
  if (invtransfnexpr !== null) {
    if (invtransfn_oid !== 0) {
      fexpr = makeFuncExpr(invtransfn_oid, agg_state_type, args, InvalidOid, agg_input_collation, COERCE_EXPLICIT_CALL);
      fexpr.funcvariadic = agg_variadic;
      invtransfnexpr[0] = fexpr;
    } else {
      invtransfnexpr[0] = null;
    }
  }
}

/**
 * Like build_aggregate_transfn_expr, but creates an expression tree for the
 * serialization function of an aggregate.
 */
export function build_aggregate_serialfn_expr(serialfn_oid: Oid, serialfnexpr: Arr<Expr>): void {
  let args: List = null;
  let fexpr: FuncExpr = null;
  // serialfn always takes INTERNAL and returns BYTEA
  args = list_make1_impl(T_List, list_make_ptr_cell(make_agg_arg(2281, 0)));
  fexpr = makeFuncExpr(serialfn_oid, BYTEAOID, args, InvalidOid, InvalidOid, COERCE_EXPLICIT_CALL);
  serialfnexpr[0] = fexpr;
}

/**
 * Like build_aggregate_transfn_expr, but creates an expression tree for the
 * deserialization function of an aggregate.
 */
export function build_aggregate_deserialfn_expr(deserialfn_oid: Oid, deserialfnexpr: Arr<Expr>): void {
  let args: List = null;
  let fexpr: FuncExpr = null;
  // deserialfn always takes BYTEA, INTERNAL and returns INTERNAL
  args = list_make2_impl(T_List, list_make_ptr_cell(make_agg_arg(17, 0)), list_make_ptr_cell(make_agg_arg(2281, 0)));
  fexpr = makeFuncExpr(deserialfn_oid, INTERNALOID, args, InvalidOid, InvalidOid, COERCE_EXPLICIT_CALL);
  deserialfnexpr[0] = fexpr;
}

/**
 * Like build_aggregate_transfn_expr, but creates an expression tree for the
 * final function of an aggregate, rather than the transition function.
 */
export function build_aggregate_finalfn_expr(agg_input_types: Arr<Oid>, num_finalfn_inputs: number, agg_state_type: Oid, agg_result_type: Oid, agg_input_collation: Oid, finalfn_oid: Oid, finalfnexpr: Arr<Expr>): void {
  let args: List = null;
  let i: number = 0;
  // Build expr tree for final function
  args = list_make1_impl(T_List, list_make_ptr_cell(make_agg_arg(agg_state_type, agg_input_collation)));
  // finalfn may take additional args, which match agg's input types
  for (i = 0; i < num_finalfn_inputs - 1; i++) {
    args = lappend(args, make_agg_arg(agg_input_types[i], agg_input_collation));
  }
  finalfnexpr[0] = makeFuncExpr(finalfn_oid, agg_result_type, args, InvalidOid, agg_input_collation, COERCE_EXPLICIT_CALL);
  // finalfn is currently never treated as variadic
}

/**
 * Convenience function to build dummy argument expressions for aggregates.
 *
 * We really only care that an aggregate support function can discover its
 * actual argument types at runtime using get_fn_expr_argtype(), so it's okay
 * to use Param nodes that don't correspond to any real Param.
 */
export function make_agg_arg(argtype: Oid, argcollation: Oid): Node {
  const argp: Param = makeNode(Param, T_Param);
  argp.paramkind = PARAM_EXEC;
  argp.paramid = -1;
  argp.paramtype = argtype;
  argp.paramtypmod = -1;
  argp.paramcollid = argcollation;
  argp.location = -1;
  return argp as any as Node;
}

// parse_cte.c
//   handle CTEs (common table expressions) in parser
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/parser/parse_cte.c
import { bms_add_member, bms_del_member } from '../nodes/bitmapset.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend, lappend_int, lappend_oid, lcons, list_copy, list_delete_first, list_make2_impl, list_member } from '../nodes/list.ts';
import { exprCollation, exprLocation, exprType, exprTypmod, raw_expression_tree_walker_impl } from '../nodes/nodeFuncs.ts';
import { makeString } from '../nodes/value.ts';
import { parse_sub_analyze } from './analyze.ts';
import { coerce_to_common_type, select_common_type, select_common_typmod } from './parse_coerce.ts';
import { select_common_collation } from './parse_collate.ts';
import { transformExpr } from './parse_expr.ts';
import { parser_errposition } from './parse_node.ts';
import { format_type_be, format_type_with_typemod } from '../utils/adt/format_type.ts';
import { get_collation_name, get_negator } from '../utils/cache/lsyscache.ts';
import { lookup_type_cache } from '../utils/cache/typcache.ts';
import { errcode, errhint, errmsg } from '../utils/error/elog.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { TEXTOID, UNKNOWNOID } from '../../include/catalog/pg_type_d.ts';
import { CMD_SELECT, JOIN_FULL, JOIN_INNER, JOIN_LEFT, JOIN_RIGHT, T_DeleteStmt, T_InsertStmt, T_JoinExpr, T_List, T_MergeStmt, T_Query, T_RangeTblRef, T_RangeVar, T_SelectStmt, T_SubLink, T_UpdateStmt, T_WithClause } from '../../include/nodes/nodes.ts';
import { SETOP_EXCEPT, SETOP_INTERSECT, SETOP_NONE, SETOP_UNION } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { for_each_cell_setup, list_head, list_length, list_make_ptr_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { EXPR_KIND_CYCLE_MARK } from '../../include/parser/parse_node.ts';
import { TYPECACHE_EQ_OPR } from '../../include/utils/typcache.ts';
import { $, Arr, Layout, Ptr, Struct, allocObjs, elemAt } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { CTECycleClause, CTESearchClause, CommonTableExpr, DeleteStmt, InsertStmt, MergeStmt, Query, SelectStmt, SetOperationStmt, UpdateStmt, WithClause } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { JoinExpr, RangeVar, SubLink, TargetEntry } from '../../include/nodes/primnodes.ts';
import type { String } from '../../include/nodes/value.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { TypeCacheEntry } from '../../include/utils/typcache.ts';

/** Enumeration of contexts in which a self-reference is disallowed */

export const RECURSION_OK: number = 0;
export const RECURSION_NONRECURSIVETERM: number = 1;
export const RECURSION_SUBLINK: number = 2;
export const RECURSION_OUTERJOIN: number = 3;
export const RECURSION_INTERSECT: number = 4;
export const RECURSION_EXCEPT: number = 5;

export type RecursionContext = number;

/**
 * For WITH RECURSIVE, we have to find an ordering of the clause members
 * with no forward references, and determine which members are recursive
 * (i.e., self-referential).  It is convenient to do this with an array
 * of CteItems instead of a list of CommonTableExprs.
 */
export class CteItem extends Struct {
  /** One CTE to examine */
  cte: CommonTableExpr = null;
  /** Its ID number for dependencies */
  id: number = 0;
  /** CTEs depended on (not including self) */
  depends_on: Bitmapset = null;
  $copy(s: any): void { this.cte = s.cte; this.id = s.id; this.depends_on = s.depends_on; }
  $clear(): void { this.cte = null; this.id = 0; this.depends_on = null; }
  static at(p: CteItem, i: number): CteItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["cte", 0, "ptr", 0], ["id", 8, "i32", 0], ["depends_on", 16, "ptr", 0]];
}

/** CteState is what we need to pass around in the tree walkers */
export class CteState extends Struct {
  /** global parse state */
  pstate: ParseState = null;
  /** array of CTEs and extra data */
  items: CteItem = null;
  /** number of CTEs */
  numitems: number = 0;
  /** index of item currently being examined */
  curitem: number = 0;
  /** list of lists of CommonTableExpr */
  innerwiths: List = null;
  /** number of self-references detected */
  selfrefcount: number = 0;
  /** context to allow or disallow self-ref */
  context: number = 0;
  $copy(s: any): void { this.pstate = s.pstate; this.items = s.items; this.numitems = s.numitems; this.curitem = s.curitem; this.innerwiths = s.innerwiths; this.selfrefcount = s.selfrefcount; this.context = s.context; }
  $clear(): void { this.pstate = null; this.items = null; this.numitems = 0; this.curitem = 0; this.innerwiths = null; this.selfrefcount = 0; this.context = 0; }
  static at(p: CteState, i: number): CteState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["pstate", 0, "ptr", 0], ["items", 8, "ptr", 0], ["numitems", 16, "i32", 0], ["curitem", 20, "i32", 0], ["innerwiths", 24, "ptr", 0], ["selfrefcount", 32, "i32", 0], ["context", 36, "e32", 0]];
}

/** For error reports. */
const $c = 'parse_cte.c';

// Enumeration of contexts in which a self-reference is disallowed
// inside the left-hand term
// inside a sublink
// inside nullable side of an outer join
// underneath INTERSECT (ALL)
// underneath EXCEPT (ALL)
// Associated error messages --- each must have one %s for CTE name
export const recursion_errormsgs: Arr<Ptr> = [null, $("recursive reference to query \"%s\" must not appear within its non-recursive term"), $("recursive reference to query \"%s\" must not appear within a subquery"), $("recursive reference to query \"%s\" must not appear within an outer join"), $("recursive reference to query \"%s\" must not appear within INTERSECT"), $("recursive reference to query \"%s\" must not appear within EXCEPT")];

// RECURSION_OK

// RECURSION_NONRECURSIVETERM

// RECURSION_SUBLINK

// RECURSION_OUTERJOIN

// RECURSION_INTERSECT

// RECURSION_EXCEPT

// For WITH RECURSIVE, we have to find an ordering of the clause members
// with no forward references, and determine which members are recursive
// (i.e., self-referential).  It is convenient to do this with an array
// of CteItems instead of a list of CommonTableExprs.

// One CTE to examine

// Its ID number for dependencies

// CTEs depended on (not including self)

// CteState is what we need to pass around in the tree walkers

// global state:

// global parse state

// array of CTEs and extra data

// number of CTEs

// working state during a tree walk:

// index of item currently being examined

// list of lists of CommonTableExpr

// working state for checkWellFormedRecursion walk only:

// number of self-references detected

// context to allow or disallow self-ref

// Dependency processing functions

// Recursion validity checker functions

/**
 * transformWithClause -
 *   Transform the list of WITH clause "common table expressions" into
 *   Query nodes.
 *
 * The result is the list of transformed CTEs to be put into the output
 * Query.  (This is in fact the same as the ending value of p_ctenamespace,
 * but it seems cleaner to not expose that in the function's API.)
 */
export function transformWithClause(pstate: ParseState, withClause: WithClause): List {
  let lc: ListCell = null;
  // Only one WITH clause per query level
  // For either type of WITH, there must not be duplicate CTE names in the
  // list.  Check this right away so we needn't worry later.
  //
  // Also, tentatively mark each CTE as non-recursive, and initialize its
  // reference count to zero, and set pstate->p_hasModifyingCTE if needed.
  for (let lc__state = { l: withClause.ctes, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const cte: CommonTableExpr = lc.ptr_value;
    let rest: ListCell = null;
    for (let rest__state = for_each_cell_setup(withClause.ctes, lnext(withClause.ctes, lc)); rest__state.l !== null && rest__state.i < rest__state.l.length ? (rest = ListCell.at(rest__state.l.elements, rest__state.i), 1) : (rest = null, 0); rest__state.i++) {
      const cte2: CommonTableExpr = rest.ptr_value;
      if (strcmp(cte.ctename, cte2.ctename) === 0) {
        throw ereport(21, $c, 135, 'transformWithClause')(errcode(33845380), errmsg("WITH query name \"%s\" specified more than once", cte2.ctename), parser_errposition(pstate, cte2.location));
      }
    }
    cte.cterecursive = false;
    cte.cterefcount = 0;
    if (cte.ctequery.type !== T_SelectStmt) {
      // must be a data-modifying statement
      pstate.p_hasModifyingCTE = true;
    }
  }
  if (withClause.recursive) {
    // For WITH RECURSIVE, we rearrange the list elements if needed to
    // eliminate forward references.  First, build a work array and set up
    // the data structure needed by the tree walkers.
    let i: number = 0;
    const cstate = new CteState();
    cstate.pstate = pstate;
    cstate.numitems = list_length(withClause.ctes);
    cstate.items = allocObjs(CteItem, cstate.numitems);
    i = 0;
    for (let lc__state = { l: withClause.ctes, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      CteItem.at(cstate.items, i).cte = lc.ptr_value;
      CteItem.at(cstate.items, i).id = i;
      i++;
    }
    // Find all the dependencies and sort the CteItems into a safe
    // processing order.  Also, mark CTEs that contain self-references.
    makeDependencyGraph(cstate);
    // Check that recursive queries are well-formed.
    checkWellFormedRecursion(cstate);
    // Set up the ctenamespace for parse analysis.  Per spec, all the WITH
    // items are visible to all others, so stuff them all in before parse
    // analysis.  We build the list in safe processing order so that the
    // planner can process the queries in sequence.
    for (i = 0; i < cstate.numitems; i++) {
      const cte: CommonTableExpr = CteItem.at(cstate.items, i).cte;
      pstate.p_ctenamespace = lappend(pstate.p_ctenamespace, cte);
    }
    // Do parse analysis in the order determined by the topological sort.
    for (i = 0; i < cstate.numitems; i++) {
      const cte: CommonTableExpr = CteItem.at(cstate.items, i).cte;
      analyzeCTE(pstate, cte);
    }
  } else {
    // For non-recursive WITH, just analyze each CTE in sequence and then
    // add it to the ctenamespace.  This corresponds to the spec's
    // definition of the scope of each WITH name.  However, to allow error
    // reports to be aware of the possibility of an erroneous reference,
    // we maintain a list in p_future_ctes of the not-yet-visible CTEs.
    pstate.p_future_ctes = list_copy(withClause.ctes);
    for (let lc__state = { l: withClause.ctes, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const cte: CommonTableExpr = lc.ptr_value;
      analyzeCTE(pstate, cte);
      pstate.p_ctenamespace = lappend(pstate.p_ctenamespace, cte);
      pstate.p_future_ctes = list_delete_first(pstate.p_future_ctes);
    }
  }
  return pstate.p_ctenamespace;
}

/**
 * Perform the actual parse analysis transformation of one CTE.  All
 * CTEs it depends on have already been loaded into pstate->p_ctenamespace,
 * and have been marked with the correct output column names/types.
 */
export function analyzeCTE(pstate: ParseState, cte: CommonTableExpr): void {
  let query: Query = null;
  const search_clause: CTESearchClause = cte.search_clause;
  const cycle_clause: CTECycleClause = cte.cycle_clause;
  // Analysis not done already
  // Before analyzing the CTE's query, we'd better identify the data type of
  // the cycle mark column if any, since the query could refer to that.
  // Other validity checks on the cycle clause will be done afterwards.
  if (cycle_clause) {
    let typentry: TypeCacheEntry = null;
    let op: Oid = 0;
    cycle_clause.cycle_mark_value = transformExpr(pstate, cycle_clause.cycle_mark_value, EXPR_KIND_CYCLE_MARK);
    cycle_clause.cycle_mark_default = transformExpr(pstate, cycle_clause.cycle_mark_default, EXPR_KIND_CYCLE_MARK);
    cycle_clause.cycle_mark_type = select_common_type(pstate, list_make2_impl(T_List, list_make_ptr_cell(cycle_clause.cycle_mark_value), list_make_ptr_cell(cycle_clause.cycle_mark_default)), $("CYCLE"), null);
    cycle_clause.cycle_mark_value = coerce_to_common_type(pstate, cycle_clause.cycle_mark_value, cycle_clause.cycle_mark_type, $("CYCLE/SET/TO"));
    cycle_clause.cycle_mark_default = coerce_to_common_type(pstate, cycle_clause.cycle_mark_default, cycle_clause.cycle_mark_type, $("CYCLE/SET/DEFAULT"));
    cycle_clause.cycle_mark_typmod = select_common_typmod(pstate, list_make2_impl(T_List, list_make_ptr_cell(cycle_clause.cycle_mark_value), list_make_ptr_cell(cycle_clause.cycle_mark_default)), cycle_clause.cycle_mark_type);
    cycle_clause.cycle_mark_collation = select_common_collation(pstate, list_make2_impl(T_List, list_make_ptr_cell(cycle_clause.cycle_mark_value), list_make_ptr_cell(cycle_clause.cycle_mark_default)), true);
    // Might as well look up the relevant <> operator while we are at it
    typentry = lookup_type_cache(cycle_clause.cycle_mark_type, TYPECACHE_EQ_OPR);
    if (typentry.eq_opr === 0) {
      throw ereport(21, $c, 301, 'analyzeCTE')(errcode(52461700), errmsg("could not identify an equality operator for type %s", format_type_be(cycle_clause.cycle_mark_type)));
    }
    op = get_negator(typentry.eq_opr);
    if (op === 0) {
      throw ereport(21, $c, 307, 'analyzeCTE')(errcode(52461700), errmsg("could not identify an inequality operator for type %s", format_type_be(cycle_clause.cycle_mark_type)));
    }
    cycle_clause.cycle_mark_neop = op;
  }
  // Now we can get on with analyzing the CTE's query
  query = parse_sub_analyze(cte.ctequery, pstate, cte, false, true);
  cte.ctequery = query as any as Node;
  // Check that we got something reasonable.  These first two cases should
  // be prevented by the grammar.
  if ((query as any as Node).type !== T_Query) {
    throw elog(21, $c, 324, 'analyzeCTE')("unexpected non-Query statement in WITH");
  }
  if (query.utilityStmt !== null) {
    throw elog(21, $c, 326, 'analyzeCTE')("unexpected utility statement in WITH");
  }
  // We disallow data-modifying WITH except at the top level of a query,
  // because it's not clear when such a modification should be executed.
  if (query.commandType !== CMD_SELECT && pstate.parentParseState !== null) {
    throw ereport(21, $c, 334, 'analyzeCTE')(errcode(1088), errmsg("WITH clause containing a data-modifying statement must be at the top level"), parser_errposition(pstate, cte.location));
  }
  // CTE queries are always marked not canSetTag.  (Currently this only
  // matters for data-modifying statements, for which the flag will be
  // propagated to the ModifyTable plan node.)
  query.canSetTag = false;
  if (!cte.cterecursive) {
    // Compute the output column names/types if not done yet
    analyzeCTETargetList(pstate, cte, (cte.ctequery as any as Query).commandType === CMD_SELECT ? (cte.ctequery as any as Query).targetList : (cte.ctequery as any as Query).returningList);
  } else {
    // Verify that the previously determined output column types and
    // collations match what the query really produced.  We have to check
    // this because the recursive term could have overridden the
    // non-recursive term, and we don't have any easy way to fix that.
    let lctlist: ListCell = null;
    let lctyp: ListCell = null;
    let lctypmod: ListCell = null;
    let lccoll: ListCell = null;
    let varattno: number = 0;
    lctyp = list_head(cte.ctecoltypes);
    lctypmod = list_head(cte.ctecoltypmods);
    lccoll = list_head(cte.ctecolcollations);
    varattno = 0;
    for (let lctlist__state = { l: (cte.ctequery as any as Query).commandType === CMD_SELECT ? (cte.ctequery as any as Query).targetList : (cte.ctequery as any as Query).returningList, i: 0 } as ForEachState; lctlist__state.l !== null && lctlist__state.i < lctlist__state.l.length ? (lctlist = ListCell.at(lctlist__state.l.elements, lctlist__state.i), 1) : (lctlist = null, 0); lctlist__state.i++) {
      const te: TargetEntry = lctlist.ptr_value;
      let texpr: Node = null;
      if (te.resjunk) {
        continue;
      }
      varattno++;
      if (lctyp === null || lctypmod === null || lccoll === null) {
        // shouldn't happen
        throw elog(21, $c, 379, 'analyzeCTE')("wrong number of output columns in WITH");
      }
      texpr = te.expr as any as Node;
      if (exprType(texpr) !== lctyp.oid_value || exprTypmod(texpr) !== lctypmod.int_value) {
        throw ereport(21, $c, 383, 'analyzeCTE')(errcode(67141764), errmsg("recursive query \"%s\" column %d has type %s in non-recursive term but type %s overall", cte.ctename, varattno, format_type_with_typemod(lctyp.oid_value, lctypmod.int_value), format_type_with_typemod(exprType(texpr), exprTypmod(texpr))), errhint("Cast the output of the non-recursive term to the correct type."), parser_errposition(pstate, exprLocation(texpr)));
      }
      if (exprCollation(texpr) !== lccoll.oid_value) {
        throw ereport(21, $c, 394, 'analyzeCTE')(errcode(17432708), errmsg("recursive query \"%s\" column %d has collation \"%s\" in non-recursive term but collation \"%s\" overall", cte.ctename, varattno, get_collation_name(lccoll.oid_value), get_collation_name(exprCollation(texpr))), errhint("Use the COLLATE clause to set the collation of the non-recursive term."), parser_errposition(pstate, exprLocation(texpr)));
      }
      lctyp = lnext(cte.ctecoltypes, lctyp);
      lctypmod = lnext(cte.ctecoltypmods, lctypmod);
      lccoll = lnext(cte.ctecolcollations, lccoll);
    }
    if (lctyp !== null || lctypmod !== null || lccoll !== null) {
      // shouldn't happen
      throw elog(21, $c, 407, 'analyzeCTE')("wrong number of output columns in WITH");
    }
  }
  // Now make validity checks on the SEARCH and CYCLE clauses, if present.
  if (search_clause !== null || cycle_clause !== null) {
    let ctequery: Query = null;
    let sos: SetOperationStmt = null;
    if (!cte.cterecursive) {
      throw ereport(21, $c, 419, 'analyzeCTE')(errcode(16801924), errmsg("WITH query is not recursive"), parser_errposition(pstate, cte.location));
    }
    // SQL requires a WITH list element (CTE) to be "expandable" in order
    // to allow a search or cycle clause.  That is a stronger requirement
    // than just being recursive.  It basically means the query expression
    // looks like
    //
    // non-recursive query UNION [ALL] recursive query
    //
    // and that the recursive query is not itself a set operation.
    //
    // As of this writing, most of these criteria are already satisfied by
    // all recursive CTEs allowed by PostgreSQL.  In the future, if
    // further variants recursive CTEs are accepted, there might be
    // further checks required here to determine what is "expandable".
    ctequery = cte.ctequery as any as Query;
    sos = ctequery.setOperations as any as SetOperationStmt;
    // This left side check is not required for expandability, but
    // rewriteSearchAndCycle() doesn't currently have support for it, so
    // we catch it here.
    if (sos.larg.type !== T_RangeTblRef) {
      throw ereport(21, $c, 450, 'analyzeCTE')(errcode(1088), errmsg("with a SEARCH or CYCLE clause, the left side of the UNION must be a SELECT"));
    }
    if (sos.rarg.type !== T_RangeTblRef) {
      throw ereport(21, $c, 455, 'analyzeCTE')(errcode(16801924), errmsg("with a SEARCH or CYCLE clause, the right side of the UNION must be a SELECT"));
    }
  }
  if (search_clause) {
    let lc: ListCell = null;
    let seen: List = null;
    for (let lc__state = { l: search_clause.search_col_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const colname: String = lc.ptr_value;
      if (!list_member(cte.ctecolnames, colname)) {
        throw ereport(21, $c, 470, 'analyzeCTE')(errcode(16801924), errmsg("search column \"%s\" not in WITH query column list", colname.sval), parser_errposition(pstate, search_clause.location));
      }
      if (list_member(seen, colname)) {
        throw ereport(21, $c, 477, 'analyzeCTE')(errcode(16806020), errmsg("search column \"%s\" specified more than once", colname.sval), parser_errposition(pstate, search_clause.location));
      }
      seen = lappend(seen, colname);
    }
    if (list_member(cte.ctecolnames, makeString(search_clause.search_seq_column))) {
      throw ereport(21, $c, 486, 'analyzeCTE')(errcode(16801924), errmsg("search sequence column name \"%s\" already used in WITH query column list", search_clause.search_seq_column), parser_errposition(pstate, search_clause.location));
    }
  }
  if (cycle_clause) {
    let lc: ListCell = null;
    let seen: List = null;
    for (let lc__state = { l: cycle_clause.cycle_col_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const colname: String = lc.ptr_value;
      if (!list_member(cte.ctecolnames, colname)) {
        throw ereport(21, $c, 503, 'analyzeCTE')(errcode(16801924), errmsg("cycle column \"%s\" not in WITH query column list", colname.sval), parser_errposition(pstate, cycle_clause.location));
      }
      if (list_member(seen, colname)) {
        throw ereport(21, $c, 510, 'analyzeCTE')(errcode(16806020), errmsg("cycle column \"%s\" specified more than once", colname.sval), parser_errposition(pstate, cycle_clause.location));
      }
      seen = lappend(seen, colname);
    }
    if (list_member(cte.ctecolnames, makeString(cycle_clause.cycle_mark_column))) {
      throw ereport(21, $c, 519, 'analyzeCTE')(errcode(16801924), errmsg("cycle mark column name \"%s\" already used in WITH query column list", cycle_clause.cycle_mark_column), parser_errposition(pstate, cycle_clause.location));
    }
    if (list_member(cte.ctecolnames, makeString(cycle_clause.cycle_path_column))) {
      throw ereport(21, $c, 526, 'analyzeCTE')(errcode(16801924), errmsg("cycle path column name \"%s\" already used in WITH query column list", cycle_clause.cycle_path_column), parser_errposition(pstate, cycle_clause.location));
    }
    if (strcmp(cycle_clause.cycle_mark_column, cycle_clause.cycle_path_column) === 0) {
      throw ereport(21, $c, 534, 'analyzeCTE')(errcode(16801924), errmsg("cycle mark column name and cycle path column name are the same"), parser_errposition(pstate, cycle_clause.location));
    }
  }
  if (search_clause !== null && cycle_clause !== null) {
    if (strcmp(search_clause.search_seq_column, cycle_clause.cycle_mark_column) === 0) {
      throw ereport(21, $c, 544, 'analyzeCTE')(errcode(16801924), errmsg("search sequence column name and cycle mark column name are the same"), parser_errposition(pstate, search_clause.location));
    }
    if (strcmp(search_clause.search_seq_column, cycle_clause.cycle_path_column) === 0) {
      throw ereport(21, $c, 551, 'analyzeCTE')(errcode(16801924), errmsg("search sequence column name and cycle path column name are the same"), parser_errposition(pstate, search_clause.location));
    }
  }
}

/**
 * Compute derived fields of a CTE, given the transformed output targetlist
 *
 * For a nonrecursive CTE, this is called after transforming the CTE's query.
 * For a recursive CTE, we call it after transforming the non-recursive term,
 * and pass the targetlist emitted by the non-recursive term only.
 *
 * Note: in the recursive case, the passed pstate is actually the one being
 * used to analyze the CTE's query, so it is one level lower down than in
 * the nonrecursive case.  This doesn't matter since we only use it for
 * error message context anyway.
 */
export function analyzeCTETargetList(pstate: ParseState, cte: CommonTableExpr, tlist: List): void {
  let numaliases: number = 0;
  let varattno: number = 0;
  let tlistitem: ListCell = null;
  // Not done already ...
  // We need to determine column names, types, and collations.  The alias
  // column names override anything coming from the query itself.  (Note:
  // the SQL spec says that the alias list must be empty or exactly as long
  // as the output column set; but we allow it to be shorter for consistency
  // with Alias handling.)
  cte.ctecolnames = copyObjectImpl(cte.aliascolnames);
  cte.ctecoltypes = cte.ctecoltypmods = cte.ctecolcollations = null;
  numaliases = list_length(cte.aliascolnames);
  varattno = 0;
  for (let tlistitem__state = { l: tlist, i: 0 } as ForEachState; tlistitem__state.l !== null && tlistitem__state.i < tlistitem__state.l.length ? (tlistitem = ListCell.at(tlistitem__state.l.elements, tlistitem__state.i), 1) : (tlistitem = null, 0); tlistitem__state.i++) {
    const te: TargetEntry = tlistitem.ptr_value;
    let coltype: Oid = 0;
    let coltypmod: number = 0;
    let colcoll: Oid = 0;
    if (te.resjunk) {
      continue;
    }
    varattno++;
    if (varattno > numaliases) {
      let attrname: Ptr = null;
      attrname = pstrdup(te.resname);
      cte.ctecolnames = lappend(cte.ctecolnames, makeString(attrname));
    }
    coltype = exprType(te.expr as any as Node);
    coltypmod = exprTypmod(te.expr as any as Node);
    colcoll = exprCollation(te.expr as any as Node);
    // If the CTE is recursive, force the exposed column type of any
    // "unknown" column to "text".  We must deal with this here because
    // we're called on the non-recursive term before there's been any
    // attempt to force unknown output columns to some other type.  We
    // have to resolve unknowns before looking at the recursive term.
    //
    // The column might contain 'foo' COLLATE "bar", so don't override
    // collation if it's already set.
    if (cte.cterecursive && coltype === UNKNOWNOID) {
      coltype = TEXTOID;
      coltypmod = -1; // should be -1 already, but be sure
      if (colcoll === 0) {
        colcoll = DEFAULT_COLLATION_OID;
      }
    }
    cte.ctecoltypes = lappend_oid(cte.ctecoltypes, coltype);
    cte.ctecoltypmods = lappend_int(cte.ctecoltypmods, coltypmod);
    cte.ctecolcollations = lappend_oid(cte.ctecolcollations, colcoll);
  }
  if (varattno < numaliases) {
    throw ereport(21, $c, 635, 'analyzeCTETargetList')(errcode(393348), errmsg("WITH query \"%s\" has %d columns available but %d columns specified", cte.ctename, varattno, numaliases), parser_errposition(pstate, cte.location));
  }
}

/**
 * Identify the cross-references of a list of WITH RECURSIVE items,
 * and sort into an order that has no forward references.
 */
export function makeDependencyGraph(cstate: CteState): void {
  let i: number = 0;
  for (i = 0; i < cstate.numitems; i++) {
    const cte: CommonTableExpr = CteItem.at(cstate.items, i).cte;
    cstate.curitem = i;
    cstate.innerwiths = null;
    makeDependencyGraphWalker(cte.ctequery, cstate);
  }
  TopologicalSort(cstate.pstate, cstate.items, cstate.numitems);
}

/**
 * Tree walker function to detect cross-references and self-references of the
 * CTEs in a WITH RECURSIVE list.
 */
export function makeDependencyGraphWalker(node: Node, cstate: CteState): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_RangeVar) {
    const rv: RangeVar = node as any as RangeVar;
    // If unqualified name, might be a CTE reference
    if (rv.schemaname === null) {
      let lc: ListCell = null;
      let i: number = 0;
      // ... but first see if it's captured by an inner WITH
      for (let lc__state = { l: cstate.innerwiths, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const withlist: List = lc.ptr_value;
        let lc2: ListCell = null;
        for (let lc2__state = { l: withlist, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
          const cte: CommonTableExpr = lc2.ptr_value;
          if (strcmp(rv.relname, cte.ctename) === 0) {
            return false; // yes, so bail out
          }
        }
      }
      // No, could be a reference to the query level we are working on
      for (i = 0; i < cstate.numitems; i++) {
        const cte: CommonTableExpr = CteItem.at(cstate.items, i).cte;
        if (strcmp(rv.relname, cte.ctename) === 0) {
          const myindex: number = cstate.curitem;
          if (i !== myindex) {
            // Add cross-item dependency
            CteItem.at(cstate.items, myindex).depends_on = bms_add_member(CteItem.at(cstate.items, myindex).depends_on, CteItem.at(cstate.items, i).id);
          } else {
            // Found out this one is self-referential
            cte.cterecursive = true;
          }
          break;
        }
      }
    }
    return false;
  }
  if (node.type === T_SelectStmt) {
    const stmt: SelectStmt = node as any as SelectStmt;
    if (stmt.withClause) {
      // Examine the WITH clause and the SelectStmt
      WalkInnerWith(node, stmt.withClause, cstate);
      // We're done examining the SelectStmt
      return false;
    }
    // if no WITH clause, just fall through for normal processing
  } else if (node.type === T_InsertStmt) {
    const stmt: InsertStmt = node as any as InsertStmt;
    if (stmt.withClause) {
      // Examine the WITH clause and the InsertStmt
      WalkInnerWith(node, stmt.withClause, cstate);
      // We're done examining the InsertStmt
      return false;
    }
    // if no WITH clause, just fall through for normal processing
  } else if (node.type === T_DeleteStmt) {
    const stmt: DeleteStmt = node as any as DeleteStmt;
    if (stmt.withClause) {
      // Examine the WITH clause and the DeleteStmt
      WalkInnerWith(node, stmt.withClause, cstate);
      // We're done examining the DeleteStmt
      return false;
    }
    // if no WITH clause, just fall through for normal processing
  } else if (node.type === T_UpdateStmt) {
    const stmt: UpdateStmt = node as any as UpdateStmt;
    if (stmt.withClause) {
      // Examine the WITH clause and the UpdateStmt
      WalkInnerWith(node, stmt.withClause, cstate);
      // We're done examining the UpdateStmt
      return false;
    }
    // if no WITH clause, just fall through for normal processing
  } else if (node.type === T_MergeStmt) {
    const stmt: MergeStmt = node as any as MergeStmt;
    if (stmt.withClause) {
      // Examine the WITH clause and the MergeStmt
      WalkInnerWith(node, stmt.withClause, cstate);
      // We're done examining the MergeStmt
      return false;
    }
    // if no WITH clause, just fall through for normal processing
  } else if (node.type === T_WithClause) {
    // Prevent raw_expression_tree_walker from recursing directly into a
    // WITH clause.  We need that to happen only under the control of the
    // code above.
    return false;
  }
  return raw_expression_tree_walker_impl(node, makeDependencyGraphWalker as any, cstate);
}

/**
 * makeDependencyGraphWalker's recursion into a statement having a WITH clause.
 *
 * This subroutine is concerned with updating the innerwiths list correctly
 * based on the visibility rules for CTE names.
 */
export function WalkInnerWith(stmt: Node, withClause: WithClause, cstate: CteState): void {
  let lc: ListCell = null;
  if (withClause.recursive) {
    // In the RECURSIVE case, all query names of the WITH are visible to
    // all WITH items as well as the main query.  So push them all on,
    // process, pop them all off.
    cstate.innerwiths = lcons(withClause.ctes, cstate.innerwiths);
    for (let lc__state = { l: withClause.ctes, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const cte: CommonTableExpr = lc.ptr_value;
      makeDependencyGraphWalker(cte.ctequery, cstate);
    }
    raw_expression_tree_walker_impl(stmt, makeDependencyGraphWalker as any, cstate);
    cstate.innerwiths = list_delete_first(cstate.innerwiths);
  } else {
    // In the non-RECURSIVE case, query names are visible to the WITH
    // items after them and to the main query.
    cstate.innerwiths = lcons(null, cstate.innerwiths);
    for (let lc__state = { l: withClause.ctes, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const cte: CommonTableExpr = lc.ptr_value;
      let cell1: ListCell = null;
      makeDependencyGraphWalker(cte.ctequery, cstate);
      // note that recursion could mutate innerwiths list
      cell1 = list_head(cstate.innerwiths);
      cell1.ptr_value = lappend(cell1.ptr_value, cte);
    }
    raw_expression_tree_walker_impl(stmt, makeDependencyGraphWalker as any, cstate);
    cstate.innerwiths = list_delete_first(cstate.innerwiths);
  }
}

/** Sort by dependencies, using a standard topological sort operation */
export function TopologicalSort(pstate: ParseState, items: CteItem, numitems: number): void {
  let i: number = 0;
  let j: number = 0;
  // for each position in sequence ...
  for (i = 0; i < numitems; i++) {
    // ... scan the remaining items to find one that has no dependencies
    for (j = i; j < numitems; j++) {
      if (CteItem.at(items, j).depends_on === null) {
        break;
      }
    }
    // if we didn't find one, the dependency graph has a cycle
    if (j >= numitems) {
      throw ereport(21, $c, 880, 'TopologicalSort')(errcode(1088), errmsg("mutual recursion between WITH items is not implemented"), parser_errposition(pstate, CteItem.at(items, i).cte.location));
    }
    // Found one.  Move it to front and remove it from every other item's
    // dependencies.
    if (i !== j) {
      let tmp = new CteItem();
      tmp.$set(CteItem.at(items, i));
      CteItem.at(items, i).$set(CteItem.at(items, j));
      CteItem.at(items, j).$set(tmp);
    }
    // Items up through i are known to have no dependencies left, so we
    // can skip them in this loop.
    for (j = i + 1; j < numitems; j++) {
      CteItem.at(items, j).depends_on = bms_del_member(CteItem.at(items, j).depends_on, CteItem.at(items, i).id);
    }
  }
}

/** Check that recursive queries are well-formed. */
export function checkWellFormedRecursion(cstate: CteState): void {
  let i: number = 0;
  for (i = 0; i < cstate.numitems; i++) {
    const cte: CommonTableExpr = CteItem.at(cstate.items, i).cte;
    const stmt: SelectStmt = cte.ctequery as any as SelectStmt; // not analyzed yet
    // Ignore items that weren't found to be recursive
    if (!cte.cterecursive) {
      continue;
    }
    // Must be a SELECT statement
    if ((stmt as any as Node).type !== T_SelectStmt) {
      throw ereport(21, $c, 932, 'checkWellFormedRecursion')(errcode(151388292), errmsg("recursive query \"%s\" must not contain data-modifying statements", cte.ctename), parser_errposition(cstate.pstate, cte.location));
    }
    // Must have top-level UNION
    if (stmt.op !== SETOP_UNION) {
      throw ereport(21, $c, 940, 'checkWellFormedRecursion')(errcode(151388292), errmsg("recursive query \"%s\" does not have the form non-recursive-term UNION [ALL] recursive-term", cte.ctename), parser_errposition(cstate.pstate, cte.location));
    }
    // Really, we should insist that there not be a top-level WITH, since
    // syntactically that would enclose the UNION.  However, we've not
    // done so in the past and it's probably too late to change.  Settle
    // for insisting that WITH not contain a self-reference.  Test this
    // before examining the UNION arms, to avoid issuing confusing errors
    // in such cases.
    if (stmt.withClause) {
      cstate.curitem = i;
      cstate.innerwiths = null;
      cstate.selfrefcount = 0;
      cstate.context = RECURSION_SUBLINK;
      checkWellFormedRecursionWalker(stmt.withClause.ctes as any as Node, cstate);
    }
    // Disallow ORDER BY and similar decoration atop the UNION. These
    // don't make sense because it's impossible to figure out what they
    // mean when we have only part of the recursive query's results. (If
    // we did allow them, we'd have to check for recursive references
    // inside these subtrees.  As for WITH, we have to do this before
    // examining the UNION arms, to avoid issuing confusing errors if
    // there is a recursive reference here.)
    if (stmt.sortClause) {
      throw ereport(21, $c, 975, 'checkWellFormedRecursion')(errcode(1088), errmsg("ORDER BY in a recursive query is not implemented"), parser_errposition(cstate.pstate, exprLocation(stmt.sortClause as any as Node)));
    }
    if (stmt.limitOffset) {
      throw ereport(21, $c, 981, 'checkWellFormedRecursion')(errcode(1088), errmsg("OFFSET in a recursive query is not implemented"), parser_errposition(cstate.pstate, exprLocation(stmt.limitOffset)));
    }
    if (stmt.limitCount) {
      throw ereport(21, $c, 987, 'checkWellFormedRecursion')(errcode(1088), errmsg("LIMIT in a recursive query is not implemented"), parser_errposition(cstate.pstate, exprLocation(stmt.limitCount)));
    }
    if (stmt.lockingClause) {
      throw ereport(21, $c, 993, 'checkWellFormedRecursion')(errcode(1088), errmsg("FOR UPDATE/SHARE in a recursive query is not implemented"), parser_errposition(cstate.pstate, exprLocation(stmt.lockingClause as any as Node)));
    }
    // Now we can get on with checking the UNION operands themselves.
    //
    // The left-hand operand mustn't contain a self-reference at all.
    cstate.curitem = i;
    cstate.innerwiths = null;
    cstate.selfrefcount = 0;
    cstate.context = RECURSION_NONRECURSIVETERM;
    checkWellFormedRecursionWalker(stmt.larg as any as Node, cstate);
    // Right-hand operand should contain one reference in a valid place
    cstate.curitem = i;
    cstate.innerwiths = null;
    cstate.selfrefcount = 0;
    cstate.context = RECURSION_OK;
    checkWellFormedRecursionWalker(stmt.rarg as any as Node, cstate);
    if (cstate.selfrefcount !== 1) {
      // shouldn't happen
      throw elog(21, $c, 1019, 'checkWellFormedRecursion')("missing recursive reference");
    }
  }
}

/** Tree walker function to detect invalid self-references in a recursive query. */
export function checkWellFormedRecursionWalker(node: Node, cstate: CteState): boolean {
  const save_context: number = cstate.context;
  if (node === null) {
    return false;
  }
  if (node.type === T_RangeVar) {
    const rv: RangeVar = node as any as RangeVar;
    // If unqualified name, might be a CTE reference
    if (rv.schemaname === null) {
      let lc: ListCell = null;
      let mycte: CommonTableExpr = null;
      // ... but first see if it's captured by an inner WITH
      for (let lc__state = { l: cstate.innerwiths, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const withlist: List = lc.ptr_value;
        let lc2: ListCell = null;
        for (let lc2__state = { l: withlist, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
          const cte: CommonTableExpr = lc2.ptr_value;
          if (strcmp(rv.relname, cte.ctename) === 0) {
            return false; // yes, so bail out
          }
        }
      }
      // No, could be a reference to the query level we are working on
      mycte = CteItem.at(cstate.items, cstate.curitem).cte;
      if (strcmp(rv.relname, mycte.ctename) === 0) {
        // Found a recursive reference to the active query
        if (cstate.context !== RECURSION_OK) {
          throw ereport(21, $c, 1064, 'checkWellFormedRecursionWalker')(errcode(151388292), errmsg(recursion_errormsgs[cstate.context], mycte.ctename), parser_errposition(cstate.pstate, rv.location));
        }
        // Count references
        if (++cstate.selfrefcount > 1) {
          throw ereport(21, $c, 1072, 'checkWellFormedRecursionWalker')(errcode(151388292), errmsg("recursive reference to query \"%s\" must not appear more than once", mycte.ctename), parser_errposition(cstate.pstate, rv.location));
        }
      }
    }
    return false;
  }
  if (node.type === T_SelectStmt) {
    const stmt: SelectStmt = node as any as SelectStmt;
    let lc: ListCell = null;
    if (stmt.withClause) {
      if (stmt.withClause.recursive) {
        // In the RECURSIVE case, all query names of the WITH are
        // visible to all WITH items as well as the main query. So
        // push them all on, process, pop them all off.
        cstate.innerwiths = lcons(stmt.withClause.ctes, cstate.innerwiths);
        for (let lc__state = { l: stmt.withClause.ctes, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const cte: CommonTableExpr = lc.ptr_value;
          checkWellFormedRecursionWalker(cte.ctequery, cstate);
        }
        checkWellFormedSelectStmt(stmt, cstate);
        cstate.innerwiths = list_delete_first(cstate.innerwiths);
      } else {
        // In the non-RECURSIVE case, query names are visible to the
        // WITH items after them and to the main query.
        cstate.innerwiths = lcons(null, cstate.innerwiths);
        for (let lc__state = { l: stmt.withClause.ctes, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const cte: CommonTableExpr = lc.ptr_value;
          let cell1: ListCell = null;
          checkWellFormedRecursionWalker(cte.ctequery, cstate);
          // note that recursion could mutate innerwiths list
          cell1 = list_head(cstate.innerwiths);
          cell1.ptr_value = lappend(cell1.ptr_value, cte);
        }
        checkWellFormedSelectStmt(stmt, cstate);
        cstate.innerwiths = list_delete_first(cstate.innerwiths);
      }
    } else {
      checkWellFormedSelectStmt(stmt, cstate);
    }
    // We're done examining the SelectStmt
    return false;
  }
  if (node.type === T_WithClause) {
    // Prevent raw_expression_tree_walker from recursing directly into a
    // WITH clause.  We need that to happen only under the control of the
    // code above.
    return false;
  }
  if (node.type === T_JoinExpr) {
    const j: JoinExpr = node as any as JoinExpr;
    switch (j.jointype) {
      case JOIN_INNER:
        checkWellFormedRecursionWalker(j.larg, cstate);
        checkWellFormedRecursionWalker(j.rarg, cstate);
        checkWellFormedRecursionWalker(j.quals, cstate);
        break;
      case JOIN_LEFT:
        checkWellFormedRecursionWalker(j.larg, cstate);
        if (save_context === RECURSION_OK) {
          cstate.context = RECURSION_OUTERJOIN;
        }
        checkWellFormedRecursionWalker(j.rarg, cstate);
        cstate.context = save_context;
        checkWellFormedRecursionWalker(j.quals, cstate);
        break;
      case JOIN_FULL:
        if (save_context === RECURSION_OK) {
          cstate.context = RECURSION_OUTERJOIN;
        }
        checkWellFormedRecursionWalker(j.larg, cstate);
        checkWellFormedRecursionWalker(j.rarg, cstate);
        cstate.context = save_context;
        checkWellFormedRecursionWalker(j.quals, cstate);
        break;
      case JOIN_RIGHT:
        if (save_context === RECURSION_OK) {
          cstate.context = RECURSION_OUTERJOIN;
        }
        checkWellFormedRecursionWalker(j.larg, cstate);
        cstate.context = save_context;
        checkWellFormedRecursionWalker(j.rarg, cstate);
        checkWellFormedRecursionWalker(j.quals, cstate);
        break;
      default:
        throw elog(21, $c, 1178, 'checkWellFormedRecursionWalker')("unrecognized join type: %d", j.jointype | 0);
    }
    return false;
  }
  if (node.type === T_SubLink) {
    const sl: SubLink = node as any as SubLink;
    // we intentionally override outer context, since subquery is
    // independent
    cstate.context = RECURSION_SUBLINK;
    checkWellFormedRecursionWalker(sl.subselect, cstate);
    cstate.context = save_context;
    checkWellFormedRecursionWalker(sl.testexpr, cstate);
    return false;
  }
  return raw_expression_tree_walker_impl(node, checkWellFormedRecursionWalker as any, cstate);
}

/**
 * subroutine for checkWellFormedRecursionWalker: process a SelectStmt
 * without worrying about its WITH clause
 */
export function checkWellFormedSelectStmt(stmt: SelectStmt, cstate: CteState): void {
  const save_context: number = cstate.context;
  if (save_context !== RECURSION_OK) {
    // just recurse without changing state
    raw_expression_tree_walker_impl(stmt as any as Node, checkWellFormedRecursionWalker as any, cstate);
  } else {
    switch (stmt.op) {
      case SETOP_NONE:
      case SETOP_UNION:
        raw_expression_tree_walker_impl(stmt as any as Node, checkWellFormedRecursionWalker as any, cstate);
        break;
      case SETOP_INTERSECT:
        if (stmt.all) {
          cstate.context = RECURSION_INTERSECT;
        }
        checkWellFormedRecursionWalker(stmt.larg as any as Node, cstate);
        checkWellFormedRecursionWalker(stmt.rarg as any as Node, cstate);
        cstate.context = save_context;
        checkWellFormedRecursionWalker(stmt.sortClause as any as Node, cstate);
        checkWellFormedRecursionWalker(stmt.limitOffset, cstate);
        checkWellFormedRecursionWalker(stmt.limitCount, cstate);
        checkWellFormedRecursionWalker(stmt.lockingClause as any as Node, cstate);
        // stmt->withClause is intentionally ignored here
        break;
      case SETOP_EXCEPT:
        if (stmt.all) {
          cstate.context = RECURSION_EXCEPT;
        }
        checkWellFormedRecursionWalker(stmt.larg as any as Node, cstate);
        cstate.context = RECURSION_EXCEPT;
        checkWellFormedRecursionWalker(stmt.rarg as any as Node, cstate);
        cstate.context = save_context;
        checkWellFormedRecursionWalker(stmt.sortClause as any as Node, cstate);
        checkWellFormedRecursionWalker(stmt.limitOffset, cstate);
        checkWellFormedRecursionWalker(stmt.limitCount, cstate);
        checkWellFormedRecursionWalker(stmt.lockingClause as any as Node, cstate);
        // stmt->withClause is intentionally ignored here
        break;
      default:
        throw elog(21, $c, 1266, 'checkWellFormedSelectStmt')("unrecognized set op: %d", stmt.op | 0);
    }
  }
}

// rewriteSearchCycle.c
//   Support for rewriting SEARCH and CYCLE clauses.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/rewrite/rewriteSearchCycle.c
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend, lappend_int, lappend_oid, lcons, list_make1_impl, list_make2_impl } from '../nodes/list.ts';
import { makeAlias, makeConst, makeFromExpr, makeFuncExpr, makeTargetEntry, makeVar, make_opclause } from '../nodes/makefuncs.ts';
import { makeString } from '../nodes/value.ts';
import { makeSortGroupClauseForSetOp } from '../parser/analyze.ts';
import { IncrementVarSublevelsUp } from './rewriteManip.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { RECORD_EQ_OP } from '../../include/catalog/pg_operator_d.ts';
import { BOOLOID, INT8OID, RECORDARRAYOID, RECORDOID } from '../../include/catalog/pg_type_d.ts';
import { CMD_SELECT, T_ArrayExpr, T_CaseExpr, T_CaseWhen, T_FieldSelect, T_List, T_Query, T_RangeTblEntry, T_RangeTblRef, T_RowExpr, T_ScalarArrayOpExpr } from '../../include/nodes/nodes.ts';
import { Query, RTE_CTE, RTE_SUBQUERY, RangeTblEntry } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell, list_nth, list_nth_cell, list_nth_int, list_nth_oid } from '../../include/nodes/pg_list.inline.ts';
import { ArrayExpr, COERCE_EXPLICIT_CALL, COERCE_IMPLICIT_CAST, CaseExpr, CaseWhen, FieldSelect, RangeTblRef, RowExpr, ScalarArrayOpExpr } from '../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { F_ARRAY_CAT, F_INT8INC } from '../../include/utils/fmgroids.ts';
import { $, Ptr, makeNode, toInt16 } from '../../runtime/c.ts';
import { Int64GetDatum } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { CommonTableExpr, SetOperationStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Expr, FuncExpr, TargetEntry, Var } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'rewriteSearchCycle.c';

// Rewrite a CTE with SEARCH or CYCLE clause
//
// Consider a CTE like
//
// WITH RECURSIVE ctename (col1, col2, col3) AS (
//     query1
//   UNION [ALL]
//     SELECT trosl FROM ctename
// )
//
// With a search clause
//
// SEARCH BREADTH FIRST BY col1, col2 SET sqc
//
// the CTE is rewritten to
//
// WITH RECURSIVE ctename (col1, col2, col3, sqc) AS (
//     SELECT col1, col2, col3,               -- original WITH column list
//            ROW(0, col1, col2)              -- initial row of search columns
//       FROM (query1) "*TLOCRN*" (col1, col2, col3)
//   UNION [ALL]
//     SELECT col1, col2, col3,               -- same as above
//            ROW(sqc.depth + 1, col1, col2)  -- count depth
//       FROM (SELECT trosl, ctename.sqc FROM ctename) "*TROCRN*" (col1, col2, col3, sqc)
// )
//
// (This isn't quite legal SQL: sqc.depth is meant to refer to the first
// column of sqc, which has a row type, but the field names are not defined
// here.  Representing this properly in SQL would be more complicated (and the
// SQL standard actually does it in that more complicated way), but the
// internal representation allows us to construct it this way.)
//
// With a search clause
//
// SEARCH DEPTH FIRST BY col1, col2 SET sqc
//
// the CTE is rewritten to
//
// WITH RECURSIVE ctename (col1, col2, col3, sqc) AS (
//     SELECT col1, col2, col3,               -- original WITH column list
//            ARRAY[ROW(col1, col2)]          -- initial row of search columns
//       FROM (query1) "*TLOCRN*" (col1, col2, col3)
//   UNION [ALL]
//     SELECT col1, col2, col3,               -- same as above
//            sqc || ARRAY[ROW(col1, col2)]   -- record rows seen
//       FROM (SELECT trosl, ctename.sqc FROM ctename) "*TROCRN*" (col1, col2, col3, sqc)
// )
//
// With a cycle clause
//
// CYCLE col1, col2 SET cmc TO 'Y' DEFAULT 'N' USING cpa
//
// (cmc = cycle mark column, cpa = cycle path) the CTE is rewritten to
//
// WITH RECURSIVE ctename (col1, col2, col3, cmc, cpa) AS (
//     SELECT col1, col2, col3,               -- original WITH column list
//            'N',                            -- cycle mark default
//            ARRAY[ROW(col1, col2)]          -- initial row of cycle columns
//       FROM (query1) "*TLOCRN*" (col1, col2, col3)
//   UNION [ALL]
//     SELECT col1, col2, col3,               -- same as above
//            CASE WHEN ROW(col1, col2) = ANY (ARRAY[cpa]) THEN 'Y' ELSE 'N' END,  -- compute cycle mark column
//            cpa || ARRAY[ROW(col1, col2)]   -- record rows seen
//       FROM (SELECT trosl, ctename.cmc, ctename.cpa FROM ctename) "*TROCRN*" (col1, col2, col3, cmc, cpa)
//       WHERE cmc <> 'Y'
// )
//
// The expression to compute the cycle mark column in the right-hand query is
// written as
//
// CASE WHEN ROW(col1, col2) IN (SELECT p.* FROM TABLE(cpa) p) THEN cmv ELSE cmd END
//
// in the SQL standard, but in PostgreSQL we can use the scalar-array operator
// expression shown above.
//
// Also, in some of the cases where operators are shown above we actually
// directly produce the underlying function call.
//
// If both a search clause and a cycle clause is specified, then the search
// clause column is added before the cycle clause columns.

/**
 * Make a RowExpr from the specified column names, which have to be among the
 * output columns of the CTE.
 */
export function make_path_rowexpr(cte: CommonTableExpr, col_list: List): RowExpr {
  let rowexpr: RowExpr = null;
  let lc: ListCell = null;
  rowexpr = makeNode(RowExpr, T_RowExpr);
  rowexpr.row_typeid = RECORDOID;
  rowexpr.row_format = COERCE_IMPLICIT_CAST;
  rowexpr.location = -1;
  for (let lc__state = { l: col_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const colname: Ptr = lc.ptr_value.sval;
    for (let i: number = 0; i < list_length(cte.ctecolnames); i++) {
      const colname2: Ptr = list_nth(cte.ctecolnames, i).sval;
      if (strcmp(colname, colname2) === 0) {
        let var_: Var = null;
        var_ = makeVar(1, toInt16(i + 1), list_nth_oid(cte.ctecoltypes, i), list_nth_int(cte.ctecoltypmods, i), list_nth_oid(cte.ctecolcollations, i), 0);
        rowexpr.args = lappend(rowexpr.args, var_);
        rowexpr.colnames = lappend(rowexpr.colnames, makeString(colname));
        break;
      }
    }
  }
  return rowexpr;
}

/**
 * Wrap a RowExpr in an ArrayExpr, for the initial search depth first or cycle
 * row.
 */
export function make_path_initial_array(rowexpr: RowExpr): Expr {
  let arr: ArrayExpr = null;
  arr = makeNode(ArrayExpr, T_ArrayExpr);
  arr.array_typeid = RECORDARRAYOID;
  arr.element_typeid = RECORDOID;
  arr.location = -1;
  arr.elements = list_make1_impl(T_List, list_make_ptr_cell(rowexpr));
  return arr;
}

/**
 * Make an array catenation expression like
 *
 * cpa || ARRAY[ROW(cols)]
 *
 * where the varattno of cpa is provided as path_varattno.
 */
export function make_path_cat_expr(rowexpr: RowExpr, path_varattno: AttrNumber): Expr {
  let arr: ArrayExpr = null;
  let fexpr: FuncExpr = null;
  arr = makeNode(ArrayExpr, T_ArrayExpr);
  arr.array_typeid = RECORDARRAYOID;
  arr.element_typeid = RECORDOID;
  arr.location = -1;
  arr.elements = list_make1_impl(T_List, list_make_ptr_cell(rowexpr));
  fexpr = makeFuncExpr(F_ARRAY_CAT, RECORDARRAYOID, list_make2_impl(T_List, list_make_ptr_cell(makeVar(1, path_varattno, 2287, -1, 0, 0)), list_make_ptr_cell(arr)), InvalidOid, InvalidOid, COERCE_EXPLICIT_CALL);
  return fexpr;
}

/** The real work happens here. */
export function rewriteSearchAndCycle(cte: CommonTableExpr): CommonTableExpr {
  let ctequery: Query = null;
  let sos: SetOperationStmt = null;
  let rti1: number = 0;
  let rti2: number = 0;
  let rte1: RangeTblEntry = null;
  let rte2: RangeTblEntry = null;
  let newrte: RangeTblEntry = null;
  let newq1: Query = null;
  let newq2: Query = null;
  let newsubquery: Query = null;
  let rtr: RangeTblRef = null;
  let search_seq_type: Oid = InvalidOid;
  let sqc_attno: AttrNumber = InvalidAttrNumber;
  let cmc_attno: AttrNumber = InvalidAttrNumber;
  let cpa_attno: AttrNumber = InvalidAttrNumber;
  let tle: TargetEntry = null;
  let cycle_col_rowexpr: RowExpr = null;
  let search_col_rowexpr: RowExpr = null;
  let ewcl: List = null;
  let cte_rtindex: number = -1;
  cte = copyObjectImpl(cte);
  ctequery = cte.ctequery as any as Query;
  // The top level of the CTE's query should be a UNION.  Find the two
  // subqueries.
  sos = ctequery.setOperations as any as SetOperationStmt;
  rti1 = (sos.larg as any as RangeTblRef).rtindex;
  rti2 = (sos.rarg as any as RangeTblRef).rtindex;
  rte1 = list_nth(ctequery.rtable, rti1 - 1);
  rte2 = list_nth(ctequery.rtable, rti2 - 1);
  // We'll need this a few times later.
  if (cte.search_clause) {
    if (cte.search_clause.search_breadth_first) {
      search_seq_type = RECORDOID;
    } else {
      search_seq_type = RECORDARRAYOID;
    }
  }
  // Attribute numbers of the added columns in the CTE's column list
  if (cte.search_clause) {
    sqc_attno = toInt16(list_length(cte.ctecolnames) + 1);
  }
  if (cte.cycle_clause) {
    cmc_attno = toInt16(list_length(cte.ctecolnames) + 1);
    cpa_attno = toInt16(list_length(cte.ctecolnames) + 2);
    if (cte.search_clause) {
      cmc_attno++;
      cpa_attno++;
    }
  }
  // Make new left subquery
  newq1 = makeNode(Query, T_Query);
  newq1.commandType = CMD_SELECT;
  newq1.canSetTag = true;
  newrte = makeNode(RangeTblEntry, T_RangeTblEntry);
  newrte.rtekind = RTE_SUBQUERY;
  newrte.alias = null;
  newrte.eref = makeAlias($("*TLOCRN*"), cte.ctecolnames);
  newsubquery = copyObjectImpl(rte1.subquery);
  IncrementVarSublevelsUp(newsubquery as any as Node, 1, 1);
  newrte.subquery = newsubquery;
  newrte.inFromCl = true;
  newq1.rtable = list_make1_impl(T_List, list_make_ptr_cell(newrte));
  rtr = makeNode(RangeTblRef, T_RangeTblRef);
  rtr.rtindex = 1;
  newq1.jointree = makeFromExpr(list_make1_impl(T_List, list_make_ptr_cell(rtr)), null);
  // Make target list
  for (let i: number = 0; i < list_length(cte.ctecolnames); i++) {
    let var_: Var = null;
    var_ = makeVar(1, toInt16(i + 1), list_nth_oid(cte.ctecoltypes, i), list_nth_int(cte.ctecoltypmods, i), list_nth_oid(cte.ctecolcollations, i), 0);
    tle = makeTargetEntry(var_, toInt16(i + 1), list_nth(cte.ctecolnames, i).sval, false);
    tle.resorigtbl = list_nth(rte1.subquery.targetList, i).resorigtbl;
    tle.resorigcol = list_nth(rte1.subquery.targetList, i).resorigcol;
    newq1.targetList = lappend(newq1.targetList, tle);
  }
  if (cte.search_clause) {
    let texpr: Expr = null;
    search_col_rowexpr = make_path_rowexpr(cte, cte.search_clause.search_col_list);
    if (cte.search_clause.search_breadth_first) {
      search_col_rowexpr.args = lcons(makeConst(INT8OID, -1, InvalidOid, 8, Int64GetDatum(0n), false, true), search_col_rowexpr.args);
      search_col_rowexpr.colnames = lcons(makeString($("*DEPTH*")), search_col_rowexpr.colnames);
      texpr = search_col_rowexpr;
    } else {
      texpr = make_path_initial_array(search_col_rowexpr);
    }
    tle = makeTargetEntry(texpr, toInt16(list_length(newq1.targetList) + 1), cte.search_clause.search_seq_column, false);
    newq1.targetList = lappend(newq1.targetList, tle);
  }
  if (cte.cycle_clause) {
    tle = makeTargetEntry(cte.cycle_clause.cycle_mark_default as any as Expr, toInt16(list_length(newq1.targetList) + 1), cte.cycle_clause.cycle_mark_column, false);
    newq1.targetList = lappend(newq1.targetList, tle);
    cycle_col_rowexpr = make_path_rowexpr(cte, cte.cycle_clause.cycle_col_list);
    tle = makeTargetEntry(make_path_initial_array(cycle_col_rowexpr), toInt16(list_length(newq1.targetList) + 1), cte.cycle_clause.cycle_path_column, false);
    newq1.targetList = lappend(newq1.targetList, tle);
  }
  rte1.subquery = newq1;
  if (cte.search_clause) {
    rte1.eref.colnames = lappend(rte1.eref.colnames, makeString(cte.search_clause.search_seq_column));
  }
  if (cte.cycle_clause) {
    rte1.eref.colnames = lappend(rte1.eref.colnames, makeString(cte.cycle_clause.cycle_mark_column));
    rte1.eref.colnames = lappend(rte1.eref.colnames, makeString(cte.cycle_clause.cycle_path_column));
  }
  // Make new right subquery
  newq2 = makeNode(Query, T_Query);
  newq2.commandType = CMD_SELECT;
  newq2.canSetTag = true;
  newrte = makeNode(RangeTblEntry, T_RangeTblEntry);
  newrte.rtekind = RTE_SUBQUERY;
  ewcl = copyObjectImpl(cte.ctecolnames);
  if (cte.search_clause) {
    ewcl = lappend(ewcl, makeString(cte.search_clause.search_seq_column));
  }
  if (cte.cycle_clause) {
    ewcl = lappend(ewcl, makeString(cte.cycle_clause.cycle_mark_column));
    ewcl = lappend(ewcl, makeString(cte.cycle_clause.cycle_path_column));
  }
  newrte.alias = null;
  newrte.eref = makeAlias($("*TROCRN*"), ewcl);
  // Find the reference to the recursive CTE in the right UNION subquery's
  // range table.  We expect it to be two levels up from the UNION subquery
  // (and must check that to avoid being fooled by sub-WITHs with the same
  // CTE name).  There will not be more than one such reference, because the
  // parser would have rejected that (see checkWellFormedRecursion() in
  // parse_cte.c).  However, the parser doesn't insist that the reference
  // appear in the UNION subquery's topmost range table, so we might fail to
  // find it at all.  That's an unimplemented case for the moment.
  for (let rti: number = 1; rti <= list_length(rte2.subquery.rtable); rti++) {
    const e: RangeTblEntry = list_nth(rte2.subquery.rtable, rti - 1);
    if (e.rtekind === RTE_CTE && strcmp(cte.ctename, e.ctename) === 0 && e.ctelevelsup === 2) {
      cte_rtindex = rti;
      break;
    }
  }
  if (cte_rtindex <= 0) {
    throw ereport(21, $c, 408, 'rewriteSearchAndCycle')(errcode(1088), errmsg("with a SEARCH or CYCLE clause, the recursive reference to WITH query \"%s\" must be at the top level of its right-hand SELECT", cte.ctename));
  }
  newsubquery = copyObjectImpl(rte2.subquery);
  IncrementVarSublevelsUp(newsubquery as any as Node, 1, 1);
  // Add extra columns to target list of subquery of right subquery
  if (cte.search_clause) {
    let var_: Var = null;
    // ctename.sqc
    var_ = makeVar(cte_rtindex, sqc_attno, search_seq_type, -1, InvalidOid, 0);
    tle = makeTargetEntry(var_, toInt16(list_length(newsubquery.targetList) + 1), cte.search_clause.search_seq_column, false);
    newsubquery.targetList = lappend(newsubquery.targetList, tle);
  }
  if (cte.cycle_clause) {
    let var_: Var = null;
    // ctename.cmc
    var_ = makeVar(cte_rtindex, cmc_attno, cte.cycle_clause.cycle_mark_type, cte.cycle_clause.cycle_mark_typmod, cte.cycle_clause.cycle_mark_collation, 0);
    tle = makeTargetEntry(var_, toInt16(list_length(newsubquery.targetList) + 1), cte.cycle_clause.cycle_mark_column, false);
    newsubquery.targetList = lappend(newsubquery.targetList, tle);
    // ctename.cpa
    var_ = makeVar(cte_rtindex, cpa_attno, RECORDARRAYOID, -1, InvalidOid, 0);
    tle = makeTargetEntry(var_, toInt16(list_length(newsubquery.targetList) + 1), cte.cycle_clause.cycle_path_column, false);
    newsubquery.targetList = lappend(newsubquery.targetList, tle);
  }
  newrte.subquery = newsubquery;
  newrte.inFromCl = true;
  newq2.rtable = list_make1_impl(T_List, list_make_ptr_cell(newrte));
  rtr = makeNode(RangeTblRef, T_RangeTblRef);
  rtr.rtindex = 1;
  if (cte.cycle_clause) {
    let expr: Expr = null;
    // Add cmc <> cmv condition
    expr = make_opclause(cte.cycle_clause.cycle_mark_neop, BOOLOID, false, makeVar(1, cmc_attno, cte.cycle_clause.cycle_mark_type, cte.cycle_clause.cycle_mark_typmod, cte.cycle_clause.cycle_mark_collation, 0), cte.cycle_clause.cycle_mark_value as any as Expr, InvalidOid, cte.cycle_clause.cycle_mark_collation);
    newq2.jointree = makeFromExpr(list_make1_impl(T_List, list_make_ptr_cell(rtr)), expr as any as Node);
  } else {
    newq2.jointree = makeFromExpr(list_make1_impl(T_List, list_make_ptr_cell(rtr)), null);
  }
  // Make target list
  for (let i: number = 0; i < list_length(cte.ctecolnames); i++) {
    let var_: Var = null;
    var_ = makeVar(1, toInt16(i + 1), list_nth_oid(cte.ctecoltypes, i), list_nth_int(cte.ctecoltypmods, i), list_nth_oid(cte.ctecolcollations, i), 0);
    tle = makeTargetEntry(var_, toInt16(i + 1), list_nth(cte.ctecolnames, i).sval, false);
    tle.resorigtbl = list_nth(rte2.subquery.targetList, i).resorigtbl;
    tle.resorigcol = list_nth(rte2.subquery.targetList, i).resorigcol;
    newq2.targetList = lappend(newq2.targetList, tle);
  }
  if (cte.search_clause) {
    let texpr: Expr = null;
    if (cte.search_clause.search_breadth_first) {
      let fs: FieldSelect = null;
      let fexpr: FuncExpr = null;
      // ROW(sqc.depth + 1, cols)
      search_col_rowexpr = copyObjectImpl(search_col_rowexpr);
      fs = makeNode(FieldSelect, T_FieldSelect);
      fs.arg = makeVar(1, sqc_attno, RECORDOID, -1, 0, 0);
      fs.fieldnum = 1;
      fs.resulttype = INT8OID;
      fs.resulttypmod = -1;
      fexpr = makeFuncExpr(F_INT8INC, INT8OID, list_make1_impl(T_List, list_make_ptr_cell(fs)), InvalidOid, InvalidOid, COERCE_EXPLICIT_CALL);
      list_nth_cell(search_col_rowexpr.args, 0).ptr_value = fexpr;
      texpr = search_col_rowexpr;
    } else {
      // sqc || ARRAY[ROW(cols)]
      texpr = make_path_cat_expr(search_col_rowexpr, sqc_attno);
    }
    tle = makeTargetEntry(texpr, toInt16(list_length(newq2.targetList) + 1), cte.search_clause.search_seq_column, false);
    newq2.targetList = lappend(newq2.targetList, tle);
  }
  if (cte.cycle_clause) {
    let saoe: ScalarArrayOpExpr = null;
    let caseexpr: CaseExpr = null;
    let casewhen: CaseWhen = null;
    // CASE WHEN ROW(cols) = ANY (ARRAY[cpa]) THEN cmv ELSE cmd END
    saoe = makeNode(ScalarArrayOpExpr, T_ScalarArrayOpExpr);
    saoe.location = -1;
    saoe.opno = RECORD_EQ_OP;
    saoe.useOr = true;
    saoe.args = list_make2_impl(T_List, list_make_ptr_cell(cycle_col_rowexpr), list_make_ptr_cell(makeVar(1, cpa_attno, 2287, -1, 0, 0)));
    caseexpr = makeNode(CaseExpr, T_CaseExpr);
    caseexpr.location = -1;
    caseexpr.casetype = cte.cycle_clause.cycle_mark_type;
    caseexpr.casecollid = cte.cycle_clause.cycle_mark_collation;
    casewhen = makeNode(CaseWhen, T_CaseWhen);
    casewhen.location = -1;
    casewhen.expr = saoe;
    casewhen.result = cte.cycle_clause.cycle_mark_value as any as Expr;
    caseexpr.args = list_make1_impl(T_List, list_make_ptr_cell(casewhen));
    caseexpr.defresult = cte.cycle_clause.cycle_mark_default as any as Expr;
    tle = makeTargetEntry(caseexpr, toInt16(list_length(newq2.targetList) + 1), cte.cycle_clause.cycle_mark_column, false);
    newq2.targetList = lappend(newq2.targetList, tle);
    // cpa || ARRAY[ROW(cols)]
    tle = makeTargetEntry(make_path_cat_expr(cycle_col_rowexpr, cpa_attno), toInt16(list_length(newq2.targetList) + 1), cte.cycle_clause.cycle_path_column, false);
    newq2.targetList = lappend(newq2.targetList, tle);
  }
  rte2.subquery = newq2;
  if (cte.search_clause) {
    rte2.eref.colnames = lappend(rte2.eref.colnames, makeString(cte.search_clause.search_seq_column));
  }
  if (cte.cycle_clause) {
    rte2.eref.colnames = lappend(rte2.eref.colnames, makeString(cte.cycle_clause.cycle_mark_column));
    rte2.eref.colnames = lappend(rte2.eref.colnames, makeString(cte.cycle_clause.cycle_path_column));
  }
  // Add the additional columns to the SetOperationStmt
  if (cte.search_clause) {
    sos.colTypes = lappend_oid(sos.colTypes, search_seq_type);
    sos.colTypmods = lappend_int(sos.colTypmods, -1);
    sos.colCollations = lappend_oid(sos.colCollations, InvalidOid);
    if (!sos.all) {
      sos.groupClauses = lappend(sos.groupClauses, makeSortGroupClauseForSetOp(search_seq_type, true));
    }
  }
  if (cte.cycle_clause) {
    sos.colTypes = lappend_oid(sos.colTypes, cte.cycle_clause.cycle_mark_type);
    sos.colTypmods = lappend_int(sos.colTypmods, cte.cycle_clause.cycle_mark_typmod);
    sos.colCollations = lappend_oid(sos.colCollations, cte.cycle_clause.cycle_mark_collation);
    if (!sos.all) {
      sos.groupClauses = lappend(sos.groupClauses, makeSortGroupClauseForSetOp(cte.cycle_clause.cycle_mark_type, true));
    }
    sos.colTypes = lappend_oid(sos.colTypes, RECORDARRAYOID);
    sos.colTypmods = lappend_int(sos.colTypmods, -1);
    sos.colCollations = lappend_oid(sos.colCollations, InvalidOid);
    if (!sos.all) {
      sos.groupClauses = lappend(sos.groupClauses, makeSortGroupClauseForSetOp(RECORDARRAYOID, true));
    }
  }
  // Add the additional columns to the CTE query's target list
  if (cte.search_clause) {
    ctequery.targetList = lappend(ctequery.targetList, makeTargetEntry(makeVar(1, sqc_attno, search_seq_type, -1, InvalidOid, 0), toInt16(list_length(ctequery.targetList) + 1), cte.search_clause.search_seq_column, false));
  }
  if (cte.cycle_clause) {
    ctequery.targetList = lappend(ctequery.targetList, makeTargetEntry(makeVar(1, cmc_attno, cte.cycle_clause.cycle_mark_type, cte.cycle_clause.cycle_mark_typmod, cte.cycle_clause.cycle_mark_collation, 0), toInt16(list_length(ctequery.targetList) + 1), cte.cycle_clause.cycle_mark_column, false));
    ctequery.targetList = lappend(ctequery.targetList, makeTargetEntry(makeVar(1, cpa_attno, RECORDARRAYOID, -1, InvalidOid, 0), toInt16(list_length(ctequery.targetList) + 1), cte.cycle_clause.cycle_path_column, false));
  }
  // Add the additional columns to the CTE's output columns
  cte.ctecolnames = ewcl;
  if (cte.search_clause) {
    cte.ctecoltypes = lappend_oid(cte.ctecoltypes, search_seq_type);
    cte.ctecoltypmods = lappend_int(cte.ctecoltypmods, -1);
    cte.ctecolcollations = lappend_oid(cte.ctecolcollations, InvalidOid);
  }
  if (cte.cycle_clause) {
    cte.ctecoltypes = lappend_oid(cte.ctecoltypes, cte.cycle_clause.cycle_mark_type);
    cte.ctecoltypmods = lappend_int(cte.ctecoltypmods, cte.cycle_clause.cycle_mark_typmod);
    cte.ctecolcollations = lappend_oid(cte.ctecolcollations, cte.cycle_clause.cycle_mark_collation);
    cte.ctecoltypes = lappend_oid(cte.ctecoltypes, RECORDARRAYOID);
    cte.ctecoltypmods = lappend_int(cte.ctecoltypmods, -1);
    cte.ctecolcollations = lappend_oid(cte.ctecolcollations, InvalidOid);
  }
  return cte;
}

// parse_target.c
//   handle target lists
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/parser/parse_target.c
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry, TupleDescInitEntryCollation } from '../access/common/tupdesc.ts';
import { NameListToString } from '../catalog/namespace.ts';
import { bms_add_member, bms_is_member } from '../nodes/bitmapset.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend, lappend_int, list_concat, list_make1_impl, list_truncate } from '../nodes/list.ts';
import { makeNullConst, makeRangeVar, makeTargetEntry, makeVar } from '../nodes/makefuncs.ts';
import { exprCollation, exprLocation, exprType, exprTypmod } from '../nodes/nodeFuncs.ts';
import { coerce_to_domain, coerce_to_target_type, coerce_type } from './parse_coerce.ts';
import { transformExpr } from './parse_expr.ts';
import { parser_errposition, transformContainerSubscripts, transformContainerType } from './parse_node.ts';
import { GetCTEForRTE, GetNSItemByVar, GetRTEByRangeTablePosn, attnameAttNum, attnumTypeId, errorMissingRTE, expandNSItemAttrs, expandNSItemVars, expandRTE, get_tle_by_resno, markVarForSelectPriv, refnameNamespaceItem } from './parse_relation.ts';
import { typeidTypeRelid } from './parse_type.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { getBaseTypeAndTypmod, get_attnum, get_atttypetypmodcoll, get_database_name, get_typcollation } from '../utils/cache/lsyscache.ts';
import { errcode, errhint, errmsg } from '../utils/error/elog.ts';
import { get_expr_result_tupdesc } from '../utils/fmgr/funcapi.ts';
import { MyDatabaseId } from '../utils/init/globals.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { RECORDOID, TEXTOID, UNKNOWNOID } from '../../include/catalog/pg_type_d.ts';
import { CMD_SELECT, T_A_ArrayExpr, T_A_Expr, T_A_Indices, T_A_Indirection, T_A_Star, T_CaseExpr, T_CaseTestExpr, T_CoalesceExpr, T_CollateClause, T_ColumnRef, T_FieldSelect, T_FieldStore, T_FuncCall, T_GroupingFunc, T_IntList, T_JsonArrayAgg, T_JsonArrayConstructor, T_JsonArrayQueryConstructor, T_JsonFuncExpr, T_JsonObjectAgg, T_JsonObjectConstructor, T_JsonParseExpr, T_JsonScalarExpr, T_JsonSerializeExpr, T_List, T_MergeSupportFunc, T_MinMaxExpr, T_Query, T_ResTarget, T_RowExpr, T_SQLValueFunction, T_SetToDefault, T_String, T_SubLink, T_TypeCast, T_Var, T_XmlExpr, T_XmlSerialize } from '../../include/nodes/nodes.ts';
import { ACL_SELECT, AEXPR_NULLIF, RTE_CTE, RTE_FUNCTION, RTE_GROUP, RTE_JOIN, RTE_NAMEDTUPLESTORE, RTE_RELATION, RTE_RESULT, RTE_SUBQUERY, RTE_TABLEFUNC, RTE_VALUES, ResTarget } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { for_each_cell_setup, list_head, list_last_cell, list_length, list_make_int_cell, list_make_ptr_cell, list_nth, list_nth_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { ALL_SUBLINK, ANY_SUBLINK, ARRAY_SUBLINK, COERCE_IMPLICIT_CAST, COERCION_ASSIGNMENT, COERCION_IMPLICIT, CTE_SUBLINK, CaseTestExpr, EXISTS_SUBLINK, EXPR_SUBLINK, FieldSelect, FieldStore, IS_DOCUMENT, IS_GREATEST, IS_LEAST, IS_XMLCONCAT, IS_XMLELEMENT, IS_XMLFOREST, IS_XMLPARSE, IS_XMLPI, IS_XMLROOT, IS_XMLSERIALIZE, JSON_EXISTS_OP, JSON_QUERY_OP, JSON_VALUE_OP, MULTIEXPR_SUBLINK, ROWCOMPARE_SUBLINK, SVFOP_CURRENT_CATALOG, SVFOP_CURRENT_DATE, SVFOP_CURRENT_ROLE, SVFOP_CURRENT_SCHEMA, SVFOP_CURRENT_TIME, SVFOP_CURRENT_TIMESTAMP, SVFOP_CURRENT_TIMESTAMP_N, SVFOP_CURRENT_TIME_N, SVFOP_CURRENT_USER, SVFOP_LOCALTIME, SVFOP_LOCALTIMESTAMP, SVFOP_LOCALTIMESTAMP_N, SVFOP_LOCALTIME_N, SVFOP_SESSION_USER, SVFOP_USER } from '../../include/nodes/primnodes.ts';
import { EXPR_KIND_INSERT_TARGET, EXPR_KIND_UPDATE_SOURCE, EXPR_KIND_UPDATE_TARGET, ParseState } from '../../include/parser/parse_node.ts';
import { $, Arr, Ptr, makeNode, toInt16 } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { Index } from '../../include/c.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { A_Expr, A_Indirection, CollateClause, ColumnRef, CommonTableExpr, FuncCall, JsonFuncExpr, Query, RTEPermissionInfo, RangeTblEntry, TypeCast } from '../../include/nodes/parsenodes.ts';
import type { ForBothState, ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { CaseExpr, CoercionContext, Expr, MinMaxExpr, SQLValueFunction, SetToDefault, SubLink, SubscriptingRef, TargetEntry, Var, XmlExpr } from '../../include/nodes/primnodes.ts';
import type { String } from '../../include/nodes/value.ts';
import type { ParseExprKind, ParseNamespaceItem } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const CRSERR_NO_RTE: number = 0;
export const CRSERR_WRONG_DB: number = 1;
export const CRSERR_TOO_MANY: number = 2;

/** For error reports. */
const $c = 'parse_target.c';

/**
 * transformTargetEntry()
 * Transform any ordinary "expression-type" node into a targetlist entry.
 * This is exported so that parse_clause.c can generate targetlist entries
 * for ORDER/GROUP BY items that are not already in the targetlist.
 *
 * node    the (untransformed) parse tree for the value expression.
 * expr    the transformed expression, or NULL if caller didn't do it yet.
 * exprKind expression kind (EXPR_KIND_SELECT_TARGET, etc)
 * colname  the column name to be assigned, or NULL if none yet set.
 * resjunk  true if the target should be marked resjunk, ie, it is not
 *     wanted in the final projected tuple.
 */
export function transformTargetEntry(pstate: ParseState, node: Node, expr: Node, exprKind: ParseExprKind, colname: Ptr, resjunk: boolean): TargetEntry {
  // Transform the node if caller didn't do it already
  if (expr === null) {
    // If it's a SetToDefault node and we should allow that, pass it
    // through unmodified.  (transformExpr will throw the appropriate
    // error if we're disallowing it.)
    if (exprKind === EXPR_KIND_UPDATE_SOURCE && node.type === T_SetToDefault) {
      expr = node;
    } else {
      expr = transformExpr(pstate, node, exprKind);
    }
  }
  if (colname === null && !resjunk) {
    // Generate a suitable column name for a column without any explicit
    // 'AS ColumnName' clause.
    colname = FigureColname(node);
  }
  return makeTargetEntry(expr as any as Expr, toInt16(pstate.p_next_resno++), colname, resjunk);
}

/**
 * transformTargetList()
 * Turns a list of ResTarget's into a list of TargetEntry's.
 *
 * This code acts mostly the same for SELECT, UPDATE, or RETURNING lists;
 * the main thing is to transform the given expressions (the "val" fields).
 * The exprKind parameter distinguishes these cases when necessary.
 */
export function transformTargetList(pstate: ParseState, targetlist: List, exprKind: ParseExprKind): List {
  let p_target: List = null;
  let expand_star: boolean = false;
  let o_target: ListCell = null;
  // Shouldn't have any leftover multiassign items at start
  // Expand "something.*" in SELECT and RETURNING, but not UPDATE
  expand_star = exprKind !== EXPR_KIND_UPDATE_SOURCE;
  for (let o_target__state = { l: targetlist, i: 0 } as ForEachState; o_target__state.l !== null && o_target__state.i < o_target__state.l.length ? (o_target = ListCell.at(o_target__state.l.elements, o_target__state.i), 1) : (o_target = null, 0); o_target__state.i++) {
    const res: ResTarget = o_target.ptr_value;
    // Check for "something.*".  Depending on the complexity of the
    // "something", the star could appear as the last field in ColumnRef,
    // or as the last indirection item in A_Indirection.
    if (expand_star) {
      if (res.val.type === T_ColumnRef) {
        const cref: ColumnRef = res.val as any as ColumnRef;
        if (list_last_cell(cref.fields).ptr_value.type === T_A_Star) {
          // It is something.*, expand into multiple items
          p_target = list_concat(p_target, ExpandColumnRefStar(pstate, cref, true));
          continue;
        }
      } else if (res.val.type === T_A_Indirection) {
        const ind: A_Indirection = res.val as any as A_Indirection;
        if (list_last_cell(ind.indirection).ptr_value.type === T_A_Star) {
          // It is something.*, expand into multiple items
          p_target = list_concat(p_target, ExpandIndirectionStar(pstate, ind, true, exprKind));
          continue;
        }
      }
    }
    // Not "something.*", or we want to treat that as a plain whole-row
    // variable, so transform as a single expression
    p_target = lappend(p_target, transformTargetEntry(pstate, res.val, null, exprKind, res.name, false));
  }
  // If any multiassign resjunk items were created, attach them to the end
  // of the targetlist.  This should only happen in an UPDATE tlist.  We
  // don't need to worry about numbering of these items; transformUpdateStmt
  // will set their resnos.
  if (pstate.p_multiassign_exprs) {
    p_target = list_concat(p_target, pstate.p_multiassign_exprs);
    pstate.p_multiassign_exprs = null;
  }
  return p_target;
}

/**
 * transformExpressionList()
 *
 * This is the identical transformation to transformTargetList, except that
 * the input list elements are bare expressions without ResTarget decoration,
 * and the output elements are likewise just expressions without TargetEntry
 * decoration.  Also, we don't expect any multiassign constructs within the
 * list, so there's nothing to do for that.  We use this for ROW() and
 * VALUES() constructs.
 *
 * exprKind is not enough to tell us whether to allow SetToDefault, so
 * an additional flag is needed for that.
 */
export function transformExpressionList(pstate: ParseState, exprlist: List, exprKind: ParseExprKind, allowDefault: boolean): List {
  let result: List = null;
  let lc: ListCell = null;
  for (let lc__state = { l: exprlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let e: Node = lc.ptr_value;
    // Check for "something.*".  Depending on the complexity of the
    // "something", the star could appear as the last field in ColumnRef,
    // or as the last indirection item in A_Indirection.
    if (e.type === T_ColumnRef) {
      const cref: ColumnRef = e as any as ColumnRef;
      if (list_last_cell(cref.fields).ptr_value.type === T_A_Star) {
        // It is something.*, expand into multiple items
        result = list_concat(result, ExpandColumnRefStar(pstate, cref, false));
        continue;
      }
    } else if (e.type === T_A_Indirection) {
      const ind: A_Indirection = e as any as A_Indirection;
      if (list_last_cell(ind.indirection).ptr_value.type === T_A_Star) {
        // It is something.*, expand into multiple items
        result = list_concat(result, ExpandIndirectionStar(pstate, ind, false, exprKind));
        continue;
      }
    }
    // Not "something.*", so transform as a single expression.  If it's a
    // SetToDefault node and we should allow that, pass it through
    // unmodified.  (transformExpr will throw the appropriate error if
    // we're disallowing it.)
    if (allowDefault && e.type === T_SetToDefault) {
    } else {
      // do nothing
      e = transformExpr(pstate, e, exprKind);
    }
    result = lappend(result, e);
  }
  return result;
}

/**
 * resolveTargetListUnknowns()
 *   Convert any unknown-type targetlist entries to type TEXT.
 *
 * We do this after we've exhausted all other ways of identifying the output
 * column types of a query.
 */
export function resolveTargetListUnknowns(pstate: ParseState, targetlist: List): void {
  let l: ListCell = null;
  for (let l__state = { l: targetlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tle: TargetEntry = l.ptr_value;
    const restype: Oid = exprType(tle.expr as any as Node);
    if (restype === UNKNOWNOID) {
      tle.expr = coerce_type(pstate, tle.expr as any as Node, restype, TEXTOID, -1, COERCION_IMPLICIT, COERCE_IMPLICIT_CAST, -1) as any as Expr;
    }
  }
}

/**
 * markTargetListOrigins()
 *   Mark targetlist columns that are simple Vars with the source
 *   table's OID and column number.
 *
 * Currently, this is done only for SELECT targetlists and RETURNING lists,
 * since we only need the info if we are going to send it to the frontend.
 */
export function markTargetListOrigins(pstate: ParseState, targetlist: List): void {
  let l: ListCell = null;
  for (let l__state = { l: targetlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tle: TargetEntry = l.ptr_value;
    markTargetListOrigin(pstate, tle, tle.expr as any as Var, 0);
  }
}

/**
 * markTargetListOrigin()
 *   If 'var' is a Var of a plain relation, mark 'tle' with its origin
 *
 * levelsup is an extra offset to interpret the Var's varlevelsup correctly.
 *
 * Note that we do not drill down into views, but report the view as the
 * column owner.  There's also no need to drill down into joins: if we see
 * a join alias Var, it must be a merged JOIN USING column (or possibly a
 * whole-row Var); that is not a direct reference to any plain table column,
 * so we don't report it.
 */
export function markTargetListOrigin(pstate: ParseState, tle: TargetEntry, var_: Var, levelsup: number): void {
  let netlevelsup: number = 0;
  let rte: RangeTblEntry = null;
  let attnum: AttrNumber = 0;
  if (var_ === null || (var_ as any as Node).type !== T_Var) {
    return;
  }
  netlevelsup = (var_.varlevelsup + (levelsup >>> 0)) >>> 0 | 0;
  rte = GetRTEByRangeTablePosn(pstate, var_.varno, netlevelsup);
  attnum = var_.varattno;
  switch (rte.rtekind) {
    case RTE_RELATION:
      // It's a table or view, report it
      tle.resorigtbl = rte.relid;
      tle.resorigcol = attnum;
      break;
    case RTE_SUBQUERY:
      // Subselect-in-FROM: copy up from the subselect
      if (attnum !== InvalidAttrNumber) {
        const ste: TargetEntry = get_tle_by_resno(rte.subquery.targetList, attnum);
        if (ste === null || ste.resjunk) {
          throw elog(21, $c, 370, 'markTargetListOrigin')("subquery %s does not have attribute %d", rte.eref.aliasname, attnum);
        }
        tle.resorigtbl = ste.resorigtbl;
        tle.resorigcol = ste.resorigcol;
      }
      break;
    case RTE_JOIN:
    case RTE_FUNCTION:
    case RTE_VALUES:
    case RTE_TABLEFUNC:
    case RTE_NAMEDTUPLESTORE:
    case RTE_RESULT:
      // not a simple relation, leave it unmarked
      break;
    case RTE_CTE:
      // CTE reference: copy up from the subquery, if possible. If the
      // RTE is a recursive self-reference then we can't do anything
      // because we haven't finished analyzing it yet. However, it's no
      // big loss because we must be down inside the recursive term of a
      // recursive CTE, and so any markings on the current targetlist
      // are not going to affect the results anyway.
      if (attnum !== InvalidAttrNumber && !rte.self_reference) {
        const cte: CommonTableExpr = GetCTEForRTE(pstate, rte, netlevelsup);
        let ste: TargetEntry = null;
        const tl: List = (cte.ctequery as any as Query).commandType === CMD_SELECT ? (cte.ctequery as any as Query).targetList : (cte.ctequery as any as Query).returningList;
        let extra_cols: number = 0;
        // RTE for CTE will already have the search and cycle columns
        // added, but the subquery won't, so skip looking those up.
        if (cte.search_clause) {
          extra_cols += 1;
        }
        if (cte.cycle_clause) {
          extra_cols += 2;
        }
        if (extra_cols !== 0 && attnum > list_length(tl) && attnum <= list_length(tl) + extra_cols) {
          break;
        }
        ste = get_tle_by_resno(tl, attnum);
        if (ste === null || ste.resjunk) {
          throw elog(21, $c, 416, 'markTargetListOrigin')("CTE %s does not have attribute %d", rte.eref.aliasname, attnum);
        }
        tle.resorigtbl = ste.resorigtbl;
        tle.resorigcol = ste.resorigcol;
      }
      break;
    case RTE_GROUP:
      // We couldn't get here: the RTE_GROUP RTE has not been added
      break;
  }
}

/**
 * transformAssignedExpr()
 * This is used in INSERT and UPDATE statements only.  It prepares an
 * expression for assignment to a column of the target table.
 * This includes coercing the given value to the target column's type
 * (if necessary), and dealing with any subfield names or subscripts
 * attached to the target column itself.  The input expression has
 * already been through transformExpr().
 *
 * pstate    parse state
 * expr      expression to be modified
 * exprKind    indicates which type of statement we're dealing with
 *       (EXPR_KIND_INSERT_TARGET or EXPR_KIND_UPDATE_TARGET)
 * colname    target column name (ie, name of attribute to be assigned to)
 * attrno    target attribute number
 * indirection  subscripts/field names for target column, if any
 * location    error cursor position for the target column, or -1
 *
 * Returns the modified expression.
 *
 * Note: location points at the target column name (SET target or INSERT
 * column name list entry), and must therefore be -1 in an INSERT that
 * omits the column name list.  So we should usually prefer to use
 * exprLocation(expr) for errors that can happen in a default INSERT.
 */
export function transformAssignedExpr(pstate: ParseState, expr: Expr, exprKind: ParseExprKind, colname: Ptr, attrno: number, indirection: List, location: number): Expr {
  const rd: RelationData = pstate.p_target_relation;
  let type_id: Oid = 0; // type of value provided
  let attrtype: Oid = 0; // type of target column
  let attrtypmod: number = 0;
  let attrcollation: Oid = 0; // collation of target column
  let sv_expr_kind: ParseExprKind = 0;
  // Save and restore identity of expression type we're parsing.  We must
  // set p_expr_kind here because we can parse subscripts without going
  // through transformExpr().
  sv_expr_kind = pstate.p_expr_kind;
  pstate.p_expr_kind = exprKind;
  if (attrno <= 0) {
    throw ereport(21, $c, 482, 'transformAssignedExpr')(errcode(1088), errmsg("cannot assign to system column \"%s\"", colname), parser_errposition(pstate, location));
  }
  attrtype = attnumTypeId(rd, attrno);
  attrtypmod = TupleDescAttr(rd.rd_att, attrno - 1).atttypmod;
  attrcollation = TupleDescAttr(rd.rd_att, attrno - 1).attcollation;
  // If the expression is a DEFAULT placeholder, insert the attribute's
  // type/typmod/collation into it so that exprType etc will report the
  // right things.  (We expect that the eventually substituted default
  // expression will in fact have this type and typmod.  The collation
  // likely doesn't matter, but let's set it correctly anyway.)  Also,
  // reject trying to update a subfield or array element with DEFAULT, since
  // there can't be any default for portions of a column.
  if (expr !== null && (expr as any as Node).type === T_SetToDefault) {
    const def: SetToDefault = expr as any as SetToDefault;
    def.typeId = attrtype;
    def.typeMod = attrtypmod;
    def.collation = attrcollation;
    if (indirection) {
      if (list_nth_cell(indirection, 0).ptr_value.type === T_A_Indices) {
        throw ereport(21, $c, 510, 'transformAssignedExpr')(errcode(1088), errmsg("cannot set an array element to DEFAULT"), parser_errposition(pstate, location));
      } else {
        throw ereport(21, $c, 515, 'transformAssignedExpr')(errcode(1088), errmsg("cannot set a subfield to DEFAULT"), parser_errposition(pstate, location));
      }
    }
  }
  // Now we can use exprType() safely.
  type_id = exprType(expr as any as Node);
  // If there is indirection on the target column, prepare an array or
  // subfield assignment expression.  This will generate a new column value
  // that the source value has been inserted into, which can then be placed
  // in the new tuple constructed by INSERT or UPDATE.
  if (indirection) {
    let colVar: Node = null;
    if (exprKind === EXPR_KIND_INSERT_TARGET) {
      // The command is INSERT INTO table (col.something) ... so there
      // is not really a source value to work with. Insert a NULL
      // constant as the source value.
      colVar = makeNullConst(attrtype, attrtypmod, attrcollation) as any as Node;
    } else {
      // Build a Var for the column to be updated.
      let var_: Var = null;
      var_ = makeVar(pstate.p_target_nsitem.p_rtindex, toInt16(attrno), attrtype, attrtypmod, attrcollation, 0);
      var_.location = location;
      colVar = var_ as any as Node;
    }
    expr = transformAssignmentIndirection(pstate, colVar, colname, false, attrtype, attrtypmod, attrcollation, indirection, list_head(indirection), expr as any as Node, COERCION_ASSIGNMENT, location) as any as Expr;
  } else {
    // For normal non-qualified target column, do type checking and
    // coercion.
    const orig_expr: Node = expr as any as Node;
    expr = coerce_to_target_type(pstate, orig_expr, type_id, attrtype, attrtypmod, COERCION_ASSIGNMENT, COERCE_IMPLICIT_CAST, -1) as any as Expr;
    if (expr === null) {
      throw ereport(21, $c, 589, 'transformAssignedExpr')(errcode(67141764), errmsg("column \"%s\" is of type %s but expression is of type %s", colname, format_type_be(attrtype), format_type_be(type_id)), errhint("You will need to rewrite or cast the expression."), parser_errposition(pstate, exprLocation(orig_expr)));
    }
  }
  pstate.p_expr_kind = sv_expr_kind;
  return expr;
}

/**
 * updateTargetListEntry()
 * This is used in UPDATE statements (and ON CONFLICT DO UPDATE)
 * only.  It prepares an UPDATE TargetEntry for assignment to a
 * column of the target table.  This includes coercing the given
 * value to the target column's type (if necessary), and dealing with
 * any subfield names or subscripts attached to the target column
 * itself.
 *
 * pstate    parse state
 * tle      target list entry to be modified
 * colname    target column name (ie, name of attribute to be assigned to)
 * attrno    target attribute number
 * indirection  subscripts/field names for target column, if any
 * location    error cursor position (should point at column name), or -1
 */
export function updateTargetListEntry(pstate: ParseState, tle: TargetEntry, colname: Ptr, attrno: number, indirection: List, location: number): void {
  // Fix up expression as needed
  tle.expr = transformAssignedExpr(pstate, tle.expr, EXPR_KIND_UPDATE_TARGET, colname, attrno, indirection, location);
  // Set the resno to identify the target column --- the rewriter and
  // planner depend on this.  We also set the resname to identify the target
  // column, but this is only for debugging purposes; it should not be
  // relied on.  (In particular, it might be out of date in a stored rule.)
  tle.resno = toInt16(attrno);
  tle.resname = colname;
}

/**
 * Process indirection (field selection or subscripting) of the target
 * column in INSERT/UPDATE/assignment.  This routine recurses for multiple
 * levels of indirection --- but note that several adjacent A_Indices nodes
 * in the indirection list are treated as a single multidimensional subscript
 * operation.
 *
 * In the initial call, basenode is a Var for the target column in UPDATE,
 * or a null Const of the target's type in INSERT, or a Param for the target
 * variable in PL/pgSQL assignment.  In recursive calls, basenode is NULL,
 * indicating that a substitute node should be consed up if needed.
 *
 * targetName is the name of the field or subfield we're assigning to, and
 * targetIsSubscripting is true if we're subscripting it.  These are just for
 * error reporting.
 *
 * targetTypeId, targetTypMod, targetCollation indicate the datatype and
 * collation of the object to be assigned to (initially the target column,
 * later some subobject).
 *
 * indirection is the list of indirection nodes, and indirection_cell is the
 * start of the sublist remaining to process.  When it's NULL, we're done
 * recursing and can just coerce and return the RHS.
 *
 * rhs is the already-transformed value to be assigned; note it has not been
 * coerced to any particular type.
 *
 * ccontext is the coercion level to use while coercing the rhs.  For
 * normal statements it'll be COERCION_ASSIGNMENT, but PL/pgSQL uses
 * a special value.
 *
 * location is the cursor error position for any errors.  (Note: this points
 * to the head of the target clause, eg "foo" in "foo.bar[baz]".  Later we
 * might want to decorate indirection cells with their own location info,
 * in which case the location argument could probably be dropped.)
 */
export function transformAssignmentIndirection(pstate: ParseState, basenode: Node, targetName: Ptr, targetIsSubscripting: boolean, targetTypeId: Oid, targetTypMod: number, targetCollation: Oid, indirection: List, indirection_cell: ListCell, rhs: Node, ccontext: CoercionContext, location: number): Node {
  let result: Node = null;
  let subscripts: List = null;
  let i: ListCell = null;
  if (indirection_cell !== null && basenode === null) {
    // Set up a substitution.  We abuse CaseTestExpr for this.  It's safe
    // to do so because the only nodes that will be above the CaseTestExpr
    // in the finished expression will be FieldStore and SubscriptingRef
    // nodes. (There could be other stuff in the tree, but it will be
    // within other child fields of those node types.)
    const ctest: CaseTestExpr = makeNode(CaseTestExpr, T_CaseTestExpr);
    ctest.typeId = targetTypeId;
    ctest.typeMod = targetTypMod;
    ctest.collation = targetCollation;
    basenode = ctest as any as Node;
  }
  // We have to split any field-selection operations apart from
  // subscripting.  Adjacent A_Indices nodes have to be treated as a single
  // multidimensional subscript operation.
  for (let i__state = for_each_cell_setup(indirection, indirection_cell); i__state.l !== null && i__state.i < i__state.l.length ? (i = ListCell.at(i__state.l.elements, i__state.i), 1) : (i = null, 0); i__state.i++) {
    const n: Node = i.ptr_value;
    if (n.type === T_A_Indices) {
      subscripts = lappend(subscripts, n);
    } else if (n.type === T_A_Star) {
      throw ereport(21, $c, 734, 'transformAssignmentIndirection')(errcode(1088), errmsg("row expansion via \"*\" is not supported here"), parser_errposition(pstate, location));
    } else {
      let fstore: FieldStore = null;
      let baseTypeId: Oid = 0;
      const baseTypeMod = [0];
      let typrelid: Oid = 0;
      let attnum: AttrNumber = 0;
      const fieldTypeId = [0];
      const fieldTypMod = [0];
      const fieldCollation = [0];
      // process subscripts before this field selection
      if (subscripts) {
        // recurse, and then return because we're done
        return transformAssignmentSubscripts(pstate, basenode, targetName, targetTypeId, targetTypMod, targetCollation, subscripts, indirection, i, rhs, ccontext, location);
      }
      // No subscripts, so can process field selection here
      // Look up the composite type, accounting for possibility that
      // what we are given is a domain over composite.
      baseTypeMod[0] = targetTypMod;
      baseTypeId = getBaseTypeAndTypmod(targetTypeId, baseTypeMod);
      typrelid = typeidTypeRelid(baseTypeId);
      if (typrelid === 0) {
        throw ereport(21, $c, 781, 'transformAssignmentIndirection')(errcode(67141764), errmsg("cannot assign to field \"%s\" of column \"%s\" because its type %s is not a composite type", (n as any as String).sval, targetName, format_type_be(targetTypeId)), parser_errposition(pstate, location));
      }
      attnum = get_attnum(typrelid, (n as any as String).sval);
      if (attnum === InvalidAttrNumber) {
        throw ereport(21, $c, 790, 'transformAssignmentIndirection')(errcode(50360452), errmsg("cannot assign to field \"%s\" of column \"%s\" because there is no such column in data type %s", (n as any as String).sval, targetName, format_type_be(targetTypeId)), parser_errposition(pstate, location));
      }
      if (attnum < 0) {
        throw ereport(21, $c, 797, 'transformAssignmentIndirection')(errcode(50360452), errmsg("cannot assign to system column \"%s\"", (n as any as String).sval), parser_errposition(pstate, location));
      }
      get_atttypetypmodcoll(typrelid, attnum, fieldTypeId, fieldTypMod, fieldCollation);
      // recurse to create appropriate RHS for field assign
      rhs = transformAssignmentIndirection(pstate, null, (n as any as String).sval, false, fieldTypeId[0], fieldTypMod[0], fieldCollation[0], indirection, lnext(indirection, i), rhs, ccontext, location);
      // and build a FieldStore node
      fstore = makeNode(FieldStore, T_FieldStore);
      fstore.arg = basenode as any as Expr;
      fstore.newvals = list_make1_impl(T_List, list_make_ptr_cell(rhs));
      fstore.fieldnums = list_make1_impl(T_IntList, list_make_int_cell(attnum));
      fstore.resulttype = baseTypeId;
      // If target is a domain, apply constraints.  Notice that this
      // isn't totally right: the expression tree we build would check
      // the domain's constraints on a composite value with only this
      // one field populated or updated, possibly leading to an unwanted
      // failure.  The rewriter will merge together any subfield
      // assignments to the same table column, resulting in the domain's
      // constraints being checked only once after we've assigned to all
      // the fields that the INSERT or UPDATE means to.
      if (baseTypeId !== targetTypeId) {
        return coerce_to_domain(fstore as any as Node, baseTypeId, baseTypeMod[0], targetTypeId, COERCION_IMPLICIT, COERCE_IMPLICIT_CAST, location, false);
      }
      return fstore as any as Node;
    }
  }
  // process trailing subscripts, if any
  if (subscripts) {
    // recurse, and then return because we're done
    return transformAssignmentSubscripts(pstate, basenode, targetName, targetTypeId, targetTypMod, targetCollation, subscripts, indirection, null, rhs, ccontext, location);
  }
  // base case: just coerce RHS to match target type ID
  result = coerce_to_target_type(pstate, rhs, exprType(rhs), targetTypeId, targetTypMod, ccontext, COERCE_IMPLICIT_CAST, -1);
  if (result === null) {
    if (targetIsSubscripting) {
      throw ereport(21, $c, 879, 'transformAssignmentIndirection')(errcode(67141764), errmsg("subscripted assignment to \"%s\" requires type %s but expression is of type %s", targetName, format_type_be(targetTypeId), format_type_be(exprType(rhs))), errhint("You will need to rewrite or cast the expression."), parser_errposition(pstate, location));
    } else {
      throw ereport(21, $c, 889, 'transformAssignmentIndirection')(errcode(67141764), errmsg("subfield \"%s\" is of type %s but expression is of type %s", targetName, format_type_be(targetTypeId), format_type_be(exprType(rhs))), errhint("You will need to rewrite or cast the expression."), parser_errposition(pstate, location));
    }
  }
  return result;
}

/** helper for transformAssignmentIndirection: process container assignment */
export function transformAssignmentSubscripts(pstate: ParseState, basenode: Node, targetName: Ptr, targetTypeId: Oid, targetTypMod: number, targetCollation: Oid, subscripts: List, indirection: List, next_indirection: ListCell, rhs: Node, ccontext: CoercionContext, location: number): Node {
  let result: Node = null;
  let sbsref: SubscriptingRef = null;
  const containerType = [0];
  const containerTypMod = [0];
  let typeNeeded: Oid = 0;
  let typmodNeeded: number = 0;
  let collationNeeded: Oid = 0;
  // Identify the actual container type involved
  containerType[0] = targetTypeId;
  containerTypMod[0] = targetTypMod;
  transformContainerType(containerType, containerTypMod);
  // Process subscripts and identify required type for RHS
  sbsref = transformContainerSubscripts(pstate, basenode, containerType[0], containerTypMod[0], subscripts, true);
  typeNeeded = sbsref.refrestype;
  typmodNeeded = sbsref.reftypmod;
  // Container normally has same collation as its elements, but there's an
  // exception: we might be subscripting a domain over a container type.  In
  // that case use collation of the base type.  (This is shaky for arbitrary
  // subscripting semantics, but it doesn't matter all that much since we
  // only use this to label the collation of a possible CaseTestExpr.)
  if (containerType[0] === targetTypeId) {
    collationNeeded = targetCollation;
  } else {
    collationNeeded = get_typcollation(containerType[0]);
  }
  // recurse to create appropriate RHS for container assign
  rhs = transformAssignmentIndirection(pstate, null, targetName, true, typeNeeded, typmodNeeded, collationNeeded, indirection, next_indirection, rhs, ccontext, location);
  // Insert the already-properly-coerced RHS into the SubscriptingRef.  Then
  // set refrestype and reftypmod back to the container type's values.
  sbsref.refassgnexpr = rhs as any as Expr;
  sbsref.refrestype = containerType[0];
  sbsref.reftypmod = containerTypMod[0];
  result = sbsref as any as Node;
  // If target was a domain over container, need to coerce up to the domain.
  // As in transformAssignmentIndirection, this coercion is premature if the
  // query assigns to multiple elements of the container; but we'll fix that
  // during query rewrite.
  if (containerType[0] !== targetTypeId) {
    const resulttype: Oid = exprType(result);
    result = coerce_to_target_type(pstate, result, resulttype, targetTypeId, targetTypMod, ccontext, COERCE_IMPLICIT_CAST, -1);
    // can fail if we had int2vector/oidvector, but not for true domains
    if (result === null) {
      throw ereport(21, $c, 1000, 'transformAssignmentSubscripts')(errcode(101744772), errmsg("cannot cast type %s to %s", format_type_be(resulttype), format_type_be(targetTypeId)), parser_errposition(pstate, location));
    }
  }
  return result;
}

/**
 * checkInsertTargets -
 *   generate a list of INSERT column targets if not supplied, or
 *   test supplied column names to make sure they are in target table.
 *   Also return an integer list of the columns' attribute numbers.
 */
export function checkInsertTargets(pstate: ParseState, cols: List, attrnos: Arr<List>): List {
  attrnos[0] = null;
  if (cols === null) {
    // Generate default column list for INSERT.
    const numcol: number = pstate.p_target_relation.rd_rel.relnatts;
    let i: number = 0;
    for (i = 0; i < numcol; i++) {
      let col: ResTarget = null;
      let attr: FormData_pg_attribute = null;
      attr = TupleDescAttr(pstate.p_target_relation.rd_att, i);
      if (attr.attisdropped) {
        continue;
      }
      col = makeNode(ResTarget, T_ResTarget);
      col.name = pstrdup(attr.attname.data);
      col.indirection = null;
      col.val = null;
      col.location = -1;
      cols = lappend(cols, col);
      attrnos[0] = lappend_int(attrnos[0], i + 1);
    }
  } else {
    // Do initial validation of user-supplied INSERT column list.
    let wholecols: Bitmapset = null;
    let partialcols: Bitmapset = null;
    let tl: ListCell = null;
    for (let tl__state = { l: cols, i: 0 } as ForEachState; tl__state.l !== null && tl__state.i < tl__state.l.length ? (tl = ListCell.at(tl__state.l.elements, tl__state.i), 1) : (tl = null, 0); tl__state.i++) {
      const col: ResTarget = tl.ptr_value;
      const name: Ptr = col.name;
      let attrno: number = 0;
      // Lookup column name, ereport on failure
      attrno = attnameAttNum(pstate.p_target_relation, name, false);
      if (attrno === InvalidAttrNumber) {
        throw ereport(21, $c, 1069, 'checkInsertTargets')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", name, pstate.p_target_relation.rd_rel.relname.data), parser_errposition(pstate, col.location));
      }
      // Check for duplicates, but only of whole columns --- we allow
      // INSERT INTO foo (col.subcol1, col.subcol2)
      if (col.indirection === null) {
        // whole column; must not have any other assignment
        if (bms_is_member(attrno, wholecols) || bms_is_member(attrno, partialcols)) {
          throw ereport(21, $c, 1085, 'checkInsertTargets')(errcode(16806020), errmsg("column \"%s\" specified more than once", name), parser_errposition(pstate, col.location));
        }
        wholecols = bms_add_member(wholecols, attrno);
      } else {
        // partial column; must not have any whole assignment
        if (bms_is_member(attrno, wholecols)) {
          throw ereport(21, $c, 1096, 'checkInsertTargets')(errcode(16806020), errmsg("column \"%s\" specified more than once", name), parser_errposition(pstate, col.location));
        }
        partialcols = bms_add_member(partialcols, attrno);
      }
      attrnos[0] = lappend_int(attrnos[0], attrno);
    }
  }
  return cols;
}

/**
 * ExpandColumnRefStar()
 *   Transforms foo.* into a list of expressions or targetlist entries.
 *
 * This handles the case where '*' appears as the last or only item in a
 * ColumnRef.  The code is shared between the case of foo.* at the top level
 * in a SELECT target list (where we want TargetEntry nodes in the result)
 * and foo.* in a ROW() or VALUES() construct (where we want just bare
 * expressions).
 *
 * The referenced columns are marked as requiring SELECT access.
 */
export function ExpandColumnRefStar(pstate: ParseState, cref: ColumnRef, make_target_entry: boolean): List {
  const fields: List = cref.fields;
  const numnames: number = list_length(fields);
  if (numnames === 1) {
    // Target item is a bare '*', expand all tables
    //
    // (e.g., SELECT * FROM emp, dept)
    //
    // Since the grammar only accepts bare '*' at top level of SELECT, we
    // need not handle the make_target_entry==false case here.
    return ExpandAllTables(pstate, cref.location);
  } else {
    // Target item is relation.*, expand that table
    //
    // (e.g., SELECT emp.*, dname FROM emp, dept)
    //
    // Note: this code is a lot like transformColumnRef; it's tempting to
    // call that instead and then replace the resulting whole-row Var with
    // a list of Vars.  However, that would leave us with the relation's
    // selectedCols bitmap showing the whole row as needing select
    // permission, as well as the individual columns.  That would be
    // incorrect (since columns added later shouldn't need select
    // permissions).  We could try to remove the whole-row permission bit
    // after the fact, but duplicating code is less messy.
    let nspname: Ptr = null;
    let relname: Ptr = null;
    let nsitem: ParseNamespaceItem = null;
    const levels_up = [0];
    let crserr: number = CRSERR_NO_RTE;
    // Give the PreParseColumnRefHook, if any, first shot.  If it returns
    // non-null then we should use that expression.
    if (pstate.p_pre_columnref_hook !== null) {
      let node: Node = null;
      node = pstate.p_pre_columnref_hook(pstate, cref);
      if (node !== null) {
        return ExpandRowReference(pstate, node, make_target_entry);
      }
    }
    switch (numnames) {
      case 2:
        relname = list_nth_cell(fields, 0).ptr_value.sval;
        nsitem = refnameNamespaceItem(pstate, nspname, relname, cref.location, levels_up);
        break;
      case 3:
        nspname = list_nth_cell(fields, 0).ptr_value.sval;
        relname = list_nth_cell(fields, 1).ptr_value.sval;
        nsitem = refnameNamespaceItem(pstate, nspname, relname, cref.location, levels_up);
        break;
      case 4:
        {
          const catname: Ptr = list_nth_cell(fields, 0).ptr_value.sval;
          // We check the catalog name and then ignore it.
          if (strcmp(catname, get_database_name(MyDatabaseId)) !== 0) {
            crserr = CRSERR_WRONG_DB;
            break;
          }
          nspname = list_nth_cell(fields, 1).ptr_value.sval;
          relname = list_nth_cell(fields, 2).ptr_value.sval;
          nsitem = refnameNamespaceItem(pstate, nspname, relname, cref.location, levels_up);
          break;
        }
      default:
        crserr = CRSERR_TOO_MANY;
        break;
    }
    // Now give the PostParseColumnRefHook, if any, a chance. We cheat a
    // bit by passing the RangeTblEntry, not a Var, as the planned
    // translation.  (A single Var wouldn't be strictly correct anyway.
    // This convention allows hooks that really care to know what is
    // happening.  It might be better to pass the nsitem, but we'd have to
    // promote that struct to a full-fledged Node type so that callees
    // could identify its type.)
    if (pstate.p_post_columnref_hook !== null) {
      let node: Node = null;
      node = pstate.p_post_columnref_hook(pstate, cref, (nsitem ? nsitem.p_rte : null) as any as Node);
      if (node !== null) {
        if (nsitem !== null) {
          throw ereport(21, $c, 1240, 'ExpandColumnRefStar')(errcode(33583236), errmsg("column reference \"%s\" is ambiguous", NameListToString(cref.fields)), parser_errposition(pstate, cref.location));
        }
        return ExpandRowReference(pstate, node, make_target_entry);
      }
    }
    // Throw error if no translation found.
    if (nsitem === null) {
      switch (crserr) {
        case CRSERR_NO_RTE:
          errorMissingRTE(pstate, makeRangeVar(nspname, relname, cref.location));
          break;
        case CRSERR_WRONG_DB:
          throw ereport(21, $c, 1261, 'ExpandColumnRefStar')(errcode(1088), errmsg("cross-database references are not implemented: %s", NameListToString(cref.fields)), parser_errposition(pstate, cref.location));
          break;
        case CRSERR_TOO_MANY:
          throw ereport(21, $c, 1268, 'ExpandColumnRefStar')(errcode(16801924), errmsg("improper qualified name (too many dotted names): %s", NameListToString(cref.fields)), parser_errposition(pstate, cref.location));
          break;
      }
    }
    // OK, expand the nsitem into fields.
    return ExpandSingleTable(pstate, nsitem, levels_up[0], cref.location, make_target_entry);
  }
}

/**
 * ExpandAllTables()
 *   Transforms '*' (in the target list) into a list of targetlist entries.
 *
 * tlist entries are generated for each relation visible for unqualified
 * column name access.  We do not consider qualified-name-only entries because
 * that would include input tables of aliasless JOINs, NEW/OLD pseudo-entries,
 * etc.
 *
 * The referenced relations/columns are marked as requiring SELECT access.
 */
export function ExpandAllTables(pstate: ParseState, location: number): List {
  let target: List = null;
  let found_table: boolean = false;
  let l: ListCell = null;
  for (let l__state = { l: pstate.p_namespace, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const nsitem: ParseNamespaceItem = l.ptr_value;
    // Ignore table-only items
    if (!nsitem.p_cols_visible) {
      continue;
    }
    // Should not have any lateral-only items when parsing targetlist
    // Remember we found a p_cols_visible item
    found_table = true;
    target = list_concat(target, expandNSItemAttrs(pstate, nsitem, 0, true, location));
  }
  // Check for "SELECT *;".  We do it this way, rather than checking for
  // target == NIL, because we want to allow SELECT * FROM a zero_column
  // table.
  if (!found_table) {
    throw ereport(21, $c, 1329, 'ExpandAllTables')(errcode(16801924), errmsg("SELECT * with no tables specified is not valid"), parser_errposition(pstate, location));
  }
  return target;
}

/**
 * ExpandIndirectionStar()
 *   Transforms foo.* into a list of expressions or targetlist entries.
 *
 * This handles the case where '*' appears as the last item in A_Indirection.
 * The code is shared between the case of foo.* at the top level in a SELECT
 * target list (where we want TargetEntry nodes in the result) and foo.* in
 * a ROW() or VALUES() construct (where we want just bare expressions).
 * For robustness, we use a separate "make_target_entry" flag to control
 * this rather than relying on exprKind.
 */
export function ExpandIndirectionStar(pstate: ParseState, ind: A_Indirection, make_target_entry: boolean, exprKind: ParseExprKind): List {
  let expr: Node = null;
  // Strip off the '*' to create a reference to the rowtype object
  ind = copyObjectImpl(ind);
  ind.indirection = list_truncate(ind.indirection, list_length(ind.indirection) - 1);
  // And transform that
  expr = transformExpr(pstate, ind as any as Node, exprKind);
  // Expand the rowtype expression into individual fields
  return ExpandRowReference(pstate, expr, make_target_entry);
}

/**
 * ExpandSingleTable()
 *   Transforms foo.* into a list of expressions or targetlist entries.
 *
 * This handles the case where foo has been determined to be a simple
 * reference to an RTE, so we can just generate Vars for the expressions.
 *
 * The referenced columns are marked as requiring SELECT access.
 */
export function ExpandSingleTable(pstate: ParseState, nsitem: ParseNamespaceItem, sublevels_up: number, location: number, make_target_entry: boolean): List {
  if (make_target_entry) {
    // expandNSItemAttrs handles permissions marking
    return expandNSItemAttrs(pstate, nsitem, sublevels_up, true, location);
  } else {
    const rte: RangeTblEntry = nsitem.p_rte;
    const perminfo: RTEPermissionInfo = nsitem.p_perminfo;
    let vars_: List = null;
    let l: ListCell = null;
    vars_ = expandNSItemVars(pstate, nsitem, sublevels_up, location, null);
    // Require read access to the table.  This is normally redundant with
    // the markVarForSelectPriv calls below, but not if the table has zero
    // columns.  We need not do anything if the nsitem is for a join: its
    // component tables will have been marked ACL_SELECT when they were
    // added to the rangetable.  (This step changes things only for the
    // target relation of UPDATE/DELETE, which cannot be under a join.)
    if (rte.rtekind === RTE_RELATION) {
      perminfo.requiredPerms = perminfo.requiredPerms | 2n;
    }
    // Require read access to each column
    for (let l__state = { l: vars_, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const var_: Var = l.ptr_value;
      markVarForSelectPriv(pstate, var_);
    }
    return vars_;
  }
}

/**
 * ExpandRowReference()
 *   Transforms foo.* into a list of expressions or targetlist entries.
 *
 * This handles the case where foo is an arbitrary expression of composite
 * type.
 */
export function ExpandRowReference(pstate: ParseState, expr: Node, make_target_entry: boolean): List {
  let result: List = null;
  let tupleDesc: TupleDescData = null;
  let numAttrs: number = 0;
  let i: number = 0;
  // If the rowtype expression is a whole-row Var, we can expand the fields
  // as simple Vars.  Note: if the RTE is a relation, this case leaves us
  // with its RTEPermissionInfo's selectedCols bitmap showing the whole row
  // as needing select permission, as well as the individual columns.
  // However, we can only get here for weird notations like (table.*).*, so
  // it's not worth trying to clean up --- arguably, the permissions marking
  // is correct anyway for such cases.
  if (expr.type === T_Var && (expr as any as Var).varattno === InvalidAttrNumber) {
    const var_: Var = expr as any as Var;
    let nsitem: ParseNamespaceItem = null;
    nsitem = GetNSItemByVar(pstate, var_);
    return ExpandSingleTable(pstate, nsitem, var_.varlevelsup | 0, var_.location, make_target_entry);
  }
  // Otherwise we have to do it the hard way.  Our current implementation is
  // to generate multiple copies of the expression and do FieldSelects.
  // (This can be pretty inefficient if the expression involves nontrivial
  // computation :-(.)
  //
  // Verify it's a composite type, and get the tupdesc.
  // get_expr_result_tupdesc() handles this conveniently.
  //
  // If it's a Var of type RECORD, we have to work even harder: we have to
  // find what the Var refers to, and pass that to get_expr_result_tupdesc.
  // That task is handled by expandRecordVariable().
  if (expr.type === T_Var && (expr as any as Var).vartype === RECORDOID) {
    tupleDesc = expandRecordVariable(pstate, expr as any as Var, 0);
  } else {
    tupleDesc = get_expr_result_tupdesc(expr, false);
  }
  // Generate a list of references to the individual fields
  numAttrs = tupleDesc.natts;
  for (i = 0; i < numAttrs; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(tupleDesc, i);
    let fselect: FieldSelect = null;
    if (att.attisdropped) {
      continue;
    }
    fselect = makeNode(FieldSelect, T_FieldSelect);
    fselect.arg = copyObjectImpl(expr);
    fselect.fieldnum = toInt16(i + 1);
    fselect.resulttype = att.atttypid;
    fselect.resulttypmod = att.atttypmod;
    // save attribute's collation for parse_collate.c
    fselect.resultcollid = att.attcollation;
    if (make_target_entry) {
      // add TargetEntry decoration
      let te: TargetEntry = null;
      te = makeTargetEntry(fselect, toInt16(pstate.p_next_resno++), pstrdup(att.attname.data), false);
      result = lappend(result, te);
    } else {
      result = lappend(result, fselect);
    }
  }
  return result;
}

/**
 * expandRecordVariable
 *   Get the tuple descriptor for a Var of type RECORD, if possible.
 *
 * Since no actual table or view column is allowed to have type RECORD, such
 * a Var must refer to a JOIN or FUNCTION RTE or to a subquery output.  We
 * drill down to find the ultimate defining expression and attempt to infer
 * the tupdesc from it.  We ereport if we can't determine the tupdesc.
 *
 * levelsup is an extra offset to interpret the Var's varlevelsup correctly
 * when recursing.  Outside callers should pass zero.
 */
export function expandRecordVariable(pstate: ParseState, var_: Var, levelsup: number): TupleDescData {
  let tupleDesc: TupleDescData = null;
  let netlevelsup: number = 0;
  let rte: RangeTblEntry = null;
  let attnum: AttrNumber = 0;
  let expr: Node = null;
  // Check my caller didn't mess up
  // Note: it's tempting to use GetNSItemByRangeTablePosn here so that we
  // can use expandNSItemVars instead of expandRTE; but that does not work
  // for some of the recursion cases below, where we have consed up a
  // ParseState that lacks p_namespace data.
  netlevelsup = (var_.varlevelsup + (levelsup >>> 0)) >>> 0 | 0;
  rte = GetRTEByRangeTablePosn(pstate, var_.varno, netlevelsup);
  attnum = var_.varattno;
  if (attnum === InvalidAttrNumber) {
    // Whole-row reference to an RTE, so expand the known fields
    const names = [null] as Arr<List>;
    const vars_ = [null] as Arr<List>;
    let lname: ListCell = null;
    let lvar: ListCell = null;
    let i: number = 0;
    expandRTE(rte, var_.varno, 0, var_.varreturningtype, var_.location, false, names, vars_);
    tupleDesc = CreateTemplateTupleDesc(list_length(vars_[0]));
    i = 1;
    for (let lname__state = { l1: names[0], l2: vars_[0], i: 0 } as ForBothState; (lname = lname__state.l1 !== null && lname__state.i < lname__state.l1.length ? ListCell.at(lname__state.l1.elements, lname__state.i) : null, lvar = lname__state.l2 !== null && lname__state.i < lname__state.l2.length ? ListCell.at(lname__state.l2.elements, lname__state.i) : null, lname !== null && lvar !== null); lname__state.i++) {
      const label: Ptr = lname.ptr_value.sval;
      const varnode: Node = lvar.ptr_value;
      TupleDescInitEntry(tupleDesc, toInt16(i), label, exprType(varnode), exprTypmod(varnode), 0);
      TupleDescInitEntryCollation(tupleDesc, toInt16(i), exprCollation(varnode));
      i++;
    } // lists same length?
    TupleDescFinalize(tupleDesc);
    return tupleDesc;
  }
  expr = var_ as any as Node; // default if we can't drill down
  switch (rte.rtekind) {
    case RTE_RELATION:
    case RTE_VALUES:
    case RTE_NAMEDTUPLESTORE:
    case RTE_RESULT:
      // This case should not occur: a column of a table, values list,
      // or ENR shouldn't have type RECORD.  Fall through and fail (most
      // likely) at the bottom.
      break;
    case RTE_SUBQUERY:
      {
        // Subselect-in-FROM: examine sub-select's output expr
        const ste: TargetEntry = get_tle_by_resno(rte.subquery.targetList, attnum);
        if (ste === null || ste.resjunk) {
          throw elog(21, $c, 1602, 'expandRecordVariable')("subquery %s does not have attribute %d", rte.eref.aliasname, attnum);
        }
        expr = ste.expr as any as Node;
        if (expr.type === T_Var) {
          // Recurse into the sub-select to see what its Var refers
          // to.  We have to build an additional level of ParseState
          // to keep in step with varlevelsup in the subselect;
          // furthermore, the subquery RTE might be from an outer
          // query level, in which case the ParseState for the
          // subselect must have that outer level as parent.
          // this loop must work, since GetRTEByRangeTablePosn did
          for (let level: Index = 0; level < netlevelsup >>> 0; level++) {
            pstate = pstate.parentParseState;
          }
          const mypstate = new ParseState();
          mypstate.parentParseState = pstate;
          mypstate.p_rtable = rte.subquery.rtable;
          // don't bother filling the rest of the fake pstate
          return expandRecordVariable(mypstate, expr as any as Var, 0);
        }
        // else fall through to inspect the expression
      }
      break;
    case RTE_JOIN:
      // Join RTE --- recursively inspect the alias variable
      expr = list_nth(rte.joinaliasvars, attnum - 1);
      // We intentionally don't strip implicit coercions here
      if (expr.type === T_Var) {
        return expandRecordVariable(pstate, expr as any as Var, netlevelsup);
      }
      // else fall through to inspect the expression
      break;
    case RTE_FUNCTION:
      // We couldn't get here unless a function is declared with one of
      // its result columns as RECORD, which is not allowed.
      break;
    case RTE_TABLEFUNC:
      // Table function cannot have columns with RECORD type.
      break;
    case RTE_CTE:
      // CTE reference: examine subquery's output expr
      if (!rte.self_reference) {
        const cte: CommonTableExpr = GetCTEForRTE(pstate, rte, netlevelsup);
        let ste: TargetEntry = null;
        ste = get_tle_by_resno((cte.ctequery as any as Query).commandType === CMD_SELECT ? (cte.ctequery as any as Query).targetList : (cte.ctequery as any as Query).returningList, attnum);
        if (ste === null || ste.resjunk) {
          throw elog(21, $c, 1661, 'expandRecordVariable')("CTE %s does not have attribute %d", rte.eref.aliasname, attnum);
        }
        expr = ste.expr as any as Node;
        if (expr.type === T_Var) {
          // Recurse into the CTE to see what its Var refers to. We
          // have to build an additional level of ParseState to keep
          // in step with varlevelsup in the CTE; furthermore it
          // could be an outer CTE (compare SUBQUERY case above).
          // this loop must work, since GetCTEForRTE did
          for (let level: Index = 0; level < (rte.ctelevelsup + (netlevelsup >>> 0)) >>> 0; level++) {
            pstate = pstate.parentParseState;
          }
          const mypstate = new ParseState();
          mypstate.parentParseState = pstate;
          mypstate.p_rtable = (cte.ctequery as any as Query).rtable;
          // don't bother filling the rest of the fake pstate
          return expandRecordVariable(mypstate, expr as any as Var, 0);
        }
        // else fall through to inspect the expression
      }
      break;
    case RTE_GROUP:
      // We couldn't get here: the RTE_GROUP RTE has not been added.
      break;
  }
  // We now have an expression we can't expand any more, so see if
  // get_expr_result_tupdesc() can do anything with it.
  return get_expr_result_tupdesc(expr, false);
}

/**
 * FigureColname -
 *   if the name of the resulting column is not specified in the target
 *   list, we have to guess a suitable name.  The SQL spec provides some
 *   guidance, but not much...
 *
 * Note that the argument is the *untransformed* parse tree for the target
 * item.  This is a shade easier to work with than the transformed tree.
 */
export function FigureColname(node: Node): Ptr {
  const name = [null] as Arr<Ptr>;
  FigureColnameInternal(node, name);
  if (name[0] !== null) {
    return name[0];
  }
  // default result if we can't guess anything
  return $("?column?");
}

/**
 * FigureIndexColname -
 *   choose the name for an expression column in an index
 *
 * This is actually just like FigureColname, except we return NULL if
 * we can't pick a good name.
 */
export function FigureIndexColname(node: Node): Ptr {
  const name = [null] as Arr<Ptr>;
  FigureColnameInternal(node, name);
  return name[0];
}

/**
 * FigureColnameInternal -
 *   internal workhorse for FigureColname
 *
 * Return value indicates strength of confidence in result:
 *   0 - no information
 *   1 - second-best name choice
 *   2 - good name choice
 * The return value is actually only used internally.
 * If the result isn't zero, *name is set to the chosen name.
 */
export function FigureColnameInternal(node: Node, name: Arr<Ptr>): number {
  let strength: number = 0;
  if (node === null) {
    return strength;
  }
  switch (node.type) {
    case T_ColumnRef:
      {
        let fname: Ptr = null;
        let l: ListCell = null;
        // find last field name, if any, ignoring "*"
        for (let l__state = { l: (node as any as ColumnRef).fields, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          const i: Node = l.ptr_value;
          if (i.type === T_String) {
            fname = (i as any as String).sval;
          }
        }
        if (fname) {
          name[0] = fname;
          return 2;
        }
      }
      break;
    case T_A_Indirection:
      {
        const ind: A_Indirection = node as any as A_Indirection;
        let fname: Ptr = null;
        let l: ListCell = null;
        // find last field name, if any, ignoring "*" and subscripts
        for (let l__state = { l: ind.indirection, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          const i: Node = l.ptr_value;
          if (i.type === T_String) {
            fname = (i as any as String).sval;
          }
        }
        if (fname) {
          name[0] = fname;
          return 2;
        }
        return FigureColnameInternal(ind.arg, name);
      }
      break;
    case T_FuncCall:
      name[0] = list_last_cell((node as any as FuncCall).funcname).ptr_value.sval;
      return 2;
    case T_A_Expr:
      if ((node as any as A_Expr).kind === AEXPR_NULLIF) {
        // make nullif() act like a regular function
        name[0] = $("nullif");
        return 2;
      }
      break;
    case T_TypeCast:
      strength = FigureColnameInternal((node as any as TypeCast).arg, name);
      if (strength <= 1) {
        if ((node as any as TypeCast).typeName !== null) {
          name[0] = list_last_cell((node as any as TypeCast).typeName.names).ptr_value.sval;
          return 1;
        }
      }
      break;
    case T_CollateClause:
      return FigureColnameInternal((node as any as CollateClause).arg, name);
    case T_GroupingFunc:
      // make GROUPING() act like a regular function
      name[0] = $("grouping");
      return 2;
    case T_MergeSupportFunc:
      // make MERGE_ACTION() act like a regular function
      name[0] = $("merge_action");
      return 2;
    case T_SubLink:
      switch ((node as any as SubLink).subLinkType) {
        case EXISTS_SUBLINK:
          name[0] = $("exists");
          return 2;
        case ARRAY_SUBLINK:
          name[0] = $("array");
          return 2;
        case EXPR_SUBLINK:
          {
            // Get column name of the subquery's single target
            const sublink: SubLink = node as any as SubLink;
            const query: Query = sublink.subselect as any as Query;
            // The subquery has probably already been transformed,
            // but let's be careful and check that.  (The reason
            // we can see a transformed subquery here is that
            // transformSubLink is lazy and modifies the SubLink
            // node in-place.)
            if ((query as any as Node).type === T_Query) {
              const te: TargetEntry = list_nth_cell(query.targetList, 0).ptr_value;
              if (te.resname) {
                name[0] = te.resname;
                return 2;
              }
            }
          }
          break;
        // As with other operator-like nodes, these have no names
        case MULTIEXPR_SUBLINK:
        case ALL_SUBLINK:
        case ANY_SUBLINK:
        case ROWCOMPARE_SUBLINK:
        case CTE_SUBLINK:
          break;
      }
      break;
    case T_CaseExpr:
      strength = FigureColnameInternal((node as any as CaseExpr).defresult as any as Node, name);
      if (strength <= 1) {
        name[0] = $("case");
        return 1;
      }
      break;
    case T_A_ArrayExpr:
      // make ARRAY[] act like a function
      name[0] = $("array");
      return 2;
    case T_RowExpr:
      // make ROW() act like a function
      name[0] = $("row");
      return 2;
    case T_CoalesceExpr:
      // make coalesce() act like a regular function
      name[0] = $("coalesce");
      return 2;
    case T_MinMaxExpr:
      // make greatest/least act like a regular function
      switch ((node as any as MinMaxExpr).op) {
        case IS_GREATEST:
          name[0] = $("greatest");
          return 2;
        case IS_LEAST:
          name[0] = $("least");
          return 2;
      }
      break;
    case T_SQLValueFunction:
      // make these act like a function or variable
      switch ((node as any as SQLValueFunction).op) {
        case SVFOP_CURRENT_DATE:
          name[0] = $("current_date");
          return 2;
        case SVFOP_CURRENT_TIME:
        case SVFOP_CURRENT_TIME_N:
          name[0] = $("current_time");
          return 2;
        case SVFOP_CURRENT_TIMESTAMP:
        case SVFOP_CURRENT_TIMESTAMP_N:
          name[0] = $("current_timestamp");
          return 2;
        case SVFOP_LOCALTIME:
        case SVFOP_LOCALTIME_N:
          name[0] = $("localtime");
          return 2;
        case SVFOP_LOCALTIMESTAMP:
        case SVFOP_LOCALTIMESTAMP_N:
          name[0] = $("localtimestamp");
          return 2;
        case SVFOP_CURRENT_ROLE:
          name[0] = $("current_role");
          return 2;
        case SVFOP_CURRENT_USER:
          name[0] = $("current_user");
          return 2;
        case SVFOP_USER:
          name[0] = $("user");
          return 2;
        case SVFOP_SESSION_USER:
          name[0] = $("session_user");
          return 2;
        case SVFOP_CURRENT_CATALOG:
          name[0] = $("current_catalog");
          return 2;
        case SVFOP_CURRENT_SCHEMA:
          name[0] = $("current_schema");
          return 2;
      }
      break;
    case T_XmlExpr:
      // make SQL/XML functions act like a regular function
      switch ((node as any as XmlExpr).op) {
        case IS_XMLCONCAT:
          name[0] = $("xmlconcat");
          return 2;
        case IS_XMLELEMENT:
          name[0] = $("xmlelement");
          return 2;
        case IS_XMLFOREST:
          name[0] = $("xmlforest");
          return 2;
        case IS_XMLPARSE:
          name[0] = $("xmlparse");
          return 2;
        case IS_XMLPI:
          name[0] = $("xmlpi");
          return 2;
        case IS_XMLROOT:
          name[0] = $("xmlroot");
          return 2;
        case IS_XMLSERIALIZE:
          name[0] = $("xmlserialize");
          return 2;
        case IS_DOCUMENT:
          // nothing
          break;
      }
      break;
    case T_XmlSerialize:
      // make XMLSERIALIZE act like a regular function
      name[0] = $("xmlserialize");
      return 2;
    case T_JsonParseExpr:
      // make JSON act like a regular function
      name[0] = $("json");
      return 2;
    case T_JsonScalarExpr:
      // make JSON_SCALAR act like a regular function
      name[0] = $("json_scalar");
      return 2;
    case T_JsonSerializeExpr:
      // make JSON_SERIALIZE act like a regular function
      name[0] = $("json_serialize");
      return 2;
    case T_JsonObjectConstructor:
      // make JSON_OBJECT act like a regular function
      name[0] = $("json_object");
      return 2;
    case T_JsonArrayConstructor:
    case T_JsonArrayQueryConstructor:
      // make JSON_ARRAY act like a regular function
      name[0] = $("json_array");
      return 2;
    case T_JsonObjectAgg:
      // make JSON_OBJECTAGG act like a regular function
      name[0] = $("json_objectagg");
      return 2;
    case T_JsonArrayAgg:
      // make JSON_ARRAYAGG act like a regular function
      name[0] = $("json_arrayagg");
      return 2;
    case T_JsonFuncExpr:
      // make SQL/JSON functions act like a regular function
      switch ((node as any as JsonFuncExpr).op) {
        case JSON_EXISTS_OP:
          name[0] = $("json_exists");
          return 2;
        case JSON_QUERY_OP:
          name[0] = $("json_query");
          return 2;
        case JSON_VALUE_OP:
          name[0] = $("json_value");
          return 2;
        // JSON_TABLE_OP can't happen here.
        default:
          throw elog(21, $c, 2034, 'FigureColnameInternal')("unrecognized JsonExpr op: %d", (node as any as JsonFuncExpr).op | 0);
      }
      break;
    default:
      break;
  }
  return strength;
}

// parse_clause.c
//   handle clauses in parser
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/parser/parse_clause.c
import { table_close } from '../access/table/table.ts';
import { GetTsmRoutine } from '../access/tablesample/tablesample.ts';
import { IsCatalogRelation } from '../catalog/catalog.ts';
import { NameListToString } from '../catalog/namespace.ts';
import { get_relation_constraint_attnos } from '../catalog/pg_constraint.ts';
import { get_opclass_oid } from '../commands/opclasscmds.ts';
import { bms_add_member, bms_add_members, bms_is_member } from '../nodes/bitmapset.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { equal } from '../nodes/equalfuncs.ts';
import { lappend, lappend_int, lappend_oid, list_concat, list_make1_impl, list_make2_impl, list_member_int, list_truncate } from '../nodes/list.ts';
import { makeBoolExpr, makeFuncCall, makeGroupingSet, makeRelabelType, makeSimpleA_Expr, makeVar } from '../nodes/makefuncs.ts';
import { exprCollation, exprLocation, exprType, exprTypmod, strip_implicit_coercions } from '../nodes/nodeFuncs.ts';
import { makeString } from '../nodes/value.ts';
import { get_sortgroupclause_expr, get_sortgroupclause_tle, get_sortgroupref_tle } from '../optimizer/util/tlist.ts';
import { contain_vars_of_level, locate_var_of_level } from '../optimizer/util/var.ts';
import { parse_sub_analyze } from './analyze.ts';
import { SystemFuncName } from './gram.ts';
import { can_coerce_type, coerce_to_boolean, coerce_to_specific_type, coerce_to_specific_type_typmod, coerce_type, select_common_type, select_common_typmod } from './parse_coerce.ts';
import { assign_expr_collations, assign_list_collations } from './parse_collate.ts';
import { ParseExprKindName, transformExpr } from './parse_expr.ts';
import { LookupFuncName } from './parse_func.ts';
import { transformJsonTable } from './parse_jsontable.ts';
import { cancel_parser_errposition_callback, parser_errposition, setup_parser_errposition_callback } from './parse_node.ts';
import { compatible_oper_opid, get_sort_group_operators } from './parse_oper.ts';
import { addNSItemToQuery, addRangeTableEntry, addRangeTableEntryForCTE, addRangeTableEntryForENR, addRangeTableEntryForFunction, addRangeTableEntryForJoin, addRangeTableEntryForRelation, addRangeTableEntryForSubquery, addRangeTableEntryForTableFunc, checkNameSpaceConflicts, colNameToVar, isLockedRefname, markNullableIfNeeded, markVarForSelectPriv, parserOpenTable, scanNameSpaceForCTE, scanNameSpaceForENR } from './parse_relation.ts';
import { FigureColname, transformTargetEntry } from './parse_target.ts';
import { LookupCollation, typenameTypeIdAndMod } from './parse_type.ts';
import { contain_aggs_of_level, contain_windowfuncs, locate_agg_of_level, locate_windowfunc } from '../rewrite/rewriteManip.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { ReleaseCatCacheList } from '../utils/cache/catcache.ts';
import { get_commutator, get_equality_op_for_ordering_op, get_func_rettype, get_ordering_op_properties, get_typcollation, op_hashjoinable } from '../utils/cache/lsyscache.ts';
import { SearchSysCacheList } from '../utils/cache/syscache.ts';
import { errcode, errhint, errmsg, errmsg_plural } from '../utils/error/elog.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { BTINRANGE_PROC } from '../../include/access/nbtree.ts';
import { BTREE_AM_OID } from '../../include/catalog/pg_am_d.ts';
import { FormData_pg_amproc } from '../../include/catalog/pg_amproc.ts';
import { RELKIND_MATVIEW, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION } from '../../include/catalog/pg_class_d.ts';
import { FLOAT8OID, INT4OID, INT8OID, INTERNALOID, TEXTOID, TSM_HANDLEROID, UNKNOWNOID, XMLOID } from '../../include/catalog/pg_type_d.ts';
import { AMPROCNUM } from '../../include/catalog/syscache_ids.ts';
import { CMD_SELECT, JOIN_FULL, JOIN_INNER, JOIN_LEFT, JOIN_RIGHT, LIMIT_OPTION_WITH_TIES, ONCONFLICT_SELECT, ONCONFLICT_UPDATE, T_A_Const, T_CoalesceExpr, T_ColumnRef, T_FuncCall, T_GroupingSet, T_InferenceElem, T_IntList, T_Integer, T_JoinExpr, T_JsonTable, T_List, T_Query, T_RangeFunction, T_RangeSubselect, T_RangeTableFunc, T_RangeTableSample, T_RangeTblRef, T_RangeVar, T_RowExpr, T_SortGroupClause, T_String, T_TableFunc, T_TableSampleClause, T_Var, T_WindowClause } from '../../include/nodes/nodes.ts';
import { ACL_SELECT, AEXPR_OP, ColumnRef, FRAMEOPTION_DEFAULTS, FRAMEOPTION_END_OFFSET, FRAMEOPTION_GROUPS, FRAMEOPTION_RANGE, FRAMEOPTION_ROWS, FRAMEOPTION_START_OFFSET, GROUPING_SET_CUBE, GROUPING_SET_EMPTY, GROUPING_SET_ROLLUP, GROUPING_SET_SETS, GROUPING_SET_SIMPLE, RTE_RELATION, SORTBY_ASC, SORTBY_DEFAULT, SORTBY_DESC, SORTBY_NULLS_DEFAULT, SORTBY_NULLS_FIRST, SORTBY_NULLS_LAST, SORTBY_USING, SortGroupClause, TableSampleClause, WindowClause } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_last_cell, list_length, list_make_int_cell, list_make_ptr_cell, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { AND_EXPR, COERCE_EXPLICIT_CALL, COERCE_IMPLICIT_CAST, COERCION_IMPLICIT, CoalesceExpr, InferenceElem, RangeTblRef, TFT_XMLTABLE, TableFunc, VAR_RETURNING_DEFAULT } from '../../include/nodes/primnodes.ts';
import { EXPR_KIND_DISTINCT_ON, EXPR_KIND_FROM_FUNCTION, EXPR_KIND_FROM_SUBSELECT, EXPR_KIND_GROUP_BY, EXPR_KIND_INDEX_EXPRESSION, EXPR_KIND_INDEX_PREDICATE, EXPR_KIND_JOIN_ON, EXPR_KIND_JOIN_USING, EXPR_KIND_LIMIT, EXPR_KIND_NONE, EXPR_KIND_ORDER_BY, EXPR_KIND_WINDOW_FRAME_GROUPS, EXPR_KIND_WINDOW_FRAME_RANGE, EXPR_KIND_WINDOW_FRAME_ROWS, EXPR_KIND_WINDOW_ORDER, EXPR_KIND_WINDOW_PARTITION, ParseCallbackState, ParseNamespaceColumn, ParseNamespaceItem } from '../../include/parser/parse_node.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { StdRdOptions } from '../../include/utils/rel.ts';
import { $, Arr, Ptr, allocObjs, makeNode, newArray, refAt, toInt16 } from '../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { CompareType } from '../../include/access/cmptype.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TsmRoutine } from '../../include/access/tsmapi.ts';
import type { Index } from '../../include/c.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { JoinType, LimitOption, Node } from '../../include/nodes/nodes.ts';
import type { A_Const, A_Expr, AclMode, CommonTableExpr, FuncCall, GroupingSet, IndexElem, InferClause, JsonTable, OnConflictClause, Query, RTEPermissionInfo, RangeFunction, RangeSubselect, RangeTableFunc, RangeTableFuncCol, RangeTableSample, RangeTblEntry, ResTarget, SortBy, WindowDef } from '../../include/nodes/parsenodes.ts';
import type { ForBothState, ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Expr, JoinExpr, RangeVar, RowExpr, TargetEntry, Var } from '../../include/nodes/primnodes.ts';
import type { Integer, String } from '../../include/nodes/value.ts';
import type { ParseExprKind, ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { CatCList } from '../../include/utils/catcache.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'parse_clause.c';

/**
 * transformFromClause -
 *   Process the FROM clause and add items to the query's range table,
 *   joinlist, and namespace.
 *
 * Note: we assume that the pstate's p_rtable, p_joinlist, and p_namespace
 * lists were initialized to NIL when the pstate was created.
 * We will add onto any entries already present --- this is needed for rule
 * processing, as well as for UPDATE and DELETE.
 */
export function transformFromClause(pstate: ParseState, frmList: List): void {
  let fl: ListCell = null;
  // The grammar will have produced a list of RangeVars, RangeSubselects,
  // RangeFunctions, and/or JoinExprs. Transform each one (possibly adding
  // entries to the rtable), check for duplicate refnames, and then add it
  // to the joinlist and namespace.
  //
  // Note we must process the items left-to-right for proper handling of
  // LATERAL references.
  for (let fl__state = { l: frmList, i: 0 } as ForEachState; fl__state.l !== null && fl__state.i < fl__state.l.length ? (fl = ListCell.at(fl__state.l.elements, fl__state.i), 1) : (fl = null, 0); fl__state.i++) {
    let n: Node = fl.ptr_value;
    const nsitem = [null] as Arr<ParseNamespaceItem>;
    const namespace = [null] as Arr<List>;
    n = transformFromClauseItem(pstate, n, nsitem, namespace);
    checkNameSpaceConflicts(pstate, pstate.p_namespace, namespace[0]);
    // Mark the new namespace items as visible only to LATERAL
    setNamespaceLateralState(namespace[0], true, true);
    pstate.p_joinlist = lappend(pstate.p_joinlist, n);
    pstate.p_namespace = list_concat(pstate.p_namespace, namespace[0]);
  }
  // We're done parsing the FROM list, so make all namespace items
  // unconditionally visible.  Note that this will also reset lateral_only
  // for any namespace items that were already present when we were called;
  // but those should have been that way already.
  setNamespaceLateralState(pstate.p_namespace, false, true);
}

/**
 * setTargetTable
 *   Add the target relation of INSERT/UPDATE/DELETE/MERGE to the range table,
 *   and make the special links to it in the ParseState.
 *
 *   We also open the target relation and acquire a write lock on it.
 *   This must be done before processing the FROM list, in case the target
 *   is also mentioned as a source relation --- we want to be sure to grab
 *   the write lock before any read lock.
 *
 *   If alsoSource is true, add the target to the query's joinlist and
 *   namespace.  For INSERT, we don't want the target to be joined to;
 *   it's a destination of tuples, not a source.  MERGE is actually
 *   both, but we'll add it separately to joinlist and namespace, so
 *   doing nothing (like INSERT) is correct here.  For UPDATE/DELETE,
 *   we do need to scan or join the target.  (NOTE: we do not bother
 *   to check for namespace conflict; we assume that the namespace was
 *   initially empty in these cases.)
 *
 *   Finally, we mark the relation as requiring the permissions specified
 *   by requiredPerms.
 *
 *   Returns the rangetable index of the target relation.
 */
export function setTargetTable(pstate: ParseState, relation: RangeVar, inh: boolean, alsoSource: boolean, requiredPerms: AclMode): number {
  let nsitem: ParseNamespaceItem = null;
  // ENRs hide tables of the same name, so we need to check for them first.
  // In contrast, CTEs don't hide tables (for this purpose).
  if (relation.schemaname === null && scanNameSpaceForENR(pstate, relation.relname)) {
    throw ereport(21, $c, 189, 'setTargetTable')(errcode(1088), errmsg("relation \"%s\" cannot be the target of a modifying statement", relation.relname));
  }
  // Close old target; this could only happen for multi-action rules
  if (pstate.p_target_relation !== null) {
    table_close(pstate.p_target_relation, NoLock);
  }
  // Open target rel and grab suitable lock (which we will hold till end of
  // transaction).
  //
  // free_parsestate() will eventually do the corresponding table_close(),
  // but *not* release the lock.
  pstate.p_target_relation = parserOpenTable(pstate, relation, RowExclusiveLock);
  // Now build an RTE and a ParseNamespaceItem.
  nsitem = addRangeTableEntryForRelation(pstate, pstate.p_target_relation, RowExclusiveLock, relation.alias, inh, false);
  // remember the RTE/nsitem as being the query target
  pstate.p_target_nsitem = nsitem;
  // Override addRangeTableEntry's default ACL_SELECT permissions check, and
  // instead mark target table as requiring exactly the specified
  // permissions.
  //
  // If we find an explicit reference to the rel later during parse
  // analysis, we will add the ACL_SELECT bit back again; see
  // markVarForSelectPriv and its callers.
  nsitem.p_perminfo.requiredPerms = requiredPerms;
  // If UPDATE/DELETE, add table to joinlist and namespace.
  if (alsoSource) {
    addNSItemToQuery(pstate, nsitem, true, true, true);
  }
  return nsitem.p_rtindex;
}

/**
 * Extract all not-in-common columns from column lists of a source table
 *
 * src_nscolumns and src_colnames describe the source table.
 *
 * *src_colnos initially contains the column numbers of the already-merged
 * columns.  We add to it the column number of each additional column.
 * Also append to *res_colnames the name of each additional column,
 * append to *res_colvars a Var for each additional column, and copy the
 * columns' nscolumns data into res_nscolumns[] (which is caller-allocated
 * space that had better be big enough).
 *
 * Returns the number of columns added.
 */
export function extractRemainingColumns(pstate: ParseState, src_nscolumns: ParseNamespaceColumn, src_colnames: List, src_colnos: Arr<List>, res_colnames: Arr<List>, res_colvars: Arr<List>, res_nscolumns: ParseNamespaceColumn): number {
  let colcount: number = 0;
  let prevcols: Bitmapset = null;
  let attnum: number = 0;
  let lc: ListCell = null;
  // While we could just test "list_member_int(*src_colnos, attnum)" to
  // detect already-merged columns in the loop below, that would be O(N^2)
  // for a wide input table.  Instead build a bitmapset of just the merged
  // USING columns, which we won't add to within the main loop.
  prevcols = null;
  for (let lc__state = { l: src_colnos[0], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    prevcols = bms_add_member(prevcols, lc.int_value);
  }
  attnum = 0;
  for (let lc__state = { l: src_colnames, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const colname: Ptr = lc.ptr_value.sval;
    attnum++;
    // Non-dropped and not already merged?
    if (colname.$m.i8[colname.$o] !== 0 /* \x0 */ && !bms_is_member(attnum, prevcols)) {
      // Yes, so emit it as next output column
      src_colnos[0] = lappend_int(src_colnos[0], attnum);
      res_colnames[0] = lappend(res_colnames[0], lc.ptr_value);
      res_colvars[0] = lappend(res_colvars[0], buildVarFromNSColumn(pstate, ParseNamespaceColumn.at(ParseNamespaceColumn.at(src_nscolumns, attnum), -1)));
      // Copy the input relation's nscolumn data for this column
      ParseNamespaceColumn.at(res_nscolumns, colcount).$set(ParseNamespaceColumn.at(src_nscolumns, attnum - 1));
      colcount++;
    }
  }
  return colcount;
}

/**
 * transformJoinUsingClause()
 *   Build a complete ON clause from a partially-transformed USING list.
 *   We are given lists of nodes representing left and right match columns.
 *   Result is a transformed qualification expression.
 */
export function transformJoinUsingClause(pstate: ParseState, leftVars: List, rightVars: List): Node {
  let result: Node = null;
  let andargs: List = null;
  let lvars: ListCell = null;
  let rvars: ListCell = null;
  // We cheat a little bit here by building an untransformed operator tree
  // whose leaves are the already-transformed Vars.  This requires collusion
  // from transformExpr(), which normally could be expected to complain
  // about already-transformed subnodes.  However, this does mean that we
  // have to mark the columns as requiring SELECT privilege for ourselves;
  // transformExpr() won't do it.
  for (let lvars__state = { l1: leftVars, l2: rightVars, i: 0 } as ForBothState; (lvars = lvars__state.l1 !== null && lvars__state.i < lvars__state.l1.length ? ListCell.at(lvars__state.l1.elements, lvars__state.i) : null, rvars = lvars__state.l2 !== null && lvars__state.i < lvars__state.l2.length ? ListCell.at(lvars__state.l2.elements, lvars__state.i) : null, lvars !== null && rvars !== null); lvars__state.i++) {
    const lvar: Var = lvars.ptr_value;
    const rvar: Var = rvars.ptr_value;
    let e: A_Expr = null;
    // Require read access to the join variables
    markVarForSelectPriv(pstate, lvar);
    markVarForSelectPriv(pstate, rvar);
    // Now create the lvar = rvar join condition
    e = makeSimpleA_Expr(AEXPR_OP, $("="), copyObjectImpl(lvar), copyObjectImpl(rvar), -1);
    // Prepare to combine into an AND clause, if multiple join columns
    andargs = lappend(andargs, e);
  }
  // Only need an AND if there's more than one join column
  if (list_length(andargs) === 1) {
    result = list_nth_cell(andargs, 0).ptr_value;
  } else {
    result = makeBoolExpr(AND_EXPR, andargs, -1) as any as Node;
  }
  // Since the references are already Vars, and are certainly from the input
  // relations, we don't have to go through the same pushups that
  // transformJoinOnClause() does.  Just invoke transformExpr() to fix up
  // the operators, and we're done.
  result = transformExpr(pstate, result, EXPR_KIND_JOIN_USING);
  result = coerce_to_boolean(pstate, result, $("JOIN/USING"));
  return result;
}

/**
 * transformJoinOnClause()
 *   Transform the qual conditions for JOIN/ON.
 *   Result is a transformed qualification expression.
 */
export function transformJoinOnClause(pstate: ParseState, j: JoinExpr, namespace: List): Node {
  let result: Node = null;
  let save_namespace: List = null;
  // The namespace that the join expression should see is just the two
  // subtrees of the JOIN plus any outer references from upper pstate
  // levels.  Temporarily set this pstate's namespace accordingly.  (We need
  // not check for refname conflicts, because transformFromClauseItem()
  // already did.)  All namespace items are marked visible regardless of
  // LATERAL state.
  setNamespaceLateralState(namespace, false, true);
  save_namespace = pstate.p_namespace;
  pstate.p_namespace = namespace;
  result = transformWhereClause(pstate, j.quals, EXPR_KIND_JOIN_ON, $("JOIN/ON"));
  pstate.p_namespace = save_namespace;
  return result;
}

/** transformTableEntry --- transform a RangeVar (simple relation reference) */
export function transformTableEntry(pstate: ParseState, r: RangeVar): ParseNamespaceItem {
  // addRangeTableEntry does all the work
  return addRangeTableEntry(pstate, r, r.alias, r.inh, true);
}

/** transformRangeSubselect --- transform a sub-SELECT appearing in FROM */
export function transformRangeSubselect(pstate: ParseState, r: RangeSubselect): ParseNamespaceItem {
  let query: Query = null;
  // Set p_expr_kind to show this parse level is recursing to a subselect.
  // We can't be nested within any expression, so don't need save-restore
  // logic here.
  pstate.p_expr_kind = EXPR_KIND_FROM_SUBSELECT;
  // If the subselect is LATERAL, make lateral_only names of this level
  // visible to it.  (LATERAL can't nest within a single pstate level, so we
  // don't need save/restore logic here.)
  pstate.p_lateral_active = r.lateral;
  // Analyze and transform the subquery.  Note that if the subquery doesn't
  // have an alias, it can't be explicitly selected for locking, but locking
  // might still be required (if there is an all-tables locking clause).
  query = parse_sub_analyze(r.subquery, pstate, null, isLockedRefname(pstate, r.alias === null ? null : r.alias.aliasname), true);
  // Restore state
  pstate.p_lateral_active = false;
  pstate.p_expr_kind = EXPR_KIND_NONE;
  // Check that we got a SELECT.  Anything else should be impossible given
  // restrictions of the grammar, but check anyway.
  if ((query as any as Node).type !== T_Query || query.commandType !== CMD_SELECT) {
    throw elog(21, $c, 448, 'transformRangeSubselect')("unexpected non-SELECT command in subquery in FROM");
  }
  // OK, build an RTE and nsitem for the subquery.
  return addRangeTableEntryForSubquery(pstate, query, r.alias, r.lateral, true);
}

/** transformRangeFunction --- transform a function call appearing in FROM */
export function transformRangeFunction(pstate: ParseState, r: RangeFunction): ParseNamespaceItem {
  let funcexprs: List = null;
  let funcnames: List = null;
  let coldeflists: List = null;
  let is_lateral: boolean = false;
  let lc: ListCell = null;
  // We make lateral_only names of this level visible, whether or not the
  // RangeFunction is explicitly marked LATERAL.  This is needed for SQL
  // spec compliance in the case of UNNEST(), and seems useful on
  // convenience grounds for all functions in FROM.
  //
  // (LATERAL can't nest within a single pstate level, so we don't need
  // save/restore logic here.)
  pstate.p_lateral_active = true;
  // Transform the raw expressions.
  //
  // While transforming, also save function names for possible use as alias
  // and column names.  We use the same transformation rules as for a SELECT
  // output expression.  For a FuncCall node, the result will be the
  // function name, but it is possible for the grammar to hand back other
  // node types.
  //
  // We have to get this info now, because FigureColname only works on raw
  // parsetrees.  Actually deciding what to do with the names is left up to
  // addRangeTableEntryForFunction.
  //
  // Likewise, collect column definition lists if there were any.  But
  // complain if we find one here and the RangeFunction has one too.
  for (let lc__state = { l: r.functions, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const pair: List = lc.ptr_value;
    let fexpr: Node = null;
    let coldeflist: List = null;
    let newfexpr: Node = null;
    let last_srf: Node = null;
    // Disassemble the function-call/column-def-list pairs
    fexpr = list_nth_cell(pair, 0).ptr_value;
    coldeflist = list_nth_cell(pair, 1).ptr_value;
    // If we find a function call unnest() with more than one argument and
    // no special decoration, transform it into separate unnest() calls on
    // each argument.  This is a kluge, for sure, but it's less nasty than
    // other ways of implementing the SQL-standard UNNEST() syntax.
    //
    // If there is any decoration (including a coldeflist), we don't
    // transform, which probably means a no-such-function error later.  We
    // could alternatively throw an error right now, but that doesn't seem
    // tremendously helpful.  If someone is using any such decoration,
    // then they're not using the SQL-standard syntax, and they're more
    // likely expecting an un-tweaked function call.
    //
    // Note: the transformation changes a non-schema-qualified unnest()
    // function name into schema-qualified pg_catalog.unnest().  This
    // choice is also a bit debatable, but it seems reasonable to force
    // use of built-in unnest() when we make this transformation.
    if (fexpr.type === T_FuncCall) {
      const fc: FuncCall = fexpr as any as FuncCall;
      if (list_length(fc.funcname) === 1 && strcmp(list_nth_cell(fc.funcname, 0).ptr_value.sval, $("unnest")) === 0 && list_length(fc.args) > 1 && fc.agg_order === null && fc.agg_filter === null && fc.over === null && !fc.agg_star && !fc.agg_distinct && !fc.func_variadic && coldeflist === null) {
        let lc2: ListCell = null;
        for (let lc2__state = { l: fc.args, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
          const arg: Node = lc2.ptr_value;
          let newfc: FuncCall = null;
          last_srf = pstate.p_last_srf;
          newfc = makeFuncCall(SystemFuncName($("unnest")), list_make1_impl(T_List, list_make_ptr_cell(arg)), COERCE_EXPLICIT_CALL, fc.location);
          newfexpr = transformExpr(pstate, newfc as any as Node, EXPR_KIND_FROM_FUNCTION);
          // nodeFunctionscan.c requires SRFs to be at top level
          if (pstate.p_last_srf !== last_srf && pstate.p_last_srf !== newfexpr) {
            throw ereport(21, $c, 567, 'transformRangeFunction')(errcode(1088), errmsg("set-returning functions must appear at top level of FROM"), parser_errposition(pstate, exprLocation(pstate.p_last_srf)));
          }
          funcexprs = lappend(funcexprs, newfexpr);
          funcnames = lappend(funcnames, FigureColname(newfc as any as Node));
          // coldeflist is empty, so no error is possible
          coldeflists = lappend(coldeflists, coldeflist);
        }
        continue;
        // done with this function item
      }
    }
    // normal case ...
    last_srf = pstate.p_last_srf;
    newfexpr = transformExpr(pstate, fexpr, EXPR_KIND_FROM_FUNCTION);
    // nodeFunctionscan.c requires SRFs to be at top level
    if (pstate.p_last_srf !== last_srf && pstate.p_last_srf !== newfexpr) {
      throw ereport(21, $c, 595, 'transformRangeFunction')(errcode(1088), errmsg("set-returning functions must appear at top level of FROM"), parser_errposition(pstate, exprLocation(pstate.p_last_srf)));
    }
    funcexprs = lappend(funcexprs, newfexpr);
    funcnames = lappend(funcnames, FigureColname(fexpr));
    if (coldeflist !== null && r.coldeflist !== null) {
      throw ereport(21, $c, 607, 'transformRangeFunction')(errcode(16801924), errmsg("multiple column definition lists are not allowed for the same function"), parser_errposition(pstate, exprLocation(r.coldeflist as any as Node)));
    }
    coldeflists = lappend(coldeflists, coldeflist);
  }
  pstate.p_lateral_active = false;
  // We must assign collations now so that the RTE exposes correct collation
  // info for Vars created from it.
  assign_list_collations(pstate, funcexprs);
  // Install the top-level coldeflist if there was one (we already checked
  // that there was no conflicting per-function coldeflist).
  //
  // We only allow this when there's a single function (even after UNNEST
  // expansion) and no WITH ORDINALITY.  The reason for the latter
  // restriction is that it's not real clear whether the ordinality column
  // should be in the coldeflist, and users are too likely to make mistakes
  // in one direction or the other.  Putting the coldeflist inside ROWS
  // FROM() is much clearer in this case.
  if (r.coldeflist) {
    if (list_length(funcexprs) !== 1) {
      if (r.is_rowsfrom) {
        throw ereport(21, $c, 640, 'transformRangeFunction')(errcode(16801924), errmsg("ROWS FROM() with multiple functions cannot have a column definition list"), errhint("Put a separate column definition list for each function inside ROWS FROM()."), parser_errposition(pstate, exprLocation(r.coldeflist as any as Node)));
      } else {
        throw ereport(21, $c, 647, 'transformRangeFunction')(errcode(16801924), errmsg("UNNEST() with multiple arguments cannot have a column definition list"), errhint("Use separate UNNEST() calls inside ROWS FROM(), and attach a column definition list to each one."), parser_errposition(pstate, exprLocation(r.coldeflist as any as Node)));
      }
    }
    if (r.ordinality) {
      throw ereport(21, $c, 655, 'transformRangeFunction')(errcode(16801924), errmsg("WITH ORDINALITY cannot be used with a column definition list"), errhint("Put the column definition list inside ROWS FROM()."), parser_errposition(pstate, exprLocation(r.coldeflist as any as Node)));
    }
    coldeflists = list_make1_impl(T_List, list_make_ptr_cell(r.coldeflist));
  }
  // Mark the RTE as LATERAL if the user said LATERAL explicitly, or if
  // there are any lateral cross-references in it.
  is_lateral = r.lateral || contain_vars_of_level(funcexprs as any as Node, 0);
  // OK, build an RTE and nsitem for the function.
  return addRangeTableEntryForFunction(pstate, funcnames, funcexprs, coldeflists, r, is_lateral, true);
}

/**
 * transformRangeTableFunc -
 *     Transform a raw RangeTableFunc into TableFunc.
 *
 * Transform the namespace clauses, the document-generating expression, the
 * row-generating expression, the column-generating expressions, and the
 * default value expressions.
 */
export function transformRangeTableFunc(pstate: ParseState, rtf: RangeTableFunc): ParseNamespaceItem {
  const tf: TableFunc = makeNode(TableFunc, T_TableFunc);
  let constructName: Ptr = null;
  let docType: Oid = 0;
  let is_lateral: boolean = false;
  let col: ListCell = null;
  let names: Arr<Ptr> = null;
  let colno: number = 0;
  // Currently we only support XMLTABLE here.  See transformJsonTable() for
  // JSON_TABLE support.
  tf.functype = TFT_XMLTABLE;
  constructName = $("XMLTABLE");
  docType = XMLOID;
  // We make lateral_only names of this level visible, whether or not the
  // RangeTableFunc is explicitly marked LATERAL.  This is needed for SQL
  // spec compliance and seems useful on convenience grounds for all
  // functions in FROM.
  //
  // (LATERAL can't nest within a single pstate level, so we don't need
  // save/restore logic here.)
  pstate.p_lateral_active = true;
  // Transform and apply typecast to the row-generating expression ...
  tf.rowexpr = coerce_to_specific_type(pstate, transformExpr(pstate, rtf.rowexpr, EXPR_KIND_FROM_FUNCTION), TEXTOID, constructName);
  assign_expr_collations(pstate, tf.rowexpr);
  // ... and to the document itself
  tf.docexpr = coerce_to_specific_type(pstate, transformExpr(pstate, rtf.docexpr, EXPR_KIND_FROM_FUNCTION), docType, constructName);
  assign_expr_collations(pstate, tf.docexpr);
  // undef ordinality column number
  tf.ordinalitycol = -1;
  // Process column specs
  names = newArray(list_length(rtf.columns), null);
  colno = 0;
  for (let col__state = { l: rtf.columns, i: 0 } as ForEachState; col__state.l !== null && col__state.i < col__state.l.length ? (col = ListCell.at(col__state.l.elements, col__state.i), 1) : (col = null, 0); col__state.i++) {
    const rawc: RangeTableFuncCol = col.ptr_value;
    const typid = [0];
    const typmod = [0];
    let colexpr: Node = null;
    let coldefexpr: Node = null;
    let j: number = 0;
    tf.colnames = lappend(tf.colnames, makeString(pstrdup(rawc.colname)));
    // Determine the type and typmod for the new column. FOR ORDINALITY
    // columns are INTEGER per spec; the others are user-specified.
    if (rawc.for_ordinality) {
      if (tf.ordinalitycol !== -1) {
        throw ereport(21, $c, 760, 'transformRangeTableFunc')(errcode(16801924), errmsg("only one FOR ORDINALITY column is allowed"), parser_errposition(pstate, rawc.location));
      }
      typid[0] = INT4OID;
      typmod[0] = -1;
      tf.ordinalitycol = colno;
    } else {
      if (rawc.typeName.setof) {
        throw ereport(21, $c, 772, 'transformRangeTableFunc')(errcode(101056644), errmsg("column \"%s\" cannot be declared SETOF", rawc.colname), parser_errposition(pstate, rawc.location));
      }
      typenameTypeIdAndMod(pstate, rawc.typeName, typid, typmod);
    }
    tf.coltypes = lappend_oid(tf.coltypes, typid[0]);
    tf.coltypmods = lappend_int(tf.coltypmods, typmod[0]);
    tf.colcollations = lappend_oid(tf.colcollations, get_typcollation(typid[0]));
    // Transform the PATH and DEFAULT expressions
    if (rawc.colexpr) {
      colexpr = coerce_to_specific_type(pstate, transformExpr(pstate, rawc.colexpr, EXPR_KIND_FROM_FUNCTION), TEXTOID, constructName);
      assign_expr_collations(pstate, colexpr);
    } else {
      colexpr = null;
    }
    if (rawc.coldefexpr) {
      coldefexpr = coerce_to_specific_type_typmod(pstate, transformExpr(pstate, rawc.coldefexpr, EXPR_KIND_FROM_FUNCTION), typid[0], typmod[0], constructName);
      assign_expr_collations(pstate, coldefexpr);
    } else {
      coldefexpr = null;
    }
    tf.colexprs = lappend(tf.colexprs, colexpr);
    tf.coldefexprs = lappend(tf.coldefexprs, coldefexpr);
    if (rawc.is_not_null) {
      tf.notnulls = bms_add_member(tf.notnulls, colno);
    }
    // make sure column names are unique
    for (j = 0; j < colno; j++) {
      if (strcmp(names[j], rawc.colname) === 0) {
        throw ereport(21, $c, 821, 'transformRangeTableFunc')(errcode(16801924), errmsg("column name \"%s\" is not unique", rawc.colname), parser_errposition(pstate, rawc.location));
      }
    }
    names[colno] = rawc.colname;
    colno++;
  }
  pfree(names);
  // Namespaces, if any, also need to be transformed
  if (rtf.namespaces !== null) {
    let ns: ListCell = null;
    let lc2: ListCell = null;
    let ns_uris: List = null;
    let ns_names: List = null;
    let default_ns_seen: boolean = false;
    for (let ns__state = { l: rtf.namespaces, i: 0 } as ForEachState; ns__state.l !== null && ns__state.i < ns__state.l.length ? (ns = ListCell.at(ns__state.l.elements, ns__state.i), 1) : (ns = null, 0); ns__state.i++) {
      const r: ResTarget = ns.ptr_value;
      let ns_uri: Node = null;
      ns_uri = transformExpr(pstate, r.val, EXPR_KIND_FROM_FUNCTION);
      ns_uri = coerce_to_specific_type(pstate, ns_uri, TEXTOID, constructName);
      assign_expr_collations(pstate, ns_uri);
      ns_uris = lappend(ns_uris, ns_uri);
      // Verify consistency of name list: no dupes, only one DEFAULT
      if (r.name !== null) {
        for (let lc2__state = { l: ns_names, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
          const ns_node: String = lc2.ptr_value;
          if (ns_node === null) {
            continue;
          }
          if (strcmp(ns_node.sval, r.name) === 0) {
            throw ereport(21, $c, 863, 'transformRangeTableFunc')(errcode(16801924), errmsg("namespace name \"%s\" is not unique", r.name), parser_errposition(pstate, r.location));
          }
        }
      } else {
        if (default_ns_seen) {
          throw ereport(21, $c, 873, 'transformRangeTableFunc')(errcode(16801924), errmsg("only one default namespace is allowed"), parser_errposition(pstate, r.location));
        }
        default_ns_seen = true;
      }
      // We represent DEFAULT by a null pointer
      ns_names = lappend(ns_names, r.name ? makeString(r.name) : null);
    }
    tf.ns_uris = ns_uris;
    tf.ns_names = ns_names;
  }
  tf.location = rtf.location;
  pstate.p_lateral_active = false;
  // Mark the RTE as LATERAL if the user said LATERAL explicitly, or if
  // there are any lateral cross-references in it.
  is_lateral = rtf.lateral || contain_vars_of_level(tf as any as Node, 0);
  return addRangeTableEntryForTableFunc(pstate, tf, rtf.alias, is_lateral, true);
}

/**
 * transformRangeTableSample --- transform a TABLESAMPLE clause
 *
 * Caller has already transformed rts->relation, we just have to validate
 * the remaining fields and create a TableSampleClause node.
 */
export function transformRangeTableSample(pstate: ParseState, rts: RangeTableSample): TableSampleClause {
  let tablesample: TableSampleClause = null;
  let handlerOid: Oid = 0;
  let tsm: TsmRoutine = null;
  let fargs: List = null;
  let larg: ListCell = null;
  let ltyp: ListCell = null;
  const funcargtypes = new Uint32Array(1);
  // To validate the sample method name, look up the handler function, which
  // has the same name, one dummy INTERNAL argument, and a result type of
  // tsm_handler.  (Note: tablesample method names are not schema-qualified
  // in the SQL standard; but since they are just functions to us, we allow
  // schema qualification to resolve any potential ambiguity.)
  funcargtypes[0] = INTERNALOID;
  handlerOid = LookupFuncName(rts.method, 1, funcargtypes, true);
  // we want error to complain about no-such-method, not no-such-function
  if (handlerOid === 0) {
    throw ereport(21, $c, 933, 'transformRangeTableSample')(errcode(67137668), errmsg("tablesample method %s does not exist", NameListToString(rts.method)), parser_errposition(pstate, rts.location));
  }
  // check that handler has correct return type
  if (get_func_rettype(handlerOid) !== TSM_HANDLEROID) {
    throw ereport(21, $c, 941, 'transformRangeTableSample')(errcode(151027844), errmsg("function %s must return type %s", NameListToString(rts.method), "tsm_handler"), parser_errposition(pstate, rts.location));
  }
  // OK, run the handler to get TsmRoutine, for argument type info
  tsm = GetTsmRoutine(handlerOid);
  tablesample = makeNode(TableSampleClause, T_TableSampleClause);
  tablesample.tsmhandler = handlerOid;
  // check user provided the expected number of arguments
  if (list_length(rts.args) !== list_length(tsm.parameterTypes)) {
    throw ereport(21, $c, 955, 'transformRangeTableSample')(errcode(403177602), errmsg_plural($("tablesample method %s requires %d argument, not %d"), $("tablesample method %s requires %d arguments, not %d"), list_length(tsm.parameterTypes), NameListToString(rts.method), list_length(tsm.parameterTypes), list_length(rts.args)), parser_errposition(pstate, rts.location));
  }
  // Transform the arguments, typecasting them as needed.  Note we must also
  // assign collations now, because assign_query_collations() doesn't
  // examine any substructure of RTEs.
  fargs = null;
  for (let larg__state = { l1: rts.args, l2: tsm.parameterTypes, i: 0 } as ForBothState; (larg = larg__state.l1 !== null && larg__state.i < larg__state.l1.length ? ListCell.at(larg__state.l1.elements, larg__state.i) : null, ltyp = larg__state.l2 !== null && larg__state.i < larg__state.l2.length ? ListCell.at(larg__state.l2.elements, larg__state.i) : null, larg !== null && ltyp !== null); larg__state.i++) {
    let arg: Node = larg.ptr_value;
    const argtype: Oid = ltyp.oid_value;
    arg = transformExpr(pstate, arg, EXPR_KIND_FROM_FUNCTION);
    arg = coerce_to_specific_type(pstate, arg, argtype, $("TABLESAMPLE"));
    assign_expr_collations(pstate, arg);
    fargs = lappend(fargs, arg);
  }
  tablesample.args = fargs;
  // Process REPEATABLE (seed)
  if (rts.repeatable !== null) {
    let arg: Node = null;
    if (!tsm.repeatable_across_queries) {
      throw ereport(21, $c, 989, 'transformRangeTableSample')(errcode(1088), errmsg("tablesample method %s does not support REPEATABLE", NameListToString(rts.method)), parser_errposition(pstate, rts.location));
    }
    arg = transformExpr(pstate, rts.repeatable, EXPR_KIND_FROM_FUNCTION);
    arg = coerce_to_specific_type(pstate, arg, FLOAT8OID, $("REPEATABLE"));
    assign_expr_collations(pstate, arg);
    tablesample.repeatable = arg as any as Expr;
  } else {
    tablesample.repeatable = null;
  }
  return tablesample;
}

/**
 * getNSItemForSpecialRelationTypes
 *
 * If given RangeVar refers to a CTE or an EphemeralNamedRelation,
 * build and return an appropriate ParseNamespaceItem, otherwise return NULL
 */
export function getNSItemForSpecialRelationTypes(pstate: ParseState, rv: RangeVar): ParseNamespaceItem {
  let nsitem: ParseNamespaceItem = null;
  let cte: CommonTableExpr = null;
  const levelsup = [0];
  // if it is a qualified name, it can't be a CTE or tuplestore reference
  if (rv.schemaname) {
    return null;
  }
  cte = scanNameSpaceForCTE(pstate, rv.relname, levelsup);
  if (cte) {
    nsitem = addRangeTableEntryForCTE(pstate, cte, levelsup[0], rv, true);
  } else if (scanNameSpaceForENR(pstate, rv.relname)) {
    nsitem = addRangeTableEntryForENR(pstate, rv, true);
  } else {
    nsitem = null;
  }
  return nsitem;
}

/**
 * transformFromClauseItem -
 *   Transform a FROM-clause item, adding any required entries to the
 *   range table list being built in the ParseState, and return the
 *   transformed item ready to include in the joinlist.  Also build a
 *   ParseNamespaceItem list describing the names exposed by this item.
 *   This routine can recurse to handle SQL92 JOIN expressions.
 *
 * The function return value is the node to add to the jointree (a
 * RangeTblRef or JoinExpr).  Additional output parameters are:
 *
 * *top_nsitem: receives the ParseNamespaceItem directly corresponding to the
 * jointree item.  (This is only used during internal recursion, not by
 * outside callers.)
 *
 * *namespace: receives a List of ParseNamespaceItems for the RTEs exposed
 * as table/column names by this item.  (The lateral_only flags in these items
 * are indeterminate and should be explicitly set by the caller before use.)
 */
export function transformFromClauseItem(pstate: ParseState, n: Node, top_nsitem: Arr<ParseNamespaceItem>, namespace: Arr<List>): Node {
  // Guard against stack overflow due to overly deep subtree
  check_stack_depth();
  if (n.type === T_RangeVar) {
    // Plain relation reference, or perhaps a CTE reference
    const rv: RangeVar = n as any as RangeVar;
    let rtr: RangeTblRef = null;
    let nsitem: ParseNamespaceItem = null;
    // Check if it's a CTE or tuplestore reference
    nsitem = getNSItemForSpecialRelationTypes(pstate, rv);
    // if not found above, must be a table reference
    if (nsitem === null) {
      nsitem = transformTableEntry(pstate, rv);
    }
    top_nsitem[0] = nsitem;
    namespace[0] = list_make1_impl(T_List, list_make_ptr_cell(nsitem));
    rtr = makeNode(RangeTblRef, T_RangeTblRef);
    rtr.rtindex = nsitem.p_rtindex;
    return rtr as any as Node;
  } else if (n.type === T_RangeSubselect) {
    // sub-SELECT is like a plain relation
    let rtr: RangeTblRef = null;
    let nsitem: ParseNamespaceItem = null;
    nsitem = transformRangeSubselect(pstate, n as any as RangeSubselect);
    top_nsitem[0] = nsitem;
    namespace[0] = list_make1_impl(T_List, list_make_ptr_cell(nsitem));
    rtr = makeNode(RangeTblRef, T_RangeTblRef);
    rtr.rtindex = nsitem.p_rtindex;
    return rtr as any as Node;
  } else if (n.type === T_RangeFunction) {
    // function is like a plain relation
    let rtr: RangeTblRef = null;
    let nsitem: ParseNamespaceItem = null;
    nsitem = transformRangeFunction(pstate, n as any as RangeFunction);
    top_nsitem[0] = nsitem;
    namespace[0] = list_make1_impl(T_List, list_make_ptr_cell(nsitem));
    rtr = makeNode(RangeTblRef, T_RangeTblRef);
    rtr.rtindex = nsitem.p_rtindex;
    return rtr as any as Node;
  } else if (n.type === T_RangeTableFunc || n.type === T_JsonTable) {
    // table function is like a plain relation
    let rtr: RangeTblRef = null;
    let nsitem: ParseNamespaceItem = null;
    if (n.type === T_JsonTable) {
      nsitem = transformJsonTable(pstate, n as any as JsonTable);
    } else {
      nsitem = transformRangeTableFunc(pstate, n as any as RangeTableFunc);
    }
    top_nsitem[0] = nsitem;
    namespace[0] = list_make1_impl(T_List, list_make_ptr_cell(nsitem));
    rtr = makeNode(RangeTblRef, T_RangeTblRef);
    rtr.rtindex = nsitem.p_rtindex;
    return rtr as any as Node;
  } else if (n.type === T_RangeTableSample) {
    // TABLESAMPLE clause (wrapping some other valid FROM node)
    const rts: RangeTableSample = n as any as RangeTableSample;
    let rel: Node = null;
    let rte: RangeTblEntry = null;
    // Recursively transform the contained relation
    rel = transformFromClauseItem(pstate, rts.relation, top_nsitem, namespace);
    rte = top_nsitem[0].p_rte;
    // We only support this on plain relations and matviews
    if (rte.rtekind !== RTE_RELATION || rte.relkind !== RELKIND_RELATION && rte.relkind !== RELKIND_MATVIEW && rte.relkind !== RELKIND_PARTITIONED_TABLE) {
      throw ereport(21, $c, 1142, 'transformFromClauseItem')(errcode(1088), errmsg("TABLESAMPLE clause can only be applied to tables and materialized views"), parser_errposition(pstate, exprLocation(rts.relation)));
    }
    // Transform TABLESAMPLE details and attach to the RTE
    rte.tablesample = transformRangeTableSample(pstate, rts);
    return rel;
  } else if (n.type === T_JoinExpr) {
    // A newfangled join expression
    const j: JoinExpr = n as any as JoinExpr;
    let nsitem: ParseNamespaceItem = null;
    const l_nsitem = [null] as Arr<ParseNamespaceItem>;
    const r_nsitem = [null] as Arr<ParseNamespaceItem>;
    const l_namespace = [null] as Arr<List>;
    const r_namespace = [null] as Arr<List>;
    let my_namespace: List = null;
    let l_colnames: List = null;
    let r_colnames: List = null;
    const res_colnames = [null] as Arr<List>;
    const l_colnos = [null] as Arr<List>;
    const r_colnos = [null] as Arr<List>;
    const res_colvars = [null] as Arr<List>;
    let l_nscolumns: ParseNamespaceColumn = null;
    let r_nscolumns: ParseNamespaceColumn = null;
    let res_nscolumns: ParseNamespaceColumn = null;
    let res_colindex: number = 0;
    let lateral_ok: boolean = false;
    let sv_namespace_length: number = 0;
    let k: number = 0;
    // Recursively process the left subtree, then the right.  We must do
    // it in this order for correct visibility of LATERAL references.
    j.larg = transformFromClauseItem(pstate, j.larg, l_nsitem, l_namespace);
    // Make the left-side RTEs available for LATERAL access within the
    // right side, by temporarily adding them to the pstate's namespace
    // list.  Per SQL:2008, if the join type is not INNER or LEFT then the
    // left-side names must still be exposed, but it's an error to
    // reference them.  (Stupid design, but that's what it says.)  Hence,
    // we always push them into the namespace, but mark them as not
    // lateral_ok if the jointype is wrong.
    //
    // Notice that we don't require the merged namespace list to be
    // conflict-free.  See the comments for scanNameSpaceForRefname().
    lateral_ok = j.jointype === JOIN_INNER || j.jointype === JOIN_LEFT;
    setNamespaceLateralState(l_namespace[0], true, lateral_ok);
    sv_namespace_length = list_length(pstate.p_namespace);
    pstate.p_namespace = list_concat(pstate.p_namespace, l_namespace[0]);
    // And now we can process the RHS
    j.rarg = transformFromClauseItem(pstate, j.rarg, r_nsitem, r_namespace);
    // Remove the left-side RTEs from the namespace list again
    pstate.p_namespace = list_truncate(pstate.p_namespace, sv_namespace_length);
    // Check for conflicting refnames in left and right subtrees. Must do
    // this because higher levels will assume I hand back a self-
    // consistent namespace list.
    checkNameSpaceConflicts(pstate, l_namespace[0], r_namespace[0]);
    // Generate combined namespace info for possible use below.
    my_namespace = list_concat(l_namespace[0], r_namespace[0]);
    // We'll work from the nscolumns data and eref alias column names for
    // each of the input nsitems.  Note that these include dropped
    // columns, which is helpful because we can keep track of physical
    // input column numbers more easily.
    l_nscolumns = l_nsitem[0].p_nscolumns;
    l_colnames = l_nsitem[0].p_names.colnames;
    r_nscolumns = r_nsitem[0].p_nscolumns;
    r_colnames = r_nsitem[0].p_names.colnames;
    // Natural join does not explicitly specify columns; must generate
    // columns to join. Need to run through the list of columns from each
    // table or join result and match up the column names. Use the first
    // table, and check every column in the second table for a match.
    // (We'll check that the matches were unique later on.) The result of
    // this step is a list of column names just like an explicitly-written
    // USING list.
    if (j.isNatural) {
      let rlist: List = null;
      let lx: ListCell = null;
      let rx: ListCell = null; // shouldn't have USING() too
      for (let lx__state = { l: l_colnames, i: 0 } as ForEachState; lx__state.l !== null && lx__state.i < lx__state.l.length ? (lx = ListCell.at(lx__state.l.elements, lx__state.i), 1) : (lx = null, 0); lx__state.i++) {
        const l_colname: Ptr = lx.ptr_value.sval;
        let m_name: String = null;
        if (l_colname.$m.i8[l_colname.$o] === 0 /* \x0 */) {
          continue;
        }
        // ignore dropped columns
        for (let rx__state = { l: r_colnames, i: 0 } as ForEachState; rx__state.l !== null && rx__state.i < rx__state.l.length ? (rx = ListCell.at(rx__state.l.elements, rx__state.i), 1) : (rx = null, 0); rx__state.i++) {
          const r_colname: Ptr = rx.ptr_value.sval;
          if (strcmp(l_colname, r_colname) === 0) {
            m_name = makeString(l_colname);
            break;
          }
        }
        // matched a right column? then keep as join column...
        if (m_name !== null) {
          rlist = lappend(rlist, m_name);
        }
      }
      j.usingClause = rlist;
    }
    // If a USING clause alias was specified, save the USING columns as
    // its column list.
    if (j.join_using_alias) {
      j.join_using_alias.colnames = j.usingClause;
    }
    // Now transform the join qualifications, if any.
    l_colnos[0] = null;
    r_colnos[0] = null;
    res_colnames[0] = null;
    res_colvars[0] = null;
    // this may be larger than needed, but it's not worth being exact
    res_nscolumns = allocObjs(ParseNamespaceColumn, list_length(l_colnames) + list_length(r_colnames));
    res_colindex = 0;
    if (j.usingClause) {
      // JOIN/USING (or NATURAL JOIN, as transformed above). Transform
      // the list into an explicit ON-condition.
      const ucols: List = j.usingClause;
      let l_usingvars: List = null;
      let r_usingvars: List = null;
      let ucol: ListCell = null; // shouldn't have ON() too
      for (let ucol__state = { l: ucols, i: 0 } as ForEachState; ucol__state.l !== null && ucol__state.i < ucol__state.l.length ? (ucol = ListCell.at(ucol__state.l.elements, ucol__state.i), 1) : (ucol = null, 0); ucol__state.i++) {
        const u_colname: Ptr = ucol.ptr_value.sval;
        let col: ListCell = null;
        let ndx: number = 0;
        let l_index: number = -1;
        let r_index: number = -1;
        let l_colvar: Var = null;
        let r_colvar: Var = null;
        // Check for USING(foo,foo)
        for (let col__state = { l: res_colnames[0], i: 0 } as ForEachState; col__state.l !== null && col__state.i < col__state.l.length ? (col = ListCell.at(col__state.l.elements, col__state.i), 1) : (col = null, 0); col__state.i++) {
          const res_colname: Ptr = col.ptr_value.sval;
          if (strcmp(res_colname, u_colname) === 0) {
            throw ereport(21, $c, 1329, 'transformFromClauseItem')(errcode(16806020), errmsg("column name \"%s\" appears more than once in USING clause", u_colname));
          }
        }
        // Find it in left input
        ndx = 0;
        for (let col__state = { l: l_colnames, i: 0 } as ForEachState; col__state.l !== null && col__state.i < col__state.l.length ? (col = ListCell.at(col__state.l.elements, col__state.i), 1) : (col = null, 0); col__state.i++) {
          const l_colname: Ptr = col.ptr_value.sval;
          if (strcmp(l_colname, u_colname) === 0) {
            if (l_index >= 0) {
              throw ereport(21, $c, 1344, 'transformFromClauseItem')(errcode(33583236), errmsg("common column name \"%s\" appears more than once in left table", u_colname));
            }
            l_index = ndx;
          }
          ndx++;
        }
        if (l_index < 0) {
          throw ereport(21, $c, 1353, 'transformFromClauseItem')(errcode(50360452), errmsg("column \"%s\" specified in USING clause does not exist in left table", u_colname));
        }
        l_colnos[0] = lappend_int(l_colnos[0], l_index + 1);
        // Find it in right input
        ndx = 0;
        for (let col__state = { l: r_colnames, i: 0 } as ForEachState; col__state.l !== null && col__state.i < col__state.l.length ? (col = ListCell.at(col__state.l.elements, col__state.i), 1) : (col = null, 0); col__state.i++) {
          const r_colname: Ptr = col.ptr_value.sval;
          if (strcmp(r_colname, u_colname) === 0) {
            if (r_index >= 0) {
              throw ereport(21, $c, 1368, 'transformFromClauseItem')(errcode(33583236), errmsg("common column name \"%s\" appears more than once in right table", u_colname));
            }
            r_index = ndx;
          }
          ndx++;
        }
        if (r_index < 0) {
          throw ereport(21, $c, 1377, 'transformFromClauseItem')(errcode(50360452), errmsg("column \"%s\" specified in USING clause does not exist in right table", u_colname));
        }
        r_colnos[0] = lappend_int(r_colnos[0], r_index + 1);
        // Build Vars to use in the generated JOIN ON clause
        l_colvar = buildVarFromNSColumn(pstate, ParseNamespaceColumn.at(l_nscolumns, l_index));
        l_usingvars = lappend(l_usingvars, l_colvar);
        r_colvar = buildVarFromNSColumn(pstate, ParseNamespaceColumn.at(r_nscolumns, r_index));
        r_usingvars = lappend(r_usingvars, r_colvar);
        // While we're here, add column names to the res_colnames
        // list.  It's a bit ugly to do this here while the
        // corresponding res_colvars entries are not made till later,
        // but doing this later would require an additional traversal
        // of the usingClause list.
        res_colnames[0] = lappend(res_colnames[0], ucol.ptr_value);
      }
      // Construct the generated JOIN ON clause
      j.quals = transformJoinUsingClause(pstate, l_usingvars, r_usingvars);
    } else if (j.quals) {
      // User-written ON-condition; transform it
      j.quals = transformJoinOnClause(pstate, j, my_namespace);
    }
    // CROSS JOIN: no quals
    // If this is an outer join, now mark the appropriate child RTEs as
    // being nulled by this join.  We have finished processing the child
    // join expressions as well as the current join's quals, which deal in
    // non-nulled input columns.  All future references to those RTEs will
    // see possibly-nulled values, and we should mark generated Vars to
    // account for that.  In particular, the join alias Vars that we're
    // about to build should reflect the nulling effects of this join.
    //
    // A difficulty with doing this is that we need the join's RT index,
    // which we don't officially have yet.  However, no other RTE can get
    // made between here and the addRangeTableEntryForJoin call, so we can
    // predict what the assignment will be.  (Alternatively, we could call
    // addRangeTableEntryForJoin before we have all the data computed, but
    // this seems less ugly.)
    j.rtindex = list_length(pstate.p_rtable) + 1;
    switch (j.jointype) {
      case JOIN_INNER:
        break;
      case JOIN_LEFT:
        markRelsAsNulledBy(pstate, j.rarg, j.rtindex);
        break;
      case JOIN_FULL:
        markRelsAsNulledBy(pstate, j.larg, j.rtindex);
        markRelsAsNulledBy(pstate, j.rarg, j.rtindex);
        break;
      case JOIN_RIGHT:
        markRelsAsNulledBy(pstate, j.larg, j.rtindex);
        break;
      default:
        // shouldn't see any other types here
        throw elog(21, $c, 1448, 'transformFromClauseItem')("unrecognized join type: %d", j.jointype | 0);
        break;
    }
    // Now we can construct join alias expressions for the USING columns.
    if (j.usingClause) {
      let lc1: ListCell = null;
      let lc2: ListCell = null;
      // Scan the colnos lists to recover info from the previous loop
      for (let lc1__state = { l1: l_colnos[0], l2: r_colnos[0], i: 0 } as ForBothState; (lc1 = lc1__state.l1 !== null && lc1__state.i < lc1__state.l1.length ? ListCell.at(lc1__state.l1.elements, lc1__state.i) : null, lc2 = lc1__state.l2 !== null && lc1__state.i < lc1__state.l2.length ? ListCell.at(lc1__state.l2.elements, lc1__state.i) : null, lc1 !== null && lc2 !== null); lc1__state.i++) {
        const l_index: number = lc1.int_value - 1;
        const r_index: number = lc2.int_value - 1;
        let l_colvar: Var = null;
        let r_colvar: Var = null;
        let u_colvar: Node = null;
        let res_nscolumn: ParseNamespaceColumn = null;
        // Note we re-build these Vars: they might have different
        // varnullingrels than the ones made in the previous loop.
        l_colvar = buildVarFromNSColumn(pstate, ParseNamespaceColumn.at(l_nscolumns, l_index));
        r_colvar = buildVarFromNSColumn(pstate, ParseNamespaceColumn.at(r_nscolumns, r_index));
        // Construct the join alias Var for this column
        u_colvar = buildMergedJoinVar(pstate, j.jointype, l_colvar, r_colvar);
        res_colvars[0] = lappend(res_colvars[0], u_colvar);
        // Construct column's res_nscolumns[] entry
        res_nscolumn = ParseNamespaceColumn.at(res_nscolumns, res_colindex);
        res_colindex++;
        if (u_colvar === l_colvar as any as Node) {
          // Merged column is equivalent to left input
          res_nscolumn.$set(ParseNamespaceColumn.at(l_nscolumns, l_index));
        } else if (u_colvar === r_colvar as any as Node) {
          // Merged column is equivalent to right input
          res_nscolumn.$set(ParseNamespaceColumn.at(r_nscolumns, r_index));
        } else {
          // Merged column is not semantically equivalent to either
          // input, so it needs to be referenced as the join output
          // column.
          res_nscolumn.p_varno = j.rtindex >>> 0;
          res_nscolumn.p_varattno = toInt16(res_colindex);
          res_nscolumn.p_vartype = exprType(u_colvar);
          res_nscolumn.p_vartypmod = exprTypmod(u_colvar);
          res_nscolumn.p_varcollid = exprCollation(u_colvar);
          res_nscolumn.p_varnosyn = j.rtindex >>> 0;
          res_nscolumn.p_varattnosyn = toInt16(res_colindex);
        }
      }
    }
    // Add remaining columns from each side to the output columns
    res_colindex += extractRemainingColumns(pstate, l_nscolumns, l_colnames, l_colnos, res_colnames, res_colvars, ParseNamespaceColumn.at(res_nscolumns, res_colindex));
    res_colindex += extractRemainingColumns(pstate, r_nscolumns, r_colnames, r_colnos, res_colnames, res_colvars, ParseNamespaceColumn.at(res_nscolumns, res_colindex));
    // If join has an alias, it syntactically hides all inputs
    if (j.alias) {
      for (k = 0; k < res_colindex; k++) {
        const nscol: ParseNamespaceColumn = ParseNamespaceColumn.at(res_nscolumns, k);
        nscol.p_varnosyn = j.rtindex >>> 0;
        nscol.p_varattnosyn = toInt16(k + 1);
      }
    }
    // Now build an RTE and nsitem for the result of the join.
    nsitem = addRangeTableEntryForJoin(pstate, res_colnames[0], res_nscolumns, j.jointype, list_length(j.usingClause), res_colvars[0], l_colnos[0], r_colnos[0], j.join_using_alias, j.alias, true);
    // Verify that we correctly predicted the join's RT index
    // Cross-check number of columns, too
    // Save a link to the JoinExpr in the proper element of p_joinexprs.
    // Since we maintain that list lazily, it may be necessary to fill in
    // empty entries before we can add the JoinExpr in the right place.
    for (k = list_length(pstate.p_joinexprs) + 1; k < j.rtindex; k++) {
      pstate.p_joinexprs = lappend(pstate.p_joinexprs, null);
    }
    pstate.p_joinexprs = lappend(pstate.p_joinexprs, j);
    // If the join has a USING alias, build a ParseNamespaceItem for that
    // and add it to the list of nsitems in the join's input.
    if (j.join_using_alias) {
      let jnsitem: ParseNamespaceItem = null;
      jnsitem = new ParseNamespaceItem();
      jnsitem.p_names = j.join_using_alias;
      jnsitem.p_rte = nsitem.p_rte;
      jnsitem.p_rtindex = nsitem.p_rtindex;
      jnsitem.p_perminfo = null;
      // no need to copy the first N columns, just use res_nscolumns
      jnsitem.p_nscolumns = res_nscolumns;
      // set default visibility flags; might get changed later
      jnsitem.p_rel_visible = true;
      jnsitem.p_cols_visible = true;
      jnsitem.p_lateral_only = false;
      jnsitem.p_lateral_ok = true;
      jnsitem.p_returning_type = VAR_RETURNING_DEFAULT;
      // Per SQL, we must check for alias conflicts
      checkNameSpaceConflicts(pstate, list_make1_impl(T_List, list_make_ptr_cell(jnsitem)), my_namespace);
      my_namespace = lappend(my_namespace, jnsitem);
    }
    // Prepare returned namespace list.  If the JOIN has an alias then it
    // hides the contained RTEs completely; otherwise, the contained RTEs
    // are still visible as table names, but are not visible for
    // unqualified column-name access.
    //
    // Note: if there are nested alias-less JOINs, the lower-level ones
    // will remain in the list although they have neither p_rel_visible
    // nor p_cols_visible set.  We could delete such list items, but it's
    // unclear that it's worth expending cycles to do so.
    if (j.alias !== null) {
      my_namespace = null;
    } else {
      setNamespaceColumnVisibility(my_namespace, false);
    }
    // The join RTE itself is always made visible for unqualified column
    // names.  It's visible as a relation name only if it has an alias.
    nsitem.p_rel_visible = j.alias !== null;
    nsitem.p_cols_visible = true;
    nsitem.p_lateral_only = false;
    nsitem.p_lateral_ok = true;
    top_nsitem[0] = nsitem;
    namespace[0] = lappend(my_namespace, nsitem);
    return j as any as Node;
  } else {
    throw elog(21, $c, 1627, 'transformFromClauseItem')("unrecognized node type: %d", n.type | 0);
  }
  return null; // can't get here, keep compiler quiet
}

/**
 * buildVarFromNSColumn -
 *   build a Var node using ParseNamespaceColumn data
 *
 * This is used to construct joinaliasvars entries.
 * We can assume varlevelsup should be 0, and no location is specified.
 * Note also that no column SELECT privilege is requested here; that would
 * happen only if the column is actually referenced in the query.
 */
export function buildVarFromNSColumn(pstate: ParseState, nscol: ParseNamespaceColumn): Var {
  let var_: Var = null; // i.e., not deleted column
  var_ = makeVar(nscol.p_varno | 0, nscol.p_varattno, nscol.p_vartype, nscol.p_vartypmod, nscol.p_varcollid, 0);
  // makeVar doesn't offer parameters for these, so set by hand:
  var_.varreturningtype = nscol.p_varreturningtype;
  var_.varnosyn = nscol.p_varnosyn;
  var_.varattnosyn = nscol.p_varattnosyn;
  // ... and update varnullingrels
  markNullableIfNeeded(pstate, var_);
  return var_;
}

/**
 * buildMergedJoinVar -
 *   generate a suitable replacement expression for a merged join column
 */
export function buildMergedJoinVar(pstate: ParseState, jointype: JoinType, l_colvar: Var, r_colvar: Var): Node {
  let outcoltype: Oid = 0;
  let outcoltypmod: number = 0;
  let l_node: Node = null;
  let r_node: Node = null;
  let res_node: Node = null;
  outcoltype = select_common_type(pstate, list_make2_impl(T_List, list_make_ptr_cell(l_colvar), list_make_ptr_cell(r_colvar)), $("JOIN/USING"), null);
  outcoltypmod = select_common_typmod(pstate, list_make2_impl(T_List, list_make_ptr_cell(l_colvar), list_make_ptr_cell(r_colvar)), outcoltype);
  // Insert coercion functions if needed.  Note that a difference in typmod
  // can only happen if input has typmod but outcoltypmod is -1. In that
  // case we insert a RelabelType to clearly mark that result's typmod is
  // not same as input.  We never need coerce_type_typmod.
  if (l_colvar.vartype !== outcoltype) {
    l_node = coerce_type(pstate, l_colvar as any as Node, l_colvar.vartype, outcoltype, outcoltypmod, COERCION_IMPLICIT, COERCE_IMPLICIT_CAST, -1);
  } else if (l_colvar.vartypmod !== outcoltypmod) {
    l_node = makeRelabelType(l_colvar, outcoltype, outcoltypmod, InvalidOid, COERCE_IMPLICIT_CAST) as any as Node;
  } else {
    // fixed below
    l_node = l_colvar as any as Node;
  }
  if (r_colvar.vartype !== outcoltype) {
    r_node = coerce_type(pstate, r_colvar as any as Node, r_colvar.vartype, outcoltype, outcoltypmod, COERCION_IMPLICIT, COERCE_IMPLICIT_CAST, -1);
  } else if (r_colvar.vartypmod !== outcoltypmod) {
    r_node = makeRelabelType(r_colvar, outcoltype, outcoltypmod, InvalidOid, COERCE_IMPLICIT_CAST) as any as Node;
  } else {
    // fixed below
    r_node = r_colvar as any as Node;
  }
  // Choose what to emit
  switch (jointype) {
    case JOIN_INNER:
      // We can use either var; prefer non-coerced one if available.
      if (l_node.type === T_Var) {
        res_node = l_node;
      } else if (r_node.type === T_Var) {
        res_node = r_node;
      } else {
        res_node = l_node;
      }
      break;
    case JOIN_LEFT:
      // Always use left var
      res_node = l_node;
      break;
    case JOIN_RIGHT:
      // Always use right var
      res_node = r_node;
      break;
    case JOIN_FULL:
      {
        // Here we must build a COALESCE expression to ensure that the
        // join output is non-null if either input is.
        const c: CoalesceExpr = makeNode(CoalesceExpr, T_CoalesceExpr);
        c.coalescetype = outcoltype;
        // coalescecollid will get set below
        c.args = list_make2_impl(T_List, list_make_ptr_cell(l_node), list_make_ptr_cell(r_node));
        c.location = -1;
        res_node = c as any as Node;
        break;
      }
    default:
      throw elog(21, $c, 1756, 'buildMergedJoinVar')("unrecognized join type: %d", jointype | 0);
      res_node = null; // keep compiler quiet
      break;
  }
  // Apply assign_expr_collations to fix up the collation info in the
  // coercion and CoalesceExpr nodes, if we made any.  This must be done now
  // so that the join node's alias vars show correct collation info.
  assign_expr_collations(pstate, res_node);
  return res_node;
}

/**
 * markRelsAsNulledBy -
 *   Mark the given jointree node and its children as nulled by join jindex
 */
export function markRelsAsNulledBy(pstate: ParseState, n: Node, jindex: number): void {
  let varno: number = 0;
  let lc: ListCell = null;
  // Note: we can't see FromExpr here
  if (n.type === T_RangeTblRef) {
    varno = (n as any as RangeTblRef).rtindex;
  } else if (n.type === T_JoinExpr) {
    const j: JoinExpr = n as any as JoinExpr;
    // recurse to children
    markRelsAsNulledBy(pstate, j.larg, jindex);
    markRelsAsNulledBy(pstate, j.rarg, jindex);
    varno = j.rtindex;
  } else {
    throw elog(21, $c, 1797, 'markRelsAsNulledBy')("unrecognized node type: %d", n.type | 0);
    varno = 0; // keep compiler quiet
  }
  // Now add jindex to the p_nullingrels set for relation varno.  Since we
  // maintain the p_nullingrels list lazily, we might need to extend it to
  // make the varno'th entry exist.
  while (list_length(pstate.p_nullingrels) < varno) {
    pstate.p_nullingrels = lappend(pstate.p_nullingrels, null);
  }
  lc = list_nth_cell(pstate.p_nullingrels, varno - 1);
  lc.ptr_value = bms_add_member(lc.ptr_value, jindex);
}

/**
 * setNamespaceColumnVisibility -
 *   Convenience subroutine to update cols_visible flags in a namespace list.
 */
export function setNamespaceColumnVisibility(namespace: List, cols_visible: boolean): void {
  let lc: ListCell = null;
  for (let lc__state = { l: namespace, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const nsitem: ParseNamespaceItem = lc.ptr_value;
    nsitem.p_cols_visible = cols_visible;
  }
}

/**
 * setNamespaceLateralState -
 *   Convenience subroutine to update LATERAL flags in a namespace list.
 */
export function setNamespaceLateralState(namespace: List, lateral_only: boolean, lateral_ok: boolean): void {
  let lc: ListCell = null;
  for (let lc__state = { l: namespace, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const nsitem: ParseNamespaceItem = lc.ptr_value;
    nsitem.p_lateral_only = lateral_only;
    nsitem.p_lateral_ok = lateral_ok;
  }
}

/**
 * transformWhereClause -
 *   Transform the qualification and make sure it is of type boolean.
 *   Used for WHERE and allied clauses.
 *
 * constructName does not affect the semantics, but is used in error messages
 */
export function transformWhereClause(pstate: ParseState, clause: Node, exprKind: ParseExprKind, constructName: Ptr): Node {
  let qual: Node = null;
  if (clause === null) {
    return null;
  }
  qual = transformExpr(pstate, clause, exprKind);
  qual = coerce_to_boolean(pstate, qual, constructName);
  return qual;
}

/**
 * transformLimitClause -
 *   Transform the expression and make sure it is of type bigint.
 *   Used for LIMIT and allied clauses.
 *
 * Note: as of Postgres 8.2, LIMIT expressions are expected to yield int8,
 * rather than int4 as before.
 *
 * constructName does not affect the semantics, but is used in error messages
 */
export function transformLimitClause(pstate: ParseState, clause: Node, exprKind: ParseExprKind, constructName: Ptr, limitOption: LimitOption): Node {
  let qual: Node = null;
  if (clause === null) {
    return null;
  }
  qual = transformExpr(pstate, clause, exprKind);
  qual = coerce_to_specific_type(pstate, qual, INT8OID, constructName);
  // LIMIT can't refer to any variables of the current query
  checkExprIsVarFree(pstate, qual, constructName);
  // Don't allow NULLs in FETCH FIRST .. WITH TIES.  This test is ugly and
  // extremely simplistic, in that you can pass a NULL anyway by hiding it
  // inside an expression -- but this protects ruleutils against emitting an
  // unadorned NULL that's not accepted back by the grammar.
  if (exprKind === EXPR_KIND_LIMIT && limitOption === LIMIT_OPTION_WITH_TIES && clause.type === T_A_Const && (clause as any as A_Const).isnull) {
    throw ereport(21, $c, 1907, 'transformLimitClause')(errcode(654573698), errmsg("row count cannot be null in FETCH FIRST ... WITH TIES clause"));
  }
  return qual;
}

/**
 * checkExprIsVarFree
 *   Check that given expr has no Vars of the current query level
 *   (aggregates and window functions should have been rejected already).
 *
 * This is used to check expressions that have to have a consistent value
 * across all rows of the query, such as a LIMIT.  Arguably it should reject
 * volatile functions, too, but we don't do that --- whatever value the
 * function gives on first execution is what you get.
 *
 * constructName does not affect the semantics, but is used in error messages
 */
export function checkExprIsVarFree(pstate: ParseState, n: Node, constructName: Ptr): void {
  if (contain_vars_of_level(n, 0)) {
    throw ereport(21, $c, 1931, 'checkExprIsVarFree')(errcode(393348), errmsg("argument of %s must not contain variables", constructName), parser_errposition(pstate, locate_var_of_level(n, 0)));
    // translator: %s is name of a SQL construct, eg LIMIT
  }
}

/**
 * checkTargetlistEntrySQL92 -
 *   Validate a targetlist entry found by findTargetlistEntrySQL92
 *
 * When we select a pre-existing tlist entry as a result of syntax such
 * as "GROUP BY 1", we have to make sure it is acceptable for use in the
 * indicated clause type; transformExpr() will have treated it as a regular
 * targetlist item.
 */
export function checkTargetlistEntrySQL92(pstate: ParseState, tle: TargetEntry, exprKind: ParseExprKind): void {
  switch (exprKind) {
    case EXPR_KIND_GROUP_BY:
      // reject aggregates and window functions
      if (pstate.p_hasAggs && contain_aggs_of_level(tle.expr as any as Node, 0)) {
        throw ereport(21, $c, 1961, 'checkTargetlistEntrySQL92')(errcode(50364548), errmsg("aggregate functions are not allowed in %s", ParseExprKindName(exprKind)), parser_errposition(pstate, locate_agg_of_level(tle.expr as any as Node, 0)));
      }
      // translator: %s is name of a SQL construct, eg GROUP BY
      if (pstate.p_hasWindowFuncs && contain_windowfuncs(tle.expr as any as Node)) {
        throw ereport(21, $c, 1970, 'checkTargetlistEntrySQL92')(errcode(655492), errmsg("window functions are not allowed in %s", ParseExprKindName(exprKind)), parser_errposition(pstate, locate_windowfunc(tle.expr as any as Node)));
      }
      // translator: %s is name of a SQL construct, eg GROUP BY
      break;
    case EXPR_KIND_ORDER_BY:
      // no extra checks needed
      break;
    case EXPR_KIND_DISTINCT_ON:
      // no extra checks needed
      break;
    default:
      throw elog(21, $c, 1985, 'checkTargetlistEntrySQL92')("unexpected exprKind in checkTargetlistEntrySQL92");
      break;
  }
}

/**
 * findTargetlistEntrySQL92 -
 *   Returns the targetlist entry matching the given (untransformed) node.
 *   If no matching entry exists, one is created and appended to the target
 *   list as a "resjunk" node.
 *
 * This function supports the old SQL92 ORDER BY interpretation, where the
 * expression is an output column name or number.  If we fail to find a
 * match of that sort, we fall through to the SQL99 rules.  For historical
 * reasons, Postgres also allows this interpretation for GROUP BY, though
 * the standard never did.  However, for GROUP BY we prefer a SQL99 match.
 * This function is *not* used for WINDOW definitions.
 *
 * node    the ORDER BY, GROUP BY, or DISTINCT ON expression to be matched
 * tlist  the target list (passed by reference so we can append to it)
 * exprKind identifies clause type being processed
 */
export function findTargetlistEntrySQL92(pstate: ParseState, node: Node, tlist: Arr<List>, exprKind: ParseExprKind): TargetEntry {
  let tl: ListCell = null;
  // Handle two special cases as mandated by the SQL92 spec:
  //
  // 1. Bare ColumnName (no qualifier or subscripts)
  //   For a bare identifier, we search for a matching column name
  //   in the existing target list.  Multiple matches are an error
  //   unless they refer to identical values; for example,
  //   we allow  SELECT a, a FROM table ORDER BY a
  //   but not  SELECT a AS b, b FROM table ORDER BY b
  //   If no match is found, we fall through and treat the identifier
  //   as an expression.
  //   For GROUP BY, it is incorrect to match the grouping item against
  //   targetlist entries: according to SQL92, an identifier in GROUP BY
  //   is a reference to a column name exposed by FROM, not to a target
  //   list column.  However, many implementations (including pre-7.0
  //   PostgreSQL) accept this anyway.  So for GROUP BY, we look first
  //   to see if the identifier matches any FROM column name, and only
  //   try for a targetlist name if it doesn't.  This ensures that we
  //   adhere to the spec in the case where the name could be both.
  //   DISTINCT ON isn't in the standard, so we can do what we like there;
  //   we choose to make it work like ORDER BY, on the rather flimsy
  //   grounds that ordinary DISTINCT works on targetlist entries.
  //
  // 2. IntegerConstant
  //   This means to use the n'th item in the existing target list.
  //   Note that it would make no sense to order/group/distinct by an
  //   actual constant, so this does not create a conflict with SQL99.
  //   GROUP BY column-number is not allowed by SQL92, but since
  //   the standard has no other behavior defined for this syntax,
  //   we may as well accept this common extension.
  //
  // Note that pre-existing resjunk targets must not be used in either case,
  // since the user didn't write them in his SELECT list.
  //
  // If neither special case applies, fall through to treat the item as
  // an expression per SQL99.
  if (node.type === T_ColumnRef && list_length((node as any as ColumnRef).fields) === 1 && list_nth_cell((node as any as ColumnRef).fields, 0).ptr_value.type === T_String) {
    let name: Ptr = list_nth_cell((node as any as ColumnRef).fields, 0).ptr_value.sval;
    const location: number = (node as any as ColumnRef).location;
    if (exprKind === EXPR_KIND_GROUP_BY) {
      // In GROUP BY, we must prefer a match against a FROM-clause
      // column to one against the targetlist.  Look to see if there is
      // a matching column.  If so, fall through to use SQL99 rules.
      // NOTE: if name could refer ambiguously to more than one column
      // name exposed by FROM, colNameToVar will ereport(ERROR). That's
      // just what we want here.
      //
      // Small tweak for 7.4.3: ignore matches in upper query levels.
      // This effectively changes the search order for bare names to (1)
      // local FROM variables, (2) local targetlist aliases, (3) outer
      // FROM variables, whereas before it was (1) (3) (2). SQL92 and
      // SQL99 do not allow GROUPing BY an outer reference, so this
      // breaks no cases that are legal per spec, and it seems a more
      // self-consistent behavior.
      if (colNameToVar(pstate, name, true, location) !== null) {
        name = null;
      }
    }
    if (name !== null) {
      let target_result: TargetEntry = null;
      for (let tl__state = { l: tlist[0], i: 0 } as ForEachState; tl__state.l !== null && tl__state.i < tl__state.l.length ? (tl = ListCell.at(tl__state.l.elements, tl__state.i), 1) : (tl = null, 0); tl__state.i++) {
        const tle: TargetEntry = tl.ptr_value;
        if (!tle.resjunk && strcmp(tle.resname, name) === 0) {
          if (target_result !== null) {
            if (!equal(target_result.expr, tle.expr)) {
              throw ereport(21, $c, 2094, 'findTargetlistEntrySQL92')(errcode(33583236), errmsg("%s \"%s\" is ambiguous", ParseExprKindName(exprKind), name), parser_errposition(pstate, location));
            }
            // translator: first %s is name of a SQL construct, eg ORDER BY
          } else {
            target_result = tle;
          }
          // Stay in loop to check for ambiguity
        }
      }
      if (target_result !== null) {
        // return the first match, after suitable validation
        checkTargetlistEntrySQL92(pstate, target_result, exprKind);
        return target_result;
      }
    }
  }
  if (node.type === T_A_Const) {
    const aconst: A_Const = node as any as A_Const;
    let targetlist_pos: number = 0;
    let target_pos: number = 0;
    if ((aconst.val as any as Node).type !== T_Integer) {
      throw ereport(21, $c, 2124, 'findTargetlistEntrySQL92')(errcode(16801924), errmsg("non-integer constant in %s", ParseExprKindName(exprKind)), parser_errposition(pstate, aconst.location));
    }
    // translator: %s is name of a SQL construct, eg ORDER BY
    target_pos = (aconst.val as any as Integer).ival;
    for (let tl__state = { l: tlist[0], i: 0 } as ForEachState; tl__state.l !== null && tl__state.i < tl__state.l.length ? (tl = ListCell.at(tl__state.l.elements, tl__state.i), 1) : (tl = null, 0); tl__state.i++) {
      const tle: TargetEntry = tl.ptr_value;
      if (!tle.resjunk) {
        if (++targetlist_pos === target_pos) {
          // return the unique match, after suitable validation
          checkTargetlistEntrySQL92(pstate, tle, exprKind);
          return tle;
        }
      }
    }
    throw ereport(21, $c, 2146, 'findTargetlistEntrySQL92')(errcode(393348), errmsg("%s position %d is not in select list", ParseExprKindName(exprKind), target_pos), parser_errposition(pstate, aconst.location));
    // translator: %s is name of a SQL construct, eg ORDER BY
  }
  // Otherwise, we have an expression, so process it per SQL99 rules.
  return findTargetlistEntrySQL99(pstate, node, tlist, exprKind);
}

/**
 * findTargetlistEntrySQL99 -
 *   Returns the targetlist entry matching the given (untransformed) node.
 *   If no matching entry exists, one is created and appended to the target
 *   list as a "resjunk" node.
 *
 * This function supports the SQL99 interpretation, wherein the expression
 * is just an ordinary expression referencing input column names.
 *
 * node    the ORDER BY, GROUP BY, etc expression to be matched
 * tlist  the target list (passed by reference so we can append to it)
 * exprKind identifies clause type being processed
 */
export function findTargetlistEntrySQL99(pstate: ParseState, node: Node, tlist: Arr<List>, exprKind: ParseExprKind): TargetEntry {
  let target_result: TargetEntry = null;
  let tl: ListCell = null;
  let expr: Node = null;
  // Convert the untransformed node to a transformed expression, and search
  // for a match in the tlist.  NOTE: it doesn't really matter whether there
  // is more than one match.  Also, we are willing to match an existing
  // resjunk target here, though the SQL92 cases above must ignore resjunk
  // targets.
  expr = transformExpr(pstate, node, exprKind);
  for (let tl__state = { l: tlist[0], i: 0 } as ForEachState; tl__state.l !== null && tl__state.i < tl__state.l.length ? (tl = ListCell.at(tl__state.l.elements, tl__state.i), 1) : (tl = null, 0); tl__state.i++) {
    const tle: TargetEntry = tl.ptr_value;
    let texpr: Node = null;
    // Ignore any implicit cast on the existing tlist expression.
    //
    // This essentially allows the ORDER/GROUP/etc item to adopt the same
    // datatype previously selected for a textually-equivalent tlist item.
    // There can't be any implicit cast at top level in an ordinary SELECT
    // tlist at this stage, but the case does arise with ORDER BY in an
    // aggregate function.
    texpr = strip_implicit_coercions(tle.expr as any as Node);
    if (equal(expr, texpr)) {
      return tle;
    }
  }
  // If no matches, construct a new target entry which is appended to the
  // end of the target list.  This target is given resjunk = true so that it
  // will not be projected into the final tuple.
  target_result = transformTargetEntry(pstate, node, expr, exprKind, null, true);
  tlist[0] = lappend(tlist[0], target_result);
  return target_result;
}

/**
 * Flatten out parenthesized sublists in grouping lists, and some cases
 * of nested grouping sets.
 *
 * Inside a grouping set (ROLLUP, CUBE, or GROUPING SETS), we expect the
 * content to be nested no more than 2 deep: i.e. ROLLUP((a,b),(c,d)) is
 * ok, but ROLLUP((a,(b,c)),d) is flattened to ((a,b,c),d), which we then
 * (later) normalize to ((a,b,c),(d)).
 *
 * CUBE or ROLLUP can be nested inside GROUPING SETS (but not the reverse),
 * and we leave that alone if we find it. But if we see GROUPING SETS inside
 * GROUPING SETS, we can flatten and normalize as follows:
 *  GROUPING SETS (a, (b,c), GROUPING SETS ((c,d),(e)), (f,g))
 * becomes
 *  GROUPING SETS ((a), (b,c), (c,d), (e), (f,g))
 *
 * This is per the spec's syntax transformations, but these are the only such
 * transformations we do in parse analysis, so that queries retain the
 * originally specified grouping set syntax for CUBE and ROLLUP as much as
 * possible when deparsed. (Full expansion of the result into a list of
 * grouping sets is left to the planner.)
 *
 * When we're done, the resulting list should contain only these possible
 * elements:
 *  - an expression
 *  - a CUBE or ROLLUP with a list of expressions nested 2 deep
 *  - a GROUPING SET containing any of:
 *   - expression lists
 *   - empty grouping sets
 *   - CUBE or ROLLUP nodes with lists nested 2 deep
 * The return is a new list, but doesn't deep-copy the old nodes except for
 * GroupingSet nodes.
 *
 * As a side effect, flag whether the list has any GroupingSet nodes.
 */
export function flatten_grouping_sets(expr: Node, toplevel: boolean, hasGroupingSets: Arr<boolean>): Node {
  // just in case of pathological input
  check_stack_depth();
  if (expr === null) {
    return null;
  }
  switch (expr.type) {
    case T_RowExpr:
      {
        const r: RowExpr = expr as any as RowExpr;
        if (r.row_format === COERCE_IMPLICIT_CAST) {
          return flatten_grouping_sets(r.args as any as Node, false, null);
        }
      }
      break;
    case T_GroupingSet:
      {
        const gset: GroupingSet = expr as any as GroupingSet;
        let l2: ListCell = null;
        let result_set: List = null;
        if (hasGroupingSets) {
          hasGroupingSets[0] = true;
        }
        // at the top level, we skip over all empty grouping sets; the
        // caller can supply the canonical GROUP BY () if nothing is
        // left.
        if (toplevel && gset.kind === GROUPING_SET_EMPTY) {
          return null;
        }
        for (let l2__state = { l: gset.content, i: 0 } as ForEachState; l2__state.l !== null && l2__state.i < l2__state.l.length ? (l2 = ListCell.at(l2__state.l.elements, l2__state.i), 1) : (l2 = null, 0); l2__state.i++) {
          const n1: Node = l2.ptr_value;
          const n2: Node = flatten_grouping_sets(n1, false, null);
          if (n1.type === T_GroupingSet && (n1 as any as GroupingSet).kind === GROUPING_SET_SETS) {
            result_set = list_concat(result_set, n2 as any as List);
          } else {
            result_set = lappend(result_set, n2);
          }
        }
        // At top level, keep the grouping set node; but if we're in a
        // nested grouping set, then we need to concat the flattened
        // result into the outer list if it's simply nested.
        if (toplevel || gset.kind !== GROUPING_SET_SETS) {
          return makeGroupingSet(gset.kind, result_set, gset.location) as any as Node;
        } else {
          return result_set as any as Node;
        }
      }
    case T_List:
      {
        let result: List = null;
        let l: ListCell = null;
        for (let l__state = { l: expr as any as List, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          const n: Node = flatten_grouping_sets(l.ptr_value, toplevel, hasGroupingSets);
          if (n !== null) {
            if (n.type === T_List) {
              result = list_concat(result, n as any as List);
            } else {
              result = lappend(result, n);
            }
          }
        }
        return result as any as Node;
      }
    default:
      break;
  }
  return expr;
}

/**
 * Transform a single expression within a GROUP BY clause or grouping set.
 *
 * The expression is added to the targetlist if not already present, and to the
 * flatresult list (which will become the groupClause) if not already present
 * there.  The sortClause is consulted for operator and sort order hints.
 *
 * Returns the ressortgroupref of the expression.
 *
 * flatresult  reference to flat list of SortGroupClause nodes
 * seen_local  bitmapset of sortgrouprefs already seen at the local level
 * pstate    ParseState
 * gexpr    node to transform
 * targetlist  reference to TargetEntry list
 * sortClause  ORDER BY clause (SortGroupClause nodes)
 * exprKind    expression kind
 * useSQL99    SQL99 rather than SQL92 syntax
 * toplevel    false if within any grouping set
 */
export function transformGroupClauseExpr(flatresult: Arr<List>, seen_local: Bitmapset, pstate: ParseState, gexpr: Node, targetlist: Arr<List>, sortClause: List, exprKind: ParseExprKind, useSQL99: boolean, toplevel: boolean): Index {
  let tle: TargetEntry = null;
  let found: boolean = false;
  if (useSQL99) {
    tle = findTargetlistEntrySQL99(pstate, gexpr, targetlist, exprKind);
  } else {
    tle = findTargetlistEntrySQL92(pstate, gexpr, targetlist, exprKind);
  }
  if (tle.ressortgroupref > 0) {
    let sl: ListCell = null;
    // Eliminate duplicates (GROUP BY x, x) but only at local level.
    // (Duplicates in grouping sets can affect the number of returned
    // rows, so can't be dropped indiscriminately.)
    //
    // Since we don't care about anything except the sortgroupref, we can
    // use a bitmapset rather than scanning lists.
    if (bms_is_member(tle.ressortgroupref | 0, seen_local)) {
      return 0;
    }
    // If we're already in the flat clause list, we don't need to consider
    // adding ourselves again.
    found = targetIsInSortList(tle, InvalidOid, flatresult[0]);
    if (found) {
      return tle.ressortgroupref;
    }
    // If the GROUP BY tlist entry also appears in ORDER BY, copy operator
    // info from the (first) matching ORDER BY item.  This means that if
    // you write something like "GROUP BY foo ORDER BY foo USING <<<", the
    // GROUP BY operation silently takes on the equality semantics implied
    // by the ORDER BY.  There are two reasons to do this: it improves the
    // odds that we can implement both GROUP BY and ORDER BY with a single
    // sort step, and it allows the user to choose the equality semantics
    // used by GROUP BY, should she be working with a datatype that has
    // more than one equality operator.
    //
    // If we're in a grouping set, though, we force our requested ordering
    // to be NULLS LAST, because if we have any hope of using a sorted agg
    // for the job, we're going to be tacking on generated NULL values
    // after the corresponding groups. If the user demands nulls first,
    // another sort step is going to be inevitable, but that's the
    // planner's problem.
    for (let sl__state = { l: sortClause, i: 0 } as ForEachState; sl__state.l !== null && sl__state.i < sl__state.l.length ? (sl = ListCell.at(sl__state.l.elements, sl__state.i), 1) : (sl = null, 0); sl__state.i++) {
      const sc: SortGroupClause = sl.ptr_value;
      if (sc.tleSortGroupRef === tle.ressortgroupref) {
        const grpc: SortGroupClause = copyObjectImpl(sc);
        if (!toplevel) {
          grpc.nulls_first = false;
        }
        flatresult[0] = lappend(flatresult[0], grpc);
        found = true;
        break;
      }
    }
  }
  // If no match in ORDER BY, just add it to the result using default
  // sort/group semantics.
  if (!found) {
    flatresult[0] = addTargetToGroupList(pstate, tle, flatresult[0], targetlist[0], exprLocation(gexpr));
  }
  // _something_ must have assigned us a sortgroupref by now...
  return tle.ressortgroupref;
}

/**
 * Transform a list of expressions within a GROUP BY clause or grouping set.
 *
 * The list of expressions belongs to a single clause within which duplicates
 * can be safely eliminated.
 *
 * Returns an integer list of ressortgroupref values.
 *
 * flatresult  reference to flat list of SortGroupClause nodes
 * pstate    ParseState
 * list      nodes to transform
 * targetlist  reference to TargetEntry list
 * sortClause  ORDER BY clause (SortGroupClause nodes)
 * exprKind    expression kind
 * useSQL99    SQL99 rather than SQL92 syntax
 * toplevel    false if within any grouping set
 */
export function transformGroupClauseList(flatresult: Arr<List>, pstate: ParseState, list: List, targetlist: Arr<List>, sortClause: List, exprKind: ParseExprKind, useSQL99: boolean, toplevel: boolean): List {
  let seen_local: Bitmapset = null;
  let result: List = null;
  let gl: ListCell = null;
  for (let gl__state = { l: list, i: 0 } as ForEachState; gl__state.l !== null && gl__state.i < gl__state.l.length ? (gl = ListCell.at(gl__state.l.elements, gl__state.i), 1) : (gl = null, 0); gl__state.i++) {
    const gexpr: Node = gl.ptr_value;
    const ref: Index = transformGroupClauseExpr(flatresult, seen_local, pstate, gexpr, targetlist, sortClause, exprKind, useSQL99, toplevel);
    if (ref > 0) {
      seen_local = bms_add_member(seen_local, ref | 0);
      result = lappend_int(result, ref | 0);
    }
  }
  return result;
}

/**
 * Transform a grouping set and (recursively) its content.
 *
 * The grouping set might be a GROUPING SETS node with other grouping sets
 * inside it, but SETS within SETS have already been flattened out before
 * reaching here.
 *
 * Returns the transformed node, which now contains SIMPLE nodes with lists
 * of ressortgrouprefs rather than expressions.
 *
 * flatresult  reference to flat list of SortGroupClause nodes
 * pstate    ParseState
 * gset      grouping set to transform
 * targetlist  reference to TargetEntry list
 * sortClause  ORDER BY clause (SortGroupClause nodes)
 * exprKind    expression kind
 * useSQL99    SQL99 rather than SQL92 syntax
 * toplevel    false if within any grouping set
 */
export function transformGroupingSet(flatresult: Arr<List>, pstate: ParseState, gset: GroupingSet, targetlist: Arr<List>, sortClause: List, exprKind: ParseExprKind, useSQL99: boolean, toplevel: boolean): Node {
  let gl: ListCell = null;
  let content: List = null;
  for (let gl__state = { l: gset.content, i: 0 } as ForEachState; gl__state.l !== null && gl__state.i < gl__state.l.length ? (gl = ListCell.at(gl__state.l.elements, gl__state.i), 1) : (gl = null, 0); gl__state.i++) {
    const n: Node = gl.ptr_value;
    if (n.type === T_List) {
      const l: List = transformGroupClauseList(flatresult, pstate, n as any as List, targetlist, sortClause, exprKind, useSQL99, false);
      content = lappend(content, makeGroupingSet(GROUPING_SET_SIMPLE, l, exprLocation(n)));
    } else if (n.type === T_GroupingSet) {
      const gset2: GroupingSet = gl.ptr_value;
      content = lappend(content, transformGroupingSet(flatresult, pstate, gset2, targetlist, sortClause, exprKind, useSQL99, false));
    } else {
      const ref: Index = transformGroupClauseExpr(flatresult, null, pstate, n, targetlist, sortClause, exprKind, useSQL99, false);
      content = lappend(content, makeGroupingSet(GROUPING_SET_SIMPLE, list_make1_impl(T_IntList, list_make_int_cell(ref | 0)), exprLocation(n)));
    }
  }
  // Arbitrarily cap the size of CUBE, which has exponential growth
  if (gset.kind === GROUPING_SET_CUBE) {
    if (list_length(content) > 12) {
      throw ereport(21, $c, 2586, 'transformGroupingSet')(errcode(17039621), errmsg("CUBE is limited to 12 elements"), parser_errposition(pstate, gset.location));
    }
  }
  return makeGroupingSet(gset.kind, content, gset.location) as any as Node;
}

/**
 * transformGroupClause -
 *   transform a GROUP BY clause
 *
 * GROUP BY items will be added to the targetlist (as resjunk columns)
 * if not already present, so the targetlist must be passed by reference.
 *
 * This is also used for window PARTITION BY clauses (which act almost the
 * same, but are always interpreted per SQL99 rules).
 *
 * Grouping sets make this a lot more complex than it was. Our goal here is
 * twofold: we make a flat list of SortGroupClause nodes referencing each
 * distinct expression used for grouping, with those expressions added to the
 * targetlist if needed. At the same time, we build the groupingSets tree,
 * which stores only ressortgrouprefs as integer lists inside GroupingSet nodes
 * (possibly nested, but limited in depth: a GROUPING_SET_SETS node can contain
 * nested SIMPLE, CUBE or ROLLUP nodes, but not more sets - we flatten that
 * out; while CUBE and ROLLUP can contain only SIMPLE nodes).
 *
 * We skip much of the hard work if there are no grouping sets.
 *
 * One subtlety is that the groupClause list can end up empty while the
 * groupingSets list is not; this happens if there are only empty grouping
 * sets, or an explicit GROUP BY (). This has the same effect as specifying
 * aggregates or a HAVING clause with no GROUP BY; the output is one row per
 * grouping set even if the input is empty.
 *
 * Returns the transformed (flat) groupClause.
 *
 * pstate    ParseState
 * grouplist  clause to transform
 * groupingSets reference to list to contain the grouping set tree
 * targetlist  reference to TargetEntry list
 * sortClause  ORDER BY clause (SortGroupClause nodes)
 * exprKind    expression kind
 * useSQL99    SQL99 rather than SQL92 syntax
 */
export function transformGroupClause(pstate: ParseState, grouplist: List, groupingSets: Arr<List>, targetlist: Arr<List>, sortClause: List, exprKind: ParseExprKind, useSQL99: boolean): List {
  const result = [null] as Arr<List>;
  let flat_grouplist: List = null;
  let gsets: List = null;
  let gl: ListCell = null;
  const hasGroupingSets = [false];
  let seen_local: Bitmapset = null;
  // Recursively flatten implicit RowExprs. (Technically this is only needed
  // for GROUP BY, per the syntax rules for grouping sets, but we do it
  // anyway.)
  flat_grouplist = flatten_grouping_sets(grouplist as any as Node, true, hasGroupingSets) as any as List;
  // If the list is now empty, but hasGroupingSets is true, it's because we
  // elided redundant empty grouping sets. Restore a single empty grouping
  // set to leave a canonical form: GROUP BY ()
  if (flat_grouplist === null && hasGroupingSets[0]) {
    flat_grouplist = list_make1_impl(T_List, list_make_ptr_cell(makeGroupingSet(GROUPING_SET_EMPTY, null, exprLocation(grouplist as any as Node))));
  }
  for (let gl__state = { l: flat_grouplist, i: 0 } as ForEachState; gl__state.l !== null && gl__state.i < gl__state.l.length ? (gl = ListCell.at(gl__state.l.elements, gl__state.i), 1) : (gl = null, 0); gl__state.i++) {
    const gexpr: Node = gl.ptr_value;
    if (gexpr.type === T_GroupingSet) {
      const gset: GroupingSet = gexpr as any as GroupingSet;
      switch (gset.kind) {
        case GROUPING_SET_EMPTY:
          gsets = lappend(gsets, gset);
          break;
        case GROUPING_SET_SIMPLE:
          // can't happen
          break;
        case GROUPING_SET_SETS:
        case GROUPING_SET_CUBE:
        case GROUPING_SET_ROLLUP:
          gsets = lappend(gsets, transformGroupingSet(result, pstate, gset, targetlist, sortClause, exprKind, useSQL99, true));
          break;
      }
    } else {
      const ref: Index = transformGroupClauseExpr(result, seen_local, pstate, gexpr, targetlist, sortClause, exprKind, useSQL99, true);
      if (ref > 0) {
        seen_local = bms_add_member(seen_local, ref | 0);
        if (hasGroupingSets[0]) {
          gsets = lappend(gsets, makeGroupingSet(GROUPING_SET_SIMPLE, list_make1_impl(T_IntList, list_make_int_cell(ref | 0)), exprLocation(gexpr)));
        }
      }
    }
  }
  // parser should prevent this
  if (groupingSets) {
    groupingSets[0] = gsets;
  }
  return result[0];
}

/**
 * transformSortClause -
 *   transform an ORDER BY clause
 *
 * ORDER BY items will be added to the targetlist (as resjunk columns)
 * if not already present, so the targetlist must be passed by reference.
 *
 * This is also used for window and aggregate ORDER BY clauses (which act
 * almost the same, but are always interpreted per SQL99 rules).
 */
export function transformSortClause(pstate: ParseState, orderlist: List, targetlist: Arr<List>, exprKind: ParseExprKind, useSQL99: boolean): List {
  let sortlist: List = null;
  let olitem: ListCell = null;
  for (let olitem__state = { l: orderlist, i: 0 } as ForEachState; olitem__state.l !== null && olitem__state.i < olitem__state.l.length ? (olitem = ListCell.at(olitem__state.l.elements, olitem__state.i), 1) : (olitem = null, 0); olitem__state.i++) {
    const sortby: SortBy = olitem.ptr_value;
    let tle: TargetEntry = null;
    if (useSQL99) {
      tle = findTargetlistEntrySQL99(pstate, sortby.node, targetlist, exprKind);
    } else {
      tle = findTargetlistEntrySQL92(pstate, sortby.node, targetlist, exprKind);
    }
    sortlist = addTargetToSortList(pstate, tle, sortlist, targetlist[0], sortby);
  }
  return sortlist;
}

/**
 * transformWindowDefinitions -
 *   transform window definitions (WindowDef to WindowClause)
 */
export function transformWindowDefinitions(pstate: ParseState, windowdefs: List, targetlist: Arr<List>): List {
  let result: List = null;
  let winref: Index = 0;
  let lc: ListCell = null;
  for (let lc__state = { l: windowdefs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const windef: WindowDef = lc.ptr_value;
    let refwc: WindowClause = null;
    let partitionClause: List = null;
    let orderClause: List = null;
    const rangeopfamily = [InvalidOid];
    const rangeopcintype = [InvalidOid];
    let wc: WindowClause = null;
    winref = (winref + 1) >>> 0;
    // Check for duplicate window names.
    if (windef.name !== null && findWindowClause(result, windef.name) !== null) {
      throw ereport(21, $c, 2792, 'transformWindowDefinitions')(errcode(655492), errmsg("window \"%s\" is already defined", windef.name), parser_errposition(pstate, windef.location));
    }
    // If it references a previous window, look that up.
    if (windef.refname) {
      refwc = findWindowClause(result, windef.refname);
      if (refwc === null) {
        throw ereport(21, $c, 2804, 'transformWindowDefinitions')(errcode(67137668), errmsg("window \"%s\" does not exist", windef.refname), parser_errposition(pstate, windef.location));
      }
    }
    // Transform PARTITION and ORDER specs, if any.  These are treated
    // almost exactly like top-level GROUP BY and ORDER BY clauses,
    // including the special handling of nondefault operator semantics.
    orderClause = transformSortClause(pstate, windef.orderClause, targetlist, EXPR_KIND_WINDOW_ORDER, true); // force SQL99 rules
    partitionClause = transformGroupClause(pstate, windef.partitionClause, null, targetlist, orderClause, EXPR_KIND_WINDOW_PARTITION, true); // force SQL99 rules
    // And prepare the new WindowClause.
    wc = makeNode(WindowClause, T_WindowClause);
    wc.name = windef.name;
    wc.refname = windef.refname;
    // Per spec, a windowdef that references a previous one copies the
    // previous partition clause (and mustn't specify its own).  It can
    // specify its own ordering clause, but only if the previous one had
    // none.  It always specifies its own frame clause, and the previous
    // one must not have a frame clause.  Yeah, it's bizarre that each of
    // these cases works differently, but SQL:2008 says so; see 7.11
    // <window clause> syntax rule 10 and general rule 1.  The frame
    // clause rule is especially bizarre because it makes "OVER foo"
    // different from "OVER (foo)", and requires the latter to throw an
    // error if foo has a nondefault frame clause.  Well, ours not to
    // reason why, but we do go out of our way to throw a useful error
    // message for such cases.
    if (refwc) {
      if (partitionClause) {
        throw ereport(21, $c, 2853, 'transformWindowDefinitions')(errcode(655492), errmsg("cannot override PARTITION BY clause of window \"%s\"", windef.refname), parser_errposition(pstate, windef.location));
      }
      wc.partitionClause = copyObjectImpl(refwc.partitionClause);
    } else {
      wc.partitionClause = partitionClause;
    }
    if (refwc) {
      if (orderClause !== null && refwc.orderClause !== null) {
        throw ereport(21, $c, 2865, 'transformWindowDefinitions')(errcode(655492), errmsg("cannot override ORDER BY clause of window \"%s\"", windef.refname), parser_errposition(pstate, windef.location));
      }
      if (orderClause) {
        wc.orderClause = orderClause;
        wc.copiedOrder = false;
      } else {
        wc.orderClause = copyObjectImpl(refwc.orderClause);
        wc.copiedOrder = true;
      }
    } else {
      wc.orderClause = orderClause;
      wc.copiedOrder = false;
    }
    if (refwc !== null && refwc.frameOptions !== FRAMEOPTION_DEFAULTS) {
      // Use this message if this is a WINDOW clause, or if it's an OVER
      // clause that includes ORDER BY or framing clauses.  (We already
      // rejected PARTITION BY above, so no need to check that.)
      if (windef.name !== null || orderClause !== null || windef.frameOptions !== FRAMEOPTION_DEFAULTS) {
        throw ereport(21, $c, 2895, 'transformWindowDefinitions')(errcode(655492), errmsg("cannot copy window \"%s\" because it has a frame clause", windef.refname), parser_errposition(pstate, windef.location));
      }
      // Else this clause is just OVER (foo), so say this:
      throw ereport(21, $c, 2901, 'transformWindowDefinitions')(errcode(655492), errmsg("cannot copy window \"%s\" because it has a frame clause", windef.refname), errhint("Omit the parentheses in this OVER clause."), parser_errposition(pstate, windef.location));
    }
    wc.frameOptions = windef.frameOptions;
    // RANGE offset PRECEDING/FOLLOWING requires exactly one ORDER BY
    // column; check that and get its sort opfamily info.
    if ((wc.frameOptions & FRAMEOPTION_RANGE) !== 0 && (wc.frameOptions & (FRAMEOPTION_START_OFFSET | FRAMEOPTION_END_OFFSET)) !== 0) {
      let sortcl: SortGroupClause = null;
      let sortkey: Node = null;
      const rangecmptype = [0];
      if (list_length(wc.orderClause) !== 1) {
        throw ereport(21, $c, 2923, 'transformWindowDefinitions')(errcode(655492), errmsg("RANGE with offset PRECEDING/FOLLOWING requires exactly one ORDER BY column"), parser_errposition(pstate, windef.location));
      }
      sortcl = list_nth_cell(wc.orderClause, 0).ptr_value;
      sortkey = get_sortgroupclause_expr(sortcl, targetlist[0]);
      // Find the sort operator in pg_amop
      if (!get_ordering_op_properties(sortcl.sortop, rangeopfamily, rangeopcintype, rangecmptype)) {
        throw elog(21, $c, 2934, 'transformWindowDefinitions')("operator %u is not a valid ordering operator", sortcl.sortop);
      }
      // Record properties of sort ordering
      wc.inRangeColl = exprCollation(sortkey);
      wc.inRangeAsc = !sortcl.reverse_sort;
      wc.inRangeNullsFirst = sortcl.nulls_first;
    }
    // Per spec, GROUPS mode requires an ORDER BY clause
    if (wc.frameOptions & FRAMEOPTION_GROUPS) {
      if (wc.orderClause === null) {
        throw ereport(21, $c, 2946, 'transformWindowDefinitions')(errcode(655492), errmsg("GROUPS mode requires an ORDER BY clause"), parser_errposition(pstate, windef.location));
      }
    }
    // Process frame offset expressions
    wc.startOffset = transformFrameOffset(pstate, wc.frameOptions, rangeopfamily[0], rangeopcintype[0], wc.startInRangeFunc$, windef.startOffset);
    wc.endOffset = transformFrameOffset(pstate, wc.frameOptions, rangeopfamily[0], rangeopcintype[0], wc.endInRangeFunc$, windef.endOffset);
    wc.winref = winref;
    result = lappend(result, wc);
  }
  return result;
}

/**
 * transformDistinctClause -
 *   transform a DISTINCT clause
 *
 * Since we may need to add items to the query's targetlist, that list
 * is passed by reference.
 *
 * As with GROUP BY, we absorb the sorting semantics of ORDER BY as much as
 * possible into the distinctClause.  This avoids a possible need to re-sort,
 * and allows the user to choose the equality semantics used by DISTINCT,
 * should she be working with a datatype that has more than one equality
 * operator.
 *
 * is_agg is true if we are transforming an aggregate(DISTINCT ...)
 * function call.  This does not affect any behavior, only the phrasing
 * of error messages.
 */
export function transformDistinctClause(pstate: ParseState, targetlist: Arr<List>, sortClause: List, is_agg: boolean): List {
  let result: List = null;
  let slitem: ListCell = null;
  let tlitem: ListCell = null;
  // The distinctClause should consist of all ORDER BY items followed by all
  // other non-resjunk targetlist items.  There must not be any resjunk
  // ORDER BY items --- that would imply that we are sorting by a value that
  // isn't necessarily unique within a DISTINCT group, so the results
  // wouldn't be well-defined.  This construction ensures we follow the rule
  // that sortClause and distinctClause match; in fact the sortClause will
  // always be a prefix of distinctClause.
  //
  // Note a corner case: the same TLE could be in the ORDER BY list multiple
  // times with different sortops.  We have to include it in the
  // distinctClause the same way to preserve the prefix property. The net
  // effect will be that the TLE value will be made unique according to both
  // sortops.
  for (let slitem__state = { l: sortClause, i: 0 } as ForEachState; slitem__state.l !== null && slitem__state.i < slitem__state.l.length ? (slitem = ListCell.at(slitem__state.l.elements, slitem__state.i), 1) : (slitem = null, 0); slitem__state.i++) {
    const scl: SortGroupClause = slitem.ptr_value;
    const tle: TargetEntry = get_sortgroupclause_tle(scl, targetlist[0]);
    if (tle.resjunk) {
      throw ereport(21, $c, 3015, 'transformDistinctClause')(errcode(393348), is_agg ? errmsg("in an aggregate with DISTINCT, ORDER BY expressions must appear in argument list") : errmsg("for SELECT DISTINCT, ORDER BY expressions must appear in select list"), parser_errposition(pstate, exprLocation(tle.expr as any as Node)));
    }
    result = lappend(result, copyObjectImpl(scl));
  }
  // Now add any remaining non-resjunk tlist items, using default sort/group
  // semantics for their data types.
  for (let tlitem__state = { l: targetlist[0], i: 0 } as ForEachState; tlitem__state.l !== null && tlitem__state.i < tlitem__state.l.length ? (tlitem = ListCell.at(tlitem__state.l.elements, tlitem__state.i), 1) : (tlitem = null, 0); tlitem__state.i++) {
    const tle: TargetEntry = tlitem.ptr_value;
    if (tle.resjunk) {
      continue;
    }
    // ignore junk
    result = addTargetToGroupList(pstate, tle, result, targetlist[0], exprLocation(tle.expr as any as Node));
  }
  // Complain if we found nothing to make DISTINCT.  Returning an empty list
  // would cause the parsed Query to look like it didn't have DISTINCT, with
  // results that would probably surprise the user.  Note: this case is
  // presently impossible for aggregates because of grammar restrictions,
  // but we check anyway.
  if (result === null) {
    throw ereport(21, $c, 3048, 'transformDistinctClause')(errcode(16801924), is_agg ? errmsg("an aggregate with DISTINCT must have at least one argument") : errmsg("SELECT DISTINCT must have at least one column"));
  }
  return result;
}

/**
 * transformDistinctOnClause -
 *   transform a DISTINCT ON clause
 *
 * Since we may need to add items to the query's targetlist, that list
 * is passed by reference.
 *
 * As with GROUP BY, we absorb the sorting semantics of ORDER BY as much as
 * possible into the distinctClause.  This avoids a possible need to re-sort,
 * and allows the user to choose the equality semantics used by DISTINCT,
 * should she be working with a datatype that has more than one equality
 * operator.
 */
export function transformDistinctOnClause(pstate: ParseState, distinctlist: List, targetlist: Arr<List>, sortClause: List): List {
  let result: List = null;
  let sortgrouprefs: List = null;
  let skipped_sortitem: boolean = false;
  let lc: ListCell = null;
  let lc2: ListCell = null;
  // Add all the DISTINCT ON expressions to the tlist (if not already
  // present, they are added as resjunk items).  Assign sortgroupref numbers
  // to them, and make a list of these numbers.  (NB: we rely below on the
  // sortgrouprefs list being one-for-one with the original distinctlist.
  // Also notice that we could have duplicate DISTINCT ON expressions and
  // hence duplicate entries in sortgrouprefs.)
  for (let lc__state = { l: distinctlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const dexpr: Node = lc.ptr_value;
    let sortgroupref: number = 0;
    let tle: TargetEntry = null;
    tle = findTargetlistEntrySQL92(pstate, dexpr, targetlist, EXPR_KIND_DISTINCT_ON);
    sortgroupref = assignSortGroupRef(tle, targetlist[0]) | 0;
    sortgrouprefs = lappend_int(sortgrouprefs, sortgroupref);
  }
  // If the user writes both DISTINCT ON and ORDER BY, adopt the sorting
  // semantics from ORDER BY items that match DISTINCT ON items, and also
  // adopt their column sort order.  We insist that the distinctClause and
  // sortClause match, so throw error if we find the need to add any more
  // distinctClause items after we've skipped an ORDER BY item that wasn't
  // in DISTINCT ON.
  skipped_sortitem = false;
  for (let lc__state = { l: sortClause, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const scl: SortGroupClause = lc.ptr_value;
    if (list_member_int(sortgrouprefs, scl.tleSortGroupRef | 0)) {
      if (skipped_sortitem) {
        throw ereport(21, $c, 3116, 'transformDistinctOnClause')(errcode(393348), errmsg("SELECT DISTINCT ON expressions must match initial ORDER BY expressions"), parser_errposition(pstate, get_matching_location(scl.tleSortGroupRef | 0, sortgrouprefs, distinctlist)));
      } else {
        result = lappend(result, copyObjectImpl(scl));
      }
    } else {
      skipped_sortitem = true;
    }
  }
  // Now add any remaining DISTINCT ON items, using default sort/group
  // semantics for their data types.  (Note: this is pretty questionable; if
  // the ORDER BY list doesn't include all the DISTINCT ON items and more
  // besides, you certainly aren't using DISTINCT ON in the intended way,
  // and you probably aren't going to get consistent results.  It might be
  // better to throw an error or warning here.  But historically we've
  // allowed it, so keep doing so.)
  for (let lc__state = { l1: distinctlist, l2: sortgrouprefs, i: 0 } as ForBothState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, lc2 = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, lc !== null && lc2 !== null); lc__state.i++) {
    const dexpr: Node = lc.ptr_value;
    const sortgroupref: number = lc2.int_value;
    const tle: TargetEntry = get_sortgroupref_tle(sortgroupref >>> 0, targetlist[0]);
    if (targetIsInSortList(tle, InvalidOid, result)) {
      continue;
    }
    // already in list (with some semantics)
    if (skipped_sortitem) {
      throw ereport(21, $c, 3148, 'transformDistinctOnClause')(errcode(393348), errmsg("SELECT DISTINCT ON expressions must match initial ORDER BY expressions"), parser_errposition(pstate, exprLocation(dexpr)));
    }
    result = addTargetToGroupList(pstate, tle, result, targetlist[0], exprLocation(dexpr));
  }
  // An empty result list is impossible here because of grammar
  // restrictions.
  return result;
}

/**
 * get_matching_location
 *   Get the exprLocation of the exprs member corresponding to the
 *   (first) member of sortgrouprefs that equals sortgroupref.
 *
 * This is used so that we can point at a troublesome DISTINCT ON entry.
 * (Note that we need to use the original untransformed DISTINCT ON list
 * item, as whatever TLE it corresponds to will very possibly have a
 * parse location pointing to some matching entry in the SELECT list
 * or ORDER BY list.)
 */
export function get_matching_location(sortgroupref: number, sortgrouprefs: List, exprs: List): number {
  let lcs: ListCell = null;
  let lce: ListCell = null;
  for (let lcs__state = { l1: sortgrouprefs, l2: exprs, i: 0 } as ForBothState; (lcs = lcs__state.l1 !== null && lcs__state.i < lcs__state.l1.length ? ListCell.at(lcs__state.l1.elements, lcs__state.i) : null, lce = lcs__state.l2 !== null && lcs__state.i < lcs__state.l2.length ? ListCell.at(lcs__state.l2.elements, lcs__state.i) : null, lcs !== null && lce !== null); lcs__state.i++) {
    if (lcs.int_value === sortgroupref) {
      return exprLocation(lce.ptr_value);
    }
  }
  // if no match, caller blew it
  throw elog(21, $c, 3189, 'get_matching_location')("get_matching_location: no matching sortgroupref");
  return -1; // keep compiler quiet
}

/**
 * resolve_unique_index_expr
 *   Infer a unique index from a list of indexElems, for ON
 *   CONFLICT clause
 *
 * Perform parse analysis of expressions and columns appearing within ON
 * CONFLICT clause.  During planning, the returned list of expressions is used
 * to infer which unique index to use.
 */
export function resolve_unique_index_expr(pstate: ParseState, infer: InferClause, heapRel: RelationData): List {
  let result: List = null;
  let l: ListCell = null;
  for (let l__state = { l: infer.indexElems, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const ielem: IndexElem = l.ptr_value;
    const pInfer: InferenceElem = makeNode(InferenceElem, T_InferenceElem);
    let parse: Node = null;
    // Raw grammar re-uses CREATE INDEX infrastructure for unique index
    // inference clause, and so will accept opclasses by name and so on.
    //
    // Make no attempt to match ASC or DESC ordering, NULLS FIRST/NULLS
    // LAST ordering or opclass options, since those are not significant
    // for inference purposes (any unique index matching the inference
    // specification in other regards is accepted indifferently). Actively
    // reject this as wrong-headed.
    if (ielem.ordering !== SORTBY_DEFAULT) {
      throw ereport(21, $c, 3226, 'resolve_unique_index_expr')(errcode(393348), errmsg("%s is not allowed in ON CONFLICT clause", "ASC/DESC"), parser_errposition(pstate, ielem.location));
    }
    if (ielem.nulls_ordering !== SORTBY_NULLS_DEFAULT) {
      throw ereport(21, $c, 3232, 'resolve_unique_index_expr')(errcode(393348), errmsg("%s is not allowed in ON CONFLICT clause", "NULLS FIRST/LAST"), parser_errposition(pstate, ielem.location));
    }
    if (ielem.opclassopts) {
      throw ereport(21, $c, 3238, 'resolve_unique_index_expr')(errcode(393348), errmsg("operator class options are not allowed in ON CONFLICT clause"), parser_errposition(pstate, ielem.location));
    }
    if (ielem.expr === null) {
      // Simple index attribute
      let n: ColumnRef = null;
      // Grammar won't have built raw expression for us in event of
      // plain column reference.  Create one directly, and perform
      // expression transformation.  Planner expects this, and performs
      // its own normalization for the purposes of matching against
      // pg_index.
      n = makeNode(ColumnRef, T_ColumnRef);
      n.fields = list_make1_impl(T_List, list_make_ptr_cell(makeString(ielem.name)));
      // Location is approximately that of inference specification
      n.location = infer.location;
      parse = n as any as Node;
    } else {
      // Do parse transformation of the raw expression
      parse = ielem.expr;
    }
    // transformExpr() will reject subqueries, aggregates, window
    // functions, and SRFs, based on being passed
    // EXPR_KIND_INDEX_EXPRESSION.  So we needn't worry about those
    // further ... not that they would match any available index
    // expression anyway.
    pInfer.expr = transformExpr(pstate, parse, EXPR_KIND_INDEX_EXPRESSION);
    // Perform lookup of collation and operator class as required
    if (ielem.collation === null) {
      pInfer.infercollid = InvalidOid;
    } else {
      pInfer.infercollid = LookupCollation(pstate, ielem.collation, ielem.location);
    }
    if (ielem.opclass === null) {
      pInfer.inferopclass = InvalidOid;
    } else {
      pInfer.inferopclass = get_opclass_oid(BTREE_AM_OID, ielem.opclass, false);
    }
    result = lappend(result, pInfer);
  }
  return result;
}

/**
 * transformOnConflictArbiter -
 *   transform arbiter expressions in an ON CONFLICT clause.
 *
 * Transformed expressions used to infer one unique index relation to serve as
 * an ON CONFLICT arbiter.  Partial unique indexes may be inferred using WHERE
 * clause from inference specification clause.
 */
export function transformOnConflictArbiter(pstate: ParseState, onConflictClause: OnConflictClause, arbiterExpr: Arr<List>, arbiterWhere: Arr<Node>, constraint: Arr<Oid>): void {
  const infer: InferClause = onConflictClause.infer;
  arbiterExpr[0] = null;
  arbiterWhere[0] = null;
  constraint[0] = InvalidOid;
  if ((onConflictClause.action === ONCONFLICT_UPDATE || onConflictClause.action === ONCONFLICT_SELECT) && infer === null) {
    throw ereport(21, $c, 3317, 'transformOnConflictArbiter')(errcode(16801924), errmsg("ON CONFLICT DO %s requires inference specification or constraint name", onConflictClause.action === ONCONFLICT_UPDATE ? $("UPDATE") : $("SELECT")), errhint("For example, ON CONFLICT (column_name)."), parser_errposition(pstate, exprLocation(onConflictClause as any as Node)));
  }
  // To simplify certain aspects of its design, speculative insertion into
  // system catalogs is disallowed
  if (IsCatalogRelation(pstate.p_target_relation)) {
    throw ereport(21, $c, 3330, 'transformOnConflictArbiter')(errcode(1088), errmsg("ON CONFLICT is not supported with system catalog tables"), parser_errposition(pstate, exprLocation(onConflictClause as any as Node)));
  }
  // Same applies to table used by logical decoding as catalog table
  if (pstate.p_target_relation.rd_options !== null && (pstate.p_target_relation.rd_rel.relkind === 114 /* 'r' */ || pstate.p_target_relation.rd_rel.relkind === 109 /* 'm' */) ? +StdRdOptions.of(pstate.p_target_relation.rd_options).user_catalog_table : 0) {
    throw ereport(21, $c, 3338, 'transformOnConflictArbiter')(errcode(1088), errmsg("ON CONFLICT is not supported on table \"%s\" used as a catalog table", pstate.p_target_relation.rd_rel.relname.data), parser_errposition(pstate, exprLocation(onConflictClause as any as Node)));
  }
  // ON CONFLICT DO NOTHING does not require an inference clause
  if (infer) {
    if (infer.indexElems) {
      arbiterExpr[0] = resolve_unique_index_expr(pstate, infer, pstate.p_target_relation);
    }
    // Handling inference WHERE clause (for partial unique index
    // inference)
    if (infer.whereClause) {
      arbiterWhere[0] = transformExpr(pstate, infer.whereClause, EXPR_KIND_INDEX_PREDICATE);
    }
    // If the arbiter is specified by constraint name, get the constraint
    // OID and mark the constrained columns as requiring SELECT privilege,
    // in the same way as would have happened if the arbiter had been
    // specified by explicit reference to the constraint's index columns.
    if (infer.conname) {
      const relid: Oid = pstate.p_target_relation.rd_id;
      const perminfo: RTEPermissionInfo = pstate.p_target_nsitem.p_perminfo;
      let conattnos: Bitmapset = null;
      conattnos = get_relation_constraint_attnos(relid, infer.conname, false, constraint);
      // Make sure the rel as a whole is marked for SELECT access
      perminfo.requiredPerms = perminfo.requiredPerms | 2n;
      // Mark the constrained columns as requiring SELECT access
      perminfo.selectedCols = bms_add_members(perminfo.selectedCols, conattnos);
    }
  }
  // It's convenient to form a list of expressions based on the
  // representation used by CREATE INDEX, since the same restrictions are
  // appropriate (e.g. on subqueries).  However, from here on, a dedicated
  // primnode representation is used for inference elements, and so
  // assign_query_collations() can be trusted to do the right thing with the
  // post parse analysis query tree inference clause representation.
}

/**
 * addTargetToSortList
 *   If the given targetlist entry isn't already in the SortGroupClause
 *   list, add it to the end of the list, using the given sort ordering
 *   info.
 *
 * Returns the updated SortGroupClause list.
 */
export function addTargetToSortList(pstate: ParseState, tle: TargetEntry, sortlist: List, targetlist: List, sortby: SortBy): List {
  let restype: Oid = exprType(tle.expr as any as Node);
  const sortop = [0];
  const eqop = [0];
  const hashable = [false];
  const reverse = [false];
  let location: number = 0;
  // if tlist item is an UNKNOWN literal, change it to TEXT
  if (restype === UNKNOWNOID) {
    tle.expr = coerce_type(pstate, tle.expr as any as Node, restype, TEXTOID, -1, COERCION_IMPLICIT, COERCE_IMPLICIT_CAST, -1) as any as Expr;
    restype = TEXTOID;
  }
  // Rather than clutter the API of get_sort_group_operators and the other
  // functions we're about to use, make use of error context callback to
  // mark any error reports with a parse position.  We point to the operator
  // location if present, else to the expression being sorted.  (NB: use the
  // original untransformed expression here; the TLE entry might well point
  // at a duplicate expression in the regular SELECT list.)
  location = sortby.location;
  if (location < 0) {
    location = exprLocation(sortby.node);
  }
  const pcbstate = new ParseCallbackState();
  setup_parser_errposition_callback(pcbstate, pstate, location);
  // determine the sortop, eqop, and directionality
  switch (sortby.sortby_dir) {
    case SORTBY_DEFAULT:
    case SORTBY_ASC:
      get_sort_group_operators(restype, true, true, false, sortop, eqop, null, hashable);
      reverse[0] = false;
      break;
    case SORTBY_DESC:
      get_sort_group_operators(restype, false, true, true, null, eqop, sortop, hashable);
      reverse[0] = true;
      break;
    case SORTBY_USING:
      sortop[0] = compatible_oper_opid(sortby.useOp, restype, restype, false);
      // Verify it's a valid ordering operator, fetch the corresponding
      // equality operator, and determine whether to consider it like
      // ASC or DESC.
      eqop[0] = get_equality_op_for_ordering_op(sortop[0], reverse);
      if (eqop[0] === 0) {
        throw ereport(21, $c, 3469, 'addTargetToSortList')(errcode(151027844), errmsg("operator %s is not a valid ordering operator", list_last_cell(sortby.useOp).ptr_value.sval), errhint("Ordering operators must be \"<\" or \">\" members of btree operator families."));
      }
      // Also see if the equality operator is hashable.
      hashable[0] = op_hashjoinable(eqop[0], restype);
      break;
    default:
      throw elog(21, $c, 3481, 'addTargetToSortList')("unrecognized sortby_dir: %d", sortby.sortby_dir);
      sortop[0] = InvalidOid; // keep compiler quiet
      eqop[0] = InvalidOid;
      hashable[0] = false;
      reverse[0] = false;
      break;
  }
  cancel_parser_errposition_callback(pcbstate);
  // avoid making duplicate sortlist entries
  if (!targetIsInSortList(tle, sortop[0], sortlist)) {
    const sortcl: SortGroupClause = makeNode(SortGroupClause, T_SortGroupClause);
    sortcl.tleSortGroupRef = assignSortGroupRef(tle, targetlist);
    sortcl.eqop = eqop[0];
    sortcl.sortop = sortop[0];
    sortcl.hashable = hashable[0];
    sortcl.reverse_sort = reverse[0];
    switch (sortby.sortby_nulls) {
      case SORTBY_NULLS_DEFAULT:
        // NULLS FIRST is default for DESC; other way for ASC
        sortcl.nulls_first = reverse[0];
        break;
      case SORTBY_NULLS_FIRST:
        sortcl.nulls_first = true;
        break;
      case SORTBY_NULLS_LAST:
        sortcl.nulls_first = false;
        break;
      default:
        throw elog(21, $c, 3516, 'addTargetToSortList')("unrecognized sortby_nulls: %d", sortby.sortby_nulls);
        break;
    }
    sortlist = lappend(sortlist, sortcl);
  }
  return sortlist;
}

/**
 * addTargetToGroupList
 *   If the given targetlist entry isn't already in the SortGroupClause
 *   list, add it to the end of the list, using default sort/group
 *   semantics.
 *
 * This is very similar to addTargetToSortList, except that we allow the
 * case where only a grouping (equality) operator can be found, and that
 * the TLE is considered "already in the list" if it appears there with any
 * sorting semantics.
 *
 * location is the parse location to be fingered in event of trouble.  Note
 * that we can't rely on exprLocation(tle->expr), because that might point
 * to a SELECT item that matches the GROUP BY item; it'd be pretty confusing
 * to report such a location.
 *
 * Returns the updated SortGroupClause list.
 */
export function addTargetToGroupList(pstate: ParseState, tle: TargetEntry, grouplist: List, targetlist: List, location: number): List {
  let restype: Oid = exprType(tle.expr as any as Node);
  // if tlist item is an UNKNOWN literal, change it to TEXT
  if (restype === UNKNOWNOID) {
    tle.expr = coerce_type(pstate, tle.expr as any as Node, restype, TEXTOID, -1, COERCION_IMPLICIT, COERCE_IMPLICIT_CAST, -1) as any as Expr;
    restype = TEXTOID;
  }
  // avoid making duplicate grouplist entries
  if (!targetIsInSortList(tle, InvalidOid, grouplist)) {
    const grpcl: SortGroupClause = makeNode(SortGroupClause, T_SortGroupClause);
    const sortop = [0];
    const eqop = [0];
    const hashable = [false];
    const pcbstate = new ParseCallbackState();
    setup_parser_errposition_callback(pcbstate, pstate, location);
    // determine the eqop and optional sortop
    get_sort_group_operators(restype, false, true, false, sortop, eqop, null, hashable);
    cancel_parser_errposition_callback(pcbstate);
    grpcl.tleSortGroupRef = assignSortGroupRef(tle, targetlist);
    grpcl.eqop = eqop[0];
    grpcl.sortop = sortop[0];
    grpcl.reverse_sort = false;
    // sortop is "less than", or
    // InvalidOid
    grpcl.nulls_first = false; // OK with or without sortop
    grpcl.hashable = hashable[0];
    grouplist = lappend(grouplist, grpcl);
  }
  return grouplist;
}

/**
 * assignSortGroupRef
 *   Assign the targetentry an unused ressortgroupref, if it doesn't
 *   already have one.  Return the assigned or pre-existing refnumber.
 *
 * 'tlist' is the targetlist containing (or to contain) the given targetentry.
 */
export function assignSortGroupRef(tle: TargetEntry, tlist: List): Index {
  let maxRef: Index = 0;
  let l: ListCell = null;
  if (tle.ressortgroupref) { // already has one?
    return tle.ressortgroupref;
  }
  // easiest way to pick an unused refnumber: max used + 1
  maxRef = 0;
  for (let l__state = { l: tlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const ref: Index = l.ptr_value.ressortgroupref;
    if (ref > maxRef) {
      maxRef = ref;
    }
  }
  tle.ressortgroupref = (maxRef + 1) >>> 0;
  return tle.ressortgroupref;
}

/**
 * targetIsInSortList
 *   Is the given target item already in the sortlist?
 *   If sortop is not InvalidOid, also test for a match to the sortop.
 *
 * It is not an oversight that this function ignores the nulls_first flag.
 * We check sortop when determining if an ORDER BY item is redundant with
 * earlier ORDER BY items, because it's conceivable that "ORDER BY
 * foo USING <, foo USING <<<" is not redundant, if <<< distinguishes
 * values that < considers equal.  We need not check nulls_first
 * however, because a lower-order column with the same sortop but
 * opposite nulls direction is redundant.  Also, we can consider
 * ORDER BY foo ASC, foo DESC redundant, so check for a commutator match.
 *
 * Works for both ordering and grouping lists (sortop would normally be
 * InvalidOid when considering grouping).  Note that the main reason we need
 * this routine (and not just a quick test for nonzeroness of ressortgroupref)
 * is that a TLE might be in only one of the lists.
 */
export function targetIsInSortList(tle: TargetEntry, sortop: Oid, sortList: List): boolean {
  const ref: Index = tle.ressortgroupref;
  let l: ListCell = null;
  // no need to scan list if tle has no marker
  if (ref === 0) {
    return false;
  }
  for (let l__state = { l: sortList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const scl: SortGroupClause = l.ptr_value;
    if (scl.tleSortGroupRef === ref && (sortop === InvalidOid || sortop === scl.sortop || sortop === get_commutator(scl.sortop))) {
      return true;
    }
  }
  return false;
}

/**
 * findWindowClause
 *   Find the named WindowClause in the list, or return NULL if not there
 */
export function findWindowClause(wclist: List, name: Ptr): WindowClause {
  let l: ListCell = null;
  for (let l__state = { l: wclist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const wc: WindowClause = l.ptr_value;
    if (wc.name !== null && strcmp(wc.name, name) === 0) {
      return wc;
    }
  }
  return null;
}

/**
 * transformFrameOffset
 *   Process a window frame offset expression
 *
 * In RANGE mode, rangeopfamily is the sort opfamily for the input ORDER BY
 * column, and rangeopcintype is the input data type the sort operator is
 * registered with.  We expect the in_range function to be registered with
 * that same type.  (In binary-compatible cases, it might be different from
 * the input column's actual type, so we can't use that for the lookups.)
 * We'll return the OID of the in_range function to *inRangeFunc.
 */
export function transformFrameOffset(pstate: ParseState, frameOptions: number, rangeopfamily: Oid, rangeopcintype: Oid, inRangeFunc: Arr<Oid>, clause: Node): Node {
  let constructName: Ptr = null;
  let node: Node = null;
  inRangeFunc[0] = InvalidOid; // default result
  // Quick exit if no offset expression
  if (clause === null) {
    return null;
  }
  if (frameOptions & FRAMEOPTION_ROWS) {
    // Transform the raw expression tree
    node = transformExpr(pstate, clause, EXPR_KIND_WINDOW_FRAME_ROWS);
    // Like LIMIT clause, simply coerce to int8
    constructName = $("ROWS");
    node = coerce_to_specific_type(pstate, node, INT8OID, constructName);
  } else if (frameOptions & FRAMEOPTION_RANGE) {
    // We must look up the in_range support function that's to be used,
    // possibly choosing one of several, and coerce the "offset" value to
    // the appropriate input type.
    const nodeType = [0];
    let preferredType: Oid = 0;
    let nfuncs: number = 0;
    let nmatches: number = 0;
    let selectedType: Oid = InvalidOid;
    let selectedFunc: Oid = InvalidOid;
    let proclist: CatCList = null;
    let i: number = 0;
    // Transform the raw expression tree
    node = transformExpr(pstate, clause, EXPR_KIND_WINDOW_FRAME_RANGE);
    nodeType[0] = exprType(node);
    // If there are multiple candidates, we'll prefer the one that exactly
    // matches nodeType; or if nodeType is as yet unknown, prefer the one
    // that exactly matches the sort column type.  (The second rule is
    // like what we do for "known_type operator unknown".)
    preferredType = nodeType[0] !== UNKNOWNOID ? nodeType[0] : rangeopcintype;
    // Find the in_range support functions applicable to this case
    proclist = SearchSysCacheList(AMPROCNUM, 2, ObjectIdGetDatum(rangeopfamily), ObjectIdGetDatum(rangeopcintype), 0);
    for (i = 0; i < proclist.n_members; i++) {
      const proctup: HeapTupleData = proclist.members[i].tuple;
      const procform: FormData_pg_amproc = FormData_pg_amproc.of(GETSTRUCT(proctup));
      // The search will find all support proc types; ignore others
      if (procform.amprocnum !== BTINRANGE_PROC) {
        continue;
      }
      nfuncs++;
      // Ignore function if given value can't be coerced to that type
      if (!can_coerce_type(1, nodeType, refAt(procform, 12, "u32"), COERCION_IMPLICIT)) {
        continue;
      }
      nmatches++;
      // Remember preferred match, or any match if didn't find that
      if (selectedType !== preferredType) {
        selectedType = procform.amprocrighttype;
        selectedFunc = procform.amproc;
      }
    }
    ReleaseCatCacheList(proclist);
    // Throw error if needed.  It seems worth taking the trouble to
    // distinguish "no support at all" from "you didn't match any
    // available offset type".
    if (nfuncs === 0) {
      throw ereport(21, $c, 3785, 'transformFrameOffset')(errcode(1088), errmsg("RANGE with offset PRECEDING/FOLLOWING is not supported for column type %s", format_type_be(rangeopcintype)), parser_errposition(pstate, exprLocation(node)));
    }
    if (nmatches === 0) {
      throw ereport(21, $c, 3791, 'transformFrameOffset')(errcode(1088), errmsg("RANGE with offset PRECEDING/FOLLOWING is not supported for column type %s and offset type %s", format_type_be(rangeopcintype), format_type_be(nodeType[0])), errhint("Cast the offset value to an appropriate type."), parser_errposition(pstate, exprLocation(node)));
    }
    if (nmatches !== 1 && selectedType !== preferredType) {
      throw ereport(21, $c, 3799, 'transformFrameOffset')(errcode(1088), errmsg("RANGE with offset PRECEDING/FOLLOWING has multiple interpretations for column type %s and offset type %s", format_type_be(rangeopcintype), format_type_be(nodeType[0])), errhint("Cast the offset value to the exact intended type."), parser_errposition(pstate, exprLocation(node)));
    }
    // OK, coerce the offset to the right type
    constructName = $("RANGE");
    node = coerce_to_specific_type(pstate, node, selectedType, constructName);
    inRangeFunc[0] = selectedFunc;
  } else if (frameOptions & FRAMEOPTION_GROUPS) {
    // Transform the raw expression tree
    node = transformExpr(pstate, clause, EXPR_KIND_WINDOW_FRAME_GROUPS);
    // Like LIMIT clause, simply coerce to int8
    constructName = $("GROUPS");
    node = coerce_to_specific_type(pstate, node, INT8OID, constructName);
  } else {
    node = null;
  }
  // Disallow variables in frame offsets
  checkExprIsVarFree(pstate, node, constructName);
  return node;
}

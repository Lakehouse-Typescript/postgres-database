// analyze.c
//   transform the raw parse tree into a query tree
//
// For optimizable statements, we are careful to obtain a suitable lock on
// each referenced table, and other modules of the backend preserve or
// re-obtain these locks before depending on the results.  It is therefore
// okay to do significant semantic analysis of these statements.  For
// utility commands, no locks are obtained here (and if they were, we could
// not be sure we'd still have them at execution).  Hence the general rule
// for utility commands is to just dump them into a Query node untransformed.
// DECLARE CURSOR, EXPLAIN, and CREATE TABLE AS are exceptions because they
// contain optimizable statements, which we should transform.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/parser/analyze.c
import { query_uses_temp_object } from '../catalog/dependency.ts';
import { getObjectDescription } from '../catalog/objectaddress.ts';
import { defGetBoolean } from '../commands/define.ts';
import { bms_add_member } from '../nodes/bitmapset.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend, lappend_int, lappend_oid, list_copy, list_delete_first, list_delete_last, list_free, list_make1_impl, list_make2_impl, list_truncate } from '../nodes/list.ts';
import { makeAlias, makeFromExpr, makeNullConst, makeTargetEntry, makeVar, makeVarFromTargetEntry } from '../nodes/makefuncs.ts';
import { exprCollation, exprLocation, exprType, exprTypmod } from '../nodes/nodeFuncs.ts';
import { JumbleQuery } from '../nodes/queryjumblefuncs.ts';
import { makeString } from '../nodes/value.ts';
import { expand_function_arguments } from '../optimizer/util/clauses.ts';
import { contain_vars_of_level, locate_var_of_level } from '../optimizer/util/var.ts';
import { parseCheckAggregates } from './parse_agg.ts';
import { setTargetTable, transformDistinctClause, transformDistinctOnClause, transformFromClause, transformGroupClause, transformLimitClause, transformOnConflictArbiter, transformSortClause, transformWhereClause, transformWindowDefinitions } from './parse_clause.ts';
import { coerce_to_common_type, coerce_to_target_type, select_common_type, select_common_typmod } from './parse_coerce.ts';
import { assign_expr_collations, assign_list_collations, assign_query_collations, select_common_collation } from './parse_collate.ts';
import { analyzeCTETargetList, transformWithClause } from './parse_cte.ts';
import { transformExpr } from './parse_expr.ts';
import { ParseFuncOrColumn } from './parse_func.ts';
import { transformMergeStmt } from './parse_merge.ts';
import { cancel_parser_errposition_callback, free_parsestate, make_parsestate, parser_errposition, setup_parser_errposition_callback } from './parse_node.ts';
import { get_sort_group_operators } from './parse_oper.ts';
import { check_variable_parameters, query_contains_extern_params, setup_parse_fixed_parameters, setup_parse_variable_parameters } from './parse_param.ts';
import { GetRTEByRangeTablePosn, addNSItemToQuery, addRangeTableEntryForJoin, addRangeTableEntryForRelation, addRangeTableEntryForSubquery, addRangeTableEntryForValues, attnameAttNum, expandNSItemAttrs, expandNSItemVars, getRTEPermissionInfo, get_parse_rowmark, get_tle_by_resno, refnameNamespaceItem } from './parse_relation.ts';
import { checkInsertTargets, markTargetListOrigins, resolveTargetListUnknowns, transformAssignedExpr, transformAssignmentIndirection, transformExpressionList, transformTargetList, updateTargetListEntry } from './parse_target.ts';
import { typeOrDomainTypeRelid } from './parse_type.ts';
import { pgstat_report_query_id } from '../utils/activity/backend_status.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg, errmsg_plural } from '../utils/error/elog.ts';
import { pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../include/access/sysattr.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { RELKIND_COMPOSITE_TYPE, RELKIND_VIEW, RELPERSISTENCE_UNLOGGED } from '../../include/catalog/pg_class_d.ts';
import { Anum_pg_proc_proargmodes, PROARGMODE_IN, PROARGMODE_INOUT, PROARGMODE_OUT, PROARGMODE_VARIADIC } from '../../include/catalog/pg_proc_d.ts';
import { CHAROID, INT4OID, RECORDARRAYOID, RECORDOID, UNKNOWNOID } from '../../include/catalog/pg_type_d.ts';
import { PROCOID } from '../../include/catalog/syscache_ids.ts';
import { LCS_FORKEYSHARE, LCS_FORNOKEYUPDATE, LCS_FORSHARE, LCS_FORUPDATE, LCS_NONE } from '../../include/nodes/lockoptions.ts';
import { CMD_DELETE, CMD_INSERT, CMD_SELECT, CMD_UPDATE, CMD_UTILITY, JOIN_INNER, ONCONFLICT_SELECT, ONCONFLICT_UPDATE, T_CallStmt, T_CoerceToDomain, T_ColumnRef, T_Const, T_CreateTableAsStmt, T_CurrentOfExpr, T_DeclareCursorStmt, T_DeleteStmt, T_ExplainStmt, T_FieldStore, T_InsertStmt, T_List, T_LockingClause, T_MergeStmt, T_OnConflictExpr, T_PLAssignStmt, T_Param, T_Query, T_RangeTblRef, T_ReturnStmt, T_RowExpr, T_RowMarkClause, T_SelectStmt, T_SetOperationStmt, T_SetToDefault, T_SortGroupClause, T_String, T_SubscriptingRef, T_UpdateStmt, T_Var } from '../../include/nodes/nodes.ts';
import { ACL_DELETE, ACL_INSERT, ACL_SELECT_FOR_UPDATE, ACL_UPDATE, CURSOR_OPT_ASENSITIVE, CURSOR_OPT_HOLD, CURSOR_OPT_INSENSITIVE, CURSOR_OPT_NO_SCROLL, CURSOR_OPT_SCROLL, ColumnRef, CreateTableAsStmt, LockingClause, OBJECT_MATVIEW, OBJECT_TABLE, QSRC_ORIGINAL, Query, RETURNING_OPTION_NEW, RETURNING_OPTION_OLD, RTE_CTE, RTE_FUNCTION, RTE_JOIN, RTE_NAMEDTUPLESTORE, RTE_RELATION, RTE_SUBQUERY, RTE_TABLEFUNC, RTE_VALUES, RowMarkClause, SETOP_INTERSECT, SETOP_NONE, SETOP_UNION, SetOperationStmt, SortGroupClause } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_head, list_length, list_make_ptr_cell, list_nth, list_nth_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { COERCE_IMPLICIT_CAST, COERCION_PLPGSQL, OnConflictExpr, RangeTblRef, SetToDefault, VAR_RETURNING_NEW, VAR_RETURNING_OLD } from '../../include/nodes/primnodes.ts';
import { IsQueryIdEnabled } from '../../include/nodes/queryjumble.inline.ts';
import { EXPR_KIND_CALL_ARGUMENT, EXPR_KIND_GROUP_BY, EXPR_KIND_HAVING, EXPR_KIND_INSERT_TARGET, EXPR_KIND_LIMIT, EXPR_KIND_NONE, EXPR_KIND_OFFSET, EXPR_KIND_ORDER_BY, EXPR_KIND_RETURNING, EXPR_KIND_SELECT_TARGET, EXPR_KIND_UPDATE_SOURCE, EXPR_KIND_UPDATE_TARGET, EXPR_KIND_VALUES, EXPR_KIND_VALUES_SINGLE, EXPR_KIND_WHERE, ParseCallbackState, ParseNamespaceColumn, ParseNamespaceItem } from '../../include/parser/parse_node.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, allocObjs, arrAt, copyAs, elemAt, intPtr, makeNode, newArray, readI32, toInt16 } from '../../runtime/c.ts';
import { DatumGetPointer, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { QueryEnvironment } from '../utils/misc/queryenvironment.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { Index } from '../../include/c.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { LockClauseStrength, LockWaitPolicy } from '../../include/nodes/lockoptions.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ParserSetupHook } from '../../include/nodes/params.ts';
import type { AclMode, CallStmt, CommonTableExpr, DeclareCursorStmt, DefElem, DeleteStmt, ExplainStmt, InsertStmt, MergeStmt, OnConflictClause, PLAssignStmt, RTEPermissionInfo, RangeTblEntry, RawStmt, ResTarget, ReturnStmt, ReturningClause, ReturningOption, SelectStmt, UpdateStmt, WithClause } from '../../include/nodes/parsenodes.ts';
import type { ForBothState, ForEachState, ForFourState, ForThreeState, List } from '../../include/nodes/pg_list.ts';
import type { CoerceToDomain, Expr, FieldStore, FuncExpr, RangeVar, RowExpr, SubscriptingRef, TargetEntry, Var, VarReturningType } from '../../include/nodes/primnodes.ts';
import type { JumbleState } from '../../include/nodes/queryjumble.ts';
import type { post_parse_analyze_hook_type } from '../../include/parser/analyze.ts';
import type { ParseExprKind, ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** Passthrough data for transformPLAssignStmtTarget */
export class SelectStmtPassthrough extends Struct {
  /** the assignment statement */
  stmt: PLAssignStmt = null;
  /** node representing the target variable */
  target: Node = null;
  /** indirection yet to be applied to target */
  indirection: List = null;
  $copy(s: any): void { this.stmt = s.stmt; this.target = s.target; this.indirection = s.indirection; }
  $clear(): void { this.stmt = null; this.target = null; this.indirection = null; }
  static at(p: SelectStmtPassthrough, i: number): SelectStmtPassthrough { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["stmt", 0, "ptr", 0], ["target", 8, "ptr", 0], ["indirection", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'analyze.c';

// Passthrough data for transformPLAssignStmtTarget
// the assignment statement
// node representing the target variable
// indirection yet to be applied to target
// Hook for plugins to get control at end of parse analysis
export let post_parse_analyze_hook: post_parse_analyze_hook_type = null;
export function set_post_parse_analyze_hook(v: post_parse_analyze_hook_type): post_parse_analyze_hook_type { return (post_parse_analyze_hook = v); }

/**
 * parse_analyze_fixedparams
 *   Analyze a raw parse tree and transform it to Query form.
 *
 * Optionally, information about $n parameter types can be supplied.
 * References to $n indexes not defined by paramTypes[] are disallowed.
 *
 * The result is a Query node.  Optimizable statements require considerable
 * transformation, while utility-type statements are simply hung off
 * a dummy CMD_UTILITY Query node.
 */
export function parse_analyze_fixedparams(parseTree: RawStmt, sourceText: Ptr, paramTypes: Arr<Oid>, numParams: number, queryEnv: QueryEnvironment): Query {
  const pstate: ParseState = make_parsestate(null);
  let query: Query = null;
  let jstate: JumbleState = null; // required as of 8.4
  pstate.p_sourcetext = sourceText;
  if (numParams > 0) {
    setup_parse_fixed_parameters(pstate, paramTypes, numParams);
  }
  pstate.p_queryEnv = queryEnv;
  query = transformTopLevelStmt(pstate, parseTree);
  if (IsQueryIdEnabled()) {
    jstate = JumbleQuery(query);
  }
  if (post_parse_analyze_hook) {
    post_parse_analyze_hook(pstate, query, jstate);
  }
  free_parsestate(pstate);
  pgstat_report_query_id(query.queryId, false);
  return query;
}

/**
 * parse_analyze_varparams
 *
 * This variant is used when it's okay to deduce information about $n
 * symbol datatypes from context.  The passed-in paramTypes[] array can
 * be modified or enlarged (via repalloc).
 */
export function parse_analyze_varparams(parseTree: RawStmt, sourceText: Ptr, paramTypes: Arr<Arr<Oid>>, numParams: Arr<number>, queryEnv: QueryEnvironment): Query {
  const pstate: ParseState = make_parsestate(null);
  let query: Query = null;
  let jstate: JumbleState = null; // required as of 8.4
  pstate.p_sourcetext = sourceText;
  setup_parse_variable_parameters(pstate, paramTypes, numParams);
  pstate.p_queryEnv = queryEnv;
  query = transformTopLevelStmt(pstate, parseTree);
  // make sure all is well with parameter types
  check_variable_parameters(pstate, query);
  if (IsQueryIdEnabled()) {
    jstate = JumbleQuery(query);
  }
  if (post_parse_analyze_hook) {
    post_parse_analyze_hook(pstate, query, jstate);
  }
  free_parsestate(pstate);
  pgstat_report_query_id(query.queryId, false);
  return query;
}

/**
 * parse_analyze_withcb
 *
 * This variant is used when the caller supplies their own parser callback to
 * resolve parameters and possibly other things.
 */
export function parse_analyze_withcb(parseTree: RawStmt, sourceText: Ptr, parserSetup: ParserSetupHook, parserSetupArg: any, queryEnv: QueryEnvironment): Query {
  const pstate: ParseState = make_parsestate(null);
  let query: Query = null;
  let jstate: JumbleState = null; // required as of 8.4
  pstate.p_sourcetext = sourceText;
  pstate.p_queryEnv = queryEnv;
  parserSetup(pstate, parserSetupArg);
  query = transformTopLevelStmt(pstate, parseTree);
  if (IsQueryIdEnabled()) {
    jstate = JumbleQuery(query);
  }
  if (post_parse_analyze_hook) {
    post_parse_analyze_hook(pstate, query, jstate);
  }
  free_parsestate(pstate);
  pgstat_report_query_id(query.queryId, false);
  return query;
}

/**
 * parse_sub_analyze
 *   Entry point for recursively analyzing a sub-statement.
 */
export function parse_sub_analyze(parseTree: Node, parentParseState: ParseState, parentCTE: CommonTableExpr, locked_from_parent: boolean, resolve_unknowns: boolean): Query {
  const pstate: ParseState = make_parsestate(parentParseState);
  let query: Query = null;
  pstate.p_parent_cte = parentCTE;
  pstate.p_locked_from_parent = locked_from_parent;
  pstate.p_resolve_unknowns = resolve_unknowns;
  query = transformStmt(pstate, parseTree);
  free_parsestate(pstate);
  return query;
}

/**
 * transformTopLevelStmt -
 *   transform a Parse tree into a Query tree.
 *
 * This function is just responsible for transferring statement location data
 * from the RawStmt into the finished Query.
 */
export function transformTopLevelStmt(pstate: ParseState, parseTree: RawStmt): Query {
  let result: Query = null;
  // We're at top level, so allow SELECT INTO
  result = transformOptionalSelectInto(pstate, parseTree.stmt);
  result.stmt_location = parseTree.stmt_location;
  result.stmt_len = parseTree.stmt_len;
  return result;
}

/**
 * transformOptionalSelectInto -
 *   If SELECT has INTO, convert it to CREATE TABLE AS.
 *
 * The only thing we do here that we don't do in transformStmt() is to
 * convert SELECT ... INTO into CREATE TABLE AS.  Since utility statements
 * aren't allowed within larger statements, this is only allowed at the top
 * of the parse tree, and so we only try it before entering the recursive
 * transformStmt() processing.
 */
export function transformOptionalSelectInto(pstate: ParseState, parseTree: Node): Query {
  if (parseTree.type === T_SelectStmt) {
    let stmt: SelectStmt = parseTree as any as SelectStmt;
    // If it's a set-operation tree, drill down to leftmost SelectStmt
    while (stmt !== null && stmt.op !== SETOP_NONE) {
      stmt = stmt.larg;
    }
    if (stmt.intoClause) {
      const ctas: CreateTableAsStmt = makeNode(CreateTableAsStmt, T_CreateTableAsStmt);
      ctas.query = parseTree;
      ctas.into = stmt.intoClause;
      ctas.objtype = OBJECT_TABLE;
      ctas.is_select_into = true;
      // Remove the intoClause from the SelectStmt.  This makes it safe
      // for transformSelectStmt to complain if it finds intoClause set
      // (implying that the INTO appeared in a disallowed place).
      stmt.intoClause = null;
      parseTree = ctas as any as Node;
    }
  }
  return transformStmt(pstate, parseTree);
}

/**
 * transformStmt -
 *   recursively transform a Parse tree into a Query tree.
 */
export function transformStmt(pstate: ParseState, parseTree: Node): Query {
  let result: Query = null;
  // DEBUG_NODE_TESTS_ENABLED
  // Caution: when changing the set of statement types that have non-default
  // processing here, see also stmt_requires_parse_analysis() and
  // analyze_requires_snapshot().
  switch (parseTree.type) {
    // Optimizable statements
    case T_InsertStmt:
      result = transformInsertStmt(pstate, parseTree as any as InsertStmt);
      break;
    case T_DeleteStmt:
      result = transformDeleteStmt(pstate, parseTree as any as DeleteStmt);
      break;
    case T_UpdateStmt:
      result = transformUpdateStmt(pstate, parseTree as any as UpdateStmt);
      break;
    case T_MergeStmt:
      result = transformMergeStmt(pstate, parseTree as any as MergeStmt);
      break;
    case T_SelectStmt:
      {
        const n: SelectStmt = parseTree as any as SelectStmt;
        if (n.valuesLists) {
          result = transformValuesClause(pstate, n);
        } else if (n.op === SETOP_NONE) {
          result = transformSelectStmt(pstate, n, null);
        } else {
          result = transformSetOperationStmt(pstate, n);
        }
      }
      break;
    case T_ReturnStmt:
      result = transformReturnStmt(pstate, parseTree as any as ReturnStmt);
      break;
    case T_PLAssignStmt:
      result = transformPLAssignStmt(pstate, parseTree as any as PLAssignStmt);
      break;
    // Special cases
    case T_DeclareCursorStmt:
      result = transformDeclareCursorStmt(pstate, parseTree as any as DeclareCursorStmt);
      break;
    case T_ExplainStmt:
      result = transformExplainStmt(pstate, parseTree as any as ExplainStmt);
      break;
    case T_CreateTableAsStmt:
      result = transformCreateTableAsStmt(pstate, parseTree as any as CreateTableAsStmt);
      break;
    case T_CallStmt:
      result = transformCallStmt(pstate, parseTree as any as CallStmt);
      break;
    default:
      // other statements don't require any transformation; just return
      // the original parsetree with a Query node plastered on top.
      result = makeNode(Query, T_Query);
      result.commandType = CMD_UTILITY;
      result.utilityStmt = parseTree;
      break;
  }
  // Mark as original query until we learn differently
  result.querySource = QSRC_ORIGINAL;
  result.canSetTag = true;
  return result;
}

/**
 * stmt_requires_parse_analysis
 *   Returns true if parse analysis will do anything non-trivial
 *   with the given raw parse tree.
 *
 * Generally, this should return true for any statement type for which
 * transformStmt() does more than wrap a CMD_UTILITY Query around it.
 * When it returns false, the caller can assume that there is no situation
 * in which parse analysis of the raw statement could need to be re-done.
 *
 * Currently, since the rewriter and planner do nothing for CMD_UTILITY
 * Queries, a false result means that the entire parse analysis/rewrite/plan
 * pipeline will never need to be re-done.  If that ever changes, callers
 * will likely need adjustment.
 */
export function stmt_requires_parse_analysis(parseTree: RawStmt): boolean {
  let result: boolean = false;
  switch (parseTree.stmt.type) {
    // Optimizable statements
    case T_InsertStmt:
    case T_DeleteStmt:
    case T_UpdateStmt:
    case T_MergeStmt:
    case T_SelectStmt:
    case T_ReturnStmt:
    case T_PLAssignStmt:
      result = true;
      break;
    // Special cases
    case T_DeclareCursorStmt:
    case T_ExplainStmt:
    case T_CreateTableAsStmt:
    case T_CallStmt:
      result = true;
      break;
    default:
      // all other statements just get wrapped in a CMD_UTILITY Query
      result = false;
      break;
  }
  return result;
}

/**
 * analyze_requires_snapshot
 *   Returns true if a snapshot must be set before doing parse analysis
 *   on the given raw parse tree.
 */
export function analyze_requires_snapshot(parseTree: RawStmt): boolean {
  // Currently, this should return true in exactly the same cases that
  // stmt_requires_parse_analysis() does, so we just invoke that function
  // rather than duplicating it.  We keep the two entry points separate for
  // clarity of callers, since from the callers' standpoint these are
  // different conditions.
  //
  // While there may someday be a statement type for which transformStmt()
  // does something nontrivial and yet no snapshot is needed for that
  // processing, it seems likely that making such a choice would be fragile.
  // If you want to install an exception, document the reasoning for it in a
  // comment.
  return stmt_requires_parse_analysis(parseTree);
}

/**
 * query_requires_rewrite_plan()
 *   Returns true if rewriting or planning is non-trivial for this Query.
 *
 * This is much like stmt_requires_parse_analysis(), but applies one step
 * further down the pipeline.
 *
 * We do not provide an equivalent of analyze_requires_snapshot(): callers
 * can assume that any rewriting or planning activity needs a snapshot.
 */
export function query_requires_rewrite_plan(query: Query): boolean {
  let result: boolean = false;
  if (query.commandType !== CMD_UTILITY) {
    // All optimizable statements require rewriting/planning
    result = true;
  } else {
    // This list should match stmt_requires_parse_analysis()
    switch (query.utilityStmt.type) {
      case T_DeclareCursorStmt:
      case T_ExplainStmt:
      case T_CreateTableAsStmt:
      case T_CallStmt:
        result = true;
        break;
      default:
        result = false;
        break;
    }
  }
  return result;
}

/**
 * transformDeleteStmt -
 *   transforms a Delete Statement
 */
export function transformDeleteStmt(pstate: ParseState, stmt: DeleteStmt): Query {
  const qry: Query = makeNode(Query, T_Query);
  let nsitem: ParseNamespaceItem = null;
  let qual: Node = null;
  qry.commandType = CMD_DELETE;
  // process the WITH clause independently of all else
  if (stmt.withClause) {
    qry.hasRecursive = stmt.withClause.recursive;
    qry.cteList = transformWithClause(pstate, stmt.withClause);
    qry.hasModifyingCTE = pstate.p_hasModifyingCTE;
  }
  // set up range table with just the result rel
  qry.resultRelation = setTargetTable(pstate, stmt.relation, stmt.relation.inh, true, 8n);
  nsitem = pstate.p_target_nsitem;
  // disallow DELETE ... WHERE CURRENT OF on a view
  if (stmt.whereClause !== null && stmt.whereClause.type === T_CurrentOfExpr && pstate.p_target_relation.rd_rel.relkind === RELKIND_VIEW) {
    throw ereport(21, $c, 595, 'transformDeleteStmt')(errcode(1088), errmsg("WHERE CURRENT OF on a view is not implemented"));
  }
  // there's no DISTINCT in DELETE
  qry.distinctClause = null;
  // subqueries in USING cannot access the result relation
  nsitem.p_lateral_only = true;
  nsitem.p_lateral_ok = false;
  // The USING clause is non-standard SQL syntax, and is equivalent in
  // functionality to the FROM list that can be specified for UPDATE. The
  // USING keyword is used rather than FROM because FROM is already a
  // keyword in the DELETE syntax.
  transformFromClause(pstate, stmt.usingClause);
  // remaining clauses can reference the result relation normally
  nsitem.p_lateral_only = false;
  nsitem.p_lateral_ok = true;
  qual = transformWhereClause(pstate, stmt.whereClause, EXPR_KIND_WHERE, $("WHERE"));
  transformReturningClause(pstate, qry, stmt.returningClause, EXPR_KIND_RETURNING);
  // done building the range table and jointree
  qry.rtable = pstate.p_rtable;
  qry.rteperminfos = pstate.p_rteperminfos;
  qry.jointree = makeFromExpr(pstate.p_joinlist, qual);
  qry.hasSubLinks = pstate.p_hasSubLinks;
  qry.hasWindowFuncs = pstate.p_hasWindowFuncs;
  qry.hasTargetSRFs = pstate.p_hasTargetSRFs;
  qry.hasAggs = pstate.p_hasAggs;
  assign_query_collations(pstate, qry);
  // this must be done after collations, for reliable comparison of exprs
  if (pstate.p_hasAggs) {
    parseCheckAggregates(pstate, qry);
  }
  return qry;
}

/**
 * transformInsertStmt -
 *   transform an Insert Statement
 */
export function transformInsertStmt(pstate: ParseState, stmt: InsertStmt): Query {
  const qry: Query = makeNode(Query, T_Query);
  const selectStmt: SelectStmt = stmt.selectStmt as any as SelectStmt;
  let exprList: List = null;
  let isGeneralSelect: boolean = false;
  let sub_rtable: List = null;
  let sub_rteperminfos: List = null;
  let sub_namespace: List = null;
  let icolumns: List = null;
  const attrnos = [null] as Arr<List>;
  let nsitem: ParseNamespaceItem = null;
  let perminfo: RTEPermissionInfo = null;
  let icols: ListCell = null;
  let attnos: ListCell = null;
  let lc: ListCell = null;
  let requiresUpdatePerm: boolean = false;
  let targetPerms: AclMode = 0n;
  // There can't be any outer WITH to worry about
  qry.commandType = CMD_INSERT;
  // process the WITH clause independently of all else
  if (stmt.withClause) {
    qry.hasRecursive = stmt.withClause.recursive;
    qry.cteList = transformWithClause(pstate, stmt.withClause);
    qry.hasModifyingCTE = pstate.p_hasModifyingCTE;
  }
  qry.override = stmt.override;
  // ON CONFLICT DO UPDATE and ON CONFLICT DO SELECT FOR UPDATE/SHARE
  // require UPDATE permission on the target relation.
  requiresUpdatePerm = stmt.onConflictClause !== null && (stmt.onConflictClause.action === ONCONFLICT_UPDATE || stmt.onConflictClause.action === ONCONFLICT_SELECT && stmt.onConflictClause.lockStrength !== LCS_NONE);
  // We have three cases to deal with: DEFAULT VALUES (selectStmt == NULL),
  // VALUES list, or general SELECT input.  We special-case VALUES, both for
  // efficiency and so we can handle DEFAULT specifications.
  //
  // The grammar allows attaching ORDER BY, LIMIT, FOR UPDATE, or WITH to a
  // VALUES clause.  If we have any of those, treat it as a general SELECT;
  // so it will work, but you can't use DEFAULT items together with those.
  isGeneralSelect = selectStmt !== null && (selectStmt.valuesLists === null || selectStmt.sortClause !== null || selectStmt.limitOffset !== null || selectStmt.limitCount !== null || selectStmt.lockingClause !== null || selectStmt.withClause !== null);
  // If a non-nil rangetable/namespace was passed in, and we are doing
  // INSERT/SELECT, arrange to pass the rangetable/rteperminfos/namespace
  // down to the SELECT.  This can only happen if we are inside a CREATE
  // RULE, and in that case we want the rule's OLD and NEW rtable entries to
  // appear as part of the SELECT's rtable, not as outer references for it.
  // (Kluge!) The SELECT's joinlist is not affected however.  We must do
  // this before adding the target table to the INSERT's rtable.
  if (isGeneralSelect) {
    sub_rtable = pstate.p_rtable;
    pstate.p_rtable = null;
    sub_rteperminfos = pstate.p_rteperminfos;
    pstate.p_rteperminfos = null;
    sub_namespace = pstate.p_namespace;
    pstate.p_namespace = null;
  } else {
    sub_rtable = null; // not used, but keep compiler quiet
    sub_rteperminfos = null;
    sub_namespace = null;
  }
  // Must get write lock on INSERT target table before scanning SELECT, else
  // we will grab the wrong kind of initial lock if the target table is also
  // mentioned in the SELECT part.  Note that the target table is not added
  // to the joinlist or namespace.
  targetPerms = 1n;
  if (requiresUpdatePerm) {
    targetPerms = targetPerms | 4n;
  }
  qry.resultRelation = setTargetTable(pstate, stmt.relation, false, false, targetPerms);
  // Validate stmt->cols list, or build default list if no list given
  icolumns = checkInsertTargets(pstate, stmt.cols, attrnos);
  // Determine which variant of INSERT we have.
  if (selectStmt === null) {
    // We have INSERT ... DEFAULT VALUES.  We can handle this case by
    // emitting an empty targetlist --- all columns will be defaulted when
    // the planner expands the targetlist.
    exprList = null;
  } else if (isGeneralSelect) {
    // We make the sub-pstate a child of the outer pstate so that it can
    // see any Param definitions supplied from above.  Since the outer
    // pstate's rtable and namespace are presently empty, there are no
    // side-effects of exposing names the sub-SELECT shouldn't be able to
    // see.
    const sub_pstate: ParseState = make_parsestate(pstate);
    let selectQuery: Query = null;
    // Process the source SELECT.
    //
    // It is important that this be handled just like a standalone SELECT;
    // otherwise the behavior of SELECT within INSERT might be different
    // from a stand-alone SELECT. (Indeed, Postgres up through 6.5 had
    // bugs of just that nature...)
    //
    // The sole exception is that we prevent resolving unknown-type
    // outputs as TEXT.  This does not change the semantics since if the
    // column type matters semantically, it would have been resolved to
    // something else anyway.  Doing this lets us resolve such outputs as
    // the target column's type, which we handle below.
    sub_pstate.p_rtable = sub_rtable;
    sub_pstate.p_rteperminfos = sub_rteperminfos;
    sub_pstate.p_joinexprs = null; // sub_rtable has no joins
    sub_pstate.p_nullingrels = null;
    sub_pstate.p_namespace = sub_namespace;
    sub_pstate.p_resolve_unknowns = false;
    selectQuery = transformStmt(sub_pstate, stmt.selectStmt);
    free_parsestate(sub_pstate);
    // The grammar should have produced a SELECT
    if ((selectQuery as any as Node).type !== T_Query || selectQuery.commandType !== CMD_SELECT) {
      throw elog(21, $c, 800, 'transformInsertStmt')("unexpected non-SELECT command in INSERT ... SELECT");
    }
    // Make the source be a subquery in the INSERT's rangetable, and add
    // it to the INSERT's joinlist (but not the namespace).
    nsitem = addRangeTableEntryForSubquery(pstate, selectQuery, null, false, false);
    addNSItemToQuery(pstate, nsitem, true, false, false);
    // Generate an expression list for the INSERT that selects all the
    // non-resjunk columns from the subquery.  (INSERT's tlist must be
    // separate from the subquery's tlist because we may add columns,
    // insert datatype coercions, etc.)
    //
    // HACK: unknown-type constants and params in the SELECT's targetlist
    // are copied up as-is rather than being referenced as subquery
    // outputs.  This is to ensure that when we try to coerce them to
    // the target column's datatype, the right things happen (see
    // special cases in coerce_type).  Otherwise, this fails:
    //   INSERT INTO foo SELECT 'bar', ... FROM baz
    exprList = null;
    for (let lc__state = { l: selectQuery.targetList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const tle: TargetEntry = lc.ptr_value;
      let expr: Expr = null;
      if (tle.resjunk) {
        continue;
      }
      if (tle.expr !== null && ((tle.expr as any as Node).type === T_Const || (tle.expr as any as Node).type === T_Param) && exprType(tle.expr as any as Node) === UNKNOWNOID) {
        expr = tle.expr;
      } else {
        const var_: Var = makeVarFromTargetEntry(nsitem.p_rtindex, tle);
        var_.location = exprLocation(tle.expr as any as Node);
        expr = var_;
      }
      exprList = lappend(exprList, expr);
    }
    // Prepare row for assignment to target table
    exprList = transformInsertRow(pstate, exprList, stmt.cols, icolumns, attrnos[0], false);
  } else if (list_length(selectStmt.valuesLists) > 1) {
    // Process INSERT ... VALUES with multiple VALUES sublists. We
    // generate a VALUES RTE holding the transformed expression lists, and
    // build up a targetlist containing Vars that reference the VALUES
    // RTE.
    let exprsLists: List = null;
    let coltypes: List = null;
    let coltypmods: List = null;
    let colcollations: List = null;
    let sublist_length: number = -1;
    let lateral: boolean = false;
    for (let lc__state = { l: selectStmt.valuesLists, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      let sublist: List = lc.ptr_value;
      // Do basic expression transformation (same as a ROW() expr, but
      // allow SetToDefault at top level)
      sublist = transformExpressionList(pstate, sublist, EXPR_KIND_VALUES, true);
      // All the sublists must be the same length, *after*
      // transformation (which might expand '*' into multiple items).
      // The VALUES RTE can't handle anything different.
      if (sublist_length < 0) {
        // Remember post-transformation length of first sublist
        sublist_length = list_length(sublist);
      } else if (sublist_length !== list_length(sublist)) {
        throw ereport(21, $c, 895, 'transformInsertStmt')(errcode(16801924), errmsg("VALUES lists must all be the same length"), parser_errposition(pstate, exprLocation(sublist as any as Node)));
      }
      // Prepare row for assignment to target table.  We process any
      // indirection on the target column specs normally but then strip
      // off the resulting field/array assignment nodes, since we don't
      // want the parsed statement to contain copies of those in each
      // VALUES row.  (It's annoying to have to transform the
      // indirection specs over and over like this, but avoiding it
      // would take some really messy refactoring of
      // transformAssignmentIndirection.)
      sublist = transformInsertRow(pstate, sublist, stmt.cols, icolumns, attrnos[0], true);
      // We must assign collations now because assign_query_collations
      // doesn't process rangetable entries.  We just assign all the
      // collations independently in each row, and don't worry about
      // whether they are consistent vertically.  The outer INSERT query
      // isn't going to care about the collations of the VALUES columns,
      // so it's not worth the effort to identify a common collation for
      // each one here.  (But note this does have one user-visible
      // consequence: INSERT ... VALUES won't complain about conflicting
      // explicit COLLATEs in a column, whereas the same VALUES
      // construct in another context would complain.)
      assign_list_collations(pstate, sublist);
      exprsLists = lappend(exprsLists, sublist);
    }
    // Construct column type/typmod/collation lists for the VALUES RTE.
    // Every expression in each column has been coerced to the type/typmod
    // of the corresponding target column or subfield, so it's sufficient
    // to look at the exprType/exprTypmod of the first row.  We don't care
    // about the collation labeling, so just fill in InvalidOid for that.
    for (let lc__state = { l: list_nth_cell(exprsLists, 0).ptr_value, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const val: Node = lc.ptr_value;
      coltypes = lappend_oid(coltypes, exprType(val));
      coltypmods = lappend_int(coltypmods, exprTypmod(val));
      colcollations = lappend_oid(colcollations, InvalidOid);
    }
    // Ordinarily there can't be any current-level Vars in the expression
    // lists, because the namespace was empty ... but if we're inside
    // CREATE RULE, then NEW/OLD references might appear.  In that case we
    // have to mark the VALUES RTE as LATERAL.
    if (list_length(pstate.p_rtable) !== 1 && contain_vars_of_level(exprsLists as any as Node, 0)) {
      lateral = true;
    }
    // Generate the VALUES RTE
    nsitem = addRangeTableEntryForValues(pstate, exprsLists, coltypes, coltypmods, colcollations, null, lateral, true);
    addNSItemToQuery(pstate, nsitem, true, false, false);
    // Generate list of Vars referencing the RTE
    exprList = expandNSItemVars(pstate, nsitem, 0, -1, null);
    // Re-apply any indirection on the target column specs to the Vars
    exprList = transformInsertRow(pstate, exprList, stmt.cols, icolumns, attrnos[0], false);
  } else {
    // Process INSERT ... VALUES with a single VALUES sublist.  We treat
    // this case separately for efficiency.  The sublist is just computed
    // directly as the Query's targetlist, with no VALUES RTE.  So it
    // works just like a SELECT without any FROM.
    const valuesLists: List = selectStmt.valuesLists;
    // Do basic expression transformation (same as a ROW() expr, but allow
    // SetToDefault at top level)
    exprList = transformExpressionList(pstate, list_nth_cell(valuesLists, 0).ptr_value, EXPR_KIND_VALUES_SINGLE, true);
    // Prepare row for assignment to target table
    exprList = transformInsertRow(pstate, exprList, stmt.cols, icolumns, attrnos[0], false);
  }
  // Generate query's target list using the computed list of expressions.
  // Also, mark all the target columns as needing insert permissions.
  perminfo = pstate.p_target_nsitem.p_perminfo;
  qry.targetList = null;
  for (let lc__state = { l1: exprList, l2: icolumns, l3: attrnos[0], i: 0 } as ForThreeState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, icols = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, attnos = lc__state.l3 !== null && lc__state.i < lc__state.l3.length ? ListCell.at(lc__state.l3.elements, lc__state.i) : null, lc !== null && icols !== null && attnos !== null); lc__state.i++) {
    const expr: Expr = lc.ptr_value;
    const col: ResTarget = icols.ptr_value;
    const attr_num: AttrNumber = toInt16(attnos.int_value);
    let tle: TargetEntry = null;
    tle = makeTargetEntry(expr, attr_num, col.name, false);
    qry.targetList = lappend(qry.targetList, tle);
    perminfo.insertedCols = bms_add_member(perminfo.insertedCols, attr_num - FirstLowInvalidHeapAttributeNumber);
  }
  // If we have any clauses yet to process, set the query namespace to
  // contain only the target relation, removing any entries added in a
  // sub-SELECT or VALUES list.
  if (stmt.onConflictClause !== null || stmt.returningClause !== null) {
    pstate.p_namespace = null;
    addNSItemToQuery(pstate, pstate.p_target_nsitem, false, true, true);
  }
  // ON CONFLICT DO SELECT requires a RETURNING clause
  if (stmt.onConflictClause !== null && stmt.onConflictClause.action === ONCONFLICT_SELECT && stmt.returningClause === null) {
    throw ereport(21, $c, 1050, 'transformInsertStmt')(errcode(16801924), errmsg("ON CONFLICT DO SELECT requires a RETURNING clause"), parser_errposition(pstate, stmt.onConflictClause.location));
  }
  // Process ON CONFLICT, if any.
  if (stmt.onConflictClause) {
    qry.onConflict = transformOnConflictClause(pstate, stmt.onConflictClause);
  }
  // Process RETURNING, if any.
  if (stmt.returningClause) {
    transformReturningClause(pstate, qry, stmt.returningClause, EXPR_KIND_RETURNING);
  }
  // done building the range table and jointree
  qry.rtable = pstate.p_rtable;
  qry.rteperminfos = pstate.p_rteperminfos;
  qry.jointree = makeFromExpr(pstate.p_joinlist, null);
  qry.hasTargetSRFs = pstate.p_hasTargetSRFs;
  qry.hasSubLinks = pstate.p_hasSubLinks;
  assign_query_collations(pstate, qry);
  return qry;
}

/**
 * Prepare an INSERT row for assignment to the target table.
 *
 * exprlist: transformed expressions for source values; these might come from
 * a VALUES row, or be Vars referencing a sub-SELECT or VALUES RTE output.
 * stmtcols: original target-columns spec for INSERT (we just test for NIL)
 * icolumns: effective target-columns spec (list of ResTarget)
 * attrnos: integer column numbers (must be same length as icolumns)
 * strip_indirection: if true, remove any field/array assignment nodes
 */
export function transformInsertRow(pstate: ParseState, exprlist: List, stmtcols: List, icolumns: List, attrnos: List, strip_indirection: boolean): List {
  let result: List = null;
  let lc: ListCell = null;
  let icols: ListCell = null;
  let attnos: ListCell = null;
  // Check length of expr list.  It must not have more expressions than
  // there are target columns.  We allow fewer, but only if no explicit
  // columns list was given (the remaining columns are implicitly
  // defaulted).  Note we must check this *after* transformation because
  // that could expand '*' into multiple items.
  if (list_length(exprlist) > list_length(icolumns)) {
    throw ereport(21, $c, 1106, 'transformInsertRow')(errcode(16801924), errmsg("INSERT has more expressions than target columns"), parser_errposition(pstate, exprLocation(list_nth(exprlist, list_length(icolumns)))));
  }
  if (stmtcols !== null && list_length(exprlist) < list_length(icolumns)) {
    // We can get here for cases like INSERT ... SELECT (a,b,c) FROM ...
    // where the user accidentally created a RowExpr instead of separate
    // columns.  Add a suitable hint if that seems to be the problem,
    // because the main error message is quite misleading for this case.
    // (If there's no stmtcols, you'll get something about data type
    // mismatch, which is less misleading so we don't worry about giving a
    // hint in that case.)
    throw ereport(21, $c, 1124, 'transformInsertRow')(errcode(16801924), errmsg("INSERT has more target columns than expressions"), list_length(exprlist) === 1 && count_rowexpr_columns(pstate, list_nth_cell(exprlist, 0).ptr_value) === list_length(icolumns) ? errhint("The insertion source is a row expression containing the same number of columns expected by the INSERT. Did you accidentally use extra parentheses?") : 0, parser_errposition(pstate, exprLocation(list_nth(icolumns, list_length(exprlist)))));
  }
  // Prepare columns for assignment to target table.
  result = null;
  for (let lc__state = { l1: exprlist, l2: icolumns, l3: attrnos, i: 0 } as ForThreeState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, icols = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, attnos = lc__state.l3 !== null && lc__state.i < lc__state.l3.length ? ListCell.at(lc__state.l3.elements, lc__state.i) : null, lc !== null && icols !== null && attnos !== null); lc__state.i++) {
    let expr: Expr = lc.ptr_value;
    const col: ResTarget = icols.ptr_value;
    const attno: number = attnos.int_value;
    // Pass a copy of the raw indirection, since transforming it may
    // modify it in place (a SubLink in a subscript, for instance), and
    // for a multi-row VALUES list we are called with the same target
    // columns for each row and then once more.
    expr = transformAssignedExpr(pstate, expr, EXPR_KIND_INSERT_TARGET, col.name, attno, copyObjectImpl(col.indirection), col.location);
    if (strip_indirection) {
      // We need to remove top-level FieldStores and SubscriptingRefs,
      // as well as any CoerceToDomain appearing above one of those ---
      // but not a CoerceToDomain that isn't above one of those.
      while (expr) {
        let subexpr: Expr = expr;
        while ((subexpr as any as Node).type === T_CoerceToDomain) {
          subexpr = (subexpr as any as CoerceToDomain).arg;
        }
        if ((subexpr as any as Node).type === T_FieldStore) {
          const fstore: FieldStore = subexpr as any as FieldStore;
          expr = list_nth_cell(fstore.newvals, 0).ptr_value;
        } else if ((subexpr as any as Node).type === T_SubscriptingRef) {
          const sbsref: SubscriptingRef = subexpr as any as SubscriptingRef;
          if (sbsref.refassgnexpr === null) {
            break;
          }
          expr = sbsref.refassgnexpr;
        } else {
          break;
        }
      }
    }
    result = lappend(result, expr);
  }
  return result;
}

/**
 * transformOnConflictClause -
 *   transforms an OnConflictClause in an INSERT
 */
export function transformOnConflictClause(pstate: ParseState, onConflictClause: OnConflictClause): OnConflictExpr {
  let exclNSItem: ParseNamespaceItem = null;
  const arbiterElems = [null] as Arr<List>;
  const arbiterWhere = [null] as Arr<Node>;
  const arbiterConstraint = [0];
  let onConflictSet: List = null;
  let onConflictWhere: Node = null;
  let exclRelIndex: number = 0;
  let exclRelTlist: List = null;
  let result: OnConflictExpr = null;
  // If this is ON CONFLICT DO SELECT/UPDATE, first create the range table
  // entry for the EXCLUDED pseudo relation, so that that will be present
  // while processing arbiter expressions.  (You can't actually reference it
  // from there, but this provides a useful error message if you try.)
  if (onConflictClause.action === ONCONFLICT_UPDATE || onConflictClause.action === ONCONFLICT_SELECT) {
    const targetrel: RelationData = pstate.p_target_relation;
    let exclRte: RangeTblEntry = null;
    exclNSItem = addRangeTableEntryForRelation(pstate, targetrel, RowExclusiveLock, makeAlias($("excluded"), null), false, false);
    exclRte = exclNSItem.p_rte;
    exclRelIndex = exclNSItem.p_rtindex;
    // relkind is set to composite to signal that we're not dealing with
    // an actual relation, and no permission checks are required on it.
    // (We'll check the actual target relation, instead.)
    exclRte.relkind = RELKIND_COMPOSITE_TYPE;
    // Create EXCLUDED rel's targetlist for use by EXPLAIN
    exclRelTlist = BuildOnConflictExcludedTargetlist(targetrel, exclRelIndex >>> 0);
  }
  // Process the arbiter clause, ON CONFLICT ON (...)
  transformOnConflictArbiter(pstate, onConflictClause, arbiterElems, arbiterWhere, arbiterConstraint);
  // Process DO SELECT/UPDATE
  if (onConflictClause.action === ONCONFLICT_UPDATE || onConflictClause.action === ONCONFLICT_SELECT) {
    // Add the EXCLUDED pseudo relation to the query namespace, making it
    // available in SET and WHERE subexpressions.
    addNSItemToQuery(pstate, exclNSItem, false, true, true);
    // Process the UPDATE SET clause
    if (onConflictClause.action === ONCONFLICT_UPDATE) {
      onConflictSet = transformUpdateTargetList(pstate, onConflictClause.targetList);
    }
    // Process the SELECT/UPDATE WHERE clause
    onConflictWhere = transformWhereClause(pstate, onConflictClause.whereClause, EXPR_KIND_WHERE, $("WHERE"));
    // Remove the EXCLUDED pseudo relation from the query namespace, since
    // it's not supposed to be available in RETURNING.  (Maybe someday we
    // could allow that, and drop this step.)
    pstate.p_namespace = list_delete_last(pstate.p_namespace);
  }
  // Finally, build ON CONFLICT DO [NOTHING | SELECT | UPDATE] expression
  result = makeNode(OnConflictExpr, T_OnConflictExpr);
  result.action = onConflictClause.action;
  result.arbiterElems = arbiterElems[0];
  result.arbiterWhere = arbiterWhere[0];
  result.constraint = arbiterConstraint[0];
  result.lockStrength = onConflictClause.lockStrength;
  result.onConflictSet = onConflictSet;
  result.onConflictWhere = onConflictWhere;
  result.exclRelIndex = exclRelIndex;
  result.exclRelTlist = exclRelTlist;
  return result;
}

/**
 * BuildOnConflictExcludedTargetlist
 *   Create target list for the EXCLUDED pseudo-relation of ON CONFLICT,
 *   representing the columns of targetrel with varno exclRelIndex.
 *
 * Note: Exported for use in the rewriter.
 */
export function BuildOnConflictExcludedTargetlist(targetrel: RelationData, exclRelIndex: Index): List {
  let result: List = null;
  let attno: number = 0;
  let var_: Var = null;
  let te: TargetEntry = null;
  // Note that resnos of the tlist must correspond to attnos of the
  // underlying relation, hence we need entries for dropped columns too.
  for (attno = 0; attno < targetrel.rd_rel.relnatts; attno++) {
    const attr: FormData_pg_attribute = TupleDescAttr(targetrel.rd_att, attno);
    let name: Ptr = null;
    if (attr.attisdropped) {
      // can't use atttypid here, but it doesn't really matter what type
      // the Const claims to be.
      var_ = makeNullConst(INT4OID, -1, InvalidOid) as any as Var;
      name = null;
    } else {
      var_ = makeVar(exclRelIndex | 0, toInt16(attno + 1), attr.atttypid, attr.atttypmod, attr.attcollation, 0);
      name = pstrdup(attr.attname.data);
    }
    te = makeTargetEntry(var_, toInt16(attno + 1), name, false);
    result = lappend(result, te);
  }
  // Add a whole-row-Var entry to support references to "EXCLUDED.*".  Like
  // the other entries in the EXCLUDED tlist, its resno must match the Var's
  // varattno, else the wrong things happen while resolving references in
  // setrefs.c.  This is against normal conventions for targetlists, but
  // it's okay since we don't use this as a real tlist.
  var_ = makeVar(exclRelIndex | 0, InvalidAttrNumber, targetrel.rd_rel.reltype, -1, InvalidOid, 0);
  te = makeTargetEntry(var_, InvalidAttrNumber, null, true);
  result = lappend(result, te);
  return result;
}

/**
 * count_rowexpr_columns -
 *   get number of columns contained in a ROW() expression;
 *   return -1 if expression isn't a RowExpr or a Var referencing one.
 *
 * This is currently used only for hint purposes, so we aren't terribly
 * tense about recognizing all possible cases.  The Var case is interesting
 * because that's what we'll get in the INSERT ... SELECT (...) case.
 */
export function count_rowexpr_columns(pstate: ParseState, expr: Node): number {
  if (expr === null) {
    return -1;
  }
  if (expr.type === T_RowExpr) {
    return list_length((expr as any as RowExpr).args);
  }
  if (expr.type === T_Var) {
    const var_: Var = expr as any as Var;
    const attnum: AttrNumber = var_.varattno;
    if (attnum > 0 && var_.vartype === RECORDOID) {
      let rte: RangeTblEntry = null;
      rte = GetRTEByRangeTablePosn(pstate, var_.varno, var_.varlevelsup | 0);
      if (rte.rtekind === RTE_SUBQUERY) {
        // Subselect-in-FROM: examine sub-select's output expr
        const ste: TargetEntry = get_tle_by_resno(rte.subquery.targetList, attnum);
        if (ste === null || ste.resjunk) {
          return -1;
        }
        expr = ste.expr as any as Node;
        if (expr.type === T_RowExpr) {
          return list_length((expr as any as RowExpr).args);
        }
      }
    }
  }
  return -1;
}

/**
 * transformSelectStmt -
 *   transforms a Select Statement
 *
 * This function is also used to transform the source expression of a
 * PLAssignStmt.  In that usage, passthru is non-NULL and we need to
 * call transformPLAssignStmtTarget after the initial transformation of the
 * SELECT's targetlist.  (We could generalize this into an arbitrary callback
 * function, but for now that would just be more notation with no benefit.)
 * All the rest is the same as a regular SelectStmt.
 *
 * Note: this covers only cases with no set operations and no VALUES lists;
 * see below for the other cases.
 */
export function transformSelectStmt(pstate: ParseState, stmt: SelectStmt, passthru: SelectStmtPassthrough): Query {
  const qry: Query = makeNode(Query, T_Query);
  let qual: Node = null;
  let l: ListCell = null;
  qry.commandType = CMD_SELECT;
  // process the WITH clause independently of all else
  if (stmt.withClause) {
    qry.hasRecursive = stmt.withClause.recursive;
    qry.cteList = transformWithClause(pstate, stmt.withClause);
    qry.hasModifyingCTE = pstate.p_hasModifyingCTE;
  }
  // Complain if we get called from someplace where INTO is not allowed
  if (stmt.intoClause) {
    throw ereport(21, $c, 1446, 'transformSelectStmt')(errcode(16801924), errmsg("SELECT ... INTO is not allowed here"), parser_errposition(pstate, exprLocation(stmt.intoClause as any as Node)));
  }
  // make FOR UPDATE/FOR SHARE info available to addRangeTableEntry
  pstate.p_locking_clause = stmt.lockingClause;
  // make WINDOW info available for window functions, too
  pstate.p_windowdefs = stmt.windowClause;
  // process the FROM clause
  transformFromClause(pstate, stmt.fromClause);
  // transform targetlist
  qry.targetList = transformTargetList(pstate, stmt.targetList, EXPR_KIND_SELECT_TARGET);
  // If we're within a PLAssignStmt, do further transformation of the
  // targetlist; that has to happen before we consider sorting or grouping.
  // Otherwise, mark column origins (which are useless in a PLAssignStmt).
  if (passthru) {
    qry.targetList = transformPLAssignStmtTarget(pstate, qry.targetList, passthru);
  } else {
    markTargetListOrigins(pstate, qry.targetList);
  }
  // transform WHERE
  qual = transformWhereClause(pstate, stmt.whereClause, EXPR_KIND_WHERE, $("WHERE"));
  // initial processing of HAVING clause is much like WHERE clause
  qry.havingQual = transformWhereClause(pstate, stmt.havingClause, EXPR_KIND_HAVING, $("HAVING"));
  // Transform sorting/grouping stuff.  Do ORDER BY first because both
  // transformGroupClause and transformDistinctClause need the results. Note
  // that these functions can also change the targetList, so it's passed to
  // them by reference.
  qry.sortClause = transformSortClause(pstate, stmt.sortClause, qry.targetList$, EXPR_KIND_ORDER_BY, false); // allow SQL92 rules
  qry.groupClause = transformGroupClause(pstate, stmt.groupClause, qry.groupingSets$, qry.targetList$, qry.sortClause, EXPR_KIND_GROUP_BY, false); // allow SQL92 rules
  qry.groupDistinct = stmt.groupDistinct;
  if (stmt.distinctClause === null) {
    qry.distinctClause = null;
    qry.hasDistinctOn = false;
  } else if (list_nth_cell(stmt.distinctClause, 0).ptr_value === null) {
    // We had SELECT DISTINCT
    qry.distinctClause = transformDistinctClause(pstate, qry.targetList$, qry.sortClause, false);
    qry.hasDistinctOn = false;
  } else {
    // We had SELECT DISTINCT ON
    qry.distinctClause = transformDistinctOnClause(pstate, stmt.distinctClause, qry.targetList$, qry.sortClause);
    qry.hasDistinctOn = true;
  }
  // transform LIMIT
  qry.limitOffset = transformLimitClause(pstate, stmt.limitOffset, EXPR_KIND_OFFSET, $("OFFSET"), stmt.limitOption);
  qry.limitCount = transformLimitClause(pstate, stmt.limitCount, EXPR_KIND_LIMIT, $("LIMIT"), stmt.limitOption);
  qry.limitOption = stmt.limitOption;
  // transform window clauses after we have seen all window functions
  qry.windowClause = transformWindowDefinitions(pstate, pstate.p_windowdefs, qry.targetList$);
  // resolve any still-unresolved output columns as being type text
  if (pstate.p_resolve_unknowns) {
    resolveTargetListUnknowns(pstate, qry.targetList);
  }
  qry.rtable = pstate.p_rtable;
  qry.rteperminfos = pstate.p_rteperminfos;
  qry.jointree = makeFromExpr(pstate.p_joinlist, qual);
  qry.hasSubLinks = pstate.p_hasSubLinks;
  qry.hasWindowFuncs = pstate.p_hasWindowFuncs;
  qry.hasTargetSRFs = pstate.p_hasTargetSRFs;
  qry.hasAggs = pstate.p_hasAggs;
  for (let l__state = { l: stmt.lockingClause, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    transformLockingClause(pstate, qry, l.ptr_value, false);
  }
  assign_query_collations(pstate, qry);
  // this must be done after collations, for reliable comparison of exprs
  if (pstate.p_hasAggs || qry.groupClause !== null || qry.groupingSets !== null || qry.havingQual !== null) {
    parseCheckAggregates(pstate, qry);
  }
  return qry;
}

/**
 * transformValuesClause -
 *   transforms a VALUES clause that's being used as a standalone SELECT
 *
 * We build a Query containing a VALUES RTE, rather as if one had written
 *     SELECT * FROM (VALUES ...) AS "*VALUES*"
 */
export function transformValuesClause(pstate: ParseState, stmt: SelectStmt): Query {
  const qry: Query = makeNode(Query, T_Query);
  let exprsLists: List = null;
  let coltypes: List = null;
  let coltypmods: List = null;
  let colcollations: List = null;
  let colexprs: Arr<List> = null;
  let sublist_length: number = -1;
  let lateral: boolean = false;
  let nsitem: ParseNamespaceItem = null;
  let lc: ListCell = null;
  let lc2: ListCell = null;
  let i: number = 0;
  qry.commandType = CMD_SELECT;
  // Most SELECT stuff doesn't apply in a VALUES clause
  // process the WITH clause independently of all else
  if (stmt.withClause) {
    qry.hasRecursive = stmt.withClause.recursive;
    qry.cteList = transformWithClause(pstate, stmt.withClause);
    qry.hasModifyingCTE = pstate.p_hasModifyingCTE;
  }
  // For each row of VALUES, transform the raw expressions.
  //
  // Note that the intermediate representation we build is column-organized
  // not row-organized.  That simplifies the type and collation processing
  // below.
  for (let lc__state = { l: stmt.valuesLists, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let sublist: List = lc.ptr_value;
    // Do basic expression transformation (same as a ROW() expr, but here
    // we disallow SetToDefault)
    sublist = transformExpressionList(pstate, sublist, EXPR_KIND_VALUES, false);
    // All the sublists must be the same length, *after* transformation
    // (which might expand '*' into multiple items).  The VALUES RTE can't
    // handle anything different.
    if (sublist_length < 0) {
      // Remember post-transformation length of first sublist
      sublist_length = list_length(sublist);
      // and allocate array for per-column lists
      colexprs = newArray(sublist_length, null);
    } else if (sublist_length !== list_length(sublist)) {
      throw ereport(21, $c, 1647, 'transformValuesClause')(errcode(16801924), errmsg("VALUES lists must all be the same length"), parser_errposition(pstate, exprLocation(sublist as any as Node)));
    }
    // Build per-column expression lists
    i = 0;
    for (let lc2__state = { l: sublist, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const col: Node = lc2.ptr_value;
      colexprs[i] = lappend(colexprs[i], col);
      i++;
    }
    // Release sub-list's cells to save memory
    list_free(sublist);
    // Prepare an exprsLists element for this row
    exprsLists = lappend(exprsLists, null);
  }
  // Now resolve the common types of the columns, and coerce everything to
  // those types.  Then identify the common typmod and common collation, if
  // any, of each column.
  //
  // We must do collation processing now because (1) assign_query_collations
  // doesn't process rangetable entries, and (2) we need to label the VALUES
  // RTE with column collations for use in the outer query.  We don't
  // consider conflict of implicit collations to be an error here; instead
  // the column will just show InvalidOid as its collation, and you'll get a
  // failure later if that results in failure to resolve a collation.
  //
  // Note we modify the per-column expression lists in-place.
  for (i = 0; i < sublist_length; i++) {
    let coltype: Oid = 0;
    let coltypmod: number = 0;
    let colcoll: Oid = 0;
    coltype = select_common_type(pstate, colexprs[i], $("VALUES"), null);
    for (let lc__state = { l: colexprs[i], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      let col: Node = lc.ptr_value;
      col = coerce_to_common_type(pstate, col, coltype, $("VALUES"));
      lc.ptr_value = col;
    }
    coltypmod = select_common_typmod(pstate, colexprs[i], coltype);
    colcoll = select_common_collation(pstate, colexprs[i], true);
    coltypes = lappend_oid(coltypes, coltype);
    coltypmods = lappend_int(coltypmods, coltypmod);
    colcollations = lappend_oid(colcollations, colcoll);
  }
  // Finally, rearrange the coerced expressions into row-organized lists.
  for (i = 0; i < sublist_length; i++) {
    for (let lc__state = { l1: colexprs[i], l2: exprsLists, i: 0 } as ForBothState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, lc2 = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, lc !== null && lc2 !== null); lc__state.i++) {
      const col: Node = lc.ptr_value;
      let sublist: List = lc2.ptr_value;
      sublist = lappend(sublist, col);
      lc2.ptr_value = sublist;
    }
    list_free(colexprs[i]);
  }
  // Ordinarily there can't be any current-level Vars in the expression
  // lists, because the namespace was empty ... but if we're inside CREATE
  // RULE, then NEW/OLD references might appear.  In that case we have to
  // mark the VALUES RTE as LATERAL.
  if (pstate.p_rtable !== null && contain_vars_of_level(exprsLists as any as Node, 0)) {
    lateral = true;
  }
  // Generate the VALUES RTE
  nsitem = addRangeTableEntryForValues(pstate, exprsLists, coltypes, coltypmods, colcollations, null, lateral, true);
  addNSItemToQuery(pstate, nsitem, true, true, true);
  // Generate a targetlist as though expanding "*"
  qry.targetList = expandNSItemAttrs(pstate, nsitem, 0, true, -1);
  // The grammar allows attaching ORDER BY, LIMIT, and FOR UPDATE to a
  // VALUES, so cope.
  qry.sortClause = transformSortClause(pstate, stmt.sortClause, qry.targetList$, EXPR_KIND_ORDER_BY, false); // allow SQL92 rules
  qry.limitOffset = transformLimitClause(pstate, stmt.limitOffset, EXPR_KIND_OFFSET, $("OFFSET"), stmt.limitOption);
  qry.limitCount = transformLimitClause(pstate, stmt.limitCount, EXPR_KIND_LIMIT, $("LIMIT"), stmt.limitOption);
  qry.limitOption = stmt.limitOption;
  if (stmt.lockingClause) {
    throw ereport(21, $c, 1768, 'transformValuesClause')(errcode(1088), errmsg("%s cannot be applied to VALUES", LCS_asString(list_nth_cell(stmt.lockingClause, 0).ptr_value.strength)));
  }
  // translator: %s is a SQL row locking clause such as FOR UPDATE
  qry.rtable = pstate.p_rtable;
  qry.rteperminfos = pstate.p_rteperminfos;
  qry.jointree = makeFromExpr(pstate.p_joinlist, null);
  qry.hasSubLinks = pstate.p_hasSubLinks;
  assign_query_collations(pstate, qry);
  return qry;
}

/**
 * transformSetOperationStmt -
 *   transforms a set-operations tree
 *
 * A set-operation tree is just a SELECT, but with UNION/INTERSECT/EXCEPT
 * structure to it.  We must transform each leaf SELECT and build up a top-
 * level Query that contains the leaf SELECTs as subqueries in its rangetable.
 * The tree of set operations is converted into the setOperations field of
 * the top-level Query.
 */
export function transformSetOperationStmt(pstate: ParseState, stmt: SelectStmt): Query {
  const qry: Query = makeNode(Query, T_Query);
  let leftmostSelect: SelectStmt = null;
  let leftmostRTI: number = 0;
  let leftmostQuery: Query = null;
  let sostmt: SetOperationStmt = null;
  let sortClause: List = null;
  let limitOffset: Node = null;
  let limitCount: Node = null;
  let lockingClause: List = null;
  let withClause: WithClause = null;
  let node: Node = null;
  let left_tlist: ListCell = null;
  let lct: ListCell = null;
  let lcm: ListCell = null;
  let lcc: ListCell = null;
  let l: ListCell = null;
  let targetvars: List = null;
  let targetnames: List = null;
  let sv_namespace: List = null;
  let sv_rtable_length: number = 0;
  let jnsitem: ParseNamespaceItem = null;
  let sortnscolumns: ParseNamespaceColumn = null;
  let sortcolindex: number = 0;
  let tllen: number = 0;
  qry.commandType = CMD_SELECT;
  // Find leftmost leaf SelectStmt.  We currently only need to do this in
  // order to deliver a suitable error message if there's an INTO clause
  // there, implying the set-op tree is in a context that doesn't allow
  // INTO.  (transformSetOperationTree would throw error anyway, but it
  // seems worth the trouble to throw a different error for non-leftmost
  // INTO, so we produce that error in transformSetOperationTree.)
  leftmostSelect = stmt.larg;
  while (leftmostSelect !== null && leftmostSelect.op !== SETOP_NONE) {
    leftmostSelect = leftmostSelect.larg;
  }
  if (leftmostSelect.intoClause) {
    throw ereport(21, $c, 1841, 'transformSetOperationStmt')(errcode(16801924), errmsg("SELECT ... INTO is not allowed here"), parser_errposition(pstate, exprLocation(leftmostSelect.intoClause as any as Node)));
  }
  // We need to extract ORDER BY and other top-level clauses here and not
  // let transformSetOperationTree() see them --- else it'll just recurse
  // right back here!
  sortClause = stmt.sortClause;
  limitOffset = stmt.limitOffset;
  limitCount = stmt.limitCount;
  lockingClause = stmt.lockingClause;
  withClause = stmt.withClause;
  stmt.sortClause = null;
  stmt.limitOffset = null;
  stmt.limitCount = null;
  stmt.lockingClause = null;
  stmt.withClause = null;
  // We don't support FOR UPDATE/SHARE with set ops at the moment.
  if (lockingClause) {
    throw ereport(21, $c, 1866, 'transformSetOperationStmt')(errcode(1088), errmsg("%s is not allowed with UNION/INTERSECT/EXCEPT", LCS_asString(list_nth_cell(lockingClause, 0).ptr_value.strength)));
  }
  // translator: %s is a SQL row locking clause such as FOR UPDATE
  // Process the WITH clause independently of all else
  if (withClause) {
    qry.hasRecursive = withClause.recursive;
    qry.cteList = transformWithClause(pstate, withClause);
    qry.hasModifyingCTE = pstate.p_hasModifyingCTE;
  }
  // Recursively transform the components of the tree.
  sostmt = transformSetOperationTree(pstate, stmt, true, null) as any as SetOperationStmt;
  qry.setOperations = sostmt as any as Node;
  // Re-find leftmost SELECT (now it's a sub-query in rangetable)
  node = sostmt.larg;
  while (node !== null && node.type === T_SetOperationStmt) {
    node = (node as any as SetOperationStmt).larg;
  }
  leftmostRTI = (node as any as RangeTblRef).rtindex;
  leftmostQuery = list_nth(pstate.p_rtable, leftmostRTI - 1).subquery;
  // Generate dummy targetlist for outer query using column names of
  // leftmost select and common datatypes/collations of topmost set
  // operation.  Also make lists of the dummy vars and their names for use
  // in parsing ORDER BY.
  //
  // Note: we use leftmostRTI as the varno of the dummy variables. It
  // shouldn't matter too much which RT index they have, as long as they
  // have one that corresponds to a real RT entry; else funny things may
  // happen when the tree is mashed by rule rewriting.
  qry.targetList = null;
  targetvars = null;
  targetnames = null;
  sortnscolumns = allocObjs(ParseNamespaceColumn, list_length(sostmt.colTypes));
  sortcolindex = 0;
  for (let lct__state = { l1: sostmt.colTypes, l2: sostmt.colTypmods, l3: sostmt.colCollations, l4: leftmostQuery.targetList, i: 0 } as ForFourState; (lct = lct__state.l1 !== null && lct__state.i < lct__state.l1.length ? ListCell.at(lct__state.l1.elements, lct__state.i) : null, lcm = lct__state.l2 !== null && lct__state.i < lct__state.l2.length ? ListCell.at(lct__state.l2.elements, lct__state.i) : null, lcc = lct__state.l3 !== null && lct__state.i < lct__state.l3.length ? ListCell.at(lct__state.l3.elements, lct__state.i) : null, left_tlist = lct__state.l4 !== null && lct__state.i < lct__state.l4.length ? ListCell.at(lct__state.l4.elements, lct__state.i) : null, lct !== null && lcm !== null && lcc !== null && left_tlist !== null); lct__state.i++) {
    const colType: Oid = lct.oid_value;
    const colTypmod: number = lcm.int_value;
    const colCollation: Oid = lcc.oid_value;
    const lefttle: TargetEntry = left_tlist.ptr_value;
    let colName: Ptr = null;
    let tle: TargetEntry = null;
    let var_: Var = null;
    colName = pstrdup(lefttle.resname);
    var_ = makeVar(leftmostRTI, lefttle.resno, colType, colTypmod, colCollation, 0);
    var_.location = exprLocation(lefttle.expr as any as Node);
    tle = makeTargetEntry(var_, toInt16(pstate.p_next_resno++), colName, false);
    qry.targetList = lappend(qry.targetList, tle);
    targetvars = lappend(targetvars, var_);
    targetnames = lappend(targetnames, makeString(colName));
    ParseNamespaceColumn.at(sortnscolumns, sortcolindex).p_varno = leftmostRTI >>> 0;
    ParseNamespaceColumn.at(sortnscolumns, sortcolindex).p_varattno = lefttle.resno;
    ParseNamespaceColumn.at(sortnscolumns, sortcolindex).p_vartype = colType;
    ParseNamespaceColumn.at(sortnscolumns, sortcolindex).p_vartypmod = colTypmod;
    ParseNamespaceColumn.at(sortnscolumns, sortcolindex).p_varcollid = colCollation;
    ParseNamespaceColumn.at(sortnscolumns, sortcolindex).p_varnosyn = leftmostRTI >>> 0;
    ParseNamespaceColumn.at(sortnscolumns, sortcolindex).p_varattnosyn = lefttle.resno;
    sortcolindex++;
  }
  // As a first step towards supporting sort clauses that are expressions
  // using the output columns, generate a namespace entry that makes the
  // output columns visible.  A Join RTE node is handy for this, since we
  // can easily control the Vars generated upon matches.
  //
  // Note: we don't yet do anything useful with such cases, but at least
  // "ORDER BY upper(foo)" will draw the right error message rather than
  // "foo not found".
  sv_rtable_length = list_length(pstate.p_rtable);
  jnsitem = addRangeTableEntryForJoin(pstate, targetnames, sortnscolumns, JOIN_INNER, 0, targetvars, null, null, null, null, false);
  sv_namespace = pstate.p_namespace;
  pstate.p_namespace = null;
  // add jnsitem to column namespace only
  addNSItemToQuery(pstate, jnsitem, false, false, true);
  // For now, we don't support resjunk sort clauses on the output of a
  // setOperation tree --- you can only use the SQL92-spec options of
  // selecting an output column by name or number.  Enforce by checking that
  // transformSortClause doesn't add any items to tlist.  Note, if changing
  // this, add_setop_child_rel_equivalences() will need to be updated.
  tllen = list_length(qry.targetList);
  qry.sortClause = transformSortClause(pstate, sortClause, qry.targetList$, EXPR_KIND_ORDER_BY, false); // allow SQL92 rules
  // restore namespace, remove join RTE from rtable
  pstate.p_namespace = sv_namespace;
  pstate.p_rtable = list_truncate(pstate.p_rtable, sv_rtable_length);
  if (tllen !== list_length(qry.targetList)) {
    throw ereport(21, $c, 2008, 'transformSetOperationStmt')(errcode(1088), errmsg("invalid UNION/INTERSECT/EXCEPT ORDER BY clause"), errdetail("Only result column names can be used, not expressions or functions."), errhint("Add the expression/function to every SELECT, or move the UNION into a FROM clause."), parser_errposition(pstate, exprLocation(list_nth(qry.targetList, tllen))));
  }
  qry.limitOffset = transformLimitClause(pstate, limitOffset, EXPR_KIND_OFFSET, $("OFFSET"), stmt.limitOption);
  qry.limitCount = transformLimitClause(pstate, limitCount, EXPR_KIND_LIMIT, $("LIMIT"), stmt.limitOption);
  qry.limitOption = stmt.limitOption;
  qry.rtable = pstate.p_rtable;
  qry.rteperminfos = pstate.p_rteperminfos;
  qry.jointree = makeFromExpr(pstate.p_joinlist, null);
  qry.hasSubLinks = pstate.p_hasSubLinks;
  qry.hasWindowFuncs = pstate.p_hasWindowFuncs;
  qry.hasTargetSRFs = pstate.p_hasTargetSRFs;
  qry.hasAggs = pstate.p_hasAggs;
  for (let l__state = { l: lockingClause, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    transformLockingClause(pstate, qry, l.ptr_value, false);
  }
  assign_query_collations(pstate, qry);
  // this must be done after collations, for reliable comparison of exprs
  if (pstate.p_hasAggs || qry.groupClause !== null || qry.groupingSets !== null || qry.havingQual !== null) {
    parseCheckAggregates(pstate, qry);
  }
  return qry;
}

/**
 * Make a SortGroupClause node for a SetOperationStmt's groupClauses
 *
 * If require_hash is true, the caller is indicating that they need hash
 * support or they will fail.  So look extra hard for hash support.
 */
export function makeSortGroupClauseForSetOp(rescoltype: Oid, require_hash: boolean): SortGroupClause {
  const grpcl: SortGroupClause = makeNode(SortGroupClause, T_SortGroupClause);
  const sortop = [0];
  const eqop = [0];
  const hashable = [false];
  // determine the eqop and optional sortop
  get_sort_group_operators(rescoltype, false, true, false, sortop, eqop, null, hashable);
  // The type cache doesn't believe that record is hashable (see
  // cache_record_field_properties()), but if the caller really needs hash
  // support, we can assume it does.  Worst case, if any components of the
  // record don't support hashing, we will fail at execution.
  if (require_hash && (rescoltype === RECORDOID || rescoltype === RECORDARRAYOID)) {
    hashable[0] = true;
  }
  // we don't have a tlist yet, so can't assign sortgrouprefs
  grpcl.tleSortGroupRef = 0;
  grpcl.eqop = eqop[0];
  grpcl.sortop = sortop[0];
  grpcl.reverse_sort = false; // Sort-op is "less than", or InvalidOid
  grpcl.nulls_first = false; // OK with or without sortop
  grpcl.hashable = hashable[0];
  return grpcl;
}

/**
 * transformSetOperationTree
 *   Recursively transform leaves and internal nodes of a set-op tree
 *
 * In addition to returning the transformed node, if targetlist isn't NULL
 * then we return a list of its non-resjunk TargetEntry nodes.  For a leaf
 * set-op node these are the actual targetlist entries; otherwise they are
 * dummy entries created to carry the type, typmod, collation, and location
 * (for error messages) of each output column of the set-op node.  This info
 * is needed only during the internal recursion of this function, so outside
 * callers pass NULL for targetlist.  Note: the reason for passing the
 * actual targetlist entries of a leaf node is so that upper levels can
 * replace UNKNOWN Consts with properly-coerced constants.
 */
export function transformSetOperationTree(pstate: ParseState, stmt: SelectStmt, isTopLevel: boolean, targetlist: Arr<List>): Node {
  let isLeaf: boolean = false;
  // Guard against stack overflow due to overly complex set-expressions
  check_stack_depth();
  // Validity-check both leaf and internal SELECTs for disallowed ops.
  if (stmt.intoClause) {
    throw ereport(21, $c, 2117, 'transformSetOperationTree')(errcode(16801924), errmsg("INTO is only allowed on first SELECT of UNION/INTERSECT/EXCEPT"), parser_errposition(pstate, exprLocation(stmt.intoClause as any as Node)));
  }
  // We don't support FOR UPDATE/SHARE with set ops at the moment.
  if (stmt.lockingClause) {
    throw ereport(21, $c, 2125, 'transformSetOperationTree')(errcode(1088), errmsg("%s is not allowed with UNION/INTERSECT/EXCEPT", LCS_asString(list_nth_cell(stmt.lockingClause, 0).ptr_value.strength)));
  }
  // translator: %s is a SQL row locking clause such as FOR UPDATE
  // If an internal node of a set-op tree has ORDER BY, LIMIT, FOR UPDATE,
  // or WITH clauses attached, we need to treat it like a leaf node to
  // generate an independent sub-Query tree.  Otherwise, it can be
  // represented by a SetOperationStmt node underneath the parent Query.
  if (stmt.op === SETOP_NONE) {
    isLeaf = true;
  } else {
    if (stmt.sortClause !== null || stmt.limitOffset !== null || stmt.limitCount !== null || stmt.lockingClause !== null || stmt.withClause !== null) {
      isLeaf = true;
    } else {
      isLeaf = false;
    }
  }
  if (isLeaf) {
    // Process leaf SELECT
    let selectQuery: Query = null;
    let nsitem: ParseNamespaceItem = null;
    let rtr: RangeTblRef = null;
    // Transform SelectStmt into a Query.
    //
    // This works the same as SELECT transformation normally would, except
    // that we prevent resolving unknown-type outputs as TEXT.  This does
    // not change the subquery's semantics since if the column type
    // matters semantically, it would have been resolved to something else
    // anyway.  Doing this lets us resolve such outputs using
    // select_common_type(), below.
    //
    // Note: previously transformed sub-queries don't affect the parsing
    // of this sub-query, because they are not in the toplevel pstate's
    // namespace list.
    selectQuery = parse_sub_analyze(stmt as any as Node, pstate, null, false, false);
    // Check for bogus references to Vars on the current query level (but
    // upper-level references are okay). Normally this can't happen
    // because the namespace will be empty, but it could happen if we are
    // inside a rule.
    if (pstate.p_namespace) {
      if (contain_vars_of_level(selectQuery as any as Node, 1)) {
        throw ereport(21, $c, 2187, 'transformSetOperationTree')(errcode(393348), errmsg("UNION/INTERSECT/EXCEPT member statement cannot refer to other relations of same query level"), parser_errposition(pstate, locate_var_of_level(selectQuery as any as Node, 1)));
      }
    }
    // Extract a list of the non-junk TLEs for upper-level processing.
    if (targetlist) {
      let tl: ListCell = null;
      targetlist[0] = null;
      for (let tl__state = { l: selectQuery.targetList, i: 0 } as ForEachState; tl__state.l !== null && tl__state.i < tl__state.l.length ? (tl = ListCell.at(tl__state.l.elements, tl__state.i), 1) : (tl = null, 0); tl__state.i++) {
        const tle: TargetEntry = tl.ptr_value;
        if (!tle.resjunk) {
          targetlist[0] = lappend(targetlist[0], tle);
        }
      }
    }
    // Make the leaf query be a subquery in the top-level rangetable.
    nsitem = addRangeTableEntryForSubquery(pstate, selectQuery, null, false, false);
    // Return a RangeTblRef to replace the SelectStmt in the set-op tree.
    rtr = makeNode(RangeTblRef, T_RangeTblRef);
    rtr.rtindex = nsitem.p_rtindex;
    return rtr as any as Node;
  } else {
    // Process an internal node (set operation node)
    const op: SetOperationStmt = makeNode(SetOperationStmt, T_SetOperationStmt);
    const ltargetlist = [null] as Arr<List>;
    const rtargetlist = [null] as Arr<List>;
    let context: Ptr = null;
    const recursive: boolean = pstate.p_parent_cte !== null && pstate.p_parent_cte.cterecursive;
    context = stmt.op === SETOP_UNION ? $("UNION") : stmt.op === SETOP_INTERSECT ? $("INTERSECT") : $("EXCEPT");
    op.op = stmt.op;
    op.all = stmt.all;
    // Recursively transform the left child node.
    op.larg = transformSetOperationTree(pstate, stmt.larg, false, ltargetlist);
    // If we are processing a recursive union query, now is the time to
    // examine the non-recursive term's output columns and mark the
    // containing CTE as having those result columns.  We should do this
    // only at the topmost setop of the CTE, of course.
    if (isTopLevel && recursive) {
      determineRecursiveColTypes(pstate, op.larg, ltargetlist[0]);
    }
    // Recursively transform the right child node.
    op.rarg = transformSetOperationTree(pstate, stmt.rarg, false, rtargetlist);
    constructSetOpTargetlist(pstate, op, ltargetlist[0], rtargetlist[0], targetlist, context, recursive);
    return op as any as Node;
  }
}

/**
 * constructSetOpTargetlist
 *   Compute the types, typmods and collations of the columns in the target
 *   list of the given set operation.
 *
 * For every pair of columns in the targetlists of the children, compute the
 * common type, typmod, and collation representing the output (UNION) column.
 * If targetlist is not NULL, also build the dummy output targetlist
 * containing non-resjunk output columns.  The values are stored into the
 * given SetOperationStmt node.  context is a string for error messages
 * ("UNION" etc.).  recursive is true if it is a recursive union.
 */
export function constructSetOpTargetlist(pstate: ParseState, op: SetOperationStmt, ltargetlist: List, rtargetlist: List, targetlist: Arr<List>, context: Ptr, recursive: boolean): void {
  let ltl: ListCell = null;
  let rtl: ListCell = null;
  // Verify that the two children have the same number of non-junk columns,
  // and determine the types of the merged output columns.
  if (list_length(ltargetlist) !== list_length(rtargetlist)) {
    throw ereport(21, $c, 2299, 'constructSetOpTargetlist')(errcode(16801924), errmsg("each %s query must have the same number of columns", context), parser_errposition(pstate, exprLocation(rtargetlist as any as Node)));
  }
  if (targetlist) {
    targetlist[0] = null;
  }
  op.colTypes = null;
  op.colTypmods = null;
  op.colCollations = null;
  op.groupClauses = null;
  for (let ltl__state = { l1: ltargetlist, l2: rtargetlist, i: 0 } as ForBothState; (ltl = ltl__state.l1 !== null && ltl__state.i < ltl__state.l1.length ? ListCell.at(ltl__state.l1.elements, ltl__state.i) : null, rtl = ltl__state.l2 !== null && ltl__state.i < ltl__state.l2.length ? ListCell.at(ltl__state.l2.elements, ltl__state.i) : null, ltl !== null && rtl !== null); ltl__state.i++) {
    const ltle: TargetEntry = ltl.ptr_value;
    const rtle: TargetEntry = rtl.ptr_value;
    let lcolnode: Node = ltle.expr as any as Node;
    let rcolnode: Node = rtle.expr as any as Node;
    const lcoltype: Oid = exprType(lcolnode);
    const rcoltype: Oid = exprType(rcolnode);
    const bestexpr = [null] as Arr<Node>;
    let bestlocation: number = 0;
    let rescoltype: Oid = 0;
    let rescoltypmod: number = 0;
    let rescolcoll: Oid = 0;
    // select common type, same as CASE et al
    rescoltype = select_common_type(pstate, list_make2_impl(T_List, list_make_ptr_cell(lcolnode), list_make_ptr_cell(rcolnode)), context, bestexpr);
    bestlocation = exprLocation(bestexpr[0]);
    // Verify the coercions are actually possible.  If not, we'd fail
    // later anyway, but we want to fail now while we have sufficient
    // context to produce an error cursor position.
    //
    // For all non-UNKNOWN-type cases, we verify coercibility but we don't
    // modify the child's expression, for fear of changing the child
    // query's semantics.
    //
    // If a child expression is an UNKNOWN-type Const or Param, we want to
    // replace it with the coerced expression.  This can only happen when
    // the child is a leaf set-op node.  It's safe to replace the
    // expression because if the child query's semantics depended on the
    // type of this output column, it'd have already coerced the UNKNOWN
    // to something else.  We want to do this because (a) we want to
    // verify that a Const is valid for the target type, or resolve the
    // actual type of an UNKNOWN Param, and (b) we want to avoid
    // unnecessary discrepancies between the output type of the child
    // query and the resolved target type. Such a discrepancy would
    // disable optimization in the planner.
    //
    // If it's some other UNKNOWN-type node, eg a Var, we do nothing
    // (knowing that coerce_to_common_type would fail).  The planner is
    // sometimes able to fold an UNKNOWN Var to a constant before it has
    // to coerce the type, so failing now would just break cases that
    // might work.
    if (lcoltype !== UNKNOWNOID) {
      lcolnode = coerce_to_common_type(pstate, lcolnode, rescoltype, context);
    } else if (lcolnode.type === T_Const || lcolnode.type === T_Param) {
      lcolnode = coerce_to_common_type(pstate, lcolnode, rescoltype, context);
      ltle.expr = lcolnode as any as Expr;
    }
    if (rcoltype !== UNKNOWNOID) {
      rcolnode = coerce_to_common_type(pstate, rcolnode, rescoltype, context);
    } else if (rcolnode.type === T_Const || rcolnode.type === T_Param) {
      rcolnode = coerce_to_common_type(pstate, rcolnode, rescoltype, context);
      rtle.expr = rcolnode as any as Expr;
    }
    rescoltypmod = select_common_typmod(pstate, list_make2_impl(T_List, list_make_ptr_cell(lcolnode), list_make_ptr_cell(rcolnode)), rescoltype);
    // Select common collation.  A common collation is required for all
    // set operators except UNION ALL; see SQL:2008 7.13 <query
    // expression> Syntax Rule 15c.  (If we fail to identify a common
    // collation for a UNION ALL column, the colCollations element will be
    // set to InvalidOid, which may result in a runtime error if something
    // at a higher query level wants to use the column's collation.)
    rescolcoll = select_common_collation(pstate, list_make2_impl(T_List, list_make_ptr_cell(lcolnode), list_make_ptr_cell(rcolnode)), op.op === SETOP_UNION && op.all);
    // emit results
    op.colTypes = lappend_oid(op.colTypes, rescoltype);
    op.colTypmods = lappend_int(op.colTypmods, rescoltypmod);
    op.colCollations = lappend_oid(op.colCollations, rescolcoll);
    // For all cases except UNION ALL, identify the grouping operators
    // (and, if available, sorting operators) that will be used to
    // eliminate duplicates.
    if (op.op !== SETOP_UNION || !op.all) {
      const pcbstate = new ParseCallbackState();
      setup_parser_errposition_callback(pcbstate, pstate, bestlocation);
      // If it's a recursive union, we need to require hashing support.
      op.groupClauses = lappend(op.groupClauses, makeSortGroupClauseForSetOp(rescoltype, recursive));
      cancel_parser_errposition_callback(pcbstate);
    }
    // Construct a dummy tlist entry to return.  We use a SetToDefault
    // node for the expression, since it carries exactly the fields
    // needed, but any other expression node type would do as well.
    if (targetlist) {
      const rescolnode: SetToDefault = makeNode(SetToDefault, T_SetToDefault);
      let restle: TargetEntry = null;
      rescolnode.typeId = rescoltype;
      rescolnode.typeMod = rescoltypmod;
      rescolnode.collation = rescolcoll;
      rescolnode.location = bestlocation;
      restle = makeTargetEntry(rescolnode, 0, null, false);
      // no need to set resno
      targetlist[0] = lappend(targetlist[0], restle);
    }
  }
}

/**
 * Process the outputs of the non-recursive term of a recursive union
 * to set up the parent CTE's columns
 */
export function determineRecursiveColTypes(pstate: ParseState, larg: Node, nrtargetlist: List): void {
  let node: Node = null;
  let leftmostRTI: number = 0;
  let leftmostQuery: Query = null;
  let targetList: List = null;
  let left_tlist: ListCell = null;
  let nrtl: ListCell = null;
  let next_resno: number = 0;
  // Find leftmost leaf SELECT
  node = larg;
  while (node !== null && node.type === T_SetOperationStmt) {
    node = (node as any as SetOperationStmt).larg;
  }
  leftmostRTI = (node as any as RangeTblRef).rtindex;
  leftmostQuery = list_nth(pstate.p_rtable, leftmostRTI - 1).subquery;
  // Generate dummy targetlist using column names of leftmost select and
  // dummy result expressions of the non-recursive term.
  targetList = null;
  next_resno = 1;
  for (let nrtl__state = { l1: nrtargetlist, l2: leftmostQuery.targetList, i: 0 } as ForBothState; (nrtl = nrtl__state.l1 !== null && nrtl__state.i < nrtl__state.l1.length ? ListCell.at(nrtl__state.l1.elements, nrtl__state.i) : null, left_tlist = nrtl__state.l2 !== null && nrtl__state.i < nrtl__state.l2.length ? ListCell.at(nrtl__state.l2.elements, nrtl__state.i) : null, nrtl !== null && left_tlist !== null); nrtl__state.i++) {
    const nrtle: TargetEntry = nrtl.ptr_value;
    const lefttle: TargetEntry = left_tlist.ptr_value;
    let colName: Ptr = null;
    let tle: TargetEntry = null;
    colName = pstrdup(lefttle.resname);
    tle = makeTargetEntry(nrtle.expr, toInt16(next_resno++), colName, false);
    targetList = lappend(targetList, tle);
  }
  // Now build CTE's output column info using dummy targetlist
  analyzeCTETargetList(pstate, pstate.p_parent_cte, targetList);
}

/**
 * transformReturnStmt -
 *   transforms a return statement
 */
export function transformReturnStmt(pstate: ParseState, stmt: ReturnStmt): Query {
  const qry: Query = makeNode(Query, T_Query);
  qry.commandType = CMD_SELECT;
  qry.isReturn = true;
  qry.targetList = list_make1_impl(T_List, list_make_ptr_cell(makeTargetEntry(transformExpr(pstate, stmt.returnval, EXPR_KIND_SELECT_TARGET) as any as Expr, 1, null, false)));
  if (pstate.p_resolve_unknowns) {
    resolveTargetListUnknowns(pstate, qry.targetList);
  }
  qry.rtable = pstate.p_rtable;
  qry.rteperminfos = pstate.p_rteperminfos;
  qry.jointree = makeFromExpr(pstate.p_joinlist, null);
  qry.hasSubLinks = pstate.p_hasSubLinks;
  qry.hasWindowFuncs = pstate.p_hasWindowFuncs;
  qry.hasTargetSRFs = pstate.p_hasTargetSRFs;
  qry.hasAggs = pstate.p_hasAggs;
  assign_query_collations(pstate, qry);
  return qry;
}

/**
 * transformUpdateStmt -
 *   transforms an update statement
 */
export function transformUpdateStmt(pstate: ParseState, stmt: UpdateStmt): Query {
  const qry: Query = makeNode(Query, T_Query);
  let nsitem: ParseNamespaceItem = null;
  let qual: Node = null;
  qry.commandType = CMD_UPDATE;
  // process the WITH clause independently of all else
  if (stmt.withClause) {
    qry.hasRecursive = stmt.withClause.recursive;
    qry.cteList = transformWithClause(pstate, stmt.withClause);
    qry.hasModifyingCTE = pstate.p_hasModifyingCTE;
  }
  qry.resultRelation = setTargetTable(pstate, stmt.relation, stmt.relation.inh, true, 4n);
  // disallow UPDATE ... WHERE CURRENT OF on a view
  if (stmt.whereClause !== null && stmt.whereClause.type === T_CurrentOfExpr && pstate.p_target_relation.rd_rel.relkind === RELKIND_VIEW) {
    throw ereport(21, $c, 2561, 'transformUpdateStmt')(errcode(1088), errmsg("WHERE CURRENT OF on a view is not implemented"));
  }
  nsitem = pstate.p_target_nsitem;
  // subqueries in FROM cannot access the result relation
  nsitem.p_lateral_only = true;
  nsitem.p_lateral_ok = false;
  // the FROM clause is non-standard SQL syntax. We used to be able to do
  // this with REPLACE in POSTQUEL so we keep the feature.
  transformFromClause(pstate, stmt.fromClause);
  // remaining clauses can reference the result relation normally
  nsitem.p_lateral_only = false;
  nsitem.p_lateral_ok = true;
  qual = transformWhereClause(pstate, stmt.whereClause, EXPR_KIND_WHERE, $("WHERE"));
  transformReturningClause(pstate, qry, stmt.returningClause, EXPR_KIND_RETURNING);
  // Now we are done with SELECT-like processing, and can get on with
  // transforming the target list to match the UPDATE target columns.
  qry.targetList = transformUpdateTargetList(pstate, stmt.targetList);
  qry.rtable = pstate.p_rtable;
  qry.rteperminfos = pstate.p_rteperminfos;
  qry.jointree = makeFromExpr(pstate.p_joinlist, qual);
  qry.hasTargetSRFs = pstate.p_hasTargetSRFs;
  qry.hasSubLinks = pstate.p_hasSubLinks;
  assign_query_collations(pstate, qry);
  return qry;
}

/**
 * transformUpdateTargetList -
 * handle SET clause in UPDATE/MERGE/INSERT ... ON CONFLICT UPDATE
 */
export function transformUpdateTargetList(pstate: ParseState, origTlist: List): List {
  let tlist: List = null;
  let target_perminfo: RTEPermissionInfo = null;
  let orig_tl: ListCell = null;
  let tl: ListCell = null;
  tlist = transformTargetList(pstate, origTlist, EXPR_KIND_UPDATE_SOURCE);
  // Prepare to assign non-conflicting resnos to resjunk attributes
  if (pstate.p_next_resno <= pstate.p_target_relation.rd_rel.relnatts) {
    pstate.p_next_resno = pstate.p_target_relation.rd_rel.relnatts + 1;
  }
  // Prepare non-junk columns for assignment to target table
  target_perminfo = pstate.p_target_nsitem.p_perminfo;
  orig_tl = list_head(origTlist);
  for (let tl__state = { l: tlist, i: 0 } as ForEachState; tl__state.l !== null && tl__state.i < tl__state.l.length ? (tl = ListCell.at(tl__state.l.elements, tl__state.i), 1) : (tl = null, 0); tl__state.i++) {
    const tle: TargetEntry = tl.ptr_value;
    let origTarget: ResTarget = null;
    let attrno: number = 0;
    if (tle.resjunk) {
      // Resjunk nodes need no additional processing, but be sure they
      // have resnos that do not match any target columns; else rewriter
      // or planner might get confused.  They don't need a resname
      // either.
      tle.resno = toInt16(pstate.p_next_resno++);
      tle.resname = null;
      continue;
    }
    if (orig_tl === null) {
      throw elog(21, $c, 2647, 'transformUpdateTargetList')("UPDATE target count mismatch --- internal error");
    }
    origTarget = orig_tl.ptr_value;
    attrno = attnameAttNum(pstate.p_target_relation, origTarget.name, true);
    if (attrno === InvalidAttrNumber) {
      throw ereport(21, $c, 2653, 'transformUpdateTargetList')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", origTarget.name, pstate.p_target_relation.rd_rel.relname.data), origTarget.indirection !== null && strcmp(origTarget.name, pstate.p_target_nsitem.p_names.aliasname) === 0 ? errhint("SET target columns cannot be qualified with the relation name.") : 0, parser_errposition(pstate, origTarget.location));
    }
    updateTargetListEntry(pstate, tle, origTarget.name, attrno, origTarget.indirection, origTarget.location);
    // Mark the target column as requiring update permissions
    target_perminfo.updatedCols = bms_add_member(target_perminfo.updatedCols, attrno - FirstLowInvalidHeapAttributeNumber);
    orig_tl = lnext(origTlist, orig_tl);
  }
  if (orig_tl !== null) {
    throw elog(21, $c, 2675, 'transformUpdateTargetList')("UPDATE target count mismatch --- internal error");
  }
  return tlist;
}

/**
 * addNSItemForReturning -
 * add a ParseNamespaceItem for the OLD or NEW alias in RETURNING.
 */
export function addNSItemForReturning(pstate: ParseState, aliasname: Ptr, returning_type: VarReturningType): void {
  let colnames: List = null;
  let numattrs: number = 0;
  let nscolumns: ParseNamespaceColumn = null;
  let nsitem: ParseNamespaceItem = null;
  // copy per-column data from the target relation
  colnames = pstate.p_target_nsitem.p_rte.eref.colnames;
  numattrs = list_length(colnames);
  nscolumns = allocObjs(ParseNamespaceColumn, numattrs);
  copyAs(nscolumns, "obj", pstate.p_target_nsitem.p_nscolumns, "obj", numattrs * ParseNamespaceColumn.$size);
  // mark all columns as returning OLD/NEW
  for (let i: number = 0; i < numattrs; i++) {
    ParseNamespaceColumn.at(nscolumns, i).p_varreturningtype = returning_type;
  }
  // build the nsitem, copying most fields from the target relation
  nsitem = new ParseNamespaceItem();
  nsitem.p_names = makeAlias(aliasname, colnames);
  nsitem.p_rte = pstate.p_target_nsitem.p_rte;
  nsitem.p_rtindex = pstate.p_target_nsitem.p_rtindex;
  nsitem.p_perminfo = pstate.p_target_nsitem.p_perminfo;
  nsitem.p_nscolumns = nscolumns;
  nsitem.p_returning_type = returning_type;
  // add it to the query namespace as a table-only item
  addNSItemToQuery(pstate, nsitem, false, true, false);
}

/**
 * transformReturningClause -
 * handle a RETURNING clause in INSERT/UPDATE/DELETE/MERGE
 */
export function transformReturningClause(pstate: ParseState, qry: Query, returningClause: ReturningClause, exprKind: ParseExprKind): void {
  const save_nslen: number = list_length(pstate.p_namespace);
  let save_next_resno: number = 0;
  if (returningClause === null) {
    return; // nothing to do
  }
  // Scan RETURNING WITH(...) options for OLD/NEW alias names.  Complain if
  // there is any conflict with existing relations.
  {
    let option: ReturningOption = null;
    let option__outerloop: ReturningOption = intPtr(1);
    for (; option__outerloop; option__outerloop = null) {
      for (let option__state = { l: returningClause.options, i: 0 } as ForEachState; option__state.l !== null && option__state.i < option__state.l.length && (option = ListCell.at(option__state.l.elements, option__state.i).ptr_value, true); option__state.i++) {
        switch (option.option) {
          case RETURNING_OPTION_OLD:
            if (qry.returningOldAlias !== null) {
              throw ereport(21, $c, 2744, 'transformReturningClause')(errcode(16801924), errmsg("%s cannot be specified multiple times", "OLD"), parser_errposition(pstate, option.location));
            }
            // translator: %s is OLD or NEW
            qry.returningOldAlias = option.value;
            break;
          case RETURNING_OPTION_NEW:
            if (qry.returningNewAlias !== null) {
              throw ereport(21, $c, 2754, 'transformReturningClause')(errcode(16801924), errmsg("%s cannot be specified multiple times", "NEW"), parser_errposition(pstate, option.location));
            }
            // translator: %s is OLD or NEW
            qry.returningNewAlias = option.value;
            break;
          default:
            throw elog(21, $c, 2763, 'transformReturningClause')("unrecognized returning option: %d", option.option);
        }
        if (refnameNamespaceItem(pstate, null, option.value, -1, null) !== null) {
          throw ereport(21, $c, 2767, 'transformReturningClause')(errcode(33845380), errmsg("table name \"%s\" specified more than once", option.value), parser_errposition(pstate, option.location));
        }
        addNSItemForReturning(pstate, option.value, (option.option === RETURNING_OPTION_OLD ? VAR_RETURNING_OLD : VAR_RETURNING_NEW) >>> 0);
      }
    }
  }
  // If OLD/NEW alias names weren't explicitly specified, use "old"/"new"
  // unless masked by existing relations.
  if (qry.returningOldAlias === null && refnameNamespaceItem(pstate, null, $("old"), -1, null) === null) {
    qry.returningOldAlias = $("old");
    addNSItemForReturning(pstate, $("old"), VAR_RETURNING_OLD);
  }
  if (qry.returningNewAlias === null && refnameNamespaceItem(pstate, null, $("new"), -1, null) === null) {
    qry.returningNewAlias = $("new");
    addNSItemForReturning(pstate, $("new"), VAR_RETURNING_NEW);
  }
  // We need to assign resnos starting at one in the RETURNING list. Save
  // and restore the main tlist's value of p_next_resno, just in case
  // someone looks at it later (probably won't happen).
  save_next_resno = pstate.p_next_resno;
  pstate.p_next_resno = 1;
  // transform RETURNING expressions identically to a SELECT targetlist
  qry.returningList = transformTargetList(pstate, returningClause.exprs, exprKind);
  // Complain if the nonempty tlist expanded to nothing (which is possible
  // if it contains only a star-expansion of a zero-column table).  If we
  // allow this, the parsed Query will look like it didn't have RETURNING,
  // with results that would probably surprise the user.
  if (qry.returningList === null) {
    throw ereport(21, $c, 2815, 'transformReturningClause')(errcode(16801924), errmsg("RETURNING must have at least one column"), parser_errposition(pstate, exprLocation(list_nth_cell(returningClause.exprs, 0).ptr_value)));
  }
  // mark column origins
  markTargetListOrigins(pstate, qry.returningList);
  // resolve any still-unresolved output columns as being type text
  if (pstate.p_resolve_unknowns) {
    resolveTargetListUnknowns(pstate, qry.returningList);
  }
  // restore state
  pstate.p_namespace = list_truncate(pstate.p_namespace, save_nslen);
  pstate.p_next_resno = save_next_resno;
}

/**
 * transformPLAssignStmt -
 *   transform a PL/pgSQL assignment statement
 *
 * If there is no opt_indirection, the transformed statement looks like
 * "SELECT a_expr ...", except the expression has been cast to the type of
 * the target.  With indirection, it's still a SELECT, but the expression will
 * incorporate FieldStore and/or assignment SubscriptingRef nodes to compute a
 * new value for a container-type variable represented by the target.  The
 * expression references the target as the container source.
 */
export function transformPLAssignStmt(pstate: ParseState, stmt: PLAssignStmt): Query {
  let qry: Query = null;
  const cref: ColumnRef = makeNode(ColumnRef, T_ColumnRef);
  let indirection: List = stmt.indirection;
  let nnames: number = stmt.nnames;
  let target: Node = null;
  let save_resolve_unknowns: boolean = false;
  // First, construct a ColumnRef for the target variable.  If the target
  // has more than one dotted name, we have to pull the extra names out of
  // the indirection list.
  cref.fields = list_make1_impl(T_List, list_make_ptr_cell(makeString(stmt.name)));
  cref.location = stmt.location;
  if (nnames > 1) {
    // avoid munging the raw parsetree
    indirection = list_copy(indirection);
    while (--nnames > 0 && indirection !== null) {
      const ind: Node = list_nth_cell(indirection, 0).ptr_value;
      if (ind.type !== T_String) {
        throw elog(21, $c, 2872, 'transformPLAssignStmt')("invalid name count in PLAssignStmt");
      }
      cref.fields = lappend(cref.fields, ind);
      indirection = list_delete_first(indirection);
    }
  }
  // Transform the target reference.  Typically we will get back a Param
  // node, but there's no reason to be too picky about its type.  (Note that
  // we must do this before calling transformSelectStmt.  It's tempting to
  // do it inside transformPLAssignStmtTarget, but we need to do it before
  // adding any FROM tables to the pstate's namespace, else we might wrongly
  // resolve the target as a table column.)
  target = transformExpr(pstate, cref as any as Node, EXPR_KIND_UPDATE_TARGET);
  const passthru = new SelectStmtPassthrough();
  // Set up passthrough data for transformPLAssignStmtTarget
  passthru.stmt = stmt;
  passthru.target = target;
  passthru.indirection = indirection;
  // To avoid duplicating a lot of code, we use transformSelectStmt to do
  // almost all of the work.  However, we need to do additional processing
  // on the SELECT's targetlist after it's been transformed, but before
  // possible addition of targetlist items for ORDER BY or GROUP BY.
  // transformSelectStmt knows it should call transformPLAssignStmtTarget if
  // it's passed a passthru argument.
  //
  // Also, disable resolution of unknown-type tlist items; PL/pgSQL wants to
  // deal with that itself.
  save_resolve_unknowns = pstate.p_resolve_unknowns;
  pstate.p_resolve_unknowns = false;
  qry = transformSelectStmt(pstate, stmt.val, passthru);
  pstate.p_resolve_unknowns = save_resolve_unknowns;
  return qry;
}

/**
 * Callback function to adjust a SELECT's tlist to make the output suitable
 * for assignment to a PLAssignStmt's target variable.
 *
 * Note: we actually modify the tle->expr in-place, but the function's API
 * is set up to not presume that.
 */
export function transformPLAssignStmtTarget(pstate: ParseState, tlist: List, passthru: SelectStmtPassthrough): List {
  const stmt: PLAssignStmt = passthru.stmt;
  const target: Node = passthru.target;
  const indirection: List = passthru.indirection;
  let targettype: Oid = 0;
  let targettypmod: number = 0;
  let targetcollation: Oid = 0;
  let tle: TargetEntry = null;
  let type_id: Oid = 0;
  targettype = exprType(target);
  targettypmod = exprTypmod(target);
  targetcollation = exprCollation(target);
  // we should have exactly one targetlist item
  if (list_length(tlist) !== 1) {
    throw ereport(21, $c, 2939, 'transformPLAssignStmtTarget')(errcode(16801924), errmsg_plural($("assignment source returned %d column"), $("assignment source returned %d columns"), list_length(tlist), list_length(tlist)));
  }
  tle = list_nth_cell(tlist, 0).ptr_value;
  // This next bit is similar to transformAssignedExpr; the key difference
  // is we use COERCION_PLPGSQL not COERCION_ASSIGNMENT.
  type_id = exprType(tle.expr as any as Node);
  pstate.p_expr_kind = EXPR_KIND_UPDATE_TARGET;
  if (indirection) {
    tle.expr = transformAssignmentIndirection(pstate, target, stmt.name, false, targettype, targettypmod, targetcollation, indirection, list_head(indirection), tle.expr as any as Node, COERCION_PLPGSQL, exprLocation(target)) as any as Expr;
  } else if (targettype !== type_id && (targettype === RECORDOID || typeOrDomainTypeRelid(targettype) !== 0) && (type_id === RECORDOID || typeOrDomainTypeRelid(type_id) !== 0)) {
    // Hack: do not let coerce_to_target_type() deal with inconsistent
    // composite types.  Just pass the expression result through as-is,
    // and let the PL/pgSQL executor do the conversion its way.  This is
    // rather bogus, but it's needed for backwards compatibility.
  } else {
    // For normal non-qualified target column, do type checking and
    // coercion.
    const orig_expr: Node = tle.expr as any as Node;
    tle.expr = coerce_to_target_type(pstate, orig_expr, type_id, targettype, targettypmod, COERCION_PLPGSQL, COERCE_IMPLICIT_CAST, -1) as any as Expr;
    // With COERCION_PLPGSQL, this error is probably unreachable
    if (tle.expr === null) {
      throw ereport(21, $c, 3000, 'transformPLAssignStmtTarget')(errcode(67141764), errmsg("variable \"%s\" is of type %s but expression is of type %s", stmt.name, format_type_be(targettype), format_type_be(type_id)), errhint("You will need to rewrite or cast the expression."), parser_errposition(pstate, exprLocation(orig_expr)));
    }
  }
  pstate.p_expr_kind = EXPR_KIND_NONE;
  return list_make1_impl(T_List, list_make_ptr_cell(tle));
}

/**
 * transformDeclareCursorStmt -
 * transform a DECLARE CURSOR Statement
 *
 * DECLARE CURSOR is like other utility statements in that we emit it as a
 * CMD_UTILITY Query node; however, we must first transform the contained
 * query.  We used to postpone that until execution, but it's really necessary
 * to do it during the normal parse analysis phase to ensure that side effects
 * of parser hooks happen at the expected time.
 */
export function transformDeclareCursorStmt(pstate: ParseState, stmt: DeclareCursorStmt): Query {
  let result: Query = null;
  let query: Query = null;
  if ((stmt.options & CURSOR_OPT_SCROLL) !== 0 && (stmt.options & CURSOR_OPT_NO_SCROLL) !== 0) {
    throw ereport(21, $c, 3035, 'transformDeclareCursorStmt')(errcode(17170564), errmsg("cannot specify both %s and %s", "SCROLL", "NO SCROLL"));
  }
  // translator: %s is a SQL keyword
  if ((stmt.options & CURSOR_OPT_ASENSITIVE) !== 0 && (stmt.options & CURSOR_OPT_INSENSITIVE) !== 0) {
    throw ereport(21, $c, 3043, 'transformDeclareCursorStmt')(errcode(17170564), errmsg("cannot specify both %s and %s", "ASENSITIVE", "INSENSITIVE"));
  }
  // translator: %s is a SQL keyword
  // Transform contained query, not allowing SELECT INTO
  query = transformStmt(pstate, stmt.query);
  stmt.query = query as any as Node;
  // Grammar should not have allowed anything but SELECT
  if ((query as any as Node).type !== T_Query || query.commandType !== CMD_SELECT) {
    throw elog(21, $c, 3056, 'transformDeclareCursorStmt')("unexpected non-SELECT command in DECLARE CURSOR");
  }
  // We also disallow data-modifying WITH in a cursor.  (This could be
  // allowed, but the semantics of when the updates occur might be
  // surprising.)
  if (query.hasModifyingCTE) {
    throw ereport(21, $c, 3064, 'transformDeclareCursorStmt')(errcode(1088), errmsg("DECLARE CURSOR must not contain data-modifying statements in WITH"));
  }
  // FOR UPDATE and WITH HOLD are not compatible
  if (query.rowMarks !== null && (stmt.options & CURSOR_OPT_HOLD) !== 0) {
    throw ereport(21, $c, 3070, 'transformDeclareCursorStmt')(errcode(1088), errmsg("DECLARE CURSOR WITH HOLD ... %s is not supported", LCS_asString(list_nth_cell(query.rowMarks, 0).ptr_value.strength)), errdetail("Holdable cursors must be READ ONLY."));
  }
  // translator: %s is a SQL row locking clause such as FOR UPDATE
  // FOR UPDATE and SCROLL are not compatible
  if (query.rowMarks !== null && (stmt.options & CURSOR_OPT_SCROLL) !== 0) {
    throw ereport(21, $c, 3081, 'transformDeclareCursorStmt')(errcode(1088), errmsg("DECLARE SCROLL CURSOR ... %s is not supported", LCS_asString(list_nth_cell(query.rowMarks, 0).ptr_value.strength)), errdetail("Scrollable cursors must be READ ONLY."));
  }
  // translator: %s is a SQL row locking clause such as FOR UPDATE
  // FOR UPDATE and INSENSITIVE are not compatible
  if (query.rowMarks !== null && (stmt.options & CURSOR_OPT_INSENSITIVE) !== 0) {
    throw ereport(21, $c, 3092, 'transformDeclareCursorStmt')(errcode(17170564), errmsg("DECLARE INSENSITIVE CURSOR ... %s is not valid", LCS_asString(list_nth_cell(query.rowMarks, 0).ptr_value.strength)), errdetail("Insensitive cursors must be READ ONLY."));
  }
  // translator: %s is a SQL row locking clause such as FOR UPDATE
  // represent the command as a utility Query
  result = makeNode(Query, T_Query);
  result.commandType = CMD_UTILITY;
  result.utilityStmt = stmt as any as Node;
  return result;
}

/**
 * transformExplainStmt -
 * transform an EXPLAIN Statement
 *
 * EXPLAIN is like other utility statements in that we emit it as a
 * CMD_UTILITY Query node; however, we must first transform the contained
 * query.  We used to postpone that until execution, but it's really necessary
 * to do it during the normal parse analysis phase to ensure that side effects
 * of parser hooks happen at the expected time.
 */
export function transformExplainStmt(pstate: ParseState, stmt: ExplainStmt): Query {
  let result: Query = null;
  let generic_plan: boolean = false;
  const paramTypes = [null] as Arr<Arr<Oid>>;
  const numParams = [0];
  // If we have no external source of parameter definitions, and the
  // GENERIC_PLAN option is specified, then accept variable parameter
  // definitions (similarly to PREPARE, for example).
  if (pstate.p_paramref_hook === null) {
    let lc: ListCell = null;
    for (let lc__state = { l: stmt.options, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const opt: DefElem = lc.ptr_value;
      if (strcmp(opt.defname, $("generic_plan")) === 0) {
        generic_plan = defGetBoolean(opt);
      }
      // don't "break", as we want the last value
    }
    if (generic_plan) {
      setup_parse_variable_parameters(pstate, paramTypes, numParams);
    }
  }
  // transform contained query, allowing SELECT INTO
  stmt.query = transformOptionalSelectInto(pstate, stmt.query) as any as Node;
  // make sure all is well with parameter types
  if (generic_plan) {
    check_variable_parameters(pstate, stmt.query as any as Query);
  }
  // represent the command as a utility Query
  result = makeNode(Query, T_Query);
  result.commandType = CMD_UTILITY;
  result.utilityStmt = stmt as any as Node;
  return result;
}

/**
 * transformCreateTableAsStmt -
 * transform a CREATE TABLE AS, SELECT ... INTO, or CREATE MATERIALIZED VIEW
 * Statement
 *
 * As with DECLARE CURSOR and EXPLAIN, transform the contained statement now.
 */
export function transformCreateTableAsStmt(pstate: ParseState, stmt: CreateTableAsStmt): Query {
  let result: Query = null;
  let query: Query = null;
  // transform contained query, not allowing SELECT INTO
  query = transformStmt(pstate, stmt.query);
  stmt.query = query as any as Node;
  // additional work needed for CREATE MATERIALIZED VIEW
  if (stmt.objtype === OBJECT_MATVIEW) {
    // Prohibit a data-modifying CTE in the query used to create a
    // materialized view. It's not sufficiently clear what the user would
    // want to happen if the MV is refreshed or incrementally maintained.
    if (query.hasModifyingCTE) {
      throw ereport(21, $c, 3193, 'transformCreateTableAsStmt')(errcode(1088), errmsg("materialized views must not use data-modifying statements in WITH"));
    }
    const temp_object = new ObjectAddress();
    // Check whether any temporary database objects are used in the
    // creation query. It would be hard to refresh data or incrementally
    // maintain it if a source disappeared.
    if (query_uses_temp_object(query, temp_object)) {
      throw ereport(21, $c, 3203, 'transformCreateTableAsStmt')(errcode(1088), errmsg("materialized views must not use temporary objects"), errdetail("This view depends on temporary %s.", getObjectDescription(temp_object, false)));
    }
    // A materialized view would either need to save parameters for use in
    // maintaining/loading the data or prohibit them entirely.  The latter
    // seems safer and more sane.
    if (query_contains_extern_params(query)) {
      throw ereport(21, $c, 3215, 'transformCreateTableAsStmt')(errcode(1088), errmsg("materialized views may not be defined using bound parameters"));
    }
    // For now, we disallow unlogged materialized views, because it seems
    // like a bad idea for them to just go to empty after a crash. (If we
    // could mark them as unpopulated, that would be better, but that
    // requires catalog changes which crash recovery can't presently
    // handle.)
    if (stmt.into.rel.relpersistence === RELPERSISTENCE_UNLOGGED) {
      throw ereport(21, $c, 3227, 'transformCreateTableAsStmt')(errcode(1088), errmsg("materialized views cannot be unlogged"));
    }
    // At runtime, we'll need a copy of the parsed-but-not-rewritten Query
    // for purposes of creating the view's ON SELECT rule.  We stash that
    // in the IntoClause because that's where intorel_startup() can
    // conveniently get it from.
    stmt.into.viewQuery = copyObjectImpl(query);
  }
  // represent the command as a utility Query
  result = makeNode(Query, T_Query);
  result.commandType = CMD_UTILITY;
  result.utilityStmt = stmt as any as Node;
  return result;
}

/** transform a CallStmt */
export function transformCallStmt(pstate: ParseState, stmt: CallStmt): Query {
  let targs: List = null;
  let lc: ListCell = null;
  let node: Node = null;
  let fexpr: FuncExpr = null;
  let proctup: HeapTupleData = null;
  let proargmodes: Datum = 0;
  const isNull = [false];
  let outargs: List = null;
  let result: Query = null;
  // First, do standard parse analysis on the procedure call and its
  // arguments, allowing us to identify the called procedure.
  targs = null;
  for (let lc__state = { l: stmt.funccall.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    targs = lappend(targs, transformExpr(pstate, lc.ptr_value, EXPR_KIND_CALL_ARGUMENT));
  }
  node = ParseFuncOrColumn(pstate, stmt.funccall.funcname, targs, pstate.p_last_srf, stmt.funccall, true, stmt.funccall.location);
  assign_expr_collations(pstate, node);
  fexpr = node as any as FuncExpr;
  proctup = SearchSysCache1(PROCOID, ObjectIdGetDatum(fexpr.funcid));
  if (proctup === null) {
    throw elog(21, $c, 3290, 'transformCallStmt')("cache lookup failed for function %u", fexpr.funcid);
  }
  // Expand the argument list to deal with named-argument notation and
  // default arguments.  For ordinary FuncExprs this'd be done during
  // planning, but a CallStmt doesn't go through planning, and there seems
  // no good reason not to do it here.
  fexpr.args = expand_function_arguments(fexpr.args, true, fexpr.funcresulttype, proctup);
  // Fetch proargmodes; if it's null, there are no output args
  proargmodes = SysCacheGetAttr(PROCOID, proctup, Anum_pg_proc_proargmodes, isNull);
  if (!isNull[0]) {
    // Split the list into input arguments in fexpr->args and output
    // arguments in stmt->outargs.  INOUT arguments appear in both lists.
    let arr: ArrayType = null;
    let numargs: number = 0;
    let argmodes: Ptr = null;
    let inargs: List = null;
    let i: number = 0;
    arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(proargmodes))); // ensure not toasted
    numargs = list_length(fexpr.args);
    if (arr.ndim !== 1 || readI32(arr.$add(ArrayType.$size)) !== numargs || arr.dataoffset !== 0 || arr.elemtype !== CHAROID) {
      throw elog(21, $c, 3325, 'transformCallStmt')("proargmodes is not a 1-D char array of length %d or it contains nulls", numargs);
    }
    argmodes = arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8));
    inargs = null;
    i = 0;
    for (let lc__state = { l: fexpr.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const n: Node = lc.ptr_value;
      switch (argmodes.$m.i8[argmodes.$o + i]) {
        case PROARGMODE_IN:
        case PROARGMODE_VARIADIC:
          inargs = lappend(inargs, n);
          break;
        case PROARGMODE_OUT:
          outargs = lappend(outargs, n);
          break;
        case PROARGMODE_INOUT:
          inargs = lappend(inargs, n);
          outargs = lappend(outargs, copyObjectImpl(n));
          break;
        default:
          // note we don't support PROARGMODE_TABLE
          throw elog(21, $c, 3350, 'transformCallStmt')("invalid argmode %c for procedure", argmodes.$m.i8[argmodes.$o + i]);
          break;
      }
      i++;
    }
    fexpr.args = inargs;
  }
  stmt.funcexpr = fexpr;
  stmt.outargs = outargs;
  ReleaseSysCache(proctup);
  // represent the command as a utility Query
  result = makeNode(Query, T_Query);
  result.commandType = CMD_UTILITY;
  result.utilityStmt = stmt as any as Node;
  return result;
}

/**
 * Produce a string representation of a LockClauseStrength value.
 * This should only be applied to valid values (not LCS_NONE).
 */
export function LCS_asString(strength: LockClauseStrength): Ptr {
  switch (strength) {
    case LCS_NONE:
      break;
    case LCS_FORKEYSHARE:
      return $("FOR KEY SHARE");
    case LCS_FORSHARE:
      return $("FOR SHARE");
    case LCS_FORNOKEYUPDATE:
      return $("FOR NO KEY UPDATE");
    case LCS_FORUPDATE:
      return $("FOR UPDATE");
  }
  return $("FOR some"); // shouldn't happen
}

/**
 * Check for features that are not supported with FOR [KEY] UPDATE/SHARE.
 *
 * exported so planner can check again after rewriting, query pullup, etc
 */
export function CheckSelectLocking(qry: Query, strength: LockClauseStrength): void {
  // else caller error
  if (qry.setOperations) {
    throw ereport(21, $c, 3407, 'CheckSelectLocking')(errcode(1088), errmsg("%s is not allowed with UNION/INTERSECT/EXCEPT", LCS_asString(strength)));
  }
  // translator: %s is a SQL row locking clause such as FOR UPDATE
  if (qry.distinctClause !== null) {
    throw ereport(21, $c, 3414, 'CheckSelectLocking')(errcode(1088), errmsg("%s is not allowed with DISTINCT clause", LCS_asString(strength)));
  }
  // translator: %s is a SQL row locking clause such as FOR UPDATE
  if (qry.groupClause !== null || qry.groupingSets !== null) {
    throw ereport(21, $c, 3421, 'CheckSelectLocking')(errcode(1088), errmsg("%s is not allowed with GROUP BY clause", LCS_asString(strength)));
  }
  // translator: %s is a SQL row locking clause such as FOR UPDATE
  if (qry.havingQual !== null) {
    throw ereport(21, $c, 3428, 'CheckSelectLocking')(errcode(1088), errmsg("%s is not allowed with HAVING clause", LCS_asString(strength)));
  }
  // translator: %s is a SQL row locking clause such as FOR UPDATE
  if (qry.hasAggs) {
    throw ereport(21, $c, 3435, 'CheckSelectLocking')(errcode(1088), errmsg("%s is not allowed with aggregate functions", LCS_asString(strength)));
  }
  // translator: %s is a SQL row locking clause such as FOR UPDATE
  if (qry.hasWindowFuncs) {
    throw ereport(21, $c, 3442, 'CheckSelectLocking')(errcode(1088), errmsg("%s is not allowed with window functions", LCS_asString(strength)));
  }
  // translator: %s is a SQL row locking clause such as FOR UPDATE
  if (qry.hasTargetSRFs) {
    throw ereport(21, $c, 3449, 'CheckSelectLocking')(errcode(1088), errmsg("%s is not allowed with set-returning functions in the target list", LCS_asString(strength)));
  }
  // translator: %s is a SQL row locking clause such as FOR UPDATE
}

/**
 * Transform a FOR [KEY] UPDATE/SHARE clause
 *
 * This basically involves replacing names by integer relids.
 *
 * NB: if you need to change this, see also markQueryForLocking()
 * in rewriteHandler.c, and isLockedRefname() in parse_relation.c.
 */
export function transformLockingClause(pstate: ParseState, qry: Query, lc: LockingClause, pushedDown: boolean): void {
  const lockedRels: List = lc.lockedRels;
  let l: ListCell = null;
  let rt: ListCell = null;
  let i: Index = 0;
  let allrels: LockingClause = null;
  CheckSelectLocking(qry, lc.strength);
  // make a clause we can pass down to subqueries to select all rels
  allrels = makeNode(LockingClause, T_LockingClause);
  allrels.lockedRels = null; // indicates all rels
  allrels.strength = lc.strength;
  allrels.waitPolicy = lc.waitPolicy;
  if (lockedRels === null) {
    // Lock all regular tables used in query and its subqueries.  We
    // examine inFromCl to exclude auto-added RTEs, particularly NEW/OLD
    // in rules.  This is a bit of an abuse of a mostly-obsolete flag, but
    // it's convenient.  We can't rely on the namespace mechanism that has
    // largely replaced inFromCl, since for example we need to lock
    // base-relation RTEs even if they are masked by upper joins.
    i = 0;
    for (let rt__state = { l: qry.rtable, i: 0 } as ForEachState; rt__state.l !== null && rt__state.i < rt__state.l.length ? (rt = ListCell.at(rt__state.l.elements, rt__state.i), 1) : (rt = null, 0); rt__state.i++) {
      const rte: RangeTblEntry = rt.ptr_value;
      i = (i + 1) >>> 0;
      if (!rte.inFromCl) {
        continue;
      }
      switch (rte.rtekind) {
        case RTE_RELATION:
          {
            let perminfo: RTEPermissionInfo = null;
            applyLockingClause(qry, i, lc.strength, lc.waitPolicy, pushedDown);
            perminfo = getRTEPermissionInfo(qry.rteperminfos, rte);
            perminfo.requiredPerms = perminfo.requiredPerms | 4n;
          }
          break;
        case RTE_SUBQUERY:
          applyLockingClause(qry, i, lc.strength, lc.waitPolicy, pushedDown);
          // FOR UPDATE/SHARE of subquery is propagated to all of
          // subquery's rels, too.  We could do this later (based on
          // the marking of the subquery RTE) but it is convenient
          // to have local knowledge in each query level about which
          // rels need to be opened with RowShareLock.
          transformLockingClause(pstate, rte.subquery, allrels, true);
          break;
        default:
          // ignore all other RTE kinds
          break;
      }
    }
  } else {
    // Lock just the named tables.  As above, we allow locking any base
    // relation regardless of alias-visibility rules, so we need to
    // examine inFromCl to exclude OLD/NEW.
    for (let l__state = { l: lockedRels, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const thisrel: RangeVar = l.ptr_value;
      // For simplicity we insist on unqualified alias names here
      if (thisrel.catalogname !== null || thisrel.schemaname !== null) {
        throw ereport(21, $c, 3548, 'transformLockingClause')(errcode(16801924), errmsg("%s must specify unqualified relation names", LCS_asString(lc.strength)), parser_errposition(pstate, thisrel.location));
      }
      // translator: %s is a SQL row locking clause such as FOR UPDATE
      i = 0;
      for (let rt__state = { l: qry.rtable, i: 0 } as ForEachState; rt__state.l !== null && rt__state.i < rt__state.l.length ? (rt = ListCell.at(rt__state.l.elements, rt__state.i), 1) : (rt = null, 0); rt__state.i++) {
        const rte: RangeTblEntry = rt.ptr_value;
        let rtename: Ptr = rte.eref.aliasname;
        i = (i + 1) >>> 0;
        if (!rte.inFromCl) {
          continue;
        }
        // A join RTE without an alias is not visible as a relation
        // name and needs to be skipped (otherwise it might hide a
        // base relation with the same name), except if it has a USING
        // alias, which *is* visible.
        //
        // Subquery and values RTEs without aliases are never visible
        // as relation names and must always be skipped.
        if (rte.alias === null) {
          if (rte.rtekind === RTE_JOIN) {
            if (rte.join_using_alias === null) {
              continue;
            }
            rtename = rte.join_using_alias.aliasname;
          } else if (rte.rtekind === RTE_SUBQUERY || rte.rtekind === RTE_VALUES) {
            continue;
          }
        }
        if (strcmp(rtename, thisrel.relname) === 0) {
          switch (rte.rtekind) {
            case RTE_RELATION:
              {
                let perminfo: RTEPermissionInfo = null;
                applyLockingClause(qry, i, lc.strength, lc.waitPolicy, pushedDown);
                perminfo = getRTEPermissionInfo(qry.rteperminfos, rte);
                perminfo.requiredPerms = perminfo.requiredPerms | 4n;
              }
              break;
            case RTE_SUBQUERY:
              applyLockingClause(qry, i, lc.strength, lc.waitPolicy, pushedDown);
              // see comment above
              transformLockingClause(pstate, rte.subquery, allrels, true);
              break;
            case RTE_JOIN:
              throw ereport(21, $c, 3612, 'transformLockingClause')(errcode(1088), errmsg("%s cannot be applied to a join", LCS_asString(lc.strength)), parser_errposition(pstate, thisrel.location));
              // translator: %s is a SQL row locking clause such as FOR UPDATE
              break;
            case RTE_FUNCTION:
              throw ereport(21, $c, 3621, 'transformLockingClause')(errcode(1088), errmsg("%s cannot be applied to a function", LCS_asString(lc.strength)), parser_errposition(pstate, thisrel.location));
              // translator: %s is a SQL row locking clause such as FOR UPDATE
              break;
            case RTE_TABLEFUNC:
              throw ereport(21, $c, 3630, 'transformLockingClause')(errcode(1088), errmsg("%s cannot be applied to a table function", LCS_asString(lc.strength)), parser_errposition(pstate, thisrel.location));
              // translator: %s is a SQL row locking clause such as FOR UPDATE
              break;
            case RTE_VALUES:
              throw ereport(21, $c, 3639, 'transformLockingClause')(errcode(1088), errmsg("%s cannot be applied to VALUES", LCS_asString(lc.strength)), parser_errposition(pstate, thisrel.location));
              // translator: %s is a SQL row locking clause such as FOR UPDATE
              break;
            case RTE_CTE:
              throw ereport(21, $c, 3648, 'transformLockingClause')(errcode(1088), errmsg("%s cannot be applied to a WITH query", LCS_asString(lc.strength)), parser_errposition(pstate, thisrel.location));
              // translator: %s is a SQL row locking clause such as FOR UPDATE
              break;
            case RTE_NAMEDTUPLESTORE:
              throw ereport(21, $c, 3657, 'transformLockingClause')(errcode(1088), errmsg("%s cannot be applied to a named tuplestore", LCS_asString(lc.strength)), parser_errposition(pstate, thisrel.location));
              // translator: %s is a SQL row locking clause such as FOR UPDATE
              break;
            // Shouldn't be possible to see RTE_RESULT here
            default:
              throw elog(21, $c, 3669, 'transformLockingClause')("unrecognized RTE type: %d", rte.rtekind | 0);
              break;
          }
          break;
          // out of foreach loop
        }
      }
      if (rt === null) {
        throw ereport(21, $c, 3677, 'transformLockingClause')(errcode(16908420), errmsg("relation \"%s\" in %s clause not found in FROM clause", thisrel.relname, LCS_asString(lc.strength)), parser_errposition(pstate, thisrel.location));
      }
      // translator: %s is a SQL row locking clause such as FOR UPDATE
    }
  }
}

/** Record locking info for a single rangetable item */
export function applyLockingClause(qry: Query, rtindex: Index, strength: LockClauseStrength, waitPolicy: LockWaitPolicy, pushedDown: boolean): void {
  let rc: RowMarkClause = null; // else caller error
  // If it's an explicit clause, make sure hasForUpdate gets set
  if (!pushedDown) {
    qry.hasForUpdate = true;
  }
  // Check for pre-existing entry for same rtindex
  if ((rc = get_parse_rowmark(qry, rtindex)) !== null) {
    // If the same RTE is specified with more than one locking strength,
    // use the strongest.  (Reasonable, since you can't take both a shared
    // and exclusive lock at the same time; it'll end up being exclusive
    // anyway.)
    //
    // Similarly, if the same RTE is specified with more than one lock
    // wait policy, consider that NOWAIT wins over SKIP LOCKED, which in
    // turn wins over waiting for the lock (the default).  This is a bit
    // more debatable but raising an error doesn't seem helpful. (Consider
    // for instance SELECT FOR UPDATE NOWAIT from a view that internally
    // contains a plain FOR UPDATE spec.)  Having NOWAIT win over SKIP
    // LOCKED is reasonable since the former throws an error in case of
    // coming across a locked tuple, which may be undesirable in some
    // cases but it seems better than silently returning inconsistent
    // results.
    //
    // And of course pushedDown becomes false if any clause is explicit.
    rc.strength = rc.strength > strength ? rc.strength : strength;
    rc.waitPolicy = rc.waitPolicy > waitPolicy ? rc.waitPolicy : waitPolicy;
    rc.pushedDown = (+rc.pushedDown & +pushedDown) !== 0;
    return;
  }
  // Make a new RowMarkClause
  rc = makeNode(RowMarkClause, T_RowMarkClause);
  rc.rti = rtindex;
  rc.strength = strength;
  rc.waitPolicy = waitPolicy;
  rc.pushedDown = pushedDown;
  qry.rowMarks = lappend(qry.rowMarks, rc);
}

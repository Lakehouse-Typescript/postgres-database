// parse_jsontable.c
//   parsing of JSON_TABLE
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/parser/parse_jsontable.c
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend, lappend_int, lappend_oid, list_make1_impl } from '../nodes/list.ts';
import { makeConst, makeJsonFormat, makeJsonTablePath, makeJsonValueExpr, makeStringConst } from '../nodes/makefuncs.ts';
import { exprCollation, exprType, exprTypmod } from '../nodes/nodeFuncs.ts';
import { makeString } from '../nodes/value.ts';
import { contain_vars_of_level } from '../optimizer/util/var.ts';
import { assign_expr_collations } from './parse_collate.ts';
import { transformExpr } from './parse_expr.ts';
import { parser_errposition } from './parse_node.ts';
import { addRangeTableEntryForTableFunc } from './parse_relation.ts';
import { typenameTypeIdAndMod } from './parse_type.ts';
import { escape_json } from '../utils/adt/json.ts';
import { jsonpath_in } from '../utils/adt/jsonpath.ts';
import { getBaseType, get_element_type, get_typtype } from '../utils/cache/lsyscache.ts';
import { errcode, errdetail, errmsg } from '../utils/error/elog.ts';
import { DirectFunctionCall1Coll } from '../utils/fmgr/fmgr.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { INT4OID, JSONBOID, JSONOID, JSONPATHOID, RECORDOID, TYPTYPE_COMPOSITE, TYPTYPE_DOMAIN } from '../../include/catalog/pg_type_d.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { T_CaseTestExpr, T_JsonFuncExpr, T_JsonOutput, T_JsonReturning, T_JsonTablePathScan, T_JsonTableSiblingJoin, T_List, T_TableFunc } from '../../include/nodes/nodes.ts';
import { JS_QUOTES_UNSPEC, JTC_EXISTS, JTC_FORMATTED, JTC_FOR_ORDINALITY, JTC_NESTED, JTC_REGULAR, JsonFuncExpr, JsonOutput } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell } from '../../include/nodes/pg_list.inline.ts';
import { CaseTestExpr, JSON_BEHAVIOR_EMPTY, JSON_BEHAVIOR_EMPTY_ARRAY, JSON_BEHAVIOR_ERROR, JSON_EXISTS_OP, JSON_QUERY_OP, JSON_TABLE_OP, JSON_VALUE_OP, JSW_UNSPEC, JS_ENC_DEFAULT, JS_FORMAT_DEFAULT, JsonReturning, JsonTablePathScan, JsonTableSiblingJoin, TFT_JSON_TABLE, TableFunc } from '../../include/nodes/primnodes.ts';
import { EXPR_KIND_FROM_FUNCTION } from '../../include/parser/parse_node.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { $, Layout, Ptr, Struct, elemAt, makeNode, newBytes } from '../../runtime/c.ts';
import { CStringGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { A_Const, JsonTable, JsonTableColumn, JsonTablePathSpec } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Const, Expr, JsonExpr, JsonTablePlan } from '../../include/nodes/primnodes.ts';
import type { ParseNamespaceItem, ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/** Context for transformJsonTableColumns() */
export class JsonTableParseContext extends Struct {
  pstate: ParseState = null;
  jt: JsonTable = null;
  tf: TableFunc = null;
  /** list of all path and columns names */
  pathNames: List = null;
  /** path name id counter */
  pathNameId: number = 0;
  $copy(s: any): void { this.pstate = s.pstate; this.jt = s.jt; this.tf = s.tf; this.pathNames = s.pathNames; this.pathNameId = s.pathNameId; }
  $clear(): void { this.pstate = null; this.jt = null; this.tf = null; this.pathNames = null; this.pathNameId = 0; }
  static at(p: JsonTableParseContext, i: number): JsonTableParseContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["pstate", 0, "ptr", 0], ["jt", 8, "ptr", 0], ["tf", 16, "ptr", 0], ["pathNames", 24, "ptr", 0], ["pathNameId", 32, "i32", 0]];
}

/** For error reports. */
const $c = 'parse_jsontable.c';

// Context for transformJsonTableColumns()

// list of all path and columns names

// path name id counter

/**
 * transformJsonTable -
 *     Transform a raw JsonTable into TableFunc
 *
 * Mainly, this transforms the JSON_TABLE() document-generating expression
 * (jt->context_item) and the column-generating expressions (jt->columns) to
 * populate TableFunc.docexpr and TableFunc.colvalexprs, respectively. Also,
 * the PASSING values (jt->passing) are transformed and added into
 * TableFunc.passingvalexprs.
 */
export function transformJsonTable(pstate: ParseState, jt: JsonTable): ParseNamespaceItem {
  let tf: TableFunc = null;
  let jfe: JsonFuncExpr = null;
  let je: JsonExpr = null;
  const rootPathSpec: JsonTablePathSpec = jt.pathspec;
  let is_lateral: boolean = false;
  const cxt = new JsonTableParseContext();
  cxt.pstate = pstate;
  if (jt.on_error !== null && jt.on_error.btype !== JSON_BEHAVIOR_ERROR && jt.on_error.btype !== JSON_BEHAVIOR_EMPTY && jt.on_error.btype !== JSON_BEHAVIOR_EMPTY_ARRAY) {
    throw ereport(21, $c, 90, 'transformJsonTable')(errcode(16801924), errmsg("invalid %s behavior", "ON ERROR"), errdetail("Only EMPTY [ ARRAY ] or ERROR is allowed in the top-level ON ERROR clause."), parser_errposition(pstate, jt.on_error.location));
  }
  cxt.pathNameId = 0;
  if (rootPathSpec.name === null) {
    rootPathSpec.name = generateJsonTablePathName(cxt);
  }
  cxt.pathNames = list_make1_impl(T_List, list_make_ptr_cell(rootPathSpec.name));
  CheckDuplicateColumnOrPathNames(cxt, jt.columns);
  // We make lateral_only names of this level visible, whether or not the
  // RangeTableFunc is explicitly marked LATERAL.  This is needed for SQL
  // spec compliance and seems useful on convenience grounds for all
  // functions in FROM.
  //
  // (LATERAL can't nest within a single pstate level, so we don't need
  // save/restore logic here.)
  pstate.p_lateral_active = true;
  tf = makeNode(TableFunc, T_TableFunc);
  tf.functype = TFT_JSON_TABLE;
  // Transform JsonFuncExpr representing the top JSON_TABLE context_item and
  // pathspec into a dummy JSON_TABLE_OP JsonExpr.
  //
  // The raw PASSING arguments are transformed here and again for each
  // column that has a path (see transformJsonTableColumn()).  Since
  // transformExpr() modifies some raw nodes in place, such as replacing a
  // SubLink's subselect with its Query, each transformation must be given
  // its own copy, so that jt->passing stays untouched.
  jfe = makeNode(JsonFuncExpr, T_JsonFuncExpr);
  jfe.op = JSON_TABLE_OP;
  jfe.context_item = jt.context_item;
  jfe.pathspec = rootPathSpec.string;
  jfe.passing = copyObjectImpl(jt.passing);
  jfe.on_empty = null;
  jfe.on_error = jt.on_error;
  jfe.location = jt.location;
  tf.docexpr = transformExpr(pstate, jfe as any as Node, EXPR_KIND_FROM_FUNCTION);
  // Assign collations now, because assign_query_collations() doesn't look
  // into the range table.  This must happen before the PASSING arguments
  // are copied into tf->passingvalexprs below, so that the copies carry the
  // collations too.
  assign_expr_collations(pstate, tf.docexpr);
  // Create a JsonTablePlan that will generate row pattern that becomes
  // source data for JSON path expressions in jt->columns.  This also adds
  // the columns' transformed JsonExpr nodes into tf->colvalexprs.
  cxt.jt = jt;
  cxt.tf = tf;
  tf.plan = transformJsonTableColumns(cxt, jt.columns, jt.passing, rootPathSpec) as any as Node;
  // Copy the transformed PASSING arguments into the TableFunc node, because
  // they are evaluated separately from the JsonExpr that we just put in
  // TableFunc.docexpr.  JsonExpr.passing_values is still kept around for
  // get_json_table().
  je = tf.docexpr as any as JsonExpr;
  tf.passingvalexprs = copyObjectImpl(je.passing_values);
  tf.ordinalitycol = -1; // undefine ordinality column number
  tf.location = jt.location;
  pstate.p_lateral_active = false;
  // Mark the RTE as LATERAL if the user said LATERAL explicitly, or if
  // there are any lateral cross-references in it.
  is_lateral = jt.lateral || contain_vars_of_level(tf as any as Node, 0);
  return addRangeTableEntryForTableFunc(pstate, tf, jt.alias, is_lateral, true);
}

/**
 * Check if a column / path name is duplicated in the given shared list of
 * names.
 */
export function CheckDuplicateColumnOrPathNames(cxt: JsonTableParseContext, columns: List): void {
  let lc1: ListCell = null;
  for (let lc1__state = { l: columns, i: 0 } as ForEachState; lc1__state.l !== null && lc1__state.i < lc1__state.l.length ? (lc1 = ListCell.at(lc1__state.l.elements, lc1__state.i), 1) : (lc1 = null, 0); lc1__state.i++) {
    const jtc: JsonTableColumn = lc1.ptr_value;
    if (jtc.coltype === JTC_NESTED) {
      if (jtc.pathspec.name) {
        if (LookupPathOrColumnName(cxt, jtc.pathspec.name)) {
          throw ereport(21, $c, 199, 'CheckDuplicateColumnOrPathNames')(errcode(33845380), errmsg("duplicate JSON_TABLE column or path name: %s", jtc.pathspec.name), parser_errposition(cxt.pstate, jtc.pathspec.name_location));
        }
        cxt.pathNames = lappend(cxt.pathNames, jtc.pathspec.name);
      }
      CheckDuplicateColumnOrPathNames(cxt, jtc.columns);
    } else {
      if (LookupPathOrColumnName(cxt, jtc.name)) {
        throw ereport(21, $c, 213, 'CheckDuplicateColumnOrPathNames')(errcode(33845380), errmsg("duplicate JSON_TABLE column or path name: %s", jtc.name), parser_errposition(cxt.pstate, jtc.location));
      }
      cxt.pathNames = lappend(cxt.pathNames, jtc.name);
    }
  }
}

/**
 * Lookup a column/path name in the given name list, returning true if already
 * there.
 */
export function LookupPathOrColumnName(cxt: JsonTableParseContext, name: Ptr): boolean {
  let lc: ListCell = null;
  for (let lc__state = { l: cxt.pathNames, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    if (strcmp(name, lc.ptr_value) === 0) {
      return true;
    }
  }
  return false;
}

/** Generate a new unique JSON_TABLE path name. */
export function generateJsonTablePathName(cxt: JsonTableParseContext): Ptr {
  const namebuf = newBytes(32);
  let name: Ptr = namebuf;
  pg_snprintf(namebuf, 32, "json_table_path_%d", cxt.pathNameId++);
  name = pstrdup(name);
  cxt.pathNames = lappend(cxt.pathNames, name);
  return name;
}

/**
 * Create a JsonTablePlan that will supply the source row for 'columns'
 * using 'pathspec' and append the columns' transformed JsonExpr nodes and
 * their type/collation information to cxt->tf.
 */
export function transformJsonTableColumns(cxt: JsonTableParseContext, columns: List, passingArgs: List, pathspec: JsonTablePathSpec): JsonTablePlan {
  const pstate: ParseState = cxt.pstate;
  const jt: JsonTable = cxt.jt;
  const tf: TableFunc = cxt.tf;
  let col: ListCell = null;
  let ordinality_found: boolean = false;
  const errorOnError: boolean = jt.on_error !== null && jt.on_error.btype === JSON_BEHAVIOR_ERROR;
  const contextItemTypid: Oid = exprType(tf.docexpr);
  let colMin: number = 0;
  let colMax: number = 0;
  let childplan: JsonTablePlan = null;
  // Start of column range
  colMin = list_length(tf.colvalexprs);
  for (let col__state = { l: columns, i: 0 } as ForEachState; col__state.l !== null && col__state.i < col__state.l.length ? (col = ListCell.at(col__state.l.elements, col__state.i), 1) : (col = null, 0); col__state.i++) {
    const rawc: JsonTableColumn = col.ptr_value;
    const typid = [0];
    const typmod = [0];
    let typcoll: Oid = InvalidOid;
    let colexpr: Node = null;
    if (rawc.coltype !== JTC_NESTED) {
      tf.colnames = lappend(tf.colnames, makeString(pstrdup(rawc.name)));
    }
    // Determine the type and typmod for the new column. FOR ORDINALITY
    // columns are INTEGER by standard; the others are user-specified.
    switch (rawc.coltype) {
      case JTC_FOR_ORDINALITY:
        if (ordinality_found) {
          throw ereport(21, $c, 305, 'transformJsonTableColumns')(errcode(16801924), errmsg("only one FOR ORDINALITY column is allowed"), parser_errposition(pstate, rawc.location));
        }
        ordinality_found = true;
        colexpr = null;
        typid[0] = INT4OID;
        typmod[0] = -1;
        break;
      case JTC_REGULAR:
        typenameTypeIdAndMod(pstate, rawc.typeName, typid, typmod);
        // Use JTC_FORMATTED so as to use JSON_QUERY for this column
        // if the specified type is one that's better handled using
        // JSON_QUERY() or if non-default WRAPPER or QUOTES behavior
        // is specified.
        if (isCompositeType(typid[0]) || rawc.quotes !== JS_QUOTES_UNSPEC || rawc.wrapper !== JSW_UNSPEC) {
          rawc.coltype = JTC_FORMATTED;
        }
      case JTC_FORMATTED:
      case JTC_EXISTS:
        {
          let jfe: JsonFuncExpr = null;
          const param: CaseTestExpr = makeNode(CaseTestExpr, T_CaseTestExpr);
          param.collation = InvalidOid;
          param.typeId = contextItemTypid;
          param.typeMod = -1;
          jfe = transformJsonTableColumn(rawc, param as any as Node, passingArgs);
          colexpr = transformExpr(pstate, jfe as any as Node, EXPR_KIND_FROM_FUNCTION);
          assign_expr_collations(pstate, colexpr);
          typid[0] = exprType(colexpr);
          typmod[0] = exprTypmod(colexpr);
          typcoll = exprCollation(colexpr);
          break;
        }
      case JTC_NESTED:
        continue;
      default:
        throw elog(21, $c, 357, 'transformJsonTableColumns')("unknown JSON_TABLE column type: %d", rawc.coltype | 0);
        break;
    }
    tf.coltypes = lappend_oid(tf.coltypes, typid[0]);
    tf.coltypmods = lappend_int(tf.coltypmods, typmod[0]);
    tf.colcollations = lappend_oid(tf.colcollations, typcoll);
    tf.colvalexprs = lappend(tf.colvalexprs, colexpr);
  }
  // End of column range.
  if (list_length(tf.colvalexprs) === colMin) {
    // No columns in this Scan beside the nested ones.
    colMax = colMin = -1;
  } else {
    colMax = list_length(tf.colvalexprs) - 1;
  }
  // Recursively transform nested columns
  childplan = transformJsonTableNestedColumns(cxt, passingArgs, columns);
  // Create a "parent" scan responsible for all columns handled above.
  return makeJsonTablePathScan(pathspec, errorOnError, colMin, colMax, childplan);
}

/**
 * Check if the type is "composite" for the purpose of checking whether to use
 * JSON_VALUE() or JSON_QUERY() for a given JsonTableColumn.
 */
export function isCompositeType(typid: Oid): boolean {
  const typtype: number = get_typtype(typid);
  return typid === JSONOID || typid === JSONBOID || typid === RECORDOID || get_element_type(typid) !== 0 || typtype === TYPTYPE_COMPOSITE || typtype === TYPTYPE_DOMAIN && isCompositeType(getBaseType(typid));
  // domain over one of the above?
}

/**
 * Transform JSON_TABLE column definition into a JsonFuncExpr
 * This turns:
 *   - regular column into JSON_VALUE()
 *   - FORMAT JSON column into JSON_QUERY()
 *   - EXISTS column into JSON_EXISTS()
 */
export function transformJsonTableColumn(jtc: JsonTableColumn, contextItemExpr: Node, passingArgs: List): JsonFuncExpr {
  let pathspec: Node = null;
  const jfexpr: JsonFuncExpr = makeNode(JsonFuncExpr, T_JsonFuncExpr);
  if (jtc.coltype === JTC_REGULAR) {
    jfexpr.op = JSON_VALUE_OP;
  } else if (jtc.coltype === JTC_EXISTS) {
    jfexpr.op = JSON_EXISTS_OP;
  } else {
    jfexpr.op = JSON_QUERY_OP;
  }
  // Pass the column name so any runtime JsonExpr errors can print it.
  jfexpr.column_name = pstrdup(jtc.name);
  jfexpr.context_item = makeJsonValueExpr(contextItemExpr as any as Expr, null, makeJsonFormat(JS_FORMAT_DEFAULT, JS_ENC_DEFAULT, -1));
  if (jtc.pathspec) {
    pathspec = jtc.pathspec.string;
  } else {
    // Construct default path as '$."column_name"'
    const path = new StringInfoData();
    initStringInfo(path);
    appendStringInfoString(path, $("$."));
    escape_json(path, jtc.name);
    pathspec = makeStringConst(path.data, -1);
  }
  jfexpr.pathspec = pathspec;
  // Each column gets its own copy; see transformJsonTable().
  jfexpr.passing = copyObjectImpl(passingArgs);
  jfexpr.output = makeNode(JsonOutput, T_JsonOutput);
  jfexpr.output.typeName = jtc.typeName;
  jfexpr.output.returning = makeNode(JsonReturning, T_JsonReturning);
  jfexpr.output.returning.format = jtc.format;
  jfexpr.on_empty = jtc.on_empty;
  jfexpr.on_error = jtc.on_error;
  jfexpr.quotes = jtc.quotes;
  jfexpr.wrapper = jtc.wrapper;
  jfexpr.location = jtc.location;
  return jfexpr;
}

/**
 * Recursively transform nested columns and create child plan(s) that will be
 * used to evaluate their row patterns.
 */
export function transformJsonTableNestedColumns(cxt: JsonTableParseContext, passingArgs: List, columns: List): JsonTablePlan {
  let plan: JsonTablePlan = null;
  let lc: ListCell = null;
  // If there are multiple NESTED COLUMNS clauses in 'columns', their
  // respective plans will be combined using a "sibling join" plan, which
  // effectively does a UNION of the sets of rows coming from each nested
  // plan.
  for (let lc__state = { l: columns, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const jtc: JsonTableColumn = lc.ptr_value;
    let nested: JsonTablePlan = null;
    if (jtc.coltype !== JTC_NESTED) {
      continue;
    }
    if (jtc.pathspec.name === null) {
      jtc.pathspec.name = generateJsonTablePathName(cxt);
    }
    nested = transformJsonTableColumns(cxt, jtc.columns, passingArgs, jtc.pathspec);
    if (plan) {
      plan = makeJsonTableSiblingJoin(plan, nested);
    } else {
      plan = nested;
    }
  }
  return plan;
}

/**
 * Create a JsonTablePlan for given path and ON ERROR behavior.
 *
 * colMin and colMin give the range of columns computed by this scan in the
 * global flat list of column expressions that will be passed to the
 * JSON_TABLE's TableFunc.  Both are -1 when all of columns are nested and
 * thus computed by 'childplan'.
 */
export function makeJsonTablePathScan(pathspec: JsonTablePathSpec, errorOnError: boolean, colMin: number, colMax: number, childplan: JsonTablePlan): JsonTablePlan {
  const scan: JsonTablePathScan = makeNode(JsonTablePathScan, T_JsonTablePathScan);
  let pathstring: Ptr = null;
  let value: Const = null;
  pathstring = (pathspec.string as any as A_Const).val.sval;
  value = makeConst(JSONPATHOID, -1, InvalidOid, -1, DirectFunctionCall1Coll(jsonpath_in, 0, CStringGetDatum(pathstring)), false, false);
  scan.type = T_JsonTablePathScan;
  scan.path = makeJsonTablePath(value, pathspec.name);
  scan.errorOnError = errorOnError;
  scan.child = childplan;
  scan.colMin = colMin;
  scan.colMax = colMax;
  return scan;
}

/**
 * Create a JsonTablePlan that will perform a join of the rows coming from
 * 'lplan' and 'rplan'.
 *
 * The default way of "joining" the rows is to perform a UNION between the
 * sets of rows from 'lplan' and 'rplan'.
 */
export function makeJsonTableSiblingJoin(lplan: JsonTablePlan, rplan: JsonTablePlan): JsonTablePlan {
  const join: JsonTableSiblingJoin = makeNode(JsonTableSiblingJoin, T_JsonTableSiblingJoin);
  join.type = T_JsonTableSiblingJoin;
  join.lplan = lplan;
  join.rplan = rplan;
  return join;
}

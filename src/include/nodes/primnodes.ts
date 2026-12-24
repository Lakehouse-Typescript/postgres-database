import { Datum, Layout, Ptr, Struct, bare, elemAt, fieldBox } from '../../runtime/c.ts';
import type { AttrNumber } from '../access/attnum.ts';
import type { CompareType } from '../access/cmptype.ts';
import type { Index } from '../c.ts';
import type { Bitmapset } from './bitmapset.ts';
import type { LockClauseStrength } from './lockoptions.ts';
import type { AggSplit, CmdType, Cost, JoinType, Node, NodeTag, OnConflictAction, ParseLoc } from './nodes.ts';
import type { Query } from './parsenodes.ts';
import type { List } from './pg_list.ts';
import type { Oid } from '../postgres_ext.ts';
import type { Arr } from '../../runtime/c.ts';

export const PRS2_OLD_VARNO = 1;
export const PRS2_NEW_VARNO = 2;
export const INNER_VAR = -1;
export const OUTER_VAR = -2;
export const INDEX_VAR = -3;
export const IGNORE_NULLS = 3;
export const PARSER_IGNORE_NULLS = 1;
export const NO_NULLTREATMENT = 0;
export const INVALID_VAR = -5;
export const ROWID_VAR = -4;
export const PARSER_RESPECT_NULLS = 2;

/**
 * Param
 *
 *   paramkind specifies the kind of parameter. The possible values
 *   for this field are:
 *
 *   PARAM_EXTERN:  The parameter value is supplied from outside the plan.
 *       Such parameters are numbered from 1 to n.
 *
 *   PARAM_EXEC:  The parameter is an internal executor parameter, used
 *       for passing values into and out of sub-queries or from
 *       nestloop joins to their inner scans.
 *       For historical reasons, such parameters are numbered from 0.
 *       These numbers are independent of PARAM_EXTERN numbers.
 *
 *   PARAM_SUBLINK:  The parameter represents an output column of a SubLink
 *       node's sub-select.  The column number is contained in the
 *       `paramid' field.  (This type of Param is converted to
 *       PARAM_EXEC during planning.)
 *
 *   PARAM_MULTIEXPR:  Like PARAM_SUBLINK, the parameter represents an
 *       output column of a SubLink node's sub-select, but here, the
 *       SubLink is always a MULTIEXPR SubLink.  The high-order 16 bits
 *       of the `paramid' field contain the SubLink's subLinkId, and
 *       the low-order 16 bits contain the column number.  (This type
 *       of Param is also converted to PARAM_EXEC during planning.)
 */

export const PARAM_EXTERN: number = 0;
export const PARAM_EXEC: number = 1;
export const PARAM_SUBLINK: number = 2;
export const PARAM_MULTIEXPR: number = 3;

/** Returning behavior for Vars in RETURNING list */

export const VAR_RETURNING_DEFAULT: number = 0;
export const VAR_RETURNING_OLD: number = 1;
export const VAR_RETURNING_NEW: number = 2;
export const OVERRIDING_NOT_SET: number = 0;
export const OVERRIDING_USER_VALUE: number = 1;
export const OVERRIDING_SYSTEM_VALUE: number = 2;
export const TFT_XMLTABLE: number = 0;
export const TFT_JSON_TABLE: number = 1;

/** What to do at commit time for temporary relations */

export const ONCOMMIT_NOOP: number = 0;
export const ONCOMMIT_PRESERVE_ROWS: number = 1;
export const ONCOMMIT_DELETE_ROWS: number = 2;
export const ONCOMMIT_DROP: number = 3;

/**
 * CoercionForm - how to display a FuncExpr or related node
 *
 * "Coercion" is a bit of a misnomer, since this value records other
 * special syntaxes besides casts, but for now we'll keep this naming.
 *
 * NB: equal() ignores CoercionForm fields, therefore this *must* not carry
 * any semantically significant information.  We need that behavior so that
 * the planner will consider equivalent implicit and explicit casts to be
 * equivalent.  In cases where those actually behave differently, the coercion
 * function's arguments will be different.
 */

export const COERCE_EXPLICIT_CALL: number = 0;
export const COERCE_EXPLICIT_CAST: number = 1;
export const COERCE_IMPLICIT_CAST: number = 2;
export const COERCE_SQL_SYNTAX: number = 3;

/**
 * CoercionContext - distinguishes the allowed set of type casts
 *
 * NB: ordering of the alternatives is significant; later (larger) values
 * allow more casts than earlier ones.
 */

export const COERCION_IMPLICIT: number = 0;
export const COERCION_ASSIGNMENT: number = 1;
export const COERCION_PLPGSQL: number = 2;
export const COERCION_EXPLICIT: number = 3;

/**
 * BoolExpr - expression node for the basic Boolean operators AND, OR, NOT
 *
 * Notice the arguments are given as a List.  For NOT, of course the list
 * must always have exactly one element.  For AND and OR, there can be two
 * or more arguments.
 */

export const AND_EXPR: number = 0;
export const OR_EXPR: number = 1;
export const NOT_EXPR: number = 2;
export const MERGE_WHEN_MATCHED: number = 0;
export const MERGE_WHEN_NOT_MATCHED_BY_SOURCE: number = 1;
export const MERGE_WHEN_NOT_MATCHED_BY_TARGET: number = 2;

/**
 * SubLink
 *
 * A SubLink represents a subselect appearing in an expression, and in some
 * cases also the combining operator(s) just above it.  The subLinkType
 * indicates the form of the expression represented:
 * EXISTS_SUBLINK    EXISTS(SELECT ...)
 * ALL_SUBLINK      (lefthand) op ALL (SELECT ...)
 * ANY_SUBLINK      (lefthand) op ANY (SELECT ...)
 * ROWCOMPARE_SUBLINK  (lefthand) op (SELECT ...)
 * EXPR_SUBLINK    (SELECT with single targetlist item ...)
 * MULTIEXPR_SUBLINK  (SELECT with multiple targetlist items ...)
 * ARRAY_SUBLINK    ARRAY(SELECT with single targetlist item ...)
 * CTE_SUBLINK      WITH query (never actually part of an expression)
 * For ALL, ANY, and ROWCOMPARE, the lefthand is a list of expressions of the
 * same length as the subselect's targetlist.  ROWCOMPARE will *always* have
 * a list with more than one entry; if the subselect has just one target
 * then the parser will create an EXPR_SUBLINK instead (and any operator
 * above the subselect will be represented separately).
 * ROWCOMPARE, EXPR, and MULTIEXPR require the subselect to deliver at most
 * one row (if it returns no rows, the result is NULL).
 * ALL, ANY, and ROWCOMPARE require the combining operators to deliver boolean
 * results.  ALL and ANY combine the per-row results using AND and OR
 * semantics respectively.
 * ARRAY requires just one target column, and creates an array of the target
 * column's type using any number of rows resulting from the subselect.
 *
 * SubLink is classed as an Expr node, but it is not actually executable;
 * it must be replaced in the expression tree by a SubPlan node during
 * planning.
 *
 * NOTE: in the raw output of gram.y, testexpr contains just the raw form
 * of the lefthand expression (if any), and operName is the String name of
 * the combining operator.  Also, subselect is a raw parsetree.  During parse
 * analysis, the parser transforms testexpr into a complete boolean expression
 * that compares the lefthand value(s) to PARAM_SUBLINK nodes representing the
 * output columns of the subselect.  And subselect is transformed to a Query.
 * This is the representation seen in saved rules and in the rewriter.
 *
 * In EXISTS, EXPR, MULTIEXPR, and ARRAY SubLinks, testexpr and operName
 * are unused and are always null.
 *
 * subLinkId is currently used only for MULTIEXPR SubLinks, and is zero in
 * other SubLinks.  This number identifies different multiple-assignment
 * subqueries within an UPDATE statement's SET list.  It is unique only
 * within a particular targetlist.  The output column(s) of the MULTIEXPR
 * are referenced by PARAM_MULTIEXPR Params appearing elsewhere in the tlist.
 *
 * The CTE_SUBLINK case never occurs in actual SubLink nodes, but it is used
 * in SubPlans generated for WITH subqueries.
 */

export const EXISTS_SUBLINK: number = 0;
export const ALL_SUBLINK: number = 1;
export const ANY_SUBLINK: number = 2;
export const ROWCOMPARE_SUBLINK: number = 3;
export const EXPR_SUBLINK: number = 4;
export const MULTIEXPR_SUBLINK: number = 5;
export const ARRAY_SUBLINK: number = 6;
export const CTE_SUBLINK: number = 7;
export const IS_NULL: number = 0;
export const IS_NOT_NULL: number = 1;

/** MinMaxExpr - a GREATEST or LEAST function */

export const IS_GREATEST: number = 0;
export const IS_LEAST: number = 1;
export const JSCTOR_JSON_OBJECT: number = 1;
export const JSCTOR_JSON_ARRAY: number = 2;
export const JSCTOR_JSON_ARRAY_QUERY: number = 3;
export const JSCTOR_JSON_OBJECTAGG: number = 4;
export const JSCTOR_JSON_ARRAYAGG: number = 5;
export const JSCTOR_JSON_PARSE: number = 6;
export const JSCTOR_JSON_SCALAR: number = 7;
export const JSCTOR_JSON_SERIALIZE: number = 8;

/**
 * JsonFormatType -
 *   enumeration of JSON formats used in JSON FORMAT clause
 */

export const JS_FORMAT_DEFAULT: number = 0;
export const JS_FORMAT_JSON: number = 1;
export const JS_FORMAT_JSONB: number = 2;

/**
 * JsonExprOp -
 *   enumeration of SQL/JSON query function types
 */

export const JSON_EXISTS_OP: number = 0;
export const JSON_QUERY_OP: number = 1;
export const JSON_VALUE_OP: number = 2;
export const JSON_TABLE_OP: number = 3;
export const IS_TRUE: number = 0;
export const IS_NOT_TRUE: number = 1;
export const IS_FALSE: number = 2;
export const IS_NOT_FALSE: number = 3;
export const IS_UNKNOWN: number = 4;
export const IS_NOT_UNKNOWN: number = 5;

/**
 * JsonBehaviorType -
 *   enumeration of behavior types used in SQL/JSON ON ERROR/EMPTY clauses
 *
 *     If enum members are reordered, get_json_behavior() from ruleutils.c
 *     must be updated accordingly.
 */

export const JSON_BEHAVIOR_NULL: number = 0;
export const JSON_BEHAVIOR_ERROR: number = 1;
export const JSON_BEHAVIOR_EMPTY: number = 2;
export const JSON_BEHAVIOR_TRUE: number = 3;
export const JSON_BEHAVIOR_FALSE: number = 4;
export const JSON_BEHAVIOR_UNKNOWN: number = 5;
export const JSON_BEHAVIOR_EMPTY_ARRAY: number = 6;
export const JSON_BEHAVIOR_EMPTY_OBJECT: number = 7;
export const JSON_BEHAVIOR_DEFAULT: number = 8;

/**
 * SQLValueFunction - parameterless functions with special grammar productions
 *
 * The SQL standard categorizes some of these as <datetime value function>
 * and others as <general value specification>.  We call 'em SQLValueFunctions
 * for lack of a better term.  We store type and typmod of the result so that
 * some code doesn't need to know each function individually, and because
 * we would need to store typmod anyway for some of the datetime functions.
 * Note that currently, all variants return non-collating datatypes, so we do
 * not need a collation field; also, all these functions are stable.
 */

export const SVFOP_CURRENT_DATE: number = 0;
export const SVFOP_CURRENT_TIME: number = 1;
export const SVFOP_CURRENT_TIME_N: number = 2;
export const SVFOP_CURRENT_TIMESTAMP: number = 3;
export const SVFOP_CURRENT_TIMESTAMP_N: number = 4;
export const SVFOP_LOCALTIME: number = 5;
export const SVFOP_LOCALTIME_N: number = 6;
export const SVFOP_LOCALTIMESTAMP: number = 7;
export const SVFOP_LOCALTIMESTAMP_N: number = 8;
export const SVFOP_CURRENT_ROLE: number = 9;
export const SVFOP_CURRENT_USER: number = 10;
export const SVFOP_USER: number = 11;
export const SVFOP_SESSION_USER: number = 12;
export const SVFOP_CURRENT_CATALOG: number = 13;
export const SVFOP_CURRENT_SCHEMA: number = 14;

/**
 * XmlExpr - various SQL/XML functions requiring special grammar productions
 *
 * 'name' carries the "NAME foo" argument (already XML-escaped).
 * 'named_args' and 'arg_names' represent an xml_attribute list.
 * 'args' carries all other arguments.
 *
 * Note: result type/typmod/collation are not stored, but can be deduced
 * from the XmlExprOp.  The type/typmod fields are just used for display
 * purposes, and are NOT necessarily the true result type of the node.
 */

export const IS_XMLCONCAT: number = 0;
export const IS_XMLELEMENT: number = 1;
export const IS_XMLFOREST: number = 2;
export const IS_XMLPARSE: number = 3;
export const IS_XMLPI: number = 4;
export const IS_XMLROOT: number = 5;
export const IS_XMLSERIALIZE: number = 6;
export const IS_DOCUMENT: number = 7;
export const XMLOPTION_DOCUMENT: number = 0;
export const XMLOPTION_CONTENT: number = 1;

/**
 * JsonEncoding -
 *   representation of JSON ENCODING clause
 */

export const JS_ENC_DEFAULT: number = 0;
export const JS_ENC_UTF8: number = 1;
export const JS_ENC_UTF16: number = 2;
export const JS_ENC_UTF32: number = 3;

/**
 * JsonValueType -
 *   representation of JSON item type in IS JSON predicate
 */

export const JS_TYPE_ANY: number = 0;
export const JS_TYPE_OBJECT: number = 1;
export const JS_TYPE_ARRAY: number = 2;
export const JS_TYPE_SCALAR: number = 3;

/**
 * JsonWrapper -
 *   representation of WRAPPER clause for JSON_QUERY()
 */

export const JSW_UNSPEC: number = 0;
export const JSW_NONE: number = 1;
export const JSW_CONDITIONAL: number = 2;
export const JSW_UNCONDITIONAL: number = 3;
export type ParamKind = number;
export type VarReturningType = number;
export type OverridingKind = number;
export type TableFuncType = number;
export type OnCommitAction = number;
export type CoercionForm = number;
export type CoercionContext = number;
export type BoolExprType = number;
export type MergeMatchKind = number;
export type SubLinkType = number;
export type NullTestType = number;
export type MinMaxOp = number;
export type JsonConstructorType = number;
export type JsonFormatType = number;
export type JsonExprOp = number;
export type BoolTestType = number;
export type JsonBehaviorType = number;
export type SQLValueFunctionOp = number;
export type XmlExprOp = number;
export type XmlOptionType = number;
export type JsonEncoding = number;
export type JsonValueType = number;
export type JsonWrapper = number;

/**
 * Alias -
 *   specifies an alias for a range variable; the alias might also
 *   specify renaming of columns within the table.
 *
 * Note: colnames is a list of String nodes.  In Alias structs
 * associated with RTEs, there may be entries corresponding to dropped
 * columns; these are normally empty strings ("").  See parsenodes.h for info.
 */
export class Alias extends Struct {
  type$v: NodeTag = 0;
  type$p: Arr<NodeTag> = null;
  get type(): NodeTag { const p = this.type$p; return p === null ? this.type$v : p[0]; }
  set type(v: NodeTag) { const p = this.type$p; if (p === null) this.type$v = v; else p[0] = v; }
  get type$(): Arr<NodeTag> { return (this.type$p ??= fieldBox(this.type$v, "e32")); }
  /** aliased rel name (never qualified) */
  aliasname: Ptr = null;
  /** optional list of column aliases */
  colnames: List = null;
  $copy(s: any): void { this.type = s.type; this.aliasname = s.aliasname; this.colnames = s.colnames; }
  $clear(): void { this.type = 0; this.aliasname = null; this.colnames = null; }
  static at(p: Alias, i: number): Alias { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["aliasname", 8, "ptr", 0], ["colnames", 16, "ptr", 0]];
}

/**
 * RangeVar - range variable, used in FROM clauses
 *
 * Also used to represent table names in utility statements; there, the alias
 * field is not used, and inh tells whether to apply the operation
 * recursively to child tables.  In some contexts it is also useful to carry
 * a TEMP table indication here.
 */
export class RangeVar extends Struct {
  type: NodeTag = 0;
  catalogname: Ptr = null;
  schemaname: Ptr = null;
  relname: Ptr = null;
  inh$v: boolean = false;
  inh$p: Arr<boolean> = null;
  get inh(): boolean { const p = this.inh$p; return p === null ? this.inh$v : p[0]; }
  set inh(v: boolean) { const p = this.inh$p; if (p === null) this.inh$v = v; else p[0] = v; }
  get inh$(): Arr<boolean> { return (this.inh$p ??= fieldBox(this.inh$v, "bool")); }
  relpersistence: number = 0;
  alias: Alias = null;
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.catalogname = s.catalogname; this.schemaname = s.schemaname; this.relname = s.relname; this.inh = s.inh; this.relpersistence = s.relpersistence; this.alias = s.alias; this.location = s.location; }
  $clear(): void { this.type = 0; this.catalogname = null; this.schemaname = null; this.relname = null; this.inh = false; this.relpersistence = 0; this.alias = null; this.location = 0; }
  static at(p: RangeVar, i: number): RangeVar { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["catalogname", 8, "ptr", 0], ["schemaname", 16, "ptr", 0], ["relname", 24, "ptr", 0], ["inh", 32, "bool", 0], ["relpersistence", 33, "i8", 0], ["alias", 40, "ptr", 0], ["location", 48, "i32", 0]];
}

/**
 * TableFunc - node for a table function, such as XMLTABLE and JSON_TABLE.
 *
 * Entries in the ns_names list are either String nodes containing
 * literal namespace names, or NULL pointers to represent DEFAULT.
 */
export class TableFunc extends Struct {
  type: NodeTag = 0;
  functype$v: TableFuncType = 0;
  functype$p: Arr<TableFuncType> = null;
  get functype(): TableFuncType { const p = this.functype$p; return p === null ? this.functype$v : p[0]; }
  set functype(v: TableFuncType) { const p = this.functype$p; if (p === null) this.functype$v = v; else p[0] = v; }
  get functype$(): Arr<TableFuncType> { return (this.functype$p ??= fieldBox(this.functype$v, "e32")); }
  ns_uris: List = null;
  ns_names: List = null;
  docexpr: Node = null;
  rowexpr: Node = null;
  colnames: List = null;
  coltypes: List = null;
  coltypmods: List = null;
  colcollations: List = null;
  colexprs: List = null;
  coldefexprs: List = null;
  colvalexprs: List = null;
  passingvalexprs: List = null;
  notnulls: Bitmapset = null;
  plan: Node = null;
  ordinalitycol: number = 0;
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.functype = s.functype; this.ns_uris = s.ns_uris; this.ns_names = s.ns_names; this.docexpr = s.docexpr; this.rowexpr = s.rowexpr; this.colnames = s.colnames; this.coltypes = s.coltypes; this.coltypmods = s.coltypmods; this.colcollations = s.colcollations; this.colexprs = s.colexprs; this.coldefexprs = s.coldefexprs; this.colvalexprs = s.colvalexprs; this.passingvalexprs = s.passingvalexprs; this.notnulls = s.notnulls; this.plan = s.plan; this.ordinalitycol = s.ordinalitycol; this.location = s.location; }
  $clear(): void { this.type = 0; this.functype = 0; this.ns_uris = null; this.ns_names = null; this.docexpr = null; this.rowexpr = null; this.colnames = null; this.coltypes = null; this.coltypmods = null; this.colcollations = null; this.colexprs = null; this.coldefexprs = null; this.colvalexprs = null; this.passingvalexprs = null; this.notnulls = null; this.plan = null; this.ordinalitycol = 0; this.location = 0; }
  static at(p: TableFunc, i: number): TableFunc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 128;
  static $layout: Layout = [["type", 0, "e32", 0], ["functype", 4, "e32", 0], ["ns_uris", 8, "ptr", 0], ["ns_names", 16, "ptr", 0], ["docexpr", 24, "ptr", 0], ["rowexpr", 32, "ptr", 0], ["colnames", 40, "ptr", 0], ["coltypes", 48, "ptr", 0], ["coltypmods", 56, "ptr", 0], ["colcollations", 64, "ptr", 0], ["colexprs", 72, "ptr", 0], ["coldefexprs", 80, "ptr", 0], ["colvalexprs", 88, "ptr", 0], ["passingvalexprs", 96, "ptr", 0], ["notnulls", 104, "ptr", 0], ["plan", 112, "ptr", 0], ["ordinalitycol", 120, "i32", 0], ["location", 124, "i32", 0]];
}

/**
 * IntoClause - target information for SELECT INTO, CREATE TABLE AS, and
 * CREATE MATERIALIZED VIEW
 *
 * For CREATE MATERIALIZED VIEW, viewQuery is the parsed-but-not-rewritten
 * SELECT Query for the view; otherwise it's NULL.  This is irrelevant in
 * the query jumbling as CreateTableAsStmt already includes a reference to
 * its own Query, so ignore it.  (We declare it as struct Query* to avoid a
 * forward reference.)
 */
export class IntoClause extends Struct {
  type: NodeTag = 0;
  /** target relation name */
  rel: RangeVar = null;
  /** column names to assign, or NIL */
  colNames: List = null;
  /** table access method */
  accessMethod: Ptr = null;
  /** options from WITH clause */
  options: List = null;
  /** what do we do at COMMIT? */
  onCommit$v: OnCommitAction = 0;
  onCommit$p: Arr<OnCommitAction> = null;
  get onCommit(): OnCommitAction { const p = this.onCommit$p; return p === null ? this.onCommit$v : p[0]; }
  set onCommit(v: OnCommitAction) { const p = this.onCommit$p; if (p === null) this.onCommit$v = v; else p[0] = v; }
  get onCommit$(): Arr<OnCommitAction> { return (this.onCommit$p ??= fieldBox(this.onCommit$v, "e32")); }
  /** table space to use, or NULL */
  tableSpaceName: Ptr = null;
  viewQuery: Query = null;
  /** true for WITH NO DATA */
  skipData$v: boolean = false;
  skipData$p: Arr<boolean> = null;
  get skipData(): boolean { const p = this.skipData$p; return p === null ? this.skipData$v : p[0]; }
  set skipData(v: boolean) { const p = this.skipData$p; if (p === null) this.skipData$v = v; else p[0] = v; }
  get skipData$(): Arr<boolean> { return (this.skipData$p ??= fieldBox(this.skipData$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.rel = s.rel; this.colNames = s.colNames; this.accessMethod = s.accessMethod; this.options = s.options; this.onCommit = s.onCommit; this.tableSpaceName = s.tableSpaceName; this.viewQuery = s.viewQuery; this.skipData = s.skipData; }
  $clear(): void { this.type = 0; this.rel = null; this.colNames = null; this.accessMethod = null; this.options = null; this.onCommit = 0; this.tableSpaceName = null; this.viewQuery = null; this.skipData = false; }
  static at(p: IntoClause, i: number): IntoClause { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["type", 0, "e32", 0], ["rel", 8, "ptr", 0], ["colNames", 16, "ptr", 0], ["accessMethod", 24, "ptr", 0], ["options", 32, "ptr", 0], ["onCommit", 40, "e32", 0], ["tableSpaceName", 48, "ptr", 0], ["viewQuery", 56, "ptr", 0], ["skipData", 64, "bool", 0]];
}

/**
 * Expr - generic superclass for executable-expression nodes
 *
 * All node types that are used in executable expression trees should derive
 * from Expr (that is, have Expr as their first field).  Since Expr only
 * contains NodeTag, this is a formality, but it is an easy form of
 * documentation.  See also the ExprState node types in execnodes.h.
 */
export class Expr extends Struct {
  type: NodeTag = 0;
  $copy(s: any): void { this.type = s.type; }
  $clear(): void { this.type = 0; }
  static at(p: Expr, i: number): Expr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["type", 0, "e32", 0]];
}

export class Var extends bare(Expr) {
  varno$v: number = 0;
  varno$p: Arr<number> = null;
  get varno(): number { const p = this.varno$p; return p === null ? this.varno$v : p[0]; }
  set varno(v: number) { const p = this.varno$p; if (p === null) this.varno$v = v; else p[0] = v; }
  get varno$(): Arr<number> { return (this.varno$p ??= fieldBox(this.varno$v, "i32")); }
  varattno$v: AttrNumber = 0;
  varattno$p: Arr<AttrNumber> = null;
  get varattno(): AttrNumber { const p = this.varattno$p; return p === null ? this.varattno$v : p[0]; }
  set varattno(v: AttrNumber) { const p = this.varattno$p; if (p === null) this.varattno$v = v; else p[0] = v; }
  get varattno$(): Arr<AttrNumber> { return (this.varattno$p ??= fieldBox(this.varattno$v, "i16")); }
  vartype: Oid = 0;
  vartypmod: number = 0;
  varcollid: Oid = 0;
  varnullingrels: Bitmapset = null;
  varlevelsup$v: Index = 0;
  varlevelsup$p: Arr<Index> = null;
  get varlevelsup(): Index { const p = this.varlevelsup$p; return p === null ? this.varlevelsup$v : p[0]; }
  set varlevelsup(v: Index) { const p = this.varlevelsup$p; if (p === null) this.varlevelsup$v = v; else p[0] = v; }
  get varlevelsup$(): Arr<Index> { return (this.varlevelsup$p ??= fieldBox(this.varlevelsup$v, "u32")); }
  varreturningtype$v: VarReturningType = 0;
  varreturningtype$p: Arr<VarReturningType> = null;
  get varreturningtype(): VarReturningType { const p = this.varreturningtype$p; return p === null ? this.varreturningtype$v : p[0]; }
  set varreturningtype(v: VarReturningType) { const p = this.varreturningtype$p; if (p === null) this.varreturningtype$v = v; else p[0] = v; }
  get varreturningtype$(): Arr<VarReturningType> { return (this.varreturningtype$p ??= fieldBox(this.varreturningtype$v, "e32")); }
  varnosyn: Index = 0;
  varattnosyn: AttrNumber = 0;
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.varno = s.varno; this.varattno = s.varattno; this.vartype = s.vartype; this.vartypmod = s.vartypmod; this.varcollid = s.varcollid; this.varnullingrels = s.varnullingrels; this.varlevelsup = s.varlevelsup; this.varreturningtype = s.varreturningtype; this.varnosyn = s.varnosyn; this.varattnosyn = s.varattnosyn; this.location = s.location; }
  $clear(): void { super.$clear(); this.varno = 0; this.varattno = 0; this.vartype = 0; this.vartypmod = 0; this.varcollid = 0; this.varnullingrels = null; this.varlevelsup = 0; this.varreturningtype = 0; this.varnosyn = 0; this.varattnosyn = 0; this.location = 0; }
  static at(p: Var, i: number): Var { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["varno", 4, "i32", 0], ["varattno", 8, "i16", 0], ["vartype", 12, "u32", 0], ["vartypmod", 16, "i32", 0], ["varcollid", 20, "u32", 0], ["varnullingrels", 24, "ptr", 0], ["varlevelsup", 32, "u32", 0], ["varreturningtype", 36, "e32", 0], ["varnosyn", 40, "u32", 0], ["varattnosyn", 44, "i16", 0], ["location", 48, "i32", 0]];
}

/**
 * Const
 *
 * Note: for varlena data types, we make a rule that a Const node's value
 * must be in non-extended form (4-byte header, no compression or external
 * references).  This ensures that the Const node is self-contained and makes
 * it more likely that equal() will see logically identical values as equal.
 *
 * For query jumble, we don't want different const values changing the jumble
 * result.  We only jumble consttype as different const types could result in
 * very different plans and execution times, which is useful to distinguish in
 * extensions such as pg_stat_statements.
 */
export class Const extends bare(Expr) {
  consttype$v: Oid = 0;
  consttype$p: Arr<Oid> = null;
  get consttype(): Oid { const p = this.consttype$p; return p === null ? this.consttype$v : p[0]; }
  set consttype(v: Oid) { const p = this.consttype$p; if (p === null) this.consttype$v = v; else p[0] = v; }
  get consttype$(): Arr<Oid> { return (this.consttype$p ??= fieldBox(this.consttype$v, "u32")); }
  consttypmod: number = 0;
  constcollid: Oid = 0;
  constlen: number = 0;
  constvalue: Datum = 0;
  constisnull: boolean = false;
  constbyval: boolean = false;
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.consttype = s.consttype; this.consttypmod = s.consttypmod; this.constcollid = s.constcollid; this.constlen = s.constlen; this.constvalue = s.constvalue; this.constisnull = s.constisnull; this.constbyval = s.constbyval; this.location = s.location; }
  $clear(): void { super.$clear(); this.consttype = 0; this.consttypmod = 0; this.constcollid = 0; this.constlen = 0; this.constvalue = 0; this.constisnull = false; this.constbyval = false; this.location = 0; }
  static at(p: Const, i: number): Const { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["consttype", 4, "u32", 0], ["consttypmod", 8, "i32", 0], ["constcollid", 12, "u32", 0], ["constlen", 16, "i32", 0], ["constvalue", 24, "datum", 0], ["constisnull", 32, "bool", 0], ["constbyval", 33, "bool", 0], ["location", 36, "i32", 0]];
}

export class Param extends bare(Expr) {
  /** kind of parameter. See above */
  paramkind$v: ParamKind = 0;
  paramkind$p: Arr<ParamKind> = null;
  get paramkind(): ParamKind { const p = this.paramkind$p; return p === null ? this.paramkind$v : p[0]; }
  set paramkind(v: ParamKind) { const p = this.paramkind$p; if (p === null) this.paramkind$v = v; else p[0] = v; }
  get paramkind$(): Arr<ParamKind> { return (this.paramkind$p ??= fieldBox(this.paramkind$v, "e32")); }
  /** numeric ID for parameter */
  paramid$v: number = 0;
  paramid$p: Arr<number> = null;
  get paramid(): number { const p = this.paramid$p; return p === null ? this.paramid$v : p[0]; }
  set paramid(v: number) { const p = this.paramid$p; if (p === null) this.paramid$v = v; else p[0] = v; }
  get paramid$(): Arr<number> { return (this.paramid$p ??= fieldBox(this.paramid$v, "i32")); }
  /** pg_type OID of parameter's datatype */
  paramtype$v: Oid = 0;
  paramtype$p: Arr<Oid> = null;
  get paramtype(): Oid { const p = this.paramtype$p; return p === null ? this.paramtype$v : p[0]; }
  set paramtype(v: Oid) { const p = this.paramtype$p; if (p === null) this.paramtype$v = v; else p[0] = v; }
  get paramtype$(): Arr<Oid> { return (this.paramtype$p ??= fieldBox(this.paramtype$v, "u32")); }
  paramtypmod$v: number = 0;
  paramtypmod$p: Arr<number> = null;
  get paramtypmod(): number { const p = this.paramtypmod$p; return p === null ? this.paramtypmod$v : p[0]; }
  set paramtypmod(v: number) { const p = this.paramtypmod$p; if (p === null) this.paramtypmod$v = v; else p[0] = v; }
  get paramtypmod$(): Arr<number> { return (this.paramtypmod$p ??= fieldBox(this.paramtypmod$v, "i32")); }
  paramcollid$v: Oid = 0;
  paramcollid$p: Arr<Oid> = null;
  get paramcollid(): Oid { const p = this.paramcollid$p; return p === null ? this.paramcollid$v : p[0]; }
  set paramcollid(v: Oid) { const p = this.paramcollid$p; if (p === null) this.paramcollid$v = v; else p[0] = v; }
  get paramcollid$(): Arr<Oid> { return (this.paramcollid$p ??= fieldBox(this.paramcollid$v, "u32")); }
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.paramkind = s.paramkind; this.paramid = s.paramid; this.paramtype = s.paramtype; this.paramtypmod = s.paramtypmod; this.paramcollid = s.paramcollid; this.location = s.location; }
  $clear(): void { super.$clear(); this.paramkind = 0; this.paramid = 0; this.paramtype = 0; this.paramtypmod = 0; this.paramcollid = 0; this.location = 0; }
  static at(p: Param, i: number): Param { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 28;
  static $layout: Layout = [["paramkind", 4, "e32", 0], ["paramid", 8, "i32", 0], ["paramtype", 12, "u32", 0], ["paramtypmod", 16, "i32", 0], ["paramcollid", 20, "u32", 0], ["location", 24, "i32", 0]];
}

/**
 * Aggref
 *
 * The aggregate's args list is a targetlist, ie, a list of TargetEntry nodes.
 *
 * For a normal (non-ordered-set) aggregate, the non-resjunk TargetEntries
 * represent the aggregate's regular arguments (if any) and resjunk TLEs can
 * be added at the end to represent ORDER BY expressions that are not also
 * arguments.  As in a top-level Query, the TLEs can be marked with
 * ressortgroupref indexes to let them be referenced by SortGroupClause
 * entries in the aggorder and/or aggdistinct lists.  This represents ORDER BY
 * and DISTINCT operations to be applied to the aggregate input rows before
 * they are passed to the transition function.  The grammar only allows a
 * simple "DISTINCT" specifier for the arguments, but we use the full
 * query-level representation to allow more code sharing.
 *
 * For an ordered-set aggregate, the args list represents the WITHIN GROUP
 * (aggregated) arguments, all of which will be listed in the aggorder list.
 * DISTINCT is not supported in this case, so aggdistinct will be NIL.
 * The direct arguments appear in aggdirectargs (as a list of plain
 * expressions, not TargetEntry nodes).
 *
 * aggtranstype is the data type of the state transition values for this
 * aggregate (resolved to an actual type, if agg's transtype is polymorphic).
 * This is determined during planning and is InvalidOid before that.
 *
 * aggargtypes is an OID list of the data types of the direct and regular
 * arguments.  Normally it's redundant with the aggdirectargs and args lists,
 * but in a combining aggregate, it's not because the args list has been
 * replaced with a single argument representing the partial-aggregate
 * transition values.
 *
 * aggpresorted is set by the query planner for ORDER BY and DISTINCT
 * aggregates where the chosen plan provides presorted input for this
 * aggregate during execution.
 *
 * aggsplit indicates the expected partial-aggregation mode for the Aggref's
 * parent plan node.  It's always set to AGGSPLIT_SIMPLE in the parser, but
 * the planner might change it to something else.  We use this mainly as
 * a crosscheck that the Aggrefs match the plan; but note that when aggsplit
 * indicates a non-final mode, aggtype reflects the transition data type
 * not the SQL-level output type of the aggregate.
 *
 * aggno and aggtransno are -1 in the parse stage, and are set in planning.
 * Aggregates with the same 'aggno' represent the same aggregate expression,
 * and can share the result.  Aggregates with same 'transno' but different
 * 'aggno' can share the same transition state, only the final function needs
 * to be called separately.
 */
export class Aggref extends bare(Expr) {
  aggfnoid$v: Oid = 0;
  aggfnoid$p: Arr<Oid> = null;
  get aggfnoid(): Oid { const p = this.aggfnoid$p; return p === null ? this.aggfnoid$v : p[0]; }
  set aggfnoid(v: Oid) { const p = this.aggfnoid$p; if (p === null) this.aggfnoid$v = v; else p[0] = v; }
  get aggfnoid$(): Arr<Oid> { return (this.aggfnoid$p ??= fieldBox(this.aggfnoid$v, "u32")); }
  aggtype: Oid = 0;
  aggcollid: Oid = 0;
  inputcollid: Oid = 0;
  aggtranstype: Oid = 0;
  aggargtypes: List = null;
  aggdirectargs: List = null;
  args: List = null;
  aggorder: List = null;
  aggdistinct: List = null;
  aggfilter: Expr = null;
  aggstar: boolean = false;
  aggvariadic: boolean = false;
  aggkind: number = 0;
  aggpresorted: boolean = false;
  agglevelsup$v: Index = 0;
  agglevelsup$p: Arr<Index> = null;
  get agglevelsup(): Index { const p = this.agglevelsup$p; return p === null ? this.agglevelsup$v : p[0]; }
  set agglevelsup(v: Index) { const p = this.agglevelsup$p; if (p === null) this.agglevelsup$v = v; else p[0] = v; }
  get agglevelsup$(): Arr<Index> { return (this.agglevelsup$p ??= fieldBox(this.agglevelsup$v, "u32")); }
  aggsplit: AggSplit = 0;
  aggno: number = 0;
  aggtransno: number = 0;
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.aggfnoid = s.aggfnoid; this.aggtype = s.aggtype; this.aggcollid = s.aggcollid; this.inputcollid = s.inputcollid; this.aggtranstype = s.aggtranstype; this.aggargtypes = s.aggargtypes; this.aggdirectargs = s.aggdirectargs; this.args = s.args; this.aggorder = s.aggorder; this.aggdistinct = s.aggdistinct; this.aggfilter = s.aggfilter; this.aggstar = s.aggstar; this.aggvariadic = s.aggvariadic; this.aggkind = s.aggkind; this.aggpresorted = s.aggpresorted; this.agglevelsup = s.agglevelsup; this.aggsplit = s.aggsplit; this.aggno = s.aggno; this.aggtransno = s.aggtransno; this.location = s.location; }
  $clear(): void { super.$clear(); this.aggfnoid = 0; this.aggtype = 0; this.aggcollid = 0; this.inputcollid = 0; this.aggtranstype = 0; this.aggargtypes = null; this.aggdirectargs = null; this.args = null; this.aggorder = null; this.aggdistinct = null; this.aggfilter = null; this.aggstar = false; this.aggvariadic = false; this.aggkind = 0; this.aggpresorted = false; this.agglevelsup = 0; this.aggsplit = 0; this.aggno = 0; this.aggtransno = 0; this.location = 0; }
  static at(p: Aggref, i: number): Aggref { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["aggfnoid", 4, "u32", 0], ["aggtype", 8, "u32", 0], ["aggcollid", 12, "u32", 0], ["inputcollid", 16, "u32", 0], ["aggtranstype", 20, "u32", 0], ["aggargtypes", 24, "ptr", 0], ["aggdirectargs", 32, "ptr", 0], ["args", 40, "ptr", 0], ["aggorder", 48, "ptr", 0], ["aggdistinct", 56, "ptr", 0], ["aggfilter", 64, "ptr", 0], ["aggstar", 72, "bool", 0], ["aggvariadic", 73, "bool", 0], ["aggkind", 74, "i8", 0], ["aggpresorted", 75, "bool", 0], ["agglevelsup", 76, "u32", 0], ["aggsplit", 80, "e32", 0], ["aggno", 84, "i32", 0], ["aggtransno", 88, "i32", 0], ["location", 92, "i32", 0]];
}

/**
 * GroupingFunc
 *
 * A GroupingFunc is a GROUPING(...) expression, which behaves in many ways
 * like an aggregate function (e.g. it "belongs" to a specific query level,
 * which might not be the one immediately containing it), but also differs in
 * an important respect: it never evaluates its arguments, they merely
 * designate expressions from the GROUP BY clause of the query level to which
 * it belongs.
 *
 * The spec defines the evaluation of GROUPING() purely by syntactic
 * replacement, but we make it a real expression for optimization purposes so
 * that one Agg node can handle multiple grouping sets at once.  Evaluating the
 * result only needs the column positions to check against the grouping set
 * being projected.  However, for EXPLAIN to produce meaningful output, we have
 * to keep the original expressions around, since expression deparse does not
 * give us any feasible way to get at the GROUP BY clause.
 *
 * Also, we treat two GroupingFunc nodes as equal if they have equal arguments
 * lists and agglevelsup, without comparing the refs and cols annotations.
 *
 * In raw parse output we have only the args list; parse analysis fills in the
 * refs list, and the planner fills in the cols list.
 */
export class GroupingFunc extends bare(Expr) {
  args: List = null;
  refs: List = null;
  cols: List = null;
  agglevelsup$v: Index = 0;
  agglevelsup$p: Arr<Index> = null;
  get agglevelsup(): Index { const p = this.agglevelsup$p; return p === null ? this.agglevelsup$v : p[0]; }
  set agglevelsup(v: Index) { const p = this.agglevelsup$p; if (p === null) this.agglevelsup$v = v; else p[0] = v; }
  get agglevelsup$(): Arr<Index> { return (this.agglevelsup$p ??= fieldBox(this.agglevelsup$v, "u32")); }
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.args = s.args; this.refs = s.refs; this.cols = s.cols; this.agglevelsup = s.agglevelsup; this.location = s.location; }
  $clear(): void { super.$clear(); this.args = null; this.refs = null; this.cols = null; this.agglevelsup = 0; this.location = 0; }
  static at(p: GroupingFunc, i: number): GroupingFunc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["args", 8, "ptr", 0], ["refs", 16, "ptr", 0], ["cols", 24, "ptr", 0], ["agglevelsup", 32, "u32", 0], ["location", 36, "i32", 0]];
}

/**
 * WindowFunc
 *
 * Node type to represent a call to a window function.
 */
export class WindowFunc extends bare(Expr) {
  winfnoid$v: Oid = 0;
  winfnoid$p: Arr<Oid> = null;
  get winfnoid(): Oid { const p = this.winfnoid$p; return p === null ? this.winfnoid$v : p[0]; }
  set winfnoid(v: Oid) { const p = this.winfnoid$p; if (p === null) this.winfnoid$v = v; else p[0] = v; }
  get winfnoid$(): Arr<Oid> { return (this.winfnoid$p ??= fieldBox(this.winfnoid$v, "u32")); }
  wintype: Oid = 0;
  wincollid: Oid = 0;
  inputcollid: Oid = 0;
  args: List = null;
  aggfilter: Expr = null;
  runCondition: List = null;
  winref$v: Index = 0;
  winref$p: Arr<Index> = null;
  get winref(): Index { const p = this.winref$p; return p === null ? this.winref$v : p[0]; }
  set winref(v: Index) { const p = this.winref$p; if (p === null) this.winref$v = v; else p[0] = v; }
  get winref$(): Arr<Index> { return (this.winref$p ??= fieldBox(this.winref$v, "u32")); }
  winstar: boolean = false;
  winagg: boolean = false;
  ignore_nulls$v: number = 0;
  ignore_nulls$p: Arr<number> = null;
  get ignore_nulls(): number { const p = this.ignore_nulls$p; return p === null ? this.ignore_nulls$v : p[0]; }
  set ignore_nulls(v: number) { const p = this.ignore_nulls$p; if (p === null) this.ignore_nulls$v = v; else p[0] = v; }
  get ignore_nulls$(): Arr<number> { return (this.ignore_nulls$p ??= fieldBox(this.ignore_nulls$v, "i32")); }
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.winfnoid = s.winfnoid; this.wintype = s.wintype; this.wincollid = s.wincollid; this.inputcollid = s.inputcollid; this.args = s.args; this.aggfilter = s.aggfilter; this.runCondition = s.runCondition; this.winref = s.winref; this.winstar = s.winstar; this.winagg = s.winagg; this.ignore_nulls = s.ignore_nulls; this.location = s.location; }
  $clear(): void { super.$clear(); this.winfnoid = 0; this.wintype = 0; this.wincollid = 0; this.inputcollid = 0; this.args = null; this.aggfilter = null; this.runCondition = null; this.winref = 0; this.winstar = false; this.winagg = false; this.ignore_nulls = 0; this.location = 0; }
  static at(p: WindowFunc, i: number): WindowFunc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["winfnoid", 4, "u32", 0], ["wintype", 8, "u32", 0], ["wincollid", 12, "u32", 0], ["inputcollid", 16, "u32", 0], ["args", 24, "ptr", 0], ["aggfilter", 32, "ptr", 0], ["runCondition", 40, "ptr", 0], ["winref", 48, "u32", 0], ["winstar", 52, "bool", 0], ["winagg", 53, "bool", 0], ["ignore_nulls", 56, "i32", 0], ["location", 60, "i32", 0]];
}

/**
 * WindowFuncRunCondition
 *
 * Represents intermediate OpExprs which will be used by WindowAgg to
 * short-circuit execution.
 */
export class WindowFuncRunCondition extends bare(Expr) {
  opno$v: Oid = 0;
  opno$p: Arr<Oid> = null;
  get opno(): Oid { const p = this.opno$p; return p === null ? this.opno$v : p[0]; }
  set opno(v: Oid) { const p = this.opno$p; if (p === null) this.opno$v = v; else p[0] = v; }
  get opno$(): Arr<Oid> { return (this.opno$p ??= fieldBox(this.opno$v, "u32")); }
  inputcollid: Oid = 0;
  wfunc_left$v: boolean = false;
  wfunc_left$p: Arr<boolean> = null;
  get wfunc_left(): boolean { const p = this.wfunc_left$p; return p === null ? this.wfunc_left$v : p[0]; }
  set wfunc_left(v: boolean) { const p = this.wfunc_left$p; if (p === null) this.wfunc_left$v = v; else p[0] = v; }
  get wfunc_left$(): Arr<boolean> { return (this.wfunc_left$p ??= fieldBox(this.wfunc_left$v, "bool")); }
  arg: Expr = null;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.opno = s.opno; this.inputcollid = s.inputcollid; this.wfunc_left = s.wfunc_left; this.arg = s.arg; }
  $clear(): void { super.$clear(); this.opno = 0; this.inputcollid = 0; this.wfunc_left = false; this.arg = null; }
  static at(p: WindowFuncRunCondition, i: number): WindowFuncRunCondition { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["opno", 4, "u32", 0], ["inputcollid", 8, "u32", 0], ["wfunc_left", 12, "bool", 0], ["arg", 16, "ptr", 0]];
}

/**
 * MergeSupportFunc
 *
 * A MergeSupportFunc is a merge support function expression that can only
 * appear in the RETURNING list of a MERGE command.  It returns information
 * about the currently executing merge action.
 *
 * Currently, the only supported function is MERGE_ACTION(), which returns the
 * command executed ("INSERT", "UPDATE", or "DELETE").
 */
export class MergeSupportFunc extends bare(Expr) {
  msftype$v: Oid = 0;
  msftype$p: Arr<Oid> = null;
  get msftype(): Oid { const p = this.msftype$p; return p === null ? this.msftype$v : p[0]; }
  set msftype(v: Oid) { const p = this.msftype$p; if (p === null) this.msftype$v = v; else p[0] = v; }
  get msftype$(): Arr<Oid> { return (this.msftype$p ??= fieldBox(this.msftype$v, "u32")); }
  msfcollid$v: Oid = 0;
  msfcollid$p: Arr<Oid> = null;
  get msfcollid(): Oid { const p = this.msfcollid$p; return p === null ? this.msfcollid$v : p[0]; }
  set msfcollid(v: Oid) { const p = this.msfcollid$p; if (p === null) this.msfcollid$v = v; else p[0] = v; }
  get msfcollid$(): Arr<Oid> { return (this.msfcollid$p ??= fieldBox(this.msfcollid$v, "u32")); }
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.msftype = s.msftype; this.msfcollid = s.msfcollid; this.location = s.location; }
  $clear(): void { super.$clear(); this.msftype = 0; this.msfcollid = 0; this.location = 0; }
  static at(p: MergeSupportFunc, i: number): MergeSupportFunc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["msftype", 4, "u32", 0], ["msfcollid", 8, "u32", 0], ["location", 12, "i32", 0]];
}

/**
 * SubscriptingRef: describes a subscripting operation over a container
 * (array, etc).
 *
 * A SubscriptingRef can describe fetching a single element from a container,
 * fetching a part of a container (e.g. an array slice), storing a single
 * element into a container, or storing a slice.  The "store" cases work with
 * an initial container value and a source value that is inserted into the
 * appropriate part of the container; the result of the operation is an
 * entire new modified container value.
 *
 * If reflowerindexpr = NIL, then we are fetching or storing a single container
 * element at the subscripts given by refupperindexpr. Otherwise we are
 * fetching or storing a container slice, that is a rectangular subcontainer
 * with lower and upper bounds given by the index expressions.
 * reflowerindexpr must be the same length as refupperindexpr when it
 * is not NIL.
 *
 * In the slice case, individual expressions in the subscript lists can be
 * NULL, meaning "substitute the array's current lower or upper bound".
 * (Non-array containers may or may not support this.)
 *
 * refcontainertype is the actual container type that determines the
 * subscripting semantics.  (This will generally be either the exposed type of
 * refexpr, or the base type if that is a domain.)  refelemtype is the type of
 * the container's elements; this is saved for the use of the subscripting
 * functions, but is not used by the core code.  refrestype, reftypmod, and
 * refcollid describe the type of the SubscriptingRef's result.  In a store
 * expression, refrestype will always match refcontainertype; in a fetch,
 * it could be refelemtype for an element fetch, or refcontainertype for a
 * slice fetch, or possibly something else as determined by type-specific
 * subscripting logic.  Likewise, reftypmod and refcollid will match the
 * container's properties in a store, but could be different in a fetch.
 *
 * Note: for the cases where a container is returned, if refexpr yields a R/W
 * expanded container, then the implementation is allowed to modify that
 * object in-place and return the same object.
 */
export class SubscriptingRef extends bare(Expr) {
  refcontainertype: Oid = 0;
  refelemtype: Oid = 0;
  refrestype: Oid = 0;
  reftypmod: number = 0;
  refcollid: Oid = 0;
  refupperindexpr: List = null;
  reflowerindexpr: List = null;
  refexpr: Expr = null;
  refassgnexpr: Expr = null;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.refcontainertype = s.refcontainertype; this.refelemtype = s.refelemtype; this.refrestype = s.refrestype; this.reftypmod = s.reftypmod; this.refcollid = s.refcollid; this.refupperindexpr = s.refupperindexpr; this.reflowerindexpr = s.reflowerindexpr; this.refexpr = s.refexpr; this.refassgnexpr = s.refassgnexpr; }
  $clear(): void { super.$clear(); this.refcontainertype = 0; this.refelemtype = 0; this.refrestype = 0; this.reftypmod = 0; this.refcollid = 0; this.refupperindexpr = null; this.reflowerindexpr = null; this.refexpr = null; this.refassgnexpr = null; }
  static at(p: SubscriptingRef, i: number): SubscriptingRef { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["refcontainertype", 4, "u32", 0], ["refelemtype", 8, "u32", 0], ["refrestype", 12, "u32", 0], ["reftypmod", 16, "i32", 0], ["refcollid", 20, "u32", 0], ["refupperindexpr", 24, "ptr", 0], ["reflowerindexpr", 32, "ptr", 0], ["refexpr", 40, "ptr", 0], ["refassgnexpr", 48, "ptr", 0]];
}

/** FuncExpr - expression node for a function call */
export class FuncExpr extends bare(Expr) {
  funcid$v: Oid = 0;
  funcid$p: Arr<Oid> = null;
  get funcid(): Oid { const p = this.funcid$p; return p === null ? this.funcid$v : p[0]; }
  set funcid(v: Oid) { const p = this.funcid$p; if (p === null) this.funcid$v = v; else p[0] = v; }
  get funcid$(): Arr<Oid> { return (this.funcid$p ??= fieldBox(this.funcid$v, "u32")); }
  funcresulttype: Oid = 0;
  funcretset: boolean = false;
  funcvariadic: boolean = false;
  funcformat: CoercionForm = 0;
  funccollid: Oid = 0;
  inputcollid: Oid = 0;
  args: List = null;
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.funcid = s.funcid; this.funcresulttype = s.funcresulttype; this.funcretset = s.funcretset; this.funcvariadic = s.funcvariadic; this.funcformat = s.funcformat; this.funccollid = s.funccollid; this.inputcollid = s.inputcollid; this.args = s.args; this.location = s.location; }
  $clear(): void { super.$clear(); this.funcid = 0; this.funcresulttype = 0; this.funcretset = false; this.funcvariadic = false; this.funcformat = 0; this.funccollid = 0; this.inputcollid = 0; this.args = null; this.location = 0; }
  static at(p: FuncExpr, i: number): FuncExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["funcid", 4, "u32", 0], ["funcresulttype", 8, "u32", 0], ["funcretset", 12, "bool", 0], ["funcvariadic", 13, "bool", 0], ["funcformat", 16, "e32", 0], ["funccollid", 20, "u32", 0], ["inputcollid", 24, "u32", 0], ["args", 32, "ptr", 0], ["location", 40, "i32", 0]];
}

/**
 * NamedArgExpr - a named argument of a function
 *
 * This node type can only appear in the args list of a FuncCall or FuncExpr
 * node.  We support pure positional call notation (no named arguments),
 * named notation (all arguments are named), and mixed notation (unnamed
 * arguments followed by named ones).
 *
 * Parse analysis sets argnumber to the positional index of the argument,
 * but doesn't rearrange the argument list.
 *
 * The planner will convert argument lists to pure positional notation
 * during expression preprocessing, so execution never sees a NamedArgExpr.
 */
export class NamedArgExpr extends bare(Expr) {
  arg: Expr = null;
  name: Ptr = null;
  argnumber$v: number = 0;
  argnumber$p: Arr<number> = null;
  get argnumber(): number { const p = this.argnumber$p; return p === null ? this.argnumber$v : p[0]; }
  set argnumber(v: number) { const p = this.argnumber$p; if (p === null) this.argnumber$v = v; else p[0] = v; }
  get argnumber$(): Arr<number> { return (this.argnumber$p ??= fieldBox(this.argnumber$v, "i32")); }
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.arg = s.arg; this.name = s.name; this.argnumber = s.argnumber; this.location = s.location; }
  $clear(): void { super.$clear(); this.arg = null; this.name = null; this.argnumber = 0; this.location = 0; }
  static at(p: NamedArgExpr, i: number): NamedArgExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["arg", 8, "ptr", 0], ["name", 16, "ptr", 0], ["argnumber", 24, "i32", 0], ["location", 28, "i32", 0]];
}

/**
 * OpExpr - expression node for an operator invocation
 *
 * Semantically, this is essentially the same as a function call.
 *
 * Note that opfuncid is not necessarily filled in immediately on creation
 * of the node.  The planner makes sure it is valid before passing the node
 * tree to the executor, but during parsing/planning opfuncid can be 0.
 * Therefore, equal() will accept a zero value as being equal to other values.
 */
export class OpExpr extends bare(Expr) {
  opno$v: Oid = 0;
  opno$p: Arr<Oid> = null;
  get opno(): Oid { const p = this.opno$p; return p === null ? this.opno$v : p[0]; }
  set opno(v: Oid) { const p = this.opno$p; if (p === null) this.opno$v = v; else p[0] = v; }
  get opno$(): Arr<Oid> { return (this.opno$p ??= fieldBox(this.opno$v, "u32")); }
  opfuncid: Oid = 0;
  opresulttype: Oid = 0;
  opretset: boolean = false;
  opcollid: Oid = 0;
  inputcollid: Oid = 0;
  args: List = null;
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.opno = s.opno; this.opfuncid = s.opfuncid; this.opresulttype = s.opresulttype; this.opretset = s.opretset; this.opcollid = s.opcollid; this.inputcollid = s.inputcollid; this.args = s.args; this.location = s.location; }
  $clear(): void { super.$clear(); this.opno = 0; this.opfuncid = 0; this.opresulttype = 0; this.opretset = false; this.opcollid = 0; this.inputcollid = 0; this.args = null; this.location = 0; }
  static at(p: OpExpr, i: number): OpExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["opno", 4, "u32", 0], ["opfuncid", 8, "u32", 0], ["opresulttype", 12, "u32", 0], ["opretset", 16, "bool", 0], ["opcollid", 20, "u32", 0], ["inputcollid", 24, "u32", 0], ["args", 32, "ptr", 0], ["location", 40, "i32", 0]];
}

/**
 * ScalarArrayOpExpr - expression node for "scalar op ANY/ALL (array)"
 *
 * The operator must yield boolean.  It is applied to the left operand
 * and each element of the righthand array, and the results are combined
 * with OR or AND (for ANY or ALL respectively).  The node representation
 * is almost the same as for the underlying operator, but we need a useOr
 * flag to remember whether it's ANY or ALL, and we don't have to store
 * the result type (or the collation) because it must be boolean.
 *
 * A ScalarArrayOpExpr with a valid hashfuncid is evaluated during execution
 * by building a hash table containing the Const values from the RHS arg.
 * This table is probed during expression evaluation.  The planner will set
 * hashfuncid to the hash function which must be used to build and probe the
 * hash table.  The executor determines if it should use hash-based checks or
 * the more traditional means based on if the hashfuncid is set or not.
 *
 * When performing hashed NOT IN, the negfuncid will also be set to the
 * equality function which the hash table must use to build and probe the hash
 * table.  opno and opfuncid will remain set to the <> operator and its
 * corresponding function and won't be used during execution.  For
 * non-hashtable based NOT INs, negfuncid will be set to InvalidOid.  See
 * convert_saop_to_hashed_saop().
 *
 * Similar to OpExpr, opfuncid, hashfuncid, and negfuncid are not necessarily
 * filled in right away, so will be ignored for equality if they are not set
 * yet.
 */
export class ScalarArrayOpExpr extends bare(Expr) {
  opno$v: Oid = 0;
  opno$p: Arr<Oid> = null;
  get opno(): Oid { const p = this.opno$p; return p === null ? this.opno$v : p[0]; }
  set opno(v: Oid) { const p = this.opno$p; if (p === null) this.opno$v = v; else p[0] = v; }
  get opno$(): Arr<Oid> { return (this.opno$p ??= fieldBox(this.opno$v, "u32")); }
  opfuncid: Oid = 0;
  hashfuncid: Oid = 0;
  negfuncid: Oid = 0;
  useOr$v: boolean = false;
  useOr$p: Arr<boolean> = null;
  get useOr(): boolean { const p = this.useOr$p; return p === null ? this.useOr$v : p[0]; }
  set useOr(v: boolean) { const p = this.useOr$p; if (p === null) this.useOr$v = v; else p[0] = v; }
  get useOr$(): Arr<boolean> { return (this.useOr$p ??= fieldBox(this.useOr$v, "bool")); }
  inputcollid: Oid = 0;
  args: List = null;
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.opno = s.opno; this.opfuncid = s.opfuncid; this.hashfuncid = s.hashfuncid; this.negfuncid = s.negfuncid; this.useOr = s.useOr; this.inputcollid = s.inputcollid; this.args = s.args; this.location = s.location; }
  $clear(): void { super.$clear(); this.opno = 0; this.opfuncid = 0; this.hashfuncid = 0; this.negfuncid = 0; this.useOr = false; this.inputcollid = 0; this.args = null; this.location = 0; }
  static at(p: ScalarArrayOpExpr, i: number): ScalarArrayOpExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["opno", 4, "u32", 0], ["opfuncid", 8, "u32", 0], ["hashfuncid", 12, "u32", 0], ["negfuncid", 16, "u32", 0], ["useOr", 20, "bool", 0], ["inputcollid", 24, "u32", 0], ["args", 32, "ptr", 0], ["location", 40, "i32", 0]];
}

export class BoolExpr extends bare(Expr) {
  boolop$v: BoolExprType = 0;
  boolop$p: Arr<BoolExprType> = null;
  get boolop(): BoolExprType { const p = this.boolop$p; return p === null ? this.boolop$v : p[0]; }
  set boolop(v: BoolExprType) { const p = this.boolop$p; if (p === null) this.boolop$v = v; else p[0] = v; }
  get boolop$(): Arr<BoolExprType> { return (this.boolop$p ??= fieldBox(this.boolop$v, "e32")); }
  /** arguments to this expression */
  args: List = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.boolop = s.boolop; this.args = s.args; this.location = s.location; }
  $clear(): void { super.$clear(); this.boolop = 0; this.args = null; this.location = 0; }
  static at(p: BoolExpr, i: number): BoolExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["boolop", 4, "e32", 0], ["args", 8, "ptr", 0], ["location", 16, "i32", 0]];
}

export class SubLink extends bare(Expr) {
  /** see above */
  subLinkType$v: SubLinkType = 0;
  subLinkType$p: Arr<SubLinkType> = null;
  get subLinkType(): SubLinkType { const p = this.subLinkType$p; return p === null ? this.subLinkType$v : p[0]; }
  set subLinkType(v: SubLinkType) { const p = this.subLinkType$p; if (p === null) this.subLinkType$v = v; else p[0] = v; }
  get subLinkType$(): Arr<SubLinkType> { return (this.subLinkType$p ??= fieldBox(this.subLinkType$v, "e32")); }
  /** ID (1..n); 0 if not MULTIEXPR */
  subLinkId$v: number = 0;
  subLinkId$p: Arr<number> = null;
  get subLinkId(): number { const p = this.subLinkId$p; return p === null ? this.subLinkId$v : p[0]; }
  set subLinkId(v: number) { const p = this.subLinkId$p; if (p === null) this.subLinkId$v = v; else p[0] = v; }
  get subLinkId$(): Arr<number> { return (this.subLinkId$p ??= fieldBox(this.subLinkId$v, "i32")); }
  /** outer-query test for ALL/ANY/ROWCOMPARE */
  testexpr: Node = null;
  operName: List = null;
  subselect: Node = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.subLinkType = s.subLinkType; this.subLinkId = s.subLinkId; this.testexpr = s.testexpr; this.operName = s.operName; this.subselect = s.subselect; this.location = s.location; }
  $clear(): void { super.$clear(); this.subLinkType = 0; this.subLinkId = 0; this.testexpr = null; this.operName = null; this.subselect = null; this.location = 0; }
  static at(p: SubLink, i: number): SubLink { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["subLinkType", 4, "e32", 0], ["subLinkId", 8, "i32", 0], ["testexpr", 16, "ptr", 0], ["operName", 24, "ptr", 0], ["subselect", 32, "ptr", 0], ["location", 40, "i32", 0]];
}

/**
 * SubPlan - executable expression node for a subplan (sub-SELECT)
 *
 * The planner replaces SubLink nodes in expression trees with SubPlan
 * nodes after it has finished planning the subquery.  SubPlan references
 * a sub-plantree stored in the subplans list of the toplevel PlannedStmt.
 * (We avoid a direct link to make it easier to copy expression trees
 * without causing multiple processing of the subplan.)
 *
 * In an ordinary subplan, testexpr points to an executable expression
 * (OpExpr, an AND/OR tree of OpExprs, or RowCompareExpr) for the combining
 * operator(s); the left-hand arguments are the original lefthand expressions,
 * and the right-hand arguments are PARAM_EXEC Param nodes representing the
 * outputs of the sub-select.  (NOTE: runtime coercion functions may be
 * inserted as well.)  This is just the same expression tree as testexpr in
 * the original SubLink node, but the PARAM_SUBLINK nodes are replaced by
 * suitably numbered PARAM_EXEC nodes.
 *
 * If the sub-select becomes an initplan rather than a subplan, the executable
 * expression is part of the outer plan's expression tree (and the SubPlan
 * node itself is not, but rather is found in the outer plan's initPlan
 * list).  In this case testexpr is NULL to avoid duplication.
 *
 * The planner also derives lists of the values that need to be passed into
 * and out of the subplan.  Input values are represented as a list "args" of
 * expressions to be evaluated in the outer-query context (currently these
 * args are always just Vars, but in principle they could be any expression).
 * The values are assigned to the global PARAM_EXEC params indexed by parParam
 * (the parParam and args lists must have the same ordering).  setParam is a
 * list of the PARAM_EXEC params that are computed by the sub-select, if it
 * is an initplan or MULTIEXPR plan; they are listed in order by sub-select
 * output column position.  (parParam and setParam are integer Lists, not
 * Bitmapsets, because their ordering is significant.)
 *
 * Also, the planner computes startup and per-call costs for use of the
 * SubPlan.  Note that these include the cost of the subquery proper,
 * evaluation of the testexpr if any, and any hashtable management overhead.
 */
export class SubPlan extends bare(Expr) {
  /** see above */
  subLinkType: SubLinkType = 0;
  /** OpExpr or RowCompareExpr expression tree */
  testexpr: Node = null;
  /** IDs of Params embedded in the above */
  paramIds$v: List = null;
  paramIds$p: Arr<List> = null;
  get paramIds(): List { const p = this.paramIds$p; return p === null ? this.paramIds$v : p[0]; }
  set paramIds(v: List) { const p = this.paramIds$p; if (p === null) this.paramIds$v = v; else p[0] = v; }
  get paramIds$(): Arr<List> { return (this.paramIds$p ??= fieldBox(this.paramIds$v, "ptr")); }
  /** Index (from 1) in PlannedStmt.subplans */
  plan_id: number = 0;
  /** A name assigned during planning */
  plan_name: Ptr = null;
  /** Type of first column of subplan result */
  firstColType$v: Oid = 0;
  firstColType$p: Arr<Oid> = null;
  get firstColType(): Oid { const p = this.firstColType$p; return p === null ? this.firstColType$v : p[0]; }
  set firstColType(v: Oid) { const p = this.firstColType$p; if (p === null) this.firstColType$v = v; else p[0] = v; }
  get firstColType$(): Arr<Oid> { return (this.firstColType$p ??= fieldBox(this.firstColType$v, "u32")); }
  /** Typmod of first column of subplan result */
  firstColTypmod$v: number = 0;
  firstColTypmod$p: Arr<number> = null;
  get firstColTypmod(): number { const p = this.firstColTypmod$p; return p === null ? this.firstColTypmod$v : p[0]; }
  set firstColTypmod(v: number) { const p = this.firstColTypmod$p; if (p === null) this.firstColTypmod$v = v; else p[0] = v; }
  get firstColTypmod$(): Arr<number> { return (this.firstColTypmod$p ??= fieldBox(this.firstColTypmod$v, "i32")); }
  firstColCollation$v: Oid = 0;
  firstColCollation$p: Arr<Oid> = null;
  get firstColCollation(): Oid { const p = this.firstColCollation$p; return p === null ? this.firstColCollation$v : p[0]; }
  set firstColCollation(v: Oid) { const p = this.firstColCollation$p; if (p === null) this.firstColCollation$v = v; else p[0] = v; }
  get firstColCollation$(): Arr<Oid> { return (this.firstColCollation$p ??= fieldBox(this.firstColCollation$v, "u32")); }
  /** true if it's an InitPlan */
  isInitPlan: boolean = false;
  useHashTable: boolean = false;
  unknownEqFalse: boolean = false;
  /** is the subplan parallel-safe? */
  parallel_safe: boolean = false;
  setParam$v: List = null;
  setParam$p: Arr<List> = null;
  get setParam(): List { const p = this.setParam$p; return p === null ? this.setParam$v : p[0]; }
  set setParam(v: List) { const p = this.setParam$p; if (p === null) this.setParam$v = v; else p[0] = v; }
  get setParam$(): Arr<List> { return (this.setParam$p ??= fieldBox(this.setParam$v, "ptr")); }
  /** indices of input Params from parent plan */
  parParam: List = null;
  /** exprs to pass as parParam values */
  args: List = null;
  /** count of disabled nodes in the plan */
  disabled_nodes: number = 0;
  /** one-time setup cost */
  startup_cost: Cost = 0;
  /** cost for each subplan evaluation */
  per_call_cost: Cost = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.subLinkType = s.subLinkType; this.testexpr = s.testexpr; this.paramIds = s.paramIds; this.plan_id = s.plan_id; this.plan_name = s.plan_name; this.firstColType = s.firstColType; this.firstColTypmod = s.firstColTypmod; this.firstColCollation = s.firstColCollation; this.isInitPlan = s.isInitPlan; this.useHashTable = s.useHashTable; this.unknownEqFalse = s.unknownEqFalse; this.parallel_safe = s.parallel_safe; this.setParam = s.setParam; this.parParam = s.parParam; this.args = s.args; this.disabled_nodes = s.disabled_nodes; this.startup_cost = s.startup_cost; this.per_call_cost = s.per_call_cost; }
  $clear(): void { super.$clear(); this.subLinkType = 0; this.testexpr = null; this.paramIds = null; this.plan_id = 0; this.plan_name = null; this.firstColType = 0; this.firstColTypmod = 0; this.firstColCollation = 0; this.isInitPlan = false; this.useHashTable = false; this.unknownEqFalse = false; this.parallel_safe = false; this.setParam = null; this.parParam = null; this.args = null; this.disabled_nodes = 0; this.startup_cost = 0; this.per_call_cost = 0; }
  static at(p: SubPlan, i: number): SubPlan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["subLinkType", 4, "e32", 0], ["testexpr", 8, "ptr", 0], ["paramIds", 16, "ptr", 0], ["plan_id", 24, "i32", 0], ["plan_name", 32, "ptr", 0], ["firstColType", 40, "u32", 0], ["firstColTypmod", 44, "i32", 0], ["firstColCollation", 48, "u32", 0], ["isInitPlan", 52, "bool", 0], ["useHashTable", 53, "bool", 0], ["unknownEqFalse", 54, "bool", 0], ["parallel_safe", 55, "bool", 0], ["setParam", 56, "ptr", 0], ["parParam", 64, "ptr", 0], ["args", 72, "ptr", 0], ["disabled_nodes", 80, "i32", 0], ["startup_cost", 88, "f64", 0], ["per_call_cost", 96, "f64", 0]];
}

/**
 * AlternativeSubPlan - expression node for a choice among SubPlans
 *
 * This is used only transiently during planning: by the time the plan
 * reaches the executor, all AlternativeSubPlan nodes have been removed.
 *
 * The subplans are given as a List so that the node definition need not
 * change if there's ever more than two alternatives.  For the moment,
 * though, there are always exactly two; and the first one is the fast-start
 * plan.
 */
export class AlternativeSubPlan extends bare(Expr) {
  /** SubPlan(s) with equivalent results */
  subplans: List = null;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.subplans = s.subplans; }
  $clear(): void { super.$clear(); this.subplans = null; }
  static at(p: AlternativeSubPlan, i: number): AlternativeSubPlan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["subplans", 8, "ptr", 0]];
}

export class FieldSelect extends bare(Expr) {
  /** input expression */
  arg: Expr = null;
  /** attribute number of field to extract */
  fieldnum$v: AttrNumber = 0;
  fieldnum$p: Arr<AttrNumber> = null;
  get fieldnum(): AttrNumber { const p = this.fieldnum$p; return p === null ? this.fieldnum$v : p[0]; }
  set fieldnum(v: AttrNumber) { const p = this.fieldnum$p; if (p === null) this.fieldnum$v = v; else p[0] = v; }
  get fieldnum$(): Arr<AttrNumber> { return (this.fieldnum$p ??= fieldBox(this.fieldnum$v, "i16")); }
  resulttype: Oid = 0;
  resulttypmod: number = 0;
  resultcollid: Oid = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.arg = s.arg; this.fieldnum = s.fieldnum; this.resulttype = s.resulttype; this.resulttypmod = s.resulttypmod; this.resultcollid = s.resultcollid; }
  $clear(): void { super.$clear(); this.arg = null; this.fieldnum = 0; this.resulttype = 0; this.resulttypmod = 0; this.resultcollid = 0; }
  static at(p: FieldSelect, i: number): FieldSelect { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["arg", 8, "ptr", 0], ["fieldnum", 16, "i16", 0], ["resulttype", 20, "u32", 0], ["resulttypmod", 24, "i32", 0], ["resultcollid", 28, "u32", 0]];
}

export class FieldStore extends bare(Expr) {
  /** input tuple value */
  arg: Expr = null;
  /** new value(s) for field(s) */
  newvals: List = null;
  fieldnums: List = null;
  resulttype: Oid = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.arg = s.arg; this.newvals = s.newvals; this.fieldnums = s.fieldnums; this.resulttype = s.resulttype; }
  $clear(): void { super.$clear(); this.arg = null; this.newvals = null; this.fieldnums = null; this.resulttype = 0; }
  static at(p: FieldStore, i: number): FieldStore { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["arg", 8, "ptr", 0], ["newvals", 16, "ptr", 0], ["fieldnums", 24, "ptr", 0], ["resulttype", 32, "u32", 0]];
}

export class RelabelType extends bare(Expr) {
  /** input expression */
  arg: Expr = null;
  /** output type of coercion expression */
  resulttype$v: Oid = 0;
  resulttype$p: Arr<Oid> = null;
  get resulttype(): Oid { const p = this.resulttype$p; return p === null ? this.resulttype$v : p[0]; }
  set resulttype(v: Oid) { const p = this.resulttype$p; if (p === null) this.resulttype$v = v; else p[0] = v; }
  get resulttype$(): Arr<Oid> { return (this.resulttype$p ??= fieldBox(this.resulttype$v, "u32")); }
  resulttypmod: number = 0;
  resultcollid: Oid = 0;
  relabelformat: CoercionForm = 0;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.arg = s.arg; this.resulttype = s.resulttype; this.resulttypmod = s.resulttypmod; this.resultcollid = s.resultcollid; this.relabelformat = s.relabelformat; this.location = s.location; }
  $clear(): void { super.$clear(); this.arg = null; this.resulttype = 0; this.resulttypmod = 0; this.resultcollid = 0; this.relabelformat = 0; this.location = 0; }
  static at(p: RelabelType, i: number): RelabelType { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["arg", 8, "ptr", 0], ["resulttype", 16, "u32", 0], ["resulttypmod", 20, "i32", 0], ["resultcollid", 24, "u32", 0], ["relabelformat", 28, "e32", 0], ["location", 32, "i32", 0]];
}

export class CoerceViaIO extends bare(Expr) {
  /** input expression */
  arg: Expr = null;
  /** output type of coercion */
  resulttype$v: Oid = 0;
  resulttype$p: Arr<Oid> = null;
  get resulttype(): Oid { const p = this.resulttype$p; return p === null ? this.resulttype$v : p[0]; }
  set resulttype(v: Oid) { const p = this.resulttype$p; if (p === null) this.resulttype$v = v; else p[0] = v; }
  get resulttype$(): Arr<Oid> { return (this.resulttype$p ??= fieldBox(this.resulttype$v, "u32")); }
  resultcollid: Oid = 0;
  coerceformat: CoercionForm = 0;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.arg = s.arg; this.resulttype = s.resulttype; this.resultcollid = s.resultcollid; this.coerceformat = s.coerceformat; this.location = s.location; }
  $clear(): void { super.$clear(); this.arg = null; this.resulttype = 0; this.resultcollid = 0; this.coerceformat = 0; this.location = 0; }
  static at(p: CoerceViaIO, i: number): CoerceViaIO { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["arg", 8, "ptr", 0], ["resulttype", 16, "u32", 0], ["resultcollid", 20, "u32", 0], ["coerceformat", 24, "e32", 0], ["location", 28, "i32", 0]];
}

export class ArrayCoerceExpr extends bare(Expr) {
  /** input expression (yields an array) */
  arg: Expr = null;
  /** expression representing per-element work */
  elemexpr: Expr = null;
  /** output type of coercion (an array type) */
  resulttype$v: Oid = 0;
  resulttype$p: Arr<Oid> = null;
  get resulttype(): Oid { const p = this.resulttype$p; return p === null ? this.resulttype$v : p[0]; }
  set resulttype(v: Oid) { const p = this.resulttype$p; if (p === null) this.resulttype$v = v; else p[0] = v; }
  get resulttype$(): Arr<Oid> { return (this.resulttype$p ??= fieldBox(this.resulttype$v, "u32")); }
  resulttypmod: number = 0;
  resultcollid: Oid = 0;
  coerceformat: CoercionForm = 0;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.arg = s.arg; this.elemexpr = s.elemexpr; this.resulttype = s.resulttype; this.resulttypmod = s.resulttypmod; this.resultcollid = s.resultcollid; this.coerceformat = s.coerceformat; this.location = s.location; }
  $clear(): void { super.$clear(); this.arg = null; this.elemexpr = null; this.resulttype = 0; this.resulttypmod = 0; this.resultcollid = 0; this.coerceformat = 0; this.location = 0; }
  static at(p: ArrayCoerceExpr, i: number): ArrayCoerceExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["arg", 8, "ptr", 0], ["elemexpr", 16, "ptr", 0], ["resulttype", 24, "u32", 0], ["resulttypmod", 28, "i32", 0], ["resultcollid", 32, "u32", 0], ["coerceformat", 36, "e32", 0], ["location", 40, "i32", 0]];
}

export class ConvertRowtypeExpr extends bare(Expr) {
  /** input expression */
  arg: Expr = null;
  /** output type (always a composite type) */
  resulttype$v: Oid = 0;
  resulttype$p: Arr<Oid> = null;
  get resulttype(): Oid { const p = this.resulttype$p; return p === null ? this.resulttype$v : p[0]; }
  set resulttype(v: Oid) { const p = this.resulttype$p; if (p === null) this.resulttype$v = v; else p[0] = v; }
  get resulttype$(): Arr<Oid> { return (this.resulttype$p ??= fieldBox(this.resulttype$v, "u32")); }
  convertformat: CoercionForm = 0;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.arg = s.arg; this.resulttype = s.resulttype; this.convertformat = s.convertformat; this.location = s.location; }
  $clear(): void { super.$clear(); this.arg = null; this.resulttype = 0; this.convertformat = 0; this.location = 0; }
  static at(p: ConvertRowtypeExpr, i: number): ConvertRowtypeExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["arg", 8, "ptr", 0], ["resulttype", 16, "u32", 0], ["convertformat", 20, "e32", 0], ["location", 24, "i32", 0]];
}

/**
 * CollateExpr - COLLATE
 *
 * The planner replaces CollateExpr with RelabelType during expression
 * preprocessing, so execution never sees a CollateExpr.
 */
export class CollateExpr extends bare(Expr) {
  /** input expression */
  arg: Expr = null;
  /** collation's OID */
  collOid$v: Oid = 0;
  collOid$p: Arr<Oid> = null;
  get collOid(): Oid { const p = this.collOid$p; return p === null ? this.collOid$v : p[0]; }
  set collOid(v: Oid) { const p = this.collOid$p; if (p === null) this.collOid$v = v; else p[0] = v; }
  get collOid$(): Arr<Oid> { return (this.collOid$p ??= fieldBox(this.collOid$v, "u32")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.arg = s.arg; this.collOid = s.collOid; this.location = s.location; }
  $clear(): void { super.$clear(); this.arg = null; this.collOid = 0; this.location = 0; }
  static at(p: CollateExpr, i: number): CollateExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["arg", 8, "ptr", 0], ["collOid", 16, "u32", 0], ["location", 20, "i32", 0]];
}

/**
 * CaseExpr - a CASE expression
 *
 * We support two distinct forms of CASE expression:
 *   CASE WHEN boolexpr THEN expr [ WHEN boolexpr THEN expr ... ]
 *   CASE testexpr WHEN compexpr THEN expr [ WHEN compexpr THEN expr ... ]
 * These are distinguishable by the "arg" field being NULL in the first case
 * and the testexpr in the second case.
 *
 * In the raw grammar output for the second form, the condition expressions
 * of the WHEN clauses are just the comparison values.  Parse analysis
 * converts these to valid boolean expressions of the form
 *   CaseTestExpr '=' compexpr
 * where the CaseTestExpr node is a placeholder that emits the correct
 * value at runtime.  This structure is used so that the testexpr need be
 * evaluated only once.  Note that after parse analysis, the condition
 * expressions always yield boolean.
 *
 * Note: we can test whether a CaseExpr has been through parse analysis
 * yet by checking whether casetype is InvalidOid or not.
 */
export class CaseExpr extends bare(Expr) {
  casetype: Oid = 0;
  casecollid: Oid = 0;
  /** implicit equality comparison argument */
  arg: Expr = null;
  /** the arguments (list of WHEN clauses) */
  args: List = null;
  /** the default result (ELSE clause) */
  defresult: Expr = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.casetype = s.casetype; this.casecollid = s.casecollid; this.arg = s.arg; this.args = s.args; this.defresult = s.defresult; this.location = s.location; }
  $clear(): void { super.$clear(); this.casetype = 0; this.casecollid = 0; this.arg = null; this.args = null; this.defresult = null; this.location = 0; }
  static at(p: CaseExpr, i: number): CaseExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["casetype", 4, "u32", 0], ["casecollid", 8, "u32", 0], ["arg", 16, "ptr", 0], ["args", 24, "ptr", 0], ["defresult", 32, "ptr", 0], ["location", 40, "i32", 0]];
}

/** CaseWhen - one arm of a CASE expression */
export class CaseWhen extends bare(Expr) {
  /** condition expression */
  expr: Expr = null;
  /** substitution result */
  result: Expr = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.expr = s.expr; this.result = s.result; this.location = s.location; }
  $clear(): void { super.$clear(); this.expr = null; this.result = null; this.location = 0; }
  static at(p: CaseWhen, i: number): CaseWhen { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["expr", 8, "ptr", 0], ["result", 16, "ptr", 0], ["location", 24, "i32", 0]];
}

/**
 * Placeholder node for the test value to be processed by a CASE expression.
 * This is effectively like a Param, but can be implemented more simply
 * since we need only one replacement value at a time.
 *
 * We also abuse this node type for some other purposes, including:
 * * Placeholder for the current array element value in ArrayCoerceExpr;
 *   see build_coercion_expression().
 * * Nested FieldStore/SubscriptingRef assignment expressions in INSERT/UPDATE;
 *   see transformAssignmentIndirection().
 * * Placeholder for intermediate results in some SQL/JSON expression nodes,
 *   such as JsonConstructorExpr.
 *
 * The uses in CaseExpr, ArrayCoerceExpr, and JsonConstructorExpr are safe
 * only to the extent that there is not any other such node between the
 * value source node and its child CaseTestExpr(s).  This is true in the
 * parse analysis output, but the planner's constant-folding of simple CASE
 * and its function-inlining logic have to be careful not to break it.
 *
 * The nested-assignment-expression case is safe because the only node types
 * that can be above such CaseTestExprs are FieldStore and SubscriptingRef.
 */
export class CaseTestExpr extends bare(Expr) {
  /** type for substituted value */
  typeId$v: Oid = 0;
  typeId$p: Arr<Oid> = null;
  get typeId(): Oid { const p = this.typeId$p; return p === null ? this.typeId$v : p[0]; }
  set typeId(v: Oid) { const p = this.typeId$p; if (p === null) this.typeId$v = v; else p[0] = v; }
  get typeId$(): Arr<Oid> { return (this.typeId$p ??= fieldBox(this.typeId$v, "u32")); }
  typeMod: number = 0;
  collation: Oid = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.typeId = s.typeId; this.typeMod = s.typeMod; this.collation = s.collation; }
  $clear(): void { super.$clear(); this.typeId = 0; this.typeMod = 0; this.collation = 0; }
  static at(p: CaseTestExpr, i: number): CaseTestExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["typeId", 4, "u32", 0], ["typeMod", 8, "i32", 0], ["collation", 12, "u32", 0]];
}

/**
 * ArrayExpr - an ARRAY[] expression
 *
 * Note: if multidims is false, the constituent expressions all yield the
 * scalar type identified by element_typeid.  If multidims is true, the
 * constituent expressions all yield arrays of element_typeid (ie, the same
 * type as array_typeid); at runtime we must check for compatible subscripts.
 */
export class ArrayExpr extends bare(Expr) {
  array_typeid: Oid = 0;
  array_collid: Oid = 0;
  element_typeid: Oid = 0;
  elements: List = null;
  multidims: boolean = false;
  list_start: ParseLoc = 0;
  list_end: ParseLoc = 0;
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.array_typeid = s.array_typeid; this.array_collid = s.array_collid; this.element_typeid = s.element_typeid; this.elements = s.elements; this.multidims = s.multidims; this.list_start = s.list_start; this.list_end = s.list_end; this.location = s.location; }
  $clear(): void { super.$clear(); this.array_typeid = 0; this.array_collid = 0; this.element_typeid = 0; this.elements = null; this.multidims = false; this.list_start = 0; this.list_end = 0; this.location = 0; }
  static at(p: ArrayExpr, i: number): ArrayExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["array_typeid", 4, "u32", 0], ["array_collid", 8, "u32", 0], ["element_typeid", 12, "u32", 0], ["elements", 16, "ptr", 0], ["multidims", 24, "bool", 0], ["list_start", 28, "i32", 0], ["list_end", 32, "i32", 0], ["location", 36, "i32", 0]];
}

/**
 * RowExpr - a ROW() expression
 *
 * Note: the list of fields must have a one-for-one correspondence with
 * physical fields of the associated rowtype, although it is okay for it
 * to be shorter than the rowtype.  That is, the N'th list element must
 * match up with the N'th physical field.  When the N'th physical field
 * is a dropped column (attisdropped) then the N'th list element can just
 * be a NULL constant.  (This case can only occur for named composite types,
 * not RECORD types, since those are built from the RowExpr itself rather
 * than vice versa.)  It is important not to assume that length(args) is
 * the same as the number of columns logically present in the rowtype.
 *
 * colnames provides field names if the ROW() result is of type RECORD.
 * Names *must* be provided if row_typeid is RECORDOID; but if it is a
 * named composite type, colnames will be ignored in favor of using the
 * type's cataloged field names, so colnames should be NIL.  Like the
 * args list, colnames is defined to be one-for-one with physical fields
 * of the rowtype (although dropped columns shouldn't appear in the
 * RECORD case, so this fine point is currently moot).
 */
export class RowExpr extends bare(Expr) {
  /** the fields */
  args: List = null;
  row_typeid: Oid = 0;
  row_format: CoercionForm = 0;
  colnames: List = null;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.args = s.args; this.row_typeid = s.row_typeid; this.row_format = s.row_format; this.colnames = s.colnames; this.location = s.location; }
  $clear(): void { super.$clear(); this.args = null; this.row_typeid = 0; this.row_format = 0; this.colnames = null; this.location = 0; }
  static at(p: RowExpr, i: number): RowExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["args", 8, "ptr", 0], ["row_typeid", 16, "u32", 0], ["row_format", 20, "e32", 0], ["colnames", 24, "ptr", 0], ["location", 32, "i32", 0]];
}

/**
 * RowCompareExpr - row-wise comparison, such as (a, b) <= (1, 2)
 *
 * We support row comparison for any operator that can be determined to
 * act like =, <>, <, <=, >, or >= (we determine this by looking for the
 * operator in btree opfamilies).  Note that the same operator name might
 * map to a different operator for each pair of row elements, since the
 * element datatypes can vary.
 *
 * A RowCompareExpr node is only generated for the < <= > >= cases;
 * the = and <> cases are translated to simple AND or OR combinations
 * of the pairwise comparisons.
 */
export class RowCompareExpr extends bare(Expr) {
  cmptype$v: CompareType = 0;
  cmptype$p: Arr<CompareType> = null;
  get cmptype(): CompareType { const p = this.cmptype$p; return p === null ? this.cmptype$v : p[0]; }
  set cmptype(v: CompareType) { const p = this.cmptype$p; if (p === null) this.cmptype$v = v; else p[0] = v; }
  get cmptype$(): Arr<CompareType> { return (this.cmptype$p ??= fieldBox(this.cmptype$v, "e32")); }
  opnos: List = null;
  opfamilies: List = null;
  inputcollids: List = null;
  largs: List = null;
  rargs: List = null;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.cmptype = s.cmptype; this.opnos = s.opnos; this.opfamilies = s.opfamilies; this.inputcollids = s.inputcollids; this.largs = s.largs; this.rargs = s.rargs; }
  $clear(): void { super.$clear(); this.cmptype = 0; this.opnos = null; this.opfamilies = null; this.inputcollids = null; this.largs = null; this.rargs = null; }
  static at(p: RowCompareExpr, i: number): RowCompareExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["cmptype", 4, "e32", 0], ["opnos", 8, "ptr", 0], ["opfamilies", 16, "ptr", 0], ["inputcollids", 24, "ptr", 0], ["largs", 32, "ptr", 0], ["rargs", 40, "ptr", 0]];
}

/** CoalesceExpr - a COALESCE expression */
export class CoalesceExpr extends bare(Expr) {
  coalescetype: Oid = 0;
  coalescecollid: Oid = 0;
  args: List = null;
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.coalescetype = s.coalescetype; this.coalescecollid = s.coalescecollid; this.args = s.args; this.location = s.location; }
  $clear(): void { super.$clear(); this.coalescetype = 0; this.coalescecollid = 0; this.args = null; this.location = 0; }
  static at(p: CoalesceExpr, i: number): CoalesceExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["coalescetype", 4, "u32", 0], ["coalescecollid", 8, "u32", 0], ["args", 16, "ptr", 0], ["location", 24, "i32", 0]];
}

export class MinMaxExpr extends bare(Expr) {
  minmaxtype: Oid = 0;
  minmaxcollid: Oid = 0;
  inputcollid: Oid = 0;
  op$v: MinMaxOp = 0;
  op$p: Arr<MinMaxOp> = null;
  get op(): MinMaxOp { const p = this.op$p; return p === null ? this.op$v : p[0]; }
  set op(v: MinMaxOp) { const p = this.op$p; if (p === null) this.op$v = v; else p[0] = v; }
  get op$(): Arr<MinMaxOp> { return (this.op$p ??= fieldBox(this.op$v, "e32")); }
  args: List = null;
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.minmaxtype = s.minmaxtype; this.minmaxcollid = s.minmaxcollid; this.inputcollid = s.inputcollid; this.op = s.op; this.args = s.args; this.location = s.location; }
  $clear(): void { super.$clear(); this.minmaxtype = 0; this.minmaxcollid = 0; this.inputcollid = 0; this.op = 0; this.args = null; this.location = 0; }
  static at(p: MinMaxExpr, i: number): MinMaxExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["minmaxtype", 4, "u32", 0], ["minmaxcollid", 8, "u32", 0], ["inputcollid", 12, "u32", 0], ["op", 16, "e32", 0], ["args", 24, "ptr", 0], ["location", 32, "i32", 0]];
}

export class SQLValueFunction extends bare(Expr) {
  /** which function this is */
  op$v: SQLValueFunctionOp = 0;
  op$p: Arr<SQLValueFunctionOp> = null;
  get op(): SQLValueFunctionOp { const p = this.op$p; return p === null ? this.op$v : p[0]; }
  set op(v: SQLValueFunctionOp) { const p = this.op$p; if (p === null) this.op$v = v; else p[0] = v; }
  get op$(): Arr<SQLValueFunctionOp> { return (this.op$p ??= fieldBox(this.op$v, "e32")); }
  type_: Oid = 0;
  typmod$v: number = 0;
  typmod$p: Arr<number> = null;
  get typmod(): number { const p = this.typmod$p; return p === null ? this.typmod$v : p[0]; }
  set typmod(v: number) { const p = this.typmod$p; if (p === null) this.typmod$v = v; else p[0] = v; }
  get typmod$(): Arr<number> { return (this.typmod$p ??= fieldBox(this.typmod$v, "i32")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.op = s.op; this.type_ = s.type_; this.typmod = s.typmod; this.location = s.location; }
  $clear(): void { super.$clear(); this.op = 0; this.type_ = 0; this.typmod = 0; this.location = 0; }
  static at(p: SQLValueFunction, i: number): SQLValueFunction { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 20;
  static $layout: Layout = [["op", 4, "e32", 0], ["type_", 8, "u32", 0], ["typmod", 12, "i32", 0], ["location", 16, "i32", 0]];
}

export class XmlExpr extends bare(Expr) {
  op$v: XmlExprOp = 0;
  op$p: Arr<XmlExprOp> = null;
  get op(): XmlExprOp { const p = this.op$p; return p === null ? this.op$v : p[0]; }
  set op(v: XmlExprOp) { const p = this.op$p; if (p === null) this.op$v = v; else p[0] = v; }
  get op$(): Arr<XmlExprOp> { return (this.op$p ??= fieldBox(this.op$v, "e32")); }
  name: Ptr = null;
  named_args: List = null;
  arg_names: List = null;
  args: List = null;
  xmloption: XmlOptionType = 0;
  indent$v: boolean = false;
  indent$p: Arr<boolean> = null;
  get indent(): boolean { const p = this.indent$p; return p === null ? this.indent$v : p[0]; }
  set indent(v: boolean) { const p = this.indent$p; if (p === null) this.indent$v = v; else p[0] = v; }
  get indent$(): Arr<boolean> { return (this.indent$p ??= fieldBox(this.indent$v, "bool")); }
  type_: Oid = 0;
  typmod: number = 0;
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.op = s.op; this.name = s.name; this.named_args = s.named_args; this.arg_names = s.arg_names; this.args = s.args; this.xmloption = s.xmloption; this.indent = s.indent; this.type_ = s.type_; this.typmod = s.typmod; this.location = s.location; }
  $clear(): void { super.$clear(); this.op = 0; this.name = null; this.named_args = null; this.arg_names = null; this.args = null; this.xmloption = 0; this.indent = false; this.type_ = 0; this.typmod = 0; this.location = 0; }
  static at(p: XmlExpr, i: number): XmlExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["op", 4, "e32", 0], ["name", 8, "ptr", 0], ["named_args", 16, "ptr", 0], ["arg_names", 24, "ptr", 0], ["args", 32, "ptr", 0], ["xmloption", 40, "e32", 0], ["indent", 44, "bool", 0], ["type_", 48, "u32", 0], ["typmod", 52, "i32", 0], ["location", 56, "i32", 0]];
}

/**
 * JsonFormat -
 *   representation of JSON FORMAT clause
 */
export class JsonFormat extends Struct {
  type: NodeTag = 0;
  /** format type */
  format_type$v: JsonFormatType = 0;
  format_type$p: Arr<JsonFormatType> = null;
  get format_type(): JsonFormatType { const p = this.format_type$p; return p === null ? this.format_type$v : p[0]; }
  set format_type(v: JsonFormatType) { const p = this.format_type$p; if (p === null) this.format_type$v = v; else p[0] = v; }
  get format_type$(): Arr<JsonFormatType> { return (this.format_type$p ??= fieldBox(this.format_type$v, "e32")); }
  /** JSON encoding */
  encoding$v: JsonEncoding = 0;
  encoding$p: Arr<JsonEncoding> = null;
  get encoding(): JsonEncoding { const p = this.encoding$p; return p === null ? this.encoding$v : p[0]; }
  set encoding(v: JsonEncoding) { const p = this.encoding$p; if (p === null) this.encoding$v = v; else p[0] = v; }
  get encoding$(): Arr<JsonEncoding> { return (this.encoding$p ??= fieldBox(this.encoding$v, "e32")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.format_type = s.format_type; this.encoding = s.encoding; this.location = s.location; }
  $clear(): void { this.type = 0; this.format_type = 0; this.encoding = 0; this.location = 0; }
  static at(p: JsonFormat, i: number): JsonFormat { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["format_type", 4, "e32", 0], ["encoding", 8, "e32", 0], ["location", 12, "i32", 0]];
}

/**
 * JsonReturning -
 *   transformed representation of JSON RETURNING clause
 */
export class JsonReturning extends Struct {
  type: NodeTag = 0;
  /** output JSON format */
  format: JsonFormat = null;
  /** target type Oid */
  typid$v: Oid = 0;
  typid$p: Arr<Oid> = null;
  get typid(): Oid { const p = this.typid$p; return p === null ? this.typid$v : p[0]; }
  set typid(v: Oid) { const p = this.typid$p; if (p === null) this.typid$v = v; else p[0] = v; }
  get typid$(): Arr<Oid> { return (this.typid$p ??= fieldBox(this.typid$v, "u32")); }
  /** target type modifier */
  typmod$v: number = 0;
  typmod$p: Arr<number> = null;
  get typmod(): number { const p = this.typmod$p; return p === null ? this.typmod$v : p[0]; }
  set typmod(v: number) { const p = this.typmod$p; if (p === null) this.typmod$v = v; else p[0] = v; }
  get typmod$(): Arr<number> { return (this.typmod$p ??= fieldBox(this.typmod$v, "i32")); }
  $copy(s: any): void { this.type = s.type; this.format = s.format; this.typid = s.typid; this.typmod = s.typmod; }
  $clear(): void { this.type = 0; this.format = null; this.typid = 0; this.typmod = 0; }
  static at(p: JsonReturning, i: number): JsonReturning { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["format", 8, "ptr", 0], ["typid", 16, "u32", 0], ["typmod", 20, "i32", 0]];
}

/**
 * JsonValueExpr -
 *   representation of JSON value expression (expr [FORMAT JsonFormat])
 *
 * raw_expr is the user-specified value, while formatted_expr is the value
 * obtained by coercing raw_expr to the type required by either the FORMAT
 * clause or an enclosing node's RETURNING clause.
 *
 * When deparsing a JsonValueExpr, get_rule_expr() prints raw_expr. However,
 * during the evaluation of a JsonValueExpr, the value of formatted_expr
 * takes precedence over that of raw_expr.
 */
export class JsonValueExpr extends Struct {
  type: NodeTag = 0;
  /** user-specified expression */
  raw_expr: Expr = null;
  /** coerced formatted expression */
  formatted_expr: Expr = null;
  /** FORMAT clause, if specified */
  format: JsonFormat = null;
  $copy(s: any): void { this.type = s.type; this.raw_expr = s.raw_expr; this.formatted_expr = s.formatted_expr; this.format = s.format; }
  $clear(): void { this.type = 0; this.raw_expr = null; this.formatted_expr = null; this.format = null; }
  static at(p: JsonValueExpr, i: number): JsonValueExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["raw_expr", 8, "ptr", 0], ["formatted_expr", 16, "ptr", 0], ["format", 24, "ptr", 0]];
}

/**
 * JsonConstructorExpr -
 *   wrapper over FuncExpr/Aggref/WindowFunc for SQL/JSON constructors
 *
 * func is the executable expression:
 * - Aggref/WindowFunc for JSON_OBJECTAGG/JSON_ARRAYAGG,
 * - CoalesceExpr for JSON_ARRAY_QUERY,
 * - NULL for other types (the executor calls the underlying json[b]_xxx()
 *   functions directly).
 *
 * orig_query holds the user's original subquery for JSON_ARRAY(query), used
 * only by ruleutils.c for deparsing; it is not walked because func is
 * authoritative for all other purposes.
 *
 * format likewise holds the input FORMAT clause of JSON_ARRAY(query), which
 * is otherwise only represented inside func; it is used only by ruleutils.c
 * for deparsing.
 */
export class JsonConstructorExpr extends bare(Expr) {
  /** constructor type */
  type_$v: JsonConstructorType = 0;
  type_$p: Arr<JsonConstructorType> = null;
  get type_(): JsonConstructorType { const p = this.type_$p; return p === null ? this.type_$v : p[0]; }
  set type_(v: JsonConstructorType) { const p = this.type_$p; if (p === null) this.type_$v = v; else p[0] = v; }
  get type_$(): Arr<JsonConstructorType> { return (this.type_$p ??= fieldBox(this.type_$v, "e32")); }
  args: List = null;
  /** executable expression or NULL */
  func: Expr = null;
  /** coercion to RETURNING type */
  coercion: Expr = null;
  /** RETURNING clause */
  returning: JsonReturning = null;
  /** original subquery for deparsing */
  orig_query: Node = null;
  /** input FORMAT for JSON_ARRAY(query) */
  format: JsonFormat = null;
  /** ABSENT ON NULL? */
  absent_on_null$v: boolean = false;
  absent_on_null$p: Arr<boolean> = null;
  get absent_on_null(): boolean { const p = this.absent_on_null$p; return p === null ? this.absent_on_null$v : p[0]; }
  set absent_on_null(v: boolean) { const p = this.absent_on_null$p; if (p === null) this.absent_on_null$v = v; else p[0] = v; }
  get absent_on_null$(): Arr<boolean> { return (this.absent_on_null$p ??= fieldBox(this.absent_on_null$v, "bool")); }
  /** WITH UNIQUE KEYS? (JSON_OBJECT[AGG] only) */
  unique$v: boolean = false;
  unique$p: Arr<boolean> = null;
  get unique(): boolean { const p = this.unique$p; return p === null ? this.unique$v : p[0]; }
  set unique(v: boolean) { const p = this.unique$p; if (p === null) this.unique$v = v; else p[0] = v; }
  get unique$(): Arr<boolean> { return (this.unique$p ??= fieldBox(this.unique$v, "bool")); }
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.type_ = s.type_; this.args = s.args; this.func = s.func; this.coercion = s.coercion; this.returning = s.returning; this.orig_query = s.orig_query; this.format = s.format; this.absent_on_null = s.absent_on_null; this.unique = s.unique; this.location = s.location; }
  $clear(): void { super.$clear(); this.type_ = 0; this.args = null; this.func = null; this.coercion = null; this.returning = null; this.orig_query = null; this.format = null; this.absent_on_null = false; this.unique = false; this.location = 0; }
  static at(p: JsonConstructorExpr, i: number): JsonConstructorExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["type_", 4, "e32", 0], ["args", 8, "ptr", 0], ["func", 16, "ptr", 0], ["coercion", 24, "ptr", 0], ["returning", 32, "ptr", 0], ["orig_query", 40, "ptr", 0], ["format", 48, "ptr", 0], ["absent_on_null", 56, "bool", 0], ["unique", 57, "bool", 0], ["location", 60, "i32", 0]];
}

/**
 * JsonIsPredicate -
 *   representation of IS JSON predicate
 */
export class JsonIsPredicate extends Struct {
  type: NodeTag = 0;
  /** subject expression */
  expr: Node = null;
  /** FORMAT clause, if specified */
  format: JsonFormat = null;
  /** JSON item type */
  item_type$v: JsonValueType = 0;
  item_type$p: Arr<JsonValueType> = null;
  get item_type(): JsonValueType { const p = this.item_type$p; return p === null ? this.item_type$v : p[0]; }
  set item_type(v: JsonValueType) { const p = this.item_type$p; if (p === null) this.item_type$v = v; else p[0] = v; }
  get item_type$(): Arr<JsonValueType> { return (this.item_type$p ??= fieldBox(this.item_type$v, "e32")); }
  /** check key uniqueness? */
  unique_keys$v: boolean = false;
  unique_keys$p: Arr<boolean> = null;
  get unique_keys(): boolean { const p = this.unique_keys$p; return p === null ? this.unique_keys$v : p[0]; }
  set unique_keys(v: boolean) { const p = this.unique_keys$p; if (p === null) this.unique_keys$v = v; else p[0] = v; }
  get unique_keys$(): Arr<boolean> { return (this.unique_keys$p ??= fieldBox(this.unique_keys$v, "bool")); }
  /** base type of the subject expression */
  exprBaseType$v: Oid = 0;
  exprBaseType$p: Arr<Oid> = null;
  get exprBaseType(): Oid { const p = this.exprBaseType$p; return p === null ? this.exprBaseType$v : p[0]; }
  set exprBaseType(v: Oid) { const p = this.exprBaseType$p; if (p === null) this.exprBaseType$v = v; else p[0] = v; }
  get exprBaseType$(): Arr<Oid> { return (this.exprBaseType$p ??= fieldBox(this.exprBaseType$v, "u32")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.expr = s.expr; this.format = s.format; this.item_type = s.item_type; this.unique_keys = s.unique_keys; this.exprBaseType = s.exprBaseType; this.location = s.location; }
  $clear(): void { this.type = 0; this.expr = null; this.format = null; this.item_type = 0; this.unique_keys = false; this.exprBaseType = 0; this.location = 0; }
  static at(p: JsonIsPredicate, i: number): JsonIsPredicate { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["expr", 8, "ptr", 0], ["format", 16, "ptr", 0], ["item_type", 24, "e32", 0], ["unique_keys", 28, "bool", 0], ["exprBaseType", 32, "u32", 0], ["location", 36, "i32", 0]];
}

/**
 * JsonBehavior
 *   Specifications for ON ERROR / ON EMPTY behaviors of SQL/JSON
 *   query functions specified by a JsonExpr
 *
 * 'expr' is the expression to emit when a given behavior (EMPTY or ERROR)
 * occurs on evaluating the SQL/JSON query function.  'coerce' is set to true
 * if 'expr' isn't already of the expected target type given by
 * JsonExpr.returning.
 */
export class JsonBehavior extends Struct {
  type: NodeTag = 0;
  btype$v: JsonBehaviorType = 0;
  btype$p: Arr<JsonBehaviorType> = null;
  get btype(): JsonBehaviorType { const p = this.btype$p; return p === null ? this.btype$v : p[0]; }
  set btype(v: JsonBehaviorType) { const p = this.btype$p; if (p === null) this.btype$v = v; else p[0] = v; }
  get btype$(): Arr<JsonBehaviorType> { return (this.btype$p ??= fieldBox(this.btype$v, "e32")); }
  expr: Node = null;
  coerce$v: boolean = false;
  coerce$p: Arr<boolean> = null;
  get coerce(): boolean { const p = this.coerce$p; return p === null ? this.coerce$v : p[0]; }
  set coerce(v: boolean) { const p = this.coerce$p; if (p === null) this.coerce$v = v; else p[0] = v; }
  get coerce$(): Arr<boolean> { return (this.coerce$p ??= fieldBox(this.coerce$v, "bool")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.btype = s.btype; this.expr = s.expr; this.coerce = s.coerce; this.location = s.location; }
  $clear(): void { this.type = 0; this.btype = 0; this.expr = null; this.coerce = false; this.location = 0; }
  static at(p: JsonBehavior, i: number): JsonBehavior { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["btype", 4, "e32", 0], ["expr", 8, "ptr", 0], ["coerce", 16, "bool", 0], ["location", 20, "i32", 0]];
}

/**
 * JsonExpr -
 *   Transformed representation of JSON_VALUE(), JSON_QUERY(), and
 *   JSON_EXISTS()
 */
export class JsonExpr extends bare(Expr) {
  op$v: JsonExprOp = 0;
  op$p: Arr<JsonExprOp> = null;
  get op(): JsonExprOp { const p = this.op$p; return p === null ? this.op$v : p[0]; }
  set op(v: JsonExprOp) { const p = this.op$p; if (p === null) this.op$v = v; else p[0] = v; }
  get op$(): Arr<JsonExprOp> { return (this.op$p ??= fieldBox(this.op$v, "e32")); }
  column_name: Ptr = null;
  formatted_expr: Node = null;
  format: JsonFormat = null;
  path_spec: Node = null;
  returning: JsonReturning = null;
  passing_names$v: List = null;
  passing_names$p: Arr<List> = null;
  get passing_names(): List { const p = this.passing_names$p; return p === null ? this.passing_names$v : p[0]; }
  set passing_names(v: List) { const p = this.passing_names$p; if (p === null) this.passing_names$v = v; else p[0] = v; }
  get passing_names$(): Arr<List> { return (this.passing_names$p ??= fieldBox(this.passing_names$v, "ptr")); }
  passing_values$v: List = null;
  passing_values$p: Arr<List> = null;
  get passing_values(): List { const p = this.passing_values$p; return p === null ? this.passing_values$v : p[0]; }
  set passing_values(v: List) { const p = this.passing_values$p; if (p === null) this.passing_values$v = v; else p[0] = v; }
  get passing_values$(): Arr<List> { return (this.passing_values$p ??= fieldBox(this.passing_values$v, "ptr")); }
  on_empty: JsonBehavior = null;
  on_error: JsonBehavior = null;
  use_io_coercion$v: boolean = false;
  use_io_coercion$p: Arr<boolean> = null;
  get use_io_coercion(): boolean { const p = this.use_io_coercion$p; return p === null ? this.use_io_coercion$v : p[0]; }
  set use_io_coercion(v: boolean) { const p = this.use_io_coercion$p; if (p === null) this.use_io_coercion$v = v; else p[0] = v; }
  get use_io_coercion$(): Arr<boolean> { return (this.use_io_coercion$p ??= fieldBox(this.use_io_coercion$v, "bool")); }
  use_json_coercion$v: boolean = false;
  use_json_coercion$p: Arr<boolean> = null;
  get use_json_coercion(): boolean { const p = this.use_json_coercion$p; return p === null ? this.use_json_coercion$v : p[0]; }
  set use_json_coercion(v: boolean) { const p = this.use_json_coercion$p; if (p === null) this.use_json_coercion$v = v; else p[0] = v; }
  get use_json_coercion$(): Arr<boolean> { return (this.use_json_coercion$p ??= fieldBox(this.use_json_coercion$v, "bool")); }
  wrapper$v: JsonWrapper = 0;
  wrapper$p: Arr<JsonWrapper> = null;
  get wrapper(): JsonWrapper { const p = this.wrapper$p; return p === null ? this.wrapper$v : p[0]; }
  set wrapper(v: JsonWrapper) { const p = this.wrapper$p; if (p === null) this.wrapper$v = v; else p[0] = v; }
  get wrapper$(): Arr<JsonWrapper> { return (this.wrapper$p ??= fieldBox(this.wrapper$v, "e32")); }
  omit_quotes$v: boolean = false;
  omit_quotes$p: Arr<boolean> = null;
  get omit_quotes(): boolean { const p = this.omit_quotes$p; return p === null ? this.omit_quotes$v : p[0]; }
  set omit_quotes(v: boolean) { const p = this.omit_quotes$p; if (p === null) this.omit_quotes$v = v; else p[0] = v; }
  get omit_quotes$(): Arr<boolean> { return (this.omit_quotes$p ??= fieldBox(this.omit_quotes$v, "bool")); }
  collation$v: Oid = 0;
  collation$p: Arr<Oid> = null;
  get collation(): Oid { const p = this.collation$p; return p === null ? this.collation$v : p[0]; }
  set collation(v: Oid) { const p = this.collation$p; if (p === null) this.collation$v = v; else p[0] = v; }
  get collation$(): Arr<Oid> { return (this.collation$p ??= fieldBox(this.collation$v, "u32")); }
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.op = s.op; this.column_name = s.column_name; this.formatted_expr = s.formatted_expr; this.format = s.format; this.path_spec = s.path_spec; this.returning = s.returning; this.passing_names = s.passing_names; this.passing_values = s.passing_values; this.on_empty = s.on_empty; this.on_error = s.on_error; this.use_io_coercion = s.use_io_coercion; this.use_json_coercion = s.use_json_coercion; this.wrapper = s.wrapper; this.omit_quotes = s.omit_quotes; this.collation = s.collation; this.location = s.location; }
  $clear(): void { super.$clear(); this.op = 0; this.column_name = null; this.formatted_expr = null; this.format = null; this.path_spec = null; this.returning = null; this.passing_names = null; this.passing_values = null; this.on_empty = null; this.on_error = null; this.use_io_coercion = false; this.use_json_coercion = false; this.wrapper = 0; this.omit_quotes = false; this.collation = 0; this.location = 0; }
  static at(p: JsonExpr, i: number): JsonExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["op", 4, "e32", 0], ["column_name", 8, "ptr", 0], ["formatted_expr", 16, "ptr", 0], ["format", 24, "ptr", 0], ["path_spec", 32, "ptr", 0], ["returning", 40, "ptr", 0], ["passing_names", 48, "ptr", 0], ["passing_values", 56, "ptr", 0], ["on_empty", 64, "ptr", 0], ["on_error", 72, "ptr", 0], ["use_io_coercion", 80, "bool", 0], ["use_json_coercion", 81, "bool", 0], ["wrapper", 84, "e32", 0], ["omit_quotes", 88, "bool", 0], ["collation", 92, "u32", 0], ["location", 96, "i32", 0]];
}

/**
 * JsonTablePath
 *   A JSON path expression to be computed as part of evaluating
 *   a JSON_TABLE plan node
 */
export class JsonTablePath extends Struct {
  type: NodeTag = 0;
  value: Const = null;
  name: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.value = s.value; this.name = s.name; }
  $clear(): void { this.type = 0; this.value = null; this.name = null; }
  static at(p: JsonTablePath, i: number): JsonTablePath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["value", 8, "ptr", 0], ["name", 16, "ptr", 0]];
}

/**
 * JsonTablePlan -
 *   Abstract class to represent different types of JSON_TABLE "plans".
 *   A plan is used to generate a "row pattern" value by evaluating a JSON
 *   path expression against an input JSON document, which is then used for
 *   populating JSON_TABLE() columns
 */
export class JsonTablePlan extends Struct {
  type: NodeTag = 0;
  $copy(s: any): void { this.type = s.type; }
  $clear(): void { this.type = 0; }
  static at(p: JsonTablePlan, i: number): JsonTablePlan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["type", 0, "e32", 0]];
}

/**
 * JSON_TABLE plan to evaluate a JSON path expression and NESTED paths, if
 * any.
 */
export class JsonTablePathScan extends bare(JsonTablePlan) {
  path: JsonTablePath = null;
  errorOnError$v: boolean = false;
  errorOnError$p: Arr<boolean> = null;
  get errorOnError(): boolean { const p = this.errorOnError$p; return p === null ? this.errorOnError$v : p[0]; }
  set errorOnError(v: boolean) { const p = this.errorOnError$p; if (p === null) this.errorOnError$v = v; else p[0] = v; }
  get errorOnError$(): Arr<boolean> { return (this.errorOnError$p ??= fieldBox(this.errorOnError$v, "bool")); }
  child: JsonTablePlan = null;
  colMin$v: number = 0;
  colMin$p: Arr<number> = null;
  get colMin(): number { const p = this.colMin$p; return p === null ? this.colMin$v : p[0]; }
  set colMin(v: number) { const p = this.colMin$p; if (p === null) this.colMin$v = v; else p[0] = v; }
  get colMin$(): Arr<number> { return (this.colMin$p ??= fieldBox(this.colMin$v, "i32")); }
  colMax$v: number = 0;
  colMax$p: Arr<number> = null;
  get colMax(): number { const p = this.colMax$p; return p === null ? this.colMax$v : p[0]; }
  set colMax(v: number) { const p = this.colMax$p; if (p === null) this.colMax$v = v; else p[0] = v; }
  get colMax$(): Arr<number> { return (this.colMax$p ??= fieldBox(this.colMax$v, "i32")); }
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.path = s.path; this.errorOnError = s.errorOnError; this.child = s.child; this.colMin = s.colMin; this.colMax = s.colMax; }
  $clear(): void { super.$clear(); this.path = null; this.errorOnError = false; this.child = null; this.colMin = 0; this.colMax = 0; }
  static at(p: JsonTablePathScan, i: number): JsonTablePathScan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["path", 8, "ptr", 0], ["errorOnError", 16, "bool", 0], ["child", 24, "ptr", 0], ["colMin", 32, "i32", 0], ["colMax", 36, "i32", 0]];
}

/**
 * JsonTableSiblingJoin -
 *   Plan to join rows of sibling NESTED COLUMNS clauses in the same parent
 *   COLUMNS clause
 */
export class JsonTableSiblingJoin extends bare(JsonTablePlan) {
  lplan: JsonTablePlan = null;
  rplan: JsonTablePlan = null;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.lplan = s.lplan; this.rplan = s.rplan; }
  $clear(): void { super.$clear(); this.lplan = null; this.rplan = null; }
  static at(p: JsonTableSiblingJoin, i: number): JsonTableSiblingJoin { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["lplan", 8, "ptr", 0], ["rplan", 16, "ptr", 0]];
}

export class NullTest extends bare(Expr) {
  /** input expression */
  arg: Expr = null;
  /** IS NULL, IS NOT NULL */
  nulltesttype$v: NullTestType = 0;
  nulltesttype$p: Arr<NullTestType> = null;
  get nulltesttype(): NullTestType { const p = this.nulltesttype$p; return p === null ? this.nulltesttype$v : p[0]; }
  set nulltesttype(v: NullTestType) { const p = this.nulltesttype$p; if (p === null) this.nulltesttype$v = v; else p[0] = v; }
  get nulltesttype$(): Arr<NullTestType> { return (this.nulltesttype$p ??= fieldBox(this.nulltesttype$v, "e32")); }
  argisrow: boolean = false;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.arg = s.arg; this.nulltesttype = s.nulltesttype; this.argisrow = s.argisrow; this.location = s.location; }
  $clear(): void { super.$clear(); this.arg = null; this.nulltesttype = 0; this.argisrow = false; this.location = 0; }
  static at(p: NullTest, i: number): NullTest { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["arg", 8, "ptr", 0], ["nulltesttype", 16, "e32", 0], ["argisrow", 20, "bool", 0], ["location", 24, "i32", 0]];
}

export class BooleanTest extends bare(Expr) {
  /** input expression */
  arg: Expr = null;
  /** test type */
  booltesttype$v: BoolTestType = 0;
  booltesttype$p: Arr<BoolTestType> = null;
  get booltesttype(): BoolTestType { const p = this.booltesttype$p; return p === null ? this.booltesttype$v : p[0]; }
  set booltesttype(v: BoolTestType) { const p = this.booltesttype$p; if (p === null) this.booltesttype$v = v; else p[0] = v; }
  get booltesttype$(): Arr<BoolTestType> { return (this.booltesttype$p ??= fieldBox(this.booltesttype$v, "e32")); }
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.arg = s.arg; this.booltesttype = s.booltesttype; this.location = s.location; }
  $clear(): void { super.$clear(); this.arg = null; this.booltesttype = 0; this.location = 0; }
  static at(p: BooleanTest, i: number): BooleanTest { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["arg", 8, "ptr", 0], ["booltesttype", 16, "e32", 0], ["location", 20, "i32", 0]];
}

export class MergeAction extends Struct {
  type: NodeTag = 0;
  /** MATCHED/NOT MATCHED BY SOURCE/TARGET */
  matchKind$v: MergeMatchKind = 0;
  matchKind$p: Arr<MergeMatchKind> = null;
  get matchKind(): MergeMatchKind { const p = this.matchKind$p; return p === null ? this.matchKind$v : p[0]; }
  set matchKind(v: MergeMatchKind) { const p = this.matchKind$p; if (p === null) this.matchKind$v = v; else p[0] = v; }
  get matchKind$(): Arr<MergeMatchKind> { return (this.matchKind$p ??= fieldBox(this.matchKind$v, "e32")); }
  /** INSERT/UPDATE/DELETE/DO NOTHING */
  commandType$v: CmdType = 0;
  commandType$p: Arr<CmdType> = null;
  get commandType(): CmdType { const p = this.commandType$p; return p === null ? this.commandType$v : p[0]; }
  set commandType(v: CmdType) { const p = this.commandType$p; if (p === null) this.commandType$v = v; else p[0] = v; }
  get commandType$(): Arr<CmdType> { return (this.commandType$p ??= fieldBox(this.commandType$v, "e32")); }
  override: OverridingKind = 0;
  /** transformed WHEN conditions */
  qual: Node = null;
  /** the target list (of TargetEntry) */
  targetList: List = null;
  updateColnos: List = null;
  $copy(s: any): void { this.type = s.type; this.matchKind = s.matchKind; this.commandType = s.commandType; this.override = s.override; this.qual = s.qual; this.targetList = s.targetList; this.updateColnos = s.updateColnos; }
  $clear(): void { this.type = 0; this.matchKind = 0; this.commandType = 0; this.override = 0; this.qual = null; this.targetList = null; this.updateColnos = null; }
  static at(p: MergeAction, i: number): MergeAction { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["matchKind", 4, "e32", 0], ["commandType", 8, "e32", 0], ["override", 12, "e32", 0], ["qual", 16, "ptr", 0], ["targetList", 24, "ptr", 0], ["updateColnos", 32, "ptr", 0]];
}

/**
 * CoerceToDomain
 *
 * CoerceToDomain represents the operation of coercing a value to a domain
 * type.  At runtime (and not before) the precise set of constraints to be
 * checked will be determined.  If the value passes, it is returned as the
 * result; if not, an error is raised.  Note that this is equivalent to
 * RelabelType in the scenario where no constraints are applied.
 */
export class CoerceToDomain extends bare(Expr) {
  /** input expression */
  arg: Expr = null;
  /** domain type ID (result type) */
  resulttype$v: Oid = 0;
  resulttype$p: Arr<Oid> = null;
  get resulttype(): Oid { const p = this.resulttype$p; return p === null ? this.resulttype$v : p[0]; }
  set resulttype(v: Oid) { const p = this.resulttype$p; if (p === null) this.resulttype$v = v; else p[0] = v; }
  get resulttype$(): Arr<Oid> { return (this.resulttype$p ??= fieldBox(this.resulttype$v, "u32")); }
  resulttypmod: number = 0;
  resultcollid: Oid = 0;
  coercionformat: CoercionForm = 0;
  /** token location, or -1 if unknown */
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.arg = s.arg; this.resulttype = s.resulttype; this.resulttypmod = s.resulttypmod; this.resultcollid = s.resultcollid; this.coercionformat = s.coercionformat; this.location = s.location; }
  $clear(): void { super.$clear(); this.arg = null; this.resulttype = 0; this.resulttypmod = 0; this.resultcollid = 0; this.coercionformat = 0; this.location = 0; }
  static at(p: CoerceToDomain, i: number): CoerceToDomain { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["arg", 8, "ptr", 0], ["resulttype", 16, "u32", 0], ["resulttypmod", 20, "i32", 0], ["resultcollid", 24, "u32", 0], ["coercionformat", 28, "e32", 0], ["location", 32, "i32", 0]];
}

/**
 * Placeholder node for the value to be processed by a domain's check
 * constraint.  This is effectively like a Param, but can be implemented more
 * simply since we need only one replacement value at a time.
 *
 * Note: the typeId/typeMod/collation will be set from the domain's base type,
 * not the domain itself.  This is because we shouldn't consider the value
 * to be a member of the domain if we haven't yet checked its constraints.
 */
export class CoerceToDomainValue extends bare(Expr) {
  typeId$v: Oid = 0;
  typeId$p: Arr<Oid> = null;
  get typeId(): Oid { const p = this.typeId$p; return p === null ? this.typeId$v : p[0]; }
  set typeId(v: Oid) { const p = this.typeId$p; if (p === null) this.typeId$v = v; else p[0] = v; }
  get typeId$(): Arr<Oid> { return (this.typeId$p ??= fieldBox(this.typeId$v, "u32")); }
  typeMod: number = 0;
  collation: Oid = 0;
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.typeId = s.typeId; this.typeMod = s.typeMod; this.collation = s.collation; this.location = s.location; }
  $clear(): void { super.$clear(); this.typeId = 0; this.typeMod = 0; this.collation = 0; this.location = 0; }
  static at(p: CoerceToDomainValue, i: number): CoerceToDomainValue { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 20;
  static $layout: Layout = [["typeId", 4, "u32", 0], ["typeMod", 8, "i32", 0], ["collation", 12, "u32", 0], ["location", 16, "i32", 0]];
}

/**
 * Placeholder node for a DEFAULT marker in an INSERT or UPDATE command.
 *
 * This is not an executable expression: it must be replaced by the actual
 * column default expression during rewriting.  But it is convenient to
 * treat it as an expression node during parsing and rewriting.
 */
export class SetToDefault extends bare(Expr) {
  typeId$v: Oid = 0;
  typeId$p: Arr<Oid> = null;
  get typeId(): Oid { const p = this.typeId$p; return p === null ? this.typeId$v : p[0]; }
  set typeId(v: Oid) { const p = this.typeId$p; if (p === null) this.typeId$v = v; else p[0] = v; }
  get typeId$(): Arr<Oid> { return (this.typeId$p ??= fieldBox(this.typeId$v, "u32")); }
  typeMod: number = 0;
  collation: Oid = 0;
  location: ParseLoc = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.typeId = s.typeId; this.typeMod = s.typeMod; this.collation = s.collation; this.location = s.location; }
  $clear(): void { super.$clear(); this.typeId = 0; this.typeMod = 0; this.collation = 0; this.location = 0; }
  static at(p: SetToDefault, i: number): SetToDefault { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 20;
  static $layout: Layout = [["typeId", 4, "u32", 0], ["typeMod", 8, "i32", 0], ["collation", 12, "u32", 0], ["location", 16, "i32", 0]];
}

/**
 * Node representing [WHERE] CURRENT OF cursor_name
 *
 * CURRENT OF is a bit like a Var, in that it carries the rangetable index
 * of the target relation being constrained; this aids placing the expression
 * correctly during planning.  We can assume however that its "levelsup" is
 * always zero, due to the syntactic constraints on where it can appear.
 * Also, cvarno will always be a true RT index, never INNER_VAR etc.
 *
 * The referenced cursor can be represented either as a hardwired string
 * or as a reference to a run-time parameter of type REFCURSOR.  The latter
 * case is for the convenience of plpgsql.
 */
export class CurrentOfExpr extends bare(Expr) {
  /** RT index of target relation */
  cvarno$v: Index = 0;
  cvarno$p: Arr<Index> = null;
  get cvarno(): Index { const p = this.cvarno$p; return p === null ? this.cvarno$v : p[0]; }
  set cvarno(v: Index) { const p = this.cvarno$p; if (p === null) this.cvarno$v = v; else p[0] = v; }
  get cvarno$(): Arr<Index> { return (this.cvarno$p ??= fieldBox(this.cvarno$v, "u32")); }
  /** name of referenced cursor, or NULL */
  cursor_name: Ptr = null;
  /** refcursor parameter number, or 0 */
  cursor_param$v: number = 0;
  cursor_param$p: Arr<number> = null;
  get cursor_param(): number { const p = this.cursor_param$p; return p === null ? this.cursor_param$v : p[0]; }
  set cursor_param(v: number) { const p = this.cursor_param$p; if (p === null) this.cursor_param$v = v; else p[0] = v; }
  get cursor_param$(): Arr<number> { return (this.cursor_param$p ??= fieldBox(this.cursor_param$v, "i32")); }
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.cvarno = s.cvarno; this.cursor_name = s.cursor_name; this.cursor_param = s.cursor_param; }
  $clear(): void { super.$clear(); this.cvarno = 0; this.cursor_name = null; this.cursor_param = 0; }
  static at(p: CurrentOfExpr, i: number): CurrentOfExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["cvarno", 4, "u32", 0], ["cursor_name", 8, "ptr", 0], ["cursor_param", 16, "i32", 0]];
}

/**
 * NextValueExpr - get next value from sequence
 *
 * This has the same effect as calling the nextval() function, but it does not
 * check permissions on the sequence.  This is used for identity columns,
 * where the sequence is an implicit dependency without its own permissions.
 */
export class NextValueExpr extends bare(Expr) {
  seqid$v: Oid = 0;
  seqid$p: Arr<Oid> = null;
  get seqid(): Oid { const p = this.seqid$p; return p === null ? this.seqid$v : p[0]; }
  set seqid(v: Oid) { const p = this.seqid$p; if (p === null) this.seqid$v = v; else p[0] = v; }
  get seqid$(): Arr<Oid> { return (this.seqid$p ??= fieldBox(this.seqid$v, "u32")); }
  typeId$v: Oid = 0;
  typeId$p: Arr<Oid> = null;
  get typeId(): Oid { const p = this.typeId$p; return p === null ? this.typeId$v : p[0]; }
  set typeId(v: Oid) { const p = this.typeId$p; if (p === null) this.typeId$v = v; else p[0] = v; }
  get typeId$(): Arr<Oid> { return (this.typeId$p ??= fieldBox(this.typeId$v, "u32")); }
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.seqid = s.seqid; this.typeId = s.typeId; }
  $clear(): void { super.$clear(); this.seqid = 0; this.typeId = 0; }
  static at(p: NextValueExpr, i: number): NextValueExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["seqid", 4, "u32", 0], ["typeId", 8, "u32", 0]];
}

/**
 * InferenceElem - an element of a unique index inference specification
 *
 * This mostly matches the structure of IndexElems, but having a dedicated
 * primnode allows for a clean separation between the use of index parameters
 * by utility commands, and this node.
 */
export class InferenceElem extends bare(Expr) {
  /** expression to infer from, or NULL */
  expr: Node = null;
  /** OID of collation, or InvalidOid */
  infercollid$v: Oid = 0;
  infercollid$p: Arr<Oid> = null;
  get infercollid(): Oid { const p = this.infercollid$p; return p === null ? this.infercollid$v : p[0]; }
  set infercollid(v: Oid) { const p = this.infercollid$p; if (p === null) this.infercollid$v = v; else p[0] = v; }
  get infercollid$(): Arr<Oid> { return (this.infercollid$p ??= fieldBox(this.infercollid$v, "u32")); }
  /** OID of att opclass, or InvalidOid */
  inferopclass$v: Oid = 0;
  inferopclass$p: Arr<Oid> = null;
  get inferopclass(): Oid { const p = this.inferopclass$p; return p === null ? this.inferopclass$v : p[0]; }
  set inferopclass(v: Oid) { const p = this.inferopclass$p; if (p === null) this.inferopclass$v = v; else p[0] = v; }
  get inferopclass$(): Arr<Oid> { return (this.inferopclass$p ??= fieldBox(this.inferopclass$v, "u32")); }
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.expr = s.expr; this.infercollid = s.infercollid; this.inferopclass = s.inferopclass; }
  $clear(): void { super.$clear(); this.expr = null; this.infercollid = 0; this.inferopclass = 0; }
  static at(p: InferenceElem, i: number): InferenceElem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["expr", 8, "ptr", 0], ["infercollid", 16, "u32", 0], ["inferopclass", 20, "u32", 0]];
}

/**
 * ReturningExpr - return OLD/NEW.(expression) in RETURNING list
 *
 * This is used when updating an auto-updatable view and returning a view
 * column that is not simply a Var referring to the base relation.  In such
 * cases, OLD/NEW.viewcol can expand to an arbitrary expression, but the
 * result is required to be NULL if the OLD/NEW row doesn't exist.  To handle
 * this, the rewriter wraps the expanded expression in a ReturningExpr, which
 * is equivalent to "CASE WHEN (OLD/NEW row exists) THEN (expr) ELSE NULL".
 *
 * A similar situation can arise when rewriting the RETURNING clause of a
 * rule, which may also contain arbitrary expressions.
 *
 * ReturningExpr nodes never appear in a parsed Query --- they are only ever
 * inserted by the rewriter and the planner.
 */
export class ReturningExpr extends bare(Expr) {
  /** > 0 if it belongs to outer query */
  retlevelsup$v: number = 0;
  retlevelsup$p: Arr<number> = null;
  get retlevelsup(): number { const p = this.retlevelsup$p; return p === null ? this.retlevelsup$v : p[0]; }
  set retlevelsup(v: number) { const p = this.retlevelsup$p; if (p === null) this.retlevelsup$v = v; else p[0] = v; }
  get retlevelsup$(): Arr<number> { return (this.retlevelsup$p ??= fieldBox(this.retlevelsup$v, "i32")); }
  /** true for OLD, false for NEW */
  retold$v: boolean = false;
  retold$p: Arr<boolean> = null;
  get retold(): boolean { const p = this.retold$p; return p === null ? this.retold$v : p[0]; }
  set retold(v: boolean) { const p = this.retold$p; if (p === null) this.retold$v = v; else p[0] = v; }
  get retold$(): Arr<boolean> { return (this.retold$p ??= fieldBox(this.retold$v, "bool")); }
  /** expression to be returned */
  retexpr: Expr = null;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.retlevelsup = s.retlevelsup; this.retold = s.retold; this.retexpr = s.retexpr; }
  $clear(): void { super.$clear(); this.retlevelsup = 0; this.retold = false; this.retexpr = null; }
  static at(p: ReturningExpr, i: number): ReturningExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["retlevelsup", 4, "i32", 0], ["retold", 8, "bool", 0], ["retexpr", 16, "ptr", 0]];
}

/**
 * TargetEntry -
 *    a target entry (used in query target lists)
 *
 * Strictly speaking, a TargetEntry isn't an expression node (since it can't
 * be evaluated by ExecEvalExpr).  But we treat it as one anyway, since in
 * very many places it's convenient to process a whole query targetlist as a
 * single expression tree.
 *
 * In a SELECT's targetlist, resno should always be equal to the item's
 * ordinal position (counting from 1).  However, in an INSERT or UPDATE
 * targetlist, resno represents the attribute number of the destination
 * column for the item; so there may be missing or out-of-order resnos.
 * It is even legal to have duplicated resnos; consider
 *   UPDATE table SET arraycol[1] = ..., arraycol[2] = ..., ...
 * In an INSERT, the rewriter and planner will normalize the tlist by
 * reordering it into physical column order and filling in default values
 * for any columns not assigned values by the original query.  In an UPDATE,
 * after the rewriter merges multiple assignments for the same column, the
 * planner extracts the target-column numbers into a separate "update_colnos"
 * list, and then renumbers the tlist elements serially.  Thus, tlist resnos
 * match ordinal position in all tlists seen by the executor; but it is wrong
 * to assume that before planning has happened.
 *
 * resname is required to represent the correct column name in non-resjunk
 * entries of top-level SELECT targetlists, since it will be used as the
 * column title sent to the frontend.  In most other contexts it is only
 * a debugging aid, and may be wrong or even NULL.  (In particular, it may
 * be wrong in a tlist from a stored rule, if the referenced column has been
 * renamed by ALTER TABLE since the rule was made.  Also, the planner tends
 * to store NULL rather than look up a valid name for tlist entries in
 * non-toplevel plan nodes.)  In resjunk entries, resname should be either
 * a specific system-generated name (such as "ctid") or NULL; anything else
 * risks confusing ExecGetJunkAttribute!
 *
 * ressortgroupref is used in the representation of ORDER BY, GROUP BY, and
 * DISTINCT items.  Targetlist entries with ressortgroupref=0 are not
 * sort/group items.  If ressortgroupref>0, then this item is an ORDER BY,
 * GROUP BY, and/or DISTINCT target value.  No two entries in a targetlist
 * may have the same nonzero ressortgroupref --- but there is no particular
 * meaning to the nonzero values, except as tags.  (For example, one must
 * not assume that lower ressortgroupref means a more significant sort key.)
 * The order of the associated SortGroupClause lists determine the semantics.
 *
 * resorigtbl/resorigcol identify the source of the column, if it is a
 * simple reference to a column of a base table (or view).  If it is not
 * a simple reference, these fields are zeroes.
 *
 * If resjunk is true then the column is a working column (such as a sort key)
 * that should be removed from the final output of the query.  Resjunk columns
 * must have resnos that cannot duplicate any regular column's resno.  Also
 * note that there are places that assume resjunk columns come after non-junk
 * columns.
 */
export class TargetEntry extends bare(Expr) {
  expr: Expr = null;
  resno$v: AttrNumber = 0;
  resno$p: Arr<AttrNumber> = null;
  get resno(): AttrNumber { const p = this.resno$p; return p === null ? this.resno$v : p[0]; }
  set resno(v: AttrNumber) { const p = this.resno$p; if (p === null) this.resno$v = v; else p[0] = v; }
  get resno$(): Arr<AttrNumber> { return (this.resno$p ??= fieldBox(this.resno$v, "i16")); }
  resname: Ptr = null;
  ressortgroupref$v: Index = 0;
  ressortgroupref$p: Arr<Index> = null;
  get ressortgroupref(): Index { const p = this.ressortgroupref$p; return p === null ? this.ressortgroupref$v : p[0]; }
  set ressortgroupref(v: Index) { const p = this.ressortgroupref$p; if (p === null) this.ressortgroupref$v = v; else p[0] = v; }
  get ressortgroupref$(): Arr<Index> { return (this.ressortgroupref$p ??= fieldBox(this.ressortgroupref$v, "u32")); }
  resorigtbl: Oid = 0;
  resorigcol: AttrNumber = 0;
  resjunk: boolean = false;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.expr = s.expr; this.resno = s.resno; this.resname = s.resname; this.ressortgroupref = s.ressortgroupref; this.resorigtbl = s.resorigtbl; this.resorigcol = s.resorigcol; this.resjunk = s.resjunk; }
  $clear(): void { super.$clear(); this.expr = null; this.resno = 0; this.resname = null; this.ressortgroupref = 0; this.resorigtbl = 0; this.resorigcol = 0; this.resjunk = false; }
  static at(p: TargetEntry, i: number): TargetEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["expr", 8, "ptr", 0], ["resno", 16, "i16", 0], ["resname", 24, "ptr", 0], ["ressortgroupref", 32, "u32", 0], ["resorigtbl", 36, "u32", 0], ["resorigcol", 40, "i16", 0], ["resjunk", 42, "bool", 0]];
}

/**
 * RangeTblRef - reference to an entry in the query's rangetable
 *
 * We could use direct pointers to the RT entries and skip having these
 * nodes, but multiple pointers to the same node in a querytree cause
 * lots of headaches, so it seems better to store an index into the RT.
 */
export class RangeTblRef extends Struct {
  type: NodeTag = 0;
  rtindex$v: number = 0;
  rtindex$p: Arr<number> = null;
  get rtindex(): number { const p = this.rtindex$p; return p === null ? this.rtindex$v : p[0]; }
  set rtindex(v: number) { const p = this.rtindex$p; if (p === null) this.rtindex$v = v; else p[0] = v; }
  get rtindex$(): Arr<number> { return (this.rtindex$p ??= fieldBox(this.rtindex$v, "i32")); }
  $copy(s: any): void { this.type = s.type; this.rtindex = s.rtindex; }
  $clear(): void { this.type = 0; this.rtindex = 0; }
  static at(p: RangeTblRef, i: number): RangeTblRef { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["type", 0, "e32", 0], ["rtindex", 4, "i32", 0]];
}

/**
 * JoinExpr - for SQL JOIN expressions
 *
 * isNatural, usingClause, and quals are interdependent.  The user can write
 * only one of NATURAL, USING(), or ON() (this is enforced by the grammar).
 * If he writes NATURAL then parse analysis generates the equivalent USING()
 * list, and from that fills in "quals" with the right equality comparisons.
 * If he writes USING() then "quals" is filled with equality comparisons.
 * If he writes ON() then only "quals" is set.  Note that NATURAL/USING
 * are not equivalent to ON() since they also affect the output column list.
 *
 * alias is an Alias node representing the AS alias-clause attached to the
 * join expression, or NULL if no clause.  NB: presence or absence of the
 * alias has a critical impact on semantics, because a join with an alias
 * restricts visibility of the tables/columns inside it.
 *
 * join_using_alias is an Alias node representing the join correlation
 * name that SQL:2016 and later allow to be attached to JOIN/USING.
 * Its column alias list includes only the common column names from USING,
 * and it does not restrict visibility of the join's input tables.
 *
 * During parse analysis, an RTE is created for the Join, and its index
 * is filled into rtindex.  This RTE is present mainly so that Vars can
 * be created that refer to the outputs of the join.  The planner sometimes
 * generates JoinExprs internally.  Those for semijoins have rtindex = 0,
 * since no join alias variables can reference them; but an antijoin is
 * given an RTE anyway, because it needs a relid as other outer joins do.
 */
export class JoinExpr extends Struct {
  type: NodeTag = 0;
  /** type of join */
  jointype$v: JoinType = 0;
  jointype$p: Arr<JoinType> = null;
  get jointype(): JoinType { const p = this.jointype$p; return p === null ? this.jointype$v : p[0]; }
  set jointype(v: JoinType) { const p = this.jointype$p; if (p === null) this.jointype$v = v; else p[0] = v; }
  get jointype$(): Arr<JoinType> { return (this.jointype$p ??= fieldBox(this.jointype$v, "e32")); }
  /** Natural join? Will need to shape table */
  isNatural$v: boolean = false;
  isNatural$p: Arr<boolean> = null;
  get isNatural(): boolean { const p = this.isNatural$p; return p === null ? this.isNatural$v : p[0]; }
  set isNatural(v: boolean) { const p = this.isNatural$p; if (p === null) this.isNatural$v = v; else p[0] = v; }
  get isNatural$(): Arr<boolean> { return (this.isNatural$p ??= fieldBox(this.isNatural$v, "bool")); }
  /** left subtree */
  larg$v: Node = null;
  larg$p: Arr<Node> = null;
  get larg(): Node { const p = this.larg$p; return p === null ? this.larg$v : p[0]; }
  set larg(v: Node) { const p = this.larg$p; if (p === null) this.larg$v = v; else p[0] = v; }
  get larg$(): Arr<Node> { return (this.larg$p ??= fieldBox(this.larg$v, "ptr")); }
  /** right subtree */
  rarg$v: Node = null;
  rarg$p: Arr<Node> = null;
  get rarg(): Node { const p = this.rarg$p; return p === null ? this.rarg$v : p[0]; }
  set rarg(v: Node) { const p = this.rarg$p; if (p === null) this.rarg$v = v; else p[0] = v; }
  get rarg$(): Arr<Node> { return (this.rarg$p ??= fieldBox(this.rarg$v, "ptr")); }
  usingClause: List = null;
  join_using_alias: Alias = null;
  quals$v: Node = null;
  quals$p: Arr<Node> = null;
  get quals(): Node { const p = this.quals$p; return p === null ? this.quals$v : p[0]; }
  set quals(v: Node) { const p = this.quals$p; if (p === null) this.quals$v = v; else p[0] = v; }
  get quals$(): Arr<Node> { return (this.quals$p ??= fieldBox(this.quals$v, "ptr")); }
  alias: Alias = null;
  rtindex$v: number = 0;
  rtindex$p: Arr<number> = null;
  get rtindex(): number { const p = this.rtindex$p; return p === null ? this.rtindex$v : p[0]; }
  set rtindex(v: number) { const p = this.rtindex$p; if (p === null) this.rtindex$v = v; else p[0] = v; }
  get rtindex$(): Arr<number> { return (this.rtindex$p ??= fieldBox(this.rtindex$v, "i32")); }
  $copy(s: any): void { this.type = s.type; this.jointype = s.jointype; this.isNatural = s.isNatural; this.larg = s.larg; this.rarg = s.rarg; this.usingClause = s.usingClause; this.join_using_alias = s.join_using_alias; this.quals = s.quals; this.alias = s.alias; this.rtindex = s.rtindex; }
  $clear(): void { this.type = 0; this.jointype = 0; this.isNatural = false; this.larg = null; this.rarg = null; this.usingClause = null; this.join_using_alias = null; this.quals = null; this.alias = null; this.rtindex = 0; }
  static at(p: JoinExpr, i: number): JoinExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["type", 0, "e32", 0], ["jointype", 4, "e32", 0], ["isNatural", 8, "bool", 0], ["larg", 16, "ptr", 0], ["rarg", 24, "ptr", 0], ["usingClause", 32, "ptr", 0], ["join_using_alias", 40, "ptr", 0], ["quals", 48, "ptr", 0], ["alias", 56, "ptr", 0], ["rtindex", 64, "i32", 0]];
}

/**
 * FromExpr - represents a FROM ... WHERE ... construct
 *
 * This is both more flexible than a JoinExpr (it can have any number of
 * children, including zero) and less so --- we don't need to deal with
 * aliases and so on.  The output column set is implicitly just the union
 * of the outputs of the children.
 */
export class FromExpr extends Struct {
  type: NodeTag = 0;
  /** List of join subtrees */
  fromlist: List = null;
  /** qualifiers on join, if any */
  quals$v: Node = null;
  quals$p: Arr<Node> = null;
  get quals(): Node { const p = this.quals$p; return p === null ? this.quals$v : p[0]; }
  set quals(v: Node) { const p = this.quals$p; if (p === null) this.quals$v = v; else p[0] = v; }
  get quals$(): Arr<Node> { return (this.quals$p ??= fieldBox(this.quals$v, "ptr")); }
  $copy(s: any): void { this.type = s.type; this.fromlist = s.fromlist; this.quals = s.quals; }
  $clear(): void { this.type = 0; this.fromlist = null; this.quals = null; }
  static at(p: FromExpr, i: number): FromExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["fromlist", 8, "ptr", 0], ["quals", 16, "ptr", 0]];
}

/**
 * OnConflictExpr - represents an ON CONFLICT DO ... expression
 *
 * The optimizer requires a list of inference elements, and optionally a WHERE
 * clause to infer a unique index.  The unique index (or, occasionally,
 * indexes) inferred are used to arbitrate whether or not the alternative ON
 * CONFLICT path is taken.
 */
export class OnConflictExpr extends Struct {
  type: NodeTag = 0;
  /** DO NOTHING, SELECT, or UPDATE */
  action$v: OnConflictAction = 0;
  action$p: Arr<OnConflictAction> = null;
  get action(): OnConflictAction { const p = this.action$p; return p === null ? this.action$v : p[0]; }
  set action(v: OnConflictAction) { const p = this.action$p; if (p === null) this.action$v = v; else p[0] = v; }
  get action$(): Arr<OnConflictAction> { return (this.action$p ??= fieldBox(this.action$v, "e32")); }
  arbiterElems: List = null;
  /** unique index arbiter WHERE clause */
  arbiterWhere: Node = null;
  /** pg_constraint OID for arbiter */
  constraint$v: Oid = 0;
  constraint$p: Arr<Oid> = null;
  get constraint(): Oid { const p = this.constraint$p; return p === null ? this.constraint$v : p[0]; }
  set constraint(v: Oid) { const p = this.constraint$p; if (p === null) this.constraint$v = v; else p[0] = v; }
  get constraint$(): Arr<Oid> { return (this.constraint$p ??= fieldBox(this.constraint$v, "u32")); }
  /** strength of lock for DO SELECT */
  lockStrength$v: LockClauseStrength = 0;
  lockStrength$p: Arr<LockClauseStrength> = null;
  get lockStrength(): LockClauseStrength { const p = this.lockStrength$p; return p === null ? this.lockStrength$v : p[0]; }
  set lockStrength(v: LockClauseStrength) { const p = this.lockStrength$p; if (p === null) this.lockStrength$v = v; else p[0] = v; }
  get lockStrength$(): Arr<LockClauseStrength> { return (this.lockStrength$p ??= fieldBox(this.lockStrength$v, "e32")); }
  /** List of ON CONFLICT SET TargetEntrys */
  onConflictSet: List = null;
  /** qualifiers to restrict SELECT/UPDATE */
  onConflictWhere: Node = null;
  /** RT index of 'excluded' relation */
  exclRelIndex$v: number = 0;
  exclRelIndex$p: Arr<number> = null;
  get exclRelIndex(): number { const p = this.exclRelIndex$p; return p === null ? this.exclRelIndex$v : p[0]; }
  set exclRelIndex(v: number) { const p = this.exclRelIndex$p; if (p === null) this.exclRelIndex$v = v; else p[0] = v; }
  get exclRelIndex$(): Arr<number> { return (this.exclRelIndex$p ??= fieldBox(this.exclRelIndex$v, "i32")); }
  /** tlist of the EXCLUDED pseudo relation */
  exclRelTlist: List = null;
  $copy(s: any): void { this.type = s.type; this.action = s.action; this.arbiterElems = s.arbiterElems; this.arbiterWhere = s.arbiterWhere; this.constraint = s.constraint; this.lockStrength = s.lockStrength; this.onConflictSet = s.onConflictSet; this.onConflictWhere = s.onConflictWhere; this.exclRelIndex = s.exclRelIndex; this.exclRelTlist = s.exclRelTlist; }
  $clear(): void { this.type = 0; this.action = 0; this.arbiterElems = null; this.arbiterWhere = null; this.constraint = 0; this.lockStrength = 0; this.onConflictSet = null; this.onConflictWhere = null; this.exclRelIndex = 0; this.exclRelTlist = null; }
  static at(p: OnConflictExpr, i: number): OnConflictExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["type", 0, "e32", 0], ["action", 4, "e32", 0], ["arbiterElems", 8, "ptr", 0], ["arbiterWhere", 16, "ptr", 0], ["constraint", 24, "u32", 0], ["lockStrength", 28, "e32", 0], ["onConflictSet", 32, "ptr", 0], ["onConflictWhere", 40, "ptr", 0], ["exclRelIndex", 48, "i32", 0], ["exclRelTlist", 56, "ptr", 0]];
}

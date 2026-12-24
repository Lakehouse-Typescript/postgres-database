import { ErrorContextCallback } from '../utils/elog.ts';
import { Layout, Ptr, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { QueryEnvironment } from '../../backend/utils/misc/queryenvironment.ts';
import type { AttrNumber } from '../access/attnum.ts';
import type { Index } from '../c.ts';
import type { Node } from '../nodes/nodes.ts';
import type { ColumnRef, CommonTableExpr, ParamRef, RTEPermissionInfo, RangeTblEntry } from '../nodes/parsenodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Alias, Param, VarReturningType } from '../nodes/primnodes.ts';
import type { Oid } from '../postgres_ext.ts';
import type { RelationData } from '../utils/rel.ts';
import type { Arr } from '../../runtime/c.ts';

/**
 * Expression kinds distinguished by transformExpr().  Many of these are not
 * semantically distinct so far as expression transformation goes; rather,
 * we distinguish them so that context-specific error messages can be printed.
 *
 * Note: EXPR_KIND_OTHER is not used in the core code, but is left for use
 * by extension code that might need to call transformExpr().  The core code
 * will not enforce any context-driven restrictions on EXPR_KIND_OTHER
 * expressions, so the caller would have to check for sub-selects, aggregates,
 * window functions, SRFs, etc if those need to be disallowed.
 */

export const EXPR_KIND_NONE: number = 0;
export const EXPR_KIND_OTHER: number = 1;
export const EXPR_KIND_JOIN_ON: number = 2;
export const EXPR_KIND_JOIN_USING: number = 3;
export const EXPR_KIND_FROM_SUBSELECT: number = 4;
export const EXPR_KIND_FROM_FUNCTION: number = 5;
export const EXPR_KIND_WHERE: number = 6;
export const EXPR_KIND_HAVING: number = 7;
export const EXPR_KIND_FILTER: number = 8;
export const EXPR_KIND_WINDOW_PARTITION: number = 9;
export const EXPR_KIND_WINDOW_ORDER: number = 10;
export const EXPR_KIND_WINDOW_FRAME_RANGE: number = 11;
export const EXPR_KIND_WINDOW_FRAME_ROWS: number = 12;
export const EXPR_KIND_WINDOW_FRAME_GROUPS: number = 13;
export const EXPR_KIND_SELECT_TARGET: number = 14;
export const EXPR_KIND_INSERT_TARGET: number = 15;
export const EXPR_KIND_UPDATE_SOURCE: number = 16;
export const EXPR_KIND_UPDATE_TARGET: number = 17;
export const EXPR_KIND_MERGE_WHEN: number = 18;
export const EXPR_KIND_GROUP_BY: number = 19;
export const EXPR_KIND_ORDER_BY: number = 20;
export const EXPR_KIND_DISTINCT_ON: number = 21;
export const EXPR_KIND_LIMIT: number = 22;
export const EXPR_KIND_OFFSET: number = 23;
export const EXPR_KIND_RETURNING: number = 24;
export const EXPR_KIND_MERGE_RETURNING: number = 25;
export const EXPR_KIND_VALUES: number = 26;
export const EXPR_KIND_VALUES_SINGLE: number = 27;
export const EXPR_KIND_CHECK_CONSTRAINT: number = 28;
export const EXPR_KIND_DOMAIN_CHECK: number = 29;
export const EXPR_KIND_COLUMN_DEFAULT: number = 30;
export const EXPR_KIND_FUNCTION_DEFAULT: number = 31;
export const EXPR_KIND_INDEX_EXPRESSION: number = 32;
export const EXPR_KIND_INDEX_PREDICATE: number = 33;
export const EXPR_KIND_STATS_EXPRESSION: number = 34;
export const EXPR_KIND_ALTER_COL_TRANSFORM: number = 35;
export const EXPR_KIND_EXECUTE_PARAMETER: number = 36;
export const EXPR_KIND_TRIGGER_WHEN: number = 37;
export const EXPR_KIND_POLICY: number = 38;
export const EXPR_KIND_PARTITION_BOUND: number = 39;
export const EXPR_KIND_PARTITION_EXPRESSION: number = 40;
export const EXPR_KIND_CALL_ARGUMENT: number = 41;
export const EXPR_KIND_COPY_WHERE: number = 42;
export const EXPR_KIND_GENERATED_COLUMN: number = 43;
export const EXPR_KIND_CYCLE_MARK: number = 44;
export type ParseExprKind = number;
export type PreParseColumnRefHook = (a0: ParseState, a1: ColumnRef) => Node;
export type PostParseColumnRefHook = (a0: ParseState, a1: ColumnRef, a2: Node) => Node;
export type ParseParamRefHook = (a0: ParseState, a1: ParamRef) => Node;
export type CoerceParamHook = (a0: ParseState, a1: Param, a2: Oid, a3: number, a4: number) => Node;

/**
 * State information used during parse analysis
 *
 * parentParseState: NULL in a top-level ParseState.  When parsing a subquery,
 * links to current parse state of outer query.
 *
 * p_sourcetext: source string that generated the raw parsetree being
 * analyzed, or NULL if not available.  (The string is used only to
 * generate cursor positions in error messages: we need it to convert
 * byte-wise locations in parse structures to character-wise cursor
 * positions.)
 *
 * p_rtable: list of RTEs that will become the rangetable of the query.
 * Note that neither relname nor refname of these entries are necessarily
 * unique; searching the rtable by name is a bad idea.
 *
 * p_rteperminfos: list of RTEPermissionInfo containing an entry corresponding
 * to each RTE_RELATION entry in p_rtable.
 *
 * p_joinexprs: list of JoinExpr nodes associated with p_rtable entries.
 * This is one-for-one with p_rtable, but contains NULLs for non-join
 * RTEs, and may be shorter than p_rtable if the last RTE(s) aren't joins.
 *
 * p_nullingrels: list of Bitmapsets associated with p_rtable entries, each
 * containing the set of outer-join RTE indexes that can null that relation
 * at the current point in the parse tree.  This is one-for-one with p_rtable,
 * but may be shorter than p_rtable, in which case the missing entries are
 * implicitly empty (NULL).  That rule allows us to save work when the query
 * contains no outer joins.
 *
 * p_joinlist: list of join items (RangeTblRef and JoinExpr nodes) that
 * will become the fromlist of the query's top-level FromExpr node.
 *
 * p_namespace: list of ParseNamespaceItems that represents the current
 * namespace for table and column lookup.  (The RTEs listed here may be just
 * a subset of the whole rtable.  See ParseNamespaceItem comments below.)
 *
 * p_lateral_active: true if we are currently parsing a LATERAL subexpression
 * of this parse level.  This makes p_lateral_only namespace items visible,
 * whereas they are not visible when p_lateral_active is FALSE.
 *
 * p_ctenamespace: list of CommonTableExprs (WITH items) that are visible
 * at the moment.  This is entirely different from p_namespace because a CTE
 * is not an RTE, rather "visibility" means you could make an RTE from it.
 *
 * p_future_ctes: list of CommonTableExprs (WITH items) that are not yet
 * visible due to scope rules.  This is used to help improve error messages.
 *
 * p_parent_cte: CommonTableExpr that immediately contains the current query,
 * if any.
 *
 * p_target_relation: target relation, if query is INSERT/UPDATE/DELETE/MERGE
 *
 * p_target_nsitem: target relation's ParseNamespaceItem.
 *
 * p_grouping_nsitem: the ParseNamespaceItem that represents the grouping step.
 *
 * p_windowdefs: list of WindowDefs representing WINDOW and OVER clauses.
 * We collect these while transforming expressions and then transform them
 * afterwards (so that any resjunk tlist items needed for the sort/group
 * clauses end up at the end of the query tlist).  A WindowDef's location in
 * this list, counting from 1, is the winref number to use to reference it.
 *
 * p_expr_kind: kind of expression we're currently parsing, as per enum above;
 * EXPR_KIND_NONE when not in an expression.
 *
 * p_next_resno: next TargetEntry.resno to assign, starting from 1.
 *
 * p_multiassign_exprs: partially-processed MultiAssignRef source expressions.
 *
 * p_locking_clause: query's FOR UPDATE/FOR SHARE clause, if any.
 *
 * p_locked_from_parent: true if parent query level applies FOR UPDATE/SHARE
 * to this subquery as a whole.
 *
 * p_resolve_unknowns: resolve unknown-type SELECT output columns as type TEXT
 * (this is true by default).
 *
 * p_hasAggs, p_hasWindowFuncs, etc: true if we've found any of the indicated
 * constructs in the query.
 *
 * p_last_srf: the set-returning FuncExpr or OpExpr most recently found in
 * the query, or NULL if none.
 *
 * p_pre_columnref_hook, etc: optional parser hook functions for modifying the
 * interpretation of ColumnRefs and ParamRefs.
 *
 * p_ref_hook_state: passthrough state for the parser hook functions.
 */
export class ParseState extends Struct {
  /** stack link */
  parentParseState: ParseState = null;
  /** source text, or NULL if not available */
  p_sourcetext: Ptr = null;
  /** range table so far */
  p_rtable: List = null;
  p_rteperminfos$v: List = null;
  p_rteperminfos$p: Arr<List> = null;
  get p_rteperminfos(): List { const p = this.p_rteperminfos$p; return p === null ? this.p_rteperminfos$v : p[0]; }
  set p_rteperminfos(v: List) { const p = this.p_rteperminfos$p; if (p === null) this.p_rteperminfos$v = v; else p[0] = v; }
  get p_rteperminfos$(): Arr<List> { return (this.p_rteperminfos$p ??= fieldBox(this.p_rteperminfos$v, "ptr")); }
  /** JoinExprs for RTE_JOIN p_rtable entries */
  p_joinexprs: List = null;
  /** Bitmapsets showing nulling outer joins */
  p_nullingrels: List = null;
  p_joinlist: List = null;
  p_namespace: List = null;
  /** p_lateral_only items visible? */
  p_lateral_active: boolean = false;
  /** current namespace for common table exprs */
  p_ctenamespace: List = null;
  /** common table exprs not yet in namespace */
  p_future_ctes: List = null;
  /** this query's containing CTE */
  p_parent_cte: CommonTableExpr = null;
  /** INSERT/UPDATE/DELETE/MERGE target rel */
  p_target_relation: RelationData = null;
  /** target rel's NSItem, or NULL */
  p_target_nsitem: ParseNamespaceItem = null;
  /** NSItem for grouping, or NULL */
  p_grouping_nsitem: ParseNamespaceItem = null;
  /** raw representations of window clauses */
  p_windowdefs: List = null;
  /** what kind of expression we're parsing */
  p_expr_kind: ParseExprKind = 0;
  /** next targetlist resno to assign */
  p_next_resno: number = 0;
  /** junk tlist entries for multiassign */
  p_multiassign_exprs: List = null;
  /** raw FOR UPDATE/FOR SHARE info */
  p_locking_clause: List = null;
  p_locked_from_parent: boolean = false;
  p_resolve_unknowns: boolean = false;
  /** curr env, incl refs to enclosing env */
  p_queryEnv: QueryEnvironment = null;
  p_hasAggs: boolean = false;
  p_hasWindowFuncs: boolean = false;
  p_hasTargetSRFs: boolean = false;
  p_hasSubLinks: boolean = false;
  p_hasModifyingCTE: boolean = false;
  /** most recent set-returning func/op found */
  p_last_srf: Node = null;
  p_pre_columnref_hook: PreParseColumnRefHook = null;
  p_post_columnref_hook: PostParseColumnRefHook = null;
  p_paramref_hook: ParseParamRefHook = null;
  p_coerce_param_hook: CoerceParamHook = null;
  /** common passthrough link for above */
  p_ref_hook_state: any = null;
  $copy(s: any): void { this.parentParseState = s.parentParseState; this.p_sourcetext = s.p_sourcetext; this.p_rtable = s.p_rtable; this.p_rteperminfos = s.p_rteperminfos; this.p_joinexprs = s.p_joinexprs; this.p_nullingrels = s.p_nullingrels; this.p_joinlist = s.p_joinlist; this.p_namespace = s.p_namespace; this.p_lateral_active = s.p_lateral_active; this.p_ctenamespace = s.p_ctenamespace; this.p_future_ctes = s.p_future_ctes; this.p_parent_cte = s.p_parent_cte; this.p_target_relation = s.p_target_relation; this.p_target_nsitem = s.p_target_nsitem; this.p_grouping_nsitem = s.p_grouping_nsitem; this.p_windowdefs = s.p_windowdefs; this.p_expr_kind = s.p_expr_kind; this.p_next_resno = s.p_next_resno; this.p_multiassign_exprs = s.p_multiassign_exprs; this.p_locking_clause = s.p_locking_clause; this.p_locked_from_parent = s.p_locked_from_parent; this.p_resolve_unknowns = s.p_resolve_unknowns; this.p_queryEnv = s.p_queryEnv; this.p_hasAggs = s.p_hasAggs; this.p_hasWindowFuncs = s.p_hasWindowFuncs; this.p_hasTargetSRFs = s.p_hasTargetSRFs; this.p_hasSubLinks = s.p_hasSubLinks; this.p_hasModifyingCTE = s.p_hasModifyingCTE; this.p_last_srf = s.p_last_srf; this.p_pre_columnref_hook = s.p_pre_columnref_hook; this.p_post_columnref_hook = s.p_post_columnref_hook; this.p_paramref_hook = s.p_paramref_hook; this.p_coerce_param_hook = s.p_coerce_param_hook; this.p_ref_hook_state = s.p_ref_hook_state; }
  $clear(): void { this.parentParseState = null; this.p_sourcetext = null; this.p_rtable = null; this.p_rteperminfos = null; this.p_joinexprs = null; this.p_nullingrels = null; this.p_joinlist = null; this.p_namespace = null; this.p_lateral_active = false; this.p_ctenamespace = null; this.p_future_ctes = null; this.p_parent_cte = null; this.p_target_relation = null; this.p_target_nsitem = null; this.p_grouping_nsitem = null; this.p_windowdefs = null; this.p_expr_kind = 0; this.p_next_resno = 0; this.p_multiassign_exprs = null; this.p_locking_clause = null; this.p_locked_from_parent = false; this.p_resolve_unknowns = false; this.p_queryEnv = null; this.p_hasAggs = false; this.p_hasWindowFuncs = false; this.p_hasTargetSRFs = false; this.p_hasSubLinks = false; this.p_hasModifyingCTE = false; this.p_last_srf = null; this.p_pre_columnref_hook = null; this.p_post_columnref_hook = null; this.p_paramref_hook = null; this.p_coerce_param_hook = null; this.p_ref_hook_state = null; }
  static at(p: ParseState, i: number): ParseState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 224;
  static $layout: Layout = [["parentParseState", 0, "ptr", 0], ["p_sourcetext", 8, "ptr", 0], ["p_rtable", 16, "ptr", 0], ["p_rteperminfos", 24, "ptr", 0], ["p_joinexprs", 32, "ptr", 0], ["p_nullingrels", 40, "ptr", 0], ["p_joinlist", 48, "ptr", 0], ["p_namespace", 56, "ptr", 0], ["p_lateral_active", 64, "bool", 0], ["p_ctenamespace", 72, "ptr", 0], ["p_future_ctes", 80, "ptr", 0], ["p_parent_cte", 88, "ptr", 0], ["p_target_relation", 96, "ptr", 0], ["p_target_nsitem", 104, "ptr", 0], ["p_grouping_nsitem", 112, "ptr", 0], ["p_windowdefs", 120, "ptr", 0], ["p_expr_kind", 128, "e32", 0], ["p_next_resno", 132, "i32", 0], ["p_multiassign_exprs", 136, "ptr", 0], ["p_locking_clause", 144, "ptr", 0], ["p_locked_from_parent", 152, "bool", 0], ["p_resolve_unknowns", 153, "bool", 0], ["p_queryEnv", 160, "ptr", 0], ["p_hasAggs", 168, "bool", 0], ["p_hasWindowFuncs", 169, "bool", 0], ["p_hasTargetSRFs", 170, "bool", 0], ["p_hasSubLinks", 171, "bool", 0], ["p_hasModifyingCTE", 172, "bool", 0], ["p_last_srf", 176, "ptr", 0], ["p_pre_columnref_hook", 184, "ptr", 0], ["p_post_columnref_hook", 192, "ptr", 0], ["p_paramref_hook", 200, "ptr", 0], ["p_coerce_param_hook", 208, "ptr", 0], ["p_ref_hook_state", 216, "ptr", 0]];
}

/**
 * An element of a namespace list.
 *
 * p_names contains the table name and column names exposed by this nsitem.
 * (Typically it's equal to p_rte->eref, but for a JOIN USING alias it's
 * equal to p_rte->join_using_alias.  Since the USING columns will be the
 * join's first N columns, the net effect is just that we expose only those
 * join columns via this nsitem.)
 *
 * p_rte and p_rtindex link to the underlying rangetable entry, and
 * p_perminfo to the entry in rteperminfos.
 *
 * The p_nscolumns array contains info showing how to construct Vars
 * referencing the names appearing in the p_names->colnames list.
 *
 * Namespace items with p_rel_visible set define which RTEs are accessible by
 * qualified names, while those with p_cols_visible set define which RTEs are
 * accessible by unqualified names.  These sets are different because a JOIN
 * without an alias does not hide the contained tables (so they must be
 * visible for qualified references) but it does hide their columns
 * (unqualified references to the columns refer to the JOIN, not the member
 * tables, so we must not complain that such a reference is ambiguous).
 * Conversely, a subquery without an alias does not hide the columns selected
 * by the subquery, but it does hide the auto-generated relation name (so the
 * subquery columns are visible for unqualified references only).  Various
 * special RTEs such as NEW/OLD for rules may also appear with only one flag
 * set.
 *
 * While processing the FROM clause, namespace items may appear with
 * p_lateral_only set, meaning they are visible only to LATERAL
 * subexpressions.  (The pstate's p_lateral_active flag tells whether we are
 * inside such a subexpression at the moment.)  If p_lateral_ok is not set,
 * it's an error to actually use such a namespace item.  One might think it
 * would be better to just exclude such items from visibility, but the wording
 * of SQL:2008 requires us to do it this way.  We also use p_lateral_ok to
 * forbid LATERAL references to an UPDATE/DELETE target table.
 *
 * While processing the RETURNING clause, special namespace items are added to
 * refer to the OLD and NEW state of the result relation.  These namespace
 * items have p_returning_type set appropriately, for use when creating Vars.
 * For convenience, this information is duplicated on each namespace column.
 *
 * At no time should a namespace list contain two entries that conflict
 * according to the rules in checkNameSpaceConflicts; but note that those
 * are more complicated than "must have different alias names", so in practice
 * code searching a namespace list has to check for ambiguous references.
 */
export class ParseNamespaceItem extends Struct {
  /** Table and column names */
  p_names: Alias = null;
  /** The relation's rangetable entry */
  p_rte: RangeTblEntry = null;
  /** The relation's index in the rangetable */
  p_rtindex: number = 0;
  /** The relation's rteperminfos entry */
  p_perminfo: RTEPermissionInfo = null;
  /** per-column data */
  p_nscolumns: ParseNamespaceColumn = null;
  /** Relation name is visible? */
  p_rel_visible: boolean = false;
  /** Column names visible as unqualified refs? */
  p_cols_visible: boolean = false;
  /** Is only visible to LATERAL expressions? */
  p_lateral_only: boolean = false;
  /** If so, does join type allow use? */
  p_lateral_ok: boolean = false;
  /** Is OLD/NEW for use in RETURNING? */
  p_returning_type: VarReturningType = 0;
  $copy(s: any): void { this.p_names = s.p_names; this.p_rte = s.p_rte; this.p_rtindex = s.p_rtindex; this.p_perminfo = s.p_perminfo; this.p_nscolumns = s.p_nscolumns; this.p_rel_visible = s.p_rel_visible; this.p_cols_visible = s.p_cols_visible; this.p_lateral_only = s.p_lateral_only; this.p_lateral_ok = s.p_lateral_ok; this.p_returning_type = s.p_returning_type; }
  $clear(): void { this.p_names = null; this.p_rte = null; this.p_rtindex = 0; this.p_perminfo = null; this.p_nscolumns = null; this.p_rel_visible = false; this.p_cols_visible = false; this.p_lateral_only = false; this.p_lateral_ok = false; this.p_returning_type = 0; }
  static at(p: ParseNamespaceItem, i: number): ParseNamespaceItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["p_names", 0, "ptr", 0], ["p_rte", 8, "ptr", 0], ["p_rtindex", 16, "i32", 0], ["p_perminfo", 24, "ptr", 0], ["p_nscolumns", 32, "ptr", 0], ["p_rel_visible", 40, "bool", 0], ["p_cols_visible", 41, "bool", 0], ["p_lateral_only", 42, "bool", 0], ["p_lateral_ok", 43, "bool", 0], ["p_returning_type", 44, "e32", 0]];
}

/**
 * Data about one column of a ParseNamespaceItem.
 *
 * We track the info needed to construct a Var referencing the column
 * (but only for user-defined columns; system column references and
 * whole-row references are handled separately).
 *
 * p_varno and p_varattno identify the semantic referent, which is a
 * base-relation column unless the reference is to a join USING column that
 * isn't semantically equivalent to either join input column (because it is a
 * FULL join or the input column requires a type coercion).  In those cases
 * p_varno and p_varattno refer to the JOIN RTE.
 *
 * p_varnosyn and p_varattnosyn are either identical to p_varno/p_varattno,
 * or they specify the column's position in an aliased JOIN RTE that hides
 * the semantic referent RTE's refname.  (That could be either the JOIN RTE
 * in which this ParseNamespaceColumn entry exists, or some lower join level.)
 *
 * If an RTE contains a dropped column, its ParseNamespaceColumn struct
 * is all-zeroes.  (Conventionally, test for p_varno == 0 to detect this.)
 */
export class ParseNamespaceColumn extends Struct {
  /** rangetable index */
  p_varno: Index = 0;
  /** attribute number of the column */
  p_varattno: AttrNumber = 0;
  /** pg_type OID */
  p_vartype: Oid = 0;
  /** type modifier value */
  p_vartypmod: number = 0;
  /** OID of collation, or InvalidOid */
  p_varcollid: Oid = 0;
  /** for RETURNING OLD/NEW */
  p_varreturningtype: VarReturningType = 0;
  /** rangetable index of syntactic referent */
  p_varnosyn: Index = 0;
  /** attribute number of syntactic referent */
  p_varattnosyn: AttrNumber = 0;
  /** not included in star expansion */
  p_dontexpand: boolean = false;
  $copy(s: any): void { this.p_varno = s.p_varno; this.p_varattno = s.p_varattno; this.p_vartype = s.p_vartype; this.p_vartypmod = s.p_vartypmod; this.p_varcollid = s.p_varcollid; this.p_varreturningtype = s.p_varreturningtype; this.p_varnosyn = s.p_varnosyn; this.p_varattnosyn = s.p_varattnosyn; this.p_dontexpand = s.p_dontexpand; }
  $clear(): void { this.p_varno = 0; this.p_varattno = 0; this.p_vartype = 0; this.p_vartypmod = 0; this.p_varcollid = 0; this.p_varreturningtype = 0; this.p_varnosyn = 0; this.p_varattnosyn = 0; this.p_dontexpand = false; }
  static at(p: ParseNamespaceColumn, i: number): ParseNamespaceColumn { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["p_varno", 0, "u32", 0], ["p_varattno", 4, "i16", 0], ["p_vartype", 8, "u32", 0], ["p_vartypmod", 12, "i32", 0], ["p_varcollid", 16, "u32", 0], ["p_varreturningtype", 20, "e32", 0], ["p_varnosyn", 24, "u32", 0], ["p_varattnosyn", 28, "i16", 0], ["p_dontexpand", 30, "bool", 0]];
}

/** Support for parser_errposition_callback function */
export class ParseCallbackState extends Struct {
  pstate: ParseState = null;
  location: number = 0;
  errcallback: ErrorContextCallback = new ErrorContextCallback();
  $copy(s: any): void { this.pstate = s.pstate; this.location = s.location; this.errcallback.$set(s.errcallback); }
  $clear(): void { this.pstate = null; this.location = 0; this.errcallback.$zero(); }
  static at(p: ParseCallbackState, i: number): ParseCallbackState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["pstate", 0, "ptr", 0], ["location", 8, "i32", 0], ["errcallback", 16, "obj", 0, () => ErrorContextCallback]];
}

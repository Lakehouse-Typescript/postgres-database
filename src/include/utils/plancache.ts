import { dlist_node } from '../lib/ilist.ts';
import { Arr, Layout, Ptr, Struct, elemAt, fieldBox, owned } from '../../runtime/c.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { TransactionId } from '../c.ts';
import type { SearchPathMatcher } from '../catalog/namespace.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { Node } from '../nodes/nodes.ts';
import type { ParserSetupHook } from '../nodes/params.ts';
import type { Query, RawStmt } from '../nodes/parsenodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Oid } from '../postgres_ext.ts';
import type { CommandTag } from '../tcop/cmdtag.ts';

export const CACHEDPLANSOURCE_MAGIC = 195726186;
export const CACHEDPLAN_MAGIC = 953717834;
export const CACHEDEXPR_MAGIC = 838275847;

/** possible values for plan_cache_mode */

export type PlanCacheMode = number;
export const PLAN_CACHE_MODE_AUTO: number = 0;
export const PLAN_CACHE_MODE_FORCE_GENERIC_PLAN: number = 1;
export const PLAN_CACHE_MODE_FORCE_CUSTOM_PLAN: number = 2;
export type PostRewriteHook = (a0: List, a1: any) => void;

/**
 * CachedPlanSource (which might better have been called CachedQuery)
 * represents a SQL query that we expect to use multiple times.  It stores the
 * query source text, the source parse tree, and the analyzed-and-rewritten
 * query tree, as well as adjunct data.  Cache invalidation can happen as a
 * result of DDL affecting objects used by the query.  In that case we discard
 * the analyzed-and-rewritten query tree, and rebuild it when next needed.
 *
 * There are two ways in which the source query can be represented: either
 * as a raw parse tree, or as an analyzed-but-not-rewritten parse tree.
 * In the latter case we expect that cache invalidation need not affect
 * the parse-analysis results, only the rewriting and planning steps.
 * Only one of raw_parse_tree and analyzed_parse_tree can be non-NULL.
 * (If both are NULL, the CachedPlanSource represents an empty query.)
 * Note that query_string is typically just an empty string when the
 * source query is an analyzed parse tree; also, param_types, num_params,
 * parserSetup, and parserSetupArg will not be used.
 *
 * An actual execution plan, represented by CachedPlan, is derived from the
 * CachedPlanSource when we need to execute the query.  The plan could be
 * either generic (usable with any set of plan parameters) or custom (for a
 * specific set of parameters).  plancache.c contains the logic that decides
 * which way to do it for any particular execution.  If we are using a generic
 * cached plan then it is meant to be re-used across multiple executions, so
 * callers must always treat CachedPlans as read-only.
 *
 * Once successfully built and "saved", CachedPlanSources typically live
 * for the life of the backend, although they can be dropped explicitly.
 * CachedPlans are reference-counted and go away automatically when the last
 * reference is dropped.  A CachedPlan can outlive the CachedPlanSource it
 * was created from.
 *
 * An "unsaved" CachedPlanSource can be used for generating plans, but it
 * lives in transient storage and will not be updated in response to sinval
 * events.
 *
 * CachedPlans made from saved CachedPlanSources are likewise in permanent
 * storage, so to avoid memory leaks, the reference-counted references to them
 * must be held in permanent data structures or ResourceOwners.  CachedPlans
 * made from unsaved CachedPlanSources are in children of the caller's
 * memory context, so references to them should not be longer-lived than
 * that context.  (Reference counting is somewhat pro forma in that case,
 * though it may be useful if the CachedPlan can be discarded early.)
 *
 * A CachedPlanSource has two associated memory contexts: one that holds the
 * struct itself, the query source text and the source parse tree, and another
 * context that holds the rewritten query tree and associated data.  This
 * allows the query tree to be discarded easily when it is invalidated.
 *
 * Some callers wish to use the CachedPlan API even with one-shot queries
 * that have no reason to be saved at all.  We therefore support a "oneshot"
 * variant that does no data copying or invalidation checking.  In this case
 * there are no separate memory contexts: the CachedPlanSource struct and
 * all subsidiary data live in the caller's CurrentMemoryContext, and there
 * is no way to free memory short of clearing that entire context.  A oneshot
 * plan is always treated as unsaved.
 */
export class CachedPlanSource extends Struct {
  /** should equal CACHEDPLANSOURCE_MAGIC */
  magic: number = 0;
  /** output of raw_parser(), or NULL */
  raw_parse_tree: RawStmt = null;
  /** analyzed parse tree, or NULL */
  analyzed_parse_tree: Query = null;
  /** source text of query */
  query_string: Ptr = null;
  /** command tag for query */
  commandTag: CommandTag = 0;
  /** array of parameter type OIDs, or NULL */
  param_types: Arr<Oid> = null;
  /** length of param_types array */
  num_params: number = 0;
  /** alternative parameter spec method */
  parserSetup: ParserSetupHook = null;
  parserSetupArg: any = null;
  /** see SetPostRewriteHook */
  postRewrite: PostRewriteHook = null;
  postRewriteArg: any = null;
  /** cursor options used for planning */
  cursor_options: number = 0;
  /** disallow change in result tupdesc? */
  fixed_result: boolean = false;
  /** result type; NULL = doesn't return tuples */
  resultDesc: TupleDescData = null;
  /** memory context holding all above */
  context: MemoryContextData = null;
  /** list of Query nodes, or NIL if not valid */
  query_list: List = null;
  /** OIDs of relations the queries depend on */
  relationOids$v: List = null;
  relationOids$p: Arr<List> = null;
  get relationOids(): List { const p = this.relationOids$p; return p === null ? this.relationOids$v : p[0]; }
  set relationOids(v: List) { const p = this.relationOids$p; if (p === null) this.relationOids$v = v; else p[0] = v; }
  get relationOids$(): Arr<List> { return (this.relationOids$p ??= fieldBox(this.relationOids$v, "ptr")); }
  /** other dependencies, as PlanInvalItems */
  invalItems$v: List = null;
  invalItems$p: Arr<List> = null;
  get invalItems(): List { const p = this.invalItems$p; return p === null ? this.invalItems$v : p[0]; }
  set invalItems(v: List) { const p = this.invalItems$p; if (p === null) this.invalItems$v = v; else p[0] = v; }
  get invalItems$(): Arr<List> { return (this.invalItems$p ??= fieldBox(this.invalItems$v, "ptr")); }
  search_path: SearchPathMatcher = null;
  /** context holding the above, or NULL */
  query_context: MemoryContextData = null;
  /** Role ID we did rewriting for */
  rewriteRoleId: Oid = 0;
  /** row_security used during rewrite */
  rewriteRowSecurity: boolean = false;
  /** is rewritten query specific to the above? */
  dependsOnRLS$v: boolean = false;
  dependsOnRLS$p: Arr<boolean> = null;
  get dependsOnRLS(): boolean { const p = this.dependsOnRLS$p; return p === null ? this.dependsOnRLS$v : p[0]; }
  set dependsOnRLS(v: boolean) { const p = this.dependsOnRLS$p; if (p === null) this.dependsOnRLS$v = v; else p[0] = v; }
  get dependsOnRLS$(): Arr<boolean> { return (this.dependsOnRLS$p ??= fieldBox(this.dependsOnRLS$v, "bool")); }
  /** generic plan, or NULL if not valid */
  gplan: CachedPlan = null;
  /** is it a "oneshot" plan? */
  is_oneshot: boolean = false;
  /** has CompleteCachedPlan been done? */
  is_complete: boolean = false;
  /** has CachedPlanSource been "saved"? */
  is_saved: boolean = false;
  /** is the query_list currently valid? */
  is_valid: boolean = false;
  /** increments each time we create a plan */
  generation: number = 0;
  /** list link, if is_saved */
  node: dlist_node = owned(new dlist_node(), this);
  /** cost of generic plan, or -1 if not known */
  generic_cost: number = 0;
  /** total cost of custom plans so far */
  total_custom_cost: number = 0;
  /** # of custom plans included in total */
  num_custom_plans: bigint = 0n;
  /** # of generic plans */
  num_generic_plans: bigint = 0n;
  $copy(s: any): void { this.magic = s.magic; this.raw_parse_tree = s.raw_parse_tree; this.analyzed_parse_tree = s.analyzed_parse_tree; this.query_string = s.query_string; this.commandTag = s.commandTag; this.param_types = s.param_types; this.num_params = s.num_params; this.parserSetup = s.parserSetup; this.parserSetupArg = s.parserSetupArg; this.postRewrite = s.postRewrite; this.postRewriteArg = s.postRewriteArg; this.cursor_options = s.cursor_options; this.fixed_result = s.fixed_result; this.resultDesc = s.resultDesc; this.context = s.context; this.query_list = s.query_list; this.relationOids = s.relationOids; this.invalItems = s.invalItems; this.search_path = s.search_path; this.query_context = s.query_context; this.rewriteRoleId = s.rewriteRoleId; this.rewriteRowSecurity = s.rewriteRowSecurity; this.dependsOnRLS = s.dependsOnRLS; this.gplan = s.gplan; this.is_oneshot = s.is_oneshot; this.is_complete = s.is_complete; this.is_saved = s.is_saved; this.is_valid = s.is_valid; this.generation = s.generation; this.node.$set(s.node); this.generic_cost = s.generic_cost; this.total_custom_cost = s.total_custom_cost; this.num_custom_plans = s.num_custom_plans; this.num_generic_plans = s.num_generic_plans; }
  $clear(): void { this.magic = 0; this.raw_parse_tree = null; this.analyzed_parse_tree = null; this.query_string = null; this.commandTag = 0; this.param_types = null; this.num_params = 0; this.parserSetup = null; this.parserSetupArg = null; this.postRewrite = null; this.postRewriteArg = null; this.cursor_options = 0; this.fixed_result = false; this.resultDesc = null; this.context = null; this.query_list = null; this.relationOids = null; this.invalItems = null; this.search_path = null; this.query_context = null; this.rewriteRoleId = 0; this.rewriteRowSecurity = false; this.dependsOnRLS = false; this.gplan = null; this.is_oneshot = false; this.is_complete = false; this.is_saved = false; this.is_valid = false; this.generation = 0; this.node.$zero(); this.generic_cost = 0; this.total_custom_cost = 0; this.num_custom_plans = 0n; this.num_generic_plans = 0n; }
  static at(p: CachedPlanSource, i: number): CachedPlanSource { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 224;
  static $layout: Layout = [["magic", 0, "i32", 0], ["raw_parse_tree", 8, "ptr", 0], ["analyzed_parse_tree", 16, "ptr", 0], ["query_string", 24, "ptr", 0], ["commandTag", 32, "e32", 0], ["param_types", 40, "ptr", 0], ["num_params", 48, "i32", 0], ["parserSetup", 56, "ptr", 0], ["parserSetupArg", 64, "ptr", 0], ["postRewrite", 72, "ptr", 0], ["postRewriteArg", 80, "ptr", 0], ["cursor_options", 88, "i32", 0], ["fixed_result", 92, "bool", 0], ["resultDesc", 96, "ptr", 0], ["context", 104, "ptr", 0], ["query_list", 112, "ptr", 0], ["relationOids", 120, "ptr", 0], ["invalItems", 128, "ptr", 0], ["search_path", 136, "ptr", 0], ["query_context", 144, "ptr", 0], ["rewriteRoleId", 152, "u32", 0], ["rewriteRowSecurity", 156, "bool", 0], ["dependsOnRLS", 157, "bool", 0], ["gplan", 160, "ptr", 0], ["is_oneshot", 168, "bool", 0], ["is_complete", 169, "bool", 0], ["is_saved", 170, "bool", 0], ["is_valid", 171, "bool", 0], ["generation", 172, "i32", 0], ["node", 176, "obj", 0, () => dlist_node], ["generic_cost", 192, "f64", 0], ["total_custom_cost", 200, "f64", 0], ["num_custom_plans", 208, "i64", 0], ["num_generic_plans", 216, "i64", 0]];
}

/**
 * CachedPlan represents an execution plan derived from a CachedPlanSource.
 * The reference count includes both the link from the parent CachedPlanSource
 * (if any), and any active plan executions, so the plan can be discarded
 * exactly when refcount goes to zero.  Both the struct itself and the
 * subsidiary data live in the context denoted by the context field.
 * This makes it easy to free a no-longer-needed cached plan.  (However,
 * if is_oneshot is true, the context does not belong solely to the CachedPlan
 * so no freeing is possible.)
 */
export class CachedPlan extends Struct {
  /** should equal CACHEDPLAN_MAGIC */
  magic: number = 0;
  /** list of PlannedStmts */
  stmt_list: List = null;
  /** is it a "oneshot" plan? */
  is_oneshot: boolean = false;
  /** is CachedPlan in a long-lived context? */
  is_saved: boolean = false;
  /** is the stmt_list currently valid? */
  is_valid: boolean = false;
  /** Role ID the plan was created for */
  planRoleId: Oid = 0;
  /** is plan specific to that role? */
  dependsOnRole: boolean = false;
  saved_xmin: TransactionId = 0;
  /** parent's generation number for this plan */
  generation: number = 0;
  /** count of live references to this struct */
  refcount: number = 0;
  /** context containing this CachedPlan */
  context: MemoryContextData = null;
  $copy(s: any): void { this.magic = s.magic; this.stmt_list = s.stmt_list; this.is_oneshot = s.is_oneshot; this.is_saved = s.is_saved; this.is_valid = s.is_valid; this.planRoleId = s.planRoleId; this.dependsOnRole = s.dependsOnRole; this.saved_xmin = s.saved_xmin; this.generation = s.generation; this.refcount = s.refcount; this.context = s.context; }
  $clear(): void { this.magic = 0; this.stmt_list = null; this.is_oneshot = false; this.is_saved = false; this.is_valid = false; this.planRoleId = 0; this.dependsOnRole = false; this.saved_xmin = 0; this.generation = 0; this.refcount = 0; this.context = null; }
  static at(p: CachedPlan, i: number): CachedPlan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["magic", 0, "i32", 0], ["stmt_list", 8, "ptr", 0], ["is_oneshot", 16, "bool", 0], ["is_saved", 17, "bool", 0], ["is_valid", 18, "bool", 0], ["planRoleId", 20, "u32", 0], ["dependsOnRole", 24, "bool", 0], ["saved_xmin", 28, "u32", 0], ["generation", 32, "i32", 0], ["refcount", 36, "i32", 0], ["context", 40, "ptr", 0]];
}

/**
 * CachedExpression is a low-overhead mechanism for caching the planned form
 * of standalone scalar expressions.  While such expressions are not usually
 * subject to cache invalidation events, that can happen, for example because
 * of replacement of a SQL function that was inlined into the expression.
 * The plancache takes care of storing the expression tree and marking it
 * invalid if a cache invalidation occurs, but the caller must notice the
 * !is_valid status and discard the obsolete expression without reusing it.
 * We do not store the original parse tree, only the planned expression;
 * this is an optimization based on the assumption that we usually will not
 * need to replan for the life of the session.
 */
export class CachedExpression extends Struct {
  /** should equal CACHEDEXPR_MAGIC */
  magic: number = 0;
  /** planned form of expression */
  expr: Node = null;
  /** is the expression still valid? */
  is_valid: boolean = false;
  /** OIDs of relations the expr depends on */
  relationOids: List = null;
  /** other dependencies, as PlanInvalItems */
  invalItems: List = null;
  /** context containing this CachedExpression */
  context: MemoryContextData = null;
  /** link in global list of CachedExpressions */
  node: dlist_node = owned(new dlist_node(), this);
  $copy(s: any): void { this.magic = s.magic; this.expr = s.expr; this.is_valid = s.is_valid; this.relationOids = s.relationOids; this.invalItems = s.invalItems; this.context = s.context; this.node.$set(s.node); }
  $clear(): void { this.magic = 0; this.expr = null; this.is_valid = false; this.relationOids = null; this.invalItems = null; this.context = null; this.node.$zero(); }
  static at(p: CachedExpression, i: number): CachedExpression { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["magic", 0, "i32", 0], ["expr", 8, "ptr", 0], ["is_valid", 16, "bool", 0], ["relationOids", 24, "ptr", 0], ["invalItems", 32, "ptr", 0], ["context", 40, "ptr", 0], ["node", 48, "obj", 0, () => dlist_node]];
}

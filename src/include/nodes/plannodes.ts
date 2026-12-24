import { Arr, Layout, Ptr, Struct, bare, elemAt, fieldBox } from '../../runtime/c.ts';
import type { AttrNumber } from '../access/attnum.ts';
import type { ScanDirection } from '../access/sdir.ts';
import type { StrategyNumber } from '../access/stratnum.ts';
import type { Index } from '../c.ts';
import type { Bitmapset } from './bitmapset.ts';
import type { CustomScanMethods } from './extensible.ts';
import type { LockClauseStrength, LockWaitPolicy } from './lockoptions.ts';
import type { AggSplit, AggStrategy, Cardinality, CmdType, Cost, JoinType, LimitOption, Node, NodeTag, OnConflictAction, ParseLoc, SetOpCmd, SetOpStrategy } from './nodes.ts';
import type { TableSampleClause } from './parsenodes.ts';
import type { List } from './pg_list.ts';
import type { TableFunc, Var } from './primnodes.ts';
import type { Oid } from '../postgres_ext.ts';

/**
 * RowMarkType -
 *   enums for types of row-marking operations
 *
 * The first four of these values represent different lock strengths that
 * we can take on tuples according to SELECT FOR [KEY] UPDATE/SHARE requests.
 * We support these on regular tables, as well as on foreign tables whose FDWs
 * report support for late locking.  For other foreign tables, any locking
 * that might be done for such requests must happen during the initial row
 * fetch; their FDWs provide no mechanism for going back to lock a row later.
 * This means that the semantics will be a bit different than for a local
 * table; in particular we are likely to lock more rows than would be locked
 * locally, since remote rows will be locked even if they then fail
 * locally-checked restriction or join quals.  However, the prospect of
 * doing a separate remote query to lock each selected row is usually pretty
 * unappealing, so early locking remains a credible design choice for FDWs.
 *
 * When doing UPDATE/DELETE/MERGE/SELECT FOR UPDATE/SHARE, we have to uniquely
 * identify all the source rows, not only those from the target relations, so
 * that we can perform EvalPlanQual rechecking at need.  For plain tables we
 * can just fetch the TID, much as for a target relation; this case is
 * represented by ROW_MARK_REFERENCE.  Otherwise (for example for VALUES or
 * FUNCTION scans) we have to copy the whole row value.  ROW_MARK_COPY is
 * pretty inefficient, since most of the time we'll never need the data; but
 * fortunately the overhead is usually not performance-critical in practice.
 * By default we use ROW_MARK_COPY for foreign tables, but if the FDW has
 * a concept of rowid it can request to use ROW_MARK_REFERENCE instead.
 * (Again, this probably doesn't make sense if a physical remote fetch is
 * needed, but for FDWs that map to local storage it might be credible.)
 */

export const ROW_MARK_EXCLUSIVE: number = 0;
export const ROW_MARK_NOKEYEXCLUSIVE: number = 1;
export const ROW_MARK_SHARE: number = 2;
export const ROW_MARK_KEYSHARE: number = 3;
export const ROW_MARK_REFERENCE: number = 4;
export const ROW_MARK_COPY: number = 5;

/**
 *   PlannedStmtOrigin
 *
 * PlannedStmtOrigin identifies from where a PlannedStmt comes from.
 */

export const PLAN_STMT_UNKNOWN: number = 0;
export const PLAN_STMT_INTERNAL: number = 1;
export const PLAN_STMT_STANDARD: number = 2;
export const PLAN_STMT_CACHE_GENERIC: number = 3;
export const PLAN_STMT_CACHE_CUSTOM: number = 4;

/**
 *  ResultType -
 *   Classification of Result nodes
 */

export const RESULT_TYPE_GATING: number = 0;
export const RESULT_TYPE_SCAN: number = 1;
export const RESULT_TYPE_JOIN: number = 2;
export const RESULT_TYPE_UPPER: number = 3;
export const RESULT_TYPE_MINMAX: number = 4;

/**
 *   subquery scan node
 *
 * SubqueryScan is for scanning the output of a sub-query in the range table.
 * We often need an extra plan node above the sub-query's plan to perform
 * expression evaluations (which we can't push into the sub-query without
 * risking changing its semantics).  Although we are not scanning a physical
 * relation, we make this a descendant of Scan anyway for code-sharing
 * purposes.
 *
 * SubqueryScanStatus caches the trivial_subqueryscan property of the node.
 * SUBQUERY_SCAN_UNKNOWN means not yet determined.  This is only used during
 * planning.
 *
 * Note: we store the sub-plan in the type-specific subplan field, not in
 * the generic lefttree field as you might expect.  This is because we do
 * not want plan-tree-traversal routines to recurse into the subplan without
 * knowing that they are changing Query contexts.
 */

export const SUBQUERY_SCAN_UNKNOWN: number = 0;
export const SUBQUERY_SCAN_TRIVIAL: number = 1;
export const SUBQUERY_SCAN_NONTRIVIAL: number = 2;

/**
 * PartitionPruneStepCombine - Information to prune using a BoolExpr clause
 *
 * For BoolExpr clauses, we combine the set of partitions determined for each
 * of the argument clauses.
 */

export const PARTPRUNE_COMBINE_UNION: number = 0;
export const PARTPRUNE_COMBINE_INTERSECT: number = 1;

/**
 * MonotonicFunction
 *
 * Allows the planner to track monotonic properties of functions.  A function
 * is monotonically increasing if a subsequent call cannot yield a lower value
 * than the previous call.  A monotonically decreasing function cannot yield a
 * higher value on subsequent calls, and a function which is both must return
 * the same value on each call.
 */

export const MONOTONICFUNC_NONE: number = 0;
export const MONOTONICFUNC_INCREASING: number = 1;
export const MONOTONICFUNC_DECREASING: number = 2;
export const MONOTONICFUNC_BOTH: number = 3;
export type RowMarkType = number;
export type PlannedStmtOrigin = number;
export type ResultType = number;
export type SubqueryScanStatus = number;
export type PartitionPruneCombineOp = number;
export type MonotonicFunction = number;

/**
 *   PlannedStmt node
 *
 * The output of the planner is a Plan tree headed by a PlannedStmt node.
 * PlannedStmt holds the "one time" information needed by the executor.
 *
 * For simplicity in APIs, we also wrap utility statements in PlannedStmt
 * nodes; in such cases, commandType == CMD_UTILITY, the statement itself
 * is in the utilityStmt field, and the rest of the struct is mostly dummy.
 * (We do use canSetTag, stmt_location, stmt_len, and possibly queryId.)
 *
 * PlannedStmt, as well as all varieties of Plan, do not support equal(),
 * not because it's not sensible but because we currently have no need.
 */
export class PlannedStmt extends Struct {
  type: NodeTag = 0;
  commandType: CmdType = 0;
  queryId: bigint = 0n;
  planId: bigint = 0n;
  planOrigin: PlannedStmtOrigin = 0;
  hasReturning: boolean = false;
  hasModifyingCTE: boolean = false;
  canSetTag: boolean = false;
  transientPlan: boolean = false;
  dependsOnRole: boolean = false;
  parallelModeNeeded: boolean = false;
  jitFlags: number = 0;
  planTree: Plan = null;
  partPruneInfos: List = null;
  rtable: List = null;
  unprunableRelids: Bitmapset = null;
  permInfos: List = null;
  resultRelationRelids: Bitmapset = null;
  appendRelations: List = null;
  subplans: List = null;
  subrtinfos: List = null;
  rewindPlanIDs: Bitmapset = null;
  rowMarks: List = null;
  rowMarkRelids: Bitmapset = null;
  relationOids: List = null;
  invalItems: List = null;
  paramExecTypes: List = null;
  utilityStmt: Node = null;
  elidedNodes: List = null;
  extension_state: List = null;
  stmt_location: ParseLoc = 0;
  stmt_len: ParseLoc = 0;
  $copy(s: any): void { this.type = s.type; this.commandType = s.commandType; this.queryId = s.queryId; this.planId = s.planId; this.planOrigin = s.planOrigin; this.hasReturning = s.hasReturning; this.hasModifyingCTE = s.hasModifyingCTE; this.canSetTag = s.canSetTag; this.transientPlan = s.transientPlan; this.dependsOnRole = s.dependsOnRole; this.parallelModeNeeded = s.parallelModeNeeded; this.jitFlags = s.jitFlags; this.planTree = s.planTree; this.partPruneInfos = s.partPruneInfos; this.rtable = s.rtable; this.unprunableRelids = s.unprunableRelids; this.permInfos = s.permInfos; this.resultRelationRelids = s.resultRelationRelids; this.appendRelations = s.appendRelations; this.subplans = s.subplans; this.subrtinfos = s.subrtinfos; this.rewindPlanIDs = s.rewindPlanIDs; this.rowMarks = s.rowMarks; this.rowMarkRelids = s.rowMarkRelids; this.relationOids = s.relationOids; this.invalItems = s.invalItems; this.paramExecTypes = s.paramExecTypes; this.utilityStmt = s.utilityStmt; this.elidedNodes = s.elidedNodes; this.extension_state = s.extension_state; this.stmt_location = s.stmt_location; this.stmt_len = s.stmt_len; }
  $clear(): void { this.type = 0; this.commandType = 0; this.queryId = 0n; this.planId = 0n; this.planOrigin = 0; this.hasReturning = false; this.hasModifyingCTE = false; this.canSetTag = false; this.transientPlan = false; this.dependsOnRole = false; this.parallelModeNeeded = false; this.jitFlags = 0; this.planTree = null; this.partPruneInfos = null; this.rtable = null; this.unprunableRelids = null; this.permInfos = null; this.resultRelationRelids = null; this.appendRelations = null; this.subplans = null; this.subrtinfos = null; this.rewindPlanIDs = null; this.rowMarks = null; this.rowMarkRelids = null; this.relationOids = null; this.invalItems = null; this.paramExecTypes = null; this.utilityStmt = null; this.elidedNodes = null; this.extension_state = null; this.stmt_location = 0; this.stmt_len = 0; }
  static at(p: PlannedStmt, i: number): PlannedStmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 192;
  static $layout: Layout = [["type", 0, "e32", 0], ["commandType", 4, "e32", 0], ["queryId", 8, "i64", 0], ["planId", 16, "i64", 0], ["planOrigin", 24, "e32", 0], ["hasReturning", 28, "bool", 0], ["hasModifyingCTE", 29, "bool", 0], ["canSetTag", 30, "bool", 0], ["transientPlan", 31, "bool", 0], ["dependsOnRole", 32, "bool", 0], ["parallelModeNeeded", 33, "bool", 0], ["jitFlags", 36, "i32", 0], ["planTree", 40, "ptr", 0], ["partPruneInfos", 48, "ptr", 0], ["rtable", 56, "ptr", 0], ["unprunableRelids", 64, "ptr", 0], ["permInfos", 72, "ptr", 0], ["resultRelationRelids", 80, "ptr", 0], ["appendRelations", 88, "ptr", 0], ["subplans", 96, "ptr", 0], ["subrtinfos", 104, "ptr", 0], ["rewindPlanIDs", 112, "ptr", 0], ["rowMarks", 120, "ptr", 0], ["rowMarkRelids", 128, "ptr", 0], ["relationOids", 136, "ptr", 0], ["invalItems", 144, "ptr", 0], ["paramExecTypes", 152, "ptr", 0], ["utilityStmt", 160, "ptr", 0], ["elidedNodes", 168, "ptr", 0], ["extension_state", 176, "ptr", 0], ["stmt_location", 184, "i32", 0], ["stmt_len", 188, "i32", 0]];
}

/**
 *   Plan node
 *
 * All plan nodes "derive" from the Plan structure by having the
 * Plan structure as the first field.  This ensures that everything works
 * when nodes are cast to Plan's.  (node pointers are frequently cast to Plan*
 * when passed around generically in the executor)
 *
 * We never actually instantiate any Plan nodes; this is just the common
 * abstract superclass for all Plan-type nodes.
 */
export class Plan extends Struct {
  type: NodeTag = 0;
  disabled_nodes: number = 0;
  startup_cost: Cost = 0;
  total_cost: Cost = 0;
  plan_rows: Cardinality = 0;
  plan_width: number = 0;
  parallel_aware: boolean = false;
  parallel_safe: boolean = false;
  async_capable: boolean = false;
  plan_node_id: number = 0;
  targetlist: List = null;
  qual: List = null;
  lefttree: Plan = null;
  righttree: Plan = null;
  initPlan: List = null;
  extParam: Bitmapset = null;
  allParam: Bitmapset = null;
  $copy(s: any): void { this.type = s.type; this.disabled_nodes = s.disabled_nodes; this.startup_cost = s.startup_cost; this.total_cost = s.total_cost; this.plan_rows = s.plan_rows; this.plan_width = s.plan_width; this.parallel_aware = s.parallel_aware; this.parallel_safe = s.parallel_safe; this.async_capable = s.async_capable; this.plan_node_id = s.plan_node_id; this.targetlist = s.targetlist; this.qual = s.qual; this.lefttree = s.lefttree; this.righttree = s.righttree; this.initPlan = s.initPlan; this.extParam = s.extParam; this.allParam = s.allParam; }
  $clear(): void { this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  static at(p: Plan, i: number): Plan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["type", 0, "e32", 0], ["disabled_nodes", 4, "i32", 0], ["startup_cost", 8, "f64", 0], ["total_cost", 16, "f64", 0], ["plan_rows", 24, "f64", 0], ["plan_width", 32, "i32", 0], ["parallel_aware", 36, "bool", 0], ["parallel_safe", 37, "bool", 0], ["async_capable", 38, "bool", 0], ["plan_node_id", 40, "i32", 0], ["targetlist", 48, "ptr", 0], ["qual", 56, "ptr", 0], ["lefttree", 64, "ptr", 0], ["righttree", 72, "ptr", 0], ["initPlan", 80, "ptr", 0], ["extParam", 88, "ptr", 0], ["allParam", 96, "ptr", 0]];
}

/**
 *  Result node -
 *   If no outer plan, evaluate a variable-free targetlist.
 *   If outer plan, return tuples from outer plan (after a level of
 *   projection as shown by targetlist).
 *
 * If resconstantqual isn't NULL, it represents a one-time qualification
 * test (i.e., one that doesn't depend on any variables from the outer plan,
 * so needs to be evaluated only once).
 *
 * relids identifies the relation for which this Result node is generating the
 * tuples. When subplan is not NULL, it should be empty: this node is not
 * generating anything in that case, just acting on tuples generated by the
 * subplan. Otherwise, it contains the relids of the planner relation that
 * the Result represents.
 */
export class Result extends bare(Plan) {
  result_type: ResultType = 0;
  resconstantqual: Node = null;
  relids: Bitmapset = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.result_type = s.result_type; this.resconstantqual = s.resconstantqual; this.relids = s.relids; }
  $clear(): void { super.$clear(); this.result_type = 0; this.resconstantqual = null; this.relids = null; }
  static at(p: Result, i: number): Result { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 128;
  static $layout: Layout = [["result_type", 104, "e32", 0], ["resconstantqual", 112, "ptr", 0], ["relids", 120, "ptr", 0]];
}

/**
 *  ProjectSet node -
 *   Apply a projection that includes set-returning functions to the
 *   output tuples of the outer plan.
 */
export class ProjectSet extends bare(Plan) {
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s);  }
  $clear(): void { super.$clear();  }
  static at(p: ProjectSet, i: number): ProjectSet { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [];
}

/**
 *  ModifyTable node -
 *   Apply rows produced by outer plan to result table(s),
 *   by inserting, updating, or deleting.
 *
 * If the originally named target table is a partitioned table or inheritance
 * tree, both nominalRelation and rootRelation contain the RT index of the
 * partition root or appendrel RTE, which is not otherwise mentioned in the
 * plan.  Otherwise rootRelation is zero.  However, nominalRelation will
 * always be set, as it's the rel that EXPLAIN should claim is the
 * INSERT/UPDATE/DELETE/MERGE target.
 *
 * Note that rowMarks and epqParam are presumed to be valid for all the
 * table(s); they can't contain any info that varies across tables.
 */
export class ModifyTable extends bare(Plan) {
  operation: CmdType = 0;
  canSetTag: boolean = false;
  nominalRelation: Index = 0;
  rootRelation: Index = 0;
  resultRelations: List = null;
  updateColnosLists: List = null;
  withCheckOptionLists: List = null;
  returningOldAlias: Ptr = null;
  returningNewAlias: Ptr = null;
  returningLists: List = null;
  fdwPrivLists: List = null;
  fdwDirectModifyPlans: Bitmapset = null;
  rowMarks: List = null;
  epqParam: number = 0;
  onConflictAction: OnConflictAction = 0;
  arbiterIndexes: List = null;
  onConflictLockStrength: LockClauseStrength = 0;
  onConflictSet: List = null;
  onConflictCols: List = null;
  onConflictWhere: Node = null;
  exclRelRTI: Index = 0;
  exclRelTlist: List = null;
  mergeActionLists: List = null;
  mergeJoinConditions: List = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.operation = s.operation; this.canSetTag = s.canSetTag; this.nominalRelation = s.nominalRelation; this.rootRelation = s.rootRelation; this.resultRelations = s.resultRelations; this.updateColnosLists = s.updateColnosLists; this.withCheckOptionLists = s.withCheckOptionLists; this.returningOldAlias = s.returningOldAlias; this.returningNewAlias = s.returningNewAlias; this.returningLists = s.returningLists; this.fdwPrivLists = s.fdwPrivLists; this.fdwDirectModifyPlans = s.fdwDirectModifyPlans; this.rowMarks = s.rowMarks; this.epqParam = s.epqParam; this.onConflictAction = s.onConflictAction; this.arbiterIndexes = s.arbiterIndexes; this.onConflictLockStrength = s.onConflictLockStrength; this.onConflictSet = s.onConflictSet; this.onConflictCols = s.onConflictCols; this.onConflictWhere = s.onConflictWhere; this.exclRelRTI = s.exclRelRTI; this.exclRelTlist = s.exclRelTlist; this.mergeActionLists = s.mergeActionLists; this.mergeJoinConditions = s.mergeJoinConditions; }
  $clear(): void { super.$clear(); this.operation = 0; this.canSetTag = false; this.nominalRelation = 0; this.rootRelation = 0; this.resultRelations = null; this.updateColnosLists = null; this.withCheckOptionLists = null; this.returningOldAlias = null; this.returningNewAlias = null; this.returningLists = null; this.fdwPrivLists = null; this.fdwDirectModifyPlans = null; this.rowMarks = null; this.epqParam = 0; this.onConflictAction = 0; this.arbiterIndexes = null; this.onConflictLockStrength = 0; this.onConflictSet = null; this.onConflictCols = null; this.onConflictWhere = null; this.exclRelRTI = 0; this.exclRelTlist = null; this.mergeActionLists = null; this.mergeJoinConditions = null; }
  static at(p: ModifyTable, i: number): ModifyTable { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 272;
  static $layout: Layout = [["operation", 104, "e32", 0], ["canSetTag", 108, "bool", 0], ["nominalRelation", 112, "u32", 0], ["rootRelation", 116, "u32", 0], ["resultRelations", 120, "ptr", 0], ["updateColnosLists", 128, "ptr", 0], ["withCheckOptionLists", 136, "ptr", 0], ["returningOldAlias", 144, "ptr", 0], ["returningNewAlias", 152, "ptr", 0], ["returningLists", 160, "ptr", 0], ["fdwPrivLists", 168, "ptr", 0], ["fdwDirectModifyPlans", 176, "ptr", 0], ["rowMarks", 184, "ptr", 0], ["epqParam", 192, "i32", 0], ["onConflictAction", 196, "e32", 0], ["arbiterIndexes", 200, "ptr", 0], ["onConflictLockStrength", 208, "e32", 0], ["onConflictSet", 216, "ptr", 0], ["onConflictCols", 224, "ptr", 0], ["onConflictWhere", 232, "ptr", 0], ["exclRelRTI", 240, "u32", 0], ["exclRelTlist", 248, "ptr", 0], ["mergeActionLists", 256, "ptr", 0], ["mergeJoinConditions", 264, "ptr", 0]];
}

/**
 *  Append node -
 *   Generate the concatenation of the results of sub-plans.
 */
export class Append extends bare(Plan) {
  apprelids: Bitmapset = null;
  child_append_relid_sets: List = null;
  appendplans: List = null;
  nasyncplans: number = 0;
  first_partial_plan: number = 0;
  part_prune_index: number = 0;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.apprelids = s.apprelids; this.child_append_relid_sets = s.child_append_relid_sets; this.appendplans = s.appendplans; this.nasyncplans = s.nasyncplans; this.first_partial_plan = s.first_partial_plan; this.part_prune_index = s.part_prune_index; }
  $clear(): void { super.$clear(); this.apprelids = null; this.child_append_relid_sets = null; this.appendplans = null; this.nasyncplans = 0; this.first_partial_plan = 0; this.part_prune_index = 0; }
  static at(p: Append, i: number): Append { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["apprelids", 104, "ptr", 0], ["child_append_relid_sets", 112, "ptr", 0], ["appendplans", 120, "ptr", 0], ["nasyncplans", 128, "i32", 0], ["first_partial_plan", 132, "i32", 0], ["part_prune_index", 136, "i32", 0]];
}

/**
 *  MergeAppend node -
 *   Merge the results of pre-sorted sub-plans to preserve the ordering.
 */
export class MergeAppend extends bare(Plan) {
  apprelids: Bitmapset = null;
  child_append_relid_sets: List = null;
  mergeplans: List = null;
  numCols$v: number = 0;
  numCols$p: Arr<number> = null;
  get numCols(): number { const p = this.numCols$p; return p === null ? this.numCols$v : p[0]; }
  set numCols(v: number) { const p = this.numCols$p; if (p === null) this.numCols$v = v; else p[0] = v; }
  get numCols$(): Arr<number> { return (this.numCols$p ??= fieldBox(this.numCols$v, "i32")); }
  sortColIdx$v: Arr<AttrNumber> = null;
  sortColIdx$p: Arr<Arr<AttrNumber>> = null;
  get sortColIdx(): Arr<AttrNumber> { const p = this.sortColIdx$p; return p === null ? this.sortColIdx$v : p[0]; }
  set sortColIdx(v: Arr<AttrNumber>) { const p = this.sortColIdx$p; if (p === null) this.sortColIdx$v = v; else p[0] = v; }
  get sortColIdx$(): Arr<Arr<AttrNumber>> { return (this.sortColIdx$p ??= fieldBox(this.sortColIdx$v, "ptr")); }
  sortOperators$v: Arr<Oid> = null;
  sortOperators$p: Arr<Arr<Oid>> = null;
  get sortOperators(): Arr<Oid> { const p = this.sortOperators$p; return p === null ? this.sortOperators$v : p[0]; }
  set sortOperators(v: Arr<Oid>) { const p = this.sortOperators$p; if (p === null) this.sortOperators$v = v; else p[0] = v; }
  get sortOperators$(): Arr<Arr<Oid>> { return (this.sortOperators$p ??= fieldBox(this.sortOperators$v, "ptr")); }
  collations$v: Arr<Oid> = null;
  collations$p: Arr<Arr<Oid>> = null;
  get collations(): Arr<Oid> { const p = this.collations$p; return p === null ? this.collations$v : p[0]; }
  set collations(v: Arr<Oid>) { const p = this.collations$p; if (p === null) this.collations$v = v; else p[0] = v; }
  get collations$(): Arr<Arr<Oid>> { return (this.collations$p ??= fieldBox(this.collations$v, "ptr")); }
  nullsFirst$v: Arr<boolean> = null;
  nullsFirst$p: Arr<Arr<boolean>> = null;
  get nullsFirst(): Arr<boolean> { const p = this.nullsFirst$p; return p === null ? this.nullsFirst$v : p[0]; }
  set nullsFirst(v: Arr<boolean>) { const p = this.nullsFirst$p; if (p === null) this.nullsFirst$v = v; else p[0] = v; }
  get nullsFirst$(): Arr<Arr<boolean>> { return (this.nullsFirst$p ??= fieldBox(this.nullsFirst$v, "ptr")); }
  part_prune_index: number = 0;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.apprelids = s.apprelids; this.child_append_relid_sets = s.child_append_relid_sets; this.mergeplans = s.mergeplans; this.numCols = s.numCols; this.sortColIdx = s.sortColIdx; this.sortOperators = s.sortOperators; this.collations = s.collations; this.nullsFirst = s.nullsFirst; this.part_prune_index = s.part_prune_index; }
  $clear(): void { super.$clear(); this.apprelids = null; this.child_append_relid_sets = null; this.mergeplans = null; this.numCols = 0; this.sortColIdx = null; this.sortOperators = null; this.collations = null; this.nullsFirst = null; this.part_prune_index = 0; }
  static at(p: MergeAppend, i: number): MergeAppend { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 176;
  static $layout: Layout = [["apprelids", 104, "ptr", 0], ["child_append_relid_sets", 112, "ptr", 0], ["mergeplans", 120, "ptr", 0], ["numCols", 128, "i32", 0], ["sortColIdx", 136, "ptr", 0], ["sortOperators", 144, "ptr", 0], ["collations", 152, "ptr", 0], ["nullsFirst", 160, "ptr", 0], ["part_prune_index", 168, "i32", 0]];
}

/**
 * RecursiveUnion node -
 *   Generate a recursive union of two subplans.
 *
 * The "outer" subplan is always the non-recursive term, and the "inner"
 * subplan is the recursive term.
 */
export class RecursiveUnion extends bare(Plan) {
  wtParam: number = 0;
  numCols: number = 0;
  dupColIdx: Arr<AttrNumber> = null;
  dupOperators: Arr<Oid> = null;
  dupCollations: Arr<Oid> = null;
  numGroups: Cardinality = 0;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.wtParam = s.wtParam; this.numCols = s.numCols; this.dupColIdx = s.dupColIdx; this.dupOperators = s.dupOperators; this.dupCollations = s.dupCollations; this.numGroups = s.numGroups; }
  $clear(): void { super.$clear(); this.wtParam = 0; this.numCols = 0; this.dupColIdx = null; this.dupOperators = null; this.dupCollations = null; this.numGroups = 0; }
  static at(p: RecursiveUnion, i: number): RecursiveUnion { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["wtParam", 104, "i32", 0], ["numCols", 108, "i32", 0], ["dupColIdx", 112, "ptr", 0], ["dupOperators", 120, "ptr", 0], ["dupCollations", 128, "ptr", 0], ["numGroups", 136, "f64", 0]];
}

/**
 *  BitmapAnd node -
 *   Generate the intersection of the results of sub-plans.
 *
 * The subplans must be of types that yield tuple bitmaps.  The targetlist
 * and qual fields of the plan are unused and are always NIL.
 */
export class BitmapAnd extends bare(Plan) {
  bitmapplans: List = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.bitmapplans = s.bitmapplans; }
  $clear(): void { super.$clear(); this.bitmapplans = null; }
  static at(p: BitmapAnd, i: number): BitmapAnd { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["bitmapplans", 104, "ptr", 0]];
}

/**
 *  BitmapOr node -
 *   Generate the union of the results of sub-plans.
 *
 * The subplans must be of types that yield tuple bitmaps.  The targetlist
 * and qual fields of the plan are unused and are always NIL.
 */
export class BitmapOr extends bare(Plan) {
  isshared: boolean = false;
  bitmapplans: List = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.isshared = s.isshared; this.bitmapplans = s.bitmapplans; }
  $clear(): void { super.$clear(); this.isshared = false; this.bitmapplans = null; }
  static at(p: BitmapOr, i: number): BitmapOr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["isshared", 104, "bool", 0], ["bitmapplans", 112, "ptr", 0]];
}

/**
 * Scan nodes
 *
 * Scan is an abstract type that all relation scan plan types inherit from.
 */
export class Scan extends bare(Plan) {
  scanrelid: Index = 0;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.scanrelid = s.scanrelid; }
  $clear(): void { super.$clear(); this.scanrelid = 0; }
  static at(p: Scan, i: number): Scan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["scanrelid", 104, "u32", 0]];
}

/** sequential scan node */
export class SeqScan extends bare(Scan) {
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.scanrelid = 0; }
  $copy(s: any): void { super.$copy(s);  }
  $clear(): void { super.$clear();  }
  static at(p: SeqScan, i: number): SeqScan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [];
}

/** table sample scan node */
export class SampleScan extends bare(Scan) {
  tablesample: TableSampleClause = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.scanrelid = 0; }
  $copy(s: any): void { super.$copy(s); this.tablesample = s.tablesample; }
  $clear(): void { super.$clear(); this.tablesample = null; }
  static at(p: SampleScan, i: number): SampleScan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["tablesample", 112, "ptr", 0]];
}

/**
 *   index scan node
 *
 * indexqualorig is an implicitly-ANDed list of index qual expressions, each
 * in the same form it appeared in the query WHERE condition.  Each should
 * be of the form (indexkey OP comparisonval) or (comparisonval OP indexkey).
 * The indexkey is a Var or expression referencing column(s) of the index's
 * base table.  The comparisonval might be any expression, but it won't use
 * any columns of the base table.  The expressions are ordered by index
 * column position (but items referencing the same index column can appear
 * in any order).  indexqualorig is used at runtime only if we have to recheck
 * a lossy indexqual.
 *
 * indexqual has the same form, but the expressions have been commuted if
 * necessary to put the indexkeys on the left, and the indexkeys are replaced
 * by Var nodes identifying the index columns (their varno is INDEX_VAR and
 * their varattno is the index column number).
 *
 * indexorderbyorig is similarly the original form of any ORDER BY expressions
 * that are being implemented by the index, while indexorderby is modified to
 * have index column Vars on the left-hand side.  Here, multiple expressions
 * must appear in exactly the ORDER BY order, and this is not necessarily the
 * index column order.  Only the expressions are provided, not the auxiliary
 * sort-order information from the ORDER BY SortGroupClauses; it's assumed
 * that the sort ordering is fully determinable from the top-level operators.
 * indexorderbyorig is used at runtime to recheck the ordering, if the index
 * cannot calculate an accurate ordering.  It is also needed for EXPLAIN.
 *
 * indexorderbyops is a list of the OIDs of the operators used to sort the
 * ORDER BY expressions.  This is used together with indexorderbyorig to
 * recheck ordering at run time.  (Note that indexorderby, indexorderbyorig,
 * and indexorderbyops are used for amcanorderbyop cases, not amcanorder.)
 *
 * indexorderdir specifies the scan ordering, for indexscans on amcanorder
 * indexes (for other indexes it should be "don't care").
 */
export class IndexScan extends bare(Scan) {
  indexid: Oid = 0;
  indexqual: List = null;
  indexqualorig: List = null;
  indexorderby: List = null;
  indexorderbyorig: List = null;
  indexorderbyops: List = null;
  indexorderdir: ScanDirection = 0;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.scanrelid = 0; }
  $copy(s: any): void { super.$copy(s); this.indexid = s.indexid; this.indexqual = s.indexqual; this.indexqualorig = s.indexqualorig; this.indexorderby = s.indexorderby; this.indexorderbyorig = s.indexorderbyorig; this.indexorderbyops = s.indexorderbyops; this.indexorderdir = s.indexorderdir; }
  $clear(): void { super.$clear(); this.indexid = 0; this.indexqual = null; this.indexqualorig = null; this.indexorderby = null; this.indexorderbyorig = null; this.indexorderbyops = null; this.indexorderdir = 0; }
  static at(p: IndexScan, i: number): IndexScan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 168;
  static $layout: Layout = [["indexid", 112, "u32", 0], ["indexqual", 120, "ptr", 0], ["indexqualorig", 128, "ptr", 0], ["indexorderby", 136, "ptr", 0], ["indexorderbyorig", 144, "ptr", 0], ["indexorderbyops", 152, "ptr", 0], ["indexorderdir", 160, "e32", 0]];
}

/**
 *   index-only scan node
 *
 * IndexOnlyScan is very similar to IndexScan, but it specifies an
 * index-only scan, in which the data comes from the index not the heap.
 * Because of this, *all* Vars in the plan node's targetlist, qual, and
 * index expressions reference index columns and have varno = INDEX_VAR.
 *
 * We could almost use indexqual directly against the index's output tuple
 * when rechecking lossy index operators, but that won't work for quals on
 * index columns that are not retrievable.  Hence, recheckqual is needed
 * for rechecks: it expresses the same condition as indexqual, but using
 * only index columns that are retrievable.  (We will not generate an
 * index-only scan if this is not possible.  An example is that if an
 * index has table column "x" in a retrievable index column "ind1", plus
 * an expression f(x) in a non-retrievable column "ind2", an indexable
 * query on f(x) will use "ind2" in indexqual and f(ind1) in recheckqual.
 * Without the "ind1" column, an index-only scan would be disallowed.)
 *
 * We don't currently need a recheckable equivalent of indexorderby,
 * because we don't support lossy operators in index ORDER BY.
 *
 * To help EXPLAIN interpret the index Vars for display, we provide
 * indextlist, which represents the contents of the index as a targetlist
 * with one TLE per index column.  Vars appearing in this list reference
 * the base table, and this is the only field in the plan node that may
 * contain such Vars.  Also, for the convenience of setrefs.c, TLEs in
 * indextlist are marked as resjunk if they correspond to columns that
 * the index AM cannot reconstruct.
 */
export class IndexOnlyScan extends bare(Scan) {
  indexid: Oid = 0;
  indexqual: List = null;
  recheckqual: List = null;
  indexorderby: List = null;
  indextlist: List = null;
  indexorderdir: ScanDirection = 0;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.scanrelid = 0; }
  $copy(s: any): void { super.$copy(s); this.indexid = s.indexid; this.indexqual = s.indexqual; this.recheckqual = s.recheckqual; this.indexorderby = s.indexorderby; this.indextlist = s.indextlist; this.indexorderdir = s.indexorderdir; }
  $clear(): void { super.$clear(); this.indexid = 0; this.indexqual = null; this.recheckqual = null; this.indexorderby = null; this.indextlist = null; this.indexorderdir = 0; }
  static at(p: IndexOnlyScan, i: number): IndexOnlyScan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 160;
  static $layout: Layout = [["indexid", 112, "u32", 0], ["indexqual", 120, "ptr", 0], ["recheckqual", 128, "ptr", 0], ["indexorderby", 136, "ptr", 0], ["indextlist", 144, "ptr", 0], ["indexorderdir", 152, "e32", 0]];
}

/**
 *   bitmap index scan node
 *
 * BitmapIndexScan delivers a bitmap of potential tuple locations;
 * it does not access the heap itself.  The bitmap is used by an
 * ancestor BitmapHeapScan node, possibly after passing through
 * intermediate BitmapAnd and/or BitmapOr nodes to combine it with
 * the results of other BitmapIndexScans.
 *
 * The fields have the same meanings as for IndexScan, except we don't
 * store a direction flag because direction is uninteresting.
 *
 * In a BitmapIndexScan plan node, the targetlist and qual fields are
 * not used and are always NIL.  The indexqualorig field is unused at
 * run time too, but is saved for the benefit of EXPLAIN.
 */
export class BitmapIndexScan extends bare(Scan) {
  indexid: Oid = 0;
  isshared: boolean = false;
  indexqual: List = null;
  indexqualorig: List = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.scanrelid = 0; }
  $copy(s: any): void { super.$copy(s); this.indexid = s.indexid; this.isshared = s.isshared; this.indexqual = s.indexqual; this.indexqualorig = s.indexqualorig; }
  $clear(): void { super.$clear(); this.indexid = 0; this.isshared = false; this.indexqual = null; this.indexqualorig = null; }
  static at(p: BitmapIndexScan, i: number): BitmapIndexScan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["indexid", 112, "u32", 0], ["isshared", 116, "bool", 0], ["indexqual", 120, "ptr", 0], ["indexqualorig", 128, "ptr", 0]];
}

/**
 *   bitmap sequential scan node
 *
 * This needs a copy of the qual conditions being used by the input index
 * scans because there are various cases where we need to recheck the quals;
 * for example, when the bitmap is lossy about the specific rows on a page
 * that meet the index condition.
 */
export class BitmapHeapScan extends bare(Scan) {
  bitmapqualorig: List = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.scanrelid = 0; }
  $copy(s: any): void { super.$copy(s); this.bitmapqualorig = s.bitmapqualorig; }
  $clear(): void { super.$clear(); this.bitmapqualorig = null; }
  static at(p: BitmapHeapScan, i: number): BitmapHeapScan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["bitmapqualorig", 112, "ptr", 0]];
}

/**
 *   tid scan node
 *
 * tidquals is an implicitly OR'ed list of qual expressions of the form
 * "CTID = pseudoconstant", or "CTID = ANY(pseudoconstant_array)",
 * or a CurrentOfExpr for the relation.
 */
export class TidScan extends bare(Scan) {
  tidquals: List = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.scanrelid = 0; }
  $copy(s: any): void { super.$copy(s); this.tidquals = s.tidquals; }
  $clear(): void { super.$clear(); this.tidquals = null; }
  static at(p: TidScan, i: number): TidScan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["tidquals", 112, "ptr", 0]];
}

/**
 *   tid range scan node
 *
 * tidrangequals is an implicitly AND'ed list of qual expressions of the form
 * "CTID relop pseudoconstant", where relop is one of >,>=,<,<=.
 */
export class TidRangeScan extends bare(Scan) {
  tidrangequals: List = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.scanrelid = 0; }
  $copy(s: any): void { super.$copy(s); this.tidrangequals = s.tidrangequals; }
  $clear(): void { super.$clear(); this.tidrangequals = null; }
  static at(p: TidRangeScan, i: number): TidRangeScan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["tidrangequals", 112, "ptr", 0]];
}

export class SubqueryScan extends bare(Scan) {
  subplan: Plan = null;
  scanstatus: SubqueryScanStatus = 0;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.scanrelid = 0; }
  $copy(s: any): void { super.$copy(s); this.subplan = s.subplan; this.scanstatus = s.scanstatus; }
  $clear(): void { super.$clear(); this.subplan = null; this.scanstatus = 0; }
  static at(p: SubqueryScan, i: number): SubqueryScan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 128;
  static $layout: Layout = [["subplan", 112, "ptr", 0], ["scanstatus", 120, "e32", 0]];
}

/** FunctionScan node */
export class FunctionScan extends bare(Scan) {
  functions: List = null;
  funcordinality: boolean = false;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.scanrelid = 0; }
  $copy(s: any): void { super.$copy(s); this.functions = s.functions; this.funcordinality = s.funcordinality; }
  $clear(): void { super.$clear(); this.functions = null; this.funcordinality = false; }
  static at(p: FunctionScan, i: number): FunctionScan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 128;
  static $layout: Layout = [["functions", 112, "ptr", 0], ["funcordinality", 120, "bool", 0]];
}

/** ValuesScan node */
export class ValuesScan extends bare(Scan) {
  values_lists: List = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.scanrelid = 0; }
  $copy(s: any): void { super.$copy(s); this.values_lists = s.values_lists; }
  $clear(): void { super.$clear(); this.values_lists = null; }
  static at(p: ValuesScan, i: number): ValuesScan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["values_lists", 112, "ptr", 0]];
}

/** TableFunc scan node */
export class TableFuncScan extends bare(Scan) {
  tablefunc: TableFunc = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.scanrelid = 0; }
  $copy(s: any): void { super.$copy(s); this.tablefunc = s.tablefunc; }
  $clear(): void { super.$clear(); this.tablefunc = null; }
  static at(p: TableFuncScan, i: number): TableFuncScan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["tablefunc", 112, "ptr", 0]];
}

/** CteScan node */
export class CteScan extends bare(Scan) {
  ctePlanId: number = 0;
  cteParam: number = 0;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.scanrelid = 0; }
  $copy(s: any): void { super.$copy(s); this.ctePlanId = s.ctePlanId; this.cteParam = s.cteParam; }
  $clear(): void { super.$clear(); this.ctePlanId = 0; this.cteParam = 0; }
  static at(p: CteScan, i: number): CteScan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["ctePlanId", 112, "i32", 0], ["cteParam", 116, "i32", 0]];
}

/** NamedTuplestoreScan node */
export class NamedTuplestoreScan extends bare(Scan) {
  enrname: Ptr = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.scanrelid = 0; }
  $copy(s: any): void { super.$copy(s); this.enrname = s.enrname; }
  $clear(): void { super.$clear(); this.enrname = null; }
  static at(p: NamedTuplestoreScan, i: number): NamedTuplestoreScan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["enrname", 112, "ptr", 0]];
}

/** WorkTableScan node */
export class WorkTableScan extends bare(Scan) {
  wtParam: number = 0;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.scanrelid = 0; }
  $copy(s: any): void { super.$copy(s); this.wtParam = s.wtParam; }
  $clear(): void { super.$clear(); this.wtParam = 0; }
  static at(p: WorkTableScan, i: number): WorkTableScan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["wtParam", 112, "i32", 0]];
}

/**
 *   ForeignScan node
 *
 * fdw_exprs and fdw_private are both under the control of the foreign-data
 * wrapper, but fdw_exprs is presumed to contain expression trees and will
 * be post-processed accordingly by the planner; fdw_private won't be.
 * Note that everything in both lists must be copiable by copyObject().
 * One way to store an arbitrary blob of bytes is to represent it as a bytea
 * Const.  Usually, though, you'll be better off choosing a representation
 * that can be dumped usefully by nodeToString().
 *
 * fdw_scan_tlist is a targetlist describing the contents of the scan tuple
 * returned by the FDW; it can be NIL if the scan tuple matches the declared
 * rowtype of the foreign table, which is the normal case for a simple foreign
 * table scan.  (If the plan node represents a foreign join, fdw_scan_tlist
 * is required since there is no rowtype available from the system catalogs.)
 * When fdw_scan_tlist is provided, Vars in the node's tlist and quals must
 * have varno INDEX_VAR, and their varattnos correspond to resnos in the
 * fdw_scan_tlist (which are also column numbers in the actual scan tuple).
 * fdw_scan_tlist is never actually executed; it just holds expression trees
 * describing what is in the scan tuple's columns.
 *
 * fdw_recheck_quals should contain any quals which the core system passed to
 * the FDW but which were not added to scan.plan.qual; that is, it should
 * contain the quals being checked remotely.  This is needed for correct
 * behavior during EvalPlanQual rechecks.
 *
 * When the plan node represents a foreign join, scan.scanrelid is zero and
 * fs_relids must be consulted to identify the join relation.  (fs_relids
 * is valid for simple scans as well, but will always match scan.scanrelid.)
 * fs_relids includes outer joins; fs_base_relids does not.
 *
 * If the FDW's PlanDirectModify() callback decides to repurpose a ForeignScan
 * node to perform the UPDATE or DELETE operation directly in the remote
 * server, it sets 'operation' and 'resultRelation' to identify the operation
 * type and target relation.  Note that these fields are only set if the
 * modification is performed *fully* remotely; otherwise, the modification is
 * driven by a local ModifyTable node and 'operation' is left to CMD_SELECT.
 */
export class ForeignScan extends bare(Scan) {
  operation: CmdType = 0;
  resultRelation: Index = 0;
  checkAsUser: Oid = 0;
  fs_server: Oid = 0;
  fdw_exprs: List = null;
  fdw_private: List = null;
  fdw_scan_tlist: List = null;
  fdw_recheck_quals: List = null;
  fs_relids: Bitmapset = null;
  fs_base_relids: Bitmapset = null;
  fsSystemCol: boolean = false;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.scanrelid = 0; }
  $copy(s: any): void { super.$copy(s); this.operation = s.operation; this.resultRelation = s.resultRelation; this.checkAsUser = s.checkAsUser; this.fs_server = s.fs_server; this.fdw_exprs = s.fdw_exprs; this.fdw_private = s.fdw_private; this.fdw_scan_tlist = s.fdw_scan_tlist; this.fdw_recheck_quals = s.fdw_recheck_quals; this.fs_relids = s.fs_relids; this.fs_base_relids = s.fs_base_relids; this.fsSystemCol = s.fsSystemCol; }
  $clear(): void { super.$clear(); this.operation = 0; this.resultRelation = 0; this.checkAsUser = 0; this.fs_server = 0; this.fdw_exprs = null; this.fdw_private = null; this.fdw_scan_tlist = null; this.fdw_recheck_quals = null; this.fs_relids = null; this.fs_base_relids = null; this.fsSystemCol = false; }
  static at(p: ForeignScan, i: number): ForeignScan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 184;
  static $layout: Layout = [["operation", 112, "e32", 0], ["resultRelation", 116, "u32", 0], ["checkAsUser", 120, "u32", 0], ["fs_server", 124, "u32", 0], ["fdw_exprs", 128, "ptr", 0], ["fdw_private", 136, "ptr", 0], ["fdw_scan_tlist", 144, "ptr", 0], ["fdw_recheck_quals", 152, "ptr", 0], ["fs_relids", 160, "ptr", 0], ["fs_base_relids", 168, "ptr", 0], ["fsSystemCol", 176, "bool", 0]];
}

export class CustomScan extends bare(Scan) {
  flags: number = 0;
  custom_plans: List = null;
  custom_exprs: List = null;
  custom_private: List = null;
  custom_scan_tlist: List = null;
  custom_relids: Bitmapset = null;
  methods: CustomScanMethods = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.scanrelid = 0; }
  $copy(s: any): void { super.$copy(s); this.flags = s.flags; this.custom_plans = s.custom_plans; this.custom_exprs = s.custom_exprs; this.custom_private = s.custom_private; this.custom_scan_tlist = s.custom_scan_tlist; this.custom_relids = s.custom_relids; this.methods = s.methods; }
  $clear(): void { super.$clear(); this.flags = 0; this.custom_plans = null; this.custom_exprs = null; this.custom_private = null; this.custom_scan_tlist = null; this.custom_relids = null; this.methods = null; }
  static at(p: CustomScan, i: number): CustomScan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 168;
  static $layout: Layout = [["flags", 112, "u32", 0], ["custom_plans", 120, "ptr", 0], ["custom_exprs", 128, "ptr", 0], ["custom_private", 136, "ptr", 0], ["custom_scan_tlist", 144, "ptr", 0], ["custom_relids", 152, "ptr", 0], ["methods", 160, "ptr", 0]];
}

/**
 *   Join node
 *
 * jointype:  rule for joining tuples from left and right subtrees
 * inner_unique each outer tuple can match to no more than one inner tuple
 * joinqual:  qual conditions that came from JOIN/ON or JOIN/USING
 *       (plan.qual contains conditions that came from WHERE)
 *
 * When jointype is INNER, joinqual and plan.qual are semantically
 * interchangeable.  For OUTER jointypes, the two are *not* interchangeable;
 * only joinqual is used to determine whether a match has been found for
 * the purpose of deciding whether to generate null-extended tuples.
 * (But plan.qual is still applied before actually returning a tuple.)
 * For an outer join, only joinquals are allowed to be used as the merge
 * or hash condition of a merge or hash join.
 *
 * inner_unique is set if the joinquals are such that no more than one inner
 * tuple could match any given outer tuple.  This allows the executor to
 * skip searching for additional matches.  (This must be provable from just
 * the joinquals, ignoring plan.qual, due to where the executor tests it.)
 */
export class Join extends bare(Plan) {
  jointype: JoinType = 0;
  inner_unique: boolean = false;
  joinqual: List = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.jointype = s.jointype; this.inner_unique = s.inner_unique; this.joinqual = s.joinqual; }
  $clear(): void { super.$clear(); this.jointype = 0; this.inner_unique = false; this.joinqual = null; }
  static at(p: Join, i: number): Join { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["jointype", 104, "e32", 0], ["inner_unique", 108, "bool", 0], ["joinqual", 112, "ptr", 0]];
}

/**
 *   nest loop join node
 *
 * The nestParams list identifies any executor Params that must be passed
 * into execution of the inner subplan carrying values from the current row
 * of the outer subplan.  Currently we restrict these values to be simple
 * Vars, but perhaps someday that'd be worth relaxing.  (Note: during plan
 * creation, the paramval can actually be a PlaceHolderVar expression; but it
 * must be a Var with varno OUTER_VAR by the time it gets to the executor.)
 */
export class NestLoop extends bare(Join) {
  nestParams: List = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.jointype = 0; this.inner_unique = false; this.joinqual = null; }
  $copy(s: any): void { super.$copy(s); this.nestParams = s.nestParams; }
  $clear(): void { super.$clear(); this.nestParams = null; }
  static at(p: NestLoop, i: number): NestLoop { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 128;
  static $layout: Layout = [["nestParams", 120, "ptr", 0]];
}

export class NestLoopParam extends Struct {
  type: NodeTag = 0;
  paramno: number = 0;
  paramval: Var = null;
  $copy(s: any): void { this.type = s.type; this.paramno = s.paramno; this.paramval = s.paramval; }
  $clear(): void { this.type = 0; this.paramno = 0; this.paramval = null; }
  static at(p: NestLoopParam, i: number): NestLoopParam { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["paramno", 4, "i32", 0], ["paramval", 8, "ptr", 0]];
}

/**
 *   merge join node
 *
 * The expected ordering of each mergeable column is described by a btree
 * opfamily OID, a collation OID, a direction (BTLessStrategyNumber or
 * BTGreaterStrategyNumber) and a nulls-first flag.  Note that the two sides
 * of each mergeclause may be of different datatypes, but they are ordered the
 * same way according to the common opfamily and collation.  The operator in
 * each mergeclause must be an equality operator of the indicated opfamily.
 */
export class MergeJoin extends bare(Join) {
  skip_mark_restore: boolean = false;
  mergeclauses: List = null;
  mergeFamilies: Arr<Oid> = null;
  mergeCollations: Arr<Oid> = null;
  mergeReversals: Arr<boolean> = null;
  mergeNullsFirst: Arr<boolean> = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.jointype = 0; this.inner_unique = false; this.joinqual = null; }
  $copy(s: any): void { super.$copy(s); this.skip_mark_restore = s.skip_mark_restore; this.mergeclauses = s.mergeclauses; this.mergeFamilies = s.mergeFamilies; this.mergeCollations = s.mergeCollations; this.mergeReversals = s.mergeReversals; this.mergeNullsFirst = s.mergeNullsFirst; }
  $clear(): void { super.$clear(); this.skip_mark_restore = false; this.mergeclauses = null; this.mergeFamilies = null; this.mergeCollations = null; this.mergeReversals = null; this.mergeNullsFirst = null; }
  static at(p: MergeJoin, i: number): MergeJoin { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 168;
  static $layout: Layout = [["skip_mark_restore", 120, "bool", 0], ["mergeclauses", 128, "ptr", 0], ["mergeFamilies", 136, "ptr", 0], ["mergeCollations", 144, "ptr", 0], ["mergeReversals", 152, "ptr", 0], ["mergeNullsFirst", 160, "ptr", 0]];
}

/** hash join node */
export class HashJoin extends bare(Join) {
  hashclauses: List = null;
  hashoperators: List = null;
  hashcollations: List = null;
  hashkeys: List = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.jointype = 0; this.inner_unique = false; this.joinqual = null; }
  $copy(s: any): void { super.$copy(s); this.hashclauses = s.hashclauses; this.hashoperators = s.hashoperators; this.hashcollations = s.hashcollations; this.hashkeys = s.hashkeys; }
  $clear(): void { super.$clear(); this.hashclauses = null; this.hashoperators = null; this.hashcollations = null; this.hashkeys = null; }
  static at(p: HashJoin, i: number): HashJoin { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 152;
  static $layout: Layout = [["hashclauses", 120, "ptr", 0], ["hashoperators", 128, "ptr", 0], ["hashcollations", 136, "ptr", 0], ["hashkeys", 144, "ptr", 0]];
}

/** materialization node */
export class Material extends bare(Plan) {
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s);  }
  $clear(): void { super.$clear();  }
  static at(p: Material, i: number): Material { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [];
}

/** memoize node */
export class Memoize extends bare(Plan) {
  numKeys: number = 0;
  hashOperators: Arr<Oid> = null;
  collations: Arr<Oid> = null;
  param_exprs: List = null;
  singlerow: boolean = false;
  binary_mode: boolean = false;
  est_entries: number = 0;
  keyparamids: Bitmapset = null;
  est_calls: Cardinality = 0;
  est_unique_keys: Cardinality = 0;
  est_hit_ratio: number = 0;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.numKeys = s.numKeys; this.hashOperators = s.hashOperators; this.collations = s.collations; this.param_exprs = s.param_exprs; this.singlerow = s.singlerow; this.binary_mode = s.binary_mode; this.est_entries = s.est_entries; this.keyparamids = s.keyparamids; this.est_calls = s.est_calls; this.est_unique_keys = s.est_unique_keys; this.est_hit_ratio = s.est_hit_ratio; }
  $clear(): void { super.$clear(); this.numKeys = 0; this.hashOperators = null; this.collations = null; this.param_exprs = null; this.singlerow = false; this.binary_mode = false; this.est_entries = 0; this.keyparamids = null; this.est_calls = 0; this.est_unique_keys = 0; this.est_hit_ratio = 0; }
  static at(p: Memoize, i: number): Memoize { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 176;
  static $layout: Layout = [["numKeys", 104, "i32", 0], ["hashOperators", 112, "ptr", 0], ["collations", 120, "ptr", 0], ["param_exprs", 128, "ptr", 0], ["singlerow", 136, "bool", 0], ["binary_mode", 137, "bool", 0], ["est_entries", 140, "u32", 0], ["keyparamids", 144, "ptr", 0], ["est_calls", 152, "f64", 0], ["est_unique_keys", 160, "f64", 0], ["est_hit_ratio", 168, "f64", 0]];
}

/** sort node */
export class Sort extends bare(Plan) {
  numCols: number = 0;
  sortColIdx: Arr<AttrNumber> = null;
  sortOperators: Arr<Oid> = null;
  collations: Arr<Oid> = null;
  nullsFirst: Arr<boolean> = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.numCols = s.numCols; this.sortColIdx = s.sortColIdx; this.sortOperators = s.sortOperators; this.collations = s.collations; this.nullsFirst = s.nullsFirst; }
  $clear(): void { super.$clear(); this.numCols = 0; this.sortColIdx = null; this.sortOperators = null; this.collations = null; this.nullsFirst = null; }
  static at(p: Sort, i: number): Sort { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["numCols", 104, "i32", 0], ["sortColIdx", 112, "ptr", 0], ["sortOperators", 120, "ptr", 0], ["collations", 128, "ptr", 0], ["nullsFirst", 136, "ptr", 0]];
}

/** incremental sort node */
export class IncrementalSort extends bare(Sort) {
  nPresortedCols: number = 0;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; this.numCols = 0; this.sortColIdx = null; this.sortOperators = null; this.collations = null; this.nullsFirst = null; }
  $copy(s: any): void { super.$copy(s); this.nPresortedCols = s.nPresortedCols; }
  $clear(): void { super.$clear(); this.nPresortedCols = 0; }
  static at(p: IncrementalSort, i: number): IncrementalSort { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 152;
  static $layout: Layout = [["nPresortedCols", 144, "i32", 0]];
}

/**
 *  group node -
 *   Used for queries with GROUP BY (but no aggregates) specified.
 *   The input must be presorted according to the grouping columns.
 */
export class Group extends bare(Plan) {
  numCols: number = 0;
  grpColIdx: Arr<AttrNumber> = null;
  grpOperators: Arr<Oid> = null;
  grpCollations: Arr<Oid> = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.numCols = s.numCols; this.grpColIdx = s.grpColIdx; this.grpOperators = s.grpOperators; this.grpCollations = s.grpCollations; }
  $clear(): void { super.$clear(); this.numCols = 0; this.grpColIdx = null; this.grpOperators = null; this.grpCollations = null; }
  static at(p: Group, i: number): Group { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["numCols", 104, "i32", 0], ["grpColIdx", 112, "ptr", 0], ["grpOperators", 120, "ptr", 0], ["grpCollations", 128, "ptr", 0]];
}

/**
 *   aggregate node
 *
 * An Agg node implements plain or grouped aggregation.  For grouped
 * aggregation, we can work with presorted input or unsorted input;
 * the latter strategy uses an internal hashtable.
 *
 * Notice the lack of any direct info about the aggregate functions to be
 * computed.  They are found by scanning the node's tlist and quals during
 * executor startup.  (It is possible that there are no aggregate functions;
 * this could happen if they get optimized away by constant-folding, or if
 * we are using the Agg node to implement hash-based grouping.)
 */
export class Agg extends bare(Plan) {
  aggstrategy: AggStrategy = 0;
  aggsplit: AggSplit = 0;
  numCols: number = 0;
  grpColIdx: Arr<AttrNumber> = null;
  grpOperators: Arr<Oid> = null;
  grpCollations: Arr<Oid> = null;
  numGroups: Cardinality = 0;
  transitionSpace: bigint = 0n;
  aggParams: Bitmapset = null;
  groupingSets: List = null;
  chain: List = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.aggstrategy = s.aggstrategy; this.aggsplit = s.aggsplit; this.numCols = s.numCols; this.grpColIdx = s.grpColIdx; this.grpOperators = s.grpOperators; this.grpCollations = s.grpCollations; this.numGroups = s.numGroups; this.transitionSpace = s.transitionSpace; this.aggParams = s.aggParams; this.groupingSets = s.groupingSets; this.chain = s.chain; }
  $clear(): void { super.$clear(); this.aggstrategy = 0; this.aggsplit = 0; this.numCols = 0; this.grpColIdx = null; this.grpOperators = null; this.grpCollations = null; this.numGroups = 0; this.transitionSpace = 0n; this.aggParams = null; this.groupingSets = null; this.chain = null; }
  static at(p: Agg, i: number): Agg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 184;
  static $layout: Layout = [["aggstrategy", 104, "e32", 0], ["aggsplit", 108, "e32", 0], ["numCols", 112, "i32", 0], ["grpColIdx", 120, "ptr", 0], ["grpOperators", 128, "ptr", 0], ["grpCollations", 136, "ptr", 0], ["numGroups", 144, "f64", 0], ["transitionSpace", 152, "u64", 0], ["aggParams", 160, "ptr", 0], ["groupingSets", 168, "ptr", 0], ["chain", 176, "ptr", 0]];
}

/** window aggregate node */
export class WindowAgg extends bare(Plan) {
  winname: Ptr = null;
  winref: Index = 0;
  partNumCols: number = 0;
  partColIdx: Arr<AttrNumber> = null;
  partOperators: Arr<Oid> = null;
  partCollations: Arr<Oid> = null;
  ordNumCols: number = 0;
  ordColIdx: Arr<AttrNumber> = null;
  ordOperators: Arr<Oid> = null;
  ordCollations: Arr<Oid> = null;
  frameOptions: number = 0;
  startOffset: Node = null;
  endOffset: Node = null;
  runCondition: List = null;
  runConditionOrig: List = null;
  startInRangeFunc: Oid = 0;
  endInRangeFunc: Oid = 0;
  inRangeColl: Oid = 0;
  inRangeAsc: boolean = false;
  inRangeNullsFirst: boolean = false;
  topWindow: boolean = false;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.winname = s.winname; this.winref = s.winref; this.partNumCols = s.partNumCols; this.partColIdx = s.partColIdx; this.partOperators = s.partOperators; this.partCollations = s.partCollations; this.ordNumCols = s.ordNumCols; this.ordColIdx = s.ordColIdx; this.ordOperators = s.ordOperators; this.ordCollations = s.ordCollations; this.frameOptions = s.frameOptions; this.startOffset = s.startOffset; this.endOffset = s.endOffset; this.runCondition = s.runCondition; this.runConditionOrig = s.runConditionOrig; this.startInRangeFunc = s.startInRangeFunc; this.endInRangeFunc = s.endInRangeFunc; this.inRangeColl = s.inRangeColl; this.inRangeAsc = s.inRangeAsc; this.inRangeNullsFirst = s.inRangeNullsFirst; this.topWindow = s.topWindow; }
  $clear(): void { super.$clear(); this.winname = null; this.winref = 0; this.partNumCols = 0; this.partColIdx = null; this.partOperators = null; this.partCollations = null; this.ordNumCols = 0; this.ordColIdx = null; this.ordOperators = null; this.ordCollations = null; this.frameOptions = 0; this.startOffset = null; this.endOffset = null; this.runCondition = null; this.runConditionOrig = null; this.startInRangeFunc = 0; this.endInRangeFunc = 0; this.inRangeColl = 0; this.inRangeAsc = false; this.inRangeNullsFirst = false; this.topWindow = false; }
  static at(p: WindowAgg, i: number): WindowAgg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 232;
  static $layout: Layout = [["winname", 104, "ptr", 0], ["winref", 112, "u32", 0], ["partNumCols", 116, "i32", 0], ["partColIdx", 120, "ptr", 0], ["partOperators", 128, "ptr", 0], ["partCollations", 136, "ptr", 0], ["ordNumCols", 144, "i32", 0], ["ordColIdx", 152, "ptr", 0], ["ordOperators", 160, "ptr", 0], ["ordCollations", 168, "ptr", 0], ["frameOptions", 176, "i32", 0], ["startOffset", 184, "ptr", 0], ["endOffset", 192, "ptr", 0], ["runCondition", 200, "ptr", 0], ["runConditionOrig", 208, "ptr", 0], ["startInRangeFunc", 216, "u32", 0], ["endInRangeFunc", 220, "u32", 0], ["inRangeColl", 224, "u32", 0], ["inRangeAsc", 228, "bool", 0], ["inRangeNullsFirst", 229, "bool", 0], ["topWindow", 230, "bool", 0]];
}

/** unique node */
export class Unique extends bare(Plan) {
  numCols: number = 0;
  uniqColIdx: Arr<AttrNumber> = null;
  uniqOperators: Arr<Oid> = null;
  uniqCollations: Arr<Oid> = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.numCols = s.numCols; this.uniqColIdx = s.uniqColIdx; this.uniqOperators = s.uniqOperators; this.uniqCollations = s.uniqCollations; }
  $clear(): void { super.$clear(); this.numCols = 0; this.uniqColIdx = null; this.uniqOperators = null; this.uniqCollations = null; }
  static at(p: Unique, i: number): Unique { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["numCols", 104, "i32", 0], ["uniqColIdx", 112, "ptr", 0], ["uniqOperators", 120, "ptr", 0], ["uniqCollations", 128, "ptr", 0]];
}

/**
 *   gather node
 *
 * Note: rescan_param is the ID of a PARAM_EXEC parameter slot.  That slot
 * will never actually contain a value, but the Gather node must flag it as
 * having changed whenever it is rescanned.  The child parallel-aware scan
 * nodes are marked as depending on that parameter, so that the rescan
 * machinery is aware that their output is likely to change across rescans.
 * In some cases we don't need a rescan Param, so rescan_param is set to -1.
 */
export class Gather extends bare(Plan) {
  num_workers: number = 0;
  rescan_param: number = 0;
  single_copy: boolean = false;
  invisible: boolean = false;
  initParam: Bitmapset = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.num_workers = s.num_workers; this.rescan_param = s.rescan_param; this.single_copy = s.single_copy; this.invisible = s.invisible; this.initParam = s.initParam; }
  $clear(): void { super.$clear(); this.num_workers = 0; this.rescan_param = 0; this.single_copy = false; this.invisible = false; this.initParam = null; }
  static at(p: Gather, i: number): Gather { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 128;
  static $layout: Layout = [["num_workers", 104, "i32", 0], ["rescan_param", 108, "i32", 0], ["single_copy", 112, "bool", 0], ["invisible", 113, "bool", 0], ["initParam", 120, "ptr", 0]];
}

/** gather merge node */
export class GatherMerge extends bare(Plan) {
  num_workers: number = 0;
  rescan_param: number = 0;
  numCols$v: number = 0;
  numCols$p: Arr<number> = null;
  get numCols(): number { const p = this.numCols$p; return p === null ? this.numCols$v : p[0]; }
  set numCols(v: number) { const p = this.numCols$p; if (p === null) this.numCols$v = v; else p[0] = v; }
  get numCols$(): Arr<number> { return (this.numCols$p ??= fieldBox(this.numCols$v, "i32")); }
  sortColIdx$v: Arr<AttrNumber> = null;
  sortColIdx$p: Arr<Arr<AttrNumber>> = null;
  get sortColIdx(): Arr<AttrNumber> { const p = this.sortColIdx$p; return p === null ? this.sortColIdx$v : p[0]; }
  set sortColIdx(v: Arr<AttrNumber>) { const p = this.sortColIdx$p; if (p === null) this.sortColIdx$v = v; else p[0] = v; }
  get sortColIdx$(): Arr<Arr<AttrNumber>> { return (this.sortColIdx$p ??= fieldBox(this.sortColIdx$v, "ptr")); }
  sortOperators$v: Arr<Oid> = null;
  sortOperators$p: Arr<Arr<Oid>> = null;
  get sortOperators(): Arr<Oid> { const p = this.sortOperators$p; return p === null ? this.sortOperators$v : p[0]; }
  set sortOperators(v: Arr<Oid>) { const p = this.sortOperators$p; if (p === null) this.sortOperators$v = v; else p[0] = v; }
  get sortOperators$(): Arr<Arr<Oid>> { return (this.sortOperators$p ??= fieldBox(this.sortOperators$v, "ptr")); }
  collations$v: Arr<Oid> = null;
  collations$p: Arr<Arr<Oid>> = null;
  get collations(): Arr<Oid> { const p = this.collations$p; return p === null ? this.collations$v : p[0]; }
  set collations(v: Arr<Oid>) { const p = this.collations$p; if (p === null) this.collations$v = v; else p[0] = v; }
  get collations$(): Arr<Arr<Oid>> { return (this.collations$p ??= fieldBox(this.collations$v, "ptr")); }
  nullsFirst$v: Arr<boolean> = null;
  nullsFirst$p: Arr<Arr<boolean>> = null;
  get nullsFirst(): Arr<boolean> { const p = this.nullsFirst$p; return p === null ? this.nullsFirst$v : p[0]; }
  set nullsFirst(v: Arr<boolean>) { const p = this.nullsFirst$p; if (p === null) this.nullsFirst$v = v; else p[0] = v; }
  get nullsFirst$(): Arr<Arr<boolean>> { return (this.nullsFirst$p ??= fieldBox(this.nullsFirst$v, "ptr")); }
  initParam: Bitmapset = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.num_workers = s.num_workers; this.rescan_param = s.rescan_param; this.numCols = s.numCols; this.sortColIdx = s.sortColIdx; this.sortOperators = s.sortOperators; this.collations = s.collations; this.nullsFirst = s.nullsFirst; this.initParam = s.initParam; }
  $clear(): void { super.$clear(); this.num_workers = 0; this.rescan_param = 0; this.numCols = 0; this.sortColIdx = null; this.sortOperators = null; this.collations = null; this.nullsFirst = null; this.initParam = null; }
  static at(p: GatherMerge, i: number): GatherMerge { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 160;
  static $layout: Layout = [["num_workers", 104, "i32", 0], ["rescan_param", 108, "i32", 0], ["numCols", 112, "i32", 0], ["sortColIdx", 120, "ptr", 0], ["sortOperators", 128, "ptr", 0], ["collations", 136, "ptr", 0], ["nullsFirst", 144, "ptr", 0], ["initParam", 152, "ptr", 0]];
}

/**
 *   hash build node
 *
 * If the executor is supposed to try to apply skew join optimization, then
 * skewTable/skewColumn/skewInherit identify the outer relation's join key
 * column, from which the relevant MCV statistics can be fetched.
 */
export class Hash extends bare(Plan) {
  hashkeys: List = null;
  skewTable: Oid = 0;
  skewColumn: AttrNumber = 0;
  skewInherit: boolean = false;
  rows_total: Cardinality = 0;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.hashkeys = s.hashkeys; this.skewTable = s.skewTable; this.skewColumn = s.skewColumn; this.skewInherit = s.skewInherit; this.rows_total = s.rows_total; }
  $clear(): void { super.$clear(); this.hashkeys = null; this.skewTable = 0; this.skewColumn = 0; this.skewInherit = false; this.rows_total = 0; }
  static at(p: Hash, i: number): Hash { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 128;
  static $layout: Layout = [["hashkeys", 104, "ptr", 0], ["skewTable", 112, "u32", 0], ["skewColumn", 116, "i16", 0], ["skewInherit", 118, "bool", 0], ["rows_total", 120, "f64", 0]];
}

/** setop node */
export class SetOp extends bare(Plan) {
  cmd: SetOpCmd = 0;
  strategy: SetOpStrategy = 0;
  numCols: number = 0;
  cmpColIdx: Arr<AttrNumber> = null;
  cmpOperators: Arr<Oid> = null;
  cmpCollations: Arr<Oid> = null;
  cmpNullsFirst: Arr<boolean> = null;
  numGroups: Cardinality = 0;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.cmd = s.cmd; this.strategy = s.strategy; this.numCols = s.numCols; this.cmpColIdx = s.cmpColIdx; this.cmpOperators = s.cmpOperators; this.cmpCollations = s.cmpCollations; this.cmpNullsFirst = s.cmpNullsFirst; this.numGroups = s.numGroups; }
  $clear(): void { super.$clear(); this.cmd = 0; this.strategy = 0; this.numCols = 0; this.cmpColIdx = null; this.cmpOperators = null; this.cmpCollations = null; this.cmpNullsFirst = null; this.numGroups = 0; }
  static at(p: SetOp, i: number): SetOp { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 160;
  static $layout: Layout = [["cmd", 104, "e32", 0], ["strategy", 108, "e32", 0], ["numCols", 112, "i32", 0], ["cmpColIdx", 120, "ptr", 0], ["cmpOperators", 128, "ptr", 0], ["cmpCollations", 136, "ptr", 0], ["cmpNullsFirst", 144, "ptr", 0], ["numGroups", 152, "f64", 0]];
}

/**
 *   lock-rows node
 *
 * rowMarks identifies the rels to be locked by this node; it should be
 * a subset of the rowMarks listed in the top-level PlannedStmt.
 * epqParam is a Param that all scan nodes below this one must depend on.
 * It is used to force re-evaluation of the plan during EvalPlanQual.
 */
export class LockRows extends bare(Plan) {
  rowMarks: List = null;
  epqParam: number = 0;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.rowMarks = s.rowMarks; this.epqParam = s.epqParam; }
  $clear(): void { super.$clear(); this.rowMarks = null; this.epqParam = 0; }
  static at(p: LockRows, i: number): LockRows { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["rowMarks", 104, "ptr", 0], ["epqParam", 112, "i32", 0]];
}

/**
 *   limit node
 *
 * Note: as of Postgres 8.2, the offset and count expressions are expected
 * to yield int8, rather than int4 as before.
 */
export class Limit extends bare(Plan) {
  limitOffset: Node = null;
  limitCount: Node = null;
  limitOption: LimitOption = 0;
  uniqNumCols: number = 0;
  uniqColIdx: Arr<AttrNumber> = null;
  uniqOperators: Arr<Oid> = null;
  uniqCollations: Arr<Oid> = null;
  constructor() { super(); this.type = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.plan_rows = 0; this.plan_width = 0; this.parallel_aware = false; this.parallel_safe = false; this.async_capable = false; this.plan_node_id = 0; this.targetlist = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.extParam = null; this.allParam = null; }
  $copy(s: any): void { super.$copy(s); this.limitOffset = s.limitOffset; this.limitCount = s.limitCount; this.limitOption = s.limitOption; this.uniqNumCols = s.uniqNumCols; this.uniqColIdx = s.uniqColIdx; this.uniqOperators = s.uniqOperators; this.uniqCollations = s.uniqCollations; }
  $clear(): void { super.$clear(); this.limitOffset = null; this.limitCount = null; this.limitOption = 0; this.uniqNumCols = 0; this.uniqColIdx = null; this.uniqOperators = null; this.uniqCollations = null; }
  static at(p: Limit, i: number): Limit { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 152;
  static $layout: Layout = [["limitOffset", 104, "ptr", 0], ["limitCount", 112, "ptr", 0], ["limitOption", 120, "e32", 0], ["uniqNumCols", 124, "i32", 0], ["uniqColIdx", 128, "ptr", 0], ["uniqOperators", 136, "ptr", 0], ["uniqCollations", 144, "ptr", 0]];
}

/**
 * PlanRowMark -
 *    plan-time representation of FOR [KEY] UPDATE/SHARE clauses
 *
 * When doing UPDATE/DELETE/MERGE/SELECT FOR UPDATE/SHARE, we create a separate
 * PlanRowMark node for each non-target relation in the query.  Relations that
 * are not specified as FOR UPDATE/SHARE are marked ROW_MARK_REFERENCE (if
 * regular tables or supported foreign tables) or ROW_MARK_COPY (if not).
 *
 * Initially all PlanRowMarks have rti == prti and isParent == false.
 * When the planner discovers that a relation is the root of an inheritance
 * tree, it sets isParent true, and adds an additional PlanRowMark to the
 * list for each child relation (including the target rel itself in its role
 * as a child, if it is not a partitioned table).  Any non-leaf partitioned
 * child relations will also have entries with isParent = true.  The child
 * entries have rti == child rel's RT index and prti == top parent's RT index,
 * and can therefore be recognized as children by the fact that prti != rti.
 * The parent's allMarkTypes field gets the OR of (1<<markType) across all
 * its children (this definition allows children to use different markTypes).
 *
 * The planner also adds resjunk output columns to the plan that carry
 * information sufficient to identify the locked or fetched rows.  When
 * markType != ROW_MARK_COPY, these columns are named
 *   tableoid%u      OID of table
 *   ctid%u        TID of row
 * The tableoid column is only present for an inheritance hierarchy.
 * When markType == ROW_MARK_COPY, there is instead a single column named
 *   wholerow%u      whole-row value of relation
 * (An inheritance hierarchy could have all three resjunk output columns,
 * if some children use a different markType than others.)
 * In all three cases, %u represents the rowmark ID number (rowmarkId).
 * This number is unique within a plan tree, except that child relation
 * entries copy their parent's rowmarkId.  (Assigning unique numbers
 * means we needn't renumber rowmarkIds when flattening subqueries, which
 * would require finding and renaming the resjunk columns as well.)
 * Note this means that all tables in an inheritance hierarchy share the
 * same resjunk column names.
 */
export class PlanRowMark extends Struct {
  type: NodeTag = 0;
  rti: Index = 0;
  prti: Index = 0;
  rowmarkId: Index = 0;
  markType: RowMarkType = 0;
  allMarkTypes: number = 0;
  strength: LockClauseStrength = 0;
  waitPolicy: LockWaitPolicy = 0;
  isParent: boolean = false;
  $copy(s: any): void { this.type = s.type; this.rti = s.rti; this.prti = s.prti; this.rowmarkId = s.rowmarkId; this.markType = s.markType; this.allMarkTypes = s.allMarkTypes; this.strength = s.strength; this.waitPolicy = s.waitPolicy; this.isParent = s.isParent; }
  $clear(): void { this.type = 0; this.rti = 0; this.prti = 0; this.rowmarkId = 0; this.markType = 0; this.allMarkTypes = 0; this.strength = 0; this.waitPolicy = 0; this.isParent = false; }
  static at(p: PlanRowMark, i: number): PlanRowMark { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 36;
  static $layout: Layout = [["type", 0, "e32", 0], ["rti", 4, "u32", 0], ["prti", 8, "u32", 0], ["rowmarkId", 12, "u32", 0], ["markType", 16, "e32", 0], ["allMarkTypes", 20, "i32", 0], ["strength", 24, "e32", 0], ["waitPolicy", 28, "e32", 0], ["isParent", 32, "bool", 0]];
}

/**
 * PartitionPruneInfo - Details required to allow the executor to prune
 * partitions.
 *
 * Here we store mapping details to allow translation of a partitioned table's
 * index as returned by the partition pruning code into subplan indexes for
 * plan types which support arbitrary numbers of subplans, such as Append.
 * We also store various details to tell the executor when it should be
 * performing partition pruning.
 *
 * Each PartitionedRelPruneInfo describes the partitioning rules for a single
 * partitioned table (a/k/a level of partitioning).  Since a partitioning
 * hierarchy could contain multiple levels, we represent it by a List of
 * PartitionedRelPruneInfos, where the first entry represents the topmost
 * partitioned table and additional entries represent non-leaf child
 * partitions, ordered such that parents appear before their children.
 * Then, since an Append-type node could have multiple partitioning
 * hierarchies among its children, we have an unordered List of those Lists.
 *
 * relids        RelOptInfo.relids of the parent plan node (e.g. Append
 *           or MergeAppend) to which this PartitionPruneInfo node
 *           belongs.  The pruning logic ensures that this matches
 *           the parent plan node's apprelids.
 * prune_infos      List of Lists containing PartitionedRelPruneInfo nodes,
 *           one sublist per run-time-prunable partition hierarchy
 *           appearing in the parent plan node's subplans.
 * other_subplans    Indexes of any subplans that are not accounted for
 *           by any of the PartitionedRelPruneInfo nodes in
 *           "prune_infos".  These subplans must not be pruned.
 */
export class PartitionPruneInfo extends Struct {
  type: NodeTag = 0;
  relids: Bitmapset = null;
  prune_infos: List = null;
  other_subplans: Bitmapset = null;
  $copy(s: any): void { this.type = s.type; this.relids = s.relids; this.prune_infos = s.prune_infos; this.other_subplans = s.other_subplans; }
  $clear(): void { this.type = 0; this.relids = null; this.prune_infos = null; this.other_subplans = null; }
  static at(p: PartitionPruneInfo, i: number): PartitionPruneInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["relids", 8, "ptr", 0], ["prune_infos", 16, "ptr", 0], ["other_subplans", 24, "ptr", 0]];
}

/**
 * PartitionedRelPruneInfo - Details required to allow the executor to prune
 * partitions for a single partitioned table.
 *
 * subplan_map[], subpart_map[], and leafpart_rti_map[] are indexed by partition
 * index of the partitioned table referenced by 'rtindex', the partition index
 * being the order that the partitions are defined in the table's
 * PartitionDesc.  For a leaf partition p, subplan_map[p] contains the
 * zero-based index of the partition's subplan in the parent plan's subplan
 * list; it is -1 if the partition is non-leaf or has been pruned.  For a
 * non-leaf partition p, subpart_map[p] contains the zero-based index of that
 * sub-partition's PartitionedRelPruneInfo in the hierarchy's
 * PartitionedRelPruneInfo list; it is -1 if the partition is a leaf or has
 * been pruned.  leafpart_rti_map[p] contains the RT index of a leaf partition
 * if its subplan is in the parent plan' subplan list; it is 0 either if the
 * partition is non-leaf or it is leaf but has been pruned during planning.
 * Note that subplan indexes, as stored in 'subplan_map', are global across the
 * parent plan node, but partition indexes are valid only within a particular
 * hierarchy.  relid_map[p] contains the partition's OID, or 0 if the partition
 * was pruned.
 */
export class PartitionedRelPruneInfo extends Struct {
  type: NodeTag = 0;
  rtindex: Index = 0;
  present_parts: Bitmapset = null;
  nparts: number = 0;
  subplan_map: Arr<number> = null;
  subpart_map: Arr<number> = null;
  leafpart_rti_map: Arr<number> = null;
  relid_map: Arr<Oid> = null;
  initial_pruning_steps: List = null;
  exec_pruning_steps: List = null;
  execparamids: Bitmapset = null;
  $copy(s: any): void { this.type = s.type; this.rtindex = s.rtindex; this.present_parts = s.present_parts; this.nparts = s.nparts; this.subplan_map = s.subplan_map; this.subpart_map = s.subpart_map; this.leafpart_rti_map = s.leafpart_rti_map; this.relid_map = s.relid_map; this.initial_pruning_steps = s.initial_pruning_steps; this.exec_pruning_steps = s.exec_pruning_steps; this.execparamids = s.execparamids; }
  $clear(): void { this.type = 0; this.rtindex = 0; this.present_parts = null; this.nparts = 0; this.subplan_map = null; this.subpart_map = null; this.leafpart_rti_map = null; this.relid_map = null; this.initial_pruning_steps = null; this.exec_pruning_steps = null; this.execparamids = null; }
  static at(p: PartitionedRelPruneInfo, i: number): PartitionedRelPruneInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["type", 0, "e32", 0], ["rtindex", 4, "u32", 0], ["present_parts", 8, "ptr", 0], ["nparts", 16, "i32", 0], ["subplan_map", 24, "ptr", 0], ["subpart_map", 32, "ptr", 0], ["leafpart_rti_map", 40, "ptr", 0], ["relid_map", 48, "ptr", 0], ["initial_pruning_steps", 56, "ptr", 0], ["exec_pruning_steps", 64, "ptr", 0], ["execparamids", 72, "ptr", 0]];
}

/**
 * Abstract Node type for partition pruning steps (there are no concrete
 * Nodes of this type).
 *
 * step_id is the global identifier of the step within its pruning context.
 */
export class PartitionPruneStep extends Struct {
  type: NodeTag = 0;
  step_id: number = 0;
  $copy(s: any): void { this.type = s.type; this.step_id = s.step_id; }
  $clear(): void { this.type = 0; this.step_id = 0; }
  static at(p: PartitionPruneStep, i: number): PartitionPruneStep { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["type", 0, "e32", 0], ["step_id", 4, "i32", 0]];
}

/**
 * PartitionPruneStepOp - Information to prune using a set of mutually ANDed
 *             OpExpr clauses
 *
 * This contains information extracted from up to partnatts OpExpr clauses,
 * where partnatts is the number of partition key columns.  'opstrategy' is the
 * strategy of the operator in the clause matched to the last partition key.
 * 'exprs' contains expressions which comprise the lookup key to be passed to
 * the partition bound search function.  'cmpfns' contains the OIDs of
 * comparison functions used to compare aforementioned expressions with
 * partition bounds.  Both 'exprs' and 'cmpfns' contain the same number of
 * items, up to partnatts items.
 *
 * Once we find the offset of a partition bound using the lookup key, we
 * determine which partitions to include in the result based on the value of
 * 'opstrategy'.  For example, if it were equality, we'd return just the
 * partition that would contain that key or a set of partitions if the key
 * didn't consist of all partitioning columns.  For non-equality strategies,
 * we'd need to include other partitions as appropriate.
 *
 * 'nullkeys' is the set containing the offset of the partition keys (0 to
 * partnatts - 1) that were matched to an IS NULL clause.  This is only
 * considered for hash partitioning as we need to pass which keys are null
 * to the hash partition bound search function.  It is never possible to
 * have an expression be present in 'exprs' for a given partition key and
 * the corresponding bit set in 'nullkeys'.
 */
export class PartitionPruneStepOp extends bare(PartitionPruneStep) {
  opstrategy: StrategyNumber = 0;
  exprs: List = null;
  cmpfns: List = null;
  nullkeys: Bitmapset = null;
  constructor() { super(); this.type = 0; this.step_id = 0; }
  $copy(s: any): void { super.$copy(s); this.opstrategy = s.opstrategy; this.exprs = s.exprs; this.cmpfns = s.cmpfns; this.nullkeys = s.nullkeys; }
  $clear(): void { super.$clear(); this.opstrategy = 0; this.exprs = null; this.cmpfns = null; this.nullkeys = null; }
  static at(p: PartitionPruneStepOp, i: number): PartitionPruneStepOp { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["opstrategy", 8, "u16", 0], ["exprs", 16, "ptr", 0], ["cmpfns", 24, "ptr", 0], ["nullkeys", 32, "ptr", 0]];
}

export class PartitionPruneStepCombine extends bare(PartitionPruneStep) {
  combineOp: PartitionPruneCombineOp = 0;
  source_stepids: List = null;
  constructor() { super(); this.type = 0; this.step_id = 0; }
  $copy(s: any): void { super.$copy(s); this.combineOp = s.combineOp; this.source_stepids = s.source_stepids; }
  $clear(): void { super.$clear(); this.combineOp = 0; this.source_stepids = null; }
  static at(p: PartitionPruneStepCombine, i: number): PartitionPruneStepCombine { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["combineOp", 8, "e32", 0], ["source_stepids", 16, "ptr", 0]];
}

/**
 * Plan invalidation info
 *
 * We track the objects on which a PlannedStmt depends in two ways:
 * relations are recorded as a simple list of OIDs, and everything else
 * is represented as a list of PlanInvalItems.  A PlanInvalItem is designed
 * to be used with the syscache invalidation mechanism, so it identifies a
 * system catalog entry by cache ID and hash value.
 */
export class PlanInvalItem extends Struct {
  type: NodeTag = 0;
  cacheId: number = 0;
  hashValue: number = 0;
  $copy(s: any): void { this.type = s.type; this.cacheId = s.cacheId; this.hashValue = s.hashValue; }
  $clear(): void { this.type = 0; this.cacheId = 0; this.hashValue = 0; }
  static at(p: PlanInvalItem, i: number): PlanInvalItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["type", 0, "e32", 0], ["cacheId", 4, "i32", 0], ["hashValue", 8, "u32", 0]];
}

/**
 * SubPlanRTInfo
 *
 * Information about which range table entries came from which subquery
 * planning cycles.
 */
export class SubPlanRTInfo extends Struct {
  type: NodeTag = 0;
  plan_name: Ptr = null;
  rtoffset$v: Index = 0;
  rtoffset$p: Arr<Index> = null;
  get rtoffset(): Index { const p = this.rtoffset$p; return p === null ? this.rtoffset$v : p[0]; }
  set rtoffset(v: Index) { const p = this.rtoffset$p; if (p === null) this.rtoffset$v = v; else p[0] = v; }
  get rtoffset$(): Arr<Index> { return (this.rtoffset$p ??= fieldBox(this.rtoffset$v, "u32")); }
  dummy$v: boolean = false;
  dummy$p: Arr<boolean> = null;
  get dummy(): boolean { const p = this.dummy$p; return p === null ? this.dummy$v : p[0]; }
  set dummy(v: boolean) { const p = this.dummy$p; if (p === null) this.dummy$v = v; else p[0] = v; }
  get dummy$(): Arr<boolean> { return (this.dummy$p ??= fieldBox(this.dummy$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.plan_name = s.plan_name; this.rtoffset = s.rtoffset; this.dummy = s.dummy; }
  $clear(): void { this.type = 0; this.plan_name = null; this.rtoffset = 0; this.dummy = false; }
  static at(p: SubPlanRTInfo, i: number): SubPlanRTInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["plan_name", 8, "ptr", 0], ["rtoffset", 16, "u32", 0], ["dummy", 20, "bool", 0]];
}

/**
 * ElidedNode
 *
 * Information about nodes elided from the final plan tree: trivial subquery
 * scans, and single-child Append and MergeAppend nodes.
 *
 * plan_node_id is that of the surviving plan node, the sole child of the
 * one which was elided.
 *
 * For an elided Append or MergeAppend, child_append_relid_sets is the
 * child_append_relid_sets value from the removed node; otherwise, it is NIL.
 */
export class ElidedNode extends Struct {
  type: NodeTag = 0;
  plan_node_id$v: number = 0;
  plan_node_id$p: Arr<number> = null;
  get plan_node_id(): number { const p = this.plan_node_id$p; return p === null ? this.plan_node_id$v : p[0]; }
  set plan_node_id(v: number) { const p = this.plan_node_id$p; if (p === null) this.plan_node_id$v = v; else p[0] = v; }
  get plan_node_id$(): Arr<number> { return (this.plan_node_id$p ??= fieldBox(this.plan_node_id$v, "i32")); }
  elided_type$v: NodeTag = 0;
  elided_type$p: Arr<NodeTag> = null;
  get elided_type(): NodeTag { const p = this.elided_type$p; return p === null ? this.elided_type$v : p[0]; }
  set elided_type(v: NodeTag) { const p = this.elided_type$p; if (p === null) this.elided_type$v = v; else p[0] = v; }
  get elided_type$(): Arr<NodeTag> { return (this.elided_type$p ??= fieldBox(this.elided_type$v, "e32")); }
  relids: Bitmapset = null;
  child_append_relid_sets: List = null;
  $copy(s: any): void { this.type = s.type; this.plan_node_id = s.plan_node_id; this.elided_type = s.elided_type; this.relids = s.relids; this.child_append_relid_sets = s.child_append_relid_sets; }
  $clear(): void { this.type = 0; this.plan_node_id = 0; this.elided_type = 0; this.relids = null; this.child_append_relid_sets = null; }
  static at(p: ElidedNode, i: number): ElidedNode { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["plan_node_id", 4, "i32", 0], ["elided_type", 8, "e32", 0], ["relids", 16, "ptr", 0], ["child_append_relid_sets", 24, "ptr", 0]];
}

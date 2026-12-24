import { Expr } from './primnodes.ts';
import { Arr, Datum, Layout, Ptr, Struct, bare, elemAt, fieldBox, newArray, numbers, setArr, zeroArr } from '../../runtime/c.ts';
import type { PartitionDirectoryData } from '../../backend/partitioning/partdesc.ts';
import type { AttrNumber } from '../access/attnum.ts';
import type { CompareType } from '../access/cmptype.ts';
import type { ScanDirection } from '../access/sdir.ts';
import type { Index } from '../c.ts';
import type { FmgrInfo } from '../fmgr.ts';
import type { FdwRoutine } from '../foreign/fdwapi.ts';
import type { derives_hash } from '../lib/generated_types.ts';
import type { Bitmapset } from './bitmapset.ts';
import type { CustomPathMethods } from './extensible.ts';
import type { MemoryContextData } from './memnodes.ts';
import type { AggSplit, AggStrategy, Cardinality, CmdType, Cost, JoinType, LimitOption, Node, NodeTag, Selectivity, SetOpCmd, SetOpStrategy } from './nodes.ts';
import type { ParamListInfoData } from './params.ts';
import type { Query, RTEKind, RangeTblEntry, WindowClause } from './parsenodes.ts';
import type { List, ListCell } from './pg_list.ts';
import type { Aggref, OnConflictExpr, Param, Var } from './primnodes.ts';
import type { PartitionBoundInfoData } from '../partitioning/partbounds.ts';
import type { Oid } from '../postgres_ext.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { HTAB } from '../../runtime/hash.ts';

export const PGS_SEQSCAN = 1;
export const PGS_CONSIDER_NONPARTIAL = 262144;
export const PGS_GATHER = 16384;
export const PGS_GATHER_MERGE = 32768;
export const PGS_INDEXONLYSCAN = 4;
export const PGS_INDEXSCAN = 2;
export const PGS_BITMAPSCAN = 8;
export const PGS_TIDSCAN = 16;
export const PGS_APPEND = 4096;
export const PGS_MERGE_APPEND = 8192;
export const PGS_MERGEJOIN_MATERIALIZE = 128;
export const PGS_MERGEJOIN_PLAIN = 64;
export const PGS_HASHJOIN = 2048;
export const PGS_CONSIDER_INDEXONLY = 65536;
export const PGS_MERGEJOIN_ANY = 192;
export const PGS_FOREIGNJOIN = 32;
export const PGS_NESTLOOP_MEMOIZE = 1024;
export const PGS_NESTLOOP_PLAIN = 256;
export const PGS_NESTLOOP_MATERIALIZE = 512;
export const AMFLAG_HAS_TID_RANGE = 1;
export const PGS_CONSIDER_PARTITIONWISE = 131072;
export const GROUPING_CAN_USE_SORT = 1;
export const GROUPING_CAN_USE_HASH = 2;
export const GROUPING_CAN_PARTIAL_AGG = 4;
export const RELOPT_BASEREL: number = 0;
export const RELOPT_JOINREL: number = 1;
export const RELOPT_OTHER_MEMBER_REL: number = 2;
export const RELOPT_OTHER_JOINREL: number = 3;
export const RELOPT_UPPER_REL: number = 4;
export const RELOPT_OTHER_UPPER_REL: number = 5;

/**
 * VolatileFunctionStatus -- allows nodes to cache their
 * contain_volatile_functions properties. VOLATILITY_UNKNOWN means not yet
 * determined.
 */

export const VOLATILITY_UNKNOWN: number = 0;
export const VOLATILITY_VOLATILE: number = 1;
export const VOLATILITY_NOVOLATILE: number = 2;

/**
 * This enum identifies the different types of "upper" (post-scan/join)
 * relations that we might deal with during planning.
 */

export const UPPERREL_SETOP: number = 0;
export const UPPERREL_PARTIAL_GROUP_AGG: number = 1;
export const UPPERREL_GROUP_AGG: number = 2;
export const UPPERREL_WINDOW: number = 3;
export const UPPERREL_PARTIAL_DISTINCT: number = 4;
export const UPPERREL_DISTINCT: number = 5;
export const UPPERREL_ORDERED: number = 6;
export const UPPERREL_FINAL: number = 7;

/**
 * When looking for a "cheapest path", this enum specifies whether we want
 * cheapest startup cost or cheapest total cost.
 */

export const STARTUP_COST: number = 0;
export const TOTAL_COST: number = 1;

/**
 * What kind of partitionwise aggregation is in use?
 *
 * PARTITIONWISE_AGGREGATE_NONE: Not used.
 *
 * PARTITIONWISE_AGGREGATE_FULL: Aggregate each partition separately, and
 * append the results.
 *
 * PARTITIONWISE_AGGREGATE_PARTIAL: Partially aggregate each partition
 * separately, append the results, and then finalize aggregation.
 */

export const PARTITIONWISE_AGGREGATE_NONE: number = 0;
export const PARTITIONWISE_AGGREGATE_FULL: number = 1;
export const PARTITIONWISE_AGGREGATE_PARTIAL: number = 2;
export type RelOptKind = number;
export type VolatileFunctionStatus = number;
export type UpperRelationKind = number;
export type CostSelector = number;
export type PartitionwiseAggregateType = number;

/**
 * The cost estimate produced by cost_qual_eval() includes both a one-time
 * (startup) cost, and a per-tuple cost.
 */
export class QualCost extends Struct {
  /** one-time cost */
  startup: Cost = 0;
  /** per-evaluation cost */
  per_tuple: Cost = 0;
  $copy(s: any): void { this.startup = s.startup; this.per_tuple = s.per_tuple; }
  $clear(): void { this.startup = 0; this.per_tuple = 0; }
  static at(p: QualCost, i: number): QualCost { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["startup", 0, "f64", 0], ["per_tuple", 8, "f64", 0]];
}

/**
 * Costing aggregate function execution requires these statistics about
 * the aggregates to be executed by a given Agg node.  Note that the costs
 * include the execution costs of the aggregates' argument expressions as
 * well as the aggregate functions themselves.  Also, the fields must be
 * defined so that initializing the struct to zeroes with memset is correct.
 */
export class AggClauseCosts extends bare(QualCost) {
  /** total per-aggregated-row costs */
  finalCost: QualCost = new QualCost();
  /** space for pass-by-ref transition data */
  transitionSpace: number = 0;
  constructor() { super(); this.startup = 0; this.per_tuple = 0; }
  $copy(s: any): void { super.$copy(s); this.finalCost.$set(s.finalCost); this.transitionSpace = s.transitionSpace; }
  $clear(): void { super.$clear(); this.finalCost.$zero(); this.transitionSpace = 0; }
  static at(p: AggClauseCosts, i: number): AggClauseCosts { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["finalCost", 16, "obj", 0, () => QualCost], ["transitionSpace", 32, "un64", 0]];
}

/**
 * PlannerGlobal
 *   Global information for planning/optimization
 *
 * PlannerGlobal holds state for an entire planner invocation; this state
 * is shared across all levels of sub-Queries that exist in the command being
 * planned.
 *
 * Not all fields are printed.  (In some cases, there is no print support for
 * the field type; in others, doing so would lead to infinite recursion.)
 */
export class PlannerGlobal extends Struct {
  type: NodeTag = 0;
  boundParams: ParamListInfoData = null;
  subplans: List = null;
  subpaths: List = null;
  subroots: List = null;
  subplanNames: List = null;
  rewindPlanIDs: Bitmapset = null;
  finalrtable: List = null;
  allRelids: Bitmapset = null;
  prunableRelids: Bitmapset = null;
  finalrteperminfos$v: List = null;
  finalrteperminfos$p: Arr<List> = null;
  get finalrteperminfos(): List { const p = this.finalrteperminfos$p; return p === null ? this.finalrteperminfos$v : p[0]; }
  set finalrteperminfos(v: List) { const p = this.finalrteperminfos$p; if (p === null) this.finalrteperminfos$v = v; else p[0] = v; }
  get finalrteperminfos$(): Arr<List> { return (this.finalrteperminfos$p ??= fieldBox(this.finalrteperminfos$v, "ptr")); }
  subrtinfos: List = null;
  finalrowmarks: List = null;
  resultRelations: List = null;
  appendRelations: List = null;
  partPruneInfos: List = null;
  relationOids: List = null;
  invalItems: List = null;
  paramExecTypes: List = null;
  elidedNodes: List = null;
  lastPHId: Index = 0;
  lastRowMarkId: Index = 0;
  lastPlanNodeId: number = 0;
  transientPlan: boolean = false;
  dependsOnRole: boolean = false;
  parallelModeOK: boolean = false;
  parallelModeNeeded: boolean = false;
  maxParallelHazard: number = 0;
  default_pgs_mask: bigint = 0n;
  partition_directory: PartitionDirectoryData = null;
  rel_notnullatts_hash: HTAB = null;
  extension_state: Arr<any> = null;
  extension_state_allocated: number = 0;
  $copy(s: any): void { this.type = s.type; this.boundParams = s.boundParams; this.subplans = s.subplans; this.subpaths = s.subpaths; this.subroots = s.subroots; this.subplanNames = s.subplanNames; this.rewindPlanIDs = s.rewindPlanIDs; this.finalrtable = s.finalrtable; this.allRelids = s.allRelids; this.prunableRelids = s.prunableRelids; this.finalrteperminfos = s.finalrteperminfos; this.subrtinfos = s.subrtinfos; this.finalrowmarks = s.finalrowmarks; this.resultRelations = s.resultRelations; this.appendRelations = s.appendRelations; this.partPruneInfos = s.partPruneInfos; this.relationOids = s.relationOids; this.invalItems = s.invalItems; this.paramExecTypes = s.paramExecTypes; this.elidedNodes = s.elidedNodes; this.lastPHId = s.lastPHId; this.lastRowMarkId = s.lastRowMarkId; this.lastPlanNodeId = s.lastPlanNodeId; this.transientPlan = s.transientPlan; this.dependsOnRole = s.dependsOnRole; this.parallelModeOK = s.parallelModeOK; this.parallelModeNeeded = s.parallelModeNeeded; this.maxParallelHazard = s.maxParallelHazard; this.default_pgs_mask = s.default_pgs_mask; this.partition_directory = s.partition_directory; this.rel_notnullatts_hash = s.rel_notnullatts_hash; this.extension_state = s.extension_state; this.extension_state_allocated = s.extension_state_allocated; }
  $clear(): void { this.type = 0; this.boundParams = null; this.subplans = null; this.subpaths = null; this.subroots = null; this.subplanNames = null; this.rewindPlanIDs = null; this.finalrtable = null; this.allRelids = null; this.prunableRelids = null; this.finalrteperminfos = null; this.subrtinfos = null; this.finalrowmarks = null; this.resultRelations = null; this.appendRelations = null; this.partPruneInfos = null; this.relationOids = null; this.invalItems = null; this.paramExecTypes = null; this.elidedNodes = null; this.lastPHId = 0; this.lastRowMarkId = 0; this.lastPlanNodeId = 0; this.transientPlan = false; this.dependsOnRole = false; this.parallelModeOK = false; this.parallelModeNeeded = false; this.maxParallelHazard = 0; this.default_pgs_mask = 0n; this.partition_directory = null; this.rel_notnullatts_hash = null; this.extension_state = null; this.extension_state_allocated = 0; }
  static at(p: PlannerGlobal, i: number): PlannerGlobal { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 224;
  static $layout: Layout = [["type", 0, "e32", 0], ["boundParams", 8, "ptr", 0], ["subplans", 16, "ptr", 0], ["subpaths", 24, "ptr", 0], ["subroots", 32, "ptr", 0], ["subplanNames", 40, "ptr", 0], ["rewindPlanIDs", 48, "ptr", 0], ["finalrtable", 56, "ptr", 0], ["allRelids", 64, "ptr", 0], ["prunableRelids", 72, "ptr", 0], ["finalrteperminfos", 80, "ptr", 0], ["subrtinfos", 88, "ptr", 0], ["finalrowmarks", 96, "ptr", 0], ["resultRelations", 104, "ptr", 0], ["appendRelations", 112, "ptr", 0], ["partPruneInfos", 120, "ptr", 0], ["relationOids", 128, "ptr", 0], ["invalItems", 136, "ptr", 0], ["paramExecTypes", 144, "ptr", 0], ["elidedNodes", 152, "ptr", 0], ["lastPHId", 160, "u32", 0], ["lastRowMarkId", 164, "u32", 0], ["lastPlanNodeId", 168, "i32", 0], ["transientPlan", 172, "bool", 0], ["dependsOnRole", 173, "bool", 0], ["parallelModeOK", 174, "bool", 0], ["parallelModeNeeded", 175, "bool", 0], ["maxParallelHazard", 176, "i8", 0], ["default_pgs_mask", 184, "u64", 0], ["partition_directory", 192, "ptr", 0], ["rel_notnullatts_hash", 200, "ptr", 0], ["extension_state", 208, "ptr", 0], ["extension_state_allocated", 216, "i32", 0]];
}

export class PlannerInfo extends Struct {
  type: NodeTag = 0;
  parse: Query = null;
  glob: PlannerGlobal = null;
  query_level: Index = 0;
  parent_root: PlannerInfo = null;
  plan_name: Ptr = null;
  alternative_plan_name: Ptr = null;
  plan_params: List = null;
  outer_params: Bitmapset = null;
  simple_rel_array: Arr<RelOptInfo> = null;
  simple_rel_array_size: number = 0;
  simple_rte_array: Arr<RangeTblEntry> = null;
  append_rel_array: Arr<AppendRelInfo> = null;
  all_baserels: Bitmapset = null;
  outer_join_rels: Bitmapset = null;
  all_query_rels: Bitmapset = null;
  join_rel_list: List = null;
  join_rel_hash: HTAB = null;
  join_rel_level: Arr<List> = null;
  join_cur_level: number = 0;
  init_plans: List = null;
  cte_plan_ids: List = null;
  multiexpr_params: List = null;
  join_domains: List = null;
  eq_classes: List = null;
  ec_merging_done: boolean = false;
  canon_pathkeys: List = null;
  left_join_clauses: List = null;
  right_join_clauses: List = null;
  full_join_clauses: List = null;
  join_info_list: List = null;
  last_rinfo_serial: number = 0;
  all_result_relids: Bitmapset = null;
  leaf_result_relids: Bitmapset = null;
  append_rel_list: List = null;
  row_identity_vars: List = null;
  rowMarks: List = null;
  placeholder_list: List = null;
  join_alias_phvs: List = null;
  agg_clause_list: List = null;
  group_expr_list: List = null;
  tlist_vars: List = null;
  placeholder_array: Arr<PlaceHolderInfo> = null;
  placeholder_array_size: number = 0;
  fkey_list: List = null;
  query_pathkeys: List = null;
  group_pathkeys: List = null;
  num_groupby_pathkeys: number = 0;
  window_pathkeys: List = null;
  distinct_pathkeys: List = null;
  sort_pathkeys: List = null;
  setop_pathkeys: List = null;
  part_schemes: List = null;
  initial_rels: List = null;
  upper_rels: Arr<List> = newArray(8, null);
  upper_targets: Arr<PathTarget> = newArray(8, null);
  processed_groupClause$v: List = null;
  processed_groupClause$p: Arr<List> = null;
  get processed_groupClause(): List { const p = this.processed_groupClause$p; return p === null ? this.processed_groupClause$v : p[0]; }
  set processed_groupClause(v: List) { const p = this.processed_groupClause$p; if (p === null) this.processed_groupClause$v = v; else p[0] = v; }
  get processed_groupClause$(): Arr<List> { return (this.processed_groupClause$p ??= fieldBox(this.processed_groupClause$v, "ptr")); }
  processed_distinctClause$v: List = null;
  processed_distinctClause$p: Arr<List> = null;
  get processed_distinctClause(): List { const p = this.processed_distinctClause$p; return p === null ? this.processed_distinctClause$v : p[0]; }
  set processed_distinctClause(v: List) { const p = this.processed_distinctClause$p; if (p === null) this.processed_distinctClause$v = v; else p[0] = v; }
  get processed_distinctClause$(): Arr<List> { return (this.processed_distinctClause$p ??= fieldBox(this.processed_distinctClause$v, "ptr")); }
  processed_tlist: List = null;
  update_colnos: List = null;
  grouping_map: Arr<AttrNumber> = null;
  minmax_aggs: List = null;
  planner_cxt: MemoryContextData = null;
  total_table_pages: Cardinality = 0;
  tuple_fraction: Selectivity = 0;
  limit_tuples: Cardinality = 0;
  qual_security_level: Index = 0;
  hasJoinRTEs: boolean = false;
  hasLateralRTEs: boolean = false;
  hasHavingQual: boolean = false;
  hasPseudoConstantQuals: boolean = false;
  hasAlternativeSubPlans: boolean = false;
  placeholdersFrozen: boolean = false;
  hasRecursion: boolean = false;
  assumeReplanning: boolean = false;
  group_rtindex: number = 0;
  agginfos: List = null;
  aggtransinfos: List = null;
  numOrderedAggs: number = 0;
  hasNonPartialAggs: boolean = false;
  hasNonSerialAggs: boolean = false;
  wt_param_id: number = 0;
  non_recursive_path: Path = null;
  curOuterRels: Bitmapset = null;
  curOuterParams: List = null;
  isAltSubplan: Arr<boolean> = null;
  isUsedSubplan: Arr<boolean> = null;
  partPruneInfos: List = null;
  extension_state: Arr<any> = null;
  extension_state_allocated: number = 0;
  $copy(s: any): void { this.type = s.type; this.parse = s.parse; this.glob = s.glob; this.query_level = s.query_level; this.parent_root = s.parent_root; this.plan_name = s.plan_name; this.alternative_plan_name = s.alternative_plan_name; this.plan_params = s.plan_params; this.outer_params = s.outer_params; this.simple_rel_array = s.simple_rel_array; this.simple_rel_array_size = s.simple_rel_array_size; this.simple_rte_array = s.simple_rte_array; this.append_rel_array = s.append_rel_array; this.all_baserels = s.all_baserels; this.outer_join_rels = s.outer_join_rels; this.all_query_rels = s.all_query_rels; this.join_rel_list = s.join_rel_list; this.join_rel_hash = s.join_rel_hash; this.join_rel_level = s.join_rel_level; this.join_cur_level = s.join_cur_level; this.init_plans = s.init_plans; this.cte_plan_ids = s.cte_plan_ids; this.multiexpr_params = s.multiexpr_params; this.join_domains = s.join_domains; this.eq_classes = s.eq_classes; this.ec_merging_done = s.ec_merging_done; this.canon_pathkeys = s.canon_pathkeys; this.left_join_clauses = s.left_join_clauses; this.right_join_clauses = s.right_join_clauses; this.full_join_clauses = s.full_join_clauses; this.join_info_list = s.join_info_list; this.last_rinfo_serial = s.last_rinfo_serial; this.all_result_relids = s.all_result_relids; this.leaf_result_relids = s.leaf_result_relids; this.append_rel_list = s.append_rel_list; this.row_identity_vars = s.row_identity_vars; this.rowMarks = s.rowMarks; this.placeholder_list = s.placeholder_list; this.join_alias_phvs = s.join_alias_phvs; this.agg_clause_list = s.agg_clause_list; this.group_expr_list = s.group_expr_list; this.tlist_vars = s.tlist_vars; this.placeholder_array = s.placeholder_array; this.placeholder_array_size = s.placeholder_array_size; this.fkey_list = s.fkey_list; this.query_pathkeys = s.query_pathkeys; this.group_pathkeys = s.group_pathkeys; this.num_groupby_pathkeys = s.num_groupby_pathkeys; this.window_pathkeys = s.window_pathkeys; this.distinct_pathkeys = s.distinct_pathkeys; this.sort_pathkeys = s.sort_pathkeys; this.setop_pathkeys = s.setop_pathkeys; this.part_schemes = s.part_schemes; this.initial_rels = s.initial_rels; setArr(this.upper_rels, s.upper_rels, 8); setArr(this.upper_targets, s.upper_targets, 8); this.processed_groupClause = s.processed_groupClause; this.processed_distinctClause = s.processed_distinctClause; this.processed_tlist = s.processed_tlist; this.update_colnos = s.update_colnos; this.grouping_map = s.grouping_map; this.minmax_aggs = s.minmax_aggs; this.planner_cxt = s.planner_cxt; this.total_table_pages = s.total_table_pages; this.tuple_fraction = s.tuple_fraction; this.limit_tuples = s.limit_tuples; this.qual_security_level = s.qual_security_level; this.hasJoinRTEs = s.hasJoinRTEs; this.hasLateralRTEs = s.hasLateralRTEs; this.hasHavingQual = s.hasHavingQual; this.hasPseudoConstantQuals = s.hasPseudoConstantQuals; this.hasAlternativeSubPlans = s.hasAlternativeSubPlans; this.placeholdersFrozen = s.placeholdersFrozen; this.hasRecursion = s.hasRecursion; this.assumeReplanning = s.assumeReplanning; this.group_rtindex = s.group_rtindex; this.agginfos = s.agginfos; this.aggtransinfos = s.aggtransinfos; this.numOrderedAggs = s.numOrderedAggs; this.hasNonPartialAggs = s.hasNonPartialAggs; this.hasNonSerialAggs = s.hasNonSerialAggs; this.wt_param_id = s.wt_param_id; this.non_recursive_path = s.non_recursive_path; this.curOuterRels = s.curOuterRels; this.curOuterParams = s.curOuterParams; this.isAltSubplan = s.isAltSubplan; this.isUsedSubplan = s.isUsedSubplan; this.partPruneInfos = s.partPruneInfos; this.extension_state = s.extension_state; this.extension_state_allocated = s.extension_state_allocated; }
  $clear(): void { this.type = 0; this.parse = null; this.glob = null; this.query_level = 0; this.parent_root = null; this.plan_name = null; this.alternative_plan_name = null; this.plan_params = null; this.outer_params = null; this.simple_rel_array = null; this.simple_rel_array_size = 0; this.simple_rte_array = null; this.append_rel_array = null; this.all_baserels = null; this.outer_join_rels = null; this.all_query_rels = null; this.join_rel_list = null; this.join_rel_hash = null; this.join_rel_level = null; this.join_cur_level = 0; this.init_plans = null; this.cte_plan_ids = null; this.multiexpr_params = null; this.join_domains = null; this.eq_classes = null; this.ec_merging_done = false; this.canon_pathkeys = null; this.left_join_clauses = null; this.right_join_clauses = null; this.full_join_clauses = null; this.join_info_list = null; this.last_rinfo_serial = 0; this.all_result_relids = null; this.leaf_result_relids = null; this.append_rel_list = null; this.row_identity_vars = null; this.rowMarks = null; this.placeholder_list = null; this.join_alias_phvs = null; this.agg_clause_list = null; this.group_expr_list = null; this.tlist_vars = null; this.placeholder_array = null; this.placeholder_array_size = 0; this.fkey_list = null; this.query_pathkeys = null; this.group_pathkeys = null; this.num_groupby_pathkeys = 0; this.window_pathkeys = null; this.distinct_pathkeys = null; this.sort_pathkeys = null; this.setop_pathkeys = null; this.part_schemes = null; this.initial_rels = null; zeroArr(this.upper_rels, "ptr", 8, null); zeroArr(this.upper_targets, "ptr", 8, null); this.processed_groupClause = null; this.processed_distinctClause = null; this.processed_tlist = null; this.update_colnos = null; this.grouping_map = null; this.minmax_aggs = null; this.planner_cxt = null; this.total_table_pages = 0; this.tuple_fraction = 0; this.limit_tuples = 0; this.qual_security_level = 0; this.hasJoinRTEs = false; this.hasLateralRTEs = false; this.hasHavingQual = false; this.hasPseudoConstantQuals = false; this.hasAlternativeSubPlans = false; this.placeholdersFrozen = false; this.hasRecursion = false; this.assumeReplanning = false; this.group_rtindex = 0; this.agginfos = null; this.aggtransinfos = null; this.numOrderedAggs = 0; this.hasNonPartialAggs = false; this.hasNonSerialAggs = false; this.wt_param_id = 0; this.non_recursive_path = null; this.curOuterRels = null; this.curOuterParams = null; this.isAltSubplan = null; this.isUsedSubplan = null; this.partPruneInfos = null; this.extension_state = null; this.extension_state_allocated = 0; }
  static at(p: PlannerInfo, i: number): PlannerInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 752;
  static $layout: Layout = [["type", 0, "e32", 0], ["parse", 8, "ptr", 0], ["glob", 16, "ptr", 0], ["query_level", 24, "u32", 0], ["parent_root", 32, "ptr", 0], ["plan_name", 40, "ptr", 0], ["alternative_plan_name", 48, "ptr", 0], ["plan_params", 56, "ptr", 0], ["outer_params", 64, "ptr", 0], ["simple_rel_array", 72, "ptr", 0], ["simple_rel_array_size", 80, "i32", 0], ["simple_rte_array", 88, "ptr", 0], ["append_rel_array", 96, "ptr", 0], ["all_baserels", 104, "ptr", 0], ["outer_join_rels", 112, "ptr", 0], ["all_query_rels", 120, "ptr", 0], ["join_rel_list", 128, "ptr", 0], ["join_rel_hash", 136, "ptr", 0], ["join_rel_level", 144, "ptr", 0], ["join_cur_level", 152, "i32", 0], ["init_plans", 160, "ptr", 0], ["cte_plan_ids", 168, "ptr", 0], ["multiexpr_params", 176, "ptr", 0], ["join_domains", 184, "ptr", 0], ["eq_classes", 192, "ptr", 0], ["ec_merging_done", 200, "bool", 0], ["canon_pathkeys", 208, "ptr", 0], ["left_join_clauses", 216, "ptr", 0], ["right_join_clauses", 224, "ptr", 0], ["full_join_clauses", 232, "ptr", 0], ["join_info_list", 240, "ptr", 0], ["last_rinfo_serial", 248, "i32", 0], ["all_result_relids", 256, "ptr", 0], ["leaf_result_relids", 264, "ptr", 0], ["append_rel_list", 272, "ptr", 0], ["row_identity_vars", 280, "ptr", 0], ["rowMarks", 288, "ptr", 0], ["placeholder_list", 296, "ptr", 0], ["join_alias_phvs", 304, "ptr", 0], ["agg_clause_list", 312, "ptr", 0], ["group_expr_list", 320, "ptr", 0], ["tlist_vars", 328, "ptr", 0], ["placeholder_array", 336, "ptr", 0], ["placeholder_array_size", 344, "i32", 0], ["fkey_list", 352, "ptr", 0], ["query_pathkeys", 360, "ptr", 0], ["group_pathkeys", 368, "ptr", 0], ["num_groupby_pathkeys", 376, "i32", 0], ["window_pathkeys", 384, "ptr", 0], ["distinct_pathkeys", 392, "ptr", 0], ["sort_pathkeys", 400, "ptr", 0], ["setop_pathkeys", 408, "ptr", 0], ["part_schemes", 416, "ptr", 0], ["initial_rels", 424, "ptr", 0], ["upper_rels", 432, "ptr[]", 8], ["upper_targets", 496, "ptr[]", 8], ["processed_groupClause", 560, "ptr", 0], ["processed_distinctClause", 568, "ptr", 0], ["processed_tlist", 576, "ptr", 0], ["update_colnos", 584, "ptr", 0], ["grouping_map", 592, "ptr", 0], ["minmax_aggs", 600, "ptr", 0], ["planner_cxt", 608, "ptr", 0], ["total_table_pages", 616, "f64", 0], ["tuple_fraction", 624, "f64", 0], ["limit_tuples", 632, "f64", 0], ["qual_security_level", 640, "u32", 0], ["hasJoinRTEs", 644, "bool", 0], ["hasLateralRTEs", 645, "bool", 0], ["hasHavingQual", 646, "bool", 0], ["hasPseudoConstantQuals", 647, "bool", 0], ["hasAlternativeSubPlans", 648, "bool", 0], ["placeholdersFrozen", 649, "bool", 0], ["hasRecursion", 650, "bool", 0], ["assumeReplanning", 651, "bool", 0], ["group_rtindex", 652, "i32", 0], ["agginfos", 656, "ptr", 0], ["aggtransinfos", 664, "ptr", 0], ["numOrderedAggs", 672, "i32", 0], ["hasNonPartialAggs", 676, "bool", 0], ["hasNonSerialAggs", 677, "bool", 0], ["wt_param_id", 680, "i32", 0], ["non_recursive_path", 688, "ptr", 0], ["curOuterRels", 696, "ptr", 0], ["curOuterParams", 704, "ptr", 0], ["isAltSubplan", 712, "ptr", 0], ["isUsedSubplan", 720, "ptr", 0], ["partPruneInfos", 728, "ptr", 0], ["extension_state", 736, "ptr", 0], ["extension_state_allocated", 744, "i32", 0]];
}

/**
 * If multiple relations are partitioned the same way, all such partitions
 * will have a pointer to the same PartitionScheme.  A list of PartitionScheme
 * objects is attached to the PlannerInfo.  By design, the partition scheme
 * incorporates only the general properties of the partition method (LIST vs.
 * RANGE, number of partitioning columns and the type information for each)
 * and not the specific bounds.
 *
 * We store the opclass-declared input data types instead of the partition key
 * datatypes since the former rather than the latter are used to compare
 * partition bounds. Since partition key data types and the opclass declared
 * input data types are expected to be binary compatible (per ResolveOpClass),
 * both of those should have same byval and length properties.
 */
export class PartitionSchemeData extends Struct {
  /** partition strategy */
  strategy: number = 0;
  /** number of partition attributes */
  partnatts: number = 0;
  /** OIDs of operator families */
  partopfamily: Arr<Oid> = null;
  /** OIDs of opclass declared input data types */
  partopcintype: Arr<Oid> = null;
  /** OIDs of partitioning collations */
  partcollation: Arr<Oid> = null;
  parttyplen: Arr<number> = null;
  parttypbyval: Arr<boolean> = null;
  partsupfunc: FmgrInfo = null;
  $copy(s: any): void { this.strategy = s.strategy; this.partnatts = s.partnatts; this.partopfamily = s.partopfamily; this.partopcintype = s.partopcintype; this.partcollation = s.partcollation; this.parttyplen = s.parttyplen; this.parttypbyval = s.parttypbyval; this.partsupfunc = s.partsupfunc; }
  $clear(): void { this.strategy = 0; this.partnatts = 0; this.partopfamily = null; this.partopcintype = null; this.partcollation = null; this.parttyplen = null; this.parttypbyval = null; this.partsupfunc = null; }
  static at(p: PartitionSchemeData, i: number): PartitionSchemeData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["strategy", 0, "i8", 0], ["partnatts", 2, "i16", 0], ["partopfamily", 8, "ptr", 0], ["partopcintype", 16, "ptr", 0], ["partcollation", 24, "ptr", 0], ["parttyplen", 32, "ptr", 0], ["parttypbyval", 40, "ptr", 0], ["partsupfunc", 48, "ptr", 0]];
}

export class RelOptInfo extends Struct {
  type: NodeTag = 0;
  reloptkind: RelOptKind = 0;
  relids$v: Bitmapset = null;
  relids$p: Arr<Bitmapset> = null;
  get relids(): Bitmapset { const p = this.relids$p; return p === null ? this.relids$v : p[0]; }
  set relids(v: Bitmapset) { const p = this.relids$p; if (p === null) this.relids$v = v; else p[0] = v; }
  get relids$(): Arr<Bitmapset> { return (this.relids$p ??= fieldBox(this.relids$v, "ptr")); }
  rows: Cardinality = 0;
  consider_startup: boolean = false;
  consider_param_startup: boolean = false;
  consider_parallel: boolean = false;
  pgs_mask: bigint = 0n;
  reltarget: PathTarget = null;
  /** Path structures */
  pathlist: List = null;
  /** ParamPathInfos used in pathlist */
  ppilist: List = null;
  /** partial Paths */
  partial_pathlist: List = null;
  cheapest_startup_path: Path = null;
  cheapest_total_path: Path = null;
  cheapest_parameterized_paths: List = null;
  direct_lateral_relids: Bitmapset = null;
  lateral_relids: Bitmapset = null;
  relid: Index = 0;
  reltablespace: Oid = 0;
  rtekind: RTEKind = 0;
  min_attr: AttrNumber = 0;
  max_attr: AttrNumber = 0;
  attr_needed: Arr<Bitmapset> = null;
  attr_widths: Arr<number> = null;
  notnullattnums: Bitmapset = null;
  nulling_relids: Bitmapset = null;
  lateral_vars: List = null;
  lateral_referencers: Bitmapset = null;
  indexlist: List = null;
  statlist: List = null;
  pages$v: BlockNumber = 0;
  pages$p: Arr<BlockNumber> = null;
  get pages(): BlockNumber { const p = this.pages$p; return p === null ? this.pages$v : p[0]; }
  set pages(v: BlockNumber) { const p = this.pages$p; if (p === null) this.pages$v = v; else p[0] = v; }
  get pages$(): Arr<BlockNumber> { return (this.pages$p ??= fieldBox(this.pages$v, "u32")); }
  tuples$v: Cardinality = 0;
  tuples$p: Arr<Cardinality> = null;
  get tuples(): Cardinality { const p = this.tuples$p; return p === null ? this.tuples$v : p[0]; }
  set tuples(v: Cardinality) { const p = this.tuples$p; if (p === null) this.tuples$v = v; else p[0] = v; }
  get tuples$(): Arr<Cardinality> { return (this.tuples$p ??= fieldBox(this.tuples$v, "f64")); }
  allvisfrac$v: number = 0;
  allvisfrac$p: Arr<number> = null;
  get allvisfrac(): number { const p = this.allvisfrac$p; return p === null ? this.allvisfrac$v : p[0]; }
  set allvisfrac(v: number) { const p = this.allvisfrac$p; if (p === null) this.allvisfrac$v = v; else p[0] = v; }
  get allvisfrac$(): Arr<number> { return (this.allvisfrac$p ??= fieldBox(this.allvisfrac$v, "f64")); }
  eclass_indexes: Bitmapset = null;
  /** if subquery */
  subroot: PlannerInfo = null;
  /** if subquery */
  subplan_params: List = null;
  rel_parallel_workers: number = 0;
  amflags: number = 0;
  serverid: Oid = 0;
  userid: Oid = 0;
  useridiscurrent: boolean = false;
  fdwroutine: FdwRoutine = null;
  fdw_private: any = null;
  unique_for_rels: List = null;
  non_unique_for_rels: List = null;
  unique_rel: RelOptInfo = null;
  unique_pathkeys: List = null;
  unique_groupclause: List = null;
  baserestrictinfo: List = null;
  baserestrictcost: QualCost = new QualCost();
  baserestrict_min_security: Index = 0;
  joininfo: List = null;
  has_eclass_joins: boolean = false;
  consider_partitionwise_join: boolean = false;
  agg_info: RelAggInfo = null;
  grouped_rel: RelOptInfo = null;
  parent: RelOptInfo = null;
  top_parent: RelOptInfo = null;
  top_parent_relids: Bitmapset = null;
  part_scheme: PartitionSchemeData = null;
  nparts: number = 0;
  boundinfo: PartitionBoundInfoData = null;
  partbounds_merged: boolean = false;
  partition_qual: List = null;
  part_rels: Arr<RelOptInfo> = null;
  live_parts: Bitmapset = null;
  all_partrels: Bitmapset = null;
  partexprs: Arr<List> = null;
  nullable_partexprs: Arr<List> = null;
  extension_state: Arr<any> = null;
  extension_state_allocated: number = 0;
  $copy(s: any): void { this.type = s.type; this.reloptkind = s.reloptkind; this.relids = s.relids; this.rows = s.rows; this.consider_startup = s.consider_startup; this.consider_param_startup = s.consider_param_startup; this.consider_parallel = s.consider_parallel; this.pgs_mask = s.pgs_mask; this.reltarget = s.reltarget; this.pathlist = s.pathlist; this.ppilist = s.ppilist; this.partial_pathlist = s.partial_pathlist; this.cheapest_startup_path = s.cheapest_startup_path; this.cheapest_total_path = s.cheapest_total_path; this.cheapest_parameterized_paths = s.cheapest_parameterized_paths; this.direct_lateral_relids = s.direct_lateral_relids; this.lateral_relids = s.lateral_relids; this.relid = s.relid; this.reltablespace = s.reltablespace; this.rtekind = s.rtekind; this.min_attr = s.min_attr; this.max_attr = s.max_attr; this.attr_needed = s.attr_needed; this.attr_widths = s.attr_widths; this.notnullattnums = s.notnullattnums; this.nulling_relids = s.nulling_relids; this.lateral_vars = s.lateral_vars; this.lateral_referencers = s.lateral_referencers; this.indexlist = s.indexlist; this.statlist = s.statlist; this.pages = s.pages; this.tuples = s.tuples; this.allvisfrac = s.allvisfrac; this.eclass_indexes = s.eclass_indexes; this.subroot = s.subroot; this.subplan_params = s.subplan_params; this.rel_parallel_workers = s.rel_parallel_workers; this.amflags = s.amflags; this.serverid = s.serverid; this.userid = s.userid; this.useridiscurrent = s.useridiscurrent; this.fdwroutine = s.fdwroutine; this.fdw_private = s.fdw_private; this.unique_for_rels = s.unique_for_rels; this.non_unique_for_rels = s.non_unique_for_rels; this.unique_rel = s.unique_rel; this.unique_pathkeys = s.unique_pathkeys; this.unique_groupclause = s.unique_groupclause; this.baserestrictinfo = s.baserestrictinfo; this.baserestrictcost.$set(s.baserestrictcost); this.baserestrict_min_security = s.baserestrict_min_security; this.joininfo = s.joininfo; this.has_eclass_joins = s.has_eclass_joins; this.consider_partitionwise_join = s.consider_partitionwise_join; this.agg_info = s.agg_info; this.grouped_rel = s.grouped_rel; this.parent = s.parent; this.top_parent = s.top_parent; this.top_parent_relids = s.top_parent_relids; this.part_scheme = s.part_scheme; this.nparts = s.nparts; this.boundinfo = s.boundinfo; this.partbounds_merged = s.partbounds_merged; this.partition_qual = s.partition_qual; this.part_rels = s.part_rels; this.live_parts = s.live_parts; this.all_partrels = s.all_partrels; this.partexprs = s.partexprs; this.nullable_partexprs = s.nullable_partexprs; this.extension_state = s.extension_state; this.extension_state_allocated = s.extension_state_allocated; }
  $clear(): void { this.type = 0; this.reloptkind = 0; this.relids = null; this.rows = 0; this.consider_startup = false; this.consider_param_startup = false; this.consider_parallel = false; this.pgs_mask = 0n; this.reltarget = null; this.pathlist = null; this.ppilist = null; this.partial_pathlist = null; this.cheapest_startup_path = null; this.cheapest_total_path = null; this.cheapest_parameterized_paths = null; this.direct_lateral_relids = null; this.lateral_relids = null; this.relid = 0; this.reltablespace = 0; this.rtekind = 0; this.min_attr = 0; this.max_attr = 0; this.attr_needed = null; this.attr_widths = null; this.notnullattnums = null; this.nulling_relids = null; this.lateral_vars = null; this.lateral_referencers = null; this.indexlist = null; this.statlist = null; this.pages = 0; this.tuples = 0; this.allvisfrac = 0; this.eclass_indexes = null; this.subroot = null; this.subplan_params = null; this.rel_parallel_workers = 0; this.amflags = 0; this.serverid = 0; this.userid = 0; this.useridiscurrent = false; this.fdwroutine = null; this.fdw_private = null; this.unique_for_rels = null; this.non_unique_for_rels = null; this.unique_rel = null; this.unique_pathkeys = null; this.unique_groupclause = null; this.baserestrictinfo = null; this.baserestrictcost.$zero(); this.baserestrict_min_security = 0; this.joininfo = null; this.has_eclass_joins = false; this.consider_partitionwise_join = false; this.agg_info = null; this.grouped_rel = null; this.parent = null; this.top_parent = null; this.top_parent_relids = null; this.part_scheme = null; this.nparts = 0; this.boundinfo = null; this.partbounds_merged = false; this.partition_qual = null; this.part_rels = null; this.live_parts = null; this.all_partrels = null; this.partexprs = null; this.nullable_partexprs = null; this.extension_state = null; this.extension_state_allocated = 0; }
  static at(p: RelOptInfo, i: number): RelOptInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 504;
  static $layout: Layout = [["type", 0, "e32", 0], ["reloptkind", 4, "e32", 0], ["relids", 8, "ptr", 0], ["rows", 16, "f64", 0], ["consider_startup", 24, "bool", 0], ["consider_param_startup", 25, "bool", 0], ["consider_parallel", 26, "bool", 0], ["pgs_mask", 32, "u64", 0], ["reltarget", 40, "ptr", 0], ["pathlist", 48, "ptr", 0], ["ppilist", 56, "ptr", 0], ["partial_pathlist", 64, "ptr", 0], ["cheapest_startup_path", 72, "ptr", 0], ["cheapest_total_path", 80, "ptr", 0], ["cheapest_parameterized_paths", 88, "ptr", 0], ["direct_lateral_relids", 96, "ptr", 0], ["lateral_relids", 104, "ptr", 0], ["relid", 112, "u32", 0], ["reltablespace", 116, "u32", 0], ["rtekind", 120, "e32", 0], ["min_attr", 124, "i16", 0], ["max_attr", 126, "i16", 0], ["attr_needed", 128, "ptr", 0], ["attr_widths", 136, "ptr", 0], ["notnullattnums", 144, "ptr", 0], ["nulling_relids", 152, "ptr", 0], ["lateral_vars", 160, "ptr", 0], ["lateral_referencers", 168, "ptr", 0], ["indexlist", 176, "ptr", 0], ["statlist", 184, "ptr", 0], ["pages", 192, "u32", 0], ["tuples", 200, "f64", 0], ["allvisfrac", 208, "f64", 0], ["eclass_indexes", 216, "ptr", 0], ["subroot", 224, "ptr", 0], ["subplan_params", 232, "ptr", 0], ["rel_parallel_workers", 240, "i32", 0], ["amflags", 244, "u32", 0], ["serverid", 248, "u32", 0], ["userid", 252, "u32", 0], ["useridiscurrent", 256, "bool", 0], ["fdwroutine", 264, "ptr", 0], ["fdw_private", 272, "ptr", 0], ["unique_for_rels", 280, "ptr", 0], ["non_unique_for_rels", 288, "ptr", 0], ["unique_rel", 296, "ptr", 0], ["unique_pathkeys", 304, "ptr", 0], ["unique_groupclause", 312, "ptr", 0], ["baserestrictinfo", 320, "ptr", 0], ["baserestrictcost", 328, "obj", 0, () => QualCost], ["baserestrict_min_security", 344, "u32", 0], ["joininfo", 352, "ptr", 0], ["has_eclass_joins", 360, "bool", 0], ["consider_partitionwise_join", 361, "bool", 0], ["agg_info", 368, "ptr", 0], ["grouped_rel", 376, "ptr", 0], ["parent", 384, "ptr", 0], ["top_parent", 392, "ptr", 0], ["top_parent_relids", 400, "ptr", 0], ["part_scheme", 408, "ptr", 0], ["nparts", 416, "i32", 0], ["boundinfo", 424, "ptr", 0], ["partbounds_merged", 432, "bool", 0], ["partition_qual", 440, "ptr", 0], ["part_rels", 448, "ptr", 0], ["live_parts", 456, "ptr", 0], ["all_partrels", 464, "ptr", 0], ["partexprs", 472, "ptr", 0], ["nullable_partexprs", 480, "ptr", 0], ["extension_state", 488, "ptr", 0], ["extension_state_allocated", 496, "i32", 0]];
}

/**
 * RelAggInfo
 *   Information needed to create paths for a grouped relation.
 *
 * "target" is the default result targetlist for Paths scanning this grouped
 * relation; list of Vars/Exprs, cost, width.
 *
 * "agg_input" is the output tlist for the paths that provide input to the
 * grouped paths.  One difference from the reltarget of the non-grouped
 * relation is that agg_input has its sortgrouprefs[] initialized.
 *
 * "group_clauses" and "group_exprs" are lists of SortGroupClauses and the
 * corresponding grouping expressions.
 *
 * "apply_agg_at" tracks the set of relids at which partial aggregation is
 * applied in the paths of this grouped relation.
 *
 * "grouped_rows" is the estimated number of result tuples of the grouped
 * relation.
 *
 * "agg_useful" is a flag to indicate whether the grouped paths are considered
 * useful.  It is set true if the average partial group size is no less than
 * min_eager_agg_group_size, suggesting a significant row count reduction.
 */
export class RelAggInfo extends Struct {
  type: NodeTag = 0;
  target: PathTarget = null;
  agg_input: PathTarget = null;
  group_clauses: List = null;
  group_exprs: List = null;
  apply_agg_at: Bitmapset = null;
  grouped_rows: Cardinality = 0;
  agg_useful: boolean = false;
  $copy(s: any): void { this.type = s.type; this.target = s.target; this.agg_input = s.agg_input; this.group_clauses = s.group_clauses; this.group_exprs = s.group_exprs; this.apply_agg_at = s.apply_agg_at; this.grouped_rows = s.grouped_rows; this.agg_useful = s.agg_useful; }
  $clear(): void { this.type = 0; this.target = null; this.agg_input = null; this.group_clauses = null; this.group_exprs = null; this.apply_agg_at = null; this.grouped_rows = 0; this.agg_useful = false; }
  static at(p: RelAggInfo, i: number): RelAggInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["type", 0, "e32", 0], ["target", 8, "ptr", 0], ["agg_input", 16, "ptr", 0], ["group_clauses", 24, "ptr", 0], ["group_exprs", 32, "ptr", 0], ["apply_agg_at", 40, "ptr", 0], ["grouped_rows", 48, "f64", 0], ["agg_useful", 56, "bool", 0]];
}

export class IndexOptInfo extends Struct {
  type: NodeTag = 0;
  indexoid: Oid = 0;
  reltablespace: Oid = 0;
  rel: RelOptInfo = null;
  pages$v: BlockNumber = 0;
  pages$p: Arr<BlockNumber> = null;
  get pages(): BlockNumber { const p = this.pages$p; return p === null ? this.pages$v : p[0]; }
  set pages(v: BlockNumber) { const p = this.pages$p; if (p === null) this.pages$v = v; else p[0] = v; }
  get pages$(): Arr<BlockNumber> { return (this.pages$p ??= fieldBox(this.pages$v, "u32")); }
  tuples$v: Cardinality = 0;
  tuples$p: Arr<Cardinality> = null;
  get tuples(): Cardinality { const p = this.tuples$p; return p === null ? this.tuples$v : p[0]; }
  set tuples(v: Cardinality) { const p = this.tuples$p; if (p === null) this.tuples$v = v; else p[0] = v; }
  get tuples$(): Arr<Cardinality> { return (this.tuples$p ??= fieldBox(this.tuples$v, "f64")); }
  tree_height: number = 0;
  ncolumns: number = 0;
  nkeycolumns: number = 0;
  indexkeys: Arr<number> = null;
  indexcollations: Arr<Oid> = null;
  opfamily: Arr<Oid> = null;
  opcintype: Arr<Oid> = null;
  sortopfamily: Arr<Oid> = null;
  reverse_sort: Arr<boolean> = null;
  nulls_first: Arr<boolean> = null;
  opclassoptions: Arr<Ptr> = null;
  canreturn: Arr<boolean> = null;
  relam: Oid = 0;
  indexprs: List = null;
  indpred: List = null;
  indextlist: List = null;
  indrestrictinfo: List = null;
  predOK: boolean = false;
  unique: boolean = false;
  nullsnotdistinct: boolean = false;
  immediate: boolean = false;
  disabled: boolean = false;
  hypothetical: boolean = false;
  amcanorderbyop: boolean = false;
  amoptionalkey: boolean = false;
  amsearcharray: boolean = false;
  amsearchnulls: boolean = false;
  amhasgettuple: boolean = false;
  amhasgetbitmap: boolean = false;
  amcanparallel: boolean = false;
  amcanmarkpos: boolean = false;
  amcostestimate: (a0: PlannerInfo, a1: IndexPath, a2: number, a3: Arr<Cost>, a4: Arr<Cost>, a5: Arr<Selectivity>, a6: Arr<number>, a7: Arr<number>) => void = null;
  $copy(s: any): void { this.type = s.type; this.indexoid = s.indexoid; this.reltablespace = s.reltablespace; this.rel = s.rel; this.pages = s.pages; this.tuples = s.tuples; this.tree_height = s.tree_height; this.ncolumns = s.ncolumns; this.nkeycolumns = s.nkeycolumns; this.indexkeys = s.indexkeys; this.indexcollations = s.indexcollations; this.opfamily = s.opfamily; this.opcintype = s.opcintype; this.sortopfamily = s.sortopfamily; this.reverse_sort = s.reverse_sort; this.nulls_first = s.nulls_first; this.opclassoptions = s.opclassoptions; this.canreturn = s.canreturn; this.relam = s.relam; this.indexprs = s.indexprs; this.indpred = s.indpred; this.indextlist = s.indextlist; this.indrestrictinfo = s.indrestrictinfo; this.predOK = s.predOK; this.unique = s.unique; this.nullsnotdistinct = s.nullsnotdistinct; this.immediate = s.immediate; this.disabled = s.disabled; this.hypothetical = s.hypothetical; this.amcanorderbyop = s.amcanorderbyop; this.amoptionalkey = s.amoptionalkey; this.amsearcharray = s.amsearcharray; this.amsearchnulls = s.amsearchnulls; this.amhasgettuple = s.amhasgettuple; this.amhasgetbitmap = s.amhasgetbitmap; this.amcanparallel = s.amcanparallel; this.amcanmarkpos = s.amcanmarkpos; this.amcostestimate = s.amcostestimate; }
  $clear(): void { this.type = 0; this.indexoid = 0; this.reltablespace = 0; this.rel = null; this.pages = 0; this.tuples = 0; this.tree_height = 0; this.ncolumns = 0; this.nkeycolumns = 0; this.indexkeys = null; this.indexcollations = null; this.opfamily = null; this.opcintype = null; this.sortopfamily = null; this.reverse_sort = null; this.nulls_first = null; this.opclassoptions = null; this.canreturn = null; this.relam = 0; this.indexprs = null; this.indpred = null; this.indextlist = null; this.indrestrictinfo = null; this.predOK = false; this.unique = false; this.nullsnotdistinct = false; this.immediate = false; this.disabled = false; this.hypothetical = false; this.amcanorderbyop = false; this.amoptionalkey = false; this.amsearcharray = false; this.amsearchnulls = false; this.amhasgettuple = false; this.amhasgetbitmap = false; this.amcanparallel = false; this.amcanmarkpos = false; this.amcostestimate = null; }
  static at(p: IndexOptInfo, i: number): IndexOptInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 192;
  static $layout: Layout = [["type", 0, "e32", 0], ["indexoid", 4, "u32", 0], ["reltablespace", 8, "u32", 0], ["rel", 16, "ptr", 0], ["pages", 24, "u32", 0], ["tuples", 32, "f64", 0], ["tree_height", 40, "i32", 0], ["ncolumns", 44, "i32", 0], ["nkeycolumns", 48, "i32", 0], ["indexkeys", 56, "ptr", 0], ["indexcollations", 64, "ptr", 0], ["opfamily", 72, "ptr", 0], ["opcintype", 80, "ptr", 0], ["sortopfamily", 88, "ptr", 0], ["reverse_sort", 96, "ptr", 0], ["nulls_first", 104, "ptr", 0], ["opclassoptions", 112, "ptr", 0], ["canreturn", 120, "ptr", 0], ["relam", 128, "u32", 0], ["indexprs", 136, "ptr", 0], ["indpred", 144, "ptr", 0], ["indextlist", 152, "ptr", 0], ["indrestrictinfo", 160, "ptr", 0], ["predOK", 168, "bool", 0], ["unique", 169, "bool", 0], ["nullsnotdistinct", 170, "bool", 0], ["immediate", 171, "bool", 0], ["disabled", 172, "bool", 0], ["hypothetical", 173, "bool", 0], ["amcanorderbyop", 174, "bool", 0], ["amoptionalkey", 175, "bool", 0], ["amsearcharray", 176, "bool", 0], ["amsearchnulls", 177, "bool", 0], ["amhasgettuple", 178, "bool", 0], ["amhasgetbitmap", 179, "bool", 0], ["amcanparallel", 180, "bool", 0], ["amcanmarkpos", 181, "bool", 0], ["amcostestimate", 184, "ptr", 0]];
}

/**
 * ForeignKeyOptInfo
 *   Per-foreign-key information for planning/optimization
 *
 * The per-FK-column arrays can be fixed-size because we allow at most
 * INDEX_MAX_KEYS columns in a foreign key constraint.  Each array has
 * nkeys valid entries.
 */
export class ForeignKeyOptInfo extends Struct {
  type: NodeTag = 0;
  con_relid: Index = 0;
  ref_relid: Index = 0;
  nkeys: number = 0;
  conkey: Arr<AttrNumber> = new Int16Array(32);
  confkey: Arr<AttrNumber> = new Int16Array(32);
  conpfeqop: Arr<Oid> = numbers(Uint32Array, 32);
  nmatched_ec: number = 0;
  nconst_ec: number = 0;
  nmatched_rcols: number = 0;
  nmatched_ri: number = 0;
  eclass: Arr<EquivalenceClass> = newArray(32, null);
  fk_eclass_member: Arr<EquivalenceMember> = newArray(32, null);
  rinfos: Arr<List> = newArray(32, null);
  $copy(s: any): void { this.type = s.type; this.con_relid = s.con_relid; this.ref_relid = s.ref_relid; this.nkeys = s.nkeys; setArr(this.conkey, s.conkey, 32); setArr(this.confkey, s.confkey, 32); setArr(this.conpfeqop, s.conpfeqop, 32); this.nmatched_ec = s.nmatched_ec; this.nconst_ec = s.nconst_ec; this.nmatched_rcols = s.nmatched_rcols; this.nmatched_ri = s.nmatched_ri; setArr(this.eclass, s.eclass, 32); setArr(this.fk_eclass_member, s.fk_eclass_member, 32); setArr(this.rinfos, s.rinfos, 32); }
  $clear(): void { this.type = 0; this.con_relid = 0; this.ref_relid = 0; this.nkeys = 0; zeroArr(this.conkey, "i16", 32, null); zeroArr(this.confkey, "i16", 32, null); zeroArr(this.conpfeqop, "u32", 32, null); this.nmatched_ec = 0; this.nconst_ec = 0; this.nmatched_rcols = 0; this.nmatched_ri = 0; zeroArr(this.eclass, "ptr", 32, null); zeroArr(this.fk_eclass_member, "ptr", 32, null); zeroArr(this.rinfos, "ptr", 32, null); }
  static at(p: ForeignKeyOptInfo, i: number): ForeignKeyOptInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1056;
  static $layout: Layout = [["type", 0, "e32", 0], ["con_relid", 4, "u32", 0], ["ref_relid", 8, "u32", 0], ["nkeys", 12, "i32", 0], ["conkey", 16, "i16[]", 32], ["confkey", 80, "i16[]", 32], ["conpfeqop", 144, "u32[]", 32], ["nmatched_ec", 272, "i32", 0], ["nconst_ec", 276, "i32", 0], ["nmatched_rcols", 280, "i32", 0], ["nmatched_ri", 284, "i32", 0], ["eclass", 288, "ptr[]", 32], ["fk_eclass_member", 544, "ptr[]", 32], ["rinfos", 800, "ptr[]", 32]];
}

/**
 * StatisticExtInfo
 *   Information about extended statistics for planning/optimization
 *
 * Each pg_statistic_ext row is represented by one or more nodes of this
 * type, or even zero if ANALYZE has not computed them.
 */
export class StatisticExtInfo extends Struct {
  type: NodeTag = 0;
  statOid: Oid = 0;
  inherit: boolean = false;
  rel: RelOptInfo = null;
  kind: number = 0;
  keys: Bitmapset = null;
  exprs: List = null;
  $copy(s: any): void { this.type = s.type; this.statOid = s.statOid; this.inherit = s.inherit; this.rel = s.rel; this.kind = s.kind; this.keys = s.keys; this.exprs = s.exprs; }
  $clear(): void { this.type = 0; this.statOid = 0; this.inherit = false; this.rel = null; this.kind = 0; this.keys = null; this.exprs = null; }
  static at(p: StatisticExtInfo, i: number): StatisticExtInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["statOid", 4, "u32", 0], ["inherit", 8, "bool", 0], ["rel", 16, "ptr", 0], ["kind", 24, "i8", 0], ["keys", 32, "ptr", 0], ["exprs", 40, "ptr", 0]];
}

/**
 * JoinDomains
 *
 * A "join domain" defines the scope of applicability of deductions made via
 * the EquivalenceClass mechanism.  Roughly speaking, a join domain is a set
 * of base+OJ relations that are inner-joined together.  More precisely, it is
 * the set of relations at which equalities deduced from an EquivalenceClass
 * can be enforced or should be expected to hold.  The topmost JoinDomain
 * covers the whole query (so its jd_relids should equal all_query_rels).
 * An outer join creates a new JoinDomain that includes all base+OJ relids
 * within its nullable side, but (by convention) not the OJ's own relid.
 * A FULL join creates two new JoinDomains, one for each side.
 *
 * Notice that a rel that is below outer join(s) will thus appear to belong
 * to multiple join domains.  However, any of its Vars that appear in
 * EquivalenceClasses belonging to higher join domains will have nullingrel
 * bits preventing them from being evaluated at the rel's scan level, so that
 * we will not be able to derive enforceable-at-the-rel-scan-level clauses
 * from such ECs.  We define the join domain relid sets this way so that
 * domains can be said to be "higher" or "lower" when one domain relid set
 * includes another.
 *
 * The JoinDomains for a query are computed in deconstruct_jointree.
 * We do not copy JoinDomain structs once made, so they can be compared
 * for equality by simple pointer equality.
 */
export class JoinDomain extends Struct {
  type: NodeTag = 0;
  /** all relids contained within the domain */
  jd_relids: Bitmapset = null;
  $copy(s: any): void { this.type = s.type; this.jd_relids = s.jd_relids; }
  $clear(): void { this.type = 0; this.jd_relids = null; }
  static at(p: JoinDomain, i: number): JoinDomain { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["jd_relids", 8, "ptr", 0]];
}

/**
 * EquivalenceClasses
 *
 * Whenever we identify a mergejoinable equality clause A = B that is
 * not an outer-join clause, we create an EquivalenceClass containing
 * the expressions A and B to record this knowledge.  If we later find another
 * equivalence B = C, we add C to the existing EquivalenceClass; this may
 * require merging two existing EquivalenceClasses.  At the end of the qual
 * distribution process, we have sets of values that are known all transitively
 * equal to each other, where "equal" is according to the rules of the btree
 * operator family(s) shown in ec_opfamilies, as well as the collation shown
 * by ec_collation.  (We restrict an EC to contain only equalities whose
 * operators belong to the same set of opfamilies.  This could probably be
 * relaxed, but for now it's not worth the trouble, since nearly all equality
 * operators belong to only one btree opclass anyway.  Similarly, we suppose
 * that all or none of the input datatypes are collatable, so that a single
 * collation value is sufficient.)
 *
 * Strictly speaking, deductions from an EquivalenceClass hold only within
 * a "join domain", that is a set of relations that are innerjoined together
 * (see JoinDomain above).  For the most part we don't need to account for
 * this explicitly, because equality clauses from different join domains
 * will contain Vars that are not equal() because they have different
 * nullingrel sets, and thus we will never falsely merge ECs from different
 * join domains.  But Var-free (pseudoconstant) expressions lack that safety
 * feature.  We handle that by marking "const" EC members with the JoinDomain
 * of the clause they came from; two nominally-equal const members will be
 * considered different if they came from different JoinDomains.  This ensures
 * no false EquivalenceClass merges will occur.
 *
 * We also use EquivalenceClasses as the base structure for PathKeys, letting
 * us represent knowledge about different sort orderings being equivalent.
 * Since every PathKey must reference an EquivalenceClass, we will end up
 * with single-member EquivalenceClasses whenever a sort key expression has
 * not been equivalenced to anything else.  It is also possible that such an
 * EquivalenceClass will contain a volatile expression ("ORDER BY random()"),
 * which is a case that can't arise otherwise since clauses containing
 * volatile functions are never considered mergejoinable.  We mark such
 * EquivalenceClasses specially to prevent them from being merged with
 * ordinary EquivalenceClasses.  Also, for volatile expressions we have
 * to be careful to match the EquivalenceClass to the correct targetlist
 * entry: consider SELECT random() AS a, random() AS b ... ORDER BY b,a.
 * So we record the SortGroupRef of the originating sort clause.
 *
 * Derived equality clauses are stored in ec_derives_list. For small queries,
 * this list is scanned directly during lookup. For larger queries -- e.g.,
 * with many partitions or joins -- a hash table (ec_derives_hash) is built
 * when the list grows beyond a threshold, for faster lookup. When present,
 * the hash table contains the same RestrictInfos and is maintained alongside
 * the list. We retain the list even when the hash is used to simplify
 * serialization (e.g., in _outEquivalenceClass()) and support
 * EquivalenceClass merging.
 *
 * In contrast, ec_sources holds equality clauses that appear directly in the
 * query. These are typically few and do not require a hash table for lookup.
 *
 * 'ec_members' is a List of all !em_is_child EquivalenceMembers in the class.
 * EquivalenceMembers for any RELOPT_OTHER_MEMBER_REL and RELOPT_OTHER_JOINREL
 * relations are stored in the 'ec_childmembers' array in the index
 * corresponding to the relid, or first component relid in the case of
 * RELOPT_OTHER_JOINRELs.  'ec_childmembers' is NULL if the class has no child
 * EquivalenceMembers.
 *
 * For code wishing to look at EquivalenceMembers, if only parent-level
 * members are needed, then a simple foreach loop over ec_members is
 * sufficient.  When child members are also required, it is best to use the
 * functionality provided by EquivalenceMemberIterator.  This visits all
 * parent members and only the relevant child members.  The reason for this
 * is that large numbers of child EquivalenceMembers can exist in queries to
 * partitioned tables with many partitions.  The functionality provided by
 * EquivalenceMemberIterator allows efficient access to EquivalenceMembers
 * which belong to specific child relids.  See the header comments for
 * EquivalenceMemberIterator below for further details.
 *
 * NB: if ec_merged isn't NULL, this class has been merged into another, and
 * should be ignored in favor of using the pointed-to class.
 *
 * NB: EquivalenceClasses are never copied after creation.  Therefore,
 * copyObject() copies pointers to them as pointers, and equal() compares
 * pointers to EquivalenceClasses via pointer equality.  This is implemented
 * by putting copy_as_scalar and equal_as_scalar attributes on fields that
 * are pointers to EquivalenceClasses.  The same goes for EquivalenceMembers.
 */
export class EquivalenceClass extends Struct {
  type: NodeTag = 0;
  /** btree operator family OIDs */
  ec_opfamilies: List = null;
  /** collation, if datatypes are collatable */
  ec_collation: Oid = 0;
  /** # elements in ec_childmembers */
  ec_childmembers_size: number = 0;
  /** list of EquivalenceMembers */
  ec_members: List = null;
  /** array of Lists of child members */
  ec_childmembers: Arr<List> = null;
  /** list of generating RestrictInfos */
  ec_sources: List = null;
  /** list of derived RestrictInfos */
  ec_derives_list: List = null;
  ec_derives_hash: derives_hash = null;
  ec_relids: Bitmapset = null;
  /** any pseudoconstants in ec_members? */
  ec_has_const: boolean = false;
  /** the (sole) member is a volatile expr */
  ec_has_volatile: boolean = false;
  /** failed to generate needed clauses? */
  ec_broken: boolean = false;
  /** originating sortclause label, or 0 */
  ec_sortref: Index = 0;
  /** minimum security_level in ec_sources */
  ec_min_security: Index = 0;
  /** maximum security_level in ec_sources */
  ec_max_security: Index = 0;
  /** set if merged into another EC */
  ec_merged: EquivalenceClass = null;
  $copy(s: any): void { this.type = s.type; this.ec_opfamilies = s.ec_opfamilies; this.ec_collation = s.ec_collation; this.ec_childmembers_size = s.ec_childmembers_size; this.ec_members = s.ec_members; this.ec_childmembers = s.ec_childmembers; this.ec_sources = s.ec_sources; this.ec_derives_list = s.ec_derives_list; this.ec_derives_hash = s.ec_derives_hash; this.ec_relids = s.ec_relids; this.ec_has_const = s.ec_has_const; this.ec_has_volatile = s.ec_has_volatile; this.ec_broken = s.ec_broken; this.ec_sortref = s.ec_sortref; this.ec_min_security = s.ec_min_security; this.ec_max_security = s.ec_max_security; this.ec_merged = s.ec_merged; }
  $clear(): void { this.type = 0; this.ec_opfamilies = null; this.ec_collation = 0; this.ec_childmembers_size = 0; this.ec_members = null; this.ec_childmembers = null; this.ec_sources = null; this.ec_derives_list = null; this.ec_derives_hash = null; this.ec_relids = null; this.ec_has_const = false; this.ec_has_volatile = false; this.ec_broken = false; this.ec_sortref = 0; this.ec_min_security = 0; this.ec_max_security = 0; this.ec_merged = null; }
  static at(p: EquivalenceClass, i: number): EquivalenceClass { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["type", 0, "e32", 0], ["ec_opfamilies", 8, "ptr", 0], ["ec_collation", 16, "u32", 0], ["ec_childmembers_size", 20, "i32", 0], ["ec_members", 24, "ptr", 0], ["ec_childmembers", 32, "ptr", 0], ["ec_sources", 40, "ptr", 0], ["ec_derives_list", 48, "ptr", 0], ["ec_derives_hash", 56, "ptr", 0], ["ec_relids", 64, "ptr", 0], ["ec_has_const", 72, "bool", 0], ["ec_has_volatile", 73, "bool", 0], ["ec_broken", 74, "bool", 0], ["ec_sortref", 76, "u32", 0], ["ec_min_security", 80, "u32", 0], ["ec_max_security", 84, "u32", 0], ["ec_merged", 88, "ptr", 0]];
}

/**
 * EquivalenceMember - one member expression of an EquivalenceClass
 *
 * em_is_child signifies that this element was built by transposing a member
 * for an appendrel parent relation to represent the corresponding expression
 * for an appendrel child.  These members are used for determining the
 * pathkeys of scans on the child relation and for explicitly sorting the
 * child when necessary to build a MergeAppend path for the whole appendrel
 * tree.  An em_is_child member has no impact on the properties of the EC as a
 * whole; in particular the EC's ec_relids field does NOT include the child
 * relation.  em_is_child members aren't stored in the ec_members List of the
 * EC and instead they're stored and indexed by the relids of the child
 * relation they represent in ec_childmembers.  An em_is_child member
 * should never be marked em_is_const nor cause ec_has_const or
 * ec_has_volatile to be set, either.  Thus, em_is_child members are not
 * really full-fledged members of the EC, but just reflections or
 * doppelgangers of real members.  Most operations on EquivalenceClasses
 * should ignore em_is_child members by only inspecting members in the
 * ec_members list.  Callers that require inspecting child members should do
 * so using an EquivalenceMemberIterator and should test em_relids to make
 * sure they only consider relevant members.
 *
 * em_datatype is usually the same as exprType(em_expr), but can be
 * different when dealing with a binary-compatible opfamily; in particular
 * anyarray_ops would never work without this.  Use em_datatype when
 * looking up a specific btree operator to work with this expression.
 */
export class EquivalenceMember extends Struct {
  type: NodeTag = 0;
  /** the expression represented */
  em_expr: Expr = null;
  /** all relids appearing in em_expr */
  em_relids: Bitmapset = null;
  /** expression is pseudoconstant? */
  em_is_const: boolean = false;
  /** derived version for a child relation? */
  em_is_child: boolean = false;
  /** the "nominal type" used by the opfamily */
  em_datatype: Oid = 0;
  /** join domain containing the source clause */
  em_jdomain: JoinDomain = null;
  em_parent: EquivalenceMember = null;
  $copy(s: any): void { this.type = s.type; this.em_expr = s.em_expr; this.em_relids = s.em_relids; this.em_is_const = s.em_is_const; this.em_is_child = s.em_is_child; this.em_datatype = s.em_datatype; this.em_jdomain = s.em_jdomain; this.em_parent = s.em_parent; }
  $clear(): void { this.type = 0; this.em_expr = null; this.em_relids = null; this.em_is_const = false; this.em_is_child = false; this.em_datatype = 0; this.em_jdomain = null; this.em_parent = null; }
  static at(p: EquivalenceMember, i: number): EquivalenceMember { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["em_expr", 8, "ptr", 0], ["em_relids", 16, "ptr", 0], ["em_is_const", 24, "bool", 0], ["em_is_child", 25, "bool", 0], ["em_datatype", 28, "u32", 0], ["em_jdomain", 32, "ptr", 0], ["em_parent", 40, "ptr", 0]];
}

/**
 * EquivalenceMemberIterator
 *
 * EquivalenceMemberIterator allows efficient access to sets of
 * EquivalenceMembers for callers which require access to child members.
 * Because partitioning workloads can result in large numbers of child
 * members, the child members are not stored in the EquivalenceClass's
 * ec_members List.  Instead, these are stored in the EquivalenceClass's
 * ec_childmembers array of Lists.  The functionality provided by
 * EquivalenceMemberIterator aims to provide efficient access to parent
 * members and child members belonging to specific child relids.
 *
 * Currently, there is only one way to initialize and iterate over an
 * EquivalenceMemberIterator and that is via the setup_eclass_member_iterator
 * and eclass_member_iterator_next functions.  The iterator object is
 * generally a local variable which is passed by address to
 * setup_eclass_member_iterator.  The calling function defines which
 * EquivalenceClass the iterator should be looking at and which child
 * relids to also return members for.  child_relids can be passed as NULL, but
 * the caller may as well just perform a foreach loop over ec_members as only
 * parent-level members will be returned in that case.
 *
 * When calling the next function on an EquivalenceMemberIterator, all
 * parent-level EquivalenceMembers are returned first, followed by all child
 * members for the specified 'child_relids' for all child members which were
 * indexed by any of the specified 'child_relids' in add_child_eq_member().
 *
 * Code using the iterator method of finding EquivalenceMembers will generally
 * always want to ensure the returned member matches their search criteria
 * rather than relying on the filtering to be done for them as all parent
 * members are returned and for members belonging to RELOPT_OTHER_JOINREL
 * rels, the member's em_relids may be a superset of the specified
 * 'child_relids', which might not be what the caller wants.
 *
 * The most common way to use this iterator is as follows:
 * EquivalenceMemberIterator    it;
 * EquivalenceMember         *em;
 *
 * setup_eclass_member_iterator(&it, ec, child_relids);
 * while ((em = eclass_member_iterator_next(&it)) != NULL)
 * {
 *   ...
 * }
 * It is not valid to call eclass_member_iterator_next() after it has returned
 * NULL for any given EquivalenceMemberIterator.  Individual fields within
 * the EquivalenceMemberIterator struct must not be accessed by callers.
 */
export class EquivalenceMemberIterator extends Struct {
  /** The EquivalenceClass to iterate over */
  ec: EquivalenceClass = null;
  current_relid: number = 0;
  child_relids: Bitmapset = null;
  /** Next cell to return within current_list */
  current_cell: ListCell = null;
  /** Current list of members being returned */
  current_list: List = null;
  $copy(s: any): void { this.ec = s.ec; this.current_relid = s.current_relid; this.child_relids = s.child_relids; this.current_cell = s.current_cell; this.current_list = s.current_list; }
  $clear(): void { this.ec = null; this.current_relid = 0; this.child_relids = null; this.current_cell = null; this.current_list = null; }
  static at(p: EquivalenceMemberIterator, i: number): EquivalenceMemberIterator { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["ec", 0, "ptr", 0], ["current_relid", 8, "i32", 0], ["child_relids", 16, "ptr", 0], ["current_cell", 24, "ptr", 0], ["current_list", 32, "ptr", 0]];
}

/**
 * PathKeys
 *
 * The sort ordering of a path is represented by a list of PathKey nodes.
 * An empty list implies no known ordering.  Otherwise the first item
 * represents the primary sort key, the second the first secondary sort key,
 * etc.  The value being sorted is represented by linking to an
 * EquivalenceClass containing that value and including pk_opfamily among its
 * ec_opfamilies.  The EquivalenceClass tells which collation to use, too.
 * This is a convenient method because it makes it trivial to detect
 * equivalent and closely-related orderings. (See optimizer/README for more
 * information.)
 *
 * Note: pk_cmptype is either COMPARE_LT (for ASC) or COMPARE_GT (for DESC).
 */
export class PathKey extends Struct {
  type: NodeTag = 0;
  pk_eclass: EquivalenceClass = null;
  /** index opfamily defining the ordering */
  pk_opfamily: Oid = 0;
  /** sort direction (ASC or DESC) */
  pk_cmptype: CompareType = 0;
  /** do NULLs come before normal values? */
  pk_nulls_first: boolean = false;
  $copy(s: any): void { this.type = s.type; this.pk_eclass = s.pk_eclass; this.pk_opfamily = s.pk_opfamily; this.pk_cmptype = s.pk_cmptype; this.pk_nulls_first = s.pk_nulls_first; }
  $clear(): void { this.type = 0; this.pk_eclass = null; this.pk_opfamily = 0; this.pk_cmptype = 0; this.pk_nulls_first = false; }
  static at(p: PathKey, i: number): PathKey { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["pk_eclass", 8, "ptr", 0], ["pk_opfamily", 16, "u32", 0], ["pk_cmptype", 20, "e32", 0], ["pk_nulls_first", 24, "bool", 0]];
}

/**
 * Contains an order of group-by clauses and the corresponding list of
 * pathkeys.
 *
 * The elements of 'clauses' list should have the same order as the head of
 * 'pathkeys' list.  The tleSortGroupRef of the clause should be equal to
 * ec_sortref of the pathkey equivalence class.  If there are redundant
 * clauses with the same tleSortGroupRef, they must be grouped together.
 */
export class GroupByOrdering extends Struct {
  type: NodeTag = 0;
  pathkeys: List = null;
  clauses: List = null;
  $copy(s: any): void { this.type = s.type; this.pathkeys = s.pathkeys; this.clauses = s.clauses; }
  $clear(): void { this.type = 0; this.pathkeys = null; this.clauses = null; }
  static at(p: GroupByOrdering, i: number): GroupByOrdering { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["pathkeys", 8, "ptr", 0], ["clauses", 16, "ptr", 0]];
}

/**
 * PathTarget
 *
 * This struct contains what we need to know during planning about the
 * targetlist (output columns) that a Path will compute.  Each RelOptInfo
 * includes a default PathTarget, which its individual Paths may simply
 * reference.  However, in some cases a Path may compute outputs different
 * from other Paths, and in that case we make a custom PathTarget for it.
 * For example, an indexscan might return index expressions that would
 * otherwise need to be explicitly calculated.  (Note also that "upper"
 * relations generally don't have useful default PathTargets.)
 *
 * exprs contains bare expressions; they do not have TargetEntry nodes on top,
 * though those will appear in finished Plans.
 *
 * sortgrouprefs[] is an array of the same length as exprs, containing the
 * corresponding sort/group refnos, or zeroes for expressions not referenced
 * by sort/group clauses.  If sortgrouprefs is NULL (which it generally is in
 * RelOptInfo.reltarget targets; only upper-level Paths contain this info),
 * we have not identified sort/group columns in this tlist.  This allows us to
 * deal with sort/group refnos when needed with less expense than including
 * TargetEntry nodes in the exprs list.
 */
export class PathTarget extends Struct {
  type: NodeTag = 0;
  exprs: List = null;
  sortgrouprefs: Arr<Index> = null;
  cost: QualCost = new QualCost();
  width: number = 0;
  has_volatile_expr: VolatileFunctionStatus = 0;
  $copy(s: any): void { this.type = s.type; this.exprs = s.exprs; this.sortgrouprefs = s.sortgrouprefs; this.cost.$set(s.cost); this.width = s.width; this.has_volatile_expr = s.has_volatile_expr; }
  $clear(): void { this.type = 0; this.exprs = null; this.sortgrouprefs = null; this.cost.$zero(); this.width = 0; this.has_volatile_expr = 0; }
  static at(p: PathTarget, i: number): PathTarget { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["exprs", 8, "ptr", 0], ["sortgrouprefs", 16, "ptr", 0], ["cost", 24, "obj", 0, () => QualCost], ["width", 40, "i32", 0], ["has_volatile_expr", 44, "e32", 0]];
}

/**
 * ParamPathInfo
 *
 * All parameterized paths for a given relation with given required outer rels
 * link to a single ParamPathInfo, which stores common information such as
 * the estimated rowcount for this parameterization.  We do this partly to
 * avoid recalculations, but mostly to ensure that the estimated rowcount
 * is in fact the same for every such path.
 *
 * ppi_req_outer, which is the lookup key for ParamPathInfo, is currently
 * the only field that is guaranteed to be valid in all cases.
 *
 * ppi_rows is maintained for base rels and join rels, but it's not presently
 * meaningful for append relations nor for wrapper paths.  We copy it into
 * parameterized Paths formed for base and join rels, but append paths and
 * wrapper paths compute their rows estimates independently of it.
 *
 * ppi_clauses is the set of join clauses that could be evaluated at the
 * given relation given the specified outer rels as parameter sources.
 * ppi_clauses is only used in ParamPathInfos for base relation paths;
 * in join cases it's NIL because the set of relevant clauses varies depending
 * on how the join is formed.  The relevant clauses will appear in each
 * parameterized join path's joinrestrictinfo list, instead.  ParamPathInfos
 * for append relations likewise set ppi_clauses to NIL, mainly because
 * there could be a join underneath, rendering the append's clause set just
 * as variable as the join's is.  The exception is that create_append_path
 * uses get_baserel_parampathinfo for an appendrel that is a baserel; its
 * ppi_clauses can then include clauses that no child path enforces, such as
 * one derived from an EquivalenceClass member that also references another
 * rel and so has no child version.
 *
 * ppi_serials is the set of rinfo_serial numbers for quals that are enforced
 * by this path.  As with ppi_clauses, it's only maintained for baserels, and
 * for a baserel appendrel it can likewise claim clauses that are not really
 * enforced.  (We could construct it on-the-fly from ppi_clauses, but it seems
 * better to materialize a copy.)  Use get_param_path_clause_serials() to
 * compute the set of rinfo_serial numbers for a Path that might not be for a
 * baserel.
 */
export class ParamPathInfo extends Struct {
  type: NodeTag = 0;
  /** rels supplying parameters used by path */
  ppi_req_outer: Bitmapset = null;
  /** estimated number of result tuples */
  ppi_rows: Cardinality = 0;
  /** join clauses available from outer rels */
  ppi_clauses: List = null;
  /** set of rinfo_serial for enforced quals */
  ppi_serials: Bitmapset = null;
  $copy(s: any): void { this.type = s.type; this.ppi_req_outer = s.ppi_req_outer; this.ppi_rows = s.ppi_rows; this.ppi_clauses = s.ppi_clauses; this.ppi_serials = s.ppi_serials; }
  $clear(): void { this.type = 0; this.ppi_req_outer = null; this.ppi_rows = 0; this.ppi_clauses = null; this.ppi_serials = null; }
  static at(p: ParamPathInfo, i: number): ParamPathInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["ppi_req_outer", 8, "ptr", 0], ["ppi_rows", 16, "f64", 0], ["ppi_clauses", 24, "ptr", 0], ["ppi_serials", 32, "ptr", 0]];
}

/**
 * Type "Path" is used as-is for sequential-scan paths, as well as some other
 * simple plan types that we don't need any extra information in the path for.
 * For other path types it is the first component of a larger struct.
 *
 * "pathtype" is the NodeTag of the Plan node we could build from this Path.
 * It is partially redundant with the Path's NodeTag, but allows us to use
 * the same Path type for multiple Plan types when there is no need to
 * distinguish the Plan type during path processing.
 *
 * "parent" identifies the relation this Path scans, and "pathtarget"
 * describes the precise set of output columns the Path would compute.
 * In simple cases all Paths for a given rel share the same targetlist,
 * which we represent by having path->pathtarget equal to parent->reltarget.
 *
 * "param_info", if not NULL, links to a ParamPathInfo that identifies outer
 * relation(s) that provide parameter values to each scan of this path.
 * That means this path can only be joined to those rels by means of nestloop
 * joins with this path on the inside.  Also note that a parameterized path
 * is responsible for testing all "movable" joinclauses involving this rel
 * and the specified outer rel(s).
 *
 * "rows" is the same as parent->rows in simple paths, but in parameterized
 * paths it can be less than parent->rows, reflecting the fact that we've
 * filtered by extra join conditions.
 *
 * "pathkeys" is a List of PathKey nodes (see above), describing the sort
 * ordering of the path's output rows.
 *
 * We do not support copying Path trees, mainly because the circular linkages
 * between RelOptInfo and Path nodes can't be handled easily in a simple
 * depth-first traversal.  We also don't have read support at the moment.
 */
export class Path extends Struct {
  type: NodeTag = 0;
  pathtype: NodeTag = 0;
  parent: RelOptInfo = null;
  pathtarget: PathTarget = null;
  param_info: ParamPathInfo = null;
  parallel_aware: boolean = false;
  parallel_safe: boolean = false;
  parallel_workers: number = 0;
  /** estimated number of result tuples */
  rows$v: Cardinality = 0;
  rows$p: Arr<Cardinality> = null;
  get rows(): Cardinality { const p = this.rows$p; return p === null ? this.rows$v : p[0]; }
  set rows(v: Cardinality) { const p = this.rows$p; if (p === null) this.rows$v = v; else p[0] = v; }
  get rows$(): Arr<Cardinality> { return (this.rows$p ??= fieldBox(this.rows$v, "f64")); }
  /** count of disabled nodes */
  disabled_nodes: number = 0;
  /** cost expended before fetching any tuples */
  startup_cost$v: Cost = 0;
  startup_cost$p: Arr<Cost> = null;
  get startup_cost(): Cost { const p = this.startup_cost$p; return p === null ? this.startup_cost$v : p[0]; }
  set startup_cost(v: Cost) { const p = this.startup_cost$p; if (p === null) this.startup_cost$v = v; else p[0] = v; }
  get startup_cost$(): Arr<Cost> { return (this.startup_cost$p ??= fieldBox(this.startup_cost$v, "f64")); }
  /** total cost (assuming all tuples fetched) */
  total_cost$v: Cost = 0;
  total_cost$p: Arr<Cost> = null;
  get total_cost(): Cost { const p = this.total_cost$p; return p === null ? this.total_cost$v : p[0]; }
  set total_cost(v: Cost) { const p = this.total_cost$p; if (p === null) this.total_cost$v = v; else p[0] = v; }
  get total_cost$(): Arr<Cost> { return (this.total_cost$p ??= fieldBox(this.total_cost$v, "f64")); }
  pathkeys: List = null;
  $copy(s: any): void { this.type = s.type; this.pathtype = s.pathtype; this.parent = s.parent; this.pathtarget = s.pathtarget; this.param_info = s.param_info; this.parallel_aware = s.parallel_aware; this.parallel_safe = s.parallel_safe; this.parallel_workers = s.parallel_workers; this.rows = s.rows; this.disabled_nodes = s.disabled_nodes; this.startup_cost = s.startup_cost; this.total_cost = s.total_cost; this.pathkeys = s.pathkeys; }
  $clear(): void { this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows = 0; this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.pathkeys = null; }
  static at(p: Path, i: number): Path { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["type", 0, "e32", 0], ["pathtype", 4, "e32", 0], ["parent", 8, "ptr", 0], ["pathtarget", 16, "ptr", 0], ["param_info", 24, "ptr", 0], ["parallel_aware", 32, "bool", 0], ["parallel_safe", 33, "bool", 0], ["parallel_workers", 36, "i32", 0], ["rows", 40, "f64", 0], ["disabled_nodes", 48, "i32", 0], ["startup_cost", 56, "f64", 0], ["total_cost", 64, "f64", 0], ["pathkeys", 72, "ptr", 0]];
}

/**
 * IndexPath represents an index scan over a single index.
 *
 * This struct is used for both regular indexscans and index-only scans;
 * path.pathtype is T_IndexScan or T_IndexOnlyScan to show which is meant.
 *
 * 'indexinfo' is the index to be scanned.
 *
 * 'indexclauses' is a list of IndexClause nodes, each representing one
 * index-checkable restriction, with implicit AND semantics across the list.
 * An empty list implies a full index scan.
 *
 * 'indexorderbys', if not NIL, is a list of ORDER BY expressions that have
 * been found to be usable as ordering operators for an amcanorderbyop index.
 * The list must match the path's pathkeys, ie, one expression per pathkey
 * in the same order.  These are not RestrictInfos, just bare expressions,
 * since they generally won't yield booleans.  It's guaranteed that each
 * expression has the index key on the left side of the operator.
 *
 * 'indexorderbycols' is an integer list of index column numbers (zero-based)
 * of the same length as 'indexorderbys', showing which index column each
 * ORDER BY expression is meant to be used with.  (There is no restriction
 * on which index column each ORDER BY can be used with.)
 *
 * 'indexscandir' is one of:
 *   ForwardScanDirection: forward scan of an index
 *   BackwardScanDirection: backward scan of an ordered index
 * Unordered indexes will always have an indexscandir of ForwardScanDirection.
 *
 * 'indextotalcost' and 'indexselectivity' are saved in the IndexPath so that
 * we need not recompute them when considering using the same index in a
 * bitmap index/heap scan (see BitmapHeapPath).  The costs of the IndexPath
 * itself represent the costs of an IndexScan or IndexOnlyScan plan type.
 */
export class IndexPath extends bare(Path) {
  indexinfo: IndexOptInfo = null;
  indexclauses: List = null;
  indexorderbys: List = null;
  indexorderbycols: List = null;
  indexscandir: ScanDirection = 0;
  indextotalcost: Cost = 0;
  indexselectivity: Selectivity = 0;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.indexinfo = s.indexinfo; this.indexclauses = s.indexclauses; this.indexorderbys = s.indexorderbys; this.indexorderbycols = s.indexorderbycols; this.indexscandir = s.indexscandir; this.indextotalcost = s.indextotalcost; this.indexselectivity = s.indexselectivity; }
  $clear(): void { super.$clear(); this.indexinfo = null; this.indexclauses = null; this.indexorderbys = null; this.indexorderbycols = null; this.indexscandir = 0; this.indextotalcost = 0; this.indexselectivity = 0; }
  static at(p: IndexPath, i: number): IndexPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["indexinfo", 80, "ptr", 0], ["indexclauses", 88, "ptr", 0], ["indexorderbys", 96, "ptr", 0], ["indexorderbycols", 104, "ptr", 0], ["indexscandir", 112, "e32", 0], ["indextotalcost", 120, "f64", 0], ["indexselectivity", 128, "f64", 0]];
}

/**
 * Each IndexClause references a RestrictInfo node from the query's WHERE
 * or JOIN conditions, and shows how that restriction can be applied to
 * the particular index.  We support both indexclauses that are directly
 * usable by the index machinery, which are typically of the form
 * "indexcol OP pseudoconstant", and those from which an indexable qual
 * can be derived.  The simplest such transformation is that a clause
 * of the form "pseudoconstant OP indexcol" can be commuted to produce an
 * indexable qual (the index machinery expects the indexcol to be on the
 * left always).  Another example is that we might be able to extract an
 * indexable range condition from a LIKE condition, as in "x LIKE 'foo%bar'"
 * giving rise to "x >= 'foo' AND x < 'fop'".  Derivation of such lossy
 * conditions is done by a planner support function attached to the
 * indexclause's top-level function or operator.
 *
 * indexquals is a list of RestrictInfos for the directly-usable index
 * conditions associated with this IndexClause.  In the simplest case
 * it's a one-element list whose member is iclause->rinfo.  Otherwise,
 * it contains one or more directly-usable indexqual conditions extracted
 * from the given clause.  The 'lossy' flag indicates whether the
 * indexquals are semantically equivalent to the original clause, or
 * represent a weaker condition.
 *
 * Normally, indexcol is the index of the single index column the clause
 * works on, and indexcols is NIL.  But if the clause is a RowCompareExpr,
 * indexcol is the index of the leading column, and indexcols is a list of
 * all the affected columns.  (Note that indexcols matches up with the
 * columns of the actual indexable RowCompareExpr in indexquals, which
 * might be different from the original in rinfo.)
 *
 * An IndexPath's IndexClause list is required to be ordered by index
 * column, i.e. the indexcol values must form a nondecreasing sequence.
 * (The order of multiple clauses for the same index column is unspecified.)
 */
export class IndexClause extends Struct {
  type: NodeTag = 0;
  /** original restriction or join clause */
  rinfo: RestrictInfo = null;
  /** indexqual(s) derived from it */
  indexquals: List = null;
  /** are indexquals a lossy version of clause? */
  lossy: boolean = false;
  /** index column the clause uses (zero-based) */
  indexcol: AttrNumber = 0;
  /** multiple index columns, if RowCompare */
  indexcols: List = null;
  $copy(s: any): void { this.type = s.type; this.rinfo = s.rinfo; this.indexquals = s.indexquals; this.lossy = s.lossy; this.indexcol = s.indexcol; this.indexcols = s.indexcols; }
  $clear(): void { this.type = 0; this.rinfo = null; this.indexquals = null; this.lossy = false; this.indexcol = 0; this.indexcols = null; }
  static at(p: IndexClause, i: number): IndexClause { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["rinfo", 8, "ptr", 0], ["indexquals", 16, "ptr", 0], ["lossy", 24, "bool", 0], ["indexcol", 26, "i16", 0], ["indexcols", 32, "ptr", 0]];
}

/**
 * BitmapHeapPath represents one or more indexscans that generate TID bitmaps
 * instead of directly accessing the heap, followed by AND/OR combinations
 * to produce a single bitmap, followed by a heap scan that uses the bitmap.
 * Note that the output is always considered unordered, since it will come
 * out in physical heap order no matter what the underlying indexes did.
 *
 * The individual indexscans are represented by IndexPath nodes, and any
 * logic on top of them is represented by a tree of BitmapAndPath and
 * BitmapOrPath nodes.  Notice that we can use the same IndexPath node both
 * to represent a regular (or index-only) index scan plan, and as the child
 * of a BitmapHeapPath that represents scanning the same index using a
 * BitmapIndexScan.  The startup_cost and total_cost figures of an IndexPath
 * always represent the costs to use it as a regular (or index-only)
 * IndexScan.  The costs of a BitmapIndexScan can be computed using the
 * IndexPath's indextotalcost and indexselectivity.
 */
export class BitmapHeapPath extends bare(Path) {
  /** IndexPath, BitmapAndPath, BitmapOrPath */
  bitmapqual: Path = null;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.bitmapqual = s.bitmapqual; }
  $clear(): void { super.$clear(); this.bitmapqual = null; }
  static at(p: BitmapHeapPath, i: number): BitmapHeapPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["bitmapqual", 80, "ptr", 0]];
}

/**
 * BitmapAndPath represents a BitmapAnd plan node; it can only appear as
 * part of the substructure of a BitmapHeapPath.  The Path structure is
 * a bit more heavyweight than we really need for this, but for simplicity
 * we make it a derivative of Path anyway.
 */
export class BitmapAndPath extends bare(Path) {
  /** IndexPaths and BitmapOrPaths */
  bitmapquals: List = null;
  bitmapselectivity: Selectivity = 0;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.bitmapquals = s.bitmapquals; this.bitmapselectivity = s.bitmapselectivity; }
  $clear(): void { super.$clear(); this.bitmapquals = null; this.bitmapselectivity = 0; }
  static at(p: BitmapAndPath, i: number): BitmapAndPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["bitmapquals", 80, "ptr", 0], ["bitmapselectivity", 88, "f64", 0]];
}

/**
 * BitmapOrPath represents a BitmapOr plan node; it can only appear as
 * part of the substructure of a BitmapHeapPath.  The Path structure is
 * a bit more heavyweight than we really need for this, but for simplicity
 * we make it a derivative of Path anyway.
 */
export class BitmapOrPath extends bare(Path) {
  /** IndexPaths and BitmapAndPaths */
  bitmapquals: List = null;
  bitmapselectivity: Selectivity = 0;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.bitmapquals = s.bitmapquals; this.bitmapselectivity = s.bitmapselectivity; }
  $clear(): void { super.$clear(); this.bitmapquals = null; this.bitmapselectivity = 0; }
  static at(p: BitmapOrPath, i: number): BitmapOrPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["bitmapquals", 80, "ptr", 0], ["bitmapselectivity", 88, "f64", 0]];
}

/**
 * TidPath represents a scan by TID
 *
 * tidquals is an implicitly OR'ed list of qual expressions of the form
 * "CTID = pseudoconstant", or "CTID = ANY(pseudoconstant_array)",
 * or a CurrentOfExpr for the relation.
 */
export class TidPath extends bare(Path) {
  /** qual(s) involving CTID = something */
  tidquals: List = null;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.tidquals = s.tidquals; }
  $clear(): void { super.$clear(); this.tidquals = null; }
  static at(p: TidPath, i: number): TidPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["tidquals", 80, "ptr", 0]];
}

/**
 * TidRangePath represents a scan by a contiguous range of TIDs
 *
 * tidrangequals is an implicitly AND'ed list of qual expressions of the form
 * "CTID relop pseudoconstant", where relop is one of >,>=,<,<=.
 */
export class TidRangePath extends bare(Path) {
  tidrangequals: List = null;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.tidrangequals = s.tidrangequals; }
  $clear(): void { super.$clear(); this.tidrangequals = null; }
  static at(p: TidRangePath, i: number): TidRangePath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["tidrangequals", 80, "ptr", 0]];
}

/**
 * SubqueryScanPath represents a scan of an unflattened subquery-in-FROM
 *
 * Note that the subpath comes from a different planning domain; for example
 * RTE indexes within it mean something different from those known to the
 * SubqueryScanPath.  path.parent->subroot is the planning context needed to
 * interpret the subpath.
 */
export class SubqueryScanPath extends bare(Path) {
  /** path representing subquery execution */
  subpath: Path = null;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.subpath = s.subpath; }
  $clear(): void { super.$clear(); this.subpath = null; }
  static at(p: SubqueryScanPath, i: number): SubqueryScanPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["subpath", 80, "ptr", 0]];
}

/**
 * ForeignPath represents a potential scan of a foreign table, foreign join
 * or foreign upper-relation.
 *
 * In the case of a foreign join, fdw_restrictinfo stores the RestrictInfos to
 * apply to the join, which are used by createplan.c to get pseudoconstant
 * clauses evaluated as one-time quals in a gating Result plan node.
 *
 * fdw_private stores FDW private data about the scan.  While fdw_private is
 * not actually touched by the core code during normal operations, it's
 * generally a good idea to use a representation that can be dumped by
 * nodeToString(), so that you can examine the structure during debugging
 * with tools like pprint().
 */
export class ForeignPath extends bare(Path) {
  fdw_outerpath: Path = null;
  fdw_restrictinfo: List = null;
  fdw_private: List = null;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.fdw_outerpath = s.fdw_outerpath; this.fdw_restrictinfo = s.fdw_restrictinfo; this.fdw_private = s.fdw_private; }
  $clear(): void { super.$clear(); this.fdw_outerpath = null; this.fdw_restrictinfo = null; this.fdw_private = null; }
  static at(p: ForeignPath, i: number): ForeignPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["fdw_outerpath", 80, "ptr", 0], ["fdw_restrictinfo", 88, "ptr", 0], ["fdw_private", 96, "ptr", 0]];
}

export class CustomPath extends bare(Path) {
  flags: number = 0;
  /** list of child Path nodes, if any */
  custom_paths: List = null;
  custom_restrictinfo: List = null;
  custom_private: List = null;
  methods: CustomPathMethods = null;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.flags = s.flags; this.custom_paths = s.custom_paths; this.custom_restrictinfo = s.custom_restrictinfo; this.custom_private = s.custom_private; this.methods = s.methods; }
  $clear(): void { super.$clear(); this.flags = 0; this.custom_paths = null; this.custom_restrictinfo = null; this.custom_private = null; this.methods = null; }
  static at(p: CustomPath, i: number): CustomPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["flags", 80, "u32", 0], ["custom_paths", 88, "ptr", 0], ["custom_restrictinfo", 96, "ptr", 0], ["custom_private", 104, "ptr", 0], ["methods", 112, "ptr", 0]];
}

/**
 * AppendPath represents an Append plan, ie, successive execution of
 * several member plans.
 *
 * For partial Append, 'subpaths' contains non-partial subpaths followed by
 * partial subpaths.
 *
 * Whenever accumulate_append_subpath() allows us to consolidate multiple
 * levels of Append paths down to one, we store the RTI sets for the omitted
 * paths in child_append_relid_sets. This is not necessary for planning or
 * execution; we do it for the benefit of code that wants to inspect the
 * final plan and understand how it came to be.
 *
 * Note: it is possible for "subpaths" to contain only one, or even no,
 * elements.  These cases are optimized during create_append_plan.
 * In particular, an AppendPath with no subpaths is a "dummy" path that
 * is created to represent the case that a relation is provably empty.
 * (This is a convenient representation because it means that when we build
 * an appendrel and find that all its children have been excluded, no extra
 * action is needed to recognize the relation as dummy.)
 */
export class AppendPath extends bare(Path) {
  /** list of component Paths */
  subpaths: List = null;
  first_partial_path: number = 0;
  /** hard limit on output tuples, or -1 */
  limit_tuples: Cardinality = 0;
  child_append_relid_sets: List = null;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.subpaths = s.subpaths; this.first_partial_path = s.first_partial_path; this.limit_tuples = s.limit_tuples; this.child_append_relid_sets = s.child_append_relid_sets; }
  $clear(): void { super.$clear(); this.subpaths = null; this.first_partial_path = 0; this.limit_tuples = 0; this.child_append_relid_sets = null; }
  static at(p: AppendPath, i: number): AppendPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["subpaths", 80, "ptr", 0], ["first_partial_path", 88, "i32", 0], ["limit_tuples", 96, "f64", 0], ["child_append_relid_sets", 104, "ptr", 0]];
}

/**
 * MergeAppendPath represents a MergeAppend plan, ie, the merging of sorted
 * results from several member plans to produce similarly-sorted output.
 *
 * child_append_relid_sets has the same meaning here as for AppendPath.
 */
export class MergeAppendPath extends bare(Path) {
  /** list of component Paths */
  subpaths: List = null;
  /** hard limit on output tuples, or -1 */
  limit_tuples: Cardinality = 0;
  child_append_relid_sets: List = null;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.subpaths = s.subpaths; this.limit_tuples = s.limit_tuples; this.child_append_relid_sets = s.child_append_relid_sets; }
  $clear(): void { super.$clear(); this.subpaths = null; this.limit_tuples = 0; this.child_append_relid_sets = null; }
  static at(p: MergeAppendPath, i: number): MergeAppendPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["subpaths", 80, "ptr", 0], ["limit_tuples", 88, "f64", 0], ["child_append_relid_sets", 96, "ptr", 0]];
}

/**
 * GroupResultPath represents use of a Result plan node to compute the
 * output of a degenerate GROUP BY case, wherein we know we should produce
 * exactly one row, which might then be filtered by a HAVING qual.
 *
 * Note that quals is a list of bare clauses, not RestrictInfos.
 */
export class GroupResultPath extends bare(Path) {
  quals: List = null;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.quals = s.quals; }
  $clear(): void { super.$clear(); this.quals = null; }
  static at(p: GroupResultPath, i: number): GroupResultPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["quals", 80, "ptr", 0]];
}

/**
 * MaterialPath represents use of a Material plan node, i.e., caching of
 * the output of its subpath.  This is used when the subpath is expensive
 * and needs to be scanned repeatedly, or when we need mark/restore ability
 * and the subpath doesn't have it.
 */
export class MaterialPath extends bare(Path) {
  subpath: Path = null;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.subpath = s.subpath; }
  $clear(): void { super.$clear(); this.subpath = null; }
  static at(p: MaterialPath, i: number): MaterialPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["subpath", 80, "ptr", 0]];
}

/**
 * MemoizePath represents a Memoize plan node, i.e., a cache that caches
 * tuples from parameterized paths to save the underlying node from having to
 * be rescanned for parameter values which are already cached.
 */
export class MemoizePath extends bare(Path) {
  /** outerpath to cache tuples from */
  subpath: Path = null;
  /** OIDs of hash equality ops for cache keys */
  hash_operators: List = null;
  /** expressions that are cache keys */
  param_exprs: List = null;
  singlerow: boolean = false;
  binary_mode: boolean = false;
  est_entries: number = 0;
  /** expected number of rescans */
  est_calls: Cardinality = 0;
  /** estimated unique keys, for EXPLAIN */
  est_unique_keys: Cardinality = 0;
  /** estimated cache hit ratio, for EXPLAIN */
  est_hit_ratio: number = 0;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.subpath = s.subpath; this.hash_operators = s.hash_operators; this.param_exprs = s.param_exprs; this.singlerow = s.singlerow; this.binary_mode = s.binary_mode; this.est_entries = s.est_entries; this.est_calls = s.est_calls; this.est_unique_keys = s.est_unique_keys; this.est_hit_ratio = s.est_hit_ratio; }
  $clear(): void { super.$clear(); this.subpath = null; this.hash_operators = null; this.param_exprs = null; this.singlerow = false; this.binary_mode = false; this.est_entries = 0; this.est_calls = 0; this.est_unique_keys = 0; this.est_hit_ratio = 0; }
  static at(p: MemoizePath, i: number): MemoizePath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["subpath", 80, "ptr", 0], ["hash_operators", 88, "ptr", 0], ["param_exprs", 96, "ptr", 0], ["singlerow", 104, "bool", 0], ["binary_mode", 105, "bool", 0], ["est_entries", 108, "u32", 0], ["est_calls", 112, "f64", 0], ["est_unique_keys", 120, "f64", 0], ["est_hit_ratio", 128, "f64", 0]];
}

/**
 * GatherPath runs several copies of a plan in parallel and collects the
 * results.  The parallel leader may also execute the plan, unless the
 * single_copy flag is set.
 */
export class GatherPath extends bare(Path) {
  /** path for each worker */
  subpath: Path = null;
  /** don't execute path more than once */
  single_copy: boolean = false;
  /** number of workers sought to help */
  num_workers: number = 0;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.subpath = s.subpath; this.single_copy = s.single_copy; this.num_workers = s.num_workers; }
  $clear(): void { super.$clear(); this.subpath = null; this.single_copy = false; this.num_workers = 0; }
  static at(p: GatherPath, i: number): GatherPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["subpath", 80, "ptr", 0], ["single_copy", 88, "bool", 0], ["num_workers", 92, "i32", 0]];
}

/**
 * GatherMergePath runs several copies of a plan in parallel and collects
 * the results, preserving their common sort order.
 */
export class GatherMergePath extends bare(Path) {
  /** path for each worker */
  subpath: Path = null;
  /** number of workers sought to help */
  num_workers: number = 0;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.subpath = s.subpath; this.num_workers = s.num_workers; }
  $clear(): void { super.$clear(); this.subpath = null; this.num_workers = 0; }
  static at(p: GatherMergePath, i: number): GatherMergePath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["subpath", 80, "ptr", 0], ["num_workers", 88, "i32", 0]];
}

export class JoinPath extends bare(Path) {
  jointype: JoinType = 0;
  inner_unique: boolean = false;
  /** path for the outer side of the join */
  outerjoinpath: Path = null;
  /** path for the inner side of the join */
  innerjoinpath: Path = null;
  /** RestrictInfos to apply to join */
  joinrestrictinfo: List = null;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.jointype = s.jointype; this.inner_unique = s.inner_unique; this.outerjoinpath = s.outerjoinpath; this.innerjoinpath = s.innerjoinpath; this.joinrestrictinfo = s.joinrestrictinfo; }
  $clear(): void { super.$clear(); this.jointype = 0; this.inner_unique = false; this.outerjoinpath = null; this.innerjoinpath = null; this.joinrestrictinfo = null; }
  static at(p: JoinPath, i: number): JoinPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["jointype", 80, "e32", 0], ["inner_unique", 84, "bool", 0], ["outerjoinpath", 88, "ptr", 0], ["innerjoinpath", 96, "ptr", 0], ["joinrestrictinfo", 104, "ptr", 0]];
}

export class NestPath extends bare(JoinPath) {
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; this.jointype = 0; this.inner_unique = false; this.outerjoinpath = null; this.innerjoinpath = null; this.joinrestrictinfo = null; }
  $copy(s: any): void { super.$copy(s);  }
  $clear(): void { super.$clear();  }
  static at(p: NestPath, i: number): NestPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [];
}

export class MergePath extends bare(JoinPath) {
  /** join clauses to be used for merge */
  path_mergeclauses: List = null;
  /** keys for explicit sort, if any */
  outersortkeys: List = null;
  /** keys for explicit sort, if any */
  innersortkeys: List = null;
  outer_presorted_keys$v: number = 0;
  outer_presorted_keys$p: Arr<number> = null;
  get outer_presorted_keys(): number { const p = this.outer_presorted_keys$p; return p === null ? this.outer_presorted_keys$v : p[0]; }
  set outer_presorted_keys(v: number) { const p = this.outer_presorted_keys$p; if (p === null) this.outer_presorted_keys$v = v; else p[0] = v; }
  get outer_presorted_keys$(): Arr<number> { return (this.outer_presorted_keys$p ??= fieldBox(this.outer_presorted_keys$v, "i32")); }
  /** can executor skip mark/restore? */
  skip_mark_restore: boolean = false;
  /** add Materialize to inner? */
  materialize_inner: boolean = false;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; this.jointype = 0; this.inner_unique = false; this.outerjoinpath = null; this.innerjoinpath = null; this.joinrestrictinfo = null; }
  $copy(s: any): void { super.$copy(s); this.path_mergeclauses = s.path_mergeclauses; this.outersortkeys = s.outersortkeys; this.innersortkeys = s.innersortkeys; this.outer_presorted_keys = s.outer_presorted_keys; this.skip_mark_restore = s.skip_mark_restore; this.materialize_inner = s.materialize_inner; }
  $clear(): void { super.$clear(); this.path_mergeclauses = null; this.outersortkeys = null; this.innersortkeys = null; this.outer_presorted_keys = 0; this.skip_mark_restore = false; this.materialize_inner = false; }
  static at(p: MergePath, i: number): MergePath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["path_mergeclauses", 112, "ptr", 0], ["outersortkeys", 120, "ptr", 0], ["innersortkeys", 128, "ptr", 0], ["outer_presorted_keys", 136, "i32", 0], ["skip_mark_restore", 140, "bool", 0], ["materialize_inner", 141, "bool", 0]];
}

export class HashPath extends bare(JoinPath) {
  /** join clauses used for hashing */
  path_hashclauses: List = null;
  /** number of batches expected */
  num_batches: number = 0;
  /** total inner rows expected */
  inner_rows_total: Cardinality = 0;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; this.jointype = 0; this.inner_unique = false; this.outerjoinpath = null; this.innerjoinpath = null; this.joinrestrictinfo = null; }
  $copy(s: any): void { super.$copy(s); this.path_hashclauses = s.path_hashclauses; this.num_batches = s.num_batches; this.inner_rows_total = s.inner_rows_total; }
  $clear(): void { super.$clear(); this.path_hashclauses = null; this.num_batches = 0; this.inner_rows_total = 0; }
  static at(p: HashPath, i: number): HashPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["path_hashclauses", 112, "ptr", 0], ["num_batches", 120, "i32", 0], ["inner_rows_total", 128, "f64", 0]];
}

/**
 * ProjectionPath represents a projection (that is, targetlist computation)
 *
 * Nominally, this path node represents using a Result plan node to do a
 * projection step.  However, if the input plan node supports projection,
 * we can just modify its output targetlist to do the required calculations
 * directly, and not need a Result.  In some places in the planner we can just
 * jam the desired PathTarget into the input path node (and adjust its cost
 * accordingly), so we don't need a ProjectionPath.  But in other places
 * it's necessary to not modify the input path node, so we need a separate
 * ProjectionPath node, which is marked dummy to indicate that we intend to
 * assign the work to the input plan node.  The estimated cost for the
 * ProjectionPath node will account for whether a Result will be used or not.
 */
export class ProjectionPath extends bare(Path) {
  /** path representing input source */
  subpath: Path = null;
  /** true if no separate Result is needed */
  dummypp: boolean = false;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.subpath = s.subpath; this.dummypp = s.dummypp; }
  $clear(): void { super.$clear(); this.subpath = null; this.dummypp = false; }
  static at(p: ProjectionPath, i: number): ProjectionPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["subpath", 80, "ptr", 0], ["dummypp", 88, "bool", 0]];
}

/**
 * ProjectSetPath represents evaluation of a targetlist that includes
 * set-returning function(s), which will need to be implemented by a
 * ProjectSet plan node.
 */
export class ProjectSetPath extends bare(Path) {
  /** path representing input source */
  subpath: Path = null;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.subpath = s.subpath; }
  $clear(): void { super.$clear(); this.subpath = null; }
  static at(p: ProjectSetPath, i: number): ProjectSetPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["subpath", 80, "ptr", 0]];
}

/**
 * SortPath represents an explicit sort step
 *
 * The sort keys are, by definition, the same as path.pathkeys.
 *
 * Note: the Sort plan node cannot project, so path.pathtarget must be the
 * same as the input's pathtarget.
 */
export class SortPath extends bare(Path) {
  /** path representing input source */
  subpath: Path = null;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.subpath = s.subpath; }
  $clear(): void { super.$clear(); this.subpath = null; }
  static at(p: SortPath, i: number): SortPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["subpath", 80, "ptr", 0]];
}

/**
 * IncrementalSortPath represents an incremental sort step
 *
 * This is like a regular sort, except some leading key columns are assumed
 * to be ordered already.
 */
export class IncrementalSortPath extends bare(SortPath) {
  /** number of presorted columns */
  nPresortedCols: number = 0;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; this.subpath = null; }
  $copy(s: any): void { super.$copy(s); this.nPresortedCols = s.nPresortedCols; }
  $clear(): void { super.$clear(); this.nPresortedCols = 0; }
  static at(p: IncrementalSortPath, i: number): IncrementalSortPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["nPresortedCols", 88, "i32", 0]];
}

/**
 * GroupPath represents grouping (of presorted input)
 *
 * groupClause represents the columns to be grouped on; the input path
 * must be at least that well sorted.
 *
 * We can also apply a qual to the grouped rows (equivalent of HAVING)
 */
export class GroupPath extends bare(Path) {
  /** path representing input source */
  subpath: Path = null;
  /** a list of SortGroupClause's */
  groupClause: List = null;
  /** quals (HAVING quals), if any */
  qual: List = null;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.subpath = s.subpath; this.groupClause = s.groupClause; this.qual = s.qual; }
  $clear(): void { super.$clear(); this.subpath = null; this.groupClause = null; this.qual = null; }
  static at(p: GroupPath, i: number): GroupPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["subpath", 80, "ptr", 0], ["groupClause", 88, "ptr", 0], ["qual", 96, "ptr", 0]];
}

/**
 * UniquePath represents adjacent-duplicate removal (in presorted input)
 *
 * The columns to be compared are the first numkeys columns of the path's
 * pathkeys.  The input is presumed already sorted that way.
 */
export class UniquePath extends bare(Path) {
  /** path representing input source */
  subpath: Path = null;
  /** number of pathkey columns to compare */
  numkeys: number = 0;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.subpath = s.subpath; this.numkeys = s.numkeys; }
  $clear(): void { super.$clear(); this.subpath = null; this.numkeys = 0; }
  static at(p: UniquePath, i: number): UniquePath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["subpath", 80, "ptr", 0], ["numkeys", 88, "i32", 0]];
}

/**
 * AggPath represents generic computation of aggregate functions
 *
 * This may involve plain grouping (but not grouping sets), using either
 * sorted or hashed grouping; for the AGG_SORTED case, the input must be
 * appropriately presorted.
 */
export class AggPath extends bare(Path) {
  /** path representing input source */
  subpath: Path = null;
  /** basic strategy, see nodes.h */
  aggstrategy: AggStrategy = 0;
  /** agg-splitting mode, see nodes.h */
  aggsplit: AggSplit = 0;
  /** estimated number of groups in input */
  numGroups: Cardinality = 0;
  /** for pass-by-ref transition data */
  transitionSpace: bigint = 0n;
  /** a list of SortGroupClause's */
  groupClause: List = null;
  /** quals (HAVING quals), if any */
  qual: List = null;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.subpath = s.subpath; this.aggstrategy = s.aggstrategy; this.aggsplit = s.aggsplit; this.numGroups = s.numGroups; this.transitionSpace = s.transitionSpace; this.groupClause = s.groupClause; this.qual = s.qual; }
  $clear(): void { super.$clear(); this.subpath = null; this.aggstrategy = 0; this.aggsplit = 0; this.numGroups = 0; this.transitionSpace = 0n; this.groupClause = null; this.qual = null; }
  static at(p: AggPath, i: number): AggPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 128;
  static $layout: Layout = [["subpath", 80, "ptr", 0], ["aggstrategy", 88, "e32", 0], ["aggsplit", 92, "e32", 0], ["numGroups", 96, "f64", 0], ["transitionSpace", 104, "u64", 0], ["groupClause", 112, "ptr", 0], ["qual", 120, "ptr", 0]];
}

export class GroupingSetData extends Struct {
  type: NodeTag = 0;
  /** grouping set as list of sortgrouprefs */
  set: List = null;
  /** est. number of result groups */
  numGroups: Cardinality = 0;
  $copy(s: any): void { this.type = s.type; this.set = s.set; this.numGroups = s.numGroups; }
  $clear(): void { this.type = 0; this.set = null; this.numGroups = 0; }
  static at(p: GroupingSetData, i: number): GroupingSetData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["set", 8, "ptr", 0], ["numGroups", 16, "f64", 0]];
}

export class RollupData extends Struct {
  type: NodeTag = 0;
  /** applicable subset of parse->groupClause */
  groupClause: List = null;
  /** lists of integer indexes into groupClause */
  gsets: List = null;
  /** list of GroupingSetData */
  gsets_data: List = null;
  /** est. number of result groups */
  numGroups: Cardinality = 0;
  /** can be hashed */
  hashable: boolean = false;
  /** to be implemented as a hashagg */
  is_hashed: boolean = false;
  $copy(s: any): void { this.type = s.type; this.groupClause = s.groupClause; this.gsets = s.gsets; this.gsets_data = s.gsets_data; this.numGroups = s.numGroups; this.hashable = s.hashable; this.is_hashed = s.is_hashed; }
  $clear(): void { this.type = 0; this.groupClause = null; this.gsets = null; this.gsets_data = null; this.numGroups = 0; this.hashable = false; this.is_hashed = false; }
  static at(p: RollupData, i: number): RollupData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["groupClause", 8, "ptr", 0], ["gsets", 16, "ptr", 0], ["gsets_data", 24, "ptr", 0], ["numGroups", 32, "f64", 0], ["hashable", 40, "bool", 0], ["is_hashed", 41, "bool", 0]];
}

export class GroupingSetsPath extends bare(Path) {
  /** path representing input source */
  subpath: Path = null;
  /** basic strategy */
  aggstrategy: AggStrategy = 0;
  /** list of RollupData */
  rollups: List = null;
  /** quals (HAVING quals), if any */
  qual: List = null;
  /** for pass-by-ref transition data */
  transitionSpace: bigint = 0n;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.subpath = s.subpath; this.aggstrategy = s.aggstrategy; this.rollups = s.rollups; this.qual = s.qual; this.transitionSpace = s.transitionSpace; }
  $clear(): void { super.$clear(); this.subpath = null; this.aggstrategy = 0; this.rollups = null; this.qual = null; this.transitionSpace = 0n; }
  static at(p: GroupingSetsPath, i: number): GroupingSetsPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["subpath", 80, "ptr", 0], ["aggstrategy", 88, "e32", 0], ["rollups", 96, "ptr", 0], ["qual", 104, "ptr", 0], ["transitionSpace", 112, "u64", 0]];
}

/** MinMaxAggPath represents computation of MIN/MAX aggregates from indexes */
export class MinMaxAggPath extends bare(Path) {
  /** list of MinMaxAggInfo */
  mmaggregates: List = null;
  /** HAVING quals, if any */
  quals: List = null;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.mmaggregates = s.mmaggregates; this.quals = s.quals; }
  $clear(): void { super.$clear(); this.mmaggregates = null; this.quals = null; }
  static at(p: MinMaxAggPath, i: number): MinMaxAggPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["mmaggregates", 80, "ptr", 0], ["quals", 88, "ptr", 0]];
}

/** WindowAggPath represents generic computation of window functions */
export class WindowAggPath extends bare(Path) {
  /** path representing input source */
  subpath: Path = null;
  /** WindowClause we'll be using */
  winclause: WindowClause = null;
  /** lower-level WindowAgg runconditions */
  qual: List = null;
  /** OpExpr List to short-circuit execution */
  runCondition: List = null;
  topwindow: boolean = false;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.subpath = s.subpath; this.winclause = s.winclause; this.qual = s.qual; this.runCondition = s.runCondition; this.topwindow = s.topwindow; }
  $clear(): void { super.$clear(); this.subpath = null; this.winclause = null; this.qual = null; this.runCondition = null; this.topwindow = false; }
  static at(p: WindowAggPath, i: number): WindowAggPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["subpath", 80, "ptr", 0], ["winclause", 88, "ptr", 0], ["qual", 96, "ptr", 0], ["runCondition", 104, "ptr", 0], ["topwindow", 112, "bool", 0]];
}

/** SetOpPath represents a set-operation, that is INTERSECT or EXCEPT */
export class SetOpPath extends bare(Path) {
  /** paths representing input sources */
  leftpath: Path = null;
  rightpath: Path = null;
  /** what to do, see nodes.h */
  cmd: SetOpCmd = 0;
  /** how to do it, see nodes.h */
  strategy: SetOpStrategy = 0;
  /** SortGroupClauses identifying target cols */
  groupList: List = null;
  /** estimated number of groups in left input */
  numGroups: Cardinality = 0;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.leftpath = s.leftpath; this.rightpath = s.rightpath; this.cmd = s.cmd; this.strategy = s.strategy; this.groupList = s.groupList; this.numGroups = s.numGroups; }
  $clear(): void { super.$clear(); this.leftpath = null; this.rightpath = null; this.cmd = 0; this.strategy = 0; this.groupList = null; this.numGroups = 0; }
  static at(p: SetOpPath, i: number): SetOpPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["leftpath", 80, "ptr", 0], ["rightpath", 88, "ptr", 0], ["cmd", 96, "e32", 0], ["strategy", 100, "e32", 0], ["groupList", 104, "ptr", 0], ["numGroups", 112, "f64", 0]];
}

/** RecursiveUnionPath represents a recursive UNION node */
export class RecursiveUnionPath extends bare(Path) {
  /** paths representing input sources */
  leftpath: Path = null;
  rightpath: Path = null;
  /** SortGroupClauses identifying target cols */
  distinctList: List = null;
  /** ID of Param representing work table */
  wtParam: number = 0;
  /** estimated number of groups in input */
  numGroups: Cardinality = 0;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.leftpath = s.leftpath; this.rightpath = s.rightpath; this.distinctList = s.distinctList; this.wtParam = s.wtParam; this.numGroups = s.numGroups; }
  $clear(): void { super.$clear(); this.leftpath = null; this.rightpath = null; this.distinctList = null; this.wtParam = 0; this.numGroups = 0; }
  static at(p: RecursiveUnionPath, i: number): RecursiveUnionPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["leftpath", 80, "ptr", 0], ["rightpath", 88, "ptr", 0], ["distinctList", 96, "ptr", 0], ["wtParam", 104, "i32", 0], ["numGroups", 112, "f64", 0]];
}

/** LockRowsPath represents acquiring row locks for SELECT FOR UPDATE/SHARE */
export class LockRowsPath extends bare(Path) {
  /** path representing input source */
  subpath: Path = null;
  /** a list of PlanRowMark's */
  rowMarks: List = null;
  /** ID of Param for EvalPlanQual re-eval */
  epqParam: number = 0;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.subpath = s.subpath; this.rowMarks = s.rowMarks; this.epqParam = s.epqParam; }
  $clear(): void { super.$clear(); this.subpath = null; this.rowMarks = null; this.epqParam = 0; }
  static at(p: LockRowsPath, i: number): LockRowsPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["subpath", 80, "ptr", 0], ["rowMarks", 88, "ptr", 0], ["epqParam", 96, "i32", 0]];
}

/**
 * ModifyTablePath represents performing INSERT/UPDATE/DELETE/MERGE
 *
 * We represent most things that will be in the ModifyTable plan node
 * literally, except we have a child Path not Plan.  But analysis of the
 * OnConflictExpr is deferred to createplan.c, as is collection of FDW data.
 */
export class ModifyTablePath extends bare(Path) {
  /** Path producing source data */
  subpath: Path = null;
  /** INSERT, UPDATE, DELETE, or MERGE */
  operation: CmdType = 0;
  /** do we set the command tag/es_processed? */
  canSetTag: boolean = false;
  /** Parent RT index for use of EXPLAIN */
  nominalRelation: Index = 0;
  /** Root RT index, if partitioned/inherited */
  rootRelation: Index = 0;
  /** integer list of RT indexes */
  resultRelations: List = null;
  /** per-target-table update_colnos lists */
  updateColnosLists: List = null;
  /** per-target-table WCO lists */
  withCheckOptionLists: List = null;
  /** per-target-table RETURNING tlists */
  returningLists: List = null;
  /** PlanRowMarks (non-locking only) */
  rowMarks: List = null;
  /** ON CONFLICT clause, or NULL */
  onconflict: OnConflictExpr = null;
  /** ID of Param for EvalPlanQual re-eval */
  epqParam: number = 0;
  mergeActionLists: List = null;
  mergeJoinConditions: List = null;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.subpath = s.subpath; this.operation = s.operation; this.canSetTag = s.canSetTag; this.nominalRelation = s.nominalRelation; this.rootRelation = s.rootRelation; this.resultRelations = s.resultRelations; this.updateColnosLists = s.updateColnosLists; this.withCheckOptionLists = s.withCheckOptionLists; this.returningLists = s.returningLists; this.rowMarks = s.rowMarks; this.onconflict = s.onconflict; this.epqParam = s.epqParam; this.mergeActionLists = s.mergeActionLists; this.mergeJoinConditions = s.mergeJoinConditions; }
  $clear(): void { super.$clear(); this.subpath = null; this.operation = 0; this.canSetTag = false; this.nominalRelation = 0; this.rootRelation = 0; this.resultRelations = null; this.updateColnosLists = null; this.withCheckOptionLists = null; this.returningLists = null; this.rowMarks = null; this.onconflict = null; this.epqParam = 0; this.mergeActionLists = null; this.mergeJoinConditions = null; }
  static at(p: ModifyTablePath, i: number): ModifyTablePath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 176;
  static $layout: Layout = [["subpath", 80, "ptr", 0], ["operation", 88, "e32", 0], ["canSetTag", 92, "bool", 0], ["nominalRelation", 96, "u32", 0], ["rootRelation", 100, "u32", 0], ["resultRelations", 104, "ptr", 0], ["updateColnosLists", 112, "ptr", 0], ["withCheckOptionLists", 120, "ptr", 0], ["returningLists", 128, "ptr", 0], ["rowMarks", 136, "ptr", 0], ["onconflict", 144, "ptr", 0], ["epqParam", 152, "i32", 0], ["mergeActionLists", 160, "ptr", 0], ["mergeJoinConditions", 168, "ptr", 0]];
}

/** LimitPath represents applying LIMIT/OFFSET restrictions */
export class LimitPath extends bare(Path) {
  /** path representing input source */
  subpath: Path = null;
  /** OFFSET parameter, or NULL if none */
  limitOffset: Node = null;
  /** COUNT parameter, or NULL if none */
  limitCount: Node = null;
  /** FETCH FIRST with ties or exact number */
  limitOption: LimitOption = 0;
  constructor() { super(); this.type = 0; this.pathtype = 0; this.parent = null; this.pathtarget = null; this.param_info = null; this.parallel_aware = false; this.parallel_safe = false; this.parallel_workers = 0; this.rows$v = 0; this.rows$p = null; this.disabled_nodes = 0; this.startup_cost$v = 0; this.startup_cost$p = null; this.total_cost$v = 0; this.total_cost$p = null; this.pathkeys = null; }
  $copy(s: any): void { super.$copy(s); this.subpath = s.subpath; this.limitOffset = s.limitOffset; this.limitCount = s.limitCount; this.limitOption = s.limitOption; }
  $clear(): void { super.$clear(); this.subpath = null; this.limitOffset = null; this.limitCount = null; this.limitOption = 0; }
  static at(p: LimitPath, i: number): LimitPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["subpath", 80, "ptr", 0], ["limitOffset", 88, "ptr", 0], ["limitCount", 96, "ptr", 0], ["limitOption", 104, "e32", 0]];
}

export class RestrictInfo extends Struct {
  type: NodeTag = 0;
  clause: Expr = null;
  is_pushed_down: boolean = false;
  can_join: boolean = false;
  pseudoconstant: boolean = false;
  has_clone: boolean = false;
  is_clone: boolean = false;
  leakproof: boolean = false;
  has_volatile: VolatileFunctionStatus = 0;
  security_level: Index = 0;
  num_base_rels: number = 0;
  clause_relids: Bitmapset = null;
  required_relids: Bitmapset = null;
  incompatible_relids: Bitmapset = null;
  outer_relids: Bitmapset = null;
  left_relids: Bitmapset = null;
  right_relids: Bitmapset = null;
  orclause: Expr = null;
  rinfo_serial: number = 0;
  parent_ec: EquivalenceClass = null;
  eval_cost: QualCost = new QualCost();
  norm_selec: Selectivity = 0;
  outer_selec: Selectivity = 0;
  mergeopfamilies: List = null;
  left_ec: EquivalenceClass = null;
  right_ec: EquivalenceClass = null;
  left_em: EquivalenceMember = null;
  right_em: EquivalenceMember = null;
  scansel_cache: List = null;
  outer_is_left: boolean = false;
  hashjoinoperator: Oid = 0;
  left_bucketsize$v: Selectivity = 0;
  left_bucketsize$p: Arr<Selectivity> = null;
  get left_bucketsize(): Selectivity { const p = this.left_bucketsize$p; return p === null ? this.left_bucketsize$v : p[0]; }
  set left_bucketsize(v: Selectivity) { const p = this.left_bucketsize$p; if (p === null) this.left_bucketsize$v = v; else p[0] = v; }
  get left_bucketsize$(): Arr<Selectivity> { return (this.left_bucketsize$p ??= fieldBox(this.left_bucketsize$v, "f64")); }
  right_bucketsize$v: Selectivity = 0;
  right_bucketsize$p: Arr<Selectivity> = null;
  get right_bucketsize(): Selectivity { const p = this.right_bucketsize$p; return p === null ? this.right_bucketsize$v : p[0]; }
  set right_bucketsize(v: Selectivity) { const p = this.right_bucketsize$p; if (p === null) this.right_bucketsize$v = v; else p[0] = v; }
  get right_bucketsize$(): Arr<Selectivity> { return (this.right_bucketsize$p ??= fieldBox(this.right_bucketsize$v, "f64")); }
  left_mcvfreq$v: Selectivity = 0;
  left_mcvfreq$p: Arr<Selectivity> = null;
  get left_mcvfreq(): Selectivity { const p = this.left_mcvfreq$p; return p === null ? this.left_mcvfreq$v : p[0]; }
  set left_mcvfreq(v: Selectivity) { const p = this.left_mcvfreq$p; if (p === null) this.left_mcvfreq$v = v; else p[0] = v; }
  get left_mcvfreq$(): Arr<Selectivity> { return (this.left_mcvfreq$p ??= fieldBox(this.left_mcvfreq$v, "f64")); }
  right_mcvfreq$v: Selectivity = 0;
  right_mcvfreq$p: Arr<Selectivity> = null;
  get right_mcvfreq(): Selectivity { const p = this.right_mcvfreq$p; return p === null ? this.right_mcvfreq$v : p[0]; }
  set right_mcvfreq(v: Selectivity) { const p = this.right_mcvfreq$p; if (p === null) this.right_mcvfreq$v = v; else p[0] = v; }
  get right_mcvfreq$(): Arr<Selectivity> { return (this.right_mcvfreq$p ??= fieldBox(this.right_mcvfreq$v, "f64")); }
  left_hasheqoperator$v: Oid = 0;
  left_hasheqoperator$p: Arr<Oid> = null;
  get left_hasheqoperator(): Oid { const p = this.left_hasheqoperator$p; return p === null ? this.left_hasheqoperator$v : p[0]; }
  set left_hasheqoperator(v: Oid) { const p = this.left_hasheqoperator$p; if (p === null) this.left_hasheqoperator$v = v; else p[0] = v; }
  get left_hasheqoperator$(): Arr<Oid> { return (this.left_hasheqoperator$p ??= fieldBox(this.left_hasheqoperator$v, "u32")); }
  right_hasheqoperator$v: Oid = 0;
  right_hasheqoperator$p: Arr<Oid> = null;
  get right_hasheqoperator(): Oid { const p = this.right_hasheqoperator$p; return p === null ? this.right_hasheqoperator$v : p[0]; }
  set right_hasheqoperator(v: Oid) { const p = this.right_hasheqoperator$p; if (p === null) this.right_hasheqoperator$v = v; else p[0] = v; }
  get right_hasheqoperator$(): Arr<Oid> { return (this.right_hasheqoperator$p ??= fieldBox(this.right_hasheqoperator$v, "u32")); }
  $copy(s: any): void { this.type = s.type; this.clause = s.clause; this.is_pushed_down = s.is_pushed_down; this.can_join = s.can_join; this.pseudoconstant = s.pseudoconstant; this.has_clone = s.has_clone; this.is_clone = s.is_clone; this.leakproof = s.leakproof; this.has_volatile = s.has_volatile; this.security_level = s.security_level; this.num_base_rels = s.num_base_rels; this.clause_relids = s.clause_relids; this.required_relids = s.required_relids; this.incompatible_relids = s.incompatible_relids; this.outer_relids = s.outer_relids; this.left_relids = s.left_relids; this.right_relids = s.right_relids; this.orclause = s.orclause; this.rinfo_serial = s.rinfo_serial; this.parent_ec = s.parent_ec; this.eval_cost.$set(s.eval_cost); this.norm_selec = s.norm_selec; this.outer_selec = s.outer_selec; this.mergeopfamilies = s.mergeopfamilies; this.left_ec = s.left_ec; this.right_ec = s.right_ec; this.left_em = s.left_em; this.right_em = s.right_em; this.scansel_cache = s.scansel_cache; this.outer_is_left = s.outer_is_left; this.hashjoinoperator = s.hashjoinoperator; this.left_bucketsize = s.left_bucketsize; this.right_bucketsize = s.right_bucketsize; this.left_mcvfreq = s.left_mcvfreq; this.right_mcvfreq = s.right_mcvfreq; this.left_hasheqoperator = s.left_hasheqoperator; this.right_hasheqoperator = s.right_hasheqoperator; }
  $clear(): void { this.type = 0; this.clause = null; this.is_pushed_down = false; this.can_join = false; this.pseudoconstant = false; this.has_clone = false; this.is_clone = false; this.leakproof = false; this.has_volatile = 0; this.security_level = 0; this.num_base_rels = 0; this.clause_relids = null; this.required_relids = null; this.incompatible_relids = null; this.outer_relids = null; this.left_relids = null; this.right_relids = null; this.orclause = null; this.rinfo_serial = 0; this.parent_ec = null; this.eval_cost.$zero(); this.norm_selec = 0; this.outer_selec = 0; this.mergeopfamilies = null; this.left_ec = null; this.right_ec = null; this.left_em = null; this.right_em = null; this.scansel_cache = null; this.outer_is_left = false; this.hashjoinoperator = 0; this.left_bucketsize = 0; this.right_bucketsize = 0; this.left_mcvfreq = 0; this.right_mcvfreq = 0; this.left_hasheqoperator = 0; this.right_hasheqoperator = 0; }
  static at(p: RestrictInfo, i: number): RestrictInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 240;
  static $layout: Layout = [["type", 0, "e32", 0], ["clause", 8, "ptr", 0], ["is_pushed_down", 16, "bool", 0], ["can_join", 17, "bool", 0], ["pseudoconstant", 18, "bool", 0], ["has_clone", 19, "bool", 0], ["is_clone", 20, "bool", 0], ["leakproof", 21, "bool", 0], ["has_volatile", 24, "e32", 0], ["security_level", 28, "u32", 0], ["num_base_rels", 32, "i32", 0], ["clause_relids", 40, "ptr", 0], ["required_relids", 48, "ptr", 0], ["incompatible_relids", 56, "ptr", 0], ["outer_relids", 64, "ptr", 0], ["left_relids", 72, "ptr", 0], ["right_relids", 80, "ptr", 0], ["orclause", 88, "ptr", 0], ["rinfo_serial", 96, "i32", 0], ["parent_ec", 104, "ptr", 0], ["eval_cost", 112, "obj", 0, () => QualCost], ["norm_selec", 128, "f64", 0], ["outer_selec", 136, "f64", 0], ["mergeopfamilies", 144, "ptr", 0], ["left_ec", 152, "ptr", 0], ["right_ec", 160, "ptr", 0], ["left_em", 168, "ptr", 0], ["right_em", 176, "ptr", 0], ["scansel_cache", 184, "ptr", 0], ["outer_is_left", 192, "bool", 0], ["hashjoinoperator", 196, "u32", 0], ["left_bucketsize", 200, "f64", 0], ["right_bucketsize", 208, "f64", 0], ["left_mcvfreq", 216, "f64", 0], ["right_mcvfreq", 224, "f64", 0], ["left_hasheqoperator", 232, "u32", 0], ["right_hasheqoperator", 236, "u32", 0]];
}

/**
 * Since mergejoinscansel() is a relatively expensive function, and would
 * otherwise be invoked many times while planning a large join tree,
 * we go out of our way to cache its results.  Each mergejoinable
 * RestrictInfo carries a list of the specific sort orderings that have
 * been considered for use with it, and the resulting selectivities.
 */
export class MergeScanSelCache extends Struct {
  /** index opfamily defining the ordering */
  opfamily: Oid = 0;
  /** collation for the ordering */
  collation: Oid = 0;
  /** sort direction (ASC or DESC) */
  cmptype: CompareType = 0;
  /** do NULLs come before normal values? */
  nulls_first: boolean = false;
  /** first-join fraction for clause left side */
  leftstartsel: Selectivity = 0;
  /** last-join fraction for clause left side */
  leftendsel: Selectivity = 0;
  /** first-join fraction for clause right side */
  rightstartsel: Selectivity = 0;
  /** last-join fraction for clause right side */
  rightendsel: Selectivity = 0;
  $copy(s: any): void { this.opfamily = s.opfamily; this.collation = s.collation; this.cmptype = s.cmptype; this.nulls_first = s.nulls_first; this.leftstartsel = s.leftstartsel; this.leftendsel = s.leftendsel; this.rightstartsel = s.rightstartsel; this.rightendsel = s.rightendsel; }
  $clear(): void { this.opfamily = 0; this.collation = 0; this.cmptype = 0; this.nulls_first = false; this.leftstartsel = 0; this.leftendsel = 0; this.rightstartsel = 0; this.rightendsel = 0; }
  static at(p: MergeScanSelCache, i: number): MergeScanSelCache { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["opfamily", 0, "u32", 0], ["collation", 4, "u32", 0], ["cmptype", 8, "e32", 0], ["nulls_first", 12, "bool", 0], ["leftstartsel", 16, "f64", 0], ["leftendsel", 24, "f64", 0], ["rightstartsel", 32, "f64", 0], ["rightendsel", 40, "f64", 0]];
}

export class PlaceHolderVar extends bare(Expr) {
  phexpr: Expr = null;
  phrels: Bitmapset = null;
  phnullingrels: Bitmapset = null;
  phid: Index = 0;
  phlevelsup: Index = 0;
  constructor() { super(); this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.phexpr = s.phexpr; this.phrels = s.phrels; this.phnullingrels = s.phnullingrels; this.phid = s.phid; this.phlevelsup = s.phlevelsup; }
  $clear(): void { super.$clear(); this.phexpr = null; this.phrels = null; this.phnullingrels = null; this.phid = 0; this.phlevelsup = 0; }
  static at(p: PlaceHolderVar, i: number): PlaceHolderVar { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["phexpr", 8, "ptr", 0], ["phrels", 16, "ptr", 0], ["phnullingrels", 24, "ptr", 0], ["phid", 32, "u32", 0], ["phlevelsup", 36, "u32", 0]];
}

/**
 * "Special join" info.
 *
 * One-sided outer joins constrain the order of joining partially but not
 * completely.  We flatten such joins into the planner's top-level list of
 * relations to join, but record information about each outer join in a
 * SpecialJoinInfo struct.  These structs are kept in the PlannerInfo node's
 * join_info_list.
 *
 * Similarly, semijoins and antijoins created by flattening IN (subselect)
 * and EXISTS(subselect) clauses create partial constraints on join order.
 * These are likewise recorded in SpecialJoinInfo structs.
 *
 * We make SpecialJoinInfos for FULL JOINs even though there is no flexibility
 * of planning for them, because this simplifies make_join_rel()'s API.
 *
 * min_lefthand and min_righthand are the sets of base+OJ relids that must be
 * available on each side when performing the special join.
 * It is not valid for either min_lefthand or min_righthand to be empty sets;
 * if they were, this would break the logic that enforces join order.
 *
 * syn_lefthand and syn_righthand are the sets of base+OJ relids that are
 * syntactically below this special join.  (These are needed to help compute
 * min_lefthand and min_righthand for higher joins.)
 *
 * jointype is never JOIN_RIGHT; a RIGHT JOIN is handled by switching
 * the inputs to make it a LEFT JOIN.  It's never JOIN_RIGHT_SEMI or
 * JOIN_RIGHT_ANTI either.  So the allowed values of jointype in a
 * join_info_list member are only LEFT, FULL, SEMI, or ANTI.
 *
 * ojrelid is the RT index of the join RTE representing this outer join,
 * if there is one.  It is zero when jointype is INNER or SEMI.
 * One use for this field is that when constructing the output targetlist of a
 * join relation that implements this OJ, we add ojrelid to the varnullingrels
 * and phnullingrels fields of nullable (RHS) output columns, so that the
 * output Vars and PlaceHolderVars correctly reflect the nulling that has
 * potentially happened to them.
 *
 * commute_above_l is filled with the relids of syntactically-higher outer
 * joins that have been found to commute with this one per outer join identity
 * 3 (see optimizer/README), when this join is in the LHS of the upper join
 * (so, this is the lower join in the first form of the identity).
 *
 * commute_above_r is filled with the relids of syntactically-higher outer
 * joins that have been found to commute with this one per outer join identity
 * 3, when this join is in the RHS of the upper join (so, this is the lower
 * join in the second form of the identity).
 *
 * commute_below_l is filled with the relids of syntactically-lower outer
 * joins that have been found to commute with this one per outer join identity
 * 3 and are in the LHS of this join (so, this is the upper join in the first
 * form of the identity).
 *
 * commute_below_r is filled with the relids of syntactically-lower outer
 * joins that have been found to commute with this one per outer join identity
 * 3 and are in the RHS of this join (so, this is the upper join in the second
 * form of the identity).
 *
 * lhs_strict is true if the special join's condition cannot succeed when the
 * LHS variables are all NULL (this means that an outer join can commute with
 * upper-level outer joins even if it appears in their RHS).  We don't bother
 * to set lhs_strict for FULL JOINs, however.
 *
 * For a semijoin, we also extract the join operators and their RHS arguments
 * and set semi_operators, semi_rhs_exprs, semi_can_btree, and semi_can_hash.
 * This is done in support of possibly unique-ifying the RHS, so we don't
 * bother unless at least one of semi_can_btree and semi_can_hash can be set
 * true.  (You might expect that this information would be computed during
 * join planning; but it's helpful to have it available during planning of
 * parameterized table scans, so we store it in the SpecialJoinInfo structs.)
 *
 * For purposes of join selectivity estimation, we create transient
 * SpecialJoinInfo structures for regular inner joins; so it is possible
 * to have jointype == JOIN_INNER in such a structure, even though this is
 * not allowed within join_info_list.  We also create transient
 * SpecialJoinInfos with jointype == JOIN_INNER for outer joins, since for
 * cost estimation purposes it is sometimes useful to know the join size under
 * plain innerjoin semantics.  Note that lhs_strict and the semi_xxx fields
 * are not set meaningfully within such structs.
 *
 * We also create transient SpecialJoinInfos for child joins during
 * partitionwise join planning, which are also not present in join_info_list.
 */
export class SpecialJoinInfo extends Struct {
  type: NodeTag = 0;
  /** base+OJ relids in minimum LHS for join */
  min_lefthand: Bitmapset = null;
  /** base+OJ relids in minimum RHS for join */
  min_righthand: Bitmapset = null;
  /** base+OJ relids syntactically within LHS */
  syn_lefthand: Bitmapset = null;
  /** base+OJ relids syntactically within RHS */
  syn_righthand: Bitmapset = null;
  /** always INNER, LEFT, FULL, SEMI, or ANTI */
  jointype: JoinType = 0;
  /** outer join's RT index; 0 if none */
  ojrelid: Index = 0;
  /** commuting OJs above this one, if LHS */
  commute_above_l: Bitmapset = null;
  /** commuting OJs above this one, if RHS */
  commute_above_r: Bitmapset = null;
  /** commuting OJs in this one's LHS */
  commute_below_l: Bitmapset = null;
  /** commuting OJs in this one's RHS */
  commute_below_r: Bitmapset = null;
  /** joinclause is strict for some LHS rel */
  lhs_strict: boolean = false;
  /** true if semi_operators are all btree */
  semi_can_btree: boolean = false;
  /** true if semi_operators are all hash */
  semi_can_hash: boolean = false;
  /** OIDs of equality join operators */
  semi_operators: List = null;
  /** righthand-side expressions of these ops */
  semi_rhs_exprs: List = null;
  $copy(s: any): void { this.type = s.type; this.min_lefthand = s.min_lefthand; this.min_righthand = s.min_righthand; this.syn_lefthand = s.syn_lefthand; this.syn_righthand = s.syn_righthand; this.jointype = s.jointype; this.ojrelid = s.ojrelid; this.commute_above_l = s.commute_above_l; this.commute_above_r = s.commute_above_r; this.commute_below_l = s.commute_below_l; this.commute_below_r = s.commute_below_r; this.lhs_strict = s.lhs_strict; this.semi_can_btree = s.semi_can_btree; this.semi_can_hash = s.semi_can_hash; this.semi_operators = s.semi_operators; this.semi_rhs_exprs = s.semi_rhs_exprs; }
  $clear(): void { this.type = 0; this.min_lefthand = null; this.min_righthand = null; this.syn_lefthand = null; this.syn_righthand = null; this.jointype = 0; this.ojrelid = 0; this.commute_above_l = null; this.commute_above_r = null; this.commute_below_l = null; this.commute_below_r = null; this.lhs_strict = false; this.semi_can_btree = false; this.semi_can_hash = false; this.semi_operators = null; this.semi_rhs_exprs = null; }
  static at(p: SpecialJoinInfo, i: number): SpecialJoinInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["type", 0, "e32", 0], ["min_lefthand", 8, "ptr", 0], ["min_righthand", 16, "ptr", 0], ["syn_lefthand", 24, "ptr", 0], ["syn_righthand", 32, "ptr", 0], ["jointype", 40, "e32", 0], ["ojrelid", 44, "u32", 0], ["commute_above_l", 48, "ptr", 0], ["commute_above_r", 56, "ptr", 0], ["commute_below_l", 64, "ptr", 0], ["commute_below_r", 72, "ptr", 0], ["lhs_strict", 80, "bool", 0], ["semi_can_btree", 81, "bool", 0], ["semi_can_hash", 82, "bool", 0], ["semi_operators", 88, "ptr", 0], ["semi_rhs_exprs", 96, "ptr", 0]];
}

/**
 * Transient outer-join clause info.
 *
 * We set aside every outer join ON clause that looks mergejoinable,
 * and process it specially at the end of qual distribution.
 */
export class OuterJoinClauseInfo extends Struct {
  type: NodeTag = 0;
  /** a mergejoinable outer-join clause */
  rinfo: RestrictInfo = null;
  /** the outer join's SpecialJoinInfo */
  sjinfo: SpecialJoinInfo = null;
  $copy(s: any): void { this.type = s.type; this.rinfo = s.rinfo; this.sjinfo = s.sjinfo; }
  $clear(): void { this.type = 0; this.rinfo = null; this.sjinfo = null; }
  static at(p: OuterJoinClauseInfo, i: number): OuterJoinClauseInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["rinfo", 8, "ptr", 0], ["sjinfo", 16, "ptr", 0]];
}

export class AppendRelInfo extends Struct {
  type: NodeTag = 0;
  /** RT index of append parent rel */
  parent_relid: Index = 0;
  /** RT index of append child rel */
  child_relid: Index = 0;
  /** OID of parent's composite type */
  parent_reltype: Oid = 0;
  /** OID of child's composite type */
  child_reltype: Oid = 0;
  /** Expressions in the child's Vars */
  translated_vars: List = null;
  /** length of array */
  num_child_cols: number = 0;
  parent_colnos: Arr<AttrNumber> = null;
  /** OID of parent relation */
  parent_reloid: Oid = 0;
  $copy(s: any): void { this.type = s.type; this.parent_relid = s.parent_relid; this.child_relid = s.child_relid; this.parent_reltype = s.parent_reltype; this.child_reltype = s.child_reltype; this.translated_vars = s.translated_vars; this.num_child_cols = s.num_child_cols; this.parent_colnos = s.parent_colnos; this.parent_reloid = s.parent_reloid; }
  $clear(): void { this.type = 0; this.parent_relid = 0; this.child_relid = 0; this.parent_reltype = 0; this.child_reltype = 0; this.translated_vars = null; this.num_child_cols = 0; this.parent_colnos = null; this.parent_reloid = 0; }
  static at(p: AppendRelInfo, i: number): AppendRelInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["parent_relid", 4, "u32", 0], ["child_relid", 8, "u32", 0], ["parent_reltype", 12, "u32", 0], ["child_reltype", 16, "u32", 0], ["translated_vars", 24, "ptr", 0], ["num_child_cols", 32, "i32", 0], ["parent_colnos", 40, "ptr", 0], ["parent_reloid", 48, "u32", 0]];
}

/**
 * Information about a row-identity "resjunk" column in UPDATE/DELETE/MERGE.
 *
 * In partitioned UPDATE/DELETE/MERGE it's important for child partitions to
 * share row-identity columns whenever possible, so as not to chew up too many
 * targetlist columns.  We use these structs to track which identity columns
 * have been requested.  In the finished plan, each of these will give rise
 * to one resjunk entry in the targetlist of the ModifyTable's subplan node.
 *
 * All the Vars stored in RowIdentityVarInfos must have varno ROWID_VAR, for
 * convenience of detecting duplicate requests.  We'll replace that, in the
 * final plan, with the varno of the generating rel.
 *
 * Outside this list, a Var with varno ROWID_VAR and varattno k is a reference
 * to the k-th element of the row_identity_vars list (k counting from 1).
 * We add such a reference to root->processed_tlist when creating the entry,
 * and it propagates into the plan tree from there.
 */
export class RowIdentityVarInfo extends Struct {
  type: NodeTag = 0;
  /** Var to be evaluated (but varno=ROWID_VAR) */
  rowidvar: Var = null;
  /** estimated average width */
  rowidwidth: number = 0;
  /** name of the resjunk column */
  rowidname: Ptr = null;
  /** RTE indexes of target rels using this */
  rowidrels: Bitmapset = null;
  $copy(s: any): void { this.type = s.type; this.rowidvar = s.rowidvar; this.rowidwidth = s.rowidwidth; this.rowidname = s.rowidname; this.rowidrels = s.rowidrels; }
  $clear(): void { this.type = 0; this.rowidvar = null; this.rowidwidth = 0; this.rowidname = null; this.rowidrels = null; }
  static at(p: RowIdentityVarInfo, i: number): RowIdentityVarInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["rowidvar", 8, "ptr", 0], ["rowidwidth", 16, "i32", 0], ["rowidname", 24, "ptr", 0], ["rowidrels", 32, "ptr", 0]];
}

/**
 * One element of the list passed to query_is_distinct_for().  Each entry
 * names a subquery output column that the caller needs to be distinct over,
 * plus the upper-level equality operator and its input collation, so that
 * the subquery's own DISTINCT/GROUP BY/set-op clauses can be compared for
 * compatibility.
 */
export class DistinctColInfo extends Struct {
  /** subquery output column resno */
  colno: number = 0;
  /** upper-level equality operator */
  opid: Oid = 0;
  /** input collation of opid */
  collid: Oid = 0;
  $copy(s: any): void { this.colno = s.colno; this.opid = s.opid; this.collid = s.collid; }
  $clear(): void { this.colno = 0; this.opid = 0; this.collid = 0; }
  static at(p: DistinctColInfo, i: number): DistinctColInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["colno", 0, "i32", 0], ["opid", 4, "u32", 0], ["collid", 8, "u32", 0]];
}

export class PlaceHolderInfo extends Struct {
  type: NodeTag = 0;
  phid: Index = 0;
  ph_var: PlaceHolderVar = null;
  ph_eval_at: Bitmapset = null;
  ph_lateral: Bitmapset = null;
  ph_needed: Bitmapset = null;
  ph_width: number = 0;
  $copy(s: any): void { this.type = s.type; this.phid = s.phid; this.ph_var = s.ph_var; this.ph_eval_at = s.ph_eval_at; this.ph_lateral = s.ph_lateral; this.ph_needed = s.ph_needed; this.ph_width = s.ph_width; }
  $clear(): void { this.type = 0; this.phid = 0; this.ph_var = null; this.ph_eval_at = null; this.ph_lateral = null; this.ph_needed = null; this.ph_width = 0; }
  static at(p: PlaceHolderInfo, i: number): PlaceHolderInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["phid", 4, "u32", 0], ["ph_var", 8, "ptr", 0], ["ph_eval_at", 16, "ptr", 0], ["ph_lateral", 24, "ptr", 0], ["ph_needed", 32, "ptr", 0], ["ph_width", 40, "i32", 0]];
}

/**
 * This struct describes one potentially index-optimizable MIN/MAX aggregate
 * function.  MinMaxAggPath contains a list of these, and if we accept that
 * path, the list is stored into root->minmax_aggs for use during setrefs.c.
 */
export class MinMaxAggInfo extends Struct {
  type: NodeTag = 0;
  aggfnoid: Oid = 0;
  aggsortop: Oid = 0;
  target: Expr = null;
  subroot: PlannerInfo = null;
  path: Path = null;
  pathcost: Cost = 0;
  param: Param = null;
  $copy(s: any): void { this.type = s.type; this.aggfnoid = s.aggfnoid; this.aggsortop = s.aggsortop; this.target = s.target; this.subroot = s.subroot; this.path = s.path; this.pathcost = s.pathcost; this.param = s.param; }
  $clear(): void { this.type = 0; this.aggfnoid = 0; this.aggsortop = 0; this.target = null; this.subroot = null; this.path = null; this.pathcost = 0; this.param = null; }
  static at(p: MinMaxAggInfo, i: number): MinMaxAggInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["aggfnoid", 4, "u32", 0], ["aggsortop", 8, "u32", 0], ["target", 16, "ptr", 0], ["subroot", 24, "ptr", 0], ["path", 32, "ptr", 0], ["pathcost", 40, "f64", 0], ["param", 48, "ptr", 0]];
}

/**
 * For each distinct Aggref node that appears in the targetlist and HAVING
 * clauses, we store an AggClauseInfo node in the PlannerInfo node's
 * agg_clause_list.  Each AggClauseInfo records the set of relations referenced
 * by the aggregate expression.  This information is used to determine how far
 * the aggregate can be safely pushed down in the join tree.
 */
export class AggClauseInfo extends Struct {
  type: NodeTag = 0;
  aggref: Aggref = null;
  agg_eval_at: Bitmapset = null;
  $copy(s: any): void { this.type = s.type; this.aggref = s.aggref; this.agg_eval_at = s.agg_eval_at; }
  $clear(): void { this.type = 0; this.aggref = null; this.agg_eval_at = null; }
  static at(p: AggClauseInfo, i: number): AggClauseInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["aggref", 8, "ptr", 0], ["agg_eval_at", 16, "ptr", 0]];
}

/**
 * For each grouping expression that appears in grouping clauses, we store a
 * GroupingExprInfo node in the PlannerInfo node's group_expr_list.  Each
 * GroupingExprInfo records the expression being grouped on, its sortgroupref,
 * and the EquivalenceClass it belongs to.  This information is necessary to
 * reproduce correct grouping semantics at different levels of the join tree.
 */
export class GroupingExprInfo extends Struct {
  type: NodeTag = 0;
  expr: Expr = null;
  sortgroupref: Index = 0;
  ec: EquivalenceClass = null;
  $copy(s: any): void { this.type = s.type; this.expr = s.expr; this.sortgroupref = s.sortgroupref; this.ec = s.ec; }
  $clear(): void { this.type = 0; this.expr = null; this.sortgroupref = 0; this.ec = null; }
  static at(p: GroupingExprInfo, i: number): GroupingExprInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["expr", 8, "ptr", 0], ["sortgroupref", 16, "u32", 0], ["ec", 24, "ptr", 0]];
}

/**
 * At runtime, PARAM_EXEC slots are used to pass values around from one plan
 * node to another.  They can be used to pass values down into subqueries (for
 * outer references in subqueries), or up out of subqueries (for the results
 * of a subplan), or from a NestLoop plan node into its inner relation (when
 * the inner scan is parameterized with values from the outer relation).
 * The planner is responsible for assigning nonconflicting PARAM_EXEC IDs to
 * the PARAM_EXEC Params it generates.
 *
 * Outer references are managed via root->plan_params, which is a list of
 * PlannerParamItems.  While planning a subquery, each parent query level's
 * plan_params contains the values required from it by the current subquery.
 * During create_plan(), we use plan_params to track values that must be
 * passed from outer to inner sides of NestLoop plan nodes.
 *
 * The item a PlannerParamItem represents can be one of three kinds:
 *
 * A Var: the slot represents a variable of this level that must be passed
 * down because subqueries have outer references to it, or must be passed
 * from a NestLoop node to its inner scan.  The varlevelsup value in the Var
 * will always be zero.
 *
 * A PlaceHolderVar: this works much like the Var case, except that the
 * entry is a PlaceHolderVar node with a contained expression.  The PHV
 * will have phlevelsup = 0, and the contained expression is adjusted
 * to match in level.
 *
 * An Aggref (with an expression tree representing its argument): the slot
 * represents an aggregate expression that is an outer reference for some
 * subquery.  The Aggref itself has agglevelsup = 0, and its argument tree
 * is adjusted to match in level.
 *
 * Note: we detect duplicate Var and PlaceHolderVar parameters and coalesce
 * them into one slot, but we do not bother to do that for Aggrefs.
 * The scope of duplicate-elimination only extends across the set of
 * parameters passed from one query level into a single subquery, or for
 * nestloop parameters across the set of nestloop parameters used in a single
 * query level.  So there is no possibility of a PARAM_EXEC slot being used
 * for conflicting purposes.
 *
 * In addition, PARAM_EXEC slots are assigned for Params representing outputs
 * from subplans (values that are setParam items for those subplans).  These
 * IDs need not be tracked via PlannerParamItems, since we do not need any
 * duplicate-elimination nor later processing of the represented expressions.
 * Instead, we just record the assignment of the slot number by appending to
 * root->glob->paramExecTypes.
 */
export class PlannerParamItem extends Struct {
  type: NodeTag = 0;
  /** the Var, PlaceHolderVar, or Aggref */
  item: Node = null;
  /** its assigned PARAM_EXEC slot number */
  paramId: number = 0;
  $copy(s: any): void { this.type = s.type; this.item = s.item; this.paramId = s.paramId; }
  $clear(): void { this.type = 0; this.item = null; this.paramId = 0; }
  static at(p: PlannerParamItem, i: number): PlannerParamItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["item", 8, "ptr", 0], ["paramId", 16, "i32", 0]];
}

/**
 * When making cost estimates for a SEMI/ANTI/inner_unique join, there are
 * some correction factors that are needed in both nestloop and hash joins
 * to account for the fact that the executor can stop scanning inner rows
 * as soon as it finds a match to the current outer row.  These numbers
 * depend only on the selected outer and inner join relations, not on the
 * particular paths used for them, so it's worthwhile to calculate them
 * just once per relation pair not once per considered path.  This struct
 * is filled by compute_semi_anti_join_factors and must be passed along
 * to the join cost estimation functions.
 *
 * outer_match_frac is the fraction of the outer tuples that are
 *   expected to have at least one match.
 * match_count is the average number of matches expected for
 *   outer tuples that have at least one match.
 */
export class SemiAntiJoinFactors extends Struct {
  outer_match_frac: Selectivity = 0;
  match_count: Selectivity = 0;
  $copy(s: any): void { this.outer_match_frac = s.outer_match_frac; this.match_count = s.match_count; }
  $clear(): void { this.outer_match_frac = 0; this.match_count = 0; }
  static at(p: SemiAntiJoinFactors, i: number): SemiAntiJoinFactors { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["outer_match_frac", 0, "f64", 0], ["match_count", 8, "f64", 0]];
}

/**
 * Struct for extra information passed to subroutines of add_paths_to_joinrel
 *
 * restrictlist contains all of the RestrictInfo nodes for restriction
 *   clauses that apply to this join
 * mergeclause_list is a list of RestrictInfo nodes for available
 *   mergejoin clauses in this join
 * inner_unique is true if each outer tuple provably matches no more
 *   than one inner tuple
 * sjinfo is extra info about special joins for selectivity estimation
 * semifactors is as shown above (only valid for SEMI/ANTI/inner_unique joins)
 * param_source_rels are OK targets for parameterization of result paths
 * pgs_mask is a bitmask of PGS_* constants to limit the join strategy
 * ojrelids are the outer joins computed at this join (sjinfo's own OJ, if
 *   any, plus any pushed-down OJs completed here); input paths must not
 *   be parameterized by any of these
 */
export class JoinPathExtraData extends Struct {
  restrictlist: List = null;
  mergeclause_list: List = null;
  inner_unique: boolean = false;
  sjinfo: SpecialJoinInfo = null;
  semifactors: SemiAntiJoinFactors = new SemiAntiJoinFactors();
  param_source_rels: Bitmapset = null;
  pgs_mask: bigint = 0n;
  ojrelids: Bitmapset = null;
  $copy(s: any): void { this.restrictlist = s.restrictlist; this.mergeclause_list = s.mergeclause_list; this.inner_unique = s.inner_unique; this.sjinfo = s.sjinfo; this.semifactors.$set(s.semifactors); this.param_source_rels = s.param_source_rels; this.pgs_mask = s.pgs_mask; this.ojrelids = s.ojrelids; }
  $clear(): void { this.restrictlist = null; this.mergeclause_list = null; this.inner_unique = false; this.sjinfo = null; this.semifactors.$zero(); this.param_source_rels = null; this.pgs_mask = 0n; this.ojrelids = null; }
  static at(p: JoinPathExtraData, i: number): JoinPathExtraData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["restrictlist", 0, "ptr", 0], ["mergeclause_list", 8, "ptr", 0], ["inner_unique", 16, "bool", 0], ["sjinfo", 24, "ptr", 0], ["semifactors", 32, "obj", 0, () => SemiAntiJoinFactors], ["param_source_rels", 48, "ptr", 0], ["pgs_mask", 56, "u64", 0], ["ojrelids", 64, "ptr", 0]];
}

/**
 * Struct for extra information passed to subroutines of create_grouping_paths
 *
 * flags indicating what kinds of grouping are possible.
 * partial_costs_set is true if the agg_partial_costs and agg_final_costs
 *     have been initialized.
 * agg_partial_costs gives partial aggregation costs.
 * agg_final_costs gives finalization costs.
 * target_parallel_safe is true if target is parallel safe.
 * havingQual gives list of quals to be applied after aggregation.
 * targetList gives list of columns to be projected.
 * patype is the type of partitionwise aggregation that is being performed.
 */
export class GroupPathExtraData extends Struct {
  flags: number = 0;
  partial_costs_set: boolean = false;
  agg_partial_costs: AggClauseCosts = new AggClauseCosts();
  agg_final_costs: AggClauseCosts = new AggClauseCosts();
  target_parallel_safe: boolean = false;
  havingQual: Node = null;
  targetList: List = null;
  patype: PartitionwiseAggregateType = 0;
  $copy(s: any): void { this.flags = s.flags; this.partial_costs_set = s.partial_costs_set; this.agg_partial_costs.$set(s.agg_partial_costs); this.agg_final_costs.$set(s.agg_final_costs); this.target_parallel_safe = s.target_parallel_safe; this.havingQual = s.havingQual; this.targetList = s.targetList; this.patype = s.patype; }
  $clear(): void { this.flags = 0; this.partial_costs_set = false; this.agg_partial_costs.$zero(); this.agg_final_costs.$zero(); this.target_parallel_safe = false; this.havingQual = null; this.targetList = null; this.patype = 0; }
  static at(p: GroupPathExtraData, i: number): GroupPathExtraData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["flags", 0, "i32", 0], ["partial_costs_set", 4, "bool", 0], ["agg_partial_costs", 8, "obj", 0, () => AggClauseCosts], ["agg_final_costs", 48, "obj", 0, () => AggClauseCosts], ["target_parallel_safe", 88, "bool", 0], ["havingQual", 96, "ptr", 0], ["targetList", 104, "ptr", 0], ["patype", 112, "e32", 0]];
}

/**
 * Struct for extra information passed to subroutines of grouping_planner
 *
 * limit_needed is true if we actually need a Limit plan node.
 * limit_tuples is an estimated bound on the number of output tuples,
 *   or -1 if no LIMIT or couldn't estimate.
 * count_est and offset_est are the estimated values of the LIMIT and OFFSET
 *     expressions computed by preprocess_limit() (see comments for
 *     preprocess_limit() for more information).
 */
export class FinalPathExtraData extends Struct {
  limit_needed: boolean = false;
  limit_tuples: Cardinality = 0;
  count_est: bigint = 0n;
  offset_est: bigint = 0n;
  $copy(s: any): void { this.limit_needed = s.limit_needed; this.limit_tuples = s.limit_tuples; this.count_est = s.count_est; this.offset_est = s.offset_est; }
  $clear(): void { this.limit_needed = false; this.limit_tuples = 0; this.count_est = 0n; this.offset_est = 0n; }
  static at(p: FinalPathExtraData, i: number): FinalPathExtraData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["limit_needed", 0, "bool", 0], ["limit_tuples", 8, "f64", 0], ["count_est", 16, "i64", 0], ["offset_est", 24, "i64", 0]];
}

/**
 * For speed reasons, cost estimation for join paths is performed in two
 * phases: the first phase tries to quickly derive a lower bound for the
 * join cost, and then we check if that's sufficient to reject the path.
 * If not, we come back for a more refined cost estimate.  The first phase
 * fills a JoinCostWorkspace struct with its preliminary cost estimates
 * and possibly additional intermediate values.  The second phase takes
 * these values as inputs to avoid repeating work.
 *
 * (Ideally we'd declare this in cost.h, but it's also needed in pathnode.h,
 * so seems best to put it here.)
 */
export class JoinCostWorkspace extends Struct {
  disabled_nodes: number = 0;
  /** cost expended before fetching any tuples */
  startup_cost: Cost = 0;
  /** total cost (assuming all tuples fetched) */
  total_cost: Cost = 0;
  /** non-startup cost components */
  run_cost: Cost = 0;
  /** also used by cost_mergejoin code */
  inner_run_cost: Cost = 0;
  inner_rescan_run_cost: Cost = 0;
  outer_rows: Cardinality = 0;
  inner_rows: Cardinality = 0;
  outer_skip_rows: Cardinality = 0;
  inner_skip_rows: Cardinality = 0;
  numbuckets: number = 0;
  numbatches: number = 0;
  inner_rows_total: Cardinality = 0;
  $copy(s: any): void { this.disabled_nodes = s.disabled_nodes; this.startup_cost = s.startup_cost; this.total_cost = s.total_cost; this.run_cost = s.run_cost; this.inner_run_cost = s.inner_run_cost; this.inner_rescan_run_cost = s.inner_rescan_run_cost; this.outer_rows = s.outer_rows; this.inner_rows = s.inner_rows; this.outer_skip_rows = s.outer_skip_rows; this.inner_skip_rows = s.inner_skip_rows; this.numbuckets = s.numbuckets; this.numbatches = s.numbatches; this.inner_rows_total = s.inner_rows_total; }
  $clear(): void { this.disabled_nodes = 0; this.startup_cost = 0; this.total_cost = 0; this.run_cost = 0; this.inner_run_cost = 0; this.inner_rescan_run_cost = 0; this.outer_rows = 0; this.inner_rows = 0; this.outer_skip_rows = 0; this.inner_skip_rows = 0; this.numbuckets = 0; this.numbatches = 0; this.inner_rows_total = 0; }
  static at(p: JoinCostWorkspace, i: number): JoinCostWorkspace { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["disabled_nodes", 0, "i32", 0], ["startup_cost", 8, "f64", 0], ["total_cost", 16, "f64", 0], ["run_cost", 24, "f64", 0], ["inner_run_cost", 32, "f64", 0], ["inner_rescan_run_cost", 40, "f64", 0], ["outer_rows", 48, "f64", 0], ["inner_rows", 56, "f64", 0], ["outer_skip_rows", 64, "f64", 0], ["inner_skip_rows", 72, "f64", 0], ["numbuckets", 80, "i32", 0], ["numbatches", 84, "i32", 0], ["inner_rows_total", 88, "f64", 0]];
}

/**
 * AggInfo holds information about an aggregate that needs to be computed.
 * Multiple Aggrefs in a query can refer to the same AggInfo by having the
 * same 'aggno' value, so that the aggregate is computed only once.
 */
export class AggInfo extends Struct {
  type: NodeTag = 0;
  aggrefs: List = null;
  transno: number = 0;
  shareable: boolean = false;
  finalfn_oid: Oid = 0;
  $copy(s: any): void { this.type = s.type; this.aggrefs = s.aggrefs; this.transno = s.transno; this.shareable = s.shareable; this.finalfn_oid = s.finalfn_oid; }
  $clear(): void { this.type = 0; this.aggrefs = null; this.transno = 0; this.shareable = false; this.finalfn_oid = 0; }
  static at(p: AggInfo, i: number): AggInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["aggrefs", 8, "ptr", 0], ["transno", 16, "i32", 0], ["shareable", 20, "bool", 0], ["finalfn_oid", 24, "u32", 0]];
}

/**
 * AggTransInfo holds information about transition state that is used by one
 * or more aggregates in the query.  Multiple aggregates can share the same
 * transition state, if they have the same inputs and the same transition
 * function.  Aggrefs that share the same transition info have the same
 * 'aggtransno' value.
 */
export class AggTransInfo extends Struct {
  type: NodeTag = 0;
  args: List = null;
  aggfilter: Expr = null;
  transfn_oid: Oid = 0;
  serialfn_oid: Oid = 0;
  deserialfn_oid: Oid = 0;
  combinefn_oid: Oid = 0;
  aggtranstype: Oid = 0;
  aggtranstypmod: number = 0;
  transtypeLen: number = 0;
  transtypeByVal: boolean = false;
  aggtransspace: number = 0;
  initValue: Datum = 0;
  initValueIsNull: boolean = false;
  $copy(s: any): void { this.type = s.type; this.args = s.args; this.aggfilter = s.aggfilter; this.transfn_oid = s.transfn_oid; this.serialfn_oid = s.serialfn_oid; this.deserialfn_oid = s.deserialfn_oid; this.combinefn_oid = s.combinefn_oid; this.aggtranstype = s.aggtranstype; this.aggtranstypmod = s.aggtranstypmod; this.transtypeLen = s.transtypeLen; this.transtypeByVal = s.transtypeByVal; this.aggtransspace = s.aggtransspace; this.initValue = s.initValue; this.initValueIsNull = s.initValueIsNull; }
  $clear(): void { this.type = 0; this.args = null; this.aggfilter = null; this.transfn_oid = 0; this.serialfn_oid = 0; this.deserialfn_oid = 0; this.combinefn_oid = 0; this.aggtranstype = 0; this.aggtranstypmod = 0; this.transtypeLen = 0; this.transtypeByVal = false; this.aggtransspace = 0; this.initValue = 0; this.initValueIsNull = false; }
  static at(p: AggTransInfo, i: number): AggTransInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["type", 0, "e32", 0], ["args", 8, "ptr", 0], ["aggfilter", 16, "ptr", 0], ["transfn_oid", 24, "u32", 0], ["serialfn_oid", 28, "u32", 0], ["deserialfn_oid", 32, "u32", 0], ["combinefn_oid", 36, "u32", 0], ["aggtranstype", 40, "u32", 0], ["aggtranstypmod", 44, "i32", 0], ["transtypeLen", 48, "i32", 0], ["transtypeByVal", 52, "bool", 0], ["aggtransspace", 56, "i32", 0], ["initValue", 64, "datum", 0], ["initValueIsNull", 72, "bool", 0]];
}

/**
 * UniqueRelInfo caches a fact that a relation is unique when being joined
 * to other relation(s).
 */
export class UniqueRelInfo extends Struct {
  type: NodeTag = 0;
  outerrelids: Bitmapset = null;
  self_join: boolean = false;
  extra_clauses: List = null;
  $copy(s: any): void { this.type = s.type; this.outerrelids = s.outerrelids; this.self_join = s.self_join; this.extra_clauses = s.extra_clauses; }
  $clear(): void { this.type = 0; this.outerrelids = null; this.self_join = false; this.extra_clauses = null; }
  static at(p: UniqueRelInfo, i: number): UniqueRelInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["outerrelids", 8, "ptr", 0], ["self_join", 16, "bool", 0], ["extra_clauses", 24, "ptr", 0]];
}

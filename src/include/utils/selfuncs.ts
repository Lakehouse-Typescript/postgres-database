import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { AttrNumber } from '../access/attnum.ts';
import type { HeapTupleData } from '../access/htup.ts';
import type { Cost, Node, Selectivity } from '../nodes/nodes.ts';
import type { RangeTblEntry } from '../nodes/parsenodes.ts';
import type { PlannerInfo, RelOptInfo } from '../nodes/pathnodes.ts';
import type { Oid } from '../postgres_ext.ts';
import type { BlockNumber } from '../storage/block.ts';

export const DEFAULT_INEQ_SEL = 0.3333333333333333;
export const DEFAULT_RANGE_INEQ_SEL = 0.005;
export const SELFLAG_USED_DEFAULT = 1;
export const DEFAULT_MATCH_SEL = 0.005;
export const DEFAULT_MULTIRANGE_INEQ_SEL = 0.005;
export const DEFAULT_EQ_SEL = 0.005;
export const DEFAULT_UNK_SEL = 0.005;
export const DEFAULT_NOT_UNK_SEL = 0.995;
export const DEFAULT_MATCHING_SEL = 0.01;
export const DEFAULT_NUM_DISTINCT = 200;
export type get_relation_stats_hook_type = (a0: PlannerInfo, a1: RangeTblEntry, a2: AttrNumber, a3: VariableStatData) => boolean;
export type get_index_stats_hook_type = (a0: PlannerInfo, a1: Oid, a2: AttrNumber, a3: VariableStatData) => boolean;

export class EstimationInfo extends Struct {
  flags: number = 0;
  $copy(s: any): void { this.flags = s.flags; }
  $clear(): void { this.flags = 0; }
  static at(p: EstimationInfo, i: number): EstimationInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["flags", 0, "u32", 0]];
}

/** Return data from examine_variable and friends */
export class VariableStatData extends Struct {
  /** the Var or expression tree */
  var: Node = null;
  /** Relation, or NULL if not identifiable */
  rel: RelOptInfo = null;
  /** pg_statistic tuple, or NULL if none */
  statsTuple: HeapTupleData = null;
  /** how to free statsTuple */
  freefunc: (a0: HeapTupleData) => void = null;
  /** exposed type of expression */
  vartype: Oid = 0;
  /** actual type (after stripping relabel) */
  atttype: Oid = 0;
  /** actual typmod (after stripping relabel) */
  atttypmod: number = 0;
  isunique: boolean = false;
  acl_ok: boolean = false;
  $copy(s: any): void { this.var = s.var; this.rel = s.rel; this.statsTuple = s.statsTuple; this.freefunc = s.freefunc; this.vartype = s.vartype; this.atttype = s.atttype; this.atttypmod = s.atttypmod; this.isunique = s.isunique; this.acl_ok = s.acl_ok; }
  $clear(): void { this.var = null; this.rel = null; this.statsTuple = null; this.freefunc = null; this.vartype = 0; this.atttype = 0; this.atttypmod = 0; this.isunique = false; this.acl_ok = false; }
  static at(p: VariableStatData, i: number): VariableStatData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["var", 0, "ptr", 0], ["rel", 8, "ptr", 0], ["statsTuple", 16, "ptr", 0], ["freefunc", 24, "ptr", 0], ["vartype", 32, "u32", 0], ["atttype", 36, "u32", 0], ["atttypmod", 40, "i32", 0], ["isunique", 44, "bool", 0], ["acl_ok", 45, "bool", 0]];
}

/**
 * genericcostestimate is a general-purpose estimator that can be used for
 * most index types.  In some cases we use genericcostestimate as the base
 * code and then incorporate additional index-type-specific knowledge in
 * the type-specific calling function.  To avoid code duplication, we make
 * genericcostestimate return a number of intermediate values as well as
 * its preliminary estimates of the output cost values.  The GenericCosts
 * struct includes all these values.
 *
 * Callers should initialize all fields of GenericCosts to zero.  In addition,
 * they can set numIndexTuples to some positive value if they have a better
 * than default way of estimating the number of leaf index tuples visited.
 * Similarly, they can set num_sa_scans to some value >= 1 for an index AM
 * that doesn't necessarily perform exactly one primitive index scan per
 * distinct combination of ScalarArrayOp array elements.
 * Similarly, they can set numNonLeafPages to some value >= 1 if they know
 * how many index pages are not leaf pages.  (It's always good to count
 * totally non-data-bearing pages such as metapages here, since accounting
 * for the metapage can move cost estimates for a small index significantly.
 * But upper pages in large indexes may be few enough relative to leaf pages
 * that it's not worth trying to count them.)
 */
export class GenericCosts extends Struct {
  /** index-related startup cost */
  indexStartupCost: Cost = 0;
  /** total index-related scan cost */
  indexTotalCost: Cost = 0;
  /** selectivity of index */
  indexSelectivity: Selectivity = 0;
  /** order correlation of index */
  indexCorrelation: number = 0;
  /** number of leaf pages visited */
  numIndexPages: number = 0;
  /** number of leaf tuples visited */
  numIndexTuples: number = 0;
  /** relevant random_page_cost value */
  spc_random_page_cost: number = 0;
  /** # indexscans from ScalarArrayOpExprs */
  num_sa_scans: number = 0;
  /** # of index pages that are not leaves */
  numNonLeafPages: BlockNumber = 0;
  $copy(s: any): void { this.indexStartupCost = s.indexStartupCost; this.indexTotalCost = s.indexTotalCost; this.indexSelectivity = s.indexSelectivity; this.indexCorrelation = s.indexCorrelation; this.numIndexPages = s.numIndexPages; this.numIndexTuples = s.numIndexTuples; this.spc_random_page_cost = s.spc_random_page_cost; this.num_sa_scans = s.num_sa_scans; this.numNonLeafPages = s.numNonLeafPages; }
  $clear(): void { this.indexStartupCost = 0; this.indexTotalCost = 0; this.indexSelectivity = 0; this.indexCorrelation = 0; this.numIndexPages = 0; this.numIndexTuples = 0; this.spc_random_page_cost = 0; this.num_sa_scans = 0; this.numNonLeafPages = 0; }
  static at(p: GenericCosts, i: number): GenericCosts { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["indexStartupCost", 0, "f64", 0], ["indexTotalCost", 8, "f64", 0], ["indexSelectivity", 16, "f64", 0], ["indexCorrelation", 24, "f64", 0], ["numIndexPages", 32, "f64", 0], ["numIndexTuples", 40, "f64", 0], ["spc_random_page_cost", 48, "f64", 0], ["num_sa_scans", 56, "f64", 0], ["numNonLeafPages", 64, "u32", 0]];
}

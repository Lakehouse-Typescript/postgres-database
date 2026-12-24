import { Arr, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { FmgrInfo } from '../fmgr.ts';
import type { ExprContext, ExprState, PlanState } from '../nodes/execnodes.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { PartitionBoundInfoData } from './partbounds.ts';
import type { Oid } from '../postgres_ext.ts';

/**
 * PartitionPruneContext
 *   Stores information needed at runtime for pruning computations
 *   related to a single partitioned table.
 *
 * strategy      Partition strategy, e.g. LIST, RANGE, HASH.
 * partnatts    Number of columns in the partition key.
 * nparts      Number of partitions in this partitioned table.
 * boundinfo    Partition boundary info for the partitioned table.
 * partcollation  Array of partnatts elements, storing the collations of the
 *         partition key columns.
 * partsupfunc    Array of FmgrInfos for the comparison or hashing functions
 *         associated with the partition keys (partnatts elements).
 *         (This points into the partrel's partition key, typically.)
 * stepcmpfuncs    Array of FmgrInfos for the comparison or hashing function
 *         for each pruning step and partition key.
 * ppccontext    Memory context holding this PartitionPruneContext's
 *         subsidiary data, such as the FmgrInfos.
 * planstate    Points to the parent plan node's PlanState when called
 *         during execution; NULL when called from the planner.
 * exprcontext    ExprContext to use when evaluating pruning expressions
 * exprstates    Array of ExprStates, indexed as per PruneCxtStateIdx; one
 *         for each partition key in each pruning step.  Allocated if
 *         planstate is non-NULL, otherwise NULL.
 */
export class PartitionPruneContext extends Struct {
  strategy: number = 0;
  partnatts: number = 0;
  nparts: number = 0;
  boundinfo: PartitionBoundInfoData = null;
  partcollation: Arr<Oid> = null;
  partsupfunc: FmgrInfo = null;
  stepcmpfuncs: FmgrInfo = null;
  ppccontext: MemoryContextData = null;
  planstate: PlanState = null;
  exprcontext: ExprContext = null;
  exprstates: Arr<ExprState> = null;
  $copy(s: any): void { this.strategy = s.strategy; this.partnatts = s.partnatts; this.nparts = s.nparts; this.boundinfo = s.boundinfo; this.partcollation = s.partcollation; this.partsupfunc = s.partsupfunc; this.stepcmpfuncs = s.stepcmpfuncs; this.ppccontext = s.ppccontext; this.planstate = s.planstate; this.exprcontext = s.exprcontext; this.exprstates = s.exprstates; }
  $clear(): void { this.strategy = 0; this.partnatts = 0; this.nparts = 0; this.boundinfo = null; this.partcollation = null; this.partsupfunc = null; this.stepcmpfuncs = null; this.ppccontext = null; this.planstate = null; this.exprcontext = null; this.exprstates = null; }
  static at(p: PartitionPruneContext, i: number): PartitionPruneContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["strategy", 0, "i8", 0], ["partnatts", 4, "i32", 0], ["nparts", 8, "i32", 0], ["boundinfo", 16, "ptr", 0], ["partcollation", 24, "ptr", 0], ["partsupfunc", 32, "ptr", 0], ["stepcmpfuncs", 40, "ptr", 0], ["ppccontext", 48, "ptr", 0], ["planstate", 56, "ptr", 0], ["exprcontext", 64, "ptr", 0], ["exprstates", 72, "ptr", 0]];
}

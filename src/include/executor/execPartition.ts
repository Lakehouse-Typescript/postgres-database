import { PartitionPruneContext } from '../partitioning/partprune.ts';
import { Arr, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { Bitmapset } from '../nodes/bitmapset.ts';
import type { ExprContext } from '../nodes/execnodes.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { RelationData } from '../utils/rel.ts';

/**
 * PartitionedRelPruningData - Per-partitioned-table data for run-time pruning
 * of partitions.  For a multilevel partitioned table, we have one of these
 * for the topmost partition plus one for each non-leaf child partition.
 *
 * subplan_map[] and subpart_map[] have the same definitions as in
 * PartitionedRelPruneInfo (see plannodes.h); though note that here,
 * subpart_map contains indexes into PartitionPruningData.partrelprunedata[].
 *
 * partrel            Partitioned table Relation; obtained by
 *                 ExecGetRangeTableRelation(estate, rti, false),
 *                 where rti is PartitionedRelPruneInfo.rtindex.
 * nparts            Length of subplan_map[] and subpart_map[].
 * subplan_map          Subplan index by partition index, or -1.
 * subpart_map          Subpart index by partition index, or -1.
 * leafpart_rti_map        RT index by partition index, or 0.
 * present_parts        A Bitmapset of the partition indexes that we
 *               have subplans or subparts for.
 * initial_pruning_steps    List of PartitionPruneSteps used to
 *               perform executor startup pruning.
 * exec_pruning_steps      List of PartitionPruneSteps used to
 *               perform per-scan pruning.
 * initial_context        If initial_pruning_steps isn't NIL, contains
 *               the details needed to execute those steps.
 * exec_context          If exec_pruning_steps isn't NIL, contains
 *               the details needed to execute those steps.
 */
export class PartitionedRelPruningData extends Struct {
  partrel: RelationData = null;
  nparts: number = 0;
  subplan_map: Arr<number> = null;
  subpart_map: Arr<number> = null;
  leafpart_rti_map: Arr<number> = null;
  present_parts: Bitmapset = null;
  initial_pruning_steps: List = null;
  exec_pruning_steps: List = null;
  initial_context: PartitionPruneContext = new PartitionPruneContext();
  exec_context: PartitionPruneContext = new PartitionPruneContext();
  $copy(s: any): void { this.partrel = s.partrel; this.nparts = s.nparts; this.subplan_map = s.subplan_map; this.subpart_map = s.subpart_map; this.leafpart_rti_map = s.leafpart_rti_map; this.present_parts = s.present_parts; this.initial_pruning_steps = s.initial_pruning_steps; this.exec_pruning_steps = s.exec_pruning_steps; this.initial_context.$set(s.initial_context); this.exec_context.$set(s.exec_context); }
  $clear(): void { this.partrel = null; this.nparts = 0; this.subplan_map = null; this.subpart_map = null; this.leafpart_rti_map = null; this.present_parts = null; this.initial_pruning_steps = null; this.exec_pruning_steps = null; this.initial_context.$zero(); this.exec_context.$zero(); }
  static at(p: PartitionedRelPruningData, i: number): PartitionedRelPruningData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 224;
  static $layout: Layout = [["partrel", 0, "ptr", 0], ["nparts", 8, "i32", 0], ["subplan_map", 16, "ptr", 0], ["subpart_map", 24, "ptr", 0], ["leafpart_rti_map", 32, "ptr", 0], ["present_parts", 40, "ptr", 0], ["initial_pruning_steps", 48, "ptr", 0], ["exec_pruning_steps", 56, "ptr", 0], ["initial_context", 64, "obj", 0, () => PartitionPruneContext], ["exec_context", 144, "obj", 0, () => PartitionPruneContext]];
}

/**
 * PartitionPruningData - Holds all the run-time pruning information for
 * a single partitioning hierarchy containing one or more partitions.
 * partrelprunedata[] is an array ordered such that parents appear before
 * their children; in particular, the first entry is the topmost partition,
 * which was actually named in the SQL query.
 */
export class PartitionPruningData extends Struct {
  /** number of array entries */
  num_partrelprunedata: number = 0;
  partrelprunedata: PartitionedRelPruningData[] = null;
  $copy(s: any): void { this.num_partrelprunedata = s.num_partrelprunedata; }
  $clear(): void { this.num_partrelprunedata = 0; }
  static at(p: PartitionPruningData, i: number): PartitionPruningData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["num_partrelprunedata", 0, "i32", 0], ["partrelprunedata", 8, "obj[]", -1, () => PartitionedRelPruningData]];
}

/**
 * PartitionPruneState - State object required for plan nodes to perform
 * run-time partition pruning.
 *
 * This struct can be attached to plan types which support arbitrary Lists of
 * subplans containing partitions, to allow subplans to be eliminated due to
 * the clauses being unable to match to any tuple that the subplan could
 * possibly produce.
 *
 * econtext        Standalone ExprContext to evaluate expressions in
 *           the pruning steps
 * execparamids      Contains paramids of PARAM_EXEC Params found within
 *           any of the partprunedata structs.  Pruning must be
 *           done again each time the value of one of these
 *           parameters changes.
 * other_subplans    Contains indexes of subplans that don't belong to any
 *           "partprunedata", e.g UNION ALL children that are not
 *           partitioned tables, or a partitioned table that the
 *           planner deemed run-time pruning to be useless for.
 *           These must not be pruned.
 * prune_context    A short-lived memory context in which to execute the
 *           partition pruning functions.
 * do_initial_prune    true if pruning should be performed during executor
 *           startup (at any hierarchy level).
 * do_exec_prune    true if pruning should be performed during
 *           executor run (at any hierarchy level).
 * num_partprunedata  Number of items in "partprunedata" array.
 * partprunedata    Array of PartitionPruningData pointers for the plan's
 *           partitioned relation(s), one for each partitioning
 *           hierarchy that requires run-time pruning.
 */
export class PartitionPruneState extends Struct {
  econtext: ExprContext = null;
  execparamids: Bitmapset = null;
  other_subplans: Bitmapset = null;
  prune_context: MemoryContextData = null;
  do_initial_prune: boolean = false;
  do_exec_prune: boolean = false;
  num_partprunedata: number = 0;
  partprunedata: Arr<PartitionPruningData> = null;
  $copy(s: any): void { this.econtext = s.econtext; this.execparamids = s.execparamids; this.other_subplans = s.other_subplans; this.prune_context = s.prune_context; this.do_initial_prune = s.do_initial_prune; this.do_exec_prune = s.do_exec_prune; this.num_partprunedata = s.num_partprunedata; }
  $clear(): void { this.econtext = null; this.execparamids = null; this.other_subplans = null; this.prune_context = null; this.do_initial_prune = false; this.do_exec_prune = false; this.num_partprunedata = 0; }
  static at(p: PartitionPruneState, i: number): PartitionPruneState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["econtext", 0, "ptr", 0], ["execparamids", 8, "ptr", 0], ["other_subplans", 16, "ptr", 0], ["prune_context", 24, "ptr", 0], ["do_initial_prune", 32, "bool", 0], ["do_exec_prune", 33, "bool", 0], ["num_partprunedata", 36, "i32", 0], ["partprunedata", 40, "ptr[]", -1]];
}

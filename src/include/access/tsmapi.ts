import { Arr, Datum, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { SampleScanState } from '../nodes/execnodes.ts';
import type { NodeTag } from '../nodes/nodes.ts';
import type { PlannerInfo, RelOptInfo } from '../nodes/pathnodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { OffsetNumber } from '../storage/off.ts';

export type NextSampleBlock_function = (a0: SampleScanState, a1: BlockNumber) => BlockNumber;
export type NextSampleTuple_function = (a0: SampleScanState, a1: BlockNumber, a2: OffsetNumber) => OffsetNumber;
export type SampleScanGetSampleSize_function = (a0: PlannerInfo, a1: RelOptInfo, a2: List, a3: Arr<BlockNumber>, a4: Arr<number>) => void;
export type InitSampleScan_function = (a0: SampleScanState, a1: number) => void;
export type BeginSampleScan_function = (a0: SampleScanState, a1: Arr<Datum>, a2: number, a3: number) => void;
export type EndSampleScan_function = (a0: SampleScanState) => void;

/**
 * TsmRoutine is the struct returned by a tablesample method's handler
 * function.  It provides pointers to the callback functions needed by the
 * planner and executor, as well as additional information about the method.
 *
 * More function pointers are likely to be added in the future.
 * Therefore it's recommended that the handler initialize the struct with
 * makeNode(TsmRoutine) so that all fields are set to NULL.  This will
 * ensure that no fields are accidentally left undefined.
 */
export class TsmRoutine extends Struct {
  type: NodeTag = 0;
  parameterTypes: List = null;
  repeatable_across_queries: boolean = false;
  repeatable_across_scans: boolean = false;
  SampleScanGetSampleSize: SampleScanGetSampleSize_function = null;
  /** can be NULL */
  InitSampleScan: InitSampleScan_function = null;
  BeginSampleScan: BeginSampleScan_function = null;
  /** can be NULL */
  NextSampleBlock: NextSampleBlock_function = null;
  NextSampleTuple: NextSampleTuple_function = null;
  /** can be NULL */
  EndSampleScan: EndSampleScan_function = null;
  $copy(s: any): void { this.type = s.type; this.parameterTypes = s.parameterTypes; this.repeatable_across_queries = s.repeatable_across_queries; this.repeatable_across_scans = s.repeatable_across_scans; this.SampleScanGetSampleSize = s.SampleScanGetSampleSize; this.InitSampleScan = s.InitSampleScan; this.BeginSampleScan = s.BeginSampleScan; this.NextSampleBlock = s.NextSampleBlock; this.NextSampleTuple = s.NextSampleTuple; this.EndSampleScan = s.EndSampleScan; }
  $clear(): void { this.type = 0; this.parameterTypes = null; this.repeatable_across_queries = false; this.repeatable_across_scans = false; this.SampleScanGetSampleSize = null; this.InitSampleScan = null; this.BeginSampleScan = null; this.NextSampleBlock = null; this.NextSampleTuple = null; this.EndSampleScan = null; }
  static at(p: TsmRoutine, i: number): TsmRoutine { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["type", 0, "e32", 0], ["parameterTypes", 8, "ptr", 0], ["repeatable_across_queries", 16, "bool", 0], ["repeatable_across_scans", 17, "bool", 0], ["SampleScanGetSampleSize", 24, "ptr", 0], ["InitSampleScan", 32, "ptr", 0], ["BeginSampleScan", 40, "ptr", 0], ["NextSampleBlock", 48, "ptr", 0], ["NextSampleTuple", 56, "ptr", 0], ["EndSampleScan", 64, "ptr", 0]];
}

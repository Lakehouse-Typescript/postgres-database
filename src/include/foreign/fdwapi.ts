import { Arr, Datum, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { shm_toc } from '../../backend/storage/ipc/shm_toc.ts';
import type { HeapTupleData } from '../access/htup.ts';
import type { ParallelContext } from '../access/parallel.ts';
import type { Index } from '../c.ts';
import type { ExplainState } from '../commands/explain_state.ts';
import type { TupleTableSlot } from '../executor/tuptable.ts';
import type { AsyncRequest, EState, ExecRowMark, ForeignScanState, ModifyTableState, ResultRelInfo } from '../nodes/execnodes.ts';
import type { LockClauseStrength } from '../nodes/lockoptions.ts';
import type { JoinType, NodeTag } from '../nodes/nodes.ts';
import type { DropBehavior, ImportForeignSchemaStmt, RangeTblEntry } from '../nodes/parsenodes.ts';
import type { ForeignPath, JoinPathExtraData, PlannerInfo, RelOptInfo, UpperRelationKind } from '../nodes/pathnodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { ForeignScan, ModifyTable, Plan, RowMarkType } from '../nodes/plannodes.ts';
import type { Oid } from '../postgres_ext.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { RelationData } from '../utils/rel.ts';

export type AcquireSampleRowsFunc = (a0: RelationData, a1: number, a2: Arr<HeapTupleData>, a3: number, a4: Arr<number>, a5: Arr<number>) => number;
export type ImportForeignStatistics_function = (a0: RelationData, a1: List, a2: number) => boolean;
export type AnalyzeForeignTable_function = (a0: RelationData, a1: Arr<AcquireSampleRowsFunc>, a2: Arr<BlockNumber>) => boolean;
export type GetForeignRelSize_function = (a0: PlannerInfo, a1: RelOptInfo, a2: Oid) => void;
export type GetForeignPaths_function = (a0: PlannerInfo, a1: RelOptInfo, a2: Oid) => void;
export type GetForeignPlan_function = (a0: PlannerInfo, a1: RelOptInfo, a2: Oid, a3: ForeignPath, a4: List, a5: List, a6: Plan) => ForeignScan;
export type BeginForeignScan_function = (a0: ForeignScanState, a1: number) => void;
export type IterateForeignScan_function = (a0: ForeignScanState) => TupleTableSlot;
export type ReScanForeignScan_function = (a0: ForeignScanState) => void;
export type EndForeignScan_function = (a0: ForeignScanState) => void;
export type GetForeignJoinPaths_function = (a0: PlannerInfo, a1: RelOptInfo, a2: RelOptInfo, a3: RelOptInfo, a4: JoinType, a5: JoinPathExtraData) => void;
export type GetForeignUpperPaths_function = (a0: PlannerInfo, a1: UpperRelationKind, a2: RelOptInfo, a3: RelOptInfo, a4: any) => void;
export type AddForeignUpdateTargets_function = (a0: PlannerInfo, a1: Index, a2: RangeTblEntry, a3: RelationData) => void;
export type PlanForeignModify_function = (a0: PlannerInfo, a1: ModifyTable, a2: Index, a3: number) => List;
export type BeginForeignModify_function = (a0: ModifyTableState, a1: ResultRelInfo, a2: List, a3: number, a4: number) => void;
export type ExecForeignInsert_function = (a0: EState, a1: ResultRelInfo, a2: TupleTableSlot, a3: TupleTableSlot) => TupleTableSlot;
export type ExecForeignBatchInsert_function = (a0: EState, a1: ResultRelInfo, a2: Arr<TupleTableSlot>, a3: Arr<TupleTableSlot>, a4: Arr<number>) => Arr<TupleTableSlot>;
export type GetForeignModifyBatchSize_function = (a0: ResultRelInfo) => number;
export type ExecForeignUpdate_function = (a0: EState, a1: ResultRelInfo, a2: TupleTableSlot, a3: TupleTableSlot) => TupleTableSlot;
export type ExecForeignDelete_function = (a0: EState, a1: ResultRelInfo, a2: TupleTableSlot, a3: TupleTableSlot) => TupleTableSlot;
export type EndForeignModify_function = (a0: EState, a1: ResultRelInfo) => void;
export type BeginForeignInsert_function = (a0: ModifyTableState, a1: ResultRelInfo) => void;
export type EndForeignInsert_function = (a0: EState, a1: ResultRelInfo) => void;
export type IsForeignRelUpdatable_function = (a0: RelationData) => number;
export type PlanDirectModify_function = (a0: PlannerInfo, a1: ModifyTable, a2: Index, a3: number) => boolean;
export type BeginDirectModify_function = (a0: ForeignScanState, a1: number) => void;
export type IterateDirectModify_function = (a0: ForeignScanState) => TupleTableSlot;
export type EndDirectModify_function = (a0: ForeignScanState) => void;
export type GetForeignRowMarkType_function = (a0: RangeTblEntry, a1: LockClauseStrength) => RowMarkType;
export type RefetchForeignRow_function = (a0: EState, a1: ExecRowMark, a2: Datum, a3: TupleTableSlot, a4: Arr<boolean>) => void;
export type RecheckForeignScan_function = (a0: ForeignScanState, a1: TupleTableSlot) => boolean;
export type ExplainForeignScan_function = (a0: ForeignScanState, a1: ExplainState) => void;
export type ExplainForeignModify_function = (a0: ModifyTableState, a1: ResultRelInfo, a2: List, a3: number, a4: ExplainState) => void;
export type ExplainDirectModify_function = (a0: ForeignScanState, a1: ExplainState) => void;
export type ImportForeignSchema_function = (a0: ImportForeignSchemaStmt, a1: Oid) => List;
export type ExecForeignTruncate_function = (a0: List, a1: DropBehavior, a2: boolean) => void;
export type IsForeignScanParallelSafe_function = (a0: PlannerInfo, a1: RelOptInfo, a2: RangeTblEntry) => boolean;
export type EstimateDSMForeignScan_function = (a0: ForeignScanState, a1: ParallelContext) => number;
export type InitializeDSMForeignScan_function = (a0: ForeignScanState, a1: ParallelContext, a2: any) => void;
export type ReInitializeDSMForeignScan_function = (a0: ForeignScanState, a1: ParallelContext, a2: any) => void;
export type InitializeWorkerForeignScan_function = (a0: ForeignScanState, a1: shm_toc, a2: any) => void;
export type ShutdownForeignScan_function = (a0: ForeignScanState) => void;
export type ReparameterizeForeignPathByChild_function = (a0: PlannerInfo, a1: List, a2: RelOptInfo) => List;
export type IsForeignPathAsyncCapable_function = (a0: ForeignPath) => boolean;
export type ForeignAsyncRequest_function = (a0: AsyncRequest) => void;
export type ForeignAsyncConfigureWait_function = (a0: AsyncRequest) => void;
export type ForeignAsyncNotify_function = (a0: AsyncRequest) => void;

/**
 * FdwRoutine is the struct returned by a foreign-data wrapper's handler
 * function.  It provides pointers to the callback functions needed by the
 * planner and executor.
 *
 * More function pointers are likely to be added in the future.  Therefore
 * it's recommended that the handler initialize the struct with
 * makeNode(FdwRoutine) so that all fields are set to NULL.  This will
 * ensure that no fields are accidentally left undefined.
 */
export class FdwRoutine extends Struct {
  type: NodeTag = 0;
  GetForeignRelSize: GetForeignRelSize_function = null;
  GetForeignPaths: GetForeignPaths_function = null;
  GetForeignPlan: GetForeignPlan_function = null;
  BeginForeignScan: BeginForeignScan_function = null;
  IterateForeignScan: IterateForeignScan_function = null;
  ReScanForeignScan: ReScanForeignScan_function = null;
  EndForeignScan: EndForeignScan_function = null;
  GetForeignJoinPaths: GetForeignJoinPaths_function = null;
  GetForeignUpperPaths: GetForeignUpperPaths_function = null;
  AddForeignUpdateTargets: AddForeignUpdateTargets_function = null;
  PlanForeignModify: PlanForeignModify_function = null;
  BeginForeignModify: BeginForeignModify_function = null;
  ExecForeignInsert: ExecForeignInsert_function = null;
  ExecForeignBatchInsert: ExecForeignBatchInsert_function = null;
  GetForeignModifyBatchSize: GetForeignModifyBatchSize_function = null;
  ExecForeignUpdate: ExecForeignUpdate_function = null;
  ExecForeignDelete: ExecForeignDelete_function = null;
  EndForeignModify: EndForeignModify_function = null;
  BeginForeignInsert: BeginForeignInsert_function = null;
  EndForeignInsert: EndForeignInsert_function = null;
  IsForeignRelUpdatable: IsForeignRelUpdatable_function = null;
  PlanDirectModify: PlanDirectModify_function = null;
  BeginDirectModify: BeginDirectModify_function = null;
  IterateDirectModify: IterateDirectModify_function = null;
  EndDirectModify: EndDirectModify_function = null;
  GetForeignRowMarkType: GetForeignRowMarkType_function = null;
  RefetchForeignRow: RefetchForeignRow_function = null;
  RecheckForeignScan: RecheckForeignScan_function = null;
  ExplainForeignScan: ExplainForeignScan_function = null;
  ExplainForeignModify: ExplainForeignModify_function = null;
  ExplainDirectModify: ExplainDirectModify_function = null;
  AnalyzeForeignTable: AnalyzeForeignTable_function = null;
  ImportForeignStatistics: ImportForeignStatistics_function = null;
  ImportForeignSchema: ImportForeignSchema_function = null;
  ExecForeignTruncate: ExecForeignTruncate_function = null;
  IsForeignScanParallelSafe: IsForeignScanParallelSafe_function = null;
  EstimateDSMForeignScan: EstimateDSMForeignScan_function = null;
  InitializeDSMForeignScan: InitializeDSMForeignScan_function = null;
  ReInitializeDSMForeignScan: ReInitializeDSMForeignScan_function = null;
  InitializeWorkerForeignScan: InitializeWorkerForeignScan_function = null;
  ShutdownForeignScan: ShutdownForeignScan_function = null;
  ReparameterizeForeignPathByChild: ReparameterizeForeignPathByChild_function = null;
  IsForeignPathAsyncCapable: IsForeignPathAsyncCapable_function = null;
  ForeignAsyncRequest: ForeignAsyncRequest_function = null;
  ForeignAsyncConfigureWait: ForeignAsyncConfigureWait_function = null;
  ForeignAsyncNotify: ForeignAsyncNotify_function = null;
  $copy(s: any): void { this.type = s.type; this.GetForeignRelSize = s.GetForeignRelSize; this.GetForeignPaths = s.GetForeignPaths; this.GetForeignPlan = s.GetForeignPlan; this.BeginForeignScan = s.BeginForeignScan; this.IterateForeignScan = s.IterateForeignScan; this.ReScanForeignScan = s.ReScanForeignScan; this.EndForeignScan = s.EndForeignScan; this.GetForeignJoinPaths = s.GetForeignJoinPaths; this.GetForeignUpperPaths = s.GetForeignUpperPaths; this.AddForeignUpdateTargets = s.AddForeignUpdateTargets; this.PlanForeignModify = s.PlanForeignModify; this.BeginForeignModify = s.BeginForeignModify; this.ExecForeignInsert = s.ExecForeignInsert; this.ExecForeignBatchInsert = s.ExecForeignBatchInsert; this.GetForeignModifyBatchSize = s.GetForeignModifyBatchSize; this.ExecForeignUpdate = s.ExecForeignUpdate; this.ExecForeignDelete = s.ExecForeignDelete; this.EndForeignModify = s.EndForeignModify; this.BeginForeignInsert = s.BeginForeignInsert; this.EndForeignInsert = s.EndForeignInsert; this.IsForeignRelUpdatable = s.IsForeignRelUpdatable; this.PlanDirectModify = s.PlanDirectModify; this.BeginDirectModify = s.BeginDirectModify; this.IterateDirectModify = s.IterateDirectModify; this.EndDirectModify = s.EndDirectModify; this.GetForeignRowMarkType = s.GetForeignRowMarkType; this.RefetchForeignRow = s.RefetchForeignRow; this.RecheckForeignScan = s.RecheckForeignScan; this.ExplainForeignScan = s.ExplainForeignScan; this.ExplainForeignModify = s.ExplainForeignModify; this.ExplainDirectModify = s.ExplainDirectModify; this.AnalyzeForeignTable = s.AnalyzeForeignTable; this.ImportForeignStatistics = s.ImportForeignStatistics; this.ImportForeignSchema = s.ImportForeignSchema; this.ExecForeignTruncate = s.ExecForeignTruncate; this.IsForeignScanParallelSafe = s.IsForeignScanParallelSafe; this.EstimateDSMForeignScan = s.EstimateDSMForeignScan; this.InitializeDSMForeignScan = s.InitializeDSMForeignScan; this.ReInitializeDSMForeignScan = s.ReInitializeDSMForeignScan; this.InitializeWorkerForeignScan = s.InitializeWorkerForeignScan; this.ShutdownForeignScan = s.ShutdownForeignScan; this.ReparameterizeForeignPathByChild = s.ReparameterizeForeignPathByChild; this.IsForeignPathAsyncCapable = s.IsForeignPathAsyncCapable; this.ForeignAsyncRequest = s.ForeignAsyncRequest; this.ForeignAsyncConfigureWait = s.ForeignAsyncConfigureWait; this.ForeignAsyncNotify = s.ForeignAsyncNotify; }
  $clear(): void { this.type = 0; this.GetForeignRelSize = null; this.GetForeignPaths = null; this.GetForeignPlan = null; this.BeginForeignScan = null; this.IterateForeignScan = null; this.ReScanForeignScan = null; this.EndForeignScan = null; this.GetForeignJoinPaths = null; this.GetForeignUpperPaths = null; this.AddForeignUpdateTargets = null; this.PlanForeignModify = null; this.BeginForeignModify = null; this.ExecForeignInsert = null; this.ExecForeignBatchInsert = null; this.GetForeignModifyBatchSize = null; this.ExecForeignUpdate = null; this.ExecForeignDelete = null; this.EndForeignModify = null; this.BeginForeignInsert = null; this.EndForeignInsert = null; this.IsForeignRelUpdatable = null; this.PlanDirectModify = null; this.BeginDirectModify = null; this.IterateDirectModify = null; this.EndDirectModify = null; this.GetForeignRowMarkType = null; this.RefetchForeignRow = null; this.RecheckForeignScan = null; this.ExplainForeignScan = null; this.ExplainForeignModify = null; this.ExplainDirectModify = null; this.AnalyzeForeignTable = null; this.ImportForeignStatistics = null; this.ImportForeignSchema = null; this.ExecForeignTruncate = null; this.IsForeignScanParallelSafe = null; this.EstimateDSMForeignScan = null; this.InitializeDSMForeignScan = null; this.ReInitializeDSMForeignScan = null; this.InitializeWorkerForeignScan = null; this.ShutdownForeignScan = null; this.ReparameterizeForeignPathByChild = null; this.IsForeignPathAsyncCapable = null; this.ForeignAsyncRequest = null; this.ForeignAsyncConfigureWait = null; this.ForeignAsyncNotify = null; }
  static at(p: FdwRoutine, i: number): FdwRoutine { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 376;
  static $layout: Layout = [["type", 0, "e32", 0], ["GetForeignRelSize", 8, "ptr", 0], ["GetForeignPaths", 16, "ptr", 0], ["GetForeignPlan", 24, "ptr", 0], ["BeginForeignScan", 32, "ptr", 0], ["IterateForeignScan", 40, "ptr", 0], ["ReScanForeignScan", 48, "ptr", 0], ["EndForeignScan", 56, "ptr", 0], ["GetForeignJoinPaths", 64, "ptr", 0], ["GetForeignUpperPaths", 72, "ptr", 0], ["AddForeignUpdateTargets", 80, "ptr", 0], ["PlanForeignModify", 88, "ptr", 0], ["BeginForeignModify", 96, "ptr", 0], ["ExecForeignInsert", 104, "ptr", 0], ["ExecForeignBatchInsert", 112, "ptr", 0], ["GetForeignModifyBatchSize", 120, "ptr", 0], ["ExecForeignUpdate", 128, "ptr", 0], ["ExecForeignDelete", 136, "ptr", 0], ["EndForeignModify", 144, "ptr", 0], ["BeginForeignInsert", 152, "ptr", 0], ["EndForeignInsert", 160, "ptr", 0], ["IsForeignRelUpdatable", 168, "ptr", 0], ["PlanDirectModify", 176, "ptr", 0], ["BeginDirectModify", 184, "ptr", 0], ["IterateDirectModify", 192, "ptr", 0], ["EndDirectModify", 200, "ptr", 0], ["GetForeignRowMarkType", 208, "ptr", 0], ["RefetchForeignRow", 216, "ptr", 0], ["RecheckForeignScan", 224, "ptr", 0], ["ExplainForeignScan", 232, "ptr", 0], ["ExplainForeignModify", 240, "ptr", 0], ["ExplainDirectModify", 248, "ptr", 0], ["AnalyzeForeignTable", 256, "ptr", 0], ["ImportForeignStatistics", 264, "ptr", 0], ["ImportForeignSchema", 272, "ptr", 0], ["ExecForeignTruncate", 280, "ptr", 0], ["IsForeignScanParallelSafe", 288, "ptr", 0], ["EstimateDSMForeignScan", 296, "ptr", 0], ["InitializeDSMForeignScan", 304, "ptr", 0], ["ReInitializeDSMForeignScan", 312, "ptr", 0], ["InitializeWorkerForeignScan", 320, "ptr", 0], ["ShutdownForeignScan", 328, "ptr", 0], ["ReparameterizeForeignPathByChild", 336, "ptr", 0], ["IsForeignPathAsyncCapable", 344, "ptr", 0], ["ForeignAsyncRequest", 352, "ptr", 0], ["ForeignAsyncConfigureWait", 360, "ptr", 0], ["ForeignAsyncNotify", 368, "ptr", 0]];
}

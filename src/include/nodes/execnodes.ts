import { BitmapHeapScanInstrumentation, IncrementalSortInfo, MemoizeInstrumentation } from '../executor/instrument_node.ts';
import { FmgrInfo } from '../fmgr.ts';
import { tuplehash_iterator } from '../lib/generated_types.ts';
import { dlist_head } from '../lib/ilist.ts';
import { ErrorSaveContext } from './miscnodes.ts';
import { NullableDatum } from '../postgres.ts';
import { ItemPointerData } from '../storage/itemptr.ts';
import { Arr, Datum, Layout, Ptr, Struct, bare, elemAt, fieldBox, memset, newArray, setArr, zeroArr } from '../../runtime/c.ts';
import type { CopyMultiInsertBuffer } from '../../backend/commands/copyfrom.ts';
import type { PartitionTupleRouting } from '../../backend/executor/execPartition.ts';
import type { HashAggSpill } from '../../backend/executor/nodeAgg.ts';
import type { ParallelAppendState } from '../../backend/executor/nodeAppend.ts';
import type { ParallelBitmapHeapState } from '../../backend/executor/nodeBitmapHeapscan.ts';
import type { FunctionScanPerFuncState } from '../../backend/executor/nodeFunctionscan.ts';
import type { GMReaderTupleBuffer } from '../../backend/executor/nodeGatherMerge.ts';
import type { MemoizeEntry, MemoizeTuple } from '../../backend/executor/nodeMemoize.ts';
import type { MergeJoinClauseData } from '../../backend/executor/nodeMergejoin.ts';
import type { WindowObjectData, WindowStatePerAggData, WindowStatePerFuncData } from '../../backend/executor/nodeWindowAgg.ts';
import type { TupleQueueReader } from '../../backend/executor/tqueue.ts';
import type { TIDBitmap } from '../../backend/nodes/tidbitmap.ts';
import type { PartitionDirectoryData } from '../../backend/partitioning/partdesc.ts';
import type { WaitEventSet } from '../../backend/storage/ipc/waiteventset.ts';
import type { QueryEnvironment } from '../../backend/utils/misc/queryenvironment.ts';
import type { dsa_area } from '../../backend/utils/mmgr/dsa.ts';
import type { LogicalTapeSet } from '../../backend/utils/sort/logtape.ts';
import type { Tuplesortstate } from '../../backend/utils/sort/tuplesort.ts';
import type { Tuplestorestate } from '../../backend/utils/sort/tuplestore.ts';
import type { AttrNumber } from '../access/attnum.ts';
import type { HeapTupleData } from '../access/htup.ts';
import type { MinimalTupleData } from '../access/htup_details.ts';
import type { IndexScanDescData, TableScanDescData } from '../access/relscan.ts';
import type { ScanDirection } from '../access/sdir.ts';
import type { ScanKeyData } from '../access/skey.ts';
import type { TsmRoutine } from '../access/tsmapi.ts';
import type { TupleConversionMap } from '../access/tupconvert.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { CommandId, Index } from '../c.ts';
import type { TransitionCaptureState } from '../commands/trigger.ts';
import type { ExprEvalStep } from '../executor/execExpr.ts';
import type { ParallelExecutorInfo } from '../executor/execParallel.ts';
import type { PartitionPruneState } from '../executor/execPartition.ts';
import type { HashJoinTableData, HashJoinTupleData, ParallelHashJoinState } from '../executor/hashjoin.ts';
import type { NodeInstrumentation, TriggerInstrumentation, WorkerNodeInstrumentation } from '../executor/instrument.ts';
import type { HashInstrumentation, IndexScanInstrumentation, SharedAggInfo, SharedBitmapHeapInstrumentation, SharedHashInfo, SharedIncrementalSortInfo, SharedIndexScanInstrumentation, SharedMemoizeInfo, SharedSeqScanInstrumentation, SharedSortInfo, SharedTidRangeScanInstrumentation } from '../executor/instrument_node.ts';
import type { AggStatePerAggData, AggStatePerGroupData, AggStatePerHashData, AggStatePerPhaseData, AggStatePerTransData } from '../executor/nodeAgg.ts';
import type { TableFuncRoutine } from '../executor/tablefunc.ts';
import type { TupleTableSlot, TupleTableSlotOps } from '../executor/tuptable.ts';
import type { FunctionCallInfoBaseData } from '../fmgr.ts';
import type { FdwRoutine } from '../foreign/fdwapi.ts';
import type { JitContext, JitInstrumentation, SharedJitInstrumentation } from '../jit/jit.ts';
import type { binaryheap } from '../lib/binaryheap.ts';
import type { memoize_hash, tuplehash_hash } from '../lib/generated_types.ts';
import type { pairingheap } from '../lib/pairingheap.ts';
import type { Bitmapset } from './bitmapset.ts';
import type { CustomExecMethods } from './extensible.ts';
import type { LockClauseStrength, LockWaitPolicy } from './lockoptions.ts';
import type { MemoryContextData } from './memnodes.ts';
import type { AggSplit, AggStrategy, CmdType, JoinType, LimitOption, Node, NodeTag } from './nodes.ts';
import type { ParamExecData, ParamListInfoData } from './params.ts';
import type { List } from './pg_list.ts';
import type { Plan, PlannedStmt, RowMarkType } from './plannodes.ts';
import type { Expr, JsonExpr, MergeAction, SubPlan, WindowFunc } from './primnodes.ts';
import type { Oid } from '../postgres_ext.ts';
import type { Buffer } from '../storage/buf.ts';
import type { OffsetNumber } from '../storage/off.ts';
import type { RelationData } from '../utils/rel.ts';
import type { TriggerDesc } from '../utils/reltrigger.ts';
import type { SnapshotData } from '../utils/snapshot.ts';
import type { SortSupportData } from '../utils/sortsupport.ts';
import type { HTAB } from '../../runtime/hash.ts';

export const EEO_FLAG_IS_QUAL = 1;
export const EEO_FLAG_HAS_OLD = 2;
export const EEO_FLAG_HAS_NEW = 4;
export const EEO_FLAG_OLD_IS_NULL = 8;
export const EEO_FLAG_NEW_IS_NULL = 16;
export const MERGE_INSERT = 1;
export const MERGE_UPDATE = 2;
export const MERGE_DELETE = 4;

/**
 * Return modes for functions returning sets.  Note values must be chosen
 * as separate bits so that a bitmask can be formed to indicate supported
 * modes.  SFRM_Materialize_Random and SFRM_Materialize_Preferred are
 * auxiliary flags about SFRM_Materialize mode, rather than separate modes.
 */

export const SFRM_ValuePerCall: number = 1;
export const SFRM_Materialize: number = 2;
export const SFRM_Materialize_Random: number = 4;
export const SFRM_Materialize_Preferred: number = 8;

/**
 * Set-result status used when evaluating functions potentially returning a
 * set.
 */

export const ExprSingleResult: number = 0;
export const ExprMultipleResult: number = 1;
export const ExprEndResult: number = 2;

/** WindowAggStatus -- Used to track the status of WindowAggState */

export const WINDOWAGG_DONE: number = 0;
export const WINDOWAGG_RUN: number = 1;
export const WINDOWAGG_PASSTHROUGH: number = 2;
export const WINDOWAGG_PASSTHROUGH_STRICT: number = 3;
export const INCSORT_LOADFULLSORT: number = 0;
export const INCSORT_LOADPREFIXSORT: number = 1;
export const INCSORT_READFULLSORT: number = 2;
export const INCSORT_READPREFIXSORT: number = 3;

/**
 *  LimitState information
 *
 *   Limit nodes are used to enforce LIMIT/OFFSET clauses.
 *   They just select the desired subrange of their subplan's output.
 *
 * offset is the number of initial tuples to skip (0 does nothing).
 * count is the number of tuples to return after skipping the offset tuples.
 * If no limit count was specified, count is undefined and noCount is true.
 * When lstate == LIMIT_INITIAL, offset/count/noCount haven't been set yet.
 */

export const LIMIT_INITIAL: number = 0;
export const LIMIT_RESCAN: number = 1;
export const LIMIT_EMPTY: number = 2;
export const LIMIT_INWINDOW: number = 3;
export const LIMIT_WINDOWEND_TIES: number = 4;
export const LIMIT_SUBPLANEOF: number = 5;
export const LIMIT_WINDOWEND: number = 6;
export const LIMIT_WINDOWSTART: number = 7;

/**
 * DomainConstraintState - one item to check during CoerceToDomain
 *
 * Note: we consider this to be part of an ExprState tree, so we give it
 * a name following the xxxState convention.  But there's no directly
 * associated plan-tree node.
 */

export const DOM_CONSTRAINT_NOTNULL: number = 0;
export const DOM_CONSTRAINT_CHECK: number = 1;
export type ExprStateEvalFunc = (a0: ExprState, a1: ExprContext, a2: Arr<boolean>) => Datum;
export type ExecProcNodeMtd = (a0: PlanState) => TupleTableSlot;
export type ExprContextCallbackFunction = (a0: Datum) => void;
export type SetFunctionReturnMode = number;
export type ExprDoneCond = number;
export type WindowAggStatus = number;
export type IncrementalSortExecutionStatus = number;
export type LimitStateCond = number;
export type DomainConstraintType = number;

export class ExprState extends Struct {
  type: NodeTag = 0;
  /** bitmask of EEO_FLAG_* bits, see above */
  flags: number = 0;
  resnull$v: boolean = false;
  resnull$p: Arr<boolean> = null;
  get resnull(): boolean { const p = this.resnull$p; return p === null ? this.resnull$v : p[0]; }
  set resnull(v: boolean) { const p = this.resnull$p; if (p === null) this.resnull$v = v; else p[0] = v; }
  get resnull$(): Arr<boolean> { return (this.resnull$p ??= fieldBox(this.resnull$v, "bool")); }
  resvalue$v: Datum = 0;
  resvalue$p: Arr<Datum> = null;
  get resvalue(): Datum { const p = this.resvalue$p; return p === null ? this.resvalue$v : p[0]; }
  set resvalue(v: Datum) { const p = this.resvalue$p; if (p === null) this.resvalue$v = v; else p[0] = v; }
  get resvalue$(): Arr<Datum> { return (this.resvalue$p ??= fieldBox(this.resvalue$v, "datum")); }
  resultslot: TupleTableSlot = null;
  steps: ExprEvalStep = null;
  evalfunc: ExprStateEvalFunc = null;
  expr: Expr = null;
  evalfunc_private: any = null;
  /** How often the interpreter ran it, see src/runtime/compile.ts. */
  runs: number = 0;
  /** number of steps currently */
  steps_len: number = 0;
  /** allocated length of steps array */
  steps_alloc: number = 0;
  /** parent PlanState node, if any */
  parent: PlanState = null;
  /** for compiling PARAM_EXTERN nodes */
  ext_params: ParamListInfoData = null;
  innermost_caseval: Arr<Datum> = null;
  innermost_casenull: Arr<boolean> = null;
  innermost_domainval: Arr<Datum> = null;
  innermost_domainnull: Arr<boolean> = null;
  escontext: ErrorSaveContext = null;
  $copy(s: any): void { this.type = s.type; this.flags = s.flags; this.resnull = s.resnull; this.resvalue = s.resvalue; this.resultslot = s.resultslot; this.steps = s.steps; this.evalfunc = s.evalfunc; this.expr = s.expr; this.evalfunc_private = s.evalfunc_private; this.steps_len = s.steps_len; this.steps_alloc = s.steps_alloc; this.parent = s.parent; this.ext_params = s.ext_params; this.innermost_caseval = s.innermost_caseval; this.innermost_casenull = s.innermost_casenull; this.innermost_domainval = s.innermost_domainval; this.innermost_domainnull = s.innermost_domainnull; this.escontext = s.escontext; }
  $clear(): void { this.type = 0; this.flags = 0; this.resnull = false; this.resvalue = 0; this.resultslot = null; this.steps = null; this.evalfunc = null; this.expr = null; this.evalfunc_private = null; this.steps_len = 0; this.steps_alloc = 0; this.parent = null; this.ext_params = null; this.innermost_caseval = null; this.innermost_casenull = null; this.innermost_domainval = null; this.innermost_domainnull = null; this.escontext = null; }
  static at(p: ExprState, i: number): ExprState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["type", 0, "e32", 0], ["flags", 4, "u8", 0], ["resnull", 5, "bool", 0], ["resvalue", 8, "datum", 0], ["resultslot", 16, "ptr", 0], ["steps", 24, "ptr", 0], ["evalfunc", 32, "ptr", 0], ["expr", 40, "ptr", 0], ["evalfunc_private", 48, "ptr", 0], ["steps_len", 56, "i32", 0], ["steps_alloc", 60, "i32", 0], ["parent", 64, "ptr", 0], ["ext_params", 72, "ptr", 0], ["innermost_caseval", 80, "ptr", 0], ["innermost_casenull", 88, "ptr", 0], ["innermost_domainval", 96, "ptr", 0], ["innermost_domainnull", 104, "ptr", 0], ["escontext", 112, "ptr", 0]];
}

/**
 *   IndexInfo information
 *
 *   this struct holds the information needed to construct new index
 *   entries for a particular index.  Used for both index_build and
 *   retail creation of index entries.
 *
 * ii_Concurrent, ii_BrokenHotChain, and ii_ParallelWorkers are used only
 * during index build; they're conventionally zeroed otherwise.
 */
export class IndexInfo extends Struct {
  type: NodeTag = 0;
  ii_NumIndexAttrs: number = 0;
  ii_NumIndexKeyAttrs: number = 0;
  ii_IndexAttrNumbers: Arr<AttrNumber> = new Int16Array(32);
  /** list of Expr */
  ii_Expressions: List = null;
  /** list of ExprState */
  ii_ExpressionsState: List = null;
  /** list of Expr */
  ii_Predicate: List = null;
  ii_PredicateState: ExprState = null;
  /** array with one entry per column */
  ii_ExclusionOps$v: Arr<Oid> = null;
  ii_ExclusionOps$p: Arr<Arr<Oid>> = null;
  get ii_ExclusionOps(): Arr<Oid> { const p = this.ii_ExclusionOps$p; return p === null ? this.ii_ExclusionOps$v : p[0]; }
  set ii_ExclusionOps(v: Arr<Oid>) { const p = this.ii_ExclusionOps$p; if (p === null) this.ii_ExclusionOps$v = v; else p[0] = v; }
  get ii_ExclusionOps$(): Arr<Arr<Oid>> { return (this.ii_ExclusionOps$p ??= fieldBox(this.ii_ExclusionOps$v, "ptr")); }
  /** array with one entry per column */
  ii_ExclusionProcs$v: Arr<Oid> = null;
  ii_ExclusionProcs$p: Arr<Arr<Oid>> = null;
  get ii_ExclusionProcs(): Arr<Oid> { const p = this.ii_ExclusionProcs$p; return p === null ? this.ii_ExclusionProcs$v : p[0]; }
  set ii_ExclusionProcs(v: Arr<Oid>) { const p = this.ii_ExclusionProcs$p; if (p === null) this.ii_ExclusionProcs$v = v; else p[0] = v; }
  get ii_ExclusionProcs$(): Arr<Arr<Oid>> { return (this.ii_ExclusionProcs$p ??= fieldBox(this.ii_ExclusionProcs$v, "ptr")); }
  /** array with one entry per column */
  ii_ExclusionStrats$v: Arr<number> = null;
  ii_ExclusionStrats$p: Arr<Arr<number>> = null;
  get ii_ExclusionStrats(): Arr<number> { const p = this.ii_ExclusionStrats$p; return p === null ? this.ii_ExclusionStrats$v : p[0]; }
  set ii_ExclusionStrats(v: Arr<number>) { const p = this.ii_ExclusionStrats$p; if (p === null) this.ii_ExclusionStrats$v = v; else p[0] = v; }
  get ii_ExclusionStrats$(): Arr<Arr<number>> { return (this.ii_ExclusionStrats$p ??= fieldBox(this.ii_ExclusionStrats$v, "ptr")); }
  /** array with one entry per column */
  ii_UniqueOps: Arr<Oid> = null;
  /** array with one entry per column */
  ii_UniqueProcs: Arr<Oid> = null;
  /** array with one entry per column */
  ii_UniqueStrats: Arr<number> = null;
  ii_Unique: boolean = false;
  ii_NullsNotDistinct: boolean = false;
  ii_ReadyForInserts: boolean = false;
  ii_CheckedUnchanged: boolean = false;
  ii_IndexUnchanged: boolean = false;
  ii_Concurrent: boolean = false;
  ii_BrokenHotChain$v: boolean = false;
  ii_BrokenHotChain$p: Arr<boolean> = null;
  get ii_BrokenHotChain(): boolean { const p = this.ii_BrokenHotChain$p; return p === null ? this.ii_BrokenHotChain$v : p[0]; }
  set ii_BrokenHotChain(v: boolean) { const p = this.ii_BrokenHotChain$p; if (p === null) this.ii_BrokenHotChain$v = v; else p[0] = v; }
  get ii_BrokenHotChain$(): Arr<boolean> { return (this.ii_BrokenHotChain$p ??= fieldBox(this.ii_BrokenHotChain$v, "bool")); }
  ii_Summarizing: boolean = false;
  ii_WithoutOverlaps: boolean = false;
  ii_ParallelWorkers: number = 0;
  ii_Am: Oid = 0;
  ii_AmCache: any = null;
  ii_Context: MemoryContextData = null;
  $copy(s: any): void { this.type = s.type; this.ii_NumIndexAttrs = s.ii_NumIndexAttrs; this.ii_NumIndexKeyAttrs = s.ii_NumIndexKeyAttrs; setArr(this.ii_IndexAttrNumbers, s.ii_IndexAttrNumbers, 32); this.ii_Expressions = s.ii_Expressions; this.ii_ExpressionsState = s.ii_ExpressionsState; this.ii_Predicate = s.ii_Predicate; this.ii_PredicateState = s.ii_PredicateState; this.ii_ExclusionOps = s.ii_ExclusionOps; this.ii_ExclusionProcs = s.ii_ExclusionProcs; this.ii_ExclusionStrats = s.ii_ExclusionStrats; this.ii_UniqueOps = s.ii_UniqueOps; this.ii_UniqueProcs = s.ii_UniqueProcs; this.ii_UniqueStrats = s.ii_UniqueStrats; this.ii_Unique = s.ii_Unique; this.ii_NullsNotDistinct = s.ii_NullsNotDistinct; this.ii_ReadyForInserts = s.ii_ReadyForInserts; this.ii_CheckedUnchanged = s.ii_CheckedUnchanged; this.ii_IndexUnchanged = s.ii_IndexUnchanged; this.ii_Concurrent = s.ii_Concurrent; this.ii_BrokenHotChain = s.ii_BrokenHotChain; this.ii_Summarizing = s.ii_Summarizing; this.ii_WithoutOverlaps = s.ii_WithoutOverlaps; this.ii_ParallelWorkers = s.ii_ParallelWorkers; this.ii_Am = s.ii_Am; this.ii_AmCache = s.ii_AmCache; this.ii_Context = s.ii_Context; }
  $clear(): void { this.type = 0; this.ii_NumIndexAttrs = 0; this.ii_NumIndexKeyAttrs = 0; zeroArr(this.ii_IndexAttrNumbers, "i16", 32, null); this.ii_Expressions = null; this.ii_ExpressionsState = null; this.ii_Predicate = null; this.ii_PredicateState = null; this.ii_ExclusionOps = null; this.ii_ExclusionProcs = null; this.ii_ExclusionStrats = null; this.ii_UniqueOps = null; this.ii_UniqueProcs = null; this.ii_UniqueStrats = null; this.ii_Unique = false; this.ii_NullsNotDistinct = false; this.ii_ReadyForInserts = false; this.ii_CheckedUnchanged = false; this.ii_IndexUnchanged = false; this.ii_Concurrent = false; this.ii_BrokenHotChain = false; this.ii_Summarizing = false; this.ii_WithoutOverlaps = false; this.ii_ParallelWorkers = 0; this.ii_Am = 0; this.ii_AmCache = null; this.ii_Context = null; }
  static at(p: IndexInfo, i: number): IndexInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 200;
  static $layout: Layout = [["type", 0, "e32", 0], ["ii_NumIndexAttrs", 4, "i32", 0], ["ii_NumIndexKeyAttrs", 8, "i32", 0], ["ii_IndexAttrNumbers", 12, "i16[]", 32], ["ii_Expressions", 80, "ptr", 0], ["ii_ExpressionsState", 88, "ptr", 0], ["ii_Predicate", 96, "ptr", 0], ["ii_PredicateState", 104, "ptr", 0], ["ii_ExclusionOps", 112, "ptr", 0], ["ii_ExclusionProcs", 120, "ptr", 0], ["ii_ExclusionStrats", 128, "ptr", 0], ["ii_UniqueOps", 136, "ptr", 0], ["ii_UniqueProcs", 144, "ptr", 0], ["ii_UniqueStrats", 152, "ptr", 0], ["ii_Unique", 160, "bool", 0], ["ii_NullsNotDistinct", 161, "bool", 0], ["ii_ReadyForInserts", 162, "bool", 0], ["ii_CheckedUnchanged", 163, "bool", 0], ["ii_IndexUnchanged", 164, "bool", 0], ["ii_Concurrent", 165, "bool", 0], ["ii_BrokenHotChain", 166, "bool", 0], ["ii_Summarizing", 167, "bool", 0], ["ii_WithoutOverlaps", 168, "bool", 0], ["ii_ParallelWorkers", 172, "i32", 0], ["ii_Am", 176, "u32", 0], ["ii_AmCache", 184, "ptr", 0], ["ii_Context", 192, "ptr", 0]];
}

export class ExprContext_CB extends Struct {
  next$v: ExprContext_CB = null;
  next$p: Arr<ExprContext_CB> = null;
  get next(): ExprContext_CB { const p = this.next$p; return p === null ? this.next$v : p[0]; }
  set next(v: ExprContext_CB) { const p = this.next$p; if (p === null) this.next$v = v; else p[0] = v; }
  get next$(): Arr<ExprContext_CB> { return (this.next$p ??= fieldBox(this.next$v, "ptr")); }
  function: ExprContextCallbackFunction = null;
  arg: Datum = 0;
  $copy(s: any): void { this.next = s.next; this.function = s.function; this.arg = s.arg; }
  $clear(): void { this.next = null; this.function = null; this.arg = 0; }
  static at(p: ExprContext_CB, i: number): ExprContext_CB { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["next", 0, "ptr", 0], ["function", 8, "ptr", 0], ["arg", 16, "datum", 0]];
}

/**
 *   ExprContext
 *
 *   This class holds the "current context" information
 *   needed to evaluate expressions for doing tuple qualifications
 *   and tuple projections.  For example, if an expression refers
 *   to an attribute in the current inner tuple then we need to know
 *   what the current inner tuple is and so we look at the expression
 *   context.
 *
 * There are two memory contexts associated with an ExprContext:
 * * ecxt_per_query_memory is a query-lifespan context, typically the same
 *   context the ExprContext node itself is allocated in.  This context
 *   can be used for purposes such as storing function call cache info.
 * * ecxt_per_tuple_memory is a short-term context for expression results.
 *   As the name suggests, it will typically be reset once per tuple,
 *   before we begin to evaluate expressions for that tuple.  Each
 *   ExprContext normally has its very own per-tuple memory context.
 *
 * CurrentMemoryContext should be set to ecxt_per_tuple_memory before
 * calling ExecEvalExpr() --- see ExecEvalExprSwitchContext().
 */
export class ExprContext extends Struct {
  type: NodeTag = 0;
  ecxt_scantuple: TupleTableSlot = null;
  ecxt_innertuple: TupleTableSlot = null;
  ecxt_outertuple: TupleTableSlot = null;
  ecxt_per_query_memory: MemoryContextData = null;
  ecxt_per_tuple_memory: MemoryContextData = null;
  /** for PARAM_EXEC params */
  ecxt_param_exec_vals: ParamExecData = null;
  /** for other param types */
  ecxt_param_list_info: ParamListInfoData = null;
  /** precomputed values for aggs/windowfuncs */
  ecxt_aggvalues: Arr<Datum> = null;
  /** null flags for aggs/windowfuncs */
  ecxt_aggnulls: Arr<boolean> = null;
  caseValue_datum: Datum = 0;
  caseValue_isNull: boolean = false;
  domainValue_datum: Datum = 0;
  domainValue_isNull: boolean = false;
  ecxt_oldtuple: TupleTableSlot = null;
  ecxt_newtuple: TupleTableSlot = null;
  ecxt_estate: EState = null;
  ecxt_callbacks$v: ExprContext_CB = null;
  ecxt_callbacks$p: Arr<ExprContext_CB> = null;
  get ecxt_callbacks(): ExprContext_CB { const p = this.ecxt_callbacks$p; return p === null ? this.ecxt_callbacks$v : p[0]; }
  set ecxt_callbacks(v: ExprContext_CB) { const p = this.ecxt_callbacks$p; if (p === null) this.ecxt_callbacks$v = v; else p[0] = v; }
  get ecxt_callbacks$(): Arr<ExprContext_CB> { return (this.ecxt_callbacks$p ??= fieldBox(this.ecxt_callbacks$v, "ptr")); }
  $copy(s: any): void { this.type = s.type; this.ecxt_scantuple = s.ecxt_scantuple; this.ecxt_innertuple = s.ecxt_innertuple; this.ecxt_outertuple = s.ecxt_outertuple; this.ecxt_per_query_memory = s.ecxt_per_query_memory; this.ecxt_per_tuple_memory = s.ecxt_per_tuple_memory; this.ecxt_param_exec_vals = s.ecxt_param_exec_vals; this.ecxt_param_list_info = s.ecxt_param_list_info; this.ecxt_aggvalues = s.ecxt_aggvalues; this.ecxt_aggnulls = s.ecxt_aggnulls; this.caseValue_datum = s.caseValue_datum; this.caseValue_isNull = s.caseValue_isNull; this.domainValue_datum = s.domainValue_datum; this.domainValue_isNull = s.domainValue_isNull; this.ecxt_oldtuple = s.ecxt_oldtuple; this.ecxt_newtuple = s.ecxt_newtuple; this.ecxt_estate = s.ecxt_estate; this.ecxt_callbacks = s.ecxt_callbacks; }
  $clear(): void { this.type = 0; this.ecxt_scantuple = null; this.ecxt_innertuple = null; this.ecxt_outertuple = null; this.ecxt_per_query_memory = null; this.ecxt_per_tuple_memory = null; this.ecxt_param_exec_vals = null; this.ecxt_param_list_info = null; this.ecxt_aggvalues = null; this.ecxt_aggnulls = null; this.caseValue_datum = 0; this.caseValue_isNull = false; this.domainValue_datum = 0; this.domainValue_isNull = false; this.ecxt_oldtuple = null; this.ecxt_newtuple = null; this.ecxt_estate = null; this.ecxt_callbacks = null; }
  static at(p: ExprContext, i: number): ExprContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["type", 0, "e32", 0], ["ecxt_scantuple", 8, "ptr", 0], ["ecxt_innertuple", 16, "ptr", 0], ["ecxt_outertuple", 24, "ptr", 0], ["ecxt_per_query_memory", 32, "ptr", 0], ["ecxt_per_tuple_memory", 40, "ptr", 0], ["ecxt_param_exec_vals", 48, "ptr", 0], ["ecxt_param_list_info", 56, "ptr", 0], ["ecxt_aggvalues", 64, "ptr", 0], ["ecxt_aggnulls", 72, "ptr", 0], ["caseValue_datum", 80, "datum", 0], ["caseValue_isNull", 88, "bool", 0], ["domainValue_datum", 96, "datum", 0], ["domainValue_isNull", 104, "bool", 0], ["ecxt_oldtuple", 112, "ptr", 0], ["ecxt_newtuple", 120, "ptr", 0], ["ecxt_estate", 128, "ptr", 0], ["ecxt_callbacks", 136, "ptr", 0]];
}

/**
 * When calling a function that might return a set (multiple rows),
 * a node of this type is passed as fcinfo->resultinfo to allow
 * return status to be passed back.  A function returning set should
 * raise an error if no such resultinfo is provided.
 */
export class ReturnSetInfo extends Struct {
  type: NodeTag = 0;
  /** context function is being called in */
  econtext: ExprContext = null;
  /** tuple descriptor expected by caller */
  expectedDesc: TupleDescData = null;
  /** bitmask: return modes caller can handle */
  allowedModes: number = 0;
  /** actual return mode */
  returnMode: SetFunctionReturnMode = 0;
  /** status for ValuePerCall mode */
  isDone: ExprDoneCond = 0;
  /** holds the complete returned tuple set */
  setResult: Tuplestorestate = null;
  /** actual descriptor for returned tuples */
  setDesc: TupleDescData = null;
  $copy(s: any): void { this.type = s.type; this.econtext = s.econtext; this.expectedDesc = s.expectedDesc; this.allowedModes = s.allowedModes; this.returnMode = s.returnMode; this.isDone = s.isDone; this.setResult = s.setResult; this.setDesc = s.setDesc; }
  $clear(): void { this.type = 0; this.econtext = null; this.expectedDesc = null; this.allowedModes = 0; this.returnMode = 0; this.isDone = 0; this.setResult = null; this.setDesc = null; }
  static at(p: ReturnSetInfo, i: number): ReturnSetInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["type", 0, "e32", 0], ["econtext", 8, "ptr", 0], ["expectedDesc", 16, "ptr", 0], ["allowedModes", 24, "i32", 0], ["returnMode", 28, "e32", 0], ["isDone", 32, "e32", 0], ["setResult", 40, "ptr", 0], ["setDesc", 48, "ptr", 0]];
}

/**
 *   ProjectionInfo node information
 *
 *   This is all the information needed to perform projections ---
 *   that is, form new tuples by evaluation of targetlist expressions.
 *   Nodes which need to do projections create one of these.
 *
 *   The target tuple slot is kept in ProjectionInfo->pi_state.resultslot.
 *   ExecProject() evaluates the tlist, forms a tuple, and stores it
 *   in the given slot.  Note that the result will be a "virtual" tuple
 *   unless ExecMaterializeSlot() is then called to force it to be
 *   converted to a physical tuple.  The slot must have a tupledesc
 *   that matches the output of the tlist!
 */
export class ProjectionInfo extends Struct {
  type: NodeTag = 0;
  pi_state: ExprState = new ExprState();
  pi_exprContext: ExprContext = null;
  $copy(s: any): void { this.type = s.type; this.pi_state.$set(s.pi_state); this.pi_exprContext = s.pi_exprContext; }
  $clear(): void { this.type = 0; this.pi_state.$zero(); this.pi_exprContext = null; }
  static at(p: ProjectionInfo, i: number): ProjectionInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["type", 0, "e32", 0], ["pi_state", 8, "obj", 0, () => ExprState], ["pi_exprContext", 128, "ptr", 0]];
}

/**
 *   JunkFilter
 *
 *   This class is used to store information regarding junk attributes.
 *   A junk attribute is an attribute in a tuple that is needed only for
 *   storing intermediate information in the executor, and does not belong
 *   in emitted tuples.  For example, when we do an UPDATE query,
 *   the planner adds a "junk" entry to the targetlist so that the tuples
 *   returned to ExecutePlan() contain an extra attribute: the ctid of
 *   the tuple to be updated.  This is needed to do the update, but we
 *   don't want the ctid to be part of the stored new tuple!  So, we
 *   apply a "junk filter" to remove the junk attributes and form the
 *   real output tuple.  The junkfilter code also provides routines to
 *   extract the values of the junk attribute(s) from the input tuple.
 *
 *   targetList:    the original target list (including junk attributes).
 *   cleanTupType:    the tuple descriptor for the "clean" tuple (with
 *           junk attributes removed).
 *   cleanMap:      A map with the correspondence between the non-junk
 *           attribute numbers of the "original" tuple and the
 *           attribute numbers of the "clean" tuple.
 *   resultSlot:    tuple slot used to hold cleaned tuple.
 */
export class JunkFilter extends Struct {
  type: NodeTag = 0;
  jf_targetList: List = null;
  jf_cleanTupType: TupleDescData = null;
  jf_cleanMap: Arr<AttrNumber> = null;
  jf_resultSlot: TupleTableSlot = null;
  $copy(s: any): void { this.type = s.type; this.jf_targetList = s.jf_targetList; this.jf_cleanTupType = s.jf_cleanTupType; this.jf_cleanMap = s.jf_cleanMap; this.jf_resultSlot = s.jf_resultSlot; }
  $clear(): void { this.type = 0; this.jf_targetList = null; this.jf_cleanTupType = null; this.jf_cleanMap = null; this.jf_resultSlot = null; }
  static at(p: JunkFilter, i: number): JunkFilter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["jf_targetList", 8, "ptr", 0], ["jf_cleanTupType", 16, "ptr", 0], ["jf_cleanMap", 24, "ptr", 0], ["jf_resultSlot", 32, "ptr", 0]];
}

/**
 * OnConflictActionState
 *
 * Executor state of an ON CONFLICT DO SELECT/UPDATE operation.
 */
export class OnConflictActionState extends Struct {
  type: NodeTag = 0;
  /** slot to store existing target tuple in */
  oc_Existing: TupleTableSlot = null;
  /** CONFLICT ... SET ... projection target */
  oc_ProjSlot: TupleTableSlot = null;
  /** for ON CONFLICT DO UPDATE SET */
  oc_ProjInfo: ProjectionInfo = null;
  /** lock strength for DO SELECT */
  oc_LockStrength: LockClauseStrength = 0;
  /** state for the WHERE clause */
  oc_WhereClause: ExprState = null;
  $copy(s: any): void { this.type = s.type; this.oc_Existing = s.oc_Existing; this.oc_ProjSlot = s.oc_ProjSlot; this.oc_ProjInfo = s.oc_ProjInfo; this.oc_LockStrength = s.oc_LockStrength; this.oc_WhereClause = s.oc_WhereClause; }
  $clear(): void { this.type = 0; this.oc_Existing = null; this.oc_ProjSlot = null; this.oc_ProjInfo = null; this.oc_LockStrength = 0; this.oc_WhereClause = null; }
  static at(p: OnConflictActionState, i: number): OnConflictActionState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["oc_Existing", 8, "ptr", 0], ["oc_ProjSlot", 16, "ptr", 0], ["oc_ProjInfo", 24, "ptr", 0], ["oc_LockStrength", 32, "e32", 0], ["oc_WhereClause", 40, "ptr", 0]];
}

/**
 *  MergeActionState information
 *
 * Executor state for a MERGE action.
 */
export class MergeActionState extends Struct {
  type: NodeTag = 0;
  /** associated MergeAction node */
  mas_action: MergeAction = null;
  mas_proj: ProjectionInfo = null;
  /** WHEN [NOT] MATCHED AND conditions */
  mas_whenqual: ExprState = null;
  $copy(s: any): void { this.type = s.type; this.mas_action = s.mas_action; this.mas_proj = s.mas_proj; this.mas_whenqual = s.mas_whenqual; }
  $clear(): void { this.type = 0; this.mas_action = null; this.mas_proj = null; this.mas_whenqual = null; }
  static at(p: MergeActionState, i: number): MergeActionState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["mas_action", 8, "ptr", 0], ["mas_proj", 16, "ptr", 0], ["mas_whenqual", 24, "ptr", 0]];
}

/**
 * ResultRelInfo
 *
 * Whenever we update an existing relation, we have to update indexes on the
 * relation, and perhaps also fire triggers.  ResultRelInfo holds all the
 * information needed about a result relation, including indexes.
 *
 * Normally, a ResultRelInfo refers to a table that is in the query's range
 * table; then ri_RangeTableIndex is the RT index and ri_RelationDesc is
 * just a copy of the relevant es_relations[] entry.  However, in some
 * situations we create ResultRelInfos for relations that are not in the
 * range table, namely for targets of tuple routing in a partitioned table,
 * and when firing triggers in tables other than the target tables (See
 * ExecGetTriggerResultRel).  In these situations, ri_RangeTableIndex is 0
 * and ri_RelationDesc is a separately-opened relcache pointer that needs to
 * be separately closed.
 */
export class ResultRelInfo extends Struct {
  type: NodeTag = 0;
  ri_RangeTableIndex: Index = 0;
  ri_RelationDesc: RelationData = null;
  ri_NumIndices: number = 0;
  ri_IndexRelationDescs: Arr<RelationData> = null;
  ri_IndexRelationInfo: Arr<IndexInfo> = null;
  ri_RowIdAttNo: AttrNumber = 0;
  ri_extraUpdatedCols: Bitmapset = null;
  ri_extraUpdatedCols_valid: boolean = false;
  ri_projectNew: ProjectionInfo = null;
  ri_newTupleSlot: TupleTableSlot = null;
  ri_oldTupleSlot: TupleTableSlot = null;
  ri_projectNewInfoValid: boolean = false;
  ri_needLockTagTuple: boolean = false;
  ri_TrigDesc: TriggerDesc = null;
  ri_TrigFunctions: FmgrInfo = null;
  ri_TrigWhenExprs: Arr<ExprState> = null;
  ri_TrigInstrument: TriggerInstrumentation = null;
  /** for trigger output tuples */
  ri_ReturningSlot: TupleTableSlot = null;
  /** for a trigger's old tuple */
  ri_TrigOldSlot: TupleTableSlot = null;
  /** for a trigger's new tuple */
  ri_TrigNewSlot: TupleTableSlot = null;
  /** for RETURNING OLD/NEW */
  ri_AllNullSlot: TupleTableSlot = null;
  ri_FdwRoutine: FdwRoutine = null;
  ri_FdwState: any = null;
  ri_usesFdwDirectModify: boolean = false;
  /** number of slots in the array */
  ri_NumSlots: number = 0;
  /** number of initialized slots */
  ri_NumSlotsInitialized: number = 0;
  /** max slots inserted in a single batch */
  ri_BatchSize: number = 0;
  /** input tuples for batch insert */
  ri_Slots: Arr<TupleTableSlot> = null;
  ri_PlanSlots: Arr<TupleTableSlot> = null;
  ri_WithCheckOptions: List = null;
  ri_WithCheckOptionExprs: List = null;
  ri_CheckConstraintExprs: Arr<ExprState> = null;
  ri_GenVirtualNotNullConstraintExprs: Arr<ExprState> = null;
  ri_GeneratedExprsI: Arr<ExprState> = null;
  ri_GeneratedExprsU: Arr<ExprState> = null;
  ri_NumGeneratedNeededI: number = 0;
  ri_NumGeneratedNeededU: number = 0;
  ri_returningList: List = null;
  ri_projectReturning: ProjectionInfo = null;
  ri_onConflictArbiterIndexes: List = null;
  ri_onConflict: OnConflictActionState = null;
  ri_MergeActions: Arr<List> = newArray(3, null);
  ri_MergeJoinCondition: ExprState = null;
  ri_PartitionCheckExpr: ExprState = null;
  ri_ChildToRootMap: TupleConversionMap = null;
  ri_ChildToRootMapValid: boolean = false;
  ri_RootToChildMap: TupleConversionMap = null;
  ri_RootToChildMapValid: boolean = false;
  ri_RootResultRelInfo: ResultRelInfo = null;
  ri_PartitionTupleSlot: TupleTableSlot = null;
  ri_CopyMultiInsertBuffer: CopyMultiInsertBuffer = null;
  ri_ancestorResultRels: List = null;
  $copy(s: any): void { this.type = s.type; this.ri_RangeTableIndex = s.ri_RangeTableIndex; this.ri_RelationDesc = s.ri_RelationDesc; this.ri_NumIndices = s.ri_NumIndices; this.ri_IndexRelationDescs = s.ri_IndexRelationDescs; this.ri_IndexRelationInfo = s.ri_IndexRelationInfo; this.ri_RowIdAttNo = s.ri_RowIdAttNo; this.ri_extraUpdatedCols = s.ri_extraUpdatedCols; this.ri_extraUpdatedCols_valid = s.ri_extraUpdatedCols_valid; this.ri_projectNew = s.ri_projectNew; this.ri_newTupleSlot = s.ri_newTupleSlot; this.ri_oldTupleSlot = s.ri_oldTupleSlot; this.ri_projectNewInfoValid = s.ri_projectNewInfoValid; this.ri_needLockTagTuple = s.ri_needLockTagTuple; this.ri_TrigDesc = s.ri_TrigDesc; this.ri_TrigFunctions = s.ri_TrigFunctions; this.ri_TrigWhenExprs = s.ri_TrigWhenExprs; this.ri_TrigInstrument = s.ri_TrigInstrument; this.ri_ReturningSlot = s.ri_ReturningSlot; this.ri_TrigOldSlot = s.ri_TrigOldSlot; this.ri_TrigNewSlot = s.ri_TrigNewSlot; this.ri_AllNullSlot = s.ri_AllNullSlot; this.ri_FdwRoutine = s.ri_FdwRoutine; this.ri_FdwState = s.ri_FdwState; this.ri_usesFdwDirectModify = s.ri_usesFdwDirectModify; this.ri_NumSlots = s.ri_NumSlots; this.ri_NumSlotsInitialized = s.ri_NumSlotsInitialized; this.ri_BatchSize = s.ri_BatchSize; this.ri_Slots = s.ri_Slots; this.ri_PlanSlots = s.ri_PlanSlots; this.ri_WithCheckOptions = s.ri_WithCheckOptions; this.ri_WithCheckOptionExprs = s.ri_WithCheckOptionExprs; this.ri_CheckConstraintExprs = s.ri_CheckConstraintExprs; this.ri_GenVirtualNotNullConstraintExprs = s.ri_GenVirtualNotNullConstraintExprs; this.ri_GeneratedExprsI = s.ri_GeneratedExprsI; this.ri_GeneratedExprsU = s.ri_GeneratedExprsU; this.ri_NumGeneratedNeededI = s.ri_NumGeneratedNeededI; this.ri_NumGeneratedNeededU = s.ri_NumGeneratedNeededU; this.ri_returningList = s.ri_returningList; this.ri_projectReturning = s.ri_projectReturning; this.ri_onConflictArbiterIndexes = s.ri_onConflictArbiterIndexes; this.ri_onConflict = s.ri_onConflict; setArr(this.ri_MergeActions, s.ri_MergeActions, 3); this.ri_MergeJoinCondition = s.ri_MergeJoinCondition; this.ri_PartitionCheckExpr = s.ri_PartitionCheckExpr; this.ri_ChildToRootMap = s.ri_ChildToRootMap; this.ri_ChildToRootMapValid = s.ri_ChildToRootMapValid; this.ri_RootToChildMap = s.ri_RootToChildMap; this.ri_RootToChildMapValid = s.ri_RootToChildMapValid; this.ri_RootResultRelInfo = s.ri_RootResultRelInfo; this.ri_PartitionTupleSlot = s.ri_PartitionTupleSlot; this.ri_CopyMultiInsertBuffer = s.ri_CopyMultiInsertBuffer; this.ri_ancestorResultRels = s.ri_ancestorResultRels; }
  $clear(): void { this.type = 0; this.ri_RangeTableIndex = 0; this.ri_RelationDesc = null; this.ri_NumIndices = 0; this.ri_IndexRelationDescs = null; this.ri_IndexRelationInfo = null; this.ri_RowIdAttNo = 0; this.ri_extraUpdatedCols = null; this.ri_extraUpdatedCols_valid = false; this.ri_projectNew = null; this.ri_newTupleSlot = null; this.ri_oldTupleSlot = null; this.ri_projectNewInfoValid = false; this.ri_needLockTagTuple = false; this.ri_TrigDesc = null; this.ri_TrigFunctions = null; this.ri_TrigWhenExprs = null; this.ri_TrigInstrument = null; this.ri_ReturningSlot = null; this.ri_TrigOldSlot = null; this.ri_TrigNewSlot = null; this.ri_AllNullSlot = null; this.ri_FdwRoutine = null; this.ri_FdwState = null; this.ri_usesFdwDirectModify = false; this.ri_NumSlots = 0; this.ri_NumSlotsInitialized = 0; this.ri_BatchSize = 0; this.ri_Slots = null; this.ri_PlanSlots = null; this.ri_WithCheckOptions = null; this.ri_WithCheckOptionExprs = null; this.ri_CheckConstraintExprs = null; this.ri_GenVirtualNotNullConstraintExprs = null; this.ri_GeneratedExprsI = null; this.ri_GeneratedExprsU = null; this.ri_NumGeneratedNeededI = 0; this.ri_NumGeneratedNeededU = 0; this.ri_returningList = null; this.ri_projectReturning = null; this.ri_onConflictArbiterIndexes = null; this.ri_onConflict = null; zeroArr(this.ri_MergeActions, "ptr", 3, null); this.ri_MergeJoinCondition = null; this.ri_PartitionCheckExpr = null; this.ri_ChildToRootMap = null; this.ri_ChildToRootMapValid = false; this.ri_RootToChildMap = null; this.ri_RootToChildMapValid = false; this.ri_RootResultRelInfo = null; this.ri_PartitionTupleSlot = null; this.ri_CopyMultiInsertBuffer = null; this.ri_ancestorResultRels = null; }
  static at(p: ResultRelInfo, i: number): ResultRelInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 400;
  static $layout: Layout = [["type", 0, "e32", 0], ["ri_RangeTableIndex", 4, "u32", 0], ["ri_RelationDesc", 8, "ptr", 0], ["ri_NumIndices", 16, "i32", 0], ["ri_IndexRelationDescs", 24, "ptr", 0], ["ri_IndexRelationInfo", 32, "ptr", 0], ["ri_RowIdAttNo", 40, "i16", 0], ["ri_extraUpdatedCols", 48, "ptr", 0], ["ri_extraUpdatedCols_valid", 56, "bool", 0], ["ri_projectNew", 64, "ptr", 0], ["ri_newTupleSlot", 72, "ptr", 0], ["ri_oldTupleSlot", 80, "ptr", 0], ["ri_projectNewInfoValid", 88, "bool", 0], ["ri_needLockTagTuple", 89, "bool", 0], ["ri_TrigDesc", 96, "ptr", 0], ["ri_TrigFunctions", 104, "ptr", 0], ["ri_TrigWhenExprs", 112, "ptr", 0], ["ri_TrigInstrument", 120, "ptr", 0], ["ri_ReturningSlot", 128, "ptr", 0], ["ri_TrigOldSlot", 136, "ptr", 0], ["ri_TrigNewSlot", 144, "ptr", 0], ["ri_AllNullSlot", 152, "ptr", 0], ["ri_FdwRoutine", 160, "ptr", 0], ["ri_FdwState", 168, "ptr", 0], ["ri_usesFdwDirectModify", 176, "bool", 0], ["ri_NumSlots", 180, "i32", 0], ["ri_NumSlotsInitialized", 184, "i32", 0], ["ri_BatchSize", 188, "i32", 0], ["ri_Slots", 192, "ptr", 0], ["ri_PlanSlots", 200, "ptr", 0], ["ri_WithCheckOptions", 208, "ptr", 0], ["ri_WithCheckOptionExprs", 216, "ptr", 0], ["ri_CheckConstraintExprs", 224, "ptr", 0], ["ri_GenVirtualNotNullConstraintExprs", 232, "ptr", 0], ["ri_GeneratedExprsI", 240, "ptr", 0], ["ri_GeneratedExprsU", 248, "ptr", 0], ["ri_NumGeneratedNeededI", 256, "i32", 0], ["ri_NumGeneratedNeededU", 260, "i32", 0], ["ri_returningList", 264, "ptr", 0], ["ri_projectReturning", 272, "ptr", 0], ["ri_onConflictArbiterIndexes", 280, "ptr", 0], ["ri_onConflict", 288, "ptr", 0], ["ri_MergeActions", 296, "ptr[]", 3], ["ri_MergeJoinCondition", 320, "ptr", 0], ["ri_PartitionCheckExpr", 328, "ptr", 0], ["ri_ChildToRootMap", 336, "ptr", 0], ["ri_ChildToRootMapValid", 344, "bool", 0], ["ri_RootToChildMap", 352, "ptr", 0], ["ri_RootToChildMapValid", 360, "bool", 0], ["ri_RootResultRelInfo", 368, "ptr", 0], ["ri_PartitionTupleSlot", 376, "ptr", 0], ["ri_CopyMultiInsertBuffer", 384, "ptr", 0], ["ri_ancestorResultRels", 392, "ptr", 0]];
}

/**
 *   AsyncRequest
 *
 * State for an asynchronous tuple request.
 */
export class AsyncRequest extends Struct {
  /** Node that wants a tuple */
  requestor: PlanState = null;
  /** Node from which a tuple is wanted */
  requestee: PlanState = null;
  /** Scratch space for requestor */
  request_index: number = 0;
  /** Callback is needed */
  callback_pending: boolean = false;
  /** Request complete, result valid */
  request_complete: boolean = false;
  result: TupleTableSlot = null;
  $copy(s: any): void { this.requestor = s.requestor; this.requestee = s.requestee; this.request_index = s.request_index; this.callback_pending = s.callback_pending; this.request_complete = s.request_complete; this.result = s.result; }
  $clear(): void { this.requestor = null; this.requestee = null; this.request_index = 0; this.callback_pending = false; this.request_complete = false; this.result = null; }
  static at(p: AsyncRequest, i: number): AsyncRequest { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["requestor", 0, "ptr", 0], ["requestee", 8, "ptr", 0], ["request_index", 16, "i32", 0], ["callback_pending", 20, "bool", 0], ["request_complete", 21, "bool", 0], ["result", 24, "ptr", 0]];
}

/**
 *   EState information
 *
 * Working state for an Executor invocation
 */
export class EState extends Struct {
  type: NodeTag = 0;
  /** current scan direction */
  es_direction: ScanDirection = 0;
  /** time qual to use */
  es_snapshot: SnapshotData = null;
  /** crosscheck time qual for RI */
  es_crosscheck_snapshot: SnapshotData = null;
  /** List of RangeTblEntry */
  es_range_table: List = null;
  /** size of the range table arrays */
  es_range_table_size: Index = 0;
  es_relations: Arr<RelationData> = null;
  es_rowmarks: Arr<ExecRowMark> = null;
  /** List of RTEPermissionInfo */
  es_rteperminfos: List = null;
  /** link to top of plan tree */
  es_plannedstmt: PlannedStmt = null;
  /** List of PartitionPruneInfo */
  es_part_prune_infos: List = null;
  /** List of PartitionPruneState */
  es_part_prune_states: List = null;
  /** List of Bitmapset */
  es_part_prune_results: List = null;
  es_unpruned_relids: Bitmapset = null;
  /** Source text from QueryDesc */
  es_sourceText: Ptr = null;
  /** top-level junk filter, if any */
  es_junkFilter: JunkFilter = null;
  es_output_cid: CommandId = 0;
  es_result_relations: Arr<ResultRelInfo> = null;
  es_opened_result_relations: List = null;
  /** for PartitionDesc lookup */
  es_partition_directory: PartitionDirectoryData = null;
  es_tuple_routing_result_relations: List = null;
  /** trigger-only ResultRelInfos */
  es_trig_target_relations: List = null;
  /** values of external params */
  es_param_list_info: ParamListInfoData = null;
  /** values of internal params */
  es_param_exec_vals: ParamExecData = null;
  /** query environment */
  es_queryEnv: QueryEnvironment = null;
  /** per-query context in which EState lives */
  es_query_cxt: MemoryContextData = null;
  /** List of TupleTableSlots */
  es_tupleTable$v: List = null;
  es_tupleTable$p: Arr<List> = null;
  get es_tupleTable(): List { const p = this.es_tupleTable$p; return p === null ? this.es_tupleTable$v : p[0]; }
  set es_tupleTable(v: List) { const p = this.es_tupleTable$p; if (p === null) this.es_tupleTable$v = v; else p[0] = v; }
  get es_tupleTable$(): Arr<List> { return (this.es_tupleTable$p ??= fieldBox(this.es_tupleTable$v, "ptr")); }
  es_processed: bigint = 0n;
  es_total_processed: bigint = 0n;
  /** eflags passed to ExecutorStart */
  es_top_eflags: number = 0;
  /** OR of InstrumentOption flags */
  es_instrument: number = 0;
  /** true when ExecutorFinish is done */
  es_finished: boolean = false;
  /** List of ExprContexts within EState */
  es_exprcontexts: List = null;
  /** List of PlanState for SubPlans */
  es_subplanstates: List = null;
  /** List of secondary ModifyTableStates */
  es_auxmodifytables: List = null;
  es_per_tuple_exprcontext: ExprContext = null;
  es_epq_active: EPQState = null;
  /** can we use parallel workers? */
  es_use_parallel_mode: boolean = false;
  es_parallel_workers_to_launch: number = 0;
  es_parallel_workers_launched: number = 0;
  es_query_dsa: dsa_area = null;
  es_jit_flags: number = 0;
  es_jit: JitContext = null;
  es_jit_worker_instr: JitInstrumentation = null;
  es_insert_pending_result_relations: List = null;
  es_insert_pending_modifytables: List = null;
  $copy(s: any): void { this.type = s.type; this.es_direction = s.es_direction; this.es_snapshot = s.es_snapshot; this.es_crosscheck_snapshot = s.es_crosscheck_snapshot; this.es_range_table = s.es_range_table; this.es_range_table_size = s.es_range_table_size; this.es_relations = s.es_relations; this.es_rowmarks = s.es_rowmarks; this.es_rteperminfos = s.es_rteperminfos; this.es_plannedstmt = s.es_plannedstmt; this.es_part_prune_infos = s.es_part_prune_infos; this.es_part_prune_states = s.es_part_prune_states; this.es_part_prune_results = s.es_part_prune_results; this.es_unpruned_relids = s.es_unpruned_relids; this.es_sourceText = s.es_sourceText; this.es_junkFilter = s.es_junkFilter; this.es_output_cid = s.es_output_cid; this.es_result_relations = s.es_result_relations; this.es_opened_result_relations = s.es_opened_result_relations; this.es_partition_directory = s.es_partition_directory; this.es_tuple_routing_result_relations = s.es_tuple_routing_result_relations; this.es_trig_target_relations = s.es_trig_target_relations; this.es_param_list_info = s.es_param_list_info; this.es_param_exec_vals = s.es_param_exec_vals; this.es_queryEnv = s.es_queryEnv; this.es_query_cxt = s.es_query_cxt; this.es_tupleTable = s.es_tupleTable; this.es_processed = s.es_processed; this.es_total_processed = s.es_total_processed; this.es_top_eflags = s.es_top_eflags; this.es_instrument = s.es_instrument; this.es_finished = s.es_finished; this.es_exprcontexts = s.es_exprcontexts; this.es_subplanstates = s.es_subplanstates; this.es_auxmodifytables = s.es_auxmodifytables; this.es_per_tuple_exprcontext = s.es_per_tuple_exprcontext; this.es_epq_active = s.es_epq_active; this.es_use_parallel_mode = s.es_use_parallel_mode; this.es_parallel_workers_to_launch = s.es_parallel_workers_to_launch; this.es_parallel_workers_launched = s.es_parallel_workers_launched; this.es_query_dsa = s.es_query_dsa; this.es_jit_flags = s.es_jit_flags; this.es_jit = s.es_jit; this.es_jit_worker_instr = s.es_jit_worker_instr; this.es_insert_pending_result_relations = s.es_insert_pending_result_relations; this.es_insert_pending_modifytables = s.es_insert_pending_modifytables; }
  $clear(): void { this.type = 0; this.es_direction = 0; this.es_snapshot = null; this.es_crosscheck_snapshot = null; this.es_range_table = null; this.es_range_table_size = 0; this.es_relations = null; this.es_rowmarks = null; this.es_rteperminfos = null; this.es_plannedstmt = null; this.es_part_prune_infos = null; this.es_part_prune_states = null; this.es_part_prune_results = null; this.es_unpruned_relids = null; this.es_sourceText = null; this.es_junkFilter = null; this.es_output_cid = 0; this.es_result_relations = null; this.es_opened_result_relations = null; this.es_partition_directory = null; this.es_tuple_routing_result_relations = null; this.es_trig_target_relations = null; this.es_param_list_info = null; this.es_param_exec_vals = null; this.es_queryEnv = null; this.es_query_cxt = null; this.es_tupleTable = null; this.es_processed = 0n; this.es_total_processed = 0n; this.es_top_eflags = 0; this.es_instrument = 0; this.es_finished = false; this.es_exprcontexts = null; this.es_subplanstates = null; this.es_auxmodifytables = null; this.es_per_tuple_exprcontext = null; this.es_epq_active = null; this.es_use_parallel_mode = false; this.es_parallel_workers_to_launch = 0; this.es_parallel_workers_launched = 0; this.es_query_dsa = null; this.es_jit_flags = 0; this.es_jit = null; this.es_jit_worker_instr = null; this.es_insert_pending_result_relations = null; this.es_insert_pending_modifytables = null; }
  static at(p: EState, i: number): EState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 344;
  static $layout: Layout = [["type", 0, "e32", 0], ["es_direction", 4, "e32", 0], ["es_snapshot", 8, "ptr", 0], ["es_crosscheck_snapshot", 16, "ptr", 0], ["es_range_table", 24, "ptr", 0], ["es_range_table_size", 32, "u32", 0], ["es_relations", 40, "ptr", 0], ["es_rowmarks", 48, "ptr", 0], ["es_rteperminfos", 56, "ptr", 0], ["es_plannedstmt", 64, "ptr", 0], ["es_part_prune_infos", 72, "ptr", 0], ["es_part_prune_states", 80, "ptr", 0], ["es_part_prune_results", 88, "ptr", 0], ["es_unpruned_relids", 96, "ptr", 0], ["es_sourceText", 104, "ptr", 0], ["es_junkFilter", 112, "ptr", 0], ["es_output_cid", 120, "u32", 0], ["es_result_relations", 128, "ptr", 0], ["es_opened_result_relations", 136, "ptr", 0], ["es_partition_directory", 144, "ptr", 0], ["es_tuple_routing_result_relations", 152, "ptr", 0], ["es_trig_target_relations", 160, "ptr", 0], ["es_param_list_info", 168, "ptr", 0], ["es_param_exec_vals", 176, "ptr", 0], ["es_queryEnv", 184, "ptr", 0], ["es_query_cxt", 192, "ptr", 0], ["es_tupleTable", 200, "ptr", 0], ["es_processed", 208, "u64", 0], ["es_total_processed", 216, "u64", 0], ["es_top_eflags", 224, "i32", 0], ["es_instrument", 228, "i32", 0], ["es_finished", 232, "bool", 0], ["es_exprcontexts", 240, "ptr", 0], ["es_subplanstates", 248, "ptr", 0], ["es_auxmodifytables", 256, "ptr", 0], ["es_per_tuple_exprcontext", 264, "ptr", 0], ["es_epq_active", 272, "ptr", 0], ["es_use_parallel_mode", 280, "bool", 0], ["es_parallel_workers_to_launch", 284, "i32", 0], ["es_parallel_workers_launched", 288, "i32", 0], ["es_query_dsa", 296, "ptr", 0], ["es_jit_flags", 304, "i32", 0], ["es_jit", 312, "ptr", 0], ["es_jit_worker_instr", 320, "ptr", 0], ["es_insert_pending_result_relations", 328, "ptr", 0], ["es_insert_pending_modifytables", 336, "ptr", 0]];
}

/**
 * ExecRowMark -
 *    runtime representation of FOR [KEY] UPDATE/SHARE clauses
 *
 * When doing UPDATE/DELETE/MERGE/SELECT FOR [KEY] UPDATE/SHARE, we will have
 * an ExecRowMark for each non-target relation in the query (except inheritance
 * parent RTEs, which can be ignored at runtime).  Virtual relations such as
 * subqueries-in-FROM will have an ExecRowMark with relation == NULL.  See
 * PlanRowMark for details about most of the fields.  In addition to fields
 * directly derived from PlanRowMark, we store an activity flag (to denote
 * inactive children of inheritance trees), curCtid, which is used by the
 * WHERE CURRENT OF code, and ermExtra, which is available for use by the plan
 * node that sources the relation (e.g., for a foreign table the FDW can use
 * ermExtra to hold information).
 *
 * EState->es_rowmarks is an array of these structs, indexed by RT index,
 * with NULLs for irrelevant RT indexes.  es_rowmarks itself is NULL if
 * there are no rowmarks.
 */
export class ExecRowMark extends Struct {
  /** opened and suitably locked relation */
  relation: RelationData = null;
  /** its OID (or InvalidOid, if subquery) */
  relid: Oid = 0;
  /** its range table index */
  rti: Index = 0;
  /** parent range table index, if child */
  prti: Index = 0;
  /** unique identifier for resjunk columns */
  rowmarkId: Index = 0;
  /** see enum in nodes/plannodes.h */
  markType: RowMarkType = 0;
  /** LockingClause's strength, or LCS_NONE */
  strength: LockClauseStrength = 0;
  /** NOWAIT and SKIP LOCKED */
  waitPolicy: LockWaitPolicy = 0;
  /** is this mark relevant for current tuple? */
  ermActive: boolean = false;
  /** ctid of currently locked tuple, if any */
  curCtid: ItemPointerData = ItemPointerData.alloc();
  /** available for use by relation source node */
  ermExtra: any = null;
  $copy(s: any): void { this.relation = s.relation; this.relid = s.relid; this.rti = s.rti; this.prti = s.prti; this.rowmarkId = s.rowmarkId; this.markType = s.markType; this.strength = s.strength; this.waitPolicy = s.waitPolicy; this.ermActive = s.ermActive; this.curCtid.$set(s.curCtid); this.ermExtra = s.ermExtra; }
  $clear(): void { this.relation = null; this.relid = 0; this.rti = 0; this.prti = 0; this.rowmarkId = 0; this.markType = 0; this.strength = 0; this.waitPolicy = 0; this.ermActive = false; memset(this.curCtid, 0, ItemPointerData.$size); this.ermExtra = null; }
  static at(p: ExecRowMark, i: number): ExecRowMark { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["relation", 0, "ptr", 0], ["relid", 8, "u32", 0], ["rti", 12, "u32", 0], ["prti", 16, "u32", 0], ["rowmarkId", 20, "u32", 0], ["markType", 24, "e32", 0], ["strength", 28, "e32", 0], ["waitPolicy", 32, "e32", 0], ["ermActive", 36, "bool", 0], ["curCtid", 38, "mem", 0, () => ItemPointerData], ["ermExtra", 48, "ptr", 0]];
}

/**
 * ExecAuxRowMark -
 *    additional runtime representation of FOR [KEY] UPDATE/SHARE clauses
 *
 * Each LockRows and ModifyTable node keeps a list of the rowmarks it needs to
 * deal with.  In addition to a pointer to the related entry in es_rowmarks,
 * this struct carries the column number(s) of the resjunk columns associated
 * with the rowmark (see comments for PlanRowMark for more detail).
 */
export class ExecAuxRowMark extends Struct {
  /** related entry in es_rowmarks */
  rowmark: ExecRowMark = null;
  /** resno of ctid junk attribute, if any */
  ctidAttNo: AttrNumber = 0;
  /** resno of tableoid junk attribute, if any */
  toidAttNo: AttrNumber = 0;
  /** resno of whole-row junk attribute, if any */
  wholeAttNo: AttrNumber = 0;
  $copy(s: any): void { this.rowmark = s.rowmark; this.ctidAttNo = s.ctidAttNo; this.toidAttNo = s.toidAttNo; this.wholeAttNo = s.wholeAttNo; }
  $clear(): void { this.rowmark = null; this.ctidAttNo = 0; this.toidAttNo = 0; this.wholeAttNo = 0; }
  static at(p: ExecAuxRowMark, i: number): ExecAuxRowMark { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["rowmark", 0, "ptr", 0], ["ctidAttNo", 8, "i16", 0], ["toidAttNo", 10, "i16", 0], ["wholeAttNo", 12, "i16", 0]];
}

/**
 * TupleHashEntryData is a slot in the tuplehash_hash table.  If it's
 * populated, it contains a pointer to a MinimalTuple that can also have
 * associated "additional data".  That's stored in the TupleHashTable's
 * tuplescxt.
 */
export class TupleHashEntryData extends Struct {
  /** -> copy of first tuple in this group */
  firstTuple: MinimalTupleData = null;
  /** what the caller keeps with the group */
  additional: any = null;
  /** hash status */
  status: number = 0;
  /** hash value (cached) */
  hash: number = 0;
  $copy(s: any): void { this.firstTuple = s.firstTuple; this.additional = s.additional; this.status = s.status; this.hash = s.hash; }
  $clear(): void { this.firstTuple = null; this.additional = null; this.status = 0; this.hash = 0; }
  static at(p: TupleHashEntryData, i: number): TupleHashEntryData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["firstTuple", 0, "ptr", 0], ["additional", 8, "ptr", 0], ["status", 16, "u32", 0], ["hash", 20, "u32", 0]];
}

export class TupleHashTableData extends Struct {
  /** underlying simplehash hash table */
  hashtab: tuplehash_hash = null;
  /** number of columns in lookup key */
  numCols: number = 0;
  /** attr numbers of key columns */
  keyColIdx: Arr<AttrNumber> = null;
  /** ExprState for hashing table datatype(s) */
  tab_hash_expr: ExprState = null;
  /** comparator for table datatype(s) */
  tab_eq_func: ExprState = null;
  /** collations for hash and comparison */
  tab_collations: Arr<Oid> = null;
  /** memory context storing hashed tuples */
  tuplescxt: MemoryContextData = null;
  /** context for function evaluations */
  tempcxt: MemoryContextData = null;
  /** size of additional data */
  additionalsize: number = 0;
  /** slot for referencing table entries */
  tableslot: TupleTableSlot = null;
  /** current input tuple's slot */
  inputslot: TupleTableSlot = null;
  /** ExprState for hashing input datatype(s) */
  in_hash_expr: ExprState = null;
  /** comparator for input vs. table */
  cur_eq_func: ExprState = null;
  /** expression context */
  exprcontext: ExprContext = null;
  $copy(s: any): void { this.hashtab = s.hashtab; this.numCols = s.numCols; this.keyColIdx = s.keyColIdx; this.tab_hash_expr = s.tab_hash_expr; this.tab_eq_func = s.tab_eq_func; this.tab_collations = s.tab_collations; this.tuplescxt = s.tuplescxt; this.tempcxt = s.tempcxt; this.additionalsize = s.additionalsize; this.tableslot = s.tableslot; this.inputslot = s.inputslot; this.in_hash_expr = s.in_hash_expr; this.cur_eq_func = s.cur_eq_func; this.exprcontext = s.exprcontext; }
  $clear(): void { this.hashtab = null; this.numCols = 0; this.keyColIdx = null; this.tab_hash_expr = null; this.tab_eq_func = null; this.tab_collations = null; this.tuplescxt = null; this.tempcxt = null; this.additionalsize = 0; this.tableslot = null; this.inputslot = null; this.in_hash_expr = null; this.cur_eq_func = null; this.exprcontext = null; }
  static at(p: TupleHashTableData, i: number): TupleHashTableData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["hashtab", 0, "ptr", 0], ["numCols", 8, "i32", 0], ["keyColIdx", 16, "ptr", 0], ["tab_hash_expr", 24, "ptr", 0], ["tab_eq_func", 32, "ptr", 0], ["tab_collations", 40, "ptr", 0], ["tuplescxt", 48, "ptr", 0], ["tempcxt", 56, "ptr", 0], ["additionalsize", 64, "un64", 0], ["tableslot", 72, "ptr", 0], ["inputslot", 80, "ptr", 0], ["in_hash_expr", 88, "ptr", 0], ["cur_eq_func", 96, "ptr", 0], ["exprcontext", 104, "ptr", 0]];
}

/** WindowFuncExprState node */
export class WindowFuncExprState extends Struct {
  type: NodeTag = 0;
  /** expression plan node */
  wfunc: WindowFunc = null;
  /** ExprStates for argument expressions */
  args: List = null;
  /** FILTER expression */
  aggfilter: ExprState = null;
  /** ID number for wfunc within its plan node */
  wfuncno: number = 0;
  $copy(s: any): void { this.type = s.type; this.wfunc = s.wfunc; this.args = s.args; this.aggfilter = s.aggfilter; this.wfuncno = s.wfuncno; }
  $clear(): void { this.type = 0; this.wfunc = null; this.args = null; this.aggfilter = null; this.wfuncno = 0; }
  static at(p: WindowFuncExprState, i: number): WindowFuncExprState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["wfunc", 8, "ptr", 0], ["args", 16, "ptr", 0], ["aggfilter", 24, "ptr", 0], ["wfuncno", 32, "i32", 0]];
}

/**
 *   SetExprState node
 *
 * State for evaluating a potentially set-returning expression (like FuncExpr
 * or OpExpr).  In some cases, like some of the expressions in ROWS FROM(...)
 * the expression might not be a SRF, but nonetheless it uses the same
 * machinery as SRFs; it will be treated as a SRF returning a single row.
 */
export class SetExprState extends Struct {
  type: NodeTag = 0;
  /** expression plan node */
  expr: Expr = null;
  /** ExprStates for argument expressions */
  args: List = null;
  elidedFuncState: ExprState = null;
  func: FmgrInfo = new FmgrInfo();
  funcResultStore: Tuplestorestate = null;
  funcResultSlot: TupleTableSlot = null;
  funcResultDesc: TupleDescData = null;
  /** valid when funcResultDesc isn't NULL */
  funcReturnsTuple: boolean = false;
  funcReturnsSet: boolean = false;
  setArgsValid: boolean = false;
  /** a shutdown callback is registered */
  shutdown_reg: boolean = false;
  fcinfo: FunctionCallInfoBaseData = null;
  $copy(s: any): void { this.type = s.type; this.expr = s.expr; this.args = s.args; this.elidedFuncState = s.elidedFuncState; this.func.$set(s.func); this.funcResultStore = s.funcResultStore; this.funcResultSlot = s.funcResultSlot; this.funcResultDesc = s.funcResultDesc; this.funcReturnsTuple = s.funcReturnsTuple; this.funcReturnsSet = s.funcReturnsSet; this.setArgsValid = s.setArgsValid; this.shutdown_reg = s.shutdown_reg; this.fcinfo = s.fcinfo; }
  $clear(): void { this.type = 0; this.expr = null; this.args = null; this.elidedFuncState = null; this.func.$zero(); this.funcResultStore = null; this.funcResultSlot = null; this.funcResultDesc = null; this.funcReturnsTuple = false; this.funcReturnsSet = false; this.setArgsValid = false; this.shutdown_reg = false; this.fcinfo = null; }
  static at(p: SetExprState, i: number): SetExprState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["type", 0, "e32", 0], ["expr", 8, "ptr", 0], ["args", 16, "ptr", 0], ["elidedFuncState", 24, "ptr", 0], ["func", 32, "obj", 0, () => FmgrInfo], ["funcResultStore", 80, "ptr", 0], ["funcResultSlot", 88, "ptr", 0], ["funcResultDesc", 96, "ptr", 0], ["funcReturnsTuple", 104, "bool", 0], ["funcReturnsSet", 105, "bool", 0], ["setArgsValid", 106, "bool", 0], ["shutdown_reg", 107, "bool", 0], ["fcinfo", 112, "ptr", 0]];
}

/** SubPlanState node */
export class SubPlanState extends Struct {
  type: NodeTag = 0;
  /** expression plan node */
  subplan: SubPlan = null;
  /** subselect plan's state tree */
  planstate: PlanState = null;
  /** parent plan node's state tree */
  parent: PlanState = null;
  /** state of combining expression */
  testexpr: ExprState = null;
  /** copy of most recent tuple from subplan */
  curTuple: HeapTupleData = null;
  /** most recent array from ARRAY() subplan */
  curArray: Datum = 0;
  /** subselect desc after projection */
  descRight: TupleDescData = null;
  /** for projecting lefthand exprs */
  projLeft: ProjectionInfo = null;
  /** for projecting subselect output */
  projRight: ProjectionInfo = null;
  /** hash table for no-nulls subselect rows */
  hashtable: TupleHashTableData = null;
  /** hash table for rows with null(s) */
  hashnulls: TupleHashTableData = null;
  /** true if hashtable is not empty */
  havehashrows: boolean = false;
  /** true if hashnulls is not empty */
  havenullrows: boolean = false;
  /** hash tables must be rebuilt before use */
  hashtablestale: boolean = false;
  /** context containing hash tables' tuples */
  tuplesContext: MemoryContextData = null;
  /** econtext for computing inner tuples */
  innerecontext: ExprContext = null;
  /** number of columns being hashed */
  numCols: number = 0;
  /** control data for hash tables */
  keyColIdx: Arr<AttrNumber> = null;
  tab_eq_funcoids: Arr<Oid> = null;
  /** collations for hash and comparison */
  tab_collations: Arr<Oid> = null;
  /** hash functions for table datatype(s) */
  tab_hash_funcs: FmgrInfo = null;
  /** hash expr for lefthand datatype(s) */
  lhs_hash_expr: ExprState = null;
  /** equality functions for LHS vs. table */
  cur_eq_funcs: FmgrInfo = null;
  /** equality comparator for LHS vs. table */
  cur_eq_comp: ExprState = null;
  $copy(s: any): void { this.type = s.type; this.subplan = s.subplan; this.planstate = s.planstate; this.parent = s.parent; this.testexpr = s.testexpr; this.curTuple = s.curTuple; this.curArray = s.curArray; this.descRight = s.descRight; this.projLeft = s.projLeft; this.projRight = s.projRight; this.hashtable = s.hashtable; this.hashnulls = s.hashnulls; this.havehashrows = s.havehashrows; this.havenullrows = s.havenullrows; this.hashtablestale = s.hashtablestale; this.tuplesContext = s.tuplesContext; this.innerecontext = s.innerecontext; this.numCols = s.numCols; this.keyColIdx = s.keyColIdx; this.tab_eq_funcoids = s.tab_eq_funcoids; this.tab_collations = s.tab_collations; this.tab_hash_funcs = s.tab_hash_funcs; this.lhs_hash_expr = s.lhs_hash_expr; this.cur_eq_funcs = s.cur_eq_funcs; this.cur_eq_comp = s.cur_eq_comp; }
  $clear(): void { this.type = 0; this.subplan = null; this.planstate = null; this.parent = null; this.testexpr = null; this.curTuple = null; this.curArray = 0; this.descRight = null; this.projLeft = null; this.projRight = null; this.hashtable = null; this.hashnulls = null; this.havehashrows = false; this.havenullrows = false; this.hashtablestale = false; this.tuplesContext = null; this.innerecontext = null; this.numCols = 0; this.keyColIdx = null; this.tab_eq_funcoids = null; this.tab_collations = null; this.tab_hash_funcs = null; this.lhs_hash_expr = null; this.cur_eq_funcs = null; this.cur_eq_comp = null; }
  static at(p: SubPlanState, i: number): SubPlanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 184;
  static $layout: Layout = [["type", 0, "e32", 0], ["subplan", 8, "ptr", 0], ["planstate", 16, "ptr", 0], ["parent", 24, "ptr", 0], ["testexpr", 32, "ptr", 0], ["curTuple", 40, "ptr", 0], ["curArray", 48, "datum", 0], ["descRight", 56, "ptr", 0], ["projLeft", 64, "ptr", 0], ["projRight", 72, "ptr", 0], ["hashtable", 80, "ptr", 0], ["hashnulls", 88, "ptr", 0], ["havehashrows", 96, "bool", 0], ["havenullrows", 97, "bool", 0], ["hashtablestale", 98, "bool", 0], ["tuplesContext", 104, "ptr", 0], ["innerecontext", 112, "ptr", 0], ["numCols", 120, "i32", 0], ["keyColIdx", 128, "ptr", 0], ["tab_eq_funcoids", 136, "ptr", 0], ["tab_collations", 144, "ptr", 0], ["tab_hash_funcs", 152, "ptr", 0], ["lhs_hash_expr", 160, "ptr", 0], ["cur_eq_funcs", 168, "ptr", 0], ["cur_eq_comp", 176, "ptr", 0]];
}

export class DomainConstraintState extends Struct {
  type: NodeTag = 0;
  /** constraint type */
  constrainttype: DomainConstraintType = 0;
  /** name of constraint (for error msgs) */
  name: Ptr = null;
  /** for CHECK, a boolean expression */
  check_expr: Expr = null;
  /** check_expr's eval state, or NULL */
  check_exprstate: ExprState = null;
  $copy(s: any): void { this.type = s.type; this.constrainttype = s.constrainttype; this.name = s.name; this.check_expr = s.check_expr; this.check_exprstate = s.check_exprstate; }
  $clear(): void { this.type = 0; this.constrainttype = 0; this.name = null; this.check_expr = null; this.check_exprstate = null; }
  static at(p: DomainConstraintState, i: number): DomainConstraintState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["constrainttype", 4, "e32", 0], ["name", 8, "ptr", 0], ["check_expr", 16, "ptr", 0], ["check_exprstate", 24, "ptr", 0]];
}

/**
 * State for JsonExpr evaluation, too big to inline.
 *
 * This contains the information going into and coming out of the
 * EEOP_JSONEXPR_PATH eval step.
 */
export class JsonExprState extends Struct {
  jsexpr: JsonExpr = null;
  formatted_expr: NullableDatum = new NullableDatum();
  pathspec: NullableDatum = new NullableDatum();
  args: List = null;
  error: NullableDatum = new NullableDatum();
  empty: NullableDatum = new NullableDatum();
  jump_empty: number = 0;
  jump_error: number = 0;
  jump_eval_coercion: number = 0;
  jump_end: number = 0;
  input_fcinfo: FunctionCallInfoBaseData = null;
  escontext: ErrorSaveContext = new ErrorSaveContext();
  $copy(s: any): void { this.jsexpr = s.jsexpr; this.formatted_expr.$set(s.formatted_expr); this.pathspec.$set(s.pathspec); this.args = s.args; this.error.$set(s.error); this.empty.$set(s.empty); this.jump_empty = s.jump_empty; this.jump_error = s.jump_error; this.jump_eval_coercion = s.jump_eval_coercion; this.jump_end = s.jump_end; this.input_fcinfo = s.input_fcinfo; this.escontext.$set(s.escontext); }
  $clear(): void { this.jsexpr = null; this.formatted_expr.$zero(); this.pathspec.$zero(); this.args = null; this.error.$zero(); this.empty.$zero(); this.jump_empty = 0; this.jump_error = 0; this.jump_eval_coercion = 0; this.jump_end = 0; this.input_fcinfo = null; this.escontext.$zero(); }
  static at(p: JsonExprState, i: number): JsonExprState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["jsexpr", 0, "ptr", 0], ["formatted_expr", 8, "obj", 0, () => NullableDatum], ["pathspec", 24, "obj", 0, () => NullableDatum], ["args", 40, "ptr", 0], ["error", 48, "obj", 0, () => NullableDatum], ["empty", 64, "obj", 0, () => NullableDatum], ["jump_empty", 80, "i32", 0], ["jump_error", 84, "i32", 0], ["jump_eval_coercion", 88, "i32", 0], ["jump_end", 92, "i32", 0], ["input_fcinfo", 96, "ptr", 0], ["escontext", 104, "obj", 0, () => ErrorSaveContext]];
}

/**
 *   PlanState node
 *
 * We never actually instantiate any PlanState nodes; this is just the common
 * abstract superclass for all PlanState-type nodes.
 */
export class PlanState extends Struct {
  type: NodeTag = 0;
  /** associated Plan node */
  plan: Plan = null;
  state: EState = null;
  /** function to return next tuple */
  ExecProcNode: ExecProcNodeMtd = null;
  ExecProcNodeReal: ExecProcNodeMtd = null;
  instrument: NodeInstrumentation = null;
  worker_instrument: WorkerNodeInstrumentation = null;
  worker_jit_instrument: SharedJitInstrumentation = null;
  /** boolean qual condition */
  qual: ExprState = null;
  /** input plan tree(s) */
  lefttree: PlanState = null;
  righttree: PlanState = null;
  initPlan: List = null;
  /** SubPlanState nodes in my expressions */
  subPlan: List = null;
  /** set of IDs of changed Params */
  chgParam: Bitmapset = null;
  /** node's return type */
  ps_ResultTupleDesc: TupleDescData = null;
  /** slot for my result tuples */
  ps_ResultTupleSlot: TupleTableSlot = null;
  /** node's expression-evaluation context */
  ps_ExprContext: ExprContext = null;
  /** info for doing tuple projection */
  ps_ProjInfo: ProjectionInfo = null;
  /** true if node is async-capable */
  async_capable: boolean = false;
  scandesc: TupleDescData = null;
  scanops: TupleTableSlotOps = null;
  outerops: TupleTableSlotOps = null;
  innerops: TupleTableSlotOps = null;
  resultops: TupleTableSlotOps = null;
  scanopsfixed$v: boolean = false;
  scanopsfixed$p: Arr<boolean> = null;
  get scanopsfixed(): boolean { const p = this.scanopsfixed$p; return p === null ? this.scanopsfixed$v : p[0]; }
  set scanopsfixed(v: boolean) { const p = this.scanopsfixed$p; if (p === null) this.scanopsfixed$v = v; else p[0] = v; }
  get scanopsfixed$(): Arr<boolean> { return (this.scanopsfixed$p ??= fieldBox(this.scanopsfixed$v, "bool")); }
  outeropsfixed$v: boolean = false;
  outeropsfixed$p: Arr<boolean> = null;
  get outeropsfixed(): boolean { const p = this.outeropsfixed$p; return p === null ? this.outeropsfixed$v : p[0]; }
  set outeropsfixed(v: boolean) { const p = this.outeropsfixed$p; if (p === null) this.outeropsfixed$v = v; else p[0] = v; }
  get outeropsfixed$(): Arr<boolean> { return (this.outeropsfixed$p ??= fieldBox(this.outeropsfixed$v, "bool")); }
  inneropsfixed: boolean = false;
  resultopsfixed$v: boolean = false;
  resultopsfixed$p: Arr<boolean> = null;
  get resultopsfixed(): boolean { const p = this.resultopsfixed$p; return p === null ? this.resultopsfixed$v : p[0]; }
  set resultopsfixed(v: boolean) { const p = this.resultopsfixed$p; if (p === null) this.resultopsfixed$v = v; else p[0] = v; }
  get resultopsfixed$(): Arr<boolean> { return (this.resultopsfixed$p ??= fieldBox(this.resultopsfixed$v, "bool")); }
  scanopsset: boolean = false;
  outeropsset: boolean = false;
  inneropsset: boolean = false;
  resultopsset: boolean = false;
  $copy(s: any): void { this.type = s.type; this.plan = s.plan; this.state = s.state; this.ExecProcNode = s.ExecProcNode; this.ExecProcNodeReal = s.ExecProcNodeReal; this.instrument = s.instrument; this.worker_instrument = s.worker_instrument; this.worker_jit_instrument = s.worker_jit_instrument; this.qual = s.qual; this.lefttree = s.lefttree; this.righttree = s.righttree; this.initPlan = s.initPlan; this.subPlan = s.subPlan; this.chgParam = s.chgParam; this.ps_ResultTupleDesc = s.ps_ResultTupleDesc; this.ps_ResultTupleSlot = s.ps_ResultTupleSlot; this.ps_ExprContext = s.ps_ExprContext; this.ps_ProjInfo = s.ps_ProjInfo; this.async_capable = s.async_capable; this.scandesc = s.scandesc; this.scanops = s.scanops; this.outerops = s.outerops; this.innerops = s.innerops; this.resultops = s.resultops; this.scanopsfixed = s.scanopsfixed; this.outeropsfixed = s.outeropsfixed; this.inneropsfixed = s.inneropsfixed; this.resultopsfixed = s.resultopsfixed; this.scanopsset = s.scanopsset; this.outeropsset = s.outeropsset; this.inneropsset = s.inneropsset; this.resultopsset = s.resultopsset; }
  $clear(): void { this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed = false; this.outeropsfixed = false; this.inneropsfixed = false; this.resultopsfixed = false; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; }
  static at(p: PlanState, i: number): PlanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 200;
  static $layout: Layout = [["type", 0, "e32", 0], ["plan", 8, "ptr", 0], ["state", 16, "ptr", 0], ["ExecProcNode", 24, "ptr", 0], ["ExecProcNodeReal", 32, "ptr", 0], ["instrument", 40, "ptr", 0], ["worker_instrument", 48, "ptr", 0], ["worker_jit_instrument", 56, "ptr", 0], ["qual", 64, "ptr", 0], ["lefttree", 72, "ptr", 0], ["righttree", 80, "ptr", 0], ["initPlan", 88, "ptr", 0], ["subPlan", 96, "ptr", 0], ["chgParam", 104, "ptr", 0], ["ps_ResultTupleDesc", 112, "ptr", 0], ["ps_ResultTupleSlot", 120, "ptr", 0], ["ps_ExprContext", 128, "ptr", 0], ["ps_ProjInfo", 136, "ptr", 0], ["async_capable", 144, "bool", 0], ["scandesc", 152, "ptr", 0], ["scanops", 160, "ptr", 0], ["outerops", 168, "ptr", 0], ["innerops", 176, "ptr", 0], ["resultops", 184, "ptr", 0], ["scanopsfixed", 192, "bool", 0], ["outeropsfixed", 193, "bool", 0], ["inneropsfixed", 194, "bool", 0], ["resultopsfixed", 195, "bool", 0], ["scanopsset", 196, "bool", 0], ["outeropsset", 197, "bool", 0], ["inneropsset", 198, "bool", 0], ["resultopsset", 199, "bool", 0]];
}

/**
 * EPQState is state for executing an EvalPlanQual recheck on a candidate
 * tuples e.g. in ModifyTable or LockRows.
 *
 * To execute EPQ a separate EState is created (stored in ->recheckestate),
 * which shares some resources, like the rangetable, with the main query's
 * EState (stored in ->parentestate). The (sub-)tree of the plan that needs to
 * be rechecked (in ->plan), is separately initialized (into
 * ->recheckplanstate), but shares plan nodes with the corresponding nodes in
 * the main query. The scan nodes in that separate executor tree are changed
 * to return only the current tuple of interest for the respective
 * table. Those tuples are either provided by the caller (using
 * EvalPlanQualSlot), and/or found using the rowmark mechanism (non-locking
 * rowmarks by the EPQ machinery itself, locking ones by the caller).
 *
 * While the plan to be checked may be changed using EvalPlanQualSetPlan(),
 * all such plans need to share the same EState.
 */
export class EPQState extends Struct {
  /** main query's EState */
  parentestate: EState = null;
  /** ID of Param to force scan node re-eval */
  epqParam: number = 0;
  /** integer list of RT indexes, or NIL */
  resultRelations: List = null;
  /** tuple table for relsubs_slot */
  tuple_table$v: List = null;
  tuple_table$p: Arr<List> = null;
  get tuple_table(): List { const p = this.tuple_table$p; return p === null ? this.tuple_table$v : p[0]; }
  set tuple_table(v: List) { const p = this.tuple_table$p; if (p === null) this.tuple_table$v = v; else p[0] = v; }
  get tuple_table$(): Arr<List> { return (this.tuple_table$p ??= fieldBox(this.tuple_table$v, "ptr")); }
  relsubs_slot: Arr<TupleTableSlot> = null;
  /** plan tree to be executed */
  plan: Plan = null;
  /** ExecAuxRowMarks (non-locking only) */
  arowMarks: List = null;
  origslot: TupleTableSlot = null;
  /** EState for EPQ execution, see above */
  recheckestate: EState = null;
  relsubs_rowmark: Arr<ExecAuxRowMark> = null;
  relsubs_done: Arr<boolean> = null;
  relsubs_blocked: Arr<boolean> = null;
  /** EPQ specific exec nodes, for ->plan */
  recheckplanstate: PlanState = null;
  $copy(s: any): void { this.parentestate = s.parentestate; this.epqParam = s.epqParam; this.resultRelations = s.resultRelations; this.tuple_table = s.tuple_table; this.relsubs_slot = s.relsubs_slot; this.plan = s.plan; this.arowMarks = s.arowMarks; this.origslot = s.origslot; this.recheckestate = s.recheckestate; this.relsubs_rowmark = s.relsubs_rowmark; this.relsubs_done = s.relsubs_done; this.relsubs_blocked = s.relsubs_blocked; this.recheckplanstate = s.recheckplanstate; }
  $clear(): void { this.parentestate = null; this.epqParam = 0; this.resultRelations = null; this.tuple_table = null; this.relsubs_slot = null; this.plan = null; this.arowMarks = null; this.origslot = null; this.recheckestate = null; this.relsubs_rowmark = null; this.relsubs_done = null; this.relsubs_blocked = null; this.recheckplanstate = null; }
  static at(p: EPQState, i: number): EPQState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["parentestate", 0, "ptr", 0], ["epqParam", 8, "i32", 0], ["resultRelations", 16, "ptr", 0], ["tuple_table", 24, "ptr", 0], ["relsubs_slot", 32, "ptr", 0], ["plan", 40, "ptr", 0], ["arowMarks", 48, "ptr", 0], ["origslot", 56, "ptr", 0], ["recheckestate", 64, "ptr", 0], ["relsubs_rowmark", 72, "ptr", 0], ["relsubs_done", 80, "ptr", 0], ["relsubs_blocked", 88, "ptr", 0], ["recheckplanstate", 96, "ptr", 0]];
}

/** ResultState information */
export class ResultState extends bare(PlanState) {
  resconstantqual: ExprState = null;
  /** are we done? */
  rs_done: boolean = false;
  /** do we need to check the qual? */
  rs_checkqual: boolean = false;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; }
  $copy(s: any): void { super.$copy(s); this.resconstantqual = s.resconstantqual; this.rs_done = s.rs_done; this.rs_checkqual = s.rs_checkqual; }
  $clear(): void { super.$clear(); this.resconstantqual = null; this.rs_done = false; this.rs_checkqual = false; }
  static at(p: ResultState, i: number): ResultState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 216;
  static $layout: Layout = [["resconstantqual", 200, "ptr", 0], ["rs_done", 208, "bool", 0], ["rs_checkqual", 209, "bool", 0]];
}

/**
 *  ProjectSetState information
 *
 * Note: at least one of the "elems" will be a SetExprState; the rest are
 * regular ExprStates.
 */
export class ProjectSetState extends bare(PlanState) {
  /** array of expression states */
  elems: Arr<Node> = null;
  /** array of per-SRF is-done states */
  elemdone: Arr<ExprDoneCond> = null;
  /** length of elemdone[] array */
  nelems: number = 0;
  /** still evaluating srfs in tlist? */
  pending_srf_tuples: boolean = false;
  /** context for SRF arguments */
  argcontext: MemoryContextData = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; }
  $copy(s: any): void { super.$copy(s); this.elems = s.elems; this.elemdone = s.elemdone; this.nelems = s.nelems; this.pending_srf_tuples = s.pending_srf_tuples; this.argcontext = s.argcontext; }
  $clear(): void { super.$clear(); this.elems = null; this.elemdone = null; this.nelems = 0; this.pending_srf_tuples = false; this.argcontext = null; }
  static at(p: ProjectSetState, i: number): ProjectSetState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 232;
  static $layout: Layout = [["elems", 200, "ptr", 0], ["elemdone", 208, "ptr", 0], ["nelems", 216, "i32", 0], ["pending_srf_tuples", 220, "bool", 0], ["argcontext", 224, "ptr", 0]];
}

/** ModifyTableState information */
export class ModifyTableState extends bare(PlanState) {
  /** INSERT, UPDATE, DELETE, or MERGE */
  operation: CmdType = 0;
  /** do we set the command tag/es_processed? */
  canSetTag: boolean = false;
  /** are we done? */
  mt_done: boolean = false;
  /** number of entries in resultRelInfo[] */
  mt_nrels: number = 0;
  /** info about target relation(s) */
  resultRelInfo: ResultRelInfo = null;
  rootResultRelInfo: ResultRelInfo = null;
  /** for evaluating EvalPlanQual rechecks */
  mt_epqstate: EPQState = new EPQState();
  /** do we need to fire stmt triggers? */
  fireBSTriggers: boolean = false;
  /** resno of "tableoid" junk attr */
  mt_resultOidAttno: number = 0;
  /** last-seen value of tableoid */
  mt_lastResultOid: Oid = 0;
  /** corresponding index in resultRelInfo[] */
  mt_lastResultIndex: number = 0;
  /** optional hash table to speed lookups */
  mt_resultOidHash: HTAB = null;
  mt_root_tuple_slot: TupleTableSlot = null;
  mt_partition_tuple_routing: PartitionTupleRouting = null;
  mt_transition_capture: TransitionCaptureState = null;
  mt_oc_transition_capture: TransitionCaptureState = null;
  mt_merge_subcommands: number = 0;
  mt_merge_action: MergeActionState = null;
  mt_merge_pending_not_matched: TupleTableSlot = null;
  mt_merge_inserted: number = 0;
  mt_merge_updated: number = 0;
  mt_merge_deleted: number = 0;
  mt_updateColnosLists: List = null;
  mt_mergeActionLists: List = null;
  mt_mergeJoinConditions: List = null;
  mt_fdwPrivLists: List = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; }
  $copy(s: any): void { super.$copy(s); this.operation = s.operation; this.canSetTag = s.canSetTag; this.mt_done = s.mt_done; this.mt_nrels = s.mt_nrels; this.resultRelInfo = s.resultRelInfo; this.rootResultRelInfo = s.rootResultRelInfo; this.mt_epqstate.$set(s.mt_epqstate); this.fireBSTriggers = s.fireBSTriggers; this.mt_resultOidAttno = s.mt_resultOidAttno; this.mt_lastResultOid = s.mt_lastResultOid; this.mt_lastResultIndex = s.mt_lastResultIndex; this.mt_resultOidHash = s.mt_resultOidHash; this.mt_root_tuple_slot = s.mt_root_tuple_slot; this.mt_partition_tuple_routing = s.mt_partition_tuple_routing; this.mt_transition_capture = s.mt_transition_capture; this.mt_oc_transition_capture = s.mt_oc_transition_capture; this.mt_merge_subcommands = s.mt_merge_subcommands; this.mt_merge_action = s.mt_merge_action; this.mt_merge_pending_not_matched = s.mt_merge_pending_not_matched; this.mt_merge_inserted = s.mt_merge_inserted; this.mt_merge_updated = s.mt_merge_updated; this.mt_merge_deleted = s.mt_merge_deleted; this.mt_updateColnosLists = s.mt_updateColnosLists; this.mt_mergeActionLists = s.mt_mergeActionLists; this.mt_mergeJoinConditions = s.mt_mergeJoinConditions; this.mt_fdwPrivLists = s.mt_fdwPrivLists; }
  $clear(): void { super.$clear(); this.operation = 0; this.canSetTag = false; this.mt_done = false; this.mt_nrels = 0; this.resultRelInfo = null; this.rootResultRelInfo = null; this.mt_epqstate.$zero(); this.fireBSTriggers = false; this.mt_resultOidAttno = 0; this.mt_lastResultOid = 0; this.mt_lastResultIndex = 0; this.mt_resultOidHash = null; this.mt_root_tuple_slot = null; this.mt_partition_tuple_routing = null; this.mt_transition_capture = null; this.mt_oc_transition_capture = null; this.mt_merge_subcommands = 0; this.mt_merge_action = null; this.mt_merge_pending_not_matched = null; this.mt_merge_inserted = 0; this.mt_merge_updated = 0; this.mt_merge_deleted = 0; this.mt_updateColnosLists = null; this.mt_mergeActionLists = null; this.mt_mergeJoinConditions = null; this.mt_fdwPrivLists = null; }
  static at(p: ModifyTableState, i: number): ModifyTableState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 472;
  static $layout: Layout = [["operation", 200, "e32", 0], ["canSetTag", 204, "bool", 0], ["mt_done", 205, "bool", 0], ["mt_nrels", 208, "i32", 0], ["resultRelInfo", 216, "ptr", 0], ["rootResultRelInfo", 224, "ptr", 0], ["mt_epqstate", 232, "obj", 0, () => EPQState], ["fireBSTriggers", 336, "bool", 0], ["mt_resultOidAttno", 340, "i32", 0], ["mt_lastResultOid", 344, "u32", 0], ["mt_lastResultIndex", 348, "i32", 0], ["mt_resultOidHash", 352, "ptr", 0], ["mt_root_tuple_slot", 360, "ptr", 0], ["mt_partition_tuple_routing", 368, "ptr", 0], ["mt_transition_capture", 376, "ptr", 0], ["mt_oc_transition_capture", 384, "ptr", 0], ["mt_merge_subcommands", 392, "i32", 0], ["mt_merge_action", 400, "ptr", 0], ["mt_merge_pending_not_matched", 408, "ptr", 0], ["mt_merge_inserted", 416, "f64", 0], ["mt_merge_updated", 424, "f64", 0], ["mt_merge_deleted", 432, "f64", 0], ["mt_updateColnosLists", 440, "ptr", 0], ["mt_mergeActionLists", 448, "ptr", 0], ["mt_mergeJoinConditions", 456, "ptr", 0], ["mt_fdwPrivLists", 464, "ptr", 0]];
}

export class AppendState extends bare(PlanState) {
  /** array of PlanStates for my inputs */
  appendplans: Arr<PlanState> = null;
  as_nplans: number = 0;
  as_whichplan: number = 0;
  /** false means need to initialize */
  as_begun: boolean = false;
  /** asynchronous plans indexes */
  as_asyncplans: Bitmapset = null;
  /** # of asynchronous plans */
  as_nasyncplans: number = 0;
  /** array of AsyncRequests */
  as_asyncrequests: Arr<AsyncRequest> = null;
  /** unreturned results of async plans */
  as_asyncresults: Arr<TupleTableSlot> = null;
  /** # of valid entries in as_asyncresults */
  as_nasyncresults: number = 0;
  as_syncdone: boolean = false;
  /** # of remaining asynchronous plans */
  as_nasyncremain: number = 0;
  /** asynchronous plans needing a new request */
  as_needrequest: Bitmapset = null;
  as_eventset: WaitEventSet = null;
  as_first_partial_plan: number = 0;
  /** parallel coordination info */
  as_pstate: ParallelAppendState = null;
  /** size of parallel coordination info */
  pstate_len: number = 0;
  as_prune_state: PartitionPruneState = null;
  /** is as_valid_subplans valid? */
  as_valid_subplans_identified: boolean = false;
  as_valid_subplans: Bitmapset = null;
  /** valid asynchronous plans indexes */
  as_valid_asyncplans: Bitmapset = null;
  choose_next_subplan: (a0: AppendState) => boolean = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; }
  $copy(s: any): void { super.$copy(s); this.appendplans = s.appendplans; this.as_nplans = s.as_nplans; this.as_whichplan = s.as_whichplan; this.as_begun = s.as_begun; this.as_asyncplans = s.as_asyncplans; this.as_nasyncplans = s.as_nasyncplans; this.as_asyncrequests = s.as_asyncrequests; this.as_asyncresults = s.as_asyncresults; this.as_nasyncresults = s.as_nasyncresults; this.as_syncdone = s.as_syncdone; this.as_nasyncremain = s.as_nasyncremain; this.as_needrequest = s.as_needrequest; this.as_eventset = s.as_eventset; this.as_first_partial_plan = s.as_first_partial_plan; this.as_pstate = s.as_pstate; this.pstate_len = s.pstate_len; this.as_prune_state = s.as_prune_state; this.as_valid_subplans_identified = s.as_valid_subplans_identified; this.as_valid_subplans = s.as_valid_subplans; this.as_valid_asyncplans = s.as_valid_asyncplans; this.choose_next_subplan = s.choose_next_subplan; }
  $clear(): void { super.$clear(); this.appendplans = null; this.as_nplans = 0; this.as_whichplan = 0; this.as_begun = false; this.as_asyncplans = null; this.as_nasyncplans = 0; this.as_asyncrequests = null; this.as_asyncresults = null; this.as_nasyncresults = 0; this.as_syncdone = false; this.as_nasyncremain = 0; this.as_needrequest = null; this.as_eventset = null; this.as_first_partial_plan = 0; this.as_pstate = null; this.pstate_len = 0; this.as_prune_state = null; this.as_valid_subplans_identified = false; this.as_valid_subplans = null; this.as_valid_asyncplans = null; this.choose_next_subplan = null; }
  static at(p: AppendState, i: number): AppendState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 352;
  static $layout: Layout = [["appendplans", 200, "ptr", 0], ["as_nplans", 208, "i32", 0], ["as_whichplan", 212, "i32", 0], ["as_begun", 216, "bool", 0], ["as_asyncplans", 224, "ptr", 0], ["as_nasyncplans", 232, "i32", 0], ["as_asyncrequests", 240, "ptr", 0], ["as_asyncresults", 248, "ptr", 0], ["as_nasyncresults", 256, "i32", 0], ["as_syncdone", 260, "bool", 0], ["as_nasyncremain", 264, "i32", 0], ["as_needrequest", 272, "ptr", 0], ["as_eventset", 280, "ptr", 0], ["as_first_partial_plan", 288, "i32", 0], ["as_pstate", 296, "ptr", 0], ["pstate_len", 304, "un64", 0], ["as_prune_state", 312, "ptr", 0], ["as_valid_subplans_identified", 320, "bool", 0], ["as_valid_subplans", 328, "ptr", 0], ["as_valid_asyncplans", 336, "ptr", 0], ["choose_next_subplan", 344, "ptr", 0]];
}

/**
 *  MergeAppendState information
 *
 *   nplans      how many plans are in the array
 *   nkeys      number of sort key columns
 *   sortkeys    sort keys in SortSupport representation
 *   slots      current output tuple of each subplan
 *   heap      heap of active tuples
 *   initialized    true if we have fetched first tuple from each subplan
 *   prune_state    details required to allow partitions to be
 *           eliminated from the scan, or NULL if not possible.
 *   valid_subplans  for runtime pruning, valid mergeplans indexes to
 *           scan.
 */
export class MergeAppendState extends bare(PlanState) {
  /** array of PlanStates for my inputs */
  mergeplans: Arr<PlanState> = null;
  ms_nplans: number = 0;
  ms_nkeys: number = 0;
  /** array of length ms_nkeys */
  ms_sortkeys: SortSupportData = null;
  /** array of length ms_nplans */
  ms_slots: Arr<TupleTableSlot> = null;
  /** binary heap of slot indices */
  ms_heap: binaryheap = null;
  /** are subplans started? */
  ms_initialized: boolean = false;
  ms_prune_state: PartitionPruneState = null;
  ms_valid_subplans: Bitmapset = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; }
  $copy(s: any): void { super.$copy(s); this.mergeplans = s.mergeplans; this.ms_nplans = s.ms_nplans; this.ms_nkeys = s.ms_nkeys; this.ms_sortkeys = s.ms_sortkeys; this.ms_slots = s.ms_slots; this.ms_heap = s.ms_heap; this.ms_initialized = s.ms_initialized; this.ms_prune_state = s.ms_prune_state; this.ms_valid_subplans = s.ms_valid_subplans; }
  $clear(): void { super.$clear(); this.mergeplans = null; this.ms_nplans = 0; this.ms_nkeys = 0; this.ms_sortkeys = null; this.ms_slots = null; this.ms_heap = null; this.ms_initialized = false; this.ms_prune_state = null; this.ms_valid_subplans = null; }
  static at(p: MergeAppendState, i: number): MergeAppendState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 264;
  static $layout: Layout = [["mergeplans", 200, "ptr", 0], ["ms_nplans", 208, "i32", 0], ["ms_nkeys", 212, "i32", 0], ["ms_sortkeys", 216, "ptr", 0], ["ms_slots", 224, "ptr", 0], ["ms_heap", 232, "ptr", 0], ["ms_initialized", 240, "bool", 0], ["ms_prune_state", 248, "ptr", 0], ["ms_valid_subplans", 256, "ptr", 0]];
}

/**
 *  RecursiveUnionState information
 *
 *   RecursiveUnionState is used for performing a recursive union.
 *
 *   recursing      T when we're done scanning the non-recursive term
 *   intermediate_empty  T if intermediate_table is currently empty
 *   working_table    working table (to be scanned by recursive term)
 *   intermediate_table  current recursive output (next generation of WT)
 */
export class RecursiveUnionState extends bare(PlanState) {
  recursing: boolean = false;
  intermediate_empty: boolean = false;
  working_table: Tuplestorestate = null;
  intermediate_table: Tuplestorestate = null;
  /** per-grouping-field equality fns */
  eqfuncoids$v: Arr<Oid> = null;
  eqfuncoids$p: Arr<Arr<Oid>> = null;
  get eqfuncoids(): Arr<Oid> { const p = this.eqfuncoids$p; return p === null ? this.eqfuncoids$v : p[0]; }
  set eqfuncoids(v: Arr<Oid>) { const p = this.eqfuncoids$p; if (p === null) this.eqfuncoids$v = v; else p[0] = v; }
  get eqfuncoids$(): Arr<Arr<Oid>> { return (this.eqfuncoids$p ??= fieldBox(this.eqfuncoids$v, "ptr")); }
  /** per-grouping-field hash fns */
  hashfunctions$v: FmgrInfo = null;
  hashfunctions$p: Arr<FmgrInfo> = null;
  get hashfunctions(): FmgrInfo { const p = this.hashfunctions$p; return p === null ? this.hashfunctions$v : p[0]; }
  set hashfunctions(v: FmgrInfo) { const p = this.hashfunctions$p; if (p === null) this.hashfunctions$v = v; else p[0] = v; }
  get hashfunctions$(): Arr<FmgrInfo> { return (this.hashfunctions$p ??= fieldBox(this.hashfunctions$v, "ptr")); }
  /** short-term context for comparisons */
  tempContext: MemoryContextData = null;
  /** hash table for tuples already seen */
  hashtable: TupleHashTableData = null;
  /** context containing hash table's tuples */
  tuplesContext: MemoryContextData = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; }
  $copy(s: any): void { super.$copy(s); this.recursing = s.recursing; this.intermediate_empty = s.intermediate_empty; this.working_table = s.working_table; this.intermediate_table = s.intermediate_table; this.eqfuncoids = s.eqfuncoids; this.hashfunctions = s.hashfunctions; this.tempContext = s.tempContext; this.hashtable = s.hashtable; this.tuplesContext = s.tuplesContext; }
  $clear(): void { super.$clear(); this.recursing = false; this.intermediate_empty = false; this.working_table = null; this.intermediate_table = null; this.eqfuncoids = null; this.hashfunctions = null; this.tempContext = null; this.hashtable = null; this.tuplesContext = null; }
  static at(p: RecursiveUnionState, i: number): RecursiveUnionState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 264;
  static $layout: Layout = [["recursing", 200, "bool", 0], ["intermediate_empty", 201, "bool", 0], ["working_table", 208, "ptr", 0], ["intermediate_table", 216, "ptr", 0], ["eqfuncoids", 224, "ptr", 0], ["hashfunctions", 232, "ptr", 0], ["tempContext", 240, "ptr", 0], ["hashtable", 248, "ptr", 0], ["tuplesContext", 256, "ptr", 0]];
}

/** BitmapAndState information */
export class BitmapAndState extends bare(PlanState) {
  /** array of PlanStates for my inputs */
  bitmapplans: Arr<PlanState> = null;
  /** number of input plans */
  nplans: number = 0;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; }
  $copy(s: any): void { super.$copy(s); this.bitmapplans = s.bitmapplans; this.nplans = s.nplans; }
  $clear(): void { super.$clear(); this.bitmapplans = null; this.nplans = 0; }
  static at(p: BitmapAndState, i: number): BitmapAndState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 216;
  static $layout: Layout = [["bitmapplans", 200, "ptr", 0], ["nplans", 208, "i32", 0]];
}

/** BitmapOrState information */
export class BitmapOrState extends bare(PlanState) {
  /** array of PlanStates for my inputs */
  bitmapplans: Arr<PlanState> = null;
  /** number of input plans */
  nplans: number = 0;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; }
  $copy(s: any): void { super.$copy(s); this.bitmapplans = s.bitmapplans; this.nplans = s.nplans; }
  $clear(): void { super.$clear(); this.bitmapplans = null; this.nplans = 0; }
  static at(p: BitmapOrState, i: number): BitmapOrState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 216;
  static $layout: Layout = [["bitmapplans", 200, "ptr", 0], ["nplans", 208, "i32", 0]];
}

/**
 *  ScanState information
 *
 *   ScanState extends PlanState for node types that represent
 *   scans of an underlying relation.  It can also be used for nodes
 *   that scan the output of an underlying plan node --- in that case,
 *   only ScanTupleSlot is actually useful, and it refers to the tuple
 *   retrieved from the subplan.
 *
 *   currentRelation    relation being scanned (NULL if none)
 *   currentScanDesc    current scan descriptor for scan (NULL if none)
 *   ScanTupleSlot     pointer to slot in tuple table holding scan tuple
 */
export class ScanState extends bare(PlanState) {
  ss_currentRelation: RelationData = null;
  ss_currentScanDesc: TableScanDescData = null;
  ss_ScanTupleSlot: TupleTableSlot = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; }
  $copy(s: any): void { super.$copy(s); this.ss_currentRelation = s.ss_currentRelation; this.ss_currentScanDesc = s.ss_currentScanDesc; this.ss_ScanTupleSlot = s.ss_ScanTupleSlot; }
  $clear(): void { super.$clear(); this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  static at(p: ScanState, i: number): ScanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 224;
  static $layout: Layout = [["ss_currentRelation", 200, "ptr", 0], ["ss_currentScanDesc", 208, "ptr", 0], ["ss_ScanTupleSlot", 216, "ptr", 0]];
}

/** SeqScanState information */
export class SeqScanState extends bare(ScanState) {
  /** size of parallel heap scan descriptor */
  pscan_len: number = 0;
  sinstrument: SharedSeqScanInstrumentation = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.pscan_len = s.pscan_len; this.sinstrument = s.sinstrument; }
  $clear(): void { super.$clear(); this.pscan_len = 0; this.sinstrument = null; }
  static at(p: SeqScanState, i: number): SeqScanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 240;
  static $layout: Layout = [["pscan_len", 224, "un64", 0], ["sinstrument", 232, "ptr", 0]];
}

/** SampleScanState information */
export class SampleScanState extends bare(ScanState) {
  /** expr states for TABLESAMPLE params */
  args: List = null;
  /** expr state for REPEATABLE expr */
  repeatable: ExprState = null;
  /** descriptor for tablesample method */
  tsmroutine: TsmRoutine = null;
  /** tablesample method can keep state here */
  tsm_state: any = null;
  /** use bulkread buffer access strategy? */
  use_bulkread: boolean = false;
  /** use page-at-a-time visibility checking? */
  use_pagemode: boolean = false;
  /** false means need to call BeginSampleScan */
  begun: boolean = false;
  /** random seed */
  seed: number = 0;
  /** number of tuples already returned */
  donetuples: bigint = 0n;
  /** has a block for sampling been determined */
  haveblock: boolean = false;
  /** exhausted all tuples? */
  done: boolean = false;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.args = s.args; this.repeatable = s.repeatable; this.tsmroutine = s.tsmroutine; this.tsm_state = s.tsm_state; this.use_bulkread = s.use_bulkread; this.use_pagemode = s.use_pagemode; this.begun = s.begun; this.seed = s.seed; this.donetuples = s.donetuples; this.haveblock = s.haveblock; this.done = s.done; }
  $clear(): void { super.$clear(); this.args = null; this.repeatable = null; this.tsmroutine = null; this.tsm_state = null; this.use_bulkread = false; this.use_pagemode = false; this.begun = false; this.seed = 0; this.donetuples = 0n; this.haveblock = false; this.done = false; }
  static at(p: SampleScanState, i: number): SampleScanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 280;
  static $layout: Layout = [["args", 224, "ptr", 0], ["repeatable", 232, "ptr", 0], ["tsmroutine", 240, "ptr", 0], ["tsm_state", 248, "ptr", 0], ["use_bulkread", 256, "bool", 0], ["use_pagemode", 257, "bool", 0], ["begun", 258, "bool", 0], ["seed", 260, "u32", 0], ["donetuples", 264, "i64", 0], ["haveblock", 272, "bool", 0], ["done", 273, "bool", 0]];
}

/**
 * These structs store information about index quals that don't have simple
 * constant right-hand sides.  See comments for ExecIndexBuildScanKeys()
 * for discussion.
 */
export class IndexRuntimeKeyInfo extends Struct {
  /** scankey to put value into */
  scan_key: ScanKeyData = null;
  /** expr to evaluate to get value */
  key_expr: ExprState = null;
  /** is expr's result a toastable datatype? */
  key_toastable: boolean = false;
  $copy(s: any): void { this.scan_key = s.scan_key; this.key_expr = s.key_expr; this.key_toastable = s.key_toastable; }
  $clear(): void { this.scan_key = null; this.key_expr = null; this.key_toastable = false; }
  static at(p: IndexRuntimeKeyInfo, i: number): IndexRuntimeKeyInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["scan_key", 0, "ptr", 0], ["key_expr", 8, "ptr", 0], ["key_toastable", 16, "bool", 0]];
}

export class IndexArrayKeyInfo extends Struct {
  /** scankey to put value into */
  scan_key: ScanKeyData = null;
  /** expr to evaluate to get array value */
  array_expr: ExprState = null;
  /** next array element to use */
  next_elem: number = 0;
  /** number of elems in current array value */
  num_elems: number = 0;
  /** array of num_elems Datums */
  elem_values: Arr<Datum> = null;
  /** array of num_elems is-null flags */
  elem_nulls: Arr<boolean> = null;
  $copy(s: any): void { this.scan_key = s.scan_key; this.array_expr = s.array_expr; this.next_elem = s.next_elem; this.num_elems = s.num_elems; this.elem_values = s.elem_values; this.elem_nulls = s.elem_nulls; }
  $clear(): void { this.scan_key = null; this.array_expr = null; this.next_elem = 0; this.num_elems = 0; this.elem_values = null; this.elem_nulls = null; }
  static at(p: IndexArrayKeyInfo, i: number): IndexArrayKeyInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["scan_key", 0, "ptr", 0], ["array_expr", 8, "ptr", 0], ["next_elem", 16, "i32", 0], ["num_elems", 20, "i32", 0], ["elem_values", 24, "ptr", 0], ["elem_nulls", 32, "ptr", 0]];
}

/**
 *  IndexScanState information
 *
 *   indexqualorig     execution state for indexqualorig expressions
 *   indexorderbyorig   execution state for indexorderbyorig expressions
 *   ScanKeys       Skey structures for index quals
 *   NumScanKeys       number of ScanKeys
 *   OrderByKeys       Skey structures for index ordering operators
 *   NumOrderByKeys     number of OrderByKeys
 *   RuntimeKeys       info about Skeys that must be evaluated at runtime
 *   NumRuntimeKeys     number of RuntimeKeys
 *   RuntimeKeysReady   true if runtime Skeys have been computed
 *   RuntimeContext     expr context for evaling runtime Skeys
 *   RelationDesc     index relation descriptor
 *   ScanDesc       index scan descriptor
 *   Instrument       local index scan instrumentation
 *   SharedInfo       parallel worker instrumentation (no leader entry)
 *
 *   ReorderQueue     tuples that need reordering due to re-check
 *   ReachedEnd       have we fetched all tuples from index already?
 *   OrderByValues     values of ORDER BY exprs of last fetched tuple
 *   OrderByNulls     null flags for OrderByValues
 *   SortSupport       for reordering ORDER BY exprs
 *   OrderByTypByVals   is the datatype of order by expression pass-by-value?
 *   OrderByTypLens     typlens of the datatypes of order by expressions
 *   PscanLen       size of parallel index scan descriptor
 */
export class IndexScanState extends bare(ScanState) {
  indexqualorig: ExprState = null;
  indexorderbyorig: List = null;
  iss_ScanKeys$v: ScanKeyData = null;
  iss_ScanKeys$p: Arr<ScanKeyData> = null;
  get iss_ScanKeys(): ScanKeyData { const p = this.iss_ScanKeys$p; return p === null ? this.iss_ScanKeys$v : p[0]; }
  set iss_ScanKeys(v: ScanKeyData) { const p = this.iss_ScanKeys$p; if (p === null) this.iss_ScanKeys$v = v; else p[0] = v; }
  get iss_ScanKeys$(): Arr<ScanKeyData> { return (this.iss_ScanKeys$p ??= fieldBox(this.iss_ScanKeys$v, "ptr")); }
  iss_NumScanKeys$v: number = 0;
  iss_NumScanKeys$p: Arr<number> = null;
  get iss_NumScanKeys(): number { const p = this.iss_NumScanKeys$p; return p === null ? this.iss_NumScanKeys$v : p[0]; }
  set iss_NumScanKeys(v: number) { const p = this.iss_NumScanKeys$p; if (p === null) this.iss_NumScanKeys$v = v; else p[0] = v; }
  get iss_NumScanKeys$(): Arr<number> { return (this.iss_NumScanKeys$p ??= fieldBox(this.iss_NumScanKeys$v, "i32")); }
  iss_OrderByKeys$v: ScanKeyData = null;
  iss_OrderByKeys$p: Arr<ScanKeyData> = null;
  get iss_OrderByKeys(): ScanKeyData { const p = this.iss_OrderByKeys$p; return p === null ? this.iss_OrderByKeys$v : p[0]; }
  set iss_OrderByKeys(v: ScanKeyData) { const p = this.iss_OrderByKeys$p; if (p === null) this.iss_OrderByKeys$v = v; else p[0] = v; }
  get iss_OrderByKeys$(): Arr<ScanKeyData> { return (this.iss_OrderByKeys$p ??= fieldBox(this.iss_OrderByKeys$v, "ptr")); }
  iss_NumOrderByKeys$v: number = 0;
  iss_NumOrderByKeys$p: Arr<number> = null;
  get iss_NumOrderByKeys(): number { const p = this.iss_NumOrderByKeys$p; return p === null ? this.iss_NumOrderByKeys$v : p[0]; }
  set iss_NumOrderByKeys(v: number) { const p = this.iss_NumOrderByKeys$p; if (p === null) this.iss_NumOrderByKeys$v = v; else p[0] = v; }
  get iss_NumOrderByKeys$(): Arr<number> { return (this.iss_NumOrderByKeys$p ??= fieldBox(this.iss_NumOrderByKeys$v, "i32")); }
  iss_RuntimeKeys$v: IndexRuntimeKeyInfo = null;
  iss_RuntimeKeys$p: Arr<IndexRuntimeKeyInfo> = null;
  get iss_RuntimeKeys(): IndexRuntimeKeyInfo { const p = this.iss_RuntimeKeys$p; return p === null ? this.iss_RuntimeKeys$v : p[0]; }
  set iss_RuntimeKeys(v: IndexRuntimeKeyInfo) { const p = this.iss_RuntimeKeys$p; if (p === null) this.iss_RuntimeKeys$v = v; else p[0] = v; }
  get iss_RuntimeKeys$(): Arr<IndexRuntimeKeyInfo> { return (this.iss_RuntimeKeys$p ??= fieldBox(this.iss_RuntimeKeys$v, "ptr")); }
  iss_NumRuntimeKeys$v: number = 0;
  iss_NumRuntimeKeys$p: Arr<number> = null;
  get iss_NumRuntimeKeys(): number { const p = this.iss_NumRuntimeKeys$p; return p === null ? this.iss_NumRuntimeKeys$v : p[0]; }
  set iss_NumRuntimeKeys(v: number) { const p = this.iss_NumRuntimeKeys$p; if (p === null) this.iss_NumRuntimeKeys$v = v; else p[0] = v; }
  get iss_NumRuntimeKeys$(): Arr<number> { return (this.iss_NumRuntimeKeys$p ??= fieldBox(this.iss_NumRuntimeKeys$v, "i32")); }
  iss_RuntimeKeysReady: boolean = false;
  iss_RuntimeContext: ExprContext = null;
  iss_RelationDesc: RelationData = null;
  iss_ScanDesc: IndexScanDescData = null;
  iss_Instrument: IndexScanInstrumentation = null;
  iss_SharedInfo: SharedIndexScanInstrumentation = null;
  iss_ReorderQueue: pairingheap = null;
  iss_ReachedEnd: boolean = false;
  iss_OrderByValues: Arr<Datum> = null;
  iss_OrderByNulls: Arr<boolean> = null;
  iss_SortSupport: SortSupportData = null;
  iss_OrderByTypByVals: Arr<boolean> = null;
  iss_OrderByTypLens: Arr<number> = null;
  iss_PscanLen: number = 0;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.indexqualorig = s.indexqualorig; this.indexorderbyorig = s.indexorderbyorig; this.iss_ScanKeys = s.iss_ScanKeys; this.iss_NumScanKeys = s.iss_NumScanKeys; this.iss_OrderByKeys = s.iss_OrderByKeys; this.iss_NumOrderByKeys = s.iss_NumOrderByKeys; this.iss_RuntimeKeys = s.iss_RuntimeKeys; this.iss_NumRuntimeKeys = s.iss_NumRuntimeKeys; this.iss_RuntimeKeysReady = s.iss_RuntimeKeysReady; this.iss_RuntimeContext = s.iss_RuntimeContext; this.iss_RelationDesc = s.iss_RelationDesc; this.iss_ScanDesc = s.iss_ScanDesc; this.iss_Instrument = s.iss_Instrument; this.iss_SharedInfo = s.iss_SharedInfo; this.iss_ReorderQueue = s.iss_ReorderQueue; this.iss_ReachedEnd = s.iss_ReachedEnd; this.iss_OrderByValues = s.iss_OrderByValues; this.iss_OrderByNulls = s.iss_OrderByNulls; this.iss_SortSupport = s.iss_SortSupport; this.iss_OrderByTypByVals = s.iss_OrderByTypByVals; this.iss_OrderByTypLens = s.iss_OrderByTypLens; this.iss_PscanLen = s.iss_PscanLen; }
  $clear(): void { super.$clear(); this.indexqualorig = null; this.indexorderbyorig = null; this.iss_ScanKeys = null; this.iss_NumScanKeys = 0; this.iss_OrderByKeys = null; this.iss_NumOrderByKeys = 0; this.iss_RuntimeKeys = null; this.iss_NumRuntimeKeys = 0; this.iss_RuntimeKeysReady = false; this.iss_RuntimeContext = null; this.iss_RelationDesc = null; this.iss_ScanDesc = null; this.iss_Instrument = null; this.iss_SharedInfo = null; this.iss_ReorderQueue = null; this.iss_ReachedEnd = false; this.iss_OrderByValues = null; this.iss_OrderByNulls = null; this.iss_SortSupport = null; this.iss_OrderByTypByVals = null; this.iss_OrderByTypLens = null; this.iss_PscanLen = 0; }
  static at(p: IndexScanState, i: number): IndexScanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 392;
  static $layout: Layout = [["indexqualorig", 224, "ptr", 0], ["indexorderbyorig", 232, "ptr", 0], ["iss_ScanKeys", 240, "ptr", 0], ["iss_NumScanKeys", 248, "i32", 0], ["iss_OrderByKeys", 256, "ptr", 0], ["iss_NumOrderByKeys", 264, "i32", 0], ["iss_RuntimeKeys", 272, "ptr", 0], ["iss_NumRuntimeKeys", 280, "i32", 0], ["iss_RuntimeKeysReady", 284, "bool", 0], ["iss_RuntimeContext", 288, "ptr", 0], ["iss_RelationDesc", 296, "ptr", 0], ["iss_ScanDesc", 304, "ptr", 0], ["iss_Instrument", 312, "ptr", 0], ["iss_SharedInfo", 320, "ptr", 0], ["iss_ReorderQueue", 328, "ptr", 0], ["iss_ReachedEnd", 336, "bool", 0], ["iss_OrderByValues", 344, "ptr", 0], ["iss_OrderByNulls", 352, "ptr", 0], ["iss_SortSupport", 360, "ptr", 0], ["iss_OrderByTypByVals", 368, "ptr", 0], ["iss_OrderByTypLens", 376, "ptr", 0], ["iss_PscanLen", 384, "un64", 0]];
}

/**
 *  IndexOnlyScanState information
 *
 *   recheckqual       execution state for recheckqual expressions
 *   ScanKeys       Skey structures for index quals
 *   NumScanKeys       number of ScanKeys
 *   OrderByKeys       Skey structures for index ordering operators
 *   NumOrderByKeys     number of OrderByKeys
 *   RuntimeKeys       info about Skeys that must be evaluated at runtime
 *   NumRuntimeKeys     number of RuntimeKeys
 *   RuntimeKeysReady   true if runtime Skeys have been computed
 *   RuntimeContext     expr context for evaling runtime Skeys
 *   RelationDesc     index relation descriptor
 *   ScanDesc       index scan descriptor
 *   Instrument       local index scan instrumentation
 *   SharedInfo       parallel worker instrumentation (no leader entry)
 *   TableSlot       slot for holding tuples fetched from the table
 *   VMBuffer       buffer in use for visibility map testing, if any
 *   PscanLen       size of parallel index-only scan descriptor
 *   NameCStringAttNums attnums of name typed columns to pad to NAMEDATALEN
 *   NameCStringCount   number of elements in the NameCStringAttNums array
 */
export class IndexOnlyScanState extends bare(ScanState) {
  recheckqual: ExprState = null;
  ioss_ScanKeys$v: ScanKeyData = null;
  ioss_ScanKeys$p: Arr<ScanKeyData> = null;
  get ioss_ScanKeys(): ScanKeyData { const p = this.ioss_ScanKeys$p; return p === null ? this.ioss_ScanKeys$v : p[0]; }
  set ioss_ScanKeys(v: ScanKeyData) { const p = this.ioss_ScanKeys$p; if (p === null) this.ioss_ScanKeys$v = v; else p[0] = v; }
  get ioss_ScanKeys$(): Arr<ScanKeyData> { return (this.ioss_ScanKeys$p ??= fieldBox(this.ioss_ScanKeys$v, "ptr")); }
  ioss_NumScanKeys$v: number = 0;
  ioss_NumScanKeys$p: Arr<number> = null;
  get ioss_NumScanKeys(): number { const p = this.ioss_NumScanKeys$p; return p === null ? this.ioss_NumScanKeys$v : p[0]; }
  set ioss_NumScanKeys(v: number) { const p = this.ioss_NumScanKeys$p; if (p === null) this.ioss_NumScanKeys$v = v; else p[0] = v; }
  get ioss_NumScanKeys$(): Arr<number> { return (this.ioss_NumScanKeys$p ??= fieldBox(this.ioss_NumScanKeys$v, "i32")); }
  ioss_OrderByKeys$v: ScanKeyData = null;
  ioss_OrderByKeys$p: Arr<ScanKeyData> = null;
  get ioss_OrderByKeys(): ScanKeyData { const p = this.ioss_OrderByKeys$p; return p === null ? this.ioss_OrderByKeys$v : p[0]; }
  set ioss_OrderByKeys(v: ScanKeyData) { const p = this.ioss_OrderByKeys$p; if (p === null) this.ioss_OrderByKeys$v = v; else p[0] = v; }
  get ioss_OrderByKeys$(): Arr<ScanKeyData> { return (this.ioss_OrderByKeys$p ??= fieldBox(this.ioss_OrderByKeys$v, "ptr")); }
  ioss_NumOrderByKeys$v: number = 0;
  ioss_NumOrderByKeys$p: Arr<number> = null;
  get ioss_NumOrderByKeys(): number { const p = this.ioss_NumOrderByKeys$p; return p === null ? this.ioss_NumOrderByKeys$v : p[0]; }
  set ioss_NumOrderByKeys(v: number) { const p = this.ioss_NumOrderByKeys$p; if (p === null) this.ioss_NumOrderByKeys$v = v; else p[0] = v; }
  get ioss_NumOrderByKeys$(): Arr<number> { return (this.ioss_NumOrderByKeys$p ??= fieldBox(this.ioss_NumOrderByKeys$v, "i32")); }
  ioss_RuntimeKeys$v: IndexRuntimeKeyInfo = null;
  ioss_RuntimeKeys$p: Arr<IndexRuntimeKeyInfo> = null;
  get ioss_RuntimeKeys(): IndexRuntimeKeyInfo { const p = this.ioss_RuntimeKeys$p; return p === null ? this.ioss_RuntimeKeys$v : p[0]; }
  set ioss_RuntimeKeys(v: IndexRuntimeKeyInfo) { const p = this.ioss_RuntimeKeys$p; if (p === null) this.ioss_RuntimeKeys$v = v; else p[0] = v; }
  get ioss_RuntimeKeys$(): Arr<IndexRuntimeKeyInfo> { return (this.ioss_RuntimeKeys$p ??= fieldBox(this.ioss_RuntimeKeys$v, "ptr")); }
  ioss_NumRuntimeKeys$v: number = 0;
  ioss_NumRuntimeKeys$p: Arr<number> = null;
  get ioss_NumRuntimeKeys(): number { const p = this.ioss_NumRuntimeKeys$p; return p === null ? this.ioss_NumRuntimeKeys$v : p[0]; }
  set ioss_NumRuntimeKeys(v: number) { const p = this.ioss_NumRuntimeKeys$p; if (p === null) this.ioss_NumRuntimeKeys$v = v; else p[0] = v; }
  get ioss_NumRuntimeKeys$(): Arr<number> { return (this.ioss_NumRuntimeKeys$p ??= fieldBox(this.ioss_NumRuntimeKeys$v, "i32")); }
  ioss_RuntimeKeysReady: boolean = false;
  ioss_RuntimeContext: ExprContext = null;
  ioss_RelationDesc: RelationData = null;
  ioss_ScanDesc: IndexScanDescData = null;
  ioss_Instrument: IndexScanInstrumentation = null;
  ioss_SharedInfo: SharedIndexScanInstrumentation = null;
  ioss_TableSlot: TupleTableSlot = null;
  ioss_VMBuffer$v: Buffer = 0;
  ioss_VMBuffer$p: Arr<Buffer> = null;
  get ioss_VMBuffer(): Buffer { const p = this.ioss_VMBuffer$p; return p === null ? this.ioss_VMBuffer$v : p[0]; }
  set ioss_VMBuffer(v: Buffer) { const p = this.ioss_VMBuffer$p; if (p === null) this.ioss_VMBuffer$v = v; else p[0] = v; }
  get ioss_VMBuffer$(): Arr<Buffer> { return (this.ioss_VMBuffer$p ??= fieldBox(this.ioss_VMBuffer$v, "i32")); }
  ioss_PscanLen: number = 0;
  ioss_NameCStringAttNums: Arr<AttrNumber> = null;
  ioss_NameCStringCount: number = 0;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.recheckqual = s.recheckqual; this.ioss_ScanKeys = s.ioss_ScanKeys; this.ioss_NumScanKeys = s.ioss_NumScanKeys; this.ioss_OrderByKeys = s.ioss_OrderByKeys; this.ioss_NumOrderByKeys = s.ioss_NumOrderByKeys; this.ioss_RuntimeKeys = s.ioss_RuntimeKeys; this.ioss_NumRuntimeKeys = s.ioss_NumRuntimeKeys; this.ioss_RuntimeKeysReady = s.ioss_RuntimeKeysReady; this.ioss_RuntimeContext = s.ioss_RuntimeContext; this.ioss_RelationDesc = s.ioss_RelationDesc; this.ioss_ScanDesc = s.ioss_ScanDesc; this.ioss_Instrument = s.ioss_Instrument; this.ioss_SharedInfo = s.ioss_SharedInfo; this.ioss_TableSlot = s.ioss_TableSlot; this.ioss_VMBuffer = s.ioss_VMBuffer; this.ioss_PscanLen = s.ioss_PscanLen; this.ioss_NameCStringAttNums = s.ioss_NameCStringAttNums; this.ioss_NameCStringCount = s.ioss_NameCStringCount; }
  $clear(): void { super.$clear(); this.recheckqual = null; this.ioss_ScanKeys = null; this.ioss_NumScanKeys = 0; this.ioss_OrderByKeys = null; this.ioss_NumOrderByKeys = 0; this.ioss_RuntimeKeys = null; this.ioss_NumRuntimeKeys = 0; this.ioss_RuntimeKeysReady = false; this.ioss_RuntimeContext = null; this.ioss_RelationDesc = null; this.ioss_ScanDesc = null; this.ioss_Instrument = null; this.ioss_SharedInfo = null; this.ioss_TableSlot = null; this.ioss_VMBuffer = 0; this.ioss_PscanLen = 0; this.ioss_NameCStringAttNums = null; this.ioss_NameCStringCount = 0; }
  static at(p: IndexOnlyScanState, i: number): IndexOnlyScanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 360;
  static $layout: Layout = [["recheckqual", 224, "ptr", 0], ["ioss_ScanKeys", 232, "ptr", 0], ["ioss_NumScanKeys", 240, "i32", 0], ["ioss_OrderByKeys", 248, "ptr", 0], ["ioss_NumOrderByKeys", 256, "i32", 0], ["ioss_RuntimeKeys", 264, "ptr", 0], ["ioss_NumRuntimeKeys", 272, "i32", 0], ["ioss_RuntimeKeysReady", 276, "bool", 0], ["ioss_RuntimeContext", 280, "ptr", 0], ["ioss_RelationDesc", 288, "ptr", 0], ["ioss_ScanDesc", 296, "ptr", 0], ["ioss_Instrument", 304, "ptr", 0], ["ioss_SharedInfo", 312, "ptr", 0], ["ioss_TableSlot", 320, "ptr", 0], ["ioss_VMBuffer", 328, "i32", 0], ["ioss_PscanLen", 336, "un64", 0], ["ioss_NameCStringAttNums", 344, "ptr", 0], ["ioss_NameCStringCount", 352, "i32", 0]];
}

/**
 *  BitmapIndexScanState information
 *
 *   result         bitmap to return output into, or NULL
 *   ScanKeys       Skey structures for index quals
 *   NumScanKeys       number of ScanKeys
 *   RuntimeKeys       info about Skeys that must be evaluated at runtime
 *   NumRuntimeKeys     number of RuntimeKeys
 *   ArrayKeys       info about Skeys that come from ScalarArrayOpExprs
 *   NumArrayKeys     number of ArrayKeys
 *   RuntimeKeysReady   true if runtime Skeys have been computed
 *   RuntimeContext     expr context for evaling runtime Skeys
 *   RelationDesc     index relation descriptor
 *   ScanDesc       index scan descriptor
 *   Instrument       local index scan instrumentation
 *   SharedInfo       parallel worker instrumentation (no leader entry)
 */
export class BitmapIndexScanState extends bare(ScanState) {
  biss_result: TIDBitmap = null;
  biss_ScanKeys$v: ScanKeyData = null;
  biss_ScanKeys$p: Arr<ScanKeyData> = null;
  get biss_ScanKeys(): ScanKeyData { const p = this.biss_ScanKeys$p; return p === null ? this.biss_ScanKeys$v : p[0]; }
  set biss_ScanKeys(v: ScanKeyData) { const p = this.biss_ScanKeys$p; if (p === null) this.biss_ScanKeys$v = v; else p[0] = v; }
  get biss_ScanKeys$(): Arr<ScanKeyData> { return (this.biss_ScanKeys$p ??= fieldBox(this.biss_ScanKeys$v, "ptr")); }
  biss_NumScanKeys$v: number = 0;
  biss_NumScanKeys$p: Arr<number> = null;
  get biss_NumScanKeys(): number { const p = this.biss_NumScanKeys$p; return p === null ? this.biss_NumScanKeys$v : p[0]; }
  set biss_NumScanKeys(v: number) { const p = this.biss_NumScanKeys$p; if (p === null) this.biss_NumScanKeys$v = v; else p[0] = v; }
  get biss_NumScanKeys$(): Arr<number> { return (this.biss_NumScanKeys$p ??= fieldBox(this.biss_NumScanKeys$v, "i32")); }
  biss_RuntimeKeys$v: IndexRuntimeKeyInfo = null;
  biss_RuntimeKeys$p: Arr<IndexRuntimeKeyInfo> = null;
  get biss_RuntimeKeys(): IndexRuntimeKeyInfo { const p = this.biss_RuntimeKeys$p; return p === null ? this.biss_RuntimeKeys$v : p[0]; }
  set biss_RuntimeKeys(v: IndexRuntimeKeyInfo) { const p = this.biss_RuntimeKeys$p; if (p === null) this.biss_RuntimeKeys$v = v; else p[0] = v; }
  get biss_RuntimeKeys$(): Arr<IndexRuntimeKeyInfo> { return (this.biss_RuntimeKeys$p ??= fieldBox(this.biss_RuntimeKeys$v, "ptr")); }
  biss_NumRuntimeKeys$v: number = 0;
  biss_NumRuntimeKeys$p: Arr<number> = null;
  get biss_NumRuntimeKeys(): number { const p = this.biss_NumRuntimeKeys$p; return p === null ? this.biss_NumRuntimeKeys$v : p[0]; }
  set biss_NumRuntimeKeys(v: number) { const p = this.biss_NumRuntimeKeys$p; if (p === null) this.biss_NumRuntimeKeys$v = v; else p[0] = v; }
  get biss_NumRuntimeKeys$(): Arr<number> { return (this.biss_NumRuntimeKeys$p ??= fieldBox(this.biss_NumRuntimeKeys$v, "i32")); }
  biss_ArrayKeys$v: IndexArrayKeyInfo = null;
  biss_ArrayKeys$p: Arr<IndexArrayKeyInfo> = null;
  get biss_ArrayKeys(): IndexArrayKeyInfo { const p = this.biss_ArrayKeys$p; return p === null ? this.biss_ArrayKeys$v : p[0]; }
  set biss_ArrayKeys(v: IndexArrayKeyInfo) { const p = this.biss_ArrayKeys$p; if (p === null) this.biss_ArrayKeys$v = v; else p[0] = v; }
  get biss_ArrayKeys$(): Arr<IndexArrayKeyInfo> { return (this.biss_ArrayKeys$p ??= fieldBox(this.biss_ArrayKeys$v, "ptr")); }
  biss_NumArrayKeys$v: number = 0;
  biss_NumArrayKeys$p: Arr<number> = null;
  get biss_NumArrayKeys(): number { const p = this.biss_NumArrayKeys$p; return p === null ? this.biss_NumArrayKeys$v : p[0]; }
  set biss_NumArrayKeys(v: number) { const p = this.biss_NumArrayKeys$p; if (p === null) this.biss_NumArrayKeys$v = v; else p[0] = v; }
  get biss_NumArrayKeys$(): Arr<number> { return (this.biss_NumArrayKeys$p ??= fieldBox(this.biss_NumArrayKeys$v, "i32")); }
  biss_RuntimeKeysReady: boolean = false;
  biss_RuntimeContext: ExprContext = null;
  biss_RelationDesc: RelationData = null;
  biss_ScanDesc: IndexScanDescData = null;
  biss_Instrument: IndexScanInstrumentation = null;
  biss_SharedInfo: SharedIndexScanInstrumentation = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.biss_result = s.biss_result; this.biss_ScanKeys = s.biss_ScanKeys; this.biss_NumScanKeys = s.biss_NumScanKeys; this.biss_RuntimeKeys = s.biss_RuntimeKeys; this.biss_NumRuntimeKeys = s.biss_NumRuntimeKeys; this.biss_ArrayKeys = s.biss_ArrayKeys; this.biss_NumArrayKeys = s.biss_NumArrayKeys; this.biss_RuntimeKeysReady = s.biss_RuntimeKeysReady; this.biss_RuntimeContext = s.biss_RuntimeContext; this.biss_RelationDesc = s.biss_RelationDesc; this.biss_ScanDesc = s.biss_ScanDesc; this.biss_Instrument = s.biss_Instrument; this.biss_SharedInfo = s.biss_SharedInfo; }
  $clear(): void { super.$clear(); this.biss_result = null; this.biss_ScanKeys = null; this.biss_NumScanKeys = 0; this.biss_RuntimeKeys = null; this.biss_NumRuntimeKeys = 0; this.biss_ArrayKeys = null; this.biss_NumArrayKeys = 0; this.biss_RuntimeKeysReady = false; this.biss_RuntimeContext = null; this.biss_RelationDesc = null; this.biss_ScanDesc = null; this.biss_Instrument = null; this.biss_SharedInfo = null; }
  static at(p: BitmapIndexScanState, i: number): BitmapIndexScanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 320;
  static $layout: Layout = [["biss_result", 224, "ptr", 0], ["biss_ScanKeys", 232, "ptr", 0], ["biss_NumScanKeys", 240, "i32", 0], ["biss_RuntimeKeys", 248, "ptr", 0], ["biss_NumRuntimeKeys", 256, "i32", 0], ["biss_ArrayKeys", 264, "ptr", 0], ["biss_NumArrayKeys", 272, "i32", 0], ["biss_RuntimeKeysReady", 276, "bool", 0], ["biss_RuntimeContext", 280, "ptr", 0], ["biss_RelationDesc", 288, "ptr", 0], ["biss_ScanDesc", 296, "ptr", 0], ["biss_Instrument", 304, "ptr", 0], ["biss_SharedInfo", 312, "ptr", 0]];
}

export class BitmapHeapScanState extends bare(ScanState) {
  bitmapqualorig: ExprState = null;
  tbm: TIDBitmap = null;
  stats: BitmapHeapScanInstrumentation = BitmapHeapScanInstrumentation.alloc();
  initialized: boolean = false;
  pstate: ParallelBitmapHeapState = null;
  sinstrument: SharedBitmapHeapInstrumentation = null;
  recheck$v: boolean = false;
  recheck$p: Arr<boolean> = null;
  get recheck(): boolean { const p = this.recheck$p; return p === null ? this.recheck$v : p[0]; }
  set recheck(v: boolean) { const p = this.recheck$p; if (p === null) this.recheck$v = v; else p[0] = v; }
  get recheck$(): Arr<boolean> { return (this.recheck$p ??= fieldBox(this.recheck$v, "bool")); }
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.bitmapqualorig = s.bitmapqualorig; this.tbm = s.tbm; this.stats.$set(s.stats); this.initialized = s.initialized; this.pstate = s.pstate; this.sinstrument = s.sinstrument; this.recheck = s.recheck; }
  $clear(): void { super.$clear(); this.bitmapqualorig = null; this.tbm = null; memset(this.stats, 0, BitmapHeapScanInstrumentation.$size); this.initialized = false; this.pstate = null; this.sinstrument = null; this.recheck = false; }
  static at(p: BitmapHeapScanState, i: number): BitmapHeapScanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 344;
  static $layout: Layout = [["bitmapqualorig", 224, "ptr", 0], ["tbm", 232, "ptr", 0], ["stats", 240, "mem", 0, () => BitmapHeapScanInstrumentation], ["initialized", 312, "bool", 0], ["pstate", 320, "ptr", 0], ["sinstrument", 328, "ptr", 0], ["recheck", 336, "bool", 0]];
}

/**
 *  TidScanState information
 *
 *   tidexprs     list of TidExpr structs (see nodeTidscan.c)
 *   isCurrentOf    scan has a CurrentOfExpr qual
 *   NumTids       number of tids in this scan
 *   TidPtr       index of currently fetched tid
 *   TidList       evaluated item pointers (array of size NumTids)
 */
export class TidScanState extends bare(ScanState) {
  tss_tidexprs: List = null;
  tss_isCurrentOf: boolean = false;
  tss_NumTids: number = 0;
  tss_TidPtr: number = 0;
  tss_TidList: ItemPointerData = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.tss_tidexprs = s.tss_tidexprs; this.tss_isCurrentOf = s.tss_isCurrentOf; this.tss_NumTids = s.tss_NumTids; this.tss_TidPtr = s.tss_TidPtr; this.tss_TidList = s.tss_TidList; }
  $clear(): void { super.$clear(); this.tss_tidexprs = null; this.tss_isCurrentOf = false; this.tss_NumTids = 0; this.tss_TidPtr = 0; this.tss_TidList = null; }
  static at(p: TidScanState, i: number): TidScanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 256;
  static $layout: Layout = [["tss_tidexprs", 224, "ptr", 0], ["tss_isCurrentOf", 232, "bool", 0], ["tss_NumTids", 236, "i32", 0], ["tss_TidPtr", 240, "i32", 0], ["tss_TidList", 248, "ptr", 0]];
}

/**
 *  TidRangeScanState information
 *
 *   trss_tidexprs    list of TidOpExpr structs (see nodeTidrangescan.c)
 *   trss_mintid      the lowest TID in the scan range
 *   trss_maxtid      the highest TID in the scan range
 *   trss_inScan      is a scan currently in progress?
 *   trss_pscanlen    size of parallel heap scan descriptor
 */
export class TidRangeScanState extends bare(ScanState) {
  trss_tidexprs: List = null;
  trss_mintid: ItemPointerData = ItemPointerData.alloc();
  trss_maxtid: ItemPointerData = ItemPointerData.alloc();
  trss_inScan: boolean = false;
  trss_pscanlen: number = 0;
  trss_sinstrument: SharedTidRangeScanInstrumentation = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.trss_tidexprs = s.trss_tidexprs; this.trss_mintid.$set(s.trss_mintid); this.trss_maxtid.$set(s.trss_maxtid); this.trss_inScan = s.trss_inScan; this.trss_pscanlen = s.trss_pscanlen; this.trss_sinstrument = s.trss_sinstrument; }
  $clear(): void { super.$clear(); this.trss_tidexprs = null; memset(this.trss_mintid, 0, ItemPointerData.$size); memset(this.trss_maxtid, 0, ItemPointerData.$size); this.trss_inScan = false; this.trss_pscanlen = 0; this.trss_sinstrument = null; }
  static at(p: TidRangeScanState, i: number): TidRangeScanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 264;
  static $layout: Layout = [["trss_tidexprs", 224, "ptr", 0], ["trss_mintid", 232, "mem", 0, () => ItemPointerData], ["trss_maxtid", 238, "mem", 0, () => ItemPointerData], ["trss_inScan", 244, "bool", 0], ["trss_pscanlen", 248, "un64", 0], ["trss_sinstrument", 256, "ptr", 0]];
}

/**
 *  SubqueryScanState information
 *
 *   SubqueryScanState is used for scanning a sub-query in the range table.
 *   ScanTupleSlot references the current output tuple of the sub-query.
 */
export class SubqueryScanState extends bare(ScanState) {
  subplan: PlanState = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.subplan = s.subplan; }
  $clear(): void { super.$clear(); this.subplan = null; }
  static at(p: SubqueryScanState, i: number): SubqueryScanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 232;
  static $layout: Layout = [["subplan", 224, "ptr", 0]];
}

export class FunctionScanState extends bare(ScanState) {
  eflags: number = 0;
  ordinality: boolean = false;
  simple: boolean = false;
  ordinal: bigint = 0n;
  nfuncs: number = 0;
  /** array of length nfuncs */
  funcstates: FunctionScanPerFuncState = null;
  argcontext: MemoryContextData = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.eflags = s.eflags; this.ordinality = s.ordinality; this.simple = s.simple; this.ordinal = s.ordinal; this.nfuncs = s.nfuncs; this.funcstates = s.funcstates; this.argcontext = s.argcontext; }
  $clear(): void { super.$clear(); this.eflags = 0; this.ordinality = false; this.simple = false; this.ordinal = 0n; this.nfuncs = 0; this.funcstates = null; this.argcontext = null; }
  static at(p: FunctionScanState, i: number): FunctionScanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 264;
  static $layout: Layout = [["eflags", 224, "i32", 0], ["ordinality", 228, "bool", 0], ["simple", 229, "bool", 0], ["ordinal", 232, "i64", 0], ["nfuncs", 240, "i32", 0], ["funcstates", 248, "ptr", 0], ["argcontext", 256, "ptr", 0]];
}

/**
 *  ValuesScanState information
 *
 *   ValuesScan nodes are used to scan the results of a VALUES list
 *
 *   rowcontext      per-expression-list context
 *   exprlists      array of expression lists being evaluated
 *   exprstatelists    array of expression state lists, for SubPlans only
 *   array_len      size of above arrays
 *   curr_idx      current array index (0-based)
 *
 * Note: ss.ps.ps_ExprContext is used to evaluate any qual or projection
 * expressions attached to the node.  We create a second ExprContext,
 * rowcontext, in which to build the executor expression state for each
 * Values sublist.  Resetting this context lets us get rid of expression
 * state for each row, avoiding major memory leakage over a long values list.
 * However, that doesn't work for sublists containing SubPlans, because a
 * SubPlan has to be connected up to the outer plan tree to work properly.
 * Therefore, for only those sublists containing SubPlans, we do expression
 * state construction at executor start, and store those pointers in
 * exprstatelists[].  NULL entries in that array correspond to simple
 * subexpressions that are handled as described above.
 */
export class ValuesScanState extends bare(ScanState) {
  rowcontext: ExprContext = null;
  exprlists: Arr<List> = null;
  exprstatelists: Arr<List> = null;
  array_len: number = 0;
  curr_idx: number = 0;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.rowcontext = s.rowcontext; this.exprlists = s.exprlists; this.exprstatelists = s.exprstatelists; this.array_len = s.array_len; this.curr_idx = s.curr_idx; }
  $clear(): void { super.$clear(); this.rowcontext = null; this.exprlists = null; this.exprstatelists = null; this.array_len = 0; this.curr_idx = 0; }
  static at(p: ValuesScanState, i: number): ValuesScanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 256;
  static $layout: Layout = [["rowcontext", 224, "ptr", 0], ["exprlists", 232, "ptr", 0], ["exprstatelists", 240, "ptr", 0], ["array_len", 248, "i32", 0], ["curr_idx", 252, "i32", 0]];
}

/**
 *   TableFuncScanState node
 *
 * Used in table-expression functions like XMLTABLE.
 */
export class TableFuncScanState extends bare(ScanState) {
  /** state for document expression */
  docexpr: ExprState = null;
  /** state for row-generating expression */
  rowexpr: ExprState = null;
  /** state for column-generating expression */
  colexprs: List = null;
  /** state for column default expressions */
  coldefexprs: List = null;
  /** state for column value expressions */
  colvalexprs: List = null;
  /** state for PASSING argument expressions */
  passingvalexprs: List = null;
  /** same as TableFunc.ns_names */
  ns_names: List = null;
  /** list of states of namespace URI exprs */
  ns_uris: List = null;
  /** nullability flag for each output column */
  notnulls: Bitmapset = null;
  /** table builder private space */
  opaque: any = null;
  /** table builder methods */
  routine: TableFuncRoutine = null;
  /** input function for each column */
  in_functions: FmgrInfo = null;
  /** typioparam for each column */
  typioparams: Arr<Oid> = null;
  /** row number to be output next */
  ordinal: bigint = 0n;
  /** per-table context */
  perTableCxt: MemoryContextData = null;
  /** output tuple store */
  tupstore: Tuplestorestate = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.docexpr = s.docexpr; this.rowexpr = s.rowexpr; this.colexprs = s.colexprs; this.coldefexprs = s.coldefexprs; this.colvalexprs = s.colvalexprs; this.passingvalexprs = s.passingvalexprs; this.ns_names = s.ns_names; this.ns_uris = s.ns_uris; this.notnulls = s.notnulls; this.opaque = s.opaque; this.routine = s.routine; this.in_functions = s.in_functions; this.typioparams = s.typioparams; this.ordinal = s.ordinal; this.perTableCxt = s.perTableCxt; this.tupstore = s.tupstore; }
  $clear(): void { super.$clear(); this.docexpr = null; this.rowexpr = null; this.colexprs = null; this.coldefexprs = null; this.colvalexprs = null; this.passingvalexprs = null; this.ns_names = null; this.ns_uris = null; this.notnulls = null; this.opaque = null; this.routine = null; this.in_functions = null; this.typioparams = null; this.ordinal = 0n; this.perTableCxt = null; this.tupstore = null; }
  static at(p: TableFuncScanState, i: number): TableFuncScanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 352;
  static $layout: Layout = [["docexpr", 224, "ptr", 0], ["rowexpr", 232, "ptr", 0], ["colexprs", 240, "ptr", 0], ["coldefexprs", 248, "ptr", 0], ["colvalexprs", 256, "ptr", 0], ["passingvalexprs", 264, "ptr", 0], ["ns_names", 272, "ptr", 0], ["ns_uris", 280, "ptr", 0], ["notnulls", 288, "ptr", 0], ["opaque", 296, "ptr", 0], ["routine", 304, "ptr", 0], ["in_functions", 312, "ptr", 0], ["typioparams", 320, "ptr", 0], ["ordinal", 328, "i64", 0], ["perTableCxt", 336, "ptr", 0], ["tupstore", 344, "ptr", 0]];
}

/**
 *  CteScanState information
 *
 *   CteScan nodes are used to scan a CommonTableExpr query.
 *
 * Multiple CteScan nodes can read out from the same CTE query.  We use
 * a tuplestore to hold rows that have been read from the CTE query but
 * not yet consumed by all readers.
 */
export class CteScanState extends bare(ScanState) {
  /** capability flags to pass to tuplestore */
  eflags: number = 0;
  /** index of my tuplestore read pointer */
  readptr: number = 0;
  /** PlanState for the CTE query itself */
  cteplanstate: PlanState = null;
  leader: CteScanState = null;
  /** rows already read from the CTE query */
  cte_table: Tuplestorestate = null;
  /** reached end of CTE query? */
  eof_cte: boolean = false;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.eflags = s.eflags; this.readptr = s.readptr; this.cteplanstate = s.cteplanstate; this.leader = s.leader; this.cte_table = s.cte_table; this.eof_cte = s.eof_cte; }
  $clear(): void { super.$clear(); this.eflags = 0; this.readptr = 0; this.cteplanstate = null; this.leader = null; this.cte_table = null; this.eof_cte = false; }
  static at(p: CteScanState, i: number): CteScanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 264;
  static $layout: Layout = [["eflags", 224, "i32", 0], ["readptr", 228, "i32", 0], ["cteplanstate", 232, "ptr", 0], ["leader", 240, "ptr", 0], ["cte_table", 248, "ptr", 0], ["eof_cte", 256, "bool", 0]];
}

/**
 *  NamedTuplestoreScanState information
 *
 *   NamedTuplestoreScan nodes are used to scan a Tuplestore created and
 *   named prior to execution of the query.  An example is a transition
 *   table for an AFTER trigger.
 *
 * Multiple NamedTuplestoreScan nodes can read out from the same Tuplestore.
 */
export class NamedTuplestoreScanState extends bare(ScanState) {
  /** index of my tuplestore read pointer */
  readptr: number = 0;
  /** format of the tuples in the tuplestore */
  tupdesc: TupleDescData = null;
  /** the rows */
  relation: Tuplestorestate = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.readptr = s.readptr; this.tupdesc = s.tupdesc; this.relation = s.relation; }
  $clear(): void { super.$clear(); this.readptr = 0; this.tupdesc = null; this.relation = null; }
  static at(p: NamedTuplestoreScanState, i: number): NamedTuplestoreScanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 248;
  static $layout: Layout = [["readptr", 224, "i32", 0], ["tupdesc", 232, "ptr", 0], ["relation", 240, "ptr", 0]];
}

/**
 *  WorkTableScanState information
 *
 *   WorkTableScan nodes are used to scan the work table created by
 *   a RecursiveUnion node.  We locate the RecursiveUnion node
 *   during executor startup.
 */
export class WorkTableScanState extends bare(ScanState) {
  rustate: RecursiveUnionState = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.rustate = s.rustate; }
  $clear(): void { super.$clear(); this.rustate = null; }
  static at(p: WorkTableScanState, i: number): WorkTableScanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 232;
  static $layout: Layout = [["rustate", 224, "ptr", 0]];
}

/**
 *  ForeignScanState information
 *
 *   ForeignScan nodes are used to scan foreign-data tables.
 */
export class ForeignScanState extends bare(ScanState) {
  /** original quals not in ss.ps.qual */
  fdw_recheck_quals: ExprState = null;
  /** size of parallel coordination information */
  pscan_len: number = 0;
  /** result rel info, if UPDATE or DELETE */
  resultRelInfo: ResultRelInfo = null;
  fdwroutine: FdwRoutine = null;
  /** foreign-data wrapper can keep state here */
  fdw_state: any = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.fdw_recheck_quals = s.fdw_recheck_quals; this.pscan_len = s.pscan_len; this.resultRelInfo = s.resultRelInfo; this.fdwroutine = s.fdwroutine; this.fdw_state = s.fdw_state; }
  $clear(): void { super.$clear(); this.fdw_recheck_quals = null; this.pscan_len = 0; this.resultRelInfo = null; this.fdwroutine = null; this.fdw_state = null; }
  static at(p: ForeignScanState, i: number): ForeignScanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 264;
  static $layout: Layout = [["fdw_recheck_quals", 224, "ptr", 0], ["pscan_len", 232, "un64", 0], ["resultRelInfo", 240, "ptr", 0], ["fdwroutine", 248, "ptr", 0], ["fdw_state", 256, "ptr", 0]];
}

export class CustomScanState extends bare(ScanState) {
  flags: number = 0;
  /** list of child PlanState nodes, if any */
  custom_ps: List = null;
  /** size of parallel coordination information */
  pscan_len: number = 0;
  methods: CustomExecMethods = null;
  slotOps: TupleTableSlotOps = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.flags = s.flags; this.custom_ps = s.custom_ps; this.pscan_len = s.pscan_len; this.methods = s.methods; this.slotOps = s.slotOps; }
  $clear(): void { super.$clear(); this.flags = 0; this.custom_ps = null; this.pscan_len = 0; this.methods = null; this.slotOps = null; }
  static at(p: CustomScanState, i: number): CustomScanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 264;
  static $layout: Layout = [["flags", 224, "u32", 0], ["custom_ps", 232, "ptr", 0], ["pscan_len", 240, "un64", 0], ["methods", 248, "ptr", 0], ["slotOps", 256, "ptr", 0]];
}

/**
 *  JoinState information
 *
 *   Superclass for state nodes of join plans.
 */
export class JoinState extends bare(PlanState) {
  jointype: JoinType = 0;
  single_match: boolean = false;
  /** JOIN quals (in addition to ps.qual) */
  joinqual: ExprState = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; }
  $copy(s: any): void { super.$copy(s); this.jointype = s.jointype; this.single_match = s.single_match; this.joinqual = s.joinqual; }
  $clear(): void { super.$clear(); this.jointype = 0; this.single_match = false; this.joinqual = null; }
  static at(p: JoinState, i: number): JoinState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 216;
  static $layout: Layout = [["jointype", 200, "e32", 0], ["single_match", 204, "bool", 0], ["joinqual", 208, "ptr", 0]];
}

/**
 *  NestLoopState information
 *
 *   NeedNewOuter     true if need new outer tuple on next call
 *   MatchedOuter     true if found a join match for current outer tuple
 *   NullInnerTupleSlot prepared null tuple for left outer joins
 */
export class NestLoopState extends bare(JoinState) {
  nl_NeedNewOuter: boolean = false;
  nl_MatchedOuter: boolean = false;
  nl_NullInnerTupleSlot: TupleTableSlot = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.jointype = 0; this.single_match = false; this.joinqual = null; }
  $copy(s: any): void { super.$copy(s); this.nl_NeedNewOuter = s.nl_NeedNewOuter; this.nl_MatchedOuter = s.nl_MatchedOuter; this.nl_NullInnerTupleSlot = s.nl_NullInnerTupleSlot; }
  $clear(): void { super.$clear(); this.nl_NeedNewOuter = false; this.nl_MatchedOuter = false; this.nl_NullInnerTupleSlot = null; }
  static at(p: NestLoopState, i: number): NestLoopState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 232;
  static $layout: Layout = [["nl_NeedNewOuter", 216, "bool", 0], ["nl_MatchedOuter", 217, "bool", 0], ["nl_NullInnerTupleSlot", 224, "ptr", 0]];
}

export class MergeJoinState extends bare(JoinState) {
  mj_NumClauses: number = 0;
  /** array of length mj_NumClauses */
  mj_Clauses: MergeJoinClauseData = null;
  mj_JoinState: number = 0;
  mj_SkipMarkRestore: boolean = false;
  mj_ExtraMarks: boolean = false;
  mj_ConstFalseJoin$v: boolean = false;
  mj_ConstFalseJoin$p: Arr<boolean> = null;
  get mj_ConstFalseJoin(): boolean { const p = this.mj_ConstFalseJoin$p; return p === null ? this.mj_ConstFalseJoin$v : p[0]; }
  set mj_ConstFalseJoin(v: boolean) { const p = this.mj_ConstFalseJoin$p; if (p === null) this.mj_ConstFalseJoin$v = v; else p[0] = v; }
  get mj_ConstFalseJoin$(): Arr<boolean> { return (this.mj_ConstFalseJoin$p ??= fieldBox(this.mj_ConstFalseJoin$v, "bool")); }
  mj_FillOuter: boolean = false;
  mj_FillInner: boolean = false;
  mj_MatchedOuter: boolean = false;
  mj_MatchedInner: boolean = false;
  mj_OuterTupleSlot: TupleTableSlot = null;
  mj_InnerTupleSlot: TupleTableSlot = null;
  mj_MarkedTupleSlot: TupleTableSlot = null;
  mj_NullOuterTupleSlot: TupleTableSlot = null;
  mj_NullInnerTupleSlot: TupleTableSlot = null;
  mj_OuterEContext: ExprContext = null;
  mj_InnerEContext: ExprContext = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.jointype = 0; this.single_match = false; this.joinqual = null; }
  $copy(s: any): void { super.$copy(s); this.mj_NumClauses = s.mj_NumClauses; this.mj_Clauses = s.mj_Clauses; this.mj_JoinState = s.mj_JoinState; this.mj_SkipMarkRestore = s.mj_SkipMarkRestore; this.mj_ExtraMarks = s.mj_ExtraMarks; this.mj_ConstFalseJoin = s.mj_ConstFalseJoin; this.mj_FillOuter = s.mj_FillOuter; this.mj_FillInner = s.mj_FillInner; this.mj_MatchedOuter = s.mj_MatchedOuter; this.mj_MatchedInner = s.mj_MatchedInner; this.mj_OuterTupleSlot = s.mj_OuterTupleSlot; this.mj_InnerTupleSlot = s.mj_InnerTupleSlot; this.mj_MarkedTupleSlot = s.mj_MarkedTupleSlot; this.mj_NullOuterTupleSlot = s.mj_NullOuterTupleSlot; this.mj_NullInnerTupleSlot = s.mj_NullInnerTupleSlot; this.mj_OuterEContext = s.mj_OuterEContext; this.mj_InnerEContext = s.mj_InnerEContext; }
  $clear(): void { super.$clear(); this.mj_NumClauses = 0; this.mj_Clauses = null; this.mj_JoinState = 0; this.mj_SkipMarkRestore = false; this.mj_ExtraMarks = false; this.mj_ConstFalseJoin = false; this.mj_FillOuter = false; this.mj_FillInner = false; this.mj_MatchedOuter = false; this.mj_MatchedInner = false; this.mj_OuterTupleSlot = null; this.mj_InnerTupleSlot = null; this.mj_MarkedTupleSlot = null; this.mj_NullOuterTupleSlot = null; this.mj_NullInnerTupleSlot = null; this.mj_OuterEContext = null; this.mj_InnerEContext = null; }
  static at(p: MergeJoinState, i: number): MergeJoinState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 304;
  static $layout: Layout = [["mj_NumClauses", 216, "i32", 0], ["mj_Clauses", 224, "ptr", 0], ["mj_JoinState", 232, "i32", 0], ["mj_SkipMarkRestore", 236, "bool", 0], ["mj_ExtraMarks", 237, "bool", 0], ["mj_ConstFalseJoin", 238, "bool", 0], ["mj_FillOuter", 239, "bool", 0], ["mj_FillInner", 240, "bool", 0], ["mj_MatchedOuter", 241, "bool", 0], ["mj_MatchedInner", 242, "bool", 0], ["mj_OuterTupleSlot", 248, "ptr", 0], ["mj_InnerTupleSlot", 256, "ptr", 0], ["mj_MarkedTupleSlot", 264, "ptr", 0], ["mj_NullOuterTupleSlot", 272, "ptr", 0], ["mj_NullInnerTupleSlot", 280, "ptr", 0], ["mj_OuterEContext", 288, "ptr", 0], ["mj_InnerEContext", 296, "ptr", 0]];
}

export class HashJoinState extends bare(JoinState) {
  hashclauses: ExprState = null;
  hj_OuterHash: ExprState = null;
  hj_HashTable: HashJoinTableData = null;
  hj_CurHashValue: number = 0;
  hj_CurBucketNo$v: number = 0;
  hj_CurBucketNo$p: Arr<number> = null;
  get hj_CurBucketNo(): number { const p = this.hj_CurBucketNo$p; return p === null ? this.hj_CurBucketNo$v : p[0]; }
  set hj_CurBucketNo(v: number) { const p = this.hj_CurBucketNo$p; if (p === null) this.hj_CurBucketNo$v = v; else p[0] = v; }
  get hj_CurBucketNo$(): Arr<number> { return (this.hj_CurBucketNo$p ??= fieldBox(this.hj_CurBucketNo$v, "i32")); }
  hj_CurSkewBucketNo: number = 0;
  hj_CurTuple: HashJoinTupleData = null;
  hj_OuterTupleSlot: TupleTableSlot = null;
  hj_HashTupleSlot: TupleTableSlot = null;
  hj_NullOuterTupleSlot: TupleTableSlot = null;
  hj_NullInnerTupleSlot: TupleTableSlot = null;
  hj_NullOuterTupleStore: Tuplestorestate = null;
  hj_FirstOuterTupleSlot: TupleTableSlot = null;
  hj_JoinState: number = 0;
  hj_KeepNullTuples: boolean = false;
  hj_MatchedOuter: boolean = false;
  hj_OuterNotEmpty: boolean = false;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.jointype = 0; this.single_match = false; this.joinqual = null; }
  $copy(s: any): void { super.$copy(s); this.hashclauses = s.hashclauses; this.hj_OuterHash = s.hj_OuterHash; this.hj_HashTable = s.hj_HashTable; this.hj_CurHashValue = s.hj_CurHashValue; this.hj_CurBucketNo = s.hj_CurBucketNo; this.hj_CurSkewBucketNo = s.hj_CurSkewBucketNo; this.hj_CurTuple = s.hj_CurTuple; this.hj_OuterTupleSlot = s.hj_OuterTupleSlot; this.hj_HashTupleSlot = s.hj_HashTupleSlot; this.hj_NullOuterTupleSlot = s.hj_NullOuterTupleSlot; this.hj_NullInnerTupleSlot = s.hj_NullInnerTupleSlot; this.hj_NullOuterTupleStore = s.hj_NullOuterTupleStore; this.hj_FirstOuterTupleSlot = s.hj_FirstOuterTupleSlot; this.hj_JoinState = s.hj_JoinState; this.hj_KeepNullTuples = s.hj_KeepNullTuples; this.hj_MatchedOuter = s.hj_MatchedOuter; this.hj_OuterNotEmpty = s.hj_OuterNotEmpty; }
  $clear(): void { super.$clear(); this.hashclauses = null; this.hj_OuterHash = null; this.hj_HashTable = null; this.hj_CurHashValue = 0; this.hj_CurBucketNo = 0; this.hj_CurSkewBucketNo = 0; this.hj_CurTuple = null; this.hj_OuterTupleSlot = null; this.hj_HashTupleSlot = null; this.hj_NullOuterTupleSlot = null; this.hj_NullInnerTupleSlot = null; this.hj_NullOuterTupleStore = null; this.hj_FirstOuterTupleSlot = null; this.hj_JoinState = 0; this.hj_KeepNullTuples = false; this.hj_MatchedOuter = false; this.hj_OuterNotEmpty = false; }
  static at(p: HashJoinState, i: number): HashJoinState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 320;
  static $layout: Layout = [["hashclauses", 216, "ptr", 0], ["hj_OuterHash", 224, "ptr", 0], ["hj_HashTable", 232, "ptr", 0], ["hj_CurHashValue", 240, "u32", 0], ["hj_CurBucketNo", 244, "i32", 0], ["hj_CurSkewBucketNo", 248, "i32", 0], ["hj_CurTuple", 256, "ptr", 0], ["hj_OuterTupleSlot", 264, "ptr", 0], ["hj_HashTupleSlot", 272, "ptr", 0], ["hj_NullOuterTupleSlot", 280, "ptr", 0], ["hj_NullInnerTupleSlot", 288, "ptr", 0], ["hj_NullOuterTupleStore", 296, "ptr", 0], ["hj_FirstOuterTupleSlot", 304, "ptr", 0], ["hj_JoinState", 312, "i32", 0], ["hj_KeepNullTuples", 316, "bool", 0], ["hj_MatchedOuter", 317, "bool", 0], ["hj_OuterNotEmpty", 318, "bool", 0]];
}

/**
 *  MaterialState information
 *
 *   materialize nodes are used to materialize the results
 *   of a subplan into a temporary file.
 *
 *   ss.ss_ScanTupleSlot refers to output of underlying plan.
 */
export class MaterialState extends bare(ScanState) {
  /** capability flags to pass to tuplestore */
  eflags: number = 0;
  /** reached end of underlying plan? */
  eof_underlying: boolean = false;
  tuplestorestate: Tuplestorestate = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.eflags = s.eflags; this.eof_underlying = s.eof_underlying; this.tuplestorestate = s.tuplestorestate; }
  $clear(): void { super.$clear(); this.eflags = 0; this.eof_underlying = false; this.tuplestorestate = null; }
  static at(p: MaterialState, i: number): MaterialState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 240;
  static $layout: Layout = [["eflags", 224, "i32", 0], ["eof_underlying", 228, "bool", 0], ["tuplestorestate", 232, "ptr", 0]];
}

/**
 *  MemoizeState information
 *
 *   memoize nodes are used to cache recent and commonly seen results from
 *   a parameterized scan.
 */
export class MemoizeState extends bare(ScanState) {
  /** value of ExecMemoize state machine */
  mstatus: number = 0;
  /** number of cache keys */
  nkeys: number = 0;
  /** hash table for cache entries */
  hashtable: memoize_hash = null;
  /** tuple descriptor for cache keys */
  hashkeydesc: TupleDescData = null;
  /** min tuple slot for existing cache entries */
  tableslot: TupleTableSlot = null;
  /** virtual slot used for hash lookups */
  probeslot: TupleTableSlot = null;
  /** Compare exec params to hash key */
  cache_eq_expr: ExprState = null;
  param_exprs: Arr<ExprState> = null;
  /** lookup data for hash funcs nkeys in size */
  hashfunctions: FmgrInfo = null;
  /** collation for comparisons nkeys in size */
  collations: Arr<Oid> = null;
  /** bytes of memory used by cache */
  mem_used: bigint = 0n;
  /** memory limit in bytes for the cache */
  mem_limit: bigint = 0n;
  /** memory context to store cache data */
  tableContext: MemoryContextData = null;
  /** least recently used entry list */
  lru_list: dlist_head = new dlist_head();
  last_tuple: MemoizeTuple = null;
  entry: MemoizeEntry = null;
  singlerow: boolean = false;
  binary_mode: boolean = false;
  /** execution statistics */
  stats: MemoizeInstrumentation = MemoizeInstrumentation.alloc();
  /** statistics for parallel workers */
  shared_info: SharedMemoizeInfo = null;
  /** copy of Memoize.keyparamids */
  keyparamids: Bitmapset = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.mstatus = s.mstatus; this.nkeys = s.nkeys; this.hashtable = s.hashtable; this.hashkeydesc = s.hashkeydesc; this.tableslot = s.tableslot; this.probeslot = s.probeslot; this.cache_eq_expr = s.cache_eq_expr; this.param_exprs = s.param_exprs; this.hashfunctions = s.hashfunctions; this.collations = s.collations; this.mem_used = s.mem_used; this.mem_limit = s.mem_limit; this.tableContext = s.tableContext; this.lru_list.$set(s.lru_list); this.last_tuple = s.last_tuple; this.entry = s.entry; this.singlerow = s.singlerow; this.binary_mode = s.binary_mode; this.stats.$set(s.stats); this.shared_info = s.shared_info; this.keyparamids = s.keyparamids; }
  $clear(): void { super.$clear(); this.mstatus = 0; this.nkeys = 0; this.hashtable = null; this.hashkeydesc = null; this.tableslot = null; this.probeslot = null; this.cache_eq_expr = null; this.param_exprs = null; this.hashfunctions = null; this.collations = null; this.mem_used = 0n; this.mem_limit = 0n; this.tableContext = null; this.lru_list.$zero(); this.last_tuple = null; this.entry = null; this.singlerow = false; this.binary_mode = false; memset(this.stats, 0, MemoizeInstrumentation.$size); this.shared_info = null; this.keyparamids = null; }
  static at(p: MemoizeState, i: number): MemoizeState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 416;
  static $layout: Layout = [["mstatus", 224, "i32", 0], ["nkeys", 228, "i32", 0], ["hashtable", 232, "ptr", 0], ["hashkeydesc", 240, "ptr", 0], ["tableslot", 248, "ptr", 0], ["probeslot", 256, "ptr", 0], ["cache_eq_expr", 264, "ptr", 0], ["param_exprs", 272, "ptr", 0], ["hashfunctions", 280, "ptr", 0], ["collations", 288, "ptr", 0], ["mem_used", 296, "u64", 0], ["mem_limit", 304, "u64", 0], ["tableContext", 312, "ptr", 0], ["lru_list", 320, "obj", 0, () => dlist_head], ["last_tuple", 336, "ptr", 0], ["entry", 344, "ptr", 0], ["singlerow", 352, "bool", 0], ["binary_mode", 353, "bool", 0], ["stats", 360, "mem", 0, () => MemoizeInstrumentation], ["shared_info", 400, "ptr", 0], ["keyparamids", 408, "ptr", 0]];
}

/**
 *  When performing sorting by multiple keys, it's possible that the input
 *  dataset is already sorted on a prefix of those keys. We call these
 *  "presorted keys".
 *  PresortedKeyData represents information about one such key.
 */
export class PresortedKeyData extends bare(FmgrInfo) {
  /** comparison function call info */
  fcinfo: FunctionCallInfoBaseData = null;
  /** attribute number in tuple */
  attno: OffsetNumber = 0;
  constructor() { super(); this.fn_addr = null; this.fn_oid = 0; this.fn_nargs = 0; this.fn_strict = false; this.fn_retset = false; this.fn_stats = 0; this.fn_extra$v = null; this.fn_extra$p = null; this.fn_mcxt = null; this.fn_expr = null; }
  $copy(s: any): void { super.$copy(s); this.fcinfo = s.fcinfo; this.attno = s.attno; }
  $clear(): void { super.$clear(); this.fcinfo = null; this.attno = 0; }
  static at(p: PresortedKeyData, i: number): PresortedKeyData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["fcinfo", 48, "ptr", 0], ["attno", 56, "u16", 0]];
}

/** SortState information */
export class SortState extends bare(ScanState) {
  /** need random access to sort output? */
  randomAccess: boolean = false;
  /** is the result set bounded? */
  bounded: boolean = false;
  /** if bounded, how many tuples are needed */
  bound: bigint = 0n;
  /** sort completed yet? */
  sort_Done: boolean = false;
  /** value of bounded we did the sort with */
  bounded_Done: boolean = false;
  /** value of bound we did the sort with */
  bound_Done: bigint = 0n;
  /** private state of tuplesort.c */
  tuplesortstate: any = null;
  /** are we a worker? */
  am_worker: boolean = false;
  /** Datum sort instead of tuple sort? */
  datumSort: boolean = false;
  /** one entry per worker */
  shared_info: SharedSortInfo = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.randomAccess = s.randomAccess; this.bounded = s.bounded; this.bound = s.bound; this.sort_Done = s.sort_Done; this.bounded_Done = s.bounded_Done; this.bound_Done = s.bound_Done; this.tuplesortstate = s.tuplesortstate; this.am_worker = s.am_worker; this.datumSort = s.datumSort; this.shared_info = s.shared_info; }
  $clear(): void { super.$clear(); this.randomAccess = false; this.bounded = false; this.bound = 0n; this.sort_Done = false; this.bounded_Done = false; this.bound_Done = 0n; this.tuplesortstate = null; this.am_worker = false; this.datumSort = false; this.shared_info = null; }
  static at(p: SortState, i: number): SortState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 280;
  static $layout: Layout = [["randomAccess", 224, "bool", 0], ["bounded", 225, "bool", 0], ["bound", 232, "i64", 0], ["sort_Done", 240, "bool", 0], ["bounded_Done", 241, "bool", 0], ["bound_Done", 248, "i64", 0], ["tuplesortstate", 256, "ptr", 0], ["am_worker", 264, "bool", 0], ["datumSort", 265, "bool", 0], ["shared_info", 272, "ptr", 0]];
}

export class IncrementalSortState extends bare(ScanState) {
  /** is the result set bounded? */
  bounded: boolean = false;
  /** if bounded, how many tuples are needed */
  bound: bigint = 0n;
  /** finished fetching tuples from outer node */
  outerNodeDone: boolean = false;
  /** value of bound we did the sort with */
  bound_Done: bigint = 0n;
  execution_status: IncrementalSortExecutionStatus = 0;
  n_fullsort_remaining: bigint = 0n;
  /** private state of tuplesort.c */
  fullsort_state: Tuplesortstate = null;
  /** private state of tuplesort.c */
  prefixsort_state: Tuplesortstate = null;
  presorted_keys: PresortedKeyData = null;
  incsort_info: IncrementalSortInfo = IncrementalSortInfo.alloc();
  group_pivot: TupleTableSlot = null;
  transfer_tuple: TupleTableSlot = null;
  /** are we a worker? */
  am_worker: boolean = false;
  /** one entry per worker */
  shared_info: SharedIncrementalSortInfo = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.bounded = s.bounded; this.bound = s.bound; this.outerNodeDone = s.outerNodeDone; this.bound_Done = s.bound_Done; this.execution_status = s.execution_status; this.n_fullsort_remaining = s.n_fullsort_remaining; this.fullsort_state = s.fullsort_state; this.prefixsort_state = s.prefixsort_state; this.presorted_keys = s.presorted_keys; this.incsort_info.$set(s.incsort_info); this.group_pivot = s.group_pivot; this.transfer_tuple = s.transfer_tuple; this.am_worker = s.am_worker; this.shared_info = s.shared_info; }
  $clear(): void { super.$clear(); this.bounded = false; this.bound = 0n; this.outerNodeDone = false; this.bound_Done = 0n; this.execution_status = 0; this.n_fullsort_remaining = 0n; this.fullsort_state = null; this.prefixsort_state = null; this.presorted_keys = null; memset(this.incsort_info, 0, IncrementalSortInfo.$size); this.group_pivot = null; this.transfer_tuple = null; this.am_worker = false; this.shared_info = null; }
  static at(p: IncrementalSortState, i: number): IncrementalSortState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 424;
  static $layout: Layout = [["bounded", 224, "bool", 0], ["bound", 232, "i64", 0], ["outerNodeDone", 240, "bool", 0], ["bound_Done", 248, "i64", 0], ["execution_status", 256, "e32", 0], ["n_fullsort_remaining", 264, "i64", 0], ["fullsort_state", 272, "ptr", 0], ["prefixsort_state", 280, "ptr", 0], ["presorted_keys", 288, "ptr", 0], ["incsort_info", 296, "mem", 0, () => IncrementalSortInfo], ["group_pivot", 392, "ptr", 0], ["transfer_tuple", 400, "ptr", 0], ["am_worker", 408, "bool", 0], ["shared_info", 416, "ptr", 0]];
}

/** GroupState information */
export class GroupState extends bare(ScanState) {
  /** equality function */
  eqfunction: ExprState = null;
  /** indicates completion of Group scan */
  grp_done: boolean = false;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.eqfunction = s.eqfunction; this.grp_done = s.grp_done; }
  $clear(): void { super.$clear(); this.eqfunction = null; this.grp_done = false; }
  static at(p: GroupState, i: number): GroupState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 240;
  static $layout: Layout = [["eqfunction", 224, "ptr", 0], ["grp_done", 232, "bool", 0]];
}

export class AggState extends bare(ScanState) {
  /** all Aggref nodes in targetlist & quals */
  aggs: List = null;
  /** length of list (could be zero!) */
  numaggs: number = 0;
  /** number of pertrans items */
  numtrans: number = 0;
  /** strategy mode */
  aggstrategy: AggStrategy = 0;
  /** agg-splitting mode, see nodes.h */
  aggsplit: AggSplit = 0;
  /** pointer to current phase data */
  phase: AggStatePerPhaseData = null;
  /** number of phases (including phase 0) */
  numphases: number = 0;
  /** current phase number */
  current_phase: number = 0;
  /** per-Aggref information */
  peragg: AggStatePerAggData = null;
  /** per-Trans state information */
  pertrans: AggStatePerTransData = null;
  /** econtexts for long-lived data (hashtable) */
  hashcontext: ExprContext = null;
  /** econtexts for long-lived data (per GS) */
  aggcontexts: Arr<ExprContext> = null;
  /** econtext for input expressions */
  tmpcontext: ExprContext = null;
  /** currently active aggcontext */
  curaggcontext: ExprContext = null;
  /** currently active aggregate, if any */
  curperagg: AggStatePerAggData = null;
  /** currently active trans state, if any */
  curpertrans: AggStatePerTransData = null;
  /** indicates end of input */
  input_done: boolean = false;
  /** indicates completion of Agg scan */
  agg_done: boolean = false;
  /** The last projected grouping set */
  projected_set: number = 0;
  /** The current grouping set being evaluated */
  current_set: number = 0;
  /** grouped cols in current projection */
  grouped_cols: Bitmapset = null;
  /** list of all grouped cols in DESC order */
  all_grouped_cols: List = null;
  /** all columns needed from the outer plan */
  colnos_needed: Bitmapset = null;
  /** highest colno needed from outer plan */
  max_colno_needed: number = 0;
  /** are all cols from outer plan needed? */
  all_cols_needed: boolean = false;
  /** The max number of sets in any phase */
  maxsets: number = 0;
  /** array of all phases */
  phases: AggStatePerPhaseData = null;
  /** sorted input to phases > 1 */
  sort_in: Tuplesortstate = null;
  /** input is copied here for next phase */
  sort_out: Tuplesortstate = null;
  /** slot for sort results */
  sort_slot: TupleTableSlot = null;
  pergroups: Arr<AggStatePerGroupData> = null;
  /** copy of first tuple of current group */
  grp_firstTuple: HeapTupleData = null;
  /** hash table filled yet? */
  table_filled: boolean = false;
  num_hashes: number = 0;
  /** memory for hash table bucket array */
  hash_metacxt: MemoryContextData = null;
  /** memory for hash table tuples */
  hash_tuplescxt: MemoryContextData = null;
  /** tape set for hash spill tapes */
  hash_tapeset: LogicalTapeSet = null;
  hash_spills: HashAggSpill = null;
  /** for reading spill files */
  hash_spill_rslot: TupleTableSlot = null;
  /** for writing spill files */
  hash_spill_wslot: TupleTableSlot = null;
  /** hash batches remaining to be processed */
  hash_batches: List = null;
  /** ever spilled during this execution? */
  hash_ever_spilled: boolean = false;
  hash_spill_mode: boolean = false;
  /** limit before spilling hash table */
  hash_mem_limit$v: number = 0;
  hash_mem_limit$p: Arr<number> = null;
  get hash_mem_limit(): number { const p = this.hash_mem_limit$p; return p === null ? this.hash_mem_limit$v : p[0]; }
  set hash_mem_limit(v: number) { const p = this.hash_mem_limit$p; if (p === null) this.hash_mem_limit$v = v; else p[0] = v; }
  get hash_mem_limit$(): Arr<number> { return (this.hash_mem_limit$p ??= fieldBox(this.hash_mem_limit$v, "un64")); }
  /** limit before spilling hash table */
  hash_ngroups_limit$v: bigint = 0n;
  hash_ngroups_limit$p: Arr<bigint> = null;
  get hash_ngroups_limit(): bigint { const p = this.hash_ngroups_limit$p; return p === null ? this.hash_ngroups_limit$v : p[0]; }
  set hash_ngroups_limit(v: bigint) { const p = this.hash_ngroups_limit$p; if (p === null) this.hash_ngroups_limit$v = v; else p[0] = v; }
  get hash_ngroups_limit$(): Arr<bigint> { return (this.hash_ngroups_limit$p ??= fieldBox(this.hash_ngroups_limit$v, "u64")); }
  hash_planned_partitions$v: number = 0;
  hash_planned_partitions$p: Arr<number> = null;
  get hash_planned_partitions(): number { const p = this.hash_planned_partitions$p; return p === null ? this.hash_planned_partitions$v : p[0]; }
  set hash_planned_partitions(v: number) { const p = this.hash_planned_partitions$p; if (p === null) this.hash_planned_partitions$v = v; else p[0] = v; }
  get hash_planned_partitions$(): Arr<number> { return (this.hash_planned_partitions$p ??= fieldBox(this.hash_planned_partitions$v, "i32")); }
  /** estimate revised during execution */
  hashentrysize: number = 0;
  /** peak hash table memory usage */
  hash_mem_peak: number = 0;
  hash_ngroups_current: bigint = 0n;
  /** kB of disk space used */
  hash_disk_used: bigint = 0n;
  /** batches used during entire execution */
  hash_batches_used: number = 0;
  /** array of per-hashtable data */
  perhash: AggStatePerHashData = null;
  hash_pergroup: Arr<AggStatePerGroupData> = null;
  all_pergroups: Arr<AggStatePerGroupData> = null;
  /** one entry per worker */
  shared_info: SharedAggInfo = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.aggs = s.aggs; this.numaggs = s.numaggs; this.numtrans = s.numtrans; this.aggstrategy = s.aggstrategy; this.aggsplit = s.aggsplit; this.phase = s.phase; this.numphases = s.numphases; this.current_phase = s.current_phase; this.peragg = s.peragg; this.pertrans = s.pertrans; this.hashcontext = s.hashcontext; this.aggcontexts = s.aggcontexts; this.tmpcontext = s.tmpcontext; this.curaggcontext = s.curaggcontext; this.curperagg = s.curperagg; this.curpertrans = s.curpertrans; this.input_done = s.input_done; this.agg_done = s.agg_done; this.projected_set = s.projected_set; this.current_set = s.current_set; this.grouped_cols = s.grouped_cols; this.all_grouped_cols = s.all_grouped_cols; this.colnos_needed = s.colnos_needed; this.max_colno_needed = s.max_colno_needed; this.all_cols_needed = s.all_cols_needed; this.maxsets = s.maxsets; this.phases = s.phases; this.sort_in = s.sort_in; this.sort_out = s.sort_out; this.sort_slot = s.sort_slot; this.pergroups = s.pergroups; this.grp_firstTuple = s.grp_firstTuple; this.table_filled = s.table_filled; this.num_hashes = s.num_hashes; this.hash_metacxt = s.hash_metacxt; this.hash_tuplescxt = s.hash_tuplescxt; this.hash_tapeset = s.hash_tapeset; this.hash_spills = s.hash_spills; this.hash_spill_rslot = s.hash_spill_rslot; this.hash_spill_wslot = s.hash_spill_wslot; this.hash_batches = s.hash_batches; this.hash_ever_spilled = s.hash_ever_spilled; this.hash_spill_mode = s.hash_spill_mode; this.hash_mem_limit = s.hash_mem_limit; this.hash_ngroups_limit = s.hash_ngroups_limit; this.hash_planned_partitions = s.hash_planned_partitions; this.hashentrysize = s.hashentrysize; this.hash_mem_peak = s.hash_mem_peak; this.hash_ngroups_current = s.hash_ngroups_current; this.hash_disk_used = s.hash_disk_used; this.hash_batches_used = s.hash_batches_used; this.perhash = s.perhash; this.hash_pergroup = s.hash_pergroup; this.all_pergroups = s.all_pergroups; this.shared_info = s.shared_info; }
  $clear(): void { super.$clear(); this.aggs = null; this.numaggs = 0; this.numtrans = 0; this.aggstrategy = 0; this.aggsplit = 0; this.phase = null; this.numphases = 0; this.current_phase = 0; this.peragg = null; this.pertrans = null; this.hashcontext = null; this.aggcontexts = null; this.tmpcontext = null; this.curaggcontext = null; this.curperagg = null; this.curpertrans = null; this.input_done = false; this.agg_done = false; this.projected_set = 0; this.current_set = 0; this.grouped_cols = null; this.all_grouped_cols = null; this.colnos_needed = null; this.max_colno_needed = 0; this.all_cols_needed = false; this.maxsets = 0; this.phases = null; this.sort_in = null; this.sort_out = null; this.sort_slot = null; this.pergroups = null; this.grp_firstTuple = null; this.table_filled = false; this.num_hashes = 0; this.hash_metacxt = null; this.hash_tuplescxt = null; this.hash_tapeset = null; this.hash_spills = null; this.hash_spill_rslot = null; this.hash_spill_wslot = null; this.hash_batches = null; this.hash_ever_spilled = false; this.hash_spill_mode = false; this.hash_mem_limit = 0; this.hash_ngroups_limit = 0n; this.hash_planned_partitions = 0; this.hashentrysize = 0; this.hash_mem_peak = 0; this.hash_ngroups_current = 0n; this.hash_disk_used = 0n; this.hash_batches_used = 0; this.perhash = null; this.hash_pergroup = null; this.all_pergroups = null; this.shared_info = null; }
  static at(p: AggState, i: number): AggState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 600;
  static $layout: Layout = [["aggs", 224, "ptr", 0], ["numaggs", 232, "i32", 0], ["numtrans", 236, "i32", 0], ["aggstrategy", 240, "e32", 0], ["aggsplit", 244, "e32", 0], ["phase", 248, "ptr", 0], ["numphases", 256, "i32", 0], ["current_phase", 260, "i32", 0], ["peragg", 264, "ptr", 0], ["pertrans", 272, "ptr", 0], ["hashcontext", 280, "ptr", 0], ["aggcontexts", 288, "ptr", 0], ["tmpcontext", 296, "ptr", 0], ["curaggcontext", 304, "ptr", 0], ["curperagg", 312, "ptr", 0], ["curpertrans", 320, "ptr", 0], ["input_done", 328, "bool", 0], ["agg_done", 329, "bool", 0], ["projected_set", 332, "i32", 0], ["current_set", 336, "i32", 0], ["grouped_cols", 344, "ptr", 0], ["all_grouped_cols", 352, "ptr", 0], ["colnos_needed", 360, "ptr", 0], ["max_colno_needed", 368, "i32", 0], ["all_cols_needed", 372, "bool", 0], ["maxsets", 376, "i32", 0], ["phases", 384, "ptr", 0], ["sort_in", 392, "ptr", 0], ["sort_out", 400, "ptr", 0], ["sort_slot", 408, "ptr", 0], ["pergroups", 416, "ptr", 0], ["grp_firstTuple", 424, "ptr", 0], ["table_filled", 432, "bool", 0], ["num_hashes", 436, "i32", 0], ["hash_metacxt", 440, "ptr", 0], ["hash_tuplescxt", 448, "ptr", 0], ["hash_tapeset", 456, "ptr", 0], ["hash_spills", 464, "ptr", 0], ["hash_spill_rslot", 472, "ptr", 0], ["hash_spill_wslot", 480, "ptr", 0], ["hash_batches", 488, "ptr", 0], ["hash_ever_spilled", 496, "bool", 0], ["hash_spill_mode", 497, "bool", 0], ["hash_mem_limit", 504, "un64", 0], ["hash_ngroups_limit", 512, "u64", 0], ["hash_planned_partitions", 520, "i32", 0], ["hashentrysize", 528, "f64", 0], ["hash_mem_peak", 536, "un64", 0], ["hash_ngroups_current", 544, "u64", 0], ["hash_disk_used", 552, "u64", 0], ["hash_batches_used", 560, "i32", 0], ["perhash", 568, "ptr", 0], ["hash_pergroup", 576, "ptr", 0], ["all_pergroups", 584, "ptr", 0], ["shared_info", 592, "ptr", 0]];
}

export class WindowAggState extends bare(ScanState) {
  /** all WindowFunc nodes in targetlist */
  funcs: List = null;
  /** total number of window functions */
  numfuncs: number = 0;
  /** number that are plain aggregates */
  numaggs: number = 0;
  /** per-window-function information */
  perfunc: WindowStatePerFuncData = null;
  /** per-plain-aggregate information */
  peragg: WindowStatePerAggData = null;
  /** equality funcs for partition columns */
  partEqfunction: ExprState = null;
  /** equality funcs for ordering columns */
  ordEqfunction: ExprState = null;
  /** stores rows of current partition */
  buffer: Tuplestorestate = null;
  /** read pointer # for current row */
  current_ptr: number = 0;
  /** read pointer # for frame head, if used */
  framehead_ptr: number = 0;
  /** read pointer # for frame tail, if used */
  frametail_ptr: number = 0;
  /** read pointer # for group tail, if used */
  grouptail_ptr: number = 0;
  /** total # of rows in buffer */
  spooled_rows: bigint = 0n;
  /** position of current row in partition */
  currentpos: bigint = 0n;
  /** current frame head position */
  frameheadpos: bigint = 0n;
  /** current frame tail position (frame end+1) */
  frametailpos: bigint = 0n;
  /** winobj for aggregate fetches */
  agg_winobj: WindowObjectData = null;
  /** start row for current aggregates */
  aggregatedbase: bigint = 0n;
  /** rows before this one are aggregated */
  aggregatedupto: bigint = 0n;
  /** run status of WindowAggState */
  status: WindowAggStatus = 0;
  /** frame_clause options, see WindowDef */
  frameOptions: number = 0;
  /** expression for starting bound offset */
  startOffset: ExprState = null;
  /** expression for ending bound offset */
  endOffset: ExprState = null;
  /** result of startOffset evaluation */
  startOffsetValue: Datum = 0;
  /** result of endOffset evaluation */
  endOffsetValue: Datum = 0;
  /** in_range function for startOffset */
  startInRangeFunc: FmgrInfo = new FmgrInfo();
  /** in_range function for endOffset */
  endInRangeFunc: FmgrInfo = new FmgrInfo();
  /** collation for in_range tests */
  inRangeColl: Oid = 0;
  /** use ASC sort order for in_range tests? */
  inRangeAsc: boolean = false;
  /** nulls sort first for in_range tests? */
  inRangeNullsFirst: boolean = false;
  use_pass_through: boolean = false;
  top_window: boolean = false;
  runcondition: ExprState = null;
  /** peer group # of current row in partition */
  currentgroup: bigint = 0n;
  /** peer group # of frame head row */
  frameheadgroup: bigint = 0n;
  /** peer group # of frame tail row */
  frametailgroup: bigint = 0n;
  /** current row's peer group head position */
  groupheadpos: bigint = 0n;
  /** " " " " tail position (group end+1) */
  grouptailpos: bigint = 0n;
  /** context for partition-lifespan data */
  partcontext: MemoryContextData = null;
  /** shared context for aggregate working data */
  aggcontext: MemoryContextData = null;
  /** current aggregate's working data */
  curaggcontext: MemoryContextData = null;
  /** short-term evaluation context */
  tmpcontext: ExprContext = null;
  /** true if the scan is starting */
  all_first: boolean = false;
  partition_spooled: boolean = false;
  /** true if begin_partition needs to be called */
  next_partition: boolean = false;
  more_partitions: boolean = false;
  framehead_valid: boolean = false;
  frametail_valid: boolean = false;
  grouptail_valid: boolean = false;
  first_part_slot: TupleTableSlot = null;
  /** first tuple of current frame */
  framehead_slot: TupleTableSlot = null;
  /** first tuple after current frame */
  frametail_slot: TupleTableSlot = null;
  agg_row_slot: TupleTableSlot = null;
  temp_slot_1: TupleTableSlot = null;
  temp_slot_2: TupleTableSlot = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; this.ss_currentRelation = null; this.ss_currentScanDesc = null; this.ss_ScanTupleSlot = null; }
  $copy(s: any): void { super.$copy(s); this.funcs = s.funcs; this.numfuncs = s.numfuncs; this.numaggs = s.numaggs; this.perfunc = s.perfunc; this.peragg = s.peragg; this.partEqfunction = s.partEqfunction; this.ordEqfunction = s.ordEqfunction; this.buffer = s.buffer; this.current_ptr = s.current_ptr; this.framehead_ptr = s.framehead_ptr; this.frametail_ptr = s.frametail_ptr; this.grouptail_ptr = s.grouptail_ptr; this.spooled_rows = s.spooled_rows; this.currentpos = s.currentpos; this.frameheadpos = s.frameheadpos; this.frametailpos = s.frametailpos; this.agg_winobj = s.agg_winobj; this.aggregatedbase = s.aggregatedbase; this.aggregatedupto = s.aggregatedupto; this.status = s.status; this.frameOptions = s.frameOptions; this.startOffset = s.startOffset; this.endOffset = s.endOffset; this.startOffsetValue = s.startOffsetValue; this.endOffsetValue = s.endOffsetValue; this.startInRangeFunc.$set(s.startInRangeFunc); this.endInRangeFunc.$set(s.endInRangeFunc); this.inRangeColl = s.inRangeColl; this.inRangeAsc = s.inRangeAsc; this.inRangeNullsFirst = s.inRangeNullsFirst; this.use_pass_through = s.use_pass_through; this.top_window = s.top_window; this.runcondition = s.runcondition; this.currentgroup = s.currentgroup; this.frameheadgroup = s.frameheadgroup; this.frametailgroup = s.frametailgroup; this.groupheadpos = s.groupheadpos; this.grouptailpos = s.grouptailpos; this.partcontext = s.partcontext; this.aggcontext = s.aggcontext; this.curaggcontext = s.curaggcontext; this.tmpcontext = s.tmpcontext; this.all_first = s.all_first; this.partition_spooled = s.partition_spooled; this.next_partition = s.next_partition; this.more_partitions = s.more_partitions; this.framehead_valid = s.framehead_valid; this.frametail_valid = s.frametail_valid; this.grouptail_valid = s.grouptail_valid; this.first_part_slot = s.first_part_slot; this.framehead_slot = s.framehead_slot; this.frametail_slot = s.frametail_slot; this.agg_row_slot = s.agg_row_slot; this.temp_slot_1 = s.temp_slot_1; this.temp_slot_2 = s.temp_slot_2; }
  $clear(): void { super.$clear(); this.funcs = null; this.numfuncs = 0; this.numaggs = 0; this.perfunc = null; this.peragg = null; this.partEqfunction = null; this.ordEqfunction = null; this.buffer = null; this.current_ptr = 0; this.framehead_ptr = 0; this.frametail_ptr = 0; this.grouptail_ptr = 0; this.spooled_rows = 0n; this.currentpos = 0n; this.frameheadpos = 0n; this.frametailpos = 0n; this.agg_winobj = null; this.aggregatedbase = 0n; this.aggregatedupto = 0n; this.status = 0; this.frameOptions = 0; this.startOffset = null; this.endOffset = null; this.startOffsetValue = 0; this.endOffsetValue = 0; this.startInRangeFunc.$zero(); this.endInRangeFunc.$zero(); this.inRangeColl = 0; this.inRangeAsc = false; this.inRangeNullsFirst = false; this.use_pass_through = false; this.top_window = false; this.runcondition = null; this.currentgroup = 0n; this.frameheadgroup = 0n; this.frametailgroup = 0n; this.groupheadpos = 0n; this.grouptailpos = 0n; this.partcontext = null; this.aggcontext = null; this.curaggcontext = null; this.tmpcontext = null; this.all_first = false; this.partition_spooled = false; this.next_partition = false; this.more_partitions = false; this.framehead_valid = false; this.frametail_valid = false; this.grouptail_valid = false; this.first_part_slot = null; this.framehead_slot = null; this.frametail_slot = null; this.agg_row_slot = null; this.temp_slot_1 = null; this.temp_slot_2 = null; }
  static at(p: WindowAggState, i: number): WindowAggState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 632;
  static $layout: Layout = [["funcs", 224, "ptr", 0], ["numfuncs", 232, "i32", 0], ["numaggs", 236, "i32", 0], ["perfunc", 240, "ptr", 0], ["peragg", 248, "ptr", 0], ["partEqfunction", 256, "ptr", 0], ["ordEqfunction", 264, "ptr", 0], ["buffer", 272, "ptr", 0], ["current_ptr", 280, "i32", 0], ["framehead_ptr", 284, "i32", 0], ["frametail_ptr", 288, "i32", 0], ["grouptail_ptr", 292, "i32", 0], ["spooled_rows", 296, "i64", 0], ["currentpos", 304, "i64", 0], ["frameheadpos", 312, "i64", 0], ["frametailpos", 320, "i64", 0], ["agg_winobj", 328, "ptr", 0], ["aggregatedbase", 336, "i64", 0], ["aggregatedupto", 344, "i64", 0], ["status", 352, "e32", 0], ["frameOptions", 356, "i32", 0], ["startOffset", 360, "ptr", 0], ["endOffset", 368, "ptr", 0], ["startOffsetValue", 376, "datum", 0], ["endOffsetValue", 384, "datum", 0], ["startInRangeFunc", 392, "obj", 0, () => FmgrInfo], ["endInRangeFunc", 440, "obj", 0, () => FmgrInfo], ["inRangeColl", 488, "u32", 0], ["inRangeAsc", 492, "bool", 0], ["inRangeNullsFirst", 493, "bool", 0], ["use_pass_through", 494, "bool", 0], ["top_window", 495, "bool", 0], ["runcondition", 496, "ptr", 0], ["currentgroup", 504, "i64", 0], ["frameheadgroup", 512, "i64", 0], ["frametailgroup", 520, "i64", 0], ["groupheadpos", 528, "i64", 0], ["grouptailpos", 536, "i64", 0], ["partcontext", 544, "ptr", 0], ["aggcontext", 552, "ptr", 0], ["curaggcontext", 560, "ptr", 0], ["tmpcontext", 568, "ptr", 0], ["all_first", 576, "bool", 0], ["partition_spooled", 577, "bool", 0], ["next_partition", 578, "bool", 0], ["more_partitions", 579, "bool", 0], ["framehead_valid", 580, "bool", 0], ["frametail_valid", 581, "bool", 0], ["grouptail_valid", 582, "bool", 0], ["first_part_slot", 584, "ptr", 0], ["framehead_slot", 592, "ptr", 0], ["frametail_slot", 600, "ptr", 0], ["agg_row_slot", 608, "ptr", 0], ["temp_slot_1", 616, "ptr", 0], ["temp_slot_2", 624, "ptr", 0]];
}

/**
 *  UniqueState information
 *
 *   Unique nodes are used "on top of" sort nodes to discard
 *   duplicate tuples returned from the sort phase.  Basically
 *   all it does is compare the current tuple from the subplan
 *   with the previously fetched tuple (stored in its result slot).
 *   If the two are identical in all interesting fields, then
 *   we just fetch another tuple from the sort and try again.
 */
export class UniqueState extends bare(PlanState) {
  /** tuple equality qual */
  eqfunction: ExprState = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; }
  $copy(s: any): void { super.$copy(s); this.eqfunction = s.eqfunction; }
  $clear(): void { super.$clear(); this.eqfunction = null; }
  static at(p: UniqueState, i: number): UniqueState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 208;
  static $layout: Layout = [["eqfunction", 200, "ptr", 0]];
}

/**
 * GatherState information
 *
 *   Gather nodes launch 1 or more parallel workers, run a subplan
 *   in those workers, and collect the results.
 */
export class GatherState extends bare(PlanState) {
  /** workers launched? */
  initialized: boolean = false;
  /** need to read from local plan? */
  need_to_scan_locally: boolean = false;
  /** tuple bound, see ExecSetTupleBound */
  tuples_needed: bigint = 0n;
  funnel_slot: TupleTableSlot = null;
  pei: ParallelExecutorInfo = null;
  /** original number of workers */
  nworkers_launched: number = 0;
  /** number of still-active workers */
  nreaders: number = 0;
  /** next one to try to read from */
  nextreader: number = 0;
  /** array with nreaders active entries */
  reader: Arr<TupleQueueReader> = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; }
  $copy(s: any): void { super.$copy(s); this.initialized = s.initialized; this.need_to_scan_locally = s.need_to_scan_locally; this.tuples_needed = s.tuples_needed; this.funnel_slot = s.funnel_slot; this.pei = s.pei; this.nworkers_launched = s.nworkers_launched; this.nreaders = s.nreaders; this.nextreader = s.nextreader; this.reader = s.reader; }
  $clear(): void { super.$clear(); this.initialized = false; this.need_to_scan_locally = false; this.tuples_needed = 0n; this.funnel_slot = null; this.pei = null; this.nworkers_launched = 0; this.nreaders = 0; this.nextreader = 0; this.reader = null; }
  static at(p: GatherState, i: number): GatherState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 256;
  static $layout: Layout = [["initialized", 200, "bool", 0], ["need_to_scan_locally", 201, "bool", 0], ["tuples_needed", 208, "i64", 0], ["funnel_slot", 216, "ptr", 0], ["pei", 224, "ptr", 0], ["nworkers_launched", 232, "i32", 0], ["nreaders", 236, "i32", 0], ["nextreader", 240, "i32", 0], ["reader", 248, "ptr", 0]];
}

export class GatherMergeState extends bare(PlanState) {
  /** workers launched? */
  initialized: boolean = false;
  /** gather_merge_init() done? */
  gm_initialized: boolean = false;
  /** need to read from local plan? */
  need_to_scan_locally: boolean = false;
  /** tuple bound, see ExecSetTupleBound */
  tuples_needed: bigint = 0n;
  /** descriptor for subplan result tuples */
  tupDesc: TupleDescData = null;
  /** number of sort columns */
  gm_nkeys: number = 0;
  /** array of length gm_nkeys */
  gm_sortkeys: SortSupportData = null;
  pei: ParallelExecutorInfo = null;
  /** original number of workers */
  nworkers_launched: number = 0;
  /** number of active workers */
  nreaders: number = 0;
  /** array with nreaders+1 entries */
  gm_slots: Arr<TupleTableSlot> = null;
  /** array with nreaders active entries */
  reader: Arr<TupleQueueReader> = null;
  /** nreaders tuple buffers */
  gm_tuple_buffers: GMReaderTupleBuffer = null;
  /** binary heap of slot indices */
  gm_heap: binaryheap = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; }
  $copy(s: any): void { super.$copy(s); this.initialized = s.initialized; this.gm_initialized = s.gm_initialized; this.need_to_scan_locally = s.need_to_scan_locally; this.tuples_needed = s.tuples_needed; this.tupDesc = s.tupDesc; this.gm_nkeys = s.gm_nkeys; this.gm_sortkeys = s.gm_sortkeys; this.pei = s.pei; this.nworkers_launched = s.nworkers_launched; this.nreaders = s.nreaders; this.gm_slots = s.gm_slots; this.reader = s.reader; this.gm_tuple_buffers = s.gm_tuple_buffers; this.gm_heap = s.gm_heap; }
  $clear(): void { super.$clear(); this.initialized = false; this.gm_initialized = false; this.need_to_scan_locally = false; this.tuples_needed = 0n; this.tupDesc = null; this.gm_nkeys = 0; this.gm_sortkeys = null; this.pei = null; this.nworkers_launched = 0; this.nreaders = 0; this.gm_slots = null; this.reader = null; this.gm_tuple_buffers = null; this.gm_heap = null; }
  static at(p: GatherMergeState, i: number): GatherMergeState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 288;
  static $layout: Layout = [["initialized", 200, "bool", 0], ["gm_initialized", 201, "bool", 0], ["need_to_scan_locally", 202, "bool", 0], ["tuples_needed", 208, "i64", 0], ["tupDesc", 216, "ptr", 0], ["gm_nkeys", 224, "i32", 0], ["gm_sortkeys", 232, "ptr", 0], ["pei", 240, "ptr", 0], ["nworkers_launched", 248, "i32", 0], ["nreaders", 252, "i32", 0], ["gm_slots", 256, "ptr", 0], ["reader", 264, "ptr", 0], ["gm_tuple_buffers", 272, "ptr", 0], ["gm_heap", 280, "ptr", 0]];
}

/** HashState information */
export class HashState extends bare(PlanState) {
  /** hash table for the hashjoin */
  hashtable: HashJoinTableData = null;
  /** ExprState to get hash value */
  hash_expr: ExprState = null;
  /** lookup data for skew hash function */
  skew_hashfunction: FmgrInfo = null;
  /** collation to call skew_hashfunction with */
  skew_collation: Oid = 0;
  /** where to put null-keyed tuples */
  null_tuple_store: Tuplestorestate = null;
  /** do we need to save such tuples? */
  keep_null_tuples: boolean = false;
  shared_info: SharedHashInfo = null;
  hinstrument: HashInstrumentation = null;
  parallel_state: ParallelHashJoinState = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; }
  $copy(s: any): void { super.$copy(s); this.hashtable = s.hashtable; this.hash_expr = s.hash_expr; this.skew_hashfunction = s.skew_hashfunction; this.skew_collation = s.skew_collation; this.null_tuple_store = s.null_tuple_store; this.keep_null_tuples = s.keep_null_tuples; this.shared_info = s.shared_info; this.hinstrument = s.hinstrument; this.parallel_state = s.parallel_state; }
  $clear(): void { super.$clear(); this.hashtable = null; this.hash_expr = null; this.skew_hashfunction = null; this.skew_collation = 0; this.null_tuple_store = null; this.keep_null_tuples = false; this.shared_info = null; this.hinstrument = null; this.parallel_state = null; }
  static at(p: HashState, i: number): HashState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 272;
  static $layout: Layout = [["hashtable", 200, "ptr", 0], ["hash_expr", 208, "ptr", 0], ["skew_hashfunction", 216, "ptr", 0], ["skew_collation", 224, "u32", 0], ["null_tuple_store", 232, "ptr", 0], ["keep_null_tuples", 240, "bool", 0], ["shared_info", 248, "ptr", 0], ["hinstrument", 256, "ptr", 0], ["parallel_state", 264, "ptr", 0]];
}

/**
 *  SetOpState information
 *
 *   SetOp nodes support either sorted or hashed de-duplication.
 *   The sorted mode is a bit like MergeJoin, the hashed mode like Agg.
 */
export class SetOpStatePerInput extends Struct {
  /** first tuple of current group */
  firstTupleSlot: TupleTableSlot = null;
  /** number of tuples in current group */
  numTuples: bigint = 0n;
  /** next input tuple, if already read */
  nextTupleSlot: TupleTableSlot = null;
  /** do we need to load a new group? */
  needGroup: boolean = false;
  $copy(s: any): void { this.firstTupleSlot = s.firstTupleSlot; this.numTuples = s.numTuples; this.nextTupleSlot = s.nextTupleSlot; this.needGroup = s.needGroup; }
  $clear(): void { this.firstTupleSlot = null; this.numTuples = 0n; this.nextTupleSlot = null; this.needGroup = false; }
  static at(p: SetOpStatePerInput, i: number): SetOpStatePerInput { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["firstTupleSlot", 0, "ptr", 0], ["numTuples", 8, "i64", 0], ["nextTupleSlot", 16, "ptr", 0], ["needGroup", 24, "bool", 0]];
}

export class SetOpState extends bare(PlanState) {
  /** indicates completion of output scan */
  setop_done: boolean = false;
  /** number of dups left to output */
  numOutput: bigint = 0n;
  /** number of grouping columns */
  numCols: number = 0;
  /** per-grouping-field sort data */
  sortKeys: SortSupportData = null;
  /** current outer-relation input state */
  leftInput: SetOpStatePerInput = new SetOpStatePerInput();
  /** current inner-relation input state */
  rightInput: SetOpStatePerInput = new SetOpStatePerInput();
  /** have we read the first tuples yet? */
  need_init: boolean = false;
  /** per-grouping-field equality fns */
  eqfuncoids$v: Arr<Oid> = null;
  eqfuncoids$p: Arr<Arr<Oid>> = null;
  get eqfuncoids(): Arr<Oid> { const p = this.eqfuncoids$p; return p === null ? this.eqfuncoids$v : p[0]; }
  set eqfuncoids(v: Arr<Oid>) { const p = this.eqfuncoids$p; if (p === null) this.eqfuncoids$v = v; else p[0] = v; }
  get eqfuncoids$(): Arr<Arr<Oid>> { return (this.eqfuncoids$p ??= fieldBox(this.eqfuncoids$v, "ptr")); }
  /** per-grouping-field hash fns */
  hashfunctions$v: FmgrInfo = null;
  hashfunctions$p: Arr<FmgrInfo> = null;
  get hashfunctions(): FmgrInfo { const p = this.hashfunctions$p; return p === null ? this.hashfunctions$v : p[0]; }
  set hashfunctions(v: FmgrInfo) { const p = this.hashfunctions$p; if (p === null) this.hashfunctions$v = v; else p[0] = v; }
  get hashfunctions$(): Arr<FmgrInfo> { return (this.hashfunctions$p ??= fieldBox(this.hashfunctions$v, "ptr")); }
  /** hash table with one entry per group */
  hashtable: TupleHashTableData = null;
  /** context containing hash table's tuples */
  tuplesContext: MemoryContextData = null;
  /** hash table filled yet? */
  table_filled: boolean = false;
  /** for iterating through hash table */
  hashiter: tuplehash_iterator = new tuplehash_iterator();
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; }
  $copy(s: any): void { super.$copy(s); this.setop_done = s.setop_done; this.numOutput = s.numOutput; this.numCols = s.numCols; this.sortKeys = s.sortKeys; this.leftInput.$set(s.leftInput); this.rightInput.$set(s.rightInput); this.need_init = s.need_init; this.eqfuncoids = s.eqfuncoids; this.hashfunctions = s.hashfunctions; this.hashtable = s.hashtable; this.tuplesContext = s.tuplesContext; this.table_filled = s.table_filled; this.hashiter.$set(s.hashiter); }
  $clear(): void { super.$clear(); this.setop_done = false; this.numOutput = 0n; this.numCols = 0; this.sortKeys = null; this.leftInput.$zero(); this.rightInput.$zero(); this.need_init = false; this.eqfuncoids = null; this.hashfunctions = null; this.hashtable = null; this.tuplesContext = null; this.table_filled = false; this.hashiter.$zero(); }
  static at(p: SetOpState, i: number): SetOpState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 352;
  static $layout: Layout = [["setop_done", 200, "bool", 0], ["numOutput", 208, "i64", 0], ["numCols", 216, "i32", 0], ["sortKeys", 224, "ptr", 0], ["leftInput", 232, "obj", 0, () => SetOpStatePerInput], ["rightInput", 264, "obj", 0, () => SetOpStatePerInput], ["need_init", 296, "bool", 0], ["eqfuncoids", 304, "ptr", 0], ["hashfunctions", 312, "ptr", 0], ["hashtable", 320, "ptr", 0], ["tuplesContext", 328, "ptr", 0], ["table_filled", 336, "bool", 0], ["hashiter", 340, "obj", 0, () => tuplehash_iterator]];
}

/**
 *  LockRowsState information
 *
 *   LockRows nodes are used to enforce FOR [KEY] UPDATE/SHARE locking.
 */
export class LockRowsState extends bare(PlanState) {
  /** List of ExecAuxRowMarks */
  lr_arowMarks: List = null;
  /** for evaluating EvalPlanQual rechecks */
  lr_epqstate: EPQState = new EPQState();
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; }
  $copy(s: any): void { super.$copy(s); this.lr_arowMarks = s.lr_arowMarks; this.lr_epqstate.$set(s.lr_epqstate); }
  $clear(): void { super.$clear(); this.lr_arowMarks = null; this.lr_epqstate.$zero(); }
  static at(p: LockRowsState, i: number): LockRowsState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 312;
  static $layout: Layout = [["lr_arowMarks", 200, "ptr", 0], ["lr_epqstate", 208, "obj", 0, () => EPQState]];
}

export class LimitState extends bare(PlanState) {
  /** OFFSET parameter, or NULL if none */
  limitOffset: ExprState = null;
  /** COUNT parameter, or NULL if none */
  limitCount: ExprState = null;
  /** limit specification type */
  limitOption: LimitOption = 0;
  /** current OFFSET value */
  offset: bigint = 0n;
  /** current COUNT, if any */
  count: bigint = 0n;
  /** if true, ignore count */
  noCount: boolean = false;
  /** state machine status, as above */
  lstate: LimitStateCond = 0;
  /** 1-based index of last tuple returned */
  position: bigint = 0n;
  /** tuple last obtained from subplan */
  subSlot: TupleTableSlot = null;
  eqfunction: ExprState = null;
  /** slot for evaluation of ties */
  last_slot: TupleTableSlot = null;
  constructor() { super(); this.type = 0; this.plan = null; this.state = null; this.ExecProcNode = null; this.ExecProcNodeReal = null; this.instrument = null; this.worker_instrument = null; this.worker_jit_instrument = null; this.qual = null; this.lefttree = null; this.righttree = null; this.initPlan = null; this.subPlan = null; this.chgParam = null; this.ps_ResultTupleDesc = null; this.ps_ResultTupleSlot = null; this.ps_ExprContext = null; this.ps_ProjInfo = null; this.async_capable = false; this.scandesc = null; this.scanops = null; this.outerops = null; this.innerops = null; this.resultops = null; this.scanopsfixed$v = false; this.scanopsfixed$p = null; this.outeropsfixed$v = false; this.outeropsfixed$p = null; this.inneropsfixed = false; this.resultopsfixed$v = false; this.resultopsfixed$p = null; this.scanopsset = false; this.outeropsset = false; this.inneropsset = false; this.resultopsset = false; }
  $copy(s: any): void { super.$copy(s); this.limitOffset = s.limitOffset; this.limitCount = s.limitCount; this.limitOption = s.limitOption; this.offset = s.offset; this.count = s.count; this.noCount = s.noCount; this.lstate = s.lstate; this.position = s.position; this.subSlot = s.subSlot; this.eqfunction = s.eqfunction; this.last_slot = s.last_slot; }
  $clear(): void { super.$clear(); this.limitOffset = null; this.limitCount = null; this.limitOption = 0; this.offset = 0n; this.count = 0n; this.noCount = false; this.lstate = 0; this.position = 0n; this.subSlot = null; this.eqfunction = null; this.last_slot = null; }
  static at(p: LimitState, i: number): LimitState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 280;
  static $layout: Layout = [["limitOffset", 200, "ptr", 0], ["limitCount", 208, "ptr", 0], ["limitOption", 216, "e32", 0], ["offset", 224, "i64", 0], ["count", 232, "i64", 0], ["noCount", 240, "bool", 0], ["lstate", 244, "e32", 0], ["position", 248, "i64", 0], ["subSlot", 256, "ptr", 0], ["eqfunction", 264, "ptr", 0], ["last_slot", 272, "ptr", 0]];
}

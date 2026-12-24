// nodeBitmapIndexscan.c
//   Routines to support bitmapped index scans of relations
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeBitmapIndexscan.c
import { index_beginscan_bitmap, index_close, index_endscan, index_getbitmap, index_open, index_rescan } from '../access/index/indexam.ts';
import { ParallelWorkerNumber } from '../access/transam/parallel.ts';
import { ExecReScan } from './execAmi.ts';
import { ExecAssignExprContext } from './execUtils.ts';
import { InstrStartNode, InstrStopNode } from './instrument.ts';
import { ExecIndexAdvanceArrayKeys, ExecIndexBuildScanKeys, ExecIndexEvalArrayKeys, ExecIndexEvalRuntimeKeys } from './nodeIndexscan.ts';
import { tbm_create } from '../nodes/tidbitmap.ts';
import { shm_toc_allocate, shm_toc_insert, shm_toc_lookup } from '../storage/ipc/shm_toc.ts';
import { work_mem } from '../utils/init/globals.ts';
import { MemoryContextReset, add_size } from '../utils/mmgr/mcxt.ts';
import { EXEC_FLAG_EXPLAIN_ONLY } from '../../include/executor/executor.ts';
import { exec_rt_fetch } from '../../include/executor/executor.inline.ts';
import { IndexScanInstrumentation, PARALLEL_KEY_SCAN_INSTRUMENT_OFFSET, SharedIndexScanInstrumentation } from '../../include/executor/instrument_node.ts';
import { BitmapIndexScanState } from '../../include/nodes/execnodes.ts';
import { T_BitmapIndexScanState } from '../../include/nodes/nodes.ts';
import { NoLock } from '../../include/storage/lockdefs.ts';
import { alignDown, makeNode, memcpy, memset } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { TIDBitmap } from '../nodes/tidbitmap.ts';
import type { ParallelContext, ParallelWorkerContext } from '../../include/access/parallel.ts';
import type { IndexScanDescData } from '../../include/access/relscan.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, PlanState } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { BitmapIndexScan } from '../../include/nodes/plannodes.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'nodeBitmapIndexscan.c';

// INTERFACE ROUTINES
//   MultiExecBitmapIndexScan  scans a relation using index.
//   ExecInitBitmapIndexScan    creates and initializes state info.
//   ExecReScanBitmapIndexScan  prepares to rescan the plan.
//   ExecEndBitmapIndexScan    releases all storage.

/**
 *   ExecBitmapIndexScan
 *
 *   stub for pro forma compliance
 */
export function ExecBitmapIndexScan(pstate: PlanState): TupleTableSlot {
  throw elog(21, $c, 42, 'ExecBitmapIndexScan')("BitmapIndexScan node does not support ExecProcNode call convention");
  return null;
}

/** MultiExecBitmapIndexScan(node) */
export function MultiExecBitmapIndexScan(node: BitmapIndexScanState): Node {
  let tbm: TIDBitmap = null;
  let scandesc: IndexScanDescData = null;
  let nTuples: number = 0;
  let doscan: boolean = false;
  // must provide our own instrumentation support
  if (node.instrument) {
    InstrStartNode(node.instrument);
  }
  // extract necessary information from index scan node
  scandesc = node.biss_ScanDesc;
  // If we have runtime keys and they've not already been set up, do it now.
  // Array keys are also treated as runtime keys; note that if ExecReScan
  // returns with biss_RuntimeKeysReady still false, then there is an empty
  // array key so we should do nothing.
  if (!node.biss_RuntimeKeysReady && (node.biss_NumRuntimeKeys !== 0 || node.biss_NumArrayKeys !== 0)) {
    ExecReScan(node);
    doscan = node.biss_RuntimeKeysReady;
  } else {
    doscan = true;
  }
  // Prepare the result bitmap.  Normally we just create a new one to pass
  // back; however, our parent node is allowed to store a pre-made one into
  // node->biss_result, in which case we just OR our tuple IDs into the
  // existing bitmap.  (This saves needing explicit UNION steps.)
  if (node.biss_result) {
    tbm = node.biss_result;
    node.biss_result = null; // reset for next time
  } else {
    // XXX should we use less than work_mem for this?
    tbm = tbm_create(work_mem * 1024, (node.plan as any as BitmapIndexScan).isshared ? node.state.es_query_dsa : null);
  }
  // Get TIDs from index and insert into bitmap
  while (doscan) {
    nTuples += Number(index_getbitmap(scandesc, tbm));
    CHECK_FOR_INTERRUPTS();
    doscan = ExecIndexAdvanceArrayKeys(node.biss_ArrayKeys, node.biss_NumArrayKeys);
    if (doscan) { // reset index scan
      index_rescan(node.biss_ScanDesc, node.biss_ScanKeys, node.biss_NumScanKeys, null, 0);
    }
  }
  // must provide our own instrumentation support
  if (node.instrument) {
    InstrStopNode(node.instrument, nTuples);
  }
  return tbm as any as Node;
}

/**
 *   ExecReScanBitmapIndexScan(node)
 *
 *   Recalculates the values of any scan keys whose value depends on
 *   information known at runtime, then rescans the indexed relation.
 */
export function ExecReScanBitmapIndexScan(node: BitmapIndexScanState): void {
  const econtext: ExprContext = node.biss_RuntimeContext;
  // Reset the runtime-key context so we don't leak memory as each outer
  // tuple is scanned.  Note this assumes that we will recalculate *all*
  // runtime keys on each call.
  if (econtext) {
    MemoryContextReset(econtext.ecxt_per_tuple_memory);
  }
  // If we are doing runtime key calculations (ie, any of the index key
  // values weren't simple Consts), compute the new key values.
  //
  // Array keys are also treated as runtime keys; note that if we return
  // with biss_RuntimeKeysReady still false, then there is an empty array
  // key so no index scan is needed.
  if (node.biss_NumRuntimeKeys !== 0) {
    ExecIndexEvalRuntimeKeys(econtext, node.biss_RuntimeKeys, node.biss_NumRuntimeKeys);
  }
  if (node.biss_NumArrayKeys !== 0) {
    node.biss_RuntimeKeysReady = ExecIndexEvalArrayKeys(econtext, node.biss_ArrayKeys, node.biss_NumArrayKeys);
  } else {
    node.biss_RuntimeKeysReady = true;
  }
  // reset index scan
  if (node.biss_RuntimeKeysReady) {
    index_rescan(node.biss_ScanDesc, node.biss_ScanKeys, node.biss_NumScanKeys, null, 0);
  }
}

/** ExecEndBitmapIndexScan */
export function ExecEndBitmapIndexScan(node: BitmapIndexScanState): void {
  let indexRelationDesc: RelationData = null;
  let indexScanDesc: IndexScanDescData = null;
  // extract information from the node
  indexRelationDesc = node.biss_RelationDesc;
  indexScanDesc = node.biss_ScanDesc;
  // When ending a parallel worker, copy the statistics gathered by the
  // worker back into shared memory so that it can be picked up by the main
  // process to report in EXPLAIN ANALYZE
  if (node.biss_SharedInfo !== null && ParallelWorkerNumber >= 0) {
    let winstrument: IndexScanInstrumentation = null;
    winstrument = IndexScanInstrumentation.at(node.biss_SharedInfo.winstrument, ParallelWorkerNumber);
    // We have to accumulate the stats rather than performing a memcpy.
    // When a Gather/GatherMerge node finishes it will perform planner
    // shutdown on the workers.  On rescan it will spin up new workers
    // which will have a new BitmapIndexScanState and zeroed stats.
    winstrument.nsearches = BigInt.asUintN(64, winstrument.nsearches + node.biss_Instrument.nsearches);
  }
  // close the index relation (no-op if we didn't open it)
  if (indexScanDesc) {
    index_endscan(indexScanDesc);
  }
  if (indexRelationDesc) {
    index_close(indexRelationDesc, NoLock);
  }
}

/**
 *   ExecInitBitmapIndexScan
 *
 *   Initializes the index scan's state information.
 */
export function ExecInitBitmapIndexScan(node: BitmapIndexScan, estate: EState, eflags: number): BitmapIndexScanState {
  let indexstate: BitmapIndexScanState = null;
  let lockmode: LOCKMODE = 0;
  // check for unsupported flags
  // create state structure
  indexstate = makeNode(BitmapIndexScanState, T_BitmapIndexScanState);
  indexstate.plan = node;
  indexstate.state = estate;
  indexstate.ExecProcNode = ExecBitmapIndexScan;
  // normally we don't make the result bitmap till runtime
  indexstate.biss_result = null;
  // We do not open or lock the base relation here.  We assume that an
  // ancestor BitmapHeapScan node is holding AccessShareLock (or better) on
  // the heap relation throughout the execution of the plan tree.
  indexstate.ss_currentRelation = null;
  indexstate.ss_currentScanDesc = null;
  // Miscellaneous initialization
  //
  // We do not need a standard exprcontext for this node, though we may
  // decide below to create a runtime-key exprcontext
  // initialize child expressions
  //
  // We don't need to initialize targetlist or qual since neither are used.
  //
  // Note: we don't initialize all of the indexqual expression, only the
  // sub-parts corresponding to runtime keys (see below).
  // If we are just doing EXPLAIN (ie, aren't going to run the plan), stop
  // here.  This allows an index-advisor plugin to EXPLAIN a plan containing
  // references to nonexistent indexes.
  if (eflags & EXEC_FLAG_EXPLAIN_ONLY) {
    return indexstate;
  }
  // Set up instrumentation of bitmap index scans if requested
  if (estate.es_instrument) {
    indexstate.biss_Instrument = IndexScanInstrumentation.palloc();
  }
  // Open the index relation.
  lockmode = exec_rt_fetch(node.scanrelid, estate).rellockmode;
  indexstate.biss_RelationDesc = index_open(node.indexid, lockmode);
  // Initialize index-specific scan state
  indexstate.biss_RuntimeKeysReady = false;
  indexstate.biss_RuntimeKeys = null;
  indexstate.biss_NumRuntimeKeys = 0;
  // build the index scan keys from the index qualification
  ExecIndexBuildScanKeys(indexstate, indexstate.biss_RelationDesc, node.indexqual, false, indexstate.biss_ScanKeys$, indexstate.biss_NumScanKeys$, indexstate.biss_RuntimeKeys$, indexstate.biss_NumRuntimeKeys$, indexstate.biss_ArrayKeys$, indexstate.biss_NumArrayKeys$);
  // If we have runtime keys or array keys, we need an ExprContext to
  // evaluate them. We could just create a "standard" plan node exprcontext,
  // but to keep the code looking similar to nodeIndexscan.c, it seems
  // better to stick with the approach of using a separate ExprContext.
  if (indexstate.biss_NumRuntimeKeys !== 0 || indexstate.biss_NumArrayKeys !== 0) {
    const stdecontext: ExprContext = indexstate.ps_ExprContext;
    ExecAssignExprContext(estate, indexstate);
    indexstate.biss_RuntimeContext = indexstate.ps_ExprContext;
    indexstate.ps_ExprContext = stdecontext;
  } else {
    indexstate.biss_RuntimeContext = null;
  }
  // Initialize scan descriptor.
  indexstate.biss_ScanDesc = index_beginscan_bitmap(indexstate.biss_RelationDesc, estate.es_snapshot, indexstate.biss_Instrument, indexstate.biss_NumScanKeys);
  // If no run-time keys to calculate, go ahead and pass the scankeys to the
  // index AM.
  if (indexstate.biss_NumRuntimeKeys === 0 && indexstate.biss_NumArrayKeys === 0) {
    index_rescan(indexstate.biss_ScanDesc, indexstate.biss_ScanKeys, indexstate.biss_NumScanKeys, null, 0);
  }
  // all done.
  return indexstate;
}

/**
 *   ExecBitmapIndexScanEstimate
 *
 *   Compute the amount of space we'll need in the parallel
 *   query DSM, and inform pcxt->estimator about our needs.
 */
export function ExecBitmapIndexScanEstimate(node: BitmapIndexScanState, pcxt: ParallelContext): void {
  let size: number = 0;
  // Parallel bitmap index scans are not supported, but we still need to
  // store the scan's instrumentation in DSM during parallel query
  if (node.instrument === null || pcxt.nworkers === 0) {
    return;
  }
  size = 8 /* winstrument */ + pcxt.nworkers * IndexScanInstrumentation.$size;
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(size + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
}

/**
 *   ExecBitmapIndexScanInitializeDSM
 *
 *   Set up bitmap index scan shared instrumentation.
 */
export function ExecBitmapIndexScanInitializeDSM(node: BitmapIndexScanState, pcxt: ParallelContext): void {
  let size: number = 0;
  // don't need this if not instrumenting or no workers
  if (node.instrument === null || pcxt.nworkers === 0) {
    return;
  }
  size = 8 /* winstrument */ + pcxt.nworkers * IndexScanInstrumentation.$size;
  node.biss_SharedInfo = SharedIndexScanInstrumentation.of(shm_toc_allocate(pcxt.toc, size));
  shm_toc_insert(pcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id) + PARALLEL_KEY_SCAN_INSTRUMENT_OFFSET), node.biss_SharedInfo);
  // Each per-worker area must start out as zeroes
  memset(node.biss_SharedInfo, 0, size);
  node.biss_SharedInfo.num_workers = pcxt.nworkers;
}

/**
 *   ExecBitmapIndexScanInitializeWorker
 *
 *   Copy relevant information from TOC into planstate.
 */
export function ExecBitmapIndexScanInitializeWorker(node: BitmapIndexScanState, pwcxt: ParallelWorkerContext): void {
  // don't need this if not instrumenting
  if (node.instrument === null) {
    return;
  }
  node.biss_SharedInfo = SharedIndexScanInstrumentation.of(shm_toc_lookup(pwcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id) + PARALLEL_KEY_SCAN_INSTRUMENT_OFFSET), false));
}

/**
 * ExecBitmapIndexScanRetrieveInstrumentation
 *
 *   Transfer bitmap index scan statistics from DSM to private memory.
 */
export function ExecBitmapIndexScanRetrieveInstrumentation(node: BitmapIndexScanState): void {
  const SharedInfo: SharedIndexScanInstrumentation = node.biss_SharedInfo;
  let size: number = 0;
  if (SharedInfo === null) {
    return;
  }
  // Create a copy of SharedInfo in backend-local memory
  size = 8 /* winstrument */ + SharedInfo.num_workers * IndexScanInstrumentation.$size;
  node.biss_SharedInfo = SharedIndexScanInstrumentation.palloc(size);
  memcpy(node.biss_SharedInfo, SharedInfo, size);
}

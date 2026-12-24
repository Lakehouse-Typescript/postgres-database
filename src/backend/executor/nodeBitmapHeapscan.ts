// nodeBitmapHeapscan.c
//   Routines to support bitmapped scans of relations
//
// NOTE: it is critical that this plan type only be used with MVCC-compliant
// snapshots (ie, regular snapshots, not SnapshotAny or one of the other
// special snapshots).  The reason is that since index and heap scans are
// decoupled, there can be no assurance that the index tuple prompting a
// visit to a particular heap TID still exists when the visit is made.
// Therefore the tuple might not exist anymore either (which is OK because
// heap_fetch will cope) --- but worse, the tuple slot could have been
// re-used for a newer tuple.  With an MVCC snapshot the newer tuple is
// certain to fail the time qual and so it will not be mistakenly returned,
// but with anything else we might return a tuple that doesn't meet the
// required index qual conditions.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeBitmapHeapscan.c
import { table_slot_callbacks } from '../access/table/tableam.ts';
import { ParallelWorkerNumber } from '../access/transam/parallel.ts';
import { ExecReScan } from './execAmi.ts';
import { ExecInitQual } from './execExpr.ts';
import { ExecEndNode, ExecInitNode, MultiExecProcNode } from './execProcnode.ts';
import { ExecAssignScanProjectionInfo, ExecScan, ExecScanReScan } from './execScan.ts';
import { ExecInitResultTypeTL, ExecInitScanTupleSlot } from './execTuples.ts';
import { ExecAssignExprContext, ExecOpenScanRelation, ScanRelIsReadOnly } from './execUtils.ts';
import { tbm_begin_iterate, tbm_end_iterate, tbm_free, tbm_free_shared_area, tbm_prepare_shared_iterate } from '../nodes/tidbitmap.ts';
import { shm_toc_allocate, shm_toc_insert, shm_toc_lookup } from '../storage/ipc/shm_toc.ts';
import { ConditionVariableBroadcast, ConditionVariableCancelSleep, ConditionVariableInit, ConditionVariableSleep } from '../storage/lmgr/condition_variable.ts';
import { add_size, mul_size } from '../utils/mmgr/mcxt.ts';
import { SO_HINT_REL_READ_ONLY, SO_NONE, SO_SCAN_INSTRUMENT } from '../../include/access/tableam.ts';
import { table_beginscan_bm, table_endscan, table_rescan, table_scan_bitmap_next_tuple } from '../../include/access/tableam.inline.ts';
import { ExecQualAndReset } from '../../include/executor/executor.inline.ts';
import { INSTRUMENT_IO } from '../../include/executor/instrument.ts';
import { BitmapHeapScanInstrumentation, PARALLEL_KEY_SCAN_INSTRUMENT_OFFSET, SharedBitmapHeapInstrumentation } from '../../include/executor/instrument_node.ts';
import { AccumulateIOStats } from '../../include/executor/instrument_node.inline.ts';
import { TTS_FLAG_OBEYS_NOT_NULL_CONSTRAINTS } from '../../include/executor/tuptable.ts';
import { ExecClearTuple } from '../../include/executor/tuptable.inline.ts';
import { BitmapHeapScanState } from '../../include/nodes/execnodes.ts';
import { T_BitmapHeapScanState, T_TIDBitmap } from '../../include/nodes/nodes.ts';
import { TBMIterator } from '../../include/nodes/tidbitmap.ts';
import { tbm_exhausted } from '../../include/nodes/tidbitmap.inline.ts';
import { ConditionVariable } from '../../include/storage/condition_variable.ts';
import { InvalidDsaPointer } from '../../include/utils/dsa.ts';
import { WAIT_EVENT_PARALLEL_BITMAP_SCAN } from '../../include/utils/wait_event_types.ts';
import { Mem, Ptr, View, alignDown, allocator, asView, makeNode, memcpy, memset, refAt, reserve, reserved } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS, SpinLockInit, spinOff, spinOn } from '../../runtime/process.ts';
import type { TIDBitmap } from '../nodes/tidbitmap.ts';
import type { dsa_area } from '../utils/mmgr/dsa.ts';
import type { ParallelContext, ParallelWorkerContext } from '../../include/access/parallel.ts';
import type { TableScanDescData } from '../../include/access/relscan.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, PlanState } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { BitmapHeapScan } from '../../include/nodes/plannodes.ts';
import type { slock_t } from '../../include/storage/s_lock.ts';
import type { dsa_pointer } from '../../include/utils/dsa.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/**
 *  SharedBitmapState information
 *
 *   BM_INITIAL    TIDBitmap creation is not yet started, so first worker
 *           to see this state will set the state to BM_INPROGRESS
 *           and that process will be responsible for creating
 *           TIDBitmap.
 *   BM_INPROGRESS  TIDBitmap creation is in progress; workers need to
 *           sleep until it's finished.
 *   BM_FINISHED    TIDBitmap creation is done, so now all workers can
 *           proceed to iterate over TIDBitmap.
 */

export const BM_INITIAL: number = 0;
export const BM_INPROGRESS: number = 1;
export const BM_FINISHED: number = 2;

export type SharedBitmapState = number;

/**
 *  ParallelBitmapHeapState information
 *   tbmiterator        iterator for scanning current pages
 *   mutex          mutual exclusion for state
 *   state          current state of the TIDBitmap
 *   cv            conditional wait variable
 */
export class ParallelBitmapHeapState extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get tbmiterator(): dsa_pointer { return this.$m.getU32(this.$o); }
  set tbmiterator(v: dsa_pointer) { this.$m.setU32(this.$o, v); }
  get mutex(): slock_t { return this.$m.getI32(this.$o + 4); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o + 4, v); }
  get state(): number { return this.$m.getI32(this.$o + 8); }
  set state(v: number) { this.$m.setI32(this.$o + 8, v); }
  get cv(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 12); }
  set cv(v: ConditionVariable) { this.cv.$set(v); }
  static of(p: any): ParallelBitmapHeapState { return p === null || p.constructor === ParallelBitmapHeapState ? p : p.$m !== undefined ? new ParallelBitmapHeapState(p.$m, p.$o) : asView(ParallelBitmapHeapState, p); }
  static at(p: Ptr, i: number): ParallelBitmapHeapState { return new ParallelBitmapHeapState(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): ParallelBitmapHeapState { return new ParallelBitmapHeapState(p.$m, p.$o + n); }
  static alloc(n: number = 24): ParallelBitmapHeapState { const o = reserve(n); return new ParallelBitmapHeapState(reserved, o); }
  static palloc(n: number = 24): ParallelBitmapHeapState { const o = allocator.take(allocator.current(), n); return new ParallelBitmapHeapState(reserved, o); }
  static $size = 24;
}

/** For error reports. */
const $c = 'nodeBitmapHeapscan.c';

// INTERFACE ROUTINES
//   ExecBitmapHeapScan      scans a relation using bitmap info
//   ExecBitmapHeapNext      workhorse for above
//   ExecInitBitmapHeapScan    creates and initializes state info.
//   ExecReScanBitmapHeapScan  prepares to rescan the plan.
//   ExecEndBitmapHeapScan    releases all storage.

//  SharedBitmapState information
//
//   BM_INITIAL    TIDBitmap creation is not yet started, so first worker
//           to see this state will set the state to BM_INPROGRESS
//           and that process will be responsible for creating
//           TIDBitmap.
//   BM_INPROGRESS  TIDBitmap creation is in progress; workers need to
//           sleep until it's finished.
//   BM_FINISHED    TIDBitmap creation is done, so now all workers can
//           proceed to iterate over TIDBitmap.

//  ParallelBitmapHeapState information
//   tbmiterator        iterator for scanning current pages
//   mutex          mutual exclusion for state
//   state          current state of the TIDBitmap
//   cv            conditional wait variable

/**
 * Do the underlying index scan, build the bitmap, set up the parallel state
 * needed for parallel workers to iterate through the bitmap, and set up the
 * underlying table scan descriptor.
 */
export function BitmapTableScanSetup(node: BitmapHeapScanState): void {
  const pstate: ParallelBitmapHeapState = node.pstate;
  const dsa: dsa_area = node.state.es_query_dsa;
  if (pstate === null) {
    node.tbm = MultiExecProcNode(node.lefttree) as any as TIDBitmap;
    if (node.tbm === null || (node.tbm as any as Node).type !== T_TIDBitmap) {
      throw elog(21, $c, 113, 'BitmapTableScanSetup')("unrecognized result from subplan");
    }
  } else if (BitmapShouldInitializeSharedState(pstate)) {
    // The leader will immediately come out of the function, but others
    // will be blocked until leader populates the TBM and wakes them up.
    node.tbm = MultiExecProcNode(node.lefttree) as any as TIDBitmap;
    if (node.tbm === null || (node.tbm as any as Node).type !== T_TIDBitmap) {
      throw elog(21, $c, 123, 'BitmapTableScanSetup')("unrecognized result from subplan");
    }
    // Prepare to iterate over the TBM. This will return the dsa_pointer
    // of the iterator state which will be used by multiple processes to
    // iterate jointly.
    pstate.tbmiterator = tbm_prepare_shared_iterate(node.tbm);
    // We have initialized the shared state so wake up others.
    BitmapDoneInitializingSharedState(pstate);
  }
  let tbmiterator = new TBMIterator();
  tbmiterator.$set(tbm_begin_iterate(node.tbm, dsa, pstate ? pstate.tbmiterator : InvalidDsaPointer));
  // If this is the first scan of the underlying table, create the table
  // scan descriptor and begin the scan.
  if (node.ss_currentScanDesc === null) {
    let flags: number = SO_NONE;
    if (ScanRelIsReadOnly(node)) {
      flags = (flags | SO_HINT_REL_READ_ONLY) >>> 0;
    }
    if (node.state.es_instrument & INSTRUMENT_IO) {
      flags = (flags | SO_SCAN_INSTRUMENT) >>> 0;
    }
    node.ss_currentScanDesc = table_beginscan_bm(node.ss_currentRelation, node.state.es_snapshot, 0, null, flags);
  }
  node.ss_currentScanDesc.st.$set(tbmiterator);
  node.initialized = true;
}

/**
 *   BitmapHeapNext
 *
 *   Retrieve next tuple from the BitmapHeapScan node's currentRelation
 */
export function BitmapHeapNext(node: BitmapHeapScanState): TupleTableSlot {
  const econtext: ExprContext = node.ps_ExprContext;
  const slot: TupleTableSlot = node.ss_ScanTupleSlot;
  // If we haven't yet performed the underlying index scan, do it, and begin
  // the iteration over the bitmap.
  if (!node.initialized) {
    BitmapTableScanSetup(node);
  }
  while (table_scan_bitmap_next_tuple(node.ss_currentScanDesc, slot, node.recheck$, refAt(node.stats, 8, "u64"), refAt(node.stats, 0, "u64"))) {
    // Continuing in previously obtained page.
    CHECK_FOR_INTERRUPTS();
    // If we are using lossy info, we have to recheck the qual conditions
    // at every tuple.
    if (node.recheck) {
      econtext.ecxt_scantuple = slot;
      if (!ExecQualAndReset(node.bitmapqualorig, econtext)) {
        // Fails recheck, so drop it and loop back for another
        if (node.instrument) {
          node.instrument.nfiltered2 += 1;
        }
        ExecClearTuple(slot);
        continue;
      }
    }
    // OK to return this tuple
    return slot;
  }
  // if we get here it means we are at the end of the scan..
  return ExecClearTuple(slot);
}

/**
 * BitmapDoneInitializingSharedState - Shared state is initialized
 *
 * By this time the leader has already populated the TBM and initialized the
 * shared state so wake up other processes.
 */
export function BitmapDoneInitializingSharedState(pstate: ParallelBitmapHeapState): void {
  spinOn(pstate.$m, pstate.$o + 4);
  pstate.state = BM_FINISHED;
  spinOff(pstate.$m, pstate.$o + 4);
  ConditionVariableBroadcast(pstate.cv);
}

/** BitmapHeapRecheck -- access method routine to recheck a tuple in EvalPlanQual */
export function BitmapHeapRecheck(node: BitmapHeapScanState, slot: TupleTableSlot): boolean {
  let econtext: ExprContext = null;
  // extract necessary information from index scan node
  econtext = node.ps_ExprContext;
  // Does the tuple meet the original qual conditions?
  econtext.ecxt_scantuple = slot;
  return ExecQualAndReset(node.bitmapqualorig, econtext);
}

/** ExecBitmapHeapScan(node) */
export function ExecBitmapHeapScan(pstate: PlanState): TupleTableSlot {
  const node: BitmapHeapScanState = pstate as any as BitmapHeapScanState;
  return ExecScan(node, BitmapHeapNext as any, BitmapHeapRecheck as any);
}

/** ExecReScanBitmapHeapScan(node) */
export function ExecReScanBitmapHeapScan(node: BitmapHeapScanState): void {
  const outerPlan: PlanState = node.lefttree;
  const scan: TableScanDescData = node.ss_currentScanDesc;
  if (scan) {
    // End iteration on iterators saved in scan descriptor if they have
    // not already been cleaned up.
    if (!tbm_exhausted(scan.st)) {
      tbm_end_iterate(scan.st);
    }
    // rescan to release any page pin
    table_rescan(node.ss_currentScanDesc, null);
  }
  // release bitmaps and buffers if any
  if (node.tbm) {
    tbm_free(node.tbm);
  }
  node.tbm = null;
  node.initialized = false;
  node.recheck = true;
  ExecScanReScan(node);
  // if chgParam of subnode is not null then plan will be re-scanned by
  // first ExecProcNode.
  if (outerPlan.chgParam === null) {
    ExecReScan(outerPlan);
  }
}

/** ExecEndBitmapHeapScan */
export function ExecEndBitmapHeapScan(node: BitmapHeapScanState): void {
  let scanDesc: TableScanDescData = null;
  // When ending a parallel worker, copy the statistics gathered by the
  // worker back into shared memory so that it can be picked up by the main
  // process to report in EXPLAIN ANALYZE.
  if (node.sinstrument !== null && ParallelWorkerNumber >= 0) {
    let si: BitmapHeapScanInstrumentation = null;
    si = BitmapHeapScanInstrumentation.at(node.sinstrument.sinstrument, ParallelWorkerNumber);
    // Here we accumulate the stats rather than performing memcpy on
    // node->stats into si.  When a Gather/GatherMerge node finishes it
    // will perform planner shutdown on the workers.  On rescan it will
    // spin up new workers which will have a new BitmapHeapScanState and
    // zeroed stats.
    si.exact_pages = BigInt.asUintN(64, si.exact_pages + node.stats.exact_pages);
    si.lossy_pages = BigInt.asUintN(64, si.lossy_pages + node.stats.lossy_pages);
    // collect I/O instrumentation for this process
    if (node.ss_currentScanDesc !== null && node.ss_currentScanDesc.rs_instrument !== null) {
      AccumulateIOStats(si.stats, node.ss_currentScanDesc.rs_instrument);
    }
  }
  // extract information from the node
  scanDesc = node.ss_currentScanDesc;
  // close down subplans
  ExecEndNode(node.lefttree);
  if (scanDesc) {
    // End iteration on iterators saved in scan descriptor if they have
    // not already been cleaned up.
    if (!tbm_exhausted(scanDesc.st)) {
      tbm_end_iterate(scanDesc.st);
    }
    // close table scan
    table_endscan(scanDesc);
  }
  // release bitmaps and buffers if any
  if (node.tbm) {
    tbm_free(node.tbm);
  }
}

/**
 *   ExecInitBitmapHeapScan
 *
 *   Initializes the scan's state information.
 */
export function ExecInitBitmapHeapScan(node: BitmapHeapScan, estate: EState, eflags: number): BitmapHeapScanState {
  let scanstate: BitmapHeapScanState = null;
  let currentRelation: RelationData = null;
  // check for unsupported flags
  // Assert caller didn't ask for an unsafe snapshot --- see comments at
  // head of file.
  // create state structure
  scanstate = makeNode(BitmapHeapScanState, T_BitmapHeapScanState);
  scanstate.plan = node;
  scanstate.state = estate;
  scanstate.ExecProcNode = ExecBitmapHeapScan;
  scanstate.tbm = null;
  // Zero the statistics counters
  memset(scanstate.stats, 0, BitmapHeapScanInstrumentation.$size);
  scanstate.initialized = false;
  scanstate.pstate = null;
  scanstate.recheck = true;
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, scanstate);
  // open the scan relation
  currentRelation = ExecOpenScanRelation(estate, node.scanrelid, eflags);
  // initialize child nodes
  scanstate.lefttree = ExecInitNode(node.lefttree, estate, eflags);
  // get the scan type from the relation descriptor.
  ExecInitScanTupleSlot(estate, scanstate, currentRelation.rd_att, table_slot_callbacks(currentRelation), TTS_FLAG_OBEYS_NOT_NULL_CONSTRAINTS);
  // Initialize result type and projection.
  ExecInitResultTypeTL(scanstate);
  ExecAssignScanProjectionInfo(scanstate);
  // initialize child expressions
  scanstate.qual = ExecInitQual(node.qual, scanstate);
  scanstate.bitmapqualorig = ExecInitQual(node.bitmapqualorig, scanstate);
  scanstate.ss_currentRelation = currentRelation;
  // all done.
  return scanstate;
}

/**
 *   BitmapShouldInitializeSharedState
 *
 *   The first process to come here and see the state to the BM_INITIAL
 *   will become the leader for the parallel bitmap scan and will be
 *   responsible for populating the TIDBitmap.  The other processes will
 *   be blocked by the condition variable until the leader wakes them up.
 */
export function BitmapShouldInitializeSharedState(pstate: ParallelBitmapHeapState): boolean {
  let state_: number = 0;
  while (true) {
    spinOn(pstate.$m, pstate.$o + 4);
    state_ = pstate.state;
    if (pstate.state === BM_INITIAL) {
      pstate.state = BM_INPROGRESS;
    }
    spinOff(pstate.$m, pstate.$o + 4);
    // Exit if bitmap is done, or if we're the leader.
    if (state_ !== BM_INPROGRESS) {
      break;
    }
    // Wait for the leader to wake us up.
    ConditionVariableSleep(pstate.cv, WAIT_EVENT_PARALLEL_BITMAP_SCAN);
  }
  ConditionVariableCancelSleep();
  return state_ === BM_INITIAL;
}

/**
 *   ExecBitmapHeapEstimate
 *
 *   Compute the amount of space we'll need in the parallel
 *   query DSM, and inform pcxt->estimator about our needs.
 */
export function ExecBitmapHeapEstimate(node: BitmapHeapScanState, pcxt: ParallelContext): void {
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, 32);
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
}

/**
 *   ExecBitmapHeapInitializeDSM
 *
 *   Set up a parallel bitmap heap scan descriptor.
 */
export function ExecBitmapHeapInitializeDSM(node: BitmapHeapScanState, pcxt: ParallelContext): void {
  let pstate: ParallelBitmapHeapState = null;
  const dsa: dsa_area = node.state.es_query_dsa;
  // If there's no DSA, there are no workers; initialize nothing.
  if (dsa === null) {
    return;
  }
  pstate = ParallelBitmapHeapState.of(shm_toc_allocate(pcxt.toc, 24));
  pstate.tbmiterator = 0;
  // Initialize the mutex
  SpinLockInit(refAt(pstate, 4, "i32"));
  pstate.state = BM_INITIAL;
  ConditionVariableInit(pstate.cv);
  shm_toc_insert(pcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id)), pstate);
  node.pstate = pstate;
}

/**
 *   ExecBitmapHeapReInitializeDSM
 *
 *   Reset shared state before beginning a fresh scan.
 */
export function ExecBitmapHeapReInitializeDSM(node: BitmapHeapScanState, pcxt: ParallelContext): void {
  const pstate: ParallelBitmapHeapState = node.pstate;
  const dsa: dsa_area = node.state.es_query_dsa;
  // If there's no DSA, there are no workers; do nothing.
  if (dsa === null) {
    return;
  }
  pstate.state = BM_INITIAL;
  if (pstate.tbmiterator !== 0) {
    tbm_free_shared_area(dsa, pstate.tbmiterator);
  }
  pstate.tbmiterator = InvalidDsaPointer;
}

/**
 *   ExecBitmapHeapInitializeWorker
 *
 *   Copy relevant information from TOC into planstate.
 */
export function ExecBitmapHeapInitializeWorker(node: BitmapHeapScanState, pwcxt: ParallelWorkerContext): void {
  node.pstate = ParallelBitmapHeapState.of(shm_toc_lookup(pwcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id)), false));
}

/**
 * Compute the amount of space we'll need for the shared instrumentation and
 * inform pcxt->estimator.
 */
export function ExecBitmapHeapInstrumentEstimate(node: BitmapHeapScanState, pcxt: ParallelContext): void {
  let size: number = 0;
  if (node.instrument === null || pcxt.nworkers === 0) {
    return;
  }
  size = add_size(8 /* sinstrument */, mul_size(pcxt.nworkers, BitmapHeapScanInstrumentation.$size));
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(size + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
}

/** Set up parallel bitmap heap scan instrumentation. */
export function ExecBitmapHeapInstrumentInitDSM(node: BitmapHeapScanState, pcxt: ParallelContext): void {
  let size: number = 0;
  if (node.instrument === null || pcxt.nworkers === 0) {
    return;
  }
  size = add_size(8 /* sinstrument */, mul_size(pcxt.nworkers, BitmapHeapScanInstrumentation.$size));
  node.sinstrument = SharedBitmapHeapInstrumentation.of(shm_toc_allocate(pcxt.toc, size));
  // Each per-worker area must start out as zeroes
  memset(node.sinstrument, 0, size);
  node.sinstrument.num_workers = pcxt.nworkers;
  shm_toc_insert(pcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id) + PARALLEL_KEY_SCAN_INSTRUMENT_OFFSET), node.sinstrument);
}

/** Look up and save the location of the shared instrumentation. */
export function ExecBitmapHeapInstrumentInitWorker(node: BitmapHeapScanState, pwcxt: ParallelWorkerContext): void {
  if (node.instrument === null) {
    return;
  }
  node.sinstrument = SharedBitmapHeapInstrumentation.of(shm_toc_lookup(pwcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id) + PARALLEL_KEY_SCAN_INSTRUMENT_OFFSET), false));
}

/**
 *   ExecBitmapHeapRetrieveInstrumentation
 *
 *   Transfer bitmap heap scan statistics from DSM to private memory.
 */
export function ExecBitmapHeapRetrieveInstrumentation(node: BitmapHeapScanState): void {
  const sinstrument: SharedBitmapHeapInstrumentation = node.sinstrument;
  let size: number = 0;
  if (sinstrument === null) {
    return;
  }
  size = 8 /* sinstrument */ + sinstrument.num_workers * BitmapHeapScanInstrumentation.$size;
  node.sinstrument = SharedBitmapHeapInstrumentation.palloc(size);
  memcpy(node.sinstrument, sinstrument, size);
}

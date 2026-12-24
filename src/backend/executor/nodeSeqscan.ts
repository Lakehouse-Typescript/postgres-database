// nodeSeqscan.c
//   Support routines for sequential scans of relations.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeSeqscan.c
import { table_beginscan_parallel, table_parallelscan_estimate, table_parallelscan_initialize, table_slot_callbacks } from '../access/table/tableam.ts';
import { ParallelWorkerNumber } from '../access/transam/parallel.ts';
import { ExecInitQual } from './execExpr.ts';
import { ExecAssignScanProjectionInfo, ExecScan, ExecScanReScan } from './execScan.ts';
import { ExecInitResultTypeTL, ExecInitScanTupleSlot } from './execTuples.ts';
import { ExecAssignExprContext, ExecOpenScanRelation, ScanRelIsReadOnly } from './execUtils.ts';
import { shm_toc_allocate, shm_toc_insert, shm_toc_lookup } from '../storage/ipc/shm_toc.ts';
import { add_size, mul_size } from '../utils/mmgr/mcxt.ts';
import { ParallelTableScanDescData } from '../../include/access/relscan.ts';
import { SO_HINT_REL_READ_ONLY, SO_NONE, SO_SCAN_INSTRUMENT } from '../../include/access/tableam.ts';
import { table_beginscan, table_endscan, table_parallelscan_reinitialize, table_rescan, table_scan_getnextslot } from '../../include/access/tableam.inline.ts';
import { ExecScanExtended } from '../../include/executor/execScan.inline.ts';
import { INSTRUMENT_IO } from '../../include/executor/instrument.ts';
import { PARALLEL_KEY_SCAN_INSTRUMENT_OFFSET, SeqScanInstrumentation, SharedSeqScanInstrumentation } from '../../include/executor/instrument_node.ts';
import { AccumulateIOStats } from '../../include/executor/instrument_node.inline.ts';
import { TTS_FLAG_OBEYS_NOT_NULL_CONSTRAINTS } from '../../include/executor/tuptable.ts';
import { SeqScanState } from '../../include/nodes/execnodes.ts';
import { T_SeqScanState } from '../../include/nodes/nodes.ts';
import { alignDown, makeNode, memcpy, memset, sizeof } from '../../runtime/c.ts';
import { seqScan } from '../../runtime/scan.ts';
import type { ParallelContext, ParallelWorkerContext } from '../../include/access/parallel.ts';
import type { TableScanDescData } from '../../include/access/relscan.ts';
import type { ScanDirection } from '../../include/access/sdir.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, PlanState } from '../../include/nodes/execnodes.ts';
import type { SeqScan } from '../../include/nodes/plannodes.ts';

// INTERFACE ROUTINES
//   ExecSeqScan        sequentially scans a relation.
//   ExecSeqNext        retrieve next tuple in sequential order.
//   ExecInitSeqScan      creates and initializes a seqscan node.
//   ExecEndSeqScan      releases any storage allocated.
//   ExecReScanSeqScan    rescans the relation
//
//   ExecSeqScanEstimate    estimates DSM space needed for parallel scan
//   ExecSeqScanInitializeDSM initialize DSM for parallel scan
//   ExecSeqScanReInitializeDSM reinitialize DSM for fresh parallel scan
//   ExecSeqScanInitializeWorker attach to DSM info in parallel worker

// Scan Support

/**
 *   SeqNext
 *
 *   This is a workhorse for ExecSeqScan
 */
export function SeqNext(node: SeqScanState): TupleTableSlot {
  let scandesc: TableScanDescData = null;
  let estate: EState = null;
  let direction: ScanDirection = 0;
  let slot: TupleTableSlot = null;
  // get information from the estate and scan state
  scandesc = node.ss_currentScanDesc;
  estate = node.state;
  direction = estate.es_direction;
  slot = node.ss_ScanTupleSlot;
  if (scandesc === null) {
    let flags: number = SO_NONE;
    if (ScanRelIsReadOnly(node)) {
      flags = (flags | SO_HINT_REL_READ_ONLY) >>> 0;
    }
    if (estate.es_instrument & INSTRUMENT_IO) {
      flags = (flags | SO_SCAN_INSTRUMENT) >>> 0;
    }
    // We reach here if the scan is not parallel, or if we're serially
    // executing a scan that was planned to be parallel.
    scandesc = table_beginscan(node.ss_currentRelation, estate.es_snapshot, 0, null, flags);
    node.ss_currentScanDesc = scandesc;
  }
  // get the next tuple from the table
  if (table_scan_getnextslot(scandesc, direction, slot)) {
    return slot;
  }
  return null;
}

/** SeqRecheck -- access method routine to recheck a tuple in EvalPlanQual */
export function SeqRecheck(node: SeqScanState, slot: TupleTableSlot): boolean {
  // Note that unlike IndexScan, SeqScan never use keys in heap_beginscan
  // (and this is very bad) - so, here we do not check are keys ok or not.
  return true;
}

/**
 *   ExecSeqScan(node)
 *
 *   Scans the relation sequentially and returns the next qualifying
 *   tuple. This variant is used when there is no es_epq_active, no qual
 *   and no projection.  Passing const-NULLs for these to ExecScanExtended
 *   allows the compiler to eliminate the additional code that would
 *   ordinarily be required for the evaluation of these.
 */
export function ExecSeqScan(pstate: PlanState): TupleTableSlot {
  return seqScan(pstate as any as SeqScanState, null, null);
}

/** Variant of ExecSeqScan() but when qual evaluation is required. */
export function ExecSeqScanWithQual(pstate: PlanState): TupleTableSlot {
  return seqScan(pstate as any as SeqScanState, pstate.qual, null);
}

/** Variant of ExecSeqScan() but when projection is required. */
export function ExecSeqScanWithProject(pstate: PlanState): TupleTableSlot {
  return seqScan(pstate as any as SeqScanState, null, pstate.ps_ProjInfo);
}

/**
 * Variant of ExecSeqScan() but when qual evaluation and projection are
 * required.
 */
export function ExecSeqScanWithQualProject(pstate: PlanState): TupleTableSlot {
  return seqScan(pstate as any as SeqScanState, pstate.qual, pstate.ps_ProjInfo);
}

/**
 * Variant of ExecSeqScan for when EPQ evaluation is required.  We don't
 * bother adding variants of this for with/without qual and projection as
 * EPQ doesn't seem as exciting a case to optimize for.
 */
export function ExecSeqScanEPQ(pstate: PlanState): TupleTableSlot {
  const node: SeqScanState = pstate as any as SeqScanState;
  return ExecScan(node, SeqNext as any, SeqRecheck as any);
}

/** ExecInitSeqScan */
export function ExecInitSeqScan(node: SeqScan, estate: EState, eflags: number): SeqScanState {
  let scanstate: SeqScanState = null;
  // Once upon a time it was possible to have an outerPlan of a SeqScan, but
  // not any more.
  // create state structure
  scanstate = makeNode(SeqScanState, T_SeqScanState);
  scanstate.plan = node;
  scanstate.state = estate;
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, scanstate);
  // open the scan relation
  scanstate.ss_currentRelation = ExecOpenScanRelation(estate, node.scanrelid, eflags);
  // and create slot with the appropriate rowtype
  ExecInitScanTupleSlot(estate, scanstate, scanstate.ss_currentRelation.rd_att, table_slot_callbacks(scanstate.ss_currentRelation), TTS_FLAG_OBEYS_NOT_NULL_CONSTRAINTS);
  // Initialize result type and projection.
  ExecInitResultTypeTL(scanstate);
  ExecAssignScanProjectionInfo(scanstate);
  // initialize child expressions
  scanstate.qual = ExecInitQual(node.qual, scanstate);
  // When EvalPlanQual() is not in use, assign ExecProcNode for this node
  // based on the presence of qual and projection. Each ExecSeqScan*()
  // variant is optimized for the specific combination of these conditions.
  if (scanstate.state.es_epq_active !== null) {
    scanstate.ExecProcNode = ExecSeqScanEPQ;
  } else if (scanstate.qual === null) {
    if (scanstate.ps_ProjInfo === null) {
      scanstate.ExecProcNode = ExecSeqScan;
    } else {
      scanstate.ExecProcNode = ExecSeqScanWithProject;
    }
  } else {
    if (scanstate.ps_ProjInfo === null) {
      scanstate.ExecProcNode = ExecSeqScanWithQual;
    } else {
      scanstate.ExecProcNode = ExecSeqScanWithQualProject;
    }
  }
  return scanstate;
}

/**
 *   ExecEndSeqScan
 *
 *   frees any storage allocated through C routines.
 */
export function ExecEndSeqScan(node: SeqScanState): void {
  let scanDesc: TableScanDescData = null;
  // get information from node
  scanDesc = node.ss_currentScanDesc;
  // Collect I/O stats for this process into shared instrumentation.
  if (node.sinstrument !== null && ParallelWorkerNumber >= 0) {
    let si: SeqScanInstrumentation = null;
    si = SeqScanInstrumentation.at(node.sinstrument.sinstrument, ParallelWorkerNumber);
    if (scanDesc !== null && scanDesc.rs_instrument !== null) {
      AccumulateIOStats(si, scanDesc.rs_instrument);
    }
  }
  // close heap scan
  if (scanDesc !== null) {
    table_endscan(scanDesc);
  }
}

// Join Support

/**
 *   ExecReScanSeqScan
 *
 *   Rescans the relation.
 */
export function ExecReScanSeqScan(node: SeqScanState): void {
  let scan: TableScanDescData = null;
  scan = node.ss_currentScanDesc;
  if (scan !== null) {
    table_rescan(scan, null);
  }
  // scan desc
  // new scan keys
  ExecScanReScan(node);
}

// Parallel Scan Support

/**
 *   ExecSeqScanEstimate
 *
 *   Compute the amount of space we'll need in the parallel
 *   query DSM, and inform pcxt->estimator about our needs.
 */
export function ExecSeqScanEstimate(node: SeqScanState, pcxt: ParallelContext): void {
  const estate: EState = node.state;
  node.pscan_len = table_parallelscan_estimate(node.ss_currentRelation, estate.es_snapshot);
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(node.pscan_len + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
}

/**
 *   ExecSeqScanInitializeDSM
 *
 *   Set up a parallel heap scan descriptor.
 */
export function ExecSeqScanInitializeDSM(node: SeqScanState, pcxt: ParallelContext): void {
  const estate: EState = node.state;
  let pscan: ParallelTableScanDescData = null;
  let flags: number = SO_NONE;
  if (ScanRelIsReadOnly(node)) {
    flags = (flags | SO_HINT_REL_READ_ONLY) >>> 0;
  }
  if (estate.es_instrument & INSTRUMENT_IO) {
    flags = (flags | SO_SCAN_INSTRUMENT) >>> 0;
  }
  pscan = ParallelTableScanDescData.of(shm_toc_allocate(pcxt.toc, node.pscan_len));
  table_parallelscan_initialize(node.ss_currentRelation, pscan, estate.es_snapshot);
  shm_toc_insert(pcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id)), pscan);
  node.ss_currentScanDesc = table_beginscan_parallel(node.ss_currentRelation, pscan, flags);
}

/**
 *   ExecSeqScanReInitializeDSM
 *
 *   Reset shared state before beginning a fresh scan.
 */
export function ExecSeqScanReInitializeDSM(node: SeqScanState, pcxt: ParallelContext): void {
  let pscan: ParallelTableScanDescData = null;
  pscan = node.ss_currentScanDesc.rs_parallel;
  table_parallelscan_reinitialize(node.ss_currentRelation, pscan);
}

/**
 *   ExecSeqScanInitializeWorker
 *
 *   Copy relevant information from TOC into planstate.
 */
export function ExecSeqScanInitializeWorker(node: SeqScanState, pwcxt: ParallelWorkerContext): void {
  let pscan: ParallelTableScanDescData = null;
  let flags: number = SO_NONE;
  if (ScanRelIsReadOnly(node)) {
    flags = (flags | SO_HINT_REL_READ_ONLY) >>> 0;
  }
  if (node.state.es_instrument & INSTRUMENT_IO) {
    flags = (flags | SO_SCAN_INSTRUMENT) >>> 0;
  }
  pscan = ParallelTableScanDescData.of(shm_toc_lookup(pwcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id)), false));
  node.ss_currentScanDesc = table_beginscan_parallel(node.ss_currentRelation, pscan, flags);
}

/**
 * Compute the amount of space we'll need for the shared instrumentation and
 * inform pcxt->estimator.
 */
export function ExecSeqScanInstrumentEstimate(node: SeqScanState, pcxt: ParallelContext): void {
  const estate: EState = node.state;
  let size: number = 0;
  if ((estate.es_instrument & INSTRUMENT_IO) === 0 || pcxt.nworkers === 0) {
    return;
  }
  size = add_size(8 /* sinstrument */, mul_size(pcxt.nworkers, sizeof(SeqScanInstrumentation)));
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(size + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
}

/** Set up parallel sequential scan instrumentation. */
export function ExecSeqScanInstrumentInitDSM(node: SeqScanState, pcxt: ParallelContext): void {
  const estate: EState = node.state;
  let sinstrument: SharedSeqScanInstrumentation = null;
  let size: number = 0;
  if ((estate.es_instrument & INSTRUMENT_IO) === 0 || pcxt.nworkers === 0) {
    return;
  }
  size = add_size(8 /* sinstrument */, mul_size(pcxt.nworkers, sizeof(SeqScanInstrumentation)));
  sinstrument = SharedSeqScanInstrumentation.of(shm_toc_allocate(pcxt.toc, size));
  memset(sinstrument, 0, size);
  sinstrument.num_workers = pcxt.nworkers;
  shm_toc_insert(pcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id) + PARALLEL_KEY_SCAN_INSTRUMENT_OFFSET), sinstrument);
  node.sinstrument = sinstrument;
}

/** Look up and save the location of the shared instrumentation. */
export function ExecSeqScanInstrumentInitWorker(node: SeqScanState, pwcxt: ParallelWorkerContext): void {
  const estate: EState = node.state;
  if ((estate.es_instrument & INSTRUMENT_IO) === 0) {
    return;
  }
  node.sinstrument = SharedSeqScanInstrumentation.of(shm_toc_lookup(pwcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id) + PARALLEL_KEY_SCAN_INSTRUMENT_OFFSET), false));
}

/** Transfer sequential scan instrumentation from DSM to private memory. */
export function ExecSeqScanRetrieveInstrumentation(node: SeqScanState): void {
  const sinstrument: SharedSeqScanInstrumentation = node.sinstrument;
  let size: number = 0;
  if (sinstrument === null) {
    return;
  }
  size = 8 /* sinstrument */ + sinstrument.num_workers * sizeof(SeqScanInstrumentation);
  node.sinstrument = SharedSeqScanInstrumentation.palloc(size);
  memcpy(node.sinstrument, sinstrument, size);
}

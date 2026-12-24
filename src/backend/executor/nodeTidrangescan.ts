// nodeTidrangescan.c
//   Routines to support TID range scans of relations
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeTidrangescan.c
import { table_beginscan_parallel_tidrange, table_parallelscan_estimate, table_parallelscan_initialize, table_slot_callbacks } from '../access/table/tableam.ts';
import { ParallelWorkerNumber } from '../access/transam/parallel.ts';
import { ExecInitExpr, ExecInitQual } from './execExpr.ts';
import { ExecAssignScanProjectionInfo, ExecScan, ExecScanReScan } from './execScan.ts';
import { ExecInitResultTypeTL, ExecInitScanTupleSlot } from './execTuples.ts';
import { ExecAssignExprContext, ExecOpenScanRelation, ScanRelIsReadOnly } from './execUtils.ts';
import { lappend } from '../nodes/list.ts';
import { shm_toc_allocate, shm_toc_insert, shm_toc_lookup } from '../storage/ipc/shm_toc.ts';
import { ItemPointerCompare, ItemPointerDec, ItemPointerInc } from '../storage/page/itemptr.ts';
import { add_size, mul_size } from '../utils/mmgr/mcxt.ts';
import { ParallelTableScanDescData } from '../../include/access/relscan.ts';
import { SO_HINT_REL_READ_ONLY, SO_NONE, SO_SCAN_INSTRUMENT } from '../../include/access/tableam.ts';
import { table_beginscan_tidrange, table_endscan, table_parallelscan_reinitialize, table_rescan_tidrange, table_scan_getnextslot_tidrange } from '../../include/access/tableam.inline.ts';
import { PG_UINT16_MAX } from '../../include/c.ts';
import { TIDGreaterEqOperator, TIDGreaterOperator, TIDLessEqOperator, TIDLessOperator } from '../../include/catalog/pg_operator_d.ts';
import { ExecEvalExprSwitchContext } from '../../include/executor/executor.inline.ts';
import { INSTRUMENT_IO } from '../../include/executor/instrument.ts';
import { PARALLEL_KEY_SCAN_INSTRUMENT_OFFSET, SharedTidRangeScanInstrumentation, TidRangeScanInstrumentation } from '../../include/executor/instrument_node.ts';
import { AccumulateIOStats } from '../../include/executor/instrument_node.inline.ts';
import { TTS_FLAG_OBEYS_NOT_NULL_CONSTRAINTS } from '../../include/executor/tuptable.ts';
import { ExecClearTuple } from '../../include/executor/tuptable.inline.ts';
import { TidRangeScanState } from '../../include/nodes/execnodes.ts';
import { get_leftop, get_rightop } from '../../include/nodes/nodeFuncs.inline.ts';
import { T_OpExpr, T_TidRangeScanState, T_Var } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { InvalidBlockNumber } from '../../include/storage/block.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { ItemPointerCopy, ItemPointerSet } from '../../include/storage/itemptr.inline.ts';
import { Layout, Struct, alignDown, elemAt, makeNode, memcpy, memset, sizeof } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import type { ParallelContext, ParallelWorkerContext } from '../../include/access/parallel.ts';
import type { TableScanDescData } from '../../include/access/relscan.ts';
import type { ScanDirection } from '../../include/access/sdir.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, ExprState, PlanState } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { TidRangeScan } from '../../include/nodes/plannodes.ts';
import type { Expr, OpExpr, Var } from '../../include/nodes/primnodes.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const TIDEXPR_UPPER_BOUND: number = 0;
export const TIDEXPR_LOWER_BOUND: number = 1;

export type TidExprType = number;

/** Upper or lower range bound for scan */
export class TidOpExpr extends Struct {
  /** type of op; lower or upper */
  exprtype: number = 0;
  /** ExprState for a TID-yielding subexpr */
  exprstate: ExprState = null;
  /** whether op is inclusive */
  inclusive: boolean = false;
  $copy(s: any): void { this.exprtype = s.exprtype; this.exprstate = s.exprstate; this.inclusive = s.inclusive; }
  $clear(): void { this.exprtype = 0; this.exprstate = null; this.inclusive = false; }
  static at(p: TidOpExpr, i: number): TidOpExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["exprtype", 0, "e32", 0], ["exprstate", 8, "ptr", 0], ["inclusive", 16, "bool", 0]];
}

/** For error reports. */
const $c = 'nodeTidrangescan.c';

// It's sufficient to check varattno to identify the CTID variable, as any
// Var in the relation scan qual must be for our table.  (Even if it's a
// parameterized scan referencing some other table's CTID, the other table's
// Var would have become a Param by the time it gets here.)

// Upper or lower range bound for scan

// type of op; lower or upper

// ExprState for a TID-yielding subexpr

// whether op is inclusive

/**
 * For the given 'expr', build and return an appropriate TidOpExpr taking into
 * account the expr's operator and operand order.
 */
export function MakeTidOpExpr(expr: OpExpr, tidstate: TidRangeScanState): TidOpExpr {
  const arg1: Node = get_leftop(expr);
  const arg2: Node = get_rightop(expr);
  let exprstate: ExprState = null;
  let invert: boolean = false;
  let tidopexpr: TidOpExpr = null;
  if (arg1 !== null && arg1.type === T_Var && (arg1 as any as Var).varattno === -1) {
    exprstate = ExecInitExpr(arg2 as any as Expr, tidstate);
  } else if (arg2 !== null && arg2.type === T_Var && (arg2 as any as Var).varattno === -1) {
    exprstate = ExecInitExpr(arg1 as any as Expr, tidstate);
    invert = true;
  } else {
    throw elog(21, $c, 75, 'MakeTidOpExpr')("could not identify CTID variable");
  }
  tidopexpr = new TidOpExpr();
  tidopexpr.inclusive = false; // for now
  switch (expr.opno) {
    case TIDLessEqOperator:
      tidopexpr.inclusive = true;
    case TIDLessOperator:
      tidopexpr.exprtype = (invert ? TIDEXPR_LOWER_BOUND : TIDEXPR_UPPER_BOUND) >>> 0;
      break;
    case TIDGreaterEqOperator:
      tidopexpr.inclusive = true;
    case TIDGreaterOperator:
      tidopexpr.exprtype = (invert ? TIDEXPR_UPPER_BOUND : TIDEXPR_LOWER_BOUND) >>> 0;
      break;
    default:
      throw elog(21, $c, 95, 'MakeTidOpExpr')("could not identify CTID operator");
  }
  tidopexpr.exprstate = exprstate;
  return tidopexpr;
}

/**
 * Extract the qual subexpressions that yield TIDs to search for,
 * and compile them into ExprStates if they're ordinary expressions.
 */
export function TidExprListCreate(tidrangestate: TidRangeScanState): void {
  const node: TidRangeScan = tidrangestate.plan as any as TidRangeScan;
  let tidexprs: List = null;
  let l: ListCell = null;
  for (let l__state = { l: node.tidrangequals, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const opexpr: OpExpr = l.ptr_value;
    let tidopexpr: TidOpExpr = null;
    if ((opexpr as any as Node).type !== T_OpExpr) {
      throw elog(21, $c, 120, 'TidExprListCreate')("could not identify CTID expression");
    }
    tidopexpr = MakeTidOpExpr(opexpr, tidrangestate);
    tidexprs = lappend(tidexprs, tidopexpr);
  }
  tidrangestate.trss_tidexprs = tidexprs;
}

/**
 *   TidRangeEval
 *
 *   Compute and set node's block and offset range to scan by evaluating
 *   node->trss_tidexprs.  Returns false if we detect the range cannot
 *   contain any tuples.  Returns true if it's possible for the range to
 *   contain tuples.  We don't bother validating that trss_mintid is less
 *   than or equal to trss_maxtid, as the scan_set_tidrange() table AM
 *   function will handle that.
 */
export function TidRangeEval(node: TidRangeScanState): boolean {
  const econtext: ExprContext = node.ps_ExprContext;
  let l: ListCell = null;
  const lowerBound = ItemPointerData.alloc();
  // Set the upper and lower bounds to the absolute limits of the range of
  // the ItemPointer type.  Below we'll try to narrow this range on either
  // side by looking at the TidOpExprs.
  ItemPointerSet(lowerBound, 0, 0);
  const upperBound = ItemPointerData.alloc();
  ItemPointerSet(upperBound, InvalidBlockNumber, PG_UINT16_MAX);
  for (let l__state = { l: node.trss_tidexprs, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tidopexpr: TidOpExpr = l.ptr_value;
    let itemptr: ItemPointerData = null;
    const isNull = [false];
    // Evaluate this bound.
    itemptr = ItemPointerData.of(DatumGetPointer(ExecEvalExprSwitchContext(tidopexpr.exprstate, econtext, isNull)));
    // If the bound is NULL, *nothing* matches the qual.
    if (isNull[0]) {
      return false;
    }
    if (tidopexpr.exprtype === TIDEXPR_LOWER_BOUND) {
      const lb = ItemPointerData.alloc();
      ItemPointerCopy(itemptr, lb);
      // Normalize non-inclusive ranges to become inclusive.  The
      // resulting ItemPointer here may not be a valid item pointer.
      if (!tidopexpr.inclusive) {
        ItemPointerInc(lb);
      }
      // Check if we can narrow the range using this qual
      if (ItemPointerCompare(lb, lowerBound) > 0) {
        ItemPointerCopy(lb, lowerBound);
      }
    } else if (tidopexpr.exprtype === TIDEXPR_UPPER_BOUND) {
      const ub = ItemPointerData.alloc();
      ItemPointerCopy(itemptr, ub);
      // Normalize non-inclusive ranges to become inclusive.  The
      // resulting ItemPointer here may not be a valid item pointer.
      if (!tidopexpr.inclusive) {
        ItemPointerDec(ub);
      }
      // Check if we can narrow the range using this qual
      if (ItemPointerCompare(ub, upperBound) < 0) {
        ItemPointerCopy(ub, upperBound);
      }
    }
  }
  ItemPointerCopy(lowerBound, node.trss_mintid);
  ItemPointerCopy(upperBound, node.trss_maxtid);
  return true;
}

/**
 *   TidRangeNext
 *
 *   Retrieve a tuple from the TidRangeScan node's currentRelation
 *   using the TIDs in the TidRangeScanState information.
 */
export function TidRangeNext(node: TidRangeScanState): TupleTableSlot {
  let scandesc: TableScanDescData = null;
  let estate: EState = null;
  let direction: ScanDirection = 0;
  let slot: TupleTableSlot = null;
  // extract necessary information from TID scan node
  scandesc = node.ss_currentScanDesc;
  estate = node.state;
  slot = node.ss_ScanTupleSlot;
  direction = estate.es_direction;
  if (!node.trss_inScan) {
    // First time through, compute TID range to scan
    if (!TidRangeEval(node)) {
      return null;
    }
    if (scandesc === null) {
      let flags: number = SO_NONE;
      if (ScanRelIsReadOnly(node)) {
        flags = (flags | SO_HINT_REL_READ_ONLY) >>> 0;
      }
      if (estate.es_instrument & INSTRUMENT_IO) {
        flags = (flags | SO_SCAN_INSTRUMENT) >>> 0;
      }
      scandesc = table_beginscan_tidrange(node.ss_currentRelation, estate.es_snapshot, node.trss_mintid, node.trss_maxtid, flags);
      node.ss_currentScanDesc = scandesc;
    } else {
      // rescan with the updated TID range
      table_rescan_tidrange(scandesc, node.trss_mintid, node.trss_maxtid);
    }
    node.trss_inScan = true;
  }
  // Fetch the next tuple.
  if (!table_scan_getnextslot_tidrange(scandesc, direction, slot)) {
    node.trss_inScan = false;
    ExecClearTuple(slot);
  }
  return slot;
}

/** TidRangeRecheck -- access method routine to recheck a tuple in EvalPlanQual */
export function TidRangeRecheck(node: TidRangeScanState, slot: TupleTableSlot): boolean {
  if (!TidRangeEval(node)) {
    return false;
  }
  // Recheck the ctid is still within range
  if (ItemPointerCompare(slot.tts_tid, node.trss_mintid) < 0 || ItemPointerCompare(slot.tts_tid, node.trss_maxtid) > 0) {
    return false;
  }
  return true;
}

/**
 *   ExecTidRangeScan(node)
 *
 *   Scans the relation using tids and returns the next qualifying tuple.
 *   We call the ExecScan() routine and pass it the appropriate
 *   access method functions.
 *
 *   Conditions:
 *     -- the "cursor" maintained by the AMI is positioned at the tuple
 *      returned previously.
 *
 *   Initial States:
 *     -- the relation indicated is opened for TID range scanning.
 */
export function ExecTidRangeScan(pstate: PlanState): TupleTableSlot {
  const node: TidRangeScanState = pstate as any as TidRangeScanState;
  return ExecScan(node, TidRangeNext as any, TidRangeRecheck as any);
}

/** ExecReScanTidRangeScan(node) */
export function ExecReScanTidRangeScan(node: TidRangeScanState): void {
  // mark scan as not in progress, and tid range list as not computed yet
  node.trss_inScan = false;
  // We must wait until TidRangeNext before calling table_rescan_tidrange.
  ExecScanReScan(node);
}

/**
 *   ExecEndTidRangeScan
 *
 *   Releases any storage allocated through C routines.
 *   Returns nothing.
 */
export function ExecEndTidRangeScan(node: TidRangeScanState): void {
  const scan: TableScanDescData = node.ss_currentScanDesc;
  // Collect IO stats for this process into shared instrumentation
  if (node.trss_sinstrument !== null && ParallelWorkerNumber >= 0) {
    let si: TidRangeScanInstrumentation = null;
    si = TidRangeScanInstrumentation.at(node.trss_sinstrument.sinstrument, ParallelWorkerNumber);
    if (scan !== null && scan.rs_instrument !== null) {
      AccumulateIOStats(si, scan.rs_instrument);
    }
  }
  if (scan !== null) {
    table_endscan(scan);
  }
}

/**
 *   ExecInitTidRangeScan
 *
 *   Initializes the tid range scan's state information, creates
 *   scan keys, and opens the scan relation.
 *
 *   Parameters:
 *     node: TidRangeScan node produced by the planner.
 *     estate: the execution state initialized in InitPlan.
 */
export function ExecInitTidRangeScan(node: TidRangeScan, estate: EState, eflags: number): TidRangeScanState {
  let tidrangestate: TidRangeScanState = null;
  let currentRelation: RelationData = null;
  // create state structure
  tidrangestate = makeNode(TidRangeScanState, T_TidRangeScanState);
  tidrangestate.plan = node;
  tidrangestate.state = estate;
  tidrangestate.ExecProcNode = ExecTidRangeScan;
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, tidrangestate);
  // mark scan as not in progress, and TID range as not computed yet
  tidrangestate.trss_inScan = false;
  // open the scan relation
  currentRelation = ExecOpenScanRelation(estate, node.scanrelid, eflags);
  tidrangestate.ss_currentRelation = currentRelation;
  tidrangestate.ss_currentScanDesc = null; // no table scan here
  // get the scan type from the relation descriptor.
  ExecInitScanTupleSlot(estate, tidrangestate, currentRelation.rd_att, table_slot_callbacks(currentRelation), TTS_FLAG_OBEYS_NOT_NULL_CONSTRAINTS);
  // Initialize result type and projection.
  ExecInitResultTypeTL(tidrangestate);
  ExecAssignScanProjectionInfo(tidrangestate);
  // initialize child expressions
  tidrangestate.qual = ExecInitQual(node.qual, tidrangestate);
  TidExprListCreate(tidrangestate);
  // all done.
  return tidrangestate;
}

// Parallel Scan Support

/**
 *   ExecTidRangeScanEstimate
 *
 *   Compute the amount of space we'll need in the parallel
 *   query DSM, and inform pcxt->estimator about our needs.
 */
export function ExecTidRangeScanEstimate(node: TidRangeScanState, pcxt: ParallelContext): void {
  const estate: EState = node.state;
  node.trss_pscanlen = table_parallelscan_estimate(node.ss_currentRelation, estate.es_snapshot);
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(node.trss_pscanlen + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
}

/**
 *   ExecTidRangeScanInitializeDSM
 *
 *   Set up a parallel TID range scan descriptor.
 */
export function ExecTidRangeScanInitializeDSM(node: TidRangeScanState, pcxt: ParallelContext): void {
  const estate: EState = node.state;
  let pscan: ParallelTableScanDescData = null;
  let flags: number = SO_NONE;
  if (ScanRelIsReadOnly(node)) {
    flags = (flags | SO_HINT_REL_READ_ONLY) >>> 0;
  }
  if (estate.es_instrument & INSTRUMENT_IO) {
    flags = (flags | SO_SCAN_INSTRUMENT) >>> 0;
  }
  pscan = ParallelTableScanDescData.of(shm_toc_allocate(pcxt.toc, node.trss_pscanlen));
  table_parallelscan_initialize(node.ss_currentRelation, pscan, estate.es_snapshot);
  shm_toc_insert(pcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id)), pscan);
  node.ss_currentScanDesc = table_beginscan_parallel_tidrange(node.ss_currentRelation, pscan, flags);
}

/**
 *   ExecTidRangeScanReInitializeDSM
 *
 *   Reset shared state before beginning a fresh scan.
 */
export function ExecTidRangeScanReInitializeDSM(node: TidRangeScanState, pcxt: ParallelContext): void {
  let pscan: ParallelTableScanDescData = null;
  pscan = node.ss_currentScanDesc.rs_parallel;
  table_parallelscan_reinitialize(node.ss_currentRelation, pscan);
}

/**
 *   ExecTidRangeScanInitializeWorker
 *
 *   Copy relevant information from TOC into planstate.
 */
export function ExecTidRangeScanInitializeWorker(node: TidRangeScanState, pwcxt: ParallelWorkerContext): void {
  let pscan: ParallelTableScanDescData = null;
  let flags: number = SO_NONE;
  if (ScanRelIsReadOnly(node)) {
    flags = (flags | SO_HINT_REL_READ_ONLY) >>> 0;
  }
  if (node.state.es_instrument & INSTRUMENT_IO) {
    flags = (flags | SO_SCAN_INSTRUMENT) >>> 0;
  }
  pscan = ParallelTableScanDescData.of(shm_toc_lookup(pwcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id)), false));
  node.ss_currentScanDesc = table_beginscan_parallel_tidrange(node.ss_currentRelation, pscan, flags);
}

/**
 * Compute the amount of space we'll need for the shared instrumentation and
 * inform pcxt->estimator.
 */
export function ExecTidRangeScanInstrumentEstimate(node: TidRangeScanState, pcxt: ParallelContext): void {
  const estate: EState = node.state;
  let size: number = 0;
  if ((estate.es_instrument & INSTRUMENT_IO) === 0 || pcxt.nworkers === 0) {
    return;
  }
  size = add_size(8 /* sinstrument */, mul_size(pcxt.nworkers, sizeof(TidRangeScanInstrumentation)));
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(size + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
}

/** Set up parallel scan instrumentation. */
export function ExecTidRangeScanInstrumentInitDSM(node: TidRangeScanState, pcxt: ParallelContext): void {
  const estate: EState = node.state;
  let sinstrument: SharedTidRangeScanInstrumentation = null;
  let size: number = 0;
  if ((estate.es_instrument & INSTRUMENT_IO) === 0 || pcxt.nworkers === 0) {
    return;
  }
  size = add_size(8 /* sinstrument */, mul_size(pcxt.nworkers, sizeof(TidRangeScanInstrumentation)));
  sinstrument = SharedTidRangeScanInstrumentation.of(shm_toc_allocate(pcxt.toc, size));
  memset(sinstrument, 0, size);
  sinstrument.num_workers = pcxt.nworkers;
  shm_toc_insert(pcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id) + PARALLEL_KEY_SCAN_INSTRUMENT_OFFSET), sinstrument);
  node.trss_sinstrument = sinstrument;
}

/** Look up and save the location of the shared instrumentation. */
export function ExecTidRangeScanInstrumentInitWorker(node: TidRangeScanState, pwcxt: ParallelWorkerContext): void {
  const estate: EState = node.state;
  if ((estate.es_instrument & INSTRUMENT_IO) === 0) {
    return;
  }
  node.trss_sinstrument = SharedTidRangeScanInstrumentation.of(shm_toc_lookup(pwcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id) + PARALLEL_KEY_SCAN_INSTRUMENT_OFFSET), false));
}

/** Transfer scan instrumentation from DSM to private memory. */
export function ExecTidRangeScanRetrieveInstrumentation(node: TidRangeScanState): void {
  const sinstrument: SharedTidRangeScanInstrumentation = node.trss_sinstrument;
  let size: number = 0;
  if (sinstrument === null) {
    return;
  }
  size = 8 /* sinstrument */ + sinstrument.num_workers * sizeof(TidRangeScanInstrumentation);
  node.trss_sinstrument = SharedTidRangeScanInstrumentation.palloc(size);
  memcpy(node.trss_sinstrument, sinstrument, size);
}

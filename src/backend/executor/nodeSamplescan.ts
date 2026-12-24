// nodeSamplescan.c
//   Support routines for sample scans of relations (table sampling).
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeSamplescan.c
import { hashfloat8 } from '../access/hash/hashfunc.ts';
import { table_slot_callbacks } from '../access/table/tableam.ts';
import { GetTsmRoutine } from '../access/tablesample/tablesample.ts';
import { ExecInitExpr, ExecInitExprList, ExecInitQual } from './execExpr.ts';
import { ExecAssignScanProjectionInfo, ExecScan, ExecScanReScan } from './execScan.ts';
import { ExecInitResultTypeTL, ExecInitScanTupleSlot } from './execTuples.ts';
import { ExecAssignExprContext, ExecOpenScanRelation, ScanRelIsReadOnly } from './execUtils.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { DirectFunctionCall1Coll } from '../utils/fmgr/fmgr.ts';
import { pg_global_prng_state, pg_prng_uint32 } from '../../common/pg_prng.ts';
import { SO_HINT_REL_READ_ONLY, SO_NONE } from '../../include/access/tableam.ts';
import { table_beginscan_sampling, table_endscan, table_rescan_set_params, table_scan_sample_next_block, table_scan_sample_next_tuple } from '../../include/access/tableam.inline.ts';
import { ExecEvalExprSwitchContext } from '../../include/executor/executor.inline.ts';
import { TTS_FLAG_OBEYS_NOT_NULL_CONSTRAINTS } from '../../include/executor/tuptable.ts';
import { ExecClearTuple } from '../../include/executor/tuptable.inline.ts';
import { SampleScanState } from '../../include/nodes/execnodes.ts';
import { T_SampleScanState } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { Arr, Datum, makeNode, newArray } from '../../runtime/c.ts';
import { DatumGetUInt32 } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import type { TableScanDescData } from '../../include/access/relscan.ts';
import type { TsmRoutine } from '../../include/access/tsmapi.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, ExprState, PlanState } from '../../include/nodes/execnodes.ts';
import type { TableSampleClause } from '../../include/nodes/parsenodes.ts';
import type { ForEachState } from '../../include/nodes/pg_list.ts';
import type { SampleScan } from '../../include/nodes/plannodes.ts';

/** For error reports. */
const $c = 'nodeSamplescan.c';

// Scan Support

/**
 *   SampleNext
 *
 *   This is a workhorse for ExecSampleScan
 */
export function SampleNext(node: SampleScanState): TupleTableSlot {
  // if this is first call within a scan, initialize
  if (!node.begun) {
    tablesample_init(node);
  }
  // get the next tuple, and store it in our result slot
  return tablesample_getnext(node);
}

/** SampleRecheck -- access method routine to recheck a tuple in EvalPlanQual */
export function SampleRecheck(node: SampleScanState, slot: TupleTableSlot): boolean {
  // No need to recheck for SampleScan, since like SeqScan we don't pass any
  // checkable keys to heap_beginscan.
  return true;
}

/**
 *   ExecSampleScan(node)
 *
 *   Scans the relation using the sampling method and returns
 *   the next qualifying tuple.
 *   We call the ExecScan() routine and pass it the appropriate
 *   access method functions.
 */
export function ExecSampleScan(pstate: PlanState): TupleTableSlot {
  const node: SampleScanState = pstate as any as SampleScanState;
  return ExecScan(node, SampleNext as any, SampleRecheck as any);
}

/** ExecInitSampleScan */
export function ExecInitSampleScan(node: SampleScan, estate: EState, eflags: number): SampleScanState {
  let scanstate: SampleScanState = null;
  const tsc: TableSampleClause = node.tablesample;
  let tsm: TsmRoutine = null;
  // create state structure
  scanstate = makeNode(SampleScanState, T_SampleScanState);
  scanstate.plan = node;
  scanstate.state = estate;
  scanstate.ExecProcNode = ExecSampleScan;
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, scanstate);
  // open the scan relation
  scanstate.ss_currentRelation = ExecOpenScanRelation(estate, node.scanrelid, eflags);
  // we won't set up the HeapScanDesc till later
  scanstate.ss_currentScanDesc = null;
  // and create slot with appropriate rowtype
  ExecInitScanTupleSlot(estate, scanstate, scanstate.ss_currentRelation.rd_att, table_slot_callbacks(scanstate.ss_currentRelation), TTS_FLAG_OBEYS_NOT_NULL_CONSTRAINTS);
  // Initialize result type and projection.
  ExecInitResultTypeTL(scanstate);
  ExecAssignScanProjectionInfo(scanstate);
  // initialize child expressions
  scanstate.qual = ExecInitQual(node.qual, scanstate);
  scanstate.args = ExecInitExprList(tsc.args, scanstate);
  scanstate.repeatable = ExecInitExpr(tsc.repeatable, scanstate);
  // If we don't have a REPEATABLE clause, select a random seed.  We want to
  // do this just once, since the seed shouldn't change over rescans.
  if (tsc.repeatable === null) {
    scanstate.seed = pg_prng_uint32(pg_global_prng_state);
  }
  // Finally, initialize the TABLESAMPLE method handler.
  tsm = GetTsmRoutine(tsc.tsmhandler);
  scanstate.tsmroutine = tsm;
  scanstate.tsm_state = null;
  if (tsm.InitSampleScan) {
    tsm.InitSampleScan(scanstate, eflags);
  }
  // We'll do BeginSampleScan later; we can't evaluate params yet
  scanstate.begun = false;
  return scanstate;
}

/**
 *   ExecEndSampleScan
 *
 *   frees any storage allocated through C routines.
 */
export function ExecEndSampleScan(node: SampleScanState): void {
  // Tell sampling function that we finished the scan.
  if (node.tsmroutine.EndSampleScan) {
    node.tsmroutine.EndSampleScan(node);
  }
  // close heap scan
  if (node.ss_currentScanDesc) {
    table_endscan(node.ss_currentScanDesc);
  }
}

/**
 *   ExecReScanSampleScan
 *
 *   Rescans the relation.
 */
export function ExecReScanSampleScan(node: SampleScanState): void {
  // Remember we need to do BeginSampleScan again (if we did it at all)
  node.begun = false;
  node.done = false;
  node.haveblock = false;
  node.donetuples = 0n;
  ExecScanReScan(node);
}

/** Initialize the TABLESAMPLE method: evaluate params and call BeginSampleScan. */
export function tablesample_init(scanstate: SampleScanState): void {
  const tsm: TsmRoutine = scanstate.tsmroutine;
  const econtext: ExprContext = scanstate.ps_ExprContext;
  let params: Arr<Datum> = null;
  let datum: Datum = 0;
  const isnull = [false];
  let seed: number = 0;
  let allow_sync: boolean = false;
  let i: number = 0;
  let arg: ListCell = null;
  scanstate.donetuples = 0n;
  params = newArray<Datum>(list_length(scanstate.args), 0);
  i = 0;
  for (let arg__state = { l: scanstate.args, i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
    const argstate: ExprState = arg.ptr_value;
    params[i] = ExecEvalExprSwitchContext(argstate, econtext, isnull);
    if (isnull[0]) {
      throw ereport(21, $c, 243, 'tablesample_init')(errcode(403177602), errmsg("TABLESAMPLE parameter cannot be null"));
    }
    i++;
  }
  if (scanstate.repeatable) {
    datum = ExecEvalExprSwitchContext(scanstate.repeatable, econtext, isnull);
    if (isnull[0]) {
      throw ereport(21, $c, 255, 'tablesample_init')(errcode(386400386), errmsg("TABLESAMPLE REPEATABLE parameter cannot be null"));
    }
    // The REPEATABLE parameter has been coerced to float8 by the parser.
    // The reason for using float8 at the SQL level is that it will
    // produce unsurprising results both for users used to databases that
    // accept only integers in the REPEATABLE clause and for those who
    // might expect that REPEATABLE works like setseed() (a float in the
    // range from -1 to 1).
    //
    // We use hashfloat8() to convert the supplied value into a suitable
    // seed.  For regression-testing purposes, that has the convenient
    // property that REPEATABLE(0) gives a machine-independent result.
    seed = DatumGetUInt32(DirectFunctionCall1Coll(hashfloat8, 0, datum));
  } else {
    // Use the seed selected by ExecInitSampleScan
    seed = scanstate.seed;
  }
  // Set default values for params that BeginSampleScan can adjust
  scanstate.use_bulkread = true;
  scanstate.use_pagemode = true;
  // Let tablesample method do its thing
  tsm.BeginSampleScan(scanstate, params, list_length(scanstate.args), seed);
  // We'll use syncscan if there's no NextSampleBlock function
  allow_sync = tsm.NextSampleBlock === null;
  // Now we can create or reset the HeapScanDesc
  if (scanstate.ss_currentScanDesc === null) {
    scanstate.ss_currentScanDesc = table_beginscan_sampling(scanstate.ss_currentRelation, scanstate.state.es_snapshot, 0, null, scanstate.use_bulkread, allow_sync, scanstate.use_pagemode, (ScanRelIsReadOnly(scanstate) ? SO_HINT_REL_READ_ONLY : SO_NONE) >>> 0);
  } else {
    table_rescan_set_params(scanstate.ss_currentScanDesc, null, scanstate.use_bulkread, allow_sync, scanstate.use_pagemode);
  }
  pfree(params);
  // And we're initialized.
  scanstate.begun = true;
}

/** Get next tuple from TABLESAMPLE method. */
export function tablesample_getnext(scanstate: SampleScanState): TupleTableSlot {
  const scan: TableScanDescData = scanstate.ss_currentScanDesc;
  const slot: TupleTableSlot = scanstate.ss_ScanTupleSlot;
  ExecClearTuple(slot);
  if (scanstate.done) {
    return null;
  }
  for (;;) {
    if (!scanstate.haveblock) {
      if (!table_scan_sample_next_block(scan, scanstate)) {
        scanstate.haveblock = false;
        scanstate.done = true;
        // exhausted relation
        return null;
      }
      scanstate.haveblock = true;
    }
    if (!table_scan_sample_next_tuple(scan, scanstate, slot)) {
      // If we get here, it means we've exhausted the items on this page
      // and it's time to move to the next.
      scanstate.haveblock = false;
      continue;
    }
    // Found visible tuple, return it.
    break;
  }
  scanstate.donetuples++;
  return slot;
}

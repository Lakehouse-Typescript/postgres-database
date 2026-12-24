// nodeNamedtuplestorescan.c
//   routines to handle NamedTuplestoreScan nodes.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeNamedtuplestorescan.c
import { ExecInitQual } from './execExpr.ts';
import { ExecAssignScanProjectionInfo, ExecScan, ExecScanReScan } from './execScan.ts';
import { ExecInitResultTypeTL, ExecInitScanTupleSlot, TTSOpsMinimalTuple } from './execTuples.ts';
import { ExecAssignExprContext } from './execUtils.ts';
import { ENRMetadataGetTupDesc, get_ENR } from '../utils/misc/queryenvironment.ts';
import { tuplestore_alloc_read_pointer, tuplestore_gettupleslot, tuplestore_rescan, tuplestore_select_read_pointer } from '../utils/sort/tuplestore.ts';
import { EXEC_FLAG_REWIND } from '../../include/executor/executor.ts';
import { ExecClearTuple } from '../../include/executor/tuptable.inline.ts';
import { NamedTuplestoreScanState } from '../../include/nodes/execnodes.ts';
import { T_NamedTuplestoreScanState } from '../../include/nodes/nodes.ts';
import { makeNode } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import type { Tuplestorestate } from '../utils/sort/tuplestore.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, PlanState } from '../../include/nodes/execnodes.ts';
import type { NamedTuplestoreScan } from '../../include/nodes/plannodes.ts';
import type { EphemeralNamedRelationData } from '../../include/utils/queryenvironment.ts';

/** For error reports. */
const $c = 'nodeNamedtuplestorescan.c';

/**
 *   NamedTuplestoreScanNext
 *
 *   This is a workhorse for ExecNamedTuplestoreScan
 */
export function NamedTuplestoreScanNext(node: NamedTuplestoreScanState): TupleTableSlot {
  let slot: TupleTableSlot = null;
  // We intentionally do not support backward scan.
  // Get the next tuple from tuplestore. Return NULL if no more tuples.
  slot = node.ss_ScanTupleSlot;
  tuplestore_select_read_pointer(node.relation, node.readptr);
  tuplestore_gettupleslot(node.relation, true, false, slot);
  return slot;
}

/**
 * NamedTuplestoreScanRecheck -- access method routine to recheck a tuple in
 * EvalPlanQual
 */
export function NamedTuplestoreScanRecheck(node: NamedTuplestoreScanState, slot: TupleTableSlot): boolean {
  // nothing to check
  return true;
}

/**
 *   ExecNamedTuplestoreScan(node)
 *
 *   Scans the CTE sequentially and returns the next qualifying tuple.
 *   We call the ExecScan() routine and pass it the appropriate
 *   access method functions.
 */
export function ExecNamedTuplestoreScan(pstate: PlanState): TupleTableSlot {
  const node: NamedTuplestoreScanState = pstate as any as NamedTuplestoreScanState;
  return ExecScan(node, NamedTuplestoreScanNext as any, NamedTuplestoreScanRecheck as any);
}

/** ExecInitNamedTuplestoreScan */
export function ExecInitNamedTuplestoreScan(node: NamedTuplestoreScan, estate: EState, eflags: number): NamedTuplestoreScanState {
  let scanstate: NamedTuplestoreScanState = null;
  let enr: EphemeralNamedRelationData = null;
  // check for unsupported flags
  // NamedTuplestoreScan should not have any children.
  // create new NamedTuplestoreScanState for node
  scanstate = makeNode(NamedTuplestoreScanState, T_NamedTuplestoreScanState);
  scanstate.plan = node;
  scanstate.state = estate;
  scanstate.ExecProcNode = ExecNamedTuplestoreScan;
  enr = get_ENR(estate.es_queryEnv, node.enrname);
  if (enr === null) {
    throw elog(21, $c, 107, 'ExecInitNamedTuplestoreScan')("executor could not find named tuplestore \"%s\"", node.enrname);
  }
  scanstate.relation = enr.reldata;
  scanstate.tupdesc = ENRMetadataGetTupDesc(enr);
  scanstate.readptr = tuplestore_alloc_read_pointer(scanstate.relation, EXEC_FLAG_REWIND);
  // The new read pointer copies its position from read pointer 0, which
  // could be anywhere, so explicitly rewind it.
  tuplestore_select_read_pointer(scanstate.relation, scanstate.readptr);
  tuplestore_rescan(scanstate.relation);
  // XXX: Should we add a function to free that read pointer when done?
  //
  // This was attempted, but it did not improve performance or memory usage
  // in any tested cases.
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, scanstate);
  // The scan tuple type is specified for the tuplestore.
  ExecInitScanTupleSlot(estate, scanstate, scanstate.tupdesc, TTSOpsMinimalTuple, 0);
  // Initialize result type and projection.
  ExecInitResultTypeTL(scanstate);
  ExecAssignScanProjectionInfo(scanstate);
  // initialize child expressions
  scanstate.qual = ExecInitQual(node.qual, scanstate);
  return scanstate;
}

/**
 *   ExecReScanNamedTuplestoreScan
 *
 *   Rescans the relation.
 */
export function ExecReScanNamedTuplestoreScan(node: NamedTuplestoreScanState): void {
  const tuplestorestate: Tuplestorestate = node.relation;
  if (node.ps_ResultTupleSlot) {
    ExecClearTuple(node.ps_ResultTupleSlot);
  }
  ExecScanReScan(node);
  // Rewind my own pointer.
  tuplestore_select_read_pointer(tuplestorestate, node.readptr);
  tuplestore_rescan(tuplestorestate);
}

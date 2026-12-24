// nodeMaterial.c
//   Routines to handle materialization nodes.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeMaterial.c
import { ExecReScan } from './execAmi.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecInitResultTupleSlotTL, TTSOpsMinimalTuple } from './execTuples.ts';
import { ExecCreateScanSlotFromOuterPlan } from './execUtils.ts';
import { work_mem } from '../utils/init/globals.ts';
import { tuplestore_advance, tuplestore_alloc_read_pointer, tuplestore_ateof, tuplestore_begin_heap, tuplestore_copy_read_pointer, tuplestore_end, tuplestore_gettupleslot, tuplestore_puttupleslot, tuplestore_rescan, tuplestore_set_eflags, tuplestore_trim } from '../utils/sort/tuplestore.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { EXEC_FLAG_BACKWARD, EXEC_FLAG_MARK, EXEC_FLAG_REWIND } from '../../include/executor/executor.ts';
import { ExecProcNode } from '../../include/executor/executor.inline.ts';
import { ExecClearTuple, ExecCopySlot } from '../../include/executor/tuptable.inline.ts';
import { MaterialState } from '../../include/nodes/execnodes.ts';
import { T_MaterialState } from '../../include/nodes/nodes.ts';
import { makeNode } from '../../runtime/c.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { Tuplestorestate } from '../utils/sort/tuplestore.ts';
import type { ScanDirection } from '../../include/access/sdir.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, PlanState } from '../../include/nodes/execnodes.ts';
import type { Material, Plan } from '../../include/nodes/plannodes.ts';

// INTERFACE ROUTINES
//   ExecMaterial      - materialize the result of a subplan
//   ExecInitMaterial    - initialize node and subnodes
//   ExecEndMaterial      - shutdown node and subnodes

/**
 *   ExecMaterial
 *
 *   As long as we are at the end of the data collected in the tuplestore,
 *   we collect one new row from the subplan on each call, and stash it
 *   aside in the tuplestore before returning it.  The tuplestore is
 *   only read if we are asked to scan backwards, rescan, or mark/restore.
 */
export function ExecMaterial(pstate: PlanState): TupleTableSlot {
  const node: MaterialState = pstate as any as MaterialState;
  let estate: EState = null;
  let dir: ScanDirection = 0;
  let forward: boolean = false;
  let tuplestorestate: Tuplestorestate = null;
  let eof_tuplestore: boolean = false;
  let slot: TupleTableSlot = null;
  CHECK_FOR_INTERRUPTS();
  // get state info from node
  estate = node.state;
  dir = estate.es_direction;
  forward = (dir | 0) === ForwardScanDirection;
  tuplestorestate = node.tuplestorestate;
  // If first time through, and we need a tuplestore, initialize it.
  if (tuplestorestate === null && node.eflags !== 0) {
    tuplestorestate = tuplestore_begin_heap(true, false, work_mem);
    tuplestore_set_eflags(tuplestorestate, node.eflags);
    if (node.eflags & EXEC_FLAG_MARK) {
      // Allocate a second read pointer to serve as the mark. We know it
      // must have index 1, so needn't store that.
      let ptrno: number = 0;
      ptrno = tuplestore_alloc_read_pointer(tuplestorestate, node.eflags);
    }
    node.tuplestorestate = tuplestorestate;
  }
  // If we are not at the end of the tuplestore, or are going backwards, try
  // to fetch a tuple from tuplestore.
  eof_tuplestore = tuplestorestate === null || tuplestore_ateof(tuplestorestate);
  if (!forward && eof_tuplestore) {
    if (!node.eof_underlying) {
      // When reversing direction at tuplestore EOF, the first
      // gettupleslot call will fetch the last-added tuple; but we want
      // to return the one before that, if possible. So do an extra
      // fetch.
      if (!tuplestore_advance(tuplestorestate, forward)) {
        return null; // the tuplestore must be empty
      }
    }
    eof_tuplestore = false;
  }
  // If we can fetch another tuple from the tuplestore, return it.
  slot = node.ps_ResultTupleSlot;
  if (!eof_tuplestore) {
    if (tuplestore_gettupleslot(tuplestorestate, forward, false, slot)) {
      return slot;
    }
    if (forward) {
      eof_tuplestore = true;
    }
  }
  // If necessary, try to fetch another row from the subplan.
  //
  // Note: the eof_underlying state variable exists to short-circuit further
  // subplan calls.  It's not optional, unfortunately, because some plan
  // node types are not robust about being called again when they've already
  // returned NULL.
  if (eof_tuplestore && !node.eof_underlying) {
    let outerNode: PlanState = null;
    let outerslot: TupleTableSlot = null;
    // We can only get here with forward==true, so no need to worry about
    // which direction the subplan will go.
    outerNode = node.lefttree;
    outerslot = ExecProcNode(outerNode);
    if (outerslot === null || (outerslot.tts_flags & 2) !== 0) {
      node.eof_underlying = true;
      return null;
    }
    // Append a copy of the returned tuple to tuplestore.  NOTE: because
    // the tuplestore is certainly in EOF state, its read position will
    // move forward over the added tuple.  This is what we want.
    if (tuplestorestate) {
      tuplestore_puttupleslot(tuplestorestate, outerslot);
    }
    ExecCopySlot(slot, outerslot);
    return slot;
  }
  // Nothing left ...
  return ExecClearTuple(slot);
}

/** ExecInitMaterial */
export function ExecInitMaterial(node: Material, estate: EState, eflags: number): MaterialState {
  let matstate: MaterialState = null;
  let outerPlan: Plan = null;
  // create state structure
  matstate = makeNode(MaterialState, T_MaterialState);
  matstate.plan = node;
  matstate.state = estate;
  matstate.ExecProcNode = ExecMaterial;
  // We must have a tuplestore buffering the subplan output to do backward
  // scan or mark/restore.  We also prefer to materialize the subplan output
  // if we might be called on to rewind and replay it many times. However,
  // if none of these cases apply, we can skip storing the data.
  matstate.eflags = eflags & (EXEC_FLAG_REWIND | EXEC_FLAG_BACKWARD | EXEC_FLAG_MARK);
  // Tuplestore's interpretation of the flag bits is subtly different from
  // the general executor meaning: it doesn't think BACKWARD necessarily
  // means "backwards all the way to start".  If told to support BACKWARD we
  // must include REWIND in the tuplestore eflags, else tuplestore_trim
  // might throw away too much.
  if (eflags & EXEC_FLAG_BACKWARD) {
    matstate.eflags |= EXEC_FLAG_REWIND;
  }
  matstate.eof_underlying = false;
  matstate.tuplestorestate = null;
  // Miscellaneous initialization
  //
  // Materialization nodes don't need ExprContexts because they never call
  // ExecQual or ExecProject.
  // initialize child nodes
  //
  // We shield the child node from the need to support REWIND, BACKWARD, or
  // MARK/RESTORE.
  eflags &= -29;
  outerPlan = node.lefttree;
  matstate.lefttree = ExecInitNode(outerPlan, estate, eflags);
  // Initialize result type and slot. No need to initialize projection info
  // because this node doesn't do projections.
  //
  // material nodes only return tuples from their materialized relation.
  ExecInitResultTupleSlotTL(matstate, TTSOpsMinimalTuple);
  matstate.ps_ProjInfo = null;
  // initialize tuple type.
  ExecCreateScanSlotFromOuterPlan(estate, matstate, TTSOpsMinimalTuple);
  return matstate;
}

/** ExecEndMaterial */
export function ExecEndMaterial(node: MaterialState): void {
  // Release tuplestore resources
  if (node.tuplestorestate !== null) {
    tuplestore_end(node.tuplestorestate);
  }
  node.tuplestorestate = null;
  // shut down the subplan
  ExecEndNode(node.lefttree);
}

/**
 *   ExecMaterialMarkPos
 *
 *   Calls tuplestore to save the current position in the stored file.
 */
export function ExecMaterialMarkPos(node: MaterialState): void {
  // if we haven't materialized yet, just return.
  if (node.tuplestorestate === null) {
    return;
  }
  // copy the active read pointer to the mark.
  tuplestore_copy_read_pointer(node.tuplestorestate, 0, 1);
  // since we may have advanced the mark, try to truncate the tuplestore.
  tuplestore_trim(node.tuplestorestate);
}

/**
 *   ExecMaterialRestrPos
 *
 *   Calls tuplestore to restore the last saved file position.
 */
export function ExecMaterialRestrPos(node: MaterialState): void {
  // if we haven't materialized yet, just return.
  if (node.tuplestorestate === null) {
    return;
  }
  // copy the mark to the active read pointer.
  tuplestore_copy_read_pointer(node.tuplestorestate, 1, 0);
}

/**
 *   ExecReScanMaterial
 *
 *   Rescans the materialized relation.
 */
export function ExecReScanMaterial(node: MaterialState): void {
  const outerPlan: PlanState = node.lefttree;
  ExecClearTuple(node.ps_ResultTupleSlot);
  if (node.eflags !== 0) {
    // If we haven't materialized yet, just return. If outerplan's
    // chgParam is not NULL then it will be re-scanned by ExecProcNode,
    // else no reason to re-scan it at all.
    if (node.tuplestorestate === null) {
      return;
    }
    // If subnode is to be rescanned then we forget previous stored
    // results; we have to re-read the subplan and re-store.  Also, if we
    // told tuplestore it needn't support rescan, we lose and must
    // re-read.  (This last should not happen in common cases; else our
    // caller lied by not passing EXEC_FLAG_REWIND to us.)
    //
    // Otherwise we can just rewind and rescan the stored output. The
    // state of the subnode does not change.
    if (outerPlan.chgParam !== null || (node.eflags & EXEC_FLAG_REWIND) === 0) {
      tuplestore_end(node.tuplestorestate);
      node.tuplestorestate = null;
      if (outerPlan.chgParam === null) {
        ExecReScan(outerPlan);
      }
      node.eof_underlying = false;
    } else {
      tuplestore_rescan(node.tuplestorestate);
    }
  } else {
    // In this case we are just passing on the subquery's output
    // if chgParam of subnode is not null then plan will be re-scanned by
    // first ExecProcNode.
    if (outerPlan.chgParam === null) {
      ExecReScan(outerPlan);
    }
    node.eof_underlying = false;
  }
}

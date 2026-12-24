// nodeBitmapOr.c
//   routines to handle BitmapOr nodes.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeBitmapOr.c
import { ExecReScan } from './execAmi.ts';
import { ExecEndNode, ExecInitNode, MultiExecProcNode } from './execProcnode.ts';
import { UpdateChangedParamSet } from './execUtils.ts';
import { InstrStartNode, InstrStopNode } from './instrument.ts';
import { tbm_create, tbm_free, tbm_union } from '../nodes/tidbitmap.ts';
import { work_mem } from '../utils/init/globals.ts';
import { BitmapOrState } from '../../include/nodes/execnodes.ts';
import { T_BitmapIndexScanState, T_BitmapOrState, T_TIDBitmap } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { Arr, makeNode, newArray } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import type { TIDBitmap } from '../nodes/tidbitmap.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { BitmapIndexScanState, EState, PlanState } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ForEachState } from '../../include/nodes/pg_list.ts';
import type { BitmapOr, Plan } from '../../include/nodes/plannodes.ts';

/** For error reports. */
const $c = 'nodeBitmapOr.c';

// INTERFACE ROUTINES
//   ExecInitBitmapOr  - initialize the BitmapOr node
//   MultiExecBitmapOr  - retrieve the result bitmap from the node
//   ExecEndBitmapOr    - shut down the BitmapOr node
//   ExecReScanBitmapOr  - rescan the BitmapOr node
//
//  NOTES
//   BitmapOr nodes don't make use of their left and right
//   subtrees, rather they maintain a list of subplans,
//   much like Append nodes.  The logic is much simpler than
//   Append, however, since we needn't cope with forward/backward
//   execution.

/**
 *   ExecBitmapOr
 *
 *   stub for pro forma compliance
 */
export function ExecBitmapOr(pstate: PlanState): TupleTableSlot {
  throw elog(21, $c, 48, 'ExecBitmapOr')("BitmapOr node does not support ExecProcNode call convention");
  return null;
}

/**
 *   ExecInitBitmapOr
 *
 *   Begin all of the subscans of the BitmapOr node.
 */
export function ExecInitBitmapOr(node: BitmapOr, estate: EState, eflags: number): BitmapOrState {
  const bitmaporstate: BitmapOrState = makeNode(BitmapOrState, T_BitmapOrState);
  let bitmapplanstates: Arr<PlanState> = null;
  let nplans: number = 0;
  let i: number = 0;
  let l: ListCell = null;
  let initNode: Plan = null;
  // check for unsupported flags
  // Set up empty vector of subplan states
  nplans = list_length(node.bitmapplans);
  bitmapplanstates = newArray(nplans, null);
  // create new BitmapOrState for our BitmapOr node
  bitmaporstate.plan = node;
  bitmaporstate.state = estate;
  bitmaporstate.ExecProcNode = ExecBitmapOr;
  bitmaporstate.bitmapplans = bitmapplanstates;
  bitmaporstate.nplans = nplans;
  // call ExecInitNode on each of the plans to be executed and save the
  // results into the array "bitmapplanstates".
  i = 0;
  for (let l__state = { l: node.bitmapplans, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    initNode = l.ptr_value;
    bitmapplanstates[i] = ExecInitNode(initNode, estate, eflags);
    i++;
  }
  // Miscellaneous initialization
  //
  // BitmapOr plans don't have expression contexts because they never call
  // ExecQual or ExecProject.  They don't need any tuple slots either.
  return bitmaporstate;
}

/** MultiExecBitmapOr */
export function MultiExecBitmapOr(node: BitmapOrState): Node {
  let bitmapplans: Arr<PlanState> = null;
  let nplans: number = 0;
  let i: number = 0;
  let result: TIDBitmap = null;
  // must provide our own instrumentation support
  if (node.instrument) {
    InstrStartNode(node.instrument);
  }
  // get information from the node
  bitmapplans = node.bitmapplans;
  nplans = node.nplans;
  // Scan all the subplans and OR their result bitmaps
  for (i = 0; i < nplans; i++) {
    const subnode: PlanState = bitmapplans[i];
    let subresult: TIDBitmap = null;
    // We can special-case BitmapIndexScan children to avoid an explicit
    // tbm_union step for each child: just pass down the current result
    // bitmap and let the child OR directly into it.
    if ((subnode as any as Node).type === T_BitmapIndexScanState) {
      if (result === null) {
        // first subplan
        // XXX should we use less than work_mem for this?
        result = tbm_create(work_mem * 1024, (node.plan as any as BitmapOr).isshared ? node.state.es_query_dsa : null);
      }
      (subnode as any as BitmapIndexScanState).biss_result = result;
      subresult = MultiExecProcNode(subnode) as any as TIDBitmap;
      if (subresult !== result) {
        throw elog(21, $c, 159, 'MultiExecBitmapOr')("unrecognized result from subplan");
      }
    } else {
      // standard implementation
      subresult = MultiExecProcNode(subnode) as any as TIDBitmap;
      if (subresult === null || (subresult as any as Node).type !== T_TIDBitmap) {
        throw elog(21, $c, 167, 'MultiExecBitmapOr')("unrecognized result from subplan");
      }
      if (result === null) {
        result = subresult; // first subplan
      } else {
        tbm_union(result, subresult);
        tbm_free(subresult);
      }
    }
  }
  // We could return an empty result set here?
  if (result === null) {
    throw elog(21, $c, 181, 'MultiExecBitmapOr')("BitmapOr doesn't support zero inputs");
  }
  // must provide our own instrumentation support
  if (node.instrument) {
    InstrStopNode(node.instrument, 0); // XXX
  }
  return result as any as Node;
}

/**
 *   ExecEndBitmapOr
 *
 *   Shuts down the subscans of the BitmapOr node.
 *
 *   Returns nothing of interest.
 */
export function ExecEndBitmapOr(node: BitmapOrState): void {
  let bitmapplans: Arr<PlanState> = null;
  let nplans: number = 0;
  let i: number = 0;
  // get information from the node
  bitmapplans = node.bitmapplans;
  nplans = node.nplans;
  // shut down each of the subscans (that we've initialized)
  for (i = 0; i < nplans; i++) {
    if (bitmapplans[i]) {
      ExecEndNode(bitmapplans[i]);
    }
  }
}

export function ExecReScanBitmapOr(node: BitmapOrState): void {
  let i: number = 0;
  for (i = 0; i < node.nplans; i++) {
    const subnode: PlanState = node.bitmapplans[i];
    // ExecReScan doesn't know about my subplans, so I have to do
    // changed-parameter signaling myself.
    if (node.chgParam !== null) {
      UpdateChangedParamSet(subnode, node.chgParam);
    }
    // If chgParam of subnode is not null then plan will be re-scanned by
    // first ExecProcNode.
    if (subnode.chgParam === null) {
      ExecReScan(subnode);
    }
  }
}

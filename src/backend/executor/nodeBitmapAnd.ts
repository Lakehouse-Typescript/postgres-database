// nodeBitmapAnd.c
//   routines to handle BitmapAnd nodes.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeBitmapAnd.c
import { ExecReScan } from './execAmi.ts';
import { ExecEndNode, ExecInitNode, MultiExecProcNode } from './execProcnode.ts';
import { UpdateChangedParamSet } from './execUtils.ts';
import { InstrStartNode, InstrStopNode } from './instrument.ts';
import { tbm_free, tbm_intersect, tbm_is_empty } from '../nodes/tidbitmap.ts';
import { BitmapAndState } from '../../include/nodes/execnodes.ts';
import { T_BitmapAndState, T_TIDBitmap } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { Arr, makeNode, newArray } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import type { TIDBitmap } from '../nodes/tidbitmap.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, PlanState } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ForEachState } from '../../include/nodes/pg_list.ts';
import type { BitmapAnd, Plan } from '../../include/nodes/plannodes.ts';

/** For error reports. */
const $c = 'nodeBitmapAnd.c';

// INTERFACE ROUTINES
//   ExecInitBitmapAnd  - initialize the BitmapAnd node
//   MultiExecBitmapAnd  - retrieve the result bitmap from the node
//   ExecEndBitmapAnd  - shut down the BitmapAnd node
//   ExecReScanBitmapAnd - rescan the BitmapAnd node
//
//  NOTES
//   BitmapAnd nodes don't make use of their left and right
//   subtrees, rather they maintain a list of subplans,
//   much like Append nodes.  The logic is much simpler than
//   Append, however, since we needn't cope with forward/backward
//   execution.

/**
 *   ExecBitmapAnd
 *
 *   stub for pro forma compliance
 */
export function ExecBitmapAnd(pstate: PlanState): TupleTableSlot {
  throw elog(21, $c, 47, 'ExecBitmapAnd')("BitmapAnd node does not support ExecProcNode call convention");
  return null;
}

/**
 *   ExecInitBitmapAnd
 *
 *   Begin all of the subscans of the BitmapAnd node.
 */
export function ExecInitBitmapAnd(node: BitmapAnd, estate: EState, eflags: number): BitmapAndState {
  const bitmapandstate: BitmapAndState = makeNode(BitmapAndState, T_BitmapAndState);
  let bitmapplanstates: Arr<PlanState> = null;
  let nplans: number = 0;
  let i: number = 0;
  let l: ListCell = null;
  let initNode: Plan = null;
  // check for unsupported flags
  // Set up empty vector of subplan states
  nplans = list_length(node.bitmapplans);
  bitmapplanstates = newArray(nplans, null);
  // create new BitmapAndState for our BitmapAnd node
  bitmapandstate.plan = node;
  bitmapandstate.state = estate;
  bitmapandstate.ExecProcNode = ExecBitmapAnd;
  bitmapandstate.bitmapplans = bitmapplanstates;
  bitmapandstate.nplans = nplans;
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
  // BitmapAnd plans don't have expression contexts because they never call
  // ExecQual or ExecProject.  They don't need any tuple slots either.
  return bitmapandstate;
}

/** MultiExecBitmapAnd */
export function MultiExecBitmapAnd(node: BitmapAndState): Node {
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
  // Scan all the subplans and AND their result bitmaps
  for (i = 0; i < nplans; i++) {
    const subnode: PlanState = bitmapplans[i];
    let subresult: TIDBitmap = null;
    subresult = MultiExecProcNode(subnode) as any as TIDBitmap;
    if (subresult === null || (subresult as any as Node).type !== T_TIDBitmap) {
      throw elog(21, $c, 141, 'MultiExecBitmapAnd')("unrecognized result from subplan");
    }
    if (result === null) {
      result = subresult; // first subplan
    } else {
      tbm_intersect(result, subresult);
      tbm_free(subresult);
    }
    // If at any stage we have a completely empty bitmap, we can fall out
    // without evaluating the remaining subplans, since ANDing them can no
    // longer change the result.  (Note: the fact that indxpath.c orders
    // the subplans by selectivity should make this case more likely to
    // occur.)
    if (tbm_is_empty(result)) {
      break;
    }
  }
  if (result === null) {
    throw elog(21, $c, 163, 'MultiExecBitmapAnd')("BitmapAnd doesn't support zero inputs");
  }
  // must provide our own instrumentation support
  if (node.instrument) {
    InstrStopNode(node.instrument, 0); // XXX
  }
  return result as any as Node;
}

/**
 *   ExecEndBitmapAnd
 *
 *   Shuts down the subscans of the BitmapAnd node.
 *
 *   Returns nothing of interest.
 */
export function ExecEndBitmapAnd(node: BitmapAndState): void {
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

export function ExecReScanBitmapAnd(node: BitmapAndState): void {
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

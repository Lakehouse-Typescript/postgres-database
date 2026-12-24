// nodeMergeAppend.c
//   routines to handle MergeAppend nodes.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeMergeAppend.c
import { ExecReScan } from './execAmi.ts';
import { ExecFindMatchingSubPlans, ExecInitPartitionExecPruning } from './execPartition.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecInitResultTupleSlotTL, TTSOpsVirtual } from './execTuples.ts';
import { ExecGetCommonSlotOps, UpdateChangedParamSet } from './execUtils.ts';
import { bms_add_range, bms_free, bms_next_member, bms_num_members, bms_overlap } from '../nodes/bitmapset.ts';
import { CurrentMemoryContext } from '../utils/mmgr/mcxt.ts';
import { PrepareSortSupportFromOrderingOp } from '../utils/sort/sortsupport.ts';
import { binaryheap_add_unordered, binaryheap_allocate, binaryheap_build, binaryheap_first, binaryheap_remove_first, binaryheap_replace_first, binaryheap_reset } from '../../common/binaryheap.ts';
import { ExecProcNode } from '../../include/executor/executor.inline.ts';
import { ExecClearTuple, slot_getattr } from '../../include/executor/tuptable.inline.ts';
import { MergeAppendState } from '../../include/nodes/execnodes.ts';
import { T_MergeAppendState } from '../../include/nodes/nodes.ts';
import { list_length, list_nth } from '../../include/nodes/pg_list.inline.ts';
import { SortSupportData } from '../../include/utils/sortsupport.ts';
import { ApplySortComparator } from '../../include/utils/sortsupport.inline.ts';
import { Arr, Datum, allocObjs, makeNode, newArray } from '../../runtime/c.ts';
import { DatumGetInt32, Int32GetDatum } from '../../runtime/datum.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { PartitionPruneState } from '../../include/executor/execPartition.ts';
import type { TupleTableSlot, TupleTableSlotOps } from '../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { EState, PlanState } from '../../include/nodes/execnodes.ts';
import type { MergeAppend, Plan } from '../../include/nodes/plannodes.ts';

export type SlotNumber = number;

// INTERFACE ROUTINES
//   ExecInitMergeAppend    - initialize the MergeAppend node
//   ExecMergeAppend      - retrieve the next tuple from the node
//   ExecEndMergeAppend    - shut down the MergeAppend node
//   ExecReScanMergeAppend  - rescan the MergeAppend node
//
//  NOTES
//   A MergeAppend node contains a list of one or more subplans.
//   These are each expected to deliver tuples that are sorted according
//   to a common sort key.  The MergeAppend node merges these streams
//   to produce output sorted the same way.
//
//   MergeAppend nodes don't make use of their left and right
//   subtrees, rather they maintain a list of subplans so
//   a typical MergeAppend node looks like this in the plan tree:
//
//          ...
//          /
//       MergeAppend---+------+------+--- nil
//       /  \      |     |    |
//       nil  nil     ...    ...    ...
//                subplans

// We have one slot for each item in the heap array.  We use SlotNumber
// to store slot indexes.  This doesn't actually provide any formal
// type-safety, but it makes the code more self-documenting.

/**
 *   ExecInitMergeAppend
 *
 *   Begin all of the subscans of the MergeAppend node.
 */
export function ExecInitMergeAppend(node: MergeAppend, estate: EState, eflags: number): MergeAppendState {
  const mergestate: MergeAppendState = makeNode(MergeAppendState, T_MergeAppendState);
  let mergeplanstates: Arr<PlanState> = null;
  let mergeops: TupleTableSlotOps = null;
  const validsubplans = [null] as Arr<Bitmapset>;
  let nplans: number = 0;
  let i: number = 0;
  let j: number = 0;
  // check for unsupported flags
  // create new MergeAppendState for our node
  mergestate.plan = node;
  mergestate.state = estate;
  mergestate.ExecProcNode = ExecMergeAppend;
  // If run-time partition pruning is enabled, then set that up now
  if (node.part_prune_index >= 0) {
    let prunestate: PartitionPruneState = null;
    // Set up pruning data structure.  This also initializes the set of
    // subplans to initialize (validsubplans) by taking into account the
    // result of performing initial pruning if any.
    prunestate = ExecInitPartitionExecPruning(mergestate, list_length(node.mergeplans), node.part_prune_index, node.apprelids, validsubplans);
    mergestate.ms_prune_state = prunestate;
    nplans = bms_num_members(validsubplans[0]);
    // When no run-time pruning is required and there's at least one
    // subplan, we can fill ms_valid_subplans immediately, preventing
    // later calls to ExecFindMatchingSubPlans.
    if (!prunestate.do_exec_prune && nplans > 0) {
      mergestate.ms_valid_subplans = bms_add_range(null, 0, nplans - 1);
    }
  } else {
    nplans = list_length(node.mergeplans);
    // When run-time partition pruning is not enabled we can just mark all
    // subplans as valid; they must also all be initialized.
    mergestate.ms_valid_subplans = validsubplans[0] = bms_add_range(null, 0, nplans - 1);
    mergestate.ms_prune_state = null;
  }
  mergeplanstates = newArray(nplans, null);
  mergestate.mergeplans = mergeplanstates;
  mergestate.ms_nplans = nplans;
  mergestate.ms_slots = newArray(nplans, null);
  mergestate.ms_heap = binaryheap_allocate(nplans, heap_compare_slots, mergestate);
  // call ExecInitNode on each of the valid plans to be executed and save
  // the results into the mergeplanstates array.
  j = 0;
  i = -1;
  while ((i = bms_next_member(validsubplans[0], i)) >= 0) {
    const initNode: Plan = list_nth(node.mergeplans, i);
    mergeplanstates[j++] = ExecInitNode(initNode, estate, eflags);
  }
  // Initialize MergeAppend's result tuple type and slot.  If the child
  // plans all produce the same fixed slot type, we can use that slot type;
  // otherwise make a virtual slot.  (Note that the result slot itself is
  // used only to return a null tuple at end of execution; real tuples are
  // returned to the caller in the children's own result slots.  What we are
  // doing here is allowing the parent plan node to optimize if the
  // MergeAppend will return only one kind of slot.)
  mergeops = ExecGetCommonSlotOps(mergeplanstates, j);
  if (mergeops !== null) {
    ExecInitResultTupleSlotTL(mergestate, mergeops);
  } else {
    ExecInitResultTupleSlotTL(mergestate, TTSOpsVirtual);
    // show that the output slot type is not fixed
    mergestate.resultopsset = true;
    mergestate.resultopsfixed = false;
  }
  // Miscellaneous initialization
  mergestate.ps_ProjInfo = null;
  // initialize sort-key information
  mergestate.ms_nkeys = node.numCols;
  mergestate.ms_sortkeys = allocObjs(SortSupportData, node.numCols);
  for (i = 0; i < node.numCols; i++) {
    const sortKey: SortSupportData = SortSupportData.at(mergestate.ms_sortkeys, i);
    sortKey.ssup_cxt = CurrentMemoryContext;
    sortKey.ssup_collation = node.collations[i];
    sortKey.ssup_nulls_first = node.nullsFirst[i];
    sortKey.ssup_attno = node.sortColIdx[i];
    // It isn't feasible to perform abbreviated key conversion, since
    // tuples are pulled into mergestate's binary heap as needed.  It
    // would likely be counter-productive to convert tuples into an
    // abbreviated representation as they're pulled up, so opt out of that
    // additional optimization entirely.
    sortKey.abbreviate = false;
    PrepareSortSupportFromOrderingOp(node.sortOperators[i], sortKey);
  }
  // initialize to show we have not run the subplans yet
  mergestate.ms_initialized = false;
  return mergestate;
}

/**
 *    ExecMergeAppend
 *
 *   Handles iteration over multiple subplans.
 */
export function ExecMergeAppend(pstate: PlanState): TupleTableSlot {
  const node: MergeAppendState = pstate as any as MergeAppendState;
  let result: TupleTableSlot = null;
  let i: number = 0;
  CHECK_FOR_INTERRUPTS();
  if (!node.ms_initialized) {
    // Nothing to do if all subplans were pruned
    if (node.ms_nplans === 0) {
      return ExecClearTuple(node.ps_ResultTupleSlot);
    }
    // If we've yet to determine the valid subplans then do so now.  If
    // run-time pruning is disabled then the valid subplans will always be
    // set to all subplans.
    if (node.ms_valid_subplans === null) {
      node.ms_valid_subplans = ExecFindMatchingSubPlans(node.ms_prune_state, false, null);
    }
    // First time through: pull the first tuple from each valid subplan,
    // and set up the heap.
    i = -1;
    while ((i = bms_next_member(node.ms_valid_subplans, i)) >= 0) {
      node.ms_slots[i] = ExecProcNode(node.mergeplans[i]);
      if (!(node.ms_slots[i] === null || (node.ms_slots[i].tts_flags & 2) !== 0)) {
        binaryheap_add_unordered(node.ms_heap, Int32GetDatum(i));
      }
    }
    binaryheap_build(node.ms_heap);
    node.ms_initialized = true;
  } else {
    // Otherwise, pull the next tuple from whichever subplan we returned
    // from last time, and reinsert the subplan index into the heap,
    // because it might now compare differently against the existing
    // elements of the heap.  (We could perhaps simplify the logic a bit
    // by doing this before returning from the prior call, but it's better
    // to not pull tuples until necessary.)
    i = DatumGetInt32(binaryheap_first(node.ms_heap));
    node.ms_slots[i] = ExecProcNode(node.mergeplans[i]);
    if (!(node.ms_slots[i] === null || (node.ms_slots[i].tts_flags & 2) !== 0)) {
      binaryheap_replace_first(node.ms_heap, Int32GetDatum(i));
    } else {
      binaryheap_remove_first(node.ms_heap);
    }
  }
  if (node.ms_heap.bh_size === 0) {
    // All the subplans are exhausted, and so is the heap
    result = ExecClearTuple(node.ps_ResultTupleSlot);
  } else {
    i = DatumGetInt32(binaryheap_first(node.ms_heap));
    result = node.ms_slots[i];
  }
  return result;
}

/** Compare the tuples in the two given slots. */
export function heap_compare_slots(a: Datum, b: Datum, arg: any): number {
  const node: MergeAppendState = arg;
  const slot1: number = DatumGetInt32(a);
  const slot2: number = DatumGetInt32(b);
  const s1: TupleTableSlot = node.ms_slots[slot1];
  const s2: TupleTableSlot = node.ms_slots[slot2];
  let nkey: number = 0;
  for (nkey = 0; nkey < node.ms_nkeys; nkey++) {
    const sortKey: SortSupportData = SortSupportData.at(node.ms_sortkeys, nkey);
    const attno: AttrNumber = sortKey.ssup_attno;
    let datum1: Datum = 0;
    let datum2: Datum = 0;
    const isNull1 = [false];
    const isNull2 = [false];
    let compare: number = 0;
    datum1 = slot_getattr(s1, attno, isNull1);
    datum2 = slot_getattr(s2, attno, isNull2);
    compare = ApplySortComparator(datum1, isNull1[0], datum2, isNull2[0], sortKey);
    if (compare !== 0) {
      compare = compare < 0 ? 1 : -compare;
      return compare;
    }
  }
  return 0;
}

/**
 *   ExecEndMergeAppend
 *
 *   Shuts down the subscans of the MergeAppend node.
 *
 *   Returns nothing of interest.
 */
export function ExecEndMergeAppend(node: MergeAppendState): void {
  let mergeplans: Arr<PlanState> = null;
  let nplans: number = 0;
  let i: number = 0;
  // get information from the node
  mergeplans = node.mergeplans;
  nplans = node.ms_nplans;
  // shut down each of the subscans
  for (i = 0; i < nplans; i++) {
    ExecEndNode(mergeplans[i]);
  }
}

export function ExecReScanMergeAppend(node: MergeAppendState): void {
  let i: number = 0;
  // If any PARAM_EXEC Params used in pruning expressions have changed, then
  // we'd better unset the valid subplans so that they are reselected for
  // the new parameter values.
  if (node.ms_prune_state !== null && bms_overlap(node.chgParam, node.ms_prune_state.execparamids)) {
    bms_free(node.ms_valid_subplans);
    node.ms_valid_subplans = null;
  }
  for (i = 0; i < node.ms_nplans; i++) {
    const subnode: PlanState = node.mergeplans[i];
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
  binaryheap_reset(node.ms_heap);
  node.ms_initialized = false;
}

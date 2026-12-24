// nodeAppend.c
//   routines to handle append nodes.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeAppend.c
import { ExecReScan } from './execAmi.ts';
import { ExecAsyncConfigureWait, ExecAsyncNotify, ExecAsyncRequest } from './execAsync.ts';
import { ExecFindMatchingSubPlans, ExecInitPartitionExecPruning } from './execPartition.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecInitResultTupleSlotTL, TTSOpsVirtual } from './execTuples.ts';
import { ExecGetCommonSlotOps, UpdateChangedParamSet } from './execUtils.ts';
import { bms_add_member, bms_add_range, bms_del_members, bms_free, bms_intersect, bms_is_member, bms_next_member, bms_num_members, bms_overlap, bms_prev_member } from '../nodes/bitmapset.ts';
import { ResetLatch } from '../storage/ipc/latch.ts';
import { shm_toc_allocate, shm_toc_insert, shm_toc_lookup } from '../storage/ipc/shm_toc.ts';
import { AddWaitEventToSet, CreateWaitEventSet, FreeWaitEventSet, GetNumRegisteredWaitEvents, WaitEventSetWait } from '../storage/ipc/waiteventset.ts';
import { LWLockAcquire, LWLockInitialize, LWLockRelease } from '../storage/lmgr/lwlock.ts';
import { MyLatch } from '../utils/init/globals.ts';
import { add_size } from '../utils/mmgr/mcxt.ts';
import { CurrentResourceOwner } from '../utils/resowner/resowner.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { ExecProcNode } from '../../include/executor/executor.inline.ts';
import { ExecClearTuple } from '../../include/executor/tuptable.inline.ts';
import { AppendState, AsyncRequest } from '../../include/nodes/execnodes.ts';
import { T_AppendState } from '../../include/nodes/nodes.ts';
import { list_length, list_nth } from '../../include/nodes/pg_list.inline.ts';
import { PGINVALID_SOCKET } from '../../include/port.ts';
import { LWLock, LWTRANCHE_PARALLEL_APPEND, LW_EXCLUSIVE } from '../../include/storage/lwlock.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_SOCKET_READABLE, WaitEvent } from '../../include/storage/waiteventset.ts';
import { WAIT_EVENT_APPEND_READY } from '../../include/utils/wait_event_types.ts';
import { Arr, Mem, Ptr, alignDown, allocArray, allocator, arrIn, asView, bare, fillAs, firstOf, makeNode, memset, newArray, reserve, reserved, setArr } from '../../runtime/c.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { ParallelContext, ParallelWorkerContext } from '../../include/access/parallel.ts';
import type { PartitionPruneState } from '../../include/executor/execPartition.ts';
import type { TupleTableSlot, TupleTableSlotOps } from '../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { EState, PlanState } from '../../include/nodes/execnodes.ts';
import type { Append, Plan } from '../../include/nodes/plannodes.ts';

export const INVALID_SUBPLAN_INDEX = -1;
export const EVENT_BUFFER_SIZE = 16;

/** Shared state for parallel-aware Append. */
export class ParallelAppendState extends bare(LWLock) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** next plan to choose by any worker */
  get pa_next_plan(): number { return this.$m.getI32(this.$o + 16); }
  set pa_next_plan(v: number) { this.$m.setI32(this.$o + 16, v); }
  pa_finished$at(i: number): boolean { return this.$m.getBool(this.$o + 20 + i); }
  pa_finished$put(i: number, v: boolean): boolean { this.$m.setBool(this.$o + 20 + i, v); return v; }
  get pa_finished(): Arr<boolean> { return arrIn(this.$m, this.$o + 20, "bool", -1) as any; }
  set pa_finished(v: Arr<boolean>) { setArr(this.pa_finished, v, -1); }
  static of(p: any): ParallelAppendState { return p === null || p.constructor === ParallelAppendState ? p : p.$m !== undefined ? new ParallelAppendState(p.$m, p.$o) : asView(ParallelAppendState, p); }
  static at(p: Ptr, i: number): ParallelAppendState { return new ParallelAppendState(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): ParallelAppendState { return new ParallelAppendState(p.$m, p.$o + n); }
  static alloc(n: number = 20): ParallelAppendState { const o = reserve(n); return new ParallelAppendState(reserved, o); }
  static palloc(n: number = 20): ParallelAppendState { const o = allocator.take(allocator.current(), n); return new ParallelAppendState(reserved, o); }
  static $size = 20;
}

// INTERFACE ROUTINES
//   ExecInitAppend  - initialize the append node
//   ExecAppend    - retrieve the next tuple from the node
//   ExecEndAppend  - shut down the append node
//   ExecReScanAppend - rescan the append node
//
//  NOTES
//   Each append node contains a list of one or more subplans which
//   must be iteratively processed (forwards or backwards).
//   Tuples are retrieved by executing the 'whichplan'th subplan
//   until the subplan stops returning tuples, at which point that
//   plan is shut down and the next started up.
//
//   Append nodes don't make use of their left and right
//   subtrees, rather they maintain a list of subplans so
//   a typical append node looks like this in the plan tree:
//
//          ...
//          /
//       Append -------+------+------+--- nil
//       /  \      |     |    |
//       nil  nil     ...    ...    ...
//                subplans
//
//   Append nodes are currently used for unions, and to support
//   inheritance queries, where several relations need to be scanned.
//   For example, in our standard person/student/employee/student-emp
//   example, where student and employee inherit from person
//   and student-emp inherits from student and employee, the
//   query:
//
//       select name from person
//
//   generates the plan:
//
//         |
//       Append -------+-------+--------+--------+
//       /  \      |      |       |    |
//       nil  nil     Scan   Scan    Scan     Scan
//               |      |       |    |
//             person employee student student-emp

// Shared state for parallel-aware Append.

// mutual exclusion to choose next subplan

// next plan to choose by any worker

// pa_finished[i] should be true if no more workers should select subplan
// i.  for a non-partial plan, this should be set to true as soon as a
// worker selects the plan; for a partial plan, it remains false until
// some worker executes the plan to completion.

/**
 *   ExecInitAppend
 *
 *   Begin all of the subscans of the append node.
 *
 *    (This is potentially wasteful, since the entire result of the
 *   append node may not be scanned, but this way all of the
 *   structures get allocated in the executor's top level memory
 *   block instead of that of the call to ExecAppend.)
 */
export function ExecInitAppend(node: Append, estate: EState, eflags: number): AppendState {
  const appendstate: AppendState = makeNode(AppendState, T_AppendState);
  let appendplanstates: Arr<PlanState> = null;
  let appendops: TupleTableSlotOps = null;
  const validsubplans = [null] as Arr<Bitmapset>;
  let asyncplans: Bitmapset = null;
  let nplans: number = 0;
  let nasyncplans: number = 0;
  let firstvalid: number = 0;
  let i: number = 0;
  let j: number = 0;
  // check for unsupported flags
  // create new AppendState for our append node
  appendstate.plan = node;
  appendstate.state = estate;
  appendstate.ExecProcNode = ExecAppend;
  // Let choose_next_subplan_* function handle setting the first subplan
  appendstate.as_whichplan = INVALID_SUBPLAN_INDEX;
  appendstate.as_syncdone = false;
  appendstate.as_begun = false;
  // If run-time partition pruning is enabled, then set that up now
  if (node.part_prune_index >= 0) {
    let prunestate: PartitionPruneState = null;
    // Set up pruning data structure.  This also initializes the set of
    // subplans to initialize (validsubplans) by taking into account the
    // result of performing initial pruning if any.
    prunestate = ExecInitPartitionExecPruning(appendstate, list_length(node.appendplans), node.part_prune_index, node.apprelids, validsubplans);
    appendstate.as_prune_state = prunestate;
    nplans = bms_num_members(validsubplans[0]);
    // When no run-time pruning is required and there's at least one
    // subplan, we can fill as_valid_subplans immediately, preventing
    // later calls to ExecFindMatchingSubPlans.
    if (!prunestate.do_exec_prune && nplans > 0) {
      appendstate.as_valid_subplans = bms_add_range(null, 0, nplans - 1);
      appendstate.as_valid_subplans_identified = true;
    }
  } else {
    nplans = list_length(node.appendplans);
    // When run-time partition pruning is not enabled we can just mark all
    // subplans as valid; they must also all be initialized.
    appendstate.as_valid_subplans = validsubplans[0] = bms_add_range(null, 0, nplans - 1);
    appendstate.as_valid_subplans_identified = true;
    appendstate.as_prune_state = null;
  }
  appendplanstates = newArray(nplans, null);
  // call ExecInitNode on each of the valid plans to be executed and save
  // the results into the appendplanstates array.
  //
  // While at it, find out the first valid partial plan.
  j = 0;
  asyncplans = null;
  nasyncplans = 0;
  firstvalid = nplans;
  i = -1;
  while ((i = bms_next_member(validsubplans[0], i)) >= 0) {
    const initNode: Plan = list_nth(node.appendplans, i);
    // Record async subplans.  When executing EvalPlanQual, we treat them
    // as sync ones; don't do this when initializing an EvalPlanQual plan
    // tree.
    if (initNode.async_capable && estate.es_epq_active === null) {
      asyncplans = bms_add_member(asyncplans, j);
      nasyncplans++;
    }
    // Record the lowest appendplans index which is a valid partial plan.
    if (i >= node.first_partial_plan && j < firstvalid) {
      firstvalid = j;
    }
    appendplanstates[j++] = ExecInitNode(initNode, estate, eflags);
  }
  appendstate.as_first_partial_plan = firstvalid;
  appendstate.appendplans = appendplanstates;
  appendstate.as_nplans = nplans;
  // Initialize Append's result tuple type and slot.  If the child plans all
  // produce the same fixed slot type, we can use that slot type; otherwise
  // make a virtual slot.  (Note that the result slot itself is used only to
  // return a null tuple at end of execution; real tuples are returned to
  // the caller in the children's own result slots.  What we are doing here
  // is allowing the parent plan node to optimize if the Append will return
  // only one kind of slot.)
  appendops = ExecGetCommonSlotOps(appendplanstates, j);
  if (appendops !== null) {
    ExecInitResultTupleSlotTL(appendstate, appendops);
  } else {
    ExecInitResultTupleSlotTL(appendstate, TTSOpsVirtual);
    // show that the output slot type is not fixed
    appendstate.resultopsset = true;
    appendstate.resultopsfixed = false;
  }
  // Initialize async state
  appendstate.as_asyncplans = asyncplans;
  appendstate.as_nasyncplans = nasyncplans;
  appendstate.as_asyncrequests = null;
  appendstate.as_asyncresults = null;
  appendstate.as_nasyncresults = 0;
  appendstate.as_nasyncremain = 0;
  appendstate.as_needrequest = null;
  appendstate.as_eventset = null;
  appendstate.as_valid_asyncplans = null;
  if (nasyncplans > 0) {
    appendstate.as_asyncrequests = newArray(nplans, null);
    i = -1;
    while ((i = bms_next_member(asyncplans, i)) >= 0) {
      let areq: AsyncRequest = null;
      areq = new AsyncRequest();
      areq.requestor = appendstate;
      areq.requestee = appendplanstates[i];
      areq.request_index = i;
      areq.callback_pending = false;
      areq.request_complete = false;
      areq.result = null;
      appendstate.as_asyncrequests[i] = areq;
    }
    appendstate.as_asyncresults = newArray(nasyncplans, null);
    if (appendstate.as_valid_subplans_identified) {
      classify_matching_subplans(appendstate);
    }
  }
  // Miscellaneous initialization
  appendstate.ps_ProjInfo = null;
  // For parallel query, this will be overridden later.
  appendstate.choose_next_subplan = choose_next_subplan_locally;
  return appendstate;
}

/**
 *    ExecAppend
 *
 *   Handles iteration over multiple subplans.
 */
export function ExecAppend(pstate: PlanState): TupleTableSlot {
  const node: AppendState = pstate as any as AppendState;
  const result = [null] as Arr<TupleTableSlot>;
  // If this is the first call after Init or ReScan, we need to do the
  // initialization work.
  if (!node.as_begun) {
    // Nothing to do if there are no subplans
    if (node.as_nplans === 0) {
      return ExecClearTuple(node.ps_ResultTupleSlot);
    }
    // If there are any async subplans, begin executing them.
    if (node.as_nasyncplans > 0) {
      ExecAppendAsyncBegin(node);
    }
    // If no sync subplan has been chosen, we must choose one before
    // proceeding.
    if (!node.choose_next_subplan(node) && node.as_nasyncremain === 0) {
      return ExecClearTuple(node.ps_ResultTupleSlot);
    }
    // And we're initialized.
    node.as_begun = true;
  }
  for (;;) {
    let subnode: PlanState = null;
    CHECK_FOR_INTERRUPTS();
    // try to get a tuple from an async subplan if any
    if (node.as_syncdone || node.as_needrequest !== null) {
      if (ExecAppendAsyncGetNext(node, result)) {
        return result[0];
      }
    }
    // figure out which sync subplan we are currently processing
    subnode = node.appendplans[node.as_whichplan];
    // get a tuple from the subplan
    result[0] = ExecProcNode(subnode);
    if (!(result[0] === null || (result[0].tts_flags & 2) !== 0)) {
      // If the subplan gave us something then return it as-is. We do
      // NOT make use of the result slot that was set up in
      // ExecInitAppend; there's no need for it.
      return result[0];
    }
    // wait or poll for async events if any. We do this before checking
    // for the end of iteration, because it might drain the remaining
    // async subplans.
    if (node.as_nasyncremain > 0) {
      ExecAppendAsyncEventWait(node);
    }
    // choose new sync subplan; if no sync/async subplans, we're done
    if (!node.choose_next_subplan(node) && node.as_nasyncremain === 0) {
      return ExecClearTuple(node.ps_ResultTupleSlot);
    }
  }
}

/**
 *   ExecEndAppend
 *
 *   Shuts down the subscans of the append node.
 *
 *   Returns nothing of interest.
 */
export function ExecEndAppend(node: AppendState): void {
  let appendplans: Arr<PlanState> = null;
  let nplans: number = 0;
  let i: number = 0;
  // get information from the node
  appendplans = node.appendplans;
  nplans = node.as_nplans;
  // shut down each of the subscans
  for (i = 0; i < nplans; i++) {
    ExecEndNode(appendplans[i]);
  }
}

export function ExecReScanAppend(node: AppendState): void {
  const nasyncplans: number = node.as_nasyncplans;
  let i: number = 0;
  // If there are any async subplans, reset async requests made for them.
  if (nasyncplans > 0) {
    ExecAppendAsyncReset(node);
  }
  // If any PARAM_EXEC Params used in pruning expressions have changed, then
  // we'd better unset the valid subplans so that they are reselected for
  // the new parameter values.
  if (node.as_prune_state !== null && bms_overlap(node.chgParam, node.as_prune_state.execparamids)) {
    node.as_valid_subplans_identified = false;
    bms_free(node.as_valid_subplans);
    node.as_valid_subplans = null;
    bms_free(node.as_valid_asyncplans);
    node.as_valid_asyncplans = null;
  }
  for (i = 0; i < node.as_nplans; i++) {
    const subnode: PlanState = node.appendplans[i];
    // ExecReScan doesn't know about my subplans, so I have to do
    // changed-parameter signaling myself.
    if (node.chgParam !== null) {
      UpdateChangedParamSet(subnode, node.chgParam);
    }
    // If chgParam of subnode is not null then plan will be re-scanned by
    // first ExecProcNode or by first ExecAsyncRequest.
    if (subnode.chgParam === null) {
      ExecReScan(subnode);
    }
  }
  // Let choose_next_subplan_* function handle setting the first subplan
  node.as_whichplan = INVALID_SUBPLAN_INDEX;
  node.as_syncdone = false;
  node.as_begun = false;
}

// Parallel Append Support

/**
 *   ExecAppendEstimate
 *
 *   Compute the amount of space we'll need in the parallel
 *   query DSM, and inform pcxt->estimator about our needs.
 */
export function ExecAppendEstimate(node: AppendState, pcxt: ParallelContext): void {
  node.pstate_len = add_size(20 /* pa_finished */, 1 * node.as_nplans);
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(node.pstate_len + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
}

/**
 *   ExecAppendInitializeDSM
 *
 *   Set up shared state for Parallel Append.
 */
export function ExecAppendInitializeDSM(node: AppendState, pcxt: ParallelContext): void {
  let pstate: ParallelAppendState = null;
  pstate = ParallelAppendState.of(shm_toc_allocate(pcxt.toc, node.pstate_len));
  memset(pstate, 0, node.pstate_len);
  LWLockInitialize(pstate, LWTRANCHE_PARALLEL_APPEND);
  shm_toc_insert(pcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id)), pstate);
  node.as_pstate = pstate;
  node.choose_next_subplan = choose_next_subplan_for_leader;
}

/**
 *   ExecAppendReInitializeDSM
 *
 *   Reset shared state before beginning a fresh scan.
 */
export function ExecAppendReInitializeDSM(node: AppendState, pcxt: ParallelContext): void {
  const pstate: ParallelAppendState = node.as_pstate;
  pstate.pa_next_plan = 0;
  fillAs(pstate.pa_finished, "bool", 0, 1 * node.as_nplans);
}

/**
 *   ExecAppendInitializeWorker
 *
 *   Copy relevant information from TOC into planstate, and initialize
 *   whatever is required to choose and execute the optimal subplan.
 */
export function ExecAppendInitializeWorker(node: AppendState, pwcxt: ParallelWorkerContext): void {
  node.as_pstate = ParallelAppendState.of(shm_toc_lookup(pwcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id)), false));
  node.choose_next_subplan = choose_next_subplan_for_worker;
}

/**
 *   choose_next_subplan_locally
 *
 *   Choose next sync subplan for a non-parallel-aware Append,
 *   returning false if there are no more.
 */
export function choose_next_subplan_locally(node: AppendState): boolean {
  let whichplan: number = node.as_whichplan;
  let nextplan: number = 0;
  // We should never be called when there are no subplans
  // Nothing to do if syncdone
  if (node.as_syncdone) {
    return false;
  }
  // If first call then have the bms member function choose the first valid
  // sync subplan by initializing whichplan to -1.  If there happen to be no
  // valid sync subplans then the bms member function will handle that by
  // returning a negative number which will allow us to exit returning a
  // false value.
  if (whichplan === INVALID_SUBPLAN_INDEX) {
    if (node.as_nasyncplans > 0) {
      // We'd have filled as_valid_subplans already
    } else if (!node.as_valid_subplans_identified) {
      node.as_valid_subplans = ExecFindMatchingSubPlans(node.as_prune_state, false, null);
      node.as_valid_subplans_identified = true;
    }
    whichplan = -1;
  }
  // Ensure whichplan is within the expected range
  if ((node.state.es_direction | 0) === ForwardScanDirection) {
    nextplan = bms_next_member(node.as_valid_subplans, whichplan);
  } else {
    nextplan = bms_prev_member(node.as_valid_subplans, whichplan);
  }
  if (nextplan < 0) {
    // Set as_syncdone if in async mode
    if (node.as_nasyncplans > 0) {
      node.as_syncdone = true;
    }
    return false;
  }
  node.as_whichplan = nextplan;
  return true;
}

/**
 *   choose_next_subplan_for_leader
 *
 *      Try to pick a plan which doesn't commit us to doing much
 *      work locally, so that as much work as possible is done in
 *      the workers.  Cheapest subplans are at the end.
 */
export function choose_next_subplan_for_leader(node: AppendState): boolean {
  const pstate: ParallelAppendState = node.as_pstate;
  // Backward scan is not supported by parallel-aware plans
  // We should never be called when there are no subplans
  LWLockAcquire(pstate, LW_EXCLUSIVE);
  if (node.as_whichplan !== INVALID_SUBPLAN_INDEX) {
    // Mark just-completed subplan as finished.
    node.as_pstate.pa_finished$put(node.as_whichplan, true);
  } else {
    // Start with last subplan.
    node.as_whichplan = node.as_nplans - 1;
    // If we've yet to determine the valid subplans then do so now.  If
    // run-time pruning is disabled then the valid subplans will always be
    // set to all subplans.
    if (!node.as_valid_subplans_identified) {
      node.as_valid_subplans = ExecFindMatchingSubPlans(node.as_prune_state, false, null);
      node.as_valid_subplans_identified = true;
      // Mark each invalid plan as finished to allow the loop below to
      // select the first valid subplan.
      mark_invalid_subplans_as_finished(node);
    }
  }
  // Loop until we find a subplan to execute.
  while (pstate.pa_finished$at(node.as_whichplan)) {
    if (node.as_whichplan === 0) {
      pstate.pa_next_plan = INVALID_SUBPLAN_INDEX;
      node.as_whichplan = INVALID_SUBPLAN_INDEX;
      LWLockRelease(pstate);
      return false;
    }
    // We needn't pay attention to as_valid_subplans here as all invalid
    // plans have been marked as finished.
    node.as_whichplan--;
  }
  // If non-partial, immediately mark as finished.
  if (node.as_whichplan < node.as_first_partial_plan) {
    node.as_pstate.pa_finished$put(node.as_whichplan, true);
  }
  LWLockRelease(pstate);
  return true;
}

/**
 *   choose_next_subplan_for_worker
 *
 *   Choose next subplan for a parallel-aware Append, returning
 *   false if there are no more.
 *
 *   We start from the first plan and advance through the list;
 *   when we get back to the end, we loop back to the first
 *   partial plan.  This assigns the non-partial plans first in
 *   order of descending cost and then spreads out the workers
 *   as evenly as possible across the remaining partial plans.
 */
export function choose_next_subplan_for_worker(node: AppendState): boolean {
  const pstate: ParallelAppendState = node.as_pstate;
  // Backward scan is not supported by parallel-aware plans
  // We should never be called when there are no subplans
  LWLockAcquire(pstate, LW_EXCLUSIVE);
  // Mark just-completed subplan as finished.
  if (node.as_whichplan !== INVALID_SUBPLAN_INDEX) {
    node.as_pstate.pa_finished$put(node.as_whichplan, true);
  // If we've yet to determine the valid subplans then do so now.  If
  // run-time pruning is disabled then the valid subplans will always be set
  // to all subplans.
  } else if (!node.as_valid_subplans_identified) {
    node.as_valid_subplans = ExecFindMatchingSubPlans(node.as_prune_state, false, null);
    node.as_valid_subplans_identified = true;
    mark_invalid_subplans_as_finished(node);
  }
  // If all the plans are already done, we have nothing to do
  if (pstate.pa_next_plan === INVALID_SUBPLAN_INDEX) {
    LWLockRelease(pstate);
    return false;
  }
  // Save the plan from which we are starting the search.
  node.as_whichplan = pstate.pa_next_plan;
  // Loop until we find a valid subplan to execute.
  while (pstate.pa_finished$at(pstate.pa_next_plan)) {
    let nextplan: number = 0;
    nextplan = bms_next_member(node.as_valid_subplans, pstate.pa_next_plan);
    if (nextplan >= 0) {
      // Advance to the next valid plan.
      pstate.pa_next_plan = nextplan;
    } else if (node.as_whichplan > node.as_first_partial_plan) {
      // Try looping back to the first valid partial plan, if there is
      // one.  If there isn't, arrange to bail out below.
      nextplan = bms_next_member(node.as_valid_subplans, node.as_first_partial_plan - 1);
      pstate.pa_next_plan = nextplan < 0 ? node.as_whichplan : nextplan;
    } else {
      // At last plan, and either there are no partial plans or we've
      // tried them all.  Arrange to bail out.
      pstate.pa_next_plan = node.as_whichplan;
    }
    if (pstate.pa_next_plan === node.as_whichplan) {
      // We've tried everything!
      pstate.pa_next_plan = INVALID_SUBPLAN_INDEX;
      LWLockRelease(pstate);
      return false;
    }
  }
  // Pick the plan we found, and advance pa_next_plan one more time.
  node.as_whichplan = pstate.pa_next_plan;
  pstate.pa_next_plan = bms_next_member(node.as_valid_subplans, pstate.pa_next_plan);
  // If there are no more valid plans then try setting the next plan to the
  // first valid partial plan.
  if (pstate.pa_next_plan < 0) {
    const nextplan: number = bms_next_member(node.as_valid_subplans, node.as_first_partial_plan - 1);
    if (nextplan >= 0) {
      pstate.pa_next_plan = nextplan;
    } else {
      // There are no valid partial plans, and we already chose the last
      // non-partial plan; so flag that there's nothing more for our
      // fellow workers to do.
      pstate.pa_next_plan = INVALID_SUBPLAN_INDEX;
    }
  }
  // If non-partial, immediately mark as finished.
  if (node.as_whichplan < node.as_first_partial_plan) {
    node.as_pstate.pa_finished$put(node.as_whichplan, true);
  }
  LWLockRelease(pstate);
  return true;
}

/**
 * mark_invalid_subplans_as_finished
 *   Marks the ParallelAppendState's pa_finished as true for each invalid
 *   subplan.
 *
 * This function should only be called for parallel Append with run-time
 * pruning enabled.
 */
export function mark_invalid_subplans_as_finished(node: AppendState): void {
  let i: number = 0;
  // Only valid to call this while in parallel Append mode
  // Shouldn't have been called when run-time pruning is not enabled
  // Nothing to do if all plans are valid
  if (bms_num_members(node.as_valid_subplans) === node.as_nplans) {
    return;
  }
  // Mark all non-valid plans as finished
  for (i = 0; i < node.as_nplans; i++) {
    if (!bms_is_member(i, node.as_valid_subplans)) {
      node.as_pstate.pa_finished$put(i, true);
    }
  }
}

// Asynchronous Append Support

/**
 *   ExecAppendAsyncBegin
 *
 *   Begin executing designed async-capable subplans.
 */
export function ExecAppendAsyncBegin(node: AppendState): void {
  let i: number = 0;
  // Backward scan is not supported by async-aware Appends.
  // We should never be called when there are no subplans
  // We should never be called when there are no async subplans.
  // If we've yet to determine the valid subplans then do so now.
  if (!node.as_valid_subplans_identified) {
    node.as_valid_subplans = ExecFindMatchingSubPlans(node.as_prune_state, false, null);
    node.as_valid_subplans_identified = true;
    classify_matching_subplans(node);
  }
  // Initialize state variables.
  node.as_syncdone = node.as_valid_subplans === null;
  node.as_nasyncremain = bms_num_members(node.as_valid_asyncplans);
  // Nothing to do if there are no valid async subplans.
  if (node.as_nasyncremain === 0) {
    return;
  }
  // Make a request for each of the valid async subplans.
  i = -1;
  while ((i = bms_next_member(node.as_valid_asyncplans, i)) >= 0) {
    const areq: AsyncRequest = node.as_asyncrequests[i];
    // Do the actual work.
    ExecAsyncRequest(areq);
  }
}

/**
 *   ExecAppendAsyncGetNext
 *
 *   Get the next tuple from any of the asynchronous subplans.
 */
export function ExecAppendAsyncGetNext(node: AppendState, result: Arr<TupleTableSlot>): boolean {
  result[0] = null;
  // We should never be called when there are no valid async subplans.
  // Request a tuple asynchronously.
  if (ExecAppendAsyncRequest(node, result)) {
    return true;
  }
  while (node.as_nasyncremain > 0) {
    CHECK_FOR_INTERRUPTS();
    // Wait or poll for async events.
    ExecAppendAsyncEventWait(node);
    // Request a tuple asynchronously.
    if (ExecAppendAsyncRequest(node, result)) {
      return true;
    }
    // Break from loop if there's any sync subplan that isn't complete.
    if (!node.as_syncdone) {
      break;
    }
  }
  // If all sync subplans are complete, we're totally done scanning the
  // given node.  Otherwise, we're done with the asynchronous stuff but must
  // continue scanning the sync subplans.
  if (node.as_syncdone) {
    result[0] = ExecClearTuple(node.ps_ResultTupleSlot);
    return true;
  }
  return false;
}

/**
 *   ExecAppendAsyncRequest
 *
 *   Request a tuple asynchronously.
 */
export function ExecAppendAsyncRequest(node: AppendState, result: Arr<TupleTableSlot>): boolean {
  let needrequest: Bitmapset = null;
  let i: number = 0;
  // Nothing to do if there are no async subplans needing a new request.
  if (node.as_needrequest === null) {
    return false;
  }
  // If there are any asynchronously-generated results that have not yet
  // been returned, we have nothing to do; just return one of them.
  if (node.as_nasyncresults > 0) {
    --node.as_nasyncresults;
    result[0] = node.as_asyncresults[node.as_nasyncresults];
    return true;
  }
  // Make a new request for each of the async subplans that need it.
  needrequest = node.as_needrequest;
  node.as_needrequest = null;
  i = -1;
  while ((i = bms_next_member(needrequest, i)) >= 0) {
    const areq: AsyncRequest = node.as_asyncrequests[i];
    // Do the actual work.
    ExecAsyncRequest(areq);
  }
  bms_free(needrequest);
  // Return one of the asynchronously-generated results if any.
  if (node.as_nasyncresults > 0) {
    --node.as_nasyncresults;
    result[0] = node.as_asyncresults[node.as_nasyncresults];
    return true;
  }
  return false;
}

/**
 *   ExecAppendAsyncEventWait
 *
 *   Wait or poll for file descriptor events and fire callbacks.
 */
export function ExecAppendAsyncEventWait(node: AppendState): void {
  let nevents: number = node.as_nasyncplans + 2;
  const timeout: number = node.as_syncdone ? -1 : 0;
  let noccurred: number = 0;
  let i: number = 0;
  // We should never be called when there are no valid async subplans.
  node.as_eventset = CreateWaitEventSet(CurrentResourceOwner, nevents);
  AddWaitEventToSet(node.as_eventset, WL_EXIT_ON_PM_DEATH, PGINVALID_SOCKET, null, null);
  // Give each waiting subplan a chance to add an event.
  i = -1;
  while ((i = bms_next_member(node.as_asyncplans, i)) >= 0) {
    const areq: AsyncRequest = node.as_asyncrequests[i];
    if (areq.callback_pending) {
      ExecAsyncConfigureWait(areq);
    }
  }
  // No need for further processing if none of the subplans configured any
  // events.
  if (GetNumRegisteredWaitEvents(node.as_eventset) === 1) {
    FreeWaitEventSet(node.as_eventset);
    node.as_eventset = null;
    return;
  }
  // Add the process latch to the set, so that we wake up to process the
  // standard interrupts with CHECK_FOR_INTERRUPTS().
  //
  // NOTE: For historical reasons, it's important that this is added to the
  // WaitEventSet after the ExecAsyncConfigureWait() calls.  Namely,
  // postgres_fdw calls "GetNumRegisteredWaitEvents(set) == 1" to check if
  // any other events are in the set.  That's a poor design, it's
  // questionable for postgres_fdw to be doing that in the first place, but
  // we cannot change it now.  The pattern has possibly been copied to other
  // extensions too.
  AddWaitEventToSet(node.as_eventset, WL_LATCH_SET, PGINVALID_SOCKET, MyLatch, null);
  // Return at most EVENT_BUFFER_SIZE events in one call.
  if (nevents > EVENT_BUFFER_SIZE) {
    nevents = EVENT_BUFFER_SIZE;
  }
  const occurred_event = allocArray(WaitEvent, 16);
  // If the timeout is -1, wait until at least one event occurs.  If the
  // timeout is 0, poll for events, but do not wait at all.
  noccurred = WaitEventSetWait(node.as_eventset, timeout, firstOf(occurred_event), nevents, WAIT_EVENT_APPEND_READY);
  FreeWaitEventSet(node.as_eventset);
  node.as_eventset = null;
  if (noccurred === 0) {
    return;
  }
  // Deliver notifications.
  for (i = 0; i < noccurred; i++) {
    const w: WaitEvent = occurred_event[i];
    // Each waiting subplan should have registered its wait event with
    // user_data pointing back to its AsyncRequest.
    if ((w.events & WL_SOCKET_READABLE) !== 0) {
      const areq: AsyncRequest = w.user_data;
      if (areq.callback_pending) {
        // Mark it as no longer needing a callback.  We must do this
        // before dispatching the callback in case the callback resets
        // the flag.
        areq.callback_pending = false;
        // Do the actual work.
        ExecAsyncNotify(areq);
      }
    }
    // Handle standard interrupts
    if ((w.events & WL_LATCH_SET) !== 0) {
      ResetLatch(MyLatch);
      CHECK_FOR_INTERRUPTS();
    }
  }
}

/**
 *   ExecAppendAsyncReset
 *
 *   Reset asynchronous requests made for async-capable subplans.
 */
export function ExecAppendAsyncReset(node: AppendState): void {
  let i: number = 0;
  // We should never be called when there are no async subplans.
  // Drain pending async requests if any.  We force the as_syncdone flag to
  // be true so that ExecAppendAsyncEventWait() waits until at least one
  // event occurs.
  node.as_syncdone = true;
  for (;;) {
    let found: boolean = false;
    // When called from ExecAppendAsyncEventWait(), postgres_fdw (and
    // possibly other FDWs) will skip configuration of events for pending
    // requests in some cases if as_needrequest isn't empty.  To avoid
    // that, discard results we already have.  Note that we need to do
    // this on every iteration, as the call to that function may produce
    // new results.
    node.as_nasyncresults = 0;
    bms_free(node.as_needrequest);
    node.as_needrequest = null;
    i = -1;
    while ((i = bms_next_member(node.as_asyncplans, i)) >= 0) {
      const areq: AsyncRequest = node.as_asyncrequests[i];
      if (areq.callback_pending) {
        found = true;
        break;
      }
    }
    if (!found) {
      break;
    }
    CHECK_FOR_INTERRUPTS();
    // Wait for async events.
    ExecAppendAsyncEventWait(node);
  }
  // Reset async requests.
  i = -1;
  while ((i = bms_next_member(node.as_asyncplans, i)) >= 0) {
    const areq: AsyncRequest = node.as_asyncrequests[i];
    areq.request_complete = false;
    areq.result = null;
  }
  // Reset state variables.
  node.as_nasyncremain = 0;
}

/**
 *   ExecAsyncAppendResponse
 *
 *   Receive a response from an asynchronous request we made.
 */
export function ExecAsyncAppendResponse(areq: AsyncRequest): void {
  const node: AppendState = areq.requestor as any as AppendState;
  const slot: TupleTableSlot = areq.result;
  // The result should be a TupleTableSlot or NULL.
  // Nothing to do if the request is pending.
  if (!areq.request_complete) {
    // The request would have been pending for a callback.
    return;
  }
  // If the result is NULL or an empty slot, there's nothing more to do.
  if (slot === null || (slot.tts_flags & 2) !== 0) {
    // The ending subplan wouldn't have been pending for a callback.
    --node.as_nasyncremain;
    return;
  }
  // Save result so we can return it.
  node.as_asyncresults[node.as_nasyncresults++] = slot;
  // Mark the subplan that returned a result as ready for a new request.  We
  // don't launch another one here immediately because it might complete.
  node.as_needrequest = bms_add_member(node.as_needrequest, areq.request_index);
}

/**
 *   classify_matching_subplans
 *
 *   Classify the node's as_valid_subplans into sync ones and
 *   async ones, adjust it to contain sync ones only, and save
 *   async ones in the node's as_valid_asyncplans.
 */
export function classify_matching_subplans(node: AppendState): void {
  let valid_asyncplans: Bitmapset = null;
  // Nothing to do if there are no valid subplans.
  if (node.as_valid_subplans === null) {
    node.as_syncdone = true;
    node.as_nasyncremain = 0;
    return;
  }
  // Nothing to do if there are no valid async subplans.
  if (!bms_overlap(node.as_valid_subplans, node.as_asyncplans)) {
    node.as_nasyncremain = 0;
    return;
  }
  // Get valid async subplans.
  valid_asyncplans = bms_intersect(node.as_asyncplans, node.as_valid_subplans);
  // Adjust the valid subplans to contain sync subplans only.
  node.as_valid_subplans = bms_del_members(node.as_valid_subplans, valid_asyncplans);
  // Save valid async subplans.
  node.as_valid_asyncplans = valid_asyncplans;
}

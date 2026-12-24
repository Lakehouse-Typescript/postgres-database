// nodeGatherMerge.c
//   Scan a plan in multiple workers, and do order-preserving merge.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/executor/nodeGatherMerge.c
import { heap_copy_minimal_tuple } from '../access/common/heaptuple.ts';
import { LaunchParallelWorkers } from '../access/transam/parallel.ts';
import { ExecReScan } from './execAmi.ts';
import { ExecInitParallelPlan, ExecParallelCleanup, ExecParallelCreateReaders, ExecParallelFinish, ExecParallelReinitialize } from './execParallel.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecInitExtraTupleSlot, ExecInitResultTypeTL, ExecStoreMinimalTuple, TTSOpsMinimalTuple } from './execTuples.ts';
import { ExecAssignExprContext, ExecConditionalAssignProjectionInfo, ExecGetResultType } from './execUtils.ts';
import { TupleQueueReaderNext } from './tqueue.ts';
import { bms_add_member } from '../nodes/bitmapset.ts';
import { parallel_leader_participation } from '../optimizer/plan/planner.ts';
import { CurrentMemoryContext, MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { PrepareSortSupportFromOrderingOp } from '../utils/sort/sortsupport.ts';
import { binaryheap_add_unordered, binaryheap_allocate, binaryheap_build, binaryheap_first, binaryheap_remove_first, binaryheap_replace_first, binaryheap_reset } from '../../common/binaryheap.ts';
import { ExecProcNode, ExecProject } from '../../include/executor/executor.inline.ts';
import { ExecClearTuple, slot_getattr } from '../../include/executor/tuptable.inline.ts';
import { GatherMergeState } from '../../include/nodes/execnodes.ts';
import { T_GatherMergeState } from '../../include/nodes/nodes.ts';
import { OUTER_VAR } from '../../include/nodes/primnodes.ts';
import { SortSupportData } from '../../include/utils/sortsupport.ts';
import { ApplySortComparator } from '../../include/utils/sortsupport.inline.ts';
import { Arr, Datum, Layout, Struct, allocObjs, copyAs, elemAt, fieldBox, makeNode, newArray } from '../../runtime/c.ts';
import { DatumGetInt32, Int32GetDatum } from '../../runtime/datum.ts';
import { pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { TupleQueueReader } from './tqueue.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { MinimalTupleData } from '../../include/access/htup_details.ts';
import type { ParallelContext } from '../../include/access/parallel.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, PlanState } from '../../include/nodes/execnodes.ts';
import type { GatherMerge, Plan } from '../../include/nodes/plannodes.ts';

export const MAX_TUPLE_STORE = 10;

export type SlotNumber = number;

/**
 * Pending-tuple array for each worker.  This holds additional tuples that
 * we were able to fetch from the worker, but can't process yet.  In addition,
 * this struct holds the "done" flag indicating the worker is known to have
 * no more tuples.  (We do not use this struct for the leader; we don't keep
 * any pending tuples for the leader, and the need_to_scan_locally flag serves
 * as its "done" indicator.)
 */
export class GMReaderTupleBuffer extends Struct {
  /** array of length MAX_TUPLE_STORE */
  tuple: Arr<MinimalTupleData> = null;
  /** number of tuples currently stored */
  nTuples: number = 0;
  /** index of next tuple to extract */
  readCounter: number = 0;
  /** true if reader is known exhausted */
  done$v: boolean = false;
  done$p: Arr<boolean> = null;
  get done(): boolean { const p = this.done$p; return p === null ? this.done$v : p[0]; }
  set done(v: boolean) { const p = this.done$p; if (p === null) this.done$v = v; else p[0] = v; }
  get done$(): Arr<boolean> { return (this.done$p ??= fieldBox(this.done$v, "bool")); }
  $copy(s: any): void { this.tuple = s.tuple; this.nTuples = s.nTuples; this.readCounter = s.readCounter; this.done = s.done; }
  $clear(): void { this.tuple = null; this.nTuples = 0; this.readCounter = 0; this.done = false; }
  static at(p: GMReaderTupleBuffer, i: number): GMReaderTupleBuffer { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["tuple", 0, "ptr", 0], ["nTuples", 8, "i32", 0], ["readCounter", 12, "i32", 0], ["done", 16, "bool", 0]];
}

// When we read tuples from workers, it's a good idea to read several at once
// for efficiency when possible: this minimizes context-switching overhead.
// But reading too many at a time wastes memory without improving performance.
// We'll read up to MAX_TUPLE_STORE tuples (in addition to the first one).

// Pending-tuple array for each worker.  This holds additional tuples that
// we were able to fetch from the worker, but can't process yet.  In addition,
// this struct holds the "done" flag indicating the worker is known to have
// no more tuples.  (We do not use this struct for the leader; we don't keep
// any pending tuples for the leader, and the need_to_scan_locally flag serves
// as its "done" indicator.)

// array of length MAX_TUPLE_STORE

// number of tuples currently stored

// index of next tuple to extract

// true if reader is known exhausted

/** ExecInitGather */
export function ExecInitGatherMerge(node: GatherMerge, estate: EState, eflags: number): GatherMergeState {
  let gm_state: GatherMergeState = null;
  let outerNode: Plan = null;
  let tupDesc: TupleDescData = null;
  // Gather merge node doesn't have innerPlan node.
  // create state structure
  gm_state = makeNode(GatherMergeState, T_GatherMergeState);
  gm_state.plan = node;
  gm_state.state = estate;
  gm_state.ExecProcNode = ExecGatherMerge;
  gm_state.initialized = false;
  gm_state.gm_initialized = false;
  gm_state.tuples_needed = -1n;
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, gm_state);
  // GatherMerge doesn't support checking a qual (it's always more efficient
  // to do it in the child node).
  // now initialize outer plan
  outerNode = node.lefttree;
  gm_state.lefttree = ExecInitNode(outerNode, estate, eflags);
  // Leader may access ExecProcNode result directly (if
  // need_to_scan_locally), or from workers via tuple queue.  So we can't
  // trivially rely on the slot type being fixed for expressions evaluated
  // within this node.
  gm_state.outeropsset = true;
  gm_state.outeropsfixed = false;
  // Store the tuple descriptor into gather merge state, so we can use it
  // while initializing the gather merge slots.
  tupDesc = ExecGetResultType(gm_state.lefttree);
  gm_state.tupDesc = tupDesc;
  // Initialize result type and projection.
  ExecInitResultTypeTL(gm_state);
  ExecConditionalAssignProjectionInfo(gm_state, tupDesc, OUTER_VAR);
  // Without projections result slot type is not trivially known, see
  // comment above.
  if (gm_state.ps_ProjInfo === null) {
    gm_state.resultopsset = true;
    gm_state.resultopsfixed = false;
  }
  // initialize sort-key information
  if (node.numCols) {
    let i: number = 0;
    gm_state.gm_nkeys = node.numCols;
    gm_state.gm_sortkeys = allocObjs(SortSupportData, node.numCols);
    for (i = 0; i < node.numCols; i++) {
      const sortKey: SortSupportData = SortSupportData.at(gm_state.gm_sortkeys, i);
      sortKey.ssup_cxt = CurrentMemoryContext;
      sortKey.ssup_collation = node.collations[i];
      sortKey.ssup_nulls_first = node.nullsFirst[i];
      sortKey.ssup_attno = node.sortColIdx[i];
      // We don't perform abbreviated key conversion here, for the same
      // reasons that it isn't used in MergeAppend
      sortKey.abbreviate = false;
      PrepareSortSupportFromOrderingOp(node.sortOperators[i], sortKey);
    }
  }
  // Now allocate the workspace for gather merge
  gather_merge_setup(gm_state);
  return gm_state;
}

/**
 *   ExecGatherMerge(node)
 *
 *   Scans the relation via multiple workers and returns
 *   the next qualifying tuple.
 */
export function ExecGatherMerge(pstate: PlanState): TupleTableSlot {
  const node: GatherMergeState = pstate as any as GatherMergeState;
  let slot: TupleTableSlot = null;
  let econtext: ExprContext = null;
  CHECK_FOR_INTERRUPTS();
  // As with Gather, we don't launch workers until this node is actually
  // executed.
  if (!node.initialized) {
    const estate: EState = node.state;
    const gm: GatherMerge = node.plan as any as GatherMerge;
    // Sometimes we might have to run without parallelism; but if parallel
    // mode is active then we can try to fire up some workers.
    if (gm.num_workers > 0 && estate.es_use_parallel_mode) {
      let pcxt: ParallelContext = null;
      // Initialize, or re-initialize, shared state needed by workers.
      if (node.pei === null) {
        node.pei = ExecInitParallelPlan(node.lefttree, estate, gm.initParam, gm.num_workers, node.tuples_needed);
      } else {
        ExecParallelReinitialize(node.lefttree, node.pei, gm.initParam);
      }
      // Try to launch workers.
      pcxt = node.pei.pcxt;
      LaunchParallelWorkers(pcxt);
      // We save # workers launched for the benefit of EXPLAIN
      node.nworkers_launched = pcxt.nworkers_launched;
      // Count number of workers originally wanted and actually
      // launched.
      estate.es_parallel_workers_to_launch += pcxt.nworkers_to_launch;
      estate.es_parallel_workers_launched += pcxt.nworkers_launched;
      // Set up tuple queue readers to read the results.
      if (pcxt.nworkers_launched > 0) {
        ExecParallelCreateReaders(node.pei);
        // Make a working array showing the active readers
        node.nreaders = pcxt.nworkers_launched;
        node.reader = newArray(node.nreaders, null);
        copyAs(node.reader, "ptr", node.pei.reader, "ptr", node.nreaders * 8);
      } else {
        // No workers?  Then never mind.
        node.nreaders = 0;
        node.reader = null;
      }
    }
    // allow leader to participate if enabled or no choice
    if (parallel_leader_participation || node.nreaders === 0) {
      node.need_to_scan_locally = true;
    }
    node.initialized = true;
  }
  // Reset per-tuple memory context to free any expression evaluation
  // storage allocated in the previous tuple cycle.
  econtext = node.ps_ExprContext;
  MemoryContextReset(econtext.ecxt_per_tuple_memory);
  // Get next tuple, either from one of our workers, or by running the plan
  // ourselves.
  slot = gather_merge_getnext(node);
  if (slot === null || (slot.tts_flags & 2) !== 0) {
    return null;
  }
  // If no projection is required, we're done.
  if (node.ps_ProjInfo === null) {
    return slot;
  }
  // Form the result tuple using ExecProject(), and return it.
  econtext.ecxt_outertuple = slot;
  return ExecProject(node.ps_ProjInfo);
}

/**
 *   ExecEndGatherMerge
 *
 *   frees any storage allocated through C routines.
 */
export function ExecEndGatherMerge(node: GatherMergeState): void {
  ExecEndNode(node.lefttree); // let children clean up first
  ExecShutdownGatherMerge(node);
}

/**
 *   ExecShutdownGatherMerge
 *
 *   Destroy the setup for parallel workers including parallel context.
 */
export function ExecShutdownGatherMerge(node: GatherMergeState): void {
  ExecShutdownGatherMergeWorkers(node);
  // Now destroy the parallel context.
  if (node.pei !== null) {
    ExecParallelCleanup(node.pei);
    node.pei = null;
  }
}

/**
 *   ExecShutdownGatherMergeWorkers
 *
 *   Stop all the parallel workers.
 */
export function ExecShutdownGatherMergeWorkers(node: GatherMergeState): void {
  if (node.pei !== null) {
    ExecParallelFinish(node.pei);
  }
  // Flush local copy of reader array
  if (node.reader) {
    pfree(node.reader);
  }
  node.reader = null;
}

/**
 *   ExecReScanGatherMerge
 *
 *   Prepare to re-scan the result of a GatherMerge.
 */
export function ExecReScanGatherMerge(node: GatherMergeState): void {
  const gm: GatherMerge = node.plan as any as GatherMerge;
  const outerPlan: PlanState = node.lefttree;
  // Make sure any existing workers are gracefully shut down
  ExecShutdownGatherMergeWorkers(node);
  // Free any unused tuples, so we don't leak memory across rescans
  gather_merge_clear_tuples(node);
  // Mark node so that shared state will be rebuilt at next call
  node.initialized = false;
  node.gm_initialized = false;
  // Set child node's chgParam to tell it that the next scan might deliver a
  // different set of rows within the leader process.  (The overall rowset
  // shouldn't change, but the leader process's subset might; hence nodes
  // between here and the parallel table scan node mustn't optimize on the
  // assumption of an unchanging rowset.)
  if (gm.rescan_param >= 0) {
    outerPlan.chgParam = bms_add_member(outerPlan.chgParam, gm.rescan_param);
  }
  // If chgParam of subnode is not null then plan will be re-scanned by
  // first ExecProcNode.  Note: because this does nothing if we have a
  // rescan_param, it's currently guaranteed that parallel-aware child nodes
  // will not see a ReScan call until after they get a ReInitializeDSM call.
  // That ordering might not be something to rely on, though.  A good rule
  // of thumb is that ReInitializeDSM should reset only shared state, ReScan
  // should reset only local state, and anything that depends on both of
  // those steps being finished must wait until the first ExecProcNode call.
  if (outerPlan.chgParam === null) {
    ExecReScan(outerPlan);
  }
}

/**
 * Set up the data structures that we'll need for Gather Merge.
 *
 * We allocate these once on the basis of gm->num_workers, which is an
 * upper bound for the number of workers we'll actually have.  During
 * a rescan, we reset the structures to empty.  This approach simplifies
 * not leaking memory across rescans.
 *
 * In the gm_slots[] array, index 0 is for the leader, and indexes 1 to n
 * are for workers.  The values placed into gm_heap correspond to indexes
 * in gm_slots[].  The gm_tuple_buffers[] array, however, is indexed from
 * 0 to n-1; it has no entry for the leader.
 */
export function gather_merge_setup(gm_state: GatherMergeState): void {
  const gm: GatherMerge = gm_state.plan as any as GatherMerge;
  const nreaders: number = gm.num_workers;
  let i: number = 0;
  // Allocate gm_slots for the number of workers + one more slot for leader.
  // Slot 0 is always for the leader.  Leader always calls ExecProcNode() to
  // read the tuple, and then stores it directly into its gm_slots entry.
  // For other slots, code below will call ExecInitExtraTupleSlot() to
  // create a slot for the worker's results.  Note that during any single
  // scan, we might have fewer than num_workers available workers, in which
  // case the extra array entries go unused.
  gm_state.gm_slots = newArray(nreaders + 1, null);
  // Allocate the tuple slot and tuple array for each worker
  gm_state.gm_tuple_buffers = allocObjs(GMReaderTupleBuffer, nreaders);
  for (i = 0; i < nreaders; i++) {
    // Allocate the tuple array with length MAX_TUPLE_STORE
    GMReaderTupleBuffer.at(gm_state.gm_tuple_buffers, i).tuple = newArray(10, null);
    // Initialize tuple slot for worker
    gm_state.gm_slots[i + 1] = ExecInitExtraTupleSlot(gm_state.state, gm_state.tupDesc, TTSOpsMinimalTuple);
  }
  // Allocate the resources for the merge
  gm_state.gm_heap = binaryheap_allocate(nreaders + 1, heap_compare_slots, gm_state);
}

/**
 * Initialize the Gather Merge.
 *
 * Reset data structures to ensure they're empty.  Then pull at least one
 * tuple from leader + each worker (or set its "done" indicator), and set up
 * the heap.
 */
export function gather_merge_init(gm_state: GatherMergeState): void {
  let nreaders: number = 0;
  let nowait: boolean = false;
  let i: number = 0;
  nreaders = gm_state.nreaders;
  nowait = true;
  // Assert that gather_merge_setup made enough space
  // Reset leader's tuple slot to empty
  gm_state.gm_slots[0] = null;
  // Reset the tuple slot and tuple array for each worker
  for (i = 0; i < nreaders; i++) {
    // Reset tuple array to empty
    GMReaderTupleBuffer.at(gm_state.gm_tuple_buffers, i).nTuples = 0;
    GMReaderTupleBuffer.at(gm_state.gm_tuple_buffers, i).readCounter = 0;
    // Reset done flag to not-done
    GMReaderTupleBuffer.at(gm_state.gm_tuple_buffers, i).done = false;
    // Ensure output slot is empty
    ExecClearTuple(gm_state.gm_slots[i + 1]);
  }
  // Reset binary heap to empty
  binaryheap_reset(gm_state.gm_heap);
  reread$again: for (;;) {
    // First, try to read a tuple from each worker (including leader) in
    // nowait mode.  After this, if not all workers were able to produce a
    // tuple (or a "done" indication), then re-read from remaining workers,
    // this time using wait mode.  Add all live readers (those producing at
    // least one tuple) to the heap.
    for (i = 0; i <= nreaders; i++) {
      CHECK_FOR_INTERRUPTS();
      // skip this source if already known done
      if (i === 0 ? gm_state.need_to_scan_locally : !GMReaderTupleBuffer.at(gm_state.gm_tuple_buffers, i - 1).done) {
        if (gm_state.gm_slots[i] === null || (gm_state.gm_slots[i].tts_flags & 2) !== 0) {
          // Don't have a tuple yet, try to get one
          if (gather_merge_readnext(gm_state, i, nowait)) {
            binaryheap_add_unordered(gm_state.gm_heap, Int32GetDatum(i));
          }
        } else {
          // We already got at least one tuple from this worker, but
          // might as well see if it has any more ready by now.
          load_tuple_array(gm_state, i);
        }
      }
    }
    // need not recheck leader, since nowait doesn't matter for it
    for (i = 1; i <= nreaders; i++) {
      if (!GMReaderTupleBuffer.at(gm_state.gm_tuple_buffers, i - 1).done && (gm_state.gm_slots[i] === null || (gm_state.gm_slots[i].tts_flags & 2) !== 0)) {
        nowait = false;
        continue reread$again;
      }
    }
    // Now heapify the heap.
    binaryheap_build(gm_state.gm_heap);
    gm_state.gm_initialized = true;
    break;
  }
}

/**
 * Clear out the tuple table slot, and any unused pending tuples,
 * for each gather merge input.
 */
export function gather_merge_clear_tuples(gm_state: GatherMergeState): void {
  let i: number = 0;
  for (i = 0; i < gm_state.nreaders; i++) {
    const tuple_buffer: GMReaderTupleBuffer = GMReaderTupleBuffer.at(gm_state.gm_tuple_buffers, i);
    while (tuple_buffer.readCounter < tuple_buffer.nTuples) {
      pfree(tuple_buffer.tuple[tuple_buffer.readCounter++]);
    }
    ExecClearTuple(gm_state.gm_slots[i + 1]);
  }
}

/**
 * Read the next tuple for gather merge.
 *
 * Fetch the sorted tuple out of the heap.
 */
export function gather_merge_getnext(gm_state: GatherMergeState): TupleTableSlot {
  let i: number = 0;
  if (!gm_state.gm_initialized) {
    // First time through: pull the first tuple from each participant, and
    // set up the heap.
    gather_merge_init(gm_state);
  } else {
    // Otherwise, pull the next tuple from whichever participant we
    // returned from last time, and reinsert that participant's index into
    // the heap, because it might now compare differently against the
    // other elements of the heap.
    i = DatumGetInt32(binaryheap_first(gm_state.gm_heap));
    if (gather_merge_readnext(gm_state, i, false)) {
      binaryheap_replace_first(gm_state.gm_heap, Int32GetDatum(i));
    } else {
      // reader exhausted, remove it from heap
      binaryheap_remove_first(gm_state.gm_heap);
    }
  }
  if (gm_state.gm_heap.bh_size === 0) {
    // All the queues are exhausted, and so is the heap
    gather_merge_clear_tuples(gm_state);
    return null;
  } else {
    // Return next tuple from whichever participant has the leading one
    i = DatumGetInt32(binaryheap_first(gm_state.gm_heap));
    return gm_state.gm_slots[i];
  }
}

/**
 * Read tuple(s) for given reader in nowait mode, and load into its tuple
 * array, until we have MAX_TUPLE_STORE of them or would have to block.
 */
export function load_tuple_array(gm_state: GatherMergeState, reader: number): void {
  let tuple_buffer: GMReaderTupleBuffer = null;
  let i: number = 0;
  // Don't do anything if this is the leader.
  if (reader === 0) {
    return;
  }
  tuple_buffer = GMReaderTupleBuffer.at(gm_state.gm_tuple_buffers, reader - 1);
  // If there's nothing in the array, reset the counters to zero.
  if (tuple_buffer.nTuples === tuple_buffer.readCounter) {
    tuple_buffer.nTuples = tuple_buffer.readCounter = 0;
  }
  // Try to fill additional slots in the array.
  for (i = tuple_buffer.nTuples; i < MAX_TUPLE_STORE; i++) {
    let tuple: MinimalTupleData = null;
    tuple = gm_readnext_tuple(gm_state, reader, true, tuple_buffer.done$);
    if (tuple === null) {
      break;
    }
    tuple_buffer.tuple[i] = tuple;
    tuple_buffer.nTuples++;
  }
}

/**
 * Store the next tuple for a given reader into the appropriate slot.
 *
 * Returns true if successful, false if not (either reader is exhausted,
 * or we didn't want to wait for a tuple).  Sets done flag if reader
 * is found to be exhausted.
 */
export function gather_merge_readnext(gm_state: GatherMergeState, reader: number, nowait: boolean): boolean {
  let tuple_buffer: GMReaderTupleBuffer = null;
  let tup: MinimalTupleData = null;
  // If we're being asked to generate a tuple from the leader, then we just
  // call ExecProcNode as normal to produce one.
  if (reader === 0) {
    if (gm_state.need_to_scan_locally) {
      const outerPlan: PlanState = gm_state.lefttree;
      let outerTupleSlot: TupleTableSlot = null;
      const estate: EState = gm_state.state;
      // Install our DSA area while executing the plan.
      estate.es_query_dsa = gm_state.pei ? gm_state.pei.area : null;
      outerTupleSlot = ExecProcNode(outerPlan);
      estate.es_query_dsa = null;
      if (!(outerTupleSlot === null || (outerTupleSlot.tts_flags & 2) !== 0)) {
        gm_state.gm_slots[0] = outerTupleSlot;
        return true;
      }
      // need_to_scan_locally serves as "done" flag for leader
      gm_state.need_to_scan_locally = false;
    }
    return false;
  }
  // Otherwise, check the state of the relevant tuple buffer.
  tuple_buffer = GMReaderTupleBuffer.at(gm_state.gm_tuple_buffers, reader - 1);
  if (tuple_buffer.nTuples > tuple_buffer.readCounter) {
    // Return any tuple previously read that is still buffered.
    tup = tuple_buffer.tuple[tuple_buffer.readCounter++];
  } else if (tuple_buffer.done) {
    // Reader is known to be exhausted.
    return false;
  } else {
    // Read and buffer next tuple.
    tup = gm_readnext_tuple(gm_state, reader, nowait, tuple_buffer.done$);
    if (tup === null) {
      return false;
    }
    // Attempt to read more tuples in nowait mode and store them in the
    // pending-tuple array for the reader.
    load_tuple_array(gm_state, reader);
  }
  // Build the TupleTableSlot for the given tuple
  ExecStoreMinimalTuple(tup, gm_state.gm_slots[reader], true);
  // tuple to store
  // slot in which to
  // store the tuple
  // pfree tuple when done with it
  return true;
}

/** Attempt to read a tuple from given worker. */
export function gm_readnext_tuple(gm_state: GatherMergeState, nreader: number, nowait: boolean, done: Arr<boolean>): MinimalTupleData {
  let reader: TupleQueueReader = null;
  let tup: MinimalTupleData = null;
  // Check for async events, particularly messages from workers.
  CHECK_FOR_INTERRUPTS();
  // Attempt to read a tuple.
  //
  // Note that TupleQueueReaderNext will just return NULL for a worker which
  // fails to initialize.  We'll treat that worker as having produced no
  // tuples; WaitForParallelWorkersToFinish will error out when we get
  // there.
  reader = gm_state.reader[nreader - 1];
  tup = TupleQueueReaderNext(reader, nowait, done);
  // Since we'll be buffering these across multiple calls, we need to make a
  // copy.
  return tup ? heap_copy_minimal_tuple(tup, 0) : null;
}

// We have one slot for each item in the heap array.  We use SlotNumber
// to store slot indexes.  This doesn't actually provide any formal
// type-safety, but it makes the code more self-documenting.

/** Compare the tuples in the two given slots. */
export function heap_compare_slots(a: Datum, b: Datum, arg: any): number {
  const node: GatherMergeState = arg;
  const slot1: number = DatumGetInt32(a);
  const slot2: number = DatumGetInt32(b);
  const s1: TupleTableSlot = node.gm_slots[slot1];
  const s2: TupleTableSlot = node.gm_slots[slot2];
  let nkey: number = 0;
  for (nkey = 0; nkey < node.gm_nkeys; nkey++) {
    const sortKey: SortSupportData = SortSupportData.at(node.gm_sortkeys, nkey);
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

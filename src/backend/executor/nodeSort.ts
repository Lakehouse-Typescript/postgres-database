// nodeSort.c
//   Routines to handle sorting of relations.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeSort.c
import { ParallelWorkerNumber } from '../access/transam/parallel.ts';
import { ExecReScan } from './execAmi.ts';
import { ExecEndNode, ExecInitNode } from './execProcnode.ts';
import { ExecInitResultTupleSlotTL, ExecStoreVirtualTuple, TTSOpsMinimalTuple, TTSOpsVirtual } from './execTuples.ts';
import { ExecCreateScanSlotFromOuterPlan, ExecGetResultType } from './execUtils.ts';
import { shm_toc_allocate, shm_toc_insert, shm_toc_lookup } from '../storage/ipc/shm_toc.ts';
import { work_mem } from '../utils/init/globals.ts';
import { add_size, mul_size } from '../utils/mmgr/mcxt.ts';
import { tuplesort_end, tuplesort_get_stats, tuplesort_markpos, tuplesort_performsort, tuplesort_rescan, tuplesort_restorepos, tuplesort_set_bound } from '../utils/sort/tuplesort.ts';
import { tuplesort_begin_datum, tuplesort_begin_heap, tuplesort_getdatum, tuplesort_gettupleslot, tuplesort_putdatum, tuplesort_puttupleslot } from '../utils/sort/tuplesortvariants.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { EXEC_FLAG_BACKWARD, EXEC_FLAG_MARK, EXEC_FLAG_REWIND } from '../../include/executor/executor.ts';
import { ExecProcNode } from '../../include/executor/executor.inline.ts';
import { SharedSortInfo, TuplesortInstrumentation } from '../../include/executor/instrument_node.ts';
import { ExecClearTuple, slot_getsomeattrs } from '../../include/executor/tuptable.inline.ts';
import { SortState } from '../../include/nodes/execnodes.ts';
import { T_SortState } from '../../include/nodes/nodes.ts';
import { TUPLESORT_ALLOWBOUNDED, TUPLESORT_NONE, TUPLESORT_RANDOMACCESS } from '../../include/utils/tuplesort.ts';
import { alignDown, makeNode, memcpy, memset } from '../../runtime/c.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { Tuplesortstate } from '../utils/sort/tuplesort.ts';
import type { ParallelContext, ParallelWorkerContext } from '../../include/access/parallel.ts';
import type { ScanDirection } from '../../include/access/sdir.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, PlanState } from '../../include/nodes/execnodes.ts';
import type { Sort } from '../../include/nodes/plannodes.ts';

/**
 *   ExecSort
 *
 *   Sorts tuples from the outer subtree of the node using tuplesort,
 *   which saves the results in a temporary file or memory. After the
 *   initial call, returns a tuple from the file with each call.
 *
 *   There are two distinct ways that this sort can be performed:
 *
 *   1) When the result is a single column we perform a Datum sort.
 *
 *   2) When the result contains multiple columns we perform a tuple sort.
 *
 *   We could do this by always performing a tuple sort, however sorting
 *   Datums only can be significantly faster than sorting tuples,
 *   especially when the Datums are of a pass-by-value type.
 *
 *   Conditions:
 *     -- none.
 *
 *   Initial States:
 *     -- the outer child is prepared to return the first tuple.
 */
export function ExecSort(pstate: PlanState): TupleTableSlot {
  const node: SortState = pstate as any as SortState;
  let estate: EState = null;
  let dir: ScanDirection = 0;
  let tuplesortstate: Tuplesortstate = null;
  let slot: TupleTableSlot = null;
  CHECK_FOR_INTERRUPTS();
  // get state info from node
  estate = node.state;
  dir = estate.es_direction;
  tuplesortstate = node.tuplesortstate;
  // If first time through, read all tuples from outer plan and pass them to
  // tuplesort.c. Subsequent calls just fetch tuples from tuplesort.
  if (!node.sort_Done) {
    const plannode: Sort = node.plan as any as Sort;
    let outerNode: PlanState = null;
    let tupDesc: TupleDescData = null;
    let tuplesortopts: number = TUPLESORT_NONE;
    // Want to scan subplan in the forward direction while creating the
    // sorted data.
    estate.es_direction = ForwardScanDirection;
    // Initialize tuplesort module.
    outerNode = node.lefttree;
    tupDesc = ExecGetResultType(outerNode);
    if (node.randomAccess) {
      tuplesortopts |= TUPLESORT_RANDOMACCESS;
    }
    if (node.bounded) {
      tuplesortopts |= TUPLESORT_ALLOWBOUNDED;
    }
    if (node.datumSort) {
      tuplesortstate = tuplesort_begin_datum(TupleDescAttr(tupDesc, 0).atttypid, plannode.sortOperators[0], plannode.collations[0], plannode.nullsFirst[0], work_mem, null, tuplesortopts);
    } else {
      tuplesortstate = tuplesort_begin_heap(tupDesc, plannode.numCols, plannode.sortColIdx, plannode.sortOperators, plannode.collations, plannode.nullsFirst, work_mem, null, tuplesortopts);
    }
    if (node.bounded) {
      tuplesort_set_bound(tuplesortstate, node.bound);
    }
    node.tuplesortstate = tuplesortstate;
    // Scan the subplan and feed all the tuples to tuplesort using the
    // appropriate method based on the type of sort we're doing.
    if (node.datumSort) {
      for (;;) {
        slot = ExecProcNode(outerNode);
        if (slot === null || (slot.tts_flags & 2) !== 0) {
          break;
        }
        slot_getsomeattrs(slot, 1);
        tuplesort_putdatum(tuplesortstate, slot.tts_values[0], slot.tts_isnull[0]);
      }
    } else {
      for (;;) {
        slot = ExecProcNode(outerNode);
        if (slot === null || (slot.tts_flags & 2) !== 0) {
          break;
        }
        tuplesort_puttupleslot(tuplesortstate, slot);
      }
    }
    // Complete the sort.
    tuplesort_performsort(tuplesortstate);
    // restore to user specified direction
    estate.es_direction = dir;
    // finally set the sorted flag to true
    node.sort_Done = true;
    node.bounded_Done = node.bounded;
    node.bound_Done = node.bound;
    if (node.shared_info !== null && node.am_worker) {
      let si: TuplesortInstrumentation = null;
      si = TuplesortInstrumentation.at(node.shared_info.sinstrument, ParallelWorkerNumber);
      tuplesort_get_stats(tuplesortstate, si);
    }
  }
  slot = node.ps_ResultTupleSlot;
  // Fetch the next sorted item from the appropriate tuplesort function. For
  // datum sorts we must manage the slot ourselves and leave it clear when
  // tuplesort_getdatum returns false to indicate there are no more datums.
  // For tuple sorts, tuplesort_gettupleslot manages the slot for us and
  // empties the slot when it runs out of tuples.
  if (node.datumSort) {
    ExecClearTuple(slot);
    if (tuplesort_getdatum(tuplesortstate, (dir | 0) === ForwardScanDirection, false, slot.tts_values, slot.tts_isnull, null)) {
      ExecStoreVirtualTuple(slot);
    }
  } else {
    tuplesort_gettupleslot(tuplesortstate, (dir | 0) === ForwardScanDirection, false, slot, null);
  }
  return slot;
}

/**
 *   ExecInitSort
 *
 *   Creates the run-time state information for the sort node
 *   produced by the planner and initializes its outer subtree.
 */
export function ExecInitSort(node: Sort, estate: EState, eflags: number): SortState {
  let sortstate: SortState = null;
  let outerTupDesc: TupleDescData = null;
  // create state structure
  sortstate = makeNode(SortState, T_SortState);
  sortstate.plan = node;
  sortstate.state = estate;
  sortstate.ExecProcNode = ExecSort;
  // We must have random access to the sort output to do backward scan or
  // mark/restore.  We also prefer to materialize the sort output if we
  // might be called on to rewind and replay it many times.
  sortstate.randomAccess = (eflags & (EXEC_FLAG_REWIND | EXEC_FLAG_BACKWARD | EXEC_FLAG_MARK)) !== 0;
  sortstate.bounded = false;
  sortstate.sort_Done = false;
  sortstate.tuplesortstate = null;
  // Miscellaneous initialization
  //
  // Sort nodes don't initialize their ExprContexts because they never call
  // ExecQual or ExecProject.
  // initialize child nodes
  //
  // We shield the child node from the need to support REWIND, BACKWARD, or
  // MARK/RESTORE.
  eflags &= -29;
  sortstate.lefttree = ExecInitNode(node.lefttree, estate, eflags);
  // Initialize scan slot and type.
  ExecCreateScanSlotFromOuterPlan(estate, sortstate, TTSOpsVirtual);
  // Initialize return slot and type. No need to initialize projection info
  // because this node doesn't do projections.
  ExecInitResultTupleSlotTL(sortstate, TTSOpsMinimalTuple);
  sortstate.ps_ProjInfo = null;
  outerTupDesc = ExecGetResultType(sortstate.lefttree);
  // We perform a Datum sort when we're sorting just a single column by a
  // single key, otherwise we perform a tuple sort.  You might think that
  // only 1 sort key would be relevant if there's only 1 output column since
  // all keys must be on that column, but the sort keys may differ in
  // collation, and if the first key's collation is nondeterministic then
  // ignoring subsequent keys could lead to an incorrect sort order.
  if (outerTupDesc.natts === 1 && node.numCols === 1) {
    sortstate.datumSort = true;
  } else {
    sortstate.datumSort = false;
  }
  return sortstate;
}

/** ExecEndSort(node) */
export function ExecEndSort(node: SortState): void {
  // Release tuplesort resources
  if (node.tuplesortstate !== null) {
    tuplesort_end(node.tuplesortstate);
  }
  node.tuplesortstate = null;
  // shut down the subplan
  ExecEndNode(node.lefttree);
}

/**
 *   ExecSortMarkPos
 *
 *   Calls tuplesort to save the current position in the sorted file.
 */
export function ExecSortMarkPos(node: SortState): void {
  // if we haven't sorted yet, just return
  if (!node.sort_Done) {
    return;
  }
  tuplesort_markpos(node.tuplesortstate);
}

/**
 *   ExecSortRestrPos
 *
 *   Calls tuplesort to restore the last saved sort file position.
 */
export function ExecSortRestrPos(node: SortState): void {
  // if we haven't sorted yet, just return.
  if (!node.sort_Done) {
    return;
  }
  // restore the scan to the previously marked position
  tuplesort_restorepos(node.tuplesortstate);
}

export function ExecReScanSort(node: SortState): void {
  const outerPlan: PlanState = node.lefttree;
  // If we haven't sorted yet, just return. If outerplan's chgParam is not
  // NULL then it will be re-scanned by ExecProcNode, else no reason to
  // re-scan it at all.
  if (!node.sort_Done) {
    return;
  }
  // must drop pointer to sort result tuple
  ExecClearTuple(node.ps_ResultTupleSlot);
  // If subnode is to be rescanned then we forget previous sort results; we
  // have to re-read the subplan and re-sort.  Also must re-sort if the
  // bounded-sort parameters changed or we didn't select randomAccess.
  //
  // Otherwise we can just rewind and rescan the sorted output.
  if (outerPlan.chgParam !== null || node.bounded !== node.bounded_Done || node.bound !== node.bound_Done || !node.randomAccess) {
    node.sort_Done = false;
    tuplesort_end(node.tuplesortstate);
    node.tuplesortstate = null;
    // if chgParam of subnode is not null then plan will be re-scanned by
    // first ExecProcNode.
    if (outerPlan.chgParam === null) {
      ExecReScan(outerPlan);
    }
  } else {
    tuplesort_rescan(node.tuplesortstate);
  }
}

// Parallel Query Support

/**
 *   ExecSortEstimate
 *
 *   Estimate space required to propagate sort statistics.
 */
export function ExecSortEstimate(node: SortState, pcxt: ParallelContext): void {
  let size: number = 0;
  // don't need this if not instrumenting or no workers
  if (node.instrument === null || pcxt.nworkers === 0) {
    return;
  }
  size = mul_size(pcxt.nworkers, TuplesortInstrumentation.$size);
  size = add_size(size, 8 /* sinstrument */);
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(size + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
}

/**
 *   ExecSortInitializeDSM
 *
 *   Initialize DSM space for sort statistics.
 */
export function ExecSortInitializeDSM(node: SortState, pcxt: ParallelContext): void {
  let size: number = 0;
  // don't need this if not instrumenting or no workers
  if (node.instrument === null || pcxt.nworkers === 0) {
    return;
  }
  size = 8 /* sinstrument */ + pcxt.nworkers * TuplesortInstrumentation.$size;
  node.shared_info = SharedSortInfo.of(shm_toc_allocate(pcxt.toc, size));
  // ensure any unfilled slots will contain zeroes
  memset(node.shared_info, 0, size);
  node.shared_info.num_workers = pcxt.nworkers;
  shm_toc_insert(pcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id)), node.shared_info);
}

/**
 *   ExecSortInitializeWorker
 *
 *   Attach worker to DSM space for sort statistics.
 */
export function ExecSortInitializeWorker(node: SortState, pwcxt: ParallelWorkerContext): void {
  node.shared_info = SharedSortInfo.of(shm_toc_lookup(pwcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id)), true));
  node.am_worker = true;
}

/**
 *   ExecSortRetrieveInstrumentation
 *
 *   Transfer sort statistics from DSM to private memory.
 */
export function ExecSortRetrieveInstrumentation(node: SortState): void {
  let size: number = 0;
  let si: SharedSortInfo = null;
  if (node.shared_info === null) {
    return;
  }
  size = 8 /* sinstrument */ + node.shared_info.num_workers * TuplesortInstrumentation.$size;
  si = SharedSortInfo.palloc(size);
  memcpy(si, node.shared_info, size);
  node.shared_info = si;
}

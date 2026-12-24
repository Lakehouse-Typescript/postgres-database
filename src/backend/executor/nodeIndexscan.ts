// nodeIndexscan.c
//   Routines to support indexed scans of relations
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeIndexscan.c
import { heap_freetuple } from '../access/common/heaptuple.ts';
import { ScanKeyEntryInitialize } from '../access/common/scankey.ts';
import { index_beginscan, index_beginscan_parallel, index_close, index_endscan, index_getnext_slot, index_markpos, index_open, index_parallelrescan, index_parallelscan_estimate, index_parallelscan_initialize, index_rescan, index_restrpos } from '../access/index/indexam.ts';
import { table_slot_callbacks } from '../access/table/tableam.ts';
import { ParallelWorkerNumber } from '../access/transam/parallel.ts';
import { ExecReScan } from './execAmi.ts';
import { ExecInitExpr, ExecInitExprList, ExecInitQual } from './execExpr.ts';
import { ExecAssignScanProjectionInfo, ExecScan, ExecScanReScan } from './execScan.ts';
import { ExecForceStoreHeapTuple, ExecInitResultTypeTL, ExecInitScanTupleSlot } from './execTuples.ts';
import { ExecAssignExprContext, ExecOpenScanRelation, ScanRelIsReadOnly } from './execUtils.ts';
import { pairingheap_add, pairingheap_allocate, pairingheap_first, pairingheap_remove_first } from '../lib/pairingheap.ts';
import { exprCollation, exprType } from '../nodes/nodeFuncs.ts';
import { shm_toc_allocate, shm_toc_insert, shm_toc_lookup } from '../storage/ipc/shm_toc.ts';
import { deconstruct_array } from '../utils/adt/arrayfuncs.ts';
import { datumCopy } from '../utils/adt/datum.ts';
import { get_op_opfamily_properties, get_opfamily_proc, get_typlenbyval, get_typlenbyvalalign, get_typstorage } from '../utils/cache/lsyscache.ts';
import { pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { CurrentMemoryContext, MemoryContextReset, add_size, mul_size } from '../utils/mmgr/mcxt.ts';
import { PrepareSortSupportFromOrderingOp } from '../utils/sort/sortsupport.ts';
import { BTORDER_PROC } from '../../include/access/nbtree.ts';
import { ParallelIndexScanDescData } from '../../include/access/relscan.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { SK_ISNULL, SK_ORDER_BY, SK_ROW_END, SK_ROW_HEADER, SK_ROW_MEMBER, SK_SEARCHARRAY, SK_SEARCHNOTNULL, SK_SEARCHNULL, ScanKeyData } from '../../include/access/skey.ts';
import { InvalidStrategy } from '../../include/access/stratnum.ts';
import { SO_HINT_REL_READ_ONLY, SO_NONE } from '../../include/access/tableam.ts';
import { EXEC_FLAG_EXPLAIN_ONLY } from '../../include/executor/executor.ts';
import { ExecEvalExpr, ExecQualAndReset, exec_rt_fetch } from '../../include/executor/executor.inline.ts';
import { IndexScanInstrumentation, PARALLEL_KEY_SCAN_INSTRUMENT_OFFSET, SharedIndexScanInstrumentation } from '../../include/executor/instrument_node.ts';
import { TTS_FLAG_OBEYS_NOT_NULL_CONSTRAINTS } from '../../include/executor/tuptable.ts';
import { ExecClearTuple, ExecCopySlotHeapTuple } from '../../include/executor/tuptable.inline.ts';
import { pairingheap_node } from '../../include/lib/pairingheap.ts';
import { IndexArrayKeyInfo, IndexRuntimeKeyInfo, IndexScanState } from '../../include/nodes/execnodes.ts';
import { get_leftop, get_rightop } from '../../include/nodes/nodeFuncs.inline.ts';
import { T_Const, T_IndexScanState, T_NullTest, T_OpExpr, T_RelabelType, T_RowCompareExpr, T_ScalarArrayOpExpr, T_Var } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { INDEX_VAR, IS_NOT_NULL, IS_NULL } from '../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { NoLock } from '../../include/storage/lockdefs.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { SortSupportData } from '../../include/utils/sortsupport.ts';
import { Arr, Datum, Layout, Struct, alignDown, allocObjs, byteBox, containerOf, elemAt, makeNode, memcpy, memset, newArray, numbers, owned, reallocOf, subArr, typed } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { ParallelContext, ParallelWorkerContext } from '../../include/access/parallel.ts';
import type { IndexScanDescData } from '../../include/access/relscan.ts';
import type { ScanDirection } from '../../include/access/sdir.ts';
import type { Index, RegProcedure } from '../../include/c.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EPQState, EState, ExprContext, ExprState, PlanState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ForBothState, ForEachState, ForFourState, List } from '../../include/nodes/pg_list.ts';
import type { IndexScan, Scan } from '../../include/nodes/plannodes.ts';
import type { Const, Expr, NullTest, OpExpr, RelabelType, RowCompareExpr, ScalarArrayOpExpr, Var } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/**
 * When an ordering operator is used, tuples fetched from the index that
 * need to be reordered are queued in a pairing heap, as ReorderTuples.
 */
export class ReorderTuple extends Struct {
  ph_node: pairingheap_node = owned(new pairingheap_node(), this);
  htup: HeapTupleData = null;
  orderbyvals: Arr<Datum> = null;
  orderbynulls: Arr<boolean> = null;
  $copy(s: any): void { this.ph_node.$set(s.ph_node); this.htup = s.htup; this.orderbyvals = s.orderbyvals; this.orderbynulls = s.orderbynulls; }
  $clear(): void { this.ph_node.$zero(); this.htup = null; this.orderbyvals = null; this.orderbynulls = null; }
  static at(p: ReorderTuple, i: number): ReorderTuple { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["ph_node", 0, "obj", 0, () => pairingheap_node], ["htup", 24, "ptr", 0], ["orderbyvals", 32, "ptr", 0], ["orderbynulls", 40, "ptr", 0]];
}

/** For error reports. */
const $c = 'nodeIndexscan.c';

// INTERFACE ROUTINES
//   ExecIndexScan      scans a relation using an index
//   IndexNext        retrieve next tuple using index
//   IndexNextWithReorder  same, but recheck ORDER BY expressions
//   ExecInitIndexScan    creates and initializes state info.
//   ExecReScanIndexScan    rescans the indexed relation.
//   ExecEndIndexScan    releases all storage.
//   ExecIndexMarkPos    marks scan position.
//   ExecIndexRestrPos    restores scan position.
//   ExecIndexScanEstimate  estimates DSM space needed for parallel index scan
//   ExecIndexScanInitializeDSM initialize DSM for parallel indexscan
//   ExecIndexScanReInitializeDSM reinitialize DSM for fresh scan
//   ExecIndexScanInitializeWorker attach to DSM info in parallel worker

// When an ordering operator is used, tuples fetched from the index that
// need to be reordered are queued in a pairing heap, as ReorderTuples.

/**
 *   IndexNext
 *
 *   Retrieve a tuple from the IndexScan node's currentRelation
 *   using the index specified in the IndexScanState information.
 */
export function IndexNext(node: IndexScanState): TupleTableSlot {
  let estate: EState = null;
  let econtext: ExprContext = null;
  let direction: ScanDirection = 0;
  let scandesc: IndexScanDescData = null;
  let slot: TupleTableSlot = null;
  // extract necessary information from index scan node
  estate = node.state;
  // Determine which direction to scan the index in based on the plan's scan
  // direction and the current direction of execution.
  direction = (estate.es_direction | 0) * ((node.plan as any as IndexScan).indexorderdir | 0) >>> 0;
  scandesc = node.iss_ScanDesc;
  econtext = node.ps_ExprContext;
  slot = node.ss_ScanTupleSlot;
  if (scandesc === null) {
    // We reach here if the index scan is not parallel, or if we're
    // serially executing an index scan that was planned to be parallel.
    scandesc = index_beginscan(node.ss_currentRelation, node.iss_RelationDesc, estate.es_snapshot, node.iss_Instrument, node.iss_NumScanKeys, node.iss_NumOrderByKeys, (ScanRelIsReadOnly(node) ? SO_HINT_REL_READ_ONLY : SO_NONE) >>> 0);
    node.iss_ScanDesc = scandesc;
    // If no run-time keys to calculate or they are ready, go ahead and
    // pass the scankeys to the index AM.
    if (node.iss_NumRuntimeKeys === 0 || node.iss_RuntimeKeysReady) {
      index_rescan(scandesc, node.iss_ScanKeys, node.iss_NumScanKeys, node.iss_OrderByKeys, node.iss_NumOrderByKeys);
    }
  }
  // ok, now that we have what we need, fetch the next tuple.
  while (index_getnext_slot(scandesc, direction, slot)) {
    CHECK_FOR_INTERRUPTS();
    // If the index was lossy, we have to recheck the index quals using
    // the fetched tuple.
    if (scandesc.xs_recheck) {
      econtext.ecxt_scantuple = slot;
      if (!ExecQualAndReset(node.indexqualorig, econtext)) {
        // Fails recheck, so drop it and loop back for another
        if (node.instrument) {
          node.instrument.nfiltered2 += 1;
        }
        continue;
      }
    }
    return slot;
  }
  // if we get here it means the index scan failed so we are at the end of
  // the scan..
  node.iss_ReachedEnd = true;
  return ExecClearTuple(slot);
}

/**
 *   IndexNextWithReorder
 *
 *   Like IndexNext, but this version can also re-check ORDER BY
 *   expressions, and reorder the tuples as necessary.
 */
export function IndexNextWithReorder(node: IndexScanState): TupleTableSlot {
  let estate: EState = null;
  let econtext: ExprContext = null;
  let scandesc: IndexScanDescData = null;
  let slot: TupleTableSlot = null;
  let topmost: ReorderTuple = null;
  let was_exact: boolean = false;
  let lastfetched_vals: Arr<Datum> = null;
  let lastfetched_nulls: Arr<boolean> = null;
  let cmp: number = 0;
  estate = node.state;
  // Only forward scan is supported with reordering.  Note: we can get away
  // with just Asserting here because the system will not try to run the
  // plan backwards if ExecSupportsBackwardScan() says it won't work.
  // Currently, that is guaranteed because no index AMs support both
  // amcanorderbyop and amcanbackward; if any ever do,
  // ExecSupportsBackwardScan() will need to consider indexorderbys
  // explicitly.
  scandesc = node.iss_ScanDesc;
  econtext = node.ps_ExprContext;
  slot = node.ss_ScanTupleSlot;
  if (scandesc === null) {
    // We reach here if the index scan is not parallel, or if we're
    // serially executing an index scan that was planned to be parallel.
    scandesc = index_beginscan(node.ss_currentRelation, node.iss_RelationDesc, estate.es_snapshot, node.iss_Instrument, node.iss_NumScanKeys, node.iss_NumOrderByKeys, (ScanRelIsReadOnly(node) ? SO_HINT_REL_READ_ONLY : SO_NONE) >>> 0);
    node.iss_ScanDesc = scandesc;
    // If no run-time keys to calculate or they are ready, go ahead and
    // pass the scankeys to the index AM.
    if (node.iss_NumRuntimeKeys === 0 || node.iss_RuntimeKeysReady) {
      index_rescan(scandesc, node.iss_ScanKeys, node.iss_NumScanKeys, node.iss_OrderByKeys, node.iss_NumOrderByKeys);
    }
  }
  loop: for (;;) {
    CHECK_FOR_INTERRUPTS();
    // Check the reorder queue first.  If the topmost tuple in the queue
    // has an ORDER BY value smaller than (or equal to) the value last
    // returned by the index, we can return it now.
    if (node.iss_ReorderQueue.ph_root !== null) {
      topmost = containerOf(pairingheap_first(node.iss_ReorderQueue), ReorderTuple, 0);
      if (node.iss_ReachedEnd || cmp_orderbyvals(topmost.orderbyvals, topmost.orderbynulls, scandesc.xs_orderbyvals, scandesc.xs_orderbynulls, node) <= 0) {
        let tuple: HeapTupleData = null;
        tuple = reorderqueue_pop(node);
        // Pass 'true', as the tuple in the queue is a palloc'd copy
        ExecForceStoreHeapTuple(tuple, slot, true);
        return slot;
      }
    } else if (node.iss_ReachedEnd) {
      // Queue is empty, and no more tuples from index.  We're done.
      return ExecClearTuple(slot);
    }
    next_indextuple$again: for (;;) {
      // Fetch next tuple from the index.
      if (!index_getnext_slot(scandesc, ForwardScanDirection, slot)) {
        // No more tuples from the index.  But we still need to drain any
        // remaining tuples from the queue before we're done.
        node.iss_ReachedEnd = true;
        continue loop;
      }
      // If the index was lossy, we have to recheck the index quals and
      // ORDER BY expressions using the fetched tuple.
      if (scandesc.xs_recheck) {
        econtext.ecxt_scantuple = slot;
        if (!ExecQualAndReset(node.indexqualorig, econtext)) {
          // Fails recheck, so drop it and loop back for another
          if (node.instrument) {
            node.instrument.nfiltered2 += 1;
          }
          // allow this loop to be cancellable
          CHECK_FOR_INTERRUPTS();
          continue next_indextuple$again;
        }
      }
      if (scandesc.xs_recheckorderby) {
        econtext.ecxt_scantuple = slot;
        MemoryContextReset(econtext.ecxt_per_tuple_memory);
        EvalOrderByExpressions(node, econtext);
        // Was the ORDER BY value returned by the index accurate?  The
        // recheck flag means that the index can return inaccurate values,
        // but then again, the value returned for any particular tuple
        // could also be exactly correct.  Compare the value returned by
        // the index with the recalculated value.  (If the value returned
        // by the index happened to be exact right, we can often avoid
        // pushing the tuple to the queue, just to pop it back out again.)
        cmp = cmp_orderbyvals(node.iss_OrderByValues, node.iss_OrderByNulls, scandesc.xs_orderbyvals, scandesc.xs_orderbynulls, node);
        if (cmp < 0) {
          throw elog(21, $c, 317, 'IndexNextWithReorder')("index returned tuples in wrong order");
        } else if (cmp === 0) {
          was_exact = true;
        } else {
          was_exact = false;
        }
        lastfetched_vals = node.iss_OrderByValues;
        lastfetched_nulls = node.iss_OrderByNulls;
      } else {
        was_exact = true;
        lastfetched_vals = scandesc.xs_orderbyvals;
        lastfetched_nulls = scandesc.xs_orderbynulls;
      }
      // Can we return this tuple immediately, or does it need to be pushed
      // to the reorder queue?  If the ORDER BY expression values returned
      // by the index were inaccurate, we can't return it yet, because the
      // next tuple from the index might need to come before this one. Also,
      // we can't return it yet if there are any smaller tuples in the queue
      // already.
      if (!was_exact || topmost !== null && cmp_orderbyvals(lastfetched_vals, lastfetched_nulls, topmost.orderbyvals, topmost.orderbynulls, node) > 0) {
        // Put this tuple to the queue
        reorderqueue_push(node, slot, lastfetched_vals, lastfetched_nulls);
        continue loop;
      } else {
        // Can return this tuple immediately.
        return slot;
      }
      break;
    }
  }
  // if we get here it means the index scan failed so we are at the end of
  // the scan..
  return ExecClearTuple(slot);
}

/** Calculate the expressions in the ORDER BY clause, based on the heap tuple. */
export function EvalOrderByExpressions(node: IndexScanState, econtext: ExprContext): void {
  let i: number = 0;
  let l: ListCell = null;
  let oldContext: MemoryContextData = null;
  oldContext = MemoryContextSwitchTo(econtext.ecxt_per_tuple_memory);
  i = 0;
  for (let l__state = { l: node.indexorderbyorig, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const orderby: ExprState = l.ptr_value;
    node.iss_OrderByValues[i] = ExecEvalExpr(orderby, econtext, subArr(node.iss_OrderByNulls, i));
    i++;
  }
  MemoryContextSwitchTo(oldContext);
}

/** IndexRecheck -- access method routine to recheck a tuple in EvalPlanQual */
export function IndexRecheck(node: IndexScanState, slot: TupleTableSlot): boolean {
  let econtext: ExprContext = null;
  // extract necessary information from index scan node
  econtext = node.ps_ExprContext;
  // Does the tuple meet the indexqual condition?
  econtext.ecxt_scantuple = slot;
  return ExecQualAndReset(node.indexqualorig, econtext);
}

/** Compare ORDER BY expression values. */
export function cmp_orderbyvals(adist: Arr<Datum>, anulls: Arr<boolean>, bdist: Arr<Datum>, bnulls: Arr<boolean>, node: IndexScanState): number {
  let i: number = 0;
  let result: number = 0;
  for (i = 0; i < node.iss_NumOrderByKeys; i++) {
    const ssup: SortSupportData = SortSupportData.at(node.iss_SortSupport, i);
    // Handle nulls.  We only need to support NULLS LAST ordering, because
    // match_pathkeys_to_index() doesn't consider indexorderby
    // implementation otherwise.
    if (anulls[i] && !bnulls[i]) {
      return 1;
    } else if (!anulls[i] && bnulls[i]) {
      return -1;
    } else if (anulls[i] && bnulls[i]) {
      return 0;
    }
    result = ssup.comparator(adist[i], bdist[i], ssup);
    if (result !== 0) {
      return result;
    }
  }
  return 0;
}

/**
 * Pairing heap provides getting topmost (greatest) element while KNN provides
 * ascending sort.  That's why we invert the sort order.
 */
export function reorderqueue_cmp(a: pairingheap_node, b: pairingheap_node, arg: any): number {
  const rta: ReorderTuple = containerOf(a, ReorderTuple, 0);
  const rtb: ReorderTuple = containerOf(b, ReorderTuple, 0);
  const node: IndexScanState = arg;
  // exchange argument order to invert the sort order
  return cmp_orderbyvals(rtb.orderbyvals, rtb.orderbynulls, rta.orderbyvals, rta.orderbynulls, node);
}

/** Helper function to push a tuple to the reorder queue. */
export function reorderqueue_push(node: IndexScanState, slot: TupleTableSlot, orderbyvals: Arr<Datum>, orderbynulls: Arr<boolean>): void {
  const scandesc: IndexScanDescData = node.iss_ScanDesc;
  const estate: EState = node.state;
  const oldContext: MemoryContextData = MemoryContextSwitchTo(estate.es_query_cxt);
  let rt: ReorderTuple = null;
  let i: number = 0;
  rt = new ReorderTuple();
  rt.htup = ExecCopySlotHeapTuple(slot);
  rt.orderbyvals = newArray<Datum>(scandesc.numberOfOrderBys, 0);
  rt.orderbynulls = newArray(scandesc.numberOfOrderBys, false);
  for (i = 0; i < node.iss_NumOrderByKeys; i++) {
    if (!orderbynulls[i]) {
      rt.orderbyvals[i] = datumCopy(orderbyvals[i], node.iss_OrderByTypByVals[i], node.iss_OrderByTypLens[i]);
    } else {
      rt.orderbyvals[i] = 0;
    }
    rt.orderbynulls[i] = orderbynulls[i];
  }
  pairingheap_add(node.iss_ReorderQueue, rt.ph_node);
  MemoryContextSwitchTo(oldContext);
}

/** Helper function to pop the next tuple from the reorder queue. */
export function reorderqueue_pop(node: IndexScanState): HeapTupleData {
  let result: HeapTupleData = null;
  let topmost: ReorderTuple = null;
  let i: number = 0;
  topmost = containerOf(pairingheap_remove_first(node.iss_ReorderQueue), ReorderTuple, 0);
  result = topmost.htup;
  for (i = 0; i < node.iss_NumOrderByKeys; i++) {
    if (!node.iss_OrderByTypByVals[i] && !topmost.orderbynulls[i]) {
      pfree(DatumGetPointer(topmost.orderbyvals[i]));
    }
  }
  pfree(topmost.orderbyvals);
  pfree(typed(topmost.orderbynulls, "bool"));
  pfree(topmost);
  return result;
}

/** ExecIndexScan(node) */
export function ExecIndexScan(pstate: PlanState): TupleTableSlot {
  const node: IndexScanState = pstate as any as IndexScanState;
  // If we have runtime keys and they've not already been set up, do it now.
  if (node.iss_NumRuntimeKeys !== 0 && !node.iss_RuntimeKeysReady) {
    ExecReScan(node);
  }
  if (node.iss_NumOrderByKeys > 0) {
    return ExecScan(node, IndexNextWithReorder as any, IndexRecheck as any);
  } else {
    return ExecScan(node, IndexNext as any, IndexRecheck as any);
  }
}

/**
 *   ExecReScanIndexScan(node)
 *
 *   Recalculates the values of any scan keys whose value depends on
 *   information known at runtime, then rescans the indexed relation.
 *
 *   Updating the scan key was formerly done separately in
 *   ExecUpdateIndexScanKeys. Integrating it into ReScan makes
 *   rescans of indices and relations/general streams more uniform.
 */
export function ExecReScanIndexScan(node: IndexScanState): void {
  // If we are doing runtime key calculations (ie, any of the index key
  // values weren't simple Consts), compute the new key values.  But first,
  // reset the context so we don't leak memory as each outer tuple is
  // scanned.  Note this assumes that we will recalculate *all* runtime keys
  // on each call.
  if (node.iss_NumRuntimeKeys !== 0) {
    const econtext: ExprContext = node.iss_RuntimeContext;
    MemoryContextReset(econtext.ecxt_per_tuple_memory);
    ExecIndexEvalRuntimeKeys(econtext, node.iss_RuntimeKeys, node.iss_NumRuntimeKeys);
  }
  node.iss_RuntimeKeysReady = true;
  // flush the reorder queue
  if (node.iss_ReorderQueue) {
    let tuple: HeapTupleData = null;
    while (node.iss_ReorderQueue.ph_root !== null) {
      tuple = reorderqueue_pop(node);
      heap_freetuple(tuple);
    }
  }
  // reset index scan
  if (node.iss_ScanDesc) {
    index_rescan(node.iss_ScanDesc, node.iss_ScanKeys, node.iss_NumScanKeys, node.iss_OrderByKeys, node.iss_NumOrderByKeys);
  }
  node.iss_ReachedEnd = false;
  ExecScanReScan(node);
}

/**
 * ExecIndexEvalRuntimeKeys
 *   Evaluate any runtime key values, and update the scankeys.
 */
export function ExecIndexEvalRuntimeKeys(econtext: ExprContext, runtimeKeys: IndexRuntimeKeyInfo, numRuntimeKeys: number): void {
  let j: number = 0;
  let oldContext: MemoryContextData = null;
  // We want to keep the key values in per-tuple memory
  oldContext = MemoryContextSwitchTo(econtext.ecxt_per_tuple_memory);
  for (j = 0; j < numRuntimeKeys; j++) {
    const scan_key: ScanKeyData = IndexRuntimeKeyInfo.at(runtimeKeys, j).scan_key;
    const key_expr: ExprState = IndexRuntimeKeyInfo.at(runtimeKeys, j).key_expr;
    let scanvalue: Datum = 0;
    const isNull = [false];
    // For each run-time key, extract the run-time expression and evaluate
    // it with respect to the current context.  We then stick the result
    // into the proper scan key.
    //
    // Note: the result of the eval could be a pass-by-ref value that's
    // stored in some outer scan's tuple, not in
    // econtext->ecxt_per_tuple_memory.  We assume that the outer tuple
    // will stay put throughout our scan.  If this is wrong, we could copy
    // the result into our context explicitly, but I think that's not
    // necessary.
    //
    // It's also entirely possible that the result of the eval is a
    // toasted value.  In this case we should forcibly detoast it, to
    // avoid repeat detoastings each time the value is examined by an
    // index support function.
    scanvalue = ExecEvalExpr(key_expr, econtext, isNull);
    if (isNull[0]) {
      scan_key.sk_argument = scanvalue;
      scan_key.sk_flags |= SK_ISNULL;
    } else {
      if (IndexRuntimeKeyInfo.at(runtimeKeys, j).key_toastable) {
        scanvalue = pg_detoast_datum(DatumGetPointer(scanvalue)) ?? 0;
      }
      scan_key.sk_argument = scanvalue;
      scan_key.sk_flags &= ~SK_ISNULL;
    }
  }
  MemoryContextSwitchTo(oldContext);
}

/**
 * ExecIndexEvalArrayKeys
 *   Evaluate any array key values, and set up to iterate through arrays.
 *
 * Returns true if there are array elements to consider; false means there
 * is at least one null or empty array, so no match is possible.  On true
 * result, the scankeys are initialized with the first elements of the arrays.
 */
export function ExecIndexEvalArrayKeys(econtext: ExprContext, arrayKeys: IndexArrayKeyInfo, numArrayKeys: number): boolean {
  let result: boolean = true;
  let j: number = 0;
  let oldContext: MemoryContextData = null;
  // We want to keep the arrays in per-tuple memory
  oldContext = MemoryContextSwitchTo(econtext.ecxt_per_tuple_memory);
  for (j = 0; j < numArrayKeys; j++) {
    const scan_key: ScanKeyData = IndexArrayKeyInfo.at(arrayKeys, j).scan_key;
    const array_expr: ExprState = IndexArrayKeyInfo.at(arrayKeys, j).array_expr;
    let arraydatum: Datum = 0;
    const isNull = [false];
    let arrayval: ArrayType = null;
    const elmlen = [0];
    const elmbyval = [false];
    const elmalign = byteBox(0);
    const num_elems = [0];
    const elem_values = [null] as Arr<Arr<Datum>>;
    const elem_nulls = [null] as Arr<Arr<boolean>>;
    // Compute and deconstruct the array expression. (Notes in
    // ExecIndexEvalRuntimeKeys() apply here too.)
    arraydatum = ExecEvalExpr(array_expr, econtext, isNull);
    if (isNull[0]) {
      result = false;
      break;
      // no point in evaluating more
    }
    arrayval = ArrayType.of(pg_detoast_datum(DatumGetPointer(arraydatum)));
    // We could cache this data, but not clear it's worth it
    get_typlenbyvalalign(arrayval.elemtype, elmlen, elmbyval, elmalign);
    deconstruct_array(arrayval, arrayval.elemtype, elmlen[0], elmbyval[0], elmalign.$m.i8[elmalign.$o], elem_values, elem_nulls, num_elems);
    if (num_elems[0] <= 0) {
      result = false;
      break;
      // no point in evaluating more
    }
    // Note: we expect the previous array data, if any, to be
    // automatically freed by resetting the per-tuple context; hence no
    // pfree's here.
    IndexArrayKeyInfo.at(arrayKeys, j).elem_values = elem_values[0];
    IndexArrayKeyInfo.at(arrayKeys, j).elem_nulls = elem_nulls[0];
    IndexArrayKeyInfo.at(arrayKeys, j).num_elems = num_elems[0];
    scan_key.sk_argument = elem_values[0][0];
    if (elem_nulls[0][0]) {
      scan_key.sk_flags |= SK_ISNULL;
    } else {
      scan_key.sk_flags &= ~SK_ISNULL;
    }
    IndexArrayKeyInfo.at(arrayKeys, j).next_elem = 1;
  }
  MemoryContextSwitchTo(oldContext);
  return result;
}

/**
 * ExecIndexAdvanceArrayKeys
 *   Advance to the next set of array key values, if any.
 *
 * Returns true if there is another set of values to consider, false if not.
 * On true result, the scankeys are initialized with the next set of values.
 */
export function ExecIndexAdvanceArrayKeys(arrayKeys: IndexArrayKeyInfo, numArrayKeys: number): boolean {
  let found: boolean = false;
  let j: number = 0;
  // Note we advance the rightmost array key most quickly, since it will
  // correspond to the lowest-order index column among the available
  // qualifications.  This is hypothesized to result in better locality of
  // access in the index.
  for (j = numArrayKeys - 1; j >= 0; j--) {
    const scan_key: ScanKeyData = IndexArrayKeyInfo.at(arrayKeys, j).scan_key;
    let next_elem: number = IndexArrayKeyInfo.at(arrayKeys, j).next_elem;
    const num_elems: number = IndexArrayKeyInfo.at(arrayKeys, j).num_elems;
    const elem_values: Arr<Datum> = IndexArrayKeyInfo.at(arrayKeys, j).elem_values;
    const elem_nulls: Arr<boolean> = IndexArrayKeyInfo.at(arrayKeys, j).elem_nulls;
    if (next_elem >= num_elems) {
      next_elem = 0;
      found = false; // need to advance next array key
    } else {
      found = true;
    }
    scan_key.sk_argument = elem_values[next_elem];
    if (elem_nulls[next_elem]) {
      scan_key.sk_flags |= SK_ISNULL;
    } else {
      scan_key.sk_flags &= ~SK_ISNULL;
    }
    IndexArrayKeyInfo.at(arrayKeys, j).next_elem = next_elem + 1;
    if (found) {
      break;
    }
  }
  return found;
}

/** ExecEndIndexScan */
export function ExecEndIndexScan(node: IndexScanState): void {
  let indexRelationDesc: RelationData = null;
  let indexScanDesc: IndexScanDescData = null;
  // extract information from the node
  indexRelationDesc = node.iss_RelationDesc;
  indexScanDesc = node.iss_ScanDesc;
  // When ending a parallel worker, copy the statistics gathered by the
  // worker back into shared memory so that it can be picked up by the main
  // process to report in EXPLAIN ANALYZE
  if (node.iss_SharedInfo !== null && ParallelWorkerNumber >= 0) {
    let winstrument: IndexScanInstrumentation = null;
    winstrument = IndexScanInstrumentation.at(node.iss_SharedInfo.winstrument, ParallelWorkerNumber);
    // We have to accumulate the stats rather than performing a memcpy.
    // When a Gather/GatherMerge node finishes it will perform planner
    // shutdown on the workers.  On rescan it will spin up new workers
    // which will have a new IndexOnlyScanState and zeroed stats.
    winstrument.nsearches = BigInt.asUintN(64, winstrument.nsearches + node.iss_Instrument.nsearches);
  }
  // close the index relation (no-op if we didn't open it)
  if (indexScanDesc) {
    index_endscan(indexScanDesc);
  }
  if (indexRelationDesc) {
    index_close(indexRelationDesc, NoLock);
  }
}

/**
 *   ExecIndexMarkPos
 *
 * Note: we assume that no caller attempts to set a mark before having read
 * at least one tuple.  Otherwise, iss_ScanDesc might still be NULL.
 */
export function ExecIndexMarkPos(node: IndexScanState): void {
  const estate: EState = node.state;
  const epqstate: EPQState = estate.es_epq_active;
  if (epqstate !== null) {
    // We are inside an EvalPlanQual recheck.  If a test tuple exists for
    // this relation, then we shouldn't access the index at all.  We would
    // instead need to save, and later restore, the state of the
    // relsubs_done flag, so that re-fetching the test tuple is possible.
    // However, given the assumption that no caller sets a mark at the
    // start of the scan, we can only get here with relsubs_done[i]
    // already set, and so no state need be saved.
    const scanrelid: Index = (node.plan as any as Scan).scanrelid;
    if (epqstate.relsubs_slot[(scanrelid - 1) >>> 0] !== null || epqstate.relsubs_rowmark[(scanrelid - 1) >>> 0] !== null) {
      // Verify the claim above
      if (!epqstate.relsubs_done[(scanrelid - 1) >>> 0]) {
        throw elog(21, $c, 864, 'ExecIndexMarkPos')("unexpected ExecIndexMarkPos call in EPQ recheck");
      }
      return;
    }
  }
  index_markpos(node.iss_ScanDesc);
}

/** ExecIndexRestrPos */
export function ExecIndexRestrPos(node: IndexScanState): void {
  const estate: EState = node.state;
  const epqstate: EPQState = estate.es_epq_active;
  if (estate.es_epq_active !== null) {
    // See comments in ExecIndexMarkPos
    const scanrelid: Index = (node.plan as any as Scan).scanrelid;
    if (epqstate.relsubs_slot[(scanrelid - 1) >>> 0] !== null || epqstate.relsubs_rowmark[(scanrelid - 1) >>> 0] !== null) {
      // Verify the claim above
      if (!epqstate.relsubs_done[(scanrelid - 1) >>> 0]) {
        throw elog(21, $c, 893, 'ExecIndexRestrPos')("unexpected ExecIndexRestrPos call in EPQ recheck");
      }
      return;
    }
  }
  index_restrpos(node.iss_ScanDesc);
}

/**
 *   ExecInitIndexScan
 *
 *   Initializes the index scan's state information, creates
 *   scan keys, and opens the base and index relations.
 *
 *   Note: index scans have 2 sets of state information because
 *       we have to keep track of the base relation and the
 *       index relation.
 */
export function ExecInitIndexScan(node: IndexScan, estate: EState, eflags: number): IndexScanState {
  let indexstate: IndexScanState = null;
  let currentRelation: RelationData = null;
  let lockmode: LOCKMODE = 0;
  // create state structure
  indexstate = makeNode(IndexScanState, T_IndexScanState);
  indexstate.plan = node;
  indexstate.state = estate;
  indexstate.ExecProcNode = ExecIndexScan;
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, indexstate);
  // open the scan relation
  currentRelation = ExecOpenScanRelation(estate, node.scanrelid, eflags);
  indexstate.ss_currentRelation = currentRelation;
  indexstate.ss_currentScanDesc = null; // no heap scan here
  // get the scan type from the relation descriptor.
  ExecInitScanTupleSlot(estate, indexstate, currentRelation.rd_att, table_slot_callbacks(currentRelation), TTS_FLAG_OBEYS_NOT_NULL_CONSTRAINTS);
  // Initialize result type and projection.
  ExecInitResultTypeTL(indexstate);
  ExecAssignScanProjectionInfo(indexstate);
  // initialize child expressions
  //
  // Note: we don't initialize all of the indexqual expression, only the
  // sub-parts corresponding to runtime keys (see below).  Likewise for
  // indexorderby, if any.  But the indexqualorig expression is always
  // initialized even though it will only be used in some uncommon cases ---
  // would be nice to improve that.  (Problem is that any SubPlans present
  // in the expression must be found now...)
  indexstate.qual = ExecInitQual(node.qual, indexstate);
  indexstate.indexqualorig = ExecInitQual(node.indexqualorig, indexstate);
  indexstate.indexorderbyorig = ExecInitExprList(node.indexorderbyorig, indexstate);
  // If we are just doing EXPLAIN (ie, aren't going to run the plan), stop
  // here.  This allows an index-advisor plugin to EXPLAIN a plan containing
  // references to nonexistent indexes.
  if (eflags & EXEC_FLAG_EXPLAIN_ONLY) {
    return indexstate;
  }
  // Set up instrumentation of index scans if requested
  if (estate.es_instrument) {
    indexstate.iss_Instrument = IndexScanInstrumentation.palloc();
  }
  // Open the index relation.
  lockmode = exec_rt_fetch(node.scanrelid, estate).rellockmode;
  indexstate.iss_RelationDesc = index_open(node.indexid, lockmode);
  // Initialize index-specific scan state
  indexstate.iss_RuntimeKeysReady = false;
  indexstate.iss_RuntimeKeys = null;
  indexstate.iss_NumRuntimeKeys = 0;
  // build the index scan keys from the index qualification
  ExecIndexBuildScanKeys(indexstate, indexstate.iss_RelationDesc, node.indexqual, false, indexstate.iss_ScanKeys$, indexstate.iss_NumScanKeys$, indexstate.iss_RuntimeKeys$, indexstate.iss_NumRuntimeKeys$, null, null);
  // no ArrayKeys
  // any ORDER BY exprs have to be turned into scankeys in the same way
  ExecIndexBuildScanKeys(indexstate, indexstate.iss_RelationDesc, node.indexorderby, true, indexstate.iss_OrderByKeys$, indexstate.iss_NumOrderByKeys$, indexstate.iss_RuntimeKeys$, indexstate.iss_NumRuntimeKeys$, null, null);
  // no ArrayKeys
  // Initialize sort support, if we need to re-check ORDER BY exprs
  if (indexstate.iss_NumOrderByKeys > 0) {
    const numOrderByKeys: number = indexstate.iss_NumOrderByKeys;
    let i: number = 0;
    let lco: ListCell = null;
    let lcx: ListCell = null;
    // Prepare sort support, and look up the data type for each ORDER BY
    // expression.
    indexstate.iss_SortSupport = allocObjs(SortSupportData, numOrderByKeys);
    indexstate.iss_OrderByTypByVals = newArray(numOrderByKeys, false);
    indexstate.iss_OrderByTypLens = numbers(Int16Array, numOrderByKeys);
    i = 0;
    for (let lco__state = { l1: node.indexorderbyops, l2: node.indexorderbyorig, i: 0 } as ForBothState; (lco = lco__state.l1 !== null && lco__state.i < lco__state.l1.length ? ListCell.at(lco__state.l1.elements, lco__state.i) : null, lcx = lco__state.l2 !== null && lco__state.i < lco__state.l2.length ? ListCell.at(lco__state.l2.elements, lco__state.i) : null, lco !== null && lcx !== null); lco__state.i++) {
      const orderbyop: Oid = lco.oid_value;
      const orderbyexpr: Node = lcx.ptr_value;
      const orderbyType: Oid = exprType(orderbyexpr);
      const orderbyColl: Oid = exprCollation(orderbyexpr);
      const orderbysort: SortSupportData = SortSupportData.at(indexstate.iss_SortSupport, i);
      // Initialize sort support
      orderbysort.ssup_cxt = CurrentMemoryContext;
      orderbysort.ssup_collation = orderbyColl;
      // See cmp_orderbyvals() comments on NULLS LAST
      orderbysort.ssup_nulls_first = false;
      // ssup_attno is unused here and elsewhere
      orderbysort.ssup_attno = 0;
      // No abbreviation
      orderbysort.abbreviate = false;
      PrepareSortSupportFromOrderingOp(orderbyop, orderbysort);
      get_typlenbyval(orderbyType, subArr(indexstate.iss_OrderByTypLens, i), subArr(indexstate.iss_OrderByTypByVals, i));
      i++;
    }
    // allocate arrays to hold the re-calculated distances
    indexstate.iss_OrderByValues = newArray<Datum>(numOrderByKeys, 0);
    indexstate.iss_OrderByNulls = newArray(numOrderByKeys, false);
    // and initialize the reorder queue
    indexstate.iss_ReorderQueue = pairingheap_allocate(reorderqueue_cmp, indexstate);
  }
  // If we have runtime keys, we need an ExprContext to evaluate them. The
  // node's standard context won't do because we want to reset that context
  // for every tuple.  So, build another context just like the other one...
  // -tgl 7/11/00
  if (indexstate.iss_NumRuntimeKeys !== 0) {
    const stdecontext: ExprContext = indexstate.ps_ExprContext;
    ExecAssignExprContext(estate, indexstate);
    indexstate.iss_RuntimeContext = indexstate.ps_ExprContext;
    indexstate.ps_ExprContext = stdecontext;
  } else {
    indexstate.iss_RuntimeContext = null;
  }
  // all done.
  return indexstate;
}

/**
 * ExecIndexBuildScanKeys
 *   Build the index scan keys from the index qualification expressions
 *
 * The index quals are passed to the index AM in the form of a ScanKey array.
 * This routine sets up the ScanKeys, fills in all constant fields of the
 * ScanKeys, and prepares information about the keys that have non-constant
 * comparison values.  We divide index qual expressions into five types:
 *
 * 1. Simple operator with constant comparison value ("indexkey op constant").
 * For these, we just fill in a ScanKey containing the constant value.
 *
 * 2. Simple operator with non-constant value ("indexkey op expression").
 * For these, we create a ScanKey with everything filled in except the
 * expression value, and set up an IndexRuntimeKeyInfo struct to drive
 * evaluation of the expression at the right times.
 *
 * 3. RowCompareExpr ("(indexkey, indexkey, ...) op (expr, expr, ...)").
 * For these, we create a header ScanKey plus a subsidiary ScanKey array,
 * as specified in access/skey.h.  The elements of the row comparison
 * can have either constant or non-constant comparison values.
 *
 * 4. ScalarArrayOpExpr ("indexkey op ANY (array-expression)").  If the index
 * supports amsearcharray, we handle these the same as simple operators,
 * setting the SK_SEARCHARRAY flag to tell the AM to handle them.  Otherwise,
 * we create a ScanKey with everything filled in except the comparison value,
 * and set up an IndexArrayKeyInfo struct to drive processing of the qual.
 * (Note that if we use an IndexArrayKeyInfo struct, the array expression is
 * always treated as requiring runtime evaluation, even if it's a constant.)
 *
 * 5. NullTest ("indexkey IS NULL/IS NOT NULL").  We just fill in the
 * ScanKey properly.
 *
 * This code is also used to prepare ORDER BY expressions for amcanorderbyop
 * indexes.  The behavior is exactly the same, except that we have to look up
 * the operator differently.  Note that only cases 1 and 2 are currently
 * possible for ORDER BY.
 *
 * Input params are:
 *
 * planstate: executor state node we are working for
 * index: the index we are building scan keys for
 * quals: indexquals (or indexorderbys) expressions
 * isorderby: true if processing ORDER BY exprs, false if processing quals
 * *runtimeKeys: ptr to pre-existing IndexRuntimeKeyInfos, or NULL if none
 * *numRuntimeKeys: number of pre-existing runtime keys
 *
 * Output params are:
 *
 * *scanKeys: receives ptr to array of ScanKeys
 * *numScanKeys: receives number of scankeys
 * *runtimeKeys: receives ptr to array of IndexRuntimeKeyInfos, or NULL if none
 * *numRuntimeKeys: receives number of runtime keys
 * *arrayKeys: receives ptr to array of IndexArrayKeyInfos, or NULL if none
 * *numArrayKeys: receives number of array keys
 *
 * Caller may pass NULL for arrayKeys and numArrayKeys to indicate that
 * IndexArrayKeyInfos are not supported.
 */
export function ExecIndexBuildScanKeys(planstate: PlanState, index: RelationData, quals: List, isorderby: boolean, scanKeys: Arr<ScanKeyData>, numScanKeys: Arr<number>, runtimeKeys: Arr<IndexRuntimeKeyInfo>, numRuntimeKeys: Arr<number>, arrayKeys: Arr<IndexArrayKeyInfo>, numArrayKeys: Arr<number>): void {
  let qual_cell: ListCell = null;
  let scan_keys: ScanKeyData = null;
  let runtime_keys: IndexRuntimeKeyInfo = null;
  let array_keys: IndexArrayKeyInfo = null;
  let n_scan_keys: number = 0;
  let n_runtime_keys: number = 0;
  let max_runtime_keys: number = 0;
  let n_array_keys: number = 0;
  let j: number = 0;
  // Allocate array for ScanKey structs: one per qual
  n_scan_keys = list_length(quals);
  scan_keys = allocObjs(ScanKeyData, n_scan_keys);
  // runtime_keys array is dynamically resized as needed.  We handle it this
  // way so that the same runtime keys array can be shared between
  // indexquals and indexorderbys, which will be processed in separate calls
  // of this function.  Caller must be sure to pass in NULL/0 for first
  // call.
  runtime_keys = runtimeKeys[0];
  n_runtime_keys = max_runtime_keys = numRuntimeKeys[0];
  // Allocate array_keys as large as it could possibly need to be
  array_keys = allocObjs(IndexArrayKeyInfo, n_scan_keys);
  n_array_keys = 0;
  // for each opclause in the given qual, convert the opclause into a single
  // scan key
  j = 0;
  for (let qual_cell__state = { l: quals, i: 0 } as ForEachState; qual_cell__state.l !== null && qual_cell__state.i < qual_cell__state.l.length ? (qual_cell = ListCell.at(qual_cell__state.l.elements, qual_cell__state.i), 1) : (qual_cell = null, 0); qual_cell__state.i++) {
    const clause: Expr = qual_cell.ptr_value;
    const this_scan_key: ScanKeyData = ScanKeyData.at(scan_keys, j++);
    let opno: Oid = 0; // operator's OID
    let opfuncid: RegProcedure = 0; // operator proc id used in scan
    let opfamily: Oid = 0; // opfamily of index column
    const op_strategy = [0]; // operator's strategy number
    const op_lefttype = [0]; // operator's declared input types
    const op_righttype = [0];
    let leftop: Expr = null; // expr on lhs of operator
    let rightop: Expr = null; // expr on rhs ...
    let varattno: AttrNumber = 0; // att number used in scan
    let indnkeyatts: number = 0;
    indnkeyatts = index.rd_index.indnkeyatts;
    if ((clause as any as Node).type === T_OpExpr) {
      // indexkey op const or indexkey op expression
      let flags: number = 0;
      let scanvalue: Datum = 0;
      opno = (clause as any as OpExpr).opno;
      opfuncid = (clause as any as OpExpr).opfuncid;
      // leftop should be the index key Var, possibly relabeled
      leftop = get_leftop(clause) as any as Expr;
      if (leftop !== null && (leftop as any as Node).type === T_RelabelType) {
        leftop = (leftop as any as RelabelType).arg;
      }
      if (!((leftop as any as Node).type === T_Var && (leftop as any as Var).varno === INDEX_VAR)) {
        throw elog(21, $c, 1244, 'ExecIndexBuildScanKeys')("indexqual doesn't have key on left side");
      }
      varattno = (leftop as any as Var).varattno;
      if (varattno < 1 || varattno > indnkeyatts) {
        throw elog(21, $c, 1248, 'ExecIndexBuildScanKeys')("bogus index qualification");
      }
      // We have to look up the operator's strategy number.  This
      // provides a cross-check that the operator does match the index.
      opfamily = index.rd_opfamily[varattno - 1];
      get_op_opfamily_properties(opno, opfamily, isorderby, op_strategy, op_lefttype, op_righttype);
      if (isorderby) {
        flags |= SK_ORDER_BY;
      }
      // rightop is the constant or variable comparison value
      rightop = get_rightop(clause) as any as Expr;
      if (rightop !== null && (rightop as any as Node).type === T_RelabelType) {
        rightop = (rightop as any as RelabelType).arg;
      }
      if ((rightop as any as Node).type === T_Const) {
        // OK, simple constant comparison value
        scanvalue = (rightop as any as Const).constvalue;
        if ((rightop as any as Const).constisnull) {
          flags |= SK_ISNULL;
        }
      } else {
        // Need to treat this one as a runtime key
        if (n_runtime_keys >= max_runtime_keys) {
          if (max_runtime_keys === 0) {
            max_runtime_keys = 8;
            runtime_keys = allocObjs(IndexRuntimeKeyInfo, max_runtime_keys);
          } else {
            max_runtime_keys = max_runtime_keys * 2;
            runtime_keys = reallocOf(runtime_keys, IndexRuntimeKeyInfo, max_runtime_keys * IndexRuntimeKeyInfo.$size);
          }
        }
        IndexRuntimeKeyInfo.at(runtime_keys, n_runtime_keys).scan_key = this_scan_key;
        IndexRuntimeKeyInfo.at(runtime_keys, n_runtime_keys).key_expr = ExecInitExpr(rightop, planstate);
        IndexRuntimeKeyInfo.at(runtime_keys, n_runtime_keys).key_toastable = get_typstorage(op_righttype[0]) !== 112 /* 'p' */;
        n_runtime_keys++;
        scanvalue = 0;
      }
      // initialize the scan key's fields appropriately
      ScanKeyEntryInitialize(this_scan_key, flags, varattno, op_strategy[0] & 0xffff, op_righttype[0], (clause as any as OpExpr).inputcollid, opfuncid, scanvalue);
      // attribute number to scan
      // op's strategy
      // strategy subtype
      // collation
      // reg proc to use
      // constant
    } else if ((clause as any as Node).type === T_RowCompareExpr) {
      // (indexkey, indexkey, ...) op (expression, expression, ...)
      const rc: RowCompareExpr = clause as any as RowCompareExpr;
      let first_sub_key: ScanKeyData = null;
      let n_sub_key: number = 0;
      let largs_cell: ListCell = null;
      let rargs_cell: ListCell = null;
      let opnos_cell: ListCell = null;
      let collids_cell: ListCell = null;
      first_sub_key = allocObjs(ScanKeyData, list_length(rc.opnos));
      n_sub_key = 0;
      // Scan RowCompare columns and generate subsidiary ScanKey items
      for (let largs_cell__state = { l1: rc.largs, l2: rc.rargs, l3: rc.opnos, l4: rc.inputcollids, i: 0 } as ForFourState; (largs_cell = largs_cell__state.l1 !== null && largs_cell__state.i < largs_cell__state.l1.length ? ListCell.at(largs_cell__state.l1.elements, largs_cell__state.i) : null, rargs_cell = largs_cell__state.l2 !== null && largs_cell__state.i < largs_cell__state.l2.length ? ListCell.at(largs_cell__state.l2.elements, largs_cell__state.i) : null, opnos_cell = largs_cell__state.l3 !== null && largs_cell__state.i < largs_cell__state.l3.length ? ListCell.at(largs_cell__state.l3.elements, largs_cell__state.i) : null, collids_cell = largs_cell__state.l4 !== null && largs_cell__state.i < largs_cell__state.l4.length ? ListCell.at(largs_cell__state.l4.elements, largs_cell__state.i) : null, largs_cell !== null && rargs_cell !== null && opnos_cell !== null && collids_cell !== null); largs_cell__state.i++) {
        const this_sub_key: ScanKeyData = ScanKeyData.at(first_sub_key, n_sub_key);
        let flags: number = SK_ROW_MEMBER;
        let scanvalue: Datum = 0;
        let inputcollation: Oid = 0;
        leftop = largs_cell.ptr_value;
        rightop = rargs_cell.ptr_value;
        opno = opnos_cell.oid_value;
        inputcollation = collids_cell.oid_value;
        // leftop should be the index key Var, possibly relabeled
        if (leftop !== null && (leftop as any as Node).type === T_RelabelType) {
          leftop = (leftop as any as RelabelType).arg;
        }
        if (!((leftop as any as Node).type === T_Var && (leftop as any as Var).varno === INDEX_VAR)) {
          throw elog(21, $c, 1361, 'ExecIndexBuildScanKeys')("indexqual doesn't have key on left side");
        }
        varattno = (leftop as any as Var).varattno;
        // We have to look up the operator's associated support
        // function
        if (!index.rd_indam.amcanorder || varattno < 1 || varattno > indnkeyatts) {
          throw elog(21, $c, 1371, 'ExecIndexBuildScanKeys')("bogus RowCompare index qualification");
        }
        opfamily = index.rd_opfamily[varattno - 1];
        get_op_opfamily_properties(opno, opfamily, isorderby, op_strategy, op_lefttype, op_righttype);
        if (op_strategy[0] >>> 0 !== rc.cmptype) {
          throw elog(21, $c, 1380, 'ExecIndexBuildScanKeys')("RowCompare index qualification contains wrong operator");
        }
        opfuncid = get_opfamily_proc(opfamily, op_lefttype[0], op_righttype[0], BTORDER_PROC);
        if (opfuncid === 0) {
          throw elog(21, $c, 1387, 'ExecIndexBuildScanKeys')("missing support function %d(%u,%u) in opfamily %u", 1, op_lefttype[0], op_righttype[0], opfamily);
        }
        // rightop is the constant or variable comparison value
        if (rightop !== null && (rightop as any as Node).type === T_RelabelType) {
          rightop = (rightop as any as RelabelType).arg;
        }
        if ((rightop as any as Node).type === T_Const) {
          // OK, simple constant comparison value
          scanvalue = (rightop as any as Const).constvalue;
          if ((rightop as any as Const).constisnull) {
            flags |= SK_ISNULL;
          }
        } else {
          // Need to treat this one as a runtime key
          if (n_runtime_keys >= max_runtime_keys) {
            if (max_runtime_keys === 0) {
              max_runtime_keys = 8;
              runtime_keys = allocObjs(IndexRuntimeKeyInfo, max_runtime_keys);
            } else {
              max_runtime_keys = max_runtime_keys * 2;
              runtime_keys = reallocOf(runtime_keys, IndexRuntimeKeyInfo, max_runtime_keys * IndexRuntimeKeyInfo.$size);
            }
          }
          IndexRuntimeKeyInfo.at(runtime_keys, n_runtime_keys).scan_key = this_sub_key;
          IndexRuntimeKeyInfo.at(runtime_keys, n_runtime_keys).key_expr = ExecInitExpr(rightop, planstate);
          IndexRuntimeKeyInfo.at(runtime_keys, n_runtime_keys).key_toastable = get_typstorage(op_righttype[0]) !== 112 /* 'p' */;
          n_runtime_keys++;
          scanvalue = 0;
        }
        // initialize the subsidiary scan key's fields appropriately
        ScanKeyEntryInitialize(this_sub_key, flags, varattno, op_strategy[0] & 0xffff, op_righttype[0], inputcollation, opfuncid, scanvalue);
        // attribute number
        // op's strategy
        // strategy subtype
        // collation
        // reg proc to use
        // constant
        n_sub_key++;
      }
      // Mark the last subsidiary scankey correctly
      ScanKeyData.at(first_sub_key, n_sub_key - 1).sk_flags |= SK_ROW_END;
      // We don't use ScanKeyEntryInitialize for the header because it
      // isn't going to contain a valid sk_func pointer.
      this_scan_key.$zero();
      this_scan_key.sk_flags = SK_ROW_HEADER;
      this_scan_key.sk_attno = first_sub_key.sk_attno;
      this_scan_key.sk_strategy = rc.cmptype & 0xffff;
      // sk_subtype, sk_collation, sk_func not used in a header
      this_scan_key.sk_argument = first_sub_key ?? 0;
    } else if ((clause as any as Node).type === T_ScalarArrayOpExpr) {
      // indexkey op ANY (array-expression)
      const saop: ScalarArrayOpExpr = clause as any as ScalarArrayOpExpr;
      let flags: number = 0;
      let scanvalue: Datum = 0;
      opno = saop.opno;
      opfuncid = saop.opfuncid;
      // leftop should be the index key Var, possibly relabeled
      leftop = list_nth_cell(saop.args, 0).ptr_value;
      if (leftop !== null && (leftop as any as Node).type === T_RelabelType) {
        leftop = (leftop as any as RelabelType).arg;
      }
      if (!((leftop as any as Node).type === T_Var && (leftop as any as Var).varno === INDEX_VAR)) {
        throw elog(21, $c, 1485, 'ExecIndexBuildScanKeys')("indexqual doesn't have key on left side");
      }
      varattno = (leftop as any as Var).varattno;
      if (varattno < 1 || varattno > indnkeyatts) {
        throw elog(21, $c, 1489, 'ExecIndexBuildScanKeys')("bogus index qualification");
      }
      // We have to look up the operator's strategy number.  This
      // provides a cross-check that the operator does match the index.
      opfamily = index.rd_opfamily[varattno - 1];
      get_op_opfamily_properties(opno, opfamily, isorderby, op_strategy, op_lefttype, op_righttype);
      // rightop is the constant or variable array value
      rightop = list_nth_cell(saop.args, 1).ptr_value;
      if (rightop !== null && (rightop as any as Node).type === T_RelabelType) {
        rightop = (rightop as any as RelabelType).arg;
      }
      if (index.rd_indam.amsearcharray) {
        // Index AM will handle this like a simple operator
        flags |= SK_SEARCHARRAY;
        if ((rightop as any as Node).type === T_Const) {
          // OK, simple constant comparison value
          scanvalue = (rightop as any as Const).constvalue;
          if ((rightop as any as Const).constisnull) {
            flags |= SK_ISNULL;
          }
        } else {
          // Need to treat this one as a runtime key
          if (n_runtime_keys >= max_runtime_keys) {
            if (max_runtime_keys === 0) {
              max_runtime_keys = 8;
              runtime_keys = allocObjs(IndexRuntimeKeyInfo, max_runtime_keys);
            } else {
              max_runtime_keys = max_runtime_keys * 2;
              runtime_keys = reallocOf(runtime_keys, IndexRuntimeKeyInfo, max_runtime_keys * IndexRuntimeKeyInfo.$size);
            }
          }
          IndexRuntimeKeyInfo.at(runtime_keys, n_runtime_keys).scan_key = this_scan_key;
          IndexRuntimeKeyInfo.at(runtime_keys, n_runtime_keys).key_expr = ExecInitExpr(rightop, planstate);
          // Careful here: the runtime expression is not of
          // op_righttype, but rather is an array of same; so
          // TypeIsToastable() isn't helpful.  However, we can
          // assume that all array types are toastable.
          IndexRuntimeKeyInfo.at(runtime_keys, n_runtime_keys).key_toastable = true;
          n_runtime_keys++;
          scanvalue = 0;
        }
      } else {
        // Executor has to expand the array value
        IndexArrayKeyInfo.at(array_keys, n_array_keys).scan_key = this_scan_key;
        IndexArrayKeyInfo.at(array_keys, n_array_keys).array_expr = ExecInitExpr(rightop, planstate);
        // the remaining fields were zeroed by palloc0
        n_array_keys++;
        scanvalue = 0;
      }
      // initialize the scan key's fields appropriately
      ScanKeyEntryInitialize(this_scan_key, flags, varattno, op_strategy[0] & 0xffff, op_righttype[0], saop.inputcollid, opfuncid, scanvalue);
      // attribute number to scan
      // op's strategy
      // strategy subtype
      // collation
      // reg proc to use
      // constant
    } else if ((clause as any as Node).type === T_NullTest) {
      // indexkey IS NULL or indexkey IS NOT NULL
      const ntest: NullTest = clause as any as NullTest;
      let flags: number = 0;
      // argument should be the index key Var, possibly relabeled
      leftop = ntest.arg;
      if (leftop !== null && (leftop as any as Node).type === T_RelabelType) {
        leftop = (leftop as any as RelabelType).arg;
      }
      if (!((leftop as any as Node).type === T_Var && (leftop as any as Var).varno === INDEX_VAR)) {
        throw elog(21, $c, 1599, 'ExecIndexBuildScanKeys')("NullTest indexqual has wrong key");
      }
      varattno = (leftop as any as Var).varattno;
      // initialize the scan key's fields appropriately
      switch (ntest.nulltesttype) {
        case IS_NULL:
          flags = SK_ISNULL | SK_SEARCHNULL;
          break;
        case IS_NOT_NULL:
          flags = SK_ISNULL | SK_SEARCHNOTNULL;
          break;
        default:
          throw elog(21, $c, 1615, 'ExecIndexBuildScanKeys')("unrecognized nulltesttype: %d", ntest.nulltesttype | 0);
          flags = 0; // keep compiler quiet
          break;
      }
      ScanKeyEntryInitialize(this_scan_key, flags, varattno, InvalidStrategy, InvalidOid, InvalidOid, InvalidOid, 0);
      // attribute number to scan
      // no strategy
      // no strategy subtype
      // no collation
      // no reg proc for this
      // constant
    } else {
      throw elog(21, $c, 1631, 'ExecIndexBuildScanKeys')("unsupported indexqual type: %d", (clause as any as Node).type | 0);
    }
  }
  // Get rid of any unused arrays
  if (n_array_keys === 0) {
    pfree(array_keys);
    array_keys = null;
  }
  // Return info to our caller.
  scanKeys[0] = scan_keys;
  numScanKeys[0] = n_scan_keys;
  runtimeKeys[0] = runtime_keys;
  numRuntimeKeys[0] = n_runtime_keys;
  if (arrayKeys) {
    arrayKeys[0] = array_keys;
    numArrayKeys[0] = n_array_keys;
  } else if (n_array_keys !== 0) {
    throw elog(21, $c, 1657, 'ExecIndexBuildScanKeys')("ScalarArrayOpExpr index qual found where not allowed");
  }
}

// Parallel Scan Support

/**
 *   ExecIndexScanEstimate
 *
 *   Compute the amount of space we'll need in the parallel
 *   query DSM, and inform pcxt->estimator about our needs.
 */
export function ExecIndexScanEstimate(node: IndexScanState, pcxt: ParallelContext): void {
  const estate: EState = node.state;
  node.iss_PscanLen = index_parallelscan_estimate(node.iss_RelationDesc, node.iss_NumScanKeys, node.iss_NumOrderByKeys, estate.es_snapshot);
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(node.iss_PscanLen + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
}

/**
 *   ExecIndexScanInitializeDSM
 *
 *   Set up a parallel index scan descriptor.
 */
export function ExecIndexScanInitializeDSM(node: IndexScanState, pcxt: ParallelContext): void {
  const estate: EState = node.state;
  let piscan: ParallelIndexScanDescData = null;
  piscan = ParallelIndexScanDescData.of(shm_toc_allocate(pcxt.toc, node.iss_PscanLen));
  index_parallelscan_initialize(node.ss_currentRelation, node.iss_RelationDesc, estate.es_snapshot, piscan);
  shm_toc_insert(pcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id)), piscan);
  node.iss_ScanDesc = index_beginscan_parallel(node.ss_currentRelation, node.iss_RelationDesc, node.iss_Instrument, node.iss_NumScanKeys, node.iss_NumOrderByKeys, piscan, (ScanRelIsReadOnly(node) ? SO_HINT_REL_READ_ONLY : SO_NONE) >>> 0);
  // If no run-time keys to calculate or they are ready, go ahead and pass
  // the scankeys to the index AM.
  if (node.iss_NumRuntimeKeys === 0 || node.iss_RuntimeKeysReady) {
    index_rescan(node.iss_ScanDesc, node.iss_ScanKeys, node.iss_NumScanKeys, node.iss_OrderByKeys, node.iss_NumOrderByKeys);
  }
}

/**
 *   ExecIndexScanReInitializeDSM
 *
 *   Reset shared state before beginning a fresh scan.
 */
export function ExecIndexScanReInitializeDSM(node: IndexScanState, pcxt: ParallelContext): void {
  index_parallelrescan(node.iss_ScanDesc);
}

/**
 *   ExecIndexScanInitializeWorker
 *
 *   Copy relevant information from TOC into planstate.
 */
export function ExecIndexScanInitializeWorker(node: IndexScanState, pwcxt: ParallelWorkerContext): void {
  let piscan: ParallelIndexScanDescData = null;
  piscan = ParallelIndexScanDescData.of(shm_toc_lookup(pwcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id)), false));
  node.iss_ScanDesc = index_beginscan_parallel(node.ss_currentRelation, node.iss_RelationDesc, node.iss_Instrument, node.iss_NumScanKeys, node.iss_NumOrderByKeys, piscan, (ScanRelIsReadOnly(node) ? SO_HINT_REL_READ_ONLY : SO_NONE) >>> 0);
  // If no run-time keys to calculate or they are ready, go ahead and pass
  // the scankeys to the index AM.
  if (node.iss_NumRuntimeKeys === 0 || node.iss_RuntimeKeysReady) {
    index_rescan(node.iss_ScanDesc, node.iss_ScanKeys, node.iss_NumScanKeys, node.iss_OrderByKeys, node.iss_NumOrderByKeys);
  }
}

/**
 * Compute the amount of space we'll need for the shared instrumentation and
 * inform pcxt->estimator.
 */
export function ExecIndexScanInstrumentEstimate(node: IndexScanState, pcxt: ParallelContext): void {
  let size: number = 0;
  if (node.instrument === null || pcxt.nworkers === 0) {
    return;
  }
  // This size calculation is trivial enough that we don't bother saving it
  // in the IndexScanState. We'll recalculate the needed size in
  // ExecIndexScanInstrumentInitDSM().
  size = add_size(8 /* winstrument */, mul_size(pcxt.nworkers, IndexScanInstrumentation.$size));
  pcxt.estimator.space_for_chunks = add_size(pcxt.estimator.space_for_chunks, alignDown(size + 31, 32));
  pcxt.estimator.number_of_keys = add_size(pcxt.estimator.number_of_keys, 1);
}

/** Set up parallel index scan instrumentation. */
export function ExecIndexScanInstrumentInitDSM(node: IndexScanState, pcxt: ParallelContext): void {
  let size: number = 0;
  if (node.instrument === null || pcxt.nworkers === 0) {
    return;
  }
  size = add_size(8 /* winstrument */, mul_size(pcxt.nworkers, IndexScanInstrumentation.$size));
  node.iss_SharedInfo = SharedIndexScanInstrumentation.of(shm_toc_allocate(pcxt.toc, size));
  // Each per-worker area must start out as zeroes
  memset(node.iss_SharedInfo, 0, size);
  node.iss_SharedInfo.num_workers = pcxt.nworkers;
  shm_toc_insert(pcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id) + PARALLEL_KEY_SCAN_INSTRUMENT_OFFSET), node.iss_SharedInfo);
}

/** Look up and save the location of the shared instrumentation. */
export function ExecIndexScanInstrumentInitWorker(node: IndexScanState, pwcxt: ParallelWorkerContext): void {
  if (node.instrument === null) {
    return;
  }
  node.iss_SharedInfo = SharedIndexScanInstrumentation.of(shm_toc_lookup(pwcxt.toc, BigInt.asUintN(64, BigInt(node.plan.plan_node_id) + PARALLEL_KEY_SCAN_INSTRUMENT_OFFSET), false));
}

/**
 * ExecIndexScanRetrieveInstrumentation
 *
 *   Transfer index scan statistics from DSM to private memory.
 */
export function ExecIndexScanRetrieveInstrumentation(node: IndexScanState): void {
  const SharedInfo: SharedIndexScanInstrumentation = node.iss_SharedInfo;
  let size: number = 0;
  if (SharedInfo === null) {
    return;
  }
  // Create a copy of SharedInfo in backend-local memory
  size = 8 /* winstrument */ + SharedInfo.num_workers * IndexScanInstrumentation.$size;
  node.iss_SharedInfo = SharedIndexScanInstrumentation.palloc(size);
  memcpy(node.iss_SharedInfo, SharedInfo, size);
}

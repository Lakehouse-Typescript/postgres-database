// nodeTidscan.c
//   Routines to support direct tid scans of relations
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeTidscan.c
import { table_slot_callbacks, table_tuple_get_latest_tid } from '../access/table/tableam.ts';
import { execCurrentOf } from './execCurrent.ts';
import { ExecInitExpr, ExecInitQual } from './execExpr.ts';
import { ExecAssignScanProjectionInfo, ExecScan, ExecScanReScan } from './execScan.ts';
import { ExecInitResultTypeTL, ExecInitScanTupleSlot } from './execTuples.ts';
import { ExecAssignExprContext, ExecOpenScanRelation } from './execUtils.ts';
import { lappend } from '../nodes/list.ts';
import { deconstruct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { BackwardScanDirection } from '../../include/access/sdir.ts';
import { table_beginscan_tid, table_endscan, table_rescan, table_tuple_fetch_row_version, table_tuple_tid_valid } from '../../include/access/tableam.inline.ts';
import { TIDOID } from '../../include/catalog/pg_type_d.ts';
import { ExecEvalExprSwitchContext } from '../../include/executor/executor.inline.ts';
import { TTS_FLAG_OBEYS_NOT_NULL_CONSTRAINTS } from '../../include/executor/tuptable.ts';
import { ExecClearTuple } from '../../include/executor/tuptable.inline.ts';
import { TidScanState } from '../../include/nodes/execnodes.ts';
import { get_leftop, get_rightop, is_opclause } from '../../include/nodes/nodeFuncs.inline.ts';
import { T_CurrentOfExpr, T_ScalarArrayOpExpr, T_TidScanState, T_Var } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber } from '../../include/storage/itemptr.inline.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { Arr, Datum, Layout, Struct, elemAt, makeNode, reallocOf, setPlain, sizeof } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { bsearch } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { pg_qsort, qunique } from '../../runtime/sort.ts';
import type { TableScanDescData } from '../../include/access/relscan.ts';
import type { ScanDirection } from '../../include/access/sdir.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, ExprState, PlanState } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ForEachState } from '../../include/nodes/pg_list.ts';
import type { TidScan } from '../../include/nodes/plannodes.ts';
import type { CurrentOfExpr, Expr, ScalarArrayOpExpr, Var } from '../../include/nodes/primnodes.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { OffsetNumber } from '../../include/storage/off.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { SnapshotData } from '../../include/utils/snapshot.ts';

/** one element in tss_tidexprs */
export class TidExpr extends Struct {
  /** ExprState for a TID-yielding subexpr */
  exprstate: ExprState = null;
  /** if true, it yields tid[] not just tid */
  isarray: boolean = false;
  /** alternatively, we can have CURRENT OF */
  cexpr: CurrentOfExpr = null;
  $copy(s: any): void { this.exprstate = s.exprstate; this.isarray = s.isarray; this.cexpr = s.cexpr; }
  $clear(): void { this.exprstate = null; this.isarray = false; this.cexpr = null; }
  static at(p: TidExpr, i: number): TidExpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["exprstate", 0, "ptr", 0], ["isarray", 8, "bool", 0], ["cexpr", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'nodeTidscan.c';

// INTERFACE ROUTINES
//
//   ExecTidScan      scans a relation using tids
//   ExecInitTidScan    creates and initializes state info.
//   ExecReScanTidScan  rescans the tid relation.
//   ExecEndTidScan    releases all storage.

// It's sufficient to check varattno to identify the CTID variable, as any
// Var in the relation scan qual must be for our table.  (Even if it's a
// parameterized scan referencing some other table's CTID, the other table's
// Var would have become a Param by the time it gets here.)

// one element in tss_tidexprs

// ExprState for a TID-yielding subexpr

// if true, it yields tid[] not just tid

// alternatively, we can have CURRENT OF

/**
 * Extract the qual subexpressions that yield TIDs to search for,
 * and compile them into ExprStates if they're ordinary expressions.
 *
 * CURRENT OF is a special case that we can't compile usefully;
 * just drop it into the TidExpr list as-is.
 */
export function TidExprListCreate(tidstate: TidScanState): void {
  const node: TidScan = tidstate.plan as any as TidScan;
  let l: ListCell = null;
  tidstate.tss_tidexprs = null;
  tidstate.tss_isCurrentOf = false;
  for (let l__state = { l: node.tidquals, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const expr: Expr = l.ptr_value;
    const tidexpr: TidExpr = new TidExpr();
    if (is_opclause(expr)) {
      let arg1: Node = null;
      let arg2: Node = null;
      arg1 = get_leftop(expr);
      arg2 = get_rightop(expr);
      if (arg1 !== null && arg1.type === T_Var && (arg1 as any as Var).varattno === -1) {
        tidexpr.exprstate = ExecInitExpr(arg2 as any as Expr, tidstate);
      } else if (arg2 !== null && arg2.type === T_Var && (arg2 as any as Var).varattno === -1) {
        tidexpr.exprstate = ExecInitExpr(arg1 as any as Expr, tidstate);
      } else {
        throw elog(21, $c, 97, 'TidExprListCreate')("could not identify CTID variable");
      }
      tidexpr.isarray = false;
    } else if (expr !== null && (expr as any as Node).type === T_ScalarArrayOpExpr) {
      const saex: ScalarArrayOpExpr = expr as any as ScalarArrayOpExpr;
      tidexpr.exprstate = ExecInitExpr(list_nth_cell(saex.args, 1).ptr_value, tidstate);
      tidexpr.isarray = true;
    } else if (expr !== null && (expr as any as Node).type === T_CurrentOfExpr) {
      const cexpr: CurrentOfExpr = expr as any as CurrentOfExpr;
      tidexpr.cexpr = cexpr;
      tidstate.tss_isCurrentOf = true;
    } else {
      throw elog(21, $c, 117, 'TidExprListCreate')("could not identify CTID expression");
    }
    tidstate.tss_tidexprs = lappend(tidstate.tss_tidexprs, tidexpr);
  }
  // CurrentOfExpr could never appear OR'd with something else
}

/**
 * Compute the list of TIDs to be visited, by evaluating the expressions
 * for them.
 *
 * (The result is actually an array, not a list.)
 */
export function TidListEval(tidstate: TidScanState): void {
  const econtext: ExprContext = tidstate.ps_ExprContext;
  let scan: TableScanDescData = null;
  let tidList: ItemPointerData = null;
  let numAllocTids: number = 0;
  let numTids: number = 0;
  let l: ListCell = null;
  // Start scan on-demand - initializing a scan isn't free (e.g. heap stats
  // the size of the table), so it makes sense to delay that until needed -
  // the node might never get executed.
  if (tidstate.ss_currentScanDesc === null) {
    tidstate.ss_currentScanDesc = table_beginscan_tid(tidstate.ss_currentRelation, tidstate.state.es_snapshot);
  }
  scan = tidstate.ss_currentScanDesc;
  // We initialize the array with enough slots for the case that all quals
  // are simple OpExprs or CurrentOfExprs.  If there are any
  // ScalarArrayOpExprs, we may have to enlarge the array.
  numAllocTids = list_length(tidstate.tss_tidexprs);
  tidList = ItemPointerData.palloc(numAllocTids * sizeof(ItemPointerData));
  numTids = 0;
  for (let l__state = { l: tidstate.tss_tidexprs, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tidexpr: TidExpr = l.ptr_value;
    let itemptr: ItemPointerData = null;
    const isNull = [false];
    if (tidexpr.exprstate !== null && !tidexpr.isarray) {
      itemptr = ItemPointerData.of(DatumGetPointer(ExecEvalExprSwitchContext(tidexpr.exprstate, econtext, isNull)));
      if (isNull[0]) {
        continue;
      }
      // We silently discard any TIDs that the AM considers invalid
      // (E.g. for heap, they could be out of range at the time of scan
      // start.  Since we hold at least AccessShareLock on the table, it
      // won't be possible for someone to truncate away the blocks we
      // intend to visit.).
      if (!table_tuple_tid_valid(scan, itemptr)) {
        continue;
      }
      if (numTids >= numAllocTids) {
        numAllocTids = numAllocTids * 2;
        tidList = reallocOf(tidList, ItemPointerData, numAllocTids * sizeof(ItemPointerData));
      }
      setPlain(ItemPointerData.at(tidList, numTids++), itemptr, 6);
    } else if (tidexpr.exprstate !== null && tidexpr.isarray) {
      let arraydatum: Datum = 0;
      let itemarray: ArrayType = null;
      const ipdatums = [null] as Arr<Arr<Datum>>;
      const ipnulls = [null] as Arr<Arr<boolean>>;
      const ndatums = [0];
      let i: number = 0;
      arraydatum = ExecEvalExprSwitchContext(tidexpr.exprstate, econtext, isNull);
      if (isNull[0]) {
        continue;
      }
      itemarray = ArrayType.of(pg_detoast_datum(DatumGetPointer(arraydatum)));
      deconstruct_array_builtin(itemarray, TIDOID, ipdatums, ipnulls, ndatums);
      if (numTids + ndatums[0] > numAllocTids) {
        numAllocTids = numTids + ndatums[0];
        tidList = reallocOf(tidList, ItemPointerData, numAllocTids * sizeof(ItemPointerData));
      }
      for (i = 0; i < ndatums[0]; i++) {
        if (ipnulls[0][i]) {
          continue;
        }
        itemptr = ItemPointerData.of(DatumGetPointer(ipdatums[0][i]));
        if (!table_tuple_tid_valid(scan, itemptr)) {
          continue;
        }
        setPlain(ItemPointerData.at(tidList, numTids++), itemptr, 6);
      }
      pfree(ipdatums[0]);
      pfree(ipnulls[0]);
    } else {
      const cursor_tid = ItemPointerData.alloc();
      if (execCurrentOf(tidexpr.cexpr, econtext, tidstate.ss_currentRelation.rd_id, cursor_tid)) {
        if (numTids >= numAllocTids) {
          numAllocTids = numAllocTids * 2;
          tidList = reallocOf(tidList, ItemPointerData, numAllocTids * sizeof(ItemPointerData));
        }
        setPlain(ItemPointerData.at(tidList, numTids++), cursor_tid, 6);
      }
    }
  }
  // Sort the array of TIDs into order, and eliminate duplicates.
  // Eliminating duplicates is necessary since we want OR semantics across
  // the list.  Sorting makes it easier to detect duplicates, and as a bonus
  // ensures that we will visit the heap in the most efficient way.
  if (numTids > 1) {
    // CurrentOfExpr could never appear OR'd with something else
    pg_qsort(tidList, numTids, sizeof(ItemPointerData), itemptr_comparator);
    numTids = qunique(tidList, numTids, sizeof(ItemPointerData), itemptr_comparator) | 0;
  }
  tidstate.tss_TidList = tidList;
  tidstate.tss_NumTids = numTids;
  tidstate.tss_TidPtr = -1;
}

/** qsort comparator for ItemPointerData items */
export function itemptr_comparator(a: any, b: any): number {
  const ipa: ItemPointerData = ItemPointerData.of(a);
  const ipb: ItemPointerData = ItemPointerData.of(b);
  const ba: BlockNumber = ItemPointerGetBlockNumber(ipa);
  const bb: BlockNumber = ItemPointerGetBlockNumber(ipb);
  const oa: OffsetNumber = ItemPointerGetOffsetNumber(ipa);
  const ob: OffsetNumber = ItemPointerGetOffsetNumber(ipb);
  if (ba < bb) {
    return -1;
  }
  if (ba > bb) {
    return 1;
  }
  if (oa < ob) {
    return -1;
  }
  if (oa > ob) {
    return 1;
  }
  return 0;
}

/**
 *   TidNext
 *
 *   Retrieve a tuple from the TidScan node's currentRelation
 *   using the tids in the TidScanState information.
 */
export function TidNext(node: TidScanState): TupleTableSlot {
  let estate: EState = null;
  let direction: ScanDirection = 0;
  let snapshot: SnapshotData = null;
  let scan: TableScanDescData = null;
  let heapRelation: RelationData = null;
  let slot: TupleTableSlot = null;
  let tidList: ItemPointerData = null;
  let numTids: number = 0;
  let bBackward: boolean = false;
  // extract necessary information from tid scan node
  estate = node.state;
  direction = estate.es_direction;
  snapshot = estate.es_snapshot;
  heapRelation = node.ss_currentRelation;
  slot = node.ss_ScanTupleSlot;
  // First time through, compute the list of TIDs to be visited
  if (node.tss_TidList === null) {
    TidListEval(node);
  }
  scan = node.ss_currentScanDesc;
  tidList = node.tss_TidList;
  numTids = node.tss_NumTids;
  // Initialize or advance scan position, depending on direction.
  bBackward = (direction | 0) === BackwardScanDirection;
  if (bBackward) {
    if (node.tss_TidPtr < 0) {
      // initialize for backward scan
      node.tss_TidPtr = numTids - 1;
    } else {
      node.tss_TidPtr--;
    }
  } else {
    if (node.tss_TidPtr < 0) {
      // initialize for forward scan
      node.tss_TidPtr = 0;
    } else {
      node.tss_TidPtr++;
    }
  }
  while (node.tss_TidPtr >= 0 && node.tss_TidPtr < numTids) {
    const tid = setPlain(ItemPointerData.alloc(), ItemPointerData.at(tidList, node.tss_TidPtr), 6);
    // For WHERE CURRENT OF, the tuple retrieved from the cursor might
    // since have been updated; if so, we should fetch the version that is
    // current according to our snapshot.
    if (node.tss_isCurrentOf) {
      table_tuple_get_latest_tid(scan, tid);
    }
    if (table_tuple_fetch_row_version(heapRelation, tid, snapshot, slot)) {
      return slot;
    }
    // Bad TID or failed snapshot qual; try next
    if (bBackward) {
      node.tss_TidPtr--;
    } else {
      node.tss_TidPtr++;
    }
    CHECK_FOR_INTERRUPTS();
  }
  // if we get here it means the tid scan failed so we are at the end of the
  // scan..
  return ExecClearTuple(slot);
}

/** TidRecheck -- access method routine to recheck a tuple in EvalPlanQual */
export function TidRecheck(node: TidScanState, slot: TupleTableSlot): boolean {
  let match: ItemPointerData = null;
  // WHERE CURRENT OF always intends to resolve to the latest tuple
  if (node.tss_isCurrentOf) {
    return true;
  }
  if (node.tss_TidList === null) {
    TidListEval(node);
  }
  // Binary search the TidList to see if this ctid is mentioned and return
  // true if it is.
  match = ItemPointerData.of(bsearch(slot.tts_tid, node.tss_TidList, node.tss_NumTids, sizeof(ItemPointerData), itemptr_comparator));
  return match !== null;
}

/**
 *   ExecTidScan(node)
 *
 *   Scans the relation using tids and returns
 *      the next qualifying tuple in the direction specified.
 *   We call the ExecScan() routine and pass it the appropriate
 *   access method functions.
 *
 *   Conditions:
 *     -- the "cursor" maintained by the AMI is positioned at the tuple
 *      returned previously.
 *
 *   Initial States:
 *     -- the relation indicated is opened for scanning so that the
 *      "cursor" is positioned before the first qualifying tuple.
 *     -- tss_TidPtr is -1.
 */
export function ExecTidScan(pstate: PlanState): TupleTableSlot {
  const node: TidScanState = pstate as any as TidScanState;
  return ExecScan(node, TidNext as any, TidRecheck as any);
}

/** ExecReScanTidScan(node) */
export function ExecReScanTidScan(node: TidScanState): void {
  if (node.tss_TidList) {
    pfree(node.tss_TidList);
  }
  node.tss_TidList = null;
  node.tss_NumTids = 0;
  node.tss_TidPtr = -1;
  // not really necessary, but seems good form
  if (node.ss_currentScanDesc) {
    table_rescan(node.ss_currentScanDesc, null);
  }
  ExecScanReScan(node);
}

/**
 *   ExecEndTidScan
 *
 *   Releases any storage allocated through C routines.
 *   Returns nothing.
 */
export function ExecEndTidScan(node: TidScanState): void {
  if (node.ss_currentScanDesc) {
    table_endscan(node.ss_currentScanDesc);
  }
}

/**
 *   ExecInitTidScan
 *
 *   Initializes the tid scan's state information, creates
 *   scan keys, and opens the base and tid relations.
 *
 *   Parameters:
 *     node: TidScan node produced by the planner.
 *     estate: the execution state initialized in InitPlan.
 */
export function ExecInitTidScan(node: TidScan, estate: EState, eflags: number): TidScanState {
  let tidstate: TidScanState = null;
  let currentRelation: RelationData = null;
  // create state structure
  tidstate = makeNode(TidScanState, T_TidScanState);
  tidstate.plan = node;
  tidstate.state = estate;
  tidstate.ExecProcNode = ExecTidScan;
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, tidstate);
  // mark tid list as not computed yet
  tidstate.tss_TidList = null;
  tidstate.tss_NumTids = 0;
  tidstate.tss_TidPtr = -1;
  // open the scan relation
  currentRelation = ExecOpenScanRelation(estate, node.scanrelid, eflags);
  tidstate.ss_currentRelation = currentRelation;
  tidstate.ss_currentScanDesc = null; // no heap scan here
  // get the scan type from the relation descriptor.
  ExecInitScanTupleSlot(estate, tidstate, currentRelation.rd_att, table_slot_callbacks(currentRelation), TTS_FLAG_OBEYS_NOT_NULL_CONSTRAINTS);
  // Initialize result type and projection.
  ExecInitResultTypeTL(tidstate);
  ExecAssignScanProjectionInfo(tidstate);
  // initialize child expressions
  tidstate.qual = ExecInitQual(node.qual, tidstate);
  TidExprListCreate(tidstate);
  // all done.
  return tidstate;
}

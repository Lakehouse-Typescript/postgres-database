import { ExecReScan } from '../../backend/executor/execAmi.ts';
import { MemoryContextReset } from '../../backend/utils/mmgr/mcxt.ts';
import { TTS_FLAG_EMPTY } from './tuptable.ts';
import { ExecClearTuple, slot_getattr } from './tuptable.inline.ts';
import { list_nth } from '../nodes/pg_list.inline.ts';
import { MemoryContextSwitchTo } from '../utils/palloc.inline.ts';
import { Arr, Datum, toInt16 } from '../../runtime/c.ts';
import { DatumGetBool } from '../../runtime/datum.ts';
import type { AttrNumber } from '../access/attnum.ts';
import type { MinimalTupleData } from '../access/htup_details.ts';
import type { Index } from '../c.ts';
import type { TupleTableSlot } from './tuptable.ts';
import type { EState, ExprContext, ExprState, PlanState, ProjectionInfo, TupleHashEntryData, TupleHashTableData } from '../nodes/execnodes.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { RangeTblEntry } from '../nodes/parsenodes.ts';

/** Return size of the hash bucket. Useful for estimating memory usage. */
export function TupleHashEntrySize(): number {
  return 16;
}

/** Return tuple from hash entry. */
export function TupleHashEntryGetTuple(entry: TupleHashEntryData): MinimalTupleData {
  return entry.firstTuple;
}

/**
 * Get a pointer into the additional space allocated for this entry. The
 * memory will be maxaligned and zeroed.
 *
 * The amount of space available is the additionalsize requested in the call
 * to BuildTupleHashTable(). If additionalsize was specified as zero, return
 * NULL.
 */
export function TupleHashEntryGetAdditional(hashtable: TupleHashTableData, entry: TupleHashEntryData): any {
  return entry.additional;
}

/**
 * ExecGetJunkAttribute
 *
 * Given a junk filter's input tuple (slot) and a junk attribute's number
 * previously found by ExecFindJunkAttribute, extract & return the value and
 * isNull flag of the attribute.
 */
export function ExecGetJunkAttribute(slot: TupleTableSlot, attno: AttrNumber, isNull: Arr<boolean>): Datum {
  return slot_getattr(slot, attno, isNull);
}

/**
 *   ExecProcNode
 *
 *   Execute the given node to return a(nother) tuple.
 */
export function ExecProcNode(node: PlanState): TupleTableSlot {
  if (node.chgParam !== null) {
    ExecReScan(node);
  }
  return node.ExecProcNode(node);
}

/**
 * ExecEvalExpr
 *
 * Evaluate expression identified by "state" in the execution context
 * given by "econtext".  *isNull is set to the is-null flag for the result,
 * and the Datum value is the function result.
 *
 * The caller should already have switched into the temporary memory
 * context econtext->ecxt_per_tuple_memory.  The convenience entry point
 * ExecEvalExprSwitchContext() is provided for callers who don't prefer to
 * do the switch in an outer loop.
 */
export function ExecEvalExpr(state_: ExprState, econtext: ExprContext, isNull: Arr<boolean>): Datum {
  return state_.evalfunc(state_, econtext, isNull);
}

/**
 * ExecEvalExprNoReturn
 *
 * Like ExecEvalExpr(), but for cases where no return value is expected,
 * because the side-effects of expression evaluation are what's desired. This
 * is e.g. used for projection and aggregate transition computation.
 *
 * Evaluate expression identified by "state" in the execution context
 * given by "econtext".
 *
 * The caller should already have switched into the temporary memory context
 * econtext->ecxt_per_tuple_memory.  The convenience entry point
 * ExecEvalExprNoReturnSwitchContext() is provided for callers who don't
 * prefer to do the switch in an outer loop.
 */
export function ExecEvalExprNoReturn(state_: ExprState, econtext: ExprContext): void {
  let retDatum: Datum = 0;
  retDatum = state_.evalfunc(state_, econtext, null);
}

/**
 * ExecEvalExprSwitchContext
 *
 * Same as ExecEvalExpr, but get into the right allocation context explicitly.
 */
export function ExecEvalExprSwitchContext(state_: ExprState, econtext: ExprContext, isNull: Arr<boolean>): Datum {
  let retDatum: Datum = 0;
  let oldContext: MemoryContextData = null;
  oldContext = MemoryContextSwitchTo(econtext.ecxt_per_tuple_memory);
  retDatum = state_.evalfunc(state_, econtext, isNull);
  MemoryContextSwitchTo(oldContext);
  return retDatum;
}

/**
 * ExecEvalExprNoReturnSwitchContext
 *
 * Same as ExecEvalExprNoReturn, but get into the right allocation context
 * explicitly.
 */
export function ExecEvalExprNoReturnSwitchContext(state_: ExprState, econtext: ExprContext): void {
  let oldContext: MemoryContextData = null;
  oldContext = MemoryContextSwitchTo(econtext.ecxt_per_tuple_memory);
  ExecEvalExprNoReturn(state_, econtext);
  MemoryContextSwitchTo(oldContext);
}

/**
 * ExecProject
 *
 * Projects a tuple based on projection info and stores it in the slot passed
 * to ExecBuildProjectionInfo().
 *
 * Note: the result is always a virtual tuple; therefore it may reference
 * the contents of the exprContext's scan tuples and/or temporary results
 * constructed in the exprContext.  If the caller wishes the result to be
 * valid longer than that data will be valid, he must call ExecMaterializeSlot
 * on the result slot.
 */
export function ExecProject(projInfo: ProjectionInfo): TupleTableSlot {
  const econtext: ExprContext = projInfo.pi_exprContext;
  const state_: ExprState = projInfo.pi_state;
  const slot: TupleTableSlot = state_.resultslot;
  ExecClearTuple(slot);
  ExecEvalExprNoReturnSwitchContext(state_, econtext);
  slot.tts_flags &= ~TTS_FLAG_EMPTY;
  slot.tts_nvalid = toInt16(slot.tts_tupleDescriptor.natts);
  return slot;
}

/**
 * ExecQual - evaluate a qual prepared with ExecInitQual (possibly via
 * ExecPrepareQual).  Returns true if qual is satisfied, else false.
 *
 * Note: ExecQual used to have a third argument "resultForNull".  The
 * behavior of this function now corresponds to resultForNull == false.
 * If you want the resultForNull == true behavior, see ExecCheck.
 */
export function ExecQual(state_: ExprState, econtext: ExprContext): boolean {
  let ret: Datum = 0;
  const isnull = [false];
  if (state_ === null) {
    return true;
  }
  ret = ExecEvalExprSwitchContext(state_, econtext, isnull);
  return DatumGetBool(ret);
}

/**
 * ExecQualAndReset() - evaluate qual with ExecQual() and reset expression
 * context.
 */
export function ExecQualAndReset(state_: ExprState, econtext: ExprContext): boolean {
  const ret: boolean = ExecQual(state_, econtext);
  MemoryContextReset(econtext.ecxt_per_tuple_memory);
  return ret;
}

export function exec_rt_fetch(rti: Index, estate: EState): RangeTblEntry {
  return list_nth(estate.es_range_table, (rti - 1) >>> 0 | 0);
}

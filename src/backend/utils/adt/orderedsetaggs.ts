// orderedsetaggs.c
//   Ordered-set aggregate functions.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/orderedsetaggs.c
import { CreateTemplateTupleDesc, FreeTupleDesc, TupleDescCopyEntry, TupleDescFinalize, TupleDescInitEntry } from '../../access/common/tupdesc.ts';
import { execTuplesMatchPrepare } from '../../executor/execGrouping.ts';
import { ExecDropSingleTupleTableSlot, ExecStoreVirtualTuple, ExecTypeFromTL, MakeSingleTupleTableSlot, TTSOpsMinimalTuple } from '../../executor/execTuples.ts';
import { CreateStandaloneExprContext } from '../../executor/execUtils.ts';
import { AggCheckCallContext, AggGetAggref, AggRegisterCallback, AggStateIsShared } from '../../executor/nodeAgg.ts';
import { exprCollation, exprType } from '../../nodes/nodeFuncs.ts';
import { get_sortgroupclause_tle } from '../../optimizer/util/tlist.ts';
import { construct_empty_array, construct_md_array, deconstruct_array_builtin } from './arrayfuncs.ts';
import { interval_mi, interval_mul, interval_pl } from './timestamp.ts';
import { get_opcode, get_typlenbyvalalign } from '../cache/lsyscache.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { DirectFunctionCall2Coll, FunctionCall2Coll, fmgr_info_cxt, get_fn_expr_argtype, pg_detoast_datum } from '../fmgr/fmgr.ts';
import { work_mem } from '../init/globals.ts';
import { tuplesort_end, tuplesort_performsort, tuplesort_rescan, tuplesort_skiptuples } from '../sort/tuplesort.ts';
import { tuplesort_begin_datum, tuplesort_begin_heap, tuplesort_getdatum, tuplesort_gettupleslot, tuplesort_putdatum, tuplesort_puttupleslot } from '../sort/tuplesortvariants.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { AGGKIND_HYPOTHETICAL } from '../../../include/catalog/pg_aggregate_d.ts';
import { Int4EqualOperator, Int4LessOperator } from '../../../include/catalog/pg_operator_d.ts';
import { FLOAT8OID, INT4OID, INTERVALOID, TYPALIGN_DOUBLE } from '../../../include/catalog/pg_type_d.ts';
import { ExecQualAndReset } from '../../../include/executor/executor.inline.ts';
import { ExecClearTuple, slot_getattr } from '../../../include/executor/tuptable.inline.ts';
import { AGG_CONTEXT_AGGREGATE, FmgrInfo } from '../../../include/fmgr.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { TUPLESORT_NONE, TUPLESORT_RANDOMACCESS } from '../../../include/utils/tuplesort.ts';
import { $, Arr, Datum, Layout, Struct, allocObjs, arrAt, elemAt, fieldBox, fieldRef, newArray, numbers, toInt16 } from '../../../runtime/c.ts';
import { DatumGetBool, DatumGetFloat8, DatumGetInt32, DatumGetPointer, Float8GetDatum, Int32GetDatum, Int64GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { ceil, floor } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import type { Tuplesortstate } from '../sort/tuplesort.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ExprContext, ExprState } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { SortGroupClause } from '../../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Aggref, TargetEntry } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

export type LerpFunc = (a0: Datum, a1: Datum, a2: number) => Datum;

export class OSAPerQueryState extends Struct {
  aggref: Aggref = null;
  qcontext: MemoryContextData = null;
  econtext: ExprContext = null;
  rescan_needed: boolean = false;
  tupdesc: TupleDescData = null;
  tupslot: TupleTableSlot = null;
  numSortCols: number = 0;
  sortColIdx: Arr<AttrNumber> = null;
  sortOperators: Arr<Oid> = null;
  eqOperators: Arr<Oid> = null;
  sortCollations: Arr<Oid> = null;
  sortNullsFirsts: Arr<boolean> = null;
  compareTuple: ExprState = null;
  sortColType: Oid = 0;
  typLen$v: number = 0;
  typLen$p: Arr<number> = null;
  get typLen(): number { const p = this.typLen$p; return p === null ? this.typLen$v : p[0]; }
  set typLen(v: number) { const p = this.typLen$p; if (p === null) this.typLen$v = v; else p[0] = v; }
  get typLen$(): Arr<number> { return (this.typLen$p ??= fieldBox(this.typLen$v, "i16")); }
  typByVal$v: boolean = false;
  typByVal$p: Arr<boolean> = null;
  get typByVal(): boolean { const p = this.typByVal$p; return p === null ? this.typByVal$v : p[0]; }
  set typByVal(v: boolean) { const p = this.typByVal$p; if (p === null) this.typByVal$v = v; else p[0] = v; }
  get typByVal$(): Arr<boolean> { return (this.typByVal$p ??= fieldBox(this.typByVal$v, "bool")); }
  typAlign: number = 0;
  sortOperator: Oid = 0;
  eqOperator: Oid = 0;
  sortCollation: Oid = 0;
  sortNullsFirst: boolean = false;
  equalfn: FmgrInfo = new FmgrInfo();
  $copy(s: any): void { this.aggref = s.aggref; this.qcontext = s.qcontext; this.econtext = s.econtext; this.rescan_needed = s.rescan_needed; this.tupdesc = s.tupdesc; this.tupslot = s.tupslot; this.numSortCols = s.numSortCols; this.sortColIdx = s.sortColIdx; this.sortOperators = s.sortOperators; this.eqOperators = s.eqOperators; this.sortCollations = s.sortCollations; this.sortNullsFirsts = s.sortNullsFirsts; this.compareTuple = s.compareTuple; this.sortColType = s.sortColType; this.typLen = s.typLen; this.typByVal = s.typByVal; this.typAlign = s.typAlign; this.sortOperator = s.sortOperator; this.eqOperator = s.eqOperator; this.sortCollation = s.sortCollation; this.sortNullsFirst = s.sortNullsFirst; this.equalfn.$set(s.equalfn); }
  $clear(): void { this.aggref = null; this.qcontext = null; this.econtext = null; this.rescan_needed = false; this.tupdesc = null; this.tupslot = null; this.numSortCols = 0; this.sortColIdx = null; this.sortOperators = null; this.eqOperators = null; this.sortCollations = null; this.sortNullsFirsts = null; this.compareTuple = null; this.sortColType = 0; this.typLen = 0; this.typByVal = false; this.typAlign = 0; this.sortOperator = 0; this.eqOperator = 0; this.sortCollation = 0; this.sortNullsFirst = false; this.equalfn.$zero(); }
  static at(p: OSAPerQueryState, i: number): OSAPerQueryState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 176;
  static $layout: Layout = [["aggref", 0, "ptr", 0], ["qcontext", 8, "ptr", 0], ["econtext", 16, "ptr", 0], ["rescan_needed", 24, "bool", 0], ["tupdesc", 32, "ptr", 0], ["tupslot", 40, "ptr", 0], ["numSortCols", 48, "i32", 0], ["sortColIdx", 56, "ptr", 0], ["sortOperators", 64, "ptr", 0], ["eqOperators", 72, "ptr", 0], ["sortCollations", 80, "ptr", 0], ["sortNullsFirsts", 88, "ptr", 0], ["compareTuple", 96, "ptr", 0], ["sortColType", 104, "u32", 0], ["typLen", 108, "i16", 0], ["typByVal", 110, "bool", 0], ["typAlign", 111, "i8", 0], ["sortOperator", 112, "u32", 0], ["eqOperator", 116, "u32", 0], ["sortCollation", 120, "u32", 0], ["sortNullsFirst", 124, "bool", 0], ["equalfn", 128, "obj", 0, () => FmgrInfo]];
}

export class OSAPerGroupState extends Struct {
  qstate: OSAPerQueryState = null;
  gcontext: MemoryContextData = null;
  sortstate: Tuplesortstate = null;
  number_of_rows: bigint = 0n;
  sort_done: boolean = false;
  $copy(s: any): void { this.qstate = s.qstate; this.gcontext = s.gcontext; this.sortstate = s.sortstate; this.number_of_rows = s.number_of_rows; this.sort_done = s.sort_done; }
  $clear(): void { this.qstate = null; this.gcontext = null; this.sortstate = null; this.number_of_rows = 0n; this.sort_done = false; }
  static at(p: OSAPerGroupState, i: number): OSAPerGroupState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["qstate", 0, "ptr", 0], ["gcontext", 8, "ptr", 0], ["sortstate", 16, "ptr", 0], ["number_of_rows", 24, "i64", 0], ["sort_done", 32, "bool", 0]];
}

/**
 * Support code for handling arrays of percentiles
 *
 * Note: in each pct_info entry, second_row should be equal to or
 * exactly one more than first_row.
 */
export class pct_info extends Struct {
  /** first row to sample */
  first_row: bigint = 0n;
  /** possible second row to sample */
  second_row: bigint = 0n;
  /** interpolation fraction */
  proportion: number = 0;
  /** index of this item in original array */
  idx: number = 0;
  $copy(s: any): void { this.first_row = s.first_row; this.second_row = s.second_row; this.proportion = s.proportion; this.idx = s.idx; }
  $clear(): void { this.first_row = 0n; this.second_row = 0n; this.proportion = 0; this.idx = 0; }
  static at(p: pct_info, i: number): pct_info { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["first_row", 0, "i64", 0], ["second_row", 8, "i64", 0], ["proportion", 16, "f64", 0], ["idx", 24, "i32", 0]];
}

/** For error reports. */
const $c = 'orderedsetaggs.c';

// Generic support for ordered-set aggregates
//
// The state for an ordered-set aggregate is divided into a per-group struct
// (which is the internal-type transition state datum returned to nodeAgg.c)
// and a per-query struct, which contains data and sub-objects that we can
// create just once per query because they will not change across groups.
// The per-query struct and subsidiary data live in the executor's per-query
// memory context, and go away implicitly at ExecutorEnd().
//
// These structs are set up during the first call of the transition function.
// Because we allow nodeAgg.c to merge ordered-set aggregates (but not
// hypothetical aggregates) with identical inputs and transition functions,
// this info must not depend on the particular aggregate (ie, particular
// final-function), nor on the direct argument(s) of the aggregate.

// Representative Aggref for this aggregate:

// Memory context containing this struct and other per-query data:

// Context for expression evaluation

// Do we expect multiple final-function calls within one group?

// These fields are used only when accumulating tuples:

// Tuple descriptor for tuples inserted into sortstate:

// Tuple slot we can use for inserting/extracting tuples:

// Per-sort-column sorting information

// Equality operator call info, created only if needed:

// These fields are used only when accumulating datums:

// Info about datatype of datums being sorted:

// Info about sort ordering:

// Equality operator call info, created only if needed:

// Link to the per-query state for this aggregate:

// Memory context containing per-group data:

// Sort object we're accumulating data in:

// Number of normal rows inserted into sortstate:

// Have we already done tuplesort_performsort?

/** Set up working state for an ordered-set aggregate */
export function ordered_set_startup(fcinfo: FunctionCallInfoBaseData, use_tuples: boolean): OSAPerGroupState {
  let osastate: OSAPerGroupState = null;
  let qstate: OSAPerQueryState = null;
  const gcontext = [null] as Arr<MemoryContextData>;
  let oldcontext: MemoryContextData = null;
  let tuplesortopt: number = 0;
  // Check we're called as aggregate (and not a window function), and get
  // the Agg node's group-lifespan context (which might change from group to
  // group, so we shouldn't cache it in the per-query state).
  if (AggCheckCallContext(fcinfo, gcontext) !== AGG_CONTEXT_AGGREGATE) {
    throw elog(21, $c, 127, 'ordered_set_startup')("ordered-set aggregate called in non-aggregate context");
  }
  // We keep a link to the per-query state in fn_extra; if it's not there,
  // create it, and do the per-query setup we need.
  qstate = fcinfo.flinfo.fn_extra;
  if (qstate === null) {
    let aggref: Aggref = null;
    let qcontext: MemoryContextData = null;
    let sortlist: List = null;
    let numSortCols: number = 0;
    // Get the Aggref so we can examine aggregate's arguments
    aggref = AggGetAggref(fcinfo);
    if (aggref === null) {
      throw elog(21, $c, 144, 'ordered_set_startup')("ordered-set aggregate called in non-aggregate context");
    }
    if (aggref.aggkind === 110 /* 'n' */) {
      throw elog(21, $c, 146, 'ordered_set_startup')("ordered-set aggregate support function called for non-ordered-set aggregate");
    }
    // Prepare per-query structures in the fn_mcxt, which we assume is the
    // executor's per-query context; in any case it's the right place to
    // keep anything found via fn_extra.
    qcontext = fcinfo.flinfo.fn_mcxt;
    oldcontext = MemoryContextSwitchTo(qcontext);
    qstate = new OSAPerQueryState();
    qstate.aggref = aggref;
    qstate.qcontext = qcontext;
    // We need to support rescans if the trans state is shared
    qstate.rescan_needed = AggStateIsShared(fcinfo);
    // Extract the sort information
    sortlist = aggref.aggorder;
    numSortCols = list_length(sortlist);
    if (use_tuples) {
      const ishypothetical: boolean = aggref.aggkind === AGGKIND_HYPOTHETICAL;
      let lc: ListCell = null;
      let i: number = 0;
      if (ishypothetical) {
        numSortCols++; // make space for flag column
      }
      qstate.numSortCols = numSortCols;
      qstate.sortColIdx = numbers(Int16Array, numSortCols);
      qstate.sortOperators = numbers(Uint32Array, numSortCols);
      qstate.eqOperators = numbers(Uint32Array, numSortCols);
      qstate.sortCollations = numbers(Uint32Array, numSortCols);
      qstate.sortNullsFirsts = newArray(numSortCols, false);
      i = 0;
      for (let lc__state = { l: sortlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const sortcl: SortGroupClause = lc.ptr_value;
        const tle: TargetEntry = get_sortgroupclause_tle(sortcl, aggref.args);
        // the parser should have made sure of this
        qstate.sortColIdx[i] = tle.resno;
        qstate.sortOperators[i] = sortcl.sortop;
        qstate.eqOperators[i] = sortcl.eqop;
        qstate.sortCollations[i] = exprCollation(tle.expr as any as Node);
        qstate.sortNullsFirsts[i] = sortcl.nulls_first;
        i++;
      }
      if (ishypothetical) {
        // Add an integer flag column as the last sort column
        qstate.sortColIdx[i] = toInt16(list_length(aggref.args) + 1);
        qstate.sortOperators[i] = Int4LessOperator;
        qstate.eqOperators[i] = Int4EqualOperator;
        qstate.sortCollations[i] = InvalidOid;
        qstate.sortNullsFirsts[i] = false;
        i++;
      }
      // Get a tupledesc corresponding to the aggregated inputs
      // (including sort expressions) of the agg.
      qstate.tupdesc = ExecTypeFromTL(aggref.args);
      // If we need a flag column, hack the tupledesc to include that
      if (ishypothetical) {
        let newdesc: TupleDescData = null;
        let natts: number = qstate.tupdesc.natts;
        newdesc = CreateTemplateTupleDesc(natts + 1);
        for (i = 1; i <= natts; i++) {
          TupleDescCopyEntry(newdesc, toInt16(i), qstate.tupdesc, toInt16(i));
        }
        TupleDescInitEntry(newdesc, toInt16(++natts), $("flag"), INT4OID, -1, 0);
        TupleDescFinalize(newdesc);
        FreeTupleDesc(qstate.tupdesc);
        qstate.tupdesc = newdesc;
      }
      // Create slot we'll use to store/retrieve rows
      qstate.tupslot = MakeSingleTupleTableSlot(qstate.tupdesc, TTSOpsMinimalTuple);
    } else {
      // Sort single datums
      let sortcl: SortGroupClause = null;
      let tle: TargetEntry = null;
      if (numSortCols !== 1 || aggref.aggkind === AGGKIND_HYPOTHETICAL) {
        throw elog(21, $c, 252, 'ordered_set_startup')("ordered-set aggregate support function does not support multiple aggregated columns");
      }
      sortcl = list_nth_cell(sortlist, 0).ptr_value;
      tle = get_sortgroupclause_tle(sortcl, aggref.args);
      // the parser should have made sure of this
      // Save sort ordering info
      qstate.sortColType = exprType(tle.expr as any as Node);
      qstate.sortOperator = sortcl.sortop;
      qstate.eqOperator = sortcl.eqop;
      qstate.sortCollation = exprCollation(tle.expr as any as Node);
      qstate.sortNullsFirst = sortcl.nulls_first;
      // Save datatype info
      get_typlenbyvalalign(qstate.sortColType, qstate.typLen$, qstate.typByVal$, fieldRef(qstate, "typAlign", "i8"));
    }
    fcinfo.flinfo.fn_extra = qstate;
    MemoryContextSwitchTo(oldcontext);
  }
  // Now build the stuff we need in group-lifespan context
  oldcontext = MemoryContextSwitchTo(gcontext[0]);
  osastate = new OSAPerGroupState();
  osastate.qstate = qstate;
  osastate.gcontext = gcontext[0];
  tuplesortopt = TUPLESORT_NONE;
  if (qstate.rescan_needed) {
    tuplesortopt |= TUPLESORT_RANDOMACCESS;
  }
  // Initialize tuplesort object.
  if (use_tuples) {
    osastate.sortstate = tuplesort_begin_heap(qstate.tupdesc, qstate.numSortCols, qstate.sortColIdx, qstate.sortOperators, qstate.sortCollations, qstate.sortNullsFirsts, work_mem, null, tuplesortopt);
  } else {
    osastate.sortstate = tuplesort_begin_datum(qstate.sortColType, qstate.sortOperator, qstate.sortCollation, qstate.sortNullsFirst, work_mem, null, tuplesortopt);
  }
  osastate.number_of_rows = 0n;
  osastate.sort_done = false;
  // Now register a shutdown callback to clean things up at end of group
  AggRegisterCallback(fcinfo, ordered_set_shutdown, osastate ?? 0);
  MemoryContextSwitchTo(oldcontext);
  return osastate;
}

/**
 * Clean up when evaluation of an ordered-set aggregate is complete.
 *
 * We don't need to bother freeing objects in the per-group memory context,
 * since that will get reset anyway by nodeAgg.c; nor should we free anything
 * in the per-query context, which will get cleared (if this was the last
 * group) by ExecutorEnd.  But we must take care to release any potential
 * non-memory resources.
 *
 * In the case where we're not expecting multiple finalfn calls, we could
 * arguably rely on the finalfn to clean up; but it's easier and more testable
 * if we just do it the same way in either case.
 */
export function ordered_set_shutdown(arg: Datum): void {
  const osastate: OSAPerGroupState = DatumGetPointer(arg);
  // Tuplesort object might have temp files.
  if (osastate.sortstate) {
    tuplesort_end(osastate.sortstate);
  }
  osastate.sortstate = null;
  // The tupleslot probably can't be holding a pin, but let's be safe.
  if (osastate.qstate.tupslot) {
    ExecClearTuple(osastate.qstate.tupslot);
  }
}

/**
 * Generic transition function for ordered-set aggregates
 * with a single input column in which we want to suppress nulls
 */
export function ordered_set_transition(fcinfo: FunctionCallInfoBaseData): Datum {
  let osastate: OSAPerGroupState = null;
  // If first call, create the transition state workspace
  if (fcinfo.args[0].isnull) {
    osastate = ordered_set_startup(fcinfo, false);
  } else {
    osastate = DatumGetPointer(fcinfo.args[0].value);
  }
  // Load the datum into the tuplesort object, but only if it's not null
  if (!fcinfo.args[1].isnull) {
    tuplesort_putdatum(osastate.sortstate, fcinfo.args[1].value, false);
    osastate.number_of_rows++;
  }
  return osastate ?? 0;
}

/**
 * Generic transition function for ordered-set aggregates
 * with (potentially) multiple aggregated input columns
 */
export function ordered_set_transition_multi(fcinfo: FunctionCallInfoBaseData): Datum {
  let osastate: OSAPerGroupState = null;
  let slot: TupleTableSlot = null;
  let nargs: number = 0;
  let i: number = 0;
  // If first call, create the transition state workspace
  if (fcinfo.args[0].isnull) {
    osastate = ordered_set_startup(fcinfo, true);
  } else {
    osastate = DatumGetPointer(fcinfo.args[0].value);
  }
  // Form a tuple from all the other inputs besides the transition value
  slot = osastate.qstate.tupslot;
  ExecClearTuple(slot);
  nargs = fcinfo.nargs - 1;
  for (i = 0; i < nargs; i++) {
    slot.tts_values[i] = fcinfo.args[i + 1].value;
    slot.tts_isnull[i] = fcinfo.args[i + 1].isnull;
  }
  if (osastate.qstate.aggref.aggkind === AGGKIND_HYPOTHETICAL) {
    // Add a zero flag value to mark this row as a normal input row
    slot.tts_values[i] = Int32GetDatum(0);
    slot.tts_isnull[i] = false;
    i++;
  }
  ExecStoreVirtualTuple(slot);
  // Load the row into the tuplesort object
  tuplesort_puttupleslot(osastate.sortstate, slot);
  osastate.number_of_rows++;
  return osastate ?? 0;
}

/** percentile_disc(float8) within group(anyelement) - discrete percentile */
export function percentile_disc_final(fcinfo: FunctionCallInfoBaseData): Datum {
  let osastate: OSAPerGroupState = null;
  let percentile: number = 0;
  const val: Datum[] = [0];
  const isnull = [false];
  let rownum: bigint = 0n;
  // Get and check the percentile argument
  if (fcinfo.args[1].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  percentile = DatumGetFloat8(fcinfo.args[1].value);
  if (percentile < 0 || percentile > 1 || Number.isNaN(percentile)) {
    throw ereport(21, $c, 445, 'percentile_disc_final')(errcode(50331778), errmsg("percentile value %g is not between 0 and 1", percentile));
  }
  // If there were no regular rows, the result is NULL
  if (fcinfo.args[0].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  osastate = DatumGetPointer(fcinfo.args[0].value);
  // number_of_rows could be zero if we only saw NULL input values
  if (osastate.number_of_rows === 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  // Finish the sort, or rescan if we already did
  if (!osastate.sort_done) {
    tuplesort_performsort(osastate.sortstate);
    osastate.sort_done = true;
  } else {
    tuplesort_rescan(osastate.sortstate);
  }
  // We need the smallest K such that (K/N) >= percentile.
  // N>0, therefore K >= N*percentile, therefore K = ceil(N*percentile).
  // So we skip K-1 rows (if K>0) and return the next row fetched.
  rownum = BigInt(Math.trunc(ceil(percentile * Number(osastate.number_of_rows))));
  if (rownum > 1n) {
    if (!tuplesort_skiptuples(osastate.sortstate, BigInt.asIntN(64, rownum - 1n), true)) {
      throw elog(21, $c, 481, 'percentile_disc_final')("missing row in percentile_disc");
    }
  }
  if (!tuplesort_getdatum(osastate.sortstate, true, true, val, isnull, null)) {
    throw elog(21, $c, 486, 'percentile_disc_final')("missing row in percentile_disc");
  }
  // We shouldn't have stored any nulls, but do the right thing anyway
  if (isnull[0]) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return val[0];
  }
}

/**
 * For percentile_cont, we need a way to interpolate between consecutive
 * values. Use a helper function for that, so that we can share the rest
 * of the code between types.
 */
export function float8_lerp(lo: Datum, hi: Datum, pct: number): Datum {
  const loval: number = DatumGetFloat8(lo);
  const hival: number = DatumGetFloat8(hi);
  return Float8GetDatum(loval + pct * (hival - loval));
}

export function interval_lerp(lo: Datum, hi: Datum, pct: number): Datum {
  const diff_result: Datum = DirectFunctionCall2Coll(interval_mi, 0, hi, lo);
  const mul_result: Datum = DirectFunctionCall2Coll(interval_mul, 0, diff_result, Float8GetDatum(pct));
  return DirectFunctionCall2Coll(interval_pl, 0, mul_result, lo);
}

/** Continuous percentile */
export function percentile_cont_final_common(fcinfo: FunctionCallInfoBaseData, expect_type: Oid, lerpfunc: (a0: Datum, a1: Datum, a2: number) => Datum): Datum {
  let osastate: OSAPerGroupState = null;
  let percentile: number = 0;
  let first_row: bigint = 0n;
  let second_row: bigint = 0n;
  let val: Datum = 0;
  const first_val: Datum[] = [0];
  const second_val: Datum[] = [0];
  let proportion: number = 0;
  const isnull = [false];
  // Get and check the percentile argument
  if (fcinfo.args[1].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  percentile = DatumGetFloat8(fcinfo.args[1].value);
  if (percentile < 0 || percentile > 1 || Number.isNaN(percentile)) {
    throw ereport(21, $c, 550, 'percentile_cont_final_common')(errcode(50331778), errmsg("percentile value %g is not between 0 and 1", percentile));
  }
  // If there were no regular rows, the result is NULL
  if (fcinfo.args[0].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  osastate = DatumGetPointer(fcinfo.args[0].value);
  // number_of_rows could be zero if we only saw NULL input values
  if (osastate.number_of_rows === 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  // Finish the sort, or rescan if we already did
  if (!osastate.sort_done) {
    tuplesort_performsort(osastate.sortstate);
    osastate.sort_done = true;
  } else {
    tuplesort_rescan(osastate.sortstate);
  }
  first_row = BigInt(Math.trunc(floor(percentile * Number(BigInt.asIntN(64, osastate.number_of_rows - 1n)))));
  second_row = BigInt(Math.trunc(ceil(percentile * Number(BigInt.asIntN(64, osastate.number_of_rows - 1n)))));
  if (!tuplesort_skiptuples(osastate.sortstate, first_row, true)) {
    throw elog(21, $c, 582, 'percentile_cont_final_common')("missing row in percentile_cont");
  }
  if (!tuplesort_getdatum(osastate.sortstate, true, true, first_val, isnull, null)) {
    throw elog(21, $c, 586, 'percentile_cont_final_common')("missing row in percentile_cont");
  }
  if (isnull[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  if (first_row === second_row) {
    val = first_val[0];
  } else {
    if (!tuplesort_getdatum(osastate.sortstate, true, true, second_val, isnull, null)) {
      throw elog(21, $c, 598, 'percentile_cont_final_common')("missing row in percentile_cont");
    }
    if (isnull[0]) {
      fcinfo.isnull = true;
      return 0;
    }
    proportion = percentile * Number(BigInt.asIntN(64, osastate.number_of_rows - 1n)) - Number(first_row);
    val = lerpfunc(first_val[0], second_val[0], proportion);
  }
  return val;
}

/** percentile_cont(float8) within group (float8)  - continuous percentile */
export function percentile_cont_float8_final(fcinfo: FunctionCallInfoBaseData): Datum {
  return percentile_cont_final_common(fcinfo, FLOAT8OID, float8_lerp);
}

/** percentile_cont(float8) within group (interval)  - continuous percentile */
export function percentile_cont_interval_final(fcinfo: FunctionCallInfoBaseData): Datum {
  return percentile_cont_final_common(fcinfo, INTERVALOID, interval_lerp);
}

// Support code for handling arrays of percentiles
//
// Note: in each pct_info entry, second_row should be equal to or
// exactly one more than first_row.

// first row to sample

// possible second row to sample

// interpolation fraction

// index of this item in original array

/** Sort comparator to sort pct_infos by first_row then second_row */
export function pct_info_cmp(pa: any, pb: any): number {
  const a: pct_info = pa;
  const b: pct_info = pb;
  if (a.first_row !== b.first_row) {
    return a.first_row < b.first_row ? -1 : 1;
  }
  if (a.second_row !== b.second_row) {
    return a.second_row < b.second_row ? -1 : 1;
  }
  return 0;
}

/** Construct array showing which rows to sample for percentiles. */
export function setup_pct_info(num_percentiles: number, percentiles_datum: Arr<Datum>, percentiles_null: Arr<boolean>, rowcount: bigint, continuous: boolean): pct_info {
  let pct_info_: pct_info = null;
  let i: number = 0;
  pct_info_ = allocObjs(pct_info, num_percentiles);
  for (i = 0; i < num_percentiles; i++) {
    pct_info.at(pct_info_, i).idx = i;
    if (percentiles_null[i]) {
      // dummy entry for any NULL in array
      pct_info.at(pct_info_, i).first_row = 0n;
      pct_info.at(pct_info_, i).second_row = 0n;
      pct_info.at(pct_info_, i).proportion = 0;
    } else {
      const p: number = DatumGetFloat8(percentiles_datum[i]);
      if (p < 0 || p > 1 || Number.isNaN(p)) {
        throw ereport(21, $c, 690, 'setup_pct_info')(errcode(50331778), errmsg("percentile value %g is not between 0 and 1", p));
      }
      if (continuous) {
        pct_info.at(pct_info_, i).first_row = BigInt(Math.trunc(1 + floor(p * Number(BigInt.asIntN(64, rowcount - 1n)))));
        pct_info.at(pct_info_, i).second_row = BigInt(Math.trunc(1 + ceil(p * Number(BigInt.asIntN(64, rowcount - 1n)))));
        pct_info.at(pct_info_, i).proportion = p * Number(BigInt.asIntN(64, rowcount - 1n)) - floor(p * Number(BigInt.asIntN(64, rowcount - 1n)));
      } else {
        // We need the smallest K such that (K/N) >= percentile.
        // N>0, therefore K >= N*percentile, therefore
        // K = ceil(N*percentile); but not less than 1.
        let row: bigint = BigInt(Math.trunc(ceil(p * Number(rowcount))));
        row = 1n > row ? 1n : row;
        pct_info.at(pct_info_, i).first_row = row;
        pct_info.at(pct_info_, i).second_row = row;
        pct_info.at(pct_info_, i).proportion = 0;
      }
    }
  }
  // The parameter array wasn't necessarily in sorted order, but we need to
  // visit the rows in order, so sort by first_row/second_row.
  pg_qsort(pct_info_, num_percentiles, pct_info.$size, pct_info_cmp);
  return pct_info_;
}

/** percentile_disc(float8[]) within group (anyelement)  - discrete percentiles */
export function percentile_disc_multi_final(fcinfo: FunctionCallInfoBaseData): Datum {
  let osastate: OSAPerGroupState = null;
  let param: ArrayType = null;
  const percentiles_datum = [null] as Arr<Arr<Datum>>;
  const percentiles_null = [null] as Arr<Arr<boolean>>;
  const num_percentiles = [0];
  let pct_info_: pct_info = null;
  let result_datum: Arr<Datum> = null;
  let result_isnull: Arr<boolean> = null;
  let rownum: bigint = 0n;
  const val: Datum[] = [0];
  const isnull = [true];
  let i: number = 0;
  // If there were no regular rows, the result is NULL
  if (fcinfo.args[0].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  osastate = DatumGetPointer(fcinfo.args[0].value);
  // number_of_rows could be zero if we only saw NULL input values
  if (osastate.number_of_rows === 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  // Deconstruct the percentile-array input
  if (fcinfo.args[1].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  param = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  deconstruct_array_builtin(param, FLOAT8OID, percentiles_datum, percentiles_null, num_percentiles);
  if (num_percentiles[0] === 0) {
    return construct_empty_array(osastate.qstate.sortColType) ?? 0;
  }
  pct_info_ = setup_pct_info(num_percentiles[0], percentiles_datum[0], percentiles_null[0], osastate.number_of_rows, false);
  result_datum = newArray<Datum>(num_percentiles[0], 0);
  result_isnull = newArray(num_percentiles[0], false);
  // Start by dealing with any nulls in the param array - those are sorted
  // to the front on row=0, so set the corresponding result indexes to null
  for (i = 0; i < num_percentiles[0]; i++) {
    const idx: number = pct_info.at(pct_info_, i).idx;
    if (pct_info.at(pct_info_, i).first_row > 0n) {
      break;
    }
    result_datum[idx] = 0;
    result_isnull[idx] = true;
  }
  // If there's anything left after doing the nulls, then grind the input
  // and extract the needed values
  if (i < num_percentiles[0]) {
    // Finish the sort, or rescan if we already did
    if (!osastate.sort_done) {
      tuplesort_performsort(osastate.sortstate);
      osastate.sort_done = true;
    } else {
      tuplesort_rescan(osastate.sortstate);
    }
    for (; i < num_percentiles[0]; i++) {
      const target_row: bigint = pct_info.at(pct_info_, i).first_row;
      const idx: number = pct_info.at(pct_info_, i).idx;
      // Advance to target row, if not already there
      if (target_row > rownum) {
        if (!tuplesort_skiptuples(osastate.sortstate, BigInt.asIntN(64, BigInt.asIntN(64, target_row - rownum) - 1n), true)) {
          throw elog(21, $c, 820, 'percentile_disc_multi_final')("missing row in percentile_disc");
        }
        if (!tuplesort_getdatum(osastate.sortstate, true, true, val, isnull, null)) {
          throw elog(21, $c, 824, 'percentile_disc_multi_final')("missing row in percentile_disc");
        }
        rownum = target_row;
      }
      result_datum[idx] = val[0];
      result_isnull[idx] = isnull[0];
    }
  }
  // We make the output array the same shape as the input
  return construct_md_array(result_datum, result_isnull, param.ndim, arrAt(param.$add(ArrayType.$size), "i32"), arrAt(param.$add(ArrayType.$size + (4 * param.ndim)), "i32"), osastate.qstate.sortColType, osastate.qstate.typLen, osastate.qstate.typByVal, osastate.qstate.typAlign) ?? 0;
}

/** percentile_cont(float8[]) within group ()  - continuous percentiles */
export function percentile_cont_multi_final_common(fcinfo: FunctionCallInfoBaseData, expect_type: Oid, typLen: number, typByVal: boolean, typAlign: number, lerpfunc: (a0: Datum, a1: Datum, a2: number) => Datum): Datum {
  let osastate: OSAPerGroupState = null;
  let param: ArrayType = null;
  const percentiles_datum = [null] as Arr<Arr<Datum>>;
  const percentiles_null = [null] as Arr<Arr<boolean>>;
  const num_percentiles = [0];
  let pct_info_: pct_info = null;
  let result_datum: Arr<Datum> = null;
  let result_isnull: Arr<boolean> = null;
  let rownum: bigint = 0n;
  const first_val: Datum[] = [0];
  const second_val: Datum[] = [0];
  const isnull = [false];
  let i: number = 0;
  // If there were no regular rows, the result is NULL
  if (fcinfo.args[0].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  osastate = DatumGetPointer(fcinfo.args[0].value);
  // number_of_rows could be zero if we only saw NULL input values
  if (osastate.number_of_rows === 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  // Deconstruct the percentile-array input
  if (fcinfo.args[1].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  param = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  deconstruct_array_builtin(param, FLOAT8OID, percentiles_datum, percentiles_null, num_percentiles);
  if (num_percentiles[0] === 0) {
    return construct_empty_array(osastate.qstate.sortColType) ?? 0;
  }
  pct_info_ = setup_pct_info(num_percentiles[0], percentiles_datum[0], percentiles_null[0], osastate.number_of_rows, true);
  result_datum = newArray<Datum>(num_percentiles[0], 0);
  result_isnull = newArray(num_percentiles[0], false);
  // Start by dealing with any nulls in the param array - those are sorted
  // to the front on row=0, so set the corresponding result indexes to null
  for (i = 0; i < num_percentiles[0]; i++) {
    const idx: number = pct_info.at(pct_info_, i).idx;
    if (pct_info.at(pct_info_, i).first_row > 0n) {
      break;
    }
    result_datum[idx] = 0;
    result_isnull[idx] = true;
  }
  // If there's anything left after doing the nulls, then grind the input
  // and extract the needed values
  if (i < num_percentiles[0]) {
    // Finish the sort, or rescan if we already did
    if (!osastate.sort_done) {
      tuplesort_performsort(osastate.sortstate);
      osastate.sort_done = true;
    } else {
      tuplesort_rescan(osastate.sortstate);
    }
    for (; i < num_percentiles[0]; i++) {
      const first_row: bigint = pct_info.at(pct_info_, i).first_row;
      const second_row: bigint = pct_info.at(pct_info_, i).second_row;
      const idx: number = pct_info.at(pct_info_, i).idx;
      // Advance to first_row, if not already there.  Note that we might
      // already have rownum beyond first_row, in which case first_val
      // is already correct.  (This occurs when interpolating between
      // the same two input rows as for the previous percentile.)
      if (first_row > rownum) {
        if (!tuplesort_skiptuples(osastate.sortstate, BigInt.asIntN(64, BigInt.asIntN(64, first_row - rownum) - 1n), true)) {
          throw elog(21, $c, 949, 'percentile_cont_multi_final_common')("missing row in percentile_cont");
        }
        if (!tuplesort_getdatum(osastate.sortstate, true, true, first_val, isnull, null) || isnull[0]) {
          throw elog(21, $c, 953, 'percentile_cont_multi_final_common')("missing row in percentile_cont");
        }
        rownum = first_row;
        // Always advance second_val to be latest input value
        second_val[0] = first_val[0];
      } else if (first_row === rownum) {
        // We are already at the desired row, so we must previously
        // have read its value into second_val (and perhaps first_val
        // as well, but this assignment is harmless in that case).
        first_val[0] = second_val[0];
      }
      // Fetch second_row if needed
      if (second_row > rownum) {
        if (!tuplesort_getdatum(osastate.sortstate, true, true, second_val, isnull, null) || isnull[0]) {
          throw elog(21, $c, 974, 'percentile_cont_multi_final_common')("missing row in percentile_cont");
        }
        rownum++;
      }
      // We should now certainly be on second_row exactly
      // Compute appropriate result
      if (second_row > first_row) {
        result_datum[idx] = lerpfunc(first_val[0], second_val[0], pct_info.at(pct_info_, i).proportion);
      } else {
        result_datum[idx] = first_val[0];
      }
      result_isnull[idx] = false;
    }
  }
  // We make the output array the same shape as the input
  return construct_md_array(result_datum, result_isnull, param.ndim, arrAt(param.$add(ArrayType.$size), "i32"), arrAt(param.$add(ArrayType.$size + (4 * param.ndim)), "i32"), expect_type, typLen, typByVal, typAlign) ?? 0;
}

/** percentile_cont(float8[]) within group (float8)  - continuous percentiles */
export function percentile_cont_float8_multi_final(fcinfo: FunctionCallInfoBaseData): Datum {
  return percentile_cont_multi_final_common(fcinfo, FLOAT8OID, 8, true, TYPALIGN_DOUBLE, float8_lerp);
  // hard-wired info on type float8
}

/** percentile_cont(float8[]) within group (interval)  - continuous percentiles */
export function percentile_cont_interval_multi_final(fcinfo: FunctionCallInfoBaseData): Datum {
  return percentile_cont_multi_final_common(fcinfo, INTERVALOID, 16, false, TYPALIGN_DOUBLE, interval_lerp);
  // hard-wired info on type interval
}

/** mode() within group (anyelement) - most common value */
export function mode_final(fcinfo: FunctionCallInfoBaseData): Datum {
  let osastate: OSAPerGroupState = null;
  const val: Datum[] = [0];
  const isnull = [false];
  let mode_val: Datum = 0;
  let mode_freq: bigint = 0n;
  let last_val: Datum = 0;
  let last_val_freq: bigint = 0n;
  let last_val_is_mode: boolean = false;
  let equalfn: FmgrInfo = null;
  const abbrev_val: Datum[] = [0];
  let last_abbrev_val: Datum = 0;
  let shouldfree: boolean = false;
  // If there were no regular rows, the result is NULL
  if (fcinfo.args[0].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  osastate = DatumGetPointer(fcinfo.args[0].value);
  // number_of_rows could be zero if we only saw NULL input values
  if (osastate.number_of_rows === 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  // Look up the equality function for the datatype, if we didn't already
  equalfn = osastate.qstate.equalfn;
  if (equalfn.fn_oid === 0) {
    fmgr_info_cxt(get_opcode(osastate.qstate.eqOperator), equalfn, osastate.qstate.qcontext);
  }
  shouldfree = !osastate.qstate.typByVal;
  // Finish the sort, or rescan if we already did
  if (!osastate.sort_done) {
    tuplesort_performsort(osastate.sortstate);
    osastate.sort_done = true;
  } else {
    tuplesort_rescan(osastate.sortstate);
  }
  // Scan tuples and count frequencies
  while (tuplesort_getdatum(osastate.sortstate, true, true, val, isnull, abbrev_val)) {
    // we don't expect any nulls, but ignore them if found
    if (isnull[0]) {
      continue;
    }
    if (last_val_freq === 0n) {
      // first nonnull value - it's the mode for now
      mode_val = last_val = val[0];
      mode_freq = last_val_freq = 1n;
      last_val_is_mode = true;
      last_abbrev_val = abbrev_val[0];
    } else if (abbrev_val[0] === last_abbrev_val && DatumGetBool(FunctionCall2Coll(equalfn, fcinfo.fncollation, val[0], last_val))) {
      // value equal to previous value, count it
      if (last_val_is_mode) {
        mode_freq++; // needn't maintain last_val_freq
      } else if (++last_val_freq > mode_freq) {
        // last_val becomes new mode
        if (shouldfree) {
          pfree(DatumGetPointer(mode_val));
        }
        mode_val = last_val;
        mode_freq = last_val_freq;
        last_val_is_mode = true;
      }
      if (shouldfree) {
        pfree(DatumGetPointer(val[0]));
      }
    } else {
      // val should replace last_val
      if (shouldfree && !last_val_is_mode) {
        pfree(DatumGetPointer(last_val));
      }
      last_val = val[0];
      // avoid equality function calls by reusing abbreviated keys
      last_abbrev_val = abbrev_val[0];
      last_val_freq = 1n;
      last_val_is_mode = false;
    }
    CHECK_FOR_INTERRUPTS();
  }
  if (shouldfree && !last_val_is_mode) {
    pfree(DatumGetPointer(last_val));
  }
  if (mode_freq) {
    return mode_val;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

/**
 * Common code to sanity-check args for hypothetical-set functions. No need
 * for friendly errors, these can only happen if someone's messing up the
 * aggregate definitions. The checks are needed for security, however.
 */
export function hypothetical_check_argtypes(fcinfo: FunctionCallInfoBaseData, nargs: number, tupdesc: TupleDescData): void {
  let i: number = 0;
  // check that we have an int4 flag column
  if (tupdesc === null || nargs + 1 !== tupdesc.natts || TupleDescAttr(tupdesc, nargs).atttypid !== INT4OID) {
    throw elog(21, $c, 1152, 'hypothetical_check_argtypes')("type mismatch in hypothetical-set function");
  }
  // check that direct args match in type with aggregated args
  for (i = 0; i < nargs; i++) {
    const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    if (get_fn_expr_argtype(fcinfo.flinfo, i + 1) !== attr.atttypid) {
      throw elog(21, $c, 1160, 'hypothetical_check_argtypes')("type mismatch in hypothetical-set function");
    }
  }
}

/**
 * compute rank of hypothetical row
 *
 * flag should be -1 to sort hypothetical row ahead of its peers, or +1
 * to sort behind.
 * total number of regular rows is returned into *number_of_rows.
 */
export function hypothetical_rank_common(fcinfo: FunctionCallInfoBaseData, flag: number, number_of_rows: Arr<bigint>): bigint {
  let nargs: number = fcinfo.nargs - 1;
  let rank: bigint = 1n;
  let osastate: OSAPerGroupState = null;
  let slot: TupleTableSlot = null;
  let i: number = 0;
  // If there were no regular rows, the rank is always 1
  if (fcinfo.args[0].isnull) {
    number_of_rows[0] = 0n;
    return 1n;
  }
  osastate = DatumGetPointer(fcinfo.args[0].value);
  number_of_rows[0] = osastate.number_of_rows;
  // Adjust nargs to be the number of direct (or aggregated) args
  if (nargs % 2 !== 0) {
    throw elog(21, $c, 1195, 'hypothetical_rank_common')("wrong number of arguments in hypothetical-set function");
  }
  nargs = Math.trunc(nargs / 2);
  hypothetical_check_argtypes(fcinfo, nargs, osastate.qstate.tupdesc);
  // because we need a hypothetical row, we can't share transition state
  // insert the hypothetical row into the sort
  slot = osastate.qstate.tupslot;
  ExecClearTuple(slot);
  for (i = 0; i < nargs; i++) {
    slot.tts_values[i] = fcinfo.args[i + 1].value;
    slot.tts_isnull[i] = fcinfo.args[i + 1].isnull;
  }
  slot.tts_values[i] = Int32GetDatum(flag);
  slot.tts_isnull[i] = false;
  ExecStoreVirtualTuple(slot);
  tuplesort_puttupleslot(osastate.sortstate, slot);
  // finish the sort
  tuplesort_performsort(osastate.sortstate);
  osastate.sort_done = true;
  // iterate till we find the hypothetical row
  while (tuplesort_gettupleslot(osastate.sortstate, true, true, slot, null)) {
    const isnull = [false];
    const d: Datum = slot_getattr(slot, nargs + 1, isnull);
    if (!isnull[0] && DatumGetInt32(d) !== 0) {
      break;
    }
    rank++;
    CHECK_FOR_INTERRUPTS();
  }
  ExecClearTuple(slot);
  return rank;
}

/** rank()  - rank of hypothetical row */
export function hypothetical_rank_final(fcinfo: FunctionCallInfoBaseData): Datum {
  let rank: bigint = 0n;
  const rowcount = [0n];
  rank = hypothetical_rank_common(fcinfo, -1, rowcount);
  return Int64GetDatum(rank);
}

/** percent_rank()  - percentile rank of hypothetical row */
export function hypothetical_percent_rank_final(fcinfo: FunctionCallInfoBaseData): Datum {
  let rank: bigint = 0n;
  const rowcount = [0n];
  let result_val: number = 0;
  rank = hypothetical_rank_common(fcinfo, -1, rowcount);
  if (rowcount[0] === 0n) {
    return Float8GetDatum(0);
  }
  result_val = Number(BigInt.asIntN(64, rank - 1n)) / Number(rowcount[0]);
  return Float8GetDatum(result_val);
}

/** cume_dist()  - cumulative distribution of hypothetical row */
export function hypothetical_cume_dist_final(fcinfo: FunctionCallInfoBaseData): Datum {
  let rank: bigint = 0n;
  const rowcount = [0n];
  let result_val: number = 0;
  rank = hypothetical_rank_common(fcinfo, 1, rowcount);
  result_val = Number(rank) / Number(BigInt.asIntN(64, rowcount[0] + 1n));
  return Float8GetDatum(result_val);
}

/** dense_rank() - rank of hypothetical row without gaps in ranking */
export function hypothetical_dense_rank_final(fcinfo: FunctionCallInfoBaseData): Datum {
  let econtext: ExprContext = null;
  let compareTuple: ExprState = null;
  let nargs: number = fcinfo.nargs - 1;
  let rank: bigint = 1n;
  let duplicate_count: bigint = 0n;
  let osastate: OSAPerGroupState = null;
  let numDistinctCols: number = 0;
  const abbrevVal: Datum[] = [0];
  let abbrevOld: Datum = 0;
  let slot: TupleTableSlot = null;
  let extraslot: TupleTableSlot = null;
  let slot2: TupleTableSlot = null;
  let i: number = 0;
  // If there were no regular rows, the rank is always 1
  if (fcinfo.args[0].isnull) {
    return Int64GetDatum(rank);
  }
  osastate = DatumGetPointer(fcinfo.args[0].value);
  econtext = osastate.qstate.econtext;
  if (econtext === null) {
    let oldcontext: MemoryContextData = null;
    // Make sure to we create econtext under correct parent context.
    oldcontext = MemoryContextSwitchTo(osastate.qstate.qcontext);
    osastate.qstate.econtext = CreateStandaloneExprContext();
    econtext = osastate.qstate.econtext;
    MemoryContextSwitchTo(oldcontext);
  }
  // Adjust nargs to be the number of direct (or aggregated) args
  if (nargs % 2 !== 0) {
    throw elog(21, $c, 1333, 'hypothetical_dense_rank_final')("wrong number of arguments in hypothetical-set function");
  }
  nargs = Math.trunc(nargs / 2);
  hypothetical_check_argtypes(fcinfo, nargs, osastate.qstate.tupdesc);
  // When comparing tuples, we can omit the flag column since we will only
  // compare rows with flag == 0.
  numDistinctCols = osastate.qstate.numSortCols - 1;
  // Build tuple comparator, if we didn't already
  compareTuple = osastate.qstate.compareTuple;
  if (compareTuple === null) {
    const sortColIdx: Arr<AttrNumber> = osastate.qstate.sortColIdx;
    let oldContext: MemoryContextData = null;
    oldContext = MemoryContextSwitchTo(osastate.qstate.qcontext);
    compareTuple = execTuplesMatchPrepare(osastate.qstate.tupdesc, numDistinctCols, sortColIdx, osastate.qstate.eqOperators, osastate.qstate.sortCollations, null);
    MemoryContextSwitchTo(oldContext);
    osastate.qstate.compareTuple = compareTuple;
  }
  // because we need a hypothetical row, we can't share transition state
  // insert the hypothetical row into the sort
  slot = osastate.qstate.tupslot;
  ExecClearTuple(slot);
  for (i = 0; i < nargs; i++) {
    slot.tts_values[i] = fcinfo.args[i + 1].value;
    slot.tts_isnull[i] = fcinfo.args[i + 1].isnull;
  }
  slot.tts_values[i] = Int32GetDatum(-1);
  slot.tts_isnull[i] = false;
  ExecStoreVirtualTuple(slot);
  tuplesort_puttupleslot(osastate.sortstate, slot);
  // finish the sort
  tuplesort_performsort(osastate.sortstate);
  osastate.sort_done = true;
  // We alternate fetching into tupslot and extraslot so that we have the
  // previous row available for comparisons.  This is accomplished by
  // swapping the slot pointer variables after each row.
  extraslot = MakeSingleTupleTableSlot(osastate.qstate.tupdesc, TTSOpsMinimalTuple);
  slot2 = extraslot;
  // iterate till we find the hypothetical row
  while (tuplesort_gettupleslot(osastate.sortstate, true, true, slot, abbrevVal)) {
    const isnull = [false];
    const d: Datum = slot_getattr(slot, nargs + 1, isnull);
    let tmpslot: TupleTableSlot = null;
    if (!isnull[0] && DatumGetInt32(d) !== 0) {
      break;
    }
    // count non-distinct tuples
    econtext.ecxt_outertuple = slot;
    econtext.ecxt_innertuple = slot2;
    if (!(slot2 === null || (slot2.tts_flags & 2) !== 0) && abbrevVal[0] === abbrevOld && ExecQualAndReset(compareTuple, econtext)) {
      duplicate_count++;
    }
    tmpslot = slot2;
    slot2 = slot;
    slot = tmpslot;
    // avoid ExecQual() calls by reusing abbreviated keys
    abbrevOld = abbrevVal[0];
    rank++;
    CHECK_FOR_INTERRUPTS();
  }
  ExecClearTuple(slot);
  ExecClearTuple(slot2);
  ExecDropSingleTupleTableSlot(extraslot);
  rank = BigInt.asIntN(64, rank - duplicate_count);
  return Int64GetDatum(rank);
}

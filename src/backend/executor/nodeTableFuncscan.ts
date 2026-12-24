// nodeTableFuncscan.c
//   Support routines for scanning RangeTableFunc (XMLTABLE like functions).
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeTableFuncscan.c
import { BuildDescFromLists } from '../access/common/tupdesc.ts';
import { ExecInitExpr, ExecInitExprList, ExecInitQual } from './execExpr.ts';
import { ExecAssignScanProjectionInfo, ExecScan, ExecScanReScan } from './execScan.ts';
import { ExecInitResultTypeTL, ExecInitScanTupleSlot, TTSOpsMinimalTuple } from './execTuples.ts';
import { ExecAssignExprContext } from './execUtils.ts';
import { bms_is_member } from '../nodes/bitmapset.ts';
import { JsonbTableRoutine } from '../utils/adt/jsonpath_exec.ts';
import { text_to_cstring } from '../utils/adt/varlena.ts';
import { XmlTableRoutine } from '../utils/adt/xml.ts';
import { getTypeInputInfo } from '../utils/cache/lsyscache.ts';
import { errcode, errdetail, errmsg } from '../utils/error/elog.ts';
import { fmgr_info } from '../utils/fmgr/fmgr.ts';
import { work_mem } from '../utils/init/globals.ts';
import { CurrentMemoryContext, MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { tuplestore_begin_heap, tuplestore_end, tuplestore_gettupleslot, tuplestore_putvalues, tuplestore_rescan } from '../utils/sort/tuplestore.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { ExecEvalExpr } from '../../include/executor/executor.inline.ts';
import { ExecClearTuple } from '../../include/executor/tuptable.inline.ts';
import { FmgrInfo } from '../../include/fmgr.ts';
import { TableFuncScanState } from '../../include/nodes/execnodes.ts';
import { T_TableFuncScanState } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_head, lnext } from '../../include/nodes/pg_list.inline.ts';
import { TFT_XMLTABLE } from '../../include/nodes/primnodes.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Ptr, allocObjs, makeNode, numbers, subArr } from '../../runtime/c.ts';
import { DatumGetPointer, Int32GetDatum } from '../../runtime/datum.ts';
import { catchError, ereport, rethrow, tryEnd, tryStart } from '../../runtime/error.ts';
import { AllocSetContextCreateInternal } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { TableFuncRoutine } from '../../include/executor/tablefunc.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { EState, ExprContext, ExprState, PlanState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { ForBothState, ForEachState } from '../../include/nodes/pg_list.ts';
import type { TableFuncScan } from '../../include/nodes/plannodes.ts';
import type { Expr, TableFunc } from '../../include/nodes/primnodes.ts';
import type { String } from '../../include/nodes/value.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'nodeTableFuncscan.c';

// INTERFACE ROUTINES
//   ExecTableFuncScan    scans a function.
//   ExecFunctionNext    retrieve next tuple in sequential order.
//   ExecInitTableFuncScan  creates and initializes a TableFuncscan node.
//   ExecEndTableFuncScan    releases any storage allocated.
//   ExecReScanTableFuncScan rescans the function

// Scan Support

/**
 *   TableFuncNext
 *
 *   This is a workhorse for ExecTableFuncScan
 */
export function TableFuncNext(node: TableFuncScanState): TupleTableSlot {
  let scanslot: TupleTableSlot = null;
  scanslot = node.ss_ScanTupleSlot;
  // If first time through, read all tuples from function and put them in a
  // tuplestore. Subsequent calls just fetch tuples from tuplestore.
  if (node.tupstore === null) {
    tfuncFetchRows(node, node.ps_ExprContext);
  }
  // Get the next tuple from tuplestore.
  tuplestore_gettupleslot(node.tupstore, true, false, scanslot);
  return scanslot;
}

/** TableFuncRecheck -- access method routine to recheck a tuple in EvalPlanQual */
export function TableFuncRecheck(node: TableFuncScanState, slot: TupleTableSlot): boolean {
  // nothing to check
  return true;
}

/**
 *   ExecTableFuncScan(node)
 *
 *   Scans the function sequentially and returns the next qualifying
 *   tuple.
 *   We call the ExecScan() routine and pass it the appropriate
 *   access method functions.
 */
export function ExecTableFuncScan(pstate: PlanState): TupleTableSlot {
  const node: TableFuncScanState = pstate as any as TableFuncScanState;
  return ExecScan(node, TableFuncNext as any, TableFuncRecheck as any);
}

/** ExecInitTableFuncScan */
export function ExecInitTableFuncScan(node: TableFuncScan, estate: EState, eflags: number): TableFuncScanState {
  let scanstate: TableFuncScanState = null;
  const tf: TableFunc = node.tablefunc;
  let tupdesc: TupleDescData = null;
  let i: number = 0;
  // check for unsupported flags
  // TableFuncscan should not have any children.
  // create new ScanState for node
  scanstate = makeNode(TableFuncScanState, T_TableFuncScanState);
  scanstate.plan = node;
  scanstate.state = estate;
  scanstate.ExecProcNode = ExecTableFuncScan;
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, scanstate);
  // initialize source tuple type
  tupdesc = BuildDescFromLists(tf.colnames, tf.coltypes, tf.coltypmods, tf.colcollations);
  // and the corresponding scan slot
  ExecInitScanTupleSlot(estate, scanstate, tupdesc, TTSOpsMinimalTuple, 0);
  // Initialize result type and projection.
  ExecInitResultTypeTL(scanstate);
  ExecAssignScanProjectionInfo(scanstate);
  // initialize child expressions
  scanstate.qual = ExecInitQual(node.qual, scanstate);
  // Only XMLTABLE and JSON_TABLE are supported currently
  scanstate.routine = tf.functype === TFT_XMLTABLE ? XmlTableRoutine : JsonbTableRoutine;
  scanstate.perTableCxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("TableFunc per value context"), 0, 8192, 8388608);
  scanstate.opaque = null; // initialized at runtime
  scanstate.ns_names = tf.ns_names;
  scanstate.ns_uris = ExecInitExprList(tf.ns_uris, scanstate);
  scanstate.docexpr = ExecInitExpr(tf.docexpr as any as Expr, scanstate);
  scanstate.rowexpr = ExecInitExpr(tf.rowexpr as any as Expr, scanstate);
  scanstate.colexprs = ExecInitExprList(tf.colexprs, scanstate);
  scanstate.coldefexprs = ExecInitExprList(tf.coldefexprs, scanstate);
  scanstate.colvalexprs = ExecInitExprList(tf.colvalexprs, scanstate);
  scanstate.passingvalexprs = ExecInitExprList(tf.passingvalexprs, scanstate);
  scanstate.notnulls = tf.notnulls;
  // these are allocated now and initialized later
  scanstate.in_functions = allocObjs(FmgrInfo, tupdesc.natts);
  scanstate.typioparams = numbers(Uint32Array, tupdesc.natts);
  // Fill in the necessary fmgr infos.
  for (i = 0; i < tupdesc.natts; i++) {
    const in_funcid = [0];
    getTypeInputInfo(TupleDescAttr(tupdesc, i).atttypid, in_funcid, subArr(scanstate.typioparams, i));
    fmgr_info(in_funcid[0], FmgrInfo.at(scanstate.in_functions, i));
  }
  return scanstate;
}

/**
 *   ExecEndTableFuncScan
 *
 *   frees any storage allocated through C routines.
 */
export function ExecEndTableFuncScan(node: TableFuncScanState): void {
  // Release tuplestore resources
  if (node.tupstore !== null) {
    tuplestore_end(node.tupstore);
  }
  node.tupstore = null;
}

/**
 *   ExecReScanTableFuncScan
 *
 *   Rescans the relation.
 */
export function ExecReScanTableFuncScan(node: TableFuncScanState): void {
  const chgparam: Bitmapset = node.chgParam;
  if (node.ps_ResultTupleSlot) {
    ExecClearTuple(node.ps_ResultTupleSlot);
  }
  ExecScanReScan(node);
  // Recompute when parameters are changed.
  if (chgparam) {
    if (node.tupstore !== null) {
      tuplestore_end(node.tupstore);
      node.tupstore = null;
    }
  }
  if (node.tupstore !== null) {
    tuplestore_rescan(node.tupstore);
  }
}

/**
 *   tfuncFetchRows
 *
 *   Read rows from a TableFunc producer
 */
export function tfuncFetchRows(tstate: TableFuncScanState, econtext: ExprContext): void {
  const routine: TableFuncRoutine = tstate.routine;
  let oldcxt: MemoryContextData = null;
  let value: Datum = 0;
  const isnull = [false];
  // build tuplestore for the result
  oldcxt = MemoryContextSwitchTo(econtext.ecxt_per_query_memory);
  tstate.tupstore = tuplestore_begin_heap(false, false, work_mem);
  // Each call to fetch a new set of rows - of which there may be very many
  // if XMLTABLE or JSON_TABLE is being used in a lateral join - will
  // allocate a possibly substantial amount of memory, so we cannot use the
  // per-query context here. perTableCxt now serves the same function as
  // "argcontext" does in FunctionScan - a place to store per-one-call (i.e.
  // one result table) lifetime data (as opposed to per-query or
  // per-result-tuple).
  MemoryContextSwitchTo(tstate.perTableCxt);
  const $ctx1 = tryStart();
  try {
    {
      routine.InitOpaque(tstate, tstate.ss_ScanTupleSlot.tts_tupleDescriptor.natts);
      // If evaluating the document expression returns NULL, the table
      // expression is empty and we return immediately.
      value = ExecEvalExpr(tstate.docexpr, econtext, isnull);
      if (!isnull[0]) {
        // otherwise, pass the document value to the table builder
        tfuncInitialize(tstate, econtext, value);
        // initialize ordinality counter
        tstate.ordinal = 1n;
        // Load all rows into the tuplestore, and we're done
        tfuncLoadRows(tstate, econtext);
      }
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      if (tstate.opaque !== null) {
        routine.DestroyOpaque(tstate);
      }
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  // clean up and return to original memory context
  if (tstate.opaque !== null) {
    routine.DestroyOpaque(tstate);
    tstate.opaque = null;
  }
  MemoryContextSwitchTo(oldcxt);
  MemoryContextReset(tstate.perTableCxt);
}

/**
 * Fill in namespace declarations, the row filter, and column filters in a
 * table expression builder context.
 */
export function tfuncInitialize(tstate: TableFuncScanState, econtext: ExprContext, doc: Datum): void {
  const routine: TableFuncRoutine = tstate.routine;
  let tupdesc: TupleDescData = null;
  let lc1: ListCell = null;
  let lc2: ListCell = null;
  const isnull = [false];
  let colno: number = 0;
  let value: Datum = 0;
  const ordinalitycol: number = (tstate.plan as any as TableFuncScan).tablefunc.ordinalitycol;
  // Install the document as a possibly-toasted Datum into the tablefunc
  // context.
  routine.SetDocument(tstate, doc);
  // Evaluate namespace specifications
  for (let lc1__state = { l1: tstate.ns_uris, l2: tstate.ns_names, i: 0 } as ForBothState; (lc1 = lc1__state.l1 !== null && lc1__state.i < lc1__state.l1.length ? ListCell.at(lc1__state.l1.elements, lc1__state.i) : null, lc2 = lc1__state.l2 !== null && lc1__state.i < lc1__state.l2.length ? ListCell.at(lc1__state.l2.elements, lc1__state.i) : null, lc1 !== null && lc2 !== null); lc1__state.i++) {
    const expr: ExprState = lc1.ptr_value;
    const ns_node: String = lc2.ptr_value;
    let ns_uri: Ptr = null;
    let ns_name: Ptr = null;
    value = ExecEvalExpr(expr, econtext, isnull);
    if (isnull[0]) {
      throw ereport(21, $c, 369, 'tfuncInitialize')(errcode(67108994), errmsg("namespace URI must not be null"));
    }
    ns_uri = text_to_cstring(DatumGetPointer(value));
    // DEFAULT is passed down to SetNamespace as NULL
    ns_name = ns_node ? ns_node.sval : null;
    routine.SetNamespace(tstate, ns_name, ns_uri);
  }
  // Install the row filter expression, if any, into the table builder
  // context.
  if (routine.SetRowFilter) {
    value = ExecEvalExpr(tstate.rowexpr, econtext, isnull);
    if (isnull[0]) {
      throw ereport(21, $c, 388, 'tfuncInitialize')(errcode(67108994), errmsg("row filter expression must not be null"));
    }
    routine.SetRowFilter(tstate, text_to_cstring(DatumGetPointer(value)));
  }
  // Install the column filter expressions into the table builder context.
  // If an expression is given, use that; otherwise the column name itself
  // is the column filter.
  colno = 0;
  tupdesc = tstate.ss_ScanTupleSlot.tts_tupleDescriptor;
  for (let lc1__state = { l: tstate.colexprs, i: 0 } as ForEachState; lc1__state.l !== null && lc1__state.i < lc1__state.l.length ? (lc1 = ListCell.at(lc1__state.l.elements, lc1__state.i), 1) : (lc1 = null, 0); lc1__state.i++) {
    let colfilter: Ptr = null;
    const att: FormData_pg_attribute = TupleDescAttr(tupdesc, colno);
    if (colno !== ordinalitycol) {
      const colexpr: ExprState = lc1.ptr_value;
      if (colexpr !== null) {
        value = ExecEvalExpr(colexpr, econtext, isnull);
        if (isnull[0]) {
          throw ereport(21, $c, 415, 'tfuncInitialize')(errcode(67108994), errmsg("column filter expression must not be null"), errdetail("Filter for column \"%s\" is null.", att.attname.data));
        }
        colfilter = text_to_cstring(DatumGetPointer(value));
      } else {
        colfilter = att.attname.data;
      }
      routine.SetColumnFilter(tstate, colfilter, colno);
    }
    colno++;
  }
}

/** Load all the rows from the TableFunc table builder into a tuplestore. */
export function tfuncLoadRows(tstate: TableFuncScanState, econtext: ExprContext): void {
  const routine: TableFuncRoutine = tstate.routine;
  const slot: TupleTableSlot = tstate.ss_ScanTupleSlot;
  const tupdesc: TupleDescData = slot.tts_tupleDescriptor;
  const values: Arr<Datum> = slot.tts_values;
  const nulls: Arr<boolean> = slot.tts_isnull;
  const natts: number = tupdesc.natts;
  let oldcxt: MemoryContextData = null;
  let ordinalitycol: number = 0;
  ordinalitycol = (tstate.plan as any as TableFuncScan).tablefunc.ordinalitycol;
  // We need a short-lived memory context that we can clean up each time
  // around the loop, to avoid wasting space. Our default per-tuple context
  // is fine for the job, since we won't have used it for anything yet in
  // this tuple cycle.
  oldcxt = MemoryContextSwitchTo(econtext.ecxt_per_tuple_memory);
  // Keep requesting rows from the table builder until there aren't any.
  while (routine.FetchRow(tstate)) {
    let cell: ListCell = list_head(tstate.coldefexprs);
    let colno: number = 0;
    CHECK_FOR_INTERRUPTS();
    ExecClearTuple(tstate.ss_ScanTupleSlot);
    // Obtain the value of each column for this row, installing them into
    // the slot; then add the tuple to the tuplestore.
    for (colno = 0; colno < natts; colno++) {
      const att: FormData_pg_attribute = TupleDescAttr(tupdesc, colno);
      if (colno === ordinalitycol) {
        // Fast path for ordinality column
        values[colno] = Int32GetDatum(Number(BigInt.asIntN(32, tstate.ordinal++)));
        nulls[colno] = false;
      } else {
        const isnull = [false];
        values[colno] = routine.GetValue(tstate, colno, att.atttypid, att.atttypmod, isnull);
        // No value?  Evaluate and apply the default, if any
        if (isnull[0] && cell !== null) {
          const coldefexpr: ExprState = cell.ptr_value;
          if (coldefexpr !== null) {
            values[colno] = ExecEvalExpr(coldefexpr, econtext, isnull);
          }
        }
        // Verify a possible NOT NULL constraint
        if (isnull[0] && bms_is_member(colno, tstate.notnulls)) {
          throw ereport(21, $c, 506, 'tfuncLoadRows')(errcode(67108994), errmsg("null is not allowed in column \"%s\"", att.attname.data));
        }
        nulls[colno] = isnull[0];
      }
      // advance list of default expressions
      if (cell !== null) {
        cell = lnext(tstate.coldefexprs, cell);
      }
    }
    tuplestore_putvalues(tstate.tupstore, tupdesc, values, nulls);
    MemoryContextReset(econtext.ecxt_per_tuple_memory);
  }
  MemoryContextSwitchTo(oldcxt);
}

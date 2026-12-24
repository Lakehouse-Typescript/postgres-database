// nodeFunctionscan.c
//   Support routines for scanning RangeFunctions (functions in rangetable).
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/nodeFunctionscan.c
import { BuildDescFromLists, CreateTemplateTupleDesc, CreateTupleDescCopy, TupleDescCopyEntry, TupleDescFinalize, TupleDescInitEntry, TupleDescInitEntryCollation } from '../access/common/tupdesc.ts';
import { ExecInitQual } from './execExpr.ts';
import { ExecInitTableFunctionResult, ExecMakeTableFunctionResult } from './execSRF.ts';
import { ExecAssignScanProjectionInfo, ExecScan, ExecScanReScan } from './execScan.ts';
import { BlessTupleDesc, ExecInitExtraTupleSlot, ExecInitResultTypeTL, ExecInitScanTupleSlot, ExecStoreVirtualTuple, TTSOpsMinimalTuple } from './execTuples.ts';
import { ExecAssignExprContext } from './execUtils.ts';
import { bms_overlap } from '../nodes/bitmapset.ts';
import { exprCollation } from '../nodes/nodeFuncs.ts';
import { get_expr_result_type } from '../utils/fmgr/funcapi.ts';
import { CurrentMemoryContext } from '../utils/mmgr/mcxt.ts';
import { tuplestore_end, tuplestore_gettupleslot, tuplestore_rescan } from '../utils/sort/tuplestore.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { INT8OID, RECORDOID } from '../../include/catalog/pg_type_d.ts';
import { EXEC_FLAG_BACKWARD } from '../../include/executor/executor.ts';
import { ExecClearTuple, slot_getallattrs } from '../../include/executor/tuptable.inline.ts';
import { TYPEFUNC_COMPOSITE, TYPEFUNC_COMPOSITE_DOMAIN, TYPEFUNC_SCALAR } from '../../include/funcapi.ts';
import { FunctionScanState } from '../../include/nodes/execnodes.ts';
import { T_FunctionScanState } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { $, Arr, Layout, Struct, allocObjs, elemAt, makeNode, toInt16 } from '../../runtime/c.ts';
import { Int64GetDatum } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { AllocSetContextCreateInternal } from '../../runtime/memory.ts';
import type { Tuplestorestate } from '../utils/sort/tuplestore.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { ScanDirection } from '../../include/access/sdir.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { TypeFuncClass } from '../../include/funcapi.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { EState, PlanState, SetExprState } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { RangeTblFunction } from '../../include/nodes/parsenodes.ts';
import type { ForEachState } from '../../include/nodes/pg_list.ts';
import type { FunctionScan } from '../../include/nodes/plannodes.ts';
import type { Expr } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/** Runtime data for each function being scanned. */
export class FunctionScanPerFuncState extends Struct {
  /** state of the expression being evaluated */
  setexpr: SetExprState = null;
  /** desc of the function result type */
  tupdesc: TupleDescData = null;
  /** expected number of result columns */
  colcount: number = 0;
  /** holds the function result set */
  tstore: Tuplestorestate = null;
  /** # of rows in result set, -1 if not known */
  rowcount: bigint = 0n;
  /** function result slot (or NULL) */
  func_slot: TupleTableSlot = null;
  $copy(s: any): void { this.setexpr = s.setexpr; this.tupdesc = s.tupdesc; this.colcount = s.colcount; this.tstore = s.tstore; this.rowcount = s.rowcount; this.func_slot = s.func_slot; }
  $clear(): void { this.setexpr = null; this.tupdesc = null; this.colcount = 0; this.tstore = null; this.rowcount = 0n; this.func_slot = null; }
  static at(p: FunctionScanPerFuncState, i: number): FunctionScanPerFuncState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["setexpr", 0, "ptr", 0], ["tupdesc", 8, "ptr", 0], ["colcount", 16, "i32", 0], ["tstore", 24, "ptr", 0], ["rowcount", 32, "i64", 0], ["func_slot", 40, "ptr", 0]];
}

/** For error reports. */
const $c = 'nodeFunctionscan.c';

// INTERFACE ROUTINES
//   ExecFunctionScan    scans a function.
//   ExecFunctionNext    retrieve next tuple in sequential order.
//   ExecInitFunctionScan  creates and initializes a functionscan node.
//   ExecEndFunctionScan    releases any storage allocated.
//   ExecReScanFunctionScan  rescans the function

// Runtime data for each function being scanned.

// state of the expression being evaluated

// desc of the function result type

// expected number of result columns

// holds the function result set

// # of rows in result set, -1 if not known

// function result slot (or NULL)

// Scan Support

/**
 *   FunctionNext
 *
 *   This is a workhorse for ExecFunctionScan
 */
export function FunctionNext(node: FunctionScanState): TupleTableSlot {
  let estate: EState = null;
  let direction: ScanDirection = 0;
  let scanslot: TupleTableSlot = null;
  let alldone: boolean = false;
  let oldpos: bigint = 0n;
  let funcno: number = 0;
  let att: number = 0;
  // get information from the estate and scan state
  estate = node.state;
  direction = estate.es_direction;
  scanslot = node.ss_ScanTupleSlot;
  if (node.simple) {
    // Fast path for the trivial case: the function return type and scan
    // result type are the same, so we fetch the function result straight
    // into the scan result slot. No need to update ordinality or
    // rowcounts either.
    let tstore: Tuplestorestate = node.funcstates.tstore;
    // If first time through, read all tuples from function and put them
    // in a tuplestore. Subsequent calls just fetch tuples from
    // tuplestore.
    if (tstore === null) {
      node.funcstates.tstore = tstore = ExecMakeTableFunctionResult(node.funcstates.setexpr, node.ps_ExprContext, node.argcontext, node.funcstates.tupdesc, (node.eflags & EXEC_FLAG_BACKWARD) !== 0);
      // paranoia - cope if the function, which may have constructed the
      // tuplestore itself, didn't leave it pointing at the start. This
      // call is fast, so the overhead shouldn't be an issue.
      tuplestore_rescan(tstore);
    }
    // Get the next tuple from tuplestore.
    tuplestore_gettupleslot(tstore, (direction | 0) === ForwardScanDirection, false, scanslot);
    return scanslot;
  }
  // Increment or decrement ordinal counter before checking for end-of-data,
  // so that we can move off either end of the result by 1 (and no more than
  // 1) without losing correct count.  See PortalRunSelect for why we can
  // assume that we won't be called repeatedly in the end-of-data state.
  oldpos = node.ordinal;
  if ((direction | 0) === ForwardScanDirection) {
    node.ordinal++;
  } else {
    node.ordinal--;
  }
  // Main loop over functions.
  //
  // We fetch the function results into func_slots (which match the function
  // return types), and then copy the values to scanslot (which matches the
  // scan result type), setting the ordinal column (if any) as well.
  ExecClearTuple(scanslot);
  att = 0;
  alldone = true;
  for (funcno = 0; funcno < node.nfuncs; funcno++) {
    const fs: FunctionScanPerFuncState = FunctionScanPerFuncState.at(node.funcstates, funcno);
    let i: number = 0;
    // If first time through, read all tuples from function and put them
    // in a tuplestore. Subsequent calls just fetch tuples from
    // tuplestore.
    if (fs.tstore === null) {
      fs.tstore = ExecMakeTableFunctionResult(fs.setexpr, node.ps_ExprContext, node.argcontext, fs.tupdesc, (node.eflags & EXEC_FLAG_BACKWARD) !== 0);
      // paranoia - cope if the function, which may have constructed the
      // tuplestore itself, didn't leave it pointing at the start. This
      // call is fast, so the overhead shouldn't be an issue.
      tuplestore_rescan(fs.tstore);
    }
    // Get the next tuple from tuplestore.
    //
    // If we have a rowcount for the function, and we know the previous
    // read position was out of bounds, don't try the read. This allows
    // backward scan to work when there are mixed row counts present.
    if (fs.rowcount !== -1n && fs.rowcount < oldpos) {
      ExecClearTuple(fs.func_slot);
    } else {
      tuplestore_gettupleslot(fs.tstore, (direction | 0) === ForwardScanDirection, false, fs.func_slot);
    }
    if (fs.func_slot === null || (fs.func_slot.tts_flags & 2) !== 0) {
      // If we ran out of data for this function in the forward
      // direction then we now know how many rows it returned. We need
      // to know this in order to handle backwards scans. The row count
      // we store is actually 1+ the actual number, because we have to
      // position the tuplestore 1 off its end sometimes.
      if ((direction | 0) === ForwardScanDirection && fs.rowcount === -1n) {
        fs.rowcount = node.ordinal;
      }
      // populate the result cols with nulls
      for (i = 0; i < fs.colcount; i++) {
        scanslot.tts_values[att] = 0;
        scanslot.tts_isnull[att] = true;
        att++;
      }
    } else {
      // we have a result, so just copy it to the result cols.
      slot_getallattrs(fs.func_slot);
      for (i = 0; i < fs.colcount; i++) {
        scanslot.tts_values[att] = fs.func_slot.tts_values[i];
        scanslot.tts_isnull[att] = fs.func_slot.tts_isnull[i];
        att++;
      }
      // We're not done until every function result is exhausted; we pad
      // the shorter results with nulls until then.
      alldone = false;
    }
  }
  // ordinal col is always last, per spec.
  if (node.ordinality) {
    scanslot.tts_values[att] = Int64GetDatum(node.ordinal);
    scanslot.tts_isnull[att] = false;
  }
  // If alldone, we just return the previously-cleared scanslot.  Otherwise,
  // finish creating the virtual tuple.
  if (!alldone) {
    ExecStoreVirtualTuple(scanslot);
  }
  return scanslot;
}

/** FunctionRecheck -- access method routine to recheck a tuple in EvalPlanQual */
export function FunctionRecheck(node: FunctionScanState, slot: TupleTableSlot): boolean {
  // nothing to check
  return true;
}

/**
 *   ExecFunctionScan(node)
 *
 *   Scans the function sequentially and returns the next qualifying
 *   tuple.
 *   We call the ExecScan() routine and pass it the appropriate
 *   access method functions.
 */
export function ExecFunctionScan(pstate: PlanState): TupleTableSlot {
  const node: FunctionScanState = pstate as any as FunctionScanState;
  return ExecScan(node, FunctionNext as any, FunctionRecheck as any);
}

/** ExecInitFunctionScan */
export function ExecInitFunctionScan(node: FunctionScan, estate: EState, eflags: number): FunctionScanState {
  let scanstate: FunctionScanState = null;
  const nfuncs: number = list_length(node.functions);
  let scan_tupdesc: TupleDescData = null;
  let i: number = 0;
  let natts: number = 0;
  let lc: ListCell = null;
  // check for unsupported flags
  // FunctionScan should not have any children.
  // create new ScanState for node
  scanstate = makeNode(FunctionScanState, T_FunctionScanState);
  scanstate.plan = node;
  scanstate.state = estate;
  scanstate.ExecProcNode = ExecFunctionScan;
  scanstate.eflags = eflags;
  // are we adding an ordinality column?
  scanstate.ordinality = node.funcordinality;
  scanstate.nfuncs = nfuncs;
  if (nfuncs === 1 && !node.funcordinality) {
    scanstate.simple = true;
  } else {
    scanstate.simple = false;
  }
  // Ordinal 0 represents the "before the first row" position.
  //
  // We need to track ordinal position even when not adding an ordinality
  // column to the result, in order to handle backwards scanning properly
  // with multiple functions with different result sizes. (We can't position
  // any individual function's tuplestore any more than 1 place beyond its
  // end, so when scanning backwards, we need to know when to start
  // including the function in the scan again.)
  scanstate.ordinal = 0n;
  // Miscellaneous initialization
  //
  // create expression context for node
  ExecAssignExprContext(estate, scanstate);
  scanstate.funcstates = allocObjs(FunctionScanPerFuncState, nfuncs);
  natts = 0;
  i = 0;
  for (let lc__state = { l: node.functions, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rtfunc: RangeTblFunction = lc.ptr_value;
    const funcexpr: Node = rtfunc.funcexpr;
    const colcount: number = rtfunc.funccolcount;
    const fs: FunctionScanPerFuncState = FunctionScanPerFuncState.at(scanstate.funcstates, i);
    const tupdesc = [null] as Arr<TupleDescData>;
    fs.setexpr = ExecInitTableFunctionResult(funcexpr as any as Expr, scanstate.ps_ExprContext, scanstate);
    // Don't allocate the tuplestores; the actual calls to the functions
    // do that.  NULL means that we have not called the function yet (or
    // need to call it again after a rescan).
    fs.tstore = null;
    fs.rowcount = -1n;
    // Now build a tupdesc showing the result type we expect from the
    // function.  If we have a coldeflist then that takes priority (note
    // the parser enforces that there is one if the function's nominal
    // output type is RECORD).  Otherwise use get_expr_result_type.
    //
    // Note that if the function returns a named composite type, that may
    // now contain more or different columns than it did when the plan was
    // made.  For both that and the RECORD case, we need to check tuple
    // compatibility.  ExecMakeTableFunctionResult handles some of this,
    // and CheckVarSlotCompatibility provides a backstop.
    if (rtfunc.funccolnames !== null) {
      tupdesc[0] = BuildDescFromLists(rtfunc.funccolnames, rtfunc.funccoltypes, rtfunc.funccoltypmods, rtfunc.funccolcollations);
      // For RECORD results, make sure a typmod has been assigned.  (The
      // function should do this for itself, but let's cover things in
      // case it doesn't.)
      BlessTupleDesc(tupdesc[0]);
    } else {
      let functypclass: TypeFuncClass = 0;
      const funcrettype = [0];
      functypclass = get_expr_result_type(funcexpr, funcrettype, tupdesc);
      if (functypclass === TYPEFUNC_COMPOSITE || functypclass === TYPEFUNC_COMPOSITE_DOMAIN) {
        // Composite data type, e.g. a table's row type
        // Must copy it out of typcache for safety
        tupdesc[0] = CreateTupleDescCopy(tupdesc[0]);
      } else if (functypclass === TYPEFUNC_SCALAR) {
        // Base data type, i.e. scalar
        tupdesc[0] = CreateTemplateTupleDesc(1);
        TupleDescInitEntry(tupdesc[0], 1, null, funcrettype[0], -1, 0);
        // don't care about the name here
        TupleDescInitEntryCollation(tupdesc[0], 1, exprCollation(funcexpr));
        TupleDescFinalize(tupdesc[0]);
      } else {
        // crummy error message, but parser should have caught this
        throw elog(21, $c, 423, 'ExecInitFunctionScan')("function in FROM has unsupported return type");
      }
    }
    fs.tupdesc = tupdesc[0];
    fs.colcount = colcount;
    // We only need separate slots for the function results if we are
    // doing ordinality or multiple functions; otherwise, we'll fetch
    // function results directly into the scan slot.
    if (!scanstate.simple) {
      fs.func_slot = ExecInitExtraTupleSlot(estate, fs.tupdesc, TTSOpsMinimalTuple);
    } else {
      fs.func_slot = null;
    }
    natts += colcount;
    i++;
  }
  // Create the combined TupleDesc
  //
  // If there is just one function without ordinality, the scan result
  // tupdesc is the same as the function result tupdesc --- except that we
  // may stuff new names into it below, so drop any rowtype label.
  if (scanstate.simple) {
    scan_tupdesc = CreateTupleDescCopy(scanstate.funcstates.tupdesc);
    scan_tupdesc.tdtypeid = RECORDOID;
    scan_tupdesc.tdtypmod = -1;
  } else {
    let attno: AttrNumber = 0;
    if (node.funcordinality) {
      natts++;
    }
    scan_tupdesc = CreateTemplateTupleDesc(natts);
    for (i = 0; i < nfuncs; i++) {
      const tupdesc: TupleDescData = FunctionScanPerFuncState.at(scanstate.funcstates, i).tupdesc;
      const colcount: number = FunctionScanPerFuncState.at(scanstate.funcstates, i).colcount;
      let j: number = 0;
      for (j = 1; j <= colcount; j++) {
        TupleDescCopyEntry(scan_tupdesc, ++attno, tupdesc, toInt16(j));
      }
    }
    // If doing ordinality, add a column of type "bigint" at the end
    if (node.funcordinality) {
      TupleDescInitEntry(scan_tupdesc, ++attno, null, INT8OID, -1, 0);
      // don't care about the name here
    }
    TupleDescFinalize(scan_tupdesc);
  }
  // Initialize scan slot and type.
  ExecInitScanTupleSlot(estate, scanstate, scan_tupdesc, TTSOpsMinimalTuple, 0);
  // Initialize result slot, type and projection.
  ExecInitResultTypeTL(scanstate);
  ExecAssignScanProjectionInfo(scanstate);
  // initialize child expressions
  scanstate.qual = ExecInitQual(node.qual, scanstate);
  // Create a memory context that ExecMakeTableFunctionResult can use to
  // evaluate function arguments in.  We can't use the per-tuple context for
  // this because it gets reset too often; but we don't want to leak
  // evaluation results into the query-lifespan context either.  We just
  // need one context, because we evaluate each function separately.
  scanstate.argcontext = AllocSetContextCreateInternal(CurrentMemoryContext, $("Table function arguments"), 0, 8192, 8388608);
  return scanstate;
}

/**
 *   ExecEndFunctionScan
 *
 *   frees any storage allocated through C routines.
 */
export function ExecEndFunctionScan(node: FunctionScanState): void {
  let i: number = 0;
  // Release slots and tuplestore resources
  for (i = 0; i < node.nfuncs; i++) {
    const fs: FunctionScanPerFuncState = FunctionScanPerFuncState.at(node.funcstates, i);
    if (fs.tstore !== null) {
      tuplestore_end(FunctionScanPerFuncState.at(node.funcstates, i).tstore);
      fs.tstore = null;
    }
  }
}

/**
 *   ExecReScanFunctionScan
 *
 *   Rescans the relation.
 */
export function ExecReScanFunctionScan(node: FunctionScanState): void {
  const scan: FunctionScan = node.plan as any as FunctionScan;
  let i: number = 0;
  const chgparam: Bitmapset = node.chgParam;
  if (node.ps_ResultTupleSlot) {
    ExecClearTuple(node.ps_ResultTupleSlot);
  }
  for (i = 0; i < node.nfuncs; i++) {
    const fs: FunctionScanPerFuncState = FunctionScanPerFuncState.at(node.funcstates, i);
    if (fs.func_slot) {
      ExecClearTuple(fs.func_slot);
    }
  }
  ExecScanReScan(node);
  // Here we have a choice whether to drop the tuplestores (and recompute
  // the function outputs) or just rescan them.  We must recompute if an
  // expression contains changed parameters, else we rescan.
  //
  // XXX maybe we should recompute if the function is volatile?  But in
  // general the executor doesn't conditionalize its actions on that.
  if (chgparam) {
    let lc: ListCell = null;
    i = 0;
    for (let lc__state = { l: scan.functions, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const rtfunc: RangeTblFunction = lc.ptr_value;
      if (bms_overlap(chgparam, rtfunc.funcparams)) {
        if (FunctionScanPerFuncState.at(node.funcstates, i).tstore !== null) {
          tuplestore_end(FunctionScanPerFuncState.at(node.funcstates, i).tstore);
          FunctionScanPerFuncState.at(node.funcstates, i).tstore = null;
        }
        FunctionScanPerFuncState.at(node.funcstates, i).rowcount = -1n;
      }
      i++;
    }
  }
  // Reset ordinality counter
  node.ordinal = 0n;
  // Make sure we rewind any remaining tuplestores
  for (i = 0; i < node.nfuncs; i++) {
    if (FunctionScanPerFuncState.at(node.funcstates, i).tstore !== null) {
      tuplestore_rescan(FunctionScanPerFuncState.at(node.funcstates, i).tstore);
    }
  }
}

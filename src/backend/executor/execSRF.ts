// execSRF.c
//   Routines implementing the API for set-returning functions
//
// This file serves nodeFunctionscan.c and nodeProjectSet.c, providing
// common code for calling set-returning functions according to the
// ReturnSetInfo API.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/executor/execSRF.c
import { DatumGetHeapTupleHeader, heap_datum_check } from '../access/common/heaptuple.ts';
import { CreateTemplateTupleDesc, CreateTupleDescCopy, FreeTupleDesc, TupleDescFinalize, TupleDescInitEntry } from '../access/common/tupdesc.ts';
import { aclcheck_error, object_aclcheck } from '../catalog/aclchk.ts';
import { RunFunctionExecuteHook, object_access_hook } from '../catalog/objectaccess.ts';
import { ExecInitExpr, ExecInitExprList } from './execExpr.ts';
import { ExecDropSingleTupleTableSlot, ExecFetchSlotHeapTupleDatum, MakeSingleTupleTableSlot, TTSOpsMinimalTuple } from './execTuples.ts';
import { RegisterExprContextCallback, executor_errposition } from './execUtils.ts';
import { exprLocation, exprType } from '../nodes/nodeFuncs.ts';
import { IsBinaryCoercible } from '../parser/parse_coerce.ts';
import { pgstat_end_function_usage, pgstat_init_function_usage } from '../utils/activity/pgstat_function.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { get_func_name, type_is_rowtype } from '../utils/cache/lsyscache.ts';
import { lookup_rowtype_tupdesc_copy } from '../utils/cache/typcache.ts';
import { errcode, errdetail, errdetail_plural, errmsg, errmsg_plural } from '../utils/error/elog.ts';
import { fmgr_info_cxt } from '../utils/fmgr/fmgr.ts';
import { get_expr_result_type } from '../utils/fmgr/funcapi.ts';
import { work_mem } from '../utils/init/globals.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { tuplestore_begin_heap, tuplestore_end, tuplestore_gettupleslot, tuplestore_puttuple, tuplestore_putvalues } from '../utils/sort/tuplestore.ts';
import { HeapTupleData } from '../../include/access/htup.ts';
import { HeapTupleHeaderGetDatumLength, HeapTupleHeaderGetTypMod, HeapTupleHeaderGetTypeId, HeapTupleHeaderIsVersionedDatum } from '../../include/access/htup_details.inline.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { RECORDOID } from '../../include/catalog/pg_type_d.ts';
import { ExecEvalExpr } from '../../include/executor/executor.inline.ts';
import { ExecClearTuple, slot_getattr } from '../../include/executor/tuptable.inline.ts';
import { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import { TYPEFUNC_COMPOSITE, TYPEFUNC_COMPOSITE_DOMAIN, TYPEFUNC_RECORD, TYPEFUNC_SCALAR } from '../../include/funcapi.ts';
import { ExprEndResult, ExprMultipleResult, ExprSingleResult, ReturnSetInfo, SFRM_Materialize, SFRM_Materialize_Preferred, SFRM_Materialize_Random, SFRM_ValuePerCall, SetExprState } from '../../include/nodes/execnodes.ts';
import { T_FuncExpr, T_OpExpr, T_ReturnSetInfo, T_SetExprState } from '../../include/nodes/nodes.ts';
import { ACL_EXECUTE, OBJECT_FUNCTION } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { FUNC_MAX_ARGS } from '../../include/pg_config_manual.ts';
import { PgStat_FunctionCallUsage } from '../../include/pgstat.ts';
import { NullableDatum } from '../../include/postgres.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ACLCHECK_OK } from '../../include/utils/acl.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, allocOf, fillAs, makeNode, newArray, toInt16 } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { Tuplestorestate } from '../utils/sort/tuplestore.ts';
import type { HeapTupleHeaderData } from '../../include/access/htup_details.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { TypeFuncClass } from '../../include/funcapi.ts';
import type { ExprContext, ExprDoneCond, ExprState, PlanState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Expr, FuncExpr, OpExpr } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { AclResult } from '../../include/utils/acl.ts';

/** For error reports. */
const $c = 'execSRF.c';

// static function decls

/**
 * Prepare function call in FROM (ROWS FROM) for execution.
 *
 * This is used by nodeFunctionscan.c.
 */
export function ExecInitTableFunctionResult(expr: Expr, econtext: ExprContext, parent: PlanState): SetExprState {
  const state_: SetExprState = makeNode(SetExprState, T_SetExprState);
  state_.funcReturnsSet = false;
  state_.expr = expr;
  state_.func.fn_oid = InvalidOid;
  // Normally the passed expression tree will be a FuncExpr, since the
  // grammar only allows a function call at the top level of a table
  // function reference.  However, if the function doesn't return set then
  // the planner might have replaced the function call via constant-folding
  // or inlining.  So if we see any other kind of expression node, execute
  // it via the general ExecEvalExpr() code.  That code path will not
  // support set-returning functions buried in the expression, though.
  if ((expr as any as Node).type === T_FuncExpr) {
    const func: FuncExpr = expr as any as FuncExpr;
    state_.funcReturnsSet = func.funcretset;
    state_.args = ExecInitExprList(func.args, parent);
    init_sexpr(func.funcid, func.inputcollid, expr, state_, parent, econtext.ecxt_per_query_memory, func.funcretset, false);
  } else {
    state_.elidedFuncState = ExecInitExpr(expr, parent);
  }
  return state_;
}

/**
 *   ExecMakeTableFunctionResult
 *
 * Evaluate a table function, producing a materialized result in a Tuplestore
 * object.
 *
 * This is used by nodeFunctionscan.c.
 */
export function ExecMakeTableFunctionResult(setexpr: SetExprState, econtext: ExprContext, argContext: MemoryContextData, expectedDesc: TupleDescData, randomAccess: boolean): Tuplestorestate {
  let tupstore: Tuplestorestate = null;
  let tupdesc: TupleDescData = null;
  let funcrettype: Oid = 0;
  let returnsTuple: boolean = false;
  let returnsSet: boolean = false;
  let fcinfo: FunctionCallInfoBaseData = null;
  let fcusage: PgStat_FunctionCallUsage;
  let rsinfo: ReturnSetInfo;
  let tmptup: HeapTupleData;
  let callerContext: MemoryContextData = null;
  let first_time: boolean = false;
  no_function_result: {
    tupstore = null;
    tupdesc = null;
    returnsSet = false;
    fcusage = new PgStat_FunctionCallUsage();
    rsinfo = new ReturnSetInfo();
    tmptup = new HeapTupleData();
    first_time = true;
    // Execute per-tablefunc actions in appropriate context.
    //
    // The FunctionCallInfo needs to live across all the calls to a
    // ValuePerCall function, so it can't be allocated in the per-tuple
    // context. Similarly, the function arguments need to be evaluated in a
    // context that is longer lived than the per-tuple context: The argument
    // values would otherwise disappear when we reset that context in the
    // inner loop.  As the caller's CurrentMemoryContext is typically a
    // query-lifespan context, we don't want to leak memory there.  We require
    // the caller to pass a separate memory context that can be used for this,
    // and can be reset each time through to avoid bloat.
    MemoryContextReset(argContext);
    callerContext = MemoryContextSwitchTo(argContext);
    funcrettype = exprType(setexpr.expr as any as Node);
    returnsTuple = type_is_rowtype(funcrettype);
    // Prepare a resultinfo node for communication.  We always do this even if
    // not expecting a set result, so that we can pass expectedDesc.  In the
    // generic-expression case, the expression doesn't actually get to see the
    // resultinfo, but set it up anyway because we use some of the fields as
    // our own state variables.
    rsinfo.type = T_ReturnSetInfo;
    rsinfo.econtext = econtext;
    rsinfo.expectedDesc = expectedDesc;
    rsinfo.allowedModes = SFRM_ValuePerCall | SFRM_Materialize | SFRM_Materialize_Preferred;
    if (randomAccess) {
      rsinfo.allowedModes |= SFRM_Materialize_Random;
    }
    rsinfo.returnMode = SFRM_ValuePerCall;
    // isDone is filled below
    rsinfo.setResult = null;
    rsinfo.setDesc = null;
    fcinfo = allocOf(FunctionCallInfoBaseData, 32 /* args */ + NullableDatum.$size * list_length(setexpr.args));
    // Normally the passed expression tree will be a SetExprState, since the
    // grammar only allows a function call at the top level of a table
    // function reference.  However, if the function doesn't return set then
    // the planner might have replaced the function call via constant-folding
    // or inlining.  So if we see any other kind of expression node, execute
    // it via the general ExecEvalExpr() code; the only difference is that we
    // don't get a chance to pass a special ReturnSetInfo to any functions
    // buried in the expression.
    if (setexpr.elidedFuncState === null) {
      // This path is similar to ExecMakeFunctionResultSet.
      returnsSet = setexpr.funcReturnsSet;
      fcinfo.flinfo = setexpr.func;
      fcinfo.context = null;
      fcinfo.resultinfo = rsinfo as any as Node;
      fcinfo.fncollation = setexpr.fcinfo.fncollation;
      fcinfo.isnull = false;
      fcinfo.nargs = toInt16(list_length(setexpr.args));
      // evaluate the function's argument list
      ExecEvalFuncArgs(fcinfo, setexpr.args, econtext);
      // If function is strict, and there are any NULL arguments, skip
      // calling the function and act like it returned NULL (or an empty
      // set, in the returns-set case).
      if (setexpr.func.fn_strict) {
        let i: number = 0;
        for (i = 0; i < fcinfo.nargs; i++) {
          if (fcinfo.args[i].isnull) {
            break no_function_result;
          }
        }
      }
    } else {
      // Treat setexpr as a generic expression
      fcinfo.flinfo = null;
      fcinfo.context = null;
      fcinfo.resultinfo = null;
      fcinfo.fncollation = 0;
      fcinfo.isnull = false;
      fcinfo.nargs = 0;
    }
    // Switch to short-lived context for calling the function or expression.
    MemoryContextSwitchTo(econtext.ecxt_per_tuple_memory);
    // Loop to handle the ValuePerCall protocol (which is also the same
    // behavior needed in the generic ExecEvalExpr path).
    for (;;) {
      const result: Datum[] = [0];
      CHECK_FOR_INTERRUPTS();
      // Reset per-tuple memory context before each call of the function or
      // expression. This cleans up any local memory the function may leak
      // when called.
      MemoryContextReset(econtext.ecxt_per_tuple_memory);
      // Call the function or expression one time
      if (setexpr.elidedFuncState === null) {
        pgstat_init_function_usage(fcinfo, fcusage);
        fcinfo.isnull = false;
        rsinfo.isDone = ExprSingleResult;
        result[0] = fcinfo.flinfo.fn_addr(fcinfo);
        pgstat_end_function_usage(fcusage, rsinfo.isDone !== ExprMultipleResult);
      } else {
        result[0] = ExecEvalExpr(setexpr.elidedFuncState, econtext, fcinfo.isnull$);
        rsinfo.isDone = ExprSingleResult;
      }
      // Which protocol does function want to use?
      if (rsinfo.returnMode === SFRM_ValuePerCall) {
        // Check for end of result set.
        if (rsinfo.isDone === ExprEndResult) {
          break;
        }
        // If first time through, build tuplestore for result.  For a
        // scalar function result type, also make a suitable tupdesc.
        if (first_time) {
          const oldcontext: MemoryContextData = MemoryContextSwitchTo(econtext.ecxt_per_query_memory);
          tupstore = tuplestore_begin_heap(randomAccess, false, work_mem);
          rsinfo.setResult = tupstore;
          if (!returnsTuple) {
            tupdesc = CreateTemplateTupleDesc(1);
            TupleDescInitEntry(tupdesc, 1, $("column"), funcrettype, -1, 0);
            TupleDescFinalize(tupdesc);
            rsinfo.setDesc = tupdesc;
          }
          MemoryContextSwitchTo(oldcontext);
        }
        // Store current resultset item.
        if (returnsTuple) {
          if (!fcinfo.isnull) {
            const td: HeapTupleHeaderData = DatumGetHeapTupleHeader(result[0]);
            if (tupdesc === null) {
              const oldcontext: MemoryContextData = MemoryContextSwitchTo(econtext.ecxt_per_query_memory);
              // This is the first non-NULL result from the
              // function.  Use the type info embedded in the
              // rowtype Datum to look up the needed tupdesc.  Make
              // a copy for the query.
              tupdesc = lookup_rowtype_tupdesc_copy(HeapTupleHeaderGetTypeId(td), HeapTupleHeaderGetTypMod(td));
              rsinfo.setDesc = tupdesc;
              MemoryContextSwitchTo(oldcontext);
            } else {
              // Verify all later returned rows have same subtype;
              // necessary in case the type is RECORD.
              if (HeapTupleHeaderGetTypeId(td) !== tupdesc.tdtypeid || HeapTupleHeaderGetTypMod(td) !== tupdesc.tdtypmod) {
                throw ereport(21, $c, 316, 'ExecMakeTableFunctionResult')(errcode(67141764), errmsg("rows returned by function are not all of the same row type"));
              }
            }
            if (tupdesc.tdtypeid !== RECORDOID) {
              // If it's not a record type, check that the datum and
              // the tupledesc are still compatible.
              //
              // We do that here because after tuplestore_puttuple()
              // we don't have the necessary information anymore.
              // Right now tuplestore_puttuple() doesn't have the
              // tupledesc and thus can't perform this check.
              //
              // Note that this would not protect against problems
              // if the tupledesc could change across rows (we'd
              // leave differently shaped tuples in the tuplestore,
              // causing problems on retrieval), but the descriptor
              // luckily can't change.
              //
              // Because of the version normalization in
              // DatumGetHeapTupleHeader(), the tuple has to be
              // marked as a datum, and because this is the !=
              // RECORDOID branch, it should be versioned. For now
              // just Assert() that that is the case.
              if (HeapTupleHeaderIsVersionedDatum(td)) {
                heap_datum_check(td, tupdesc);
              }
            }
            // tuplestore_puttuple needs a HeapTuple not a bare
            // HeapTupleHeader, but it doesn't need all the fields.
            tmptup.t_len = HeapTupleHeaderGetDatumLength(td);
            tmptup.t_data = td;
            tuplestore_puttuple(tupstore, tmptup);
          } else {
            // NULL result from a tuple-returning function; expand it
            // to a row of all nulls.  We rely on the expectedDesc to
            // form such rows.  (Note: this would be problematic if
            // tuplestore_putvalues saved the tdtypeid/tdtypmod from
            // the provided descriptor, since that might not match
            // what we get from the function itself.  But it doesn't.)
            const natts: number = expectedDesc.natts;
            let nullflags: Arr<boolean> = null;
            nullflags = newArray(natts, false);
            fillAs(nullflags, "bool", 1, natts * 1);
            tuplestore_putvalues(tupstore, expectedDesc, null, nullflags);
          }
        } else {
          // Scalar-type case: just store the function result
          tuplestore_putvalues(tupstore, tupdesc, result, fcinfo.isnull$);
        }
        // Are we done?
        if (rsinfo.isDone !== ExprMultipleResult) {
          break;
        }
        // Check that set-returning functions were properly declared.
        // (Note: for historical reasons, we don't complain if a non-SRF
        // returns ExprEndResult; that's treated as returning NULL.)
        if (!returnsSet) {
          throw ereport(21, $c, 394, 'ExecMakeTableFunctionResult')(errcode(33686083), errmsg("table-function protocol for value-per-call mode was not followed"));
        }
      } else if (rsinfo.returnMode === SFRM_Materialize) {
        // check we're on the same page as the function author
        if (!first_time || rsinfo.isDone !== ExprSingleResult || !returnsSet) {
          throw ereport(21, $c, 402, 'ExecMakeTableFunctionResult')(errcode(33686083), errmsg("table-function protocol for materialize mode was not followed"));
        }
        // Done evaluating the set result
        break;
      } else {
        throw ereport(21, $c, 409, 'ExecMakeTableFunctionResult')(errcode(33686083), errmsg("unrecognized table-function returnMode: %d", rsinfo.returnMode | 0));
      }
      first_time = false;
    }
  }
  // If we got nothing from the function (ie, an empty-set or NULL result),
  // we have to create the tuplestore to return, and if it's a
  // non-set-returning function then insert a single all-nulls row.  As
  // above, we depend on the expectedDesc to manufacture the dummy row.
  if (rsinfo.setResult === null) {
    const oldcontext: MemoryContextData = MemoryContextSwitchTo(econtext.ecxt_per_query_memory);
    tupstore = tuplestore_begin_heap(randomAccess, false, work_mem);
    rsinfo.setResult = tupstore;
    MemoryContextSwitchTo(oldcontext);
    if (!returnsSet) {
      const natts: number = expectedDesc.natts;
      let nullflags: Arr<boolean> = null;
      nullflags = newArray(natts, false);
      fillAs(nullflags, "bool", 1, natts * 1);
      tuplestore_putvalues(tupstore, expectedDesc, null, nullflags);
    }
  }
  // If function provided a tupdesc, cross-check it.  We only really need to
  // do this for functions returning RECORD, but might as well do it always.
  if (rsinfo.setDesc) {
    tupledesc_match(expectedDesc, rsinfo.setDesc);
    // If it is a dynamically-allocated TupleDesc, free it: it is
    // typically allocated in a per-query context, so we must avoid
    // leaking it across multiple usages.
    if (rsinfo.setDesc.tdrefcount === -1) {
      FreeTupleDesc(rsinfo.setDesc);
    }
  }
  MemoryContextSwitchTo(callerContext);
  // All done, pass back the tuplestore
  return rsinfo.setResult;
}

/**
 * Prepare targetlist SRF function call for execution.
 *
 * This is used by nodeProjectSet.c.
 */
export function ExecInitFunctionResultSet(expr: Expr, econtext: ExprContext, parent: PlanState): SetExprState {
  const state_: SetExprState = makeNode(SetExprState, T_SetExprState);
  state_.funcReturnsSet = true;
  state_.expr = expr;
  state_.func.fn_oid = InvalidOid;
  // Initialize metadata.  The expression node could be either a FuncExpr or
  // an OpExpr.
  if ((expr as any as Node).type === T_FuncExpr) {
    const func: FuncExpr = expr as any as FuncExpr;
    state_.args = ExecInitExprList(func.args, parent);
    init_sexpr(func.funcid, func.inputcollid, expr, state_, parent, econtext.ecxt_per_query_memory, true, true);
  } else if ((expr as any as Node).type === T_OpExpr) {
    const op: OpExpr = expr as any as OpExpr;
    state_.args = ExecInitExprList(op.args, parent);
    init_sexpr(op.opfuncid, op.inputcollid, expr, state_, parent, econtext.ecxt_per_query_memory, true, true);
  } else {
    throw elog(21, $c, 505, 'ExecInitFunctionResultSet')("unrecognized node type: %d", (expr as any as Node).type | 0);
  }
  // shouldn't get here unless the selected function returns set
  return state_;
}

/**
 *   ExecMakeFunctionResultSet
 *
 * Evaluate the arguments to a set-returning function and then call the
 * function itself.  The argument expressions may not contain set-returning
 * functions (the planner is supposed to have separated evaluation for those).
 *
 * This should be called in a short-lived (per-tuple) context, argContext
 * needs to live until all rows have been returned (i.e. *isDone set to
 * ExprEndResult or ExprSingleResult).
 *
 * This is used by nodeProjectSet.c.
 */
export function ExecMakeFunctionResultSet(fcache: SetExprState, econtext: ExprContext, argContext: MemoryContextData, isNull: Arr<boolean>, isDone: Arr<ExprDoneCond>): Datum {
  let arguments_: List = null;
  let result: Datum = 0;
  let fcinfo: FunctionCallInfoBaseData = null;
  let fcusage: PgStat_FunctionCallUsage;
  let rsinfo: ReturnSetInfo;
  let callit: boolean = false;
  let i: number = 0;
  fcusage = new PgStat_FunctionCallUsage();
  rsinfo = new ReturnSetInfo();
  restart$again: for (;;) {
    // Guard against stack overflow due to overly complex expressions
    check_stack_depth();
    // If a previous call of the function returned a set result in the form of
    // a tuplestore, continue reading rows from the tuplestore until it's
    // empty.
    if (fcache.funcResultStore) {
      const slot: TupleTableSlot = fcache.funcResultSlot;
      let oldContext: MemoryContextData = null;
      let foundTup: boolean = false;
      // Have to make sure tuple in slot lives long enough, otherwise
      // clearing the slot could end up trying to free something already
      // freed.
      oldContext = MemoryContextSwitchTo(slot.tts_mcxt);
      foundTup = tuplestore_gettupleslot(fcache.funcResultStore, true, false, fcache.funcResultSlot);
      MemoryContextSwitchTo(oldContext);
      if (foundTup) {
        isDone[0] = ExprMultipleResult;
        if (fcache.funcReturnsTuple) {
          // We must return the whole tuple as a Datum.
          isNull[0] = false;
          return ExecFetchSlotHeapTupleDatum(fcache.funcResultSlot);
        } else {
          // Extract the first column and return it as a scalar.
          return slot_getattr(fcache.funcResultSlot, 1, isNull);
        }
      }
      // Exhausted the tuplestore, so clean up
      ExecReleaseTuplestoreResult(fcache);
      isDone[0] = ExprEndResult;
      isNull[0] = true;
      return 0;
    }
    // arguments is a list of expressions to evaluate before passing to the
    // function manager.  We skip the evaluation if it was already done in the
    // previous call (ie, we are continuing the evaluation of a set-valued
    // function).  Otherwise, collect the current argument values into fcinfo.
    //
    // The arguments have to live in a context that lives at least until all
    // rows from this SRF have been returned, otherwise ValuePerCall SRFs
    // would reference freed memory after the first returned row.
    fcinfo = fcache.fcinfo;
    arguments_ = fcache.args;
    if (!fcache.setArgsValid) {
      const oldContext: MemoryContextData = MemoryContextSwitchTo(argContext);
      ExecEvalFuncArgs(fcinfo, arguments_, econtext);
      MemoryContextSwitchTo(oldContext);
    } else {
      // Reset flag (we may set it again below)
      fcache.setArgsValid = false;
    }
    // Now call the function, passing the evaluated parameter values.
    // Prepare a resultinfo node for communication.
    fcinfo.resultinfo = rsinfo as any as Node;
    rsinfo.type = T_ReturnSetInfo;
    rsinfo.econtext = econtext;
    rsinfo.expectedDesc = fcache.funcResultDesc;
    rsinfo.allowedModes = SFRM_ValuePerCall | SFRM_Materialize;
    // note we do not set SFRM_Materialize_Random or _Preferred
    rsinfo.returnMode = SFRM_ValuePerCall;
    // isDone is filled below
    rsinfo.setResult = null;
    rsinfo.setDesc = null;
    // If function is strict, and there are any NULL arguments, skip calling
    // the function.
    callit = true;
    if (fcache.func.fn_strict) {
      for (i = 0; i < fcinfo.nargs; i++) {
        if (fcinfo.args[i].isnull) {
          callit = false;
          break;
        }
      }
    }
    if (callit) {
      pgstat_init_function_usage(fcinfo, fcusage);
      fcinfo.isnull = false;
      rsinfo.isDone = ExprSingleResult;
      result = fcinfo.flinfo.fn_addr(fcinfo);
      isNull[0] = fcinfo.isnull;
      isDone[0] = rsinfo.isDone;
      pgstat_end_function_usage(fcusage, rsinfo.isDone !== ExprMultipleResult);
    } else {
      // for a strict SRF, result for NULL is an empty set
      result = 0;
      isNull[0] = true;
      isDone[0] = ExprEndResult;
    }
    // Which protocol does function want to use?
    if (rsinfo.returnMode === SFRM_ValuePerCall) {
      if (isDone[0] !== ExprEndResult) {
        // Save the current argument values to re-use on the next call.
        if (isDone[0] === ExprMultipleResult) {
          fcache.setArgsValid = true;
          // Register cleanup callback if we didn't already
          if (!fcache.shutdown_reg) {
            RegisterExprContextCallback(econtext, ShutdownSetExpr, fcache ?? 0);
            fcache.shutdown_reg = true;
          }
        }
      }
    } else if (rsinfo.returnMode === SFRM_Materialize) {
      // check we're on the same page as the function author
      if (rsinfo.isDone !== ExprSingleResult) {
        throw ereport(21, $c, 695, 'ExecMakeFunctionResultSet')(errcode(33686083), errmsg("table-function protocol for materialize mode was not followed"));
      }
      if (rsinfo.setResult !== null) {
        // prepare to return values from the tuplestore
        ExecPrepareTuplestoreResult(fcache, econtext, rsinfo.setResult, rsinfo.setDesc);
        // loop back to top to start returning from tuplestore
        continue restart$again;
      }
      // if setResult was left null, treat it as empty set
      isDone[0] = ExprEndResult;
      isNull[0] = true;
      result = 0;
    } else {
      throw ereport(21, $c, 713, 'ExecMakeFunctionResultSet')(errcode(33686083), errmsg("unrecognized table-function returnMode: %d", rsinfo.returnMode | 0));
    }
    return result;
  }
}

/** init_sexpr - initialize a SetExprState node during first use */
export function init_sexpr(foid: Oid, input_collation: Oid, node: Expr, sexpr: SetExprState, parent: PlanState, sexprCxt: MemoryContextData, allowSRF: boolean, needDescForSRF: boolean): void {
  let aclresult: AclResult = 0;
  const numargs: number = list_length(sexpr.args);
  // Check permission to call function
  aclresult = object_aclcheck(ProcedureRelationId, foid, GetUserId(), 128n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_FUNCTION, get_func_name(foid));
  }
  if (object_access_hook) {
    RunFunctionExecuteHook(foid);
  }
  // Safety check on nargs.  Under normal circumstances this should never
  // fail, as parser should check sooner.  But possibly it might fail if
  // server has been compiled with FUNC_MAX_ARGS smaller than some functions
  // declared in pg_proc?
  if (list_length(sexpr.args) > FUNC_MAX_ARGS) {
    throw ereport(21, $c, 746, 'init_sexpr')(errcode(50856197), errmsg_plural($("cannot pass more than %d argument to a function"), $("cannot pass more than %d arguments to a function"), 100, 100));
  }
  // Set up the primary fmgr lookup information
  fmgr_info_cxt(foid, sexpr.func, sexprCxt);
  sexpr.func.fn_expr = sexpr.expr as any as Node;
  // Initialize the function call parameter struct as well
  sexpr.fcinfo = allocOf(FunctionCallInfoBaseData, 32 /* args */ + NullableDatum.$size * numargs);
  sexpr.fcinfo.flinfo = sexpr.func;
  sexpr.fcinfo.context = null;
  sexpr.fcinfo.resultinfo = null;
  sexpr.fcinfo.fncollation = input_collation;
  sexpr.fcinfo.isnull = false;
  sexpr.fcinfo.nargs = toInt16(numargs);
  // If function returns set, check if that's allowed by caller
  if (sexpr.func.fn_retset && !allowSRF) {
    throw ereport(21, $c, 766, 'init_sexpr')(errcode(1088), errmsg("set-valued function called in context that cannot accept a set"), parent ? executor_errposition(parent.state, exprLocation(node as any as Node)) : 0);
  }
  // Otherwise, caller should have marked the sexpr correctly
  // If function returns set, prepare expected tuple descriptor
  if (sexpr.func.fn_retset && needDescForSRF) {
    let functypclass: TypeFuncClass = 0;
    const funcrettype = [0];
    const tupdesc = [null] as Arr<TupleDescData>;
    let oldcontext: MemoryContextData = null;
    functypclass = get_expr_result_type(sexpr.func.fn_expr, funcrettype, tupdesc);
    // Must save tupdesc in sexpr's context
    oldcontext = MemoryContextSwitchTo(sexprCxt);
    if (functypclass === TYPEFUNC_COMPOSITE || functypclass === TYPEFUNC_COMPOSITE_DOMAIN) {
      // Composite data type, e.g. a table's row type
      // Must copy it out of typcache for safety
      sexpr.funcResultDesc = CreateTupleDescCopy(tupdesc[0]);
      sexpr.funcReturnsTuple = true;
    } else if (functypclass === TYPEFUNC_SCALAR) {
      // Base data type, i.e. scalar
      tupdesc[0] = CreateTemplateTupleDesc(1);
      TupleDescInitEntry(tupdesc[0], 1, null, funcrettype[0], -1, 0);
      TupleDescFinalize(tupdesc[0]);
      sexpr.funcResultDesc = tupdesc[0];
      sexpr.funcReturnsTuple = false;
    } else if (functypclass === TYPEFUNC_RECORD) {
      // This will work if function doesn't need an expectedDesc
      sexpr.funcResultDesc = null;
      sexpr.funcReturnsTuple = true;
    } else {
      // Else, we will fail if function needs an expectedDesc
      sexpr.funcResultDesc = null;
    }
    MemoryContextSwitchTo(oldcontext);
  } else {
    sexpr.funcResultDesc = null;
  }
  // Initialize additional state
  sexpr.funcResultStore = null;
  sexpr.funcResultSlot = null;
  sexpr.shutdown_reg = false;
}

/**
 * callback function in case a SetExprState needs to be shut down before it
 * has been run to completion
 */
export function ShutdownSetExpr(arg: Datum): void {
  const sexpr: SetExprState = DatumGetPointer(arg);
  // Release any open tuplestore
  ExecReleaseTuplestoreResult(sexpr);
  // If each invocation of the function can return a different row type,
  // ExecReleaseTuplestoreResult will have already dropped the slot.  If
  // not, we must clear it here.
  if (sexpr.funcResultSlot) {
    ExecClearTuple(sexpr.funcResultSlot);
  }
  // Clear any active set-argument state
  sexpr.setArgsValid = false;
  // execUtils will deregister the callback...
  sexpr.shutdown_reg = false;
}

/** Evaluate arguments for a function. */
export function ExecEvalFuncArgs(fcinfo: FunctionCallInfoBaseData, argList: List, econtext: ExprContext): void {
  let i: number = 0;
  let arg: ListCell = null;
  i = 0;
  for (let arg__state = { l: argList, i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
    const argstate: ExprState = arg.ptr_value;
    fcinfo.args[i].value = ExecEvalExpr(argstate, econtext, fcinfo.args[i].isnull$);
    i++;
  }
}

/**
 *   ExecPrepareTuplestoreResult
 *
 * Subroutine for ExecMakeFunctionResultSet: prepare to extract rows from a
 * tuplestore function result.  We must set up a funcResultSlot (unless
 * already done in a previous call cycle) and verify that the function
 * returned the expected tuple descriptor.
 */
export function ExecPrepareTuplestoreResult(sexpr: SetExprState, econtext: ExprContext, resultStore: Tuplestorestate, resultDesc: TupleDescData): void {
  // Any previous result must have been released.  In particular, a slot not
  // built from funcResultDesc must not survive to be reused here.
  sexpr.funcResultStore = resultStore;
  if (sexpr.funcResultSlot === null) {
    // Create a slot so we can read data out of the tuplestore
    let slotDesc: TupleDescData = null;
    let oldcontext: MemoryContextData = null;
    oldcontext = MemoryContextSwitchTo(sexpr.func.fn_mcxt);
    // If we were not able to determine the result rowtype from context,
    // and the function didn't return a tupdesc, we have to fail.
    if (sexpr.funcResultDesc) {
      slotDesc = sexpr.funcResultDesc;
    } else if (resultDesc) {
      // don't assume resultDesc is long-lived
      slotDesc = CreateTupleDescCopy(resultDesc);
    } else {
      throw ereport(21, $c, 932, 'ExecPrepareTuplestoreResult')(errcode(1088), errmsg("function returning setof record called in context that cannot accept type record"));
      slotDesc = null; // keep compiler quiet
    }
    sexpr.funcResultSlot = MakeSingleTupleTableSlot(slotDesc, TTSOpsMinimalTuple);
    MemoryContextSwitchTo(oldcontext);
  }
  // If function provided a tupdesc, cross-check it.  We only really need to
  // do this for functions returning RECORD, but might as well do it always.
  if (resultDesc) {
    if (sexpr.funcResultDesc) {
      tupledesc_match(sexpr.funcResultDesc, resultDesc);
    }
    // If it is a dynamically-allocated TupleDesc, free it: it is
    // typically allocated in a per-query context, so we must avoid
    // leaking it across multiple usages.
    if (resultDesc.tdrefcount === -1) {
      FreeTupleDesc(resultDesc);
    }
  }
  // Register cleanup callback if we didn't already
  if (!sexpr.shutdown_reg) {
    RegisterExprContextCallback(econtext, ShutdownSetExpr, sexpr ?? 0);
    sexpr.shutdown_reg = true;
  }
}

/**
 *   ExecReleaseTuplestoreResult
 *
 * Release a tuplestore function result set up by ExecPrepareTuplestoreResult,
 * if any.
 */
export function ExecReleaseTuplestoreResult(sexpr: SetExprState): void {
  // A slot built from a per-invocation record descriptor describes only
  // this materialized result and owns a private copy of its descriptor.
  // Drop it with the tuplestore so the next invocation builds a slot from
  // its own result descriptor.
  if (sexpr.funcResultSlot !== null && sexpr.funcResultDesc === null) {
    const slotDesc: TupleDescData = sexpr.funcResultSlot.tts_tupleDescriptor;
    ExecDropSingleTupleTableSlot(sexpr.funcResultSlot);
    sexpr.funcResultSlot = null;
    // The slot's descriptor is not reference counted, so we have to free
    // the memory manually.
    FreeTupleDesc(slotDesc);
  }
  if (sexpr.funcResultStore) {
    tuplestore_end(sexpr.funcResultStore);
  }
  sexpr.funcResultStore = null;
}

/**
 * Check that function result tuple type (src_tupdesc) matches or can
 * be considered to match what the query expects (dst_tupdesc). If
 * they don't match, ereport.
 *
 * We really only care about number of attributes and data type.
 * Also, we can ignore type mismatch on columns that are dropped in the
 * destination type, so long as the physical storage matches.  This is
 * helpful in some cases involving out-of-date cached plans.
 */
export function tupledesc_match(dst_tupdesc: TupleDescData, src_tupdesc: TupleDescData): void {
  let i: number = 0;
  if (dst_tupdesc.natts !== src_tupdesc.natts) {
    throw ereport(21, $c, 1022, 'tupledesc_match')(errcode(67141764), errmsg("function return row and query-specified return row do not match"), errdetail_plural($("Returned row contains %d attribute, but query expects %d."), $("Returned row contains %d attributes, but query expects %d."), src_tupdesc.natts, src_tupdesc.natts, dst_tupdesc.natts));
  }
  for (i = 0; i < dst_tupdesc.natts; i++) {
    const dattr: FormData_pg_attribute = TupleDescAttr(dst_tupdesc, i);
    const sattr: FormData_pg_attribute = TupleDescAttr(src_tupdesc, i);
    if (IsBinaryCoercible(sattr.atttypid, dattr.atttypid)) {
      continue;
    }
    // no worries
    if (!dattr.attisdropped) {
      throw ereport(21, $c, 1038, 'tupledesc_match')(errcode(67141764), errmsg("function return row and query-specified return row do not match"), errdetail("Returned type %s at ordinal position %d, but query expects %s.", format_type_be(sattr.atttypid), i + 1, format_type_be(dattr.atttypid)));
    }
    if (dattr.attlen !== sattr.attlen || dattr.attalign !== sattr.attalign) {
      throw ereport(21, $c, 1048, 'tupledesc_match')(errcode(67141764), errmsg("function return row and query-specified return row do not match"), errdetail("Physical storage mismatch on dropped attribute at ordinal position %d.", i + 1));
    }
  }
}

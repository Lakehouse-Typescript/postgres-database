// funcapi.c
//   Utility and convenience functions for fmgr functions that return
//   sets and/or composite types, or deal with VARIADIC inputs.
//
// Copyright (c) 2002-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/fmgr/funcapi.c
import { DatumGetHeapTupleHeader, heap_attisnull } from '../../access/common/heaptuple.ts';
import { relation_close, relation_openrv } from '../../access/common/relation.ts';
import { CreateTemplateTupleDesc, CreateTupleDescCopy, TupleDescFinalize, TupleDescInitEntry, TupleDescInitEntryCollation } from '../../access/common/tupdesc.ts';
import { makeRangeVarFromNameList } from '../../catalog/namespace.ts';
import { BlessTupleDesc } from '../../executor/execTuples.ts';
import { RegisterExprContextCallback, UnregisterExprContextCallback } from '../../executor/execUtils.ts';
import { exprCollation, exprInputCollation, exprType, exprTypmod } from '../../nodes/nodeFuncs.ts';
import { deconstruct_array, deconstruct_array_builtin } from '../adt/arrayfuncs.ts';
import { format_type_be } from '../adt/format_type.ts';
import { namestrcpy } from '../adt/name.ts';
import { stringToQualifiedNameList } from '../adt/regproc.ts';
import { cstring_to_text, text_to_cstring } from '../adt/varlena.ts';
import { getBaseType, get_array_type, get_element_type, get_multirange_range, get_opcode, get_range_multirange, get_range_subtype, get_typcollation, get_typlenbyvalalign, get_typtype } from '../cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../cache/syscache.ts';
import { assign_record_type_typmod, lookup_rowtype_tupdesc_copy } from '../cache/typcache.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { get_call_expr_argtype, get_fn_expr_arg_stable, get_fn_expr_argtype, get_fn_expr_variadic, pg_detoast_datum } from './fmgr.ts';
import { work_mem } from '../init/globals.ts';
import { MemoryContextDelete } from '../mmgr/mcxt.ts';
import { tuplestore_begin_heap } from '../sort/tuplestore.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { GETSTRUCT, HeapTupleHeaderGetTypMod, HeapTupleHeaderGetTypeId } from '../../../include/access/htup_details.inline.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { FormData_pg_proc } from '../../../include/catalog/pg_proc.ts';
import { Anum_pg_proc_proallargtypes, Anum_pg_proc_proargmodes, Anum_pg_proc_proargnames, Anum_pg_proc_protrftypes, PROARGMODE_IN, PROARGMODE_INOUT, PROARGMODE_OUT, PROARGMODE_TABLE, PROARGMODE_VARIADIC, PROKIND_PROCEDURE } from '../../../include/catalog/pg_proc_d.ts';
import { ANYARRAYOID, ANYCOMPATIBLEARRAYOID, ANYCOMPATIBLEMULTIRANGEOID, ANYCOMPATIBLENONARRAYOID, ANYCOMPATIBLEOID, ANYCOMPATIBLERANGEOID, ANYELEMENTOID, ANYENUMOID, ANYMULTIRANGEOID, ANYNONARRAYOID, ANYRANGEOID, CHAROID, CSTRINGOID, OIDOID, RECORDOID, TEXTOID, TYPTYPE_BASE, TYPTYPE_COMPOSITE, TYPTYPE_DOMAIN, TYPTYPE_ENUM, TYPTYPE_MULTIRANGE, TYPTYPE_PSEUDO, TYPTYPE_RANGE, UNKNOWNOID, VOIDOID } from '../../../include/catalog/pg_type_d.ts';
import { PROCOID } from '../../../include/catalog/syscache_ids.ts';
import { FuncCallContext, MAT_SRF_BLESS, MAT_SRF_USE_EXPECTED_DESC, TYPEFUNC_COMPOSITE, TYPEFUNC_COMPOSITE_DOMAIN, TYPEFUNC_OTHER, TYPEFUNC_RECORD, TYPEFUNC_SCALAR } from '../../../include/funcapi.ts';
import { SFRM_Materialize, SFRM_Materialize_Random } from '../../../include/nodes/execnodes.ts';
import { T_Const, T_FuncExpr, T_OpExpr, T_ReturnSetInfo, T_RowExpr } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_nth, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, arrAt, byteBox, copyAs, copyNumbers, elemAt, memcpy, newArray, numbers, readI32, toInt16, toInt8 } from '../../../runtime/c.ts';
import { DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal, palloc } from '../../../runtime/memory.ts';
import type { Tuplestorestate } from '../sort/tuplestore.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { HeapTupleHeaderData } from '../../../include/access/htup_details.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { oidvector } from '../../../include/c.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { FmgrInfo, FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { TypeFuncClass } from '../../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ForBothState, List } from '../../../include/nodes/pg_list.ts';
import type { Const, FuncExpr, OpExpr, RangeVar, RowExpr } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export class polymorphic_actuals extends Struct {
  /** anyelement mapping, if known */
  anyelement_type: Oid = 0;
  /** anyarray mapping, if known */
  anyarray_type: Oid = 0;
  /** anyrange mapping, if known */
  anyrange_type: Oid = 0;
  /** anymultirange mapping, if known */
  anymultirange_type: Oid = 0;
  $copy(s: any): void { this.anyelement_type = s.anyelement_type; this.anyarray_type = s.anyarray_type; this.anyrange_type = s.anyrange_type; this.anymultirange_type = s.anymultirange_type; }
  $clear(): void { this.anyelement_type = 0; this.anyarray_type = 0; this.anyrange_type = 0; this.anymultirange_type = 0; }
  static at(p: polymorphic_actuals, i: number): polymorphic_actuals { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["anyelement_type", 0, "u32", 0], ["anyarray_type", 4, "u32", 0], ["anyrange_type", 8, "u32", 0], ["anymultirange_type", 12, "u32", 0]];
}

/** For error reports. */
const $c = 'funcapi.c';

// anyelement mapping, if known

// anyarray mapping, if known

// anyrange mapping, if known

// anymultirange mapping, if known

/**
 * InitMaterializedSRF
 *
 * Helper function to build the state of a set-returning function used
 * in the context of a single call with materialize mode.  This code
 * includes sanity checks on ReturnSetInfo, creates the Tuplestore and
 * the TupleDesc used with the function and stores them into the
 * function's ReturnSetInfo.
 *
 * "flags" can be set to MAT_SRF_USE_EXPECTED_DESC, to use the tuple
 * descriptor coming from expectedDesc, which is the tuple descriptor
 * expected by the caller.  MAT_SRF_BLESS can be set to complete the
 * information associated to the tuple descriptor, which is necessary
 * in some cases where the tuple descriptor comes from a transient
 * RECORD datatype.
 */
export function InitMaterializedSRF(fcinfo: FunctionCallInfoBaseData, flags: number): void {
  let random_access: boolean = false;
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let tupstore: Tuplestorestate = null;
  let old_context: MemoryContextData = null;
  let per_query_ctx: MemoryContextData = null;
  const stored_tupdesc = [null] as Arr<TupleDescData>;
  // check to see if caller supports returning a tuplestore
  if (rsinfo === null || (rsinfo as any as Node).type !== T_ReturnSetInfo) {
    throw ereport(21, $c, 87, 'InitMaterializedSRF')(errcode(1088), errmsg("set-valued function called in context that cannot accept a set"));
  }
  if ((rsinfo.allowedModes & SFRM_Materialize) === 0 || (flags & MAT_SRF_USE_EXPECTED_DESC) !== 0 && rsinfo.expectedDesc === null) {
    throw ereport(21, $c, 92, 'InitMaterializedSRF')(errcode(1088), errmsg("materialize mode required, but it is not allowed in this context"));
  }
  // Store the tuplestore and the tuple descriptor in ReturnSetInfo.  This
  // must be done in the per-query memory context.
  per_query_ctx = rsinfo.econtext.ecxt_per_query_memory;
  old_context = MemoryContextSwitchTo(per_query_ctx);
  // build a tuple descriptor for our result type
  if ((flags & MAT_SRF_USE_EXPECTED_DESC) !== 0) {
    stored_tupdesc[0] = CreateTupleDescCopy(rsinfo.expectedDesc);
  } else {
    if (get_call_result_type(fcinfo, null, stored_tupdesc) !== TYPEFUNC_COMPOSITE) {
      throw elog(21, $c, 109, 'InitMaterializedSRF')("return type must be a row type");
    }
  }
  // If requested, bless the tuple descriptor
  if ((flags & MAT_SRF_BLESS) !== 0) {
    BlessTupleDesc(stored_tupdesc[0]);
  }
  random_access = (rsinfo.allowedModes & SFRM_Materialize_Random) !== 0;
  tupstore = tuplestore_begin_heap(random_access, false, work_mem);
  rsinfo.returnMode = SFRM_Materialize;
  rsinfo.setResult = tupstore;
  rsinfo.setDesc = stored_tupdesc[0];
  MemoryContextSwitchTo(old_context);
}

/**
 * init_MultiFuncCall
 * Create an empty FuncCallContext data structure
 * and do some other basic Multi-function call setup
 * and error checking
 */
export function init_MultiFuncCall(fcinfo: FunctionCallInfoBaseData): FuncCallContext {
  let retval: FuncCallContext = null;
  // Bail if we're called in the wrong context
  if (fcinfo.resultinfo === null || fcinfo.resultinfo.type !== T_ReturnSetInfo) {
    throw ereport(21, $c, 141, 'init_MultiFuncCall')(errcode(1088), errmsg("set-valued function called in context that cannot accept a set"));
  }
  if (fcinfo.flinfo.fn_extra === null) {
    // First call
    const rsi: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
    let multi_call_ctx: MemoryContextData = null;
    // Create a suitably long-lived context to hold cross-call data
    multi_call_ctx = AllocSetContextCreateInternal(fcinfo.flinfo.fn_mcxt, $("SRF multi-call context"), 0, 1024, 8192);
    // Allocate suitably long-lived space and zero it
    retval = new FuncCallContext();
    // initialize the elements
    retval.call_cntr = 0n;
    retval.max_calls = 0n;
    retval.user_fctx = null;
    retval.attinmeta = null;
    retval.tuple_desc = null;
    retval.multi_call_memory_ctx = multi_call_ctx;
    // save the pointer for cross-call use
    fcinfo.flinfo.fn_extra = retval;
    // Ensure we will get shut down cleanly if the exprcontext is not run
    // to completion.
    RegisterExprContextCallback(rsi.econtext, shutdown_MultiFuncCall, fcinfo.flinfo ?? 0);
  } else {
    // second and subsequent calls
    throw elog(21, $c, 193, 'init_MultiFuncCall')("init_MultiFuncCall cannot be called more than once");
    // never reached, but keep compiler happy
    retval = null;
  }
  return retval;
}

/**
 * per_MultiFuncCall
 *
 * Do Multi-function per-call setup
 */
export function per_MultiFuncCall(fcinfo: FunctionCallInfoBaseData): FuncCallContext {
  const retval: FuncCallContext = fcinfo.flinfo.fn_extra;
  return retval;
}

/**
 * end_MultiFuncCall
 * Clean up after init_MultiFuncCall
 */
export function end_MultiFuncCall(fcinfo: FunctionCallInfoBaseData, funcctx: FuncCallContext): void {
  const rsi: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  // Deregister the shutdown callback
  UnregisterExprContextCallback(rsi.econtext, shutdown_MultiFuncCall, fcinfo.flinfo ?? 0);
  // But use it to do the real work
  shutdown_MultiFuncCall(fcinfo.flinfo ?? 0);
}

/**
 * shutdown_MultiFuncCall
 * Shutdown function to clean up after init_MultiFuncCall
 */
export function shutdown_MultiFuncCall(arg: Datum): void {
  const flinfo: FmgrInfo = DatumGetPointer(arg);
  const funcctx: FuncCallContext = flinfo.fn_extra;
  // unbind from flinfo
  flinfo.fn_extra = null;
  // Delete context that holds all multi-call data, including the
  // FuncCallContext itself
  MemoryContextDelete(funcctx.multi_call_memory_ctx);
}

/**
 * get_call_result_type
 *   Given a function's call info record, determine the kind of datatype
 *   it is supposed to return.  If resultTypeId isn't NULL, *resultTypeId
 *   receives the actual datatype OID (this is mainly useful for scalar
 *   result types).  If resultTupleDesc isn't NULL, *resultTupleDesc
 *   receives a pointer to a TupleDesc when the result is of a composite
 *   type, or NULL when it's a scalar result.
 *
 * One hard case that this handles is resolution of actual rowtypes for
 * functions returning RECORD (from either the function's OUT parameter
 * list, or a ReturnSetInfo context node).  TYPEFUNC_RECORD is returned
 * only when we couldn't resolve the actual rowtype for lack of information.
 *
 * The other hard case that this handles is resolution of polymorphism.
 * We will never return polymorphic pseudotypes (ANYELEMENT etc), either
 * as a scalar result type or as a component of a rowtype.
 *
 * This function is relatively expensive --- in a function returning set,
 * try to call it only the first time through.
 */
export function get_call_result_type(fcinfo: FunctionCallInfoBaseData, resultTypeId: Arr<Oid>, resultTupleDesc: Arr<TupleDescData>): TypeFuncClass {
  return internal_get_result_type(fcinfo.flinfo.fn_oid, fcinfo.flinfo.fn_expr, fcinfo.resultinfo as any as ReturnSetInfo, resultTypeId, resultTupleDesc);
}

/**
 * get_expr_result_type
 *   As above, but work from a calling expression node tree
 *
 * Beware of using this on the funcexpr of a RTE that has a coldeflist.
 * The correct conclusion in such cases is always that the function returns
 * RECORD with the columns defined by the coldeflist fields (funccolnames etc).
 * If it does not, it's the executor's responsibility to catch the discrepancy
 * at runtime; but code processing the query in advance of that point might
 * come to inconsistent conclusions if it checks the actual expression.
 */
export function get_expr_result_type(expr: Node, resultTypeId: Arr<Oid>, resultTupleDesc: Arr<TupleDescData>): TypeFuncClass {
  let result: TypeFuncClass = 0;
  if (expr !== null && expr.type === T_FuncExpr) {
    result = internal_get_result_type((expr as any as FuncExpr).funcid, expr, null, resultTypeId, resultTupleDesc);
  } else if (expr !== null && expr.type === T_OpExpr) {
    result = internal_get_result_type(get_opcode((expr as any as OpExpr).opno), expr, null, resultTypeId, resultTupleDesc);
  } else if (expr !== null && expr.type === T_RowExpr && (expr as any as RowExpr).row_typeid === RECORDOID) {
    // We can resolve the record type by generating the tupdesc directly
    const rexpr: RowExpr = expr as any as RowExpr;
    let tupdesc: TupleDescData = null;
    let i: AttrNumber = 1;
    let lcc: ListCell = null;
    let lcn: ListCell = null;
    tupdesc = CreateTemplateTupleDesc(list_length(rexpr.args));
    for (let lcc__state = { l1: rexpr.args, l2: rexpr.colnames, i: 0 } as ForBothState; (lcc = lcc__state.l1 !== null && lcc__state.i < lcc__state.l1.length ? ListCell.at(lcc__state.l1.elements, lcc__state.i) : null, lcn = lcc__state.l2 !== null && lcc__state.i < lcc__state.l2.length ? ListCell.at(lcc__state.l2.elements, lcc__state.i) : null, lcc !== null && lcn !== null); lcc__state.i++) {
      const col: Node = lcc.ptr_value;
      const colname: Ptr = lcn.ptr_value.sval;
      TupleDescInitEntry(tupdesc, i, colname, exprType(col), exprTypmod(col), 0);
      TupleDescInitEntryCollation(tupdesc, i, exprCollation(col));
      i++;
    }
    TupleDescFinalize(tupdesc);
    if (resultTypeId) {
      resultTypeId[0] = rexpr.row_typeid;
    }
    if (resultTupleDesc) {
      resultTupleDesc[0] = BlessTupleDesc(tupdesc);
    }
    return TYPEFUNC_COMPOSITE;
  } else if (expr !== null && expr.type === T_Const && (expr as any as Const).consttype === RECORDOID && !(expr as any as Const).constisnull) {
    // When EXPLAIN'ing some queries with SEARCH/CYCLE clauses, we may
    // need to resolve field names of a RECORD-type Const.  The datum
    // should contain a typmod that will tell us that.
    let rec: HeapTupleHeaderData = null;
    let tupType: Oid = 0;
    let tupTypmod: number = 0;
    rec = DatumGetHeapTupleHeader((expr as any as Const).constvalue);
    tupType = HeapTupleHeaderGetTypeId(rec);
    tupTypmod = HeapTupleHeaderGetTypMod(rec);
    if (resultTypeId) {
      resultTypeId[0] = tupType;
    }
    if (tupType !== RECORDOID || tupTypmod >= 0) {
      // Should be able to look it up
      if (resultTupleDesc) {
        resultTupleDesc[0] = lookup_rowtype_tupdesc_copy(tupType, tupTypmod);
      }
      return TYPEFUNC_COMPOSITE;
    } else {
      // This shouldn't really happen ...
      if (resultTupleDesc) {
        resultTupleDesc[0] = null;
      }
      return TYPEFUNC_RECORD;
    }
  } else {
    // handle as a generic expression; no chance to resolve RECORD
    const typid: Oid = exprType(expr);
    const base_typid = [0];
    if (resultTypeId) {
      resultTypeId[0] = typid;
    }
    if (resultTupleDesc) {
      resultTupleDesc[0] = null;
    }
    result = get_type_func_class(typid, base_typid);
    if ((result === TYPEFUNC_COMPOSITE || result === TYPEFUNC_COMPOSITE_DOMAIN) && resultTupleDesc !== null) {
      resultTupleDesc[0] = lookup_rowtype_tupdesc_copy(base_typid[0], -1);
    }
  }
  return result;
}

/**
 * get_func_result_type
 *   As above, but work from a function's OID only
 *
 * This will not be able to resolve pure-RECORD results nor polymorphism.
 */
export function get_func_result_type(functionId: Oid, resultTypeId: Arr<Oid>, resultTupleDesc: Arr<TupleDescData>): TypeFuncClass {
  return internal_get_result_type(functionId, null, null, resultTypeId, resultTupleDesc);
}

/**
 * internal_get_result_type -- workhorse code implementing all the above
 *
 * funcid must always be supplied.  call_expr and rsinfo can be NULL if not
 * available.  We will return TYPEFUNC_RECORD, and store NULL into
 * *resultTupleDesc, if we cannot deduce the complete result rowtype from
 * the available information.
 */
export function internal_get_result_type(funcid: Oid, call_expr: Node, rsinfo: ReturnSetInfo, resultTypeId: Arr<Oid>, resultTupleDesc: Arr<TupleDescData>): TypeFuncClass {
  let result: TypeFuncClass = 0;
  let tp: HeapTupleData = null;
  let procform: FormData_pg_proc = null;
  let rettype: Oid = 0;
  const base_rettype = [0];
  let tupdesc: TupleDescData = null;
  // First fetch the function's pg_proc row to inspect its rettype
  tp = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (tp === null) {
    throw elog(21, $c, 448, 'internal_get_result_type')("cache lookup failed for function %u", funcid);
  }
  procform = FormData_pg_proc.of(GETSTRUCT(tp));
  rettype = procform.prorettype;
  // Check for OUT parameters defining a RECORD result
  tupdesc = build_function_result_tupdesc_t(tp);
  if (tupdesc) {
    // It has OUT parameters, so it's basically like a regular composite
    // type, except we have to be able to resolve any polymorphic OUT
    // parameters.
    if (resultTypeId) {
      resultTypeId[0] = rettype;
    }
    if (resolve_polymorphic_tupdesc(tupdesc, procform.proargtypes, call_expr)) {
      if (tupdesc.tdtypeid === RECORDOID && tupdesc.tdtypmod < 0) {
        assign_record_type_typmod(tupdesc);
      }
      if (resultTupleDesc) {
        resultTupleDesc[0] = tupdesc;
      }
      result = TYPEFUNC_COMPOSITE;
    } else {
      if (resultTupleDesc) {
        resultTupleDesc[0] = null;
      }
      result = TYPEFUNC_RECORD;
    }
    ReleaseSysCache(tp);
    return result;
  }
  // If scalar polymorphic result, try to resolve it.
  if (rettype === 2283 || rettype === 2277 || rettype === 2776 || rettype === 3500 || rettype === 3831 || rettype === 4537 || (rettype === 5077 || rettype === 5078 || rettype === 5079 || rettype === 5080 || rettype === 4538)) {
    const newrettype: Oid = exprType(call_expr);
    if (newrettype === InvalidOid) {
      // this probably should not happen
      throw ereport(21, $c, 496, 'internal_get_result_type')(errcode(67141764), errmsg("could not determine actual result type for function \"%s\" declared to return type %s", procform.proname.data, format_type_be(rettype)));
    }
    rettype = newrettype;
  }
  if (resultTypeId) {
    resultTypeId[0] = rettype;
  }
  if (resultTupleDesc) {
    resultTupleDesc[0] = null; // default result
  }
  // Classify the result type
  result = get_type_func_class(rettype, base_rettype);
  switch (result) {
    case TYPEFUNC_COMPOSITE:
    case TYPEFUNC_COMPOSITE_DOMAIN:
      if (resultTupleDesc) {
        resultTupleDesc[0] = lookup_rowtype_tupdesc_copy(base_rettype[0], -1);
      }
      // Named composite types can't have any polymorphic columns
      break;
    case TYPEFUNC_SCALAR:
      break;
    case TYPEFUNC_RECORD:
      // We must get the tupledesc from call context
      if (rsinfo !== null && (rsinfo as any as Node).type === T_ReturnSetInfo && rsinfo.expectedDesc !== null) {
        result = TYPEFUNC_COMPOSITE;
        if (resultTupleDesc) {
          resultTupleDesc[0] = rsinfo.expectedDesc;
        }
        // Assume no polymorphic columns here, either
      }
      break;
    default:
      break;
  }
  ReleaseSysCache(tp);
  return result;
}

/**
 * get_expr_result_tupdesc
 *   Get a tupdesc describing the result of a composite-valued expression
 *
 * If expression is not composite or rowtype can't be determined, returns NULL
 * if noError is true, else throws error.
 *
 * This is a simpler version of get_expr_result_type() for use when the caller
 * is only interested in determinate rowtype results.  As with that function,
 * beware of using this on the funcexpr of a RTE that has a coldeflist.
 */
export function get_expr_result_tupdesc(expr: Node, noError: boolean): TupleDescData {
  const tupleDesc = [null] as Arr<TupleDescData>;
  let functypclass: TypeFuncClass = 0;
  functypclass = get_expr_result_type(expr, null, tupleDesc);
  if (functypclass === TYPEFUNC_COMPOSITE || functypclass === TYPEFUNC_COMPOSITE_DOMAIN) {
    return tupleDesc[0];
  }
  if (!noError) {
    const exprTypeId: Oid = exprType(expr);
    if (exprTypeId !== RECORDOID) {
      throw ereport(21, $c, 569, 'get_expr_result_tupdesc')(errcode(151027844), errmsg("type %s is not composite", format_type_be(exprTypeId)));
    } else {
      throw ereport(21, $c, 574, 'get_expr_result_tupdesc')(errcode(151027844), errmsg("record type has not been registered"));
    }
  }
  return null;
}

/**
 * Resolve actual type of ANYELEMENT from other polymorphic inputs
 *
 * Note: the error cases here and in the sibling functions below are not
 * really user-facing; they could only occur if the function signature is
 * incorrect or the parser failed to enforce consistency of the actual
 * argument types.  Hence, we don't sweat too much over the error messages.
 */
export function resolve_anyelement_from_others(actuals: polymorphic_actuals): void {
  if (actuals.anyarray_type !== 0) {
    // Use the element type corresponding to actual type
    const array_base_type: Oid = getBaseType(actuals.anyarray_type);
    const array_typelem: Oid = get_element_type(array_base_type);
    if (array_typelem === 0) {
      throw ereport(21, $c, 600, 'resolve_anyelement_from_others')(errcode(67141764), errmsg("argument declared %s is not an array but type %s", "anyarray", format_type_be(array_base_type)));
    }
    actuals.anyelement_type = array_typelem;
  } else if (actuals.anyrange_type !== 0) {
    // Use the element type corresponding to actual type
    const range_base_type: Oid = getBaseType(actuals.anyrange_type);
    const range_typelem: Oid = get_range_subtype(range_base_type);
    if (range_typelem === 0) {
      throw ereport(21, $c, 614, 'resolve_anyelement_from_others')(errcode(67141764), errmsg("argument declared %s is not a range type but type %s", "anyrange", format_type_be(range_base_type)));
    }
    actuals.anyelement_type = range_typelem;
  } else if (actuals.anymultirange_type !== 0) {
    // Use the element type based on the multirange type
    let multirange_base_type: Oid = 0;
    let multirange_typelem: Oid = 0;
    let range_base_type: Oid = 0;
    let range_typelem: Oid = 0;
    multirange_base_type = getBaseType(actuals.anymultirange_type);
    multirange_typelem = get_multirange_range(multirange_base_type);
    if (multirange_typelem === 0) {
      throw ereport(21, $c, 632, 'resolve_anyelement_from_others')(errcode(67141764), errmsg("argument declared %s is not a multirange type but type %s", "anymultirange", format_type_be(multirange_base_type)));
    }
    range_base_type = getBaseType(multirange_typelem);
    range_typelem = get_range_subtype(range_base_type);
    if (range_typelem === 0) {
      throw ereport(21, $c, 642, 'resolve_anyelement_from_others')(errcode(67141764), errmsg("argument declared %s does not contain a range type but type %s", "anymultirange", format_type_be(range_base_type)));
    }
    actuals.anyelement_type = range_typelem;
  } else {
    throw elog(21, $c, 650, 'resolve_anyelement_from_others')("could not determine polymorphic type");
  }
}

/** Resolve actual type of ANYARRAY from other polymorphic inputs */
export function resolve_anyarray_from_others(actuals: polymorphic_actuals): void {
  // If we don't know ANYELEMENT, resolve that first
  if (actuals.anyelement_type === 0) {
    resolve_anyelement_from_others(actuals);
  }
  if (actuals.anyelement_type !== 0) {
    // Use the array type corresponding to actual type
    const array_typeid: Oid = get_array_type(actuals.anyelement_type);
    if (array_typeid === 0) {
      throw ereport(21, $c, 669, 'resolve_anyarray_from_others')(errcode(67137668), errmsg("could not find array type for data type %s", format_type_be(actuals.anyelement_type)));
    }
    actuals.anyarray_type = array_typeid;
  } else {
    throw elog(21, $c, 676, 'resolve_anyarray_from_others')("could not determine polymorphic type");
  }
}

/** Resolve actual type of ANYRANGE from other polymorphic inputs */
export function resolve_anyrange_from_others(actuals: polymorphic_actuals): void {
  // We can't deduce a range type from other polymorphic array or base
  // types, because there may be multiple range types with the same subtype,
  // but we can deduce it from a polymorphic multirange type.
  if (actuals.anymultirange_type !== 0) {
    // Use the element type based on the multirange type
    const multirange_base_type: Oid = getBaseType(actuals.anymultirange_type);
    const multirange_typelem: Oid = get_multirange_range(multirange_base_type);
    if (multirange_typelem === 0) {
      throw ereport(21, $c, 697, 'resolve_anyrange_from_others')(errcode(67141764), errmsg("argument declared %s is not a multirange type but type %s", "anymultirange", format_type_be(multirange_base_type)));
    }
    actuals.anyrange_type = multirange_typelem;
  } else {
    throw elog(21, $c, 705, 'resolve_anyrange_from_others')("could not determine polymorphic type");
  }
}

/** Resolve actual type of ANYMULTIRANGE from other polymorphic inputs */
export function resolve_anymultirange_from_others(actuals: polymorphic_actuals): void {
  // We can't deduce a multirange type from polymorphic array or base types,
  // because there may be multiple range types with the same subtype, but we
  // can deduce it from a polymorphic range type.
  if (actuals.anyrange_type !== 0) {
    const range_base_type: Oid = getBaseType(actuals.anyrange_type);
    const multirange_typeid: Oid = get_range_multirange(range_base_type);
    if (multirange_typeid === 0) {
      throw ereport(21, $c, 725, 'resolve_anymultirange_from_others')(errcode(67137668), errmsg("could not find multirange type for data type %s", format_type_be(actuals.anyrange_type)));
    }
    actuals.anymultirange_type = multirange_typeid;
  } else {
    throw elog(21, $c, 732, 'resolve_anymultirange_from_others')("could not determine polymorphic type");
  }
}

/**
 * Given the result tuple descriptor for a function with OUT parameters,
 * replace any polymorphic column types (ANYELEMENT etc) in the tupdesc
 * with concrete data types deduced from the input arguments.
 * declared_args is an oidvector of the function's declared input arg types
 * (showing which are polymorphic), and call_expr is the call expression.
 *
 * Returns true if able to deduce all types, false if necessary information
 * is not provided (call_expr is NULL or arg types aren't identifiable).
 */
export function resolve_polymorphic_tupdesc(tupdesc: TupleDescData, declared_args: oidvector, call_expr: Node): boolean {
  const natts: number = tupdesc.natts;
  const nargs: number = declared_args.dim1;
  let have_polymorphic_result: boolean = false;
  let have_anyelement_result: boolean = false;
  let have_anyarray_result: boolean = false;
  let have_anyrange_result: boolean = false;
  let have_anymultirange_result: boolean = false;
  let have_anycompatible_result: boolean = false;
  let have_anycompatible_array_result: boolean = false;
  let have_anycompatible_range_result: boolean = false;
  let have_anycompatible_multirange_result: boolean = false;
  let anycollation: Oid = InvalidOid;
  let anycompatcollation: Oid = InvalidOid;
  let i: number = 0;
  // See if there are any polymorphic outputs; quick out if not
  for (i = 0; i < natts; i++) {
    switch (TupleDescAttr(tupdesc, i).atttypid) {
      case ANYELEMENTOID:
      case ANYNONARRAYOID:
      case ANYENUMOID:
        have_polymorphic_result = true;
        have_anyelement_result = true;
        break;
      case ANYARRAYOID:
        have_polymorphic_result = true;
        have_anyarray_result = true;
        break;
      case ANYRANGEOID:
        have_polymorphic_result = true;
        have_anyrange_result = true;
        break;
      case ANYMULTIRANGEOID:
        have_polymorphic_result = true;
        have_anymultirange_result = true;
        break;
      case ANYCOMPATIBLEOID:
      case ANYCOMPATIBLENONARRAYOID:
        have_polymorphic_result = true;
        have_anycompatible_result = true;
        break;
      case ANYCOMPATIBLEARRAYOID:
        have_polymorphic_result = true;
        have_anycompatible_array_result = true;
        break;
      case ANYCOMPATIBLERANGEOID:
        have_polymorphic_result = true;
        have_anycompatible_range_result = true;
        break;
      case ANYCOMPATIBLEMULTIRANGEOID:
        have_polymorphic_result = true;
        have_anycompatible_multirange_result = true;
        break;
      default:
        break;
    }
  }
  if (!have_polymorphic_result) {
    return true;
  }
  // Otherwise, extract actual datatype(s) from input arguments.  (We assume
  // the parser already validated consistency of the arguments.  Also, for
  // the ANYCOMPATIBLE pseudotype family, we expect that all matching
  // arguments were coerced to the selected common supertype, so that it
  // doesn't matter which one's exposed type we look at.)
  if (call_expr === null) {
    return false; // no hope
  }
  const poly_actuals = new polymorphic_actuals();
  const anyc_actuals = new polymorphic_actuals();
  for (i = 0; i < nargs; i++) {
    switch (declared_args.values$at(i)) {
      case ANYELEMENTOID:
      case ANYNONARRAYOID:
      case ANYENUMOID:
        if (poly_actuals.anyelement_type === 0) {
          poly_actuals.anyelement_type = get_call_expr_argtype(call_expr, i);
          if (poly_actuals.anyelement_type === 0) {
            return false;
          }
        }
        break;
      case ANYARRAYOID:
        if (poly_actuals.anyarray_type === 0) {
          poly_actuals.anyarray_type = get_call_expr_argtype(call_expr, i);
          if (poly_actuals.anyarray_type === 0) {
            return false;
          }
        }
        break;
      case ANYRANGEOID:
        if (poly_actuals.anyrange_type === 0) {
          poly_actuals.anyrange_type = get_call_expr_argtype(call_expr, i);
          if (poly_actuals.anyrange_type === 0) {
            return false;
          }
        }
        break;
      case ANYMULTIRANGEOID:
        if (poly_actuals.anymultirange_type === 0) {
          poly_actuals.anymultirange_type = get_call_expr_argtype(call_expr, i);
          if (poly_actuals.anymultirange_type === 0) {
            return false;
          }
        }
        break;
      case ANYCOMPATIBLEOID:
      case ANYCOMPATIBLENONARRAYOID:
        if (anyc_actuals.anyelement_type === 0) {
          anyc_actuals.anyelement_type = get_call_expr_argtype(call_expr, i);
          if (anyc_actuals.anyelement_type === 0) {
            return false;
          }
        }
        break;
      case ANYCOMPATIBLEARRAYOID:
        if (anyc_actuals.anyarray_type === 0) {
          anyc_actuals.anyarray_type = get_call_expr_argtype(call_expr, i);
          if (anyc_actuals.anyarray_type === 0) {
            return false;
          }
        }
        break;
      case ANYCOMPATIBLERANGEOID:
        if (anyc_actuals.anyrange_type === 0) {
          anyc_actuals.anyrange_type = get_call_expr_argtype(call_expr, i);
          if (anyc_actuals.anyrange_type === 0) {
            return false;
          }
        }
        break;
      case ANYCOMPATIBLEMULTIRANGEOID:
        if (anyc_actuals.anymultirange_type === 0) {
          anyc_actuals.anymultirange_type = get_call_expr_argtype(call_expr, i);
          if (anyc_actuals.anymultirange_type === 0) {
            return false;
          }
        }
        break;
      default:
        break;
    }
  }
  // If needed, deduce one polymorphic type from others
  if (have_anyelement_result && poly_actuals.anyelement_type === 0) {
    resolve_anyelement_from_others(poly_actuals);
  }
  if (have_anyarray_result && poly_actuals.anyarray_type === 0) {
    resolve_anyarray_from_others(poly_actuals);
  }
  if (have_anyrange_result && poly_actuals.anyrange_type === 0) {
    resolve_anyrange_from_others(poly_actuals);
  }
  if (have_anymultirange_result && poly_actuals.anymultirange_type === 0) {
    resolve_anymultirange_from_others(poly_actuals);
  }
  if (have_anycompatible_result && anyc_actuals.anyelement_type === 0) {
    resolve_anyelement_from_others(anyc_actuals);
  }
  if (have_anycompatible_array_result && anyc_actuals.anyarray_type === 0) {
    resolve_anyarray_from_others(anyc_actuals);
  }
  if (have_anycompatible_range_result && anyc_actuals.anyrange_type === 0) {
    resolve_anyrange_from_others(anyc_actuals);
  }
  if (have_anycompatible_multirange_result && anyc_actuals.anymultirange_type === 0) {
    resolve_anymultirange_from_others(anyc_actuals);
  }
  // Identify the collation to use for polymorphic OUT parameters. (It'll
  // necessarily be the same for both anyelement and anyarray, likewise for
  // anycompatible and anycompatiblearray.)  Note that range types are not
  // collatable, so any possible internal collation of a range type is not
  // considered here.
  if (poly_actuals.anyelement_type !== 0) {
    anycollation = get_typcollation(poly_actuals.anyelement_type);
  } else if (poly_actuals.anyarray_type !== 0) {
    anycollation = get_typcollation(poly_actuals.anyarray_type);
  }
  if (anyc_actuals.anyelement_type !== 0) {
    anycompatcollation = get_typcollation(anyc_actuals.anyelement_type);
  } else if (anyc_actuals.anyarray_type !== 0) {
    anycompatcollation = get_typcollation(anyc_actuals.anyarray_type);
  }
  if (anycollation !== 0 || anycompatcollation !== 0) {
    // The types are collatable, so consider whether to use a nondefault
    // collation.  We do so if we can identify the input collation used
    // for the function.
    const inputcollation: Oid = exprInputCollation(call_expr);
    if (inputcollation !== 0) {
      if (anycollation !== 0) {
        anycollation = inputcollation;
      }
      if (anycompatcollation !== 0) {
        anycompatcollation = inputcollation;
      }
    }
  }
  // And finally replace the tuple column types as needed
  for (i = 0; i < natts; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    switch (att.atttypid) {
      case ANYELEMENTOID:
      case ANYNONARRAYOID:
      case ANYENUMOID:
        TupleDescInitEntry(tupdesc, toInt16(i + 1), att.attname.data, poly_actuals.anyelement_type, -1, 0);
        TupleDescInitEntryCollation(tupdesc, toInt16(i + 1), anycollation);
        break;
      case ANYARRAYOID:
        TupleDescInitEntry(tupdesc, toInt16(i + 1), att.attname.data, poly_actuals.anyarray_type, -1, 0);
        TupleDescInitEntryCollation(tupdesc, toInt16(i + 1), anycollation);
        break;
      case ANYRANGEOID:
        TupleDescInitEntry(tupdesc, toInt16(i + 1), att.attname.data, poly_actuals.anyrange_type, -1, 0);
        // no collation should be attached to a range type
        break;
      case ANYMULTIRANGEOID:
        TupleDescInitEntry(tupdesc, toInt16(i + 1), att.attname.data, poly_actuals.anymultirange_type, -1, 0);
        // no collation should be attached to a multirange type
        break;
      case ANYCOMPATIBLEOID:
      case ANYCOMPATIBLENONARRAYOID:
        TupleDescInitEntry(tupdesc, toInt16(i + 1), att.attname.data, anyc_actuals.anyelement_type, -1, 0);
        TupleDescInitEntryCollation(tupdesc, toInt16(i + 1), anycompatcollation);
        break;
      case ANYCOMPATIBLEARRAYOID:
        TupleDescInitEntry(tupdesc, toInt16(i + 1), att.attname.data, anyc_actuals.anyarray_type, -1, 0);
        TupleDescInitEntryCollation(tupdesc, toInt16(i + 1), anycompatcollation);
        break;
      case ANYCOMPATIBLERANGEOID:
        TupleDescInitEntry(tupdesc, toInt16(i + 1), att.attname.data, anyc_actuals.anyrange_type, -1, 0);
        // no collation should be attached to a range type
        break;
      case ANYCOMPATIBLEMULTIRANGEOID:
        TupleDescInitEntry(tupdesc, toInt16(i + 1), att.attname.data, anyc_actuals.anymultirange_type, -1, 0);
        // no collation should be attached to a multirange type
        break;
      default:
        break;
    }
  }
  TupleDescFinalize(tupdesc);
  return true;
}

/**
 * Given the declared argument types and modes for a function, replace any
 * polymorphic types (ANYELEMENT etc) in argtypes[] with concrete data types
 * deduced from the input arguments found in call_expr.
 *
 * Returns true if able to deduce all types, false if necessary information
 * is not provided (call_expr is NULL or arg types aren't identifiable).
 *
 * This is the same logic as resolve_polymorphic_tupdesc, but with a different
 * argument representation, and slightly different output responsibilities.
 *
 * argmodes may be NULL, in which case all arguments are assumed to be IN mode.
 */
export function resolve_polymorphic_argtypes(numargs: number, argtypes: Arr<Oid>, argmodes: Ptr, call_expr: Node): boolean {
  let have_polymorphic_result: boolean = false;
  let have_anyelement_result: boolean = false;
  let have_anyarray_result: boolean = false;
  let have_anyrange_result: boolean = false;
  let have_anymultirange_result: boolean = false;
  let have_anycompatible_result: boolean = false;
  let have_anycompatible_array_result: boolean = false;
  let have_anycompatible_range_result: boolean = false;
  let have_anycompatible_multirange_result: boolean = false;
  let inargno: number = 0;
  let i: number = 0;
  const poly_actuals = new polymorphic_actuals();
  // First pass: resolve polymorphic inputs, check for outputs.  As in
  // resolve_polymorphic_tupdesc, we rely on the parser to have enforced
  // type consistency and coerced ANYCOMPATIBLE args to a common supertype.
  const anyc_actuals = new polymorphic_actuals();
  inargno = 0;
  for (i = 0; i < numargs; i++) {
    const argmode: number = toInt8(argmodes ? argmodes.$m.i8[argmodes.$o + i] : PROARGMODE_IN);
    switch (argtypes[i]) {
      case ANYELEMENTOID:
      case ANYNONARRAYOID:
      case ANYENUMOID:
        if (argmode === PROARGMODE_OUT || argmode === PROARGMODE_TABLE) {
          have_polymorphic_result = true;
          have_anyelement_result = true;
        } else {
          if (poly_actuals.anyelement_type === 0) {
            poly_actuals.anyelement_type = get_call_expr_argtype(call_expr, inargno);
            if (poly_actuals.anyelement_type === 0) {
              return false;
            }
          }
          argtypes[i] = poly_actuals.anyelement_type;
        }
        break;
      case ANYARRAYOID:
        if (argmode === PROARGMODE_OUT || argmode === PROARGMODE_TABLE) {
          have_polymorphic_result = true;
          have_anyarray_result = true;
        } else {
          if (poly_actuals.anyarray_type === 0) {
            poly_actuals.anyarray_type = get_call_expr_argtype(call_expr, inargno);
            if (poly_actuals.anyarray_type === 0) {
              return false;
            }
          }
          argtypes[i] = poly_actuals.anyarray_type;
        }
        break;
      case ANYRANGEOID:
        if (argmode === PROARGMODE_OUT || argmode === PROARGMODE_TABLE) {
          have_polymorphic_result = true;
          have_anyrange_result = true;
        } else {
          if (poly_actuals.anyrange_type === 0) {
            poly_actuals.anyrange_type = get_call_expr_argtype(call_expr, inargno);
            if (poly_actuals.anyrange_type === 0) {
              return false;
            }
          }
          argtypes[i] = poly_actuals.anyrange_type;
        }
        break;
      case ANYMULTIRANGEOID:
        if (argmode === PROARGMODE_OUT || argmode === PROARGMODE_TABLE) {
          have_polymorphic_result = true;
          have_anymultirange_result = true;
        } else {
          if (poly_actuals.anymultirange_type === 0) {
            poly_actuals.anymultirange_type = get_call_expr_argtype(call_expr, inargno);
            if (poly_actuals.anymultirange_type === 0) {
              return false;
            }
          }
          argtypes[i] = poly_actuals.anymultirange_type;
        }
        break;
      case ANYCOMPATIBLEOID:
      case ANYCOMPATIBLENONARRAYOID:
        if (argmode === PROARGMODE_OUT || argmode === PROARGMODE_TABLE) {
          have_polymorphic_result = true;
          have_anycompatible_result = true;
        } else {
          if (anyc_actuals.anyelement_type === 0) {
            anyc_actuals.anyelement_type = get_call_expr_argtype(call_expr, inargno);
            if (anyc_actuals.anyelement_type === 0) {
              return false;
            }
          }
          argtypes[i] = anyc_actuals.anyelement_type;
        }
        break;
      case ANYCOMPATIBLEARRAYOID:
        if (argmode === PROARGMODE_OUT || argmode === PROARGMODE_TABLE) {
          have_polymorphic_result = true;
          have_anycompatible_array_result = true;
        } else {
          if (anyc_actuals.anyarray_type === 0) {
            anyc_actuals.anyarray_type = get_call_expr_argtype(call_expr, inargno);
            if (anyc_actuals.anyarray_type === 0) {
              return false;
            }
          }
          argtypes[i] = anyc_actuals.anyarray_type;
        }
        break;
      case ANYCOMPATIBLERANGEOID:
        if (argmode === PROARGMODE_OUT || argmode === PROARGMODE_TABLE) {
          have_polymorphic_result = true;
          have_anycompatible_range_result = true;
        } else {
          if (anyc_actuals.anyrange_type === 0) {
            anyc_actuals.anyrange_type = get_call_expr_argtype(call_expr, inargno);
            if (anyc_actuals.anyrange_type === 0) {
              return false;
            }
          }
          argtypes[i] = anyc_actuals.anyrange_type;
        }
        break;
      case ANYCOMPATIBLEMULTIRANGEOID:
        if (argmode === PROARGMODE_OUT || argmode === PROARGMODE_TABLE) {
          have_polymorphic_result = true;
          have_anycompatible_multirange_result = true;
        } else {
          if (anyc_actuals.anymultirange_type === 0) {
            anyc_actuals.anymultirange_type = get_call_expr_argtype(call_expr, inargno);
            if (anyc_actuals.anymultirange_type === 0) {
              return false;
            }
          }
          argtypes[i] = anyc_actuals.anymultirange_type;
        }
        break;
      default:
        break;
    }
    if (argmode !== PROARGMODE_OUT && argmode !== PROARGMODE_TABLE) {
      inargno++;
    }
  }
  // Done?
  if (!have_polymorphic_result) {
    return true;
  }
  // If needed, deduce one polymorphic type from others
  if (have_anyelement_result && poly_actuals.anyelement_type === 0) {
    resolve_anyelement_from_others(poly_actuals);
  }
  if (have_anyarray_result && poly_actuals.anyarray_type === 0) {
    resolve_anyarray_from_others(poly_actuals);
  }
  if (have_anyrange_result && poly_actuals.anyrange_type === 0) {
    resolve_anyrange_from_others(poly_actuals);
  }
  if (have_anymultirange_result && poly_actuals.anymultirange_type === 0) {
    resolve_anymultirange_from_others(poly_actuals);
  }
  if (have_anycompatible_result && anyc_actuals.anyelement_type === 0) {
    resolve_anyelement_from_others(anyc_actuals);
  }
  if (have_anycompatible_array_result && anyc_actuals.anyarray_type === 0) {
    resolve_anyarray_from_others(anyc_actuals);
  }
  if (have_anycompatible_range_result && anyc_actuals.anyrange_type === 0) {
    resolve_anyrange_from_others(anyc_actuals);
  }
  if (have_anycompatible_multirange_result && anyc_actuals.anymultirange_type === 0) {
    resolve_anymultirange_from_others(anyc_actuals);
  }
  // And finally replace the output column types as needed
  for (i = 0; i < numargs; i++) {
    switch (argtypes[i]) {
      case ANYELEMENTOID:
      case ANYNONARRAYOID:
      case ANYENUMOID:
        argtypes[i] = poly_actuals.anyelement_type;
        break;
      case ANYARRAYOID:
        argtypes[i] = poly_actuals.anyarray_type;
        break;
      case ANYRANGEOID:
        argtypes[i] = poly_actuals.anyrange_type;
        break;
      case ANYMULTIRANGEOID:
        argtypes[i] = poly_actuals.anymultirange_type;
        break;
      case ANYCOMPATIBLEOID:
      case ANYCOMPATIBLENONARRAYOID:
        argtypes[i] = anyc_actuals.anyelement_type;
        break;
      case ANYCOMPATIBLEARRAYOID:
        argtypes[i] = anyc_actuals.anyarray_type;
        break;
      case ANYCOMPATIBLERANGEOID:
        argtypes[i] = anyc_actuals.anyrange_type;
        break;
      case ANYCOMPATIBLEMULTIRANGEOID:
        argtypes[i] = anyc_actuals.anymultirange_type;
        break;
      default:
        break;
    }
  }
  return true;
}

/**
 * get_type_func_class
 *   Given the type OID, obtain its TYPEFUNC classification.
 *   Also, if it's a domain, return the base type OID.
 *
 * This is intended to centralize a bunch of formerly ad-hoc code for
 * classifying types.  The categories used here are useful for deciding
 * how to handle functions returning the datatype.
 */
export function get_type_func_class(typid: Oid, base_typeid: Arr<Oid>): TypeFuncClass {
  base_typeid[0] = typid;
  switch (get_typtype(typid)) {
    case TYPTYPE_COMPOSITE:
      return TYPEFUNC_COMPOSITE;
    case TYPTYPE_BASE:
    case TYPTYPE_ENUM:
    case TYPTYPE_RANGE:
    case TYPTYPE_MULTIRANGE:
      return TYPEFUNC_SCALAR;
    case TYPTYPE_DOMAIN:
      base_typeid[0] = typid = getBaseType(typid);
      if (get_typtype(typid) === TYPTYPE_COMPOSITE) {
        return TYPEFUNC_COMPOSITE_DOMAIN;
      } else {
        // domain base type can't be a pseudotype
        return TYPEFUNC_SCALAR;
      }
    case TYPTYPE_PSEUDO:
      if (typid === RECORDOID) {
        return TYPEFUNC_RECORD;
      }
      // We treat VOID and CSTRING as legitimate scalar datatypes,
      // mostly for the convenience of the JDBC driver (which wants to
      // be able to do "SELECT * FROM foo()" for all legitimately
      // user-callable functions).
      if (typid === VOIDOID || typid === CSTRINGOID) {
        return TYPEFUNC_SCALAR;
      }
      return TYPEFUNC_OTHER;
  }
  // shouldn't get here, probably
  return TYPEFUNC_OTHER;
}

/**
 * get_func_arg_info
 *
 * Fetch info about the argument types, names, and IN/OUT modes from the
 * pg_proc tuple.  Return value is the total number of arguments.
 * Other results are palloc'd.  *p_argtypes is always filled in, but
 * *p_argnames and *p_argmodes will be set NULL in the default cases
 * (no names, and all IN arguments, respectively).
 *
 * If there are both named and unnamed arguments, p_argnames[] will
 * contain empty strings (not NULLs) for the unnamed ones.
 *
 * Note that this function simply fetches what is in the pg_proc tuple;
 * it doesn't do any interpretation of polymorphic types.
 */
export function get_func_arg_info(procTup: HeapTupleData, p_argtypes: Arr<Arr<Oid>>, p_argnames: Arr<Arr<Ptr>>, p_argmodes: Arr<Ptr>): number {
  const procStruct: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(procTup));
  let proallargtypes: Datum = 0;
  let proargmodes: Datum = 0;
  let proargnames: Datum = 0;
  const isNull = [false];
  let arr: ArrayType = null;
  let numargs: number = 0;
  const elems = [null] as Arr<Arr<Datum>>;
  const nelems = [0];
  let i: number = 0;
  // First discover the total number of parameters and get their types
  proallargtypes = SysCacheGetAttr(PROCOID, procTup, Anum_pg_proc_proallargtypes, isNull);
  if (!isNull[0]) {
    // We expect the arrays to be 1-D arrays of the right types; verify
    // that.  For the OID and char arrays, we don't need to use
    // deconstruct_array() since the array data is just going to look like
    // a C array of values.
    arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(proallargtypes))); // ensure not toasted
    numargs = readI32(arr.$add(ArrayType.$size));
    if (arr.ndim !== 1 || numargs < 0 || arr.dataoffset !== 0 || arr.elemtype !== OIDOID) {
      throw elog(21, $c, 1417, 'get_func_arg_info')("proallargtypes is not a 1-D Oid array or it contains nulls");
    }
    p_argtypes[0] = numbers(Uint32Array, numargs);
    copyAs(p_argtypes[0], "u32", arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)), "mem", numargs * 4);
  } else {
    // If no proallargtypes, use proargtypes
    numargs = procStruct.$m.getI32(procStruct.$o + 128 /* proargtypes.dim1 */);
    p_argtypes[0] = numbers(Uint32Array, numargs);
    copyNumbers(p_argtypes[0], 0, procStruct.proargtypes.values, 0, "u32", numargs * 4);
  }
  // Get argument names, if available
  proargnames = SysCacheGetAttr(PROCOID, procTup, Anum_pg_proc_proargnames, isNull);
  if (isNull[0]) {
    p_argnames[0] = null;
  } else {
    deconstruct_array_builtin(ArrayType.of(pg_detoast_datum(DatumGetPointer(proargnames))), TEXTOID, elems, null, nelems);
    if (nelems[0] !== numargs) {
      // should not happen
      throw elog(21, $c, 1444, 'get_func_arg_info')("proargnames must have the same number of elements as the function has arguments");
    }
    p_argnames[0] = newArray(numargs, null);
    for (i = 0; i < numargs; i++) {
      p_argnames[0][i] = text_to_cstring(DatumGetPointer(elems[0][i]));
    }
  }
  // Get argument modes, if available
  proargmodes = SysCacheGetAttr(PROCOID, procTup, Anum_pg_proc_proargmodes, isNull);
  if (isNull[0]) {
    p_argmodes[0] = null;
  } else {
    arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(proargmodes))); // ensure not toasted
    if (arr.ndim !== 1 || readI32(arr.$add(ArrayType.$size)) !== numargs || arr.dataoffset !== 0 || arr.elemtype !== CHAROID) {
      throw elog(21, $c, 1463, 'get_func_arg_info')("proargmodes is not a 1-D char array of length %d or it contains nulls", numargs);
    }
    p_argmodes[0] = palloc(numargs * 1);
    memcpy(p_argmodes[0], arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)), numargs * 1);
  }
  return numargs;
}

/**
 * get_func_trftypes
 *
 * Returns the number of transformed types used by the function.
 * If there are any, a palloc'd array of the type OIDs is returned
 * into *p_trftypes.
 */
export function get_func_trftypes(procTup: HeapTupleData, p_trftypes: Arr<Arr<Oid>>): number {
  let protrftypes: Datum = 0;
  let arr: ArrayType = null;
  let nelems: number = 0;
  const isNull = [false];
  protrftypes = SysCacheGetAttr(PROCOID, procTup, Anum_pg_proc_protrftypes, isNull);
  if (!isNull[0]) {
    // We expect the arrays to be 1-D arrays of the right types; verify
    // that.  For the OID and char arrays, we don't need to use
    // deconstruct_array() since the array data is just going to look like
    // a C array of values.
    arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(protrftypes))); // ensure not toasted
    nelems = readI32(arr.$add(ArrayType.$size));
    if (arr.ndim !== 1 || nelems < 0 || arr.dataoffset !== 0 || arr.elemtype !== OIDOID) {
      throw elog(21, $c, 1506, 'get_func_trftypes')("protrftypes is not a 1-D Oid array or it contains nulls");
    }
    p_trftypes[0] = numbers(Uint32Array, nelems);
    copyAs(p_trftypes[0], "u32", arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)), "mem", nelems * 4);
    return nelems;
  } else {
    return 0;
  }
}

/**
 * get_func_input_arg_names
 *
 * Extract the names of input arguments only, given a function's
 * proargnames and proargmodes entries in Datum form.
 *
 * Returns the number of input arguments, which is the length of the
 * palloc'd array returned to *arg_names.  Entries for unnamed args
 * are set to NULL (note the inconsistency with get_func_arg_info!).
 * You don't get anything if proargnames is NULL.
 */
export function get_func_input_arg_names(proargnames: Datum, proargmodes: Datum, arg_names: Arr<Arr<Ptr>>): number {
  let arr: ArrayType = null;
  const numargs = [0];
  const argnames = [null] as Arr<Arr<Datum>>;
  let argmodes: Ptr = null;
  let inargnames: Arr<Ptr> = null;
  let numinargs: number = 0;
  let i: number = 0;
  // Do nothing if null proargnames
  if (proargnames === 0) {
    arg_names[0] = null;
    return 0;
  }
  // We expect the arrays to be 1-D arrays of the right types; verify that.
  // For proargmodes, we don't need to use deconstruct_array() since the
  // array data is just going to look like a C array of values.
  arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(proargnames))); // ensure not toasted
  if (arr.ndim !== 1 || arr.dataoffset !== 0 || arr.elemtype !== TEXTOID) {
    throw elog(21, $c, 1556, 'get_func_input_arg_names')("proargnames is not a 1-D text array or it contains nulls");
  }
  deconstruct_array_builtin(arr, TEXTOID, argnames, null, numargs);
  if (proargmodes !== 0) {
    arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(proargmodes))); // ensure not toasted
    if (arr.ndim !== 1 || readI32(arr.$add(ArrayType.$size)) !== numargs[0] || arr.dataoffset !== 0 || arr.elemtype !== CHAROID) {
      throw elog(21, $c, 1565, 'get_func_input_arg_names')("proargmodes is not a 1-D char array of length %d or it contains nulls", numargs[0]);
    }
    argmodes = arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8));
  } else {
    argmodes = null;
  }
  // zero elements probably shouldn't happen, but handle it gracefully
  if (numargs[0] <= 0) {
    arg_names[0] = null;
    return 0;
  }
  // extract input-argument names
  inargnames = newArray(numargs[0], null);
  numinargs = 0;
  for (i = 0; i < numargs[0]; i++) {
    if (argmodes === null || argmodes.$m.i8[argmodes.$o + i] === PROARGMODE_IN || argmodes.$m.i8[argmodes.$o + i] === PROARGMODE_INOUT || argmodes.$m.i8[argmodes.$o + i] === PROARGMODE_VARIADIC) {
      const pname: Ptr = text_to_cstring(DatumGetPointer(argnames[0][i]));
      if (pname.$m.i8[pname.$o] !== 0 /* \x0 */) {
        inargnames[numinargs] = pname;
      } else {
        inargnames[numinargs] = null;
      }
      numinargs++;
    }
  }
  arg_names[0] = inargnames;
  return numinargs;
}

/**
 * get_func_result_name
 *
 * If the function has exactly one output parameter, and that parameter
 * is named, return the name (as a palloc'd string).  Else return NULL.
 *
 * This is used to determine the default output column name for functions
 * returning scalar types.
 */
export function get_func_result_name(functionId: Oid): Ptr {
  let result: Ptr = null;
  let procTuple: HeapTupleData = null;
  let proargmodes: Datum = 0;
  let proargnames: Datum = 0;
  let arr: ArrayType = null;
  let numargs: number = 0;
  let argmodes: Ptr = null;
  const argnames = [null] as Arr<Arr<Datum>>;
  let numoutargs: number = 0;
  const nargnames = [0];
  let i: number = 0;
  // First fetch the function's pg_proc row
  procTuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(functionId));
  if (procTuple === null) {
    throw elog(21, $c, 1631, 'get_func_result_name')("cache lookup failed for function %u", functionId);
  }
  // If there are no named OUT parameters, return NULL
  if (heap_attisnull(procTuple, Anum_pg_proc_proargmodes, null) || heap_attisnull(procTuple, Anum_pg_proc_proargnames, null)) {
    result = null;
  } else {
    // Get the data out of the tuple
    proargmodes = SysCacheGetAttrNotNull(PROCOID, procTuple, Anum_pg_proc_proargmodes);
    proargnames = SysCacheGetAttrNotNull(PROCOID, procTuple, Anum_pg_proc_proargnames);
    // We expect the arrays to be 1-D arrays of the right types; verify
    // that.  For the char array, we don't need to use deconstruct_array()
    // since the array data is just going to look like a C array of
    // values.
    arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(proargmodes))); // ensure not toasted
    numargs = readI32(arr.$add(ArrayType.$size));
    if (arr.ndim !== 1 || numargs < 0 || arr.dataoffset !== 0 || arr.elemtype !== CHAROID) {
      throw elog(21, $c, 1657, 'get_func_result_name')("proargmodes is not a 1-D char array or it contains nulls");
    }
    argmodes = arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8));
    arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(proargnames))); // ensure not toasted
    if (arr.ndim !== 1 || readI32(arr.$add(ArrayType.$size)) !== numargs || arr.dataoffset !== 0 || arr.elemtype !== TEXTOID) {
      throw elog(21, $c, 1664, 'get_func_result_name')("proargnames is not a 1-D text array of length %d or it contains nulls", numargs);
    }
    deconstruct_array_builtin(arr, TEXTOID, argnames, null, nargnames);
    // scan for output argument(s)
    result = null;
    numoutargs = 0;
    for (i = 0; i < numargs; i++) {
      if (argmodes.$m.i8[argmodes.$o + i] === PROARGMODE_IN || argmodes.$m.i8[argmodes.$o + i] === PROARGMODE_VARIADIC) {
        continue;
      }
      if (++numoutargs > 1) {
        // multiple out args, so forget it
        result = null;
        break;
      }
      result = text_to_cstring(DatumGetPointer(argnames[0][i]));
      if (result === null || result.$m.i8[result.$o] === 0 /* \x0 */) {
        // Parameter is not named, so forget it
        result = null;
        break;
      }
    }
  }
  ReleaseSysCache(procTuple);
  return result;
}

/**
 * build_function_result_tupdesc_t
 *
 * Given a pg_proc row for a function, return a tuple descriptor for the
 * result rowtype, or NULL if the function does not have OUT parameters.
 *
 * Note that this does not handle resolution of polymorphic types;
 * that is deliberate.
 */
export function build_function_result_tupdesc_t(procTuple: HeapTupleData): TupleDescData {
  const procform: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(procTuple));
  let proallargtypes: Datum = 0;
  let proargmodes: Datum = 0;
  let proargnames: Datum = 0;
  const isnull = [false];
  // Return NULL if the function isn't declared to return RECORD
  if (procform.prorettype !== RECORDOID) {
    return null;
  }
  // If there are no OUT parameters, return NULL
  if (heap_attisnull(procTuple, Anum_pg_proc_proallargtypes, null) || heap_attisnull(procTuple, Anum_pg_proc_proargmodes, null)) {
    return null;
  }
  // Get the data out of the tuple
  proallargtypes = SysCacheGetAttrNotNull(PROCOID, procTuple, Anum_pg_proc_proallargtypes);
  proargmodes = SysCacheGetAttrNotNull(PROCOID, procTuple, Anum_pg_proc_proargmodes);
  proargnames = SysCacheGetAttr(PROCOID, procTuple, Anum_pg_proc_proargnames, isnull);
  if (isnull[0]) {
    proargnames = 0; // just to be sure
  }
  return build_function_result_tupdesc_d(procform.prokind, proallargtypes, proargmodes, proargnames);
}

/**
 * build_function_result_tupdesc_d
 *
 * Build a RECORD function's tupledesc from the pg_proc proallargtypes,
 * proargmodes, and proargnames arrays.  This is split out for the
 * convenience of ProcedureCreate, which needs to be able to compute the
 * tupledesc before actually creating the function.
 *
 * For functions (but not for procedures), returns NULL if there are not at
 * least two OUT or INOUT arguments.
 */
export function build_function_result_tupdesc_d(prokind: number, proallargtypes: Datum, proargmodes: Datum, proargnames: Datum): TupleDescData {
  let desc: TupleDescData = null;
  let arr: ArrayType = null;
  let numargs: number = 0;
  let argtypes: Arr<Oid> = null;
  let argmodes: Ptr = null;
  const argnames = [null] as Arr<Arr<Datum>>;
  let outargtypes: Arr<Oid> = null;
  let outargnames: Arr<Ptr> = null;
  let numoutargs: number = 0;
  const nargnames = [0];
  let i: number = 0;
  // Can't have output args if columns are null
  if (proallargtypes === 0 || proargmodes === 0) {
    return null;
  }
  // We expect the arrays to be 1-D arrays of the right types; verify that.
  // For the OID and char arrays, we don't need to use deconstruct_array()
  // since the array data is just going to look like a C array of values.
  arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(proallargtypes))); // ensure not toasted
  numargs = readI32(arr.$add(ArrayType.$size));
  if (arr.ndim !== 1 || numargs < 0 || arr.dataoffset !== 0 || arr.elemtype !== OIDOID) {
    throw elog(21, $c, 1791, 'build_function_result_tupdesc_d')("proallargtypes is not a 1-D Oid array or it contains nulls");
  }
  argtypes = arrAt(arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)), "u32");
  arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(proargmodes))); // ensure not toasted
  if (arr.ndim !== 1 || readI32(arr.$add(ArrayType.$size)) !== numargs || arr.dataoffset !== 0 || arr.elemtype !== CHAROID) {
    throw elog(21, $c, 1798, 'build_function_result_tupdesc_d')("proargmodes is not a 1-D char array of length %d or it contains nulls", numargs);
  }
  argmodes = arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8));
  if (proargnames !== 0) {
    arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(proargnames))); // ensure not toasted
    if (arr.ndim !== 1 || readI32(arr.$add(ArrayType.$size)) !== numargs || arr.dataoffset !== 0 || arr.elemtype !== TEXTOID) {
      throw elog(21, $c, 1808, 'build_function_result_tupdesc_d')("proargnames is not a 1-D text array of length %d or it contains nulls", numargs);
    }
    deconstruct_array_builtin(arr, TEXTOID, argnames, null, nargnames);
  }
  // zero elements probably shouldn't happen, but handle it gracefully
  if (numargs <= 0) {
    return null;
  }
  // extract output-argument types and names
  outargtypes = numbers(Uint32Array, numargs);
  outargnames = newArray(numargs, null);
  numoutargs = 0;
  for (i = 0; i < numargs; i++) {
    let pname: Ptr = null;
    if (argmodes.$m.i8[argmodes.$o + i] === PROARGMODE_IN || argmodes.$m.i8[argmodes.$o + i] === PROARGMODE_VARIADIC) {
      continue;
    }
    outargtypes[numoutargs] = argtypes[i];
    if (argnames[0]) {
      pname = text_to_cstring(DatumGetPointer(argnames[0][i]));
    } else {
      pname = null;
    }
    if (pname === null || pname.$m.i8[pname.$o] === 0 /* \x0 */) {
      // Parameter is not named, so gin up a column name
      pname = psprintf("column%d", numoutargs + 1);
    }
    outargnames[numoutargs] = pname;
    numoutargs++;
  }
  // If there is no output argument, or only one, the function does not
  // return tuples.
  if (numoutargs < 2 && prokind !== PROKIND_PROCEDURE) {
    return null;
  }
  desc = CreateTemplateTupleDesc(numoutargs);
  for (i = 0; i < numoutargs; i++) {
    TupleDescInitEntry(desc, toInt16(i + 1), outargnames[i], outargtypes[i], -1, 0);
  }
  TupleDescFinalize(desc);
  return desc;
}

/**
 * RelationNameGetTupleDesc
 *
 * Given a (possibly qualified) relation name, build a TupleDesc.
 *
 * Note: while this works as advertised, it's seldom the best way to
 * build a tupdesc for a function's result type.  It's kept around
 * only for backwards compatibility with existing user-written code.
 */
export function RelationNameGetTupleDesc(relname: Ptr): TupleDescData {
  let relvar: RangeVar = null;
  let rel: RelationData = null;
  let tupdesc: TupleDescData = null;
  let relname_list: List = null;
  // Open relation and copy the tuple description
  relname_list = stringToQualifiedNameList(relname, null);
  relvar = makeRangeVarFromNameList(relname_list);
  rel = relation_openrv(relvar, AccessShareLock);
  tupdesc = CreateTupleDescCopy(rel.rd_att);
  relation_close(rel, AccessShareLock);
  return tupdesc;
}

/**
 * TypeGetTupleDesc
 *
 * Given a type Oid, build a TupleDesc.  (In most cases you should be
 * using get_call_result_type or one of its siblings instead of this
 * routine, so that you can handle OUT parameters, RECORD result type,
 * and polymorphic results.)
 *
 * If the type is composite, *and* a colaliases List is provided, *and*
 * the List is of natts length, use the aliases instead of the relation
 * attnames.  (NB: this usage is deprecated since it may result in
 * creation of unnecessary transient record types.)
 *
 * If the type is a base type, a single item alias List is required.
 */
export function TypeGetTupleDesc(typeoid: Oid, colaliases: List): TupleDescData {
  const base_typeoid = [0];
  const functypclass: TypeFuncClass = get_type_func_class(typeoid, base_typeoid);
  let tupdesc: TupleDescData = null;
  // Build a suitable tupledesc representing the output rows.  We
  // intentionally do not support TYPEFUNC_COMPOSITE_DOMAIN here, as it's
  // unlikely that legacy callers of this obsolete function would be
  // prepared to apply domain constraints.
  if (functypclass === TYPEFUNC_COMPOSITE) {
    // Composite data type, e.g. a table's row type
    tupdesc = lookup_rowtype_tupdesc_copy(base_typeoid[0], -1);
    if (colaliases !== null) {
      const natts: number = tupdesc.natts;
      let varattno: number = 0;
      // does the list length match the number of attributes?
      if (list_length(colaliases) !== natts) {
        throw ereport(21, $c, 1936, 'TypeGetTupleDesc')(errcode(67141764), errmsg("number of aliases does not match number of columns"));
      }
      // OK, use the aliases instead
      for (varattno = 0; varattno < natts; varattno++) {
        const label: Ptr = list_nth(colaliases, varattno).sval;
        const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, varattno);
        if (label !== null) {
          namestrcpy(attr.attname, label);
        }
      }
      // The tuple type is now an anonymous record type
      tupdesc.tdtypeid = RECORDOID;
      tupdesc.tdtypmod = -1;
    }
  } else if (functypclass === TYPEFUNC_SCALAR) {
    // Base data type, i.e. scalar
    let attname: Ptr = null;
    // the alias list is required for base types
    if (colaliases === null) {
      throw ereport(21, $c, 1962, 'TypeGetTupleDesc')(errcode(67141764), errmsg("no column alias was provided"));
    }
    // the alias list length must be 1
    if (list_length(colaliases) !== 1) {
      throw ereport(21, $c, 1968, 'TypeGetTupleDesc')(errcode(67141764), errmsg("number of aliases does not match number of columns"));
    }
    // OK, get the column alias
    attname = list_nth_cell(colaliases, 0).ptr_value.sval;
    tupdesc = CreateTemplateTupleDesc(1);
    TupleDescInitEntry(tupdesc, 1, attname, typeoid, -1, 0);
    TupleDescFinalize(tupdesc);
  } else if (functypclass === TYPEFUNC_RECORD) {
    // XXX can't support this because typmod wasn't passed in ...
    throw ereport(21, $c, 1987, 'TypeGetTupleDesc')(errcode(67141764), errmsg("could not determine row description for function returning record"));
  } else {
    // crummy error message, but parser should have caught this
    throw elog(21, $c, 1994, 'TypeGetTupleDesc')("function in FROM has unsupported return type");
  }
  return tupdesc;
}

/**
 * extract_variadic_args
 *
 * Extract a set of argument values, types and NULL markers for a given
 * input function which makes use of a VARIADIC input whose argument list
 * depends on the caller context. When doing a VARIADIC call, the caller
 * has provided one argument made of an array of values, so deconstruct the
 * array data before using it for the next processing. If no VARIADIC call
 * is used, just fill in the status data based on all the arguments given
 * by the caller.
 *
 * This function returns the number of arguments generated, or -1 in the
 * case of "VARIADIC NULL".
 */
export function extract_variadic_args(fcinfo: FunctionCallInfoBaseData, variadic_start: number, convert_unknown: boolean, args: Arr<Arr<Datum>>, types: Arr<Arr<Oid>>, nulls: Arr<Arr<boolean>>): number {
  const variadic: boolean = get_fn_expr_variadic(fcinfo.flinfo);
  const args_res = [null] as Arr<Arr<Datum>>;
  const nulls_res = [null] as Arr<Arr<boolean>>;
  let types_res: Arr<Oid> = null;
  const nargs = [0];
  let i: number = 0;
  args[0] = null;
  types[0] = null;
  nulls[0] = null;
  if (variadic) {
    let array_in: ArrayType = null;
    let element_type: Oid = 0;
    const typbyval = [false];
    const typalign = byteBox(0);
    const typlen = [0];
    if (fcinfo.args[variadic_start].isnull) {
      return -1;
    }
    array_in = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[variadic_start].value)));
    element_type = array_in.elemtype;
    get_typlenbyvalalign(element_type, typlen, typbyval, typalign);
    deconstruct_array(array_in, element_type, typlen[0], typbyval[0], typalign.$m.i8[typalign.$o], args_res, nulls_res, nargs);
    // All the elements of the array have the same type
    types_res = numbers(Uint32Array, nargs[0]);
    for (i = 0; i < nargs[0]; i++) {
      types_res[i] = element_type;
    }
  } else {
    nargs[0] = fcinfo.nargs - variadic_start;
    nulls_res[0] = newArray(nargs[0], false);
    args_res[0] = newArray<Datum>(nargs[0], 0);
    types_res = numbers(Uint32Array, nargs[0]);
    for (i = 0; i < nargs[0]; i++) {
      nulls_res[0][i] = fcinfo.args[i + variadic_start].isnull;
      types_res[i] = get_fn_expr_argtype(fcinfo.flinfo, i + variadic_start);
      // Turn a constant (more or less literal) value that's of unknown
      // type into text if required. Unknowns come in as a cstring
      // pointer. Note: for functions declared as taking type "any", the
      // parser will not do any type conversion on unknown-type literals
      // (that is, undecorated strings or NULLs).
      if (convert_unknown && types_res[i] === UNKNOWNOID && get_fn_expr_arg_stable(fcinfo.flinfo, i + variadic_start)) {
        types_res[i] = TEXTOID;
        if (fcinfo.args[i + variadic_start].isnull) {
          args_res[0][i] = 0;
        } else {
          args_res[0][i] = cstring_to_text(DatumGetPointer(fcinfo.args[i + variadic_start].value)) ?? 0;
        }
      } else {
        // no conversion needed, just take the datum as given
        args_res[0][i] = fcinfo.args[i + variadic_start].value;
      }
      if (types_res[i] === 0 || convert_unknown && types_res[i] === UNKNOWNOID) {
        throw ereport(21, $c, 2098, 'extract_variadic_args')(errcode(50856066), errmsg("could not determine data type for argument %d", i + 1));
      }
    }
  }
  // Fill in results
  args[0] = args_res[0];
  nulls[0] = nulls_res[0];
  types[0] = types_res;
  return nargs[0];
}

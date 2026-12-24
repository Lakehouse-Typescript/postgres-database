// execExprInterp.c
//   Interpreted evaluation of an expression step list.
//
// This file provides either a "direct threaded" (for gcc, clang and
// compatible) or a "switch threaded" (for all compilers) implementation of
// expression evaluation.  The former is amongst the fastest known methods
// of interpreting programs without resorting to assembly level work, or
// just-in-time compilation, but it requires support for computed gotos.
// The latter is amongst the fastest approaches doable in standard C.
//
// In either case we use ExprEvalStep->opcode to dispatch to the code block
// within ExecInterpExpr() that implements the specific opcode type.
//
// Switch-threading uses a plain switch() statement to perform the
// dispatch.  This has the advantages of being plain C and allowing the
// compiler to warn if implementation of a specific opcode has been forgotten.
// The disadvantage is that dispatches will, as commonly implemented by
// compilers, happen from a single location, requiring more jumps and causing
// bad branch prediction.
//
// In direct threading, we use gcc's label-as-values extension - also adopted
// by some other compilers - to replace ExprEvalStep->opcode with the address
// of the block implementing the instruction. Dispatch to the next instruction
// is done by a "computed goto".  This allows for better branch prediction
// (as the jumps are happening from different locations) and fewer jumps
// (as no preparatory jump to a common dispatch location is needed).
//
// When using direct threading, ExecReadyInterpretedExpr will replace
// each step's opcode field with the address of the relevant code block and
// ExprState->flags will contain EEO_FLAG_DIRECT_THREADED to remember that
// that's been done.
//
// For very simple instructions the overhead of the full interpreter
// "startup", as minimal as it is, is noticeable.  Therefore
// ExecReadyInterpretedExpr will choose to implement certain simple
// opcode patterns using special fast-path routines (ExecJust*).
//
// Complex or uncommon instructions are not implemented in-line in
// ExecInterpExpr(), rather we call out to a helper function appearing later
// in this file.  For one reason, there'd not be a noticeable performance
// benefit, but more importantly those complex routines are intended to be
// shared between different expression evaluation approaches.  For instance
// a JIT compiler would generate calls to them.  (This is why they are
// exported rather than being "static" in this file.)
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/executor/execExprInterp.c
import { DatumGetHeapTupleHeader, heap_attisnull, heap_copy_tuple_as_datum, heap_deform_tuple, heap_form_tuple, heap_tuple_set_datum } from '../access/common/heaptuple.ts';
import { convert_tuples_by_name, execute_attr_map_tuple } from '../access/common/tupconvert.ts';
import { CreateTupleDescCopy, DecrTupleDescRefCount, IncrTupleDescRefCount } from '../access/common/tupdesc.ts';
import { toast_build_flattened_tuple } from '../access/heap/heaptoast.ts';
import { nextval_internal } from '../commands/sequence.ts';
import { ExecFilterJunk } from './execJunk.ts';
import { BlessTupleDesc, ExecStoreVirtualTuple, ExecTypeSetColNames } from './execTuples.ts';
import { ExecSetParamPlan, ExecSubPlan } from './nodeSubplan.ts';
import { bms_is_member } from '../nodes/bitmapset.ts';
import { lappend } from '../nodes/list.ts';
import { exprType } from '../nodes/nodeFuncs.ts';
import { pgstat_end_function_usage, pgstat_init_function_usage } from '../utils/activity/pgstat_function.ts';
import { array_bitmap_copy, array_map, construct_empty_array, construct_md_array } from '../utils/adt/arrayfuncs.ts';
import { ArrayCheckBounds, ArrayGetNItems } from '../utils/adt/arrayutils.ts';
import { boolout } from '../utils/adt/bool.ts';
import { GetSQLCurrentDate, GetSQLCurrentTime, GetSQLLocalTime, date_out, time_out, timetz_out } from '../utils/adt/date.ts';
import { datumCopy } from '../utils/adt/datum.ts';
import { domain_check_safe, errdatatype, errdomainconstraint } from '../utils/adt/domains.ts';
import { DatumGetEOHP, DeleteExpandedObject, MakeExpandedObjectReadOnlyInternal } from '../utils/adt/expandeddatum.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { bool_int4 } from '../utils/adt/int.ts';
import { datum_to_json, json_build_array_worker, json_build_object_worker, json_validate } from '../utils/adt/json.ts';
import { datum_to_jsonb, jsonb_build_array_worker, jsonb_build_object_worker, jsonb_from_text, jsonb_in, jsonb_out } from '../utils/adt/jsonb.ts';
import { JsonbValueToJsonb } from '../utils/adt/jsonb_util.ts';
import { json_get_first_token, json_populate_type } from '../utils/adt/jsonfuncs.ts';
import { JsonPathExists, JsonPathQuery, JsonPathValue } from '../utils/adt/jsonpath_exec.ts';
import { current_database } from '../utils/adt/misc.ts';
import { current_schema, current_user, session_user } from '../utils/adt/name.ts';
import { numeric_out } from '../utils/adt/numeric.ts';
import { GetSQLCurrentTimestamp, GetSQLLocalTimestamp, timestamp_out, timestamptz_out } from '../utils/adt/timestamp.ts';
import { cstring_to_text_with_len, textin } from '../utils/adt/varlena.ts';
import { map_sql_value_to_xml_value, xml_is_document, xmlconcat, xmlelement, xmlparse, xmlpi, xmlroot, xmltotext_with_options } from '../utils/adt/xml.ts';
import { get_typlenbyvalalign } from '../utils/cache/lsyscache.ts';
import { lookup_rowtype_tupdesc, lookup_rowtype_tupdesc_domain, lookup_type_cache } from '../utils/cache/typcache.ts';
import { errcode, errdetail, errdetail_plural, errmsg } from '../utils/error/elog.ts';
import { DirectFunctionCall1Coll, FunctionCall2Coll, fmgr_info, pg_detoast_datum, pg_detoast_datum_copy, pg_detoast_datum_packed } from '../utils/fmgr/fmgr.ts';
import { CurrentMemoryContext, MemoryContextGetParent, pstrdup } from '../utils/mmgr/mcxt.ts';
import { tuplesort_putdatum, tuplesort_puttupleslot } from '../utils/sort/tuplesortvariants.ts';
import { appendStringInfo, initStringInfo } from '../../common/stringinfo.ts';
import { COMPARE_GE, COMPARE_GT, COMPARE_LE, COMPARE_LT } from '../../include/access/cmptype.ts';
import { HeapTupleData } from '../../include/access/htup.ts';
import { HeapTupleHeaderData } from '../../include/access/htup_details.ts';
import { HeapTupleHeaderGetDatumLength, HeapTupleHeaderGetTypMod, HeapTupleHeaderGetTypeId, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../include/access/tupdesc.inline.ts';
import { typalign_to_alignby } from '../../include/access/tupmacs.inline.ts';
import { ATTRIBUTE_GENERATED_VIRTUAL } from '../../include/catalog/pg_attribute_d.ts';
import { DATEOID, INT2OID, INT4OID, INT8OID, JSONBOID, JSONOID, RECORDOID, TEXTOID, TIMEOID, TIMESTAMPOID, TIMESTAMPTZOID, TIMETZOID } from '../../include/catalog/pg_type_d.ts';
import { JSON_TOKEN_ARRAY_START, JSON_TOKEN_FALSE, JSON_TOKEN_NULL, JSON_TOKEN_NUMBER, JSON_TOKEN_OBJECT_START, JSON_TOKEN_STRING, JSON_TOKEN_TRUE } from '../../include/common/jsonapi.ts';
import { EEOP_AGGREF, EEOP_AGG_DESERIALIZE, EEOP_AGG_ORDERED_TRANS_DATUM, EEOP_AGG_ORDERED_TRANS_TUPLE, EEOP_AGG_PLAIN_PERGROUP_NULLCHECK, EEOP_AGG_PLAIN_TRANS_BYREF, EEOP_AGG_PLAIN_TRANS_BYVAL, EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYREF, EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYVAL, EEOP_AGG_PLAIN_TRANS_STRICT_BYREF, EEOP_AGG_PLAIN_TRANS_STRICT_BYVAL, EEOP_AGG_PRESORTED_DISTINCT_MULTI, EEOP_AGG_PRESORTED_DISTINCT_SINGLE, EEOP_AGG_STRICT_DESERIALIZE, EEOP_AGG_STRICT_INPUT_CHECK_ARGS, EEOP_AGG_STRICT_INPUT_CHECK_ARGS_1, EEOP_AGG_STRICT_INPUT_CHECK_NULLS, EEOP_ARRAYCOERCE, EEOP_ARRAYEXPR, EEOP_ASSIGN_INNER_VAR, EEOP_ASSIGN_NEW_VAR, EEOP_ASSIGN_OLD_VAR, EEOP_ASSIGN_OUTER_VAR, EEOP_ASSIGN_SCAN_VAR, EEOP_ASSIGN_TMP, EEOP_ASSIGN_TMP_MAKE_RO, EEOP_BOOLTEST_IS_FALSE, EEOP_BOOLTEST_IS_NOT_FALSE, EEOP_BOOLTEST_IS_NOT_TRUE, EEOP_BOOLTEST_IS_TRUE, EEOP_BOOL_AND_STEP, EEOP_BOOL_AND_STEP_FIRST, EEOP_BOOL_AND_STEP_LAST, EEOP_BOOL_NOT_STEP, EEOP_BOOL_OR_STEP, EEOP_BOOL_OR_STEP_FIRST, EEOP_BOOL_OR_STEP_LAST, EEOP_CASE_TESTVAL, EEOP_CASE_TESTVAL_EXT, EEOP_CONST, EEOP_CONVERT_ROWTYPE, EEOP_CURRENTOFEXPR, EEOP_DISTINCT, EEOP_DOMAIN_CHECK, EEOP_DOMAIN_NOTNULL, EEOP_DOMAIN_TESTVAL, EEOP_DOMAIN_TESTVAL_EXT, EEOP_DONE_NO_RETURN, EEOP_DONE_RETURN, EEOP_FIELDSELECT, EEOP_FIELDSTORE_DEFORM, EEOP_FIELDSTORE_FORM, EEOP_FUNCEXPR, EEOP_FUNCEXPR_FUSAGE, EEOP_FUNCEXPR_STRICT, EEOP_FUNCEXPR_STRICT_1, EEOP_FUNCEXPR_STRICT_2, EEOP_FUNCEXPR_STRICT_FUSAGE, EEOP_GROUPING_FUNC, EEOP_HASHDATUM_FIRST, EEOP_HASHDATUM_FIRST_STRICT, EEOP_HASHDATUM_NEXT32, EEOP_HASHDATUM_NEXT32_STRICT, EEOP_HASHDATUM_SET_INITVAL, EEOP_HASHED_SCALARARRAYOP, EEOP_INNER_FETCHSOME, EEOP_INNER_SYSVAR, EEOP_INNER_VAR, EEOP_IOCOERCE, EEOP_IOCOERCE_SAFE, EEOP_IS_JSON, EEOP_JSONEXPR_COERCION, EEOP_JSONEXPR_COERCION_FINISH, EEOP_JSONEXPR_PATH, EEOP_JSON_CONSTRUCTOR, EEOP_JUMP, EEOP_JUMP_IF_NOT_NULL, EEOP_JUMP_IF_NOT_TRUE, EEOP_JUMP_IF_NULL, EEOP_LAST, EEOP_MAKE_READONLY, EEOP_MERGE_SUPPORT_FUNC, EEOP_MINMAX, EEOP_NEW_FETCHSOME, EEOP_NEW_SYSVAR, EEOP_NEW_VAR, EEOP_NEXTVALUEEXPR, EEOP_NOT_DISTINCT, EEOP_NULLIF, EEOP_NULLTEST_ISNOTNULL, EEOP_NULLTEST_ISNULL, EEOP_NULLTEST_ROWISNOTNULL, EEOP_NULLTEST_ROWISNULL, EEOP_OLD_FETCHSOME, EEOP_OLD_SYSVAR, EEOP_OLD_VAR, EEOP_OUTER_FETCHSOME, EEOP_OUTER_SYSVAR, EEOP_OUTER_VAR, EEOP_PARAM_CALLBACK, EEOP_PARAM_EXEC, EEOP_PARAM_EXTERN, EEOP_PARAM_SET, EEOP_QUAL, EEOP_RETURNINGEXPR, EEOP_ROW, EEOP_ROWCOMPARE_FINAL, EEOP_ROWCOMPARE_STEP, EEOP_SBSREF_ASSIGN, EEOP_SBSREF_FETCH, EEOP_SBSREF_OLD, EEOP_SBSREF_SUBSCRIPTS, EEOP_SCALARARRAYOP, EEOP_SCAN_FETCHSOME, EEOP_SCAN_SYSVAR, EEOP_SCAN_VAR, EEOP_SQLVALUEFUNCTION, EEOP_SUBPLAN, EEOP_WHOLEROW, EEOP_WINDOW_FUNC, EEOP_XMLEXPR, EEO_FLAG_INTERPRETER_INITIALIZED, ExprEvalStep } from '../../include/executor/execExpr.ts';
import { ExecQual, exec_rt_fetch } from '../../include/executor/executor.inline.ts';
import { AggStatePerGroupData } from '../../include/executor/nodeAgg.ts';
import { ExecClearTuple, ExecCopySlot, slot_getallattrs, slot_getattr, slot_getsomeattrs, slot_getsysattr } from '../../include/executor/tuptable.inline.ts';
import { FmgrInfo, FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { saophash_hash } from '../../include/lib/generated_types.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { EEO_FLAG_NEW_IS_NULL, EEO_FLAG_OLD_IS_NULL } from '../../include/nodes/execnodes.ts';
import { CMD_DELETE, CMD_INSERT, CMD_NOTHING, CMD_UPDATE, T_ErrorSaveContext } from '../../include/nodes/nodes.ts';
import { ParamExecData, ParamExternData } from '../../include/nodes/params.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { INNER_VAR, IS_DOCUMENT, IS_GREATEST, IS_LEAST, IS_XMLCONCAT, IS_XMLELEMENT, IS_XMLFOREST, IS_XMLPARSE, IS_XMLPI, IS_XMLROOT, IS_XMLSERIALIZE, JSCTOR_JSON_ARRAY, JSCTOR_JSON_OBJECT, JSCTOR_JSON_PARSE, JSCTOR_JSON_SCALAR, JSON_BEHAVIOR_ERROR, JSON_EXISTS_OP, JSON_QUERY_OP, JSON_VALUE_OP, JS_FORMAT_JSONB, JS_TYPE_ANY, JS_TYPE_ARRAY, JS_TYPE_OBJECT, JS_TYPE_SCALAR, OUTER_VAR, SVFOP_CURRENT_CATALOG, SVFOP_CURRENT_DATE, SVFOP_CURRENT_ROLE, SVFOP_CURRENT_SCHEMA, SVFOP_CURRENT_TIME, SVFOP_CURRENT_TIMESTAMP, SVFOP_CURRENT_TIMESTAMP_N, SVFOP_CURRENT_TIME_N, SVFOP_CURRENT_USER, SVFOP_LOCALTIME, SVFOP_LOCALTIMESTAMP, SVFOP_LOCALTIMESTAMP_N, SVFOP_LOCALTIME_N, SVFOP_SESSION_USER, SVFOP_USER, VAR_RETURNING_DEFAULT, VAR_RETURNING_NEW, VAR_RETURNING_OLD } from '../../include/nodes/primnodes.ts';
import { PgStat_FunctionCallUsage } from '../../include/pgstat.ts';
import { pg_nextpower2_64, pg_rotate_left32 } from '../../include/port/pg_bitutils.inline.ts';
import { NullableDatum } from '../../include/postgres.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ItemPointerSetInvalid } from '../../include/storage/itemptr.inline.ts';
import { ArrayType, MAXDIM } from '../../include/utils/array.ts';
import { DateADTGetDatum, TimeADTGetDatum, TimeTzADTPGetDatum } from '../../include/utils/date.inline.ts';
import { expanded_record_get_field, expanded_record_get_tupdesc } from '../../include/utils/expandedrecord.inline.ts';
import { jbvArray, jbvBinary, jbvBool, jbvDatetime, jbvNull, jbvNumeric, jbvObject, jbvString } from '../../include/utils/jsonb.ts';
import { DatumGetJsonbP, JsonbPGetDatum } from '../../include/utils/jsonb.inline.ts';
import { DatumGetJsonPathP } from '../../include/utils/jsonpath.inline.ts';
import { NumericGetDatum } from '../../include/utils/numeric.inline.ts';
import { MCXT_ALLOC_HUGE, MCXT_ALLOC_ZERO } from '../../include/utils/palloc.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { TimestampGetDatum, TimestampTzGetDatum } from '../../include/utils/timestamp.inline.ts';
import { TYPECACHE_TUPDESC } from '../../include/utils/typcache.ts';
import { DatumGetXmlP } from '../../include/utils/xml.inline.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, addrOf, alignDown, alignPtr, allocObjs, allocOf, arrAt, byteBox, compareAs, copyNumbers, elemAt, fieldRef, fillAs, firstOf, memOf, memcpy, newArray, numbers, offOf, ptrTo, readU32, samePtr, subArr, toInt16 } from '../../runtime/c.ts';
import { compileAfter, compileExpr } from '../../runtime/compile.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetInt32, DatumGetPointer, DatumGetUInt32, Int16GetDatum, Int32GetDatum, Int64GetDatum, SET_VARSIZE, UInt32GetDatum, VARATT_IS_EXTERNAL_EXPANDED, VARATT_IS_EXTERNAL_EXPANDED_RW, VARDATA, VARSIZE, VARSIZE_ANY, callInfo, fetch_att } from '../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { MemoryContextAllocExtended, palloc, pfree } from '../../runtime/memory.ts';
import { abort } from '../../runtime/process.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { CompareType } from '../../include/access/cmptype.ts';
import type { CompactAttribute, TupleDescData } from '../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { ExprEvalOp, ExprEvalRowtypeCache, JsonConstructorExprState } from '../../include/executor/execExpr.ts';
import type { AggStatePerTransData } from '../../include/executor/nodeAgg.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { AggState, ExprContext, ExprState, JsonExprState, MergeActionState, ModifyTableState, SubPlanState, WindowFuncExprState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { ErrorSaveContext } from '../../include/nodes/miscnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ParamListInfoData } from '../../include/nodes/params.ts';
import type { RangeTblEntry } from '../../include/nodes/parsenodes.ts';
import type { ForBothState, ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Expr, JsonBehavior, JsonConstructorExpr, JsonExpr, JsonIsPredicate, MinMaxOp, SQLValueFunction, ScalarArrayOpExpr, Var, XmlExpr } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { ExpandedRecordHeader } from '../../include/utils/expandedrecord.ts';
import type { Jsonb, JsonbValue } from '../../include/utils/jsonb.ts';
import type { JsonTypeCategory } from '../../include/utils/jsonfuncs.ts';
import type { JsonPath } from '../../include/utils/jsonpath.ts';
import type { TypeCacheEntry } from '../../include/utils/typcache.ts';

export const SH_MAX_SIZE = 4294967296;
export const SH_MAX_FILLFACTOR = 0.98;
export const SH_FILLFACTOR = 0.9;
export const SH_STATUS_EMPTY = 0;
export const SH_STATUS_IN_USE = 1;
export const SH_GROW_MIN_FILLFACTOR = 0.1;

/**
 * ScalarArrayOpExprHashEntry
 *     Hash table entry type used during EEOP_HASHED_SCALARARRAYOP
 */
export class ScalarArrayOpExprHashEntry extends Struct {
  key: Datum = 0;
  /** hash status */
  status: number = 0;
  /** hash value (cached) */
  hash: number = 0;
  $copy(s: any): void { this.key = s.key; this.status = s.status; this.hash = s.hash; }
  $clear(): void { this.key = 0; this.status = 0; this.hash = 0; }
  static at(p: ScalarArrayOpExprHashEntry, i: number): ScalarArrayOpExprHashEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["key", 0, "datum", 0], ["status", 8, "u32", 0], ["hash", 12, "u32", 0]];
}

/**
 * ScalarArrayOpExprHashTable
 *   Hash table for EEOP_HASHED_SCALARARRAYOP
 */
export class ScalarArrayOpExprHashTable extends Struct {
  /** underlying hash table */
  hashtab: saophash_hash = null;
  op: ExprEvalStep = null;
  /** function's lookup data */
  hash_finfo: FmgrInfo = new FmgrInfo();
  /** arguments etc */
  hash_fcinfo_data: FunctionCallInfoBaseData = new FunctionCallInfoBaseData();
  $copy(s: any): void { this.hashtab = s.hashtab; this.op = s.op; this.hash_finfo.$set(s.hash_finfo); this.hash_fcinfo_data.$set(s.hash_fcinfo_data); }
  $clear(): void { this.hashtab = null; this.op = null; this.hash_finfo.$zero(); this.hash_fcinfo_data.$zero(); }
  static at(p: ScalarArrayOpExprHashTable, i: number): ScalarArrayOpExprHashTable { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["hashtab", 0, "ptr", 0], ["op", 8, "ptr", 0], ["hash_finfo", 16, "obj", 0, () => FmgrInfo], ["hash_fcinfo_data", 64, "obj", 0, () => FunctionCallInfoBaseData]];
}

/** For error reports. */
const $c = 'execExprInterp.c';

export function saophash_compute_size(newsize: bigint): bigint {
  let size: bigint = 0n;
  size = newsize > 2n ? newsize : 2n;
  size = pg_nextpower2_64(size);
  if (BigInt.asUintN(64, 16n * size) >= 9223372036854775807n) {
    throw elog(21, 'simplehash.h', 332, 'saophash_compute_size')("hash table too large");
  }
  return size;
}

export function saophash_update_parameters(tb: saophash_hash, newsize: bigint): void {
  const size: bigint = saophash_compute_size(newsize);
  tb.size = size;
  tb.sizemask = Number(BigInt.asUintN(32, BigInt.asUintN(64, size - 1n)));
  if (tb.size === 4294967296n) {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_MAX_FILLFACTOR) >>> 0;
  } else {
    tb.grow_threshold = Math.trunc(Number(tb.size) * SH_FILLFACTOR) >>> 0;
  }
}

export function saophash_initial_bucket(tb: saophash_hash, hash: number): number {
  return (hash & tb.sizemask) >>> 0;
}

export function saophash_next(tb: saophash_hash, curelem: number, startelem: number): number {
  curelem = ((curelem + 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function saophash_prev(tb: saophash_hash, curelem: number, startelem: number): number {
  curelem = ((curelem - 1) >>> 0 & tb.sizemask) >>> 0;
  return curelem;
}

export function saophash_distance(tb: saophash_hash, optimal: number, bucket: number): number {
  if (optimal <= bucket) {
    return (bucket - optimal) >>> 0;
  } else {
    return Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt.asUintN(64, tb.size + BigInt(bucket)) - BigInt(optimal))));
  }
}

export function saophash_entry_hash(tb: saophash_hash, entry: ScalarArrayOpExprHashEntry): number {
  return entry.hash;
}

export function saophash_allocate(type: saophash_hash, size: number): any {
  return MemoryContextAllocExtended(type.ctx, size, MCXT_ALLOC_HUGE | MCXT_ALLOC_ZERO);
}

export function saophash_free(type: saophash_hash, pointer: any): void {
  pfree(pointer);
}

export function saophash_create(ctx: MemoryContextData, nelements: number, private_data: any): saophash_hash {
  let tb: saophash_hash = null;
  let size: bigint = 0n;
  tb = new saophash_hash();
  tb.ctx = ctx;
  tb.private_data = private_data;
  size = BigInt(Math.trunc(4294967296 < nelements / 0.9 ? 4294967296 : nelements / 0.9));
  size = saophash_compute_size(size);
  tb.data = allocObjs(ScalarArrayOpExprHashEntry, Number(size));
  saophash_update_parameters(tb, size);
  return tb;
}

export function saophash_grow(tb: saophash_hash, newsize: bigint): void {
  const oldsize: bigint = tb.size;
  const olddata: ScalarArrayOpExprHashEntry = tb.data;
  let newdata: ScalarArrayOpExprHashEntry = null;
  let i: number = 0;
  let startelem: number = 0;
  let copyelem: number = 0;
  newsize = saophash_compute_size(newsize);
  tb.data = allocObjs(ScalarArrayOpExprHashEntry, Number(newsize));
  saophash_update_parameters(tb, newsize);
  newdata = tb.data;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: ScalarArrayOpExprHashEntry = ScalarArrayOpExprHashEntry.at(olddata, i);
    let hash: number = 0;
    let optimal: number = 0;
    if (oldentry.status !== SH_STATUS_IN_USE) {
      startelem = i;
      break;
    }
    hash = saophash_entry_hash(tb, oldentry);
    optimal = saophash_initial_bucket(tb, hash);
    if (optimal === i) {
      startelem = i;
      break;
    }
  }
  copyelem = startelem;
  for (i = 0; BigInt(i) < oldsize; i++) {
    const oldentry: ScalarArrayOpExprHashEntry = ScalarArrayOpExprHashEntry.at(olddata, copyelem);
    if (oldentry.status === SH_STATUS_IN_USE) {
      let hash: number = 0;
      let startelem2: number = 0;
      let curelem: number = 0;
      let newentry: ScalarArrayOpExprHashEntry = null;
      hash = saophash_entry_hash(tb, oldentry);
      startelem2 = saophash_initial_bucket(tb, hash);
      curelem = startelem2;
      while (true) {
        newentry = ScalarArrayOpExprHashEntry.at(newdata, curelem);
        if (newentry.status === SH_STATUS_EMPTY) {
          break;
        }
        curelem = saophash_next(tb, curelem, startelem2);
      }
      newentry.$set(oldentry);
    }
    copyelem = (copyelem + 1) >>> 0;
    if (BigInt(copyelem) >= oldsize) {
      copyelem = 0;
    }
  }
  saophash_free(tb, olddata);
}

export function saophash_insert_hash_internal(tb: saophash_hash, key: Datum, hash: number, found: Arr<boolean>): ScalarArrayOpExprHashEntry {
  let startelem: number = 0;
  let curelem: number = 0;
  let data: ScalarArrayOpExprHashEntry = null;
  let insertdist: number = 0;
  restart$again: for (;;) {
    insertdist = 0;
    if (tb.members >= tb.grow_threshold) {
      if (tb.size === 4294967296n) {
        throw elog(21, 'simplehash.h', 635, 'saophash_insert_hash_internal')("hash table size exceeded");
      }
      saophash_grow(tb, BigInt.asUintN(64, tb.size * 2n));
    }
    data = tb.data;
    startelem = saophash_initial_bucket(tb, hash);
    curelem = startelem;
    while (true) {
      let curdist: number = 0;
      let curhash: number = 0;
      let curoptimal: number = 0;
      const entry: ScalarArrayOpExprHashEntry = ScalarArrayOpExprHashEntry.at(data, curelem);
      if (entry.status === SH_STATUS_EMPTY) {
        tb.members = (tb.members + 1) >>> 0;
        entry.key = key;
        entry.hash = hash;
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      if (hash === entry.hash && saop_hash_element_match(tb, entry.key, key)) {
        found[0] = true;
        return entry;
      }
      curhash = saophash_entry_hash(tb, entry);
      curoptimal = saophash_initial_bucket(tb, curhash);
      curdist = saophash_distance(tb, curoptimal, curelem);
      if (insertdist > curdist) {
        let lastentry: ScalarArrayOpExprHashEntry = entry;
        let emptyelem: number = curelem;
        let moveelem: number = 0;
        let emptydist: number = 0;
        while (true) {
          let emptyentry: ScalarArrayOpExprHashEntry = null;
          emptyelem = saophash_next(tb, emptyelem, startelem);
          emptyentry = ScalarArrayOpExprHashEntry.at(data, emptyelem);
          if (emptyentry.status === SH_STATUS_EMPTY) {
            lastentry = emptyentry;
            break;
          }
          if (++emptydist > 150 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
            tb.grow_threshold = 0;
            continue restart$again;
          }
        }
        moveelem = emptyelem;
        while (moveelem !== curelem) {
          let moveentry: ScalarArrayOpExprHashEntry = null;
          moveelem = saophash_prev(tb, moveelem, startelem);
          moveentry = ScalarArrayOpExprHashEntry.at(data, moveelem);
          lastentry.$set(moveentry);
          lastentry = moveentry;
        }
        tb.members = (tb.members + 1) >>> 0;
        entry.key = key;
        entry.hash = hash;
        entry.status = SH_STATUS_IN_USE;
        found[0] = false;
        return entry;
      }
      curelem = saophash_next(tb, curelem, startelem);
      insertdist = (insertdist + 1) >>> 0;
      if (insertdist > 25 && tb.members / Number(tb.size) >= SH_GROW_MIN_FILLFACTOR) {
        tb.grow_threshold = 0;
        continue restart$again;
      }
    }
    break;
  }
}

export function saophash_insert(tb: saophash_hash, key: Datum, found: Arr<boolean>): ScalarArrayOpExprHashEntry {
  const hash: number = saop_element_hash(tb, key);
  return saophash_insert_hash_internal(tb, key, hash, found);
}

export function saophash_lookup_hash_internal(tb: saophash_hash, key: Datum, hash: number): ScalarArrayOpExprHashEntry {
  const startelem: number = saophash_initial_bucket(tb, hash);
  let curelem: number = startelem;
  while (true) {
    const entry: ScalarArrayOpExprHashEntry = ScalarArrayOpExprHashEntry.at(tb.data, curelem);
    if (entry.status === SH_STATUS_EMPTY) {
      return null;
    }
    if (hash === entry.hash && saop_hash_element_match(tb, entry.key, key)) {
      return entry;
    }
    curelem = saophash_next(tb, curelem, startelem);
  }
}

export function saophash_lookup(tb: saophash_hash, key: Datum): ScalarArrayOpExprHashEntry {
  const hash: number = saop_element_hash(tb, key);
  return saophash_lookup_hash_internal(tb, key, hash);
}

// Use computed-goto-based opcode dispatch when computed gotos are available.
// But use a separate symbol so that it's easy to adjust locally in this file
// for development and testing.

// HAVE_COMPUTED_GOTO

// Macros for opcode dispatch.
//
// EEO_SWITCH - just hides the switch if not in use.
// EEO_CASE - labels the implementation of named expression step type.
// EEO_DISPATCH - jump to the implementation of the step type for 'op'.
// EEO_OPCODE - compute opcode required by used expression evaluation method.
// EEO_NEXT - increment 'op' and jump to correct next step type.
// EEO_JUMP - jump to the specified step number within the current expression.

// !EEO_USE_COMPUTED_GOTO

// EEO_USE_COMPUTED_GOTO

// support functions

// fast-path evaluation functions

// execution helper functions

// ScalarArrayOpExprHashEntry
//     Hash table entry type used during EEOP_HASHED_SCALARARRAYOP

// hash status

// hash value (cached)

// ScalarArrayOpExprHashTable
//   Hash table for EEOP_HASHED_SCALARARRAYOP

// underlying hash table

// function's lookup data

// arguments etc

// Define parameters for ScalarArrayOpExpr hash table code generation.

/** Prepare ExprState for interpreted execution. */
export function ExecReadyInterpretedExpr(state_: ExprState): void {
  // Ensure one-time interpreter setup has been done
  ExecInitInterpreter();
  // Simple validity checks on expression
  // Don't perform redundant initialization. This is unreachable in current
  // cases, but might be hit if there's additional expression evaluation
  // methods that rely on interpreted execution to work.
  if (state_.flags & EEO_FLAG_INTERPRETER_INITIALIZED) {
    return;
  }
  // First time through, check whether attribute matches Var.  Might not be
  // ok anymore, due to schema changes. We do that by setting up a callback
  // that does checking on the first call, which then sets the evalfunc
  // callback to the actual method of execution.
  state_.evalfunc = ExecInterpExprStillValid;
  // DIRECT_THREADED should not already be set
  // There shouldn't be any errors before the expression is fully
  // initialized, and even if so, it'd lead to the expression being
  // abandoned.  So we can set the flag now and save some code.
  state_.flags |= EEO_FLAG_INTERPRETER_INITIALIZED;
  // Select fast-path evalfuncs for very simple expressions.  "Starting up"
  // the full interpreter is a measurable overhead for these, and these
  // patterns occur often enough to be worth optimizing.
  if (state_.steps_len === 5) {
    const step0: ExprEvalOp = state_.steps.opcode >>> 0;
    const step1: ExprEvalOp = ExprEvalStep.at(state_.steps, 1).opcode >>> 0;
    const step2: ExprEvalOp = ExprEvalStep.at(state_.steps, 2).opcode >>> 0;
    const step3: ExprEvalOp = ExprEvalStep.at(state_.steps, 3).opcode >>> 0;
    if (step0 === EEOP_INNER_FETCHSOME && step1 === EEOP_HASHDATUM_SET_INITVAL && step2 === EEOP_INNER_VAR && step3 === EEOP_HASHDATUM_NEXT32) {
      state_.evalfunc_private = ExecJustHashInnerVarWithIV;
      return;
    }
  } else if (state_.steps_len === 4) {
    const step0: ExprEvalOp = state_.steps.opcode >>> 0;
    const step1: ExprEvalOp = ExprEvalStep.at(state_.steps, 1).opcode >>> 0;
    const step2: ExprEvalOp = ExprEvalStep.at(state_.steps, 2).opcode >>> 0;
    if (step0 === EEOP_OUTER_FETCHSOME && step1 === EEOP_OUTER_VAR && step2 === EEOP_HASHDATUM_FIRST) {
      state_.evalfunc_private = ExecJustHashOuterVar;
      return;
    } else if (step0 === EEOP_INNER_FETCHSOME && step1 === EEOP_INNER_VAR && step2 === EEOP_HASHDATUM_FIRST) {
      state_.evalfunc_private = ExecJustHashInnerVar;
      return;
    } else if (step0 === EEOP_OUTER_FETCHSOME && step1 === EEOP_OUTER_VAR && step2 === EEOP_HASHDATUM_FIRST_STRICT) {
      state_.evalfunc_private = ExecJustHashOuterVarStrict;
      return;
    }
  } else if (state_.steps_len === 3) {
    const step0: ExprEvalOp = state_.steps.opcode >>> 0;
    const step1: ExprEvalOp = ExprEvalStep.at(state_.steps, 1).opcode >>> 0;
    if (step0 === EEOP_INNER_FETCHSOME && step1 === EEOP_INNER_VAR) {
      state_.evalfunc_private = ExecJustInnerVar;
      return;
    } else if (step0 === EEOP_OUTER_FETCHSOME && step1 === EEOP_OUTER_VAR) {
      state_.evalfunc_private = ExecJustOuterVar;
      return;
    } else if (step0 === EEOP_SCAN_FETCHSOME && step1 === EEOP_SCAN_VAR) {
      state_.evalfunc_private = ExecJustScanVar;
      return;
    } else if (step0 === EEOP_INNER_FETCHSOME && step1 === EEOP_ASSIGN_INNER_VAR) {
      state_.evalfunc_private = ExecJustAssignInnerVar;
      return;
    } else if (step0 === EEOP_OUTER_FETCHSOME && step1 === EEOP_ASSIGN_OUTER_VAR) {
      state_.evalfunc_private = ExecJustAssignOuterVar;
      return;
    } else if (step0 === EEOP_SCAN_FETCHSOME && step1 === EEOP_ASSIGN_SCAN_VAR) {
      state_.evalfunc_private = ExecJustAssignScanVar;
      return;
    } else if (step0 === EEOP_CASE_TESTVAL && (step1 === EEOP_FUNCEXPR_STRICT || step1 === EEOP_FUNCEXPR_STRICT_1 || step1 === EEOP_FUNCEXPR_STRICT_2)) {
      state_.evalfunc_private = ExecJustApplyFuncToCase;
      return;
    } else if (step0 === EEOP_INNER_VAR && step1 === EEOP_HASHDATUM_FIRST) {
      state_.evalfunc_private = ExecJustHashInnerVarVirt;
      return;
    } else if (step0 === EEOP_OUTER_VAR && step1 === EEOP_HASHDATUM_FIRST) {
      state_.evalfunc_private = ExecJustHashOuterVarVirt;
      return;
    }
  } else if (state_.steps_len === 2) {
    const step0: ExprEvalOp = state_.steps.opcode >>> 0;
    if (step0 === EEOP_CONST) {
      state_.evalfunc_private = ExecJustConst;
      return;
    } else if (step0 === EEOP_INNER_VAR) {
      state_.evalfunc_private = ExecJustInnerVarVirt;
      return;
    } else if (step0 === EEOP_OUTER_VAR) {
      state_.evalfunc_private = ExecJustOuterVarVirt;
      return;
    } else if (step0 === EEOP_SCAN_VAR) {
      state_.evalfunc_private = ExecJustScanVarVirt;
      return;
    } else if (step0 === EEOP_ASSIGN_INNER_VAR) {
      state_.evalfunc_private = ExecJustAssignInnerVarVirt;
      return;
    } else if (step0 === EEOP_ASSIGN_OUTER_VAR) {
      state_.evalfunc_private = ExecJustAssignOuterVarVirt;
      return;
    } else if (step0 === EEOP_ASSIGN_SCAN_VAR) {
      state_.evalfunc_private = ExecJustAssignScanVarVirt;
      return;
    }
  }
  // EEO_USE_COMPUTED_GOTO
  state_.evalfunc_private = ExecInterpExpr;
}

/**
 * Evaluate expression identified by "state" in the execution context
 * given by "econtext".  *isnull is set to the is-null flag for the result,
 * and the Datum value is the function result.
 *
 * As a special case, return the dispatch table's address if state is NULL.
 * This is used by ExecInitInterpreter to set up the dispatch_table global.
 * (Only applies when EEO_USE_COMPUTED_GOTO is defined.)
 */
export function ExecInterpExpr(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  if (++state_.runs === compileAfter) {
    const compiled = compileExpr(state_);
    if (compiled !== null) {
      state_.evalfunc_private = compiled;
      state_.evalfunc = compiled;
      return compiled(state_, econtext, isnull);
    }
  }
  let op: ExprEvalStep = null;
  let resultslot: TupleTableSlot = null;
  let innerslot: TupleTableSlot = null;
  let outerslot: TupleTableSlot = null;
  let scanslot: TupleTableSlot = null;
  let oldslot: TupleTableSlot = null;
  let newslot: TupleTableSlot = null;
  let fcinfo: FunctionCallInfoBaseData = null;
  let args: NullableDatum = null;
  let nargs: number = 0;
  let d: Datum = 0;
  // This array has to be in the same order as enum ExprEvalOp.
  // EEO_USE_COMPUTED_GOTO
  // setup state
  op = state_.steps;
  resultslot = state_.resultslot;
  innerslot = econtext.ecxt_innertuple;
  outerslot = econtext.ecxt_outertuple;
  scanslot = econtext.ecxt_scantuple;
  oldslot = econtext.ecxt_oldtuple;
  newslot = econtext.ecxt_newtuple;
  starteval$again: for (;;) {
    out_error: {
      switch (op.opcode >>> 0) {
        case EEOP_DONE_RETURN:
          {
            isnull[0] = state_.resnull;
            return state_.resvalue;
          }
        case EEOP_DONE_NO_RETURN:
          {
            return 0;
          }
        case EEOP_INNER_FETCHSOME:
          {
            CheckOpSlotCompatibility(op, innerslot);
            slot_getsomeattrs(innerslot, op.d.fetch.last_var);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_OUTER_FETCHSOME:
          {
            CheckOpSlotCompatibility(op, outerslot);
            slot_getsomeattrs(outerslot, op.d.fetch.last_var);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_SCAN_FETCHSOME:
          {
            CheckOpSlotCompatibility(op, scanslot);
            slot_getsomeattrs(scanslot, op.d.fetch.last_var);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_OLD_FETCHSOME:
          {
            CheckOpSlotCompatibility(op, oldslot);
            slot_getsomeattrs(oldslot, op.d.fetch.last_var);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_NEW_FETCHSOME:
          {
            CheckOpSlotCompatibility(op, newslot);
            slot_getsomeattrs(newslot, op.d.fetch.last_var);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_INNER_VAR:
          {
            const attnum: number = op.d.var.attnum;
            // Since we already extracted all referenced columns from the
            // tuple with a FETCHSOME step, we can just grab the value
            // directly out of the slot's decomposed-data arrays.  But let's
            // have an Assert to check that that did happen.
            op.resvalue[0] = innerslot.tts_values[attnum];
            op.resnull[0] = innerslot.tts_isnull[attnum];
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_OUTER_VAR:
          {
            const attnum: number = op.d.var.attnum;
            // See EEOP_INNER_VAR comments
            op.resvalue[0] = outerslot.tts_values[attnum];
            op.resnull[0] = outerslot.tts_isnull[attnum];
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_SCAN_VAR:
          {
            const attnum: number = op.d.var.attnum;
            // See EEOP_INNER_VAR comments
            op.resvalue[0] = scanslot.tts_values[attnum];
            op.resnull[0] = scanslot.tts_isnull[attnum];
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_OLD_VAR:
          {
            const attnum: number = op.d.var.attnum;
            // See EEOP_INNER_VAR comments
            op.resvalue[0] = oldslot.tts_values[attnum];
            op.resnull[0] = oldslot.tts_isnull[attnum];
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_NEW_VAR:
          {
            const attnum: number = op.d.var.attnum;
            // See EEOP_INNER_VAR comments
            op.resvalue[0] = newslot.tts_values[attnum];
            op.resnull[0] = newslot.tts_isnull[attnum];
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_INNER_SYSVAR:
          {
            ExecEvalSysVar(state_, op, econtext, innerslot);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_OUTER_SYSVAR:
          {
            ExecEvalSysVar(state_, op, econtext, outerslot);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_SCAN_SYSVAR:
          {
            ExecEvalSysVar(state_, op, econtext, scanslot);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_OLD_SYSVAR:
          {
            ExecEvalSysVar(state_, op, econtext, oldslot);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_NEW_SYSVAR:
          {
            ExecEvalSysVar(state_, op, econtext, newslot);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_WHOLEROW:
          {
            // too complex for an inline implementation
            ExecEvalWholeRowVar(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_ASSIGN_INNER_VAR:
          {
            const resultnum: number = op.d.assign_var.resultnum;
            const attnum: number = op.d.assign_var.attnum;
            // We do not need CheckVarSlotCompatibility here; that was taken
            // care of at compilation time.  But see EEOP_INNER_VAR comments.
            resultslot.tts_values[resultnum] = innerslot.tts_values[attnum];
            resultslot.tts_isnull[resultnum] = innerslot.tts_isnull[attnum];
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_ASSIGN_OUTER_VAR:
          {
            const resultnum: number = op.d.assign_var.resultnum;
            const attnum: number = op.d.assign_var.attnum;
            // We do not need CheckVarSlotCompatibility here; that was taken
            // care of at compilation time.  But see EEOP_INNER_VAR comments.
            resultslot.tts_values[resultnum] = outerslot.tts_values[attnum];
            resultslot.tts_isnull[resultnum] = outerslot.tts_isnull[attnum];
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_ASSIGN_SCAN_VAR:
          {
            const resultnum: number = op.d.assign_var.resultnum;
            const attnum: number = op.d.assign_var.attnum;
            // We do not need CheckVarSlotCompatibility here; that was taken
            // care of at compilation time.  But see EEOP_INNER_VAR comments.
            resultslot.tts_values[resultnum] = scanslot.tts_values[attnum];
            resultslot.tts_isnull[resultnum] = scanslot.tts_isnull[attnum];
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_ASSIGN_OLD_VAR:
          {
            const resultnum: number = op.d.assign_var.resultnum;
            const attnum: number = op.d.assign_var.attnum;
            // We do not need CheckVarSlotCompatibility here; that was taken
            // care of at compilation time.  But see EEOP_INNER_VAR comments.
            resultslot.tts_values[resultnum] = oldslot.tts_values[attnum];
            resultslot.tts_isnull[resultnum] = oldslot.tts_isnull[attnum];
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_ASSIGN_NEW_VAR:
          {
            const resultnum: number = op.d.assign_var.resultnum;
            const attnum: number = op.d.assign_var.attnum;
            // We do not need CheckVarSlotCompatibility here; that was taken
            // care of at compilation time.  But see EEOP_INNER_VAR comments.
            resultslot.tts_values[resultnum] = newslot.tts_values[attnum];
            resultslot.tts_isnull[resultnum] = newslot.tts_isnull[attnum];
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_ASSIGN_TMP:
          {
            const resultnum: number = op.d.assign_tmp.resultnum;
            resultslot.tts_values[resultnum] = state_.resvalue;
            resultslot.tts_isnull[resultnum] = state_.resnull;
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_ASSIGN_TMP_MAKE_RO:
          {
            const resultnum: number = op.d.assign_tmp.resultnum;
            resultslot.tts_isnull[resultnum] = state_.resnull;
            if (!resultslot.tts_isnull[resultnum]) {
              resultslot.tts_values[resultnum] = MakeExpandedObjectReadOnlyInternal(state_.resvalue);
            } else {
              resultslot.tts_values[resultnum] = state_.resvalue;
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_CONST:
          {
            op.resnull[0] = op.d.constval.isnull;
            op.resvalue[0] = op.d.constval.value;
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // Function-call implementations. Arguments have previously been
        // evaluated directly into fcinfo->args.
        //
        // As both STRICT checks and function-usage are noticeable performance
        // wise, and function calls are a very hot-path (they also back
        // operators!), it's worth having so many separate opcodes.
        //
        // Note: the reason for using a temporary variable "d", here and in
        // other places, is that some compilers think "*op->resvalue = f();"
        // requires them to evaluate op->resvalue into a register before
        // calling f(), just in case f() is able to modify op->resvalue
        // somehow.  The extra line of code can save a useless register spill
        // and reload across the function call.
        case EEOP_FUNCEXPR:
          {
            const fcinfo: FunctionCallInfoBaseData = op.d.func.fcinfo_data;
            let d: Datum = 0;
            fcinfo.isnull = false;
            d = op.d.func.fn_addr(fcinfo);
            op.resvalue[0] = d;
            op.resnull[0] = fcinfo.isnull;
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // strict function call with more than two arguments
        case EEOP_FUNCEXPR_STRICT:
          {
            strictfail: {
              fcinfo = op.d.func.fcinfo_data;
              args = firstOf(fcinfo.args);
              nargs = op.d.func.nargs;
              // strict function, so check for NULL args
              for (let argno: number = 0; argno < nargs; argno++) {
                if (NullableDatum.at(args, argno).isnull) {
                  op.resnull[0] = true;
                  break strictfail;
                }
              }
              fcinfo.isnull = false;
              d = op.d.func.fn_addr(fcinfo);
              op.resvalue[0] = d;
              op.resnull[0] = fcinfo.isnull;
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // strict function call with one argument
        case EEOP_FUNCEXPR_STRICT_1:
          {
            const fcinfo: FunctionCallInfoBaseData = op.d.func.fcinfo_data;
            const args: NullableDatum = firstOf(fcinfo.args);
            // strict function, so check for NULL args
            if (args.isnull) {
              op.resnull[0] = true;
            } else {
              let d: Datum = 0;
              fcinfo.isnull = false;
              d = op.d.func.fn_addr(fcinfo);
              op.resvalue[0] = d;
              op.resnull[0] = fcinfo.isnull;
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // strict function call with two arguments
        case EEOP_FUNCEXPR_STRICT_2:
          {
            const fcinfo: FunctionCallInfoBaseData = op.d.func.fcinfo_data;
            const args: NullableDatum = firstOf(fcinfo.args);
            // strict function, so check for NULL args
            if (args.isnull || NullableDatum.at(args, 1).isnull) {
              op.resnull[0] = true;
            } else {
              let d: Datum = 0;
              fcinfo.isnull = false;
              d = op.d.func.fn_addr(fcinfo);
              op.resvalue[0] = d;
              op.resnull[0] = fcinfo.isnull;
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_FUNCEXPR_FUSAGE:
          {
            // not common enough to inline
            ExecEvalFuncExprFusage(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_FUNCEXPR_STRICT_FUSAGE:
          {
            // not common enough to inline
            ExecEvalFuncExprStrictFusage(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // If any of its clauses is FALSE, an AND's result is FALSE regardless
        // of the states of the rest of the clauses, so we can stop evaluating
        // and return FALSE immediately.  If none are FALSE and one or more is
        // NULL, we return NULL; otherwise we return TRUE.  This makes sense
        // when you interpret NULL as "don't know": perhaps one of the "don't
        // knows" would have been FALSE if we'd known its value.  Only when
        // all the inputs are known to be TRUE can we state confidently that
        // the AND's result is TRUE.
        case EEOP_BOOL_AND_STEP_FIRST:
          {
            op.d.boolexpr.anynull[0] = false;
            // EEOP_BOOL_AND_STEP_FIRST resets anynull, otherwise it's the
            // same as EEOP_BOOL_AND_STEP - so fall through to that.
            // FALL THROUGH
          }
        case EEOP_BOOL_AND_STEP:
          {
            if (op.resnull[0]) {
              op.d.boolexpr.anynull[0] = true;
            } else if (!DatumGetBool(op.resvalue[0])) {
              // result is already set to FALSE, need not change it
              // bail out early
              op = ExprEvalStep.at(state_.steps, op.d.boolexpr.jumpdone);
              continue starteval$again;
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_BOOL_AND_STEP_LAST:
          {
            if (op.resnull[0]) {
              // result is already set to NULL, need not change it
            } else if (!DatumGetBool(op.resvalue[0])) {
              // result is already set to FALSE, need not change it
              // No point jumping early to jumpdone - would be same target
              // (as this is the last argument to the AND expression),
              // except more expensive.
            } else if (op.d.boolexpr.anynull[0]) {
              op.resvalue[0] = 0;
              op.resnull[0] = true;
            }
            // result is already set to TRUE, need not change it
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // If any of its clauses is TRUE, an OR's result is TRUE regardless of
        // the states of the rest of the clauses, so we can stop evaluating
        // and return TRUE immediately.  If none are TRUE and one or more is
        // NULL, we return NULL; otherwise we return FALSE.  This makes sense
        // when you interpret NULL as "don't know": perhaps one of the "don't
        // knows" would have been TRUE if we'd known its value.  Only when all
        // the inputs are known to be FALSE can we state confidently that the
        // OR's result is FALSE.
        case EEOP_BOOL_OR_STEP_FIRST:
          {
            op.d.boolexpr.anynull[0] = false;
            // EEOP_BOOL_OR_STEP_FIRST resets anynull, otherwise it's the same
            // as EEOP_BOOL_OR_STEP - so fall through to that.
            // FALL THROUGH
          }
        case EEOP_BOOL_OR_STEP:
          {
            if (op.resnull[0]) {
              op.d.boolexpr.anynull[0] = true;
            } else if (DatumGetBool(op.resvalue[0])) {
              // result is already set to TRUE, need not change it
              // bail out early
              op = ExprEvalStep.at(state_.steps, op.d.boolexpr.jumpdone);
              continue starteval$again;
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_BOOL_OR_STEP_LAST:
          {
            if (op.resnull[0]) {
              // result is already set to NULL, need not change it
            } else if (DatumGetBool(op.resvalue[0])) {
              // result is already set to TRUE, need not change it
              // No point jumping to jumpdone - would be same target (as
              // this is the last argument to the AND expression), except
              // more expensive.
            } else if (op.d.boolexpr.anynull[0]) {
              op.resvalue[0] = 0;
              op.resnull[0] = true;
            }
            // result is already set to FALSE, need not change it
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_BOOL_NOT_STEP:
          {
            // Evaluation of 'not' is simple... if expr is false, then return
            // 'true' and vice versa.  It's safe to do this even on a
            // nominally null value, so we ignore resnull; that means that
            // NULL in produces NULL out, which is what we want.
            op.resvalue[0] = BoolGetDatum(!DatumGetBool(op.resvalue[0]));
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_QUAL:
          {
            // simplified version of BOOL_AND_STEP for use by ExecQual()
            // If argument (also result) is false or null ...
            if (op.resnull[0] || !DatumGetBool(op.resvalue[0])) {
              // ... bail out early, returning FALSE
              op.resnull[0] = false;
              op.resvalue[0] = BoolGetDatum(false);
              op = ExprEvalStep.at(state_.steps, op.d.qualexpr.jumpdone);
              continue starteval$again;
            }
            // Otherwise, leave the TRUE value in place, in case this is the
            // last qual.  Then, TRUE is the correct answer.
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_JUMP:
          {
            // Unconditionally jump to target step
            op = ExprEvalStep.at(state_.steps, op.d.jump.jumpdone);
            continue starteval$again;
          }
        case EEOP_JUMP_IF_NULL:
          {
            // Transfer control if current result is null
            if (op.resnull[0]) {
              op = ExprEvalStep.at(state_.steps, op.d.jump.jumpdone);
              continue starteval$again;
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_JUMP_IF_NOT_NULL:
          {
            // Transfer control if current result is non-null
            if (!op.resnull[0]) {
              op = ExprEvalStep.at(state_.steps, op.d.jump.jumpdone);
              continue starteval$again;
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_JUMP_IF_NOT_TRUE:
          {
            // Transfer control if current result is null or false
            if (op.resnull[0] || !DatumGetBool(op.resvalue[0])) {
              op = ExprEvalStep.at(state_.steps, op.d.jump.jumpdone);
              continue starteval$again;
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_NULLTEST_ISNULL:
          {
            op.resvalue[0] = BoolGetDatum(op.resnull[0]);
            op.resnull[0] = false;
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_NULLTEST_ISNOTNULL:
          {
            op.resvalue[0] = BoolGetDatum(!op.resnull[0]);
            op.resnull[0] = false;
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_NULLTEST_ROWISNULL:
          {
            // out of line implementation: too large
            ExecEvalRowNull(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_NULLTEST_ROWISNOTNULL:
          {
            // out of line implementation: too large
            ExecEvalRowNotNull(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // BooleanTest implementations for all booltesttypes
        case EEOP_BOOLTEST_IS_TRUE:
          {
            if (op.resnull[0]) {
              op.resvalue[0] = BoolGetDatum(false);
              op.resnull[0] = false;
            }
            // else, input value is the correct output as well
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_BOOLTEST_IS_NOT_TRUE:
          {
            if (op.resnull[0]) {
              op.resvalue[0] = BoolGetDatum(true);
              op.resnull[0] = false;
            } else {
              op.resvalue[0] = BoolGetDatum(!DatumGetBool(op.resvalue[0]));
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_BOOLTEST_IS_FALSE:
          {
            if (op.resnull[0]) {
              op.resvalue[0] = BoolGetDatum(false);
              op.resnull[0] = false;
            } else {
              op.resvalue[0] = BoolGetDatum(!DatumGetBool(op.resvalue[0]));
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_BOOLTEST_IS_NOT_FALSE:
          {
            if (op.resnull[0]) {
              op.resvalue[0] = BoolGetDatum(true);
              op.resnull[0] = false;
            }
            // else, input value is the correct output as well
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_PARAM_EXEC:
          {
            // out of line implementation: too large
            ExecEvalParamExec(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_PARAM_EXTERN:
          {
            // out of line implementation: too large
            ExecEvalParamExtern(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_PARAM_CALLBACK:
          {
            // allow an extension module to supply a PARAM_EXTERN value
            op.d.cparam.paramfunc(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_PARAM_SET:
          {
            // out of line, unlikely to matter performance-wise
            ExecEvalParamSet(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_CASE_TESTVAL:
          {
            op.resvalue[0] = op.d.casetest.value[0];
            op.resnull[0] = op.d.casetest.isnull[0];
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_CASE_TESTVAL_EXT:
          {
            op.resvalue[0] = econtext.caseValue_datum;
            op.resnull[0] = econtext.caseValue_isNull;
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_MAKE_READONLY:
          {
            // Force a varlena value that might be read multiple times to R/O
            if (!op.d.make_readonly.isnull[0]) {
              op.resvalue[0] = MakeExpandedObjectReadOnlyInternal(op.d.make_readonly.value[0]);
            }
            op.resnull[0] = op.d.make_readonly.isnull[0];
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_IOCOERCE:
          {
            // Evaluate a CoerceViaIO node.  This can be quite a hot path, so
            // inline as much work as possible.  The source value is in our
            // result variable.
            //
            // Also look at ExecEvalCoerceViaIOSafe() if you change anything
            // here.
            let str: Ptr = null;
            // call output function (similar to OutputFunctionCall)
            if (op.resnull[0]) {
              // output functions are not called on nulls
              str = null;
            } else {
              let fcinfo_out: FunctionCallInfoBaseData = null;
              fcinfo_out = op.d.iocoerce.fcinfo_data_out;
              fcinfo_out.args[0].value = op.resvalue[0];
              fcinfo_out.args[0].isnull = false;
              fcinfo_out.isnull = false;
              str = DatumGetCString(fcinfo_out.flinfo.fn_addr(fcinfo_out));
              // OutputFunctionCall assumes result isn't null
            }
            // call input function (similar to InputFunctionCall)
            if (!op.d.iocoerce.finfo_in.fn_strict || str !== null) {
              let fcinfo_in: FunctionCallInfoBaseData = null;
              let d: Datum = 0;
              fcinfo_in = op.d.iocoerce.fcinfo_data_in;
              fcinfo_in.args[0].value = str ?? 0;
              fcinfo_in.args[0].isnull = op.resnull[0];
              // second and third arguments are already set up
              fcinfo_in.isnull = false;
              d = fcinfo_in.flinfo.fn_addr(fcinfo_in);
              op.resvalue[0] = d;
              // Should get null result if and only if str is NULL
              if (str === null) {
              } else {
              }
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_IOCOERCE_SAFE:
          {
            ExecEvalCoerceViaIOSafe(state_, op);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_DISTINCT:
          {
            // IS DISTINCT FROM must evaluate arguments (already done into
            // fcinfo->args) to determine whether they are NULL; if either is
            // NULL then the result is determined.  If neither is NULL, then
            // proceed to evaluate the comparison function, which is just the
            // type's standard equality operator.  We need not care whether
            // that function is strict.  Because the handling of nulls is
            // different, we can't just reuse EEOP_FUNCEXPR.
            const fcinfo: FunctionCallInfoBaseData = op.d.func.fcinfo_data;
            // check function arguments for NULLness
            if (fcinfo.args[0].isnull && fcinfo.args[1].isnull) {
              // Both NULL? Then is not distinct...
              op.resvalue[0] = BoolGetDatum(false);
              op.resnull[0] = false;
            } else if (fcinfo.args[0].isnull || fcinfo.args[1].isnull) {
              // Only one is NULL? Then is distinct...
              op.resvalue[0] = BoolGetDatum(true);
              op.resnull[0] = false;
            } else {
              // Neither null, so apply the equality function
              let eqresult: Datum = 0;
              fcinfo.isnull = false;
              eqresult = op.d.func.fn_addr(fcinfo);
              // Must invert result of "="; safe to do even if null
              op.resvalue[0] = BoolGetDatum(!DatumGetBool(eqresult));
              op.resnull[0] = fcinfo.isnull;
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // see EEOP_DISTINCT for comments, this is just inverted
        case EEOP_NOT_DISTINCT:
          {
            const fcinfo: FunctionCallInfoBaseData = op.d.func.fcinfo_data;
            if (fcinfo.args[0].isnull && fcinfo.args[1].isnull) {
              op.resvalue[0] = BoolGetDatum(true);
              op.resnull[0] = false;
            } else if (fcinfo.args[0].isnull || fcinfo.args[1].isnull) {
              op.resvalue[0] = BoolGetDatum(false);
              op.resnull[0] = false;
            } else {
              let eqresult: Datum = 0;
              fcinfo.isnull = false;
              eqresult = op.d.func.fn_addr(fcinfo);
              op.resvalue[0] = eqresult;
              op.resnull[0] = fcinfo.isnull;
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_NULLIF:
          {
            // The arguments are already evaluated into fcinfo->args.
            const fcinfo: FunctionCallInfoBaseData = op.d.func.fcinfo_data;
            const save_arg0: Datum = fcinfo.args[0].value;
            // if either argument is NULL they can't be equal
            if (!fcinfo.args[0].isnull && !fcinfo.args[1].isnull) {
              let result: Datum = 0;
              // If first argument is of varlena type, it might be an
              // expanded datum.  We need to ensure that the value passed to
              // the comparison function is a read-only pointer.  However,
              // if we end by returning the first argument, that will be the
              // original read-write pointer if it was read-write.
              if (op.d.func.make_ro) {
                fcinfo.args[0].value = MakeExpandedObjectReadOnlyInternal(save_arg0);
              }
              fcinfo.isnull = false;
              result = op.d.func.fn_addr(fcinfo);
              // if the arguments are equal return null
              if (!fcinfo.isnull && DatumGetBool(result)) {
                op.resvalue[0] = 0;
                op.resnull[0] = true;
                op = ExprEvalStep.at(op, 1);
                continue starteval$again;
              }
            }
            // Arguments aren't equal, so return the first one
            op.resvalue[0] = save_arg0;
            op.resnull[0] = fcinfo.args[0].isnull;
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_SQLVALUEFUNCTION:
          {
            // Doesn't seem worthwhile to have an inline implementation
            // efficiency-wise.
            ExecEvalSQLValueFunction(state_, op);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_CURRENTOFEXPR:
          {
            // error invocation uses space, and shouldn't ever occur
            ExecEvalCurrentOfExpr(state_, op);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_NEXTVALUEEXPR:
          {
            // Doesn't seem worthwhile to have an inline implementation
            // efficiency-wise.
            ExecEvalNextValueExpr(state_, op);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_RETURNINGEXPR:
          {
            // The next op actually evaluates the expression.  If the OLD/NEW
            // row doesn't exist, skip that and return NULL.
            if (state_.flags & op.d.returningexpr.nullflag) {
              op.resvalue[0] = 0;
              op.resnull[0] = true;
              op = ExprEvalStep.at(state_.steps, op.d.returningexpr.jumpdone);
              continue starteval$again;
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_ARRAYEXPR:
          {
            // too complex for an inline implementation
            ExecEvalArrayExpr(state_, op);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_ARRAYCOERCE:
          {
            // too complex for an inline implementation
            ExecEvalArrayCoerce(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_ROW:
          {
            // too complex for an inline implementation
            ExecEvalRow(state_, op);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_ROWCOMPARE_STEP:
          {
            const fcinfo: FunctionCallInfoBaseData = op.d.rowcompare_step.fcinfo_data;
            let d: Datum = 0;
            // force NULL result if strict fn and NULL input
            if (op.d.rowcompare_step.finfo.fn_strict && (fcinfo.args[0].isnull || fcinfo.args[1].isnull)) {
              op.resnull[0] = true;
              op = ExprEvalStep.at(state_.steps, op.d.rowcompare_step.jumpnull);
              continue starteval$again;
            }
            // Apply comparison function
            fcinfo.isnull = false;
            d = op.d.rowcompare_step.fn_addr(fcinfo);
            op.resvalue[0] = d;
            // force NULL result if NULL function result
            if (fcinfo.isnull) {
              op.resnull[0] = true;
              op = ExprEvalStep.at(state_.steps, op.d.rowcompare_step.jumpnull);
              continue starteval$again;
            }
            op.resnull[0] = false;
            // If unequal, no need to compare remaining columns
            if (DatumGetInt32(op.resvalue[0]) !== 0) {
              op = ExprEvalStep.at(state_.steps, op.d.rowcompare_step.jumpdone);
              continue starteval$again;
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_ROWCOMPARE_FINAL:
          {
            const cmpresult: number = DatumGetInt32(op.resvalue[0]);
            const cmptype: CompareType = op.d.rowcompare_final.cmptype;
            op.resnull[0] = false;
            switch (cmptype) {
              // EQ and NE cases aren't allowed here
              case COMPARE_LT:
                op.resvalue[0] = BoolGetDatum(cmpresult < 0);
                break;
              case COMPARE_LE:
                op.resvalue[0] = BoolGetDatum(cmpresult <= 0);
                break;
              case COMPARE_GE:
                op.resvalue[0] = BoolGetDatum(cmpresult >= 0);
                break;
              case COMPARE_GT:
                op.resvalue[0] = BoolGetDatum(cmpresult > 0);
                break;
              default:
                break;
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_MINMAX:
          {
            // too complex for an inline implementation
            ExecEvalMinMax(state_, op);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_FIELDSELECT:
          {
            // too complex for an inline implementation
            ExecEvalFieldSelect(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_FIELDSTORE_DEFORM:
          {
            // too complex for an inline implementation
            ExecEvalFieldStoreDeForm(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_FIELDSTORE_FORM:
          {
            // too complex for an inline implementation
            ExecEvalFieldStoreForm(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_SBSREF_SUBSCRIPTS:
          {
            // Precheck SubscriptingRef subscript(s)
            if (op.d.sbsref_subscript.subscriptfunc(state_, op, econtext)) {
              op = ExprEvalStep.at(op, 1);
              continue starteval$again;
            } else {
              // Subscript is null, short-circuit SubscriptingRef to NULL
              op = ExprEvalStep.at(state_.steps, op.d.sbsref_subscript.jumpdone);
              continue starteval$again;
            }
          }
        case EEOP_SBSREF_OLD:
        case EEOP_SBSREF_ASSIGN:
        case EEOP_SBSREF_FETCH:
          {
            // Perform a SubscriptingRef fetch or assignment
            op.d.sbsref.subscriptfunc(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_CONVERT_ROWTYPE:
          {
            // too complex for an inline implementation
            ExecEvalConvertRowtype(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_SCALARARRAYOP:
          {
            // too complex for an inline implementation
            ExecEvalScalarArrayOp(state_, op);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_HASHED_SCALARARRAYOP:
          {
            // too complex for an inline implementation
            ExecEvalHashedScalarArrayOp(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_DOMAIN_TESTVAL:
          {
            op.resvalue[0] = op.d.casetest.value[0];
            op.resnull[0] = op.d.casetest.isnull[0];
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_DOMAIN_TESTVAL_EXT:
          {
            op.resvalue[0] = econtext.domainValue_datum;
            op.resnull[0] = econtext.domainValue_isNull;
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_DOMAIN_NOTNULL:
          {
            // too complex for an inline implementation
            ExecEvalConstraintNotNull(state_, op);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_DOMAIN_CHECK:
          {
            // too complex for an inline implementation
            ExecEvalConstraintCheck(state_, op);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_HASHDATUM_SET_INITVAL:
          {
            op.resvalue[0] = op.d.hashdatum_initvalue.init_value;
            op.resnull[0] = false;
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_HASHDATUM_FIRST:
          {
            const fcinfo: FunctionCallInfoBaseData = op.d.hashdatum.fcinfo_data;
            // Save the Datum on non-null inputs, otherwise store 0 so that
            // subsequent NEXT32 operations combine with an initialized value.
            if (!fcinfo.args[0].isnull) {
              op.resvalue[0] = op.d.hashdatum.fn_addr(fcinfo);
            } else {
              op.resvalue[0] = 0;
            }
            op.resnull[0] = false;
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_HASHDATUM_FIRST_STRICT:
          {
            const fcinfo: FunctionCallInfoBaseData = op.d.hashdatum.fcinfo_data;
            if (fcinfo.args[0].isnull) {
              // With strict we have the expression return NULL instead of
              // ignoring NULL input values.  We've nothing more to do after
              // finding a NULL.
              state_.resnull = true;
              state_.resvalue = 0;
              op = ExprEvalStep.at(state_.steps, op.d.hashdatum.jumpdone);
              continue starteval$again;
            }
            // execute the hash function and save the resulting value
            op.resvalue[0] = op.d.hashdatum.fn_addr(fcinfo);
            op.resnull[0] = false;
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_HASHDATUM_NEXT32:
          {
            const fcinfo: FunctionCallInfoBaseData = op.d.hashdatum.fcinfo_data;
            let existinghash: number = 0;
            existinghash = DatumGetUInt32(op.d.hashdatum.iresult.value);
            // combine successive hash values by rotating
            existinghash = pg_rotate_left32(existinghash, 1);
            // leave the hash value alone on NULL inputs
            if (!fcinfo.args[0].isnull) {
              let hashvalue: number = 0;
              // execute hash func and combine with previous hash value
              hashvalue = DatumGetUInt32(op.d.hashdatum.fn_addr(fcinfo));
              existinghash = (existinghash ^ hashvalue) >>> 0;
            }
            op.resvalue[0] = UInt32GetDatum(existinghash);
            op.resnull[0] = false;
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_HASHDATUM_NEXT32_STRICT:
          {
            const fcinfo: FunctionCallInfoBaseData = op.d.hashdatum.fcinfo_data;
            if (fcinfo.args[0].isnull) {
              // With strict we have the expression return NULL instead of
              // ignoring NULL input values.  We've nothing more to do after
              // finding a NULL.
              state_.resnull = true;
              state_.resvalue = 0;
              op = ExprEvalStep.at(state_.steps, op.d.hashdatum.jumpdone);
              continue starteval$again;
            } else {
              let existinghash: number = 0;
              let hashvalue: number = 0;
              existinghash = DatumGetUInt32(op.d.hashdatum.iresult.value);
              // combine successive hash values by rotating
              existinghash = pg_rotate_left32(existinghash, 1);
              // execute hash func and combine with previous hash value
              hashvalue = DatumGetUInt32(op.d.hashdatum.fn_addr(fcinfo));
              op.resvalue[0] = UInt32GetDatum((existinghash ^ hashvalue) >>> 0);
              op.resnull[0] = false;
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_XMLEXPR:
          {
            // too complex for an inline implementation
            ExecEvalXmlExpr(state_, op);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_JSON_CONSTRUCTOR:
          {
            // too complex for an inline implementation
            ExecEvalJsonConstructor(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_IS_JSON:
          {
            // too complex for an inline implementation
            ExecEvalJsonIsPredicate(state_, op);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_JSONEXPR_PATH:
          {
            // too complex for an inline implementation
            op = ExprEvalStep.at(state_.steps, ExecEvalJsonExprPath(state_, op, econtext));
            continue starteval$again;
          }
        case EEOP_JSONEXPR_COERCION:
          {
            // too complex for an inline implementation
            ExecEvalJsonCoercion(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_JSONEXPR_COERCION_FINISH:
          {
            // too complex for an inline implementation
            ExecEvalJsonCoercionFinish(state_, op);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_AGGREF:
          {
            // Returns a Datum whose value is the precomputed aggregate value
            // found in the given expression context.
            const aggno: number = op.d.aggref.aggno;
            op.resvalue[0] = econtext.ecxt_aggvalues[aggno];
            op.resnull[0] = econtext.ecxt_aggnulls[aggno];
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_GROUPING_FUNC:
          {
            // too complex/uncommon for an inline implementation
            ExecEvalGroupingFunc(state_, op);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_WINDOW_FUNC:
          {
            // Like Aggref, just return a precomputed value from the econtext.
            const wfunc: WindowFuncExprState = op.d.window_func.wfstate;
            op.resvalue[0] = econtext.ecxt_aggvalues[wfunc.wfuncno];
            op.resnull[0] = econtext.ecxt_aggnulls[wfunc.wfuncno];
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_MERGE_SUPPORT_FUNC:
          {
            // too complex/uncommon for an inline implementation
            ExecEvalMergeSupportFunc(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_SUBPLAN:
          {
            // too complex for an inline implementation
            ExecEvalSubPlan(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // evaluate a strict aggregate deserialization function
        case EEOP_AGG_STRICT_DESERIALIZE:
          {
            // Don't call a strict deserialization function with NULL input
            if (op.d.agg_deserialize.fcinfo_data.args[0].isnull) {
              op = ExprEvalStep.at(state_.steps, op.d.agg_deserialize.jumpnull);
              continue starteval$again;
            }
            // fallthrough
          }
        // evaluate aggregate deserialization function (non-strict portion)
        case EEOP_AGG_DESERIALIZE:
          {
            const fcinfo: FunctionCallInfoBaseData = op.d.agg_deserialize.fcinfo_data;
            const aggstate: AggState = state_.parent as any as AggState;
            let oldContext: MemoryContextData = null;
            // We run the deserialization functions in per-input-tuple memory
            // context.
            oldContext = MemoryContextSwitchTo(aggstate.tmpcontext.ecxt_per_tuple_memory);
            fcinfo.isnull = false;
            op.resvalue[0] = fcinfo.flinfo.fn_addr(fcinfo);
            op.resnull[0] = fcinfo.isnull;
            MemoryContextSwitchTo(oldContext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // Check that a strict aggregate transition / combination function's
        // input is not NULL.
        // when checking more than one argument
        case EEOP_AGG_STRICT_INPUT_CHECK_ARGS:
          {
            const args: NullableDatum = op.d.agg_strict_input_check.args;
            const nargs: number = op.d.agg_strict_input_check.nargs;
            for (let argno: number = 0; argno < nargs; argno++) {
              if (NullableDatum.at(args, argno).isnull) {
                op = ExprEvalStep.at(state_.steps, op.d.agg_strict_input_check.jumpnull);
                continue starteval$again;
              }
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // special case for just one argument
        case EEOP_AGG_STRICT_INPUT_CHECK_ARGS_1:
          {
            const args: NullableDatum = op.d.agg_strict_input_check.args;
            const nargs: number = op.d.agg_strict_input_check.nargs;
            if (args.isnull) {
              op = ExprEvalStep.at(state_.steps, op.d.agg_strict_input_check.jumpnull);
              continue starteval$again;
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_AGG_STRICT_INPUT_CHECK_NULLS:
          {
            const nulls: Arr<boolean> = op.d.agg_strict_input_check.nulls;
            const nargs: number = op.d.agg_strict_input_check.nargs;
            for (let argno: number = 0; argno < nargs; argno++) {
              if (nulls[argno]) {
                op = ExprEvalStep.at(state_.steps, op.d.agg_strict_input_check.jumpnull);
                continue starteval$again;
              }
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // Check for a NULL pointer to the per-group states.
        case EEOP_AGG_PLAIN_PERGROUP_NULLCHECK:
          {
            const aggstate: AggState = state_.parent as any as AggState;
            const pergroup_allaggs: AggStatePerGroupData = aggstate.all_pergroups[op.d.agg_plain_pergroup_nullcheck.setoff];
            if (pergroup_allaggs === null) {
              op = ExprEvalStep.at(state_.steps, op.d.agg_plain_pergroup_nullcheck.jumpnull);
              continue starteval$again;
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // Different types of aggregate transition functions are implemented
        // as different types of steps, to avoid incurring unnecessary
        // overhead.  There's a step type for each valid combination of having
        // a by value / by reference transition type, [not] needing to the
        // initialize the transition value for the first row in a group from
        // input, and [not] strict transition function.
        //
        // Could optimize further by splitting off by-reference for
        // fixed-length types, but currently that doesn't seem worth it.
        case EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYVAL:
          {
            const aggstate: AggState = state_.parent as any as AggState;
            const pertrans: AggStatePerTransData = op.d.agg_trans.pertrans;
            const pergroup: AggStatePerGroupData = AggStatePerGroupData.at(aggstate.all_pergroups[op.d.agg_trans.setoff], op.d.agg_trans.transno);
            if (pergroup.noTransValue) {
              // If transValue has not yet been initialized, do so now.
              ExecAggInitGroup(aggstate, pertrans, pergroup, op.d.agg_trans.aggcontext);
              // copied trans value from input, done this round
            } else if (!pergroup.transValueIsNull) {
              // invoke transition function, unless prevented by strictness
              ExecAggPlainTransByVal(aggstate, pertrans, pergroup, op.d.agg_trans.aggcontext, op.d.agg_trans.setno);
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // see comments above EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYVAL
        case EEOP_AGG_PLAIN_TRANS_STRICT_BYVAL:
          {
            const aggstate: AggState = state_.parent as any as AggState;
            const pertrans: AggStatePerTransData = op.d.agg_trans.pertrans;
            const pergroup: AggStatePerGroupData = AggStatePerGroupData.at(aggstate.all_pergroups[op.d.agg_trans.setoff], op.d.agg_trans.transno);
            if (!pergroup.transValueIsNull) {
              ExecAggPlainTransByVal(aggstate, pertrans, pergroup, op.d.agg_trans.aggcontext, op.d.agg_trans.setno);
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // see comments above EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYVAL
        case EEOP_AGG_PLAIN_TRANS_BYVAL:
          {
            const aggstate: AggState = state_.parent as any as AggState;
            const pertrans: AggStatePerTransData = op.d.agg_trans.pertrans;
            const pergroup: AggStatePerGroupData = AggStatePerGroupData.at(aggstate.all_pergroups[op.d.agg_trans.setoff], op.d.agg_trans.transno);
            ExecAggPlainTransByVal(aggstate, pertrans, pergroup, op.d.agg_trans.aggcontext, op.d.agg_trans.setno);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // see comments above EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYVAL
        case EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYREF:
          {
            const aggstate: AggState = state_.parent as any as AggState;
            const pertrans: AggStatePerTransData = op.d.agg_trans.pertrans;
            const pergroup: AggStatePerGroupData = AggStatePerGroupData.at(aggstate.all_pergroups[op.d.agg_trans.setoff], op.d.agg_trans.transno);
            if (pergroup.noTransValue) {
              ExecAggInitGroup(aggstate, pertrans, pergroup, op.d.agg_trans.aggcontext);
            } else if (!pergroup.transValueIsNull) {
              ExecAggPlainTransByRef(aggstate, pertrans, pergroup, op.d.agg_trans.aggcontext, op.d.agg_trans.setno);
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // see comments above EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYVAL
        case EEOP_AGG_PLAIN_TRANS_STRICT_BYREF:
          {
            const aggstate: AggState = state_.parent as any as AggState;
            const pertrans: AggStatePerTransData = op.d.agg_trans.pertrans;
            const pergroup: AggStatePerGroupData = AggStatePerGroupData.at(aggstate.all_pergroups[op.d.agg_trans.setoff], op.d.agg_trans.transno);
            if (!pergroup.transValueIsNull) {
              ExecAggPlainTransByRef(aggstate, pertrans, pergroup, op.d.agg_trans.aggcontext, op.d.agg_trans.setno);
            }
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // see comments above EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYVAL
        case EEOP_AGG_PLAIN_TRANS_BYREF:
          {
            const aggstate: AggState = state_.parent as any as AggState;
            const pertrans: AggStatePerTransData = op.d.agg_trans.pertrans;
            const pergroup: AggStatePerGroupData = AggStatePerGroupData.at(aggstate.all_pergroups[op.d.agg_trans.setoff], op.d.agg_trans.transno);
            ExecAggPlainTransByRef(aggstate, pertrans, pergroup, op.d.agg_trans.aggcontext, op.d.agg_trans.setno);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_AGG_PRESORTED_DISTINCT_SINGLE:
          {
            const pertrans: AggStatePerTransData = op.d.agg_presorted_distinctcheck.pertrans;
            const aggstate: AggState = state_.parent as any as AggState;
            if (ExecEvalPreOrderedDistinctSingle(aggstate, pertrans)) {
              op = ExprEvalStep.at(op, 1);
              continue starteval$again;
            } else {
              op = ExprEvalStep.at(state_.steps, op.d.agg_presorted_distinctcheck.jumpdistinct);
              continue starteval$again;
            }
          }
        case EEOP_AGG_PRESORTED_DISTINCT_MULTI:
          {
            const aggstate: AggState = state_.parent as any as AggState;
            const pertrans: AggStatePerTransData = op.d.agg_presorted_distinctcheck.pertrans;
            if (ExecEvalPreOrderedDistinctMulti(aggstate, pertrans)) {
              op = ExprEvalStep.at(op, 1);
              continue starteval$again;
            } else {
              op = ExprEvalStep.at(state_.steps, op.d.agg_presorted_distinctcheck.jumpdistinct);
              continue starteval$again;
            }
          }
        // process single-column ordered aggregate datum
        case EEOP_AGG_ORDERED_TRANS_DATUM:
          {
            // too complex for an inline implementation
            ExecEvalAggOrderedTransDatum(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        // process multi-column ordered aggregate tuple
        case EEOP_AGG_ORDERED_TRANS_TUPLE:
          {
            // too complex for an inline implementation
            ExecEvalAggOrderedTransTuple(state_, op, econtext);
            op = ExprEvalStep.at(op, 1);
            continue starteval$again;
          }
        case EEOP_LAST:
          {
            // unreachable
            break out_error;
          }
      }
    }
    break;
  }
  abort();
  return 0;
}

/**
 * Expression evaluation callback that performs extra checks before executing
 * the expression. Declared extern so other methods of execution can use it
 * too.
 */
export function ExecInterpExprStillValid(state_: ExprState, econtext: ExprContext, isNull: Arr<boolean>): Datum {
  // First time through, check whether attribute matches Var.  Might not be
  // ok anymore, due to schema changes.
  CheckExprStillValid(state_, econtext);
  // skip the check during further executions
  state_.evalfunc = state_.evalfunc_private;
  // and actually execute
  return state_.evalfunc(state_, econtext, isNull);
}

/**
 * Check that an expression is still valid in the face of potential schema
 * changes since the plan has been created.
 */
export function CheckExprStillValid(state_: ExprState, econtext: ExprContext): void {
  let innerslot: TupleTableSlot = null;
  let outerslot: TupleTableSlot = null;
  let scanslot: TupleTableSlot = null;
  let oldslot: TupleTableSlot = null;
  let newslot: TupleTableSlot = null;
  innerslot = econtext.ecxt_innertuple;
  outerslot = econtext.ecxt_outertuple;
  scanslot = econtext.ecxt_scantuple;
  oldslot = econtext.ecxt_oldtuple;
  newslot = econtext.ecxt_newtuple;
  for (let i: number = 0; i < state_.steps_len; i++) {
    const op: ExprEvalStep = ExprEvalStep.at(state_.steps, i);
    switch (ExecEvalStepOp(state_, op)) {
      case EEOP_INNER_VAR:
        {
          const attnum: number = op.d.var.attnum;
          CheckVarSlotCompatibility(innerslot, attnum + 1, op.d.var.vartype);
          break;
        }
      case EEOP_OUTER_VAR:
        {
          const attnum: number = op.d.var.attnum;
          CheckVarSlotCompatibility(outerslot, attnum + 1, op.d.var.vartype);
          break;
        }
      case EEOP_SCAN_VAR:
        {
          const attnum: number = op.d.var.attnum;
          CheckVarSlotCompatibility(scanslot, attnum + 1, op.d.var.vartype);
          break;
        }
      case EEOP_OLD_VAR:
        {
          const attnum: number = op.d.var.attnum;
          CheckVarSlotCompatibility(oldslot, attnum + 1, op.d.var.vartype);
          break;
        }
      case EEOP_NEW_VAR:
        {
          const attnum: number = op.d.var.attnum;
          CheckVarSlotCompatibility(newslot, attnum + 1, op.d.var.vartype);
          break;
        }
      default:
        break;
    }
  }
}

/**
 * Check whether a user attribute in a slot can be referenced by a Var
 * expression.  This should succeed unless there have been schema changes
 * since the expression tree has been created.
 */
export function CheckVarSlotCompatibility(slot: TupleTableSlot, attnum: number, vartype: Oid): void {
  // What we have to check for here is the possibility of an attribute
  // having been dropped or changed in type since the plan tree was created.
  // Ideally the plan will get invalidated and not re-used, but just in
  // case, we keep these defenses.  Fortunately it's sufficient to check
  // once on the first time through.
  //
  // Note: ideally we'd check typmod as well as typid, but that seems
  // impractical at the moment: in many cases the tupdesc will have been
  // generated by ExecTypeFromTL(), and that can't guarantee to generate an
  // accurate typmod in all cases, because some expression node types don't
  // carry typmod.  Fortunately, for precisely that reason, there should be
  // no places with a critical dependency on the typmod of a value.
  //
  // System attributes don't require checking since their types never
  // change.
  if (attnum > 0) {
    const slot_tupdesc: TupleDescData = slot.tts_tupleDescriptor;
    let attr: FormData_pg_attribute = null;
    if (attnum > slot_tupdesc.natts) {
      // should never happen
      throw elog(21, $c, 2413, 'CheckVarSlotCompatibility')("attribute number %d exceeds number of columns %d", attnum, slot_tupdesc.natts);
    }
    attr = TupleDescAttr(slot_tupdesc, attnum - 1);
    // Internal error: somebody forgot to expand it.
    if (attr.attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
      throw elog(21, $c, 2420, 'CheckVarSlotCompatibility')("unexpected virtual generated column reference");
    }
    if (attr.attisdropped) {
      throw ereport(21, $c, 2423, 'CheckVarSlotCompatibility')(errcode(50360452), errmsg("attribute %d of type %s has been dropped", attnum, format_type_be(slot_tupdesc.tdtypeid)));
    }
    if (vartype !== attr.atttypid) {
      throw ereport(21, $c, 2429, 'CheckVarSlotCompatibility')(errcode(67141764), errmsg("attribute %d of type %s has wrong type", attnum, format_type_be(slot_tupdesc.tdtypeid)), errdetail("Table has type %s, but query expects %s.", format_type_be(attr.atttypid), format_type_be(vartype)));
    }
  }
}

/** Verify that the slot is compatible with a EEOP_*_FETCHSOME operation. */
export function CheckOpSlotCompatibility(op: ExprEvalStep, slot: TupleTableSlot): void {

}

/**
 * get_cached_rowtype: utility function to lookup a rowtype tupdesc
 *
 * type_id, typmod: identity of the rowtype
 * rowcache: space for caching identity info
 *   (rowcache->cacheptr must be initialized to NULL)
 * changed: if not NULL, *changed is set to true on any update
 *
 * The returned TupleDesc is not guaranteed pinned; caller must pin it
 * to use it across any operation that might incur cache invalidation,
 * including for example detoasting of input tuples.
 * (The TupleDesc is always refcounted, so just use IncrTupleDescRefCount.)
 *
 * NOTE: because composite types can change contents, we must be prepared
 * to re-do this during any node execution; cannot call just once during
 * expression initialization.
 */
export function get_cached_rowtype(type_id: Oid, typmod: number, rowcache: ExprEvalRowtypeCache, changed: Arr<boolean>): TupleDescData {
  if (type_id !== RECORDOID) {
    // It's a named composite type, so use the regular typcache.  Do a
    // lookup first time through, or if the composite type changed.  Note:
    // "tupdesc_id == 0" may look redundant, but it protects against the
    // admittedly-theoretical possibility that type_id was RECORDOID the
    // last time through, so that the cacheptr isn't TypeCacheEntry *.
    let typentry: TypeCacheEntry = rowcache.cacheptr;
    if (typentry === null || rowcache.tupdesc_id === 0n || typentry.tupDesc_identifier !== rowcache.tupdesc_id) {
      typentry = lookup_type_cache(type_id, TYPECACHE_TUPDESC);
      if (typentry.tupDesc === null) {
        throw ereport(21, $c, 2511, 'get_cached_rowtype')(errcode(151027844), errmsg("type %s is not composite", format_type_be(type_id)));
      }
      rowcache.cacheptr = typentry;
      rowcache.tupdesc_id = typentry.tupDesc_identifier;
      if (changed) {
        changed[0] = true;
      }
    }
    return typentry.tupDesc;
  } else {
    // A RECORD type, once registered, doesn't change for the life of the
    // backend.  So we don't need a typcache entry as such, which is good
    // because there isn't one.  It's possible that the caller is asking
    // about a different type than before, though.
    let tupDesc: TupleDescData = rowcache.cacheptr;
    if (tupDesc === null || rowcache.tupdesc_id !== 0n || type_id !== tupDesc.tdtypeid || typmod !== tupDesc.tdtypmod) {
      tupDesc = lookup_rowtype_tupdesc(type_id, typmod);
      // Drop pin acquired by lookup_rowtype_tupdesc
      if (tupDesc.tdrefcount >= 0) {
        DecrTupleDescRefCount(tupDesc);
      }
      rowcache.cacheptr = tupDesc;
      rowcache.tupdesc_id = 0n; // not a valid value for non-RECORD
      if (changed) {
        changed[0] = true;
      }
    }
    return tupDesc;
  }
}

// Fast-path functions, for very simple expressions

/** implementation of ExecJust(Inner|Outer|Scan)Var */
export function ExecJustVarImpl(state_: ExprState, slot: TupleTableSlot, isnull: Arr<boolean>): Datum {
  const op: ExprEvalStep = ExprEvalStep.at(state_.steps, 1);
  const attnum: number = op.d.var.attnum + 1;
  CheckOpSlotCompatibility(state_.steps, slot);
  // Since we use slot_getattr(), we don't need to implement the FETCHSOME
  // step explicitly, and we also needn't Assert that the attnum is in range
  // --- slot_getattr() will take care of any problems.
  return slot_getattr(slot, attnum, isnull);
}

/** Simple reference to inner Var */
export function ExecJustInnerVar(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  return ExecJustVarImpl(state_, econtext.ecxt_innertuple, isnull);
}

/** Simple reference to outer Var */
export function ExecJustOuterVar(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  return ExecJustVarImpl(state_, econtext.ecxt_outertuple, isnull);
}

/** Simple reference to scan Var */
export function ExecJustScanVar(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  return ExecJustVarImpl(state_, econtext.ecxt_scantuple, isnull);
}

/** implementation of ExecJustAssign(Inner|Outer|Scan)Var */
export function ExecJustAssignVarImpl(state_: ExprState, inslot: TupleTableSlot, isnull: Arr<boolean>): Datum {
  const op: ExprEvalStep = ExprEvalStep.at(state_.steps, 1);
  const attnum: number = op.d.assign_var.attnum + 1;
  const resultnum: number = op.d.assign_var.resultnum;
  const outslot: TupleTableSlot = state_.resultslot;
  CheckOpSlotCompatibility(state_.steps, inslot);
  // We do not need CheckVarSlotCompatibility here; that was taken care of
  // at compilation time.
  //
  // Since we use slot_getattr(), we don't need to implement the FETCHSOME
  // step explicitly, and we also needn't Assert that the attnum is in range
  // --- slot_getattr() will take care of any problems.  Nonetheless, check
  // that resultnum is in range.
  outslot.tts_values[resultnum] = slot_getattr(inslot, attnum, subArr(outslot.tts_isnull, resultnum));
  return 0;
}

/** Evaluate inner Var and assign to appropriate column of result tuple */
export function ExecJustAssignInnerVar(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  return ExecJustAssignVarImpl(state_, econtext.ecxt_innertuple, isnull);
}

/** Evaluate outer Var and assign to appropriate column of result tuple */
export function ExecJustAssignOuterVar(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  return ExecJustAssignVarImpl(state_, econtext.ecxt_outertuple, isnull);
}

/** Evaluate scan Var and assign to appropriate column of result tuple */
export function ExecJustAssignScanVar(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  return ExecJustAssignVarImpl(state_, econtext.ecxt_scantuple, isnull);
}

/** Evaluate CASE_TESTVAL and apply a strict function to it */
export function ExecJustApplyFuncToCase(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  let op: ExprEvalStep = state_.steps;
  let fcinfo: FunctionCallInfoBaseData = null;
  let args: NullableDatum = null;
  let nargs: number = 0;
  let d: Datum = 0;
  // XXX with some redesign of the CaseTestExpr mechanism, maybe we could
  // get rid of this data shuffling?
  op.resvalue[0] = op.d.casetest.value[0];
  op.resnull[0] = op.d.casetest.isnull[0];
  op = ExprEvalStep.at(op, 1);
  nargs = op.d.func.nargs;
  fcinfo = op.d.func.fcinfo_data;
  args = firstOf(fcinfo.args);
  // strict function, so check for NULL args
  for (let argno: number = 0; argno < nargs; argno++) {
    if (NullableDatum.at(args, argno).isnull) {
      isnull[0] = true;
      return 0;
    }
  }
  fcinfo.isnull = false;
  d = op.d.func.fn_addr(fcinfo);
  isnull[0] = fcinfo.isnull;
  return d;
}

/** Simple Const expression */
export function ExecJustConst(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  const op: ExprEvalStep = state_.steps;
  isnull[0] = op.d.constval.isnull;
  return op.d.constval.value;
}

/** implementation of ExecJust(Inner|Outer|Scan)VarVirt */
export function ExecJustVarVirtImpl(state_: ExprState, slot: TupleTableSlot, isnull: Arr<boolean>): Datum {
  const op: ExprEvalStep = state_.steps;
  const attnum: number = op.d.var.attnum;
  // As it is guaranteed that a virtual slot is used, there never is a need
  // to perform tuple deforming (nor would it be possible). Therefore
  // execExpr.c has not emitted an EEOP_*_FETCHSOME step. Verify, as much as
  // possible, that that determination was accurate.
  isnull[0] = slot.tts_isnull[attnum];
  return slot.tts_values[attnum];
}

/** Like ExecJustInnerVar, optimized for virtual slots */
export function ExecJustInnerVarVirt(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  return ExecJustVarVirtImpl(state_, econtext.ecxt_innertuple, isnull);
}

/** Like ExecJustOuterVar, optimized for virtual slots */
export function ExecJustOuterVarVirt(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  return ExecJustVarVirtImpl(state_, econtext.ecxt_outertuple, isnull);
}

/** Like ExecJustScanVar, optimized for virtual slots */
export function ExecJustScanVarVirt(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  return ExecJustVarVirtImpl(state_, econtext.ecxt_scantuple, isnull);
}

/** implementation of ExecJustAssign(Inner|Outer|Scan)VarVirt */
export function ExecJustAssignVarVirtImpl(state_: ExprState, inslot: TupleTableSlot, isnull: Arr<boolean>): Datum {
  const op: ExprEvalStep = state_.steps;
  const attnum: number = op.d.assign_var.attnum;
  const resultnum: number = op.d.assign_var.resultnum;
  const outslot: TupleTableSlot = state_.resultslot;
  // see ExecJustVarVirtImpl for comments
  outslot.tts_values[resultnum] = inslot.tts_values[attnum];
  outslot.tts_isnull[resultnum] = inslot.tts_isnull[attnum];
  return 0;
}

/** Like ExecJustAssignInnerVar, optimized for virtual slots */
export function ExecJustAssignInnerVarVirt(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  return ExecJustAssignVarVirtImpl(state_, econtext.ecxt_innertuple, isnull);
}

/** Like ExecJustAssignOuterVar, optimized for virtual slots */
export function ExecJustAssignOuterVarVirt(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  return ExecJustAssignVarVirtImpl(state_, econtext.ecxt_outertuple, isnull);
}

/** Like ExecJustAssignScanVar, optimized for virtual slots */
export function ExecJustAssignScanVarVirt(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  return ExecJustAssignVarVirtImpl(state_, econtext.ecxt_scantuple, isnull);
}

/** implementation for hashing an inner Var, seeding with an initial value. */
export function ExecJustHashInnerVarWithIV(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  const fetchop: ExprEvalStep = state_.steps;
  const setivop: ExprEvalStep = ExprEvalStep.at(state_.steps, 1);
  const innervar: ExprEvalStep = ExprEvalStep.at(state_.steps, 2);
  const hashop: ExprEvalStep = ExprEvalStep.at(state_.steps, 3);
  const fcinfo: FunctionCallInfoBaseData = hashop.d.hashdatum.fcinfo_data;
  const attnum: number = innervar.d.var.attnum;
  let hashkey: number = 0;
  CheckOpSlotCompatibility(fetchop, econtext.ecxt_innertuple);
  slot_getsomeattrs(econtext.ecxt_innertuple, fetchop.d.fetch.last_var);
  fcinfo.args[0].value = econtext.ecxt_innertuple.tts_values[attnum];
  fcinfo.args[0].isnull = econtext.ecxt_innertuple.tts_isnull[attnum];
  hashkey = DatumGetUInt32(setivop.d.hashdatum_initvalue.init_value);
  hashkey = pg_rotate_left32(hashkey, 1);
  if (!fcinfo.args[0].isnull) {
    let hashvalue: number = 0;
    hashvalue = DatumGetUInt32(hashop.d.hashdatum.fn_addr(fcinfo));
    hashkey = (hashkey ^ hashvalue) >>> 0;
  }
  isnull[0] = false;
  return UInt32GetDatum(hashkey);
}

/** implementation of ExecJustHash(Inner|Outer)Var */
export function ExecJustHashVarImpl(state_: ExprState, slot: TupleTableSlot, isnull: Arr<boolean>): Datum {
  const fetchop: ExprEvalStep = state_.steps;
  const var_: ExprEvalStep = ExprEvalStep.at(state_.steps, 1);
  const hashop: ExprEvalStep = ExprEvalStep.at(state_.steps, 2);
  const fcinfo: FunctionCallInfoBaseData = hashop.d.hashdatum.fcinfo_data;
  const attnum: number = var_.d.var.attnum;
  CheckOpSlotCompatibility(fetchop, slot);
  slot_getsomeattrs(slot, fetchop.d.fetch.last_var);
  fcinfo.args[0].value = slot.tts_values[attnum];
  fcinfo.args[0].isnull = slot.tts_isnull[attnum];
  isnull[0] = false;
  if (!fcinfo.args[0].isnull) {
    return hashop.d.hashdatum.fn_addr(fcinfo);
  } else {
    return 0;
  }
}

/** implementation for hashing an outer Var */
export function ExecJustHashOuterVar(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  return ExecJustHashVarImpl(state_, econtext.ecxt_outertuple, isnull);
}

/** implementation for hashing an inner Var */
export function ExecJustHashInnerVar(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  return ExecJustHashVarImpl(state_, econtext.ecxt_innertuple, isnull);
}

/** implementation of ExecJustHash(Inner|Outer)VarVirt */
export function ExecJustHashVarVirtImpl(state_: ExprState, slot: TupleTableSlot, isnull: Arr<boolean>): Datum {
  const var_: ExprEvalStep = state_.steps;
  const hashop: ExprEvalStep = ExprEvalStep.at(state_.steps, 1);
  const fcinfo: FunctionCallInfoBaseData = hashop.d.hashdatum.fcinfo_data;
  const attnum: number = var_.d.var.attnum;
  fcinfo.args[0].value = slot.tts_values[attnum];
  fcinfo.args[0].isnull = slot.tts_isnull[attnum];
  isnull[0] = false;
  if (!fcinfo.args[0].isnull) {
    return hashop.d.hashdatum.fn_addr(fcinfo);
  } else {
    return 0;
  }
}

/** Like ExecJustHashInnerVar, optimized for virtual slots */
export function ExecJustHashInnerVarVirt(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  return ExecJustHashVarVirtImpl(state_, econtext.ecxt_innertuple, isnull);
}

/** Like ExecJustHashOuterVar, optimized for virtual slots */
export function ExecJustHashOuterVarVirt(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  return ExecJustHashVarVirtImpl(state_, econtext.ecxt_outertuple, isnull);
}

/** implementation for hashing an outer Var.  Returns NULL on NULL input. */
export function ExecJustHashOuterVarStrict(state_: ExprState, econtext: ExprContext, isnull: Arr<boolean>): Datum {
  const fetchop: ExprEvalStep = state_.steps;
  const var_: ExprEvalStep = ExprEvalStep.at(state_.steps, 1);
  const hashop: ExprEvalStep = ExprEvalStep.at(state_.steps, 2);
  const fcinfo: FunctionCallInfoBaseData = hashop.d.hashdatum.fcinfo_data;
  const attnum: number = var_.d.var.attnum;
  CheckOpSlotCompatibility(fetchop, econtext.ecxt_outertuple);
  slot_getsomeattrs(econtext.ecxt_outertuple, fetchop.d.fetch.last_var);
  fcinfo.args[0].value = econtext.ecxt_outertuple.tts_values[attnum];
  fcinfo.args[0].isnull = econtext.ecxt_outertuple.tts_isnull[attnum];
  if (!fcinfo.args[0].isnull) {
    isnull[0] = false;
    return hashop.d.hashdatum.fn_addr(fcinfo);
  } else {
    // return NULL on NULL input
    isnull[0] = true;
    return 0;
  }
}

/** Do one-time initialization of interpretation machinery. */
export function ExecInitInterpreter(): void {

}

/**
 * Function to return the opcode of an expression step.
 *
 * When direct-threading is in use, ExprState->opcode isn't easily
 * decipherable. This function returns the appropriate enum member.
 */
export function ExecEvalStepOp(state_: ExprState, op: ExprEvalStep): ExprEvalOp {
  return op.opcode >>> 0;
}

// Out-of-line helper functions for complex instructions.

/** Evaluate EEOP_FUNCEXPR_FUSAGE */
export function ExecEvalFuncExprFusage(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const fcinfo: FunctionCallInfoBaseData = op.d.func.fcinfo_data;
  let d: Datum = 0;
  const fcusage = new PgStat_FunctionCallUsage();
  pgstat_init_function_usage(fcinfo, fcusage);
  fcinfo.isnull = false;
  d = op.d.func.fn_addr(fcinfo);
  op.resvalue[0] = d;
  op.resnull[0] = fcinfo.isnull;
  pgstat_end_function_usage(fcusage, true);
}

/** Evaluate EEOP_FUNCEXPR_STRICT_FUSAGE */
export function ExecEvalFuncExprStrictFusage(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const fcinfo: FunctionCallInfoBaseData = op.d.func.fcinfo_data;
  const args: NullableDatum = firstOf(fcinfo.args);
  const nargs: number = op.d.func.nargs;
  let d: Datum = 0;
  // strict function, so check for NULL args
  for (let argno: number = 0; argno < nargs; argno++) {
    if (NullableDatum.at(args, argno).isnull) {
      op.resnull[0] = true;
      return;
    }
  }
  const fcusage = new PgStat_FunctionCallUsage();
  pgstat_init_function_usage(fcinfo, fcusage);
  fcinfo.isnull = false;
  d = op.d.func.fn_addr(fcinfo);
  op.resvalue[0] = d;
  op.resnull[0] = fcinfo.isnull;
  pgstat_end_function_usage(fcusage, true);
}

/**
 * Evaluate a PARAM_EXEC parameter.
 *
 * PARAM_EXEC params (internal executor parameters) are stored in the
 * ecxt_param_exec_vals array, and can be accessed by array index.
 */
export function ExecEvalParamExec(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  let prm: ParamExecData = null;
  prm = ParamExecData.at(econtext.ecxt_param_exec_vals, op.d.param.paramid);
  if (prm.execPlan !== null) {
    // Parameter not evaluated yet, so go do it
    ExecSetParamPlan(prm.execPlan, econtext);
    // ExecSetParamPlan should have processed this param...
  }
  op.resvalue[0] = prm.value;
  op.resnull[0] = prm.isnull;
}

/**
 * Evaluate a PARAM_EXTERN parameter.
 *
 * PARAM_EXTERN parameters must be sought in ecxt_param_list_info.
 */
export function ExecEvalParamExtern(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const paramInfo: ParamListInfoData = econtext.ecxt_param_list_info;
  const paramId: number = op.d.param.paramid;
  if (paramInfo !== null && paramId > 0 && paramId <= paramInfo.numParams) {
    let prm: ParamExternData = null;
    // give hook a chance in case parameter is dynamic
    if (paramInfo.paramFetch !== null) {
      const prmdata = new ParamExternData();
      prm = paramInfo.paramFetch(paramInfo, paramId, false, prmdata);
    } else {
      prm = paramInfo.params[paramId - 1];
    }
    if (prm.ptype !== 0) {
      // safety check in case hook did something unexpected
      if (prm.ptype !== op.d.param.paramtype) {
        throw ereport(21, $c, 3101, 'ExecEvalParamExtern')(errcode(67141764), errmsg("type of parameter %d (%s) does not match that when preparing the plan (%s)", paramId, format_type_be(prm.ptype), format_type_be(op.d.param.paramtype)));
      }
      op.resvalue[0] = prm.value;
      op.resnull[0] = prm.isnull;
      return;
    }
  }
  throw ereport(21, $c, 3113, 'ExecEvalParamExtern')(errcode(67137668), errmsg("no value found for parameter %d", paramId));
}

/**
 * Set value of a param (currently always PARAM_EXEC) from
 * op->res{value,null}.
 */
export function ExecEvalParamSet(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  let prm: ParamExecData = null;
  prm = ParamExecData.at(econtext.ecxt_param_exec_vals, op.d.param.paramid);
  // Shouldn't have a pending evaluation anymore
  prm.value = op.resvalue[0];
  prm.isnull = op.resnull[0];
}

/**
 * Evaluate a CoerceViaIO node in soft-error mode.
 *
 * The source value is in op's result variable.
 *
 * Note: This implements EEOP_IOCOERCE_SAFE. If you change anything here,
 * also look at the inline code for EEOP_IOCOERCE.
 */
export function ExecEvalCoerceViaIOSafe(state_: ExprState, op: ExprEvalStep): void {
  let str: Ptr = null;
  // call output function (similar to OutputFunctionCall)
  if (op.resnull[0]) {
    // output functions are not called on nulls
    str = null;
  } else {
    let fcinfo_out: FunctionCallInfoBaseData = null;
    fcinfo_out = op.d.iocoerce.fcinfo_data_out;
    fcinfo_out.args[0].value = op.resvalue[0];
    fcinfo_out.args[0].isnull = false;
    fcinfo_out.isnull = false;
    str = DatumGetCString(fcinfo_out.flinfo.fn_addr(fcinfo_out));
    // OutputFunctionCall assumes result isn't null
  }
  // call input function (similar to InputFunctionCallSafe)
  if (!op.d.iocoerce.finfo_in.fn_strict || str !== null) {
    let fcinfo_in: FunctionCallInfoBaseData = null;
    fcinfo_in = op.d.iocoerce.fcinfo_data_in;
    fcinfo_in.args[0].value = str ?? 0;
    fcinfo_in.args[0].isnull = op.resnull[0];
    // second and third arguments are already set up
    // ErrorSaveContext must be present.
    fcinfo_in.isnull = false;
    op.resvalue[0] = fcinfo_in.flinfo.fn_addr(fcinfo_in);
    if (fcinfo_in.context !== null && fcinfo_in.context.type === T_ErrorSaveContext && (fcinfo_in.context as any as ErrorSaveContext).error_occurred) {
      op.resnull[0] = true;
      op.resvalue[0] = 0;
      return;
    }
    // Should get null result if and only if str is NULL
    if (str === null) {
    } else {
    }
  }
}

/** Evaluate a SQLValueFunction expression. */
export function ExecEvalSQLValueFunction(state_: ExprState, op: ExprEvalStep): void {
  const fcinfo: FunctionCallInfoBaseData = callInfo(0);
  const svf: SQLValueFunction = op.d.sqlvaluefunction.svf;
  op.resnull[0] = false;
  // Note: current_schema() can return NULL.  current_user() etc currently
  // cannot, but might as well code those cases the same way for safety.
  switch (svf.op) {
    case SVFOP_CURRENT_DATE:
      op.resvalue[0] = DateADTGetDatum(GetSQLCurrentDate());
      break;
    case SVFOP_CURRENT_TIME:
    case SVFOP_CURRENT_TIME_N:
      op.resvalue[0] = TimeTzADTPGetDatum(GetSQLCurrentTime(svf.typmod));
      break;
    case SVFOP_CURRENT_TIMESTAMP:
    case SVFOP_CURRENT_TIMESTAMP_N:
      op.resvalue[0] = TimestampTzGetDatum(GetSQLCurrentTimestamp(svf.typmod));
      break;
    case SVFOP_LOCALTIME:
    case SVFOP_LOCALTIME_N:
      op.resvalue[0] = TimeADTGetDatum(GetSQLLocalTime(svf.typmod));
      break;
    case SVFOP_LOCALTIMESTAMP:
    case SVFOP_LOCALTIMESTAMP_N:
      op.resvalue[0] = TimestampGetDatum(GetSQLLocalTimestamp(svf.typmod));
      break;
    case SVFOP_CURRENT_ROLE:
    case SVFOP_CURRENT_USER:
    case SVFOP_USER:
      fcinfo.flinfo = null;
      fcinfo.context = null;
      fcinfo.resultinfo = null;
      fcinfo.fncollation = 0;
      fcinfo.isnull = false;
      fcinfo.nargs = 0;
      op.resvalue[0] = current_user(fcinfo);
      op.resnull[0] = fcinfo.isnull;
      break;
    case SVFOP_SESSION_USER:
      fcinfo.flinfo = null;
      fcinfo.context = null;
      fcinfo.resultinfo = null;
      fcinfo.fncollation = 0;
      fcinfo.isnull = false;
      fcinfo.nargs = 0;
      op.resvalue[0] = session_user(fcinfo);
      op.resnull[0] = fcinfo.isnull;
      break;
    case SVFOP_CURRENT_CATALOG:
      fcinfo.flinfo = null;
      fcinfo.context = null;
      fcinfo.resultinfo = null;
      fcinfo.fncollation = 0;
      fcinfo.isnull = false;
      fcinfo.nargs = 0;
      op.resvalue[0] = current_database(fcinfo);
      op.resnull[0] = fcinfo.isnull;
      break;
    case SVFOP_CURRENT_SCHEMA:
      fcinfo.flinfo = null;
      fcinfo.context = null;
      fcinfo.resultinfo = null;
      fcinfo.fncollation = 0;
      fcinfo.isnull = false;
      fcinfo.nargs = 0;
      op.resvalue[0] = current_schema(fcinfo);
      op.resnull[0] = fcinfo.isnull;
      break;
  }
}

/**
 * Raise error if a CURRENT OF expression is evaluated.
 *
 * The planner should convert CURRENT OF into a TidScan qualification, or some
 * other special handling in a ForeignScan node.  So we have to be able to do
 * ExecInitExpr on a CurrentOfExpr, but we shouldn't ever actually execute it.
 * If we get here, we suppose we must be dealing with CURRENT OF on a foreign
 * table whose FDW doesn't handle it, and complain accordingly.
 */
export function ExecEvalCurrentOfExpr(state_: ExprState, op: ExprEvalStep): void {
  throw ereport(21, $c, 3274, 'ExecEvalCurrentOfExpr')(errcode(1088), errmsg("WHERE CURRENT OF is not supported for this table type"));
}

/** Evaluate NextValueExpr. */
export function ExecEvalNextValueExpr(state_: ExprState, op: ExprEvalStep): void {
  const newval: bigint = nextval_internal(op.d.nextvalueexpr.seqid, false);
  switch (op.d.nextvalueexpr.seqtypid) {
    case INT2OID:
      op.resvalue[0] = Int16GetDatum(Number(BigInt.asIntN(16, newval)));
      break;
    case INT4OID:
      op.resvalue[0] = Int32GetDatum(Number(BigInt.asIntN(32, newval)));
      break;
    case INT8OID:
      op.resvalue[0] = Int64GetDatum(newval);
      break;
    default:
      throw elog(21, $c, 3299, 'ExecEvalNextValueExpr')("unsupported sequence type %u", op.d.nextvalueexpr.seqtypid);
  }
  op.resnull[0] = false;
}

/** Evaluate NullTest / IS NULL for rows. */
export function ExecEvalRowNull(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  ExecEvalRowNullInt(state_, op, econtext, true);
}

/** Evaluate NullTest / IS NOT NULL for rows. */
export function ExecEvalRowNotNull(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  ExecEvalRowNullInt(state_, op, econtext, false);
}

/** Common code for IS [NOT] NULL on a row value */
export function ExecEvalRowNullInt(state_: ExprState, op: ExprEvalStep, econtext: ExprContext, checkisnull: boolean): void {
  const value: Datum = op.resvalue[0];
  const isnull: boolean = op.resnull[0];
  let tuple: HeapTupleHeaderData = null;
  let tupType: Oid = 0;
  let tupTypmod: number = 0;
  let tupDesc: TupleDescData = null;
  op.resnull[0] = false;
  // NULL row variables are treated just as NULL scalar columns
  if (isnull) {
    op.resvalue[0] = BoolGetDatum(checkisnull);
    return;
  }
  // The SQL standard defines IS [NOT] NULL for a non-null rowtype argument
  // as:
  //
  // "R IS NULL" is true if every field is the null value.
  //
  // "R IS NOT NULL" is true if no field is the null value.
  //
  // This definition is (apparently intentionally) not recursive; so our
  // tests on the fields are primitive attisnull tests, not recursive checks
  // to see if they are all-nulls or no-nulls rowtypes.
  //
  // The standard does not consider the possibility of zero-field rows, but
  // here we consider them to vacuously satisfy both predicates.
  tuple = DatumGetHeapTupleHeader(value);
  tupType = HeapTupleHeaderGetTypeId(tuple);
  tupTypmod = HeapTupleHeaderGetTypMod(tuple);
  // Lookup tupdesc if first time through or if type changes
  tupDesc = get_cached_rowtype(tupType, tupTypmod, op.d.nulltest_row, null);
  const tmptup = new HeapTupleData();
  // heap_attisnull needs a HeapTuple not a bare HeapTupleHeader.
  tmptup.t_len = HeapTupleHeaderGetDatumLength(tuple);
  tmptup.t_data = tuple;
  // NB: It's not necessary to call heap_datum_check() here: Even if the
  // tupledesc and tuple are mismatched, no invalid memory accesses or other
  // type unsafety occur. It seems useful to be able to test for which
  // attributes are actually set when encountering invalid datums.
  for (let att: number = 1; att <= tupDesc.natts; att++) {
    // ignore dropped columns
    if (TupleDescCompactAttr(tupDesc, att - 1).attisdropped) {
      continue;
    }
    if (heap_attisnull(tmptup, att, tupDesc)) {
      // null field disproves IS NOT NULL
      if (!checkisnull) {
        op.resvalue[0] = BoolGetDatum(false);
        return;
      }
    } else {
      // non-null field disproves IS NULL
      if (checkisnull) {
        op.resvalue[0] = BoolGetDatum(false);
        return;
      }
    }
  }
  op.resvalue[0] = BoolGetDatum(true);
}

/**
 * Evaluate an ARRAY[] expression.
 *
 * The individual array elements (or subarrays) have already been evaluated
 * into op->d.arrayexpr.elemvalues[]/elemnulls[].
 */
export function ExecEvalArrayExpr(state_: ExprState, op: ExprEvalStep): void {
  let $tmp: Ptr;
  let result: ArrayType = null;
  const element_type: Oid = op.d.arrayexpr.elemtype;
  const nelems: number = op.d.arrayexpr.nelems;
  let ndims: number = 0;
  // Set non-null as default
  op.resnull[0] = false;
  const lbs = new Int32Array(6);
  const dims = new Int32Array(6);
  if (!op.d.arrayexpr.multidims) {
    // Elements are presumably of scalar type
    const dvalues: Arr<Datum> = op.d.arrayexpr.elemvalues;
    const dnulls: Arr<boolean> = op.d.arrayexpr.elemnulls;
    // setup for 1-D array of the given length
    ndims = 1;
    dims[0] = nelems;
    lbs[0] = 1;
    result = construct_md_array(dvalues, dnulls, ndims, dims, lbs, element_type, op.d.arrayexpr.elemlength, op.d.arrayexpr.elembyval, op.d.arrayexpr.elemalign);
  } else {
    // Must be nested array expressions
    let nbytes: number = 0;
    let nitems: number = 0;
    let outer_nelems: number = 0;
    let elem_ndims: number = 0;
    let elem_dims: Arr<number> = null;
    let elem_lbs: Arr<number> = null;
    let firstone: boolean = true;
    let havenulls: boolean = false;
    let haveempty: boolean = false;
    let subdata: Arr<Ptr> = null;
    let subbitmaps: Arr<Ptr> = null;
    let subbytes: Arr<number> = null;
    let subnitems: Arr<number> = null;
    let dataoffset: number = 0;
    let dat$: Mem = null, dat = 0;
    let iitem: number = 0;
    subdata = newArray(nelems, null);
    subbitmaps = newArray(nelems, null);
    subbytes = numbers(Int32Array, nelems);
    subnitems = numbers(Int32Array, nelems);
    // loop through and get data area from each element
    for (let elemoff: number = 0; elemoff < nelems; elemoff++) {
      let arraydatum: Datum = 0;
      let eisnull: boolean = false;
      let array: ArrayType = null;
      let this_ndims: number = 0;
      arraydatum = op.d.arrayexpr.elemvalues[elemoff];
      eisnull = op.d.arrayexpr.elemnulls[elemoff];
      // temporarily ignore null subarrays
      if (eisnull) {
        haveempty = true;
        continue;
      }
      array = ArrayType.of(pg_detoast_datum(DatumGetPointer(arraydatum)));
      // run-time double-check on element type
      if (element_type !== array.elemtype) {
        throw ereport(21, $c, 3494, 'ExecEvalArrayExpr')(errcode(67141764), errmsg("cannot merge incompatible arrays"), errdetail("Array with element type %s cannot be included in ARRAY construct with element type %s.", format_type_be(array.elemtype), format_type_be(element_type)));
      }
      this_ndims = array.ndim;
      // temporarily ignore zero-dimensional subarrays
      if (this_ndims <= 0) {
        haveempty = true;
        continue;
      }
      if (firstone) {
        // Get sub-array details from first member
        elem_ndims = this_ndims;
        ndims = elem_ndims + 1;
        if (ndims <= 0 || ndims > MAXDIM) {
          throw ereport(21, $c, 3516, 'ExecEvalArrayExpr')(errcode(261), errmsg("number of array dimensions (%d) exceeds the maximum allowed (%d)", ndims, 6));
        }
        elem_dims = numbers(Int32Array, elem_ndims);
        copyNumbers(elem_dims, 0, arrAt(array.$add(ArrayType.$size), "i32"), 0, "i32", elem_ndims * 4);
        elem_lbs = numbers(Int32Array, elem_ndims);
        copyNumbers(elem_lbs, 0, arrAt(array.$add(ArrayType.$size + (4 * array.ndim)), "i32"), 0, "i32", elem_ndims * 4);
        firstone = false;
      } else {
        // Check other sub-arrays are compatible
        if (elem_ndims !== this_ndims || compareAs(elem_dims, "i32", arrAt(array.$add(ArrayType.$size), "i32"), "i32", elem_ndims * 4) !== 0 || compareAs(elem_lbs, "i32", arrAt(array.$add(ArrayType.$size + (4 * array.ndim)), "i32"), "i32", elem_ndims * 4) !== 0) {
          throw ereport(21, $c, 3536, 'ExecEvalArrayExpr')(errcode(352845954), errmsg("multidimensional arrays must have array expressions with matching dimensions"));
        }
      }
      subdata[outer_nelems] = array.$add(array.dataoffset !== 0 ? array.dataoffset : alignDown(ArrayType.$size + 8 * array.ndim + 7, 8));
      subbitmaps[outer_nelems] = array.dataoffset !== 0 ? array.$add(ArrayType.$size + (8 * array.ndim)) : null;
      subbytes[outer_nelems] = VARSIZE(array) - (array.dataoffset !== 0 ? array.dataoffset : alignDown(ArrayType.$size + 8 * array.ndim + 7, 8)) | 0;
      nbytes += subbytes[outer_nelems];
      // check for overflow of total request
      if (!(nbytes <= 0x3fffffff)) {
        throw ereport(21, $c, 3548, 'ExecEvalArrayExpr')(errcode(261), errmsg("array size exceeds the maximum allowed (%d)", 0x3fffffff));
      }
      subnitems[outer_nelems] = ArrayGetNItems(this_ndims, arrAt(array.$add(ArrayType.$size), "i32"));
      havenulls = (+havenulls | +(array.dataoffset !== 0)) !== 0;
      outer_nelems++;
    }
    // If all items were null or empty arrays, return an empty array;
    // otherwise, if some were and some weren't, raise error.  (Note: we
    // must special-case this somehow to avoid trying to generate a 1-D
    // array formed from empty arrays.  It's not ideal...)
    if (haveempty) {
      if (ndims === 0) {
        // didn't find any nonempty array
        op.resvalue[0] = construct_empty_array(element_type) ?? 0;
        return;
      }
      throw ereport(21, $c, 3571, 'ExecEvalArrayExpr')(errcode(352845954), errmsg("multidimensional arrays must have array expressions with matching dimensions"));
    }
    // setup for multi-D array
    dims[0] = outer_nelems;
    lbs[0] = 1;
    for (let i: number = 1; i < ndims; i++) {
      dims[i] = elem_dims[i - 1];
      lbs[i] = elem_lbs[i - 1];
    }
    // check for subscript overflow
    nitems = ArrayGetNItems(ndims, dims);
    ArrayCheckBounds(ndims, dims, lbs);
    if (havenulls) {
      dataoffset = alignDown(ArrayType.$size + 8 * ndims + Math.trunc((nitems + 7) / 8) + 7, 8) | 0;
      nbytes += dataoffset;
    } else {
      dataoffset = 0; // marker for no null bitmap
      nbytes = nbytes + alignDown(ArrayType.$size + 8 * ndims + 7, 8) | 0;
    }
    result = ArrayType.palloc(nbytes);
    SET_VARSIZE(result, nbytes);
    result.ndim = ndims;
    result.dataoffset = dataoffset;
    result.elemtype = element_type;
    copyNumbers(arrAt(result.$add(ArrayType.$size), "i32"), 0, dims, 0, "i32", ndims * 4);
    copyNumbers(arrAt(result.$add(ArrayType.$size + (4 * result.ndim)), "i32"), 0, lbs, 0, "i32", ndims * 4);
    dat$ = memOf($tmp = result.$add(result.dataoffset !== 0 ? result.dataoffset : alignDown(ArrayType.$size + 8 * result.ndim + 7, 8))), dat = offOf($tmp);
    iitem = 0;
    for (let i: number = 0; i < outer_nelems; i++) {
      memcpy(ptrTo(dat$, dat), subdata[i], subbytes[i]);
      dat += subbytes[i];
      if (havenulls) {
        array_bitmap_copy(result.dataoffset !== 0 ? result.$add(ArrayType.$size + (8 * result.ndim)) : null, iitem, subbitmaps[i], 0, subnitems[i]);
      }
      iitem += subnitems[i];
    }
  }
  op.resvalue[0] = result ?? 0;
}

/**
 * Evaluate an ArrayCoerceExpr expression.
 *
 * Source array is in step's result variable.
 */
export function ExecEvalArrayCoerce(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  let arraydatum: Datum = 0;
  // NULL array -> NULL result
  if (op.resnull[0]) {
    return;
  }
  arraydatum = op.resvalue[0];
  // If it's binary-compatible, modify the element type in the array header,
  // but otherwise leave the array as we received it.
  if (op.d.arraycoerce.elemexprstate === null) {
    // Detoast input array if necessary, and copy in any case
    const array: ArrayType = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(arraydatum)));
    array.elemtype = op.d.arraycoerce.resultelemtype;
    op.resvalue[0] = array ?? 0;
    return;
  }
  // Use array_map to apply the sub-expression to each array element.
  op.resvalue[0] = array_map(arraydatum, op.d.arraycoerce.elemexprstate, econtext, op.d.arraycoerce.resultelemtype, op.d.arraycoerce.amstate);
}

/**
 * Evaluate a ROW() expression.
 *
 * The individual columns have already been evaluated into
 * op->d.row.elemvalues[]/elemnulls[].
 */
export function ExecEvalRow(state_: ExprState, op: ExprEvalStep): void {
  let tuple: HeapTupleData = null;
  // build tuple from evaluated field values
  tuple = heap_form_tuple(op.d.row.tupdesc, op.d.row.elemvalues, op.d.row.elemnulls);
  op.resvalue[0] = HeapTupleGetDatum(tuple);
  op.resnull[0] = false;
}

/**
 * Evaluate GREATEST() or LEAST() expression (note this is *not* MIN()/MAX()).
 *
 * All of the to-be-compared expressions have already been evaluated into
 * op->d.minmax.values[]/nulls[].
 */
export function ExecEvalMinMax(state_: ExprState, op: ExprEvalStep): void {
  const values: Arr<Datum> = op.d.minmax.values;
  const nulls: Arr<boolean> = op.d.minmax.nulls;
  const fcinfo: FunctionCallInfoBaseData = op.d.minmax.fcinfo_data;
  const operator: MinMaxOp = op.d.minmax.op;
  // set at initialization
  // default to null result
  op.resnull[0] = true;
  for (let off: number = 0; off < op.d.minmax.nelems; off++) {
    // ignore NULL inputs
    if (nulls[off]) {
      continue;
    }
    if (op.resnull[0]) {
      // first nonnull input, adopt value
      op.resvalue[0] = values[off];
      op.resnull[0] = false;
    } else {
      let cmpresult: number = 0;
      // apply comparison function
      fcinfo.args[0].value = op.resvalue[0];
      fcinfo.args[1].value = values[off];
      fcinfo.isnull = false;
      cmpresult = DatumGetInt32(fcinfo.flinfo.fn_addr(fcinfo));
      if (fcinfo.isnull) { // probably should not happen
        continue;
      }
      if (cmpresult > 0 && operator === IS_LEAST) {
        op.resvalue[0] = values[off];
      } else if (cmpresult < 0 && operator === IS_GREATEST) {
        op.resvalue[0] = values[off];
      }
    }
  }
}

/**
 * Evaluate a FieldSelect node.
 *
 * Source record is in step's result variable.
 */
export function ExecEvalFieldSelect(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const fieldnum: AttrNumber = op.d.fieldselect.fieldnum;
  let tupDatum: Datum = 0;
  let tuple: HeapTupleHeaderData = null;
  let tupType: Oid = 0;
  let tupTypmod: number = 0;
  let tupDesc: TupleDescData = null;
  let attr: FormData_pg_attribute = null;
  // NULL record -> NULL result
  if (op.resnull[0]) {
    return;
  }
  tupDatum = op.resvalue[0];
  // We can special-case expanded records for speed
  if (VARATT_IS_EXTERNAL_EXPANDED(DatumGetPointer(tupDatum))) {
    const erh: ExpandedRecordHeader = DatumGetEOHP(tupDatum) as any as ExpandedRecordHeader;
    // Extract record's TupleDesc
    tupDesc = expanded_record_get_tupdesc(erh);
    // Find field's attr record.  Note we don't support system columns
    // here: a datum tuple doesn't have valid values for most of the
    // interesting system columns anyway.
    if (fieldnum <= 0) {
      // should never happen
      throw elog(21, $c, 3779, 'ExecEvalFieldSelect')("unsupported reference to system column %d in FieldSelect", fieldnum);
    }
    if (fieldnum > tupDesc.natts) {
      // should never happen
      throw elog(21, $c, 3782, 'ExecEvalFieldSelect')("attribute number %d exceeds number of columns %d", fieldnum, tupDesc.natts);
    }
    attr = TupleDescAttr(tupDesc, fieldnum - 1);
    // Check for dropped column, and force a NULL result if so
    if (attr.attisdropped) {
      op.resnull[0] = true;
      return;
    }
    // Check for type mismatch --- possible after ALTER COLUMN TYPE?
    // As in CheckVarSlotCompatibility, we should but can't check typmod
    if (op.d.fieldselect.resulttype !== attr.atttypid) {
      throw ereport(21, $c, 3796, 'ExecEvalFieldSelect')(errcode(67141764), errmsg("attribute %d has wrong type", fieldnum), errdetail("Table has type %s, but query expects %s.", format_type_be(attr.atttypid), format_type_be(op.d.fieldselect.resulttype)));
    }
    // extract the field
    op.resvalue[0] = expanded_record_get_field(erh, fieldnum, op.resnull);
  } else {
    // Get the composite datum and extract its type fields
    tuple = DatumGetHeapTupleHeader(tupDatum);
    tupType = HeapTupleHeaderGetTypeId(tuple);
    tupTypmod = HeapTupleHeaderGetTypMod(tuple);
    // Lookup tupdesc if first time through or if type changes
    tupDesc = get_cached_rowtype(tupType, tupTypmod, op.d.fieldselect.rowcache, null);
    // Find field's attr record.  Note we don't support system columns
    // here: a datum tuple doesn't have valid values for most of the
    // interesting system columns anyway.
    if (fieldnum <= 0) {
      // should never happen
      throw elog(21, $c, 3825, 'ExecEvalFieldSelect')("unsupported reference to system column %d in FieldSelect", fieldnum);
    }
    if (fieldnum > tupDesc.natts) {
      // should never happen
      throw elog(21, $c, 3828, 'ExecEvalFieldSelect')("attribute number %d exceeds number of columns %d", fieldnum, tupDesc.natts);
    }
    attr = TupleDescAttr(tupDesc, fieldnum - 1);
    // Check for dropped column, and force a NULL result if so
    if (attr.attisdropped) {
      op.resnull[0] = true;
      return;
    }
    // Check for type mismatch --- possible after ALTER COLUMN TYPE?
    // As in CheckVarSlotCompatibility, we should but can't check typmod
    if (op.d.fieldselect.resulttype !== attr.atttypid) {
      throw ereport(21, $c, 3842, 'ExecEvalFieldSelect')(errcode(67141764), errmsg("attribute %d has wrong type", fieldnum), errdetail("Table has type %s, but query expects %s.", format_type_be(attr.atttypid), format_type_be(op.d.fieldselect.resulttype)));
    }
    const tmptup = new HeapTupleData();
    // heap_getattr needs a HeapTuple not a bare HeapTupleHeader
    tmptup.t_len = HeapTupleHeaderGetDatumLength(tuple);
    tmptup.t_data = tuple;
    // extract the field
    op.resvalue[0] = heap_getattr(tmptup, fieldnum, tupDesc, op.resnull);
  }
}

/**
 * Deform source tuple, filling in the step's values/nulls arrays, before
 * evaluating individual new values as part of a FieldStore expression.
 * Subsequent steps will overwrite individual elements of the values/nulls
 * arrays with the new field values, and then FIELDSTORE_FORM will build the
 * new tuple value.
 *
 * Source record is in step's result variable.
 */
export function ExecEvalFieldStoreDeForm(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  if (op.resnull[0]) {
    // Convert null input tuple into an all-nulls row
    fillAs(op.d.fieldstore.nulls, "bool", 1, op.d.fieldstore.tupdesc.natts * 1);
  } else {
    // heap_deform_tuple needs a HeapTuple not a bare HeapTupleHeader. We
    // set all the fields in the struct just in case.
    const tupDatum: Datum = op.resvalue[0];
    let tuphdr: HeapTupleHeaderData = null;
    tuphdr = DatumGetHeapTupleHeader(tupDatum);
    const tmptup = new HeapTupleData();
    tmptup.t_len = HeapTupleHeaderGetDatumLength(tuphdr);
    ItemPointerSetInvalid(tmptup.t_self);
    tmptup.t_tableOid = InvalidOid;
    tmptup.t_data = tuphdr;
    heap_deform_tuple(tmptup, op.d.fieldstore.tupdesc, op.d.fieldstore.values, op.d.fieldstore.nulls);
  }
}

/**
 * Compute the new composite datum after each individual field value of a
 * FieldStore expression has been evaluated.
 */
export function ExecEvalFieldStoreForm(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  let tuple: HeapTupleData = null;
  tuple = heap_form_tuple(op.d.fieldstore.tupdesc, op.d.fieldstore.values, op.d.fieldstore.nulls);
  op.resvalue[0] = HeapTupleGetDatum(tuple);
  op.resnull[0] = false;
}

/**
 * Evaluate a rowtype coercion operation.
 * This may require rearranging field positions.
 *
 * Source record is in step's result variable.
 */
export function ExecEvalConvertRowtype(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  let result: HeapTupleData = null;
  let tupDatum: Datum = 0;
  let tuple: HeapTupleHeaderData = null;
  let indesc: TupleDescData = null;
  let outdesc: TupleDescData = null;
  const changed = [false];
  // NULL in -> NULL out
  if (op.resnull[0]) {
    return;
  }
  tupDatum = op.resvalue[0];
  tuple = DatumGetHeapTupleHeader(tupDatum);
  // Lookup tupdescs if first time through or if type changes.  We'd better
  // pin them since type conversion functions could do catalog lookups and
  // hence cause cache invalidation.
  indesc = get_cached_rowtype(op.d.convert_rowtype.inputtype, -1, op.d.convert_rowtype.incache, changed);
  IncrTupleDescRefCount(indesc);
  outdesc = get_cached_rowtype(op.d.convert_rowtype.outputtype, -1, op.d.convert_rowtype.outcache, changed);
  IncrTupleDescRefCount(outdesc);
  // We used to be able to assert that incoming tuples are marked with
  // exactly the rowtype of indesc.  However, now that ExecEvalWholeRowVar
  // might change the tuples' marking to plain RECORD due to inserting
  // aliases, we can only make this weak test:
  // if first time through, or after change, initialize conversion map
  if (changed[0]) {
    let old_cxt: MemoryContextData = null;
    // allocate map in long-lived memory context
    old_cxt = MemoryContextSwitchTo(econtext.ecxt_per_query_memory);
    // prepare map from old to new attribute numbers
    op.d.convert_rowtype.map = convert_tuples_by_name(indesc, outdesc);
    MemoryContextSwitchTo(old_cxt);
  }
  const tmptup = new HeapTupleData();
  // Following steps need a HeapTuple not a bare HeapTupleHeader
  tmptup.t_len = HeapTupleHeaderGetDatumLength(tuple);
  tmptup.t_data = tuple;
  if (op.d.convert_rowtype.map !== null) {
    // Full conversion with attribute rearrangement needed
    result = execute_attr_map_tuple(tmptup, op.d.convert_rowtype.map);
    // Result already has appropriate composite-datum header fields
    op.resvalue[0] = HeapTupleGetDatum(result);
  } else {
    let resulthdr: HeapTupleHeaderData = null;
    // The tuple is physically compatible as-is, but we need to insert the
    // destination rowtype OID in its composite-datum header field, so we
    // have to copy it anyway.  heap_copy_tuple_as_datum() is convenient
    // for making the physical copy.  Note that we aren't expecting to
    // have to flatten any toasted fields: the input was a composite
    // datum, so it shouldn't contain any.  So heap_copy_tuple_as_datum()
    // is overkill here, but its check for external fields is cheap.
    //
    // Copying with indesc verifies that the tuple could be deformed with
    // indesc, which is crucial, as otherwise we would not detect cases
    // where the input tuple and the input tupledesc have gotten out of
    // sync (when executing the attribute map, deforming the tuple does
    // that).  indesc is known to be compatible with outdesc (otherwise
    // we'd have a map), so heap_tuple_set_datum() can then relabel the
    // copy with outdesc's header fields without verifying it against
    // outdesc, which would be more expensive.
    op.resvalue[0] = heap_copy_tuple_as_datum(tmptup, indesc);
    resulthdr = HeapTupleHeaderData.of(DatumGetPointer(op.resvalue[0]));
    heap_tuple_set_datum(resulthdr, outdesc, HeapTupleHeaderGetDatumLength(resulthdr));
  }
  DecrTupleDescRefCount(indesc);
  DecrTupleDescRefCount(outdesc);
}

/**
 * Evaluate "scalar op ANY/ALL (array)".
 *
 * Source array is in our result area, scalar arg is already evaluated into
 * fcinfo->args[0].
 *
 * The operator always yields boolean, and we combine the results across all
 * array elements using OR and AND (for ANY and ALL respectively).  Of course
 * we short-circuit as soon as the result is known.
 */
export function ExecEvalScalarArrayOp(state_: ExprState, op: ExprEvalStep): void {
  const fcinfo: FunctionCallInfoBaseData = op.d.scalararrayop.fcinfo_data;
  const useOr: boolean = op.d.scalararrayop.useOr;
  const strictfunc: boolean = op.d.scalararrayop.finfo.fn_strict;
  let arr: ArrayType = null;
  let nitems: number = 0;
  const result: Datum[] = [0];
  const resultnull = [false];
  // If the array is NULL then we return NULL --- it's not very meaningful
  // to do anything else, even if the operator isn't strict.
  if (op.resnull[0]) {
    return;
  }
  // Else okay to fetch and detoast the array
  arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(op.resvalue[0])));
  // If the array is empty, we return either FALSE or TRUE per the useOr
  // flag.  This is correct even if the scalar is NULL; since we would
  // evaluate the operator zero times, it matters not whether it would want
  // to return NULL.
  nitems = ArrayGetNItems(arr.ndim, arrAt(arr.$add(ArrayType.$size), "i32"));
  if (nitems <= 0) {
    op.resvalue[0] = BoolGetDatum(!useOr);
    op.resnull[0] = false;
    return;
  }
  // If the scalar is NULL, and the function is strict, return NULL; no
  // point in iterating the loop.
  if (fcinfo.args[0].isnull && strictfunc) {
    op.resnull[0] = true;
    return;
  }
  // We arrange to look up info about the element type only once per series
  // of calls, assuming the element type doesn't change underneath us.
  if (op.d.scalararrayop.element_type !== arr.elemtype) {
    get_typlenbyvalalign(arr.elemtype, op.d.scalararrayop.typlen$, op.d.scalararrayop.typbyval$, fieldRef(op.d.scalararrayop, "typalign", "i8"));
    op.d.scalararrayop.element_type = arr.elemtype;
  }
  ExecEvalArrayCompareInternal(fcinfo, arr, op.d.scalararrayop.typlen, op.d.scalararrayop.typbyval, op.d.scalararrayop.typalign, useOr, result, resultnull);
  op.resvalue[0] = result[0];
  op.resnull[0] = resultnull[0];
}

/**
 * Shared helper for ExecEvalScalarArrayOp() and the NULL-LHS fallback for
 * non-strict ExecEvalHashedScalarArrayOp().
 *
 * Callers must handle the strict LHS-is-NULL; return NULL fast path prior to
 * calling this.
 */
export function ExecEvalArrayCompareInternal(fcinfo: FunctionCallInfoBaseData, arr: ArrayType, typlen: number, typbyval: boolean, typalign: number, useOr: boolean, result: Arr<Datum>, resultnull: Arr<boolean>): void {
  let $tmp: Ptr;
  const typalignby: number = typalign_to_alignby(typalign);
  let nitems: number = 0;
  let s: Ptr = null;
  let bitmap$: Mem = null, bitmap = 0;
  let bitmask: number = 0;
  const strictfunc: boolean = fcinfo.flinfo.fn_strict;
  nitems = ArrayGetNItems(arr.ndim, arrAt(arr.$add(ArrayType.$size), "i32"));
  // Initialize result appropriately depending on useOr
  result[0] = BoolGetDatum(!useOr);
  resultnull[0] = false;
  // Loop over the array elements
  s = arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8));
  bitmap$ = memOf($tmp = arr.dataoffset !== 0 ? arr.$add(ArrayType.$size + (8 * arr.ndim)) : null), bitmap = offOf($tmp);
  bitmask = 1;
  for (let i: number = 0; i < nitems; i++) {
    let elt: Datum = 0;
    let thisresult: Datum = 0;
    // Get array element, checking for NULL
    if (bitmap$ !== null && (bitmap$.u8[bitmap] & bitmask) === 0) {
      fcinfo.args[1].value = 0;
      fcinfo.args[1].isnull = true;
    } else {
      elt = fetch_att(s, typbyval, typlen);
      s = typlen > 0 ? s.$add(typlen) : typlen === -1 ? s.$add(VARSIZE_ANY(s)) : s.$add(strlen(s) + 1);
      s = alignPtr(s, typalignby);
      fcinfo.args[1].value = elt;
      fcinfo.args[1].isnull = false;
    }
    // Call comparison function
    if (fcinfo.args[1].isnull && strictfunc) {
      fcinfo.isnull = true;
      thisresult = 0;
    } else {
      fcinfo.isnull = false;
      thisresult = fcinfo.flinfo.fn_addr(fcinfo);
    }
    // Combine results per OR or AND semantics
    if (fcinfo.isnull) {
      resultnull[0] = true;
    } else if (useOr) {
      if (DatumGetBool(thisresult)) {
        result[0] = BoolGetDatum(true);
        resultnull[0] = false;
        break;
        // needn't look at any more elements
      }
    } else {
      if (!DatumGetBool(thisresult)) {
        result[0] = BoolGetDatum(false);
        resultnull[0] = false;
        break;
        // needn't look at any more elements
      }
    }
    // advance bitmap pointer if any
    if (bitmap$ !== null) {
      bitmask <<= 1;
      if (bitmask === 0x100) {
        bitmap++;
        bitmask = 1;
      }
    }
  }
}

/**
 * Hash function for scalar array hash op elements.
 *
 * We use the element type's default hash opclass, and the column collation
 * if the type is collation-sensitive.
 */
export function saop_element_hash(tb: saophash_hash, key: Datum): number {
  const elements_tab: ScalarArrayOpExprHashTable = tb.private_data;
  const fcinfo: FunctionCallInfoBaseData = elements_tab.hash_fcinfo_data;
  let hash: Datum = 0;
  fcinfo.args[0].value = key;
  fcinfo.args[0].isnull = false;
  hash = elements_tab.hash_finfo.fn_addr(fcinfo);
  return DatumGetUInt32(hash);
}

/**
 * Matching function for scalar array hash op elements, to be used in hashtable
 * lookups.
 */
export function saop_hash_element_match(tb: saophash_hash, key1: Datum, key2: Datum): boolean {
  let result: Datum = 0;
  const elements_tab: ScalarArrayOpExprHashTable = tb.private_data;
  const fcinfo: FunctionCallInfoBaseData = elements_tab.op.d.hashedscalararrayop.fcinfo_data;
  fcinfo.args[0].value = key1;
  fcinfo.args[0].isnull = false;
  fcinfo.args[1].value = key2;
  fcinfo.args[1].isnull = false;
  result = elements_tab.op.d.hashedscalararrayop.finfo.fn_addr(fcinfo);
  return DatumGetBool(result);
}

/**
 * Evaluate "scalar op ANY (const array)".
 *
 * Similar to ExecEvalScalarArrayOp, but optimized for faster repeat lookups
 * by building a hashtable on the first lookup.  This hashtable will be reused
 * by subsequent lookups.  Unlike ExecEvalScalarArrayOp, this version only
 * supports OR semantics.
 *
 * Source array is in our result area, scalar arg is already evaluated into
 * fcinfo->args[0].
 *
 * The operator always yields boolean.
 */
export function ExecEvalHashedScalarArrayOp(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  let $tmp: Ptr;
  let elements_tab: ScalarArrayOpExprHashTable = op.d.hashedscalararrayop.elements_tab;
  const fcinfo: FunctionCallInfoBaseData = op.d.hashedscalararrayop.fcinfo_data;
  const inclause: boolean = op.d.hashedscalararrayop.inclause;
  const strictfunc: boolean = op.d.hashedscalararrayop.finfo.fn_strict;
  const scalar: Datum = fcinfo.args[0].value;
  const scalar_isnull: boolean = fcinfo.args[0].isnull;
  const result: Datum[] = [0];
  const resultnull = [false];
  const hashfound = [false];
  // We don't setup a hashed scalar array op if the array const is null.
  // If the scalar is NULL, and the function is strict, return NULL; no
  // point in executing the search.
  if (scalar_isnull && strictfunc) {
    op.resnull[0] = true;
    return;
  }
  // Build the hash table on first evaluation
  if (elements_tab === null) {
    let saop: ScalarArrayOpExpr = null;
    const typlen = [0];
    const typbyval = [false];
    const typalign = byteBox(0);
    let typalignby: number = 0;
    let nitems: number = 0;
    let has_nulls: boolean = false;
    let s: Ptr = null;
    let bitmap$: Mem = null, bitmap = 0;
    let bitmask: number = 0;
    let oldcontext: MemoryContextData = null;
    let arr: ArrayType = null;
    saop = op.d.hashedscalararrayop.saop;
    arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(op.resvalue[0])));
    nitems = ArrayGetNItems(arr.ndim, arrAt(arr.$add(ArrayType.$size), "i32"));
    get_typlenbyvalalign(arr.elemtype, typlen, typbyval, typalign);
    typalignby = typalign_to_alignby(typalign.$m.i8[typalign.$o]);
    oldcontext = MemoryContextSwitchTo(econtext.ecxt_per_query_memory);
    elements_tab = allocOf(ScalarArrayOpExprHashTable, 112);
    op.d.hashedscalararrayop.elements_tab = elements_tab;
    elements_tab.op = op;
    fmgr_info(saop.hashfuncid, elements_tab.hash_finfo);
    elements_tab.hash_finfo.fn_expr = saop as any as Node;
    elements_tab.hash_fcinfo_data.flinfo = elements_tab.hash_finfo;
    elements_tab.hash_fcinfo_data.context = null;
    elements_tab.hash_fcinfo_data.resultinfo = null;
    elements_tab.hash_fcinfo_data.fncollation = saop.inputcollid;
    elements_tab.hash_fcinfo_data.isnull = false;
    elements_tab.hash_fcinfo_data.nargs = 1;
    // Create the hash table sizing it according to the number of elements
    // in the array.  This does assume that the array has no duplicates.
    // If the array happens to contain many duplicate values then it'll
    // just mean that we sized the table a bit on the large side.
    elements_tab.hashtab = saophash_create(CurrentMemoryContext, nitems >>> 0, elements_tab);
    MemoryContextSwitchTo(oldcontext);
    s = arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8));
    bitmap$ = memOf($tmp = arr.dataoffset !== 0 ? arr.$add(ArrayType.$size + (8 * arr.ndim)) : null), bitmap = offOf($tmp);
    bitmask = 1;
    for (let i: number = 0; i < nitems; i++) {
      // Get array element, checking for NULL.
      if (bitmap$ !== null && (bitmap$.u8[bitmap] & bitmask) === 0) {
        has_nulls = true;
      } else {
        let element: Datum = 0;
        element = fetch_att(s, typbyval[0], typlen[0]);
        s = typlen[0] > 0 ? s.$add(typlen[0]) : typlen[0] === -1 ? s.$add(VARSIZE_ANY(s)) : s.$add(strlen(s) + 1);
        s = alignPtr(s, typalignby);
        saophash_insert(elements_tab.hashtab, element, hashfound);
      }
      // Advance bitmap pointer if any.
      if (bitmap$ !== null) {
        bitmask <<= 1;
        if (bitmask === 0x100) {
          bitmap++;
          bitmask = 1;
        }
      }
    }
    // Remember if we had any nulls so that we know if we need to execute
    // non-strict functions with a null lhs value if no match is found.
    op.d.hashedscalararrayop.has_nulls = has_nulls;
    // When we have a non-strict equality function, check and cache the
    // result from looking up a NULL.  Non-strict functions are free to
    // treat a NULL as equal to any other value, e.g. a 0 or an empty
    // string.  Here we perform a linear search over the array and cache
    // the outcome so that we can use that result any time we receive a
    // NULL.
    if (!strictfunc) {
      let null_lhs_result: boolean = false;
      fcinfo.args[0].value = 0;
      fcinfo.args[0].isnull = true;
      ExecEvalArrayCompareInternal(fcinfo, arr, typlen[0], typbyval[0], typalign.$m.i8[typalign.$o], true, result, resultnull);
      null_lhs_result = DatumGetBool(result[0]);
      // invert non-NULL results for NOT IN
      if (!resultnull[0] && !inclause) {
        null_lhs_result = !null_lhs_result;
      }
      op.d.hashedscalararrayop.null_lhs_isnull = resultnull[0];
      op.d.hashedscalararrayop.null_lhs_result = null_lhs_result;
    }
  }
  // When looking up an SQL NULL value with non-strict functions, we defer
  // to the value we cached when building the hash table.
  if (scalar_isnull) {
    op.resnull[0] = op.d.hashedscalararrayop.null_lhs_isnull;
    op.resvalue[0] = BoolGetDatum(op.d.hashedscalararrayop.null_lhs_result);
    return;
  }
  // Check the hash to see if we have a match.
  hashfound[0] = saophash_lookup(elements_tab.hashtab, scalar) !== null;
  // the result depends on if the clause is an IN or NOT IN clause
  if (inclause) {
    result[0] = BoolGetDatum(hashfound[0]); // IN
  } else {
    result[0] = BoolGetDatum(!hashfound[0]); // NOT IN
  }
  resultnull[0] = false;
  // If we didn't find a match in the array, we still might need to handle
  // the possibility of null values.  We didn't put any NULLs into the
  // hashtable, but instead marked if we found any when building the table
  // in has_nulls.
  if (!hashfound[0] && op.d.hashedscalararrayop.has_nulls) {
    if (strictfunc) {
      // We have nulls in the array so a non-null lhs and no match must
      // yield NULL.
      result[0] = 0;
      resultnull[0] = true;
    } else {
      // Execute function will null rhs just once.
      //
      // The hash lookup path will have scribbled on the lhs argument so
      // we need to set it up also (even though we entered this function
      // with it already set).
      fcinfo.args[0].value = scalar;
      fcinfo.args[0].isnull = scalar_isnull;
      fcinfo.args[1].value = 0;
      fcinfo.args[1].isnull = true;
      result[0] = op.d.hashedscalararrayop.finfo.fn_addr(fcinfo);
      resultnull[0] = fcinfo.isnull;
      // Reverse the result for NOT IN clauses since the above function
      // is the equality function and we need not-equals.
      if (!inclause) {
        result[0] = BoolGetDatum(!DatumGetBool(result[0]));
      }
    }
  }
  op.resvalue[0] = result[0];
  op.resnull[0] = resultnull[0];
}

/** Evaluate a NOT NULL domain constraint. */
export function ExecEvalConstraintNotNull(state_: ExprState, op: ExprEvalStep): void {
  if (op.resnull[0]) {
    errsave(op.d.domaincheck.escontext as any as Node, $c, 4487, 'ExecEvalConstraintNotNull')?.(errcode(33575106), errmsg("domain %s does not allow null values", format_type_be(op.d.domaincheck.resulttype)), errdatatype(op.d.domaincheck.resulttype));
  }
}

/** Evaluate a CHECK domain constraint. */
export function ExecEvalConstraintCheck(state_: ExprState, op: ExprEvalStep): void {
  if (!op.d.domaincheck.checknull[0] && !DatumGetBool(op.d.domaincheck.checkvalue[0])) {
    errsave(op.d.domaincheck.escontext as any as Node, $c, 4502, 'ExecEvalConstraintCheck')?.(errcode(67391682), errmsg("value for domain %s violates check constraint \"%s\"", format_type_be(op.d.domaincheck.resulttype), op.d.domaincheck.constraintname), errdomainconstraint(op.d.domaincheck.resulttype, op.d.domaincheck.constraintname));
  }
}

/**
 * Evaluate the various forms of XmlExpr.
 *
 * Arguments have been evaluated into named_argvalue/named_argnull
 * and/or argvalue/argnull arrays.
 */
export function ExecEvalXmlExpr(state_: ExprState, op: ExprEvalStep): void {
  const xexpr: XmlExpr = op.d.xmlexpr.xexpr;
  let value: Datum = 0;
  op.resnull[0] = true; // until we get a result
  op.resvalue[0] = 0;
  switch (xexpr.op) {
    case IS_XMLCONCAT:
      {
        const argvalue: Arr<Datum> = op.d.xmlexpr.argvalue;
        const argnull: Arr<boolean> = op.d.xmlexpr.argnull;
        let values: List = null;
        for (let i: number = 0; i < list_length(xexpr.args); i++) {
          if (!argnull[i]) {
            values = lappend(values, DatumGetPointer(argvalue[i]));
          }
        }
        if (values !== null) {
          op.resvalue[0] = xmlconcat(values) ?? 0;
          op.resnull[0] = false;
        }
      }
      break;
    case IS_XMLFOREST:
      {
        const argvalue: Arr<Datum> = op.d.xmlexpr.named_argvalue;
        const argnull: Arr<boolean> = op.d.xmlexpr.named_argnull;
        let lc: ListCell = null;
        let lc2: ListCell = null;
        let i: number = 0;
        const buf = new StringInfoData();
        initStringInfo(buf);
        i = 0;
        for (let lc__state = { l1: xexpr.named_args, l2: xexpr.arg_names, i: 0 } as ForBothState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, lc2 = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, lc !== null && lc2 !== null); lc__state.i++) {
          const e: Expr = lc.ptr_value;
          const argname: Ptr = lc2.ptr_value.sval;
          if (!argnull[i]) {
            value = argvalue[i];
            appendStringInfo(buf, "<%s>%s</%s>", argname, map_sql_value_to_xml_value(value, exprType(e as any as Node), true), argname);
            op.resnull[0] = false;
          }
          i++;
        }
        if (!op.resnull[0]) {
          let result: Ptr = null;
          result = cstring_to_text_with_len(buf.data, buf.len);
          op.resvalue[0] = result ?? 0;
        }
        pfree(buf.data);
      }
      break;
    case IS_XMLELEMENT:
      op.resvalue[0] = xmlelement(xexpr, op.d.xmlexpr.named_argvalue, op.d.xmlexpr.named_argnull, op.d.xmlexpr.argvalue, op.d.xmlexpr.argnull) ?? 0;
      op.resnull[0] = false;
      break;
    case IS_XMLPARSE:
      {
        const argvalue: Arr<Datum> = op.d.xmlexpr.argvalue;
        const argnull: Arr<boolean> = op.d.xmlexpr.argnull;
        let data: Ptr = null;
        let preserve_whitespace: boolean = false;
        // arguments are known to be text, bool
        if (argnull[0]) {
          return;
        }
        value = argvalue[0];
        data = pg_detoast_datum_packed(DatumGetPointer(value));
        if (argnull[1]) { // probably can't happen
          return;
        }
        value = argvalue[1];
        preserve_whitespace = DatumGetBool(value);
        op.resvalue[0] = xmlparse(data, xexpr.xmloption, preserve_whitespace, null) ?? 0;
        op.resnull[0] = false;
      }
      break;
    case IS_XMLPI:
      {
        let arg: Ptr = null;
        let isnull: boolean = false;
        // optional argument is known to be text
        if (xexpr.args) {
          isnull = op.d.xmlexpr.argnull[0];
          if (isnull) {
            arg = null;
          } else {
            arg = pg_detoast_datum_packed(DatumGetPointer(op.d.xmlexpr.argvalue[0]));
          }
        } else {
          arg = null;
          isnull = false;
        }
        op.resvalue[0] = xmlpi(xexpr.name, arg, isnull, op.resnull) ?? 0;
      }
      break;
    case IS_XMLROOT:
      {
        const argvalue: Arr<Datum> = op.d.xmlexpr.argvalue;
        const argnull: Arr<boolean> = op.d.xmlexpr.argnull;
        let data: Ptr = null;
        let version: Ptr = null;
        let standalone: number = 0;
        // arguments are known to be xml, text, int
        if (argnull[0]) {
          return;
        }
        data = DatumGetXmlP(argvalue[0]);
        if (argnull[1]) {
          version = null;
        } else {
          version = pg_detoast_datum_packed(DatumGetPointer(argvalue[1]));
        } // always present
        standalone = DatumGetInt32(argvalue[2]);
        op.resvalue[0] = xmlroot(data, version, standalone) ?? 0;
        op.resnull[0] = false;
      }
      break;
    case IS_XMLSERIALIZE:
      {
        const argvalue: Arr<Datum> = op.d.xmlexpr.argvalue;
        const argnull: Arr<boolean> = op.d.xmlexpr.argnull;
        // argument type is known to be xml
        if (argnull[0]) {
          return;
        }
        value = argvalue[0];
        op.resvalue[0] = xmltotext_with_options(DatumGetXmlP(value), xexpr.xmloption, xexpr.indent) ?? 0;
        op.resnull[0] = false;
      }
      break;
    case IS_DOCUMENT:
      {
        const argvalue: Arr<Datum> = op.d.xmlexpr.argvalue;
        const argnull: Arr<boolean> = op.d.xmlexpr.argnull;
        // optional argument is known to be xml
        if (argnull[0]) {
          return;
        }
        value = argvalue[0];
        op.resvalue[0] = BoolGetDatum(xml_is_document(DatumGetXmlP(value)));
        op.resnull[0] = false;
      }
      break;
    default:
      throw elog(21, $c, 4724, 'ExecEvalXmlExpr')("unrecognized XML operation");
      break;
  }
}

/** Evaluate a JSON constructor expression. */
export function ExecEvalJsonConstructor(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  let res: Datum = 0;
  const jcstate: JsonConstructorExprState = op.d.json_constructor.jcstate;
  const ctor: JsonConstructorExpr = jcstate.constructor_;
  const is_jsonb: boolean = ctor.returning.format.format_type === JS_FORMAT_JSONB;
  let isnull: boolean = false;
  if (ctor.type_ === JSCTOR_JSON_ARRAY) {
    res = (is_jsonb ? jsonb_build_array_worker : json_build_array_worker)(jcstate.nargs, jcstate.arg_values, jcstate.arg_nulls, jcstate.arg_types, jcstate.constructor_.absent_on_null);
  } else if (ctor.type_ === JSCTOR_JSON_OBJECT) {
    res = (is_jsonb ? jsonb_build_object_worker : json_build_object_worker)(jcstate.nargs, jcstate.arg_values, jcstate.arg_nulls, jcstate.arg_types, jcstate.constructor_.absent_on_null, jcstate.constructor_.unique);
  } else if (ctor.type_ === JSCTOR_JSON_SCALAR) {
    if (jcstate.arg_nulls[0]) {
      res = 0;
      isnull = true;
    } else {
      const value: Datum = jcstate.arg_values[0];
      const outfuncid: Oid = jcstate.arg_type_cache.outfuncid;
      const category: JsonTypeCategory = jcstate.arg_type_cache.category >>> 0;
      if (is_jsonb) {
        res = datum_to_jsonb(value, category, outfuncid);
      } else {
        res = datum_to_json(value, category, outfuncid);
      }
    }
  } else if (ctor.type_ === JSCTOR_JSON_PARSE) {
    if (jcstate.arg_nulls[0]) {
      res = 0;
      isnull = true;
    } else {
      const value: Datum = jcstate.arg_values[0];
      const js: Ptr = pg_detoast_datum(DatumGetPointer(value));
      if (is_jsonb) {
        res = jsonb_from_text(js, true);
      } else {
        json_validate(js, true, true);
        res = value;
      }
    }
  } else {
    throw elog(21, $c, 4801, 'ExecEvalJsonConstructor')("invalid JsonConstructorExpr type %d", ctor.type_);
  }
  op.resvalue[0] = res;
  op.resnull[0] = isnull;
}

/** Evaluate a IS JSON predicate. */
export function ExecEvalJsonIsPredicate(state_: ExprState, op: ExprEvalStep): void {
  const pred: JsonIsPredicate = op.d.is_json.pred;
  const js: Datum = op.resvalue[0];
  const exprtype: Oid = pred.exprBaseType;
  let res: boolean = false;
  if (op.resnull[0]) {
    op.resvalue[0] = BoolGetDatum(false);
    return;
  }
  if (exprtype === TEXTOID || exprtype === JSONOID) {
    const json: Ptr = pg_detoast_datum(DatumGetPointer(js));
    if (pred.item_type === JS_TYPE_ANY) {
      res = true;
    } else {
      switch (json_get_first_token(json, false)) {
        case JSON_TOKEN_OBJECT_START:
          res = pred.item_type === JS_TYPE_OBJECT;
          break;
        case JSON_TOKEN_ARRAY_START:
          res = pred.item_type === JS_TYPE_ARRAY;
          break;
        case JSON_TOKEN_STRING:
        case JSON_TOKEN_NUMBER:
        case JSON_TOKEN_TRUE:
        case JSON_TOKEN_FALSE:
        case JSON_TOKEN_NULL:
          res = pred.item_type === JS_TYPE_SCALAR;
          break;
        default:
          res = false;
          break;
      }
    }
    // Do full parsing pass only for uniqueness check or for JSON text
    // validation.
    if (res && (pred.unique_keys || exprtype === TEXTOID)) {
      res = json_validate(json, pred.unique_keys, false);
    }
  } else if (exprtype === JSONBOID) {
    if (pred.item_type === JS_TYPE_ANY) {
      res = true;
    } else {
      const jb: Jsonb = DatumGetJsonbP(js);
      switch (pred.item_type) {
        case JS_TYPE_OBJECT:
          res = (readU32(VARDATA(jb)) & 0x20000000) !== 0;
          break;
        case JS_TYPE_ARRAY:
          res = (readU32(VARDATA(jb)) & 0x40000000) !== 0 && !((readU32(VARDATA(jb)) & 0x10000000) !== 0);
          break;
        case JS_TYPE_SCALAR:
          res = (readU32(VARDATA(jb)) & 0x40000000) !== 0 && (readU32(VARDATA(jb)) & 0x10000000) !== 0;
          break;
        default:
          res = false;
          break;
      }
    }
    // Key uniqueness check is redundant for jsonb
  } else {
    res = false;
  }
  op.resvalue[0] = BoolGetDatum(res);
}

/**
 * Evaluate a jsonpath against a document, whose values (if not NULL) have been
 * saved in op->d.jsonexpr.jsestate.
 *
 * This step is reached even if the document or the jsonpath is NULL, so that
 * JsonExprState.error and JsonExprState.empty are reset for every row before
 * the ON ERROR / ON EMPTY steps look at them.  In that case, the result is
 * NULL and jsonpath evaluation is skipped, as are the ON ERROR / ON EMPTY
 * steps; the NULL is still passed through the coercion steps, if any, so that
 * the constraints of a RETURNING domain type are checked.
 *
 * If an error occurs during JsonPath* evaluation or when coercing its result
 * to the RETURNING type, JsonExprState.error is set to true, provided the
 * ON ERROR behavior is not ERROR.  Similarly, if JsonPath{Query|Value}() found
 * no matching items, JsonExprState.empty is set to true, provided the ON EMPTY
 * behavior is not ERROR.  That is to signal to the subsequent steps that check
 * those flags to return the ON ERROR / ON EMPTY expression.
 *
 * Return value is the step address to be performed next.  It will be one of
 * jump_error, jump_empty, jump_eval_coercion, or jump_end, all given in
 * op->d.jsonexpr.jsestate.
 */
export function ExecEvalJsonExprPath(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): number {
  const jsestate: JsonExprState = op.d.jsonexpr.jsestate;
  const jsexpr: JsonExpr = jsestate.jsexpr;
  let item: Datum = 0;
  let path: JsonPath = null;
  const throw_error: boolean = jsexpr.on_error.btype === JSON_BEHAVIOR_ERROR;
  const error = [false];
  const empty = [false];
  const jump_eval_coercion: number = jsestate.jump_eval_coercion;
  let val_string: Ptr = null;
  // Set error/empty to false.
  jsestate.error.$zero();
  jsestate.empty.$zero();
  // Also reset ErrorSaveContext contents for the next row.
  if (jsestate.escontext.details_wanted) {
    jsestate.escontext.error_data = null;
    jsestate.escontext.details_wanted = false;
  }
  jsestate.escontext.error_occurred = false;
  // Return NULL if formatted_expr or pathspec is NULL, skipping the ON
  // ERROR and ON EMPTY steps.  If the RETURNING type is a domain with
  // constraints, the NULL must still be coerced to it so that the
  // constraints are checked.
  if (jsestate.formatted_expr.isnull || jsestate.pathspec.isnull) {
    op.resvalue[0] = 0;
    op.resnull[0] = true;
    if (jump_eval_coercion >= 0) {
      return jump_eval_coercion;
    } else {
      return jsestate.jump_end;
    }
  }
  item = jsestate.formatted_expr.value;
  path = DatumGetJsonPathP(jsestate.pathspec.value);
  switch (jsexpr.op) {
    case JSON_EXISTS_OP:
      {
        const exists: boolean = JsonPathExists(item, path, !throw_error ? error : null, jsestate.args);
        if (!error[0]) {
          op.resnull[0] = false;
          op.resvalue[0] = BoolGetDatum(exists);
        }
      }
      break;
    case JSON_QUERY_OP:
      op.resvalue[0] = JsonPathQuery(item, path, jsexpr.wrapper, empty, !throw_error ? error : null, jsestate.args, jsexpr.column_name);
      op.resnull[0] = DatumGetPointer(op.resvalue[0]) === null;
      break;
    case JSON_VALUE_OP:
      {
        const jbv: JsonbValue = JsonPathValue(item, path, empty, !throw_error ? error : null, jsestate.args, jsexpr.column_name);
        if (jbv === null) {
          // Will be coerced with json_populate_type(), if needed.
          op.resvalue[0] = 0;
          op.resnull[0] = true;
        } else if (!error[0] && !empty[0]) {
          if (jsexpr.returning.typid === JSONOID || jsexpr.returning.typid === JSONBOID) {
            val_string = DatumGetCString(DirectFunctionCall1Coll(jsonb_out, 0, JsonbPGetDatum(JsonbValueToJsonb(jbv))));
            op.resnull[0] = false;
          } else if (jsexpr.use_json_coercion) {
            op.resvalue[0] = JsonbPGetDatum(JsonbValueToJsonb(jbv));
            op.resnull[0] = false;
          } else {
            // ExecGetJsonValueItemString() sets *op->resnull.
            val_string = ExecGetJsonValueItemString(jbv, op.resnull);
            // Simply convert to the default RETURNING type (text)
            // if no coercion needed.
            if (!jsexpr.use_io_coercion) {
              op.resvalue[0] = DirectFunctionCall1Coll(textin, 0, CStringGetDatum(val_string));
            }
          }
        }
        break;
      }
    // JSON_TABLE_OP can't happen here
    default:
      throw elog(21, $c, 5033, 'ExecEvalJsonExprPath')("unrecognized SQL/JSON expression op %d", jsexpr.op | 0);
      return 0;
  }
  // Coerce the result value to the RETURNING type by calling its input
  // function.
  if (!op.resnull[0] && jsexpr.use_io_coercion) {
    let fcinfo: FunctionCallInfoBaseData = null;
    fcinfo = jsestate.input_fcinfo;
    fcinfo.args[0].value = val_string ?? 0;
    fcinfo.args[0].isnull = op.resnull[0];
    // Second and third arguments are already set up in
    // ExecInitJsonExpr().
    fcinfo.isnull = false;
    op.resvalue[0] = fcinfo.flinfo.fn_addr(fcinfo);
    if (jsestate.escontext !== null && (jsestate.escontext as any as Node).type === T_ErrorSaveContext && jsestate.escontext.error_occurred) {
      error[0] = true;
    }
  }
  // When setting up the ErrorSaveContext (if needed) for capturing the
  // errors that occur when coercing the JsonBehavior expression, set
  // details_wanted to be able to show the actual error message as the
  // DETAIL of the error message that tells that it is the JsonBehavior
  // expression that caused the error; see ExecEvalJsonCoercionFinish().
  // Handle ON EMPTY.
  if (empty[0]) {
    op.resvalue[0] = 0;
    op.resnull[0] = true;
    if (jsexpr.on_empty) {
      if (jsexpr.on_empty.btype !== JSON_BEHAVIOR_ERROR) {
        jsestate.empty.value = BoolGetDatum(true);
        // Set up to catch coercion errors of the ON EMPTY value.
        jsestate.escontext.error_occurred = false;
        jsestate.escontext.details_wanted = true;
        // Jump to end if the ON EMPTY behavior is to return NULL
        return jsestate.jump_empty >= 0 ? jsestate.jump_empty : jsestate.jump_end;
      }
    } else if (jsexpr.on_error.btype !== JSON_BEHAVIOR_ERROR) {
      jsestate.error.value = BoolGetDatum(true);
      // Set up to catch coercion errors of the ON ERROR value.
      jsestate.escontext.error_occurred = false;
      jsestate.escontext.details_wanted = true;
      // Jump to end if the ON ERROR behavior is to return NULL
      return jsestate.jump_error >= 0 ? jsestate.jump_error : jsestate.jump_end;
    }
    if (jsexpr.column_name) {
      throw ereport(21, $c, 5101, 'ExecEvalJsonExprPath')(errcode(84672642), errmsg("no SQL/JSON item found for specified path of column \"%s\"", jsexpr.column_name));
    } else {
      throw ereport(21, $c, 5106, 'ExecEvalJsonExprPath')(errcode(84672642), errmsg("no SQL/JSON item found for specified path"));
    }
  }
  // ON ERROR. Wouldn't get here if the behavior is ERROR, because they
  // would have already been thrown.
  if (error[0]) {
    op.resvalue[0] = 0;
    op.resnull[0] = true;
    jsestate.error.value = BoolGetDatum(true);
    // Set up to catch coercion errors of the ON ERROR value.
    jsestate.escontext.error_occurred = false;
    jsestate.escontext.details_wanted = true;
    // Jump to end if the ON ERROR behavior is to return NULL
    return jsestate.jump_error >= 0 ? jsestate.jump_error : jsestate.jump_end;
  }
  return jump_eval_coercion >= 0 ? jump_eval_coercion : jsestate.jump_end;
}

/**
 * Convert the given JsonbValue to its C string representation
 *
 * *resnull is set if the JsonbValue is a jbvNull.
 */
export function ExecGetJsonValueItemString(item: JsonbValue, resnull: Arr<boolean>): Ptr {
  resnull[0] = false;
  // get coercion state reference and datum of the corresponding SQL type
  switch (item.type) {
    case jbvNull:
      resnull[0] = true;
      return null;
    case jbvString:
      {
        const str: Ptr = palloc(item.val.string.len + 1);
        memcpy(str, item.val.string.val, item.val.string.len);
        str.$m.i8[str.$o + item.val.string.len] = 0 /* \x0 */;
        return str;
      }
    case jbvNumeric:
      return DatumGetCString(DirectFunctionCall1Coll(numeric_out, 0, NumericGetDatum(item.val.numeric)));
    case jbvBool:
      return DatumGetCString(DirectFunctionCall1Coll(boolout, 0, BoolGetDatum(item.val.boolean)));
    case jbvDatetime:
      switch (item.val.datetime.typid) {
        case DATEOID:
          return DatumGetCString(DirectFunctionCall1Coll(date_out, 0, item.val.datetime.value));
        case TIMEOID:
          return DatumGetCString(DirectFunctionCall1Coll(time_out, 0, item.val.datetime.value));
        case TIMETZOID:
          return DatumGetCString(DirectFunctionCall1Coll(timetz_out, 0, item.val.datetime.value));
        case TIMESTAMPOID:
          return DatumGetCString(DirectFunctionCall1Coll(timestamp_out, 0, item.val.datetime.value));
        case TIMESTAMPTZOID:
          return DatumGetCString(DirectFunctionCall1Coll(timestamptz_out, 0, item.val.datetime.value));
        default:
          throw elog(21, $c, 5184, 'ExecGetJsonValueItemString')("unexpected jsonb datetime type oid %u", item.val.datetime.typid);
      }
      break;
    case jbvArray:
    case jbvObject:
    case jbvBinary:
      return DatumGetCString(DirectFunctionCall1Coll(jsonb_out, 0, JsonbPGetDatum(JsonbValueToJsonb(item))));
    default:
      throw elog(21, $c, 5196, 'ExecGetJsonValueItemString')("unexpected jsonb value type %d", item.type);
  }
  resnull[0] = true;
  return null;
}

/**
 * Coerce a jsonb value produced by ExecEvalJsonExprPath() or an ON ERROR /
 * ON EMPTY behavior expression to the target type.
 *
 * Any soft errors that occur here will be checked by
 * EEOP_JSONEXPR_COERCION_FINISH that will run after this.
 */
export function ExecEvalJsonCoercion(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const escontext: ErrorSaveContext = op.d.jsonexpr_coercion.escontext;
  // If an error was saved while evaluating the ON ERROR or ON EMPTY DEFAULT
  // expression whose result we are to coerce, that result is going to be
  // discarded when the following COERCION_FINISH step throws the error.
  // Don't coerce it; doing so might throw a hard error or overwrite the
  // saved error.
  if (escontext !== null && (escontext as any as Node).type === T_ErrorSaveContext && escontext.error_occurred) {
    op.resnull[0] = true;
    op.resvalue[0] = 0;
    return;
  }
  // Prepare to call json_populate_type() to coerce the boolean result of
  // JSON_EXISTS_OP to the target type.  If the target type is integer or a
  // domain over integer, call the boolean-to-integer cast function instead,
  // because the integer's input function (which is what
  // json_populate_type() calls to coerce to scalar target types) doesn't
  // accept boolean literals as valid input.  We only have a special case
  // for integer and domains thereof as it seems common to use those types
  // for EXISTS columns in JSON_TABLE().
  if (op.d.jsonexpr_coercion.exists_coerce) {
    if (op.d.jsonexpr_coercion.exists_cast_to_int) {
      // Check domain constraints if any.
      if (op.d.jsonexpr_coercion.exists_check_domain && !domain_check_safe(op.resvalue[0], op.resnull[0], op.d.jsonexpr_coercion.targettype, op.d.jsonexpr_coercion.json_coercion_cache$, econtext.ecxt_per_query_memory, escontext as any as Node)) {
        op.resnull[0] = true;
        op.resvalue[0] = 0;
      } else {
        op.resvalue[0] = DirectFunctionCall1Coll(bool_int4, 0, op.resvalue[0]);
      }
      return;
    }
    op.resvalue[0] = DirectFunctionCall1Coll(jsonb_in, 0, DatumGetBool(op.resvalue[0]) ? CStringGetDatum($("true")) : CStringGetDatum($("false")));
  }
  op.resvalue[0] = json_populate_type(op.resvalue[0], JSONBOID, op.d.jsonexpr_coercion.targettype, op.d.jsonexpr_coercion.targettypmod, op.d.jsonexpr_coercion.json_coercion_cache$, econtext.ecxt_per_query_memory, op.resnull, op.d.jsonexpr_coercion.omit_quotes, escontext as any as Node);
}

export function GetJsonBehaviorValueString(behavior: JsonBehavior): Ptr {
  // The order of array elements must correspond to the order of
  // JsonBehaviorType members.
  const behavior_names: Arr<Ptr> = [$("NULL"), $("ERROR"), $("EMPTY"), $("TRUE"), $("FALSE"), $("UNKNOWN"), $("EMPTY ARRAY"), $("EMPTY OBJECT"), $("DEFAULT")];
  return pstrdup(behavior_names[behavior.btype]);
}

/**
 * Checks if an error occurred in ExecEvalJsonCoercion().  If so, this sets
 * JsonExprState.error to trigger the ON ERROR handling steps, unless the
 * error is thrown when coercing a JsonBehavior value.
 */
export function ExecEvalJsonCoercionFinish(state_: ExprState, op: ExprEvalStep): void {
  const jsestate: JsonExprState = op.d.jsonexpr.jsestate;
  if (jsestate.escontext !== null && (jsestate.escontext as any as Node).type === T_ErrorSaveContext && jsestate.escontext.error_occurred) {
    // jsestate->error or jsestate->empty being set means that the error
    // occurred when coercing the JsonBehavior value.  Throw the error in
    // that case with the actual coercion error message shown in the
    // DETAIL part.
    if (DatumGetBool(jsestate.error.value)) {
      throw ereport(21, $c, 5319, 'ExecEvalJsonCoercionFinish')(errcode(67141764), errmsg("could not coerce %s expression (%s) to the RETURNING type", "ON ERROR", GetJsonBehaviorValueString(jsestate.jsexpr.on_error)), errdetail("%s", jsestate.escontext.error_data.message));
    // - translator: first %s is a SQL/JSON clause (e.g. ON ERROR)
    } else if (DatumGetBool(jsestate.empty.value)) {
      throw ereport(21, $c, 5327, 'ExecEvalJsonCoercionFinish')(errcode(67141764), errmsg("could not coerce %s expression (%s) to the RETURNING type", "ON EMPTY", GetJsonBehaviorValueString(jsestate.jsexpr.on_empty)), errdetail("%s", jsestate.escontext.error_data.message));
    }
    // - translator: first %s is a SQL/JSON clause (e.g. ON ERROR)
    op.resvalue[0] = 0;
    op.resnull[0] = true;
    jsestate.error.value = BoolGetDatum(true);
    // Reset for next use such as for catching errors when coercing a
    // JsonBehavior expression.
    jsestate.escontext.error_occurred = false;
    jsestate.escontext.details_wanted = true;
  }
}

/**
 * ExecEvalGroupingFunc
 *
 * Computes a bitmask with a bit for each (unevaluated) argument expression
 * (rightmost arg is least significant bit).
 *
 * A bit is set if the corresponding expression is NOT part of the set of
 * grouping expressions in the current grouping set.
 */
export function ExecEvalGroupingFunc(state_: ExprState, op: ExprEvalStep): void {
  const aggstate: AggState = state_.parent as any as AggState;
  let result: number = 0;
  const grouped_cols: Bitmapset = aggstate.grouped_cols;
  let lc: ListCell = null;
  for (let lc__state = { l: op.d.grouping_func.clauses, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const attnum: number = lc.int_value;
    result <<= 1;
    if (!bms_is_member(attnum, grouped_cols)) {
      result |= 1;
    }
  }
  op.resvalue[0] = Int32GetDatum(result);
  op.resnull[0] = false;
}

/**
 * ExecEvalMergeSupportFunc
 *
 * Returns information about the current MERGE action for its RETURNING list.
 */
export function ExecEvalMergeSupportFunc(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const mtstate: ModifyTableState = state_.parent as any as ModifyTableState;
  const relaction: MergeActionState = mtstate.mt_merge_action;
  if (relaction === null) {
    throw elog(21, $c, 5393, 'ExecEvalMergeSupportFunc')("no merge action in progress");
  }
  // Return the MERGE action ("INSERT", "UPDATE", or "DELETE")
  switch (relaction.mas_action.commandType) {
    case CMD_INSERT:
      op.resvalue[0] = cstring_to_text_with_len($("INSERT"), 6) ?? 0;
      op.resnull[0] = false;
      break;
    case CMD_UPDATE:
      op.resvalue[0] = cstring_to_text_with_len($("UPDATE"), 6) ?? 0;
      op.resnull[0] = false;
      break;
    case CMD_DELETE:
      op.resvalue[0] = cstring_to_text_with_len($("DELETE"), 6) ?? 0;
      op.resnull[0] = false;
      break;
    case CMD_NOTHING:
      throw elog(21, $c, 5411, 'ExecEvalMergeSupportFunc')("unexpected merge action: DO NOTHING");
      break;
    default:
      throw elog(21, $c, 5414, 'ExecEvalMergeSupportFunc')("unrecognized commandType: %d", relaction.mas_action.commandType | 0);
  }
}

/** Hand off evaluation of a subplan to nodeSubplan.c */
export function ExecEvalSubPlan(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const sstate: SubPlanState = op.d.subplan.sstate;
  // could potentially be nested, so make sure there's enough stack
  check_stack_depth();
  op.resvalue[0] = ExecSubPlan(sstate, econtext, op.resnull);
}

/**
 * Evaluate a wholerow Var expression.
 *
 * Returns a Datum whose value is the value of a whole-row range variable
 * with respect to given expression context.
 */
export function ExecEvalWholeRowVar(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const variable: Var = op.d.wholerow.var;
  let slot: TupleTableSlot = null;
  let output_tupdesc: TupleDescData = null;
  let oldcontext: MemoryContextData = null;
  let dtuple: HeapTupleHeaderData = null;
  let tuple: HeapTupleData = null;
  // This was checked by ExecInitExpr
  // Get the input slot we want
  switch (variable.varno) {
    case INNER_VAR:
      // get the tuple from the inner node
      slot = econtext.ecxt_innertuple;
      break;
    case OUTER_VAR:
      // get the tuple from the outer node
      slot = econtext.ecxt_outertuple;
      break;
    // INDEX_VAR is handled by default case
    default:
      // Get the tuple from the relation being scanned.
      //
      // By default, this uses the "scan" tuple slot, but a wholerow Var
      // in the RETURNING list may explicitly refer to OLD/NEW.  If the
      // OLD/NEW row doesn't exist, we just return NULL.
      switch (variable.varreturningtype) {
        case VAR_RETURNING_DEFAULT:
          slot = econtext.ecxt_scantuple;
          break;
        case VAR_RETURNING_OLD:
          if (state_.flags & EEO_FLAG_OLD_IS_NULL) {
            op.resvalue[0] = 0;
            op.resnull[0] = true;
            return;
          }
          slot = econtext.ecxt_oldtuple;
          break;
        case VAR_RETURNING_NEW:
          if (state_.flags & EEO_FLAG_NEW_IS_NULL) {
            op.resvalue[0] = 0;
            op.resnull[0] = true;
            return;
          }
          slot = econtext.ecxt_newtuple;
          break;
      }
      break;
  }
  // Apply the junkfilter if any
  if (op.d.wholerow.junkFilter !== null) {
    slot = ExecFilterJunk(op.d.wholerow.junkFilter, slot);
  }
  // If first time through, obtain tuple descriptor and check compatibility.
  //
  // XXX: It'd be great if this could be moved to the expression
  // initialization phase, but due to using slots that's currently not
  // feasible.
  if (op.d.wholerow.first) {
    // optimistically assume we don't need slow path
    op.d.wholerow.slow = false;
    // If the Var identifies a named composite type, we must check that
    // the actual tuple type is compatible with it.
    if (variable.vartype !== RECORDOID) {
      let var_tupdesc: TupleDescData = null;
      let slot_tupdesc: TupleDescData = null;
      // We really only care about numbers of attributes and data types.
      // Also, we can ignore type mismatch on columns that are dropped
      // in the destination type, so long as (1) the physical storage
      // matches or (2) the actual column value is NULL.  Case (1) is
      // helpful in some cases involving out-of-date cached plans, while
      // case (2) is expected behavior in situations such as an INSERT
      // into a table with dropped columns (the planner typically
      // generates an INT4 NULL regardless of the dropped column type).
      // If we find a dropped column and cannot verify that case (1)
      // holds, we have to use the slow path to check (2) for each row.
      //
      // If vartype is a domain over composite, just look through that
      // to the base composite type.
      var_tupdesc = lookup_rowtype_tupdesc_domain(variable.vartype, -1, false);
      slot_tupdesc = slot.tts_tupleDescriptor;
      if (var_tupdesc.natts !== slot_tupdesc.natts) {
        throw ereport(21, $c, 5551, 'ExecEvalWholeRowVar')(errcode(67141764), errmsg("table row type and query-specified row type do not match"), errdetail_plural($("Table row contains %d attribute, but query expects %d."), $("Table row contains %d attributes, but query expects %d."), slot_tupdesc.natts, slot_tupdesc.natts, var_tupdesc.natts));
      }
      for (let i: number = 0; i < var_tupdesc.natts; i++) {
        const vattr: FormData_pg_attribute = TupleDescAttr(var_tupdesc, i);
        const sattr: FormData_pg_attribute = TupleDescAttr(slot_tupdesc, i);
        if (vattr.atttypid === sattr.atttypid) {
          continue;
        }
        // no worries
        if (!vattr.attisdropped) {
          throw ereport(21, $c, 5568, 'ExecEvalWholeRowVar')(errcode(67141764), errmsg("table row type and query-specified row type do not match"), errdetail("Table has type %s at ordinal position %d, but query expects %s.", format_type_be(sattr.atttypid), i + 1, format_type_be(vattr.atttypid)));
        }
        if (vattr.attlen !== sattr.attlen || vattr.attalign !== sattr.attalign) {
          op.d.wholerow.slow = true; // need to check for nulls
        }
      }
      // Use the variable's declared rowtype as the descriptor for the
      // output values.  In particular, we *must* absorb any
      // attisdropped markings.
      oldcontext = MemoryContextSwitchTo(econtext.ecxt_per_query_memory);
      output_tupdesc = CreateTupleDescCopy(var_tupdesc);
      MemoryContextSwitchTo(oldcontext);
      if (var_tupdesc.tdrefcount >= 0) {
        DecrTupleDescRefCount(var_tupdesc);
      }
    } else {
      // In the RECORD case, we use the input slot's rowtype as the
      // descriptor for the output values, modulo possibly assigning new
      // column names below.
      oldcontext = MemoryContextSwitchTo(econtext.ecxt_per_query_memory);
      output_tupdesc = CreateTupleDescCopy(slot.tts_tupleDescriptor);
      MemoryContextSwitchTo(oldcontext);
      // It's possible that the input slot is a relation scan slot and
      // so is marked with that relation's rowtype.  But we're supposed
      // to be returning RECORD, so reset to that.
      output_tupdesc.tdtypeid = RECORDOID;
      output_tupdesc.tdtypmod = -1;
      // We already got the correct physical datatype info above, but
      // now we should try to find the source RTE and adopt its column
      // aliases, since it's unlikely that the input slot has the
      // desired names.
      //
      // If we can't locate the RTE, assume the column names we've got
      // are OK.  (As of this writing, the only cases where we can't
      // locate the RTE are in execution of trigger WHEN clauses, and
      // then the Var will have the trigger's relation's rowtype, so its
      // names are fine.)  Also, if the creator of the RTE didn't bother
      // to fill in an eref field, assume our column names are OK. (This
      // happens in COPY, and perhaps other places.)
      if (econtext.ecxt_estate !== null && variable.varno >>> 0 <= econtext.ecxt_estate.es_range_table_size) {
        const rte: RangeTblEntry = exec_rt_fetch(variable.varno >>> 0, econtext.ecxt_estate);
        if (rte.eref) {
          ExecTypeSetColNames(output_tupdesc, rte.eref.colnames);
        }
      }
    }
    // Bless the tupdesc if needed, and save it in the execution state
    op.d.wholerow.tupdesc = BlessTupleDesc(output_tupdesc);
    op.d.wholerow.first = false;
  }
  // Make sure all columns of the slot are accessible in the slot's
  // Datum/isnull arrays.
  slot_getallattrs(slot);
  if (op.d.wholerow.slow) {
    // Check to see if any dropped attributes are non-null
    const tupleDesc: TupleDescData = slot.tts_tupleDescriptor;
    const var_tupdesc: TupleDescData = op.d.wholerow.tupdesc;
    for (let i: number = 0; i < var_tupdesc.natts; i++) {
      const vattr: CompactAttribute = TupleDescCompactAttr(var_tupdesc, i);
      const sattr: CompactAttribute = TupleDescCompactAttr(tupleDesc, i);
      if (!vattr.attisdropped) {
        continue;
      }
      // already checked non-dropped cols
      if (slot.tts_isnull[i]) {
        continue;
      }
      // null is always okay
      if (vattr.attlen !== sattr.attlen || vattr.attalignby !== sattr.attalignby) {
        throw ereport(21, $c, 5667, 'ExecEvalWholeRowVar')(errcode(67141764), errmsg("table row type and query-specified row type do not match"), errdetail("Physical storage mismatch on dropped attribute at ordinal position %d.", i + 1));
      }
    }
  }
  // Build a composite datum, making sure any toasted fields get detoasted.
  //
  // (Note: it is critical that we not change the slot's state here.)
  tuple = toast_build_flattened_tuple(slot.tts_tupleDescriptor, slot.tts_values, slot.tts_isnull);
  dtuple = tuple.t_data;
  // Label the datum with the composite type info we identified before.
  //
  // (Note: we could skip doing this by passing op->d.wholerow.tupdesc to
  // the tuple build step; but that seems a tad risky so let's not.)
  //
  // XXX: What is the risk mentioned here? Not following... If the tuple
  // descriptors disagree, we're royally screwed, regardless of which
  // tupledesc is used for heap_tuple_set_datum()?
  heap_tuple_set_datum(dtuple, op.d.wholerow.tupdesc, tuple.t_len);
  op.resvalue[0] = dtuple ?? 0;
  op.resnull[0] = false;
}

export function ExecEvalSysVar(state_: ExprState, op: ExprEvalStep, econtext: ExprContext, slot: TupleTableSlot): void {
  let d: Datum = 0;
  // OLD/NEW system attribute is NULL if OLD/NEW row is NULL
  if (op.d.var.varreturningtype === VAR_RETURNING_OLD && (state_.flags & EEO_FLAG_OLD_IS_NULL) !== 0 || op.d.var.varreturningtype === VAR_RETURNING_NEW && (state_.flags & EEO_FLAG_NEW_IS_NULL) !== 0) {
    op.resvalue[0] = 0;
    op.resnull[0] = true;
    return;
  }
  // slot_getsysattr has sufficient defenses against bad attnums
  d = slot_getsysattr(slot, op.d.var.attnum, op.resnull);
  op.resvalue[0] = d;
  // this ought to be unreachable, but it's cheap enough to check
  if (op.resnull[0]) {
    throw elog(21, $c, 5725, 'ExecEvalSysVar')("failed to fetch attribute from slot");
  }
}

/**
 * Transition value has not been initialized. This is the first non-NULL input
 * value for a group. We use it as the initial value for transValue.
 */
export function ExecAggInitGroup(aggstate: AggState, pertrans: AggStatePerTransData, pergroup: AggStatePerGroupData, aggcontext: ExprContext): void {
  const fcinfo: FunctionCallInfoBaseData = pertrans.transfn_fcinfo;
  let oldContext: MemoryContextData = null;
  // We must copy the datum into aggcontext if it is pass-by-ref. We do not
  // need to pfree the old transValue, since it's NULL.  (We already checked
  // that the agg's input type is binary-compatible with its transtype, so
  // straight copy here is OK.)
  oldContext = MemoryContextSwitchTo(aggcontext.ecxt_per_tuple_memory);
  pergroup.transValue = datumCopy(fcinfo.args[1].value, pertrans.transtypeByVal, pertrans.transtypeLen);
  pergroup.transValueIsNull = false;
  pergroup.noTransValue = false;
  MemoryContextSwitchTo(oldContext);
}

/**
 * Ensure that the new transition value is stored in the aggcontext,
 * rather than the per-tuple context.  This should be invoked only when
 * we know (a) the transition data type is pass-by-reference, and (b)
 * the newValue is distinct from the oldValue.
 *
 * NB: This can change the current memory context.
 *
 * We copy the presented newValue into the aggcontext, except when the datum
 * points to a R/W expanded object that is already a child of the aggcontext,
 * in which case we need not copy.  We then delete the oldValue, if not null.
 *
 * If the presented datum points to a R/W expanded object that is a child of
 * some other context, ideally we would just reparent it under the aggcontext.
 * Unfortunately, that doesn't work easily, and it wouldn't help anyway for
 * aggregate-aware transfns.  We expect that a transfn that deals in expanded
 * objects and is aware of the memory management conventions for aggregate
 * transition values will (1) on first call, return a R/W expanded object that
 * is already in the right context, allowing us to do nothing here, and (2) on
 * subsequent calls, modify and return that same object, so that control
 * doesn't even reach here.  However, if we have a generic transfn that
 * returns a new R/W expanded object (probably in the per-tuple context),
 * reparenting that result would cause problems.  We'd pass that R/W object to
 * the next invocation of the transfn, and then it would be at liberty to
 * change or delete that object, and if it deletes it then our own attempt to
 * delete the now-old transvalue afterwards would be a double free.  We avoid
 * this problem by forcing the stored transvalue to always be a flat
 * non-expanded object unless the transfn is visibly doing aggregate-aware
 * memory management.  This is somewhat inefficient, but the best answer to
 * that is to write a smarter transfn.
 */
export function ExecAggCopyTransValue(aggstate: AggState, pertrans: AggStatePerTransData, newValue: Datum, newValueIsNull: boolean, oldValue: Datum, oldValueIsNull: boolean): Datum {
  if (!newValueIsNull) {
    MemoryContextSwitchTo(aggstate.curaggcontext.ecxt_per_tuple_memory);
    if ((pertrans.transtypeLen !== -1 ? 0 : +VARATT_IS_EXTERNAL_EXPANDED_RW(DatumGetPointer(newValue))) !== 0 && MemoryContextGetParent(DatumGetEOHP(newValue).eoh_context) === CurrentMemoryContext) {
    } else {
      // do nothing
      newValue = datumCopy(newValue, pertrans.transtypeByVal, pertrans.transtypeLen);
    }
  } else {
    // Ensure that AggStatePerGroup->transValue ends up being 0, so
    // callers can safely compare newValue/oldValue without having to
    // check their respective nullness.
    newValue = 0;
  }
  if (!oldValueIsNull) {
    if (pertrans.transtypeLen !== -1 ? 0 : +VARATT_IS_EXTERNAL_EXPANDED_RW(DatumGetPointer(oldValue))) {
      DeleteExpandedObject(oldValue);
    } else {
      pfree(DatumGetPointer(oldValue));
    }
  }
  return newValue;
}

/**
 * ExecEvalPreOrderedDistinctSingle
 *   Returns true when the aggregate transition value Datum is distinct
 *   from the previous input Datum and returns false when the input Datum
 *   matches the previous input Datum.
 */
export function ExecEvalPreOrderedDistinctSingle(aggstate: AggState, pertrans: AggStatePerTransData): boolean {
  const value: Datum = pertrans.transfn_fcinfo.args[1].value;
  const isnull: boolean = pertrans.transfn_fcinfo.args[1].isnull;
  if (!pertrans.haslast || pertrans.lastisnull !== isnull || !isnull && !DatumGetBool(FunctionCall2Coll(pertrans.equalfnOne, pertrans.aggCollation, pertrans.lastdatum, value))) {
    if (pertrans.haslast && !pertrans.inputtypeByVal && !pertrans.lastisnull) {
      pfree(DatumGetPointer(pertrans.lastdatum));
    }
    pertrans.haslast = true;
    if (!isnull) {
      let oldContext: MemoryContextData = null;
      oldContext = MemoryContextSwitchTo(aggstate.curaggcontext.ecxt_per_tuple_memory);
      pertrans.lastdatum = datumCopy(value, pertrans.inputtypeByVal, pertrans.inputtypeLen);
      MemoryContextSwitchTo(oldContext);
    } else {
      pertrans.lastdatum = 0;
    }
    pertrans.lastisnull = isnull;
    return true;
  }
  return false;
}

/**
 * ExecEvalPreOrderedDistinctMulti
 *   Returns true when the aggregate input is distinct from the previous
 *   input and returns false when the input matches the previous input, or
 *   when there was no previous input.
 */
export function ExecEvalPreOrderedDistinctMulti(aggstate: AggState, pertrans: AggStatePerTransData): boolean {
  const tmpcontext: ExprContext = aggstate.tmpcontext;
  let isdistinct: boolean = false; // for now
  let save_outer: TupleTableSlot = null;
  let save_inner: TupleTableSlot = null;
  for (let i: number = 0; i < pertrans.numTransInputs; i++) {
    pertrans.sortslot.tts_values[i] = pertrans.transfn_fcinfo.args[i + 1].value;
    pertrans.sortslot.tts_isnull[i] = pertrans.transfn_fcinfo.args[i + 1].isnull;
  }
  ExecClearTuple(pertrans.sortslot);
  pertrans.sortslot.tts_nvalid = toInt16(pertrans.numInputs);
  ExecStoreVirtualTuple(pertrans.sortslot);
  // save the previous slots before we overwrite them
  save_outer = tmpcontext.ecxt_outertuple;
  save_inner = tmpcontext.ecxt_innertuple;
  tmpcontext.ecxt_outertuple = pertrans.sortslot;
  tmpcontext.ecxt_innertuple = pertrans.uniqslot;
  if (!pertrans.haslast || !ExecQual(pertrans.equalfnMulti, tmpcontext)) {
    if (pertrans.haslast) {
      ExecClearTuple(pertrans.uniqslot);
    }
    pertrans.haslast = true;
    ExecCopySlot(pertrans.uniqslot, pertrans.sortslot);
    isdistinct = true;
  }
  // restore the original slots
  tmpcontext.ecxt_outertuple = save_outer;
  tmpcontext.ecxt_innertuple = save_inner;
  return isdistinct;
}

/** Invoke ordered transition function, with a datum argument. */
export function ExecEvalAggOrderedTransDatum(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const pertrans: AggStatePerTransData = op.d.agg_trans.pertrans;
  const setno: number = op.d.agg_trans.setno;
  tuplesort_putdatum(pertrans.sortstates[setno], op.resvalue[0], op.resnull[0]);
}

/** Invoke ordered transition function, with a tuple argument. */
export function ExecEvalAggOrderedTransTuple(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const pertrans: AggStatePerTransData = op.d.agg_trans.pertrans;
  const setno: number = op.d.agg_trans.setno;
  ExecClearTuple(pertrans.sortslot);
  pertrans.sortslot.tts_nvalid = toInt16(pertrans.numInputs);
  ExecStoreVirtualTuple(pertrans.sortslot);
  tuplesort_puttupleslot(pertrans.sortstates[setno], pertrans.sortslot);
}

/** implementation of transition function invocation for byval types */
export function ExecAggPlainTransByVal(aggstate: AggState, pertrans: AggStatePerTransData, pergroup: AggStatePerGroupData, aggcontext: ExprContext, setno: number): void {
  const fcinfo: FunctionCallInfoBaseData = pertrans.transfn_fcinfo;
  let oldContext: MemoryContextData = null;
  let newVal: Datum = 0;
  // cf. select_current_set()
  aggstate.curaggcontext = aggcontext;
  aggstate.current_set = setno;
  // set up aggstate->curpertrans for AggGetAggref()
  aggstate.curpertrans = pertrans;
  // invoke transition function in per-tuple context
  oldContext = MemoryContextSwitchTo(aggstate.tmpcontext.ecxt_per_tuple_memory);
  fcinfo.args[0].value = pergroup.transValue;
  fcinfo.args[0].isnull = pergroup.transValueIsNull;
  fcinfo.isnull = false; // just in case transfn doesn't set it
  newVal = fcinfo.flinfo.fn_addr(fcinfo);
  pergroup.transValue = newVal;
  pergroup.transValueIsNull = fcinfo.isnull;
  MemoryContextSwitchTo(oldContext);
}

/** implementation of transition function invocation for byref types */
export function ExecAggPlainTransByRef(aggstate: AggState, pertrans: AggStatePerTransData, pergroup: AggStatePerGroupData, aggcontext: ExprContext, setno: number): void {
  const fcinfo: FunctionCallInfoBaseData = pertrans.transfn_fcinfo;
  let oldContext: MemoryContextData = null;
  let newVal: Datum = 0;
  // cf. select_current_set()
  aggstate.curaggcontext = aggcontext;
  aggstate.current_set = setno;
  // set up aggstate->curpertrans for AggGetAggref()
  aggstate.curpertrans = pertrans;
  // invoke transition function in per-tuple context
  oldContext = MemoryContextSwitchTo(aggstate.tmpcontext.ecxt_per_tuple_memory);
  fcinfo.args[0].value = pergroup.transValue;
  fcinfo.args[0].isnull = pergroup.transValueIsNull;
  fcinfo.isnull = false; // just in case transfn doesn't set it
  newVal = fcinfo.flinfo.fn_addr(fcinfo);
  // For pass-by-ref datatype, must copy the new value into aggcontext and
  // free the prior transValue.  But if transfn returned a pointer to its
  // first input, we don't need to do anything.
  //
  // It's safe to compare newVal with pergroup->transValue without regard
  // for either being NULL, because ExecAggCopyTransValue takes care to set
  // transValue to 0 when NULL. Otherwise we could end up accidentally not
  // reparenting, when the transValue has the same numerical value as
  // newValue, despite being NULL.  This is a somewhat hot path, making it
  // undesirable to instead solve this with another branch for the common
  // case of the transition function returning its (modified) input
  // argument.
  if (!samePtr(DatumGetPointer(newVal), DatumGetPointer(pergroup.transValue))) {
    newVal = ExecAggCopyTransValue(aggstate, pertrans, newVal, fcinfo.isnull, pergroup.transValue, pergroup.transValueIsNull);
  }
  pergroup.transValue = newVal;
  pergroup.transValueIsNull = fcinfo.isnull;
  MemoryContextSwitchTo(oldContext);
}

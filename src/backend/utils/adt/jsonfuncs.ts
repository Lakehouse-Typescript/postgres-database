// jsonfuncs.c
//   Functions to process JSON data types.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/adt/jsonfuncs.c
import { DatumGetHeapTupleHeader, heap_datum_check, heap_deform_tuple, heap_form_tuple } from '../../access/common/heaptuple.ts';
import { CreateTupleDescCopy, DecrTupleDescRefCount, FreeTupleDesc } from '../../access/common/tupdesc.ts';
import { HeapTupleHeaderGetDatum } from '../../executor/execTuples.ts';
import { find_coercion_pathway } from '../../parser/parse_coerce.ts';
import { accumArrayResult, array_contains_nulls, deconstruct_array_builtin, initArrayResult, makeMdArrayResult } from './arrayfuncs.ts';
import { domain_check_safe } from './domains.ts';
import { escape_json, escape_json_text, escape_json_with_len } from './json.ts';
import { JsonbToCString, JsonbToCStringIndent, JsonbUnquote, jsonb_in } from './jsonb.ts';
import { JsonbIteratorInit, JsonbIteratorNext, JsonbToJsonbValue, JsonbValueToJsonb, getIthJsonbValueFromContainer, getKeyJsonValueFromContainer, pushJsonbValue } from './jsonb_util.ts';
import { numeric_out } from './numeric.ts';
import { cstring_to_text, cstring_to_text_with_len, text_to_cstring } from './varlena.ts';
import { getBaseType, getBaseTypeAndTypmod, getTypeInputInfo, getTypeOutputInfo, get_element_type, get_typtype, type_is_rowtype } from '../cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../cache/syscache.ts';
import { lookup_rowtype_tupdesc } from '../cache/typcache.ts';
import { errcode, errcontext_msg, errdetail, errdetail_internal, errhint, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall4Coll, InputFunctionCallSafe, fmgr_info_cxt, get_fn_expr_argtype, pg_detoast_datum, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { InitMaterializedSRF, end_MultiFuncCall, get_call_result_type, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { work_mem } from '../init/globals.ts';
import { GetDatabaseEncoding, pg_mblen_range } from '../mb/mbutils.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset, pnstrdup, pstrdup } from '../mmgr/mcxt.ts';
import { tuplestore_begin_heap, tuplestore_puttuple, tuplestore_putvalues } from '../sort/tuplestore.ts';
import { freeJsonLexContext, json_count_array_elements, json_errdetail, json_lex, makeJsonLexContextCstringLen, pg_parse_json } from '../../../common/jsonapi.ts';
import { strtoint } from '../../../common/string.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { HeapTupleData } from '../../../include/access/htup.ts';
import { GETSTRUCT, HeapTupleHeaderGetDatumLength, HeapTupleHeaderGetTypMod, HeapTupleHeaderGetTypeId, HeapTupleHeaderIsVersionedDatum } from '../../../include/access/htup_details.inline.ts';
import { FirstNormalObjectId } from '../../../include/access/transam.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { PG_INT32_MIN, VARHDRSZ } from '../../../include/c.ts';
import { FormData_pg_type } from '../../../include/catalog/pg_type.ts';
import { ANYARRAYOID, ANYCOMPATIBLEARRAYOID, BOOLOID, DATEOID, FLOAT4OID, FLOAT8OID, INT2OID, INT4OID, INT8OID, JSONBOID, JSONOID, NUMERICOID, RECORDARRAYOID, RECORDOID, TEXTOID, TIMESTAMPOID, TIMESTAMPTZOID, TYPTYPE_COMPOSITE, TYPTYPE_DOMAIN } from '../../../include/catalog/pg_type_d.ts';
import { TYPEOID } from '../../../include/catalog/syscache_ids.ts';
import { pg_abs_s32 } from '../../../include/common/int.inline.ts';
import { JSON_SEM_ACTION_FAILED, JSON_SUCCESS, JSON_TOKEN_ARRAY_START, JSON_TOKEN_END, JSON_TOKEN_FALSE, JSON_TOKEN_INVALID, JSON_TOKEN_NULL, JSON_TOKEN_NUMBER, JSON_TOKEN_OBJECT_START, JSON_TOKEN_STRING, JSON_TOKEN_TRUE, JSON_UNICODE_CODE_POINT_ZERO, JSON_UNICODE_HIGH_ESCAPE, JSON_UNICODE_UNTRANSLATABLE, JsonLexContext, JsonSemAction } from '../../../include/common/jsonapi.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { MAT_SRF_BLESS, MAT_SRF_USE_EXPECTED_DESC, TYPEFUNC_COMPOSITE } from '../../../include/funcapi.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { ExprEndResult, ExprMultipleResult, SFRM_Materialize, SFRM_Materialize_Random } from '../../../include/nodes/execnodes.ts';
import { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import { T_ErrorSaveContext, T_ReturnSetInfo } from '../../../include/nodes/nodes.ts';
import { COERCION_EXPLICIT } from '../../../include/nodes/primnodes.ts';
import { COERCION_PATH_FUNC } from '../../../include/parser/parse_coerce.ts';
import { NAMEDATALEN } from '../../../include/pg_config_manual.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ItemPointerSetInvalid } from '../../../include/storage/itemptr.inline.ts';
import { INT_MIN } from '../../../include/system.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { F_ARRAY_OUT, F_BOOLOUT, F_DATE_OUT, F_FLOAT8OUT, F_INT4OUT, F_INT8OUT, F_NUMERIC_OUT, F_RECORD_OUT, F_TEXTOUT, F_TIMESTAMPTZ_OUT, F_TIMESTAMP_OUT } from '../../../include/utils/fmgroids.ts';
import { HASHCTL, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_STRINGS } from '../../../include/utils/hsearch.ts';
import { JsonbInState, JsonbValue, WJB_BEGIN_ARRAY, WJB_BEGIN_OBJECT, WJB_DONE, WJB_ELEM, WJB_END_ARRAY, WJB_END_OBJECT, WJB_KEY, WJB_VALUE, jbvArray, jbvBinary, jbvBool, jbvDatetime, jbvNull, jbvNumeric, jbvObject, jbvString } from '../../../include/utils/jsonb.ts';
import { DatumGetJsonbP, JsonbPGetDatum } from '../../../include/utils/jsonb.inline.ts';
import { JSONTYPE_ARRAY, JSONTYPE_BOOL, JSONTYPE_CAST, JSONTYPE_COMPOSITE, JSONTYPE_DATE, JSONTYPE_JSON, JSONTYPE_JSONB, JSONTYPE_NUMERIC, JSONTYPE_OTHER, JSONTYPE_TIMESTAMP, JSONTYPE_TIMESTAMPTZ, jtiAll, jtiBool, jtiKey, jtiNumeric, jtiString } from '../../../include/utils/jsonfuncs.ts';
import { NumericGetDatum } from '../../../include/utils/numeric.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { pg_strncasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocOf, arrAt, assignAs, elemAt, fieldBox, fillAs, firstOf, memOf, memcmp, memcpy, newArray, newBytes, numbers, offOf, ptrTo, readU32, reallocArr, samePtr, setArr, subArr, typed, zeroArr } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetInt32, DatumGetPointer, Int32GetDatum, ObjectIdGetDatum, VARDATA, VARDATA_ANY, VARSIZE, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { hash_create, hash_destroy, hash_get_num_entries, hash_search } from '../../../runtime/hash.ts';
import { errno, set_errno, strcmp, strlen } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, palloc, pfree } from '../../../runtime/memory.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { Tuplestorestate } from '../sort/tuplestore.ts';
import type { HeapTupleHeaderData } from '../../../include/access/htup_details.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { JsonParseErrorType, JsonTokenType } from '../../../include/common/jsonapi.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { CoercionPathType } from '../../../include/parser/parse_coerce.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ArrayBuildState } from '../../../include/utils/array.ts';
import type { Jsonb, JsonbContainer, JsonbIterator, JsonbIteratorToken } from '../../../include/utils/jsonb.ts';
import type { JsonIterateStringValuesAction, JsonTransformStringValuesAction, JsonTypeCategory } from '../../../include/utils/jsonfuncs.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const JB_PATH_CREATE = 1;
export const JB_PATH_FILL_GAPS = 32;
export const JB_PATH_CONSISTENT_POSITION = 64;
export const JB_PATH_REPLACE = 4;
export const JB_PATH_DELETE = 2;
export const JB_PATH_INSERT_AFTER = 16;
export const JB_PATH_INSERT_BEFORE = 8;
export const JB_PATH_CREATE_OR_INSERT = 25;

/** enumeration type categories */

export const TYPECAT_SCALAR: number = 115;
export const TYPECAT_ARRAY: number = 97;
export const TYPECAT_COMPOSITE: number = 99;
export const TYPECAT_COMPOSITE_DOMAIN: number = 67;
export const TYPECAT_DOMAIN: number = 100;

export type TypeCat = number;

/** state for json_object_keys */
export class OkeysState extends Struct {
  lex: JsonLexContext = null;
  result: Arr<Ptr> = null;
  result_size: number = 0;
  result_count: number = 0;
  sent_count: number = 0;
  $copy(s: any): void { this.lex = s.lex; this.result = s.result; this.result_size = s.result_size; this.result_count = s.result_count; this.sent_count = s.sent_count; }
  $clear(): void { this.lex = null; this.result = null; this.result_size = 0; this.result_count = 0; this.sent_count = 0; }
  static at(p: OkeysState, i: number): OkeysState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["lex", 0, "ptr", 0], ["result", 8, "ptr", 0], ["result_size", 16, "i32", 0], ["result_count", 20, "i32", 0], ["sent_count", 24, "i32", 0]];
}

/** state for iterate_json_values function */
export class IterateJsonStringValuesState extends Struct {
  lex: JsonLexContext = null;
  action: JsonIterateStringValuesAction = null;
  /** any necessary context for iteration */
  action_state: any = null;
  flags: number = 0;
  $copy(s: any): void { this.lex = s.lex; this.action = s.action; this.action_state = s.action_state; this.flags = s.flags; }
  $clear(): void { this.lex = null; this.action = null; this.action_state = null; this.flags = 0; }
  static at(p: IterateJsonStringValuesState, i: number): IterateJsonStringValuesState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["lex", 0, "ptr", 0], ["action", 8, "ptr", 0], ["action_state", 16, "ptr", 0], ["flags", 24, "u32", 0]];
}

/** state for transform_json_string_values function */
export class TransformJsonStringValuesState extends Struct {
  lex: JsonLexContext = null;
  /** resulting json */
  strval: StringInfoData = null;
  action: JsonTransformStringValuesAction = null;
  /** any necessary context for transformation */
  action_state: any = null;
  $copy(s: any): void { this.lex = s.lex; this.strval = s.strval; this.action = s.action; this.action_state = s.action_state; }
  $clear(): void { this.lex = null; this.strval = null; this.action = null; this.action_state = null; }
  static at(p: TransformJsonStringValuesState, i: number): TransformJsonStringValuesState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["lex", 0, "ptr", 0], ["strval", 8, "ptr", 0], ["action", 16, "ptr", 0], ["action_state", 24, "ptr", 0]];
}

/** state for json_get* functions */
export class GetState extends Struct {
  lex: JsonLexContext = null;
  tresult: Ptr = null;
  result_start: Ptr = null;
  normalize_results: boolean = false;
  next_scalar: boolean = false;
  /** length of each path-related array */
  npath: number = 0;
  /** field name(s) being sought */
  path_names: Arr<Ptr> = null;
  /** array index(es) being sought */
  path_indexes: Arr<number> = null;
  /** is path matched to current depth? */
  pathok: Arr<boolean> = null;
  array_cur_index: Arr<number> = null;
  $copy(s: any): void { this.lex = s.lex; this.tresult = s.tresult; this.result_start = s.result_start; this.normalize_results = s.normalize_results; this.next_scalar = s.next_scalar; this.npath = s.npath; this.path_names = s.path_names; this.path_indexes = s.path_indexes; this.pathok = s.pathok; this.array_cur_index = s.array_cur_index; }
  $clear(): void { this.lex = null; this.tresult = null; this.result_start = null; this.normalize_results = false; this.next_scalar = false; this.npath = 0; this.path_names = null; this.path_indexes = null; this.pathok = null; this.array_cur_index = null; }
  static at(p: GetState, i: number): GetState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["lex", 0, "ptr", 0], ["tresult", 8, "ptr", 0], ["result_start", 16, "ptr", 0], ["normalize_results", 24, "bool", 0], ["next_scalar", 25, "bool", 0], ["npath", 28, "i32", 0], ["path_names", 32, "ptr", 0], ["path_indexes", 40, "ptr", 0], ["pathok", 48, "ptr", 0], ["array_cur_index", 56, "ptr", 0]];
}

/** state for json_array_length */
export class AlenState extends Struct {
  lex: JsonLexContext = null;
  count: number = 0;
  $copy(s: any): void { this.lex = s.lex; this.count = s.count; }
  $clear(): void { this.lex = null; this.count = 0; }
  static at(p: AlenState, i: number): AlenState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["lex", 0, "ptr", 0], ["count", 8, "i32", 0]];
}

/** state for json_each */
export class EachState extends Struct {
  lex: JsonLexContext = null;
  tuple_store: Tuplestorestate = null;
  ret_tdesc: TupleDescData = null;
  tmp_cxt: MemoryContextData = null;
  result_start: Ptr = null;
  normalize_results: boolean = false;
  next_scalar: boolean = false;
  normalized_scalar: Ptr = null;
  $copy(s: any): void { this.lex = s.lex; this.tuple_store = s.tuple_store; this.ret_tdesc = s.ret_tdesc; this.tmp_cxt = s.tmp_cxt; this.result_start = s.result_start; this.normalize_results = s.normalize_results; this.next_scalar = s.next_scalar; this.normalized_scalar = s.normalized_scalar; }
  $clear(): void { this.lex = null; this.tuple_store = null; this.ret_tdesc = null; this.tmp_cxt = null; this.result_start = null; this.normalize_results = false; this.next_scalar = false; this.normalized_scalar = null; }
  static at(p: EachState, i: number): EachState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["lex", 0, "ptr", 0], ["tuple_store", 8, "ptr", 0], ["ret_tdesc", 16, "ptr", 0], ["tmp_cxt", 24, "ptr", 0], ["result_start", 32, "ptr", 0], ["normalize_results", 40, "bool", 0], ["next_scalar", 41, "bool", 0], ["normalized_scalar", 48, "ptr", 0]];
}

/** state for json_array_elements */
export class ElementsState extends Struct {
  lex: JsonLexContext = null;
  function_name: Ptr = null;
  tuple_store: Tuplestorestate = null;
  ret_tdesc: TupleDescData = null;
  tmp_cxt: MemoryContextData = null;
  result_start: Ptr = null;
  normalize_results: boolean = false;
  next_scalar: boolean = false;
  normalized_scalar: Ptr = null;
  $copy(s: any): void { this.lex = s.lex; this.function_name = s.function_name; this.tuple_store = s.tuple_store; this.ret_tdesc = s.ret_tdesc; this.tmp_cxt = s.tmp_cxt; this.result_start = s.result_start; this.normalize_results = s.normalize_results; this.next_scalar = s.next_scalar; this.normalized_scalar = s.normalized_scalar; }
  $clear(): void { this.lex = null; this.function_name = null; this.tuple_store = null; this.ret_tdesc = null; this.tmp_cxt = null; this.result_start = null; this.normalize_results = false; this.next_scalar = false; this.normalized_scalar = null; }
  static at(p: ElementsState, i: number): ElementsState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["lex", 0, "ptr", 0], ["function_name", 8, "ptr", 0], ["tuple_store", 16, "ptr", 0], ["ret_tdesc", 24, "ptr", 0], ["tmp_cxt", 32, "ptr", 0], ["result_start", 40, "ptr", 0], ["normalize_results", 48, "bool", 0], ["next_scalar", 49, "bool", 0], ["normalized_scalar", 56, "ptr", 0]];
}

/** state for get_json_object_as_hash */
export class JHashState extends Struct {
  lex: JsonLexContext = null;
  function_name: Ptr = null;
  hash: HTAB = null;
  saved_scalar: Ptr = null;
  save_json_start: Ptr = null;
  saved_token_type: JsonTokenType = 0;
  $copy(s: any): void { this.lex = s.lex; this.function_name = s.function_name; this.hash = s.hash; this.saved_scalar = s.saved_scalar; this.save_json_start = s.save_json_start; this.saved_token_type = s.saved_token_type; }
  $clear(): void { this.lex = null; this.function_name = null; this.hash = null; this.saved_scalar = null; this.save_json_start = null; this.saved_token_type = 0; }
  static at(p: JHashState, i: number): JHashState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["lex", 0, "ptr", 0], ["function_name", 8, "ptr", 0], ["hash", 16, "ptr", 0], ["saved_scalar", 24, "ptr", 0], ["save_json_start", 32, "ptr", 0], ["saved_token_type", 40, "e32", 0]];
}

/** hashtable element */
export class JsonHashEntry extends Struct {
  /** hash key (MUST BE FIRST) */
  fname: Ptr = newBytes(64);
  val: Ptr = null;
  type: JsonTokenType = 0;
  $copy(s: any): void { setArr(this.fname, s.fname, 64); this.val = s.val; this.type = s.type; }
  $clear(): void { zeroArr(this.fname, "mem", 64, null); this.val = null; this.type = 0; }
  static at(p: JsonHashEntry, i: number): JsonHashEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["fname", 0, "mem[]", 64], ["val", 64, "ptr", 0], ["type", 72, "e32", 0]];
}

/** structure to cache type I/O metadata needed for populate_scalar() */
export class ScalarIOData extends Struct {
  typioparam$v: Oid = 0;
  typioparam$p: Arr<Oid> = null;
  get typioparam(): Oid { const p = this.typioparam$p; return p === null ? this.typioparam$v : p[0]; }
  set typioparam(v: Oid) { const p = this.typioparam$p; if (p === null) this.typioparam$v = v; else p[0] = v; }
  get typioparam$(): Arr<Oid> { return (this.typioparam$p ??= fieldBox(this.typioparam$v, "u32")); }
  typiofunc: FmgrInfo = new FmgrInfo();
  $copy(s: any): void { this.typioparam = s.typioparam; this.typiofunc.$set(s.typiofunc); }
  $clear(): void { this.typioparam = 0; this.typiofunc.$zero(); }
  static at(p: ScalarIOData, i: number): ScalarIOData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["typioparam", 0, "u32", 0], ["typiofunc", 8, "obj", 0, () => FmgrInfo]];
}

/** structure to cache metadata needed for populate_array() */
export class ArrayIOData extends Struct {
  /** metadata cache */
  element_info: ColumnIOData = null;
  /** array element type id */
  element_type: Oid = 0;
  /** array element type modifier */
  element_typmod: number = 0;
  $copy(s: any): void { this.element_info = s.element_info; this.element_type = s.element_type; this.element_typmod = s.element_typmod; }
  $clear(): void { this.element_info = null; this.element_type = 0; this.element_typmod = 0; }
  static at(p: ArrayIOData, i: number): ArrayIOData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["element_info", 0, "ptr", 0], ["element_type", 8, "u32", 0], ["element_typmod", 12, "i32", 0]];
}

/** structure to cache metadata needed for populate_composite() */
export class CompositeIOData extends Struct {
  /** metadata cache for populate_record() */
  record_io$v: RecordIOData = null;
  record_io$p: Arr<RecordIOData> = null;
  get record_io(): RecordIOData { const p = this.record_io$p; return p === null ? this.record_io$v : p[0]; }
  set record_io(v: RecordIOData) { const p = this.record_io$p; if (p === null) this.record_io$v = v; else p[0] = v; }
  get record_io$(): Arr<RecordIOData> { return (this.record_io$p ??= fieldBox(this.record_io$v, "ptr")); }
  /** cached tuple descriptor */
  tupdesc: TupleDescData = null;
  /** base type id */
  base_typid: Oid = 0;
  /** base type modifier */
  base_typmod: number = 0;
  /** opaque cache for domain checks */
  domain_info$v: any = null;
  domain_info$p: Arr<any> = null;
  get domain_info(): any { const p = this.domain_info$p; return p === null ? this.domain_info$v : p[0]; }
  set domain_info(v: any) { const p = this.domain_info$p; if (p === null) this.domain_info$v = v; else p[0] = v; }
  get domain_info$(): Arr<any> { return (this.domain_info$p ??= fieldBox(this.domain_info$v, "ptr")); }
  $copy(s: any): void { this.record_io = s.record_io; this.tupdesc = s.tupdesc; this.base_typid = s.base_typid; this.base_typmod = s.base_typmod; this.domain_info = s.domain_info; }
  $clear(): void { this.record_io = null; this.tupdesc = null; this.base_typid = 0; this.base_typmod = 0; this.domain_info = null; }
  static at(p: CompositeIOData, i: number): CompositeIOData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["record_io", 0, "ptr", 0], ["tupdesc", 8, "ptr", 0], ["base_typid", 16, "u32", 0], ["base_typmod", 20, "i32", 0], ["domain_info", 24, "ptr", 0]];
}

/** structure to cache metadata needed for populate_domain() */
export class DomainIOData extends Struct {
  /** metadata cache */
  base_io: ColumnIOData = null;
  /** base type id */
  base_typid: Oid = 0;
  /** base type modifier */
  base_typmod: number = 0;
  /** opaque cache for domain checks */
  domain_info$v: any = null;
  domain_info$p: Arr<any> = null;
  get domain_info(): any { const p = this.domain_info$p; return p === null ? this.domain_info$v : p[0]; }
  set domain_info(v: any) { const p = this.domain_info$p; if (p === null) this.domain_info$v = v; else p[0] = v; }
  get domain_info$(): Arr<any> { return (this.domain_info$p ??= fieldBox(this.domain_info$v, "ptr")); }
  $copy(s: any): void { this.base_io = s.base_io; this.base_typid = s.base_typid; this.base_typmod = s.base_typmod; this.domain_info = s.domain_info; }
  $clear(): void { this.base_io = null; this.base_typid = 0; this.base_typmod = 0; this.domain_info = null; }
  static at(p: DomainIOData, i: number): DomainIOData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["base_io", 0, "ptr", 0], ["base_typid", 8, "u32", 0], ["base_typmod", 12, "i32", 0], ["domain_info", 16, "ptr", 0]];
}

/** structure to cache record metadata needed for populate_record_field() */
export class ColumnIOData extends Struct {
  /** column type id */
  typid: Oid = 0;
  /** column type modifier */
  typmod: number = 0;
  /** column type category */
  typcat: number = 0;
  scalar_io: ScalarIOData = new ScalarIOData();
  io: ColumnIOData_io = new ColumnIOData_io();
  $copy(s: any): void { this.typid = s.typid; this.typmod = s.typmod; this.typcat = s.typcat; this.scalar_io.$set(s.scalar_io); this.io.$set(s.io); }
  $clear(): void { this.typid = 0; this.typmod = 0; this.typcat = 0; this.scalar_io.$zero(); this.io.$zero(); }
  static at(p: ColumnIOData, i: number): ColumnIOData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["typid", 0, "u32", 0], ["typmod", 4, "i32", 0], ["typcat", 8, "e32", 0], ["scalar_io", 16, "obj", 0, () => ScalarIOData], ["io", 72, "obj", 0, () => ColumnIOData_io]];
}

export class ColumnIOData_io extends Struct {
  $array: ArrayIOData = undefined;
  get array(): ArrayIOData { return (this.$array ??= new ArrayIOData()); }
  set array(v: ArrayIOData) { this.array.$set(v); }
  $composite: CompositeIOData = undefined;
  get composite(): CompositeIOData { return (this.$composite ??= new CompositeIOData()); }
  set composite(v: CompositeIOData) { this.composite.$set(v); }
  $domain: DomainIOData = undefined;
  get domain(): DomainIOData { return (this.$domain ??= new DomainIOData()); }
  set domain(v: DomainIOData) { this.domain.$set(v); }
  $copy(s: any): void { if (s.$array !== undefined) this.array.$set(s.$array); if (s.$composite !== undefined) this.composite.$set(s.$composite); if (s.$domain !== undefined) this.domain.$set(s.$domain); }
  $clear(): void { this.$array = undefined; this.$composite = undefined; this.$domain = undefined; }
  static at(p: ColumnIOData_io, i: number): ColumnIOData_io { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["array", 0, "lazy", 0], ["composite", 0, "lazy", 0], ["domain", 0, "lazy", 0]];
}

/** structure to cache record metadata needed for populate_record() */
export class RecordIOData extends Struct {
  record_type: Oid = 0;
  record_typmod: number = 0;
  ncolumns: number = 0;
  columns: ColumnIOData[] = null;
  $copy(s: any): void { this.record_type = s.record_type; this.record_typmod = s.record_typmod; this.ncolumns = s.ncolumns; }
  $clear(): void { this.record_type = 0; this.record_typmod = 0; this.ncolumns = 0; }
  static at(p: RecordIOData, i: number): RecordIOData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["record_type", 0, "u32", 0], ["record_typmod", 4, "i32", 0], ["ncolumns", 8, "i32", 0], ["columns", 16, "obj[]", -1, () => ColumnIOData]];
}

/** per-query cache for populate_record_worker and populate_recordset_worker */
export class PopulateRecordCache extends Struct {
  /** declared type of the record argument */
  argtype: Oid = 0;
  /** metadata cache for populate_composite() */
  c: ColumnIOData = new ColumnIOData();
  /** where this is stored */
  fn_mcxt: MemoryContextData = null;
  $copy(s: any): void { this.argtype = s.argtype; this.c.$set(s.c); this.fn_mcxt = s.fn_mcxt; }
  $clear(): void { this.argtype = 0; this.c.$zero(); this.fn_mcxt = null; }
  static at(p: PopulateRecordCache, i: number): PopulateRecordCache { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["argtype", 0, "u32", 0], ["c", 8, "obj", 0, () => ColumnIOData], ["fn_mcxt", 112, "ptr", 0]];
}

/** per-call state for populate_recordset */
export class PopulateRecordsetState extends Struct {
  lex: JsonLexContext = null;
  function_name: Ptr = null;
  json_hash: HTAB = null;
  saved_scalar: Ptr = null;
  save_json_start: Ptr = null;
  saved_token_type: JsonTokenType = 0;
  tuple_store: Tuplestorestate = null;
  rec: HeapTupleHeaderData = null;
  cache: PopulateRecordCache = null;
  $copy(s: any): void { this.lex = s.lex; this.function_name = s.function_name; this.json_hash = s.json_hash; this.saved_scalar = s.saved_scalar; this.save_json_start = s.save_json_start; this.saved_token_type = s.saved_token_type; this.tuple_store = s.tuple_store; this.rec = s.rec; this.cache = s.cache; }
  $clear(): void { this.lex = null; this.function_name = null; this.json_hash = null; this.saved_scalar = null; this.save_json_start = null; this.saved_token_type = 0; this.tuple_store = null; this.rec = null; this.cache = null; }
  static at(p: PopulateRecordsetState, i: number): PopulateRecordsetState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["lex", 0, "ptr", 0], ["function_name", 8, "ptr", 0], ["json_hash", 16, "ptr", 0], ["saved_scalar", 24, "ptr", 0], ["save_json_start", 32, "ptr", 0], ["saved_token_type", 40, "e32", 0], ["tuple_store", 48, "ptr", 0], ["rec", 56, "ptr", 0], ["cache", 64, "ptr", 0]];
}

/** common data for populate_array_json() and populate_array_dim_jsonb() */
export class PopulateArrayContext extends Struct {
  /** array build state */
  astate: ArrayBuildState = null;
  /** metadata cache */
  aio: ArrayIOData = null;
  /** array build memory context */
  acxt: MemoryContextData = null;
  /** cache memory context */
  mcxt: MemoryContextData = null;
  /** for diagnostics only */
  colname: Ptr = null;
  /** dimensions */
  dims: Arr<number> = null;
  /** current dimension counters */
  sizes: Arr<number> = null;
  /** number of dimensions */
  ndims: number = 0;
  /** For soft-error handling */
  escontext: Node = null;
  $copy(s: any): void { this.astate = s.astate; this.aio = s.aio; this.acxt = s.acxt; this.mcxt = s.mcxt; this.colname = s.colname; this.dims = s.dims; this.sizes = s.sizes; this.ndims = s.ndims; this.escontext = s.escontext; }
  $clear(): void { this.astate = null; this.aio = null; this.acxt = null; this.mcxt = null; this.colname = null; this.dims = null; this.sizes = null; this.ndims = 0; this.escontext = null; }
  static at(p: PopulateArrayContext, i: number): PopulateArrayContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["astate", 0, "ptr", 0], ["aio", 8, "ptr", 0], ["acxt", 16, "ptr", 0], ["mcxt", 24, "ptr", 0], ["colname", 32, "ptr", 0], ["dims", 40, "ptr", 0], ["sizes", 48, "ptr", 0], ["ndims", 56, "i32", 0], ["escontext", 64, "ptr", 0]];
}

/** state for populate_array_json() */
export class PopulateArrayState extends Struct {
  /** json lexer */
  lex: JsonLexContext = null;
  /** context */
  ctx: PopulateArrayContext = null;
  /** start of the current array element */
  element_start: Ptr = null;
  element_scalar: Ptr = null;
  /** current array element type */
  element_type: JsonTokenType = 0;
  $copy(s: any): void { this.lex = s.lex; this.ctx = s.ctx; this.element_start = s.element_start; this.element_scalar = s.element_scalar; this.element_type = s.element_type; }
  $clear(): void { this.lex = null; this.ctx = null; this.element_start = null; this.element_scalar = null; this.element_type = 0; }
  static at(p: PopulateArrayState, i: number): PopulateArrayState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["lex", 0, "ptr", 0], ["ctx", 8, "ptr", 0], ["element_start", 16, "ptr", 0], ["element_scalar", 24, "ptr", 0], ["element_type", 32, "e32", 0]];
}

/** state for json_strip_nulls */
export class StripnullState extends Struct {
  lex: JsonLexContext = null;
  strval: StringInfoData = null;
  skip_next_null: boolean = false;
  strip_in_arrays: boolean = false;
  $copy(s: any): void { this.lex = s.lex; this.strval = s.strval; this.skip_next_null = s.skip_next_null; this.strip_in_arrays = s.strip_in_arrays; }
  $clear(): void { this.lex = null; this.strval = null; this.skip_next_null = false; this.strip_in_arrays = false; }
  static at(p: StripnullState, i: number): StripnullState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["lex", 0, "ptr", 0], ["strval", 8, "ptr", 0], ["skip_next_null", 16, "bool", 0], ["strip_in_arrays", 17, "bool", 0]];
}

/** structure for generalized json/jsonb value passing */
export class JsValue extends Struct {
  /** json/jsonb */
  is_json: boolean = false;
  val: JsValue_val = new JsValue_val();
  $copy(s: any): void { this.is_json = s.is_json; this.val.$set(s.val); }
  $clear(): void { this.is_json = false; this.val.$zero(); }
  static at(p: JsValue, i: number): JsValue { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["is_json", 0, "bool", 0], ["val", 8, "obj", 0, () => JsValue_val]];
}

export class JsValue_val extends Struct {
  /** json value */
  $json: JsValue_val_json = undefined;
  get json(): JsValue_val_json { return (this.$json ??= new JsValue_val_json()); }
  set json(v: JsValue_val_json) { this.json.$set(v); }
  /** jsonb value */
  jsonb: JsonbValue = null;
  $copy(s: any): void { if (s.$json !== undefined) this.json.$set(s.$json); this.jsonb = s.jsonb; }
  $clear(): void { this.$json = undefined; this.jsonb = null; }
  static at(p: JsValue_val, i: number): JsValue_val { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["json", 0, "lazy", 0], ["jsonb", 0, "ptr", 0]];
}

export class JsValue_val_json extends Struct {
  /** json string */
  str: Ptr = null;
  /** json string length or -1 if null-terminated */
  len: number = 0;
  /** json type */
  type: JsonTokenType = 0;
  $copy(s: any): void { this.str = s.str; this.len = s.len; this.type = s.type; }
  $clear(): void { this.str = null; this.len = 0; this.type = 0; }
  static at(p: JsValue_val_json, i: number): JsValue_val_json { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["str", 0, "ptr", 0], ["len", 8, "i32", 0], ["type", 12, "e32", 0]];
}

export class JsObject extends Struct {
  /** json/jsonb */
  is_json: boolean = false;
  val: JsObject_val = new JsObject_val();
  $copy(s: any): void { this.is_json = s.is_json; this.val.$set(s.val); }
  $clear(): void { this.is_json = false; this.val.$zero(); }
  static at(p: JsObject, i: number): JsObject { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["is_json", 0, "bool", 0], ["val", 8, "obj", 0, () => JsObject_val]];
}

export class JsObject_val extends Struct {
  json_hash: HTAB = null;
  jsonb_cont: JsonbContainer = null;
  $copy(s: any): void { this.json_hash = s.json_hash; this.jsonb_cont = s.jsonb_cont; }
  $clear(): void { this.json_hash = null; this.jsonb_cont = null; }
  static at(p: JsObject_val, i: number): JsObject_val { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["json_hash", 0, "ptr", 0], ["jsonb_cont", 0, "ptr", 0]];
}

/** For error reports. */
const $c = 'jsonfuncs.c';

// Operations available for setPath

// state for json_object_keys

// state for iterate_json_values function

// an action that will be applied
// to each json value

// any necessary context for iteration

// what kind of elements from a json we want
// to iterate

// state for transform_json_string_values function

// resulting json

// an action that will be applied
// to each json value

// any necessary context for transformation

// state for json_get* functions

// length of each path-related array

// field name(s) being sought

// array index(es) being sought

// is path matched to current depth?

// current element index at each path
// level

// state for json_array_length

// state for json_each

// state for json_array_elements

// state for get_json_object_as_hash

// hashtable element

// hash key (MUST BE FIRST)

// structure to cache type I/O metadata needed for populate_scalar()

// these two structures are used recursively

// structure to cache metadata needed for populate_array()

// metadata cache

// array element type id

// array element type modifier

// structure to cache metadata needed for populate_composite()

// We use pointer to a RecordIOData here because variable-length struct
// RecordIOData can't be used directly in ColumnIOData.io union

// metadata cache for populate_record()

// cached tuple descriptor

// these fields differ from target type only if domain over composite:

// base type id

// base type modifier

// this field is used only if target type is domain over composite:

// opaque cache for domain checks

// structure to cache metadata needed for populate_domain()

// metadata cache

// base type id

// base type modifier

// opaque cache for domain checks

// enumeration type categories

// these two are stolen from hstore / record_out, used in populate_record*

// structure to cache record metadata needed for populate_record_field()

// column type id

// column type modifier

// column type category

// metadata cache for direct conversion
// through input function

// metadata cache for various column type
// categories

// structure to cache record metadata needed for populate_record()

// per-query cache for populate_record_worker and populate_recordset_worker

// declared type of the record argument

// metadata cache for populate_composite()

// where this is stored

// per-call state for populate_recordset

// common data for populate_array_json() and populate_array_dim_jsonb()

// array build state

// metadata cache

// array build memory context

// cache memory context

// for diagnostics only

// dimensions

// current dimension counters

// number of dimensions

// For soft-error handling

// state for populate_array_json()

// json lexer

// context

// start of the current array element

// current array element token if it is a
// scalar

// current array element type

// state for json_strip_nulls

// structure for generalized json/jsonb value passing

// json/jsonb

// json string

// json string length or -1 if null-terminated

// json type

// json value

// jsonb value

// json/jsonb

// useful macros for testing JsValue properties

// semantic action functions for json_object_keys

// semantic action functions for json_get* functions

// common worker function for json getter functions

// semantic action functions for json_array_length

// common workers for json{b}_each* functions

// semantic action functions for json_each

// common workers for json{b}_array_elements_* functions

// semantic action functions for json_array_elements

// turn a json object into a hash table

// semantic actions for populate_array_json

// semantic action functions for get_json_object_as_hash

// semantic action functions for populate_recordset

// semantic action functions for json_strip_nulls

// worker functions for populate_record, to_record, populate_recordset and to_recordset

// helper functions for populate_record[set]

// functions supporting jsonb_delete, jsonb_set and jsonb_concat

// function supporting iterate_json_values

// functions supporting transform_json_string_values

/**
 * pg_parse_json_or_errsave
 *
 * This function is like pg_parse_json, except that it does not return a
 * JsonParseErrorType. Instead, in case of any failure, this function will
 * save error data into *escontext if that's an ErrorSaveContext, otherwise
 * ereport(ERROR).
 *
 * Returns a boolean indicating success or failure (failure will only be
 * returned when escontext is an ErrorSaveContext).
 */
export function pg_parse_json_or_errsave(lex: JsonLexContext, sem: JsonSemAction, escontext: Node): boolean {
  let result: JsonParseErrorType = 0;
  result = pg_parse_json(lex, sem);
  if (result !== JSON_SUCCESS) {
    json_errsave_error(result, lex, escontext);
    return false;
  }
  return true;
}

/**
 * makeJsonLexContext
 *
 * This is like makeJsonLexContextCstringLen, but it accepts a text value
 * directly.
 */
export function makeJsonLexContext(lex: JsonLexContext, json: Ptr, need_escapes: boolean): JsonLexContext {
  // Most callers pass a detoasted datum, but it's not clear that they all
  // do.  pg_detoast_datum_packed() is cheap insurance.
  json = pg_detoast_datum_packed(json);
  return makeJsonLexContextCstringLen(lex, VARDATA_ANY(json), VARSIZE_ANY_EXHDR(json), GetDatabaseEncoding(), need_escapes);
}

/**
 * SQL function json_object_keys
 *
 * Returns the set of keys for the object argument.
 *
 * This SRF operates in value-per-call mode. It processes the
 * object during the first call, and the keys are simply stashed
 * in an array, whose size is expanded as necessary. This is probably
 * safe enough for a list of keys of a single object, since they are
 * limited in size to NAMEDATALEN and the number of keys is unlikely to
 * be so huge that it has major memory implications.
 */
export function jsonb_object_keys(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let state_: OkeysState = null;
  if (fcinfo.flinfo.fn_extra === null) {
    let oldcontext: MemoryContextData = null;
    const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
    let skipNested: boolean = false;
    const it = [null] as Arr<JsonbIterator>;
    let r: JsonbIteratorToken = 0;
    if ((jb.root.header & 0x10000000) !== 0) {
      throw ereport(21, $c, 584, 'jsonb_object_keys')(errcode(50856066), errmsg("cannot call %s on a scalar", "jsonb_object_keys"));
    } else if ((jb.root.header & 0x40000000) !== 0) {
      throw ereport(21, $c, 589, 'jsonb_object_keys')(errcode(50856066), errmsg("cannot call %s on an array", "jsonb_object_keys"));
    }
    funcctx = init_MultiFuncCall(fcinfo);
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    state_ = new OkeysState();
    state_.result_size = jb.root.header & 0xfffffff | 0;
    state_.result_count = 0;
    state_.sent_count = 0;
    state_.result = newArray(state_.result_size, null);
    it[0] = JsonbIteratorInit(jb.root);
    const v = new JsonbValue();
    while ((r = JsonbIteratorNext(it, v, skipNested)) !== WJB_DONE) {
      skipNested = true;
      if (r === WJB_KEY) {
        let cstr_: Ptr = null;
        cstr_ = palloc(v.val.string.len + 1);
        memcpy(cstr_, v.val.string.val, v.val.string.len);
        cstr_.$m.i8[cstr_.$o + v.val.string.len] = 0 /* \x0 */;
        state_.result[state_.result_count++] = cstr_;
      }
    }
    MemoryContextSwitchTo(oldcontext);
    funcctx.user_fctx = state_;
  }
  funcctx = per_MultiFuncCall(fcinfo);
  state_ = funcctx.user_fctx;
  if (state_.sent_count < state_.result_count) {
    const nxt: Ptr = state_.result[state_.sent_count++];
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return cstring_to_text(nxt) ?? 0;
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

/** Report a JSON error. */
export function json_errsave_error(error: JsonParseErrorType, lex: JsonLexContext, escontext: Node): void {
  if (error === JSON_UNICODE_HIGH_ESCAPE || error === JSON_UNICODE_UNTRANSLATABLE || error === JSON_UNICODE_CODE_POINT_ZERO) {
    errsave(escontext, $c, 648, 'json_errsave_error')?.(errcode(84017282), errmsg("unsupported Unicode escape sequence"), errdetail_internal("%s", json_errdetail(error, lex)), report_json_context(lex));
  } else if (error === JSON_SEM_ACTION_FAILED) {
    // semantic action function had better have reported something
    if (!(escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred)) {
      throw elog(21, $c, 657, 'json_errsave_error')("JSON semantic action function did not provide error information");
    }
  } else {
    errsave(escontext, $c, 660, 'json_errsave_error')?.(errcode(33685634), errmsg("invalid input syntax for type %s", "json"), errdetail_internal("%s", json_errdetail(error, lex)), report_json_context(lex));
  }
}

/**
 * Report a CONTEXT line for bogus JSON input.
 *
 * lex->token_terminator must be set to identify the spot where we detected
 * the error.  Note that lex->token_start might be NULL, in case we recognized
 * error at EOF.
 *
 * The return value isn't meaningful, but we make it non-void so that this
 * can be invoked inside ereport().
 */
export function report_json_context(lex: JsonLexContext): number {
  let context_start$: Mem = null, context_start = 0;
  let context_end: Ptr = null;
  let line_start: Ptr = null;
  let ctxt: Ptr = null;
  let ctxtlen: number = 0;
  let prefix: Ptr = null;
  let suffix: Ptr = null;
  // Choose boundaries for the part of the input we will display
  line_start = lex.line_start;
  context_start$ = memOf(line_start), context_start = offOf(line_start);
  context_end = lex.token_terminator;
  // Advance until we are close enough to context_end
  while (context_end.$o - context_start >= 50) {
    // Advance to next multibyte character
    if (context_start$.i8[context_start] & 0xff & 0x80) {
      context_start += pg_mblen_range(ptrTo(context_start$, context_start), context_end);
    } else {
      context_start++;
    }
  }
  // We add "..." to indicate that the excerpt doesn't start at the
  // beginning of the line ... but if we're within 3 characters of the
  // beginning of the line, we might as well just show the whole line.
  if (context_start - line_start.$o <= 3) {
    context_start$ = memOf(line_start), context_start = offOf(line_start);
  }
  // Get a null-terminated copy of the data to present
  ctxtlen = context_end.$o - context_start | 0;
  ctxt = palloc(ctxtlen + 1);
  memcpy(ctxt, ptrTo(context_start$, context_start), ctxtlen);
  ctxt.$m.i8[ctxt.$o + ctxtlen] = 0 /* \x0 */;
  // Show the context, prefixing "..." if not starting at start of line, and
  // suffixing "..." if not ending at end of line.
  prefix = context_start > line_start.$o ? $("...") : $("");
  suffix = lex.token_type !== JSON_TOKEN_END && context_end.$o - lex.input.$o < lex.input_length && context_end.$m.i8[context_end.$o] !== 10 /* \xa */ && context_end.$m.i8[context_end.$o] !== 13 /* \xd */ ? $("...") : $("");
  return errcontext_msg("JSON data, line %d: %s%s%s", lex.line_number, prefix, ctxt, suffix);
}

export function json_object_keys(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let state_: OkeysState = null;
  if (fcinfo.flinfo.fn_extra === null) {
    const json: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
    let sem: JsonSemAction = null;
    let oldcontext: MemoryContextData = null;
    funcctx = init_MultiFuncCall(fcinfo);
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    state_ = new OkeysState();
    sem = new JsonSemAction();
    const lex = new JsonLexContext();
    state_.lex = makeJsonLexContext(lex, json, true);
    state_.result_size = 256;
    state_.result_count = 0;
    state_.sent_count = 0;
    state_.result = newArray(256, null);
    sem.semstate = state_;
    sem.array_start = okeys_array_start;
    sem.scalar = okeys_scalar;
    sem.object_field_start = okeys_object_field_start;
    // remainder are all NULL, courtesy of palloc0 above
    pg_parse_json_or_errsave(lex, sem, null);
    // keys are now in state->result
    freeJsonLexContext(lex);
    pfree(sem);
    MemoryContextSwitchTo(oldcontext);
    funcctx.user_fctx = state_;
  }
  funcctx = per_MultiFuncCall(fcinfo);
  state_ = funcctx.user_fctx;
  if (state_.sent_count < state_.result_count) {
    const nxt: Ptr = state_.result[state_.sent_count++];
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return cstring_to_text(nxt) ?? 0;
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

export function okeys_object_field_start(state_: any, fname: Ptr, isnull: boolean): JsonParseErrorType {
  const _state: OkeysState = state_;
  // only collecting keys for the top level object
  if (_state.lex.lex_level !== 1) {
    return JSON_SUCCESS;
  }
  // enlarge result array if necessary
  if (_state.result_count >= _state.result_size) {
    _state.result_size = _state.result_size * 2;
    _state.result = reallocArr(_state.result, "ptr", 8 * _state.result_size);
  }
  // save a copy of the field name
  _state.result[_state.result_count++] = pstrdup(fname);
  return JSON_SUCCESS;
}

export function okeys_array_start(state_: any): JsonParseErrorType {
  const _state: OkeysState = state_;
  // top level must be a json object
  if (_state.lex.lex_level === 0) {
    throw ereport(21, $c, 816, 'okeys_array_start')(errcode(50856066), errmsg("cannot call %s on an array", "json_object_keys"));
  }
  return JSON_SUCCESS;
}

export function okeys_scalar(state_: any, token: Ptr, tokentype: JsonTokenType): JsonParseErrorType {
  const _state: OkeysState = state_;
  // top level must be a json object
  if (_state.lex.lex_level === 0) {
    throw ereport(21, $c, 831, 'okeys_scalar')(errcode(50856066), errmsg("cannot call %s on a scalar", "json_object_keys"));
  }
  return JSON_SUCCESS;
}

/**
 * json and jsonb getter functions
 * these implement the -> ->> #> and #>> operators
 * and the json{b?}_extract_path*(json, text, ...) functions
 */
export function json_object_field(fcinfo: FunctionCallInfoBaseData): Datum {
  const json: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const fname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const fnamestr = [text_to_cstring(fname)];
  let result: Ptr = null;
  result = get_worker(json, fnamestr, null, 1, false);
  if (result !== null) {
    return result ?? 0;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

export function jsonb_object_field(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const key: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let v: JsonbValue = null;
  if (!((jb.root.header & 0x20000000) !== 0)) {
    fcinfo.isnull = true;
    return 0;
  }
  const vbuf = new JsonbValue();
  v = getKeyJsonValueFromContainer(jb.root, VARDATA_ANY(key), VARSIZE_ANY_EXHDR(key) | 0, vbuf);
  if (v !== null) {
    return JsonbValueToJsonb(v) ?? 0;
  }
  fcinfo.isnull = true;
  return 0;
}

export function json_object_field_text(fcinfo: FunctionCallInfoBaseData): Datum {
  const json: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const fname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const fnamestr = [text_to_cstring(fname)];
  let result: Ptr = null;
  result = get_worker(json, fnamestr, null, 1, true);
  if (result !== null) {
    return result ?? 0;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

export function jsonb_object_field_text(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const key: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let v: JsonbValue = null;
  if (!((jb.root.header & 0x20000000) !== 0)) {
    fcinfo.isnull = true;
    return 0;
  }
  const vbuf = new JsonbValue();
  v = getKeyJsonValueFromContainer(jb.root, VARDATA_ANY(key), VARSIZE_ANY_EXHDR(key) | 0, vbuf);
  if (v !== null && v.type !== jbvNull) {
    return JsonbValueAsText(v) ?? 0;
  }
  fcinfo.isnull = true;
  return 0;
}

export function json_array_element(fcinfo: FunctionCallInfoBaseData): Datum {
  const json: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const element = [DatumGetInt32(fcinfo.args[1].value)];
  let result: Ptr = null;
  result = get_worker(json, null, element, 1, false);
  if (result !== null) {
    return result ?? 0;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

export function jsonb_array_element(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  let element: number = DatumGetInt32(fcinfo.args[1].value);
  let v: JsonbValue = null;
  if (!((jb.root.header & 0x40000000) !== 0)) {
    fcinfo.isnull = true;
    return 0;
  }
  // Handle negative subscript
  if (element < 0) {
    const nelements: number = jb.root.header & 0xfffffff;
    if (pg_abs_s32(element) > nelements) {
      fcinfo.isnull = true;
      return 0;
    } else {
      element = ((element >>> 0) + nelements) >>> 0 | 0;
    }
  }
  v = getIthJsonbValueFromContainer(jb.root, element >>> 0);
  if (v !== null) {
    return JsonbValueToJsonb(v) ?? 0;
  }
  fcinfo.isnull = true;
  return 0;
}

export function json_array_element_text(fcinfo: FunctionCallInfoBaseData): Datum {
  const json: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const element = [DatumGetInt32(fcinfo.args[1].value)];
  let result: Ptr = null;
  result = get_worker(json, null, element, 1, true);
  if (result !== null) {
    return result ?? 0;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

export function jsonb_array_element_text(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  let element: number = DatumGetInt32(fcinfo.args[1].value);
  let v: JsonbValue = null;
  if (!((jb.root.header & 0x40000000) !== 0)) {
    fcinfo.isnull = true;
    return 0;
  }
  // Handle negative subscript
  if (element < 0) {
    const nelements: number = jb.root.header & 0xfffffff;
    if (pg_abs_s32(element) > nelements) {
      fcinfo.isnull = true;
      return 0;
    } else {
      element = ((element >>> 0) + nelements) >>> 0 | 0;
    }
  }
  v = getIthJsonbValueFromContainer(jb.root, element >>> 0);
  if (v !== null && v.type !== jbvNull) {
    return JsonbValueAsText(v) ?? 0;
  }
  fcinfo.isnull = true;
  return 0;
}

export function json_extract_path(fcinfo: FunctionCallInfoBaseData): Datum {
  return get_path_all(fcinfo, false);
}

export function json_extract_path_text(fcinfo: FunctionCallInfoBaseData): Datum {
  return get_path_all(fcinfo, true);
}

/** common routine for extract_path functions */
export function get_path_all(fcinfo: FunctionCallInfoBaseData, as_text: boolean): Datum {
  const json: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const path: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  let result: Ptr = null;
  const pathtext = [null] as Arr<Arr<Datum>>;
  const pathnulls = [null] as Arr<Arr<boolean>>;
  const npath = [0];
  let tpath: Arr<Ptr> = null;
  let ipath: Arr<number> = null;
  let i: number = 0;
  // If the array contains any null elements, return NULL, on the grounds
  // that you'd have gotten NULL if any RHS value were NULL in a nested
  // series of applications of the -> operator.  (Note: because we also
  // return NULL for error cases such as no-such-field, this is true
  // regardless of the contents of the rest of the array.)
  if (array_contains_nulls(path)) {
    fcinfo.isnull = true;
    return 0;
  }
  deconstruct_array_builtin(path, TEXTOID, pathtext, pathnulls, npath);
  tpath = newArray(npath[0], null);
  ipath = numbers(Int32Array, npath[0]);
  for (i = 0; i < npath[0]; i++) {
    tpath[i] = text_to_cstring(DatumGetPointer(pathtext[0][i]));
    // we have no idea at this stage what structure the document is so
    // just convert anything in the path that we can to an integer and set
    // all the other integers to INT_MIN which will never match.
    if (tpath[i].$i8(0) !== 0 /* \x0 */) {
      let ind: number = 0;
      const endptr = [null] as Arr<Ptr>;
      set_errno(0);
      ind = strtoint(tpath[i], endptr, 10);
      if (samePtr(endptr[0], tpath[i]) || endptr[0].$i8(0) !== 0 /* \x0 */ || errno !== 0) {
        ipath[i] = INT_MIN;
      } else {
        ipath[i] = ind;
      }
    } else {
      ipath[i] = INT_MIN;
    }
  }
  result = get_worker(json, tpath, ipath, npath[0], as_text);
  if (result !== null) {
    return result ?? 0;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

/**
 * get_worker
 *
 * common worker for all the json getter functions
 *
 * json: JSON object (in text form)
 * tpath[]: field name(s) to extract
 * ipath[]: array index(es) (zero-based) to extract, accepts negatives
 * npath: length of tpath[] and/or ipath[]
 * normalize_results: true to de-escape string and null scalars
 *
 * tpath can be NULL, or any one tpath[] entry can be NULL, if an object
 * field is not to be matched at that nesting level.  Similarly, ipath can
 * be NULL, or any one ipath[] entry can be INT_MIN if an array element is
 * not to be matched at that nesting level (a json datum should never be
 * large enough to have -INT_MIN elements due to MaxAllocSize restriction).
 */
export function get_worker(json: Ptr, tpath: Arr<Ptr>, ipath: Arr<number>, npath: number, normalize_results: boolean): Ptr {
  const sem: JsonSemAction = new JsonSemAction();
  const state_: GetState = new GetState();
  state_.lex = makeJsonLexContext(null, json, true);
  // is it "_as_text" variant?
  state_.normalize_results = normalize_results;
  state_.npath = npath;
  state_.path_names = tpath;
  state_.path_indexes = ipath;
  state_.pathok = newArray(npath, false);
  state_.array_cur_index = numbers(Int32Array, npath);
  if (npath > 0) {
    state_.pathok[0] = true;
  }
  sem.semstate = state_;
  // Not all variants need all the semantic routines. Only set the ones that
  // are actually needed for maximum efficiency.
  sem.scalar = get_scalar;
  if (npath === 0) {
    sem.object_start = get_object_start;
    sem.object_end = get_object_end;
    sem.array_start = get_array_start;
    sem.array_end = get_array_end;
  }
  if (tpath !== null) {
    sem.object_field_start = get_object_field_start;
    sem.object_field_end = get_object_field_end;
  }
  if (ipath !== null) {
    sem.array_start = get_array_start;
    sem.array_element_start = get_array_element_start;
    sem.array_element_end = get_array_element_end;
  }
  pg_parse_json_or_errsave(state_.lex, sem, null);
  freeJsonLexContext(state_.lex);
  return state_.tresult;
}

export function get_object_start(state_: any): JsonParseErrorType {
  const _state: GetState = state_;
  const lex_level: number = _state.lex.lex_level;
  if (lex_level === 0 && _state.npath === 0) {
    // Special case: we should match the entire object.  We only need this
    // at outermost level because at nested levels the match will have
    // been started by the outer field or array element callback.
    _state.result_start = _state.lex.token_start;
  }
  return JSON_SUCCESS;
}

export function get_object_end(state_: any): JsonParseErrorType {
  const _state: GetState = state_;
  const lex_level: number = _state.lex.lex_level;
  if (lex_level === 0 && _state.npath === 0) {
    // Special case: return the entire object
    const start: Ptr = _state.result_start;
    const len: number = _state.lex.prev_token_terminator.$o - start.$o | 0;
    _state.tresult = cstring_to_text_with_len(start, len);
  }
  return JSON_SUCCESS;
}

export function get_object_field_start(state_: any, fname: Ptr, isnull: boolean): JsonParseErrorType {
  const _state: GetState = state_;
  let get_next: boolean = false;
  const lex_level: number = _state.lex.lex_level;
  if (lex_level <= _state.npath && _state.pathok[lex_level - 1] && _state.path_names !== null && _state.path_names[lex_level - 1] !== null && strcmp(fname, _state.path_names[lex_level - 1]) === 0) {
    if (lex_level < _state.npath) {
      // if not at end of path just mark path ok
      _state.pathok[lex_level] = true;
    } else {
      // end of path, so we want this value
      get_next = true;
    }
  }
  if (get_next) {
    // this object overrides any previous matching object
    _state.tresult = null;
    _state.result_start = null;
    if (_state.normalize_results && _state.lex.token_type === JSON_TOKEN_STRING) {
      // for as_text variants, tell get_scalar to set it for us
      _state.next_scalar = true;
    } else {
      // for non-as_text variants, just note the json starting point
      _state.result_start = _state.lex.token_start;
    }
  }
  return JSON_SUCCESS;
}

export function get_object_field_end(state_: any, fname: Ptr, isnull: boolean): JsonParseErrorType {
  const _state: GetState = state_;
  let get_last: boolean = false;
  const lex_level: number = _state.lex.lex_level;
  // same tests as in get_object_field_start
  if (lex_level <= _state.npath && _state.pathok[lex_level - 1] && _state.path_names !== null && _state.path_names[lex_level - 1] !== null && strcmp(fname, _state.path_names[lex_level - 1]) === 0) {
    if (lex_level < _state.npath) {
      // done with this field so reset pathok
      _state.pathok[lex_level] = false;
    } else {
      // end of path, so we want this value
      get_last = true;
    }
  }
  // for as_text scalar case, our work is already done
  if (get_last && _state.result_start !== null) {
    // make a text object from the string from the previously noted json
    // start up to the end of the previous token (the lexer is by now
    // ahead of us on whatever came after what we're interested in).
    if (isnull && _state.normalize_results) {
      _state.tresult = null;
    } else {
      const start: Ptr = _state.result_start;
      const len: number = _state.lex.prev_token_terminator.$o - start.$o | 0;
      _state.tresult = cstring_to_text_with_len(start, len);
    }
    // this should be unnecessary but let's do it for cleanliness:
    _state.result_start = null;
  }
  return JSON_SUCCESS;
}

export function get_array_start(state_: any): JsonParseErrorType {
  const _state: GetState = state_;
  const lex_level: number = _state.lex.lex_level;
  if (lex_level < _state.npath) {
    // Initialize counting of elements in this array
    _state.array_cur_index[lex_level] = -1;
    // INT_MIN value is reserved to represent invalid subscript
    if (_state.path_indexes[lex_level] < 0 && _state.path_indexes[lex_level] !== INT_MIN) {
      // Negative subscript -- convert to positive-wise subscript
      let error: JsonParseErrorType = 0;
      const nelements = [0];
      error = json_count_array_elements(_state.lex, nelements);
      if (error !== JSON_SUCCESS) {
        json_errsave_error(error, _state.lex, null);
      }
      if (-_state.path_indexes[lex_level] <= nelements[0]) {
        _state.path_indexes[lex_level] += nelements[0];
      }
    }
  } else if (lex_level === 0 && _state.npath === 0) {
    // Special case: we should match the entire array.  We only need this
    // at the outermost level because at nested levels the match will have
    // been started by the outer field or array element callback.
    _state.result_start = _state.lex.token_start;
  }
  return JSON_SUCCESS;
}

export function get_array_end(state_: any): JsonParseErrorType {
  const _state: GetState = state_;
  const lex_level: number = _state.lex.lex_level;
  if (lex_level === 0 && _state.npath === 0) {
    // Special case: return the entire array
    const start: Ptr = _state.result_start;
    const len: number = _state.lex.prev_token_terminator.$o - start.$o | 0;
    _state.tresult = cstring_to_text_with_len(start, len);
  }
  return JSON_SUCCESS;
}

export function get_array_element_start(state_: any, isnull: boolean): JsonParseErrorType {
  const _state: GetState = state_;
  let get_next: boolean = false;
  const lex_level: number = _state.lex.lex_level;
  // Update array element counter
  if (lex_level <= _state.npath) {
    _state.array_cur_index[lex_level - 1]++;
  }
  if (lex_level <= _state.npath && _state.pathok[lex_level - 1] && _state.path_indexes !== null && _state.array_cur_index[lex_level - 1] === _state.path_indexes[lex_level - 1]) {
    if (lex_level < _state.npath) {
      // if not at end of path just mark path ok
      _state.pathok[lex_level] = true;
    } else {
      // end of path, so we want this value
      get_next = true;
    }
  }
  // same logic as for objects
  if (get_next) {
    _state.tresult = null;
    _state.result_start = null;
    if (_state.normalize_results && _state.lex.token_type === JSON_TOKEN_STRING) {
      _state.next_scalar = true;
    } else {
      _state.result_start = _state.lex.token_start;
    }
  }
  return JSON_SUCCESS;
}

export function get_array_element_end(state_: any, isnull: boolean): JsonParseErrorType {
  const _state: GetState = state_;
  let get_last: boolean = false;
  const lex_level: number = _state.lex.lex_level;
  // same tests as in get_array_element_start
  if (lex_level <= _state.npath && _state.pathok[lex_level - 1] && _state.path_indexes !== null && _state.array_cur_index[lex_level - 1] === _state.path_indexes[lex_level - 1]) {
    if (lex_level < _state.npath) {
      // done with this element so reset pathok
      _state.pathok[lex_level] = false;
    } else {
      // end of path, so we want this value
      get_last = true;
    }
  }
  // same logic as for objects
  if (get_last && _state.result_start !== null) {
    if (isnull && _state.normalize_results) {
      _state.tresult = null;
    } else {
      const start: Ptr = _state.result_start;
      const len: number = _state.lex.prev_token_terminator.$o - start.$o | 0;
      _state.tresult = cstring_to_text_with_len(start, len);
    }
    _state.result_start = null;
  }
  return JSON_SUCCESS;
}

export function get_scalar(state_: any, token: Ptr, tokentype: JsonTokenType): JsonParseErrorType {
  const _state: GetState = state_;
  const lex_level: number = _state.lex.lex_level;
  // Check for whole-object match
  if (lex_level === 0 && _state.npath === 0) {
    if (_state.normalize_results && tokentype === JSON_TOKEN_STRING) {
      // we want the de-escaped string
      _state.next_scalar = true;
    } else if (_state.normalize_results && tokentype === JSON_TOKEN_NULL) {
      _state.tresult = null;
    } else {
      // This is a bit hokey: we will suppress whitespace after the
      // scalar token, but not whitespace before it.  Probably not worth
      // doing our own space-skipping to avoid that.
      const start: Ptr = _state.lex.input;
      const len: number = _state.lex.prev_token_terminator.$o - start.$o | 0;
      _state.tresult = cstring_to_text_with_len(start, len);
    }
  }
  if (_state.next_scalar) {
    // a de-escaped text value is wanted, so supply it
    _state.tresult = cstring_to_text(token);
    // make sure the next call to get_scalar doesn't overwrite it
    _state.next_scalar = false;
  }
  return JSON_SUCCESS;
}

export function jsonb_extract_path(fcinfo: FunctionCallInfoBaseData): Datum {
  return get_jsonb_path_all(fcinfo, false);
}

export function jsonb_extract_path_text(fcinfo: FunctionCallInfoBaseData): Datum {
  return get_jsonb_path_all(fcinfo, true);
}

export function get_jsonb_path_all(fcinfo: FunctionCallInfoBaseData, as_text: boolean): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const path: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  const pathtext = [null] as Arr<Arr<Datum>>;
  const pathnulls = [null] as Arr<Arr<boolean>>;
  const isnull = [false];
  const npath = [0];
  let res: Datum = 0;
  // If the array contains any null elements, return NULL, on the grounds
  // that you'd have gotten NULL if any RHS value were NULL in a nested
  // series of applications of the -> operator.  (Note: because we also
  // return NULL for error cases such as no-such-field, this is true
  // regardless of the contents of the rest of the array.)
  if (array_contains_nulls(path)) {
    fcinfo.isnull = true;
    return 0;
  }
  deconstruct_array_builtin(path, TEXTOID, pathtext, pathnulls, npath);
  res = jsonb_get_element(jb, pathtext[0], npath[0], isnull, as_text);
  if (isnull[0]) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return res;
  }
}

export function jsonb_get_element(jb: Jsonb, path: Arr<Datum>, npath: number, isnull: Arr<boolean>, as_text: boolean): Datum {
  let container: JsonbContainer = jb.root;
  let jbvp: JsonbValue = null;
  let i: number = 0;
  let have_object: boolean = false;
  let have_array: boolean = false;
  isnull[0] = false;
  // Identify whether we have object, array, or scalar at top-level
  if ((jb.root.header & 0x20000000) !== 0) {
    have_object = true;
  } else if ((jb.root.header & 0x40000000) !== 0 && !((jb.root.header & 0x10000000) !== 0)) {
    have_array = true;
  } else {
    // Extract the scalar value, if it is what we'll return
    if (npath <= 0) {
      jbvp = getIthJsonbValueFromContainer(container, 0);
    }
  }
  // If the array is empty, return the entire LHS object, on the grounds
  // that we should do zero field or element extractions.  For the
  // non-scalar case we can just hand back the object without much work. For
  // the scalar case, fall through and deal with the value below the loop.
  // (This inconsistency arises because there's no easy way to generate a
  // JsonbValue directly for root-level containers.)
  if (npath <= 0 && jbvp === null) {
    if (as_text) {
      return cstring_to_text(JsonbToCString(null, container, VARSIZE(jb) | 0)) ?? 0;
    } else {
      // not text mode - just hand back the jsonb
      return jb ?? 0;
    }
  }
  for (i = 0; i < npath; i++) {
    if (have_object) {
      const subscr: Ptr = pg_detoast_datum_packed(DatumGetPointer(path[i]));
      jbvp = getKeyJsonValueFromContainer(container, VARDATA_ANY(subscr), VARSIZE_ANY_EXHDR(subscr) | 0, null);
    } else if (have_array) {
      let lindex: number = 0;
      let index: number = 0;
      const indextext: Ptr = text_to_cstring(DatumGetPointer(path[i]));
      const endptr = [null] as Arr<Ptr>;
      set_errno(0);
      lindex = strtoint(indextext, endptr, 10);
      if (samePtr(endptr[0], indextext) || endptr[0].$i8(0) !== 0 /* \x0 */ || errno !== 0) {
        isnull[0] = true;
        return 0;
      }
      if (lindex >= 0) {
        index = lindex >>> 0;
      } else {
        // Handle negative subscript
        let nelements: number = 0;
        // Container must be array, but make sure
        if (!((container.header & 0x40000000) !== 0)) {
          throw elog(21, $c, 1615, 'jsonb_get_element')("not a jsonb array");
        }
        nelements = container.header & 0xfffffff;
        if (lindex === INT_MIN || -lindex >>> 0 > nelements) {
          isnull[0] = true;
          return 0;
        } else {
          index = (nelements + (lindex >>> 0)) >>> 0;
        }
      }
      jbvp = getIthJsonbValueFromContainer(container, index);
    } else {
      // scalar, extraction yields a null
      isnull[0] = true;
      return 0;
    }
    if (jbvp === null) {
      isnull[0] = true;
      return 0;
    } else if (i === npath - 1) {
      break;
    }
    if (jbvp.type === jbvBinary) {
      container = jbvp.val.binary.data;
      have_object = (container.header & 0x20000000) !== 0;
      have_array = (container.header & 0x40000000) !== 0;
    } else {
      have_object = false;
      have_array = false;
    }
  }
  if (as_text) {
    if (jbvp.type === jbvNull) {
      isnull[0] = true;
      return 0;
    }
    return JsonbValueAsText(jbvp) ?? 0;
  } else {
    const res: Jsonb = JsonbValueToJsonb(jbvp);
    // not text mode - just hand back the jsonb
    return res ?? 0;
  }
}

export function jsonb_set_element(jb: Jsonb, path: Arr<Datum>, path_len: number, newval: JsonbValue): Datum {
  const it = [null] as Arr<JsonbIterator>;
  const path_nulls: Arr<boolean> = newArray(path_len, false);
  if (newval.type === jbvArray && newval.val.array.rawScalar) {
    assignAs(JsonbValue, newval, newval.val.array.elems);
  }
  it[0] = JsonbIteratorInit(jb.root);
  const state_ = new JsonbInState();
  setPath(it, path, path_nulls, path_len, state_, 0, newval, JB_PATH_CREATE | JB_PATH_FILL_GAPS | JB_PATH_CONSISTENT_POSITION);
  pfree(typed(path_nulls, "bool"));
  return JsonbValueToJsonb(state_.result) ?? 0;
}

export function push_null_elements(ps: JsonbInState, num: number): void {
  const null_ = new JsonbValue();
  null_.type = jbvNull;
  while (num-- > 0) {
    pushJsonbValue(ps, WJB_ELEM, null_);
  }
}

/**
 * Prepare a new structure containing nested empty objects and arrays
 * corresponding to the specified path, and assign a new value at the end of
 * this path. E.g. the path [a][0][b] with the new value 1 will produce the
 * structure {a: [{b: 1}]}.
 *
 * Caller is responsible to make sure such path does not exist yet.
 */
export function push_path(st: JsonbInState, level: number, path_elems: Arr<Datum>, path_nulls: Arr<boolean>, path_len: number, newval: JsonbValue): void {
  // tpath contains expected type of an empty jsonb created at each level
  // higher or equal to the current one, either jbvObject or jbvArray. Since
  // it contains only information about path slice from level to the end,
  // the access index must be normalized by level.
  const tpath: Arr<number> = numbers(Int32Array, path_len - level);
  const newkey = new JsonbValue();
  // Create first part of the chain with beginning tokens. For the current
  // level WJB_BEGIN_OBJECT/WJB_BEGIN_ARRAY was already created, so start
  // with the next one.
  for (let i: number = level + 1; i < path_len; i++) {
    let c: Ptr = null;
    const badp = [null] as Arr<Ptr>;
    let lindex: number = 0;
    if (path_nulls[i]) {
      break;
    }
    // Try to convert to an integer to find out the expected type, object
    // or array.
    c = text_to_cstring(DatumGetPointer(path_elems[i]));
    set_errno(0);
    lindex = strtoint(c, badp, 10);
    if (samePtr(badp[0], c) || badp[0].$i8(0) !== 0 /* \x0 */ || errno !== 0) {
      // text, an object is expected
      newkey.type = jbvString;
      newkey.val.string.val = c;
      newkey.val.string.len = strlen(c) | 0;
      pushJsonbValue(st, WJB_BEGIN_OBJECT, null);
      pushJsonbValue(st, WJB_KEY, newkey);
      tpath[i - level] = jbvObject;
    } else {
      // integer, an array is expected
      pushJsonbValue(st, WJB_BEGIN_ARRAY, null);
      push_null_elements(st, lindex);
      tpath[i - level] = jbvArray;
    }
  }
  // Insert an actual value for either an object or array
  if (tpath[path_len - level - 1] === jbvArray) {
    pushJsonbValue(st, WJB_ELEM, newval);
  } else {
    pushJsonbValue(st, WJB_VALUE, newval);
  }
  // Close everything up to the last but one level. The last one will be
  // closed outside of this function.
  for (let i: number = path_len - 1; i > level; i--) {
    if (path_nulls[i]) {
      break;
    }
    if (tpath[i - level] === jbvObject) {
      pushJsonbValue(st, WJB_END_OBJECT, null);
    } else {
      pushJsonbValue(st, WJB_END_ARRAY, null);
    }
  }
}

/** Return the text representation of the given JsonbValue. */
export function JsonbValueAsText(v: JsonbValue): Ptr {
  switch (v.type) {
    case jbvNull:
      return null;
    case jbvBool:
      return v.val.boolean ? cstring_to_text_with_len($("true"), 4) : cstring_to_text_with_len($("false"), 5);
    case jbvString:
      return cstring_to_text_with_len(v.val.string.val, v.val.string.len);
    case jbvNumeric:
      {
        let cstr_: Datum = 0;
        cstr_ = DirectFunctionCall1Coll(numeric_out, 0, v.val.numeric ?? 0);
        return cstring_to_text(DatumGetCString(cstr_));
      }
    case jbvBinary:
      {
        const jtext = new StringInfoData();
        initStringInfo(jtext);
        JsonbToCString(jtext, v.val.binary.data, v.val.binary.len);
        return cstring_to_text_with_len(jtext.data, jtext.len);
      }
    default:
      throw elog(21, $c, 1841, 'JsonbValueAsText')("unrecognized jsonb type: %d", v.type | 0);
      return null;
  }
}

/** SQL function json_array_length(json) -> int */
export function json_array_length(fcinfo: FunctionCallInfoBaseData): Datum {
  const json: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let state_: AlenState = null;
  let sem: JsonSemAction = null;
  state_ = new AlenState();
  const lex = new JsonLexContext();
  state_.lex = makeJsonLexContext(lex, json, false);
  // palloc0 does this for us
  sem = new JsonSemAction();
  sem.semstate = state_;
  sem.object_start = alen_object_start;
  sem.scalar = alen_scalar;
  sem.array_element_start = alen_array_element_start;
  pg_parse_json_or_errsave(state_.lex, sem, null);
  return Int32GetDatum(state_.count);
}

export function jsonb_array_length(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  if ((jb.root.header & 0x10000000) !== 0) {
    throw ereport(21, $c, 1881, 'jsonb_array_length')(errcode(50856066), errmsg("cannot get array length of a scalar"));
  } else if (!((jb.root.header & 0x40000000) !== 0)) {
    throw ereport(21, $c, 1885, 'jsonb_array_length')(errcode(50856066), errmsg("cannot get array length of a non-array"));
  }
  return Int32GetDatum(jb.root.header & 0xfffffff | 0);
}

/**
 * These next two checks ensure that the json is an array (since it can't be
 * a scalar or an object).
 */
export function alen_object_start(state_: any): JsonParseErrorType {
  const _state: AlenState = state_;
  // json structure check
  if (_state.lex.lex_level === 0) {
    throw ereport(21, $c, 1904, 'alen_object_start')(errcode(50856066), errmsg("cannot get array length of a non-array"));
  }
  return JSON_SUCCESS;
}

export function alen_scalar(state_: any, token: Ptr, tokentype: JsonTokenType): JsonParseErrorType {
  const _state: AlenState = state_;
  // json structure check
  if (_state.lex.lex_level === 0) {
    throw ereport(21, $c, 1918, 'alen_scalar')(errcode(50856066), errmsg("cannot get array length of a scalar"));
  }
  return JSON_SUCCESS;
}

export function alen_array_element_start(state_: any, isnull: boolean): JsonParseErrorType {
  const _state: AlenState = state_;
  // just count up all the level 1 elements
  if (_state.lex.lex_level === 1) {
    _state.count++;
  }
  return JSON_SUCCESS;
}

/**
 * SQL function json_each and json_each_text
 *
 * decompose a json object into key value pairs.
 *
 * Unlike json_object_keys() these SRFs operate in materialize mode,
 * stashing results into a Tuplestore object as they go.
 * The construction of tuples is done using a temporary memory context
 * that is cleared out after each tuple is built.
 */
export function json_each(fcinfo: FunctionCallInfoBaseData): Datum {
  return each_worker(fcinfo, false);
}

export function jsonb_each(fcinfo: FunctionCallInfoBaseData): Datum {
  return each_worker_jsonb(fcinfo, $("jsonb_each"), false);
}

export function json_each_text(fcinfo: FunctionCallInfoBaseData): Datum {
  return each_worker(fcinfo, true);
}

export function jsonb_each_text(fcinfo: FunctionCallInfoBaseData): Datum {
  return each_worker_jsonb(fcinfo, $("jsonb_each_text"), true);
}

export function each_worker_jsonb(fcinfo: FunctionCallInfoBaseData, funcname: Ptr, as_text: boolean): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  let rsi: ReturnSetInfo = null;
  let old_cxt: MemoryContextData = null;
  let tmp_cxt: MemoryContextData = null;
  let skipNested: boolean = false;
  const it = [null] as Arr<JsonbIterator>;
  let r: JsonbIteratorToken = 0;
  if (!((jb.root.header & 0x20000000) !== 0)) {
    throw ereport(21, $c, 1984, 'each_worker_jsonb')(errcode(50856066), errmsg("cannot call %s on a non-object", funcname));
  }
  rsi = fcinfo.resultinfo as any as ReturnSetInfo;
  InitMaterializedSRF(fcinfo, MAT_SRF_BLESS);
  tmp_cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("jsonb_each temporary cxt"), 0, 8192, 8388608);
  it[0] = JsonbIteratorInit(jb.root);
  const v = new JsonbValue();
  while ((r = JsonbIteratorNext(it, v, skipNested)) !== WJB_DONE) {
    skipNested = true;
    if (r === WJB_KEY) {
      let key: Ptr = null;
      // Use the tmp context so we can clean up after each tuple is done
      old_cxt = MemoryContextSwitchTo(tmp_cxt);
      key = cstring_to_text_with_len(v.val.string.val, v.val.string.len);
      // The next thing the iterator fetches should be the value, no
      // matter what shape it is.
      r = JsonbIteratorNext(it, v, skipNested);
      const values = newArray<Datum>(2, 0);
      values[0] = key ?? 0;
      const nulls = [false, false];
      if (as_text) {
        if (v.type === jbvNull) {
          // a json null is an sql null in text mode
          nulls[1] = true;
          values[1] = 0;
        } else {
          values[1] = JsonbValueAsText(v) ?? 0;
        }
      } else {
        // Not in text mode, just return the Jsonb
        const val: Jsonb = JsonbValueToJsonb(v);
        values[1] = val ?? 0;
      }
      tuplestore_putvalues(rsi.setResult, rsi.setDesc, values, nulls);
      // clean up and switch back
      MemoryContextSwitchTo(old_cxt);
      MemoryContextReset(tmp_cxt);
    }
  }
  MemoryContextDelete(tmp_cxt);
  fcinfo.isnull = true;
  return 0;
}

export function each_worker(fcinfo: FunctionCallInfoBaseData, as_text: boolean): Datum {
  const json: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let sem: JsonSemAction = null;
  let rsi: ReturnSetInfo = null;
  let state_: EachState = null;
  state_ = new EachState();
  sem = new JsonSemAction();
  rsi = fcinfo.resultinfo as any as ReturnSetInfo;
  InitMaterializedSRF(fcinfo, MAT_SRF_BLESS);
  state_.tuple_store = rsi.setResult;
  state_.ret_tdesc = rsi.setDesc;
  sem.semstate = state_;
  sem.array_start = each_array_start;
  sem.scalar = each_scalar;
  sem.object_field_start = each_object_field_start;
  sem.object_field_end = each_object_field_end;
  state_.normalize_results = as_text;
  state_.next_scalar = false;
  const lex = new JsonLexContext();
  state_.lex = makeJsonLexContext(lex, json, true);
  state_.tmp_cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("json_each temporary cxt"), 0, 8192, 8388608);
  pg_parse_json_or_errsave(lex, sem, null);
  MemoryContextDelete(state_.tmp_cxt);
  freeJsonLexContext(lex);
  fcinfo.isnull = true;
  return 0;
}

export function each_object_field_start(state_: any, fname: Ptr, isnull: boolean): JsonParseErrorType {
  const _state: EachState = state_;
  // save a pointer to where the value starts
  if (_state.lex.lex_level === 1) {
    // next_scalar will be reset in the object_field_end handler, and
    // since we know the value is a scalar there is no danger of it being
    // on while recursing down the tree.
    if (_state.normalize_results && _state.lex.token_type === JSON_TOKEN_STRING) {
      _state.next_scalar = true;
    } else {
      _state.result_start = _state.lex.token_start;
    }
  }
  return JSON_SUCCESS;
}

export function each_object_field_end(state_: any, fname: Ptr, isnull: boolean): JsonParseErrorType {
  const _state: EachState = state_;
  let old_cxt: MemoryContextData = null;
  let len: number = 0;
  let val: Ptr = null;
  let tuple: HeapTupleData = null;
  // skip over nested objects
  if (_state.lex.lex_level !== 1) {
    return JSON_SUCCESS;
  }
  // use the tmp context so we can clean up after each tuple is done
  old_cxt = MemoryContextSwitchTo(_state.tmp_cxt);
  const values = newArray<Datum>(2, 0);
  values[0] = cstring_to_text(fname) ?? 0;
  const nulls = [false, false];
  if (isnull && _state.normalize_results) {
    nulls[1] = true;
    values[1] = 0;
  } else if (_state.next_scalar) {
    values[1] = cstring_to_text(_state.normalized_scalar) ?? 0;
    _state.next_scalar = false;
  } else {
    len = _state.lex.prev_token_terminator.$o - _state.result_start.$o | 0;
    val = cstring_to_text_with_len(_state.result_start, len);
    values[1] = val ?? 0;
  }
  tuple = heap_form_tuple(_state.ret_tdesc, values, nulls);
  tuplestore_puttuple(_state.tuple_store, tuple);
  // clean up and switch back
  MemoryContextSwitchTo(old_cxt);
  MemoryContextReset(_state.tmp_cxt);
  return JSON_SUCCESS;
}

export function each_array_start(state_: any): JsonParseErrorType {
  const _state: EachState = state_;
  // json structure check
  if (_state.lex.lex_level === 0) {
    throw ereport(21, $c, 2172, 'each_array_start')(errcode(50856066), errmsg("cannot deconstruct an array as an object"));
  }
  return JSON_SUCCESS;
}

export function each_scalar(state_: any, token: Ptr, tokentype: JsonTokenType): JsonParseErrorType {
  const _state: EachState = state_;
  // json structure check
  if (_state.lex.lex_level === 0) {
    throw ereport(21, $c, 2186, 'each_scalar')(errcode(50856066), errmsg("cannot deconstruct a scalar"));
  }
  // supply de-escaped value if required
  if (_state.next_scalar) {
    _state.normalized_scalar = token;
  }
  return JSON_SUCCESS;
}

/**
 * SQL functions json_array_elements and json_array_elements_text
 *
 * get the elements from a json array
 *
 * a lot of this processing is similar to the json_each* functions
 */
export function jsonb_array_elements(fcinfo: FunctionCallInfoBaseData): Datum {
  return elements_worker_jsonb(fcinfo, $("jsonb_array_elements"), false);
}

export function jsonb_array_elements_text(fcinfo: FunctionCallInfoBaseData): Datum {
  return elements_worker_jsonb(fcinfo, $("jsonb_array_elements_text"), true);
}

export function elements_worker_jsonb(fcinfo: FunctionCallInfoBaseData, funcname: Ptr, as_text: boolean): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  let rsi: ReturnSetInfo = null;
  let old_cxt: MemoryContextData = null;
  let tmp_cxt: MemoryContextData = null;
  let skipNested: boolean = false;
  const it = [null] as Arr<JsonbIterator>;
  let r: JsonbIteratorToken = 0;
  if ((jb.root.header & 0x10000000) !== 0) {
    throw ereport(21, $c, 2231, 'elements_worker_jsonb')(errcode(50856066), errmsg("cannot extract elements from a scalar"));
  } else if (!((jb.root.header & 0x40000000) !== 0)) {
    throw ereport(21, $c, 2235, 'elements_worker_jsonb')(errcode(50856066), errmsg("cannot extract elements from an object"));
  }
  rsi = fcinfo.resultinfo as any as ReturnSetInfo;
  InitMaterializedSRF(fcinfo, MAT_SRF_USE_EXPECTED_DESC | MAT_SRF_BLESS);
  tmp_cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("jsonb_array_elements temporary cxt"), 0, 8192, 8388608);
  it[0] = JsonbIteratorInit(jb.root);
  const v = new JsonbValue();
  while ((r = JsonbIteratorNext(it, v, skipNested)) !== WJB_DONE) {
    skipNested = true;
    if (r === WJB_ELEM) {
      // use the tmp context so we can clean up after each tuple is done
      old_cxt = MemoryContextSwitchTo(tmp_cxt);
      const nulls = [false];
      const values = newArray<Datum>(1, 0);
      if (as_text) {
        if (v.type === jbvNull) {
          // a json null is an sql null in text mode
          nulls[0] = true;
          values[0] = 0;
        } else {
          values[0] = JsonbValueAsText(v) ?? 0;
        }
      } else {
        // Not in text mode, just return the Jsonb
        const val: Jsonb = JsonbValueToJsonb(v);
        values[0] = val ?? 0;
      }
      tuplestore_putvalues(rsi.setResult, rsi.setDesc, values, nulls);
      // clean up and switch back
      MemoryContextSwitchTo(old_cxt);
      MemoryContextReset(tmp_cxt);
    }
  }
  MemoryContextDelete(tmp_cxt);
  fcinfo.isnull = true;
  return 0;
}

export function json_array_elements(fcinfo: FunctionCallInfoBaseData): Datum {
  return elements_worker(fcinfo, $("json_array_elements"), false);
}

export function json_array_elements_text(fcinfo: FunctionCallInfoBaseData): Datum {
  return elements_worker(fcinfo, $("json_array_elements_text"), true);
}

export function elements_worker(fcinfo: FunctionCallInfoBaseData, funcname: Ptr, as_text: boolean): Datum {
  const json: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let sem: JsonSemAction = null;
  let rsi: ReturnSetInfo = null;
  let state_: ElementsState = null;
  const lex = new JsonLexContext();
  // elements only needs escaped strings when as_text
  makeJsonLexContext(lex, json, as_text);
  state_ = new ElementsState();
  sem = new JsonSemAction();
  InitMaterializedSRF(fcinfo, MAT_SRF_USE_EXPECTED_DESC | MAT_SRF_BLESS);
  rsi = fcinfo.resultinfo as any as ReturnSetInfo;
  state_.tuple_store = rsi.setResult;
  state_.ret_tdesc = rsi.setDesc;
  sem.semstate = state_;
  sem.object_start = elements_object_start;
  sem.scalar = elements_scalar;
  sem.array_element_start = elements_array_element_start;
  sem.array_element_end = elements_array_element_end;
  state_.function_name = funcname;
  state_.normalize_results = as_text;
  state_.next_scalar = false;
  state_.lex = lex;
  state_.tmp_cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("json_array_elements temporary cxt"), 0, 8192, 8388608);
  pg_parse_json_or_errsave(lex, sem, null);
  MemoryContextDelete(state_.tmp_cxt);
  freeJsonLexContext(lex);
  fcinfo.isnull = true;
  return 0;
}

export function elements_array_element_start(state_: any, isnull: boolean): JsonParseErrorType {
  const _state: ElementsState = state_;
  // save a pointer to where the value starts
  if (_state.lex.lex_level === 1) {
    // next_scalar will be reset in the array_element_end handler, and
    // since we know the value is a scalar there is no danger of it being
    // on while recursing down the tree.
    if (_state.normalize_results && _state.lex.token_type === JSON_TOKEN_STRING) {
      _state.next_scalar = true;
    } else {
      _state.result_start = _state.lex.token_start;
    }
  }
  return JSON_SUCCESS;
}

export function elements_array_element_end(state_: any, isnull: boolean): JsonParseErrorType {
  const _state: ElementsState = state_;
  let old_cxt: MemoryContextData = null;
  let len: number = 0;
  let val: Ptr = null;
  let tuple: HeapTupleData = null;
  // skip over nested objects
  if (_state.lex.lex_level !== 1) {
    return JSON_SUCCESS;
  }
  // use the tmp context so we can clean up after each tuple is done
  old_cxt = MemoryContextSwitchTo(_state.tmp_cxt);
  const nulls = [false];
  const values = newArray<Datum>(1, 0);
  if (isnull && _state.normalize_results) {
    nulls[0] = true;
    values[0] = 0;
  } else if (_state.next_scalar) {
    values[0] = cstring_to_text(_state.normalized_scalar) ?? 0;
    _state.next_scalar = false;
  } else {
    len = _state.lex.prev_token_terminator.$o - _state.result_start.$o | 0;
    val = cstring_to_text_with_len(_state.result_start, len);
    values[0] = val ?? 0;
  }
  tuple = heap_form_tuple(_state.ret_tdesc, values, nulls);
  tuplestore_puttuple(_state.tuple_store, tuple);
  // clean up and switch back
  MemoryContextSwitchTo(old_cxt);
  MemoryContextReset(_state.tmp_cxt);
  return JSON_SUCCESS;
}

export function elements_object_start(state_: any): JsonParseErrorType {
  const _state: ElementsState = state_;
  // json structure check
  if (_state.lex.lex_level === 0) {
    throw ereport(21, $c, 2422, 'elements_object_start')(errcode(50856066), errmsg("cannot call %s on a non-array", _state.function_name));
  }
  return JSON_SUCCESS;
}

export function elements_scalar(state_: any, token: Ptr, tokentype: JsonTokenType): JsonParseErrorType {
  const _state: ElementsState = state_;
  // json structure check
  if (_state.lex.lex_level === 0) {
    throw ereport(21, $c, 2437, 'elements_scalar')(errcode(50856066), errmsg("cannot call %s on a scalar", _state.function_name));
  }
  // supply de-escaped value if required
  if (_state.next_scalar) {
    _state.normalized_scalar = token;
  }
  return JSON_SUCCESS;
}

/**
 * SQL function json_populate_record
 *
 * set fields in a record from the argument json
 *
 * Code adapted shamelessly from hstore's populate_record
 * which is in turn partly adapted from record_out.
 *
 * The json is decomposed into a hash table, in which each
 * field in the record is then looked up by name. For jsonb
 * we fetch the values direct from the object.
 */
export function jsonb_populate_record(fcinfo: FunctionCallInfoBaseData): Datum {
  return populate_record_worker(fcinfo, $("jsonb_populate_record"), false, true, null);
}

/**
 * SQL function that can be used for testing json_populate_record().
 *
 * Returns false if json_populate_record() encounters an error for the
 * provided input JSON object, true otherwise.
 */
export function jsonb_populate_record_valid(fcinfo: FunctionCallInfoBaseData): Datum {
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  populate_record_worker(fcinfo, $("jsonb_populate_record"), false, true, escontext as any as Node);
  return BoolGetDatum(!escontext.error_occurred);
}

export function jsonb_to_record(fcinfo: FunctionCallInfoBaseData): Datum {
  return populate_record_worker(fcinfo, $("jsonb_to_record"), false, false, null);
}

export function json_populate_record(fcinfo: FunctionCallInfoBaseData): Datum {
  return populate_record_worker(fcinfo, $("json_populate_record"), true, true, null);
}

export function json_to_record(fcinfo: FunctionCallInfoBaseData): Datum {
  return populate_record_worker(fcinfo, $("json_to_record"), true, false, null);
}

/** helper function for diagnostics */
export function populate_array_report_expected_array(ctx: PopulateArrayContext, ndim: number): void {
  if (ndim <= 0) {
    if (ctx.colname) {
      errsave(ctx.escontext, $c, 2513, 'populate_array_report_expected_array')?.(errcode(33685634), errmsg("expected JSON array"), errhint("See the value of key \"%s\".", ctx.colname));
    } else {
      errsave(ctx.escontext, $c, 2518, 'populate_array_report_expected_array')?.(errcode(33685634), errmsg("expected JSON array"));
    }
    return;
  } else {
    let i: number = 0;
    const indices = new StringInfoData();
    initStringInfo(indices);
    for (i = 0; i < ndim; i++) {
      appendStringInfo(indices, "[%d]", ctx.sizes[i]);
    }
    if (ctx.colname) {
      errsave(ctx.escontext, $c, 2536, 'populate_array_report_expected_array')?.(errcode(33685634), errmsg("expected JSON array"), errhint("See the array element %s of key \"%s\".", indices.data, ctx.colname));
    } else {
      errsave(ctx.escontext, $c, 2542, 'populate_array_report_expected_array')?.(errcode(33685634), errmsg("expected JSON array"), errhint("See the array element %s.", indices.data));
    }
    return;
  }
}

/**
 * Validate and set ndims for populating an array with some
 * populate_array_*() function.
 *
 * Returns false if the input (ndims) is erroneous.
 */
export function populate_array_assign_ndims(ctx: PopulateArrayContext, ndims: number): boolean {
  let i: number = 0;
  if (ndims <= 0) {
    populate_array_report_expected_array(ctx, ndims);
    // Getting here means the error was reported softly.
    return false;
  }
  ctx.ndims = ndims;
  ctx.dims = numbers(Int32Array, ndims);
  ctx.sizes = numbers(Int32Array, ndims);
  for (i = 0; i < ndims; i++) {
    ctx.dims[i] = -1; // dimensions are unknown yet
  }
  return true;
}

/**
 * Check the populated subarray dimension
 *
 * Returns false if the input (ndims) is erroneous.
 */
export function populate_array_check_dimension(ctx: PopulateArrayContext, ndim: number): boolean {
  const dim: number = ctx.sizes[ndim]; // current dimension counter
  if (ctx.dims[ndim] === -1) {
    ctx.dims[ndim] = dim; // assign dimension if not yet known
  } else if (ctx.dims[ndim] !== dim) {
    errsave(ctx.escontext, $c, 2595, 'populate_array_check_dimension')?.(errcode(33685634), errmsg("malformed JSON array"), errdetail("Multidimensional arrays must have sub-arrays with matching dimensions."));
    return false;
  }
  // reset the current array dimension size counter
  ctx.sizes[ndim] = 0;
  // increment the parent dimension counter if it is a nested sub-array
  if (ndim > 0) {
    ctx.sizes[ndim - 1]++;
  }
  return true;
}

/**
 * Returns true if the array element value was successfully extracted from jsv
 * and added to ctx->astate.  False if an error occurred when doing so.
 */
export function populate_array_element(ctx: PopulateArrayContext, ndim: number, jsv: JsValue): boolean {
  let element: Datum = 0;
  const element_isnull = [false];
  // populate the array element
  element = populate_record_field(ctx.aio.element_info, ctx.aio.element_type, ctx.aio.element_typmod, null, ctx.mcxt, 0, jsv, element_isnull, ctx.escontext, false);
  // Nothing to do on an error.
  if (ctx.escontext !== null && ctx.escontext.type === T_ErrorSaveContext && (ctx.escontext as any as ErrorSaveContext).error_occurred) {
    return false;
  }
  accumArrayResult(ctx.astate, element, element_isnull[0], ctx.aio.element_type, ctx.acxt);
  ctx.sizes[ndim - 1]++; // increment current dimension counter
  return true;
}

/** json object start handler for populate_array_json() */
export function populate_array_object_start(_state: any): JsonParseErrorType {
  const state_: PopulateArrayState = _state;
  const ndim: number = state_.lex.lex_level;
  if (state_.ctx.ndims <= 0) {
    if (!populate_array_assign_ndims(state_.ctx, ndim)) {
      return JSON_SEM_ACTION_FAILED;
    }
  } else if (ndim < state_.ctx.ndims) {
    populate_array_report_expected_array(state_.ctx, ndim);
    // Getting here means the error was reported softly.
    return JSON_SEM_ACTION_FAILED;
  }
  return JSON_SUCCESS;
}

/** json array end handler for populate_array_json() */
export function populate_array_array_end(_state: any): JsonParseErrorType {
  const state_: PopulateArrayState = _state;
  const ctx: PopulateArrayContext = state_.ctx;
  const ndim: number = state_.lex.lex_level;
  if (ctx.ndims <= 0) {
    if (!populate_array_assign_ndims(ctx, ndim + 1)) {
      return JSON_SEM_ACTION_FAILED;
    }
  }
  if (ndim < ctx.ndims) {
    // Report if an error occurred.
    if (!populate_array_check_dimension(ctx, ndim)) {
      return JSON_SEM_ACTION_FAILED;
    }
  }
  return JSON_SUCCESS;
}

/** json array element start handler for populate_array_json() */
export function populate_array_element_start(_state: any, isnull: boolean): JsonParseErrorType {
  const state_: PopulateArrayState = _state;
  const ndim: number = state_.lex.lex_level;
  if (state_.ctx.ndims <= 0 || ndim === state_.ctx.ndims) {
    // remember current array element start
    state_.element_start = state_.lex.token_start;
    state_.element_type = state_.lex.token_type;
    state_.element_scalar = null;
  }
  return JSON_SUCCESS;
}

/** json array element end handler for populate_array_json() */
export function populate_array_element_end(_state: any, isnull: boolean): JsonParseErrorType {
  const state_: PopulateArrayState = _state;
  const ctx: PopulateArrayContext = state_.ctx;
  const ndim: number = state_.lex.lex_level;
  if (ndim === ctx.ndims) {
    const jsv = new JsValue();
    jsv.is_json = true;
    jsv.val.json.type = state_.element_type;
    if (isnull) {
      jsv.val.json.str = null;
      jsv.val.json.len = 0;
    } else if (state_.element_scalar) {
      jsv.val.json.str = state_.element_scalar;
      jsv.val.json.len = -1; // null-terminated
    } else {
      jsv.val.json.str = state_.element_start;
      jsv.val.json.len = (state_.lex.prev_token_terminator.$o - state_.element_start.$o) * 1 | 0;
    }
    // Report if an error occurred.
    if (!populate_array_element(ctx, ndim, jsv)) {
      return JSON_SEM_ACTION_FAILED;
    }
  }
  return JSON_SUCCESS;
}

/** json scalar handler for populate_array_json() */
export function populate_array_scalar(_state: any, token: Ptr, tokentype: JsonTokenType): JsonParseErrorType {
  const state_: PopulateArrayState = _state;
  const ctx: PopulateArrayContext = state_.ctx;
  const ndim: number = state_.lex.lex_level;
  if (ctx.ndims <= 0) {
    if (!populate_array_assign_ndims(ctx, ndim)) {
      return JSON_SEM_ACTION_FAILED;
    }
  } else if (ndim < ctx.ndims) {
    populate_array_report_expected_array(ctx, ndim);
    // Getting here means the error was reported softly.
    return JSON_SEM_ACTION_FAILED;
  }
  if (ndim === ctx.ndims) {
    // remember the scalar element token
    state_.element_scalar = token;
    // element_type must already be set in populate_array_element_start()
  }
  return JSON_SUCCESS;
}

/**
 * Parse a json array and populate array
 *
 * Returns false if an error occurs when parsing.
 */
export function populate_array_json(ctx: PopulateArrayContext, json: Ptr, len: number): boolean {
  const state_ = new PopulateArrayState();
  state_.lex = makeJsonLexContextCstringLen(null, json, len, GetDatabaseEncoding(), true);
  state_.ctx = ctx;
  const sem = new JsonSemAction();
  sem.semstate = state_;
  sem.object_start = populate_array_object_start;
  sem.array_end = populate_array_array_end;
  sem.array_element_start = populate_array_element_start;
  sem.array_element_end = populate_array_element_end;
  sem.scalar = populate_array_scalar;
  if (pg_parse_json_or_errsave(state_.lex, sem, ctx.escontext)) {
    // number of dimensions should be already known
  }
  freeJsonLexContext(state_.lex);
  return !(ctx.escontext !== null && ctx.escontext.type === T_ErrorSaveContext && (ctx.escontext as any as ErrorSaveContext).error_occurred);
}

/**
 * populate_array_dim_jsonb() -- Iterate recursively through jsonb sub-array
 *   elements and accumulate result using given ArrayBuildState.
 *
 * Returns false if we return partway through because of an error in a
 * subroutine.
 */
export function populate_array_dim_jsonb(ctx: PopulateArrayContext, jbv: JsonbValue, ndim: number): boolean {
  const jbc: JsonbContainer = jbv.val.binary.data;
  const it = [null] as Arr<JsonbIterator>;
  let tok: JsonbIteratorToken = 0;
  check_stack_depth();
  // Even scalars can end up here thanks to ExecEvalJsonCoercion().
  if (jbv.type !== jbvBinary || !((jbc.header & 0x40000000) !== 0) || (jbc.header & 0x10000000) !== 0) {
    populate_array_report_expected_array(ctx, ndim - 1);
    // Getting here means the error was reported softly.
    return false;
  }
  it[0] = JsonbIteratorInit(jbc);
  const val = new JsonbValue();
  tok = JsonbIteratorNext(it, val, true);
  tok = JsonbIteratorNext(it, val, true);
  // If the number of dimensions is not yet known and we have found end of
  // the array, or the first child element is not an array, then assign the
  // number of dimensions now.
  if (ctx.ndims <= 0 && (tok === WJB_END_ARRAY || tok === WJB_ELEM && (val.type !== jbvBinary || !((val.val.binary.data.header & 0x40000000) !== 0)))) {
    if (!populate_array_assign_ndims(ctx, ndim)) {
      return false;
    }
  }
  const jsv = new JsValue();
  jsv.is_json = false;
  jsv.val.jsonb = val;
  // process all the array elements
  while (tok === WJB_ELEM) {
    // Recurse only if the dimensions of dimensions is still unknown or if
    // it is not the innermost dimension.
    if (ctx.ndims > 0 && ndim >= ctx.ndims) {
      if (!populate_array_element(ctx, ndim, jsv)) {
        return false;
      }
    } else {
      // populate child sub-array
      if (!populate_array_dim_jsonb(ctx, val, ndim + 1)) {
        return false;
      }
      // number of dimensions should be already known
      if (!populate_array_check_dimension(ctx, ndim)) {
        return false;
      }
    }
    tok = JsonbIteratorNext(it, val, true);
  }
  // free iterator, iterating until WJB_DONE
  tok = JsonbIteratorNext(it, val, true);
  return true;
}

/**
 * Recursively populate an array from json/jsonb
 *
 * *isnull is set to true if an error is reported during parsing.
 */
export function populate_array(aio: ArrayIOData, colname: Ptr, mcxt: MemoryContextData, jsv: JsValue, isnull: Arr<boolean>, escontext: Node): Datum {
  let result: Datum = 0;
  let lbs: Arr<number> = null;
  let i: number = 0;
  const ctx = new PopulateArrayContext();
  ctx.aio = aio;
  ctx.mcxt = mcxt;
  ctx.acxt = CurrentMemoryContext;
  ctx.astate = initArrayResult(aio.element_type, ctx.acxt, true);
  ctx.colname = colname;
  ctx.ndims = 0; // unknown yet
  ctx.dims = null;
  ctx.sizes = null;
  ctx.escontext = escontext;
  if (jsv.is_json) {
    // Return null if an error was found.
    if (!populate_array_json(ctx, jsv.val.json.str, (jsv.val.json.len >= 0 ? jsv.val.json.len : strlen(jsv.val.json.str)) | 0)) {
      isnull[0] = true;
      return 0;
    }
  } else {
    // Return null if an error was found.
    if (!populate_array_dim_jsonb(ctx, jsv.val.jsonb, 1)) {
      isnull[0] = true;
      return 0;
    }
    ctx.dims[0] = ctx.sizes[0];
  }
  lbs = numbers(Int32Array, ctx.ndims);
  for (i = 0; i < ctx.ndims; i++) {
    lbs[i] = 1;
  }
  result = makeMdArrayResult(ctx.astate, ctx.ndims, ctx.dims, lbs, ctx.acxt, true);
  pfree(typed(ctx.dims, "i32"));
  pfree(typed(ctx.sizes, "i32"));
  pfree(typed(lbs, "i32"));
  isnull[0] = false;
  return result;
}

/**
 * Returns false if an error occurs, provided escontext points to an
 * ErrorSaveContext.
 */
export function JsValueToJsObject(jsv: JsValue, jso: JsObject, escontext: Node): boolean {
  jso.is_json = jsv.is_json;
  if (jsv.is_json) {
    // convert plain-text json into a hash table
    jso.val.json_hash = get_json_object_as_hash(jsv.val.json.str, (jsv.val.json.len >= 0 ? jsv.val.json.len : strlen(jsv.val.json.str)) | 0, $("populate_composite"), escontext);
  } else {
    const jbv: JsonbValue = jsv.val.jsonb;
    if (jbv.type === jbvBinary && (jbv.val.binary.data.header & 0x20000000) !== 0) {
      jso.val.jsonb_cont = jbv.val.binary.data;
    } else {
      let is_scalar: boolean = false;
      is_scalar = jbv.type >= jbvNull && jbv.type <= jbvBool || jbv.type === jbvDatetime || jbv.type === jbvBinary && (jbv.val.binary.data.header & 0x10000000) !== 0;
      errsave(escontext, $c, 3012, 'JsValueToJsObject')?.(errcode(50856066), is_scalar ? errmsg("cannot call %s on a scalar", "populate_composite") : errmsg("cannot call %s on an array", "populate_composite"));
    }
  }
  return !(escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred);
}

/** acquire or update cached tuple descriptor for a composite type */
export function update_cached_tupdesc(io: CompositeIOData, mcxt: MemoryContextData): void {
  if (io.tupdesc === null || io.tupdesc.tdtypeid !== io.base_typid || io.tupdesc.tdtypmod !== io.base_typmod) {
    const tupdesc: TupleDescData = lookup_rowtype_tupdesc(io.base_typid, io.base_typmod);
    let oldcxt: MemoryContextData = null;
    if (io.tupdesc) {
      FreeTupleDesc(io.tupdesc);
    }
    // copy tuple desc without constraints into cache memory context
    oldcxt = MemoryContextSwitchTo(mcxt);
    io.tupdesc = CreateTupleDescCopy(tupdesc);
    MemoryContextSwitchTo(oldcxt);
    if (tupdesc.tdrefcount >= 0) {
      DecrTupleDescRefCount(tupdesc);
    }
  }
}

/**
 * Recursively populate a composite (row type) value from json/jsonb
 *
 * Returns null if an error occurs in a subroutine, provided escontext points
 * to an ErrorSaveContext.
 */
export function populate_composite(io: CompositeIOData, typid: Oid, colname: Ptr, mcxt: MemoryContextData, defaultval: HeapTupleHeaderData, jsv: JsValue, isnull: Arr<boolean>, escontext: Node): Datum {
  let result: Datum = 0;
  // acquire/update cached tuple descriptor
  update_cached_tupdesc(io, mcxt);
  if (isnull[0]) {
    result = 0;
  } else {
    let tuple: HeapTupleHeaderData = null;
    const jso = new JsObject();
    // prepare input value
    if (!JsValueToJsObject(jsv, jso, escontext)) {
      isnull[0] = true;
      return 0;
    }
    // populate resulting record tuple
    tuple = populate_record(io.tupdesc, io.record_io$, defaultval, mcxt, jso, escontext);
    if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
      isnull[0] = true;
      return 0;
    }
    result = HeapTupleHeaderGetDatum(tuple);
    if (jso.is_json) {
      hash_destroy(jso.val.json_hash);
    }
  }
  // If it's domain over composite, check domain constraints.  (This should
  // probably get refactored so that we can see the TYPECAT value, but for
  // now, we can tell by comparing typid to base_typid.)
  if (typid !== io.base_typid && typid !== RECORDOID) {
    if (!domain_check_safe(result, isnull[0], typid, io.domain_info$, mcxt, escontext)) {
      isnull[0] = true;
      return 0;
    }
  }
  return result;
}

/**
 * Populate non-null scalar value from json/jsonb value.
 *
 * Returns null if an error occurs during the call to type input function,
 * provided escontext is valid.
 */
export function populate_scalar(io: ScalarIOData, typid: Oid, typmod: number, jsv: JsValue, isnull: Arr<boolean>, escontext: Node, omit_quotes: boolean): Datum {
  const res: Datum[] = [0];
  let str: Ptr = null;
  let json: Ptr = null;
  if (jsv.is_json) {
    const len: number = jsv.val.json.len;
    json = jsv.val.json.str;
    // If converting to json/jsonb, make string into valid JSON literal
    if ((typid === JSONOID || typid === JSONBOID) && jsv.val.json.type === JSON_TOKEN_STRING) {
      const buf = new StringInfoData();
      initStringInfo(buf);
      if (len >= 0) {
        escape_json_with_len(buf, json, len);
      } else {
        escape_json(buf, json);
      }
      str = buf.data;
    } else if (len >= 0) {
      // create a NUL-terminated version
      str = palloc(len + 1);
      memcpy(str, json, len);
      str.$m.i8[str.$o + len] = 0 /* \x0 */;
    } else {
      // string is already NUL-terminated
      str = json;
    }
  } else {
    const jbv: JsonbValue = jsv.val.jsonb;
    if (jbv.type === jbvString && omit_quotes) {
      str = pnstrdup(jbv.val.string.val, jbv.val.string.len);
    } else if (typid === JSONBOID) {
      const jsonb: Jsonb = JsonbValueToJsonb(jbv); // directly use jsonb
      return JsonbPGetDatum(jsonb);
    // convert jsonb to string for typio call
    } else if (typid === JSONOID && jbv.type !== jbvBinary) {
      // Convert scalar jsonb (non-scalars are passed here as jbvBinary)
      // to json string, preserving quotes around top-level strings.
      const jsonb: Jsonb = JsonbValueToJsonb(jbv);
      str = JsonbToCString(null, jsonb.root, VARSIZE(jsonb) | 0);
    } else if (jbv.type === jbvString) {
      // quotes are stripped
      str = pnstrdup(jbv.val.string.val, jbv.val.string.len);
    } else if (jbv.type === jbvBool) {
      str = pstrdup(jbv.val.boolean ? $("true") : $("false"));
    } else if (jbv.type === jbvNumeric) {
      str = DatumGetCString(DirectFunctionCall1Coll(numeric_out, 0, jbv.val.numeric ?? 0));
    } else if (jbv.type === jbvBinary) {
      str = JsonbToCString(null, jbv.val.binary.data, jbv.val.binary.len);
    } else {
      throw elog(21, $c, 3197, 'populate_scalar')("unrecognized jsonb type: %d", jbv.type | 0);
    }
  }
  if (!InputFunctionCallSafe(io.typiofunc, str, io.typioparam, typmod, escontext, res)) {
    res[0] = 0;
    isnull[0] = true;
  }
  // free temporary buffer
  if (!samePtr(str, json)) {
    pfree(str);
  }
  return res[0];
}

export function populate_domain(io: DomainIOData, typid: Oid, colname: Ptr, mcxt: MemoryContextData, jsv: JsValue, isnull: Arr<boolean>, escontext: Node, omit_quotes: boolean): Datum {
  let res: Datum = 0;
  if (isnull[0]) {
    res = 0;
  } else {
    res = populate_record_field(io.base_io, io.base_typid, io.base_typmod, colname, mcxt, 0, jsv, isnull, escontext, omit_quotes);
    // If converting to the base type failed softly, the caller is going
    // to discard the result, so don't check the domain's constraints on
    // it; doing so might throw a hard error or overwrite the saved error.
    if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
      isnull[0] = true;
      return 0;
    }
  }
  if (!domain_check_safe(res, isnull[0], typid, io.domain_info$, mcxt, escontext)) {
    isnull[0] = true;
    return 0;
  }
  return res;
}

/** prepare column metadata cache for the given type */
export function prepare_column_cache(column: ColumnIOData, typid: Oid, typmod: number, mcxt: MemoryContextData, need_scalar: boolean): void {
  let tup: HeapTupleData = null;
  let type: FormData_pg_type = null;
  column.typid = typid;
  column.typmod = typmod;
  tup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (tup === null) {
    throw elog(21, $c, 3274, 'prepare_column_cache')("cache lookup failed for type %u", typid);
  }
  type = FormData_pg_type.of(GETSTRUCT(tup));
  if (type.typtype === TYPTYPE_DOMAIN) {
    // We can move directly to the bottom base type; domain_check() will
    // take care of checking all constraints for a stack of domains.
    let base_typid: Oid = 0;
    const base_typmod = [typmod];
    base_typid = getBaseTypeAndTypmod(typid, base_typmod);
    if (get_typtype(base_typid) === TYPTYPE_COMPOSITE) {
      // domain over composite has its own code path
      column.typcat = TYPECAT_COMPOSITE_DOMAIN;
      column.io.composite.record_io = null;
      column.io.composite.tupdesc = null;
      column.io.composite.base_typid = base_typid;
      column.io.composite.base_typmod = base_typmod[0];
      column.io.composite.domain_info = null;
    } else {
      // domain over anything else
      column.typcat = TYPECAT_DOMAIN;
      column.io.domain.base_typid = base_typid;
      column.io.domain.base_typmod = base_typmod[0];
      column.io.domain.base_io = new ColumnIOData();
      column.io.domain.domain_info = null;
    }
  } else if (type.typtype === TYPTYPE_COMPOSITE || typid === RECORDOID) {
    column.typcat = TYPECAT_COMPOSITE;
    column.io.composite.record_io = null;
    column.io.composite.tupdesc = null;
    column.io.composite.base_typid = typid;
    column.io.composite.base_typmod = typmod;
    column.io.composite.domain_info = null;
  } else if (type.typelem !== 0 && type.typsubscript === 6179) {
    column.typcat = TYPECAT_ARRAY;
    column.io.array.element_info = new ColumnIOData();
    column.io.array.element_type = type.typelem;
    // array element typemod stored in attribute's typmod
    column.io.array.element_typmod = typmod;
  } else {
    column.typcat = TYPECAT_SCALAR;
    need_scalar = true;
  }
  // caller can force us to look up scalar_io info even for non-scalars
  if (need_scalar) {
    const typioproc = [0];
    getTypeInputInfo(typid, typioproc, column.scalar_io.typioparam$);
    fmgr_info_cxt(typioproc[0], column.scalar_io.typiofunc, mcxt);
  }
  ReleaseSysCache(tup);
}

/**
 * Populate and return the value of specified type from a given json/jsonb
 * value 'json_val'.  'cache' is caller-specified pointer to save the
 * ColumnIOData that will be initialized on the 1st call and then reused
 * during any subsequent calls.  'mcxt' gives the memory context to allocate
 * the ColumnIOData and any other subsidiary memory in.  'escontext',
 * if not NULL, tells that any errors that occur should be handled softly.
 */
export function json_populate_type(json_val: Datum, json_type: Oid, typid: Oid, typmod: number, cache: Arr<any>, mcxt: MemoryContextData, isnull: Arr<boolean>, omit_quotes: boolean, escontext: Node): Datum {
  const jsv = new JsValue();
  jsv.is_json = json_type === JSONOID;
  if (isnull[0]) {
    if (jsv.is_json) {
      jsv.val.json.str = null;
    } else {
      jsv.val.jsonb = null;
    }
  } else {
    if (jsv.is_json) {
      const json: Ptr = pg_detoast_datum_packed(DatumGetPointer(json_val));
      jsv.val.json.str = VARDATA_ANY(json);
      jsv.val.json.len = VARSIZE_ANY_EXHDR(json) | 0;
      jsv.val.json.type = JSON_TOKEN_INVALID;
      // not used in
      // populate_composite()
    } else {
      const jsonb: Jsonb = DatumGetJsonbP(json_val);
      const jbv = new JsonbValue();
      jsv.val.jsonb = jbv;
      if (omit_quotes) {
        const str: Ptr = JsonbUnquote(DatumGetJsonbP(json_val));
        // fill the quote-stripped string
        jbv.type = jbvString;
        jbv.val.string.len = strlen(str) | 0;
        jbv.val.string.val = str;
      } else {
        // fill binary jsonb value pointing to jb
        jbv.type = jbvBinary;
        jbv.val.binary.data = jsonb.root;
        jbv.val.binary.len = VARSIZE(jsonb) - VARHDRSZ | 0;
      }
    }
  }
  if (cache[0] === null) {
    cache[0] = new ColumnIOData();
  }
  return populate_record_field(cache[0], typid, typmod, null, mcxt, 0, jsv, isnull, escontext, omit_quotes);
}

/** recursively populate a record field or an array element from a json/jsonb value */
export function populate_record_field(col: ColumnIOData, typid: Oid, typmod: number, colname: Ptr, mcxt: MemoryContextData, defaultval: Datum, jsv: JsValue, isnull: Arr<boolean>, escontext: Node, omit_scalar_quotes: boolean): Datum {
  let typcat: number = 0;
  check_stack_depth();
  // Prepare column metadata cache for the given type.  Force lookup of the
  // scalar_io data so that the json string hack below will work.
  if (col.typid !== typid || col.typmod !== typmod) {
    prepare_column_cache(col, typid, typmod, mcxt, true);
  }
  isnull[0] = jsv.is_json ? jsv.val.json.str === null || jsv.val.json.type === JSON_TOKEN_NULL : jsv.val.jsonb === null || jsv.val.jsonb.type === jbvNull;
  typcat = col.typcat;
  // try to convert json string to a non-scalar type through input function
  if ((jsv.is_json ? jsv.val.json.type === JSON_TOKEN_STRING : jsv.val.jsonb !== null && jsv.val.jsonb.type === jbvString) && (typcat === TYPECAT_ARRAY || typcat === TYPECAT_COMPOSITE || typcat === TYPECAT_COMPOSITE_DOMAIN)) {
    typcat = TYPECAT_SCALAR;
  }
  // we must perform domain checks for NULLs, otherwise exit immediately
  if (isnull[0] && typcat !== TYPECAT_DOMAIN && typcat !== TYPECAT_COMPOSITE_DOMAIN) {
    return 0;
  }
  switch (typcat) {
    case TYPECAT_SCALAR:
      return populate_scalar(col.scalar_io, typid, typmod, jsv, isnull, escontext, omit_scalar_quotes);
    case TYPECAT_ARRAY:
      return populate_array(col.io.array, colname, mcxt, jsv, isnull, escontext);
    case TYPECAT_COMPOSITE:
    case TYPECAT_COMPOSITE_DOMAIN:
      return populate_composite(col.io.composite, typid, colname, mcxt, DatumGetPointer(defaultval) ? DatumGetHeapTupleHeader(defaultval) : null, jsv, isnull, escontext);
    case TYPECAT_DOMAIN:
      return populate_domain(col.io.domain, typid, colname, mcxt, jsv, isnull, escontext, omit_scalar_quotes);
    default:
      throw elog(21, $c, 3479, 'populate_record_field')("unrecognized type category '%c'", typcat);
      return 0;
  }
}

export function allocate_record_info(mcxt: MemoryContextData, ncolumns: number): RecordIOData {
  const data: RecordIOData = allocOf(RecordIOData, 16 /* columns */ + ncolumns * ColumnIOData.$size);
  data.record_type = InvalidOid;
  data.record_typmod = 0;
  data.ncolumns = ncolumns;
  fillAs(firstOf(data.columns), "obj", 0, ColumnIOData.$size * ncolumns);
  return data;
}

export function JsObjectGetField(obj: JsObject, field: Ptr, jsv: JsValue): boolean {
  jsv.is_json = obj.is_json;
  if (jsv.is_json) {
    const hashentry: JsonHashEntry = hash_search(obj.val.json_hash, field, HASH_FIND, null);
    jsv.val.json.type = hashentry ? hashentry.type : JSON_TOKEN_NULL;
    jsv.val.json.str = jsv.val.json.type === JSON_TOKEN_NULL ? null : hashentry.val;
    jsv.val.json.len = jsv.val.json.str ? -1 : 0; // null-terminated
    return hashentry !== null;
  } else {
    jsv.val.jsonb = obj.val.jsonb_cont === null ? null : getKeyJsonValueFromContainer(obj.val.jsonb_cont, field, strlen(field) | 0, null);
    return jsv.val.jsonb !== null;
  }
}

/** populate a record tuple from json/jsonb value */
export function populate_record(tupdesc: TupleDescData, record_p: Arr<RecordIOData>, defaultval: HeapTupleHeaderData, mcxt: MemoryContextData, obj: JsObject, escontext: Node): HeapTupleHeaderData {
  let record: RecordIOData = record_p[0];
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  let res: HeapTupleData = null;
  const ncolumns: number = tupdesc.natts;
  let i: number = 0;
  // if the input json is empty, we can only skip the rest if we were passed
  // in a non-null record, since otherwise there may be issues with domain
  // nulls.
  if (defaultval !== null && (obj.is_json ? hash_get_num_entries(obj.val.json_hash) === 0n : obj.val.jsonb_cont === null || (obj.val.jsonb_cont.header & 0xfffffff) === 0)) {
    // XXX: There's currently no guarantee that the default tuple matches
    // the tupledesc without this check. But this should probably have
    // been enforced much earlier.
    if (HeapTupleHeaderIsVersionedDatum(defaultval)) {
      heap_datum_check(defaultval, tupdesc);
    }
    return defaultval;
  }
  // (re)allocate metadata cache
  if (record === null || record.ncolumns !== ncolumns) {
    record_p[0] = record = allocate_record_info(mcxt, ncolumns);
  }
  // invalidate metadata cache if the record type has changed
  if (record.record_type !== tupdesc.tdtypeid || record.record_typmod !== tupdesc.tdtypmod) {
    fillAs(record, "obj", 0, 16 /* columns */ + ncolumns * ColumnIOData.$size);
    record.record_type = tupdesc.tdtypeid;
    record.record_typmod = tupdesc.tdtypmod;
    record.ncolumns = ncolumns;
  }
  values = newArray<Datum>(ncolumns, 0);
  nulls = newArray(ncolumns, false);
  if (defaultval) {
    const tuple = new HeapTupleData();
    // Build a temporary HeapTuple control structure
    tuple.t_len = HeapTupleHeaderGetDatumLength(defaultval);
    ItemPointerSetInvalid(tuple.t_self);
    tuple.t_tableOid = InvalidOid;
    tuple.t_data = defaultval;
    // Break down the tuple into fields
    heap_deform_tuple(tuple, tupdesc, values, nulls);
  } else {
    for (i = 0; i < ncolumns; ++i) {
      values[i] = 0;
      nulls[i] = true;
    }
  }
  for (i = 0; i < ncolumns; ++i) {
    const att: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    const colname: Ptr = att.attname.data;
    let found: boolean = false;
    // Ignore dropped columns in datatype
    if (att.attisdropped) {
      nulls[i] = true;
      continue;
    }
    const field = new JsValue();
    found = JsObjectGetField(obj, colname, field);
    // we can't just skip here if the key wasn't found since we might have
    // a domain to deal with. If we were passed in a non-null record
    // datum, we assume that the existing values are valid (if they're
    // not, then it's not our fault), but if we were passed in a null,
    // then every field which we don't populate needs to be run through
    // the input function just in case it's a domain type.
    if (defaultval !== null && !found) {
      continue;
    }
    values[i] = populate_record_field(record.columns[i], att.atttypid, att.atttypmod, colname, mcxt, nulls[i] ? 0 : values[i], field, subArr(nulls, i), escontext, false);
    // Once a column has failed softly, the caller is going to discard the
    // whole tuple, so don't populate the remaining columns; doing so
    // might throw a hard error or overwrite the saved error.
    if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
      break;
    }
  }
  res = heap_form_tuple(tupdesc, values, nulls);
  pfree(values);
  pfree(typed(nulls, "bool"));
  return res.t_data;
}

/**
 * Setup for json{b}_populate_record{set}: result type will be same as first
 * argument's type --- unless first argument is "null::record", which we can't
 * extract type info from; we handle that later.
 */
export function get_record_type_from_argument(fcinfo: FunctionCallInfoBaseData, funcname: Ptr, cache: PopulateRecordCache): void {
  cache.argtype = get_fn_expr_argtype(fcinfo.flinfo, 0);
  prepare_column_cache(cache.c, cache.argtype, -1, cache.fn_mcxt, false);
  if (cache.c.typcat !== TYPECAT_COMPOSITE && cache.c.typcat !== TYPECAT_COMPOSITE_DOMAIN) {
    throw ereport(21, $c, 3673, 'get_record_type_from_argument')(errcode(67141764), errmsg("first argument of %s must be a row type", funcname));
  }
  // translator: %s is a function name, eg json_to_record
}

/**
 * Setup for json{b}_to_record{set}: result type is specified by calling
 * query.  We'll also use this code for json{b}_populate_record{set},
 * if we discover that the first argument is a null of type RECORD.
 *
 * Here it is syntactically impossible to specify the target type
 * as domain-over-composite.
 */
export function get_record_type_from_query(fcinfo: FunctionCallInfoBaseData, funcname: Ptr, cache: PopulateRecordCache): void {
  const tupdesc = [null] as Arr<TupleDescData>;
  let old_cxt: MemoryContextData = null;
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw ereport(21, $c, 3697, 'get_record_type_from_query')(errcode(1088), errmsg("could not determine row type for result of %s", funcname), errhint("Provide a non-null record argument, or call the function in the FROM clause using a column definition list."));
  }
  // translator: %s is a function name, eg json_to_record
  cache.argtype = tupdesc[0].tdtypeid;
  // If we go through this more than once, avoid memory leak
  if (cache.c.io.composite.tupdesc) {
    FreeTupleDesc(cache.c.io.composite.tupdesc);
  }
  // Save identified tupdesc
  old_cxt = MemoryContextSwitchTo(cache.fn_mcxt);
  cache.c.io.composite.tupdesc = CreateTupleDescCopy(tupdesc[0]);
  cache.c.io.composite.base_typid = tupdesc[0].tdtypeid;
  cache.c.io.composite.base_typmod = tupdesc[0].tdtypmod;
  MemoryContextSwitchTo(old_cxt);
}

/**
 * common worker for json{b}_populate_record() and json{b}_to_record()
 * is_json and have_record_arg identify the specific function
 */
export function populate_record_worker(fcinfo: FunctionCallInfoBaseData, funcname: Ptr, is_json: boolean, have_record_arg: boolean, escontext: Node): Datum {
  const json_arg_num: number = have_record_arg ? 1 : 0;
  let rec: HeapTupleHeaderData = null;
  let rettuple: Datum = 0;
  const isnull = [false];
  const fnmcxt: MemoryContextData = fcinfo.flinfo.fn_mcxt;
  let cache: PopulateRecordCache = fcinfo.flinfo.fn_extra;
  // If first time through, identify input/result record type.  Note that
  // this stanza looks only at fcinfo context, which can't change during the
  // query; so we may not be able to fully resolve a RECORD input type yet.
  if (cache === null) {
    fcinfo.flinfo.fn_extra = cache = new PopulateRecordCache();
    cache.fn_mcxt = fnmcxt;
    if (have_record_arg) {
      get_record_type_from_argument(fcinfo, funcname, cache);
    } else {
      get_record_type_from_query(fcinfo, funcname, cache);
    }
  }
  // Collect record arg if we have one
  if (!have_record_arg) {
    rec = null; // it's json{b}_to_record()
  } else if (!fcinfo.args[0].isnull) {
    rec = DatumGetHeapTupleHeader(fcinfo.args[0].value);
    // When declared arg type is RECORD, identify actual record type from
    // the tuple itself.
    if (cache.argtype === RECORDOID) {
      cache.c.io.composite.base_typid = HeapTupleHeaderGetTypeId(rec);
      cache.c.io.composite.base_typmod = HeapTupleHeaderGetTypMod(rec);
    }
  } else {
    rec = null;
    // When declared arg type is RECORD, identify actual record type from
    // calling query, or fail if we can't.
    if (cache.argtype === RECORDOID) {
      get_record_type_from_query(fcinfo, funcname, cache);
      // This can't change argtype, which is important for next time
    }
  }
  // If no JSON argument, just return the record (if any) unchanged
  if (fcinfo.args[json_arg_num].isnull) {
    if (rec) {
      return rec ?? 0;
    } else {
      fcinfo.isnull = true;
      return 0;
    }
  }
  const jsv = new JsValue();
  jsv.is_json = is_json;
  if (is_json) {
    const json: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[json_arg_num].value));
    jsv.val.json.str = VARDATA_ANY(json);
    jsv.val.json.len = VARSIZE_ANY_EXHDR(json) | 0;
    jsv.val.json.type = JSON_TOKEN_INVALID;
    // not used in
    // populate_composite()
  } else {
    const jb: Jsonb = DatumGetJsonbP(fcinfo.args[json_arg_num].value);
    const jbv = new JsonbValue();
    jsv.val.jsonb = jbv;
    // fill binary jsonb value pointing to jb
    jbv.type = jbvBinary;
    jbv.val.binary.data = jb.root;
    jbv.val.binary.len = VARSIZE(jb) - VARHDRSZ | 0;
  }
  isnull[0] = false;
  rettuple = populate_composite(cache.c.io.composite, cache.argtype, null, fnmcxt, rec, jsv, isnull, escontext);
  return rettuple;
}

/**
 * get_json_object_as_hash
 *
 * Decomposes a json object into a hash table.
 *
 * Returns the hash table if the json is parsed successfully, NULL otherwise.
 */
export function get_json_object_as_hash(json: Ptr, len: number, funcname: Ptr, escontext: Node): HTAB {
  let tab: HTAB = null;
  let state_: JHashState = null;
  let sem: JsonSemAction = null;
  const ctl = new HASHCTL();
  ctl.keysize = NAMEDATALEN;
  ctl.entrysize = JsonHashEntry.$size, ctl.$entry = JsonHashEntry;
  ctl.hcxt = CurrentMemoryContext;
  tab = hash_create($("json object hashtable"), 100n, ctl, HASH_ELEM | HASH_STRINGS | HASH_CONTEXT);
  state_ = new JHashState();
  sem = new JsonSemAction();
  state_.function_name = funcname;
  state_.hash = tab;
  state_.lex = makeJsonLexContextCstringLen(null, json, len, GetDatabaseEncoding(), true);
  sem.semstate = state_;
  sem.array_start = hash_array_start;
  sem.scalar = hash_scalar;
  sem.object_field_start = hash_object_field_start;
  sem.object_field_end = hash_object_field_end;
  if (!pg_parse_json_or_errsave(state_.lex, sem, escontext)) {
    hash_destroy(state_.hash);
    tab = null;
  }
  freeJsonLexContext(state_.lex);
  return tab;
}

export function hash_object_field_start(state_: any, fname: Ptr, isnull: boolean): JsonParseErrorType {
  const _state: JHashState = state_;
  if (_state.lex.lex_level > 1) {
    return JSON_SUCCESS;
  }
  // remember token type
  _state.saved_token_type = _state.lex.token_type;
  if (_state.lex.token_type === JSON_TOKEN_ARRAY_START || _state.lex.token_type === JSON_TOKEN_OBJECT_START) {
    // remember start position of the whole text of the subobject
    _state.save_json_start = _state.lex.token_start;
  } else {
    // must be a scalar
    _state.save_json_start = null;
  }
  return JSON_SUCCESS;
}

export function hash_object_field_end(state_: any, fname: Ptr, isnull: boolean): JsonParseErrorType {
  const _state: JHashState = state_;
  let hashentry: JsonHashEntry = null;
  const found = [false];
  // Ignore nested fields.
  if (_state.lex.lex_level > 1) {
    return JSON_SUCCESS;
  }
  // Ignore field names >= NAMEDATALEN - they can't match a record field.
  // (Note: without this test, the hash code would truncate the string at
  // NAMEDATALEN-1, and could then match against a similarly-truncated
  // record field name.  That would be a reasonable behavior, but this code
  // has previously insisted on exact equality, so we keep this behavior.)
  if (strlen(fname) >= NAMEDATALEN) {
    return JSON_SUCCESS;
  }
  hashentry = hash_search(_state.hash, fname, HASH_ENTER, found);
  // found being true indicates a duplicate. We don't do anything about
  // that, a later field with the same name overrides the earlier field.
  hashentry.type = _state.saved_token_type;
  if (_state.save_json_start !== null) {
    const len: number = _state.lex.prev_token_terminator.$o - _state.save_json_start.$o | 0;
    const val: Ptr = palloc((len + 1) * 1);
    memcpy(val, _state.save_json_start, len);
    val.$m.i8[val.$o + len] = 0 /* \x0 */;
    hashentry.val = val;
  } else {
    // must have had a scalar instead
    hashentry.val = _state.saved_scalar;
  }
  return JSON_SUCCESS;
}

export function hash_array_start(state_: any): JsonParseErrorType {
  const _state: JHashState = state_;
  if (_state.lex.lex_level === 0) {
    throw ereport(21, $c, 3962, 'hash_array_start')(errcode(50856066), errmsg("cannot call %s on an array", _state.function_name));
  }
  return JSON_SUCCESS;
}

export function hash_scalar(state_: any, token: Ptr, tokentype: JsonTokenType): JsonParseErrorType {
  const _state: JHashState = state_;
  if (_state.lex.lex_level === 0) {
    throw ereport(21, $c, 3975, 'hash_scalar')(errcode(50856066), errmsg("cannot call %s on a scalar", _state.function_name));
  }
  if (_state.lex.lex_level === 1) {
    _state.saved_scalar = token;
    // saved_token_type must already be set in hash_object_field_start()
  }
  return JSON_SUCCESS;
}

/**
 * SQL function json_populate_recordset
 *
 * set fields in a set of records from the argument json,
 * which must be an array of objects.
 *
 * similar to json_populate_record, but the tuple-building code
 * is pushed down into the semantic action handlers so it's done
 * per object in the array.
 */
export function jsonb_populate_recordset(fcinfo: FunctionCallInfoBaseData): Datum {
  return populate_recordset_worker(fcinfo, $("jsonb_populate_recordset"), false, true);
}

export function jsonb_to_recordset(fcinfo: FunctionCallInfoBaseData): Datum {
  return populate_recordset_worker(fcinfo, $("jsonb_to_recordset"), false, false);
}

export function json_populate_recordset(fcinfo: FunctionCallInfoBaseData): Datum {
  return populate_recordset_worker(fcinfo, $("json_populate_recordset"), true, true);
}

export function json_to_recordset(fcinfo: FunctionCallInfoBaseData): Datum {
  return populate_recordset_worker(fcinfo, $("json_to_recordset"), true, false);
}

export function populate_recordset_record(state_: PopulateRecordsetState, obj: JsObject): void {
  const cache: PopulateRecordCache = state_.cache;
  let tuphead: HeapTupleHeaderData = null;
  // acquire/update cached tuple descriptor
  update_cached_tupdesc(cache.c.io.composite, cache.fn_mcxt);
  // replace record fields from json
  tuphead = populate_record(cache.c.io.composite.tupdesc, cache.c.io.composite.record_io$, state_.rec, cache.fn_mcxt, obj, null);
  // if it's domain over composite, check domain constraints
  if (cache.c.typcat === TYPECAT_COMPOSITE_DOMAIN) {
    domain_check_safe(HeapTupleHeaderGetDatum(tuphead), false, cache.argtype, cache.c.io.composite.domain_info$, cache.fn_mcxt, null);
  }
  const tuple = new HeapTupleData();
  // ok, save into tuplestore
  tuple.t_len = HeapTupleHeaderGetDatumLength(tuphead);
  ItemPointerSetInvalid(tuple.t_self);
  tuple.t_tableOid = InvalidOid;
  tuple.t_data = tuphead;
  tuplestore_puttuple(state_.tuple_store, tuple);
}

/**
 * common worker for json{b}_populate_recordset() and json{b}_to_recordset()
 * is_json and have_record_arg identify the specific function
 */
export function populate_recordset_worker(fcinfo: FunctionCallInfoBaseData, funcname: Ptr, is_json: boolean, have_record_arg: boolean): Datum {
  const json_arg_num: number = have_record_arg ? 1 : 0;
  let rsi: ReturnSetInfo = null;
  let old_cxt: MemoryContextData = null;
  let rec: HeapTupleHeaderData = null;
  let cache: PopulateRecordCache = fcinfo.flinfo.fn_extra;
  let state_: PopulateRecordsetState = null;
  rsi = fcinfo.resultinfo as any as ReturnSetInfo;
  if (rsi === null || (rsi as any as Node).type !== T_ReturnSetInfo) {
    throw ereport(21, $c, 4081, 'populate_recordset_worker')(errcode(1088), errmsg("set-valued function called in context that cannot accept a set"));
  }
  if ((rsi.allowedModes & SFRM_Materialize) === 0) {
    throw ereport(21, $c, 4086, 'populate_recordset_worker')(errcode(1088), errmsg("materialize mode required, but it is not allowed in this context"));
  }
  rsi.returnMode = SFRM_Materialize;
  // If first time through, identify input/result record type.  Note that
  // this stanza looks only at fcinfo context, which can't change during the
  // query; so we may not be able to fully resolve a RECORD input type yet.
  if (cache === null) {
    fcinfo.flinfo.fn_extra = cache = new PopulateRecordCache();
    cache.fn_mcxt = fcinfo.flinfo.fn_mcxt;
    if (have_record_arg) {
      get_record_type_from_argument(fcinfo, funcname, cache);
    } else {
      get_record_type_from_query(fcinfo, funcname, cache);
    }
  }
  // Collect record arg if we have one
  if (!have_record_arg) {
    rec = null; // it's json{b}_to_recordset()
  } else if (!fcinfo.args[0].isnull) {
    rec = DatumGetHeapTupleHeader(fcinfo.args[0].value);
    // When declared arg type is RECORD, identify actual record type from
    // the tuple itself.
    if (cache.argtype === RECORDOID) {
      cache.c.io.composite.base_typid = HeapTupleHeaderGetTypeId(rec);
      cache.c.io.composite.base_typmod = HeapTupleHeaderGetTypMod(rec);
    }
  } else {
    rec = null;
    // When declared arg type is RECORD, identify actual record type from
    // calling query, or fail if we can't.
    if (cache.argtype === RECORDOID) {
      get_record_type_from_query(fcinfo, funcname, cache);
      // This can't change argtype, which is important for next time
    }
  }
  // if the json is null send back an empty set
  if (fcinfo.args[json_arg_num].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  // Forcibly update the cached tupdesc, to ensure we have the right tupdesc
  // to return even if the JSON contains no rows.
  update_cached_tupdesc(cache.c.io.composite, cache.fn_mcxt);
  state_ = new PopulateRecordsetState();
  // make tuplestore in a sufficiently long-lived memory context
  old_cxt = MemoryContextSwitchTo(rsi.econtext.ecxt_per_query_memory);
  state_.tuple_store = tuplestore_begin_heap((rsi.allowedModes & SFRM_Materialize_Random) !== 0, false, work_mem);
  MemoryContextSwitchTo(old_cxt);
  state_.function_name = funcname;
  state_.cache = cache;
  state_.rec = rec;
  if (is_json) {
    const json: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[json_arg_num].value));
    let sem: JsonSemAction = null;
    sem = new JsonSemAction();
    const lex = new JsonLexContext();
    makeJsonLexContext(lex, json, true);
    sem.semstate = state_;
    sem.array_start = populate_recordset_array_start;
    sem.array_element_start = populate_recordset_array_element_start;
    sem.scalar = populate_recordset_scalar;
    sem.object_field_start = populate_recordset_object_field_start;
    sem.object_field_end = populate_recordset_object_field_end;
    sem.object_start = populate_recordset_object_start;
    sem.object_end = populate_recordset_object_end;
    state_.lex = lex;
    pg_parse_json_or_errsave(lex, sem, null);
    freeJsonLexContext(lex);
    state_.lex = null;
  } else {
    const jb: Jsonb = DatumGetJsonbP(fcinfo.args[json_arg_num].value);
    const it = [null] as Arr<JsonbIterator>;
    let skipNested: boolean = false;
    let r: JsonbIteratorToken = 0;
    if ((jb.root.header & 0x10000000) !== 0 || !((jb.root.header & 0x40000000) !== 0)) {
      throw ereport(21, $c, 4200, 'populate_recordset_worker')(errcode(50856066), errmsg("cannot call %s on a non-array", funcname));
    }
    it[0] = JsonbIteratorInit(jb.root);
    const v = new JsonbValue();
    while ((r = JsonbIteratorNext(it, v, skipNested)) !== WJB_DONE) {
      skipNested = true;
      if (r === WJB_ELEM) {
        if (v.type !== jbvBinary || !((v.val.binary.data.header & 0x20000000) !== 0)) {
          throw ereport(21, $c, 4217, 'populate_recordset_worker')(errcode(50856066), errmsg("argument of %s must be an array of objects", funcname));
        }
        const obj = new JsObject();
        obj.is_json = false;
        obj.val.jsonb_cont = v.val.binary.data;
        populate_recordset_record(state_, obj);
      }
    }
  }
  // Note: we must copy the cached tupdesc because the executor will free
  // the passed-back setDesc, but we want to hang onto the cache in case
  // we're called again in the same query.
  rsi.setResult = state_.tuple_store;
  rsi.setDesc = CreateTupleDescCopy(cache.c.io.composite.tupdesc);
  fcinfo.isnull = true;
  return 0;
}

export function populate_recordset_object_start(state_: any): JsonParseErrorType {
  const _state: PopulateRecordsetState = state_;
  const lex_level: number = _state.lex.lex_level;
  // Reject object at top level: we must have an array at level 0
  if (lex_level === 0) {
    throw ereport(21, $c, 4250, 'populate_recordset_object_start')(errcode(50856066), errmsg("cannot call %s on an object", _state.function_name));
  }
  // Nested objects require no special processing
  if (lex_level > 1) {
    return JSON_SUCCESS;
  }
  const ctl = new HASHCTL();
  // Object at level 1: set up a new hash table for this object
  ctl.keysize = NAMEDATALEN;
  ctl.entrysize = JsonHashEntry.$size, ctl.$entry = JsonHashEntry;
  ctl.hcxt = CurrentMemoryContext;
  _state.json_hash = hash_create($("json object hashtable"), 100n, ctl, HASH_ELEM | HASH_STRINGS | HASH_CONTEXT);
  return JSON_SUCCESS;
}

export function populate_recordset_object_end(state_: any): JsonParseErrorType {
  const _state: PopulateRecordsetState = state_;
  // Nested objects require no special processing
  if (_state.lex.lex_level > 1) {
    return JSON_SUCCESS;
  }
  const obj = new JsObject();
  obj.is_json = true;
  obj.val.json_hash = _state.json_hash;
  // Otherwise, construct and return a tuple based on this level-1 object
  populate_recordset_record(_state, obj);
  // Done with hash for this object
  hash_destroy(_state.json_hash);
  _state.json_hash = null;
  return JSON_SUCCESS;
}

export function populate_recordset_array_element_start(state_: any, isnull: boolean): JsonParseErrorType {
  const _state: PopulateRecordsetState = state_;
  if (_state.lex.lex_level === 1 && _state.lex.token_type !== JSON_TOKEN_OBJECT_START) {
    throw ereport(21, $c, 4301, 'populate_recordset_array_element_start')(errcode(50856066), errmsg("argument of %s must be an array of objects", _state.function_name));
  }
  return JSON_SUCCESS;
}

export function populate_recordset_array_start(state_: any): JsonParseErrorType {
  // nothing to do
  return JSON_SUCCESS;
}

export function populate_recordset_scalar(state_: any, token: Ptr, tokentype: JsonTokenType): JsonParseErrorType {
  const _state: PopulateRecordsetState = state_;
  if (_state.lex.lex_level === 0) {
    throw ereport(21, $c, 4322, 'populate_recordset_scalar')(errcode(50856066), errmsg("cannot call %s on a scalar", _state.function_name));
  }
  if (_state.lex.lex_level === 2) {
    _state.saved_scalar = token;
  }
  return JSON_SUCCESS;
}

export function populate_recordset_object_field_start(state_: any, fname: Ptr, isnull: boolean): JsonParseErrorType {
  const _state: PopulateRecordsetState = state_;
  if (_state.lex.lex_level > 2) {
    return JSON_SUCCESS;
  }
  _state.saved_token_type = _state.lex.token_type;
  if (_state.lex.token_type === JSON_TOKEN_ARRAY_START || _state.lex.token_type === JSON_TOKEN_OBJECT_START) {
    _state.save_json_start = _state.lex.token_start;
  } else {
    _state.save_json_start = null;
  }
  return JSON_SUCCESS;
}

export function populate_recordset_object_field_end(state_: any, fname: Ptr, isnull: boolean): JsonParseErrorType {
  const _state: PopulateRecordsetState = state_;
  let hashentry: JsonHashEntry = null;
  const found = [false];
  // Ignore nested fields.
  if (_state.lex.lex_level > 2) {
    return JSON_SUCCESS;
  }
  // Ignore field names >= NAMEDATALEN - they can't match a record field.
  // (Note: without this test, the hash code would truncate the string at
  // NAMEDATALEN-1, and could then match against a similarly-truncated
  // record field name.  That would be a reasonable behavior, but this code
  // has previously insisted on exact equality, so we keep this behavior.)
  if (strlen(fname) >= NAMEDATALEN) {
    return JSON_SUCCESS;
  }
  hashentry = hash_search(_state.json_hash, fname, HASH_ENTER, found);
  // found being true indicates a duplicate. We don't do anything about
  // that, a later field with the same name overrides the earlier field.
  hashentry.type = _state.saved_token_type;
  if (_state.save_json_start !== null) {
    const len: number = _state.lex.prev_token_terminator.$o - _state.save_json_start.$o | 0;
    const val: Ptr = palloc((len + 1) * 1);
    memcpy(val, _state.save_json_start, len);
    val.$m.i8[val.$o + len] = 0 /* \x0 */;
    hashentry.val = val;
  } else {
    // must have had a scalar instead
    hashentry.val = _state.saved_scalar;
  }
  return JSON_SUCCESS;
}

/**
 * Semantic actions for json_strip_nulls.
 *
 * Simply repeat the input on the output unless we encounter
 * a null object field. State for this is set when the field
 * is started and reset when the scalar action (which must be next)
 * is called.
 */
export function sn_object_start(state_: any): JsonParseErrorType {
  const _state: StripnullState = state_;
  _state.strval.len + 1 >= _state.strval.maxlen ? appendStringInfoChar(_state.strval, 123 /* '{' */) : (_state.strval.data.$put(_state.strval.len, 123 /* '{' */), _state.strval.data.$put(++_state.strval.len, 0 /* \x0 */));
  return JSON_SUCCESS;
}

export function sn_object_end(state_: any): JsonParseErrorType {
  const _state: StripnullState = state_;
  _state.strval.len + 1 >= _state.strval.maxlen ? appendStringInfoChar(_state.strval, 125 /* '}' */) : (_state.strval.data.$put(_state.strval.len, 125 /* '}' */), _state.strval.data.$put(++_state.strval.len, 0 /* \x0 */));
  return JSON_SUCCESS;
}

export function sn_array_start(state_: any): JsonParseErrorType {
  const _state: StripnullState = state_;
  _state.strval.len + 1 >= _state.strval.maxlen ? appendStringInfoChar(_state.strval, 91 /* '[' */) : (_state.strval.data.$put(_state.strval.len, 91 /* '[' */), _state.strval.data.$put(++_state.strval.len, 0 /* \x0 */));
  return JSON_SUCCESS;
}

export function sn_array_end(state_: any): JsonParseErrorType {
  const _state: StripnullState = state_;
  _state.strval.len + 1 >= _state.strval.maxlen ? appendStringInfoChar(_state.strval, 93 /* ']' */) : (_state.strval.data.$put(_state.strval.len, 93 /* ']' */), _state.strval.data.$put(++_state.strval.len, 0 /* \x0 */));
  return JSON_SUCCESS;
}

export function sn_object_field_start(state_: any, fname: Ptr, isnull: boolean): JsonParseErrorType {
  const _state: StripnullState = state_;
  if (isnull) {
    // The next thing must be a scalar or isnull couldn't be true, so
    // there is no danger of this state being carried down into a nested
    // object or array. The flag will be reset in the scalar action.
    _state.skip_next_null = true;
    return JSON_SUCCESS;
  }
  if (_state.strval.data.$i8(_state.strval.len - 1) !== 123 /* '{' */) {
    _state.strval.len + 1 >= _state.strval.maxlen ? appendStringInfoChar(_state.strval, 44 /* ',' */) : (_state.strval.data.$put(_state.strval.len, 44 /* ',' */), _state.strval.data.$put(++_state.strval.len, 0 /* \x0 */));
  }
  // Unfortunately we don't have the quoted and escaped string any more, so
  // we have to re-escape it.
  escape_json(_state.strval, fname);
  _state.strval.len + 1 >= _state.strval.maxlen ? appendStringInfoChar(_state.strval, 58 /* ':' */) : (_state.strval.data.$put(_state.strval.len, 58 /* ':' */), _state.strval.data.$put(++_state.strval.len, 0 /* \x0 */));
  return JSON_SUCCESS;
}

export function sn_array_element_start(state_: any, isnull: boolean): JsonParseErrorType {
  const _state: StripnullState = state_;
  // If strip_in_arrays is enabled and this is a null, mark it for skipping
  if (isnull && _state.strip_in_arrays) {
    _state.skip_next_null = true;
    return JSON_SUCCESS;
  }
  // Only add a comma if this is not the first valid element
  if (_state.strval.len > 0 && _state.strval.data.$i8(_state.strval.len - 1) !== 91 /* '[' */) {
    _state.strval.len + 1 >= _state.strval.maxlen ? appendStringInfoChar(_state.strval, 44 /* ',' */) : (_state.strval.data.$put(_state.strval.len, 44 /* ',' */), _state.strval.data.$put(++_state.strval.len, 0 /* \x0 */));
  }
  return JSON_SUCCESS;
}

export function sn_scalar(state_: any, token: Ptr, tokentype: JsonTokenType): JsonParseErrorType {
  const _state: StripnullState = state_;
  if (_state.skip_next_null) {
    _state.skip_next_null = false;
    return JSON_SUCCESS;
  }
  if (tokentype === JSON_TOKEN_STRING) {
    escape_json(_state.strval, token);
  } else {
    appendStringInfoString(_state.strval, token);
  }
  return JSON_SUCCESS;
}

/** SQL function json_strip_nulls(json) -> json */
export function json_strip_nulls(fcinfo: FunctionCallInfoBaseData): Datum {
  const json: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const strip_in_arrays: boolean = fcinfo.nargs === 2 ? DatumGetBool(fcinfo.args[1].value) : false;
  let state_: StripnullState = null;
  let sem: JsonSemAction = null;
  state_ = new StripnullState();
  sem = new JsonSemAction();
  const strbuf = new StringInfoData();
  initStringInfo(strbuf);
  const lex = new JsonLexContext();
  state_.lex = makeJsonLexContext(lex, json, true);
  state_.strval = strbuf;
  state_.skip_next_null = false;
  state_.strip_in_arrays = strip_in_arrays;
  sem.semstate = state_;
  sem.object_start = sn_object_start;
  sem.object_end = sn_object_end;
  sem.array_start = sn_array_start;
  sem.array_end = sn_array_end;
  sem.scalar = sn_scalar;
  sem.array_element_start = sn_array_element_start;
  sem.object_field_start = sn_object_field_start;
  pg_parse_json_or_errsave(lex, sem, null);
  return cstring_to_text_with_len(state_.strval.data, state_.strval.len) ?? 0;
}

/** SQL function jsonb_strip_nulls(jsonb, bool) -> jsonb */
export function jsonb_strip_nulls(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  let strip_in_arrays: boolean = false;
  const it = [null] as Arr<JsonbIterator>;
  let type: JsonbIteratorToken = 0;
  let last_was_key: boolean = false;
  if (fcinfo.nargs === 2) {
    strip_in_arrays = DatumGetBool(fcinfo.args[1].value);
  }
  if ((jb.root.header & 0x10000000) !== 0) {
    return jb ?? 0;
  }
  it[0] = JsonbIteratorInit(jb.root);
  const v = new JsonbValue();
  let k = new JsonbValue();
  const parseState = new JsonbInState();
  while ((type = JsonbIteratorNext(it, v, false)) !== WJB_DONE) {
    if (type === WJB_KEY) {
      // stash the key until we know if it has a null value
      assignAs(JsonbValue, k, v);
      last_was_key = true;
      continue;
    }
    if (last_was_key) {
      // if the last element was a key this one can't be
      last_was_key = false;
      // skip this field if value is null
      if (type === WJB_VALUE && v.type === jbvNull) {
        continue;
      }
      // otherwise, do a delayed push of the key
      pushJsonbValue(parseState, WJB_KEY, k);
    }
    // if strip_in_arrays is set, also skip null array elements
    if (strip_in_arrays) {
      if (type === WJB_ELEM && v.type === jbvNull) {
        continue;
      }
    }
    if (type === WJB_VALUE || type === WJB_ELEM) {
      pushJsonbValue(parseState, type, v);
    } else {
      pushJsonbValue(parseState, type, null);
    }
  }
  return JsonbValueToJsonb(parseState.result) ?? 0;
}

/**
 * SQL function jsonb_pretty (jsonb)
 *
 * Pretty-printed text for the jsonb
 */
export function jsonb_pretty(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const str = new StringInfoData();
  initStringInfo(str);
  JsonbToCStringIndent(str, jb.root, VARSIZE(jb) | 0);
  return cstring_to_text_with_len(str.data, str.len) ?? 0;
}

/**
 * SQL function jsonb_concat (jsonb, jsonb)
 *
 * function for || operator
 */
export function jsonb_concat(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb1: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const jb2: Jsonb = DatumGetJsonbP(fcinfo.args[1].value);
  const it1 = [null] as Arr<JsonbIterator>;
  const it2 = [null] as Arr<JsonbIterator>;
  // If one of the jsonb is empty, just return the other if it's not scalar
  // and both are of the same kind.  If it's a scalar or they are of
  // different kinds we need to perform the concatenation even if one is
  // empty.
  if ((readU32(VARDATA(jb1)) & 0x20000000) !== 0 === ((readU32(VARDATA(jb2)) & 0x20000000) !== 0)) {
    if ((readU32(VARDATA(jb1)) & 0xfffffff) === 0 && !((readU32(VARDATA(jb2)) & 0x10000000) !== 0)) {
      return jb2 ?? 0;
    } else if ((readU32(VARDATA(jb2)) & 0xfffffff) === 0 && !((readU32(VARDATA(jb1)) & 0x10000000) !== 0)) {
      return jb1 ?? 0;
    }
  }
  it1[0] = JsonbIteratorInit(jb1.root);
  it2[0] = JsonbIteratorInit(jb2.root);
  const state_ = new JsonbInState();
  IteratorConcat(it1, it2, state_);
  return JsonbValueToJsonb(state_.result) ?? 0;
}

/**
 * SQL function jsonb_delete (jsonb, text)
 *
 * return a copy of the jsonb with the indicated item
 * removed.
 */
export function jsonb_delete(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const key: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const keyptr: Ptr = VARDATA_ANY(key);
  const keylen: number = VARSIZE_ANY_EXHDR(key) | 0;
  const it = [null] as Arr<JsonbIterator>;
  let skipNested: boolean = false;
  let r: JsonbIteratorToken = 0;
  if ((readU32(VARDATA(in_)) & 0x10000000) !== 0) {
    throw ereport(21, $c, 4701, 'jsonb_delete')(errcode(50856066), errmsg("cannot delete from scalar"));
  }
  if ((readU32(VARDATA(in_)) & 0xfffffff) === 0) {
    return in_ ?? 0;
  }
  it[0] = JsonbIteratorInit(in_.root);
  const v = new JsonbValue();
  const pstate = new JsonbInState();
  while ((r = JsonbIteratorNext(it, v, skipNested)) !== WJB_DONE) {
    skipNested = true;
    if ((r === WJB_ELEM || r === WJB_KEY) && (v.type === jbvString && keylen === v.val.string.len && memcmp(keyptr, v.val.string.val, keylen) === 0)) {
      // skip corresponding value as well
      if (r === WJB_KEY) {
        JsonbIteratorNext(it, v, true);
      }
      continue;
    }
    pushJsonbValue(pstate, r, r < WJB_BEGIN_ARRAY ? v : null);
  }
  return JsonbValueToJsonb(pstate.result) ?? 0;
}

/**
 * SQL function jsonb_delete (jsonb, variadic text[])
 *
 * return a copy of the jsonb with the indicated items
 * removed.
 */
export function jsonb_delete_array(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const keys: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  const keys_elems = [null] as Arr<Arr<Datum>>;
  const keys_nulls = [null] as Arr<Arr<boolean>>;
  const keys_len = [0];
  const it = [null] as Arr<JsonbIterator>;
  let skipNested: boolean = false;
  let r: JsonbIteratorToken = 0;
  if (keys.ndim > 1) {
    throw ereport(21, $c, 4752, 'jsonb_delete_array')(errcode(352845954), errmsg("wrong number of array subscripts"));
  }
  if ((readU32(VARDATA(in_)) & 0x10000000) !== 0) {
    throw ereport(21, $c, 4757, 'jsonb_delete_array')(errcode(50856066), errmsg("cannot delete from scalar"));
  }
  if ((readU32(VARDATA(in_)) & 0xfffffff) === 0) {
    return in_ ?? 0;
  }
  deconstruct_array_builtin(keys, TEXTOID, keys_elems, keys_nulls, keys_len);
  if (keys_len[0] === 0) {
    return in_ ?? 0;
  }
  it[0] = JsonbIteratorInit(in_.root);
  const v = new JsonbValue();
  const pstate = new JsonbInState();
  while ((r = JsonbIteratorNext(it, v, skipNested)) !== WJB_DONE) {
    skipNested = true;
    if ((r === WJB_ELEM || r === WJB_KEY) && v.type === jbvString) {
      let i: number = 0;
      let found: boolean = false;
      for (i = 0; i < keys_len[0]; i++) {
        let keyptr: Ptr = null;
        let keylen: number = 0;
        if (keys_nulls[0][i]) {
          continue;
        }
        // We rely on the array elements not being toasted
        keyptr = VARDATA_ANY(DatumGetPointer(keys_elems[0][i]));
        keylen = VARSIZE_ANY_EXHDR(DatumGetPointer(keys_elems[0][i])) | 0;
        if (keylen === v.val.string.len && memcmp(keyptr, v.val.string.val, keylen) === 0) {
          found = true;
          break;
        }
      }
      if (found) {
        // skip corresponding value as well
        if (r === WJB_KEY) {
          JsonbIteratorNext(it, v, true);
        }
        continue;
      }
    }
    pushJsonbValue(pstate, r, r < WJB_BEGIN_ARRAY ? v : null);
  }
  return JsonbValueToJsonb(pstate.result) ?? 0;
}

/**
 * SQL function jsonb_delete (jsonb, int)
 *
 * return a copy of the jsonb with the indicated item
 * removed. Negative int means count back from the
 * end of the items.
 */
export function jsonb_delete_idx(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  let idx: number = DatumGetInt32(fcinfo.args[1].value);
  const it = [null] as Arr<JsonbIterator>;
  let i: number = 0;
  let n: number = 0;
  let r: JsonbIteratorToken = 0;
  if ((readU32(VARDATA(in_)) & 0x10000000) !== 0) {
    throw ereport(21, $c, 4834, 'jsonb_delete_idx')(errcode(50856066), errmsg("cannot delete from scalar"));
  }
  if ((readU32(VARDATA(in_)) & 0x20000000) !== 0) {
    throw ereport(21, $c, 4839, 'jsonb_delete_idx')(errcode(50856066), errmsg("cannot delete from object using integer index"));
  }
  if ((readU32(VARDATA(in_)) & 0xfffffff) === 0) {
    return in_ ?? 0;
  }
  it[0] = JsonbIteratorInit(in_.root);
  const v = new JsonbValue();
  r = JsonbIteratorNext(it, v, false);
  n = v.val.array.nElems >>> 0;
  if (idx < 0) {
    if (pg_abs_s32(idx) > n) {
      idx = n | 0;
    } else {
      idx = (n + (idx >>> 0)) >>> 0 | 0;
    }
  }
  if (idx >>> 0 >= n) {
    return in_ ?? 0;
  }
  const pstate = new JsonbInState();
  pushJsonbValue(pstate, r, null);
  while ((r = JsonbIteratorNext(it, v, true)) !== WJB_DONE) {
    if (r === WJB_ELEM) {
      if (i++ === idx >>> 0) {
        continue;
      }
    }
    pushJsonbValue(pstate, r, r < WJB_BEGIN_ARRAY ? v : null);
  }
  return JsonbValueToJsonb(pstate.result) ?? 0;
}

/** SQL function jsonb_set(jsonb, text[], jsonb, boolean) */
export function jsonb_set(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const path: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  const newjsonb: Jsonb = DatumGetJsonbP(fcinfo.args[2].value);
  const create: boolean = DatumGetBool(fcinfo.args[3].value);
  const path_elems = [null] as Arr<Arr<Datum>>;
  const path_nulls = [null] as Arr<Arr<boolean>>;
  const path_len = [0];
  const it = [null] as Arr<JsonbIterator>;
  const newval = new JsonbValue();
  JsonbToJsonbValue(newjsonb, newval);
  if (path.ndim > 1) {
    throw ereport(21, $c, 4899, 'jsonb_set')(errcode(352845954), errmsg("wrong number of array subscripts"));
  }
  if ((readU32(VARDATA(in_)) & 0x10000000) !== 0) {
    throw ereport(21, $c, 4904, 'jsonb_set')(errcode(50856066), errmsg("cannot set path in scalar"));
  }
  if ((readU32(VARDATA(in_)) & 0xfffffff) === 0 && !create) {
    return in_ ?? 0;
  }
  deconstruct_array_builtin(path, TEXTOID, path_elems, path_nulls, path_len);
  if (path_len[0] === 0) {
    return in_ ?? 0;
  }
  it[0] = JsonbIteratorInit(in_.root);
  const st = new JsonbInState();
  setPath(it, path_elems[0], path_nulls[0], path_len[0], st, 0, newval, create ? JB_PATH_CREATE : JB_PATH_REPLACE);
  return JsonbValueToJsonb(st.result) ?? 0;
}

/** SQL function jsonb_set_lax(jsonb, text[], jsonb, boolean, text) */
export function jsonb_set_lax(fcinfo: FunctionCallInfoBaseData): Datum {
  let handle_null: Ptr = null;
  let handle_val: Ptr = null;
  if (fcinfo.args[0].isnull || fcinfo.args[1].isnull || fcinfo.args[3].isnull) {
    fcinfo.isnull = true;
    return 0;
  }
  // could happen if they pass in an explicit NULL
  if (fcinfo.args[4].isnull) {
    throw ereport(21, $c, 4939, 'jsonb_set_lax')(errcode(50856066), errmsg("null_value_treatment must be \"delete_key\", \"return_target\", \"use_json_null\", or \"raise_exception\""));
  }
  // if the new value isn't an SQL NULL just call jsonb_set
  if (!fcinfo.args[2].isnull) {
    return jsonb_set(fcinfo);
  }
  handle_null = pg_detoast_datum(DatumGetPointer(fcinfo.args[4].value));
  handle_val = text_to_cstring(handle_null);
  if (strcmp(handle_val, $("raise_exception")) === 0) {
    throw ereport(21, $c, 4952, 'jsonb_set_lax')(errcode(67108994), errmsg("JSON value must not be null"), errdetail("Exception was raised because null_value_treatment is \"raise_exception\"."), errhint("To avoid, either change the null_value_treatment argument or ensure that an SQL NULL is not passed."));
    return 0; // silence stupider compilers
  } else if (strcmp(handle_val, $("use_json_null")) === 0) {
    let newval: Datum = 0;
    newval = DirectFunctionCall1Coll(jsonb_in, 0, CStringGetDatum($("null")));
    return DirectFunctionCall4Coll(jsonb_set, 0, fcinfo.args[0].value, fcinfo.args[1].value, newval, fcinfo.args[3].value);
  } else if (strcmp(handle_val, $("delete_key")) === 0) {
    return jsonb_delete_path(fcinfo);
  } else if (strcmp(handle_val, $("return_target")) === 0) {
    const in_: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
    return in_ ?? 0;
  } else {
    throw ereport(21, $c, 4983, 'jsonb_set_lax')(errcode(50856066), errmsg("null_value_treatment must be \"delete_key\", \"return_target\", \"use_json_null\", or \"raise_exception\""));
    return 0; // silence stupider compilers
  }
}

/** SQL function jsonb_delete_path(jsonb, text[]) */
export function jsonb_delete_path(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const path: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  const path_elems = [null] as Arr<Arr<Datum>>;
  const path_nulls = [null] as Arr<Arr<boolean>>;
  const path_len = [0];
  const it = [null] as Arr<JsonbIterator>;
  if (path.ndim > 1) {
    throw ereport(21, $c, 5005, 'jsonb_delete_path')(errcode(352845954), errmsg("wrong number of array subscripts"));
  }
  if ((readU32(VARDATA(in_)) & 0x10000000) !== 0) {
    throw ereport(21, $c, 5010, 'jsonb_delete_path')(errcode(50856066), errmsg("cannot delete path in scalar"));
  }
  if ((readU32(VARDATA(in_)) & 0xfffffff) === 0) {
    return in_ ?? 0;
  }
  deconstruct_array_builtin(path, TEXTOID, path_elems, path_nulls, path_len);
  if (path_len[0] === 0) {
    return in_ ?? 0;
  }
  it[0] = JsonbIteratorInit(in_.root);
  const st = new JsonbInState();
  setPath(it, path_elems[0], path_nulls[0], path_len[0], st, 0, null, JB_PATH_DELETE);
  return JsonbValueToJsonb(st.result) ?? 0;
}

/** SQL function jsonb_insert(jsonb, text[], jsonb, boolean) */
export function jsonb_insert(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const path: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  const newjsonb: Jsonb = DatumGetJsonbP(fcinfo.args[2].value);
  const after: boolean = DatumGetBool(fcinfo.args[3].value);
  const path_elems = [null] as Arr<Arr<Datum>>;
  const path_nulls = [null] as Arr<Arr<boolean>>;
  const path_len = [0];
  const it = [null] as Arr<JsonbIterator>;
  const newval = new JsonbValue();
  JsonbToJsonbValue(newjsonb, newval);
  if (path.ndim > 1) {
    throw ereport(21, $c, 5050, 'jsonb_insert')(errcode(352845954), errmsg("wrong number of array subscripts"));
  }
  if ((readU32(VARDATA(in_)) & 0x10000000) !== 0) {
    throw ereport(21, $c, 5055, 'jsonb_insert')(errcode(50856066), errmsg("cannot set path in scalar"));
  }
  deconstruct_array_builtin(path, TEXTOID, path_elems, path_nulls, path_len);
  if (path_len[0] === 0) {
    return in_ ?? 0;
  }
  it[0] = JsonbIteratorInit(in_.root);
  const st = new JsonbInState();
  setPath(it, path_elems[0], path_nulls[0], path_len[0], st, 0, newval, after ? JB_PATH_INSERT_AFTER : JB_PATH_INSERT_BEFORE);
  return JsonbValueToJsonb(st.result) ?? 0;
}

/**
 * Iterate over all jsonb objects and merge them into one.
 * The logic of this function copied from the same hstore function,
 * except the case, when it1 & it2 represents jbvObject.
 * In that case we just append the content of it2 to it1 without any
 * verifications.
 */
export function IteratorConcat(it1: Arr<JsonbIterator>, it2: Arr<JsonbIterator>, state_: JsonbInState): void {
  let r1: JsonbIteratorToken = 0;
  let r2: JsonbIteratorToken = 0;
  let rk1: JsonbIteratorToken = 0;
  let rk2: JsonbIteratorToken = 0;
  const v1 = new JsonbValue();
  rk1 = JsonbIteratorNext(it1, v1, false);
  const v2 = new JsonbValue();
  rk2 = JsonbIteratorNext(it2, v2, false);
  // JsonbIteratorNext reports raw scalars as if they were single-element
  // arrays; hence we only need consider "object" and "array" cases here.
  if (rk1 === WJB_BEGIN_OBJECT && rk2 === WJB_BEGIN_OBJECT) {
    // Both inputs are objects.
    //
    // Append all the tokens from v1 to res, except last WJB_END_OBJECT
    // (because res will not be finished yet).
    pushJsonbValue(state_, rk1, null);
    while ((r1 = JsonbIteratorNext(it1, v1, true)) !== WJB_END_OBJECT) {
      pushJsonbValue(state_, r1, v1);
    }
    // Append all the tokens from v2 to res, including last WJB_END_OBJECT
    // (the concatenation will be completed).  Any duplicate keys will
    // automatically override the value from the first object.
    while ((r2 = JsonbIteratorNext(it2, v2, true)) !== WJB_DONE) {
      pushJsonbValue(state_, r2, r2 !== WJB_END_OBJECT ? v2 : null);
    }
  } else if (rk1 === WJB_BEGIN_ARRAY && rk2 === WJB_BEGIN_ARRAY) {
    // Both inputs are arrays.
    pushJsonbValue(state_, rk1, null);
    while ((r1 = JsonbIteratorNext(it1, v1, true)) !== WJB_END_ARRAY) {
      pushJsonbValue(state_, r1, v1);
    }
    while ((r2 = JsonbIteratorNext(it2, v2, true)) !== WJB_END_ARRAY) {
      pushJsonbValue(state_, WJB_ELEM, v2);
    }
    pushJsonbValue(state_, WJB_END_ARRAY, null); // signal to sort
  } else if (rk1 === WJB_BEGIN_OBJECT) {
    // We have object || array.
    pushJsonbValue(state_, WJB_BEGIN_ARRAY, null);
    pushJsonbValue(state_, WJB_BEGIN_OBJECT, null);
    while ((r1 = JsonbIteratorNext(it1, v1, true)) !== WJB_DONE) {
      pushJsonbValue(state_, r1, r1 !== WJB_END_OBJECT ? v1 : null);
    }
    while ((r2 = JsonbIteratorNext(it2, v2, true)) !== WJB_DONE) {
      pushJsonbValue(state_, r2, r2 !== WJB_END_ARRAY ? v2 : null);
    }
  } else {
    // We have array || object.
    pushJsonbValue(state_, WJB_BEGIN_ARRAY, null);
    while ((r1 = JsonbIteratorNext(it1, v1, true)) !== WJB_END_ARRAY) {
      pushJsonbValue(state_, r1, v1);
    }
    pushJsonbValue(state_, WJB_BEGIN_OBJECT, null);
    while ((r2 = JsonbIteratorNext(it2, v2, true)) !== WJB_DONE) {
      pushJsonbValue(state_, r2, r2 !== WJB_END_OBJECT ? v2 : null);
    }
    pushJsonbValue(state_, WJB_END_ARRAY, null);
  }
}

/**
 * Do most of the heavy work for jsonb_set/jsonb_insert
 *
 * If JB_PATH_DELETE bit is set in op_type, the element is to be removed.
 *
 * If any bit mentioned in JB_PATH_CREATE_OR_INSERT is set in op_type,
 * we create the new value if the key or array index does not exist.
 *
 * Bits JB_PATH_INSERT_BEFORE and JB_PATH_INSERT_AFTER in op_type
 * behave as JB_PATH_CREATE if new value is inserted in JsonbObject.
 *
 * If JB_PATH_FILL_GAPS bit is set, this will change an assignment logic in
 * case if target is an array. The assignment index will not be restricted by
 * number of elements in the array, and if there are any empty slots between
 * last element of the array and a new one they will be filled with nulls. If
 * the index is negative, it still will be considered an index from the end
 * of the array. Of a part of the path is not present and this part is more
 * than just one last element, this flag will instruct to create the whole
 * chain of corresponding objects and insert the value.
 *
 * JB_PATH_CONSISTENT_POSITION for an array indicates that the caller wants to
 * keep values with fixed indices. Indices for existing elements could be
 * changed (shifted forward) in case if the array is prepended with a new value
 * and a negative index out of the range, so this behavior will be prevented
 * and return an error.
 *
 * All path elements before the last must already exist
 * whatever bits in op_type are set, or nothing is done.
 */
export function setPath(it: Arr<JsonbIterator>, path_elems: Arr<Datum>, path_nulls: Arr<boolean>, path_len: number, st: JsonbInState, level: number, newval: JsonbValue, op_type: number): void {
  let r: JsonbIteratorToken = 0;
  check_stack_depth();
  if (path_nulls[level]) {
    throw ereport(21, $c, 5215, 'setPath')(errcode(67108994), errmsg("path element at position %d is null", level + 1));
  }
  const v = new JsonbValue();
  r = JsonbIteratorNext(it, v, false);
  switch (r) {
    case WJB_BEGIN_ARRAY:
      // If instructed complain about attempts to replace within a raw
      // scalar value. This happens even when current level is equal to
      // path_len, because the last path key should also correspond to
      // an object or an array, not raw scalar.
      if ((op_type & JB_PATH_FILL_GAPS) !== 0 && level <= path_len - 1 && v.val.array.rawScalar) {
        throw ereport(21, $c, 5234, 'setPath')(errcode(50856066), errmsg("cannot replace existing key"), errdetail("The path assumes key is a composite object, but it is a scalar value."));
      }
      pushJsonbValue(st, r, null);
      setPathArray(it, path_elems, path_nulls, path_len, st, level, newval, v.val.array.nElems >>> 0, op_type);
      r = JsonbIteratorNext(it, v, false);
      pushJsonbValue(st, r, null);
      break;
    case WJB_BEGIN_OBJECT:
      pushJsonbValue(st, r, null);
      setPathObject(it, path_elems, path_nulls, path_len, st, level, newval, v.val.object.nPairs >>> 0, op_type);
      r = JsonbIteratorNext(it, v, true);
      pushJsonbValue(st, r, null);
      break;
    case WJB_ELEM:
    case WJB_VALUE:
      // If instructed complain about attempts to replace within a
      // scalar value. This happens even when current level is equal to
      // path_len, because the last path key should also correspond to
      // an object or an array, not an element or value.
      if ((op_type & JB_PATH_FILL_GAPS) !== 0 && level <= path_len - 1) {
        throw ereport(21, $c, 5265, 'setPath')(errcode(50856066), errmsg("cannot replace existing key"), errdetail("The path assumes key is a composite object, but it is a scalar value."));
      }
      pushJsonbValue(st, r, v);
      break;
    default:
      throw elog(21, $c, 5274, 'setPath')("unrecognized iterator result: %d", r | 0);
      break;
  }
}

/** Object walker for setPath */
export function setPathObject(it: Arr<JsonbIterator>, path_elems: Arr<Datum>, path_nulls: Arr<boolean>, path_len: number, st: JsonbInState, level: number, newval: JsonbValue, npairs: number, op_type: number): void {
  let pathelem: Ptr = null;
  let i: number = 0;
  let done: boolean = false;
  if (level >= path_len || path_nulls[level]) {
    done = true;
  } else {
    // The path Datum could be toasted, in which case we must detoast it
    pathelem = pg_detoast_datum_packed(DatumGetPointer(path_elems[level]));
  }
  // empty object is a special case for create
  if (npairs === 0 && (op_type & JB_PATH_CREATE_OR_INSERT) !== 0 && level === path_len - 1) {
    const newkey = new JsonbValue();
    newkey.type = jbvString;
    newkey.val.string.val = VARDATA_ANY(pathelem);
    newkey.val.string.len = VARSIZE_ANY_EXHDR(pathelem) | 0;
    pushJsonbValue(st, WJB_KEY, newkey);
    pushJsonbValue(st, WJB_VALUE, newval);
  }
  const k = new JsonbValue();
  const v = new JsonbValue();
  for (i = 0; i >>> 0 < npairs; i++) {
    let r: JsonbIteratorToken = JsonbIteratorNext(it, k, true);
    if (!done && k.val.string.len === VARSIZE_ANY_EXHDR(pathelem) && memcmp(k.val.string.val, VARDATA_ANY(pathelem), k.val.string.len) === 0) {
      done = true;
      if (level === path_len - 1) {
        // called from jsonb_insert(), it forbids redefining an
        // existing value
        if (op_type & (JB_PATH_INSERT_BEFORE | JB_PATH_INSERT_AFTER)) {
          throw ereport(21, $c, 5335, 'setPathObject')(errcode(50856066), errmsg("cannot replace existing key"), errhint("Try using the function jsonb_set to replace key value."));
        }
        r = JsonbIteratorNext(it, v, true); // skip value
        if ((op_type & JB_PATH_DELETE) === 0) {
          pushJsonbValue(st, WJB_KEY, k);
          pushJsonbValue(st, WJB_VALUE, newval);
        }
      } else {
        pushJsonbValue(st, r, k);
        setPath(it, path_elems, path_nulls, path_len, st, level + 1, newval, op_type);
      }
    } else {
      if ((op_type & JB_PATH_CREATE_OR_INSERT) !== 0 && !done && level === path_len - 1 && i >>> 0 === (npairs - 1) >>> 0) {
        const newkey = new JsonbValue();
        newkey.type = jbvString;
        newkey.val.string.val = VARDATA_ANY(pathelem);
        newkey.val.string.len = VARSIZE_ANY_EXHDR(pathelem) | 0;
        pushJsonbValue(st, WJB_KEY, newkey);
        pushJsonbValue(st, WJB_VALUE, newval);
      }
      pushJsonbValue(st, r, k);
      r = JsonbIteratorNext(it, v, false);
      pushJsonbValue(st, r, r < WJB_BEGIN_ARRAY ? v : null);
      if (r === WJB_BEGIN_ARRAY || r === WJB_BEGIN_OBJECT) {
        let walking_level: number = 1;
        while (walking_level !== 0) {
          r = JsonbIteratorNext(it, v, false);
          if (r === WJB_BEGIN_ARRAY || r === WJB_BEGIN_OBJECT) {
            ++walking_level;
          }
          if (r === WJB_END_ARRAY || r === WJB_END_OBJECT) {
            --walking_level;
          }
          pushJsonbValue(st, r, r < WJB_BEGIN_ARRAY ? v : null);
        }
      }
    }
  }
  // --
  // If we got here there are only few possibilities:
  // - no target path was found, and an open object with some keys/values was
  //   pushed into the state
  // - an object is empty, only WJB_BEGIN_OBJECT is pushed
  //
  // In both cases if instructed to create the path when not present,
  // generate the whole chain of empty objects and insert the new value
  // there.
  if (!done && (op_type & JB_PATH_FILL_GAPS) !== 0 && level < path_len - 1) {
    const newkey = new JsonbValue();
    newkey.type = jbvString;
    newkey.val.string.val = VARDATA_ANY(pathelem);
    newkey.val.string.len = VARSIZE_ANY_EXHDR(pathelem) | 0;
    pushJsonbValue(st, WJB_KEY, newkey);
    push_path(st, level, path_elems, path_nulls, path_len, newval);
    // Result is closed with WJB_END_OBJECT outside of this function
  }
}

/** Array walker for setPath */
export function setPathArray(it: Arr<JsonbIterator>, path_elems: Arr<Datum>, path_nulls: Arr<boolean>, path_len: number, st: JsonbInState, level: number, newval: JsonbValue, nelems: number, op_type: number): void {
  let idx: number = 0;
  let i: number = 0;
  let done: boolean = false;
  // pick correct index
  if (level < path_len && !path_nulls[level]) {
    const c: Ptr = text_to_cstring(DatumGetPointer(path_elems[level]));
    const badp = [null] as Arr<Ptr>;
    set_errno(0);
    idx = strtoint(c, badp, 10);
    if (samePtr(badp[0], c) || badp[0].$i8(0) !== 0 /* \x0 */ || errno !== 0) {
      throw ereport(21, $c, 5439, 'setPathArray')(errcode(33685634), errmsg("path element at position %d is not an integer: \"%s\"", level + 1, c));
    }
  } else {
    idx = nelems | 0;
  }
  if (idx < 0) {
    if (pg_abs_s32(idx) > nelems) {
      // If asked to keep elements position consistent, it's not allowed
      // to prepend the array.
      if (op_type & JB_PATH_CONSISTENT_POSITION) {
        throw ereport(21, $c, 5456, 'setPathArray')(errcode(50856066), errmsg("path element at position %d is out of range: %d", level + 1, idx));
      } else {
        idx = PG_INT32_MIN;
      }
    } else {
      idx = (nelems + (idx >>> 0)) >>> 0 | 0;
    }
  }
  // Filling the gaps means there are no limits on the positive index are
  // imposed, we can set any element. Otherwise limit the index by nelems.
  if ((op_type & JB_PATH_FILL_GAPS) === 0) {
    if (idx > 0 && idx >>> 0 > nelems) {
      idx = nelems | 0;
    }
  }
  // if we're creating, and idx == INT_MIN, we prepend the new value to the
  // array also if the array is empty - in which case we don't really care
  // what the idx value is
  if ((idx === INT_MIN || nelems === 0) && level === path_len - 1 && (op_type & JB_PATH_CREATE_OR_INSERT) !== 0) {
    if ((op_type & JB_PATH_FILL_GAPS) !== 0 && nelems === 0 && idx > 0) {
      push_null_elements(st, idx);
    }
    pushJsonbValue(st, WJB_ELEM, newval);
    done = true;
  }
  const v = new JsonbValue();
  // iterate over the array elements
  for (i = 0; i >>> 0 < nelems; i++) {
    let r: JsonbIteratorToken = 0;
    if (i === idx && level < path_len) {
      done = true;
      if (level === path_len - 1) {
        r = JsonbIteratorNext(it, v, true); // skip
        if (op_type & (JB_PATH_INSERT_BEFORE | JB_PATH_CREATE)) {
          pushJsonbValue(st, WJB_ELEM, newval);
        }
        // We should keep current value only in case of
        // JB_PATH_INSERT_BEFORE or JB_PATH_INSERT_AFTER because
        // otherwise it should be deleted or replaced
        if (op_type & (JB_PATH_INSERT_AFTER | JB_PATH_INSERT_BEFORE)) {
          pushJsonbValue(st, r, v);
        }
        if (op_type & (JB_PATH_INSERT_AFTER | JB_PATH_REPLACE)) {
          pushJsonbValue(st, WJB_ELEM, newval);
        }
      } else {
        setPath(it, path_elems, path_nulls, path_len, st, level + 1, newval, op_type);
      }
    } else {
      r = JsonbIteratorNext(it, v, false);
      pushJsonbValue(st, r, r < WJB_BEGIN_ARRAY ? v : null);
      if (r === WJB_BEGIN_ARRAY || r === WJB_BEGIN_OBJECT) {
        let walking_level: number = 1;
        while (walking_level !== 0) {
          r = JsonbIteratorNext(it, v, false);
          if (r === WJB_BEGIN_ARRAY || r === WJB_BEGIN_OBJECT) {
            ++walking_level;
          }
          if (r === WJB_END_ARRAY || r === WJB_END_OBJECT) {
            --walking_level;
          }
          pushJsonbValue(st, r, r < WJB_BEGIN_ARRAY ? v : null);
        }
      }
    }
  }
  if ((op_type & JB_PATH_CREATE_OR_INSERT) !== 0 && !done && level === path_len - 1) {
    // If asked to fill the gaps, idx could be bigger than nelems, so
    // prepend the new element with nulls if that's the case.
    if ((op_type & JB_PATH_FILL_GAPS) !== 0 && idx >>> 0 > nelems) {
      push_null_elements(st, ((idx >>> 0) - nelems) >>> 0 | 0);
    }
    pushJsonbValue(st, WJB_ELEM, newval);
    done = true;
  }
  // --
  // If we got here there are only few possibilities:
  // - no target path was found, and an open array with some keys/values was
  //   pushed into the state
  // - an array is empty, only WJB_BEGIN_ARRAY is pushed
  //
  // In both cases if instructed to create the path when not present,
  // generate the whole chain of empty objects and insert the new value
  // there.
  if (!done && (op_type & JB_PATH_FILL_GAPS) !== 0 && level < path_len - 1) {
    if (idx > 0) {
      push_null_elements(st, ((idx >>> 0) - nelems) >>> 0 | 0);
    }
    push_path(st, level, path_elems, path_nulls, path_len, newval);
    // Result is closed with WJB_END_OBJECT outside of this function
  }
}

/**
 * Parse information about what elements of a jsonb document we want to iterate
 * in functions iterate_json(b)_values. This information is presented in jsonb
 * format, so that it can be easily extended in the future.
 */
export function parse_jsonb_index_flags(jb: Jsonb): number {
  const it = [null] as Arr<JsonbIterator>;
  let type: JsonbIteratorToken = 0;
  let flags: number = 0;
  it[0] = JsonbIteratorInit(jb.root);
  const v = new JsonbValue();
  type = JsonbIteratorNext(it, v, false);
  // We iterate over array (scalar internally is represented as array, so,
  // we will accept it too) to check all its elements.  Flag names are
  // chosen the same as jsonb_typeof uses.
  if (type !== WJB_BEGIN_ARRAY) {
    throw ereport(21, $c, 5608, 'parse_jsonb_index_flags')(errcode(50856066), errmsg("wrong flag type, only arrays and scalars are allowed"));
  }
  while ((type = JsonbIteratorNext(it, v, false)) === WJB_ELEM) {
    if (v.type !== jbvString) {
      throw ereport(21, $c, 5614, 'parse_jsonb_index_flags')(errcode(50856066), errmsg("flag array element is not a string"), errhint("Possible values are: \"string\", \"numeric\", \"boolean\", \"key\", and \"all\"."));
    }
    if (v.val.string.len === 3 && pg_strncasecmp(v.val.string.val, $("all"), 3) === 0) {
      flags = (flags | jtiAll) >>> 0;
    } else if (v.val.string.len === 3 && pg_strncasecmp(v.val.string.val, $("key"), 3) === 0) {
      flags = (flags | jtiKey) >>> 0;
    } else if (v.val.string.len === 6 && pg_strncasecmp(v.val.string.val, $("string"), 6) === 0) {
      flags = (flags | jtiString) >>> 0;
    } else if (v.val.string.len === 7 && pg_strncasecmp(v.val.string.val, $("numeric"), 7) === 0) {
      flags = (flags | jtiNumeric) >>> 0;
    } else if (v.val.string.len === 7 && pg_strncasecmp(v.val.string.val, $("boolean"), 7) === 0) {
      flags = (flags | jtiBool) >>> 0;
    } else {
      throw ereport(21, $c, 5635, 'parse_jsonb_index_flags')(errcode(50856066), errmsg("wrong flag in flag array: \"%s\"", pnstrdup(v.val.string.val, v.val.string.len)), errhint("Possible values are: \"string\", \"numeric\", \"boolean\", \"key\", and \"all\"."));
    }
  }
  // expect end of array now
  if (type !== WJB_END_ARRAY) {
    throw elog(21, $c, 5644, 'parse_jsonb_index_flags')("unexpected end of flag array");
  }
  // get final WJB_DONE and free iterator
  type = JsonbIteratorNext(it, v, false);
  if (type !== WJB_DONE) {
    throw elog(21, $c, 5649, 'parse_jsonb_index_flags')("unexpected end of flag array");
  }
  return flags;
}

/**
 * Iterate over jsonb values or elements, specified by flags, and pass them
 * together with an iteration state to a specified JsonIterateStringValuesAction.
 */
export function iterate_jsonb_values(jb: Jsonb, flags: number, state_: any, action: JsonIterateStringValuesAction): void {
  const it = [null] as Arr<JsonbIterator>;
  let type: JsonbIteratorToken = 0;
  it[0] = JsonbIteratorInit(jb.root);
  const v = new JsonbValue();
  // Just recursively iterating over jsonb and call callback on all
  // corresponding elements
  while ((type = JsonbIteratorNext(it, v, false)) !== WJB_DONE) {
    if (type === WJB_KEY) {
      if (flags & jtiKey) {
        action(state_, v.val.string.val, v.val.string.len);
      }
      continue;
    } else if (!(type === WJB_VALUE || type === WJB_ELEM)) {
      // do not call callback for composite JsonbValue
      continue;
    }
    // JsonbValue is a value of object or element of array
    switch (v.type) {
      case jbvString:
        if (flags & jtiString) {
          action(state_, v.val.string.val, v.val.string.len);
        }
        break;
      case jbvNumeric:
        if (flags & jtiNumeric) {
          let val: Ptr = null;
          val = DatumGetCString(DirectFunctionCall1Coll(numeric_out, 0, NumericGetDatum(v.val.numeric)));
          action(state_, val, strlen(val) | 0);
          pfree(val);
        }
        break;
      case jbvBool:
        if (flags & jtiBool) {
          if (v.val.boolean) {
            action(state_, $("true"), 4);
          } else {
            action(state_, $("false"), 5);
          }
        }
        break;
      default:
        // do not call callback for composite JsonbValue
        break;
    }
  }
}

/**
 * Iterate over json values and elements, specified by flags, and pass them
 * together with an iteration state to a specified JsonIterateStringValuesAction.
 */
export function iterate_json_values(json: Ptr, flags: number, action_state: any, action: JsonIterateStringValuesAction): void {
  const sem: JsonSemAction = new JsonSemAction();
  const state_: IterateJsonStringValuesState = new IterateJsonStringValuesState();
  const lex = new JsonLexContext();
  state_.lex = makeJsonLexContext(lex, json, true);
  state_.action = action;
  state_.action_state = action_state;
  state_.flags = flags;
  sem.semstate = state_;
  sem.scalar = iterate_values_scalar;
  sem.object_field_start = iterate_values_object_field_start;
  pg_parse_json_or_errsave(lex, sem, null);
  freeJsonLexContext(lex);
}

/**
 * An auxiliary function for iterate_json_values to invoke a specified
 * JsonIterateStringValuesAction for specified values.
 */
export function iterate_values_scalar(state_: any, token: Ptr, tokentype: JsonTokenType): JsonParseErrorType {
  const _state: IterateJsonStringValuesState = state_;
  switch (tokentype) {
    case JSON_TOKEN_STRING:
      if (_state.flags & jtiString) {
        _state.action(_state.action_state, token, strlen(token) | 0);
      }
      break;
    case JSON_TOKEN_NUMBER:
      if (_state.flags & jtiNumeric) {
        _state.action(_state.action_state, token, strlen(token) | 0);
      }
      break;
    case JSON_TOKEN_TRUE:
    case JSON_TOKEN_FALSE:
      if (_state.flags & jtiBool) {
        _state.action(_state.action_state, token, strlen(token) | 0);
      }
      break;
    default:
      // do not call callback for any other token
      break;
  }
  return JSON_SUCCESS;
}

export function iterate_values_object_field_start(state_: any, fname: Ptr, isnull: boolean): JsonParseErrorType {
  const _state: IterateJsonStringValuesState = state_;
  if (_state.flags & jtiKey) {
    const val: Ptr = pstrdup(fname);
    _state.action(_state.action_state, val, strlen(val) | 0);
  }
  return JSON_SUCCESS;
}

/**
 * Iterate over a jsonb, and apply a specified JsonTransformStringValuesAction
 * to every string value or element. Any necessary context for a
 * JsonTransformStringValuesAction can be passed in the action_state variable.
 * Function returns a copy of an original jsonb object with transformed values.
 */
export function transform_jsonb_string_values(jsonb: Jsonb, action_state: any, transform_action: JsonTransformStringValuesAction): Jsonb {
  const it = [null] as Arr<JsonbIterator>;
  let type: JsonbIteratorToken = 0;
  let out: Ptr = null;
  let is_scalar: boolean = false;
  it[0] = JsonbIteratorInit(jsonb.root);
  is_scalar = it[0].isScalar;
  const st = new JsonbInState();
  const v = new JsonbValue();
  while ((type = JsonbIteratorNext(it, v, false)) !== WJB_DONE) {
    if ((type === WJB_VALUE || type === WJB_ELEM) && v.type === jbvString) {
      out = transform_action(action_state, v.val.string.val, v.val.string.len);
      // out is probably not toasted, but let's be sure
      out = pg_detoast_datum_packed(out);
      v.val.string.val = VARDATA_ANY(out);
      v.val.string.len = VARSIZE_ANY_EXHDR(out) | 0;
      pushJsonbValue(st, type, type < WJB_BEGIN_ARRAY ? v : null);
    } else {
      pushJsonbValue(st, type, type === WJB_KEY || type === WJB_VALUE || type === WJB_ELEM ? v : null);
    }
  }
  if (st.result.type === jbvArray) {
    st.result.val.array.rawScalar = is_scalar;
  }
  return JsonbValueToJsonb(st.result);
}

/**
 * Iterate over a json, and apply a specified JsonTransformStringValuesAction
 * to every string value or element. Any necessary context for a
 * JsonTransformStringValuesAction can be passed in the action_state variable.
 * Function returns a Text Datum, which is a copy of an original json with
 * transformed values.
 */
export function transform_json_string_values(json: Ptr, action_state: any, transform_action: JsonTransformStringValuesAction): Ptr {
  const sem: JsonSemAction = new JsonSemAction();
  const state_: TransformJsonStringValuesState = new TransformJsonStringValuesState();
  const strbuf = new StringInfoData();
  initStringInfo(strbuf);
  const lex = new JsonLexContext();
  state_.lex = makeJsonLexContext(lex, json, true);
  state_.strval = strbuf;
  state_.action = transform_action;
  state_.action_state = action_state;
  sem.semstate = state_;
  sem.object_start = transform_string_values_object_start;
  sem.object_end = transform_string_values_object_end;
  sem.array_start = transform_string_values_array_start;
  sem.array_end = transform_string_values_array_end;
  sem.scalar = transform_string_values_scalar;
  sem.array_element_start = transform_string_values_array_element_start;
  sem.object_field_start = transform_string_values_object_field_start;
  pg_parse_json_or_errsave(lex, sem, null);
  freeJsonLexContext(lex);
  return cstring_to_text_with_len(state_.strval.data, state_.strval.len);
}

/**
 * Set of auxiliary functions for transform_json_string_values to invoke a
 * specified JsonTransformStringValuesAction for all values and left everything
 * else untouched.
 */
export function transform_string_values_object_start(state_: any): JsonParseErrorType {
  const _state: TransformJsonStringValuesState = state_;
  _state.strval.len + 1 >= _state.strval.maxlen ? appendStringInfoChar(_state.strval, 123 /* '{' */) : (_state.strval.data.$put(_state.strval.len, 123 /* '{' */), _state.strval.data.$put(++_state.strval.len, 0 /* \x0 */));
  return JSON_SUCCESS;
}

export function transform_string_values_object_end(state_: any): JsonParseErrorType {
  const _state: TransformJsonStringValuesState = state_;
  _state.strval.len + 1 >= _state.strval.maxlen ? appendStringInfoChar(_state.strval, 125 /* '}' */) : (_state.strval.data.$put(_state.strval.len, 125 /* '}' */), _state.strval.data.$put(++_state.strval.len, 0 /* \x0 */));
  return JSON_SUCCESS;
}

export function transform_string_values_array_start(state_: any): JsonParseErrorType {
  const _state: TransformJsonStringValuesState = state_;
  _state.strval.len + 1 >= _state.strval.maxlen ? appendStringInfoChar(_state.strval, 91 /* '[' */) : (_state.strval.data.$put(_state.strval.len, 91 /* '[' */), _state.strval.data.$put(++_state.strval.len, 0 /* \x0 */));
  return JSON_SUCCESS;
}

export function transform_string_values_array_end(state_: any): JsonParseErrorType {
  const _state: TransformJsonStringValuesState = state_;
  _state.strval.len + 1 >= _state.strval.maxlen ? appendStringInfoChar(_state.strval, 93 /* ']' */) : (_state.strval.data.$put(_state.strval.len, 93 /* ']' */), _state.strval.data.$put(++_state.strval.len, 0 /* \x0 */));
  return JSON_SUCCESS;
}

export function transform_string_values_object_field_start(state_: any, fname: Ptr, isnull: boolean): JsonParseErrorType {
  const _state: TransformJsonStringValuesState = state_;
  if (_state.strval.data.$i8(_state.strval.len - 1) !== 123 /* '{' */) {
    _state.strval.len + 1 >= _state.strval.maxlen ? appendStringInfoChar(_state.strval, 44 /* ',' */) : (_state.strval.data.$put(_state.strval.len, 44 /* ',' */), _state.strval.data.$put(++_state.strval.len, 0 /* \x0 */));
  }
  // Unfortunately we don't have the quoted and escaped string any more, so
  // we have to re-escape it.
  escape_json(_state.strval, fname);
  _state.strval.len + 1 >= _state.strval.maxlen ? appendStringInfoChar(_state.strval, 58 /* ':' */) : (_state.strval.data.$put(_state.strval.len, 58 /* ':' */), _state.strval.data.$put(++_state.strval.len, 0 /* \x0 */));
  return JSON_SUCCESS;
}

export function transform_string_values_array_element_start(state_: any, isnull: boolean): JsonParseErrorType {
  const _state: TransformJsonStringValuesState = state_;
  if (_state.strval.data.$i8(_state.strval.len - 1) !== 91 /* '[' */) {
    _state.strval.len + 1 >= _state.strval.maxlen ? appendStringInfoChar(_state.strval, 44 /* ',' */) : (_state.strval.data.$put(_state.strval.len, 44 /* ',' */), _state.strval.data.$put(++_state.strval.len, 0 /* \x0 */));
  }
  return JSON_SUCCESS;
}

export function transform_string_values_scalar(state_: any, token: Ptr, tokentype: JsonTokenType): JsonParseErrorType {
  const _state: TransformJsonStringValuesState = state_;
  if (tokentype === JSON_TOKEN_STRING) {
    const out: Ptr = _state.action(_state.action_state, token, strlen(token) | 0);
    escape_json_text(_state.strval, out);
  } else {
    appendStringInfoString(_state.strval, token);
  }
  return JSON_SUCCESS;
}

export function json_get_first_token(json: Ptr, throw_error: boolean): JsonTokenType {
  let result: JsonParseErrorType = 0;
  const lex = new JsonLexContext();
  makeJsonLexContext(lex, json, false);
  // Lex exactly one token from the input and check its type.
  result = json_lex(lex);
  if (result === JSON_SUCCESS) {
    return lex.token_type;
  }
  if (throw_error) {
    json_errsave_error(result, lex, null);
  }
  return JSON_TOKEN_INVALID; // invalid json
}

/**
 * Determine how we want to print values of a given type in datum_to_json(b).
 *
 * Given the datatype OID, return its JsonTypeCategory, as well as the type's
 * output function OID.  If the returned category is JSONTYPE_CAST, we return
 * the OID of the type->JSON cast function instead.
 */
export function json_categorize_type(typoid: Oid, is_jsonb: boolean, tcategory: Arr<JsonTypeCategory>, outfuncoid: Arr<Oid>): void {
  switch (typoid) {
    case TEXTOID:
      outfuncoid[0] = F_TEXTOUT;
      tcategory[0] = JSONTYPE_OTHER;
      return;
    case INT4OID:
      outfuncoid[0] = F_INT4OUT;
      tcategory[0] = JSONTYPE_NUMERIC;
      return;
    case INT8OID:
      outfuncoid[0] = F_INT8OUT;
      tcategory[0] = JSONTYPE_NUMERIC;
      return;
    case FLOAT8OID:
      outfuncoid[0] = F_FLOAT8OUT;
      tcategory[0] = JSONTYPE_NUMERIC;
      return;
    case NUMERICOID:
      outfuncoid[0] = F_NUMERIC_OUT;
      tcategory[0] = JSONTYPE_NUMERIC;
      return;
  }
  const typisvarlena = [false];
  // Look through any domain
  typoid = getBaseType(typoid);
  outfuncoid[0] = InvalidOid;
  switch (typoid) {
    case BOOLOID:
      outfuncoid[0] = F_BOOLOUT;
      tcategory[0] = JSONTYPE_BOOL;
      break;
    case INT2OID:
    case INT4OID:
    case INT8OID:
    case FLOAT4OID:
    case FLOAT8OID:
    case NUMERICOID:
      getTypeOutputInfo(typoid, outfuncoid, typisvarlena);
      tcategory[0] = JSONTYPE_NUMERIC;
      break;
    case DATEOID:
      outfuncoid[0] = F_DATE_OUT;
      tcategory[0] = JSONTYPE_DATE;
      break;
    case TIMESTAMPOID:
      outfuncoid[0] = F_TIMESTAMP_OUT;
      tcategory[0] = JSONTYPE_TIMESTAMP;
      break;
    case TIMESTAMPTZOID:
      outfuncoid[0] = F_TIMESTAMPTZ_OUT;
      tcategory[0] = JSONTYPE_TIMESTAMPTZ;
      break;
    case JSONOID:
      getTypeOutputInfo(typoid, outfuncoid, typisvarlena);
      tcategory[0] = JSONTYPE_JSON;
      break;
    case JSONBOID:
      getTypeOutputInfo(typoid, outfuncoid, typisvarlena);
      tcategory[0] = (is_jsonb ? JSONTYPE_JSONB : JSONTYPE_JSON) >>> 0;
      break;
    default:
      // Check for arrays and composites
      if (get_element_type(typoid) !== 0 || typoid === ANYARRAYOID || typoid === ANYCOMPATIBLEARRAYOID || typoid === RECORDARRAYOID) {
        outfuncoid[0] = F_ARRAY_OUT;
        tcategory[0] = JSONTYPE_ARRAY;
      } else if (type_is_rowtype(typoid)) {
        // includes RECORDOID
        outfuncoid[0] = F_RECORD_OUT;
        tcategory[0] = JSONTYPE_COMPOSITE;
      } else {
        // It's probably the general case.  But let's look for a cast
        // to json (note: not to jsonb even if is_jsonb is true), if
        // it's not built-in.
        tcategory[0] = JSONTYPE_OTHER;
        if (typoid >= FirstNormalObjectId) {
          const castfunc = [0];
          let ctype: CoercionPathType = 0;
          ctype = find_coercion_pathway(JSONOID, typoid, COERCION_EXPLICIT, castfunc);
          if (ctype === COERCION_PATH_FUNC && castfunc[0] !== 0) {
            outfuncoid[0] = castfunc[0];
            tcategory[0] = JSONTYPE_CAST;
          } else {
            // non builtin type with no cast
            getTypeOutputInfo(typoid, outfuncoid, typisvarlena);
          }
        } else {
          // any other builtin type
          getTypeOutputInfo(typoid, outfuncoid, typisvarlena);
        }
      }
      break;
  }
}

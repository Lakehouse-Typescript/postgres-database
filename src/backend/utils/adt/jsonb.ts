// jsonb.c
//   I/O routines for jsonb type
//
// Copyright (c) 2014-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/adt/jsonb.c
import { DatumGetHeapTupleHeader } from '../../access/common/heaptuple.ts';
import { DecrTupleDescRefCount } from '../../access/common/tupdesc.ts';
import { aclcheck_error, object_aclcheck } from '../../catalog/aclchk.ts';
import { RunFunctionExecuteHook, object_access_hook } from '../../catalog/objectaccess.ts';
import { AggCheckCallContext } from '../../executor/nodeAgg.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgint, pq_getmsgtext, pq_sendtext } from '../../libpq/pqformat.ts';
import { deconstruct_array, deconstruct_array_builtin } from './arrayfuncs.ts';
import { ArrayGetNItems } from './arrayutils.ts';
import { JsonEncodeDateTime, escape_json_with_len } from './json.ts';
import { JsonbIteratorInit, JsonbIteratorNext, JsonbValueToJsonb, pushJsonbValue } from './jsonb_util.ts';
import { json_categorize_type, makeJsonLexContext, pg_parse_json_or_errsave } from './jsonfuncs.ts';
import { int64_to_numeric, numeric_float4, numeric_float8, numeric_in, numeric_int2, numeric_int4, numeric_int8, numeric_is_inf, numeric_is_nan, numeric_out } from './numeric.ts';
import { cstring_to_text, text_to_cstring } from './varlena.ts';
import { func_volatile, get_func_name, get_typlenbyvalalign } from '../cache/lsyscache.ts';
import { lookup_rowtype_tupdesc } from '../cache/typcache.ts';
import { errcode, errdetail, errhint, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall3Coll, DirectInputFunctionCallSafe, OidFunctionCall1Coll, OidOutputFunctionCall, get_fn_expr_argtype, pg_detoast_datum, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { extract_variadic_args } from '../fmgr/funcapi.ts';
import { GetUserId } from '../init/miscinit.ts';
import { GetDatabaseEncoding } from '../mb/mbutils.ts';
import { pnstrdup, pstrdup } from '../mmgr/mcxt.ts';
import { freeJsonLexContext, makeJsonLexContextCstringLen } from '../../../common/jsonapi.ts';
import { appendBinaryStringInfo, appendStringInfoChar, appendStringInfoSpaces, appendStringInfoString, enlargeStringInfo, initStringInfo, makeStringInfo } from '../../../common/stringinfo.ts';
import { HeapTupleData } from '../../../include/access/htup.ts';
import { HeapTupleHeaderGetDatumLength, HeapTupleHeaderGetTypMod, HeapTupleHeaderGetTypeId, heap_getattr } from '../../../include/access/htup_details.inline.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { PROVOLATILE_IMMUTABLE, ProcedureRelationId } from '../../../include/catalog/pg_proc_d.ts';
import { DATEOID, TEXTOID, TIMEOID, TIMESTAMPOID, TIMESTAMPTZOID, TIMETZOID } from '../../../include/catalog/pg_type_d.ts';
import { JSON_SEM_ACTION_FAILED, JSON_SUCCESS, JSON_TOKEN_FALSE, JSON_TOKEN_NULL, JSON_TOKEN_NUMBER, JSON_TOKEN_STRING, JSON_TOKEN_TRUE, JsonLexContext, JsonSemAction } from '../../../include/common/jsonapi.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendint8 } from '../../../include/libpq/pqformat.inline.ts';
import { ACL_EXECUTE, OBJECT_FUNCTION } from '../../../include/nodes/parsenodes.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ACLCHECK_OK } from '../../../include/utils/acl.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { F_BPCHAROUT, F_INT2OUT, F_INT4OUT, F_INT8OUT, F_NUMERIC_OUT, F_TEXTOUT, F_VARCHAROUT } from '../../../include/utils/fmgroids.ts';
import { JENTRY_OFFLENMASK, Jsonb, JsonbInState, JsonbPair, JsonbParseState, JsonbValue, WJB_BEGIN_ARRAY, WJB_BEGIN_OBJECT, WJB_DONE, WJB_ELEM, WJB_END_ARRAY, WJB_END_OBJECT, WJB_KEY, WJB_VALUE, jbvArray, jbvBinary, jbvBool, jbvDatetime, jbvNull, jbvNumeric, jbvObject, jbvString } from '../../../include/utils/jsonb.ts';
import { DatumGetJsonbP, JsonbPGetDatum } from '../../../include/utils/jsonb.inline.ts';
import { JSONTYPE_ARRAY, JSONTYPE_BOOL, JSONTYPE_CAST, JSONTYPE_COMPOSITE, JSONTYPE_DATE, JSONTYPE_JSON, JSONTYPE_JSONB, JSONTYPE_NULL, JSONTYPE_NUMERIC, JSONTYPE_OTHER, JSONTYPE_TIMESTAMP, JSONTYPE_TIMESTAMPTZ } from '../../../include/utils/jsonfuncs.ts';
import { DatumGetNumeric, DatumGetNumericCopy, NumericGetDatum } from '../../../include/utils/numeric.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocObjs, arrAt, assignAs, bare, byteBox, copyAs, elemAt, fieldBox, readI32, readU32, samePtr, sizeof, structArray } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetInt16, DatumGetInt32, DatumGetInt64, DatumGetPointer, Int32GetDatum, ObjectIdGetDatum, VARDATA, VARDATA_ANY, VARSIZE, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { NumericData } from './numeric.ts';
import type { HeapTupleHeaderData } from '../../../include/access/htup_details.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { JsonParseErrorType, JsonTokenType } from '../../../include/common/jsonapi.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { AclResult } from '../../../include/utils/acl.ts';
import type { JsonbContainer, JsonbIterator, JsonbIteratorToken } from '../../../include/utils/jsonb.ts';
import type { JsonTypeCategory } from '../../../include/utils/jsonfuncs.ts';

export class JsonbAggState extends bare(JsonbInState) {
  key_category$v: JsonTypeCategory = 0;
  key_category$p: Arr<JsonTypeCategory> = null;
  get key_category(): JsonTypeCategory { const p = this.key_category$p; return p === null ? this.key_category$v : p[0]; }
  set key_category(v: JsonTypeCategory) { const p = this.key_category$p; if (p === null) this.key_category$v = v; else p[0] = v; }
  get key_category$(): Arr<JsonTypeCategory> { return (this.key_category$p ??= fieldBox(this.key_category$v, "e32")); }
  key_output_func$v: Oid = 0;
  key_output_func$p: Arr<Oid> = null;
  get key_output_func(): Oid { const p = this.key_output_func$p; return p === null ? this.key_output_func$v : p[0]; }
  set key_output_func(v: Oid) { const p = this.key_output_func$p; if (p === null) this.key_output_func$v = v; else p[0] = v; }
  get key_output_func$(): Arr<Oid> { return (this.key_output_func$p ??= fieldBox(this.key_output_func$v, "u32")); }
  val_category$v: JsonTypeCategory = 0;
  val_category$p: Arr<JsonTypeCategory> = null;
  get val_category(): JsonTypeCategory { const p = this.val_category$p; return p === null ? this.val_category$v : p[0]; }
  set val_category(v: JsonTypeCategory) { const p = this.val_category$p; if (p === null) this.val_category$v = v; else p[0] = v; }
  get val_category$(): Arr<JsonTypeCategory> { return (this.val_category$p ??= fieldBox(this.val_category$v, "e32")); }
  val_output_func$v: Oid = 0;
  val_output_func$p: Arr<Oid> = null;
  get val_output_func(): Oid { const p = this.val_output_func$p; return p === null ? this.val_output_func$v : p[0]; }
  set val_output_func(v: Oid) { const p = this.val_output_func$p; if (p === null) this.val_output_func$v = v; else p[0] = v; }
  get val_output_func$(): Arr<Oid> { return (this.val_output_func$p ??= fieldBox(this.val_output_func$v, "u32")); }
  constructor() { super(); this.result = null; this.outcontext = null; this.escontext = null; this.parseState = null; this.unique_keys = false; }
  $copy(s: any): void { super.$copy(s); this.key_category = s.key_category; this.key_output_func = s.key_output_func; this.val_category = s.val_category; this.val_output_func = s.val_output_func; }
  $clear(): void { super.$clear(); this.key_category = 0; this.key_output_func = 0; this.val_category = 0; this.val_output_func = 0; }
  static at(p: JsonbAggState, i: number): JsonbAggState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["key_category", 40, "e32", 0], ["key_output_func", 44, "u32", 0], ["val_category", 48, "e32", 0], ["val_output_func", 52, "u32", 0]];
}

export class Anon_jsonb_c_1850 extends Struct {
  type: number = 0;
  msg: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.msg = s.msg; }
  $clear(): void { this.type = 0; this.msg = null; }
  static at(p: Anon_jsonb_c_1850, i: number): Anon_jsonb_c_1850 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["msg", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'jsonb.c';

/** jsonb type input function */
export function jsonb_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const json: Ptr = DatumGetCString(fcinfo.args[0].value);
  return jsonb_from_cstring(json, strlen(json) | 0, false, fcinfo.context);
}

/**
 * jsonb type recv function
 *
 * The type is sent as text in binary mode, so this is almost the same
 * as the input function, but it's prefixed with a version number so we
 * can change the binary format sent in future if necessary. For now,
 * only version 1 is supported.
 */
export function jsonb_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  const version: number = pq_getmsgint(buf, 1) | 0;
  let str: Ptr = null;
  const nbytes = [0];
  if (version === 1) {
    str = pq_getmsgtext(buf, buf.len - buf.cursor, nbytes);
  } else {
    throw elog(21, $c, 93, 'jsonb_recv')("unsupported jsonb version number %d", version);
  }
  return jsonb_from_cstring(str, nbytes[0], false, null);
}

/** jsonb type output function */
export function jsonb_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  let out: Ptr = null;
  out = JsonbToCString(null, jb.root, VARSIZE(jb) | 0);
  return CStringGetDatum(out);
}

/**
 * jsonb type send function
 *
 * Just send jsonb as a version number, then a string of text
 */
export function jsonb_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const version: number = 1;
  const jtext = new StringInfoData();
  initStringInfo(jtext);
  JsonbToCString(jtext, jb.root, VARSIZE(jb) | 0);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint8(buf, version & 0xff);
  pq_sendtext(buf, jtext.data, jtext.len);
  pfree(jtext.data);
  return pq_endtypsend(buf) ?? 0;
}

/**
 * jsonb_from_text
 *
 * Turns json text string into a jsonb Datum.
 */
export function jsonb_from_text(js: Ptr, unique_keys: boolean): Datum {
  return jsonb_from_cstring(VARDATA_ANY(js), VARSIZE_ANY_EXHDR(js) | 0, unique_keys, null);
}

/** Get the type name of a jsonb container. */
export function JsonbContainerTypeName(jbc: JsonbContainer): Ptr {
  const scalar = new JsonbValue();
  if (JsonbExtractScalar(jbc, scalar)) {
    return JsonbTypeName(scalar);
  } else if ((jbc.header & 0x40000000) !== 0) {
    return $("array");
  } else if ((jbc.header & 0x20000000) !== 0) {
    return $("object");
  } else {
    throw elog(21, $c, 166, 'JsonbContainerTypeName')("invalid jsonb container type: 0x%08x", jbc.header);
    return $("unknown");
  }
}

/** Get the type name of a jsonb value. */
export function JsonbTypeName(val: JsonbValue): Ptr {
  switch (val.type) {
    case jbvBinary:
      return JsonbContainerTypeName(val.val.binary.data);
    case jbvObject:
      return $("object");
    case jbvArray:
      return $("array");
    case jbvNumeric:
      return $("number");
    case jbvString:
      return $("string");
    case jbvBool:
      return $("boolean");
    case jbvNull:
      return $("null");
    case jbvDatetime:
      switch (val.val.datetime.typid) {
        case DATEOID:
          return $("date");
        case TIMEOID:
          return $("time without time zone");
        case TIMETZOID:
          return $("time with time zone");
        case TIMESTAMPOID:
          return $("timestamp without time zone");
        case TIMESTAMPTZOID:
          return $("timestamp with time zone");
        default:
          throw elog(21, $c, 207, 'JsonbTypeName')("unrecognized jsonb value datetime type: %d", val.val.datetime.typid);
      }
      return $("unknown");
    default:
      throw elog(21, $c, 212, 'JsonbTypeName')("unrecognized jsonb value type: %d", val.type);
      return $("unknown");
  }
}

/**
 * SQL function jsonb_typeof(jsonb) -> text
 *
 * This function is here because the analog json function is in json.c, since
 * it uses the json parser internals not exposed elsewhere.
 */
export function jsonb_typeof(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const result: Ptr = JsonbContainerTypeName(in_.root);
  return cstring_to_text(result) ?? 0;
}

/**
 * jsonb_from_cstring
 *
 * Turns json string into a jsonb Datum.
 *
 * Uses the json parser (with hooks) to construct a jsonb.
 *
 * If escontext points to an ErrorSaveContext, errors are reported there
 * instead of being thrown.
 */
export function jsonb_from_cstring(json: Ptr, len: number, unique_keys: boolean, escontext: Node): Datum {
  const state_ = new JsonbInState();
  const sem = new JsonSemAction();
  const lex = new JsonLexContext();
  makeJsonLexContextCstringLen(lex, json, len, GetDatabaseEncoding(), true);
  state_.unique_keys = unique_keys;
  state_.escontext = escontext;
  sem.semstate = state_;
  sem.object_start = jsonb_in_object_start;
  sem.array_start = jsonb_in_array_start;
  sem.object_end = jsonb_in_object_end;
  sem.array_end = jsonb_in_array_end;
  sem.scalar = jsonb_in_scalar;
  sem.object_field_start = jsonb_in_object_field_start;
  if (!pg_parse_json_or_errsave(lex, sem, escontext)) {
    return 0;
  }
  // after parsing, the result field has the composed jsonb structure
  return JsonbValueToJsonb(state_.result) ?? 0;
}

export function checkStringLen(len: number, escontext: Node): boolean {
  if (len > JENTRY_OFFLENMASK) {
    errsave(escontext, $c, 275, 'checkStringLen')?.(errcode(261), errmsg("string too long to represent as jsonb string"), errdetail("Due to an implementation restriction, jsonb strings cannot exceed %d bytes.", 0xfffffff));
    return false;
  }
  return true;
}

export function jsonb_in_object_start(pstate: any): JsonParseErrorType {
  const _state: JsonbInState = pstate;
  pushJsonbValue(_state, WJB_BEGIN_OBJECT, null);
  _state.parseState.unique_keys = _state.unique_keys;
  return JSON_SUCCESS;
}

export function jsonb_in_object_end(pstate: any): JsonParseErrorType {
  const _state: JsonbInState = pstate;
  pushJsonbValue(_state, WJB_END_OBJECT, null);
  return JSON_SUCCESS;
}

export function jsonb_in_array_start(pstate: any): JsonParseErrorType {
  const _state: JsonbInState = pstate;
  pushJsonbValue(_state, WJB_BEGIN_ARRAY, null);
  return JSON_SUCCESS;
}

export function jsonb_in_array_end(pstate: any): JsonParseErrorType {
  const _state: JsonbInState = pstate;
  pushJsonbValue(_state, WJB_END_ARRAY, null);
  return JSON_SUCCESS;
}

export function jsonb_in_object_field_start(pstate: any, fname: Ptr, isnull: boolean): JsonParseErrorType {
  const _state: JsonbInState = pstate;
  const v = new JsonbValue();
  v.type = jbvString;
  v.val.string.len = strlen(fname) | 0;
  if (!checkStringLen(v.val.string.len, _state.escontext)) {
    return JSON_SEM_ACTION_FAILED;
  }
  v.val.string.val = fname;
  pushJsonbValue(_state, WJB_KEY, v);
  return JSON_SUCCESS;
}

export function jsonb_put_escaped_value(out: StringInfoData, scalarVal: JsonbValue): void {
  switch (scalarVal.type) {
    case jbvNull:
      appendBinaryStringInfo(out, $("null"), 4);
      break;
    case jbvString:
      escape_json_with_len(out, scalarVal.val.string.val, scalarVal.val.string.len);
      break;
    case jbvNumeric:
      appendStringInfoString(out, DatumGetCString(DirectFunctionCall1Coll(numeric_out, 0, scalarVal.val.numeric ?? 0)));
      break;
    case jbvBool:
      if (scalarVal.val.boolean) {
        appendBinaryStringInfo(out, $("true"), 4);
      } else {
        appendBinaryStringInfo(out, $("false"), 5);
      }
      break;
    default:
      throw elog(21, $c, 366, 'jsonb_put_escaped_value')("unknown jsonb scalar type");
  }
}

/** For jsonb we always want the de-escaped value - that's what's in token */
export function jsonb_in_scalar(pstate: any, token: Ptr, tokentype: JsonTokenType): JsonParseErrorType {
  const _state: JsonbInState = pstate;
  const numd: Datum[] = [0];
  const v = new JsonbValue();
  switch (tokentype) {
    case JSON_TOKEN_STRING:
      v.type = jbvString;
      v.val.string.len = strlen(token) | 0;
      if (!checkStringLen(v.val.string.len, _state.escontext)) {
        return JSON_SEM_ACTION_FAILED;
      }
      v.val.string.val = token;
      break;
    case JSON_TOKEN_NUMBER:
      // No need to check size of numeric values, because maximum
      // numeric size is well below the JsonbValue restriction
      v.type = jbvNumeric;
      if (!DirectInputFunctionCallSafe(numeric_in, token, InvalidOid, -1, _state.escontext, numd)) {
        return JSON_SEM_ACTION_FAILED;
      }
      v.val.numeric = DatumGetNumeric(numd[0]);
      break;
    case JSON_TOKEN_TRUE:
      v.type = jbvBool;
      v.val.boolean = true;
      break;
    case JSON_TOKEN_FALSE:
      v.type = jbvBool;
      v.val.boolean = false;
      break;
    case JSON_TOKEN_NULL:
      v.type = jbvNull;
      break;
    default:
      // should not be possible
      throw elog(21, $c, 419, 'jsonb_in_scalar')("invalid json token type");
      break;
  }
  if (_state.parseState === null) {
    // single scalar
    const va = new JsonbValue();
    va.type = jbvArray;
    va.val.array.rawScalar = true;
    va.val.array.nElems = 1;
    pushJsonbValue(_state, WJB_BEGIN_ARRAY, va);
    pushJsonbValue(_state, WJB_ELEM, v);
    pushJsonbValue(_state, WJB_END_ARRAY, null);
  } else {
    const o: JsonbValue = _state.parseState;
    switch (o.type) {
      case jbvArray:
        pushJsonbValue(_state, WJB_ELEM, v);
        break;
      case jbvObject:
        pushJsonbValue(_state, WJB_VALUE, v);
        break;
      default:
        throw elog(21, $c, 449, 'jsonb_in_scalar')("unexpected parent of nested structure");
    }
  }
  return JSON_SUCCESS;
}

/**
 * JsonbToCString
 *    Converts jsonb value to a C-string.
 *
 * If 'out' argument is non-null, the resulting C-string is stored inside the
 * StringBuffer.  The resulting string is always returned.
 *
 * A typical case for passing the StringInfo in rather than NULL is where the
 * caller wants access to the len attribute without having to call strlen, e.g.
 * if they are converting it to a text* object.
 */
export function JsonbToCString(out: StringInfoData, in_: JsonbContainer, estimated_len: number): Ptr {
  return JsonbToCStringWorker(out, in_, estimated_len, false);
}

/** same thing but with indentation turned on */
export function JsonbToCStringIndent(out: StringInfoData, in_: JsonbContainer, estimated_len: number): Ptr {
  return JsonbToCStringWorker(out, in_, estimated_len, true);
}

/** common worker for above two functions */
export function JsonbToCStringWorker(out: StringInfoData, in_: JsonbContainer, estimated_len: number, indent: boolean): Ptr {
  let first: boolean = true;
  const it = [null] as Arr<JsonbIterator>;
  let type: JsonbIteratorToken = WJB_DONE;
  let level: number = 0;
  let redo_switch: boolean = false;
  // If we are indenting, don't add a space after a comma
  const ispaces: number = indent ? 1 : 2;
  // Don't indent the very first item. This gets set to the indent flag at
  // the bottom of the loop.
  let use_indent: boolean = false;
  let raw_scalar: boolean = false;
  let last_was_key: boolean = false;
  if (out === null) {
    out = makeStringInfo();
  }
  enlargeStringInfo(out, estimated_len >= 0 ? estimated_len : 64);
  it[0] = JsonbIteratorInit(in_);
  const v = new JsonbValue();
  while (redo_switch || (type = JsonbIteratorNext(it, v, false)) !== WJB_DONE) {
    redo_switch = false;
    switch (type) {
      case WJB_BEGIN_ARRAY:
        if (!first) {
          appendBinaryStringInfo(out, $(", "), ispaces);
        }
        if (!v.val.array.rawScalar) {
          add_indent(out, use_indent && !last_was_key, level);
          out.len + 1 >= out.maxlen ? appendStringInfoChar(out, 91 /* '[' */) : (out.data.$put(out.len, 91 /* '[' */), out.data.$put(++out.len, 0 /* \x0 */));
        } else {
          raw_scalar = true;
        }
        first = true;
        level++;
        break;
      case WJB_BEGIN_OBJECT:
        if (!first) {
          appendBinaryStringInfo(out, $(", "), ispaces);
        }
        add_indent(out, use_indent && !last_was_key, level);
        out.len + 1 >= out.maxlen ? appendStringInfoChar(out, 123 /* '{' */) : (out.data.$put(out.len, 123 /* '{' */), out.data.$put(++out.len, 0 /* \x0 */));
        first = true;
        level++;
        break;
      case WJB_KEY:
        if (!first) {
          appendBinaryStringInfo(out, $(", "), ispaces);
        }
        first = true;
        add_indent(out, use_indent, level);
        // json rules guarantee this is a string
        jsonb_put_escaped_value(out, v);
        appendBinaryStringInfo(out, $(": "), 2);
        type = JsonbIteratorNext(it, v, false);
        if (type === WJB_VALUE) {
          first = false;
          jsonb_put_escaped_value(out, v);
        } else {
          // We need to rerun the current switch() since we need to
          // output the object which we just got from the iterator
          // before calling the iterator again.
          redo_switch = true;
        }
        break;
      case WJB_ELEM:
        if (!first) {
          appendBinaryStringInfo(out, $(", "), ispaces);
        }
        first = false;
        if (!raw_scalar) {
          add_indent(out, use_indent, level);
        }
        jsonb_put_escaped_value(out, v);
        break;
      case WJB_END_ARRAY:
        level--;
        if (!raw_scalar) {
          add_indent(out, use_indent, level);
          out.len + 1 >= out.maxlen ? appendStringInfoChar(out, 93 /* ']' */) : (out.data.$put(out.len, 93 /* ']' */), out.data.$put(++out.len, 0 /* \x0 */));
        }
        first = false;
        break;
      case WJB_END_OBJECT:
        level--;
        add_indent(out, use_indent, level);
        out.len + 1 >= out.maxlen ? appendStringInfoChar(out, 125 /* '}' */) : (out.data.$put(out.len, 125 /* '}' */), out.data.$put(++out.len, 0 /* \x0 */));
        first = false;
        break;
      default:
        throw elog(21, $c, 598, 'JsonbToCStringWorker')("unknown jsonb iterator token type");
    }
    use_indent = indent;
    last_was_key = redo_switch;
  }
  return out.data;
}

export function add_indent(out: StringInfoData, indent: boolean, level: number): void {
  if (indent) {
    out.len + 1 >= out.maxlen ? appendStringInfoChar(out, 10 /* \xa */) : (out.data.$put(out.len, 10 /* \xa */), out.data.$put(++out.len, 0 /* \x0 */));
    appendStringInfoSpaces(out, level * 4);
  }
}

/**
 * Turn a Datum into jsonb, adding it to the result JsonbInState.
 *
 * tcategory and outfuncoid are from a previous call to json_categorize_type,
 * except that if is_null is true then they can be invalid.
 *
 * If key_scalar is true, the value is stored as a key, so insist
 * it's of an acceptable type, and force it to be a jbvString.
 *
 * Note: currently, we assume that result->escontext is NULL and errors
 * will be thrown.
 */
export function datum_to_jsonb_internal(val: Datum, is_null: boolean, result: JsonbInState, tcategory: JsonTypeCategory, outfuncoid: Oid, key_scalar: boolean): void {
  let outputstr: Ptr = null;
  let numeric_val: NumericData = null;
  let numeric_to_string: boolean = false;
  let scalar_jsonb: boolean = false;
  let aclresult: AclResult = 0;
  check_stack_depth();
  const jb = new JsonbValue();
  // Convert val to a JsonbValue in jb (in most cases)
  if (is_null) {
    jb.type = jbvNull;
  } else if (key_scalar && (tcategory === JSONTYPE_ARRAY || tcategory === JSONTYPE_COMPOSITE || tcategory === JSONTYPE_JSON || tcategory === JSONTYPE_JSONB || tcategory === JSONTYPE_CAST)) {
    throw ereport(21, $c, 659, 'datum_to_jsonb_internal')(errcode(50856066), errmsg("key value must be scalar, not array, composite, or json"));
  } else {
    switch (tcategory) {
      case JSONTYPE_ARRAY:
        array_to_jsonb_internal(val, result);
        break;
      case JSONTYPE_COMPOSITE:
        composite_to_jsonb(val, result);
        break;
      case JSONTYPE_BOOL:
        if (key_scalar) {
          outputstr = DatumGetBool(val) ? $("true") : $("false");
          jb.type = jbvString;
          jb.val.string.len = strlen(outputstr) | 0;
          jb.val.string.val = outputstr;
        } else {
          jb.type = jbvBool;
          jb.val.boolean = DatumGetBool(val);
        }
        break;
      case JSONTYPE_NUMERIC:
        if (key_scalar) {
          // always stringify keys
          numeric_to_string = true;
          numeric_val = null; // pacify stupider compilers
        } else {
          let numd: Datum = 0;
          switch (outfuncoid) {
            case F_NUMERIC_OUT:
              numeric_val = DatumGetNumeric(val);
              break;
            case F_INT2OUT:
              numeric_val = int64_to_numeric(BigInt(DatumGetInt16(val)));
              break;
            case F_INT4OUT:
              numeric_val = int64_to_numeric(BigInt(DatumGetInt32(val)));
              break;
            case F_INT8OUT:
              numeric_val = int64_to_numeric(DatumGetInt64(val));
              break;
            default:
              outputstr = OidOutputFunctionCall(outfuncoid, val);
              numd = DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum(outputstr), ObjectIdGetDatum(0), Int32GetDatum(-1));
              numeric_val = DatumGetNumeric(numd);
              break;
          }
          // Must convert to string if it's Inf or NaN
          numeric_to_string = numeric_is_inf(numeric_val) || numeric_is_nan(numeric_val);
        }
        if (numeric_to_string) {
          outputstr = OidOutputFunctionCall(outfuncoid, val);
          jb.type = jbvString;
          jb.val.string.len = strlen(outputstr) | 0;
          jb.val.string.val = outputstr;
        } else {
          jb.type = jbvNumeric;
          jb.val.numeric = numeric_val;
        }
        break;
      case JSONTYPE_DATE:
        jb.type = jbvString;
        jb.val.string.val = JsonEncodeDateTime(null, val, DATEOID, null);
        jb.val.string.len = strlen(jb.val.string.val) | 0;
        break;
      case JSONTYPE_TIMESTAMP:
        jb.type = jbvString;
        jb.val.string.val = JsonEncodeDateTime(null, val, TIMESTAMPOID, null);
        jb.val.string.len = strlen(jb.val.string.val) | 0;
        break;
      case JSONTYPE_TIMESTAMPTZ:
        jb.type = jbvString;
        jb.val.string.val = JsonEncodeDateTime(null, val, TIMESTAMPTZOID, null);
        jb.val.string.len = strlen(jb.val.string.val) | 0;
        break;
      case JSONTYPE_CAST:
        // cast to JSON, and then process as JSON
        aclresult = object_aclcheck(ProcedureRelationId, outfuncoid, GetUserId(), 128n);
        if (aclresult !== ACLCHECK_OK) {
          aclcheck_error(aclresult, OBJECT_FUNCTION, get_func_name(outfuncoid));
        }
        if (object_access_hook) {
          RunFunctionExecuteHook(outfuncoid);
        }
        val = OidFunctionCall1Coll(outfuncoid, 0, val);
      case JSONTYPE_JSON:
        {
          // parse the json right into the existing result object
          const json: Ptr = pg_detoast_datum_packed(DatumGetPointer(val));
          const lex = new JsonLexContext();
          makeJsonLexContext(lex, json, true);
          const sem = new JsonSemAction();
          sem.semstate = result;
          sem.object_start = jsonb_in_object_start;
          sem.array_start = jsonb_in_array_start;
          sem.object_end = jsonb_in_object_end;
          sem.array_end = jsonb_in_array_end;
          sem.scalar = jsonb_in_scalar;
          sem.object_field_start = jsonb_in_object_field_start;
          pg_parse_json_or_errsave(lex, sem, null);
          freeJsonLexContext(lex);
        }
        break;
      case JSONTYPE_JSONB:
        {
          const jsonb: Jsonb = DatumGetJsonbP(val);
          const it = [null] as Arr<JsonbIterator>;
          it[0] = JsonbIteratorInit(jsonb.root);
          if ((readU32(VARDATA(jsonb)) & 0x10000000) !== 0) {
            JsonbIteratorNext(it, jb, true);
            JsonbIteratorNext(it, jb, true);
            scalar_jsonb = true;
          } else {
            let type: JsonbIteratorToken = 0;
            while ((type = JsonbIteratorNext(it, jb, false)) !== WJB_DONE) {
              if (type === WJB_END_ARRAY || type === WJB_END_OBJECT || type === WJB_BEGIN_ARRAY || type === WJB_BEGIN_OBJECT) {
                pushJsonbValue(result, type, null);
              } else {
                pushJsonbValue(result, type, jb);
              }
            }
          }
        }
        break;
      default:
        // special-case text types to save useless palloc/memcpy ops
        if (outfuncoid === F_TEXTOUT || outfuncoid === F_VARCHAROUT || outfuncoid === F_BPCHAROUT) {
          const txt: Ptr = pg_detoast_datum_packed(DatumGetPointer(val));
          jb.val.string.len = VARSIZE_ANY_EXHDR(txt) | 0;
          jb.val.string.val = VARDATA_ANY(txt);
        } else {
          outputstr = OidOutputFunctionCall(outfuncoid, val);
          jb.val.string.len = strlen(outputstr) | 0;
          jb.val.string.val = outputstr;
        }
        jb.type = jbvString;
        checkStringLen(jb.val.string.len, null);
        break;
    }
  }
  // Now insert jb into result, unless we did it recursively
  if (!is_null && !scalar_jsonb && tcategory >= JSONTYPE_JSON && tcategory <= JSONTYPE_CAST) {
    // work has been done recursively
    return;
  } else if (result.parseState === null) {
    // single root scalar
    const va = new JsonbValue();
    va.type = jbvArray;
    va.val.array.rawScalar = true;
    va.val.array.nElems = 1;
    pushJsonbValue(result, WJB_BEGIN_ARRAY, va);
    pushJsonbValue(result, WJB_ELEM, jb);
    pushJsonbValue(result, WJB_END_ARRAY, null);
  } else {
    const o: JsonbValue = result.parseState;
    switch (o.type) {
      case jbvArray:
        pushJsonbValue(result, WJB_ELEM, jb);
        break;
      case jbvObject:
        pushJsonbValue(result, (key_scalar ? WJB_KEY : WJB_VALUE) >>> 0, jb);
        break;
      default:
        throw elog(21, $c, 897, 'datum_to_jsonb_internal')("unexpected parent of nested structure");
    }
  }
}

/**
 * Process a single dimension of an array.
 * If it's the innermost dimension, output the values, otherwise call
 * ourselves recursively to process the next dimension.
 */
export function array_dim_to_jsonb(result: JsonbInState, dim: number, ndims: number, dims: Arr<number>, vals: Arr<Datum>, nulls: Arr<boolean>, valcount: Arr<number>, tcategory: JsonTypeCategory, outfuncoid: Oid): void {
  let i: number = 0;
  pushJsonbValue(result, WJB_BEGIN_ARRAY, null);
  for (i = 1; i <= dims[dim]; i++) {
    if (dim + 1 === ndims) {
      datum_to_jsonb_internal(vals[valcount[0]], nulls[valcount[0]], result, tcategory, outfuncoid, false);
      valcount[0]++;
    } else {
      array_dim_to_jsonb(result, dim + 1, ndims, dims, vals, nulls, valcount, tcategory, outfuncoid);
    }
  }
  pushJsonbValue(result, WJB_END_ARRAY, null);
}

/** Turn an array into JSON. */
export function array_to_jsonb_internal(array: Datum, result: JsonbInState): void {
  const v: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(array)));
  const element_type: Oid = v.elemtype;
  let dim: Arr<number> = null;
  let ndim: number = 0;
  const nitems = [0];
  const count = [0];
  const elements = [null] as Arr<Arr<Datum>>;
  const nulls = [null] as Arr<Arr<boolean>>;
  const typlen = [0];
  const typbyval = [false];
  const typalign = byteBox(0);
  const tcategory = [0];
  const outfuncoid = [0];
  ndim = v.ndim;
  dim = arrAt(v.$add(ArrayType.$size), "i32");
  nitems[0] = ArrayGetNItems(ndim, dim);
  if (nitems[0] <= 0) {
    pushJsonbValue(result, WJB_BEGIN_ARRAY, null);
    pushJsonbValue(result, WJB_END_ARRAY, null);
    return;
  }
  get_typlenbyvalalign(element_type, typlen, typbyval, typalign);
  json_categorize_type(element_type, true, tcategory, outfuncoid);
  deconstruct_array(v, element_type, typlen[0], typbyval[0], typalign.$m.i8[typalign.$o], elements, nulls, nitems);
  array_dim_to_jsonb(result, 0, ndim, dim, elements[0], nulls[0], count, tcategory[0], outfuncoid[0]);
  pfree(elements[0]);
  pfree(nulls[0]);
}

/** Turn a composite / record into JSON. */
export function composite_to_jsonb(composite: Datum, result: JsonbInState): void {
  let td: HeapTupleHeaderData = null;
  let tupType: Oid = 0;
  let tupTypmod: number = 0;
  let tupdesc: TupleDescData = null;
  let tuple: HeapTupleData = null;
  let i: number = 0;
  td = DatumGetHeapTupleHeader(composite);
  // Extract rowtype info and find a tupdesc
  tupType = HeapTupleHeaderGetTypeId(td);
  tupTypmod = HeapTupleHeaderGetTypMod(td);
  tupdesc = lookup_rowtype_tupdesc(tupType, tupTypmod);
  const tmptup = new HeapTupleData();
  // Build a temporary HeapTuple control structure
  tmptup.t_len = HeapTupleHeaderGetDatumLength(td);
  tmptup.t_data = td;
  tuple = tmptup;
  pushJsonbValue(result, WJB_BEGIN_OBJECT, null);
  for (i = 0; i < tupdesc.natts; i++) {
    let val: Datum = 0;
    const isnull = [false];
    let attname: Ptr = null;
    const tcategory = [0];
    const outfuncoid = [0];
    const att: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    if (att.attisdropped) {
      continue;
    }
    attname = att.attname.data;
    const v = new JsonbValue();
    v.type = jbvString;
    // don't need checkStringLen here - can't exceed maximum name length
    v.val.string.len = strlen(attname) | 0;
    v.val.string.val = attname;
    pushJsonbValue(result, WJB_KEY, v);
    val = heap_getattr(tuple, i + 1, tupdesc, isnull);
    if (isnull[0]) {
      tcategory[0] = JSONTYPE_NULL;
      outfuncoid[0] = InvalidOid;
    } else {
      json_categorize_type(att.atttypid, true, tcategory, outfuncoid);
    }
    datum_to_jsonb_internal(val, isnull[0], result, tcategory[0], outfuncoid[0], false);
  }
  pushJsonbValue(result, WJB_END_OBJECT, null);
  if (tupdesc.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc);
  }
}

/**
 * Append JSON text for "val" to "result".
 *
 * This is just a thin wrapper around datum_to_jsonb.  If the same type will be
 * printed many times, avoid using this; better to do the json_categorize_type
 * lookups only once.
 */
export function add_jsonb(val: Datum, is_null: boolean, result: JsonbInState, val_type: Oid, key_scalar: boolean): void {
  const tcategory = [0];
  const outfuncoid = [0];
  if (val_type === InvalidOid) {
    throw ereport(21, $c, 1069, 'add_jsonb')(errcode(50856066), errmsg("could not determine input data type"));
  }
  if (is_null) {
    tcategory[0] = JSONTYPE_NULL;
    outfuncoid[0] = InvalidOid;
  } else {
    json_categorize_type(val_type, true, tcategory, outfuncoid);
  }
  datum_to_jsonb_internal(val, is_null, result, tcategory[0], outfuncoid[0], key_scalar);
}

/**
 * Is the given type immutable when coming out of a JSONB context?
 *
 * At present, datetimes are all considered mutable, because they
 * depend on timezone.  XXX we should also drill down into objects and
 * arrays, but do not.
 */
export function to_jsonb_is_immutable(typoid: Oid): boolean {
  const tcategory = [0];
  const outfuncoid = [0];
  json_categorize_type(typoid, true, tcategory, outfuncoid);
  switch (tcategory[0]) {
    case JSONTYPE_NULL:
    case JSONTYPE_BOOL:
    case JSONTYPE_JSON:
    case JSONTYPE_JSONB:
      return true;
    case JSONTYPE_DATE:
    case JSONTYPE_TIMESTAMP:
    case JSONTYPE_TIMESTAMPTZ:
      return false;
    case JSONTYPE_ARRAY:
      return false; // TODO recurse into elements
    case JSONTYPE_COMPOSITE:
      return false; // TODO recurse into fields
    case JSONTYPE_NUMERIC:
    case JSONTYPE_CAST:
    case JSONTYPE_OTHER:
      return func_volatile(outfuncoid[0]) === PROVOLATILE_IMMUTABLE;
  }
  return false; // not reached
}

/** SQL function to_jsonb(anyvalue) */
export function to_jsonb(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: Datum = fcinfo.args[0].value;
  const val_type: Oid = get_fn_expr_argtype(fcinfo.flinfo, 0);
  const tcategory = [0];
  const outfuncoid = [0];
  if (val_type === InvalidOid) {
    throw ereport(21, $c, 1142, 'to_jsonb')(errcode(50856066), errmsg("could not determine input data type"));
  }
  json_categorize_type(val_type, true, tcategory, outfuncoid);
  return datum_to_jsonb(val, tcategory[0], outfuncoid[0]);
}

/**
 * Turn a Datum into jsonb.
 *
 * tcategory and outfuncoid are from a previous call to json_categorize_type.
 */
export function datum_to_jsonb(val: Datum, tcategory: JsonTypeCategory, outfuncoid: Oid): Datum {
  const result = new JsonbInState();
  datum_to_jsonb_internal(val, false, result, tcategory, outfuncoid, false);
  return JsonbPGetDatum(JsonbValueToJsonb(result.result));
}

export function jsonb_build_object_worker(nargs: number, args: Arr<Datum>, nulls: Arr<boolean>, types: Arr<Oid>, absent_on_null: boolean, unique_keys: boolean): Datum {
  let i: number = 0;
  if (nargs % 2 !== 0) {
    throw ereport(21, $c, 1178, 'jsonb_build_object_worker')(errcode(50856066), errmsg("argument list must have even number of elements"), errhint("The arguments of %s must consist of alternating keys and values.", "jsonb_build_object()"));
  }
  const result = new JsonbInState();
  // translator: %s is a SQL function name
  pushJsonbValue(result, WJB_BEGIN_OBJECT, null);
  result.parseState.unique_keys = unique_keys;
  result.parseState.skip_nulls = absent_on_null;
  for (i = 0; i < nargs; i += 2) {
    // process key
    let skip: boolean = false;
    if (nulls[i]) {
      throw ereport(21, $c, 1197, 'jsonb_build_object_worker')(errcode(50856066), errmsg("argument %d: key must not be null", i + 1));
    }
    // skip null values if absent_on_null
    skip = absent_on_null && nulls[i + 1];
    // we need to save skipped keys for the key uniqueness check
    if (skip && !unique_keys) {
      continue;
    }
    add_jsonb(args[i], false, result, types[i], true);
    // process value
    add_jsonb(args[i + 1], nulls[i + 1], result, types[i + 1], false);
  }
  pushJsonbValue(result, WJB_END_OBJECT, null);
  return JsonbPGetDatum(JsonbValueToJsonb(result.result));
}

/** SQL function jsonb_build_object(variadic "any") */
export function jsonb_build_object(fcinfo: FunctionCallInfoBaseData): Datum {
  const args = [null] as Arr<Arr<Datum>>;
  const nulls = [null] as Arr<Arr<boolean>>;
  const types = [null] as Arr<Arr<Oid>>;
  // build argument values to build the object
  const nargs: number = extract_variadic_args(fcinfo, 0, true, args, types, nulls);
  if (nargs < 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return jsonb_build_object_worker(nargs, args[0], nulls[0], types[0], false, false);
}

/** degenerate case of jsonb_build_object where it gets 0 arguments. */
export function jsonb_build_object_noargs(fcinfo: FunctionCallInfoBaseData): Datum {
  const result = new JsonbInState();
  pushJsonbValue(result, WJB_BEGIN_OBJECT, null);
  pushJsonbValue(result, WJB_END_OBJECT, null);
  return JsonbValueToJsonb(result.result) ?? 0;
}

export function jsonb_build_array_worker(nargs: number, args: Arr<Datum>, nulls: Arr<boolean>, types: Arr<Oid>, absent_on_null: boolean): Datum {
  let i: number = 0;
  const result = new JsonbInState();
  pushJsonbValue(result, WJB_BEGIN_ARRAY, null);
  for (i = 0; i < nargs; i++) {
    if (absent_on_null && nulls[i]) {
      continue;
    }
    add_jsonb(args[i], nulls[i], result, types[i], false);
  }
  pushJsonbValue(result, WJB_END_ARRAY, null);
  return JsonbPGetDatum(JsonbValueToJsonb(result.result));
}

/** SQL function jsonb_build_array(variadic "any") */
export function jsonb_build_array(fcinfo: FunctionCallInfoBaseData): Datum {
  const args = [null] as Arr<Arr<Datum>>;
  const nulls = [null] as Arr<Arr<boolean>>;
  const types = [null] as Arr<Arr<Oid>>;
  // build argument values to build the object
  const nargs: number = extract_variadic_args(fcinfo, 0, true, args, types, nulls);
  if (nargs < 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return jsonb_build_array_worker(nargs, args[0], nulls[0], types[0], false);
}

/** degenerate case of jsonb_build_array where it gets 0 arguments. */
export function jsonb_build_array_noargs(fcinfo: FunctionCallInfoBaseData): Datum {
  const result = new JsonbInState();
  pushJsonbValue(result, WJB_BEGIN_ARRAY, null);
  pushJsonbValue(result, WJB_END_ARRAY, null);
  return JsonbValueToJsonb(result.result) ?? 0;
}

/**
 * SQL function jsonb_object(text[])
 *
 * take a one or two dimensional array of text as name value pairs
 * for a jsonb object.
 */
export function jsonb_object(fcinfo: FunctionCallInfoBaseData): Datum {
  let in_array: ArrayType = null;
  let ndims: number = 0;
  let in_datums = [null] as Arr<Arr<Datum>>;
  let in_nulls = [null] as Arr<Arr<boolean>>;
  let in_count = [0];
  let count: number = 0;
  let i: number = 0;
  let result: JsonbInState;
  close_object: {
    in_array = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
    ndims = in_array.ndim;
    result = new JsonbInState();
    pushJsonbValue(result, WJB_BEGIN_OBJECT, null);
    switch (ndims) {
      case 0:
        break close_object;
        break;
      case 1:
        if (readI32(in_array.$add(ArrayType.$size)) % 2) {
          throw ereport(21, $c, 1348, 'jsonb_object')(errcode(352845954), errmsg("array must have even number of elements"));
        }
        break;
      case 2:
        if (arrAt(in_array.$add(ArrayType.$size), "i32")[1] !== 2) {
          throw ereport(21, $c, 1355, 'jsonb_object')(errcode(352845954), errmsg("array must have two columns"));
        }
        break;
      default:
        throw ereport(21, $c, 1361, 'jsonb_object')(errcode(352845954), errmsg("wrong number of array subscripts"));
    }
    deconstruct_array_builtin(in_array, TEXTOID, in_datums, in_nulls, in_count);
    count = Math.trunc(in_count[0] / 2);
    for (i = 0; i < count; ++i) {
      let str: Ptr = null;
      let len: number = 0;
      if (in_nulls[0][i * 2]) {
        throw ereport(21, $c, 1377, 'jsonb_object')(errcode(67108994), errmsg("null value not allowed for object key"));
      }
      str = text_to_cstring(DatumGetPointer(in_datums[0][i * 2]));
      len = strlen(str) | 0;
      const v = new JsonbValue();
      v.type = jbvString;
      v.val.string.len = len;
      v.val.string.val = str;
      pushJsonbValue(result, WJB_KEY, v);
      if (in_nulls[0][i * 2 + 1]) {
        v.type = jbvNull;
      } else {
        str = text_to_cstring(DatumGetPointer(in_datums[0][i * 2 + 1]));
        len = strlen(str) | 0;
        v.type = jbvString;
        v.val.string.len = len;
        v.val.string.val = str;
      }
      pushJsonbValue(result, WJB_VALUE, v);
    }
    pfree(in_datums[0]);
    pfree(in_nulls[0]);
  }
  pushJsonbValue(result, WJB_END_OBJECT, null);
  return JsonbValueToJsonb(result.result) ?? 0;
}

/**
 * SQL function jsonb_object(text[], text[])
 *
 * take separate name and value arrays of text to construct a jsonb object
 * pairwise.
 */
export function jsonb_object_two_arg(fcinfo: FunctionCallInfoBaseData): Datum {
  let key_array: ArrayType = null;
  let val_array: ArrayType = null;
  let nkdims: number = 0;
  let nvdims: number = 0;
  let key_datums = [null] as Arr<Arr<Datum>>;
  let val_datums = [null] as Arr<Arr<Datum>>;
  let key_nulls = [null] as Arr<Arr<boolean>>;
  let val_nulls = [null] as Arr<Arr<boolean>>;
  let key_count = [0];
  let val_count = [0];
  let i: number = 0;
  let result: JsonbInState;
  close_object: {
    key_array = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
    val_array = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
    nkdims = key_array.ndim;
    nvdims = val_array.ndim;
    result = new JsonbInState();
    pushJsonbValue(result, WJB_BEGIN_OBJECT, null);
    if (nkdims > 1 || nkdims !== nvdims) {
      throw ereport(21, $c, 1445, 'jsonb_object_two_arg')(errcode(352845954), errmsg("wrong number of array subscripts"));
    }
    if (nkdims === 0) {
      break close_object;
    }
    deconstruct_array_builtin(key_array, TEXTOID, key_datums, key_nulls, key_count);
    deconstruct_array_builtin(val_array, TEXTOID, val_datums, val_nulls, val_count);
    if (key_count[0] !== val_count[0]) {
      throw ereport(21, $c, 1456, 'jsonb_object_two_arg')(errcode(352845954), errmsg("mismatched array dimensions"));
    }
    for (i = 0; i < key_count[0]; ++i) {
      let str: Ptr = null;
      let len: number = 0;
      if (key_nulls[0][i]) {
        throw ereport(21, $c, 1467, 'jsonb_object_two_arg')(errcode(67108994), errmsg("null value not allowed for object key"));
      }
      str = text_to_cstring(DatumGetPointer(key_datums[0][i]));
      len = strlen(str) | 0;
      const v = new JsonbValue();
      v.type = jbvString;
      v.val.string.len = len;
      v.val.string.val = str;
      pushJsonbValue(result, WJB_KEY, v);
      if (val_nulls[0][i]) {
        v.type = jbvNull;
      } else {
        str = text_to_cstring(DatumGetPointer(val_datums[0][i]));
        len = strlen(str) | 0;
        v.type = jbvString;
        v.val.string.len = len;
        v.val.string.val = str;
      }
      pushJsonbValue(result, WJB_VALUE, v);
    }
    pfree(key_datums[0]);
    pfree(key_nulls[0]);
    pfree(val_datums[0]);
    pfree(val_nulls[0]);
  }
  pushJsonbValue(result, WJB_END_OBJECT, null);
  return JsonbValueToJsonb(result.result) ?? 0;
}

/** Functions for jsonb_agg, jsonb_object_agg, and variants */
export function jsonb_agg_transfn_worker(fcinfo: FunctionCallInfoBaseData, absent_on_null: boolean): Datum {
  const aggcontext = [null] as Arr<MemoryContextData>;
  let state_: JsonbAggState = null;
  let val: Datum = 0;
  let result: JsonbInState = null;
  if (AggCheckCallContext(fcinfo, aggcontext) === 0) {
    // cannot be called directly because of internal-type argument
    throw elog(21, $c, 1526, 'jsonb_agg_transfn_worker')("jsonb_agg_transfn called in non-aggregate context");
  }
  // set up the accumulator on the first go round
  if (fcinfo.args[0].isnull) {
    const arg_type: Oid = get_fn_expr_argtype(fcinfo.flinfo, 1);
    if (arg_type === InvalidOid) {
      throw ereport(21, $c, 1536, 'jsonb_agg_transfn_worker')(errcode(50856066), errmsg("could not determine input data type"));
    }
    state_ = new JsonbAggState();
    result = state_;
    result.outcontext = aggcontext[0];
    pushJsonbValue(result, WJB_BEGIN_ARRAY, null);
    json_categorize_type(arg_type, true, state_.val_category$, state_.val_output_func$);
  } else {
    state_ = DatumGetPointer(fcinfo.args[0].value);
    result = state_;
  }
  if (absent_on_null && fcinfo.args[1].isnull) {
    return state_ ?? 0;
  }
  // We run this code in the normal function context, so that we don't leak
  // any cruft from datatype output functions and such into the aggcontext.
  // But the "result" JsonbValue will be constructed in aggcontext, so that
  // it remains available across calls.
  val = fcinfo.args[1].isnull ? 0 : fcinfo.args[1].value;
  datum_to_jsonb_internal(val, fcinfo.args[1].isnull, result, state_.val_category, state_.val_output_func, false);
  return state_ ?? 0;
}

/** jsonb_agg aggregate function */
export function jsonb_agg_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  return jsonb_agg_transfn_worker(fcinfo, false);
}

/** jsonb_agg_strict aggregate function */
export function jsonb_agg_strict_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  return jsonb_agg_transfn_worker(fcinfo, true);
}

export function jsonb_agg_finalfn(fcinfo: FunctionCallInfoBaseData): Datum {
  let arg: JsonbAggState = null;
  let out: Jsonb = null;
  // cannot be called directly because of internal-type argument
  if (fcinfo.args[0].isnull) {
    fcinfo.isnull = true; // returns null iff no input values
    return 0;
  }
  arg = DatumGetPointer(fcinfo.args[0].value);
  let result = new JsonbInState();
  // The final function can be called more than once, so we must not change
  // the stored JsonbValue data structure.  Fortunately, the WJB_END_ARRAY
  // action will only change fields in the JsonbInState struct itself, so we
  // can simply invoke pushJsonbValue on a local copy of that.
  assignAs(JsonbInState, result, arg);
  pushJsonbValue(result, WJB_END_ARRAY, null);
  // We expect result.parseState == NULL after closing the array
  out = JsonbValueToJsonb(result.result);
  return out ?? 0;
}

export function jsonb_object_agg_transfn_worker(fcinfo: FunctionCallInfoBaseData, absent_on_null: boolean, unique_keys: boolean): Datum {
  const aggcontext = [null] as Arr<MemoryContextData>;
  let state_: JsonbAggState = null;
  let val: Datum = 0;
  let result: JsonbInState = null;
  let skip: boolean = false;
  if (AggCheckCallContext(fcinfo, aggcontext) === 0) {
    // cannot be called directly because of internal-type argument
    throw elog(21, $c, 1635, 'jsonb_object_agg_transfn_worker')("jsonb_object_agg_transfn called in non-aggregate context");
  }
  // set up the accumulator on the first go round
  if (fcinfo.args[0].isnull) {
    let arg_type: Oid = 0;
    state_ = new JsonbAggState();
    result = state_;
    result.outcontext = aggcontext[0];
    pushJsonbValue(result, WJB_BEGIN_OBJECT, null);
    result.parseState.unique_keys = unique_keys;
    result.parseState.skip_nulls = absent_on_null;
    arg_type = get_fn_expr_argtype(fcinfo.flinfo, 1);
    if (arg_type === InvalidOid) {
      throw ereport(21, $c, 1654, 'jsonb_object_agg_transfn_worker')(errcode(50856066), errmsg("could not determine input data type"));
    }
    json_categorize_type(arg_type, true, state_.key_category$, state_.key_output_func$);
    arg_type = get_fn_expr_argtype(fcinfo.flinfo, 2);
    if (arg_type === InvalidOid) {
      throw ereport(21, $c, 1664, 'jsonb_object_agg_transfn_worker')(errcode(50856066), errmsg("could not determine input data type"));
    }
    json_categorize_type(arg_type, true, state_.val_category$, state_.val_output_func$);
  } else {
    state_ = DatumGetPointer(fcinfo.args[0].value);
    result = state_;
  }
  if (fcinfo.args[1].isnull) {
    throw ereport(21, $c, 1678, 'jsonb_object_agg_transfn_worker')(errcode(50856066), errmsg("field name must not be null"));
  }
  // Skip null values if absent_on_null unless key uniqueness check is
  // needed (because we must save keys in this case).
  skip = absent_on_null && fcinfo.args[2].isnull;
  if (skip && !unique_keys) {
    return state_ ?? 0;
  }
  // We run this code in the normal function context, so that we don't leak
  // any cruft from datatype output functions and such into the aggcontext.
  // But the "result" JsonbValue will be constructed in aggcontext, so that
  // it remains available across calls.
  val = fcinfo.args[1].value;
  datum_to_jsonb_internal(val, false, result, state_.key_category, state_.key_output_func, true);
  val = fcinfo.args[2].isnull ? 0 : fcinfo.args[2].value;
  datum_to_jsonb_internal(val, fcinfo.args[2].isnull, result, state_.val_category, state_.val_output_func, false);
  return state_ ?? 0;
}

/** jsonb_object_agg aggregate function */
export function jsonb_object_agg_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  return jsonb_object_agg_transfn_worker(fcinfo, false, false);
}

/** jsonb_object_agg_strict aggregate function */
export function jsonb_object_agg_strict_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  return jsonb_object_agg_transfn_worker(fcinfo, true, false);
}

/** jsonb_object_agg_unique aggregate function */
export function jsonb_object_agg_unique_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  return jsonb_object_agg_transfn_worker(fcinfo, false, true);
}

/** jsonb_object_agg_unique_strict aggregate function */
export function jsonb_object_agg_unique_strict_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  return jsonb_object_agg_transfn_worker(fcinfo, true, true);
}

export function jsonb_object_agg_finalfn(fcinfo: FunctionCallInfoBaseData): Datum {
  let arg: JsonbAggState = null;
  let out: Jsonb = null;
  // cannot be called directly because of internal-type argument
  if (fcinfo.args[0].isnull) {
    fcinfo.isnull = true; // returns null iff no input values
    return 0;
  }
  arg = DatumGetPointer(fcinfo.args[0].value);
  let result = new JsonbInState();
  // The final function can be called more than once, so we must not change
  // the stored JsonbValue data structure.  Fortunately, the WJB_END_OBJECT
  // action will only destructively change fields in the JsonbInState struct
  // itself, so we can simply invoke pushJsonbValue on a local copy of that.
  // Note that this will run uniqueifyJsonbObject each time; that's hard to
  // avoid, since duplicate pairs may have been added since the previous
  // finalization.  uniqueifyJsonbObject can be applied repeatedly (with the
  // same unique_keys/skip_nulls options) without breaking the data
  // structure invariants, except that it removes null values if told to.
  // That's problematic when unique_keys is also set, since that might
  // prevent detection of a later-added key that duplicates an existing one
  // with null value.  Therefore, when both options are set, make a copy of
  // the pairs array and uniqueify that, keeping the original unmodified.
  assignAs(JsonbInState, result, arg);
  if (result.parseState.unique_keys && result.parseState.skip_nulls) {
    const oldps: JsonbParseState = result.parseState;
    const npairs: number = oldps.val.object.nPairs;
    let copyps = new JsonbParseState();
    copyps.$set(oldps);
    copyps.val.object.pairs = allocObjs(JsonbPair, npairs);
    copyAs(copyps.val.object.pairs, "obj", oldps.val.object.pairs, "obj", npairs * sizeof(JsonbPair));
    result.parseState = copyps;
  }
  pushJsonbValue(result, WJB_END_OBJECT, null);
  // We expect result.parseState == NULL after closing the object
  out = JsonbValueToJsonb(result.result);
  return out ?? 0;
}

/** Extract scalar value from raw-scalar pseudo-array jsonb. */
export function JsonbExtractScalar(jbc: JsonbContainer, res: JsonbValue): boolean {
  const it = [null] as Arr<JsonbIterator>;
  let tok: JsonbIteratorToken = 0;
  if (!((jbc.header & 0x40000000) !== 0) || !((jbc.header & 0x10000000) !== 0)) {
    // inform caller about actual type of container
    res.type = ((jbc.header & 0x40000000) !== 0 ? jbvArray : jbvObject) >>> 0;
    return false;
  }
  // A root scalar is stored as an array of one element, so we get the array
  // and then its first (and only) member.
  it[0] = JsonbIteratorInit(jbc);
  const tmp = new JsonbValue();
  tok = JsonbIteratorNext(it, tmp, true);
  tok = JsonbIteratorNext(it, res, true);
  tok = JsonbIteratorNext(it, tmp, true);
  tok = JsonbIteratorNext(it, tmp, true);
  return true;
}

/** Emit correct, translatable cast error message */
let cannotCastJsonbValue$messages: Anon_jsonb_c_1850[] = structArray(Anon_jsonb_c_1850, 7, [{ type: jbvNull, msg: $("cannot cast jsonb null to type %s") }, { type: jbvString, msg: $("cannot cast jsonb string to type %s") }, { type: jbvNumeric, msg: $("cannot cast jsonb numeric to type %s") }, { type: jbvBool, msg: $("cannot cast jsonb boolean to type %s") }, { type: jbvArray, msg: $("cannot cast jsonb array to type %s") }, { type: jbvObject, msg: $("cannot cast jsonb object to type %s") }, { type: jbvBinary, msg: $("cannot cast jsonb array or object to type %s") }]);

export function cannotCastJsonbValue(type: number, sqltype: Ptr, escontext: Node): Datum {
  let i: number = 0;
  for (i = 0; i < 7; i++) {
    if (cannotCastJsonbValue$messages[i].type === type) {
      errsave(escontext, $c, 1869, 'cannotCastJsonbValue')?.(errcode(50856066), errmsg(cannotCastJsonbValue$messages[i].msg, sqltype));
      return 0;
    }
  }
  // should be unreachable
  throw elog(21, $c, 1874, 'cannotCastJsonbValue')("unknown jsonb type: %d", type | 0);
  return 0;
}

export function jsonb_bool(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const v = new JsonbValue();
  if (!JsonbExtractScalar(in_.root, v)) {
    return cannotCastJsonbValue(v.type, $("boolean"), fcinfo.context);
  }
  if (v.type === jbvNull) {
    if (!samePtr(in_, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
      pfree(in_);
    }
    fcinfo.isnull = true;
    return 0;
  }
  if (v.type !== jbvBool) {
    return cannotCastJsonbValue(v.type, $("boolean"), fcinfo.context);
  }
  if (!samePtr(in_, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(in_);
  }
  return BoolGetDatum(v.val.boolean);
}

export function jsonb_numeric(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  let retValue: NumericData = null;
  const v = new JsonbValue();
  if (!JsonbExtractScalar(in_.root, v)) {
    return cannotCastJsonbValue(v.type, $("numeric"), fcinfo.context);
  }
  if (v.type === jbvNull) {
    if (!samePtr(in_, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
      pfree(in_);
    }
    fcinfo.isnull = true;
    return 0;
  }
  if (v.type !== jbvNumeric) {
    return cannotCastJsonbValue(v.type, $("numeric"), fcinfo.context);
  }
  // v.val.numeric points into jsonb body, so we need to make a copy to
  // return
  retValue = DatumGetNumericCopy(NumericGetDatum(v.val.numeric));
  if (!samePtr(in_, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(in_);
  }
  return NumericGetDatum(retValue);
}

export function jsonb_int2(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  let retValue: Datum = 0;
  const v = new JsonbValue();
  if (!JsonbExtractScalar(in_.root, v)) {
    return cannotCastJsonbValue(v.type, $("smallint"), fcinfo.context);
  }
  if (v.type === jbvNull) {
    if (!samePtr(in_, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
      pfree(in_);
    }
    fcinfo.isnull = true;
    return 0;
  }
  if (v.type !== jbvNumeric) {
    return cannotCastJsonbValue(v.type, $("smallint"), fcinfo.context);
  }
  retValue = DirectFunctionCall1Coll(numeric_int2, 0, NumericGetDatum(v.val.numeric));
  if (!samePtr(in_, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(in_);
  }
  return retValue;
}

export function jsonb_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  let retValue: Datum = 0;
  const v = new JsonbValue();
  if (!JsonbExtractScalar(in_.root, v)) {
    return cannotCastJsonbValue(v.type, $("integer"), fcinfo.context);
  }
  if (v.type === jbvNull) {
    if (!samePtr(in_, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
      pfree(in_);
    }
    fcinfo.isnull = true;
    return 0;
  }
  if (v.type !== jbvNumeric) {
    return cannotCastJsonbValue(v.type, $("integer"), fcinfo.context);
  }
  retValue = DirectFunctionCall1Coll(numeric_int4, 0, NumericGetDatum(v.val.numeric));
  if (!samePtr(in_, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(in_);
  }
  return retValue;
}

export function jsonb_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  let retValue: Datum = 0;
  const v = new JsonbValue();
  if (!JsonbExtractScalar(in_.root, v)) {
    return cannotCastJsonbValue(v.type, $("bigint"), fcinfo.context);
  }
  if (v.type === jbvNull) {
    if (!samePtr(in_, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
      pfree(in_);
    }
    fcinfo.isnull = true;
    return 0;
  }
  if (v.type !== jbvNumeric) {
    return cannotCastJsonbValue(v.type, $("bigint"), fcinfo.context);
  }
  retValue = DirectFunctionCall1Coll(numeric_int8, 0, NumericGetDatum(v.val.numeric));
  if (!samePtr(in_, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(in_);
  }
  return retValue;
}

export function jsonb_float4(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  let retValue: Datum = 0;
  const v = new JsonbValue();
  if (!JsonbExtractScalar(in_.root, v)) {
    return cannotCastJsonbValue(v.type, $("real"), fcinfo.context);
  }
  if (v.type === jbvNull) {
    if (!samePtr(in_, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
      pfree(in_);
    }
    fcinfo.isnull = true;
    return 0;
  }
  if (v.type !== jbvNumeric) {
    return cannotCastJsonbValue(v.type, $("real"), fcinfo.context);
  }
  retValue = DirectFunctionCall1Coll(numeric_float4, 0, NumericGetDatum(v.val.numeric));
  if (!samePtr(in_, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(in_);
  }
  return retValue;
}

export function jsonb_float8(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  let retValue: Datum = 0;
  const v = new JsonbValue();
  if (!JsonbExtractScalar(in_.root, v)) {
    return cannotCastJsonbValue(v.type, $("double precision"), fcinfo.context);
  }
  if (v.type === jbvNull) {
    if (!samePtr(in_, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
      pfree(in_);
    }
    fcinfo.isnull = true;
    return 0;
  }
  if (v.type !== jbvNumeric) {
    return cannotCastJsonbValue(v.type, $("double precision"), fcinfo.context);
  }
  retValue = DirectFunctionCall1Coll(numeric_float8, 0, NumericGetDatum(v.val.numeric));
  if (!samePtr(in_, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(in_);
  }
  return retValue;
}

/** Convert jsonb to a C-string stripping quotes from scalar strings. */
export function JsonbUnquote(jb: Jsonb): Ptr {
  if ((readU32(VARDATA(jb)) & 0x10000000) !== 0) {
    const v = new JsonbValue();
    JsonbExtractScalar(jb.root, v);
    if (v.type === jbvString) {
      return pnstrdup(v.val.string.val, v.val.string.len);
    } else if (v.type === jbvBool) {
      return pstrdup(v.val.boolean ? $("true") : $("false"));
    } else if (v.type === jbvNumeric) {
      return DatumGetCString(DirectFunctionCall1Coll(numeric_out, 0, v.val.numeric ?? 0));
    } else if (v.type === jbvNull) {
      return pstrdup($("null"));
    } else {
      throw elog(21, $c, 2089, 'JsonbUnquote')("unrecognized jsonb value type %d", v.type);
      return null;
    }
  } else {
    return JsonbToCString(null, jb.root, VARSIZE(jb) | 0);
  }
}

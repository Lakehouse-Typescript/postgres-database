// json.c
//   JSON data type support.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/adt/json.c
import { DatumGetHeapTupleHeader, heap_deform_tuple } from '../../access/common/heaptuple.ts';
import { DecrTupleDescRefCount } from '../../access/common/tupdesc.ts';
import { aclcheck_error, object_aclcheck } from '../../catalog/aclchk.ts';
import { RunFunctionExecuteHook, object_access_hook } from '../../catalog/objectaccess.ts';
import { AggCheckCallContext } from '../../executor/nodeAgg.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgtext, pq_sendtext } from '../../libpq/pqformat.ts';
import { deconstruct_array, deconstruct_array_builtin } from './arrayfuncs.ts';
import { ArrayGetNItems } from './arrayutils.ts';
import { EncodeSpecialDate, time2tm, timetz2tm } from './date.ts';
import { EncodeDateOnly, EncodeDateTime, EncodeTimeOnly, j2date } from './datetime.ts';
import { json_categorize_type, json_errsave_error, makeJsonLexContext, pg_parse_json_or_errsave } from './jsonfuncs.ts';
import { EncodeSpecialTimestamp, timestamp2tm } from './timestamp.ts';
import { cstring_to_text, cstring_to_text_with_len, text_to_cstring } from './varlena.ts';
import { func_volatile, get_func_name, get_typlenbyvalalign } from '../cache/lsyscache.ts';
import { lookup_rowtype_tupdesc } from '../cache/typcache.ts';
import { errcode, errhint, errmsg } from '../error/elog.ts';
import { OidFunctionCall1Coll, OidOutputFunctionCall, get_fn_expr_argtype, pg_detoast_datum, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { extract_variadic_args } from '../fmgr/funcapi.ts';
import { GetUserId } from '../init/miscinit.ts';
import { GetDatabaseEncoding } from '../mb/mbutils.ts';
import { CurrentMemoryContext, MemoryContextStrdup, pstrdup } from '../mmgr/mcxt.ts';
import { freeJsonLexContext, json_lex, makeJsonLexContextCstringLen, nullSemAction, pg_parse_json } from '../../../common/jsonapi.ts';
import { appendBinaryStringInfo, appendStringInfo, appendStringInfoChar, appendStringInfoString, enlargeStringInfo, initStringInfo, makeStringInfo } from '../../../common/stringinfo.ts';
import { HeapTupleData } from '../../../include/access/htup.ts';
import { HeapTupleHeaderGetDatumLength, HeapTupleHeaderGetTypMod, HeapTupleHeaderGetTypeId, heap_getattr } from '../../../include/access/htup_details.inline.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { PROVOLATILE_IMMUTABLE, ProcedureRelationId } from '../../../include/catalog/pg_proc_d.ts';
import { DATEOID, TEXTOID, TIMEOID, TIMESTAMPOID, TIMESTAMPTZOID, TIMETZOID } from '../../../include/catalog/pg_type_d.ts';
import { JSON_SUCCESS, JSON_TOKEN_ARRAY_START, JSON_TOKEN_FALSE, JSON_TOKEN_NULL, JSON_TOKEN_NUMBER, JSON_TOKEN_OBJECT_START, JSON_TOKEN_STRING, JSON_TOKEN_TRUE, JsonLexContext, JsonSemAction } from '../../../include/common/jsonapi.ts';
import { POSTGRES_EPOCH_JDATE, USECS_PER_SEC } from '../../../include/datatype/timestamp.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { USE_XSD_DATES } from '../../../include/miscadmin.ts';
import { ACL_EXECUTE, OBJECT_FUNCTION } from '../../../include/nodes/parsenodes.ts';
import { pg_tm } from '../../../include/pgtime.ts';
import { vector8_has, vector8_has_le, vector8_load } from '../../../include/port/simd.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ACLCHECK_OK } from '../../../include/utils/acl.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { DatumGetDateADT, DatumGetTimeADT, DatumGetTimeTzADTP } from '../../../include/utils/date.inline.ts';
import { MAXDATELEN } from '../../../include/utils/datetime.ts';
import { F_BPCHAROUT, F_TEXTOUT, F_VARCHAROUT } from '../../../include/utils/fmgroids.ts';
import { HASHCTL, HASH_COMPARE, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FUNCTION } from '../../../include/utils/hsearch.ts';
import { JSONTYPE_ARRAY, JSONTYPE_BOOL, JSONTYPE_CAST, JSONTYPE_COMPOSITE, JSONTYPE_DATE, JSONTYPE_JSON, JSONTYPE_JSONB, JSONTYPE_NULL, JSONTYPE_NUMERIC, JSONTYPE_OTHER, JSONTYPE_TIMESTAMP, JSONTYPE_TIMESTAMPTZ } from '../../../include/utils/jsonfuncs.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { DatumGetTimestamp, DatumGetTimestampTz } from '../../../include/utils/timestamp.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, arrAt, byteBox, elemAt, fieldBox, memOf, memcpy, newArray, newBytes, offOf, ptrTo, readI32, samePtr } from '../../../runtime/c.ts';
import { CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetPointer, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { hash_create, hash_search } from '../../../runtime/hash.ts';
import { strlen, strncmp } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { hash_bytes, hash_bytes_uint32 } from '../../../runtime/sums.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { HeapTupleHeaderData } from '../../../include/access/htup_details.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { JsonParseErrorType } from '../../../include/common/jsonapi.ts';
import type { Timestamp, TimestampTz, fsec_t } from '../../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { AclResult } from '../../../include/utils/acl.ts';
import type { DateADT, TimeADT, TimeTzADT } from '../../../include/utils/date.ts';
import type { JsonTypeCategory } from '../../../include/utils/jsonfuncs.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const ESCAPE_JSON_FLUSH_AFTER = 512;

/** Hash entry for JsonUniqueCheckState */
export class JsonUniqueHashEntry extends Struct {
  key: Ptr = null;
  key_len: number = 0;
  object_id: number = 0;
  $copy(s: any): void { this.key = s.key; this.key_len = s.key_len; this.object_id = s.object_id; }
  $clear(): void { this.key = null; this.key_len = 0; this.object_id = 0; }
  static at(p: JsonUniqueHashEntry, i: number): JsonUniqueHashEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["key", 0, "ptr", 0], ["key_len", 8, "i32", 0], ["object_id", 12, "i32", 0]];
}

/** Stack element for key uniqueness check during JSON parsing */
export class JsonUniqueStackEntry extends Struct {
  parent: JsonUniqueStackEntry = null;
  object_id: number = 0;
  $copy(s: any): void { this.parent = s.parent; this.object_id = s.object_id; }
  $clear(): void { this.parent = null; this.object_id = 0; }
  static at(p: JsonUniqueStackEntry, i: number): JsonUniqueStackEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["parent", 0, "ptr", 0], ["object_id", 8, "i32", 0]];
}

/** Context struct for key uniqueness check during JSON parsing */
export class JsonUniqueParsingState extends Struct {
  lex: JsonLexContext = null;
  check$v: HTAB = null;
  check$p: Arr<HTAB> = null;
  get check(): HTAB { const p = this.check$p; return p === null ? this.check$v : p[0]; }
  set check(v: HTAB) { const p = this.check$p; if (p === null) this.check$v = v; else p[0] = v; }
  get check$(): Arr<HTAB> { return (this.check$p ??= fieldBox(this.check$v, "ptr")); }
  stack: JsonUniqueStackEntry = null;
  id_counter: number = 0;
  unique: boolean = false;
  $copy(s: any): void { this.lex = s.lex; this.check = s.check; this.stack = s.stack; this.id_counter = s.id_counter; this.unique = s.unique; }
  $clear(): void { this.lex = null; this.check = null; this.stack = null; this.id_counter = 0; this.unique = false; }
  static at(p: JsonUniqueParsingState, i: number): JsonUniqueParsingState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["lex", 0, "ptr", 0], ["check", 8, "ptr", 0], ["stack", 16, "ptr", 0], ["id_counter", 24, "i32", 0], ["unique", 28, "bool", 0]];
}

/** Context struct for key uniqueness check during JSON building */
export class JsonUniqueBuilderState extends Struct {
  /** unique check */
  check$v: HTAB = null;
  check$p: Arr<HTAB> = null;
  get check(): HTAB { const p = this.check$p; return p === null ? this.check$v : p[0]; }
  set check(v: HTAB) { const p = this.check$p; if (p === null) this.check$v = v; else p[0] = v; }
  get check$(): Arr<HTAB> { return (this.check$p ??= fieldBox(this.check$v, "ptr")); }
  /** skipped keys with NULL values */
  skipped_keys: StringInfoData = new StringInfoData();
  /** context for saving skipped keys */
  mcxt: MemoryContextData = null;
  $copy(s: any): void { this.check = s.check; this.skipped_keys.$set(s.skipped_keys); this.mcxt = s.mcxt; }
  $clear(): void { this.check = null; this.skipped_keys.$zero(); this.mcxt = null; }
  static at(p: JsonUniqueBuilderState, i: number): JsonUniqueBuilderState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["check", 0, "ptr", 0], ["skipped_keys", 8, "obj", 0, () => StringInfoData], ["mcxt", 32, "ptr", 0]];
}

/** State struct for JSON aggregation */
export class JsonAggState extends Struct {
  str: StringInfoData = null;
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
  unique_check: JsonUniqueBuilderState = new JsonUniqueBuilderState();
  $copy(s: any): void { this.str = s.str; this.key_category = s.key_category; this.key_output_func = s.key_output_func; this.val_category = s.val_category; this.val_output_func = s.val_output_func; this.unique_check.$set(s.unique_check); }
  $clear(): void { this.str = null; this.key_category = 0; this.key_output_func = 0; this.val_category = 0; this.val_output_func = 0; this.unique_check.$zero(); }
  static at(p: JsonAggState, i: number): JsonAggState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["str", 0, "ptr", 0], ["key_category", 8, "e32", 0], ["key_output_func", 12, "u32", 0], ["val_category", 16, "e32", 0], ["val_output_func", 20, "u32", 0], ["unique_check", 24, "obj", 0, () => JsonUniqueBuilderState]];
}

/** For error reports. */
const $c = 'json.c';

// Support for fast key uniqueness checking.
//
// We maintain a hash table of used keys in JSON objects for fast detection
// of duplicates.

// Common context for key uniqueness check

// hash table for key names

// Hash entry for JsonUniqueCheckState

// Stack element for key uniqueness check during JSON parsing

// Context struct for key uniqueness check during JSON parsing

// Context struct for key uniqueness check during JSON building

// unique check

// skipped keys with NULL values

// context for saving skipped keys

// State struct for JSON aggregation

/** Input. */
export function json_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const json: Ptr = DatumGetCString(fcinfo.args[0].value);
  const result: Ptr = cstring_to_text(json);
  const lex = new JsonLexContext();
  // validate it
  makeJsonLexContext(lex, result, false);
  if (!pg_parse_json_or_errsave(lex, nullSemAction, fcinfo.context)) {
    fcinfo.isnull = true;
    return 0;
  }
  // Internal representation is the same as text
  return result ?? 0;
}

/** Output. */
export function json_out(fcinfo: FunctionCallInfoBaseData): Datum {
  // we needn't detoast because text_to_cstring will handle that
  const txt: Datum = fcinfo.args[0].value;
  return CStringGetDatum(text_to_cstring(DatumGetPointer(txt)));
}

/** Binary send. */
export function json_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const t: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendtext(buf, VARDATA_ANY(t), VARSIZE_ANY_EXHDR(t) | 0);
  return pq_endtypsend(buf) ?? 0;
}

/** Binary receive. */
export function json_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let str: Ptr = null;
  const nbytes = [0];
  str = pq_getmsgtext(buf, buf.len - buf.cursor, nbytes);
  const lex = new JsonLexContext();
  // Validate it.
  makeJsonLexContextCstringLen(lex, str, nbytes[0], GetDatabaseEncoding(), false);
  pg_parse_json_or_errsave(lex, nullSemAction, null);
  return cstring_to_text_with_len(str, nbytes[0]) ?? 0;
}

/**
 * Turn a Datum into JSON text, appending the string to "result".
 *
 * tcategory and outfuncoid are from a previous call to json_categorize_type,
 * except that if is_null is true then they can be invalid.
 *
 * If key_scalar is true, the value is being printed as a key, so insist
 * it's of an acceptable type, and force it to be quoted.
 */
export function datum_to_json_internal(val: Datum, is_null: boolean, result: StringInfoData, tcategory: JsonTypeCategory, outfuncoid: Oid, key_scalar: boolean): void {
  let outputstr: Ptr = null;
  let jsontext: Ptr = null;
  let aclresult: AclResult = 0;
  check_stack_depth();
  // callers are expected to ensure that null keys are not passed in
  if (is_null) {
    appendBinaryStringInfo(result, $("null"), strlen($("null")) | 0);
    return;
  }
  if (key_scalar && (tcategory === JSONTYPE_ARRAY || tcategory === JSONTYPE_COMPOSITE || tcategory === JSONTYPE_JSON || tcategory === JSONTYPE_CAST)) {
    throw ereport(21, $c, 205, 'datum_to_json_internal')(errcode(50856066), errmsg("key value must be scalar, not array, composite, or json"));
  }
  switch (tcategory) {
    case JSONTYPE_ARRAY:
      array_to_json_internal(val, result, false);
      break;
    case JSONTYPE_COMPOSITE:
      composite_to_json(val, result, false);
      break;
    case JSONTYPE_BOOL:
      if (key_scalar) {
        appendStringInfoChar(result, 34 /* '"' */);
      }
      if (DatumGetBool(val)) {
        appendBinaryStringInfo(result, $("true"), strlen($("true")) | 0);
      } else {
        appendBinaryStringInfo(result, $("false"), strlen($("false")) | 0);
      }
      if (key_scalar) {
        appendStringInfoChar(result, 34 /* '"' */);
      }
      break;
    case JSONTYPE_NUMERIC:
      outputstr = OidOutputFunctionCall(outfuncoid, val);
      // Don't quote a non-key if it's a valid JSON number (i.e., not
      // "Infinity", "-Infinity", or "NaN").  Since we know this is a
      // numeric data type's output, we simplify and open-code the
      // validation for better performance.
      if (!key_scalar && (outputstr.$m.i8[outputstr.$o] >= 48 /* '0' */ && outputstr.$m.i8[outputstr.$o] <= 57 /* '9' */ || outputstr.$m.i8[outputstr.$o] === 45 /* '-' */ && (outputstr.$m.i8[outputstr.$o + 1] >= 48 /* '0' */ && outputstr.$m.i8[outputstr.$o + 1] <= 57 /* '9' */))) {
        appendStringInfoString(result, outputstr);
      } else {
        appendStringInfoChar(result, 34 /* '"' */);
        appendStringInfoString(result, outputstr);
        appendStringInfoChar(result, 34 /* '"' */);
      }
      pfree(outputstr);
      break;
    case JSONTYPE_DATE:
      {
        const buf = newBytes(129);
        JsonEncodeDateTime(buf, val, DATEOID, null);
        appendStringInfoChar(result, 34 /* '"' */);
        appendStringInfoString(result, buf);
        appendStringInfoChar(result, 34 /* '"' */);
      }
      break;
    case JSONTYPE_TIMESTAMP:
      {
        const buf = newBytes(129);
        JsonEncodeDateTime(buf, val, TIMESTAMPOID, null);
        appendStringInfoChar(result, 34 /* '"' */);
        appendStringInfoString(result, buf);
        appendStringInfoChar(result, 34 /* '"' */);
      }
      break;
    case JSONTYPE_TIMESTAMPTZ:
      {
        const buf = newBytes(129);
        JsonEncodeDateTime(buf, val, TIMESTAMPTZOID, null);
        appendStringInfoChar(result, 34 /* '"' */);
        appendStringInfoString(result, buf);
        appendStringInfoChar(result, 34 /* '"' */);
      }
      break;
    case JSONTYPE_JSON:
      // JSON and JSONB output will already be escaped
      outputstr = OidOutputFunctionCall(outfuncoid, val);
      appendStringInfoString(result, outputstr);
      pfree(outputstr);
      break;
    case JSONTYPE_CAST:
      // outfuncoid refers to a cast function, not an output function
      aclresult = object_aclcheck(ProcedureRelationId, outfuncoid, GetUserId(), 128n);
      if (aclresult !== ACLCHECK_OK) {
        aclcheck_error(aclresult, OBJECT_FUNCTION, get_func_name(outfuncoid));
      }
      if (object_access_hook) {
        RunFunctionExecuteHook(outfuncoid);
      }
      jsontext = pg_detoast_datum_packed(DatumGetPointer(OidFunctionCall1Coll(outfuncoid, 0, val)));
      appendBinaryStringInfo(result, VARDATA_ANY(jsontext), VARSIZE_ANY_EXHDR(jsontext) | 0);
      pfree(jsontext);
      break;
    default:
      // special-case text types to save useless palloc/memcpy cycles
      if (outfuncoid === F_TEXTOUT || outfuncoid === F_VARCHAROUT || outfuncoid === F_BPCHAROUT) {
        escape_json_text(result, DatumGetPointer(val));
      } else {
        outputstr = OidOutputFunctionCall(outfuncoid, val);
        escape_json(result, outputstr);
        pfree(outputstr);
      }
      break;
  }
}

/**
 * Encode 'value' of datetime type 'typid' into JSON string in ISO format using
 * optionally preallocated buffer 'buf'.  Optional 'tzp' determines time-zone
 * offset (in seconds) in which we want to show timestamptz.
 */
export function JsonEncodeDateTime(buf: Ptr, value: Datum, typid: Oid, tzp: Arr<number>): Ptr {
  if (buf === null) {
    buf = palloc(MAXDATELEN + 1);
  }
  switch (typid) {
    case DATEOID:
      {
        let date: DateADT = 0;
        date = DatumGetDateADT(value);
        // Same as date_out(), but forcing DateStyle
        if (date === -2147483648 || date === 2147483647) {
          EncodeSpecialDate(date, buf);
        } else {
          const tm = new pg_tm();
          j2date(date + POSTGRES_EPOCH_JDATE, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
          EncodeDateOnly(tm, USE_XSD_DATES, buf);
        }
      }
      break;
    case TIMEOID:
      {
        const time: TimeADT = DatumGetTimeADT(value);
        const tt = new pg_tm();
        const tm: pg_tm = tt;
        const fsec = [0];
        // Same as time_out(), but forcing DateStyle
        time2tm(time, tm, fsec);
        EncodeTimeOnly(tm, fsec[0], false, 0, USE_XSD_DATES, buf);
      }
      break;
    case TIMETZOID:
      {
        const time: TimeTzADT = DatumGetTimeTzADTP(value);
        const tt = new pg_tm();
        const tm: pg_tm = tt;
        const fsec = [0];
        const tz = [0];
        // Same as timetz_out(), but forcing DateStyle
        timetz2tm(time, tm, fsec, tz);
        EncodeTimeOnly(tm, fsec[0], true, tz[0], USE_XSD_DATES, buf);
      }
      break;
    case TIMESTAMPOID:
      {
        let timestamp: Timestamp = 0n;
        const fsec = [0];
        timestamp = DatumGetTimestamp(value);
        // Same as timestamp_out(), but forcing DateStyle
        if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
          EncodeSpecialTimestamp(timestamp, buf);
        } else {
          const tm = new pg_tm();
          if (timestamp2tm(timestamp, null, tm, fsec, null, null) === 0) {
            EncodeDateTime(tm, fsec[0], false, 0, null, USE_XSD_DATES, buf);
          } else {
            throw ereport(21, $c, 382, 'JsonEncodeDateTime')(errcode(134217858), errmsg("timestamp out of range"));
          }
        }
      }
      break;
    case TIMESTAMPTZOID:
      {
        let timestamp: TimestampTz = 0n;
        const tz = [0];
        const fsec = [0];
        const tzn = [null] as Arr<Ptr>;
        timestamp = DatumGetTimestampTz(value);
        // If a time zone is specified, we apply the time-zone shift,
        // convert timestamptz to pg_tm as if it were without a time
        // zone, and then use the specified time zone for converting
        // the timestamp into a string.
        if (tzp) {
          tz[0] = tzp[0];
          timestamp = BigInt.asIntN(64, timestamp - BigInt.asIntN(64, BigInt(tz[0]) * 1000000n));
        }
        // Same as timestamptz_out(), but forcing DateStyle
        if (timestamp === -9223372036854775808n || timestamp === 9223372036854775807n) {
          EncodeSpecialTimestamp(timestamp, buf);
        } else {
          const tm = new pg_tm();
          if (timestamp2tm(timestamp, tzp ? null : tz, tm, fsec, tzp ? null : tzn, null) === 0) {
            if (tzp) {
              tm.tm_isdst = 1; // set time-zone presence flag
            }
            EncodeDateTime(tm, fsec[0], true, tz[0], tzn[0], USE_XSD_DATES, buf);
          } else {
            throw ereport(21, $c, 421, 'JsonEncodeDateTime')(errcode(134217858), errmsg("timestamp out of range"));
          }
        }
      }
      break;
    default:
      throw elog(21, $c, 427, 'JsonEncodeDateTime')("unknown jsonb value datetime type oid %u", typid);
      return null;
  }
  return buf;
}

/**
 * Process a single dimension of an array.
 * If it's the innermost dimension, output the values, otherwise call
 * ourselves recursively to process the next dimension.
 */
export function array_dim_to_json(result: StringInfoData, dim: number, ndims: number, dims: Arr<number>, vals: Arr<Datum>, nulls: Arr<boolean>, valcount: Arr<number>, tcategory: JsonTypeCategory, outfuncoid: Oid, use_line_feeds: boolean): void {
  let i: number = 0;
  let sep: Ptr = null;
  sep = use_line_feeds ? $(",\n ") : $(",");
  appendStringInfoChar(result, 91 /* '[' */);
  for (i = 1; i <= dims[dim]; i++) {
    if (i > 1) {
      appendStringInfoString(result, sep);
    }
    if (dim + 1 === ndims) {
      datum_to_json_internal(vals[valcount[0]], nulls[valcount[0]], result, tcategory, outfuncoid, false);
      valcount[0]++;
    } else {
      // Do we want line feeds on inner dimensions of arrays? For now
      // we'll say no.
      array_dim_to_json(result, dim + 1, ndims, dims, vals, nulls, valcount, tcategory, outfuncoid, false);
    }
  }
  appendStringInfoChar(result, 93 /* ']' */);
}

/** Turn an array into JSON. */
export function array_to_json_internal(array: Datum, result: StringInfoData, use_line_feeds: boolean): void {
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
    appendStringInfoString(result, $("[]"));
    return;
  }
  get_typlenbyvalalign(element_type, typlen, typbyval, typalign);
  json_categorize_type(element_type, false, tcategory, outfuncoid);
  deconstruct_array(v, element_type, typlen[0], typbyval[0], typalign.$m.i8[typalign.$o], elements, nulls, nitems);
  array_dim_to_json(result, 0, ndim, dim, elements[0], nulls[0], count, tcategory[0], outfuncoid[0], use_line_feeds);
  pfree(elements[0]);
  pfree(nulls[0]);
}

/**
 * Turn a composite / record into JSON.
 * Exported so COPY TO can use it.
 */
export function composite_to_json(composite: Datum, result: StringInfoData, use_line_feeds: boolean): void {
  // We can avoid expensive strlen() call by precalculating the separator length.
  const sep = use_line_feeds ? $(",\n ") : $(","), seplen = use_line_feeds ? 3 : 1;
  const td = DatumGetHeapTupleHeader(composite);
  // Extract rowtype info and find a tupdesc
  const tupdesc = lookup_rowtype_tupdesc(HeapTupleHeaderGetTypeId(td), HeapTupleHeaderGetTypMod(td)), natts = tupdesc.natts;
  // Build a temporary HeapTuple control structure
  const tuple = new HeapTupleData();
  tuple.t_len = HeapTupleHeaderGetDatumLength(td);
  tuple.t_data = td;
  const values = newArray<Datum>(natts, 0), nulls = newArray(natts, false), tcategory = [0], outfuncoid = [0];
  heap_deform_tuple(tuple, tupdesc, values, nulls);
  let needsep = false;
  appendStringInfoChar(result, 123 /* '{' */);
  for (let i = 0; i < natts; i++) {
    const att = TupleDescAttr(tupdesc, i);
    if (att.attisdropped) {
      continue;
    }
    if (needsep) {
      appendBinaryStringInfo(result, sep, seplen);
    }
    needsep = true;
    escape_json(result, att.attname.data);
    appendStringInfoChar(result, 58 /* ':' */);
    if (nulls[i]) {
      tcategory[0] = JSONTYPE_NULL;
      outfuncoid[0] = InvalidOid;
    } else {
      json_categorize_type(att.atttypid, false, tcategory, outfuncoid);
    }
    datum_to_json_internal(values[i], nulls[i], result, tcategory[0], outfuncoid[0], false);
  }
  appendStringInfoChar(result, 125 /* '}' */);
  if (tupdesc.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc);
  }
}

/**
 * Append JSON text for "val" to "result".
 *
 * This is just a thin wrapper around datum_to_json.  If the same type will be
 * printed many times, avoid using this; better to do the json_categorize_type
 * lookups only once.
 */
export function add_json(val: Datum, is_null: boolean, result: StringInfoData, val_type: Oid, key_scalar: boolean): void {
  const tcategory = [0];
  const outfuncoid = [0];
  if (val_type === InvalidOid) {
    throw ereport(21, $c, 619, 'add_json')(errcode(50856066), errmsg("could not determine input data type"));
  }
  if (is_null) {
    tcategory[0] = JSONTYPE_NULL;
    outfuncoid[0] = InvalidOid;
  } else {
    json_categorize_type(val_type, false, tcategory, outfuncoid);
  }
  datum_to_json_internal(val, is_null, result, tcategory[0], outfuncoid[0], key_scalar);
}

/** SQL function array_to_json(row) */
export function array_to_json(fcinfo: FunctionCallInfoBaseData): Datum {
  const array: Datum = fcinfo.args[0].value;
  const result = new StringInfoData();
  initStringInfo(result);
  array_to_json_internal(array, result, false);
  return cstring_to_text_with_len(result.data, result.len) ?? 0;
}

/** SQL function array_to_json(row, prettybool) */
export function array_to_json_pretty(fcinfo: FunctionCallInfoBaseData): Datum {
  const array: Datum = fcinfo.args[0].value;
  const use_line_feeds: boolean = DatumGetBool(fcinfo.args[1].value);
  const result = new StringInfoData();
  initStringInfo(result);
  array_to_json_internal(array, result, use_line_feeds);
  return cstring_to_text_with_len(result.data, result.len) ?? 0;
}

/** SQL function row_to_json(row) */
export function row_to_json(fcinfo: FunctionCallInfoBaseData): Datum {
  const array: Datum = fcinfo.args[0].value;
  const result = new StringInfoData();
  initStringInfo(result);
  composite_to_json(array, result, false);
  return cstring_to_text_with_len(result.data, result.len) ?? 0;
}

/** SQL function row_to_json(row, prettybool) */
export function row_to_json_pretty(fcinfo: FunctionCallInfoBaseData): Datum {
  const array: Datum = fcinfo.args[0].value;
  const use_line_feeds: boolean = DatumGetBool(fcinfo.args[1].value);
  const result = new StringInfoData();
  initStringInfo(result);
  composite_to_json(array, result, use_line_feeds);
  return cstring_to_text_with_len(result.data, result.len) ?? 0;
}

/**
 * Is the given type immutable when coming out of a JSON context?
 *
 * At present, datetimes are all considered mutable, because they
 * depend on timezone.  XXX we should also drill down into objects
 * and arrays, but do not.
 */
export function to_json_is_immutable(typoid: Oid): boolean {
  const tcategory = [0];
  const outfuncoid = [0];
  json_categorize_type(typoid, false, tcategory, outfuncoid);
  switch (tcategory[0]) {
    case JSONTYPE_BOOL:
    case JSONTYPE_JSON:
    case JSONTYPE_JSONB:
    case JSONTYPE_NULL:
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

/** SQL function to_json(anyvalue) */
export function to_json(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: Datum = fcinfo.args[0].value;
  const val_type: Oid = get_fn_expr_argtype(fcinfo.flinfo, 0);
  const tcategory = [0];
  const outfuncoid = [0];
  if (val_type === InvalidOid) {
    throw ereport(21, $c, 757, 'to_json')(errcode(50856066), errmsg("could not determine input data type"));
  }
  json_categorize_type(val_type, false, tcategory, outfuncoid);
  return datum_to_json(val, tcategory[0], outfuncoid[0]);
}

/**
 * Turn a Datum into JSON text.
 *
 * tcategory and outfuncoid are from a previous call to json_categorize_type.
 */
export function datum_to_json(val: Datum, tcategory: JsonTypeCategory, outfuncoid: Oid): Datum {
  const result = new StringInfoData();
  initStringInfo(result);
  datum_to_json_internal(val, false, result, tcategory, outfuncoid, false);
  return cstring_to_text_with_len(result.data, result.len) ?? 0;
}

/**
 * json_agg transition function
 *
 * aggregate input column as a json array value.
 */
export function json_agg_transfn_worker(fcinfo: FunctionCallInfoBaseData, absent_on_null: boolean): Datum {
  const aggcontext = [null] as Arr<MemoryContextData>;
  let oldcontext: MemoryContextData = null;
  let state_: JsonAggState = null;
  let val: Datum = 0;
  if (AggCheckCallContext(fcinfo, aggcontext) === 0) {
    // cannot be called directly because of internal-type argument
    throw elog(21, $c, 800, 'json_agg_transfn_worker')("json_agg_transfn called in non-aggregate context");
  }
  if (fcinfo.args[0].isnull) {
    const arg_type: Oid = get_fn_expr_argtype(fcinfo.flinfo, 1);
    if (arg_type === InvalidOid) {
      throw ereport(21, $c, 808, 'json_agg_transfn_worker')(errcode(50856066), errmsg("could not determine input data type"));
    }
    // Make this state object in a context where it will persist for the
    // duration of the aggregate call.  MemoryContextSwitchTo is only
    // needed the first time, as the StringInfo routines make sure they
    // use the right context to enlarge the object if necessary.
    oldcontext = MemoryContextSwitchTo(aggcontext[0]);
    state_ = new JsonAggState();
    state_.str = makeStringInfo();
    MemoryContextSwitchTo(oldcontext);
    appendStringInfoChar(state_.str, 91 /* '[' */);
    json_categorize_type(arg_type, false, state_.val_category$, state_.val_output_func$);
  } else {
    state_ = DatumGetPointer(fcinfo.args[0].value);
  }
  if (absent_on_null && fcinfo.args[1].isnull) {
    return state_ ?? 0;
  }
  if (state_.str.len > 1) {
    appendStringInfoString(state_.str, $(", "));
  }
  // fast path for NULLs
  if (fcinfo.args[1].isnull) {
    datum_to_json_internal(0, true, state_.str, JSONTYPE_NULL, InvalidOid, false);
    return state_ ?? 0;
  }
  val = fcinfo.args[1].value;
  // add some whitespace if structured type and not first item
  if (!fcinfo.args[0].isnull && state_.str.len > 1 && (state_.val_category === JSONTYPE_ARRAY || state_.val_category === JSONTYPE_COMPOSITE)) {
    appendStringInfoString(state_.str, $("\n "));
  }
  datum_to_json_internal(val, false, state_.str, state_.val_category, state_.val_output_func, false);
  // The transition type for json_agg() is declared to be "internal", which
  // is a pass-by-value type the same size as a pointer.  So we can safely
  // pass the JsonAggState pointer through nodeAgg.c's machinations.
  return state_ ?? 0;
}

/** json_agg aggregate function */
export function json_agg_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  return json_agg_transfn_worker(fcinfo, false);
}

/** json_agg_strict aggregate function */
export function json_agg_strict_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  return json_agg_transfn_worker(fcinfo, true);
}

/** json_agg final function */
export function json_agg_finalfn(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: JsonAggState = null;
  // cannot be called directly because of internal-type argument
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // NULL result for no rows in, as is standard with aggregates
  if (state_ === null) {
    fcinfo.isnull = true;
    return 0;
  }
  // Else return state with appropriate array terminator added
  return catenate_stringinfo_string(state_.str, $("]")) ?? 0;
}

/** Functions implementing hash table for key uniqueness check */
export function json_unique_hash(key: any, keysize: number): number {
  const entry: JsonUniqueHashEntry = key;
  let hash: number = hash_bytes_uint32(entry.object_id >>> 0);
  hash = (hash ^ hash_bytes(entry.key, entry.key_len)) >>> 0;
  return hash;
}

export function json_unique_hash_match(key1: any, key2: any, keysize: number): number {
  const entry1: JsonUniqueHashEntry = key1;
  const entry2: JsonUniqueHashEntry = key2;
  if (entry1.object_id !== entry2.object_id) {
    return entry1.object_id > entry2.object_id ? 1 : -1;
  }
  if (entry1.key_len !== entry2.key_len) {
    return entry1.key_len > entry2.key_len ? 1 : -1;
  }
  return strncmp(entry1.key, entry2.key, entry1.key_len);
}

/**
 * Uniqueness detection support.
 *
 * In order to detect uniqueness during building or parsing of a JSON
 * object, we maintain a hash table of key names already seen.
 */
export function json_unique_check_init(cxt: Arr<HTAB>): void {
  const ctl = new HASHCTL();
  ctl.keysize = JsonUniqueHashEntry.$size;
  ctl.entrysize = JsonUniqueHashEntry.$size, ctl.$entry = JsonUniqueHashEntry;
  ctl.hcxt = CurrentMemoryContext;
  ctl.hash = json_unique_hash;
  ctl.match = json_unique_hash_match;
  cxt[0] = hash_create($("json object hashtable"), 32n, ctl, HASH_ELEM | HASH_CONTEXT | HASH_FUNCTION | HASH_COMPARE);
}

export function json_unique_builder_init(cxt: JsonUniqueBuilderState): void {
  json_unique_check_init(cxt.check$);
  cxt.mcxt = CurrentMemoryContext;
  cxt.skipped_keys.data = null;
}

export function json_unique_check_key(cxt: Arr<HTAB>, key: Ptr, object_id: number): boolean {
  const found = [false];
  const entry = new JsonUniqueHashEntry();
  entry.key = key;
  entry.key_len = strlen(key) | 0;
  entry.object_id = object_id;
  hash_search(cxt[0], entry, HASH_ENTER, found);
  return !found[0];
}

/**
 * On-demand initialization of a throwaway StringInfo.  This is used to
 * read a key name that we don't need to store in the output object, for
 * duplicate key detection when the value is NULL.
 */
export function json_unique_builder_get_throwawaybuf(cxt: JsonUniqueBuilderState): StringInfoData {
  const out: StringInfoData = cxt.skipped_keys;
  if (out.data === null) {
    const oldcxt: MemoryContextData = MemoryContextSwitchTo(cxt.mcxt);
    initStringInfo(out);
    MemoryContextSwitchTo(oldcxt);
  } else {
    // Just reset the string to empty
    out.len = 0;
  }
  return out;
}

/**
 * json_object_agg transition function.
 *
 * aggregate two input columns as a single json object value.
 */
export function json_object_agg_transfn_worker(fcinfo: FunctionCallInfoBaseData, absent_on_null: boolean, unique_keys: boolean): Datum {
  const aggcontext = [null] as Arr<MemoryContextData>;
  let oldcontext: MemoryContextData = null;
  let state_: JsonAggState = null;
  let out: StringInfoData = null;
  let arg: Datum = 0;
  let skip: boolean = false;
  let key_offset: number = 0;
  if (AggCheckCallContext(fcinfo, aggcontext) === 0) {
    // cannot be called directly because of internal-type argument
    throw elog(21, $c, 1027, 'json_object_agg_transfn_worker')("json_object_agg_transfn called in non-aggregate context");
  }
  if (fcinfo.args[0].isnull) {
    let arg_type: Oid = 0;
    // Make the StringInfo in a context where it will persist for the
    // duration of the aggregate call. Switching context is only needed
    // for this initial step, as the StringInfo and dynahash routines make
    // sure they use the right context to enlarge the object if necessary.
    oldcontext = MemoryContextSwitchTo(aggcontext[0]);
    state_ = new JsonAggState();
    state_.str = makeStringInfo();
    if (unique_keys) {
      json_unique_builder_init(state_.unique_check);
    } else {
      state_.unique_check.$zero();
    }
    MemoryContextSwitchTo(oldcontext);
    arg_type = get_fn_expr_argtype(fcinfo.flinfo, 1);
    if (arg_type === InvalidOid) {
      throw ereport(21, $c, 1052, 'json_object_agg_transfn_worker')(errcode(50856066), errmsg("could not determine data type for argument %d", 1));
    }
    json_categorize_type(arg_type, false, state_.key_category$, state_.key_output_func$);
    arg_type = get_fn_expr_argtype(fcinfo.flinfo, 2);
    if (arg_type === InvalidOid) {
      throw ereport(21, $c, 1062, 'json_object_agg_transfn_worker')(errcode(50856066), errmsg("could not determine data type for argument %d", 2));
    }
    json_categorize_type(arg_type, false, state_.val_category$, state_.val_output_func$);
    appendStringInfoString(state_.str, $("{ "));
  } else {
    state_ = DatumGetPointer(fcinfo.args[0].value);
  }
  // Note: since json_object_agg() is declared as taking type "any", the
  // parser will not do any type conversion on unknown-type literals (that
  // is, undecorated strings or NULLs).  Such values will arrive here as
  // type UNKNOWN, which fortunately does not matter to us, since
  // unknownout() works fine.
  if (fcinfo.args[1].isnull) {
    throw ereport(21, $c, 1085, 'json_object_agg_transfn_worker')(errcode(67108994), errmsg("null value not allowed for object key"));
  }
  // Skip null values if absent_on_null
  skip = absent_on_null && fcinfo.args[2].isnull;
  if (skip) {
    // We got a NULL value and we're not storing those; if we're not
    // testing key uniqueness, we're done.  If we are, use the throwaway
    // buffer to store the key name so that we can check it.
    if (!unique_keys) {
      return state_ ?? 0;
    }
    out = json_unique_builder_get_throwawaybuf(state_.unique_check);
  } else {
    out = state_.str;
    // Append comma delimiter only if we have already output some fields
    // after the initial string "{ ".
    if (out.len > 2) {
      appendStringInfoString(out, $(", "));
    }
  }
  arg = fcinfo.args[1].value;
  key_offset = out.len;
  datum_to_json_internal(arg, false, out, state_.key_category, state_.key_output_func, true);
  if (unique_keys) {
    // Copy the key first, instead of pointing into the buffer. It will be
    // added to the hash table, but the buffer may get reallocated as
    // we're appending more data to it. That would invalidate pointers to
    // keys in the current buffer.
    const key: Ptr = MemoryContextStrdup(aggcontext[0], out.data.$add(key_offset));
    if (!json_unique_check_key(state_.unique_check.check$, key, 0)) {
      throw ereport(21, $c, 1135, 'json_object_agg_transfn_worker')(errcode(786562), errmsg("duplicate JSON object key value: %s", key));
    }
    if (skip) {
      return state_ ?? 0;
    }
  }
  appendStringInfoString(state_.str, $(" : "));
  if (fcinfo.args[2].isnull) {
    arg = 0;
  } else {
    arg = fcinfo.args[2].value;
  }
  datum_to_json_internal(arg, fcinfo.args[2].isnull, state_.str, state_.val_category, state_.val_output_func, false);
  return state_ ?? 0;
}

/** json_object_agg aggregate function */
export function json_object_agg_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  return json_object_agg_transfn_worker(fcinfo, false, false);
}

/** json_object_agg_strict aggregate function */
export function json_object_agg_strict_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  return json_object_agg_transfn_worker(fcinfo, true, false);
}

/** json_object_agg_unique aggregate function */
export function json_object_agg_unique_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  return json_object_agg_transfn_worker(fcinfo, false, true);
}

/** json_object_agg_unique_strict aggregate function */
export function json_object_agg_unique_strict_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  return json_object_agg_transfn_worker(fcinfo, true, true);
}

/** json_object_agg final function. */
export function json_object_agg_finalfn(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: JsonAggState = null;
  // cannot be called directly because of internal-type argument
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // NULL result for no rows in, as is standard with aggregates
  if (state_ === null) {
    fcinfo.isnull = true;
    return 0;
  }
  // Else return state with appropriate object terminator added
  return catenate_stringinfo_string(state_.str, $(" }")) ?? 0;
}

/**
 * Helper function for aggregates: return given StringInfo's contents plus
 * specified trailing string, as a text datum.  We need this because aggregate
 * final functions are not allowed to modify the aggregate state.
 */
export function catenate_stringinfo_string(buffer: StringInfoData, addon: Ptr): Ptr {
  // custom version of cstring_to_text_with_len
  const buflen: number = buffer.len;
  const addlen: number = strlen(addon) | 0;
  const result: Ptr = palloc(buflen + addlen + VARHDRSZ);
  SET_VARSIZE(result, buflen + addlen + VARHDRSZ);
  memcpy(VARDATA(result), buffer.data, buflen);
  memcpy(VARDATA(result).$add(buflen), addon, addlen);
  return result;
}

export function json_build_object_worker(nargs: number, args: Arr<Datum>, nulls: Arr<boolean>, types: Arr<Oid>, absent_on_null: boolean, unique_keys: boolean): Datum {
  let i: number = 0;
  let sep: Ptr = $("");
  let result: StringInfoData = null;
  if (nargs % 2 !== 0) {
    throw ereport(21, $c, 1244, 'json_build_object_worker')(errcode(50856066), errmsg("argument list must have even number of elements"), errhint("The arguments of %s must consist of alternating keys and values.", "json_build_object()"));
  }
  // translator: %s is a SQL function name
  result = makeStringInfo();
  appendStringInfoChar(result, 123 /* '{' */);
  const unique_check = new JsonUniqueBuilderState();
  if (unique_keys) {
    json_unique_builder_init(unique_check);
  }
  for (i = 0; i < nargs; i += 2) {
    let out: StringInfoData = null;
    let skip: boolean = false;
    let key_offset: number = 0;
    // Skip null values if absent_on_null
    skip = absent_on_null && nulls[i + 1];
    if (skip) {
      // If key uniqueness check is needed we must save skipped keys
      if (!unique_keys) {
        continue;
      }
      out = json_unique_builder_get_throwawaybuf(unique_check);
    } else {
      appendStringInfoString(result, sep);
      sep = $(", ");
      out = result;
    }
    // process key
    if (nulls[i]) {
      throw ereport(21, $c, 1284, 'json_build_object_worker')(errcode(67108994), errmsg("null value not allowed for object key"));
    }
    // save key offset before appending it
    key_offset = out.len;
    add_json(args[i], false, out, types[i], true);
    if (unique_keys) {
      // check key uniqueness after key appending
      //
      // Copy the key first, instead of pointing into the buffer. It
      // will be added to the hash table, but the buffer may get
      // reallocated as we're appending more data to it. That would
      // invalidate pointers to keys in the current buffer.
      const key: Ptr = pstrdup(out.data.$add(key_offset));
      if (!json_unique_check_key(unique_check.check$, key, 0)) {
        throw ereport(21, $c, 1306, 'json_build_object_worker')(errcode(786562), errmsg("duplicate JSON object key value: %s", key));
      }
      if (skip) {
        continue;
      }
    }
    appendStringInfoString(result, $(" : "));
    // process value
    add_json(args[i + 1], nulls[i + 1], result, types[i + 1], false);
  }
  appendStringInfoChar(result, 125 /* '}' */);
  return cstring_to_text_with_len(result.data, result.len) ?? 0;
}

/** SQL function json_build_object(variadic "any") */
export function json_build_object(fcinfo: FunctionCallInfoBaseData): Datum {
  const args = [null] as Arr<Arr<Datum>>;
  const nulls = [null] as Arr<Arr<boolean>>;
  const types = [null] as Arr<Arr<Oid>>;
  // build argument values to build the object
  const nargs: number = extract_variadic_args(fcinfo, 0, true, args, types, nulls);
  if (nargs < 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return json_build_object_worker(nargs, args[0], nulls[0], types[0], false, false);
}

/** degenerate case of json_build_object where it gets 0 arguments. */
export function json_build_object_noargs(fcinfo: FunctionCallInfoBaseData): Datum {
  return cstring_to_text_with_len($("{}"), 2) ?? 0;
}

export function json_build_array_worker(nargs: number, args: Arr<Datum>, nulls: Arr<boolean>, types: Arr<Oid>, absent_on_null: boolean): Datum {
  let i: number = 0;
  let sep: Ptr = $("");
  const result = new StringInfoData();
  initStringInfo(result);
  appendStringInfoChar(result, 91 /* '[' */);
  for (i = 0; i < nargs; i++) {
    if (absent_on_null && nulls[i]) {
      continue;
    }
    appendStringInfoString(result, sep);
    sep = $(", ");
    add_json(args[i], nulls[i], result, types[i], false);
  }
  appendStringInfoChar(result, 93 /* ']' */);
  return cstring_to_text_with_len(result.data, result.len) ?? 0;
}

/** SQL function json_build_array(variadic "any") */
export function json_build_array(fcinfo: FunctionCallInfoBaseData): Datum {
  const args = [null] as Arr<Arr<Datum>>;
  const nulls = [null] as Arr<Arr<boolean>>;
  const types = [null] as Arr<Arr<Oid>>;
  // build argument values to build the object
  const nargs: number = extract_variadic_args(fcinfo, 0, true, args, types, nulls);
  if (nargs < 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return json_build_array_worker(nargs, args[0], nulls[0], types[0], false);
}

/** degenerate case of json_build_array where it gets 0 arguments. */
export function json_build_array_noargs(fcinfo: FunctionCallInfoBaseData): Datum {
  return cstring_to_text_with_len($("[]"), 2) ?? 0;
}

/**
 * SQL function json_object(text[])
 *
 * take a one or two dimensional array of text as key/value pairs
 * for a json object.
 */
export function json_object(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const ndims: number = in_array.ndim;
  const in_datums = [null] as Arr<Arr<Datum>>;
  const in_nulls = [null] as Arr<Arr<boolean>>;
  const in_count = [0];
  let count: number = 0;
  let i: number = 0;
  let rval: Ptr = null;
  switch (ndims) {
    case 0:
      return cstring_to_text($("{}")) ?? 0;
      break;
    case 1:
      if (readI32(in_array.$add(ArrayType.$size)) % 2) {
        throw ereport(21, $c, 1437, 'json_object')(errcode(352845954), errmsg("array must have even number of elements"));
      }
      break;
    case 2:
      if (arrAt(in_array.$add(ArrayType.$size), "i32")[1] !== 2) {
        throw ereport(21, $c, 1444, 'json_object')(errcode(352845954), errmsg("array must have two columns"));
      }
      break;
    default:
      throw ereport(21, $c, 1450, 'json_object')(errcode(352845954), errmsg("wrong number of array subscripts"));
  }
  deconstruct_array_builtin(in_array, TEXTOID, in_datums, in_nulls, in_count);
  count = Math.trunc(in_count[0] / 2);
  const result = new StringInfoData();
  initStringInfo(result);
  appendStringInfoChar(result, 123 /* '{' */);
  for (i = 0; i < count; ++i) {
    if (in_nulls[0][i * 2]) {
      throw ereport(21, $c, 1466, 'json_object')(errcode(67108994), errmsg("null value not allowed for object key"));
    }
    if (i > 0) {
      appendStringInfoString(result, $(", "));
    }
    escape_json_text(result, DatumGetPointer(in_datums[0][i * 2]));
    appendStringInfoString(result, $(" : "));
    if (in_nulls[0][i * 2 + 1]) {
      appendStringInfoString(result, $("null"));
    } else {
      escape_json_text(result, DatumGetPointer(in_datums[0][i * 2 + 1]));
    }
  }
  appendStringInfoChar(result, 125 /* '}' */);
  pfree(in_datums[0]);
  pfree(in_nulls[0]);
  rval = cstring_to_text_with_len(result.data, result.len);
  pfree(result.data);
  return rval ?? 0;
}

/**
 * SQL function json_object(text[], text[])
 *
 * take separate key and value arrays of text to construct a json object
 * pairwise.
 */
export function json_object_two_arg(fcinfo: FunctionCallInfoBaseData): Datum {
  const key_array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const val_array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  const nkdims: number = key_array.ndim;
  const nvdims: number = val_array.ndim;
  const key_datums = [null] as Arr<Arr<Datum>>;
  const val_datums = [null] as Arr<Arr<Datum>>;
  const key_nulls = [null] as Arr<Arr<boolean>>;
  const val_nulls = [null] as Arr<Arr<boolean>>;
  const key_count = [0];
  const val_count = [0];
  let i: number = 0;
  let rval: Ptr = null;
  if (nkdims > 1 || nkdims !== nvdims) {
    throw ereport(21, $c, 1518, 'json_object_two_arg')(errcode(352845954), errmsg("wrong number of array subscripts"));
  }
  if (nkdims === 0) {
    return cstring_to_text($("{}")) ?? 0;
  }
  deconstruct_array_builtin(key_array, TEXTOID, key_datums, key_nulls, key_count);
  deconstruct_array_builtin(val_array, TEXTOID, val_datums, val_nulls, val_count);
  if (key_count[0] !== val_count[0]) {
    throw ereport(21, $c, 1529, 'json_object_two_arg')(errcode(352845954), errmsg("mismatched array dimensions"));
  }
  const result = new StringInfoData();
  initStringInfo(result);
  appendStringInfoChar(result, 123 /* '{' */);
  for (i = 0; i < key_count[0]; ++i) {
    if (key_nulls[0][i]) {
      throw ereport(21, $c, 1540, 'json_object_two_arg')(errcode(67108994), errmsg("null value not allowed for object key"));
    }
    if (i > 0) {
      appendStringInfoString(result, $(", "));
    }
    escape_json_text(result, DatumGetPointer(key_datums[0][i]));
    appendStringInfoString(result, $(" : "));
    if (val_nulls[0][i]) {
      appendStringInfoString(result, $("null"));
    } else {
      escape_json_text(result, DatumGetPointer(val_datums[0][i]));
    }
  }
  appendStringInfoChar(result, 125 /* '}' */);
  pfree(key_datums[0]);
  pfree(key_nulls[0]);
  pfree(val_datums[0]);
  pfree(val_nulls[0]);
  rval = cstring_to_text_with_len(result.data, result.len);
  pfree(result.data);
  return rval ?? 0;
}

/**
 * escape_json_char
 *   Inline helper function for escape_json* functions
 */
export function escape_json_char(buf: StringInfoData, c: number): void {
  switch (c) {
    case 8 /* \x8 */:
      appendStringInfoString(buf, $("\\b"));
      break;
    case 12 /* \xc */:
      appendStringInfoString(buf, $("\\f"));
      break;
    case 10 /* \xa */:
      appendStringInfoString(buf, $("\\n"));
      break;
    case 13 /* \xd */:
      appendStringInfoString(buf, $("\\r"));
      break;
    case 9 /* \x9 */:
      appendStringInfoString(buf, $("\\t"));
      break;
    case 34 /* '"' */:
      appendStringInfoString(buf, $("\\\""));
      break;
    case 92 /* '\' */:
      appendStringInfoString(buf, $("\\\\"));
      break;
    default:
      if ((c & 0xff) < 32 /* ' ' */) {
        appendStringInfo(buf, "\\u%04x", c);
      } else {
        buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, c) : (buf.data.$put(buf.len, c), buf.data.$put(++buf.len, 0 /* \x0 */));
      }
      break;
  }
}

/**
 * escape_json
 *   Produce a JSON string literal, properly escaping the NUL-terminated
 *   cstring.
 */
export function escape_json(buf: StringInfoData, str_in: Ptr): void {
  escape_json_with_len(buf, str_in, strlen(str_in));
}

// Define the number of bytes that escape_json_with_len will look ahead in the
// input string before flushing the input string to the destination buffer.
// Looking ahead too far could result in cachelines being evicted that will
// need to be reloaded in order to perform the appendBinaryStringInfo call.
// Smaller values will result in a larger number of calls to
// appendBinaryStringInfo and introduce additional function call overhead.
// Values larger than the size of L1d cache will likely result in worse
// performance.

/**
 * escape_json_with_len
 *   Produce a JSON string literal, properly escaping the possibly not
 *   NUL-terminated characters in 'str'.  'len' defines the number of bytes
 *   from 'str' to process.
 */
export function escape_json_with_len(buf: StringInfoData, str: Ptr, len: number): void {
  enlargeStringInfo(buf, len + 2);
  appendStringInfoChar(buf, 34);
  const m = str.$m, u = m.u8, end = str.$o + len;
  let from = str.$o;
  for (let o = from; o < end; o++) {
    const c = u[o];
    if (c < 32 || c === 34 || c === 92) {
      // what lies before the character that needs an escape goes in one piece
      if (o > from) {
        appendBinaryStringInfo(buf, new Ptr(m, from), o - from);
      }
      escape_json_char(buf, c);
      from = o + 1;
    }
  }
  if (end > from) {
    appendBinaryStringInfo(buf, new Ptr(m, from), end - from);
  }
  appendStringInfoChar(buf, 34);
}

/**
 * escape_json_text
 *   Append 'txt' onto 'buf' and escape using escape_json_with_len.
 *
 * This is more efficient than calling text_to_cstring and appending the
 * result as that could require an additional palloc and memcpy.
 */
export function escape_json_text(buf: StringInfoData, txt: Ptr): void {
  // must cast away the const, unfortunately
  const tunpacked: Ptr = pg_detoast_datum_packed(txt);
  const len: number = VARSIZE_ANY_EXHDR(tunpacked) | 0;
  let str: Ptr = null;
  str = VARDATA_ANY(tunpacked);
  escape_json_with_len(buf, str, len);
  // pfree any detoasted values
  if (!samePtr(tunpacked, txt)) {
    pfree(tunpacked);
  }
}

/** Semantic actions for key uniqueness check */
export function json_unique_object_start(_state: any): JsonParseErrorType {
  const state_: JsonUniqueParsingState = _state;
  let entry: JsonUniqueStackEntry = null;
  if (!state_.unique) {
    return JSON_SUCCESS;
  }
  // push object entry to stack
  entry = new JsonUniqueStackEntry();
  entry.object_id = state_.id_counter++;
  entry.parent = state_.stack;
  state_.stack = entry;
  return JSON_SUCCESS;
}

export function json_unique_object_end(_state: any): JsonParseErrorType {
  const state_: JsonUniqueParsingState = _state;
  let entry: JsonUniqueStackEntry = null;
  if (!state_.unique) {
    return JSON_SUCCESS;
  }
  entry = state_.stack;
  state_.stack = entry.parent; // pop object from stack
  pfree(entry);
  return JSON_SUCCESS;
}

export function json_unique_object_field_start(_state: any, field: Ptr, isnull: boolean): JsonParseErrorType {
  const state_: JsonUniqueParsingState = _state;
  let entry: JsonUniqueStackEntry = null;
  if (!state_.unique) {
    return JSON_SUCCESS;
  }
  // find key collision in the current object
  if (json_unique_check_key(state_.check$, field, state_.stack.object_id)) {
    return JSON_SUCCESS;
  }
  state_.unique = false;
  // pop all objects entries
  while (entry = state_.stack) {
    state_.stack = entry.parent;
    pfree(entry);
  }
  return JSON_SUCCESS;
}

/** Validate JSON text and additionally check key uniqueness */
export function json_validate(json: Ptr, check_unique_keys: boolean, throw_error: boolean): boolean {
  let result: JsonParseErrorType = 0;
  const lex = new JsonLexContext();
  makeJsonLexContext(lex, json, check_unique_keys);
  const state_ = new JsonUniqueParsingState();
  const uniqueSemAction = new JsonSemAction();
  if (check_unique_keys) {
    state_.lex = lex;
    state_.stack = null;
    state_.id_counter = 0;
    state_.unique = true;
    json_unique_check_init(state_.check$);
    uniqueSemAction.semstate = state_;
    uniqueSemAction.object_start = json_unique_object_start;
    uniqueSemAction.object_field_start = json_unique_object_field_start;
    uniqueSemAction.object_end = json_unique_object_end;
  }
  result = pg_parse_json(lex, check_unique_keys ? uniqueSemAction : nullSemAction);
  if (result !== JSON_SUCCESS) {
    if (throw_error) {
      json_errsave_error(result, lex, null);
    }
    return false; // invalid json
  }
  if (check_unique_keys && !state_.unique) {
    if (throw_error) {
      throw ereport(21, $c, 1859, 'json_validate')(errcode(786562), errmsg("duplicate JSON object key value"));
    }
    return false; // not unique keys
  }
  if (check_unique_keys) {
    freeJsonLexContext(lex);
  }
  return true; // ok
}

/**
 * SQL function json_typeof(json) -> text
 *
 * Returns the type of the outermost JSON value as TEXT.  Possible types are
 * "object", "array", "string", "number", "boolean", and "null".
 *
 * Performs a single call to json_lex() to get the first token of the supplied
 * value.  This initial token uniquely determines the value's type.  As our
 * input must already have been validated by json_in() or json_recv(), the
 * initial token should never be JSON_TOKEN_OBJECT_END, JSON_TOKEN_ARRAY_END,
 * JSON_TOKEN_COLON, JSON_TOKEN_COMMA, or JSON_TOKEN_END.
 */
export function json_typeof(fcinfo: FunctionCallInfoBaseData): Datum {
  const json: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let type: Ptr = null;
  let result: JsonParseErrorType = 0;
  const lex = new JsonLexContext();
  // Lex exactly one token from the input and check its type.
  makeJsonLexContext(lex, json, false);
  result = json_lex(lex);
  if (result !== JSON_SUCCESS) {
    json_errsave_error(result, lex, null);
  }
  switch (lex.token_type) {
    case JSON_TOKEN_OBJECT_START:
      type = $("object");
      break;
    case JSON_TOKEN_ARRAY_START:
      type = $("array");
      break;
    case JSON_TOKEN_STRING:
      type = $("string");
      break;
    case JSON_TOKEN_NUMBER:
      type = $("number");
      break;
    case JSON_TOKEN_TRUE:
    case JSON_TOKEN_FALSE:
      type = $("boolean");
      break;
    case JSON_TOKEN_NULL:
      type = $("null");
      break;
    default:
      throw elog(21, $c, 1920, 'json_typeof')("unexpected json token: %d", lex.token_type);
  }
  return cstring_to_text(type) ?? 0;
}

// test_saslprep.c
//   Test harness for the SASLprep implementation.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_saslprep/test_saslprep.c
import { heap_form_tuple } from '../../backend/access/common/heaptuple.ts';
import { cstring_to_text } from '../../backend/utils/adt/varlena.ts';
import { pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { end_MultiFuncCall, get_call_result_type, init_MultiFuncCall, per_MultiFuncCall } from '../../backend/utils/fmgr/funcapi.ts';
import { pg_saslprep } from '../../common/saslprep.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { SASLPREP_INVALID_UTF8, SASLPREP_OOM, SASLPREP_PROHIBITED, SASLPREP_SUCCESS } from '../../include/common/saslprep.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { unicode_to_utf8, unicode_utf8len } from '../../include/mb/pg_wchar.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../include/nodes/execnodes.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, charArray, elemAt, fillAs, memcpy, newArray, newBytes, padArray, struct, structArray } from '../../runtime/c.ts';
import { DatumGetPointer, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { palloc, palloc0, pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { pg_saslprep_rc } from '../../include/common/saslprep.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { FuncCallContext } from '../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';

export const PG_UTF8_TEST_RANGES_LEN = 9;

/** Context structure for set-returning function with ranges */
export class pg_saslprep_test_context extends Struct {
  current_range: number = 0;
  current_codepoint: number = 0;
  $copy(s: any): void { this.current_range = s.current_range; this.current_codepoint = s.current_codepoint; }
  $clear(): void { this.current_range = 0; this.current_codepoint = 0; }
  static at(p: pg_saslprep_test_context, i: number): pg_saslprep_test_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["current_range", 0, "i32", 0], ["current_codepoint", 4, "u32", 0]];
}

/** UTF-8 code point ranges. */
export class pg_utf8_codepoint_range extends Struct {
  start_codepoint: number = 0;
  end_codepoint: number = 0;
  $copy(s: any): void { this.start_codepoint = s.start_codepoint; this.end_codepoint = s.end_codepoint; }
  $clear(): void { this.start_codepoint = 0; this.end_codepoint = 0; }
  static at(p: pg_utf8_codepoint_range, i: number): pg_utf8_codepoint_range { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["start_codepoint", 0, "u32", 0], ["end_codepoint", 4, "u32", 0]];
}

/** For error reports. */
const $c = 'test_saslprep.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

export function saslprep_status_to_text(rc: pg_saslprep_rc): Ptr {
  let status: Ptr = $("???");
  switch (rc | 0) {
    case SASLPREP_OOM:
      status = $("OOM");
      break;
    case SASLPREP_SUCCESS:
      status = $("SUCCESS");
      break;
    case SASLPREP_INVALID_UTF8:
      status = $("INVALID_UTF8");
      break;
    case SASLPREP_PROHIBITED:
      status = $("PROHIBITED");
      break;
  }
  return status;
}

/**
 * Simple function to test SASLprep with arbitrary bytes as input.
 *
 * This takes a bytea in input, returning in output the generating data as
 * bytea with the status returned by pg_saslprep().
 */
let pg_finfo_test_saslprep$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_saslprep(): Pg_finfo_record {
  return pg_finfo_test_saslprep$my_finfo;
}

export function test_saslprep(fcinfo: FunctionCallInfoBaseData): Datum {
  const string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let src: Ptr = null;
  let src_len: number = 0;
  let input_data: Ptr = null;
  const result = [null] as Arr<Ptr>;
  let result_len: number = 0;
  let result_bytea: Ptr = null;
  let status: Ptr = null;
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  const tupdesc = [null] as Arr<TupleDescData>;
  let rc: pg_saslprep_rc = 0;
  // determine result type
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 75, 'test_saslprep')("return type must be a row type");
  }
  values = newArray<Datum>(tupdesc[0].natts, 0);
  nulls = newArray(tupdesc[0].natts, false);
  src_len = VARSIZE_ANY_EXHDR(string);
  src = VARDATA_ANY(string);
  // Copy the input given, to make SASLprep() act on a sanitized string.
  input_data = palloc0(src_len + 1);
  memcpy(input_data, src, src_len);
  input_data.$m.i8[input_data.$o + src_len] = 0 /* \x0 */;
  rc = pg_saslprep(input_data, result);
  status = saslprep_status_to_text(rc);
  if (result[0]) {
    result_len = strlen(result[0]);
    result_bytea = palloc(result_len + VARHDRSZ);
    SET_VARSIZE(result_bytea, result_len + VARHDRSZ);
    memcpy(VARDATA(result_bytea), result[0], result_len);
    values[0] = result_bytea ?? 0;
  } else {
    nulls[0] = true;
  }
  values[1] = cstring_to_text(status) ?? 0;
  return HeapTupleGetDatum(heap_form_tuple(tupdesc[0], values, nulls));
}

// Context structure for set-returning function with ranges
// UTF-8 code point ranges.
export const pg_utf8_test_ranges: pg_utf8_codepoint_range[] = structArray(pg_utf8_codepoint_range, 9, [{ start_codepoint: 0x0, end_codepoint: 0xd7ff }, { start_codepoint: 0xe000, end_codepoint: 0xffff }, { start_codepoint: 0x10000, end_codepoint: 0x1ffff }, { start_codepoint: 0x20000, end_codepoint: 0x2ffff }, { start_codepoint: 0x30000, end_codepoint: 0x3ffff }, { start_codepoint: 0x40000, end_codepoint: 0xdffff }, { start_codepoint: 0xe0000, end_codepoint: 0xeffff }, { start_codepoint: 0xf0000, end_codepoint: 0xfffff }, { start_codepoint: 0x100000, end_codepoint: 0x10ffff }]);

// 1, 2, 3 bytes

// Basic Multilingual Plane, before surrogates

// Basic Multilingual Plane, after surrogates

// 4 bytes

// Supplementary Multilingual Plane

// Supplementary Ideographic Plane

// Tertiary Ideographic Plane

// Unassigned planes

// Supplementary Special-purpose Plane

// Private Use Area A

// Private Use Area B

/**
 * test_saslprep_ranges
 *
 * Test SASLprep across various UTF-8 ranges.
 */
let pg_finfo_test_saslprep_ranges$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_saslprep_ranges(): Pg_finfo_record {
  return pg_finfo_test_saslprep_ranges$my_finfo;
}

export function test_saslprep_ranges(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let ctx: pg_saslprep_test_context = null;
  let tuple: HeapTupleData = null;
  let result: Datum = 0;
  // First call setup
  if (fcinfo.flinfo.fn_extra === null) {
    let oldcontext: MemoryContextData = null;
    const tupdesc = [null] as Arr<TupleDescData>;
    funcctx = init_MultiFuncCall(fcinfo);
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
      throw elog(21, $c, 167, 'test_saslprep_ranges')("return type must be a row type");
    }
    funcctx.tuple_desc = tupdesc[0];
    // Allocate context with range setup
    ctx = new pg_saslprep_test_context();
    ctx.current_range = 0;
    ctx.current_codepoint = pg_utf8_test_ranges[0].start_codepoint;
    funcctx.user_fctx = ctx;
    MemoryContextSwitchTo(oldcontext);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  ctx = funcctx.user_fctx;
  while (ctx.current_range < PG_UTF8_TEST_RANGES_LEN) {
    let codepoint: number = ctx.current_codepoint;
    const output = [null] as Arr<Ptr>;
    let rc: pg_saslprep_rc = 0;
    let utf8_len: number = 0;
    let status: Ptr = null;
    let input_bytea: Ptr = null;
    let output_bytea: Ptr = null;
    const range: pg_utf8_codepoint_range = pg_utf8_test_ranges[ctx.current_range];
    CHECK_FOR_INTERRUPTS();
    // Switch to next range if finished with the previous one
    if (ctx.current_codepoint > range.end_codepoint) {
      ctx.current_range++;
      if (ctx.current_range < PG_UTF8_TEST_RANGES_LEN) {
        ctx.current_codepoint = pg_utf8_test_ranges[ctx.current_range].start_codepoint;
      }
      continue;
    }
    codepoint = ctx.current_codepoint;
    // Convert code point to UTF-8
    utf8_len = unicode_utf8len(codepoint);
    if (utf8_len === 0) {
      ctx.current_codepoint = (ctx.current_codepoint + 1) >>> 0;
      continue;
    }
    const utf8_buf = newBytes(5);
    unicode_to_utf8(codepoint, utf8_buf);
    const input_str = newBytes(6);
    // Create null-terminated string
    memcpy(input_str, utf8_buf, utf8_len);
    input_str.$m.i8[input_str.$o + utf8_len] = 0 /* \x0 */;
    // Test with pg_saslprep
    rc = pg_saslprep(input_str, output);
    const nulls = padArray(newArray(4, false), [false]);
    // Prepare output values
    fillAs(nulls, "bool", 0, 4);
    const codepoint_str = newBytes(16);
    // codepoint as text U+XXXX format
    if (codepoint <= 0xffff) {
      pg_snprintf(codepoint_str, 16, "U+%04X", codepoint);
    } else {
      pg_snprintf(codepoint_str, 16, "U+%06X", codepoint);
    }
    const values = padArray(newArray<Datum>(4, 0), [0]);
    values[0] = cstring_to_text(codepoint_str) ?? 0;
    // status
    status = saslprep_status_to_text(rc);
    values[1] = cstring_to_text(status) ?? 0;
    // input_bytes
    input_bytea = palloc(VARHDRSZ + utf8_len);
    SET_VARSIZE(input_bytea, VARHDRSZ + utf8_len);
    memcpy(VARDATA(input_bytea), utf8_buf, utf8_len);
    values[2] = input_bytea ?? 0;
    // output_bytes
    if (output[0] !== null) {
      const output_len: number = strlen(output[0]) | 0;
      output_bytea = palloc(VARHDRSZ + output_len);
      SET_VARSIZE(output_bytea, VARHDRSZ + output_len);
      memcpy(VARDATA(output_bytea), output[0], output_len);
      values[3] = output_bytea ?? 0;
      pfree(output[0]);
    } else {
      nulls[3] = true;
      values[3] = 0;
    }
    // Build and return tuple
    tuple = heap_form_tuple(funcctx.tuple_desc, values, nulls);
    result = HeapTupleGetDatum(tuple);
    // Move to next code point
    ctx.current_codepoint = (ctx.current_codepoint + 1) >>> 0;
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return result;
    }
  }
  // All done
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

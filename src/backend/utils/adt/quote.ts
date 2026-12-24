// quote.c
//   Functions for quoting identifiers and literals
//
// Portions Copyright (c) 2000-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/quote.c
import { quote_identifier } from './ruleutils.ts';
import { cstring_to_text, text_to_cstring } from './varlena.ts';
import { DirectFunctionCall1Coll, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { ESCAPE_STRING_SYNTAX, VARHDRSZ } from '../../../include/c.ts';
import { $, Datum, Mem, Ptr, memOf, offOf, ptrTo } from '../../../runtime/c.ts';
import { DatumGetPointer, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { strlen } from '../../../runtime/libc.ts';
import { palloc } from '../../../runtime/memory.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';

/**
 * quote_ident -
 *   returns a properly quoted identifier
 */
export function quote_ident(fcinfo: FunctionCallInfoBaseData): Datum {
  const t: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let qstr: Ptr = null;
  let str: Ptr = null;
  str = text_to_cstring(t);
  qstr = quote_identifier(str);
  return cstring_to_text(qstr) ?? 0;
}

/**
 * quote_literal_internal -
 *   helper function for quote_literal and quote_literal_cstr
 *
 * NOTE: This must produce output that will work in old servers with
 * standard_conforming_strings = off.  It's used for example by
 * dblink, which may send the result to another server.
 */
export function quote_literal_internal(dst_in: Ptr, src_in: Ptr, len: number): number {
  let dst$ = memOf(dst_in), dst = offOf(dst_in);
  let src$ = memOf(src_in), src = offOf(src_in);
  let s$: Mem = null, s = 0;
  const savedst: Ptr = ptrTo(dst$, dst);
  for (s$ = src$, s = src; s < src + len; ptrTo(s$, s++)) {
    if (s$.i8[s] === 92 /* '\' */) {
      dst$.i8[dst++] = ESCAPE_STRING_SYNTAX;
      break;
    }
  }
  dst$.i8[dst++] = 39 /* ''' */;
  while (len-- > 0) {
    if (src$.i8[src] === 39 /* ''' */ || src$.i8[src] === 92 /* '\' */ && true) {
      dst$.i8[dst++] = src$.i8[src];
    }
    dst$.i8[dst++] = src$.i8[src++];
  }
  dst$.i8[dst++] = 39 /* ''' */;
  return dst - savedst.$o;
}

/**
 * quote_literal -
 *   returns a properly quoted literal
 */
export function quote_literal(fcinfo: FunctionCallInfoBaseData): Datum {
  const t: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let result: Ptr = null;
  let cp1: Ptr = null;
  let cp2: Ptr = null;
  let len: number = 0;
  len = VARSIZE_ANY_EXHDR(t) | 0;
  // We make a worst-case result area; wasting a little space is OK
  result = palloc(len * 2 + 3 + VARHDRSZ);
  cp1 = VARDATA_ANY(t);
  cp2 = VARDATA(result);
  SET_VARSIZE(result, VARHDRSZ + quote_literal_internal(cp2, cp1, len));
  return result ?? 0;
}

/**
 * quote_literal_cstr -
 *   returns a properly quoted literal
 */
export function quote_literal_cstr(rawstr: Ptr): Ptr {
  let result: Ptr = null;
  let len: number = 0;
  let newlen: number = 0;
  len = strlen(rawstr) | 0;
  // We make a worst-case result area; wasting a little space is OK
  result = palloc(len * 2 + 3 + 1);
  // doubling for every character if each one is
  // a quote
  // two outer quotes + possibly 'E' if needed
  // null terminator
  newlen = quote_literal_internal(result, rawstr, len) | 0;
  result.$m.i8[result.$o + newlen] = 0 /* \x0 */;
  return result;
}

/**
 * quote_nullable -
 *   Returns a properly quoted literal, with null values returned
 *   as the text string 'NULL'.
 */
export function quote_nullable(fcinfo: FunctionCallInfoBaseData): Datum {
  if (fcinfo.args[0].isnull) {
    return cstring_to_text($("NULL")) ?? 0;
  } else {
    return DirectFunctionCall1Coll(quote_literal, 0, fcinfo.args[0].value);
  }
}

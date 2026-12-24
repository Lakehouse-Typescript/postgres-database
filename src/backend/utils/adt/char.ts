// char.c
//   Functions for the built-in type "char" (not to be confused with
//   bpchar, which is the SQL CHAR(n) type).
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/char.c
import { pq_begintypsend, pq_endtypsend, pq_getmsgbyte } from '../../libpq/pqformat.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendbyte } from '../../../include/libpq/pqformat.inline.ts';
import { SCHAR_MAX, SCHAR_MIN } from '../../../include/system.ts';
import { Datum, Ptr, toInt8 } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, CharGetDatum, DatumGetCString, DatumGetChar, DatumGetInt32, DatumGetPointer, Int32GetDatum, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { errsave } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import { palloc } from '../../../runtime/memory.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';

/** For error reports. */
const $c = 'char.c';

// USER I/O ROUTINES                             *

/**
 *   charin      - converts "x" to 'x'
 *
 * This accepts the formats charout produces.  If we have multibyte input
 * that is not in the form '\ooo', then we take its first byte as the value
 * and silently discard the rest; this is a backwards-compatibility provision.
 */
export function charin(fcinfo: FunctionCallInfoBaseData): Datum {
  const ch: Ptr = DatumGetCString(fcinfo.args[0].value);
  if (strlen(ch) === 4 && ch.$m.i8[ch.$o] === 92 /* '\' */ && (ch.$m.i8[ch.$o + 1] >= 48 /* '0' */ && ch.$m.i8[ch.$o + 1] <= 55 /* '7' */) && (ch.$m.i8[ch.$o + 2] >= 48 /* '0' */ && ch.$m.i8[ch.$o + 2] <= 55 /* '7' */) && (ch.$m.i8[ch.$o + 3] >= 48 /* '0' */ && ch.$m.i8[ch.$o + 3] <= 55 /* '7' */)) {
    return CharGetDatum(toInt8(((ch.$m.i8[ch.$o + 1] & 0xff) - 48 /* '0' */ << 6) + ((ch.$m.i8[ch.$o + 2] & 0xff) - 48 /* '0' */ << 3) + ((ch.$m.i8[ch.$o + 3] & 0xff) - 48 /* '0' */)));
  }
  // This will do the right thing for a zero-length input string
  return CharGetDatum(ch.$m.i8[ch.$o]);
}

/**
 *   charout      - converts 'x' to "x"
 *
 * The possible output formats are:
 * 1. 0x00 is represented as an empty string.
 * 2. 0x01..0x7F are represented as a single ASCII byte.
 * 3. 0x80..0xFF are represented as \ooo (backslash and 3 octal digits).
 * Case 3 is meant to match the traditional "escape" format of bytea.
 */
export function charout(fcinfo: FunctionCallInfoBaseData): Datum {
  const ch: number = DatumGetChar(fcinfo.args[0].value);
  const result: Ptr = palloc(5);
  if (ch & 0xff & 0x80) {
    result.$m.i8[result.$o] = 92 /* '\' */;
    result.$m.i8[result.$o + 1] = toInt8(((ch & 0xff) >> 6) + 48 /* '0' */);
    result.$m.i8[result.$o + 2] = toInt8(((ch & 0xff) >> 3 & 7) + 48 /* '0' */);
    result.$m.i8[result.$o + 3] = toInt8((ch & 0xff & 7) + 48 /* '0' */);
    result.$m.i8[result.$o + 4] = 0 /* \x0 */;
  } else {
    // This produces acceptable results for 0x00 as well
    result.$m.i8[result.$o] = ch;
    result.$m.i8[result.$o + 1] = 0 /* \x0 */;
  }
  return CStringGetDatum(result);
}

/**
 *   charrecv      - converts external binary format to char
 *
 * The external representation is one byte, with no character set
 * conversion.  This is somewhat dubious, perhaps, but in many
 * cases people use char for a 1-byte binary type.
 */
export function charrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  return CharGetDatum(toInt8(pq_getmsgbyte(buf)));
}

/** charsend      - converts char to binary format */
export function charsend(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetChar(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendbyte(buf, arg1 & 0xff);
  return pq_endtypsend(buf) ?? 0;
}

// PUBLIC ROUTINES                             *

/**
 * NOTE: comparisons are done as though char is unsigned (uint8).
 * Conversions to and from integer are done as though char is signed (int8).
 *
 * You wanted consistency?
 */
export function chareq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetChar(fcinfo.args[0].value);
  const arg2: number = DatumGetChar(fcinfo.args[1].value);
  return BoolGetDatum(arg1 === arg2);
}

export function charne(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetChar(fcinfo.args[0].value);
  const arg2: number = DatumGetChar(fcinfo.args[1].value);
  return BoolGetDatum(arg1 !== arg2);
}

export function charlt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetChar(fcinfo.args[0].value);
  const arg2: number = DatumGetChar(fcinfo.args[1].value);
  return BoolGetDatum((arg1 & 0xff) < (arg2 & 0xff));
}

export function charle(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetChar(fcinfo.args[0].value);
  const arg2: number = DatumGetChar(fcinfo.args[1].value);
  return BoolGetDatum((arg1 & 0xff) <= (arg2 & 0xff));
}

export function chargt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetChar(fcinfo.args[0].value);
  const arg2: number = DatumGetChar(fcinfo.args[1].value);
  return BoolGetDatum((arg1 & 0xff) > (arg2 & 0xff));
}

export function charge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetChar(fcinfo.args[0].value);
  const arg2: number = DatumGetChar(fcinfo.args[1].value);
  return BoolGetDatum((arg1 & 0xff) >= (arg2 & 0xff));
}

export function chartoi4(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetChar(fcinfo.args[0].value);
  return Int32GetDatum(arg1);
}

export function i4tochar(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  if (arg1 < SCHAR_MIN || arg1 > SCHAR_MAX) {
    errsave(fcinfo.context, $c, 195, 'i4tochar')?.(errcode(50331778), errmsg("\"char\" out of range"));
    return 0;
  }
  return CharGetDatum(toInt8(arg1));
}

export function text_char(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const ch: Ptr = VARDATA_ANY(arg1);
  let result: number = 0;
  // Conversion rules are the same as in charin(), but here we need to
  // handle the empty-string case honestly.
  if (VARSIZE_ANY_EXHDR(arg1) === 4 && ch.$m.i8[ch.$o] === 92 /* '\' */ && (ch.$m.i8[ch.$o + 1] >= 48 /* '0' */ && ch.$m.i8[ch.$o + 1] <= 55 /* '7' */) && (ch.$m.i8[ch.$o + 2] >= 48 /* '0' */ && ch.$m.i8[ch.$o + 2] <= 55 /* '7' */) && (ch.$m.i8[ch.$o + 3] >= 48 /* '0' */ && ch.$m.i8[ch.$o + 3] <= 55 /* '7' */)) {
    result = toInt8(((ch.$m.i8[ch.$o + 1] & 0xff) - 48 /* '0' */ << 6) + ((ch.$m.i8[ch.$o + 2] & 0xff) - 48 /* '0' */ << 3) + ((ch.$m.i8[ch.$o + 3] & 0xff) - 48 /* '0' */));
  } else if (VARSIZE_ANY_EXHDR(arg1) > 0) {
    result = ch.$m.i8[ch.$o];
  } else {
    result = 0 /* \x0 */;
  }
  return CharGetDatum(result);
}

export function char_text(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetChar(fcinfo.args[0].value);
  const result: Ptr = palloc(VARHDRSZ + 4);
  // Conversion rules are the same as in charout(), but here we need to be
  // honest about converting 0x00 to an empty string.
  if (arg1 & 0xff & 0x80) {
    SET_VARSIZE(result, VARHDRSZ + 4);
    VARDATA(result).$put(0, 92 /* '\' */);
    VARDATA(result).$put(1, toInt8(((arg1 & 0xff) >> 6) + 48 /* '0' */));
    VARDATA(result).$put(2, toInt8(((arg1 & 0xff) >> 3 & 7) + 48 /* '0' */));
    VARDATA(result).$put(3, toInt8((arg1 & 0xff & 7) + 48 /* '0' */));
  } else if (arg1 !== 0 /* \x0 */) {
    SET_VARSIZE(result, VARHDRSZ + 1);
    VARDATA(result).$put(0, arg1);
  } else {
    SET_VARSIZE(result, VARHDRSZ);
  }
  return result ?? 0;
}

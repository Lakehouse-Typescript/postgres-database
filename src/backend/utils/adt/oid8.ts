// oid8.c
//   Functions for the built-in type Oid8
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/oid8.c
import { hashint8, hashint8extended } from '../../access/hash/hashfunc.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgint64 } from '../../libpq/pqformat.ts';
import { uint64in_subr } from './numutils.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendint64 } from '../../../include/libpq/pqformat.inline.ts';
import { $, Datum, Ptr, memcpy, newBytes } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetCString, DatumGetObjectId8, DatumGetPointer, ObjectId8GetDatum } from '../../../runtime/datum.ts';
import { palloc } from '../../../runtime/memory.ts';
import { pg_ulltoa_n } from '../../../runtime/text.ts';
import type { Oid8 } from '../../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';

/** USER I/O ROUTINES                             * */
export function oid8in(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: Ptr = DatumGetCString(fcinfo.args[0].value);
  let result: Oid8 = 0n;
  result = uint64in_subr(s, null, $("oid8"), fcinfo.context);
  return ObjectId8GetDatum(result);
}

export function oid8out(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: Oid8 = DatumGetObjectId8(fcinfo.args[0].value);
  let result: Ptr = null;
  let len: number = 0;
  const buf = newBytes(21);
  len = pg_ulltoa_n(val, buf) + 1;
  buf.$m.i8[buf.$o + (len - 1)] = 0 /* \x0 */;
  // Since the length is already known, we do a manual palloc() and memcpy()
  // to avoid the strlen() call that would otherwise be done in pstrdup().
  result = palloc(len);
  memcpy(result, buf, len);
  return CStringGetDatum(result);
}

/** oid8recv      - converts external binary format to oid8 */
export function oid8recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  return ObjectId8GetDatum(BigInt.asUintN(64, pq_getmsgint64(buf)));
}

/** oid8send      - converts oid8 to binary format */
export function oid8send(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Oid8 = DatumGetObjectId8(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint64(buf, arg1);
  return pq_endtypsend(buf) ?? 0;
}

/** PUBLIC ROUTINES                             * */
export function oid8eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Oid8 = DatumGetObjectId8(fcinfo.args[0].value);
  const arg2: Oid8 = DatumGetObjectId8(fcinfo.args[1].value);
  return BoolGetDatum(arg1 === arg2);
}

export function oid8ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Oid8 = DatumGetObjectId8(fcinfo.args[0].value);
  const arg2: Oid8 = DatumGetObjectId8(fcinfo.args[1].value);
  return BoolGetDatum(arg1 !== arg2);
}

export function oid8lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Oid8 = DatumGetObjectId8(fcinfo.args[0].value);
  const arg2: Oid8 = DatumGetObjectId8(fcinfo.args[1].value);
  return BoolGetDatum(arg1 < arg2);
}

export function oid8le(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Oid8 = DatumGetObjectId8(fcinfo.args[0].value);
  const arg2: Oid8 = DatumGetObjectId8(fcinfo.args[1].value);
  return BoolGetDatum(arg1 <= arg2);
}

export function oid8ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Oid8 = DatumGetObjectId8(fcinfo.args[0].value);
  const arg2: Oid8 = DatumGetObjectId8(fcinfo.args[1].value);
  return BoolGetDatum(arg1 >= arg2);
}

export function oid8gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Oid8 = DatumGetObjectId8(fcinfo.args[0].value);
  const arg2: Oid8 = DatumGetObjectId8(fcinfo.args[1].value);
  return BoolGetDatum(arg1 > arg2);
}

export function hashoid8(fcinfo: FunctionCallInfoBaseData): Datum {
  return hashint8(fcinfo);
}

export function hashoid8extended(fcinfo: FunctionCallInfoBaseData): Datum {
  return hashint8extended(fcinfo);
}

export function oid8larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Oid8 = DatumGetObjectId8(fcinfo.args[0].value);
  const arg2: Oid8 = DatumGetObjectId8(fcinfo.args[1].value);
  return ObjectId8GetDatum(arg1 > arg2 ? arg1 : arg2);
}

export function oid8smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Oid8 = DatumGetObjectId8(fcinfo.args[0].value);
  const arg2: Oid8 = DatumGetObjectId8(fcinfo.args[1].value);
  return ObjectId8GetDatum(arg1 < arg2 ? arg1 : arg2);
}

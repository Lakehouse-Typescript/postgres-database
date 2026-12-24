// pg_lsn.c
//   Operations for the pg_lsn datatype.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/adt/pg_lsn.c
import { hashint8, hashint8extended } from '../../access/hash/hashfunc.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgint64 } from '../../libpq/pqformat.ts';
import { numeric_add, numeric_in, numeric_is_nan, numeric_pg_lsn, numeric_sub } from './numeric.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall2Coll, DirectFunctionCall3Coll } from '../fmgr/fmgr.ts';
import { pstrdup } from '../mmgr/mcxt.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendint64 } from '../../../include/libpq/pqformat.inline.ts';
import { DatumGetNumeric, NumericGetDatum } from '../../../include/utils/numeric.inline.ts';
import { $, Datum, Layout, Ptr, Struct, elemAt, newBytes } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetCString, DatumGetPointer, DatumGetUInt64, Int32GetDatum, ObjectIdGetDatum, UInt64GetDatum } from '../../../runtime/datum.ts';
import { ereport, errsave } from '../../../runtime/error.ts';
import { strspn, strtoul } from '../../../runtime/libc.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { NumericData } from './numeric.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Node } from '../../../include/nodes/nodes.ts';

export const MAXPG_LSNCOMPONENT = 8;

/** For error reports. */
const $c = 'pg_lsn.c';

// Formatting and conversion routines.

/** Internal version of pg_lsn_in() with support for soft error reporting. */
export function pg_lsn_in_safe(str: Ptr, escontext: Node): bigint {
  let len1: number = 0;
  let len2: number = 0;
  let id: number = 0;
  let off: number = 0;
  let result: bigint = 0n;
  syntax_error: {
    // Sanity check input format.
    len1 = strspn(str, $("0123456789abcdefABCDEF")) | 0;
    if (len1 < 1 || len1 > MAXPG_LSNCOMPONENT || str.$m.i8[str.$o + len1] !== 47 /* \x2f */) {
      break syntax_error;
    }
    len2 = strspn(str.$add(len1 + 1), $("0123456789abcdefABCDEF")) | 0;
    if (len2 < 1 || len2 > MAXPG_LSNCOMPONENT || str.$m.i8[str.$o + (len1 + 1 + len2)] !== 0 /* \x0 */) {
      break syntax_error;
    }
    // Decode result.
    id = strtoul(str, null, 16) >>> 0;
    off = strtoul(str.$add(len1 + 1), null, 16) >>> 0;
    result = BigInt.asUintN(64, BigInt(id) << 32n) | BigInt(off);
    return result;
  }
  errsave(escontext, $c, 57, 'pg_lsn_in_safe')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "pg_lsn", str));
  return 0n;
}

export function pg_lsn_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  let result: bigint = 0n;
  result = pg_lsn_in_safe(str, fcinfo.context);
  return UInt64GetDatum(result);
}

export function pg_lsn_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const lsn: bigint = DatumGetUInt64(fcinfo.args[0].value);
  let result: Ptr = null;
  const buf = newBytes(18);
  pg_snprintf(buf, 18, "%X/%08X", Number(BigInt.asUintN(32, lsn >> 32n)), Number(BigInt.asUintN(32, lsn)));
  result = pstrdup(buf);
  return CStringGetDatum(result);
}

export function pg_lsn_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let result: bigint = 0n;
  result = BigInt.asUintN(64, pq_getmsgint64(buf));
  return UInt64GetDatum(result);
}

export function pg_lsn_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const lsn: bigint = DatumGetUInt64(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint64(buf, lsn);
  return pq_endtypsend(buf) ?? 0;
}

/** Operators for PostgreSQL LSNs */
export function pg_lsn_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const lsn1: bigint = DatumGetUInt64(fcinfo.args[0].value);
  const lsn2: bigint = DatumGetUInt64(fcinfo.args[1].value);
  return BoolGetDatum(lsn1 === lsn2);
}

export function pg_lsn_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const lsn1: bigint = DatumGetUInt64(fcinfo.args[0].value);
  const lsn2: bigint = DatumGetUInt64(fcinfo.args[1].value);
  return BoolGetDatum(lsn1 !== lsn2);
}

export function pg_lsn_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const lsn1: bigint = DatumGetUInt64(fcinfo.args[0].value);
  const lsn2: bigint = DatumGetUInt64(fcinfo.args[1].value);
  return BoolGetDatum(lsn1 < lsn2);
}

export function pg_lsn_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const lsn1: bigint = DatumGetUInt64(fcinfo.args[0].value);
  const lsn2: bigint = DatumGetUInt64(fcinfo.args[1].value);
  return BoolGetDatum(lsn1 > lsn2);
}

export function pg_lsn_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const lsn1: bigint = DatumGetUInt64(fcinfo.args[0].value);
  const lsn2: bigint = DatumGetUInt64(fcinfo.args[1].value);
  return BoolGetDatum(lsn1 <= lsn2);
}

export function pg_lsn_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const lsn1: bigint = DatumGetUInt64(fcinfo.args[0].value);
  const lsn2: bigint = DatumGetUInt64(fcinfo.args[1].value);
  return BoolGetDatum(lsn1 >= lsn2);
}

export function pg_lsn_larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const lsn1: bigint = DatumGetUInt64(fcinfo.args[0].value);
  const lsn2: bigint = DatumGetUInt64(fcinfo.args[1].value);
  return UInt64GetDatum(lsn1 > lsn2 ? lsn1 : lsn2);
}

export function pg_lsn_smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const lsn1: bigint = DatumGetUInt64(fcinfo.args[0].value);
  const lsn2: bigint = DatumGetUInt64(fcinfo.args[1].value);
  return UInt64GetDatum(lsn1 < lsn2 ? lsn1 : lsn2);
}

/** btree index opclass support */
export function pg_lsn_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: bigint = DatumGetUInt64(fcinfo.args[0].value);
  const b: bigint = DatumGetUInt64(fcinfo.args[1].value);
  if (a > b) {
    return Int32GetDatum(1);
  } else if (a === b) {
    return Int32GetDatum(0);
  } else {
    return Int32GetDatum(-1);
  }
}

/** hash index opclass support */
export function pg_lsn_hash(fcinfo: FunctionCallInfoBaseData): Datum {
  // We can use hashint8 directly
  return hashint8(fcinfo);
}

export function pg_lsn_hash_extended(fcinfo: FunctionCallInfoBaseData): Datum {
  return hashint8extended(fcinfo);
}

/** Arithmetic operators on PostgreSQL LSNs. */
export function pg_lsn_mi(fcinfo: FunctionCallInfoBaseData): Datum {
  const lsn1: bigint = DatumGetUInt64(fcinfo.args[0].value);
  const lsn2: bigint = DatumGetUInt64(fcinfo.args[1].value);
  let result: Datum = 0;
  const buf = newBytes(256);
  // Output could be as large as plus or minus 2^63 - 1.
  if (lsn1 < lsn2) {
    pg_snprintf(buf, 256, "-%lu", BigInt.asUintN(64, lsn2 - lsn1));
  } else {
    pg_snprintf(buf, 256, "%lu", BigInt.asUintN(64, lsn1 - lsn2));
  }
  // Convert to numeric.
  result = DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum(buf), ObjectIdGetDatum(0), Int32GetDatum(-1));
  return result;
}

/**
 * Add the number of bytes to pg_lsn, giving a new pg_lsn.
 * Must handle both positive and negative numbers of bytes.
 */
export function pg_lsn_pli(fcinfo: FunctionCallInfoBaseData): Datum {
  const lsn: bigint = DatumGetUInt64(fcinfo.args[0].value);
  const nbytes: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let num: Datum = 0;
  let res: Datum = 0;
  if (numeric_is_nan(nbytes)) {
    throw ereport(21, $c, 255, 'pg_lsn_pli')(errcode(1088), errmsg("cannot add NaN to pg_lsn"));
  }
  const buf = newBytes(32);
  // Convert to numeric
  pg_snprintf(buf, 32, "%lu", lsn);
  num = DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum(buf), ObjectIdGetDatum(0), Int32GetDatum(-1));
  // Add two numerics
  res = DirectFunctionCall2Coll(numeric_add, 0, num, NumericGetDatum(nbytes));
  // Convert to pg_lsn
  return DirectFunctionCall1Coll(numeric_pg_lsn, 0, res);
}

/**
 * Subtract the number of bytes from pg_lsn, giving a new pg_lsn.
 * Must handle both positive and negative numbers of bytes.
 */
export function pg_lsn_mii(fcinfo: FunctionCallInfoBaseData): Datum {
  const lsn: bigint = DatumGetUInt64(fcinfo.args[0].value);
  const nbytes: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let num: Datum = 0;
  let res: Datum = 0;
  if (numeric_is_nan(nbytes)) {
    throw ereport(21, $c, 289, 'pg_lsn_mii')(errcode(1088), errmsg("cannot subtract NaN from pg_lsn"));
  }
  const buf = newBytes(32);
  // Convert to numeric
  pg_snprintf(buf, 32, "%lu", lsn);
  num = DirectFunctionCall3Coll(numeric_in, 0, CStringGetDatum(buf), ObjectIdGetDatum(0), Int32GetDatum(-1));
  // Subtract two numerics
  res = DirectFunctionCall2Coll(numeric_sub, 0, num, NumericGetDatum(nbytes));
  // Convert to pg_lsn
  return DirectFunctionCall1Coll(numeric_pg_lsn, 0, res);
}

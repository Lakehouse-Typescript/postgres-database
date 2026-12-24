// xid.c
//   POSTGRES transaction identifier and command identifier datatypes.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/xid.c
import { hashint8, hashint8extended } from '../../access/hash/hashfunc.ts';
import { ReadNextMultiXactId } from '../../access/transam/multixact.ts';
import { GetStableLatestTransactionId } from '../../access/transam/xact.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgint, pq_getmsgint64 } from '../../libpq/pqformat.ts';
import { uint32in_subr, uint64in_subr } from './numutils.ts';
import { FullTransactionId } from '../../../include/access/transam.ts';
import { FullTransactionIdFromU64, TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { hash_uint32, hash_uint32_extended } from '../../../include/common/hashfn.inline.ts';
import { pg_cmp_u32 } from '../../../include/common/int.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendint32, pq_sendint64 } from '../../../include/libpq/pqformat.inline.ts';
import { DatumGetFullTransactionId, FullTransactionIdGetDatum } from '../../../include/utils/xid8.inline.ts';
import { $, Datum, Ptr, asArr, setPlain } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, CommandIdGetDatum, DatumGetCString, DatumGetCommandId, DatumGetInt64, DatumGetPointer, DatumGetTransactionId, Int32GetDatum, TransactionIdGetDatum } from '../../../runtime/datum.ts';
import { palloc } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { CommandId, MultiXactId, TransactionId } from '../../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';

export function xidin(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  let result: TransactionId = 0;
  result = uint32in_subr(str, null, $("xid"), fcinfo.context);
  return TransactionIdGetDatum(result);
}

export function xidout(fcinfo: FunctionCallInfoBaseData): Datum {
  const transactionId: TransactionId = DatumGetTransactionId(fcinfo.args[0].value);
  const result: Ptr = palloc(16);
  pg_snprintf(result, 16, "%u", transactionId);
  return CStringGetDatum(result);
}

/** xidrecv      - converts external binary format to xid */
export function xidrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  return TransactionIdGetDatum(pq_getmsgint(buf, 4));
}

/** xidsend      - converts xid to binary format */
export function xidsend(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: TransactionId = DatumGetTransactionId(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint32(buf, arg1);
  return pq_endtypsend(buf) ?? 0;
}

/** xideq      - are two xids equal? */
export function xideq(fcinfo: FunctionCallInfoBaseData): Datum {
  const xid1: TransactionId = DatumGetTransactionId(fcinfo.args[0].value);
  const xid2: TransactionId = DatumGetTransactionId(fcinfo.args[1].value);
  return BoolGetDatum(xid1 === xid2);
}

/** xidneq      - are two xids different? */
export function xidneq(fcinfo: FunctionCallInfoBaseData): Datum {
  const xid1: TransactionId = DatumGetTransactionId(fcinfo.args[0].value);
  const xid2: TransactionId = DatumGetTransactionId(fcinfo.args[1].value);
  return BoolGetDatum(xid1 !== xid2);
}

export function hashxid(fcinfo: FunctionCallInfoBaseData): Datum {
  return hash_uint32(DatumGetTransactionId(fcinfo.args[0].value));
}

export function hashxidextended(fcinfo: FunctionCallInfoBaseData): Datum {
  return hash_uint32_extended(DatumGetTransactionId(fcinfo.args[0].value), BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
}

/** xid_age      - compute age of an XID (relative to latest stable xid) */
export function xid_age(fcinfo: FunctionCallInfoBaseData): Datum {
  const xid: TransactionId = DatumGetTransactionId(fcinfo.args[0].value);
  const now: TransactionId = GetStableLatestTransactionId();
  // Permanent XIDs are always infinitely old
  if (!(xid >= 3)) {
    return Int32GetDatum(2147483647);
  }
  return Int32GetDatum((now - xid) >>> 0 | 0);
}

/** mxid_age      - compute age of a multi XID (relative to latest stable mxid) */
export function mxid_age(fcinfo: FunctionCallInfoBaseData): Datum {
  const xid: TransactionId = DatumGetTransactionId(fcinfo.args[0].value);
  const now: MultiXactId = ReadNextMultiXactId();
  if (xid === 0) {
    return Int32GetDatum(2147483647);
  }
  return Int32GetDatum((now - xid) >>> 0 | 0);
}

/**
 * xidComparator
 *   qsort comparison function for XIDs
 *
 * We can't use wraparound comparison for XIDs because that does not respect
 * the triangle inequality!  Any old sort order will do.
 */
export function xidComparator(arg1: any, arg2: any): number {
  const xid1: TransactionId = asArr(arg1, "u32")[0];
  const xid2: TransactionId = asArr(arg2, "u32")[0];
  return pg_cmp_u32(xid1, xid2);
}

/**
 * xidLogicalComparator
 *   qsort comparison function for XIDs
 *
 * This is used to compare only XIDs from the same epoch (e.g. for backends
 * running at the same time). So there must be only normal XIDs, so there's
 * no issue with triangle inequality.
 */
export function xidLogicalComparator(arg1: any, arg2: any): number {
  const xid1: TransactionId = asArr(arg1, "u32")[0];
  const xid2: TransactionId = asArr(arg2, "u32")[0];
  if (TransactionIdPrecedes(xid1, xid2)) {
    return -1;
  }
  if (TransactionIdPrecedes(xid2, xid1)) {
    return 1;
  }
  return 0;
}

export function xid8toxid(fcinfo: FunctionCallInfoBaseData): Datum {
  const fxid = DatumGetFullTransactionId(fcinfo.args[0].value);
  return TransactionIdGetDatum(Number(BigInt.asUintN(32, fxid.value)));
}

export function xid8in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  let result: bigint = 0n;
  result = uint64in_subr(str, null, $("xid8"), fcinfo.context);
  return FullTransactionIdGetDatum(FullTransactionIdFromU64(result));
}

export function xid8out(fcinfo: FunctionCallInfoBaseData): Datum {
  const fxid = DatumGetFullTransactionId(fcinfo.args[0].value);
  const result: Ptr = palloc(21);
  pg_snprintf(result, 21, "%lu", fxid.value);
  return CStringGetDatum(result);
}

export function xid8recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let value: bigint = 0n;
  value = BigInt.asUintN(64, pq_getmsgint64(buf));
  return FullTransactionIdGetDatum(FullTransactionIdFromU64(value));
}

export function xid8send(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1 = DatumGetFullTransactionId(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint64(buf, arg1.value);
  return pq_endtypsend(buf) ?? 0;
}

export function xid8eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const fxid1 = DatumGetFullTransactionId(fcinfo.args[0].value);
  const fxid2 = DatumGetFullTransactionId(fcinfo.args[1].value);
  return BoolGetDatum(fxid1.value === fxid2.value);
}

export function xid8ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const fxid1 = DatumGetFullTransactionId(fcinfo.args[0].value);
  const fxid2 = DatumGetFullTransactionId(fcinfo.args[1].value);
  return BoolGetDatum(fxid1.value !== fxid2.value);
}

export function xid8lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const fxid1 = DatumGetFullTransactionId(fcinfo.args[0].value);
  const fxid2 = DatumGetFullTransactionId(fcinfo.args[1].value);
  return BoolGetDatum(fxid1.value < fxid2.value);
}

export function xid8gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const fxid1 = DatumGetFullTransactionId(fcinfo.args[0].value);
  const fxid2 = DatumGetFullTransactionId(fcinfo.args[1].value);
  return BoolGetDatum(fxid1.value > fxid2.value);
}

export function xid8le(fcinfo: FunctionCallInfoBaseData): Datum {
  const fxid1 = DatumGetFullTransactionId(fcinfo.args[0].value);
  const fxid2 = DatumGetFullTransactionId(fcinfo.args[1].value);
  return BoolGetDatum(fxid1.value <= fxid2.value);
}

export function xid8ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const fxid1 = DatumGetFullTransactionId(fcinfo.args[0].value);
  const fxid2 = DatumGetFullTransactionId(fcinfo.args[1].value);
  return BoolGetDatum(fxid1.value >= fxid2.value);
}

export function xid8cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const fxid1 = DatumGetFullTransactionId(fcinfo.args[0].value);
  const fxid2 = DatumGetFullTransactionId(fcinfo.args[1].value);
  if (fxid1.value > fxid2.value) {
    return Int32GetDatum(1);
  } else if (fxid1.value === fxid2.value) {
    return Int32GetDatum(0);
  } else {
    return Int32GetDatum(-1);
  }
}

export function hashxid8(fcinfo: FunctionCallInfoBaseData): Datum {
  return hashint8(fcinfo);
}

export function hashxid8extended(fcinfo: FunctionCallInfoBaseData): Datum {
  return hashint8extended(fcinfo);
}

export function xid8_larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const fxid1 = DatumGetFullTransactionId(fcinfo.args[0].value);
  const fxid2 = DatumGetFullTransactionId(fcinfo.args[1].value);
  if (fxid1.value > fxid2.value) {
    return FullTransactionIdGetDatum(setPlain(FullTransactionId.alloc(), fxid1, 8));
  } else {
    return FullTransactionIdGetDatum(setPlain(FullTransactionId.alloc(), fxid2, 8));
  }
}

export function xid8_smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const fxid1 = DatumGetFullTransactionId(fcinfo.args[0].value);
  const fxid2 = DatumGetFullTransactionId(fcinfo.args[1].value);
  if (fxid1.value < fxid2.value) {
    return FullTransactionIdGetDatum(setPlain(FullTransactionId.alloc(), fxid1, 8));
  } else {
    return FullTransactionIdGetDatum(setPlain(FullTransactionId.alloc(), fxid2, 8));
  }
}

// COMMAND IDENTIFIER ROUTINES                       *

/** cidin  - converts CommandId to internal representation. */
export function cidin(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  let result: CommandId = 0;
  result = uint32in_subr(str, null, $("cid"), fcinfo.context);
  return CommandIdGetDatum(result);
}

/** cidout  - converts a cid to external representation. */
export function cidout(fcinfo: FunctionCallInfoBaseData): Datum {
  const c: CommandId = DatumGetCommandId(fcinfo.args[0].value);
  const result: Ptr = palloc(16);
  pg_snprintf(result, 16, "%u", c);
  return CStringGetDatum(result);
}

/** cidrecv      - converts external binary format to cid */
export function cidrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  return CommandIdGetDatum(pq_getmsgint(buf, 4));
}

/** cidsend      - converts cid to binary format */
export function cidsend(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: CommandId = DatumGetCommandId(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint32(buf, arg1);
  return pq_endtypsend(buf) ?? 0;
}

export function cideq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: CommandId = DatumGetCommandId(fcinfo.args[0].value);
  const arg2: CommandId = DatumGetCommandId(fcinfo.args[1].value);
  return BoolGetDatum(arg1 === arg2);
}

export function hashcid(fcinfo: FunctionCallInfoBaseData): Datum {
  return hash_uint32(DatumGetCommandId(fcinfo.args[0].value));
}

export function hashcidextended(fcinfo: FunctionCallInfoBaseData): Datum {
  return hash_uint32_extended(DatumGetCommandId(fcinfo.args[0].value), BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
}

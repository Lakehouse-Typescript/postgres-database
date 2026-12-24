// oid.c
//   Functions for the built-in type Oid ... also oidvector.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/oid.c
import { btoidvectorcmp } from '../../access/nbtree/nbtcompare.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgint } from '../../libpq/pqformat.ts';
import { array_recv, array_send } from './arrayfuncs.ts';
import { uint32in_subr } from './numutils.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { oidvector } from '../../../include/c.ts';
import { OIDOID } from '../../../include/catalog/pg_type_d.ts';
import { pg_cmp_u32 } from '../../../include/common/int.inline.ts';
import { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendint32 } from '../../../include/libpq/pqformat.inline.ts';
import { T_ErrorSaveContext, T_Float, T_Integer } from '../../../include/nodes/nodes.ts';
import { NullableDatum } from '../../../include/postgres.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { _ISspace } from '../../../include/system.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { $, Arr, Datum, Mem, Ptr, arrAt, asArr, copyNumbers, memOf, offOf, ptrTo, readI32, reallocOf } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetCString, DatumGetInt32, DatumGetObjectId, DatumGetPointer, Int32GetDatum, ObjectIdGetDatum, SET_VARSIZE, callInfo } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { __ctype_b_loc } from '../../../runtime/libc.ts';
import { palloc } from '../../../runtime/memory.ts';
import { pg_snprintf, pg_sprintf } from '../../../runtime/printf.ts';
import type { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Float, Integer } from '../../../include/nodes/value.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'oid.c';

/** USER I/O ROUTINES                             * */
export function oidin(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: Ptr = DatumGetCString(fcinfo.args[0].value);
  let result: Oid = 0;
  result = uint32in_subr(s, null, $("oid"), fcinfo.context);
  return ObjectIdGetDatum(result);
}

export function oidout(fcinfo: FunctionCallInfoBaseData): Datum {
  const o: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const result: Ptr = palloc(12);
  pg_snprintf(result, 12, "%u", o);
  return CStringGetDatum(result);
}

/** oidrecv      - converts external binary format to oid */
export function oidrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  return ObjectIdGetDatum(pq_getmsgint(buf, 4));
}

/** oidsend      - converts oid to binary format */
export function oidsend(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint32(buf, arg1);
  return pq_endtypsend(buf) ?? 0;
}

/**
 * construct oidvector given a raw array of Oids
 *
 * If oids is NULL then caller must fill values[] afterward
 */
export function buildoidvector(oids: Arr<Oid>, n: number): oidvector {
  let result: oidvector = null;
  result = oidvector.palloc(24 /* values */ + n * 4);
  if (n > 0 && oids !== null) {
    copyNumbers(result.values, 0, oids, 0, "u32", n * 4);
  }
  // Attach standard array header.  For historical reasons, we set the index
  // lower bound to 0 not 1.
  SET_VARSIZE(result, 24 /* values */ + n * 4);
  result.ndim = 1;
  result.dataoffset = 0; // never any nulls
  result.elemtype = OIDOID;
  result.dim1 = n;
  result.lbound1 = 0;
  return result;
}

/**
 * validate that an array object meets the restrictions of oidvector
 *
 * We need this because there are pathways by which a general oid[] array can
 * be cast to oidvector, allowing the type's restrictions to be violated.
 * All code that receives an oidvector as a SQL parameter should check this.
 */
export function check_valid_oidvector(oidArray: oidvector): void {
  // We insist on ndim == 1 and dataoffset == 0 (that is, no nulls) because
  // otherwise the array's layout will not be what calling code expects.  We
  // needn't be picky about the index lower bound though.  Checking elemtype
  // is just paranoia.
  if (oidArray.ndim !== 1 || oidArray.dataoffset !== 0 || oidArray.elemtype !== OIDOID) {
    throw ereport(21, $c, 129, 'check_valid_oidvector')(errcode(67141764), errmsg("array is not a valid oidvector"));
  }
}

/** oidvectorin      - converts "num num ..." to internal form */
export function oidvectorin(fcinfo: FunctionCallInfoBaseData): Datum {
  const oidString = [DatumGetCString(fcinfo.args[0].value)];
  const escontext: Node = fcinfo.context;
  let result: oidvector = null;
  let nalloc: number = 0;
  let n: number = 0;
  nalloc = 32; // arbitrary initial size guess
  result = oidvector.palloc(24 /* values */ + nalloc * 4);
  for (n = 0; ; n++) {
    while (oidString[0].$i8(0) !== 0 && (__ctype_b_loc()[0][oidString[0].$i8(0) & 0xff] & _ISspace) !== 0) {
      oidString[0] = oidString[0].$add(1);
    }
    if (oidString[0].$i8(0) === 0 /* \x0 */) {
      break;
    }
    if (n >= nalloc) {
      nalloc = nalloc * 2;
      result = reallocOf(result, oidvector, 24 /* values */ + nalloc * 4);
    }
    result.values$put(n, uint32in_subr(oidString[0], oidString, $("oid"), escontext));
    if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
      fcinfo.isnull = true;
      return 0;
    }
  }
  SET_VARSIZE(result, 24 /* values */ + n * 4);
  result.ndim = 1;
  result.dataoffset = 0; // never any nulls
  result.elemtype = OIDOID;
  result.dim1 = n;
  result.lbound1 = 0;
  return result ?? 0;
}

/** oidvectorout - converts internal form to "num num ..." */
export function oidvectorout(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const oidArray: oidvector = oidvector.of(DatumGetPointer(fcinfo.args[0].value));
  let num: number = 0;
  let nnums: number = 0;
  let rp$: Mem = null, rp = 0;
  let result: Ptr = null;
  // validate input before fetching dim1
  check_valid_oidvector(oidArray);
  nnums = oidArray.dim1;
  // assumes sign, 10 digits, ' '
  rp$ = memOf($tmp = result = palloc(nnums * 12 + 1)), rp = offOf($tmp);
  for (num = 0; num < nnums; num++) {
    if (num !== 0) {
      rp$.i8[rp++] = 32 /* ' ' */;
    }
    pg_sprintf(ptrTo(rp$, rp), "%u", oidArray.values$at(num));
    while (rp$.i8[++rp] !== 0 /* \x0 */) {
    }
  }
  rp$.i8[rp] = 0 /* \x0 */;
  return CStringGetDatum(result);
}

/** oidvectorrecv      - converts external binary format to oidvector */
export function oidvectorrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  const locfcinfo: FunctionCallInfoBaseData = callInfo(3);
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let result: oidvector = null;
  // Normally one would call array_recv() using DirectFunctionCall3, but
  // that does not work since array_recv wants to cache some data using
  // fcinfo->flinfo->fn_extra.  So we need to pass it our own flinfo
  // parameter.
  locfcinfo.flinfo = fcinfo.flinfo;
  locfcinfo.context = null;
  locfcinfo.resultinfo = null;
  locfcinfo.fncollation = 0;
  locfcinfo.isnull = false;
  locfcinfo.nargs = 3;
  locfcinfo.args[0].value = buf ?? 0;
  locfcinfo.args[0].isnull = false;
  locfcinfo.args[1].value = ObjectIdGetDatum(OIDOID);
  locfcinfo.args[1].isnull = false;
  locfcinfo.args[2].value = Int32GetDatum(-1);
  locfcinfo.args[2].isnull = false;
  result = oidvector.of(DatumGetPointer(array_recv(locfcinfo)));
  // sanity checks: oidvector must be 1-D, 0-based, no nulls
  if (result.ndim !== 1 || result.dataoffset !== 0 || result.elemtype !== OIDOID || readI32(result.$add(ArrayType.$size + (4 * result.ndim))) !== 0) {
    throw ereport(21, $c, 243, 'oidvectorrecv')(errcode(50462850), errmsg("invalid oidvector data"));
  }
  return result ?? 0;
}

/** oidvectorsend      - converts oidvector to binary format */
export function oidvectorsend(fcinfo: FunctionCallInfoBaseData): Datum {
  // We don't do check_valid_oidvector, since array_send won't care
  return array_send(fcinfo);
}

/** oidparse        - get OID from ICONST/FCONST node */
export function oidparse(node: Node): Oid {
  switch (node.type) {
    case T_Integer:
      return (node as any as Integer).ival >>> 0;
    case T_Float:
      // Values too large for int4 will be represented as Float
      // constants by the lexer.  Accept these if they are valid OID
      // strings.
      return uint32in_subr((node as any as Float).fval, null, $("oid"), null);
    default:
      throw elog(21, $c, 280, 'oidparse')("unrecognized node type: %d", node.type | 0);
  }
  return InvalidOid; // keep compiler quiet
}

/** qsort comparison function for Oids */
export function oid_cmp(p1: any, p2: any): number {
  const v1: Oid = asArr(p1, "u32")[0];
  const v2: Oid = asArr(p2, "u32")[0];
  return pg_cmp_u32(v1, v2);
}

/** PUBLIC ROUTINES                             * */
export function oideq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const arg2: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return BoolGetDatum(arg1 === arg2);
}

export function oidne(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const arg2: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return BoolGetDatum(arg1 !== arg2);
}

export function oidlt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const arg2: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return BoolGetDatum(arg1 < arg2);
}

export function oidle(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const arg2: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return BoolGetDatum(arg1 <= arg2);
}

export function oidge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const arg2: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return BoolGetDatum(arg1 >= arg2);
}

export function oidgt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const arg2: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return BoolGetDatum(arg1 > arg2);
}

export function oidlarger(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const arg2: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return ObjectIdGetDatum(arg1 > arg2 ? arg1 : arg2);
}

export function oidsmaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const arg2: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return ObjectIdGetDatum(arg1 < arg2 ? arg1 : arg2);
}

export function oidvectoreq(fcinfo: FunctionCallInfoBaseData): Datum {
  const cmp: number = DatumGetInt32(btoidvectorcmp(fcinfo));
  return BoolGetDatum(cmp === 0);
}

export function oidvectorne(fcinfo: FunctionCallInfoBaseData): Datum {
  const cmp: number = DatumGetInt32(btoidvectorcmp(fcinfo));
  return BoolGetDatum(cmp !== 0);
}

export function oidvectorlt(fcinfo: FunctionCallInfoBaseData): Datum {
  const cmp: number = DatumGetInt32(btoidvectorcmp(fcinfo));
  return BoolGetDatum(cmp < 0);
}

export function oidvectorle(fcinfo: FunctionCallInfoBaseData): Datum {
  const cmp: number = DatumGetInt32(btoidvectorcmp(fcinfo));
  return BoolGetDatum(cmp <= 0);
}

export function oidvectorge(fcinfo: FunctionCallInfoBaseData): Datum {
  const cmp: number = DatumGetInt32(btoidvectorcmp(fcinfo));
  return BoolGetDatum(cmp >= 0);
}

export function oidvectorgt(fcinfo: FunctionCallInfoBaseData): Datum {
  const cmp: number = DatumGetInt32(btoidvectorcmp(fcinfo));
  return BoolGetDatum(cmp > 0);
}

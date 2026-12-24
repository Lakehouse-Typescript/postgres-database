// int.c
//   Functions for the built-in integer types (except int8).
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/int.c
import { pq_begintypsend, pq_endtypsend, pq_getmsgint } from '../../libpq/pqformat.ts';
import { estimate_expression_value } from '../../optimizer/util/clauses.ts';
import { array_recv, array_send } from './arrayfuncs.ts';
import { pg_itoa, pg_strtoint16_safe, pg_strtoint32_safe } from './numutils.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { DirectFunctionCall5Coll } from '../fmgr/fmgr.ts';
import { end_MultiFuncCall, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { PG_INT32_MIN, int2vector } from '../../../include/c.ts';
import { INT2OID } from '../../../include/catalog/pg_type_d.ts';
import { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendint16, pq_sendint32 } from '../../../include/libpq/pqformat.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { is_funcclause } from '../../../include/nodes/nodeFuncs.inline.ts';
import { T_Const, T_SupportRequestRows } from '../../../include/nodes/nodes.ts';
import { list_length, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { NullableDatum } from '../../../include/postgres.ts';
import { ERANGE, SHRT_MAX, SHRT_MIN, _ISspace } from '../../../include/system.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { Arr, Datum, Layout, Mem, Ptr, Struct, arrAt, copyNumbers, elemAt, memOf, offOf, ptrTo, readI32, reallocOf, samePtr, toInt16 } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetInt16, DatumGetInt32, DatumGetInt64, DatumGetPointer, Int16GetDatum, Int32GetDatum, ObjectIdGetDatum, SET_VARSIZE, callInfo } from '../../../runtime/datum.ts';
import { ereport, errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc, errno, floor, set_errno, strtol } from '../../../runtime/libc.ts';
import { palloc } from '../../../runtime/memory.ts';
import { pg_ltoa } from '../../../runtime/text.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { Const, FuncExpr } from '../../../include/nodes/primnodes.ts';
import type { SupportRequestRows } from '../../../include/nodes/supportnodes.ts';

export class generate_series_fctx extends Struct {
  current: number = 0;
  finish: number = 0;
  step: number = 0;
  $copy(s: any): void { this.current = s.current; this.finish = s.finish; this.step = s.step; }
  $clear(): void { this.current = 0; this.finish = 0; this.step = 0; }
  static at(p: generate_series_fctx, i: number): generate_series_fctx { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["current", 0, "i32", 0], ["finish", 4, "i32", 0], ["step", 8, "i32", 0]];
}

/** For error reports. */
const $c = 'int.c';

// OLD COMMENTS
//   I/O routines:
//    int2in, int2out, int2recv, int2send
//    int4in, int4out, int4recv, int4send
//    int2vectorin, int2vectorout, int2vectorrecv, int2vectorsend
//   Boolean operators:
//    inteq, intne, intlt, intle, intgt, intge
//   Arithmetic operators:
//    intpl, intmi, int4mul, intdiv
//
//   Arithmetic operators:
//    intmod

// USER I/O ROUTINES                             *

/** int2in      - converts "num" to short */
export function int2in(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: Ptr = DatumGetCString(fcinfo.args[0].value);
  return Int16GetDatum(pg_strtoint16_safe(num, fcinfo.context));
}

/** int2out      - converts short to "num" */
export function int2out(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const result: Ptr = palloc(7); // sign, 5 digits, '\0'
  pg_itoa(arg1, result);
  return CStringGetDatum(result);
}

/** int2recv      - converts external binary format to int2 */
export function int2recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  return Int16GetDatum(toInt16(pq_getmsgint(buf, 2)));
}

/** int2send      - converts int2 to binary format */
export function int2send(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint16(buf, arg1 & 0xffff);
  return pq_endtypsend(buf) ?? 0;
}

/**
 * construct int2vector given a raw array of int2s
 *
 * If int2s is NULL then caller must fill values[] afterward
 */
export function buildint2vector(int2s: Arr<number>, n: number): int2vector {
  let result: int2vector = null;
  result = int2vector.palloc(24 /* values */ + n * 2);
  if (n > 0 && int2s !== null) {
    copyNumbers(result.values, 0, int2s, 0, "i16", n * 2);
  }
  // Attach standard array header.  For historical reasons, we set the index
  // lower bound to 0 not 1.
  SET_VARSIZE(result, 24 /* values */ + n * 2);
  result.ndim = 1;
  result.dataoffset = 0; // never any nulls
  result.elemtype = INT2OID;
  result.dim1 = n;
  result.lbound1 = 0;
  return result;
}

/**
 * validate that an array object meets the restrictions of int2vector
 *
 * We need this because there are pathways by which a general int2[] array can
 * be cast to int2vector, allowing the type's restrictions to be violated.
 * All code that receives an int2vector as a SQL parameter should check this.
 */
export function check_valid_int2vector(int2Array: int2vector): void {
  // We insist on ndim == 1 and dataoffset == 0 (that is, no nulls) because
  // otherwise the array's layout will not be what calling code expects.  We
  // needn't be picky about the index lower bound though.  Checking elemtype
  // is just paranoia.
  if (int2Array.ndim !== 1 || int2Array.dataoffset !== 0 || int2Array.elemtype !== INT2OID) {
    throw ereport(21, $c, 156, 'check_valid_int2vector')(errcode(67141764), errmsg("array is not a valid int2vector"));
  }
}

/** int2vectorin      - converts "num num ..." to internal form */
export function int2vectorin(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  let intString$: Mem = memOf($tmp = DatumGetCString(fcinfo.args[0].value)), intString = offOf($tmp);
  const escontext: Node = fcinfo.context;
  let result: int2vector = null;
  let nalloc: number = 0;
  let n: number = 0;
  nalloc = 32; // arbitrary initial size guess
  result = int2vector.palloc(24 /* values */ + nalloc * 2);
  for (n = 0; ; n++) {
    let l: number = 0;
    const endp = [null] as Arr<Ptr>;
    while (intString$.i8[intString] !== 0 && (__ctype_b_loc()[0][intString$.i8[intString] & 0xff] & _ISspace) !== 0) {
      intString++;
    }
    if (intString$.i8[intString] === 0 /* \x0 */) {
      break;
    }
    if (n >= nalloc) {
      nalloc = nalloc * 2;
      result = reallocOf(result, int2vector, 24 /* values */ + nalloc * 2);
    }
    set_errno(0);
    l = strtol(ptrTo(intString$, intString), endp, 10);
    if (samePtr(ptrTo(intString$, intString), endp[0])) {
      errsave(escontext, $c, 196, 'int2vectorin')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "smallint", ptrTo(intString$, intString)));
      return 0;
    }
    if (errno === ERANGE || l < SHRT_MIN || l > SHRT_MAX) {
      errsave(escontext, $c, 202, 'int2vectorin')?.(errcode(50331778), errmsg("value \"%s\" is out of range for type %s", ptrTo(intString$, intString), "smallint"));
      return 0;
    }
    if (endp[0].$i8(0) !== 0 && endp[0].$i8(0) !== 32 /* ' ' */) {
      errsave(escontext, $c, 208, 'int2vectorin')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "smallint", ptrTo(intString$, intString)));
      return 0;
    }
    result.values$put(n, toInt16(l));
    intString$ = memOf($tmp = endp[0]), intString = offOf($tmp);
  }
  SET_VARSIZE(result, 24 /* values */ + n * 2);
  result.ndim = 1;
  result.dataoffset = 0; // never any nulls
  result.elemtype = INT2OID;
  result.dim1 = n;
  result.lbound1 = 0;
  return result ?? 0;
}

/** int2vectorout    - converts internal form to "num num ..." */
export function int2vectorout(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const int2Array: int2vector = int2vector.of(DatumGetPointer(fcinfo.args[0].value));
  let num: number = 0;
  let nnums: number = 0;
  let rp$: Mem = null, rp = 0;
  let result: Ptr = null;
  // validate input before fetching dim1
  check_valid_int2vector(int2Array);
  nnums = int2Array.dim1;
  // assumes sign, 5 digits, ' '
  rp$ = memOf($tmp = result = palloc(nnums * 7 + 1)), rp = offOf($tmp);
  for (num = 0; num < nnums; num++) {
    if (num !== 0) {
      rp$.i8[rp++] = 32 /* ' ' */;
    }
    rp += pg_itoa(int2Array.values$at(num), ptrTo(rp$, rp));
  }
  rp$.i8[rp] = 0 /* \x0 */;
  return CStringGetDatum(result);
}

/** int2vectorrecv      - converts external binary format to int2vector */
export function int2vectorrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  const locfcinfo: FunctionCallInfoBaseData = callInfo(3);
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let result: int2vector = null;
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
  locfcinfo.args[1].value = ObjectIdGetDatum(INT2OID);
  locfcinfo.args[1].isnull = false;
  locfcinfo.args[2].value = Int32GetDatum(-1);
  locfcinfo.args[2].isnull = false;
  result = int2vector.of(DatumGetPointer(array_recv(locfcinfo)));
  // sanity checks: int2vector must be 1-D, 0-based, no nulls
  if (result.ndim !== 1 || result.dataoffset !== 0 || result.elemtype !== INT2OID || readI32(result.$add(ArrayType.$size + (4 * result.ndim))) !== 0) {
    throw ereport(21, $c, 290, 'int2vectorrecv')(errcode(50462850), errmsg("invalid int2vector data"));
  }
  return result ?? 0;
}

/** int2vectorsend      - converts int2vector to binary format */
export function int2vectorsend(fcinfo: FunctionCallInfoBaseData): Datum {
  // We don't do check_valid_int2vector, since array_send won't care
  return array_send(fcinfo);
}

// PUBLIC ROUTINES                             *

/** int4in      - converts "num" to int4 */
export function int4in(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: Ptr = DatumGetCString(fcinfo.args[0].value);
  return Int32GetDatum(pg_strtoint32_safe(num, fcinfo.context));
}

/** int4out      - converts int4 to "num" */
export function int4out(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const result: Ptr = palloc(12); // sign, 10 digits, '\0'
  pg_ltoa(arg1, result);
  return CStringGetDatum(result);
}

/** int4recv      - converts external binary format to int4 */
export function int4recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  return Int32GetDatum(pq_getmsgint(buf, 4) | 0);
}

/** int4send      - converts int4 to binary format */
export function int4send(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint32(buf, arg1 >>> 0);
  return pq_endtypsend(buf) ?? 0;
}

/**
 *   ===================
 *   CONVERSION ROUTINES
 *   ===================
 */
export function i2toi4(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  return Int32GetDatum(arg1);
}

export function i4toi2(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  if (arg1 < -32768 || arg1 > 32767) {
    errsave(fcinfo.context, $c, 382, 'i4toi2')?.(errcode(50331778), errmsg("smallint out of range"));
    return 0;
  }
  return Int16GetDatum(toInt16(arg1));
}

/** Cast int4 -> bool */
export function int4_bool(fcinfo: FunctionCallInfoBaseData): Datum {
  if (DatumGetInt32(fcinfo.args[0].value) === 0) {
    return BoolGetDatum(false);
  } else {
    return BoolGetDatum(true);
  }
}

/** Cast bool -> int4 */
export function bool_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  if (DatumGetBool(fcinfo.args[0].value) === false) {
    return Int32GetDatum(0);
  } else {
    return Int32GetDatum(1);
  }
}

//   ============================
//   COMPARISON OPERATOR ROUTINES
//   ============================

/**
 *   inteq      - returns 1 iff arg1 == arg2
 *   intne      - returns 1 iff arg1 != arg2
 *   intlt      - returns 1 iff arg1 < arg2
 *   intle      - returns 1 iff arg1 <= arg2
 *   intgt      - returns 1 iff arg1 > arg2
 *   intge      - returns 1 iff arg1 >= arg2
 */
export function int4eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(arg1 === arg2);
}

export function int4ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(arg1 !== arg2);
}

export function int4lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(arg1 < arg2);
}

export function int4le(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(arg1 <= arg2);
}

export function int4gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(arg1 > arg2);
}

export function int4ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(arg1 >= arg2);
}

export function int2eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  return BoolGetDatum(arg1 === arg2);
}

export function int2ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  return BoolGetDatum(arg1 !== arg2);
}

export function int2lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  return BoolGetDatum(arg1 < arg2);
}

export function int2le(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  return BoolGetDatum(arg1 <= arg2);
}

export function int2gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  return BoolGetDatum(arg1 > arg2);
}

export function int2ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  return BoolGetDatum(arg1 >= arg2);
}

export function int24eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(arg1 === arg2);
}

export function int24ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(arg1 !== arg2);
}

export function int24lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(arg1 < arg2);
}

export function int24le(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(arg1 <= arg2);
}

export function int24gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(arg1 > arg2);
}

export function int24ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(arg1 >= arg2);
}

export function int42eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  return BoolGetDatum(arg1 === arg2);
}

export function int42ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  return BoolGetDatum(arg1 !== arg2);
}

export function int42lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  return BoolGetDatum(arg1 < arg2);
}

export function int42le(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  return BoolGetDatum(arg1 <= arg2);
}

export function int42gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  return BoolGetDatum(arg1 > arg2);
}

export function int42ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  return BoolGetDatum(arg1 >= arg2);
}

/**
 * in_range functions for int4 and int2,
 * including cross-data-type comparisons.
 *
 * Note: we provide separate intN_int8 functions for performance
 * reasons.  This forces also providing intN_int2, else cases with a
 * smallint offset value would fail to resolve which function to use.
 * But that's an unlikely situation, so don't duplicate code for it.
 */
export function in_range_int4_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  const val: number = DatumGetInt32(fcinfo.args[0].value);
  const base: number = DatumGetInt32(fcinfo.args[1].value);
  let offset: number = DatumGetInt32(fcinfo.args[2].value);
  const sub: boolean = DatumGetBool(fcinfo.args[3].value);
  const less: boolean = DatumGetBool(fcinfo.args[4].value);
  let sum: number = 0;
  if (offset < 0) {
    throw ereport(21, $c, 662, 'in_range_int4_int4')(errcode(50593922), errmsg("invalid preceding or following size in window function"));
  }
  if (sub) {
    offset = -offset; // cannot overflow
  }
  if (($n = base + offset) !== (sum = $n | 0)) {
    // If sub is false, the true sum is surely more than val, so correct
    // answer is the same as "less".  If sub is true, the true sum is
    // surely less than val, so the answer is "!less".
    return BoolGetDatum(sub ? !less : less);
  }
  if (less) {
    return BoolGetDatum(val <= sum);
  } else {
    return BoolGetDatum(val >= sum);
  }
}

export function in_range_int4_int2(fcinfo: FunctionCallInfoBaseData): Datum {
  // Doesn't seem worth duplicating code for, so just invoke int4_int4
  return DirectFunctionCall5Coll(in_range_int4_int4, 0, fcinfo.args[0].value, fcinfo.args[1].value, Int32GetDatum(DatumGetInt16(fcinfo.args[2].value)), fcinfo.args[3].value, fcinfo.args[4].value);
}

export function in_range_int4_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  // We must do all the math in int64
  const val: bigint = BigInt(DatumGetInt32(fcinfo.args[0].value));
  const base: bigint = BigInt(DatumGetInt32(fcinfo.args[1].value));
  let offset: bigint = DatumGetInt64(fcinfo.args[2].value);
  const sub: boolean = DatumGetBool(fcinfo.args[3].value);
  const less: boolean = DatumGetBool(fcinfo.args[4].value);
  let sum: bigint = 0n;
  if (offset < 0n) {
    throw ereport(21, $c, 709, 'in_range_int4_int8')(errcode(50593922), errmsg("invalid preceding or following size in window function"));
  }
  if (sub) {
    offset = BigInt.asIntN(64, -offset); // cannot overflow
  }
  if (($b = base + offset) !== (sum = BigInt.asIntN(64, $b))) {
    // If sub is false, the true sum is surely more than val, so correct
    // answer is the same as "less".  If sub is true, the true sum is
    // surely less than val, so the answer is "!less".
    return BoolGetDatum(sub ? !less : less);
  }
  if (less) {
    return BoolGetDatum(val <= sum);
  } else {
    return BoolGetDatum(val >= sum);
  }
}

export function in_range_int2_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  // We must do all the math in int32
  const val: number = DatumGetInt16(fcinfo.args[0].value);
  const base: number = DatumGetInt16(fcinfo.args[1].value);
  let offset: number = DatumGetInt32(fcinfo.args[2].value);
  const sub: boolean = DatumGetBool(fcinfo.args[3].value);
  const less: boolean = DatumGetBool(fcinfo.args[4].value);
  let sum: number = 0;
  if (offset < 0) {
    throw ereport(21, $c, 744, 'in_range_int2_int4')(errcode(50593922), errmsg("invalid preceding or following size in window function"));
  }
  if (sub) {
    offset = -offset; // cannot overflow
  }
  if (($n = base + offset) !== (sum = $n | 0)) {
    // If sub is false, the true sum is surely more than val, so correct
    // answer is the same as "less".  If sub is true, the true sum is
    // surely less than val, so the answer is "!less".
    return BoolGetDatum(sub ? !less : less);
  }
  if (less) {
    return BoolGetDatum(val <= sum);
  } else {
    return BoolGetDatum(val >= sum);
  }
}

export function in_range_int2_int2(fcinfo: FunctionCallInfoBaseData): Datum {
  // Doesn't seem worth duplicating code for, so just invoke int2_int4
  return DirectFunctionCall5Coll(in_range_int2_int4, 0, fcinfo.args[0].value, fcinfo.args[1].value, Int32GetDatum(DatumGetInt16(fcinfo.args[2].value)), fcinfo.args[3].value, fcinfo.args[4].value);
}

export function in_range_int2_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  // Doesn't seem worth duplicating code for, so just invoke int4_int8
  return DirectFunctionCall5Coll(in_range_int4_int8, 0, Int32GetDatum(DatumGetInt16(fcinfo.args[0].value)), Int32GetDatum(DatumGetInt16(fcinfo.args[1].value)), fcinfo.args[2].value, fcinfo.args[3].value, fcinfo.args[4].value);
}

/**
 *   int[24]pl    - returns arg1 + arg2
 *   int[24]mi    - returns arg1 - arg2
 *   int[24]mul    - returns arg1 * arg2
 *   int[24]div    - returns arg1 / arg2
 */
export function int4um(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: number = DatumGetInt32(fcinfo.args[0].value);
  if (arg === -2147483648) {
    throw ereport(21, $c, 805, 'int4um')(errcode(50331778), errmsg("integer out of range"));
  }
  return Int32GetDatum(-arg);
}

export function int4up(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: number = DatumGetInt32(fcinfo.args[0].value);
  return Int32GetDatum(arg);
}

export function int4pl(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  let result: number = 0;
  if (($n = arg1 + arg2) !== (result = $n | 0)) {
    throw ereport(21, $c, 827, 'int4pl')(errcode(50331778), errmsg("integer out of range"));
  }
  return Int32GetDatum(result);
}

export function int4mi(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  let result: number = 0;
  if (($n = arg1 - arg2) !== (result = $n | 0)) {
    throw ereport(21, $c, 841, 'int4mi')(errcode(50331778), errmsg("integer out of range"));
  }
  return Int32GetDatum(result);
}

export function int4mul(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  let result: number = 0;
  if (($n = arg1 * arg2) !== (result = $n | 0)) {
    throw ereport(21, $c, 855, 'int4mul')(errcode(50331778), errmsg("integer out of range"));
  }
  return Int32GetDatum(result);
}

export function int4div(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  let result: number = 0;
  if (arg2 === 0) {
    throw ereport(21, $c, 870, 'int4div')(errcode(33816706), errmsg("division by zero"));
    // ensure compiler realizes we mustn't reach the division (gcc bug)
    fcinfo.isnull = true;
    return 0;
  }
  // INT_MIN / -1 is problematic, since the result can't be represented on a
  // two's-complement machine.  Some machines produce INT_MIN, some produce
  // zero, some throw an exception.  We can dodge the problem by recognizing
  // that division by -1 is the same as negation.
  if (arg2 === -1) {
    if (arg1 === -2147483648) {
      throw ereport(21, $c, 886, 'int4div')(errcode(50331778), errmsg("integer out of range"));
    }
    result = -arg1;
    return Int32GetDatum(result);
  }
  // No overflow is possible
  result = Math.trunc(arg1 / arg2);
  return Int32GetDatum(result);
}

export function int4inc(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  const arg: number = DatumGetInt32(fcinfo.args[0].value);
  let result: number = 0;
  if (($n = arg + 1) !== (result = $n | 0)) {
    throw ereport(21, $c, 907, 'int4inc')(errcode(50331778), errmsg("integer out of range"));
  }
  return Int32GetDatum(result);
}

export function int2um(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: number = DatumGetInt16(fcinfo.args[0].value);
  if (arg === -32768) {
    throw ereport(21, $c, 920, 'int2um')(errcode(50331778), errmsg("smallint out of range"));
  }
  return Int16GetDatum(toInt16(-arg));
}

export function int2up(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: number = DatumGetInt16(fcinfo.args[0].value);
  return Int16GetDatum(arg);
}

export function int2pl(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  let result: number = 0;
  if (($n = arg1 + arg2) !== (result = toInt16($n))) {
    throw ereport(21, $c, 942, 'int2pl')(errcode(50331778), errmsg("smallint out of range"));
  }
  return Int16GetDatum(result);
}

export function int2mi(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  let result: number = 0;
  if (($n = arg1 - arg2) !== (result = toInt16($n))) {
    throw ereport(21, $c, 956, 'int2mi')(errcode(50331778), errmsg("smallint out of range"));
  }
  return Int16GetDatum(result);
}

export function int2mul(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  let result: number = 0;
  if (($n = arg1 * arg2) !== (result = toInt16($n))) {
    throw ereport(21, $c, 970, 'int2mul')(errcode(50331778), errmsg("smallint out of range"));
  }
  return Int16GetDatum(result);
}

export function int2div(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  let result: number = 0;
  if (arg2 === 0) {
    throw ereport(21, $c, 986, 'int2div')(errcode(33816706), errmsg("division by zero"));
    // ensure compiler realizes we mustn't reach the division (gcc bug)
    fcinfo.isnull = true;
    return 0;
  }
  // SHRT_MIN / -1 is problematic, since the result can't be represented on
  // a two's-complement machine.  Some machines produce SHRT_MIN, some
  // produce zero, some throw an exception.  We can dodge the problem by
  // recognizing that division by -1 is the same as negation.
  if (arg2 === -1) {
    if (arg1 === -32768) {
      throw ereport(21, $c, 1002, 'int2div')(errcode(50331778), errmsg("smallint out of range"));
    }
    result = toInt16(-arg1);
    return Int16GetDatum(result);
  }
  // No overflow is possible
  result = toInt16(Math.trunc(arg1 / arg2));
  return Int16GetDatum(result);
}

export function int24pl(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  let result: number = 0;
  if (($n = arg1 + arg2) !== (result = $n | 0)) {
    throw ereport(21, $c, 1024, 'int24pl')(errcode(50331778), errmsg("integer out of range"));
  }
  return Int32GetDatum(result);
}

export function int24mi(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  let result: number = 0;
  if (($n = arg1 - arg2) !== (result = $n | 0)) {
    throw ereport(21, $c, 1038, 'int24mi')(errcode(50331778), errmsg("integer out of range"));
  }
  return Int32GetDatum(result);
}

export function int24mul(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  let result: number = 0;
  if (($n = arg1 * arg2) !== (result = $n | 0)) {
    throw ereport(21, $c, 1052, 'int24mul')(errcode(50331778), errmsg("integer out of range"));
  }
  return Int32GetDatum(result);
}

export function int24div(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  if (arg2 === 0) {
    throw ereport(21, $c, 1066, 'int24div')(errcode(33816706), errmsg("division by zero"));
    // ensure compiler realizes we mustn't reach the division (gcc bug)
    fcinfo.isnull = true;
    return 0;
  }
  // No overflow is possible
  return Int32GetDatum(Math.trunc(arg1 / arg2));
}

export function int42pl(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  let result: number = 0;
  if (($n = arg1 + arg2) !== (result = $n | 0)) {
    throw ereport(21, $c, 1085, 'int42pl')(errcode(50331778), errmsg("integer out of range"));
  }
  return Int32GetDatum(result);
}

export function int42mi(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  let result: number = 0;
  if (($n = arg1 - arg2) !== (result = $n | 0)) {
    throw ereport(21, $c, 1099, 'int42mi')(errcode(50331778), errmsg("integer out of range"));
  }
  return Int32GetDatum(result);
}

export function int42mul(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  let result: number = 0;
  if (($n = arg1 * arg2) !== (result = $n | 0)) {
    throw ereport(21, $c, 1113, 'int42mul')(errcode(50331778), errmsg("integer out of range"));
  }
  return Int32GetDatum(result);
}

export function int42div(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  let result: number = 0;
  if (arg2 === 0) {
    throw ereport(21, $c, 1128, 'int42div')(errcode(33816706), errmsg("division by zero"));
    // ensure compiler realizes we mustn't reach the division (gcc bug)
    fcinfo.isnull = true;
    return 0;
  }
  // INT_MIN / -1 is problematic, since the result can't be represented on a
  // two's-complement machine.  Some machines produce INT_MIN, some produce
  // zero, some throw an exception.  We can dodge the problem by recognizing
  // that division by -1 is the same as negation.
  if (arg2 === -1) {
    if (arg1 === -2147483648) {
      throw ereport(21, $c, 1144, 'int42div')(errcode(50331778), errmsg("integer out of range"));
    }
    result = -arg1;
    return Int32GetDatum(result);
  }
  // No overflow is possible
  result = Math.trunc(arg1 / arg2);
  return Int32GetDatum(result);
}

export function int4mod(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  if (arg2 === 0) {
    throw ereport(21, $c, 1166, 'int4mod')(errcode(33816706), errmsg("division by zero"));
    // ensure compiler realizes we mustn't reach the division (gcc bug)
    fcinfo.isnull = true;
    return 0;
  }
  // Some machines throw a floating-point exception for INT_MIN % -1, which
  // is a bit silly since the correct answer is perfectly well-defined,
  // namely zero.
  if (arg2 === -1) {
    return Int32GetDatum(0);
  }
  // No overflow is possible
  return Int32GetDatum(arg1 % arg2);
}

export function int2mod(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  if (arg2 === 0) {
    throw ereport(21, $c, 1194, 'int2mod')(errcode(33816706), errmsg("division by zero"));
    // ensure compiler realizes we mustn't reach the division (gcc bug)
    fcinfo.isnull = true;
    return 0;
  }
  // Some machines throw a floating-point exception for INT_MIN % -1, which
  // is a bit silly since the correct answer is perfectly well-defined,
  // namely zero.  (It's not clear this ever happens when dealing with
  // int16, but we might as well have the test for safety.)
  if (arg2 === -1) {
    return Int16GetDatum(0);
  }
  // No overflow is possible
  return Int16GetDatum(toInt16(arg1 % arg2));
}

/**
 * int[24]abs()
 * Absolute value
 */
export function int4abs(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  let result: number = 0;
  if (arg1 === -2147483648) {
    throw ereport(21, $c, 1227, 'int4abs')(errcode(50331778), errmsg("integer out of range"));
  }
  result = arg1 < 0 ? -arg1 : arg1;
  return Int32GetDatum(result);
}

export function int2abs(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  let result: number = 0;
  if (arg1 === -32768) {
    throw ereport(21, $c, 1241, 'int2abs')(errcode(50331778), errmsg("smallint out of range"));
  }
  result = toInt16(arg1 < 0 ? -arg1 : arg1);
  return Int16GetDatum(result);
}

/**
 * Greatest Common Divisor
 *
 * Returns the largest positive integer that exactly divides both inputs.
 * Special cases:
 *   - gcd(x, 0) = gcd(0, x) = abs(x)
 *       because 0 is divisible by anything
 *   - gcd(0, 0) = 0
 *       complies with the previous definition and is a common convention
 *
 * Special care must be taken if either input is INT_MIN --- gcd(0, INT_MIN),
 * gcd(INT_MIN, 0) and gcd(INT_MIN, INT_MIN) are all equal to abs(INT_MIN),
 * which cannot be represented as a 32-bit signed integer.
 */
export function int4gcd_internal(arg1: number, arg2: number): number {
  let swap: number = 0;
  let a1: number = 0;
  let a2: number = 0;
  // Put the greater absolute value in arg1.
  //
  // This would happen automatically in the loop below, but avoids an
  // expensive modulo operation, and simplifies the special-case handling
  // for INT_MIN below.
  //
  // We do this in negative space in order to handle INT_MIN.
  a1 = arg1 < 0 ? arg1 : -arg1;
  a2 = arg2 < 0 ? arg2 : -arg2;
  if (a1 > a2) {
    swap = arg1;
    arg1 = arg2;
    arg2 = swap;
  }
  // Special care needs to be taken with INT_MIN.  See comments above.
  if (arg1 === PG_INT32_MIN) {
    if (arg2 === 0 || arg2 === PG_INT32_MIN) {
      throw ereport(21, $c, 1291, 'int4gcd_internal')(errcode(50331778), errmsg("integer out of range"));
    }
    // Some machines throw a floating-point exception for INT_MIN % -1,
    // which is a bit silly since the correct answer is perfectly
    // well-defined, namely zero.  Guard against this and just return the
    // result, gcd(INT_MIN, -1) = 1.
    if (arg2 === -1) {
      return 1;
    }
  }
  // Use the Euclidean algorithm to find the GCD
  while (arg2 !== 0) {
    swap = arg2;
    arg2 = arg1 % arg2;
    arg1 = swap;
  }
  // Make sure the result is positive. (We know we don't have INT_MIN
  // anymore).
  if (arg1 < 0) {
    arg1 = -arg1;
  }
  return arg1;
}

export function int4gcd(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  let result: number = 0;
  result = int4gcd_internal(arg1, arg2);
  return Int32GetDatum(result);
}

/** Least Common Multiple */
export function int4lcm(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  let arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  let gcd: number = 0;
  let result: number = 0;
  // Handle lcm(x, 0) = lcm(0, x) = 0 as a special case.  This prevents a
  // division-by-zero error below when x is zero, and an overflow error from
  // the GCD computation when x = INT_MIN.
  if (arg1 === 0 || arg2 === 0) {
    return Int32GetDatum(0);
  }
  // lcm(x, y) = abs(x / gcd(x, y) * y)
  gcd = int4gcd_internal(arg1, arg2);
  arg1 = Math.trunc(arg1 / gcd);
  if (($n = arg1 * arg2) !== (result = $n | 0)) {
    throw ereport(21, $c, 1359, 'int4lcm')(errcode(50331778), errmsg("integer out of range"));
  }
  // If the result is INT_MIN, it cannot be represented.
  if (result === -2147483648) {
    throw ereport(21, $c, 1365, 'int4lcm')(errcode(50331778), errmsg("integer out of range"));
  }
  if (result < 0) {
    result = -result;
  }
  return Int32GetDatum(result);
}

export function int2larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  return Int16GetDatum(toInt16(arg1 > arg2 ? arg1 : arg2));
}

export function int2smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  return Int16GetDatum(toInt16(arg1 < arg2 ? arg1 : arg2));
}

export function int4larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return Int32GetDatum(arg1 > arg2 ? arg1 : arg2);
}

export function int4smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return Int32GetDatum(arg1 < arg2 ? arg1 : arg2);
}

/**
 * Bit-pushing operators
 *
 *   int[24]and    - returns arg1 & arg2
 *   int[24]or    - returns arg1 | arg2
 *   int[24]xor    - returns arg1 # arg2
 *   int[24]not    - returns ~arg1
 *   int[24]shl    - returns arg1 << arg2
 *   int[24]shr    - returns arg1 >> arg2
 */
export function int4and(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return Int32GetDatum(arg1 & arg2);
}

export function int4or(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return Int32GetDatum(arg1 | arg2);
}

export function int4xor(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return Int32GetDatum(arg1 ^ arg2);
}

export function int4shl(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return Int32GetDatum(arg1 << arg2);
}

export function int4shr(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return Int32GetDatum(arg1 >> arg2);
}

export function int4not(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  return Int32GetDatum(~arg1);
}

export function int2and(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  return Int16GetDatum(toInt16(arg1 & arg2));
}

export function int2or(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  return Int16GetDatum(toInt16(arg1 | arg2));
}

export function int2xor(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  return Int16GetDatum(toInt16(arg1 ^ arg2));
}

export function int2not(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  return Int16GetDatum(toInt16(~arg1));
}

export function int2shl(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return Int16GetDatum(toInt16(arg1 << arg2));
}

export function int2shr(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return Int16GetDatum(toInt16(arg1 >> arg2));
}

/** non-persistent numeric series generator */
export function generate_series_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  return generate_series_step_int4(fcinfo);
}

export function generate_series_step_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  let $n: number;
  let funcctx: FuncCallContext = null;
  let fctx: generate_series_fctx = null;
  let result: number = 0;
  let oldcontext: MemoryContextData = null;
  // stuff done only on the first call of the function
  if (fcinfo.flinfo.fn_extra === null) {
    const start: number = DatumGetInt32(fcinfo.args[0].value);
    const finish: number = DatumGetInt32(fcinfo.args[1].value);
    let step: number = 1;
    // see if we were given an explicit step size
    if (fcinfo.nargs === 3) {
      step = DatumGetInt32(fcinfo.args[2].value);
    }
    if (step === 0) {
      throw ereport(21, $c, 1557, 'generate_series_step_int4')(errcode(50856066), errmsg("step size cannot equal zero"));
    }
    // create a function context for cross-call persistence
    funcctx = init_MultiFuncCall(fcinfo);
    // switch to memory context appropriate for multiple function calls
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    // allocate memory for user context
    fctx = new generate_series_fctx();
    // Use fctx to keep state from call to call. Seed current with the
    // original start value
    fctx.current = start;
    fctx.finish = finish;
    fctx.step = step;
    funcctx.user_fctx = fctx;
    MemoryContextSwitchTo(oldcontext);
  }
  // stuff done on every call of the function
  funcctx = per_MultiFuncCall(fcinfo);
  // get the saved state and use current as the result for this iteration
  fctx = funcctx.user_fctx;
  result = fctx.current;
  if (fctx.step > 0 && fctx.current <= fctx.finish || fctx.step < 0 && fctx.current >= fctx.finish) {
    // Increment current in preparation for next iteration. If next-value
    // computation overflows, this is the final result.
    if (($n = fctx.current + fctx.step) !== (fctx.current = $n | 0)) {
      fctx.step = 0;
    }
    // do when there is more left to send
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return Int32GetDatum(result);
    }
  } else {
    // do when there is no more left
    {
      let rsi: ReturnSetInfo = null;
      end_MultiFuncCall(fcinfo, funcctx);
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprEndResult;
      fcinfo.isnull = true;
      return 0;
    }
  }
}

/** Planner support function for generate_series(int4, int4 [, int4]) */
export function generate_series_int4_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  let ret: Node = null;
  if (rawreq.type === T_SupportRequestRows) {
    // Try to estimate the number of rows returned
    const req: SupportRequestRows = rawreq as any as SupportRequestRows;
    if (is_funcclause(req.node)) { // be paranoid
      const args: List = (req.node as any as FuncExpr).args;
      let arg1: Node = null;
      let arg2: Node = null;
      let arg3: Node = null;
      // We can use estimated argument values here
      arg1 = estimate_expression_value(req.root, list_nth_cell(args, 0).ptr_value);
      arg2 = estimate_expression_value(req.root, list_nth_cell(args, 1).ptr_value);
      if (list_length(args) >= 3) {
        arg3 = estimate_expression_value(req.root, list_nth_cell(args, 2).ptr_value);
      } else {
        arg3 = null;
      }
      // If any argument is constant NULL, we can safely assume that
      // zero rows are returned.  Otherwise, if they're all non-NULL
      // constants, we can calculate the number of rows that will be
      // returned.  Use double arithmetic to avoid overflow hazards.
      if (arg1.type === T_Const && (arg1 as any as Const).constisnull || arg2.type === T_Const && (arg2 as any as Const).constisnull || arg3 !== null && arg3.type === T_Const && (arg3 as any as Const).constisnull) {
        req.rows = 0;
        ret = req as any as Node;
      } else if (arg1.type === T_Const && arg2.type === T_Const && (arg3 === null || arg3.type === T_Const)) {
        let start: number = 0;
        let finish: number = 0;
        let step: number = 0;
        start = DatumGetInt32((arg1 as any as Const).constvalue);
        finish = DatumGetInt32((arg2 as any as Const).constvalue);
        step = arg3 ? DatumGetInt32((arg3 as any as Const).constvalue) : 1;
        // This equation works for either sign of step
        if (step !== 0) {
          req.rows = floor((finish - start + step) / step);
          ret = req as any as Node;
        }
      }
    }
  }
  return ret ?? 0;
}

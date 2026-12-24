// int8.c
//   Internal 64-bit integer operations
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/adt/int8.c
import { pq_begintypsend, pq_endtypsend, pq_getmsgint64 } from '../../libpq/pqformat.ts';
import { estimate_expression_value, expr_is_nonnullable } from '../../optimizer/util/clauses.ts';
import { pg_strtoint64_safe } from './numutils.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { end_MultiFuncCall, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendint64 } from '../../../include/libpq/pqformat.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { is_funcclause } from '../../../include/nodes/nodeFuncs.inline.ts';
import { T_Aggref, T_Const, T_SupportRequestRows, T_SupportRequestSimplifyAggref, T_SupportRequestWFuncMonotonic } from '../../../include/nodes/nodes.ts';
import { FRAMEOPTION_END_UNBOUNDED_FOLLOWING, FRAMEOPTION_EXCLUDE_CURRENT_ROW, FRAMEOPTION_EXCLUSION, FRAMEOPTION_RANGE, FRAMEOPTION_START_UNBOUNDED_PRECEDING } from '../../../include/nodes/parsenodes.ts';
import { list_length, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { MONOTONICFUNC_BOTH, MONOTONICFUNC_DECREASING, MONOTONICFUNC_INCREASING, MONOTONICFUNC_NONE } from '../../../include/nodes/plannodes.ts';
import { Aggref } from '../../../include/nodes/primnodes.ts';
import { NOTNULL_SOURCE_HASHTABLE } from '../../../include/optimizer/optimizer.ts';
import { F_COUNT_, F_COUNT_ANY } from '../../../include/utils/fmgroids.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { Datum, Layout, Ptr, Struct, elemAt, makeNode, memcpy, newBytes, sizeof } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetFloat4, DatumGetFloat8, DatumGetInt16, DatumGetInt32, DatumGetInt64, DatumGetObjectId, DatumGetPointer, Float4GetDatum, Float8GetDatum, Int16GetDatum, Int32GetDatum, Int64GetDatum, ObjectId8GetDatum, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { ereport, errsave } from '../../../runtime/error.ts';
import { floor, rint } from '../../../runtime/libc.ts';
import { palloc } from '../../../runtime/memory.ts';
import { pg_lltoa } from '../../../runtime/text.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { MonotonicFunction } from '../../../include/nodes/plannodes.ts';
import type { Const, Expr, FuncExpr, TargetEntry, WindowFunc } from '../../../include/nodes/primnodes.ts';
import type { SupportRequestRows, SupportRequestSimplifyAggref, SupportRequestWFuncMonotonic } from '../../../include/nodes/supportnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

export class generate_series_fctx extends Struct {
  current: bigint = 0n;
  finish: bigint = 0n;
  step: bigint = 0n;
  $copy(s: any): void { this.current = s.current; this.finish = s.finish; this.step = s.step; }
  $clear(): void { this.current = 0n; this.finish = 0n; this.step = 0n; }
  static at(p: generate_series_fctx, i: number): generate_series_fctx { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["current", 0, "i64", 0], ["finish", 8, "i64", 0], ["step", 16, "i64", 0]];
}

/** For error reports. */
const $c = 'int8.c';

// *
// *    Routines for 64-bit integers.
// *

// Formatting and conversion routines.

/** int8in() */
export function int8in(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: Ptr = DatumGetCString(fcinfo.args[0].value);
  return Int64GetDatum(pg_strtoint64_safe(num, fcinfo.context));
}

/** int8out() */
export function int8out(fcinfo: FunctionCallInfoBaseData): Datum {
  const val: bigint = DatumGetInt64(fcinfo.args[0].value);
  let result: Ptr = null;
  let len: number = 0;
  const buf = newBytes(21);
  len = pg_lltoa(val, buf) + 1;
  // Since the length is already known, we do a manual palloc() and memcpy()
  // to avoid the strlen() call that would otherwise be done in pstrdup().
  result = palloc(len);
  memcpy(result, buf, len);
  return CStringGetDatum(result);
}

/** int8recv      - converts external binary format to int8 */
export function int8recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  return Int64GetDatum(pq_getmsgint64(buf));
}

/** int8send      - converts int8 to binary format */
export function int8send(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint64(buf, BigInt.asUintN(64, arg1));
  return pq_endtypsend(buf) ?? 0;
}

// Relational operators for int8s, including cross-data-type comparisons.

/**
 * int8relop()
 * Is val1 relop val2?
 */
export function int8eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const val2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return BoolGetDatum(val1 === val2);
}

export function int8ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const val2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return BoolGetDatum(val1 !== val2);
}

export function int8lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const val2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return BoolGetDatum(val1 < val2);
}

export function int8gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const val2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return BoolGetDatum(val1 > val2);
}

export function int8le(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const val2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return BoolGetDatum(val1 <= val2);
}

export function int8ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const val2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return BoolGetDatum(val1 >= val2);
}

/**
 * int84relop()
 * Is 64-bit val1 relop 32-bit val2?
 */
export function int84eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const val2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(val1 === BigInt(val2));
}

export function int84ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const val2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(val1 !== BigInt(val2));
}

export function int84lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const val2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(val1 < BigInt(val2));
}

export function int84gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const val2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(val1 > BigInt(val2));
}

export function int84le(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const val2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(val1 <= BigInt(val2));
}

export function int84ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const val2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(val1 >= BigInt(val2));
}

/**
 * int48relop()
 * Is 32-bit val1 relop 64-bit val2?
 */
export function int48eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: number = DatumGetInt32(fcinfo.args[0].value);
  const val2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return BoolGetDatum(BigInt(val1) === val2);
}

export function int48ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: number = DatumGetInt32(fcinfo.args[0].value);
  const val2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return BoolGetDatum(BigInt(val1) !== val2);
}

export function int48lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: number = DatumGetInt32(fcinfo.args[0].value);
  const val2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return BoolGetDatum(BigInt(val1) < val2);
}

export function int48gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: number = DatumGetInt32(fcinfo.args[0].value);
  const val2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return BoolGetDatum(BigInt(val1) > val2);
}

export function int48le(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: number = DatumGetInt32(fcinfo.args[0].value);
  const val2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return BoolGetDatum(BigInt(val1) <= val2);
}

export function int48ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: number = DatumGetInt32(fcinfo.args[0].value);
  const val2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return BoolGetDatum(BigInt(val1) >= val2);
}

/**
 * int82relop()
 * Is 64-bit val1 relop 16-bit val2?
 */
export function int82eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const val2: number = DatumGetInt16(fcinfo.args[1].value);
  return BoolGetDatum(val1 === BigInt(val2));
}

export function int82ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const val2: number = DatumGetInt16(fcinfo.args[1].value);
  return BoolGetDatum(val1 !== BigInt(val2));
}

export function int82lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const val2: number = DatumGetInt16(fcinfo.args[1].value);
  return BoolGetDatum(val1 < BigInt(val2));
}

export function int82gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const val2: number = DatumGetInt16(fcinfo.args[1].value);
  return BoolGetDatum(val1 > BigInt(val2));
}

export function int82le(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const val2: number = DatumGetInt16(fcinfo.args[1].value);
  return BoolGetDatum(val1 <= BigInt(val2));
}

export function int82ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const val2: number = DatumGetInt16(fcinfo.args[1].value);
  return BoolGetDatum(val1 >= BigInt(val2));
}

/**
 * int28relop()
 * Is 16-bit val1 relop 64-bit val2?
 */
export function int28eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: number = DatumGetInt16(fcinfo.args[0].value);
  const val2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return BoolGetDatum(BigInt(val1) === val2);
}

export function int28ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: number = DatumGetInt16(fcinfo.args[0].value);
  const val2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return BoolGetDatum(BigInt(val1) !== val2);
}

export function int28lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: number = DatumGetInt16(fcinfo.args[0].value);
  const val2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return BoolGetDatum(BigInt(val1) < val2);
}

export function int28gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: number = DatumGetInt16(fcinfo.args[0].value);
  const val2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return BoolGetDatum(BigInt(val1) > val2);
}

export function int28le(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: number = DatumGetInt16(fcinfo.args[0].value);
  const val2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return BoolGetDatum(BigInt(val1) <= val2);
}

export function int28ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const val1: number = DatumGetInt16(fcinfo.args[0].value);
  const val2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return BoolGetDatum(BigInt(val1) >= val2);
}

/**
 * in_range support function for int8.
 *
 * Note: we needn't supply int8_int4 or int8_int2 variants, as implicit
 * coercion of the offset value takes care of those scenarios just as well.
 */
export function in_range_int8_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const val: bigint = DatumGetInt64(fcinfo.args[0].value);
  const base: bigint = DatumGetInt64(fcinfo.args[1].value);
  let offset: bigint = DatumGetInt64(fcinfo.args[2].value);
  const sub: boolean = DatumGetBool(fcinfo.args[3].value);
  const less: boolean = DatumGetBool(fcinfo.args[4].value);
  let sum: bigint = 0n;
  if (offset < 0n) {
    throw ereport(21, $c, 418, 'in_range_int8_int8')(errcode(50593922), errmsg("invalid preceding or following size in window function"));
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

/** Arithmetic operators on 64-bit integers. */
export function int8um(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: bigint = DatumGetInt64(fcinfo.args[0].value);
  let result: bigint = 0n;
  if (arg === -9223372036854775808n) {
    throw ereport(21, $c, 453, 'int8um')(errcode(50331778), errmsg("bigint out of range"));
  }
  result = BigInt.asIntN(64, -arg);
  return Int64GetDatum(result);
}

export function int8up(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: bigint = DatumGetInt64(fcinfo.args[0].value);
  return Int64GetDatum(arg);
}

export function int8pl(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (($b = arg1 + arg2) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 476, 'int8pl')(errcode(50331778), errmsg("bigint out of range"));
  }
  return Int64GetDatum(result);
}

export function int8mi(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (($b = arg1 - arg2) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 490, 'int8mi')(errcode(50331778), errmsg("bigint out of range"));
  }
  return Int64GetDatum(result);
}

export function int8mul(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (($b = arg1 * arg2) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 504, 'int8mul')(errcode(50331778), errmsg("bigint out of range"));
  }
  return Int64GetDatum(result);
}

export function int8div(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (arg2 === 0n) {
    throw ereport(21, $c, 519, 'int8div')(errcode(33816706), errmsg("division by zero"));
    // ensure compiler realizes we mustn't reach the division (gcc bug)
    fcinfo.isnull = true;
    return 0;
  }
  // INT64_MIN / -1 is problematic, since the result can't be represented on
  // a two's-complement machine.  Some machines produce INT64_MIN, some
  // produce zero, some throw an exception.  We can dodge the problem by
  // recognizing that division by -1 is the same as negation.
  if (arg2 === -1n) {
    if (arg1 === -9223372036854775808n) {
      throw ereport(21, $c, 535, 'int8div')(errcode(50331778), errmsg("bigint out of range"));
    }
    result = BigInt.asIntN(64, -arg1);
    return Int64GetDatum(result);
  }
  // No overflow is possible
  result = arg1 / arg2;
  return Int64GetDatum(result);
}

/**
 * int8abs()
 * Absolute value
 */
export function int8abs(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  let result: bigint = 0n;
  if (arg1 === -9223372036854775808n) {
    throw ereport(21, $c, 560, 'int8abs')(errcode(50331778), errmsg("bigint out of range"));
  }
  result = arg1 < 0n ? BigInt.asIntN(64, -arg1) : arg1;
  return Int64GetDatum(result);
}

/**
 * int8mod()
 * Modulo operation.
 */
export function int8mod(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  if (arg2 === 0n) {
    throw ereport(21, $c, 579, 'int8mod')(errcode(33816706), errmsg("division by zero"));
    // ensure compiler realizes we mustn't reach the division (gcc bug)
    fcinfo.isnull = true;
    return 0;
  }
  // Some machines throw a floating-point exception for INT64_MIN % -1,
  // which is a bit silly since the correct answer is perfectly
  // well-defined, namely zero.
  if (arg2 === -1n) {
    return Int64GetDatum(0n);
  }
  // No overflow is possible
  return Int64GetDatum(arg1 % arg2);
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
 * Special care must be taken if either input is INT64_MIN ---
 * gcd(0, INT64_MIN), gcd(INT64_MIN, 0) and gcd(INT64_MIN, INT64_MIN) are
 * all equal to abs(INT64_MIN), which cannot be represented as a 64-bit signed
 * integer.
 */
export function int8gcd_internal(arg1: bigint, arg2: bigint): bigint {
  let swap: bigint = 0n;
  let a1: bigint = 0n;
  let a2: bigint = 0n;
  // Put the greater absolute value in arg1.
  //
  // This would happen automatically in the loop below, but avoids an
  // expensive modulo operation, and simplifies the special-case handling
  // for INT64_MIN below.
  //
  // We do this in negative space in order to handle INT64_MIN.
  a1 = arg1 < 0n ? arg1 : BigInt.asIntN(64, -arg1);
  a2 = arg2 < 0n ? arg2 : BigInt.asIntN(64, -arg2);
  if (a1 > a2) {
    swap = arg1;
    arg1 = arg2;
    arg2 = swap;
  }
  // Special care needs to be taken with INT64_MIN.  See comments above.
  if (arg1 === -9223372036854775808n) {
    if (arg2 === 0n || arg2 === -9223372036854775808n) {
      throw ereport(21, $c, 643, 'int8gcd_internal')(errcode(50331778), errmsg("bigint out of range"));
    }
    // Some machines throw a floating-point exception for INT64_MIN % -1,
    // which is a bit silly since the correct answer is perfectly
    // well-defined, namely zero.  Guard against this and just return the
    // result, gcd(INT64_MIN, -1) = 1.
    if (arg2 === -1n) {
      return 1n;
    }
  }
  // Use the Euclidean algorithm to find the GCD
  while (arg2 !== 0n) {
    swap = arg2;
    arg2 = arg1 % arg2;
    arg1 = swap;
  }
  // Make sure the result is positive. (We know we don't have INT64_MIN
  // anymore).
  if (arg1 < 0n) {
    arg1 = BigInt.asIntN(64, -arg1);
  }
  return arg1;
}

export function int8gcd(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  let result: bigint = 0n;
  result = int8gcd_internal(arg1, arg2);
  return Int64GetDatum(result);
}

/** Least Common Multiple */
export function int8lcm(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  let arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  let gcd: bigint = 0n;
  let result: bigint = 0n;
  // Handle lcm(x, 0) = lcm(0, x) = 0 as a special case.  This prevents a
  // division-by-zero error below when x is zero, and an overflow error from
  // the GCD computation when x = INT64_MIN.
  if (arg1 === 0n || arg2 === 0n) {
    return Int64GetDatum(0n);
  }
  // lcm(x, y) = abs(x / gcd(x, y) * y)
  gcd = int8gcd_internal(arg1, arg2);
  arg1 = arg1 / gcd;
  if (($b = arg1 * arg2) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 711, 'int8lcm')(errcode(50331778), errmsg("bigint out of range"));
  }
  // If the result is INT64_MIN, it cannot be represented.
  if (result === -9223372036854775808n) {
    throw ereport(21, $c, 717, 'int8lcm')(errcode(50331778), errmsg("bigint out of range"));
  }
  if (result < 0n) {
    result = BigInt.asIntN(64, -result);
  }
  return Int64GetDatum(result);
}

export function int8inc(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const arg: bigint = DatumGetInt64(fcinfo.args[0].value);
  let result: bigint = 0n;
  if (($b = arg + 1n) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 734, 'int8inc')(errcode(50331778), errmsg("bigint out of range"));
  }
  return Int64GetDatum(result);
}

export function int8dec(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const arg: bigint = DatumGetInt64(fcinfo.args[0].value);
  let result: bigint = 0n;
  if (($b = arg - 1n) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 748, 'int8dec')(errcode(50331778), errmsg("bigint out of range"));
  }
  return Int64GetDatum(result);
}

/**
 * These functions are exactly like int8inc/int8dec but are used for
 * aggregates that count only non-null values.  Since the functions are
 * declared strict, the null checks happen before we ever get here, and all we
 * need do is increment the state value.  We could actually make these pg_proc
 * entries point right at int8inc/int8dec, but then the opr_sanity regression
 * test would complain about mismatched entries for a built-in function.
 */
export function int8inc_any(fcinfo: FunctionCallInfoBaseData): Datum {
  return int8inc(fcinfo);
}

export function int8inc_float8_float8(fcinfo: FunctionCallInfoBaseData): Datum {
  return int8inc(fcinfo);
}

export function int8dec_any(fcinfo: FunctionCallInfoBaseData): Datum {
  return int8dec(fcinfo);
}

/**
 * int8inc_support
 *   prosupport function for int8inc() and int8inc_any()
 */
export function int8inc_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  if (rawreq.type === T_SupportRequestWFuncMonotonic) {
    const req: SupportRequestWFuncMonotonic = rawreq as any as SupportRequestWFuncMonotonic;
    let monotonic: MonotonicFunction = MONOTONICFUNC_NONE;
    const frameOptions: number = req.window_clause.frameOptions;
    // Because an EXCLUDE clauses in the window definition can exclude
    // rows that have previously been included in the aggregate result for
    // prior rows, this can break the monotonic properties that might
    // otherwise be guaranteed.  There's a narrow set of circumstances
    // that can be guaranteed, which we check for below.
    if (frameOptions & FRAMEOPTION_EXCLUSION) {
      const wfunc: WindowFunc = req.window_func;
      // To add handling for all valid monotonic cases with an EXCLUDE
      // clause is complex and likely not worth troubling over.  For
      // now, just bail unless we see EXCLUDE CURRENT ROW with COUNT(*)
      // and no FILTER.  Excluding the current row is fine when using
      // COUNT(*) as this always reduces the count by 1.  The same isn't
      // true for COUNY(ANY) as a NULL won't be counted, and a
      // subsequent non-NULL could make the count decrease.
      if ((frameOptions & FRAMEOPTION_EXCLUDE_CURRENT_ROW) === 0 || wfunc.winfnoid !== F_COUNT_ || wfunc.aggfilter !== null) {
        req.monotonic = MONOTONICFUNC_NONE;
        return req ?? 0;
      }
    }
    // No ORDER BY clause and RANGE mode means all rows are peers.
    if (req.window_clause.orderClause === null && (frameOptions & FRAMEOPTION_RANGE) !== 0) {
      monotonic = MONOTONICFUNC_BOTH;
    } else {
      // Otherwise take into account the frame options.  When the frame
      // bound is the start of the window then the resulting value can
      // never decrease, therefore is monotonically increasing
      if (frameOptions & FRAMEOPTION_START_UNBOUNDED_PRECEDING) {
        monotonic = (monotonic | MONOTONICFUNC_INCREASING) >>> 0;
      }
      // Likewise, if the frame bound is the end of the window then the
      // resulting value can never decrease.
      if (frameOptions & FRAMEOPTION_END_UNBOUNDED_FOLLOWING) {
        monotonic = (monotonic | MONOTONICFUNC_DECREASING) >>> 0;
      }
    }
    req.monotonic = monotonic;
    return req ?? 0;
  }
  if (rawreq.type === T_SupportRequestSimplifyAggref) {
    const req: SupportRequestSimplifyAggref = rawreq as any as SupportRequestSimplifyAggref;
    const agg: Aggref = req.aggref;
    // Check for COUNT(ANY) and try to convert to COUNT(*). The input
    // argument cannot be NULL, we can't have an ORDER BY / DISTINCT in
    // the aggregate, and agglevelsup must be 0.
    //
    // Technically COUNT(ANY) must have 1 arg, but be paranoid and check.
    if (agg.aggfnoid === F_COUNT_ANY && list_length(agg.args) === 1) {
      const tle: TargetEntry = list_nth_cell(agg.args, 0).ptr_value;
      const arg: Expr = tle.expr;
      // Check for unsupported cases
      if (agg.aggdistinct !== null || agg.aggorder !== null || agg.agglevelsup !== 0) {
        return 0;
      }
      // If the arg isn't NULLable, do the conversion
      if (expr_is_nonnullable(req.root, arg, NOTNULL_SOURCE_HASHTABLE)) {
        let newagg: Aggref = null;
        // We don't expect these to have been set yet
        // Convert COUNT(ANY) to COUNT(*) by making a new Aggref
        newagg = makeNode(Aggref, T_Aggref);
        newagg.$set(agg);
        newagg.aggfnoid = F_COUNT_;
        // count(*) has no args
        newagg.aggargtypes = null;
        newagg.args = null;
        newagg.aggstar = true;
        newagg.location = -1;
        return newagg ?? 0;
      }
    }
  }
  return 0;
}

export function int8larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  let result: bigint = 0n;
  result = arg1 > arg2 ? arg1 : arg2;
  return Int64GetDatum(result);
}

export function int8smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  let result: bigint = 0n;
  result = arg1 < arg2 ? arg1 : arg2;
  return Int64GetDatum(result);
}

export function int84pl(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (($b = arg1 + BigInt(arg2)) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 936, 'int84pl')(errcode(50331778), errmsg("bigint out of range"));
  }
  return Int64GetDatum(result);
}

export function int84mi(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (($b = arg1 - BigInt(arg2)) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 950, 'int84mi')(errcode(50331778), errmsg("bigint out of range"));
  }
  return Int64GetDatum(result);
}

export function int84mul(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (($b = arg1 * BigInt(arg2)) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 964, 'int84mul')(errcode(50331778), errmsg("bigint out of range"));
  }
  return Int64GetDatum(result);
}

export function int84div(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (arg2 === 0) {
    throw ereport(21, $c, 979, 'int84div')(errcode(33816706), errmsg("division by zero"));
    // ensure compiler realizes we mustn't reach the division (gcc bug)
    fcinfo.isnull = true;
    return 0;
  }
  // INT64_MIN / -1 is problematic, since the result can't be represented on
  // a two's-complement machine.  Some machines produce INT64_MIN, some
  // produce zero, some throw an exception.  We can dodge the problem by
  // recognizing that division by -1 is the same as negation.
  if (arg2 === -1) {
    if (arg1 === -9223372036854775808n) {
      throw ereport(21, $c, 995, 'int84div')(errcode(50331778), errmsg("bigint out of range"));
    }
    result = BigInt.asIntN(64, -arg1);
    return Int64GetDatum(result);
  }
  // No overflow is possible
  result = arg1 / BigInt(arg2);
  return Int64GetDatum(result);
}

export function int48pl(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (($b = BigInt(arg1) + arg2) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 1017, 'int48pl')(errcode(50331778), errmsg("bigint out of range"));
  }
  return Int64GetDatum(result);
}

export function int48mi(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (($b = BigInt(arg1) - arg2) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 1031, 'int48mi')(errcode(50331778), errmsg("bigint out of range"));
  }
  return Int64GetDatum(result);
}

export function int48mul(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (($b = BigInt(arg1) * arg2) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 1045, 'int48mul')(errcode(50331778), errmsg("bigint out of range"));
  }
  return Int64GetDatum(result);
}

export function int48div(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  if (arg2 === 0n) {
    throw ereport(21, $c, 1059, 'int48div')(errcode(33816706), errmsg("division by zero"));
    // ensure compiler realizes we mustn't reach the division (gcc bug)
    fcinfo.isnull = true;
    return 0;
  }
  // No overflow is possible
  return Int64GetDatum(BigInt(arg1) / arg2);
}

export function int82pl(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (($b = arg1 + BigInt(arg2)) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 1078, 'int82pl')(errcode(50331778), errmsg("bigint out of range"));
  }
  return Int64GetDatum(result);
}

export function int82mi(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (($b = arg1 - BigInt(arg2)) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 1092, 'int82mi')(errcode(50331778), errmsg("bigint out of range"));
  }
  return Int64GetDatum(result);
}

export function int82mul(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (($b = arg1 * BigInt(arg2)) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 1106, 'int82mul')(errcode(50331778), errmsg("bigint out of range"));
  }
  return Int64GetDatum(result);
}

export function int82div(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: number = DatumGetInt16(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (arg2 === 0) {
    throw ereport(21, $c, 1121, 'int82div')(errcode(33816706), errmsg("division by zero"));
    // ensure compiler realizes we mustn't reach the division (gcc bug)
    fcinfo.isnull = true;
    return 0;
  }
  // INT64_MIN / -1 is problematic, since the result can't be represented on
  // a two's-complement machine.  Some machines produce INT64_MIN, some
  // produce zero, some throw an exception.  We can dodge the problem by
  // recognizing that division by -1 is the same as negation.
  if (arg2 === -1) {
    if (arg1 === -9223372036854775808n) {
      throw ereport(21, $c, 1137, 'int82div')(errcode(50331778), errmsg("bigint out of range"));
    }
    result = BigInt.asIntN(64, -arg1);
    return Int64GetDatum(result);
  }
  // No overflow is possible
  result = arg1 / BigInt(arg2);
  return Int64GetDatum(result);
}

export function int28pl(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (($b = BigInt(arg1) + arg2) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 1159, 'int28pl')(errcode(50331778), errmsg("bigint out of range"));
  }
  return Int64GetDatum(result);
}

export function int28mi(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (($b = BigInt(arg1) - arg2) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 1173, 'int28mi')(errcode(50331778), errmsg("bigint out of range"));
  }
  return Int64GetDatum(result);
}

export function int28mul(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (($b = BigInt(arg1) * arg2) !== (result = BigInt.asIntN(64, $b))) {
    throw ereport(21, $c, 1187, 'int28mul')(errcode(50331778), errmsg("bigint out of range"));
  }
  return Int64GetDatum(result);
}

export function int28div(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt16(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  if (arg2 === 0n) {
    throw ereport(21, $c, 1201, 'int28div')(errcode(33816706), errmsg("division by zero"));
    // ensure compiler realizes we mustn't reach the division (gcc bug)
    fcinfo.isnull = true;
    return 0;
  }
  // No overflow is possible
  return Int64GetDatum(BigInt(arg1) / arg2);
}

/**
 * Binary arithmetics
 *
 *   int8and    - returns arg1 & arg2
 *   int8or    - returns arg1 | arg2
 *   int8xor    - returns arg1 # arg2
 *   int8not    - returns ~arg1
 *   int8shl    - returns arg1 << arg2
 *   int8shr    - returns arg1 >> arg2
 */
export function int8and(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return Int64GetDatum(arg1 & arg2);
}

export function int8or(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return Int64GetDatum(arg1 | arg2);
}

export function int8xor(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: bigint = DatumGetInt64(fcinfo.args[1].value);
  return Int64GetDatum(arg1 ^ arg2);
}

export function int8not(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  return Int64GetDatum(BigInt.asIntN(64, ~arg1));
}

export function int8shl(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return Int64GetDatum(BigInt.asIntN(64, arg1 << BigInt(arg2 & 63)));
}

export function int8shr(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: bigint = DatumGetInt64(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return Int64GetDatum(arg1 >> BigInt(arg2 & 63));
}

/** Conversion operators. */
export function int48(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: number = DatumGetInt32(fcinfo.args[0].value);
  return Int64GetDatum(BigInt(arg));
}

export function int84(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: bigint = DatumGetInt64(fcinfo.args[0].value);
  if (arg < -2147483648n || arg > 2147483647n) {
    errsave(fcinfo.context, $c, 1294, 'int84')?.(errcode(50331778), errmsg("integer out of range"));
    return 0;
  }
  return Int32GetDatum(Number(BigInt.asIntN(32, arg)));
}

export function int28(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: number = DatumGetInt16(fcinfo.args[0].value);
  return Int64GetDatum(BigInt(arg));
}

export function int82(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: bigint = DatumGetInt64(fcinfo.args[0].value);
  if (arg < -32768n || arg > 32767n) {
    errsave(fcinfo.context, $c, 1315, 'int82')?.(errcode(50331778), errmsg("smallint out of range"));
    return 0;
  }
  return Int16GetDatum(Number(BigInt.asIntN(16, arg)));
}

export function i8tod(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: bigint = DatumGetInt64(fcinfo.args[0].value);
  let result: number = 0;
  result = Number(arg);
  return Float8GetDatum(result);
}

/**
 * dtoi8()
 * Convert float8 to 8-byte integer.
 */
export function dtoi8(fcinfo: FunctionCallInfoBaseData): Datum {
  let num: number = DatumGetFloat8(fcinfo.args[0].value);
  // Get rid of any fractional part in the input.  This is so we don't fail
  // on just-out-of-range values that would round into range.  Note
  // assumption that rint() will pass through a NaN or Inf unchanged.
  num = rint(num);
  // Range check
  if (Number.isNaN(num) || !(num >= -9223372036854775808 && num < -(-9223372036854775808))) {
    errsave(fcinfo.context, $c, 1351, 'dtoi8')?.(errcode(50331778), errmsg("bigint out of range"));
    return 0;
  }
  return Int64GetDatum(BigInt(Math.trunc(num)));
}

export function i8tof(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: bigint = DatumGetInt64(fcinfo.args[0].value);
  let result: number = 0;
  result = Math.fround(Number(arg));
  return Float4GetDatum(result);
}

/**
 * ftoi8()
 * Convert float4 to 8-byte integer.
 */
export function ftoi8(fcinfo: FunctionCallInfoBaseData): Datum {
  let num: number = DatumGetFloat4(fcinfo.args[0].value);
  // Get rid of any fractional part in the input.  This is so we don't fail
  // on just-out-of-range values that would round into range.  Note
  // assumption that rint() will pass through a NaN or Inf unchanged.
  num = Math.fround(rint(num));
  // Range check
  if (Number.isNaN(num) || !(num >= Math.fround(-9223372036854775808) && num < -Math.fround(-9223372036854775808))) {
    errsave(fcinfo.context, $c, 1387, 'ftoi8')?.(errcode(50331778), errmsg("bigint out of range"));
    return 0;
  }
  return Int64GetDatum(BigInt(Math.trunc(num)));
}

export function i8tooid(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: bigint = DatumGetInt64(fcinfo.args[0].value);
  if (arg < 0n || arg > 4294967295n) {
    errsave(fcinfo.context, $c, 1400, 'i8tooid')?.(errcode(50331778), errmsg("OID out of range"));
    return 0;
  }
  return ObjectIdGetDatum(Number(BigInt.asUintN(32, arg)));
}

export function oidtoi8(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: Oid = DatumGetObjectId(fcinfo.args[0].value);
  return Int64GetDatum(BigInt(arg));
}

export function oidtooid8(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: Oid = DatumGetObjectId(fcinfo.args[0].value);
  return ObjectId8GetDatum(BigInt(arg));
}

/** non-persistent numeric series generator */
export function generate_series_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  return generate_series_step_int8(fcinfo);
}

export function generate_series_step_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  let $b: bigint;
  let funcctx: FuncCallContext = null;
  let fctx: generate_series_fctx = null;
  let result: bigint = 0n;
  let oldcontext: MemoryContextData = null;
  // stuff done only on the first call of the function
  if (fcinfo.flinfo.fn_extra === null) {
    const start: bigint = DatumGetInt64(fcinfo.args[0].value);
    const finish: bigint = DatumGetInt64(fcinfo.args[1].value);
    let step: bigint = 1n;
    // see if we were given an explicit step size
    if (fcinfo.nargs === 3) {
      step = DatumGetInt64(fcinfo.args[2].value);
    }
    if (step === 0n) {
      throw ereport(21, $c, 1451, 'generate_series_step_int8')(errcode(50856066), errmsg("step size cannot equal zero"));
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
  if (fctx.step > 0n && fctx.current <= fctx.finish || fctx.step < 0n && fctx.current >= fctx.finish) {
    // Increment current in preparation for next iteration. If next-value
    // computation overflows, this is the final result.
    if (($b = fctx.current + fctx.step) !== (fctx.current = BigInt.asIntN(64, $b))) {
      fctx.step = 0n;
    }
    // do when there is more left to send
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return Int64GetDatum(result);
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

/** Planner support function for generate_series(int8, int8 [, int8]) */
export function generate_series_int8_support(fcinfo: FunctionCallInfoBaseData): Datum {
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
        start = Number(DatumGetInt64((arg1 as any as Const).constvalue));
        finish = Number(DatumGetInt64((arg2 as any as Const).constvalue));
        step = Number(arg3 ? DatumGetInt64((arg3 as any as Const).constvalue) : 1n);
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

// bool.c
//   Functions for the built-in type "bool".
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/bool.c
import { AggCheckCallContext } from '../../executor/nodeAgg.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgbyte } from '../../libpq/pqformat.ts';
import { cstring_to_text } from './varlena.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { hash_uint32, hash_uint32_extended } from '../../../include/common/hashfn.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendbyte } from '../../../include/libpq/pqformat.inline.ts';
import { _ISspace } from '../../../include/system.ts';
import { pg_strncasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, elemAt, memOf, offOf, ptrTo, toInt8 } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetInt64, DatumGetPointer } from '../../../runtime/datum.ts';
import { elog, errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc, strlen } from '../../../runtime/libc.ts';
import { palloc } from '../../../runtime/memory.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';

export class BoolAggState extends Struct {
  /** number of non-null values aggregated */
  aggcount: bigint = 0n;
  /** number of values aggregated that are true */
  aggtrue: bigint = 0n;
  $copy(s: any): void { this.aggcount = s.aggcount; this.aggtrue = s.aggtrue; }
  $clear(): void { this.aggcount = 0n; this.aggtrue = 0n; }
  static at(p: BoolAggState, i: number): BoolAggState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["aggcount", 0, "i64", 0], ["aggtrue", 8, "i64", 0]];
}

/** For error reports. */
const $c = 'bool.c';

/**
 * Try to interpret value as boolean value.  Valid values are: true,
 * false, yes, no, on, off, 1, 0; as well as unique prefixes thereof.
 * If the string parses okay, return true, else false.
 * If okay and result is not NULL, return the value in *result.
 */
export function parse_bool(value: Ptr, result: Arr<boolean>): boolean {
  return parse_bool_with_len(value, strlen(value), result);
}

export function parse_bool_with_len(value: Ptr, len: number, result: Arr<boolean>): boolean {
  // Check the most-used possibilities first.
  switch (value.$m.i8[value.$o]) {
    case 116 /* 't' */:
    case 84 /* 'T' */:
      if (pg_strncasecmp(value, $("true"), len) === 0) {
        if (result) {
          result[0] = true;
        }
        return true;
      }
      break;
    case 102 /* 'f' */:
    case 70 /* 'F' */:
      if (pg_strncasecmp(value, $("false"), len) === 0) {
        if (result) {
          result[0] = false;
        }
        return true;
      }
      break;
    case 121 /* 'y' */:
    case 89 /* 'Y' */:
      if (pg_strncasecmp(value, $("yes"), len) === 0) {
        if (result) {
          result[0] = true;
        }
        return true;
      }
      break;
    case 110 /* 'n' */:
    case 78 /* 'N' */:
      if (pg_strncasecmp(value, $("no"), len) === 0) {
        if (result) {
          result[0] = false;
        }
        return true;
      }
      break;
    case 111 /* 'o' */:
    case 79 /* 'O' */:
      // 'o' is not unique enough
      if (pg_strncasecmp(value, $("on"), len > 2 ? len : 2) === 0) {
        if (result) {
          result[0] = true;
        }
        return true;
      } else if (pg_strncasecmp(value, $("off"), len > 2 ? len : 2) === 0) {
        if (result) {
          result[0] = false;
        }
        return true;
      }
      break;
    case 49 /* '1' */:
      if (len === 1) {
        if (result) {
          result[0] = true;
        }
        return true;
      }
      break;
    case 48 /* '0' */:
      if (len === 1) {
        if (result) {
          result[0] = false;
        }
        return true;
      }
      break;
    default:
      break;
  }
  if (result) {
    result[0] = false; // suppress compiler warning
  }
  return false;
}

// USER I/O ROUTINES                             *

/** boolin      - input function for type boolean */
export function boolin(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_str: Ptr = DatumGetCString(fcinfo.args[0].value);
  let str$: Mem = null, str = 0;
  let len: number = 0;
  const result = [false];
  // Skip leading and trailing whitespace
  str$ = memOf(in_str), str = offOf(in_str);
  while (__ctype_b_loc()[0][str$.i8[str] & 0xff] & _ISspace) {
    str++;
  }
  len = strlen(ptrTo(str$, str));
  while (len > 0 && (__ctype_b_loc()[0][str$.i8[str + (len - 1)] & 0xff] & _ISspace) !== 0) {
    len--;
  }
  if (parse_bool_with_len(ptrTo(str$, str), len, result)) {
    return BoolGetDatum(result[0]);
  }
  errsave(fcinfo.context, $c, 148, 'boolin')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "boolean", in_str));
  return 0;
}

/** boolout      - converts 1 or 0 to "t" or "f" */
export function boolout(fcinfo: FunctionCallInfoBaseData): Datum {
  const b: boolean = DatumGetBool(fcinfo.args[0].value);
  const result: Ptr = palloc(2);
  result.$m.i8[result.$o] = toInt8(b ? 116 /* 't' */ : 102 /* 'f' */);
  result.$m.i8[result.$o + 1] = 0 /* \x0 */;
  return CStringGetDatum(result);
}

/**
 *   boolrecv      - converts external binary format to bool
 *
 * The external representation is one byte.  Any nonzero value is taken
 * as "true".
 */
export function boolrecv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let ext: number = 0;
  ext = pq_getmsgbyte(buf);
  return BoolGetDatum(ext !== 0);
}

/** boolsend      - converts bool to binary format */
export function boolsend(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: boolean = DatumGetBool(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendbyte(buf, (arg1 ? 1 : 0) & 0xff);
  return pq_endtypsend(buf) ?? 0;
}

/**
 *   booltext      - cast function for bool => text
 *
 * We need this because it's different from the behavior of boolout();
 * this function follows the SQL-spec result (except for producing lower case)
 */
export function booltext(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: boolean = DatumGetBool(fcinfo.args[0].value);
  let str: Ptr = null;
  if (arg1) {
    str = $("true");
  } else {
    str = $("false");
  }
  return cstring_to_text(str) ?? 0;
}

/** PUBLIC ROUTINES                             * */
export function booleq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: boolean = DatumGetBool(fcinfo.args[0].value);
  const arg2: boolean = DatumGetBool(fcinfo.args[1].value);
  return BoolGetDatum(arg1 === arg2);
}

export function boolne(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: boolean = DatumGetBool(fcinfo.args[0].value);
  const arg2: boolean = DatumGetBool(fcinfo.args[1].value);
  return BoolGetDatum(arg1 !== arg2);
}

export function boollt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: boolean = DatumGetBool(fcinfo.args[0].value);
  const arg2: boolean = DatumGetBool(fcinfo.args[1].value);
  return BoolGetDatum(arg1 < arg2);
}

export function boolgt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: boolean = DatumGetBool(fcinfo.args[0].value);
  const arg2: boolean = DatumGetBool(fcinfo.args[1].value);
  return BoolGetDatum(arg1 > arg2);
}

export function boolle(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: boolean = DatumGetBool(fcinfo.args[0].value);
  const arg2: boolean = DatumGetBool(fcinfo.args[1].value);
  return BoolGetDatum(arg1 <= arg2);
}

export function boolge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: boolean = DatumGetBool(fcinfo.args[0].value);
  const arg2: boolean = DatumGetBool(fcinfo.args[1].value);
  return BoolGetDatum(arg1 >= arg2);
}

export function hashbool(fcinfo: FunctionCallInfoBaseData): Datum {
  return hash_uint32(+DatumGetBool(fcinfo.args[0].value));
}

export function hashboolextended(fcinfo: FunctionCallInfoBaseData): Datum {
  return hash_uint32_extended(+DatumGetBool(fcinfo.args[0].value), BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
}

// boolean-and and boolean-or aggregates.

/**
 * Function for standard EVERY aggregate conforming to SQL 2003.
 * The aggregate is also named bool_and for consistency.
 *
 * Note: this is only used in plain aggregate mode, not moving-aggregate mode.
 */
export function booland_statefunc(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(DatumGetBool(fcinfo.args[0].value) && DatumGetBool(fcinfo.args[1].value));
}

/**
 * Function for standard ANY/SOME aggregate conforming to SQL 2003.
 * The aggregate is named bool_or, because ANY/SOME have parsing conflicts.
 *
 * Note: this is only used in plain aggregate mode, not moving-aggregate mode.
 */
export function boolor_statefunc(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(DatumGetBool(fcinfo.args[0].value) || DatumGetBool(fcinfo.args[1].value));
}

// number of non-null values aggregated

/** number of values aggregated that are true */
export function makeBoolAggState(fcinfo: FunctionCallInfoBaseData): BoolAggState {
  let state_: BoolAggState = null;
  const agg_context = [null] as Arr<MemoryContextData>;
  if (AggCheckCallContext(fcinfo, agg_context) === 0) {
    throw elog(21, $c, 330, 'makeBoolAggState')("aggregate function called in non-aggregate context");
  }
  state_ = new BoolAggState();
  state_.aggcount = 0n;
  state_.aggtrue = 0n;
  return state_;
}

export function bool_accum(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: BoolAggState = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // Create the state data on first call
  if (state_ === null) {
    state_ = makeBoolAggState(fcinfo);
  }
  if (!fcinfo.args[1].isnull) {
    state_.aggcount++;
    if (DatumGetBool(fcinfo.args[1].value)) {
      state_.aggtrue++;
    }
  }
  return state_ ?? 0;
}

export function bool_accum_inv(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: BoolAggState = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // bool_accum should have created the state data
  if (state_ === null) {
    throw elog(21, $c, 370, 'bool_accum_inv')("bool_accum_inv called with NULL state");
  }
  if (!fcinfo.args[1].isnull) {
    state_.aggcount--;
    if (DatumGetBool(fcinfo.args[1].value)) {
      state_.aggtrue--;
    }
  }
  return state_ ?? 0;
}

export function bool_alltrue(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: BoolAggState = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // if there were no non-null values, return NULL
  if (state_ === null || state_.aggcount === 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  // true if all non-null values are true
  return BoolGetDatum(state_.aggtrue === state_.aggcount);
}

export function bool_anytrue(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: BoolAggState = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // if there were no non-null values, return NULL
  if (state_ === null || state_.aggcount === 0n) {
    fcinfo.isnull = true;
    return 0;
  }
  // true if any non-null value is true
  return BoolGetDatum(state_.aggtrue > 0n);
}
